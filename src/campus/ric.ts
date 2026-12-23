// The Research and Innovation Centre (RIC) as photographed (IOE Pashchimanchal Campus, Pokhara).
//
// Three storeys of yellow-painted plaster between piers of exposed brick, under a red parapet on a sky-blue
// cornice slab; white-framed three-pane windows behind square white grilles. In the middle of the south-east
// front a red tower with four tall glazed strips rises a storey above the roof to an arched parapet with three
// portholes, in front of a fourth-storey block (the drone survey's taller part) with solar panels and water tanks
// on its roof. Along the front, a porch: a slab with a blue fascia and a red band above it on round white
// columns, steel railings, and two flights of blue-grey stone steps with a stone-clad planter between them (one
// flight to each double door). At the north-east end the stepped corner is clad blue, the end wall is blank
// but for a brick pier, and the recess beyond has balconies on two floors.
//
// world.ts builds the walls, windows and inside as for any walk-in block (customExteriors.ts); this paints them
// (its own bay texture), and adds the rest.

import * as THREE from 'three';
import { GeoBuilder } from '../render/geoBuilder.ts';
import { pointInPoly, polyArea, segDist, type Pt } from './geo.ts';
import type { CustomExterior, ExteriorCtx } from './customExteriors.ts';
import type { ShellBuilders, WallOpening } from './interior.ts';

const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0);

/** Paint and materials as photographed (sRGB). */
const PAINT = {
  yellow: '#e3a53a',
  plinth: '#c49442',
  brick: '#ad5e3c',
  red: '#962a2c',
  blue: '#2b9ccb',
  soffit: '#a8d3e3',
  white: '#ebe9e3',
  cap: '#cfc8bd',
  concrete: '#a19e96',
  porch: '#8d9096',
  step: '#7a838d',
  nosing: '#4d535a',
  clad: '#97938b',
  soil: '#3a2b1f',
  leaf: '#3c6a2c',
  leaf2: '#56803a',
  door: '#3f2a1d',
  doorPanel: '#4c3424',
  tank: '#1c1d1f',
  panel: '#1b2a4c',
  frame: '#e4e4de',
  vent: '#22272b',
  ventFrame: '#b9bab4',
  shutter: '#3a3e42',
  slat: '#565b60',
  shutterBox: '#2c2f33',
  roof: '#283039',
  roofUnder: '#3a3f45',
};
const C = Object.fromEntries(Object.entries(PAINT).map(([k, v]) => [k, new THREE.Color(v)])) as Record<keyof typeof PAINT, THREE.Color>;

// The reference outline's corners (campusData.json), which name the walls that differ.
const FRONT_HINT: Pt = [48.2, -86.05];
/** The stepped north-east corner, clad blue to the cornice. */
const FIN: [Pt, Pt][] = [[[53.8, -93.1], [51.8, -94.7]], [[51.8, -94.7], [53.4, -96.7]], [[53.4, -96.7], [52.5, -97.4]]];
/** The blank north-east end wall (a brick pier at its front corner). */
const BLANK: [Pt, Pt] = [[57.1, -103.2], [53, -106.4]];
/** The recess beyond it, with balconies. */
const BALCONY: [Pt, Pt] = [[53, -106.4], [57.6, -112.2]];

// ==================================================================== textures

/**
 * One bay of the walls, a storey high: yellow paint round a white-framed three-pane window behind a square white
 * grille (bars about 2 cm, squares about 19 by 33 cm). The opening is the shared one (interior.ts WIN_U0..WIN_V1)
 * so the glass and reveals cut through the wall match it; `see` leaves the panes open, otherwise they are painted
 * glass (the fourth-storey block, which has no inside).
 */
function bayTexture(see: boolean): THREE.CanvasTexture {
  const s = 512;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  g.fillStyle = PAINT.yellow;
  g.fillRect(0, 0, s, s);
  const x0 = 104, x1 = 408, y0 = 108, y1 = 344;
  if (see) g.clearRect(x0, y0, x1 - x0, y1 - y0);
  else {
    const gl = g.createLinearGradient(x0, y0, x1, y1);
    gl.addColorStop(0, '#89a3b6');
    gl.addColorStop(0.42, '#3f505c');
    gl.addColorStop(0.56, '#6e8698');
    gl.addColorStop(1, '#27323a');
    g.fillStyle = gl;
    g.fillRect(x0, y0, x1 - x0, y1 - y0);
    // Curtains drawn across part of the panes.
    g.fillStyle = 'rgba(236,230,214,0.55)';
    g.fillRect(x0, y0, (x1 - x0) * 0.28, y1 - y0);
    g.fillRect(x1 - (x1 - x0) * 0.2, y0, (x1 - x0) * 0.2, y1 - y0);
  }
  const panes = 3;
  const pw = (x1 - x0) / panes;
  g.fillStyle = PAINT.frame;
  for (let p = 0; p < panes; p += 1) {
    for (let k = 1; k < 3; k += 1) g.fillRect(Math.round(x0 + p * pw + (pw * k) / 3) - 2, y0, 3, y1 - y0);
  }
  for (let k = 1; k < 5; k += 1) g.fillRect(x0, Math.round(y0 + ((y1 - y0) * k) / 5) - 2, x1 - x0, 3);
  // Frame and mullions, about 5 cm.
  g.fillRect(x0, y0, x1 - x0, 8);
  g.fillRect(x0, y1 - 8, x1 - x0, 8);
  g.fillRect(x0, y0, 9, y1 - y0);
  g.fillRect(x1 - 9, y0, 9, y1 - y0);
  for (let p = 1; p < panes; p += 1) g.fillRect(Math.round(x0 + p * pw) - 4, y0, 8, y1 - y0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Plain white (painted and textured parts take their colour from the vertices, their grain from worldTex). */
function whiteTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 4;
  const g = c.getContext('2d')!;
  g.fillStyle = '#ffffff';
  g.fillRect(0, 0, 4, 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

// ==================================================================== building blocks

/** 'glass' is drawn with the steel (one shiny material, coloured by the vertices): one draw fewer. */
type Mat = 'paint' | 'brick' | 'stone' | 'clad' | 'metal' | 'glass' | 'trim';
const STEEL = new THREE.Color('#cfd4d8');
const GLASS = new THREE.Color('#5a7a92');

class Parts {
  readonly g: Record<Exclude<Mat, 'glass'>, GeoBuilder> = {
    paint: new GeoBuilder(), brick: new GeoBuilder(), stone: new GeoBuilder(), clad: new GeoBuilder(),
    metal: new GeoBuilder(), trim: new GeoBuilder(),
  };

  /** The builder for a material, and the colour to draw with (steel and glass have theirs). */
  private to(m: Mat, colour: THREE.Color): [GeoBuilder, THREE.Color] {
    if (m === 'glass') return [this.g.metal, GLASS];
    if (m === 'metal') return [this.g.metal, STEEL];
    return [this.g[m], colour];
  }

  /** A box round `c`: `ha` either way along the horizontal unit axis `a`, `hy` up and down, `hk` across. */
  box(m: Mat, colour0: THREE.Color, c: THREE.Vector3, a: THREE.Vector3, ha: number, hy: number, hk: number): void {
    const k = new V3().crossVectors(a, UP).normalize();
    const axes: [THREE.Vector3, number][] = [[a, ha], [UP, hy], [k, hk]];
    const [G, colour] = this.to(m, colour0);
    for (let i = 0; i < 3; i += 1) {
      const [X, hx] = axes[i];
      const [T1, h1] = axes[(i + 1) % 3];
      const [T2, h2] = axes[(i + 2) % 3];
      for (const sg of [1, -1]) {
        // Tangents with t1 × t2 along the face's normal, so the quad winds counter-clockwise seen from outside.
        const [t1, e1, t2, e2] = sg > 0 ? [T1, h1, T2, h2] : [T2, h2, T1, h1];
        const d = X.clone().multiplyScalar(sg);
        const fc = c.clone().addScaledVector(X, sg * hx);
        const ids = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([p, q]) =>
          G.vert(fc.clone().addScaledVector(t1, p * e1).addScaledVector(t2, q * e2), d, (p + 1) * e1, (q + 1) * e2, 1, 0, colour));
        G.quad(ids[0], ids[1], ids[2], ids[3]);
      }
    }
  }

  /** Any three.js geometry, placed by `matrix`, in one colour. */
  geo(m: Mat, colour0: THREE.Color, geometry: THREE.BufferGeometry, matrix: THREE.Matrix4, wind = 0): void {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    const pos = g.getAttribute('position');
    const nor = g.getAttribute('normal');
    const nm = new THREE.Matrix3().getNormalMatrix(matrix);
    const flip = matrix.determinant() < 0;
    const [G, colour] = this.to(m, colour0);
    for (let i = 0; i + 2 < pos.count; i += 3) {
      const ids = [0, 1, 2].map((j) => {
        const p = new V3().fromBufferAttribute(pos, i + j).applyMatrix4(matrix);
        const n = new V3().fromBufferAttribute(nor, i + j).applyMatrix3(nm).normalize();
        return G.vert(p, n, p.x + p.z, p.y, 1, wind, colour);
      });
      if (flip) G.tri(ids[0], ids[2], ids[1]);
      else G.tri(ids[0], ids[1], ids[2]);
    }
    if (g !== geometry) g.dispose();
    geometry.dispose();
  }

  /** A round bar from p to q. */
  tube(m: Mat, colour: THREE.Color, p: THREE.Vector3, q: THREE.Vector3, r: number, seg = 8): void {
    const d = new V3().subVectors(q, p);
    const len = d.length();
    if (len < 1e-3) return;
    const mat = new THREE.Matrix4().compose(p.clone().add(q).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()), new V3(1, 1, 1));
    this.geo(m, colour, new THREE.CylinderGeometry(r, r, len, seg, 1, false), mat);
  }
}

/** A straight wall of an outline: s metres along it from `a`, t metres out from it (outward positive), y up. */
class Edge {
  readonly a: Pt;
  readonly b: Pt;
  readonly len: number;
  readonly u: THREE.Vector3;
  readonly n: THREE.Vector3;
  readonly ry: number;

  constructor(a: Pt, b: Pt, poly: Pt[]) {
    this.a = a;
    this.b = b;
    this.len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    this.u = new V3((b[0] - a[0]) / this.len, 0, (b[1] - a[1]) / this.len);
    this.n = new V3(-this.u.z, 0, this.u.x);
    const mx = (a[0] + b[0]) / 2;
    const mz = (a[1] + b[1]) / 2;
    if (pointInPoly(mx + this.n.x * 0.1, mz + this.n.z * 0.1, poly)) this.n.negate();
    this.ry = Math.atan2(-this.u.z, this.u.x);
  }

  at(s: number, t: number, y: number): THREE.Vector3 {
    return new V3(this.a[0] + this.u.x * s + this.n.x * t, y, this.a[1] + this.u.z * s + this.n.z * t);
  }

  xz(s: number, t: number): Pt {
    return [this.a[0] + this.u.x * s + this.n.x * t, this.a[1] + this.u.z * s + this.n.z * t];
  }

  s(p: Pt): number {
    return (p[0] - this.a[0]) * this.u.x + (p[1] - this.a[1]) * this.u.z;
  }

  t(p: Pt): number {
    return (p[0] - this.a[0]) * this.n.x + (p[1] - this.a[1]) * this.n.z;
  }

  /** A box s0..s1 along, t0..t1 out, y0..y1 up. */
  box(P: Parts, m: Mat, colour: THREE.Color, s0: number, s1: number, t0: number, t1: number, y0: number, y1: number): void {
    if (s1 - s0 < 1e-3 || Math.abs(t1 - t0) < 1e-3 || y1 - y0 < 1e-3) return;
    P.box(m, colour, this.at((s0 + s1) / 2, (t0 + t1) / 2, (y0 + y1) / 2), this.u, (s1 - s0) / 2, (y1 - y0) / 2, Math.abs(t1 - t0) / 2);
  }

  /** A collider over the same box. */
  solid(ctx: ExteriorCtx, s0: number, s1: number, t0: number, t1: number, y0: number, y1: number, tag = 'rock'): void {
    if (s1 - s0 < 0.02 || y1 - y0 < 0.02) return;
    const c = this.at((s0 + s1) / 2, (t0 + t1) / 2, (y0 + y1) / 2);
    ctx.physics.tag(ctx.physics.addBox({ x: c.x, y: c.y, z: c.z, hx: (s1 - s0) / 2, hy: (y1 - y0) / 2, hz: Math.abs(t1 - t0) / 2, rotY: this.ry }), tag);
  }
}

const near = (p: Pt, q: Pt, d = 0.35) => Math.hypot(p[0] - q[0], p[1] - q[1]) < d;

/** The part of `subject` inside the convex polygon `clip` (Sutherland-Hodgman), in the subject's winding. */
function clipConvex(subject: Pt[], clip: Pt[]): Pt[] {
  const cx = clip.reduce((s, p) => s + p[0], 0) / clip.length;
  const cz = clip.reduce((s, p) => s + p[1], 0) / clip.length;
  let out = subject.slice();
  for (let i = 0; i < clip.length && out.length; i += 1) {
    const A = clip[i];
    const B = clip[(i + 1) % clip.length];
    const side = (p: Pt) => (B[0] - A[0]) * (p[1] - A[1]) - (B[1] - A[1]) * (p[0] - A[0]);
    const sc = side([cx, cz]) >= 0 ? 1 : -1;
    const input = out;
    out = [];
    for (let j = 0; j < input.length; j += 1) {
      const P = input[j];
      const Q = input[(j + 1) % input.length];
      const sp = side(P) * sc;
      const sq = side(Q) * sc;
      if (sp >= 0) out.push(P);
      if ((sp >= 0) !== (sq >= 0)) {
        const f = sp / (sp - sq);
        out.push([P[0] + (Q[0] - P[0]) * f, P[1] + (Q[1] - P[1]) * f]);
      }
    }
  }
  // Drop repeated corners and those in a straight line.
  const clean: Pt[] = [];
  for (const p of out) if (!clean.length || !near(clean[clean.length - 1], p, 0.05)) clean.push(p);
  if (clean.length > 1 && near(clean[0], clean[clean.length - 1], 0.05)) clean.pop();
  return clean.filter((p, i) => {
    const a = clean[(i + clean.length - 1) % clean.length];
    const b = clean[(i + 1) % clean.length];
    return Math.abs((p[0] - a[0]) * (b[1] - a[1]) - (p[1] - a[1]) * (b[0] - a[0])) > 0.02;
  });
}

/** Outward unit normals of an outline's edges. */
function normalsOf(poly: Pt[]): Pt[] {
  return poly.map((a, i) => {
    const b = poly[(i + 1) % poly.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    let nx = -(b[1] - a[1]) / len;
    let nz = (b[0] - a[0]) / len;
    if (pointInPoly((a[0] + b[0]) / 2 + nx * 0.05, (a[1] + b[1]) / 2 + nz * 0.05, poly)) {
      nx = -nx;
      nz = -nz;
    }
    return [nx, nz];
  });
}

/** The outline pushed out by `d` (each corner along its mitre). */
function offset(poly: Pt[], d: number): Pt[] {
  const ns = normalsOf(poly);
  return poly.map((p, i) => {
    const n1 = ns[(i - 1 + poly.length) % poly.length];
    const n2 = ns[i];
    const k = 1 + n1[0] * n2[0] + n1[1] * n2[1];
    const m = k > 0.2 ? d / k : d;
    return [p[0] + (n1[0] + n2[0]) * m, p[1] + (n1[1] + n2[1]) * m];
  });
}

/** Whether the corner at poly[i] is convex (the inside angle under 180°). */
function convexAt(poly: Pt[], i: number): boolean {
  const p = poly[i];
  const a = poly[(i - 1 + poly.length) % poly.length];
  const b = poly[(i + 1) % poly.length];
  const la = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1;
  const lb = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1;
  const dA: Pt = [(p[0] - a[0]) / la, (p[1] - a[1]) / la];
  const dB: Pt = [(b[0] - p[0]) / lb, (b[1] - p[1]) / lb];
  return pointInPoly(p[0] + (dB[0] - dA[0]) * 0.05, p[1] + (dB[1] - dA[1]) * 0.05, poly);
}

/** A flat horizontal face over an outline (with holes), facing up or down. */
function flat(P: Parts, m: keyof Parts['g'], colour: THREE.Color, contour: Pt[], holes: Pt[][], y: number, up: boolean): void {
  const c2 = contour.map((p) => new THREE.Vector2(p[0], p[1]));
  const h2 = holes.map((h) => h.map((p) => new THREE.Vector2(p[0], p[1])));
  const all = [...c2, ...h2.flat()];
  const G = P.g[m];
  const nrm = new V3(0, up ? 1 : -1, 0);
  for (const t of THREE.ShapeUtils.triangulateShape(c2, h2)) {
    const [p0, p1, p2] = [all[t[0]], all[t[1]], all[t[2]]];
    // A front face seen from above winds counter-clockwise in x, z with z flipped: (p1 - p0) × (p2 - p0) has
    // y = dz1 dx2 - dx1 dz2, positive for one that faces up.
    const fy = (p1.y - p0.y) * (p2.x - p0.x) - (p1.x - p0.x) * (p2.y - p0.y);
    const order = (fy > 0) === up ? [t[0], t[1], t[2]] : [t[0], t[2], t[1]];
    const ids = order.map((k) => G.vert(new V3(all[k].x, y, all[k].y), nrm, all[k].x, all[k].y, 1, 0, colour));
    G.tri(ids[0], ids[1], ids[2]);
  }
}

/**
 * A flat roof's edge as the RIC has it: a sky-blue cornice slab 15 cm thick standing 45 cm out all round at the
 * wall tops `y`, the concrete roof inside, and a red parapet 80 cm high with a pale coping on the wall line,
 * except where `covered` (a taller part stands there).
 */
function roofEdge(P: Parts, poly: Pt[], y: number, covered: (x: number, z: number) => boolean = () => false): void {
  const out = offset(poly, 0.45);
  flat(P, 'paint', C.blue, out, [poly], y + 0.15, true);
  flat(P, 'paint', C.soffit, out, [], y, false);
  flat(P, 'paint', C.concrete, poly, [], y + 0.16, true);
  for (let i = 0; i < out.length; i += 1) {
    const e = new Edge(out[i], out[(i + 1) % out.length], out);
    e.box(P, 'paint', C.blue, 0, e.len, -0.005, 0.005, y, y + 0.15);
  }
  for (let i = 0; i < poly.length; i += 1) {
    const e = new Edge(poly[i], poly[(i + 1) % poly.length], poly);
    if (e.len < 0.05) continue;
    // Runs of the edge not under a taller part (tested 10 cm in from the wall).
    const steps = Math.max(1, Math.ceil(e.len / 0.25));
    let run0 = -1;
    const flush = (s0: number, s1: number) => {
      const ext0 = s0 <= 1e-3 && !convexAt(poly, i) ? 0.22 : 0;
      const ext1 = s1 >= e.len - 1e-3 && !convexAt(poly, (i + 1) % poly.length) ? 0.22 : 0;
      e.box(P, 'paint', C.red, s0 - ext0, s1 + ext1, -0.22, 0, y + 0.15, y + 0.95);
      e.box(P, 'paint', C.cap, s0 - ext0, s1 + ext1, -0.25, 0.03, y + 0.95, y + 1.0);
    };
    for (let k = 0; k <= steps; k += 1) {
      const s = Math.min(e.len, ((k + 0.5) * e.len) / steps);
      const [x, z] = e.xz(Math.min(s, e.len - 0.01), -0.1);
      const open = k < steps && !covered(x, z);
      if (open && run0 < 0) run0 = (k * e.len) / steps;
      if (!open && run0 >= 0) {
        flush(run0, (k * e.len) / steps);
        run0 = -1;
      }
    }
  }
}

/** A steel railing along p→q (posts at most `gap` apart), rails at the given heights above the line. */
function railing(P: Parts, p: THREE.Vector3, q: THREE.Vector3, heights: number[], gap = 1.3): void {
  const len = Math.hypot(q.x - p.x, q.z - p.z);
  const n = Math.max(1, Math.ceil(len / gap));
  const top = Math.max(...heights);
  for (let k = 0; k <= n; k += 1) {
    const b = p.clone().lerp(q, k / n);
    P.tube('metal', C.white, b, b.clone().setY(b.y + top + 0.02), 0.022, 6);
  }
  for (const h of heights) P.tube('metal', C.white, p.clone().setY(p.y + h), q.clone().setY(q.y + h), h === top ? 0.026 : 0.016, 6);
}

// ==================================================================== materials

/**
 * The RIC's materials, made once per campus (its shed shares them): the walls' bay texture with open panes and
 * painted (the fourth-storey block), paint (plastered, coloured by the vertices), the brick, the steps' granite,
 * the cladding's rough stone, steel, glass, and plain coloured trim (doors, soil, shrubs, tanks, panels).
 */
type MatKey = keyof Parts['g'] | 'see' | 'facade';
const MATS = new WeakMap<THREE.Group, Record<MatKey, THREE.Material>>();
function materials(ctx: ExteriorCtx): Record<MatKey, THREE.Material> {
  const hit = MATS.get(ctx.group);
  if (hit) return hit;
  const white = whiteTexture();
  const mats: Record<MatKey, THREE.Material> = {
    see: ctx.wallMaterial(true, { map: bayTexture(true) }),
    facade: ctx.wallMaterial(false, { map: bayTexture(false) }),
    paint: ctx.wallMaterial(false, { map: white, weather: null }),
    // ('colour': the brick's own pattern round the paint's brick colour, which it fades to far off. A 'replace' layer is
    // tinted by the vertex colour all the same: worldTex blends before three.js multiplies the vertex colours in.)
    brick: ctx.wallMaterial(false, { map: white, surface: 'red_brick', mode: 'colour', weather: null, relief: 1.0, antiTile: 0 }),
    stone: ctx.wallMaterial(false, { map: white, surface: 'granite_tile', mode: 'detail', weather: null, antiTile: 0 }),
    clad: ctx.wallMaterial(false, { map: white, surface: 'rough_block_wall', mode: 'detail', weather: null, scale: 1.2, antiTile: 0 }),
    // Steel railings and glass: shiny, coloured by the vertices.
    metal: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.8, roughness: 0.16 }),
    trim: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.15 }),
  };
  MATS.set(ctx.group, mats);
  return mats;
}

/** Meshes from a set of parts (and wall builders), into the campus group. */
function emit(ctx: ExteriorCtx, P: Parts, name: string, walls: { see?: GeoBuilder; facade?: GeoBuilder } = {}): void {
  const mats = materials(ctx);
  const add = (g: GeoBuilder | undefined, m: THREE.Material, k: string) => {
    if (!g?.vertexCount) return;
    const mesh = new THREE.Mesh(g.build(), m);
    mesh.name = `${name}-${k}`;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    ctx.group.add(mesh);
  };
  add(walls.see, mats.see, 'see');
  add(walls.facade, mats.facade, 'facade');
  for (const k of Object.keys(P.g) as (keyof Parts['g'])[]) add(P.g[k], mats[k], k);
}

/** The RIC's parts, waiting for the end of the building pass (build()). */
let PENDING: { P: Parts; see: GeoBuilder; facade: GeoBuilder; ctx: ExteriorCtx } | null = null;
function flush(): void {
  if (!PENDING) return;
  const { P, see, facade, ctx } = PENDING;
  PENDING = null;
  emit(ctx, P, 'ric', { see, facade });
}

// ==================================================================== the exterior

/** Builders the walls go to (walls(), then build()). */
let SHELL: { see: GeoBuilder; facade: GeoBuilder; paint: GeoBuilder } | null = null;

/** Colours the shell's plinth (interior.ts paints it grey stone) the RIC's yellow. */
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
  const P = new Parts();
  const shell = SHELL ?? { see: new GeoBuilder(), facade: new GeoBuilder(), paint: new GeoBuilder() };
  SHELL = null;
  repaintPlinth(shell.paint);
  // The shell's plinth is the first thing in the paint builder; the rest is added after it.
  P.g.paint = shell.paint;

  const { pts, ground, floor: F0, top } = ctx;
  const H = ctx.built?.openings.storeyH ?? ctx.storeyH;
  const edges = pts.map((p, i) => new Edge(p, pts[(i + 1) % pts.length], pts)).map((e, i) => ({ e, i }));
  const edgeAt = (p: Pt, q: Pt) => edges.find(({ e }) => (near(e.a, p) && near(e.b, q)) || (near(e.a, q) && near(e.b, p)));
  const windows = ctx.built?.openings.windows ?? [];
  const doors = ctx.built?.openings.doors ?? [];

  // ------------------------------------------------------------------ the front, and what stands on it
  const door = ctx.built?.entrance;
  const hint: Pt = door ? [door.doorX, door.doorZ] : FRONT_HINT;
  const front = edges
    .filter(({ e }) => e.len > 10)
    .sort((x, y) => segDist(hint[0], hint[1], x.e.a, x.e.b).d - segDist(hint[0], hint[1], y.e.a, y.e.b).d)[0];
  const F = front.e;
  const L = F.len;
  const bays = Math.max(1, Math.round(L / ctx.bay));
  const bayL = L / bays;
  // The tower stands on the bay line nearest the middle (an even number of bays: the middle), two bays wide.
  const c = Math.round(bays / 2) * bayL;
  const HT = Math.min(3.3, bayL * 1.1);
  const T_FRONT = 0.5;

  // The doors: the main one (open) and its twin across the tower (closed), each with its own flight of steps.
  const mainDoor: WallOpening | undefined = door ? doors.find((d) => near([(d.a[0] + d.b[0]) / 2, (d.a[1] + d.b[1]) / 2], [door.doorX, door.doorZ], 0.6)) : undefined;
  const sDoor = mainDoor ? (F.s(mainDoor.a) + F.s(mainDoor.b)) / 2 : c - 1.6;
  const doorW = mainDoor ? Math.hypot(mainDoor.b[0] - mainDoor.a[0], mainDoor.b[1] - mainDoor.a[1]) : 1.6;
  const doorH = mainDoor ? mainDoor.y1 - mainDoor.y0 : 2.2;
  const onFront = mainDoor ? Math.abs(F.t(mainDoor.a)) < 0.1 : true;
  const off = Math.abs(sDoor - c);
  const twin = onFront && off >= 1.2 && off < HT;
  const flights: { s: number; w: number }[] = twin
    ? [{ s: c - off, w: Math.min(2.4, 2 * off - 0.8) }, { s: c + off, w: Math.min(2.4, 2 * off - 0.8) }]
    : [{ s: onFront ? sDoor : c, w: 2.6 }];

  // ------------------------------------------------------------------ porch
  const D = 2.6;
  const slab0 = F0 + H - 0.2;
  const slab1 = F0 + H + 0.03;
  const gMin = (s0: number, s1: number, t0: number, t1: number) => {
    let g = Infinity;
    for (let i = 0; i <= 4; i += 1) for (let j = 0; j <= 4; j += 1) g = Math.min(g, ground.heightAt(...F.xz(s0 + ((s1 - s0) * i) / 4, t0 + ((t1 - t0) * j) / 4)));
    return g;
  };
  const porchBottom = gMin(0, L, 0, D + 3) - 0.4;
  F.box(P, 'paint', C.plinth, 0, L, 0, D, porchBottom, F0 - 0.04);
  F.box(P, 'stone', C.porch, 0, L, 0, D + 0.02, F0 - 0.04, F0);
  F.solid(ctx, 0, L, 0, D, porchBottom, F0);
  // The slab overhead: concrete soffit, a blue fascia round its edge, and the red band on the wall above it.
  F.box(P, 'paint', C.white, 0, L, 0, D + 0.1, slab0, slab1);
  F.box(P, 'paint', C.blue, -0.12, L + 0.12, D + 0.1, D + 0.22, slab0 - 0.22, slab1 + 0.08);
  F.box(P, 'paint', C.blue, -0.12, 0, 0, D + 0.1, slab0 - 0.22, slab1 + 0.08);
  F.box(P, 'paint', C.blue, L, L + 0.12, 0, D + 0.1, slab0 - 0.22, slab1 + 0.08);
  F.box(P, 'paint', C.red, 0, L, 0, 0.09, slab1, F0 + H + 0.6);

  // Steps: flights of blue-grey stone, n rises of at most 16 cm, out from the porch's edge.
  const TREAD = 0.32;
  let stairFoot = D;
  let stairBottom = porchBottom;
  for (const f of flights) {
    let n = 2;
    let footG = 0;
    for (let pass = 0; pass < 6; pass += 1) {
      footG = ground.heightAt(...F.xz(f.s, D + (n - 1) * TREAD + 0.25));
      const want = Math.max(2, Math.ceil(Math.max(0, F0 - footG) / 0.16));
      if (want === n) break;
      n = Math.min(14, want);
    }
    const rise = Math.max(0.05, F0 - footG) / n;
    stairFoot = Math.max(stairFoot, D + (n - 1) * TREAD);
    const bottom = Math.min(porchBottom, footG - 0.4);
    stairBottom = Math.min(stairBottom, bottom);
    const s0 = f.s - f.w / 2;
    const s1 = f.s + f.w / 2;
    for (let k = 1; k < n; k += 1) {
      const y = F0 - k * rise;
      const t0 = D + (k - 1) * TREAD;
      F.box(P, 'stone', C.step, s0, s1, t0, t0 + TREAD + 0.004, bottom, y);
      F.box(P, 'trim', C.nosing, s0, s1, t0 + TREAD - 0.05, t0 + TREAD + 0.006, y - 0.004, y + 0.006);
      F.solid(ctx, s0, s1, t0, t0 + TREAD, bottom, y);
    }
    // Stone-clad cheek walls with a steel handrail on the outer side of each flight (both when there is one).
    const outer = twin ? [f.s < c ? s0 - 0.25 : s1] : [s0 - 0.25, s1];
    const tEnd = D + (n - 1) * TREAD + 0.05;
    const yEnd = F0 - (n - 1) * rise;
    for (const sc of outer) {
      const shape = new THREE.Shape();
      shape.moveTo(D - 0.02, bottom);
      shape.lineTo(tEnd, bottom);
      shape.lineTo(tEnd, yEnd + 0.22);
      shape.lineTo(D - 0.02, F0 + 0.22);
      shape.closePath();
      const basis = new THREE.Matrix4().makeBasis(F.n, UP, F.u).setPosition(F.at(sc, 0, 0));
      P.geo('clad', C.clad, new THREE.ExtrudeGeometry(shape, { depth: 0.25, bevelEnabled: false }), basis);
      // Solid up to the handrail's top, a box a tread long down the flight. (Solid only to the porch's cheek top, it
      // was a 22 cm step up from the porch, and from there the player walked off through the handrail.)
      const segs = Math.max(1, n - 1);
      for (let j = 0; j < segs; j += 1) {
        const ta = D + ((tEnd - D) * j) / segs;
        const tb = D + ((tEnd - D) * (j + 1)) / segs;
        F.solid(ctx, sc, sc + 0.25, ta, tb, bottom, F0 + 0.22 + ((ta - D) / (tEnd - D)) * (yEnd - F0) + 0.92);
      }
      const m = sc + 0.125;
      const tr = tEnd - 0.1;
      railing(P, F.at(m, D + 0.08, F0 + 0.22), F.at(m, tr, F0 + 0.22 + ((tr - D) / (tEnd - D)) * (yEnd - F0)), [0.35, 0.62, 0.9], 1.0);
    }
  }
  // The planter between the two flights: stone-clad, soil and shrubs on top.
  if (twin) {
    const p0 = flights[0].s + flights[0].w / 2;
    const p1 = flights[1].s - flights[1].w / 2;
    F.box(P, 'clad', C.clad, p0, p1, D - 0.02, stairFoot + 0.05, stairBottom, F0 + 0.28);
    F.box(P, 'trim', C.soil, p0 + 0.06, p1 - 0.06, D + 0.04, stairFoot - 0.01, F0 + 0.28, F0 + 0.29);
    F.solid(ctx, p0, p1, D, stairFoot + 0.05, stairBottom, F0 + 0.28);
    const shrubs = Math.max(2, Math.round((stairFoot - D) / 0.5));
    for (let k = 0; k < shrubs; k += 1) {
      const t = D + 0.3 + ((stairFoot - D - 0.5) * (k + 0.5)) / shrubs;
      const r = 0.27 + 0.07 * Math.sin(k * 2.3 + 1);
      const g = new THREE.IcosahedronGeometry(r, 1);
      g.scale(1, 0.8, 1);
      P.geo('trim', k % 2 ? C.leaf : C.leaf2, g, new THREE.Matrix4().makeTranslation(F.at((p0 + p1) / 2 + 0.05 * Math.sin(k * 3.1), t, F0 + 0.29 + r * 0.6)));
    }
  }

  // Columns: round and white, at the porch's ends and either side of the steps.
  const stairs0 = Math.min(...flights.map((f) => f.s - f.w / 2)) - 0.25;
  const stairs1 = Math.max(...flights.map((f) => f.s + f.w / 2)) + 0.25;
  const colT = D - 0.32;
  const cols = [0.4, stairs0 - 0.4, stairs1 + 0.4, L - 0.4].filter((s, i, a) => a.findIndex((q) => Math.abs(q - s) < 0.6) === i);
  for (const s of cols) {
    const h = slab0 - F0;
    P.geo('paint', C.white, new THREE.CylinderGeometry(0.21, 0.22, h, 20), new THREE.Matrix4().makeTranslation(F.at(s, colT, F0 + h / 2)));
    F.solid(ctx, s - 0.21, s + 0.21, colT - 0.21, colT + 0.21, F0, slab0);
  }
  // Railings: along the porch's edge (not across the steps) and its two ends.
  const rails = [0.22, 0.48, 0.74, 1.0];
  const rt = D - 0.08;
  for (const [s0, s1] of [[0.12, stairs0], [stairs1, L - 0.12]] as [number, number][]) {
    if (s1 - s0 < 0.3) continue;
    railing(P, F.at(s0, rt, F0), F.at(s1, rt, F0), rails);
    F.solid(ctx, s0, s1, rt - 0.05, rt + 0.05, F0, F0 + 1.05, 'metal');
  }
  for (const s of [0.08, L - 0.08]) {
    railing(P, F.at(s, 0.12, F0), F.at(s, rt, F0), rails);
    F.solid(ctx, s - 0.05, s + 0.05, 0.12, rt, F0, F0 + 1.05, 'metal');
  }

  // The twin door: closed double leaves of dark timber in a frame, where the main door's twin would be.
  if (twin) {
    const sd = 2 * c - sDoor;
    F.box(P, 'trim', C.door, sd - doorW / 2 - 0.08, sd + doorW / 2 + 0.08, 0, 0.06, F0, F0 + doorH + 0.08);
    for (const side of [-1, 1]) {
      const m = sd + (side * doorW) / 4;
      F.box(P, 'trim', C.doorPanel, m - doorW / 4 + 0.03, m + doorW / 4 - 0.03, 0.06, 0.09, F0 + 0.02, F0 + doorH - 0.04);
      F.box(P, 'metal', C.white, sd + side * 0.07 - 0.015, sd + side * 0.07 + 0.015, 0.09, 0.14, F0 + 0.95, F0 + 1.15);
    }
  }

  // ------------------------------------------------------------------ the fourth-storey block and the tower
  const part = ctx.b.parts?.[0];
  const yT = F0 + Math.max(4 * H, part ? part.height : 0);
  const pent = part ? clipConvex(pts, part.pts) : [];
  const hasPent = pent.length >= 3 && Math.abs(polyArea(pent)) > 20;
  // How far behind the front the block's front wall stands (the tower runs back to it).
  const tBack = hasPent ? Math.max(...pent.map((p) => F.t(p)).filter((t) => t < -0.5)) - 0.1 : -2.0;
  if (hasPent) {
    const ns = normalsOf(pent);
    for (let i = 0; i < pent.length; i += 1) {
      const a = pent[i];
      const b = pent[(i + 1) % pent.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.05) continue;
      const n = new V3(ns[i][0], 0, ns[i][1]);
      const nb = Math.max(1, Math.round(len / ctx.bay));
      const v0 = (top - F0) / H;
      const v1 = (yT - F0) / H;
      const G = shell.facade;
      const ids = [
        G.vert(new V3(a[0], top, a[1]), n, 0, v0, 0.92, 0.5, C.white), G.vert(new V3(a[0], yT, a[1]), n, 0, v1, 1, 0.5, C.white),
        G.vert(new V3(b[0], yT, b[1]), n, nb, v1, 1, 0.5, C.white), G.vert(new V3(b[0], top, b[1]), n, nb, v0, 0.92, 0.5, C.white),
      ];
      // Counter-clockwise seen from outside.
      const face = new V3().subVectors(new V3(a[0], yT, a[1]), new V3(a[0], top, a[1])).cross(new V3(b[0] - a[0], 0, b[1] - a[1]));
      if (face.dot(n) > 0) G.quad(ids[0], ids[1], ids[2], ids[3]);
      else G.quad(ids[3], ids[2], ids[1], ids[0]);
      const e = new Edge(a, b, pent);
      e.solid(ctx, 0, len, -0.25, 0, top, yT);
    }
    roofEdge(P, pent, yT);
    rooftop(P, pent, yT + 0.16);
  }
  // The wings' roof, its parapet broken where the fourth-storey block stands on the outline.
  roofEdge(P, pts, top, hasPent ? (x, z) => pointInPoly(x, z, pent) : undefined);

  // The tower: four glazed strips between red piers, a red band below and above them, from the porch slab up.
  const yb = slab1;
  const glass0 = yb + 0.7;
  const glass1 = yT - 0.55;
  const WS = 0.95;
  const PW = (2 * HT - 4 * WS) / 5;
  const tw0 = c - HT;
  F.box(P, 'paint', C.red, tw0, c + HT, -0.02, T_FRONT, yb, glass0);
  F.box(P, 'paint', C.red, tw0, c + HT, -0.02, T_FRONT, glass1, yT);
  for (let k = 0; k < 5; k += 1) {
    const s0 = tw0 + k * (PW + WS);
    F.box(P, 'paint', C.red, s0, s0 + PW, -0.02, T_FRONT, glass0, glass1);
  }
  const panes = Math.max(4, Math.round((glass1 - glass0) / 1.05));
  for (let k = 0; k < 4; k += 1) {
    const s0 = tw0 + PW + k * (PW + WS);
    const s1 = s0 + WS;
    F.box(P, 'glass', C.white, s0, s1, 0.12, 0.15, glass0, glass1);
    // White frames: sides, head, sill and a transom every metre or so.
    F.box(P, 'paint', C.white, s0, s0 + 0.05, 0.15, 0.2, glass0, glass1);
    F.box(P, 'paint', C.white, s1 - 0.05, s1, 0.15, 0.2, glass0, glass1);
    for (let j = 0; j <= panes; j += 1) {
      const y = glass0 + ((glass1 - glass0) * j) / panes;
      F.box(P, 'paint', C.white, s0, s1, 0.15, 0.2, y - (j === 0 || j === panes ? 0.06 : 0.025), y + (j === 0 || j === panes ? 0.06 : 0.025));
    }
  }
  // Above the wings' roof the tower runs back to the fourth-storey block.
  F.box(P, 'paint', C.red, tw0, c + HT, tBack, -0.02, top, yT);
  F.solid(ctx, tw0, c + HT, tBack, T_FRONT, yb, yT);
  // Its cornice: a blue slab wider than the tower, over the block's own.
  F.box(P, 'paint', C.blue, tw0 - 0.5, c + HT + 0.5, tBack, T_FRONT + 0.5, yT, yT + 0.16);
  F.box(P, 'paint', C.soffit, tw0 - 0.49, c + HT + 0.49, tBack, T_FRONT + 0.49, yT - 0.005, yT);
  // The arched parapet: a segmental arch from 75 cm up at its sides to 2.1 m at the crown, with three portholes.
  const yA = yT + 0.16;
  const crown = 2.1;
  const shoulder = 0.75;
  const yc = (crown * crown - shoulder * shoulder - HT * HT) / (2 * (crown - shoulder));
  const R = crown - yc;
  const a0 = Math.atan2(shoulder - yc, HT);
  const a1 = Math.PI - a0;
  const holes: [number, number, number][] = [[0, 1.22, 0.42], [-1.75, 0.95, 0.2], [1.75, 0.95, 0.2]];
  const arch = new THREE.Shape();
  arch.moveTo(-HT, 0);
  arch.lineTo(HT, 0);
  arch.lineTo(HT, shoulder);
  arch.absarc(0, yc, R, a0, a1, false);
  arch.lineTo(-HT, 0);
  for (const [hx, hy, hr] of holes) {
    const h = new THREE.Path();
    h.absarc(hx, hy, hr, 0, Math.PI * 2, true);
    arch.holes.push(h);
  }
  const archDepth = 0.3;
  const archAt = new THREE.Matrix4().makeBasis(F.u, UP, F.n).setPosition(F.at(c, T_FRONT - archDepth, yA));
  P.geo('paint', C.red, new THREE.ExtrudeGeometry(arch, { depth: archDepth, bevelEnabled: false, curveSegments: 24 }), archAt);
  // A white coping along the curve, and white rims and dark glass in the portholes.
  const cope = new THREE.Shape();
  cope.absarc(0, yc, R + 0.07, a0 - 0.004, a1 + 0.004, false);
  cope.absarc(0, yc, R, a1, a0, true);
  const copeAt = new THREE.Matrix4().makeBasis(F.u, UP, F.n).setPosition(F.at(c, T_FRONT - archDepth - 0.03, yA));
  P.geo('paint', C.white, new THREE.ExtrudeGeometry(cope, { depth: archDepth + 0.06, bevelEnabled: false, curveSegments: 32 }), copeAt);
  for (const [hx, hy, hr] of holes) {
    const rimAt = new THREE.Matrix4().makeBasis(F.u, UP, F.n).setPosition(F.at(c + hx, T_FRONT + 0.005, yA + hy));
    P.geo('paint', C.white, new THREE.TorusGeometry(hr, 0.045, 8, 28), rimAt);
    const paneAt = new THREE.Matrix4().makeBasis(F.u, UP, F.n).setPosition(F.at(c + hx, T_FRONT - 0.12, yA + hy));
    P.geo('glass', C.white, new THREE.CircleGeometry(hr, 24), paneAt);
  }
  // The lightning conductor on its left shoulder.
  const rod = F.at(tw0 + 0.3, T_FRONT - 0.5, yA);
  P.tube('metal', C.white, rod, rod.clone().setY(yA + 2.9), 0.022, 6);
  P.geo('metal', C.white, new THREE.SphereGeometry(0.05, 8, 6), new THREE.Matrix4().makeTranslation(rod.x, yA + 2.92, rod.z));

  // ------------------------------------------------------------------ the walls' brick piers
  const blueEdges = FIN.map(([p, q]) => edgeAt(p, q)).filter((x) => !!x);
  const blank = edgeAt(...BLANK);
  const clad = new Set([...blueEdges.map((x) => x!.i), ...(blank ? [blank.i] : [])]);
  for (const { e, i } of edges) {
    if (e.len < 0.05) continue;
    const cvA = convexAt(pts, i);
    const cvB = convexAt(pts, (i + 1) % pts.length);
    if (clad.has(i)) {
      // Clad: blue (the north-east corner) or yellow with a brick pier at its front corner (the end wall).
      // 12 cm thick: over the shell's window sills, which stand 10 cm proud (the windows behind it are blind).
      const isBlank = blank?.i === i;
      const s0 = cvA ? -0.12 : 0;
      const s1 = e.len + (cvB ? 0.12 : 0);
      e.box(P, 'paint', isBlank ? C.yellow : C.blue, s0, s1, 0, 0.12, F0 - 1.0, top);
      if (isBlank) {
        const atA = near(e.a, BLANK[0]);
        const p0 = atA ? -0.14 : e.len - 1.5;
        const p1 = atA ? 1.5 : e.len + 0.14;
        e.box(P, 'brick', C.brick, p0, p1, 0, 0.14, F0 - 0.75, top);
      }
      continue;
    }
    const isFront = e === F;
    const cols = runsOn(e, windows);
    const doorRuns = runsOn(e, doors);
    const M = 0.1;
    const gaps: [number, number][] = [];
    if (!cols.length) {
      if (e.len < 1.7) gaps.push([0, e.len]);
      else gaps.push([0, 0.8], [e.len - 0.8, e.len]);
    } else {
      gaps.push([0, cols[0][0] - M]);
      for (let k = 0; k + 1 < cols.length; k += 1) {
        const g0 = cols[k][1] + M;
        const g1 = cols[k + 1][0] - M;
        const mid = (g0 + g1) / 2;
        const w = Math.min(1.3, g1 - g0);
        gaps.push([mid - w / 2, mid + w / 2]);
      }
      gaps.push([cols[cols.length - 1][1] + M, e.len]);
    }
    for (let [s0, s1] of gaps) {
      if (s1 - s0 < 0.25) continue;
      if (s0 <= 1e-3 && cvA) s0 -= 0.08;
      if (s1 >= e.len - 1e-3 && cvB) s1 += 0.08;
      // Not over a doorway: from above its head.
      let y0 = isFront ? F0 : F0 - 0.75;
      for (const d of doorRuns) if (d[0] < s1 && d[1] > s0) y0 = Math.max(y0, d[2] + 0.12);
      if (isFront) {
        // On the front, the tower stands over the middle: the piers there stop under the porch slab.
        const inT0 = Math.max(s0, tw0);
        const inT1 = Math.min(s1, c + HT);
        if (inT1 > inT0) {
          e.box(P, 'brick', C.brick, inT0, inT1, 0, 0.08, y0, slab0);
          if (s0 < tw0) e.box(P, 'brick', C.brick, s0, tw0, 0, 0.08, y0, top);
          if (s1 > c + HT) e.box(P, 'brick', C.brick, c + HT, s1, 0, 0.08, y0, top);
          continue;
        }
      }
      e.box(P, 'brick', C.brick, s0, s1, 0, 0.08, y0, top);
    }
  }

  // ------------------------------------------------------------------ the balconies at the north-east end
  const bal = edgeAt(...BALCONY);
  if (bal) {
    const e = bal.e;
    for (let f = 1; f < Math.round((top - F0) / H); f += 1) {
      const y = F0 + f * H;
      e.box(P, 'paint', C.white, 0.3, e.len - 0.3, 0, 1.35, y - 0.18, y + 0.02);
      e.box(P, 'paint', C.blue, 0.18, e.len - 0.18, 1.35, 1.47, y - 0.26, y + 0.1);
      e.box(P, 'paint', C.blue, 0.18, 0.3, 0, 1.35, y - 0.26, y + 0.1);
      e.box(P, 'paint', C.blue, e.len - 0.3, e.len - 0.18, 0, 1.35, y - 0.26, y + 0.1);
      railing(P, e.at(0.3, 1.3, y + 0.1), e.at(e.len - 0.3, 1.3, y + 0.1), [0.25, 0.5, 0.75, 1.0], 1.2);
      railing(P, e.at(0.3, 0.1, y + 0.1), e.at(0.3, 1.3, y + 0.1), [0.25, 0.5, 0.75, 1.0], 1.2);
      railing(P, e.at(e.len - 0.3, 0.1, y + 0.1), e.at(e.len - 0.3, 1.3, y + 0.1), [0.25, 0.5, 0.75, 1.0], 1.2);
    }
    // Square brick columns under the first floor's balcony.
    for (const s of [0.55, e.len - 0.55]) {
      const g = ground.heightAt(...e.xz(s, 1.05)) - 0.3;
      e.box(P, 'brick', C.brick, s - 0.18, s + 0.18, 0.87, 1.23, g, F0 + H - 0.18);
      e.solid(ctx, s - 0.18, s + 0.18, 0.87, 1.23, g, F0 + H - 0.18);
    }
  }

  // ------------------------------------------------------------------ rainwater downpipes
  for (const { e, i } of edges) {
    if (e === F || clad.has(i) || e.len < 4 || !convexAt(pts, (i + 1) % pts.length)) continue;
    const next = edges[(i + 1) % edges.length].e;
    if (next.len < 3 || next === F) continue;
    const p = e.at(e.len - 0.32, 0.13, 0);
    const g = ground.heightAt(p.x, p.z);
    P.tube('paint', C.white, p.clone().setY(g + 0.15), p.clone().setY(top - 0.05), 0.055, 10);
    P.tube('paint', C.white, p.clone().setY(g + 0.15), e.at(e.len - 0.32, 0.4, g + 0.05), 0.055, 10);
  }

  // ------------------------------------------------------------------ the plinth's vents
  // Low three-pane vents under the windows, into the space under the raised ground floor (not behind the porch
  // or where a door's steps stand, and only where the plinth shows above the ground).
  for (const { e, i } of edges) {
    if (e === F || clad.has(i)) continue;
    const doorRuns = runsOn(e, doors);
    for (const [w0, w1] of runsOn(e, windows)) {
      const sm = (w0 + w1) / 2;
      const s0 = sm - 0.48;
      const s1 = sm + 0.48;
      if (doorRuns.some((d) => d[0] < s1 + 1.5 && d[1] > s0 - 1.5)) continue;
      const ya = F0 - 0.66;
      const yb = F0 - 0.3;
      if (Math.max(ground.heightAt(...e.xz(s0, 0.3)), ground.heightAt(...e.xz(s1, 0.3))) > ya - 0.08) continue;
      e.box(P, 'trim', C.ventFrame, s0, s1, 0.06, 0.09, ya, yb);
      e.box(P, 'trim', C.vent, s0 + 0.04, s1 - 0.04, 0.09, 0.095, ya + 0.04, yb - 0.04);
      for (const k of [1, 2]) {
        const sk = s0 + ((s1 - s0) * k) / 3;
        e.box(P, 'trim', C.ventFrame, sk - 0.02, sk + 0.02, 0.09, 0.1, ya, yb);
      }
    }
  }

  // ------------------------------------------------------------------ meshes
  // Its meshes are made once the building pass is over (a microtask: world.ts awaits a frame after it), so the
  // shed, built later in the pass, adds its parts to them rather than drawing its own.
  PENDING = { P, see: shell.see, facade: shell.facade, ctx };
  queueMicrotask(flush);

  // People wait at the foot of the main door's steps, a little to the side (away from the planter).
  if (door && onFront) {
    const f = flights.reduce((b, x) => (Math.abs(x.s - sDoor) < Math.abs(b.s - sDoor) ? x : b));
    const side = f.s < c ? -1 : 1;
    RIC_EXTERIOR.entrance = { doorX: door.doorX, doorZ: door.doorZ, wait: F.xz(f.s + side * (f.w / 2 + 0.7), stairFoot + 0.9) };
  }
}

/** On the roof of the fourth-storey block: two rows of solar panels facing south, and black water tanks. */
function rooftop(P: Parts, poly: Pt[], y: number): void {
  const cx = poly.reduce((s, p) => s + p[0], 0) / poly.length;
  const cz = poly.reduce((s, p) => s + p[1], 0) / poly.length;
  const inside = (x: number, z: number) => pointInPoly(x, z, poly) && poly.every((p, i) => segDist(x, z, p, poly[(i + 1) % poly.length]).d > 1.2);
  const tilt = (25 * Math.PI) / 180;
  for (let row = 0; row < 2; row += 1) {
    for (let k = -2; k < 2; k += 1) {
      const x = cx + (k + 0.5) * 1.08;
      const z = cz - 1.5 + row * 2.4;
      if (!inside(x, z) || !inside(x, z + 1.0) || !inside(x, z - 1.0)) continue;
      const g = new THREE.BoxGeometry(1.0, 0.04, 1.65);
      g.rotateX(tilt);
      P.geo('trim', C.panel, g, new THREE.Matrix4().makeTranslation(x, y + 0.75, z));
      for (const [dz, h] of [[-0.65, 1.05], [0.65, 0.45]] as [number, number][]) {
        for (const dx of [-0.42, 0.42]) P.tube('metal', C.white, new V3(x + dx, y, z + dz), new V3(x + dx, y + h, z + dz), 0.02, 5);
      }
    }
  }
  for (let k = 0; k < 3; k += 1) {
    const x = cx - 1.4 + k * 1.4;
    const z = cz - 4.2;
    if (!inside(x, z)) continue;
    P.geo('trim', C.concrete, new THREE.BoxGeometry(1.25, 0.3, 1.25), new THREE.Matrix4().makeTranslation(x, y + 0.15, z));
    P.geo('trim', C.tank, new THREE.CylinderGeometry(0.55, 0.55, 1.15, 16), new THREE.Matrix4().makeTranslation(x, y + 0.3 + 0.575, z));
    P.geo('trim', C.tank, new THREE.CylinderGeometry(0.2, 0.2, 0.12, 12), new THREE.Matrix4().makeTranslation(x, y + 1.51, z));
  }
}

/** The openings along an edge, merged where they overlap: [s0, s1, highest head]. */
function runsOn(e: Edge, list: WallOpening[]): [number, number, number][] {
  const raw: [number, number, number][] = [];
  for (const w of list) {
    if (Math.abs(e.t(w.a)) > 0.06 || Math.abs(e.t(w.b)) > 0.06) continue;
    const sa = e.s(w.a);
    const sb = e.s(w.b);
    const s0 = Math.min(sa, sb);
    const s1 = Math.max(sa, sb);
    if (s1 < -0.05 || s0 > e.len + 0.05) continue;
    raw.push([s0, s1, w.y1]);
  }
  raw.sort((p, q) => p[0] - q[0]);
  const out: [number, number, number][] = [];
  for (const r of raw) {
    const last = out[out.length - 1];
    if (last && r[0] <= last[1] + 0.05) {
      last[1] = Math.max(last[1], r[1]);
      last[2] = Math.max(last[2], r[2]);
    } else out.push([...r]);
  }
  return out;
}

export const RIC_EXTERIOR: CustomExterior = {
  ownRoof: true,
  // The paint is in the bay texture (yellow round white window frames): the walls' vertex colour stays white.
  wall: '#ffffff',
  // Bays of 3 m: the 18 m front has six, so the tower over its middle two stands between brick piers.
  bay: 3.0,
  // The ground floor stands about 1.15 m up, over a semi-basement with vents (eight steps up to the porch).
  plinth: 1.15,
  walls(B: ShellBuilders): ShellBuilders {
    SHELL = { see: new GeoBuilder(), facade: new GeoBuilder(), paint: new GeoBuilder() };
    return { ...B, see: SHELL.see, facade: SHELL.facade, plain: SHELL.paint };
  },
  build,
};

// ==================================================================== the shutter shed

/**
 * The shed in front of the south-west wing (an unnamed footprint): yellow walls, a rolling steel shutter between
 * two yellow corner pillars on its south-east end, a concrete apron before it, and a curved roof of dark sheet
 * that overhangs all round.
 */
function buildShed(ctx: ExteriorCtx): void {
  const P = PENDING?.P ?? new Parts();
  const { pts, top, ground } = ctx;
  const edges = pts.map((p, i) => new Edge(p, pts[(i + 1) % pts.length], pts));
  // The shutter's end: the short wall facing most nearly the way the RIC's front does (south-east).
  const facing = (e: Edge) => e.n.x * 0.783 + e.n.z * 0.622;
  const F = edges.filter((e) => e.len < 4.5).sort((a, b) => facing(b) - facing(a))[0] ?? edges[0];
  const W = F.len;
  const depth = Math.max(...pts.map((p) => -F.t(p)));
  const yG = Math.min(ground.heightAt(...F.xz(0.3, 0.8)), ground.heightAt(...F.xz(W - 0.3, 0.8)));
  const apron = yG + 0.08;
  F.box(P, 'paint', C.concrete, -0.3, W + 0.3, 0, 1.3, yG - 0.4, apron);
  F.solid(ctx, -0.3, W + 0.3, 0, 1.3, yG - 0.4, apron);
  // Pillars, shutter (dark steel, its slats a shade lighter, a bottom rail) and the box it rolls into.
  for (const [s0, s1] of [[0, 0.38], [W - 0.38, W]] as [number, number][]) F.box(P, 'paint', C.yellow, s0, s1, 0, 0.14, apron - 0.02, top);
  const sh0 = 0.38;
  const sh1 = W - 0.38;
  const shTop = top - 0.38;
  F.box(P, 'trim', C.shutter, sh0, sh1, 0, 0.04, apron, shTop);
  for (let y = apron + 0.1; y < shTop - 0.05; y += 0.11) F.box(P, 'trim', C.slat, sh0, sh1, 0.04, 0.05, y - 0.01, y + 0.01);
  F.box(P, 'trim', C.slat, sh0, sh1, 0.04, 0.07, apron + 0.02, apron + 0.07);
  F.box(P, 'trim', C.shutterBox, sh0, sh1, 0, 0.2, shTop, top);
  // The roof: a shallow curve across the shed (40 cm rise), 45 cm over the walls at the sides and ends.
  const rise = 0.42;
  const N = 12;
  const x0 = -0.45;
  const x1 = W + 0.45;
  const yAt = (k: number) => top + 0.06 + rise * (1 - ((2 * k) / N - 1) ** 2);
  const sAt = (k: number) => x0 + ((x1 - x0) * k) / N;
  const tFront = 0.5;
  const tBack = -depth - 0.45;
  const G = P.g.trim;
  for (let k = 0; k < N; k += 1) {
    const a0 = F.at(sAt(k), tFront, yAt(k));
    const a1 = F.at(sAt(k + 1), tFront, yAt(k + 1));
    const b0 = F.at(sAt(k), tBack, yAt(k));
    const b1 = F.at(sAt(k + 1), tBack, yAt(k + 1));
    const along = new V3().subVectors(a1, a0);
    const up = new V3().crossVectors(new V3().subVectors(b0, a0), along).normalize();
    if (up.y < 0) up.negate();
    const down = up.clone().negate();
    for (const [n, off] of [[up, 0], [down, -0.035]] as [THREE.Vector3, number][]) {
      const ids = [a0, a1, b1, b0].map((p) => G.vert(p.clone().setY(p.y + off), n, 0, 0, 1, 0, off ? C.roofUnder : C.roof));
      // Wound to face along n: the quad's first triangle (a0, a1, b1) has normal (a1 - a0) × (b1 - a0).
      const f = new V3().subVectors(a1, a0).cross(new V3().subVectors(b1, a0));
      if (f.dot(n) > 0) G.quad(ids[0], ids[1], ids[2], ids[3]);
      else G.quad(ids[3], ids[2], ids[1], ids[0]);
    }
    // The sheet's curved edge at either end: a 12 cm flashing following the curve, dark like the roof.
    for (const [t, out] of [[tFront, F.n], [tBack, F.n.clone().negate()]] as [number, THREE.Vector3][]) {
      const q = [F.at(sAt(k), t, yAt(k) - 0.12), F.at(sAt(k + 1), t, yAt(k + 1) - 0.12), F.at(sAt(k + 1), t, yAt(k + 1) + 0.01), F.at(sAt(k), t, yAt(k) + 0.01)];
      const ids = q.map((p) => G.vert(p, out, 0, 0, 1, 0, C.roof));
      const f = new V3().subVectors(q[1], q[0]).cross(new V3().subVectors(q[2], q[0]));
      if (f.dot(out) > 0) G.quad(ids[0], ids[1], ids[2], ids[3]);
      else G.quad(ids[3], ids[2], ids[1], ids[0]);
    }
  }
  // Under the curve at either end, in the roof's shadow: dark, as the space over the shutter is.
  for (const [t, flip] of [[0, false], [-depth, true]] as [number, boolean][]) {
    const sh = new THREE.Shape();
    sh.moveTo(0, 0);
    for (let k = 0; k <= N; k += 1) {
      const s = sAt(k);
      if (s < 0 || s > W) continue;
      sh.lineTo(s, yAt(k) - top - 0.02);
    }
    sh.lineTo(W, 0);
    sh.closePath();
    const n = flip ? F.n.clone().negate() : F.n;
    const at = new THREE.Matrix4().makeBasis(F.u, UP, n).setPosition(F.at(0, t + (flip ? -0.01 : 0.01), top));
    P.geo('trim', C.shutterBox, new THREE.ShapeGeometry(sh), at);
  }
  if (!PENDING) emit(ctx, P, 'ric-shed');
}

export const RIC_SHED: CustomExterior = {
  ownRoof: true,
  solid: true,
  wall: PAINT.yellow,
  build: buildShed,
};
