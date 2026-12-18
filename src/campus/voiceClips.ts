// Story 2's recorded lines: every character in an ElevenLabs voice of their own (scripts/voice-lines.mjs lists who
// sounds like whom; scripts/voice-cut.mjs cuts the takes into one file a line). A line is found by its speaker and
// its wording as written (voiceKey.ts), so a line reworded since it was recorded has no file, and the browser's
// voice (voice.ts) reads it instead.
//
// Lines play through the game's audio context, so pausing the game (which suspends it) pauses them too. Radio calls
// go through a handset's narrow band, MITRA through the campus speakers; people in front of you are heard as they are.

import { voiceKey } from './voiceKey.ts';

export type ClipKind = 'talk' | 'radio' | 'mitra';

const BASE = `${import.meta.env.BASE_URL}assets/audio/voices/v2/`;
/** Decoded lines kept in memory (a conversation and the next one). */
const KEEP = 24;
/**
 * Every line is played at one speaking level: its voiced 20 ms frames' RMS brought to this (dBFS, the median of the
 * recordings cut by scripts/voice-cut.mjs), at most LEVEL_MAX dB either way. The cut takes are already near it; lines
 * recorded one take a line (no ffmpeg to hand: 6.9 dB loud to 10.3 dB quiet) are matched here instead.
 * scripts/voice-level.mjs measures the same thing.
 */
const LEVEL_DB = -16.5;
/** Up to 13 dB: eleven_v4's acted takes (the voice test) came out 2 to 13 dB under the cut takes. */
const LEVEL_MAX = 13;
/** Lines within this of LEVEL_DB play as recorded (the cut takes, measured 2026-12-17, sit within it). */
const LEVEL_SKIP = 3;

/** The gain that brings a line to LEVEL_DB while someone speaks (1 when it is close already). */
function speechGain(buf: AudioBuffer): number {
  const d = buf.getChannelData(0);
  const n = Math.max(1, Math.floor(buf.sampleRate * 0.02));
  let peak = 0;
  const frames: number[] = [];
  for (let i = 0; i + n <= d.length; i += n) {
    let s = 0;
    for (let j = i; j < i + n; j += 2) s += d[j] * d[j];
    const ms = s / (n / 2);
    frames.push(ms);
    if (ms > peak) peak = ms;
  }
  let sum = 0;
  let count = 0;
  for (const f of frames) {
    if (f > peak * 0.02) {
      sum += f;
      count += 1;
    }
  }
  if (!count) return 1;
  const db = 10 * Math.log10(sum / count + 1e-12);
  const diff = LEVEL_DB - db;
  if (Math.abs(diff) < LEVEL_SKIP) return 1;
  return 10 ** (Math.max(-LEVEL_MAX, Math.min(LEVEL_MAX, diff)) / 20);
}

export class VoiceClips {
  private readonly ctx: AudioContext;
  private readonly volume: () => number;
  /** Recorded lines by speaker (manifest.json); null until it has loaded. */
  private keys: Map<string, Set<string>> | null = null;
  private readonly buffers = new Map<string, Promise<AudioBuffer | null>>();
  private readonly out: GainNode;
  private readonly chains: Record<ClipKind, AudioNode>;
  private current: { src: AudioBufferSourceNode; gain: GainNode } | null = null;
  /** Lines cut into by the one playing now, finishing under it. */
  private tail = new Set<{ src: AudioBufferSourceNode; gain: GainNode }>();
  /** Each decoded line's loudness match (speechGain). */
  private gains = new WeakMap<AudioBuffer, number>();
  /** The loudness of the line being said (scenes.ts moves the speaker's head and hands with it). */
  private analyser: AnalyserNode;
  private levelBuf: Float32Array<ArrayBuffer>;
  /** Bumped by every play and stop: a line still loading when another starts is dropped. */
  private token = 0;

  /** `volume`: 0..1 (0: off). */
  constructor(ctx: AudioContext, volume: () => number) {
    this.ctx = ctx;
    this.volume = volume;
    this.out = ctx.createGain();
    // A peak limiter only: lines brought up by the loudness match (speechGain) never clip; below -2 dBFS it does nothing.
    const limit = ctx.createDynamicsCompressor();
    limit.threshold.value = -2;
    limit.knee.value = 0;
    limit.ratio.value = 20;
    limit.attack.value = 0.002;
    limit.release.value = 0.12;
    this.out.connect(limit).connect(ctx.destination);
    // The handset: telephone band, a little grit.
    const hp = ctx.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 320;
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 3400;
    const grit = ctx.createWaveShaper();
    grit.curve = softClip(2.2);
    const radioLevel = ctx.createGain();
    radioLevel.gain.value = 0.9;
    hp.connect(lp).connect(grit).connect(radioLevel).connect(this.out);
    // The campus speakers: lighter on the low end, a little forward.
    const spk = ctx.createBiquadFilter();
    spk.type = 'highpass';
    spk.frequency.value = 170;
    const presence = ctx.createBiquadFilter();
    presence.type = 'peaking';
    presence.frequency.value = 2800;
    presence.gain.value = 3;
    spk.connect(presence).connect(this.out);
    this.chains = { talk: this.out, radio: hp, mitra: spk };
    this.analyser = ctx.createAnalyser();
    this.analyser.fftSize = 512;
    this.levelBuf = new Float32Array(this.analyser.fftSize);
    this.out.connect(this.analyser);
    fetch(`${BASE}manifest.json`)
      .then((r) => (r.ok ? r.json() : {}))
      .then((m: Record<string, string[]>) => {
        this.keys = new Map(Object.entries(m).map(([who, k]) => [who, new Set(k)]));
      })
      .catch(() => {
        this.keys = new Map();
      });
  }

  /** There is a recording of `text` (as written) by `who`. */
  has(who: string, text: string): boolean {
    return !!this.keys?.get(who)?.has(voiceKey(who, text));
  }

  /** Starts loading the lines of a conversation that is about to be shown, so each plays at once. */
  prepare(who: string, texts: string[]): void {
    for (const t of texts) if (this.has(who, t)) void this.load(who, voiceKey(who, t));
  }

  /** Says a recorded line (stopping the one before). False when there is no recording of it, or voices are off. */
  play(who: string, kind: ClipKind, text: string): boolean {
    return this.say(who, kind, text) !== null;
  }

  /**
   * Says a recorded line, like play(): null when there is none (or voices are off); otherwise a promise of the line's
   * length in seconds once it starts (0 if it was stopped before it could), and `ended` once it has finished.
   */
  say(who: string, kind: ClipKind, text: string, opts: { overlap?: boolean } = {}): { started: Promise<number>; ended: Promise<void> } | null {
    const vol = this.volume();
    if (vol <= 0.001 || !this.has(who, text)) return null;
    // Cutting in (a scene's interruption): the line before plays on under this one and ends by itself.
    if (opts.overlap && this.current) {
      this.tail.add(this.current);
      this.current = null;
    } else this.stop();
    const token = this.token;
    let started!: (s: number) => void;
    let ended!: () => void;
    const out = { started: new Promise<number>((r) => (started = r)), ended: new Promise<void>((r) => (ended = r)) };
    void this.load(who, voiceKey(who, text)).then((buf) => {
      if (!buf || token !== this.token) {
        started(0);
        ended();
        return;
      }
      started(buf.duration);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const gain = this.ctx.createGain();
      // In over 12 ms: no click on a line that starts on a voiced sound.
      const t0 = this.ctx.currentTime;
      gain.gain.setValueAtTime(0, t0);
      gain.gain.linearRampToValueAtTime(vol * (this.gains.get(buf) ?? 1), t0 + 0.012);
      src.connect(gain).connect(this.chains[kind]);
      const me = { src, gain };
      src.onended = () => {
        if (this.current?.src === src) this.current = null;
        this.tail.delete(me);
        gain.disconnect();
        ended();
      };
      src.start(t0);
      this.current = me;
    });
    return out;
  }

  /** How loud the line being said is right now, 0..1 (0 when nothing is being said). */
  level(): number {
    if (!this.current) return 0;
    this.analyser.getFloatTimeDomainData(this.levelBuf);
    let sum = 0;
    for (let i = 0; i < this.levelBuf.length; i += 4) sum += this.levelBuf[i] * this.levelBuf[i];
    const rms = Math.sqrt(sum / (this.levelBuf.length / 4));
    return Math.min(1, rms * 6);
  }

  /** Stops the line being said (a card skipped, the game paused), with a short fade so it does not click. */
  stop(): void {
    this.token += 1;
    // Lines still finishing under an interruption go too.
    for (const t of this.tail) this.fadeOut(t);
    this.tail.clear();
    const c = this.current;
    if (!c) return;
    this.current = null;
    this.fadeOut(c);
  }

  /** A line out in 40 ms. */
  private fadeOut(c: { src: AudioBufferSourceNode; gain: GainNode }): void {
    const t = this.ctx.currentTime;
    c.gain.gain.cancelScheduledValues(t);
    c.gain.gain.setValueAtTime(c.gain.gain.value, t);
    c.gain.gain.linearRampToValueAtTime(0, t + 0.04);
    try {
      c.src.stop(t + 0.05);
    } catch {
      // Already stopped.
    }
  }

  private load(who: string, key: string): Promise<AudioBuffer | null> {
    const id = `${who}/${key}`;
    let p = this.buffers.get(id);
    if (p) {
      // Most recently used last.
      this.buffers.delete(id);
      this.buffers.set(id, p);
      return p;
    }
    p = fetch(`${BASE}${id}.mp3`)
      .then((r) => {
        if (!r.ok) throw new Error(`${r.status}`);
        return r.arrayBuffer();
      })
      .then((b) => this.ctx.decodeAudioData(b))
      .then((buf) => {
        this.gains.set(buf, speechGain(buf));
        return buf;
      })
      .catch((e) => {
        console.warn('voice line', id, e);
        this.buffers.delete(id);
        return null;
      });
    this.buffers.set(id, p);
    while (this.buffers.size > KEEP) this.buffers.delete(this.buffers.keys().next().value as string);
    return p;
  }
}

/** A gentle tanh curve: a radio's slightly overdriven speaker. */
function softClip(drive: number): Float32Array<ArrayBuffer> {
  const n = 1024;
  const curve = new Float32Array(new ArrayBuffer(n * 4));
  const norm = Math.tanh(drive);
  for (let i = 0; i < n; i += 1) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(x * drive) / norm;
  }
  return curve;
}
