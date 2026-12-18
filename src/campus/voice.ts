// Spoken lines: the story's conversation cards, radio calls and cutscene lines read aloud, each character in a
// voice and accent of their own, with the browser's own speech (the Web Speech API: no files, no network of ours).
//
// Each speaker keeps one voice:
//  - Every character gets a voice nobody else has, with a different accent where the browser offers one:
//    Jay Indian English, Asha British, Lucia Singaporean, Mama Filipino, Krishna Dai Hong Kong, MITRA
//    American, and so on (CAST below). A character takes the first free voice down their own list, an accent
//    nobody has yet before one already taken. Voices are handed out in a fixed order (the leads first), so a
//    character sounds the same every time, whoever speaks first.
//  - Natural voices come first: Edge's "Online (Natural)" voices (and other neural ones), then Google's network
//    voices, then the older system voices.
//  - The register follows the body the game gives the character (a lower voice for the matt, character5 and
//    Sumit models, a higher one for amber, woman01 and megane), never a guess from a name.
//  - Pace and pitch stay close to normal (a pitch pushed far from 1 is what makes a voice sound synthetic). Only
//    where two characters must share a voice (a browser with few voices) do pitch and pace set them apart.
//
// How many accents there are depends on the browser: Edge has natural voices in more than a dozen Englishes;
// Chrome on Windows has Google's US and UK voices and the Windows ones; with only US voices, everyone is American.
//
// A line stops when its card is skipped or the next one starts; documents are never read out.
//
// Story 2 has recordings of its lines instead (voiceClips.ts, ElevenLabs voices): these voices read only a line that
// has none (one reworded since it was recorded), and stories 1 and 3.

export type VoiceKind = 'talk' | 'radio' | 'mitra';

type Register = 'low' | 'high';

interface CastVoice {
  /** Accents in order of preference (BCP 47 English locales: IN India, SG Singapore, PH Philippines...). */
  accents: string[];
  /** Pace (1 normal): character, kept close to 1. */
  rate: number;
  /** Pitch nudge (1 normal), small. */
  pitch: number;
  /** The register when the body says nothing (MITRA has no body). */
  register?: Register;
}

/**
 * The cast, in the order voices are handed out (the leads first, so they get their first choice). Story 3's
 * four and MITRA, story 2's Sumit, Krishna Dai, then the people of stories 1 and 2.
 */
const CAST: [string, CastVoice][] = [
  ['raju', { accents: ['en-IN', 'en-GB', 'en-IE', 'en-AU'], rate: 1.06, pitch: 1.02 }],
  ['asha', { accents: ['en-GB', 'en-IE', 'en-IN', 'en-US'], rate: 1.04, pitch: 1 }],
  ['pema', { accents: ['en-SG', 'en-PH', 'en-NZ', 'en-IE', 'en-GB', 'en-AU'], rate: 0.97, pitch: 0.98 }],
  ['bahadur', { accents: ['en-PH', 'en-SG', 'en-KE', 'en-HK', 'en-ZA', 'en-GB'], rate: 0.93, pitch: 0.96 }],
  ['mitra', { accents: ['en-US', 'en-GB', 'en-CA'], rate: 1, pitch: 1, register: 'high' }],
  ['krishna', { accents: ['en-HK', 'en-KE', 'en-TZ', 'en-ZA', 'en-AU', 'en-GB'], rate: 0.97, pitch: 1 }],
  ['sumit', { accents: ['en-IE', 'en-GB', 'en-AU', 'en-IN'], rate: 1, pitch: 1 }],
  ['dhungana', { accents: ['en-ZA', 'en-GB', 'en-AU'], rate: 0.97, pitch: 1 }],
  ['bhattarai', { accents: ['en-AU', 'en-NZ', 'en-GB'], rate: 1, pitch: 1 }],
  ['chhetri', { accents: ['en-KE', 'en-ZA', 'en-GB'], rate: 0.98, pitch: 1 }],
  ['khanal', { accents: ['en-NZ', 'en-AU', 'en-CA', 'en-IE'], rate: 0.98, pitch: 1 }],
  ['bhurtyal', { accents: ['en-CA', 'en-NZ', 'en-US'], rate: 1, pitch: 1 }],
  ['tiwari', { accents: ['en-TZ', 'en-NZ', 'en-KE', 'en-GB'], rate: 0.98, pitch: 1 }],
  ['chief', { accents: ['en-NG', 'en-KE', 'en-GB'], rate: 0.95, pitch: 1 }],
  ['shrestha', { accents: ['en-ZA', 'en-GB'], rate: 0.98, pitch: 1 }],
  ['karki', { accents: ['en-AU', 'en-GB'], rate: 1, pitch: 1 }],
];
const CAST_MAP = new Map(CAST);

const LOW_BODIES = new Set(['matt', 'character5', 'sumit']);
const HIGH_BODIES = new Set(['amber', 'woman01', 'megane']);

/**
 * The register of a voice, from its name: Edge's and Windows' voice names, Google's labels. Edge's natural voices
 * are named after a person ("Microsoft Prabhat Online (Natural) - English (India)").
 */
const HIGH_NAMES = /female|woman|heera|neerja|kalpana|swara|aditi|raveena|ananya|zira|susan|hazel|catherine|linda|aria|jenny|michelle|sonia|libby|maisie|natasha|clara|emily|molly|rosa|luna|leah|asilia|ezinne|imani|yan\b|ana\b|ava|emma|samantha|karen|moira|tessa|veena|isha|priya|sara|nancy|elizabeth|google us english/i;
const LOW_NAMES = /\bmale\b|\bman\b|ravi|prabhat|hemant|madhur|kunal|rishi|david|mark|george|james|guy|ryan|thomas|christopher|eric|roger|steffan|andrew|brian|daniel|alex|fred|oliver|arthur|william|liam|connor|mitchell|wayne|luke|chilemba|abeo|elimu|sam\b/i;

/** Children's voices (Edge's Ana and Maisie): nobody in these stories. */
const CHILD = /\b(ana|maisie)\b/i;

/** Letters read as letters (or the speech engine says "work" for WRC). */
const SPELL: [RegExp, string][] = [
  [/\bWRC\b/g, 'W R C'], [/\bKES\b/g, 'K E S'], [/\bRIC\b/g, 'R I C'], [/\bGNSS\b/g, 'G N S S'], [/\bCS\b/g, 'C S'],
  [/\bPC-(\d+)/g, 'P C $1'], [/\bAI\b/g, 'A I'], [/\bMITRA\b/g, 'Mitra'], [/\bIOE\b/g, 'I O E'],
];

interface Picked {
  voice: SpeechSynthesisVoice | null;
  rate: number;
  pitch: number;
}

export class Voices {
  private readonly synth: SpeechSynthesis | null = typeof speechSynthesis === 'undefined' ? null : speechSynthesis;
  private voices: SpeechSynthesisVoice[] = [];
  private readonly picked = new Map<string, Picked>();
  /** How many speakers each voice has been given (to share the least-used one when they run out). */
  private readonly uses = new Map<SpeechSynthesisVoice, number>();
  /** How many speakers have each accent (so each character gets one nobody else has, where there are enough). */
  private readonly accents = new Map<string, number>();
  private readonly volume: () => number;
  private readonly bodyOf: (id: string) => string | undefined;

  /** `volume`: 0..1 (0: off). `bodyOf`: the body model a cast id wears (for the register). */
  constructor(volume: () => number, bodyOf: (id: string) => string | undefined) {
    this.volume = volume;
    this.bodyOf = bodyOf;
    if (!this.synth) return;
    this.load();
    this.synth.addEventListener?.('voiceschanged', () => this.load());
  }

  /** Speech is available on this browser (and has an English voice). */
  get available(): boolean {
    return !!this.synth && this.voices.length > 0;
  }

  /** Who sounds like what (tests, and the voice check in the settings). */
  get cast(): { id: string; voice: string; accent: string }[] {
    return [...this.picked].map(([id, p]) => ({ id, voice: p.voice?.name ?? '(browser default)', accent: p.voice?.lang ?? '' }));
  }

  /** Reads `text` as `id` (a cast id, or a name for anyone else). Returns whether it is speaking. */
  speak(id: string | undefined, name: string, kind: VoiceKind, text: string): boolean {
    const vol = this.volume();
    if (!this.synth || vol <= 0.001 || !text.trim()) return false;
    if (!this.voices.length) this.load();
    const p = this.pick(id ?? name, kind);
    this.synth.cancel();
    const u = new SpeechSynthesisUtterance(this.clean(text));
    if (p.voice) {
      u.voice = p.voice;
      u.lang = p.voice.lang;
    } else u.lang = 'en-IN';
    // On the radio, a touch quicker, as people talk on one.
    u.rate = p.rate * (kind === 'radio' ? 1.03 : 1);
    u.pitch = p.pitch;
    u.volume = Math.min(1, vol);
    this.synth.speak(u);
    return true;
  }

  /** Stops whatever is being said (a card skipped, the game paused). */
  hush(): void {
    this.synth?.cancel();
  }

  /** The browser's English voices, natural ones first; the cast handed their voices in order. */
  private load(): void {
    if (!this.synth) return;
    const all = this.synth.getVoices().filter((v) => /^en/i.test(v.lang) && !CHILD.test(v.name));
    if (!all.length) return;
    this.voices = all.sort((a, b) => quality(b) - quality(a));
    this.picked.clear();
    this.uses.clear();
    this.accents.clear();
    // The leads first, so each gets the first free voice down their own list (only people in this story).
    for (const [id] of CAST) if (id === 'mitra' || this.bodyOf(id)) this.pick(id, id === 'mitra' ? 'mitra' : 'talk');
  }

  private clean(text: string): string {
    let t = text.replace(/[·•|]/g, ', ').replace(/[—–]/g, ', ').replace(/…/g, '...').replace(/[✓✦◈◆★☆▼]/g, '');
    for (const [re, s] of SPELL) t = t.replace(re, s);
    return t.replace(/\s+/g, ' ').trim();
  }

  private pick(key: string, kind: VoiceKind): Picked {
    const known = this.picked.get(key);
    if (known) return known;
    const cast = CAST_MAP.get(key);
    const h = hashOf(key);
    const body = this.bodyOf(key);
    const register: Register = body && LOW_BODIES.has(body) ? 'low' : body && HIGH_BODIES.has(body) ? 'high' : cast?.register ?? (kind === 'mitra' ? 'high' : h % 2 ? 'low' : 'high');
    // Anyone not in the cast list: any accent, their own if one is free.
    const accents = cast?.accents ?? [];
    let voice: SpeechSynthesisVoice | null = null;
    let shared = false;
    if (this.voices.length) {
      const free = (v: SpeechSynthesisVoice) => !this.uses.get(v);
      const mine = (v: SpeechSynthesisVoice) => registerOf(v) === register;
      const neutral = (v: SpeechSynthesisVoice) => registerOf(v) === null;
      const accentRank = (v: SpeechSynthesisVoice) => {
        const i = accents.findIndex((a) => sameAccent(v.lang, a));
        return i < 0 ? accents.length : i;
      };
      const taken = (v: SpeechSynthesisVoice) => (this.accents.get(v.lang.replace('_', '-').toLowerCase()) ? 1 : 0);
      // An accent nobody has yet first, then the character's own preference, then quality (the list is sorted by
      // quality already, and a stable sort keeps that order).
      const byAccent = (list: SpeechSynthesisVoice[]) => [...list].sort((a, b) => taken(a) - taken(b) || accentRank(a) - accentRank(b));
      voice =
        byAccent(this.voices.filter((v) => free(v) && mine(v)))[0] ??
        byAccent(this.voices.filter((v) => free(v) && neutral(v)))[0] ??
        null;
      if (!voice) {
        // Everyone has a voice already: share the least-used one of the register (then of any).
        shared = true;
        const pool = this.voices.filter(mine).length ? this.voices.filter(mine) : this.voices;
        voice = [...pool].sort((a, b) => (this.uses.get(a) ?? 0) - (this.uses.get(b) ?? 0) || accentRank(a) - accentRank(b))[0];
      }
      this.uses.set(voice, (this.uses.get(voice) ?? 0) + 1);
      const accent = voice.lang.replace('_', '-').toLowerCase();
      this.accents.set(accent, (this.accents.get(accent) ?? 0) + 1);
    }
    let rate = cast?.rate ?? 0.98 + (h % 5) * 0.015;
    let pitch = cast?.pitch ?? 1;
    // A shared voice: pitch and pace set the speakers apart (within what still sounds like a person).
    if (shared && voice) {
      const n = (this.uses.get(voice) ?? 1) - 1;
      pitch *= [1, 0.9, 1.1, 0.85, 1.15][n % 5];
      rate *= [1, 0.95, 1.05, 0.92, 1.08][n % 5];
    }
    // No voice of the register at all (a browser with one voice): the pitch carries it, gently.
    if (voice && registerOf(voice) !== null && registerOf(voice) !== register) pitch *= register === 'low' ? 0.88 : 1.12;
    const out = { voice, rate, pitch };
    this.picked.set(key, out);
    return out;
  }
}

/** Natural and neural voices first, then Google's network voices, then the older system voices. */
function quality(v: SpeechSynthesisVoice): number {
  if (/natural|neural/i.test(v.name)) return 3;
  if (/online/i.test(v.name)) return 2.5;
  if (/google/i.test(v.name)) return 2;
  return v.localService ? 1 : 1.5;
}

function sameAccent(lang: string, accent: string): boolean {
  return lang.replace('_', '-').toLowerCase() === accent.toLowerCase();
}

function registerOf(v: SpeechSynthesisVoice): Register | null {
  if (HIGH_NAMES.test(v.name)) return 'high';
  if (LOW_NAMES.test(v.name)) return 'low';
  return null;
}

function hashOf(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i += 1) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}
