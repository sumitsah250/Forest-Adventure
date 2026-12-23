// Motion-capture and hand-animated clips laid over any character's pose, and the clip libraries they come from.
//
// Libraries: the player model (survivor.glb) carries the clips every character needs from the start (gaits, jumps,
// getting up, flinching). Others are separate files that load only when wanted (`ClipLibrary.load('fight')`:
// public/assets/models/player/clips-fight.glb, written by tools/retarget_player.py --lib=fight). A library holds
// the player's skeleton nodes and animations, no mesh; its clips are shared by every character that plays them.
//
// Layers: a ClipLayer plays clips on one character, over whatever pose the body already has (call it after the
// procedural animator, or after PlayerClips). Every rig in the game is built the same way (the game's 22 bones,
// limbs straightened, see playerModel.ts), so a clip's world rotations carry from the player's skeleton to any of
// them; the hips are scaled to the character's height. A layer has:
//   - two slots: a new clip crossfades in while the last one fades out (a punch into a guard, a stagger into a fall);
//   - loops (a guard stance, cheering), one-shots, playback rate, and a hold (a block kept up while a key is held);
//   - a mask: the whole body, or the waist up (a guard over walking legs, a punch thrown on the move);
//   - root motion: a clip that travels (a dodge, a stagger, a fall) is drawn in place and its travel handed to the
//     host (`takeMotion`), which moves the character, so walls and the ground still have their say.
// Clip extras from the retarget (clip.userData): hit (s, when a strike lands) and limb (which one), land (s, a fall
// reaching the ground), lie / from ('up' | 'down': how the body ends or starts lying), root (travel kept).

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { assetUrl } from '../render/textures.ts';
import { BONE_NAMES, BONE_PARENT, type BoneName, type Humanoid } from './humanoid.ts';
import { boneName, playerClipRig } from './playerModel.ts';

export type LibraryName = 'fight';
const LIB_URLS: Record<LibraryName, string> = { fight: 'models/player/clips-fight.glb' };

/** Clips by name, from the player model and every library loaded so far. */
export const ClipLibrary = {
  libs: new Map<LibraryName, THREE.AnimationClip[]>(),
  loading: new Map<LibraryName, Promise<boolean>>(),

  /** Starts (once) loading a library; resolves true when its clips can be played. */
  load(name: LibraryName): Promise<boolean> {
    let p = this.loading.get(name);
    if (!p) {
      p = new GLTFLoader()
        .loadAsync(assetUrl(LIB_URLS[name]))
        .then((gltf) => {
          this.libs.set(name, gltf.animations);
          return true;
        })
        .catch((err: unknown) => {
          console.warn(`[clips] Could not load the "${name}" clip library.`, err);
          return false;
        });
      this.loading.set(name, p);
    }
    return p;
  },

  ready(name: LibraryName): boolean {
    return this.libs.has(name);
  },

  get(name: string): THREE.AnimationClip | null {
    const rig = playerClipRig();
    const own = rig?.clips.find((c) => c.name === name);
    if (own) return own;
    for (const list of this.libs.values()) {
      const c = list.find((k) => k.name === name);
      if (c) return c;
    }
    return null;
  },
};

export type Mask = 'full' | 'upper';
/** Bones a waist-up clip moves. */
const UPPER = new Set<BoneName>(['spine', 'chest', 'neck', 'head', 'shoulder.L', 'upperArm.L', 'foreArm.L', 'hand.L', 'shoulder.R', 'upperArm.R', 'foreArm.R', 'hand.R']);

export interface PlayOptions {
  /** Loop the clip (default: one-shot). */
  loop?: boolean;
  /** Playback rate (default 1). */
  rate?: number;
  /** Start this far in (s). */
  from?: number;
  /** Crossfade in (s; default 0.12); and, for a one-shot, out over its last `fadeOut` seconds (default 0.2). */
  fadeIn?: number;
  fadeOut?: number;
  /** The whole body (default) or the waist up. */
  mask?: Mask;
  /** Stop at this time (s) and stay there until `letGo()` (a block held up). */
  hold?: number;
  /** How far a root-motion clip carries the character, times its own travel (default 1; a shorter dodge: 0.5). */
  travel?: number;
}

interface Slot {
  clip: THREE.AnimationClip;
  action: THREE.AnimationAction;
  time: number;
  prev: number;
  rate: number;
  loop: boolean;
  hold: number | null;
  fadeIn: number;
  fadeOut: number;
  mask: Mask;
  /** Fade weight (0..1), and whether it is on its way out (replaced, stopped, or finished). */
  w: number;
  out: boolean;
  outRate: number;
  /** The clip's hips track (root motion is read off it), and how much of its travel moves the character. */
  hips: THREE.Interpolant | null;
  travel: number;
}

const _q = new THREE.Quaternion();
const _w = new THREE.Quaternion();
const _p = new THREE.Vector3();
const _s = new THREE.Vector3();
const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

export class ClipLayer {
  private rig: Humanoid;
  private armature: THREE.Object3D;
  private mixer: THREE.AnimationMixer;
  private src = {} as Record<BoneName, THREE.Object3D>;
  private unbind: Record<BoneName, THREE.Quaternion>;
  private hipScale: number;
  private restHips = new THREE.Vector3();
  private slots: Slot[] = [];
  private world = {} as Record<BoneName, THREE.Quaternion>;
  private proc = {} as Record<BoneName, THREE.Quaternion>;
  private motion = new THREE.Vector3();
  /** The weight shown last update (0..1). */
  shown = 0;
  /**
   * How much of the clips the legs and hips take (0..1, times each slot's own share): the host eases it to 0 while the
   * character walks (a guard up over the gait's legs) and back to 1 standing or in a full-body move (a kick).
   */
  legs = 1;
  /** How much of the clips the upper body takes (0..1): 0 for a layer that only steps the legs (a fighter's footwork). */
  upper = 1;
  /** The clip to crossfade into as the current one-shot ends (a punch back into the guard). */
  private next: { name: string; o: PlayOptions } | null = null;

  private constructor(rig: Humanoid, r: NonNullable<ReturnType<typeof playerClipRig>>) {
    this.rig = rig;
    this.armature = r.armature.clone(true);
    this.unbind = r.unbind;
    this.armature.traverse((o) => {
      try {
        this.src[boneName(o.name)] = o;
      } catch {
        // The armature node itself is not a bone.
      }
    });
    this.mixer = new THREE.AnimationMixer(this.armature);
    this.hipScale = rig.joints.hips[1] / Math.max(0.1, r.hipsY);
    this.restHips.copy(this.src.hips.position);
    for (const n of BONE_NAMES) {
      this.world[n] = new THREE.Quaternion();
      this.proc[n] = new THREE.Quaternion();
    }
  }

  /** A layer for `rig` (null until the player model, whose skeleton the clips are sampled on, has loaded). */
  static create(rig: Humanoid): ClipLayer | null {
    const r = playerClipRig();
    return r ? new ClipLayer(rig, r) : null;
  }

  has(name: string): boolean {
    return !!ClipLibrary.get(name);
  }

  /** The newest slot (the clip playing, or the one fading out last). */
  private get top(): Slot | null {
    return this.slots.length ? this.slots[this.slots.length - 1] : null;
  }

  /** The clip playing (not fading out), or null. */
  get name(): string | null {
    const s = this.top;
    return s && !s.out ? s.clip.name : null;
  }

  /** Seconds into the clip playing, last frame's time, and its length. */
  get time(): number {
    return this.top?.time ?? 0;
  }

  get duration(): number {
    return this.top?.clip.duration ?? 0;
  }

  /** The clip playing's extras (hit, limb, land, lie...). */
  get extras(): Record<string, unknown> {
    return (this.top?.clip.userData ?? {}) as Record<string, unknown>;
  }

  /** Whether the clip playing passed `t` (s into it) during the last update. */
  crossed(t: number): boolean {
    const s = this.top;
    if (!s || s.out) return false;
    return s.prev < t && s.time >= t;
  }

  /** Anything showing (playing or fading out). */
  get active(): boolean {
    return this.slots.length > 0;
  }

  /** A one-shot still under way, or a loop playing. */
  get playing(): boolean {
    const s = this.top;
    return !!s && !s.out;
  }

  /** Plays a clip (crossfading from whatever was playing). False when no such clip is loaded. */
  play(name: string, o: PlayOptions = {}): boolean {
    const clip = ClipLibrary.get(name);
    if (!clip) return false;
    const fadeIn = Math.max(1e-3, o.fadeIn ?? 0.12);
    for (const s of this.slots) {
      if (!s.out) {
        s.out = true;
        s.outRate = 1 / fadeIn;
      }
    }
    // At most two slots blend: anything older is let go at once.
    while (this.slots.length > 1) this.drop(this.slots[0]);
    const action = this.mixer.clipAction(clip);
    // The same clip again (a second jab): a fresh action, so the one fading out keeps its own time.
    const reuse = this.slots.some((s) => s.action === action);
    const act = reuse ? this.mixer.clipAction(clip.clone()) : action;
    act.enabled = true;
    act.play();
    act.setEffectiveWeight(0);
    const track = clip.tracks.find((t) => /hips\.position$/.test(t.name));
    this.slots.push({
      clip: act.getClip(), action: act, time: o.from ?? 0, prev: (o.from ?? 0) - 1e-4, rate: o.rate ?? 1, loop: !!o.loop,
      hold: o.hold ?? null, fadeIn, fadeOut: Math.max(1e-3, o.fadeOut ?? 0.2), mask: o.mask ?? 'full', w: 0, out: false, outRate: 5,
      // (createInterpolant is on every KeyframeTrack at runtime; three's typings leave it out.)
      hips: clip.userData?.root && track ? (track as unknown as { createInterpolant(): THREE.Interpolant }).createInterpolant() : null,
      travel: o.travel ?? 1,
    });
    return true;
  }

  /** Plays `name` as the clip now playing ends (at once if nothing is playing); null forgets it. */
  queue(name: string | null, o: PlayOptions = {}): void {
    this.next = name ? { name, o } : null;
    if (name && !this.playing) this.startNext();
  }

  private startNext(): void {
    const n = this.next;
    this.next = null;
    if (n) this.play(n.name, n.o);
  }

  /** A held clip (PlayOptions.hold) carries on to its end. */
  letGo(): void {
    const s = this.top;
    if (s) s.hold = null;
  }

  /** Fades everything out over `fade` seconds. */
  stop(fade = 0.2): void {
    for (const s of this.slots) {
      s.out = true;
      s.outRate = Math.max(s.outRate, 1 / Math.max(1e-3, fade));
    }
  }

  /** Clears at once (a character placed afresh). */
  clear(): void {
    this.next = null;
    while (this.slots.length) this.drop(this.slots[0]);
    this.motion.set(0, 0, 0);
    this.shown = 0;
  }

  /** Travel the root-motion clips made since the last call (character space, m), into `out`. */
  takeMotion(out: THREE.Vector3): THREE.Vector3 {
    out.copy(this.motion);
    this.motion.set(0, 0, 0);
    return out;
  }

  private drop(s: Slot): void {
    s.action.stop();
    this.mixer.uncacheAction(s.clip, this.armature);
    this.slots.splice(this.slots.indexOf(s), 1);
  }

  /** The clip's hips (x, z) at `t`, scaled to this character (root-motion clips). */
  private hipsAt(s: Slot, t: number, out: THREE.Vector3): THREE.Vector3 {
    const v = s.hips!.evaluate(THREE.MathUtils.clamp(t, 0, s.clip.duration)) as Float32Array;
    return out.set(v[0], 0, v[2]).multiplyScalar(this.hipScale);
  }

  /**
   * Advances by `dt` and lays the clips over the body at `weight` (times their fades). Returns the weight shown.
   * Call after whatever posed the body this frame.
   */
  update(dt: number, weight = 1): number {
    // The queued clip takes over as the one-shot playing nears its end (over its own fade-in).
    const top = this.top;
    if (this.next && (!top || top.out || (!top.loop && top.hold === null && top.clip.duration - top.time <= (this.next.o.fadeIn ?? 0.12) * top.rate))) this.startNext();
    if (!this.slots.length) {
      this.shown = 0;
      return 0;
    }
    // ---- advance each slot and its fade
    for (const s of [...this.slots]) {
      s.prev = s.time;
      const d = s.clip.duration;
      let t = s.time + dt * s.rate;
      if (s.hold !== null && t > s.hold && s.prev <= s.hold + 1e-4) t = Math.max(s.prev, s.hold);
      if (s.loop) {
        if (t >= d) {
          t %= d;
          s.prev -= d;
        }
      } else if (t >= d) {
        t = d;
        s.out = true;
        s.outRate = Math.max(s.outRate, 1 / s.fadeOut);
      }
      // Root motion: the travel since last frame (wrapped loops don't travel).
      if (s.hips && !s.loop && s.w > 0.01) {
        const a = this.hipsAt(s, Math.max(0, s.prev), _a);
        const b = this.hipsAt(s, t, _b);
        this.motion.addScaledVector(b.sub(a), Math.min(1, s.w * 1.5) * s.travel);
      }
      s.time = t;
      if (s.out) s.w -= dt * s.outRate;
      else {
        const fin = Math.min(1, (s.time + 1e-3) / s.fadeIn);
        const fout = s.loop || s.hold !== null ? 1 : Math.min(1, (d - s.time) / s.fadeOut + 0.001);
        s.w = Math.min(fin, fout, 1);
      }
      if (s.w <= 0) this.drop(s);
    }
    if (!this.slots.length) {
      this.shown = 0;
      return 0;
    }
    // ---- sample: the slots' weights normalised (any gap would show the bind pose), the total is the blend over the body
    let sum = 0;
    for (const s of this.slots) sum += Math.max(0, s.w);
    const total = THREE.MathUtils.clamp(sum, 0, 1) * THREE.MathUtils.clamp(weight, 0, 1);
    for (const s of this.slots) {
      s.action.time = Math.min(s.time, s.clip.duration - 1e-4);
      s.action.setEffectiveWeight(sum > 1e-5 ? Math.max(0, s.w) / sum : 0);
    }
    this.mixer.update(0);
    // Root-motion clips are drawn in place (where they started); the host moves the character instead.
    const hips = this.src.hips;
    for (const s of this.slots) {
      if (!s.hips || sum < 1e-5) continue;
      const k = Math.max(0, s.w) / sum;
      this.hipsAt(s, s.time, _a).sub(this.hipsAt(s, 0, _b)).divideScalar(this.hipScale);
      hips.position.x -= _a.x * k;
      hips.position.z -= _a.z * k;
    }
    this.armature.updateMatrixWorld(true);
    // A waist-up clip moves only the upper bones; with both kinds blending, each bone takes its share.
    let upperShare = 0;
    for (const s of this.slots) if (s.mask === 'upper') upperShare += Math.max(0, s.w);
    const lowerK = (sum > 1e-5 ? 1 - upperShare / sum : 1) * THREE.MathUtils.clamp(this.legs, 0, 1);
    // ---- lay the clip's world rotations over the procedural ones
    const bones = this.rig.bones;
    for (const name of BONE_NAMES) {
      const parent = BONE_PARENT[name];
      const bone = bones[name];
      const pw = this.proc[name].copy(bone.quaternion);
      if (parent) pw.premultiply(this.proc[parent]);
      const bw = this.world[name];
      const src = this.src[name];
      const k = total * (UPPER.has(name) ? THREE.MathUtils.clamp(this.upper, 0, 1) : lowerK);
      if (!src || name === 'root' || k <= 1e-4) bw.copy(pw);
      else {
        src.matrixWorld.decompose(_p, _q, _s);
        _q.multiply(this.unbind[name]);
        bw.copy(_w.copy(pw).slerp(_q, k));
        if (name === 'hips') bone.position.lerp(_p.multiplyScalar(this.hipScale), k);
      }
      bone.quaternion.copy(bw);
      if (parent) bone.quaternion.premultiply(_w.copy(this.world[parent]).invert());
    }
    this.rig.root.updateMatrixWorld(true);
    this.shown = total;
    return total;
  }
}
