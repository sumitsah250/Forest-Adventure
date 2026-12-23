// How far ahead a music sequencer writes its notes. The music runs on the audio clock, not the game's frames (the way
// big open-world games keep their score going through a hitch): a sequencer called once a frame writes every note that
// falls within the lookahead, and the audio thread plays them on time whatever the main thread is doing.
//
// A short lookahead keeps the music answering the game quickly (a layer coming in, a new mood). But a frame longer than
// the lookahead (a loading step, a garbage-collection pause, a shader compiling) leaves the sequencer with nothing
// written, and the beat stumbles. So the lookahead is adaptive: it is the floor while frames are smooth, stretches to
// cover the longest recent gap between frames twice over, and eases back as frames stay smooth (half-life HALF_LIFE).

const HALF_LIFE = 8;

export class Lookahead {
  /** The longest recent gap between calls (s, audio time), decaying. */
  private worst = 0;
  private last = -1;

  private readonly min: number;
  private readonly max: number;

  /** `min`: the lookahead while frames are smooth (s); `max`: the most it stretches to. */
  constructor(min: number, max: number) {
    this.min = min;
    this.max = max;
  }

  /** The lookahead (s) for this call; `now` is the audio clock (a suspended context adds no gap). */
  at(now: number): number {
    if (this.last >= 0) {
      // A gap over a second is the sequencer having been idle (not called), not a frame: it counts as one second.
      const gap = Math.min(1, Math.max(0, now - this.last));
      this.worst = Math.max(gap, this.worst * 0.5 ** (gap / HALF_LIFE));
    }
    this.last = now;
    return Math.min(this.max, Math.max(this.min, 2 * this.worst + 0.05));
  }

  /** The sequencer starts from silence: the time it sat idle is no hitch. */
  reset(): void {
    this.last = -1;
    this.worst = 0;
  }
}

/**
 * The notes a sequencer has written ahead that have not started yet. A change of section (a new mood, the race's
 * green light) cancels them, so the old section does not play on over the new one for a lookahead's worth.
 */
export class Pending {
  private list: { n: AudioScheduledSourceNode; t: number }[] = [];
  /** True while the sequencer writes its notes: only those are kept (stingers and one-offs always play out). */
  on = false;

  /** Starts `n` at `t` (offset and length as AudioBufferSourceNode.start takes them), kept if the sequencer is writing. */
  start(n: AudioScheduledSourceNode, t: number, offset?: number, dur?: number): void {
    if (offset === undefined) n.start(t);
    else (n as AudioBufferSourceNode).start(t, offset, dur);
    if (this.on) this.list.push({ n, t });
  }

  /** Forgets the notes that have started (once a frame). */
  prune(now: number): void {
    if (this.list.length) this.list = this.list.filter((p) => p.t > now);
  }

  /** Cancels every written note that has not started by `now` (a stop before the start: it never plays). */
  cancel(now: number): void {
    for (const p of this.list) {
      if (p.t <= now) continue;
      try {
        p.n.stop(now);
      } catch {
        // Already stopped.
      }
    }
    this.list = [];
  }
}
