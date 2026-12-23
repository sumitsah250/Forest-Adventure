// Physical touches laid over an animated body after its clips (Campus Quest's fist fights, campus/brawl.ts):
//
//  - reachLimb: a two-bone reach, so a punch's fist (or a kick's foot) meets the face or the body it is thrown at on
//    the impact frame, not a hand's width off where the clip happened to put it.
//  - HitFlinch: each bone near where a blow lands is knocked round on a damped spring (the head snaps away from a hook,
//    a shoulder turns with a body shot) and springs back, over whatever reaction clip plays: no two hits look alike.
//  - PoseBlend: a pose remembered in world space and eased out of into whatever the body is posed as next (a body lying
//    as the ragdoll left it, into the first frame of a get-up), so nothing snaps when the frame it hangs from changes.

import * as THREE from 'three';
import { BONE_NAMES, BONE_PARENT, type BoneName, type Humanoid } from './humanoid.ts';

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();
const _d = new THREE.Vector3();
const _u = new THREE.Vector3();
const _n = new THREE.Vector3();
const _q = new THREE.Quaternion();
const _p = new THREE.Quaternion();
const _r = new THREE.Quaternion();

/** Sets a bone's world rotation (its parent as it is posed now). */
function setWorld(bone: THREE.Object3D, world: THREE.Quaternion): void {
  const parent = bone.parent!;
  parent.getWorldQuaternion(_p);
  bone.quaternion.copy(_p.invert().multiply(world));
  bone.updateMatrixWorld(true);
}

/** The arm or leg chain that ends in a limb ('hand.R', 'toe.L'...): upper, lower, end. */
export function limbChain(limb: BoneName): [BoneName, BoneName, BoneName] {
  const side = limb.endsWith('.L') ? 'L' : 'R';
  return limb.startsWith('hand') ? [`upperArm.${side}`, `foreArm.${side}`, `hand.${side}`] : [`thigh.${side}`, `shin.${side}`, `foot.${side}`];
}

/**
 * Bends a two-bone limb so its end (the wrist, the ankle) goes `w` of the way to `target` (world), keeping the elbow or
 * knee bending the way it already does. The target is brought within the limb's reach first; the end bone keeps its
 * pose relative to the lower one (the fist stays a fist). Call after the body is posed for the frame.
 */
export function reachLimb(rig: Humanoid, chain: [BoneName, BoneName, BoneName], target: THREE.Vector3, w: number): void {
  if (w <= 1e-3) return;
  const [ua, la, ea] = chain.map((n) => rig.bones[n]);
  rig.root.updateMatrixWorld(true);
  const a = _a.setFromMatrixPosition(ua.matrixWorld);
  const b = _b.setFromMatrixPosition(la.matrixWorld);
  const c = _c.setFromMatrixPosition(ea.matrixWorld);
  const l1 = a.distanceTo(b);
  const l2 = b.distanceTo(c);
  // Where the end goes: toward the target, no further than the limb reaches (a hair short of straight).
  const want = _d.copy(target).sub(a);
  const dist = THREE.MathUtils.clamp(want.length(), Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.995);
  want.setLength(dist).add(a);
  const end = want.lerp(c, 1 - THREE.MathUtils.clamp(w, 0, 1));
  const d = THREE.MathUtils.clamp(end.distanceTo(a), Math.abs(l1 - l2) + 0.02, (l1 + l2) * 0.995);
  const u = _u.copy(end).sub(a).normalize();
  // The bend's plane: the elbow's (knee's) side of the line from the joint to the end, as posed now.
  const pole = _n.copy(b).sub(a).addScaledVector(u, -_n.copy(b).sub(a).dot(u));
  if (pole.lengthSq() < 1e-8) pole.set(0, -1, 0).addScaledVector(u, -u.y);
  pole.normalize();
  const cosA = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
  const sinA = Math.sqrt(1 - cosA * cosA);
  const elbow = new THREE.Vector3().copy(a).addScaledVector(u, cosA * l1).addScaledVector(pole, sinA * l1);
  // The upper bone turns from where the elbow is to where it goes; then the lower from where the end is to its goal.
  ua.getWorldQuaternion(_q);
  _r.setFromUnitVectors(_d.copy(b).sub(a).normalize(), new THREE.Vector3().copy(elbow).sub(a).normalize());
  setWorld(ua, _r.multiply(_q));
  const b2 = new THREE.Vector3().setFromMatrixPosition(la.matrixWorld);
  const c2 = new THREE.Vector3().setFromMatrixPosition(ea.matrixWorld);
  const goal = new THREE.Vector3().copy(a).addScaledVector(u, d);
  la.getWorldQuaternion(_q);
  _r.setFromUnitVectors(c2.sub(b2).normalize(), goal.sub(b2).normalize());
  setWorld(la, _r.multiply(_q));
}

/** Bones a blow can knock round, and how far each gives (the head most, the hips least). */
const FLINCH: [BoneName, number][] = [['hips', 0.2], ['spine', 0.45], ['chest', 0.6], ['neck', 0.55], ['head', 1], ['shoulder.L', 0.55], ['shoulder.R', 0.55]];
/** Spring stiffness (1/s²) and damping (1/s): a quick knock that overshoots back a little. */
const STIFF = 150;
const DAMP = 15;
/** The furthest any bone is turned (rad). */
const MAX_TURN = 0.55;

export class HitFlinch {
  /** Per bone: its turn (axis times angle, world) and how fast it is turning. */
  private turn = FLINCH.map(() => new THREE.Vector3());
  private spin = FLINCH.map(() => new THREE.Vector3());
  private live = false;

  /**
   * A blow at `at` (world) along `dir` (world, unit), `strength` about 1 (a jab) to 3 (a head kick): each bone near it
   * is turned about the axis the blow would twist it round (the lever from the joint to the impact, crossed with the
   * blow), the nearest most.
   */
  hit(rig: Humanoid, at: THREE.Vector3, dir: THREE.Vector3, strength: number): void {
    rig.root.updateMatrixWorld(true);
    FLINCH.forEach(([name, give], i) => {
      const joint = _a.setFromMatrixPosition(rig.bones[name].matrixWorld);
      const lever = _b.copy(at).sub(joint);
      const near = Math.max(0, 1 - lever.length() / 0.55);
      if (near <= 0) return;
      const axis = _c.crossVectors(lever.lengthSq() > 1e-4 ? lever : _d.set(0, 1, 0), dir);
      if (axis.lengthSq() < 1e-8) return;
      axis.normalize();
      this.spin[i].addScaledVector(axis, strength * 3.2 * give * near);
      this.live = true;
    });
  }

  get active(): boolean {
    return this.live;
  }

  /** Springs back, and turns the bones (call after the body is posed for the frame). */
  apply(rig: Humanoid, dt: number): void {
    if (!this.live) return;
    let any = false;
    const h = Math.min(dt, 1 / 30);
    FLINCH.forEach(([name], i) => {
      const t = this.turn[i];
      const v = this.spin[i];
      if (t.lengthSq() < 1e-7 && v.lengthSq() < 1e-6) {
        t.set(0, 0, 0);
        v.set(0, 0, 0);
        return;
      }
      any = true;
      v.addScaledVector(t, -STIFF * h).multiplyScalar(Math.exp(-DAMP * h));
      t.addScaledVector(v, h);
      if (t.length() > MAX_TURN) t.setLength(MAX_TURN);
      const ang = t.length();
      if (ang < 1e-5) return;
      const bone = rig.bones[name];
      bone.getWorldQuaternion(_q);
      setWorld(bone, _r.setFromAxisAngle(_d.copy(t).divideScalar(ang), ang).multiply(_q));
    });
    this.live = any;
  }

  clear(): void {
    for (const v of this.turn) v.set(0, 0, 0);
    for (const v of this.spin) v.set(0, 0, 0);
    this.live = false;
  }
}

/** A pose remembered in world space, eased out of over `seconds` into whatever the body is posed as each frame. */
export class PoseBlend {
  private q = new Map<BoneName, THREE.Quaternion>();
  private hips = new THREE.Vector3();
  private t = 1;
  private seconds = 0.4;

  /** Remembers the body's pose as it is drawn now. */
  capture(rig: Humanoid, seconds = 0.4): void {
    rig.root.updateMatrixWorld(true);
    for (const n of BONE_NAMES) (this.q.get(n) ?? this.q.set(n, new THREE.Quaternion()).get(n)!).copy(rig.bones[n].getWorldQuaternion(_q));
    rig.bones.hips.getWorldPosition(this.hips);
    this.t = 0;
    this.seconds = seconds;
  }

  get active(): boolean {
    return this.t < 1;
  }

  /** Lays the remembered pose over the body's, fading out (call after the body is posed for the frame). */
  apply(rig: Humanoid, dt: number): void {
    if (this.t >= 1) return;
    this.t = Math.min(1, this.t + dt / this.seconds);
    const k = this.t * this.t * (3 - 2 * this.t);
    rig.root.updateMatrixWorld(true);
    // The body's own world rotations first (setting a parent moves its children), then each bone blended, parents first.
    const now = new Map<BoneName, THREE.Quaternion>();
    for (const n of BONE_NAMES) now.set(n, rig.bones[n].getWorldQuaternion(new THREE.Quaternion()));
    const hipsNow = rig.bones.hips.getWorldPosition(new THREE.Vector3());
    for (const n of BONE_NAMES) {
      if (n === 'root' || !BONE_PARENT[n]) continue;
      const want = new THREE.Quaternion().slerpQuaternions(this.q.get(n)!, now.get(n)!, k);
      if (n === 'hips') {
        const p = new THREE.Vector3().lerpVectors(this.hips, hipsNow, k);
        rig.bones.hips.parent!.worldToLocal(p);
        rig.bones.hips.position.copy(p);
      }
      setWorld(rig.bones[n], want);
    }
  }
}
