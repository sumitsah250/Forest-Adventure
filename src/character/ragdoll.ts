// A ragdoll for the characters: what a body does when it is hit hard (a buggy at speed, a heavy blow, a shot).
//
// Position-based dynamics (Verlet points and constraints), not Rapier joints: sixteen points at the joints (pelvis,
// chest, neck, head, shoulders, elbows, hands, hips, knees, feet) held at the lengths they had when it started by
// bone constraints and, round the torso, cross bracing that keeps it one rigid piece. Knees and elbows only bend the
// way they can, limbs never fold flat. Points collide with the ground (the host's height function) and, through
// Rapier point projection, with walls and vehicles, so someone hit by Kalki rolls up over its bonnet and off the
// side. The skeleton follows the points: the pelvis, chest and head take whole frames, the limbs the smallest turn
// that points them along their bones; hands, feet, shoulders and the spine keep their pose relative to their parents.
//
// The host steps each ragdoll once a frame until it lies still (`settled`), then hands the body back to its
// animation (person.ts blends from the last ragdoll pose into the get-up).

import * as THREE from 'three';
import type { BoneName, Humanoid } from './humanoid.ts';

type PId = 'pelvis' | 'chest' | 'neck' | 'head' | 'shL' | 'elL' | 'haL' | 'shR' | 'elR' | 'haR' | 'hiL' | 'knL' | 'ftL' | 'hiR' | 'knR' | 'ftR';
const IDS: PId[] = ['pelvis', 'chest', 'neck', 'head', 'shL', 'elL', 'haL', 'shR', 'elR', 'haR', 'hiL', 'knL', 'ftL', 'hiR', 'knR', 'ftR'];
const I = Object.fromEntries(IDS.map((id, i) => [id, i])) as Record<PId, number>;
/** The bone each point starts at. */
const BONE: Record<PId, BoneName> = {
  pelvis: 'hips', chest: 'chest', neck: 'neck', head: 'head', shL: 'upperArm.L', elL: 'foreArm.L', haL: 'hand.L', shR: 'upperArm.R', elR: 'foreArm.R', haR: 'hand.R',
  hiL: 'thigh.L', knL: 'shin.L', ftL: 'foot.L', hiR: 'thigh.R', knR: 'shin.R', ftR: 'foot.R',
};
/** Collision radius (m) and weight (the torso is most of the body's mass). */
const RADIUS: Record<PId, number> = { pelvis: 0.14, chest: 0.16, neck: 0.07, head: 0.11, shL: 0.07, elL: 0.05, haL: 0.05, shR: 0.07, elR: 0.05, haR: 0.05, hiL: 0.09, knL: 0.06, ftL: 0.06, hiR: 0.09, knR: 0.06, ftR: 0.06 };
const MASS: Record<PId, number> = { pelvis: 12, chest: 16, neck: 2, head: 5, shL: 3, elL: 2, haL: 1, shR: 3, elR: 2, haR: 1, hiL: 7, knL: 4, ftL: 1.5, hiR: 7, knR: 4, ftR: 1.5 };

/** Bones, each a pair of points held at its length (stiffness 1), and the bracing (stiffness < 1 gives a little). */
const LINKS: [PId, PId, number][] = [
  ['pelvis', 'chest', 1], ['chest', 'neck', 1], ['neck', 'head', 1],
  ['chest', 'shL', 1], ['chest', 'shR', 1], ['neck', 'shL', 1], ['neck', 'shR', 1], ['shL', 'shR', 1],
  ['pelvis', 'hiL', 1], ['pelvis', 'hiR', 1], ['hiL', 'hiR', 1],
  ['chest', 'hiL', 1], ['chest', 'hiR', 1], ['shL', 'hiR', 0.9], ['shR', 'hiL', 0.9], ['pelvis', 'shL', 0.9], ['pelvis', 'shR', 0.9],
  ['head', 'shL', 0.35], ['head', 'shR', 0.35], ['head', 'chest', 0.5],
  ['shL', 'elL', 1], ['elL', 'haL', 1], ['shR', 'elR', 1], ['elR', 'haR', 1],
  ['hiL', 'knL', 1], ['knL', 'ftL', 1], ['hiR', 'knR', 1], ['knR', 'ftR', 1],
];

const GRAVITY = -9.81;
const SUB = 1 / 120;
const ITER = 6;

/** What the points collide with besides the ground: push `p` (radius r) out of anything solid; returns whether it touched. */
export type Collide = (p: THREE.Vector3, r: number) => boolean;

export interface RagdollHost {
  heightAt(x: number, z: number): number;
  collide: Collide;
}

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _q2 = new THREE.Quaternion();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
const _c = new THREE.Vector3();

export class Ragdoll {
  readonly rig: Humanoid;
  private host: RagdollHost;
  private x: THREE.Vector3[] = IDS.map(() => new THREE.Vector3());
  private prev: THREE.Vector3[] = IDS.map(() => new THREE.Vector3());
  private w: number[] = IDS.map((id) => 1 / MASS[id]);
  private rest: number[] = [];
  /** Shortest a limb may fold to (shoulder to hand, hip to foot). */
  private minArm = 0.2;
  private minLeg = 0.32;
  private acc = 0;
  /** Seconds since it started, and how long it has lain (nearly) still. */
  t = 0;
  private still = 0;
  /** Lying still (or given up on): the host takes the body back. */
  settled = false;
  /** The first hard contact with the ground (the host's thump and dust): where, how fast. */
  onImpact: ((at: THREE.Vector3, speed: number) => void) | null = null;
  private impacted = false;
  /** Frame offsets: bone world rotation = frame from points x offset (pelvis, chest, head). */
  private off = { pelvis: new THREE.Quaternion(), chest: new THREE.Quaternion(), head: new THREE.Quaternion() };
  /** Bones whose rotation relative to their parent is kept. */
  private keep = new Map<THREE.Bone, THREE.Quaternion>();

  constructor(rig: Humanoid, host: RagdollHost) {
    this.rig = rig;
    this.host = host;
    const B = rig.bones;
    rig.root.updateMatrixWorld(true);
    const at = (n: BoneName, out: THREE.Vector3) => out.setFromMatrixPosition(B[n].matrixWorld);
    for (const id of IDS) at(BONE[id], this.x[I[id]]);
    // The head point is the middle of the head, the hands the palms (a little past the wrist).
    const head = this.x[I.head];
    head.addScaledVector(_v.subVectors(head, this.x[I.neck]).normalize(), 0.1);
    for (const [h, e] of [['haL', 'elL'], ['haR', 'elR']] as const) this.x[I[h]].addScaledVector(_v.subVectors(this.x[I[h]], this.x[I[e]]).normalize(), 0.06);
    for (let i = 0; i < IDS.length; i += 1) this.prev[i].copy(this.x[i]);
    this.rest = LINKS.map(([a, b]) => this.x[I[a]].distanceTo(this.x[I[b]]));
    const arm = this.rest[LINKS.findIndex(([a, b]) => a === 'shL' && b === 'elL')] + this.rest[LINKS.findIndex(([a, b]) => a === 'elL' && b === 'haL')];
    const leg = this.rest[LINKS.findIndex(([a, b]) => a === 'hiL' && b === 'knL')] + this.rest[LINKS.findIndex(([a, b]) => a === 'knL' && b === 'ftL')];
    this.minArm = arm * 0.3;
    this.minLeg = leg * 0.42;
    // Each frame's offset from the bone it drives, as things stand now.
    const bq = (n: BoneName) => B[n].getWorldQuaternion(new THREE.Quaternion());
    this.off.pelvis.copy(this.frame('pelvis', _q).invert().multiply(bq('hips')));
    this.off.chest.copy(this.frame('chest', _q).invert().multiply(bq('chest')));
    this.off.head.copy(this.frame('head', _q).invert().multiply(bq('head')));
    for (const n of ['spine', 'neck', 'shoulder.L', 'shoulder.R', 'hand.L', 'hand.R', 'foot.L', 'foot.R', 'toe.L', 'toe.R'] as BoneName[]) this.keep.set(B[n], B[n].quaternion.clone());
  }

  /**
   * Where each point is for the rig's pose now (as the constructor places them). Taken a frame before going limp, it
   * lets `carry` keep the body moving as the animation had it (a fall clip handing over to the ragdoll mid-fall).
   */
  static points(rig: Humanoid, out: THREE.Vector3[] = IDS.map(() => new THREE.Vector3())): THREE.Vector3[] {
    const B = rig.bones;
    rig.root.updateMatrixWorld(true);
    for (const id of IDS) out[I[id]].setFromMatrixPosition(B[BONE[id]].matrixWorld);
    const head = out[I.head];
    head.addScaledVector(_v.subVectors(head, out[I.neck]).normalize(), 0.1);
    for (const [h, e] of [['haL', 'elL'], ['haR', 'elR']] as const) out[I[h]].addScaledVector(_v.subVectors(out[I[h]], out[I[e]]).normalize(), 0.06);
    return out;
  }

  /**
   * Each point moving as it did from `before` (Ragdoll.points, `dt` seconds ago) to now: the body's own travel (its
   * mass-weighted mean) times `k`, each point's motion about it (the tumble) times `k * spin`, at most 8 m/s. Keeping
   * less of the tumble than of the travel is what stops a fall handing over in a somersault.
   */
  carry(before: THREE.Vector3[], dt: number, k = 1, spin = 0.45): void {
    if (dt <= 1e-4) return;
    const mean = _w.set(0, 0, 0);
    let mass = 0;
    const vel = IDS.map((id, i) => {
      const v = new THREE.Vector3().subVectors(this.x[i], before[i]).divideScalar(dt);
      mean.addScaledVector(v, MASS[id]);
      mass += MASS[id];
      return v;
    });
    mean.divideScalar(mass);
    for (let i = 0; i < IDS.length; i += 1) {
      _v.copy(vel[i]).sub(mean).multiplyScalar(k * spin).addScaledVector(mean, k);
      if (_v.lengthSq() > 64) _v.setLength(8);
      this.prev[i].copy(this.x[i]).addScaledVector(_v, -SUB);
    }
  }

  /** Sets every point moving at `v` (m/s), plus `extra` on the named points (a blow to the legs, a push to the chest). */
  launch(v: THREE.Vector3, extra: Partial<Record<PId, THREE.Vector3>> = {}, spin = 0): void {
    const c = this.x[I.pelvis];
    for (let i = 0; i < IDS.length; i += 1) {
      _v.copy(v);
      const e = extra[IDS[i]];
      if (e) _v.add(e);
      // A turn about the vertical through the pelvis.
      if (spin) _v.add(_w.set(-(this.x[i].z - c.z), 0, this.x[i].x - c.x).multiplyScalar(spin));
      this.prev[i].copy(this.x[i]).addScaledVector(_v, -SUB);
    }
  }

  /** A push at a point of the body (a round): the nearest point and its neighbours take it. */
  push(at: THREE.Vector3, dv: THREE.Vector3): void {
    for (let i = 0; i < IDS.length; i += 1) {
      const d = this.x[i].distanceTo(at);
      const k = Math.max(0, 1 - d / 0.45);
      if (k > 0) this.prev[i].addScaledVector(dv, -SUB * k);
    }
  }

  /** The pelvis, where the body is. */
  get pelvis(): THREE.Vector3 {
    return this.x[I.pelvis];
  }

  /** The head, and whether the chest faces the sky (lying on the back). */
  get head(): THREE.Vector3 {
    return this.x[I.head];
  }

  get faceUp(): boolean {
    this.frame('chest', _q);
    return _v.set(0, 0, 1).applyQuaternion(_q).y > 0;
  }

  step(dt: number): void {
    if (this.settled) return;
    this.t += dt;
    this.acc = Math.min(this.acc + dt, 0.1);
    let moved = 0;
    while (this.acc >= SUB) {
      this.acc -= SUB;
      moved = Math.max(moved, this.substep());
    }
    // Still: hardly anything moving for half a second (after the first second), or eight seconds gone whatever happens.
    this.still = moved < 0.4 * SUB ? this.still + dt : 0;
    if ((this.t > 1 && this.still > 0.5) || this.t > 8) this.settled = true;
  }

  private substep(): number {
    const X = this.x;
    const P = this.prev;
    let fastest = 0;
    for (let i = 0; i < X.length; i += 1) {
      const p = X[i];
      _v.subVectors(p, P[i]).multiplyScalar(0.998);
      P[i].copy(p);
      p.add(_v);
      p.y += GRAVITY * SUB * SUB;
    }
    for (let it = 0; it < ITER; it += 1) {
      for (let k = 0; k < LINKS.length; k += 1) {
        const [a, b, s] = LINKS[k];
        this.link(I[a], I[b], this.rest[k], s);
      }
      this.limits();
    }
    // Contacts: the ground (with friction), and walls and vehicles.
    for (let i = 0; i < X.length; i += 1) {
      const p = X[i];
      const r = RADIUS[IDS[i]];
      const g = this.host.heightAt(p.x, p.z) + r;
      if (p.y < g) {
        const vy = (p.y - P[i].y) / SUB;
        p.y = g;
        // Sliding along the ground slows quickly; a body scrapes to a stop.
        P[i].x = THREE.MathUtils.lerp(P[i].x, p.x, 0.25);
        P[i].z = THREE.MathUtils.lerp(P[i].z, p.z, 0.25);
        if (!this.impacted && vy < -2.5 && (IDS[i] === 'pelvis' || IDS[i] === 'chest')) {
          this.impacted = true;
          this.onImpact?.(p.clone(), -vy);
        }
      }
      if (this.host.collide(p, r)) {
        P[i].lerp(p, 0.4);
      }
      fastest = Math.max(fastest, p.distanceTo(P[i]));
    }
    return fastest;
  }

  private link(a: number, b: number, len: number, stiff: number): void {
    const pa = this.x[a];
    const pb = this.x[b];
    _v.subVectors(pb, pa);
    const d = _v.length();
    if (d < 1e-6) return;
    const wa = this.w[a];
    const wb = this.w[b];
    const k = ((d - len) / (d * (wa + wb))) * stiff;
    pa.addScaledVector(_v, k * wa);
    pb.addScaledVector(_v, -k * wb);
  }

  /** Knees bend forward and elbows back, never the other way; limbs don't fold flat. */
  private limits(): void {
    const X = this.x;
    // The torso's own frame: left, up and forward.
    const lat = _a.subVectors(X[I.hiL], X[I.hiR]).normalize();
    const up = _b.subVectors(X[I.chest], X[I.pelvis]).normalize();
    const fwd = _c.crossVectors(lat, up).normalize();
    for (const [h, k, f, sign, min] of [[I.hiL, I.knL, I.ftL, 1, this.minLeg], [I.hiR, I.knR, I.ftR, 1, this.minLeg], [I.shL, I.elL, I.haL, -1, this.minArm], [I.shR, I.elR, I.haR, -1, this.minArm]] as const) {
      const a = X[h];
      const m = X[k];
      const e = X[f];
      // Where the joint sits off the line from the root of the limb to its end.
      _v.subVectors(e, a);
      const L = _v.length();
      if (L > 1e-5) {
        const s = THREE.MathUtils.clamp(_w.subVectors(m, a).dot(_v) / (L * L), 0, 1);
        _w.copy(a).addScaledVector(_v, s);
        const off = _w.subVectors(m, _w).dot(fwd) * sign;
        // A knee behind the line (or an elbow in front of it) is pushed back onto it.
        if (off < -0.01) m.addScaledVector(fwd, -off * sign * 0.8);
      }
      if (L < min && L > 1e-5) {
        const push = (min - L) / L / 2;
        e.addScaledVector(_v, push);
        a.addScaledVector(_v, -push * 0.2);
      }
    }
  }

  /** A body frame from points: pelvis (hips and chest), chest (shoulders and neck), head (neck to head, shoulders). */
  private frame(which: 'pelvis' | 'chest' | 'head', out: THREE.Quaternion): THREE.Quaternion {
    const X = this.x;
    let up: THREE.Vector3;
    let lat: THREE.Vector3;
    if (which === 'pelvis') {
      up = _a.subVectors(X[I.chest], X[I.pelvis]);
      lat = _b.subVectors(X[I.hiL], X[I.hiR]);
    } else if (which === 'chest') {
      up = _a.subVectors(X[I.neck], X[I.chest]);
      lat = _b.subVectors(X[I.shL], X[I.shR]);
    } else {
      up = _a.subVectors(X[I.head], X[I.neck]);
      lat = _b.subVectors(X[I.shL], X[I.shR]);
    }
    up.normalize();
    lat.addScaledVector(up, -lat.dot(up)).normalize();
    const fwd = _c.crossVectors(lat, up);
    _m.makeBasis(lat, up, fwd);
    return out.setFromRotationMatrix(_m);
  }

  /** Poses the skeleton from the points (call after `step`). */
  apply(): void {
    const B = this.rig.bones;
    this.rig.root.updateMatrixWorld(true);
    // The pelvis: where its point is, turned with its frame.
    this.setWorld(B.hips, this.frame('pelvis', _q).multiply(this.off.pelvis), this.x[I.pelvis]);
    B.spine.quaternion.copy(this.keep.get(B.spine)!);
    B.spine.updateWorldMatrix(false, true);
    this.setWorld(B.chest, this.frame('chest', _q).multiply(this.off.chest));
    for (const n of ['neck', 'shoulder.L', 'shoulder.R'] as BoneName[]) B[n].quaternion.copy(this.keep.get(B[n])!);
    B.chest.updateWorldMatrix(false, true);
    this.setWorld(B.head, this.frame('head', _q).multiply(this.off.head));
    // Limbs: each bone turned the least that lays it along its points.
    this.aim(B['upperArm.L'], B['foreArm.L'], I.shL, I.elL);
    this.aim(B['foreArm.L'], B['hand.L'], I.elL, I.haL);
    this.aim(B['upperArm.R'], B['foreArm.R'], I.shR, I.elR);
    this.aim(B['foreArm.R'], B['hand.R'], I.elR, I.haR);
    this.aim(B['thigh.L'], B['shin.L'], I.hiL, I.knL);
    this.aim(B['shin.L'], B['foot.L'], I.knL, I.ftL);
    this.aim(B['thigh.R'], B['shin.R'], I.hiR, I.knR);
    this.aim(B['shin.R'], B['foot.R'], I.knR, I.ftR);
  }

  private setWorld(bone: THREE.Bone, q: THREE.Quaternion, pos?: THREE.Vector3): void {
    const parent = bone.parent!;
    parent.getWorldQuaternion(_q2);
    bone.quaternion.copy(_q2.invert().multiply(q));
    if (pos) bone.position.copy(parent.worldToLocal(_w.copy(pos)));
    bone.updateWorldMatrix(false, true);
  }

  private aim(bone: THREE.Bone, child: THREE.Bone, a: number, b: number): void {
    const from = _a.setFromMatrixPosition(child.matrixWorld).sub(_b.setFromMatrixPosition(bone.matrixWorld));
    const to = _c.subVectors(this.x[b], this.x[a]);
    if (from.lengthSq() < 1e-8 || to.lengthSq() < 1e-8) return;
    _q.setFromUnitVectors(from.normalize(), to.normalize());
    bone.getWorldQuaternion(_q2);
    this.setWorld(bone, _q.multiply(_q2));
  }
}
