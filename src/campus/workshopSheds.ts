// The workshops east of the academic blocks (IOE Pashchimanchal Campus, Pokhara) as filmed on the campus tour
// (1:00-1:46) and measured by the drone survey: one design for all of them, the Department of Mechanical and
// Automobile Engineering's long block too.
//
// Long sheds with north-light roofs: the ridge stands about a quarter of the way in from the north wall (the survey:
// eaves 4.5 m up, the ridge 9 m), and from it a tall band of glazing in steel frames faces north over a short, low
// slope down to the north eaves, while the long south slope runs down to the south eaves. The sheets are rust-red and
// brown (Plumbing's are painted blue, the Electrical Lab's pale grey, Automobile II's grey-green). The walls are
// rubble stone, rounded grey and brown stones in grey mortar (the Electrical Lab's are cut grey blocks, Machining's
// and the automobile shops' long sides yellow between stone piers), with tall steel windows of small panes in yellow
// surrounds. The gable ends are stone too, with a glazed panel high in the gable under dark bargeboards. Blue
// plastic drums stand by some doors.
//
// world.ts builds the walls (interior.ts the openings and the workshops' insides) and sends their outside faces here;
// build() adds the roofs, the gables and the rest. Every shed's parts go into the same few meshes (one per
// material for all of them), rebuilt as each shed is added: the campus is limited by draw calls.
//
// The roof's frame is world.ts's (the outline's oriented rectangle); the ridge is buildingOverrides.ts's roofRidge,
// and roofRise there is the height of the low north slope where it meets the glazing: interior.ts's trusses follow
// that slope and a straight line down from its top to the south eaves, under this roof everywhere.

import * as THREE from 'three';
import { GeoBuilder } from '../render/geoBuilder.ts';
import { TILE_M, loadSurface, surfaceMaterial } from '../render/textureLibrary.ts';
import { surfaceOf, worldTex, type WorldLayer } from '../render/worldTex.ts';
import type { CustomExterior, ExteriorCtx } from './customExteriors.ts';
import { box, face, placed } from './exteriorKit.ts';
import { pointInPoly } from './geo.ts';
import type { ShellBuilders } from './interior.ts';

const V3 = THREE.Vector3;

export interface ShedStyle {
  /** Walls: rubble stone, cut grey blocks, or yellow paint between stone piers. */
  wall: 'rubble' | 'block' | 'yellow';
  /** The roof's sheets: rusty, or painted this colour (sRGB). */
  roof: 'rust' | string;
  /** Blue drums by the door. */
  drums?: boolean;
}

/** The roof's profile over the wall top (m): the low slope's top at the glazing, and the ridge. */
export const SHED_LOW = 1.6;
const SHED_RIDGE = 4.6;

const PAINT = {
  rubble: '#877e6e',
  block: '#ffffff',
  yellow: '#d6bf78',
  surround: '#b4a066',
  sill: '#cdc6ad',
  steel: '#3a3c39',
  board: '#2c2d2b',
  post: '#4a4c48',
  drum: '#2a5ea8',
  drumLid: '#244f8c',
  flashing: '#8d8a82',
};
const C = Object.fromEntries(Object.entries(PAINT).map(([k, v]) => [k, new THREE.Color(v)])) as Record<keyof typeof PAINT, THREE.Color>;

// ------------------------------------------------------------------ the bay atlas

const PX = 256;
/** interior.ts's window opening in a bay (px; y down from the storey's top). */
const O = { x0: 52, x1: 204, y0: 54, y1: 172 };
const ROWS = 3;
const ROW: Record<ShedStyle['wall'], number> = { rubble: 0, block: 1, yellow: 2 };

/** Wall faces moved into their style's row of the atlas (one storey: v 0..1 within it). */
class RowWalls extends GeoBuilder {
  readonly row: number;

  constructor(row: number) {
    super();
    this.row = row;
  }

  // (White: the atlas carries the paint, whatever wall colour world.ts passes for the rest of the building.)
  override vert(p: THREE.Vector3, n: THREE.Vector3, u: number, v: number, ao = 1, wind = 0): number {
    return super.vert(p, n, u, (this.row + 0.003 + Math.min(1, Math.max(0, v)) * 0.994) / ROWS, ao, wind);
  }
}

interface Painter { g: CanvasRenderingContext2D; top: number; mask: boolean; see: boolean; y: (h: number) => number }

function fill(p: Painter, x: number, y0: number, w: number, y1: number, col: string, mask = '#000000'): void {
  p.g.fillStyle = p.mask ? mask : col;
  p.g.fillRect(x, y0, w, y1 - y0);
}

/** A tall steel window of small panes in the opening (its panes open on `see`), in a yellow surround. */
function steelWindow(p: Painter): void {
  const { g, top } = p;
  fill(p, O.x0 - 7, top + O.y0 - 7, O.x1 - O.x0 + 14, top + O.y1 + 4, PAINT.surround);
  fill(p, O.x0 - 16, top + O.y1 + 4, O.x1 - O.x0 + 32, top + O.y1 + 13, PAINT.sill);
  fill(p, O.x0, top + O.y0, O.x1 - O.x0, top + O.y1, PAINT.steel);
  if (p.mask) return;
  const nx = 5;
  const ny = 4;
  const bar = 3;
  const pw = (O.x1 - O.x0 - bar * (nx + 1)) / nx;
  const ph = (O.y1 - O.y0 - bar * (ny + 1)) / ny;
  for (let i = 0; i < nx; i += 1) {
    for (let j = 0; j < ny; j += 1) {
      const x = Math.round(O.x0 + bar + i * (pw + bar));
      const y = Math.round(top + O.y0 + bar + j * (ph + bar));
      if (p.see) {
        g.clearRect(x, y, Math.round(pw), Math.round(ph));
        continue;
      }
      const k = (i * 7 + j * 3) % 5;
      g.fillStyle = ['#7c8784', '#66706d', '#8f9a95', '#5a625f', '#a3aca6'][k];
      g.fillRect(x, y, Math.round(pw), Math.round(ph));
    }
  }
}

/** One bay of each style (see: the opening's panes cut out; mask: R rubble, G cut block). */
function paintRow(p: Painter, row: number): void {
  const { top, y } = p;
  const B = top + PX;
  if (row === ROW.rubble) {
    fill(p, 0, top, PX, B, PAINT.rubble, '#ff0000');
  } else if (row === ROW.block) {
    fill(p, 0, top, PX, B, PAINT.block, '#00ff00');
  } else {
    // Yellow between stone piers at the bay's ends, a yellow plinth band.
    fill(p, 0, top, PX, B, PAINT.yellow);
    fill(p, 0, top, 30, B, PAINT.rubble, '#ff0000');
    fill(p, PX - 30, top, 30, B, PAINT.rubble, '#ff0000');
    fill(p, 30, y(0.55), PX - 60, B, PAINT.surround);
  }
  steelWindow(p);
}

function atlas(H: number, see: boolean, mask: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = PX;
  c.height = PX * ROWS;
  const g = c.getContext('2d')!;
  for (let r = 0; r < ROWS; r += 1) {
    const top = (ROWS - 1 - r) * PX;
    paintRow({ g, top, mask, see, y: (h: number) => top + Math.round(PX * (1 - h / H)) }, r);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = mask ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Patent glazing: steel glazing bars and panes of wired glass, some milky, some dark, a few broken (4 m square). */
function glazeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 512;
  const g = c.getContext('2d')!;
  let s = 91;
  const r = () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
  g.fillStyle = '#2b2e2c';
  g.fillRect(0, 0, 512, 512);
  // Panes 0.5 m wide and 0.67 m tall (8 by 6), bars 5 cm.
  const nx = 8;
  const ny = 6;
  for (let i = 0; i < nx; i += 1) {
    for (let j = 0; j < ny; j += 1) {
      const x = (i * 512) / nx + 4;
      const y = (j * 512) / ny + 3;
      const w = 512 / nx - 8;
      const h = 512 / ny - 6;
      const k = r();
      const base = k < 0.05 ? [40, 44, 42] : k < 0.45 ? [128, 138, 132] : k < 0.85 ? [108, 118, 114] : [150, 158, 150];
      const gr = g.createLinearGradient(x, y, x, y + h);
      gr.addColorStop(0, `rgb(${base[0] + 14},${base[1] + 14},${base[2] + 14})`);
      gr.addColorStop(1, `rgb(${base[0] - 18},${base[1] - 18},${base[2] - 18})`);
      g.fillStyle = gr;
      g.fillRect(x, y, w, h);
      // Grime along the bottom of each pane.
      g.fillStyle = 'rgba(70,60,40,0.35)';
      g.fillRect(x, y + h - 8, w, 8);
    }
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ------------------------------------------------------------------ shared materials and meshes

type Key = 'see' | 'facade' | 'paint' | 'rubble' | 'block' | 'rust' | 'sheet' | 'glaze';
const KEYS: Key[] = ['see', 'facade', 'paint', 'rubble', 'block', 'rust', 'sheet', 'glaze'];

interface Shared {
  mats: Record<Key, THREE.Material>;
  g: Record<Key, GeoBuilder>;
  meshes: Partial<Record<Key, THREE.Mesh>>;
}
const SHARED = new WeakMap<THREE.Group, Shared>();

/** Cut grey blocks: rough_block_wall tinted from the scan's tan to the Electrical Lab's light grey. */
const BLOCK_TINT = new THREE.Color().setRGB(1.6, 1.85, 2.35, THREE.LinearSRGBColorSpace);

function shared(ctx: ExteriorCtx, H: number): Shared {
  const hit = SHARED.get(ctx.group);
  if (hit) return hit;
  const mask = atlas(H, false, true);
  const see = new THREE.MeshStandardMaterial({ map: atlas(H, true, false), vertexColors: true, roughness: 1, alphaTest: 0.5 });
  const facade = new THREE.MeshStandardMaterial({ map: atlas(H, false, false), vertexColors: true, roughness: 1 });
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const rubble = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  const block = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  const rust = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide });
  const sheet = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.3, side: THREE.DoubleSide });
  const glaze = new THREE.MeshStandardMaterial({ map: glazeTexture(), roughness: 0.25, metalness: 0.3, side: THREE.DoubleSide });
  void Promise.all([loadSurface('rock_wall_14'), loadSurface('rough_block_wall'), loadSurface('painted_concrete')]).then(([rw, rb, pc]) => {
    // The rubble: rock_wall_14's stones and mortar as light and dark over the wall's grey-brown (its own mortar is tan).
    const rub: WorldLayer = { surface: surfaceOf(rw), scale: TILE_M.rock_wall_14 * 0.9, mode: 'detail', albedo: 0.85, relief: 0.9 };
    const blk: WorldLayer = { surface: surfaceOf(rb), scale: TILE_M.rough_block_wall * 1.5, mode: 'replace', tint: BLOCK_TINT, relief: 0.5 };
    const grain: WorldLayer = { surface: surfaceOf(pc), scale: TILE_M.painted_concrete, mode: 'detail', albedo: 0.3, relief: 0.35 };
    const masked = [{ ...rub, weight: 'wtM.r' }, { ...blk, weight: 'wtM.g' }, { ...grain, weight: 'clamp( 1.0 - wtM.r - wtM.g, 0.0, 1.0 )' }];
    worldTex(see, { key: 'shed-see', normals: true, maskTex: mask, layers: masked });
    worldTex(facade, { key: 'shed-facade', normals: true, maskTex: mask, layers: masked });
    worldTex(rubble, { key: 'shed-rubble', normals: true, layers: [rub] });
    worldTex(block, { key: 'shed-block', normals: true, layers: [blk] });
    worldTex(paint, { key: 'shed-paint', normals: true, layers: [grain] });
  });
  void surfaceMaterial('rusty_corrugated_iron', { vertexColors: true, side: THREE.DoubleSide }).then((m) => {
    rust.copy(m);
    rust.needsUpdate = true;
  });
  void surfaceMaterial('corrugated_iron', { vertexColors: true, side: THREE.DoubleSide }).then((m) => {
    sheet.copy(m);
    sheet.needsUpdate = true;
  });
  const s: Shared = {
    mats: { see, facade, paint, rubble, block, rust, sheet, glaze },
    g: Object.fromEntries(KEYS.map((k) => [k, new GeoBuilder()])) as Record<Key, GeoBuilder>,
    meshes: {},
  };
  SHARED.set(ctx.group, s);
  return s;
}

/** The shared meshes made again with every shed added so far (one mesh per material for all of them). */
function refresh(ctx: ExteriorCtx, s: Shared): void {
  for (const k of KEYS) {
    const g = s.g[k];
    if (!g.idx.length) continue;
    const geo = g.build();
    const m = s.meshes[k];
    if (m) {
      m.geometry.dispose();
      m.geometry = geo;
      continue;
    }
    const mesh = new THREE.Mesh(geo, s.mats[k]);
    mesh.name = `workshops-${k}`;
    mesh.castShadow = k !== 'glaze';
    mesh.receiveShadow = true;
    ctx.group.add(mesh);
    s.meshes[k] = mesh;
  }
}

// ------------------------------------------------------------------ the roof

/** The shed's frame (world.ts's oriented rectangle) and profile. */
interface Frame {
  P: (u: number, v: number, y: number) => THREE.Vector3;
  /** World direction of +u and +v. */
  du: THREE.Vector3;
  dv: THREE.Vector3;
  hl: number;
  hw: number;
  /** The ridge (v), the low slope's side (sign of v), the eaves (v) on that side and the other. */
  a: number;
  sgn: number;
  e1: number;
  e2: number;
  T: number;
  y: (v: number) => number;
}

function frameOf(ctx: ExteriorCtx): Frame {
  const r = ctx.rect;
  const ca = Math.cos(r.angle);
  const sa = Math.sin(r.angle);
  const P = (u: number, v: number, y: number) => new V3(r.cx + u * ca - v * sa, y, r.cz + u * sa + v * ca);
  const W = r.hw + 0.55;
  // The ridge as world.ts finds it (buildingOverrides.ts roofRidge), or a quarter of the way in from the north.
  let a: number;
  const rr = ctx.b.roofRidge;
  if (rr) a = Math.max(-0.75, Math.min(0.75, (-(rr[0] - r.cx) * sa + (rr[1] - r.cz) * ca) / r.hw)) * r.hw;
  else a = -0.5 * r.hw * Math.sign(ca || 1);
  const sgn = a < 0 ? -1 : 1;
  const e1 = sgn * W;
  const e2 = -sgn * W;
  const T = ctx.top;
  const y = (v: number) => ((v - a) * sgn >= 0 ? (SHED_LOW * (e1 - v)) / (e1 - a) : (SHED_RIDGE * (v - e2)) / (a - e2));
  return { P, du: new V3(ca, 0, sa), dv: new V3(-sa, 0, ca), hl: r.hl, hw: r.hw, a, sgn, e1, e2, T, y };
}

/** A planar polygon's normal, turned toward `toward`. */
function normalOf(ps: THREE.Vector3[], toward: THREE.Vector3): THREE.Vector3 {
  const n = new V3().subVectors(ps[1], ps[0]).cross(new V3().subVectors(ps[2], ps[0])).normalize();
  return n.dot(toward) < 0 ? n.negate() : n;
}

/** A slope of roof as a convex collider (its top and the same 0.2 m lower). */
function roofSolid(ctx: ExteriorCtx, ps: THREE.Vector3[]): void {
  const c = ps.reduce((s, p) => s.add(p), new V3()).multiplyScalar(1 / ps.length);
  const arr: number[] = [];
  for (const p of ps) arr.push(p.x - c.x, p.y - c.y, p.z - c.z, p.x - c.x, p.y - c.y - 0.2, p.z - c.z);
  ctx.physics.tag(ctx.physics.addConvex(new Float32Array(arr), c.x, c.y, c.z), 'rock');
}

/** A box along the frame: u0..u1, v0..v1, y0..y1 (relative to the wall top). */
function fbox(g: GeoBuilder, f: Frame, col: THREE.Color, u0: number, u1: number, v0: number, v1: number, y0: number, y1: number): void {
  const c = f.P((u0 + u1) / 2, (v0 + v1) / 2, f.T + (y0 + y1) / 2);
  box(g, placed(c.x, c.y, c.z, Math.atan2(-f.du.z, f.du.x)), Math.abs(u1 - u0), y1 - y0, Math.abs(v1 - v0), col);
}

/** The roof: the low slope, the glazing, the long slope, flashings, fascias and bargeboards. */
function roof(ctx: ExteriorCtx, f: Frame, s: Shared, style: ShedStyle): void {
  const { P, T, a, e1, e2, hl } = f;
  const L = hl + 0.4;
  const sheet = style.roof === 'rust' ? s.g.rust : s.g.sheet;
  const col = style.roof === 'rust' ? new THREE.Color(0.74, 0.66, 0.62) : new THREE.Color(style.roof).multiplyScalar(1.6);
  const UPV = new V3(0, 1, 0);
  const slopeLen = (v0: number, v1: number) => Math.hypot(v1 - v0, f.y(v1) - f.y(v0));
  // The low slope, then the long one: UVs along the eaves and down the slope (the sheets' ridges run down it).
  const low = [P(-L, e1, T), P(L, e1, T), P(L, a, T + SHED_LOW), P(-L, a, T + SHED_LOW)];
  const lowLen = slopeLen(e1, a);
  face(sheet, low, normalOf(low, UPV), col, (p) => {
    const u = (p.x - P(0, 0, 0).x) * f.du.x + (p.z - P(0, 0, 0).z) * f.du.z;
    const onRidge = Math.abs(p.y - (T + SHED_LOW)) < 0.01;
    return [u, onRidge ? lowLen : 0];
  });
  roofSolid(ctx, low);
  const long = [P(-L, a, T + SHED_RIDGE), P(L, a, T + SHED_RIDGE), P(L, e2, T), P(-L, e2, T)];
  const longLen = slopeLen(a, e2);
  face(sheet, long, normalOf(long, UPV), col.clone().multiplyScalar(0.92), (p) => {
    const u = (p.x - P(0, 0, 0).x) * f.du.x + (p.z - P(0, 0, 0).z) * f.du.z;
    const onRidge = Math.abs(p.y - (T + SHED_RIDGE)) < 0.01;
    return [u, onRidge ? 0 : longLen];
  });
  roofSolid(ctx, long);
  // The glazing: a vertical band facing the low side (north), from the low slope up to the ridge.
  const out = f.dv.clone().multiplyScalar(f.sgn);
  const gl = [P(-L, a, T + SHED_LOW), P(L, a, T + SHED_LOW), P(L, a, T + SHED_RIDGE - 0.12), P(-L, a, T + SHED_RIDGE - 0.12)];
  face(s.g.glaze, gl, out, new THREE.Color(1, 1, 1), (p) => {
    const u = (p.x - P(0, 0, 0).x) * f.du.x + (p.z - P(0, 0, 0).z) * f.du.z;
    return [u / 4, (p.y - T - SHED_LOW) / 4];
  });
  // (Its collider, so nothing walks through the band from the low slope.)
  const gc = [P(-L, a, T + SHED_LOW), P(L, a, T + SHED_LOW), P(L, a, T + SHED_RIDGE), P(-L, a, T + SHED_RIDGE)];
  const gm = gc.reduce((q, p) => q.add(p), new V3()).multiplyScalar(0.25);
  const arr: number[] = [];
  for (const p of gc) arr.push(p.x - gm.x, p.y - gm.y, p.z - gm.z, p.x - gm.x - out.x * 0.1, p.y - gm.y, p.z - gm.z - out.z * 0.1);
  ctx.physics.tag(ctx.physics.addConvex(new Float32Array(arr), gm.x, gm.y, gm.z), 'rock');
  // Steel posts in the band every 2 m, the flashing over its top and the sill at its foot.
  for (let u = -L + 1; u < L - 0.5; u += 2) fbox(s.g.paint, f, C.steel, u - 0.05, u + 0.05, a - f.sgn * 0.02, a + f.sgn * 0.08, SHED_LOW, SHED_RIDGE - 0.1);
  fbox(s.g.paint, f, C.flashing, -L, L, a - f.sgn * 0.15, a + f.sgn * 0.3, SHED_RIDGE - 0.14, SHED_RIDGE + 0.06);
  fbox(s.g.paint, f, C.flashing, -L, L, a - f.sgn * 0.05, a + f.sgn * 0.25, SHED_LOW - 0.05, SHED_LOW + 0.08);
  // Dark fascia boards along both eaves.
  for (const e of [e1, e2]) fbox(s.g.paint, f, C.board, -L, L, e - Math.sign(e) * 0.03, e + Math.sign(e) * 0.03, -0.22, 0.04);
  // Bargeboards along the gables' edges (both ends), following the profile: the low slope, the glazing's end, the
  // long slope.
  const segs: [number, number, number, number][] = [[e1, 0, a, SHED_LOW], [a, SHED_LOW, a, SHED_RIDGE], [a, SHED_RIDGE, e2, 0]];
  for (const ue of [-L, L]) {
    for (const [v0, y0, v1, y1] of segs) {
      const p0 = P(ue, v0, T + y0 + 0.06);
      const p1 = P(ue, v1, T + y1 + 0.06);
      const len = p0.distanceTo(p1);
      const mid = p0.clone().add(p1).multiplyScalar(0.5);
      const dir = new V3().subVectors(p1, p0).normalize();
      // The board's length along its edge, its width in the gable's plane, its thickness along the ridge.
      const xAxis = f.du.clone();
      const yAxis = new V3().crossVectors(dir, xAxis).normalize();
      const m = new THREE.Matrix4().makeBasis(xAxis, yAxis, dir).setPosition(mid.addScaledVector(yAxis, yAxis.y < 0 ? 0.12 : -0.12));
      box(s.g.paint, m, 0.06, 0.3, len + 0.05, C.board);
    }
  }
}

/**
 * The gables at both ends of the frame: stone, the profile's two parts (the low side and the long one, both convex),
 * 0.3 m thick, a glazed panel high under the long slope; a steel lintel and posts where no wall stands below.
 */
function gables(ctx: ExteriorCtx, f: Frame, s: Shared, style: ShedStyle): void {
  const { P, T, a, hl, hw, sgn } = f;
  const stone = style.wall === 'block' ? s.g.block : s.g.rubble;
  const white = new THREE.Color(1, 1, 1);
  // (The rubble's grey-brown is the paint under its layer; the cut blocks' layer replaces the colour.)
  const stoneCol = style.wall === 'block' ? white : C.rubble;
  const vLow = sgn * hw;
  const vLong = -sgn * hw;
  for (const end of [-1, 1]) {
    const uo = end * hl;
    const ui = end * (hl - 0.3);
    const outN = f.du.clone().multiplyScalar(end);
    const parts: [number, number][][] = [
      [[vLow, 0], [vLow, f.y(vLow)], [a, SHED_LOW], [a, 0]],
      [[a, 0], [a, SHED_RIDGE], [vLong, f.y(vLong)], [vLong, 0]],
    ];
    for (const part of parts) {
      face(stone, part.map(([v, y]) => P(uo, v, T + y)), outN, stoneCol);
      face(stone, part.map(([v, y]) => P(ui, v, T + y)), outN.clone().negate(), stoneCol);
      const pts = [...part.map(([v, y]) => P(uo, v, T + y)), ...part.map(([v, y]) => P(ui, v, T + y))];
      const c = pts.reduce((q, p) => q.add(p), new V3()).multiplyScalar(1 / pts.length);
      const arr: number[] = [];
      for (const p of pts) arr.push(p.x - c.x, p.y - c.y, p.z - c.z);
      ctx.physics.tag(ctx.physics.addConvex(new Float32Array(arr), c.x, c.y, c.z), 'rock');
    }
    // The glazed panel high in the gable under the long slope, in a dark frame.
    const d = -sgn;
    const va = a + d * 0.5;
    const yb = SHED_LOW + 0.2;
    const top0 = f.y(va) - 0.45;
    // Where the slope, 0.45 m in, comes down to 0.3 m over the panel's foot.
    const vb = f.e2 + ((yb + 0.75) * (a - f.e2)) / SHED_RIDGE;
    if (top0 > yb + 0.6) {
      const uu = end * (hl + 0.025);
      const poly = [P(uu, va, T + yb), P(uu, va, T + top0), P(uu, vb, T + yb + 0.3), P(uu, vb, T + yb)];
      fbox(s.g.paint, f, C.steel, uo - end * 0.02, uo + end * 0.05, Math.min(va, vb) - 0.1, Math.max(va, vb) + 0.1, yb - 0.1, yb);
      face(s.g.glaze, poly, outN, white, (p) => {
        const v = (p.x - P(0, 0, 0).x) * f.dv.x + (p.z - P(0, 0, 0).z) * f.dv.z;
        return [v / 4, (p.y - T) / 4];
      });
    }
    // Where no wall stands under the gable (a notch in the outline): a steel lintel, and posts at its ends.
    let run: number | null = null;
    const flush = (v1: number) => {
      if (run === null) return;
      const v0 = run;
      run = null;
      if (Math.abs(v1 - v0) < 0.8) return;
      fbox(s.g.paint, f, C.post, uo - end * 0.3, uo, Math.min(v0, v1), Math.max(v0, v1), -0.35, 0.02);
      for (const v of [v0, v1]) {
        const base = P(uo - end * 0.15, v, 0);
        const gy = ctx.ground.heightAt(base.x, base.z);
        const h = T - 0.35 - gy;
        if (h < 0.5) continue;
        fbox(s.g.paint, f, C.post, uo - end * 0.25, uo - end * 0.05, v - 0.1, v + 0.1, gy - T, -0.35);
        ctx.physics.addBox({ x: base.x, y: gy + h / 2, z: base.z, hx: 0.1, hy: h / 2, hz: 0.1, rotY: Math.atan2(-f.du.z, f.du.x) });
      }
    };
    for (let v = -hw + 0.25; v <= hw - 0.25 + 1e-6; v += 0.25) {
      const q = P(end * (hl - 0.15), v, 0);
      const inside = pointInPoly(q.x, q.z, ctx.pts);
      if (!inside && run === null) run = v;
      if (inside) flush(v);
    }
    flush(hw - 0.25);
  }
}

/** Blue drums beside the main door (on the side away from the mechanic's usual spot), with colliders. */
function drums(ctx: ExteriorCtx, s: Shared): void {
  const e = ctx.built?.entrance;
  if (!e) return;
  const fx = Math.sin(e.facing);
  const fz = Math.cos(e.facing);
  const lx = -fz;
  const lz = fx;
  const spots: [number, number][] = [[5.2, 0.7], [5.85, 0.75], [5.5, 1.3]];
  for (const [side, out] of spots) {
    const x = e.doorX + fx * out - lx * side;
    const z = e.doorZ + fz * out - lz * side;
    if (pointInPoly(x, z, ctx.pts)) continue;
    const gy = ctx.ground.heightAt(x, z);
    const drum = new THREE.CylinderGeometry(0.29, 0.29, 0.88, 14);
    drum.translate(x, gy + 0.44, z);
    addGeo(s.g.paint, drum, C.drum);
    const lid = new THREE.CylinderGeometry(0.27, 0.27, 0.03, 14);
    lid.translate(x, gy + 0.895, z);
    addGeo(s.g.paint, lid, C.drumLid);
    ctx.physics.addCylinder(x, gy + 0.44, z, 0.44, 0.3);
  }
}

/** A three.js geometry into a builder in one colour. */
function addGeo(g: GeoBuilder, geo: THREE.BufferGeometry, col: THREE.Color): void {
  const gg = geo.index ? geo.toNonIndexed() : geo;
  const pos = gg.getAttribute('position');
  const nor = gg.getAttribute('normal');
  for (let i = 0; i + 2 < pos.count; i += 3) {
    const ids = [0, 1, 2].map((j) => g.vert(new V3().fromBufferAttribute(pos, i + j), new V3().fromBufferAttribute(nor, i + j), 0, 0, 1, 0, col));
    g.tri(ids[0], ids[1], ids[2]);
  }
  if (gg !== geo) gg.dispose();
  geo.dispose();
}

// ------------------------------------------------------------------ the exterior

/** A workshop's exterior in one of the styles: its walls go to rows of the shared atlas, build() adds the rest. */
export function shed(style: ShedStyle): CustomExterior {
  let walls: { see: RowWalls; facade: RowWalls; plinth: GeoBuilder } | null = null;
  return {
    ownRoof: true,
    // The paint is in the atlas: the walls' vertex colour stays white.
    wall: '#ffffff',
    walls(B: ShellBuilders): ShellBuilders {
      walls = { see: new RowWalls(ROW[style.wall]), facade: new RowWalls(ROW[style.wall]), plinth: new GeoBuilder() };
      return { ...B, see: walls.see, facade: walls.facade, plain: walls.plinth };
    },
    build(ctx: ExteriorCtx): void {
      const H = ctx.built?.openings.storeyH ?? ctx.storeyH;
      const s = shared(ctx, H);
      if (walls) {
        s.g.see.append(walls.see);
        s.g.facade.append(walls.facade);
        s.g.paint.append(walls.plinth);
        walls = null;
      }
      const f = frameOf(ctx);
      roof(ctx, f, s, style);
      gables(ctx, f, s, style);
      if (style.drums) drums(ctx, s);
      refresh(ctx, s);
    },
  };
}

/**
 * Stone walls in one of the styles under world.ts's own gable roof (the Store: rubble walls, yellow-trimmed windows;
 * world.ts's gables take `wall`, the rubble's colour).
 */
export function stoneWalls(style: ShedStyle, wall: string): CustomExterior {
  let walls: { see: RowWalls; facade: RowWalls; plinth: GeoBuilder } | null = null;
  return {
    wall,
    walls(B: ShellBuilders): ShellBuilders {
      walls = { see: new RowWalls(ROW[style.wall]), facade: new RowWalls(ROW[style.wall]), plinth: new GeoBuilder() };
      return { ...B, see: walls.see, facade: walls.facade, plain: walls.plinth };
    },
    build(ctx: ExteriorCtx): void {
      const s = shared(ctx, ctx.built?.openings.storeyH ?? ctx.storeyH);
      if (walls) {
        s.g.see.append(walls.see);
        s.g.facade.append(walls.facade);
        s.g.paint.append(walls.plinth);
        walls = null;
      }
      if (style.drums) drums(ctx, s);
      refresh(ctx, s);
    },
  };
}

/** The workshops by their mapped names, each in its style as filmed (or, unfilmed, as its neighbours). */
export const WORKSHOP_SHEDS: Record<string, CustomExterior> = {
  'Carpentry Workshop': shed({ wall: 'rubble', roof: 'rust' }),
  'Sheet Metal Workshop': shed({ wall: 'rubble', roof: 'rust', drums: true }),
  'Plumbing Workshop': shed({ wall: 'rubble', roof: '#2f6fb0' }),
  'Welding/Fabrication Workshop': shed({ wall: 'yellow', roof: 'rust', drums: true }),
  'Electrical Lab': shed({ wall: 'block', roof: '#c9c8c0' }),
  'Automobile Workshop I': shed({ wall: 'rubble', roof: 'rust', drums: true }),
  'Fitting and Maintainance Workshop': shed({ wall: 'rubble', roof: 'rust' }),
  'Machining Workshop': shed({ wall: 'yellow', roof: 'rust' }),
  'Automobile Workshop II': shed({ wall: 'rubble', roof: '#7d958d', drums: true }),
  'Department of Mechanical and Automobile Engineering': shed({ wall: 'yellow', roof: 'rust' }),
  // The Store south of them (1:36-1:44): a stone gable end on its bank over the road.
  Store: stoneWalls({ wall: 'rubble', roof: 'rust', drums: true }, '#8a8273'),
};
