// Campus ground: a heightfield from the real elevation samples (10 m grid from SRTM,
// smoothed, bicubic), then graded the way a hillside campus is built:
//  - every building stands on its own level platform (footprint plus an apron),
//  - sports grounds, courts, parking and plazas are flattened,
//  - roads and paths follow a smoothed profile along their length,
//  - stairways climb in a straight incline between their two ends,
//  - everything else blends back into the natural slope as grass banks.
// So the campus reads as terraces at different levels, high and low, joined by
// banks, roads and steps. It also keeps a surface-class grid for footsteps and tree
// placement, and provides the subset of the forest TerrainData interface the
// player, camera and physics use.

import { DATA, WORLD_HALF, centroid, orientedRect, pointInPoly, polyArea, segDist, type BuildingData, type Pt } from './geo.ts';
import type { SurfaceKind } from '../world/terrain.ts';

/** Vertices per side: 2 m cells, fine enough for crisp terrace banks. */
export const GROUND_N = 421;

/** Surface classes painted into the class grid (red channel codes). */
export const CLS = { soil: 0, grass: 1, paved: 2, path: 3, building: 4, pitch: 5, water: 6, road: 7 } as const;

/** One grading constraint: a level or profiled surface over a polygon or a line corridor. */
interface Grade {
  /** Higher wins where two constraints overlap. */
  prio: number;
  /** Extra flat margin around the shape (m). */
  apron: number;
  /** Width of the blend back into the natural ground (m). */
  fall: number;
  poly?: Pt[];
  /**
   * Gives way to a road crossing it: a building's flat margin ('apron', outside the footprint), or the whole
   * platform of a building with no inside ('all': a town house mapped half a metre into the carriageway; the
   * road keeps its surface and the house's walls hide what is under them).
   */
  yieldsToRoads?: 'apron' | 'all';
  /** A road (not a footpath): it takes a building's apron where it crosses one. */
  road?: boolean;
  line?: { pts: Pt[]; half: number; s: number[]; prof: (s: number) => number };
  level?: number;
  /** A ramp across a stand: height from `lower` at the inner edge to `upper` at the outer edge. */
  ramp?: Tiers;
  bb: [number, number, number, number];
}

/**
 * Spectator tiers (the WRC parapet): a strip on the bank between an upper level and
 * a sports ground, stepped down to the field. Frame: origin at the middle of the
 * inner (field) edge, `u` along the strip, `v` from the field toward the upper side.
 */
export interface Tiers {
  ox: number;
  oz: number;
  ux: number;
  uz: number;
  vx: number;
  vz: number;
  halfLen: number;
  depth: number;
  count: number;
  lower: number;
  rise: number;
}

const ROADS = new Set(['primary', 'secondary', 'tertiary', 'residential', 'unclassified', 'service', 'track', 'pedestrian', 'living_street']);
const PATHS = new Set(['footway', 'path', 'cycleway']);

/**
 * A road or path's height along its length: the natural ground sampled every 2 m, smoothed by a straight-line
 * fit over a window (28 m for roads, 12 m for footpaths). A plain average was used before, and at either end of
 * a way, where the window is cut off, it leaned toward the side it had: on a hillside a way's end sat up to a
 * metre or more off the slope. The map splits a road into several ways and joins others to it, so those ends are
 * where roads meet, and there the two disagreed: a step or a hump across the carriageway. A line fitted to a
 * one-sided window still follows the slope to its end. `bend` adds the junction corrections (pinJunctions).
 */
class Way {
  readonly pts: Pt[];
  readonly s: number[];
  readonly road: boolean;
  readonly half: number;
  readonly len: number;
  readonly count: number;
  readonly sm: number[];
  readonly box: [number, number, number, number];
  constructor(pts: Pt[], s: number[], road: boolean, half: number, natural: (p: Pt) => number) {
    this.pts = pts;
    this.s = s;
    this.road = road;
    this.half = half;
    this.len = s[s.length - 1];
    this.box = bounds(pts);
    const step = 2;
    this.count = Math.max(2, Math.ceil(this.len / step) + 1);
    const raw: number[] = [];
    for (let i = 0; i < this.count; i += 1) raw.push(natural(this.at((i / (this.count - 1)) * this.len)));
    const win = Math.max(1, Math.round((road ? 14 : 6) / step));
    this.sm = raw.map((_, i) => {
      let sx = 0, sy = 0, sxx = 0, sxy = 0, n = 0;
      for (let j = Math.max(0, i - win); j <= Math.min(this.count - 1, i + win); j += 1) {
        const x = j - i;
        sx += x;
        sy += raw[j];
        sxx += x * x;
        sxy += x * raw[j];
        n += 1;
      }
      const den = n * sxx - sx * sx;
      const b = den > 1e-9 ? (n * sxy - sx * sy) / den : 0;
      return (sy - b * sx) / n;
    });
  }

  at(d: number): Pt {
    const { s, pts } = this;
    let i = 1;
    while (i < s.length - 1 && s[i] < d) i += 1;
    const t = (d - s[i - 1]) / Math.max(1e-6, s[i] - s[i - 1]);
    return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t];
  }

  prof(d: number): number {
    const f = (Math.min(this.len, Math.max(0, d)) / this.len) * (this.count - 1);
    const i = Math.min(this.count - 2, Math.floor(f));
    return this.sm[i] + (this.sm[i + 1] - this.sm[i]) * (f - i);
  }

  /** Nearest point of the centreline to (x, z): distance and how far along. */
  nearest(x: number, z: number): { d: number; along: number } {
    let best = Infinity;
    let along = 0;
    for (let i = 0; i < this.pts.length - 1; i += 1) {
      const r = segDist(x, z, this.pts[i], this.pts[i + 1]);
      if (r.d < best) {
        best = r.d;
        along = this.s[i] + (this.s[i + 1] - this.s[i]) * r.t;
      }
    }
    return { d: best, along };
  }

  /** Raises the profile by `by` at one end (0: start, 1: end), easing to nothing over `over` metres. */
  bend(end: 0 | 1, by: number, over: number): void {
    for (let i = 0; i < this.count; i += 1) {
      const d = (i / (this.count - 1)) * this.len;
      const from = end === 0 ? d : this.len - d;
      if (from >= over) continue;
      const u = from / over;
      this.sm[i] += by * (1 - u * u * (3 - 2 * u));
    }
  }
}

/**
 * Where ways meet, their heights agree. Each end of a way is looked up against the others: a way it runs into
 * (a side road on a main road, a footpath on a road) keeps its height and the end comes to it; where ways only
 * share their ends (one road split in two, a fork), they meet at their average. A road never bends to a footpath.
 * The end eases back to its own profile over 30 m (roads) or 12 m (footpaths).
 */
function pinJunctions(ways: Way[]): void {
  const R = 1.5;
  const fixes: { w: Way; end: 0 | 1; by: number }[] = [];
  for (const w of ways) {
    for (const end of [0, 1] as const) {
      const p = end === 0 ? w.pts[0] : w.pts[w.pts.length - 1];
      const own = w.prof(end === 0 ? 0 : w.len);
      const through: number[] = [];
      const ends: { road: boolean; h: number }[] = [];
      for (const o of ways) {
        if (o === w || (!o.road && w.road)) continue;
        if (p[0] < o.box[0] - R || p[0] > o.box[2] + R || p[1] < o.box[1] - R || p[1] > o.box[3] + R) continue;
        const n = o.nearest(p[0], p[1]);
        if (n.d > R) continue;
        const h = o.prof(n.along);
        if (n.along > R && n.along < o.len - R) through.push(h);
        else ends.push({ road: o.road, h });
      }
      let target: number | null = null;
      if (through.length) target = through.reduce((a, b) => a + b, 0) / through.length;
      else if (ends.length) {
        // A footpath meeting roads takes the roads' height; ways of one kind meet at their average.
        const top = ends.some((e) => e.road) && !w.road ? ends.filter((e) => e.road) : ends.filter((e) => e.road === w.road);
        const hs = top.map((e) => e.h);
        if (top.length && (w.road || !ends.some((e) => e.road))) hs.push(own);
        if (hs.length) target = hs.reduce((a, b) => a + b, 0) / hs.length;
      }
      if (target !== null && Math.abs(target - own) > 0.01) fixes.push({ w, end, by: target - own });
    }
  }
  // All measured on the profiles as they were, then applied.
  for (const f of fixes) f.w.bend(f.end, f.by, Math.min(f.w.road ? 30 : 12, f.w.len * 0.9));
}

export class CampusGround {
  readonly n = GROUND_N;
  readonly cell = (WORLD_HALF * 2) / (GROUND_N - 1);
  readonly origin = -WORLD_HALF;
  readonly heights: Float32Array;
  /** Elevation of world y = 0 in metres above sea level. */
  readonly datum: number;
  private dem: Float32Array;
  private demN: number;
  private demStep: number;
  private demHalf: number;
  /** Platform level of each building (world y). */
  private pads = new Map<BuildingData, number>();
  /** Stepped spectator stands. */
  readonly tiers: Tiers[] = [];
  /** Buildings standing on a stand (the WRC pavilion): they sit on the terraces, with no dirt pad. */
  readonly podiums: { b: BuildingData; t: Tiers; front: number }[] = [];
  /** Surface classes, CLS codes, `clsN`² cells over the playable square. */
  cls: Uint8Array = new Uint8Array(1);
  clsN = 1;
  /** The forest terrain's drivable road paths; the campus has none in that form (vehicles recover in place). */
  readonly roads: never[] = [];

  constructor() {
    const e = DATA.elevation;
    this.demN = e.n;
    this.demHalf = e.half;
    this.demStep = (e.half * 2) / (e.n - 1);
    // One light blur takes the stair-stepping out of the source tiles.
    let g = Float32Array.from(e.h);
    const passes = this.demStep < 30 ? 1 : 2;
    for (let pass = 0; pass < passes; pass += 1) {
      const o = new Float32Array(g.length);
      const n = e.n;
      for (let z = 0; z < n; z += 1) {
        for (let x = 0; x < n; x += 1) {
          let s = 0;
          let w = 0;
          for (let dz = -1; dz <= 1; dz += 1) {
            for (let dx = -1; dx <= 1; dx += 1) {
              const xx = Math.min(n - 1, Math.max(0, x + dx));
              const zz = Math.min(n - 1, Math.max(0, z + dz));
              const k = dx === 0 && dz === 0 ? 4 : dx === 0 || dz === 0 ? 2 : 1;
              s += g[zz * n + xx] * k;
              w += k;
            }
          }
          o[z * n + x] = s / w;
        }
      }
      g = o;
    }
    this.dem = g;
    const centre = this.demAt(0, 0);
    this.datum = e.base + centre;
    for (let i = 0; i < g.length; i += 1) g[i] -= centre;

    const n = this.n;
    const natural = new Float32Array(n * n);
    for (let zi = 0; zi < n; zi += 1) {
      for (let xi = 0; xi < n; xi += 1) {
        const x = this.origin + xi * this.cell;
        const z = this.origin + zi * this.cell;
        natural[zi * n + xi] = this.demAt(x, z) + micro(x, z);
      }
    }
    this.heights = this.grade(natural);
  }

  /** Platform level a building was given (world y), if it has one. */
  padLevel(b: BuildingData): number | undefined {
    return this.pads.get(b);
  }

  /** Height to stand or place things at: the ground, or the top of a spectator tier. */
  standAt(x: number, z: number): number {
    let y = this.heightAt(x, z);
    for (const t of this.tiers) {
      const u = (x - t.ox) * t.ux + (z - t.oz) * t.uz;
      const v = (x - t.ox) * t.vx + (z - t.oz) * t.vz;
      if (Math.abs(u) > t.halfLen || v < 0 || v > t.depth) continue;
      const k = Math.min(t.count - 1, Math.floor(v / (t.depth / t.count)));
      y = Math.max(y, t.lower + (k + 1) * t.rise);
    }
    return y;
  }

  // ------------------------------------------------------------ grading

  private grade(natural: Float32Array): Float32Array {
    const grades: Grade[] = [];
    const stepEnds: { ends: { h0: number; h1: number }; a: Pt; b: Pt }[] = [];
    const ways: Way[] = [];
    const meanOver = (pts: Pt[]) => {
      // Mean natural height over the shape: its corners plus an interior sample grid.
      let s = 0;
      let k = 0;
      for (const [x, z] of pts) {
        s += this.demAt(x, z);
        k += 1;
      }
      const bb = bounds(pts);
      const step = Math.max(2, Math.min(bb[2] - bb[0], bb[3] - bb[1]) / 6);
      for (let x = bb[0]; x <= bb[2]; x += step) {
        for (let z = bb[1]; z <= bb[3]; z += step) {
          if (!pointInPoly(x, z, pts)) continue;
          s += this.demAt(x, z);
          k += 1;
        }
      }
      return s / k;
    };
    // Building platforms.
    for (const b of DATA.buildings) {
      if (b.pts.length < 3 || Math.abs(polyArea(b.pts)) < 4) continue;
      const level = meanOver(b.pts);
      this.pads.set(b, level);
      const apron = b.inside ? 2 : 1;
      grades.push({ prio: 3, apron, yieldsToRoads: b.inside ? 'apron' : 'all', fall: b.inside ? 7 : 5, poly: b.pts, level, bb: grow(bounds(b.pts), apron + 7) });
    }
    // Sports grounds, courts, parking and plazas: flat.
    const STAND = /parapet|stand|bleacher|gallery|seating/i;
    const flats: { pts: Pt[]; level: number }[] = [];
    for (const a of DATA.areas) {
      if (!['pitch', 'ground', 'parking', 'plaza'].includes(a.kind) || a.pts.length < 3 || STAND.test(a.name ?? '')) continue;
      // (A forecourt cut into a slope banks up gently to the ground round it.)
      const fall = a.kind === 'ground' || a.forecourtOf ? 12 : 7;
      // A forecourt is laid at its building's floor (its door opens straight onto it); a plaza at the ground's mean.
      const owner = a.forecourtOf ? DATA.buildings.find((b) => b.name === a.forecourtOf) : undefined;
      const level = (owner && this.pads.get(owner)) ?? meanOver(a.pts);
      flats.push({ pts: a.pts, level });
      grades.push({ prio: 2, apron: 0.6, fall, poly: a.pts, level, bb: grow(bounds(a.pts), fall + 1) });
    }
    // Spectator stands: stepped down from the upper ground to the field they face.
    for (const a of DATA.areas) {
      if (!STAND.test(a.name ?? '') || a.pts.length < 3) continue;
      const r = orientedRect(a.pts);
      const ux = Math.cos(r.angle);
      const uz = Math.sin(r.angle);
      // The long edge nearer a flat area is the field side.
      let best: { side: number; level: number; d: number } | null = null;
      for (const side of [-1, 1]) {
        const ex = r.cx - uz * r.hw * side;
        const ez = r.cz + ux * r.hw * side;
        for (const f of flats) {
          const [fx, fz] = centroid(f.pts);
          const inside = pointInPoly(ex - (r.cx - ex) * 0.2, ez - (r.cz - ez) * 0.2, f.pts);
          const d = inside ? 0 : Math.hypot(fx - ex, fz - ez);
          if (!best || d < best.d) best = { side, level: f.level, d };
        }
      }
      if (!best) continue;
      const ox = r.cx - uz * r.hw * best.side;
      const oz = r.cz + ux * r.hw * best.side;
      const vx = (r.cx - ox) / r.hw;
      const vz = (r.cz - oz) / r.hw;
      const depth = r.hw * 2;
      let upper = 0;
      for (let k = -4; k <= 4; k += 1) upper += this.demAt(ox + vx * (depth + 1) + ux * (k / 4) * r.hl, oz + vz * (depth + 1) + uz * (k / 4) * r.hl) / 9;
      const drop = upper - best.level;
      if (drop < 0.4) {
        grades.push({ prio: 2, apron: 0.6, fall: 7, poly: a.pts, level: meanOver(a.pts), bb: grow(bounds(a.pts), 8) });
        continue;
      }
      const count = Math.max(2, Math.min(Math.round(depth / 0.8), Math.round(drop / 0.45)));
      const t: Tiers = { ox, oz, ux, uz, vx, vz, halfLen: r.hl, depth, count, lower: best.level, rise: drop / count };
      this.tiers.push(t);
      grades.push({ prio: 3, apron: 0, fall: 6, poly: a.pts, ramp: t, bb: grow(bounds(a.pts), 7) });
      // A building on the stand (the pavilion): drop its own pad, which would heap dirt over the
      // terraces, and stand it on the terrace at its front edge instead.
      for (const b of DATA.buildings) {
        const [bx, bz] = centroid(b.pts);
        const bu = (bx - ox) * ux + (bz - oz) * uz;
        const bv = (bx - ox) * vx + (bz - oz) * vz;
        if (Math.abs(bu) > r.hl || bv < 0 || bv > depth || !this.pads.has(b)) continue;
        const front = Math.max(0, Math.min(...b.pts.map(([x, z]) => (x - ox) * vx + (z - oz) * vz)));
        const k = Math.min(count - 1, Math.floor(front / (depth / count)));
        this.pads.set(b, t.lower + (k + 1) * t.rise);
        this.podiums.push({ b, t, front });
        const i = grades.findIndex((g) => g.poly === b.pts);
        if (i >= 0) grades.splice(i, 1);
      }
    }
    // Roads, paths and steps: profiled corridors.
    for (const l of DATA.lines) {
      if (l.area || l.pts.length < 2) continue;
      const road = ROADS.has(l.kind);
      const steps = l.kind === 'steps';
      if (!road && !steps && !PATHS.has(l.kind)) continue;
      const s = [0];
      for (let i = 1; i < l.pts.length; i += 1) s.push(s[i - 1] + Math.hypot(l.pts[i][0] - l.pts[i - 1][0], l.pts[i][1] - l.pts[i - 1][1]));
      const len = s[s.length - 1];
      if (len < 0.5) continue;
      const half = l.w / 2 + (road ? 0.4 : 0.15);
      if (steps) {
        // A straight flight between the levels at its two ends (set in the second pass).
        const ends = { h0: this.demAt(...l.pts[0]), h1: this.demAt(...l.pts[l.pts.length - 1]) };
        const prof = (d: number) => ends.h0 + (ends.h1 - ends.h0) * Math.min(1, Math.max(0, d / len));
        stepEnds.push({ ends, a: l.pts[0], b: l.pts[l.pts.length - 1] });
        grades.push({ prio: 4, apron: 0, fall: 3, line: { pts: l.pts, half, s, prof }, bb: grow(bounds(l.pts), half + 3 + 1) });
        continue;
      }
      ways.push(new Way(l.pts, s, road, half, (p) => this.demAt(...p)));
    }
    // Twice: an end pinned to a road that was itself bent near there comes to its new height.
    pinJunctions(ways);
    pinJunctions(ways);
    for (const w of ways) {
      const fall = w.road ? 4 : 2.5;
      grades.push({ prio: w.road ? 2 : 1, road: w.road, apron: 0, fall, line: { pts: w.pts, half: w.half, s: w.s, prof: (d) => w.prof(d) }, bb: grow(bounds(w.pts), w.half + fall + 1) });
    }

    // Pass 1: everything but the stairs. Pass 2: stairs, from the levels pass 1
    // produced at their two ends, so a flight meets the ground at both ends.
    const claims = { road: new Uint8Array(this.n * this.n), fixed: new Uint8Array(this.n * this.n) };
    const first = this.applyGrades(natural, grades.filter((g) => g.prio !== 4), false, claims);
    this.smoothRoads(first, claims);
    for (const s of stepEnds) {
      s.ends.h0 = this.sample(first, s.a[0], s.a[1]);
      s.ends.h1 = this.sample(first, s.b[0], s.b[1]);
    }
    return this.applyGrades(first, grades.filter((g) => g.prio === 4), true);
  }

  /**
   * Evens out the road surfaces. Each road is level across its width at its own height along its length, so
   * where several meet or run side by side on a steep slope (the town's hillside streets, 40-50 %) their strips
   * stood at different heights: humps and ledges in the asphalt. Relaxing the heights over the roads and a 4 m
   * margin (repeated 3 x 3 averaging; a uniform slope is left as it is) turns those steps into ramps. Building
   * platforms, flat grounds and stands keep their levels and hold the roads beside them.
   */
  private smoothRoads(h: Float32Array, claims: { road: Uint8Array; fixed: Uint8Array }): void {
    const n = this.n;
    // Strength: 1 on a road, fading over two cells beyond it.
    const k = new Float32Array(n * n);
    for (let i = 0; i < n * n; i += 1) if (claims.road[i]) k[i] = 1;
    for (const f of [0.6, 0.3]) {
      const next = Float32Array.from(k);
      for (let z = 1; z < n - 1; z += 1) {
        for (let x = 1; x < n - 1; x += 1) {
          const i = z * n + x;
          if (k[i] || claims.fixed[i]) continue;
          if (k[i - 1] > f || k[i + 1] > f || k[i - n] > f || k[i + n] > f) next[i] = f;
        }
      }
      k.set(next);
    }
    const idx: number[] = [];
    for (let z = 1; z < n - 1; z += 1) for (let x = 1; x < n - 1; x += 1) if (k[z * n + x] > 0 && !claims.fixed[z * n + x]) idx.push(z * n + x);
    // A road cell averages over the road cells around it only: a lone road keeps its level cross-section (the banks
    // beside it don't tilt it), while strips meeting at different heights even out between them. The margin then
    // averages over everything, softening the crease where road meets bank.
    const R = claims.road;
    const OFF = [-n - 1, -n, -n + 1, -1, 0, 1, n - 1, n, n + 1];
    const bufs = [h, Float32Array.from(h)];
    for (let it = 0; it < 40; it += 1) {
      const a = bufs[it % 2];
      const b = bufs[(it + 1) % 2];
      for (const i of idx) {
        let s = 0;
        let c = 0;
        for (const o of OFF) {
          if (R[i] && !R[i + o]) continue;
          s += a[i + o];
          c += 1;
        }
        b[i] = a[i] + (s / c - a[i]) * k[i];
      }
    }
    // 40 passes end in the array they started from.
  }

  /** Bilinear sample of a grid shaped like `heights`. */
  private sample(h: Float32Array, x: number, z: number): number {
    const n = this.n;
    const fx = Math.min(n - 1.001, Math.max(0, (x - this.origin) / this.cell));
    const fz = Math.min(n - 1.001, Math.max(0, (z - this.origin) / this.cell));
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const r0 = h[iz * n + ix] * (1 - tx) + h[iz * n + ix + 1] * tx;
    const r1 = h[(iz + 1) * n + ix] * (1 - tx) + h[(iz + 1) * n + ix + 1] * tx;
    return r0 * (1 - tz) + r1 * tz;
  }

  /**
   * Applies constraints over a base grid. Inside a shape its target wins (highest
   * priority first); around it the ground blends back over `fall` metres. Where
   * several blends overlap the nearest dominates (weights to the 4th power), so
   * neighbouring terraces meet in one clean bank instead of a sawtooth.
   */
  private applyGrades(base: Float32Array, grades: Grade[], keepOutside = false, claims?: { road: Uint8Array; fixed: Uint8Array }): Float32Array {
    const n = this.n;
    const bestPrio = new Int8Array(n * n).fill(-1);
    const bestT = new Float32Array(n * n);
    const sumW = new Float32Array(n * n);
    const sumWT = new Float32Array(n * n);
    const maxW = new Float32Array(n * n);
    // Claims by a building's apron (roads take them over), and by ways: where ways of one rank overlap (a junction,
    // a road and its mapped pavement) their heights are blended, weighted to the nearer centreline, instead of the
    // first one listed taking the overlap and leaving a step at its edge.
    const byApron = new Uint8Array(n * n);
    const byWay = new Uint8Array(n * n);
    const wayW = new Float32Array(n * n);
    const wayWT = new Float32Array(n * n);
    for (const gr of grades) {
      const x0 = Math.max(0, Math.floor((gr.bb[0] - this.origin) / this.cell));
      const x1 = Math.min(n - 1, Math.ceil((gr.bb[2] - this.origin) / this.cell));
      const z0 = Math.max(0, Math.floor((gr.bb[1] - this.origin) / this.cell));
      const z1 = Math.min(n - 1, Math.ceil((gr.bb[3] - this.origin) / this.cell));
      for (let zi = z0; zi <= z1; zi += 1) {
        for (let xi = x0; xi <= x1; xi += 1) {
          const x = this.origin + xi * this.cell;
          const z = this.origin + zi * this.cell;
          let d: number;
          let t: number;
          let apronCell = false;
          let centre = 0;
          if (gr.ramp) {
            const R = gr.ramp;
            const u = (x - R.ox) * R.ux + (z - R.oz) * R.uz;
            const v = (x - R.ox) * R.vx + (z - R.oz) * R.vz;
            const du = Math.max(0, Math.abs(u) - R.halfLen);
            const dv = v < 0 ? -v : Math.max(0, v - R.depth);
            // Corners of the mapped outline beyond the fitted rectangle still belong to the stand.
            d = gr.poly && pointInPoly(x, z, gr.poly) ? 0 : Math.hypot(du, dv);
            t = R.lower + R.rise * R.count * Math.min(1, Math.max(0, v / R.depth));
          } else if (gr.poly) {
            const inside = pointInPoly(x, z, gr.poly);
            d = inside ? 0 : Math.max(0, edgeDist(x, z, gr.poly) - gr.apron);
            apronCell = gr.yieldsToRoads === 'all' || (!inside && gr.yieldsToRoads === 'apron');
            t = gr.level!;
          } else {
            const L = gr.line!;
            let best = Infinity;
            let along = 0;
            for (let i = 0; i < L.pts.length - 1; i += 1) {
              const r = segDist(x, z, L.pts[i], L.pts[i + 1]);
              if (r.d < best) {
                best = r.d;
                along = L.s[i] + (L.s[i + 1] - L.s[i]) * r.t;
              }
            }
            d = Math.max(0, best - L.half);
            t = L.prof(along);
            centre = best;
          }
          if (d >= gr.fall) continue;
          const i = zi * n + xi;
          if (d === 0 && gr.line && gr.prio < 4) {
            const join = byWay[i] && gr.prio === bestPrio[i];
            if (join || gr.prio > bestPrio[i] || (gr.road && byApron[i])) {
              if (!join) {
                wayW[i] = 0;
                wayWT[i] = 0;
              }
              bestPrio[i] = gr.prio;
              byWay[i] = 1;
              byApron[i] = 0;
              const w = 1 / ((centre + 0.75) * (centre + 0.75));
              wayW[i] += w;
              wayWT[i] += w * t;
            }
          } else if (d === 0) {
            if (gr.prio > bestPrio[i]) {
              bestPrio[i] = gr.prio;
              bestT[i] = t;
              byApron[i] = apronCell ? 1 : 0;
              byWay[i] = 0;
            }
          } else {
            const u = d / gr.fall;
            const w = 1 - u * u * (3 - 2 * u);
            const w4 = w * w * w * w;
            sumW[i] += w4;
            sumWT[i] += w4 * t;
            maxW[i] = Math.max(maxW[i], w);
          }
        }
      }
    }
    const out = new Float32Array(n * n);
    for (let i = 0; i < n * n; i += 1) {
      if (byWay[i] && wayW[i] > 0) out[i] = wayWT[i] / wayW[i];
      else if (bestPrio[i] >= 0) out[i] = bestT[i];
      else if (sumW[i] > 0) out[i] = base[i] + (sumWT[i] / sumW[i] - base[i]) * Math.min(1, maxW[i]);
      else out[i] = base[i];
      // For smoothRoads: the roads' cells, and the cells a level shape holds (building platforms, grounds, stands).
      if (claims) {
        claims.road[i] = byWay[i] && bestPrio[i] === 2 ? 1 : 0;
        claims.fixed[i] = !byWay[i] && bestPrio[i] >= 2 ? 1 : 0;
      }
    }
    void keepOutside;
    return out;
  }

  /** Bicubic (Catmull-Rom) sample of the smoothed elevation grid, clamped at the edges. */
  demAt(x: number, z: number): number {
    const n = this.demN;
    const fx = (x + this.demHalf) / this.demStep;
    const fz = (z + this.demHalf) / this.demStep;
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const at = (xx: number, zz: number) => this.dem[Math.min(n - 1, Math.max(0, zz)) * n + Math.min(n - 1, Math.max(0, xx))];
    const row = (zz: number) => cubic(at(ix - 1, zz), at(ix, zz), at(ix + 1, zz), at(ix + 2, zz), tx);
    return cubic(row(iz - 1), row(iz), row(iz + 1), row(iz + 2), tz);
  }

  /** Height of the rendered and simulated ground (bilinear over the heightfield grid, like the collider). */
  heightAt(x: number, z: number): number {
    const fx = (x - this.origin) / this.cell;
    const fz = (z - this.origin) / this.cell;
    if (fx < 0 || fz < 0 || fx >= this.n - 1 || fz >= this.n - 1) return this.demAt(x, z);
    const ix = Math.floor(fx);
    const iz = Math.floor(fz);
    const tx = fx - ix;
    const tz = fz - iz;
    const h = this.heights;
    const n = this.n;
    const a = h[iz * n + ix];
    const b = h[iz * n + ix + 1];
    const c = h[(iz + 1) * n + ix];
    const d = h[(iz + 1) * n + ix + 1];
    // Same diagonal split as the Rapier heightfield triangles.
    if (tx + tz <= 1) return a + (b - a) * tx + (c - a) * tz;
    return d + (c - d) * (1 - tx) + (b - d) * (1 - tz);
  }

  /** Steepness at a point: rise over run (0 = flat, 1 = 45°). */
  slopeAt(x: number, z: number): number {
    const e = this.cell;
    const gx = (this.heightAt(x + e, z) - this.heightAt(x - e, z)) / (2 * e);
    const gz = (this.heightAt(x, z + e) - this.heightAt(x, z - e)) / (2 * e);
    return Math.hypot(gx, gz);
  }

  waterAt(): null {
    return null;
  }

  classAt(x: number, z: number): number {
    const n = this.clsN;
    const xi = Math.floor(((x + WORLD_HALF) / (WORLD_HALF * 2)) * n);
    const zi = Math.floor(((z + WORLD_HALF) / (WORLD_HALF * 2)) * n);
    if (xi < 0 || zi < 0 || xi >= n || zi >= n) return CLS.soil;
    return this.cls[zi * n + xi];
  }

  surfaceAt(x: number, z: number): SurfaceKind {
    switch (this.classAt(x, z)) {
      case CLS.paved:
      case CLS.road:
      case CLS.pitch:
      case CLS.building:
        return 'rock';
      case CLS.path:
        return 'gravel';
      case CLS.soil:
        return 'mud';
      default:
        return 'grass';
    }
  }
}

function bounds(p: Pt[]): [number, number, number, number] {
  let a = Infinity;
  let b = Infinity;
  let c = -Infinity;
  let d = -Infinity;
  for (const [x, z] of p) {
    a = Math.min(a, x);
    b = Math.min(b, z);
    c = Math.max(c, x);
    d = Math.max(d, z);
  }
  return [a, b, c, d];
}

function grow(bb: [number, number, number, number], m: number): [number, number, number, number] {
  return [bb[0] - m, bb[1] - m, bb[2] + m, bb[3] + m];
}

function edgeDist(x: number, z: number, p: Pt[]): number {
  let d = Infinity;
  for (let i = 0; i < p.length; i += 1) d = Math.min(d, segDist(x, z, p[i], p[(i + 1) % p.length]).d);
  return d;
}

function cubic(p0: number, p1: number, p2: number, p3: number, t: number): number {
  return p1 + 0.5 * t * (p2 - p0 + t * (2 * p0 - 5 * p1 + 4 * p2 - p3 + t * (3 * (p1 - p2) + p3 - p0)));
}

/** Small undulation so lawns are not perfectly flat. */
function micro(x: number, z: number): number {
  return Math.sin(x * 0.11 + Math.sin(z * 0.07)) * 0.12 + Math.sin(z * 0.13 + x * 0.05) * 0.1;
}
