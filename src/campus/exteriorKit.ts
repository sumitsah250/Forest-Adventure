// Shared pieces for the buildings modelled from photographs (customExteriors.ts): faces and boxes into a
// GeoBuilder, outline helpers, wall faces re-laid on a painted bay atlas, steel railings, and materials that take
// their real surfaces (worldTex) once the texture sets are loaded.

import * as THREE from 'three';
import { GeoBuilder } from '../render/geoBuilder.ts';
import { TILE_M, loadSurface, type SurfaceSlug } from '../render/textureLibrary.ts';
import { surfaceOf, worldTex, type WorldLayer } from '../render/worldTex.ts';
import type { Pt } from './geo.ts';

// ------------------------------------------------------------------ faces and boxes

/** A convex polygon (3 or more points in order), wound to face `n`, fanned into triangles. */
export function face(g: GeoBuilder, ps: THREE.Vector3[], n: THREE.Vector3, col: THREE.Color, uv: (p: THREE.Vector3) => [number, number] = (p) => [p.x, p.y]): void {
  const f = new THREE.Vector3().subVectors(ps[1], ps[0]).cross(new THREE.Vector3().subVectors(ps[2], ps[0]));
  const order = f.dot(n) >= 0 ? ps : [...ps].reverse();
  const ids = order.map((p) => g.vert(p, n, ...uv(p), 1, 0, col));
  for (let k = 1; k + 1 < ids.length; k += 1) g.tri(ids[0], ids[k], ids[k + 1]);
}

/** A box (size sx, sy, sz) placed by a matrix, its six faces into `g` (UVs: metres across each face). */
export function box(g: GeoBuilder, m4: THREE.Matrix4, sx: number, sy: number, sz: number, col: THREE.Color): void {
  const c = (x: number, y: number, z: number) => new THREE.Vector3((x * sx) / 2, (y * sy) / 2, (z * sz) / 2).applyMatrix4(m4);
  const nm = new THREE.Matrix3().getNormalMatrix(m4);
  const dir = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyMatrix3(nm).normalize();
  const sides: [THREE.Vector3, THREE.Vector3[]][] = [
    [dir(1, 0, 0), [c(1, -1, -1), c(1, 1, -1), c(1, 1, 1), c(1, -1, 1)]],
    [dir(-1, 0, 0), [c(-1, -1, 1), c(-1, 1, 1), c(-1, 1, -1), c(-1, -1, -1)]],
    [dir(0, 1, 0), [c(-1, 1, -1), c(-1, 1, 1), c(1, 1, 1), c(1, 1, -1)]],
    [dir(0, -1, 0), [c(-1, -1, 1), c(-1, -1, -1), c(1, -1, -1), c(1, -1, 1)]],
    [dir(0, 0, 1), [c(-1, -1, 1), c(1, -1, 1), c(1, 1, 1), c(-1, 1, 1)]],
    [dir(0, 0, -1), [c(1, -1, -1), c(-1, -1, -1), c(-1, 1, -1), c(1, 1, -1)]],
  ];
  for (const [n, ps] of sides) face(g, ps, n, col);
}

/** A box's placing: its centre, a turn about y and a tilt about its own z (radians). */
export function placed(x: number, y: number, z: number, ry = 0, rz = 0): THREE.Matrix4 {
  return new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, rz, 'YXZ')), new THREE.Vector3(1, 1, 1));
}

/** A builder as a mesh in `group` (shadows as the shared walls); nothing for an empty builder. */
export function mesh(group: THREE.Group, g: GeoBuilder | null | undefined, mat: THREE.Material, name: string): THREE.Mesh | null {
  if (!g || !g.idx.length) return null;
  const m = new THREE.Mesh(g.build(), mat);
  m.castShadow = true;
  m.receiveShadow = true;
  m.name = name;
  group.add(m);
  return m;
}

// ------------------------------------------------------------------ outlines

/** Outward normal (x, z) of edge i of a counter-clockwise outline (as interior.ts buildShell takes it). */
export function outward(pts: Pt[], i: number): [number, number] {
  const a = pts[i];
  const c = pts[(i + 1) % pts.length];
  const len = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
  return [(c[1] - a[1]) / len, -(c[0] - a[0]) / len];
}

/** The outline pushed out by d, each corner along its mitre. */
export function grow(pts: Pt[], d: number): Pt[] {
  const ns = pts.map((_, i) => outward(pts, i));
  return pts.map((p, i) => {
    const n1 = ns[(i - 1 + pts.length) % pts.length];
    const n2 = ns[i];
    const k = 1 + n1[0] * n2[0] + n1[1] * n2[1];
    const m = k > 0.2 ? d / k : d;
    return [p[0] + (n1[0] + n2[0]) * m, p[1] + (n1[1] + n2[1]) * m];
  });
}

/** The part of an outline on one side of the line x = at (`below`: x <= at), cut along it (Sutherland-Hodgman). */
export function clipX(pts: Pt[], at: number, below: boolean): Pt[] {
  const inside = (p: Pt) => (below ? p[0] <= at : p[0] >= at);
  const out: Pt[] = [];
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const c = pts[(i + 1) % pts.length];
    if (inside(a)) out.push(a);
    if (inside(a) !== inside(c)) out.push([at, a[1] + ((c[1] - a[1]) * (at - a[0])) / (c[0] - a[0])]);
  }
  return out;
}

/** A flat slab over an outline: top at y1, underside at y0, its edges all round. */
export function slab(g: GeoBuilder, outline: Pt[], y0: number, y1: number, col: THREE.Color, under?: THREE.Color): void {
  const contour = outline.map((p) => new THREE.Vector2(p[0], p[1]));
  for (const tri of THREE.ShapeUtils.triangulateShape(contour, [])) {
    face(g, tri.map((k) => new THREE.Vector3(outline[k][0], y1, outline[k][1])), new THREE.Vector3(0, 1, 0), col, (p) => [p.x, p.z]);
    face(g, tri.map((k) => new THREE.Vector3(outline[k][0], y0, outline[k][1])), new THREE.Vector3(0, -1, 0), under ?? col, (p) => [p.x, p.z]);
  }
  for (let i = 0; i < outline.length; i += 1) {
    const a = outline[i];
    const c = outline[(i + 1) % outline.length];
    if (Math.hypot(c[0] - a[0], c[1] - a[1]) < 1e-3) continue;
    const [nx, nz] = outward(outline, i);
    face(g, [new THREE.Vector3(a[0], y0, a[1]), new THREE.Vector3(a[0], y1, a[1]), new THREE.Vector3(c[0], y1, c[1]), new THREE.Vector3(c[0], y0, c[1])], new THREE.Vector3(nx, 0, nz), col);
  }
}

/** A steel railing along a line of points (closed: back to the first): posts every metre or so, a top and a mid rail. */
export function railing(g: GeoBuilder, line: Pt[], y: number, h: number, col: THREE.Color, closed = true): void {
  const n = closed ? line.length : line.length - 1;
  for (let i = 0; i < n; i += 1) {
    const a = line[i];
    const c = line[(i + 1) % line.length];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (len < 0.05) continue;
    const ry = Math.atan2(-(c[1] - a[1]), c[0] - a[0]);
    const mx = (a[0] + c[0]) / 2;
    const mz = (a[1] + c[1]) / 2;
    box(g, placed(mx, y + h, mz, ry), len + 0.05, 0.05, 0.05, col);
    box(g, placed(mx, y + h * 0.5, mz, ry), len, 0.03, 0.03, col);
    const posts = Math.max(1, Math.round(len / 1.1));
    for (let k = 0; k <= posts; k += 1) {
      if (k === posts && closed) continue;
      const t = k / posts;
      box(g, placed(a[0] + (c[0] - a[0]) * t, y + h / 2, a[1] + (c[1] - a[1]) * t, ry), 0.04, h, 0.04, col);
    }
    // Balusters between the posts.
    for (let s = 0.12; s < len - 0.06; s += 0.12) {
      const t = s / len;
      box(g, placed(a[0] + (c[0] - a[0]) * t, y + h * 0.5, a[1] + (c[1] - a[1]) * t, ry), 0.015, h, 0.015, col);
    }
  }
}

// ------------------------------------------------------------------ walls on a bay atlas

/**
 * Wall faces re-laid on a bay atlas of `rows` storey rows. Each wall quad as world.ts and interior.ts emit them
 * (a bottom, b top, c top, d bottom; u in bays along the wall, v in storeys up from the floor) is cut at every
 * storey line, and each piece's v is moved into the row `pick` chooses for that storey and that wall (its outward
 * normal and middle): a shopfront row under a brick-and-window row, or a stone wall on the side facing the road.
 * Window openings stay where interior.ts cut them: each row draws its window in the same place in the bay.
 */
export class AtlasWalls extends GeoBuilder {
  private readonly rows: number;
  private readonly pick: (storey: number, n: THREE.Vector3, mid: THREE.Vector3) => number;

  constructor(rows: number, pick: (storey: number, n: THREE.Vector3, mid: THREE.Vector3) => number) {
    super();
    this.rows = rows;
    this.pick = pick;
  }

  override quad(a: number, b: number, c: number, d: number): void {
    const P = (i: number) => new THREE.Vector3(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]);
    const C = (i: number) => new THREE.Color(this.col[i * 3], this.col[i * 3 + 1], this.col[i * 3 + 2]);
    const U = (i: number) => this.uv[i * 2];
    const V = (i: number) => this.uv[i * 2 + 1];
    const v0 = V(a);
    const v1 = V(b);
    const n = new THREE.Vector3(this.nor[a * 3], this.nor[a * 3 + 1], this.nor[a * 3 + 2]);
    if (!(v1 - v0 > 1e-5)) {
      super.quad(a, b, c, d);
      return;
    }
    const mid = P(a).add(P(b)).add(P(c)).add(P(d)).multiplyScalar(0.25);
    const wa = this.wind[a];
    let s0 = v0;
    while (s0 < v1 - 1e-5) {
      const k = Math.floor(s0 + 1e-5);
      const s1 = Math.min(v1, k + 1);
      const t0 = (s0 - v0) / (v1 - v0);
      const t1 = (s1 - v0) / (v1 - v0);
      const row = this.pick(k, n, mid);
      const vv = (s: number) => (row + 0.003 + Math.min(1, Math.max(0, s - k)) * 0.994) / this.rows;
      const at = (i0: number, i1: number, t: number) => P(i0).lerp(P(i1), t);
      const cl = (i0: number, i1: number, t: number) => C(i0).lerp(C(i1), t);
      const ids = [
        this.vert(at(a, b, t0), n, U(a), vv(s0), 1, wa, cl(a, b, t0)),
        this.vert(at(a, b, t1), n, U(a), vv(s1), 1, wa, cl(a, b, t1)),
        this.vert(at(d, c, t1), n, U(d), vv(s1), 1, wa, cl(d, c, t1)),
        this.vert(at(d, c, t0), n, U(d), vv(s0), 1, wa, cl(d, c, t0)),
      ];
      super.quad(ids[0], ids[1], ids[2], ids[3]);
      s0 = s1;
    }
  }
}

/** A canvas atlas: `rows` storey rows of one 256 px bay each (row 0 at the bottom, as the walls' v counts). */
export function atlasCanvas(rows: number): { c: HTMLCanvasElement; g: CanvasRenderingContext2D; row: (r: number) => number } {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256 * rows;
  const g = c.getContext('2d')!;
  // Canvas y of the top of row r (v counts up; the canvas is drawn the right way up and flipped on upload).
  return { c, g, row: (r: number) => (rows - 1 - r) * 256 };
}

/** A canvas as a repeating texture (colour, or a data mask). */
export function canvasTexture(c: HTMLCanvasElement, srgb = true): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = 8;
  return t;
}

// ------------------------------------------------------------------ materials

export interface SurfaceLayer {
  slug: SurfaceSlug;
  mode: WorldLayer['mode'];
  /** Metres a repeat (default the set's TILE_M). */
  scale?: number;
  /** Where it applies: a GLSL weight (wtM.r etc. for the mask texture's channels; default everywhere). */
  weight?: string;
  tint?: THREE.Color;
  albedo?: number;
  relief?: number;
}

/**
 * A material that takes real surfaces by world position (worldTex) once their sets are loaded. The sets are loaded
 * before the buildings go up (world.ts), so the layers are on before anything is drawn.
 */
export function layeredMaterial(key: string, params: THREE.MeshStandardMaterialParameters, layers: SurfaceLayer[], mask?: THREE.Texture): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, ...params });
  void Promise.all(layers.map((l) => loadSurface(l.slug))).then((sets) => {
    worldTex(m, {
      key, normals: true, ...(mask ? { maskTex: mask } : {}),
      layers: layers.map((l, i) => ({
        surface: surfaceOf(sets[i]), scale: l.scale ?? TILE_M[l.slug], mode: l.mode,
        ...(l.weight ? { weight: l.weight } : {}), ...(l.tint ? { tint: l.tint } : {}),
        ...(l.albedo !== undefined ? { albedo: l.albedo } : {}), relief: l.relief ?? 1,
      })),
    });
  });
  return m;
}

/**
 * A hipped roof over a rectangle (centre, the long axis's angle, half-length hl, half-width hw), eaves at y, ridge
 * `rise` higher along the long axis, every slope at the same pitch. UVs in metres: along the eaves, and up the slope.
 */
export function hipRoof(g: GeoBuilder, cx: number, cz: number, angle: number, hl: number, hw: number, y: number, rise: number, col: THREE.Color): void {
  let a = angle;
  let L = hl;
  let H = hw;
  if (H > L) {
    a += Math.PI / 2;
    [L, H] = [H, L];
  }
  const ux = Math.cos(a);
  const uz = Math.sin(a);
  const vx = -uz;
  const vz = ux;
  const ridge = L - H;
  const k = rise / H;
  const slope = Math.sqrt(1 + k * k);
  const P = (u: number, v: number, yy: number) => new THREE.Vector3(cx + ux * u + vx * v, yy, cz + uz * u + vz * v);
  const local = (p: THREE.Vector3) => ({ u: (p.x - cx) * ux + (p.z - cz) * uz, v: (p.x - cx) * vx + (p.z - cz) * vz });
  for (const s of [-1, 1]) {
    const n = new THREE.Vector3(vx * s * k, 1, vz * s * k).normalize();
    face(g, [P(-L, s * H, y), P(L, s * H, y), P(ridge, 0, y + rise), P(-ridge, 0, y + rise)], n, col, (p) => {
      const l = local(p);
      return [l.u, (H - Math.abs(l.v)) * slope];
    });
    const m = new THREE.Vector3(ux * s * k, 1, uz * s * k).normalize();
    face(g, [P(s * L, -H, y), P(s * L, H, y), P(s * ridge, 0, y + rise)], m, col, (p) => {
      const l = local(p);
      return [l.v, (L - Math.abs(l.u)) * slope];
    });
  }
}
