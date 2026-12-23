// The campus's stone-and-yellow academic blocks (IOE Pashchimanchal Campus, Pokhara) as filmed on the 2026 campus
// tour video: the Department of Geomatics Engineering, C Block and their neighbours share one way of building.
//
// Walls of stone (random rubble of dark grey river stones with light grey ribbon pointing, or squared grey blocks in
// courses) and mustard-yellow painted concrete: a yellow dado to the sills, steel-framed windows of small panes, battered
// stone piers between the bays standing on yellow base blocks, a yellow spandrel band projecting at the first floor of
// the two-storey parts, yellow surrounds round the windows of the stone walls; low gable roofs of grey-teal corrugated
// sheet with deep eaves, the gable ends in stone.
//
// world.ts builds the walls (interior.ts the window openings and the inside) and hands their outside faces to the
// builders here (`walls`): they are re-laid on a painted bay atlas (yellow or stone, by wall), the stone laid by world
// position where the atlas's mask says so. build() adds the piers, the spandrels, an upper storey over the part of the
// footprint that has one (outside only: the inside keeps the plan the story uses), the roofs and whatever a building
// has of its own (stoneBlock's `extra`: the Geomatics porch).

import * as THREE from 'three';
import { GeoBuilder } from '../render/geoBuilder.ts';
import { TILE_M, loadSurface, surfaceMaterial, type SurfaceSlug } from '../render/textureLibrary.ts';
import { surfaceOf, worldTex, type WorldLayer } from '../render/worldTex.ts';
import type { CustomExterior, ExteriorCtx } from './customExteriors.ts';
import { AtlasWalls, atlasCanvas, box, canvasTexture, face, placed } from './exteriorKit.ts';
import { pointInPoly, polyArea, type Pt } from './geo.ts';
import type { ShellBuilders } from './interior.ts';

const V3 = THREE.Vector3;

/** Paint as filmed (sRGB; the overcast video's under-exposure taken out). */
const PAINT = {
  yellow: '#a99d6b',
  yellowShade: '#857a50',
  sill: '#b8ad82',
  steel: '#2c3031',
  glassHi: '#7b878b',
  glassLo: '#323a3d',
  /** Fascia boards and the underside of the eaves (Geomatics: dark; the one-storey blocks: yellow). */
  dark: '#3e3b35',
  step: '#8e8b83',
  porchFloor: '#77756f',
  gate: '#25282a',
  text: '#16140f',
};
const C = Object.fromEntries(Object.entries(PAINT).map(([k, v]) => [k, new THREE.Color(v)])) as Record<keyof typeof PAINT, THREE.Color>;

// ==================================================================== the bay atlas

/** interior.ts cuts each bay's window opening at 52..204 across, 54..172 down (of 256). */
const PX = 256;
const O0 = 52;
const O1 = 204;
const OT = 54;
const OB = 172;

type RowKind = 'yellowWin' | 'stoneWin' | 'sillWin' | 'yellowPlain' | 'stonePlain';

/** What a wall is: yellow paint with a dado, stone with yellow window surrounds, or stone with a yellow sill strip. */
export type WallKind = 'yellow' | 'stone' | 'sill';
/** The atlas rows of each kind of wall: the ground floor's and an upper storey's (see atlas()). */
const ROWS: Record<WallKind, [number, number]> = { yellow: [0, 2], stone: [1, 3], sill: [4, 5] };
const ATLAS_ROWS = 6;

/** Steel window: a dark frame round the opening, 3 by 2 panes, the opening's panes cleared (`see`) or painted glass. */
function steelWindow(g: CanvasRenderingContext2D, y: number, see: boolean): void {
  g.fillStyle = PAINT.steel;
  g.fillRect(O0 - 4, y + OT - 4, O1 - O0 + 8, OB - OT + 8);
  const nx = 3;
  const ny = 2;
  const pw = (O1 - O0 - 3 * (nx - 1)) / nx;
  const ph = (OB - OT - 3 * (ny - 1)) / ny;
  for (let i = 0; i < nx; i += 1) {
    for (let j = 0; j < ny; j += 1) {
      const x = O0 + i * (pw + 3);
      const yy = y + OT + j * (ph + 3);
      if (see) {
        g.clearRect(x, yy, pw, ph);
        continue;
      }
      const gr = g.createLinearGradient(x, yy, x + pw * 0.4, yy + ph);
      gr.addColorStop(0, PAINT.glassHi);
      gr.addColorStop(1, PAINT.glassLo);
      g.fillStyle = gr;
      g.fillRect(x, yy, pw, ph);
    }
  }
}

/** One 256 px row of the atlas (y: its top), colour or (mask) where the stone shows. */
function paintRow(g: CanvasRenderingContext2D, y: number, kind: RowKind, see: boolean, mask: boolean): void {
  const yellow = kind === 'yellowWin' || kind === 'yellowPlain';
  const win = kind === 'yellowWin' || kind === 'stoneWin' || kind === 'sillWin';
  // The yellow round a stone wall's window: a full surround, or only the sill strip running the bay's width.
  const surround = (fill: (x: number, yy: number, w: number, h: number) => void) => {
    if (kind === 'stoneWin') {
      fill(O0 - 14, y + OT - 14, O1 - O0 + 28, OB - OT + 28);
      fill(O0 - 20, y + OB + 10, O1 - O0 + 40, 9);
    } else if (kind === 'sillWin') {
      fill(O0 - 4, y + OT - 4, O1 - O0 + 8, OB - OT + 8);
      fill(0, y + OB + 4, PX, 12);
    }
  };
  if (mask) {
    g.fillStyle = yellow ? '#000000' : '#ffffff';
    g.fillRect(0, y, PX, PX);
    g.fillStyle = '#000000';
    surround((x, yy, w, h) => g.fillRect(x, yy, w, h));
    return;
  }
  if (yellow) {
    g.fillStyle = PAINT.yellow;
    g.fillRect(0, y, PX, PX);
    // Into the shade of the eaves (or the spandrel) at the top of the storey.
    const sh = g.createLinearGradient(0, y + 46, 0, y);
    sh.addColorStop(0, 'rgba(0,0,0,0)');
    sh.addColorStop(1, 'rgba(60,50,20,0.35)');
    g.fillStyle = sh;
    g.fillRect(0, y, PX, 46);
    if (win) {
      // The sill: a lighter ledge with its shadow, the dado below it.
      g.fillStyle = PAINT.sill;
      g.fillRect(0, y + OB + 6, PX, 7);
      g.fillStyle = 'rgba(40,32,10,0.35)';
      g.fillRect(0, y + OB + 13, PX, 3);
    }
  } else {
    // Stone (the layer replaces it), the yellow round the window.
    g.fillStyle = '#ffffff';
    g.fillRect(0, y, PX, PX);
    g.fillStyle = PAINT.yellow;
    surround((x, yy, w, h) => g.fillRect(x, yy, w, h));
    if (kind === 'stoneWin' || kind === 'sillWin') {
      g.fillStyle = PAINT.sill;
      if (kind === 'stoneWin') g.fillRect(O0 - 20, y + OB + 10, O1 - O0 + 40, 9);
      else g.fillRect(0, y + OB + 4, PX, 8);
      g.fillStyle = 'rgba(40,32,10,0.4)';
      if (kind === 'stoneWin') g.fillRect(O0 - 20, y + OB + 19, O1 - O0 + 40, 3);
      else g.fillRect(0, y + OB + 16, PX, 3);
    }
  }
  if (win) steelWindow(g, y, see);
}

/**
 * The atlases, ATLAS_ROWS storey rows each (row 0 at the bottom; ROWS says which kind of wall takes which). Walls
 * with windows (`see`, interior.ts's glazed pieces): yellow, stone and sill-strip bays, ground floor and upper storeys.
 * Walls without (`facade`: short walls, the strip over a door): plain yellow and plain stone on the ground floor, and
 * the upper storeys' bays with their glass painted (the outside-only storey over the two-storey parts is drawn into
 * this one).
 */
function atlas(see: boolean, mask: boolean): THREE.CanvasTexture {
  const { c, g, row } = atlasCanvas(ATLAS_ROWS);
  const kinds: RowKind[] = see
    ? ['yellowWin', 'stoneWin', 'yellowWin', 'stoneWin', 'sillWin', 'sillWin']
    : ['yellowPlain', 'stonePlain', 'yellowWin', 'stoneWin', 'stonePlain', 'sillWin'];
  kinds.forEach((k, r) => paintRow(g, row(r), k, see, mask));
  return canvasTexture(c, !mask);
}

// ==================================================================== materials

export type StoneKind = 'rubble' | 'block';

/** The stone: a Poly Haven scan laid by world position and turned grey (rock_wall_14's mortar is tan, the campus's light grey). */
const STONE: Record<StoneKind, { slug: SurfaceSlug; scale: number; lift: number; gain: number }> = {
  // Rounded river stones of 20-45 cm in ribbon pointing (rock_wall_14's stones are 15-30 cm at its 1.8 m); its
  // black stones and tan mortar pulled together to the video's grey stones and light grey pointing.
  rubble: { slug: 'rock_wall_14', scale: 2.7, lift: 0.06, gain: 0.62 },
  // Squared grey blocks about 30 by 20 cm in courses (rough_block_wall's 25-35 cm stones at 1.6 m).
  block: { slug: 'rough_block_wall', scale: 1.9, lift: 0.05, gain: 0.7 },
};

interface Mats {
  see: THREE.MeshStandardMaterial;
  facade: THREE.MeshStandardMaterial;
  stone: THREE.MeshStandardMaterial;
  paint: THREE.MeshStandardMaterial;
  trim: THREE.MeshStandardMaterial;
  roof: THREE.MeshStandardMaterial;
}

const MATS = new WeakMap<THREE.Group, Partial<Record<StoneKind, Mats>>>();
let ATLAS: { see: THREE.CanvasTexture; seeMask: THREE.CanvasTexture; facade: THREE.CanvasTexture; facadeMask: THREE.CanvasTexture } | null = null;
/** Materials every block shares (one each per campus). */
type SharedMats = Pick<Mats, 'paint' | 'trim' | 'roof'>;
const SHARED_OF = new WeakMap<THREE.Group, SharedMats>();

/** Grey the stone where `w` (a GLSL weight) says: its luminance, contrast eased (lift + gain), a slightly warm grey. */
function greyPost(w: string, st: { lift: number; gain: number }, key: string): { glsl: string; key: string } {
  return {
    key,
    glsl: `{ float sbL = ${st.lift.toFixed(3)} + ${st.gain.toFixed(3)} * dot( diffuseColor.rgb, vec3( 0.2126, 0.7152, 0.0722 ) );
      diffuseColor.rgb = mix( diffuseColor.rgb, vec3( sbL ) * vec3( 1.03, 1.0, 0.92 ), ${w} ); }`,
  };
}

function materials(group: THREE.Group, kind: StoneKind): Mats {
  const all = MATS.get(group) ?? {};
  const hit = all[kind];
  if (hit) return hit;
  ATLAS ??= { see: atlas(true, false), seeMask: atlas(true, true), facade: atlas(false, false), facadeMask: atlas(false, true) };
  let shared = SHARED_OF.get(group);
  if (!shared) {
    shared = {
      paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }),
      trim: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.35 }),
      roof: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.3, side: THREE.DoubleSide }),
    };
    const s = shared;
    void loadSurface('painted_concrete').then((set) => {
      worldTex(s.paint, { key: 'sb-paint', normals: true, layers: [{ surface: surfaceOf(set), scale: TILE_M.painted_concrete, mode: 'detail', albedo: 0.3, relief: 0.4 }] });
    });
    // The campus's sheet roofs: world.ts's tin (the same shared material, rust and all), copied in once loaded.
    void surfaceMaterial('corrugated_iron', { vertexColors: true, side: THREE.DoubleSide }).then((t) => {
      s.roof.copy(t);
      s.roof.needsUpdate = true;
    });
    SHARED_OF.set(group, shared);
  }
  const st = STONE[kind];
  const m: Mats = {
    see: new THREE.MeshStandardMaterial({ map: ATLAS.see, vertexColors: true, roughness: 1, alphaTest: 0.5 }),
    facade: new THREE.MeshStandardMaterial({ map: ATLAS.facade, vertexColors: true, roughness: 1 }),
    stone: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }),
    ...shared,
  };
  void Promise.all([loadSurface(st.slug), loadSurface('painted_concrete')]).then(([stone, paint]) => {
    const layer = (weight?: string): WorldLayer => ({ surface: surfaceOf(stone), scale: st.scale, mode: 'replace', relief: 0.8, ...(weight ? { weight } : {}) });
    const grain: WorldLayer = { surface: surfaceOf(paint), scale: TILE_M.painted_concrete, mode: 'detail', albedo: 0.3, relief: 0.4, weight: '1.0 - wtM.r' };
    worldTex(m.see, { key: `sb-see-${kind}`, normals: true, maskTex: ATLAS!.seeMask, layers: [layer('wtM.r'), grain], post: greyPost('wtM.r', st, `sb-grey-m-${kind}`) });
    worldTex(m.facade, { key: `sb-wall-${kind}`, normals: true, maskTex: ATLAS!.facadeMask, layers: [layer('wtM.r'), grain], post: greyPost('wtM.r', st, `sb-grey-m-${kind}`) });
    worldTex(m.stone, { key: `sb-stone-${kind}`, normals: true, layers: [layer()], post: greyPost('1.0', st, `sb-grey-${kind}`) });
  });
  all[kind] = m;
  MATS.set(group, all);
  return m;
}

// ==================================================================== geometry helpers

/** A wall: s along it from `a`, t out of it (outward for a counter-clockwise outline), boxes placed in those terms. */
export class Edge {
  readonly a: Pt;
  readonly b: Pt;
  readonly len: number;
  readonly u: Pt;
  readonly n: Pt;
  readonly ry: number;

  constructor(a: Pt, b: Pt) {
    this.a = a;
    this.b = b;
    this.len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    this.u = [(b[0] - a[0]) / this.len, (b[1] - a[1]) / this.len];
    this.n = [this.u[1], -this.u[0]];
    this.ry = Math.atan2(-this.u[1], this.u[0]);
  }

  xz(s: number, t: number): Pt {
    return [this.a[0] + this.u[0] * s + this.n[0] * t, this.a[1] + this.u[1] * s + this.n[1] * t];
  }

  s(p: Pt): number {
    return (p[0] - this.a[0]) * this.u[0] + (p[1] - this.a[1]) * this.u[1];
  }

  box(g: GeoBuilder, col: THREE.Color, s0: number, s1: number, t0: number, t1: number, y0: number, y1: number): void {
    if (s1 - s0 < 1e-3 || Math.abs(t1 - t0) < 1e-3 || y1 - y0 < 1e-3) return;
    const [x, z] = this.xz((s0 + s1) / 2, (t0 + t1) / 2);
    box(g, placed(x, (y0 + y1) / 2, z, this.ry), s1 - s0, y1 - y0, Math.abs(t1 - t0), col);
  }

  solid(ctx: ExteriorCtx, s0: number, s1: number, t0: number, t1: number, y0: number, y1: number): void {
    if (s1 - s0 < 0.02 || y1 - y0 < 0.02) return;
    const [x, z] = this.xz((s0 + s1) / 2, (t0 + t1) / 2);
    ctx.physics.tag(ctx.physics.addBox({ x, y: (y0 + y1) / 2, z, hx: (s1 - s0) / 2, hy: (y1 - y0) / 2, hz: Math.max(0.02, Math.abs(t1 - t0) / 2), rotY: this.ry }), 'rock');
  }

  /** A tapering block (s0..s1 by t 0..d at the foot, narrowing to w1 by d1 at the top), its four sides and top. */
  taper(g: GeoBuilder, col: THREE.Color, sm: number, w0: number, d0: number, w1: number, d1: number, y0: number, y1: number): void {
    const P = (s: number, t: number, y: number) => {
      const [x, z] = this.xz(s, t);
      return new V3(x, y, z);
    };
    const lo = [P(sm - w0 / 2, 0, y0), P(sm + w0 / 2, 0, y0), P(sm + w0 / 2, d0, y0), P(sm - w0 / 2, d0, y0)];
    const hi = [P(sm - w1 / 2, 0, y1), P(sm + w1 / 2, 0, y1), P(sm + w1 / 2, d1, y1), P(sm - w1 / 2, d1, y1)];
    const out = new V3(this.n[0], 0, this.n[1]);
    const along = new V3(this.u[0], 0, this.u[1]);
    const side = (i: number, j: number, n: THREE.Vector3) => {
      const q = [lo[i], lo[j], hi[j], hi[i]];
      const f = new V3().subVectors(q[1], q[0]).cross(new V3().subVectors(q[3], q[0])).normalize();
      face(g, q, f.dot(n) < 0 ? f.negate() : f, col);
    };
    side(1, 2, along);
    side(2, 3, out);
    side(3, 0, along.clone().negate());
    face(g, hi, new V3(0, 1, 0), col);
  }
}

/** A convex collider: the polygon `top` and the same `th` lower. */
function slabSolid(ctx: ExteriorCtx, top: THREE.Vector3[], th = 0.2): void {
  const c = top.reduce((s, p) => s.add(p), new V3()).multiplyScalar(1 / top.length);
  const pts: number[] = [];
  for (const p of top) pts.push(p.x - c.x, p.y - c.y, p.z - c.z, p.x - c.x, p.y - c.y - th, p.z - c.z);
  ctx.physics.tag(ctx.physics.addConvex(new Float32Array(pts), c.x, c.y, c.z), 'rock');
}

const ccw = (p: Pt[]) => (polyArea(p) < 0 ? p.slice().reverse() : p.slice());

// ==================================================================== the roofs

/** A gable roof over an axis-aligned rectangle of the footprint. */
export interface RoofSpec {
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** The ridge runs along x or along z. */
  along: 'x' | 'z';
  /** Where the ridge stands across (world z for a ridge along x; x for one along z); default the middle. */
  ridge?: number;
  /** The eaves (the tops of the walls under them) over the ground floor (m), or 'top': the walls world.ts built. */
  eave: number | 'top';
  /** The ridge over the eaves (m). */
  rise: number;
  /** Overhang at the eaves (default 0.85 m). */
  over?: number;
  /** Overhang past each gable end (default 0.45 m): 0 where the roof meets a taller block (no gable there either). */
  ends?: [number, number];
  /**
   * A clerestory: the far slope (the c1 side, toward +z or +x) starts this far below the ridge, and the step between
   * them is a band of stone with yellow-framed windows facing that way.
   */
  drop?: number;
  /** The same on the near side (c0: toward -z or -x): a slope rising to a high wall facing that way. */
  drop0?: number;
}

export interface RoofParts { roof: GeoBuilder; trim: GeoBuilder; stone: GeoBuilder; paint: GeoBuilder }

/**
 * A gable roof: the two slopes of sheet (UVs in metres, along the eaves and up the slope), fascia boards along the
 * eaves and barge boards up the gables (yellow or dark), the stone gable ends, and colliders.
 */
export function gableRoof(ctx: ExteriorCtx, P: RoofParts, r: RoofSpec, fascia: THREE.Color, roofCol: THREE.Color, fd = 0.22): void {
  const alongX = r.along === 'x';
  // Local frame: a along the ridge, c across it.
  const [a0, a1, c0, c1] = alongX ? [r.x0, r.x1, r.z0, r.z1] : [r.z0, r.z1, r.x0, r.x1];
  const W = (a: number, c: number, y: number) => (alongX ? new V3(a, y, c) : new V3(c, y, a));
  const N = (na: number, ny: number, nc: number) => (alongX ? new V3(na, ny, nc) : new V3(nc, ny, na)).normalize();
  const cr = Math.min(c1, Math.max(c0, r.ridge ?? (c0 + c1) / 2));
  const yW = r.eave === 'top' ? ctx.top : ctx.floor + r.eave;
  const yR = yW + r.rise;
  const over = r.over ?? 0.85;
  const [e0, e1] = r.ends ?? [0.45, 0.45];
  const A0 = a0 - e0;
  const A1 = a1 + e1;
  // Each side: its wall line, which way it faces, where its slope meets the ridge (lower by its drop), its pitch,
  // and its eaves' edge (a steep short slope overhangs less: its edge no more than half a metre under the wall top).
  const sides = ([[c0, -1, r.drop0 ?? 0], [c1, 1, r.drop ?? 0]] as [number, number, number][]).map(([c, sgn, d]) => {
    const drop = Math.min(d, r.rise);
    const run = Math.abs(cr - c);
    const yr = yR - drop;
    const k = run > 0.05 ? (yr - yW) / run : 0;
    const out = run > 0.05 ? Math.min(over, 0.5 / Math.max(0.01, k)) : Math.min(over, 0.3);
    return { c, sgn, drop, run, yr, k, ce: c + sgn * out, ye: yW - k * out };
  });
  for (const S of sides) {
    // The slope (to the ridge, or to the foot of its clerestory), and the fascia board along the eaves.
    const ps = [W(A0, S.ce, S.ye), W(A1, S.ce, S.ye), W(A1, cr, S.yr), W(A0, cr, S.yr)];
    const slope = Math.sqrt(1 + S.k * S.k);
    const uv = (p: THREE.Vector3): [number, number] => [alongX ? p.x : p.z, Math.abs((alongX ? p.z : p.x) - S.ce) * slope];
    face(P.roof, ps, N(0, 1, S.sgn * S.k), roofCol, uv);
    slabSolid(ctx, ps, 0.15);
    face(P.trim, [W(A0, S.ce, S.ye - fd), W(A1, S.ce, S.ye - fd), W(A1, S.ce, S.ye + 0.03), W(A0, S.ce, S.ye + 0.03)], N(0, 0, S.sgn), fascia);
    face(P.trim, [W(A0, S.ce, S.ye - fd), W(A1, S.ce, S.ye - fd), W(A1, S.ce - S.sgn * 0.06, S.ye - fd), W(A0, S.ce - S.sgn * 0.06, S.ye - fd)], new V3(0, -1, 0), fascia);
  }
  // Gable ends: the stone over the wall (a triangle each side of the ridge line), and barge boards up the overhang.
  for (const [a, A, e, sgn] of [[a0, A0, e0, -1], [a1, A1, e1, 1]] as [number, number, number, number][]) {
    if (e <= 0) continue;
    const pts: number[] = [];
    const mid = W(a - (sgn * 0.12), (c0 + c1) / 2, (yW + yR) / 2);
    for (const S of sides) {
      if (S.run < 0.05) continue;
      const tri = [W(a, S.c, yW), W(a, cr, yW), W(a, cr, S.yr)];
      face(P.stone, tri, N(sgn, 0, 0), C.yellow);
      for (const p of tri) for (const da of [0, -sgn * 0.25]) {
        const q = alongX ? new V3(p.x + da, p.y, p.z) : new V3(p.x, p.y, p.z + da);
        pts.push(q.x - mid.x, q.y - mid.y, q.z - mid.z);
      }
      face(P.trim, [W(A, S.ce, S.ye - fd), W(A, cr, S.yr - fd), W(A, cr, S.yr + 0.03), W(A, S.ce, S.ye + 0.03)], N(sgn, 0, 0), fascia);
    }
    if (pts.length >= 12) ctx.physics.tag(ctx.physics.addConvex(new Float32Array(pts), mid.x, mid.y, mid.z), 'rock');
  }
  // Clerestories: stone from the lower slope up to the ridge, a row of yellow-framed windows in it, facing that side.
  for (const S of sides) {
    if (S.drop <= 0.05) continue;
    const n = N(0, 0, S.sgn);
    face(P.stone, [W(A0 + e0, cr, S.yr - 0.05), W(A1 - e1, cr, S.yr - 0.05), W(A1 - e1, cr, yR), W(A0 + e0, cr, yR)], n, C.yellow);
    if (S.drop <= 0.9) continue;
    const Ws = 1.15;
    const count = Math.max(1, Math.floor((a1 - a0 - 0.6) / 1.7));
    const pitch = (a1 - a0) / count;
    const wy0 = S.yr + 0.22;
    const wy1 = Math.max(wy0 + 0.3, yR - 0.28);
    const B = (g: GeoBuilder, col: THREE.Color, s0: number, s1: number, d0: number, d1: number, h0: number, h1: number) => {
      const ca = (s0 + s1) / 2;
      const cc = cr + S.sgn * (d0 + d1) / 2;
      box(g, placed(...(alongX ? [ca, (h0 + h1) / 2, cc] : [cc, (h0 + h1) / 2, ca]) as [number, number, number]), alongX ? s1 - s0 : d1 - d0, h1 - h0, alongX ? d1 - d0 : s1 - s0, col);
    };
    for (let k = 0; k < count; k += 1) {
      const am = a0 + (k + 0.5) * pitch;
      B(P.trim, C.glassLo, am - Ws / 2, am + Ws / 2, 0, 0.03, wy0, wy1);
      B(P.paint, C.yellow, am - Ws / 2 - 0.1, am + Ws / 2 + 0.1, 0, 0.09, wy0 - 0.1, wy0);
      B(P.paint, C.yellow, am - Ws / 2 - 0.1, am + Ws / 2 + 0.1, 0, 0.09, wy1, wy1 + 0.1);
      B(P.paint, C.yellow, am - Ws / 2 - 0.1, am - Ws / 2, 0, 0.09, wy0, wy1);
      B(P.paint, C.yellow, am + Ws / 2, am + Ws / 2 + 0.1, 0, 0.09, wy0, wy1);
      B(P.trim, C.steel, am - 0.02, am + 0.02, 0.03, 0.06, wy0, wy1);
    }
    const mid = W((a0 + a1) / 2, cr - S.sgn * 0.12, (S.yr + yR) / 2);
    ctx.physics.tag(ctx.physics.addBox({ x: mid.x, y: mid.y, z: mid.z, hx: alongX ? (a1 - a0) / 2 : 0.12, hy: S.drop / 2, hz: alongX ? 0.12 : (a1 - a0) / 2 }), 'rock');
  }
}

// ==================================================================== a block

export interface BlockSpec {
  name: string;
  stone: StoneKind;
  /** What each outside wall is (by its outward normal (x, z) and middle). */
  wall(n: Pt, mid: Pt): WallKind;
  /** Stone piers between the bays, rising to the eaves: battered on a yellow base (Geomatics) or square on the plinth band. */
  piers?: 'battered' | 'square' | false;
  /** Which walls have piers (default the yellow ones). */
  pierWall?(n: Pt, mid: Pt): boolean;
  /** Where piers are left out (a porch, a doorway the plan doesn't know). */
  noPier?(x: number, z: number): boolean;
  /** An upper storey over part of the footprint, outside only: its outline (on the walls below) and its eaves over the ground floor. */
  upper?: { pts: Pt[]; eave: number };
  roofs: RoofSpec[];
  /** The fascia and barge boards: dark (Geomatics) or yellow. */
  fascia: 'dark' | 'yellow';
  /** The roof sheet's colour (default the surveyed roof colour), and how much the texture's darkness is lifted (default 12, as the admin's). */
  roof?: string;
  roofGain?: number;
  /** How deep the fascia boards are (m; default 0.22): C Block's are thick concrete. */
  fasciaDepth?: number;
  /** Anything of the building's own (a porch, its sign). */
  extra?(ctx: ExteriorCtx, P: Parts, mats: Mats): void;
}

export interface Parts extends RoofParts { facade: GeoBuilder }

/** The piers on one wall: at every bay boundary, rising from the ground to `top`. */
function piers(ctx: ExteriorCtx, P: Parts, e: Edge, bays: number, top: number, skip: (x: number, z: number) => boolean, style: 'battered' | 'square'): void {
  // The doorways in this wall (a pier is left out within 0.75 m of one).
  const off = (p: Pt) => Math.abs((p[0] - e.a[0]) * e.n[0] + (p[1] - e.a[1]) * e.n[1]);
  const doors = (ctx.built?.openings.doors ?? []).filter((d) => off(d.a) < 0.1 && off(d.b) < 0.1).map((d) => [Math.min(e.s(d.a), e.s(d.b)), Math.max(e.s(d.a), e.s(d.b))]);
  for (let k = 0; k <= bays; k += 1) {
    const s = (k / bays) * e.len;
    const [x, z] = e.xz(s, 0.3);
    if (skip(x, z) || doors.some(([d0, d1]) => s > d0 - 0.75 && s < d1 + 0.75)) continue;
    let g = Infinity;
    for (const ds of [-0.4, 0.4]) for (const dt of [0, 0.6]) g = Math.min(g, ctx.ground.heightAt(...e.xz(s + ds, dt)));
    const y0 = Math.min(g, ctx.floor) - 0.25;
    if (style === 'square') {
      // Square stone piers 60 cm across, standing 45 cm proud, on the yellow plinth band.
      e.box(P.paint, C.yellow, s - 0.34, s + 0.34, 0, 0.52, y0, ctx.floor + 0.05);
      e.box(P.stone, C.yellow, s - 0.3, s + 0.3, 0, 0.45, ctx.floor + 0.05, top - 0.02);
      e.solid(ctx, s - 0.32, s + 0.32, 0, 0.5, y0, top);
      continue;
    }
    const yb = ctx.floor + 0.5;
    // The yellow base block, then the battered stone shaft.
    e.box(P.paint, C.yellow, s - 0.44, s + 0.44, 0, 0.66, y0, yb);
    e.box(P.paint, C.sill, s - 0.47, s + 0.47, 0, 0.69, yb - 0.06, yb);
    e.taper(P.stone, C.yellow, s, 0.78, 0.58, 0.52, 0.34, yb, top - 0.02);
    e.solid(ctx, s - 0.44, s + 0.44, 0, 0.66, y0, yb);
    e.solid(ctx, s - 0.34, s + 0.34, 0, 0.45, yb, top);
  }
}

/** The merged meshes, by campus and part: each block's builders are added in and the geometry made again. */
const MERGED = new WeakMap<THREE.Group, Map<string, { acc: GeoBuilder; mesh: THREE.Mesh | null }>>();

function emit(group: THREE.Group, key: string, g: GeoBuilder, mat: THREE.Material): void {
  if (!g.idx.length) return;
  let all = MERGED.get(group);
  if (!all) MERGED.set(group, (all = new Map()));
  let e = all.get(key);
  if (!e) all.set(key, (e = { acc: new GeoBuilder(), mesh: null }));
  // (Element by element: a spread of a big builder's arrays overflows the call stack.)
  const A = e.acc;
  const base = A.vertexCount;
  for (const [to, from] of [[A.pos, g.pos], [A.nor, g.nor], [A.uv, g.uv], [A.col, g.col], [A.wind, g.wind]] as [number[], number[]][]) {
    for (let i = 0; i < from.length; i += 1) to.push(from[i]);
  }
  for (let i = 0; i < g.idx.length; i += 1) A.idx.push(g.idx[i] + base);
  const geo = A.build();
  if (e.mesh) {
    e.mesh.geometry.dispose();
    e.mesh.geometry = geo;
    return;
  }
  const m = new THREE.Mesh(geo, mat);
  m.castShadow = true;
  m.receiveShadow = true;
  m.name = `stone-blocks-${key}`;
  group.add(m);
  e.mesh = m;
}

export function stoneBlock(spec: BlockSpec): CustomExterior {
  let shell: { see: GeoBuilder; facade: GeoBuilder; plain: GeoBuilder } | null = null;
  const ext: CustomExterior = {
    ownRoof: true,
    // The paint is in the atlas: the walls' vertex colour stays white.
    wall: '#ffffff',
    walls(B: ShellBuilders): ShellBuilders {
      // Row by wall (yellow, stone, sill strip) and storey (the ground floor's, or an upper one's).
      const pick = (storey: number, n: THREE.Vector3, mid: THREE.Vector3) => ROWS[spec.wall([n.x, n.z], [mid.x, mid.z])][storey > 0 ? 1 : 0];
      shell = { see: new AtlasWalls(ATLAS_ROWS, pick), facade: new AtlasWalls(ATLAS_ROWS, pick), plain: new GeoBuilder() };
      return { ...B, see: shell.see, facade: shell.facade, plain: shell.plain };
    },
    build(ctx: ExteriorCtx): void {
      const sh = shell ?? { see: new GeoBuilder(), facade: new GeoBuilder(), plain: new GeoBuilder() };
      shell = null;
      const mats = materials(ctx.group, spec.stone);
      const P: Parts = { roof: new GeoBuilder(), trim: new GeoBuilder(), stone: new GeoBuilder(), paint: sh.plain, facade: sh.facade };
      // The shell's plinth under the floor: the yellow of the dado, darkened.
      const base = C.yellow.clone().multiplyScalar(0.8);
      for (let i = 0; i < sh.plain.col.length; i += 3) {
        sh.plain.col[i] = base.r;
        sh.plain.col[i + 1] = base.g;
        sh.plain.col[i + 2] = base.b;
      }
      const H = ctx.built?.openings.storeyH ?? ctx.storeyH;
      const bayW = ctx.bay;
      const upper = spec.upper ? ccw(spec.upper.pts) : null;
      const yUp = spec.upper ? ctx.floor + spec.upper.eave : ctx.top;
      const twoStorey = (e: Edge) => {
        if (!upper) return false;
        const [x, z] = e.xz(e.len / 2, -0.3);
        return pointInPoly(x, z, upper);
      };

      // The upper storey's walls (painted windows, the same bays as below), from the shell's top to its eaves.
      if (upper) {
        for (let i = 0; i < upper.length; i += 1) {
          const e = new Edge(upper[i], upper[(i + 1) % upper.length]);
          if (e.len < 0.05) continue;
          const bays = Math.max(1, Math.round(e.len / bayW));
          const n = new V3(e.n[0], 0, e.n[1]);
          const white = new THREE.Color(1, 1, 1);
          const v = (y: number) => (y - ctx.floor) / H;
          const q = [
            P.facade.vert(new V3(e.a[0], ctx.top, e.a[1]), n, 0, v(ctx.top), 1, 0, white),
            P.facade.vert(new V3(e.a[0], yUp, e.a[1]), n, 0, v(yUp), 1, 0, white),
            P.facade.vert(new V3(e.b[0], yUp, e.b[1]), n, bays, v(yUp), 1, 0, white),
            P.facade.vert(new V3(e.b[0], ctx.top, e.b[1]), n, bays, v(ctx.top), 1, 0, white),
          ];
          P.facade.quad(q[0], q[1], q[2], q[3]);
          e.solid(ctx, 0, e.len, -0.3, 0, ctx.top, yUp);
        }
      }

      // Piers and the first floor's spandrel band on the yellow walls.
      const skip = spec.noPier ?? (() => false);
      const edges: Edge[] = [];
      for (let i = 0; i < ctx.pts.length; i += 1) {
        const e = new Edge(ctx.pts[i], ctx.pts[(i + 1) % ctx.pts.length]);
        if (e.len >= 0.05) edges.push(e);
      }
      const pierStyle = spec.piers ?? 'battered';
      for (const e of edges) {
        const mid = e.xz(e.len / 2, 0);
        if (e.len < 2.6) continue;
        const yellow = spec.wall(e.n, mid) === 'yellow';
        const two = twoStorey(e);
        const top = two ? yUp : ctx.top;
        if (pierStyle && (spec.pierWall ? spec.pierWall(e.n, mid) : yellow)) piers(ctx, P, e, Math.max(1, Math.round(e.len / bayW)), top, skip, pierStyle);
        if (two && yellow) {
          e.box(P.paint, C.yellow, 0, e.len, 0, 0.42, ctx.top, ctx.top + 1.0);
          e.box(P.paint, C.sill, -0.02, e.len + 0.02, 0, 0.46, ctx.top + 1.0, ctx.top + 1.07);
          e.box(P.paint, C.yellowShade, 0, e.len, 0.38, 0.42, ctx.top - 0.05, ctx.top);
          e.solid(ctx, 0, e.len, 0, 0.42, ctx.top, ctx.top + 1.07);
        }
      }

      // Roofs.
      const fascia = spec.fascia === 'dark' ? C.dark : C.yellow;
      const roofCol = new THREE.Color(spec.roof ?? ctx.b.roof ?? '#738a84').multiplyScalar(spec.roofGain ?? 12);
      for (const r of spec.roofs) gableRoof(ctx, P, r, fascia, roofCol, spec.fasciaDepth);

      spec.extra?.(ctx, P, mats);

      // Every block's parts go into one mesh per material (the campus is held back by draw calls, not triangles).
      const k = spec.stone;
      emit(ctx.group, `see-${k}`, sh.see, mats.see);
      emit(ctx.group, `walls-${k}`, sh.facade, mats.facade);
      emit(ctx.group, `stone-${k}`, P.stone, mats.stone);
      emit(ctx.group, 'paint', P.paint, mats.paint);
      emit(ctx.group, 'trim', P.trim, mats.trim);
      emit(ctx.group, 'roof', P.roof, mats.roof);
    },
  };
  return ext;
}

// ==================================================================== signs and gates

/** A painted name: dark letters on the board's paint, as a plane facing out of an edge at (s, t, y). */
export function signBoard(ctx: ExteriorCtx, e: Edge, s: number, t: number, y: number, w: number, h: number, text: string, o: { bg: string; fg: string; font: string }): void {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = Math.max(32, Math.round((1024 * h) / w));
  const g = c.getContext('2d')!;
  g.fillStyle = o.bg;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = o.fg;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = o.font.replace('%', String(Math.round(c.height * 0.62)));
  g.fillText(text, c.width / 2, c.height / 2 + 2, c.width - 40);
  const tx = new THREE.CanvasTexture(c);
  tx.colorSpace = THREE.SRGBColorSpace;
  tx.anisotropy = 8;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tx, roughness: 0.85 }));
  const [x, z] = e.xz(s, t);
  m.position.set(x, y, z);
  m.rotation.y = Math.atan2(e.n[0], e.n[1]);
  m.receiveShadow = true;
  m.name = `sign-${text}`;
  ctx.group.add(m);
}

/** A closed collapsible steel gate across s0..s1 (t: its plane), y0..y1: uprights in pairs and their lattice. */
export function collapsibleGate(ctx: ExteriorCtx, g: GeoBuilder, e: Edge, s0: number, s1: number, t: number, y0: number, y1: number): void {
  const col = C.gate;
  e.box(g, col, s0, s1, t, t + 0.04, y1 - 0.06, y1);
  e.box(g, col, s0, s1, t, t + 0.04, y0, y0 + 0.05);
  const n = Math.max(2, Math.round((s1 - s0) / 0.13));
  const step = (s1 - s0) / n;
  for (let k = 0; k <= n; k += 1) e.box(g, col, s0 + k * step - 0.012, s0 + k * step + 0.012, t, t + 0.035, y0, y1);
  // The scissor lattice between each pair of uprights: short diagonals in two rows of diamonds.
  const rows = 6;
  const dh = (y1 - y0) / rows;
  for (let k = 0; k < n; k += 1) {
    for (let j = 0; j < rows; j += 1) {
      const sm = s0 + (k + 0.5) * step;
      const ym = y0 + (j + 0.5) * dh;
      const L = Math.hypot(step, dh);
      const ang = Math.atan2(dh, step);
      for (const sg of [-1, 1]) {
        const [x, z] = e.xz(sm, t + 0.018);
        box(g, placed(x, ym, z, e.ry, sg * ang), L, 0.014, 0.014, col);
      }
    }
  }
  e.solid(ctx, s0, s1, t - 0.02, t + 0.06, y0, y1);
}

// ==================================================================== the Department of Geomatics Engineering

/**
 * Geomatics, as filmed from its south side (video 2:38-2:56): a two-storey block (x 70.6..94.5) with a two-storey
 * wing north of its east end (the drone survey: eaves about 7 m up) and one-storey wings west, east and north (eaves
 * about 4 m). The long walls are yellow between battered stone piers, the first floor's spandrel band projecting
 * like a balcony front; gable ends and the porch block in stone with yellow window surrounds. The porch, on the south
 * face of the taller middle block: yellow cheek walls, a deep fascia beam with "Department of Geomatics Engineering"
 * in black on it under a parapet with two spouts, two closed collapsible gates and three broad steps; a big
 * yellow-framed window east of it. Dark fascia boards; grey-teal sheet roofs.
 *
 * The plan inside stays one storey on the mapped outline (story 2's GIS Lab is in it): the upper storey is outside only.
 */
const GEO_UPPER: Pt[] = [
  [70.6, -5], [81.6, -5], [81.6, -4.3], [91.5, -4.3], [91.5, -6.9], [90.5, -6.9], [90.5, -17.5], [106.2, -17.5], [106.2, -17.4],
  [107.2, -17.4], [107.2, -6.8], [106.3, -6.8], [106.3, 0.4], [98.3, 0.4], [98.3, 3.9], [94.5, 3.9], [94.5, 13.5], [85.8, 13.5],
  [83, 13.5], [80.4, 13.6], [80.3, 11.9], [70.6, 11.9],
];
/** The porch: its span on the south face of the middle block (x), and how far it comes out (m). */
const GEO_PORCH = { x0: 81.0, x1: 89.0, z: 13.5, depth: 2.45 };

function geomaticsPorch(ctx: ExteriorCtx, P: Parts): void {
  // The south wall of the middle block (wound westward, so t is +z).
  const e = new Edge([94.5, GEO_PORCH.z], [80.4, GEO_PORCH.z]);
  const F = ctx.floor;
  const s0 = e.s([GEO_PORCH.x1, GEO_PORCH.z]);
  const s1 = e.s([GEO_PORCH.x0, GEO_PORCH.z]);
  const D = GEO_PORCH.depth;
  // Porch floor and steps (three, 15 cm each) across its front.
  let g = Infinity;
  for (const s of [s0, (s0 + s1) / 2, s1]) for (const t of [0, D + 1.3]) g = Math.min(g, ctx.ground.heightAt(...e.xz(s, t)));
  const yb = Math.min(g, F) - 0.3;
  e.box(P.paint, C.porchFloor, s0, s1, 0, D, yb, F);
  e.solid(ctx, s0, s1, 0, D, yb, F);
  for (let k = 1; k <= 3; k += 1) {
    const y = F - k * 0.15;
    if (y < g - 0.1) break;
    const t0 = D + (k - 1) * 0.4;
    e.box(P.paint, C.step, s0 - 0.25, s1 + 0.25, t0, t0 + 0.4, yb, y);
    e.box(P.paint, C.step.clone().multiplyScalar(0.8), s0 - 0.25, s1 + 0.25, t0 + 0.37, t0 + 0.4, y - 0.03, y + 0.003);
    e.solid(ctx, s0 - 0.25, s1 + 0.25, t0, t0 + 0.4, yb, y);
  }
  // Cheek walls, the slab over the porch, the fascia beam with the name, the parapet with its spouts.
  const beam0 = F + 2.55;
  const slab = F + 3.0;
  for (const [a, b] of [[s0, s0 + 0.35], [s1 - 0.35, s1]]) {
    e.box(P.paint, C.yellow, a, b, 0, D, F, slab);
    e.solid(ctx, a, b, 0, D, F, slab);
  }
  e.box(P.paint, C.yellowShade, s0, s1, 0, D, slab - 0.08, slab + 0.12);
  e.box(P.paint, C.yellow, s0 - 0.05, s1 + 0.05, D - 0.3, D, beam0, slab + 0.12);
  e.solid(ctx, s0, s1, 0, D, beam0, slab + 0.12);
  const P0 = slab + 0.12;
  const P1 = P0 + 1.1;
  e.box(P.paint, C.yellow, s0 - 0.35, s1 + 0.35, 0, D + 0.45, P0, P1);
  e.box(P.paint, C.yellowShade, s0 - 0.35, s1 + 0.35, D + 0.2, D + 0.45, P0 - 0.05, P0);
  e.solid(ctx, s0 - 0.35, s1 + 0.35, 0, D + 0.45, P0, P1);
  for (const f of [0.33, 0.67]) {
    const s = s0 + (s1 - s0) * f;
    e.box(P.trim, C.dark, s - 0.05, s + 0.05, D + 0.45, D + 0.7, P0 + 0.35, P0 + 0.45);
  }
  signBoard(ctx, e, (s0 + s1) / 2, D + 0.006, (beam0 + slab + 0.12) / 2, s1 - s0 - 0.5, slab + 0.12 - beam0 - 0.06, 'Department of Geomatics Engineering', {
    bg: PAINT.yellow, fg: PAINT.text, font: 'italic 700 % Georgia, "Times New Roman", serif',
  });
  // Two closed collapsible gates in the back wall, a yellow pier between them.
  const sm = (s0 + s1) / 2;
  e.box(P.paint, C.yellow, sm - 0.3, sm + 0.3, 0, 0.12, F, beam0);
  collapsibleGate(ctx, P.trim, e, s0 + 0.55, sm - 0.35, 0.03, F, F + 2.4);
  collapsibleGate(ctx, P.trim, e, sm + 0.35, s1 - 0.55, 0.03, F, F + 2.4);
  e.box(P.trim, C.steel, s0 + 0.35, s1 - 0.35, 0.0, 0.02, F, F + 2.4);

  // The big window east of the porch: a deep yellow frame round dark glass with steel mullions.
  const w0 = e.s([94.1, GEO_PORCH.z]);
  const w1 = e.s([89.7, GEO_PORCH.z]);
  const y0 = F + 0.85;
  const y1 = F + 2.75;
  e.box(P.paint, C.yellow, w0, w1, 0, 0.32, y0 - 0.14, y0);
  e.box(P.paint, C.yellow, w0, w1, 0, 0.32, y1, y1 + 0.14);
  e.box(P.paint, C.yellow, w0 - 0.14, w0, 0, 0.32, y0 - 0.14, y1 + 0.14);
  e.box(P.paint, C.yellow, w1, w1 + 0.14, 0, 0.32, y0 - 0.14, y1 + 0.14);
  e.box(P.trim, C.glassLo, w0, w1, 0.0, 0.06, y0, y1);
  for (let k = 1; k < 4; k += 1) e.box(P.trim, C.steel, w0 + ((w1 - w0) * k) / 4 - 0.025, w0 + ((w1 - w0) * k) / 4 + 0.025, 0.06, 0.09, y0, y1);
  e.box(P.trim, C.steel, w0, w1, 0.06, 0.09, (y0 + y1) / 2 - 0.02, (y0 + y1) / 2 + 0.02);
  e.solid(ctx, w0 - 0.14, w1 + 0.14, 0, 0.32, y0 - 0.14, y0);
}

export const GEOMATICS_EXTERIOR = stoneBlock({
  name: 'geomatics',
  stone: 'rubble',
  // Stone: the gable ends (east and west walls of the long wings), the two-storey north wing, the porch block's front.
  wall: (n, [x, z]) =>
    Math.abs(n[0]) > 0.9
    || (x > 90.4 && x < 107.3 && z < 0.5 && z > -17.6)
    || (n[1] > 0.9 && z > 13.2 && x > 80.2 && x < 94.6) ? 'stone' : 'yellow',
  noPier: (x, z) => z > 11.5 && x > 80.2 && x < 94.6,
  upper: { pts: GEO_UPPER, eave: 6.75 },
  fascia: 'dark',
  roofs: [
    // The two-storey block west of the porch, and the taller porch block (survey: its ridge 1.7 m higher).
    { x0: 70.6, z0: -5, x1: 80.3, z1: 11.9, along: 'x', ridge: 3.45, eave: 6.75, rise: 2.3, ends: [0.45, 0] },
    { x0: 80.3, z0: -5, x1: 94.5, z1: 13.5, along: 'x', ridge: 4.25, eave: 6.75, rise: 3.1, ends: [0.3, 0.45] },
    // The two-storey north wing (ridge north-south).
    { x0: 90.5, z0: -17.5, x1: 107.2, z1: 0.4, along: 'z', eave: 6.75, rise: 2.3, ends: [0.45, 0] },
    // One-storey wings: west, east, and the north end.
    { x0: 61.8, z0: 1.4, x1: 70.6, z1: 11.1, along: 'x', ridge: 4.6, eave: 'top', rise: 2.1, ends: [0.45, 0] },
    { x0: 98.3, z0: 0.4, x1: 120.7, z1: 10.7, along: 'x', ridge: 3.4, eave: 'top', rise: 2.1, ends: [0, 0.45] },
    { x0: 96, z0: -26.7, x1: 106.2, z1: -17.5, along: 'z', eave: 'top', rise: 1.9, ends: [0.45, 0] },
  ],
  extra: (ctx, P) => geomaticsPorch(ctx, P),
});

// ==================================================================== C Block

/**
 * C Block, as filmed from its east side (video 3:20-3:34): one storey of squared grey stone in courses, a yellow
 * plinth band and a yellow sill strip under deep window bays between square stone piers; deep eaves on yellow fascia
 * boards. The north wing's roof rises from the west to a clerestory facing east (a band of stone with yellow-framed
 * windows over the lower east slope); the south wing has an asymmetric gable, its ridge west of the middle (the
 * survey). The way in is in the recess between the wings on the east: a flat yellow canopy with the "C BLOCK" board
 * on its fascia, over two steps.
 */
function cBlockEntrance(ctx: ExteriorCtx, P: Parts): void {
  const F = ctx.floor;
  // The recess's mouth on the east (wound northward, so t is +x).
  const e = new Edge([143.3, 3.9], [143.3, -0.6]);
  const D = 1.6;
  const y0 = F + 2.85;
  const y1 = y0 + 0.3;
  // The canopy: from the recess's back wall (x 139.9) out past the wings' faces.
  const back = -3.4;
  e.box(P.paint, C.yellow, 0, e.len, back, D, y0, y1);
  e.box(P.paint, C.yellow.clone().multiplyScalar(0.85), 0, e.len, back, D - 0.05, y0 - 0.02, y0);
  e.solid(ctx, 0, e.len, back, D, y0, y1);
  signBoard(ctx, e, e.len / 2, D + 0.006, (y0 + y1) / 2, 1.5, 0.26, 'C BLOCK', { bg: '#d8d5cb', fg: '#1d1d1d', font: '700 % Arial, sans-serif' });
  // Two steps down from the recess's floor.
  let g = Infinity;
  for (const s of [0, e.len / 2, e.len]) for (const t of [0, D + 0.8]) g = Math.min(g, ctx.ground.heightAt(...e.xz(s, t)));
  const yb = Math.min(g, F) - 0.3;
  e.box(P.paint, C.porchFloor, 0, e.len, back, 0.4, yb, F);
  e.solid(ctx, 0, e.len, back, 0.4, yb, F);
  for (let k = 1; k <= 2; k += 1) {
    const y = F - k * 0.15;
    if (y < g - 0.1) break;
    const t0 = 0.4 + (k - 1) * 0.38;
    e.box(P.paint, C.step, 0, e.len, t0, t0 + 0.38, yb, y);
    e.solid(ctx, 0, e.len, t0, t0 + 0.38, yb, y);
  }
}

export const C_BLOCK_EXTERIOR = stoneBlock({
  name: 'c-block',
  stone: 'block',
  // The long walls (east and west) with their sill strips and piers; the gable ends stone with yellow surrounds.
  wall: (n) => (Math.abs(n[0]) > 0.7 ? 'sill' : 'stone'),
  piers: 'square',
  pierWall: (n) => Math.abs(n[0]) > 0.7,
  noPier: (x, z) => x > 139 && z > -1 && z < 4,
  fascia: 'yellow',
  fasciaDepth: 0.42,
  roofs: [
    // North wing: up from the west to the clerestory, the lower slope east of it (survey: 7.6 m against 5.2 m).
    { x0: 126.7, z0: -14.4, x1: 143.2, z1: -0.3, along: 'z', ridge: 137.2, eave: 'top', rise: 2.5, drop: 1.9, over: 1.1, ends: [0, 0.45] },
    { x0: 126.7, z0: -21, x1: 138.6, z1: -14.4, along: 'z', ridge: 137.2, eave: 'top', rise: 2.5, drop: 1.9, over: 1.1, ends: [0.45, 0] },
    // The low link between the wings.
    { x0: 130.5, z0: -0.4, x1: 139.9, z1: 3.6, along: 'x', eave: 'top', rise: 0.3, over: 0.5, ends: [0, 0] },
    // South wing: an asymmetric gable, its ridge 7 m from the west wall.
    { x0: 126.9, z0: 3.5, x1: 143.4, z1: 17.8, along: 'z', ridge: 134.2, eave: 'top', rise: 2.6, over: 1.1, ends: [0.45, 0] },
    { x0: 133.1, z0: 17.8, x1: 143.4, z1: 23.5, along: 'z', ridge: 134.2, eave: 'top', rise: 2.6, over: 1.1, ends: [0, 0.45] },
  ],
  extra: (ctx, P) => cBlockEntrance(ctx, P),
});

// ==================================================================== the Applied Science blocks

/**
 * The low stone blocks between Geomatics and the TCC Park (the map's "Department of Applied Science and Humanities",
 * an unnamed outline), as filmed across the field to their north (video 4:46-4:58) and from the path east of them
 * (3:34-3:46): one storey of rubble stone with yellow-framed windows under a deep yellow fascia band, and
 * light blue-grey sheet roofs that the drone survey shows as pairs of mono-pitches, each rising to a high wall that
 * faces its pair across a low flat-roofed middle (clerestories). "STUDENT WELFARE UNIT" is lettered on the fascia of
 * the north-east block.
 */
function appliedScienceRoofs(ctx: ExteriorCtx, P: Parts): void {
  const top = ctx.top;
  // The low middle: a flat roof over the whole outline (the mono-pitches stand on it), its edge a deep yellow band.
  const roofCol = new THREE.Color(ctx.b.roof ?? '#73899e').multiplyScalar(6);
  const contour = ctx.pts.map((p) => new THREE.Vector2(p[0], p[1]));
  for (const tri of THREE.ShapeUtils.triangulateShape(contour, [])) {
    const ps = tri.map((k) => new V3(ctx.pts[k][0], top + 0.08, ctx.pts[k][1]));
    face(P.roof, ps, new V3(0, 1, 0), roofCol, (p) => [p.x, p.z]);
    slabSolid(ctx, ps, 0.25);
  }
  for (let i = 0; i < ctx.pts.length; i += 1) {
    const e = new Edge(ctx.pts[i], ctx.pts[(i + 1) % ctx.pts.length]);
    if (e.len < 0.05) continue;
    e.box(P.paint, C.yellow, -0.18, e.len + 0.18, 0, 0.18, top - 0.6, top + 0.14);
    e.box(P.paint, C.yellowShade, -0.18, e.len + 0.18, 0, 0.18, top - 0.64, top - 0.6);
  }
  // The north-east block's name on its fascia, facing the field.
  const ne = new Edge([132.2, -53], [121.8, -53]);
  signBoard(ctx, ne, ne.len / 2, 0.185, top - 0.23, 5.2, 0.5, 'STUDENT WELFARE UNIT', { bg: PAINT.yellow, fg: '#1e1d18', font: '700 % Arial, sans-serif' });
}

export const APPLIED_SCIENCE_EXTERIOR = stoneBlock({
  name: 'applied-science',
  stone: 'rubble',
  wall: () => 'stone',
  piers: false,
  fascia: 'yellow',
  roofGain: 7,
  roofs: [
    // North blocks rising south, south blocks rising north, the west block rising east (survey: 3.4-4.4 m to 7.1-7.2 m).
    { x0: 98.3, z0: -54, x1: 114.1, z1: -43.5, along: 'x', ridge: -43.5, eave: 'top', rise: 2.8, drop: 2.8, over: 0.7, ends: [0.4, 0.4] },
    { x0: 121.8, z0: -53, x1: 132.2, z1: -43, along: 'x', ridge: -43, eave: 'top', rise: 2.7, drop: 2.7, over: 0.7, ends: [0.4, 0.4] },
    { x0: 113, z0: -41, x1: 123.6, z1: -30.3, along: 'x', ridge: -41, eave: 'top', rise: 2.8, drop0: 2.8, over: 0.7, ends: [0.4, 0.4] },
    { x0: 126.6, z0: -41, x1: 137.1, z1: -30.4, along: 'x', ridge: -41, eave: 'top', rise: 2.8, drop0: 2.8, over: 0.7, ends: [0.4, 0.4] },
    { x0: 82.5, z0: -41.2, x1: 93.4, z1: -30.9, along: 'z', ridge: 93.4, eave: 'top', rise: 2.8, drop: 2.8, over: 0.7, ends: [0.4, 0.4] },
  ],
  extra: (ctx, P) => {
    appliedScienceRoofs(ctx, P);
    abinashPark(ctx, P);
    gnssStation(ctx, P);
  },
});

/**
 * The two small blocks either side of the stone path north to the TCC Park (video 3:36-3:42): rubble stone with
 * yellow-framed windows. The west one (at 140, -34) under a low roof on a deep yellow band; the east one (154, -35), the
 * "GENTS TOILET" (its board on the path side), under a mono-pitch rising toward the path on yellow boards.
 */
export const PATH_BLOCK_EXTERIOR = stoneBlock({
  name: 'path-block',
  stone: 'rubble',
  wall: () => 'stone',
  piers: false,
  fascia: 'yellow',
  fasciaDepth: 0.45,
  roofs: [{ x0: 137.2, z0: -36.5, x1: 143, z1: -31, along: 'x', eave: 'top', rise: 0.6, over: 0.6, ends: [0.35, 0.35] }],
});

export const TOILET_BLOCK_EXTERIOR = stoneBlock({
  name: 'toilet-block',
  stone: 'rubble',
  wall: () => 'stone',
  piers: false,
  fascia: 'yellow',
  roofs: [{ x0: 150.1, z0: -39.3, x1: 161, z1: -31.2, along: 'z', ridge: 150.1, eave: 'top', rise: 0.9, drop0: 0.9, over: 0.6, ends: [0.35, 0.35] }],
  extra: (ctx) => {
    const e = new Edge([150.1, -31.2], [150.1, -35.4]);
    signBoard(ctx, e, 1.3, 0.03, ctx.top - 0.45, 1.5, 0.28, 'GENTS TOILET', { bg: PAINT.yellow, fg: '#1e1d18', font: '700 % Arial, sans-serif' });
  },
});

// ==================================================================== the Multimedia Hall (Electronics and Computer Engineering)

/**
 * The Department of Electronics and Computer Engineering, its east block the Multimedia Hall and Internet Zone, as
 * filmed across the field from the north-east (video 4:40-4:46): two storeys of squared grey stone with yellow
 * window surrounds and bands, low gable roofs of grey sheet on yellow boards (the survey: the east block's ridge runs
 * east-west, the west block's north-south, a one-storey strip west of it), "MULTIMEDIA HALL | INTERNET ZONE" in black
 * on a yellow band over the door in the east gable end. The plan inside stays one storey (story 2's Computer Lab 2 is
 * in it): the first floor is outside only. The library adjoins its north side: nothing here reaches past z -34.
 */
const ECE_UPPER: Pt[] = [
  [13.8, -49.3], [24.9, -49.3], [24.9, -49.7], [31.8, -49.7], [31.8, -52.3], [43.2, -52.3], [43.2, -37.9], [24.8, -38],
  [24.8, -35.1], [13.8, -35.1],
];

function multimediaHall(ctx: ExteriorCtx, P: Parts): void {
  const top = ctx.top;
  // Over the entrance recess on the north (its back wall at z -46.1): the first floor's soffit, on its two piers.
  const ps: Pt[] = [[24.9, -49.7], [31.8, -49.7], [31.8, -46.1], [24.9, -46.1]];
  const e = new Edge(ps[0], ps[1]);
  e.box(P.paint, C.yellowShade, 0, e.len, -3.6, 0, top - 0.25, top);
  e.box(P.paint, C.yellow, -0.05, e.len + 0.05, -0.05, 0.08, top - 0.45, top + 0.05);
  e.solid(ctx, 0, e.len, -3.6, 0, top - 0.25, top);
  // The name over the door in the east gable end.
  const g = new Edge([43.2, -52.3], [43.2, -37.9]);
  g.box(P.paint, C.yellow, 2.6, 11.4, 0, 0.12, ctx.floor + 2.45, ctx.floor + 3.0);
  signBoard(ctx, g, 7.0, 0.125, ctx.floor + 2.72, 8.4, 0.42, 'MULTIMEDIA HALL  |  INTERNET ZONE', { bg: PAINT.yellow, fg: '#1c1b17', font: '700 % Arial, sans-serif' });
}

export const MULTIMEDIA_EXTERIOR = stoneBlock({
  name: 'electronics',
  stone: 'block',
  wall: () => 'stone',
  piers: false,
  upper: { pts: ECE_UPPER, eave: 5.8 },
  fascia: 'yellow',
  roofs: [
    { x0: 7.5, z0: -49.3, x1: 13.8, z1: -35.1, along: 'z', eave: 'top', rise: 0.4, over: 0.6, ends: [0.4, 0.4] },
    // The one-storey bit against the library's north wall (no overhang toward it).
    { x0: 13.8, z0: -35.1, x1: 19, z1: -32.3, along: 'z', eave: 'top', rise: 0.2, over: 0.4, ends: [0, 0] },
    { x0: 13.8, z0: -49.3, x1: 24.8, z1: -35.1, along: 'z', ridge: 20.5, eave: 5.8, rise: 2.0, over: 0.7, ends: [0.4, 0.4] },
    { x0: 24.8, z0: -52.3, x1: 43.2, z1: -37.9, along: 'x', ridge: -42.3, eave: 5.8, rise: 2.2, over: 0.7, ends: [0, 0.5] },
  ],
  extra: (ctx, P) => multimediaHall(ctx, P),
});

// ==================================================================== the Abinash park and the GNSS test station

/**
 * North of the Applied Science blocks (video 5:00-5:14, the drone orthophoto): the walled park round the Sahid Abinash
 * memorial, its north and west sides a low rubble wall with brown posts and hanging chains along the top, and a white
 * tiled gateway at its north-west corner (two square pillars under a half-round panel); north of it the GNSS
 * Receiver Test Station, a blue steel-bar cage on a rubble plinth round a raised bed with white survey pillars.
 * Built with the Applied Science blocks (they share its materials and are built once).
 */
/** The park's wall as mapped (a gap at the north-west corner, its gateway), and the GNSS station's cage. */
const PARK_WALL: Pt[] = [[99.1, -87], [99.2, -62.3], [122.9, -62.4], [122.9, -67.7], [122.7, -87.3], [100.5, -87]];
const GNSS_CAGE: Pt[] = [[108.2, -91.4], [114.2, -91.4], [114.2, -97.6], [108.2, -97.6]];

/** The mapped wall and fences round the park and the GNSS station, which this file builds as filmed: world.ts skips them. */
export function parkBarrier(pts: Pt[]): boolean {
  const inBox = (x0: number, z0: number, x1: number, z1: number) => pts.every(([x, z]) => x >= x0 && x <= x1 && z >= z0 && z <= z1);
  return inBox(98.5, -88, 123.5, -61.8) || inBox(107.5, -98.5, 115, -90.5);
}

function abinashPark(ctx: ExteriorCtx, P: Parts): void {
  const brown = new THREE.Color('#4a3226');
  const brass = new THREE.Color('#a8893f');
  const white = new THREE.Color('#e9e8e2');
  const H = (x: number, z: number) => ctx.ground.heightAt(x, z);
  // The wall with its chain fence, on the map's line round the park (world.ts leaves that line to this: parkBarrier).
  for (let i = 0; i + 1 < PARK_WALL.length; i += 1) {
    const [a, b] = [PARK_WALL[i], PARK_WALL[i + 1]];
    const e = new Edge(a, b);
    let lo = Infinity;
    let hi = -Infinity;
    for (let s = 0; s <= e.len; s += 2) {
      lo = Math.min(lo, H(...e.xz(s, 0)));
      hi = Math.max(hi, H(...e.xz(s, 0)));
    }
    const top = hi + 0.5;
    e.box(P.stone, C.yellow, 0, e.len, -0.2, 0.2, lo - 0.3, top);
    e.box(P.paint, C.step, -0.02, e.len + 0.02, -0.23, 0.23, top, top + 0.05);
    e.solid(ctx, 0, e.len, -0.2, 0.2, lo - 0.3, top + 0.75);
    const n = Math.max(1, Math.round(e.len / 2.2));
    for (let k = 0; k <= n; k += 1) {
      const s = (k / n) * e.len;
      e.box(P.trim, brown, s - 0.05, s + 0.05, -0.05, 0.05, top + 0.05, top + 0.8);
      e.box(P.trim, brass, s - 0.065, s + 0.065, -0.065, 0.065, top + 0.8, top + 0.9);
      if (k === n) continue;
      // Two chains in swags between the posts (each swag as two straight links down to its middle).
      const s1 = ((k + 1) / n) * e.len;
      for (const y of [top + 0.72, top + 0.42]) {
        const sag = 0.16;
        const half = (s1 - s) / 2;
        const ang = Math.atan2(sag, half);
        const len = Math.hypot(half, sag);
        // Down from this post to the middle, then up to the next.
        for (const [sm, sg] of [[s + half / 2, -1], [s + half * 1.5, 1]] as [number, number][]) {
          const [x, z] = e.xz(sm, 0);
          box(P.trim, placed(x, y - sag / 2, z, e.ry, sg * ang), len, 0.025, 0.025, C.steel);
        }
      }
    }
  }
  // The white gateway in the gap the wall leaves at the north-west corner: two tiled pillars under a half-round panel.
  const gx = 99.8;
  const gz = -87;
  const g = new Edge([gx - 1.3, gz], [gx + 1.3, gz]);
  const y0 = H(gx, gz) - 0.1;
  for (const s of [0.3, g.len - 0.3]) {
    g.box(P.paint, white, s - 0.28, s + 0.28, -0.28, 0.28, y0, y0 + 2.25);
    for (let y = y0 + 0.3; y < y0 + 2.2; y += 0.3) g.box(P.paint, C.step, s - 0.285, s + 0.285, -0.285, 0.285, y, y + 0.012);
    g.solid(ctx, s - 0.28, s + 0.28, -0.28, 0.28, y0, y0 + 2.25);
  }
  const R = g.len / 2;
  const cy = y0 + 2.25;
  const arc: THREE.Vector3[] = [];
  for (let k = 0; k <= 16; k += 1) {
    const a = (k / 16) * Math.PI;
    const [x, z] = g.xz(R - Math.cos(a) * R, 0);
    arc.push(new V3(x, cy + Math.sin(a) * R * 0.85, z));
  }
  for (const t of [-0.14, 0.14]) {
    const n = new V3(g.n[0] * Math.sign(t), 0, g.n[1] * Math.sign(t));
    face(P.paint, arc.map((p) => new V3(p.x + g.n[0] * t, p.y, p.z + g.n[1] * t)), n, white);
  }
  for (let k = 0; k < arc.length - 1; k += 1) {
    const p = arc[k];
    const q = arc[k + 1];
    const out = new V3((p.x + q.x) / 2 - g.xz(R, 0)[0], (p.y + q.y) / 2 - cy, (p.z + q.z) / 2 - g.xz(R, 0)[1]).normalize();
    const off = (v: THREE.Vector3, t: number) => new V3(v.x + g.n[0] * t, v.y, v.z + g.n[1] * t);
    face(P.paint, [off(p, -0.14), off(q, -0.14), off(q, 0.14), off(p, 0.14)], out, white);
  }
  g.solid(ctx, 0, g.len, -0.15, 0.15, cy, cy + R * 0.85);
}

function gnssStation(ctx: ExteriorCtx, P: Parts): void {
  const blue = new THREE.Color('#2b67a8');
  const white = new THREE.Color('#ecebe6');
  const pts = GNSS_CAGE;
  let lo = Infinity;
  for (const [x, z] of pts) lo = Math.min(lo, ctx.ground.heightAt(x, z));
  const bed = lo + 0.6;
  // The raised bed: rubble walls round it, a concrete top.
  for (let i = 0; i < 4; i += 1) {
    const e = new Edge(pts[i], pts[(i + 1) % 4]);
    e.box(P.stone, C.yellow, -0.2, e.len + 0.2, -0.4, 0, lo - 0.3, bed);
    e.box(P.paint, C.step, -0.2, e.len + 0.2, -0.42, 0.02, bed, bed + 0.05);
    // The cage: posts, top and bottom rails, bars every 12 cm.
    const n = Math.max(1, Math.round(e.len / 2));
    for (let k = 0; k <= n; k += 1) e.box(P.trim, blue, (k / n) * e.len - 0.04, (k / n) * e.len + 0.04, -0.24, -0.16, bed, bed + 1.7);
    e.box(P.trim, blue, 0, e.len, -0.23, -0.17, bed + 1.62, bed + 1.68);
    e.box(P.trim, blue, 0, e.len, -0.23, -0.17, bed + 0.1, bed + 0.15);
    for (let s = 0.12; s < e.len - 0.06; s += 0.12) e.box(P.trim, blue, s - 0.011, s + 0.011, -0.21, -0.19, bed + 0.05, bed + 1.66);
    e.solid(ctx, 0, e.len, -0.4, 0, lo - 0.3, bed + 1.7);
  }
  const inner = new Edge([108.6, -94.5], [113.8, -94.5]);
  inner.box(P.paint, C.porchFloor, -0.4, inner.len + 0.4, -2.7, 2.7, bed - 0.2, bed);
  // White survey pillars in a row, with steel plates on top.
  for (const s of [0.9, 2.2, 3.5, 4.8]) {
    inner.box(P.paint, white, s - 0.15, s + 0.15, -0.15, 0.15, bed, bed + 1.25);
    inner.box(P.trim, C.steel, s - 0.1, s + 0.1, -0.1, 0.1, bed + 1.25, bed + 1.3);
  }
}

// ==================================================================== the Civil Lab

/**
 * The Civil Lab north of G Block, as filmed from the west across its carport (video 5:20-5:24): rubble stone under a
 * tall rust-red gable roof (the survey: eaves about 3.7 m up, ridge 8.4 m, running east-west), a yellow band round it
 * under the eaves with "CIVIL ENGINEERING LAB" in blue capitals on the west end, small yellow-framed windows.
 */
export const CIVIL_LAB_EXTERIOR = stoneBlock({
  name: 'civil-lab',
  stone: 'rubble',
  wall: () => 'stone',
  piers: false,
  fascia: 'yellow',
  roofs: [{ x0: 137.1, z0: -145.1, x1: 160.1, z1: -124.3, along: 'x', ridge: -138.0, eave: 'top', rise: 4.5, over: 0.7, ends: [0.45, 0.45] }],
  extra: (ctx, P) => {
    for (let i = 0; i < ctx.pts.length; i += 1) {
      const e = new Edge(ctx.pts[i], ctx.pts[(i + 1) % ctx.pts.length]);
      if (e.len < 0.05) continue;
      e.box(P.paint, C.yellow, -0.1, e.len + 0.1, 0, 0.1, ctx.top - 0.75, ctx.top - 0.3);
    }
    const w = new Edge([137.1, -144.9], [137.3, -124.3]);
    const n = w.n[0] < 0 ? w : new Edge([137.3, -124.3], [137.1, -144.9]);
    signBoard(ctx, n, n.len / 2, 0.105, ctx.top - 0.525, 5.4, 0.4, 'CIVIL ENGINEERING LAB', { bg: PAINT.yellow, fg: '#1d3f8f', font: '700 % Arial, sans-serif' });
  },
});
