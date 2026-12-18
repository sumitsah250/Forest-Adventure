// Campus people: professors waiting at their department doors, students chatting on the
// lawns, and students walking the footpaths. They use the same procedural characters and
// IK gait as the forest game.

import * as THREE from 'three';
import type { Outfit } from '../character/humanoid.ts';
import { Person } from '../character/person.ts';
import { GROUP, groups, type PhysicsWorld } from '../physics/physics.ts';
import type RAPIER from '@dimforge/rapier3d-compat';

/**
 * Collision bit carried by the floor probe. People's collision posts leave it out of their
 * filter, so the probe passes through them (Rapier tests membership against filter both ways),
 * while players and Kalki still bump into them.
 */
export const PROBE = 0x0080;

/** Makes a person's collision post invisible to the floor probe. */
export function postGroups(c: RAPIER.Collider): RAPIER.Collider {
  c.setCollisionGroups(groups(GROUP.STATIC, 0xffff & ~PROBE));
  return c;
}
import { DATA, clearOfBuildings, pointInPoly, type Pt } from './geo.ts';
import { benchSeat, tccGarden } from './garden.ts';
import type { CampusGround } from './ground.ts';
import { mulberry32, pick } from '../world/rng.ts';

import { STAFF, base } from './story/outfits.ts';
import { GUARD_POSTS, type GuardPost } from './world.ts';

export { Person, STAFF };

/**
 * The campus guards (the "Mamas" everyone calls them): navy security uniform and cap. Both wear character 5,
 * the one realistic body whose clothes take the outfit's colours (the others keep their own clothes). Gate
 * Mama is the younger; Hostel Mama has gone grey and wears a beard.
 */
const GUARDS: Record<GuardPost['id'], Outfit> = {
  gate: { ...base, id: 'cq-guard-gate', model: 'character5', skin: '#9c6a4c', hair: '#15110e', top: '#26324a', topPattern: 'twill', trousers: '#232c3e', trouserPattern: 'twill', boots: '#111111', headwear: 'cap', headwearColor: '#1b2232', backpack: null, uniform: true, hood: false },
  hostel: { ...base, id: 'cq-guard-hostel', model: 'character5', skin: '#a77352', hair: '#8a857c', top: '#26324a', topPattern: 'twill', trousers: '#232c3e', trouserPattern: 'twill', boots: '#111111', headwear: 'cap', headwearColor: '#1b2232', backpack: null, uniform: true, beard: true, hood: false },
};

/** A name tag over a guard's head (name, and role under it), faded in as the camera comes within about 16 m. */
function nameTag(scene: THREE.Scene, name: string, role: string, x: number, y: number, z: number): void {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 144;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(14, 18, 26, 0.72)';
  g.beginPath();
  g.roundRect(8, 8, 496, 128, 26);
  g.fill();
  g.textAlign = 'center';
  g.fillStyle = '#ffe3a0';
  g.font = '600 58px Mukta, "Segoe UI", sans-serif';
  g.fillText(name, 256, 72);
  g.fillStyle = '#cfd6e0';
  g.font = '400 32px Mukta, "Segoe UI", sans-serif';
  g.fillText(role, 256, 116);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, opacity: 0 });
  const tag = new THREE.Sprite(mat);
  tag.name = `name-tag-${name}`;
  tag.scale.set(1.5, 0.42, 1);
  tag.position.set(x, y, z);
  tag.onBeforeRender = (_r, _s, camera) => {
    mat.opacity = Math.min(1, Math.max(0, (16 - camera.position.distanceTo(tag.position)) / 5));
  };
  scene.add(tag);
}


export const STUDENT: Outfit = {
  ...base, id: 'cq-player', skin: '#a8724f', hair: '#16110d', top: '#2f4f6f', topPattern: 'knit', trousers: '#2c3646', trouserPattern: 'denim',
  boots: '#e8e6e0', headwear: 'none', backpack: '#2a2a2e',
};

/**
 * Students on the lawns, the footpaths and the crowd at the gate. Each wears one of the five realistic
 * bodies (`model`: src/character/humanoid.ts NPC_MODELS); the colours are the stand-in while they load.
 */
const STUDENTS: Outfit[] = [
  { ...base, id: 'cq-s1', model: 'matt', skin: '#b07a58', hair: '#1a1410', top: '#7a2e2e', topPattern: 'plaid', trousers: '#30394a', trouserPattern: 'denim', boots: '#2a2622', headwear: 'none', backpack: '#3a4a5a' },
  { ...base, id: 'cq-s2', model: 'character5', skin: '#9c6a4c', hair: '#120e0b', top: '#d8d4c8', topPattern: 'knit', trousers: '#22262e', trouserPattern: 'twill', boots: '#e4e2dc', headwear: 'none', backpack: null },
  { ...base, id: 'cq-s3', model: 'matt', skin: '#c08d6c', hair: '#211812', top: '#3f6a4a', topPattern: 'knit', trousers: '#3a3f4a', trouserPattern: 'denim', boots: '#3a2c22', headwear: 'cap', headwearColor: '#1d2b44', backpack: '#6b3a2a' },
  { ...base, id: 'cq-s4', model: 'character5', skin: '#a77352', hair: '#0f0c0a', top: '#4a4f8a', topPattern: 'canvas', trousers: '#5a5246', trouserPattern: 'canvas', boots: '#1e1e1e', headwear: 'none', backpack: '#1f3a2c' },
  { ...base, id: 'cq-s5', model: 'matt', skin: '#b98468', hair: '#1c1510', top: '#e0b040', topPattern: 'knit', trousers: '#2c3240', trouserPattern: 'denim', boots: '#f0eee8', headwear: 'none', backpack: null, hood: false },
  { ...base, id: 'cq-s6', model: 'character5', skin: '#94664a', hair: '#15110e', top: '#26282c', topPattern: 'knit', trousers: '#2c3646', trouserPattern: 'denim', boots: '#c43c3c', headwear: 'beanie', headwearColor: '#8a2a2a', backpack: '#22252a' },
  { ...base, id: 'cq-s7', model: 'woman01', skin: '#b58262', hair: '#120e0c', top: '#b0475a', topPattern: 'knit', trousers: '#2a3140', trouserPattern: 'denim', boots: '#ecebe6', headwear: 'none', backpack: '#2e2f3a', female: true, hairStyle: 'long' },
  { ...base, id: 'cq-s8', model: 'amber', skin: '#a8724f', hair: '#16110d', top: '#e8e2d2', topPattern: 'knit', trousers: '#3b3f52', trouserPattern: 'twill', boots: '#2a2a2a', headwear: 'none', backpack: null, female: true, hairStyle: 'ponytail', hood: false },
  { ...base, id: 'cq-s9', model: 'megane', skin: '#c08d6c', hair: '#1b1410', top: '#3d6b8a', topPattern: 'knit', trousers: '#2c3646', trouserPattern: 'denim', boots: '#f0eee8', headwear: 'none', backpack: '#6a5a3a', female: true, hairStyle: 'bun' },
  { ...base, id: 'cq-s10', model: 'character5', skin: '#9c6a4c', hair: '#120e0b', top: '#2f4f3f', topPattern: 'plaid', trousers: '#2c3646', trouserPattern: 'denim', boots: '#1e1e1e', headwear: 'none', backpack: '#2a2a2e', hairStyle: 'textured', beard: true },
  { ...base, id: 'cq-s11', model: 'woman01', skin: '#a8724f', hair: '#2a1d14', top: '#d8d2c4', topPattern: 'knit', trousers: '#22262e', trouserPattern: 'canvas', boots: '#ecebe6', headwear: 'none', backpack: null, female: true, hairStyle: 'bun', hood: false },
  { ...base, id: 'cq-s12', model: 'amber', skin: '#b58262', hair: '#3a2a1e', top: '#1e1e20', topPattern: 'canvas', trousers: '#22262e', trouserPattern: 'denim', boots: '#2a2622', headwear: 'none', backpack: null, female: true, hairStyle: 'bun' },
];


/** One of the students' outfits (the five realistic bodies), by number: story 3's fest-week students use these. */
export function studentOutfit(i: number): Outfit {
  return STUDENTS[((i % STUDENTS.length) + STUDENTS.length) % STUDENTS.length];
}

/**
 * Where a person's feet go: the terrain, or anything built on it within reach (entrance
 * steps and landings, stand terraces, the podium). A short ray down against static scenery,
 * skipping people's own posts (by collision group: no per-collider callback, so it stays
 * cheap with every person's feet asking every frame). Only floor-like hits count, so a ray
 * that starts inside a wall or a tree trunk falls back to the ground.
 */
export function walkSurface(ground: CampusGround, physics: PhysicsWorld): { heightAt(x: number, z: number): number } {
  const R = physics.R;
  const ray = new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: -1, z: 0 });
  const filter = groups(PROBE, GROUP.STATIC | GROUP.WALKWAY);
  const REACH = 2.6;
  return {
    heightAt(x: number, z: number): number {
      const base = ground.standAt(x, z);
      ray.origin = { x, y: base + REACH, z };
      const hit = physics.world.castRayAndGetNormal(ray, REACH + 0.6, true, undefined, filter);
      if (!hit || hit.timeOfImpact < 1e-3 || hit.normal.y < 0.7) return base;
      return Math.max(base, base + REACH - hit.timeOfImpact);
    },
  };
}

/** What stands in the middle of many parks (a memorial bust's plinth is 2.4 m square and 2.2 m tall). */
const MONUMENTS = DATA.points.filter((p) => p.kind === 'statue' || p.kind === 'fountain' || p.kind === 'flagpole' || p.kind === 'watertower');
/** How far a group's middle stays from a monument: past its plinth, with room for the group around it. */
const MONUMENT_CLEAR = 4;
/** Feet higher than this over the ground mean standing on something (a plinth, a bench, a prop). */
const RAISED = 0.35;

/** Students standing in small groups on lawns and walking campus footpaths. */
/** `taken`: ambient guard posts a story character stands in for (story 3: Mama is the hostel guard). */
export function populate(scene: THREE.Scene, ground: CampusGround, physics: PhysicsWorld, density: number, taken: string[] = []): Person[] {
  const rng = mulberry32(2025);
  const surface = walkSurface(ground, physics);
  const raised = (x: number, z: number) => Math.max(0, surface.heightAt(x, z) - ground.standAt(x, z));
  /**
   * (x, z) moved out of a monument's way: a park mapped round a statue has the statue at its middle, and
   * the group stood on the plinth. Out to MONUMENT_CLEAR on the side with open, level ground, clear of
   * buildings (the way it already lay first).
   */
  const clearOfMonuments = (x: number, z: number): [number, number] => {
    for (const m of MONUMENTS) {
      const d = Math.hypot(x - m.x, z - m.z);
      if (d >= MONUMENT_CLEAR) continue;
      const a0 = d > 0.05 ? Math.atan2(z - m.z, x - m.x) : 0;
      let best: [number, number] = [x, z];
      let bestScore = Infinity;
      for (let k = 0; k < 8; k += 1) {
        const a = a0 + (k % 2 ? 1 : -1) * Math.ceil(k / 2) * (Math.PI / 4);
        const px = m.x + Math.cos(a) * MONUMENT_CLEAR;
        const pz = m.z + Math.sin(a) * MONUMENT_CLEAR;
        const [qx, qz] = clearOfBuildings(px, pz, 1.5);
        const score = Math.hypot(qx - px, qz - pz) * 2 + raised(qx, qz) * 10 + k * 0.01;
        if (score < bestScore) {
          bestScore = score;
          best = [qx, qz];
        }
      }
      [x, z] = best;
    }
    return [x, z];
  };
  const people: Person[] = [];
  const spots = DATA.areas.filter((a) => (a.kind === 'park' || a.kind === 'plaza') && a.name && pointInPoly(a.pts[0][0], a.pts[0][1], DATA.boundary));
  const groups = Math.round(7 * density);
  for (let g = 0; g < groups && spots.length; g += 1) {
    const a = spots[(g * 5) % spots.length];
    let cx = 0, cz = 0;
    for (const p of a.pts) { cx += p[0]; cz += p[1]; }
    cx /= a.pts.length;
    cz /= a.pts.length;
    // A lawn or plaza mapped round a building has its middle inside it: the group stands outside.
    [cx, cz] = clearOfBuildings(cx, cz, 1.5);
    [cx, cz] = clearOfMonuments(cx, cz);
    const n = 2 + Math.floor(rng() * 2);
    for (let i = 0; i < n; i += 1) {
      const ang = (i / n) * Math.PI * 2 + rng();
      let x = cx + Math.cos(ang) * 0.9;
      let z = cz + Math.sin(ang) * 0.9;
      // Anything else raised underfoot (a bench, a prop): a step or two further out, onto the ground.
      for (let r = 1.4; r <= 3.4 && raised(x, z) > RAISED; r += 0.5) {
        x = cx + Math.cos(ang) * r;
        z = cz + Math.sin(ang) * r;
      }
      // Face the middle of the group.
      people.push(new Person(scene, pick(rng, STUDENTS), surface, physics, x, z, Math.atan2(cx - x, cz - z)));
    }
  }
  const walks = DATA.lines.filter((l) => l.kind === 'footway' && l.pts.length >= 3 && pointInPoly(l.pts[0][0], l.pts[0][1], DATA.boundary) && lineLength(l.pts) > 35);
  const walkers = Math.round(10 * density);
  for (let i = 0; i < walkers && walks.length; i += 1) {
    const l = walks[Math.floor(rng() * walks.length)];
    const p = new Person(scene, pick(rng, STUDENTS), surface, physics, l.pts[0][0], l.pts[0][1], 0);
    // Offset sideways a little so two walkers on one path do not overlap.
    const off = (rng() - 0.5) * 1.2;
    p.route = l.pts.map(([x, z], k) => {
      const q = l.pts[Math.min(l.pts.length - 1, k + 1)];
      const o = l.pts[Math.max(0, k - 1)];
      const dx = q[0] - o[0];
      const dz = q[1] - o[1];
      const d = Math.hypot(dx, dz) || 1;
      return [x - (dz / d) * off, z + (dx / d) * off] as Pt;
    });
    people.push(p);
  }
  // TCC Park's garden: three friends side by side on the round bench, talking, on the arc
  // across the garden from the stone's painted face (so whoever comes to see it faces them).
  const garden = tccGarden(ground);
  if (garden) {
    const across = garden.frontAngle + Math.PI;
    const friends: Person[] = [];
    for (const d of [0.42, 0.78, 1.14]) {
      const s = benchSeat(garden, across - d);
      if (!s) continue;
      const p = new Person(scene, pick(rng, STUDENTS), surface, physics, s.x, s.z, s.facing);
      p.sit(s.x, s.y, s.z, s.facing);
      friends.push(p);
    }
    for (const p of friends) p.friends = friends.filter((q) => q !== p);
    people.push(...friends);
  }
  // The guards on duty: Gate Mama inside the main gate, Hostel Mama by the Hostel Guard Room (world.ts finds the posts).
  for (const post of GUARD_POSTS) {
    if (taken.includes(post.id)) continue;
    people.push(new Person(scene, GUARDS[post.id], surface, physics, post.x, post.z, post.facing, post.name));
    nameTag(scene, post.name, post.role, post.x, surface.heightAt(post.x, post.z) + 2.15, post.z);
  }
  return people;
}

function lineLength(p: Pt[]): number {
  let s = 0;
  for (let i = 0; i < p.length - 1; i += 1) s += Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]);
  return s;
}

/**
 * C10: students pouring in through the main gate. They start in a loose column outside the gate
 * (`gate`, with `inward` the road from the gate into campus) and walk the road in.
 */
export function crowd(scene: THREE.Scene, ground: CampusGround, physics: PhysicsWorld, gate: Pt, inward: Pt[], n: number): Person[] {
  const rng = mulberry32(706);
  const surface = walkSurface(ground, physics);
  const [ix, iz] = inward[0];
  const len = Math.hypot(ix - gate[0], iz - gate[1]) || 1;
  // Out of campus is away from the first inward point; sideways is across the road.
  const ox = (gate[0] - ix) / len;
  const oz = (gate[1] - iz) / len;
  const people: Person[] = [];
  for (let i = 0; i < n; i += 1) {
    const back = 3 + (i >> 1) * 1.7 + rng() * 0.8;
    const side = ((i & 1) ? 1 : -1) * (0.5 + rng() * 1.3);
    const x = gate[0] + ox * back - oz * side;
    const z = gate[1] + oz * back + ox * side;
    const p = new Person(scene, STUDENTS[i % STUDENTS.length], surface, physics, x, z, Math.atan2(-ox, -oz));
    p.walkOnce([[x, z], [gate[0] - oz * side, gate[1] + ox * side], ...inward.map(([px, pz]) => [px - oz * side * 0.8, pz + ox * side * 0.8] as Pt)], 1.3 + rng() * 0.4);
    people.push(p);
  }
  return people;
}
