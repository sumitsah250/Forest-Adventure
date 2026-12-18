// Walk-in buildings. Every campus building with a use (interiors/program.ts) is built
// from its mapped footprint so the outside matches the real building and the inside fits it:
//
//  - The footprint is turned into the building's own frame (its walls run along u and v,
//    v the long way) and rasterised on a 0.5 m grid.
//  - Layouts: 'corridor' (a corridor down the long axis with rooms either side, or along one
//    side when the building is narrow, or rooms opening into each other when narrower still),
//    'hall' (one open hall, e.g. a workshop, with small rooms partitioned off its far end) and
//    'single' (one room). Rooms split at the footprint's own corners, so they follow its wings.
//  - The main door is on the wall that faces the nearest path (or where mapped steps meet it);
//    if it opens into a room, that room becomes the entrance hall. Long corridors get a back door.
//  - A switchback stair in a room-sized well links the floors of multi-storey buildings.
//  - A bridge to another building (PlanOpts.upperDoors) gets a doorway in the outside wall of its
//    floor, clear of partitions and of the stair well, kept clear of furniture like any door.
//  - Every room gets a doorway (to the corridor, or to the room nearer the entrance), a sign,
//    lights and furniture for its use (interiors/work.ts, study.ts, living.ts).
//
// The shell (walls with real windows, floors, ceilings, their colliders) is built at load for
// every building. The contents (partitions, stairs, furniture, signs) are built when the camera
// comes within NEAR metres and dropped beyond FAR, one building per frame, so the whole campus
// can be walk-in without the memory of all of it at once.

import * as THREE from 'three';
import type { GeoBuilder } from '../render/geoBuilder.ts';
import type { PhysicsWorld } from '../physics/physics.ts';
import { DATA, glowSeed, pointInPoly, polyArea, type BuildingData, type Pt } from './geo.ts';
import type { CampusGround } from './ground.ts';
import { Batch, CEILING_TILE, FLOOR_REPEAT, allInteriorMaterials, litIndoors, palette, seeded, type Kit, type Mat, type Room, type Side } from './interiors/kit.ts';
import { furnishRoom, selfLit } from './interiors/furnish.ts';
import { storyMaterial } from './interiors/storyTex.ts';
import { PROP_FRONT, PropSet, hasProp, placeAt, type PropPlacement } from './propModels.ts';
import type { Layout, Program, RoomSpec } from './interiors/program.ts';

const CELL = 0.5;
const SLAB = 0.22;
const EXT = 0.25;
const INT = 0.14;
const DOOR_H = 2.1;
const RISE = 0.18;
const TREAD = 0.28;
/** The glass area of world.ts facadeTexture() in one bay and storey (u across, v up; the canvas is flipped). */
const WIN_U0 = 52 / 256;
const WIN_U1 = 204 / 256;
const WIN_V0 = 1 - 172 / 256;
const WIN_V1 = 1 - 54 / 256;
/** Contents are built inside NEAR metres of a building and dropped beyond FAR. */
const NEAR = 60;
const FAR = 90;
/** Built contents are drawn only within VIEW metres (through windows, further detail isn't worth the draw calls). */
const VIEW = 45;
/** Time per frame spent building contents (ms); a building takes a few frames, well inside NEAR - VIEW. */
const BUDGET_MS = 2.5;
/** Keep this clear in front of every doorway (m). */
const DOOR_CLEAR = 1.0;

type Collider = ReturnType<PhysicsWorld['addBox']>;

// ==================================================================== story rooms

/**
 * A room a story furnishes its own way (interiors/sets.ts): the building's name as the plan has it (its mapped name,
 * or its program's display name for an unnamed one), the room's generated name and floor, the template (`kind`, `sub`)
 * and the name on its door sign. Story rooms also get door leaves that swing open for whoever walks up to them.
 */
export interface RoomSet { building: string; room: string; floor?: number; kind: string; sub?: string; label?: string; near?: [number, number] }

let ROOM_SETS: RoomSet[] = [];

/** The story's rooms (main sets them before any contents are built; an empty list for stories without any). */
export function setRoomSets(list: RoomSet[]): void {
  ROOM_SETS = list;
}

/**
 * The story's set for a room (by its building's and its own name and floor; `near`, when the set gives one, picks
 * between rooms of the same names: several unnamed hostels are each "Boys Hostel" with a "Common Room").
 */
const setFor = (building: string, room: string, floor: number, x: number, z: number): RoomSet | undefined =>
  ROOM_SETS.find((s) => s.building === building && s.room === room && (s.floor ?? 0) === floor && (!s.near || Math.hypot(s.near[0] - x, s.near[1] - z) < 4));

/** The room of that name and floor in a plan (the one within 4 m of `near` when given). */
function roomOf(p: InteriorPlan, name: string, floor: number, near?: [number, number]): PRoom | undefined {
  return p.rooms.find((q) => q.spec.name === name && q.floor === floor && (!near || Math.hypot(roomMid(p, q)[0] - near[0], roomMid(p, q)[1] - near[1]) < 4));
}

/** A room's middle in world coordinates (what `near` is measured to). */
function roomMid(p: { F: { w: (u: number, v: number) => [number, number] } }, r: { rect: Rect }): [number, number] {
  return p.F.w((r.rect.u0 + r.rect.u1) / 2, (r.rect.v0 + r.rect.v1) / 2);
}

/** A named spot in a story room (Kit.mark): world position (y on the floor, plus the mark's own height) and facing. */
export interface StageMark { x: number; y: number; z: number; facing: number }

/** Marks by room ("building|room|floor"), kept when a building's contents are dropped (they come back the same). */
const MARKS = new Map<string, Map<string, StageMark>>();
const roomKey = (building: string, room: string, floor: number, x: number, z: number) => `${building}|${room}|${floor}|${Math.round(x)},${Math.round(z)}`;

/** One door leaf of a story room: a pivot at its hinge, its angle easing toward open or shut. */
interface Leaf { pivot: THREE.Object3D; base: number; x: number; z: number; y: number; nx: number; nz: number; ang: number; want: number; sgn: number }

const POSTER_GEO = new THREE.PlaneGeometry(1, 1);
/** The palette's materials by name (furnishers' boxes are checked against it). */
const PALETTE_KEYS: Record<string, unknown> = new Proxy({}, { has: (_t, k) => typeof k === 'string' && k in palette() });

export interface RoofInfo {
  pitched: boolean;
  gable?: boolean;
  rise?: number;
  rect?: { cx: number; cz: number; angle: number; hl: number; hw: number };
  /** Ridge offset across the rectangle (m, as in world.ts hipRoof). */
  ridgeV?: number;
}

export interface PlanOpts {
  levels: number;
  storeyH: number;
  bay: number;
  roof: RoofInfo;
  /** Lower is better: how good a spot just outside a wall is for the main door (world x, z). */
  scoreOut: (x: number, z: number) => number;
  /** Doorways out onto bridges: where a bridge meets this building's wall (world x, z) and on which floor (1 = first floor). */
  upperDoors?: { x: number; z: number; floor: number; w?: number }[];
  /** Where the main door really is (world x, z): the possible doorway nearest it wins. */
  door?: Pt;
  /** How high the ground floor stands over the building's platform (m; default 0.45). */
  plinth?: number;
}

export interface DoorSpot {
  x: number;
  z: number;
  y: number;
  facing: number;
  doorX: number;
  doorZ: number;
  /** A room's own street door (the cafeteria's): its signboard text. */
  label?: string;
}

export interface EnterableBuild {
  floor: number;
  top: number;
  /** Outside the main doorway (where people wait), facing out; door centre on the wall. */
  entrance: DoorSpot;
  /** Other outside doors (a long corridor's far end). */
  extra: DoorSpot[];
  /** Every opening in the outside walls as built, ends on the wall line (world x, z) and height band: for dressing a facade round them. */
  openings: { windows: WallOpening[]; doors: WallOpening[]; storeyH: number };
}

/** An opening in an outside wall: its two ends on the wall line (world x, z), its sill and head (world y). */
export interface WallOpening { a: Pt; b: Pt; y0: number; y1: number }

interface Frame {
  w: (u: number, v: number) => [number, number];
  l: (x: number, z: number) => [number, number];
  /** World direction of a local direction. */
  dir: (du: number, dv: number) => [number, number];
}

interface Rect { u0: number; u1: number; v0: number; v1: number }

interface PRoom {
  id: number;
  floor: number;
  spec: RoomSpec;
  rect: Rect;
  doors: { u: number; v: number }[];
  front: Side;
  /** Sign position (on the corridor side of its door) or null. */
  sign: { u: number; v: number; nu: number; nv: number } | null;
}

/** A doorway in a partition: wall along `axis` on grid line `line`, spanning cells [a, b). */
interface IDoor { floor: number; axis: 'u' | 'v'; line: number; a: number; b: number; room: number; other: number }

/** A doorway in the outside wall: on the ground floor (front and back doors) or onto a bridge (`floor` > 0). */
interface XDoor { edge: number; t: number; w: number; h: number; lu: number; lv: number; probe: [number, number]; floor: number; label?: string }

export interface InteriorPlan {
  b: BuildingData;
  prog: Program;
  name: string;
  pts: Pt[];
  F: Frame;
  ry: number;
  nu: number;
  nv: number;
  inside: Uint8Array;
  layout: Layout;
  levels: number;
  H: number;
  bay: number;
  F0: number;
  top: number;
  y0: number;
  openRoof: boolean;
  roof: RoofInfo;
  ids: Int16Array[];
  rooms: PRoom[];
  doors: IDoor[];
  xdoors: XDoor[];
  stair: { side: number; sU0: number; sU1: number; sV0: number; sV1: number; vS: number; holeV1: number; steps: number; flightRun: number } | null;
  corridor: [number, number] | null;
  cx: number;
  cz: number;
  radius: number;
  seed: number;
}

// ==================================================================== plan

export function planEnterable(b: BuildingData, ground: CampusGround, prog: Program, o: PlanOpts): InteriorPlan | null {
  let pts = b.pts.slice();
  if (pts.length < 3) return null;
  if (polyArea(pts) < 0) pts = pts.reverse();
  const area = polyArea(pts);
  if (area < 5) return null;

  // ---------------------------------------------------------------- frame
  const hist = new Map<number, number>();
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const c = pts[(i + 1) % pts.length];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    let ang = Math.atan2(c[1] - a[1], c[0] - a[0]);
    ang = ((ang % (Math.PI / 2)) + Math.PI / 2) % (Math.PI / 2);
    const k = Math.round((ang * 180) / Math.PI) % 90;
    hist.set(k, (hist.get(k) ?? 0) + len);
  }
  let th = (([...hist.entries()].sort((p, q) => q[1] - p[1])[0][0]) * Math.PI) / 180;
  const extent = (t: number) => {
    const c = Math.cos(t);
    const s = Math.sin(t);
    const us = pts.map(([x, z]) => x * c + z * s);
    const vs = pts.map(([x, z]) => -x * s + z * c);
    return { du: Math.max(...us) - Math.min(...us), dv: Math.max(...vs) - Math.min(...vs), mu: Math.min(...us), mv: Math.min(...vs) };
  };
  if (extent(th).du > extent(th).dv) th += Math.PI / 2;
  const ex = extent(th);
  const c = Math.cos(th);
  const s = Math.sin(th);
  const F: Frame = {
    w: (u, v) => [(u + ex.mu) * c - (v + ex.mv) * s, (u + ex.mu) * s + (v + ex.mv) * c],
    l: (x, z) => [x * c + z * s - ex.mu, -x * s + z * c - ex.mv],
    dir: (du, dv) => [du * c - dv * s, du * s + dv * c],
  };
  const ry = -th;
  const lpts: Pt[] = pts.map(([x, z]) => F.l(x, z));

  // ---------------------------------------------------------------- grid
  const nu = Math.ceil(ex.du / CELL) + 1;
  const nv = Math.ceil(ex.dv / CELL) + 1;
  // Cells whose centre is inside (scanline fill), and cells within 0.55 m of a wall line.
  const inside = new Uint8Array(nu * nv);
  for (let j = 0; j < nv; j += 1) {
    const v = (j + 0.5) * CELL;
    const xs: number[] = [];
    for (let k = 0; k < lpts.length; k += 1) {
      const a = lpts[k];
      const q = lpts[(k + 1) % lpts.length];
      if ((a[1] > v) !== (q[1] > v)) xs.push(a[0] + ((v - a[1]) * (q[0] - a[0])) / (q[1] - a[1]));
    }
    xs.sort((p, q) => p - q);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const i0 = Math.max(0, Math.ceil(xs[k] / CELL - 0.5));
      const i1 = Math.min(nu - 1, Math.floor(xs[k + 1] / CELL - 0.5));
      for (let i = i0; i <= i1; i += 1) inside[j * nu + i] = 1;
    }
  }
  const nearWall = new Uint8Array(nu * nv);
  for (let k = 0; k < lpts.length; k += 1) {
    const a = lpts[k];
    const q = lpts[(k + 1) % lpts.length];
    const ia = Math.max(0, Math.floor(Math.min(a[0], q[0]) / CELL) - 2);
    const ib = Math.min(nu - 1, Math.floor(Math.max(a[0], q[0]) / CELL) + 2);
    const ja = Math.max(0, Math.floor(Math.min(a[1], q[1]) / CELL) - 2);
    const jb = Math.min(nv - 1, Math.floor(Math.max(a[1], q[1]) / CELL) + 2);
    for (let j = ja; j <= jb; j += 1) for (let i = ia; i <= ib; i += 1) {
      if (!nearWall[j * nu + i] && segDist((i + 0.5) * CELL, (j + 0.5) * CELL, a, q) < 0.45) nearWall[j * nu + i] = 1;
    }
  }
  const isIn = (i: number, j: number) => i >= 0 && j >= 0 && i < nu && j < nv && inside[j * nu + i] === 1;

  // ---------------------------------------------------------------- levels
  const levels = Math.max(1, o.levels);
  const H = o.storeyH;
  let gmin = Infinity;
  for (const [x, z] of pts) gmin = Math.min(gmin, ground.heightAt(x, z));
  let pad = ground.padLevel(b) ?? gmin;
  // Buildings joined by a bridge stand their floors level: on the higher of their platforms.
  for (const ref of b.floorWith ?? []) {
    const o = DATA.buildings.find((x) => x.ref === ref);
    const op = o ? ground.padLevel(o) : undefined;
    if (op !== undefined) pad = Math.max(pad, op);
  }
  const F0 = pad + (o.plinth ?? 0.45);
  const top = F0 + levels * H;
  const y0 = Math.min(gmin, pad) - 0.6;

  let layout: Layout = prog.layout;
  if (layout !== 'corridor' && levels > 1) layout = 'corridor';
  if (layout === 'corridor' && levels === 1 && (area < 40 || ex.du < 4.2)) layout = 'single';
  const openRoof = o.roof.pitched && layout !== 'corridor';

  // Main body: columns inside for most of the length.
  const rowsIn = new Array(nv).fill(0).map((_, j) => inside.subarray(j * nu, (j + 1) * nu).some((x) => x)).filter(Boolean).length;
  const colCount = new Array(nu).fill(0).map((_, i) => {
    let k = 0;
    for (let j = 0; j < nv; j += 1) k += inside[j * nu + i];
    return k;
  });
  const bodyCols = colCount.map((k, i) => (k >= rowsIn * 0.8 ? i : -1)).filter((i) => i >= 0);
  const b0 = bodyCols.length ? bodyCols[0] : 0;
  const b1 = bodyCols.length ? bodyCols[bodyCols.length - 1] + 1 : nu;

  // ---------------------------------------------------------------- corridor and room slots
  let c0 = 0;
  let c1 = 0;
  if (layout === 'corridor') {
    const W = (b1 - b0) * CELL;
    if (W >= prog.corridor + 2 * 2.7) {
      const half = Math.round(prog.corridor / CELL / 2);
      const mid = Math.round((b0 + b1) / 2);
      c0 = mid - half;
      c1 = mid + half;
    } else if (W >= 1.5 + 2.7) {
      c0 = b0;
      c1 = b0 + 3;
    } else {
      c0 = b0;
      c1 = b0;
    }
  }
  const segs: [number, number][] = [];
  {
    const vy = [...new Set(lpts.map((p) => Math.round(p[1] / CELL)))].sort((p, q) => p - q);
    const cuts: number[] = [];
    const minGap = Math.max(4, Math.round((prog.roomLen * 0.55) / CELL));
    for (const y of vy) if (!cuts.length || y - cuts[cuts.length - 1] >= minGap) cuts.push(y);
    if (cuts.length < 2) cuts.push(nv - 1);
    if (cuts[cuts.length - 1] < nv - 1) cuts[cuts.length - 1] = nv - 1;
    if (cuts[0] > 0) cuts[0] = 0;
    for (let k = 0; k < cuts.length - 1; k += 1) {
      const a = cuts[k];
      const z = cuts[k + 1];
      const parts = Math.max(1, Math.round(((z - a) * CELL) / prog.roomLen));
      for (let p = 0; p < parts; p += 1) segs.push([Math.round(a + ((z - a) * p) / parts), Math.round(a + ((z - a) * (p + 1)) / parts)]);
    }
  }
  const segOf = new Int16Array(nv).fill(-1);
  segs.forEach(([a, z], k) => {
    for (let j = a; j < z; j += 1) segOf[j] = k;
  });
  if (segs.length) for (let j = segs[segs.length - 1][1]; j < nv; j += 1) segOf[j] = segs.length - 1;
  const keyAt = (i: number, j: number): string | null => {
    if (layout !== 'corridor') return null;
    if (i >= c0 && i < c1) return null;
    const seg = segOf[j];
    if (seg < 0) return null;
    return `${i < c0 ? -1 : 1}:${seg}`;
  };
  const roomKeys: string[] = [];
  for (const side of [-1, 1]) for (let k = 0; k < segs.length; k += 1) roomKeys.push(`${side}:${k}`);

  // ---------------------------------------------------------------- stairs
  const steps = Math.round(H / 2 / RISE);
  const flightRun = steps * TREAD;
  let stair: InteriorPlan['stair'] = null;
  // Where bridges meet the walls (local u, v): the stair well keeps clear of them.
  const bridgeAt = (o.upperDoors ?? []).map((d) => F.l(d.x, d.z));
  const stairKeys = new Set<string>();
  if (layout === 'corridor' && levels > 1) {
    const need = flightRun + 2.6;
    let best: { side: number; k0: number; k1: number; iu0: number; iu1: number; score: number } | null = null;
    for (let k0 = 0; k0 < segs.length; k0 += 1) {
      for (const span of [0, 1]) {
        const k1 = k0 + span;
        if (k1 >= segs.length) continue;
        for (const side of [-1, 1]) {
          const iu0 = side < 0 ? b0 : c1;
          const iu1 = side < 0 ? c0 : b1;
          if ((iu1 - iu0) * CELL < 2.6) continue;
          const jv0 = segs[k0][0];
          const jv1 = segs[k1][1];
          if ((jv1 - jv0) * CELL < need) continue;
          let ok = true;
          for (let j = jv0; j < jv1 && ok; j += 1) for (let i = iu0; i < iu1 && ok; i += 1) if (!isIn(i, j)) ok = false;
          if (!ok) continue;
          let score = Math.abs((jv0 + jv1) / 2 - nv / 2) * CELL + span * 4;
          if (bridgeAt.some(([bu, bv]) => bu > iu0 * CELL - 1.6 && bu < iu1 * CELL + 1.6 && bv > jv0 * CELL - 1.6 && bv < jv1 * CELL + 1.6)) score += 100;
          if (!best || score < best.score) best = { side, k0, k1, iu0, iu1, score };
        }
      }
    }
    if (best) {
      for (let k = best.k0; k <= best.k1; k += 1) stairKeys.add(`${best.side}:${k}`);
      const sV0 = segs[best.k0][0] * CELL;
      const sV1 = segs[best.k1][1] * CELL;
      const vS = sV0 + 1.0;
      stair = { side: best.side, sU0: best.iu0 * CELL, sU1: best.iu1 * CELL, sV0, sV1, vS, holeV1: Math.min(sV1 - 0.2, vS + flightRun + 1.5), steps, flightRun };
    }
  }

  // ---------------------------------------------------------------- rooms named by mapped points
  const alias = new Map<string, string>();
  const poiKey = new Map<string, RoomSpec>();
  /** Where each mapped point is (plan u, v), by its room's key. */
  const poiAt = new Map<string, [number, number]>();
  if (layout === 'corridor') {
    for (const p of prog.pois) {
      const [pu, pv] = F.l(p.x, p.z);
      let key: string | null = null;
      let bd = Infinity;
      for (let j = 0; j < nv; j += 1) {
        for (let i = 0; i < nu; i += 1) {
          if (!isIn(i, j)) continue;
          const k = keyAt(i, j);
          if (!k || stairKeys.has(k) || poiKey.has(k)) continue;
          const d = Math.hypot((i + 0.5) * CELL - pu, (j + 0.5) * CELL - pv);
          if (d < bd && d < 8) {
            bd = d;
            key = k;
          }
        }
      }
      if (!key) continue;
      poiKey.set(key, p.spec);
      poiAt.set(key, [pu, pv]);
      if (p.spec.big) {
        const [side, seg] = key.split(':').map(Number);
        for (const n of [seg + 1, seg - 1]) {
          const nk = `${side}:${n}`;
          if (n < 0 || n >= segs.length || stairKeys.has(nk) || poiKey.has(nk) || alias.has(nk)) continue;
          alias.set(nk, key);
          break;
        }
      }
    }
  }

  const floorIds = (f: number, lobbyKey: string) => {
    const id = new Int16Array(nu * nv).fill(-1);
    for (let j = 0; j < nv; j += 1) {
      for (let i = 0; i < nu; i += 1) {
        if (!inside[j * nu + i]) continue;
        let k = keyAt(i, j);
        if (!k) {
          id[j * nu + i] = 0;
          continue;
        }
        k = (f === 0 ? alias.get(k) : undefined) ?? k;
        id[j * nu + i] = stairKeys.has(k) || (f === 0 && k === lobbyKey) ? 0 : roomKeys.indexOf(k) + 1;
      }
    }
    return id;
  };

  // ---------------------------------------------------------------- outside doors
  const ids0 = floorIds(0, '');
  const inStair = (u: number, v: number) => !!stair && u > stair.sU0 - 0.5 && u < stair.sU1 + 0.5 && v > stair.sV0 && v < stair.sV1;
  const cands: { x: XDoor; score: number; hint: number; id: number; key: string | null }[] = [];
  const mkDoors = (w: number, h: number) => {
    const out: { x: XDoor; score: number; hint: number; id: number; key: string | null }[] = [];
    for (let i = 0; i < lpts.length; i += 1) {
      const p = lpts[i];
      const q = lpts[(i + 1) % lpts.length];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]);
      if (len < w + 0.7) continue;
      const du = (q[0] - p[0]) / len;
      const dv = (q[1] - p[1]) / len;
      let inU = -dv;
      let inV = du;
      const mu = (p[0] + q[0]) / 2;
      const mv = (p[1] + q[1]) / 2;
      if (!pointInPoly(mu + inU * 0.4, mv + inV * 0.4, lpts)) {
        inU = -inU;
        inV = -inV;
      }
      const span = len - w - 0.6;
      const n = Math.max(1, Math.floor(span / 3) + 1);
      for (let sI = 0; sI < n; sI += 1) {
        const at = w / 2 + 0.3 + (n === 1 ? span / 2 : (span * sI) / (n - 1));
        const t = at / len;
        const pu = p[0] + du * at;
        const pv = p[1] + dv * at;
        const probe: [number, number] = [pu + inU * 0.6, pv + inV * 0.6];
        const ci = Math.floor(probe[0] / CELL);
        const cj = Math.floor(probe[1] / CELL);
        if (!isIn(ci, cj)) continue;
        // Both jambs must open onto floor too.
        let ok = true;
        for (const sd of [-1, 1]) {
          const ju = pu + du * sd * (w / 2 - 0.1) + inU * 0.6;
          const jv = pv + dv * sd * (w / 2 - 0.1) + inV * 0.6;
          if (!pointInPoly(ju, jv, lpts)) ok = false;
        }
        if (!ok) continue;
        const id = ids0[cj * nu + ci];
        // The whole doorway opens into one space for the first 1.2 m (no partition meets it).
        for (const sd of [-1, -0.5, 0, 0.5, 1]) {
          for (const dep of [0.35, 0.8, 1.25]) {
            const qu = pu + du * sd * (w / 2 - 0.12) + inU * dep;
            const qv = pv + dv * sd * (w / 2 - 0.12) + inV * dep;
            if (cellId(ids0, nu, nv, qu, qv) !== id) ok = false;
          }
        }
        if (!ok) continue;
        const key = keyAt(ci, cj);
        const [ox, oz] = F.w(pu - inU * 3, pv - inV * 3);
        let score = o.scoreOut(ox, oz) - Math.min(len, 12) * 0.15 + Math.abs(t - 0.5) * len * 0.04;
        // The real main door's place, when given, outweighs the rest (for the main door, not a back door).
        let hint = 0;
        if (o.door) {
          const [dx, dz] = F.w(pu, pv);
          hint = Math.hypot(dx - o.door[0], dz - o.door[1]) * 10;
        }
        // Into a room: it becomes the entrance hall, unless it is a named room (then it keeps its door).
        if (id > 0) score += key && poiKey.has(alias.get(key) ?? key) ? 1 : 2.5;
        if (inStair(probe[0], probe[1])) score += 20;
        out.push({ x: { edge: i, t, w, h, lu: pu, lv: pv, probe, floor: 0 }, score, hint, id, key });
      }
    }
    return out;
  };
  const doorH = Math.max(2.1, Math.min(prog.doorH, H - 0.35));
  cands.push(...mkDoors(prog.doorW, doorH));
  if (!cands.length) cands.push(...mkDoors(1.0, Math.max(2.0, Math.min(2.2, H - 0.3))));
  if (!cands.length) return null;
  cands.sort((p, q) => p.score + p.hint - (q.score + q.hint));
  const main = cands[0];
  const xdoors: XDoor[] = [main.x];
  const mainKey = main.key ? (alias.get(main.key) ?? main.key) : '';
  const lobbyKey = layout === 'corridor' && main.id > 0 && mainKey && !poiKey.has(mainKey) ? mainKey : '';
  if (prog.backDoor && layout === 'corridor' && ex.dv >= 24) {
    const back = mkDoors(1.6, Math.max(2.1, Math.min(2.4, H - 0.35)))
      .filter((d) => d.id === 0 && !inStair(d.x.probe[0], d.x.probe[1]) && Math.hypot(d.x.lu - main.x.lu, d.x.lv - main.x.lv) > 15 && d.x.edge !== main.x.edge && d.score < main.score + 25)
      .sort((p, q) => p.score - q.score)[0];
    if (back) xdoors.push(back.x);
  }
  // A mapped room with a street door of its own (the cafeteria, walked into from its tables outside): a doorway that
  // opens straight into it, near its point, with open ground in front (room for the tables and their shelter, not a
  // notch between two wings), unless a door already opens into it.
  /** How much of the ground in front of a doorway (up to 9 m out, 6 m to either side) is the building's own. */
  const hemmed = (d: XDoor) => {
    const p = lpts[d.edge];
    const q = lpts[(d.edge + 1) % lpts.length];
    const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    const du = (q[0] - p[0]) / len;
    const dv = (q[1] - p[1]) / len;
    let outU = dv;
    let outV = -du;
    if (pointInPoly(d.lu + outU * 0.4, d.lv + outV * 0.4, lpts)) {
      outU = -outU;
      outV = -outV;
    }
    let n = 0;
    for (const out of [3, 6, 9]) for (const lat of [-6, -3, 0, 3, 6]) if (pointInPoly(d.lu + outU * out + du * lat, d.lv + outV * out + dv * lat, lpts)) n += 1;
    return n;
  };
  for (const [key, spec] of poiKey) {
    const at = poiAt.get(key);
    if (!spec.door || !at) continue;
    const intoIt = (c: (typeof cands)[number]) => !!c.key && (alias.get(c.key) ?? c.key) === key;
    if (xdoors.some((x) => cands.some((c) => c.x === x && intoIt(c)))) continue;
    const own = cands
      .filter((c) => intoIt(c) && !inStair(c.x.probe[0], c.x.probe[1]) && !xdoors.some((x) => x.edge === c.x.edge && Math.hypot(x.lu - c.x.lu, x.lv - c.x.lv) < c.x.w + 1))
      .map((c) => ({ c, cost: Math.hypot(c.x.lu - at[0], c.x.lv - at[1]) + 4 * hemmed(c.x) }))
      .sort((p, q) => p.cost - q.cost)[0]?.c;
    if (own) xdoors.push({ ...own.x, label: spec.door });
  }

  // ---------------------------------------------------------------- per-floor ids
  const ids: Int16Array[] = [];
  for (let f = 0; f < levels; f += 1) ids.push(floorIds(f, lobbyKey));
  // A hall's far end: an office and a store partitioned off, away from the main door.
  if (layout === 'hall' && prog.endRooms?.length && ex.dv >= 14) {
    const id = ids[0];
    let jMin = nv;
    let jMax = -1;
    for (let j = 0; j < nv; j += 1) for (let i = 0; i < nu; i += 1) if (inside[j * nu + i]) {
      jMin = Math.min(jMin, j);
      jMax = Math.max(jMax, j);
    }
    const depth = 7;
    const far = main.x.lv < ex.dv / 2;
    const ja = far ? jMax + 1 - depth : jMin;
    const jb = far ? jMax + 1 : jMin + depth;
    const pj = Math.floor(main.x.probe[1] / CELL);
    if (pj < ja - 2 || pj >= jb + 2) {
      let iMin = nu;
      let iMax = -1;
      for (let j = ja; j < jb; j += 1) for (let i = 0; i < nu; i += 1) if (isIn(i, j)) {
        iMin = Math.min(iMin, i);
        iMax = Math.max(iMax, i);
      }
      const two = prog.endRooms.length > 1 && (iMax - iMin + 1) * CELL >= 6;
      const split = Math.round((iMin + iMax + 1) / 2);
      for (let j = ja; j < jb; j += 1) for (let i = 0; i < nu; i += 1) if (isIn(i, j)) id[j * nu + i] = two && i >= split ? 2 : 1;
    }
  }
  // Slivers too small or narrow to be rooms (odd corners of the footprint) stay open.
  for (const id of ids) {
    const drop = new Set<number>();
    for (const [rid, bb] of boxesOf(id, nu, nv)) {
      if (rid <= 0) continue;
      const r = maxRect(bb, (i, j) => id[j * nu + i] === rid);
      if (!r || Math.min(r.i1 - r.i0, r.j1 - r.j0) * CELL < 1.8 || (r.i1 - r.i0) * (r.j1 - r.j0) < 14) drop.add(rid);
    }
    if (drop.size) for (let k = 0; k < id.length; k += 1) if (drop.has(id[k])) id[k] = 0;
  }

  // ---------------------------------------------------------------- doorways onto bridges
  for (const ud of o.upperDoors ?? []) {
    const f = ud.floor;
    if (f < 1 || f >= levels) continue;
    const [tu, tv] = F.l(ud.x, ud.z);
    // The wall nearest where the bridge meets the building.
    let edge = -1;
    let bestD = Infinity;
    let bestAt = 0;
    for (let i = 0; i < lpts.length; i += 1) {
      const pa = lpts[i];
      const pb = lpts[(i + 1) % lpts.length];
      const len = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
      if (len < 1e-6) continue;
      const at = Math.max(0, Math.min(len, ((tu - pa[0]) * (pb[0] - pa[0]) + (tv - pa[1]) * (pb[1] - pa[1])) / len));
      const d = Math.hypot(pa[0] + ((pb[0] - pa[0]) * at) / len - tu, pa[1] + ((pb[1] - pa[1]) * at) / len - tv);
      if (d < bestD) {
        bestD = d;
        edge = i;
        bestAt = at;
      }
    }
    if (edge < 0 || bestD > 1.5) continue;
    const pa = lpts[edge];
    const pb = lpts[(edge + 1) % lpts.length];
    const len = Math.hypot(pb[0] - pa[0], pb[1] - pa[1]);
    const du = (pb[0] - pa[0]) / len;
    const dv = (pb[1] - pa[1]) / len;
    let inU = -dv;
    let inV = du;
    if (!pointInPoly((pa[0] + pb[0]) / 2 + inU * 0.4, (pa[1] + pb[1]) / 2 + inV * 0.4, lpts)) {
      inU = -inU;
      inV = -inV;
    }
    const w = ud.w ?? 1.2;
    const h = Math.max(2.1, Math.min(2.2, H - 0.35));
    const idF = ids[f];
    const make = (at: number): XDoor => {
      const pu = pa[0] + du * at;
      const pv = pa[1] + dv * at;
      return { edge, t: at / len, w, h, lu: pu, lv: pv, probe: [pu + inU * 0.6, pv + inV * 0.6], floor: f };
    };
    // Along the wall within the bridge's width: one space behind the whole doorway, not the stair well,
    // and not overlapping another doorway in the same wall.
    let chosen: XDoor | null = null;
    for (const shift of [0, 0.25, -0.25, 0.5, -0.5, 0.75, -0.75]) {
      const at = bestAt + shift;
      if (at < w / 2 + 0.15 || at > len - w / 2 - 0.15) continue;
      const d = make(at);
      if (xdoors.some((x) => x.edge === edge && Math.abs(x.t - d.t) * len < (x.w + w) / 2 + 0.3)) continue;
      const id = cellId(idF, nu, nv, d.probe[0], d.probe[1]);
      if (id < 0 || inStair(d.probe[0], d.probe[1])) continue;
      let ok = true;
      for (const sd of [-1, -0.5, 0, 0.5, 1]) {
        for (const dep of [0.35, 0.8, 1.25]) {
          const qu = d.lu + du * sd * (w / 2 - 0.12) + inU * dep;
          const qv = d.lv + dv * sd * (w / 2 - 0.12) + inV * dep;
          if (cellId(idF, nu, nv, qu, qv) !== id || inStair(qu, qv)) ok = false;
        }
      }
      if (ok) {
        chosen = d;
        break;
      }
    }
    // Nothing quite clear: open it where the bridge is anyway (the space behind still has its own door).
    if (!chosen && bestAt > w / 2 + 0.15 && bestAt < len - w / 2 - 0.15) chosen = make(bestAt);
    if (chosen) xdoors.push(chosen);
  }

  // ---------------------------------------------------------------- doors between spaces
  const doors: IDoor[] = [];
  for (let f = 0; f < levels; f += 1) doors.push(...connect(ids[f], nu, nv, f));

  // ---------------------------------------------------------------- rooms
  const rooms: PRoom[] = [];
  const rectOf = (mask: (i: number, j: number) => boolean, bb: Box): Rect | null => {
    const r = maxRect(bb, (i, j) => mask(i, j) && !nearWall[j * nu + i]);
    const fb = r ?? maxRect(bb, mask);
    if (!fb) return null;
    const pad = r ? 0.09 : 0.35;
    return { u0: fb.i0 * CELL + pad, u1: fb.i1 * CELL - pad, v0: fb.j0 * CELL + pad, v1: fb.j1 * CELL - pad };
  };
  const doorCentre = (d: IDoor): { u: number; v: number } => (d.axis === 'v' ? { u: d.line * CELL, v: ((d.a + d.b) / 2) * CELL } : { u: ((d.a + d.b) / 2) * CELL, v: d.line * CELL });
  for (let f = 0; f < levels; f += 1) {
    const id = ids[f];
    const present = [...new Set(id)].filter((x) => x > 0).sort((p, q) => p - q);
    const specs = new Map<number, RoomSpec>();
    if (layout === 'corridor') {
      const free: number[] = [];
      for (const r of present) {
        const key = roomKeys[r - 1];
        const poi = f === 0 ? poiKey.get(key) : undefined;
        if (poi) specs.set(r, poi);
        else free.push(r);
      }
      const names = prog.rooms(f, free.length);
      free.forEach((r, k) => specs.set(r, names[k] ?? { name: `Room ${f}${String(k + 1).padStart(2, '0')}`, kind: 'office' }));
    } else {
      present.forEach((r, k) => specs.set(r, prog.endRooms?.[k] ?? { name: 'Store', kind: 'store' }));
    }
    // Each space's cell bounds, so the rectangle search stays local.
    const boxes = boxesOf(id, nu, nv);
    const add = (rid: number, spec: RoomSpec, mask: (i: number, j: number) => boolean, withXDoors: boolean) => {
      const bb = boxes.get(rid);
      const rect = bb ? rectOf(mask, bb) : null;
      if (!rect || rect.u1 - rect.u0 < 0.6 || rect.v1 - rect.v0 < 0.6) return;
      const ds: { u: number; v: number }[] = [];
      let sign: PRoom['sign'] = null;
      for (const d of doors) {
        if (d.floor !== f || (d.room !== rid && d.other !== rid)) continue;
        const cc = doorCentre(d);
        ds.push(cc);
        if (d.room === rid && d.other === 0 && rid > 0 && prog.signs) {
          // The sign faces the space on the other side of the door.
          const step = 0.3;
          let nu2 = 0;
          let nv2 = 0;
          if (d.axis === 'v') nu2 = cellId(id, nu, nv, cc.u + step, cc.v) === 0 ? 1 : -1;
          else nv2 = cellId(id, nu, nv, cc.u, cc.v + step) === 0 ? 1 : -1;
          sign = { u: cc.u, v: cc.v, nu: nu2, nv: nv2 };
        }
      }
      if (withXDoors) for (const x of xdoors) if (x.floor === f && mask(Math.floor(x.probe[0] / CELL), Math.floor(x.probe[1] / CELL))) ds.push({ u: x.lu, v: x.lv });
      rooms.push({ id: rid, floor: f, spec, rect, doors: ds, front: frontOf(rect, ds), sign });
    };
    for (const r of present) add(r, specs.get(r)!, (i, j) => cellId2(id, nu, nv, i, j) === r, true);
    if (layout !== 'corridor' && f === 0) {
      add(0, prog.hall ?? prog.rooms(0, 1)[0] ?? { name: 'Room', kind: 'office' }, (i, j) => cellId2(id, nu, nv, i, j) === 0, true);
    } else if (f === 0 && lobbyKey) {
      add(0, { name: 'Entrance Hall', kind: 'lobby' }, (i, j) => cellId2(id, nu, nv, i, j) === 0 && keyAt(i, j) === lobbyKey, true);
    }
  }

  const [cx, cz] = pts.reduce(([sx, sz], [x, z]) => [sx + x / pts.length, sz + z / pts.length], [0, 0]);
  const radius = Math.max(...pts.map(([x, z]) => Math.hypot(x - cx, z - cz)));
  return {
    b, prog, name: b.name ?? prog.display, pts, F, ry, nu, nv, inside, layout, levels, H, bay: o.bay, F0, top, y0, openRoof, roof: o.roof,
    ids, rooms, doors, xdoors, stair, corridor: layout === 'corridor' && c1 > c0 ? [c0 * CELL, c1 * CELL] : null,
    cx, cz, radius, seed: glowSeed(b),
  };
}

function cellId(id: Int16Array, nu: number, nv: number, u: number, v: number): number {
  return cellId2(id, nu, nv, Math.floor(u / CELL), Math.floor(v / CELL));
}
function cellId2(id: Int16Array, nu: number, nv: number, i: number, j: number): number {
  return i >= 0 && j >= 0 && i < nu && j < nv ? id[j * nu + i] : -1;
}

/** The wall of the rect farthest from its doors. */
function frontOf(r: Rect, doors: { u: number; v: number }[]): Side {
  if (!doors.length) return 'v0';
  const sides: [Side, number][] = [
    ['u0', Math.min(...doors.map((d) => Math.abs(d.u - r.u0)))],
    ['u1', Math.min(...doors.map((d) => Math.abs(d.u - r.u1)))],
    ['v0', Math.min(...doors.map((d) => Math.abs(d.v - r.v0)))],
    ['v1', Math.min(...doors.map((d) => Math.abs(d.v - r.v1)))],
  ];
  return sides.sort((p, q) => q[1] - p[1])[0][0];
}

interface Box { i0: number; i1: number; j0: number; j1: number }

/** Cell bounds of each space id. */
function boxesOf(id: Int16Array, nu: number, nv: number): Map<number, Box> {
  const boxes = new Map<number, Box>();
  for (let j = 0; j < nv; j += 1) for (let i = 0; i < nu; i += 1) {
    const x = id[j * nu + i];
    if (x < 0) continue;
    const bx = boxes.get(x);
    if (!bx) boxes.set(x, { i0: i, i1: i + 1, j0: j, j1: j + 1 });
    else {
      bx.i0 = Math.min(bx.i0, i);
      bx.i1 = Math.max(bx.i1, i + 1);
      bx.j0 = Math.min(bx.j0, j);
      bx.j1 = Math.max(bx.j1, j + 1);
    }
  }
  return boxes;
}

/** Largest axis-aligned rectangle of cells within `bb` where `ok` holds (cell index bounds, end exclusive). */
function maxRect(bb: Box, ok: (i: number, j: number) => boolean): Box | null {
  const nu = bb.i1 - bb.i0;
  const h = new Int32Array(nu);
  let best: Box | null = null;
  let bestA = 0;
  for (let j = bb.j0; j < bb.j1; j += 1) {
    for (let i = 0; i < nu; i += 1) h[i] = ok(bb.i0 + i, j) ? h[i] + 1 : 0;
    const stack: number[] = [];
    for (let i = 0; i <= nu; i += 1) {
      const hi = i < nu ? h[i] : 0;
      while (stack.length && h[stack[stack.length - 1]] >= hi) {
        const top = stack.pop()!;
        const height = h[top];
        const left = stack.length ? stack[stack.length - 1] + 1 : 0;
        const a = height * (i - left);
        // Prefer squarer rectangles a little (a 1-cell strip is no room).
        const score = a * Math.min(1, Math.min(height, i - left) / 4);
        if (height && score > bestA) {
          bestA = score;
          best = { i0: bb.i0 + left, i1: bb.i0 + i, j0: j - height + 1, j1: j + 1 };
        }
      }
      stack.push(i);
    }
  }
  return best;
}

/**
 * Doorways so every room can be reached: each room opens to the open space (corridor, hall,
 * stair well) where it touches it along at least 1.5 m, else to a room already reachable.
 */
function connect(id: Int16Array, nu: number, nv: number, f: number): IDoor[] {
  type Run = { axis: 'u' | 'v'; line: number; a: number; b: number; p: number; q: number };
  const runs: Run[] = [];
  // Boundary units, grouped into straight runs between the same two spaces.
  const open = new Map<string, Run>();
  const flushAll = (keep: Set<string>) => {
    for (const [k, r] of open) if (!keep.has(k)) {
      runs.push(r);
      open.delete(k);
    }
  };
  // Walls along v (between columns i-1 and i), scanning j.
  for (let i = 1; i < nu; i += 1) {
    for (let j = 0; j <= nv; j += 1) {
      const keep = new Set<string>();
      if (j < nv) {
        const a = id[j * nu + i - 1];
        const b = id[j * nu + i];
        if (a >= 0 && b >= 0 && a !== b) {
          const p = Math.min(a, b);
          const q = Math.max(a, b);
          const k = `v:${i}:${p}:${q}`;
          const r = open.get(k);
          if (r && r.b === j) r.b = j + 1;
          else open.set(k, { axis: 'v', line: i, a: j, b: j + 1, p, q });
          keep.add(k);
        }
      }
      flushAll(keep);
    }
  }
  for (let j = 1; j < nv; j += 1) {
    for (let i = 0; i <= nu; i += 1) {
      const keep = new Set<string>();
      if (i < nu) {
        const a = id[(j - 1) * nu + i];
        const b = id[j * nu + i];
        if (a >= 0 && b >= 0 && a !== b) {
          const p = Math.min(a, b);
          const q = Math.max(a, b);
          const k = `u:${j}:${p}:${q}`;
          const r = open.get(k);
          if (r && r.b === i) r.b = i + 1;
          else open.set(k, { axis: 'u', line: j, a: i, b: i + 1, p, q });
          keep.add(k);
        }
      }
      flushAll(keep);
    }
  }
  const rooms = [...new Set(id)].filter((x) => x > 0);
  const connected = new Set<number>([0]);
  if (!id.includes(0) && rooms.length) connected.add(rooms[0]);
  const out: IDoor[] = [];
  for (const minLen of [3, 2]) {
    let progress = true;
    while (progress) {
      progress = false;
      for (const r of rooms) {
        if (connected.has(r)) continue;
        const cand = runs
          .filter((x) => (x.p === r && connected.has(x.q)) || (x.q === r && connected.has(x.p)))
          .filter((x) => x.b - x.a >= minLen)
          .sort((x, y) => ((x.p === 0 ? 0 : 1) - (y.p === 0 ? 0 : 1)) || (y.b - y.a) - (x.b - x.a));
        const c = cand[0];
        if (!c) continue;
        const w = Math.min(3, c.b - c.a);
        const a = c.a + Math.floor((c.b - c.a - w) / 2);
        out.push({ floor: f, axis: c.axis, line: c.line, a, b: a + w, room: r, other: c.p === r ? c.q : c.p });
        connected.add(r);
        progress = true;
      }
    }
  }
  return out;
}

function segDist(x: number, z: number, a: Pt, b: Pt): number {
  const dx = b[0] - a[0];
  const dz = b[1] - a[1];
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l2));
  return Math.hypot(x - a[0] - dx * t, z - a[1] - dz * t);
}

/**
 * The stairwell's opening in each upper floor and the ceiling under it, in world x/z. A well
 * against the outside wall used to run right to the outline, and the floor's triangulation drops
 * a hole that touches its outline: 12 of the 28 stairwells had the floor drawn solid across them,
 * cutting through your head on the half landing. Each side is pulled in until it is a wall's
 * thickness inside the outline; the strip it leaves is hidden in the wall. (The walkable floor is
 * built from grid cells and was always open.)
 */
function wellOutline(p: InteriorPlan, S: NonNullable<InteriorPlan['stair']>): Pt[] {
  const lpts = p.pts.map(([x, z]) => p.F.l(x, z));
  const clear = (u: number, v: number) => {
    if (!pointInPoly(u, v, lpts)) return -1;
    let d = Infinity;
    for (let k = 0; k < lpts.length; k += 1) d = Math.min(d, segDist(u, v, lpts[k], lpts[(k + 1) % lpts.length]));
    return d;
  };
  // An edge is too near the outline if any point along it (short of its corners, which belong to
  // the neighbouring edges too) is.
  const tight = (u0: number, v0: number, u1: number, v1: number) => [0.15, 0.5, 0.85].some((t) => clear(u0 + (u1 - u0) * t, v0 + (v1 - v0) * t) < EXT);
  let [u0, u1, v0, v1] = [S.sU0, S.sU1, S.vS, S.holeV1];
  for (let k = 0; k < 12; k += 1) {
    const in0 = tight(u0, v0, u0, v1);
    const in1 = tight(u1, v0, u1, v1);
    const inS = tight(u0, v0, u1, v0);
    const inE = tight(u0, v1, u1, v1);
    if (!in0 && !in1 && !inS && !inE) break;
    if (in0) u0 += 0.05;
    if (in1) u1 -= 0.05;
    if (inS) v0 += 0.05;
    if (inE) v1 -= 0.05;
  }
  return [[u0, v0], [u1, v0], [u1, v1], [u0, v1]].map(([u, v]) => p.F.w(u, v));
}

// ==================================================================== shell (built at load)

const PAINT = new THREE.Color('#ffffff');
const PLINTH = new THREE.Color('#8c877c');

/**
 * Builders: the outside faces of the walls (`see` has open windows), and their inside faces, painted
 * (wallPaint.ts; `inSee` with the same openings). An inside face's u and v are its outside face's (bays,
 * storeys from the ground floor), and its window seed carries what the paint needs to find each storey's floor:
 * levels × 16 + the storey height.
 */
export interface ShellBuilders { facade: GeoBuilder; see: GeoBuilder; plain: GeoBuilder; inSee: GeoBuilder; inSolid: GeoBuilder }

/**
 * The pieces of outline edge i (len long): [t0, t1, bottom, top?]. A doorway leaves a gap up to its head; the
 * strip over it to the next floor is its own piece, so the floors above get real windows. A doorway onto a
 * bridge stands on its floor: the storeys under it are a piece of their own.
 */
function edgePieces(p: InteriorPlan, i: number, len: number): [number, number, number, number?][] {
  const { F0, H, levels } = p;
  const pieces: [number, number, number, number?][] = [];
  let at = 0;
  for (const d of p.xdoors.filter((x) => x.edge === i).sort((x, y) => x.t - y.t)) {
    const t0 = Math.max(at, d.t - d.w / 2 / len);
    const t1 = Math.min(1, d.t + d.w / 2 / len);
    const yd = F0 + d.floor * H;
    pieces.push([at, t0, F0]);
    if (d.floor > 0) pieces.push([t0, t1, F0, yd]);
    pieces.push([t0, t1, yd + d.h, yd + H]);
    if (d.floor + 1 < levels) pieces.push([t0, t1, yd + H]);
    at = t1;
  }
  pieces.push([at, 1, F0]);
  return pieces;
}

/** Whether a wall piece starting at `bottom` has windows (an edge 1.5 m or longer, a piece from a storey's floor). */
const glazedPiece = (p: InteriorPlan, len: number, bottom: number): boolean =>
  len >= 1.5 && Math.abs((bottom - p.F0) / p.H - Math.round((bottom - p.F0) / p.H)) < 1e-6;

/**
 * The window openings in a glazed piece (t0..t1 along its edge, bottom..hi), one per bay and storey: [ta, tb]
 * along the edge, ya..yb in height, and whether a doorway cuts each end.
 */
function pieceWindows(p: InteriorPlan, len: number, bays: number, t0: number, t1: number, bottom: number, hi: number) {
  const { F0, H, levels } = p;
  const out: { ta: number; tb: number; ya: number; yb: number; cutA: boolean; cutB: boolean }[] = [];
  for (let f = Math.round((bottom - F0) / H); f < levels; f += 1) {
    const ya = F0 + (f + WIN_V0) * H;
    const yb = F0 + (f + WIN_V1) * H;
    if (yb > hi + 0.01) continue;
    for (let k = 0; k < bays; k += 1) {
      const wa = (k + WIN_U0) / bays;
      const wb = (k + WIN_U1) / bays;
      const ta = Math.max(wa, t0);
      const tb = Math.min(wb, t1);
      if ((tb - ta) * len < 0.12) continue;
      out.push({ ta, tb, ya, yb, cutA: wa < t0, cutB: wb > t1 });
    }
  }
  return out;
}

/** Every window opening of the building (as buildShell cuts them): its two ends (world x, z) and its height band. */
function windowsOf(p: InteriorPlan): { a: Pt; b: Pt; y0: number; y1: number }[] {
  const { pts, top } = p;
  const out: { a: Pt; b: Pt; y0: number; y1: number }[] = [];
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const q = pts[(i + 1) % pts.length];
    const dx = q[0] - a[0];
    const dz = q[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const bays = Math.max(1, Math.round(len / p.bay));
    for (const [t0, t1, bottom, pieceTop] of edgePieces(p, i, len)) {
      const hi = pieceTop ?? top;
      if (t1 - t0 < 1e-3 || hi - bottom < 0.01 || !glazedPiece(p, len, bottom)) continue;
      for (const w of pieceWindows(p, len, bays, t0, t1, bottom, hi)) {
        out.push({ a: [a[0] + dx * w.ta, a[1] + dz * w.ta], b: [a[0] + dx * w.tb, a[1] + dz * w.tb], y0: w.ya, y1: w.yb });
      }
    }
  }
  return out;
}

/**
 * The windows in a room's walls: those lying along one of its sides (the rect stands 0.1 m in from the walls'
 * inner faces, so a window's line is about EXT + 0.1 out from it), clipped to the side, heights from its floor.
 */
function roomWindows(rect: Rect, F: Frame, windows: { a: Pt; b: Pt; y0: number; y1: number }[], base: number, height: number): Room['windows'] {
  const out: Room['windows'] = [];
  for (const w of windows) {
    const y0 = w.y0 - base;
    const y1 = w.y1 - base;
    if (y1 <= 0.05 || y0 >= height - 0.05) continue;
    const [ua, va] = F.l(w.a[0], w.a[1]);
    const [ub, vb] = F.l(w.b[0], w.b[1]);
    const near = (d: number) => d > -0.2 && d < EXT + 0.5;
    if (Math.abs(ua - ub) < 0.05) {
      const side: Side | null = near(rect.u0 - ua) ? 'u0' : near(ua - rect.u1) ? 'u1' : null;
      const a = Math.max(rect.v0, Math.min(va, vb));
      const b = Math.min(rect.v1, Math.max(va, vb));
      if (side && b - a > 0.05) out.push({ side, a, b, y0: Math.max(0, y0), y1: Math.min(height, y1) });
    } else if (Math.abs(va - vb) < 0.05) {
      const side: Side | null = near(rect.v0 - va) ? 'v0' : near(va - rect.v1) ? 'v1' : null;
      const a = Math.max(rect.u0, Math.min(ua, ub));
      const b = Math.min(rect.u1, Math.max(ua, ub));
      if (side && b - a > 0.05) out.push({ side, a, b, y0: Math.max(0, y0), y1: Math.min(height, y1) });
    }
  }
  return out;
}

export function buildShell(
  p: InteriorPlan, ground: CampusGround, physics: PhysicsWorld,
  B: ShellBuilders, shell: Batch, wall: THREE.Color,
): EnterableBuild {
  const { pts, F0, top, H, levels, y0 } = p;
  const seed = p.seed;
  const storeys = levels * 16 + H;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const q = pts[(i + 1) % pts.length];
    const dx = q[0] - a[0];
    const dz = q[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const nx = dz / len;
    const nz = -dx / len;
    const n = new THREE.Vector3(nx, 0, nz);
    const inward = new THREE.Vector3(-nx, 0, -nz);
    const bays = Math.max(1, Math.round(len / p.bay));
    for (const [t0, t1, bottom, pieceTop] of edgePieces(p, i, len)) {
      if (t1 - t0 < 1e-3) continue;
      const hi = pieceTop ?? top;
      if (hi - bottom < 0.01) continue;
      const W = glazedPiece(p, len, bottom) ? B.see : B.facade;
      const P0: Pt = [a[0] + dx * t0, a[1] + dz * t0];
      const P1: Pt = [a[0] + dx * t1, a[1] + dz * t1];
      const u0 = t0 * bays;
      const u1 = t1 * bays;
      const v0 = (bottom - F0) / H;
      const v1 = (hi - F0) / H;
      const A0 = new THREE.Vector3(P0[0], bottom, P0[1]);
      const A1 = new THREE.Vector3(P0[0], hi, P0[1]);
      const C1 = new THREE.Vector3(P1[0], hi, P1[1]);
      const C0 = new THREE.Vector3(P1[0], bottom, P1[1]);
      W.quad(W.vert(A0, n, u0, v0, 0.92, seed, wall), W.vert(A1, n, u0, v1, 1, seed, wall), W.vert(C1, n, u1, v1, 1, seed, wall), W.vert(C0, n, u1, v0, 0.92, seed, wall));
      const off = (v: THREE.Vector3) => v.clone().addScaledVector(n, -EXT);
      const In = W === B.see ? B.inSee : B.inSolid;
      In.quad(In.vert(off(C0), inward, u1, v0, 0.9, storeys, PAINT), In.vert(off(C1), inward, u1, v1, 1, storeys, PAINT), In.vert(off(A1), inward, u0, v1, 1, storeys, PAINT), In.vert(off(A0), inward, u0, v0, 0.9, storeys, PAINT));
      if (W === B.see) {
        // Each window opening: glass a few cm in from the outside face, plastered reveals
        // through the wall, and a stone sill. A window cut by a doorway loses that reveal.
        const ry2 = Math.atan2(-dz, dx);
        const pos = (t: number, out: number): [number, number] => [a[0] + dx * t + nx * out, a[1] + dz * t + nz * out];
        for (const { ta, tb, ya, yb, cutA, cutB } of pieceWindows(p, len, bays, t0, t1, bottom, hi)) {
          const wl = (tb - ta) * len;
          let [x, z] = pos((ta + tb) / 2, -0.07);
          shell.box('glass', wl, yb - ya, 0.012, x, (ya + yb) / 2, z, ry2);
          const span = (e: number): [number, number] => {
            const s0 = ta - (cutA ? 0 : e / len);
            const s1 = tb + (cutB ? 0 : e / len);
            return [(s0 + s1) / 2, (s1 - s0) * len];
          };
          let [tm, w] = span(0.05);
          [x, z] = pos(tm, -EXT / 2);
          shell.box('reveal', w, 0.05, EXT - 0.02, x, yb + 0.025, z, ry2);
          [tm, w] = span(0.08);
          [x, z] = pos(tm, (0.1 - EXT) / 2);
          shell.box('sill', w, 0.06, EXT + 0.1, x, ya - 0.03, z, ry2);
          for (const [t, cut, dir] of [[ta, cutA, -1], [tb, cutB, 1]] as [number, boolean, number][]) {
            if (cut) continue;
            [x, z] = pos(t + (dir * 0.025) / len, -EXT / 2);
            shell.box('reveal', 0.05, yb - ya, EXT - 0.02, x, (ya + yb) / 2, z, ry2);
          }
        }
      }
      const segLen = len * (t1 - t0);
      const mx = (P0[0] + P1[0]) / 2 - (nx * EXT) / 2;
      const mz = (P0[1] + P1[1]) / 2 - (nz * EXT) / 2;
      if (segLen > 0.05) physics.tag(physics.addBox({ x: mx, y: (bottom + hi) / 2, z: mz, hx: segLen / 2, hy: (hi - bottom) / 2, hz: EXT / 2, rotY: Math.atan2(-dz, dx) }), 'rock');
    }
    // Door reveals (wall thickness) round each opening.
    for (const d of p.xdoors.filter((x) => x.edge === i)) {
      const ry2 = Math.atan2(-dz, dx);
      const yd = F0 + d.floor * H;
      for (const t of [d.t - d.w / 2 / len, d.t + d.w / 2 / len]) {
        shell.box('frame', 0.12, d.h, EXT + 0.04, a[0] + dx * t - (nx * EXT) / 2, yd + d.h / 2, a[1] + dz * t - (nz * EXT) / 2, ry2);
      }
      shell.box('frame', d.w + 0.24, 0.12, EXT + 0.04, a[0] + dx * d.t - (nx * EXT) / 2, yd + d.h - 0.06, a[1] + dz * d.t - (nz * EXT) / 2, ry2);
    }
    // Plinth below the floor.
    const P0 = new THREE.Vector3(a[0] + nx * 0.06, y0, a[1] + nz * 0.06);
    const P1 = new THREE.Vector3(a[0] + nx * 0.06, F0, a[1] + nz * 0.06);
    const Q1 = new THREE.Vector3(q[0] + nx * 0.06, F0, q[1] + nz * 0.06);
    const Q0 = new THREE.Vector3(q[0] + nx * 0.06, y0, q[1] + nz * 0.06);
    B.plain.quad(B.plain.vert(P0, n, 0, y0 / 3, 0.85, 0, PLINTH), B.plain.vert(P1, n, 0, F0 / 3, 1, 0, PLINTH), B.plain.vert(Q1, n, len / 3, F0 / 3, 1, 0, PLINTH), B.plain.vert(Q0, n, len / 3, y0 / 3, 0.85, 0, PLINTH));
    physics.addBox({ x: (a[0] + q[0]) / 2 - (nx * EXT) / 2, y: (y0 + F0) / 2, z: (a[1] + q[1]) / 2 - (nz * EXT) / 2, hx: len / 2, hy: (F0 - y0) / 2, hz: EXT / 2, rotY: Math.atan2(-dz, dx) });
  }

  // Inside corners. Each wall's inside face is its outside face moved in by the wall's thickness, over the same
  // stretch of wall. At an outside corner the two faces cross (inside the wall, out of sight); at an inside
  // corner (an L or a T in the footprint) they stopped short of each other and left a slot the thickness of the
  // wall, through which you looked at the backs of the outside faces, which are not drawn: you saw daylight
  // through the corner. Two strips close it, each carrying its wall's face on to where the faces meet.
  for (let k = 0; k < pts.length; k += 1) {
    const pv = pts[(k + pts.length - 1) % pts.length];
    const P = pts[k];
    const nx = pts[(k + 1) % pts.length];
    const d0x = P[0] - pv[0];
    const d0z = P[1] - pv[1];
    const d1x = nx[0] - P[0];
    const d1z = nx[1] - P[1];
    const l0 = Math.hypot(d0x, d0z);
    const l1 = Math.hypot(d1x, d1z);
    if (l0 < 0.05 || l1 < 0.05) continue;
    // Counter-clockwise outline: a right turn is an inside corner.
    if (d0x * d1z - d0z * d1x >= -1e-6 * l0 * l1) continue;
    const n0: Pt = [d0z / l0, -d0x / l0];
    const n1: Pt = [d1z / l1, -d1x / l1];
    const dot = n0[0] * n1[0] + n0[1] * n1[1];
    if (1 + dot < 0.15) continue;
    const A: Pt = [P[0] - n0[0] * EXT, P[1] - n0[1] * EXT];
    const B2: Pt = [P[0] - n1[0] * EXT, P[1] - n1[1] * EXT];
    const M: Pt = [P[0] - (EXT * (n0[0] + n1[0])) / (1 + dot), P[1] - (EXT * (n0[1] + n1[1])) / (1 + dot)];
    const strip = (a: Pt, b: Pt, n: Pt) => {
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 0.005) return;
      const inward = new THREE.Vector3(-n[0], 0, -n[1]);
      const v = (q: Pt, y: number, u: number) => B.inSolid.vert(new THREE.Vector3(q[0], y, q[1]), inward, u, (y - F0) / H, y === F0 ? 0.9 : 1, storeys, PAINT);
      B.inSolid.quad(v(b, F0, len / 3), v(b, top, len / 3), v(a, top, 0), v(a, F0, 0));
    };
    strip(A, M, n0);
    strip(M, B2, n1);
  }

  // ---------------------------------------------------------------- floors and ceilings
  const S = p.stair;
  const hole: Pt[] | null = S ? wellOutline(p, S) : null;
  const contour = pts.map((q) => new THREE.Vector2(q[0], q[1]));
  const slab = (y: number, up: boolean, withHole: boolean, mat: Mat) => {
    const outline = contour.map((v) => v.clone());
    const holes = withHole && hole ? [hole.map(([x, z]) => new THREE.Vector2(x, z))] : [];
    const tris = THREE.ShapeUtils.triangulateShape(outline, holes);
    const all = [...outline, ...holes.flat()];
    const pos: number[] = [];
    const nor: number[] = [];
    const uv: number[] = [];
    for (const t of tris) {
      const [p0, p1, p2] = [all[t[0]], all[t[1]], all[t[2]]];
      const ny = (p2.x - p0.x) * (p1.y - p0.y) - (p1.x - p0.x) * (p2.y - p0.y);
      const order = (ny > 0) === up ? [t[0], t[1], t[2]] : [t[0], t[2], t[1]];
      for (const k of order) {
        pos.push(all[k].x, y, all[k].y);
        nor.push(0, up ? 1 : -1, 0);
        // In the building's own axes, so floor tiles and the ceiling's formwork joints run with its walls.
        const [lu, lv] = p.F.l(all[k].x, all[k].y);
        const sc = mat === 'ceiling' ? CEILING_TILE : FLOOR_REPEAT;
        uv.push(lu / sc, lv / sc);
      }
    }
    shell.raw(mat, pos, nor, uv);
  };
  const { F, ry, nu, nv, inside } = p;
  const floorBoxes = (yTop: number, thick: number, withHole: boolean) => {
    const inHole = (i: number, j: number) => withHole && !!S && (i + 0.5) * CELL > S.sU0 && (i + 0.5) * CELL < S.sU1 && (j + 0.5) * CELL > S.vS && (j + 0.5) * CELL < S.holeV1;
    const isIn = (i: number, j: number) => inside[j * nu + i] === 1;
    let prev: { i0: number; i1: number; j0: number }[] = [];
    const flush = (r: { i0: number; i1: number; j0: number }, j1: number) => {
      const [x, z] = F.w(((r.i0 + r.i1) * CELL) / 2, ((r.j0 + j1) * CELL) / 2);
      physics.tag(physics.addBox({ x, y: yTop - thick / 2, z, hx: ((r.i1 - r.i0) * CELL) / 2, hy: thick / 2, hz: ((j1 - r.j0) * CELL) / 2, rotY: ry }), 'rock');
    };
    for (let j = 0; j <= nv; j += 1) {
      const runs: { i0: number; i1: number }[] = [];
      if (j < nv) {
        let i = 0;
        while (i < nu) {
          if (!isIn(i, j) || inHole(i, j)) {
            i += 1;
            continue;
          }
          const i0 = i;
          while (i < nu && isIn(i, j) && !inHole(i, j)) i += 1;
          runs.push({ i0, i1: i });
        }
      }
      const next: { i0: number; i1: number; j0: number }[] = [];
      for (const r of runs) {
        const q = prev.find((x) => x.i0 === r.i0 && x.i1 === r.i1);
        next.push(q ? q : { ...r, j0: j });
      }
      for (const q of prev) if (!next.includes(q)) flush(q, j);
      prev = next;
    }
  };
  slab(F0, true, false, 'floor');
  floorBoxes(F0, 0.6, false);
  for (let f = 1; f < levels; f += 1) {
    const y = F0 + f * H;
    slab(y, true, true, 'floor');
    slab(y - SLAB, false, true, 'ceiling');
    floorBoxes(y, SLAB, true);
    // The stairwell's opening: its edge faced, floor to ceiling. The slab is two sheets 22 cm apart, and from
    // the stairs you looked between them into the next room.
    if (hole) {
      const pos: number[] = [];
      const nor: number[] = [];
      const uv: number[] = [];
      const [cx, cz] = [hole.reduce((a, q) => a + q[0], 0) / hole.length, hole.reduce((a, q) => a + q[1], 0) / hole.length];
      for (let k = 0; k < hole.length; k += 1) {
        const a = hole[k];
        const b = hole[(k + 1) % hole.length];
        const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
        // Facing into the well.
        let nx = -(b[1] - a[1]) / len;
        let nz = (b[0] - a[0]) / len;
        if ((cx - (a[0] + b[0]) / 2) * nx + (cz - (a[1] + b[1]) / 2) * nz < 0) [nx, nz] = [-nx, -nz];
        const quad: [Pt, number, number][] = [[a, y - SLAB, 0], [b, y - SLAB, len], [b, y, len], [a, y - SLAB, 0], [b, y, len], [a, y, 0]];
        for (const [q, qy, u] of quad) {
          pos.push(q[0], qy, q[1]);
          nor.push(nx, 0, nz);
          uv.push(u / CEILING_TILE, (qy - y) / CEILING_TILE);
        }
      }
      shell.raw('ceiling', pos, nor, uv);
    }
  }
  if (!p.openRoof) slab(top - 0.05, false, false, 'ceiling');

  // ---------------------------------------------------------------- where people wait
  const spot = (d: XDoor, out: number): DoorSpot => {
    const p0 = pts[d.edge];
    const p1 = pts[(d.edge + 1) % pts.length];
    const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const nx = (p1[1] - p0[1]) / len;
    const nz = -(p1[0] - p0[0]) / len;
    const [dwx, dwz] = F.w(d.lu, d.lv);
    return { x: dwx + nx * out, z: dwz + nz * out, y: ground.heightAt(dwx + nx * out, dwz + nz * out), facing: Math.atan2(nx, nz), doorX: dwx, doorZ: dwz, label: d.label };
  };
  const doors = p.xdoors.map((d): WallOpening => {
    const p0 = pts[d.edge];
    const p1 = pts[(d.edge + 1) % pts.length];
    const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]);
    const at = (t: number): Pt => [p0[0] + (p1[0] - p0[0]) * t, p0[1] + (p1[1] - p0[1]) * t];
    const yd = F0 + d.floor * H;
    return { a: at(d.t - d.w / 2 / len), b: at(d.t + d.w / 2 / len), y0: yd, y1: yd + d.h };
  });
  return {
    floor: F0, top, entrance: spot(p.xdoors[0], 2.6), extra: p.xdoors.slice(1).filter((d) => d.floor === 0).map((d) => spot(d, 2.4)),
    openings: { windows: windowsOf(p), doors, storeyH: H },
  };
}

// ==================================================================== contents (streamed)

/** Indoor models drawn in full within this many metres on the viewer's storey (light versions beyond). */
const NEAR_PROPS = 16;

interface Built { group: THREE.Group; colliders: Collider[]; disposables: { dispose(): void }[]; props: PropSet | null; leaves: Leaf[] }

/** Builds a building's contents in one go (after a teleport, when they're needed now). */
function buildContents(p: InteriorPlan, physics: PhysicsWorld, parent: THREE.Group): Built {
  const it = buildContentsSteps(p, physics, parent);
  for (;;) {
    const r = it.next();
    if (r.done) return r.value;
  }
}

/**
 * The contents, a piece at a time: the streamer runs it for a couple of milliseconds a frame.
 * Built in one frame, a big building (the RIC, a hostel block) took 40-65 ms: a hitch every time
 * you walked or drove within 60 m of one. The group joins the scene only when it is complete.
 */
function* buildContentsSteps(p: InteriorPlan, physics: PhysicsWorld, parent: THREE.Group): Generator<void, Built, void> {
  const { F, ry, H, F0, top, levels, nu, nv } = p;
  const batch = new Batch();
  const colliders: Collider[] = [];
  /** Poly Haven models the furnishers placed (drawn as instances once the contents are built). */
  const props: PropPlacement[] = [];
  const disposables: { dispose(): void }[] = [];
  const group = new THREE.Group();
  group.name = `interior-${p.name}`;
  /** `vFrom`: how far the box's foot is above its floor (a painted wall's dado is measured from the floor). */
  const L = (u: number, v: number, y: number, w: number, h: number, d: number, mat: Mat, solid = true, rot = 0, vFrom = 0) => {
    const [x, z] = F.w(u, v);
    batch.box(mat, w, h, d, x, y, z, ry + rot, vFrom);
    if (solid) colliders.push(physics.addBox({ x, y, z, hx: w / 2, hy: h / 2, hz: d / 2, rotY: ry + rot }));
  };
  const ceilOf = (f: number) => (f < levels - 1 ? F0 + (f + 1) * H - SLAB : p.openRoof ? top : top - 0.05);
  // The outline in the plan's axes, and where a grid line (v = c along u, or u = c along v) crosses it, in order.
  const lpts = p.pts.map(([x, z]) => F.l(x, z));
  const crossings = (alongU: boolean, c: number): number[] => {
    const xs: number[] = [];
    for (let k = 0; k < lpts.length; k += 1) {
      const a = lpts[k];
      const q = lpts[(k + 1) % lpts.length];
      const [a0, a1, q0, q1] = alongU ? [a[0], a[1], q[0], q[1]] : [a[1], a[0], q[1], q[0]];
      if ((a1 > c) !== (q1 > c)) xs.push(a0 + ((c - a1) * (q0 - a0)) / (q1 - a1));
    }
    return xs.sort((x, y) => x - y);
  };

  // ---------------------------------------------------------------- partitions and door frames
  for (let f = 0; f < levels; f += 1) {
    const base = F0 + f * H;
    const ceil = ceilOf(f);
    const id = p.ids[f];
    const at = (i: number, j: number) => cellId2(id, nu, nv, i, j);
    const doorUnits = new Set<string>();
    for (const d of p.doors) {
      if (d.floor !== f) continue;
      for (let k = d.a; k < d.b; k += 1) doorUnits.add(`${d.axis}:${d.line}:${k}`);
    }
    const runsV = new Map<number, [number, number, boolean][]>();
    const runsU = new Map<number, [number, number, boolean][]>();
    for (let j = 0; j < nv; j += 1) {
      for (let i = 0; i < nu; i += 1) {
        const a = at(i, j);
        if (a < 0) continue;
        const r = at(i + 1, j);
        if (r >= 0 && r !== a) {
          const list = runsV.get(i + 1) ?? [];
          list.push([j, j + 1, doorUnits.has(`v:${i + 1}:${j}`)]);
          runsV.set(i + 1, list);
        }
        const u = at(i, j + 1);
        if (u >= 0 && u !== a) {
          const list = runsU.get(j + 1) ?? [];
          list.push([i, i + 1, doorUnits.has(`u:${j + 1}:${i}`)]);
          runsU.set(j + 1, list);
        }
      }
    }
    const piece = (alongU: boolean, line: number, s0: number, s1: number, yb: number, yt: number) => {
      // A run's end at an outer wall stops in the middle of it. Cells count as inside by their centres, so
      // the last one can reach 25 cm past the wall's outside face: the partition showed through the facade
      // as a strip, floor after floor.
      const xs = crossings(alongU, line * CELL);
      let lo = s0 * CELL - INT / 2;
      let hi = s1 * CELL + INT / 2;
      const enter = xs.filter((x, k) => k % 2 === 0 && x <= (s0 + 0.5) * CELL).pop();
      const exit = xs.find((x, k) => k % 2 === 1 && x >= (s1 - 0.5) * CELL);
      if (enter !== undefined) lo = Math.max(lo, enter + EXT / 2);
      if (exit !== undefined) hi = Math.min(hi, exit - EXT / 2);
      if (hi - lo < 0.05) return;
      const mid = (lo + hi) / 2;
      const [u, v] = alongU ? [mid, line * CELL] : [line * CELL, mid];
      L(u, v, (yb + yt) / 2, alongU ? hi - lo : INT, yt - yb, alongU ? INT : hi - lo, 'wall', true, 0, yb - base);
    };
    for (const [runs, alongU] of [[runsV, false], [runsU, true]] as [Map<number, [number, number, boolean][]>, boolean][]) {
      for (const [line, units] of runs) {
        units.sort((x, y) => x[0] - y[0]);
        let k = 0;
        while (k < units.length) {
          const door = units[k][2];
          const s0 = units[k][0];
          let s1 = units[k][1];
          while (k + 1 < units.length && units[k + 1][0] === s1 && units[k + 1][2] === door) {
            k += 1;
            s1 = units[k][1];
          }
          piece(alongU, line, s0, s1, door ? base + DOOR_H : base, ceil);
          k += 1;
        }
      }
    }
    for (const d of p.doors) {
      if (d.floor !== f) continue;
      const w = (d.b - d.a) * CELL;
      const mid = ((d.a + d.b) / 2) * CELL;
      const l = d.line * CELL;
      const at2 = (along: number): [number, number] => (d.axis === 'v' ? [l, along] : [along, l]);
      const [pu0, pv0] = at2(mid - w / 2);
      const [pu1, pv1] = at2(mid + w / 2);
      const [hu, hv] = at2(mid);
      const fw = d.axis === 'v' ? INT + 0.06 : 0.08;
      const fd = d.axis === 'v' ? 0.08 : INT + 0.06;
      L(pu0, pv0, base + DOOR_H / 2, fw, DOOR_H, fd, 'frame', false);
      L(pu1, pv1, base + DOOR_H / 2, fw, DOOR_H, fd, 'frame', false);
      L(hu, hv, base + DOOR_H + 0.04, d.axis === 'v' ? INT + 0.06 : w + 0.08, 0.08, d.axis === 'v' ? w + 0.08 : INT + 0.06, 'frame', false);
    }
    yield;
  }

  // ---------------------------------------------------------------- stairs
  // A dog-leg stair as they are built in Nepal, in a house or a campus block: two flights side by side and a half
  // landing, each flight cast on a sloping RCC waist slab (plastered white underneath) with its steps on top, the
  // two parted by a narrow well with a mild-steel baluster railing and a wooden handrail along each flight's inner
  // edge, round the landing's turn. (It had floating step blocks, saw-toothed underneath, and a full-height wall
  // down the middle.)
  const S = p.stair;
  if (S) {
    const sMid = (S.sU0 + S.sU1) / 2;
    const corridorSideLow = S.side > 0; // the corridor is at the stair's low-u side
    /** The well between the flights (m). */
    const GAP = 0.16;
    const arrive: [number, number] = corridorSideLow ? [S.sU0 + 0.05, sMid - GAP / 2] : [sMid + GAP / 2, S.sU1 - 0.05];
    const climb: [number, number] = corridorSideLow ? [sMid + GAP / 2, S.sU1 - 0.05] : [S.sU0 + 0.05, sMid - GAP / 2];
    // Each flight's inner edge (by the well), where its railing stands.
    const climbIn = corridorSideLow ? climb[0] + 0.03 : climb[1] - 0.03;
    const arriveIn = corridorSideLow ? arrive[1] - 0.03 : arrive[0] + 0.03;
    const rise = H / 2 / S.steps;
    const beta = Math.atan2(H / 2, S.flightRun);
    const hyp = Math.hypot(H / 2, S.flightRun);
    /** A box lying along a flight: centred `off` m below its root line (through the steps' inner corners), `dir` +1 up +v. */
    const along = (u: number, w: number, thick: number, v0: number, yb: number, dir: number, off: number, mat: Mat, solid: boolean) => {
      const vm = v0 + (dir * S.flightRun) / 2;
      const ym = yb + H / 4;
      const cv = vm + dir * Math.sin(beta) * off;
      const cy = ym - Math.cos(beta) * off;
      const [x, z] = F.w(u, cv);
      batch.box(mat, w, thick, hyp, x, cy, z, ry, 0, -dir * beta);
      if (solid) {
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(-dir * beta, ry, 0, 'YXZ'));
        colliders.push(physics.addBox({ x, y: cy, z, hx: w / 2, hy: thick / 2, hz: hyp / 2, quat: { x: q.x, y: q.y, z: q.z, w: q.w } }));
      }
    };
    /** One flight: its steps (one rise each, sitting on the slab), the slab, the walkable ramp, the railing. */
    const flight = (span: [number, number], inner: number, v0: number, yb: number, dir: number) => {
      const u = (span[0] + span[1]) / 2;
      const w = span[1] - span[0];
      for (let k = 0; k < S.steps; k += 1) {
        const t = yb + (k + 1) * rise;
        L(u, v0 + dir * (k + 0.5) * TREAD, t - rise / 2, w, rise, TREAD + 0.012, 'stair', false);
      }
      // The waist slab (its top on the root line, 17 cm thick: the steps' back corners sit inside it; 2 cm narrower
      // than the steps, so their ends are not drawn over its sides), and the smooth ramp the feet walk on.
      along(u, w - 0.02, 0.17, v0, yb, dir, 0.085, 'ceiling', false);
      along(u, w, 0.2, v0, yb, dir, 0.1, 'none', true);
      // The railing: balusters two to a tread, the handrail 0.9 m over the nosings, a collider so nobody steps
      // across the well.
      const RAIL = 0.9;
      for (let k = 0; k < S.steps; k += 1) {
        const t = yb + (k + 1) * rise;
        for (const q of [0.25, 0.75]) {
          const vv = v0 + dir * (k + q) * TREAD;
          const top = yb + rise + (k + q) * rise + RAIL;
          L(inner, vv, (t + top) / 2, 0.02, top - t, 0.02, 'rail', false);
        }
      }
      // (Offsets square to the slope: a height g over the root line is g·cos β off it.)
      along(inner, 0.06, 0.05, v0, yb, dir, -(RAIL + rise) * Math.cos(beta), 'darkwood', false);
      along(inner, 0.06, RAIL * Math.cos(beta), v0, yb, dir, -(RAIL / 2 + rise) * Math.cos(beta), 'none', true);
    };
    /** A level railing round the well's opening, from (u0, v0) to (u1, v1) (one of them constant), floor at y. */
    const balustrade = (u0: number, v0: number, u1: number, v1: number, y: number) => {
      const len = Math.hypot(u1 - u0, v1 - v0);
      const alongU = Math.abs(u1 - u0) > Math.abs(v1 - v0);
      const um = (u0 + u1) / 2;
      const vm = (v0 + v1) / 2;
      // Handrail, a bottom rail, balusters every 12 cm, and the solid stop (invisible).
      L(um, vm, y + 0.95, alongU ? len : 0.06, 0.05, alongU ? 0.06 : len, 'darkwood', false);
      L(um, vm, y + 0.1, alongU ? len : 0.03, 0.03, alongU ? 0.03 : len, 'rail', false);
      const n = Math.max(1, Math.round(len / 0.12));
      for (let i = 0; i <= n; i += 1) {
        const a = i / n;
        L(u0 + (u1 - u0) * a, v0 + (v1 - v0) * a, y + 0.47, 0.02, 0.94, 0.02, 'rail', false);
      }
      L(um, vm, y + 0.5, alongU ? len : 0.06, 1.0, alongU ? 0.06 : len, 'none', true);
    };
    for (let f = 0; f < levels - 1; f += 1) {
      const base = F0 + f * H;
      const landY = base + H / 2;
      flight(climb, climbIn, S.vS, base, 1);
      L(sMid, S.vS + S.flightRun + 0.7, landY - 0.12, S.sU1 - S.sU0 - 0.1, 0.24, 1.4, 'stair');
      flight(arrive, arriveIn, S.vS + S.flightRun, landY, -1);
      // Round the landing's turn: the handrail across the well's end, a baluster at each side.
      const vt = S.vS + S.flightRun + 0.04;
      L(sMid, vt, landY + 0.9 + rise, Math.abs(climbIn - arriveIn) + 0.06, 0.05, 0.06, 'darkwood', false);
      for (const uu of [climbIn, arriveIn]) L(uu, vt, landY + (0.9 + rise) / 2, 0.025, 0.9 + rise, 0.025, 'rail', false);
    }
    // Round the opening in each upper floor: the corridor's side, the far end, and on the top floor the head of the
    // flight that would climb on (there is no floor above it). Railings, as on the flights.
    for (let f = 1; f < levels; f += 1) {
      const y = F0 + f * H;
      const edgeU = corridorSideLow ? S.sU0 : S.sU1;
      balustrade(edgeU, S.vS, edgeU, S.holeV1, y);
      balustrade(S.sU0, S.holeV1, S.sU1, S.holeV1, y);
      if (f === levels - 1) balustrade(climb[0], S.vS, climb[1], S.vS, y);
    }
    yield;
  }

  // ---------------------------------------------------------------- rooms
  let n = 0;
  // (So nothing is hung over a window: boards, mirrors and the like keep to the walls between them.)
  const windows = windowsOf(p);
  for (const r of p.rooms) {
    const base = F0 + r.floor * H;
    const ceil = ceilOf(r.floor);
    const reserved: Rect[] = [];
    const rand = seeded(p.seed * 7919 + r.floor * 131 + r.id * 17 + (n += 1));
    const rect = r.rect;
    const doorBlocked = (u0: number, v0: number, u1: number, v1: number) => r.doors.some((d) => {
      const cx = Math.max(u0, Math.min(u1, d.u));
      const cz = Math.max(v0, Math.min(v1, d.v));
      return Math.hypot(cx - d.u, cz - d.v) < DOOR_CLEAR;
    });
    const fits = (u: number, v: number, w: number, d: number) => {
      const u0 = u - w / 2, u1 = u + w / 2, v0 = v - d / 2, v1 = v + d / 2;
      if (u0 < rect.u0 - 1e-3 || u1 > rect.u1 + 1e-3 || v0 < rect.v0 - 1e-3 || v1 > rect.v1 + 1e-3) return false;
      if (doorBlocked(u0, v0, u1, v1)) return false;
      return !reserved.some((q) => u0 < q.u1 - 0.02 && u1 > q.u0 + 0.02 && v0 < q.v1 - 0.02 && v1 > q.v0 + 0.02);
    };
    const [rmx, rmz] = roomMid(p, r);
    const set = setFor(p.name, r.spec.name, r.floor, rmx, rmz);
    const marks = set ? new Map<string, StageMark>() : null;
    if (marks) MARKS.set(roomKey(p.name, r.spec.name, r.floor, rmx, rmz), marks);
    const room: Room = {
      name: set?.label ?? r.spec.name, kind: set?.kind ?? r.spec.kind, sub: set?.sub ?? r.spec.sub, building: p.prog.display,
      ...rect, height: ceil - base, openRoof: p.openRoof && r.floor === levels - 1, floor: r.floor,
      doors: r.doors.map((d) => ({ u: d.u, v: d.v, side: sideOf(rect, d) })), front: r.front,
      windows: roomWindows(rect, F, windows, base, ceil - base),
      free: (u, v, rr = 0.3) => fits(u, v, rr * 2, rr * 2),
      fits, rand,
    };
    const kit: Kit = {
      box(mat, u, v, y, w, h, d, o) {
        // A furnisher's slip (a material the palette has no entry for) costs one box, not the whole building.
        if (!(mat in PALETTE_KEYS)) {
          console.warn(`Campus Quest: furnishing ${p.name} / ${r.spec.name}: unknown material "${mat}"`);
          return;
        }
        const rot = o?.rot ?? 0;
        L(u, v, base + y + h / 2, w, h, d, mat, !!o?.solid, rot);
        if (o?.solid) {
          const cs = Math.abs(Math.cos(rot));
          const sn = Math.abs(Math.sin(rot));
          const hu = (cs * w + sn * d) / 2;
          const hv = (sn * w + cs * d) / 2;
          reserved.push({ u0: u - hu, u1: u + hu, v0: v - hv, v1: v + hv });
        }
      },
      prop(id, u, v, y, rot) {
        if (!hasProp(id)) return false;
        const [x, z] = F.w(u, v);
        props.push({ id, m: placeAt(x, base + y, z, ry + rot + (PROP_FRONT[id] ?? 0)), floor: base });
        return true;
      },
      cyl(mat, u, v, y, rr, h, o) {
        if (!(mat in PALETTE_KEYS)) {
          console.warn(`Campus Quest: furnishing ${p.name} / ${r.spec.name}: unknown material "${mat}"`);
          return;
        }
        const axis = o?.axis ?? 'y';
        const [x, z] = F.w(u, v);
        const cy = axis === 'y' ? base + y + h / 2 : base + y;
        batch.cyl(mat, rr, o?.r2 ?? rr, h, x, cy, z, ry, axis === 'y' ? 'y' : axis === 'u' ? 'x' : 'z', o?.seg ?? 10);
        if (o?.solid) {
          const r2 = Math.max(rr, o?.r2 ?? rr);
          const [w, hh, d] = axis === 'y' ? [r2 * 2, h, r2 * 2] : axis === 'u' ? [h, r2 * 2, r2 * 2] : [r2 * 2, r2 * 2, h];
          colliders.push(physics.addBox({ x, y: cy, z, hx: w / 2, hy: hh / 2, hz: d / 2, rotY: ry }));
          reserved.push({ u0: u - w / 2, u1: u + w / 2, v0: v - d / 2, v1: v + d / 2 });
        }
      },
    };
    if (marks) {
      kit.mark = (name, u, v, y, rot) => {
        const [x, z] = F.w(u, v);
        marks.set(name, { x, y: base + y, z, facing: ry + rot });
      };
      kit.poster = (tex, u, v, y, w, h, rot, flat) => {
        const mat = storyMaterial(tex);
        if (!mat) return;
        const m = new THREE.Mesh(POSTER_GEO, mat);
        const [x, z] = F.w(u, v);
        m.position.set(x, base + y, z);
        m.scale.set(w, h, 1);
        // Upright: its face toward rot. Flat: face up, the picture's top toward rot.
        if (flat) m.rotation.set(-Math.PI / 2, ry + rot + Math.PI, 0, 'YXZ');
        else m.rotation.set(0, ry + rot, 0);
        m.name = `story-${tex}`;
        m.receiveShadow = true;
        group.add(m);
      };
      // Every story room: inside and outside its doorway, and its middle.
      const mu = (rect.u0 + rect.u1) / 2;
      const mv = (rect.v0 + rect.v1) / 2;
      const [cx, cz] = F.w(mu, mv);
      marks.set('centre', { x: cx, y: base, z: cz, facing: 0 });
      const d0 = r.doors[0];
      if (d0) {
        const du = mu - d0.u;
        const dv = mv - d0.v;
        const l = Math.hypot(du, dv) || 1;
        const [wx, wz] = F.w(d0.u, d0.v);
        // Straight through the doorway, square to its wall (not toward the room's middle).
        const side = sideOf(rect, d0);
        const n: [number, number] = side === 'u0' ? [1, 0] : side === 'u1' ? [-1, 0] : side === 'v0' ? [0, 1] : side === 'v1' ? [0, -1] : [du / l, dv / l];
        const [nx, nz] = F.dir(n[0], n[1]);
        // A step inside: 1 m in from the doorway, and always on the room's clear floor (a big room's doors can sit
        // off its clear rectangle).
        const iu = Math.max(rect.u0 + 0.6, Math.min(rect.u1 - 0.6, d0.u + n[0] * 1.0));
        const iv = Math.max(rect.v0 + 0.6, Math.min(rect.v1 - 0.6, d0.v + n[1] * 1.0));
        const [ix, iz] = F.w(iu, iv);
        marks.set('door:in', { x: ix, y: base, z: iz, facing: Math.atan2(nx, nz) });
        marks.set('door:out', { x: wx - nx * 1.2, y: base, z: wz - nz * 1.2, facing: Math.atan2(nx, nz) });
        marks.set('doorLook', { x: wx, y: base + 1.5, z: wz, facing: Math.atan2(-nx, -nz) });
      }
    }
    furnishRoom(room, kit);
    // Lights, unless the furnisher hangs its own.
    if (!selfLit(room.kind)) {
      const W = rect.u1 - rect.u0;
      const D = rect.v1 - rect.v0;
      const nu2 = Math.max(1, Math.round(W / 3.2));
      const nv2 = Math.max(1, Math.round(D / 3.2));
      const hang = room.openRoof;
      const y = hang ? base + Math.min(room.height - 0.2, 3.6) : ceil - 0.03;
      for (let a = 0; a < nu2; a += 1) {
        for (let c = 0; c < nv2; c += 1) {
          const u = rect.u0 + ((a + 0.5) * W) / nu2;
          const v = rect.v0 + ((c + 0.5) * D) / nv2;
          L(u, v, y, W > D ? 1.2 : 0.3, 0.04, W > D ? 0.3 : 1.2, 'light', false);
          if (hang) L(u, v, (y + base + room.height + 1) / 2, 0.02, base + room.height + 1 - y, 0.02, 'metal', false);
        }
      }
    }
    yield;
  }
  // Corridor lights.
  if (p.corridor) {
    const cu = (p.corridor[0] + p.corridor[1]) / 2;
    for (let f = 0; f < levels; f += 1) {
      for (let v = 2; v < nv * CELL - 1.5; v += 4) {
        if (cellId(p.ids[f], nu, nv, cu, v) !== 0) continue;
        L(cu, v, ceilOf(f) - 0.03, 0.6, 0.04, 1.2, 'light', false);
      }
    }
  }
  if (S) for (let f = 0; f < levels; f += 1) L((S.sU0 + S.sU1) / 2, S.sV1 - 0.6, ceilOf(f) - 0.03, 0.6, 0.04, 0.6, 'light', false);

  // ---------------------------------------------------------------- roof trusses (open halls)
  if (p.openRoof && p.roof.pitched && p.roof.rect) {
    const r = p.roof.rect;
    const ca = Math.cos(r.angle);
    const sa = Math.sin(r.angle);
    const W = r.hw + 0.55;
    const rise = p.roof.rise ?? Math.min(3.2, W * 0.42);
    const v0 = p.roof.ridgeV ?? 0;
    const P = (u: number, v: number, h: number) => new THREE.Vector3(r.cx + u * ca - v * sa, top + h, r.cz + u * sa + v * ca);
    const roofAt = (v: number) => (v < v0 ? (rise * (v + W)) / (W + v0) : (rise * (W - v)) / (W - v0));
    const ends = p.roof.gable ? 0.6 : W + 0.3;
    const span = r.hl - ends;
    if (span > 0.5) {
      const count = Math.max(1, Math.round((2 * span) / 4.2));
      for (let k = 0; k <= count; k += 1) {
        const u = -span + (2 * span * k) / count;
        const e = r.hw - 0.3;
        const drop = 0.16;
        batch.beam('machineDark', P(u, -e, -0.12), P(u, e, -0.12), 0.1, 0.14);
        batch.beam('machineDark', P(u, -e, roofAt(-e) - drop), P(u, v0, roofAt(v0) - drop), 0.1, 0.14);
        batch.beam('machineDark', P(u, e, roofAt(e) - drop), P(u, v0, roofAt(v0) - drop), 0.1, 0.14);
        batch.beam('machineDark', P(u, v0, -0.12), P(u, v0, roofAt(v0) - drop), 0.08, 0.08);
        for (const sd of [-1, 1]) {
          const vm = (v0 + sd * e) / 2;
          batch.beam('machineDark', P(u, vm, -0.12), P(u, v0 + (sd * e - v0) * 0.25, roofAt(v0 + (sd * e - v0) * 0.25) - drop), 0.06, 0.06);
        }
      }
      // Purlins along the length.
      for (const f of [0.33, 0.66]) for (const sd of [-1, 1]) {
        const v = v0 + (sd * (r.hw - 0.3) - v0) * f;
        batch.beam('machineDark', P(-span, v, roofAt(v) - 0.12), P(span, v, roofAt(v) - 0.12), 0.06, 0.1);
      }
    }
  }

  yield;

  // ---------------------------------------------------------------- signs
  const signs: { lines: string[]; floor: boolean; at: THREE.Vector3; n: THREE.Vector3; w: number; h: number }[] = [];
  for (const r of p.rooms) {
    if (!r.sign) continue;
    const base = F0 + r.floor * H;
    const off = INT / 2 + 0.012;
    const [x, z] = F.w(r.sign.u + r.sign.nu * off, r.sign.v + r.sign.nv * off);
    const [dx, dz] = F.dir(r.sign.nu, r.sign.nv);
    signs.push({ lines: [setFor(p.name, r.spec.name, r.floor, ...roomMid(p, r))?.label ?? r.spec.name], floor: false, at: new THREE.Vector3(x, base + DOOR_H + 0.3, z), n: new THREE.Vector3(dx, 0, dz), w: 1.7, h: 0.3 });
  }
  if (S && p.corridor) {
    const cu = (p.corridor[0] + p.corridor[1]) / 2;
    for (let f = 0; f < levels; f += 1) {
      const [x, z] = F.w(cu, (S.sV0 + S.sV1) / 2);
      for (const sd of [1, -1]) {
        const [dx, dz] = F.dir(0, sd);
        signs.push({ lines: [FLOOR_NAMES[f] ?? `Floor ${f}`, p.prog.display.toUpperCase()], floor: true, at: new THREE.Vector3(x + dx * 0.01, ceilOf(f) - 0.45, z + dz * 0.01), n: new THREE.Vector3(dx, 0, dz), w: 1.5, h: 0.4 });
      }
    }
  }
  let signMat: THREE.MeshStandardMaterial | null = null;
  if (signs.length) {
    // Packed in columns at most 2048 px tall: one column of a hostel's 65 signs at 512 x 96 each was
    // 512 x 6240, past the 4096 px texture limit of many phones (every sign blank there) and a 20 ms,
    // 13 MB upload as the building came into view. 384 x 72 is still about 250 texels a metre.
    const RW = 384;
    const RH = 72;
    const perCol = Math.floor(2048 / RH);
    const cols = Math.ceil(signs.length / perCol);
    const cv = document.createElement('canvas');
    cv.width = RW * cols;
    cv.height = RH * Math.min(signs.length, perCol);
    const cell = (k: number) => ({ x0: Math.floor(k / perCol) * RW, y0: (k % perCol) * RH });
    const x = cv.getContext('2d', { willReadFrequently: true })!;
    signs.forEach((sg, k) => {
      const { x0, y0 } = cell(k);
      x.fillStyle = sg.floor ? '#23324f' : '#7a1f1f';
      x.fillRect(x0, y0, RW, RH);
      x.strokeStyle = '#f2d27a';
      x.lineWidth = 4;
      x.strokeRect(x0 + 6, y0 + 6, RW - 12, RH - 12);
      x.textAlign = 'center';
      x.textBaseline = 'middle';
      const lines = sg.floor ? sg.lines : [sg.lines[0].toUpperCase()];
      lines.forEach((t, li) => {
        let size = sg.floor ? (li === 0 ? 27 : 14) : 30;
        x.font = `700 ${size}px "Segoe UI", Arial, sans-serif`;
        while (x.measureText(t).width > RW - 33 && size > 9) {
          size -= 1;
          x.font = `700 ${size}px "Segoe UI", Arial, sans-serif`;
        }
        x.fillStyle = li === 0 ? '#ffffff' : '#f2d27a';
        x.fillText(t, x0 + RW / 2, y0 + (lines.length === 1 ? RH / 2 : li === 0 ? RH * 0.4 : RH * 0.74));
      });
    });
    const tex = new THREE.CanvasTexture(cv);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 4;
    signMat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 });
    disposables.push(tex, signMat);
    signs.forEach((sg, k) => {
      const R = new THREE.Vector3(sg.n.z, 0, -sg.n.x);
      const up = new THREE.Vector3(0, 1, 0);
      const c = sg.at;
      const pts4 = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => c.clone().addScaledVector(R, (a * sg.w) / 2).addScaledVector(up, (b * sg.h) / 2));
      // The canvas is flipped on upload (flipY): its top row is v = 1.
      const { x0, y0 } = cell(k);
      const u0 = x0 / cv.width;
      const u1 = (x0 + RW) / cv.width;
      const vTop = 1 - y0 / cv.height;
      const vBot = 1 - (y0 + RH) / cv.height;
      batch.raw('sign', pts4.flatMap((q) => [q.x, q.y, q.z]), [0, 1, 2, 3].flatMap(() => [sg.n.x, 0, sg.n.z]), [u0, vBot, u1, vBot, u1, vTop, u0, vTop], [0, 1, 2, 0, 2, 3]);
    });
  }

  yield;
  const mats: Record<string, THREE.Material> = { ...palette() };
  if (signMat) mats.sign = signMat;
  const meshes: THREE.Mesh[] = [];
  yield* batch.buildSteps(group, mats, 'interior', meshes);
  for (const m of meshes) disposables.push(m.geometry);
  // The models: instanced per model part for the whole building, the full ones on the viewer's
  // storey within NEAR_PROPS m, the light ones elsewhere (their geometry and materials are shared
  // and stay loaded; only the instance buffers go with the building).
  let ps: PropSet | null = null;
  if (props.length) {
    ps = new PropSet(props, { shadows: false, near: NEAR_PROPS, storey: p.H, material: litIndoors });
    group.add(ps.group);
    disposables.push(ps);
  }
  // Door leaves for the story's rooms: each internal doorway of the room, hinged at one end, shut until someone comes.
  const leaves: Leaf[] = [];
  const woodMats = palette();
  for (const r of p.rooms) {
    if (!setFor(p.name, r.spec.name, r.floor, ...roomMid(p, r))) continue;
    const base = F0 + r.floor * H;
    for (const d of p.doors) {
      if (d.floor !== r.floor || (d.room !== r.id && d.other !== r.id)) continue;
      const w = (d.b - d.a) * CELL;
      if (w < 0.7 || w > 1.6) continue;
      // Hinge at the door's `a` end; the leaf lies along the wall when shut.
      const [hu, hv] = d.axis === 'v' ? [d.line * CELL, d.a * CELL] : [d.a * CELL, d.line * CELL];
      const [cu, cv] = d.axis === 'v' ? [d.line * CELL, (d.a + d.b) / 2 * CELL] : [(d.a + d.b) / 2 * CELL, d.line * CELL];
      const [hx, hz] = F.w(hu, hv);
      const [cx, cz] = F.w(cu, cv);
      const [ax, az] = F.dir(d.axis === 'v' ? 0 : 1, d.axis === 'v' ? 1 : 0);
      const [nx, nz] = F.dir(d.axis === 'v' ? 1 : 0, d.axis === 'v' ? 0 : 1);
      const pivot = new THREE.Group();
      pivot.position.set(hx, base, hz);
      const along = Math.atan2(ax, az);
      // The leaf's mesh runs from the hinge along +x of the pivot: yaw so that +x points along the doorway.
      const baseYaw = along - Math.PI / 2;
      pivot.rotation.y = baseYaw;
      const lw = w - 0.06;
      const leaf = new THREE.Mesh(new THREE.BoxGeometry(lw, DOOR_H - 0.04, 0.04), woodMats.wood);
      leaf.position.set(lw / 2 + 0.03, (DOOR_H - 0.04) / 2, 0);
      leaf.castShadow = false;
      leaf.receiveShadow = true;
      const handle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 0.1), woodMats.chrome);
      handle.position.set(lw - 0.08, 1.0, 0);
      leaf.add(handle);
      pivot.add(leaf);
      group.add(pivot);
      disposables.push(leaf.geometry, handle.geometry);
      // A positive turn swings the leaf's free end toward (az, -ax): which side of the wall that is.
      const sgn = az * nx - ax * nz > 0 ? 1 : -1;
      leaves.push({ pivot, base: baseYaw, x: cx, z: cz, y: base, nx, nz, ang: 0, want: 0, sgn });
    }
  }
  parent.add(group);
  return { group, colliders, disposables, props: ps, leaves };
}

const FLOOR_NAMES = ['Ground Floor', 'First Floor', 'Second Floor', 'Third Floor', 'Fourth Floor', 'Fifth Floor'];

function sideOf(r: Rect, d: { u: number; v: number }): Side | null {
  const ds: [Side, number][] = [['u0', Math.abs(d.u - r.u0)], ['u1', Math.abs(d.u - r.u1)], ['v0', Math.abs(d.v - r.v0)], ['v1', Math.abs(d.v - r.v1)]];
  ds.sort((a, b) => a[1] - b[1]);
  return ds[0][1] < 0.8 ? ds[0][0] : null;
}

// ==================================================================== streaming

export class InteriorStreamer {
  readonly group = new THREE.Group();
  private plans: InteriorPlan[] = [];
  private live = new Map<InteriorPlan, Built>();

  private physics: PhysicsWorld;

  constructor(physics: PhysicsWorld) {
    this.physics = physics;
    this.group.name = 'interiors';
    this.group.userData.walkIn = [];
    // One hidden triangle per material, so the shader warm-up compiles them all at load.
    const warm = new THREE.Group();
    warm.name = 'interior-warmup';
    const tri = new THREE.BufferGeometry();
    tri.setAttribute('position', new THREE.Float32BufferAttribute([0, -500, 0, 0.01, -500, 0, 0, -500, 0.01], 3));
    tri.setAttribute('normal', new THREE.Float32BufferAttribute([0, 1, 0, 0, 1, 0, 0, 1, 0], 3));
    tri.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 1, 0, 0, 1], 2));
    tri.setAttribute('color', new THREE.Float32BufferAttribute([1, 1, 1, 1, 1, 1, 1, 1, 1], 3));
    for (const m of allInteriorMaterials()) {
      const mesh = new THREE.Mesh(tri, m);
      mesh.visible = false;
      mesh.frustumCulled = false;
      warm.add(mesh);
    }
    this.group.add(warm);
  }

  add(p: InteriorPlan): void {
    this.plans.push(p);
    // Where things are (tests and tools).
    (this.group.userData.walkIn as unknown[]).push({
      name: p.name, use: p.prog.use, floors: [...Array(p.levels).keys()].map((f) => p.F0 + f * p.H),
      rooms: p.rooms.map((r) => {
        const [x, z] = p.F.w((r.rect.u0 + r.rect.u1) / 2, (r.rect.v0 + r.rect.v1) / 2);
        return { name: r.spec.name, kind: r.spec.kind, floor: r.floor, x, z, y: p.F0 + r.floor * p.H };
      }),
      // Foot of the first flight (the half of the well away from the corridor) and its climb direction.
      stairFoot: p.stair ? p.F.w(p.stair.side > 0 ? (p.stair.sU0 + 3 * p.stair.sU1) / 4 : (3 * p.stair.sU0 + p.stair.sU1) / 4, p.stair.vS - 0.6) : null,
      stairUp: p.stair ? p.F.dir(0, 1) : null,
    });
  }

  get count(): number {
    return this.plans.length;
  }

  /** The building whose contents are being built, a slice per frame. */
  private job: { p: InteriorPlan; it: Generator<void, Built, void> } | null = null;

  /** Builds the nearest unbuilt building within NEAR (a few ms of it per call) and drops those beyond FAR. */
  /** Who opens the story rooms' doors (main: the player and the people in a scene), and the sound of one moving. */
  openers: () => readonly { x: number; z: number }[] = () => [];
  onDoor: ((open: boolean, x: number, y: number, z: number) => void) | null = null;

  /** Swings the story rooms' door leaves: open (away from whoever comes) when someone is within 1.7 m, shut after. */
  private doors(b: Built, dt: number): void {
    if (!b.leaves.length) return;
    const who = this.openers();
    for (const l of b.leaves) {
      let want = 0;
      for (const o of who) {
        const dx = o.x - l.x;
        const dz = o.z - l.z;
        if (dx * dx + dz * dz > 1.7 * 1.7) continue;
        // Swing away from them: they are on the +n side, the leaf opens toward -n.
        want = (dx * l.nx + dz * l.nz > 0 ? -1.45 : 1.45) * l.sgn;
        break;
      }
      if (want !== l.want) {
        if ((want === 0) !== (l.want === 0)) this.onDoor?.(want !== 0, l.x, l.y + 1, l.z);
        l.want = want;
      }
      const d = l.want - l.ang;
      if (Math.abs(d) < 1e-3) continue;
      l.ang += Math.sign(d) * Math.min(Math.abs(d), dt * 3.2);
      l.pivot.rotation.y = l.base + l.ang;
    }
  }

  private lastT = performance.now();

  update(at: THREE.Vector3): void {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastT) / 1000);
    this.lastT = now;
    let best: InteriorPlan | null = null;
    let bd = Infinity;
    for (const p of this.plans) {
      const d = Math.hypot(at.x - p.cx, at.z - p.cz) - p.radius;
      const built = this.live.get(p);
      if (built && d > FAR) this.drop(p, built);
      else if (built) {
        built.group.visible = d < VIEW;
        if (built.group.visible) {
          built.props?.update(at);
          this.doors(built, dt);
        }
      }
      else if (!built && p !== this.job?.p && d < NEAR && d < bd) {
        bd = d;
        best = p;
      }
    }
    if (!this.job && best) this.job = { p: best, it: buildContentsSteps(best, this.physics, this.group) };
    if (this.job) {
      const t0 = performance.now();
      do {
        if (this.step()) break;
      } while (performance.now() - t0 < BUDGET_MS);
    }
  }

  /** Runs one slice of the current build; true when it finished. */
  private step(): boolean {
    const job = this.job;
    if (!job) return true;
    const r = job.it.next();
    if (!r.done) return false;
    // Hidden until update() finds it within VIEW: added visible, it was drawn (and its buffers and sign
    // texture uploaded) on the frame it finished even 50 m away, a 50-70 ms frame, then hidden again.
    r.value.group.visible = false;
    this.live.set(job.p, r.value);
    this.job = null;
    return true;
  }

  /** Builds everything within `r` metres now (e.g. after a teleport). */
  ensure(at: THREE.Vector3, r = NEAR): void {
    while (this.job && !this.step()) {
      // Finish the building in progress first.
    }
    for (const p of this.plans) {
      if (this.live.has(p)) continue;
      if (Math.hypot(at.x - p.cx, at.z - p.cz) - p.radius < r) this.live.set(p, buildContents(p, this.physics, this.group));
    }
  }

  /** A story room's plan facts (no contents needed): its middle and floor, its size, its doorways. */
  room(building: string, name: string, floor = 0, near?: [number, number]): { x: number; z: number; y: number; w: number; d: number; doors: { x: number; z: number }[]; plan: InteriorPlan } | null {
    const p = this.planOf(building, name, floor, near);
    const r = p ? roomOf(p, name, floor, near) : undefined;
    if (!p || !r) return null;
    const [x, z] = p.F.w((r.rect.u0 + r.rect.u1) / 2, (r.rect.v0 + r.rect.v1) / 2);
    return {
      x, z, y: p.F0 + r.floor * p.H, w: r.rect.u1 - r.rect.u0, d: r.rect.v1 - r.rect.v0,
      doors: r.doors.map((d) => {
        const [dx, dz] = p.F.w(d.u, d.v);
        return { x: dx, z: dz };
      }),
      plan: p,
    };
  }

  /** True when (x, z) at height y is inside that room (its clear rectangle, `margin` m in from it, on its floor). */
  inRoom(building: string, name: string, x: number, y: number, z: number, floor = 0, margin = -0.1, near?: [number, number]): boolean {
    const p = this.planOf(building, name, floor, near);
    const r = p ? roomOf(p, name, floor, near) : undefined;
    if (!p || !r) return false;
    const [u, v] = p.F.l(x, z);
    const fy = p.F0 + r.floor * p.H;
    return u > r.rect.u0 + margin && u < r.rect.u1 - margin && v > r.rect.v0 + margin && v < r.rect.v1 - margin && Math.abs(y - fy) < 1.6;
  }

  /** A story room's marks, building its contents now if they have never been built. Null for a room that is not a story room. */
  marks(building: string, name: string, floor = 0, near?: [number, number]): Map<string, StageMark> | null {
    const p = this.planOf(building, name, floor, near);
    const r = p ? roomOf(p, name, floor, near) : undefined;
    if (!p || !r) return null;
    const key = roomKey(building, name, floor, ...roomMid(p, r));
    let m = MARKS.get(key);
    if (!m) {
      this.buildNow(p);
      m = MARKS.get(key);
    }
    return m ?? null;
  }

  /** Builds one building's contents now (a story room's marks are wanted, or a scene is about to play there). */
  buildNow(p: InteriorPlan): void {
    if (this.live.has(p)) return;
    if (this.job?.p === p) {
      while (!this.step()) {
        // Finish it.
      }
      return;
    }
    this.live.set(p, buildContents(p, this.physics, this.group));
  }

  /** Builds a building's contents now, by name. */
  ensureBuilding(building: string, room?: string, floor = 0, near?: [number, number]): void {
    const p = room ? this.planOf(building, room, floor, near) : this.plans.find((q) => q.name === building);
    if (p) this.buildNow(p);
  }

  /** The building of that name that has that room (several unnamed buildings share a display name). */
  private planOf(building: string, room: string, floor: number, near?: [number, number]): InteriorPlan | undefined {
    return this.plans.find((q) => q.name === building && q.rooms.some((r) => r.spec.name === room && r.floor === floor
      && (!near || Math.hypot(roomMid(q, r)[0] - near[0], roomMid(q, r)[1] - near[1]) < 4)));
  }

  private drop(p: InteriorPlan, b: Built): void {
    for (const c of b.colliders) this.physics.removeCollider(c);
    for (const d of b.disposables) d.dispose();
    this.group.remove(b.group);
    this.live.delete(p);
  }
}
