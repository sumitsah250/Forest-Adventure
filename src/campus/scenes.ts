// Story scenes: conversations played in a room (or at a place), with the people in it acting, and a camera that
// cuts between them like a film. The data is the story's SCENES (story/v2/scenes.ts); main.ts is the host.
//
//   await scenes.play('m4-witness', camera);
//
// A scene stages its cast on the room's marks (interiors/sets.ts: who stands where, who sits, what their hands do),
// puts the player on theirs, lights a dark room with a lamp or a torch, then plays its beats in order: lines said
// in person (the recorded voice, its loudness moving the speaker's head and hands), radio calls, walks, looks,
// close-ups of things in the room, a planning beat where the player picks what to look at, events (the power, the
// screens), clues, documents and the evidence board.
//
// The camera, unless a beat names a shot: a wide establishing shot, then for each line an over-the-shoulder shot
// from the listener, a close-up of the speaker, or a two-shot, never crossing the line between the two people who
// are talking, never repeating one framing three times, and never through a wall (a ray to every face it frames).
// Each shot drifts a few centimetres so it is never quite still.
//
// Tap (E, Space, Enter, a click) moves on to the next line; holding for 0.8 s skips the scene, and everything the rest
// of it would have done (clues, events, where people end up) still happens.
//
// Nothing here runs per frame except the camera and the speaker's talking level.

import * as THREE from 'three';
import type { Gesture, Person } from '../character/person.ts';
import type { ClueId, LookRef, SceneBeat, SceneCast, SceneDef, ShotKind } from './story/types.ts';
import type { StageMark } from './interior.ts';
import { lineMoods, moodAt, type MoodCue } from './lineMoods.ts';

type Clip = { started: Promise<number>; ended: Promise<void> } | null;

export interface SceneHost {
  /** The scene's marks: the room's (built now if needed), or its outdoor spots round its place. Null if none. */
  marks(def: SceneDef): Map<string, StageMark> | null;
  /** The room's furniture built now (a scene never starts in a room still being furnished). */
  ensureRoom(def: SceneDef): void;
  /** The room's clear inside contains the point (outdoors: true when above the ground). */
  inside(def: SceneDef, p: THREE.Vector3): boolean;
  /** Nothing solid (walls, furniture; not people) on the line from a to b. */
  clear(a: THREE.Vector3, b: THREE.Vector3): boolean;
  person(id: string): Person | null;
  /** Puts someone on a mark, standing or sitting (their collision post goes with them). */
  place(id: string, m: StageMark, sit: boolean): void;
  /** Walks someone to a mark; resolves when they are there (they stand, or sit). */
  walk(id: string, m: StageMark, sit: boolean, speed: number): Promise<void>;
  player: {
    /** Feet. */
    pos(): THREE.Vector3;
    place(m: StageMark): void;
    /** Where the player's head turns (null: their own way). */
    look(at: THREE.Vector3 | null): void;
  };
  /** A recorded line (null when there is none), and the loudness of the one playing. */
  say(who: string, kind: 'talk' | 'radio' | 'mitra', text: string, overlap?: boolean): Clip;
  /** Starts loading a scene's recorded lines, so each plays the moment its turn comes. */
  prepare(lines: { who: string; text: string }[]): void;
  level(): number;
  /** The browser's voice for a line with no recording. */
  speak(who: string, kind: 'talk' | 'radio' | 'mitra', text: string): void;
  hush(): void;
  /** {name} and {roll} filled. */
  fill(text: string): string;
  subtitle(who: string | null, text: string, kind?: 'talk' | 'radio' | 'mitra'): void;
  caption(text: string | null): void;
  letterbox(on: boolean): void;
  begin(): void;
  end(): void;
  event(name: string, value?: number, arg?: string, over?: number): void;
  sound(name: string): void;
  clue(id: ClueId): void;
  lookCloser(p: Person, onFound: () => void): () => void;
  read(title: string, lines: string[]): Promise<void>;
  board(): Promise<void>;
  /** The planning beat's menu: the index picked, or -1 for "that's enough". */
  inspect(prompt: string, options: { label: string; seen: boolean }[]): Promise<number>;
  /** A practical light (removed by calling what it returns). */
  light(kind: 'lamp' | 'torch' | 'screen' | 'warm', at: THREE.Vector3): () => void;
  /** The first time someone speaks in this story: their name card (resolves at once for anyone already met). */
  introduce(id: string): Promise<void>;
  baseFov(): number;
}

const HOLD = 0.8;
const KEYS = ['KeyE', 'Space', 'Enter', 'NumpadEnter'];
const _v = new THREE.Vector3();
const _w = new THREE.Vector3();

interface Shot {
  from: THREE.Vector3;
  to: THREE.Vector3;
  /** What it looks at: followed every frame (a head as it moves), with an offset. */
  look: () => THREE.Vector3;
  fov: number;
  t: number;
  dur: number;
}

/** A thing a camera can frame: someone's head, or a point. */
interface Subject {
  id: string;
  head(): THREE.Vector3;
  /** Feet, for distances on the floor. */
  feet(): THREE.Vector3;
}

export class ScenePlayer {
  private h: SceneHost;
  private defs: Partial<Record<string, SceneDef>>;
  private def: SceneDef | null = null;
  currentId: string | null = null;
  private marks: Map<string, StageMark> | null = null;
  private shot: Shot | null = null;
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();
  /** The scene's last camera, for the blend back to gameplay. */
  private blendFrom = { pos: new THREE.Vector3(), quat: new THREE.Quaternion(), fov: 60, t: -1 };
  private camera: THREE.PerspectiveCamera | null = null;
  /** The 180° line: the side of the main pair's axis the camera keeps to (a unit vector on the floor). */
  private side = new THREE.Vector3();
  private sideSet = false;
  private lastKinds: ShotKind[] = [];
  private lastSpeaker: string | null = null;
  /** Who is talking (for the talking level) and their synthetic beat when there is no recording. */
  private speaker: Person | null = null;
  private synthetic = 0;
  private talkLevel = 0;
  /** The line being said: the moods it was recorded with (lineMoods.ts), when it started and how long it is. */
  private lineCues: MoodCue[] = [];
  private lineStart = 0;
  private lineDur = 1;
  private skipping = false;
  private holdSince = -1;
  private tapped = false;
  private waits: { left: number; tap: boolean; done: () => void }[] = [];
  private lightsOff: (() => void)[] = [];
  private lookCloserOff: (() => void) | null = null;
  /** Each beat's next beat (a line that cuts in shortens the one before it). */
  private nextOf = new WeakMap<SceneBeat, SceneBeat | null>();
  /** The line before cut into by this one: it plays on under it (VoiceClips overlap). */
  private cutting = false;
  /** Who has spoken in this scene (their name card comes before their first line in the story). */
  private met = new Set<string>();
  private skipEl: HTMLDivElement;

  constructor(defs: Partial<Record<string, SceneDef>>, host: SceneHost, root: HTMLElement) {
    this.defs = defs;
    this.h = host;
    this.skipEl = document.createElement('div');
    this.skipEl.className = 'cq-skip';
    this.skipEl.innerHTML = '<i></i><span>Tap <kbd>E</kbd> for the next line · hold to skip</span>';
    root.append(this.skipEl);
    const down = (e?: Event) => {
      if (!this.def) return;
      if (e && (e.target as HTMLElement | null)?.closest?.('.cq-scene-menu, .cq-overlay, .cq-look')) return;
      if (this.holdSince < 0) {
        this.holdSince = performance.now();
        this.skipEl.classList.add('holding');
      }
    };
    const up = () => {
      if (!this.def) return;
      const held = this.holdSince >= 0 ? performance.now() - this.holdSince : 0;
      this.holdSince = -1;
      this.skipEl.classList.remove('holding');
      if (held > 0 && held < HOLD * 1000 * 0.6) this.tapped = true;
    };
    window.addEventListener('keydown', (e) => {
      if (!this.def || e.repeat || !KEYS.includes(e.code)) return;
      if (document.querySelector('.cq-scene-menu.on, .cq-overlay')) return;
      e.preventDefault();
      down();
    });
    window.addEventListener('keyup', (e) => {
      if (KEYS.includes(e.code)) up();
    });
    window.addEventListener('pointerdown', down);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', () => {
      this.holdSince = -1;
      this.skipEl.classList.remove('holding');
    });
  }

  get playing(): boolean {
    return this.def !== null;
  }

  /** The scene that played last (main sends its passers-by home as it ends). */
  lastDef: SceneDef | null = null;

  /**
   * Puts a scene's people in its room ahead of time, busy at their marks, so the player sees them through the door
   * (a scene that starts when the player walks in).
   */
  prestage(id: string): void {
    const def = this.defs[id];
    if (!def || this.def) return;
    const marks = this.h.marks(def);
    if (!marks) return;
    const keep = this.marks;
    this.marks = marks;
    for (const c of def.cast) {
      const m = this.mark(c.mark);
      if (!m) continue;
      this.h.place(c.id, m, !!c.sit);
      // Busy with their own business until the player arrives: no looking at the player yet.
      const p = this.h.person(c.id);
      p?.direct({ look: this.lookAt(c.look && c.look !== 'player' ? c.look : null, c.id), left: c.left ?? 'hang', right: c.right ?? 'hang', talking: 0, face: c.sit ? null : m.facing });
    }
    this.marks = keep;
  }

  /** A quick look at a point (the look-closer clue), then back to the scene's framing. */
  glance(at: THREE.Vector3, seconds: number): void {
    if (!this.def || !this.camera) return;
    const back = this.shot;
    const t = at.clone();
    const from = this.camera.position.clone();
    this.shot = { from, to: from.clone().lerp(t, 0.25), look: () => t, fov: 30, t: 0, dur: seconds };
    window.setTimeout(() => {
      if (this.shot && this.shot.look() === t) this.shot = back;
    }, seconds * 1000);
  }

  has(id: string): boolean {
    return !!this.defs[id];
  }

  get(id: string): SceneDef | null {
    return this.defs[id] ?? null;
  }

  // ------------------------------------------------------------------ playing

  /** Plays a scene. Resolves when it ends (or is skipped). */
  async play(id: string, camera: THREE.PerspectiveCamera): Promise<void> {
    const def = this.defs[id];
    if (!def || this.def) return;
    this.h.ensureRoom(def);
    const marks = this.h.marks(def);
    if (!marks) {
      console.warn(`Campus Quest: scene ${id} has no marks (is its room a story room?)`);
      return;
    }
    this.def = def;
    this.lastDef = def;
    this.currentId = id;
    this.marks = marks;
    this.met.clear();
    this.camera = camera;
    this.skipping = false;
    this.sideSet = false;
    this.lastKinds = [];
    this.lastSpeaker = null;
    this.tapped = false;
    this.holdSince = -1;
    this.camPos.copy(camera.position);
    camera.getWorldDirection(_v);
    this.camLook.copy(camera.position).addScaledVector(_v, 4);
    this.h.begin();
    this.h.letterbox(true);
    this.skipEl.classList.add('on');
    this.stage(def);
    for (const l of def.lights ?? []) {
      const m = l.mark ? marks.get(l.mark) : marks.get('centre');
      if (m) this.lightsOff.push(this.h.light(l.kind, new THREE.Vector3(m.x, m.y + (l.y ?? 2.2), m.z)));
    }
    for (const s of def.ambience ?? []) this.h.sound(s);
    // Establishing: the whole room, unless the first beat frames something itself.
    const first = def.beats[0];
    if (!first || !('shot' in first) || !first.shot || first.shot === 'auto') {
      this.cut('wide', null, null, 2.4);
      await this.wait(1.6, true);
    }
    // Every recorded line of the scene loading now: no wait, and no silence under a subtitle, when its turn comes.
    this.h.prepare(def.beats.flatMap((b) => ('say' in b ? [{ who: b.say, text: b.line }] : 'radio' in b ? [{ who: b.radio, text: b.line }] : [])));
    def.beats.forEach((b, i) => void (this.nextOf.set(b, def.beats[i + 1] ?? null)));
    for (const b of def.beats) {
      if (this.skipping) this.instant(b);
      else await this.beat(b);
    }
    this.finish();
  }

  /** Puts the cast and the player on their marks. */
  private stage(def: SceneDef): void {
    for (const c of def.cast) {
      const m = this.mark(c.mark);
      if (!m) {
        console.warn(`Campus Quest: scene mark "${c.mark}" not found for ${c.id}`);
        continue;
      }
      this.h.place(c.id, m, !!c.sit);
      this.rest(c);
    }
    const pm = this.mark(def.player ?? 'player');
    if (pm) this.h.player.place(pm);
  }

  /** Someone's directions between lines: their own hands, looking where the cast says (the player by default). */
  private rest(c: SceneCast, look?: LookRef): void {
    const p = this.h.person(c.id);
    if (!p) return;
    const m = this.mark(c.mark);
    p.direct({ look: this.lookAt(look === undefined ? c.look ?? 'player' : look, c.id), left: c.left ?? 'hang', right: c.right ?? 'hang', talking: 0, face: c.sit ? null : m?.facing ?? null });
  }

  private castOf(id: string): SceneCast | undefined {
    return this.def?.cast.find((c) => c.id === id);
  }

  private mark(name: string): StageMark | null {
    return this.marks?.get(name) ?? null;
  }

  /** A look target as a live point (a head moves; a mark does not). */
  private lookAt(ref: LookRef, self?: string): THREE.Vector3 | null {
    if (ref === null) return null;
    if (ref === 'player') return this.playerHead();
    if (ref.startsWith('npc:')) {
      const id = ref.slice(4);
      if (id === self) return null;
      return this.h.person(id)?.head ?? null;
    }
    const m = this.mark(ref);
    if (!m) return null;
    return new THREE.Vector3(m.x, m.y > 0.05 + this.floorY() ? m.y : m.y + 1.0, m.z);
  }

  private floorY(): number {
    return this.mark('centre')?.y ?? this.h.player.pos().y;
  }

  private playerHeadV = new THREE.Vector3();
  private playerHead(): THREE.Vector3 {
    const p = this.h.player.pos();
    return this.playerHeadV.set(p.x, p.y + 1.6, p.z);
  }

  private subject(id: string): Subject | null {
    if (id === 'player') return { id, head: () => this.playerHead(), feet: () => this.h.player.pos() };
    const p = this.h.person(id);
    if (!p) return null;
    return { id, head: () => p.head, feet: () => p.pos };
  }

  // ------------------------------------------------------------------ beats

  private async beat(b: SceneBeat): Promise<void> {
    if ('say' in b) return this.line(b.say, b.line, 'talk', b, this.nextOf.get(b) ?? null);
    if ('radio' in b) return this.line(b.radio, b.line, b.radio === 'mitra' ? 'mitra' : 'radio', b, this.nextOf.get(b) ?? null);
    if ('move' in b) {
      const m = this.mark(b.to);
      const c = this.castOf(b.move);
      if (!m) return;
      const go = this.h.walk(b.move, m, !!b.sit, b.speed ?? 1.3).then(() => {
        if (c) {
          c.mark = b.to;
          c.sit = !!b.sit;
          this.rest(c);
        }
      });
      // A wide shot follows the walk.
      this.cut('wide', b.move, null, 3);
      if (b.wait !== false) await Promise.race([go, this.wait(6, false)]);
      return;
    }
    if ('look' in b) {
      for (const c of this.def!.cast) if (b.look === 'all' || c.id === b.look) this.rest(c, b.at);
      if (b.look === 'player') this.h.player.look(this.lookAt(b.at));
      return;
    }
    if ('gesture' in b) {
      const c = this.castOf(b.gesture);
      if (c) {
        if (b.left) c.left = b.left;
        if (b.right) c.right = b.right;
        this.h.person(b.gesture)?.direct({ left: c.left, right: c.right });
      }
      return;
    }
    if ('insert' in b) {
      if (b.sound) this.h.sound(b.sound);
      this.cut('insert', null, b.insert, (b.dur ?? 2.2) + 0.5);
      if (b.caption) this.h.caption(this.h.fill(b.caption));
      await this.wait(b.dur ?? 2.2, true);
      this.h.caption(null);
      return;
    }
    if ('inspect' in b) {
      const seen = b.inspect.map(() => false);
      for (;;) {
        if (this.skipping) break;
        const i = await this.h.inspect(b.prompt, b.inspect.map((o, k) => ({ label: o.label, seen: seen[k] })));
        if (i < 0) break;
        const o = b.inspect[i];
        seen[i] = true;
        this.cut('insert', null, o.look, 6);
        if (o.caption) this.h.caption(this.h.fill(o.caption));
        if (o.line && o.who) await this.line(o.who, o.line, 'talk', { shot: 'insert', to: o.look });
        else await this.wait(o.caption ? 2.6 : 1.8, true);
        this.h.caption(null);
        if (o.clue) this.h.clue(o.clue);
        if (seen.every(Boolean)) break;
      }
      // Clues not looked at are still found (the planning beat is for the player's curiosity, not a test).
      for (const o of b.inspect) if (o.clue) this.h.clue(o.clue);
      return;
    }
    if ('wait' in b) {
      this.cut(b.shot ?? 'wide', b.on ?? null, b.on && !this.h.person(b.on) && b.on !== 'player' ? b.on : null, b.wait + 0.5);
      await this.wait(b.wait, true);
      return;
    }
    this.instant(b);
    if ('read' in b) {
      await this.h.read(b.read, b.lines);
      if (b.clue) this.h.clue(b.clue);
    } else if ('board' in b) await this.h.board();
  }

  /** What a beat leaves behind, without the time it takes (a skipped scene runs the rest of its beats this way). */
  private instant(b: SceneBeat): void {
    if ('event' in b) this.h.event(b.event, b.value, b.arg, b.over);
    else if ('lookCloser' in b) {
      const p = this.h.person(b.lookCloser);
      const clue = b.clue;
      if (p && !this.skipping) {
        this.lookCloserOff?.();
        this.lookCloserOff = this.h.lookCloser(p, () => this.h.clue(clue));
      }
    } else if ('clue' in b && !('read' in b)) this.h.clue(b.clue);
    else if ('sound' in b && !('insert' in b)) {
      if (!this.skipping) this.h.sound(b.sound);
    } else if (this.skipping) {
      // Where people end up, and what they found.
      if ('move' in b) {
        const m = this.mark(b.to);
        const c = this.castOf(b.move);
        if (m) this.h.place(b.move, m, !!b.sit);
        if (c) {
          c.mark = b.to;
          c.sit = !!b.sit;
        }
      } else if ('read' in b && b.clue) this.h.clue(b.clue);
      else if ('inspect' in b) for (const o of b.inspect) if (o.clue) this.h.clue(o.clue);
    }
  }

  /** A line: subtitles, the voice (recorded, or the browser's), the speaker acting, the camera on them. */
  private async line(who: string, raw: string, kind: 'talk' | 'radio' | 'mitra', b: { to?: LookRef; do?: Gesture; hand?: 'left' | 'right'; shot?: ShotKind; others?: LookRef; gap?: number }, next: SceneBeat | null = null): Promise<void> {
    const text = this.h.fill(raw);
    const p = kind === 'talk' ? this.h.person(who) : null;
    const c = this.castOf(who);
    // Where the speaker looks: as the beat says, or at whoever spoke last, or the player.
    const toRef: LookRef = b.to ?? (this.lastSpeaker && this.lastSpeaker !== who ? (this.lastSpeaker === 'player' ? 'player' : `npc:${this.lastSpeaker}`) : 'player');
    if (p) {
      const g = b.do;
      p.direct({
        look: this.lookAt(toRef, who),
        left: g && b.hand === 'left' ? g : c?.left ?? 'hang',
        right: g && b.hand !== 'left' ? g : c?.right ?? 'hang',
        talking: 0,
        face: c?.sit || !c ? null : this.faceToward(p, toRef),
      });
    }
    // Everyone else looks at the speaker (or where the beat says); the player too.
    for (const o of this.def!.cast) {
      if (o.id === who) continue;
      const q = this.h.person(o.id);
      if (!q) continue;
      q.direct({ look: this.lookAt(b.others ?? (p ? `npc:${who}` : 'player'), o.id), talking: 0 });
    }
    this.h.player.look(p ? p.head : null);
    // The camera.
    const listener = toRef === 'player' || toRef === null ? 'player' : toRef.startsWith('npc:') ? toRef.slice(4) : 'player';
    const kindShot = b.shot && b.shot !== 'auto' ? b.shot : this.pick(who, listener, kind !== 'talk');
    this.cut(kindShot, kind === 'talk' ? who : 'player', kindShot === 'insert' ? (typeof b.to === 'string' && !b.to.startsWith('npc:') && b.to !== 'player' ? b.to : null) : listener, 8);
    // The first time they speak in this story, their name card.
    if (p && !this.met.has(who)) {
      this.met.add(who);
      await this.h.introduce(who);
    }
    // The voice. The subtitle comes up as the recording starts (not while it is still loading).
    this.speaker = p;
    this.synthetic = 0;
    this.lineCues = lineMoods(raw);
    this.lineStart = performance.now();
    this.lineDur = this.readTime(text);
    const overlap = this.cutting;
    this.cutting = false;
    const clip = this.h.say(who, kind, raw, overlap);
    let dur: number;
    if (clip) {
      dur = await clip.started;
      this.h.subtitle(who, text, kind);
      if (dur <= 0) dur = this.readTime(text);
      this.lineStart = performance.now();
      this.lineDur = dur;
    } else {
      this.h.subtitle(who, text, kind);
      this.h.speak(who, kind, text);
      dur = this.readTime(text);
      this.synthetic = dur;
    }
    // The next line cutting in: this one is shortened by as much, and plays on under it.
    const cutIn = next && ('say' in next || 'radio' in next) ? next.overlap ?? 0 : 0;
    await this.wait(Math.max(0.4, dur - cutIn), true);
    const tapped = this.waitTapped;
    if (cutIn > 0 && !tapped && !this.skipping) this.cutting = true;
    else this.h.hush();
    this.speaker = null;
    this.synthetic = 0;
    // The face keeps the line's last mood until they speak again (a laugh settles into a smile).
    const after = moodAt(this.lineCues, 1);
    if (p) p.direct({ talking: 0, left: c?.left ?? 'hang', right: c?.right ?? 'hang', mood: after === 'laugh' ? 'happy' : after });
    this.h.subtitle(null, '');
    this.lastSpeaker = kind === 'talk' ? who : this.lastSpeaker;
    if (this.skipping || this.cutting) return;
    // The gap before the next line: a beat when the same person goes on, longer (and never quite the same) when
    // someone else answers, as the beat says when it says.
    const nextWho = next && 'say' in next ? next.say : next && 'radio' in next ? next.radio : null;
    const vary = ((text.length * 7) % 5) * 0.05;
    const gap = b.gap ?? (nextWho === who ? 0.14 : nextWho ? 0.26 + vary : 0.3);
    await this.wait(gap, false);
  }

  private readTime(text: string): number {
    return Math.min(7, Math.max(1.8, 0.9 + text.length / 14));
  }

  private faceToward(p: Person, ref: LookRef): number | null {
    const t = this.lookAt(ref, undefined);
    if (!t) return null;
    return Math.atan2(t.x - p.pos.x, t.z - p.pos.z);
  }

  // ------------------------------------------------------------------ the camera

  /** Picks a framing for a line by `who` heard by `listener`: varied, the speaker always in view. */
  private pick(who: string, listener: string, offscreen: boolean): ShotKind {
    if (offscreen) return this.lastKinds[this.lastKinds.length - 1] === 'close' ? 'wide' : 'close';
    const changed = who !== this.lastSpeaker;
    const prev = this.lastKinds.slice(-2);
    let k: ShotKind;
    if (!changed) k = prev[prev.length - 1] === 'close' ? 'two' : 'close';
    else if (listener === 'player') k = prev[prev.length - 1] === 'ots' ? 'close' : 'ots';
    else k = prev[prev.length - 1] === 'two' ? 'ots' : prev[prev.length - 1] === 'ots' ? 'close' : 'two';
    if (prev.length === 2 && prev[0] === k && prev[1] === k) k = 'wide';
    return k;
  }

  /**
   * Cuts to a new framing. `on`: the subject (a cast id or 'player'); `other`: who they talk to, or for an insert the
   * mark it looks at. Falls back to a wider framing when the wanted one would look through a wall.
   */
  private cut(kind: ShotKind, on: string | null, other: string | null, dur: number): void {
    // The player's reaction: a close-up of them (no one else in it).
    if (kind === 'player') {
      on = 'player';
      other = null;
      kind = 'close';
    }
    const s = this.compose(kind, on, other) ?? (kind !== 'wide' ? this.compose('wide', on, other) : null) ?? this.compose('close', on, other)
      ?? this.compose('wide', on, other, true) ?? this.safe(on);
    if (!s) return;
    s.dur = dur;
    this.shot = s;
    this.lastKinds.push(kind);
    if (this.lastKinds.length > 6) this.lastKinds.shift();
  }

  private heads(): THREE.Vector3[] {
    const out: THREE.Vector3[] = [this.playerHead().clone()];
    for (const c of this.def!.cast) {
      const p = this.h.person(c.id);
      if (p) out.push(p.head.clone());
    }
    return out;
  }

  /**
   * A camera spot: inside the room, nothing solid between it and each target, and nobody else's head or chest in the
   * way (`keep`: people meant to be in the frame, a shoulder in an over-the-shoulder shot).
   */
  private ok(cam: THREE.Vector3, targets: THREE.Vector3[], keep: string[] = []): boolean {
    if (!this.h.inside(this.def!, cam)) return false;
    const bodies: THREE.Vector3[] = [];
    const add = (id: string, feet: THREE.Vector3) => {
      if (keep.includes(id)) return;
      bodies.push(new THREE.Vector3(feet.x, feet.y + 1.25, feet.z), new THREE.Vector3(feet.x, feet.y + 1.6, feet.z));
    };
    add('player', this.h.player.pos());
    for (const c of this.def!.cast) {
      const p = this.h.person(c.id);
      if (p) add(c.id, p.seated ? p.head.clone().setY(p.head.y - 1.6) : p.pos);
    }
    for (const t of targets) {
      const seg = _w.copy(t).sub(cam);
      const l2 = seg.lengthSq();
      for (const b of bodies) {
        // Someone standing at the target is the target.
        if (b.distanceToSquared(t) < 0.5 * 0.5) continue;
        const u = THREE.MathUtils.clamp(_v.copy(b).sub(cam).dot(seg) / l2, 0, 1);
        if (u > 0.04 && u < 0.97 && _v.copy(cam).addScaledVector(seg, u).distanceTo(b) < 0.34) return false;
      }
    }
    for (const t of targets) {
      // Stop short of the face: a person stands in a collision post of their own.
      _w.copy(t).sub(cam);
      const len = _w.length();
      if (len < 0.4) return false;
      _v.copy(cam).addScaledVector(_w, (len - 0.45) / len);
      if (!this.h.clear(cam, _v)) return false;
    }
    return true;
  }

  /** The 180° line: once set from the first pair, every shot keeps to the same side of it. */
  private sideOf(a: THREE.Vector3, b: THREE.Vector3): THREE.Vector3 {
    _v.set(b.x - a.x, 0, b.z - a.z).normalize();
    const n = new THREE.Vector3(_v.z, 0, -_v.x);
    if (!this.sideSet) {
      this.side.copy(n);
      this.sideSet = true;
    } else if (n.dot(this.side) < 0) n.negate();
    return n;
  }

  private compose(kind: ShotKind, on: string | null, other: string | null, relaxed = false): Shot | null {
    const fov0 = this.h.baseFov();
    if (kind === 'insert' && other) {
      const m = this.mark(other);
      if (!m) return null;
      const t = new THREE.Vector3(m.x, m.y > this.floorY() + 0.05 ? m.y : m.y + 1.0, m.z);
      // From in front of it (its mark faces out), then round it if that is blocked. Things on a wall (a board, a
      // screen, a map) from further back and level with them; things on a desk from close and above.
      const wall = /board|screen|map|wall|stage|rack/i.test(other);
      const [d0, d1, h0, h1, fov] = wall ? [2.3, 2.0, 0.1, 0.06, 42] : [1.05, 0.85, 0.42, 0.36, 36];
      for (const turn of [0, 0.5, -0.5, 1.0, -1.0, Math.PI]) {
        const a = m.facing + turn;
        for (const k of [1, 0.75, 0.55]) {
          const from = new THREE.Vector3(t.x + Math.sin(a) * d0 * k, t.y + h0, t.z + Math.cos(a) * d0 * k);
          const to = new THREE.Vector3(t.x + Math.sin(a) * d1 * k, t.y + h1, t.z + Math.cos(a) * d1 * k);
          if (this.ok(from, [t]) && this.h.inside(this.def!, to)) return { from, to, look: () => t, fov, t: 0, dur: 3 };
        }
      }
      return null;
    }
    const S = on ? this.subject(on) : null;
    const L = other ? this.subject(other) : null;
    if (kind === 'wide' || !S) {
      const hs = this.heads();
      const c = hs.reduce((acc, h) => acc.add(h), new THREE.Vector3()).divideScalar(hs.length);
      let spread = 0;
      for (const h of hs) spread = Math.max(spread, Math.hypot(h.x - c.x, h.z - c.z));
      const look = c.clone().setY(c.y - 0.15);
      const side = this.sideSet ? this.side : null;
      let best: Shot | null = null;
      let bestScore = -Infinity;
      for (let r = Math.max(2.4, spread * 1.9 + 1.2); r >= 1.6; r -= 0.5) {
        for (let k = 0; k < 16; k += 1) {
          const a = (k / 16) * Math.PI * 2;
          const dx = Math.sin(a);
          const dz = Math.cos(a);
          const from = new THREE.Vector3(c.x + dx * r, c.y + 0.55, c.z + dz * r);
          // Strict: every face in view. Relaxed (nothing strict was found): the scene's subject in view, as many
          // of the rest as can be.
          let seen = hs.length;
          if (!relaxed) {
            if (!this.ok(from, hs)) continue;
          } else {
            if (!this.h.inside(this.def!, from)) continue;
            const S0 = on && on !== 'player' ? this.subject(on) : null;
            if (S0 && !this.ok(from, [S0.head()])) continue;
            seen = hs.filter((h) => this.ok(from, [h])).length;
            if (!seen) continue;
          }
          const to = new THREE.Vector3(c.x + dx * (r - 0.3), c.y + 0.45, c.z + dz * (r - 0.3));
          let score = r + seen * 2;
          if (side) score += (dx * side.x + dz * side.z) * 1.5;
          // The player's back is not a wide shot's subject: prefer views that see the cast's faces.
          const pp = this.h.player.pos();
          score -= Math.max(0, (pp.x - c.x) * dx + (pp.z - c.z) * dz) * 0.6;
          if (score > bestScore) {
            bestScore = score;
            best = { from, to, look: () => look, fov: Math.min(62, fov0 + 4), t: 0, dur: 3 };
          }
        }
        if (best) break;
      }
      return best;
    }
    const sh = S.head();
    if (kind === 'ots' && L) {
      const lh = L.head();
      const n = this.sideOf(lh, sh);
      _v.copy(sh).sub(lh).setY(0).normalize();
      for (const off of [0.42, 0.55, 0.3]) {
        const from = lh.clone().addScaledVector(_v, -0.7).addScaledVector(n, off).setY(lh.y + 0.1);
        const to = lh.clone().addScaledVector(_v, -0.55).addScaledVector(n, off).setY(lh.y + 0.08);
        if (this.ok(from, [sh], [L.id])) return { from, to, look: () => S.head(), fov: 40, t: 0, dur: 3 };
      }
      return this.compose('close', on, other);
    }
    if (kind === 'two' && L) {
      const lh = L.head();
      const n = this.sideOf(lh, sh);
      const mid = sh.clone().add(lh).multiplyScalar(0.5);
      const d = Math.hypot(sh.x - lh.x, sh.z - lh.z);
      for (const k of [1, 1.25, 0.8]) {
        const dist = Math.max(1.7, d * 1.05) * k;
        const from = mid.clone().addScaledVector(n, dist).setY(mid.y + 0.05);
        const to = mid.clone().addScaledVector(n, dist - 0.2).setY(mid.y + 0.02);
        if (this.ok(from, [sh, lh])) return { from, to, look: () => _w.copy(S.head()).add(L.head()).multiplyScalar(0.5), fov: 46, t: 0, dur: 3 };
      }
      return this.compose('ots', on, other);
    }
    // A close-up: from the listener's side of the speaker, a little off their eyeline, on the line's side.
    const lh = L && L.id !== S.id ? L.head() : this.ahead(S);
    const n = L && L.id !== S.id ? this.sideOf(lh, sh) : new THREE.Vector3(Math.cos(this.facingOf(S.id)), 0, -Math.sin(this.facingOf(S.id)));
    _v.copy(lh).sub(sh).setY(0).normalize();
    for (const [ang, dist] of [[0.38, 1.45], [0.6, 1.4], [0.2, 1.6], [0.85, 1.3]] as const) {
      const dir = _v.clone().multiplyScalar(Math.cos(ang)).addScaledVector(n, Math.sin(ang)).normalize();
      const from = sh.clone().addScaledVector(dir, dist).setY(sh.y + 0.04);
      const to = sh.clone().addScaledVector(dir, dist - 0.15).setY(sh.y + 0.02);
      // Not through the listener's head.
      if (L) {
        const along = _w.copy(lh).sub(from);
        const seg = sh.clone().sub(from);
        const u = THREE.MathUtils.clamp(along.dot(seg) / seg.lengthSq(), 0, 1);
        if (from.clone().addScaledVector(seg, u).distanceTo(lh) < 0.35 && L.id !== on) continue;
      }
      if (this.ok(from, [sh])) return { from, to, look: () => _w.copy(S.head()).setY(S.head().y - 0.04), fov: 34, t: 0, dur: 3 };
    }
    // Hemmed in (a counter, a desk, a wall close behind them): any clear angle round them, nearest their front first.
    const face = this.facingOf(S.id);
    const turns = [0, 0.5, -0.5, 1, -1, 1.5, -1.5, 2, -2, 2.6, -2.6, Math.PI];
    for (const dist of [1.5, 1.2, 0.95]) {
      for (const tr of turns) {
        const a = face + tr;
        const from = new THREE.Vector3(sh.x + Math.sin(a) * dist, sh.y + 0.06, sh.z + Math.cos(a) * dist);
        const to = new THREE.Vector3(sh.x + Math.sin(a) * (dist - 0.12), sh.y + 0.04, sh.z + Math.cos(a) * (dist - 0.12));
        if (this.ok(from, [sh])) return { from, to, look: () => _w.copy(S.head()).setY(S.head().y - 0.04), fov: 36, t: 0, dur: 3 };
      }
    }
    return null;
  }

  /**
   * The shot of last resort: from behind the player, over their head, looking at whoever the scene is about (or the
   * room's middle). Only kept inside the room; never the previous shot held on the wrong person.
   */
  private safe(on: string | null): Shot | null {
    const p = this.h.player.pos();
    const S = on && on !== 'player' ? this.subject(on) : null;
    const c = this.mark('centre');
    const t = S ? S.head().clone() : c ? new THREE.Vector3(c.x, c.y + 1.3, c.z) : new THREE.Vector3(p.x, p.y + 1.4, p.z + 2);
    _v.set(t.x - p.x, 0, t.z - p.z);
    if (_v.lengthSq() < 0.01) _v.set(0, 0, 1);
    _v.normalize();
    for (const back of [1.6, 1.1, 0.7]) {
      const from = new THREE.Vector3(p.x - _v.x * back, p.y + 2.0, p.z - _v.z * back);
      if (!this.h.inside(this.def!, from)) continue;
      const to = from.clone().addScaledVector(_v, 0.15);
      return { from, to, look: () => (S ? S.head() : t), fov: 50, t: 0, dur: 3 };
    }
    return null;
  }

  /** Which way someone faces (the player: their mark's way). */
  private facingOf(id: string): number {
    if (id === 'player') return this.mark(this.def?.player ?? 'player')?.facing ?? 0;
    return this.h.person(id)?.facing ?? 0;
  }

  /** A point 2 m ahead of someone's face: where a close-up with no one else in it comes from. */
  private ahead(S: Subject): THREE.Vector3 {
    const f = this.facingOf(S.id);
    const h = S.head();
    return new THREE.Vector3(h.x + Math.sin(f) * 2, h.y, h.z + Math.cos(f) * 2);
  }

  // ------------------------------------------------------------------ time

  /** Whether the last wait was ended by a tap (the player moving on: no line plays on under the next). */
  private waitTapped = false;

  /** Waits `s` seconds of scene time; a tap ends it early when `tap`. */
  private wait(s: number, tap: boolean): Promise<void> {
    this.waitTapped = false;
    if (this.skipping) return Promise.resolve();
    return new Promise((done) => this.waits.push({ left: s, tap, done }));
  }

  /** Every frame (real seconds). Returns true while it owns the camera. */
  update(dt: number, camera: THREE.PerspectiveCamera): boolean {
    if (!this.def) {
      this.blend(dt, camera);
      return false;
    }
    if (this.holdSince >= 0 && performance.now() - this.holdSince >= HOLD * 1000) {
      this.holdSince = -1;
      this.skipEl.classList.remove('holding');
      this.skip();
    }
    const tapped = this.tapped;
    this.tapped = false;
    for (let i = this.waits.length - 1; i >= 0; i -= 1) {
      const w = this.waits[i];
      w.left -= dt;
      if (w.left <= 0 || (tapped && w.tap) || this.skipping) {
        this.waits.splice(i, 1);
        if (tapped && w.tap && w.left > 0) this.waitTapped = true;
        w.done();
      }
    }
    // The speaker's talking: the recording's loudness, or a made-up rhythm for the browser's voice.
    if (this.speaker) {
      let lv = this.h.level();
      if (this.synthetic > 0) {
        this.synthetic -= dt;
        lv = 0.45 + 0.35 * Math.sin(performance.now() / 90) * Math.sin(performance.now() / 270);
      }
      this.talkLevel = THREE.MathUtils.damp(this.talkLevel, Math.min(1, lv * 1.6), 12, dt);
      const f = (performance.now() - this.lineStart) / 1000 / Math.max(0.1, this.lineDur);
      this.speaker.direct({ talking: this.talkLevel, mood: moodAt(this.lineCues, f) });
    }
    const s = this.shot;
    if (s) {
      s.t = Math.min(s.dur, s.t + dt);
      const u = s.t / s.dur;
      const e = u * u * (3 - 2 * u);
      camera.position.lerpVectors(s.from, s.to, e);
      camera.lookAt(s.look());
      if (Math.abs(camera.fov - s.fov) > 0.01) {
        camera.fov = s.fov;
        camera.updateProjectionMatrix();
      }
    }
    return true;
  }

  /** After a scene: the scene's last view blends into the gameplay camera (which main has just placed). */
  private blend(dt: number, camera: THREE.PerspectiveCamera): void {
    const b = this.blendFrom;
    if (b.t < 0) return;
    b.t += dt;
    const k = Math.min(1, b.t / 0.9);
    const e = 1 - (1 - k) * (1 - k) * (1 - k);
    camera.position.lerpVectors(b.pos, camera.position, e);
    camera.quaternion.slerpQuaternions(b.quat, camera.quaternion, e);
    const fov = b.fov + (camera.fov - b.fov) * e;
    if (Math.abs(camera.fov - fov) > 0.01) {
      camera.fov = fov;
      camera.updateProjectionMatrix();
    }
    if (k >= 1) b.t = -1;
  }

  /** Ends now; the rest of the scene's beats leave what they would have (see instant()). */
  skip(): void {
    if (!this.def || this.skipping) return;
    this.skipping = true;
    this.h.hush();
    this.h.subtitle(null, '');
    this.h.caption(null);
    for (const w of this.waits.splice(0)) w.done();
  }

  private finish(): void {
    const def = this.def;
    if (!def) return;
    for (const off of this.lightsOff.splice(0)) off();
    this.lookCloserOff?.();
    this.lookCloserOff = null;
    for (const c of def.cast) this.h.person(c.id)?.direct(null);
    this.h.player.look(null);
    this.h.subtitle(null, '');
    this.h.caption(null);
    if (this.camera) {
      this.blendFrom.pos.copy(this.camera.position);
      this.blendFrom.quat.copy(this.camera.quaternion);
      this.blendFrom.fov = this.camera.fov;
      this.blendFrom.t = 0;
    }
    this.def = null;
    this.currentId = null;
    this.shot = null;
    this.speaker = null;
    this.skipping = false;
    this.skipEl.classList.remove('on', 'holding');
    this.h.letterbox(false);
    this.h.end();
  }
}
