// Contextual traversal for the third-person player: vaulting over low obstacles and climbing up onto ledges.
//
// Nothing is marked up by hand. Each physics step the player pushes toward something, a few rays read the
// world in front of them: a face square to the way they are going, its top, how deep the top is, what is on
// the far side. That says whether it can be vaulted (a bench, a low wall, a desk: thin, with somewhere to land),
// climbed onto (a platform or a deep ledge up to chest-and-a-half height, with room to stand), or neither (a
// boundary wall, a fence, a building: too tall, too thin to stand on, or nothing to land on).
//
//  - Running into a low obstacle vaults it, or steps up onto it, by itself. Walking, the same happens after a
//    moment of pushing against it. The jump key takes anything in reach, up to the climbing height; where there
//    is nothing to take it is an ordinary jump.
//  - A move owns the body while it runs (Player.update hands over to step()): the feet follow a path worked out
//    from the geometry, and pose() tells the animation where the hands go, how far the body leans and which
//    clips show (the take-off, tucked in the air, the landing crouch).
//  - The jump key also hops a thin wall up to WALL_MAX (the 2.2 m boundary wall, compound walls, fences): a scramble
//    up the face, over, and down the far side. Running into one never does.
//  - Limits (see the constants) keep the rest: no hop over the shut main gate, no ladder of crates onto a roof, no
//    vault that drops more than a storey.
//
// Tuning: docs/TRAVERSAL.md.

import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { GROUP, groups, type PhysicsWorld } from '../physics/physics.ts';
import type { TerrainData } from '../world/terrain.ts';
import type { ActPose } from '../character/playerModel.ts';

/** The player's capsule (player.ts). */
const RADIUS = 0.3;
const HALF = 0.56;

// ---------------------------------------------------------------- tuning (docs/TRAVERSAL.md)
/** Lowest top that counts (m above the feet); lower is a step the character controller climbs by itself. */
const MIN_H = 0.42;
/** Highest top vaulted over (m above the feet). */
const VAULT_MAX = 1.2;
/** Highest ledge climbed onto (m above the feet). */
const CLIMB_MAX = 1.75;
/** Highest top taken without the jump key, running into it or pushing against it (m above the feet). */
const AUTO_MAX = 1.05;
/** A climb never ends higher than this above the open ground under it (m): no ladder of crates onto a roof. */
const CLIMB_ABOVE_GROUND = 2.05;
/**
 * Nothing whose top is higher than this above the open ground at its face is vaulted (m), however high the player
 * stands: the boundary wall (2.25 m) stays shut even from a crate beside it. Upper floors (rooms over 2.6 m above
 * the ground) go by the player's own height only.
 */
const VAULT_ABOVE_GROUND = 1.8;
const UPSTAIRS = 2.6;
/**
 * A wall hop, with the jump key only: a thin wall (a boundary or compound wall) up to this high above the feet is
 * scrambled up and over (m). The 2.2 m boundary wall goes; the shut main gate's 2.7 m barrier does not.
 */
const WALL_MAX = 2.6;
/** Thickest top a wall hop goes over (m): walls, not buildings or containers. */
const WALL_DEPTH = 0.6;
/** Thickest top vaulted over (m); deeper ones are climbed onto. */
const VAULT_DEPTH = 1.1;
/** Room a climb needs on top, in from the edge (m). */
const STAND_DEPTH = 0.8;
/** Furthest drop on the far side of a vault (m below the take-off). */
const MAX_DROP = 1.6;
/** How close the face must be (m beyond the capsule): running into it, pushing against it, pressing jump. */
const REACH_RUN = 0.6;
const REACH_PUSH = 0.12;
const REACH_JUMP = 0.8;
/** Running counts from this pace (m/s). */
const RUN_FROM = 2.6;
/** Pushing against something this long (s) at a walk takes it (when low enough). */
const PUSH_FOR = 0.22;
/** Widest angle between the way the player is going and straight into the face. */
const AIM_COS = Math.cos(THREE.MathUtils.degToRad(50));
/** Level probe rays, metres above the feet (the lowest one that meets a face square on is the obstacle). */
const HEIGHTS = [0.3, 0.55, 0.8, 1.05, 1.3, 1.55];
/** Fall acceleration used to time a vault's drop (m/s², a little under the player's 18 for a floatier read). */
const DROP_G = 15;
/** A climb's push-up ends with the feet this far below the top (m): the hips level with it, arms straight. */
const PUSH_BELOW = 0.85;
/** A vault: how far the hips sink toward the top (m) and how far the legs swing out round the planted hand (rad). */
const VAULT_SINK = 0.75;
const VAULT_SWING = 1.2;

export type TraverseKind = 'vault' | 'climb';

/** What the probe found in front of the player, and the way over or onto it. */
export interface TraversePlan {
  kind: TraverseKind;
  /** Feet at the start and at the end (world). */
  from: THREE.Vector3;
  to: THREE.Vector3;
  /** Across the obstacle (unit, level): straight in from its face. */
  dir: THREE.Vector3;
  /** Where the probe met the face (world; y is the top's). */
  edge: THREE.Vector3;
  /** The top (world y), how far it is above the feet, and how deep it is from the face (m; Infinity: deeper than probed). */
  top: number;
  height: number;
  depth: number;
  /** Wrist targets on the top edge (world). */
  handL: THREE.Vector3;
  handR: THREE.Vector3;
  /** A vault's planted hand: 1 left, -1 right. */
  side: 1 | -1;
  /** The pace going in (m/s). */
  speed: number;
}

/** Things the game hears about as a move goes. */
export interface TraverseEvents {
  /** A move begins. */
  onStart?: (p: TraversePlan) => void;
  /** A hand (or both, for a climb) meets the top: where, and how hard (0..1). */
  onPlant?: (p: TraversePlan, at: THREE.Vector3, strength: number) => void;
  /** The feet scrape the face on a climb. */
  onScrape?: (p: TraversePlan, at: THREE.Vector3) => void;
  /** Back on the feet: where, and how hard the landing was (0..1). */
  onEnd?: (p: TraversePlan, at: THREE.Vector3, impact: number) => void;
}

/** The body a move drives (Player implements it). */
export interface TraverseBody {
  readonly position: THREE.Vector3;
  facing: number;
  /** Put the feet here for this step (world), heading `facing`. */
  scriptStep(x: number, y: number, z: number, facing: number, dt: number): void;
  /** The move is over: walk on at this velocity (m/s), on the ground. */
  scriptEnd(vx: number, vz: number): void;
}

/** A ray hit: distance and surface normal. */
interface Hit {
  toi: number;
  nx: number;
  ny: number;
  nz: number;
}

/** A path key: feet position and the time it is reached (s from the start). */
interface Key {
  x: number;
  y: number;
  z: number;
  t: number;
}

const ease = {
  out: (u: number) => 1 - (1 - u) * (1 - u),
  in: (u: number) => u * u,
  inOut: (u: number) => u * u * (3 - 2 * u),
};
const clamp01 = (u: number) => Math.min(1, Math.max(0, u));
/** 0 before a, 1 after b, smooth between. */
const ramp = (u: number, a: number, b: number) => ease.inOut(clamp01((u - a) / Math.max(1e-4, b - a)));

export class Traversal {
  private physics: PhysicsWorld;
  private terrain: TerrainData;
  private filter: number;
  private ray: RAPIER.Ray;
  private capsule: RAPIER.Capsule;
  private small: RAPIER.Capsule;
  private ident = { x: 0, y: 0, z: 0, w: 1 };
  /** The move running (null: none), its path keys, the time into it and its plan. */
  private keys: Key[] = [];
  private t = 0;
  private dur = 0;
  plan: TraversePlan | null = null;
  /** Time the last physics step started, for pose() between steps. */
  private stepDt = 1 / 60;
  private planted = false;
  private scraped = false;
  /** How long the player has been pushing against something without moving (s). */
  private pushT = 0;
  /** Seconds until the next automatic probe may start a move (after one ends, so a vault never chains into itself). */
  private rest = 0;
  events: TraverseEvents = {};
  /** Off: the game can stop moves for a stretch (a scripted walk, a stealth section with its own rules). */
  enabled = true;
  private pose0: ActPose = {
    start: 0, air: 0, land: 0, startTime: 0, landTime: 0, landStrength: 0,
    handL: new THREE.Vector3(), handR: new THREE.Vector3(), wL: 0, wR: 0, lean: 0, roll: 0, sink: 0, legSwing: 0,
  };
  private v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];

  /**
   * `filter`: the collision groups the probes use. The default reads everything static except what leaves bit
   * 0x0080 out of its filter: Campus Quest's people's collision posts (campus/people.ts PROBE), so nobody vaults
   * a student.
   */
  constructor(physics: PhysicsWorld, terrain: TerrainData, filter = groups(0x0080, GROUP.STATIC)) {
    this.physics = physics;
    this.terrain = terrain;
    this.filter = filter;
    const R = physics.R;
    this.ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
    this.capsule = new R.Capsule(HALF, RADIUS - 0.03);
    this.small = new R.Capsule(0.3, 0.26);
  }

  get busy(): boolean {
    return this.plan !== null;
  }

  /** Stop any move at once (a teleport, getting into Kalki). */
  cancel(): void {
    this.plan = null;
    this.keys.length = 0;
    this.pushT = 0;
  }

  // ---------------------------------------------------------------- reading the world

  private hit: Hit = { toi: 0, nx: 0, ny: 0, nz: 0 };

  /** A ray (direction need not be unit): the hit or null. A start inside something counts (toi 0). */
  private cast(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, max: number): Hit | null {
    const l = Math.hypot(dx, dy, dz) || 1;
    const r = this.ray;
    r.origin.x = ox;
    r.origin.y = oy;
    r.origin.z = oz;
    r.dir.x = dx / l;
    r.dir.y = dy / l;
    r.dir.z = dz / l;
    const h = this.physics.world.castRayAndGetNormal(r, max, true, undefined, this.filter);
    if (!h) return null;
    this.hit.toi = h.timeOfImpact;
    this.hit.nx = h.normal.x;
    this.hit.ny = h.normal.y;
    this.hit.nz = h.normal.z;
    return this.hit;
  }

  /** Height of whatever is under (x, z) between `fromY` and `fromY - len`; NaN: nothing; Infinity: `fromY` is inside something. */
  private down(x: number, z: number, fromY: number, len: number, flat = 0.7): number {
    const h = this.cast(x, fromY, z, 0, -1, 0, len);
    if (!h) return NaN;
    if (h.toi < 1e-4) return Infinity;
    if (h.ny < flat) return NaN;
    return fromY - h.toi;
  }

  /** A standing capsule with its feet at (x, y, z) is clear of everything. */
  private fits(x: number, y: number, z: number, shape = this.capsule, half = HALF): boolean {
    const r = shape.radius;
    return !this.physics.world.intersectionWithShape({ x, y: y + half + r + 0.03, z }, this.ident, shape, undefined, this.filter);
  }

  /**
   * What is in front of feet `f` going along (dx, dz) (unit, level), within `reach` m of the capsule: a plan,
   * or null. `jump`: the jump key is down (anything up to the climbing height; otherwise only up to AUTO_MAX).
   */
  probe(f: THREE.Vector3, dx: number, dz: number, reach: number, jump: boolean, speed: number): TraversePlan | null {
    const max = RADIUS + reach;
    for (const h of HEIGHTS) {
      const face = this.cast(f.x, f.y + h, f.z, dx, 0, dz, max);
      if (!face) continue;
      // A face more or less upright and square to the way the player is going.
      if (Math.abs(face.ny) > 0.45) continue;
      const nl = Math.hypot(face.nx, face.nz);
      const mx = -face.nx / nl;
      const mz = -face.nz / nl;
      if (mx * dx + mz * dz < AIM_COS) return null;
      const df = face.toi;
      const ex = f.x + dx * df;
      const ez = f.z + dz * df;
      // Wide enough to put a body over (not a lamp post or a sapling): level rays either side meet it too.
      const sx = -mz * 0.22;
      const sz = mx * 0.22;
      for (const s of [1, -1]) {
        const g = this.cast(f.x + sx * s, f.y + h, f.z + sz * s, dx, 0, dz, max + 0.35);
        if (!g || Math.abs(g.toi - df) > 0.35) return null;
      }
      // The top, just in from the face: from above the highest ledge the player could climb (or, jumping, the
      // highest wall they could hop).
      const from = f.y + (jump ? WALL_MAX : CLIMB_MAX) + 0.35;
      const top = this.down(ex + mx * 0.1, ez + mz * 0.1, from, from - (f.y + h) + 0.05);
      if (top === Infinity) return null; // too tall: the ray starts inside it
      if (Number.isNaN(top)) return null; // a slope or nothing flat on top
      const height = top - f.y;
      if (height < MIN_H) continue; // a kerb or a step: look higher (a bench may stand behind it)
      if (height > (jump ? WALL_MAX : CLIMB_MAX)) return null;
      if (!jump && height > AUTO_MAX) return null;
      // How deep the top is: down rays further and further in until it drops away (or something taller stands behind).
      let depth = Infinity;
      let wallAt = Infinity;
      for (let k = 1; k <= 17; k += 1) {
        const s = 0.1 + k * 0.1;
        const y = this.down(ex + mx * s, ez + mz * s, top + 0.45, 0.45 + Math.max(2.5, height + MAX_DROP + 0.4), 0.5);
        if (y === Infinity || y > top + 0.15) {
          wallAt = s;
          break;
        }
        if (Number.isNaN(y) || y < top - 0.15) {
          depth = s - 0.05;
          break;
        }
      }
      const plan = (kind: TraverseKind, to: THREE.Vector3): TraversePlan => {
        const fwdX = mx;
        const fwdZ = mz;
        // Character's left, looking along m: up x forward.
        const lx = fwdZ;
        const lz = -fwdX;
        const handIn = kind === 'climb' ? 0.06 : Math.min(0.22, (Number.isFinite(depth) ? depth : 0.4) * 0.5);
        const hx = ex + mx * handIn;
        const hz = ez + mz * handIn;
        const spread = kind === 'climb' ? 0.24 : 0.22;
        return {
          kind,
          from: f.clone(),
          to,
          dir: new THREE.Vector3(mx, 0, mz),
          edge: new THREE.Vector3(ex, top, ez),
          top,
          height,
          depth,
          handL: new THREE.Vector3(hx + lx * spread, top + 0.05, hz + lz * spread),
          handR: new THREE.Vector3(hx - lx * spread, top + 0.05, hz - lz * spread),
          // The hand on the side the player comes in from; the legs swing round the other.
          side: (f.x - ex) * lx + (f.z - ez) * lz > 0.02 ? 1 : (f.x - ex) * lx + (f.z - ez) * lz < -0.02 ? -1 : Math.random() < 0.5 ? 1 : -1,
          speed,
        };
      };
      const upstairs = f.y - this.terrain.heightAt(f.x, f.z) > UPSTAIRS;
      // Vault: thin and low enough, clear over the top, somewhere to land beyond. Jumping, a thin wall up to WALL_MAX
      // is hopped the same way (begin() gives it a longer scramble up).
      const vaultable = upstairs || top - this.terrain.heightAt(ex, ez) <= VAULT_ABOVE_GROUND;
      const low = height <= VAULT_MAX && vaultable;
      const wall = jump && depth <= WALL_DEPTH && height <= WALL_MAX && top - this.terrain.heightAt(ex, ez) <= WALL_MAX + 0.2;
      if (depth <= VAULT_DEPTH && wallAt > depth && (low || wall)) {
        const out = depth + RADIUS + 0.3;
        const lx = ex + mx * out;
        const lz = ez + mz * out;
        const ly = this.down(lx, lz, top + 0.3, top + 0.3 - (f.y - MAX_DROP - 0.1));
        const over = this.cast(ex + mx * 0.05, top + 0.35, ez + mz * 0.05, mx, 0, mz, out + RADIUS);
        const roomAbove = this.fits(ex + mx * depth * 0.5, top + 0.12, ez + mz * depth * 0.5, this.small, 0.3);
        if (Number.isFinite(ly) && ly <= top - 0.25 && ly >= f.y - MAX_DROP && !over && roomAbove && this.fits(lx, ly, lz)) {
          return plan('vault', new THREE.Vector3(lx, ly, lz));
        }
      }
      // Climb: deep enough to stand on, room to stand, and not a step onto a roof.
      if (depth >= STAND_DEPTH && wallAt >= STAND_DEPTH && height <= CLIMB_MAX) {
        const sx2 = ex + mx * (RADIUS + 0.22);
        const sz2 = ez + mz * (RADIUS + 0.22);
        const aboveGround = top - this.terrain.heightAt(sx2, sz2);
        const allowed = aboveGround <= CLIMB_ABOVE_GROUND || (upstairs && height <= VAULT_MAX);
        if (allowed && this.fits(sx2, top, sz2) && this.fits(ex - mx * 0.05, top + 0.15, ez - mz * 0.05, this.small, 0.3)) {
          return plan('climb', new THREE.Vector3(sx2, top, sz2));
        }
      }
      return null;
    }
    return null;
  }

  // ---------------------------------------------------------------- starting a move

  /**
   * Called by the player each physics step while it could start a move (on the ground, hands free, not crouched,
   * not aiming). `wishX/wishZ`: where the stick points (world, length 0..1). Starts a move and takes its first
   * step when the situation calls for one; returns whether it did.
   */
  consider(b: TraverseBody, wishX: number, wishZ: number, speed: number, jump: boolean, dt: number): boolean {
    this.rest = Math.max(0, this.rest - dt);
    const len = Math.hypot(wishX, wishZ);
    if (!this.enabled) return false;
    // Without the stick, a jump press still takes what is straight ahead.
    let dx = len > 0.3 ? wishX / len : -Math.sin(b.facing);
    let dz = len > 0.3 ? wishZ / len : -Math.cos(b.facing);
    if (len <= 0.3 && !jump) {
      this.pushT = 0;
      return false;
    }
    // Pushing against something (barely moving though the stick says go).
    this.pushT = len > 0.5 && speed < 0.6 ? this.pushT + dt : 0;
    let reach = 0;
    if (jump) reach = REACH_JUMP;
    else if (this.rest > 0) return false;
    else if (speed >= RUN_FROM) reach = REACH_RUN;
    else if (this.pushT >= PUSH_FOR) reach = REACH_PUSH;
    else return false;
    const n = Math.hypot(dx, dz);
    dx /= n;
    dz /= n;
    const p = this.probe(b.position, dx, dz, reach, jump, speed);
    if (!p) return false;
    this.begin(p, b, dt);
    return true;
  }

  /** Lays out the path of a move and takes its first step. */
  private begin(p: TraversePlan, b: TraverseBody, dt: number): void {
    this.plan = p;
    this.t = 0;
    this.planted = false;
    this.scraped = false;
    this.pushT = 0;
    const k = this.keys;
    k.length = 0;
    const f = p.from;
    const m = p.dir;
    const v = THREE.MathUtils.clamp(p.speed, 2.4, 6.5);
    if (p.kind === 'vault') {
      // Up to the edge (feet clearing it), across the top, down to the landing.
      const a = this.v[0].set(p.edge.x - m.x * 0.22, p.top + 0.1, p.edge.z - m.z * 0.22);
      const d = Number.isFinite(p.depth) ? p.depth : 0.4;
      const c = this.v[1].set(p.edge.x + m.x * (d + 0.08), p.top + 0.08, p.edge.z + m.z * (d + 0.08));
      const hd = (u: THREE.Vector3, w: THREE.Vector3) => Math.hypot(u.x - w.x, u.z - w.z);
      // A wall hop (over VAULT_MAX) takes longer going up: a scramble up the face rather than a spring over it.
      const scramble = p.height > VAULT_MAX ? 0.2 + 0.4 * (p.height - VAULT_MAX) : 0;
      const tA = Math.max(hd(f, a) / v, 0.1 + 0.15 * THREE.MathUtils.clamp(p.height, 0.4, 1.2) + scramble);
      const tB = tA + Math.max(hd(a, c) / v, 0.13);
      const drop = c.y - p.to.y;
      const tC = tB + Math.max(hd(c, p.to) / v, Math.sqrt((2 * Math.max(0, drop)) / DROP_G), 0.14);
      k.push({ x: f.x, y: f.y, z: f.z, t: 0 }, { x: a.x, y: a.y, z: a.z, t: tA }, { x: c.x, y: c.y, z: c.z, t: tB }, { x: p.to.x, y: p.to.y, z: p.to.z, t: tC });
      this.dur = tC;
    } else {
      // Step in to the face; hop, grab the edge and push up on straight arms until the hips are level with the top
      // (the legs hanging); bring a knee up onto it; then over onto the top and up. A ledge below the waist skips
      // the push: hands on the edge and step straight up.
      const w = this.v[0].set(p.edge.x - m.x * (RADIUS + 0.03), f.y, p.edge.z - m.z * (RADIUS + 0.03));
      const pushY = Math.max(f.y, p.top - PUSH_BELOW);
      const tIn = Math.max(Math.hypot(w.x - f.x, w.z - f.z) / Math.max(v, 2), 0.06);
      const tPush = tIn + (pushY > f.y + 0.05 ? 0.24 + 0.5 * (pushY - f.y) : 0.1);
      const tKnee = tPush + 0.24 + 0.12 * THREE.MathUtils.clamp(p.top - pushY, 0, 1);
      const tOver = tKnee + 0.3;
      // The knee comes up onto the top just past the edge.
      const kx = p.edge.x + m.x * 0.1;
      const kz = p.edge.z + m.z * 0.1;
      k.push(
        { x: f.x, y: f.y, z: f.z, t: 0 },
        { x: w.x, y: f.y, z: w.z, t: tIn },
        { x: w.x, y: pushY, z: w.z, t: tPush },
        { x: kx, y: p.top + 0.03, z: kz, t: tKnee },
        { x: p.to.x, y: p.to.y, z: p.to.z, t: tOver },
      );
      this.dur = tOver;
    }
    this.events.onStart?.(p);
    this.step(dt, b);
  }

  // ---------------------------------------------------------------- running a move

  /** Feet at time t (world) into `out`. */
  private at(t: number, out: THREE.Vector3): THREE.Vector3 {
    const k = this.keys;
    const p = this.plan!;
    let i = 0;
    while (i < k.length - 2 && t > k[i + 1].t) i += 1;
    const a = k[i];
    const b = k[i + 1];
    const u = clamp01((t - a.t) / Math.max(1e-4, b.t - a.t));
    out.x = a.x + (b.x - a.x) * u;
    out.z = a.z + (b.z - a.z) * u;
    if (p.kind === 'vault') {
      // Rising (fast, then slowing), a low arc over the top, then falling (gravity-like).
      if (i === 0) out.y = a.y + (b.y - a.y) * ease.out(u);
      else if (i === 1) out.y = a.y + (b.y - a.y) * u + Math.sin(u * Math.PI) * 0.05;
      else out.y = a.y + (b.y - a.y) * ease.in(u);
    } else if (i === 1) {
      // The push: a quick hop to the hands, then hauling the body up on the arms.
      const hop = 0.3 * ease.out(clamp01(u / 0.25));
      const haul = ease.inOut(clamp01((u - 0.12) / 0.88));
      out.y = a.y + (b.y - a.y) * (hop + (1 - 0.3) * haul);
    } else if (i === 2) {
      // A knee up onto the top: the body rises fast, then settles crouched on it.
      out.x = a.x + (b.x - a.x) * ease.inOut(u);
      out.z = a.z + (b.z - a.z) * ease.inOut(u);
      out.y = a.y + (b.y - a.y) * ease.out(u);
    } else if (i === 3) {
      out.x = a.x + (b.x - a.x) * ease.inOut(u);
      out.z = a.z + (b.z - a.z) * ease.inOut(u);
      out.y = a.y + (b.y - a.y) * u;
    } else out.y = a.y + (b.y - a.y) * u;
    return out;
  }

  /** One physics step of the move running. Returns false once it has finished (the body is back to walking). */
  step(dt: number, b: TraverseBody): boolean {
    const p = this.plan;
    if (!p) return false;
    this.stepDt = dt;
    this.t = Math.min(this.dur, this.t + dt);
    const pos = this.at(this.t, this.v[2]);
    const want = Math.atan2(-p.dir.x, -p.dir.z);
    const facing = b.facing + angle(b.facing, want) * (1 - Math.exp(-16 * dt));
    b.scriptStep(pos.x, pos.y, pos.z, facing, dt);
    const k = this.keys;
    // The hands meet the top as the feet leave the ground (vault) or as the hop reaches them (climb).
    const plantAt = p.kind === 'vault' ? k[1].t * 0.85 : k[1].t + (k[2].t - k[1].t) * 0.18;
    if (!this.planted && this.t >= plantAt) {
      this.planted = true;
      this.events.onPlant?.(p, p.side === 1 || p.kind === 'climb' ? p.handL : p.handR, THREE.MathUtils.clamp(p.speed / 6, 0.35, 1));
    }
    if (p.kind === 'climb' && !this.scraped && this.t >= k[2].t + (k[3].t - k[2].t) * 0.3) {
      this.scraped = true;
      this.events.onScrape?.(p, this.v[0].set(pos.x + p.dir.x * RADIUS, pos.y + 0.3, pos.z + p.dir.z * RADIUS));
    }
    if (this.t < this.dur) return true;
    // Done: carry on at the pace the move came in with (a vault keeps the run; a climb starts from a stand).
    const out = p.kind === 'vault' ? Math.max(p.speed * 0.9, 1.6) : 0;
    b.scriptEnd(p.dir.x * out, p.dir.z * out);
    const drop = p.kind === 'vault' ? p.top + 0.08 - p.to.y : 0;
    this.events.onEnd?.(p, p.to, p.kind === 'vault' ? THREE.MathUtils.clamp(0.25 + drop * 0.35, 0.25, 1) : 0.2);
    this.plan = null;
    this.rest = 0.35;
    return false;
  }

  /**
   * The pose for the frame being drawn, `alpha` of the way from the last physics step to the next: clip mix,
   * hand targets, lean and roll (null when no move is running).
   */
  pose(alpha: number): ActPose | null {
    const p = this.plan;
    if (!p) return null;
    const k = this.keys;
    const t = THREE.MathUtils.clamp(this.t - this.stepDt * (1 - THREE.MathUtils.clamp(alpha, 0, 1)), 0, this.dur);
    const o = this.pose0;
    o.handL.copy(p.handL);
    o.handR.copy(p.handR);
    if (p.kind === 'vault') {
      // A speed vault: push off, plant one hand on the top, the hips sink low over it while the legs swing out
      // round the other side, the body leaning over the hand; then the legs come back under for the landing.
      const rise = clamp01(t / k[1].t);
      const over = clamp01((t - k[1].t) / (k[2].t - k[1].t));
      const fall = clamp01((t - k[2].t) / (k[3].t - k[2].t));
      const land = ramp(fall, 0.55, 1) * 0.7;
      o.start = (1 - ramp(rise, 0.35, 0.85)) * (1 - land);
      o.air = (1 - o.start) * (1 - land);
      o.land = land;
      o.startTime = 0.18 + t;
      o.landTime = 0.2 + Math.max(0, t - k[3].t * 0.9);
      o.landStrength = 0.35 + 0.3 * THREE.MathUtils.clamp(p.top - p.to.y, 0, 1.5);
      // Over the top: in during the end of the rise, out early in the drop (smooth both ways).
      const atop = ramp(rise, 0.45, 1) * (1 - ramp(fall, 0.05, 0.6));
      const w = ramp(rise, 0.4, 0.85) * (1 - ramp(fall, 0.05, 0.4));
      o.wL = p.side === 1 ? w : 0;
      o.wR = p.side === -1 ? w : 0;
      o.sink = VAULT_SINK * atop * (0.85 + 0.15 * Math.sin(Math.PI * over));
      // The head over the planted hand, the legs round the other side (left hand: legs out to the right).
      o.legSwing = p.side * VAULT_SWING * atop;
      o.lean = 0.4 * atop + 0.08 * land;
      o.roll = -p.side * 0.42 * atop;
    } else {
      // In, hop and grab (reach), push up on the arms (push), knee onto the top (knee), over and up (over).
      const reach = clamp01(t / (k[1].t + (k[2].t - k[1].t) * 0.25));
      const push = clamp01((t - k[1].t) / (k[2].t - k[1].t));
      const knee = clamp01((t - k[2].t) / (k[3].t - k[2].t));
      const over = clamp01((t - k[3].t) / (k[4].t - k[3].t));
      const land = ramp(knee, 0, 0.45) * (1 - 0.25 * over);
      o.start = (1 - ramp(push, 0.05, 0.3)) * (1 - land);
      o.air = (1 - o.start) * (1 - land);
      o.land = land;
      o.startTime = 0.12 + Math.min(t, 0.45);
      o.landTime = 0.08 + 0.2 * knee + 0.3 * over;
      o.landStrength = 0.75;
      // Both hands on the edge from the grab until the legs are over, pushing off a little further in as the body comes onto the top.
      const w = ramp(reach, 0.2, 1) * (1 - ramp(over, 0.3, 0.9));
      o.handL.addScaledVector(p.dir, 0.15 * knee + 0.1 * over);
      o.handR.addScaledVector(p.dir, 0.15 * knee + 0.1 * over);
      o.wL = w;
      o.wR = w;
      // Leaning out over the edge as the arms straighten, less once a knee is on top, upright by the end.
      o.lean = 0.12 * ramp(reach, 0, 1) + 0.5 * ramp(push, 0.3, 1) * (1 - 0.3 * knee) * (1 - ramp(over, 0.2, 1)) + 0.1 * over;
      o.roll = 0;
      o.sink = 0;
      o.legSwing = 0;
    }
    return o;
  }

  /** How far into the move (0..1; 0 when none runs), for the camera. */
  get progress(): number {
    return this.plan ? this.t / Math.max(1e-4, this.dur) : 0;
  }
}

/** Shortest signed angle from a to b. */
function angle(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
