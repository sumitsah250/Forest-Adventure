// Menu sound: the interface's clicks and the music and ambience under the menus, all synthesised here
// (original, nothing downloaded). It has its own AudioContext: the game's (audio.ts) is suspended while
// paused, and the menus must still sound there.
//
// Beds (one plays at a time, crossfading):
//   title   dark ambient music (a low drone, slow minor pads, airy texture, a soft pulse) and the town
//           beyond the campus wall (distant traffic, wind, a far horn now and then)
//   pause   the same music, quieter, without the town
//   garage  a workshop: room tone, ventilation, distant tools and metal, the music low and darker
//   off     silence; once faded, every voice stops and the context is suspended (no cost in play)
//
// Levels: master × music for the music, master × effects for the interface, master × ambience for the
// town and the workshop (the player's audio settings).

export type UiSound =
  | 'hover' | 'select' | 'back' | 'open' | 'close' | 'tab' | 'adjust' | 'error' | 'confirm' | 'key'
  | 'garageEnter' | 'garageExit' | 'colorSelect' | 'upgradeSelect' | 'purchase' | 'maxLevel' | 'denied' | 'save';

export type Bed = 'title' | 'pause' | 'garage' | 'off';

interface Levels { master: number; music: number; sfx: number; amb: number }

/** Bed → layer levels (0..1): pads and drone (music), the town, the workshop. */
const MIX: Record<Bed, { pad: number; drone: number; pulse: number; town: number; shop: number; dark: number }> = {
  title: { pad: 1, drone: 1, pulse: 1, town: 1, shop: 0, dark: 0 },
  pause: { pad: 0.55, drone: 0.7, pulse: 0, town: 0, shop: 0, dark: 0.3 },
  garage: { pad: 0.4, drone: 0.55, pulse: 0, town: 0, shop: 1, dark: 1 },
  off: { pad: 0, drone: 0, pulse: 0, town: 0, shop: 0, dark: 0 },
};

/** A minor progression in A, as MIDI notes (pad voicings around the third octave). */
const CHORDS = [
  [45, 57, 60, 64, 71], // Am(add9)
  [41, 57, 60, 64, 65], // Fmaj7
  [38, 57, 62, 65, 69], // Dm9
  [40, 52, 57, 59, 64], // Esus
  [45, 55, 60, 64, 67], // Am7
  [43, 55, 59, 62, 67], // G
];
const CHORD_LEN = 10.5;
const hz = (m: number) => 440 * 2 ** ((m - 69) / 12);

export class MenuAudio {
  private ctx: AudioContext | null = null;
  private out!: GainNode;
  private musicBus!: GainNode;
  private uiBus!: GainNode;
  private ambBus!: GainNode;
  private verb!: ConvolverNode;
  private verbIn!: GainNode;
  /** Layer gains the beds crossfade. */
  private g!: { pad: GainNode; drone: GainNode; pulse: GainNode; town: GainNode; shop: GainNode };
  private padFilter!: BiquadFilterNode;
  private noise!: AudioBuffer;
  private brown!: AudioBuffer;
  private sources: AudioScheduledSourceNode[] = [];
  private running = false;
  private bed: Bed = 'off';
  private timer = 0;
  private nextChord = 0;
  private chordIdx = 0;
  private nextPulse = 0;
  private nextEvent = { shimmer: 0, car: 0, horn: 0, clank: 0, hiss: 0 };
  private offTimer = 0;
  private lastHover = 0;
  private lv: Levels = { master: 0.8, music: 0.7, sfx: 1, amb: 1 };

  /** Call from a user gesture (a key, a tap): browsers start audio only then. */
  unlock(): void {
    if (!this.ctx) this.build();
    if (this.ctx && this.ctx.state !== 'running') void this.ctx.resume().catch(() => undefined);
  }

  get ready(): boolean {
    return !!this.ctx && this.ctx.state === 'running';
  }

  setLevels(l: Partial<Levels>): void {
    Object.assign(this.lv, l);
    if (!this.ctx) return;
    const t = this.ctx.currentTime;
    this.out.gain.setTargetAtTime(this.lv.master, t, 0.05);
    this.musicBus.gain.setTargetAtTime(this.lv.music * 0.9, t, 0.05);
    this.uiBus.gain.setTargetAtTime(this.lv.sfx, t, 0.05);
    this.ambBus.gain.setTargetAtTime(this.lv.amb, t, 0.05);
  }

  /** Crossfades to a bed (no restart when it is already playing). */
  setBed(b: Bed): void {
    if (b === this.bed) return;
    this.bed = b;
    if (!this.ctx) return;
    clearTimeout(this.offTimer);
    if (b !== 'off') this.startVoices();
    const m = MIX[b];
    const t = this.ctx.currentTime;
    const slow = b === 'off' ? 0.6 : 1.4;
    this.g.pad.gain.setTargetAtTime(m.pad * 0.22, t, slow);
    this.g.drone.gain.setTargetAtTime(m.drone * 0.2, t, slow);
    this.g.pulse.gain.setTargetAtTime(m.pulse * 0.32, t, slow);
    this.g.town.gain.setTargetAtTime(m.town * 0.5, t, slow);
    this.g.shop.gain.setTargetAtTime(m.shop * 0.55, t, slow * 0.7);
    this.padFilter.frequency.setTargetAtTime(1100 - m.dark * 520, t, 1.2);
    if (b === 'off') this.offTimer = window.setTimeout(() => this.stopVoices(), 3200);
  }

  play(s: UiSound): void {
    const c = this.ctx;
    if (!c || c.state === 'closed') return;
    // Suspended after a quiet spell (or still starting): wake it, then play.
    if (c.state !== 'running') {
      void c.resume().then(() => {
        if (c.state === 'running') this.play(s);
      }).catch(() => undefined);
      return;
    }
    const t = c.currentTime + 0.005;
    if (s === 'hover') {
      // At most one tick every 45 ms (a mouse sweeping down the list).
      if (t - this.lastHover < 0.045) return;
      this.lastHover = t;
    }
    const o = c.createGain();
    o.connect(this.uiBus);
    const wet = (v: number) => {
      const w = c.createGain();
      w.gain.value = v;
      o.connect(w).connect(this.verbIn);
    };
    switch (s) {
      case 'hover':
        this.burst(o, t, { f: 3600, q: 5, dur: 0.012, vol: 0.07 });
        this.tone(o, t, 2100, 2000, 0.03, 0.012, 'sine');
        break;
      case 'key':
        this.burst(o, t, { f: 2200, q: 3, dur: 0.018, vol: 0.12 });
        this.tone(o, t, 180, 120, 0.05, 0.05, 'sine');
        break;
      case 'adjust':
        this.burst(o, t, { f: 4800, q: 6, dur: 0.008, vol: 0.09 });
        break;
      case 'select':
        wet(0.25);
        this.burst(o, t, { f: 2600, q: 3, dur: 0.02, vol: 0.2 });
        this.tone(o, t, 130, 52, 0.22, 0.32, 'sine');
        this.burst(o, t, { f: 300, q: 0.7, dur: 0.09, vol: 0.12, buf: this.brown });
        break;
      case 'back':
        this.burst(o, t, { f: 900, q: 1.2, dur: 0.12, vol: 0.12, attack: 0.09 });
        this.tone(o, t + 0.02, 420, 260, 0.11, 0.05, 'triangle');
        break;
      case 'open':
        wet(0.45);
        this.sweep(o, t, 380, 2400, 0.42, 0.1);
        this.tone(o, t, 70, 90, 0.7, 0.18, 'sine', 0.2);
        break;
      case 'close':
        this.sweep(o, t, 2000, 420, 0.24, 0.08);
        this.tone(o, t + 0.04, 110, 70, 0.22, 0.12, 'sine');
        break;
      case 'tab':
        this.tone(o, t, 1320, 1320, 0.045, 0.045, 'triangle');
        this.tone(o, t + 0.045, 1760, 1760, 0.06, 0.04, 'triangle');
        this.burst(o, t, { f: 3000, q: 4, dur: 0.01, vol: 0.06 });
        break;
      case 'error':
      case 'denied':
        this.tone(o, t, 233, 220, 0.14, 0.12, 'square', 0, 900);
        this.tone(o, t + 0.16, 196, 185, 0.2, 0.12, 'square', 0, 800);
        break;
      case 'confirm':
        wet(0.3);
        this.burst(o, t, { f: 2600, q: 3, dur: 0.018, vol: 0.14 });
        this.tone(o, t, 660, 660, 0.16, 0.07, 'sine');
        this.tone(o, t + 0.07, 990, 990, 0.3, 0.06, 'sine');
        break;
      case 'save':
        wet(0.4);
        this.tone(o, t, 523, 523, 0.25, 0.06, 'sine');
        this.tone(o, t + 0.1, 784, 784, 0.4, 0.055, 'sine');
        this.tone(o, t + 0.2, 1047, 1047, 0.6, 0.04, 'sine');
        break;
      case 'colorSelect':
        this.burst(o, t, { f: 1800, q: 2, dur: 0.02, vol: 0.12 });
        this.burst(o, t + 0.015, { f: 6000, q: 0.8, dur: 0.14, vol: 0.025, attack: 0.03 });
        this.tone(o, t, 880, 860, 0.06, 0.035, 'sine');
        break;
      case 'upgradeSelect':
        this.burst(o, t, { f: 2400, q: 3, dur: 0.016, vol: 0.18 });
        this.burst(o, t + 0.035, { f: 1700, q: 3, dur: 0.02, vol: 0.16 });
        this.tone(o, t, 170, 95, 0.12, 0.2, 'sine');
        break;
      case 'purchase': {
        // A struck steel plate (inharmonic partials), a clunk underneath, then a small electronic rise.
        wet(0.6);
        this.burst(o, t, { f: 3000, q: 2, dur: 0.02, vol: 0.25 });
        this.tone(o, t, 90, 46, 0.35, 0.4, 'sine');
        for (const [k, a] of [[1, 0.07], [2.41, 0.05], [3.93, 0.035], [5.79, 0.02]] as const) this.tone(o, t, 520 * k, 520 * k, 1.4, a, 'sine');
        this.tone(o, t + 0.16, 440, 880, 0.18, 0.05, 'triangle');
        this.tone(o, t + 0.3, 1320, 1320, 0.35, 0.03, 'sine');
        break;
      }
      case 'maxLevel':
        wet(0.5);
        this.tone(o, t, 784, 784, 0.9, 0.045, 'sine');
        this.tone(o, t + 0.06, 1175, 1175, 1.0, 0.035, 'sine');
        break;
      case 'garageEnter': {
        // A roller door: rumble, the slats rattling up, a clunk at the top.
        wet(0.5);
        this.burst(o, t, { f: 180, q: 0.6, dur: 1.4, vol: 0.32, attack: 0.25, buf: this.brown });
        for (let i = 0; i < 22; i += 1) this.burst(o, t + 0.08 + i * 0.052 + Math.random() * 0.02, { f: 1400 + Math.random() * 1800, q: 4, dur: 0.02, vol: 0.05 + Math.random() * 0.04 });
        this.tone(o, t + 1.32, 75, 45, 0.4, 0.35, 'sine');
        this.burst(o, t + 1.32, { f: 500, q: 0.8, dur: 0.18, vol: 0.2, buf: this.brown });
        break;
      }
      case 'garageExit':
        this.sweep(o, t, 1600, 300, 0.45, 0.09);
        this.tone(o, t + 0.12, 90, 55, 0.3, 0.2, 'sine');
        break;
    }
    window.setTimeout(() => o.disconnect(), 2600);
  }

  // ------------------------------------------------------------ voices

  private build(): void {
    const AC = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AC) return;
    const c = new AC();
    this.ctx = c;
    this.out = c.createGain();
    const comp = c.createDynamicsCompressor();
    comp.threshold.value = -14;
    comp.ratio.value = 3;
    this.out.connect(comp).connect(c.destination);
    this.musicBus = c.createGain();
    this.uiBus = c.createGain();
    this.ambBus = c.createGain();
    this.musicBus.connect(this.out);
    this.uiBus.connect(this.out);
    this.ambBus.connect(this.out);
    this.verb = c.createConvolver();
    this.verb.buffer = this.impulse(3.6, 2.6);
    this.verbIn = c.createGain();
    this.verbIn.gain.value = 1;
    const verbOut = c.createGain();
    verbOut.gain.value = 0.55;
    this.verbIn.connect(this.verb).connect(verbOut).connect(this.out);
    this.noise = this.makeNoise(false);
    this.brown = this.makeNoise(true);
    const gain = (to: AudioNode) => {
      const g = c.createGain();
      g.gain.value = 0;
      g.connect(to);
      return g;
    };
    this.padFilter = c.createBiquadFilter();
    this.padFilter.type = 'lowpass';
    this.padFilter.frequency.value = 1100;
    this.padFilter.Q.value = 0.4;
    const pad = gain(this.musicBus);
    this.padFilter.connect(pad);
    const padWet = c.createGain();
    padWet.gain.value = 0.5;
    pad.connect(padWet).connect(this.verbIn);
    this.g = { pad, drone: gain(this.musicBus), pulse: gain(this.musicBus), town: gain(this.ambBus), shop: gain(this.ambBus) };
    this.setLevels({});
    const b = this.bed;
    this.bed = 'off';
    this.setBed(b);
  }

  /** The continuous voices of every bed (their levels are the layer gains). */
  private startVoices(): void {
    const c = this.ctx!;
    if (this.running) return;
    this.running = true;
    if (c.state !== 'running') void c.resume().catch(() => undefined);
    const keep = <T extends AudioScheduledSourceNode>(s: T): T => {
      this.sources.push(s);
      s.start();
      return s;
    };
    const lfo = (rate: number, depth: number, target: AudioParam) => {
      const o = c.createOscillator();
      o.frequency.value = rate;
      const g = c.createGain();
      g.gain.value = depth;
      o.connect(g).connect(target);
      keep(o);
    };
    // Drone: A1 and E2, sawtooth through a slowly breathing low-pass, a sine an octave under.
    const dlp = c.createBiquadFilter();
    dlp.type = 'lowpass';
    dlp.frequency.value = 240;
    dlp.Q.value = 2;
    dlp.connect(this.g.drone);
    lfo(0.045, 110, dlp.frequency);
    for (const [f, d, v] of [[55, -4, 0.5], [55, 5, 0.5], [82.41, 3, 0.28]] as const) {
      const o = c.createOscillator();
      o.type = 'sawtooth';
      o.frequency.value = f;
      o.detune.value = d;
      const g = c.createGain();
      g.gain.value = v;
      o.connect(g).connect(dlp);
      keep(o);
    }
    const sub = c.createOscillator();
    sub.frequency.value = 55;
    const sg = c.createGain();
    sg.gain.value = 0.55;
    sub.connect(sg).connect(this.g.drone);
    keep(sub);
    // Air: band-passed noise sweeping slowly, very low, under the pads.
    const air = this.loop(this.noise);
    const abp = c.createBiquadFilter();
    abp.type = 'bandpass';
    abp.frequency.value = 1600;
    abp.Q.value = 0.8;
    const ag = c.createGain();
    ag.gain.value = 0.05;
    air.connect(abp).connect(ag).connect(this.g.pad);
    lfo(0.03, 700, abp.frequency);
    keep(air);
    // The town beyond the wall: a low traffic hum and wind.
    const hum = this.loop(this.brown);
    const hlp = c.createBiquadFilter();
    hlp.type = 'lowpass';
    hlp.frequency.value = 340;
    const hg = c.createGain();
    hg.gain.value = 0.16;
    hum.connect(hlp).connect(hg).connect(this.g.town);
    keep(hum);
    const wind = this.loop(this.noise);
    const wlp = c.createBiquadFilter();
    wlp.type = 'lowpass';
    wlp.frequency.value = 520;
    const wg = c.createGain();
    wg.gain.value = 0.05;
    wind.connect(wlp).connect(wg).connect(this.g.town);
    lfo(0.07, 0.035, wg.gain);
    keep(wind);
    // The workshop: room tone, the ventilation's rush and its mains hum.
    const room = this.loop(this.brown);
    const rlp = c.createBiquadFilter();
    rlp.type = 'lowpass';
    rlp.frequency.value = 150;
    const rg = c.createGain();
    rg.gain.value = 0.3;
    room.connect(rlp).connect(rg).connect(this.g.shop);
    keep(room);
    const vent = this.loop(this.noise);
    const vbp = c.createBiquadFilter();
    vbp.type = 'bandpass';
    vbp.frequency.value = 520;
    vbp.Q.value = 1.1;
    const vg = c.createGain();
    vg.gain.value = 0.07;
    vent.connect(vbp).connect(vg).connect(this.g.shop);
    keep(vent);
    for (const [f, v] of [[50, 0.03], [100, 0.016], [150, 0.006]] as const) {
      const o = c.createOscillator();
      o.frequency.value = f;
      const g = c.createGain();
      g.gain.value = v;
      o.connect(g).connect(this.g.shop);
      keep(o);
    }
    // The scheduler: chords, the pulse and the occasional sounds.
    const now = c.currentTime;
    this.nextChord = now + 0.05;
    this.nextPulse = now + 3;
    this.nextEvent = { shimmer: now + 6, car: now + 3, horn: now + 25, clank: now + 2.5, hiss: now + 9 };
    this.timer = window.setInterval(() => this.schedule(), 250);
  }

  private stopVoices(): void {
    if (!this.running) return;
    this.running = false;
    clearInterval(this.timer);
    for (const s of this.sources) {
      try {
        s.stop();
      } catch {
        // already stopped
      }
      s.disconnect();
    }
    this.sources = [];
    void this.ctx?.suspend().catch(() => undefined);
  }

  private schedule(): void {
    const c = this.ctx!;
    const now = c.currentTime;
    // Written 3 s ahead: the title screen loads the game behind it, and a loading step can hold the page (and this
    // timer) for well over a second. The beds change by their gains, so writing far ahead costs nothing in response.
    const ahead = now + 3;
    // A hold longer than that: what fell due starts now, swelling in, rather than late with its envelope cut short.
    if (this.nextChord < now) this.nextChord = now + 0.05;
    if (this.nextPulse < now) this.nextPulse = now + 0.05;
    const m = MIX[this.bed];
    while (this.nextChord < ahead) {
      this.chord(this.nextChord, CHORDS[this.chordIdx % CHORDS.length]);
      this.chordIdx += 1;
      this.nextChord += CHORD_LEN;
    }
    while (this.nextPulse < ahead) {
      this.pulse(this.nextPulse);
      this.nextPulse += 2.62;
    }
    const e = this.nextEvent;
    if (e.shimmer < ahead) {
      this.shimmer(e.shimmer);
      e.shimmer += 7 + Math.random() * 9;
    }
    if (e.car < ahead) {
      if (m.town > 0) this.carPass(e.car);
      e.car += 5 + Math.random() * 9;
    }
    if (e.horn < ahead) {
      if (m.town > 0 && Math.random() < 0.4) this.horn(e.horn);
      e.horn += 22 + Math.random() * 30;
    }
    if (e.clank < ahead) {
      if (m.shop > 0) this.clank(e.clank);
      e.clank += 4 + Math.random() * 8;
    }
    if (e.hiss < ahead) {
      if (m.shop > 0) this.hiss(e.hiss);
      e.hiss += 12 + Math.random() * 16;
    }
  }

  /** A pad chord: two detuned saws per note, a slow swell and a long release overlapping the next. */
  private chord(t: number, notes: number[]): void {
    const c = this.ctx!;
    const env = c.createGain();
    env.gain.setValueAtTime(0, t);
    env.gain.linearRampToValueAtTime(1, t + 3.8);
    env.gain.setValueAtTime(1, t + CHORD_LEN - 1);
    env.gain.linearRampToValueAtTime(0, t + CHORD_LEN + 3.5);
    env.connect(this.padFilter);
    const end = t + CHORD_LEN + 3.6;
    notes.forEach((n, i) => {
      for (const d of [-7, 6]) {
        const o = c.createOscillator();
        o.type = i === 0 ? 'triangle' : 'sawtooth';
        o.frequency.value = hz(n);
        o.detune.value = d + (Math.random() - 0.5) * 3;
        const g = c.createGain();
        g.gain.value = (i === 0 ? 0.11 : 0.05) / Math.sqrt(notes.length);
        o.connect(g).connect(env);
        o.start(t);
        o.stop(end);
      }
    });
    window.setTimeout(() => env.disconnect(), (end - c.currentTime + 0.5) * 1000);
  }

  /** The pulse: a soft sub thump, like a slow heart (title only). */
  private pulse(t: number): void {
    const c = this.ctx!;
    for (const [dt, v] of [[0, 1], [0.32, 0.55]] as const) {
      const o = c.createOscillator();
      o.frequency.setValueAtTime(62, t + dt);
      o.frequency.exponentialRampToValueAtTime(38, t + dt + 0.35);
      const g = c.createGain();
      g.gain.setValueAtTime(0, t + dt);
      g.gain.linearRampToValueAtTime(0.35 * v, t + dt + 0.012);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dt + 0.45);
      o.connect(g).connect(this.g.pulse);
      o.start(t + dt);
      o.stop(t + dt + 0.5);
    }
  }

  /** Struck-metal partials far away in the reverb (the music's glint). */
  private shimmer(t: number): void {
    const c = this.ctx!;
    const base = [880, 987.8, 1318.5, 659.3][Math.floor(Math.random() * 4)];
    const g = c.createGain();
    g.gain.value = 0;
    g.connect(this.verbIn);
    const lvl = MIX[this.bed].pad * 0.05;
    for (const [k, a] of [[1, 1], [2.76, 0.4], [5.4, 0.18]] as const) {
      const o = c.createOscillator();
      o.frequency.value = base * k;
      const e = c.createGain();
      e.gain.setValueAtTime(0, t);
      e.gain.linearRampToValueAtTime(lvl * a * this.lv.music, t + 0.01);
      e.gain.exponentialRampToValueAtTime(0.0001, t + 4.5);
      o.connect(e).connect(this.verbIn);
      o.start(t);
      o.stop(t + 4.6);
    }
  }

  /** A car going by on the road beyond the wall: a filtered whoosh panning across. */
  private carPass(t: number): void {
    const c = this.ctx!;
    const s = this.src(this.brown);
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.setValueAtTime(380, t);
    bp.frequency.linearRampToValueAtTime(720, t + 2);
    bp.frequency.linearRampToValueAtTime(420, t + 4.4);
    bp.Q.value = 0.9;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.16, t + 2);
    g.gain.linearRampToValueAtTime(0, t + 4.4);
    const p = c.createStereoPanner();
    const dir = Math.random() < 0.5 ? -1 : 1;
    p.pan.setValueAtTime(-0.8 * dir, t);
    p.pan.linearRampToValueAtTime(0.8 * dir, t + 4.4);
    s.connect(bp).connect(g).connect(p).connect(this.g.town);
    s.start(t, Math.random() * 2);
    s.stop(t + 4.5);
  }

  private horn(t: number): void {
    const c = this.ctx!;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 700;
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(0.03, t + 0.04);
    g.gain.setValueAtTime(0.03, t + 0.38);
    g.gain.linearRampToValueAtTime(0, t + 0.5);
    lp.connect(g).connect(this.g.town);
    const w = c.createGain();
    w.gain.value = 0.6;
    g.connect(w).connect(this.verbIn);
    for (const f of [392, 494]) {
      const o = c.createOscillator();
      o.type = 'square';
      o.frequency.value = f;
      o.connect(lp);
      o.start(t);
      o.stop(t + 0.55);
    }
  }

  /** Somewhere in the workshop: a spanner dropped, a ratchet, a panel knocked. */
  private clank(t: number): void {
    const c = this.ctx!;
    const p = c.createStereoPanner();
    p.pan.value = (Math.random() - 0.5) * 1.6;
    const lp = c.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 2200;
    const out = c.createGain();
    out.gain.value = 1;
    out.connect(lp).connect(p).connect(this.g.shop);
    const w = c.createGain();
    w.gain.value = 0.9;
    p.connect(w).connect(this.verbIn);
    const kind = Math.random();
    if (kind < 0.5) {
      const base = 240 + Math.random() * 260;
      for (const [k, a] of [[1, 0.06], [2.32, 0.04], [4.1, 0.025], [6.7, 0.012]] as const) this.tone(out, t, base * k, base * k, 0.5 + Math.random() * 0.5, a, 'sine');
      this.burst(out, t, { f: 2400, q: 2, dur: 0.02, vol: 0.06 });
    } else if (kind < 0.8) {
      const n = 6 + Math.floor(Math.random() * 6);
      for (let i = 0; i < n; i += 1) this.burst(out, t + i * 0.055, { f: 3200, q: 5, dur: 0.012, vol: 0.05 });
    } else {
      this.burst(out, t, { f: 200, q: 0.8, dur: 0.25, vol: 0.12, buf: this.brown });
      this.tone(out, t, 120, 80, 0.3, 0.05, 'sine');
    }
    window.setTimeout(() => out.disconnect(), 3000);
  }

  /** An air line hissing for a moment. */
  private hiss(t: number): void {
    const o = this.ctx!.createGain();
    o.connect(this.g.shop);
    this.burst(o, t, { f: 5200, q: 0.7, dur: 1.1, vol: 0.025, attack: 0.15 });
    window.setTimeout(() => o.disconnect(), 3000);
  }

  // ------------------------------------------------------------ helpers

  private tone(out: AudioNode, t: number, f0: number, f1: number, dur: number, vol: number, type: OscillatorType, attack = 0.004, lowpass = 0): void {
    const c = this.ctx!;
    const o = c.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(Math.max(1, f1), t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur + attack);
    if (lowpass) {
      const lp = c.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = lowpass;
      o.connect(lp).connect(g);
    } else o.connect(g);
    g.connect(out);
    o.start(t);
    o.stop(t + dur + attack + 0.05);
  }

  private burst(out: AudioNode, t: number, o: { f: number; q: number; dur: number; vol: number; attack?: number; buf?: AudioBuffer }): void {
    const c = this.ctx!;
    const s = this.src(o.buf ?? this.noise);
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = o.f;
    bp.Q.value = o.q;
    const g = c.createGain();
    const a = o.attack ?? 0.002;
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(o.vol, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + o.dur);
    s.connect(bp).connect(g).connect(out);
    s.start(t, Math.random() * 1.5);
    s.stop(t + a + o.dur + 0.05);
  }

  /** A filtered noise sweep (whooshes). */
  private sweep(out: AudioNode, t: number, f0: number, f1: number, dur: number, vol: number): void {
    const c = this.ctx!;
    const s = this.src(this.noise);
    const bp = c.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.3;
    bp.frequency.setValueAtTime(f0, t);
    bp.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const g = c.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(vol, t + dur * 0.45);
    g.gain.linearRampToValueAtTime(0, t + dur);
    s.connect(bp).connect(g).connect(out);
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
  }

  private src(buf: AudioBuffer): AudioBufferSourceNode {
    const s = this.ctx!.createBufferSource();
    s.buffer = buf;
    return s;
  }

  private loop(buf: AudioBuffer): AudioBufferSourceNode {
    const s = this.src(buf);
    s.loop = true;
    return s;
  }

  private makeNoise(brown: boolean): AudioBuffer {
    const c = this.ctx!;
    const len = c.sampleRate * 4;
    const b = c.createBuffer(1, len, c.sampleRate);
    const d = b.getChannelData(0);
    let last = 0;
    for (let i = 0; i < len; i += 1) {
      const w = Math.random() * 2 - 1;
      if (brown) {
        last = (last + 0.02 * w) / 1.02;
        d[i] = last * 3.5;
      } else d[i] = w * 0.5;
    }
    // Seamless loop: crossfade the ends.
    const f = Math.floor(c.sampleRate * 0.05);
    for (let i = 0; i < f; i += 1) {
      const k = i / f;
      d[i] = d[i] * k + d[len - f + i] * (1 - k);
    }
    return b;
  }

  private impulse(seconds: number, decay: number): AudioBuffer {
    const c = this.ctx!;
    const len = Math.floor(c.sampleRate * seconds);
    const b = c.createBuffer(2, len, c.sampleRate);
    for (let ch = 0; ch < 2; ch += 1) {
      const d = b.getChannelData(ch);
      for (let i = 0; i < len; i += 1) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** decay * 0.5;
    }
    return b;
  }
}
