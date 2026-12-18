// Shared pieces for building interiors: the material palette, a fast box/cylinder batcher
// (one mesh per material per building), and the furnishing API the room furnishers use.
//
// Furnishers (work.ts, study.ts, living.ts) only see the Room and Kit below. They work in
// the room's own frame: u and v are metres along the building's two wall directions,
// y is height above the room's floor. Nothing they do needs to know where the building is.

import * as THREE from 'three';
import type { Surface } from '../../render/worldTex.ts';
import { wallPaint } from './wallPaint.ts';
import type { PropId } from '../propModels.ts';

/** Material names. Colours and textures are in `palette()`. */
export type Mat =
  // building fabric
  | 'floor' | 'ceiling' | 'wall' | 'stair' | 'rail' | 'frame' | 'reveal' | 'sill' | 'parapet' | 'glass' | 'tile' | 'concrete' | 'brick'
  // furniture and fittings
  | 'wood' | 'darkwood' | 'plywood' | 'metal' | 'steel' | 'chrome' | 'machine' | 'machineDark' | 'yellow' | 'red' | 'orange' | 'blue'
  | 'green' | 'cream' | 'white' | 'black' | 'rubber' | 'fabric' | 'mattress' | 'pillow' | 'cushion' | 'chair' | 'paper' | 'books'
  | 'board' | 'greenboard' | 'screen' | 'light' | 'plant' | 'soil' | 'water' | 'sign' | 'menu'
  // invisible (colliders only)
  | 'none';

export type Side = 'u0' | 'u1' | 'v0' | 'v1';

export interface Room {
  name: string;
  /** What the room is for (picks the furnisher), e.g. 'classroom', 'workshop', 'dorm'. */
  kind: string;
  /** Extra detail for the furnisher, e.g. the workshop trade: 'auto', 'carpentry', 'welding'. */
  sub?: string;
  /** The building's display name (e.g. "Boys Hostel (B Block)"). */
  building: string;
  /** The largest clear rectangle of the room, in local metres, already 0.1 m in from the walls. */
  u0: number;
  u1: number;
  v0: number;
  v1: number;
  /** Clear height from floor to ceiling (to the wall top where the roof is open). */
  height: number;
  /** True when there is no ceiling: the pitched roof and its trusses are overhead. */
  openRoof: boolean;
  /** 0 = ground floor. */
  floor: number;
  /** Door centres on the room's outline (keep about 1.2 m in front of each clear). */
  doors: { u: number; v: number; side: Side | null }[];
  /** Wall to treat as the front (board, stage, counter): the one farthest from the doors. */
  front: Side;
  /**
   * The windows in the room's walls: the side they are on, their span along it (a..b, in u for the v sides and in
   * v for the u sides) and their height above the floor (sill y0 to head y1). Hang nothing over them.
   */
  windows: { side: Side; a: number; b: number; y0: number; y1: number }[];
  /** True when the point is on this room's floor, clear of doorways and of solid things placed so far. */
  free(u: number, v: number, r?: number): boolean;
  /** True when a w (along u) × d (along v) footprint centred at (u, v) fits the same way. */
  fits(u: number, v: number, w: number, d: number): boolean;
  /** Seeded random in [0, 1), the same every load. */
  rand(): number;
}

export interface BoxOpts {
  /** Extra yaw in radians; π/2 swaps the box's w and d. */
  rot?: number;
  /** Adds a collider and reserves the footprint (later `free`/`fits` calls avoid it). */
  solid?: boolean;
}

export interface CylOpts {
  /** 'y' stands upright (y = bottom); 'u' / 'v' lies along that axis (y = centre height). */
  axis?: 'y' | 'u' | 'v';
  seg?: number;
  /** Top radius if different (cones, lamp shades). */
  r2?: number;
  solid?: boolean;
}

export interface Kit {
  /** A box w (along u) × h × d (along v), centred on (u, v), bottom `y` above the floor. */
  box(mat: Mat, u: number, v: number, y: number, w: number, h: number, d: number, o?: BoxOpts): void;
  /** A cylinder of radius r and length h (see CylOpts for axis and y). */
  cyl(mat: Mat, u: number, v: number, y: number, r: number, h: number, o?: CylOpts): void;
  /**
   * A Poly Haven model at (u, v), bottom `y` above the floor, its front turned `rot` from +v (toward +u
   * is π/2). False when the model isn't loaded: the caller draws its own version.
   */
  prop?(id: PropId, u: number, v: number, y: number, rot: number): boolean;
  /**
   * A named spot in the room for story scenes (interiors/sets.ts): where someone stands or sits, or what the camera
   * looks at, at (u, v) and `y` above the floor, facing `rot` (as for `prop`). Kept after the room's contents are
   * dropped, so a scene can find it again.
   */
  mark?(name: string, u: number, v: number, y: number, rot: number): void;
  /**
   * A picture on a plane (a campus map, an evidence board, a drawing, a screen): w × h metres, centred at (u, v)
   * and `y` above the floor, its face turned `rot` (as for `prop`); `flat` lays it face up (y is then its height).
   * `tex` names a texture in interiors/storyTex.ts. Only the story's rooms use these: each is a draw call.
   */
  poster?(tex: string, u: number, v: number, y: number, w: number, h: number, rot: number, flat?: boolean): void;
}

export type Furnisher = (room: Room, k: Kit) => void;

/** Seeded random (mulberry32). */
export function seeded(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ==================================================================== batcher

interface Lists { pos: number[]; nor: number[]; uv: number[]; idx: number[] }

/** World-space boxes and cylinders, grouped by material; `build` makes one mesh per material. */
export class Batch {
  private lists = new Map<Mat, Lists>();
  private get(m: Mat): Lists {
    let l = this.lists.get(m);
    if (!l) this.lists.set(m, (l = { pos: [], nor: [], uv: [], idx: [] }));
    return l;
  }

  get empty(): boolean {
    return this.lists.size === 0;
  }

  /**
   * Box centred at (x, y, z), w × h × d, turned by ry about y (three.js rotation.y). A metric material's v
   * runs up the sides from the box's foot, or from `vFrom` metres (a wall over a door: its height above the floor).
   * `pitch` tilts it about its own x first (rotation.x, Euler order 'YXZ'): a stair's waist slab or handrail.
   */
  box(m: Mat, w: number, h: number, d: number, x: number, y: number, z: number, ry: number, vFrom = 0, pitch = 0): void {
    if (m === 'none') return;
    const L = this.get(m);
    const c = Math.cos(ry);
    const s = Math.sin(ry);
    const pc = Math.cos(pitch);
    const ps = Math.sin(pitch);
    const hw = w / 2;
    const hh = h / 2;
    const hd = d / 2;
    const metric = METRIC[m] ?? 0;
    // Faces: normal (local), two in-plane axes (local) and their half sizes.
    const faces: [number, number, number, number, number, number, number, number, number, number, number][] = [
      [1, 0, 0, 0, 0, -1, 0, 1, 0, hd, hh],
      [-1, 0, 0, 0, 0, 1, 0, 1, 0, hd, hh],
      [0, 1, 0, 1, 0, 0, 0, 0, -1, hw, hd],
      [0, -1, 0, 1, 0, 0, 0, 0, 1, hw, hd],
      [0, 0, 1, 1, 0, 0, 0, 1, 0, hw, hh],
      [0, 0, -1, -1, 0, 0, 0, 1, 0, hw, hh],
    ];
    for (const [nx, ny0, nz0, ax, ay, az, bx, by, bz, ha, hb] of faces) {
      const cxl = nx * hw;
      const cyl = ny0 * hh;
      const czl = nz0 * hd;
      const base = L.pos.length / 3;
      // The tilt about x (none when pitch is 0), then the turn about y.
      const ny = ny0 * pc - nz0 * ps;
      const nz = ny0 * ps + nz0 * pc;
      const wnx = nx * c + nz * s;
      const wnz = -nx * s + nz * c;
      for (const [sa, sb] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const lx = cxl + ax * ha * sa + bx * hb * sb;
        const ly0 = cyl + ay * ha * sa + by * hb * sb;
        const lz0 = czl + az * ha * sa + bz * hb * sb;
        const ly = ly0 * pc - lz0 * ps;
        const lz = ly0 * ps + lz0 * pc;
        L.pos.push(x + lx * c + lz * s, y + ly, z - lx * s + lz * c);
        L.nor.push(wnx, ny, wnz);
        if (metric) L.uv.push(((sa + 1) * ha) / metric, ((sb + 1) * hb + vFrom) / metric);
        else L.uv.push((sa + 1) / 2, (sb + 1) / 2);
      }
      L.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
    }
  }

  /** Cylinder centred at (x, y, z) along local axis ('y' upright, 'x' or 'z' lying), turned by ry. */
  cyl(m: Mat, r: number, r2: number, h: number, x: number, y: number, z: number, ry: number, axis: 'x' | 'y' | 'z', seg: number): void {
    if (m === 'none') return;
    const L = this.get(m);
    const c = Math.cos(ry);
    const s = Math.sin(ry);
    // Local point (a along the axis, p, q round it) to world.
    const put = (a: number, p: number, q: number, na: number, np: number, nq: number) => {
      let lx: number, ly: number, lz: number, nx: number, ny: number, nz: number;
      if (axis === 'y') [lx, ly, lz, nx, ny, nz] = [p, a, q, np, na, nq];
      else if (axis === 'x') [lx, ly, lz, nx, ny, nz] = [a, p, q, na, np, nq];
      else [lx, ly, lz, nx, ny, nz] = [p, q, a, np, nq, na];
      L.pos.push(x + lx * c + lz * s, y + ly, z - lx * s + lz * c);
      L.nor.push(nx * c + nz * s, ny, -nx * s + nz * c);
    };
    const base = L.pos.length / 3;
    const slope = (r - r2) / h;
    for (let k = 0; k <= seg; k += 1) {
      const t = (k / seg) * Math.PI * 2;
      const ct = Math.cos(t);
      const st = Math.sin(t);
      const nl = Math.hypot(1, slope);
      put(-h / 2, r * ct, r * st, slope / nl, ct / nl, st / nl);
      L.uv.push(k / seg, 0);
      put(h / 2, r2 * ct, r2 * st, slope / nl, ct / nl, st / nl);
      L.uv.push(k / seg, 1);
    }
    for (let k = 0; k < seg; k += 1) {
      const a = base + k * 2;
      L.idx.push(a, a + 1, a + 3, a, a + 3, a + 2);
    }
    // Caps.
    for (const [end, rr, dir] of [[h / 2, r2, 1], [-h / 2, r, -1]] as [number, number, number][]) {
      if (rr <= 0) continue;
      const cb = L.pos.length / 3;
      put(end, 0, 0, dir, 0, 0);
      L.uv.push(0.5, 0.5);
      for (let k = 0; k <= seg; k += 1) {
        const t = (k / seg) * Math.PI * 2;
        put(end, rr * Math.cos(t), rr * Math.sin(t), dir, 0, 0);
        L.uv.push(0.5 + Math.cos(t) / 2, 0.5 + Math.sin(t) / 2);
      }
      for (let k = 0; k < seg; k += 1) {
        if (dir > 0) L.idx.push(cb, cb + k + 2, cb + k + 1);
        else L.idx.push(cb, cb + k + 1, cb + k + 2);
      }
    }
    // Winding depends on the axis mapping: flip any triangle that faces against its normals.
    for (let t = L.idx.length - 3; t >= 0; t -= 3) {
      const [i0, i1, i2] = [L.idx[t], L.idx[t + 1], L.idx[t + 2]];
      if (i0 < base) break;
      const P = (i: number) => [L.pos[i * 3], L.pos[i * 3 + 1], L.pos[i * 3 + 2]];
      const [a, b, cc] = [P(i0), P(i1), P(i2)];
      const e1 = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
      const e2 = [cc[0] - a[0], cc[1] - a[1], cc[2] - a[2]];
      const fn = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
      const vn = [0, 1, 2].map((k) => L.nor[i0 * 3 + k] + L.nor[i1 * 3 + k] + L.nor[i2 * 3 + k]);
      if (fn[0] * vn[0] + fn[1] * vn[1] + fn[2] * vn[2] < 0) {
        L.idx[t + 1] = i2;
        L.idx[t + 2] = i1;
      }
    }
  }

  /** A beam of cross-section w × h from world point a to b (its h side kept as upright as it can be). */
  beam(m: Mat, a: THREE.Vector3, b: THREE.Vector3, w: number, h: number): void {
    const L = this.get(m);
    const ax = new THREE.Vector3().subVectors(b, a);
    const len = ax.length();
    if (len < 1e-4) return;
    ax.divideScalar(len);
    const up = Math.abs(ax.y) > 0.95 ? new THREE.Vector3(1, 0, 0) : new THREE.Vector3(0, 1, 0);
    const side = new THREE.Vector3().crossVectors(ax, up).normalize();
    const vert = new THREE.Vector3().crossVectors(side, ax).normalize();
    const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
    // Faces: normal, and the two in-plane half extents.
    const faces: [THREE.Vector3, THREE.Vector3, number, THREE.Vector3, number, number][] = [
      [side, ax, len / 2, vert, h / 2, w / 2],
      [side.clone().negate(), vert, h / 2, ax, len / 2, w / 2],
      [vert, side, w / 2, ax, len / 2, h / 2],
      [vert.clone().negate(), ax, len / 2, side, w / 2, h / 2],
      [ax, vert, h / 2, side, w / 2, len / 2],
      [ax.clone().negate(), side, w / 2, vert, h / 2, len / 2],
    ];
    for (const [n, A, ha, Bv, hb, off] of faces) {
      const base = L.pos.length / 3;
      const c = mid.clone().addScaledVector(n, off);
      for (const [sa, sb] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
        const p = c.clone().addScaledVector(A, ha * sa).addScaledVector(Bv, hb * sb);
        L.pos.push(p.x, p.y, p.z);
        L.nor.push(n.x, n.y, n.z);
        L.uv.push((sa + 1) / 2, (sb + 1) / 2);
      }
      // Wind so the face points along n.
      const e1 = A.clone().multiplyScalar(ha * 2);
      const e2 = A.clone().multiplyScalar(ha * 2).addScaledVector(Bv, hb * 2);
      if (new THREE.Vector3().crossVectors(e1, e2).dot(n) >= 0) L.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      else L.idx.push(base, base + 2, base + 1, base, base + 3, base + 2);
    }
  }

  /** Raw triangles (world space, with normals and uvs), e.g. slabs or sign quads. */
  raw(m: Mat, pos: number[], nor: number[], uv: number[], idx?: number[]): void {
    const L = this.get(m);
    const base = L.pos.length / 3;
    L.pos.push(...pos);
    L.nor.push(...nor);
    L.uv.push(...uv);
    if (idx) for (const i of idx) L.idx.push(base + i);
    else for (let i = 0; i < pos.length / 3; i += 1) L.idx.push(base + i);
  }

  build(group: THREE.Group, mats: Record<string, THREE.Material>, prefix: string): THREE.Mesh[] {
    const out: THREE.Mesh[] = [];
    const it = this.buildSteps(group, mats, prefix, out);
    while (!it.next().done) {
      // All at once (the world's shells, built during loading).
    }
    return out;
  }

  /**
   * build(), a material list at a time with a yield after each: an interior streamed in over several
   * frames (interior.ts) otherwise merged the whole building in its last slice, 30-50 ms for a hostel block.
   */
  *buildSteps(group: THREE.Group, mats: Record<string, THREE.Material>, prefix: string, out: THREE.Mesh[]): Generator<void, void, void> {
    // Plain colours (no texture, no glow, opaque) share two vertex-coloured materials, matte and
    // metal, so a furnished building is a handful of draw calls instead of one per colour.
    const merged = new Map<'matte' | 'metal', { pos: number[]; nor: number[]; uv: number[]; col: number[]; idx: number[] }>();
    const emit = (k: string, l: { pos: number[]; nor: number[]; uv: number[]; idx: number[] }, mat: THREE.Material, col?: number[]) => {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(l.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(l.nor, 3));
      g.setAttribute('uv', new THREE.Float32BufferAttribute(l.uv, 2));
      if (col) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      const n = l.pos.length / 3;
      g.setIndex(n > 65535 ? new THREE.Uint32BufferAttribute(l.idx, 1) : new THREE.Uint16BufferAttribute(l.idx, 1));
      g.computeBoundingSphere();
      const m = new THREE.Mesh(g, mat);
      m.castShadow = k !== 'light' && k !== 'glass' && k !== 'sign';
      m.receiveShadow = true;
      m.name = `${prefix}-${k}`;
      group.add(m);
      out.push(m);
    };
    for (const [k, l] of this.lists) {
      if (!l.idx.length) continue;
      const mat = mats[k];
      const std = mat as THREE.MeshStandardMaterial;
      const plain = std.isMeshStandardMaterial && !std.map && !std.transparent && !std.vertexColors && !POWERED.some((x) => x.m === std) && std.visible;
      if (!plain) {
        emit(k, l, mat);
        yield;
        continue;
      }
      const key = std.metalness > 0.3 ? 'metal' : 'matte';
      let t = merged.get(key);
      if (!t) merged.set(key, (t = { pos: [], nor: [], uv: [], col: [], idx: [] }));
      const base = t.pos.length / 3;
      for (let i = 0; i < l.pos.length; i += 1) t.pos.push(l.pos[i]);
      for (let i = 0; i < l.nor.length; i += 1) t.nor.push(l.nor[i]);
      for (let i = 0; i < l.uv.length; i += 1) t.uv.push(l.uv[i]);
      const c = std.color;
      for (let i = 0; i < l.pos.length / 3; i += 1) t.col.push(c.r, c.g, c.b);
      for (let i = 0; i < l.idx.length; i += 1) t.idx.push(l.idx[i] + base);
      yield;
    }
    for (const [key, t] of merged) {
      emit(key, t, sharedMat(key), t.col);
      yield;
    }
    this.lists.clear();
  }
}

const SHARED: Partial<Record<'matte' | 'metal', THREE.MeshStandardMaterial>> = {};
function sharedMat(k: 'matte' | 'metal'): THREE.MeshStandardMaterial {
  return (SHARED[k] ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: k === 'metal' ? 0.4 : 0.78, metalness: k === 'metal' ? 0.65 : 0 }));
}

/** The shared materials too (for the shader warm-up). */
export function allInteriorMaterials(): THREE.Material[] {
  return [...Object.values(palette()), sharedMat('matte'), sharedMat('metal')];
}

/** The patch of ceiling the ceiling texture covers (m): two plywood sheets across, four along (2.44 × 1.22 m each). */
export const CEILING_TILE = 4.88;
/**
 * Floors' UVs are in metres: the terrazzo texture (render/textureLibrary.ts) repeats every 2.0 m by itself, its
 * 8 × 8 tiles 25 cm square.
 */
export const FLOOR_REPEAT = 1;

/**
 * Metres per UV unit on box faces (others map 0..1 on each face). The real surfaces (floor, granite tile and
 * stair, brick) take UVs in metres: their shared textures carry their real size as their repeat.
 */
const METRIC: Partial<Record<Mat, number>> = { floor: FLOOR_REPEAT, tile: 1, wood: 1.2, darkwood: 1.2, plywood: 1.2, concrete: 2, brick: 1, wall: 3, stair: 1, ceiling: CEILING_TILE };

/**
 * Real textures indoors (Poly Haven, loaded by world.ts): terrazzo floors, granite on stairs, counters
 * and lab benches, brick, and painted walls with a dado (wallPaint.ts). `detail`: the walls' photographed
 * layers and relief (not on phones).
 */
export function texturePalette(t: { floor: Surface; tile: Surface; brick: Surface; plaster: Surface; dado: Surface; detail: boolean; ceilingSize?: number }): void {
  const P = palette();
  // Roughness 1 and metalness 0 as the base: the ARM map (roughness, occlusion) sets the finish.
  const use = (k: Mat, s: Surface, relief = 1) => {
    const m = P[k] as THREE.MeshStandardMaterial;
    m.map = s.set.map;
    m.normalMap = s.set.normalMap;
    m.normalScale.setScalar(relief);
    m.roughnessMap = s.set.roughnessMap;
    m.aoMap = s.set.aoMap ?? null;
    m.color.set('#ffffff');
    m.roughness = 1;
    m.metalness = 0;
    m.needsUpdate = true;
  };
  use('floor', t.floor, 0.6);
  terrazzoFinish(P.floor as THREE.MeshStandardMaterial);
  // Granite: counters, lab benches and stairs. Also the washroom walls' tiles for now.
  // TODO: give washroom walls a ceramic wall-tile texture instead of granite_tile (a placeholder).
  use('tile', t.tile);
  use('stair', t.tile);
  use('brick', t.brick);
  // Partitions: v runs up the wall in metres (METRIC 3), from the floor (Batch.box's vFrom over a door).
  wallPaint(P.wall as THREE.MeshStandardMaterial, { key: 'partition', plaster: t.plaster, dado: t.dado, detail: t.detail, vert: 'vWpA = vec2( uv.y * 3.0, 0.0 );', height: 'vWpA.x' });
  // Painted RCC slab ceilings (ceilingMaps): the room glow (emissive, standing in for the lights) carries the
  // same texture, or it would wash it flat.
  const ceil = P.ceiling as THREE.MeshStandardMaterial;
  const cm = ceilingMaps(t.ceilingSize ?? 1024);
  ceil.map = cm.map;
  ceil.emissiveMap = cm.map;
  ceil.normalMap = cm.normalMap;
  ceil.normalScale.setScalar(0.9);
  ceil.roughnessMap = null;
  ceil.roughness = 0.92;
  ceil.color.set('#ffffff');
  ceil.emissive.set('#f4f2ec');
  ceil.needsUpdate = true;
  hookRoomLamps();
}

// ==================================================================== materials

let PALETTE: Record<Mat, THREE.Material> | null = null;
/** Materials whose glow follows the campus power (see `setInteriorPower`). */
const POWERED: { m: THREE.MeshStandardMaterial; on: number; off: number; day: number }[] = [];

export function palette(): Record<Mat, THREE.Material> {
  if (PALETTE) return PALETTE;
  const std = (color: string, extra: THREE.MeshStandardMaterialParameters = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.8, ...extra });
  /** `day`: extra glow by daylight with the lights off (the light bounced up off floors and walls, which the renderer doesn't trace). */
  const glow = (m: THREE.MeshStandardMaterial, on: number, off: number, day = 0) => {
    m.emissive = m.emissive.getHex() ? m.emissive : m.color.clone();
    m.emissiveIntensity = on;
    POWERED.push({ m, on, off, day });
    return m;
  };
  PALETTE = {
    // Floor, tile, stair and brick get their real textures from texturePalette (world.ts, at load).
    floor: std('#c9c2b4', { roughness: 0.55 }),
    // Interiors sit in the roof's shadow: a soft glow stands in for the room lighting.
    ceiling: glow(std('#f4f2ec', { roughness: 0.95, side: THREE.DoubleSide }), 0.42, 0.06, 0.16),
    wall: glow(std('#ece4d2', { roughness: 0.92 }), 0.14, 0.03),
    stair: glow(std('#b7b0a4', { roughness: 0.85 }), 0.18, 0.04),
    rail: std('#3c3f42', { roughness: 0.4, metalness: 0.7 }),
    frame: std('#6a4a30', { roughness: 0.7 }),
    reveal: std('#e6dfcf', { roughness: 0.9 }),
    sill: std('#a7a196', { roughness: 0.75 }),
    parapet: std('#e9e3d3', { roughness: 0.9 }),
    // Clear window glass: a faint blue-grey tint, see-through both ways.
    glass: new THREE.MeshStandardMaterial({ color: '#6c838b', roughness: 0.04, metalness: 0.2, transparent: true, opacity: 0.3, depthWrite: false }),
    tile: std('#d8d8d4', { roughness: 0.3 }),
    concrete: std('#a9a59c', { roughness: 0.95 }),
    brick: std('#a4553d', { roughness: 0.9 }),
    wood: std('#8a5e3b', { roughness: 0.65 }),
    darkwood: std('#5a3b24', { roughness: 0.6 }),
    plywood: std('#c49a6c', { roughness: 0.7 }),
    metal: std('#7d8286', { roughness: 0.45, metalness: 0.6 }),
    steel: std('#9aa0a6', { roughness: 0.3, metalness: 0.85 }),
    chrome: std('#d8dde2', { roughness: 0.15, metalness: 1 }),
    machine: std('#4f6f5e', { roughness: 0.5, metalness: 0.3 }),
    machineDark: std('#2f3a36', { roughness: 0.55, metalness: 0.4 }),
    yellow: std('#e0b21f', { roughness: 0.55 }),
    red: std('#b3271e', { roughness: 0.5 }),
    orange: std('#d96b1c', { roughness: 0.55 }),
    blue: std('#2c5d9c', { roughness: 0.6 }),
    green: std('#3f7a3a', { roughness: 0.7 }),
    cream: std('#efe6cf', { roughness: 0.85 }),
    white: std('#f5f5f2', { roughness: 0.5 }),
    black: std('#1c1d1f', { roughness: 0.5 }),
    rubber: std('#151515', { roughness: 0.9 }),
    fabric: std('#7b8fa6', { roughness: 0.95 }),
    mattress: std('#e8e2d2', { roughness: 0.95 }),
    pillow: std('#f6f3ea', { roughness: 0.95 }),
    cushion: std('#8c2f2f', { roughness: 0.9 }),
    chair: std('#2d4a6b', { roughness: 0.7 }),
    paper: std('#f4f1e8', { roughness: 0.9 }),
    books: std('#ffffff', { map: booksTexture(), roughness: 0.8 }),
    board: std('#f7f7f2', { roughness: 0.3 }),
    greenboard: std('#ffffff', { map: chalkTexture(), roughness: 0.85 }),
    // The canteen's menu board (each face shows the whole board, the right way round).
    menu: std('#ffffff', { map: menuTexture(), roughness: 0.9 }),
    screen: glow(std('#15181c', { roughness: 0.25, metalness: 0.2, emissive: '#29486b' }), 0.55, 0),
    light: glow(new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: '#fff4dc' }), 1.6, 0.05),
    plant: std('#3d7a2c', { roughness: 0.85 }),
    soil: std('#4a3626', { roughness: 1 }),
    water: new THREE.MeshStandardMaterial({ color: '#3b6f8a', roughness: 0.1, metalness: 0.1, transparent: true, opacity: 0.7 }),
    sign: std('#7a1f1f'),
    none: new THREE.MeshBasicMaterial({ visible: false }),
  };
  return PALETTE;
}

/** 0 = blackout, 1 = power on: dims room lights, screens and the fill glow. */
/**
 * Terrazzo laid as 25 cm tiles (the photo's own grid, 8 to its 2 m repeat): the joints drawn sharp in the shader
 * (in the photo they are half a pixel wide once the texture is cut to 512 px on Low, and the floor read as flat
 * brown), fading out where the tiles get too small to draw; each tile a shade apart, as cast tiles are; and the
 * old polish, worn duller in broad patches where people walk.
 */
function terrazzoFinish(m: THREE.MeshStandardMaterial): void {
  m.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>
float tzHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float tzNoise( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( tzHash( i ), tzHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( tzHash( i + vec2( 0.0, 1.0 ) ), tzHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}`)
      .replace('#include <map_fragment>', `#include <map_fragment>
  vec2 tzG = vMapUv * 8.0;
  vec2 tzW = fwidth( tzG );
  vec2 tzD = abs( fract( tzG + 0.5 ) - 0.5 );
  vec2 tzL = 1.0 - smoothstep( vec2( 0.006 ), vec2( 0.006 ) + tzW, tzD );
  float tzJoint = max( tzL.x, tzL.y ) * ( 1.0 - smoothstep( 0.08, 0.25, max( tzW.x, tzW.y ) ) );
  diffuseColor.rgb *= ( 0.95 + 0.08 * tzHash( floor( tzG ) + 0.37 ) ) * ( 1.0 - 0.28 * tzJoint );
  float tzWear = tzNoise( vMapUv * 0.9 + 4.2 );`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
  roughnessFactor = clamp( roughnessFactor * ( 0.8 + 0.5 * tzWear ) + 0.25 * tzJoint, 0.05, 1.0 );`);
  };
  m.customProgramCacheKey = () => 'terrazzo';
  m.needsUpdate = true;
}

/** Glows with the rooms' lights as the palette's `like` does: for walls built outside the palette. */
export function glowAs(m: THREE.MeshStandardMaterial, like: Mat): void {
  const src = POWERED.find((x) => x.m === palette()[like]);
  if (!src) return;
  m.emissive.copy(m.color);
  m.emissiveIntensity = src.m.emissiveIntensity;
  POWERED.push({ ...src, m });
  roomLamp(m);
}

/**
 * The rooms' ceiling lights after dark (0 by day, up to 1 with the power on in the evening): light on every surface
 * indoors, as the tube lights and bulbs would give, stronger on what faces up (floors, desks, benches). The
 * ceilings' and walls' own glow alone left the rooms dim at night while their windows shone from outside.
 */
const ROOM_LAMP = { value: 0 };
/** Palette materials seen from outside (windows, sills, roof parapets) or lit already (lamps, screens): no lamp light. */
const NO_LAMP = new Set<Mat>(['glass', 'frame', 'reveal', 'sill', 'parapet', 'light', 'screen', 'none', 'water']);

/** Adds the room lamps to an indoor material's shader (after any hook it already has). */
function roomLamp(m: THREE.Material): void {
  if (!(m instanceof THREE.MeshStandardMaterial) || m.userData.roomLamp) return;
  m.userData.roomLamp = true;
  const prev = m.onBeforeCompile;
  const prevKey = m.customProgramCacheKey.bind(m);
  m.onBeforeCompile = (shader, renderer) => {
    prev.call(m, shader, renderer);
    shader.uniforms.uRoomLamp = ROOM_LAMP;
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uRoomLamp;')
      .replace('#include <lights_fragment_end>', /* glsl */ `#include <lights_fragment_end>
  if ( uRoomLamp > 0.001 ) {
    vec3 rlUp = normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz );
    float rlFace = 0.55 + 0.45 * max( dot( normal, rlUp ), 0.0 );
    reflectedLight.indirectDiffuse += material.diffuseColor * vec3( 1.0, 0.94, 0.84 ) * ( uRoomLamp * rlFace );
  }`);
  };
  m.customProgramCacheKey = () => `${prevKey()}|lamp`;
  m.needsUpdate = true;
}

/** Room lamps on every indoor palette material (after texturePalette has put on its textures and finishes). */
function hookRoomLamps(): void {
  const P = palette();
  for (const k of Object.keys(P) as Mat[]) if (!NO_LAMP.has(k)) roomLamp(P[k]);
  roomLamp(sharedMat('matte'));
  roomLamp(sharedMat('metal'));
}

/**
 * The furniture models indoors (Poly Haven desks, chairs, benches) share their materials with the same models
 * outdoors, so the rooms get copies of them with the lamps in (one copy per material). Pass to PropSet.
 */
const LIT_COPIES = new WeakMap<THREE.Material, THREE.Material>();
export function litIndoors(m: THREE.Material): THREE.Material {
  if (!(m instanceof THREE.MeshStandardMaterial)) return m;
  let c = LIT_COPIES.get(m);
  if (!c) {
    const copy = m.clone();
    // A clone keeps the original's shader hook; the lamps chain onto it.
    copy.onBeforeCompile = m.onBeforeCompile;
    copy.customProgramCacheKey = m.customProgramCacheKey;
    roomLamp(copy);
    c = copy;
    LIT_COPIES.set(m, c);
  }
  return c;
}

/**
 * `p`: the campus power (0 blackout, 1 on). `daylight`: 1 by day. `lamp`: how lit the rooms are after dark
 * (0 by day; main sets it from the power, the dark and the clock: every room lit in the evening until 10 PM).
 */
export function setInteriorPower(p: number, daylight = 0, lamp = 0): void {
  for (const { m, on, off, day } of POWERED) m.emissiveIntensity = off + (on - off) * p + day * daylight * (1 - p);
  ROOM_LAMP.value = lamp;
}

/**
 * Painted RCC slab ceilings, made here (nothing to download): off-white emulsion with the roller's soft
 * patchiness; the plywood formwork the slab was cast on showing through the paint as faint joints, each sheet a
 * shade apart; a fine roller stipple in the relief (normal map); a few hairline cracks. All of it faint and
 * seamless, since the tile repeats every 4.88 m along a corridor.
 */
export function ceilingMaps(size: number): { map: THREE.CanvasTexture; normalMap: THREE.CanvasTexture } {
  const N = size;
  const rnd = seeded(4242);
  /** Value noise with `cells` cells across the tile, wrapping at its edges. */
  const lattice = (cells: number) => {
    const g = new Float32Array(cells * cells);
    for (let i = 0; i < g.length; i += 1) g[i] = rnd();
    const at = (i: number, j: number) => g[(((j % cells) + cells) % cells) * cells + (((i % cells) + cells) % cells)];
    return (u: number, v: number) => {
      const fx = u * cells;
      const fy = v * cells;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const tx = fx - x0;
      const ty = fy - y0;
      const sx = tx * tx * (3 - 2 * tx);
      const sy = ty * ty * (3 - 2 * ty);
      const a = at(x0, y0);
      const b = at(x0 + 1, y0);
      const c = at(x0, y0 + 1);
      const d = at(x0 + 1, y0 + 1);
      return a + (b - a) * sx + (c - a) * sy + (a - b - c + d) * sx * sy;
    };
  };
  const roller = lattice(5);
  const roller2 = lattice(13);
  const waver = lattice(31);
  const stipple = lattice(Math.round(N / 5));
  const sheet = Array.from({ length: 8 }, () => (rnd() - 0.5) * 0.028);
  const px = N / 1024;
  const albedo = new Float32Array(N * N);
  const height = new Float32Array(N * N);
  for (let y = 0; y < N; y += 1) {
    const v = y / N;
    for (let x = 0; x < N; x += 1) {
      const u = x / N;
      let a = 1 + (roller(u, v) - 0.5) * 0.055 + (roller2(u, v) - 0.5) * 0.025 + sheet[Math.floor(v * 4) * 2 + Math.floor(u * 2)];
      // Distance to the nearest sheet joint (pixels), wavering a little as a real one does.
      const w = (waver(u, v) - 0.5) * 1.2 * px;
      const ju = Math.abs(u * 2 - Math.round(u * 2)) * (N / 2) + w;
      const jv = Math.abs(v * 4 - Math.round(v * 4)) * (N / 4) - w;
      const joint = Math.max(0, 1 - Math.min(Math.abs(ju), Math.abs(jv)) / Math.max(1, 1.7 * px));
      const s = stipple(u, v) - 0.5;
      a += s * 0.016 - joint * 0.05;
      albedo[y * N + x] = a;
      height[y * N + x] = s * 0.9 - joint * 1.2;
    }
  }
  // Hairline cracks: a few wandering lines, wrapped round the tile.
  for (let k = 0; k < 4; k += 1) {
    let cx = rnd() * N;
    let cy = rnd() * N;
    let dir = rnd() * Math.PI * 2;
    const steps = Math.round((40 + rnd() * 110) * px);
    for (let i = 0; i < steps; i += 1) {
      dir += (rnd() - 0.5) * 0.7;
      cx += Math.cos(dir) * 1.4;
      cy += Math.sin(dir) * 1.4;
      const ix = ((Math.round(cx) % N) + N) % N;
      const iy = ((Math.round(cy) % N) + N) % N;
      const fade = Math.min(1, i / 12, (steps - i) / 12);
      albedo[iy * N + ix] -= 0.05 * fade;
      height[iy * N + ix] -= 0.8 * fade;
    }
  }
  const mapC = document.createElement('canvas');
  const norC = document.createElement('canvas');
  mapC.width = mapC.height = norC.width = norC.height = N;
  const mg = mapC.getContext('2d')!;
  const ng = norC.getContext('2d')!;
  const md = mg.createImageData(N, N);
  const nd = ng.createImageData(N, N);
  const h = (x: number, y: number) => height[(((y % N) + N) % N) * N + (((x % N) + N) % N)];
  for (let y = 0; y < N; y += 1) {
    for (let x = 0; x < N; x += 1) {
      const i = (y * N + x) * 4;
      const a = albedo[y * N + x];
      // Warm off-white paint.
      md.data[i] = Math.min(255, 240 * a);
      md.data[i + 1] = Math.min(255, 237 * a);
      md.data[i + 2] = Math.min(255, 229 * a);
      md.data[i + 3] = 255;
      // Tangent-space normal from the relief (the canvas's rows run down, its v up).
      const dx = (h(x + 1, y) - h(x - 1, y)) * 0.5;
      const dy = (h(x, y - 1) - h(x, y + 1)) * 0.5;
      const k = 0.55;
      const l = Math.hypot(dx * k, dy * k, 1);
      nd.data[i] = Math.round((-dx * k / l * 0.5 + 0.5) * 255);
      nd.data[i + 1] = Math.round((-dy * k / l * 0.5 + 0.5) * 255);
      nd.data[i + 2] = Math.round((1 / l * 0.5 + 0.5) * 255);
      nd.data[i + 3] = 255;
    }
  }
  mg.putImageData(md, 0, 0);
  ng.putImageData(nd, 0, 0);
  const tex = (c: HTMLCanvasElement, srgb: boolean) => {
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    if (srgb) t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 8;
    return t;
  };
  return { map: tex(mapC, true), normalMap: tex(norC, false) };
}

function canvasTex(w: number, h: number, draw: (x: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d', { willReadFrequently: true })!);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function booksTexture(): THREE.CanvasTexture {
  // Five shelves of spines, top to bottom.
  const r = seeded(77);
  const cols = ['#7a1f1f', '#1f3f7a', '#2f5d2a', '#7a5a1f', '#3a2a5a', '#b8a27a', '#1c1c1c', '#8a3a12', '#2a6a6a', '#d8cfb8'];
  return canvasTex(256, 256, (x) => {
    x.fillStyle = '#3e2a1a';
    x.fillRect(0, 0, 256, 256);
    for (let s = 0; s < 5; s += 1) {
      const top = s * 51 + 4;
      let px = 2;
      while (px < 252) {
        const w = 4 + Math.floor(r() * 7);
        const h = 34 + Math.floor(r() * 12);
        x.fillStyle = cols[Math.floor(r() * cols.length)];
        x.fillRect(px, top + 45 - h, Math.min(w, 254 - px), h);
        x.fillStyle = 'rgba(255,255,255,0.18)';
        x.fillRect(px + 1, top + 45 - h + 6, Math.max(1, w - 3), 2);
        px += w + (r() < 0.08 ? 6 : 1);
      }
      x.fillStyle = '#5a3b24';
      x.fillRect(0, top + 45, 256, 6);
    }
  });
}

/** A campus canteen's menu chalked on a blackboard in a wooden frame: what's on, and the price in rupees. */
function menuTexture(): THREE.CanvasTexture {
  const r = seeded(29);
  const W = 512;
  const H = 288;
  return canvasTex(W, H, (x) => {
    x.fillStyle = '#20262a';
    x.fillRect(0, 0, W, H);
    // Old chalk wiped off, in smudges.
    for (let i = 0; i < 60; i += 1) {
      x.fillStyle = `rgba(230,230,220,${0.02 + r() * 0.04})`;
      x.fillRect(r() * W, r() * H, 40 + r() * 120, 8 + r() * 24);
    }
    const chalk = (s: string, px: number, py: number, size: number, color = 'rgba(245,243,232,0.92)', align: CanvasTextAlign = 'left') => {
      x.font = `600 ${size}px "Segoe Print", "Bradley Hand", "Chalkboard SE", "Comic Sans MS", cursive`;
      x.textAlign = align;
      x.fillStyle = color;
      x.fillText(s, px, py);
    };
    chalk('CANTEEN MENU', W / 2, 46, 34, 'rgba(250,214,120,0.95)', 'center');
    x.strokeStyle = 'rgba(245,243,232,0.6)';
    x.lineWidth = 2;
    x.beginPath();
    x.moveTo(120, 60);
    x.lineTo(W - 120, 60);
    x.stroke();
    const items: [string, string][] = [
      ['Chiya', '20'], ['Black coffee', '35'], ['Samosa', '25'], ['Aloo chop', '25'], ['Sel roti', '30'],
      ['Chowmein', '90'], ['Momo (veg)', '100'], ['Momo (buff)', '130'], ['Thukpa', '110'], ['Dal bhat set', '150'],
    ];
    items.forEach(([name, price], i) => {
      const col = i < 5 ? 0 : 1;
      const row = i % 5;
      const px = 34 + col * 244;
      const py = 98 + row * 38;
      chalk(name, px, py, 21);
      chalk(`Rs ${price}`, px + 214, py, 21, 'rgba(245,243,232,0.92)', 'right');
    });
    x.textAlign = 'left';
    // The frame.
    x.strokeStyle = '#7a5434';
    x.lineWidth = 14;
    x.strokeRect(0, 0, W, H);
  });
}

function chalkTexture(): THREE.CanvasTexture {
  const r = seeded(11);
  return canvasTex(256, 128, (x) => {
    x.fillStyle = '#2c4636';
    x.fillRect(0, 0, 256, 128);
    x.fillStyle = 'rgba(255,255,255,0.05)';
    for (let i = 0; i < 40; i += 1) x.fillRect(r() * 256, r() * 128, 30 + r() * 60, 6 + r() * 14);
    x.strokeStyle = 'rgba(240,240,230,0.75)';
    x.lineWidth = 2;
    x.font = '16px "Segoe UI", Arial, sans-serif';
    x.fillStyle = 'rgba(240,240,230,0.8)';
    x.fillText('V = I × R', 20, 34);
    x.fillText('∫ f(x) dx', 20, 62);
    x.beginPath();
    x.moveTo(150, 90);
    x.lineTo(190, 30);
    x.lineTo(230, 90);
    x.closePath();
    x.stroke();
    x.strokeStyle = '#8a6a4a';
    x.lineWidth = 6;
    x.strokeRect(0, 0, 256, 128);
  });
}
