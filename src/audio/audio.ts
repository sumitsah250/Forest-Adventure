// Procedural sound: everything is synthesised with WebAudio at runtime, so the
// mix is consistent and there are no licensing questions. Positional sources use
// HRTF panners with distance attenuation.

import * as THREE from 'three';
import type { SfxApi } from '../game/mystery.ts';
import type { GunSound } from '../weapons/defs.ts';
import { seededRandom, synthGunshot } from './gunshotSynth.ts';

export type GunMech =
  | 'magOut' | 'magIn' | 'slideRack' | 'slideRelease' | 'dry' | 'pumpBack' | 'pumpForward'
  | 'boltOpen' | 'boltClose' | 'cylinderOpen' | 'cylinderClose' | 'shellIn' | 'roundIn' | 'speedloader'
  | 'draw' | 'holster' | 'pickup' | 'ammo' | 'eject';

type Surface = 'gravel' | 'mud' | 'forest' | 'moss' | 'rock' | 'water' | 'grass' | 'wood' | 'metal';

/**
 * The voice budget: one-shots (a footstep, a shot, a crash) sounding at once, the way big open-world games keep the
 * mix from choking. Past it a new sound is not built at all, so a firefight or a pile-up never stacks up enough nodes
 * for the audio thread to fall behind (which is heard as crackle, dropouts and sounds arriving late). Each kind has its
 * own cap too (four crashes at once are heard as one); ambience (birds, owls) gives way first, at half the budget.
 */
const VOICES = 40;
/**
 * One-shots pan with equal power (left-right and distance), as most games do; HRTF (a head model that adds
 * front-back and height) costs about twice as much on the audio thread (scripts/audio-check.mjs), so only the few
 * long-running sources (an engine, the creek) use it.
 */
const ONE_SHOT_PANNING: PanningModelType = 'equalpower';

interface VoiceOpts {
  /** Most of this kind sounding at once (default 4). */
  max?: number;
  /** Least time between two of this kind (s): a burst in one frame is one sound. */
  gap?: number;
  /** Ambience: refused once half the budget is in use. */
  low?: boolean;
  /** Always plays (the player's own gun, a voice line); still counted. */
  must?: boolean;
}

/** play() sounds that are the game talking to the player (story cues, pick-ups, alarms): never dropped. */
const MUST_PLAY = new Set(['clue', 'clueGold', 'clueSilver', 'objective', 'sting', 'badge', 'chirp', 'alarm', 'power', 'powerDown', 'unlock', 'combo', 'radioBeep', 'speakers']);

/** A recorded set's kind and caps in the voice budget (playSample). */
function sampleVoice(name: string, must = false): { kind: string; o: VoiceOpts } {
  const colon = name.indexOf(':');
  const family = colon < 0 ? name : name.slice(0, colon);
  switch (family) {
    // Every gun shares one cap: a firefight is heard as its nearest ten shots.
    case 'shot': return { kind: 'shot', o: { max: 10, must } };
    case 'impact': return { kind: 'impact', o: { max: 6, must } };
    case 'mech': return { kind: 'mech', o: { max: 3, must } };
    case 'ricochet': return { kind: 'ricochet', o: { max: 2, must } };
    // Brass landing from a burst: three at once and a beat apart is all the ear takes in.
    case 'casing': return { kind: 'casing', o: { max: 3, gap: 0.03, must } };
    // A fighter's spoken line (fightVoices.ts) is never dropped.
    case 'fv': return { kind: 'fv', o: { must: true } };
    default: return { kind: name, o: { max: 4, must } };
  }
}

/** A melee weapon's impact character (Campus Quest's wheel weapons; none for the T-scale). */
export interface MeleeSound {
  edge: boolean;
  metal: boolean;
  /** 1 for the T-scale; a sledgehammer is about 2. */
  mass: number;
}

export class AudioEngine implements SfxApi {
  readonly ctx: AudioContext;
  private master: GainNode;
  private sfx: GainNode;
  private amb: GainNode;
  private veh: GainNode;
  private guns: GainNode;
  /** In-game music (Campus Quest's race score): its own level, through the master like everything else. */
  private music: GainNode;
  private echo: DelayNode;
  private reverb: ConvolverNode;
  private reverbSend: GainNode;
  private white: AudioBuffer;
  private pink: AudioBuffer;
  private brown: AudioBuffer;
  private started = false;
  private windGain!: GainNode;
  private windFilter!: BiquadFilterNode;
  private rustleGain!: GainNode;
  private creek: { panner: PannerNode; gain: GainNode }[] = [];
  private loops = new Map<string, { stop: () => void }>();
  private engine: { osc: OscillatorNode[]; filter: BiquadFilterNode; gain: GainNode; noiseGain: GainNode; panner: PannerNode; tyreGain: GainNode; tyreFilter: BiquadFilterNode } | null = null;
  private birdTimer = 3;
  private peckTimer = 25;
  private owlTimer = 40;
  dusk = 0;
  /** Wet ground (0..1): footsteps splash. */
  wet = 0;
  private listenerPos = new THREE.Vector3();
  private volume = 0.8;
  /** One-shots sounding (kind, audio time they end); `open` is the one being built, its end not known yet. */
  private voices: { kind: string; end: number }[] = [];
  private open: { kind: string; end: number } | null = null;
  /** When each kind last started (audio time). */
  private lastVoice = new Map<string, number>();
  /** The latest end of anything scheduled for the one-shot being built (tone, burst and click move it). */
  private tail = 0;
  private fwd = new THREE.Vector3();
  private up = new THREE.Vector3();
  private stepAt = new THREE.Vector3();

  constructor() {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    this.ctx = new AC();
    const c = this.ctx;
    this.master = c.createGain();
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -16;
    comp.ratio.value = 3;
    // A gentle master tone: no sub-rumble below 30 Hz, and a little less fizz above 7 kHz,
    // so long sessions with headphones are easier on the ears.
    const lowCut = c.createBiquadFilter();
    lowCut.type = 'highpass';
    lowCut.frequency.value = 30;
    const air = c.createBiquadFilter();
    air.type = 'highshelf';
    air.frequency.value = 7000;
    air.gain.value = -3;
    this.master.connect(lowCut).connect(air).connect(comp).connect(c.destination);
    this.sfx = c.createGain();
    this.amb = c.createGain();
    this.veh = c.createGain();
    this.guns = c.createGain();
    this.guns.gain.value = 0.9;
    this.music = c.createGain();
    this.music.gain.value = 0.7;
    this.music.connect(this.master);
    this.sfx.connect(this.master);
    this.amb.connect(this.master);
    this.veh.connect(this.master);
    this.guns.connect(this.master);
    // Echo off the valley walls: a darkened, decaying repeat for gunshots.
    this.echo = c.createDelay(1.5);
    this.echo.delayTime.value = 0.38;
    const echoFb = c.createGain();
    echoFb.gain.value = 0.32;
    const echoLp = c.createBiquadFilter();
    echoLp.type = 'lowpass';
    echoLp.frequency.value = 1100;
    const echoOut = c.createGain();
    echoOut.gain.value = 0.45;
    this.echo.connect(echoLp).connect(echoFb).connect(this.echo);
    echoLp.connect(echoOut).connect(this.master);
    this.amb.gain.value = 0.9;
    this.reverb = c.createConvolver();
    this.reverb.buffer = this.impulse(2.4, 2.8);
    this.reverbSend = c.createGain();
    this.reverbSend.gain.value = 0.35;
    this.reverbSend.connect(this.reverb).connect(this.master);
    this.white = this.noise('white', 2);
    this.pink = this.noise('pink', 4);
    this.brown = this.noise('brown', 4);
    this.setVolume(0.8);
  }

  /** Output buses and state for other sound modules (the campus soundscape). */
  get buses(): { sfx: GainNode; amb: GainNode; veh: GainNode; reverb: GainNode; music: GainNode } {
    return { sfx: this.sfx, amb: this.amb, veh: this.veh, reverb: this.reverbSend, music: this.music };
  }

  /** The in-game music level (the player's music setting, 0..1). */
  setMusic(v: number): void {
    this.music.gain.cancelScheduledValues(this.ctx.currentTime);
    this.music.gain.value = v;
  }

  get running(): boolean {
    return this.started;
  }

  /** Listener position (camera), updated in update(). */
  get listener(): THREE.Vector3 {
    return this.listenerPos;
  }

  setVolume(v: number): void {
    this.volume = v;
    this.master.gain.value = v * 0.9;
  }

  /** Must be called from a user gesture. */
  async start(): Promise<void> {
    if (this.ctx.state !== 'running') await this.ctx.resume().catch(() => undefined);
    if (this.started) return;
    this.started = true;
    this.startAmbience();
  }

  private ducked = false;
  /** The vehicle bus (engines, tyres, wind past the driver, backfires): 1 as built, lower for a game that wants it quieter. */
  private vehLevel = 1;

  setVehicleLevel(v: number): void {
    this.vehLevel = v;
    this.veh.gain.cancelScheduledValues(this.ctx.currentTime);
    this.veh.gain.value = this.ducked ? 0.08 * v : v;
  }

  /**
   * While a message, puzzle or cutscene is on screen: vehicles drop almost to silence and the
   * ambience softens, so the words are easy to follow. Cheap to call every frame.
   */
  duck(on: boolean): void {
    if (on === this.ducked) return;
    this.ducked = on;
    const t = this.ctx.currentTime;
    this.veh.gain.setTargetAtTime((on ? 0.08 : 1) * this.vehLevel, t, on ? 0.15 : 0.4);
    this.amb.gain.setTargetAtTime((on ? 0.45 : 0.9) * this.ambLevel, t, on ? 0.2 : 0.6);
  }

  /** The player's mix (Campus Quest's audio settings): effects and ambience levels, 0..1 (1 as built). */
  private ambLevel = 1;
  setMix(sfx: number, amb: number): void {
    const t = this.ctx.currentTime;
    this.ambLevel = amb;
    this.sfx.gain.cancelScheduledValues(t);
    this.sfx.gain.value = sfx;
    this.reverbSend.gain.cancelScheduledValues(t);
    this.reverbSend.gain.value = 0.35 * sfx;
    this.amb.gain.cancelScheduledValues(t);
    this.amb.gain.value = (this.ducked ? 0.45 : 0.9) * amb;
  }

  suspend(on: boolean): void {
    if (on) this.ctx.suspend().catch(() => undefined);
    else this.ctx.resume().catch(() => undefined);
  }

  // ------------------------------------------------------------ the voice budget (VOICES)

  /**
   * A voice for a one-shot of `kind`; false: over budget, and the sound is not built. It counts for at least `life`
   * seconds, or as long as what it schedules through tone, burst and click.
   */
  private voice(kind: string, life: number, o: VoiceOpts = {}): boolean {
    const now = this.ctx.currentTime;
    this.closeVoice();
    const v = this.voices;
    let live = 0;
    let same = 0;
    for (const x of v) {
      if (x.end <= now) continue;
      v[live++] = x;
      if (x.kind === kind) same += 1;
    }
    v.length = live;
    if (!o.must) {
      if (same >= (o.max ?? 4)) return false;
      if (live >= (o.low ? VOICES / 2 : VOICES)) return false;
      const last = this.lastVoice.get(kind);
      if (o.gap && last !== undefined && now - last < o.gap) return false;
    }
    this.lastVoice.set(kind, now);
    this.open = { kind, end: now + life };
    v.push(this.open);
    this.tail = 0;
    return true;
  }

  /** The one-shot built last ends where the last thing it scheduled ends. */
  private closeVoice(): void {
    if (!this.open) return;
    this.open.end = Math.max(this.open.end, this.tail);
    this.open = null;
  }

  /** One-shots sounding now (the voice budget's count; tests read it). */
  get voiceCount(): number {
    const now = this.ctx.currentTime;
    this.closeVoice();
    return this.voices.filter((x) => x.end > now).length;
  }

  // ------------------------------------------------------------ buffers

  private noise(kind: 'white' | 'pink' | 'brown', seconds: number): AudioBuffer {
    const c = this.ctx;
    const len = Math.floor(c.sampleRate * seconds);
    const buf = c.createBuffer(1, len, c.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0, last = 0;
    for (let i = 0; i < len; i += 1) {
      const w = Math.random() * 2 - 1;
      if (kind === 'white') d[i] = w * 0.5;
      else if (kind === 'pink') {
        b0 = 0.99886 * b0 + w * 0.0555179;
        b1 = 0.99332 * b1 + w * 0.0750759;
        b2 = 0.969 * b2 + w * 0.153852;
        b3 = 0.8665 * b3 + w * 0.3104856;
        b4 = 0.55 * b4 + w * 0.5329522;
        b5 = -0.7616 * b5 - w * 0.016898;
        d[i] = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + w * 0.5362) * 0.11;
        b6 = w * 0.115926;
      } else {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      }
    }
    // Crossfade the ends so loops are seamless.
    const fade = Math.floor(c.sampleRate * 0.05);
    for (let i = 0; i < fade; i += 1) {
      const t = i / fade;
      d[i] = d[i] * t + d[len - fade + i] * (1 - t);
    }
    return buf;
  }

  private impulse(seconds: number, decay: number): AudioBuffer {
    const c = this.ctx;
    const len = Math.floor(c.sampleRate * seconds);
    const buf = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch += 1) {
      const d = buf.getChannelData(ch);
      for (let i = 0; i < len; i += 1) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, decay) * 0.5;
    }
    return buf;
  }

  private src(buf: AudioBuffer, loop = true): AudioBufferSourceNode {
    const s = this.ctx.createBufferSource();
    s.buffer = buf;
    s.loop = loop;
    return s;
  }

  // ---------------------------------------------------------------- recorded samples
  // Sets of recorded takes (files, or regions of files), loaded by a game that has them (Campus Quest's weapons:
  // public/assets/audio/weapons). The synthesised sounds stand in wherever a set isn't loaded.

  private bank = new Map<string, { buf: AudioBuffer; start: number; dur: number }[]>();
  private bankLast = new Map<string, number>();
  private decoded = new Map<string, Promise<AudioBuffer>>();

  /** Loads a set of takes: each a file, optionally a region of it (start and length, s). */
  async loadSamples(name: string, takes: { url: string; start?: number; dur?: number }[]): Promise<void> {
    const list = await Promise.all(takes.map(async (t) => {
      let p = this.decoded.get(t.url);
      if (!p) {
        p = fetch(t.url).then((r) => {
          if (!r.ok) throw new Error(`${r.status} ${t.url}`);
          return r.arrayBuffer();
        }).then((b) => this.ctx.decodeAudioData(b));
        this.decoded.set(t.url, p);
      }
      const buf = await p;
      const start = Math.min(t.start ?? 0, buf.duration);
      return { buf, start, dur: Math.min(t.dur ?? buf.duration - start, buf.duration - start) };
    }));
    this.bank.set(name, list);
  }

  hasSamples(name: string): boolean {
    return this.bank.has(name);
  }

  /**
   * One take from a set, at `pos` (never the same take twice running, pitch varied a little). False when the set
   * isn't loaded. `room` and `echo` are the reverb and long-echo sends; `delay` holds it back (sound travelling).
   */
  playSample(name: string, pos: THREE.Vector3 | null, o: { gain?: number; ref?: number; rolloff?: number; bus?: 'guns' | 'sfx'; room?: number; echo?: number; delay?: number; rate?: number; must?: boolean } = {}): boolean {
    const list = this.bank.get(name);
    if (!list?.length || !this.started) return !!list?.length;
    const c = this.ctx;
    let k = Math.floor(Math.random() * list.length);
    if (list.length > 1 && k === this.bankLast.get(name)) k = (k + 1) % list.length;
    this.bankLast.set(name, k);
    const take = list[k];
    const rate = (o.rate ?? 1) * (0.97 + Math.random() * 0.06);
    // Over the voice budget: handled (true), just not heard.
    const v = sampleVoice(name, o.must);
    if (!this.voice(v.kind, take.dur / rate + (o.delay ?? 0) + 0.05, v.o)) return true;
    const t = c.currentTime + 0.005 + (o.delay ?? 0);
    const out = c.createGain();
    out.gain.value = o.gain ?? 1;
    let tail: AudioNode = out;
    if (pos) {
      // Far sounds lose their highs.
      const air = c.createBiquadFilter();
      air.type = 'lowpass';
      air.frequency.value = Math.max(900, 18000 * Math.exp(-pos.distanceTo(this.listenerPos) / 170));
      tail = out.connect(air).connect(this.panner(pos, o.ref ?? 4, o.rolloff ?? 1.2));
    }
    tail.connect(o.bus === 'guns' ? this.guns : this.sfx);
    if (o.room) {
      const r = c.createGain();
      r.gain.value = o.room;
      out.connect(r).connect(this.reverbSend);
    }
    if (o.echo) {
      const e = c.createGain();
      e.gain.value = o.echo;
      out.connect(e).connect(this.echo);
    }
    const src = c.createBufferSource();
    src.buffer = take.buf;
    src.playbackRate.value = rate;
    // A short fade at the end of a region, so a cut never clicks.
    const end = take.dur / src.playbackRate.value;
    out.gain.setValueAtTime(o.gain ?? 1, t + Math.max(0, end - 0.03));
    out.gain.linearRampToValueAtTime(0, t + end);
    src.connect(out);
    src.start(t, take.start, take.dur);
    src.onended = () => out.disconnect();
    return true;
  }

  /** A positional source: equal-power panning for one-shots, HRTF (`hrtf`) for the few long-running sources. */
  private panner(pos?: THREE.Vector3, ref = 4, rolloff = 1.2, hrtf = false): PannerNode {
    const p = this.ctx.createPanner();
    p.panningModel = hrtf ? 'HRTF' : ONE_SHOT_PANNING;
    p.distanceModel = 'inverse';
    p.refDistance = ref;
    p.rolloffFactor = rolloff;
    p.maxDistance = 400;
    if (pos) this.setPos(p, pos, true);
    return p;
  }

  /**
   * Moves a source. `immediate` places a new source at once: gliding from the
   * world origin would leave one-shots (gunshots, clicks, impacts) far away and
   * near silent for their first ~100 ms, which is all of a transient.
   */
  private setPos(p: PannerNode, v: THREE.Vector3, immediate = false): void {
    const t = this.ctx.currentTime;
    if (p.positionX && immediate) {
      p.positionX.value = v.x;
      p.positionY.value = v.y;
      p.positionZ.value = v.z;
    } else if (p.positionX) {
      p.positionX.setTargetAtTime(v.x, t, 0.03);
      p.positionY.setTargetAtTime(v.y, t, 0.03);
      p.positionZ.setTargetAtTime(v.z, t, 0.03);
    } else p.setPosition(v.x, v.y, v.z);
  }

  // ------------------------------------------------------------ ambience

  private startAmbience(): void {
    const c = this.ctx;
    // Wind: brown noise through a slowly moving low-pass.
    const wind = this.src(this.brown);
    this.windFilter = c.createBiquadFilter();
    this.windFilter.type = 'lowpass';
    this.windFilter.frequency.value = 420;
    this.windFilter.Q.value = 0.6;
    this.windGain = c.createGain();
    this.windGain.gain.value = 0.16;
    wind.connect(this.windFilter).connect(this.windGain).connect(this.amb);
    wind.start();
    // Needle and leaf rustle: band-passed pink noise that swells with gusts.
    const rustle = this.src(this.pink);
    rustle.playbackRate.value = 0.93;
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3800;
    bp.Q.value = 0.55;
    this.rustleGain = c.createGain();
    this.rustleGain.gain.value = 0.05;
    rustle.connect(bp).connect(this.rustleGain).connect(this.amb);
    rustle.start();
  }

  /**
   * Creek: three positional sources that follow the nearest stretch of water. Made the first time a game passes
   * water to update() (the forest); a game with none (Campus Quest) never runs their three HRTF panners for nothing.
   */
  private startCreek(): void {
    const c = this.ctx;
    for (let i = 0; i < 3; i += 1) {
      const s = this.src(i === 1 ? this.pink : this.brown);
      s.playbackRate.value = 0.8 + i * 0.15;
      const f = c.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = i === 1 ? 1400 : 650;
      f.Q.value = 0.45;
      const gain = c.createGain();
      gain.gain.value = i === 1 ? 0.22 : 0.45;
      const p = this.panner(new THREE.Vector3(0, -1000, 0), 5, 1.5, true);
      s.connect(f).connect(gain).connect(p).connect(this.amb);
      s.start(0, Math.random() * 3);
      this.creek.push({ panner: p, gain });
    }
  }

  /** Per-frame update: listener, gusts, creek emitters, wildlife. */
  update(dt: number, camera: THREE.Camera, gust: number, canopy: number, creekPoints: THREE.Vector3[]): void {
    if (!this.started) return;
    const l = this.ctx.listener;
    const p = camera.position;
    this.listenerPos.copy(p);
    const f = camera.getWorldDirection(this.fwd);
    const up = this.up.set(0, 1, 0).applyQuaternion(camera.quaternion);
    const t = this.ctx.currentTime;
    if (l.positionX) {
      // Set directly, not smoothed with setTargetAtTime: while the listener has automation running, Chrome works out
      // every panner's direction and distance sample by sample instead of once a block of 128, the whole time.
      // scripts/audio-check.mjs: 32 panners took 52 % of real time that way, 12 % set directly. A frame's step (a few
      // centimetres, a few degrees) is inaudible.
      l.positionX.value = p.x;
      l.positionY.value = p.y;
      l.positionZ.value = p.z;
      l.forwardX.value = f.x;
      l.forwardY.value = f.y;
      l.forwardZ.value = f.z;
      l.upX.value = up.x;
      l.upY.value = up.y;
      l.upZ.value = up.z;
    } else {
      l.setPosition(p.x, p.y, p.z);
      l.setOrientation(f.x, f.y, f.z, up.x, up.y, up.z);
    }
    const height = Math.max(0, p.y - 10);
    this.windGain.gain.setTargetAtTime(0.1 + gust * 0.12 + Math.min(0.12, height * 0.004), t, 0.5);
    this.windFilter.frequency.setTargetAtTime(300 + gust * 380 + height * 6, t, 0.6);
    this.rustleGain.gain.setTargetAtTime((0.02 + gust * 0.06) * (0.4 + canopy * 0.8), t, 0.4);
    if (creekPoints.length && !this.creek.length) this.startCreek();
    creekPoints.forEach((cp, i) => {
      const e = this.creek[i];
      if (e) this.setPos(e.panner, cp);
    });
    // Wildlife.
    this.birdTimer -= dt;
    if (this.birdTimer <= 0) {
      this.birdTimer = (2.5 + Math.random() * 7) * (1 + this.dusk * 3);
      if (Math.random() > this.dusk * 0.7) this.bird();
    }
    this.peckTimer -= dt;
    if (this.peckTimer <= 0) {
      this.peckTimer = 30 + Math.random() * 50;
      if (this.dusk < 0.6) this.woodpecker();
    }
    this.owlTimer -= dt;
    if (this.owlTimer <= 0) {
      this.owlTimer = 25 + Math.random() * 35;
      if (this.dusk > 0.5) this.owl();
    }
  }

  private randomAround(minR: number, maxR: number, height: [number, number]): THREE.Vector3 {
    const a = Math.random() * Math.PI * 2;
    const r = minR + Math.random() * (maxR - minR);
    return new THREE.Vector3(this.listenerPos.x + Math.cos(a) * r, this.listenerPos.y + height[0] + Math.random() * (height[1] - height[0]), this.listenerPos.z + Math.sin(a) * r);
  }

  private bird(): void {
    if (!this.voice('bird', 1, { max: 2, low: true })) return;
    const c = this.ctx;
    const pos = this.randomAround(12, 55, [4, 16]);
    const out = c.createGain();
    out.gain.value = 0.2;
    const p = this.panner(pos, 8, 1.1);
    out.connect(p).connect(this.amb);
    out.connect(this.reverbSend);
    const t0 = c.currentTime + 0.05;
    const kind = Math.random();
    const note = (t: number, f0: number, f1: number, dur: number, vol = 1, type: OscillatorType = 'sine') => {
      const o = c.createOscillator();
      o.type = type;
      const g = c.createGain();
      o.frequency.setValueAtTime(f0, t);
      o.frequency.exponentialRampToValueAtTime(f1, t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.02, dur * 0.3));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(out);
      o.start(t);
      o.stop(t + dur + 0.05);
    };
    if (kind < 0.35) {
      // Thrush-like phrase.
      let t = t0;
      const n = 3 + Math.floor(Math.random() * 4);
      for (let i = 0; i < n; i += 1) {
        const base = 1800 + Math.random() * 1700;
        const d = 0.09 + Math.random() * 0.16;
        note(t, base, base * (0.85 + Math.random() * 0.4), d, 0.5 + Math.random() * 0.4);
        t += d + 0.04 + Math.random() * 0.08;
      }
    } else if (kind < 0.6) {
      // Two-note whistle.
      note(t0, 3900, 3800, 0.32, 0.45);
      note(t0 + 0.42, 3350, 3250, 0.38, 0.4);
    } else if (kind < 0.85) {
      // Fast trill.
      const n = 10 + Math.floor(Math.random() * 10);
      const base = 4800 + Math.random() * 1500;
      for (let i = 0; i < n; i += 1) note(t0 + i * 0.045, base, base * 1.12, 0.035, 0.3);
    } else {
      // Distant crow.
      out.gain.value = 0.12;
      for (let i = 0; i < 2 + Math.floor(Math.random() * 2); i += 1) {
        const o = c.createOscillator();
        o.type = 'sawtooth';
        const bp = c.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 1300;
        bp.Q.value = 3;
        const g = c.createGain();
        const t = t0 + i * 0.5;
        o.frequency.setValueAtTime(620, t);
        o.frequency.linearRampToValueAtTime(480, t + 0.32);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.5, t + 0.04);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.34);
        o.connect(bp).connect(g).connect(out);
        o.start(t);
        o.stop(t + 0.4);
      }
    }
  }

  private woodpecker(): void {
    if (!this.voice('woodpecker', 1, { max: 1, low: true })) return;
    const c = this.ctx;
    const pos = this.randomAround(40, 90, [5, 12]);
    const out = c.createGain();
    out.gain.value = 0.5;
    out.connect(this.panner(pos, 10, 1)).connect(this.amb);
    out.connect(this.reverbSend);
    const n = 12 + Math.floor(Math.random() * 8);
    const t0 = c.currentTime + 0.05;
    for (let i = 0; i < n; i += 1) this.click(out, t0 + i * 0.055, 900, 0.025, 0.6);
  }

  private owl(): void {
    if (!this.voice('owl', 1.5, { max: 1, low: true })) return;
    const c = this.ctx;
    const pos = this.randomAround(50, 110, [6, 14]);
    const out = c.createGain();
    out.gain.value = 0.18;
    out.connect(this.panner(pos, 12, 0.9)).connect(this.amb);
    out.connect(this.reverbSend);
    const t0 = c.currentTime + 0.05;
    for (const [dt, f, d] of [[0, 390, 0.35], [0.55, 400, 0.18], [0.85, 380, 0.5]] as const) {
      const o = c.createOscillator();
      const g = c.createGain();
      o.frequency.value = f;
      g.gain.setValueAtTime(0.0001, t0 + dt);
      g.gain.exponentialRampToValueAtTime(0.6, t0 + dt + 0.08);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dt + d);
      o.connect(g).connect(out);
      o.start(t0 + dt);
      o.stop(t0 + dt + d + 0.05);
    }
  }

  private click(dest: AudioNode, t: number, freq: number, dur: number, vol: number): void {
    const c = this.ctx;
    const s = this.src(this.white, false);
    const f = c.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = 1.2;
    const g = c.createGain();
    g.gain.setValueAtTime(vol, t);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    s.connect(f).connect(g).connect(dest);
    s.start(t, Math.random() * 1.5, dur + 0.02);
    this.tail = Math.max(this.tail, t + dur + 0.02);
  }

  private burst(dest: AudioNode, t: number, o: { buf?: AudioBuffer; type: BiquadFilterType; freq: number; q?: number; attack?: number; dur: number; vol: number }): void {
    const c = this.ctx;
    const s = this.src(o.buf ?? this.white, false);
    const f = c.createBiquadFilter();
    f.type = o.type;
    f.frequency.value = o.freq;
    f.Q.value = o.q ?? 0.8;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(o.vol, t + (o.attack ?? 0.004));
    g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
    s.connect(f).connect(g).connect(dest);
    s.start(t, Math.random() * 1.5, o.dur + 0.05);
    this.tail = Math.max(this.tail, t + o.dur + 0.05);
  }

  private tone(dest: AudioNode, t: number, f0: number, f1: number, dur: number, vol: number, type: OscillatorType = 'sine'): void {
    const c = this.ctx;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    o.frequency.exponentialRampToValueAtTime(Math.max(20, f1), t + dur);
    const g = c.createGain();
    // A slightly softer attack than a hard switch-on, so tones start without a click.
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + Math.min(0.015, dur * 0.3));
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    if (type === 'square' || type === 'sawtooth') {
      // Raw square and saw waves buzz; rounding off their top harmonics makes them sound like
      // real electronics and engines instead of a toy.
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = Math.min(4200, Math.max(f0, f1) * 3.5);
      lp.Q.value = 0.5;
      o.connect(lp).connect(g).connect(dest);
    } else o.connect(g).connect(dest);
    o.start(t);
    o.stop(t + dur + 0.05);
    this.tail = Math.max(this.tail, t + dur + 0.05);
  }

  // ------------------------------------------------------------ footsteps

  footstep(surface: Surface, intensity: number, pos: THREE.Vector3): void {
    // Six: the forest's brass casings land through here too, and must not crowd out the player's own steps.
    if (!this.started || !this.voice('step', 0.3, { max: 6 })) return;
    const c = this.ctx;
    const t = c.currentTime + 0.005;
    const out = c.createGain();
    out.gain.value = 0.32 * (0.6 + intensity * 0.6);
    const p = this.panner(this.stepAt.copy(pos).setY(pos.y + 0.05), 2, 1);
    out.connect(p).connect(this.sfx);
    const v = 0.85 + Math.random() * 0.3;
    switch (surface) {
      case 'gravel':
        for (let i = 0; i < 5; i += 1) this.burst(out, t + i * 0.012 + Math.random() * 0.01, { type: 'bandpass', freq: 2200 + Math.random() * 2500, q: 1.1, dur: 0.035, vol: 0.5 * v });
        this.tone(out, t, 90, 60, 0.07, 0.35);
        break;
      case 'mud':
        this.burst(out, t, { buf: this.brown, type: 'lowpass', freq: 420, dur: 0.16, vol: 0.9 * v, attack: 0.02 });
        this.tone(out, t + 0.02, 140, 70, 0.12, 0.25);
        break;
      case 'water':
        this.burst(out, t, { buf: this.pink, type: 'bandpass', freq: 1300, q: 0.6, dur: 0.32, vol: 0.9 * v, attack: 0.01 });
        this.burst(out, t + 0.05, { buf: this.white, type: 'highpass', freq: 3000, dur: 0.18, vol: 0.25 * v });
        break;
      case 'wood':
        this.tone(out, t, 160, 95, 0.13, 0.55 * v);
        this.burst(out, t, { type: 'bandpass', freq: 2600, q: 2, dur: 0.03, vol: 0.4 * v });
        break;
      case 'metal':
        this.tone(out, t, 420, 400, 0.18, 0.2 * v, 'triangle');
        this.burst(out, t, { type: 'bandpass', freq: 3200, q: 3, dur: 0.05, vol: 0.4 * v });
        break;
      case 'rock': {
        // Shoe on concrete or stone: heel strike (thud + click), toe slap a beat later, a little scuff.
        const toe = 0.055 + Math.random() * 0.03;
        this.tone(out, t, 120, 70, 0.07, 0.4 * v);
        this.burst(out, t, { type: 'bandpass', freq: 2200 + Math.random() * 800, q: 1.2, dur: 0.035, vol: 0.5 * v });
        this.burst(out, t + toe, { type: 'bandpass', freq: 3400 + Math.random() * 900, q: 1.4, dur: 0.025, vol: 0.28 * v });
        this.burst(out, t + toe * 0.6, { buf: this.pink, type: 'highpass', freq: 2600, dur: 0.07, vol: 0.12 * v, attack: 0.01 });
        break;
      }
      case 'grass':
      case 'moss':
        // Blades crushed under the sole: a soft swish in two parts (heel, then toe) and a dull thud.
        this.burst(out, t, { buf: this.pink, type: 'bandpass', freq: 1300 + Math.random() * 500, q: 0.6, dur: 0.12, vol: 0.4 * v, attack: 0.015 });
        this.burst(out, t + 0.06, { buf: this.pink, type: 'bandpass', freq: 2600 + Math.random() * 900, q: 0.8, dur: 0.09, vol: 0.18 * v, attack: 0.01 });
        this.tone(out, t, 80, 55, 0.08, 0.25);
        break;
      default:
        // Needles and leaf litter: soft crunch with a few twig snaps.
        this.burst(out, t, { buf: this.pink, type: 'bandpass', freq: 1900, q: 0.7, dur: 0.11, vol: 0.55 * v, attack: 0.01 });
        for (let i = 0; i < 3; i += 1) this.burst(out, t + Math.random() * 0.06, { type: 'bandpass', freq: 3000 + Math.random() * 2000, q: 2, dur: 0.012, vol: 0.25 * v });
        this.tone(out, t, 85, 55, 0.08, 0.3);
    }
    // Wet ground: every step lands in a film of water.
    if (this.wet > 0.15 && surface !== 'water') {
      const w = Math.min(1, this.wet) * v;
      this.burst(out, t + 0.01, { buf: this.pink, type: 'bandpass', freq: 1500 + Math.random() * 700, q: 0.7, dur: 0.16, vol: 0.4 * w, attack: 0.008 });
      this.burst(out, t + 0.04, { buf: this.white, type: 'highpass', freq: 4200, dur: 0.12, vol: 0.12 * w, attack: 0.01 });
    }
  }

  // ------------------------------------------------------------ the body against the world (vaults, climbs, bumps)

  private bodyOut(gain: number, pos: THREE.Vector3): GainNode {
    const out = this.ctx.createGain();
    out.gain.value = gain;
    out.connect(this.panner(pos, 2, 1)).connect(this.sfx);
    return out;
  }

  /** A palm slapping down on a ledge or a wall top (`surface`), as hard as `strength` (0..1). */
  handPlant(surface: Surface, strength: number, pos: THREE.Vector3): void {
    if (!this.started || !this.voice('hand', 0.2, { max: 2 })) return;
    const k = Math.min(1, Math.max(0.2, strength));
    const out = this.bodyOut(0.3 * (0.5 + 0.6 * k), pos);
    const t = this.ctx.currentTime + 0.005;
    const v = 0.85 + Math.random() * 0.3;
    // The slap: skin on a hard surface is a bright, short crack with a body thud under it.
    this.burst(out, t, { type: 'bandpass', freq: 1700 + Math.random() * 600, q: 0.9, dur: 0.045, vol: 0.75 * v });
    this.burst(out, t, { buf: this.pink, type: 'lowpass', freq: 900, dur: 0.08, vol: 0.4 * v });
    if (surface === 'metal') this.tone(out, t, 520 + Math.random() * 80, 500, 0.22, 0.12 * v, 'triangle');
    else if (surface === 'wood') this.tone(out, t, 190, 120, 0.1, 0.35 * v);
    else this.tone(out, t, 140, 80, 0.06, 0.25 * v);
  }

  /** Clothes and a bag moving with a sudden move (a jump, a vault, a climb): a soft whoosh, `strength` 0..1. */
  cloth(strength: number, pos: THREE.Vector3): void {
    if (!this.started || !this.voice('cloth', 0.35, { max: 3 })) return;
    const k = Math.min(1, Math.max(0.15, strength));
    const out = this.bodyOut(0.22 * k, pos);
    const t = this.ctx.currentTime + 0.005;
    const len = 0.16 + 0.12 * k;
    // Fabric rush: band-passed noise sweeping up then fading, with a rustle on top.
    const s = this.src(this.pink, false);
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.Q.value = 0.8;
    f.frequency.setValueAtTime(500, t);
    f.frequency.exponentialRampToValueAtTime(1600 + Math.random() * 500, t + len * 0.6);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.8, t + len * 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t + len);
    s.connect(f).connect(g).connect(out);
    s.start(t, Math.random(), len + 0.05);
    for (let i = 0; i < 3; i += 1) this.burst(out, t + len * (0.2 + i * 0.2) + Math.random() * 0.02, { type: 'highpass', freq: 3500 + Math.random() * 2500, dur: 0.03, vol: 0.18 });
  }

  /** Shoes scraping on `surface` (pushing up a wall, skidding to a stop), as hard as `strength` (0..1), `len` s long. */
  scuff(surface: Surface, strength: number, pos: THREE.Vector3, len = 0.18): void {
    if (!this.started || !this.voice('scuff', len, { max: 3 })) return;
    const k = Math.min(1, Math.max(0.15, strength));
    const out = this.bodyOut(0.26 * k, pos);
    const t = this.ctx.currentTime + 0.005;
    const soft = surface === 'grass' || surface === 'moss' || surface === 'mud';
    const grit = surface === 'gravel';
    // Rubber dragging: a rough band of noise held for the scrape, grittier on a path, duller on earth and grass.
    this.burst(out, t, { buf: soft ? this.pink : this.white, type: 'bandpass', freq: soft ? 900 : grit ? 2600 : 1900, q: soft ? 0.6 : 1.4, dur: len, vol: 0.6, attack: len * 0.25 });
    if (grit) for (let i = 0; i < 5; i += 1) this.burst(out, t + Math.random() * len, { type: 'bandpass', freq: 2500 + Math.random() * 3000, q: 1.5, dur: 0.02, vol: 0.35 });
    if (!soft) this.burst(out, t + len * 0.1, { type: 'highpass', freq: 4200, dur: len * 0.7, vol: 0.15, attack: len * 0.2 });
  }

  /** A heavy landing's body thud under the footstep (knees taking it), as hard as `strength` (0..1). */
  bodyLand(strength: number, pos: THREE.Vector3): void {
    if (!this.started || strength < 0.3 || !this.voice('land', 0.3, { max: 2 })) return;
    const k = Math.min(1, strength);
    const out = this.bodyOut(0.5 * k, pos);
    const t = this.ctx.currentTime + 0.008;
    this.tone(out, t, 95, 42, 0.22, 0.7);
    this.burst(out, t, { buf: this.brown, type: 'lowpass', freq: 320, dur: 0.24, vol: 0.8 });
    this.burst(out, t + 0.02, { buf: this.pink, type: 'bandpass', freq: 1100, q: 0.7, dur: 0.12, vol: 0.2 });
  }

  /** Running into something solid (`surface`): a shoulder and a bag thumping it, as hard as `strength` (0..1). */
  bump(strength: number, surface: Surface, pos: THREE.Vector3): void {
    if (!this.started || !this.voice('bump', 0.4, { max: 2 })) return;
    const k = Math.min(1, Math.max(0.2, strength));
    const out = this.bodyOut(0.42 * k, pos);
    const t = this.ctx.currentTime + 0.005;
    this.burst(out, t, { buf: this.brown, type: 'lowpass', freq: 420, dur: 0.16, vol: 0.9 });
    this.tone(out, t, 120, 60, 0.12, 0.5);
    if (surface === 'metal') this.tone(out, t, 340 + Math.random() * 60, 320, 0.4, 0.18, 'triangle');
    else if (surface === 'wood') this.tone(out, t, 210, 150, 0.12, 0.3);
    this.cloth(0.5 * k, pos);
  }

  // ------------------------------------------------------------ vehicle

  /** Starter motor, then the engine catches. `starterOnly` leaves the running engine to another module. */
  engineStart(pos: THREE.Vector3, starterOnly = false): void {
    if (!this.started) return;
    if (!this.voice('starter', 0.9, { max: 1 })) {
      if (!starterOnly) this.ensureEngine();
      return;
    }
    const c = this.ctx;
    const t = c.currentTime;
    const out = c.createGain();
    out.gain.value = 0.35;
    out.connect(this.panner(pos, 4, 1)).connect(this.veh);
    // Starter whine with compression pulses, then the engine catches.
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(140, t);
    o.frequency.linearRampToValueAtTime(190, t + 0.7);
    const trem = c.createGain();
    const lfo = c.createOscillator();
    lfo.frequency.value = 9;
    const lfoGain = c.createGain();
    lfoGain.gain.value = 0.5;
    lfo.connect(lfoGain).connect(trem.gain);
    trem.gain.value = 0.5;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 900;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.5, t + 0.05);
    g.gain.setValueAtTime(0.5, t + 0.65);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.85);
    o.connect(trem).connect(lp).connect(g).connect(out);
    o.start(t);
    lfo.start(t);
    o.stop(t + 0.9);
    lfo.stop(t + 0.9);
    if (!starterOnly) this.ensureEngine();
  }

  private ensureEngine(): void {
    if (this.engine) return;
    const c = this.ctx;
    const filter = c.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 600;
    filter.Q.value = 1.2;
    const shaper = c.createWaveShaper();
    const curve = new Float32Array(256);
    for (let i = 0; i < 256; i += 1) {
      const x = (i / 255) * 2 - 1;
      curve[i] = Math.tanh(x * 2.2);
    }
    shaper.curve = curve;
    const gain = c.createGain();
    gain.gain.value = 0;
    const panner = this.panner(undefined, 5, 1, true);
    const osc: OscillatorNode[] = [];
    const types: OscillatorType[] = ['sawtooth', 'sawtooth', 'square'];
    const mix = c.createGain();
    mix.gain.value = 0.3;
    types.forEach((type, i) => {
      const o = c.createOscillator();
      o.type = type;
      o.frequency.value = 40 * (i === 2 ? 0.5 : i + 1);
      const g = c.createGain();
      g.gain.value = i === 0 ? 0.6 : i === 1 ? 0.25 : 0.35;
      o.connect(g).connect(mix);
      o.start();
      osc.push(o);
    });
    const noise = this.src(this.brown);
    const noiseGain = c.createGain();
    noiseGain.gain.value = 0.2;
    noise.connect(noiseGain).connect(mix);
    noise.start();
    mix.connect(shaper).connect(filter).connect(gain).connect(panner).connect(this.veh);
    // Tyre noise.
    const tyre = this.src(this.pink);
    const tyreFilter = c.createBiquadFilter();
    tyreFilter.type = 'bandpass';
    tyreFilter.frequency.value = 1200;
    tyreFilter.Q.value = 0.7;
    const tyreGain = c.createGain();
    tyreGain.gain.value = 0;
    tyre.connect(tyreFilter).connect(tyreGain).connect(panner);
    tyre.start();
    this.engine = { osc, filter, gain, noiseGain, panner, tyreGain, tyreFilter };
  }

  /** Engine and tyres; rpm drives pitch, load drives timbre and loudness. */
  updateEngine(on: boolean, rpm: number, load: number, speed: number, surface: string, pos: THREE.Vector3, inside: boolean): void {
    if (!this.started) return;
    if (!this.engine && !on) return;
    this.ensureEngine();
    const e = this.engine!;
    const t = this.ctx.currentTime;
    const f = rpm / 20;
    e.osc[0].frequency.setTargetAtTime(f, t, 0.03);
    e.osc[1].frequency.setTargetAtTime(f * 2.01, t, 0.03);
    e.osc[2].frequency.setTargetAtTime(f * 0.5, t, 0.03);
    e.filter.frequency.setTargetAtTime(260 + rpm * 0.22 + load * 900, t, 0.05);
    e.noiseGain.gain.setTargetAtTime(0.12 + load * 0.3, t, 0.05);
    const level = on ? (0.16 + load * 0.16 + Math.min(0.12, rpm / 30000)) * (inside ? 0.8 : 1) : 0;
    e.gain.gain.setTargetAtTime(level, t, on ? 0.08 : 0.4);
    this.setPos(e.panner, pos);
    const sp = Math.min(1, Math.abs(speed) / 18);
    const freq = surface === 'gravel' ? 1500 : surface === 'mud' ? 450 : surface === 'water' ? 900 : 1000;
    e.tyreFilter.frequency.setTargetAtTime(freq, t, 0.1);
    e.tyreGain.gain.setTargetAtTime(sp * (surface === 'water' ? 0.9 : surface === 'gravel' ? 0.55 : 0.35), t, 0.1);
  }

  impact(strength: number, pos: THREE.Vector3): void {
    if (!this.started || !this.voice('vehicleImpact', 0.35, { max: 3 })) return;
    const out = this.ctx.createGain();
    out.gain.value = Math.min(1, strength);
    out.connect(this.panner(pos, 4, 1)).connect(this.sfx);
    const t = this.ctx.currentTime;
    this.burst(out, t, { buf: this.brown, type: 'lowpass', freq: 380, dur: 0.35, vol: 0.9 });
    this.tone(out, t, 70, 40, 0.3, 0.6);
    this.burst(out, t, { type: 'bandpass', freq: 2400, q: 1, dur: 0.12, vol: 0.25 });
  }

  private rain: { gain: GainNode; hiss: GainNode } | null = null;

  /** Steady rain (0 = off, 1 = monsoon downpour): a filtered noise bed with a patter layer. */
  setRain(level: number): void {
    if (!this.started) return;
    const c = this.ctx;
    if (!this.rain) {
      const gain = c.createGain();
      gain.gain.value = 0;
      const bed = this.src(this.pink, true);
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 2600;
      const hiss = c.createGain();
      const top = this.src(this.white, true);
      const hp = c.createBiquadFilter();
      hp.type = 'highpass';
      hp.frequency.value = 5000;
      bed.connect(lp).connect(gain);
      top.connect(hp).connect(hiss).connect(gain);
      gain.connect(this.amb);
      bed.start();
      top.start();
      this.rain = { gain, hiss };
    }
    const t = c.currentTime;
    this.rain.gain.gain.setTargetAtTime(Math.max(0, Math.min(1, level)) * 0.28, t, 0.8);
    this.rain.hiss.gain.setTargetAtTime(0.35 * level, t, 0.8);
  }

  // ------------------------------------------------------------ one-shots

  /**
   * A pick-up chime that climbs a major pentatonic scale with the combo count, so a chain
   * of good moves sounds like it is going somewhere.
   */
  chime(step: number): void {
    if (!this.started || !this.voice('chime', 0.3, { must: true })) return;
    const c = this.ctx;
    const t = c.currentTime + 0.01;
    const out = c.createGain();
    out.gain.value = 1;
    out.connect(this.sfx);
    out.connect(this.reverbSend);
    const scale = [0, 2, 4, 7, 9];
    const k = Math.max(0, Math.min(14, step - 1));
    const semis = scale[k % 5] + 12 * Math.floor(k / 5);
    const f = 784 * 2 ** (semis / 12);
    this.tone(out, t, f, f, 0.22, 0.08, 'triangle');
    this.tone(out, t + 0.05, f * 1.5, f * 1.5, 0.3, 0.05, 'triangle');
    if (step >= 5) this.tone(out, t + 0.1, f * 2, f * 2, 0.35, 0.035, 'sine');
  }

  /**
   * A vehicle hitting something, built up rather than one recorded "bang": the frame's dull thud (soft-edged, no
   * gunshot crack), sheet metal crumpling (a crackle of short metal grains with a ring under them), plastic
   * snapping, and on a hard hit the bits landing after. A glancing blow (`scrape` 0..1) drags metal along.
   * `strength` 0..1: a nudge is a muffled bump, a big hit the full crunch. At `pos`, on the effects bus.
   */
  carCrash(pos: THREE.Vector3 | null, strength: number, scrape = 0): void {
    // A crash is the heaviest one-shot here (up to ~50 sources): a pile-up is heard as three at most.
    if (!this.started || !this.voice('crash', 0.5, { max: 3 })) return;
    const c = this.ctx;
    const k = Math.min(1, Math.max(0, strength));
    const t = c.currentTime + 0.01;
    const out = c.createGain();
    out.gain.value = 0.55 + 0.45 * k;
    // Soft knocks keep their highs down (a bump through the body); the big ones open right up.
    const tone = c.createBiquadFilter();
    tone.type = 'lowpass';
    tone.frequency.value = 900 + 9000 * k * k;
    tone.Q.value = 0.5;
    // A gentle squash of the peaks so the layers land together rather than as one spike.
    const squash = c.createDynamicsCompressor();
    squash.threshold.value = -14;
    squash.knee.value = 12;
    squash.ratio.value = 3;
    squash.attack.value = 0.004;
    squash.release.value = 0.2;
    out.connect(tone).connect(squash);
    if (pos) {
      const air = c.createBiquadFilter();
      air.type = 'lowpass';
      air.frequency.value = Math.max(900, 18000 * Math.exp(-pos.distanceTo(this.listenerPos) / 170));
      squash.connect(air).connect(this.panner(pos, 3, 1.2)).connect(this.sfx);
    } else squash.connect(this.sfx);
    const room = c.createGain();
    room.gain.value = 0.06 + 0.08 * k;
    squash.connect(room).connect(this.reverbSend);
    const r = Math.random;
    // 1. The frame's thud: a falling low tone and a puff of low noise, both with a soft (8 ms) front.
    this.tone(out, t, 105 + 25 * r(), 42, 0.32 + 0.2 * k, 0.45 + 0.25 * k);
    this.burst(out, t, { buf: this.brown, type: 'lowpass', freq: 320 + 200 * k, dur: 0.22 + 0.25 * k, vol: 0.55 + 0.35 * k, attack: 0.008 });
    // 2. Sheet metal crumpling: a run of short grains, thicker and longer the harder the hit, fading as it folds.
    const grains = Math.round(4 + 14 * k);
    const span = 0.12 + 0.35 * k;
    for (let i = 0; i < grains; i += 1) {
      const at = t + 0.006 + span * (i / grains) ** 1.4 + r() * 0.02;
      const fade = 1 - i / (grains + 2);
      this.burst(out, at, { buf: this.pink, type: 'bandpass', freq: 450 + r() * 1500, q: 1.6 + r() * 2.2, dur: 0.03 + r() * 0.05, vol: (0.1 + 0.28 * k) * fade, attack: 0.003 });
    }
    // The panel ringing under it: a few inharmonic partials, short, sinking a little as the metal gives.
    if (k > 0.25) {
      const f = 300 + r() * 260;
      for (const [m, v] of [[1, 0.09], [1.47, 0.06], [2.31, 0.04]] as const) this.tone(out, t + 0.01, f * m, f * m * 0.93, 0.25 + 0.3 * k, v * k, 'triangle');
    }
    // 3. Plastic snapping (the bumper and trim): a couple of sharp but quiet cracks.
    if (k > 0.3) {
      for (let i = 0; i < 2 + Math.round(2 * k); i += 1) this.burst(out, t + 0.02 + r() * 0.12, { type: 'highpass', freq: 2500 + r() * 2500, dur: 0.012 + r() * 0.015, vol: 0.08 + 0.1 * k, attack: 0.002 });
    }
    // 4. The bits landing after a big hit: small clinks and knocks, scattered and dying away.
    if (k > 0.45) {
      const n = Math.round(4 + 10 * k);
      for (let i = 0; i < n; i += 1) {
        const at = t + 0.18 + r() * (0.5 + 0.4 * k);
        if (r() < 0.6) this.burst(out, at, { type: 'bandpass', freq: 2800 + r() * 3200, q: 6, dur: 0.02 + r() * 0.02, vol: 0.05 + 0.06 * r(), attack: 0.002 });
        else this.burst(out, at, { buf: this.brown, type: 'lowpass', freq: 600 + r() * 500, dur: 0.04 + r() * 0.04, vol: 0.12 + 0.1 * r(), attack: 0.003 });
      }
    }
    // 5. A glancing blow: metal dragged along, a rough grind that trails off.
    if (scrape > 0.05) {
      const s = Math.min(1, scrape);
      for (let i = 0; i < 6; i += 1) this.burst(out, t + 0.03 + i * 0.07 * (0.6 + s), { buf: this.pink, type: 'bandpass', freq: 1100 + r() * 700, q: 2.5, dur: 0.12 + 0.1 * s, vol: (0.08 + 0.12 * s) * (1 - i / 7), attack: 0.02 });
    }
    window.setTimeout(() => out.disconnect(), 2500);
  }

  play(name: string, pos?: THREE.Vector3, gain = 1): void {
    if (!this.started) return;
    // Vehicles colliding (the Grand Prix karts): the built-up crash, not a single bang.
    if (name === 'crash') return this.carCrash(pos ?? null, Math.min(1, gain * 0.75));
    if (!this.voice(`play:${name}`, 0.3, { max: 4, must: MUST_PLAY.has(name) })) return;
    const c = this.ctx;
    const t = c.currentTime + 0.01;
    const out = c.createGain();
    out.gain.value = gain;
    if (pos) out.connect(this.panner(pos, 3, 1)).connect(this.sfx);
    else out.connect(this.sfx);
    switch (name) {
      case 'clue': {
        // A small bell: each note has a quiet inharmonic partial, like struck metal.
        out.connect(this.reverbSend);
        this.tone(out, t, 659, 659, 0.9, 0.1);
        this.tone(out, t, 659 * 2.76, 659 * 2.76, 0.4, 0.015);
        this.tone(out, t + 0.16, 880, 880, 1.2, 0.09);
        this.tone(out, t + 0.16, 880 * 2.76, 880 * 2.76, 0.5, 0.012);
        break;
      }
      case 'objective':
        out.connect(this.reverbSend);
        this.tone(out, t, 220, 220, 1.4, 0.12);
        this.tone(out, t, 330, 330, 1.4, 0.08);
        break;
      case 'thunder': {
        // A crack, then a long rolling rumble.
        out.connect(this.reverbSend);
        this.burst(out, t, { buf: this.white, type: 'highpass', freq: 1800, dur: 0.25, vol: 0.35 });
        for (let i = 0; i < 4; i += 1) this.burst(out, t + 0.08 + i * 0.45 + Math.random() * 0.2, { buf: this.brown, type: 'lowpass', freq: 160 + Math.random() * 120, dur: 1.6 + Math.random(), vol: 0.9 - i * 0.15, attack: 0.08 });
        break;
      }
      case 'whoosh':
        this.burst(out, t, { buf: this.pink, type: 'bandpass', freq: 700, q: 1.4, dur: 0.55, vol: 0.45, attack: 0.18 });
        this.burst(out, t + 0.1, { buf: this.white, type: 'bandpass', freq: 2200, q: 2, dur: 0.4, vol: 0.18, attack: 0.15 });
        break;
      case 'sting': {
        // Mission title card: a low hit and a rising minor chord.
        out.connect(this.reverbSend);
        this.tone(out, t, 90, 45, 1.2, 0.5);
        this.burst(out, t, { buf: this.brown, type: 'lowpass', freq: 300, dur: 1, vol: 0.7, attack: 0.01 });
        for (const [f, d] of [[220, 0], [261.6, 0.08], [329.6, 0.16], [440, 0.3]] as const) this.tone(out, t + d, f, f, 2.2, 0.07, 'triangle');
        break;
      }
      case 'boost':
        this.burst(out, t, { buf: this.pink, type: 'bandpass', freq: 500, q: 1, dur: 0.7, vol: 0.6, attack: 0.05 });
        this.tone(out, t, 180, 520, 0.5, 0.12, 'sawtooth');
        break;
      case 'driftCharge':
        this.tone(out, t, 880, 1320, 0.18, 0.06, 'triangle');
        break;
      case 'air':
        this.tone(out, t, 520, 780, 0.25, 0.1, 'triangle');
        break;
      case 'blip': {
        // Dialogue "voice": a soft, rounded syllable every few letters, like a murmur behind the
        // text rather than a beep (gain carries the speaker's pitch; the level is fixed and low).
        out.gain.value = 1;
        const f = (190 + gain * 170) * (0.94 + Math.random() * 0.12);
        this.tone(out, t, f * 1.06, f, 0.07, 0.03, 'sine');
        this.tone(out, t, f * 2.02, f * 1.98, 0.05, 0.008, 'sine');
        break;
      }
      case 'glitch':
        this.tone(out, t, 1800 + Math.random() * 1600, 300, 0.05, 0.022, 'sawtooth');
        break;
      case 'combo':
        this.tone(out, t, 1046, 1046, 0.18, 0.07, 'triangle');
        this.tone(out, t + 0.07, 1568, 1568, 0.25, 0.06, 'triangle');
        break;
      case 'power': {
        // Power back on: a mains hum swelling up, a relay clack and a bright chord.
        out.connect(this.reverbSend);
        this.tone(out, t, 50, 100, 1.4, 0.22, 'sawtooth');
        this.tone(out, t, 100, 200, 1.4, 0.08, 'square');
        this.burst(out, t + 0.05, { type: 'bandpass', freq: 2600, q: 4, dur: 0.05, vol: 0.5 });
        for (const [f, d] of [[523.3, 0.5], [659.3, 0.62], [784, 0.74], [1046.5, 0.9]] as const) this.tone(out, t + d, f, f, 1.6, 0.06, 'triangle');
        break;
      }
      case 'clueGold':
        out.connect(this.reverbSend);
        for (const [f, d] of [[1046.5, 0], [1318.5, 0.07], [1568, 0.14], [2093, 0.22]] as const) this.tone(out, t + d, f, f, 0.6, 0.08, 'triangle');
        break;
      case 'clueSilver':
        for (const [f, d] of [[784, 0], [987.8, 0.09]] as const) this.tone(out, t + d, f, f, 0.45, 0.06, 'sine');
        break;
      case 'pin':
        this.burst(out, t, { type: 'bandpass', freq: 2800, q: 3, dur: 0.03, vol: 0.5 });
        this.tone(out, t, 260, 150, 0.08, 0.3, 'triangle');
        break;
      case 'string':
        this.tone(out, t, 180, 240, 0.35, 0.08, 'sawtooth');
        break;
      case 'chord':
        out.connect(this.reverbSend);
        for (const f of [110, 164.8, 220, 277.2]) this.tone(out, t, f, f, 2.2, 0.08, 'triangle');
        break;
      case 'tickBack':
        for (let i = 0; i < 5; i += 1) this.burst(out, t + i * 0.11, { type: 'bandpass', freq: 3600 - i * 300, q: 6, dur: 0.02, vol: 0.4 });
        break;
      case 'powerDown':
        this.tone(out, t, 900, 70, 1.2, 0.14, 'sawtooth');
        break;
      case 'cutting':
        this.burst(out, t, { type: 'bandpass', freq: 3200 + Math.random() * 800, q: 4, dur: 0.12, vol: 0.18 });
        break;
      case 'gateCreak':
        // Old hinges taking the weight of a big iron leaf.
        this.burst(out, t, { buf: this.pink, type: 'bandpass', freq: 900, q: 6, dur: 1.1, vol: 0.25, attack: 0.2 });
        this.tone(out, t + 0.05, 140, 210, 1.0, 0.08, 'sawtooth');
        break;
      case 'gateSlam':
        // Iron on iron, then the echo rolling off the buildings.
        out.connect(this.reverbSend);
        this.burst(out, t, { buf: this.brown, type: 'lowpass', freq: 520, dur: 0.6, vol: 1, attack: 0.004 });
        this.burst(out, t, { type: 'bandpass', freq: 1900, q: 3, dur: 0.18, vol: 0.6 });
        this.tone(out, t, 210, 180, 0.9, 0.16, 'triangle');
        this.tone(out, t, 317, 300, 1.2, 0.12, 'triangle');
        for (let i = 1; i <= 3; i += 1) this.burst(out, t + i * 0.32, { buf: this.brown, type: 'lowpass', freq: 380, dur: 0.5, vol: 0.45 / i });
        break;
      case 'bikeRev': {
        // A single-cylinder motorbike blipping the throttle: a rough pulse train rising, then falling.
        const g = c.createGain();
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.5, t + 0.08);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.4);
        const o = c.createOscillator();
        o.type = 'sawtooth';
        o.frequency.setValueAtTime(42, t);
        o.frequency.exponentialRampToValueAtTime(128, t + 0.45);
        o.frequency.exponentialRampToValueAtTime(70, t + 1.4);
        const lp = c.createBiquadFilter();
        lp.type = 'lowpass';
        lp.frequency.value = 900;
        o.connect(lp).connect(g).connect(out);
        o.start(t);
        o.stop(t + 1.45);
        this.burst(out, t, { buf: this.brown, type: 'lowpass', freq: 300, dur: 1.2, vol: 0.3, attack: 0.05 });
        break;
      }
      case 'skid':
        // Tyre screech: narrow-band noise sliding down, with a little wobble.
        this.burst(out, t, { buf: this.white, type: 'bandpass', freq: 2300, q: 9, dur: 1.3, vol: 0.45, attack: 0.03 });
        this.burst(out, t + 0.05, { buf: this.pink, type: 'bandpass', freq: 1500, q: 7, dur: 1.1, vol: 0.3, attack: 0.05 });
        this.tone(out, t, 1900, 1300, 1.2, 0.03, 'sawtooth');
        break;
      case 'crowd':
        // Students cheering at the gate: many short voiced bursts and a wash of noise.
        out.connect(this.reverbSend);
        this.burst(out, t, { buf: this.pink, type: 'bandpass', freq: 1100, q: 0.8, dur: 3.5, vol: 0.35, attack: 0.6 });
        for (let i = 0; i < 14; i += 1) {
          const f = 280 + Math.random() * 420;
          this.tone(out, t + Math.random() * 2.4, f, f * (1.1 + Math.random() * 0.3), 0.25 + Math.random() * 0.3, 0.025, 'triangle');
        }
        break;
      case 'speakers':
        // The campus PA waking up: the amplifier's mains hum and a faint ring of feedback.
        out.connect(this.reverbSend);
        this.tone(out, t, 100, 100, 0.8, 0.05, 'sine');
        this.tone(out, t, 200, 200, 0.7, 0.02, 'sine');
        this.tone(out, t + 0.1, 2600, 2900, 0.35, 0.015, 'sine');
        break;
      case 'alarm':
        // Spotted: a two-tone siren stab. Urgent, but rounded so it does not pierce.
        out.connect(this.reverbSend);
        this.tone(out, t, 880, 880, 0.16, 0.08, 'triangle');
        this.tone(out, t, 1760, 1760, 0.12, 0.015, 'sine');
        this.tone(out, t + 0.17, 660, 660, 0.22, 0.08, 'triangle');
        this.tone(out, t + 0.17, 1320, 1320, 0.18, 0.015, 'sine');
        break;
      case 'droneDive':
        // A drone diving at you: its rotors winding up to a scream (the cue to swing).
        this.tone(out, t, 320, 1500, 0.85, 0.07, 'sawtooth');
        this.tone(out, t + 0.1, 640, 2900, 0.75, 0.025, 'sine');
        this.burst(out, t, { buf: this.pink, type: 'bandpass', freq: 1200, q: 1.2, dur: 0.85, vol: 0.2, attack: 0.5 });
        break;
      case 'tscaleDraw':
        // The T-scale slid out of the backpack straps.
        this.burst(out, t, { buf: this.pink, type: 'bandpass', freq: 1800, q: 1.4, dur: 0.16, vol: 0.28, attack: 0.05 });
        this.burst(out, t + 0.14, { type: 'bandpass', freq: 3100, q: 3, dur: 0.03, vol: 0.25 });
        break;
      case 'tscaleSheath':
        this.burst(out, t, { buf: this.pink, type: 'bandpass', freq: 1500, q: 1.4, dur: 0.2, vol: 0.22, attack: 0.08 });
        this.tone(out, t + 0.18, 340, 260, 0.06, 0.12, 'triangle');
        break;
      case 'chirp':
        // MITRA about to speak: three soft rising notes, like a terminal waking.
        this.tone(out, t, 1046, 1046, 0.07, 0.035, 'sine');
        this.tone(out, t + 0.07, 1318, 1318, 0.07, 0.035, 'sine');
        this.tone(out, t + 0.14, 1568, 1568, 0.12, 0.03, 'sine');
        break;
      case 'badge':
        out.connect(this.reverbSend);
        for (const [f, d] of [[784, 0], [988, 0.09], [1175, 0.18], [1568, 0.3]] as const) this.tone(out, t + d, f, f, 0.7, 0.07, 'triangle');
        this.tone(out, t + 0.3, 392, 392, 0.9, 0.06);
        break;
      case 'doorOpen':
        this.tone(out, t, 210, 260, 0.45, 0.12, 'triangle');
        this.burst(out, t, { buf: this.pink, type: 'bandpass', freq: 900, dur: 0.4, vol: 0.25 });
        break;
      case 'doorClose':
      case 'thunk':
        this.tone(out, t, 120, 60, 0.18, 0.6);
        this.burst(out, t, { buf: this.brown, type: 'lowpass', freq: 600, dur: 0.15, vol: 0.6 });
        break;
      case 'bodyFall':
        // Someone hitting the ground flat: a heavy, dull thump, then cloth and grit scuffing as they slide.
        this.tone(out, t, 92, 48, 0.22, 0.75);
        this.burst(out, t, { buf: this.brown, type: 'lowpass', freq: 420, dur: 0.2, vol: 0.85 });
        this.burst(out, t + 0.01, { buf: this.pink, type: 'bandpass', freq: 900, q: 0.7, dur: 0.1, vol: 0.22 });
        for (let i = 0; i < 4; i += 1) this.burst(out, t + 0.08 + i * 0.07 + Math.random() * 0.03, { buf: this.pink, type: 'bandpass', freq: 1800 + Math.random() * 1400, q: 1.2, dur: 0.07, vol: 0.12 - i * 0.02 });
        break;
      case 'airHorn': {
        // A stadium air horn (a lap done at the go-kart race): two blasts of a brassy chord, the second longer.
        out.connect(this.reverbSend);
        for (const [d, len] of [[0, 0.32], [0.42, 0.9]] as const) {
          for (const [f, v] of [[349, 0.07], [440, 0.06], [523, 0.045], [698, 0.02]] as const) this.tone(out, t + d, f * 1.004, f, len, v, 'sawtooth');
          this.burst(out, t + d, { buf: this.pink, type: 'bandpass', freq: 900, q: 1.2, dur: len, vol: 0.12, attack: 0.02 });
        }
        break;
      }
      case 'horn':
        // A buggy's horn: two short honks of a pair of tones a third apart.
        for (const d of [0, 0.2]) {
          this.tone(out, t + d, 415, 415, 0.14, 0.09, 'square');
          this.tone(out, t + d, 523, 523, 0.14, 0.07, 'square');
        }
        break;
      case 'crash': {
        // Two buggies colliding hard: a deep crunch of the frames, sheet metal folding, bits of plastic and
        // glass skittering away.
        out.connect(this.reverbSend);
        this.tone(out, t, 95, 38, 0.45, 0.7);
        this.burst(out, t, { buf: this.brown, type: 'lowpass', freq: 600, dur: 0.5, vol: 0.95, attack: 0.003 });
        this.burst(out, t, { type: 'bandpass', freq: 1300, q: 1.5, dur: 0.35, vol: 0.45 });
        for (let i = 0; i < 4; i += 1) {
          const f = 380 + Math.random() * 500;
          this.tone(out, t + 0.02 + i * 0.05, f, f * 0.82, 0.22, 0.05, 'sawtooth');
        }
        for (let i = 0; i < 12; i += 1) this.burst(out, t + 0.08 + Math.random() * 0.55, { type: 'bandpass', freq: 2600 + Math.random() * 3000, q: 4, dur: 0.035, vol: 0.12 + Math.random() * 0.1 });
        break;
      }
      case 'carBump':
        // Kalki's nose into a person: a padded thud through the frame and a rattle of the body panels.
        this.tone(out, t, 130, 70, 0.16, 0.55);
        this.burst(out, t, { buf: this.brown, type: 'lowpass', freq: 520, dur: 0.16, vol: 0.7 });
        for (let i = 0; i < 5; i += 1) this.burst(out, t + 0.03 + i * 0.035, { type: 'bandpass', freq: 2400 + Math.random() * 1800, q: 3, dur: 0.03, vol: 0.12 });
        break;
      case 'paper':
        for (let i = 0; i < 4; i += 1) this.burst(out, t + i * 0.07, { type: 'highpass', freq: 3500, dur: 0.08, vol: 0.25 });
        break;
      case 'rummage':
        for (let i = 0; i < 7; i += 1) this.burst(out, t + i * 0.09 + Math.random() * 0.05, { buf: this.pink, type: 'bandpass', freq: 800 + Math.random() * 1600, dur: 0.09, vol: 0.35 });
        break;
      case 'keys':
        for (let i = 0; i < 6; i += 1) this.tone(out, t + i * 0.04 + Math.random() * 0.03, 3200 + Math.random() * 1800, 3000, 0.12, 0.08, 'triangle');
        break;
      case 'click':
        this.burst(out, t, { type: 'bandpass', freq: 2500, q: 3, dur: 0.03, vol: 0.5 });
        break;
      case 'switch':
        // A breaker or toggle: a sharp mechanical click with a little body.
        this.burst(out, t, { type: 'bandpass', freq: 3200, q: 2.5, dur: 0.025, vol: 0.45 });
        this.tone(out, t, 160, 90, 0.08, 0.25, 'sine');
        this.burst(out, t, { buf: this.brown, type: 'lowpass', freq: 500, dur: 0.1, vol: 0.3 });
        break;
      case 'pour':
        this.burst(out, t, { buf: this.pink, type: 'bandpass', freq: 600, q: 0.8, attack: 0.15, dur: 2.0, vol: 0.4 });
        break;
      case 'slosh':
        this.burst(out, t, { buf: this.pink, type: 'bandpass', freq: 500, q: 1, attack: 0.05, dur: 0.5, vol: 0.4 });
        this.tone(out, t, 150, 90, 0.2, 0.3);
        break;
      case 'unlock':
        this.burst(out, t, { type: 'bandpass', freq: 3000, q: 4, dur: 0.04, vol: 0.6 });
        this.burst(out, t + 0.12, { type: 'bandpass', freq: 2200, q: 4, dur: 0.05, vol: 0.6 });
        for (let i = 0; i < 5; i += 1) this.tone(out, t + 0.25 + i * 0.05, 2400 + Math.random() * 900, 2200, 0.1, 0.06, 'triangle');
        break;
      case 'gate': {
        // A long rusty creak.
        const o = c.createOscillator();
        o.type = 'sawtooth';
        const bp = c.createBiquadFilter();
        bp.type = 'bandpass';
        bp.frequency.value = 900;
        bp.Q.value = 6;
        const g = c.createGain();
        o.frequency.setValueAtTime(70, t);
        for (let i = 1; i < 12; i += 1) o.frequency.setValueAtTime(60 + Math.random() * 40, t + i * 0.12);
        g.gain.setValueAtTime(0.0001, t);
        g.gain.exponentialRampToValueAtTime(0.25, t + 0.1);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 1.5);
        o.connect(bp).connect(g).connect(out);
        o.start(t);
        o.stop(t + 1.6);
        break;
      }
      case 'knock':
        for (let i = 0; i < 3; i += 1) {
          this.tone(out, t + i * 0.22, 150, 90, 0.12, 0.8);
          this.burst(out, t + i * 0.22, { type: 'bandpass', freq: 1800, q: 2, dur: 0.03, vol: 0.4 });
        }
        break;
      case 'radioBeep':
        // A handheld radio keying up: the squelch click, a short soft tone, a breath of static.
        this.burst(out, t, { type: 'bandpass', freq: 2400, q: 2, dur: 0.02, vol: 0.25 });
        this.tone(out, t + 0.02, 1175, 1175, 0.11, 0.035, 'sine');
        this.tone(out, t + 0.02, 2350, 2350, 0.08, 0.008, 'sine');
        this.burst(out, t + 0.12, { type: 'bandpass', freq: 1800, q: 0.7, dur: 0.2, vol: 0.05 });
        break;
      case 'generatorStart': {
        for (let i = 0; i < 3; i += 1) {
          this.burst(out, t + i * 0.55, { buf: this.pink, type: 'bandpass', freq: 1200, q: 1, dur: 0.25, vol: 0.4 });
          this.tone(out, t + i * 0.55 + 0.2, 60, 35, 0.25, 0.4, 'sawtooth');
        }
        break;
      }
      default:
        break;
    }
  }

  // ------------------------------------------------------------ firearms

  /** Pre-rendered takes per gun (see gunshotSynth.ts). */
  private gunTakes = new WeakMap<GunSound, AudioBuffer[]>();
  private takeIndex = 0;

  /** Renders every gun's takes up front (during loading) so the first shot doesn't hitch. */
  prepareGuns(sounds: GunSound[]): void {
    for (const s of sounds) this.takes(s);
  }

  private takes(snd: GunSound): AudioBuffer[] {
    let list = this.gunTakes.get(snd);
    if (!list) {
      list = [];
      const sr = this.ctx.sampleRate;
      for (let k = 0; k < 3; k += 1) {
        const data = synthGunshot(snd, sr, seededRandom(1013 + k * 7919 + Math.round(snd.body * 13)));
        const buf = this.ctx.createBuffer(1, data.length, sr);
        buf.getChannelData(0).set(data);
        list.push(buf);
      }
      this.gunTakes.set(snd, list);
    }
    return list;
  }

  /**
   * One gunshot: a pre-rendered take (crack, muzzle blast, body, thump, ground
   * reflection, tree-line slaps and forest tail) placed in the world. Distant
   * shots arrive later (speed of sound), lose their highs, and roll down the
   * valley as an echo.
   */
  gunshot(snd: GunSound, pos: THREE.Vector3, shooterIsPlayer: boolean, id?: string): void {
    if (!this.started) return;
    // A recorded gun (Campus Quest loads them): the take placed in the world the same way.
    // The player's own shots always play; everyone else's share the budget (a firefight is heard as its nearest shots).
    if (id && this.playSample(`shot:${id}`, pos, { gain: snd.level * 1.1, ref: shooterIsPlayer ? 3 : 8, rolloff: 0.9, bus: 'guns', room: 0.06, echo: 0.22 + snd.tail * 0.06, delay: shooterIsPlayer ? 0 : Math.min(0.6, pos.distanceTo(this.listenerPos) / 343), must: shooterIsPlayer })) return;
    const c = this.ctx;
    const dist = pos.distanceTo(this.listenerPos);
    const delay = shooterIsPlayer ? 0 : Math.min(0.6, dist / 343);
    const list = this.takes(snd);
    if (!this.voice('shot', list[0].duration + delay, { max: 10, must: shooterIsPlayer })) return;
    const t = c.currentTime + 0.005 + delay;
    const out = c.createGain();
    out.gain.value = snd.level * (shooterIsPlayer ? 1.0 : 1.2);
    const air = c.createBiquadFilter();
    air.type = 'lowpass';
    air.frequency.value = Math.max(900, 18000 * Math.exp(-dist / 170));
    const pan = this.panner(pos, shooterIsPlayer ? 3 : 8, shooterIsPlayer ? 1 : 0.9);
    out.connect(air).connect(pan).connect(this.guns);
    // The take has its own close reverb; the room send adds space, the echo
    // send the long repeat off the valley walls (stronger for far shots).
    const room = c.createGain();
    room.gain.value = 0.1 + snd.tail * 0.05 + Math.min(0.2, dist / 400);
    out.connect(room).connect(this.reverbSend);
    const echo = c.createGain();
    echo.gain.value = 0.28 + snd.tail * 0.1;
    out.connect(echo).connect(this.echo);
    this.takeIndex = (this.takeIndex + 1 + Math.floor(Math.random() * (list.length - 1))) % list.length;
    const src = c.createBufferSource();
    src.buffer = list[this.takeIndex];
    src.playbackRate.value = 0.965 + Math.random() * 0.07;
    src.connect(out);
    src.start(t);
    src.onended = () => out.disconnect();
    if (shooterIsPlayer && snd.action === 'slide') this.gunMech('eject', pos);
  }

  /** Handling noises: magazines, slides, pumps, bolts, cylinders, shells. */
  gunMech(kind: GunMech, pos: THREE.Vector3): void {
    if (!this.started) return;
    if (this.playSample(`mech:${kind}`, pos, { gain: 0.85, ref: 2, rolloff: 1.4, room: 0.05 })) return;
    if (!this.voice('mech', 0.2, { max: 3 })) return;
    const c = this.ctx;
    const t = c.currentTime + 0.005;
    const out = c.createGain();
    out.gain.value = 0.55;
    out.connect(this.panner(pos, 2, 1.1)).connect(this.sfx);
    const click = (dt: number, f: number, v: number, d = 0.03, q = 3) => this.burst(out, t + dt, { type: 'bandpass', freq: f, q, dur: d, vol: v });
    const clunk = (dt: number, f: number, v: number) => this.tone(out, t + dt, f, f * 0.6, 0.07, v, 'triangle');
    switch (kind) {
      case 'magOut': click(0, 2400, 0.5); click(0.05, 1500, 0.4, 0.06, 1.5); break;
      case 'magIn': click(0, 1800, 0.6, 0.04, 2); clunk(0.01, 240, 0.35); click(0.06, 3200, 0.45); break;
      case 'slideRack': click(0, 2600, 0.5, 0.05, 1.5); click(0.13, 3100, 0.7, 0.04, 2); clunk(0.13, 300, 0.3); break;
      case 'slideRelease': click(0, 3000, 0.7, 0.04, 2); clunk(0, 320, 0.3); break;
      case 'dry': click(0, 3600, 0.55, 0.018, 5); break;
      case 'pumpBack': this.burst(out, t, { buf: this.pink, type: 'bandpass', freq: 1400, q: 1.2, dur: 0.09, vol: 0.5 }); click(0.07, 2200, 0.6, 0.03, 2); clunk(0.07, 200, 0.3); break;
      case 'pumpForward': this.burst(out, t, { buf: this.pink, type: 'bandpass', freq: 1700, q: 1.2, dur: 0.08, vol: 0.45 }); click(0.06, 2800, 0.7, 0.03, 2); clunk(0.06, 260, 0.3); break;
      case 'boltOpen': click(0, 2000, 0.5, 0.03, 2); this.burst(out, t + 0.05, { buf: this.pink, type: 'bandpass', freq: 2400, q: 1.5, dur: 0.12, vol: 0.35 }); break;
      case 'boltClose': this.burst(out, t, { buf: this.pink, type: 'bandpass', freq: 2600, q: 1.5, dur: 0.1, vol: 0.35 }); click(0.1, 2200, 0.6, 0.03, 2); clunk(0.1, 280, 0.25); break;
      case 'cylinderOpen': click(0, 2600, 0.5, 0.03, 3); this.tone(out, t + 0.02, 1900, 1700, 0.12, 0.08, 'triangle'); break;
      case 'cylinderClose': click(0, 2200, 0.7, 0.03, 2); clunk(0, 300, 0.25); break;
      case 'speedloader': for (let i = 0; i < 6; i += 1) click(i * 0.012, 3000 + Math.random() * 800, 0.3, 0.02, 4); break;
      case 'shellIn': click(0, 1700, 0.45, 0.04, 2); clunk(0.02, 220, 0.3); break;
      case 'roundIn': click(0, 2600, 0.45, 0.03, 3); break;
      case 'draw': this.burst(out, t, { buf: this.pink, type: 'bandpass', freq: 900, q: 0.8, dur: 0.18, vol: 0.35, attack: 0.03 }); click(0.12, 2600, 0.25); break;
      case 'holster': this.burst(out, t, { buf: this.pink, type: 'bandpass', freq: 800, q: 0.8, dur: 0.2, vol: 0.3, attack: 0.03 }); clunk(0.15, 180, 0.2); break;
      case 'pickup': this.burst(out, t, { buf: this.pink, type: 'bandpass', freq: 1100, q: 0.8, dur: 0.25, vol: 0.35, attack: 0.02 }); click(0.1, 2400, 0.45); clunk(0.12, 220, 0.3); break;
      case 'ammo': for (let i = 0; i < 5; i += 1) this.tone(out, t + i * 0.035 + Math.random() * 0.02, 2800 + Math.random() * 900, 2600, 0.08, 0.06, 'triangle'); break;
      case 'eject': click(0.05, 3200, 0.4); break;
      default: break;
    }
  }

  /** Bullet striking a surface near the listener. */
  bulletImpact(surface: string, pos: THREE.Vector3): void {
    if (this.started && this.playSample(`impact:${surface}`, pos, { gain: 0.9, ref: 3, rolloff: 1.1, room: 0.12 })) {
      // Now and then a round whines off a hard surface.
      if ((surface === 'metal' || surface === 'steel' || surface === 'rock') && Math.random() < 0.3) this.playSample('ricochet', pos, { gain: 0.5, ref: 4, rolloff: 1, room: 0.15, delay: 0.02 });
      return;
    }
    if (!this.started) return;
    if (pos.distanceTo(this.listenerPos) > 70) return;
    if (!this.voice('impact', 0.2, { max: 6 })) return;
    const c = this.ctx;
    const t = c.currentTime + 0.01;
    const out = c.createGain();
    out.gain.value = 0.5;
    out.connect(this.panner(pos, 3, 1.1)).connect(this.sfx);
    switch (surface) {
      case 'steel':
        // Ringing steel plate.
        out.gain.value = 0.9;
        this.tone(out, t, 1180, 1160, 0.9, 0.35, 'sine');
        this.tone(out, t, 2950, 2900, 0.5, 0.12, 'sine');
        this.burst(out, t, { type: 'highpass', freq: 3000, dur: 0.02, vol: 0.6 });
        break;
      case 'metal':
        this.tone(out, t, 800 + Math.random() * 600, 700, 0.25, 0.2, 'triangle');
        this.burst(out, t, { type: 'highpass', freq: 3000, dur: 0.03, vol: 0.5 });
        break;
      case 'wood':
        this.tone(out, t, 260, 140, 0.08, 0.5);
        this.burst(out, t, { type: 'bandpass', freq: 1800, q: 1, dur: 0.05, vol: 0.5 });
        break;
      case 'water':
        this.burst(out, t, { buf: this.pink, type: 'bandpass', freq: 1500, q: 0.7, dur: 0.25, vol: 0.6, attack: 0.005 });
        break;
      case 'rock':
      case 'gravel':
        this.burst(out, t, { type: 'bandpass', freq: 3800, q: 1.4, dur: 0.04, vol: 0.6 });
        if (Math.random() < 0.35) this.tone(out, t + 0.02, 2600 + Math.random() * 1500, 900, 0.35, 0.07, 'sine');
        break;
      default:
        this.burst(out, t, { buf: this.brown, type: 'lowpass', freq: 700, dur: 0.1, vol: 0.7 });
        this.burst(out, t, { type: 'bandpass', freq: 1500, q: 1, dur: 0.04, vol: 0.3 });
    }
  }

  /** A round passing close to the listener. */
  whizz(pos: THREE.Vector3): void {
    if (!this.started || !this.voice('whizz', 0.15, { max: 3 })) return;
    const c = this.ctx;
    const t = c.currentTime + 0.005;
    const out = c.createGain();
    out.gain.value = 0.35;
    out.connect(this.panner(pos, 1, 1)).connect(this.sfx);
    this.burst(out, t, { buf: this.white, type: 'bandpass', freq: 4200, q: 2, dur: 0.09, vol: 0.6, attack: 0.03 });
    this.tone(out, t, 1800, 900, 0.1, 0.1, 'sine');
  }

  /** Short confirmation tick when a shot connects with a target. */
  hitTick(heavy: boolean): void {
    if (!this.started || !this.voice('hitTick', 0.1, { must: true })) return;
    const out = this.ctx.createGain();
    out.gain.value = 0.18;
    out.connect(this.sfx);
    const t = this.ctx.currentTime + 0.01;
    this.tone(out, t, heavy ? 520 : 1400, heavy ? 380 : 1300, 0.06, heavy ? 0.6 : 0.35, 'triangle');
  }

  // ------------------------------------------------------------ melee (Campus Quest's T-scale)

  /**
   * A swing through the air: noise through a band-pass that sweeps up as the blade passes and
   * falls away behind it (a Doppler swish), with a faint whistle off the acrylic edge. Heavy
   * swings are lower and longer with a push of air; the spin is two passes.
   */
  meleeSwing(kind: 'light' | 'heavy' | 'spin', pos: THREE.Vector3): void {
    if (!this.started || !this.voice('swing', kind === 'spin' ? 0.65 : 0.4, { max: 3 })) return;
    const c = this.ctx;
    const t = c.currentTime + 0.005;
    const out = c.createGain();
    out.gain.value = 1;
    out.connect(this.panner(pos, 3, 1)).connect(this.sfx);
    const pass = (at: number, f0: number, f1: number, f2: number, dur: number, vol: number) => {
      const s = this.src(this.white, false);
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.Q.value = 1.6;
      bp.frequency.setValueAtTime(f0, at);
      bp.frequency.exponentialRampToValueAtTime(f1, at + dur * 0.45);
      bp.frequency.exponentialRampToValueAtTime(f2, at + dur);
      const g = c.createGain();
      g.gain.setValueAtTime(0.0001, at);
      g.gain.exponentialRampToValueAtTime(vol, at + dur * 0.45);
      g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
      s.connect(bp).connect(g).connect(out);
      s.start(at, Math.random() * 1.5, dur + 0.05);
      this.tone(out, at + dur * 0.25, f1 * 0.3, f2 * 0.42, dur * 0.6, vol * 0.05, 'sine');
    };
    const p = 0.93 + Math.random() * 0.14;
    if (kind === 'light') pass(t, 650 * p, 2600 * p, 900 * p, 0.24, 0.5);
    else if (kind === 'heavy') {
      pass(t, 380 * p, 1700 * p, 520 * p, 0.36, 0.62);
      this.burst(out, t + 0.05, { buf: this.brown, type: 'lowpass', freq: 420, dur: 0.32, vol: 0.35, attack: 0.12 });
    } else {
      pass(t, 500 * p, 2100 * p, 700 * p, 0.3, 0.5);
      pass(t + 0.28, 520 * p, 2300 * p, 650 * p, 0.32, 0.55);
    }
  }

  /**
   * A T-scale landing: a hard wooden crack off the blade on everything, and the thing struck
   * (ringing metal, a drone's shell and a crackle of shorted electrics, a dull body thud, stone,
   * or the ground thumped by the head).
   */
  meleeHit(kind: 'metal' | 'stone' | 'wood' | 'drone' | 'body' | 'ground', strength: number, pos: THREE.Vector3, weapon?: MeleeSound): void {
    if (!this.started || !this.voice('meleeHit', 0.3, { max: 4 })) return;
    const c = this.ctx;
    const t = c.currentTime + 0.005;
    const out = c.createGain();
    const mass = weapon?.mass ?? 1;
    // Heavier weapons land lower and louder.
    const pf = 1 / Math.sqrt(mass);
    out.gain.value = Math.min(1.4, (0.55 + strength * 0.35) * Math.sqrt(mass));
    out.connect(this.panner(pos, 4, 1)).connect(this.sfx);
    out.connect(this.reverbSend);
    if (!weapon) {
      // The T-scale itself: a sharp clack with a short hollow body.
      this.burst(out, t, { type: 'bandpass', freq: 2900, q: 2.2, dur: 0.045, vol: 0.55 });
      this.tone(out, t, 420, 260, 0.07, 0.22, 'triangle');
    } else if (weapon.edge) {
      // A blade: a bright slice of noise and a thin steel ring.
      this.burst(out, t, { type: 'highpass', freq: 4200, dur: 0.09, vol: 0.42 });
      this.tone(out, t, 3150, 2950, 0.28, 0.05, 'sine');
      this.tone(out, t, 1180, 1120, 0.18, 0.05, 'sine');
    } else if (weapon.metal) {
      // A steel bar or a hammer head: a hard clang.
      this.burst(out, t, { type: 'bandpass', freq: 2100 * pf, q: 1.6, dur: 0.05, vol: 0.5 });
      this.tone(out, t, 690 * pf, 650 * pf, 0.3, 0.12, 'sine');
      this.tone(out, t, 1840 * pf, 1790 * pf, 0.2, 0.05, 'sine');
    } else {
      // Wood (the bat): a hollow tok.
      this.burst(out, t, { type: 'bandpass', freq: 1700, q: 2.5, dur: 0.05, vol: 0.5 });
      this.tone(out, t, 520, 330, 0.09, 0.3, 'triangle');
    }
    switch (kind) {
      case 'metal':
        for (const [f, v, d] of [[540, 0.14, 0.7], [1385, 0.09, 0.55], [2470, 0.05, 0.4], [3710, 0.03, 0.3]] as const) this.tone(out, t, f, f * 0.985, d, v, 'sine');
        break;
      case 'drone':
        for (const [f, v, d] of [[880, 0.12, 0.35], [2230, 0.06, 0.25]] as const) this.tone(out, t, f, f * 0.97, d, v, 'sine');
        for (let i = 0; i < 6; i += 1) this.burst(out, t + 0.03 + i * 0.045 + Math.random() * 0.03, { type: 'highpass', freq: 3500 + Math.random() * 2500, dur: 0.03, vol: 0.3 });
        // The rotors losing power.
        this.tone(out, t + 0.02, 760, 140, 0.9, 0.06, 'sawtooth');
        break;
      case 'body':
        this.burst(out, t, { buf: this.brown, type: 'lowpass', freq: 320 * pf, dur: 0.22 * Math.sqrt(mass), vol: 0.9 });
        this.tone(out, t, 105 * pf, 62 * pf, 0.16 * Math.sqrt(mass), 0.45);
        this.burst(out, t + 0.02, { buf: this.pink, type: 'bandpass', freq: 1300, q: 0.8, dur: 0.12, vol: 0.18 });
        break;
      case 'ground':
        this.burst(out, t, { buf: this.brown, type: 'lowpass', freq: 260, dur: 0.45, vol: 1 });
        this.tone(out, t, 72, 38, 0.4, 0.7);
        this.burst(out, t + 0.04, { buf: this.pink, type: 'bandpass', freq: 700, q: 0.6, dur: 0.5, vol: 0.25, attack: 0.03 });
        break;
      case 'stone':
        this.burst(out, t, { buf: this.brown, type: 'lowpass', freq: 900, dur: 0.12, vol: 0.7 });
        this.tone(out, t, 230, 150, 0.09, 0.35);
        break;
      default:
        this.tone(out, t, 300, 190, 0.12, 0.4, 'triangle');
        this.burst(out, t, { buf: this.pink, type: 'lowpass', freq: 1200, dur: 0.1, vol: 0.4 });
    }
  }

  /** The charged spin is ready: a bright ting. */
  chargeReady(): void {
    if (!this.started || !this.voice('chargeReady', 0.5, { must: true })) return;
    const out = this.ctx.createGain();
    out.gain.value = 1;
    out.connect(this.sfx);
    out.connect(this.reverbSend);
    const t = this.ctx.currentTime + 0.005;
    this.tone(out, t, 2637, 2637, 0.5, 0.07, 'sine');
    this.tone(out, t, 5274, 5274, 0.3, 0.025, 'sine');
    this.tone(out, t + 0.06, 3520, 3520, 0.45, 0.04, 'sine');
  }

  /** A drone's stun-zap: a crackling buzz. */
  zap(pos: THREE.Vector3): void {
    if (!this.started || !this.voice('zap', 0.45, { max: 3 })) return;
    const c = this.ctx;
    const t = c.currentTime + 0.005;
    const out = c.createGain();
    out.gain.value = 0.9;
    out.connect(this.panner(pos, 4, 1)).connect(this.sfx);
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(95, t);
    for (let i = 1; i < 9; i += 1) o.frequency.setValueAtTime(70 + Math.random() * 90, t + i * 0.04);
    const hp = c.createBiquadFilter();
    hp.type = 'highpass';
    hp.frequency.value = 300;
    const g = c.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.28, t + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
    o.connect(hp).connect(g).connect(out);
    o.start(t);
    o.stop(t + 0.45);
    for (let i = 0; i < 8; i += 1) this.burst(out, t + i * 0.045 + Math.random() * 0.03, { type: 'highpass', freq: 4000 + Math.random() * 3000, dur: 0.025, vol: 0.4 });
  }

  /**
   * The player's own breathing after a run (strength 0..1): silent at rest, a soft draw in and a
   * harder huff out once winded. Not placed in the world (it is the listener's own breath).
   */
  breath(inhale: boolean, strength: number): void {
    if (!this.started || strength < 0.32 || !this.voice('breath', 0.4, { max: 2 })) return;
    const k = Math.min(1, (strength - 0.3) / 0.7);
    const out = this.ctx.createGain();
    out.gain.value = 0.16 * k * (0.85 + Math.random() * 0.3);
    out.connect(this.sfx);
    const t = this.ctx.currentTime + 0.01;
    // Shorter as the breathing quickens (about 40 a minute at its hardest).
    const len = 0.5 - 0.18 * k;
    if (inhale) this.burst(out, t, { buf: this.pink, type: 'bandpass', freq: 1500 + Math.random() * 300, q: 0.9, dur: len, vol: 0.55, attack: len * 0.5 });
    else {
      this.burst(out, t, { buf: this.pink, type: 'bandpass', freq: 850 + Math.random() * 200, q: 0.7, dur: len * 0.8, vol: 0.9, attack: 0.025 });
      this.burst(out, t, { buf: this.brown, type: 'lowpass', freq: 380, dur: len * 0.5, vol: 0.35 * k, attack: 0.02 });
    }
  }

  /** Being hit: a dull thump and a breath. */
  playerHurt(): void {
    if (!this.started || !this.voice('hurt', 0.45, { must: true })) return;
    const out = this.ctx.createGain();
    out.gain.value = 0.5;
    out.connect(this.sfx);
    const t = this.ctx.currentTime + 0.01;
    this.burst(out, t, { buf: this.brown, type: 'lowpass', freq: 300, dur: 0.25, vol: 0.9 });
    this.burst(out, t + 0.08, { buf: this.pink, type: 'bandpass', freq: 700, q: 0.7, dur: 0.35, vol: 0.25, attack: 0.05 });
  }

  setLoop(name: string, on: boolean, pos?: THREE.Vector3): void {
    if (!on) {
      this.loops.get(name)?.stop();
      this.loops.delete(name);
      return;
    }
    if (!this.started || this.loops.has(name)) return;
    const c = this.ctx;
    const out = c.createGain();
    out.gain.value = 0;
    const p = pos ? this.panner(pos, name === 'generator' ? 4 : 2, 1.3) : null;
    if (p) out.connect(p).connect(this.sfx);
    else out.connect(this.sfx);
    const nodes: (AudioScheduledSourceNode)[] = [];
    if (name === 'generator') {
      const o = c.createOscillator();
      o.type = 'square';
      o.frequency.value = 58;
      const o2 = c.createOscillator();
      o2.type = 'sawtooth';
      o2.frequency.value = 117;
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 700;
      const n = this.src(this.brown);
      const ng = c.createGain();
      ng.gain.value = 0.4;
      const g1 = c.createGain();
      g1.gain.value = 0.15;
      o.connect(g1);
      o2.connect(g1);
      n.connect(ng).connect(g1);
      g1.connect(lp).connect(out);
      nodes.push(o, o2, n);
      out.gain.setTargetAtTime(0.5, c.currentTime, 0.4);
    } else if (name === 'static') {
      const n = this.src(this.white);
      const bp = c.createBiquadFilter();
      bp.type = 'bandpass';
      bp.frequency.value = 2200;
      bp.Q.value = 0.8;
      const g1 = c.createGain();
      g1.gain.value = 0.18;
      const lfo = c.createOscillator();
      lfo.frequency.value = 6.5;
      const lg = c.createGain();
      lg.gain.value = 0.08;
      lfo.connect(lg).connect(g1.gain);
      n.connect(bp).connect(g1).connect(out);
      nodes.push(n, lfo);
      out.gain.setTargetAtTime(0.7, c.currentTime, 0.1);
    }
    for (const n of nodes) n.start();
    this.loops.set(name, {
      stop: () => {
        out.gain.setTargetAtTime(0, c.currentTime, 0.15);
        setTimeout(() => nodes.forEach((n) => n.stop()), 600);
      },
    });
  }

  get muted(): boolean {
    return this.volume <= 0;
  }
}
