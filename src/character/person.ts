// A friendly standing or walking character (campus students and staff, forest
// locals). Uses the shared procedural humanoid and IK gait. Standing people turn
// to face the player and look at them when they come close; otherwise they glance
// around now and then.

import * as THREE from 'three';
import type { Humanoid, Outfit } from './humanoid.ts';
import { createCharacter } from './playerModel.ts';
import { Animator } from './animator.ts';
import type { PhysicsWorld } from '../physics/physics.ts';
import { range } from '../world/rng.ts';

/** Anything with a ground height (campus ground, forest terrain). */
export interface Ground {
  heightAt(x: number, z: number): number;
}

/** Walking route: a polyline of [x, z] points. */
export type RoutePt = [number, number];

export class Person {
  readonly rig: Humanoid;
  readonly anim: Animator;
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  facing: number;
  private homeFacing: number;
  /** Optional walking route (polyline) and progress. */
  route: RoutePt[] | null = null;
  private seg = 0;
  private t = 0;
  private dir = 1;
  private speed = range(Math.random, 1.1, 1.45);
  private pause = 0;
  /** Idle glance target (around the group) and time until the next glance. */
  private glance = new THREE.Vector3();
  private glanceT = Math.random() * 3;
  private hasGlance = false;
  readonly name: string;

  constructor(scene: THREE.Scene, outfit: Outfit, ground: Ground, physics: PhysicsWorld, x: number, z: number, facing: number, name = '') {
    this.rig = createCharacter(outfit);
    scene.add(this.rig.root);
    // Feet follow the terrain only: a physics ray would hit the person's own collision
    // cylinder (hosts have one) and plant the feet on top of it.
    void physics;
    this.anim = new Animator(this.rig, (gx: number, gz: number) => ground.heightAt(gx, gz));
    this.pos.set(x, ground.heightAt(x, z), z);
    this.facing = facing;
    this.homeFacing = facing;
    this.name = name;
    this.anim.reset(this.pos, facing);
    this.ground = ground;
  }

  private ground: Ground;

  private oneWay = false;

  /** Runs to (x, z) at `speed` m/s in a straight line, then stands there. */
  runTo(x: number, z: number, speed: number): void {
    this.route = [[this.pos.x, this.pos.z], [x, z]];
    this.seg = 0;
    this.t = 0;
    this.dir = 1;
    this.pause = 0;
    this.speed = speed;
    this.oneWay = true;
  }

  /** Walks `route` once at `speed` m/s, then stands at its end. */
  walkOnce(route: RoutePt[], speed: number): void {
    this.runTo(0, 0, speed);
    this.route = route;
  }

  private look = new THREE.Vector3();

  place(x: number, z: number, facing: number): void {
    this.route = null;
    this.oneWay = false;
    this.pos.set(x, this.ground.heightAt(x, z), z);
    this.facing = facing;
    this.homeFacing = facing;
    this.anim.reset(this.pos, facing);
  }

  private wasFar = false;
  /** Struck (Campus Quest's T-scale): the flinch (0..1), the stumble, and how long they glare back. */
  private flinch = 0;
  private stumble = new THREE.Vector3();
  private glareT = 0;
  private glare = new THREE.Vector3();

  /**
   * Hit from (x, z): they flinch, stumble back a step (standing people; walkers stop where they
   * are), then turn on whoever did it and glare for a couple of seconds.
   */
  hit(fromX: number, fromZ: number, power: number): void {
    const dx = this.pos.x - fromX;
    const dz = this.pos.z - fromZ;
    const l = Math.hypot(dx, dz) || 1;
    this.flinch = 1;
    if (!this.route) this.stumble.set(dx / l, 0, dz / l).multiplyScalar(1.1 + 0.6 * power);
    else this.pause = Math.max(this.pause, 2.2);
    this.glareT = 2.6;
    this.glare.set(fromX, this.pos.y + 1.55, fromZ);
  }

  update(dt: number, camera: THREE.Vector3, player: THREE.Vector3 | null): void {
    const far = this.pos.distanceToSquared(camera) > 75 * 75;
    this.rig.root.visible = !far;
    if (this.route) this.walk(dt);
    if (far) this.wasFar = true;
    if (far || dt <= 0) return;
    if (this.wasFar) {
      // Back in view after walking unseen: the feet were still planted where they were last drawn,
      // metres behind, and the legs stretched back to them for the first steps. Stand afresh.
      this.wasFar = false;
      this.anim.reset(this.pos, this.facing);
    }
    let lookAt: THREE.Vector3 | null = null;
    // A stumble after a hit: a step back that slows to a stop (the feet catch up through the gait).
    if (this.stumble.lengthSq() > 1e-4) {
      this.pos.addScaledVector(this.stumble, dt);
      this.pos.y = this.ground.heightAt(this.pos.x, this.pos.z);
      this.vel.copy(this.stumble);
      this.stumble.multiplyScalar(Math.exp(-7 * dt));
      if (this.stumble.lengthSq() <= 1e-4) {
        this.stumble.set(0, 0, 0);
        this.vel.set(0, 0, 0);
      }
    }
    this.flinch = Math.max(0, this.flinch - dt * 2.2);
    if (this.glareT > 0) {
      // Turned on whoever hit them, quickly.
      this.glareT -= dt;
      lookAt = this.glare;
      const want = Math.atan2(this.glare.x - this.pos.x, this.glare.z - this.pos.z);
      this.facing += angleDiff(this.facing, want) * (1 - Math.exp(-9 * dt));
    } else if (!this.route && player && player.distanceToSquared(this.pos) < 7 * 7) {
      // Turn to face the player when they come close.
      lookAt = this.look.set(player.x, player.y + 1.55, player.z);
      const want = Math.atan2(player.x - this.pos.x, player.z - this.pos.z);
      this.facing += angleDiff(this.facing, want) * (1 - Math.exp(-3 * dt));
    } else if (!this.route) {
      this.facing += angleDiff(this.facing, this.homeFacing) * (1 - Math.exp(-1.5 * dt));
      // People standing around glance at each other and around them now and then.
      this.glanceT -= dt;
      if (this.glanceT <= 0) {
        this.glanceT = 1.5 + Math.random() * 4;
        this.hasGlance = Math.random() > 0.25;
        const a = this.homeFacing + (Math.random() - 0.5) * 2.2;
        this.glance.set(this.pos.x + Math.sin(a) * 2.5, this.pos.y + 1.4 + Math.random() * 0.4, this.pos.z + Math.cos(a) * 2.5);
      }
      if (this.hasGlance) lookAt = this.glance;
    }
    this.anim.update(dt, {
      pos: this.pos, vel: this.vel, facing: this.facing, grounded: true, crouch: this.flinch * 0.25, sprint: false,
      aimPitch: 0, aimAmount: 0, lookAt, hands: null, pose: 'normal', flinch: this.flinch,
      torso: this.flinch > 0 ? this.recoil(this.flinch) : null,
    });
  }

  private recoilT = { yaw: 0, pitch: 0, roll: 0 };

  /** The upper body thrown back by a blow, easing upright as the flinch fades. */
  private recoil(f: number): { yaw: number; pitch: number; roll: number } {
    const k = f * f;
    this.recoilT.pitch = -0.5 * k;
    this.recoilT.yaw = 0.25 * k;
    this.recoilT.roll = 0.12 * k;
    return this.recoilT;
  }

  private walk(dt: number): void {
    const r = this.route!;
    if (this.pause > 0) {
      this.pause -= dt;
      this.vel.set(0, 0, 0);
      return;
    }
    const a = r[this.seg];
    const b = r[this.seg + 1];
    const len = Math.max(0.01, Math.hypot(b[0] - a[0], b[1] - a[1]));
    this.t += (this.speed * dt * this.dir) / len;
    if (this.t > 1 || this.t < 0) {
      const next = this.seg + this.dir;
      if (this.oneWay && next >= r.length - 1) {
        // A scripted run: stop at the end and stand there.
        this.route = null;
        this.oneWay = false;
        this.vel.set(0, 0, 0);
        this.homeFacing = this.facing;
        return;
      }
      if (next < 0 || next >= r.length - 1) {
        this.dir = -this.dir;
        this.t = THREE.MathUtils.clamp(this.t, 0, 1);
        this.pause = range(Math.random, 1, 4);
      } else {
        this.seg = next;
        this.t = this.dir > 0 ? 0 : 1;
      }
      return;
    }
    const x = a[0] + (b[0] - a[0]) * this.t;
    const z = a[1] + (b[1] - a[1]) * this.t;
    const y = this.ground.heightAt(x, z);
    if (dt > 0) this.vel.set((x - this.pos.x) / dt, (y - this.pos.y) / dt, (z - this.pos.z) / dt);
    this.pos.set(x, y, z);
    const want = Math.atan2(this.vel.x, this.vel.z);
    this.facing += angleDiff(this.facing, want) * (1 - Math.exp(-8 * dt));
  }
}

function angleDiff(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
