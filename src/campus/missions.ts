// Runs the "Blackout at WRC" missions (story.ts): people at their posts, the step in play,
// its markers, items, drones and rings, the step timer, hearts, and the end-of-mission
// rewards (stars, coins, XP, unlocks) written to the player's profile.

import * as THREE from 'three';
import type { PhysicsWorld } from '../physics/physics.ts';
import type RAPIER from '@dimforge/rapier3d-compat';
import { DATA, buildingAt, centroid, findArea, findBuilding, findPoint, pointInPoly, segDist, type Pt } from './geo.ts';
import type { CampusGround } from './ground.ts';
import { MISSIONS, MISSION_COUNT, NPCS, VOICES, type ItemDef, type MissionDef, type Sky, type Step, type Where } from './story.ts';
import { Person, postGroups, walkSurface } from './people.ts';
import { QUESTIONS, shuffled, type Question } from './questions.ts';
import type { CampusUI, NavTarget } from './ui.ts';
import type { CampusWorld } from './world.ts';
import { Beacon, CheckRing, Drone, animateItem, coinModel, itemModel } from './actors.ts';
import { choose, decide, heartsLabel, offerSkip, runPuzzle } from './minigames.ts';
import { has, levelOf, saveProfile, starsFor, type Profile } from './profile.ts';
import type { GoalEvent } from './meta.ts';
import type { ClueBook } from './clues.ts';
import { dressExtras, type Motorbike } from './props.ts';
import { BIKE_RIDER, CUTSCENES, QUIET_CLUES, ROVER_LABEL, SCENES, SIDE_BASE, SIDE_MISSIONS, STORY_VERSION, V2_TEXT, handoverBy, type SceneDef } from './story.ts';

/** An optional side activity's index (story 3's Tech Fest challenges): numbered from SIDE_BASE, never in MISSIONS. */
export const isSideIndex = (index: number): boolean => index >= SIDE_BASE;
/** The mission (or side activity) an index names. */
export const missionAt = (index: number): MissionDef | null => (index < 0 ? null : isSideIndex(index) ? SIDE_MISSIONS[index - SIDE_BASE] ?? null : MISSIONS[index] ?? null);

/** The people a mission needs where it puts them: who it talks to, quizzes, sends running, or films in a cutscene. */
export function castOf(d: MissionDef | null): Set<string> {
  const out = new Set<string>();
  if (!d) return out;
  for (const s of d.steps) {
    if ((s.kind === 'talk' || s.kind === 'choose' || s.kind === 'quiz' || s.kind === 'run') && s.npc) out.add(s.npc);
    if (s.kind === 'cutscene') for (const m of JSON.stringify(CUTSCENES[s.id] ?? {}).matchAll(/npc:([a-z0-9-]+)/g)) out.add(m[1]);
    if (s.kind === 'scene') for (const c of SCENES[s.id]?.cast ?? []) out.add(c.id);
  }
  return out;
}

const MAX_HEARTS = 3;
/** Seconds before fading clues are gone (mission 4). */
const FADE_TIME = 90;
const REACH = 2.9;

/**
 * Optional bonus objectives: each mission gets two that fit its steps. "Keep" ones hold
 * unless something breaks them (a hint, a wrong answer); "reach" ones tick as they happen.
 */
export type BonusId = 'combo4' | 'allCoins' | 'noHints' | 'noMiss' | 'turbo2' | 'unseen';
const BONUS_LABEL: Record<BonusId, string> = {
  combo4: 'Reach a ×4 combo',
  allCoins: 'Grab every bonus coin',
  noHints: 'Crack riddles with no hints',
  noMiss: 'No wrong answers',
  turbo2: 'Fire 2 mini-turbos',
  unseen: 'Stay unseen by drones',
};
const BONUS_FIRST = 40;
const BONUS_AGAIN = 10;

export interface BonusState {
  id: BonusId;
  label: string;
  state: 'open' | 'done' | 'failed';
}

/** The two bonus objectives for a mission (specific to its steps first, then general ones). */
export function bonusFor(d: MissionDef, index: number): BonusId[] {
  const kinds = new Set(d.steps.map((s) => s.kind));
  const specific: BonusId[] = [];
  if (kinds.has('riddle')) specific.push('noHints');
  if (kinds.has('quiz') || kinds.has('puzzle') || kinds.has('choose')) specific.push('noMiss');
  if (kinds.has('stealth')) specific.push('unseen');
  if (kinds.has('drive') || kinds.has('chase')) specific.push('turbo2');
  const general: BonusId[] = index % 2 ? ['allCoins', 'combo4'] : ['combo4', 'allCoins'];
  const pick = [...specific.slice(index % Math.max(1, specific.length)), ...specific, ...general];
  return [...new Set(pick)].slice(0, 2);
}

interface Spot {
  x: number;
  z: number;
  facing: number;
}

interface ItemObj {
  def: ItemDef;
  index: number;
  spot: Spot;
  obj: THREE.Group;
  got: boolean;
}

interface Patrol {
  drone: Drone;
  cx: number;
  cz: number;
  r: number;
  w: number;
  phase: number;
  /** Diving at the player (its alarm filled): seconds in, and where it started. */
  dive?: { t: number; from: THREE.Vector3; side: THREE.Vector3 };
}

function smooth01(x: number): number {
  const t = Math.max(0, Math.min(1, x));
  return t * t * (3 - 2 * t);
}

/**
 * A spotted drone's dive: this long from leaving its patrol to the zap. It swoops down to chest
 * height a few metres off (the first DIVE_SWOOP of it), then comes straight in: that last
 * stretch, within a T-scale's reach, is the window to knock it out.
 */
const DIVE_TIME = 1.05;
const DIVE_SWOOP = 0.55;

export interface MissionResult {
  mission: MissionDef;
  index: number;
  stars: number;
  prevStars: number;
  seconds: number;
  heartsLeft: number;
  coins: number;
  xp: number;
  /** Player level before and after (for the level-up flash). */
  levelBefore: number;
  levelAfter: number;
  newUnlock: boolean;
  replay: boolean;
  bestTime: boolean;
  perfect: boolean;
  /** This run's bonus objectives (fresh: first time earned). */
  bonus: { label: string; done: boolean; fresh: boolean }[];
  bonusCoins: number;
}

export interface MissionContext {
  scene: THREE.Scene;
  world: CampusWorld;
  ground: CampusGround;
  physics: PhysicsWorld;
  ui: CampusUI;
  profile: Profile;
  sound: (name: string) => void;
  /** Player or kart position (whichever the player is controlling). */
  inKart: () => boolean;
  /** Puts the player (on foot or in the kart) back at a position, facing a point. */
  reposition: (x: number, z: number, lookX: number, lookZ: number) => void;
  onSky: (sky: Sky) => void;
  onUnlock: (id: string) => void;
  /** Mission-intro cinematic over the first objective (optional). */
  intro?: (d: MissionDef, index: number, at: { x: number; z: number } | null) => Promise<void>;
  /** Frame a conversation with this person (null: back to gameplay). */
  converse?: (p: Person | null) => void;
  /**
   * The first time someone speaks to you in this story: their introduction (main.ts: the camera on them and their
   * name card, or on the radio their portrait and card). Resolves at once for anyone already met.
   */
  introduce?: (id: string, person: Person | null, radio: boolean) => Promise<void>;
  /** A big moment (slow motion, camera punch). */
  moment?: (kind: 'caught' | 'found' | 'solved') => void;
  /** Park Kalki somewhere (unless the player is driving it). */
  placeKart?: (x: number, z: number, heading: number) => void;
  /** Mission complete screen closed: what next. */
  onComplete: (r: MissionResult) => Promise<void>;
  /** Something good happened at a place: effects, flying coins (kind sets how big). */
  reward?: (at: THREE.Vector3, kind: 'small' | 'medium' | 'big', coins: number) => void;
  /** The combo chime, rising with the chain. */
  chime?: (combo: number) => void;
  /** Counts toward the daily goals. */
  track?: (e: GoalEvent, n?: number) => void;
  /** Plays a story scene (scenes.ts). Without it, `scene` steps are skipped. */
  storyScene?: (id: string) => Promise<void>;
  /** Puts a scene's cast in its room before the player arrives (they are already busy as the player walks in). */
  prestage?: (id: string) => void;
  /** The mission's title card, its line and its first objective (a `title` step). */
  title?: (d: MissionDef, index: number) => Promise<void>;
  /** Plays a scripted scene (cutscene.ts). Without it, `cutscene` steps are skipped. */
  cutscene?: (id: string) => Promise<void>;
  /** A mission (re)starts at `step`: main sets the gate and other world state for it. */
  onBegin?: (index: number, step: number) => void;
  /** "7:50 PM, CAFETERIA" at the start of a mission. */
  locationCard?: (clock: string, place: string) => void;
  /** Story 2's clue book (gold and silver cards). */
  clues?: ClueBook;
  /** Opens the evidence board (read-only) and resolves when it is closed. */
  board?: () => Promise<void>;
  /** A drone cutting a door: where the door is, and how far through (0..1); null ends it. */
  doorCut?: (door: { x: number; z: number; facing: number } | null, progress: number) => void;
  /**
   * During a conversation: lets the player tap the person (or press F) to look closer and find a
   * clue. Returns a function that removes the hotspot.
   */
  lookCloser?: (p: Person, onFound: () => void) => () => void;
  /** A drone's alarm passed 60%: MITRA's spotted line and the alarm stinger (main rate-limits them). */
  spotted?: () => void;
  /** The player slips a drone's beam (in cover behind something solid, or sneaking at its edge): cover.ts. */
  hidden?: (from: THREE.Vector3, d: number, r: number) => boolean;
  /** Mission 9: the evidence board in accuse mode; resolves once the right person is named. */
  accuse?: () => Promise<void>;
  /** Sumit's motorbike (mission 10's chase; it stays where it stopped for C9). */
  bike?: Motorbike;
  /** Story 3's Rakshak-1 (a chase with `target: 'rover'`). */
  rover?: ChaseVehicle;
  /** A step starts (main opens the main gate for the bike chase). */
  onStep?: (st: Step) => void;
  /** A diving drone's zap lands on the player: effects, the hurt reaction (the heart is taken here). */
  zap?: (from: THREE.Vector3, to: THREE.Vector3) => void;
  /** The go-kart race (race.ts): where its start line is, and running one (resolves once its results close; null if none started). */
  raceStart?: () => THREE.Vector3;
  race?: () => Promise<{ quit: boolean; place: number } | null>;
  /** What a side activity is called where a mission says "Mission 4" (story 3: "Optional · Tech Fest"). */
  sideKicker?: string;
  /** Story 3: where the leads stand or walk while a mission (or free roam, null) does not need them. */
  beats?: (d: MissionDef | null) => { npc: string; at: Where; to?: Where }[];
}

/** A chase target that main draws and the runner places along the route: Sumit's motorbike, story 3's rover. */
export interface ChaseVehicle {
  obj: THREE.Object3D;
  place(x: number, y: number, z: number, heading: number, speed: number, dt: number): void;
  /** Stopped (caught): the bike skids down, the rover rolls to a halt. */
  skid(): void;
  hide(): void;
  /** Rammed by Kalki: a wobble it rides out (the motorbike). */
  hit?(fromX: number, fromZ: number, strength: number): void;
  /** Got away: on down the road ahead, gone once out of sight (the motorbike). */
  rideOff?(path: Pt[], speed: number, heightAt: (x: number, z: number) => number): void;
}

/**
 * A chase in progress: distance along the route, and where the target is now. `lx`/`lz`: where Kalki was last
 * frame (its speed, for a ram); `hitCd`: seconds before another ram counts; `surge`: seconds of a spurt after one.
 */
interface ChaseState { drone: Drone | null; route: Pt[]; lens: number[]; s: number; dir: number; started: boolean; x: number; z: number; lx?: number; lz?: number; hitCd?: number; surge?: number }

/** Roads a getaway can ride on: the campus and town roads and paved service roads. */
const GETAWAY_ROADS = /^(primary|secondary|tertiary|trunk|residential|unclassified|living_street|service)$/;

export class Missions {
  private c: MissionContext;
  /** Current mission (index into MISSIONS), or -1 in free roam. */
  index = -1;
  step = 0;
  hearts = MAX_HEARTS;
  heartsLost = 0;
  /** Seconds of play in this mission (dialogues and puzzles pause it). */
  seconds = 0;
  /** Coins earned in play this mission (quiz streaks, pick-ups, rings). */
  earned = 0;
  /** Countdown for a timed step (null: untimed). */
  timer: number | null = null;
  replay = false;
  private busy = false;
  private cooldown = 0;
  /** posted: the collider is in the physics world (a person who is not in the world has none). */
  private npcs = new Map<string, { p: Person; collider: RAPIER.Collider; home: Spot; posted: boolean }>();
  private beacon = new Beacon();
  private items: ItemObj[] = [];
  private device: { obj: THREE.Group; spot: Spot } | null = null;
  private rings: CheckRing[] = [];
  private ringAt = 0;
  /** The ring race has been joined (the first moment in Kalki during the drive step). */
  private ringsJoined = false;
  private patrols: Patrol[] = [];
  private chase: ChaseState | null = null;
  private stepGroup = new THREE.Group();
  private focus = new THREE.Vector3();
  private near: { kind: 'npc'; npc: string } | { kind: 'item'; item: ItemObj } | { kind: 'device' } | null = null;
  private combo = 0;
  /** Seconds left before the combo chain breaks. */
  private comboT = 0;
  /** Bonus coins floating around the current objective. */
  private coins: { obj: THREE.Object3D; x: number; z: number }[] = [];
  /** Step end times of this run, and the last split against the best run (s, − is ahead). */
  private splits: number[] = [];
  private split: number | null = null;
  /** A drone hunting Kalki during a drive step. */
  private pursuer: { drone: Drone; x: number; z: number; alarm: number; wait: number } | null = null;
  /** Riddle in play: the hidden answer, seconds since it was asked, hints shown, found (revealed). */
  private riddle: { obj: THREE.Group; spot: Spot; t: number; hint: number; seen: boolean } | null = null;
  /** Bumped on every step change so stale async work can tell it is out of date. */
  private epoch = 0;
  alarm = 0;
  /** This mission's bonus objectives. */
  bonus: BonusState[] = [];
  private coinsSpawned = 0;
  private coinsGot = 0;
  private turbos = 0;
  /** A drone's alarm went high without catching the player (a close call when it drops). */
  private closeCall = false;
  private tmp = new THREE.Vector3();
  /** Seconds left on a puzzle against the clock (null: none), and whether it ran out with the card open. */
  private puzzleTimer: number | null = null;
  private timedOut = false;
  /** How long E has been held on a hold step. */
  private holdT = 0;
  /** Seconds into a fading collect step (-1: none), and the materials that fade. */
  private fadeT = -1;
  private fadeMats: THREE.MeshStandardMaterial[] = [];
  /** 0..1: how much a fading step has turned the drizzle into a downpour (main reads it). */
  rainBoost = 0;
  /** Free roam with somewhere to go (story 2's long wait after mission 9). */
  roamGoal: { obj: string; sub: string; target: NavTarget } | null = null;
  /**
   * Failures (hearts lost) per step of the current mission, kept across retries so a player
   * stuck on one step gets help: more time, then a Skip button (decision 44).
   */
  private fails = new Map<number, number>();
  private failsFor = -1;
  /** Drone Hack's scout drone: every drone of this mission shows on the map (decision 13). */
  private scout = false;
  private locationPending = false;
  private alarmHigh = false;
  /** Floor height for people and items (steps, landings and terraces included). */
  private surface: { heightAt(x: number, z: number): number };
  /**
   * Frames until people and items re-measure the floor. Entrance steps for some buildings are
   * only built when the story first sends someone there, and the physics engine sees new
   * colliders after its next step: placements made before that land on the bare ground.
   */
  private resnapIn = 2;
  /** People walking a beat (applyBeats): the floor fix does not stop them. */
  private beatWalk = new Set<string>();

  constructor(c: MissionContext) {
    this.c = c;
    this.surface = walkSurface(c.ground, c.physics);
    c.scene.add(this.beacon.group, this.stepGroup);
    for (const n of NPCS) {
      const s = this.resolve(n.at, n.name);
      const p = new Person(c.scene, n.outfit, this.surface, c.physics, s.x, s.z, s.facing, n.name);
      if (n.extras) dressExtras(p.rig, n.extras);
      const collider = postGroups(c.physics.addCylinder(s.x, p.pos.y, s.z, 0.85, 0.32));
      this.npcs.set(n.id, { p, collider, home: s, posted: true });
    }
    this.castFor(null);
  }

  /** Characters who belong to certain missions only (NpcDef.missions): in the world for those, gone otherwise. */
  private castFor(d: MissionDef | null): void {
    for (const def of NPCS) {
      if (!def.missions) continue;
      const n = this.npcs.get(def.id);
      if (!n) continue;
      const on = !!d && def.missions.includes(d.id);
      n.p.hidden = !on;
      if (on && !n.posted) n.collider = postGroups(this.c.physics.addCylinder(n.p.pos.x, n.p.pos.y, n.p.pos.z, 0.85, 0.32));
      else if (!on && n.posted) this.c.physics.removeCollider(n.collider);
      n.posted = on;
    }
  }

  /** Moves a character's post (its collider) with them; someone not in the world has no post. */
  private repost(n: { p: Person; collider: RAPIER.Collider; posted: boolean }, x: number, y: number, z: number): void {
    if (n.posted) this.c.physics.removeCollider(n.collider);
    n.posted = !n.p.hidden;
    if (n.posted) n.collider = postGroups(this.c.physics.addCylinder(x, y, z, 0.85, 0.32));
  }

  /** Where a character stands and which way they face (for cutscene cameras); null if unknown. */
  /** Where the player looks: the person to talk to, or the item or device in reach (null: nothing in reach). */
  lookPoint(out: THREE.Vector3): THREE.Vector3 | null {
    const n = this.near;
    if (!n) return null;
    if (n.kind === 'npc') {
      const p = this.npcs.get(n.npc)?.p;
      return p ? out.copy(p.head) : null;
    }
    const obj = n.kind === 'item' ? n.item.obj : this.device?.obj;
    return obj ? obj.getWorldPosition(out) : null;
  }

  /** A story character's body (scenes.ts directs them). */
  actor(id: string): Person | null {
    return this.npcs.get(id)?.p ?? null;
  }

  /** Puts a story character somewhere for a scene, standing, or sitting on a seat (its collision post goes with them). */
  stageNpc(id: string, x: number, z: number, facing: number, seat: { x: number; y: number; z: number } | null): void {
    const n = this.npcs.get(id);
    if (!n) return;
    if (n.posted) this.c.physics.removeCollider(n.collider);
    n.posted = false;
    if (seat) n.p.sit(seat.x, seat.y, seat.z, facing);
    else n.p.place(x, z, facing);
    this.repost(n, n.p.pos.x, n.p.pos.y, n.p.pos.z);
  }

  /** Walks a story character to (x, z) for a scene; resolves once they are there (or after `limit` seconds). */
  walkNpc(id: string, x: number, z: number, speed: number, limit = 8): Promise<void> {
    const n = this.npcs.get(id);
    if (!n) return Promise.resolve();
    if (n.posted) this.c.physics.removeCollider(n.collider);
    n.posted = false;
    n.p.place(n.p.pos.x, n.p.pos.z, n.p.facing);
    n.p.runTo(x, z, speed);
    const t0 = performance.now();
    return new Promise((done) => {
      const tick = () => {
        if (!n.p.route || performance.now() - t0 > limit * 1000) {
          done();
          return;
        }
        window.setTimeout(tick, 100);
      };
      tick();
    });
  }

  /** Back to their post (a passer-by in a scene). */
  homeNpc(id: string): void {
    const n = this.npcs.get(id);
    if (n) this.placeNpc(id, n.home);
  }

  /** The collision posts of the story's people (cameras see past them). */
  postHandles(out: Set<number>): Set<number> {
    out.clear();
    for (const n of this.npcs.values()) if (n.posted) out.add(n.collider.handle);
    return out;
  }

  /** Where a scene is: its room's door from outside (or its middle), or its place outdoors. */
  private sceneSpot(def: SceneDef): Spot {
    if (def.room) {
      const marks = this.c.world.interiors.marks(def.room.building, def.room.room, def.room.floor ?? 0, def.room.near);
      const m = marks?.get('door:out') ?? marks?.get('centre');
      if (m) return { x: m.x, z: m.z, facing: m.facing };
      const r = this.c.world.interiors.room(def.room.building, def.room.room, def.room.floor ?? 0, def.room.near);
      if (r) return { x: r.x, z: r.z, facing: 0 };
    }
    return def.at ? this.resolve(def.at, 'scene') : { x: this.focus.x, z: this.focus.z, facing: 0 };
  }

  /** The player has reached a scene: inside its room, or within 5 m of its place. */
  private atScene(def: SceneDef, p: THREE.Vector3): boolean {
    if (def.room) return this.c.world.interiors.inRoom(def.room.building, def.room.room, p.x, p.y, p.z, def.room.floor ?? 0, -0.1, def.room.near);
    const s = this.sceneSpot(def);
    return Math.hypot(p.x - s.x, p.z - s.z) < 5;
  }

  /** Plays a scene step's scene, then moves on. */
  private async playScene(id: string): Promise<void> {
    const epoch = this.epoch;
    this.busy = true;
    this.refreshHud();
    await this.c.storyScene?.(id);
    this.busy = false;
    if (epoch === this.epoch) await this.advance();
  }

  npcSpot(id: string): { pos: THREE.Vector3; facing: () => number } | null {
    const n = this.npcs.get(id);
    return n ? { pos: n.p.pos, facing: () => n.p.facing } : null;
  }

  get people(): Person[] {
    return [...this.npcs.values()].map((n) => n.p);
  }

  get def(): MissionDef | null {
    return missionAt(this.index);
  }

  /** An optional side activity is under way (story 3's Tech Fest challenges). */
  get isSide(): boolean {
    return isSideIndex(this.index);
  }

  /** "Mission 4" or, for a side activity, its kicker (story 3: "Optional · Tech Fest"). */
  labelOf(index: number): string {
    return isSideIndex(index) ? this.c.sideKicker ?? 'Optional' : `Mission ${index + 1}`;
  }

  /**
   * Gives the people this mission does not need something to do (story 3: the leads' beats between missions, Mama
   * Mama's patrol). Anyone the mission talks to, quizzes or films stays where the mission puts them.
   */
  private applyBeats(d: MissionDef | null): void {
    this.beatWalk.clear();
    const beats = this.c.beats?.(d) ?? [];
    if (!beats.length) return;
    const need = castOf(d);
    for (const b of beats) {
      const n = this.npcs.get(b.npc);
      if (!n || n.p.hidden || need.has(b.npc)) continue;
      const a = this.resolve(b.at, b.npc);
      this.placeNpc(b.npc, a);
      if (!b.to) continue;
      const t = this.resolve(b.to, b.npc);
      // Walking a beat: no post (people step round the player and Kalki instead), and the floor fix leaves them be.
      if (n.posted) this.c.physics.removeCollider(n.collider);
      n.posted = false;
      n.p.route = [[a.x, a.z], [t.x, t.z]];
      this.beatWalk.add(b.npc);
    }
  }

  get stepDef(): Step | null {
    return this.def?.steps[this.step] ?? null;
  }

  /** Kalki may be driven: unlocked in the story, or past the "get in" step of Meet Kalki. */
  kartAllowed(): boolean {
    if (has(this.c.profile, 'kalki')) return true;
    const d = this.def;
    if (!d) return false;
    const k = d.steps.findIndex((s) => s.kind === 'kart');
    return k >= 0 && this.step >= k;
  }

  /** The step needs Kalki and the player is on foot. */
  get needsKart(): boolean {
    const s = this.stepDef;
    return !!s && (s.kind === 'drive' || s.kind === 'chase' || s.kind === 'kart') && !this.c.inKart();
  }

  // ------------------------------------------------------------------ flow

  /** Starts a mission (at a step, when resuming). */
  async begin(index: number, step = 0, replay = false): Promise<void> {
    this.epoch += 1;
    this.index = index;
    this.replay = replay;
    this.hearts = MAX_HEARTS;
    this.heartsLost = 0;
    this.seconds = 0;
    this.earned = 0;
    this.combo = 0;
    this.comboT = 0;
    this.splits = [];
    this.split = null;
    this.step = step;
    this.coinsSpawned = 0;
    this.coinsGot = 0;
    this.turbos = 0;
    this.closeCall = false;
    const d = this.def;
    this.bonus = d ? bonusFor(d, index).map((id) => ({ id, label: BONUS_LABEL[id], state: 'open' as const })) : [];
    // Resuming part-way: coins already missed, so "every coin" cannot be judged fairly.
    if (step > 0) this.bonus = this.bonus.map((b) => (b.id === 'allCoins' ? { ...b, state: 'failed' as const } : b));
    this.c.ui.setBonus(this.bonus.length ? this.bonus : null);
    if (this.failsFor !== index) {
      this.fails.clear();
      this.failsFor = index;
    }
    this.scout = !!d && this.c.profile.scout === index;
    if (this.scout) this.c.ui.toast(V2_TEXT.interlude.scout, 'good');
    if (d) this.roamGoal = null;
    if (!d) {
      this.clearStep();
      this.refreshHud();
      return;
    }
    // People back to their posts, then any moves the earlier steps made (and anyone this
    // mission meets somewhere new is already waiting there).
    this.castFor(d);
    for (const [id, n] of this.npcs) this.placeNpc(id, n.home);
    this.c.bike?.hide();
    this.c.rover?.hide();
    const met = new Set<string>();
    d.steps.forEach((s, i) => {
      if (s.kind !== 'talk') return;
      if (s.at && (i <= step || !met.has(s.npc))) this.placeNpc(s.npc, this.resolve(s.at, s.npc));
      met.add(s.npc);
    });
    this.applyBeats(d);
    if (step === 0 && d.kartAt && !this.c.inKart()) this.c.placeKart?.(d.kartAt.x, d.kartAt.z, d.kartAt.heading);
    // A side activity keeps the sky of whatever it interrupted.
    if (!this.isSide) this.c.onSky(d.sky);
    this.c.onBegin?.(index, step);
    // Mission 9: the quiet clues the player never found turn up silver on the board, unannounced.
    if (d.id === 'v2-whodunit') for (const q of QUIET_CLUES) this.c.clues?.find(q, 'silver', false);
    // The location card appears with the first step that is not a cutscene.
    this.locationPending = !!d.location;
    const epoch = this.epoch;
    // A mission that opens on a cutscene has its own opening; the standard intro shot would double it.
    if (d.steps[step]?.kind === 'cutscene' || d.steps[step]?.kind === 'scene') {
      // The cutscene is the opening.
    } else if (this.c.intro) await this.c.intro(d, index, step === 0 ? this.firstSpot(d) : null);
    else {
      this.c.ui.banner(`${this.labelOf(index)} · ${d.title}`, d.clock ? `${d.clock} — ${d.brief}` : d.brief);
      this.c.sound('objective');
    }
    if (epoch !== this.epoch) return;
    await this.enterStep();
  }

  /** Where a mission first sends the player (for the intro shot). */
  private firstSpot(d: MissionDef): { x: number; z: number } | null {
    for (const s of d.steps) {
      switch (s.kind) {
        case 'talk':
        case 'choose': {
          const n = this.npcs.get(s.npc);
          if (s.kind === 'talk' && s.at) return this.resolve(s.at, s.npc);
          if (n) return { x: n.p.pos.x, z: n.p.pos.z };
          break;
        }
        case 'collect': return this.resolve(s.items[0].at, s.items[0].label);
        case 'goto':
        case 'puzzle':
        case 'stealth': return this.resolve(s.at, s.kind);
        case 'drive':
        case 'chase': return { x: s.route[0][0], z: s.route[0][1] };
        default: break;
      }
    }
    return null;
  }

  /** Free roam (story finished, nothing chosen). */
  stop(): void {
    this.epoch += 1;
    this.index = -1;
    this.bonus = [];
    this.c.ui.setBonus(null);
    this.clearStep();
    this.castFor(null);
    // Free roam: the leads' beats for the day (story 3); everyone else stays where the last mission left them.
    this.applyBeats(null);
    this.refreshHud();
  }

  // ------------------------------------------------------------------ bonus objectives

  private bonusDone(id: BonusId): void {
    const b = this.bonus.find((x) => x.id === id);
    if (!b || b.state !== 'open') return;
    b.state = 'done';
    this.c.ui.setBonus(this.bonus);
    this.c.ui.toast(`Bonus ✓ ${b.label}`, 'good');
    this.c.sound('combo');
  }

  private bonusFail(id: BonusId): void {
    const b = this.bonus.find((x) => x.id === id);
    if (!b || b.state !== 'open') return;
    b.state = 'failed';
    this.c.ui.setBonus(this.bonus);
  }

  /** Kalki fired a mini-turbo (main reports it). */
  noteTurbo(): void {
    if (!this.def) return;
    this.turbos += 1;
    if (this.turbos >= 2) this.bonusDone('turbo2');
  }

  private at(x: number, z: number, lift = 1): THREE.Vector3 {
    return this.tmp.set(x, this.surface.heightAt(x, z) + lift, z);
  }

  /** Close calls: the alarm went past half and dropped back to nothing. */
  private watchClose(alarm: number, x: number, z: number): void {
    // MITRA notices when the alarm first passes 60% (and again only after it has cooled down).
    if (alarm > 0.6 && !this.alarmHigh) {
      this.alarmHigh = true;
      this.c.spotted?.();
    } else if (alarm < 0.25) this.alarmHigh = false;
    if (alarm > 0.55 && alarm < 1) this.closeCall = true;
    else if (this.closeCall && alarm < 0.04) {
      this.closeCall = false;
      const bonus = this.chain(10);
      this.c.profile.stats.closeCalls += 1;
      this.c.track?.('closeCall');
      this.c.ui.trick('CLOSE CALL!', `+${bonus}◈`);
      this.c.reward?.(this.at(x, z, 1.2), 'small', bonus);
    }
  }

  private placeNpc(id: string, s: Spot): void {
    const n = this.npcs.get(id);
    if (!n) return;
    // Remove the old post first, or the surface ray could land on it.
    if (n.posted) this.c.physics.removeCollider(n.collider);
    n.posted = false;
    n.p.place(s.x, s.z, s.facing);
    this.repost(n, s.x, n.p.pos.y, s.z);
    this.resnapIn = 2;
  }

  /** Puts people and this step's objects back on the real floor (see resnapIn). */
  private resnap(): void {
    for (const [id, n] of this.npcs) {
      // A seated person's standing spot is in front of their chair, often under a desk: the floor probe there finds
      // the desk top. A scene keeps its people where it put them.
      if (n.p.hidden || this.beatWalk.has(id) || n.p.seated || n.p.directed) continue;
      const y = this.surface.heightAt(n.p.pos.x, n.p.pos.z);
      if (Math.abs(y - n.p.pos.y) < 0.03) continue;
      if (n.posted) this.c.physics.removeCollider(n.collider);
      n.posted = false;
      n.p.place(n.p.pos.x, n.p.pos.z, n.p.facing);
      this.repost(n, n.p.pos.x, n.p.pos.y, n.p.pos.z);
    }
    const lift = (o: THREE.Object3D, extra = 0) => (o.position.y = this.surface.heightAt(o.position.x, o.position.z) + extra);
    for (const it of this.items) lift(it.obj);
    if (this.device) lift(this.device.obj);
    if (this.riddle) lift(this.riddle.obj);
    for (const k of this.coins) lift(k.obj, 0.9);
  }

  /**
   * Drones the T-scale could reach now (searchlight patrols, diving or not, and not already
   * knocked out). A patrol hangs 6 m up: only one diving at you comes within reach.
   */
  meleeDrones(out: Drone[]): Drone[] {
    out.length = 0;
    for (const pt of this.patrols) if (pt.drone.stun <= 0) out.push(pt.drone);
    return out;
  }

  /** Whether a drone is diving at the player right now (the counter is on). */
  get droneDiving(): boolean {
    return this.patrols.some((p) => !!p.dive);
  }

  /**
   * The T-scale struck a drone. Knocked out mid-dive is the counter: no zap, every alarm
   * cleared, a reward.
   */
  strikeDrone(drone: Drone, dir: THREE.Vector3, power: number): void {
    const pt = this.patrols.find((p) => p.drone === drone);
    if (!pt || drone.stun > 0) return;
    const wasDiving = !!pt.dive;
    if (pt.dive) {
      // Carry on from where it is: the knock offset takes over from the dive position.
      pt.dive = undefined;
      drone.knock.copy(drone.obj.position).sub(this.tmp.set(drone.ground.x, this.c.ground.heightAt(drone.ground.x, drone.ground.y) + drone.height, drone.ground.y));
      drone.divePos = null;
    }
    drone.strike(dir, power);
    drone.eyeScale = 1;
    for (const p of this.patrols) p.drone.alarm = 0;
    this.alarm = 0;
    // Knocked out, not slipped away: no "close call" for the alarm dropping.
    this.closeCall = false;
    this.c.ui.setSpotted(0);
    const at = drone.obj.position.clone();
    if (wasDiving) {
      const bonus = this.chain(15);
      this.c.profile.stats.closeCalls += 1;
      this.c.ui.trick('COUNTER!', `+${bonus}◈`);
      this.c.reward?.(at, 'medium', bonus);
    } else this.c.ui.trick('DRONE DOWN!', '');
  }

  /** The zap that took a heart: back to the edge of the patrol zone a moment later (after the hit has landed). */
  private repoAfter: { t: number; x: number; z: number; lx: number; lz: number } | null = null;

  private clearStep(): void {
    this.repoAfter = null;
    for (const o of [...this.stepGroup.children]) this.stepGroup.remove(o);
    this.items = [];
    this.coins = [];
    this.device = null;
    this.rings = [];
    this.ringAt = 0;
    this.ringsJoined = false;
    this.patrols = [];
    this.chase = null;
    this.pursuer = null;
    this.riddle = null;
    this.timer = null;
    this.alarm = 0;
    this.puzzleTimer = null;
    this.timedOut = false;
    this.holdT = 0;
    this.fadeT = -1;
    this.fadeMats = [];
    this.rainBoost = 0;
    this.c.doorCut?.(null, 0);
    this.c.ui.setTimer(null);
    this.c.ui.setSpotted(0);
  }

  private async enterStep(): Promise<void> {
    const epoch = ++this.epoch;
    this.clearStep();
    const d = this.def;
    const st = this.stepDef;
    if (!d) return;
    if (!st) {
      await this.complete();
      return;
    }
    this.saveCurrent();
    this.refreshHud();
    this.c.onStep?.(st);
    // Back on a timed step after failing it: say there is more time now.
    if (this.failsHere() > 0 && 'time' in st && st.time) this.c.ui.toast(V2_TEXT.easy.easier, 'good');
    if (this.locationPending && st.kind !== 'cutscene' && d.location) {
      this.locationPending = false;
      this.c.locationCard?.(d.clock, d.location);
    }
    switch (st.kind) {
      case 'radio': {
        this.busy = true;
        const v = VOICES[st.from] ?? { name: st.from, role: '' };
        this.c.sound('radioBeep');
        await this.c.introduce?.(st.from, null, true);
        await this.c.ui.dialog(v.name, v.role, st.lines, st.from);
        this.busy = false;
        if (st.clue) this.c.clues?.find(st.clue, 'gold');
        if (st.pin) {
          // Mark the line in the radio log, so pinning it to the board finds the clue.
          const log = this.c.profile.radioLog;
          const e = log[log.length - st.lines.length + st.pin.line];
          if (e) e.clue = st.pin.clue;
          saveProfile(this.c.profile);
        }
        if (epoch === this.epoch) await this.advance();
        return;
      }
      case 'read': {
        // A document: shown as cards titled with the document's name.
        this.busy = true;
        this.c.sound('paper');
        await this.c.ui.dialog(st.title, 'document', st.lines);
        this.busy = false;
        if (st.clue) this.c.clues?.find(st.clue, 'gold');
        if (epoch === this.epoch) await this.advance();
        return;
      }
      case 'board':
      case 'accuse': {
        this.busy = true;
        await (st.kind === 'accuse' ? this.c.accuse?.() : this.c.board?.());
        this.busy = false;
        if (st.kind === 'accuse') {
          this.earned += 60;
          this.c.moment?.('found');
        }
        if (epoch === this.epoch) await this.advance();
        return;
      }
      case 'checkpoint': {
        // The mission's reward unlock, early: the rest of the mission is played with it (story 3, mission 26).
        const p = this.c.profile;
        if (st.unlock && !p.unlocks.includes(st.unlock)) {
          p.unlocks.push(st.unlock);
          this.c.onUnlock(st.unlock);
          saveProfile(p);
        }
        if (epoch === this.epoch) await this.advance();
        return;
      }
      case 'decide': {
        // No wrong answer: the choice is saved, and the speaker answers with the matching lines.
        this.busy = true;
        const v = VOICES[st.from] ?? { name: st.from, role: '' };
        const i = await decide(this.c.ui, { title: v.name, question: st.question, options: st.options });
        this.c.profile.choices[st.key] = st.values[i];
        saveProfile(this.c.profile);
        this.c.sound('radioBeep');
        await this.c.ui.dialog(v.name, v.role, st.lines[i], st.from);
        this.busy = false;
        if (epoch === this.epoch) await this.advance();
        return;
      }
      case 'run': {
        // The character bolts for the place and stays there; the player sees it (the clue).
        this.busy = true;
        const n = this.npcs.get(st.npc);
        const to = this.resolve(st.to, st.npc);
        if (n) {
          if (n.posted) this.c.physics.removeCollider(n.collider);
          n.posted = false;
          n.p.runTo(to.x, to.z, 5.2);
        }
        if (st.clue) this.c.clues?.find(st.clue, 'gold');
        await new Promise<void>((r) => window.setTimeout(r, 2600));
        if (n) {
          const y = this.surface.heightAt(to.x, to.z);
          n.p.place(to.x, to.z, to.facing);
          this.repost(n, to.x, y, to.z);
        }
        this.busy = false;
        if (epoch === this.epoch) await this.advance();
        return;
      }
      case 'hold':
        await this.spawnDevice(st.at, st.label, st.model, epoch);
        break;
      case 'scene': {
        const sd = SCENES[st.id];
        if (!sd || !this.c.storyScene) {
          console.info(`Campus Quest: scene ${st.id} skipped (${sd ? 'no scene player' : 'no such scene'})`);
          if (epoch === this.epoch) await this.advance();
          return;
        }
        if (sd.start === 'now' || this.atScene(sd, this.focus)) {
          await this.playScene(st.id);
          return;
        }
        // Their people are already there, busy, as the player walks in.
        this.c.prestage?.(st.id);
        break;
      }
      case 'title': {
        this.busy = true;
        await this.c.title?.(d, this.index);
        this.busy = false;
        if (epoch === this.epoch) await this.advance();
        return;
      }
      case 'cutscene': {
        this.busy = true;
        if (this.c.cutscene) await this.c.cutscene(st.id);
        else console.info(`Campus Quest: cutscene ${st.id} skipped (no cutscene player)`);
        this.busy = false;
        if (epoch === this.epoch) await this.advance();
        return;
      }
      case 'stub': {
        // A piece of V2 that is not built yet (see TodoId in story/types.ts): say so and move on.
        console.info(`Campus Quest: ${st.todo} — ${st.note}`);
        if (import.meta.env.DEV) this.c.ui.toast(`[${st.todo}] ${st.note}`);
        if (epoch === this.epoch) await this.advance();
        return;
      }
      case 'talk':
        if (st.at) this.placeNpc(st.npc, this.resolve(st.at, st.npc));
        break;
      case 'collect': {
        this.timer = st.time ? this.eased(st.time) : null;
        const objs = await Promise.all(st.items.map((it) => itemModel(it.model)));
        if (epoch !== this.epoch) return;
        if (st.fade) {
          // Fading clues: every material of the items goes see-through, faded as the rain grows.
          this.fadeT = 0;
          for (const o of objs) o.traverse((m) => {
            const mat = (m as THREE.Mesh).material as THREE.MeshStandardMaterial | undefined;
            if (!mat || this.fadeMats.includes(mat)) return;
            mat.transparent = true;
            this.fadeMats.push(mat);
          });
        }
        st.items.forEach((def, i) => {
          const spot = this.resolve(def.at, def.label, true);
          const obj = objs[i];
          obj.position.set(spot.x, this.surface.heightAt(spot.x, spot.z), spot.z);
          obj.rotation.y = spot.facing;
          this.stepGroup.add(obj);
          this.items.push({ def, index: i, spot, obj, got: false });
        });
        break;
      }
      case 'goto':
        this.timer = st.time ? this.eased(st.time) : null;
        break;
      case 'quiz':
        if (!st.npc && st.at) await this.spawnDevice(st.at, st.title, 'panel', epoch);
        break;
      case 'puzzle':
        await this.spawnDevice(st.at, st.label, st.model, epoch);
        break;
      case 'stealth': {
        await this.spawnDevice(st.at, st.label, st.model, epoch);
        if (epoch !== this.epoch || !this.device) return;
        // A meeting point (a person waits there), not a thing to pick up.
        if (st.auto) this.device.obj.visible = false;
        const t = this.device.spot;
        for (let i = 0; i < st.drones; i += 1) {
          const a = (i / st.drones) * Math.PI * 2 + 0.6;
          const dist = 5 + i * 2.6;
          const drone = new Drone(3.3);
          this.stepGroup.add(drone.obj, drone.light);
          this.patrols.push({ drone, cx: t.x + Math.cos(a) * dist, cz: t.z + Math.sin(a) * dist, r: 4 + (i % 3) * 1.4, w: (i % 2 ? -1 : 1) * (0.55 + i * 0.07), phase: i * 1.7 });
        }
        break;
      }
      case 'drive': {
        this.timer = this.eased(st.time);
        const pts = resample(st.route, 30);
        pts.forEach((p, i) => {
          const q = pts[Math.min(pts.length - 1, i + 1)];
          const o = pts[Math.max(0, i - 1)];
          const ring = new CheckRing(p[0], this.c.ground.heightAt(p[0], p[1]), p[1], Math.atan2(q[0] - o[0], q[1] - o[1]));
          this.stepGroup.add(ring.obj);
          this.rings.push(ring);
        });
        if (st.pursuer) {
          // It starts a little behind the first stretch of road.
          const [ax, az] = st.route[0];
          const [bx, bz] = st.route[1];
          const l = Math.hypot(bx - ax, bz - az) || 1;
          const drone = new Drone(2.8);
          drone.height = 4.5;
          this.stepGroup.add(drone.obj, drone.light);
          this.pursuer = { drone, x: ax - ((bx - ax) / l) * 35, z: az - ((bz - az) / l) * 35, alarm: 0, wait: 2.5 };
        }
        break;
      }
      case 'chase': {
        this.timer = this.eased(st.time);
        // The target: a courier drone, Sumit's motorbike or story 3's rover (both owned by main, so they outlive the step).
        let drone: Drone | null = null;
        if (!this.chaseVehicle(st)) {
          drone = new Drone(2, false);
          drone.height = 3.2;
          this.stepGroup.add(drone.obj);
        }
        const lens = [0];
        for (let i = 1; i < st.route.length; i += 1) lens.push(lens[i - 1] + Math.hypot(st.route[i][0] - st.route[i - 1][0], st.route[i][1] - st.route[i - 1][1]));
        this.chase = { drone, route: st.route, lens, s: 0, dir: 1, started: false, x: st.route[0][0], z: st.route[0][1] };
        break;
      }
      case 'riddle': {
        const n = NPCS.find((x) => x.id === st.from);
        const v = n ? { name: n.name, role: n.role } : VOICES[st.from] ?? { name: st.from, role: '' };
        const person = this.npcs.get(st.from)?.p;
        const close = person && person.pos.distanceTo(this.focus) < 8;
        this.busy = true;
        if (close) this.c.converse?.(person);
        else this.c.sound('radioBeep');
        await this.c.ui.dialog(v.name, close ? v.role : 'on the radio', [`Riddle: "${st.riddle}"`, 'Work it out and go there. No marker this time — a hint comes if you need one.'], st.from);
        if (close) this.c.converse?.(null);
        this.busy = false;
        if (epoch !== this.epoch) return;
        const spot = this.resolve(st.answer, st.label, true);
        const obj = await itemModel(st.model);
        if (epoch !== this.epoch) return;
        obj.position.set(spot.x, this.surface.heightAt(spot.x, spot.z), spot.z);
        obj.visible = false;
        this.stepGroup.add(obj);
        this.riddle = { obj, spot, t: 0, hint: 0, seen: false };
        this.timer = st.time ? this.eased(st.time) : null;
        break;
      }
      case 'kart':
      case 'choose':
        break;
    }
    // Searchlight drones sweep around each item of a collect step.
    if (st.kind === 'collect' && st.drones && epoch === this.epoch) {
      this.items.slice(0, st.drones).forEach((it, i) => {
        const drone = new Drone(3.2);
        this.stepGroup.add(drone.obj, drone.light);
        this.patrols.push({ drone, cx: it.spot.x, cz: it.spot.z, r: 5 + (i % 2) * 1.5, w: (i % 2 ? -1 : 1) * 0.45, phase: i * 2.1 });
      });
    }
    if (st.kind === 'puzzle' && st.time) this.puzzleTimer = this.eased(st.time);
    if (st.kind === 'hold') this.holdT = 0;
    if (epoch === this.epoch) this.scatterCoins();
    this.resnapIn = 2;
    this.refreshHud();
  }

  /** A handful of bonus coins in a loose ring around the objective: grab them for the combo. */
  private scatterCoins(): void {
    const st = this.stepDef;
    if (!st || st.kind === 'radio' || st.kind === 'kart' || st.kind === 'chase') return;
    const { main } = this.targets(null);
    if (!main) return;
    const n = st.kind === 'drive' ? 0 : 4;
    const a0 = Math.random() * Math.PI * 2;
    for (let i = 0; i < n; i += 1) {
      const a = a0 + (i / n) * Math.PI * 2;
      const r = 6 + Math.random() * 7;
      const x = main.x + Math.cos(a) * r;
      const z = main.z + Math.sin(a) * r;
      if (DATA.buildings.some((b) => pointInPoly(x, z, b.pts))) continue;
      const obj = coinModel();
      obj.position.set(x, this.surface.heightAt(x, z) + 0.9, z);
      this.stepGroup.add(obj);
      this.coins.push({ obj, x, z });
      this.coinsSpawned += 1;
    }
  }

  /** Something good in a row: pick-up, ring, right answer, solved puzzle. Returns the coin bonus. */
  private chain(base: number): number {
    this.combo += 1;
    this.comboT = 9;
    this.c.ui.setCombo(this.combo);
    this.c.chime?.(this.combo);
    const stats = this.c.profile.stats;
    if (this.combo > stats.bestCombo) stats.bestCombo = this.combo;
    if (this.combo >= 4) this.bonusDone('combo4');
    const bonus = base + 5 * Math.min(this.combo - 1, 6);
    this.earned += bonus;
    return bonus;
  }

  /** Kalki stunts (air, mini-turbo): part of the mission's combo, or straight to the wallet in free roam. */
  stunt(base: number): number {
    if (this.def) return this.chain(base);
    this.c.profile.coins += base;
    this.c.ui.setCoins(this.c.profile.coins);
    return base;
  }

  private breakChain(): void {
    this.combo = 0;
    this.comboT = 0;
    this.c.ui.setCombo(0);
  }

  private async spawnDevice(at: Where, label: string, model: Parameters<typeof itemModel>[0], epoch: number): Promise<void> {
    const spot = this.resolve(at, label, true);
    const obj = await itemModel(model);
    if (epoch !== this.epoch) return;
    obj.position.set(spot.x, this.surface.heightAt(spot.x, spot.z), spot.z);
    obj.rotation.y = spot.facing;
    this.stepGroup.add(obj);
    this.device = { obj, spot };
  }

  private async advance(): Promise<void> {
    const d = this.def;
    if (d) {
      // Split against the best run at this step.
      this.splits[this.step] = this.seconds;
      const best = this.c.profile.splits[d.id]?.[this.step];
      this.split = best === undefined ? null : this.seconds - best;
      if (this.split !== null && Math.abs(this.split) >= 1) this.c.ui.toast(`Split ${this.split <= 0 ? '−' : '+'}${Math.abs(this.split).toFixed(1)} s vs your best`, this.split <= 0 ? 'good' : '');
    }
    this.step += 1;
    this.c.sound('objective');
    await this.enterStep();
  }

  private failsHere(): number {
    return this.fails.get(this.step) ?? 0;
  }

  /** A timed step's time: 50% longer for each failure on this step, up to double. */
  private eased(t: number): number {
    return t * (1 + 0.5 * Math.min(2, this.failsHere()));
  }

  private loseHeart(reason: string): boolean {
    this.fails.set(this.step, this.failsHere() + 1);
    this.closeCall = false;
    this.hearts -= 1;
    this.heartsLost += 1;
    this.breakChain();
    this.c.ui.setHearts(this.hearts, MAX_HEARTS);
    this.c.ui.toast(`${reason}  −♥`, 'bad');
    this.c.ui.hit();
    this.c.sound('knock');
    if (this.hearts <= 0) {
      void this.failed();
      return true;
    }
    return false;
  }

  private async failed(): Promise<void> {
    // The sunrise clock: a failed mission costs 3 minutes (never below 0).
    if (STORY_VERSION === 2) this.c.profile.minutes = Math.max(0, this.c.profile.minutes - 3);
    this.busy = true;
    this.clearStep();
    const from = this.lastCheckpoint();
    const retry = from > 0 ? V2_TEXT.clueUi.retryPart : 'Retry mission';
    // Stuck on the same step again and again: offer to skip it and carry on (decision 44).
    if (this.failsHere() >= 2) {
      const e = V2_TEXT.easy;
      const skip = (await decide(this.c.ui, { title: e.failTitle, question: e.stuck, options: [retry, e.skipPart] })) === 1;
      this.busy = false;
      await this.begin(this.index, skip ? this.step + 1 : from, this.replay);
      return;
    }
    await this.c.ui.message('Mission failed', 'You ran out of hearts. Every mission can be retried — the puzzles and questions change each time.', retry, 'bad');
    this.busy = false;
    await this.begin(this.index, from, this.replay);
  }

  /** The last checkpoint step at or before the current step (0: the start). Decision 15. */
  private lastCheckpoint(): number {
    const steps = this.def?.steps ?? [];
    for (let i = Math.min(this.step, steps.length - 1); i > 0; i -= 1) if (steps[i].kind === 'checkpoint') return i;
    return 0;
  }

  /** Par time; mission 10's tightens by 20% once the sunrise clock has no minutes to spare. */
  parOf(d: MissionDef): number {
    return d.id === 'v2-sunrise' && this.c.profile.minutes <= 0 ? Math.round(d.par * 0.8) : d.par;
  }

  private async complete(): Promise<void> {
    const d = this.def!;
    const p = this.c.profile;
    const index = this.index;
    const seconds = Math.round(this.seconds);
    const book = this.c.clues;
    // Clues missed in this mission: handed over as silver cards (never the quiet ones), by Asha in story 2
    // and by the mission's lead in story 3.
    if (book) {
      const missed = book.missedForAsha(d.id, QUIET_CLUES);
      if (missed.length) {
        this.busy = true;
        this.c.sound('radioBeep');
        const by = handoverBy(d.id);
        await this.c.ui.dialog(by.name, by.role, missed.map((c) => V2_TEXT.ashaFound[c.id] ?? c.text), by.id);
        for (const c of missed) book.find(c.id, 'silver');
        this.busy = false;
      }
    }
    // Stars: finish, no hearts lost, and par time (in a clue mission: every clue found gold).
    const par = this.parOf(d);
    const third = book && book.isClueMission(d.id) ? book.allGold(d.id) : seconds <= par;
    const stars = book ? 1 + (this.heartsLost === 0 ? 1 : 0) + (third ? 1 : 0) : starsFor(this.heartsLost, seconds, d.par);
    // The sunrise clock: beating par adds a minute.
    if (book && seconds <= par) p.minutes += 1;
    const prevStars = p.stars[d.id] ?? 0;
    // A side activity never moves the story; it pays in full the first time it is cleared.
    const side = isSideIndex(index);
    const first = !side && index >= p.story && !this.replay;
    const fullPay = first || (side && prevStars === 0);
    const levelBefore = levelOf(p.xp).level;
    const starBonus = Math.max(0, stars - prevStars) * 40;
    const perfect = stars === 3 ? 100 : 0;
    // Bonus objectives: the "keep" ones that held to the end count now.
    if (this.coinsSpawned > 0 && this.coinsGot >= this.coinsSpawned) this.bonusDone('allCoins');
    for (const b of this.bonus) if (b.state === 'open' && (b.id === 'noHints' || b.id === 'noMiss' || b.id === 'unseen')) b.state = 'done';
    const had = new Set(p.bonus[d.id] ?? []);
    const bonus = this.bonus.map((b) => ({ label: b.label, done: b.state === 'done', fresh: b.state === 'done' && !had.has(b.id) }));
    const bonusCoins = bonus.reduce((a, b) => a + (b.done ? (b.fresh ? BONUS_FIRST : BONUS_AGAIN) : 0), 0);
    const doneIds = this.bonus.filter((b) => b.state === 'done').map((b) => b.id);
    p.bonus[d.id] = [...new Set([...had, ...doneIds])];
    if (doneIds.length) this.c.track?.('bonus', doneIds.length);
    if (!side) this.c.track?.('mission');
    if (stars >= 3) this.c.track?.('threeStar');
    this.c.ui.setBonus(null);
    const coins = Math.round((fullPay ? d.reward.coins : d.reward.coins * 0.4) + this.earned + starBonus + perfect + bonusCoins);
    const xp = Math.round(fullPay ? d.reward.xp : d.reward.xp * 0.3) + Math.max(0, stars - prevStars) * 25;
    p.coins += coins;
    p.xp += xp;
    p.stars[d.id] = Math.max(prevStars, stars);
    const bestTime = p.best[d.id] === undefined || seconds < p.best[d.id];
    if (bestTime) {
      p.best[d.id] = seconds;
      p.splits[d.id] = [...this.splits];
    }
    this.breakChain();
    this.c.ui.setPar(null);
    if (!side) p.stats.missions += 1;
    p.stats.seconds += seconds;
    let newUnlock = false;
    for (const u of [...(d.reward.unlock ? [d.reward.unlock] : []), ...(d.reward.unlocks ?? [])]) {
      if (p.unlocks.includes(u)) continue;
      p.unlocks.push(u);
      newUnlock = true;
      this.c.onUnlock(u);
    }
    if (first) p.story = index + 1;
    if (p.scout === index) p.scout = null;
    this.fails.clear();
    this.failsFor = -1;
    this.scout = false;
    // The main mission a side activity interrupted waits in `current` for its turn.
    if (!side) p.current = null;
    saveProfile(p);
    this.clearStep();
    this.index = -1;
    this.refreshHud();
    this.c.sound('clue');
    await this.c.onComplete({
      mission: d, index, stars, prevStars, seconds, heartsLeft: this.hearts, coins, xp, levelBefore,
      levelAfter: levelOf(p.xp).level, newUnlock, replay: !first, bestTime, perfect: perfect > 0, bonus, bonusCoins,
    });
  }

  private saveCurrent(): void {
    if (this.index < 0 || this.replay) return;
    this.c.profile.current = { mission: this.index, step: this.step };
    saveProfile(this.c.profile);
  }

  /** Restart the current mission from its first step (pause menu). */
  async restart(): Promise<void> {
    if (this.index >= 0) await this.begin(this.index, 0, this.replay);
  }

  // ------------------------------------------------------------------ HUD

  refreshHud(): void {
    const ui = this.c.ui;
    const d = this.def;
    ui.setHearts(d ? this.hearts : MAX_HEARTS, MAX_HEARTS);
    // In a mission the wallet shows what this run has earned so far (paid out at the end).
    ui.setCoins(this.c.profile.coins + (d ? this.earned : 0));
    const lv = levelOf(this.c.profile.xp);
    ui.setXp(lv.level, lv.into / lv.need);
    if (!d) {
      ui.setMission('Free roam', '');
      if (this.roamGoal) ui.setObjective(this.roamGoal.obj, this.roamGoal.sub);
      else ui.setObjective('Explore the campus', 'Replay missions for stars (pause menu) · find memory shards · drive the time trial · race the go-karts (sign up at the desk by the fountain)');
      return;
    }
    ui.setMission(this.isSide ? `${this.labelOf(this.index)} · ${d.title}` : this.index < MISSION_COUNT ? `Mission ${this.index + 1} / ${MISSION_COUNT} · ${d.title}` : `Ending · ${d.title}`, d.clock);
    const st = this.stepDef;
    if (!st) return;
    const kart = this.needsKart ? ' — get in Kalki (K to call it)' : '';
    switch (st.kind) {
      case 'talk':
      case 'choose': {
        const n = NPCS.find((x) => x.id === st.npc);
        ui.setObjective(st.kind === 'talk' && st.obj ? st.obj : `Talk to ${n?.name ?? st.npc}`, n?.role ?? '');
        break;
      }
      case 'quiz': {
        const n = NPCS.find((x) => x.id === st.npc);
        ui.setObjective(st.obj ?? `Talk to ${n?.name ?? ''}`, st.title);
        break;
      }
      case 'collect': {
        const left = this.items.filter((i) => !i.got).length;
        ui.setObjective(st.obj, `${this.items.length - left} / ${st.items.length} · on foot press E, in Kalki drive through them`);
        break;
      }
      case 'goto':
      case 'puzzle':
      case 'stealth':
        ui.setObjective(st.obj, st.kind === 'stealth' ? 'Stay out of the searchlights' : '');
        break;
      case 'drive':
        ui.setObjective(st.obj + kart, `Rings ${this.ringAt} / ${this.rings.length}`);
        break;
      case 'chase':
        if (st.bike) ui.setObjective(st.obj + kart, this.chase?.started ? V2_TEXT.m10.chaseSub : V2_TEXT.m10.chaseWait);
        else ui.setObjective(st.obj + kart, this.chase?.started ? 'Get right up to it!' : 'It is waiting — get close in Kalki');
        break;
      case 'kart':
        ui.setObjective(st.obj, 'Walk up to Kalki and press E');
        break;
      case 'riddle': {
        const r = this.riddle;
        const t1 = this.hintTimes(st)[0];
        const sub = !r ? '' : r.hint >= 2 ? `Hint: ${st.hints[1]} (marked)` : r.hint === 1 ? `Hint: ${st.hints[0]}` : `Crack it before the hint (${Math.max(0, Math.ceil(t1 - r.t))} s) for a bonus`;
        ui.setObjective(`“${st.riddle}”`, sub);
        break;
      }
      case 'hold':
        ui.setObjective(st.obj, st.prompt);
        break;
      case 'race':
        ui.setObjective(st.obj, this.busy ? '' : 'Sign up at the Automobile Club desk by the start line (main road, by the fountain)');
        break;
      case 'scene': {
        const sd = SCENES[st.id];
        // While it plays (or one that plays at once), nothing to do but watch.
        if (sd?.obj && sd.start === 'enter' && !this.busy) ui.setObjective(sd.obj, sd.label ?? '');
        else ui.setObjective('', '');
        break;
      }
      case 'title':
      case 'radio':
      case 'read':
      case 'cutscene':
      case 'stub':
      case 'board':
      case 'accuse':
      case 'decide':
      case 'checkpoint':
      case 'run':
        break;
    }
  }

  /** Seconds until the first and second riddle hints. */
  private hintTimes(st: Extract<Step, { kind: 'riddle' }>): [number, number] {
    return st.time ? [st.time * 0.35, st.time * 0.65] : [40, 80];
  }

  /** The current navigation target and any secondary markers. */
  targets(kart: THREE.Vector3 | null): { main: NavTarget | null; extra: NavTarget[] } {
    const r = this.stepTargets(kart);
    if (!this.scout || (!this.patrols.length && !this.pursuer)) return r;
    // The scout drone marks every enemy drone.
    const extra = r.extra.slice();
    for (const pt of this.patrols) extra.push({ x: pt.drone.ground.x, z: pt.drone.ground.y, label: '', danger: true });
    if (this.pursuer) extra.push({ x: this.pursuer.x, z: this.pursuer.z, label: '', danger: true });
    return { main: r.main, extra };
  }

  private stepTargets(kart: THREE.Vector3 | null): { main: NavTarget | null; extra: NavTarget[] } {
    const st = this.stepDef;
    if (!st) return { main: this.index < 0 && this.roamGoal ? this.roamGoal.target : null, extra: [] };
    const p = this.focus;
    switch (st.kind) {
      case 'talk':
      case 'choose':
      case 'quiz': {
        if (st.kind === 'quiz' && !st.npc && this.device) return { main: { x: this.device.spot.x, z: this.device.spot.z, label: st.title }, extra: [] };
        const n = this.npcs.get(st.npc);
        return n ? { main: { x: n.p.pos.x, z: n.p.pos.z, label: n.p.name }, extra: [] } : { main: null, extra: [] };
      }
      case 'collect': {
        const left = this.items.filter((i) => !i.got);
        left.sort((a, b) => Math.hypot(a.spot.x - p.x, a.spot.z - p.z) - Math.hypot(b.spot.x - p.x, b.spot.z - p.z));
        const nav = left.map((i) => ({ x: i.spot.x, z: i.spot.z, label: i.def.label }));
        return { main: nav[0] ?? null, extra: nav.slice(1) };
      }
      case 'goto': {
        const s = this.resolve(st.at, st.label);
        return { main: { x: s.x, z: s.z, label: st.label }, extra: [] };
      }
      case 'puzzle':
      case 'stealth':
        return this.device ? { main: { x: this.device.spot.x, z: this.device.spot.z, label: st.label }, extra: [] } : { main: null, extra: [] };
      case 'drive':
      case 'chase':
      case 'kart': {
        if (this.needsKart && kart) return { main: { x: kart.x, z: kart.z, label: 'Kalki' }, extra: [] };
        if (st.kind === 'drive') {
          const r = this.rings[this.ringAt];
          return r ? { main: { x: r.x, z: r.z, label: `Ring ${this.ringAt + 1}` }, extra: this.rings.slice(this.ringAt + 1, this.ringAt + 3).map((q) => ({ x: q.x, z: q.z, label: '' })) } : { main: null, extra: [] };
        }
        if (st.kind === 'chase' && this.chase) {
          const ch = this.chase;
          return { main: { x: ch.x, z: ch.z, label: st.target === 'rover' ? ROVER_LABEL : st.bike ? V2_TEXT.m10.bikeLabel : 'Courier drone' }, extra: [] };
        }
        return { main: null, extra: [] };
      }
      case 'riddle': {
        const r = this.riddle;
        return r && r.hint >= 2 ? { main: { x: r.spot.x, z: r.spot.z, label: st.label }, extra: [] } : { main: null, extra: [] };
      }
      case 'hold':
        return this.device ? { main: { x: this.device.spot.x, z: this.device.spot.z, label: st.label }, extra: [] } : { main: null, extra: [] };
      case 'race': {
        const s = this.busy ? null : this.c.raceStart?.();
        return s ? { main: { x: s.x, z: s.z, label: 'Race registration desk' }, extra: [] } : { main: null, extra: [] };
      }
      case 'scene': {
        const sd = SCENES[st.id];
        if (!sd || sd.start === 'now' || this.busy) return { main: null, extra: [] };
        const s = this.sceneSpot(sd);
        return { main: { x: s.x, z: s.z, label: sd.label ?? '' }, extra: [] };
      }
      case 'title':
      case 'radio':
      case 'read':
      case 'cutscene':
      case 'stub':
      case 'board':
      case 'accuse':
      case 'decide':
      case 'checkpoint':
      case 'run':
        return { main: null, extra: [] };
    }
  }

  /** Prompt currently shown (touch controls mirror it). */
  promptText: string | null = null;

  // ------------------------------------------------------------------ per frame

  update(dt: number, playing: boolean, focus: THREE.Vector3, interactPressed: boolean, kartPos: THREE.Vector3 | null, interactHeld = false): void {
    this.focus.copy(focus);
    const t = performance.now() / 1000;
    if (playing && this.resnapIn > 0 && --this.resnapIn === 0) this.resnap();
    if (this.c.ui.modal || this.busy) this.cooldown = 0.35;
    else this.cooldown = Math.max(0, this.cooldown - dt);
    const st = this.stepDef;
    const live = playing && !this.busy && !!st;
    if (live) this.seconds += dt;
    const inKart = this.c.inKart();

    for (const it of this.items) {
      if (it.got) continue;
      animateItem(it.obj, t, it.index);
      // Clue objects sparkle softly within 6 m.
      if (it.def.clue) {
        const glow = it.obj.getObjectByName('glow');
        if (glow) glow.scale.setScalar(Math.hypot(focus.x - it.spot.x, focus.z - it.spot.z) < 6 ? 1.6 + Math.sin(t * 7 + it.index) * 0.45 : 1);
      }
    }
    // Fading clues: gone after 90 s of play, as the rain grows (missed ones come back silver from Asha).
    if (this.fadeT >= 0 && playing && !this.busy) {
      this.fadeT += dt;
      const f = Math.min(1, this.fadeT / FADE_TIME);
      this.rainBoost = f;
      for (const m of this.fadeMats) m.opacity = 1 - f * f;
      if (f >= 1) {
        this.fadeT = -1;
        for (const it of this.items) if (!it.got) {
          it.got = true;
          it.obj.visible = false;
        }
        const st0 = this.stepDef;
        if (st0?.kind === 'collect') {
          this.c.ui.toast(st0.obj, 'bad');
          void this.advance();
          return;
        }
      }
    }
    // A puzzle against the clock keeps counting while its card is open (M3: the drone at the door).
    const pst = this.stepDef;
    if (this.puzzleTimer !== null && pst?.kind === 'puzzle' && pst.time && (playing || this.busy)) {
      this.puzzleTimer -= dt;
      this.c.ui.setTimer(this.puzzleTimer);
      if (pst.cutDoor) {
        const door = this.resolve(pst.cutDoor, 'door');
        this.c.doorCut?.(door, 1 - Math.max(0, this.puzzleTimer) / pst.time);
      }
      if (this.puzzleTimer <= 0) {
        this.puzzleTimer = null;
        if (this.busy) {
          // The card is open: end it as a failure (useDevice takes the heart once).
          this.timedOut = true;
          this.c.ui.abortModal();
        } else if (!this.loseHeart(V2_TEXT.clueUi.doorCut)) void this.enterStep();
        return;
      }
    }
    if (this.device) animateItem(this.device.obj, t, 0);

    // Combo chain decays; bonus coins spin and get picked up; the three-star clock.
    if (live) {
      if (this.comboT > 0) {
        this.comboT -= dt;
        if (this.comboT <= 0) this.breakChain();
      }
      for (let i = this.coins.length - 1; i >= 0; i -= 1) {
        const k = this.coins[i];
        k.obj.rotation.y = t * 3 + i;
        if (Math.hypot(focus.x - k.x, focus.z - k.z) < (inKart ? 3 : 1.8)) {
          this.stepGroup.remove(k.obj);
          this.coins.splice(i, 1);
          this.coinsGot += 1;
          this.c.profile.stats.coinsGrabbed += 1;
          this.c.track?.('coin');
          const bonus = this.chain(5);
          this.c.sound('pickup');
          this.c.reward?.(this.tmp.copy(k.obj.position), 'small', bonus);
          this.c.ui.toast(`+${bonus}◈${this.combo > 1 ? `  combo ×${this.combo}` : ''}`, 'good');
        }
      }
    }
    const d = this.def;
    if (d) this.c.ui.setCoins(this.c.profile.coins + this.earned);
    if (d) this.c.ui.setPar({ left: this.parOf(d) - this.seconds, hearts: this.heartsLost === 0, vsBest: this.split });
    else this.c.ui.setPar(null);

    // Beacon over the objective.
    const { main } = this.targets(kartPos);
    const showBeacon = !!main && st?.kind !== 'drive' && st?.kind !== 'chase';
    if (main && showBeacon) {
      const y = this.surface.heightAt(main.x, main.z);
      const tall = st?.kind === 'talk' || st?.kind === 'quiz' || st?.kind === 'choose' ? 2.15 : 1.9;
      this.beacon.set(main.x, y, main.z, Math.hypot(focus.x - main.x, focus.z - main.z), t, tall);
    }
    this.beacon.group.visible = showBeacon;

    // Step logic.
    this.near = null;
    let prompt: string | null = null;
    if (live && st) {
      const reachK = inKart ? 3.4 : REACH;
      const d2 = (x: number, z: number) => Math.hypot(focus.x - x, focus.z - z);
      switch (st.kind) {
        case 'talk':
        case 'choose':
        case 'quiz': {
          if (st.kind === 'quiz' && !st.npc) {
            if (this.device && d2(this.device.spot.x, this.device.spot.z) < REACH + 0.6 && !inKart) {
              this.near = { kind: 'device' };
              prompt = `Begin: ${st.title}`;
            }
            break;
          }
          const n = this.npcs.get(st.npc);
          if (n && n.p.pos.distanceTo(focus) < REACH + 0.6 && !inKart) {
            this.near = { kind: 'npc', npc: st.npc };
            prompt = `Talk to ${n.p.name}`;
          } else if (n && inKart && n.p.pos.distanceTo(focus) < 7) prompt = 'Get out of Kalki to talk (E)';
          break;
        }
        case 'collect': {
          if (this.patrols.length) this.updateDrones(dt, t, focus, inKart);
          for (const it of this.items) {
            if (it.got) continue;
            const d = d2(it.spot.x, it.spot.z);
            if (inKart && d < reachK) {
              this.collect(it, st);
              break;
            }
            if (!inKart && d < REACH) {
              this.near = { kind: 'item', item: it };
              prompt = `${st.verb}: ${it.def.label}`;
              break;
            }
          }
          break;
        }
        case 'goto': {
          const s = this.resolve(st.at, st.label);
          if (d2(s.x, s.z) < (inKart ? 7 : 4)) {
            this.c.ui.toast(`${st.label} ✓`, 'good');
            void this.advance();
            return;
          }
          break;
        }
        case 'scene': {
          // Walked into the scene's room (or up to its place): it plays.
          const sd = SCENES[st.id];
          if (sd && !this.busy && this.atScene(sd, focus)) {
            void this.playScene(st.id);
            return;
          }
          break;
        }
        case 'race': {
          // At the registration desk by the start line: sign up (E) and the race begins. Any finish moves the story
          // on; quitting starts the step again; "not now" at the desk leaves it as it was.
          const s = this.c.raceStart?.();
          if (s && this.c.race && d2(s.x, s.z) < (inKart ? 6 : 2.6)) {
            prompt = 'Sign up for the Go-Kart Grand Prix';
            if (interactPressed && this.cooldown <= 0) {
              const epoch = this.epoch;
              this.busy = true;
              this.refreshHud();
              void this.c.race().then((r) => {
                this.busy = false;
                this.cooldown = 0.5;
                if (epoch !== this.epoch) return;
                if (r && !r.quit) {
                  this.earned += [120, 80, 60, 40, 30, 20][r.place - 1] ?? 20;
                  void this.advance();
                } else if (r) void this.enterStep();
                else this.refreshHud();
              });
              return;
            }
          }
          break;
        }
        case 'puzzle':
          if (this.device && d2(this.device.spot.x, this.device.spot.z) < REACH + 0.4) {
            if (inKart) prompt = 'Get out of Kalki to use it (E)';
            else {
              this.near = { kind: 'device' };
              prompt = `Use: ${st.label}`;
            }
          }
          break;
        case 'stealth':
          this.updateDrones(dt, t, focus, inKart);
          if (st.auto && this.device && d2(this.device.spot.x, this.device.spot.z) < 3.6) {
            this.c.ui.toast(`${st.label} ✓`, 'good');
            this.c.moment?.('found');
            this.c.reward?.(this.at(this.device.spot.x, this.device.spot.z), 'big', 0);
            void this.advance();
            return;
          }
          if (!st.auto && this.device && d2(this.device.spot.x, this.device.spot.z) < REACH + 0.4) {
            if (inKart) prompt = 'Get out of Kalki to take it (E)';
            else {
              this.near = { kind: 'device' };
              prompt = `Take: ${st.label}`;
            }
          }
          break;
        case 'drive': {
          // The race starts where Kalki joins it: rings already behind the kart then (Kalki called to
          // the workshop sits beside ring 2, with ring 1 back down the road) are not owed, so nobody
          // has to turn round for them.
          if (inKart && !this.ringsJoined) {
            this.ringsJoined = true;
            this.skipRingsBehind(focus);
          }
          // Through the next ring; or, a near miss, straight through the one after it: the missed
          // ring is given up (no coins, the combo breaks) instead of a drive back for it.
          let r = this.rings[this.ringAt];
          const after = this.rings[this.ringAt + 1];
          if (r && after && inKart && d2(r.x, r.z) >= 4.4 && d2(after.x, after.z) < 4.4) {
            this.ringAt += 1;
            this.breakChain();
            this.c.ui.toast('Missed a ring', 'bad');
            r = after;
          }
          if (r && inKart && d2(r.x, r.z) < 4.4) {
            this.ringAt += 1;
            const got = this.chain(3);
            this.c.track?.('ring');
            this.c.sound('switch');
            this.c.reward?.(this.at(r.x, r.z, 1.6), 'small', got);
            if (this.ringAt >= this.rings.length) {
              this.c.ui.toast('All rings! ✓', 'good');
              void this.advance();
              return;
            }
            this.refreshHud();
          }
          this.rings.forEach((q, i) => q.setState(i < this.ringAt ? 'done' : i === this.ringAt ? 'next' : 'later', t));
          if (this.pursuer && this.updatePursuer(dt, t, focus, inKart)) return;
          break;
        }
        case 'chase':
          if (this.updateChase(dt, t, focus, inKart)) return;
          break;
        case 'kart':
          if (inKart) {
            this.c.ui.toast('Kalki is running! ✓', 'good');
            void this.advance();
            return;
          }
          break;
        case 'riddle': {
          const r = this.riddle;
          if (!r) break;
          r.t += dt;
          const [t1, t2] = this.hintTimes(st);
          if (r.hint < 1 && r.t >= t1) {
            r.hint = 1;
            this.bonusFail('noHints');
            this.c.sound('radioBeep');
            this.c.ui.toast(`Hint: ${st.hints[0]}`);
          }
          if (r.hint < 2 && r.t >= t2) {
            r.hint = 2;
            this.c.sound('radioBeep');
            this.c.ui.toast(`Hint: ${st.hints[1]} — marked on your map`);
          }
          if (Math.floor(r.t) !== Math.floor(r.t - dt)) this.refreshHud();
          const d = d2(r.spot.x, r.spot.z);
          // The answer only shows itself when you are there.
          if (!r.seen && d < 16) {
            r.seen = true;
            r.obj.visible = true;
            this.c.sound('clue');
            this.c.ui.toast('This is the place! Find it…', 'good');
          }
          if (r.seen) animateItem(r.obj, t, 3);
          if (r.seen && ((inKart && d < reachK) || (!inKart && d < REACH && interactPressed && this.cooldown <= 0))) {
            const bonus = this.chain(r.hint === 0 ? 60 : r.hint === 1 ? 30 : 10);
            this.c.profile.stats.correct += 1;
            this.c.track?.('correct');
            this.c.sound('pickup');
            this.c.reward?.(this.at(r.spot.x, r.spot.z), 'big', bonus);
            this.c.ui.toast(`${r.hint === 0 ? 'Riddle cracked — no hints!' : 'Riddle solved!'}  ${st.label} ✓  +${bonus}◈`, 'good');
            this.c.moment?.('solved');
            void this.advance();
            return;
          }
          if (r.seen && !inKart && d < REACH) prompt = `Take: ${st.label}`;
          break;
        }
        case 'hold': {
          if (this.patrols.length) this.updateDrones(dt, t, focus, inKart);
          if (!this.device || d2(this.device.spot.x, this.device.spot.z) > REACH + 0.4) {
            this.holdT = Math.max(0, this.holdT - dt * 2);
            break;
          }
          if (inKart) {
            prompt = 'Get out of Kalki to use it (E)';
            break;
          }
          this.holdT = interactHeld ? this.holdT + dt : Math.max(0, this.holdT - dt * 2);
          prompt = `${st.prompt} · ${Math.round(Math.min(1, this.holdT / st.seconds) * 100)}%`;
          if (this.holdT >= st.seconds) {
            this.c.sound('unlock');
            this.c.moment?.('solved');
            this.c.reward?.(this.at(this.device.spot.x, this.device.spot.z), 'big', this.chain(30));
            this.device.obj.visible = false;
            void this.advance();
            return;
          }
          break;
        }
        case 'radio':
        case 'read':
        case 'cutscene':
        case 'stub':
        case 'board':
        case 'accuse':
        case 'decide':
        case 'checkpoint':
        case 'run':
          break;
      }
      // Step timer (drive and chase only count while in Kalki; the chase once it has started).
      if (this.timer !== null) {
        const counting = st.kind === 'drive' ? inKart : st.kind === 'chase' ? !!this.chase?.started : true;
        if (counting) this.timer -= dt;
        this.c.ui.setTimer(this.timer);
        if (this.timer <= 0) {
          if (!this.loseHeart('Out of time!')) void this.enterStep();
          return;
        }
      }
    } else if (st?.kind === 'stealth') {
      // Keep the drones drawn while a dialogue is open.
      for (const pt of this.patrols) pt.drone.place(pt.drone.ground.x, pt.drone.ground.y, this.c.ground.heightAt(pt.drone.ground.x, pt.drone.ground.y), pt.drone.obj.rotation.y, t);
    }
    this.promptText = prompt;
    this.c.ui.setPrompt(prompt);
    if (interactPressed && this.near && this.cooldown <= 0 && st) {
      const n = this.near;
      if (n.kind === 'item' && st.kind === 'collect') this.collect(n.item, st);
      else if (n.kind === 'npc') void this.talk(st);
      else if (n.kind === 'device') void this.useDevice(st);
    }
  }

  private updateDrones(dt: number, t: number, focus: THREE.Vector3, inKart: boolean): void {
    // A zap took a heart a moment ago: now back to the edge of the patrol zone.
    if (this.repoAfter) {
      this.repoAfter.t -= dt;
      if (this.repoAfter.t <= 0) {
        const r = this.repoAfter;
        this.repoAfter = null;
        this.c.reposition(r.x, r.z, r.lx, r.lz);
        return;
      }
    }
    let alarm = 0;
    let diving = this.patrols.find((p) => p.dive) ?? null;
    for (const pt of this.patrols) {
      const a = pt.phase + pt.w * t;
      const x = pt.cx + Math.cos(a) * pt.r;
      const z = pt.cz + Math.sin(a) * pt.r;
      const heading = Math.atan2(-Math.sin(a) * Math.sign(pt.w), Math.cos(a) * Math.sign(pt.w));
      const d = pt.drone;
      const gy = this.c.ground.heightAt(x, z);
      d.tick(dt);
      if (pt.dive) {
        if (this.updateDive(pt, dt, t, focus, x, z, gy)) return;
        alarm = 1;
        continue;
      }
      // Knocked out by the T-scale: blind until it reboots.
      const dist = Math.hypot(focus.x - x, focus.z - z);
      const inside = d.stun <= 0 && !this.repoAfter && dist < d.radius + (inKart ? 0.6 : 0) && !(!inKart && this.c.hidden?.(d.obj.position, dist, d.radius));
      // While one drone dives the others hold off (one attacker at a time).
      if (d.stun > 0) d.alarm = 0;
      else if (!diving) d.alarm = THREE.MathUtils.clamp(d.alarm + (inside ? dt * 1.5 : -dt * 0.9), 0, 1);
      d.place(x, z, gy, heading, t);
      alarm = Math.max(alarm, d.alarm);
      // Alarm full: it dives at you to zap. On foot a well-timed T-scale swing knocks it out first;
      // in Kalki there is no swinging, so it zaps.
      if (d.alarm >= 1 && !diving) {
        const side = new THREE.Vector3(d.obj.position.x - focus.x, 0, d.obj.position.z - focus.z);
        if (side.lengthSq() < 1e-4) side.set(1, 0, 0);
        side.normalize();
        pt.dive = { t: 0, from: d.obj.position.clone(), side };
        diving = pt;
        this.c.sound('droneDive');
      }
    }
    this.alarm = alarm;
    this.c.ui.setSpotted(alarm);
    if (alarm > 0.5) this.bonusFail('unseen');
    this.watchClose(alarm, focus.x, focus.z);
  }

  /**
   * One dive: it leaves its patrol, swoops over you and comes in at chest height, eye flashing,
   * then zaps. True when the zap ended the mission (out of hearts).
   */
  private updateDive(pt: Patrol, dt: number, t: number, focus: THREE.Vector3, x: number, z: number, gy: number): boolean {
    const dv = pt.dive!;
    const d = pt.drone;
    dv.t += dt;
    const f = Math.min(1, dv.t / DIVE_TIME);
    // It comes from the side it was on: down to chest height three metres off, then straight in
    // to a metre short of your chest (both follow you if you move).
    const pos = (d.divePos ??= new THREE.Vector3());
    const cy = focus.y + 1.35;
    if (f < DIVE_SWOOP) {
      // The swoop: a curve from the patrol, over a point above halfway, to the approach point.
      const e = smooth01(f / DIVE_SWOOP);
      const u = 1 - e;
      const ax = focus.x + dv.side.x * 3.2;
      const az = focus.z + dv.side.z * 3.2;
      const ctrlY = Math.max(dv.from.y, cy) + 0.8;
      pos.set(
        u * u * dv.from.x + 2 * u * e * ((dv.from.x + ax) / 2) + e * e * ax,
        u * u * dv.from.y + 2 * u * e * ctrlY + e * e * (cy + 0.25),
        u * u * dv.from.z + 2 * u * e * ((dv.from.z + az) / 2) + e * e * az,
      );
    } else {
      // The lunge: speeding up straight at you.
      const g = (f - DIVE_SWOOP) / (1 - DIVE_SWOOP);
      const k = 3.2 - 2.15 * g * g;
      pos.set(focus.x + dv.side.x * k, cy + 0.25 * (1 - g), focus.z + dv.side.z * k);
    }
    d.alarm = 1;
    // The eye flashes faster as it closes in.
    d.eyeScale = Math.sin(t * (14 + 30 * f)) > 0 ? 1.8 : 0.6;
    d.place(x, z, gy, Math.atan2(focus.x - pos.x, focus.z - pos.z), t);
    if (f < 1) return false;
    // The zap: a heart gone, and it climbs back to its patrol.
    const from = pos.clone();
    pt.dive = undefined;
    d.knock.copy(pos).sub(this.tmp.set(x, gy + d.height, z));
    d.divePos = null;
    d.eyeScale = 1;
    for (const p of this.patrols) p.drone.alarm = 0;
    this.c.zap?.(from, new THREE.Vector3(focus.x, focus.y + 1.2, focus.z));
    if (this.loseHeart('Spotted by a drone!')) return true;
    // Back to the edge of the patrol zone (the device, or the nearest item left), on the side the
    // player came from, once the hit has been seen.
    let s: Spot | null = this.device?.spot ?? null;
    if (!s) {
      let best = Infinity;
      for (const it of this.items) {
        const dd = Math.hypot(it.spot.x - focus.x, it.spot.z - focus.z);
        if (!it.got && dd < best) {
          best = dd;
          s = it.spot;
        }
      }
    }
    if (s) {
      let dx = focus.x - s.x;
      let dz = focus.z - s.z;
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      this.repoAfter = { t: 0.8, x: s.x + dx * 26, z: s.z + dz * 26, lx: s.x, lz: s.z };
    }
    return false;
  }

  /**
   * The hunter drone: closes in fast from far away, hangs on your tail at a little under
   * Kalki's top speed (outrun it on the straights, it gains on corners and crashes). Sitting
   * in its light fills the alarm; a full alarm costs a heart and knocks it back.
   */
  private updatePursuer(dt: number, t: number, focus: THREE.Vector3, inKart: boolean): boolean {
    const p = this.pursuer!;
    const dx = focus.x - p.x;
    const dz = focus.z - p.z;
    const d = Math.hypot(dx, dz) || 1;
    // A head start: it lifts off a couple of seconds after you get going.
    if (inKart && p.wait > 0) {
      p.wait -= dt;
      if (p.wait <= 0) {
        this.c.ui.toast('A drone is on your tail — GO!', 'bad');
        this.c.sound('whoosh');
      }
    }
    if (inKart && p.wait <= 0) {
      const speed = d > 40 ? 19 : d > 10 ? 13.2 : 10.5;
      const step = Math.min(d - 1.5, speed * dt);
      if (step > 0) {
        p.x += (dx / d) * step;
        p.z += (dz / d) * step;
      }
      p.alarm = THREE.MathUtils.clamp(p.alarm + (d < 6 ? dt * 0.8 : -dt * 0.45), 0, 1);
    }
    p.drone.alarm = p.alarm;
    p.drone.place(p.x, p.z, this.c.ground.heightAt(p.x, p.z), Math.atan2(dx, dz), t);
    this.alarm = p.alarm;
    this.c.ui.setSpotted(p.alarm);
    this.watchClose(p.alarm, focus.x, focus.z);
    if (p.alarm >= 1) {
      p.alarm = 0;
      if (this.loseHeart('The drone caught you!')) return true;
      // Knocked back behind you.
      p.x = focus.x - (dx / d) * 40;
      p.z = focus.z - (dz / d) * 40;
    }
    return false;
  }

  /** True when the step finished this frame. */
  private updateChase(dt: number, t: number, focus: THREE.Vector3, inKart: boolean): boolean {
    const ch = this.chase;
    const st = this.stepDef;
    if (!ch || !st || st.kind !== 'chase') return false;
    const vehicle = this.chaseVehicle(st);
    if (vehicle) return this.updateBike(dt, ch, st, vehicle, focus, inKart);
    const drone = ch.drone!;
    const pos = this.routeAt(ch.route, ch.lens, ch.s);
    ch.x = pos.x;
    ch.z = pos.z;
    const d = Math.hypot(focus.x - pos.x, focus.z - pos.z);
    if (!ch.started && inKart && d < 45) {
      ch.started = true;
      this.c.ui.toast('It is getting away — chase it!', 'bad');
      this.refreshHud();
    }
    if (ch.started) {
      // Rubber band: hangs back when far ahead, darts away when you get close.
      const k = d > 45 ? 0.45 : d < 14 ? 1.2 : 1;
      ch.s += ch.dir * st.speed * k * dt;
      const total = ch.lens[ch.lens.length - 1];
      if (ch.s >= total) { ch.s = total; ch.dir = -1; }
      if (ch.s <= 0) { ch.s = 0; ch.dir = 1; }
    }
    const ahead = this.routeAt(ch.route, ch.lens, ch.s + ch.dir * 2);
    const gy = this.c.ground.heightAt(pos.x, pos.z);
    drone.place(pos.x, pos.z, gy, Math.atan2(ahead.x - pos.x, ahead.z - pos.z), t);
    if (ch.started && d < 4.2) {
      this.c.ui.toast('Caught it! ✓', 'good');
      this.c.moment?.('caught');
      this.earned += 40;
      this.c.reward?.(this.at(pos.x, pos.z, 2.5), 'big', 40);
      void this.advance();
      return true;
    }
    return false;
  }

  /** The vehicle a chase follows (main draws it), or undefined for a courier drone. */
  private chaseVehicle(st: Extract<Step, { kind: 'chase' }>): ChaseVehicle | undefined {
    if (st.target === 'rover') return this.c.rover;
    return st.bike ? this.c.bike : undefined;
  }

  /**
   * Sumit's motorbike (and story 3's crew bike and rover): never more than 60 m ahead (it waits),
   * quicker when Kalki is right behind. Without `catch` it is never caught, and the step ends when it
   * reaches the end of the route. With `catch` (story 3), Kalki within 4.2 m stops it and ends the step,
   * and reaching the end of the route is a getaway: a heart, and the step again.
   */
  private updateBike(dt: number, ch: ChaseState, st: Extract<Step, { kind: 'chase' }>, bike: ChaseVehicle, focus: THREE.Vector3, inKart: boolean): boolean {
    const d = Math.hypot(focus.x - ch.x, focus.z - ch.z);
    if (!ch.started && inKart && d < 45) {
      ch.started = true;
      this.c.sound('bikeRev');
      this.c.ui.toast(st.target === 'rover' ? 'It is rolling — catch it!' : V2_TEXT.m10.chaseGo, 'bad');
      this.refreshHud();
    }
    if (st.catch && ch.started && inKart && d < 4.2) {
      bike.skid();
      this.c.ui.toast('Stopped it! ✓', 'good');
      this.c.moment?.('caught');
      this.earned += 40;
      this.c.reward?.(this.at(ch.x, ch.z, 2.5), 'big', 40);
      void this.advance();
      return true;
    }
    // Kalki's speed, from where it was last frame (the runner only sees where it is now).
    const kv = ch.lx === undefined || dt <= 0 ? 0 : Math.hypot(focus.x - ch.lx, focus.z - (ch.lz ?? focus.z)) / dt;
    ch.lx = focus.x;
    ch.lz = focus.z;
    ch.hitCd = Math.max(0, (ch.hitCd ?? 0) - dt);
    ch.surge = Math.max(0, (ch.surge ?? 0) - dt);
    // Rammed (where he need not be caught): he takes the knock, wobbles, steadies and pulls away.
    if (!st.catch && ch.started && inKart && d < 2.9 && kv > 3 && ch.hitCd <= 0 && bike.hit) {
      bike.hit(focus.x, focus.z, kv);
      this.c.sound('carBump');
      ch.hitCd = 1.2;
      ch.surge = 1.6;
    }
    const k = !ch.started ? 0 : d > 60 ? 0 : d > 40 ? 0.6 : d < 12 ? 1.3 : 1;
    const speed = st.speed * k * (ch.surge > 0 ? 1.35 : 1);
    ch.s += speed * dt;
    const total = ch.lens[ch.lens.length - 1];
    const route = ch.route;
    const lens = ch.lens;
    // Position and heading along the route, without allocating.
    const u = Math.min(ch.s, total);
    let i = 1;
    while (i < lens.length - 1 && lens[i] < u) i += 1;
    const f = (u - lens[i - 1]) / Math.max(1e-6, lens[i] - lens[i - 1]);
    const ax = route[i - 1][0];
    const az = route[i - 1][1];
    ch.x = ax + (route[i][0] - ax) * f;
    ch.z = az + (route[i][1] - az) * f;
    const heading = Math.atan2(route[i][0] - ax, route[i][1] - az);
    bike.place(ch.x, this.c.ground.heightAt(ch.x, ch.z), ch.z, heading, speed, dt);
    if (ch.s >= total) {
      if (st.catch) {
        // A target that had to be stopped got away: try again.
        bike.hide();
        if (!this.loseHeart('It got away!')) void this.enterStep();
        return true;
      }
      // Story 3's rider gets away: on down the road ahead, and gone once out of sight, not in front of you
      // (story 2's Sumit stays where he stopped, for C9).
      if (BIKE_RIDER.escapes || st.target === 'rover') {
        if (st.target !== 'rover' && bike.rideOff) bike.rideOff(this.exitPath(route), st.speed, (x, z) => this.c.ground.heightAt(x, z));
        else bike.hide();
      }
      void this.advance();
      return true;
    }
    return false;
  }

  /**
   * Where a bike that got away rides on from the end of its route: along the mapped road that carries on the
   * way it was going (up to 150 m), or nowhere (it waits there until it is out of sight).
   */
  private exitPath(route: Pt[]): Pt[] {
    const e = route[route.length - 1];
    const p = route[route.length - 2] ?? e;
    const l0 = Math.hypot(e[0] - p[0], e[1] - p[1]) || 1;
    const dx = (e[0] - p[0]) / l0;
    const dz = (e[1] - p[1]) / l0;
    let best: Pt[] | null = null;
    // At a T-junction the road on is across the way it came (the gate road meets Lamachaur Marg): any road that
    // leads on at all, the straightest first; never back the way it came (the first point must lie ahead).
    let bestDot = 0.15;
    for (const r of DATA.lines) {
      if (!GETAWAY_ROADS.test(r.kind) || r.area || r.pts.length < 2) continue;
      for (let j = 0; j + 1 < r.pts.length; j += 1) {
        const a = r.pts[j];
        const b = r.pts[j + 1];
        if (segDist(e[0], e[1], a, b).d > r.w / 2 + 4) continue;
        const sl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const dot = ((b[0] - a[0]) * dx + (b[1] - a[1]) * dz) / sl;
        if (Math.abs(dot) <= bestDot) continue;
        const step = dot > 0 ? 1 : -1;
        const out: Pt[] = [[e[0], e[1]]];
        let len = 0;
        for (let k = dot > 0 ? j + 1 : j; k >= 0 && k < r.pts.length && len < 150; k += step) {
          const q = r.pts[k];
          const last = out[out.length - 1];
          // Never back the way it came: the first point must lie ahead.
          if (out.length === 1 && (q[0] - e[0]) * dx + (q[1] - e[1]) * dz < 0.5) continue;
          len += Math.hypot(q[0] - last[0], q[1] - last[1]);
          out.push([q[0], q[1]]);
        }
        // A road that leads somewhere (not one ending right here, or only back the way it came).
        if (out.length > 1 && len > 8) {
          best = out;
          bestDot = Math.abs(dot);
        }
      }
    }
    return best ?? [[e[0], e[1]]];
  }

  /**
   * Joining a ring race part-way along: when a later ring is clearly the nearer way in (ring 1 at
   * least 15 m further off than it), start from that one. Never past the halfway ring, so the race
   * is still driven, and never the finish.
   */
  private skipRingsBehind(p: THREE.Vector3): void {
    const n = this.rings.length;
    if (n < 3) return;
    const dist = (q: CheckRing) => Math.hypot(q.x - p.x, q.z - p.z);
    let best = 0;
    for (let i = 1; i < n; i += 1) if (dist(this.rings[i]) < dist(this.rings[best])) best = i;
    best = Math.min(best, n - 2, Math.floor(n / 2));
    if (best === 0 || dist(this.rings[0]) < dist(this.rings[best]) + 15) return;
    this.ringAt = best;
    this.refreshHud();
  }

  private routeAt(route: Pt[], lens: number[], s: number): { x: number; z: number } {
    const total = lens[lens.length - 1];
    const u = THREE.MathUtils.clamp(s, 0, total);
    let i = 1;
    while (i < lens.length - 1 && lens[i] < u) i += 1;
    const f = (u - lens[i - 1]) / Math.max(1e-6, lens[i] - lens[i - 1]);
    return { x: THREE.MathUtils.lerp(route[i - 1][0], route[i][0], f), z: THREE.MathUtils.lerp(route[i - 1][1], route[i][1], f) };
  }

  private collect(it: ItemObj, st: Extract<Step, { kind: 'collect' }>): void {
    it.got = true;
    it.obj.visible = false;
    this.c.sound('pickup');
    if (it.def.clue) this.c.clues?.find(it.def.clue, 'gold');
    const bonus = this.chain(5);
    this.c.reward?.(this.at(it.spot.x, it.spot.z), 'medium', bonus);
    this.c.ui.toast(`${it.def.label} ✓  +${bonus}◈`, 'good');
    if (this.items.every((i) => i.got)) {
      this.c.ui.toast(`${st.obj} ✓`, 'good');
      void this.advance();
      return;
    }
    this.refreshHud();
  }

  private async talk(st: Step): Promise<void> {
    if (this.busy) return;
    const epoch = this.epoch;
    this.busy = true;
    try {
      if (st.kind === 'talk') {
        const n = NPCS.find((x) => x.id === st.npc)!;
        const person = this.npcs.get(st.npc)?.p ?? null;
        await this.c.introduce?.(st.npc, person, false);
        this.c.converse?.(person);
        // A quiet clue on the person (c1): tap them, or press F, during the conversation.
        const lc = st.lookCloser;
        const remove = lc && person && this.c.lookCloser ? this.c.lookCloser(person, () => this.c.clues?.find(lc, 'gold')) : null;
        await this.c.ui.dialog(n.name, n.role, st.lines, st.npc);
        remove?.();
        this.c.converse?.(null);
        if (st.clue) this.c.clues?.find(st.clue, 'gold');
        if (epoch === this.epoch) await this.advance();
      } else if (st.kind === 'quiz') {
        await this.quiz(st);
      } else if (st.kind === 'choose') {
        const n = NPCS.find((x) => x.id === st.npc)!;
        this.c.converse?.(this.npcs.get(st.npc)?.p ?? null);
        const ok = await choose(this.c.ui, { title: `${n.name} · The accusation`, question: st.question, options: st.options, answer: st.answer, why: st.why, hearts: heartsLabel(this.hearts, MAX_HEARTS) });
        this.c.converse?.(null);
        if (ok) {
          this.earned += 60;
          this.c.moment?.('found');
          const np = this.npcs.get(st.npc)?.p.pos;
          if (np) this.c.reward?.(this.tmp.set(np.x, np.y + 1.8, np.z), 'big', 60);
          if (epoch === this.epoch) await this.advance();
        } else {
          this.bonusFail('noMiss');
          this.loseHeart('Wrong suspect!');
        }
      }
    } finally {
      this.busy = false;
    }
  }

  private async useDevice(st: Step): Promise<void> {
    if (this.busy) return;
    const epoch = this.epoch;
    this.busy = true;
    try {
      if (st.kind === 'puzzle') {
        if (this.failsHere() >= 2) offerSkip(V2_TEXT.easy.skip);
        const ok = await runPuzzle(this.c.ui, st.puzzle, heartsLabel(this.hearts, MAX_HEARTS));
        if (ok && !this.timedOut) {
          const got = this.chain(30);
          if (this.device) this.c.reward?.(this.at(this.device.spot.x, this.device.spot.z), 'big', got);
          if (epoch === this.epoch) await this.advance();
        } else if (this.timedOut) {
          // The countdown ran out with the card open: one heart, and the step starts again.
          this.timedOut = false;
          this.busy = false;
          if (!this.loseHeart(V2_TEXT.clueUi.doorCut) && epoch === this.epoch) await this.enterStep();
        } else {
          this.bonusFail('noMiss');
          this.loseHeart('Puzzle failed');
        }
      } else if (st.kind === 'stealth') {
        this.c.sound('pickup');
        this.c.ui.toast(`${st.label} ✓`, 'good');
        this.c.moment?.('found');
        this.earned += 30;
        if (this.device) this.c.reward?.(this.at(this.device.spot.x, this.device.spot.z), 'big', 30);
        if (epoch === this.epoch) await this.advance();
      } else if (st.kind === 'quiz') {
        await this.quiz(st);
      }
    } finally {
      this.busy = false;
    }
  }

  private async quiz(st: Extract<Step, { kind: 'quiz' }>): Promise<void> {
    const epoch = this.epoch;
    const pool: Question[] = st.pool === 'final' ? shuffled(Object.values(QUESTIONS).flat()) : shuffled(QUESTIONS[st.pool]);
    let got = 0;
    let i = 0;
    const n = NPCS.find((x) => x.id === st.npc);
    while (got < st.need) {
      if (i >= pool.length) i = 0;
      const q = pool[i++];
      const ok = await this.c.ui.ask(q, {
        header: n ? `${st.title} · ${n.name}` : st.title,
        progress: `${got} / ${st.need} correct${this.combo > 1 ? ` · combo ×${this.combo}` : ''}`,
        hearts: this.hearts,
        maxHearts: MAX_HEARTS,
        timer: st.timer,
      });
      if (epoch !== this.epoch) return;
      this.c.profile.stats.answered += 1;
      if (ok) {
        got += 1;
        this.c.profile.stats.correct += 1;
        this.c.track?.('correct');
        this.chain(10);
      } else {
        this.bonusFail('noMiss');
        if (this.loseHeart('Wrong answer')) return;
      }
      this.c.ui.setHearts(this.hearts, MAX_HEARTS);
    }
    if (epoch === this.epoch) await this.advance();
  }

  // ------------------------------------------------------------------ places

  /** Turns a "where" into a standing spot in front of the place. */
  resolve(w: Where, label: string, item = false): Spot {
    // Never in a walk-in doorway (people and props there would block the way in), and never inside
    // a building (a spot by one building's door can fall inside the next one).
    // A story room (and a mark in it): indoors by design.
    if ('building' in w && w.room) {
      const it = this.c.world.interiors;
      const m = it.marks(w.building, w.room, w.floor ?? 0, w.near)?.get(w.mark ?? 'centre');
      if (m) return { x: m.x, z: m.z, facing: m.facing };
      const r = it.room(w.building, w.room, w.floor ?? 0, w.near);
      if (r) return { x: r.x, z: r.z, facing: 0 };
      console.warn(`Campus Quest: no room "${w.room}" in "${w.building}" (${label})`);
    }
    const s = this.resolveSpot(w, label, item);
    // A spot inside a walk-in hall is meant to be indoors.
    if ('building' in w && w.inside) return s;
    const [x, z] = this.c.world.standClear(s.x, s.z);
    // People never stand on something built (a statue's plinth, a fountain, a bench): the nearest clear ground round it.
    const [fx, fz] = item ? [x, z] : this.offBuilt(x, z);
    return { ...s, x: fx, z: fz };
  }

  /**
   * (x, z), or if something built is underfoot there (a statue at a park's middle: story 2's mission 7 had Bhurtyal
   * sir on BP Koirala's bust), the nearest spot round it with bare ground under a person's whole footprint, still
   * clear of buildings and doorways.
   */
  private offBuilt(x: number, z: number): [number, number] {
    const up = (px: number, pz: number) => this.surface.heightAt(px, pz) - this.c.ground.standAt(px, pz);
    const bare = (px: number, pz: number) => up(px, pz) < 0.05 && [0, 1, 2, 3].every((k) => up(px + Math.sin(k * Math.PI / 2) * 0.4, pz + Math.cos(k * Math.PI / 2) * 0.4) < 0.05);
    if (up(x, z) < 0.25) return [x, z];
    for (let r = 0.6; r <= 6; r += 0.3) {
      for (let k = 0; k < 24; k += 1) {
        const a = (k / 24) * Math.PI * 2;
        const px = x + Math.sin(a) * r;
        const pz = z + Math.cos(a) * r;
        if (!bare(px, pz)) continue;
        const [cx, cz] = this.c.world.standClear(px, pz);
        if (Math.hypot(cx - px, cz - pz) < 0.05) return [px, pz];
      }
    }
    return [x, z];
  }

  private resolveSpot(w: Where, label: string, item = false): Spot {
    const world = this.c.world;
    // Items sit beside the door, not in front of it; `beside` shifts further along the wall.
    const side = (item ? 1.8 : 0) + ('beside' in w ? w.beside ?? 0 : 0);
    const fromEntrance = (b: ReturnType<typeof findBuilding>, signLabel?: string): Spot | null => {
      if (!b) return null;
      const e = world.entranceFor(b, signLabel);
      const sx = Math.cos(e.facing) * side;
      const sz = -Math.sin(e.facing) * side;
      return { x: e.x + sx, z: e.z + sz, facing: e.facing };
    };
    /** Just outside the wall of `pts` nearest to (x, z), facing away from the building. */
    const outsideWall = (x: number, z: number, pts: Pt[]): Spot => {
      let best = segDist(x, z, pts[0], pts[1]);
      let bi = 0;
      for (let i = 1; i < pts.length; i += 1) {
        const r = segDist(x, z, pts[i], pts[(i + 1) % pts.length]);
        if (r.d < best.d) {
          best = r;
          bi = i;
        }
      }
      const a = pts[bi];
      const b = pts[(bi + 1) % pts.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
      let nx = (b[1] - a[1]) / len;
      let nz = -(b[0] - a[0]) / len;
      if (pointInPoly(best.px + nx * 0.5, best.pz + nz * 0.5, pts)) {
        nx = -nx;
        nz = -nz;
      }
      const out = 1.6;
      return { x: best.px + nx * out - nz * side, z: best.pz + nz * out + nx * side, facing: Math.atan2(nx, nz) };
    };
    if ('xz' in w) return { x: w.xz[0], z: w.xz[1], facing: 0 };
    if ('building' in w) {
      let b = w.building ? findBuilding(w.building) : undefined;
      const p = w.poi ? findPoint(w.poi) : undefined;
      if (!b && p) b = buildingAt(p.x, p.z);
      if (b && w.inside) {
        // In through the main doorway (the entrance faces out, so in is against its facing), then
        // `beside` (and an item's usual 1.8 m) across the room.
        const e = world.entranceFor(b, w.label);
        const ix = -Math.sin(e.facing);
        const iz = -Math.cos(e.facing);
        return { x: e.doorX + ix * w.inside + Math.cos(e.facing) * side, z: e.doorZ + iz * w.inside - Math.sin(e.facing) * side, facing: e.facing + Math.PI };
      }
      const s = fromEntrance(b, w.label);
      if (s) return s;
      if (p) return { x: p.x, z: p.z + 3, facing: 0 };
    } else if ('point' in w) {
      const p = findPoint(w.point);
      if (p) {
        const x = p.x + (w.dx ?? 0);
        const z = p.z + (w.dz ?? 0);
        const inside = DATA.buildings.find((b) => pointInPoly(x, z, b.pts));
        if (inside) {
          if (w.outside === 'wall') {
            // A room with its own street door (the cafeteria): just outside that door, beside the way in, facing out
            // over its tables (Krishna Dai at his stall), not round the back by whichever wall is nearest. `beside`
            // moves along the wall as at a building's door (the campus screen stands past the shelter's end).
            const name = w.point.toLowerCase();
            const own = world.streetDoors.find((d) => d.building === inside && !!d.label && name.includes(d.label.toLowerCase()));
            if (own) {
              const ox = Math.sin(own.facing);
              const oz = Math.cos(own.facing);
              const s = side || -2;
              return { x: own.doorX + ox * 2.2 + oz * s, z: own.doorZ + oz * 2.2 - ox * s, facing: own.facing };
            }
            return outsideWall(x, z, inside.pts);
          }
          const s = fromEntrance(inside);
          if (s) return s;
        }
        return { x, z, facing: Math.atan2(-x, -z) };
      }
    } else if ('area' in w) {
      const a = findArea(w.area);
      if (a) {
        let [x, z] = centroid(a.pts);
        if (!pointInPoly(x, z, a.pts)) [x, z] = a.pts[0];
        return { x: x + (w.dx ?? 0), z: z + (w.dz ?? 0), facing: 0 };
      }
    }
    console.warn(`Campus Quest: could not place "${label}"`);
    return { x: 100, z: -120, facing: 0 };
  }
}

/** Points every `spacing` metres along a polyline (from the second point on: the first ring is ahead of the start). */
export function resample(route: Pt[], spacing: number): Pt[] {
  const out: Pt[] = [];
  let carry = spacing * 0.6;
  for (let i = 1; i < route.length; i += 1) {
    const [ax, az] = route[i - 1];
    const [bx, bz] = route[i];
    const len = Math.hypot(bx - ax, bz - az);
    let s = carry;
    while (s <= len) {
      out.push([ax + ((bx - ax) * s) / len, az + ((bz - az) * s) / len]);
      s += spacing;
    }
    carry = s - len;
  }
  const last = route[route.length - 1];
  const tail = out[out.length - 1];
  if (!tail || Math.hypot(tail[0] - last[0], tail[1] - last[1]) > spacing * 0.4) out.push([last[0], last[1]]);
  return out;
}
