// Campus Quest's spoken fight and crowd lines, GTA-style: people shout as they square up, crow when they win, beg when
// they lose, yelp when hit, and the crowd eggs a fight on; the player has a few lines too. ElevenLabs recordings (one
// take per voice, split per line by scripts/voice-split.mjs: public/assets/audio/voices/fight/, manifest.json; lines in
// scripts/fight-voices.json): M young men, F young women, G the guards (Nepali-accented English), P the player.
//
// Each line is its own sample; saying one plays it where the speaker stands and shows its words in a bubble (the
// game's barks). A speaker never talks over themself, the same line never comes twice running, and no more than three
// voices talk at once. Loaded with the fight library (the first fight, or a quiet moment in play).

import * as THREE from 'three';
import type { AudioEngine } from '../audio/audio.ts';
import { assetUrl } from '../render/textures.ts';

export type VoiceId = 'M' | 'F' | 'G' | 'P';
interface Line {
  key: string;
  cat: string;
  text: string;
  file: string;
  dur: number;
}

export class FightVoices {
  private audio: AudioEngine;
  private bark: (at: THREE.Vector3, text: string) => void;
  private lines = new Map<string, Line[]>();
  private loading: Promise<void> | null = null;
  private last = new Map<string, string>();
  /** When each speaker (a person, the player) may talk again, and when the lines now playing end. */
  private busy = new WeakMap<object, number>();
  private talking: number[] = [];
  private t = 0;

  constructor(audio: AudioEngine, bark: (at: THREE.Vector3, text: string) => void) {
    this.audio = audio;
    this.bark = bark;
  }

  get ready(): boolean {
    return this.lines.size > 0;
  }

  load(): Promise<void> {
    this.loading ??= fetch(assetUrl('audio/voices/fight/manifest.json'))
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`${r.status}`))))
      .then(async (m: Record<string, Line[]>) => {
        const all: Promise<void>[] = [];
        for (const [voice, list] of Object.entries(m)) {
          for (const l of list) {
            const k = `${voice}:${l.cat}`;
            if (!this.lines.has(k)) this.lines.set(k, []);
            all.push(this.audio.loadSamples(`fv:${l.key}`, [{ url: assetUrl(`audio/voices/fight/${l.file}`) }]).then(() => {
              this.lines.get(k)!.push(l);
            }));
          }
        }
        await Promise.allSettled(all);
      })
      .catch((err: unknown) => console.warn('[voices] fight lines:', err));
    return this.loading;
  }

  /** Time passing (for the cooldowns). */
  update(dt: number): void {
    this.t += dt;
    this.talking = this.talking.filter((end) => end > this.t);
  }

  /** Has `voice` any `cat` lines? */
  has(voice: VoiceId, cat: string): boolean {
    return !!this.lines.get(`${voice}:${cat}`)?.length;
  }

  /**
   * `who` (any object: a person, the player) says a `cat` line in `voice` at `at`: the recording, and its words in a
   * bubble. False (nothing said) when the lines aren't loaded, the speaker is still talking, or three already are.
   */
  say(who: object, voice: VoiceId, cat: string, at: THREE.Vector3, o: { gain?: number; bubble?: boolean } = {}): boolean {
    const list = this.lines.get(`${voice}:${cat}`);
    if (!list?.length) return false;
    if ((this.busy.get(who) ?? 0) > this.t || this.talking.length >= 3) return false;
    const k = `${voice}:${cat}`;
    let pool = list.filter((l) => l.key !== this.last.get(k));
    if (!pool.length) pool = list;
    const line = pool[Math.floor(Math.random() * pool.length)];
    this.last.set(k, line.key);
    this.audio.playSample(`fv:${line.key}`, at, { gain: o.gain ?? 1.15, ref: 4, rolloff: 1.1, room: 0.06 });
    if (o.bubble !== false) this.bark(at, line.text);
    this.busy.set(who, this.t + line.dur + 0.6);
    this.talking.push(this.t + line.dur);
    return true;
  }
}
