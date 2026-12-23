// Fist fights on campus: the player's punches and kicks, the people who take them (a hit reaction that suits the
// blow, a stagger, a knockdown that turns into a ragdoll, a get-up), people who fight back (they guard, block, dodge,
// circle and punch), people who run, people fighting each other, and the crowd that gathers round a fight.
//
// Every move is a downloaded clip, none keyframed here: tools/retarget_player.py --lib=fight writes them into
// public/assets/models/player/clips-fight.glb (Quaternius' Universal Animation Libraries by way of Mesh2Motion, CC0,
// and CMU motion capture), loaded the first time it's wanted (ClipLibrary). Clip layers (character/clipLayer.ts) lay
// them over the bodies: the player's over its gait clips (Player.overlay), a person's over the procedural animator
// (Person.fight). A blow lands on its clip's own impact frame (the retarget's extras.hit, where the striking limb
// reaches out furthest): that is where the target is found, the reaction chosen, and the sound, the flash, the
// hit-stop and the camera shake happen (FightFx and the host).
//
// Controls, empty-handed on foot: attack (left click / F / RT) punches, a combo of jab, cross, hook, body shot and
// uppercut; with Shift (running) it is a running kick; aim (right click / LT) held raises the guard (blocks) and turns
// to whoever you fight, and attack while guarding is a heavy blow (an uppercut or a head kick); jump while guarding
// dodges the way you move (a roll forward).
//
// Nobody dies: a fight ends with someone on the ground, someone running, or someone walking off. The player has health
// only for fist fights (a bar while it is below full); emptied, the player goes down, gets up, and the fight is over.
// Story characters and anyone in a scene never fight back (they react, as everyone does).

import * as THREE from 'three';
import { ClipLayer, ClipLibrary } from '../character/clipLayer.ts';
import { NPC_MODELS, type BoneName } from '../character/humanoid.ts';
import { Person, type FightState } from '../character/person.ts';
import { Ragdoll } from '../character/ragdoll.ts';
import type { FightVoices, VoiceId } from './fightVoices.ts';
import type { Input } from '../core/input.ts';
import type { Player } from '../player/player.ts';
import type { FightFx } from './fightFx.ts';
import { HitFlinch, PoseBlend, limbChain, reachLimb } from '../character/impactPose.ts';

// ---------------------------------------------------------------- the moves

type Kind = 'jab' | 'cross' | 'hook' | 'body' | 'uppercut' | 'kick' | 'headkick';

interface MoveDef {
  kind: Kind;
  /** Clips that throw it (one picked each time, not the last one used). */
  clips: string[];
  /** Health it takes, and how hard it rocks the one it hits (balance, knockdowns, sound, shake). */
  dmg: number;
  power: number;
  /** Playback rate. */
  rate: number;
  /** Where it lands: the head or the body. */
  head: boolean;
}

const MOVES: Record<Kind, MoveDef> = {
  jab: { kind: 'jab', clips: ['Jab', 'PunchJab'], dmg: 7, power: 1, rate: 1.15, head: true },
  cross: { kind: 'cross', clips: ['Cross', 'PunchCross', 'BoxOneTwo'], dmg: 10, power: 1.3, rate: 1.1, head: true },
  hook: { kind: 'hook', clips: ['BoxHookL', 'BoxHookR', 'BoxHaymaker'], dmg: 13, power: 1.7, rate: 1.05, head: true },
  body: { kind: 'body', clips: ['Hook'], dmg: 11, power: 1.5, rate: 0.95, head: false },
  uppercut: { kind: 'uppercut', clips: ['BoxUppercutR', 'BoxUppercutL'], dmg: 18, power: 2.6, rate: 1, head: true },
  kick: { kind: 'kick', clips: ['KickFront', 'KarateFront', 'StreetKick', 'KickPush'], dmg: 15, power: 2.3, rate: 1.1, head: false },
  headkick: { kind: 'headkick', clips: ['KickRound', 'KarateRound', 'KickSide', 'KarateSide', 'KickSpin'], dmg: 22, power: 3, rate: 1.05, head: true },
};
/** The player's combo (taps of attack); it starts over after a pause. */
const COMBO: Kind[] = ['jab', 'cross', 'hook', 'body', 'uppercut'];
/** How a person picks a blow (weights). */
const NPC_PICKS: [Kind, number][] = [['jab', 34], ['cross', 24], ['hook', 14], ['body', 10], ['kick', 10], ['uppercut', 5], ['headkick', 3]];

/** Reactions, by what was hit (the mirrored clip is the same blow from the other side). */
const REACT_HEAD: [string, string] = ['HitHead', 'HitHeadM'];
const REACT_BODY: [string, string] = ['HitChest', 'HitChestM'];
/**
 * Knockdowns: struck from the front (they go over backwards, or spin round and go down on their front), from behind,
 * and by an uppercut (lifted off their feet: HitKnockback, whose own travel is three metres, cut to a third). The
 * library's FallFace (CMU's "fall on face") dives up into the air first: not a knockdown.
 */
const FALL_FRONT = ['FallC', 'FallD', 'FallB'];
const FALL_BEHIND = ['FallA', 'FallSpin'];
const FALL_UPPER = ['HitKnockback', 'HitKnockbackM', 'FallC', 'FallD'];
/**
 * Where in a fall clip to start, by name, if not where the retarget says the body starts to go down (extras.go: a
 * quarter of a second before the hips drop; the clips reel about on their feet first).
 */
const FALL_FROM: Record<string, number> = {};
/** How far a dodge carries the body, times its clip's own travel (the clips dodge two metres: a step does). */
const DODGE_TRAVEL = 0.45;
/** Nobody stands closer than this to whoever they fight (m, body to body). */
const PERSONAL = 0.78;
/** The player's own knockdowns: on the back, head behind (the get-up starts that way). */
const PLAYER_FALLS = ['FallC', 'FallD'];
/** The crowd: loops while they watch, and a one-shot when something big happens. */
const WATCH_LOOPS = ['Cheer', 'CheerOne', 'Clap', 'Phone', 'Phone', 'FoldArms', 'FoldArms'];
const WATCH_BIG = ['FistPump', 'Insult', 'Confused', 'Help', 'Angry'];
const TAUNTS = ['Insult', 'Victory', 'FistPump', 'Angry'];
/**
 * Melee weapons' swings (tscale.ts moves), one-handed and two-handed: the clips that show them. The jump smash keeps its
 * keyframed pose (no clip leaps like it).
 */
const SWINGS: Partial<Record<string, [string[], string[]]>> = {
  slashR: [['SwordA', 'SwordAttack'], ['TwoHandSwing']],
  slashL: [['SwordB', 'DaggerStab'], ['TwoHandSwing']],
  smash: [['TwoHandSlam'], ['TwoHandSlam']],
  spin: [['SwordC'], ['TwoHandSwing']],
};
const STANCE = 'FightIdle';

/** Lines people shout in a fight. */
const SHOUTS = {
  start: ['You want a fight?!', 'Come on then!', 'Oi! You asked for it!', 'Ke ho?! Aija!', 'Big mistake, dai!'],
  win: ['Stay down!', "That's what you get!", 'Next time think first!', 'Ha! Go home!'],
  quit: ['Not worth it...', 'I\'m out of here!', 'Okay, okay! Enough!', 'Aama! Help!'],
  watch: ['Fight! Fight!', 'Hit him!', 'Somebody stop them!', 'Oh! Did you see that?!', 'Call the guard!'],
};

const pick = <T>(list: readonly T[]): T => list[Math.floor(Math.random() * list.length)];
const angleDiff = (a: number, b: number): number => {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
};

/**
 * How far a blow's fist reaches for its target at `t` s into its clip (impact at `hit`): in over the last 0.14 s before
 * the impact, held a moment, out again over 0.12 s.
 */
function reachWeight(t: number, hit: number): number {
  if (t < hit - 0.14 || t > hit + 0.16) return 0;
  if (t < hit) return THREE.MathUtils.smoothstep(t, hit - 0.14, hit);
  if (t < hit + 0.04) return 1;
  return 1 - THREE.MathUtils.smoothstep(t, hit + 0.04, hit + 0.16);
}

/** Where on `who` a blow lands (world): the face or the middle of the chest, on the side toward `from`. */
function strikePoint(who: Fighter | Person, head: boolean, from: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const bones = who instanceof Fighter ? null : who.rig.bones;
  if (who instanceof Fighter) who.bone(head ? 'head' : 'chest', out);
  else bones![head ? 'head' : 'chest'].getWorldPosition(out);
  if (head) out.y += 0.04;
  else out.y -= 0.08;
  // The surface toward the attacker, not the bone inside.
  const dx = from.x - out.x;
  const dz = from.z - out.z;
  const l = Math.hypot(dx, dz) || 1;
  out.x += (dx / l) * (head ? 0.1 : 0.14);
  out.z += (dz / l) * (head ? 0.1 : 0.14);
  return out;
}

/**
 * Where the limb's end bone goes for its blow to land at `p` (a strikePoint): the wrist a fist's length short of it, the
 * ankle a foot's length short (moved toward `from`).
 */
function wristFor(limb: BoneName, p: THREE.Vector3, from: THREE.Vector3): THREE.Vector3 {
  const back = limb.startsWith('toe') ? 0.16 : 0.09;
  const dx = from.x - p.x;
  const dz = from.z - p.z;
  const l = Math.hypot(dx, dz) || 1;
  p.x += (dx / l) * back;
  p.z += (dz / l) * back;
  return p;
}

/** A clip from `list` that isn't one of the last two used (`last` keeps them). */
function fresh(list: readonly string[], last: string[]): string {
  const ok = list.filter((n) => !last.includes(n) && ClipLibrary.get(n));
  const pool = ok.length ? ok : list.filter((n) => ClipLibrary.get(n));
  const n = pool.length ? pick(pool) : list[0];
  last.push(n);
  while (last.length > 2) last.shift();
  return n;
}

// ---------------------------------------------------------------- fighters

/** Who a person is in a fight: how likely to fight back, how good they are. Fixed per person. */
interface Temper {
  story: boolean;
  guard: boolean;
  female: boolean;
  /** Chance of fighting back when hit (else run or glare), skill (blocks, dodges, timing), aggression (pace), health. */
  fight: number;
  skill: number;
  aggression: number;
  health: number;
}

const _v = new THREE.Vector3();
const _w = new THREE.Vector3();
const _limb = new THREE.Vector3();
const _k = new THREE.Vector3();

/** One side of a fight: the player, or a person. */
abstract class Fighter {
  health = 100;
  maxHealth = 100;
  /** Steadiness (0..100): blows take it, it comes back; at 0 the next one floors them. */
  balance = 100;
  /** The blow being thrown, its clip, when it lands (s into the clip), with which limb, and whether it has landed. */
  move: MoveDef | null = null;
  clip = '';
  hitT = 0;
  limb: BoneName = 'hand.R';
  hitDone = true;
  target: Fighter | null = null;
  /** Clips used lately (no reaction or blow twice running). */
  last: string[] = [];
  lastReact: string[] = [];
  /** Guard up (blocks what comes from the front), and a dodge's untouchable moment (s left). */
  blocking = false;
  dodgeT = 0;
  /** Reeling from a blow (s left): no blows of their own meanwhile. */
  reactT = 0;
  sinceHurt = 99;
  abstract readonly isPlayer: boolean;
  abstract get layer(): ClipLayer | null;
  /** Where they stand (ground, world). */
  abstract where(out: THREE.Vector3): THREE.Vector3;
  /** The way they face (rad: forward is (sin, cos)). */
  abstract facing(): number;
  abstract get down(): boolean;
  abstract get female(): boolean;
  abstract bone(name: BoneName, out: THREE.Vector3): THREE.Vector3;
  /** A blow coming their way (a person may block or dodge). */
  incoming(_from: Fighter, _eta: number): void {}
}

class PlayerFighter extends Fighter {
  readonly isPlayer = true;
  private p: Player;
  private l: ClipLayer | null = null;
  /** Taps of attack while a blow is out: the next one follows straight after the impact. */
  queued = false;
  combo = 0;
  sinceMove = 9;
  heavyFlip = false;
  /** Knocked down: seconds in (-1: on their feet), and the get-up started. */
  downT = -1;
  rising = false;
  /** Fight stance shows this long after the last fight action (s). */
  stanceT = 0;
  /** The heading the blow out was aimed along (player yaw), and who it was thrown at (its fist reaches for them). */
  yaw = 0;
  aim: Fighter | Person | null = null;
  /** The player's bones knocked round by blows. */
  readonly flinch = new HitFlinch();
  /**
   * Knocked out (a heavy beating, a blast): the body a ragdoll until it lies still, lying there `out` seconds in all,
   * then a get-up laid over how it lies, then hurt for a while (a hunched walk, no running).
   */
  ko: { rd: Ragdoll | null; t: number; out: number; cause: 'fist' | 'blast' } | null = null;
  readonly rise = new PoseBlend();
  hurtT = 0;
  constructor(p: Player) {
    super();
    this.p = p;
  }

  get layer(): ClipLayer | null {
    if (!this.l && this.p.character) this.l = ClipLayer.create(this.p.character);
    return this.l;
  }

  where(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.p.position);
  }

  facing(): number {
    return this.p.renderFacing + Math.PI;
  }

  get down(): boolean {
    return this.downT >= 0;
  }

  get female(): boolean {
    return false;
  }

  bone(name: BoneName, out: THREE.Vector3): THREE.Vector3 {
    const c = this.p.character;
    return c ? c.bones[name].getWorldPosition(out) : out.copy(this.p.position).setY(this.p.position.y + 1.2);
  }
}

class NpcFighter extends Fighter {
  readonly isPlayer = false;
  readonly p: Person;
  readonly t: Temper;
  readonly fs: FightState = { move: new THREE.Vector3(), face: 0, turnRate: 9, look: new THREE.Vector3(), legs: 1, reach: null };
  /** Seconds until the next blow, which way they circle and for how long, and how long the fight has gone on. */
  cool = 0.8;
  circle = Math.random() < 0.5 ? -1 : 1;
  circleT = 0;
  age = 0;
  /** Knocked back by a blow (m/s, world), fading. */
  shove = new THREE.Vector3();
  wasDown = false;
  /** Beaten (health gone): once up, they run. */
  beaten = false;
  /** Target out of reach this long (s): they give up. */
  lostT = 0;
  /** Leaving: taunting or walking off (s left), then out of the fight. */
  leaveT = -1;
  /** How far ahead the blow out lands (m, from the clip's extras.at): the fist reaches only for a target about there. */
  reachZ = 0.8;
  readonly reachAt = new THREE.Vector3();
  constructor(p: Person, t: Temper) {
    super();
    this.p = p;
    this.t = t;
    this.health = this.maxHealth = t.health;
    this.fs.face = p.facing;
  }

  get layer(): ClipLayer | null {
    return this.p.clips();
  }

  where(out: THREE.Vector3): THREE.Vector3 {
    return out.copy(this.p.drawnPos);
  }

  facing(): number {
    return this.p.facing;
  }

  get down(): boolean {
    return this.p.down;
  }

  get female(): boolean {
    return this.t.female;
  }

  bone(name: BoneName, out: THREE.Vector3): THREE.Vector3 {
    return this.p.rig.bones[name].getWorldPosition(out);
  }

  /** A blow on its way: skilled fighters facing it block it (guard up until it lands) or dodge it. */
  incoming(from: Fighter, eta: number): void {
    const L = this.layer;
    if (!L || this.move || this.reactT > 0 || this.p.down || this.leaveT >= 0) return;
    const d = from.where(_v).sub(this.where(_w));
    if (Math.abs(angleDiff(this.p.facing, Math.atan2(d.x, d.z))) > 1.1) return;
    const r = Math.random();
    if (r < this.t.skill * 0.42) {
      L.play('Block', { hold: 0.3, fadeIn: 0.07 });
      L.queue(STANCE, { loop: true, fadeIn: 0.25 });
      this.blocking = true;
      this.reactT = eta + 0.3;
    } else if (r < this.t.skill * 0.6 && eta > 0.18) {
      L.play(pick(['DodgeLeft', 'DodgeRight', 'DodgeBack']), { fadeIn: 0.06, rate: 1.25, travel: DODGE_TRAVEL });
      L.queue(STANCE, { loop: true, fadeIn: 0.25 });
      this.dodgeT = 0.5;
      this.reactT = 0.6;
    }
  }
}

// ---------------------------------------------------------------- the host

export interface BrawlHost {
  player: Player;
  people: () => readonly Person[];
  fx: FightFx;
  /** Sudden moments: hit-stop (s) and camera shake (0..1). */
  impact(stop: number, shake: number): void;
  /** A slow-motion beat (a knockdown). */
  slowmo(seconds: number): void;
  bark(at: THREE.Vector3, line: string): void;
  /** A one-time tip (the controls, the first time fists come out). */
  hint(text: string): void;
  /** Where the HUD lives. */
  hud: HTMLElement;
  /** Spoken lines (fightVoices.ts). */
  voices: FightVoices;
  /** The player knocked out: how dazed (0..1; the screen dims and blurs, the ears ring). */
  knockout(level: number): void;
  /** Blood from a hard blow (a spray off the face), and spit and sweat thrown off by one. */
  blood(at: THREE.Vector3, dir: THREE.Vector3, amount: number): void;
  spray(at: THREE.Vector3, dir: THREE.Vector3): void;
  /** A blow that met no one: does it hit something solid there (Kalki)? The host shows and does what that does. */
  solid?(at: THREE.Vector3, dir: THREE.Vector3, power: number): boolean;
}

// ---------------------------------------------------------------- the brawl

export class Brawl {
  private host: BrawlHost;
  private pf: PlayerFighter;
  private npcs = new Map<Person, NpcFighter>();
  private tempers = new WeakMap<Person, Temper>();
  /** Hits taken by people not (yet) fighting, and when the last one was. */
  private grudges = new WeakMap<Person, { hits: number; at: number }>();
  /** People watching a fight, and what they play. */
  private watchers = new Map<Person, string>();
  private decided = new WeakSet<Person>();
  private center = new THREE.Vector3();
  private fightOn = 0;
  private watchTick = 0;
  private time = 0;
  private hintShown = false;
  private bar: HTMLDivElement;
  private barFill: HTMLDivElement;
  /** Fist fighting available (unarmed, on foot, in play) this frame. */
  private on = false;
  private guardHeld = false;
  /** A melee weapon's swing clip showing (s left). */
  private swingT = 0;
  private wantRecruit: { p: Person; at: number; by: Fighter }[] = [];
  /** Tests: how far each landed blow's fist or foot was from the face or body it hit (m), the last twenty. */
  readonly contacts: number[] = [];

  constructor(host: BrawlHost) {
    this.host = host;
    this.pf = new PlayerFighter(host.player);
    host.player.overlay = (dt) => this.overlay(dt);
    // The fist-fight health bar (shown while below full).
    this.bar = document.createElement('div');
    this.bar.className = 'cq-brawl-health';
    this.bar.style.cssText = 'position:absolute;left:50%;bottom:92px;width:220px;height:10px;margin-left:-110px;border-radius:5px;background:rgba(10,12,16,0.55);box-shadow:0 0 0 1px rgba(255,255,255,0.18) inset;opacity:0;transition:opacity .35s;pointer-events:none;overflow:hidden';
    this.barFill = document.createElement('div');
    this.barFill.style.cssText = 'height:100%;width:100%;background:linear-gradient(90deg,#d64b3c,#f08a4b);transition:width .15s';
    this.bar.appendChild(this.barFill);
    host.hud.appendChild(this.bar);
  }

  /** The fight clips and sounds (loads once; called the first time a fight could start). */
  get ready(): boolean {
    return ClipLibrary.ready('fight');
  }

  private load(): void {
    void ClipLibrary.load('fight');
    void this.host.fx.load();
    void this.host.voices.load();
  }

  /** Which voice a person speaks with (guards, women, everyone else). */
  private voiceOf(p: Person): VoiceId {
    const t = this.temper(p);
    return t.guard ? 'G' : t.female ? 'F' : 'M';
  }

  /** A person says a line of `cat` (a recording and its bubble); with the voices not loaded, the bubble alone. */
  private say(p: Person, cat: 'start' | 'win' | 'quit' | 'watch' | 'hurt' | 'up' | 'flee', fallback?: readonly string[]): boolean {
    const v = this.voiceOf(p);
    if (this.host.voices.say(p, v, cat, p.head)) return true;
    if (!this.host.voices.ready && fallback) {
      this.host.bark(p.head, pick(fallback));
      return true;
    }
    return false;
  }

  /** Lines for people the rest of the game knocks down or scares (main.ts): the person's own voice. */
  sayFor(p: Person, cat: 'hurt' | 'up' | 'flee' | 'watch'): boolean {
    if (this.temper(p).story || p.directed) return false;
    return this.host.voices.say(p, this.voiceOf(p), cat, p.head);
  }

  /** Loads the fight clips and sounds in the background (when the game has a quiet moment). */
  preload(): void {
    this.load();
  }

  /** Jump is the dodge while the guard is up. */
  get takesJump(): boolean {
    return (this.on && this.guardHeld && this.ready) || this.pf.down;
  }

  /** The player is down (knocked out or getting up): no weapons, no moving. */
  get playerDown(): boolean {
    return this.pf.down;
  }

  /** People fighting right now (for tests and the HUD). */
  get fighters(): Person[] {
    return [...this.npcs.keys()];
  }

  get playerHealth(): number {
    return this.pf.health;
  }

  private temper(p: Person): Temper {
    let t = this.tempers.get(p);
    if (!t) {
      const o = p.rig.outfit;
      const model = o.model ?? '';
      const guard = model.includes('police') || o.id.startsWith('cq-guard');
      const story = !guard && ((NPC_MODELS as readonly string[]).includes(model) || model === 'sumit' || p.name !== '');
      const female = !!o.female || /female|woman/.test(model) || ['woman01', 'amber', 'megane'].includes(model);
      const mech = /mech/i.test(o.id);
      const r = Math.random();
      t = {
        story, guard, female,
        fight: guard ? 1 : mech ? 0.75 : female ? 0.3 : 0.5,
        skill: guard ? 0.75 : mech ? 0.55 : 0.2 + r * 0.5,
        aggression: guard ? 0.8 : 0.35 + Math.random() * 0.55,
        health: guard ? 150 : mech ? 125 : female ? 85 : 100,
      };
      this.tempers.set(p, t);
    }
    return t;
  }

  /** Can this person be pulled into a fight at all? */
  private fightable(p: Person): boolean {
    return !p.hidden && !p.directed && p.rig.root.visible && !this.temper(p).story;
  }

  // ---------------------------------------------------------------- per frame

  /**
   * Once a frame before the physics steps (after the T-scale, which lets go of the body when nothing is in hand).
   * `active`: in play, on foot, no message or cutscene. `unarmed`: nothing in hand.
   */
  update(dt: number, input: Input, active: boolean, onFoot: boolean, unarmed: boolean): void {
    this.time += dt;
    const was = this.on;
    this.on = active && onFoot && unarmed;
    if (this.on && !was && !this.ready) this.load();
    this.updatePlayer(dt, input, active && onFoot);
    for (const f of [...this.npcs.values()]) this.think(f, dt, onFoot);
    // Friends joining in, a moment after it starts.
    for (const r of [...this.wantRecruit]) {
      if (this.time < r.at) continue;
      this.wantRecruit.splice(this.wantRecruit.indexOf(r), 1);
      if (!r.p.down && !this.npcs.has(r.p) && this.fightable(r.p)) this.recruit(r.p, r.by, false);
    }
    this.host.fx.update(dt);
    this.host.voices.update(dt);
    // The health bar: while it is below full (it comes back slowly once out of a fight).
    const pf = this.pf;
    pf.sinceHurt += dt;
    if (pf.sinceHurt > 6 && !pf.down) pf.health = Math.min(pf.maxHealth, pf.health + dt * 6);
    this.barFill.style.width = `${(100 * pf.health) / pf.maxHealth}%`;
    this.bar.style.opacity = pf.health < pf.maxHealth - 0.5 && onFoot ? '1' : '0';
  }

  /** After the people have been posed this frame: their blows land, the crowd gathers. */
  afterPeople(dt: number): void {
    for (const f of [...this.npcs.values()]) {
      const L = f.layer;
      if (f.move && !f.hitDone && L && L.name === f.clip && L.time >= f.hitT) {
        f.hitDone = true;
        // On the impact frame itself the fist goes all the way onto its target as things stand now (the reach set
        // while posing used last frame's clip time), then the blow lands from there.
        const tgt = f.target;
        if (tgt && !tgt.down) {
          const me = f.where(new THREE.Vector3());
          const dist = tgt.where(_v).distanceTo(me);
          const near = THREE.MathUtils.clamp(1 - (dist - (f.reachZ + 0.3)) / 0.45, 0, 1) * (f.limb.startsWith('toe') ? 0.7 : 1);
          if (near > 1e-3) reachLimb(f.p.rig, limbChain(f.limb), wristFor(f.limb, strikePoint(tgt, f.move.head, me, _limb), me), near);
        }
        this.resolve(f);
      }
    }
    this.crowd(dt);
  }

  // ---------------------------------------------------------------- the player

  private updatePlayer(dt: number, input: Input, onFootActive: boolean): void {
    const pf = this.pf;
    const p = this.host.player;
    const L = pf.layer;
    pf.sinceMove += dt;
    pf.reactT = Math.max(0, pf.reactT - dt);
    pf.dodgeT = Math.max(0, pf.dodgeT - dt);
    pf.stanceT = Math.max(0, pf.stanceT - dt);
    // Knocked down: the fall, lying a moment, the get-up; no control meanwhile.
    if (pf.down) {
      this.updatePlayerDown(dt);
      return;
    }
    // Hurt after a knockout: hunched over, holding their side as they walk, no running.
    if (pf.hurtT > 0) {
      pf.hurtT -= dt;
      p.noSprint = true;
      p.speedScale = Math.min(p.speedScale, 0.6);
      if (L && this.ready && this.on && !pf.move && pf.reactT <= 0 && pf.dodgeT <= 0) {
        const moving = Math.hypot(p.velocity.x, p.velocity.z) > 0.3;
        const want = moving ? 'HurtWalk' : 'HurtIdle';
        if (L.name !== want && (!L.playing || L.name === 'HurtWalk' || L.name === 'HurtIdle' || L.name === STANCE)) L.play(want, { loop: true, fadeIn: 0.4, mask: moving ? 'upper' : 'full' });
      }
      if (pf.hurtT <= 0 && L && (L.name === 'HurtWalk' || L.name === 'HurtIdle')) L.stop(0.6);
    }
    this.swingT = Math.max(0, this.swingT - dt);
    if (this.swingT > 0 && !this.on) return;
    if (!this.on || !L || !this.ready) {
      this.guardHeld = false;
      pf.blocking = false;
      pf.move = null;
      if (L?.active && !onFootActive) L.clear();
      else if (L?.active) {
        L.queue(null);
        L.stop(0.25);
      }
      return;
    }
    const mouse = input.pointerLocked || input.isTouch;
    const attack = input.pressed('KeyF') || (mouse && input.pressed('attack'));
    this.guardHeld = mouse ? input.held('aim') : false;
    // Someone fighting the player nearby keeps the stance up.
    for (const f of this.npcs.values()) if (f.target === pf && !f.down && f.where(_v).distanceToSquared(p.position) < 36) pf.stanceT = Math.max(pf.stanceT, 1);
    if (attack) {
      if (!this.hintShown) {
        this.hintShown = true;
        this.host.hint('Fists: click to punch · hold right-click to guard · right-click + click for a heavy blow · Space while guarding to dodge');
      }
      if (pf.move && L.name === pf.clip && L.time < pf.hitT + 0.06) pf.queued = true;
      else if (pf.reactT <= 0.12) this.playerAttack(input);
    }
    // After the impact a queued tap throws the next blow at once (the recovery is cut short).
    if (pf.queued && pf.move && (L.name !== pf.clip || L.time >= pf.hitT + 0.06)) {
      pf.queued = false;
      this.playerAttack(input);
    }
    if (pf.move && L.name !== pf.clip) pf.move = null;
    // The guard: up while held (blocks blows from the front); jump dodges.
    pf.blocking = this.guardHeld && !pf.move && pf.reactT <= 0;
    if (this.guardHeld) pf.stanceT = Math.max(pf.stanceT, 2);
    if (this.guardHeld && input.pressed('jump') && !pf.move && pf.dodgeT <= 0) this.playerDodge(input);
    if (pf.blocking && L.name !== 'Block' && pf.dodgeT <= 0) {
      L.play('Block', { hold: 0.3, fadeIn: 0.1 });
      L.queue(STANCE, { loop: true, fadeIn: 0.25 });
    } else if (!pf.blocking && L.name === 'Block') L.letGo();
    // The stance between blows.
    if (!pf.move && pf.reactT <= 0 && pf.dodgeT <= 0 && !pf.blocking) {
      if (pf.stanceT > 0 && !L.playing) L.play(STANCE, { loop: true, fadeIn: 0.25 });
      else if (pf.stanceT <= 0 && L.name === STANCE) L.stop(0.4);
    }
    // The body: facing the one fought (or where the blow goes), slowed while a blow is out.
    const lock = this.lockTarget();
    const fighting = !!pf.move || this.guardHeld || pf.dodgeT > 0;
    if (fighting) {
      if (lock && (this.guardHeld || (pf.move && L.time < pf.hitT * 0.8))) {
        const t = lock.where(_v);
        pf.yaw = Math.atan2(-(t.x - p.position.x), -(t.z - p.position.z));
      } else if (!pf.move) pf.yaw = p.yaw;
      p.faceYaw = pf.yaw;
      p.faceRate = pf.move ? 20 : 12;
      p.speedScale = pf.move ? 0.12 : pf.dodgeT > 0 ? 0.05 : 0.55;
      p.noSprint = true;
      p.strafe = this.guardHeld;
    } else {
      p.strafe = false;
    }
  }

  /** Whoever the player is fighting: someone fighting them, else the nearest in front within reach. */
  private lockTarget(): Fighter | null {
    const p = this.host.player;
    let best: Fighter | null = null;
    let bestD = 6;
    for (const f of this.npcs.values()) {
      if (f.target !== this.pf || f.down) continue;
      const d = f.where(_v).distanceTo(p.position);
      if (d < bestD) {
        bestD = d;
        best = f;
      }
    }
    return best;
  }

  /** The nearest person in front of the player (camera's way) within `range`, as a fighter-to-be. */
  private frontPerson(range: number): Person | null {
    const p = this.host.player;
    const fx = -Math.sin(p.yaw);
    const fz = -Math.cos(p.yaw);
    let best: Person | null = null;
    let score = Infinity;
    for (const q of this.host.people()) {
      if (q.hidden || q.down || !q.rig.root.visible) continue;
      const at = q.drawnPos;
      const dx = at.x - p.position.x;
      const dz = at.z - p.position.z;
      const d = Math.hypot(dx, dz);
      if (d > range || d < 0.05) continue;
      const ang = Math.acos(THREE.MathUtils.clamp((dx * fx + dz * fz) / d, -1, 1));
      if (ang > 1.0) continue;
      const s = d + ang * 1.5;
      if (s < score) {
        score = s;
        best = q;
      }
    }
    return best;
  }

  /** Tests (scripts/brawl-check.mjs): the player throws `kind` now (no pointer lock in a headless browser). */
  testAttack(kind: Kind | null = null): boolean {
    if (!this.pf.layer || !this.ready || this.pf.down) return false;
    this.playerAttack(null, kind);
    return true;
  }

  private playerAttack(input: Input | null, force: Kind | null = null): void {
    const pf = this.pf;
    const p = this.host.player;
    const L = pf.layer!;
    if (pf.sinceMove > 0.9) pf.combo = 0;
    let kind: Kind;
    if (force) kind = force;
    else if (p.sprinting || (input?.held('sprint') && Math.hypot(p.velocity.x, p.velocity.z) > 3.5)) kind = 'kick';
    else if (this.guardHeld) {
      kind = pf.heavyFlip ? 'headkick' : 'uppercut';
      pf.heavyFlip = !pf.heavyFlip;
    } else {
      kind = COMBO[pf.combo % COMBO.length];
      pf.combo += 1;
    }
    const def = MOVES[kind];
    const name = fresh(def.clips, pf.last);
    const clip = ClipLibrary.get(name);
    if (!clip) return;
    // Aim: whoever the player fights, else the nearest person in front, else where the camera looks.
    const lock = this.lockTarget();
    const person = lock ? null : this.frontPerson(3.2);
    const tp = lock ? lock.where(_v) : person ? _v.copy(person.drawnPos) : null;
    let yaw = p.yaw;
    if (tp) yaw = Math.atan2(-(tp.x - p.position.x), -(tp.z - p.position.z));
    p.faceYaw = yaw;
    pf.yaw = yaw;
    p.faceRate = 22;
    L.legs = 1;
    L.play(name, { rate: def.rate, fadeIn: 0.06, fadeOut: 0.18 });
    L.queue(STANCE, { loop: true, fadeIn: 0.22 });
    pf.move = def;
    pf.clip = name;
    pf.hitT = (clip.userData?.hit as number | undefined) ?? clip.duration * 0.4;
    pf.limb = ((clip.userData?.limb as string | undefined) ?? 'hand.R') as BoneName;
    pf.hitDone = false;
    pf.sinceMove = 0;
    pf.stanceT = 4;
    // Close the gap with a step into the blow (to where the clip's blow lands).
    const reach = ((clip.userData?.at as number[] | undefined)?.[2] ?? 0.8) + 0.1;
    if (tp) {
      const d = Math.hypot(tp.x - p.position.x, tp.z - p.position.z);
      const gap = THREE.MathUtils.clamp(d - reach, 0, 1.6);
      const v = gap * 6 + (kind === 'kick' ? 2 : 0);
      if (v > 0.1) p.push(-Math.sin(yaw) * v, -Math.cos(yaw) * v);
    }
    const victim = lock ?? (person && this.npcs.get(person)) ?? null;
    pf.aim = victim ?? person;
    victim?.incoming(pf, pf.hitT / def.rate);
    this.host.fx.swingStart(p.position.clone().setY(p.position.y + 1.3), def.power >= 2, false);
  }

  private playerDodge(input: Input): void {
    const pf = this.pf;
    const L = pf.layer!;
    const a = input.moveAxes();
    const name = a.x < -0.4 ? 'DodgeLeft' : a.x > 0.4 ? 'DodgeRight' : a.y > 0.5 ? 'Roll' : 'DodgeBack';
    if (!L.play(name, { fadeIn: 0.05, rate: name === 'Roll' ? 1.15 : 1.25, travel: name === 'Roll' ? 0.6 : DODGE_TRAVEL })) return;
    L.legs = 1;
    L.queue(STANCE, { loop: true, fadeIn: 0.25 });
    pf.dodgeT = name === 'Roll' ? 0.85 : 0.55;
    pf.stanceT = 3;
    this.host.fx.scuff(this.host.player.position);
  }

  /** The player's layer over the body each drawn frame; their blow lands on its impact frame. */
  private overlay(dt: number): void {
    const pf = this.pf;
    const L = pf.layer;
    const p = this.host.player;
    const rig = p.character;
    // Knocked out: the body is the ragdoll's; the player (and the camera) stay with it.
    const rd = pf.ko?.rd;
    if (rd && rig) {
      if (!rd.settled) rd.step(dt);
      rd.apply();
      const gy = Person.ragdolls?.heightAt(rd.pelvis.x, rd.pelvis.z) ?? p.position.y;
      if (Math.hypot(rd.pelvis.x - p.position.x, rd.pelvis.z - p.position.z) > 0.05) p.teleport(rd.pelvis.x, gy, rd.pelvis.z, p.facing);
      return;
    }
    if (L?.active) this.overlayLayer(L, dt);
    if (rig && pf.rise.active) pf.rise.apply(rig, dt);
    // Bones knocked round by blows, over everything.
    if (rig && pf.flinch.active) pf.flinch.apply(rig, dt);
  }

  private overlayLayer(L: ClipLayer, dt: number): void {
    const pf = this.pf;
    const p = this.host.player;
    const speed = Math.hypot(p.velocity.x, p.velocity.z);
    const full = !!pf.move || pf.reactT > 0 || pf.dodgeT > 0 || pf.down || L.name === 'Block';
    L.legs = THREE.MathUtils.damp(L.legs, full || speed < 0.4 ? 1 : 0, 12, dt);
    L.update(dt, 1);
    // A dodge, a stagger or a fall travels: the body goes with its clip.
    const m = L.takeMotion(_w);
    if (dt > 0 && (m.x !== 0 || m.z !== 0)) {
      const f = pf.facing();
      const c = Math.cos(f);
      const s = Math.sin(f);
      p.carry((m.x * c + m.z * s) / dt, (-m.x * s + m.z * c) / dt);
    }
    // The fist (or foot) onto the face or body of whoever it was thrown at, around the impact; then the blow lands.
    const rig = p.character;
    if (rig && pf.move && pf.aim && L.name === pf.clip && !pf.aim.down) {
      const at = pf.aim instanceof Fighter ? pf.aim.where(_w) : _w.copy(pf.aim.drawnPos);
      const dist = Math.hypot(at.x - p.position.x, at.z - p.position.z);
      const clip = ClipLibrary.get(pf.clip);
      const reachZ = (clip?.userData?.at as number[] | undefined)?.[2] ?? 0.8;
      const near = THREE.MathUtils.clamp(1 - (dist - (reachZ + 0.3)) / 0.45, 0, 1);
      const w = reachWeight(L.time, pf.hitT) * near * (pf.limb.startsWith('toe') ? 0.7 : 1);
      if (w > 1e-3) reachLimb(rig, limbChain(pf.limb), wristFor(pf.limb, strikePoint(pf.aim, pf.move.head, p.position, _limb), p.position), w);
    }
    if (pf.move && !pf.hitDone && L.name === pf.clip && L.time >= pf.hitT) {
      pf.hitDone = true;
      this.resolve(pf);
    }
  }

  private updatePlayerDown(dt: number): void {
    const pf = this.pf;
    const p = this.host.player;
    const L = pf.layer;
    pf.downT += dt;
    p.speedScale = 0;
    p.noSprint = true;
    p.faceYaw = p.facing;
    const ko = pf.ko;
    if (ko) {
      ko.t += dt;
      // Dazed: worst at first, clearing as they come round (and over the get-up).
      this.host.knockout(pf.rising ? Math.max(0, 0.5 - (pf.downT - ko.out) * 0.4) : THREE.MathUtils.clamp(1.2 - ko.t / Math.max(1, ko.out) * 0.6, 0.5, 1));
      // Lying still for long enough: up (the get-up is laid over how the body lies).
      if (!pf.rising && (ko.rd?.settled || ko.t > 6) && ko.t >= ko.out) this.startPlayerRise();
    }
    if (!L) return;
    if (!ko && !pf.rising && !L.playing && pf.downT > 1.6) {
      pf.rising = true;
      L.play('GetUp', { fadeIn: 0.35, fadeOut: 0.3 });
    }
    if (pf.rising && !L.playing) {
      pf.downT = -1;
      pf.rising = false;
      pf.health = Math.max(pf.health, pf.maxHealth * 0.4);
      pf.balance = 100;
      pf.sinceHurt = 0;
      p.speedScale = 1;
      p.noSprint = false;
      p.faceYaw = null;
      pf.stanceT = 0;
      // Hurt for a while after: a hunched walk, no running; and something to say about it.
      pf.hurtT = ko?.cause === 'blast' ? 14 : 9;
      pf.ko = null;
      this.host.knockout(0);
      this.host.voices.say(pf, 'P', 'down', p.position.clone().setY(p.position.y + 1.6), { gain: 0.95 });
    }
  }

  /**
   * The player knocked out: the body goes limp and is thrown along `dir` (level, unit) at `speed` m/s (a blast lifts it
   * too), lies there until `seconds` have passed, then gets up hurt. Nothing kills: it only takes time.
   */
  knockOutPlayer(cause: 'fist' | 'blast', dir: THREE.Vector3, speed: number, seconds: number, from: Fighter | null = null): void {
    const pf = this.pf;
    const p = this.host.player;
    const rig = p.character;
    if (!rig || !Person.ragdolls) {
      if (from) this.knockDownPlayer(from);
      return;
    }
    if (pf.ko?.rd && !pf.ko.rd.settled) {
      pf.ko.rd.launch(new THREE.Vector3(dir.x * speed * 0.5, speed * 0.3, dir.z * speed * 0.5));
      pf.ko.out = Math.max(pf.ko.out, pf.ko.t + seconds * 0.5);
      return;
    }
    pf.downT = 0;
    pf.rising = false;
    pf.move = null;
    pf.queued = false;
    pf.blocking = false;
    pf.hurtT = 0;
    pf.layer?.clear();
    pf.flinch.clear();
    rig.root.updateMatrixWorld(true);
    const rd = new Ragdoll(rig, Person.ragdolls);
    const v = new THREE.Vector3();
    if (cause === 'blast') {
      // Thrown away from it and up, the side nearer it harder: it tumbles.
      v.set(dir.x * speed, speed * 0.42 + 1.2, dir.z * speed);
      const near = new THREE.Vector3(dir.x * speed * 0.3, speed * 0.2, dir.z * speed * 0.3);
      rd.launch(v, { ftL: near, ftR: near, knL: near, knR: near }, (Math.random() - 0.5) * 2.5);
    } else {
      // A knockout blow to the head: the shoulders and head go first, the feet stay.
      const top = new THREE.Vector3(dir.x * speed * 0.8, 0.3, dir.z * speed * 0.8);
      rd.launch(v.set(dir.x * speed * 0.25, 0, dir.z * speed * 0.25), { chest: top, neck: top, head: top, shL: top, shR: top });
    }
    rd.onImpact = (at, sp) => {
      this.host.fx.fall(at, sp + 2);
      this.host.impact(0.04, 0.45);
    };
    pf.ko = { rd, t: 0, out: seconds, cause };
    this.host.slowmo(cause === 'blast' ? 0.5 : 0.35);
    this.host.knockout(1);
    this.wantRecruit.length = 0;
    for (const f of this.npcs.values()) if (f.target === pf) this.leave(f, f === from);
  }

  /** Up from a knockout: the get-up that suits how the body lies, placed and turned to match it, eased out of its pose. */
  private startPlayerRise(): void {
    const pf = this.pf;
    const p = this.host.player;
    const rig = p.character;
    const ko = pf.ko!;
    const rd = ko.rd;
    const L = pf.layer;
    pf.rising = true;
    if (!rig || !L || !rd) return;
    const pel = rd.pelvis.clone();
    const head = rd.head.clone();
    let hx = head.x - pel.x;
    let hz = head.z - pel.z;
    const hl = Math.hypot(hx, hz) || 1;
    hx /= hl;
    hz /= hl;
    const faceUp = rd.faceUp;
    const name = faceUp ? (L.has('GetUpRoll') && Math.random() < 0.4 ? 'GetUpRoll' : 'GetUp') : L.has('GetUpFront') ? 'GetUpFront' : 'GetUp';
    const clip = ClipLibrary.get(name);
    const ex = (clip?.userData ?? {}) as { fromHead?: [number, number]; fromPelvis?: [number, number] };
    // The character's facing F and origin O so the clip's lying start matches the body: its head direction onto the
    // body's, its pelvis onto the body's (the player model's GetUp: pelvis at its origin, head behind).
    const fh = ex.fromHead ?? [0, -1];
    const fp = ex.fromPelvis ?? [0, 0];
    const F = Math.atan2(hx, hz) - Math.atan2(fh[0], fh[1]);
    const c = Math.cos(F);
    const s = Math.sin(F);
    const ox = pel.x - (fp[0] * c + fp[1] * s);
    const oz = pel.z - (-fp[0] * s + fp[1] * c);
    pf.rise.capture(rig, 0.5);
    ko.rd = null;
    // (The player's yaw looks the other way from the character's facing.)
    p.teleport(ox, p.position.y, oz, F + Math.PI);
    L.legs = 1;
    L.play(name, { fadeIn: 0.001, fadeOut: 0.3, rate: name === 'GetUpFront' ? 1.3 : 1 });
  }

  private knockDownPlayer(from: Fighter): void {
    const pf = this.pf;
    const L = pf.layer;
    pf.downT = 0;
    pf.rising = false;
    pf.move = null;
    pf.queued = false;
    pf.blocking = false;
    this.host.slowmo(0.35);
    if (L) {
      L.queue(null);
      L.legs = 1;
      L.play(fresh(PLAYER_FALLS, pf.lastReact), { fadeIn: 0.06, travel: 0.35 });
    }
    // Nobody piles in on someone who is down.
    this.wantRecruit.length = 0;
    // Whoever floored the player crows about it; the rest lose interest. The fight is over.
    for (const f of this.npcs.values()) {
      if (f.target !== pf) continue;
      this.leave(f, f === from);
    }
  }

  // ---------------------------------------------------------------- people fighting

  /**
   * Hit by `by` (the player, or another person): they may fight back, run, or just glare. Called for anyone struck who
   * isn't already fighting (main.ts calls it for the T-scale's and melee weapons' hits too, with `armed`).
   */
  provoke(p: Person, by: 'player' | Person, armed = false): void {
    if (!this.fightable(p) || p.down) return;
    this.load();
    const att = by === 'player' ? this.pf : this.npcs.get(by) ?? null;
    if (!att) return;
    const f = this.npcs.get(p);
    if (f) {
      // Already fighting: a blow from someone else turns them on whoever hit them (people fight each other).
      if (f.target !== att && Math.random() < 0.6) f.target = att;
      return;
    }
    const t = this.temper(p);
    const g = this.grudges.get(p) ?? { hits: 0, at: 0 };
    if (this.time - g.at > 12) g.hits = 0;
    g.hits += 1;
    g.at = this.time;
    this.grudges.set(p, g);
    const chance = t.fight + (g.hits >= 2 ? 0.3 : 0) - (armed ? 0.3 : 0);
    if (Math.random() < chance) this.recruit(p, att, true);
    else if (g.hits >= 2 || armed || Math.random() < 0.45) {
      const at = att.where(_v);
      p.scare(at.x, at.z);
      if (Math.random() < 0.6) this.say(p, 'quit', SHOUTS.quit);
    }
  }

  /** Two people fight each other (tests; a quarrel). */
  startFight(a: Person, b: Person): void {
    if (!this.fightable(a) || !this.fightable(b)) return;
    this.load();
    const fa = this.npcs.get(a) ?? this.recruit(a, null, false);
    const fb = this.npcs.get(b) ?? this.recruit(b, null, false);
    if (fa && fb) {
      fa.target = fb;
      fb.target = fa;
    }
  }

  private recruit(p: Person, by: Fighter | null, shout: boolean): NpcFighter | null {
    if (this.npcs.size >= 6 || !this.ready) return null;
    const f = new NpcFighter(p, this.temper(p));
    f.target = by;
    this.npcs.set(p, f);
    this.watchers.delete(p);
    p.watch(null);
    p.enterFight();
    p.fight = f.fs;
    const L = f.layer;
    if (L) {
      L.play(pick(['Angry', STANCE]), { fadeIn: 0.15 });
      L.queue(STANCE, { loop: true, fadeIn: 0.25 });
    }
    f.cool = 0.6 + Math.random() * 0.6;
    if (shout) this.say(p, 'start', SHOUTS.start);
    // Friends of theirs nearby may join in against the same one.
    if (by && shout) {
      const at = p.drawnPos;
      for (const q of this.host.people()) {
        if (q === p || this.npcs.has(q) || !this.fightable(q) || q.down || q.seated) continue;
        const friend = p.friends.includes(q) || q.friends.includes(p);
        if (q.drawnPos.distanceToSquared(at) > (friend ? 64 : 25)) continue;
        if (Math.random() < (friend ? 0.6 : 0.2) * this.temper(q).fight) this.wantRecruit.push({ p: q, at: this.time + 0.6 + Math.random() * 1.4, by });
      }
    }
    return f;
  }

  /** Out of the fight: a taunt (the winner) or an angry gesture, and back to their own business. */
  private leave(f: NpcFighter, won: boolean): void {
    if (f.leaveT >= 0) return;
    f.leaveT = 1.6;
    f.move = null;
    f.fs.move.set(0, 0, 0);
    const L = f.layer;
    if (L && !f.p.down) {
      L.queue(null);
      L.play(won ? pick(TAUNTS) : 'Angry', { fadeIn: 0.15 });
    }
    if (won) this.say(f.p, 'win', SHOUTS.win);
  }

  private drop(f: NpcFighter): void {
    this.npcs.delete(f.p);
    f.p.leaveFight();
    for (const g of this.npcs.values()) if (g.target === f) g.target = null;
  }

  /** A person's fight AI for this frame: where to stand, when to strike. */
  private think(f: NpcFighter, dt: number, playerOnFoot: boolean): void {
    const p = f.p;
    f.age += dt;
    f.reactT = Math.max(0, f.reactT - dt);
    f.dodgeT = Math.max(0, f.dodgeT - dt);
    f.sinceHurt += dt;
    if (f.sinceHurt > 1.2) f.balance = Math.min(100, f.balance + dt * 22);
    if (f.reactT <= 0 && f.blocking) {
      f.blocking = false;
      f.layer?.letGo();
    }
    if (p.hidden || (!p.rig.root.visible && !p.down)) {
      this.drop(f);
      return;
    }
    // Down: the person handles the fall, the ragdoll and the get-up. Once up: beaten ones run, the rest fight on.
    if (p.down) {
      f.wasDown = true;
      f.move = null;
      f.blocking = false;
      return;
    }
    if (f.wasDown) {
      f.wasDown = false;
      f.balance = 100;
      if (f.beaten || f.health < f.maxHealth * 0.25) {
        this.drop(f);
        p.hurtT = 25;
        const at = f.target ? f.target.where(_v) : p.drawnPos;
        p.scare(at.x, at.z);
        this.say(p, 'quit', SHOUTS.quit);
        return;
      }
      f.layer?.play(STANCE, { loop: true, fadeIn: 0.3 });
    }
    if (f.leaveT >= 0) {
      f.leaveT -= dt;
      f.fs.move.set(0, 0, 0);
      f.fs.legs = 1;
      if (f.leaveT < 0) this.drop(f);
      return;
    }
    const tgt = f.target;
    // Nobody to fight (they fled, went down for good, or the player drove off): it's over.
    if (!tgt || (tgt.isPlayer && !playerOnFoot) || (!tgt.isPlayer && !this.npcs.has((tgt as NpcFighter).p))) {
      this.leave(f, false);
      return;
    }
    const me = f.where(_w);
    const them = tgt.where(_v);
    const dx = them.x - me.x;
    const dz = them.z - me.z;
    const dist = Math.hypot(dx, dz) || 1e-3;
    if (dist > 14) f.lostT += dt;
    else f.lostT = 0;
    if (f.lostT > 3) {
      this.leave(f, false);
      return;
    }
    // A downed opponent: wait for them (the player down ends the fight; see knockDownPlayer).
    const fs = f.fs;
    fs.face = Math.atan2(dx, dz);
    fs.turnRate = f.move ? 4 : 9;
    fs.look!.set(them.x, them.y + 1.5, them.z);
    f.shove.multiplyScalar(Math.exp(-6 * dt));
    const L = f.layer;
    if (!L) return;
    if (f.move && L.name !== f.clip) f.move = null;
    if (f.reactT <= 0 && L.name === 'Dizzy') L.play(STANCE, { loop: true, fadeIn: 0.3 });
    fs.reach = null;
    if (f.move || f.reactT > 0) {
      // Throwing a blow, or reeling from one.
      fs.move.copy(f.shove);
      fs.legs = 1;
      this.keepApart(f, dist, dx / dist, dz / dist);
      // Closing the gap through the wind-up (distance matching): stepping in so the target is where the blow lands.
      if (f.move && L.name === f.clip && !tgt.down && L.time < f.hitT) {
        const gap = dist - (f.reachZ + 0.12);
        if (gap > 0.03) fs.move.addScaledVector(_k.set(dx / dist, 0, dz / dist), Math.min(3, gap / Math.max(0.08, f.hitT - L.time)));
      }
      // The fist (or foot) reaching for the face or body around the impact (only for a target about where it lands).
      if (f.move && L.name === f.clip && !tgt.down) {
        const near = THREE.MathUtils.clamp(1 - (dist - (f.reachZ + 0.3)) / 0.45, 0, 1);
        const w = reachWeight(L.time, f.hitT) * near * (f.limb.startsWith('toe') ? 0.7 : 1);
        if (w > 1e-3) fs.reach = { limb: f.limb, at: wristFor(f.limb, strikePoint(tgt, f.move.head, me, f.reachAt), me), w };
      }
      return;
    }
    // Hurt badly: some lose heart and run.
    if (f.health < f.maxHealth * 0.3 && f.age > 3 && Math.random() < dt * 0.25 * (1.2 - f.t.aggression)) {
      this.drop(f);
      p.hurtT = 20;
      p.scare(them.x, them.z);
      this.say(p, 'quit', SHOUTS.quit);
      return;
    }
    // Footwork: in to striking range, back out of crowding, circling at range.
    const ideal = 1.0;
    const ux = dx / dist;
    const uz = dz / dist;
    let speed = 0;
    let mx = 0;
    let mz = 0;
    f.circleT -= dt;
    if (f.circleT <= 0) {
      f.circleT = 1.2 + Math.random() * 2;
      if (Math.random() < 0.4) f.circle = -f.circle;
    }
    if (tgt.down) {
      // Standing over them, not too close.
      if (dist < 1.8) {
        mx = -ux;
        mz = -uz;
        speed = 0.8;
      }
    } else if (dist > ideal + 0.35) {
      mx = ux;
      mz = uz;
      speed = dist > 5 ? 3.6 : dist > 2.2 ? 2.1 : 1.3;
    } else if (dist < ideal - 0.3) {
      mx = -ux;
      mz = -uz;
      speed = 1.1;
    } else {
      mx = -uz * f.circle;
      mz = ux * f.circle;
      speed = 0.55 + f.t.aggression * 0.3;
    }
    fs.move.set(mx * speed, 0, mz * speed).add(f.shove);
    fs.legs = speed > 0.3 ? 0 : 1;
    this.keepApart(f, dist, ux, uz);
    if (!L.playing) L.play(STANCE, { loop: true, fadeIn: 0.3 });
    // A blow, when in range and ready.
    f.cool -= dt;
    if (f.cool <= 0 && !tgt.down && dist < ideal + 0.5) this.npcAttack(f, dist);
  }

  /**
   * Never inside the other one: closer than PERSONAL to whoever they fight (a step in with a blow, a dodge, the
   * player's lunge), they are pushed straight back out; other people in the way are stepped round the same way.
   */
  private keepApart(f: NpcFighter, dist: number, ux: number, uz: number): void {
    const fs = f.fs;
    if (dist < PERSONAL) fs.move.addScaledVector(_k.set(-ux, 0, -uz), (PERSONAL - dist) * 9);
    const me = f.p.drawnPos;
    for (const g of this.npcs.values()) {
      if (g === f || g.down) continue;
      const o = g.p.drawnPos;
      const dx = me.x - o.x;
      const dz = me.z - o.z;
      const d = Math.hypot(dx, dz);
      if (d < 0.65 && d > 1e-3) fs.move.add(_k.set(dx / d, 0, dz / d).multiplyScalar((0.65 - d) * 7));
    }
  }

  private npcAttack(f: NpcFighter, dist: number): void {
    const L = f.layer!;
    let total = 0;
    for (const [, w] of NPC_PICKS) total += w;
    let r = Math.random() * total;
    let kind: Kind = 'jab';
    for (const [k, w] of NPC_PICKS) {
      r -= w;
      if (r <= 0) {
        kind = k;
        break;
      }
    }
    // Kicks from a step further out; head kicks only from the able.
    if (kind === 'headkick' && f.t.skill < 0.5) kind = 'kick';
    if (dist > 1.25 && kind !== 'kick' && kind !== 'headkick') kind = Math.random() < 0.5 ? 'kick' : 'cross';
    const def = MOVES[kind];
    const name = fresh(def.clips, f.last);
    const clip = ClipLibrary.get(name);
    if (!clip) return;
    const rate = def.rate * (0.88 + f.t.skill * 0.22);
    L.legs = 1;
    L.play(name, { rate, fadeIn: 0.08, fadeOut: 0.2 });
    L.queue(STANCE, { loop: true, fadeIn: 0.22 });
    f.move = def;
    f.clip = name;
    f.hitT = (clip.userData?.hit as number | undefined) ?? clip.duration * 0.4;
    f.limb = ((clip.userData?.limb as string | undefined) ?? 'hand.R') as BoneName;
    f.reachZ = (clip.userData?.at as number[] | undefined)?.[2] ?? 0.8;
    f.hitDone = false;
    f.fs.move.set(0, 0, 0);
    this.host.fx.swingStart(f.bone('chest', new THREE.Vector3()), def.power >= 2, f.female);
    f.cool = (1.7 - f.t.skill * 0.6 - f.t.aggression * 0.5) * (0.7 + Math.random() * 0.9) + clip.duration / rate * 0.5;
    f.target?.incoming(f, f.hitT / rate);
  }

  // ---------------------------------------------------------------- blows landing

  /** A blow's impact frame: who it meets (its target, or anyone in the way), and what happens to them. */
  private resolve(att: Fighter): void {
    const def = att.move!;
    const at = att.bone(att.limb, _limb);
    const me = att.where(new THREE.Vector3());
    const f = att.facing();
    const fwdX = Math.sin(f);
    const fwdZ = Math.cos(f);
    // Candidates: everyone who could be in front within reach (the player, people fighting or not).
    let best: { who: Fighter | Person; d: number } | null = null;
    const consider = (who: Fighter | Person, pos: THREE.Vector3, ground: number) => {
      const rx = pos.x - me.x;
      const rz = pos.z - me.z;
      const along = rx * fwdX + rz * fwdZ;
      if (along < 0.1) return;
      // The limb's distance from their body (a vertical line), and the body's from the attacker.
      const dl = Math.hypot(at.x - pos.x, at.z - pos.z);
      const dBody = Math.hypot(rx, rz);
      const side = Math.abs(rx * fwdZ - rz * fwdX);
      const inLine = side < 0.45 && dBody < 1.0 + (def.kind === 'kick' || def.kind === 'headkick' ? 0.75 : 0.45);
      if (dl > 0.5 && !inLine) return;
      if (at.y < ground + 0.25 || at.y > ground + 2.1) return;
      const d = Math.min(dl, dBody * 0.6);
      // Whoever they meant to hit wins a tie.
      const bias = att.target && (att.target === who || (att.target as NpcFighter).p === who) ? -0.3 : 0;
      if (!best || d + bias < best.d) best = { who, d: d + bias };
    };
    if (!att.isPlayer) {
      const pp = this.pf.where(_v);
      if (!this.pf.down) consider(this.pf, pp.clone(), pp.y);
    }
    for (const q of this.host.people()) {
      if (q.hidden || q.down || !q.rig.root.visible) continue;
      if (!att.isPlayer && (att as NpcFighter).p === q) continue;
      const pos = q.drawnPos.clone();
      consider(this.npcs.get(q) ?? q, pos, pos.y);
    }
    const hit = best as { who: Fighter | Person; d: number } | null;
    if (!hit) {
      // Into a vehicle (Kalki): a clang and a dent, and punching steel stings.
      if (this.host.solid?.(at, _k.set(fwdX, 0, fwdZ), def.power)) {
        if (att.isPlayer) this.host.player.flinch = 0.7;
        return;
      }
      this.host.fx.whoosh(at, def.power >= 2);
      return;
    }
    if (def.power >= 2 && !att.female) this.host.fx.voice(at, 'effort', false, def.power / 3);
    this.contacts.push(at.distanceTo(strikePoint(hit.who instanceof Fighter ? hit.who : hit.who, def.head, me, new THREE.Vector3())));
    if (this.contacts.length > 20) this.contacts.shift();
    if (hit.who instanceof Fighter) this.land(att, hit.who, def, at);
    else {
      // A bystander: they take it like anyone, then decide what to do about it.
      const p = hit.who;
      this.reactPerson(p, null, att, def, at);
      this.provoke(p, att.isPlayer ? 'player' : (att as NpcFighter).p);
    }
  }

  /** A blow meeting a fighter: blocked, dodged, or landing (health, balance, a reaction or a knockdown). */
  private land(att: Fighter, vic: Fighter, def: MoveDef, at: THREE.Vector3): void {
    const a = att.where(new THREE.Vector3());
    const b = vic.where(new THREE.Vector3());
    const dir = new THREE.Vector3(b.x - a.x, 0, b.z - a.z);
    if (dir.lengthSq() < 1e-6) dir.set(Math.sin(att.facing()), 0, Math.cos(att.facing()));
    dir.normalize();
    if (vic.dodgeT > 0) {
      this.host.fx.whoosh(at, def.power >= 2);
      return;
    }
    const facingAtt = Math.abs(angleDiff(vic.facing(), Math.atan2(-dir.x, -dir.z))) < 1.2;
    if (vic.blocking && facingAtt && def.kind !== 'headkick') {
      // Blocked: a jolt through the guard, little else.
      vic.health -= def.dmg * 0.1;
      vic.balance -= def.power * 7;
      vic.sinceHurt = 0;
      this.host.fx.impact(at, dir, def.power * 0.6, 'block', vic.isPlayer);
      this.knockBones(vic, at, dir, def.power * 0.3);
      this.host.impact(0.03, vic.isPlayer ? 0.18 : 0.06);
      vic.layer?.play('Block', { from: 0.15, fadeIn: 0.05, hold: vic.isPlayer && this.guardHeld ? 0.3 : undefined });
      vic.layer?.queue(STANCE, { loop: true, fadeIn: 0.25 });
      if (vic.isPlayer) this.host.player.push(dir.x * 1.2, dir.z * 1.2);
      else (vic as NpcFighter).shove.addScaledVector(dir, 1.2);
      return;
    }
    // Hit by someone they weren't fighting: they may turn on them instead.
    if (!vic.isPlayer && vic.target !== att && Math.random() < 0.55) vic.target = att;
    const dmg = def.dmg * (att.isPlayer ? 1 : 0.6) * (0.85 + Math.random() * 0.3);
    vic.health -= dmg;
    vic.balance -= def.power * 26 + (vic.sinceHurt < 1 ? 10 : 0);
    vic.sinceHurt = 0;
    vic.move = null;
    const kind = def.kind === 'kick' || def.kind === 'headkick' ? 'kick' : 'punch';
    this.host.fx.impact(at, dir, def.power, kind, vic.isPlayer);
    this.host.fx.voice(b.setY(b.y + 1.5), 'pain', vic.female, def.power / 3);
    this.host.impact(def.power >= 2.5 ? 0.09 : def.power >= 1.6 ? 0.05 : 0.03, vic.isPlayer ? 0.25 + def.power * 0.1 : def.power >= 2 ? 0.25 : 0.12);
    if (vic.isPlayer) {
      this.knockBones(vic, at, dir, def.power);
      this.hurtPlayer(att, def, dir, at);
    } else this.reactPerson((vic as NpcFighter).p, vic as NpcFighter, att, def, at);
  }

  /** The bones near a blow knocked round (springing back): the player's, or a person's. */
  private knockBones(vic: Fighter | Person, at: THREE.Vector3, dir: THREE.Vector3, strength: number): void {
    if (vic instanceof Fighter) {
      if (vic.isPlayer) {
        const rig = this.host.player.character;
        if (rig) this.pf.flinch.hit(rig, at, dir, strength);
      } else (vic as NpcFighter).p.punch(at, dir, strength);
    } else vic.punch(at, dir, strength);
  }

  private hurtPlayer(att: Fighter, def: MoveDef, dir: THREE.Vector3, at: THREE.Vector3): void {
    const pf = this.pf;
    const p = this.host.player;
    const L = pf.layer;
    pf.queued = false;
    if (pf.health <= 0) {
      pf.health = 0;
      this.knockOutPlayer('fist', dir, 2.4 + def.power, 2 + def.power * 0.6, att);
      return;
    }
    p.push(dir.x * (1 + def.power * 0.7), dir.z * (1 + def.power * 0.7));
    p.flinch = 1;
    if (def.head) this.host.spray(at, dir);
    if (def.head && def.power >= 1.6 && Math.random() < 0.35) this.host.blood(at, dir, 0.2 + def.power * 0.1);
    pf.reactT = 0.35;
    pf.stanceT = 4;
    if (!L) return;
    const side = this.sideOf(pf, at);
    const name = def.power >= 2.4 && pf.balance < 40 ? 'Stumble' : (def.head ? REACT_HEAD : REACT_BODY)[side > 0 ? 0 : 1];
    if (name === 'Stumble') pf.balance = 100;
    L.legs = 1;
    L.play(name, { fadeIn: 0.04, fadeOut: 0.2, rate: name === 'Stumble' ? 1.3 : 0.95 });
    L.queue(STANCE, { loop: true, fadeIn: 0.25 });
  }

  /** Which side of the victim the blow lands on: +1 their right, -1 their left. */
  private sideOf(vic: Fighter | Person, at: THREE.Vector3): number {
    const f = vic instanceof Fighter ? vic.facing() : vic.facing;
    const pos = vic instanceof Fighter ? vic.where(_w) : vic.drawnPos;
    // The character's right is (-cos f, sin f) (its +x is its left).
    return Math.sign((at.x - pos.x) * -Math.cos(f) + (at.z - pos.z) * Math.sin(f)) || 1;
  }

  /**
   * A person taking a blow (a fighter, or a bystander: `f` null): a reaction for the blow and the side it came from
   * (never the same one twice running), a stagger when their balance goes, or a knockdown.
   */
  private reactPerson(p: Person, f: NpcFighter | null, att: Fighter, def: MoveDef, at: THREE.Vector3): void {
    const a = att.where(new THREE.Vector3());
    const pos = p.drawnPos.clone();
    const dir = new THREE.Vector3(pos.x - a.x, 0, pos.z - a.z);
    if (dir.lengthSq() < 1e-6) dir.set(Math.sin(att.facing()), 0, Math.cos(att.facing()));
    dir.normalize();
    if (!f) {
      // Not fighting: their own bookkeeping (a bystander's health and balance live in the grudge).
      this.host.fx.impact(at, dir, def.power, def.kind === 'kick' || def.kind === 'headkick' ? 'kick' : 'punch', false);
      this.host.fx.voice(pos.clone().setY(pos.y + 1.5), 'pain', this.temper(p).female, def.power / 3);
      this.host.impact(def.power >= 2.5 ? 0.08 : 0.04, def.power >= 2 ? 0.22 : 0.1);
    }
    const lastReact = f ? f.lastReact : [];
    p.punch(at, dir, def.power);
    // A blow to the face throws spit and sweat; a hard one draws blood (more as they take a beating).
    if (def.head) this.host.spray(at, dir);
    const worn = f ? 1 - Math.max(0, f.health) / f.maxHealth : 0;
    if (def.head && def.power >= 1.6 && Math.random() < 0.3 + worn * 0.45) this.host.blood(at, dir, 0.25 + def.power * 0.12);
    const fromBehind = Math.abs(angleDiff(p.facing, Math.atan2(dir.x, dir.z))) < 1.0;
    const balance = f ? f.balance : 100 - def.power * 30;
    const health = f ? f.health : 100;
    const knock = health <= 0 || balance <= 0 || (def.power >= 2.6 && Math.random() < 0.6) || (def.power >= 2 && balance < 45) || (!f && def.power >= 2.3);
    if (knock) {
      if (f) {
        f.balance = 100;
        if (f.health <= 0) f.beaten = true;
        f.move = null;
        f.blocking = false;
      }
      const list = fromBehind ? FALL_BEHIND : def.kind === 'uppercut' ? FALL_UPPER : FALL_FRONT;
      const name = fresh(list, lastReact);
      // Facing the blow (a fall from the front goes over backwards), or away from it.
      const face = fromBehind ? Math.atan2(dir.x, dir.z) : Math.atan2(-dir.x, -dir.z);
      const from = FALL_FROM[name] ?? (ClipLibrary.get(name)?.userData?.go as number | undefined) ?? 0;
      const ok = p.fallWith(name, face, a.x, a.z, { force: def.power * 1.4, from, rate: 1.2 });
      if (!ok) p.knockDown(dir.x, dir.z, 2.6 + 0.5 * def.power, 'scale', a.x, a.z, at);
      this.host.slowmo(def.power >= 2.5 ? 0.32 : 0.2);
      this.bigMoment(pos);
      // The player crows over a knockdown now and then.
      if (att.isPlayer && Math.random() < 0.45) {
        const pp = this.host.player.position;
        window.setTimeout(() => this.host.voices.say(this.pf, 'P', 'taunt', pp.clone().setY(pp.y + 1.6), { gain: 0.9 }), 700);
      }
      return;
    }
    // Hit and still up: a word about it, now and then (more often from someone who wasn't fighting).
    if (Math.random() < (f ? 0.22 : 0.5)) this.say(p, 'hurt');
    const L = p.clips();
    if (!L) {
      p.hit(a.x, a.z, 1, dir.x, dir.z);
      return;
    }
    let name: string;
    if (balance < 35 && Math.random() < 0.7) {
      name = fresh(['Stumble', 'Dizzy'], lastReact);
      if (f) f.balance = Math.max(f.balance, 30);
    } else {
      const side = this.sideOf(p, at);
      const pair = def.head ? REACT_HEAD : REACT_BODY;
      name = pair[side > 0 ? 0 : 1];
      if (lastReact[lastReact.length - 1] === name && def.power >= 1.5) name = Math.random() < 0.5 ? 'Stumble' : pair[side > 0 ? 1 : 0];
      lastReact.push(name);
      while (lastReact.length > 2) lastReact.shift();
    }
    L.legs = 1;
    L.play(name, { fadeIn: 0.04, fadeOut: 0.2, rate: name === 'Stumble' ? 1.35 : 0.85 + def.power * 0.08 });
    if (f) {
      // (A daze is cut short by think() once reactT runs out.)
      L.queue(STANCE, { loop: true, fadeIn: 0.25 });
      f.reactT = name === 'Dizzy' ? 1.1 : name === 'Stumble' ? 0.9 : 0.35;
      f.shove.addScaledVector(dir, name === 'Stumble' ? 0 : 0.8 + def.power * 0.5);
    } else {
      // A bystander's flinch through the person's own reaction (the glare, the stumble back), and the clip over it.
      p.hit(a.x, a.z, 1, dir.x, dir.z);
      L.play(name, { fadeIn: 0.04, fadeOut: 0.2 });
    }
  }

  /** Someone went down: the crowd reacts. */
  private bigMoment(at: THREE.Vector3): void {
    if (this.watchers.size >= 2) this.host.fx.ooh(at);
    for (const [q, loop] of this.watchers) {
      if (Math.random() < 0.5 && q.drawnPos.distanceToSquared(at) < 256) {
        const L = q.clips();
        if (!L) continue;
        L.play(pick(WATCH_BIG), { fadeIn: 0.15 });
        L.queue(loop, { loop: true, fadeIn: 0.35 });
      }
    }
  }

  // ---------------------------------------------------------------- the crowd

  private crowd(dt: number): void {
    // Where the fight is: the middle of everyone in it (the player too, if they're in it).
    const c = this.center.set(0, 0, 0);
    let n = 0;
    let playerIn = false;
    for (const f of this.npcs.values()) {
      c.add(f.where(_v));
      n += 1;
      if (f.target === this.pf) playerIn = true;
    }
    if (playerIn || this.pf.move || this.pf.down) {
      c.add(this.host.player.position);
      n += 1;
    }
    if (n) c.divideScalar(n);
    this.fightOn = n >= 2 || (n >= 1 && this.npcs.size > 0) ? 4 : Math.max(0, this.fightOn - dt);
    this.host.fx.crowd(dt, this.fightOn > 0 ? c : null, this.watchers.size);
    this.watchTick -= dt;
    if (this.watchTick > 0) return;
    this.watchTick = 0.5;
    if (this.fightOn <= 0) {
      if (this.watchers.size) {
        for (const q of this.watchers.keys()) q.watch(null);
        this.watchers.clear();
      }
      return;
    }
    for (const [q, loop] of this.watchers) {
      if (q.down || q.hidden || this.npcs.has(q) || q.drawnPos.distanceToSquared(c) > 22 * 22) {
        q.watch(null);
        this.watchers.delete(q);
      } else q.watch(c, loop);
    }
    if (!this.ready) return;
    for (const q of this.host.people()) {
      if (this.watchers.size >= 12) break;
      if (this.watchers.has(q) || this.npcs.has(q) || this.decided.has(q)) continue;
      if (q.hidden || q.down || q.busy || q.directed || !q.rig.root.visible) continue;
      const d2 = q.drawnPos.distanceToSquared(c);
      if (d2 > 16 * 16) continue;
      this.decided.add(q);
      const t = this.temper(q);
      const timid = !t.guard && t.fight < 0.45 && Math.random() < 0.55;
      if (timid && d2 < 7 * 7 && !t.story) {
        q.scare(c.x, c.z);
        continue;
      }
      if (Math.random() < 0.2) continue;
      const loop = timid && d2 < 10 * 10 && Math.random() < 0.4 ? 'Cower' : pick(WATCH_LOOPS);
      this.watchers.set(q, loop);
      q.watch(c, loop);
      if (Math.random() < 0.3) this.say(q, 'watch', SHOUTS.watch);
    }
    // People decide afresh for the next fight.
    if (this.fightOn < 0.6) this.decided = new WeakSet();
  }

  /**
   * A melee weapon's swing (tscale.ts): a downloaded swing over the player's body, played at the rate that brings its
   * blow (extras.hit, where the hand moves fastest) to `hitAt` seconds in, the middle of the move's hit window. The
   * blade is placed from the hand bone, so it follows the clip, and the move's own sweep finds what it hits.
   */
  swing(id: string, dur: number, hitAt: number, twoHanded: boolean): void {
    const L = this.pf.layer;
    if (!this.ready) this.load();
    const names = SWINGS[id]?.[twoHanded ? 1 : 0];
    if (!L || !this.ready || !names || this.pf.down) return;
    const name = fresh(names, this.pf.last);
    const clip = ClipLibrary.get(name);
    if (!clip) return;
    const hit = (clip.userData?.hit as number | undefined) ?? clip.duration * 0.4;
    // Up to 1.8 times as fast; a quicker weapon than that starts the clip partway into its wind-up instead.
    const rate = THREE.MathUtils.clamp(hit / Math.max(0.05, hitAt), 0.6, 1.8);
    const from = Math.max(0, hit - hitAt * rate);
    L.queue(null);
    L.legs = 1;
    // In fast, out over the swing's recovery: back to the weapon's own pose as the move ends.
    L.play(name, { rate, from, fadeIn: 0.05, fadeOut: Math.min(0.25, dur * 0.3) });
    this.swingT = Math.min(dur + 0.1, (clip.duration - from) / rate);
  }

  /** A person struck by the T-scale or a melee weapon (main.ts): it may start a fight, or send them running. */
  struck(p: Person, power: number, at?: THREE.Vector3, dir?: THREE.Vector3): void {
    if (at && dir) p.punch(at, dir, power * 1.3);
    if (power >= 2) return;
    this.provoke(p, 'player', true);
  }
}
