// A friendly standing or walking character (campus students and staff, forest
// locals). Uses the shared procedural humanoid and IK gait. Standing people turn
// to face the player and look at them when they come close; otherwise they glance
// around now and then.
//
// Struck (Campus Quest): a light blow makes them flinch and stagger back, then glare. A heavy one
// (or a vehicle) knocks them off their feet: they turn to the blow, go over backwards like a felled
// tree (accelerating, arms thrown up), land with a bounce, lie sprawled a moment, push up through
// a crouch, glare, and walk back to where they were. A vehicle coming straight at them gets a
// jump aside. The slide and the jump only move the drawn body (an offset from `pos`), so a story
// character's spot and a walker's path never change.
//
// Fighting (Campus Quest's brawl.ts drives it through `fight`): a fighter steps and circles where the fight AI says,
// faces whoever it fights, and wears the fight clips (a guard, punches, blocks, dodges, hit reactions) on a clip
// layer over the procedural body. A knockdown can go with a captured fall (`fallWith`): the clip plays until the body
// meets the ground, then it goes limp (the ragdoll carries on with the fall's own speed) and gets up with a get-up
// that suits how it lies. People watching a fight (`watch`) face it and cheer, film it or cower.

import * as THREE from 'three';
import type { Humanoid, Outfit } from './humanoid.ts';
import { createCharacter } from './playerModel.ts';
import { Animator, type HandTargets } from './animator.ts';
import { Ragdoll, type RagdollHost } from './ragdoll.ts';
import { ClipLayer, ClipLibrary } from './clipLayer.ts';
import { HitFlinch, PoseBlend, limbChain, reachLimb } from './impactPose.ts';
import type { BoneName } from './humanoid.ts';
import type { PhysicsWorld } from '../physics/physics.ts';
import { range } from '../world/rng.ts';
import type { Mood } from './face.ts';

/** Anything with a ground height (campus ground, forest terrain). */
export interface Ground {
  heightAt(x: number, z: number): number;
}

/** Walking route: a polyline of [x, z] points. */
export type RoutePt = [number, number];

/** What knocked someone down (the host picks the sound and what they say). */
export type DownCause = 'scale' | 'vehicle' | 'shot' | 'blast';

/** Going over (s), the bounce on landing (s), and getting up (s). */
const FALL = 0.42;
const BOUNCE = 0.18;
const RISE = 0.8;
/** How far back they go (rad from upright): flat on their back, head just off the ground. */
const TILT = 1.45;
/** The jump aside from a vehicle (s, m). */
const DODGE = 0.42;
const DODGE_DIST = 1.9;
/** Walking back to their spot (m/s). */
const BACK_SPEED = 1.25;

const ZERO = new THREE.Vector3();
const _dv = new THREE.Vector3();
const _bq = new THREE.Quaternion();

/** A pair of wrist targets (character space: +X left, +Z forward, origin at the feet). */
function handsPair(lx: number, y: number, z: number, dir: [number, number, number], thumb: [number, number, number]): [THREE.Vector3, THREE.Vector3, THREE.Vector3] {
  return [new THREE.Vector3(lx, y, z), new THREE.Vector3(...dir).normalize(), new THREE.Vector3(...thumb).normalize()];
}
/** Arm poses of a fall: hanging, thrown up and forward, sprawled out on the ground, pushing up on the knees, guarding the face. */
const ARMS = {
  hang: handsPair(0.22, 0.86, 0.06, [0, -1, 0.1], [0, 0, 1]),
  flail: handsPair(0.36, 1.58, 0.32, [0.35, 0.55, 0.75], [0, 1, -0.2]),
  sprawl: handsPair(0.62, 1.3, 0.02, [0.95, 0.1, 0.1], [0, 0, 1]),
  knees: handsPair(0.2, 0.62, 0.32, [0.1, -0.6, 0.8], [-0.4, 0, 0.9]),
  guard: handsPair(0.16, 1.5, 0.3, [-0.3, 0.7, 0.5], [0, 0, 1]),
  // Sitting: hands resting on the thighs, and one up in front as they talk.
  lap: handsPair(0.15, 0.66, 0.3, [0.05, -0.35, 1], [-0.8, 0.4, 0.2]),
  talk: handsPair(0.2, 0.93, 0.36, [-0.2, 0.35, 1], [0.3, 1, 0]),
  // Cheering: both fists up over the head.
  cheer: handsPair(0.3, 1.92, 0.14, [0.15, 1, 0.15], [0, 0, 1]),
  // Acting in a story scene (Person.direct), each written for the left hand (the right is its mirror):
  // pointing ahead, arms folded, a hand on the hip, typing at a desk, holding a paper up to read, a radio at the
  // ear, a hand at the chin, and a palm turned up as they explain.
  point: handsPair(0.24, 1.42, 0.55, [0.05, 0.12, 1], [0, 1, 0]),
  crossed: handsPair(-0.1, 1.2, 0.22, [-1, 0.05, 0.05], [0, 1, 0]),
  hips: handsPair(0.26, 1.0, -0.02, [-0.4, -0.7, -0.3], [0, 0, -1]),
  type: handsPair(0.16, 0.8, 0.45, [0, -0.25, 1], [-1, 0, 0]),
  hold: handsPair(0.13, 1.12, 0.32, [-0.35, 0.45, 0.8], [0, 1, 0]),
  phone: handsPair(0.1, 1.6, 0.06, [-0.2, 1, 0.1], [0, 0, 1]),
  think: handsPair(0.04, 1.45, 0.2, [-0.2, 1, 0.2], [0, 0, 1]),
  open: handsPair(0.3, 1.05, 0.38, [0.3, 0.2, 1], [0, 1, 0]),
};

/** What a hand does in a story scene (Person.direct). */
export type Gesture = 'hang' | 'talk' | 'point' | 'crossed' | 'hips' | 'type' | 'hold' | 'phone' | 'think' | 'open';

/** What the fight AI (campus/brawl.ts) wants of a fighter this frame. */
export interface FightState {
  /** Where they step (world, m/s). */
  move: THREE.Vector3;
  /** The way they face (rad, as `facing`), and how quickly they turn to it (1/s). */
  face: number;
  turnRate: number;
  /** Where they look (world), or null. */
  look: THREE.Vector3 | null;
  /** How much of the clips the legs take (0 while stepping, 1 standing or kicking). */
  legs: number;
  /** A blow's fist or foot reaching for where it lands (world), `w` of the way (0..1), or null. */
  reach: { limb: BoneName; at: THREE.Vector3; w: number } | null;
}

/**
 * Stage directions for a story scene (campus/scenes.ts): where they look, which way they face, what each hand
 * does, and how much they are talking (0..1: nods and hand beats; the scene drives it from the voice's loudness).
 * Anything left out keeps their own behaviour; `direct(null)` gives them back to it.
 */
export interface Direction {
  look?: THREE.Vector3 | null;
  face?: number | null;
  left?: Gesture;
  right?: Gesture;
  talking?: number;
  /** The face's mood (a model with face shape keys: Sumit's); null or left out: neutral. */
  mood?: Mood | null;
}
type ArmPose = keyof typeof ARMS;

export class Person {
  readonly rig: Humanoid;
  readonly anim: Animator;
  readonly pos = new THREE.Vector3();
  readonly vel = new THREE.Vector3();
  facing: number;
  private homeFacing: number;
  /** Optional walking route (polyline) and progress. */
  route: RoutePt[] | null = null;
  private seg = 0;
  private t = 0;
  private dir = 1;
  private speed = range(Math.random, 1.1, 1.45);
  private pause = 0;
  /** Idle glance target (around the group) and time until the next glance. */
  private glance = new THREE.Vector3();
  private glanceT = Math.random() * 3;
  private hasGlance = false;
  readonly name: string;
  /**
   * Not in the world (Campus Quest: a story character outside the missions they belong to). Never drawn, never
   * updated; everything that reacts to people skips anyone not visible.
   */
  hidden = false;

  /** Host hooks (Campus Quest's main): the thump and dust as someone lands, a word once they are up, a shout as they jump aside. */
  static onLand: ((p: Person, at: THREE.Vector3, cause: DownCause, force: number) => void) | null = null;
  static onUp: ((p: Person, cause: DownCause) => void) | null = null;
  static onDodge: ((p: Person) => void) | null = null;
  /**
   * Where ragdolls live (Campus Quest sets it): with it, someone knocked down goes limp and falls as a body would
   * (ragdoll.ts) before getting up; without it (or with too many down at once) the drawn fall stands in.
   */
  static ragdolls: RagdollHost | null = null;
  /**
   * Free distance from (x, y, z) along the level direction (dx, dz), up to `max` (Campus Quest: a ray at waist height
   * against walls, fences and trees). Running from gunfire, jumping clear and sliding in a fall go no further than
   * this, so nobody passes through a wall. Without it, the way is taken to be clear.
   */
  static probe: ((x: number, y: number, z: number, dx: number, dz: number, max: number) => number) | null = null;
  /** What people keep clear of (the player on foot, Kalki): circles on the ground, set by the host every frame. */
  static obstacles: { x: number; z: number; r: number }[] = [];
  /** Stepping aside round an obstacle (drawn only, like `offset`); eases back to nothing once the way is clear. */
  private avoid = new THREE.Vector3();
  private static live = 0;
  private static readonly MAX_RAGDOLLS = 8;
  private rd: Ragdoll | null = null;
  /** 1 lying on the back, -1 face down (the get-up tips the other way). */
  private tiltSign = 1;
  /** The last ragdoll pose, blended out into the get-up. */
  private blendFrom: { q: THREE.Quaternion[]; hips: THREE.Vector3 } | null = null;
  private blendT = 1;
  private bones: THREE.Bone[] = [];
  /** Clips laid over the body (getting up, flinching, fighting, cheering); made once the player model has loaded. */
  private clip: ClipLayer | null = null;
  /** Getting up with a clip (instead of the drawn rise). */
  private clipRise = false;

  /** The clip layer (null until the player model, which the clips are sampled on, has loaded). */
  clips(): ClipLayer | null {
    this.clip ??= ClipLayer.create(this.rig);
    return this.clip;
  }

  /** In a fight: set by campus/brawl.ts every frame it drives them (null: their own behaviour). */
  fight: FightState | null = null;
  /** Watching something (a fight): where, and the clip they play (null: not watching). */
  private watchAt: THREE.Vector3 | null = null;
  /** Hurt from a beating (s left): a hunched idle and an injured walk. */
  hurtT = 0;
  /** A captured fall under way (`fallWith`): when it lands (s into it), and the body's points a frame ago. */
  private fallClip: { name: string; land: number } | null = null;
  private fallPts: THREE.Vector3[] | null = null;
  private fallDt = 0;
  private motionV = new THREE.Vector3();
  /** Footwork in a fight: side steps and backing off on the legs (a layer of its own, under the guard). */
  private legLayer: ClipLayer | null = null;
  /** Bones knocked round by blows, springing back (impactPose.ts). */
  private flinchFx: HitFlinch | null = null;
  /** Lying as the ragdoll left them, eased into a get-up's first frame. */
  private riseBlend: PoseBlend | null = null;
  /** Hurting from a blow (s left): a face with shape keys grimaces. */
  painT = 0;

  /** A blow landing at `at` (world) along `dir` (unit), `strength` 1 (a jab) to 3: the bones near it are knocked round. */
  punch(at: THREE.Vector3, dir: THREE.Vector3, strength: number): void {
    if (this.hidden || this.rd) return;
    (this.flinchFx ??= new HitFlinch()).hit(this.rig, at, dir, strength);
    this.painT = 0.9 + strength * 0.25;
  }

  /** The knocked bones, over whatever posed the body this frame. */
  private flinchBones(dt: number): void {
    if (this.flinchFx?.active) this.flinchFx.apply(this.rig, dt);
  }

  constructor(scene: THREE.Scene, outfit: Outfit, ground: Ground, physics: PhysicsWorld, x: number, z: number, facing: number, name = '') {
    this.rig = createCharacter(outfit);
    scene.add(this.rig.root);
    // Feet follow the terrain only: a physics ray would hit the person's own collision
    // cylinder (hosts have one) and plant the feet on top of it.
    void physics;
    this.anim = new Animator(this.rig, (gx: number, gz: number) => ground.heightAt(gx, gz));
    this.pos.set(x, ground.heightAt(x, z), z);
    this.facing = facing;
    this.homeFacing = facing;
    this.name = name;
    this.anim.reset(this.pos, facing);
    this.ground = ground;
  }

  private ground: Ground;

  private oneWay = false;

  /** Cheering (a crowd at a race): seconds left, the beat, and what they cheer at. */
  private cheerT = 0;
  private cheerPh = 0;
  private cheerAt = new THREE.Vector3();
  private cheering = false;

  /** Cheers for `seconds` (fists pumping over the head, a bounce), looking at `at` (a passing racer). */
  cheer(seconds: number, at: THREE.Vector3): void {
    if (this.cheerT <= 0) this.cheerPh = Math.random() * 2;
    this.cheerT = Math.max(this.cheerT, seconds);
    this.cheerAt.copy(at);
    this.cheering = true;
  }

  /** Runs to (x, z) at `speed` m/s in a straight line, then stands there. */
  runTo(x: number, z: number, speed: number): void {
    this.route = [[this.pos.x, this.pos.z], [x, z]];
    this.seg = 0;
    this.t = 0;
    this.dir = 1;
    this.pause = 0;
    this.speed = speed;
    this.oneWay = true;
  }

  /** Walks `route` once at `speed` m/s, then stands at its end. */
  walkOnce(route: RoutePt[], speed: number): void {
    this.runTo(0, 0, speed);
    this.route = route;
  }

  private look = new THREE.Vector3();

  place(x: number, z: number, facing: number): void {
    this.route = null;
    this.oneWay = false;
    this.seat = null;
    this.sitK = 0;
    this.pos.set(x, this.ground.heightAt(x, z), z);
    this.facing = facing;
    this.homeFacing = facing;
    this.settle();
    this.anim.reset(this.pos, facing);
  }

  private wasFar = false;
  /** Struck (Campus Quest's T-scale): the flinch (0..1), the stumble, and how long they glare back. */
  private flinch = 0;
  private stumble = new THREE.Vector3();
  private glareT = 0;
  private glare = new THREE.Vector3();
  /** Something caught their eye (notice()): seconds left looking and where. */
  private noticeT = 0;
  private noticeAt = new THREE.Vector3();

  /** Knocked down: seconds in (-1: on their feet), why, how hard, how long they lie there. */
  private downT = -1;
  private cause: DownCause = 'scale';
  private force = 1;
  private lieFor = 1.2;
  /** The way they go over (unit, level), how fast they slide that way, how high a vehicle throws them. */
  private fallDir = new THREE.Vector3();
  private slideV = 0;
  private airH = 0;
  private landed = false;
  /** Where the body is drawn relative to `pos` (the slide, the jump aside); it walks back to 0. */
  private offset = new THREE.Vector3();
  private offset0 = new THREE.Vector3();
  private returning = false;
  /** Jumping aside: seconds in (-1: not), from and to (offsets). */
  private dodgeT = -1;
  private dodgeTo = new THREE.Vector3();
  private vis = new THREE.Vector3();
  private land = new THREE.Vector3();
  private euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private hands: HandTargets = {
    left: { pos: new THREE.Vector3(), dir: new THREE.Vector3(), thumb: new THREE.Vector3() },
    right: { pos: new THREE.Vector3(), dir: new THREE.Vector3(), thumb: new THREE.Vector3() },
    leftPole: new THREE.Vector3(1, -0.4, -0.5),
    rightPole: new THREE.Vector3(-1, -0.4, -0.5),
  };
  private torsoT = { yaw: 0, pitch: 0, roll: 0 };

  /** Sat on a bench: the character origin there (the ground under the hips) and the way they face. Null: on their feet. */
  private seat: { at: THREE.Vector3; facing: number } | null = null;
  /** 0 standing at `pos` (the bench's front edge) .. 1 sat down. */
  private sitK = 0;
  /** Who they sit and talk with: they look at them, and now and then talk with a hand. */
  friends: Person[] = [];
  private talkT = 0;
  private talkK = 0;
  private readonly sitFeet = { y: 0.11, z: 0.5 };
  private headV = new THREE.Vector3();

  /**
   * Sits on a bench: the character origin at (x, y, z), the ground under the hips (the sit pose
   * puts the pelvis 0.53 m over it), facing `facing`. Whatever gets them up (a blow, a vehicle),
   * they go from the seat, come back to stand at its front edge (`pos`), and sit down again.
   */
  sit(x: number, y: number, z: number, facing: number): void {
    this.place(x + Math.sin(facing) * 0.62, z + Math.cos(facing) * 0.62, facing);
    this.seat = { at: new THREE.Vector3(x, y, z), facing };
    this.sitK = 1;
    this.anim.reset(this.seat.at, facing);
  }

  /** A story scene's directions (null: their own behaviour), and the time they have been followed (for the beats). */
  private stage: Direction | null = null;
  private stageT = 0;
  private stageLook = new THREE.Vector3();
  /** Hands easing between poses: 0 hanging, 1 the gesture, per hand. */
  private stageK = [0, 0];
  private stageFrom: [Gesture, Gesture] = ['hang', 'hang'];

  /** Follow a scene's directions (see Direction), or with null go back to their own behaviour. */
  direct(d: Direction | null): void {
    if (!d) {
      this.stage = null;
      return;
    }
    if (!this.stage) this.stageT = 0;
    this.stage = { ...this.stage, ...d };
  }

  /** Being directed by a scene. */
  get directed(): boolean {
    return this.stage !== null;
  }

  /** Sitting on a seat (sit()). */
  get seated(): boolean {
    return this.seat !== null;
  }

  /** Both wrists for a scene: each hand from hanging toward its gesture, with talking beats on a free hand. */
  private stageHands(dt: number): HandTargets {
    const st = this.stage!;
    const want: [Gesture, Gesture] = [st.left ?? 'hang', st.right ?? 'hang'];
    const talk = THREE.MathUtils.clamp(st.talking ?? 0, 0, 1);
    for (let i = 0; i < 2; i += 1) {
      if (want[i] !== this.stageFrom[i]) {
        // A new gesture: through hanging, so the hand never crosses the body in a straight line.
        this.stageK[i] = Math.max(0, this.stageK[i] - dt * 4);
        if (this.stageK[i] <= 0) this.stageFrom[i] = want[i];
      } else this.stageK[i] = Math.min(1, this.stageK[i] + dt * 2.6);
    }
    const hand = (side: 0 | 1, out: { pos: THREE.Vector3; dir: THREE.Vector3; thumb: THREE.Vector3 }) => {
      const g = this.stageFrom[side];
      const H = ARMS.hang;
      let P = ARMS[g === 'hang' ? 'hang' : g];
      let k = smooth(this.stageK[side]);
      // Talking: a free hand (hanging or loosely "talk") beats between hanging and an open palm.
      if ((g === 'hang' || g === 'talk') && talk > 0.05) {
        P = ARMS.open;
        const beat = 0.5 + 0.5 * Math.sin(this.stageT * 2.3 + side * 2.1);
        k = Math.max(k * (g === 'talk' ? 1 : 0), talk * (0.35 + 0.5 * beat) * (side ? 1 : 0.7));
      }
      out.pos.lerpVectors(H[0], P[0], k);
      out.dir.lerpVectors(H[1], P[1], k).normalize();
      out.thumb.lerpVectors(H[2], P[2], k).normalize();
      if (side === 1) {
        out.pos.x = -out.pos.x;
        out.dir.x = -out.dir.x;
        out.thumb.x = -out.thumb.x;
      }
    };
    hand(0, this.hands.left!);
    hand(1, this.hands.right!);
    return this.hands;
  }

  /** Where a directed person looks: their target, nodding a little as they talk. */
  private stageLookAt(): THREE.Vector3 | null {
    const st = this.stage!;
    if (!st.look) return null;
    const talk = st.talking ?? 0;
    return this.stageLook.copy(st.look).setY(st.look.y + Math.sin(this.stageT * 6.5) * 0.04 * talk);
  }

  /** Their head, where someone talking to them looks. */
  get head(): THREE.Vector3 {
    const at = this.drawnPos;
    return this.headV.set(at.x, at.y + 1.55 - (this.seat ? 0.37 * this.sitK : 0), at.z);
  }

  /** Off their feet or getting up (or jumping clear of a vehicle). */
  get down(): boolean {
    return this.downT >= 0;
  }

  /** Doing something that a new reaction shouldn't cut into (falling, lying, getting up, jumping aside, fleeing). */
  get busy(): boolean {
    return this.downT >= 0 || this.dodgeT >= 0 || this.fleeT >= 0;
  }

  /** Fleeing gunfire: seconds in (-1: not), how long the run takes, then how long they crouch with their head covered. */
  private fleeT = -1;
  private fleeDur = 1;
  private cowerFor = 3;
  private fleeTo = new THREE.Vector3();
  private fleeVel = new THREE.Vector3();

  /**
   * Gunfire from (x, z): they run from it (a sprint of 7 to 12 m, straight away from the shooter), drop into a crouch
   * with their hands over their head, wait a few seconds, then walk back to where they were.
   */
  scare(fromX: number, fromZ: number): void {
    if (this.busy) return;
    this.leaveSeat();
    this.foldAvoid();
    const at = this.drawnPos;
    let dx = at.x - fromX;
    let dz = at.z - fromZ;
    const l = Math.hypot(dx, dz) || 1;
    // Away, a little to one side (people scatter, not file off in a line); if a wall is that way, the clearest way
    // more or less away, and no further than a step short of whatever is there (nowhere to run: they just duck).
    const away = Math.atan2(dx / l, dz / l) + (Math.random() - 0.5) * 0.9;
    let want = 7 + Math.random() * 5;
    let a = away;
    let free = -1;
    for (const turn of [0, 0.5, -0.5, 1, -1, 1.6, -1.6]) {
      const c = this.clearance(Math.sin(away + turn), Math.cos(away + turn), want + 0.8);
      if (c > free) {
        free = c;
        a = away + turn;
      }
      if (c >= want + 0.8) break;
    }
    want = Math.min(want, free - 0.8);
    if (want < 1.5) want = 0;
    dx = Math.sin(a);
    dz = Math.cos(a);
    const dist = Math.max(0.01, want);
    this.offset0.copy(this.offset);
    this.fleeTo.set(dx * dist, 0, dz * dist).add(this.offset);
    this.fleeVel.set(dx, 0, dz).multiplyScalar(4.6 + Math.random() * 0.8);
    this.fleeDur = want > 0 ? dist / this.fleeVel.length() : 0.01;
    this.cowerFor = 2.5 + Math.random() * 2.5;
    this.fleeT = 0;
    this.returning = false;
    this.stumble.set(0, 0, 0);
    this.facing = a;
    this.glare.set(fromX, this.pos.y + 1.4, fromZ);
    if (this.route) this.pause = Math.max(this.pause, this.fleeDur + this.cowerFor + 1);
  }

  /** Into a fight: brawl.ts sets `fight` every frame from now until `leaveFight`. */
  enterFight(): void {
    this.leaveSeat();
    this.foldAvoid();
    this.stumble.set(0, 0, 0);
    this.cheering = false;
    this.watchAt = null;
    this.returning = false;
    this.glareT = 0;
    if (this.route) this.pause = 1e9;
  }

  /** Out of the fight: back to their own behaviour, walking back to their spot. */
  leaveFight(): void {
    this.fight = null;
    if (this.route) this.pause = 1 + Math.random();
    this.returning = this.offset.lengthSq() > 0.04;
    this.clip?.queue(null);
    if (this.downT < 0) this.clip?.stop(0.35);
  }

  /**
   * Watching something (a fight) at `at`: they turn to face it and look at it, walkers stop, and they play `clip`
   * (a loop: cheering, clapping, filming on a phone, cowering). Null stops watching.
   */
  watch(at: THREE.Vector3 | null, clip: string | null = null): void {
    if (!at) {
      if (this.watchAt) {
        this.watchAt = null;
        this.clip?.queue(null);
        if (!this.fight && this.downT < 0) this.clip?.stop(0.45);
        if (this.route) this.pause = Math.min(this.pause, 0.4 + Math.random());
      }
      return;
    }
    if (this.hidden || this.busy || this.fight || this.stage) return;
    if (this.seat) {
      // Sat down: a look from the bench.
      this.notice(at, 2);
      return;
    }
    this.watchAt = (this.watchAt ?? new THREE.Vector3()).copy(at);
    if (this.route) this.pause = Math.max(this.pause, 2);
    const L = this.clips();
    if (clip && L && L.name !== clip) L.play(clip, { loop: true, fadeIn: 0.45 });
  }

  /** Watching a fight (or anything) right now. */
  get watching(): boolean {
    return this.watchAt !== null;
  }

  /**
   * Knocked down with a captured fall (campus/brawl.ts): clip `name` plays over the body from `from` seconds in, facing
   * `facing` as it starts, until it lands; then the body goes limp and carries on with the fall's own speed, lies
   * still, and gets up (a get-up that suits how it lies). False (nothing done) when the clip isn't loaded or no
   * ragdoll is free: the caller falls back to knockDown.
   */
  fallWith(name: string, facing: number, fromX: number, fromZ: number, o: { cause?: DownCause; force?: number; from?: number; rate?: number; travel?: number } = {}): boolean {
    const L = this.clips();
    if (!L || !L.has(name) || !Person.ragdolls || Person.live >= Person.MAX_RAGDOLLS || !this.rig.root.visible) return false;
    if (this.downT >= 0 || this.rd) return false;
    this.leaveSeat();
    this.foldAvoid();
    this.downT = 0;
    this.cause = o.cause ?? 'scale';
    this.force = o.force ?? 3;
    this.facing = facing;
    this.fleeT = -1;
    this.dodgeT = -1;
    this.returning = false;
    this.stumble.set(0, 0, 0);
    this.flinch = 1;
    this.glareT = 0;
    this.landed = false;
    this.tiltSign = 1;
    this.blendFrom = null;
    this.watchAt = null;
    this.glare.set(fromX, this.pos.y + 1.55, fromZ);
    if (this.route) this.pause = Math.max(this.pause, 0.5);
    L.queue(null);
    L.legs = 1;
    // A fall clip's own travel (a knockback flies three metres) is more than a blow on campus throws anyone.
    L.play(name, { fadeIn: 0.07, from: o.from ?? 0, rate: o.rate ?? 1, travel: o.travel ?? 0.3 });
    const clip = ClipLibrary.get(name)!;
    const land = (clip.userData?.land as number | undefined) ?? clip.duration * 0.6;
    this.fallClip = { name, land: Math.max((o.from ?? 0) + 0.12, land - 0.06) };
    this.fallPts = null;
    this.lieFor = this.hurtT > 0 ? 2 + Math.random() : 0.8 + Math.random() * 0.8;
    return true;
  }

  /** Travel from the clips (a dodge, a stagger, a fall) and `move` (m/s, world) this frame, short of walls. */
  private applyMotion(move: THREE.Vector3 | null, dt: number): void {
    const m = this.clip ? this.clip.takeMotion(this.motionV) : this.motionV.set(0, 0, 0);
    const c = Math.cos(this.facing);
    const s = Math.sin(this.facing);
    let wx = m.x * c + m.z * s;
    let wz = -m.x * s + m.z * c;
    if (move) {
      wx += move.x * dt;
      wz += move.z * dt;
    }
    const len = Math.hypot(wx, wz);
    if (len < 1e-5) return;
    const free = this.clearance(wx / len, wz / len, len + 0.35) - 0.35;
    const k = THREE.MathUtils.clamp(free / len, 0, 1);
    this.offset.x += wx * k;
    this.offset.z += wz * k;
  }

  /** In a fight: stepping and turning where the fight AI says, the fight clips over the body. */
  private updateFight(dt: number): void {
    const f = this.fight!;
    this.applyMotion(f.move, dt);
    this.facing += angleDiff(this.facing, f.face) * (1 - Math.exp(-f.turnRate * dt));
    const at = this.drawnPos;
    at.y = this.ground.heightAt(at.x, at.z);
    this.flinch = Math.max(0, this.flinch - dt * 2.2);
    this.anim.update(dt, {
      pos: at, vel: f.move, facing: this.facing, grounded: true, crouch: 0.06, sprint: f.move.lengthSq() > 12,
      aimPitch: 0, aimAmount: 0, lookAt: f.look, hands: null, pose: 'normal', flinch: this.flinch, torso: null,
    });
    // Footwork: stepping sideways or backing off on the clips' legs (forward, the gait's own walk).
    const sp = Math.hypot(f.move.x, f.move.z);
    let step: string | null = null;
    if (sp > 0.35 && ClipLibrary.ready('fight')) {
      const c = Math.cos(this.facing);
      const s = Math.sin(this.facing);
      const fwd = (f.move.x * s + f.move.z * c) / sp;
      // The character's left is (cos, -sin) of its facing (its +x).
      const left = (f.move.x * c - f.move.z * s) / sp;
      step = fwd < -0.55 ? 'WalkBack' : left > 0.6 ? 'StrafeL' : left < -0.6 ? 'StrafeR' : null;
    }
    const LL = step || this.legLayer?.active ? (this.legLayer ??= ClipLayer.create(this.rig)) : null;
    if (LL) {
      LL.upper = 0;
      if (step && LL.name !== step) LL.play(step, { loop: true, fadeIn: 0.2 });
      else if (!step && LL.playing) LL.stop(0.2);
      // (The clips step about a metre a cycle.)
      if (step) LL.update(dt * THREE.MathUtils.clamp(sp / 1.0, 0.7, 1.5), 1);
      else LL.update(dt, 1);
    }
    const L = this.clip;
    if (L) {
      L.legs = THREE.MathUtils.damp(L.legs, f.legs, 10, dt);
      L.update(dt, 1);
    }
    // The blow's fist (or foot) onto the face or body it is thrown at, around its impact frame.
    if (f.reach && f.reach.w > 1e-3) reachLimb(this.rig, limbChain(f.reach.limb), f.reach.at, f.reach.w);
    this.flinchBones(dt);
  }

  /** The body going limp mid-fall: the ragdoll takes it from the pose it is in, moving as it was (`before`, dt ago). */
  private goLimpFrom(before: THREE.Vector3[] | null, dt: number): void {
    const rd = new Ragdoll(this.rig, Person.ragdolls!);
    this.rd = rd;
    Person.live += 1;
    // The clip's speed carries on (the body still falling), damped a little: a blow throws nobody far.
    if (before) rd.carry(before, dt, 0.6);
    rd.onImpact = (at, sp) => Person.onLand?.(this, at, this.cause, Math.max(this.force * 0.6, sp));
    this.landed = true;
    this.clip?.clear();
    this.legLayer?.clear();
    this.flinchFx?.clear();
  }

  /** A get-up for the way they lie: on the back, the captured ones; face down, the one from the front (if loaded). */
  private pickGetUp(): string | null {
    const L = this.clips();
    if (!L) return null;
    if (this.tiltSign > 0) {
      const list = ['GetUp', 'GetUpRoll'].filter((n) => L.has(n));
      return list.length ? list[Math.floor(Math.random() * list.length)] : null;
    }
    return L.has('GetUpFront') ? 'GetUpFront' : null;
  }

  /**
   * Starts getting up with clip `name`, placed so its lying start matches the body on the ground: the clip's head
   * direction onto the body's, its pelvis onto the body's (from the clip's extras; the player model's GetUp starts with
   * the pelvis at its origin and the head behind).
   */
  private startGetUp(name: string): void {
    this.clipRise = true;
    // The body as it lies (the ragdoll's pose, held), eased out of into the get-up's first frame.
    (this.riseBlend ??= new PoseBlend()).capture(this.rig, 0.45);
    const clip = ClipLibrary.get(name)!;
    const ex = (clip.userData ?? {}) as { fromHead?: [number, number]; fromPelvis?: [number, number] };
    // The lying body: head direction (world) and pelvis, a body's length from the origin toward the head.
    const hx = this.tiltSign > 0 ? -Math.sin(this.facing) : Math.sin(this.facing);
    const hz = this.tiltSign > 0 ? -Math.cos(this.facing) : Math.cos(this.facing);
    const pelX = this.pos.x + this.offset.x + hx * 0.94;
    const pelZ = this.pos.z + this.offset.z + hz * 0.94;
    if (!ex.fromHead) {
      this.offset.x += hx * 0.94;
      this.offset.z += hz * 0.94;
    } else {
      const F = Math.atan2(hx, hz) - Math.atan2(ex.fromHead[0], ex.fromHead[1]);
      const pel = ex.fromPelvis ?? [0, 0];
      const c = Math.cos(F);
      const s = Math.sin(F);
      this.facing = F;
      this.offset.x = pelX - (pel[0] * c + pel[1] * s) - this.pos.x;
      this.offset.z = pelZ - (-pel[0] * s + pel[1] * c) - this.pos.z;
    }
    const L = this.clip!;
    L.queue(null);
    L.legs = 1;
    // The captured get-up from the front is unhurried; a little quicker reads better in a fight.
    L.play(name, { fadeIn: 0.001, fadeOut: 0.25, rate: name === 'GetUpFront' ? 1.4 : 1 });
  }

  /** Where the body is drawn (`pos` plus the slide or jump aside; on the seat when sat). */
  get drawnPos(): THREE.Vector3 {
    if (this.seat && this.sitK > 0 && !this.busy) return this.vis.lerpVectors(this.pos, this.seat.at, smooth(this.sitK));
    return this.vis.copy(this.pos).add(this.offset).add(this.avoid);
  }

  /** Free distance from where the body is drawn along (dx, dz) (unit), up to `max`. */
  private clearance(dx: number, dz: number, max: number): number {
    if (!Person.probe) return max;
    const at = this.drawnPos;
    return Person.probe(at.x, at.y, at.z, dx, dz, max);
  }

  /** Whatever the body was stepping round becomes part of where it is drawn (a new reaction starts from there). */
  private foldAvoid(): void {
    this.offset.add(this.avoid);
    this.avoid.set(0, 0, 0);
  }

  /**
   * Keeping clear of the player and Kalki: pushed out to arm's length of them, a walker heading into one steps round
   * it to the side it is already on, and waits a moment when it is right in the way.
   */
  private steer(dt: number): void {
    let wx = 0;
    let wz = 0;
    const px = this.pos.x + this.offset.x;
    const pz = this.pos.z + this.offset.z;
    const vl = Math.hypot(this.vel.x, this.vel.z);
    for (const o of Person.obstacles) {
      const rx = px - o.x;
      const rz = pz - o.z;
      const d = Math.hypot(rx, rz);
      const keep = o.r + 0.35;
      if (d > keep + 1.2 || d < 1e-4) continue;
      const need = keep + 0.15 - d;
      if (need > 0) {
        wx += (rx / d) * need;
        wz += (rz / d) * need;
      }
      if (this.route && vl > 0.1) {
        const ahead = -(rx * this.vel.x + rz * this.vel.z) / (d * vl);
        if (ahead > 0.3) {
          const sx = -this.vel.z / vl;
          const sz = this.vel.x / vl;
          const side = Math.sign(rx * sx + rz * sz) || 1;
          const lat = (keep + 0.3) * ahead * 0.7;
          wx += sx * side * lat;
          wz += sz * side * lat;
          if (ahead > 0.85 && d < keep + 0.5) this.pause = Math.max(this.pause, 0.5);
        }
      }
    }
    const k = 1 - Math.exp(-6 * dt);
    this.avoid.x += (wx - this.avoid.x) * k;
    this.avoid.z += (wz - this.avoid.z) * k;
  }

  /**
   * Something caught their eye at `at` (world: someone vaulting a bench nearby, a hard landing, a thump against a
   * wall): the head turns to it for `seconds`, a little late, as people's do. Walkers keep walking; nothing changes
   * while they are down, dodging or fleeing.
   */
  notice(at: THREE.Vector3, seconds = 1.5): void {
    if (this.hidden || this.downT >= 0 || this.dodgeT >= 0) return;
    this.noticeAt.copy(at);
    this.noticeT = Math.max(this.noticeT, seconds);
  }

  /**
   * Hit from (x, z): a light blow (power 1) makes them flinch, stumble back a step (standing
   * people; walkers stop where they are), then turn on whoever did it and glare. A heavy one
   * (power 2) knocks them down, along the blow (`dirX`, `dirZ`) when it is given.
   */
  hit(fromX: number, fromZ: number, power: number, dirX?: number, dirZ?: number): void {
    const dx = this.pos.x + this.offset.x - fromX;
    const dz = this.pos.z + this.offset.z - fromZ;
    const l = Math.hypot(dx, dz) || 1;
    if (power >= 2) {
      this.knockDown(dirX ?? dx / l, dirZ ?? dz / l, 2.6 + 0.4 * power, 'scale', fromX, fromZ);
      return;
    }
    if (this.busy) return;
    this.flinch = 1;
    // The blow itself, captured: a jolt to the chest or a snap of the head.
    if (!this.seat) this.clips()?.play(Math.random() < 0.5 ? 'HitChest' : 'HitHead', { fadeIn: 0.04, fadeOut: 0.18 });
    // Sat down: a start where they sit, then the glare.
    if (this.seat) this.talkT = 0;
    else if (!this.route) this.stumble.set(dx / l, 0, dz / l).multiplyScalar(1.1 + 0.6 * power);
    else this.pause = Math.max(this.pause, 2.2);
    this.glareT = 2.6;
    this.glare.set(fromX, this.pos.y + 1.55, fromZ);
  }

  /**
   * Knocked off their feet, going over along (dx, dz) (unit, level) at `speed` m/s: further the
   * faster, and off the ground past ~4 m/s (a vehicle). They face where it came from as they go.
   */
  knockDown(dx: number, dz: number, speed: number, cause: DownCause, fromX?: number, fromZ?: number, hitAt?: THREE.Vector3): void {
    if (this.fallClip) {
      // Hit again mid-fall (a buggy, a shot): limp at once, and the blow moves the body below.
      this.fallClip = null;
      this.goLimpFrom(this.fallPts, this.fallDt);
      this.cause = cause;
    }
    if (this.rd && !this.rd.settled) {
      // Already limp: the new blow just moves the body.
      const l = Math.hypot(dx, dz) || 1;
      if (hitAt) this.rd.push(hitAt, _dv.set(dx / l, 0.2, dz / l).multiplyScalar(Math.min(4, speed * 0.6)));
      else this.rd.launch(_dv.set(dx / l, 0.25, dz / l).multiplyScalar(Math.min(6, speed * 0.6)));
      return;
    }
    if (this.downT >= 0 && this.downT < FALL + BOUNCE) return;
    this.leaveSeat();
    this.foldAvoid();
    const l = Math.hypot(dx, dz) || 1;
    this.fallDir.set(dx / l, 0, dz / l);
    this.facing = Math.atan2(-this.fallDir.x, -this.fallDir.z);
    this.downT = 0;
    this.fleeT = -1;
    this.cause = cause;
    this.force = speed;
    // A shot drops them where they stand (no slide to speak of) and they stay down longer.
    this.slideV = cause === 'vehicle' ? Math.min(7, speed * 0.55) : cause === 'shot' ? Math.min(1.6, speed * 0.3) : speed;
    this.airH = cause === 'vehicle' ? Math.min(0.85, Math.max(0, speed - 4) * 0.11) : 0;
    // The drawn fall slides no further than the room behind them (a wall stops it; the body lies a step short).
    const room = this.clearance(this.fallDir.x, this.fallDir.z, this.slideV / 3.4 + 1.4) - 1.4;
    this.slideV = Math.max(0, Math.min(this.slideV, room * 3.4));
    this.lieFor = cause === 'vehicle' ? 1.6 + Math.random() * 0.6 : cause === 'shot' || cause === 'blast' ? 3.5 + Math.random() * 2.5 : 0.9 + Math.random() * 0.5;
    this.landed = false;
    this.offset0.copy(this.offset);
    this.dodgeT = -1;
    this.returning = false;
    this.stumble.set(0, 0, 0);
    this.flinch = 1;
    this.glareT = 0;
    const gx = fromX ?? this.pos.x + this.offset.x - this.fallDir.x * 4;
    const gz = fromZ ?? this.pos.z + this.offset.z - this.fallDir.z * 4;
    this.glare.set(gx, this.pos.y + 1.55, gz);
    if (this.route) this.pause = Math.max(this.pause, 0.5);
    this.tiltSign = 1;
    this.blendFrom = null;
    if (Person.ragdolls && this.rig.root.visible && Person.live < Person.MAX_RAGDOLLS) this.goLimp(cause, speed, hitAt);
  }

  /** The body goes limp and is thrown as the blow throws it. */
  private goLimp(cause: DownCause, speed: number, hitAt?: THREE.Vector3): void {
    const rd = new Ragdoll(this.rig, Person.ragdolls!);
    this.rd = rd;
    Person.live += 1;
    const d = this.fallDir;
    const v = _dv.set(0, 0, 0);
    if (cause === 'vehicle') {
      // The legs are taken at the buggy's speed; the body above them lags and folds over onto the bonnet.
      const legs = new THREE.Vector3().copy(d).multiplyScalar(speed * 0.45).setY(0.4);
      v.copy(d).multiplyScalar(speed * 0.6).setY(0.9 + speed * 0.13);
      rd.launch(v, { hiL: legs, hiR: legs, knL: legs, knR: legs, ftL: legs, ftR: legs }, (Math.random() - 0.5) * 2.5);
    } else if (cause === 'scale') {
      // A heavy blow to the upper body: shoulders and head go first, the feet stay.
      const top = new THREE.Vector3().copy(d).multiplyScalar(speed * 0.8).setY(0.3);
      v.copy(d).multiplyScalar(speed * 0.25);
      rd.launch(v, { chest: top, neck: top, head: top, shL: top, shR: top });
    } else if (cause === 'blast') {
      // A blast: the whole body thrown away from it and up, the side nearer it harder (it tumbles).
      v.copy(d).multiplyScalar(speed).setY(speed * 0.45 + 1);
      const near = new THREE.Vector3().copy(d).multiplyScalar(speed * 0.35).setY(speed * 0.2);
      rd.launch(v, { ftL: near, ftR: near, knL: near, knR: near }, (Math.random() - 0.5) * 3);
    } else {
      // A round: a push where it struck; the rest of the body simply gives way.
      rd.launch(v.copy(d).multiplyScalar(0.4));
      if (hitAt) rd.push(hitAt, new THREE.Vector3().copy(d).multiplyScalar(Math.min(4, speed * 0.6)).setY(0.3));
    }
    rd.onImpact = (at, sp) => Person.onLand?.(this, at, this.cause, Math.max(this.force * 0.6, sp));
    this.landed = true;
    this.lieFor = cause === 'shot' || cause === 'blast' ? 2.5 + Math.random() * 2 : 1 + Math.random() * 0.8;
  }

  /** Lying still: the body is the animation's again, blended out of the pose it fell into. */
  private endLimp(): void {
    const rd = this.rd!;
    this.rd = null;
    Person.live -= 1;
    const pel = rd.pelvis;
    const hx = rd.head.x - pel.x;
    const hz = rd.head.z - pel.z;
    const hl = Math.hypot(hx, hz) || 1;
    // On the back the drawn body lies tipped backwards (head behind it), face down tipped forwards.
    this.tiltSign = rd.faceUp ? 1 : -1;
    this.facing = this.tiltSign > 0 ? Math.atan2(-hx, -hz) : Math.atan2(hx, hz);
    // The character's origin (its feet) a body's length from the pelvis, away from the head.
    this.offset.set(pel.x - (hx / hl) * 0.94 - this.pos.x, 0, pel.z - (hz / hl) * 0.94 - this.pos.z);
    // Keep the pose exactly where it lies while the root moves to the lying frame, then remember it for the blend.
    const hips = this.rig.bones.hips;
    hips.updateWorldMatrix(true, false);
    const hp = new THREE.Vector3().setFromMatrixPosition(hips.matrixWorld);
    const hq = hips.getWorldQuaternion(new THREE.Quaternion());
    const at = this.drawnPos;
    at.y = this.ground.heightAt(at.x, at.z);
    this.euler.set(-TILT * this.tiltSign, this.facing, 0, 'YXZ');
    this.rig.root.quaternion.setFromEuler(this.euler);
    this.rig.root.position.copy(at);
    this.rig.root.updateMatrixWorld(true);
    const parent = hips.parent!;
    hips.quaternion.copy(parent.getWorldQuaternion(new THREE.Quaternion()).invert().multiply(hq));
    hips.position.copy(parent.worldToLocal(hp));
    if (!this.bones.length) this.bones = Object.values(this.rig.bones);
    this.blendFrom = { q: this.bones.map((b) => b.quaternion.clone()), hips: hips.position.clone() };
    this.blendT = 0;
    // Into the drawn fall's lying stage, a moment before the get-up.
    this.downT = FALL + BOUNCE + Math.max(0, this.lieFor - 0.9);
  }

  /** A vehicle at (x, z) coming along (vx, vz): they jump clear, to whichever side of its path they stand on. */
  dodge(fromX: number, fromZ: number, vx: number, vz: number): void {
    if (this.busy) return;
    const l = Math.hypot(vx, vz) || 1;
    // Left of its path, or right.
    const nx = -vz / l;
    const nz = vx / l;
    let side = Math.sign((this.pos.x + this.offset.x - fromX) * nx + (this.pos.z + this.offset.z - fromZ) * nz) || (Math.random() < 0.5 ? -1 : 1);
    this.leaveSeat();
    this.foldAvoid();
    // The side they stand on, unless a wall is there: then the other, or as far as there is room.
    let room = this.clearance(nx * side, nz * side, DODGE_DIST + 0.5);
    if (room < DODGE_DIST + 0.5) {
      const other = this.clearance(-nx * side, -nz * side, DODGE_DIST + 0.5);
      if (other > room) {
        side = -side;
        room = other;
      }
    }
    this.offset0.copy(this.offset);
    this.dodgeTo.set(nx * side, 0, nz * side).multiplyScalar(Math.max(0, Math.min(DODGE_DIST, room - 0.5))).add(this.offset);
    this.dodgeT = 0;
    this.returning = false;
    this.stumble.set(0, 0, 0);
    this.facing = Math.atan2(fromX - this.pos.x, fromZ - this.pos.z);
    this.glare.set(fromX, this.pos.y + 1.2, fromZ);
    Person.onDodge?.(this);
  }

  /** Back on their feet at `pos` at once (placed by the story, or out of sight). */
  private settle(): void {
    this.clipRise = false;
    this.clip?.clear();
    this.legLayer?.clear();
    this.flinchFx?.clear();
    this.fallClip = null;
    this.fallPts = null;
    this.watchAt = null;
    if (this.rd) {
      this.rd = null;
      Person.live -= 1;
    }
    this.blendFrom = null;
    this.tiltSign = 1;
    this.avoid.set(0, 0, 0);
    this.downT = -1;
    this.fleeT = -1;
    this.dodgeT = -1;
    this.returning = false;
    this.offset.set(0, 0, 0);
    if (this.seat) {
      this.sitK = 1;
      this.facing = this.seat.facing;
    }
    this.rig.root.rotation.set(0, this.facing, 0);
  }

  /** Up off the seat (knocked off it, or jumping clear): the body starts where they sat. */
  private leaveSeat(): void {
    if (!this.seat || this.sitK <= 0) return;
    const k = smooth(this.sitK);
    this.offset.set((this.seat.at.x - this.pos.x) * k, 0, (this.seat.at.z - this.pos.z) * k);
    this.sitK = 0;
    this.talkT = 0;
    this.talkK = 0;
  }

  /** Half-rate posing beyond 35 m: time saved up from the skipped frame, and which frame this is. */
  private halfDt = 0;
  private halfTick = false;

  update(dt: number, camera: THREE.Vector3, player: THREE.Vector3 | null): void {
    if (this.hidden) {
      this.rig.root.visible = false;
      return;
    }
    const d2 = this.pos.distanceToSquared(camera);
    const far = d2 > 75 * 75;
    this.rig.root.visible = !far;
    // Eyes, teeth and lashes only close up (each is a draw call; past 12 m they are a pixel or two).
    this.rig.detail?.(d2 < 12 * 12);
    if (this.route && !this.busy && !this.returning) this.walk(dt);
    if (far) {
      // Whatever happened, it is over by the time anyone looks again.
      if (this.busy || this.returning) this.settle();
      this.wasFar = true;
      return;
    }
    // The face (a model with face shape keys), where it can be seen: blinking, the scene's mood, the mouth talking.
    const face = this.rig.face;
    if (face && d2 < 12 * 12) {
      face.talking = this.stage?.talking ?? 0;
      face.mood = this.painT > 0 ? 'pain' : this.fight ? 'angry' : this.stage?.mood ?? 'neutral';
      face.update(dt);
    }
    if (dt <= 0) return;
    this.painT = Math.max(0, this.painT - dt);
    // Beyond 35 m a body is posed every other frame, with both frames' time: a walker there moves a pixel or two
    // between poses, and posing (foot placement, ground probes, the skeleton) is most of what a passer-by costs.
    if (d2 > 35 * 35) {
      this.halfDt += dt;
      this.halfTick = !this.halfTick;
      if (this.halfTick) return;
      dt = this.halfDt;
      this.halfDt = 0;
    } else if (this.halfDt > 0) {
      dt += this.halfDt;
      this.halfDt = 0;
    }
    if (this.wasFar) {
      // Back in view after walking unseen: the feet were still planted where they were last drawn,
      // metres behind, and the legs stretched back to them for the first steps. Stand afresh.
      this.wasFar = false;
      this.anim.reset(this.drawnPos, this.facing);
    }
    if (this.downT >= 0) {
      this.updateDown(dt);
      return;
    }
    if (this.dodgeT >= 0) {
      this.updateDodge(dt);
      return;
    }
    if (this.fleeT >= 0) {
      this.updateFlee(dt);
      return;
    }
    if (this.fight) {
      this.updateFight(dt);
      return;
    }
    if (this.seat && !this.returning) {
      this.updateSeated(dt, player);
      return;
    }
    // Clear of the player and Kalki (not while sat: a bench stays put).
    if (!this.seat || this.returning) this.steer(dt);
    let lookAt: THREE.Vector3 | null = null;
    let vel = this.vel;
    // A clip that travels (a stagger) moves the drawn body; they walk back afterwards.
    if (this.clip?.active) {
      const before = this.offset.lengthSq();
      this.applyMotion(null, dt);
      if (this.offset.lengthSq() > Math.max(0.04, before + 1e-6) && !this.returning) this.returning = true;
    }
    // A stumble after a hit: a step back that slows to a stop (the feet catch up through the gait).
    if (this.stumble.lengthSq() > 1e-4) {
      this.pos.addScaledVector(this.stumble, dt);
      this.pos.y = this.ground.heightAt(this.pos.x, this.pos.z);
      this.vel.copy(this.stumble);
      this.stumble.multiplyScalar(Math.exp(-7 * dt));
      if (this.stumble.lengthSq() <= 1e-4) {
        this.stumble.set(0, 0, 0);
        this.vel.set(0, 0, 0);
      }
    }
    this.flinch = Math.max(0, this.flinch - dt * 2.2);
    if (this.glareT > 0) {
      // Turned on whoever hit them, quickly.
      this.glareT -= dt;
      lookAt = this.glare;
      const want = Math.atan2(this.glare.x - this.pos.x - this.offset.x, this.glare.z - this.pos.z - this.offset.z);
      this.facing += angleDiff(this.facing, want) * (1 - Math.exp(-9 * dt));
    } else if (this.returning) {
      // Walking back to their spot (or their path) after a fall or a jump aside.
      const back = this.offset.length();
      if (back < 0.04) {
        this.offset.set(0, 0, 0);
        this.returning = false;
        this.vel.set(0, 0, 0);
      } else {
        const step = Math.min(back, BACK_SPEED * dt);
        vel = this.look.copy(this.offset).multiplyScalar(-BACK_SPEED / back);
        this.offset.multiplyScalar((back - step) / back);
        const want = Math.atan2(vel.x, vel.z);
        this.facing += angleDiff(this.facing, want) * (1 - Math.exp(-8 * dt));
      }
    } else if (this.watchAt) {
      // Watching a fight: turned to it, eyes on it.
      const want = Math.atan2(this.watchAt.x - this.pos.x - this.offset.x, this.watchAt.z - this.pos.z - this.offset.z);
      this.facing += angleDiff(this.facing, want) * (1 - Math.exp(-4 * dt));
      lookAt = this.watchAt;
    } else if (this.stage && !this.route) {
      // A story scene: their mark's facing (or toward who they look at), their eyes where the scene says.
      this.stageT += dt;
      const st = this.stage;
      const want = st.face ?? (st.look ? Math.atan2(st.look.x - this.pos.x, st.look.z - this.pos.z) : this.facing);
      this.facing += angleDiff(this.facing, want) * (1 - Math.exp(-5 * dt));
      lookAt = this.stageLookAt();
    } else if (!this.route && player && player.distanceToSquared(this.pos) < 7 * 7) {
      // Turn to face the player when they come close.
      lookAt = this.look.set(player.x, player.y + 1.55, player.z);
      const want = Math.atan2(player.x - this.pos.x, player.z - this.pos.z);
      this.facing += angleDiff(this.facing, want) * (1 - Math.exp(-3 * dt));
    } else if (!this.route) {
      this.facing += angleDiff(this.facing, this.homeFacing) * (1 - Math.exp(-1.5 * dt));
      // People standing around glance at each other and around them now and then.
      this.glanceT -= dt;
      if (this.glanceT <= 0) {
        this.glanceT = 1.5 + Math.random() * 4;
        this.hasGlance = Math.random() > 0.25;
        const a = this.homeFacing + (Math.random() - 0.5) * 2.2;
        this.glance.set(this.pos.x + Math.sin(a) * 2.5, this.pos.y + 1.4 + Math.random() * 0.4, this.pos.z + Math.cos(a) * 2.5);
      }
      if (this.hasGlance) lookAt = this.glance;
    }
    if (this.noticeT > 0) {
      // A glance at whatever caught their eye; walkers keep walking, the head turns as they pass.
      this.noticeT -= dt;
      if (this.glareT <= 0) lookAt = this.noticeAt;
    }
    const at = this.drawnPos;
    at.y = this.offset.lengthSq() + this.avoid.lengthSq() > 0 ? this.ground.heightAt(at.x, at.z) : this.pos.y;
    // Cheering (standing still): fists pumping over the head, a bounce at the knees, eyes on the racer.
    let hands: HandTargets | null = null;
    let crouch = this.flinch * 0.25;
    if (this.stage && !this.route && this.glareT <= 0 && !this.returning && !this.cheering) hands = this.stageHands(dt);
    if (this.cheering && !this.route && this.glareT <= 0 && !this.returning) {
      this.cheerT -= dt;
      this.cheerPh += dt;
      const up = Math.min(1, this.cheerPh / 0.25, Math.max(0, this.cheerT) / 0.35);
      const beat = Math.sin(this.cheerPh * 9);
      hands = this.arms('hang', 'cheer', up * (0.84 + 0.16 * beat));
      crouch += Math.max(0, beat) * 0.12 * up;
      lookAt = this.cheerAt;
      if (this.cheerT <= 0) this.cheering = false;
    }
    this.anim.update(dt, {
      pos: at, vel, facing: this.facing, grounded: true, crouch, sprint: false,
      aimPitch: 0, aimAmount: 0, lookAt, hands, pose: 'normal', flinch: this.flinch,
      torso: this.flinch > 0 ? this.recoil(this.flinch) : null,
    });
    // Hurt from a beating: hunched over standing, holding their side as they walk.
    const moving = vel.lengthSq() > 0.09 || (this.route !== null && this.pause <= 0);
    if (this.hurtT > 0) {
      this.hurtT -= dt;
      const L = this.clips();
      if (L && ClipLibrary.ready('fight') && !this.watchAt && !this.cheering) {
        const want = moving ? 'HurtWalk' : 'HurtIdle';
        const cur = L.name;
        if (cur !== want && (!cur || cur === 'HurtWalk' || cur === 'HurtIdle')) L.play(want, { loop: true, fadeIn: 0.35, mask: moving ? 'upper' : 'full' });
      }
      if (this.hurtT <= 0) this.clip?.stop(0.6);
    }
    const L = this.clip;
    if (L?.active) {
      // A loop (cheering, hurt) keeps the gait's legs while they walk.
      L.legs = THREE.MathUtils.damp(L.legs, moving ? 0 : 1, 8, dt);
      L.update(dt, this.watchAt || this.hurtT > 0 ? 1 : 0.9);
    }
    this.flinchBones(dt);
  }

  /** Falling, lying and getting up. */
  private updateDown(dt: number): void {
    if (this.fallClip) {
      // A captured fall: the clip has the body (travelling as it was captured) until it meets the ground.
      this.downT += dt;
      const L = this.clip!;
      this.applyMotion(null, dt);
      const at = this.drawnPos;
      at.y = this.ground.heightAt(at.x, at.z);
      this.anim.reset(at, this.facing);
      this.anim.update(dt, {
        pos: at, vel: ZERO, facing: this.facing, grounded: true, crouch: 0, sprint: false,
        aimPitch: 0, aimAmount: 0, lookAt: null, hands: null, pose: 'normal', flinch: 0, torso: null,
      });
      this.rig.root.rotation.set(0, this.facing, 0);
      this.rig.root.position.copy(at);
      this.rig.root.updateMatrixWorld(true);
      L.update(dt, 1);
      this.flinchBones(dt);
      if (L.time >= this.fallClip.land || !L.playing) {
        // Down: the body goes limp from here, moving as the clip had it.
        this.fallClip = null;
        this.goLimpFrom(this.fallPts, this.fallDt);
        return;
      }
      this.fallPts = Ragdoll.points(this.rig, this.fallPts ?? undefined);
      this.fallDt = dt;
      return;
    }
    if (this.rd) {
      // Limp: the body is the ragdoll's; the drawn position follows the pelvis (for whatever looks for them).
      this.rd.step(dt);
      this.rd.apply();
      this.offset.set(this.rd.pelvis.x - this.pos.x, 0, this.rd.pelvis.z - this.pos.z);
      if (this.rd.settled) this.endLimp();
      return;
    }
    this.downT += dt;
    const t = this.downT;
    const fall = Math.min(1, t / FALL);
    // Over backwards like a felled tree: slow to start, fast at the end (gravity).
    let tilt = TILT * fall * fall;
    if (t > FALL && t < FALL + BOUNCE) tilt -= 0.09 * Math.sin((Math.PI * (t - FALL)) / BOUNCE);
    // Thrown along the blow, sliding to a stop on the ground.
    const k = 3.4;
    const slide = (this.slideV / k) * (1 - Math.exp(-k * t));
    this.offset.copy(this.fallDir).multiplyScalar(slide).add(this.offset0);
    const lift = this.airH > 0 && t < FALL ? 4 * this.airH * fall * (1 - fall) : 0;
    let crouch = 0.28 * Math.sin(Math.PI * fall);
    let pitch = -0.25 * fall;
    let arms: [ArmPose, ArmPose, number] = t < FALL ? ['hang', 'flail', Math.min(1, t / 0.14)] : ['flail', 'sprawl', Math.min(1, (t - FALL) / 0.16)];
    const at = this.drawnPos;
    at.y = this.ground.heightAt(at.x, at.z);
    if (!this.landed && t >= FALL) {
      this.landed = true;
      // The middle of the back, where they hit the ground.
      this.land.copy(at).addScaledVector(this.fallDir, 0.8);
      Person.onLand?.(this, this.land, this.cause, this.force);
    }
    const lieEnd = FALL + BOUNCE + this.lieFor;
    // Up with a captured get-up that suits how they lie (on the back: the player model's GetUp, or rolling over with
    // the fight library's; face down: the fight library's from the front), placed over the body on the ground. With
    // none loaded for the way they lie, the drawn rise (it pushes up through the knees).
    if (t > lieEnd && !this.clipRise) {
      const name = this.pickGetUp();
      if (name) this.startGetUp(name);
    }
    if (this.clipRise) {
      const pos = this.drawnPos;
      pos.y = this.ground.heightAt(pos.x, pos.z);
      this.anim.reset(pos, this.facing);
      this.anim.update(dt, {
        pos, vel: ZERO, facing: this.facing, grounded: true, crouch: 0, sprint: false,
        aimPitch: 0, aimAmount: 0, lookAt: null, hands: null, pose: 'normal', flinch: 0, torso: null,
      });
      this.rig.root.rotation.set(0, this.facing, 0);
      this.rig.root.position.copy(pos);
      this.rig.root.updateMatrixWorld(true);
      this.clip!.update(dt, 1);
      this.riseBlend?.apply(this.rig, dt);
      this.flinchBones(dt);
      if (!this.clip!.playing) {
        this.clipRise = false;
        this.downT = -1;
        this.flinch = 0;
        this.glareT = 2.0;
        this.blendFrom = null;
        this.returning = this.offset.lengthSq() > 0.04;
        this.anim.reset(pos, this.facing);
        Person.onUp?.(this, this.cause);
      }
      return;
    }
    if (t > lieEnd) {
      const u = Math.min(1, (t - lieEnd) / RISE);
      const e = u < 0.5 ? 4 * u * u * u : 1 - (-2 * u + 2) ** 3 / 2;
      tilt = TILT * (1 - e);
      // Up through a crouch, leaning over the knees, hands pushing on them.
      crouch = Math.sin(Math.PI * u) * 0.85;
      pitch = Math.sin(Math.PI * u) * 0.6;
      arms = u < 0.55 ? ['sprawl', 'knees', Math.min(1, u / 0.3)] : ['knees', 'hang', (u - 0.55) / 0.45];
      if (u >= 1) {
        this.downT = -1;
        this.flinch = 0;
        this.glareT = 2.0;
        this.returning = this.offset.lengthSq() > 0.04;
        this.rig.root.rotation.set(0, this.facing, 0);
        this.anim.reset(at, this.facing);
        Person.onUp?.(this, this.cause);
        return;
      }
    }
    // The body goes as one piece: the feet stay under it, the whole figure tips back from the heels.
    this.anim.reset(at, this.facing);
    this.anim.update(dt, {
      pos: at, vel: ZERO, facing: this.facing, grounded: true, crouch, sprint: false,
      aimPitch: 0, aimAmount: 0, lookAt: null, hands: this.arms(...arms), pose: 'normal', flinch: 0,
      torso: this.torso(0, pitch, 0),
    });
    // Out of a ragdoll: lying as it fell (the pose held) until they get up, then from that pose over half a second.
    if (this.blendFrom && this.blendT < 1) {
      if (t > lieEnd) this.blendT = Math.min(1, this.blendT + dt / 0.5);
      const w = smooth(this.blendT);
      const f = this.blendFrom;
      for (let i = 0; i < this.bones.length; i += 1) {
        const b = this.bones[i];
        _bq.copy(b.quaternion);
        b.quaternion.slerpQuaternions(f.q[i], _bq, w);
      }
      const hips = this.rig.bones.hips;
      hips.position.lerpVectors(f.hips, _dv.copy(hips.position), w);
      if (this.blendT >= 1) this.blendFrom = null;
    }
    this.euler.set(-tilt * this.tiltSign, this.facing, 0, 'YXZ');
    this.rig.root.quaternion.setFromEuler(this.euler);
    this.rig.root.position.set(at.x, at.y + lift, at.z);
  }

  /** Running from gunfire, then crouched with the head covered, glancing back at the danger. */
  private updateFlee(dt: number): void {
    this.fleeT += dt;
    const running = this.fleeT < this.fleeDur;
    if (running) this.offset.lerpVectors(this.offset0, this.fleeTo, this.fleeT / this.fleeDur);
    else this.offset.copy(this.fleeTo);
    const at = this.drawnPos;
    at.y = this.ground.heightAt(at.x, at.z);
    const k = running ? 0 : Math.min(1, (this.fleeT - this.fleeDur) / 0.25);
    const end = this.fleeDur + this.cowerFor;
    const up = this.fleeT > end - 0.4 ? Math.min(1, (this.fleeT - end + 0.4) / 0.4) : 0;
    if (!running) {
      // Crouched, turned half back toward the danger.
      const want = Math.atan2(this.glare.x - at.x, this.glare.z - at.z) + 2.2;
      this.facing += angleDiff(this.facing, want) * (1 - Math.exp(-3 * dt));
    }
    this.anim.update(dt, {
      pos: at, vel: running ? this.fleeVel : ZERO, facing: this.facing, grounded: true, crouch: 0.55 * k * (1 - up), sprint: running,
      aimPitch: 0, aimAmount: 0, lookAt: running ? null : this.glare, hands: k > 0 ? this.arms('hang', 'guard', k * (1 - up)) : null, pose: 'normal', flinch: 0.3 * k,
      torso: k > 0 ? this.torso(0, 0.45 * k * (1 - up), 0) : null,
    });
    if (this.fleeT >= end) {
      this.fleeT = -1;
      this.returning = true;
      this.glareT = 0;
    }
  }

  /** Jumping clear of a vehicle: a quick crouch, a hop to the side, hands up, landing bent. */
  private updateDodge(dt: number): void {
    this.dodgeT += dt;
    const u = Math.min(1, this.dodgeT / DODGE);
    const e = 1 - (1 - u) ** 3;
    this.offset.lerpVectors(this.offset0, this.dodgeTo, e);
    const at = this.drawnPos;
    at.y = this.ground.heightAt(at.x, at.z);
    const hop = Math.sin(Math.PI * Math.min(1, u * 1.15)) * 0.24;
    const crouch = u < 0.15 ? u / 0.15 * 0.45 : 0.45 * (1 - u);
    this.anim.reset(at, this.facing);
    this.anim.update(dt, {
      pos: at, vel: ZERO, facing: this.facing, grounded: true, crouch, sprint: false,
      aimPitch: 0, aimAmount: 0, lookAt: this.glare, hands: this.arms('hang', 'guard', Math.min(1, u / 0.25)), pose: 'normal', flinch: 0.6,
      torso: this.torso(0, -0.2 * Math.sin(Math.PI * u), 0),
    });
    this.rig.root.position.y = at.y + hop;
    if (u >= 1) {
      this.dodgeT = -1;
      this.glareT = 1.6;
      this.returning = true;
    }
  }

  /**
   * Sat on the bench (or sitting back down: from standing at its front edge onto the seat).
   * Talking: they look at a friend, now and then away, and sometimes a hand comes up as they
   * speak, the shoulders turned a little towards whoever they look at. Someone close (the
   * player) gets a look; a blow gets a start and a glare from where they sit.
   */
  private updateSeated(dt: number, player: THREE.Vector3 | null): void {
    const s = this.seat!;
    this.sitK = Math.min(1, this.sitK + dt / 0.8);
    const k = smooth(this.sitK);
    this.flinch = Math.max(0, this.flinch - dt * 2.2);
    this.facing += angleDiff(this.facing, s.facing) * (1 - Math.exp(-6 * dt));
    let lookAt: THREE.Vector3;
    if (this.glareT > 0) {
      this.glareT -= dt;
      lookAt = this.glare;
    } else if (this.stage?.look) {
      this.stageT += dt;
      lookAt = this.stageLookAt()!;
      this.talkT = (this.stage.talking ?? 0) > 0.05 ? 0.4 : 0;
    } else if (player && player.distanceToSquared(this.pos) < 6 * 6) {
      lookAt = this.look.set(player.x, player.y + 1.55, player.z);
    } else {
      this.glanceT -= dt;
      if (this.glanceT <= 0) {
        this.glanceT = 1.4 + Math.random() * 3.2;
        const f = this.friends.length && Math.random() < 0.8 ? this.friends[Math.floor(Math.random() * this.friends.length)] : null;
        if (f) this.glance.copy(f.head);
        else {
          const a = s.facing + (Math.random() - 0.5) * 1.6;
          this.glance.set(s.at.x + Math.sin(a) * 3, s.at.y + 0.9 + Math.random() * 0.7, s.at.z + Math.cos(a) * 3);
        }
        if (Math.random() < 0.3) this.talkT = 1.2 + Math.random() * 2.2;
      }
      lookAt = this.glance;
    }
    this.talkT -= dt;
    this.talkK = THREE.MathUtils.damp(this.talkK, this.talkT > 0 && k > 0.9 ? 1 : 0, 5, dt);
    const at = this.drawnPos;
    const yaw = THREE.MathUtils.clamp(angleDiff(this.facing, Math.atan2(lookAt.x - at.x, lookAt.z - at.z)), -1.2, 1.2) * 0.3 * k;
    const r = this.flinch > 0 ? this.recoil(this.flinch) : null;
    this.anim.update(dt, {
      pos: at, vel: ZERO, facing: this.facing, grounded: true, crouch: 0, sprint: false,
      aimPitch: 0, aimAmount: 0, lookAt, hands: this.seatedHands(k), pose: k > 0.25 ? 'sit' : 'normal', flinch: this.flinch,
      sitFeet: this.sitFeet, torso: this.torso(yaw + (r?.yaw ?? 0), 0.06 * k + (r?.pitch ?? 0), r?.roll ?? 0),
    });
  }

  /** Seated hands: from hanging (standing) to resting on the thighs as they sit, the left one up when they talk. */
  private seatedHands(k: number): HandTargets {
    const H = ARMS.hang;
    const L = ARMS.lap;
    const T = ARMS.talk;
    const l = this.hands.left!;
    const r = this.hands.right!;
    r.pos.lerpVectors(H[0], L[0], k);
    r.dir.lerpVectors(H[1], L[1], k).normalize();
    r.thumb.lerpVectors(H[2], L[2], k).normalize();
    l.pos.copy(r.pos).lerp(T[0], this.talkK);
    l.dir.copy(r.dir).lerp(T[1], this.talkK).normalize();
    l.thumb.copy(r.thumb).lerp(T[2], this.talkK).normalize();
    // Typing at a desk (a scene's direction): both hands forward onto the keys.
    if (this.stage && (this.stage.left === 'type' || this.stage.right === 'type')) {
      const Y = ARMS.type;
      const q = k * 0.9;
      l.pos.lerp(Y[0], q);
      l.dir.lerp(Y[1], q).normalize();
      l.thumb.lerp(Y[2], q).normalize();
      r.pos.lerp(Y[0], q);
      r.dir.lerp(Y[1], q).normalize();
      r.thumb.lerp(Y[2], q).normalize();
    }
    r.pos.x = -r.pos.x;
    r.dir.x = -r.dir.x;
    r.thumb.x = -r.thumb.x;
    return this.hands;
  }

  /** Both wrists between two arm poses (mirrored for the right hand). */
  private arms(a: ArmPose, b: ArmPose, f: number): HandTargets {
    const k = THREE.MathUtils.clamp(f, 0, 1);
    const A = ARMS[a];
    const B = ARMS[b];
    const l = this.hands.left!;
    const r = this.hands.right!;
    l.pos.lerpVectors(A[0], B[0], k);
    l.dir.lerpVectors(A[1], B[1], k).normalize();
    l.thumb.lerpVectors(A[2], B[2], k).normalize();
    r.pos.set(-l.pos.x, l.pos.y, l.pos.z);
    r.dir.set(-l.dir.x, l.dir.y, l.dir.z);
    r.thumb.set(-l.thumb.x, l.thumb.y, l.thumb.z);
    return this.hands;
  }

  private torso(yaw: number, pitch: number, roll: number): { yaw: number; pitch: number; roll: number } {
    this.torsoT.yaw = yaw;
    this.torsoT.pitch = pitch;
    this.torsoT.roll = roll;
    return this.torsoT;
  }

  private recoilT = { yaw: 0, pitch: 0, roll: 0 };

  /** The upper body thrown back by a blow, easing upright as the flinch fades. */
  private recoil(f: number): { yaw: number; pitch: number; roll: number } {
    const k = f * f;
    this.recoilT.pitch = -0.5 * k;
    this.recoilT.yaw = 0.25 * k;
    this.recoilT.roll = 0.12 * k;
    return this.recoilT;
  }

  private walk(dt: number): void {
    const r = this.route!;
    if (this.pause > 0) {
      this.pause -= dt;
      this.vel.set(0, 0, 0);
      return;
    }
    const a = r[this.seg];
    const b = r[this.seg + 1];
    const len = Math.max(0.01, Math.hypot(b[0] - a[0], b[1] - a[1]));
    this.t += (this.speed * dt * this.dir) / len;
    if (this.t > 1 || this.t < 0) {
      const next = this.seg + this.dir;
      if (this.oneWay && next >= r.length - 1) {
        // A scripted run: stop at the end and stand there.
        this.route = null;
        this.oneWay = false;
        this.vel.set(0, 0, 0);
        this.homeFacing = this.facing;
        return;
      }
      if (next < 0 || next >= r.length - 1) {
        this.dir = -this.dir;
        this.t = THREE.MathUtils.clamp(this.t, 0, 1);
        this.pause = range(Math.random, 1, 4);
      } else {
        this.seg = next;
        this.t = this.dir > 0 ? 0 : 1;
      }
      return;
    }
    const x = a[0] + (b[0] - a[0]) * this.t;
    const z = a[1] + (b[1] - a[1]) * this.t;
    const y = this.ground.heightAt(x, z);
    if (dt > 0) this.vel.set((x - this.pos.x) / dt, (y - this.pos.y) / dt, (z - this.pos.z) / dt);
    this.pos.set(x, y, z);
    const want = Math.atan2(this.vel.x, this.vel.z);
    this.facing += angleDiff(this.facing, want) * (1 - Math.exp(-8 * dt));
  }
}

/** Smoothstep (0..1). */
function smooth(t: number): number {
  return t * t * (3 - 2 * t);
}

function angleDiff(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}
