// Story 2's score: the music of the night before the fest, to docs/BUILD_PLAN.md (SOUND DIRECTION). Only story 2
// makes one (main.ts); stories 1 and 3 are untouched. Everything is synthesised here, original, nothing downloaded,
// on the game's audio context (it pauses with the game), on the music bus (Settings, Audio: Music).
//
//   title (C1)   a low drone, distant thunder, and MITRA's four-note motif on a bansuri-like flute
//   act 1        missions 1-3, dusk: a tense synth pulse at 115 BPM over a madal hand-drum loop
//   act 2        missions 4-7, storm: the music thins and the rain carries it; slow pads at 90 BPM, plucked notes
//                while the player investigates (collecting, searching, reading)
//   act 3        missions 8-10: builds back up (a sixteenth pulse, the madal, a soft kick); the M10 chase is the
//                fullest mix in the game, and MITRA's motif plays in full as the gate shuts (C9)
//   interludes   light and playful: a major key, plucks bouncing, the madal light, the flute
//   ending       bright and warm: MITRA's motif in a major key, birds
//
// Layers over every act, crossfading over about 1.5 s: stealth (a searching drone within 15 m: high tremolo
// strings and a heartbeat), spotted (an alarm stinger, then percussion), chase (any Kalki or motorbike chase:
// kick, snare, hats, a galloping bass).
//
// Silence is a tool: the cutscene event `silence` (after C5, Asha's radio dying) leaves only the rain, and the
// music cuts out on Sumit's line "You were supposed to be simple." The music drops to 40 % while a line is on
// screen and during cutscenes. The sunrise clock ticks quietly under 10 minutes to spare, with a heartbeat under 5.

import type { AudioEngine } from '../audio/audio.ts';
import { Lookahead, Pending } from '../audio/lookahead.ts';

/** What story 2 is doing this frame (main.ts fills it). */
export interface StoryCue {
  /** In play (not the title, a menu or the pause screen). */
  playing: boolean;
  /** The mission running: 0-9 for M1-M10, 10 the ending; -1 none. */
  mission: number;
  /** The long wait after M9 (free roam with the Exam Section to walk to). */
  waiting: boolean;
  /** The current step's kind (talk, collect, stealth, drive, chase...). */
  step: string | null;
  /** A Kalki or motorbike chase (or a drive with a drone hunting Kalki). */
  chase: boolean;
  /** Nearest searching drone (m; Infinity: none). */
  drone: number;
  /** The drones' alarm (0..1; 1 caught). */
  alarm: number;
  /** The cutscene playing (null: none). */
  cutscene: string | null;
  /** A line of dialogue or radio is on screen. */
  talking: boolean;
  /** A mini-game interlude is on. */
  interlude: boolean;
  /** Minutes to spare on the sunrise clock (null: not shown). */
  minutes: number | null;
  /** Something else owns the music now (the go-kart race's score). */
  yield: boolean;
}

type Mood = 'off' | 'title' | 'act1' | 'act2' | 'act3' | 'interlude' | 'ending';
type Bus = 'explore' | 'stealth' | 'spotted' | 'chase' | 'flute';

const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);
/** The sequencer's lookahead (s): a quarter of a second while frames are smooth, up to 1.2 s after a hitch (lookahead.ts). */
const LOOKAHEAD_MIN = 0.25;
const LOOKAHEAD_MAX = 1.2;
/** Steps (sixteenths) a minute for each mood. */
const BPM: Record<Mood, number> = { off: 100, title: 70, act1: 115, act2: 90, act3: 118, interlude: 104, ending: 96 };

interface Chord {
  root: number;
  pad: number[];
  tones: number[];
}
const CH: Record<string, Chord> = {
  Dm: { root: 38, pad: [50, 57, 62, 65], tones: [62, 65, 69, 74] },
  Bb: { root: 34, pad: [46, 53, 58, 62], tones: [58, 62, 65, 70] },
  Gm: { root: 43, pad: [50, 55, 58, 62], tones: [62, 67, 70, 74] },
  A: { root: 45, pad: [49, 52, 57, 61], tones: [61, 64, 69, 73] },
  F: { root: 41, pad: [48, 53, 57, 60], tones: [60, 65, 69, 72] },
  C: { root: 36, pad: [48, 52, 55, 60], tones: [60, 64, 67, 72] },
  D: { root: 38, pad: [50, 54, 57, 62], tones: [62, 66, 69, 74] },
  G: { root: 43, pad: [50, 55, 59, 62], tones: [62, 67, 71, 74] },
  Bm: { root: 47, pad: [50, 54, 59, 62], tones: [59, 62, 66, 71] },
};
/** One chord a bar. */
const PROG: Record<Exclude<Mood, 'off'>, Chord[]> = {
  title: [CH.Dm, CH.Dm, CH.Bb, CH.A],
  act1: [CH.Dm, CH.Bb, CH.Gm, CH.A],
  act2: [CH.Dm, CH.Bb, CH.C, CH.Dm],
  act3: [CH.Dm, CH.Bb, CH.F, CH.A],
  interlude: [CH.D, CH.G, CH.A, CH.D],
  ending: [CH.D, CH.Bm, CH.G, CH.A],
};
/** MITRA's motif: four notes and their lengths in sixteenths (a bar). Minor through the night, major at sunrise. */
const MOTIF = { minor: [69, 72, 74, 67], major: [69, 73, 74, 66], len: [2, 2, 4, 8] };
/** The madal (two-headed hand drum) loop: per sixteenth, d = dhin (bass head), t = ta (treble), k = tak (slap). */
const MADAL = 'd.ktk.t.d.tt.kt.';

/** Step kinds that count as investigating (act 2's plucks). */
const SEARCHING = new Set(['collect', 'goto', 'read', 'riddle', 'puzzle', 'board']);

export class StoryMusic {
  private a: AudioEngine;
  private c: AudioContext;
  private built = false;
  private out!: GainNode;
  private sfxOut!: GainNode;
  private bus = {} as Record<Bus, GainNode>;
  private ahead = new Lookahead(LOOKAHEAD_MIN, LOOKAHEAD_MAX);
  /** Notes written ahead and not yet started (a new mood cancels them). */
  private q = new Pending();
  private verb!: GainNode;
  private echo!: DelayNode;
  private noiseBuf!: AudioBuffer;
  private mood: Mood = 'off';
  private next = 0;
  private step = 0;
  private stepLen = 60 / 115 / 4;
  /** Spotted: seconds the percussion keeps going; silence and the C7 cut: seconds of quiet left. */
  private spottedT = 0;
  private quietT = 0;
  private hardCut = false;
  private wasSpotted = false;
  /** The cue last seen (for the sequencer's choices). */
  private cue: StoryCue | null = null;
  /** The sunrise clock: seconds to the next tick, the tock alternating. */
  private tickIn = 0;
  private tock = false;
  private level = 0.42;
  /** A motif in full queued (C9, the gate): audio time to play it at (0: none). */
  private motifAt = 0;
  /** Each layer's target this frame (the sequencer only writes notes for a layer that is on or still fading). */
  private want: Record<Bus, number> = { explore: 0, stealth: 0, spotted: 0, chase: 0, flute: 1 };

  constructor(audio: AudioEngine) {
    this.a = audio;
    this.c = audio.ctx;
  }

  private build(): void {
    if (this.built) return;
    this.built = true;
    const c = this.c;
    const b = this.a.buses;
    this.out = c.createGain();
    this.out.gain.value = 0;
    this.out.connect(b.music);
    this.sfxOut = c.createGain();
    this.sfxOut.gain.value = 0.5;
    this.sfxOut.connect(b.sfx);
    for (const k of ['explore', 'stealth', 'spotted', 'chase', 'flute'] as Bus[]) {
      const g = c.createGain();
      g.gain.value = k === 'flute' ? 1 : 0;
      g.connect(this.out);
      this.bus[k] = g;
    }
    this.verb = c.createGain();
    this.verb.gain.value = 0.6;
    this.verb.connect(b.reverb);
    this.bus.flute.connect(this.verb);
    // A soft echo for the plucks and the flute (a dotted eighth at 100 BPM; close enough at every tempo).
    this.echo = c.createDelay(1);
    this.echo.delayTime.value = 0.45;
    const fb = c.createGain();
    fb.gain.value = 0.3;
    const dark = c.createBiquadFilter();
    dark.type = 'lowpass';
    dark.frequency.value = 1800;
    this.echo.connect(dark).connect(fb).connect(this.echo);
    const wet = c.createGain();
    wet.gain.value = 0.35;
    dark.connect(wet).connect(this.out);
    const n = c.sampleRate;
    this.noiseBuf = c.createBuffer(1, n * 2, n);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < d.length; i += 1) d[i] = Math.random() * 2 - 1;
  }

  // ---------------------------------------------------------------- what the story tells it

  /** A drone spotted the player (main's spotted()): the stinger, then percussion for a few seconds. */
  spotted(): void {
    this.spottedT = 6;
  }

  /** A beat of quiet (the cutscene event `silence`): only the rain for `seconds`. */
  silence(seconds: number): void {
    this.quietT = Math.max(this.quietT, seconds);
    this.hardCut = false;
  }

  /** The music cuts out at once (Sumit's "You were supposed to be simple."), back after `seconds`. */
  cut(seconds: number): void {
    this.quietT = Math.max(this.quietT, seconds);
    this.hardCut = true;
    if (!this.built) return;
    const t = this.c.currentTime;
    this.out.gain.cancelScheduledValues(t);
    this.out.gain.setValueAtTime(this.out.gain.value, t);
    this.out.gain.linearRampToValueAtTime(0, t + 0.04);
  }

  /** MITRA's motif in full, now (the gate shutting in C9). */
  motif(): void {
    if (this.built) this.motifAt = this.c.currentTime + 0.05;
  }

  // ---------------------------------------------------------------- each frame

  update(cue: StoryCue, rdt: number): void {
    this.cue = cue;
    const want = this.moodFor(cue);
    if (want === 'off' && this.mood === 'off' && !this.built) return;
    if (!this.a.running) return;
    this.build();
    const c = this.c;
    const now = c.currentTime;
    this.q.prune(now);
    if (want !== this.mood) {
      // A new mood: its own tempo, from a fresh downbeat a moment from now (the old mood's notes written ahead go).
      this.q.cancel(now);
      // Starting from silence: the time the music sat idle is no hitch.
      if (this.mood === 'off') this.ahead.reset();
      this.mood = want;
      this.stepLen = 60 / BPM[want] / 4;
      this.next = now + 0.06;
      this.step = 0;
    }
    const lookahead = this.ahead.at(now);
    this.spottedT = Math.max(0, this.spottedT - rdt);
    this.quietT = Math.max(0, this.quietT - rdt);
    // Layers.
    const stealth = cue.drone < 15 || cue.alarm > 0.15 ? 1 : 0;
    const spotted = this.spottedT > 0 || cue.alarm >= 0.6 ? 1 : 0;
    if (spotted && !this.wasSpotted && this.mood !== 'off') this.stinger(now + 0.02);
    this.wasSpotted = !!spotted;
    const chase = cue.chase ? 1 : 0;
    const explore = this.mood === 'off' ? 0 : (cue.waiting ? 0.6 : 1) * (spotted ? 0.45 : stealth ? 0.55 : chase ? (this.mood === 'act2' ? 0.4 : 0.7) : 1);
    const set = (k: Bus, v: number) => {
      this.want[k] = v;
      this.bus[k].gain.setTargetAtTime(v, now, 0.5);
    };
    set('explore', explore);
    set('stealth', this.mood === 'off' ? 0 : stealth * (spotted ? 0.5 : 1));
    set('spotted', this.mood === 'off' ? 0 : spotted);
    set('chase', this.mood === 'off' ? 0 : chase);
    // Master: off, quiet (silence or a cut), ducked under lines and cutscenes, or full.
    const musicLed = cue.cutscene === 'C1' || cue.cutscene === 'C9' || cue.cutscene === 'C10';
    const duck = (cue.talking || (cue.cutscene && !musicLed)) ? 0.4 : 1;
    const target = this.mood === 'off' || this.quietT > 0 ? 0 : this.level * duck;
    if (!(this.quietT > 0 && this.hardCut)) this.out.gain.setTargetAtTime(target, now, this.quietT > 0 ? 0.15 : target < this.out.gain.value ? 0.3 : 0.9);
    if (this.quietT <= 0) this.hardCut = false;
    // The gate motif.
    if (this.motifAt > 0 && this.motifAt <= now + lookahead) {
      this.fullMotif(Math.max(now + 0.02, this.motifAt));
      this.motifAt = 0;
    }
    // The sequencer.
    if (this.mood !== 'off') {
      if (this.next < now) this.next = now + 0.02;
      this.q.on = true;
      while (this.next < now + lookahead) {
        this.play(this.step, this.next);
        this.step += 1;
        this.next += this.stepLen;
      }
      this.q.on = false;
    }
    this.clock(cue, rdt, now);
  }

  private moodFor(q: StoryCue): Mood {
    if (!q.playing || q.yield) return 'off';
    if (q.cutscene === 'C1') return 'title';
    if (q.cutscene === 'C10' || q.mission === 10) return 'ending';
    if (q.interlude) return 'interlude';
    if (q.mission >= 0) return q.mission <= 2 ? 'act1' : q.mission <= 6 ? 'act2' : 'act3';
    if (q.waiting) return 'act3';
    return 'off';
  }

  /** The sunrise clock: a quiet tick every second under 10 minutes to spare, a heartbeat under 5. */
  private clock(q: StoryCue, rdt: number, now: number): void {
    const m = q.minutes;
    if (m === null || m >= 10 || !q.playing || q.mission < 0 || q.mission >= 10 || q.cutscene) {
      this.tickIn = 0;
      return;
    }
    this.tickIn -= rdt;
    if (this.tickIn > 0) return;
    this.tickIn = 1;
    this.tock = !this.tock;
    this.tick(now + 0.02, this.tock);
    if (m < 5) this.heartbeat(now + 0.02);
  }

  // ---------------------------------------------------------------- the sequencer

  private play(i: number, t: number): void {
    const mood = this.mood;
    if (mood === 'off') return;
    const pos = i % 16;
    const bar = Math.floor(i / 16);
    const prog = PROG[mood];
    const ch = prog[(mood === 'title' ? Math.floor(bar / 2) : bar) % prog.length];
    const q = this.cue;
    const madal = MADAL[pos];
    switch (mood) {
      case 'title':
        if (pos === 0 && bar % 2 === 0) {
          this.drone(t, ch.root, this.stepLen * 32);
          this.pad(t, ch, 2.5, this.stepLen * 32, 'explore', 0.7);
        }
        if (pos === 0 && bar % 4 === 1) this.motifLine(t, 'minor', 1);
        if (pos === 8 && bar % 3 === 2) this.thunder(t, 0.6);
        break;
      case 'act1':
        if (pos === 0) this.pad(t, ch, 1.2, this.stepLen * 16, 'explore', 0.5);
        if (pos % 2 === 0) this.pulse(t, ch.root + 12 + (pos % 8 === 6 ? 12 : 0), pos % 4 === 0 ? 1 : 0.7, 'explore');
        if (madal !== '.') this.madal(t, madal, 0.8, 'explore');
        if (pos === 0 && bar % 8 === 4) this.motifLine(t, 'minor', 0.6, 3);
        break;
      case 'act2':
        if (pos === 0) {
          this.pad(t, ch, 2, this.stepLen * 16, 'explore', 0.75);
          if (bar % 2 === 0) this.drone(t, ch.root, this.stepLen * 32, 0.5);
        }
        // Plucks while investigating: a few chord tones, sparse, echoed.
        if (q?.step && SEARCHING.has(q.step) && (pos === 0 || pos === 6 || pos === 10 || (pos === 13 && bar % 2 === 1))) {
          this.pluck(t, ch.tones[(pos + bar) % ch.tones.length] + (pos === 10 ? 12 : 0), 0.8, 'explore');
        }
        if (pos === 0 && bar % 8 === 6) this.motifLine(t, 'minor', 0.45, 2);
        break;
      case 'act3':
        if (pos === 0) this.pad(t, ch, 0.8, this.stepLen * 16, 'explore', 0.5);
        this.pulse(t, ch.root + 12 + (pos % 4 === 2 ? 12 : 0), pos % 4 === 0 ? 1 : 0.55, 'explore');
        if (madal !== '.') this.madal(t, madal, 0.7, 'explore');
        if (pos === 0 || pos === 8) this.kick(t, 0.55, 'explore');
        if (pos === 0 && bar % 8 === 4) this.motifLine(t, 'minor', 0.6);
        break;
      case 'interlude':
        if (pos === 0) this.pad(t, ch, 0.4, this.stepLen * 16, 'explore', 0.35);
        if (pos % 2 === 0) this.pluck(t, ch.tones[[0, 2, 1, 3, 2, 1, 3, 2][(pos / 2) % 8]] + 12, pos % 4 === 0 ? 0.9 : 0.6, 'explore');
        if (madal !== '.' && madal !== 'k') this.madal(t, madal, 0.55, 'explore');
        if (pos === 0 || pos === 8) this.bass(t, ch.root, 0.5, this.stepLen * 3, 'explore');
        if (pos === 0 && bar % 4 === 2) this.motifLine(t, 'major', 0.5);
        break;
      case 'ending':
        if (pos === 0) this.pad(t, ch, 1.5, this.stepLen * 16, 'explore', 0.8);
        if (pos === 0 && bar % 2 === 0) this.motifLine(t, 'major', 0.9);
        if (madal === 'd' || madal === 't') this.madal(t, madal, 0.45, 'explore');
        if (pos === 0) this.bass(t, ch.root, 0.6, this.stepLen * 8, 'explore');
        if (pos === 4 && Math.random() < 0.6) this.birds(t);
        break;
      default:
        break;
    }
    if (mood === 'title' || mood === 'interlude' || mood === 'ending') return;
    const live = (b: Bus) => this.want[b] > 0 || this.bus[b].gain.value > 0.004;
    // Stealth: a high tremolo over the chord and a heartbeat under it.
    if (live('stealth')) {
      if (pos === 0) this.tremolo(t, ch.tones[3] + 12, this.stepLen * 16);
      if (pos === 0 || pos === 3 || pos === 8 || pos === 11) this.kick(t, pos % 8 === 0 ? 0.6 : 0.4, 'stealth', true);
    }
    // Spotted: toms and snare, driving.
    if (live('spotted')) {
      if ('x.xx..x.x.xx..x.'[pos] === 'x') this.tom(t, pos % 4 === 0 ? 1 : 0.7, ch.root);
      if (pos === 4 || pos === 12) this.snare(t, 1.3, 'spotted');
      if (pos === 0) this.kick(t, 1, 'spotted');
    }
    // Chase: the full drive.
    const beat = pos % 4;
    if (live('chase')) {
      if (beat === 0) this.kick(t, 1, 'chase');
      if (pos === 4 || pos === 12) this.snare(t, 1, 'chase');
      this.hat(t, beat === 2 ? 1 : 0.45, 'chase');
      if (beat !== 0) this.bass(t, ch.root + (beat === 3 && pos >= 12 ? 12 : 0), beat === 2 ? 1 : 0.75, this.stepLen * 0.9, 'chase');
    }
    // The last act's chase (M10, Sumit on his motorbike) is the fullest: the motif over it every other bar.
    if (mood === 'act3' && q?.chase && pos === 0 && bar % 2 === 0) this.motifLine(t, 'minor', 0.8);
  }

  // ---------------------------------------------------------------- voices

  private env(t: number, peak: number, attack: number, end: number, dest: AudioNode): GainNode {
    const g = this.c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + end);
    g.connect(dest);
    return g;
  }

  private osc(type: OscillatorType, f: number, t: number, end: number, dest: AudioNode, detune = 0): OscillatorNode {
    const o = this.c.createOscillator();
    o.type = type;
    o.frequency.value = f;
    o.detune.value = detune;
    o.connect(dest);
    this.q.start(o, t);
    o.stop(end + 0.05);
    return o;
  }

  private noise(t: number, type: BiquadFilterType, freq: number, dur: number, v: number, dest: AudioNode, q = 0.8): void {
    const c = this.c;
    const s = c.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    s.connect(f).connect(this.env(t, v, 0.003, dur, dest));
    this.q.start(s, t, Math.random(), dur + 0.05);
  }

  /** A pad chord: detuned saws, a slow swell, a release over the next. */
  private pad(t: number, ch: Chord, attack: number, len: number, bus: Bus, v: number): void {
    const c = this.c;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = this.mood === 'act2' ? 700 : this.mood === 'ending' || this.mood === 'interlude' ? 2200 : 1100;
    const g = c.createGain();
    const lvl = 0.06 * v;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(lvl, t + attack);
    g.gain.setValueAtTime(lvl, t + Math.max(attack, len - 0.05));
    g.gain.linearRampToValueAtTime(0.0001, t + len + 1.2);
    f.connect(g).connect(this.bus[bus]);
    g.connect(this.verb);
    for (const m of ch.pad) for (const d of [-10, 10]) this.osc('sawtooth', hz(m), t, t + len + 1.3, f, d + (Math.random() - 0.5) * 4);
  }

  /** A low drone on the root and its fifth. */
  private drone(t: number, root: number, len: number, v = 1): void {
    const c = this.c;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 320;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.12 * v, t + 2);
    g.gain.setValueAtTime(0.12 * v, t + len - 0.5);
    g.gain.linearRampToValueAtTime(0.0001, t + len + 1.5);
    f.connect(g).connect(this.bus.explore);
    this.osc('sawtooth', hz(root - 12), t, t + len + 1.6, f, -6);
    this.osc('sawtooth', hz(root - 12), t, t + len + 1.6, f, 6);
    this.osc('sine', hz(root - 5), t, t + len + 1.6, f);
  }

  /** The tense synth pulse: a short, filtered pluck. */
  private pulse(t: number, midi: number, v: number, bus: Bus): void {
    const c = this.c;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 5;
    f.frequency.setValueAtTime(1400, t);
    f.frequency.exponentialRampToValueAtTime(260, t + 0.11);
    f.connect(this.env(t, 0.1 * v, 0.004, 0.14, this.bus[bus]));
    this.osc('sawtooth', hz(midi), t, t + 0.16, f, -5);
    this.osc('square', hz(midi), t, t + 0.16, f, 5);
  }

  /** The madal: dhin (bass head), ta (treble, open), tak (slap). */
  private madal(t: number, k: string, v: number, bus: Bus): void {
    const c = this.c;
    const dest = this.bus[bus];
    if (k === 'd') {
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(110, t);
      o.frequency.exponentialRampToValueAtTime(64, t + 0.18);
      o.connect(this.env(t, 0.45 * v, 0.003, 0.38, dest));
      this.q.start(o, t);
      o.stop(t + 0.42);
      this.noise(t, 'lowpass', 400, 0.05, 0.15 * v, dest);
    } else if (k === 't') {
      const g = this.env(t, 0.2 * v, 0.002, 0.16, dest);
      this.osc('sine', 330, t, t + 0.18, g);
      this.osc('sine', 518, t, t + 0.12, g);
      this.noise(t, 'bandpass', 2600, 0.03, 0.12 * v, dest, 1.2);
    } else {
      this.noise(t, 'bandpass', 1800, 0.045, 0.22 * v, dest, 1.4);
      this.osc('sine', 420, t, t + 0.05, this.env(t, 0.08 * v, 0.002, 0.05, dest));
    }
  }

  /** A plucked note (act 2's searching, the interludes), echoed. */
  private pluck(t: number, midi: number, v: number, bus: Bus): void {
    const g = this.env(t, 0.1 * v, 0.003, 0.45, this.bus[bus]);
    g.connect(this.echo);
    this.osc('triangle', hz(midi), t, t + 0.5, g);
    this.osc('sine', hz(midi + 12), t, t + 0.25, this.env(t, 0.03 * v, 0.002, 0.2, this.bus[bus]));
  }

  /** The bansuri: a breathy flute, sliding up into each note (meend), vibrato blooming as it holds. */
  private flute(t: number, midi: number, len: number, v: number): void {
    const c = this.c;
    const f = hz(midi);
    const dest = this.bus.flute;
    const g = c.createGain();
    const lvl = 0.085 * v;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(lvl, t + 0.07);
    g.gain.setValueAtTime(lvl * 0.85, t + Math.max(0.08, len - 0.05));
    g.gain.linearRampToValueAtTime(0.0001, t + len + 0.25);
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 4200;
    lp.connect(g).connect(dest);
    g.connect(this.echo);
    const vib = c.createOscillator();
    vib.frequency.value = 5.4;
    const vg = c.createGain();
    vg.gain.setValueAtTime(0, t);
    vg.gain.linearRampToValueAtTime(0, t + 0.25);
    vg.gain.linearRampToValueAtTime(14, t + 0.25 + Math.min(0.6, len));
    vib.connect(vg);
    for (const [type, mul, lv] of [['sine', 1, 1], ['triangle', 2, 0.12]] as const) {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f * mul * 0.965, t);
      o.frequency.exponentialRampToValueAtTime(f * mul, t + 0.09);
      vg.connect(o.detune);
      const og = c.createGain();
      og.gain.value = lv;
      o.connect(og).connect(lp);
      this.q.start(o, t);
      o.stop(t + len + 0.3);
    }
    this.q.start(vib, t);
    vib.stop(t + len + 0.3);
    // Breath: noise around the note, a puff at the start and a little held under it.
    const s = c.createBufferSource();
    s.buffer = this.noiseBuf;
    const bf = c.createBiquadFilter();
    bf.type = 'bandpass';
    bf.frequency.value = f * 2;
    bf.Q.value = 2.2;
    const bg = c.createGain();
    bg.gain.setValueAtTime(0.0001, t);
    bg.gain.linearRampToValueAtTime(0.05 * v, t + 0.03);
    bg.gain.linearRampToValueAtTime(0.012 * v, t + 0.15);
    bg.gain.setValueAtTime(0.012 * v, t + Math.max(0.16, len));
    bg.gain.linearRampToValueAtTime(0.0001, t + len + 0.2);
    s.connect(bf).connect(bg).connect(dest);
    this.q.start(s, t, Math.random(), len + 0.3);
  }

  /** MITRA's motif on the flute (all four notes, or the first `notes`). */
  private motifLine(t: number, key: 'minor' | 'major', v: number, notes = 4): void {
    let at = t;
    const m = MOTIF[key];
    for (let k = 0; k < notes; k += 1) {
      const len = MOTIF.len[k] * this.stepLen;
      this.flute(at, m[k], len * 0.95, v);
      at += len;
    }
  }

  /** The gate shutting (C9): the motif in full, slow and broad, over a low hit and the minor chord. */
  private fullMotif(t: number): void {
    const step = 60 / 72 / 4;
    let at = t;
    for (let k = 0; k < 4; k += 1) {
      const len = MOTIF.len[k] * step;
      this.flute(at, MOTIF.minor[k], len * 0.95, 1.2);
      at += len;
    }
    this.pad(t, CH.Dm, 0.3, step * 16, 'flute', 1.2);
    this.kick(t, 1.1, 'flute');
    this.noise(t, 'highpass', 4500, 1.8, 0.15, this.bus.flute);
  }

  /** Stealth's high strings: a sawtooth trembling at 9 Hz. */
  private tremolo(t: number, midi: number, len: number): void {
    const c = this.c;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 2400;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.035, t + 0.4);
    g.gain.setValueAtTime(0.035, t + len - 0.1);
    g.gain.linearRampToValueAtTime(0.0001, t + len + 0.3);
    const trem = c.createGain();
    trem.gain.value = 0.6;
    const lfo = c.createOscillator();
    lfo.frequency.value = 9;
    const lg = c.createGain();
    lg.gain.value = 0.4;
    lfo.connect(lg).connect(trem.gain);
    f.connect(trem).connect(g).connect(this.bus.stealth);
    this.osc('sawtooth', hz(midi), t, t + len + 0.35, f, -8);
    this.osc('sawtooth', hz(midi), t, t + len + 0.35, f, 8);
    this.q.start(lfo, t);
    lfo.stop(t + len + 0.35);
  }

  private kick(t: number, v: number, bus: Bus, soft = false): void {
    const o = this.c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(soft ? 95 : 145, t);
    o.frequency.exponentialRampToValueAtTime(soft ? 40 : 46, t + 0.12);
    o.connect(this.env(t, (soft ? 0.4 : 0.8) * v, 0.004, soft ? 0.32 : 0.28, this.bus[bus]));
    this.q.start(o, t);
    o.stop(t + 0.36);
    if (!soft) this.noise(t, 'highpass', 3500, 0.012, 0.18 * v, this.bus[bus]);
  }

  private snare(t: number, v: number, bus: Bus): void {
    this.noise(t, 'bandpass', 1900, 0.16, 0.42 * v, this.bus[bus], 0.8);
    const o = this.c.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(210, t);
    o.frequency.exponentialRampToValueAtTime(160, t + 0.07);
    o.connect(this.env(t, 0.25 * v, 0.003, 0.1, this.bus[bus]));
    this.q.start(o, t);
    o.stop(t + 0.12);
  }

  private hat(t: number, v: number, bus: Bus): void {
    this.noise(t, 'highpass', 8000, 0.035, 0.11 * v, this.bus[bus]);
  }

  private tom(t: number, v: number, root: number): void {
    const o = this.c.createOscillator();
    o.type = 'sine';
    const f = hz(root + 7);
    o.frequency.setValueAtTime(f * 1.6, t);
    o.frequency.exponentialRampToValueAtTime(f, t + 0.1);
    o.connect(this.env(t, 0.6 * v, 0.003, 0.24, this.bus.spotted));
    this.noise(t, 'lowpass', 900, 0.06, 0.2 * v, this.bus.spotted);
    this.q.start(o, t);
    o.stop(t + 0.25);
  }

  private bass(t: number, midi: number, v: number, dur: number, bus: Bus): void {
    const c = this.c;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.Q.value = 4;
    f.frequency.setValueAtTime(900, t);
    f.frequency.exponentialRampToValueAtTime(220, t + dur);
    f.connect(this.env(t, 0.22 * v, 0.005, dur + 0.06, this.bus[bus]));
    this.osc('sawtooth', hz(midi), t, t + dur + 0.1, f, -8);
    this.osc('sawtooth', hz(midi), t, t + dur + 0.1, f, 8);
    this.osc('sine', hz(midi - 12), t, t + dur + 0.1, f);
  }

  /** Spotted: a dissonant stab, a metallic ring and a low boom (straight out: it must land at once, not fade in with its layer). */
  private stinger(t: number): void {
    const c = this.c;
    const dest = this.out;
    const g = this.env(t, 0.09, 0.005, 1.4, dest);
    for (const m of [62, 63, 68, 73]) this.osc('sawtooth', hz(m), t, t + 1.5, g, (Math.random() - 0.5) * 10);
    const ring = this.env(t, 0.06, 0.002, 1.6, dest);
    for (const f of [523, 811, 1197, 1633]) this.osc('sine', f, t, t + 1.7, ring);
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(62, t);
    o.frequency.exponentialRampToValueAtTime(34, t + 0.9);
    o.connect(this.env(t, 0.5, 0.005, 1, dest));
    this.q.start(o, t);
    o.stop(t + 1.1);
    this.noise(t, 'highpass', 3000, 0.6, 0.12, dest);
  }

  /** Thunder far away (the title): a low swell of noise, rolling off. */
  private thunder(t: number, v: number): void {
    const c = this.c;
    const s = c.createBufferSource();
    s.buffer = this.noiseBuf;
    s.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 160;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.35 * v, t + 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 4.5);
    s.connect(f).connect(g).connect(this.bus.explore);
    this.q.start(s, t);
    s.stop(t + 4.6);
  }

  /** Dawn birds (the ending): a few quick chirps. */
  private birds(t: number): void {
    const n = 2 + Math.floor(Math.random() * 3);
    const base = 2600 + Math.random() * 1400;
    for (let k = 0; k < n; k += 1) {
      const at = t + k * (0.09 + Math.random() * 0.05);
      const o = this.c.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(base, at);
      o.frequency.exponentialRampToValueAtTime(base * (1.25 + Math.random() * 0.3), at + 0.05);
      o.connect(this.env(at, 0.025, 0.005, 0.07, this.bus.explore));
      this.q.start(o, at);
      o.stop(at + 0.09);
    }
  }

  /** The sunrise clock's tick (a dry wooden click; the tock a little lower). */
  private tick(t: number, tock: boolean): void {
    this.noise(t, 'bandpass', tock ? 2200 : 3000, 0.02, 0.25, this.sfxOut, 2);
    this.osc('sine', tock ? 1300 : 1800, t, t + 0.03, this.env(t, 0.08, 0.001, 0.025, this.sfxOut));
  }

  /** A heartbeat: lub, dub. */
  private heartbeat(t: number): void {
    for (const [at, v] of [[0, 0.5], [0.24, 0.35]] as const) {
      const o = this.c.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(70, t + at);
      o.frequency.exponentialRampToValueAtTime(38, t + at + 0.12);
      o.connect(this.env(t + at, v, 0.006, 0.2, this.sfxOut));
      this.q.start(o, t + at);
      o.stop(t + at + 0.24);
    }
  }
}
