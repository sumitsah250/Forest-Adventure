// Taking cover and sneaking. Near anything solid (a wall, a bench, a tree, a parked car: static scenery or a
// vehicle, within about two and a half metres), the cover key (X; the Cover button on a touch screen) moves the
// player in against it and down into a crouch; they sneak along it with the crouched walk. X again, a jump, a
// sprint or stepping away from it leaves cover.
//
// What it is for: MITRA's searchlight drones can't see a player in cover with something solid between them (a ray
// from the drone to the chest); sneaking crouched (in cover or not) also slips past the edge of a beam (the outer
// third). missions.ts asks `hiddenFrom`.

import * as THREE from 'three';
import type { Input } from '../core/input.ts';
import type { Player } from '../player/player.ts';
import { GROUP, groups, type PhysicsWorld } from '../physics/physics.ts';
import { PROBE } from './people.ts';

/** How far cover is looked for (m), and the player's distance from it once in (their radius and a hand). */
const FIND = 2.4;
const STAND_OFF = 0.45;

export class Cover {
  active = false;
  private player: Player;
  private physics: PhysicsWorld;
  private ray: InstanceType<PhysicsWorld['R']['Ray']>;
  private filter = groups(PROBE, GROUP.STATIC | GROUP.VEHICLE);
  private point = new THREE.Vector3();
  private normal = new THREE.Vector3();
  private slideT = 0;
  private scanT = 0;
  private found: { point: THREE.Vector3; normal: THREE.Vector3 } | null = null;
  private hint: HTMLDivElement;

  constructor(player: Player, physics: PhysicsWorld, uiRoot: HTMLElement) {
    this.player = player;
    this.physics = physics;
    this.ray = new physics.R.Ray({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 });
    this.hint = document.createElement('div');
    this.hint.className = 'cq-cover-hint';
    uiRoot.appendChild(this.hint);
  }

  /** The nearest solid face around the player at waist height (sixteen ways), or null. */
  private find(): { point: THREE.Vector3; normal: THREE.Vector3 } | null {
    const p = this.player.position;
    const w = this.physics.world;
    let best: { d: number; point: THREE.Vector3; normal: THREE.Vector3 } | null = null;
    for (let i = 0; i < 16; i += 1) {
      const a = (i / 16) * Math.PI * 2;
      const dx = Math.sin(a);
      const dz = Math.cos(a);
      this.ray.origin = { x: p.x, y: p.y + 0.55, z: p.z };
      this.ray.dir = { x: dx, y: 0, z: dz };
      const hit = w.castRayAndGetNormal(this.ray, FIND, true, undefined, this.filter, this.physics.terrainCollider);
      if (!hit || hit.timeOfImpact < 0.05 || Math.abs(hit.normal.y) > 0.5) continue;
      if (!best || hit.timeOfImpact < best.d) {
        best = {
          d: hit.timeOfImpact,
          point: new THREE.Vector3(p.x + dx * hit.timeOfImpact, p.y, p.z + dz * hit.timeOfImpact),
          normal: new THREE.Vector3(hit.normal.x, 0, hit.normal.z).normalize(),
        };
      }
    }
    return best;
  }

  enter(c: { point: THREE.Vector3; normal: THREE.Vector3 }): void {
    this.active = true;
    this.normal.copy(c.normal);
    this.point.copy(c.point);
    this.slideT = 0;
  }

  exit(): void {
    if (!this.active) return;
    this.active = false;
    this.player.forceCrouch = false;
    this.player.speedScale = 1;
  }

  /** Once a frame before the physics steps. `active`: in play on foot. */
  update(dt: number, input: Input, active: boolean, onFoot: boolean, busyHands: boolean): void {
    const p = this.player;
    if (!onFoot || !active) {
      if (!onFoot) this.exit();
      this.hint.classList.remove('on');
      return;
    }
    // Looking for cover a few times a second (sixteen rays).
    this.scanT -= dt;
    if (this.scanT <= 0 && !this.active) {
      this.scanT = 0.2;
      this.found = this.find();
    }
    if (input.pressed('cover')) {
      if (this.active) this.exit();
      else if (this.found) this.enter(this.found);
    }
    if (this.active && (input.pressed('jump') || (input.held('sprint') && p.speed > 2))) this.exit();
    if (this.active) {
      p.forceCrouch = true;
      p.speedScale = 0.75;
      // The face is a plane: the player is held at arm's length off it and slides along it freely. Sliding in at
      // first; then drawn back if drifting off it, and out of cover if stepping well away.
      this.slideT += dt;
      const out = (p.position.x - this.point.x) * this.normal.x + (p.position.z - this.point.z) * this.normal.z - STAND_OFF;
      if (this.slideT < 0.45) {
        if (Math.abs(out) > 0.08) p.push(-this.normal.x * out * dt * 16, -this.normal.z * out * dt * 16);
      } else if (out > 1.3) this.exit();
      else if (out > 0.15) p.push(-this.normal.x * out * dt * 6, -this.normal.z * out * dt * 6);
    }
    const show = !this.active && !!this.found && !busyHands;
    this.hint.classList.toggle('on', show || this.active);
    const text = this.active ? '<b>X</b> Leave cover' : '<b>X</b> Take cover';
    if (this.hint.innerHTML !== text) this.hint.innerHTML = text;
  }

  /**
   * Whether a watcher at `from` (a drone, `d` m away over the ground, its beam `r` m across) misses the player:
   * in cover with something solid in between, or sneaking crouched in the outer third of its beam.
   */
  hiddenFrom(from: THREE.Vector3, d: number, r: number): boolean {
    const p = this.player;
    const crouched = p.crouch > 0.5;
    if (!crouched) return false;
    if (d > r * 0.66) return true;
    if (!this.active) return false;
    const chest = new THREE.Vector3(p.position.x, p.position.y + 0.75, p.position.z);
    const dir = new THREE.Vector3().subVectors(from, chest);
    const len = dir.length();
    if (len < 0.1) return false;
    dir.multiplyScalar(1 / len);
    this.ray.origin = { x: chest.x, y: chest.y, z: chest.z };
    this.ray.dir = { x: dir.x, y: dir.y, z: dir.z };
    const hit = this.physics.world.castRay(this.ray, len, true, undefined, groups(PROBE, GROUP.STATIC), this.physics.terrainCollider);
    return !!hit;
  }
}
