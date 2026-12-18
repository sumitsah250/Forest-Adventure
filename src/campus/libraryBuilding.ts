// The WRC Library as photographed from the paved path east of its gate (IOE Pashchimanchal Campus, Pokhara).
//
// One storey of buff coursed stone blocks, rust-streaked under the eaves, on a slate-blue painted plinth band.
// The windows are long bands of white-framed casements, two by three panes over a low row of frosted wired
// glass, standing on a cream concrete sill and running up to a deep raw-concrete fascia beam. Above the beam a
// light grey roof slab overhangs and rises inward to the taller reading hall in the middle (the drone survey's
// raised part), whose walls are ochre yellow with a band of white clerestory windows. Ochre pilasters stand at
// the corners. The gate is in the recess on the east side: a dark slate canopy with lamps under its fascia over
// broad stone steps, the open double door in a white frame with a glazed transom, maroon timber panels at the
// recess's ends, and the black LIBRARY board with yellow letters beside the door.
//
// Registered in customExteriors.ts: world.ts builds the walls (interior.ts the window openings and the inside),
// sending their outside faces to the builders here (walls), and leaves the roof, the entrance and its board to
// build().

import * as THREE from 'three';
import { GeoBuilder } from '../render/geoBuilder.ts';
import { TILE_M, loadSurface } from '../render/textureLibrary.ts';
import { surfaceOf, worldTex, type WorldLayer } from '../render/worldTex.ts';
import type { CustomExterior, ExteriorCtx } from './customExteriors.ts';
import { box, face, mesh, outward, placed, slab } from './exteriorKit.ts';
import { polyArea, segDist, type Pt } from './geo.ts';
import type { ShellBuilders, WallOpening } from './interior.ts';

const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0);
const DOWN = new V3(0, -1, 0);

/** Paint and materials as photographed (sRGB; the photograph's warm grade taken out). */
const PAINT = {
  plinth: '#6f7076',
  sill: '#cfbd8f',
  frame: '#eeece6',
  yellow: '#ccb062',
  fascia: '#8f8b82',
  roof: '#a2a7a5',
  soffit: '#97948c',
  canopy: '#5a5d68',
  canopyUnder: '#5e6167',
  lamp: '#27292c',
  timber: '#62301b',
  step: '#a29b8b',
  glass: '#2d3437',
  board: '#151515',
};
const C = Object.fromEntries(Object.entries(PAINT).map(([k, v]) => [k, new THREE.Color(v)])) as Record<keyof typeof PAINT, THREE.Color>;

/** The fascia beam: its depth (m down from the wall top) and how far it stands out of the wall. */
const BEAM_H = 0.5;
const BEAM_OUT = 0.2;
/** The roof slab: its overhang past the walls, its edge's thickness, how far in the slope runs, and its rise. */
const OVER = 0.45;
const SLAB_T = 0.12;
const MARGIN = 2.6;
const RISE = 0.9;
/** The painted plinth band's top over the floor, and the pilasters' width on each face (m). */
const PLINTH_TOP = 0.25;
const PIER = 0.24;
/**
 * Where the library's north wall meets the Electronics block (x past this, along z -32.3): no eaves, beam or
 * pilaster there, so nothing pokes through the neighbour's wall into its rooms.
 */
const SHARED_FROM_X = 13.6;

// ------------------------------------------------------------------ the bay textures

/** A bay and storey is 256 px square; interior.ts cuts the window opening at 52..204 across, 54..172 down. */
const PX = 256;
const O0 = 52;
const O1 = 204;
const OPEN_TOP = 54;
const OPEN_BOT = 172;
/** The painted window band across the bay (its side lights are painted, the middle three casements open). */
const U0 = 24;
const U1 = 232;

interface Rows {
  plinth: number;
  sillTop: number;
  sillBot: number;
  head: number;
}

function rows(H: number): Rows {
  const y = (m: number) => Math.round(PX * (1 - m / H));
  const sillTop = Math.max(OPEN_BOT + 16, y(0.62));
  return { plinth: y(PLINTH_TOP), sillTop, sillBot: Math.max(sillTop + 6, y(0.5)), head: OPEN_TOP - 9 };
}

function canvas(): { c: HTMLCanvasElement; g: CanvasRenderingContext2D } {
  const c = document.createElement('canvas');
  c.width = c.height = PX;
  return { c, g: c.getContext('2d')! };
}

function tex(c: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Dark glass with the sky's reflection fading down it (a closed pane, or one with the room dark behind it). */
function glass(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  // (Light enough to sit beside the open panes, which show the lit reading room.)
  const gr = g.createLinearGradient(x, y, x + w * 0.5, y + h);
  gr.addColorStop(0, '#a2abad');
  gr.addColorStop(0.45, '#7a8386');
  gr.addColorStop(1, '#646c6f');
  g.fillStyle = gr;
  g.fillRect(x, y, w, h);
  // A curtain drawn behind some of them.
  g.fillStyle = 'rgba(150,138,112,0.16)';
  for (let k = x + 2; k < x + w; k += 6) g.fillRect(k, y, 2, h);
}

/** Frosted wired glass (the low row): pale grey-green with its wire mesh. */
function frosted(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number): void {
  g.fillStyle = '#a9aea8';
  g.fillRect(x, y, w, h);
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  g.strokeStyle = 'rgba(60,64,62,0.38)';
  g.lineWidth = 1;
  for (let k = -h; k < w; k += 5) {
    g.beginPath();
    g.moveTo(x + k, y);
    g.lineTo(x + k + h, y + h);
    g.moveTo(x + k + h, y);
    g.lineTo(x + k, y + h);
    g.stroke();
  }
  g.restore();
}

/** Panes in a grid of nx by ny inside a frame's opening, 3 px muntins between. */
function panes(x0: number, x1: number, y0: number, y1: number, nx: number, ny: number, each: (x: number, y: number, w: number, h: number) => void): void {
  const pw = (x1 - x0 - 3 * (nx - 1)) / nx;
  const ph = (y1 - y0 - 3 * (ny - 1)) / ny;
  for (let i = 0; i < nx; i += 1) for (let j = 0; j < ny; j += 1) each(x0 + i * (pw + 3), y0 + j * (ph + 3), pw, ph);
}

/**
 * A bay and storey of the library's wall: the slate plinth band, the cream sill and the white window band over it
 * (the colour where the stone layer is off). The middle casements' panes are cut out (the opening interior.ts
 * glazed behind them); the side lights are painted glass.
 */
function wallMap(H: number): THREE.CanvasTexture {
  const r = rows(H);
  const { c, g } = canvas();
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, PX, PX);
  g.fillStyle = PAINT.plinth;
  g.fillRect(0, r.plinth, PX, PX - r.plinth);
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(0, r.plinth, PX, 2);
  g.fillStyle = PAINT.sill;
  g.fillRect(U0 - 6, r.sillTop, U1 - U0 + 12, r.sillBot - r.sillTop);
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.fillRect(U0 - 6, r.sillBot, U1 - U0 + 12, 3);
  // The white frames, then the panes in them.
  g.fillStyle = PAINT.frame;
  g.fillRect(U0, r.head, U1 - U0, r.sillTop - r.head);
  const cols = [U0, O0, O0 + (O1 - O0) / 3, O0 + (2 * (O1 - O0)) / 3, O1, U1];
  for (let k = 0; k < 5; k += 1) {
    const x0 = cols[k] + (k === 0 ? 6 : 3);
    const x1 = cols[k + 1] - (k === 4 ? 6 : 3);
    const open = k >= 1 && k <= 3;
    // Casements, two by three panes (the side lights one wide), between the head and the transom.
    panes(x0, x1, OPEN_TOP + 3, OPEN_BOT - 4, open ? 2 : 1, 3, (x, y, w, h) => {
      if (open) g.clearRect(x, y, w, h);
      else glass(g, x, y, w, h);
    });
    // The low row of wired glass under the transom.
    panes(x0, x1, OPEN_BOT + 4, r.sillTop - 5, open ? 3 : 1, 1, (x, y, w, h) => frosted(g, x, y, w, h));
  }
  return tex(c);
}

/** Where the stone shows on a bay with windows: everywhere but the plinth band, the sill and the window band. */
function wallMask(H: number): THREE.CanvasTexture {
  const r = rows(H);
  const { c, g } = canvas();
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, PX, PX);
  g.fillStyle = '#000000';
  g.fillRect(0, r.plinth, PX, PX - r.plinth);
  g.fillRect(U0 - 6, r.sillTop, U1 - U0 + 12, r.sillBot - r.sillTop + 3);
  g.fillRect(U0, r.head, U1 - U0, r.sillTop - r.head);
  return tex(c, false);
}

/** A wall piece without windows (short walls, the strip over a door): stone over the plinth band. */
function plainMap(H: number, mask: boolean): THREE.CanvasTexture {
  const r = rows(H);
  const { c, g } = canvas();
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, PX, PX);
  g.fillStyle = mask ? '#000000' : PAINT.plinth;
  g.fillRect(0, r.plinth, PX, PX - r.plinth);
  return tex(c, !mask);
}

/**
 * The reading hall's walls, from the main roof (v 0) to the hall's top (v 1): ochre paint with a band of white
 * clerestory windows from `w0` to `w1` (fractions of the height).
 */
function hallMap(w0: number, w1: number): THREE.CanvasTexture {
  const { c, g } = canvas();
  g.fillStyle = PAINT.yellow;
  g.fillRect(0, 0, PX, PX);
  const y0 = Math.round(PX * (1 - w1));
  const y1 = Math.round(PX * (1 - w0));
  g.fillStyle = PAINT.frame;
  g.fillRect(18, y0, PX - 36, y1 - y0);
  g.fillStyle = 'rgba(0,0,0,0.22)';
  g.fillRect(14, y1, PX - 28, 4);
  const cols = [18, 72, 128, 184, 238];
  for (let k = 0; k < 4; k += 1) {
    panes(cols[k] + (k === 0 ? 6 : 3), cols[k + 1] - (k === 3 ? 6 : 3), y0 + 6, y1 - 6, 2, 2, (x, y, w, h) => glass(g, x, y, w, h));
  }
  return tex(c);
}

// ------------------------------------------------------------------ materials

type Mats = Record<'see' | 'facade' | 'paint' | 'hall', THREE.MeshStandardMaterial>;

/**
 * The stone (rough_block_wall laid a little larger than its TILE_M, so its blocks come out the photographed 30-45 cm
 * in courses of about 15 cm, its relief eased: the library's blocks are flatter-faced, in lighter mortar), read by
 * world position on the walls where the bay's mask is white, tinted from the scan's tan to the library's buff; the
 * painted concrete's grain, lightly, on everything painted.
 */
function materials(H: number, w0: number, w1: number): Mats {
  const m: Mats = {
    see: new THREE.MeshStandardMaterial({ map: wallMap(H), vertexColors: true, roughness: 1, alphaTest: 0.5 }),
    facade: new THREE.MeshStandardMaterial({ map: plainMap(H, false), vertexColors: true, roughness: 1 }),
    paint: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.88 }),
    hall: new THREE.MeshStandardMaterial({ map: hallMap(w0, w1), vertexColors: true, roughness: 0.9 }),
  };
  const seeMask = wallMask(H);
  const plainMask = plainMap(H, true);
  void loadSurface('rough_block_wall').then((set) => {
    const surface = surfaceOf(set);
    // The scan's mean is sRGB 137, 126, 105; the library's stones are a lighter buff (about 172, 156, 126).
    const tint = new THREE.Color().setRGB(1.68, 1.6, 1.48, THREE.LinearSRGBColorSpace);
    // (No antiTile: its second, turned read would set the courses on a slant.)
    const layer: WorldLayer = { surface, scale: TILE_M.rough_block_wall * 1.2, mode: 'replace', tint, relief: 0.5, weight: 'wtM.r' };
    worldTex(m.see, { key: 'library-stone-see', normals: true, maskTex: seeMask, layers: [layer] });
    worldTex(m.facade, { key: 'library-stone-wall', normals: true, maskTex: plainMask, layers: [layer] });
  });
  void loadSurface('painted_concrete').then((set) => {
    const grain: WorldLayer = { surface: surfaceOf(set), scale: TILE_M.painted_concrete, mode: 'detail', albedo: 0.28, relief: 0.35 };
    worldTex(m.paint, { key: 'library-paint', normals: true, layers: [grain] });
    worldTex(m.hall, { key: 'library-hall', normals: true, layers: [grain] });
  });
  return m;
}

// ------------------------------------------------------------------ an edge's frame

/** A wall: s along it from `a`, t out of it, boxes and colliders placed in those terms. */
class Edge {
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
    // Outward for the outlines as world.ts lays them (positive area), as exteriorKit's outward().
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
    ctx.physics.tag(ctx.physics.addBox({ x, y: (y0 + y1) / 2, z, hx: (s1 - s0) / 2, hy: (y1 - y0) / 2, hz: Math.abs(t1 - t0) / 2, rotY: this.ry }), 'rock');
  }
}

/** Whether the outline turns outward (a convex corner) at its point k. */
function convexAt(pts: Pt[], k: number): boolean {
  const p = pts[(k - 1 + pts.length) % pts.length];
  const q = pts[k];
  const r = pts[(k + 1) % pts.length];
  return (q[0] - p[0]) * (r[1] - q[1]) - (q[1] - p[1]) * (r[0] - q[0]) > 0;
}

/** Whether a stretch of wall (its middle, its outward normal) is the one the Electronics block stands against. */
const sharedAt = (p: Pt, n: Pt) => n[1] < -0.9 && p[1] < -31.5 && p[1] > -33.2 && p[0] > SHARED_FROM_X;

// ------------------------------------------------------------------ the roof and its fascia beam

/** A piece of outline edge under the roof: its outward normal, and whether the eaves and the beam run along it. */
interface Run { a: Pt; b: Pt; n: Pt; open: boolean }

/** The outline's edges, the north wall split where the Electronics block begins. */
function runs(pts: Pt[]): Run[] {
  const out: Run[] = [];
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    if (Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.02) continue;
    const n = outward(pts, i);
    const X = SHARED_FROM_X;
    const pieces: [Pt, Pt][] = n[1] < -0.9 && (a[0] - X) * (b[0] - X) < 0
      ? (() => {
        const s: Pt = [X, a[1] + ((b[1] - a[1]) * (X - a[0])) / (b[0] - a[0])];
        return [[a, s], [s, b]];
      })()
      : [[a, b]];
    for (const [p, q] of pieces) out.push({ a: p, b: q, n, open: !sharedAt([(p[0] + q[0]) / 2, (p[1] + q[1]) / 2], n) });
  }
  return out;
}

/**
 * The outline moved out by each run's own distance: for run k, where its moved line starts and ends (the corner
 * with the run before and after it; two points where two runs in line are moved by different distances).
 */
function offsetRuns(rs: Run[], d: (r: Run) => number): { s: Pt; e: Pt }[] {
  const corner = (k: number): [Pt, Pt] => {
    const r1 = rs[(k - 1 + rs.length) % rs.length];
    const r2 = rs[k];
    const p = r2.a;
    const [n1, n2] = [r1.n, r2.n];
    const [d1, d2] = [d(r1), d(r2)];
    const det = n1[0] * n2[1] - n1[1] * n2[0];
    if (Math.abs(det) < 1e-3) return [[p[0] + n1[0] * d1, p[1] + n1[1] * d1], [p[0] + n2[0] * d2, p[1] + n2[1] * d2]];
    const x = (d1 * n2[1] - n1[1] * d2) / det;
    const z = (n1[0] * d2 - d1 * n2[0]) / det;
    const q: Pt = [p[0] + x, p[1] + z];
    return [q, q];
  };
  const cs = rs.map((_, k) => corner(k));
  return rs.map((_, k) => ({ s: cs[k][1], e: cs[(k + 1) % rs.length][0] }));
}

const v3 = (p: Pt, y: number) => new V3(p[0], y, p[1]);

/** A planar polygon's normal, turned to face `toward`'s side. */
function normalOf(ps: THREE.Vector3[], toward: THREE.Vector3): THREE.Vector3 {
  const n = new V3().subVectors(ps[1], ps[0]).cross(new V3().subVectors(ps[2], ps[0]));
  if (n.lengthSq() < 1e-10 && ps.length > 3) n.subVectors(ps[2], ps[1]).cross(new V3().subVectors(ps[3], ps[1]));
  n.normalize();
  return n.dot(toward) < 0 ? n.negate() : n;
}

/** A slab of roof as a convex collider: the top polygon and the same 0.2 m lower. */
function roofSolid(ctx: ExteriorCtx, top: THREE.Vector3[]): void {
  const c = top.reduce((s, p) => s.add(p), new V3()).multiplyScalar(1 / top.length);
  const pts: number[] = [];
  for (const p of top) pts.push(p.x - c.x, p.y - c.y, p.z - c.z, p.x - c.x, p.y - c.y - 0.2, p.z - c.z);
  ctx.physics.tag(ctx.physics.addConvex(new Float32Array(pts), c.x, c.y, c.z), 'rock');
}

/**
 * The fascia beam round the wall tops, and the roof slab over it: overhanging eaves, their soffit, and the top
 * rising MARGIN in from the walls to a flat field (out of which the reading hall stands).
 */
function roof(ctx: ExteriorCtx, paint: GeoBuilder): void {
  const { pts, top } = ctx;
  const rs = runs(pts);
  // The beam.
  const y0 = top - BEAM_H;
  const beam = offsetRuns(rs, (r) => (r.open ? BEAM_OUT : 0));
  rs.forEach((r, k) => {
    if (!r.open) return;
    const { s, e } = beam[k];
    const n = new V3(r.n[0], 0, r.n[1]);
    face(paint, [v3(s, y0), v3(s, top), v3(e, top), v3(e, y0)], n, C.fascia);
    face(paint, [v3(r.a, y0), v3(s, y0), v3(e, y0), v3(r.b, y0)], DOWN, C.fascia.clone().multiplyScalar(0.8));
  });
  // Its ends where it stops (at the neighbour's wall): faced toward the run without one.
  rs.forEach((r, k) => {
    const prev = rs[(k - 1 + rs.length) % rs.length];
    if (prev.open === r.open) return;
    const [p, q] = r.open ? [r.a, beam[k].s] : [prev.b, beam[(k - 1 + rs.length) % rs.length].e];
    const along = Math.abs(prev.n[0] * r.n[1] - prev.n[1] * r.n[0]) < 1e-3;
    const off = r.open ? prev : r;
    const n = along ? new V3(r.b[0] - r.a[0], 0, r.b[1] - r.a[1]).normalize().multiplyScalar(r.open ? -1 : 1) : new V3(off.n[0], 0, off.n[1]);
    face(paint, [v3(p, y0), v3(p, top), v3(q, top), v3(q, y0)], n, C.fascia);
  });

  // The slab: eaves, their edge and soffit, the slope and the field.
  const yE = top + SLAB_T;
  const yF = yE + RISE;
  const eave = offsetRuns(rs, (r) => (r.open ? OVER : 0));
  const inner = offsetRuns(rs, () => -MARGIN);
  rs.forEach((r, k) => {
    const { s, e } = eave[k];
    const n = new V3(r.n[0], 0, r.n[1]);
    face(paint, [v3(s, top), v3(s, yE), v3(e, yE), v3(e, top)], n, C.roof.clone().multiplyScalar(0.92));
    if (r.open) face(paint, [v3(r.a, top), v3(s, top), v3(e, top), v3(r.b, top)], DOWN, C.soffit);
    const { s: is, e: ie } = inner[k];
    const slope = [v3(s, yE), v3(e, yE), v3(ie, yF), v3(is, yF)];
    face(paint, slope, normalOf(slope, UP), C.roof);
    roofSolid(ctx, slope);
  });
  // Where the eaves stop at the neighbour's wall: the slab's end, its soffit, and the step in the slope.
  rs.forEach((r, k) => {
    const pk = (k - 1 + rs.length) % rs.length;
    const prev = rs[pk];
    if (prev.open === r.open) return;
    const A = eave[pk].e;
    const B = eave[k].s;
    if (Math.hypot(A[0] - B[0], A[1] - B[1]) < 1e-3) return;
    const I = inner[k].s;
    const dir = new V3(r.b[0] - r.a[0], 0, r.b[1] - r.a[1]).normalize().multiplyScalar(r.open ? -1 : 1);
    face(paint, [v3(A, top), v3(A, yE), v3(B, yE), v3(B, top)], dir, C.roof.clone().multiplyScalar(0.92));
    face(paint, [v3(r.a, top), v3(A, top), v3(B, top)], DOWN, C.soffit);
    face(paint, [v3(A, yE), v3(B, yE), v3(I, yF)], dir, C.roof);
  });
  // The field.
  const field: Pt[] = [];
  for (const { s, e } of inner) {
    for (const p of [s, e]) {
      const last = field[field.length - 1];
      if (!last || Math.hypot(last[0] - p[0], last[1] - p[1]) > 1e-3) field.push(p);
    }
  }
  if (field.length > 2 && Math.hypot(field[0][0] - field[field.length - 1][0], field[0][1] - field[field.length - 1][1]) < 1e-3) field.pop();
  const contour = field.map((p) => new THREE.Vector2(p[0], p[1]));
  for (const tri of THREE.ShapeUtils.triangulateShape(contour, [])) {
    const ps = tri.map((i) => v3(field[i], yF));
    face(paint, ps, UP, C.roof);
    roofSolid(ctx, ps);
  }
}

// ------------------------------------------------------------------ the reading hall

/** The surveyed taller part: ochre walls with clerestory windows from the roof up, a beam and a slab on top. */
function hall(ctx: ExteriorCtx, hallG: GeoBuilder, paint: GeoBuilder): void {
  const part = ctx.b.parts?.[0];
  if (!part) return;
  let pp = part.pts.slice();
  if (polyArea(pp) < 0) pp = pp.reverse();
  const top = ctx.top;
  const ptop = ctx.floor + part.height;
  if (ptop < top + 1.2) return;
  const white = new THREE.Color(1, 1, 1);
  for (let i = 0; i < pp.length; i += 1) {
    const e = new Edge(pp[i], pp[(i + 1) % pp.length]);
    if (e.len < 0.05) continue;
    const bays = Math.max(1, Math.round(e.len / 3.0));
    const n = new V3(e.n[0], 0, e.n[1]);
    const ids = [
      hallG.vert(v3(e.a, top), n, 0, 0, 0.9, 0, white),
      hallG.vert(v3(e.a, ptop), n, 0, 1, 1, 0, white),
      hallG.vert(v3(e.b, ptop), n, bays, 1, 1, 0, white),
      hallG.vert(v3(e.b, top), n, bays, 0, 0.9, 0, white),
    ];
    hallG.quad(ids[0], ids[1], ids[2], ids[3]);
    e.solid(ctx, 0, e.len, -0.3, 0, top, ptop);
  }
  // The beam round its top and the slab over it (flat, a little overhang).
  const ring = pp.map((_, i) => {
    const n1 = outward(pp, (i - 1 + pp.length) % pp.length);
    const n2 = outward(pp, i);
    const k = 1 + n1[0] * n2[0] + n1[1] * n2[1];
    const m = k > 0.2 ? 0.15 / k : 0.15;
    return [pp[i][0] + (n1[0] + n2[0]) * m, pp[i][1] + (n1[1] + n2[1]) * m] as Pt;
  });
  const b0 = ptop - 0.4;
  for (let i = 0; i < pp.length; i += 1) {
    const j = (i + 1) % pp.length;
    const [nx, nz] = outward(pp, i);
    face(paint, [v3(ring[i], b0), v3(ring[i], ptop), v3(ring[j], ptop), v3(ring[j], b0)], new V3(nx, 0, nz), C.fascia);
    face(paint, [v3(pp[i], b0), v3(ring[i], b0), v3(ring[j], b0), v3(pp[j], b0)], DOWN, C.fascia.clone().multiplyScalar(0.8));
  }
  const lid = pp.map((_, i) => {
    const n1 = outward(pp, (i - 1 + pp.length) % pp.length);
    const n2 = outward(pp, i);
    const k = 1 + n1[0] * n2[0] + n1[1] * n2[1];
    const m = k > 0.2 ? 0.35 / k : 0.35;
    return [pp[i][0] + (n1[0] + n2[0]) * m, pp[i][1] + (n1[1] + n2[1]) * m] as Pt;
  });
  slab(paint, lid, ptop, ptop + SLAB_T, C.roof, C.soffit);
  roofSolid(ctx, lid.map((p) => v3(p, ptop + SLAB_T)));
}

// ------------------------------------------------------------------ corners, windows' transoms

/** Ochre pilasters at the outline's corners, on both faces, from the plinth band to the beam. */
function pilasters(ctx: ExteriorCtx, paint: GeoBuilder): void {
  const { pts, floor, top } = ctx;
  const y0 = floor + PLINTH_TOP;
  const y1 = top - BEAM_H;
  const T = 0.04;
  for (let k = 0; k < pts.length; k += 1) {
    const prev = new Edge(pts[(k - 1 + pts.length) % pts.length], pts[k]);
    const next = new Edge(pts[k], pts[(k + 1) % pts.length]);
    if (prev.len < 0.5 || next.len < 0.5) continue;
    const wrap = convexAt(pts, k) ? T : 0;
    const w = Math.min(PIER, prev.len / 4, next.len / 4);
    if (!sharedAt(prev.xz(prev.len - w / 2, 0), prev.n)) prev.box(paint, C.yellow, prev.len - w, prev.len + wrap, 0, T, y0, y1);
    if (!sharedAt(next.xz(w / 2, 0), next.n)) next.box(paint, C.yellow, 0, w, 0, T, y0, y1);
  }
}

/** A white transom over each window's sill box (interior.ts puts its stone sill at the opening's foot, which
 * here is the bar between the casements and the low row of wired glass). */
function transoms(paint: GeoBuilder, windows: WallOpening[]): void {
  for (const w of windows) {
    const e = new Edge(w.a, w.b);
    if (e.len < 0.2) continue;
    e.box(paint, C.frame, -0.1, e.len + 0.1, 0, 0.115, w.y0 - 0.07, w.y0 + 0.01);
  }
}

// ------------------------------------------------------------------ the entrance

/** The LIBRARY board: yellow capitals on black. */
function boardTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 112;
  const g = c.getContext('2d')!;
  g.fillStyle = PAINT.board;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#e9c23c';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '700 78px "Segoe UI", Arial, sans-serif';
  g.fillText('LIBRARY', c.width / 2, c.height / 2 + 4, c.width - 40);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * The gate in its recess: the canopy over the steps, the steps across the recess, the door's white frame and
 * transom, the maroon panels at the recess's ends and the LIBRARY board. Returns where people wait.
 */
function entrance(ctx: ExteriorCtx, paint: GeoBuilder, group: THREE.Group): Pt | null {
  const door = ctx.built?.entrance;
  if (!door) return null;
  const { pts, floor, ground } = ctx;
  // The wall the door is in.
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < pts.length; i += 1) {
    const d = segDist(door.doorX, door.doorZ, pts[i], pts[(i + 1) % pts.length]).d;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  if (best < 0 || bestD > 0.6) return null;
  const E = new Edge(pts[best], pts[(best + 1) % pts.length]);
  const L = E.len;
  const opening = ctx.built?.openings.doors.find((d) => Math.hypot((d.a[0] + d.b[0]) / 2 - door.doorX, (d.a[1] + d.b[1]) / 2 - door.doorZ) < 0.6);
  const sd = E.s([door.doorX, door.doorZ]);
  const [d0, d1] = opening ? [E.s(opening.a), E.s(opening.b)].sort((x, y) => x - y) : [sd - 0.8, sd + 0.8];
  const head = opening?.y1 ?? floor + 2.1;
  // Each end of the recess: an inside corner (the wing's wall meets it: the canopy and steps stop there) or an
  // outside one (they run on a little past it).
  const startIn = !convexAt(pts, best);
  const endIn = !convexAt(pts, (best + 1) % pts.length);
  const c0 = startIn ? 0 : -0.3;
  const c1 = endIn ? L : L + 0.3;

  // The canopy: a deep dark slate slab cantilevered over the steps, lamps under its front.
  const D = 2.4;
  const cy0 = floor + 2.72;
  const cy1 = floor + 3.14;
  // (Wound as the outlines are, positive area, so slab() faces its edges outward.)
  slab(paint, [E.xz(c0, 0), E.xz(c0, D), E.xz(c1, D), E.xz(c1, 0)], cy0, cy1, C.canopy, C.canopyUnder);
  E.solid(ctx, c0, c1, 0, D, cy0, cy1);
  for (const f of [1 / 6, 1 / 2, 5 / 6]) {
    const s = c0 + (c1 - c0) * f;
    E.box(paint, C.lamp, s - 0.07, s + 0.07, D - 0.34, D - 0.12, cy0 - 0.09, cy0);
  }

  // The steps: a landing at the floor under the canopy, then two steps down to the path, across the recess.
  const steps: [number, number, number][] = [[0, 1.0, floor], [1.0, 1.32, floor - 0.15], [1.32, 1.64, floor - 0.3]];
  const s0 = startIn ? 0 : 0.05;
  const s1 = endIn ? L : L - 0.05;
  for (const [t0, t1, y] of steps) {
    let g = Infinity;
    for (const s of [s0, (s0 + s1) / 2, s1]) for (const t of [t0, t1]) g = Math.min(g, ground.heightAt(...E.xz(s, t)));
    const yb = Math.min(g, y) - 0.3;
    E.box(paint, C.step, s0, s1, t0, t1, yb, y);
    E.box(paint, C.step.clone().multiplyScalar(0.82), s0, s1, t1 - 0.04, t1 + 0.005, y - 0.04, y + 0.005);
    E.solid(ctx, s0, s1, t0, t1, yb, y);
  }

  // The door's white frame, and a glazed transom over it up to the canopy.
  E.box(paint, C.frame, d0 - 0.1, d0, -0.02, 0.05, floor, head + 0.1);
  E.box(paint, C.frame, d1, d1 + 0.1, -0.02, 0.05, floor, head + 0.1);
  E.box(paint, C.frame, d0 - 0.1, d1 + 0.1, -0.02, 0.05, head, head + 0.1);
  const ty0 = head + 0.1;
  const ty1 = cy0 - 0.02;
  if (ty1 - ty0 > 0.15) {
    E.box(paint, C.glass, d0, d1, 0, 0.025, ty0, ty1);
    E.box(paint, C.frame, d0 - 0.1, d1 + 0.1, 0, 0.05, ty1 - 0.06, ty1);
    for (let k = 0; k <= 4; k += 1) {
      const s = d0 + ((d1 - d0) * k) / 4;
      E.box(paint, C.frame, s - 0.03, s + 0.03, 0, 0.045, ty0, ty1);
    }
  }

  // Maroon timber panels at the recess's ends, inside the pilasters.
  for (const [a, b] of [[PIER + 0.02, PIER + 0.36], [L - PIER - 0.36, L - PIER - 0.02]]) {
    if (b > d0 - 0.15 && a < d1 + 0.15) continue;
    E.box(paint, C.timber, a, b, 0, 0.035, floor, floor + 2.2);
  }

  // The LIBRARY board over the window on the side away from the wing (the recess's outside corner), or the
  // longer side.
  const left = d0 - PIER - 0.4;
  const right = L - PIER - 0.4 - d1;
  const onStart = startIn === endIn ? left >= right : !startIn;
  const room = onStart ? left : right;
  const W = Math.min(1.45, room - 0.1);
  if (W > 0.6) {
    const sm = onStart ? (PIER + 0.4 + d0) / 2 : (d1 + L - PIER - 0.4) / 2;
    const H = W * (112 / 512);
    const yc = Math.min(cy0 - 0.06 - H / 2, floor + 2.48);
    E.box(paint, C.board, sm - W / 2 - 0.02, sm + W / 2 + 0.02, 0, 0.05, yc - H / 2 - 0.02, yc + H / 2 + 0.02);
    const board = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ map: boardTexture(), roughness: 0.55 }));
    const [x, z] = E.xz(sm, 0.052);
    board.position.set(x, yc, z);
    board.rotation.y = Math.atan2(E.n[0], E.n[1]);
    board.receiveShadow = true;
    board.name = 'library-board';
    group.add(board);
  }

  // People wait on the path beyond the steps, to the side of the door.
  return E.xz(Math.max(0.6, Math.min(L - 0.6, sd + (onStart ? 1.2 : -1.2))), 2.3);
}

// ------------------------------------------------------------------ the building

/** Builders the walls go to (walls(), then build()). */
let SHELL: { see: GeoBuilder; facade: GeoBuilder; plinth: GeoBuilder } | null = null;

/** The shell's plinth under the floor, from interior.ts's grey to the slate band. */
function repaintPlinth(g: GeoBuilder): void {
  const grey = new THREE.Color('#8c877c');
  for (let i = 0; i < g.col.length; i += 3) {
    const ao = Math.min(1.2, g.col[i] / grey.r);
    g.col[i] = C.plinth.r * ao;
    g.col[i + 1] = C.plinth.g * ao;
    g.col[i + 2] = C.plinth.b * ao;
  }
}

function build(ctx: ExteriorCtx): void {
  const shell = SHELL ?? { see: new GeoBuilder(), facade: new GeoBuilder(), plinth: new GeoBuilder() };
  SHELL = null;
  repaintPlinth(shell.plinth);
  const paint = shell.plinth;
  const hallG = new GeoBuilder();
  const H = ctx.built?.openings.storeyH ?? ctx.storeyH;
  // The hall's clerestory band: from a little over the roof's field to under its own beam.
  const part = ctx.b.parts?.[0];
  const hh = part ? ctx.floor + part.height - ctx.top : 3;
  const w0 = Math.min(0.6, (SLAB_T + RISE + 0.3) / hh);
  const w1 = Math.max(w0 + 0.15, 1 - 0.5 / hh);
  const m = materials(H, w0, w1);

  roof(ctx, paint);
  hall(ctx, hallG, paint);
  pilasters(ctx, paint);
  transoms(paint, ctx.built?.openings.windows ?? []);
  const wait = entrance(ctx, paint, ctx.group);
  const door = ctx.built?.entrance;
  if (door && wait) LIBRARY_EXTERIOR.entrance = { doorX: door.doorX, doorZ: door.doorZ, wait };

  mesh(ctx.group, shell.see, m.see, 'library-walls');
  mesh(ctx.group, shell.facade, m.facade, 'library-walls-solid');
  mesh(ctx.group, paint, m.paint, 'library-paint');
  mesh(ctx.group, hallG, m.hall, 'library-hall');
}

export const LIBRARY_EXTERIOR: CustomExterior = {
  ownRoof: true,
  ownSign: true,
  // The paint is in the bay texture; the walls' vertex colour stays white.
  wall: '#ffffff',
  walls(B: ShellBuilders): ShellBuilders {
    SHELL = { see: new GeoBuilder(), facade: new GeoBuilder(), plinth: new GeoBuilder() };
    return { ...B, see: SHELL.see, facade: SHELL.facade, plain: SHELL.plinth };
  },
  build,
};
