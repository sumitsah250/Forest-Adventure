// The Go-Kart Grand Prix's sound beyond the engines: a moody, driving race score that follows the race, and the
// crowd along the course. All synthesised here (original, nothing downloaded), on the game's audio context, so it
// pauses with the game.
//
// The score: dark electronic racing music in D minor at 124 BPM, scheduled a quarter of a second ahead on the
// audio clock (sample-accurate, steady whatever the frame rate).
//   grid (intro)    a low pad and a heartbeat pulse under it: waiting on the line
//   countdown       a riser timed to land exactly on the green light, the hats ticking in; an impact on GO
//   racing          four-on-the-floor kick, a galloping bass ducking under it, snare, sixteenth hats and the
//                   pad; the filters open with the player's speed; an arpeggio joins when they are in the top
//                   two or boosting
//   final lap       a snare roll into it, a darker progression with a lead line over it, everything up
//   finish          a stinger (major when the player wins, minor otherwise), then a slow, moody outro under the
//                   replay and the results
//   slow motion     (jump close-ups, big crashes) and spinning out: the whole score sinks under a low-pass
//
// The crowd: a murmur of voices from the nearest group of spectators along the course, louder as the player
// comes near them, with cheers rising out of it; the existing roar as the player passes stays on top.
//
// Levels: the score on the music bus (Settings, Audio: Music), the crowd on the ambience bus.

import * as THREE from 'three';
import type { AudioEngine } from '../audio/audio.ts';
import { Lookahead, Pending } from '../audio/lookahead.ts';

export type RaceState = 'idle' | 'intro' | 'countdown' | 'racing' | 'finished' | 'replay' | 'results';

/** Where the race is and how the player is doing (Race.mood()). */
export interface RaceMood {
  state: RaceState;
  /** Seconds until the green light (intro and countdown; 0 after). */
  toGreen: number;
  lap: number;
  laps: number;
  place: number;
  field: number;
  /** The player's speed as a share of the buggy's top speed (0..1). */
  speed: number;
  boost: boolean;
  /** Spinning out after a crash (0..1). */
  hurt: number;
  /** The race's slow motion (1: none). */
  slow: number;
  /** Where the player finished (null: not yet). */
  finished: number | null;
  /** The crowd's groups along the course (world). */
  crowds: THREE.Vector3[];
}

type Section = 'off' | 'intro' | 'count' | 'race' | 'final' | 'outro';

const BPM = 124;
const STEP = 60 / BPM / 4;
/**
 * The sequencer's lookahead (s): half a second while frames are smooth, up to 1.2 s after a hitch (lookahead.ts). The
 * race's layers answer through their gains and a section change cancels what was written ahead, so writing half a
 * second ahead costs nothing in response and rides out an ordinary long frame.
 */
const LOOKAHEAD_MIN = 0.5;
const LOOKAHEAD_MAX = 1.2;
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);

/** A chord: bass root, pad voicing and arpeggio notes (MIDI). */
interface Chord {
  root: number;
  pad: number[];
  arp: number[];
  /** The lead's two notes over it (final lap), half a bar each. */
  lead: [number, number];
}
const C: Record<string, Chord> = {
  Dm: { root: 38, pad: [50, 57, 62, 65], arp: [62, 65, 69, 74], lead: [69, 65] },
  Bb: { root: 34, pad: [46, 53, 58, 62], arp: [58, 62, 65, 70], lead: [65, 62] },
  F: { root: 41, pad: [48, 53, 57, 60], arp: [60, 65, 69, 72], lead: [69, 72] },
  C: { root: 36, pad: [48, 52, 55, 60], arp: [60, 64, 67, 72], lead: [67, 64] },
  Gm: { root: 43, pad: [50, 55, 58, 62], arp: [62, 67, 70, 74], lead: [67, 70] },
  A: { root: 45, pad: [49, 52, 57, 61], arp: [61, 64, 69, 73], lead: [69, 73] },
  Dmaj: { root: 38, pad: [50, 54, 57, 62, 66], arp: [62, 66, 69, 74], lead: [74, 74] },
};
/** One chord a bar. */
const PROG: Record<Exclude<Section, 'off'>, Chord[]> = {
  intro: [C.Dm, C.Dm, C.Bb, C.A],
  count: [C.Dm, C.Bb, C.Gm, C.A],
  race: [C.Dm, C.Bb, C.F, C.C],
  final: [C.Dm, C.Bb, C.Gm, C.A],
  outro: [C.Dm, C.Bb, C.Gm, C.Dm],
};
/** Layer levels for each section (0..1); the arpeggio in a race also follows place and boost. */
const MIX: Record<Section, { pad: number; bass: number; drums: number; hats: number; arp: number; lead: number; pulse: number }> = {
  off: { pad: 0, bass: 0, drums: 0, hats: 0, arp: 0, lead: 0, pulse: 0 },
  intro: { pad: 0.85, bass: 0.45, drums: 0, hats: 0, arp: 0, lead: 0, pulse: 1 },
  // (The drums layer carries only the riser before the green light.)
  count: { pad: 0.9, bass: 0.6, drums: 1, hats: 0.55, arp: 0.35, lead: 0, pulse: 1 },
  race: { pad: 0.5, bass: 1, drums: 1, hats: 0.75, arp: 0.25, lead: 0, pulse: 0 },
  final: { pad: 0.6, bass: 1, drums: 1, hats: 0.9, arp: 0.8, lead: 0.75, pulse: 0 },
  outro: { pad: 0.95, bass: 0.35, drums: 0, hats: 0.15, arp: 0.35, lead: 0, pulse: 0 },
};
type Layer = keyof (typeof MIX)['off'];

export class RaceMusic {
  private a: AudioEngine;
  private c: AudioContext;
  private built = false;
  private out!: GainNode;
  /** Slow motion and spin-outs: everything through this low-pass. */
  private tone!: BiquadFilterNode;
  private g = {} as Record<Layer, GainNode>;
  /** The kick's sidechain: the bass and pad dip under every kick. */
  private duckBus!: GainNode;
  private bassFilter!: BiquadFilterNode;
  private padFilter!: BiquadFilterNode;
  private arpDelay!: DelayNode;
  private verb!: GainNode;
  private noiseBuf!: AudioBuffer;
  private pinkBuf!: AudioBuffer;
  private section: Section = 'off';
  /** The next sixteenth to schedule: its audio time and its index from the section's (or the green light's) start. */
  private next = 0;
  private step = 0;
  private ahead = new Lookahead(LOOKAHEAD_MIN, LOOKAHEAD_MAX);
  /** Notes written ahead and not yet started (the green light and the finish cancel them). */
  private q = new Pending();
  private offFor = 0;
  /** A snare roll into the final lap: the step it starts on (-1: none). */
  private rollFrom = -1;
  private stung = false;
  /** Crowd: the voices, the point they come from, and the next cheer out of the murmur. */
  private crowd: { panner: PannerNode; gain: GainNode; murmur: GainNode; chatter: GainNode; srcs: AudioBufferSourceNode[]; at: THREE.Vector3; cheerIn: number } | null = null;

  constructor(audio: AudioEngine) {
    this.a = audio;
    this.c = audio.ctx;
  }

  private build(): void {
    if (this.built) return;
    this.built = true;
    const c = this.c;
    const buses = this.a.buses;
    this.out = c.createGain();
    this.out.gain.value = 0;
    this.tone = c.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.frequency.value = 18000;
    this.tone.Q.value = 0.9;
    this.tone.connect(this.out).connect(buses.music);
    this.duckBus = c.createGain();
    this.duckBus.connect(this.tone);
    for (const k of Object.keys(MIX.off) as Layer[]) {
      const g = c.createGain();
      g.gain.value = 0;
      this.g[k] = g;
    }
    // Bass and pad dip under the kick; drums, hats, arpeggio and lead go straight to the tone filter.
    this.bassFilter = c.createBiquadFilter();
    this.bassFilter.type = 'lowpass';
    this.bassFilter.frequency.value = 300;
    this.bassFilter.Q.value = 6;
    this.g.bass.connect(this.bassFilter).connect(this.duckBus);
    this.padFilter = c.createBiquadFilter();
    this.padFilter.type = 'lowpass';
    this.padFilter.frequency.value = 900;
    this.padFilter.Q.value = 0.7;
    this.g.pad.connect(this.padFilter).connect(this.duckBus);
    for (const k of ['drums', 'hats', 'lead', 'pulse'] as const) this.g[k].connect(this.tone);
    // The arpeggio through a dotted-eighth echo, darkened each repeat.
    this.arpDelay = c.createDelay(1);
    this.arpDelay.delayTime.value = STEP * 3;
    const fb = c.createGain();
    fb.gain.value = 0.38;
    const dark = c.createBiquadFilter();
    dark.type = 'lowpass';
    dark.frequency.value = 2200;
    this.g.arp.connect(this.tone);
    this.g.arp.connect(this.arpDelay).connect(dark).connect(fb).connect(this.arpDelay);
    const wet = c.createGain();
    wet.gain.value = 0.5;
    dark.connect(wet).connect(this.tone);
    // A little of the game's reverb on the snare, pad and lead.
    this.verb = c.createGain();
    this.verb.gain.value = 0.5;
    this.verb.connect(buses.reverb);
    this.g.pad.connect(this.verb);
    this.g.lead.connect(this.verb);
    // Noise for the hats, snare, riser and crowd.
    const n = c.sampleRate;
    this.noiseBuf = c.createBuffer(1, n, n);
    const d = this.noiseBuf.getChannelData(0);
    for (let i = 0; i < n; i += 1) d[i] = Math.random() * 2 - 1;
    this.pinkBuf = c.createBuffer(1, n * 4, n);
    const p = this.pinkBuf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
    for (let i = 0; i < p.length; i += 1) {
      const w = Math.random() * 2 - 1;
      b0 = 0.99886 * b0 + w * 0.0555179;
      b1 = 0.99332 * b1 + w * 0.0750759;
      b2 = 0.969 * b2 + w * 0.153852;
      b3 = 0.8665 * b3 + w * 0.3104856;
      b4 = 0.55 * b4 + w * 0.5329522;
      b5 = -0.7616 * b5 - w * 0.016898;
      p[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
      b6 = w * 0.115926;
    }
  }

  /** The score's level (the player's music setting is on the bus; this is the race's own place in the mix). */
  private level = 0.55;

  /** Each frame: follow the race (`mood`, null when there is none) from where the camera (`listener`) is. */
  update(mood: RaceMood | null, rdt: number): void {
    const want: Section = !mood || mood.state === 'idle' ? 'off'
      : mood.state === 'intro' ? 'intro'
        : mood.state === 'countdown' ? 'count'
          : mood.state === 'racing' ? (mood.lap >= mood.laps ? 'final' : 'race')
            : 'outro';
    if (want === 'off' && this.section === 'off' && !this.crowd) return;
    if (!this.a.running) return;
    this.build();
    const c = this.c;
    const now = c.currentTime;
    if (want !== this.section) this.enter(want, mood, now);
    if (this.section === 'off') {
      this.offFor += rdt;
      this.crowdUpdate(null, rdt);
      // Faded out: the crowd's voices stop (nothing runs between races).
      if (this.offFor > 3 && this.crowd) {
        for (const src of this.crowd.srcs) src.stop();
        this.crowd.gain.disconnect();
        this.crowd = null;
      }
      return;
    }
    this.offFor = 0;
    // Layer levels, filters and the slow-motion low-pass, eased.
    const m = MIX[this.section];
    const speed = mood?.speed ?? 0;
    const boost = mood?.boost ? 1 : 0;
    for (const k of Object.keys(m) as Layer[]) {
      let v = m[k];
      if (k === 'arp' && this.section === 'race' && mood) v = mood.place <= 2 || mood.boost ? 0.7 : v;
      this.g[k].gain.setTargetAtTime(v, now, 0.35);
    }
    const racing = this.section === 'race' || this.section === 'final';
    this.bassFilter.frequency.setTargetAtTime(racing ? 220 + 1500 * speed + 900 * boost : 180, now, 0.12);
    this.padFilter.frequency.setTargetAtTime(racing ? 600 + 2600 * speed + 1200 * boost : this.section === 'outro' ? 1100 : 700, now, 0.3);
    const slow = mood ? mood.slow < 0.9 : false;
    const hurt = mood?.hurt ?? 0;
    this.tone.frequency.setTargetAtTime(slow ? 420 : hurt > 0 ? 1100 : 18000, now, slow || hurt > 0 ? 0.08 : 0.5);
    this.out.gain.setTargetAtTime(this.level * (slow ? 0.75 : 1), now, 0.4);
    // Schedule what falls within the lookahead.
    const lookahead = this.ahead.at(now);
    this.q.prune(now);
    if (this.next < now) this.next = now + 0.02;
    this.q.on = true;
    while (this.next < now + lookahead) {
      this.play(this.step, this.next);
      this.step += 1;
      this.next += STEP;
    }
    this.q.on = false;
    this.crowdUpdate(mood, rdt);
  }

  private enter(s: Section, mood: RaceMood | null, now: number): void {
    const prev = this.section;
    this.section = s;
    if (s === 'off') {
      this.out.gain.setTargetAtTime(0, now, 0.8);
      return;
    }
    if (prev === 'off') {
      this.next = now + 0.05;
      this.step = 0;
      this.stung = false;
      this.ahead.reset();
    }
    if (s === 'count' && mood) {
      // The riser lands on the green light: the race's groove starts there, on a downbeat.
      this.riser(now, Math.max(0.5, mood.toGreen));
    }
    if (s === 'race' && (prev === 'count' || prev === 'intro' || prev === 'off')) {
      // The count's notes written ahead go: the groove starts clean on the impact.
      this.q.cancel(now);
      this.next = now + 0.01;
      this.step = 0;
      this.impact(this.next);
    }
    if (s === 'final' && prev === 'race') {
      // A bar-long snare roll from the next sixteenth, then the final lap's progression from a fresh downbeat.
      this.rollFrom = this.step;
    }
    if (s === 'outro' && !this.stung) {
      this.stung = true;
      this.q.cancel(now);
      this.stinger(now + 0.02, mood?.finished === 1);
      this.step = 0;
      this.next = now + 1.6;
    }
  }

  // ---------------------------------------------------------------- the sequencer

  private chordAt(step: number): Chord {
    const s = this.section === 'off' ? 'intro' : this.section;
    const prog = PROG[s];
    return prog[Math.floor(step / 16) % prog.length];
  }

  /** Everything on the sixteenth `i` (from the section's start) at audio time `t`. */
  private play(i: number, t: number): void {
    const s = this.section;
    const pos = i % 16;
    const beat = pos % 4;
    // The outro's chords last two bars.
    const ch = s === 'outro' ? this.chordAt(Math.floor(i / 2)) : this.chordAt(i);
    if (pos === 0 && (s !== 'outro' || (i / 16) % 2 === 0)) this.pad(t, ch, s === 'race' || s === 'final' ? 0.25 : 0.9, s === 'outro' ? STEP * 32 : STEP * 16);
    if (s === 'intro' || s === 'count') {
      // Heartbeat on beats 1 and the sixteenth before 2; an offbeat bass pulse; hats ticking in as the count runs.
      if (pos === 0 || pos === 3 || pos === 8 || pos === 11) this.kick(t, pos === 0 || pos === 8 ? 0.55 : 0.35, 'pulse');
      if (beat === 2) this.bass(t, ch.root, 0.7, 0.18);
      if (s === 'count') this.hat(t, beat === 2 ? 0.7 : 0.3, false);
      if (s === 'count' && beat === 0) this.arp(t, ch.arp[(i / 4) % ch.arp.length | 0], 0.5);
      return;
    }
    if (s === 'outro') {
      if (pos % 8 === 4) this.bass(t, ch.root, 0.6, 0.6);
      if (beat === 2) this.hat(t, 0.25, false);
      if (pos % 4 === 0) this.arp(t, ch.arp[(i / 4) % ch.arp.length | 0] + 12, 0.35);
      return;
    }
    // Racing (and the final lap): the full groove.
    const rolling = this.rollFrom >= 0 && i >= this.rollFrom && i < this.rollFrom + 16;
    if (beat === 0 && !(rolling && pos >= 12)) this.kick(t, 1, 'drums');
    if (rolling) {
      // The roll: sixteenths, swelling, then a crash on the downbeat after.
      const k = (i - this.rollFrom) / 16;
      this.snare(t, 0.25 + 0.75 * k);
      if (i === this.rollFrom + 15) {
        this.rollFrom = -1;
        this.crash(t + STEP, 0.9);
        // The sequencer adds one after this: the next sixteenth is a downbeat, the progression's first bar.
        this.step = -1;
      }
    } else if (pos === 4 || pos === 12) this.snare(t, 1);
    else if (s === 'final' && pos === 15 && Math.random() < 0.5) this.snare(t, 0.3);
    // Galloping bass: the three sixteenths after each kick, the last an octave up on beats 2 and 4.
    if (beat !== 0) this.bass(t, ch.root + (beat === 3 && (pos >= 4 && pos < 8 || pos >= 12) ? 12 : 0), beat === 2 ? 1 : 0.8, STEP * 0.9);
    // Hats: every sixteenth, the offbeat eighths accented, an open one before the bar's end.
    this.hat(t, beat === 2 ? 1 : 0.45, pos === 14);
    // Arpeggio: up and down the chord, an octave higher every other bar.
    const up = [0, 1, 2, 3, 2, 1, 2, 3];
    const note = ch.arp[up[pos % 8]] + ((Math.floor(i / 16) % 2) * 12);
    this.arp(t, note, pos % 2 === 0 ? 0.9 : 0.6);
    // Lead (final lap): two long notes a bar.
    if (s === 'final' && (pos === 0 || pos === 8)) this.lead(t, ch.lead[pos === 0 ? 0 : 1], STEP * 8);
    if (pos === 0 && Math.floor(i / 16) % 8 === 0 && i > 0) this.crash(t, 0.5);
  }

  // ---------------------------------------------------------------- voices

  private kick(t: number, v: number, layer: 'drums' | 'pulse'): void {
    const c = this.c;
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(layer === 'pulse' ? 110 : 150, t);
    o.frequency.exponentialRampToValueAtTime(layer === 'pulse' ? 38 : 46, t + 0.12);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(v, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (layer === 'pulse' ? 0.38 : 0.3));
    o.connect(g).connect(this.g[layer]);
    this.q.start(o, t);
    o.stop(t + 0.42);
    if (layer === 'drums') {
      this.noise(t, 'highpass', 3500, 0.012, 0.25 * v, this.g.drums);
      // The sidechain: bass and pad dip under the kick and swell back.
      const d = this.duckBus.gain;
      d.cancelScheduledValues(t);
      d.setValueAtTime(0.35, t);
      d.linearRampToValueAtTime(1, t + 0.17);
    }
  }

  private snare(t: number, v: number): void {
    this.noise(t, 'bandpass', 1900, 0.17, 0.55 * v, this.g.drums, 0.8);
    this.noise(t, 'highpass', 5000, 0.09, 0.25 * v, this.g.drums);
    const c = this.c;
    const o = c.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(220, t);
    o.frequency.exponentialRampToValueAtTime(160, t + 0.07);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35 * v, t + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
    o.connect(g).connect(this.g.drums);
    g.connect(this.verb);
    this.q.start(o, t);
    o.stop(t + 0.12);
  }

  private hat(t: number, v: number, open: boolean): void {
    this.noise(t, 'highpass', open ? 6500 : 8000, open ? 0.26 : 0.035, (open ? 0.18 : 0.14) * v, this.g.hats);
  }

  private crash(t: number, v: number): void {
    this.noise(t, 'highpass', 4200, 1.6, 0.28 * v, this.g.drums);
    this.noise(t, 'bandpass', 7000, 1.1, 0.12 * v, this.g.drums, 0.5);
  }

  /** A burst of filtered noise: hats, snare, crash. */
  private noise(t: number, type: BiquadFilterType, freq: number, dur: number, v: number, dest: AudioNode, q = 0.7): void {
    const c = this.c;
    const s = c.createBufferSource();
    s.buffer = this.noiseBuf;
    const f = c.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v), t + 0.002);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(dest);
    this.q.start(s, t, Math.random() * 0.5, dur + 0.05);
  }

  /** A bass note: two detuned saws and a sub, plucked through the bass filter (which follows the speed). */
  private bass(t: number, midi: number, v: number, dur: number): void {
    const c = this.c;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.32 * v, t + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + 0.08);
    g.connect(this.g.bass);
    const f = hz(midi);
    for (const [type, mul, det, lvl] of [['sawtooth', 1, -9, 0.5], ['sawtooth', 1, 9, 0.5], ['sine', 0.5, 0, 0.9]] as const) {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = f * mul;
      o.detune.value = det;
      const og = c.createGain();
      og.gain.value = lvl;
      o.connect(og).connect(g);
      this.q.start(o, t);
      o.stop(t + dur + 0.12);
    }
  }

  /** A pad chord: two detuned saws a note, swelling over `attack` s, held `len` s, a long release over the next. */
  private pad(t: number, ch: Chord, attack: number, len: number): void {
    const c = this.c;
    const g = c.createGain();
    const lvl = 0.09;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(lvl, t + attack);
    g.gain.setValueAtTime(lvl, t + len - 0.05);
    g.gain.linearRampToValueAtTime(0.0001, t + len + 0.9);
    g.connect(this.g.pad);
    for (const m of ch.pad) {
      for (const det of [-11, 11]) {
        const o = c.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = hz(m);
        o.detune.value = det + (Math.random() - 0.5) * 4;
        o.connect(g);
        this.q.start(o, t);
        o.stop(t + len + 1);
      }
    }
  }

  /** An arpeggio note: a square pluck, echoed. */
  private arp(t: number, midi: number, v: number): void {
    const c = this.c;
    const o = c.createOscillator();
    o.type = 'square';
    o.frequency.value = hz(midi);
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(3200, t);
    f.frequency.exponentialRampToValueAtTime(700, t + 0.12);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.07 * v, t + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    o.connect(f).connect(g).connect(this.g.arp);
    this.q.start(o, t);
    o.stop(t + 0.2);
  }

  /** A lead note (final lap): detuned saws with a slow vibrato, long. */
  private lead(t: number, midi: number, len: number): void {
    const c = this.c;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.075, t + 0.06);
    g.gain.setValueAtTime(0.075, t + len - 0.05);
    g.gain.linearRampToValueAtTime(0.0001, t + len + 0.25);
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.value = 2600;
    f.connect(g).connect(this.g.lead);
    const vib = c.createOscillator();
    vib.frequency.value = 5.2;
    const vg = c.createGain();
    vg.gain.value = 9;
    vib.connect(vg);
    for (const det of [-7, 7]) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = hz(midi);
      o.detune.value = det;
      vg.connect(o.detune);
      o.connect(f);
      this.q.start(o, t);
      o.stop(t + len + 0.3);
    }
    this.q.start(vib, t);
    vib.stop(t + len + 0.3);
  }

  /** The countdown's riser: noise sweeping up and a rising tone, `len` s, peaking as the light goes green. */
  private riser(t: number, len: number): void {
    const c = this.c;
    const s = c.createBufferSource();
    s.buffer = this.noiseBuf;
    s.loop = true;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.4;
    f.frequency.setValueAtTime(300, t);
    f.frequency.exponentialRampToValueAtTime(7000, t + len);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.22, t + len);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.08);
    s.connect(f).connect(g).connect(this.g.drums);
    this.q.start(s, t);
    s.stop(t + len + 0.1);
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(hz(38), t);
    o.frequency.exponentialRampToValueAtTime(hz(62), t + len);
    const of = c.createBiquadFilter();
    of.type = 'lowpass';
    of.frequency.setValueAtTime(300, t);
    of.frequency.exponentialRampToValueAtTime(3000, t + len);
    const og = c.createGain();
    og.gain.setValueAtTime(0.0001, t);
    og.gain.exponentialRampToValueAtTime(0.08, t + len);
    og.gain.exponentialRampToValueAtTime(0.0001, t + len + 0.05);
    o.connect(of).connect(og).connect(this.g.drums);
    this.q.start(o, t);
    o.stop(t + len + 0.1);
  }

  /** GO: a big kick, a sub drop and a crash. */
  private impact(t: number): void {
    this.kick(t, 1, 'drums');
    this.crash(t, 1);
    const c = this.c;
    const o = c.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(70, t);
    o.frequency.exponentialRampToValueAtTime(30, t + 1.1);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.35, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
    o.connect(g).connect(this.g.drums);
    this.q.start(o, t);
    o.stop(t + 1.3);
  }

  /** The finish: a big chord (major for a win), a crash, and a falling sub for anything else. */
  private stinger(t: number, won: boolean): void {
    const c = this.c;
    const ch = won ? C.Dmaj : C.Dm;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.16, t + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
    const f = c.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(5000, t);
    f.frequency.exponentialRampToValueAtTime(800, t + 3);
    f.connect(g).connect(this.tone);
    g.connect(this.verb);
    for (const m of [...ch.pad, ch.root, ch.root + 12]) {
      for (const det of [-9, 9]) {
        const o = c.createOscillator();
        o.type = 'sawtooth';
        o.frequency.value = hz(m);
        o.detune.value = det;
        o.connect(f);
        this.q.start(o, t);
        o.stop(t + 3.3);
      }
    }
    this.crash(t, 1);
    this.kick(t, 1.2, 'drums');
    if (!won) {
      const o = c.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(hz(38), t);
      o.frequency.exponentialRampToValueAtTime(hz(26), t + 2.5);
      const sg = c.createGain();
      sg.gain.setValueAtTime(0.0001, t);
      sg.gain.exponentialRampToValueAtTime(0.3, t + 0.05);
      sg.gain.exponentialRampToValueAtTime(0.0001, t + 2.6);
      o.connect(sg).connect(this.tone);
      this.q.start(o, t);
      o.stop(t + 2.7);
    }
  }

  // ---------------------------------------------------------------- the crowd

  private crowdUpdate(mood: RaceMood | null, rdt: number): void {
    const c = this.c;
    const now = c.currentTime;
    const on = !!mood && mood.state !== 'idle' && mood.crowds.length > 0;
    if (!on && !this.crowd) return;
    if (!this.crowd) {
      const buses = this.a.buses;
      const panner = c.createPanner();
      panner.panningModel = 'equalpower';
      panner.distanceModel = 'inverse';
      panner.refDistance = 10;
      panner.rolloffFactor = 1.1;
      const gain = c.createGain();
      gain.gain.value = 0;
      gain.connect(panner).connect(buses.amb);
      const srcs: AudioBufferSourceNode[] = [];
      const voices = (freq: number, q: number, lvl: number, rate: number) => {
        const s = c.createBufferSource();
        srcs.push(s);
        s.buffer = this.pinkBuf;
        s.loop = true;
        s.playbackRate.value = rate;
        const f = c.createBiquadFilter();
        f.type = 'bandpass';
        f.frequency.value = freq;
        f.Q.value = q;
        const g = c.createGain();
        g.gain.value = lvl;
        s.connect(f).connect(g).connect(gain);
        this.q.start(s, now, Math.random() * 3);
        return g;
      };
      // A low murmur of many voices, and brighter chatter over it.
      const murmur = voices(520, 0.9, 0.9, 0.97);
      const chatter = voices(1500, 1.6, 0.35, 1.03);
      this.crowd = { panner, gain, murmur, chatter, srcs, at: new THREE.Vector3(), cheerIn: 2 };
    }
    const cr = this.crowd;
    if (!on || !mood) {
      cr.gain.gain.setTargetAtTime(0, now, 0.8);
      return;
    }
    // From the nearest group to the listener (eased, so switching groups doesn't jump).
    const l = this.a.listener;
    let best = mood.crowds[0];
    let bd = Infinity;
    for (const g of mood.crowds) {
      const d = g.distanceToSquared(l);
      if (d < bd) {
        bd = d;
        best = g;
      }
    }
    if (cr.at.lengthSq() === 0) cr.at.copy(best);
    else cr.at.lerp(best, 1 - Math.exp(-2 * rdt));
    const pn = cr.panner;
    if (pn.positionX) {
      pn.positionX.setTargetAtTime(cr.at.x, now, 0.1);
      pn.positionY.setTargetAtTime(cr.at.y + 1.5, now, 0.1);
      pn.positionZ.setTargetAtTime(cr.at.z, now, 0.1);
    } else pn.setPosition(cr.at.x, cr.at.y + 1.5, cr.at.z);
    // Restless on the grid, loud through the race, a roar at the finish that settles over the results.
    const st = mood.state;
    const level = st === 'intro' ? 0.7 : st === 'countdown' ? 0.85 : st === 'racing' ? 1 : st === 'finished' ? 1.4 : 0.75;
    cr.gain.gain.setTargetAtTime(level * 0.5, now, 0.6);
    cr.murmur.gain.setTargetAtTime(0.75 + 0.25 * Math.sin(now * 0.37) * Math.sin(now * 0.13), now, 0.5);
    cr.chatter.gain.setTargetAtTime(0.28 + 0.12 * Math.sin(now * 0.71 + 1), now, 0.5);
    // Cheers rising out of the murmur now and then (more often in the race, a wave at the finish).
    cr.cheerIn -= rdt;
    if (cr.cheerIn <= 0) {
      cr.cheerIn = st === 'racing' ? 2.5 + Math.random() * 4 : st === 'finished' ? 0.6 + Math.random() * 0.6 : 5 + Math.random() * 6;
      this.cheer(now, st === 'finished' ? 1 : 0.6 + Math.random() * 0.4);
    }
  }

  /** A swell of voices out of the murmur (whoops and a rise in level). */
  private cheer(t: number, v: number): void {
    const cr = this.crowd;
    if (!cr) return;
    const c = this.c;
    const len = 1.2 + Math.random() * 1.2;
    const s = c.createBufferSource();
    s.buffer = this.pinkBuf;
    s.playbackRate.value = 1.1 + Math.random() * 0.2;
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 1.1;
    f.frequency.setValueAtTime(900, t);
    f.frequency.linearRampToValueAtTime(1700 + Math.random() * 600, t + len * 0.3);
    f.frequency.linearRampToValueAtTime(1100, t + len);
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.9 * v, t + len * 0.25);
    g.gain.linearRampToValueAtTime(0.0001, t + len);
    s.connect(f).connect(g).connect(cr.gain);
    this.q.start(s, t, Math.random() * 2, len + 0.1);
    // A few whoops: short rising whistles of voice inside the swell.
    for (let i = 0; i < 3; i += 1) {
      const wt = t + Math.random() * len * 0.6;
      const o = c.createOscillator();
      o.type = 'triangle';
      const f0 = 500 + Math.random() * 300;
      o.frequency.setValueAtTime(f0, wt);
      o.frequency.exponentialRampToValueAtTime(f0 * (1.5 + Math.random() * 0.5), wt + 0.25);
      const og = c.createGain();
      og.gain.setValueAtTime(0.0001, wt);
      og.gain.exponentialRampToValueAtTime(0.05 * v, wt + 0.05);
      og.gain.exponentialRampToValueAtTime(0.0001, wt + 0.35);
      const bf = c.createBiquadFilter();
      bf.type = 'bandpass';
      bf.frequency.value = f0 * 1.4;
      bf.Q.value = 2;
      o.connect(bf).connect(og).connect(cr.gain);
      this.q.start(o, wt);
      o.stop(wt + 0.4);
    }
  }
}
