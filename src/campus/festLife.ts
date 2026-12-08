// The campus getting busier as Tech Fest comes (story 3): the story's LIFE rows (side.ts) as students standing in
// small groups or walking a short way and back, shown from their day on (made the first time their day comes, then
// only hidden or shown: a hidden person is neither drawn nor updated). Also where the setup work is heard on days 2
// to 6, and how near the player is to the fest crowd on day 7 (for its murmur).
//
// Only the behaviours people already have: standing in a group facing in (with glances), and walking a route back
// and forth with pauses. Nobody here has a collision post: like the lawn groups, they step round the player and Kalki.

import * as THREE from 'three';
import { Person } from '../character/person.ts';
import type { PhysicsWorld } from '../physics/physics.ts';
import type { CampusGround } from './ground.ts';
import { studentOutfit, walkSurface } from './people.ts';
import type { Where } from './story.ts';

type Spot = { x: number; z: number; facing: number };
type Row = { def: LifeRowDef; people: Person[]; spots: Spot[]; route: [number, number][] | null };

export interface LifeRowDef {
  from: number;
  until?: number;
  at: Where;
  n: number;
  to?: Where;
}

export interface SoundRowDef {
  from: number;
  until: number;
  at: Where;
  sounds: string[];
}

/** Feet higher than this over the ground mean standing on something (a bench, a prop). */
const RAISED = 0.35;

export class FestLife {
  /** Everyone made so far (main adds them to the campus people as they are made). */
  readonly people: Person[] = [];
  private rows: Row[];
  private sounds: { def: SoundRowDef; x: number; z: number }[];
  private crowd: { x: number; z: number }[];
  private day = 0;
  private soundT = 3;
  private made = 0;
  private readonly scene: THREE.Scene;
  private readonly ground: CampusGround;
  private readonly physics: PhysicsWorld;
  private readonly surface: { heightAt(x: number, z: number): number };
  private readonly onMake: (p: Person) => void;

  constructor(scene: THREE.Scene, ground: CampusGround, physics: PhysicsWorld, life: LifeRowDef[], sounds: SoundRowDef[], crowd: Where[], resolve: (w: Where) => Spot, onMake: (p: Person) => void) {
    this.scene = scene;
    this.ground = ground;
    this.physics = physics;
    this.onMake = onMake;
    this.surface = walkSurface(ground, physics);
    this.rows = life.map((def) => {
      const c = resolve(def.at);
      // Against a wall (a building's door, a point outside its wall): a step further out, so nobody stands in it.
      const wall = 'building' in def.at || ('point' in def.at && !!def.at.outside);
      const cx = c.x + (wall ? Math.sin(c.facing) * 1.1 : 0);
      const cz = c.z + (wall ? Math.cos(c.facing) * 1.1 : 0);
      if (def.to) {
        const t = resolve(def.to);
        return { def, people: [], spots: [{ x: cx, z: cz, facing: Math.atan2(t.x - cx, t.z - cz) }], route: [[cx, cz], [t.x, t.z]] };
      }
      const spots: Spot[] = [];
      const r = def.n === 2 ? 0.7 : 0.9;
      for (let i = 0; i < def.n; i += 1) {
        const ang = (i / def.n) * Math.PI * 2 + 0.4;
        let x = cx + Math.cos(ang) * r;
        let z = cz + Math.sin(ang) * r;
        // Anything raised underfoot: a step or two further out, onto the ground.
        for (let k = r + 0.5; k <= r + 2.5 && this.raised(x, z) > RAISED; k += 0.5) {
          x = cx + Math.cos(ang) * k;
          z = cz + Math.sin(ang) * k;
        }
        spots.push({ x, z, facing: Math.atan2(cx - x, cz - z) });
      }
      return { def, people: [], spots, route: null };
    });
    this.sounds = sounds.map((def) => {
      const s = resolve(def.at);
      return { def, x: s.x, z: s.z };
    });
    this.crowd = crowd.map((w) => {
      const s = resolve(w);
      return { x: s.x, z: s.z };
    });
  }

  private raised(x: number, z: number): number {
    return Math.max(0, this.surface.heightAt(x, z) - this.ground.standAt(x, z));
  }

  /** The day the campus shows: rows from their day on (until their last day) are there, the rest hidden. */
  setDay(day: number): void {
    this.day = day;
    for (const r of this.rows) {
      const on = day >= r.def.from && day <= (r.def.until ?? 7);
      const fresh = on && !r.people.length;
      if (fresh) this.make(r);
      for (const p of r.people) {
        const was = !p.hidden && !fresh;
        p.hidden = !on;
        // Only someone coming back is put in place (and never someone already there: no one jumps mid-walk).
        if (!on || was) continue;
        const i = r.people.indexOf(p);
        const s = r.spots[Math.min(i, r.spots.length - 1)];
        p.place(s.x, s.z, s.facing);
        if (r.route) p.route = r.route.map(([x, z]) => [x, z] as [number, number]);
      }
    }
  }

  private make(r: Row): void {
    const count = r.route ? 1 : r.def.n;
    for (let i = 0; i < count; i += 1) {
      const s = r.spots[Math.min(i, r.spots.length - 1)];
      const p = new Person(this.scene, studentOutfit(this.made * 5 + 3), this.surface, this.physics, s.x, s.z, s.facing);
      this.made += 1;
      r.people.push(p);
      this.people.push(p);
      this.onMake(p);
    }
  }

  /** How many people of each day are in the world now (tests). */
  get shown(): number {
    return this.people.filter((p) => !p.hidden).length;
  }

  /** Where everyone stands or walks (tests: none in a building, on a prop or on a route). */
  spots(): { x: number; z: number; walk: boolean; day: number }[] {
    const out: { x: number; z: number; walk: boolean; day: number }[] = [];
    for (const r of this.rows) {
      if (r.route) {
        const [[ax, az], [bx, bz]] = r.route;
        for (let k = 0; k <= 10; k += 1) out.push({ x: ax + ((bx - ax) * k) / 10, z: az + ((bz - az) * k) / 10, walk: true, day: r.def.from });
      } else for (const s of r.spots) out.push({ x: s.x, z: s.z, walk: false, day: r.def.from });
    }
    return out;
  }

  /**
   * Per frame while playing: now and then a setup sound from a place being got ready today (days 2 to 6), if the
   * player is within earshot. `play` is the positional one-shot.
   */
  update(dt: number, listener: THREE.Vector3, play: (name: string, at: THREE.Vector3) => void): void {
    this.soundT -= dt;
    if (this.soundT > 0) return;
    this.soundT = 2.5 + Math.random() * 4.5;
    const near = this.sounds.filter((s) => this.day >= s.def.from && this.day <= s.def.until && Math.hypot(s.x - listener.x, s.z - listener.z) < 55);
    if (!near.length) return;
    const s = near[Math.floor(Math.random() * near.length)];
    const name = s.def.sounds[Math.floor(Math.random() * s.def.sounds.length)];
    play(name, new THREE.Vector3(s.x + (Math.random() - 0.5) * 4, this.ground.heightAt(s.x, s.z) + 1, s.z + (Math.random() - 0.5) * 4));
  }

  /** Day 7: 0..1, how near the player is to where the fest crowd gathers (full within 15 m, gone past 70 m). */
  crowdLevel(listener: THREE.Vector3, extra: { x: number; z: number }[] = []): number {
    if (this.day < 7) return 0;
    let d = Infinity;
    for (const c of [...this.crowd, ...extra]) d = Math.min(d, Math.hypot(c.x - listener.x, c.z - listener.z));
    return THREE.MathUtils.clamp(1 - (d - 15) / 55, 0, 1);
  }
}
