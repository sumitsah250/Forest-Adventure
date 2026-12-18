// The Department of Civil Engineering ("B block", IOE Pashchimanchal Campus, Pokhara) as photographed from the north,
// with the drone survey's roof and ground.
//
// Four storeys of golden-yellow paint: square pilasters between nine bays on the long sides, and in every bay a wide
// white window of small square panes under a row of darker transom lights (most of the top floor's have been renewed
// with large panes; the middle three bays on the north kept the old grid), over a panel of light-grey coursed stone.
// At each floor a canopy of grey slates, edged white, runs right round the building, and a low hipped roof of
// teal-grey sheet overhangs it all on blue fascia boards, a white downpipe at each corner. The block is cut into the
// slope: on the north its ground floor stands in a paved yard about 2.5 m below the footpath, and the way in is on
// the first floor: from the footpath a walkway crosses the yard and a stair of red-brown stone climbs, between
// yellow cheek walls with steel handrails, to a door with "B-BLOCK" over it. Either side of the stair the
// ground-floor canopy deepens into a porch roof on yellow posts. The south side has a notch three bays wide in its
// middle; the roof follows it (survey).
//
// world.ts builds the walls, windows and inside as for any walk-in block (customExteriors.ts); this paints the walls
// (bay textures of its own, the top floor's apart) and builds the rest.

import * as THREE from 'three';
import { GeoBuilder } from '../render/geoBuilder.ts';
import { surfaceMaterial } from '../render/textureLibrary.ts';
import { pointInPoly, type Pt } from './geo.ts';
import type { CustomExterior, ExteriorCtx } from './customExteriors.ts';
import type { ShellBuilders, WallOpening } from './interior.ts';

const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0);

/** Paint and materials as photographed (sRGB; the video's teal grade taken out). */
const PAINT = {
  yellow: '#efb52c',
  /** The lintel band at the top of each storey, in the canopy's shadow (the bay texture's gradient). */
  yellowShade: '#9b7224',
  frame: '#f0efe9',
  stone: '#ffffff',
  plinth: '#d9d6cf',
  canopyEdge: '#e4e2da',
  canopyUnder: '#8c7a58',
  slate: '#d3dae4',
  soffit: '#86683f',
  fascia: '#24568f',
  flashing: '#dfe2e2',
  ridge: '#b9c6c4',
  tread: '#97675b',
  nosing: '#bba69a',
  walk: '#a19e97',
  pipe: '#ecebe5',
  steel: '#c9ced2',
  tank: '#1d1e20',
  stand: '#a3a099',
};
const C = Object.fromEntries(Object.entries(PAINT).map(([k, v]) => [k, new THREE.Color(v)])) as Record<keyof typeof PAINT, THREE.Color>;

/** Storeys whose windows were renewed with large panes (the top one), but not on the north side's middle bays. */
const TOP_STOREY = 3;
/** The stair's door, where the map's entrance porch stood (world x, z on the north wall). */
const STAIR_AT: Pt = [61.15, 30.6];
/** The porch roofs' ends either side of the stair, and how deep they are (the map's porch outline). */
const PORCH_X: [number, number] = [57.0, 66.3];
const PORCH_D = 3.8;
/** The rooftop water tank the survey saw (on the south slope). */
const TANK_AT: Pt = [58.9, 44.8];

// Canopies: 1 m deep, falling 18°, 12 cm thick, their slates meeting the wall 10 cm above each floor.
const CAN_D = 1.0;
const CAN_K = 0.325;
const CAN_TH = 0.16;
// Pilasters 40 cm wide, 7 cm proud; stone panels 3.5 cm proud, 30 cm to 98 cm above each floor.
const PIL_W = 0.2;
const PIL_T = 0.07;
// The main roof: 1.2 m eaves, the hips steeper than the long slopes (survey: 1.9 m from eaves to ridge).
const OVER = 1.2;
const KX = 0.3;
const KZ = 0.19;

// ==================================================================== textures

/** Pixels of the bay texture (one bay by one storey). */
const S = 512;

/**
 * One bay and storey of wall (u across the bay, v up the storey from its floor): yellow paint, the window, the stone
 * panel's place under it (built over as geometry) and the lintel band darkening up into the canopy's shade. The
 * window is wider than the shared opening (interior.ts WIN_U0..WIN_V1: x 104-408, y 108-344 here): its four middle
 * columns of panes are the opening (open with `see`), the outer two painted glass, a white bar on each edge of the
 * opening. `top`: the renewed windows, tall panes under the transom lights instead of the grid.
 */
function bayTexture(see: boolean, top: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const g = c.getContext('2d')!;
  g.fillStyle = PAINT.yellow;
  g.fillRect(0, 0, S, S);
  // The lintel band, into the shade under the canopy above.
  const sh = g.createLinearGradient(0, 99, 0, 0);
  sh.addColorStop(0, PAINT.yellow);
  sh.addColorStop(1, PAINT.yellowShade);
  g.fillStyle = sh;
  g.fillRect(0, 0, S, 99);
  // The stone panel's place (the panels themselves are geometry, 3.5 cm proud).
  g.fillStyle = '#b2b0a9';
  g.fillRect(36, 369, S - 72, 99);
  // The frame.
  g.fillStyle = PAINT.frame;
  g.fillRect(31, 99, 450, 255);
  // Panes: columns (x) and rows (y), the opening's own left open on `see`.
  const cols: [number, number][] = [[43, 98], [110, 174], [186, 250], [262, 326], [338, 402], [414, 469]];
  const rows: [number, number, boolean][] = top
    ? [[111, 150, true], [164, 338, false]]
    : [[111, 150, true], [164, 214, false], [226, 276, false], [288, 338, false]];
  cols.forEach(([x0, x1], ci) => {
    for (const [y0, y1, transom] of rows) {
      // (The transom lights are painted dark on every window, as photographed: only the grid below is open.)
      const open = see && !transom && x0 >= 104 && x1 <= 408 && y0 >= 108 && y1 <= 344;
      if (open) {
        g.clearRect(x0, y0, x1 - x0, y1 - y0);
        continue;
      }
      if (transom) {
        g.fillStyle = '#2f373d';
      } else {
        // Pale like the open panes beside them (a lit room through the glass); each column a little different.
        const gr = g.createLinearGradient(0, y0, 0, y1);
        const lift = ci % 2 ? 0 : 10;
        gr.addColorStop(0, `rgb(${196 + lift}, ${201 + lift}, ${200 + lift})`);
        gr.addColorStop(0.55, `rgb(${158 + lift}, ${163 + lift}, ${162 + lift})`);
        gr.addColorStop(1, `rgb(${118 + lift}, ${123 + lift}, ${122 + lift})`);
        g.fillStyle = gr;
      }
      g.fillRect(x0, y0, x1 - x0, y1 - y0);
    }
  });
  // A thin shadow line under the transom rail and the frame's head (depth).
  g.fillStyle = 'rgba(0,0,0,0.18)';
  for (const [x0, x1] of cols) {
    g.fillRect(x0, 111, x1 - x0, 3);
    g.fillRect(x0, 164, x1 - x0, 3);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A small seeded random number generator (the stone's courses come out the same every visit). */
function rand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * The light-grey coursed stone of the panels under the windows and the plinth: 4 m by 2 m (UVs in
 * metres, so it repeats every 4 by 2), courses 17 to 26 cm high of blocks 28 to 68 cm long, most mid to light grey,
 * some nearly white and a few darker, in thin pale mortar.
 */
function stoneTexture(): THREE.CanvasTexture {
  const W = 1024;
  const H = 512;
  const PX = 256;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const r = rand(4021);
  g.fillStyle = '#9d9b94';
  g.fillRect(0, 0, W, H);
  let y = 0;
  while (y < H) {
    let h = Math.round((0.17 + r() * 0.09) * PX);
    if (H - y - h < 0.15 * PX) h = H - y;
    let x = r() * W;
    const end = x + W;
    while (x < end - 0.2 * PX) {
      const len = Math.min(end - x, Math.round((0.28 + r() * 0.4) * PX));
      const pick = r();
      const L = pick < 0.1 ? 204 + r() * 12 : pick < 0.18 ? 142 + r() * 14 : 166 + r() * 32;
      const warm = (r() - 0.5) * 10;
      const col = (dl: number) => `rgb(${Math.round(L + 3 + warm + dl)}, ${Math.round(L + 1 + dl)}, ${Math.round(L - 2 - warm * 0.5 + dl)})`;
      for (const ox of [0, -W]) {
        const bx = x + ox;
        if (bx > W || bx + len < 0) continue;
        g.fillStyle = col(0);
        g.fillRect(bx + 2, y + 2, len - 4, h - 4);
        // Light on the top arris, shade along the bottom, and a little grain.
        g.fillStyle = col(14);
        g.fillRect(bx + 2, y + 2, len - 4, 2);
        g.fillStyle = col(-22);
        g.fillRect(bx + 2, y + h - 4, len - 4, 2);
        for (let k = 0; k < (len * h) / 260; k += 1) {
          g.fillStyle = col((r() - 0.5) * 14);
          g.fillRect(bx + 3 + r() * (len - 8), y + 3 + r() * (h - 8), 2 + r() * 5, 1 + r() * 3);
        }
      }
      x += len;
    }
    y += h;
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(PX / W, PX / H);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Plain white (painted parts take their colour from the vertices, their grain from worldTex). */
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

/** "B-BLOCK" as painted on the canopy's edge over the first-floor door: dark blue capitals. */
function signTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.fillStyle = PAINT.canopyEdge;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = '#1f2f5c';
  g.font = '700 46px "Segoe UI", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('B-BLOCK', c.width / 2, c.height / 2 + 2);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ==================================================================== geometry helpers

type Key = 'paint' | 'stone' | 'tread' | 'slate' | 'roof' | 'trim';

class Parts {
  readonly g: Record<Key, GeoBuilder> = {
    paint: new GeoBuilder(), stone: new GeoBuilder(), tread: new GeoBuilder(), slate: new GeoBuilder(), roof: new GeoBuilder(), trim: new GeoBuilder(),
  };

  /** A flat convex polygon wound to face `n`, with UVs. */
  face(k: Key, ps: THREE.Vector3[], n: THREE.Vector3, uv: [number, number][], col: THREE.Color): void {
    const G = this.g[k];
    const f = new V3().subVectors(ps[1], ps[0]).cross(new V3().subVectors(ps[2], ps[0]));
    const rev = f.dot(n) < 0;
    const ids = ps.map((p, i) => G.vert(p, n, uv[i][0], uv[i][1], 1, 0, col));
    if (rev) ids.reverse();
    for (let j = 1; j + 1 < ids.length; j += 1) G.tri(ids[0], ids[j], ids[j + 1]);
  }

  /** Any three.js geometry, placed by `matrix`, in one colour (UVs by world position). */
  geo(k: Key, col: THREE.Color, geometry: THREE.BufferGeometry, matrix: THREE.Matrix4): void {
    const geom = geometry.index ? geometry.toNonIndexed() : geometry;
    const pos = geom.getAttribute('position');
    const nor = geom.getAttribute('normal');
    const nm = new THREE.Matrix3().getNormalMatrix(matrix);
    const flip = matrix.determinant() < 0;
    const G = this.g[k];
    for (let i = 0; i + 2 < pos.count; i += 3) {
      const ids = [0, 1, 2].map((j) => {
        const p = new V3().fromBufferAttribute(pos, i + j).applyMatrix4(matrix);
        const n = new V3().fromBufferAttribute(nor, i + j).applyMatrix3(nm).normalize();
        return G.vert(p, n, p.x + p.z, p.y, 1, 0, col);
      });
      if (flip) G.tri(ids[0], ids[2], ids[1]);
      else G.tri(ids[0], ids[1], ids[2]);
    }
    if (geom !== geometry) geom.dispose();
    geometry.dispose();
  }

  /** A round bar from p to q. */
  tube(k: Key, col: THREE.Color, p: THREE.Vector3, q: THREE.Vector3, r: number, seg = 8): void {
    const d = new V3().subVectors(q, p);
    const len = d.length();
    if (len < 1e-3) return;
    const m = new THREE.Matrix4().compose(p.clone().add(q).multiplyScalar(0.5), new THREE.Quaternion().setFromUnitVectors(UP, d.normalize()), new V3(1, 1, 1));
    this.geo(k, col, new THREE.CylinderGeometry(r, r, len, seg, 1, false), m);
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
    if (pointInPoly((a[0] + b[0]) / 2 + this.n.x * 0.1, (a[1] + b[1]) / 2 + this.n.z * 0.1, poly)) this.n.negate();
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

  /** A box s0..s1 along, t0..t1 out, y0..y1 up; UVs in metres (fronts: along and up, `uOff` added along). */
  box(P: Parts, k: Key, col: THREE.Color, s0: number, s1: number, t0: number, t1: number, y0: number, y1: number, uOff = 0): void {
    if (s1 - s0 < 1e-3 || t1 - t0 < 1e-3 || y1 - y0 < 1e-3) return;
    const A = (s: number, t: number, y: number) => this.at(s, t, y);
    const un = this.u.clone().negate();
    const nn = this.n.clone().negate();
    const dn = UP.clone().negate();
    P.face(k, [A(s0, t1, y0), A(s1, t1, y0), A(s1, t1, y1), A(s0, t1, y1)], this.n, [[s0 + uOff, y0], [s1 + uOff, y0], [s1 + uOff, y1], [s0 + uOff, y1]], col);
    P.face(k, [A(s0, t0, y0), A(s1, t0, y0), A(s1, t0, y1), A(s0, t0, y1)], nn, [[s0 + uOff, y0], [s1 + uOff, y0], [s1 + uOff, y1], [s0 + uOff, y1]], col);
    P.face(k, [A(s0, t0, y0), A(s0, t1, y0), A(s0, t1, y1), A(s0, t0, y1)], un, [[t0, y0], [t1, y0], [t1, y1], [t0, y1]], col);
    P.face(k, [A(s1, t0, y0), A(s1, t1, y0), A(s1, t1, y1), A(s1, t0, y1)], this.u, [[t0, y0], [t1, y0], [t1, y1], [t0, y1]], col);
    P.face(k, [A(s0, t0, y1), A(s1, t0, y1), A(s1, t1, y1), A(s0, t1, y1)], UP, [[s0 + uOff, t0], [s1 + uOff, t0], [s1 + uOff, t1], [s0 + uOff, t1]], col);
    P.face(k, [A(s0, t0, y0), A(s1, t0, y0), A(s1, t1, y0), A(s0, t1, y0)], dn, [[s0 + uOff, t0], [s1 + uOff, t0], [s1 + uOff, t1], [s0 + uOff, t1]], col);
  }

  /** A collider over the same box. */
  solid(ctx: ExteriorCtx, s0: number, s1: number, t0: number, t1: number, y0: number, y1: number, tag = 'rock'): void {
    if (s1 - s0 < 0.02 || t1 - t0 < 0.02 || y1 - y0 < 0.02) return;
    const c = this.at((s0 + s1) / 2, (t0 + t1) / 2, (y0 + y1) / 2);
    ctx.physics.tag(ctx.physics.addBox({ x: c.x, y: c.y, z: c.z, hx: (s1 - s0) / 2, hy: (y1 - y0) / 2, hz: (t1 - t0) / 2, rotY: this.ry }), tag);
  }
}

/** Whether the corner at poly[i] is convex (the inside angle under 180°). */
function convexAt(poly: Pt[], i: number): boolean {
  const n = poly.length;
  const p = poly[((i % n) + n) % n];
  const a = poly[(((i - 1) % n) + n) % n];
  const b = poly[(i + 1) % n];
  const la = Math.hypot(p[0] - a[0], p[1] - a[1]) || 1;
  const lb = Math.hypot(b[0] - p[0], b[1] - p[1]) || 1;
  const dA: Pt = [(p[0] - a[0]) / la, (p[1] - a[1]) / la];
  const dB: Pt = [(b[0] - p[0]) / lb, (b[1] - p[1]) / lb];
  return pointInPoly(p[0] + (dB[0] - dA[0]) * 0.05, p[1] + (dB[1] - dA[1]) * 0.05, poly);
}

/** The corner at poly[i] pushed out by d along its mitre (the outward normals of the edges either side). */
function mitre(edges: Edge[], i: number, d: number): Pt {
  const n = edges.length;
  const e0 = edges[(i - 1 + n) % n];
  const e1 = edges[i];
  const k = 1 + e0.n.x * e1.n.x + e0.n.z * e1.n.z;
  const m = k > 0.2 ? d / k : d;
  return [e1.a[0] + (e0.n.x + e1.n.x) * m, e1.a[1] + (e0.n.z + e1.n.z) * m];
}

/** The part of a polygon where a·x + b·z + c <= 0 (Sutherland-Hodgman against one half-plane). */
function clipHalf(poly: Pt[], [a, b, c]: [number, number, number]): Pt[] {
  const out: Pt[] = [];
  for (let i = 0; i < poly.length; i += 1) {
    const P = poly[i];
    const Q = poly[(i + 1) % poly.length];
    const fp = a * P[0] + b * P[1] + c;
    const fq = a * Q[0] + b * Q[1] + c;
    if (fp <= 0) out.push(P);
    if ((fp <= 0) !== (fq <= 0)) {
      const k = fp / (fp - fq);
      out.push([P[0] + (Q[0] - P[0]) * k, P[1] + (Q[1] - P[1]) * k]);
    }
  }
  const clean: Pt[] = [];
  for (const p of out) if (!clean.length || Math.hypot(clean[clean.length - 1][0] - p[0], clean[clean.length - 1][1] - p[1]) > 1e-4) clean.push(p);
  if (clean.length > 1 && Math.hypot(clean[0][0] - clean[clean.length - 1][0], clean[0][1] - clean[clean.length - 1][1]) < 1e-4) clean.pop();
  return clean;
}

/** Triangles of a simple polygon (with holes), as index triples into [contour, ...holes]. */
function triangles(contour: Pt[], holes: Pt[][] = []): { all: Pt[]; tris: number[][] } {
  const c2 = contour.map((p) => new THREE.Vector2(p[0], p[1]));
  const h2 = holes.map((h) => h.map((p) => new THREE.Vector2(p[0], p[1])));
  const tris = THREE.ShapeUtils.triangulateShape(c2, h2);
  return { all: [...contour, ...holes.flat()], tris };
}

// ==================================================================== the shell's walls

/**
 * Takes the shell's window walls (quads from a storey's floor up, u in bays, v in storeys) and sends each part to the
 * builder for its storey and bay: the top storey's renewed windows have a texture of their own, except in the north
 * side's middle three bays.
 */
class WallRouter extends GeoBuilder {
  private readonly pick: (u: number, v: number, n: THREE.Vector3) => GeoBuilder;
  private readonly cutsU: number[];
  private readonly cutsV: number[];

  constructor(pick: (u: number, v: number, n: THREE.Vector3) => GeoBuilder, cutsU: number[], cutsV: number[]) {
    super();
    this.pick = pick;
    this.cutsU = cutsU;
    this.cutsV = cutsV;
  }

  override quad(a: number, b: number, c: number, d: number): void {
    const P = (i: number) => new V3(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]);
    const Cl = (i: number) => new THREE.Color(this.col[i * 3], this.col[i * 3 + 1], this.col[i * 3 + 2]);
    const uv = (i: number): [number, number] => [this.uv[i * 2], this.uv[i * 2 + 1]];
    const [ua, va] = uv(a);
    const [ub, vb] = uv(b);
    const [uc, vc] = uv(c);
    const [ud, vd] = uv(d);
    // Not the shell's wall layout (a at u0 v0, b at u0 v1, c at u1 v1, d at u1 v0): as it is.
    if (Math.abs(ua - ub) > 1e-6 || Math.abs(uc - ud) > 1e-6 || Math.abs(va - vd) > 1e-6 || Math.abs(vb - vc) > 1e-6 || Math.abs(ud - ua) < 1e-9 || Math.abs(vb - va) < 1e-9) {
      this.pick((ua + uc) / 2, (va + vc) / 2, new V3(this.nor[a * 3], this.nor[a * 3 + 1], this.nor[a * 3 + 2])).append(this.single(a, b, c, d));
      return;
    }
    const n = new V3(this.nor[a * 3], this.nor[a * 3 + 1], this.nor[a * 3 + 2]);
    const wind = this.wind[a];
    const [pa, pb, pc, pd] = [P(a), P(b), P(c), P(d)];
    const [ca, cb, cc, cd] = [Cl(a), Cl(b), Cl(c), Cl(d)];
    const us = [ua, ...this.cutsU.filter((x) => x > Math.min(ua, ud) + 1e-6 && x < Math.max(ua, ud) - 1e-6), ud].sort((x, y) => (ud > ua ? x - y : y - x));
    const vs = [va, ...this.cutsV.filter((x) => x > va + 1e-6 && x < vb - 1e-6), vb].sort((x, y) => x - y);
    /** Position and colour at (u, v), bilinear over the quad. */
    const at = (u: number, v: number): [THREE.Vector3, THREE.Color] => {
      const fu = (u - ua) / (ud - ua);
      const fv = (v - va) / (vb - va);
      const lo = pa.clone().lerp(pd, fu);
      const hi = pb.clone().lerp(pc, fu);
      const cl = ca.clone().lerp(cd, fu);
      const ch = cb.clone().lerp(cc, fu);
      return [lo.lerp(hi, fv), cl.lerp(ch, fv)];
    };
    for (let i = 0; i + 1 < us.length; i += 1) {
      for (let j = 0; j + 1 < vs.length; j += 1) {
        const G = this.pick((us[i] + us[i + 1]) / 2, (vs[j] + vs[j + 1]) / 2, n);
        const ids = ([[us[i], vs[j]], [us[i], vs[j + 1]], [us[i + 1], vs[j + 1]], [us[i + 1], vs[j]]] as [number, number][]).map(([u, v]) => {
          const [p, col] = at(u, v);
          return G.vert(p, n, u, v, 1, wind, col);
        });
        G.quad(ids[0], ids[1], ids[2], ids[3]);
      }
    }
  }

  /** One quad of this builder's vertices as a builder of its own. */
  private single(a: number, b: number, c: number, d: number): GeoBuilder {
    const G = new GeoBuilder();
    const ids = [a, b, c, d].map((i) => G.vert(
      new V3(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]), new V3(this.nor[i * 3], this.nor[i * 3 + 1], this.nor[i * 3 + 2]),
      this.uv[i * 2], this.uv[i * 2 + 1], 1, this.wind[i], new THREE.Color(this.col[i * 3], this.col[i * 3 + 1], this.col[i * 3 + 2]),
    ));
    G.quad(ids[0], ids[1], ids[2], ids[3]);
    return G;
  }
}

/** Builders the shell's walls go to (walls(), then build()). */
let SHELL: { see: WallRouter; seeLo: GeoBuilder; seeTop: GeoBuilder; facade: GeoBuilder; plinth: GeoBuilder } | null = null;

// ==================================================================== materials

type MatKey = Key | 'seeLo' | 'seeTop' | 'facade' | 'sign';
const MATS = new WeakMap<THREE.Group, Record<MatKey, THREE.Material>>();

/** The block's materials, made once per campus. */
function materials(ctx: ExteriorCtx): Record<MatKey, THREE.Material> {
  const hit = MATS.get(ctx.group);
  if (hit) return hit;
  const white = whiteTexture();
  const slate = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85, color: '#8b929a' });
  const roof = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6, metalness: 0.3, side: THREE.DoubleSide });
  const mats: Record<MatKey, THREE.Material> = {
    seeLo: ctx.wallMaterial(true, { map: bayTexture(true, false) }),
    seeTop: ctx.wallMaterial(true, { map: bayTexture(true, true) }),
    facade: ctx.wallMaterial(false, { map: bayTexture(false, false) }),
    paint: ctx.wallMaterial(false, { map: white, weather: null }),
    // The coursed stone's blocks are painted (stoneTexture); the concrete layer adds only its relief.
    stone: ctx.wallMaterial(false, { map: stoneTexture(), surface: 'painted_concrete', mode: 'detail', weather: null, antiTile: 0, albedo: 0, relief: 0.45 }),
    tread: ctx.wallMaterial(false, { map: white, surface: 'granite_tile', mode: 'detail', weather: null, antiTile: 0 }),
    slate,
    roof,
    // Door frames, the tank, steel rails and downpipe brackets: plain, coloured by the vertices.
    trim: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.35 }),
    sign: new THREE.MeshStandardMaterial({ map: signTexture(), roughness: 0.8 }),
  };
  // The slates (UVs in metres: along each canopy and down its slope) and the roof's sheet, once loaded.
  void surfaceMaterial('grey_roof_tiles_02', { vertexColors: true }).then((m) => {
    slate.copy(m);
    slate.needsUpdate = true;
  });
  void surfaceMaterial('corrugated_iron', { vertexColors: true, side: THREE.DoubleSide }).then((m) => {
    roof.copy(m);
    roof.needsUpdate = true;
  });
  MATS.set(ctx.group, mats);
  return mats;
}

/** A builder as a mesh in the campus group (shadows as the shared walls). */
function emit(ctx: ExteriorCtx, g: GeoBuilder | undefined, mat: THREE.Material, name: string, shadow = true): void {
  if (!g?.idx.length) return;
  const m = new THREE.Mesh(g.build(), mat);
  m.name = `civil-${name}`;
  m.castShadow = shadow;
  m.receiveShadow = true;
  ctx.group.add(m);
}

// ==================================================================== the exterior

interface Opening { s0: number; s1: number; y0: number; y1: number }

/** The openings on an edge (doors), as runs along it. */
function onEdge(e: Edge, list: WallOpening[]): Opening[] {
  const out: Opening[] = [];
  for (const w of list) {
    if (Math.abs(e.t(w.a)) > 0.06 || Math.abs(e.t(w.b)) > 0.06) continue;
    const sa = e.s(w.a);
    const sb = e.s(w.b);
    const s0 = Math.min(sa, sb);
    const s1 = Math.max(sa, sb);
    if (s1 < -0.05 || s0 > e.len + 0.05) continue;
    out.push({ s0, s1, y0: w.y0, y1: w.y1 });
  }
  return out;
}

function build(ctx: ExteriorCtx): void {
  const mats = materials(ctx);
  const shell = SHELL;
  SHELL = null;
  const P = new Parts();
  const { pts, ground, floor: F0, top } = ctx;
  const H = ctx.built?.openings.storeyH ?? ctx.storeyH;
  const levels = Math.max(1, Math.round((top - F0) / H));
  const edges = pts.map((p, i) => new Edge(p, pts[(i + 1) % pts.length], pts));
  const doors = ctx.built?.openings.doors ?? [];
  const hash = (a: number, b: number) => {
    const v = Math.sin(a * 12.9898 + b * 78.233) * 43758.5453;
    return v - Math.floor(v);
  };

  // The plinth under the ground floor (the shell's, 6 cm proud): the stone, its UVs in metres.
  if (shell) {
    const g = shell.plinth;
    for (let i = 0; i < g.col.length; i += 3) {
      g.col[i] = C.plinth.r;
      g.col[i + 1] = C.plinth.g;
      g.col[i + 2] = C.plinth.b;
    }
    for (let i = 0; i < g.uv.length; i += 1) g.uv[i] *= 3;
    P.g.stone.append(g);
  }

  // ------------------------------------------------------------------ pilasters, stone panels, sills, door surrounds
  edges.forEach((e, i) => {
    if (e.len < 0.5) return;
    const nb = Math.max(1, Math.round(e.len / ctx.bay));
    const bw = e.len / nb;
    const ds = onEdge(e, doors);
    const cvB = convexAt(pts, i + 1);
    // Pilasters on the bay lines, the corners' wrapping round the convex ones; broken over a doorway.
    for (let k = 0; k <= nb; k += 1) {
      const s = k * bw;
      const s0 = k === 0 ? 0 : s - PIL_W;
      const s1 = k === nb ? e.len + (cvB ? PIL_T : 0) : s + PIL_W;
      let runs: [number, number][] = [[F0 - 0.02, top]];
      for (const d of ds) {
        if (d.s1 < s0 || d.s0 > s1) continue;
        runs = runs.flatMap(([y0, y1]) => [[y0, Math.min(y1, d.y0)], [Math.max(y0, d.y1 + 0.1), y1]] as [number, number][]).filter(([y0, y1]) => y1 - y0 > 0.05);
      }
      for (const [y0, y1] of runs) e.box(P, 'paint', C.yellow, s0, s1, 0, PIL_T, y0, y1);
    }
    for (let f = 0; f < levels; f += 1) {
      const yF = F0 + f * H;
      for (let k = 0; k < nb; k += 1) {
        const b0 = k * bw + PIL_W;
        const b1 = (k + 1) * bw - PIL_W;
        if (b1 - b0 < 0.3) continue;
        const d = ds.find((o) => o.s1 > b0 && o.s0 < b1 && o.y0 > yF - 0.2 && o.y0 < yF + H - 0.5);
        if (d) {
          // A doorway: stone either side of it to its head, and a white architrave round it.
          const head = d.y1 + 0.1;
          if (d.s0 - 0.09 - b0 > 0.06) e.box(P, 'stone', C.stone, b0, d.s0 - 0.09, 0, 0.035, yF, head, hash(i, k + f * 7) * 4);
          if (b1 - d.s1 - 0.09 > 0.06) e.box(P, 'stone', C.stone, d.s1 + 0.09, b1, 0, 0.035, yF, head, hash(k, i + f * 5) * 4);
          e.box(P, 'paint', C.frame, d.s0 - 0.09, d.s0, 0, 0.05, yF, d.y1 + 0.09);
          e.box(P, 'paint', C.frame, d.s1, d.s1 + 0.09, 0, 0.05, yF, d.y1 + 0.09);
          e.box(P, 'paint', C.frame, d.s0 - 0.09, d.s1 + 0.09, 0, 0.05, d.y1, d.y1 + 0.09);
          continue;
        }
        e.box(P, 'stone', C.stone, b0, b1, 0, 0.035, yF + 0.3, yF + 0.98, hash(i * 3 + f, k) * 4);
        e.box(P, 'paint', C.yellow, b0, b1, 0, 0.06, yF + 0.98, yF + 1.06);
      }
    }
  });

  // ------------------------------------------------------------------ the stair's place (north side)
  const north = edges.reduce((b, e) => (e.n.z < b.n.z - 1e-6 || (Math.abs(e.n.z - b.n.z) < 1e-6 && e.len > b.len) ? e : b));
  const iN = edges.indexOf(north);
  const N = north;
  const F1 = F0 + H;
  const upper = onEdge(N, doors).find((d) => Math.abs(d.y0 - F1) < 0.3);
  const sc = upper ? (upper.s0 + upper.s1) / 2 : N.s(STAIR_AT);
  /** Half the stair's width over its cheek walls, and of its flights between them. */
  const HW = 1.65;
  const HI = 1.4;
  const porchLo = Math.min(N.s([PORCH_X[0], N.a[1]]), N.s([PORCH_X[1], N.a[1]]));
  const porchHi = Math.max(N.s([PORCH_X[0], N.a[1]]), N.s([PORCH_X[1], N.a[1]]));

  // ------------------------------------------------------------------ canopies
  /**
   * A run of canopy along edge i from s0 to s1, d deep, its slates meeting the wall at yW: slate top, white edge,
   * underside, and end caps where it stops short (from `cap` metres out; d for none). An end on the edge's corner
   * takes the corner's mitre.
   */
  const canopy = (i: number, s0: number, s1: number, d: number, yW: number, cap0: number, cap1: number, m0: boolean, m1: boolean) => {
    const e = edges[i];
    const yE = yW - d * CAN_K;
    const in0 = e.xz(s0, 0);
    const in1 = e.xz(s1, 0);
    const out0 = m0 ? mitre(edges, i, d) : e.xz(s0, d);
    const out1 = m1 ? mitre(edges, (i + 1) % edges.length, d) : e.xz(s1, d);
    const V = (p: Pt, y: number) => new V3(p[0], y, p[1]);
    const top = [V(in0, yW), V(in1, yW), V(out1, yE), V(out0, yE)];
    const slope = Math.sqrt(1 + CAN_K * CAN_K);
    const uvT = [in0, in1, out1, out0].map((p) => [e.s(p), e.t(p) * slope] as [number, number]);
    const nTop = new V3(e.n.x * CAN_K, 1, e.n.z * CAN_K).normalize();
    P.face('slate', top, nTop, uvT, C.slate);
    const low = top.map((p) => p.clone().setY(p.y - CAN_TH));
    P.face('paint', low, nTop.clone().negate(), uvT, C.canopyUnder);
    // The white edge, a little proud of the slates.
    P.face('paint', [V(out0, yE - CAN_TH), V(out1, yE - CAN_TH), V(out1, yE + 0.04), V(out0, yE + 0.04)], e.n, [[0, 0], [1, 0], [1, 1], [0, 1]], C.canopyEdge);
    // End caps.
    for (const [s, cap, dir] of [[s0, cap0, -1], [s1, cap1, 1]] as [number, number, number][]) {
      if (cap >= d - 1e-3) continue;
      const n = e.u.clone().multiplyScalar(dir);
      const q0 = e.xz(s, cap);
      const q1 = e.xz(s, d);
      const y0 = yW - cap * CAN_K;
      P.face('paint', [V(q0, y0 - CAN_TH), V(q1, yE - CAN_TH), V(q1, yE + 0.04), V(q0, y0)], n, [[0, 0], [1, 0], [1, 1], [0, 1]], C.canopyEdge);
    }
    return yE;
  };
  for (let f = 1; f < levels; f += 1) {
    const yW = F0 + f * H + 0.1;
    edges.forEach((e, i) => {
      if (e.len < 0.05) return;
      if (f === 1 && i === iN) {
        // The ground floor's canopy on the north: deepened into the porch roofs either side of the stair.
        canopy(i, 0, porchLo, CAN_D, yW, CAN_D, CAN_D, true, false);
        canopy(i, porchLo, sc - HW, PORCH_D, yW, CAN_D, 0, false, false);
        canopy(i, sc + HW, porchHi, PORCH_D, yW, 0, CAN_D, false, false);
        canopy(i, porchHi, e.len, CAN_D, yW, CAN_D, CAN_D, false, true);
        return;
      }
      canopy(i, 0, e.len, CAN_D, yW, CAN_D, CAN_D, true, true);
    });
  }

  // ------------------------------------------------------------------ the yard, the walkway and the stair
  const yard = Math.min(...[-2.4, 2.4].map((ds) => ground.heightAt(...N.xz(sc + ds * HW, 1.5))));
  // Where the yard ends at the bank up to the footpath: the walkway runs out onto it, flush with the ground there.
  let tBank = -1;
  for (let t = 4; t < 30; t += 0.25) {
    const g = Math.min(...[-1, 0, 1].map((k) => ground.heightAt(...N.xz(sc + k * 1.2, t))));
    if (g > yard + 1.2) {
      tBank = t;
      break;
    }
  }
  const tEnd = tBank > 0 ? tBank + 0.6 : 0;
  const walk = tBank > 0 ? Math.max(yard, Math.min(F1 - 0.9, ground.heightAt(...N.xz(sc, tEnd)))) : yard;
  const n = Math.max(4, Math.ceil((F1 - walk) / 0.17));
  const rise = (F1 - walk) / n;
  const TREAD = 0.3;
  const nA = Math.min(3, n - 1);
  /** Where each riser stands (t), 1-based: the door's landing, three steps, a landing, the rest. */
  const tR: number[] = [0];
  for (let k = 1; k <= n; k += 1) tR.push(k <= nA ? 1.3 + (k - 1) * TREAD : 1.3 + (nA - 1) * TREAD + 1.2 + (k - nA - 1) * TREAD);
  const tFoot = tR[n];
  const bottom = yard - 0.3;
  const stepTop = (k: number) => F1 - k * rise;
  // The landing at the door and the treads (each a block down to the yard; red-brown stone, a paler nosing).
  for (let k = 0; k < n; k += 1) {
    const t0 = tR[k];
    const t1 = tR[k + 1] + 0.004;
    const y = stepTop(k);
    N.box(P, 'tread', C.tread, sc - HI, sc + HI, t0, t1, bottom, y);
    if (k > 0) N.box(P, 'trim', C.nosing, sc - HI, sc + HI, t0 - 0.004, t0 + 0.05, y - 0.006, y + 0.006);
    N.solid(ctx, sc - HI, sc + HI, t0, tR[k + 1], bottom, y);
  }
  if (tEnd > tFoot) {
    N.box(P, 'tread', C.walk, sc - HI, sc + HI, tFoot, tEnd, bottom, walk);
    N.box(P, 'trim', C.nosing, sc - HI, sc + HI, tFoot - 0.004, tFoot + 0.05, walk - 0.006, walk + 0.006);
    N.solid(ctx, sc - HI, sc + HI, tFoot, tEnd, bottom, walk);
  }
  const tLast = Math.max(tEnd, tFoot + 0.3);
  /** The cheek walls' top over t: 95 cm over the landings and the walkway, along the nosings on the flights. */
  const nosing = (t: number) => {
    if (t <= tR[1]) return F1;
    for (let k = 1; k <= n; k += 1) {
      const next = k < n ? tR[k + 1] : Infinity;
      if (t > next) continue;
      // On a flight: the line through its nosings; on the landing after riser nA, flat.
      if (k === nA && n > nA) return Math.max(stepTop(nA), F1 - (k - 1) * rise - ((t - tR[k]) / TREAD) * rise);
      if (k === n) return Math.max(walk, F1 - (k - 1) * rise - ((t - tR[k]) / TREAD) * rise);
      return F1 - (k - 1) * rise - ((t - tR[k]) / TREAD) * rise;
    }
    return walk;
  };
  const prof: number[] = [0, tR[1], tR[nA] + TREAD, tR[nA + 1] ?? tFoot, tFoot + TREAD, tLast].filter((t, i, a) => i === 0 || t > a[i - 1] + 1e-3);
  for (const side of [-1, 1]) {
    const sIn = sc + side * HI;
    const sOut = sc + side * HW;
    const [sa, sb] = side < 0 ? [sOut, sIn] : [sIn, sOut];
    // The side wall, yellow from the ground up as photographed: from the yard to 95 cm over the nosings.
    const at = (s: number) => new THREE.Matrix4().makeBasis(N.n, UP, N.u).setPosition(N.at(s, 0, 0));
    const wall = new THREE.Shape();
    wall.moveTo(0, bottom);
    wall.lineTo(tLast, bottom);
    for (let k = prof.length - 1; k >= 0; k -= 1) wall.lineTo(prof[k], nosing(prof[k]) + 0.95);
    wall.closePath();
    P.geo('paint', C.yellow, new THREE.ExtrudeGeometry(wall, { depth: sb - sa, bevelEnabled: false }), at(sa));
    // Solid: a box a step long, up to the wall's top there.
    for (let k = 0; k + 1 < prof.length; k += 1) {
      const t0 = prof[k];
      const t1 = prof[k + 1];
      const steps = Math.max(1, Math.round((t1 - t0) / TREAD));
      for (let j = 0; j < steps; j += 1) {
        const a = t0 + ((t1 - t0) * j) / steps;
        const b = t0 + ((t1 - t0) * (j + 1)) / steps;
        N.solid(ctx, sa, sb, a, b, bottom, Math.max(nosing(a), nosing(b)) + 0.95);
      }
    }
    // The square post at the door, a little taller and wider than the cheek wall.
    const p0 = side < 0 ? sOut - 0.04 : sIn - 0.04 + 0.01;
    const p1 = p0 + 0.33;
    N.box(P, 'paint', C.yellow, Math.min(p0, sc + side * (HW + 0.04)), Math.max(p1, sc + side * (HW + 0.04)) - (side < 0 ? 0.04 : 0), 0, 0.36, F1 - 0.3, F1 + 1.15);
    // A steel handrail on posts along the cheek wall, from the door down the flights onto the walkway.
    const sm = (sa + sb) / 2;
    const railTo = Math.min(tLast - 0.3, tFoot + 1.2);
    const marks = [0.45, ...prof.filter((t) => t > 0.45 && t < railTo), railTo];
    for (let k = 0; k + 1 < marks.length; k += 1) {
      const a = N.at(sm, marks[k], nosing(marks[k]) + 0.95 + 0.32);
      const b = N.at(sm, marks[k + 1], nosing(marks[k + 1]) + 0.95 + 0.32);
      P.tube('trim', C.steel, a, b, 0.024, 6);
    }
    for (let t = 0.45; t <= railTo + 1e-3; t += Math.max(0.6, (railTo - 0.45) / Math.max(1, Math.round((railTo - 0.45) / 1.1)))) {
      const y = nosing(t) + 0.95;
      P.tube('trim', C.steel, N.at(sm, t, y), N.at(sm, t, y + 0.34), 0.018, 6);
    }
  }

  // The porch roofs' posts at their outer corners.
  for (const s of [porchLo + 0.2, porchHi - 0.2]) {
    const t = PORCH_D - 0.25;
    const yTop = F1 + 0.1 - t * CAN_K - CAN_TH;
    const g = ground.heightAt(...N.xz(s, t)) - 0.1;
    N.box(P, 'paint', C.yellow, s - 0.16, s + 0.16, t - 0.16, t + 0.16, g, yTop);
    N.solid(ctx, s - 0.16, s + 0.16, t - 0.16, t + 0.16, g, yTop);
  }

  // "B-BLOCK" on the edge of the canopy over the door.
  {
    const yE = F0 + 2 * H + 0.1 - CAN_D * CAN_K;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 0.15), mats.sign);
    sign.position.copy(N.at(sc, CAN_D + 0.006, yE - CAN_TH / 2 + 0.015));
    sign.rotation.y = Math.atan2(N.n.x, N.n.z);
    sign.name = 'civil-sign';
    sign.receiveShadow = true;
    ctx.group.add(sign);
  }

  // ------------------------------------------------------------------ the roof
  roof(ctx, P, edges);

  // ------------------------------------------------------------------ downpipes at the outer corners
  edges.forEach((e, i) => {
    const prev = edges[(i - 1 + edges.length) % edges.length];
    if (!convexAt(pts, i) || e.len < 5 || prev.len < 5) return;
    const [x, z] = mitre(edges, i, 0.17);
    const g = ground.heightAt(x, z);
    const yTop = top - 0.3;
    P.tube('paint', C.pipe, new V3(x, g + 0.25, z), new V3(x, yTop, z), 0.05, 10);
    // The shoe at its foot, and a bend in under the eaves.
    const [ox, oz] = mitre(edges, i, 0.45);
    P.tube('paint', C.pipe, new V3(x, g + 0.25, z), new V3(ox, g + 0.06, oz), 0.05, 10);
    const [ix, iz] = mitre(edges, i, -0.05);
    P.tube('paint', C.pipe, new V3(x, yTop, z), new V3(ix, yTop + 0.2, iz), 0.05, 10);
    for (let f = 0; f < levels; f += 1) {
      const y = F0 + f * H + 1.8;
      P.tube('trim', C.steel, new V3(x, y, z), new V3(ix, y, iz), 0.012, 4);
    }
  });

  // ------------------------------------------------------------------ meshes
  if (shell) {
    emit(ctx, shell.seeLo, mats.seeLo, 'walls');
    emit(ctx, shell.seeTop, mats.seeTop, 'walls-top');
    emit(ctx, shell.facade, mats.facade, 'walls-solid');
  }
  emit(ctx, P.g.paint, mats.paint, 'paint');
  emit(ctx, P.g.stone, mats.stone, 'stone');
  emit(ctx, P.g.tread, mats.tread, 'stair');
  emit(ctx, P.g.slate, mats.slate, 'slates');
  emit(ctx, P.g.roof, mats.roof, 'roof');
  emit(ctx, P.g.trim, mats.trim, 'trim');
}

/**
 * The hipped roof over the eaves' outline (the walls pushed out 1.2 m, round the south side's notch): four planes,
 * steeper at the ends, their heights min(KX × distance to an end, KZ × distance to a side) above the eaves. Blue
 * fascia boards with a pale flashing over them, a sloping soffit back to the walls, caps on the hips and ridge, and
 * the water tank on its stand.
 */
function roof(ctx: ExteriorCtx, P: Parts, edges: Edge[]): void {
  const { pts, top } = ctx;
  const eave = pts.map((_, i) => mitre(edges, i, OVER));
  const xs = eave.map((p) => p[0]);
  const zs = eave.map((p) => p[1]);
  const [x0, x1, z0, z1] = [Math.min(...xs), Math.max(...xs), Math.min(...zs), Math.max(...zs)];
  const yE = top - 0.1;
  const h = (x: number, z: number) => yE + Math.min(KX * Math.min(x - x0, x1 - x), KZ * Math.min(z - z0, z1 - z));
  // (The sheet is a dark metal: the survey's colour needs lifting, as world.ts does for scanned roofs, but less.)
  const roofCol = new THREE.Color('#6a7d7b').multiplyScalar(3);
  const ridgeCol = roofCol.clone().lerp(C.ridge.clone().multiplyScalar(3), 0.5);
  const kx = Math.sqrt(1 + KX * KX);
  const kz = Math.sqrt(1 + KZ * KZ);
  const regions: { planes: [number, number, number][]; uv: (x: number, z: number) => [number, number] }[] = [
    { planes: [[0, 2, -(z0 + z1)], [-KX, KZ, -KZ * z0 + KX * x0], [KX, KZ, -KZ * z0 - KX * x1]], uv: (x, z) => [x, (z - z0) * kz] },
    { planes: [[0, -2, z0 + z1], [-KX, -KZ, KZ * z1 + KX * x0], [KX, -KZ, KZ * z1 - KX * x1]], uv: (x, z) => [x, (z1 - z) * kz] },
    { planes: [[2, 0, -(x0 + x1)], [KX, -KZ, -KX * x0 + KZ * z0], [KX, KZ, -KX * x0 - KZ * z1]], uv: (x, z) => [z, (x - x0) * kx] },
    { planes: [[-2, 0, x0 + x1], [-KX, -KZ, KX * x1 + KZ * z0], [-KX, KZ, KX * x1 - KZ * z1]], uv: (x, z) => [z, (x1 - x) * kx] },
  ];
  for (const r of regions) {
    let poly = eave.slice();
    for (const pl of r.planes) poly = clipHalf(poly, pl);
    if (poly.length < 3) continue;
    const { all, tris } = triangles(poly);
    for (const t of tris) {
      const ps = t.map((k) => new V3(all[k][0], h(all[k][0], all[k][1]), all[k][1]));
      const nrm = new V3().subVectors(ps[1], ps[0]).cross(new V3().subVectors(ps[2], ps[0])).normalize();
      if (nrm.y < 0) nrm.negate();
      P.face('roof', ps, nrm, t.map((k) => r.uv(all[k][0], all[k][1])), roofCol);
    }
  }
  // Caps on the ridge and hips: square bars turned edge-up.
  const zm = (z0 + z1) / 2;
  const rise = KZ * (zm - z0);
  const rx0 = x0 + rise / KX;
  const rx1 = x1 - rise / KX;
  const yR = yE + rise;
  const cap = (a: THREE.Vector3, b: THREE.Vector3) => {
    const d = new V3().subVectors(b, a);
    const len = d.length();
    const q = new THREE.Quaternion().setFromUnitVectors(UP, d.clone().normalize());
    const turn = new THREE.Quaternion().setFromAxisAngle(UP, Math.PI / 4);
    const m = new THREE.Matrix4().compose(a.clone().add(b).multiplyScalar(0.5).setY((a.y + b.y) / 2 + 0.03), q.multiply(turn), new V3(1, 1, 1));
    P.geo('roof', ridgeCol, new THREE.CylinderGeometry(0.13, 0.13, len, 4, 1, true), m);
  };
  cap(new V3(rx0, yR, zm), new V3(rx1, yR, zm));
  for (const [cx, cz, rx] of [[x0, z0, rx0], [x0, z1, rx0], [x1, z0, rx1], [x1, z1, rx1]]) cap(new V3(cx, yE, cz), new V3(rx, yR, zm));

  // Fascia (blue board, pale flashing on top) round the eaves, following the roof's height.
  for (let i = 0; i < eave.length; i += 1) {
    const a = eave[i];
    const b = eave[(i + 1) % eave.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.02) continue;
    const e = edges[i];
    const ya = h(a[0], a[1]);
    const yb = h(b[0], b[1]);
    const V = (p: Pt, y: number, out = 0) => new V3(p[0] + e.n.x * out, y, p[1] + e.n.z * out);
    P.face('paint', [V(a, ya - 0.3), V(b, yb - 0.3), V(b, yb), V(a, ya)], e.n, [[0, 0], [1, 0], [1, 1], [0, 1]], C.fascia);
    P.face('paint', [V(a, ya - 0.02, 0.015), V(b, yb - 0.02, 0.015), V(b, yb + 0.05, 0.015), V(a, ya + 0.05, 0.015)], e.n, [[0, 0], [1, 0], [1, 1], [0, 1]], C.flashing);
    P.face('paint', [V(a, ya + 0.05, 0.015), V(b, yb + 0.05, 0.015), V(b, yb + 0.05, -0.04), V(a, ya + 0.05, -0.04)], UP, [[0, 0], [1, 0], [1, 1], [0, 1]], C.flashing);
  }
  // The soffit: from the fascia's foot back to the walls, 30 cm under the roof.
  {
    const { all, tris } = triangles(eave, [pts]);
    for (const t of tris) {
      const ps = t.map((k) => new V3(all[k][0], h(all[k][0], all[k][1]) - 0.3, all[k][1]));
      P.face('paint', ps, new V3(0, -1, 0), t.map(() => [0, 0] as [number, number]), C.soffit);
    }
  }

  // The water tank on the south slope, on a level stand.
  {
    const [x, z] = TANK_AT;
    if (pointInPoly(x, z, pts)) {
      const y = h(x, z);
      P.geo('trim', C.stand, new THREE.BoxGeometry(1.4, 0.5, 1.4), new THREE.Matrix4().makeTranslation(x, y + 0.05, z));
      P.geo('trim', C.tank, new THREE.CylinderGeometry(0.55, 0.55, 1.1, 18), new THREE.Matrix4().makeTranslation(x, y + 0.3 + 0.55, z));
      P.geo('trim', C.tank, new THREE.CylinderGeometry(0.2, 0.2, 0.12, 12), new THREE.Matrix4().makeTranslation(x, y + 0.3 + 1.16, z));
    }
  }
}

export const CIVIL_EXTERIOR: CustomExterior = {
  ownRoof: true,
  // The paint is in the bay textures: the walls' vertex colour stays white.
  wall: '#ffffff',
  // Nine bays on the 25.9 m long sides, six on the ends.
  bay: 2.88,
  walls(B: ShellBuilders): ShellBuilders {
    const seeLo = new GeoBuilder();
    const seeTop = new GeoBuilder();
    // The top storey's windows are the renewed ones, but for the north side's middle three bays (of nine).
    const see = new WallRouter((u, v, n) => (v >= TOP_STOREY && !(n.z < -0.9 && u > 3 && u < 6) ? seeTop : seeLo), [3, 6], [TOP_STOREY]);
    SHELL = { see, seeLo, seeTop, facade: new GeoBuilder(), plinth: new GeoBuilder() };
    return { ...B, see, facade: SHELL.facade, plain: SHELL.plinth };
  },
  build,
};
