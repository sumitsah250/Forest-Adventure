// The WRC Go-Kart Grand Prix course (race.ts runs the race): a lap of the campus's edge, a little over a
// kilometre. From the start line on the main road by the IOE fountain it runs down the main road past the
// RIC and the DoECE, down the bank into the WRC Ground, through an S across the ground (a tabletop on the
// far side, a kicker in front of the Parapet stands), out of the ground's east end onto the ring road,
// round past the courts and the auditorium to the Girls Hostel, up the east side and back along the road
// to the fountain and the line. The ring road's stunt humps (ramps.ts) are on the way: four more jumps a lap.
//
// Everything here is put up for a race and taken down after it: the start gantry and the grid, the ramps,
// tyre walls (the Poly Haven tyre), concrete barriers and oil drums closing the side roads, arrow boards at
// the bends, cones. Between races only the map and the compass show where the start is.
//
// The ground's own frame: `u` along its length (from the main-road end toward the hostels), `v` across it
// (from the Parapet toward the far side). Its centre and axes come from the map's "WRC Ground" area.

import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { GROUP, groups, type PhysicsWorld } from '../physics/physics.ts';
import type { CampusGround } from './ground.ts';
import type { Pt } from './geo.ts';
import { mergeStatic } from '../render/merge.ts';
import { HUMPS } from './ramps.ts';
import { PropField, hasProp, placeAt, type PropId } from './propModels.ts';

const G0: Pt = [-45, 48];
const GU: Pt = [0.846, 0.533];
const GV: Pt = [-0.533, 0.846];
/** A point on the WRC Ground from its own frame. */
export function uv(u: number, v: number): Pt {
  return [G0[0] + GU[0] * u + GV[0] * v, G0[1] + GU[1] * u + GV[1] * v];
}
/** The ground's frame of a point. */
export function toUV(x: number, z: number): Pt {
  const dx = x - G0[0];
  const dz = z - G0[1];
  return [dx * GU[0] + dz * GU[1], dx * GV[0] + dz * GV[1]];
}

// ==================================================================== the route (mapped road points)

/** The main road from the fountain end, then down the west side of the ground. */
const MAIN_ROAD: Pt[] = [
  [64.7, -161.3], [12.8, -97.1], [-10.1, -69.5], [-32.3, -41.3], [-37.2, -36.4], [-41.9, -32.7],
  [-47.3, -29.3], [-58.7, -24.9], [-64.5, -21.9], [-85.5, -12.6],
];
/**
 * Off the road and down the bank into the ground at a slant (not straight down it: it is steep), between two
 * poles on the bank (at (-88.5, -4.5) and (-81.5, -5.5)), the middle of the gap.
 */
const INTO_GROUND: Pt[] = [uv(-58.9, -21.05), uv(-50.9, -14.05), uv(-45.5, -9)];
/**
 * Across the ground in an S: up the west end to the far side, along it (the tabletop), back down through
 * the middle, and along the Parapet side (the kicker, in front of the stands) to the east end. The goals
 * (posts at u -50.2 and 47.2, v -1.1 to 6.2) stay clear of it.
 */
const ACROSS_GROUND: Pt[] = ([
  [-41, 1], [-35, 12], [-25, 20], [-12, 23.5], [0, 24], [12, 23], [21, 16], [24, 4], [23, -8], [25, -18],
  [32, -24.5], [42, -26], [54, -26],
] as Pt[]).map(([u, v]) => uv(u, v));
/** The ring road from the ground's east end, past the courts and the auditorium, to the Girls Hostel and up the east side. */
const RING_ROAD: Pt[] = [
  [27.2, 63.0], [34.1, 64.5], [40.7, 69.4], [49.1, 79.4], [65.5, 98.5], [69.2, 103.0], [73.2, 105.3], [77.8, 106.5],
  [82.3, 106.9], [87.6, 105.9], [94.4, 103.4], [105.5, 97.3], [115.2, 93.3], [121.2, 91.4], [129.3, 90.0], [147.1, 90.5],
  [162.7, 91.4], [173.7, 90.9], [180.6, 88.2], [187.4, 84.6], [217.3, 56.9], [227.3, 47.8], [230.1, 44.4], [232.6, 40.3],
  [231.7, 11.5], [230.4, -16.6], [230.0, -34.7], [229.3, -56.2], [228.7, -73.2], [228.4, -91.9],
];
/** Back along the road to the fountain, past its south side (clear of its railing) and onto the main road. */
const BACK_ROAD: Pt[] = [
  [164.6, -160.2], [160.2, -162.9], [155.3, -165.2], [128.2, -167.6], [103.2, -169.8], [100.1, -170.4], [93.5, -170.2],
  [87, -169.4], [78, -166.6],
];
/**
 * A mapped road with a point at least every `step` metres along it: a curve through the mapped corners alone
 * swings wide of the road on a long straight between them (by 3-4 m on the back road, into a tree), while one
 * through closely spaced points keeps to it and turns at its corners.
 */
function densify(pts: Pt[], step = 12): Pt[] {
  const out: Pt[] = [pts[0]];
  for (let i = 1; i < pts.length; i += 1) {
    const [ax, az] = pts[i - 1];
    const [bx, bz] = pts[i];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / step));
    for (let k = 1; k <= n; k += 1) out.push([ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n]);
  }
  return out;
}

/** One lap from the fountain end of the main road round to just before it. */
const LOOP: Pt[] = [...densify(MAIN_ROAD), ...INTO_GROUND, ...ACROSS_GROUND, ...densify(RING_ROAD), ...densify(BACK_ROAD)];

/** Start line: metres down the main road from its fountain end; the grid is behind it. Laps end there too. */
const START_S = 24;

/**
 * Half the width buggies may use: on the roads (4.5 m wide plus a little shoulder), down the bank (between two
 * surveyed poles 7 m apart), on the ground.
 */
const HALF_ROAD = 2.6;
const HALF_BANK = 2.8;
const HALF_GROUND = 4.2;

/** The drop-in ramp down the bank: from this far past the end of the road to this far, and half its width (m). */
const DROP_START = -2;
const DROP_END = 21;
const DROP_HALF = 3.1;
/** Height of the rails along the drop-in ramp's edges (m). */
const RAIL_H = 0.28;

/** Racing speeds: sideways grip (m/s², times the surface's grip), braking (m/s²), the top, and over a hump. */
const A_LAT = 7.4;
const A_BRAKE = 5.5;
const V_TOP = 18;
const V_HUMP = 13.5;
/** Turning off the road onto the drop-in ramp (m/s). */
const V_DROP = 8.5;

export interface Ramp {
  name: string;
  /** Centre on the ground, and the way buggies take it. */
  at: Pt;
  dir: Pt;
  width: number;
  /** (distance along `dir` from `at`, height) from the foot of the run-up to the foot of the landing. */
  profile: [number, number][];
  /** The distance (along `dir` from `at`) of the lip buggies fly off. */
  lip: number;
  /** Put up for the race (false: one of the ring road's stunt humps, there all the time). */
  built: boolean;
}

/** The tabletop on the far side, the kicker in front of the stands (both run +u), and the ring road's humps. */
export const RAMPS: Ramp[] = [
  { name: 'tabletop', at: uv(0, 24), dir: GU, width: 8.6, profile: [[-10, 0], [-4.5, 1.6], [3, 1.6], [10, 0]], lip: -4.5, built: true },
  { name: 'kicker', at: uv(45, -26), dir: GU, width: 8.6, profile: [[-5, 0], [-0.5, 1.2], [13, 0]], lip: -0.5, built: true },
  ...HUMPS.map(([a, b], i): Ramp => {
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return { name: `hump ${i + 1}`, at: a, dir: [(b[0] - a[0]) / l, (b[1] - a[1]) / l], width: 2.6, profile: [[-2.6, 0], [0, 0.75], [2.6, 0]], lip: 0, built: false };
  }),
];

/** Grip by surface (as the vehicle physics has it; bare earth counts as grass for the buggies, see raceKart.ts). */
const GRIP: Record<string, number> = { rock: 1.05, gravel: 1, grass: 0.85, mud: 0.8, forest: 0.85, moss: 0.8, water: 0.55 };

/**
 * Side roads closed off for the race: a row of concrete barriers across each a few metres in from the
 * course (its middle, and the way the side road runs away from the course).
 */
const CLOSURES: { at: Pt; dir: Pt }[] = [
  { at: [-9.6, -62.5], dir: [0.06, 1] }, // to the Library
  { at: [15.4, 67.3], dir: [-0.67, 0.74] }, // the ring road on toward the boys' hostels
  { at: [210, 57.4], dir: [-1, 0.06] }, // past the Power House
  { at: [225, 12.2], dir: [-1, 0.08] }, // to the workshops
  { at: [224, -18.05], dir: [-1, 0] },
  { at: [236.5, -34.5], dir: [1, 0] },
  { at: [235.5, -56.2], dir: [1, 0] },
  { at: [223, -76.8], dir: [-0.85, -0.53] },
  { at: [223.5, -84.9], dir: [-0.71, 0.71] },
  { at: [234.5, -97.4], dir: [0.74, -0.67] }, // out to Lamachaur Marg
  { at: [128.4, -160.5], dir: [0, 1] }, // to the Administration
];

/** Spectators along the course (race.ts seats them): near this point on the line, on this side (+1 left), beyond the edge. */
export interface CrowdSpot {
  name: string;
  near: Pt;
  side: 1 | -1;
  /** How far beyond the course's edge (m), how many, and spread along how much of it (m). */
  off: number;
  n: number;
  len: number;
  women?: boolean;
}
export const CROWDS: CrowdSpot[] = [
  // Back from the road far enough that the chase camera, swinging wide on a bend, doesn't go through them.
  { name: 'bank', near: [-72, -18.5], side: 1, off: 3.5, n: 3, len: 8 },
  // (Running +u across the ground, left is toward the Parapet (-v): the far side is on the right.)
  { name: 'far side', near: uv(-2, 24), side: -1, off: 6, n: 3, len: 12 },
  { name: 'courts', near: [146, 90.5], side: 1, off: 3.5, n: 3, len: 9 },
  { name: 'Girls Hostel', near: [232.4, 30], side: -1, off: 3.8, n: 6, len: 18, women: true },
  { name: 'back road', near: [143, -166.3], side: 1, off: 3.5, n: 3, len: 9 },
  { name: 'fountain', near: [86, -170.4], side: -1, off: 3.2, n: 3, len: 8 },
];
/** The Parapet stands above the kicker (they step up from v -39): seats for a crowd (ground frame). */
export const STANDS: Pt[] = [[24, -41.6], [28.5, -43], [33, -41.6], [37.5, -43.2], [42, -41.8], [46.5, -43], [30, -44.8], [40, -45]];

// ==================================================================== the line

/** The race line, sampled every metre: centre, direction, room either side, the ideal line and the speed it allows. */
export class RaceRoute {
  readonly n: number;
  readonly x: Float32Array;
  readonly z: Float32Array;
  /** Unit direction of travel. */
  readonly tx: Float32Array;
  readonly tz: Float32Array;
  readonly half: Float32Array;
  /** Signed curvature (1/m, + turning left) and the ideal sideways offset (m, + left). */
  readonly k: Float32Array;
  readonly ideal: Float32Array;
  /** Fastest sensible speed here (m/s), braking for what is ahead already counted. */
  readonly vmax: Float32Array;
  /** Lined up for a ramp or a hump: 1 where a buggy keeps to the ideal line (no lane of its own), else 0. */
  readonly lock: Float32Array;
  readonly length: number;
  /** One lap's length (m). */
  readonly lapLength: number;
  /** Where the start line is, where each lap begins (the first at the start line), and the finish (the same line). */
  readonly startS: number;
  readonly lapS: number[];
  readonly finishS: number;
  /** Where the line leaves the road for the ground (the bank), on the first lap and on each. */
  readonly groundS: number;
  readonly groundSs: number[] = [];
  /** The ramps along the line: their lips (s, one per pass) and which ramp. */
  readonly lips: { s: number; ramp: Ramp }[] = [];

  constructor(ground: CampusGround, laps: number) {
    // Every lap from the fountain end of the main road, then a cool-down down the main road.
    const ctrl: Pt[] = [];
    for (let l = 0; l < laps; l += 1) ctrl.push(...LOOP);
    ctrl.push(...densify(MAIN_ROAD.slice(0, 3)));
    const curve = new THREE.CatmullRomCurve3(ctrl.map(([x, z]) => new THREE.Vector3(x, 0, z)), false, 'centripetal');
    curve.arcLengthDivisions = ctrl.length * 30;
    const total = curve.getLength();
    const n = Math.max(2, Math.round(total));
    const pts = curve.getSpacedPoints(n - 1);
    this.n = n;
    this.length = n - 1;
    const f = () => new Float32Array(n);
    this.x = f();
    this.z = f();
    this.tx = f();
    this.tz = f();
    this.half = f();
    this.k = f();
    this.ideal = f();
    this.vmax = f();
    this.lock = f();
    for (let i = 0; i < n; i += 1) {
      this.x[i] = pts[i].x;
      this.z[i] = pts[i].z;
    }
    for (let i = 0; i < n; i += 1) {
      const a = Math.max(0, i - 1);
      const b = Math.min(n - 1, i + 1);
      const dx = this.x[b] - this.x[a];
      const dz = this.z[b] - this.z[a];
      const l = Math.hypot(dx, dz) || 1;
      this.tx[i] = dx / l;
      this.tz[i] = dz / l;
    }
    const lap = (n - 1 - mainRoadLength(3)) / laps;
    this.lapLength = lap;
    this.startS = START_S;
    // Laps: the start line is crossed once per lap; the last time is the finish.
    const startPt: Pt = [this.x[START_S], this.z[START_S]];
    this.lapS = [START_S];
    let prev = START_S;
    for (let l = 1; l <= laps; l += 1) {
      const s = this.nearestTo(startPt, Math.round(prev + lap - 60), Math.round(prev + lap + 60));
      if (l < laps) this.lapS.push(s);
      prev = s;
    }
    this.finishS = prev;
    this.groundS = this.nearestTo(MAIN_ROAD[MAIN_ROAD.length - 1], 0, Math.round(lap));
    // Room either side: the ground, the bank down to it, the roads.
    for (let i = 0; i < n; i += 1) {
      const [u, v] = toUV(this.x[i], this.z[i]);
      const onGround = u > -47 && u < 57 && v > -36 && v < 36;
      const onBank = !onGround && u > -63 && u <= -47 && v > -28 && v < 2;
      this.half[i] = onGround ? HALF_GROUND : onBank ? HALF_BANK : HALF_ROAD;
    }
    // Curvature: turn per metre over ±3 m, smoothed.
    const raw = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      const a = Math.max(0, i - 3);
      const b = Math.min(n - 1, i + 3);
      const turn = Math.atan2(this.tx[a] * this.tz[b] - this.tz[a] * this.tx[b], this.tx[a] * this.tx[b] + this.tz[a] * this.tz[b]);
      // + is a turn toward +X when facing +Z: to the buggy's left.
      raw[i] = -turn / Math.max(1, b - a);
    }
    smoothInto(raw, this.k, 3);
    // The ideal line: toward the inside of each bend, more for a tighter one, spread well before and after it.
    const want = new Float32Array(n);
    for (let i = 0; i < n; i += 1) {
      const room = Math.max(0, this.half[i] - 1.1);
      want[i] = THREE.MathUtils.clamp(this.k[i] * 40, -room, room);
    }
    smoothInto(want, this.ideal, 10);
    // Ramps and humps on the line: every pass over each, lined up on its middle for the run-up and the landing.
    for (const ramp of RAMPS) {
      const lip: Pt = [ramp.at[0] + ramp.dir[0] * ramp.lip, ramp.at[1] + ramp.dir[1] * ramp.lip];
      let from = 0;
      for (;;) {
        const s = this.nearestTo(lip, from, Math.min(n, Math.round(from + lap + 20)));
        const d = Math.hypot(this.x[s] - lip[0], this.z[s] - lip[1]);
        if (d > 3.5 || s >= n - 2) break;
        // Only where the line runs over it (along its direction), not past it.
        if (Math.abs(this.tx[s] * ramp.dir[0] + this.tz[s] * ramp.dir[1]) > 0.8) this.lips.push({ s, ramp });
        from = s + 60;
        if (from >= n - 2) break;
      }
    }
    this.lips.sort((a, b) => a.s - b.s);
    const centre = new Float32Array(n).fill(NaN);
    for (const { s, ramp } of this.lips) {
      // The ramp's middle, sideways from the line at its lip.
      const lat = (ramp.at[0] - this.x[s]) * this.tz[s] - (ramp.at[1] - this.z[s]) * this.tx[s];
      const len = ramp.profile[ramp.profile.length - 1][0] - ramp.lip;
      const run = ramp.lip - ramp.profile[0][0];
      for (let i = Math.max(0, Math.round(s - run - 16)); i <= Math.min(n - 1, Math.round(s + len + 10)); i += 1) {
        // Fully lined up from the foot of the run-up to the end of the landing, easing in and out over 10 m.
        const w = Math.min(1, (i - (s - run - 16)) / 10, (s + len + 10 - i) / 8);
        if (w > this.lock[i]) {
          this.lock[i] = w;
          centre[i] = lat;
        }
      }
    }
    // The drop-in ramp down the bank (every lap): lined up on its middle from before the turn onto it to its foot,
    // so nobody cuts the turn into its edge.
    for (let l = 0; l < laps; l += 1) {
      const g = l === 0 ? this.groundS : this.nearestTo(MAIN_ROAD[MAIN_ROAD.length - 1], Math.round(this.groundS + l * lap - 60), Math.round(this.groundS + l * lap + 60));
      this.groundSs.push(g);
      for (let i = Math.max(0, g - 22); i <= Math.min(n - 1, g + DROP_END + 4); i += 1) {
        const w = Math.min(1, (i - (g - 22)) / 10, (g + DROP_END + 4 - i) / 6);
        if (w > this.lock[i]) {
          this.lock[i] = w;
          centre[i] = 0;
        }
      }
      // Into the turn onto it at a sensible speed.
      for (let i = Math.max(0, g - 8); i <= Math.min(n - 1, g + 6); i += 1) this.vmax[i] = V_DROP;
    }
    for (let i = 0; i < n; i += 1) if (this.lock[i] > 0) this.ideal[i] = THREE.MathUtils.lerp(this.ideal[i], centre[i], this.lock[i]);
    // Speeds: what the grip allows in each bend (the turn onto the drop-in ramp set above), then braking for the
    // bends ahead (from the end backwards).
    for (let i = 0; i < n; i += 1) {
      const grip = GRIP[ground.surfaceAt(this.x[i], this.z[i])] ?? 0.9;
      this.vmax[i] = Math.min(this.vmax[i] || V_TOP, V_TOP, Math.sqrt((A_LAT * grip) / Math.max(1e-4, Math.abs(this.k[i]))));
    }
    // Over a hump the rivals ease off (a hump taken flat out throws a buggy a long way).
    for (const { s, ramp } of this.lips) {
      if (ramp.built) continue;
      for (let i = Math.max(0, s - 4); i <= Math.min(n - 1, s + 3); i += 1) this.vmax[i] = Math.min(this.vmax[i], V_HUMP);
    }
    for (let i = n - 2; i >= 0; i -= 1) this.vmax[i] = Math.min(this.vmax[i], Math.sqrt(this.vmax[i + 1] ** 2 + 2 * A_BRAKE));
  }

  /** The sample nearest (px, pz) among [from, to). */
  nearestTo([px, pz]: Pt, from = 0, to = this.n): number {
    let best = Math.max(0, from);
    let bd = Infinity;
    for (let i = Math.max(0, from); i < Math.min(this.n, to); i += 1) {
      const d = (this.x[i] - px) ** 2 + (this.z[i] - pz) ** 2;
      if (d < bd) {
        bd = d;
        best = i;
      }
    }
    return best;
  }

  /** Index of a distance along the line (clamped). */
  index(s: number): number {
    return THREE.MathUtils.clamp(Math.round(s), 0, this.n - 1);
  }

  /** The point `lat` metres to the left of the line at `s` (y left to the caller). */
  point(s: number, lat: number, out: THREE.Vector3): THREE.Vector3 {
    const i0 = THREE.MathUtils.clamp(Math.floor(s), 0, this.n - 2);
    const f = THREE.MathUtils.clamp(s - i0, 0, 1);
    const x = this.x[i0] + (this.x[i0 + 1] - this.x[i0]) * f;
    const z = this.z[i0] + (this.z[i0 + 1] - this.z[i0]) * f;
    const tx = this.tx[i0];
    const tz = this.tz[i0];
    // Left of (tx, tz) is (tz, -tx).
    return out.set(x + tz * lat, 0, z - tx * lat);
  }

  heading(s: number): number {
    const i = this.index(s);
    return Math.atan2(this.tx[i], this.tz[i]);
  }

  /**
   * Where (x, z) is along the line, searching near `hint` (an index) so laps that share the same
   * ground never get mixed up: the distance along, the index, and the sideways offset (+ left).
   */
  track(x: number, z: number, hint: number, back = 8, ahead = 30): { s: number; i: number; lat: number; d: number } {
    let best = { s: hint, i: hint, lat: 0, d: Infinity };
    const a = Math.max(0, hint - back);
    const b = Math.min(this.n - 2, hint + ahead);
    for (let i = a; i <= b; i += 1) {
      const x0 = this.x[i];
      const z0 = this.z[i];
      const dx = this.x[i + 1] - x0;
      const dz = this.z[i + 1] - z0;
      const l2 = dx * dx + dz * dz || 1;
      const t = THREE.MathUtils.clamp(((x - x0) * dx + (z - z0) * dz) / l2, 0, 1);
      const px = x0 + dx * t;
      const pz = z0 + dz * t;
      const d = Math.hypot(x - px, z - pz);
      if (d < best.d) {
        // Left of the direction (dx, dz) is (dz, -dx).
        const lat = ((x - px) * dz - (z - pz) * dx) / Math.sqrt(l2);
        best = { s: i + t * Math.sqrt(l2), i, lat, d };
      }
    }
    return best;
  }

  /** How close (x, z) comes to the first lap's line away from first-lap sample `skip` (±`window` samples): for placing things beside it. */
  clearance(x: number, z: number, skip: number, window = 30): number {
    let best = Infinity;
    const end = Math.min(this.n, this.startS + Math.round(this.lapLength) + 2);
    for (let i = 0; i < end; i += 1) {
      if (Math.abs(i - skip) < window) continue;
      const d = (this.x[i] - x) ** 2 + (this.z[i] - z) ** 2;
      if (d < best) best = d;
    }
    return Math.sqrt(best);
  }
}

/**
 * The length of the main road's first `k` points (the cool-down after the last lap, from where a lap would
 * start again). Each lap's own length includes its step from the back road onto the main road.
 */
function mainRoadLength(k: number): number {
  let l = 0;
  for (let i = 1; i < k; i += 1) l += Math.hypot(MAIN_ROAD[i][0] - MAIN_ROAD[i - 1][0], MAIN_ROAD[i][1] - MAIN_ROAD[i - 1][1]);
  return l;
}

function smoothInto(src: Float32Array, out: Float32Array, r: number): void {
  const n = src.length;
  for (let i = 0; i < n; i += 1) {
    let s = 0;
    let c = 0;
    for (let j = Math.max(0, i - r); j <= Math.min(n - 1, i + r); j += 1) {
      s += src[j];
      c += 1;
    }
    out[i] = s / c;
  }
}

// ==================================================================== textures

function canvasTex(w: number, h: number, draw: (g: CanvasRenderingContext2D) => void, repeat = false): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  draw(c.getContext('2d')!);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Weathered plywood, planks running across (for the ramps' faces). */
function plywood(): THREE.CanvasTexture {
  return canvasTex(256, 256, (g) => {
    g.fillStyle = '#a5824f';
    g.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1600; i += 1) {
      const v = Math.random();
      g.fillStyle = `rgba(${v < 0.5 ? '70,48,24' : '210,180,130'},${0.05 + Math.random() * 0.08})`;
      g.fillRect(Math.random() * 256, Math.random() * 256, 1 + Math.random() * 40, 1 + Math.random() * 2);
    }
    g.fillStyle = 'rgba(40,28,14,0.55)';
    for (let y = 0; y < 256; y += 64) g.fillRect(0, y, 256, 2);
    // Dust from the tyres.
    const grd = g.createLinearGradient(0, 0, 256, 0);
    grd.addColorStop(0, 'rgba(120,100,70,0.35)');
    grd.addColorStop(0.5, 'rgba(120,100,70,0)');
    grd.addColorStop(1, 'rgba(120,100,70,0.35)');
    g.fillStyle = grd;
    g.fillRect(0, 0, 256, 256);
  }, true);
}

function hazard(): THREE.CanvasTexture {
  return canvasTex(128, 32, (g) => {
    g.fillStyle = '#f2c84b';
    g.fillRect(0, 0, 128, 32);
    g.fillStyle = '#151515';
    for (let i = -32; i < 160; i += 32) {
      g.beginPath();
      g.moveTo(i, 32);
      g.lineTo(i + 16, 32);
      g.lineTo(i + 32, 0);
      g.lineTo(i + 16, 0);
      g.closePath();
      g.fill();
    }
  }, true);
}

function chequer(cols: number, rows: number, px = 32): THREE.CanvasTexture {
  return canvasTex(cols * px, rows * px, (g) => {
    for (let r = 0; r < rows; r += 1) {
      for (let c = 0; c < cols; c += 1) {
        g.fillStyle = (r + c) % 2 ? '#111' : '#f4f4f2';
        g.fillRect(c * px, r * px, px, px);
      }
    }
  });
}

/** A banner: a chequered band top and bottom, the words in the middle. */
function bannerTex(title: string, sub: string, bg: string): THREE.CanvasTexture {
  return canvasTex(1024, 160, (g) => {
    g.fillStyle = bg;
    g.fillRect(0, 0, 1024, 160);
    for (let c = 0; c < 64; c += 1) {
      for (let r = 0; r < 2; r += 1) {
        g.fillStyle = (r + c) % 2 ? '#111' : '#f4f4f2';
        g.fillRect(c * 16, r * 8, 16, 8);
        g.fillRect(c * 16, 144 + r * 8, 16, 8);
      }
    }
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.fillStyle = '#fff';
    g.strokeStyle = 'rgba(0,0,0,0.6)';
    g.lineWidth = 8;
    g.font = 'italic 900 64px "Segoe UI", Arial, sans-serif';
    g.strokeText(title, 512, sub ? 66 : 80);
    g.fillText(title, 512, sub ? 66 : 80);
    if (sub) {
      g.font = '700 26px "Segoe UI", Arial, sans-serif';
      g.fillStyle = '#ffe9a8';
      g.fillText(sub, 512, 116);
    }
  });
}

/** An arrow board for a bend: white chevrons on red, pointing the way the course turns (+1 left). */
function chevronTex(dir: 1 | -1): THREE.CanvasTexture {
  return canvasTex(256, 96, (g) => {
    g.fillStyle = '#c8202e';
    g.fillRect(0, 0, 256, 96);
    g.fillStyle = '#f7f7f2';
    for (let k = 0; k < 3; k += 1) {
      const cx = 52 + k * 76;
      const s = dir > 0 ? -1 : 1;
      g.beginPath();
      g.moveTo(cx - 22 * s, 12);
      g.lineTo(cx + 8 * s, 12);
      g.lineTo(cx + 34 * s, 48);
      g.lineTo(cx + 8 * s, 84);
      g.lineTo(cx - 22 * s, 84);
      g.lineTo(cx + 4 * s, 48);
      g.closePath();
      g.fill();
    }
    g.strokeStyle = '#111';
    g.lineWidth = 6;
    g.strokeRect(3, 3, 250, 90);
  });
}

/** A banner readable from both sides: two planes back to back (one double-sided plane reads mirrored from behind). */
function twoFaced(w: number, h: number, map: THREE.Texture): THREE.Mesh[] {
  const mat = new THREE.MeshStandardMaterial({ map, roughness: 0.6 });
  const front = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  const back = new THREE.Mesh(new THREE.PlaneGeometry(w, h), mat);
  front.position.z = 0.01;
  back.position.z = -0.01;
  back.rotation.y = Math.PI;
  return [front, back];
}

/** Merges a group's meshes (one per material) and moves them into `into`. */
function mergeStaticInto(g: THREE.Group, into: THREE.Group): void {
  mergeStatic(g, []);
  for (const m of [...g.children]) {
    m.castShadow = true;
    m.receiveShadow = true;
    into.add(m);
  }
}

// ==================================================================== shared pieces

const mats = {
  metal: new THREE.MeshStandardMaterial({ color: '#8d939a', metalness: 0.8, roughness: 0.35 }),
  dark: new THREE.MeshStandardMaterial({ color: '#2a2c30', metalness: 0.5, roughness: 0.55 }),
  rampSide: new THREE.MeshStandardMaterial({ color: '#5a4630', roughness: 0.9 }),
  tyre: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.85 }),
  barrier: new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 0.55 }),
  cone: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.6 }),
  white: new THREE.MeshStandardMaterial({ color: '#f2f2ee', roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 }),
  board: new THREE.MeshStandardMaterial({ color: '#2a2c30', roughness: 0.7 }),
};
let rampTop: THREE.MeshStandardMaterial | null = null;
let rampLip: THREE.MeshStandardMaterial | null = null;
const chevrons: Partial<Record<1 | -1, THREE.MeshStandardMaterial>> = {};

/** Three car tyres stacked, axis up (the stand-in when the Poly Haven tyre isn't loaded). */
function tyreStackGeo(): THREE.BufferGeometry {
  const r = 0.3;
  const w = 0.16;
  const prof = [[0.17, -w / 2], [r - 0.04, -w / 2], [r, -w / 2 + 0.04], [r, w / 2 - 0.04], [r - 0.04, w / 2], [0.17, w / 2]].map(([a, b]) => new THREE.Vector2(a, b));
  const one = new THREE.LatheGeometry(prof, 18);
  const parts = [0, 1, 2].map((i) => one.clone().translate(0, w / 2 + i * w, 0));
  const g = new THREE.BufferGeometry();
  const pos: number[] = [];
  const nor: number[] = [];
  for (const p of parts) {
    const ni = p.toNonIndexed();
    ni.computeVertexNormals();
    pos.push(...(ni.getAttribute('position').array as Float32Array));
    nor.push(...(ni.getAttribute('normal').array as Float32Array));
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return g;
}
/** A tyre stack: three Poly Haven tyres (0.3 m radius, 0.16 m thick) lying flat. */
const STACK_R = 0.3;
const TYRE_T = 0.16;
const STACK_N = 3;
const STACK_H = TYRE_T * STACK_N;
/** Tyre stacks along a wall, centre to centre (m). */
const STACK_STEP = 0.62;

/** A water-filled plastic barrier block: 1.2 m long (along Z), wider at the foot. */
function barrierGeo(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.24, 0);
  s.lineTo(0.24, 0);
  s.lineTo(0.2, 0.18);
  s.lineTo(0.12, 0.62);
  s.lineTo(-0.12, 0.62);
  s.lineTo(-0.2, 0.18);
  s.closePath();
  const g = new THREE.ExtrudeGeometry(s, { depth: 1.16, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1 });
  g.translate(0, 0, -0.58);
  g.computeVertexNormals();
  return g;
}
const BLOCK = 1.2;

/** A traffic cone with its white band, coloured per vertex. */
function coneGeo(): THREE.BufferGeometry {
  const body = new THREE.CylinderGeometry(0.03, 0.15, 0.5, 14, 4, true).translate(0, 0.27, 0).toNonIndexed();
  const base = new THREE.BoxGeometry(0.36, 0.03, 0.36).translate(0, 0.015, 0).toNonIndexed();
  const g = new THREE.BufferGeometry();
  const pos: number[] = [];
  const nor: number[] = [];
  const col: number[] = [];
  for (const [part, isBase] of [[body, false], [base, true]] as const) {
    part.computeVertexNormals();
    const p = part.getAttribute('position');
    const nn = part.getAttribute('normal');
    for (let i = 0; i < p.count; i += 1) {
      pos.push(p.getX(i), p.getY(i), p.getZ(i));
      nor.push(nn.getX(i), nn.getY(i), nn.getZ(i));
      const y = p.getY(i);
      const band = !isBase && y > 0.26 && y < 0.36;
      const c = isBase ? [0.9, 0.3, 0.04] : band ? [0.95, 0.95, 0.92] : [1, 0.34, 0.03];
      col.push(...c);
    }
  }
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** Grid slots, relative to the start line: metres along (negative: behind) and to the left. Two by two, a buggy's length apart. */
export const GRID: { s: number; lat: number }[] = [
  { s: -3.5, lat: 1.3 }, { s: -6.5, lat: -1.3 },
  { s: -9.5, lat: 1.3 }, { s: -12.5, lat: -1.3 },
  { s: -15.5, lat: 1.3 }, { s: -18.5, lat: -1.3 },
];

/** The surface height at (x, z): roads and ramps (anything static) or else the ground. */
export function surfaceY(ground: CampusGround, physics: PhysicsWorld, x: number, z: number): number {
  const t = ground.heightAt(x, z);
  const hit = physics.groundHeight(x, z, t + 2.5);
  return hit !== null && hit > t - 0.5 ? hit : t;
}

// ==================================================================== the course (per race)

interface Cone {
  body: RAPIER.RigidBody;
  home: THREE.Vector3;
}

/**
 * The start gantry and grid, ramps, tyre walls, barriers, arrow boards, the side roads closed off, cones:
 * put up for a race, taken down after it.
 */
export class RaceCourse {
  readonly group = new THREE.Group();
  /** The middle of the start line on the road, and the way the race goes there. */
  readonly startAt = new THREE.Vector3();
  readonly startHeading: number;
  private colliders: RAPIER.Collider[] = [];
  private own = new Set<number>();
  private cones: Cone[] = [];
  private lamps: THREE.MeshStandardMaterial[] = [];
  private fields: PropField[] = [];
  /** The drop-in ramp as built (for tests): where along the line it runs and its two ends. */
  drop: { s0: number; s1: number; top0: number; top1: number; start: THREE.Vector3; end: THREE.Vector3 } | null = null;
  /** For tests: what was put up. */
  readonly counts = { tyres: 0, barriers: 0, drums: 0, boards: 0, cones: 0, closures: 0 };
  private coneMesh: THREE.InstancedMesh | null = null;
  private physics: PhysicsWorld;
  private ground: CampusGround;
  private route: RaceRoute;
  private m4 = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private one = new THREE.Vector3(1, 1, 1);

  constructor(scene: THREE.Scene, ground: CampusGround, physics: PhysicsWorld, route: RaceRoute, laps: number) {
    this.physics = physics;
    this.ground = ground;
    this.route = route;
    this.group.name = 'race-course';
    scene.add(this.group);
    const s = route.startS;
    const p = route.point(s, 0, new THREE.Vector3());
    this.startHeading = route.heading(s);
    this.startAt.set(p.x, surfaceY(ground, physics, p.x, p.z), p.z);
    // Placed first, while only the campus is there to bump into: then what is put up next.
    const tyres: { x: number; z: number; c: number }[] = [];
    const boards: { x: number; z: number; face: number; dir: 1 | -1 }[] = [];
    this.planBends(tyres, boards);
    const closures = this.planClosures();
    const cones = this.planCones();
    this.buildGantry(laps);
    for (const r of RAMPS) if (r.built) this.buildRamp(r);
    this.buildDrop();
    this.buildTyres(tyres);
    this.buildBoards(boards);
    this.buildClosures(closures);
    this.buildCrowdBarriers();
    this.buildCones(cones);
    for (const f of this.fields) this.group.add(f.group);
  }

  /** A collider of the course's own (taken away with it). */
  private keep(c: RAPIER.Collider | null): void {
    if (!c) return;
    this.colliders.push(c);
    this.own.add(c.handle);
  }

  /** Is there room at (x, z) for something `r` across (nothing of the campus's standing there)? */
  private free(x: number, z: number, r: number, h = 1.2): boolean {
    const y = this.ground.heightAt(x, z);
    let hit = false;
    const shape = new this.physics.R.Cylinder(h / 2, r);
    this.physics.world.intersectionsWithShape({ x, y: y + 0.15 + h / 2, z }, { x: 0, y: 0, z: 0, w: 1 }, shape, (c) => {
      if (c.handle === this.physics.terrainCollider.handle || this.own.has(c.handle)) return true;
      hit = true;
      return false;
    }, undefined, groups(GROUP.VEHICLE, GROUP.STATIC));
    return !hit;
  }

  // ---------------------------------------------------------------- the start gantry and the grid
  /**
   * The gantry over the main road at the start line (it is the finish too): two posts, a beam with the start
   * lights facing the grid, the race banner on both faces; the line and the grid slots painted on the road.
   */
  private buildGantry(laps: number): void {
    const route = this.route;
    const s = route.startS;
    const p = this.startAt;
    const i = route.index(s);
    const tx = route.tx[i];
    const tz = route.tz[i];
    const y0 = p.y;
    const span = 4;
    const h = 4.4;
    for (const side of [1, -1]) {
      const x = p.x + tz * span * side;
      const z = p.z - tx * span * side;
      const y = surfaceY(this.ground, this.physics, x, z);
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, h + (y0 - y), 10), mats.metal);
      post.position.set(x, y + (h + (y0 - y)) / 2, z);
      post.castShadow = true;
      this.group.add(post);
      const foot = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.12, 0.5), mats.dark);
      foot.position.set(x, y + 0.06, z);
      this.group.add(foot);
      this.keep(this.physics.addCylinder(x, y, z, (h + (y0 - y)) / 2, 0.12));
    }
    // Beam, banner and lights, built along local X (across the road) and placed.
    const top = new THREE.Group();
    top.position.set(p.x, y0, p.z);
    top.rotation.y = this.startHeading;
    const beam = new THREE.Mesh(new THREE.BoxGeometry(span * 2 + 0.3, 0.32, 0.32), mats.dark);
    beam.position.y = h - 0.1;
    beam.castShadow = true;
    top.add(beam);
    for (const b of twoFaced(span * 2 - 0.4, 0.95, bannerTex('WRC GO-KART GRAND PRIX', `MAIN ROAD  ·  WRC GROUND  ·  RING ROAD  ·  ${laps} LAPS`, '#b3122b'))) {
      b.position.y = h - 0.78;
      top.add(b);
    }
    // Four light pods facing the grid (behind the line, -Z): three red, then green for the start.
    for (let k = 0; k < 4; k += 1) {
      const pod = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.34, 0.22), mats.dark);
      const x = (k - 1.5) * 0.46;
      pod.position.set(x, h + 0.25, 0);
      top.add(pod);
      const lamp = new THREE.MeshStandardMaterial({ color: k < 3 ? '#3a0a0a' : '#0a3a12', emissive: k < 3 ? '#ff2a1a' : '#2aff5a', emissiveIntensity: 0, roughness: 0.3 });
      const disc = new THREE.Mesh(new THREE.CircleGeometry(0.12, 18), lamp);
      disc.position.set(x, h + 0.25, -0.115);
      disc.rotation.y = Math.PI;
      top.add(disc);
      this.lamps.push(lamp);
    }
    this.group.add(top);
    // The start line and the grid slots, painted on the road.
    const line = new THREE.Mesh(new THREE.PlaneGeometry(5.2, 0.5), new THREE.MeshStandardMaterial({ map: chequer(26, 2, 16), roughness: 0.7, polygonOffset: true, polygonOffsetFactor: -2 }));
    line.rotation.set(-Math.PI / 2, 0, 0);
    const lineHolder = new THREE.Group();
    lineHolder.position.set(p.x, y0 + 0.025, p.z);
    lineHolder.rotation.y = this.startHeading;
    lineHolder.add(line);
    this.group.add(lineHolder);
    for (const g of GRID) {
      const q = route.point(s + g.s, g.lat, new THREE.Vector3());
      const slot = new THREE.Group();
      slot.position.set(q.x, surfaceY(this.ground, this.physics, q.x, q.z) + 0.025, q.z);
      slot.rotation.y = this.startHeading;
      for (const [w, d, x, z] of [[1.9, 0.1, 0, 1.55], [0.1, 0.7, 0.95, 1.25], [0.1, 0.7, -0.95, 1.25]] as const) {
        const m = new THREE.Mesh(new THREE.PlaneGeometry(w, d), mats.white);
        m.rotation.x = -Math.PI / 2;
        m.position.set(x, 0, z);
        slot.add(m);
      }
      this.group.add(slot);
    }
    // Oil drums either side of the line.
    for (const side of [1, -1]) {
      for (const [ds, dl] of [[0.6, 0], [-0.4, 0.5]]) {
        const q = route.point(s + ds, side * (span + 0.9 + dl), new THREE.Vector3());
        if (this.free(q.x, q.z, 0.3)) this.drum(q.x, q.z, ds * 3);
      }
    }
  }

  /** 0: dark; 1-3: that many reds; 4: green (go). */
  setLights(stage: number): void {
    this.lamps.forEach((m, k) => {
      m.emissiveIntensity = stage === 4 ? (k === 3 ? 3 : 0) : k < stage ? 3 : 0;
    });
  }

  // ---------------------------------------------------------------- the drop-in ramp
  /**
   * The way down the bank into the ground crosses it at a slant: under the buggies the terrain is a cliff
   * about 30° steep running diagonally across the track (one edge up to 1.8 m higher than the other). A plywood
   * ramp is laid over it instead: along each lane the surface eases from the terrain at the top to the terrain
   * at the bottom (a smoothstep, so both ends blend in), and it never dips below the terrain (a rounded top edge
   * is followed, the cliff filled). It is a triangle mesh for the physics, the same shape drawn with plywood and
   * side skirts, with low rails along both edges. Every lap uses the one ramp.
   */
  private buildDrop(): void {
    const route = this.route;
    const ground = this.ground;
    const s0 = route.groundS + DROP_START;
    const s1 = route.groundS + DROP_END;
    const nS = Math.round(s1 - s0) + 1;
    const lats = [-DROP_HALF, -DROP_HALF / 2, 0, DROP_HALF / 2, DROP_HALF];
    const nL = lats.length;
    const v = new THREE.Vector3();
    const terrain = (s: number, lat: number) => {
      route.point(s, lat, v);
      return ground.heightAt(v.x, v.z);
    };
    const top = lats.map((lat) => terrain(s0, lat));
    const bottom = lats.map((lat) => terrain(s1, lat));
    // The surface, row by row down the slope (world positions).
    const grid: THREE.Vector3[] = [];
    for (let i = 0; i < nS; i += 1) {
      const s = s0 + ((s1 - s0) * i) / (nS - 1);
      const f = i / (nS - 1);
      const e = f * f * (3 - 2 * f);
      lats.forEach((lat, j) => {
        const want = top[j] + (bottom[j] - top[j]) * e;
        const p = route.point(s, lat, new THREE.Vector3());
        p.y = Math.max(ground.heightAt(p.x, p.z) + 0.03, want);
        grid.push(p);
      });
    }
    const at = (i: number, j: number) => grid[i * nL + j];
    const pos: number[] = [];
    const uvs: number[] = [];
    const idx: number[] = [];
    grid.forEach((p, k) => {
      pos.push(p.x, p.y, p.z);
      uvs.push((lats[k % nL] + DROP_HALF) / 2, Math.floor(k / nL) / 2);
    });
    for (let i = 0; i < nS - 1; i += 1) {
      for (let j = 0; j < nL - 1; j += 1) {
        const a = i * nL + j;
        const b = a + 1;
        const c = a + nL;
        const d = c + 1;
        // Lanes run left (+lat) to right; rows run down the slope. Counter-clockwise seen from above.
        idx.push(a, c, b, b, c, d);
      }
    }
    // Make the winding face up whichever way the line turns here.
    const n = new THREE.Vector3().crossVectors(at(1, 0).clone().sub(at(0, 0)), at(0, 1).clone().sub(at(0, 0)));
    if (n.y < 0) for (let k = 0; k < idx.length; k += 3) [idx[k + 1], idx[k + 2]] = [idx[k + 2], idx[k + 1]];
    const R = this.physics.R;
    this.keep(this.physics.world.createCollider(
      R.ColliderDesc.trimesh(new Float32Array(pos), new Uint32Array(idx)).setFriction(0.9).setCollisionGroups(groups(GROUP.STATIC, 0xffff)),
    ));
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(idx);
    geo.computeVertexNormals();
    // Skirts down the two edges to the terrain (and a little into it), where the ramp stands proud.
    const skirt: number[] = [];
    for (const j of [0, nL - 1]) {
      for (let i = 0; i < nS - 1; i += 1) {
        const p = at(i, j);
        const q = at(i + 1, j);
        const pg = new THREE.Vector3(p.x, ground.heightAt(p.x, p.z) - 0.2, p.z);
        const qg = new THREE.Vector3(q.x, ground.heightAt(q.x, q.z) - 0.2, q.z);
        skirt.push(...[p, pg, q, q, pg, qg].flatMap((w) => [w.x, w.y, w.z]));
      }
    }
    // Low timber rails along both edges, so a buggy knocked sideways stays on the ramp (a box collider each length);
    // not along its first metres, level with the road, where buggies turn onto it (the inside rail's end tripped them).
    const rails: THREE.BufferGeometry[] = [];
    for (const j of [0, nL - 1]) {
      for (let i = 5; i < nS - 1; i += 1) {
        const p = at(i, j);
        const q = at(i + 1, j);
        const len = p.distanceTo(q);
        const mid = p.clone().add(q).multiplyScalar(0.5);
        const quat = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), q.clone().sub(p).normalize());
        // Raised so its bottom sits on the edge, centred just inside it.
        const inward = new THREE.Vector3(j === 0 ? 1 : -1, 0, 0).applyQuaternion(quat).multiplyScalar(0.06);
        const c = mid.add(inward).add(new THREE.Vector3(0, RAIL_H / 2, 0));
        const box = R.ColliderDesc.cuboid(0.06, RAIL_H / 2, len / 2 + 0.02).setTranslation(c.x, c.y, c.z).setRotation(quat)
          .setFriction(0.3).setCollisionGroups(groups(GROUP.STATIC, 0xffff));
        this.keep(this.physics.world.createCollider(box));
        rails.push(new THREE.BoxGeometry(0.12, RAIL_H, len + 0.04).applyQuaternion(quat).translate(c.x, c.y, c.z));
      }
    }
    if (rails.length) {
      const rg = new THREE.Group();
      for (const g of rails) rg.add(new THREE.Mesh(g, mats.rampSide));
      mergeStaticInto(rg, this.group);
    }
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(skirt, 3));
    sg.computeVertexNormals();
    rampTop ??= new THREE.MeshStandardMaterial({ map: plywood(), roughness: 0.85 });
    const topMesh = new THREE.Mesh(geo, rampTop);
    const sideMesh = new THREE.Mesh(sg, new THREE.MeshStandardMaterial({ color: '#5a4630', roughness: 0.9, side: THREE.DoubleSide }));
    for (const m of [topMesh, sideMesh]) {
      m.castShadow = true;
      m.receiveShadow = true;
      this.group.add(m);
    }
    this.drop = { s0, s1, top0: at(0, 2).y, top1: at(nS - 1, 2).y, start: at(0, 2).clone(), end: at(nS - 1, 2).clone() };
  }

  // ---------------------------------------------------------------- ramps
  private buildRamp(r: Ramp): void {
    rampTop ??= new THREE.MeshStandardMaterial({ map: plywood(), roughness: 0.85 });
    rampLip ??= new THREE.MeshStandardMaterial({ map: hazard(), roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 });
    const [fx, fz] = r.dir;
    // Across: left of the direction.
    const lx = fz;
    const lz = -fx;
    const y0 = this.ground.heightAt(r.at[0], r.at[1]) - 0.04;
    const w = r.width / 2;
    const P = (d: number, side: number, h: number) => new THREE.Vector3(fx * d + lx * w * side, h, fz * d + lz * w * side);
    const top: number[] = [];
    const topUv: number[] = [];
    const sides: number[] = [];
    const tri = (arr: number[], ...v: THREE.Vector3[]) => {
      for (const p of v) arr.push(p.x, p.y, p.z);
    };
    for (let k = 0; k < r.profile.length - 1; k += 1) {
      const [d0, h0] = r.profile[k];
      const [d1, h1] = r.profile[k + 1];
      const a = P(d0, 1, h0);
      const b = P(d0, -1, h0);
      const c = P(d1, 1, h1);
      const d = P(d1, -1, h1);
      // Counter-clockwise seen from above (a, c on the left edge; b, d on the right).
      tri(top, a, b, c, b, d, c);
      const u0 = d0 / 2;
      const u1 = d1 / 2;
      topUv.push(0, u0, w, u0, 0, u1, w, u0, w, u1, 0, u1);
      // Side walls down to the ground, facing out (both sides).
      for (const side of [1, -1]) {
        const t0 = P(d0, side, h0);
        const t1 = P(d1, side, h1);
        const g0 = P(d0, side, 0);
        const g1 = P(d1, side, 0);
        if (side > 0) tri(sides, g0, t0, t1, g0, t1, g1);
        else tri(sides, g0, t1, t0, g0, g1, t1);
      }
      // Physics: each piece is convex.
      const pts = new Float32Array([a, b, c, d, P(d0, 1, 0), P(d0, -1, 0), P(d1, 1, 0), P(d1, -1, 0)].flatMap((p) => [p.x, p.y, p.z]));
      this.keep(this.physics.addConvex(pts, r.at[0], y0, r.at[1]));
    }
    const tg = new THREE.BufferGeometry();
    tg.setAttribute('position', new THREE.Float32BufferAttribute(top, 3));
    tg.setAttribute('uv', new THREE.Float32BufferAttribute(topUv, 2));
    tg.computeVertexNormals();
    const sg = new THREE.BufferGeometry();
    sg.setAttribute('position', new THREE.Float32BufferAttribute(sides, 3));
    sg.computeVertexNormals();
    const holder = new THREE.Group();
    holder.position.set(r.at[0], y0, r.at[1]);
    const tm = new THREE.Mesh(tg, rampTop);
    const sm = new THREE.Mesh(sg, mats.rampSide);
    for (const m of [tm, sm]) {
      m.castShadow = true;
      m.receiveShadow = true;
      holder.add(m);
    }
    // Hazard stripes along the lip.
    const lipH = r.profile.find(([d]) => d === r.lip)?.[1] ?? 1;
    const stripe = new THREE.Mesh(new THREE.PlaneGeometry(r.width, 0.35), rampLip.clone());
    const lipTex = (rampLip.map as THREE.Texture).clone();
    lipTex.repeat.set(r.width / 1.2, 1);
    lipTex.needsUpdate = true;
    (stripe.material as THREE.MeshStandardMaterial).map = lipTex;
    stripe.rotation.set(-Math.PI / 2, 0, 0);
    const lipHolder = new THREE.Group();
    lipHolder.position.set(fx * (r.lip - 0.18), lipH + 0.012, fz * (r.lip - 0.18));
    lipHolder.rotation.y = Math.atan2(fx, fz);
    lipHolder.add(stripe);
    holder.add(lipHolder);
    this.group.add(holder);
  }

  // ---------------------------------------------------------------- bends: arrow boards and tyre walls
  /**
   * The bends of the first lap (more than about 35° within 24 m): an arrow board on the outside at the apex
   * (two or three along a long one), facing the buggies coming in, and for the sharp ones (over 50°) a wall of
   * tyre stacks along the outside. Nothing goes where the campus has something standing, or close to another
   * part of the course.
   */
  private planBends(tyres: { x: number; z: number; c: number }[], boards: { x: number; z: number; face: number; dir: 1 | -1 }[]): void {
    const route = this.route;
    const s0 = route.startS + 5;
    const s1 = Math.min(route.n - 13, route.startS + Math.round(route.lapLength));
    const turn = (i: number) => {
      const a = i - 12;
      const b = i + 12;
      return Math.atan2(route.tx[a] * route.tz[b] - route.tz[a] * route.tx[b], route.tx[a] * route.tx[b] + route.tz[a] * route.tz[b]);
    };
    // Bends: runs of samples turning more than 35° over ±12 m, each with its apex (sharpest point).
    const bends: { from: number; to: number; apex: number; angle: number }[] = [];
    let cur: { from: number; to: number; apex: number; angle: number } | null = null;
    for (let i = s0; i < s1; i += 1) {
      const t = turn(i);
      if (Math.abs(t) > 0.6 && (!cur || Math.sign(t) === Math.sign(cur.angle))) {
        if (!cur) cur = { from: i, to: i, apex: i, angle: t };
        cur.to = i;
        if (Math.abs(t) > Math.abs(cur.angle)) {
          cur.angle = t;
          cur.apex = i;
        }
      } else if (cur) {
        bends.push(cur);
        cur = null;
      }
    }
    if (cur) bends.push(cur);
    const v = new THREE.Vector3();
    let ci = 0;
    for (const b of bends) {
      // Outside the bend: right of the line for a left-hander (atan2 > 0 turns toward -X: the right? see k).
      const left = route.k[b.apex] > 0;
      const out = left ? -1 : 1;
      const spots = b.to - b.from > 22 ? [b.apex - 9, b.apex, b.apex + 9] : [b.apex];
      for (const s of spots) {
        const i = route.index(s);
        const lat = out * (route.half[i] + 2.4);
        route.point(s, lat, v);
        if (route.clearance(v.x, v.z, i) < route.half[i] + 2.5 || !this.free(v.x, v.z, 0.6, 1.6)) continue;
        // Facing the buggies coming in: toward a point 14 m back along the line.
        const back = route.point(s - 14, 0, new THREE.Vector3());
        boards.push({ x: v.x, z: v.z, face: Math.atan2(back.x - v.x, back.z - v.z), dir: left ? 1 : -1 });
      }
      if (Math.abs(b.angle) < 0.9) continue;
      // A tyre wall round the outside from before the apex to after it.
      for (let s = b.apex - 9; s <= b.apex + 9; s += STACK_STEP) {
        const i = route.index(s);
        route.point(s, out * (route.half[i] + 1.1), v);
        if (route.clearance(v.x, v.z, i) < route.half[i] + 1.3 || !this.free(v.x, v.z, 0.28, 0.9)) continue;
        tyres.push({ x: v.x, z: v.z, c: ci % 7 === 3 ? 1 : 0 });
        ci += 1;
      }
    }
    // A tyre wall across the road where the race turns off it down into the ground (it carries on south-west).
    const [ax, az] = MAIN_ROAD[MAIN_ROAD.length - 1];
    const rx = -96.9 - ax;
    const rz = -5.7 - az;
    const rl = Math.hypot(rx, rz);
    const [bx, bz] = [ax + (rx / rl) * 7, az + (rz / rl) * 7];
    for (let k = -4; k <= 4; k += 1) tyres.push({ x: bx + (rz / rl) * k * STACK_STEP, z: bz - (rx / rl) * k * STACK_STEP, c: k % 3 === 0 ? 1 : 0 });
  }

  private buildTyres(list: { x: number; z: number; c: number }[]): void {
    const real = hasProp('old_tyre');
    // Full tyres near the camera, the light ones beyond (hundreds of them line the bends).
    const field = real ? new PropField('old_tyre', 140, list.length * STACK_N, true, 18) : null;
    const tm = real ? null : new THREE.InstancedMesh(tyreStackGeo(), mats.tyre, list.length);
    const rot = new THREE.Matrix4();
    list.forEach((t, k) => {
      const y = this.ground.heightAt(t.x, t.z) - 0.02;
      if (field) {
        // The Poly Haven tyre stands on its tread (axis along Z): laid flat, four high, each turned a little.
        for (let j = 0; j < STACK_N; j += 1) {
          const m = placeAt(t.x, y + TYRE_T / 2 + j * TYRE_T, t.z, k * 1.7 + j * 0.9);
          m.multiply(rot.makeRotationX(Math.PI / 2));
          field.add(m);
        }
      } else {
        this.m4.makeRotationY(k * 1.7).setPosition(t.x, y, t.z);
        tm!.setMatrixAt(k, this.m4);
        tm!.setColorAt(k, new THREE.Color(t.c ? '#e9e9e6' : '#151515'));
      }
      this.keep(this.physics.addCylinder(t.x, y, t.z, STACK_H / 2, STACK_R));
    });
    if (field) {
      this.fields.push(field);
    } else if (tm) {
      tm.castShadow = true;
      tm.receiveShadow = true;
      tm.computeBoundingSphere();
      this.group.add(tm);
    }
    this.counts.tyres = list.length;
  }

  private buildBoards(list: { x: number; z: number; face: number; dir: 1 | -1 }[]): void {
    const boardGeo = new THREE.BoxGeometry(1.7, 0.64, 0.05);
    const postGeo = new THREE.CylinderGeometry(0.04, 0.04, 1.5, 8);
    for (const b of list) {
      chevrons[b.dir] ??= new THREE.MeshStandardMaterial({ map: chevronTex(b.dir), roughness: 0.5 });
      const y = this.ground.heightAt(b.x, b.z);
      const holder = new THREE.Group();
      holder.position.set(b.x, y, b.z);
      holder.rotation.y = b.face;
      // The board's +Z face toward the buggies; box faces: +x, -x, +y, -y, +z, -z.
      const board = new THREE.Mesh(boardGeo, [mats.board, mats.board, mats.board, mats.board, chevrons[b.dir]!, mats.board]);
      board.position.y = 1.15;
      board.castShadow = true;
      holder.add(board);
      for (const side of [-0.6, 0.6]) {
        const post = new THREE.Mesh(postGeo, mats.metal);
        post.position.set(side, 0.75, -0.04);
        holder.add(post);
      }
      this.group.add(holder);
      this.keep(this.physics.addBox({ x: b.x, y: y + 0.75, z: b.z, hx: 0.85, hy: 0.75, hz: 0.06, rotY: b.face }, 0.5));
    }
    this.counts.boards = list.length;
  }

  // ---------------------------------------------------------------- side roads closed off
  private planClosures(): { x: number; z: number; a: number }[][] {
    const out: { x: number; z: number; a: number }[][] = [];
    for (const c of CLOSURES) {
      const [dx, dz] = c.dir;
      const l = Math.hypot(dx, dz) || 1;
      // Across the side road; a barrier's length (its X) runs across: a turn about Y by a takes +X to (cos a, -sin a).
      const ax = dz / l;
      const az = -dx / l;
      const a = Math.atan2(-az, ax);
      const row: { x: number; z: number; a: number }[] = [];
      for (const k of [-1.6, 0, 1.6]) row.push({ x: c.at[0] + ax * k, z: c.at[1] + az * k, a });
      out.push(row);
    }
    return out;
  }

  private buildClosures(rows: { x: number; z: number; a: number }[][]): void {
    const real = hasProp('concrete_road_barrier');
    const field = real ? new PropField('concrete_road_barrier', 160, rows.length * 3 + 8, true, 35) : null;
    const blocks: { x: number; z: number; a: number }[] = [];
    for (const row of rows) {
      for (const b of row) {
        const y = this.ground.heightAt(b.x, b.z);
        if (field) field.add(placeAt(b.x, y - 0.02, b.z, b.a));
        else blocks.push(b);
        // Its length along local X (1.54 m), 0.83 m high, 0.63 m deep.
        this.keep(this.physics.addBox({ x: b.x, y: y + 0.41, z: b.z, hx: 0.77, hy: 0.41, hz: 0.3, rotY: b.a }, 0.6));
      }
      // An oil drum at each end.
      const [first, last] = [row[0], row[row.length - 1]];
      const ex = (last.x - first.x) / 3.2;
      const ez = (last.z - first.z) / 3.2;
      for (const [x, z] of [[first.x - ex * 1.25, first.z - ez * 1.25], [last.x + ex * 1.25, last.z + ez * 1.25]]) {
        if (this.free(x, z, 0.3)) this.drum(x, z, x * 0.37);
      }
    }
    if (field) this.fields.push(field);
    else if (blocks.length) this.plasticBlocks(blocks.map((b) => ({ x: b.x, z: b.z, a: b.a + Math.PI / 2, red: true })));
    this.counts.closures = rows.length;
    this.counts.barriers += rows.length * 3;
  }

  /** An oil drum (the Poly Haven barrel), standing. */
  private drumField: PropField | null = null;
  private drum(x: number, z: number, turn: number): void {
    if (!hasProp('Barrel_01')) return;
    if (!this.drumField) {
      this.drumField = new PropField('Barrel_01', 120, 60, true, 30);
      this.fields.push(this.drumField);
    }
    const y = this.ground.heightAt(x, z);
    this.drumField.add(placeAt(x, y - 0.01, z, turn));
    this.keep(this.physics.addCylinder(x, y, z, 0.44, 0.28));
    this.counts.drums += 1;
  }

  // ---------------------------------------------------------------- crowd barriers
  /** Red and white plastic barriers between the course and the crowds on the ground and at the start line. */
  private buildCrowdBarriers(): void {
    const route = this.route;
    const runs: [number, number, number][] = [];
    // In front of the stands: the stands side of the kicker's straight (left of the line: running +u, left is -v).
    const kick = route.lips.find((l) => l.ramp.name === 'kicker');
    if (kick) runs.push([kick.s - 22, kick.s + 16, 1]);
    // Both sides of the road beyond the start line, where the start's crowd stands.
    runs.push([route.startS + 3, route.startS + 13, 1], [route.startS + 3, route.startS + 13, -1]);
    const blocks: { x: number; z: number; a: number; red: boolean }[] = [];
    const v = new THREE.Vector3();
    for (const [a, b, side] of runs) {
      let k = 0;
      for (let s = a; s <= b; s += BLOCK) {
        const i = route.index(s);
        route.point(s, side * (route.half[i] + 0.7), v);
        if (!this.free(v.x, v.z, 0.25, 0.7)) continue;
        blocks.push({ x: v.x, z: v.z, a: Math.atan2(route.tx[i], route.tz[i]), red: k % 2 === 0 });
        k += 1;
      }
      // One collider per run (a box along the line from the first block to the last).
    }
    for (const b of blocks) this.keep(this.physics.addBox({ x: b.x, y: this.ground.heightAt(b.x, b.z) + 0.31, z: b.z, hx: 0.2, hy: 0.31, hz: BLOCK / 2, rotY: b.a }, 0.4));
    this.plasticBlocks(blocks);
  }

  private plasticBlocks(blocks: { x: number; z: number; a: number; red: boolean }[]): void {
    if (!blocks.length) return;
    const bm = new THREE.InstancedMesh(barrierGeo(), mats.barrier, blocks.length);
    const red = new THREE.Color('#d2232f');
    const white = new THREE.Color('#f1f1ec');
    blocks.forEach((b, i) => {
      const y = this.ground.heightAt(b.x, b.z);
      this.q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), b.a);
      this.m4.compose(this.p.set(b.x, y, b.z), this.q, this.one);
      bm.setMatrixAt(i, this.m4);
      bm.setColorAt(i, b.red ? red : white);
    });
    bm.castShadow = true;
    bm.receiveShadow = true;
    bm.computeBoundingSphere();
    this.group.add(bm);
    this.counts.barriers += blocks.length;
  }

  // ---------------------------------------------------------------- cones
  /** Cones along both edges of the way down the bank and of the course across the ground (not on the ramps). */
  private planCones(): [number, number][] {
    const route = this.route;
    const spots: [number, number][] = [];
    const v = new THREE.Vector3();
    const end = route.startS + Math.round(route.lapLength);
    for (let s = route.groundS - 14; s < end; s += 5) {
      const i = route.index(s);
      const [u, vv] = toUV(route.x[i], route.z[i]);
      const onGround = u > -64 && u < 57 && vv > -36 && vv < 36;
      if (!onGround) continue;
      // Along the drop-in ramp, just clear of its edges.
      const onDrop = s > route.groundS + DROP_START && s < route.groundS + DROP_END;
      const h = onDrop ? DROP_HALF + 0.5 : route.half[i] + 0.4;
      for (const side of [1, -1]) {
        route.point(s, h * side, v);
        // Not on a ramp or where the course comes back past itself.
        if (RAMPS.some((r) => r.built && Math.hypot(v.x - r.at[0], v.z - r.at[1]) < 13)) continue;
        if (route.clearance(v.x, v.z, i, 40) < route.half[i] + 1.2) continue;
        if (!this.free(v.x, v.z, 0.2, 0.5)) continue;
        spots.push([v.x, v.z]);
      }
    }
    return spots;
  }

  private buildCones(spots: [number, number][]): void {
    const R2 = this.physics.R;
    const mesh = new THREE.InstancedMesh(coneGeo(), mats.cone, Math.max(1, spots.length));
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    for (const [x, z] of spots) {
      const y = surfaceY(this.ground, this.physics, x, z);
      const body = this.physics.world.createRigidBody(R2.RigidBodyDesc.dynamic().setTranslation(x, y + 0.26, z).setLinearDamping(0.4).setAngularDamping(0.6));
      this.physics.world.createCollider(
        R2.ColliderDesc.cone(0.26, 0.16).setDensity(60).setFriction(0.7).setRestitution(0.2)
          .setCollisionGroups(groups(GROUP.DYNAMIC, GROUP.STATIC | GROUP.VEHICLE | GROUP.DYNAMIC | GROUP.PLAYER)),
        body,
      );
      body.sleep();
      this.cones.push({ body, home: new THREE.Vector3(x, y + 0.26, z) });
    }
    mesh.count = spots.length;
    this.coneMesh = mesh;
    this.group.add(mesh);
    this.syncCones(true);
    this.counts.cones = spots.length;
  }

  /** Per frame: cones follow their bodies (only the ones knocked about move), and the props near the camera are drawn in full. */
  update(cam: THREE.Vector3): void {
    this.syncCones();
    for (const f of this.fields) f.update(cam);
  }

  /** Cones (all of them, or the ones knocked about) to where their bodies are. */
  syncCones(all = false): void {
    const mesh = this.coneMesh;
    if (!mesh) return;
    let dirty = all;
    this.cones.forEach((c, i) => {
      if (!all && c.body.isSleeping()) return;
      const t = c.body.translation();
      const r = c.body.rotation();
      this.q.set(r.x, r.y, r.z, r.w);
      // The collider's cone is centred on its body; the drawn cone stands on its base.
      this.p.set(0, -0.26, 0).applyQuaternion(this.q);
      this.p.x += t.x;
      this.p.y += t.y;
      this.p.z += t.z;
      this.m4.compose(this.p, this.q, this.one);
      mesh.setMatrixAt(i, this.m4);
      dirty = true;
    });
    if (dirty) mesh.instanceMatrix.needsUpdate = true;
  }

  /** Cones back where they stood, at rest. */
  resetCones(): void {
    for (const c of this.cones) {
      c.body.setTranslation(c.home, true);
      c.body.setRotation({ x: 0, y: 0, z: 0, w: 1 }, true);
      c.body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      c.body.setAngvel({ x: 0, y: 0, z: 0 }, true);
      c.body.sleep();
    }
    this.syncCones(true);
  }

  /** Down: out of the scene and the physics world. */
  dispose(): void {
    for (const c of this.colliders) this.physics.removeCollider(c);
    for (const c of this.cones) this.physics.world.removeRigidBody(c.body);
    this.colliders = [];
    this.own.clear();
    this.cones = [];
    this.group.removeFromParent();
    this.group.traverse((o) => {
      const m = o as THREE.Mesh;
      // The prop fields' geometry is the prop models' own (shared with the campus).
      if (m.isMesh && !(m as THREE.InstancedMesh).isInstancedMesh) m.geometry.dispose();
      else if ((m as THREE.InstancedMesh).isInstancedMesh && !m.name.startsWith('prop-')) m.geometry.dispose();
    });
  }
}

export type { PropId };
