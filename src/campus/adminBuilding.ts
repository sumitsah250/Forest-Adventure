// The Administration building (प्रशासकीय भवन) as it stands, from photographs of its front: two halves of coursed
// grey-tan stone, two storeys, with white-framed windows under ochre concrete bands at each storey's window heads.
// Each half has a green metal gable roof whose ridge runs front to back near the gap between them: a short steep
// slope down to the gap, a long shallow one outward (the drone measured 2.6 m from eaves to ridge), and the stone
// carried up into the gables. The east half's stair hall ends toward the front in a round stone drum under a
// cream overhanging cap. A maroon footbridge with its name joins the halves on the first floor (bridges.ts), solar
// panels stand above it, and the campus's blue board stands in front of the gap.
//
// Registered in customExteriors.ts: world.ts builds the walls (interior.ts the windows and inside), sending their
// outside faces to the builders here (walls), and leaves the roof to build().

import * as THREE from 'three';
import { GeoBuilder } from '../render/geoBuilder.ts';
import { TILE_M, loadSurface, surfaceMaterial } from '../render/textureLibrary.ts';
import { surfaceOf, worldTex, type WorldLayer } from '../render/worldTex.ts';
import type { CustomExterior, ExteriorCtx } from './customExteriors.ts';
import { box, clipX, face, grow, outward, placed } from './exteriorKit.ts';
import type { Pt } from './geo.ts';
import type { ShellBuilders } from './interior.ts';

/** Window frames and sills (the walls' vertex colour: the stone layer replaces it everywhere else). */
const FRAME = '#efebe1';
/** The bands over the windows, the eaves' fascia boards, the drum's cap, the eaves' painted underside. */
const BAND = new THREE.Color('#cfae66');
const FASCIA = new THREE.Color('#3b2c24');
const CAP = new THREE.Color('#e6dcc4');
const SOFFIT = new THREE.Color('#e3dccb');
/** Eaves and gable overhang (m). */
const OVER = 0.5;
/** A wall piece narrower than this keeps no painted window: plain stone (the drum's facets, strips by corners). */
const NARROW = 1.2;

/** One half: its ridge (a line along z at x = ridge) and how far the eaves reach over the gap. */
interface HalfSpec {
  ridge: number;
  /** The gap side's overhang (the east half's stair hall stands right under that edge). */
  overGap: number;
  /** World x of the wall facing the gap. */
  gapX: number;
  /** Walls in front of x < this are the stair hall's and drum's: no bands on them, a cap over them (east half). */
  hallBelowX?: number;
}

// ------------------------------------------------------------------ materials (shared by both halves)

/** The bay texture of interior.ts's window rectangle (52..204 across, 54..172 down a 256 px bay): white frames. */
const WX = 52;
const WY = 54;
const WW = 152;
const WH = 118;

/** A bay and storey of stone wall with its window: frame, mullions, transom and sill in white. `see`: open panes. */
function windowMap(see: boolean): THREE.CanvasTexture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, s, s);
  // Frame and sill.
  g.fillStyle = '#f4f1ea';
  g.fillRect(WX - 8, WY - 8, WW + 16, WH + 16);
  g.fillRect(WX - 14, WY + WH + 6, WW + 28, 10);
  g.fillStyle = 'rgba(0,0,0,0.28)';
  g.fillRect(WX - 14, WY + WH + 16, WW + 28, 5);
  // Glass (or the open panes: the same two-by-two openings the shared bay cuts, so the inside face matches).
  const tr = Math.round(WH * 0.32);
  if (see) {
    for (const [x0, x1] of [[WX, WX + WW / 2 - 4], [WX + WW / 2 + 4, WX + WW]]) {
      g.clearRect(x0, WY, x1 - x0, tr);
      g.clearRect(x0, WY + tr + 6, x1 - x0, WH - tr - 6);
    }
  } else {
    const gr = g.createLinearGradient(WX, WY, WX + WW, WY + WH);
    gr.addColorStop(0, '#4c5c66');
    gr.addColorStop(0.45, '#2a333a');
    gr.addColorStop(0.55, '#55656e');
    gr.addColorStop(1, '#232b31');
    g.fillStyle = gr;
    g.fillRect(WX, WY, WW, WH);
  }
  // White mullions (four panes a side) and the transom.
  g.fillStyle = '#f4f1ea';
  g.fillRect(WX + WW / 2 - 4, WY, 8, WH);
  g.fillRect(WX, WY + tr, WW, 6);
  for (const k of [1, 3, 5, 7]) if (k !== 4) g.fillRect(WX + (WW * k) / 8 - 2, WY, 4, WH);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Where the stone shows on a bay: white everywhere but the window, its frame and its sill. */
function stoneMask(): THREE.CanvasTexture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, s, s);
  g.fillStyle = '#000000';
  g.fillRect(WX - 8, WY - 8, WW + 16, WH + 16);
  g.fillRect(WX - 14, WY + WH + 6, WW + 28, 16);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

type Mats = Record<'see' | 'facade' | 'stone' | 'paint' | 'tin' | 'panel', THREE.MeshStandardMaterial>;
let mats: Mats | null = null;

/**
 * The stone (rough_block_wall, laid at its TILE_M so the blocks come out the photographed 25-35 cm), read by world
 * position over the walls; the paint with the painted concrete's grain; the roofs' corrugated sheet. The surfaces
 * were all loaded before the buildings went up (world.ts), so the layers go on before anything is drawn.
 */
function materials(): Mats {
  if (mats) return mats;
  const mask = stoneMask();
  const m: Mats = {
    see: new THREE.MeshStandardMaterial({ map: windowMap(true), vertexColors: true, roughness: 1, alphaTest: 0.5 }),
    facade: new THREE.MeshStandardMaterial({ map: windowMap(false), vertexColors: true, roughness: 1 }),
    stone: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }),
    paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 }),
    // (Until the campus's corrugated sheet arrives, below.)
    tin: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.3, side: THREE.DoubleSide }),
    panel: new THREE.MeshStandardMaterial({ color: '#1d2a3a', roughness: 0.25, metalness: 0.4 }),
  };
  void loadSurface('rough_block_wall').then((set) => {
    const surface = surfaceOf(set);
    // The scan is a darker stone than this building's: lifted to the photographed stones' mean (sRGB about
    // 168, 154, 128 in daylight, 1.55 times the scan's in linear light).
    const tint = new THREE.Color().setRGB(1.55, 1.55, 1.58, THREE.LinearSRGBColorSpace);
    const layer = (weight?: string): WorldLayer => ({
      // (No antiTile: its second, turned read would set the courses on a slant.)
      surface, scale: TILE_M.rough_block_wall, mode: 'replace', tint, relief: 1, ...(weight ? { weight } : {}),
    });
    worldTex(m.see, { key: 'admin-stone-see', normals: true, maskTex: mask, layers: [layer('wtM.r')] });
    worldTex(m.facade, { key: 'admin-stone-wall', normals: true, maskTex: mask, layers: [layer('wtM.r')] });
    worldTex(m.stone, { key: 'admin-stone', normals: true, layers: [layer()] });
  });
  void loadSurface('painted_concrete').then((set) => {
    worldTex(m.paint, {
      key: 'admin-paint', normals: true,
      layers: [{ surface: surfaceOf(set), scale: TILE_M.painted_concrete, mode: 'detail', albedo: 0.5, relief: 0.4 }],
    });
  });
  // The campus's sheet roofs: the corrugated set as world.ts's tin, copied into this material (it may already be in a
  // merged mesh by the time the set arrives).
  void surfaceMaterial('corrugated_iron', { vertexColors: true, side: THREE.DoubleSide }).then((t) => {
    m.tin.copy(t);
    m.tin.needsUpdate = true;
  });
  mats = m;
  return m;
}

// ------------------------------------------------------------------ geometry helpers (exteriorKit.ts)

/** Sends wall pieces narrower than NARROW to plain stone (no window squeezed into a drum's facet). */
class NarrowToStone extends GeoBuilder {
  private readonly stone: GeoBuilder;

  constructor(stone: GeoBuilder) {
    super();
    this.stone = stone;
  }

  override quad(a: number, b: number, c: number, d: number): void {
    const P = (i: number) => new THREE.Vector3(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]);
    const pa = P(a);
    const pd = P(d);
    if (Math.hypot(pd.x - pa.x, pd.z - pa.z) >= NARROW) {
      super.quad(a, b, c, d);
      return;
    }
    const n = new THREE.Vector3(this.nor[a * 3], this.nor[a * 3 + 1], this.nor[a * 3 + 2]);
    const ids = [a, b, c, d].map((i) => this.stone.vert(P(i), n, 0, 0));
    this.stone.quad(ids[0], ids[1], ids[2], ids[3]);
  }
}

// ------------------------------------------------------------------ the parts

/** The roof of one half: the asymmetric gable, its painted underside, fascia boards, and the stone gables. */
function roof(ctx: ExteriorCtx, spec: HalfSpec, tin: GeoBuilder, paint: GeoBuilder, stone: GeoBuilder): void {
  const poly = ctx.b.roofPts ?? ctx.pts;
  const xs = poly.map((p) => p[0]);
  const xa = Math.min(...xs);
  const xb = Math.max(...xs);
  const rise = ctx.b.roofRise ?? 2.6;
  const top = ctx.top;
  const xr = spec.ridge;
  const ka = rise / (xr - xa);
  const kb = rise / (xb - xr);
  /** Height of the roof's top surface over x. */
  const h = (x: number) => top + (x <= xr ? (x - xa) * ka : (xb - x) * kb);
  const overA = spec.gapX === xa ? spec.overGap : OVER;
  const overB = spec.gapX === xb ? spec.overGap : OVER;
  // The roof's edge: the outline under it pushed out by the overhang (all round its notches, so a recessed wall
  // keeps a 0.5 m eave rather than the whole block's), held back over the gap where the stair hall stands.
  const edge = grow(poly, OVER).map(([x, z]) => [Math.min(xb + overB, Math.max(xa - overA, x)), z] as Pt);
  const roofCol = new THREE.Color(ctx.b.roof ?? '#6c8c80').multiplyScalar(12);
  // The two slopes, each the edge clipped at the ridge; corrugations run down each (u along the ridge, v down the
  // slope, in metres). The painted underside a few centimetres below.
  for (const [side, k] of [[-1, ka], [1, -kb]] as [number, number][]) {
    const part = clipX(edge, xr, side < 0);
    if (part.length < 3) continue;
    const n = new THREE.Vector3(-k, 1, 0).normalize();
    const slope = Math.sqrt(1 + k * k);
    const contour = part.map((p) => new THREE.Vector2(p[0], p[1]));
    for (const tri of THREE.ShapeUtils.triangulateShape(contour, [])) {
      const ps = tri.map((i) => new THREE.Vector3(part[i][0], h(part[i][0]), part[i][1]));
      face(tin, ps, n, roofCol, (p) => [p.z, Math.abs(p.x - xr) * slope]);
      face(paint, ps.map((p) => p.clone().setY(p.y - 0.07)), n.clone().negate(), SOFFIT);
    }
  }
  // Fascia: a dark board round the roof's edge (as photographed), following the slope up the gables.
  const FH = 0.22;
  for (let i = 0; i < edge.length; i += 1) {
    const a = edge[i];
    const c = edge[(i + 1) % edge.length];
    if (Math.hypot(c[0] - a[0], c[1] - a[1]) < 0.02) continue;
    const [nx, nz] = outward(edge, i);
    const n = new THREE.Vector3(nx, 0, nz);
    const run: Pt[] = [a];
    if ((a[0] - xr) * (c[0] - xr) < 0) run.push([xr, a[1] + ((c[1] - a[1]) * (xr - a[0])) / (c[0] - a[0])]);
    run.push(c);
    for (let k = 0; k + 1 < run.length; k += 1) {
      const p = run[k];
      const q = run[k + 1];
      const V = (r: Pt, dy: number, inset = 0) => new THREE.Vector3(r[0] - nx * inset, h(r[0]) + dy, r[1] - nz * inset);
      face(paint, [V(p, 0.03), V(q, 0.03), V(q, 0.03 - FH), V(p, 0.03 - FH)], n, FASCIA);
      face(paint, [V(p, 0.03 - FH), V(q, 0.03 - FH), V(q, 0.03 - FH, 0.05), V(p, 0.03 - FH, 0.05)], new THREE.Vector3(0, -1, 0), FASCIA);
    }
  }
  // The stone carried up from the wall tops to the roof, on every wall under it (the gables, and the short walls
  // the long slope passes over).
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i];
    const c = poly[(i + 1) % poly.length];
    const [nx, nz] = outward(poly, i);
    const n = new THREE.Vector3(nx, 0, nz);
    const run: Pt[] = [a];
    if ((a[0] - xr) * (c[0] - xr) < 0) {
      const t = (xr - a[0]) / (c[0] - a[0]);
      run.push([xr, a[1] + (c[1] - a[1]) * t]);
    }
    run.push(c);
    for (let k = 0; k + 1 < run.length; k += 1) {
      const p = run[k];
      const q = run[k + 1];
      const hp = h(p[0]) - 0.08;
      const hq = h(q[0]) - 0.08;
      if (hp - top < 0.02 && hq - top < 0.02) continue;
      const ps = [new THREE.Vector3(p[0], top, p[1]), new THREE.Vector3(p[0], Math.max(top, hp), p[1]), new THREE.Vector3(q[0], Math.max(top, hq), q[1]), new THREE.Vector3(q[0], top, q[1])];
      face(stone, hp - top < 0.02 || hq - top < 0.02 ? ps.filter((_, j) => !(j === 1 && hp - top < 0.02) && !(j === 2 && hq - top < 0.02)) : ps, n, new THREE.Color(1, 1, 1));
    }
  }
}

/** The ochre bands over each storey's windows: round every wall but the stair hall's. */
function bands(ctx: ExteriorCtx, spec: HalfSpec, paint: GeoBuilder): void {
  const pts = ctx.pts;
  const OUT = 0.09;
  const H = 0.36;
  const ring = grow(pts, OUT);
  const on = pts.map((p, i) => {
    const c = pts[(i + 1) % pts.length];
    return spec.hallBelowX === undefined || (p[0] + c[0]) / 2 >= spec.hallBelowX;
  });
  for (let s = 0; s < ctx.storeys; s += 1) {
    // From the window frames' top (interior.ts's window rectangle, 8 px of frame above it) up 36 cm.
    const y0 = ctx.floor + (s + 1 - 46 / 256) * ctx.storeyH;
    const y1 = Math.min(ctx.top - 0.02, y0 + H);
    if (y1 - y0 < 0.1) continue;
    for (let i = 0; i < pts.length; i += 1) {
      if (!on[i]) continue;
      const j = (i + 1) % pts.length;
      const [nx, nz] = outward(pts, i);
      const n = new THREE.Vector3(nx, 0, nz);
      const A = pts[i], C = pts[j], Ao = ring[i], Co = ring[j];
      const V = (p: Pt, y: number) => new THREE.Vector3(p[0], y, p[1]);
      face(paint, [V(Ao, y0), V(Ao, y1), V(Co, y1), V(Co, y0)], n, BAND);
      face(paint, [V(A, y1), V(C, y1), V(Co, y1), V(Ao, y1)], new THREE.Vector3(0, 1, 0), BAND);
      face(paint, [V(A, y0), V(Ao, y0), V(Co, y0), V(C, y0)], new THREE.Vector3(0, -1, 0), BAND.clone().multiplyScalar(0.8));
      // Square ends where the band stops at the stair hall.
      for (const [end, endOut, other] of [[A, Ao, (i - 1 + pts.length) % pts.length], [C, Co, j]] as [Pt, Pt, number][]) {
        if (on[other]) continue;
        const dx = endOut[0] - end[0];
        const dz = endOut[1] - end[1];
        const en = new THREE.Vector3(-dz, 0, dx).normalize();
        face(paint, [V(end, y0), V(end, y1), V(endOut, y1), V(endOut, y0)], en, BAND);
        face(paint, [V(end, y0), V(end, y1), V(endOut, y1), V(endOut, y0)], en.clone().negate(), BAND);
      }
    }
  }
}

/** The stair hall's flat roof: a cream slab overhanging its walls and the drum, flush where it meets the main block. */
function hallCap(ctx: ExteriorCtx, spec: HalfSpec, paint: GeoBuilder): void {
  if (spec.hallBelowX === undefined) return;
  const limit = spec.gapX;
  // The hall's own run of corners (x below hallBelowX), with the corner on the gap-side wall at each end of it.
  const pts = ctx.pts;
  const inHall = pts.map((p) => p[0] < spec.hallBelowX!);
  const start = inHall.findIndex((v, i) => v && !inHall[(i - 1 + pts.length) % pts.length]);
  if (start < 0) return;
  const hall: Pt[] = [pts[(start - 1 + pts.length) % pts.length]];
  for (let k = 0; k < pts.length && inHall[(start + k) % pts.length]; k += 1) hall.push(pts[(start + k) % pts.length]);
  hall.push(pts[(start + hall.length - 1) % pts.length]);
  if (hall.length < 3) return;
  const outline = grow(hall, 0.32).map(([x, z]) => [Math.min(x, limit), z] as Pt);
  const y0 = ctx.top - 0.04;
  const y1 = ctx.top + 0.3;
  const contour = outline.map((p) => new THREE.Vector2(p[0], p[1]));
  for (const tri of THREE.ShapeUtils.triangulateShape(contour, [])) {
    face(paint, tri.map((k) => new THREE.Vector3(outline[k][0], y1, outline[k][1])), new THREE.Vector3(0, 1, 0), CAP);
    face(paint, tri.map((k) => new THREE.Vector3(outline[k][0], y0, outline[k][1])), new THREE.Vector3(0, -1, 0), CAP.clone().multiplyScalar(0.85));
  }
  for (let i = 0; i < outline.length; i += 1) {
    const a = outline[i];
    const c = outline[(i + 1) % outline.length];
    if (Math.abs(a[0] - limit) < 1e-3 && Math.abs(c[0] - limit) < 1e-3) continue;
    const [nx, nz] = outward(outline, i);
    face(paint, [new THREE.Vector3(a[0], y0, a[1]), new THREE.Vector3(a[0], y1, a[1]), new THREE.Vector3(c[0], y1, c[1]), new THREE.Vector3(c[0], y0, c[1])], new THREE.Vector3(nx, 0, nz), CAP);
  }
}

/** Solar panels on a steel frame over the footbridge, across the gap, tilted to the south. */
function solar(ctx: ExteriorCtx, paint: GeoBuilder, panels: GeoBuilder, gap: [number, number]): void {
  const deck = ctx.floor + ctx.storeyH;
  const y = deck + 2.55 + 0.17 + 0.75;
  const z = -131.3;
  const steel = new THREE.Color('#c9cbc6');
  const tilt = (25 * Math.PI) / 180;
  const n = 4;
  const w = (gap[1] - gap[0] - 0.2) / n;
  for (let k = 0; k < n; k += 1) {
    const x = gap[0] + 0.1 + w * (k + 0.5);
    // A panel 1 m deep, its upper edge to the north: it faces the southern sky.
    const m4 = new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(tilt, 0, 0)), new THREE.Vector3(1, 1, 1));
    box(panels, m4, w - 0.06, 0.04, 1.6, new THREE.Color(1, 1, 1));
    box(paint, m4.clone().multiply(new THREE.Matrix4().makeTranslation(0, -0.03, 0)), w, 0.02, 1.66, steel);
  }
  // Two legs each side down to the bridge's roof.
  for (const x of [gap[0] + 0.15, gap[1] - 0.15]) {
    for (const dz of [-0.6, 0.6]) {
      const yt = y + Math.sin(tilt) * -dz;
      box(paint, placed(x, (yt + deck + 2.67) / 2, z + dz * Math.cos(tilt)), 0.05, yt - deck - 2.67, 0.05, steel);
    }
  }
}

/** The campus's blue board (Tribhuvan University, Institute of Engineering, Pashchimanchal Campus) before the gap. */
/**
 * Where the campus's Nepal flag flies (world.ts puts its flagpole here): the board's east post, in front of the
 * stair drum's west side. The board runs 8 m west from it, so the gap between the halves is behind its east half.
 */
export const CAMPUS_FLAG: Pt = [95.5, -143.6];

function campusBoard(ctx: ExteriorCtx, x: number, z: number): void {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#17589e';
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = '#e9eef5';
  g.lineWidth = 8;
  g.strokeRect(10, 10, c.width - 20, c.height - 20);
  // The university's emblem: a star of two triangles in a ring.
  const ex = 130;
  const ey = 128;
  g.fillStyle = '#f4f1ea';
  g.beginPath();
  g.arc(ex, ey, 84, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#c8202a';
  g.beginPath();
  g.arc(ex, ey, 74, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#17589e';
  for (const r0 of [0, Math.PI]) {
    g.beginPath();
    for (let k = 0; k < 3; k += 1) {
      const a = r0 - Math.PI / 2 + (k * Math.PI * 2) / 3;
      const px = ex + Math.cos(a) * 66;
      const py = ey + Math.sin(a) * 66;
      if (k) g.lineTo(px, py);
      else g.moveTo(px, py);
    }
    g.closePath();
    g.fill();
  }
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  const cx = 612;
  g.font = '600 30px "Segoe UI", Arial, sans-serif';
  g.fillText('TRIBHUVAN UNIVERSITY', cx, 42);
  g.fillText('INSTITUTE OF ENGINEERING', cx, 80);
  g.font = '700 66px "Segoe UI", Arial, sans-serif';
  // (Kept clear of the emblem, which ends at 214 px.)
  g.fillText('PASHCHIMANCHAL CAMPUS', cx, 142, 760);
  g.font = '500 24px "Segoe UI", Arial, sans-serif';
  g.fillText('LAMACHAUR, POKHARA', cx, 205);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  // As photographed: about 8 m by 2 m, high over the way in (its foot about 4.6 m up, the bridge's solar panels
  // showing over its top), the gap behind its east half, held between two tall white posts with gold finials that
  // carry on up as flagpoles: the campus's Nepal flag on the east one (world.ts flagpole() stands at CAMPUS_FLAG,
  // its pole rising through the post), the campus flag on the west one.
  const W = 8.0;
  const H = W / 4;
  const y = ctx.ground.heightAt(x, z);
  const boardY = y + 4.6 + H / 2;
  const group = new THREE.Group();
  group.name = 'admin-campus-board';
  const front = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 }));
  front.position.set(x, boardY, z - 0.04);
  front.rotation.y = Math.PI;
  const back = new THREE.Mesh(new THREE.BoxGeometry(W + 0.1, H + 0.1, 0.06), new THREE.MeshStandardMaterial({ color: '#1d2f6b', roughness: 0.6 }));
  back.position.set(x, boardY, z);
  group.add(front, back);
  /** Geometries put together into one (so the posts and poles are one draw, the finials another). */
  const joined = (parts: THREE.BufferGeometry[]): THREE.BufferGeometry => {
    const flat = parts.map((p) => (p.index ? p.toNonIndexed() : p));
    const out = new THREE.BufferGeometry();
    for (const name of ['position', 'normal', 'uv']) {
      const size = flat[0].getAttribute(name).itemSize;
      const arr = new Float32Array(flat.reduce((s, p) => s + p.getAttribute(name).array.length, 0));
      let at = 0;
      for (const p of flat) {
        arr.set(p.getAttribute(name).array as Float32Array, at);
        at += p.getAttribute(name).array.length;
      }
      out.setAttribute(name, new THREE.BufferAttribute(arr, size));
    }
    return out;
  };
  const postTop = boardY + H / 2 + 0.3;
  // As high as the Nepal flag's pole (flagpole(): 9.4 m, its flag's middle at 8.3 m).
  const poleTop = y + 9.4;
  const posts: THREE.BufferGeometry[] = [];
  const finials: THREE.BufferGeometry[] = [];
  const flags: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const px = x + s * (W / 2 + 0.16);
    posts.push(new THREE.CylinderGeometry(0.1, 0.11, postTop - y + 0.2, 12).translate(px, (postTop + y - 0.2) / 2, z));
    finials.push(new THREE.SphereGeometry(0.14, 12, 8).translate(px, postTop + 0.1, z));
    ctx.physics.addCylinder(px, y, z, (postTop - y) / 2, 0.12);
    // (+x is east; the board faces north.) The east post's pole and flag are the campus flagpole's.
    if (s > 0) continue;
    posts.push(new THREE.CylinderGeometry(0.035, 0.045, poleTop - postTop, 8).translate(px, (poleTop + postTop) / 2, z));
    // The campus flag flies out west from the pole's top, away from the board, turned a little toward the road.
    const flag = new THREE.PlaneGeometry(1.5, 1.25);
    flag.translate(0.78, -0.65, 0);
    flag.rotateY(Math.PI + 0.35);
    flags.push(flag.translate(px, poleTop - 0.4, z));
  }
  const postMesh = new THREE.Mesh(joined(posts), new THREE.MeshStandardMaterial({ color: '#efede7', roughness: 0.55 }));
  const finialMesh = new THREE.Mesh(joined(finials), new THREE.MeshStandardMaterial({ color: '#c99a33', roughness: 0.3, metalness: 0.9 }));
  const flagMesh = new THREE.Mesh(joined(flags), new THREE.MeshStandardMaterial({ map: flagAtlas(), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8 }));
  group.add(postMesh, finialMesh, flagMesh);
  group.traverse((o) => {
    o.castShadow = true;
    o.receiveShadow = true;
  });
  ctx.group.add(group);
}

/** The campus flag (256 x 256): cream, an orange star of two triangles round a red disc. */
function flagAtlas(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f3ede0';
  g.fillRect(8, 18, 240, 220);
  const ex = 128;
  const ey = 128;
  g.fillStyle = '#e8792a';
  for (const r0 of [0, Math.PI]) {
    g.beginPath();
    for (let k = 0; k < 3; k += 1) {
      const a = r0 - Math.PI / 2 + (k * Math.PI * 2) / 3;
      if (k) g.lineTo(ex + Math.cos(a) * 70, ey + Math.sin(a) * 70);
      else g.moveTo(ex + Math.cos(a) * 70, ey + Math.sin(a) * 70);
    }
    g.closePath();
    g.fill();
  }
  g.fillStyle = '#c8202a';
  g.beginPath();
  g.arc(ex, ey, 22, 0, Math.PI * 2);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Turns a builder into a mesh in the campus group (shadows as the shared walls). */
function mesh(ctx: ExteriorCtx, g: GeoBuilder | null | undefined, mat: THREE.Material | (() => THREE.Material), name: string): void {
  if (!g || !g.idx.length) return;
  const m = new THREE.Mesh(g.build(), typeof mat === 'function' ? mat() : mat);
  m.castShadow = true;
  m.receiveShadow = true;
  m.name = name;
  ctx.group.add(m);
}

function half(spec: HalfSpec, extra?: (ctx: ExteriorCtx, paint: GeoBuilder, panels: GeoBuilder) => void): CustomExterior {
  let walls: { see: GeoBuilder; facade: GeoBuilder; stone: GeoBuilder } | null = null;
  return {
    ownRoof: true,
    wall: FRAME,
    walls(B: ShellBuilders): ShellBuilders {
      const stone = new GeoBuilder();
      walls = { see: new GeoBuilder(), facade: new NarrowToStone(stone), stone };
      return { ...B, facade: walls.facade, see: walls.see };
    },
    build(ctx: ExteriorCtx): void {
      const m = materials();
      const stone = walls?.stone ?? new GeoBuilder();
      const paint = new GeoBuilder();
      const tin = new GeoBuilder();
      const panels = new GeoBuilder();
      roof(ctx, spec, tin, paint, stone);
      bands(ctx, spec, paint);
      hallCap(ctx, spec, paint);
      extra?.(ctx, paint, panels);
      const ref = ctx.b.ref ?? 'admin';
      mesh(ctx, walls?.see, m.see, `${ref}-walls`);
      mesh(ctx, walls?.facade, m.facade, `${ref}-walls-solid`);
      mesh(ctx, stone, m.stone, `${ref}-stone`);
      mesh(ctx, paint, m.paint, `${ref}-paint`);
      mesh(ctx, panels, m.panel, `${ref}-solar`);
      mesh(ctx, tin, m.tin, `${ref}-roof`);
      walls = null;
    },
  };
}

/** The west half (Administration and Exam Sections): its ridge 5 m from the gap. */
export const ADMIN_WEST = half({ ridge: 86.0, overGap: OVER, gapX: 91.0 });

/** The east half: its ridge 3.4 m from the gap; the stair hall and drum (x < 100.1) under their own cap. */
export const ADMIN_EAST = half({ ridge: 103.5, overGap: 0, gapX: 100.1, hallBelowX: 100.0 }, (ctx, paint, panels) => {
  solar(ctx, paint, panels, [91.0, 95.2]);
  campusBoard(ctx, CAMPUS_FLAG[0] - 4.16, CAMPUS_FLAG[1]);
});
