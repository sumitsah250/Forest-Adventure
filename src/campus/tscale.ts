// The T-scale: the drawing instrument every engineering student carries, swung as a weapon.
//
//  - The model: a 90 cm maple blade with a clear acrylic edge printed in centimetres, and a black
//    T head with brass screws. It rides on the back, grip over the right shoulder, until used.
//  - Moves: a three-hit combo (forehand slash, backhand rising slash, two-handed overhead smash),
//    a running slash, a jump smash, and a charged spin (keep holding after a swing, then let go).
//  - Every move is keyframed: the right wrist (from the shoulder), the blade's direction, the
//    torso's turn, bend and lean, a crouch, and the left hand (balancing, or on the handle). The
//    animator's arm IK takes the wrist targets, so a swing works walking, running or standing.
//    Anticipation, a fast strike, follow-through and recovery come from the key spacing.
//  - Hits: the blade (grip to head) is swept between frames against targets (drones, people);
//    a ray along it finds the world (walls knock it back, the smash thumps the ground).
//  - Effects here: the swing trail, impact flashes, the smash's shockwave and a drone's zap arc.
//    Sounds, sparks, hit-stop and shake belong to the host (main), through MeleeHost.

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import type { Animator, HandTargets } from '../character/animator.ts';
import type { Input } from '../core/input.ts';
import type { Player } from '../player/player.ts';
import { GROUP, groups, type PhysicsWorld } from '../physics/physics.ts';
import { PROBE } from './people.ts';

// ---------------------------------------------------------------------------- the model

/** Blade length past the grip, and the butt behind it (m). */
const BLADE = 0.9;
const BUTT = 0.07;
const BLADE_W = 0.05;
const BLADE_T = 0.006;
const HEAD_L = 0.3;
const HEAD_W = 0.055;
const HEAD_T = 0.019;
/** From the grip to the middle of the head, where most hits land. */
const REACH = BLADE + HEAD_W / 2 - 0.012;

/** The acrylic edge: centimetre ticks and numbers, on clear plastic. */
function scaleTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 32;
  const g = c.getContext('2d')!;
  g.fillStyle = 'rgba(225, 240, 248, 0.32)';
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = 'rgba(16, 18, 22, 0.95)';
  const cm = c.width / 90;
  for (let i = 0; i <= 900; i += 1) {
    const x = (i / 10) * cm;
    const h = i % 100 === 0 ? 20 : i % 50 === 0 ? 15 : i % 10 === 0 ? 11 : 0;
    if (h) g.fillRect(x, 0, i % 100 === 0 ? 2 : 1.4, h);
  }
  g.font = 'bold 9px Arial, sans-serif';
  g.textAlign = 'center';
  for (let k = 1; k < 9; k += 1) g.fillText(String(k * 10), k * 10 * cm, 30);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/**
 * The T-scale, built along +Z from the grip (origin) to the head; the blade's width runs along
 * Y and its thickness along X (the flat faces press on the palm).
 */
function buildModel(): { obj: THREE.Group; glow: THREE.MeshStandardMaterial } {
  const obj = new THREE.Group();
  obj.name = 'tscale';
  const maple = new THREE.MeshStandardMaterial({ color: '#d9bb8c', roughness: 0.55 });
  const glow = new THREE.MeshStandardMaterial({ color: '#ffffff', map: scaleTexture(), transparent: true, roughness: 0.12, emissive: '#38e1ff', emissiveIntensity: 0, depthWrite: false });
  const abs = new THREE.MeshStandardMaterial({ color: '#17181b', roughness: 0.42 });
  const brass = new THREE.MeshStandardMaterial({ color: '#c9a24a', metalness: 0.9, roughness: 0.35 });
  const wood = new THREE.Mesh(new THREE.BoxGeometry(BLADE_T, BLADE_W * 0.68, BLADE + BUTT), maple);
  wood.position.set(0, -BLADE_W * 0.16, (BLADE - BUTT) / 2);
  const edge = new THREE.Mesh(new THREE.BoxGeometry(BLADE_T * 0.85, BLADE_W * 0.32, BLADE - 0.02), glow);
  // The scale's numbers read along the edge: the texture runs along the box's long side (local z).
  const uv = edge.geometry.getAttribute('uv') as THREE.BufferAttribute;
  const pos = edge.geometry.getAttribute('position') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i += 1) uv.setXY(i, pos.getZ(i) / (BLADE - 0.02) + 0.5, pos.getY(i) / (BLADE_W * 0.32) + 0.5);
  edge.position.set(0, BLADE_W * 0.34, BLADE / 2 - 0.01);
  edge.renderOrder = 2;
  const head = new THREE.Mesh(new THREE.BoxGeometry(HEAD_T, HEAD_L, HEAD_W), abs);
  // Flush with one face of the blade, standing proud of the other (it hooks the drawing board).
  head.position.set(-(HEAD_T - BLADE_T) / 2, 0, BLADE + HEAD_W / 2 - 0.012);
  obj.add(wood, edge, head);
  // The four brass screws are one mesh (one draw call, not four).
  const screws: THREE.BufferGeometry[] = [];
  for (const y of [-0.012, 0.012]) for (const z of [-0.012, 0.012]) {
    screws.push(new THREE.CylinderGeometry(0.0045, 0.0045, 0.004, 8).rotateZ(Math.PI / 2).translate(BLADE_T / 2 + 0.001, y, BLADE + HEAD_W / 2 - 0.012 + z));
  }
  obj.add(new THREE.Mesh(mergeGeometries(screws)!, brass));
  // A strip of grip tape over the end someone wrapped it at.
  const tape = new THREE.Mesh(new THREE.BoxGeometry(BLADE_T + 0.003, BLADE_W + 0.003, 0.15), new THREE.MeshStandardMaterial({ color: '#2b2f3a', roughness: 0.9 }));
  tape.position.set(0, 0, 0.02);
  obj.add(tape);
  // The blade, the head and the tape cast its shadow (the screws and the glowing edge are too small to show).
  for (const m of [wood, head, tape]) m.castShadow = true;
  return { obj, glow };
}

// ---------------------------------------------------------------------------- moves

type V3 = readonly [number, number, number];

interface Key {
  t: number;
  /** Right wrist from the right shoulder (character space: +x left, +y up, +z ahead), m for a 0.56 m arm; H = at the back slot. */
  w: V3 | 'H';
  /** Blade direction, grip to head (character space); H = as it sits in the back slot. */
  b: V3 | 'H';
  /** Torso turn (+ left), bend (+ forward), lean (+ toward the left side). */
  yaw?: number;
  pitch?: number;
  roll?: number;
  crouch?: number;
  /** Left wrist from the left shoulder, or 'grip': on the handle above the right hand. */
  l?: V3 | 'grip';
  /** Ease into this key (slow out of the last one and into this one) instead of keeping speed through it. */
  ease?: boolean;
}

export type MoveId = 'slashR' | 'slashL' | 'smash' | 'jump' | 'spin' | 'draw' | 'sheath';

interface Move {
  id: MoveId;
  dur: number;
  keys: Key[];
  /** Part of the move in which the blade hits (none for draw and sheath). */
  hit?: readonly [number, number];
  /** A queued attack starts the next move from here. */
  chain: number;
  power: 1 | 2;
  /** Forward step into the strike (m/s), and when. */
  lunge?: number;
  lungeAt?: number;
  swish?: 'light' | 'heavy' | 'spin';
  swishAt?: number;
  /** The head meets the ground here (the smashes). */
  slamAt?: number;
  /** A full turn of the body over [from, to] (the spin). */
  spin?: { from: number; to: number };
  /** Held here until the feet touch the ground (the jump smash). */
  holdAir?: number;
  /** The T-scale changes hands here: into the hand (draw) or onto the back (sheath). */
  swapAt?: number;
}

const RELAX: V3 = [0.02, -0.5, 0.07];
const LEFT_RELAX: V3 = [-0.02, -0.5, 0.08];
/** Drawn and waiting: resting on the right shoulder like a bat. */
const REST: Key = { t: 0, w: [-0.03, -0.26, 0.24], b: [-0.12, 0.58, -0.8], l: LEFT_RELAX };

const MOVES: Record<MoveId, Move> = {
  // Forehand: wind up over the right shoulder, sweep flat across the front, finish low left.
  slashR: {
    id: 'slashR', dur: 0.5, hit: [0.37, 0.6], chain: 0.56, power: 1, lunge: 2.6, lungeAt: 0.36, swish: 'light', swishAt: 0.34,
    keys: [
      { ...REST, t: 0 },
      { t: 0.3, w: [-0.32, -0.02, -0.1], b: [-0.62, 0.42, -0.66], yaw: -0.7, pitch: -0.04, crouch: 0.12, l: [0.22, -0.22, 0.3], ease: true },
      { t: 0.4, w: [-0.27, -0.1, 0.3], b: [-0.97, 0.12, 0.2], yaw: -0.35, crouch: 0.14, l: [0.26, -0.25, 0.18] },
      { t: 0.47, w: [-0.02, -0.14, 0.48], b: [0.05, -0.02, 1], yaw: 0.05, pitch: 0.06, crouch: 0.15, l: [0.25, -0.3, 0] },
      { t: 0.56, w: [0.26, -0.2, 0.3], b: [0.95, -0.12, 0.25], yaw: 0.42, pitch: 0.08, crouch: 0.12, l: [0.3, -0.32, -0.12] },
      { t: 0.7, w: [0.33, -0.32, 0.06], b: [0.62, -0.38, -0.68], yaw: 0.55, pitch: 0.06, crouch: 0.1, l: [0.32, -0.38, -0.15], ease: true },
      { ...REST, t: 1, ease: true },
    ],
  },
  // Backhand: from low on the left, rising across to high on the right.
  slashL: {
    id: 'slashL', dur: 0.5, hit: [0.33, 0.58], chain: 0.55, power: 1, lunge: 2.3, lungeAt: 0.33, swish: 'light', swishAt: 0.31,
    keys: [
      { ...REST, t: 0 },
      { t: 0.26, w: [0.28, -0.28, 0.12], b: [0.72, -0.28, -0.63], yaw: 0.62, crouch: 0.12, l: [0.12, -0.35, 0.05], ease: true },
      { t: 0.36, w: [0.22, -0.2, 0.38], b: [0.92, -0.15, 0.36], yaw: 0.32, crouch: 0.14, l: [0.2, -0.3, 0.1] },
      { t: 0.44, w: [-0.05, -0.08, 0.5], b: [-0.05, 0.2, 0.98], yaw: -0.05, crouch: 0.12, l: [0.3, -0.3, 0.1] },
      { t: 0.53, w: [-0.3, 0.04, 0.3], b: [-0.9, 0.36, 0.22], yaw: -0.42, roll: -0.06, l: [0.32, -0.32, 0.18] },
      { t: 0.66, w: [-0.34, 0.12, 0], b: [-0.58, 0.55, -0.6], yaw: -0.52, roll: -0.08, l: [0.3, -0.36, 0.12], ease: true },
      { ...REST, t: 1, ease: true },
    ],
  },
  // The finisher: both hands, up over the head, leaning back, then down into the ground.
  smash: {
    id: 'smash', dur: 0.78, hit: [0.44, 0.62], chain: 0.84, power: 2, lunge: 3, lungeAt: 0.44, swish: 'heavy', swishAt: 0.42, slamAt: 0.575,
    keys: [
      { ...REST, t: 0 },
      { t: 0.36, w: [0.06, 0.4, -0.06], b: [0.02, 0.42, -0.91], yaw: -0.08, pitch: -0.24, crouch: 0.04, l: 'grip', ease: true },
      { t: 0.46, w: [0.05, 0.32, 0.28], b: [0, 0.9, 0.43], pitch: -0.06, crouch: 0.08, l: 'grip' },
      { t: 0.52, w: [0.03, -0.18, 0.52], b: [0, -0.2, 0.98], pitch: 0.3, crouch: 0.32, l: 'grip' },
      { t: 0.58, w: [0.03, -0.4, 0.5], b: [0, -0.82, 0.57], pitch: 0.42, crouch: 0.44, l: 'grip' },
      { t: 0.8, w: [0.03, -0.38, 0.48], b: [0, -0.76, 0.65], pitch: 0.34, crouch: 0.36, l: 'grip', ease: true },
      { ...REST, t: 1, ease: true },
    ],
  },
  // In the air: the smash held up overhead until the feet land, then down.
  jump: {
    id: 'jump', dur: 0.66, hit: [0.4, 0.62], chain: 0.84, power: 2, lunge: 1.5, lungeAt: 0.4, swish: 'heavy', swishAt: 0.38, slamAt: 0.56, holdAir: 0.3,
    keys: [
      { ...REST, t: 0 },
      { t: 0.3, w: [0.06, 0.42, -0.08], b: [0.02, 0.38, -0.92], pitch: -0.3, crouch: 0.1, l: 'grip', ease: true },
      { t: 0.44, w: [0.05, 0.3, 0.3], b: [0, 0.88, 0.47], pitch: -0.05, crouch: 0.2, l: 'grip' },
      { t: 0.5, w: [0.03, -0.2, 0.52], b: [0, -0.25, 0.97], pitch: 0.32, crouch: 0.42, l: 'grip' },
      { t: 0.56, w: [0.03, -0.42, 0.5], b: [0, -0.84, 0.54], pitch: 0.44, crouch: 0.52, l: 'grip' },
      { t: 0.8, w: [0.03, -0.38, 0.48], b: [0, -0.76, 0.65], pitch: 0.34, crouch: 0.4, l: 'grip', ease: true },
      { ...REST, t: 1, ease: true },
    ],
  },
  // Charged: crouched with the blade low behind, then a full turn with it out at arm's length.
  spin: {
    id: 'spin', dur: 0.85, hit: [0.16, 0.8], chain: 0.9, power: 2, lunge: 1.6, lungeAt: 0.15, swish: 'spin', swishAt: 0.14, spin: { from: 0.15, to: 0.77 },
    keys: [
      { t: 0, w: [-0.3, -0.42, -0.22], b: [-0.42, -0.3, -0.86], yaw: -0.9, crouch: 0.35, l: [0.26, -0.22, 0.28] },
      { t: 0.18, w: [-0.44, -0.14, 0.16], b: [-0.92, 0.02, 0.38], yaw: -0.25, crouch: 0.25, l: [0.3, -0.2, 0.05] },
      { t: 0.76, w: [-0.44, -0.12, 0.18], b: [-0.9, 0.04, 0.42], yaw: -0.2, crouch: 0.22, l: [0.3, -0.2, 0.05] },
      { ...REST, t: 1, ease: true },
    ],
  },
  // Over the right shoulder to the grip in the back slot, and out.
  draw: {
    id: 'draw', dur: 0.16, chain: 1, power: 1, swapAt: 0.85,
    keys: [
      { t: 0, w: RELAX, b: 'H', l: LEFT_RELAX },
      { t: 1, w: 'H', b: 'H', yaw: -0.12, l: LEFT_RELAX, ease: true },
    ],
  },
  // Back into the slot, and the hand down.
  sheath: {
    id: 'sheath', dur: 0.55, chain: 1, power: 1, swapAt: 0.5,
    keys: [
      { ...REST, t: 0 },
      { t: 0.5, w: 'H', b: 'H', yaw: -0.12, l: LEFT_RELAX, ease: true },
      { t: 1, w: RELAX, b: 'H', l: LEFT_RELAX, ease: true },
    ],
  },
};

const COMBO: MoveId[] = ['slashR', 'slashL', 'smash'];
/** Drawn and idle: the shoulder rest, held. */
const GUARD: Move = { id: 'slashR', dur: 1, chain: 1, power: 1, keys: [REST, { ...REST, t: 1 }] };

/** The back slot (in the chest bone's frame, which is character space at bind): grip over the right shoulder, blade down to the left hip. */
const SLOT_GRIP = new THREE.Vector3(-0.17, 0.44, -0.25);
const SLOT_DIR = new THREE.Vector3(0.47, -0.88, -0.07).normalize();
const SLOT_Q = (() => {
  const z = SLOT_DIR.clone();
  const back = new THREE.Vector3(0, 0, -1);
  const x = back.addScaledVector(z, -back.dot(z)).normalize();
  const y = new THREE.Vector3().crossVectors(z, x);
  return new THREE.Quaternion().setFromRotationMatrix(new THREE.Matrix4().makeBasis(x, y, z));
})();
/** The grip inside the fist, in the hand bone's frame (along the fingers, toward the palm). */
const PALM = new THREE.Vector3(0.03, -0.08, 0);

interface Pose {
  w: THREE.Vector3;
  b: THREE.Vector3;
  yaw: number;
  pitch: number;
  roll: number;
  crouch: number;
  l: THREE.Vector3;
  /** Left hand on the handle (0..1). */
  grip: number;
}

const newPose = (): Pose => ({ w: new THREE.Vector3(), b: new THREE.Vector3(0, 0, 1), yaw: 0, pitch: 0, roll: 0, crouch: 0, l: new THREE.Vector3(), grip: 0 });

function smooth(x: number): number {
  const t = THREE.MathUtils.clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
}

function cr(p0: number, p1: number, p2: number, p3: number, f: number): number {
  const f2 = f * f;
  return 0.5 * (2 * p1 + (-p0 + p2) * f + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f2 + (-p0 + 3 * p1 - 3 * p2 + p3) * f2 * f);
}

/** The pose of a move at `u` (0..1): Catmull-Rom through the keys, eased into keys that ask for it. */
function evalMove(m: Move, u: number, out: Pose, slotW: THREE.Vector3, slotB: THREE.Vector3): Pose {
  const K = m.keys;
  let i = 0;
  while (i < K.length - 2 && u >= K[i + 1].t) i += 1;
  const k0 = K[Math.max(0, i - 1)];
  const k1 = K[i];
  const k2 = K[i + 1];
  const k3 = K[Math.min(K.length - 1, i + 2)];
  let f = THREE.MathUtils.clamp((u - k1.t) / Math.max(1e-4, k2.t - k1.t), 0, 1);
  if (k2.ease) f = smooth(f);
  const W = (k: Key, j: number) => (k.w === 'H' ? slotW.getComponent(j) : k.w[j]);
  const B = (k: Key, j: number) => (k.b === 'H' ? slotB.getComponent(j) : k.b[j]);
  const L = (k: Key, j: number) => (k.l === 'grip' || !k.l ? LEFT_RELAX[j] : k.l[j]);
  for (let j = 0; j < 3; j += 1) {
    out.w.setComponent(j, cr(W(k0, j), W(k1, j), W(k2, j), W(k3, j), f));
    out.b.setComponent(j, cr(B(k0, j), B(k1, j), B(k2, j), B(k3, j), f));
    out.l.setComponent(j, cr(L(k0, j), L(k1, j), L(k2, j), L(k3, j), f));
  }
  if (out.b.lengthSq() < 1e-6) out.b.set(0, 0, 1);
  out.b.normalize();
  out.yaw = cr(k0.yaw ?? 0, k1.yaw ?? 0, k2.yaw ?? 0, k3.yaw ?? 0, f);
  out.pitch = cr(k0.pitch ?? 0, k1.pitch ?? 0, k2.pitch ?? 0, k3.pitch ?? 0, f);
  out.roll = cr(k0.roll ?? 0, k1.roll ?? 0, k2.roll ?? 0, k3.roll ?? 0, f);
  out.crouch = Math.max(0, cr(k0.crouch ?? 0, k1.crouch ?? 0, k2.crouch ?? 0, k3.crouch ?? 0, f));
  out.grip = THREE.MathUtils.lerp(k1.l === 'grip' ? 1 : 0, k2.l === 'grip' ? 1 : 0, f);
  return out;
}

function copyPose(a: Pose, b: Pose): void {
  b.w.copy(a.w);
  b.b.copy(a.b);
  b.l.copy(a.l);
  b.yaw = a.yaw;
  b.pitch = a.pitch;
  b.roll = a.roll;
  b.crouch = a.crouch;
  b.grip = a.grip;
}

// ---------------------------------------------------------------------------- geometry helpers

const _d1 = new THREE.Vector3();
const _d2 = new THREE.Vector3();
const _r = new THREE.Vector3();
const _c1 = new THREE.Vector3();
const _c2 = new THREE.Vector3();

/** Closest distance between segments p1-q1 and p2-q2; the closest point on the first goes in `at`. */
function segSeg(p1: THREE.Vector3, q1: THREE.Vector3, p2: THREE.Vector3, q2: THREE.Vector3, at: THREE.Vector3): number {
  _d1.subVectors(q1, p1);
  _d2.subVectors(q2, p2);
  _r.subVectors(p1, p2);
  const a = _d1.dot(_d1);
  const e = _d2.dot(_d2);
  const f = _d2.dot(_r);
  let s = 0;
  let t = 0;
  if (a <= 1e-9 && e <= 1e-9) {
    at.copy(p1);
    return p1.distanceTo(p2);
  }
  if (a <= 1e-9) t = THREE.MathUtils.clamp(f / e, 0, 1);
  else {
    const c = _d1.dot(_r);
    if (e <= 1e-9) s = THREE.MathUtils.clamp(-c / a, 0, 1);
    else {
      const b = _d1.dot(_d2);
      const den = a * e - b * b;
      s = den > 1e-9 ? THREE.MathUtils.clamp((b * f - c * e) / den, 0, 1) : 0;
      t = (b * s + f) / e;
      if (t < 0) {
        t = 0;
        s = THREE.MathUtils.clamp(-c / a, 0, 1);
      } else if (t > 1) {
        t = 1;
        s = THREE.MathUtils.clamp((b - c) / a, 0, 1);
      }
    }
  }
  _c1.copy(p1).addScaledVector(_d1, s);
  _c2.copy(p2).addScaledVector(_d2, t);
  at.copy(_c1);
  return _c1.distanceTo(_c2);
}

// ---------------------------------------------------------------------------- effects

/** A ribbon behind the blade through the strike: recent positions of its middle and head, smoothed, fading with age. */
class Trail {
  readonly mesh: THREE.Mesh;
  private samples: { a: THREE.Vector3; b: THREE.Vector3; t: number }[] = [];
  private pos: Float32Array;
  private col: Float32Array;
  private geo: THREE.BufferGeometry;
  private color = new THREE.Color();
  private pa = new THREE.Vector3();
  private pb = new THREE.Vector3();
  private static readonly MAX = 12;
  private static readonly SUB = 4;
  private static readonly LIFE = 0.16;

  constructor() {
    const n = (Trail.MAX - 1) * Trail.SUB + 1;
    this.pos = new Float32Array(n * 2 * 3);
    this.col = new Float32Array(n * 2 * 4);
    const idx: number[] = [];
    for (let i = 0; i < n - 1; i += 1) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    this.geo = new THREE.BufferGeometry();
    this.geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    this.geo.setAttribute('color', new THREE.BufferAttribute(this.col, 4).setUsage(THREE.DynamicDrawUsage));
    this.geo.setIndex(idx);
    this.geo.setDrawRange(0, 0);
    const mat = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, toneMapped: false });
    this.mesh = new THREE.Mesh(this.geo, mat);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 6;
  }

  push(a: THREE.Vector3, b: THREE.Vector3, now: number, color: THREE.ColorRepresentation): void {
    this.color.set(color);
    const last = this.samples[this.samples.length - 1];
    if (last && last.b.distanceToSquared(b) < 1e-5) return;
    const s = this.samples.length >= Trail.MAX ? this.samples.shift()! : { a: new THREE.Vector3(), b: new THREE.Vector3(), t: 0 };
    s.a.copy(a);
    s.b.copy(b);
    s.t = now;
    this.samples.push(s);
  }

  update(now: number): void {
    while (this.samples.length && now - this.samples[0].t > Trail.LIFE) this.samples.shift();
    const S = this.samples;
    if (S.length < 2) {
      this.geo.setDrawRange(0, 0);
      return;
    }
    let v = 0;
    const put = (p: THREE.Vector3, age: number, tip: boolean) => {
      this.pos[v * 3] = p.x;
      this.pos[v * 3 + 1] = p.y;
      this.pos[v * 3 + 2] = p.z;
      const k = Math.max(0, 1 - age / Trail.LIFE);
      const a = k * k * (tip ? 0.85 : 0.0);
      this.col[v * 4] = this.color.r;
      this.col[v * 4 + 1] = this.color.g;
      this.col[v * 4 + 2] = this.color.b;
      this.col[v * 4 + 3] = a;
      v += 1;
    };
    const pa = this.pa;
    const pb = this.pb;
    for (let i = 0; i < S.length - 1; i += 1) {
      const s0 = S[Math.max(0, i - 1)];
      const s1 = S[i];
      const s2 = S[i + 1];
      const s3 = S[Math.min(S.length - 1, i + 2)];
      const steps = i === S.length - 2 ? Trail.SUB + 1 : Trail.SUB;
      for (let k = 0; k < steps; k += 1) {
        const f = k / Trail.SUB;
        for (let j = 0; j < 3; j += 1) {
          pa.setComponent(j, cr(s0.a.getComponent(j), s1.a.getComponent(j), s2.a.getComponent(j), s3.a.getComponent(j), f));
          pb.setComponent(j, cr(s0.b.getComponent(j), s1.b.getComponent(j), s2.b.getComponent(j), s3.b.getComponent(j), f));
        }
        const age = now - THREE.MathUtils.lerp(s1.t, s2.t, f);
        put(pa, age, false);
        put(pb, age, true);
      }
    }
    (this.geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (this.geo.getAttribute('color') as THREE.BufferAttribute).needsUpdate = true;
    this.geo.setDrawRange(0, Math.max(0, (v / 2 - 1) * 6));
  }

  clear(): void {
    this.samples.length = 0;
    this.geo.setDrawRange(0, 0);
  }
}

function starTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d')!;
  const r = g.createRadialGradient(64, 64, 0, 64, 64, 64);
  r.addColorStop(0, 'rgba(255,255,255,1)');
  r.addColorStop(0.18, 'rgba(255,250,230,0.85)');
  r.addColorStop(0.45, 'rgba(255,220,160,0.2)');
  r.addColorStop(1, 'rgba(255,200,120,0)');
  g.fillStyle = r;
  g.fillRect(0, 0, 128, 128);
  // Four thin rays.
  g.globalCompositeOperation = 'lighter';
  for (const [w, h] of [[128, 5], [5, 128]]) {
    const lg = g.createLinearGradient(64 - w / 2, 64 - h / 2, 64 + w / 2, 64 + h / 2);
    lg.addColorStop(0, 'rgba(255,255,255,0)');
    lg.addColorStop(0.5, 'rgba(255,255,255,0.9)');
    lg.addColorStop(1, 'rgba(255,255,255,0)');
    g.fillStyle = lg;
    g.fillRect(64 - w / 2, 64 - h / 2, w, h);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Bright stars where blows land, and the ring of the smash on the ground. */
class Impacts {
  readonly group = new THREE.Group();
  private stars: { s: THREE.Sprite; t: number; size: number }[] = [];
  private rings: { m: THREE.Mesh; t: number; size: number }[] = [];
  private next = 0;
  private nextRing = 0;

  constructor() {
    const tex = starTexture();
    for (let i = 0; i < 5; i += 1) {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false }));
      s.visible = false;
      s.renderOrder = 9;
      this.group.add(s);
      this.stars.push({ s, t: 1, size: 1 });
    }
    const geo = new THREE.RingGeometry(0.82, 1, 48).rotateX(-Math.PI / 2);
    for (let i = 0; i < 2; i += 1) {
      const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: '#fff1d0', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, fog: false, toneMapped: false }));
      m.visible = false;
      m.renderOrder = 5;
      this.group.add(m);
      this.rings.push({ m, t: 1, size: 1 });
    }
  }

  star(at: THREE.Vector3, size: number, color: THREE.ColorRepresentation): void {
    const st = this.stars[this.next];
    this.next = (this.next + 1) % this.stars.length;
    st.s.position.copy(at);
    (st.s.material as THREE.SpriteMaterial).color.set(color);
    st.s.material.rotation = Math.random() * Math.PI;
    st.t = 0;
    st.size = size;
    st.s.visible = true;
  }

  ring(at: THREE.Vector3, size: number): void {
    const r = this.rings[this.nextRing];
    this.nextRing = (this.nextRing + 1) % this.rings.length;
    r.m.position.copy(at);
    r.t = 0;
    r.size = size;
    r.m.visible = true;
  }

  update(dt: number): void {
    for (const st of this.stars) {
      if (!st.s.visible) continue;
      st.t += dt / 0.16;
      if (st.t >= 1) {
        st.s.visible = false;
        continue;
      }
      const k = st.t;
      st.s.scale.setScalar(st.size * (0.35 + 0.9 * Math.sqrt(k)));
      st.s.material.opacity = (1 - k) * (1 - k);
    }
    for (const r of this.rings) {
      if (!r.m.visible) continue;
      r.t += dt / 0.38;
      if (r.t >= 1) {
        r.m.visible = false;
        continue;
      }
      const k = 1 - (1 - r.t) * (1 - r.t);
      r.m.scale.setScalar(0.3 + r.size * k);
      (r.m.material as THREE.MeshBasicMaterial).opacity = 0.75 * (1 - r.t);
    }
  }
}

/** A drone's zap: a jittering electric arc from it to the player for a moment. */
class ZapArc {
  readonly mesh: THREE.Mesh;
  private from = new THREE.Vector3();
  private to = new THREE.Vector3();
  private t = 1;
  private pts: THREE.Vector3[] = Array.from({ length: 10 }, () => new THREE.Vector3());

  constructor() {
    this.mesh = new THREE.Mesh(new THREE.BufferGeometry(), new THREE.MeshBasicMaterial({ color: '#9fe9ff', transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false }));
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 8;
  }

  fire(from: THREE.Vector3, to: THREE.Vector3): void {
    this.from.copy(from);
    this.to.copy(to);
    this.t = 0;
    this.mesh.visible = true;
  }

  update(dt: number): void {
    if (!this.mesh.visible) return;
    this.t += dt / 0.3;
    if (this.t >= 1) {
      this.mesh.visible = false;
      return;
    }
    const n = this.pts.length;
    const jit = 0.18 * (1 - this.t * 0.5);
    for (let i = 0; i < n; i += 1) {
      const f = i / (n - 1);
      this.pts[i].lerpVectors(this.from, this.to, f);
      if (i > 0 && i < n - 1) this.pts[i].add(_r.set(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).multiplyScalar(jit * 2));
    }
    this.mesh.geometry.dispose();
    this.mesh.geometry = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(this.pts, false, 'catmullrom', 0.1), 24, 0.022 + 0.02 * (1 - this.t), 4, false);
    (this.mesh.material as THREE.MeshBasicMaterial).opacity = Math.random() < 0.25 ? 0.35 : 1 - this.t * 0.6;
  }
}

/** A word from someone you just bonked, over their head for a moment. */
export class Barks {
  private items: { el: HTMLDivElement; pos: THREE.Vector3; t: number }[] = [];
  private v = new THREE.Vector3();
  private parent: HTMLElement;

  constructor(parent: HTMLElement) {
    this.parent = parent;
  }

  say(pos: THREE.Vector3, text: string): void {
    // One bubble per person at a time.
    const same = this.items.find((b) => b.pos === pos);
    if (same) {
      same.el.textContent = text;
      same.t = 0;
      return;
    }
    if (this.items.length >= 4) this.items.shift()!.el.remove();
    const el = document.createElement('div');
    el.className = 'cq-bark';
    el.textContent = text;
    this.parent.appendChild(el);
    this.items.push({ el, pos, t: 0 });
  }

  update(dt: number, camera: THREE.Camera): void {
    for (let i = this.items.length - 1; i >= 0; i -= 1) {
      const b = this.items[i];
      b.t += dt;
      if (b.t > 2) {
        b.el.remove();
        this.items.splice(i, 1);
        continue;
      }
      this.v.set(b.pos.x, b.pos.y + 2.05 + b.t * 0.12, b.pos.z).project(camera);
      const on = this.v.z < 1 && Math.abs(this.v.x) < 1.2 && Math.abs(this.v.y) < 1.2;
      b.el.style.opacity = on ? String(Math.min(1, (2 - b.t) * 2.5)) : '0';
      b.el.style.transform = `translate(-50%, -100%) translate(${((this.v.x + 1) / 2) * window.innerWidth}px, ${((1 - this.v.y) / 2) * window.innerHeight}px) scale(${b.t < 0.12 ? 0.7 + b.t * 2.5 : 1})`;
    }
  }

  clear(): void {
    for (const b of this.items) b.el.remove();
    this.items.length = 0;
  }
}

// ---------------------------------------------------------------------------- the weapon

/**
 * What is swung: the T-scale, or a melee weapon from the wheel (arsenal.ts). Every one uses the same moves;
 * its own model (built along +Z from the grip at the origin, like the T-scale), reach, pace and weight.
 */
export interface MeleeSpec {
  id: string;
  /** Grip to where most hits land (m). */
  reach: number;
  /** Move durations are multiplied by this (a sledgehammer is slow, a katana quick). */
  pace: number;
  /** Added to every move's power: 1 knocks people down even with a light swing. */
  bonus: number;
  /** Weight of the blow (hit-stop, shake, how far people and drones go): 1 for the T-scale. */
  mass: number;
  /** An edge (a slice) or blunt (a thud). */
  edge: boolean;
  /** Both hands on the handle for every move, this far apart (m along the handle). */
  twoHanded?: number;
  trail: string;
}

/** The T-scale itself. */
export const TSCALE_SPEC: MeleeSpec = { id: 'tscale', reach: REACH, pace: 1, bonus: 0, mass: 1, edge: false, trail: '#e8f6ff' };

export interface MeleeTarget {
  /** The thing itself (a Drone or a Person): one hit per swing each. */
  key: object;
  kind: 'drone' | 'person';
  /** A capsule (a to b, radius r; a ball when a equals b). */
  a: THREE.Vector3;
  b: THREE.Vector3;
  r: number;
  /** Aim at this first (a drone diving at you). */
  urgent?: boolean;
}

export interface MeleeHost {
  player: Player;
  physics: PhysicsWorld;
  /** What a swing can hit this frame. */
  targets: (out: MeleeTarget[]) => MeleeTarget[];
  swing: (kind: 'light' | 'heavy' | 'spin', at: THREE.Vector3) => void;
  /** A target struck: `dir` is the blow's direction (unit, level), power 1 or 2. */
  hit: (t: MeleeTarget, at: THREE.Vector3, dir: THREE.Vector3, power: number) => void;
  /** The blade hit the world: what it is made of, where, and the surface normal. */
  wall: (material: 'metal' | 'stone' | 'wood', at: THREE.Vector3, normal: THREE.Vector3, power: number) => void;
  /** The smash's head hit the ground. */
  ground: (at: THREE.Vector3, power: number) => void;
  /** Freeze the game for a moment and shake the camera (0..1). */
  impact: (freeze: number, shake: number) => void;
  /** The charge is full; the T-scale came out; went back. */
  charged: () => void;
  drew: () => void;
  sheathed: () => void;
  /**
   * A swing begins (campus/brawl.ts shows it with a downloaded swing clip over the arms, timed so its blow comes at
   * `hitAt` s, the middle of the move's hit window; the move's own timing, sweep and sounds stay as they are).
   * Optional: without it, or before the clips have loaded, the keyframed swing below is what shows.
   */
  swingClip?: (id: MoveId, dur: number, hitAt: number, twoHanded: boolean) => void;
}

/**
 * The T-scale and its moves. Call `update` once a frame before the physics steps (it reads the
 * controls and sets the player's heading, pace, torso and arm targets) and `afterAnimate` after
 * the player is posed (it places the model and finds what the blade hits).
 */
export class TScale {
  readonly root = new THREE.Group();
  /** Holds whichever weapon is carried (the T-scale's own model, or one from the wheel). */
  private model = new THREE.Group();
  private tscaleModel: THREE.Group;
  private glowMat: THREE.MeshStandardMaterial;
  /** The weapon carried; null: empty-handed (nothing on the back, the attack button does nothing). */
  private spec: MeleeSpec | null = TSCALE_SPEC;
  private trail = new Trail();
  private fx = new Impacts();
  private arc = new ZapArc();
  private host: MeleeHost;
  private reach = 0.56;

  /** In the hand (else in the back slot). */
  private inHand = false;
  /** Out (drawn or drawing); false once it is back on the back. */
  private out = false;
  private move: Move | null = null;
  private u = 0;
  private queued = false;
  private combo = 0;
  /** Seconds since the last move ended (the combo resets after a pause). */
  private sinceMove = 9;
  private guardT = 0;
  private charging = false;
  private charge = 0;
  private faceStart = 0;
  private hitSet = new Set<object>();
  private wallHit = false;
  private slammed = false;
  private recoil = 0;
  private sprintLunge = false;
  private pose = newPose();
  private from = newPose();
  private eval = newPose();
  private blendT = 1;
  private torso = { yaw: 0, pitch: 0, roll: 0 };
  private look = new THREE.Vector3();
  private slotW = new THREE.Vector3(0.04, 0.12, -0.18);
  private slotB = SLOT_DIR.clone();
  private time = 0;
  /** Blade in the world this frame and the last: grip and head. */
  private grip = new THREE.Vector3();
  private head = new THREE.Vector3();
  private prevGrip = new THREE.Vector3();
  private prevHead = new THREE.Vector3();
  private hasPrev = false;
  private targets: MeleeTarget[] = [];
  private hands: HandTargets;
  private handsFn: (a: Animator) => HandTargets | null;

  constructor(host: MeleeHost) {
    this.host = host;
    const m = buildModel();
    this.tscaleModel = m.obj;
    this.glowMat = m.glow;
    this.model.name = 'melee-weapon';
    this.model.add(this.tscaleModel);
    this.root.name = 'tscale-root';
    this.root.add(this.model, this.trail.mesh, this.fx.group, this.arc.mesh);
    const rig = host.player.character;
    if (rig) {
      const j = rig.joints;
      const d = (a: keyof typeof j, b: keyof typeof j) => Math.hypot(j[a][0] - j[b][0], j[a][1] - j[b][1], j[a][2] - j[b][2]);
      this.reach = d('upperArm.R', 'foreArm.R') + d('foreArm.R', 'hand.R');
    }
    const T = () => ({ pos: new THREE.Vector3(), dir: new THREE.Vector3(0, -1, 0), thumb: new THREE.Vector3(0, 0, 1) });
    this.hands = { right: T(), left: T(), rightPole: new THREE.Vector3(), leftPole: new THREE.Vector3() };
    this.handsFn = (a) => this.handTargets(a);
  }

  /** Not drawn at all (seated in Kalki: it would stick through the seat). */
  hidden = false;

  /** The weapon carried (null: empty-handed). */
  get weapon(): MeleeSpec | null {
    return this.spec;
  }

  /**
   * Carries another weapon: `model` is built along +Z from its grip (null with the T-scale's spec: its own).
   * Whatever was in hand goes away at once; `draw` brings the new one straight into the hand.
   */
  setWeapon(spec: MeleeSpec | null, model: THREE.Object3D | null, draw = false): void {
    this.stow();
    this.model.clear();
    this.spec = spec;
    if (spec) this.model.add(spec === TSCALE_SPEC || !model ? this.tscaleModel : model);
    if (spec && draw) {
      this.begin('draw');
      this.out = true;
    }
  }

  /** Mid-swing, charging, or drawing / putting away: the arms are busy. */
  get busy(): boolean {
    return !!this.move || this.charging;
  }

  get drawn(): boolean {
    return this.out;
  }

  /** The zap of a drone. */
  zap(from: THREE.Vector3, to: THREE.Vector3): void {
    this.arc.fire(from, to);
  }

  /** Stop at once (a hit, a teleport, a cutscene): back on the back, arms free. */
  stow(): void {
    this.move = null;
    this.charging = false;
    this.charge = 0;
    this.queued = false;
    this.out = false;
    this.inHand = false;
    this.recoil = 0;
    this.trail.clear();
    this.hasPrev = false;
    this.release();
  }

  /** Knocked off balance (a zap): the swing stops, the T-scale stays out. */
  interrupt(): void {
    if (!this.out) return;
    this.move = null;
    this.charging = false;
    this.charge = 0;
    this.queued = false;
    this.trail.clear();
    this.guardT = 0;
  }

  private release(): void {
    const p = this.host.player;
    p.hands = null;
    p.faceYaw = null;
    p.torso = null;
    p.actionCrouch = 0;
    p.actionLook = null;
    p.speedScale = 1;
    p.noSprint = false;
    p.clipFade = 8;
  }

  /**
   * Once a frame, before the physics steps. `active`: on foot and in play (no message, no
   * cutscene). Off foot (in Kalki) it goes on the back at once.
   */
  update(dt: number, input: Input, active: boolean, onFoot: boolean): void {
    const p = this.host.player;
    if (!onFoot) {
      if (this.out || this.move) this.stow();
      return;
    }
    if (!active) {
      // Paused (a message, a cutscene): hold the pose, take no input.
      if (this.charging) {
        this.charging = false;
        this.charge = 0;
      }
      return;
    }
    this.time += dt;
    if (!this.spec) {
      // Empty-handed: nothing to swing.
      if (this.out || this.move) this.stow();
      else this.release();
      return;
    }
    const mouse = input.pointerLocked || input.isTouch;
    const pressed = input.pressed('KeyF') || (mouse && input.pressed('attack'));
    const held = input.held('KeyF') || (mouse && input.held('attack'));

    if (pressed) {
      if (!this.out) {
        // Straight from free arms into the draw (no pose of ours to blend from).
        this.begin('draw');
        this.out = true;
        this.queued = true;
      } else if (this.move) {
        if (this.move.id === 'sheath') {
          // Changed your mind: straight back out.
          this.begin(this.inHand ? this.pick() : 'draw');
          if (!this.inHand) this.queued = true;
        } else if (this.u > 0.2) this.queued = true;
      } else if (!this.charging) this.begin(this.pick());
    }
    // Away on the back and nothing started: hands off the body (the model's own clips walk it).
    if (!this.out && !this.move) {
      this.release();
      return;
    }

    // Holding on after a swing winds up the spin.
    if (this.move && this.inHand && held && !this.queued && this.move.hit && this.move.id !== 'spin' && this.u >= this.move.chain) {
      this.move = null;
      this.charging = true;
      this.charge = 0;
      copyPose(this.pose, this.from);
      this.blendT = 0;
    }
    if (this.charging) {
      if (held) {
        const was = this.charge;
        this.charge = Math.min(1, this.charge + dt / 0.75);
        if (was < 1 && this.charge >= 1) this.host.charged();
        evalMove(MOVES.spin, 0, this.eval, this.slotW, this.slotB);
      } else {
        this.charging = false;
        if (this.charge >= 0.35) this.begin('spin');
        this.charge = 0;
      }
    }

    // ---------------------------------------------------------------- the move
    const m = this.move;
    if (m) {
      const was = this.u;
      const holding = m.holdAir !== undefined && this.u >= m.holdAir && !p.grounded;
      // Drawing and putting away take the same time with any weapon; swings go at its pace.
      const dur = m.hit ? m.dur * (this.spec?.pace ?? 1) : m.dur;
      if (!holding) this.u = Math.min(1, this.u + dt / dur);
      const u = this.u;
      const crossed = (at: number | undefined) => at !== undefined && was < at && u >= at;
      if (crossed(m.swishAt)) this.host.swing(m.swish!, this.head);
      if (crossed(m.lungeAt)) {
        const l = (m.lunge ?? 0) + (this.sprintLunge ? 3.2 : 0);
        p.push(-Math.sin(this.faceStart) * l, -Math.cos(this.faceStart) * l);
      }
      if (crossed(m.swapAt)) {
        this.inHand = m.id === 'draw';
        if (m.id === 'draw') this.host.drew();
        else this.host.sheathed();
      }
      if (m.spin) {
        const f = smooth((u - m.spin.from) / (m.spin.to - m.spin.from));
        p.faceYaw = this.faceStart + f * Math.PI * 2;
      }
      evalMove(m, u, this.eval, this.slotW, this.slotB);
      if (this.queued && u >= m.chain) {
        this.queued = false;
        this.begin(this.pick());
      } else if (u >= 1) {
        this.move = null;
        this.sinceMove = 0;
        if (m.id === 'sheath') {
          this.out = false;
          this.release();
          return;
        }
      }
    } else if (!this.charging) {
      this.sinceMove += dt;
      // Drawn and idle: resting on the shoulder, breathing; back on the back after a few seconds.
      evalMove(GUARD, 0, this.eval, this.slotW, this.slotB);
      this.eval.w.y += Math.sin(this.time * 1.7) * 0.008;
      this.guardT += dt;
      if (this.guardT > 4 && this.out) this.begin('sheath');
    }
    if (this.move || this.charging) this.guardT = 0;

    // Blend into a new move from wherever the last one was.
    this.blendT += dt;
    const bw = smooth(this.blendT / 0.09);
    const P = this.pose;
    P.w.lerpVectors(this.from.w, this.eval.w, bw);
    P.b.lerpVectors(this.from.b, this.eval.b, bw).normalize();
    P.l.lerpVectors(this.from.l, this.eval.l, bw);
    P.yaw = THREE.MathUtils.lerp(this.from.yaw, this.eval.yaw, bw);
    P.pitch = THREE.MathUtils.lerp(this.from.pitch, this.eval.pitch, bw);
    P.roll = THREE.MathUtils.lerp(this.from.roll, this.eval.roll, bw);
    P.crouch = THREE.MathUtils.lerp(this.from.crouch, this.eval.crouch, bw);
    P.grip = THREE.MathUtils.lerp(this.from.grip, this.eval.grip, bw);
    // A two-handed weapon: the left hand joins the right on the handle for every swing (carried, it rests on the shoulder in one).
    if (this.spec?.twoHanded && this.inHand && (this.move?.hit || this.charging)) P.grip = Math.max(P.grip, smooth(this.blendT / 0.12));
    // Bounced off a wall: the arm thrown back along the blade, easing out.
    if (this.recoil > 0) {
      P.w.addScaledVector(P.b, -0.2 * this.recoil);
      this.recoil = Math.max(0, this.recoil - dt * 5);
    }
    // A charging spin shakes a little.
    if (this.charging && this.charge > 0.5) P.w.x += (Math.random() - 0.5) * 0.01 * this.charge;

    // ---------------------------------------------------------------- the body
    const busy = this.busy;
    p.hands = this.handsFn;
    p.clipFade = 30;
    this.torso.yaw = P.yaw;
    this.torso.pitch = P.pitch;
    this.torso.roll = P.roll;
    p.torso = this.torso;
    p.actionCrouch = P.crouch;
    p.speedScale = busy ? (this.charging ? 0.5 : 0.42) : 1;
    p.noSprint = busy;
    if (!busy) p.actionLook = null;
    if (!this.move || !this.move.spin) {
      p.faceRate = 22;
      if (!busy) p.faceYaw = null;
    } else p.faceRate = Infinity;
  }

  /** Begins a move: picks who it is aimed at and turns to them (or where the camera looks). */
  private begin(id: MoveId): void {
    const p = this.host.player;
    const m = MOVES[id];
    copyPose(this.pose, this.from);
    this.blendT = this.move || this.charging || this.out ? 0 : 1;
    this.move = m;
    this.u = 0;
    this.queued = false;
    this.hitSet.clear();
    this.wallHit = false;
    this.slammed = false;
    this.recoil = 0;
    this.hasPrev = false;
    this.trail.clear();
    this.guardT = 0;
    this.sprintLunge = id !== 'draw' && id !== 'sheath' && p.sprinting;
    if (id === 'draw' || id === 'sheath') {
      p.faceYaw = null;
      return;
    }
    if (COMBO.includes(id)) this.combo = (COMBO.indexOf(id) + 1) % COMBO.length;
    // Aim: the nearest thing in front of the camera within reach (a diving drone first), else where the camera looks.
    let yaw = p.yaw;
    const fx = -Math.sin(p.yaw);
    const fz = -Math.cos(p.yaw);
    let best = Infinity;
    p.actionLook = null;
    for (const t of this.host.targets(this.targets)) {
      const cx = (t.a.x + t.b.x) / 2 - p.position.x;
      const cz = (t.a.z + t.b.z) / 2 - p.position.z;
      const d = Math.hypot(cx, cz);
      if (d < 0.05 || d > (t.urgent ? 5.5 : 3.6)) continue;
      const ang = Math.acos(THREE.MathUtils.clamp((cx * fx + cz * fz) / d, -1, 1));
      if (!t.urgent && ang > 1.1) continue;
      const score = d + ang * 1.4 - (t.urgent ? 4 : 0);
      if (score < best) {
        best = score;
        yaw = Math.atan2(-cx, -cz);
        this.look.set((t.a.x + t.b.x) / 2, Math.max(t.a.y, t.b.y) - 0.1, (t.a.z + t.b.z) / 2);
        p.actionLook = this.look;
      }
    }
    if (id === 'spin') yaw = p.facing;
    this.faceStart = yaw;
    p.faceYaw = yaw;
    if (m.hit) {
      const dur = m.dur * (this.spec?.pace ?? 1);
      this.host.swingClip?.(id, dur, ((m.hit[0] + m.hit[1]) / 2) * dur, !!this.spec?.twoHanded);
    }
  }

  /** The next swing: in the air the jump smash, else the combo (from the top after a pause). */
  private pick(): MoveId {
    const p = this.host.player;
    if (!p.grounded) return 'jump';
    if (this.sinceMove > 0.55 && !this.move) this.combo = 0;
    return COMBO[this.combo];
  }

  /** A move's power with this weapon (a sledgehammer floors people with any swing). */
  private power(m: Move): number {
    return Math.min(3, m.power + (this.spec?.bonus ?? 0));
  }

  // ---------------------------------------------------------------- arms (called by the animator)

  private shR = new THREE.Vector3();
  private shL = new THREE.Vector3();
  private tA = new THREE.Vector3();
  private tB = new THREE.Vector3();
  private chQ = new THREE.Quaternion();
  private chP = new THREE.Vector3();

  private handTargets(a: Animator): HandTargets {
    const P = this.pose;
    const k = this.reach / 0.56;
    const h = this.hands;
    a.shoulderPoint(-1, this.shR);
    a.shoulderPoint(1, this.shL);
    // Where the back slot is now (the draw and sheath reach for it next frame).
    a.joint('chest', this.chP);
    a.jointQuat('chest', this.chQ);
    this.tA.copy(SLOT_GRIP).applyQuaternion(this.chQ).add(this.chP);
    this.slotB.copy(SLOT_DIR).applyQuaternion(this.chQ);
    // The wrist sits a hand's length back from the grip, across the blade.
    this.slotW.copy(this.tA).sub(this.shR).multiplyScalar(1 / k);
    this.slotW.y += 0.06;

    // Right hand: wrist at the key's place, thumb along the blade, fingers across it.
    const r = h.right!;
    r.pos.copy(P.w).multiplyScalar(k).add(this.shR);
    r.thumb.copy(P.b);
    this.across(r.dir, this.tA.copy(r.pos).sub(this.shR), P.b);
    // Elbow: down and out when the hand is low, up and out when it is overhead.
    const up = THREE.MathUtils.clamp((P.w.y + 0.05) / 0.35, 0, 1);
    h.rightPole!.set(-0.6 - 0.15 * up, -0.8 + 0.95 * up, -0.3 - 0.2 * up);

    // Left hand: balancing, or on the handle above the right.
    const l = h.left!;
    const free = this.tA.copy(P.l).multiplyScalar(k).add(this.shL);
    let gripPos: THREE.Vector3 | null = null;
    if (P.grip > 0.01) {
      gripPos = this.tB.copy(r.pos).addScaledVector(r.dir, 0.08).addScaledVector(P.b, this.spec?.twoHanded ?? 0.11);
      // The wrist a hand's length back from the handle, from the left shoulder's side.
      this.across(l.dir, this.chP.copy(gripPos).sub(this.shL), P.b);
      gripPos.addScaledVector(l.dir, -0.08);
    }
    if (gripPos) l.pos.lerpVectors(free, gripPos, P.grip);
    else l.pos.copy(free);
    if (P.grip > 0.5) l.thumb.copy(P.b);
    else {
      // Fingers carry on down the arm, thumb forward.
      l.dir.copy(l.pos).sub(this.shL).normalize();
      l.thumb.set(0, 0.25, 1);
      l.thumb.addScaledVector(l.dir, -l.thumb.dot(l.dir)).normalize();
    }
    h.leftPole!.set(0.6 + 0.15 * up * P.grip, -0.8 + 0.95 * up * P.grip, -0.3);
    return h;
  }

  /** Fingers' direction: across the blade, toward `ref` (the forearm), with a fallback when they line up. */
  private across(out: THREE.Vector3, ref: THREE.Vector3, blade: THREE.Vector3): void {
    out.copy(ref).normalize();
    const d = out.dot(blade);
    if (Math.abs(d) > 0.82) out.lerp(_r.set(0, -0.6, 0.8), (Math.abs(d) - 0.82) / 0.18).normalize();
    out.addScaledVector(blade, -out.dot(blade));
    if (out.lengthSq() < 1e-6) out.set(0, -1, 0).addScaledVector(blade, -blade.y);
    out.normalize();
  }

  // ---------------------------------------------------------------- after the pose

  private hp = new THREE.Vector3();
  private hq = new THREE.Quaternion();
  private hs = new THREE.Vector3();
  private bdir = new THREE.Vector3();
  private sa = new THREE.Vector3();
  private sb = new THREE.Vector3();
  private at = new THREE.Vector3();
  private dir = new THREE.Vector3();
  private ray: InstanceType<PhysicsWorld['R']['Ray']> | null = null;

  /** Once a frame after the player is posed: places the T-scale and finds what it hits. */
  afterAnimate(dt: number, now: number): void {
    const p = this.host.player;
    const rig = p.character;
    this.fx.update(dt);
    this.arc.update(dt);
    if (!rig) return;
    this.model.visible = rig.root.visible && !this.hidden;
    // Into the hand, or the back slot (taken from the bones, so it follows every pose and clip).
    const bone = this.inHand ? rig.bones['hand.R'] : rig.bones.chest;
    bone.matrixWorld.decompose(this.hp, this.hq, this.hs);
    if (this.inHand) {
      this.model.position.copy(PALM).applyQuaternion(this.hq).add(this.hp);
      this.model.quaternion.copy(this.hq);
    } else {
      this.model.position.copy(SLOT_GRIP).applyQuaternion(this.hq).add(this.hp);
      this.model.quaternion.copy(this.hq).multiply(SLOT_Q);
    }
    this.model.updateMatrixWorld(true);
    this.bdir.set(0, 0, 1).applyQuaternion(this.model.quaternion);
    this.grip.copy(this.model.position);
    this.head.copy(this.grip).addScaledVector(this.bdir, this.spec?.reach ?? REACH);
    // The charged glow along the acrylic edge.
    this.glowMat.emissiveIntensity = this.charging ? this.charge * 1.6 + (this.charge >= 1 ? Math.sin(now * 18) * 0.5 + 0.5 : 0) : Math.max(0, this.glowMat.emissiveIntensity - dt * 6);

    const m = this.move;
    const live = !!m && !!m.hit && this.inHand && dt > 0;
    if (live && m!.hit && this.u >= m!.hit[0] - 0.05 && this.u <= m!.hit[1] + 0.08) {
      const colour = m!.power > 1 && this.spec === TSCALE_SPEC ? (m!.id === 'spin' ? '#7fe8ff' : '#ffe2a8') : this.spec?.trail ?? '#e8f6ff';
      this.trail.push(this.sa.copy(this.grip).addScaledVector(this.bdir, 0.32), this.sb.copy(this.head).addScaledVector(this.bdir, 0.03), now, colour);
    }
    this.trail.update(now);
    if (live && this.u >= m!.hit![0] && this.u <= m!.hit![1] && this.recoil <= 0) this.strike(m!, p);
    if (live && m!.slamAt !== undefined && !this.slammed && this.u >= m!.slamAt) this.slam(m!);
    this.prevGrip.copy(this.grip);
    this.prevHead.copy(this.head);
    this.hasPrev = live;
  }

  /** The hit window: sweep the blade since last frame against targets, then along itself into the world. */
  private strike(m: Move, p: Player): void {
    const targets = this.host.targets(this.targets);
    const from0 = this.hasPrev ? this.prevGrip : this.grip;
    const from1 = this.hasPrev ? this.prevHead : this.head;
    for (let s = 1; s <= 3; s += 1) {
      const f = s / 3;
      this.sa.lerpVectors(from0, this.grip, f);
      this.sb.lerpVectors(from1, this.head, f);
      for (const t of targets) {
        if (this.hitSet.has(t.key)) continue;
        if (segSeg(this.sa, this.sb, t.a, t.b, this.at) < t.r + 0.05) {
          this.hitSet.add(t.key);
          this.dir.set((t.a.x + t.b.x) / 2 - p.position.x, 0, (t.a.z + t.b.z) / 2 - p.position.z);
          if (this.dir.lengthSq() < 1e-6) this.dir.set(-Math.sin(p.facing), 0, -Math.cos(p.facing));
          this.dir.normalize();
          this.fx.star(this.at, this.power(m) > 1 ? 1.5 : 1.1, t.kind === 'drone' ? '#bfefff' : '#fff2d6');
          this.host.hit(t, this.at.clone(), this.dir.clone(), this.power(m));
          const w = this.spec?.mass ?? 1;
          this.host.impact((t.kind === 'drone' ? 0.075 : this.power(m) > 1 ? 0.06 : 0.045) * Math.sqrt(w), Math.min(1, (t.kind === 'drone' ? 0.55 : this.power(m) > 1 ? 0.4 : 0.22) * w));
        }
      }
    }
    // The world: a ray down the blade, and one along the head's path. (Not the spin's: it carries on round.)
    if (this.wallHit) return;
    const physics = this.host.physics;
    const R = physics.R;
    this.ray ??= new R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
    const ray = this.ray;
    const filter = groups(PROBE, GROUP.STATIC | GROUP.VEHICLE);
    const cast = (o: THREE.Vector3, d: THREE.Vector3, len: number) => {
      ray.origin = { x: o.x, y: o.y, z: o.z };
      ray.dir = { x: d.x, y: d.y, z: d.z };
      return physics.world.castRayAndGetNormal(ray, len, true, undefined, filter);
    };
    let hit = cast(this.grip, this.bdir, (this.spec?.reach ?? REACH) + 0.02);
    let o = this.grip;
    let dvec = this.bdir;
    if ((!hit || hit.timeOfImpact < 0.08) && this.hasPrev) {
      this.dir.subVectors(this.head, this.prevHead);
      const len = this.dir.length();
      if (len > 1e-3) {
        this.dir.multiplyScalar(1 / len);
        hit = cast(this.prevHead, this.dir, len);
        o = this.prevHead;
        dvec = this.dir;
      }
    }
    if (!hit || hit.timeOfImpact < 0.08) return;
    const c = hit.collider;
    const n = new THREE.Vector3(hit.normal.x, hit.normal.y, hit.normal.z);
    const at = o.clone().addScaledVector(dvec, hit.timeOfImpact);
    // The ground (or a floor): only the smashes go that low, and they have their own thud.
    if (c === physics.terrainCollider || n.y > 0.6) return;
    this.wallHit = true;
    const body = c.parent();
    let material: 'metal' | 'stone' | 'wood' = 'stone';
    if (body && body.isDynamic()) {
      // Kalki: shove it.
      material = 'metal';
      const push = body.mass() * (0.5 + 0.4 * this.power(m));
      body.applyImpulseAtPoint({ x: -n.x * push, y: 0.15 * push, z: -n.z * push }, { x: at.x, y: at.y, z: at.z }, true);
    } else {
      const tag = physics.surfaces.get(c.handle);
      if (tag === 'metal') material = 'metal';
      else if (tag === 'wood') material = 'wood';
    }
    this.fx.star(at, 0.9, material === 'metal' ? '#ffd9a0' : '#f4efe6');
    this.host.wall(material, at, n, this.power(m));
    this.host.impact(0.05, 0.3);
    // A slash bounces off; the spin and the smashes carry through.
    if (!m.spin && m.slamAt === undefined) {
      this.recoil = 1;
      this.u = Math.max(this.u, m.hit![1]);
    }
  }

  /** The smash's head meets the ground: a thud, a ring of dust, and a shove for anyone right there. */
  private slam(m: Move): void {
    this.slammed = true;
    const p = this.host.player;
    const gy = this.host.physics.groundHeight(this.head.x, this.head.z, this.head.y + 1) ?? p.position.y;
    if (this.head.y - gy > 0.45) return;
    const at = new THREE.Vector3(this.head.x, gy + 0.03, this.head.z);
    this.fx.ring(at, 2.2);
    this.fx.star(this.at.copy(at).setY(gy + 0.15), 1.4, '#ffe8c0');
    this.host.ground(at, this.power(m));
    this.host.impact(0.07, 0.65);
    // The shockwave: anything low enough within two metres is caught too.
    for (const t of this.host.targets(this.targets)) {
      if (this.hitSet.has(t.key)) continue;
      const cx = (t.a.x + t.b.x) / 2;
      const cz = (t.a.z + t.b.z) / 2;
      const d = Math.hypot(cx - at.x, cz - at.z);
      if (d > 2.2 || Math.min(t.a.y, t.b.y) - gy > 2.4) continue;
      this.hitSet.add(t.key);
      this.dir.set(cx - at.x, 0, cz - at.z);
      if (this.dir.lengthSq() < 1e-6) this.dir.set(-Math.sin(p.facing), 0, -Math.cos(p.facing));
      this.dir.normalize();
      this.host.hit(t, new THREE.Vector3(cx, (t.a.y + t.b.y) / 2, cz), this.dir.clone(), 1);
    }
  }
}
