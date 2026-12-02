// The stick grenade (the Poly Haven model): held in the right hand; hold the attack button to wind up over the
// shoulder (a dashed arc shows where it will land), let go to throw it overarm. It flies, bounces off walls and the
// ground (stick and steel clattering), rolls to a stop and goes off 3.2 s after leaving the hand. Five carried,
// one more every 20 s. What the blast does is the host's (explode).

import * as THREE from 'three';
import type { Animator, HandTargets } from '../character/animator.ts';
import type { Input } from '../core/input.ts';
import type { Player } from '../player/player.ts';
import { GROUP, groups, type PhysicsWorld } from '../physics/physics.ts';
import type { AudioEngine } from '../audio/audio.ts';
import { PROBE } from './people.ts';

const FUSE = 3.2;
const MAX = 5;
const REFILL = 20;
/** Throw speed (m/s) wound fully, and a quick lob. */
const FAST = 17;
const LOB = 10;
/** The grip inside the fist (as the T-scale's, in the hand bone's frame). */
const PALM = new THREE.Vector3(0.03, -0.08, 0);

type V3 = readonly [number, number, number];
/** Right wrist from the right shoulder (character space: +x left, +y up, +z ahead) and the fingers' direction. */
const POSE: Record<'hold' | 'wind' | 'release' | 'follow', { w: V3; dir: V3; thumb: V3; yaw: number; pitch: number }> = {
  hold: { w: [0.0, -0.42, 0.16], dir: [0, -0.6, 0.8], thumb: [0, 0.8, 0.6], yaw: 0, pitch: 0 },
  wind: { w: [-0.16, 0.16, -0.24], dir: [0.1, 0.2, -1], thumb: [0, 1, 0], yaw: -0.65, pitch: -0.12 },
  release: { w: [0.0, 0.2, 0.46], dir: [0, 0.4, 1], thumb: [0, 1, -0.3], yaw: 0.25, pitch: 0.18 },
  follow: { w: [0.24, -0.3, 0.32], dir: [0.4, -0.6, 0.7], thumb: [0, 0.3, 1], yaw: 0.45, pitch: 0.3 },
};

interface Thrown {
  obj: THREE.Object3D;
  pos: THREE.Vector3;
  vel: THREE.Vector3;
  spin: THREE.Vector3;
  fuse: number;
  resting: boolean;
  bounced: number;
}

export interface GrenadeHost {
  player: Player;
  physics: PhysicsWorld;
  heightAt(x: number, z: number): number;
  camera: THREE.Camera;
  audio: AudioEngine;
  explode(at: THREE.Vector3, groundY: number): void;
}

export class Grenades {
  readonly root = new THREE.Group();
  selected = false;
  count = MAX;
  /** Most carried. */
  readonly max = MAX;
  private host: GrenadeHost;
  private proto: THREE.Object3D | null = null;
  private inHand: THREE.Object3D | null = null;
  private flying: Thrown[] = [];
  private refill = 0;
  /** Winding up (0..1) while the button is held; then the throw itself (s in, -1 not throwing). */
  private wind = 0;
  private winding = false;
  private throwT = -1;
  private released = false;
  private power = 1;
  private arc: THREE.Line;
  private arcPts = new Float32Array(48 * 3);
  private ray: InstanceType<PhysicsWorld['R']['Ray']> | null = null;
  private hands: HandTargets;
  private torso = { yaw: 0, pitch: 0, roll: 0 };
  private hud: HTMLDivElement;
  private reach = 0.56;

  constructor(host: GrenadeHost, uiRoot: HTMLElement) {
    this.host = host;
    this.root.name = 'grenades';
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.arcPts, 3).setUsage(THREE.DynamicDrawUsage));
    this.arc = new THREE.Line(g, new THREE.LineDashedMaterial({ color: '#ffd36b', dashSize: 0.35, gapSize: 0.22, transparent: true, opacity: 0.85, depthWrite: false, fog: false, toneMapped: false }));
    this.arc.visible = false;
    this.arc.frustumCulled = false;
    this.arc.renderOrder = 9;
    this.root.add(this.arc);
    const T = () => ({ pos: new THREE.Vector3(), dir: new THREE.Vector3(0, -1, 0), thumb: new THREE.Vector3(0, 0, 1) });
    this.hands = { right: T(), left: null, rightPole: new THREE.Vector3(-0.7, -0.5, -0.4), leftPole: new THREE.Vector3(0.7, -0.6, -0.3) };
    this.hud = document.createElement('div');
    this.hud.className = 'cq-ammo cq-grenade-count';
    uiRoot.appendChild(this.hud);
    const rig = host.player.character;
    if (rig) {
      const j = rig.joints;
      const d = (a: keyof typeof j, b: keyof typeof j) => Math.hypot(j[a][0] - j[b][0], j[a][1] - j[b][1], j[a][2] - j[b][2]);
      this.reach = d('upperArm.R', 'foreArm.R') + d('foreArm.R', 'hand.R');
    }
  }

  /** The model (and whatever the host loads with it). */
  setModel(model: THREE.Object3D): void {
    this.proto = model;
    if (!this.inHand) {
      this.inHand = model.clone();
      this.root.add(this.inHand);
    }
  }

  /** The animator's hands callback while a grenade is in hand. */
  readonly holdHands = (a: Animator): HandTargets => this.pose(a);

  equip(on: boolean): void {
    this.selected = on;
    this.winding = false;
    this.wind = 0;
    this.throwT = -1;
    const p = this.host.player;
    if (!on) {
      if (p.hands === this.holdHands) p.hands = null;
      p.torso = null;
      p.faceYaw = null;
    }
  }

  /** Once a frame before the physics steps: the button, the wind-up and the throw. */
  update(dt: number, input: Input, active: boolean, onFoot: boolean): void {
    if (this.count < MAX) {
      this.refill += dt;
      if (this.refill >= REFILL) {
        this.refill = 0;
        this.count += 1;
      }
    }
    const p = this.host.player;
    if (!this.selected || !onFoot) {
      this.arc.visible = false;
      return;
    }
    p.hands = this.holdHands;
    if (!active) return;
    const mouse = input.pointerLocked || input.isTouch;
    const held = input.held('KeyF') || (mouse && input.held('attack'));
    if (this.throwT < 0) {
      if (held && this.count > 0 && !this.winding) this.winding = true;
      if (this.winding) {
        this.wind = Math.min(1, this.wind + dt / 0.28);
        this.power = Math.min(1, this.power + dt / 0.6);
        if (!held) {
          // Let go: the throw.
          this.winding = false;
          this.throwT = 0;
          this.released = false;
        }
      } else {
        this.wind = Math.max(0, this.wind - dt / 0.2);
        this.power = 0.35;
      }
    } else {
      this.throwT += dt;
      if (!this.released && this.throwT >= 0.12) this.release();
      if (this.throwT >= 0.55) {
        this.throwT = -1;
        this.wind = 0;
      }
    }
    // Turned to where the camera looks while winding and throwing; slowed a little.
    const busy = this.winding || this.throwT >= 0;
    p.faceYaw = busy ? p.yaw : null;
    p.faceRate = 16;
    p.speedScale = busy ? 0.55 : 1;
    p.noSprint = busy;
  }

  /** The throw leaves the hand: from the hand, along the camera's view lifted a little. */
  private release(): void {
    this.released = true;
    if (this.count <= 0 || !this.proto) return;
    this.count -= 1;
    const from = this.handWorld(_a);
    const v = this.throwVelocity(_b);
    const obj = this.proto.clone();
    this.root.add(obj);
    this.flying.push({ obj, pos: from.clone(), vel: v.clone(), spin: new THREE.Vector3((Math.random() - 0.5) * 4, (Math.random() - 0.5) * 2, -12 - Math.random() * 6), fuse: FUSE, resting: false, bounced: 0 });
    this.host.audio.play('whoosh', from, 0.5);
  }

  private throwVelocity(out: THREE.Vector3): THREE.Vector3 {
    const cam = this.host.camera;
    cam.getWorldDirection(out);
    // Lifted toward 45 degrees the further down the camera looks (an overarm lob), a little even when level.
    const pitch = Math.asin(THREE.MathUtils.clamp(out.y, -1, 1));
    const lift = THREE.MathUtils.clamp(0.32 - pitch * 0.35, 0.1, 0.75);
    const flat = Math.hypot(out.x, out.z) || 1;
    const a = pitch + lift;
    out.set((out.x / flat) * Math.cos(a), Math.sin(a), (out.z / flat) * Math.cos(a));
    return out.multiplyScalar(THREE.MathUtils.lerp(LOB, FAST, this.power));
  }

  private handWorld(out: THREE.Vector3): THREE.Vector3 {
    const rig = this.host.player.character;
    if (!rig) return out.copy(this.host.player.position).setY(this.host.player.position.y + 1.6);
    return out.setFromMatrixPosition(rig.bones['hand.R'].matrixWorld);
  }

  /** A swept step from `pos` along `vel` for `dt`: the first static hit, if any (point and normal). */
  private sweep(pos: THREE.Vector3, step: THREE.Vector3): { t: number; n: THREE.Vector3 } | null {
    const len = step.length();
    if (len < 1e-5) return null;
    const physics = this.host.physics;
    this.ray ??= new physics.R.Ray({ x: 0, y: 0, z: 0 }, { x: 0, y: 0, z: 1 });
    this.ray.origin = { x: pos.x, y: pos.y, z: pos.z };
    this.ray.dir = { x: step.x / len, y: step.y / len, z: step.z / len };
    const hit = physics.world.castRayAndGetNormal(this.ray, len + 0.05, true, undefined, groups(PROBE, GROUP.STATIC | GROUP.VEHICLE), physics.terrainCollider);
    if (!hit) return null;
    return { t: Math.max(0, hit.timeOfImpact - 0.05), n: _n.set(hit.normal.x, hit.normal.y, hit.normal.z) };
  }

  /** After the player is posed: the grenade in hand, the arc, and the ones in flight. */
  afterAnimate(dt: number): void {
    const rig = this.host.player.character;
    const showHand = this.selected && !!rig && rig.root.visible && this.count > 0 && !(this.throwT >= 0 && this.released);
    if (this.inHand) {
      this.inHand.visible = showHand;
      if (showHand && rig) {
        rig.bones['hand.R'].matrixWorld.decompose(_a, _q, _s);
        this.inHand.position.copy(PALM).applyQuaternion(_q).add(_a);
        this.inHand.quaternion.copy(_q);
      }
    }
    // The arc while winding.
    this.arc.visible = this.selected && this.winding && this.wind > 0.5;
    if (this.arc.visible) this.drawArc();
    for (let i = this.flying.length - 1; i >= 0; i -= 1) {
      const g = this.flying[i];
      g.fuse -= dt;
      if (g.fuse <= 0) {
        const gy = this.host.heightAt(g.pos.x, g.pos.z);
        this.host.explode(g.pos.clone(), gy);
        this.root.remove(g.obj);
        this.flying.splice(i, 1);
        continue;
      }
      if (dt > 0 && !g.resting) this.fly(g, dt);
      g.obj.position.copy(g.pos);
      if (!g.resting) g.obj.rotation.set(g.obj.rotation.x + g.spin.x * dt, g.obj.rotation.y + g.spin.y * dt, g.obj.rotation.z + g.spin.z * dt);
    }
  }

  private fly(g: Thrown, dt: number): void {
    const steps = Math.max(1, Math.ceil(dt / (1 / 120)));
    const h = dt / steps;
    for (let s = 0; s < steps; s += 1) {
      g.vel.y -= 9.81 * h;
      _b.copy(g.vel).multiplyScalar(h);
      const hit = this.sweep(g.pos, _b);
      let n: THREE.Vector3 | null = null;
      if (hit) {
        g.pos.addScaledVector(_b.normalize(), hit.t);
        n = hit.n;
      } else g.pos.add(_b);
      const gy = this.host.heightAt(g.pos.x, g.pos.z) + 0.05;
      if (g.pos.y < gy) {
        g.pos.y = gy;
        n = _n.set(0, 1, 0);
      }
      if (n) this.bounce(g, n);
      if (g.resting) return;
    }
  }

  private bounce(g: Thrown, n: THREE.Vector3): void {
    const vn = g.vel.dot(n);
    if (vn >= 0) return;
    const speed = g.vel.length();
    // Off the surface at a third of the speed it came in, sliding on with most of it lost to friction.
    g.vel.addScaledVector(n, -vn);
    g.vel.multiplyScalar(0.62);
    g.vel.addScaledVector(n, -vn * 0.32);
    g.spin.multiplyScalar(0.6);
    if (speed > 2.5 && g.bounced < 6) {
      g.bounced += 1;
      this.host.audio.playSample('impact:wood', g.pos, { gain: Math.min(0.8, speed * 0.06), ref: 3, rolloff: 1.3, rate: 1.25 });
    }
    if (n.y > 0.6 && g.vel.length() < 0.6) {
      g.resting = true;
      g.vel.set(0, 0, 0);
      g.obj.rotation.set(Math.PI / 2, g.obj.rotation.y, 0);
    }
  }

  /** Where a throw would go now: the flight path up to the first thing it meets. */
  private drawArc(): void {
    const pos = this.handWorld(_c).clone();
    const v = this.throwVelocity(_d).clone();
    const P = this.arcPts;
    let n = 0;
    const h = 0.045;
    for (let i = 0; i < P.length / 3; i += 1) {
      P[i * 3] = pos.x;
      P[i * 3 + 1] = pos.y;
      P[i * 3 + 2] = pos.z;
      n = i + 1;
      v.y -= 9.81 * h;
      const step = _b.copy(v).multiplyScalar(h);
      const hit = this.sweep(pos, step);
      if (hit) {
        pos.addScaledVector(step.normalize(), hit.t);
        P[n * 3] = pos.x;
        P[n * 3 + 1] = pos.y;
        P[n * 3 + 2] = pos.z;
        n += 1;
        break;
      }
      pos.add(step);
      if (pos.y < this.host.heightAt(pos.x, pos.z)) break;
    }
    const geo = this.arc.geometry;
    geo.setDrawRange(0, Math.min(n, P.length / 3));
    (geo.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    this.arc.computeLineDistances();
  }

  /** HUD: the grenades left (and the next on its way). */
  updateHud(shown: boolean): void {
    const on = shown && this.selected;
    this.hud.style.display = on ? '' : 'none';
    if (!on) return;
    const text = `<div class="cq-ammo-name">Stick grenade</div><div class="cq-ammo-row"><span class="cq-ammo-mag${this.count === 0 ? ' low' : ''}">${this.count}</span><span class="cq-ammo-res"> / ${MAX}</span></div>`;
    if (this.hud.innerHTML !== text) this.hud.innerHTML = text;
  }

  // ---------------------------------------------------------------- the arm

  private shR = new THREE.Vector3();
  private pw = new THREE.Vector3();

  private pose(a: Animator): HandTargets {
    const k = this.reach / 0.56;
    // Hold, wound back, then through the throw: release at 0.12 s, follow through to 0.55 s.
    let from = POSE.hold;
    let to = POSE.wind;
    let f = this.wind;
    if (this.throwT >= 0) {
      const t = this.throwT;
      if (t < 0.12) {
        from = POSE.wind;
        to = POSE.release;
        f = t / 0.12;
      } else if (t < 0.3) {
        from = POSE.release;
        to = POSE.follow;
        f = (t - 0.12) / 0.18;
      } else {
        from = POSE.follow;
        to = POSE.hold;
        f = (t - 0.3) / 0.25;
      }
    }
    const e = f * f * (3 - 2 * f);
    const L = (x: V3, y: V3, j: number) => x[j] + (y[j] - x[j]) * e;
    a.shoulderPoint(-1, this.shR);
    const r = this.hands.right!;
    this.pw.set(L(from.w, to.w, 0), L(from.w, to.w, 1), L(from.w, to.w, 2)).multiplyScalar(k);
    r.pos.copy(this.pw).add(this.shR);
    r.dir.set(L(from.dir, to.dir, 0), L(from.dir, to.dir, 1), L(from.dir, to.dir, 2)).normalize();
    r.thumb.set(L(from.thumb, to.thumb, 0), L(from.thumb, to.thumb, 1), L(from.thumb, to.thumb, 2));
    r.thumb.addScaledVector(r.dir, -r.thumb.dot(r.dir)).normalize();
    this.torso.yaw = from.yaw + (to.yaw - from.yaw) * e;
    this.torso.pitch = from.pitch + (to.pitch - from.pitch) * e;
    this.host.player.torso = this.winding || this.throwT >= 0 ? this.torso : null;
    return this.hands;
  }
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _n = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
