// Story props for V2 cutscenes: the fest banner on the main gate, the tarp over Kalki, and the
// drones whose red eyes open over the RIC. Each is built once and reused; their per-frame
// updates only set numbers on existing objects.

import * as THREE from 'three';
import { Drone } from './actors.ts';
import type { Humanoid, Outfit } from '../character/humanoid.ts';
import { createCharacter } from '../character/playerModel.ts';
import { Animator, type HandTargets } from '../character/animator.ts';
import { bikeModel } from './bikeModel.ts';

/**
 * Props worn over an outfit, hung on the skeleton so they move with the body:
 *   lanyard  a yellow visitor's lanyard with a small red pen drive (Sumit; clue c1)
 *   hood     the hood of a grey fest hoodie, down on the shoulders (Jay)
 */
export function dressExtras(rig: Humanoid, extras: ('lanyard' | 'hood')[]): void {
  const neck = rig.bones.neck;
  const chest = rig.bones.chest;
  // Bone-local offsets from the bind-pose joints (character space: +z is forward).
  const nj = rig.joints.neck;
  const cj = rig.joints.chest;
  const toChest = (x: number, y: number, z: number) => new THREE.Vector3(x - cj[0], y - cj[1], z - cj[2]);
  if (extras.includes('lanyard')) {
    const yellow = new THREE.MeshStandardMaterial({ color: '#f2c21b', roughness: 0.7 });
    const red = new THREE.MeshStandardMaterial({ color: '#d4141e', roughness: 0.35, metalness: 0.2 });
    // Two straps from the sides of the neck down to a point on the chest, each through a point halfway down. On a
    // loaded model they lie just over whatever it wears there (Sumit's hoodie stands well proud of the old suit).
    const top = nj[1] - 0.02;
    const over = (x: number, y: number, z: number) => {
      const f = rig.front?.(x, y);
      return new THREE.Vector3(x, y, f === null || f === undefined ? z : Math.max(z, f + 0.012));
    };
    const tip = over(0, top - 0.3, 0.14);
    for (const s of [-1, 1]) {
      const path = [over(0.07 * s, top, 0.07), over(0.035 * s, top - 0.15, 0.105), tip];
      for (let i = 0; i + 1 < path.length; i += 1) {
        const [from, to] = [path[i], path[i + 1]];
        const strap = new THREE.Mesh(new THREE.BoxGeometry(0.018, from.distanceTo(to), 0.004), yellow);
        strap.position.copy(from).lerp(to, 0.5).sub(new THREE.Vector3(cj[0], cj[1], cj[2]));
        strap.lookAt(strap.position.clone().add(to.clone().sub(from)));
        strap.rotateX(Math.PI / 2);
        chest.add(strap);
      }
    }
    const drive = new THREE.Mesh(new THREE.BoxGeometry(0.026, 0.06, 0.012), red);
    drive.position.copy(toChest(0, tip.y - 0.035, tip.z + 0.004));
    drive.name = 'pen-drive';
    chest.add(drive);
  }
  if (extras.includes('hood')) {
    const grey = new THREE.MeshStandardMaterial({ color: '#8d9299', roughness: 0.95 });
    const hood = new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(1.05, 0.7, 1), grey);
    hood.rotation.x = Math.PI * 0.62;
    hood.position.set(0, 0.0, -0.08);
    neck.add(hood);
  }
}

/** The main gate's position; `heading` points along the road into campus (forward is (sin, cos)). */
export interface GateSpot {
  x: number;
  y: number;
  z: number;
  heading: number;
  /** Half the distance between the pillars. */
  span: number;
  /** Swings the gate's leaves (the foot gate's with the two main ones): 1 wide open (into campus), 0 shut. Each is solid as it stands. */
  setOpen(open: number): void;
}

/** A cloth banner strung between the gate pillars, readable from both sides. */
export function festBanner(gate: GateSpot, title: string, sub: string): THREE.Group {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 160;
  const g = c.getContext('2d')!;
  const grad = g.createLinearGradient(0, 0, 1024, 0);
  grad.addColorStop(0, '#c8202e');
  grad.addColorStop(0.5, '#e25a1c');
  grad.addColorStop(1, '#c8202e');
  g.fillStyle = grad;
  g.fillRect(0, 0, 1024, 160);
  g.fillStyle = '#f2d27a';
  g.fillRect(0, 0, 1024, 8);
  g.fillRect(0, 152, 1024, 8);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#fff';
  g.font = '800 74px "Segoe UI", "Bahnschrift", sans-serif';
  g.fillText(title, 512, 66, 940);
  g.fillStyle = '#ffe9a8';
  g.font = '700 30px "Segoe UI", sans-serif';
  g.fillText(sub, 512, 124, 940);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.12 });
  const w = gate.span * 2 - 1.6;
  const geo = new THREE.PlaneGeometry(w, w * (160 / 1024));
  const group = new THREE.Group();
  for (const side of [1, -1]) {
    const m = new THREE.Mesh(geo, mat);
    m.position.z = 0.03 * side;
    if (side < 0) m.rotation.y = Math.PI;
    group.add(m);
  }
  // Hung just under the lintel (4 m up), clear of Kalki and people.
  group.position.set(gate.x, gate.y + 3.25, gate.z);
  group.rotation.y = gate.heading;
  group.name = 'fest-banner';
  return group;
}

/** The tarp over Kalki: sits on the kart until pulled, then slides off sideways and fades. */
export class Tarp {
  readonly obj: THREE.Mesh;
  private mat: THREE.MeshStandardMaterial;
  /** Seconds since the pull started (-1: not pulled). */
  private t = -1;
  private bx = 0;
  private by = 0;
  private bz = 0;
  private rx = 0;
  private rz = 0;

  constructor() {
    // Sized for Kalki the dune buggy (2.1 m wide, 2.9 m long, roll cage 1.5 m up).
    const geo = new THREE.BoxGeometry(2.3, 1.6, 3.2, 8, 4, 10);
    // Lumps and sag, so it reads as cloth over a machine and not a crate.
    const pos = geo.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i += 1) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const top = Math.max(0, y) / 0.8;
      const bump = Math.sin(x * 4.1 + z * 2.3) * 0.05 + Math.sin(z * 5.2 - x * 1.7) * 0.04;
      // Lower in front of the roll cage, pinched in a little toward the ground.
      const sag = top * (0.2 * Math.cos(z * 1.2) - 0.18);
      const flare = 1 + (1 - (y + 0.8) / 1.6) * 0.08;
      pos.setXYZ(i, x * flare + bump * 0.5, y + sag + bump * top, z * flare);
    }
    geo.computeVertexNormals();
    this.mat = new THREE.MeshStandardMaterial({ color: '#8a8f6c', roughness: 1, transparent: true, opacity: 1 });
    this.obj = new THREE.Mesh(geo, this.mat);
    this.obj.castShadow = true;
    this.obj.visible = false;
    this.obj.name = 'kalki-tarp';
  }

  get on(): boolean {
    return this.obj.visible && this.t < 0;
  }

  /** Covers a kart standing at `p`, facing `heading`. */
  cover(p: THREE.Vector3, heading: number): void {
    this.t = -1;
    this.bx = p.x;
    // The box is 1.6 m tall; its bottom edge sits at the ground (Kalki's origin rides 0.34 m up).
    this.by = p.y + 0.42;
    this.bz = p.z;
    // The kart's right, for the slide.
    this.rx = -Math.cos(heading);
    this.rz = Math.sin(heading);
    this.obj.position.set(this.bx, this.by, this.bz);
    this.obj.rotation.set(0, heading, 0);
    this.obj.scale.set(1, 1, 1);
    this.mat.opacity = 1;
    this.obj.visible = true;
  }

  pull(): void {
    if (this.obj.visible && this.t < 0) this.t = 0;
  }

  /** Removes it at once (no animation). */
  clear(): void {
    this.t = -1;
    this.obj.visible = false;
  }

  update(dt: number): void {
    if (this.t < 0) return;
    this.t += dt;
    const f = Math.min(1, this.t / 1.1);
    const e = 1 - (1 - f) ** 3;
    this.obj.position.set(this.bx + this.rx * e * 2.8, this.by + Math.sin(f * Math.PI) * 0.35 - e * 0.35, this.bz + this.rz * e * 2.8);
    this.obj.rotation.z = -e * 0.9;
    this.obj.scale.set(1 - e * 0.25, 1 - e * 0.55, 1);
    this.mat.opacity = 1 - Math.max(0, f - 0.55) / 0.45;
    if (f >= 1) this.clear();
  }
}

/** MITRA drones for a cutscene: they hang in the dark, then their red eyes open one after another. */
export class DroneEyes {
  readonly group = new THREE.Group();
  private drones: Drone[] = [];
  private glows: THREE.Sprite[] = [];
  private x = 0;
  private y = 0;
  private z = 0;
  /** Seconds since they appeared (-1: hidden). */
  private t = -1;
  private count = 0;
  /** Seconds since they were told to turn (-1: still MITRA's red). */
  private blueT = -1;
  private glowMat: THREE.SpriteMaterial | null = null;

  constructor() {
    this.group.visible = false;
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.25, 'rgba(255,60,70,0.9)');
    grad.addColorStop(1, 'rgba(255,30,40,0)');
    g.fillStyle = grad;
    g.fillRect(0, 0, 64, 64);
    const mat = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, fog: false });
    this.glowMat = mat;
    for (let i = 0; i < 4; i += 1) {
      // MITRA's own drones (the white patrol look), without a searchlight.
      const d = new Drone(3, false, 'patrol');
      d.eyeScale = 0;
      const glow = new THREE.Sprite(mat);
      glow.position.copy(d.eyeAt);
      glow.scale.setScalar(0.001);
      d.obj.add(glow);
      this.group.add(d.obj);
      this.drones.push(d);
      this.glows.push(glow);
    }
  }

  /** Shows `n` drones around a point (0 hides them). */
  show(n: number, at: THREE.Vector3 | null): void {
    this.count = Math.min(this.drones.length, Math.max(0, n));
    if (!this.count || !at) {
      this.group.visible = false;
      this.t = -1;
      return;
    }
    this.x = at.x;
    this.y = at.y;
    this.z = at.z;
    this.t = 0;
    this.blueT = -1;
    this.glowMat!.color.set('#ffffff');
    for (const d of this.drones) d.setEyeColor('#ff2a3a');
    this.group.visible = true;
    this.drones.forEach((d, i) => (d.obj.visible = i < this.count));
  }

  /** C6: every drone drops a metre, hangs there a moment, then lights up blue. */
  turnBlue(): void {
    if (this.t >= 0) this.blueT = 0;
  }

  update(dt: number, time: number): void {
    if (this.t < 0) return;
    this.t += dt;
    for (let i = 0; i < this.count; i += 1) {
      const d = this.drones[i];
      const a = (i / this.count) * Math.PI * 2 + 0.9;
      const r = 7 + i * 2.5;
      // Each eye opens 0.45 s after the one before.
      const open = Math.min(1, Math.max(0, (this.t - i * 0.45) / 0.5));
      d.eyeScale = open;
      d.height = 7 + i * 1.3;
      if (this.blueT >= 0) {
        // Drop 1 m in a quarter second, hang, then the new colour.
        d.height -= Math.min(1, this.blueT / 0.25);
        if (this.blueT > 1.3 && i === 0) {
          this.glowMat!.color.set('#58b8ff');
          for (const dd of this.drones) dd.setEyeColor('#3aa0ff');
        }
      }
      d.place(this.x + Math.cos(a) * r, this.z + Math.sin(a) * r, this.y, a + Math.PI * 0.5, time);
      this.glows[i].scale.setScalar(0.001 + open * (1.5 + Math.sin(time * 5 + i) * 0.15));
    }
    if (this.blueT >= 0) this.blueT += dt;
  }
}

/**
 * The campus screens (story 2): glowing panels by the RIC, the Administration Block, the
 * Cafeteria and the Power House. One canvas texture shared by all of them, redrawn only when
 * what they show changes.
 */
export class CampusScreens {
  readonly group = new THREE.Group();
  private canvas = document.createElement('canvas');
  private tex: THREE.CanvasTexture;
  private mat: THREE.MeshStandardMaterial;
  private shown = '';

  constructor(spots: { x: number; y: number; z: number; facing: number }[]) {
    this.canvas.width = 512;
    this.canvas.height = 288;
    this.tex = new THREE.CanvasTexture(this.canvas);
    this.tex.colorSpace = THREE.SRGBColorSpace;
    this.mat = new THREE.MeshStandardMaterial({ color: '#000000', emissive: '#ffffff', emissiveMap: this.tex, emissiveIntensity: 1.1, roughness: 0.4 });
    const frame = new THREE.MeshStandardMaterial({ color: '#1b1d22', roughness: 0.6, metalness: 0.5 });
    const panel = new THREE.PlaneGeometry(2.4, 1.35);
    const back = new THREE.BoxGeometry(2.56, 1.5, 0.1);
    const post = new THREE.BoxGeometry(0.12, 2.0, 0.12);
    for (const s of spots) {
      const g = new THREE.Group();
      g.position.set(s.x, s.y, s.z);
      g.rotation.y = s.facing;
      const b = new THREE.Mesh(back, frame);
      b.position.y = 2.6;
      const p = new THREE.Mesh(panel, this.mat);
      p.position.set(0, 2.6, 0.056);
      for (const x of [-0.9, 0.9]) {
        const pp = new THREE.Mesh(post, frame);
        pp.position.set(x, 1.0, 0);
        g.add(pp);
      }
      g.add(b, p);
      this.group.add(g);
    }
    this.show('off', null, '', '', '');
  }

  /** What every screen shows. Redraws once per change. */
  show(mode: 'off' | 'intruder' | 'reopened' | 'hero', face: HTMLCanvasElement | null, name: string, roll: string, label: string): void {
    const key = `${mode}|${name}|${roll}|${label}|${face ? 1 : 0}`;
    if (key === this.shown) return;
    this.shown = key;
    const g = this.canvas.getContext('2d')!;
    const W = this.canvas.width;
    const H = this.canvas.height;
    if (mode === 'off') {
      g.fillStyle = '#020305';
      g.fillRect(0, 0, W, H);
      this.mat.emissiveIntensity = 0.05;
      this.tex.needsUpdate = true;
      return;
    }
    const accent = mode === 'intruder' ? '#ff2a3a' : mode === 'reopened' ? '#f2c84b' : '#6ef09a';
    g.fillStyle = mode === 'intruder' ? '#1a0306' : '#071420';
    g.fillRect(0, 0, W, H);
    // Scan lines.
    g.fillStyle = 'rgba(255,255,255,0.04)';
    for (let y = 0; y < H; y += 4) g.fillRect(0, y, W, 1);
    if (face) {
      g.fillStyle = accent;
      g.fillRect(22, 22, 244, 244);
      g.drawImage(face, 28, 28, 232, 232);
    }
    g.fillStyle = accent;
    g.font = '900 40px "Segoe UI", sans-serif';
    g.fillText(label, 284, 78, W - 300);
    g.fillStyle = '#ffffff';
    g.font = '700 30px "Segoe UI", sans-serif';
    g.fillText(name, 284, 150, W - 300);
    g.font = '600 24px Consolas, monospace';
    g.fillStyle = 'rgba(255,255,255,0.75)';
    g.fillText(roll, 284, 192, W - 300);
    g.font = '600 18px Consolas, monospace';
    g.fillStyle = accent;
    g.fillText('MITRA · CAMPUS AI', 284, 250, W - 300);
    this.mat.emissiveIntensity = 1.1;
    this.tex.needsUpdate = true;
  }
}

/** C4: a tongue of mud sliding off the bank above the WRC Parapet. */
export class MudSlide {
  readonly obj: THREE.Mesh;
  private t = -1;
  private from = new THREE.Vector3();
  private dx = 0;
  private dz = 0;

  constructor() {
    const geo = new THREE.SphereGeometry(1, 14, 8).scale(3.4, 0.7, 2.2);
    this.obj = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: '#4a3524', roughness: 0.55, metalness: 0.05 }));
    this.obj.visible = false;
    this.obj.castShadow = true;
  }

  /** Starts at `at`, sliding along (dx, dz) and down. */
  start(at: THREE.Vector3, dx: number, dz: number): void {
    this.from.copy(at);
    this.dx = dx;
    this.dz = dz;
    this.t = 0;
    this.obj.visible = true;
  }

  update(dt: number): void {
    if (this.t < 0) return;
    this.t += dt;
    const f = Math.min(1, this.t / 2.6);
    const e = 1 - (1 - f) * (1 - f);
    this.obj.position.set(this.from.x + this.dx * 7 * e, this.from.y - 2.6 * e, this.from.z + this.dz * 7 * e);
    this.obj.scale.set(1 + e * 0.5, 1 - e * 0.35, 1 + e * 0.3);
    if (this.t > 9) {
      this.t = -1;
      this.obj.visible = false;
    }
  }
}

/**
 * A drone cutting through a door (mission 3): a glowing line that grows up the door as the
 * countdown runs, with sparks from the tip (main emits them from `tip`).
 */
export class DoorCut {
  readonly obj: THREE.Mesh;
  readonly tip = new THREE.Vector3();
  constructor() {
    this.obj = new THREE.Mesh(new THREE.BoxGeometry(0.05, 1, 0.05).translate(0, 0.5, 0), new THREE.MeshBasicMaterial({ color: '#ffb44a', fog: false }));
    this.obj.visible = false;
  }

  /** Places the cut on the door at (x, y, z) facing `facing`, `p` of the way up (null hides it). */
  set(x: number, y: number, z: number, facing: number, p: number | null): void {
    if (p === null) {
      this.obj.visible = false;
      return;
    }
    const h = 0.1 + p * 2.1;
    this.obj.visible = true;
    // On the door's face, just right of centre.
    const fx = Math.sin(facing);
    const fz = Math.cos(facing);
    this.obj.position.set(x + fx * 0.08 + fz * 0.35, y, z + fz * 0.08 - fx * 0.35);
    this.obj.rotation.y = facing;
    this.obj.scale.y = h;
    this.tip.set(this.obj.position.x, y + h, this.obj.position.z);
  }
}

// ==================================================================== Sumit's motorbike

/**
 * Sumit's motorbike (mission 10): the RSG scrambler (bikeModel.ts) with Sumit himself on it (his own
 * character, seated, hands on the grips, feet on the pegs, leaning into the bars). Without the
 * model, the low-poly bike with a helmeted rider in Sumit's colours (decision 20). The chase moves
 * it with `place`; C9 calls `skid`, and `update` plays the slide and the fall (and poses the rider).
 */
export class Motorbike {
  readonly obj = new THREE.Group();
  private body = new THREE.Group();
  /** The wheels (shots at them: guns.ts targets). */
  readonly wheels: THREE.Object3D[] = [];
  private wheelR = 0.39;
  private lastHeading = 0;
  private lean = 0;
  /** Skid: seconds in (-1: none), speed, spin direction. */
  private skidT = -1;
  private skidV = 0;
  private skidDir = 1;
  private heading = 0;
  /** Sumit on the seat: his character, its animator and the character origin in bike space. */
  private rider: { rig: Humanoid; anim: Animator; at: THREE.Vector3 } | null = null;
  private hands: HandTargets | null = null;
  private feet = { y: 0, z: 0.1 };
  private riderPos = new THREE.Vector3();
  private riderVel = new THREE.Vector3();
  private torso = { yaw: 0, pitch: 0.3, roll: 0 };

  constructor(riderOutfit?: Outfit, extras: ('lanyard' | 'hood')[] = []) {
    const model = bikeModel();
    if (model) this.buildModel(model, riderOutfit, extras);
    else this.buildDrawn();
    this.obj.add(this.body);
    this.obj.visible = false;
  }

  private buildModel(m: THREE.Group, riderOutfit: Outfit | undefined, extras: ('lanyard' | 'hood')[]): void {
    this.body.add(m);
    const at = (name: string, fallback: [number, number, number]) => m.getObjectByName(name)?.position.clone() ?? new THREE.Vector3(...fallback);
    for (const n of ['wheel_back', 'wheel_front']) {
      const w = m.getObjectByName(n);
      if (w) this.wheels.push(w);
    }
    this.wheelR = 0.35;
    // Lamp glass: lit discs on the headlight and the tail.
    const lamp = (p: THREE.Vector3, r: number, color: string, glow: string, back: boolean) => {
      const disc = new THREE.Mesh(new THREE.CircleGeometry(r, 18), new THREE.MeshStandardMaterial({ color, roughness: 0.2, emissive: glow, emissiveIntensity: 1.6 }));
      disc.position.copy(p).add(new THREE.Vector3(0, 0, back ? -0.004 : 0.004));
      if (back) disc.rotation.y = Math.PI;
      this.body.add(disc);
    };
    lamp(at('headlight', [0, 1.06, 0.64]), 0.075, '#fff6d8', '#fff1c0', false);
    lamp(at('taillight', [0, 0.98, -0.43]), 0.03, '#ff2a2a', '#ff2020', true);
    if (!riderOutfit) return;
    // Sumit: pelvis just above the seat; the sit pose puts it 0.53 m above the character origin.
    const seat = at('seat', [0, 0.965, -0.16]);
    const origin = seat.clone().add(new THREE.Vector3(0, 0.1 - 0.53, 0.04));
    // Its shadow comes from the character's own shadow caster (character/playerModel.ts).
    const rig = createCharacter(riderOutfit);
    rig.mesh.frustumCulled = false;
    if (extras.length) dressExtras(rig, extras);
    rig.root.position.copy(origin);
    this.body.add(rig.root);
    // Flat ground under the character origin (only the feet's resting height reads it).
    const anim = new Animator(rig, (_x, _z, fromY) => fromY - 0.9);
    this.rider = { rig, anim, at: origin };
    // Wrists just behind and inboard of the grips (character space: +X left, +Z forward).
    const wrist = (g: THREE.Vector3, s: 1 | -1) => g.clone().sub(origin).add(new THREE.Vector3(-0.02 * s, 0.03, -0.07));
    const gl = at('grip_l', [0.3, 1.33, 0.4]);
    const gr = at('grip_r', [-0.3, 1.33, 0.4]);
    this.hands = {
      left: { pos: wrist(gl, 1), dir: new THREE.Vector3(0.25, -0.25, 0.93).normalize(), thumb: new THREE.Vector3(-0.75, -0.1, 0.65).normalize() },
      right: { pos: wrist(gr, -1), dir: new THREE.Vector3(-0.25, -0.25, 0.93).normalize(), thumb: new THREE.Vector3(0.75, -0.1, 0.65).normalize() },
      leftPole: new THREE.Vector3(1, -0.2, -0.6),
      rightPole: new THREE.Vector3(-1, -0.2, -0.6),
    };
    // Ankles on the pegs.
    const peg = at('peg_l', [0.15, 0.41, -0.06]);
    this.feet = { y: peg.y - origin.y + 0.07, z: peg.z - origin.z - 0.02 };
  }

  /** The low-poly stand-in: frame, tank, seat, forks and lamps, with a helmeted rider. */
  private buildDrawn(): void {
    const m = (color: string, rough = 0.6, metal = 0.1, emissive?: string) =>
      new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...(emissive ? { emissive, emissiveIntensity: 1.6 } : {}) });
    const tyre = m('#141414', 0.9);
    const chrome = m('#b9bec4', 0.3, 0.8);
    const paint = m('#9e1b22', 0.35, 0.3);
    // Sumit's navy hoodie and blue jeans.
    const jacket = m('#1c2236', 0.85);
    const trousers = m('#5b7aa3', 0.85);
    const helmet = m('#161a20', 0.25, 0.2);
    const add = (g: THREE.BufferGeometry, mat: THREE.Material, x: number, y: number, z: number, parent: THREE.Object3D = this.body) => {
      const mesh = new THREE.Mesh(g, mat);
      mesh.position.set(x, y, z);
      mesh.castShadow = true;
      parent.add(mesh);
      return mesh;
    };
    const wheelGeo = new THREE.TorusGeometry(0.3, 0.09, 8, 18).rotateY(Math.PI / 2);
    const hubGeo = new THREE.CylinderGeometry(0.12, 0.12, 0.1, 10).rotateZ(Math.PI / 2);
    for (const z of [0.68, -0.62]) {
      const w = add(wheelGeo, tyre, 0, 0.39, z);
      add(hubGeo, chrome, 0, 0, 0, w);
      this.wheels.push(w);
    }
    add(new THREE.BoxGeometry(0.22, 0.26, 0.9), paint, 0, 0.72, 0.05); // frame and engine block
    add(new THREE.BoxGeometry(0.34, 0.24, 0.42), paint, 0, 0.95, 0.28); // tank
    add(new THREE.BoxGeometry(0.3, 0.1, 0.55), m('#1b1b1b', 0.9), 0, 0.98, -0.2); // seat
    add(new THREE.CylinderGeometry(0.035, 0.035, 0.6, 6).rotateX(-0.45), chrome, 0, 0.72, 0.6); // forks
    add(new THREE.CylinderGeometry(0.025, 0.025, 0.7, 6).rotateZ(Math.PI / 2), chrome, 0, 1.12, 0.5); // handlebar
    add(new THREE.CylinderGeometry(0.09, 0.07, 0.08, 10).rotateX(Math.PI / 2), m('#fff6d8', 0.2, 0, '#fff1c0'), 0, 0.98, 0.66); // headlight
    add(new THREE.BoxGeometry(0.16, 0.06, 0.04), m('#ff2a2a', 0.4, 0, '#ff2020'), 0, 0.9, -0.5); // tail light
    add(new THREE.CylinderGeometry(0.05, 0.05, 0.6, 6).rotateX(Math.PI / 2), chrome, 0.16, 0.5, -0.3); // exhaust
    // The rider, leaning into the bars.
    const rider = new THREE.Group();
    rider.position.set(0, 1.0, -0.12);
    this.body.add(rider);
    add(new THREE.BoxGeometry(0.4, 0.55, 0.26).translate(0, 0.27, 0), jacket, 0, 0.05, 0.08, rider).rotation.x = 0.55;
    add(new THREE.SphereGeometry(0.17, 12, 10), helmet, 0, 0.62, 0.36, rider);
    add(new THREE.BoxGeometry(0.22, 0.08, 0.06), m('#3fb4ff', 0.1, 0.5), 0, 0.62, 0.52, rider); // visor
    for (const s of [-1, 1]) {
      add(new THREE.BoxGeometry(0.09, 0.09, 0.5), jacket, s * 0.21, 0.36, 0.4, rider).rotation.x = 0.35; // arms
      add(new THREE.BoxGeometry(0.13, 0.13, 0.5), trousers, s * 0.15, -0.02, 0.12, rider).rotation.x = -0.25; // thighs
      add(new THREE.BoxGeometry(0.11, 0.42, 0.12), trousers, s * 0.17, -0.25, 0.36, rider); // shins
    }
  }

  /** Riding: at (x, y, z) heading `heading` (forward is +z), at `speed` m/s. */
  place(x: number, y: number, z: number, heading: number, speed: number, dt: number): void {
    this.off = null;
    this.pose(x, y, z, heading, speed, dt);
  }

  /**
   * Rammed (by Kalki from (fromX, fromZ), closing at `strength` m/s): shoved sideways away from the blow, a
   * wobble the rider rides out and a flinch; then on he goes, steady again within a second or two.
   */
  hit(fromX: number, fromZ: number, strength: number): void {
    if (!this.obj.visible) return;
    const p = this.obj.position;
    // The bike's right is (cos h, -sin h): pushed to whichever side is away from the blow.
    const right = (p.x - fromX) * Math.cos(this.heading) - (p.z - fromZ) * Math.sin(this.heading);
    this.hitSide = right >= 0 ? 1 : -1;
    this.hitAmp = Math.min(1, Math.max(0.4, strength / 12));
    this.hitT = 0;
  }

  /**
   * Got away: on along `path` (the road beyond where the chase ended) at `speed`, and gone only once out of
   * the camera's view (or far off), never in front of the player. If the road runs out first, it waits there.
   */
  rideOff(path: [number, number][], speed: number, heightAt: (x: number, z: number) => number): void {
    if (!this.obj.visible || path.length < 1) return;
    const lens = [0];
    for (let i = 1; i < path.length; i += 1) lens.push(lens[i - 1] + Math.hypot(path[i][0] - path[i - 1][0], path[i][1] - path[i - 1][1]));
    this.off = { path, lens, s: 0, speed, t: 0, heightAt };
  }

  private off: { path: [number, number][]; lens: number[]; s: number; speed: number; t: number; heightAt: (x: number, z: number) => number } | null = null;
  private hitT = -1;
  private hitAmp = 0;
  private hitSide = 1;
  private readonly frustum = new THREE.Frustum();
  private readonly viewProj = new THREE.Matrix4();
  private readonly sphere = new THREE.Sphere(new THREE.Vector3(), 1.6);

  private pose(x: number, y: number, z: number, heading: number, speed: number, dt: number): void {
    this.obj.visible = true;
    this.skidT = -1;
    let turn = heading - this.lastHeading;
    if (turn > Math.PI) turn -= Math.PI * 2;
    if (turn < -Math.PI) turn += Math.PI * 2;
    this.lastHeading = heading;
    this.heading = heading;
    const target = dt > 0 ? Math.max(-0.5, Math.min(0.5, (-turn / dt) * 0.35)) : 0;
    this.lean += (target - this.lean) * Math.min(1, dt * 6);
    // A hit: a shove sideways that eases back onto the line, and a wobble that dies away.
    let roll = 0;
    let yaw = 0;
    if (this.hitT >= 0) {
      const t = this.hitT;
      const settle = Math.exp(-t * 2.4);
      const shove = this.hitSide * this.hitAmp * 0.8 * Math.sin(Math.min(1, t * 5) * (Math.PI / 2)) * Math.exp(-t * 1.5);
      x += Math.cos(heading) * shove;
      z -= Math.sin(heading) * shove;
      roll = -this.hitSide * this.hitAmp * 0.4 * Math.sin(t * 13) * settle;
      yaw = this.hitSide * this.hitAmp * 0.12 * Math.sin(t * 9) * settle;
    }
    this.obj.position.set(x, y, z);
    this.obj.rotation.set(0, heading + yaw, 0);
    this.body.rotation.set(0, 0, this.lean + roll);
    this.body.position.y = 0;
    for (let i = 0; i < this.wheels.length; i += 1) this.wheels[i].rotation.x += (speed * dt) / this.wheelR;
    this.skidV = speed;
  }

  /** C9: the back wheel steps out, the bike slides and goes down on its side. */
  skid(dir = 1): void {
    if (!this.obj.visible) return;
    this.skidT = 0;
    this.skidV = Math.max(this.skidV, 9);
    this.skidDir = dir;
  }

  hide(): void {
    this.obj.visible = false;
    this.skidT = -1;
    this.off = null;
    this.hitT = -1;
  }

  /** `view`: the camera, so a bike riding off is only taken away once it is out of sight. */
  update(dt: number, view?: THREE.Camera): void {
    if (!this.obj.visible) return;
    if (this.hitT >= 0) {
      this.hitT += dt;
      if (this.hitT > 2.5) this.hitT = -1;
    }
    const o = this.off;
    if (o) {
      o.t += dt;
      const total = o.lens[o.lens.length - 1];
      // A little quicker as he gets clear.
      const v = o.s < total ? o.speed * Math.min(1.25, 1 + o.t * 0.08) : 0;
      o.s = Math.min(total, o.s + v * dt);
      let i = 1;
      while (i < o.lens.length - 1 && o.lens[i] < o.s) i += 1;
      const a = o.path[Math.max(0, i - 1)];
      const b = o.path[Math.min(o.path.length - 1, i)];
      const seg = Math.max(1e-6, (o.lens[i] ?? 0) - (o.lens[i - 1] ?? 0));
      const f = o.path.length > 1 ? Math.min(1, Math.max(0, (o.s - o.lens[i - 1]) / seg)) : 0;
      const x = a[0] + (b[0] - a[0]) * f;
      const z = a[1] + (b[1] - a[1]) * f;
      const heading = o.path.length > 1 && (b[0] !== a[0] || b[1] !== a[1]) ? Math.atan2(b[0] - a[0], b[1] - a[1]) : this.heading;
      this.pose(x, o.heightAt(x, z), z, heading, v, dt);
      this.off = o;
      let seen = true;
      let far = false;
      if (view) {
        this.viewProj.multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse);
        this.frustum.setFromProjectionMatrix(this.viewProj);
        this.sphere.center.set(x, o.heightAt(x, z) + 0.9, z);
        seen = this.frustum.intersectsSphere(this.sphere);
        far = view.position.distanceTo(this.sphere.center) > 110;
      }
      if ((!seen && o.t > 0.4) || far || o.t > 40) {
        this.hide();
        return;
      }
    }
    if (this.skidT >= 0 && this.skidT <= 3) {
      this.skidT += dt;
      const f = Math.min(1, this.skidT / 1.3);
      this.skidV = Math.max(0, this.skidV - 8 * dt);
      this.obj.position.x += Math.sin(this.heading) * this.skidV * dt;
      this.obj.position.z += Math.cos(this.heading) * this.skidV * dt;
      this.obj.rotation.y = this.heading + this.skidDir * 1.25 * (1 - (1 - f) * (1 - f));
      this.body.rotation.z = this.skidDir * 1.35 * f * f;
      this.body.position.y = -0.18 * f * f;
      for (let i = 0; i < this.wheels.length; i += 1) this.wheels[i].rotation.x += (this.skidV * dt) / this.wheelR;
    }
    this.poseRider(dt);
  }

  /** Sumit sitting on the bike: posed in his own space, then put back on the seat (the bike leans him). */
  private poseRider(dt: number): void {
    const r = this.rider;
    if (!r) return;
    this.body.updateWorldMatrix(true, false);
    const pos = this.riderPos.copy(r.at).applyMatrix4(this.body.matrixWorld);
    r.anim.update(Math.max(dt, 1e-3), {
      pos, vel: this.riderVel, facing: this.obj.rotation.y, grounded: true, crouch: 0, sprint: false,
      aimPitch: 0, aimAmount: 0, lookAt: null, hands: this.hands, pose: 'sit', flinch: this.hitT >= 0 ? this.hitAmp * Math.exp(-this.hitT * 3) : 0, sitFeet: this.feet, torso: this.torso,
    });
    r.rig.root.position.copy(r.at);
    r.rig.root.rotation.set(0, 0, 0);
    // His face blinks on the bike too (face.ts).
    r.rig.face?.update(dt);
  }
}
