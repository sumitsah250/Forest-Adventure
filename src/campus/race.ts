// The WRC Go-Kart Grand Prix: the player and five rivals in buggies (Kalki's model, each in its own paint:
// raceKart.ts), two laps of the campus's edge (raceTrack.ts): down the main road, through the WRC Ground, along
// the ring road past the Girls Hostel and back to the fountain.
//
//   intro      a camera sweep over the grid under the start gantry (E or Space skips it)
//   countdown  three red lights, then green
//   racing     the rivals drive the line (below); positions, laps (an air horn for each), the race clock;
//              crashes spin buggies out, a hard ram shoves, pops and rolls the one hit (bits fly, it smokes),
//              and a buggy on its roof, stuck or far off the course is put back on the line
//   finished   the player is over the line: a slow orbit round their buggy while it rolls on
//   replay     the race's best moments (about 6 s): the player's biggest jump, hardest crash or best overtake,
//              and the finish, each from its own camera, from a recording of every buggy (20 a second)
//   results    the order, times and laps and the player's place, then the host pays out (main.ts)
//
// Between races the Automobile Club's registration desk stands by the start line (raceDesk.ts): the player signs
// up there (main.ts opens raceSignup) and the race starts.
//
// The rivals: each follows the racing line (the ideal line through the bends, plus a lane of its own that
// wanders a little and moves over to pass), at the speed the line allows there times its skill, braking for
// what is ahead, and boosting down the long straights. Slower buggies ahead push it to the side with room,
// or make it wait (and honk). Lined up for a ramp or a hump it keeps to the middle of it. A little catch-up
// keeps the pack together: rivals far ahead of the player ease off, ones far behind push a little harder.
//
// The crowd: groups along the course (the start line, the bank, the stands, the far side, the courts, the
// Girls Hostel, the back road, the fountain) cheer as the buggies go by.
//
// Jumps: when the player flies a ramp or a hump, the camera cuts to a close-up from beside the jump (or from
// ahead of the landing) and the game slows down for the flight, then cuts back on landing.

import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { GROUP, groups, type PhysicsWorld } from '../physics/physics.ts';
import type { RaceMood } from './raceMusic.ts';
import type { TerrainData } from '../world/terrain.ts';
import type { Input } from '../core/input.ts';
import type { Player } from '../player/player.ts';
import { Person } from '../character/person.ts';
import type { Outfit } from '../character/humanoid.ts';
import { loadCharacterModel } from '../character/playerModel.ts';
import type { CampusGround } from './ground.ts';
import type { CampusUI } from './ui.ts';
import { base } from './story/outfits.ts';
import { PROBE, walkSurface } from './people.ts';
import type { KartUpgrades } from './kart.ts';
import { GoKart, type Livery } from './raceKart.ts';
import { CROWDS, GRID, RaceCourse, RaceRoute, STANDS, surfaceY, uv } from './raceTrack.ts';
import { CrashFx } from './raceFx.ts';
import { RaceDesk } from './raceDesk.ts';

export const LAPS = 2;

/** What the race needs from the game: sounds, sparks and dust, a shout over someone's head. */
export interface RaceFx {
  sound(name: string, at?: THREE.Vector3, gain?: number): void;
  impact(strength: number, at: THREE.Vector3): void;
  chime(step: number): void;
  sparks(at: THREE.Vector3, vel: THREE.Vector3, colour: THREE.Color, life: number): void;
  burst(at: THREE.Vector3, colour: THREE.Color, count: number, speed: number): void;
  dust(dt: number, at: THREE.Vector3, back: THREE.Vector3, speed: number, surface: string): void;
  bark(at: THREE.Vector3, line: string): void;
}

export interface RaceHost {
  scene: THREE.Scene;
  physics: PhysicsWorld;
  ground: CampusGround;
  player: Player;
  ui: CampusUI;
  /** Where the race HUD goes (the game's UI root). */
  hud: HTMLElement;
  people: () => Person[];
  fx: RaceFx;
}

export interface Rival {
  name: string;
  /** Kalki paint: body panels and trim. */
  body: string;
  trim: string;
  number: number;
  outfit: Outfit;
  /** Share of the line's speed it drives at (0.85..1). */
  skill: number;
}

export interface RaceOptions {
  playerName: string;
  /** The player's buggy: their Kalki paint (null: as built), their colour in the HUD, their number. */
  player: { body: string | null; trim: string | null; colour: string; number: number };
  /** Kalki's garage upgrades: the player's buggy has them, and so (a fair race) do the rivals'. */
  upgrades: KartUpgrades;
  /** After dark: the buggies' lamps lit. */
  night?: boolean;
  rivals?: Rival[];
  /** The results card offers "Race again" (free roam; not a story race). */
  again?: boolean;
}

export interface RaceResult {
  quit: boolean;
  /** 1 = won. */
  place: number;
  time: number;
  board: { name: string; colour: string; time: number; player: boolean }[];
  /** Where the player's buggy ended up (Kalki goes there: main.ts), and whether the player got out beside it. */
  kart: { x: number; z: number; heading: number };
  /** The player's lap times (s). */
  laps: number[];
  /** The player chose "Race again" on the results card. */
  again: boolean;
}

const kit = (id: string, model: Outfit['model'], o: Partial<Outfit>): Outfit => ({
  ...base, id, model, skin: '#a77352', hair: '#16110d', top: '#333', topPattern: 'knit', trousers: '#2a2f38', trouserPattern: 'denim',
  boots: '#1a1a1a', headwear: 'none', backpack: null, ...o,
});

/** The Automobile Club's racers: one of each campus body, each buggy in its own paint. */
export const CLUB_RIVALS: Rival[] = [
  { name: 'Bibek', body: '#1f5fae', trim: '#e8eef5', number: 12, skill: 0.97, outfit: kit('race-bibek', 'character5', { top: '#2f4a2f' }) },
  { name: 'Prakriti', body: '#f29a1c', trim: '#2a1a12', number: 21, skill: 0.955, outfit: kit('race-prakriti', 'woman01', { skin: '#b58262', female: true, hairStyle: 'ponytail', top: '#1b1b1b' }) },
  { name: 'Rohan', body: '#1f8a4c', trim: '#f2c84b', number: 5, skill: 0.94, outfit: kit('race-rohan', 'matt', { skin: '#b07a58', top: '#8fb3d9', topPattern: 'canvas' }) },
  { name: 'Anisha', body: '#6a2fc9', trim: '#ffd23f', number: 33, skill: 0.925, outfit: kit('race-anisha', 'amber', { skin: '#b58262', female: true, hairStyle: 'ponytail', top: '#3a2a20' }) },
  { name: 'Nisha', body: '#e9ecef', trim: '#d0142c', number: 9, skill: 0.91, outfit: kit('race-nisha', 'megane', { skin: '#a8724f', female: true, hairStyle: 'bun', top: '#e6e3da' }) },
];

/** Spectators: the campus bodies in a few colours (the Girls Hostel's crowd from the women's). */
const FANS: Outfit[] = [
  kit('fan-1', 'woman01', { skin: '#b58262', female: true, hairStyle: 'long', top: '#c8202e' }),
  kit('fan-2', 'matt', { skin: '#a8724f', top: '#1f5fae' }),
  kit('fan-3', 'character5', { skin: '#9c6a4c' }),
  kit('fan-4', 'amber', { skin: '#b07a58', female: true, hairStyle: 'ponytail', top: '#f29a1c' }),
  kit('fan-5', 'megane', { skin: '#a77352', female: true, hairStyle: 'bun', top: '#e6e3da' }),
];
const WOMEN = [0, 3, 4];

/** No spin-outs for this long after the green light (s). */
const START_GRACE = 3.5;

/** Spectators further than this from the camera are not drawn, and further than FAN_THINK not animated (m). */
const FAN_DRAW = 55;
const FAN_THINK = 70;
/** Rival buggies further than this from the camera (m) are drawn without their small parts and shadows. */
const KART_NEAR = 36;
/** A buggy this close to a spectator (m) gets a cheer. */
const CHEER_DIST = 16;

/** The player's grid slot (0 is pole): second row, outside. */
const PLAYER_SLOT = 3;
/** Intro sweep and countdown (s). */
const INTRO = 5.4;
const LIGHT_STEP = 0.9;
/** After the player finishes: the orbit (game s), then the replay, then the results. */
const FINISH_HOLD = 2.6;
/** The replay: how long each moment plays (real s), and the recording (samples a second, floats per buggy each). */
const CLIP_T = 2;
const REC_HZ = 20;
const REC_F = 9;
const REC_MAX = REC_HZ * 480;
/** Close-up jump camera: slow motion, how long after landing it holds, the gap before another, and before another hump. */
const JUMP_SLOW = 0.32;
const JUMP_HOLD = 0.3;
const JUMP_COOL = 6;
const HUMP_COOL = 22;
/** Putting a buggy back: upside down this long, stuck, or this far off the line for OFF_TIME. */
const UPSET_RESET = 1.6;
const OFF_DIST = 7;
const OFF_TIME = 3.5;
/** Headway: a buggy that gains less than PROGRESS_M along the line in this long is put back on it (s). */
const PROGRESS_M = 5;
const PROGRESS_RIVAL = 6;
const PROGRESS_SINGLE = 3;
const PROGRESS_PLAYER = 10;
/**
 * Buggy-to-buggy: the contact force (N) below which it is a scrape, and the closing speeds (m/s) of the lightest
 * ram that counts and of one as hard as they come.
 */
const SCRAPE = 5000;
const RAM_FROM = 1.2;
const RAM_FULL = 9.5;
/** Slow motion when the player is in a big crash: time scale, and how long (real s). */
const CRASH_SLOW = 0.4;
const CRASH_SLOW_T = 0.65;

interface Racer {
  name: string;
  kart: GoKart;
  player: boolean;
  colour: string;
  /** Along the line (m), the nearest sample, how far left of it (m) and how far from it (m). */
  s: number;
  idx: number;
  lat: number;
  d: number;
  lap: number;
  finished: number | null;
  /** Over the line and parked by the road (out of the way of those still racing). */
  parked: boolean;
  // Rival driving.
  skill: number;
  lane: number;
  laneTo: number;
  laneT: number;
  stuckT: number;
  stuckN: number;
  reverseT: number;
  offT: number;
  /** Where it last made headway along the line (m) and the seconds since. */
  progS: number;
  progT: number;
  lastSteer: number;
  /** Held up behind the player (s), and the gap before it honks again (s). */
  blockedT: number;
  honkT: number;
  look: THREE.Vector3;
  /** For tests: the speed it last aimed for, and who held it up. */
  dbg: { vt: number; by: string };
}

interface Fan {
  p: Person;
  group: number;
}

type State = 'idle' | 'intro' | 'countdown' | 'racing' | 'finished' | 'replay' | 'results';

/** A moment worth replaying: when (race clock), the stretch to show, how good, the caption, whom to watch. */
interface Moment {
  kind: 'air' | 'ram' | 'crash' | 'pass' | 'finish' | 'start';
  t: number;
  t0: number;
  t1: number;
  score: number;
  label: string;
  /** Index in the racers of the one to watch. */
  focus: number;
  at: THREE.Vector3;
  dx?: number;
  dz?: number;
  k?: number;
  colours?: string[];
}

export class Race {
  route: RaceRoute;
  private host: RaceHost;
  private course: RaceCourse | null = null;
  private crash: CrashFx;
  private racers: Racer[] = [];
  private byCollider = new Map<number, Racer>();
  state: State = 'idle';
  /** Game seconds in the current state, and the race clock (from the green light). */
  private t = 0;
  clock = 0;
  /** Slow motion for the jump close-ups and big crashes (main.ts scales game time by it). */
  timeScale = 1;
  /** Tests and demos: the player's buggy drives itself like a rival. */
  autopilot = false;
  /** This race so far: crashes (spin-outs), buggies put back on the line, buggy-to-buggy rams, close-ups, horns. */
  readonly stats = { crashes: 0, resets: 0, knocks: 0, rams: 0, jumpCams: 0, horns: 0, cheers: 0, moments: 0, replays: 0 };
  private slowTo = 1;
  private crashSlow = 0;
  private resolve: ((r: RaceResult) => void) | null = null;
  /** The results card offers "Race again" (this race's option), and whether the player took it. */
  private againOffered = false;
  private againChosen = false;
  private hud: RaceHud;
  private moved: { p: Person; route: Person['route'] }[] = [];
  /** People's collision posts that stood on the course, switched off for the race. */
  private posts: RAPIER.Collider[] = [];
  /** Spectators along the course (for this race only), and when each group last heard the player go by (lap). */
  private fans: Fan[] = [];
  private groupAt: THREE.Vector3[] = [];
  private groupLap: number[] = [];
  private camPos = new THREE.Vector3();
  private recoverHold = 0;
  private wrongT = 0;
  private lightsShown = -1;
  private placeShown = 0;
  private lapShown = 1;
  private night = false;
  private time = 0;
  private v1 = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private v3 = new THREE.Vector3();
  /** The start line (the finish too) and the way the race goes there. */
  private start0 = new THREE.Vector3();
  private startHeading = 0;
  /** The registration desk by the start line (stays up between races). */
  readonly desk: RaceDesk;
  private greetT = 0;
  /** The recording for the replay: sample times and, per sample, each buggy's position, rotation, steer and speed. */
  private recT: Float32Array | null = null;
  private rec: Float32Array | null = null;
  private recN = 0;
  private moments: Moment[] = [];
  private lastPass = -9;
  private lapStart = 0;
  private lapTimes: number[] = [];
  /** The first lap's line, every 5 m, for the minimap. */
  private miniRoute: [number, number][] = [];

  constructor(host: RaceHost) {
    this.host = host;
    this.route = new RaceRoute(host.ground, LAPS);
    const p = this.route.point(this.route.startS, 0, new THREE.Vector3());
    this.start0.set(p.x, host.ground.heightAt(p.x, p.z), p.z);
    this.startHeading = this.route.heading(this.route.startS);
    this.hud = new RaceHud(host.hud);
    this.crash = new CrashFx(host.ground);
    this.desk = new RaceDesk(host.scene, host.ground, host.physics, this.route);
    const end = Math.min(this.route.n, this.route.startS + Math.round(this.route.lapLength) + 2);
    for (let i = 0; i < end; i += 5) this.miniRoute.push([this.route.x[i], this.route.z[i]]);
  }

  get active(): boolean {
    return this.state !== 'idle';
  }

  /** The player's buggy while a race is on. */
  get playerKart(): GoKart | null {
    return this.me?.kart ?? null;
  }

  private get me(): Racer | undefined {
    return this.racers.find((r) => r.player);
  }

  /** Close enough to the registration desk (on foot; `r` further in Kalki) to sign up for a race. */
  nearDesk(p: THREE.Vector3, r = 2.4): boolean {
    const g = this.desk.at;
    return !this.active && Math.hypot(p.x - g.x, p.z - g.z) < r && Math.abs(p.y - g.y) < 2.5;
  }

  /**
   * Between races (per frame): the marshal at the desk, who calls out to the player coming up to it now and then.
   */
  idle(dt: number, camera: THREE.Vector3, player: THREE.Vector3): void {
    this.desk.update(dt, camera, player);
    this.greetT = Math.max(0, this.greetT - dt);
    const m = this.desk.marshal;
    if (!this.active && m && this.greetT <= 0 && m.pos.distanceTo(player) < 7) {
      this.greetT = 25;
      this.host.fx.bark(m.head.clone().setY(m.head.y + 0.35), GREET[Math.floor(Math.random() * GREET.length)]);
    }
  }

  /** The replay of the race's best moments is playing (main.ts hides the dashboard). */
  get replaying(): boolean {
    return this.state === 'replay';
  }

  /** For the minimap while racing: the course and where everyone is. */
  miniMap(): { route: [number, number][]; racers: { x: number; z: number; colour: string; me: boolean }[] } | null {
    if (!this.active || this.state === 'replay') return null;
    return { route: this.miniRoute, racers: this.racers.map((r) => ({ x: r.kart.position.x, z: r.kart.position.z, colour: r.colour, me: r.player })) };
  }

  /** The field, for the sign-up card: each rival's name, colour and number. */
  field(rivals: Rival[] = CLUB_RIVALS): { name: string; colour: string; number: number }[] {
    return rivals.slice(0, GRID.length - 1).map((r) => ({ name: r.name, colour: r.body, number: r.number }));
  }

  /** For tests: each racer's name, distance along the line, lap, speed, place in the order, and the player's air time. */
  snapshot(): { state: State; clock: number; racers: { name: string; s: number; lap: number; kmh: number; finished: number | null; player: boolean; spin: boolean; air: number; d: number; boost: number; lat: number; vt: number; by: string; rev: boolean; upset: number }[] } {
    return {
      state: this.state, clock: this.clock,
      racers: this.standings().map((r) => ({
        name: r.name, s: Math.round(r.s), lap: r.lap, kmh: Math.round(r.kart.speedKmh), finished: r.finished, player: r.player, spin: r.kart.spinT > 0, air: r.kart.airT,
        d: Math.round(r.d * 10) / 10, boost: Math.round(r.kart.boost * 100) / 100, lat: Math.round(r.lat * 10) / 10, vt: Math.round(r.dbg.vt * 3.6), by: r.dbg.by, rev: r.reverseT > 0, upset: Math.round(r.kart.upsetT * 10) / 10,
      })),
    };
  }

  /** Is (x, z) on the race line, or within `margin` metres of its edge? (A full scan of the first lap: not per frame.) */
  nearLine(x: number, z: number, margin = 2): boolean {
    const r = this.route;
    const end = Math.min(r.n, r.startS + Math.round(r.lapLength) + 4);
    for (let i = 0; i < end; i += 2) {
      const lim = r.half[i] + margin;
      if ((r.x[i] - x) ** 2 + (r.z[i] - z) ** 2 < lim * lim) return true;
    }
    return false;
  }

  /** The start line (the finish too). */
  get startAt(): THREE.Vector3 {
    return this.start0;
  }

  /** Where to sign up for a race (the registration desk): for the map, the compass and the story's marker. */
  get deskAt(): THREE.Vector3 {
    return this.desk.at;
  }

  /** The course as put up for this race (tests). */
  get courseNow(): RaceCourse | null {
    return this.course;
  }

  // ---------------------------------------------------------------- start and end

  /** Builds the course and the grid, seats the player and plays the intro. Resolves when the results close. */
  async start(o: RaceOptions): Promise<RaceResult> {
    if (this.active) throw new Error('a race is already running');
    const h = this.host;
    const rivals = (o.rivals ?? CLUB_RIVALS).slice(0, GRID.length - 1);
    await Promise.all([...rivals.map((r) => r.outfit), ...FANS].map((f) => (f.model ? loadCharacterModel(f.model) : Promise.resolve(true))));
    this.course = new RaceCourse(h.scene, h.ground, h.physics, this.route, LAPS);
    h.scene.add(this.crash.group);
    const route = this.route;
    const order: (Rival | null)[] = [];
    let ri = 0;
    for (let i = 0; i < GRID.length; i += 1) order.push(i === PLAYER_SLOT ? null : rivals[ri++] ?? null);
    this.racers = [];
    this.night = !!o.night;
    this.againOffered = !!o.again;
    this.againChosen = false;
    order.forEach((rv, i) => {
      if (i !== PLAYER_SLOT && !rv) return;
      const g = GRID[i];
      const s = route.startS + g.s;
      const p = route.point(s, g.lat, this.v1);
      const heading = route.heading(s);
      const livery: Livery = rv
        ? { name: rv.name, body: rv.body, trim: rv.trim, colour: rv.body, number: rv.number, outfit: rv.outfit }
        : { name: o.playerName, body: o.player.body, trim: o.player.trim, colour: o.player.colour, number: o.player.number, outfit: null };
      const kart = new GoKart(h.scene, h.physics, h.ground as unknown as TerrainData, livery, o.upgrades, p.x, p.z, heading);
      kart.place(p.x, p.z, heading, surfaceY(h.ground, h.physics, p.x, p.z));
      kart.held = true;
      kart.lights(this.night);
      const racer: Racer = {
        name: livery.name, kart, player: !rv, colour: livery.colour, s, idx: route.index(s), lat: g.lat, d: 0, lap: 1, finished: null, parked: false,
        // Off the line each keeps to its own side of the road (the grid's) for a few seconds.
        skill: rv?.skill ?? 1, lane: g.lat - route.ideal[route.index(s)], laneTo: g.lat - route.ideal[route.index(s)], laneT: 3 + Math.random() * 2,
        stuckT: 0, stuckN: 0, reverseT: 0, offT: 0, progS: s, progT: 0, lastSteer: 0, blockedT: 0, honkT: 0, look: new THREE.Vector3(),
        dbg: { vt: 0, by: '' },
      };
      kart.vehicle.recover = () => this.reset(racer);
      kart.onCrash = (k) => this.crashed(racer, k);
      kart.onLand = (air) => this.landed(racer, air);
      if (!rv) kart.onTurbo = (lvl) => {
        h.fx.sound('boost', kart.position);
        h.ui.trick('MINI-TURBO', ['', 'blue', 'orange', 'purple'][lvl]);
      };
      for (const c of kart.vehicle.phys.colliders) this.byCollider.set(c.handle, racer);
      this.racers.push(racer);
    });
    // The player into their buggy.
    const me = this.me!;
    me.kart.vehicle.enter(h.player);
    me.kart.vehicle.phys.engineOn = true;
    this.clearTheWay();
    this.clearPosts();
    this.seatFans();
    // The recording for the replay, and its moments (the start, should nothing better happen).
    this.recT = new Float32Array(REC_MAX);
    this.rec = new Float32Array(REC_MAX * this.racers.length * REC_F);
    this.recN = 0;
    this.moments = [{ kind: 'start', t: 0.6, t0: 0, t1: 2.2, score: 1, label: 'LIGHTS OUT', focus: this.racers.indexOf(me), at: this.start0.clone() }];
    this.lastPass = -9;
    this.lapStart = 0;
    this.lapTimes = [];
    this.replayState.clips = [];
    this.course.resetCones();
    this.course.setLights(0);
    this.clock = 0;
    Object.assign(this.stats, { crashes: 0, resets: 0, knocks: 0, rams: 0, jumpCams: 0, horns: 0, cheers: 0, moments: 0, replays: 0 });
    this.timeScale = this.slowTo = 1;
    this.crashSlow = 0;
    this.jump.on = false;
    this.jump.k = 0;
    this.jump.cool = 0;
    this.jump.humpCool = 0;
    this.lightsShown = -1;
    this.knockAt.clear();
    this.placeShown = 0;
    this.lapShown = 1;
    this.wrongT = 0;
    this.enter('intro');
    this.hud.show(true);
    h.ui.banner('WRC GO-KART GRAND PRIX', `${LAPS} laps of the campus · main road, WRC Ground, ring road · Shift boost · Space + turn drift`);
    h.fx.sound('crowd', this.start0);
    return new Promise((res) => (this.resolve = res));
  }

  /** Gives up the race (pause menu). */
  quit(): void {
    if (!this.active) return;
    this.end(true);
  }

  private enter(s: State): void {
    this.state = s;
    this.t = 0;
  }

  /** Standing people on the line step off it, and walkers whose path crosses it wait at the side until the race is over. */
  private clearTheWay(): void {
    const route = this.route;
    const end = Math.min(route.n, route.startS + Math.round(route.lapLength) + 4);
    this.moved = [];
    for (const p of this.host.people()) {
      if (p.down || p.busy) continue;
      // Nearest point of the line, the long way (once per race).
      let best = Infinity;
      let bi = 0;
      for (let i = 0; i < end; i += 3) {
        const d = (route.x[i] - p.pos.x) ** 2 + (route.z[i] - p.pos.z) ** 2;
        if (d < best) {
          best = d;
          bi = i;
        }
      }
      const room = route.half[bi] + 2.5;
      if (Math.sqrt(best) > room + (p.route ? 8 : 0)) continue;
      const t = route.track(p.pos.x, p.pos.z, bi, 4, 4);
      const side = t.lat >= 0 ? 1 : -1;
      const at = route.point(t.s, side * (route.half[bi] + 3.2), this.v1);
      this.moved.push({ p, route: p.route });
      // Facing the line, to watch.
      const look = route.point(t.s, 0, this.v2);
      p.place(at.x, at.z, Math.atan2(look.x - at.x, look.z - at.z));
    }
  }

  /**
   * Story characters carry an invisible post (a static cylinder) where they stand; one moved off the line
   * (clearTheWay) leaves it behind. Any post on the course is switched off until the race ends.
   */
  private clearPosts(): void {
    const h = this.host;
    const route = this.route;
    const w = h.physics.world;
    const post = groups(GROUP.STATIC, 0xffff & ~PROBE);
    const seen = new Set<number>();
    const end = Math.min(route.n, route.startS + Math.round(route.lapLength) + 4);
    for (let i = 0; i < end; i += 2) {
      const half = route.half[i] + 1;
      const shape = new h.physics.R.Cuboid(half, 1, 1.2);
      const hd = Math.atan2(route.tx[i], route.tz[i]);
      const y = h.ground.heightAt(route.x[i], route.z[i]) + 1;
      w.intersectionsWithShape({ x: route.x[i], y, z: route.z[i] }, { x: 0, y: Math.sin(hd / 2), z: 0, w: Math.cos(hd / 2) }, shape, (c) => {
        if (c.collisionGroups() === post && !seen.has(c.handle) && c.isEnabled()) {
          seen.add(c.handle);
          this.posts.push(c);
        }
        return true;
      }, undefined, groups(GROUP.VEHICLE, GROUP.STATIC));
    }
    // Switched off after the queries: changing a collider inside a query's callback is refused by Rapier
    // ("recursive use of an object"), and the error is swallowed, so the post silently stayed.
    for (const c of this.posts) c.setEnabled(false);
  }

  /**
   * The crowd: groups along the course (CROWDS), on the Parapet stands above the kicker, and either side of the
   * road past the start line, each facing the course. Spots with anything solid in them (a tree, a post) or on
   * another part of the course are skipped.
   */
  private seatFans(): void {
    const h = this.host;
    const route = this.route;
    const surf = walkSurface(h.ground, h.physics);
    const R = h.physics.R;
    const probe = new R.Cylinder(0.8, 0.3);
    const free = (x: number, z: number) => {
      let hit = false;
      h.physics.world.intersectionsWithShape({ x, y: surf.heightAt(x, z) + 1.1, z }, { x: 0, y: 0, z: 0, w: 1 }, probe, () => {
        hit = true;
        return false;
      }, undefined, groups(GROUP.PLAYER, GROUP.STATIC));
      return !hit;
    };
    let k = 0;
    const add = (x: number, z: number, lx: number, lz: number, group: number, women: boolean) => {
      // Not on the course anywhere (nearer than 4.5 m to its middle: the ground's half-width and a step).
      if (!free(x, z) || route.clearance(x, z, -1000, 0) < 4.5) return;
      const outfit = women ? FANS[WOMEN[k % WOMEN.length]] : FANS[k % FANS.length];
      k += 1;
      const p = new Person(h.scene, outfit, surf, h.physics, x, z, Math.atan2(lx - x, lz - z));
      this.fans.push({ p, group });
    };
    this.groupAt = [];
    const v = this.v1;
    const look = this.v2;
    // Either side of the road just past the start line.
    for (const side of [1, -1]) {
      const g = this.groupAt.length;
      this.groupAt.push(route.point(route.startS + 8, side * 4, new THREE.Vector3()));
      for (let i = 0; i < 3; i += 1) {
        const s = route.startS + 4 + i * 3.2;
        const i0 = route.index(s);
        route.point(s, side * (route.half[i0] + 3 + (i % 2) * 0.8), v);
        route.point(s - 4, 0, look);
        add(v.x, v.z, look.x, look.z, g, false);
      }
    }
    // Along the course.
    for (const c of CROWDS) {
      const g = this.groupAt.length;
      const s0 = route.nearestTo(c.near, 0, route.startS + Math.round(route.lapLength));
      this.groupAt.push(route.point(s0, c.side * 3, new THREE.Vector3()));
      for (let i = 0; i < c.n; i += 1) {
        const s = s0 + (c.n > 1 ? (i / (c.n - 1) - 0.5) * c.len : 0);
        const i0 = route.index(s);
        route.point(s, c.side * (route.half[i0] + c.off + (i % 2) * 0.9 + Math.random() * 0.4), v);
        route.point(s - 5, 0, look);
        add(v.x, v.z, look.x, look.z, g, !!c.women);
      }
    }
    // On the stands above the kicker, looking down at it.
    {
      const g = this.groupAt.length;
      const kick = route.lips.find((l) => l.ramp.name === 'kicker');
      const [cx, cz] = uv(38, -40);
      this.groupAt.push(new THREE.Vector3(cx, h.ground.heightAt(cx, cz), cz));
      for (const [u, vv] of STANDS) {
        const [x, z] = uv(u + (Math.random() - 0.5) * 1.2, vv);
        const [kx, kz] = uv(u, -26);
        const lk = kick ? route.point(kick.s, 0, look) : look.set(kx, 0, kz);
        add(x, z, lk.x, lk.z, g, false);
      }
    }
    this.groupLap = this.groupAt.map(() => 0);
  }

  private end(quit: boolean): void {
    const h = this.host;
    const me = this.me;
    const result = { ...this.result(quit), again: !quit && this.againChosen };
    // Out of the buggy beside it (or, with no room there, beside the start line).
    if (me) {
      const ph = me.kart.vehicle.phys;
      ph.input = { throttle: 0, steer: 0, handbrake: true };
      if (!me.kart.vehicle.exit(h.player)) {
        me.kart.vehicle.occupied = false;
        h.player.setActive(true);
        const p = this.route.point(this.route.startS + 6, -(this.route.half[this.route.index(this.route.startS + 6)] + 2.2), this.v1);
        const lk = this.route.point(this.route.startS + 6, 0, this.v2);
        h.player.teleport(p.x, h.ground.heightAt(p.x, p.z) + 0.05, p.z, Math.atan2(-(lk.x - p.x), -(lk.z - p.z)));
      }
    }
    for (const r of this.racers) r.kart.dispose();
    this.racers = [];
    this.byCollider.clear();
    this.course?.dispose();
    this.course = null;
    this.crash.group.removeFromParent();
    for (const m of this.moved) m.p.route = m.route;
    this.moved = [];
    for (const f of this.fans) f.p.rig.root.removeFromParent();
    this.fans = [];
    for (const c of this.posts) if (this.host.physics.world.getCollider(c.handle)) c.setEnabled(true);
    this.posts = [];
    this.hud.show(false);
    this.hud.replay(null);
    this.timeScale = this.slowTo = 1;
    this.recT = null;
    this.rec = null;
    this.state = 'idle';
    const res = this.resolve;
    this.resolve = null;
    res?.(result);
  }

  private result(quit: boolean): RaceResult {
    const board = this.standings().map((r) => ({
      name: r.name, colour: r.colour, player: r.player,
      // Not over the line yet: what its pace says.
      time: r.finished ?? this.clock + Math.max(0, this.route.finishS - r.s) / Math.max(6, Math.abs(r.kart.speed) || 10),
    }));
    board.sort((a, b) => a.time - b.time);
    const place = board.findIndex((b) => b.player) + 1;
    const k = this.me?.kart;
    const kart = k ? { x: k.position.x, z: k.position.z, heading: k.heading } : { x: this.start0.x, z: this.start0.z, heading: this.startHeading };
    return { quit, place: quit ? board.length : place, time: this.me?.finished ?? this.clock, board, kart, laps: this.lapTimes.slice(), again: false };
  }

  /** Finished first (by time), then by distance along the line. */
  private standings(): Racer[] {
    return [...this.racers].sort((a, b) => {
      if (a.finished !== null || b.finished !== null) return (a.finished ?? Infinity) - (b.finished ?? Infinity);
      return b.s - a.s;
    });
  }

  // ---------------------------------------------------------------- per step and per frame

  /** The player's controls (per frame while playing). */
  handleInput(input: Input, dt: number): void {
    const me = this.me;
    if (!me) return;
    if (this.state === 'intro' && (input.pressed('interact') || input.pressed('jump'))) {
      this.enter('countdown');
      return;
    }
    if (this.state === 'replay' && (input.pressed('interact') || input.pressed('jump'))) {
      this.skipReplay();
      return;
    }
    if ((this.state === 'countdown' || this.state === 'racing') && !this.autopilot) {
      me.kart.handleInput(input);
      if (input.pressed('KeyH')) {
        this.host.fx.sound('horn', me.kart.position);
        this.stats.horns += 1;
      }
      // Hold R to be put back on the line.
      if (this.state === 'racing' && input.held('recover')) {
        this.recoverHold += dt;
        if (this.recoverHold > 0.8) {
          this.recoverHold = 0;
          this.reset(me);
        }
      } else this.recoverHold = 0;
    }
  }

  fixedUpdate(dt: number): void {
    for (const r of this.racers) r.kart.fixedUpdate(dt);
  }

  postPhysics(): void {
    for (const r of this.racers) r.kart.postPhysics();
  }

  /** When each pair of buggies (or a buggy and the scenery) last knocked (race clock), so rubbing is one knock, not one a step. */
  private knockAt = new Map<string, number>();

  /**
   * A contact force event between two colliders. Two buggies: a scrape throws sparks; a ram shoves the one hit
   * away (a hard one pops it up and rolls it), spins it out, throws bits of both, and the rammer twitches.
   * A buggy and the scenery: a thump (the spin-out comes from the speed it lost: raceKart.ts).
   */
  contact(h1: number, h2: number, force: number): boolean {
    const a = this.byCollider.get(h1);
    const b = this.byCollider.get(h2);
    if (!a && !b) return false;
    const key = a && b ? (a.name < b.name ? a.name + b.name : b.name + a.name) : (a ?? b)!.name;
    const last = this.knockAt.get(key) ?? -9;
    if (this.clock - last < 0.4 && this.state === 'racing') return true;
    this.knockAt.set(key, this.clock);
    const at = (a ?? b)!.kart.position;
    const fx = this.host.fx;
    if (a && b) {
      this.stats.knocks += 1;
      // The one moving into the other is the rammer; the one hit takes the blow, pushed away from the rammer.
      // How hard: how fast they were closing on each other going into it (their velocities before the steps of
      // this frame and the last: after the hit they have bounced), from a nudge (3 m/s) to a full T-bone (10 m/s).
      let dx = b.kart.position.x - a.kart.position.x;
      let dz = b.kart.position.z - a.kart.position.z;
      const l = Math.hypot(dx, dz) || 1;
      dx /= l;
      dz /= l;
      // The rammer is the one driving harder into the other (each one's own speed toward the other): the closing
      // speed alone can't say (a T-boned buggy and the one into its side close on each other alike).
      let closing = 0;
      let aRams = true;
      for (let j = 0; j < a.kart.velHist.length; j += 1) {
        const va = a.kart.velHist[j];
        const vb = b.kart.velHist[j];
        const ta = va.x * dx + va.z * dz;
        const tb = -(vb.x * dx + vb.z * dz);
        if (ta + tb > closing) {
          closing = ta + tb;
          aRams = ta >= tb;
        }
      }
      const hit = aRams ? b : a;
      const rammer = hit === a ? b : a;
      if (hit === a) {
        dx = -dx;
        dz = -dz;
      }
      const k = THREE.MathUtils.clamp((closing - RAM_FROM) / (RAM_FULL - RAM_FROM), 0, 1) * (force > SCRAPE ? 1 : 0.4);
      this.v1.copy(a.kart.position).add(b.kart.position).multiplyScalar(0.5);
      this.v1.y += 0.45;
      if (k <= 0.05) {
        // A scrape: sparks where they touch.
        this.sparkle(this.v1, 6);
        return true;
      }
      this.stats.rams += 1;
      // Worth a replay: any ram the player is in, and a big one between rivals.
      if ((hit.player || rammer.player) && k > 0.3) {
        this.moment({
          kind: 'ram', t: this.clock, t0: this.clock - 1.2, t1: this.clock + 1.3, score: 6 + k * 10, focus: this.racers.indexOf(hit),
          label: `${hit.player ? (k > 0.75 ? 'T-BONED' : 'RAMMED') : k > 0.75 ? 'TAKEDOWN' : 'SLAM'} · ${hit.player ? rammer.name : hit.name}`,
          at: this.v1.clone(), dx, dz, k, colours: [hit.colour, rammer.colour],
        });
      } else if (k > 0.6) {
        this.moment({ kind: 'ram', t: this.clock, t0: this.clock - 1.2, t1: this.clock + 1.3, score: 3 + k * 5, focus: this.racers.indexOf(hit), label: `${rammer.name} INTO ${hit.name}`, at: this.v1.clone(), dx, dz, k, colours: [hit.colour, rammer.colour] });
      }
      const landed = hit.kart.hit(k * 1.15, dx, dz);
      if (k > 0.55) rammer.kart.crash(k * 0.45);
      this.sparkle(this.v1, 10 + Math.round(k * 22));
      this.crash.debris(this.v1, dx, dz, k, [new THREE.Color(hit.colour), new THREE.Color(rammer.colour)]);
      fx.impact(Math.min(1, 0.35 + k), this.v1);
      if (k > 0.3) fx.sound('crash', this.v1, 0.5 + k * 0.6);
      // The one hit has something to say about it.
      if (landed && !hit.player && k > 0.25 && Math.random() < 0.7) fx.bark(hit.kart.position.clone().setY(hit.kart.position.y + 1.6), RAMMED[Math.floor(Math.random() * RAMMED.length)]);
      // The player in a big one: a moment of slow motion, the screen knocked about.
      if ((hit.player || rammer.player) && k > 0.45 && this.state === 'racing' && !this.jump.on) {
        this.crashSlow = CRASH_SLOW_T;
        this.slowTo = CRASH_SLOW;
        const me = this.me!;
        me.kart.vehicle.shake = Math.max(me.kart.vehicle.shake, 0.6 + k * 0.4);
        this.host.ui.hit();
        this.host.ui.trick(hit.player ? (k > 0.75 ? 'T-BONED!' : 'RAMMED!') : k > 0.75 ? 'TAKEDOWN!' : 'SLAM!');
      }
    } else {
      const k = Math.min(1, force / 30000);
      if (k > 0.2) fx.impact(Math.min(1, k), at);
    }
    return true;
  }

  /** Per frame (game time `dt`, real time `rdt`): progress, the rivals, laps and places, people, the HUD. */
  update(dt: number, rdt: number, alpha: number, playing: boolean): void {
    if (!this.active) return;
    // A big crash's slow motion runs out in real time.
    if (this.crashSlow > 0) {
      this.crashSlow -= rdt;
      if (this.crashSlow <= 0 && !this.jump.on) this.slowTo = this.state === 'finished' ? 0.55 : 1;
    }
    this.timeScale = THREE.MathUtils.damp(this.timeScale, this.slowTo, this.slowTo < this.timeScale ? 14 : 5, rdt);
    this.time += dt;
    if (playing) {
      this.t += dt;
      // The clock runs from the green light; the rivals still racing after the player finishes keep it going.
      if (this.state === 'racing' || this.state === 'finished' || this.state === 'replay') this.clock += dt;
      this.stateUpdate(dt);
      for (const r of this.racers) {
        this.progress(r, dt);
        if (!r.player || this.autopilot || this.state === 'finished' || this.state === 'replay' || this.state === 'results') this.drive(r, dt);
      }
      if (this.state === 'racing') this.playerChecks(dt);
      this.people();
      this.effects(dt);
      this.crowd(dt);
      this.course?.update(this.camPos);
    }
    this.crash.update(this.state === 'replay' ? rdt : dt);
    // The replay poses every buggy from the recording.
    if (this.state === 'replay') {
      if (playing) this.replayUpdate(rdt);
      return;
    }
    // Visuals: buggies (rivals far from the camera without their small parts and shadows), and where each driver
    // looks (ahead along the line).
    for (const r of this.racers) {
      if (!r.player) {
        this.route.point(r.s + 12, r.lat * 0.5, r.look).setY(r.kart.position.y + 0.9);
        r.kart.lod(r.kart.position.distanceToSquared(this.camPos) > KART_NEAR * KART_NEAR);
      }
      r.kart.update(dt, alpha, r.player ? null : r.look, this.time);
    }
    if (playing && (this.state === 'racing' || this.state === 'finished')) this.record();
    this.updateHud();
  }

  // ---------------------------------------------------------------- the replay

  /** A sample of every buggy as drawn, twenty times a second of race clock. */
  private record(): void {
    const rec = this.rec;
    const recT = this.recT;
    if (!rec || !recT || this.recN >= REC_MAX) return;
    if (this.recN > 0 && this.clock < recT[this.recN - 1] + 1 / REC_HZ) return;
    recT[this.recN] = this.clock;
    const base = this.recN * this.racers.length * REC_F;
    this.racers.forEach((r, i) => {
      const o = base + i * REC_F;
      const p = r.kart.position;
      const q = r.kart.vehicle.renderQuat;
      rec[o] = p.x;
      rec[o + 1] = p.y;
      rec[o + 2] = p.z;
      rec[o + 3] = q.x;
      rec[o + 4] = q.y;
      rec[o + 5] = q.z;
      rec[o + 6] = q.w;
      rec[o + 7] = r.kart.vehicle.phys.steerAngle;
      rec[o + 8] = r.kart.speed;
    });
    this.recN += 1;
  }

  private sp = new THREE.Vector3();
  private sq = new THREE.Quaternion();
  private sq2 = new THREE.Quaternion();

  /** Buggy `i` at race time `t` from the recording (into sp, sq); returns its steer and speed then. */
  private sample(i: number, t: number): { steer: number; speed: number } {
    const recT = this.recT!;
    const rec = this.rec!;
    const n = this.recN;
    let lo = 0;
    let hi = n - 1;
    if (t <= recT[0]) hi = 0;
    else if (t >= recT[n - 1]) lo = n - 1;
    else {
      while (hi - lo > 1) {
        const mid = (lo + hi) >> 1;
        if (recT[mid] <= t) lo = mid;
        else hi = mid;
      }
    }
    const f = hi > lo ? THREE.MathUtils.clamp((t - recT[lo]) / Math.max(1e-4, recT[hi] - recT[lo]), 0, 1) : 0;
    const a = (lo * this.racers.length + i) * REC_F;
    const b = (Math.max(lo, hi) * this.racers.length + i) * REC_F;
    this.sp.set(rec[a] + (rec[b] - rec[a]) * f, rec[a + 1] + (rec[b + 1] - rec[a + 1]) * f, rec[a + 2] + (rec[b + 2] - rec[a + 2]) * f);
    this.sq.set(rec[a + 3], rec[a + 4], rec[a + 5], rec[a + 6]);
    this.sq2.set(rec[b + 3], rec[b + 4], rec[b + 5], rec[b + 6]);
    this.sq.slerp(this.sq2, f);
    return { steer: rec[a + 7] + (rec[b + 7] - rec[a + 7]) * f, speed: rec[a + 8] + (rec[b + 8] - rec[a + 8]) * f };
  }

  private replayState = { clips: [] as Moment[], i: 0, u: 0, fired: false, cam: new THREE.Vector3(), look: new THREE.Vector3(), fov: 40, track: false };

  /** A moment worth replaying (race clock `t`, the stretch around it), kept to pick the best at the end. */
  private moment(m: Moment): void {
    if (!this.rec || (this.state !== 'racing' && m.kind !== 'finish')) return;
    this.moments.push({ ...m, at: m.at.clone(), t0: Math.max(0, m.t0) });
    this.stats.moments += 1;
  }

  /** The best two moments (that don't overlap) and the finish, in race order; then they play. */
  private startReplay(): void {
    const fin = this.moments.find((m) => m.kind === 'finish');
    const pick: Moment[] = [];
    const overlap = (a: Moment, b: Moment) => a.t0 < b.t1 + 0.4 && b.t0 < a.t1 + 0.4;
    // The best, but two different kinds of moment when there are (the same jump twice is no highlight reel).
    const best = [...this.moments].filter((x) => x.kind !== 'finish').sort((a, b) => b.score - a.score);
    for (const pass of [0, 1]) {
      for (const m of best) {
        if (pick.length >= 2) break;
        if (pick.includes(m) || pick.some((p) => overlap(p, m)) || (fin && overlap(fin, m))) continue;
        if (pass === 0 && pick.some((p) => p.kind === m.kind)) continue;
        pick.push(m);
      }
    }
    pick.sort((a, b) => a.t - b.t);
    if (fin) pick.push(fin);
    if (!pick.length || this.recN < 2) {
      this.toResults();
      return;
    }
    const st = this.replayState;
    st.clips = pick;
    st.i = 0;
    this.slowTo = this.timeScale = 1;
    this.crashSlow = 0;
    this.jump.on = false;
    this.jump.k = 0;
    this.stats.replays += 1;
    this.enter('replay');
    this.startClip();
  }

  private toResults(): void {
    this.hud.replay(null);
    this.enter('results');
    this.slowTo = 1;
    void this.showResults();
  }

  /** Skips the rest of the replay (E or Space). */
  private skipReplay(): void {
    if (this.state === 'replay') this.toResults();
  }

  /** The camera for the clip coming up: where it stands (or that it rides along), and what it looks at first. */
  private startClip(): void {
    const st = this.replayState;
    const m = st.clips[st.i];
    st.u = 0;
    st.fired = false;
    st.track = false;
    this.hud.replay(m.label, st.i, st.clips.length);
    // The one to watch at the moment itself, and the way it was going.
    this.sample(m.focus, m.t);
    const p = this.sp.clone();
    this.sample(m.focus, m.t - 0.2);
    const dir = p.clone().sub(this.sp).setY(0);
    if (dir.lengthSq() < 1e-4) dir.set(Math.sin(this.startHeading), 0, Math.cos(this.startHeading));
    dir.normalize();
    const side = new THREE.Vector3(dir.z, 0, -dir.x);
    const ground = this.host.ground;
    const lift = (v: THREE.Vector3, up: number) => v.setY(Math.max(v.y, ground.heightAt(v.x, v.z) + up));
    const target = p.clone().setY(p.y + 0.5);
    const pickCam = (list: THREE.Vector3[]) => list.find((c) => this.seen(c, target)) ?? list[list.length - 1];
    // A second moment of the same kind gets the other camera.
    const again = st.clips.slice(0, st.i).some((c) => c.kind === m.kind);
    switch (m.kind) {
      case 'air': {
        if (again) {
          // From ahead of the landing, low, the buggy coming down at the camera.
          this.sample(m.focus, m.t1);
          const land = this.sp.clone();
          st.cam.copy(pickCam([0.8, -0.8].map((s) => lift(land.clone().addScaledVector(dir, 6).addScaledVector(side, s * 2).setY(land.y + 0.5), 0.6))));
          st.fov = 46;
          break;
        }
        // From the side at the top of the flight, a little behind it.
        this.sample(m.focus, (m.t0 + m.t) / 2 + 0.3);
        const top = this.sp.clone();
        st.cam.copy(pickCam([1, -1].map((s) => lift(top.clone().addScaledVector(side, s * 6.5).addScaledVector(dir, -1.5).setY(top.y + 0.6), 1.2))));
        st.fov = 34;
        break;
      }
      case 'ram':
      case 'crash':
        // Low, off to the side of where it happened, the whole thing in view.
        st.cam.copy(pickCam([1, -1].map((s) => lift(m.at.clone().addScaledVector(side, s * 7.5).addScaledVector(dir, -2.5).setY(m.at.y + 1.3), 1))));
        st.fov = 42;
        break;
      case 'finish': {
        // Down the road past the line, a little off its middle on the side away from the desk, looking back through
        // the gantry at the buggy coming over the line, zoomed in (beside the road a gantry post or the desk's drums
        // stood in the way).
        const route = this.route;
        const s0 = route.startS;
        const i0 = route.index(s0);
        const deskSide = (this.desk.at.x - route.x[i0]) * route.tz[i0] - (this.desk.at.z - route.z[i0]) * route.tx[i0] > 0 ? 1 : -1;
        const c = route.point(s0 + 15, -deskSide * 1.6, new THREE.Vector3());
        st.cam.copy(lift(c.setY(this.start0.y + 2.3), 2));
        st.fov = 30;
        break;
      }
      case 'start': {
        // From down the road, the grid coming at the camera.
        const g = this.start0;
        st.cam.set(g.x + Math.sin(this.startHeading) * 12, g.y + 3, g.z + Math.cos(this.startHeading) * 12);
        st.fov = 44;
        break;
      }
      default:
        // An overtake: riding along beside the player.
        st.track = true;
        st.fov = 48;
        break;
    }
    this.sample(m.focus, m.t0);
    st.look.copy(this.sp).setY(this.sp.y + 0.5);
  }

  /** Per frame of the replay: the clip's time, every buggy posed from the recording, the moment's effects. */
  private replayUpdate(rdt: number): void {
    const st = this.replayState;
    const m = st.clips[st.i];
    if (!m) {
      this.toResults();
      return;
    }
    st.u += rdt / CLIP_T;
    if (st.u >= 1) {
      st.i += 1;
      if (st.i >= st.clips.length) {
        this.toResults();
        return;
      }
      this.startClip();
      return;
    }
    const rate = (m.t1 - m.t0) / CLIP_T;
    const t = m.t0 + (m.t1 - m.t0) * st.u;
    this.racers.forEach((r, i) => {
      const k = r.kart;
      const { steer, speed } = this.sample(i, t);
      k.vehicle.position.copy(this.sp);
      k.vehicle.renderQuat.copy(this.sq);
      k.root.position.copy(this.sp);
      k.root.quaternion.copy(this.sq);
      k.root.visible = true;
      k.lod(false);
      k.parts.wheels.forEach((w, j) => {
        w.rotation.y = j < 2 ? steer : 0;
        w.children[0].rotation.x += (speed * rdt * rate) / k.spec.wheelRadius;
      });
      if (k.parts.steeringWheel) k.parts.steeringWheel.rotation.z = steer * 7;
      if (k.driver) {
        k.driver.rig.root.visible = true;
        k.driver.pose(rdt, k, null);
      }
    });
    // The moment's own effects as the replay passes it.
    if (!st.fired && t >= m.t) {
      st.fired = true;
      const fx = this.host.fx;
      if ((m.kind === 'ram' || m.kind === 'crash') && m.k !== undefined) {
        this.crash.debris(m.at, m.dx ?? 0, m.dz ?? 0, m.k, (m.colours ?? []).map((c) => new THREE.Color(c)));
        this.sparkle(m.at, 16);
        fx.sound(m.kind === 'ram' ? 'crash' : 'skid', m.at, 0.8);
      } else if (m.kind === 'finish') {
        fx.sound('airHorn');
      } else if (m.kind === 'air') {
        fx.sound('whoosh', m.at);
      }
    }
  }

  /** The replay's camera: where the clip put it (or riding along), turning to keep the one watched in view. */
  private replayCamera(camera: THREE.PerspectiveCamera, rdt: number): void {
    const st = this.replayState;
    const m = st.clips[st.i];
    if (!m) return;
    const k = this.racers[m.focus]?.kart;
    if (!k) return;
    const p = k.root.position;
    if (st.track) {
      const q = k.root.quaternion;
      const right = this.v2.set(-1, 0, 0).applyQuaternion(q).setY(0).normalize();
      const fwd = this.v3.set(0, 0, 1).applyQuaternion(q).setY(0).normalize();
      st.cam.copy(p).addScaledVector(right, 3.6).addScaledVector(fwd, -1.2);
      st.cam.y = Math.max(p.y + 1.25, this.host.ground.heightAt(st.cam.x, st.cam.z) + 0.8);
      st.look.copy(p).addScaledVector(fwd, 2.5).setY(p.y + 0.6);
    } else {
      this.v1.copy(p).setY(p.y + 0.5);
      st.look.lerp(this.v1, 1 - Math.exp(-10 * rdt));
    }
    camera.position.copy(st.cam);
    camera.lookAt(st.look);
    camera.fov = st.fov;
    camera.updateProjectionMatrix();
  }


  private stateUpdate(dt: number): void {
    void dt;
    const h = this.host;
    switch (this.state) {
      case 'intro':
        if (this.t >= INTRO) this.enter('countdown');
        break;
      case 'countdown': {
        // Three reds a step apart, then green.
        const stage = Math.min(4, Math.floor(this.t / LIGHT_STEP));
        if (stage !== this.lightsShown) {
          this.lightsShown = stage;
          this.course?.setLights(stage);
          if (stage >= 1 && stage <= 3) {
            h.fx.chime(stage - 1);
            this.hud.count(String(4 - stage));
          }
          if (stage === 4) {
            h.fx.chime(4);
            h.fx.sound('airHorn', this.start0, 0.8);
            this.hud.count('GO!', true);
            for (const r of this.racers) {
              r.kart.held = false;
              r.kart.graceT = START_GRACE;
            }
            this.enter('racing');
          }
        }
        break;
      }
      case 'racing':
        if (this.t > 1.2 && this.lightsShown === 4) {
          this.course?.setLights(0);
          this.lightsShown = 5;
        }
        break;
      case 'finished':
        if (this.t >= FINISH_HOLD) this.startReplay();
        break;
      default:
        break;
    }
  }

  /** Where a buggy is along the line, its lap, and crossing the finish. */
  private progress(r: Racer, dt: number): void {
    const p = r.kart.position;
    const t = this.route.track(p.x, p.z, r.idx);
    if (t.d < this.route.half[t.i] + 18) {
      r.s = t.s;
      r.idx = t.i;
      r.lat = t.lat;
    }
    r.d = t.d;
    r.offT = t.d > this.route.half[t.i] + OFF_DIST ? r.offT + dt : 0;
    // Headway: anything that leaves a buggy going nowhere (wedged, circling, nosing a wall) shows up here.
    if (r.s > r.progS + PROGRESS_M || this.state !== 'racing' || r.finished !== null) {
      r.progS = Math.max(r.progS, r.s);
      r.progT = 0;
    } else r.progT += dt;
    const lapS = this.route.lapS;
    let lap = 1;
    for (let i = 1; i < lapS.length; i += 1) if (r.s >= lapS[i]) lap = i + 1;
    if (lap > r.lap) {
      r.lap = lap;
      if (r.player) {
        this.lapTimes.push(this.clock - this.lapStart);
        this.lapStart = this.clock;
      }
      if (r.player && this.state === 'racing') {
        // A lap done: the air horn from the gantry, the crowd at the line, and the lap's time.
        this.host.fx.sound('airHorn');
        this.host.fx.sound('crowd', this.start0, 0.8);
        this.stats.horns += 1;
        this.host.ui.banner(lap === LAPS ? 'FINAL LAP' : `LAP ${lap} / ${LAPS}`, `${this.clock.toFixed(1)} s`);
      }
    }
    if (r.finished === null && r.s >= this.route.finishS && (this.state === 'racing' || this.state === 'finished' || this.state === 'results')) {
      r.finished = this.clock;
      // Over the line: out of the way of everyone still racing (no knocks), without blinking.
      r.kart.setGhost(1e6, false);
      if (r.player) this.playerFinished();
    }
  }

  private playerFinished(): void {
    const h = this.host;
    const place = this.standings().findIndex((r) => r.player) + 1;
    this.lapTimes.push(this.clock - this.lapStart);
    const me = this.me!;
    this.moment({ kind: 'finish', t: this.clock, t0: this.clock - 1.9, t1: this.clock + 0.6, score: 0, focus: this.racers.indexOf(me), label: place === 1 ? 'WINNER!' : `${ordinal(place)} PLACE`, at: me.kart.position });
    h.fx.sound('crowd', this.start0);
    h.fx.sound('airHorn');
    h.fx.sound(place === 1 ? 'badge' : 'objective');
    h.ui.banner(place === 1 ? 'YOU WIN!' : `${ordinal(place)} PLACE`, `${this.me!.finished!.toFixed(2)} s`);
    // Fireworks of sparks over the line.
    const g = this.start0;
    for (let i = 0; i < 4; i += 1) this.host.fx.burst(new THREE.Vector3(g.x + (Math.random() - 0.5) * 8, g.y + 5 + Math.random() * 2, g.z + (Math.random() - 0.5) * 8), new THREE.Color(['#ffd23f', '#38e1ff', '#ff4ad8', '#4fbf6a'][i]), 40, 7);
    this.enter('finished');
    this.slowTo = 0.55;
    this.jump.on = false;
  }

  /** The player's buggy: wrong way, upside down, stuck or lost. */
  private playerChecks(dt: number): void {
    const me = this.me!;
    const k = me.kart;
    const i = me.idx;
    const v = k.vehicle.phys.body.linvel();
    const along = v.x * this.route.tx[i] + v.z * this.route.tz[i];
    this.wrongT = along < -2 && !k.airborne ? this.wrongT + dt : Math.max(0, this.wrongT - dt * 2);
    me.stuckT = Math.abs(k.speed) < 0.6 && Math.abs(k.input.throttle) > 0.5 && !k.held ? me.stuckT + dt : 0;
    const lost = me.offT > OFF_TIME + 1.5 || k.upsetT > UPSET_RESET + 0.6 || me.progT > PROGRESS_PLAYER;
    if (lost) this.reset(me);
    this.hud.warn(this.wrongT > 1 ? 'WRONG WAY' : me.offT > 1.2 ? 'BACK TO THE TRACK' : k.upsetT > 0.5 || me.stuckT > 2.5 || me.progT > 4 ? 'HOLD R TO RESET' : '');
  }

  /** Back on the line a few metres behind where it was, upright, passing through other buggies for a moment. */
  private reset(r: Racer): void {
    const route = this.route;
    let s = Math.max(route.startS - 10, r.s - 3);
    // Not on a ramp or a hump: back before its run-up.
    for (const l of route.lips) if (s > l.s - 12 && s < l.s + 12) s = l.s - 12;
    // Beside any buggy already there.
    let lat = 0;
    for (const o of this.racers) {
      if (o !== r && Math.abs(o.s - s) < 5 && Math.abs(o.lat - lat) < 2) lat = o.lat > 0 ? o.lat - 2.2 : o.lat + 2.2;
    }
    lat = THREE.MathUtils.clamp(lat, -route.half[route.index(s)] + 1, route.half[route.index(s)] - 1);
    const p = route.point(s, lat, this.v1);
    const h = this.host;
    h.fx.burst(r.kart.position.clone().setY(r.kart.position.y + 0.4), new THREE.Color('#c9b89a'), 24, 3);
    r.kart.place(p.x, p.z, route.heading(s), surfaceY(h.ground, h.physics, p.x, p.z));
    r.kart.setGhost(2);
    r.kart.held = false;
    r.s = s;
    r.idx = route.index(s);
    r.lat = lat;
    r.offT = 0;
    r.progS = s;
    r.progT = 0;
    r.stuckT = 0;
    r.stuckN = 0;
    r.reverseT = 0;
    this.stats.resets += 1;
    if (r.player) h.fx.sound('whoosh');
  }

  private crashed(r: Racer, k: number): void {
    const h = this.host;
    this.stats.crashes += 1;
    if (r.player && k > 0.55) {
      const b = r.kart.backward(this.v2);
      this.moment({ kind: 'crash', t: this.clock, t0: this.clock - 1.3, t1: this.clock + 1.2, score: 3 + k * 5, focus: this.racers.indexOf(r), label: 'WIPEOUT', at: r.kart.position, dx: -b.x, dz: -b.z, k: k * 0.6, colours: [r.colour] });
    }
    const at = this.v3.copy(r.kart.position);
    at.y += 0.4;
    h.fx.impact(Math.min(1, 0.35 + k * 0.6), at);
    h.fx.sound('skid', at, 0.6 + k * 0.5);
    this.sparkle(at, 10 + Math.round(k * 20));
    if (r.player) {
      h.ui.trick(k > 0.6 ? 'BIG CRASH!' : 'SPIN-OUT!');
      h.ui.hit();
    }
  }

  private landed(r: Racer, air: number): void {
    const h = this.host;
    if (r.player && air > 0.4) this.moment({ kind: 'air', t: this.clock - air, t0: this.clock - air - 0.6, t1: this.clock + 0.6, score: 2 + air * 10, focus: this.racers.indexOf(r), label: `BIG AIR · ${air.toFixed(1)} s`, at: r.kart.position });
    const at = this.v3.copy(r.kart.position);
    h.fx.impact(Math.min(0.7, 0.15 + air * 0.4), at);
    const back = r.kart.backward(this.v2);
    for (const c of r.kart.rearContacts()) h.fx.dust(0.08, c, back, 8 + air * 10, 'mud');
    if (r.player && air > 0.55 && this.state === 'racing') h.ui.trick(`AIR ${air.toFixed(1)} s`);
  }

  private sparkle(at: THREE.Vector3, n: number): void {
    const c = new THREE.Color('#ffd27a');
    for (let i = 0; i < n; i += 1) {
      this.v2.set((Math.random() - 0.5) * 6, 1 + Math.random() * 3, (Math.random() - 0.5) * 6);
      this.host.fx.sparks(at, this.v2, c, 0.25 + Math.random() * 0.3);
    }
  }

  // ---------------------------------------------------------------- the rivals' driving

  /** Rivals far ahead of the player ease off; ones far behind push a little. */
  private catchUp(r: Racer): number {
    const me = this.me;
    if (!me || r.player || me.finished !== null) return 1;
    const gap = r.s - me.s;
    return gap > 60 ? 0.92 : gap > 30 ? 0.96 : gap < -60 ? 1.06 : gap < -30 ? 1.03 : 1;
  }

  private drive(r: Racer, dt: number): void {
    const k = r.kart;
    const route = this.route;
    if (this.state === 'intro' || this.state === 'countdown') {
      k.input = { throttle: 0, steer: 0, handbrake: true };
      k.boostHeld = false;
      return;
    }
    const sp = k.speed;
    const asp = Math.abs(sp);
    const cu = this.catchUp(r);
    k.pace = r.player ? 1 : r.skill * cu + 0.02;
    // Past the finish (the cool-down): ease to a stop.
    const done = r.finished !== null;
    let vt = route.vmax[route.index(r.s + 2 + asp * 0.35)] * (r.player ? 0.9 : r.skill * cu);
    const ideal = route.ideal[r.idx];
    const room = route.half[r.idx] - 1.1;
    // Lined up for a ramp or a hump (or the drop-in ramp): the middle of it, no lane of its own, single file.
    const locked = route.lock[route.index(r.s + 6)];
    const single = locked > 0.5 && route.half[r.idx] < 3.5;
    // Traffic: buggies alongside are kept a buggy's width away; one slower ahead in its lane pushes it to the
    // side with room, or makes it wait. Buggies that have finished are out of everyone's way (ghosts).
    let crowded = false;
    let blockedBy: Racer | null = null;
    for (const o of this.racers) {
      if (o === r || o.finished !== null) continue;
      const ds = o.s - r.s;
      const dl = o.lat - r.lat;
      if (Math.abs(ds) < 7 && Math.abs(dl) < 2.8) crowded = true;
      if (Math.abs(ds) < 3.2 && Math.abs(dl) < 2.1) {
        const away = dl > 0 ? -1 : 1;
        r.laneTo = THREE.MathUtils.clamp(o.lat + away * 2.2, -room, room) - ideal;
        continue;
      }
      if (ds <= 0 || ds > 15 || Math.abs(dl) > 2.1) continue;
      const left = o.lat + 2.3;
      const right = o.lat - 2.3;
      const roomL = room - left;
      const roomR = right + room;
      const canPass = (roomL > 0 || roomR > 0) && locked < 0.5;
      if (canPass && ds < 11) r.laneTo = (roomL >= roomR ? left : right) - ideal;
      // A gap that grows with speed (about half a second), and with how fast it is closing on the one ahead (what
      // it takes to brake down to its speed): a pack braking for a bend doesn't run into itself. More single file.
      const closing = Math.max(0, asp - Math.abs(o.kart.speed));
      const gap = (single ? 4.4 : 3.4) + asp * (single ? 0.55 : 0.38) + (closing * closing) / 8;
      if (ds < gap) {
        vt = Math.min(vt, Math.abs(o.kart.speed) + (canPass ? 0.5 : -(gap - ds) * 0.7));
        blockedBy = o;
      }
    }
    // Waiting behind another buggy is not being lost: no headway reset for it (put back a few metres, it would
    // only join the back of the same queue and wait again, reset after reset).
    if (blockedBy) r.progT = Math.min(r.progT, 1.5);
    // A lane of its own that wanders a little, but only in clear air.
    r.laneT -= dt;
    if (r.laneT <= 0) {
      if (!crowded) r.laneTo = (Math.random() - 0.5) * 1.4;
      r.laneT = 2 + Math.random() * 3;
    }
    if (done) {
      vt = Math.min(vt, Math.max(0, (route.n - 1 - r.s) * 0.25));
      // The end of its cool-down, out of the player's way: parked beside the road, in finishing order.
      const me = this.me;
      if (!r.player && !r.parked && route.n - 1 - r.s < 30 && (!me || me.kart.position.distanceTo(k.position) > 25)) {
        this.park(r);
        return;
      }
      if (r.parked) {
        k.input = { throttle: 0, steer: 0, handbrake: true };
        k.boostHeld = false;
        return;
      }
    }
    r.lane = THREE.MathUtils.damp(r.lane, r.laneTo * (1 - locked), 1.3, dt);
    // Pure pursuit: aim at a point ahead on its line, further ahead the faster it goes.
    const look = 4.2 + asp * 0.42;
    const ts = r.s + look;
    const ti = route.index(ts);
    const half = route.half[ti] - 1.05;
    const lat = THREE.MathUtils.clamp(route.ideal[ti] + r.lane * (1 - route.lock[ti]), -half, half);
    const tgt = route.point(ts, lat, this.v1);
    const ph = k.vehicle.phys;
    const b = ph.basis();
    const pos = ph.body.translation();
    const dx = tgt.x - pos.x;
    const dz = tgt.z - pos.z;
    const fwd = dx * b.fx + dz * b.fz;
    const leftOf = -(dx * b.rx + dz * b.rz);
    const alphaA = Math.atan2(leftOf, Math.max(0.5, fwd));
    const L = Math.max(2, Math.hypot(dx, dz));
    const wheelbase = k.spec.frontZ - k.spec.rearZ;
    const delta = Math.atan((2 * wheelbase * Math.sin(alphaA)) / L);
    const maxEff = k.spec.maxSteer / (1 + asp * 0.085);
    let steer = THREE.MathUtils.clamp(-delta / maxEff, -1, 1);
    // Behind it (spun round): turn hard toward the line.
    if (fwd < 0) steer = leftOf > 0 ? -1 : 1;
    // On the throttle up to the speed it wants; over it, off, then braking firmly (a buggy slow to brake is one
    // that runs into the back of the one ahead).
    vt = Math.max(0, vt);
    const dv = vt - sp;
    let throttle = dv > 1 ? 1 : dv > 0 ? 0.45 + dv * 0.55 : dv > -0.5 ? 0 : -Math.min(1, 0.25 - dv / 2);
    // Nearly stopped and wanting to stop: the handbrake, not the brake pedal (held at a standstill, that is reverse).
    let handbrake = false;
    if (sp < 1.2 && throttle < 0) {
      throttle = 0;
      handbrake = vt < 0.3;
    }
    // Boost down a long straight: the line fast for the next 35 m, nobody in the way, meter to spare.
    let straight = !done && !blockedBy && k.spinT <= 0 && asp > 9;
    if (straight) for (let j = 4; j <= 36 && straight; j += 4) straight = route.vmax[route.index(r.s + j)] > 15.5 && route.lock[route.index(r.s + j)] < 0.2;
    k.boostHeld = straight && (k.boostHeld ? k.boost > 0.08 : k.boost > 0.5 + (1 - r.skill) * 2);
    r.dbg.vt = vt;
    r.dbg.by = blockedBy?.name ?? '';
    // Stuck against something: back out, wheels the other way (not when it is waiting behind someone).
    if (!k.held && !done && k.spinT <= 0 && !k.airborne) {
      if (asp < 0.8 && r.reverseT <= 0 && vt > 2 && !blockedBy) r.stuckT += dt;
      else r.stuckT = Math.max(0, r.stuckT - dt);
      if (r.stuckT > 1.2) {
        r.stuckT = 0;
        r.stuckN += 1;
        r.reverseT = 1.1;
      }
    }
    if (r.reverseT > 0) {
      r.reverseT -= dt;
      throttle = -1;
      steer = -r.lastSteer || 1;
      handbrake = false;
      k.boostHeld = false;
    } else r.lastSteer = steer;
    if (asp > 4) r.stuckN = 0;
    k.input = { throttle, steer, handbrake };
    // Held up behind the player: a honk or two.
    r.honkT = Math.max(0, r.honkT - dt);
    r.blockedT = blockedBy?.player && !r.player && this.state === 'racing' ? r.blockedT + dt : 0;
    if (r.blockedT > 1.4 && r.honkT <= 0) {
      this.host.fx.sound('horn', k.position, 0.8);
      r.honkT = 5 + Math.random() * 3;
      r.blockedT = 0;
      this.stats.horns += 1;
    }
    // Lost: upside down, stuck again and again, far off the line, or going nowhere (sooner single file down the
    // bank, where one buggy stopped across it holds up everyone behind).
    if ((!r.player || this.autopilot) && !done && (k.upsetT > UPSET_RESET || r.stuckN >= 3 || r.offT > OFF_TIME || r.progT > (single ? PROGRESS_SINGLE : PROGRESS_RIVAL))) this.reset(r);
  }

  /** Off the road at the end of the cool-down, side by side (ghosts: nothing still racing can hit them). */
  private park(r: Racer): void {
    const route = this.route;
    const slot = this.racers.filter((o) => o.parked).length;
    const s = route.n - 34 + slot * 5.5;
    const i = route.index(s);
    const p = route.point(s, -(route.half[i] + 2.6), this.v1);
    r.kart.place(p.x, p.z, route.heading(s), this.host.ground.heightAt(p.x, p.z));
    r.kart.setGhost(1e6, false);
    r.kart.held = true;
    r.parked = true;
    r.kart.boostHeld = false;
  }

  // ---------------------------------------------------------------- people, the crowd and effects

  /** People in a buggy's way jump clear, or go over (as with Kalki). */
  private people(): void {
    const people = this.host.people();
    for (const r of this.racers) {
      const k = r.kart;
      const v = k.vehicle.phys.body.linvel();
      const sp = Math.hypot(v.x, v.z);
      if (sp < 1.5) continue;
      const kp = k.position;
      const b = k.vehicle.phys.basis();
      const vx = v.x / sp;
      const vz = v.z / sp;
      for (const p of people) {
        if (!p.rig.root.visible || p.down) continue;
        const at = p.drawnPos;
        const rx = at.x - kp.x;
        const rz = at.z - kp.z;
        if (rx * rx + rz * rz > 100 || Math.abs(at.y - kp.y) > 2.5) continue;
        const along = rx * b.fx + rz * b.fz;
        const across = rx * b.fz - rz * b.fx;
        if (Math.abs(along) < 1.6 && Math.abs(across) < 1.15) {
          if (sp < 3) {
            if (!p.busy) p.hit(kp.x, kp.z, 1);
            continue;
          }
          const side = Math.sign(rx * -vz + rz * vx) || 1;
          p.knockDown(vx + -vz * side * 0.45, vz + vx * side * 0.45, sp, 'vehicle', kp.x, kp.z);
          this.host.fx.sound('carBump', at, Math.min(1.2, 0.6 + sp * 0.05));
          this.host.fx.bark(p.drawnPos, OOF[Math.floor(Math.random() * OOF.length)]);
          k.vehicle.phys.body.setLinvel({ x: v.x * 0.8, y: v.y, z: v.z * 0.8 }, true);
          continue;
        }
        if (sp < 4 || p.busy) continue;
        const ahead = rx * vx + rz * vz;
        const lat = Math.abs(rx * vz - rz * vx);
        const eta = (ahead - 1) / sp;
        if (ahead > 0 && lat < 1.9 && eta > 0.2 && eta < 0.9) p.dodge(kp.x, kp.z, v.x, v.z);
      }
    }
  }

  /** The crowd: drawn near the camera, cheering as buggies go by, a roar as the player passes each group. */
  private crowd(dt: number): void {
    const focus = this.me?.kart.position ?? null;
    const racing = this.state === 'racing' || this.state === 'finished';
    for (const f of this.fans) {
      const p = f.p;
      const d2 = p.pos.distanceToSquared(this.camPos);
      if (d2 > FAN_THINK * FAN_THINK) {
        p.rig.root.visible = false;
        continue;
      }
      if (racing) {
        for (const r of this.racers) {
          const kp = r.kart.position;
          if ((kp.x - p.pos.x) ** 2 + (kp.z - p.pos.z) ** 2 < CHEER_DIST * CHEER_DIST && Math.abs(r.kart.speed) > 4) {
            p.cheer(1.6 + Math.random() * 0.8, kp);
            break;
          }
        }
      }
      p.update(dt, this.camPos, focus);
      // Drawn only near the camera (people's own limit is 75 m; a crowd that far off is a few pixels), and not
      // when the camera is in them (the chase camera swinging wide on a bend).
      if (p.rig.root.visible && (d2 > FAN_DRAW * FAN_DRAW || d2 < 1.8 * 1.8)) p.rig.root.visible = false;
    }
    // A roar from each group as the player goes by, once a lap.
    const me = this.me;
    if (!me || this.state !== 'racing') return;
    const mp = me.kart.position;
    this.groupAt.forEach((g, i) => {
      if (this.groupLap[i] >= me.lap) return;
      if ((mp.x - g.x) ** 2 + (mp.z - g.z) ** 2 < 14 * 14) {
        this.groupLap[i] = me.lap;
        this.host.fx.sound('crowd', g, 0.7);
        this.stats.cheers += 1;
      }
    });
  }

  /** Dust behind every buggy on loose ground, sparks from the player's drifts, smoke from a buggy after a hard crash. */
  private effects(dt: number): void {
    const fx = this.host.fx;
    for (const r of this.racers) {
      const k = r.kart;
      if (k.smokeT > 0 && Math.random() < dt * 14) {
        this.v3.copy(k.position);
        this.v3.y += 0.7;
        this.crash.smoke(this.v3, Math.min(1, k.smokeT / 3));
      }
      if (k.airborne) continue;
      const sp = Math.abs(k.speed);
      if (sp < 2) continue;
      const back = k.backward(this.v2);
      const surf = k.vehicle.phys.wheelSurface[2];
      const scale = k.spinT > 0 ? 2 : k.driftDir ? 1.6 : 1;
      for (const c of k.rearContacts()) fx.dust(dt, c, back, sp * scale, k.spinT > 0 || k.driftDir ? 'gravel' : surf);
      if (r.player && k.driftDir) {
        const lvl = k.driftLevel;
        const colour = new THREE.Color(lvl >= 3 ? '#ff4ad8' : lvl >= 2 ? '#ff9a3c' : lvl >= 1 ? '#38c8ff' : '#fff2c0');
        for (const c of k.rearContacts()) {
          if (Math.random() < (lvl ? 0.8 : 0.3)) fx.sparks(c, this.v3.set(back.x * 3 + (Math.random() - 0.5) * 3, 1.5 + Math.random() * 2, back.z * 3 + (Math.random() - 0.5) * 3), colour, 0.35);
        }
      }
    }
  }

  // ---------------------------------------------------------------- the camera

  private jump = { on: false, k: 0, t: 0, land: 0, cool: 0, humpCool: 0, pos: new THREE.Vector3(), fov: 36, front: false, n: 0 };
  private chasePos = new THREE.Vector3();
  private chaseQuat = new THREE.Quaternion();
  private orbitA = 0;
  private camM = new THREE.Matrix4();
  private upV = new THREE.Vector3(0, 1, 0);

  /**
   * Writes the race camera (per frame, real time `rdt`): the intro sweep, the chase camera, the
   * jump close-ups over it, and the orbit at the finish.
   */
  updateCamera(camera: THREE.PerspectiveCamera, rdt: number, look: { x: number; y: number }, sensitivity: number, baseFov: number): void {
    const me = this.me;
    if (!me) return;
    const k = me.kart;
    this.camPos.copy(camera.position);
    if (this.state === 'intro') {
      this.introCamera(camera, baseFov);
      return;
    }
    if (this.state === 'replay') {
      this.replayCamera(camera, rdt);
      return;
    }
    if (this.state === 'finished' || this.state === 'results') {
      this.orbitA += rdt * 0.45;
      const p = k.position;
      const r = 6.2;
      camera.position.set(p.x + Math.sin(this.orbitA) * r, p.y + 2, p.z + Math.cos(this.orbitA) * r);
      const g = this.host.ground.heightAt(camera.position.x, camera.position.z) + 0.5;
      if (camera.position.y < g) camera.position.y = g;
      camera.lookAt(p.x, p.y + 0.7, p.z);
      camera.fov = THREE.MathUtils.damp(camera.fov, baseFov - 8, 3, rdt);
      camera.updateProjectionMatrix();
      return;
    }
    k.vehicle.updateCamera(camera, rdt, look, sensitivity);
    const want = baseFov + Math.min(9, k.speedKmh * 0.13) + (k.turbo > 0 || k.boosting ? 8 : 0);
    camera.fov = THREE.MathUtils.damp(camera.fov, want, 4, rdt);
    // The jump close-up, blended over the chase view.
    this.jumpCamera(camera, rdt);
    camera.updateProjectionMatrix();
  }

  private introCamera(camera: THREE.PerspectiveCamera, baseFov: number): void {
    const g = this.start0;
    const h = this.startHeading;
    const T = this.v1.set(Math.sin(h), 0, Math.cos(h));
    const N = this.v2.set(Math.cos(h), 0, -Math.sin(h));
    const route = this.route;
    const grid = route.point(route.startS - 10, 0, new THREE.Vector3());
    grid.y = g.y;
    const kp = this.me!.kart.position;
    // Down the road beyond the gantry, high, looking back at the grid through it (clear of the posts).
    const c0 = g.clone().addScaledVector(T, 12).addScaledVector(N, 0.6).setY(g.y + 5.2);
    const l0 = grid.clone().setY(grid.y + 0.4);
    const c1 = grid.clone().addScaledVector(N, 5.4).addScaledVector(T, 1).setY(grid.y + 1.3);
    const l1 = grid.clone().addScaledVector(T, -4).setY(grid.y + 0.6);
    const c2 = kp.clone().addScaledVector(T, -5.6).setY(kp.y + 1.9);
    const l2 = kp.clone().addScaledVector(T, 2.6).setY(kp.y + 1.2);
    const f = this.t / INTRO;
    const ease = (x: number) => x * x * (3 - 2 * x);
    const a = ease(THREE.MathUtils.clamp(f * 2, 0, 1));
    const b = ease(THREE.MathUtils.clamp(f * 2 - 1, 0, 1));
    camera.position.copy(c0).lerp(c1, a).lerp(c2, b);
    const lk = l0.clone().lerp(l1, a).lerp(l2, b);
    camera.lookAt(lk);
    camera.fov = THREE.MathUtils.lerp(44, baseFov, b);
    camera.updateProjectionMatrix();
  }

  /** Starts a close-up when the player leaves a ramp's lip (or a hump's crest) fast enough to fly. */
  private jumpCamera(camera: THREE.PerspectiveCamera, rdt: number): void {
    const me = this.me!;
    const k = me.kart;
    const j = this.jump;
    j.cool = Math.max(0, j.cool - rdt);
    j.humpCool = Math.max(0, j.humpCool - rdt);
    if (!j.on && this.state === 'racing' && j.cool <= 0 && k.airT > 0.04 && k.airT < 0.25 && k.takeoffVy > 1.8) {
      const lip = this.route.lips.find((l) => me.s > l.s - 4 && me.s < l.s + 7);
      // The ground's ramps every time; the ring road's humps now and then, and only for a good launch.
      if (lip && (lip.ramp.built || (j.humpCool <= 0 && k.takeoffVy > 2.6))) {
        if (!lip.ramp.built) j.humpCool = HUMP_COOL;
        this.startJump();
      }
    }
    if (j.on) {
      j.t += rdt;
      if (k.airT === 0) j.land += rdt * this.timeScale;
      if (j.land > JUMP_HOLD || j.t > 3.2 || this.state !== 'racing') {
        j.on = false;
        this.slowTo = this.state === 'racing' ? 1 : this.slowTo;
        j.cool = JUMP_COOL;
      }
    }
    j.k = THREE.MathUtils.damp(j.k, j.on ? 1 : 0, j.on ? 22 : 6, rdt);
    if (j.k < 0.002) return;
    // The close-up: fixed where it was set up, following the buggy, zoomed in.
    this.chasePos.copy(camera.position);
    this.chaseQuat.copy(camera.quaternion);
    const p = k.position;
    this.v3.set(p.x, p.y + 0.45, p.z);
    this.camM.lookAt(j.pos, this.v3, this.upV);
    const q = new THREE.Quaternion().setFromRotationMatrix(this.camM);
    camera.position.lerpVectors(this.chasePos, j.pos, j.k);
    camera.quaternion.slerpQuaternions(this.chaseQuat, q, j.k);
    camera.fov = THREE.MathUtils.lerp(camera.fov, j.fov, j.k);
  }

  /** Can the camera at `from` see the buggy at `to` (nothing of the campus between)? */
  private seen(from: THREE.Vector3, to: THREE.Vector3): boolean {
    const dx = to.x - from.x;
    const dy = to.y - from.y;
    const dz = to.z - from.z;
    const d = Math.hypot(dx, dy, dz);
    const hit = this.host.physics.rayDistance(from.x, from.y, from.z, dx, dy, dz, d - 1.2, groups(GROUP.VEHICLE, GROUP.STATIC));
    return hit === null;
  }

  private startJump(): void {
    const me = this.me!;
    const k = me.kart;
    const j = this.jump;
    const v = k.vehicle.phys.body.linvel();
    const sp = Math.hypot(v.x, v.z) || 1;
    const dx = v.x / sp;
    const dz = v.z / sp;
    const g = 9.81;
    const tUp = Math.max(0.2, v.y / g);
    const tAir = tUp * 2 + 0.15;
    const p = k.position;
    const lx = dz;
    const lz = -dx;
    const ground = this.host.ground;
    const target = this.v3.set(p.x, p.y + 0.45, p.z);
    j.n += 1;
    // From the side at the top of the arc, a little behind it, at the buggy's height in the air; whichever
    // side has a clear view (the ring road has trees and walls along it); else from ahead of the landing.
    const side = (s: number, out: THREE.Vector3) => {
      const d = sp * tUp - 1;
      out.set(p.x + dx * d + lx * s * 6.4, 0, p.z + dz * d + lz * s * 6.4);
      out.y = Math.max(p.y + 0.6 + v.y * tUp * 0.5, ground.heightAt(out.x, out.z) + 1.2);
      return out;
    };
    const front = (out: THREE.Vector3) => {
      const d = sp * tAir + 4;
      out.set(p.x + dx * d + lx * 1.8, 0, p.z + dz * d + lz * 1.8);
      out.y = ground.heightAt(out.x, out.z) + 0.6;
      return out;
    };
    const tries = j.n % 2 === 0 ? ['front', 1, -1] : [1, -1, 'front'];
    let found = false;
    for (const t of tries) {
      const c = t === 'front' ? front(j.pos) : side(t as number, j.pos);
      if (this.seen(c, target)) {
        found = true;
        j.front = t === 'front';
        j.fov = j.front ? 42 : 32;
        break;
      }
    }
    if (!found) return;
    j.on = true;
    j.t = 0;
    j.land = 0;
    this.stats.jumpCams += 1;
    this.slowTo = JUMP_SLOW;
    this.crashSlow = 0;
    this.host.fx.sound('whoosh', p);
  }

  private moodOut: RaceMood = { state: 'idle', toGreen: 0, lap: 1, laps: LAPS, place: 1, field: 1, speed: 0, boost: false, hurt: 0, slow: 1, finished: null, crowds: [] };

  /** Where the race is and how the player is doing, for the race's music and crowd (raceMusic.ts). */
  mood(): RaceMood {
    const o = this.moodOut;
    const me = this.me;
    const k = me?.kart;
    o.state = this.state;
    o.toGreen = this.state === 'countdown' ? Math.max(0, 4 * LIGHT_STEP - this.t) : this.state === 'intro' ? INTRO - this.t + 4 * LIGHT_STEP : 0;
    o.lap = me?.lap ?? 1;
    o.place = me && this.state !== 'idle' ? this.standings().indexOf(me) + 1 : 1;
    o.field = this.racers.length;
    o.speed = k ? THREE.MathUtils.clamp(Math.abs(k.speed) / Math.max(1, k.spec.topSpeed), 0, 1) : 0;
    o.boost = !!k && (k.boosting || k.turbo > 0);
    o.hurt = k && k.spinT > 0 ? 1 : 0;
    o.slow = this.timeScale;
    o.finished = me && me.finished !== null ? o.place : null;
    o.crowds = this.groupAt;
    return o;
  }

  /** The rivals nearest `from` (the camera), for their engine sound: three at most, nearest first. */
  rivalSounds(from: THREE.Vector3): { pos: THREE.Vector3; speed: number; throttle: number }[] {
    if (!this.active) return [];
    return this.racers
      .filter((r) => !r.player)
      .map((r) => ({ r, d: r.kart.position.distanceToSquared(from) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, 3)
      .map(({ r }) => ({ pos: r.kart.position, speed: r.kart.speed, throttle: this.state === 'racing' || this.state === 'finished' ? Math.max(0, r.kart.input.throttle) * (r.kart.boosting ? 1.3 : 1) : 0.15 }));
  }

  /** Poses the player in their buggy (after update). */
  seatPlayer(player: Player, dt: number): void {
    this.me?.kart.seatPlayer(player, dt);
  }

  /** The dashboard for the player's buggy: throttle and brake, revs, gear. */
  dash(): { throttle: number; brake: number; rpm: number; gear: string } | null {
    const k = this.me?.kart;
    if (!k) return null;
    const ph = k.vehicle.phys;
    const inp = ph.input;
    const brake = ph.braking || inp.handbrake ? 1 : 0;
    return { throttle: Math.max(0, inp.throttle), brake, rpm: ph.rpm / k.spec.redline, gear: ph.reversing ? 'R' : `G${ph.gear}` };
  }

  // ---------------------------------------------------------------- HUD and results

  private updateHud(): void {
    const me = this.me;
    if (!me) return;
    const order = this.standings();
    const place = order.indexOf(me) + 1;
    if (place !== this.placeShown && this.state === 'racing' && this.placeShown > 0) {
      if (place < this.placeShown) {
        this.host.fx.sound('combo');
        if (this.clock - this.lastPass > 5) {
          this.lastPass = this.clock;
          this.moment({ kind: 'pass', t: this.clock, t0: this.clock - 1.6, t1: this.clock + 0.9, score: place === 1 ? 8 : 4, focus: this.racers.indexOf(me), label: place === 1 ? 'INTO THE LEAD' : `UP TO ${ordinal(place)}`, at: me.kart.position });
        }
      }
    }
    this.placeShown = place;
    const lap = Math.min(LAPS, me.lap);
    if (lap !== this.lapShown) this.lapShown = lap;
    const lead = order[0];
    this.hud.set({
      place, of: order.length, lap, laps: LAPS, clock: this.state === 'intro' || this.state === 'countdown' ? 0 : me.finished ?? this.clock,
      last: this.lapTimes.length ? this.lapTimes[this.lapTimes.length - 1] : null,
      rows: order.map((r) => ({
        name: r.name, colour: r.colour, player: r.player,
        gap: r === lead ? '' : r.finished !== null && lead.finished !== null ? `+${(r.finished - lead.finished).toFixed(1)}` : `${Math.round(lead.s - r.s)} m`,
      })),
    });
  }

  private async showResults(): Promise<void> {
    const res = this.result(false);
    this.againChosen = await raceResults(this.host.ui, res, this.againOffered);
    this.end(false);
  }
}

const OOF = ['Oi! Watch it!', 'Aama!', 'This is a race track?!', 'My chiya!'];
/** The marshal at the registration desk, as the player comes up. */
const GREET = ['Racing today? Sign up here!', 'Go-Kart Grand Prix: entries open!', 'Two laps of the campus. Think you can win?', 'Free entry, real trophy!'];
const RAMMED = ['Hey!', 'Oi, watch it!', 'Seriously?!', 'That was MY line!', 'Ouch!', 'Rubbing is racing!'];

export function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

function clockText(t: number): string {
  const m = Math.floor(t / 60);
  const s = t - m * 60;
  return `${m}:${s.toFixed(2).padStart(5, '0')}`;
}

/** The results card: the order, each time, the laps, the player's row picked out. Continue (E) closes it; Race again (R) too. */
function raceResults(ui: CampusUI, r: RaceResult, again: boolean): Promise<boolean> {
  return new Promise((resolve) => {
    const ov = ui.open('cq-overlay--message');
    const box = document.createElement('div');
    box.className = 'cq-message good race-results';
    const head = r.place === 1 ? 'YOU WIN!' : `${ordinal(r.place)} PLACE`;
    const rows = r.board.map((b, i) => `<li class="${b.player ? 'me' : ''}"><b>${i + 1}</b><i style="background:${b.colour}"></i><span>${esc(b.name)}</span><em>${clockText(b.time)}</em></li>`).join('');
    const best = r.laps.length ? Math.min(...r.laps) : 0;
    const laps = r.laps.map((t, i) => `<span class="${t === best && r.laps.length > 1 ? 'best' : ''}">Lap ${i + 1} <b>${clockText(t)}</b></span>`).join('');
    box.innerHTML = `<h2>${head}</h2><p>WRC Go-Kart Grand Prix · ${LAPS} laps of the campus</p><ol class="race-results__list">${rows}</ol>${laps ? `<div class="race-results__laps">${laps}</div>` : ''}`;
    const b = document.createElement('button');
    b.className = 'cq-btn cq-btn--primary';
    b.innerHTML = 'Continue <kbd>E</kbd>';
    const row = document.createElement('div');
    row.className = 'race-signup__buttons';
    const re = document.createElement('button');
    re.className = 'cq-btn';
    re.innerHTML = 'Race again <kbd>R</kbd>';
    if (again) row.append(re);
    row.append(b);
    box.append(row);
    ov.append(box);
    const go = (more: boolean) => {
      ui.close();
      resolve(more);
    };
    b.onclick = () => go(false);
    re.onclick = () => go(true);
    ui.keyHandler = (e) => {
      if (['KeyE', 'Enter', 'Space', 'NumpadEnter'].includes(e.code)) {
        e.preventDefault();
        go(false);
      } else if (again && e.code === 'KeyR') {
        e.preventDefault();
        go(true);
      }
    };
  });
}

/** What the sign-up card shows. */
export interface SignupInfo {
  me: { name: string; colour: string; number: number };
  field: { name: string; colour: string; number: number }[];
  best: number | null;
  wins: number;
  prizes: number[];
}

/**
 * The registration desk's sign-up card: the race, the field, the prizes and the player's record. Start (E) resolves
 * true, Not now (Esc) false.
 */
export function raceSignup(ui: CampusUI, info: SignupInfo): Promise<boolean> {
  return new Promise((resolve) => {
    const ov = ui.open('cq-overlay--message');
    const box = document.createElement('div');
    box.className = 'cq-message race-signup';
    const entrant = (e: { name: string; colour: string; number: number }, me = false) => `<li class="${me ? 'me' : ''}"><i style="background:${e.colour}"></i><b>#${e.number}</b><span>${esc(e.name)}</span></li>`;
    const prizes = info.prizes.slice(0, 3).map((c, i) => `<span><b>${ordinal(i + 1)}</b> ${c}◈</span>`).join('');
    box.innerHTML = `
      <div class="race-signup__tag">AUTOMOBILE CLUB · REGISTRATION</div>
      <h2>WRC Go-Kart Grand Prix</h2>
      <p class="race-signup__route">${LAPS} laps of the campus, about ${((LAPS * 990) / 1000).toFixed(0)} km: down the main road, through the WRC Ground, round the ring road past the Girls Hostel and back to the fountain.</p>
      <div class="race-signup__cols">
        <div><h3>The field</h3><ol class="race-signup__field">${entrant(info.me, true)}${info.field.map((f) => entrant(f)).join('')}</ol></div>
        <div>
          <h3>Prizes</h3><div class="race-signup__prizes">${prizes}<span>first win +200◈</span></div>
          <h3>Your record</h3><div class="race-signup__record">${info.best !== null ? `Best <b>${clockText(info.best)}</b>` : 'No time yet'} · Wins <b>${info.wins}</b></div>
          <h3>In the buggy</h3><div class="race-signup__keys"><kbd>Shift</kbd> boost · <kbd>Space</kbd>+turn drift · <kbd>H</kbd> horn · <kbd>R</kbd> reset</div>
        </div>
      </div>`;
    const row = document.createElement('div');
    row.className = 'race-signup__buttons';
    const go = document.createElement('button');
    go.className = 'cq-btn cq-btn--primary';
    go.innerHTML = 'Start the race <kbd>E</kbd>';
    const no = document.createElement('button');
    no.className = 'cq-btn';
    no.innerHTML = 'Not now <kbd>Esc</kbd>';
    row.append(no, go);
    box.append(row);
    ov.append(box);
    const done = (ok: boolean) => {
      ui.close();
      resolve(ok);
    };
    go.onclick = () => done(true);
    no.onclick = () => done(false);
    ui.onAbort = () => done(false);
    ui.keyHandler = (e) => {
      if (['KeyE', 'Enter', 'NumpadEnter', 'Space'].includes(e.code)) {
        e.preventDefault();
        done(true);
      } else if (e.code === 'Escape') {
        e.preventDefault();
        done(false);
      }
    };
  });
}

/** The race HUD: place and lap, the clock, the running order, the countdown, warnings, the replay's caption. */
class RaceHud {
  private root: HTMLDivElement;
  private posEl: HTMLDivElement;
  private lapEl: HTMLDivElement;
  private clockEl: HTMLDivElement;
  private listEl: HTMLOListElement;
  private countEl: HTMLDivElement;
  private warnEl: HTMLDivElement;
  private replayEl: HTMLDivElement;
  private listKey = '';
  private shown = { pos: '', lap: '', clock: '', warn: '', last: '' };
  private lastEl: HTMLDivElement;

  constructor(parent: HTMLElement) {
    this.root = document.createElement('div');
    this.root.className = 'race-hud';
    this.root.innerHTML = '<div class="race-hud__panel"><div class="race-hud__pos"></div><div class="race-hud__lap"></div><div class="race-hud__clock"></div><div class="race-hud__last"></div></div><ol class="race-hud__list"></ol><div class="race-hud__count"></div><div class="race-hud__warn"></div><div class="race-hud__replay"><div class="race-hud__bar"></div><div class="race-hud__bar race-hud__bar--b"></div><div class="race-hud__rtag"><b>REPLAY</b><span></span></div><div class="race-hud__rcap"></div><div class="race-hud__rskip"><kbd>E</kbd> skip</div></div>';
    this.posEl = this.root.querySelector('.race-hud__pos')!;
    this.lapEl = this.root.querySelector('.race-hud__lap')!;
    this.clockEl = this.root.querySelector('.race-hud__clock')!;
    this.listEl = this.root.querySelector('.race-hud__list')!;
    this.countEl = this.root.querySelector('.race-hud__count')!;
    this.warnEl = this.root.querySelector('.race-hud__warn')!;
    this.replayEl = this.root.querySelector('.race-hud__replay')!;
    this.lastEl = this.root.querySelector('.race-hud__last')!;
    parent.append(this.root);
  }

  show(on: boolean): void {
    this.root.classList.toggle('on', on);
    if (!on) this.warn('');
  }

  set(v: { place: number; of: number; lap: number; laps: number; clock: number; last: number | null; rows: { name: string; colour: string; player: boolean; gap: string }[] }): void {
    const last = v.last === null ? '' : `Last lap ${clockText(v.last)}`;
    if (last !== this.shown.last) this.lastEl.textContent = this.shown.last = last;
    const pos = `<b>${v.place}</b><small>${ordinal(v.place).replace(/\d+/, '')} / ${v.of}</small>`;
    if (pos !== this.shown.pos) this.posEl.innerHTML = this.shown.pos = pos;
    const lap = `LAP ${v.lap} / ${v.laps}`;
    if (lap !== this.shown.lap) this.lapEl.textContent = this.shown.lap = lap;
    const clock = clockText(v.clock);
    if (clock !== this.shown.clock) this.clockEl.textContent = this.shown.clock = clock;
    const key = v.rows.map((r) => r.name + r.gap).join('|');
    if (key !== this.listKey) {
      this.listKey = key;
      this.listEl.innerHTML = v.rows.map((r, i) => `<li class="${r.player ? 'me' : ''}"><b>${i + 1}</b><i style="background:${r.colour}"></i><span>${esc(r.name)}</span><em>${esc(r.gap)}</em></li>`).join('');
    }
  }

  /** The big countdown number (or GO!). */
  count(text: string, go = false): void {
    this.countEl.textContent = text;
    this.countEl.className = `race-hud__count ${go ? 'go' : ''}`;
    void this.countEl.offsetWidth;
    this.countEl.classList.add('show');
  }

  /** The replay: letterbox, REPLAY and the moment's caption (`i` of `n`), or off (null). */
  replay(caption: string | null, i = 0, n = 0): void {
    this.root.classList.toggle('replaying', caption !== null);
    document.body.classList.toggle('cq-race-replay', caption !== null);
    if (caption === null) return;
    (this.replayEl.querySelector('.race-hud__rtag span') as HTMLElement).textContent = `${i + 1} / ${n}`;
    const cap = this.replayEl.querySelector('.race-hud__rcap') as HTMLElement;
    cap.textContent = caption;
    cap.classList.remove('show');
    void cap.offsetWidth;
    cap.classList.add('show');
  }

  warn(text: string): void {
    if (text === this.shown.warn) return;
    this.shown.warn = text;
    this.warnEl.textContent = text;
    this.warnEl.classList.toggle('on', !!text);
  }
}
