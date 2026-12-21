// Campus people: students chatting on the lawns and walking the footpaths, the guards at the
// main gate and the hostel, and a mechanic outside each workshop. They wear the low-poly
// character pack's bodies (src/character/humanoid.ts PSX_MODELS) and use the same IK gait as
// the forest game.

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
import { DATA, GATE_ROAD, clearOfBuildings, pointInPoly, segDist, type Pt } from './geo.ts';
import { benchSeat, tccGarden } from './garden.ts';
import type { CampusGround } from './ground.ts';
import { mulberry32, pick } from '../world/rng.ts';

import { STAFF, base } from './story/outfits.ts';
import { GUARD_POSTS, WORK_POSTS, type GuardPost } from './world.ts';

export { Person, STAFF };

/**
 * The campus guards (the "Mamas" everyone calls them): navy uniform shirts and trousers, from the low-poly character
 * pack like the rest of the crowd (src/character/humanoid.ts PSX_MODELS). Gate Mama is the taller of the two; the
 * outfits' colours (a cap, Hostel Mama's grey hair and beard) are only the stand-in while the bodies load.
 */
const GUARDS: Record<GuardPost['id'], Outfit> = {
  gate: { ...base, id: 'cq-guard-gate', model: 'psx-17-police', skin: '#9c6a4c', hair: '#15110e', top: '#26324a', topPattern: 'twill', trousers: '#232c3e', trouserPattern: 'twill', boots: '#111111', headwear: 'cap', headwearColor: '#1b2232', backpack: null, uniform: true, hood: false },
  hostel: { ...base, id: 'cq-guard-hostel', model: 'psx-18-police', skin: '#a77352', hair: '#8a857c', top: '#26324a', topPattern: 'twill', trousers: '#232c3e', trouserPattern: 'twill', boots: '#111111', headwear: 'cap', headwearColor: '#1b2232', backpack: null, uniform: true, beard: true, hood: false },
};

/**
 * The workshops' mechanics, one outside each workshop's main door (world.ts WORK_POSTS): work jackets, cargo
 * trousers, a worn denim jacket, a towel over a shoulder (the car wash). By the workshop's name; the colours are the
 * stand-in while the bodies load.
 */
const work = (id: string, model: Outfit['model'], skin: string, hair: string, top: string, trousers: string): Outfit => ({
  ...base, id, model, skin, hair, top, topPattern: 'canvas', trousers, trouserPattern: 'canvas', boots: '#2a2018', headwear: 'none', backpack: null, hood: false,
});
const MECHANICS: Record<string, Outfit> = {
  'Automobile Workshop I': work('cq-mech-auto1', 'psx-male-57', '#b07a58', '#5a554c', '#5d7896', '#4c5a6e'),
  'Automobile Workshop II': work('cq-mech-auto2', 'psx-male-42', '#a77352', '#6a6660', '#26282c', '#5a5246'),
  'Machining Workshop': work('cq-mech-machining', 'psx-male-33', '#b98468', '#2a2420', '#6d6e70', '#5a5246'),
  'Carpentry Workshop': work('cq-mech-carpentry', 'psx-male-43', '#c08d6c', '#3a3530', '#4f5a3a', '#8a7a5c'),
  'Welding/Fabrication Workshop': work('cq-mech-welding', 'psx-male-34', '#94664a', '#15110e', '#59603e', '#22262e'),
  'Sheet Metal Workshop': work('cq-mech-sheetmetal', 'psx-male-44', '#a8765a', '#1a1612', '#2f6a3f', '#3a3f35'),
  'Plumbing Workshop': work('cq-mech-plumbing', 'psx-16', '#b58262', '#1a1410', '#1e1e20', '#4a5236'),
  'Fitting and Maintainance Workshop': work('cq-mech-fitting', 'psx-02', '#9c6a4c', '#120e0b', '#55575a', '#22262e'),
  'Car Wash Garage': work('cq-mech-carwash', 'psx-male-52', '#8f5f44', '#141010', '#8a2a2a', '#33405a'),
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
 * Students on the lawns, the footpaths and the crowd at the gate. Each wears one of the low-poly character pack's
 * bodies in its own clothes (`model`: src/character/humanoid.ts PSX_MODELS); the colours are the stand-in while they
 * load.
 */
const student = (id: string, model: Outfit['model'], skin: string, hair: string, top: string, trousers: string, female = false): Outfit => ({
  ...base, id, model, skin, hair, top, topPattern: 'knit', trousers, trouserPattern: 'denim', boots: '#e4e2dc', headwear: 'none', backpack: null, hood: false,
  ...(female ? { female: true, hairStyle: 'long' as const } : {}),
});
const STUDENTS: Outfit[] = [
  student('cq-s1', 'psx-01', '#9c6a4c', '#120e0b', '#ecebe6', '#2c3646'),
  student('cq-s2', 'psx-35-female', '#c08d6c', '#120e0c', '#2f5a3f', '#2a2620', true),
  student('cq-s3', 'psx-02', '#a77352', '#15110e', '#55575a', '#22262e'),
  student('cq-s4', 'psx-36-female', '#c08d6c', '#120e0c', '#1e1e20', '#2a2620', true),
  student('cq-s5', 'psx-05', '#b98468', '#1c1510', '#b8c8e0', '#16181c'),
  student('cq-s6', 'psx-40-female', '#94664a', '#120e0c', '#3f6a4a', '#22262e', true),
  student('cq-s7', 'psx-06', '#b98468', '#1a1410', '#c43c3c', '#b09a78'),
  student('cq-s8', 'psx-44-female', '#c08d6c', '#120e0c', '#3a3d42', '#2a2c30', true),
  student('cq-s9', 'psx-08', '#b07a58', '#1a1410', '#7fb0a8', '#16181c'),
  student('cq-s10', 'psx-45-female', '#c08d6c', '#120e0c', '#4f6a3f', '#3d5a80', true),
  student('cq-s11', 'psx-10', '#b98468', '#2a2420', '#6d6e70', '#3d5a80'),
  student('cq-s12', 'psx-47-female', '#b58262', '#120e0c', '#1e1e20', '#3d5a80', true),
  student('cq-s13', 'psx-16', '#b58262', '#1a1410', '#1e1e20', '#4a5236'),
  student('cq-s14', 'psx-50-female', '#b58262', '#2a1d14', '#ecebe6', '#3d5a80', true),
  student('cq-s15', 'psx-male-38', '#b07a58', '#1a1410', '#23324f', '#22262e'),
  student('cq-s16', 'psx-52-female', '#c08d6c', '#120e0c', '#1e1e20', '#3d5a80', true),
  student('cq-s17', 'psx-male-41', '#c08d6c', '#2a2420', '#2f4f3f', '#b09a78'),
  student('cq-s18', 'psx-female-10', '#c08d6c', '#120e0c', '#1e1e20', '#4a5236', true),
  student('cq-s19', 'psx-male-45', '#c08d6c', '#120e0b', '#4a3226', '#1e1e20'),
  student('cq-s20', 'psx-female-11', '#c08d6c', '#120e0c', '#1e1e20', '#3d5a80', true),
  student('cq-s21', 'psx-male-46', '#c08d6c', '#120e0b', '#59603e', '#3d5a80'),
  student('cq-s22', 'psx-female-12', '#9c6a4c', '#120e0c', '#6d6e70', '#8fa8c8', true),
  student('cq-s23', 'psx-male-54', '#94664a', '#120e0b', '#23324f', '#b09a78'),
  student('cq-s24', 'psx-female-16', '#b07a58', '#120e0c', '#1e1e20', '#3d5a80', true),
];


/** One of the students' outfits, by number: story 3's fest-week students use these. */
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

/** Nothing solid within 0.8 m of (x, z) from knee to head height: clear of a tree's trunk, not just outside it. */
const STAND_FILTER = groups(GROUP.PLAYER, GROUP.STATIC);
function roomToStand(physics: PhysicsWorld, surface: { heightAt(x: number, z: number): number }, x: number, z: number): boolean {
  let hit = false;
  physics.world.intersectionsWithShape({ x, y: surface.heightAt(x, z) + 1.1, z }, { x: 0, y: 0, z: 0, w: 1 }, new physics.R.Cylinder(0.8, 0.8), () => {
    hit = true;
    return false;
  }, undefined, STAND_FILTER);
  return !hit;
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
  // TCC Park: three friends side by side on the orange wall's granite top, talking, across the
  // park from the monument's front (so whoever comes in by the front way faces them).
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
  // A mechanic outside each workshop: the first of world.ts's spots beside its main door that is level ground with
  // nothing solid there (a tree's trunk, a bin, someone already standing).
  for (const post of WORK_POSTS) {
    const outfit = MECHANICS[post.building];
    const s = post.spots.find((q) => roomToStand(physics, surface, q.x, q.z) && raised(q.x, q.z) <= RAISED);
    if (outfit && s) people.push(new Person(scene, outfit, surface, physics, s.x, s.z, s.facing));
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
 * (`gate`, with `inward` the road from the gate into campus) and walk the road in, then break up into
 * small groups of friends on its verges, spread along it, alternating sides (all walking to the road's end, they
 * stood there in one shoulder-to-shoulder clump).
 */
export function crowd(scene: THREE.Scene, ground: CampusGround, physics: PhysicsWorld, gate: Pt, inward: Pt[], n: number): Person[] {
  const rng = mulberry32(706);
  const surface = walkSurface(ground, physics);
  const raised = (x: number, z: number) => Math.max(0, surface.heightAt(x, z) - ground.standAt(x, z));
  const [ix, iz] = inward[0];
  const len = Math.hypot(ix - gate[0], iz - gate[1]) || 1;
  // Out of campus is away from the first inward point; sideways is across the road.
  const ox = (gate[0] - ix) / len;
  const oz = (gate[1] - iz) / len;

  // The road in from the gate, measured along its length: a point and the way along it at distance s.
  const road: Pt[] = [gate, ...inward];
  const dist = [0];
  for (let i = 1; i < road.length; i += 1) dist.push(dist[i - 1] + Math.hypot(road[i][0] - road[i - 1][0], road[i][1] - road[i - 1][1]));
  const total = dist[dist.length - 1];
  const along = (s: number) => {
    const c = THREE.MathUtils.clamp(s, 0, total);
    let i = 1;
    while (i < road.length - 1 && dist[i] < c) i += 1;
    const [a, b] = [road[i - 1], road[i]];
    const l = dist[i] - dist[i - 1] || 1;
    const t = (c - dist[i - 1]) / l;
    return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, tx: (b[0] - a[0]) / l, tz: (b[1] - a[1]) / l };
  };

  // The groups: two or three friends each, spread from well inside the gate (which stays clear) to near the road's
  // end, on alternating verges, each on level ground with room round it (no wall, tree or bin), off the carriageway.
  const sizes: number[] = [];
  for (let left = n; left > 0;) {
    const k = left <= 3 ? left : left === 4 ? 2 : 2 + Math.floor(rng() * 2);
    sizes.push(k);
    left -= k;
  }
  const half = (GATE_ROAD?.w ?? 4.5) / 2;
  const verge = half + 2.2;
  // Off every part of the road, not just the stretch beside them (it loops back on itself at its far end).
  const offRoad = (x: number, z: number) => road.every((a, k) => k === 0 || segDist(x, z, road[k - 1], a).d > half + 1.2);
  const first = Math.min(14, total * 0.2);
  const last = Math.max(first, total - 16);
  const circles = sizes.map((_, j) => {
    const side = j % 2 ? 1 : -1;
    let s = first + (last - first) * (sizes.length > 1 ? j / (sizes.length - 1) : 0.5);
    let spot: { s: number; x: number; z: number } | null = null;
    for (let tries = 0; tries < 10 && !spot; tries += 1, s = Math.min(total, s + 2.5)) {
      for (const sd of [side, -side]) {
        const p = along(s);
        const [x, z] = clearOfBuildings(p.x - p.tz * sd * verge, p.z + p.tx * sd * verge, 1.5);
        if (offRoad(x, z) && raised(x, z) <= RAISED && roomToStand(physics, surface, x, z)) {
          spot = { s, x, z };
          break;
        }
      }
    }
    if (!spot) {
      const p = along(s);
      const [x, z] = clearOfBuildings(p.x - p.tz * side * verge, p.z + p.tx * side * verge, 1.5);
      spot = { s, x, z };
    }
    return spot;
  });

  const people: Person[] = [];
  let i = 0;
  // The front of the column goes furthest in, so nobody walks through a group already standing.
  for (let j = circles.length - 1; j >= 0; j -= 1) {
    const g = circles[j];
    const friends: Person[] = [];
    const k = sizes[j];
    const turn = rng() * Math.PI * 2;
    for (let m = 0; m < k; m += 1, i += 1) {
      const back = 3 + (i >> 1) * 1.7 + rng() * 0.8;
      const side = ((i & 1) ? 1 : -1) * (0.5 + rng() * 1.3);
      const x = gate[0] + ox * back - oz * side;
      const z = gate[1] + oz * back + ox * side;
      // Their place in the group, facing its middle: the last step is taken toward it, so they stop facing it.
      const a = turn + (m / k) * Math.PI * 2;
      const fx = g.x + Math.cos(a) * 0.75;
      const fz = g.z + Math.sin(a) * 0.75;
      const route: Pt[] = [[x, z], [gate[0] - oz * side, gate[1] + ox * side]];
      for (let v = 1; v < road.length && dist[v] < g.s; v += 1) {
        const p = along(dist[v]);
        route.push([p.x - p.tz * side * 0.8, p.z + p.tx * side * 0.8]);
      }
      const end = along(g.s);
      route.push([end.x - end.tz * side * 0.8, end.z + end.tx * side * 0.8]);
      route.push([fx + Math.cos(a) * 0.6, fz + Math.sin(a) * 0.6], [fx, fz]);
      const p = new Person(scene, STUDENTS[i % STUDENTS.length], surface, physics, x, z, Math.atan2(-ox, -oz));
      p.walkOnce(route, 1.3 + rng() * 0.4);
      friends.push(p);
    }
    for (const p of friends) p.friends = friends.filter((q) => q !== p);
    people.push(...friends);
  }
  return people;
}
