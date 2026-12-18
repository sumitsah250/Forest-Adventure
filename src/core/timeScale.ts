// Game time for cinematic moments: hit-stops (time held still for a few frames on a big impact) and slow motion
// (eased in, held, eased back out). One factor for everything the frame advances with: physics steps,
// animation, particles. The game multiplies its frame time by step(rdt) and nothing else needs to know.
//
//   const time = new TimeScale();
//   time.hitStop(0.09);                       // a heavy landing: 90 ms of stillness
//   time.slowMo({ seconds: 1.2, scale: 0.3 }); // a near miss: 1.2 s at 30 % speed
//   const dt = rdt * time.step(rdt);           // each frame, from the real frame time

export interface SlowMoOptions {
  /** Real seconds the slow motion lasts, ease-in and ease-out included. */
  seconds: number;
  /** Speed while slowed (0..1; default 0.3). */
  scale?: number;
  /** Real seconds to slow down (default 0.12) and to come back up to speed (default 0.25). */
  easeIn?: number;
  easeOut?: number;
}

const smooth = (u: number) => {
  const t = Math.min(1, Math.max(0, u));
  return t * t * (3 - 2 * t);
};

export class TimeScale {
  /** Real seconds of stillness left. */
  private stop = 0;
  /** The slow motion running: real seconds into it, how long, how slow, how it eases. */
  private t = 0;
  private len = 0;
  private scale = 1;
  private easeIn = 0.12;
  private easeOut = 0.25;
  /** Off: hit-stops and slow motion do nothing (Settings, or a test that needs real time). */
  enabled = true;
  /** The factor last returned. */
  value = 1;

  /** Holds time still for `seconds` (real); a longer one already running is kept. 0.08-0.15 s reads as weight. */
  hitStop(seconds: number): void {
    if (!this.enabled) return;
    this.stop = Math.max(this.stop, Math.min(seconds, 0.3));
  }

  /** Slow motion; a slower or longer one already running is kept (the stronger of the two wins). */
  slowMo(o: SlowMoOptions): void {
    if (!this.enabled) return;
    const scale = Math.min(1, Math.max(0.05, o.scale ?? 0.3));
    const left = this.len - this.t;
    if (left > 0 && left >= o.seconds && this.scale <= scale) return;
    // Already slowed: carry on from the current speed instead of easing in again from full speed.
    const already = left > 0 && this.t >= this.easeIn;
    this.len = o.seconds;
    this.scale = Math.min(scale, left > 0 ? this.scale : 1);
    this.easeIn = already ? 0 : Math.min(o.easeIn ?? 0.12, o.seconds / 3);
    this.easeOut = Math.min(o.easeOut ?? 0.25, o.seconds / 2);
    this.t = 0;
  }

  /** Slowed or held at all right now. */
  get active(): boolean {
    return this.stop > 0 || this.t < this.len;
  }

  /** Clears any hit-stop or slow motion (a cutscene starts, the game pauses). */
  clear(): void {
    this.stop = 0;
    this.t = this.len = 0;
    this.value = 1;
  }

  /** Advances by `rdt` real seconds and returns the factor for this frame's game time (0 while held still). */
  step(rdt: number): number {
    if (this.stop > 0) {
      this.stop = Math.max(0, this.stop - rdt);
      this.value = 0;
      return 0;
    }
    let k = 1;
    if (this.t < this.len) {
      this.t = Math.min(this.len, this.t + rdt);
      const inK = this.easeIn > 0 ? smooth(this.t / this.easeIn) : 1;
      const outK = this.easeOut > 0 ? smooth((this.len - this.t) / this.easeOut) : 1;
      k = 1 + (this.scale - 1) * Math.min(inK, outK);
    }
    this.value = k;
    return k;
  }
}
