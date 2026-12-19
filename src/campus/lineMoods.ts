// How each recorded line of story 2 was acted, as the speaker's face. scripts/voice-direct.json maps a line as written
// ({name} unfilled, as scenes have it) to the text the recording was made from, with ElevenLabs' delivery tags in it:
// "[calm] You have one night. [short pause] Personally… I suggest sleep." Each tag that stands for a mood starts it
// where it comes in the line (its share of the letters said before it), and the scene shows it on the speaker's face
// (face.ts; only a model with face shape keys, Sumit's, can show one) as the line plays. A line with no tags, or none
// that is a mood, is said with a neutral face.

import DIRECTED from '../../scripts/voice-direct.json' with { type: 'json' };
import type { Mood } from '../character/face.ts';

/** Delivery tag -> mood. Tags for timing and sounds (pause, short pause) are no mood. */
const TAG_MOOD: Record<string, Mood> = {
  warmly: 'warm', gently: 'warm', politely: 'warm', friendly: 'warm', sweetly: 'warm', encouraging: 'warm', gratefully: 'warm', softly: 'warm',
  happy: 'happy', cheerfully: 'happy', pleased: 'happy', relieved: 'happy', excited: 'happy', proudly: 'happy', playfully: 'happy', 'pleasantly surprised': 'happy',
  laughs: 'laugh', chuckles: 'laugh',
  dryly: 'smug', mischievously: 'smug', sarcastic: 'smug', smoothly: 'smug', confident: 'smug', knowingly: 'smug', dismissively: 'smug',
  urgent: 'worried', tense: 'worried', nervous: 'worried', worried: 'worried', breathless: 'worried', hesitant: 'worried', uncertain: 'worried',
  concerned: 'worried', awkwardly: 'worried', sheepishly: 'worried', embarrassed: 'worried', 'trembling voice': 'worried', whispers: 'worried',
  sighs: 'sad', guilty: 'sad', conflicted: 'sad', pleading: 'sad', groans: 'sad',
  surprised: 'surprised', disbelief: 'surprised', alarmed: 'surprised', impressed: 'surprised',
  shouting: 'angry', frustrated: 'angry', impatient: 'angry', sternly: 'angry', menacing: 'angry',
  coldly: 'disgust', bitter: 'disgust',
  serious: 'serious', seriously: 'serious', focused: 'serious', firmly: 'serious', determined: 'serious', thoughtfully: 'serious',
  warning: 'serious', pointedly: 'serious', grimly: 'serious', gruffly: 'serious', 'deep voice': 'serious',
  calm: 'neutral', calmly: 'neutral', quietly: 'neutral', casually: 'neutral', curious: 'neutral', slowly: 'neutral', quickly: 'neutral',
  'matter of fact': 'neutral', briskly: 'neutral', bored: 'neutral',
};

/** A mood starting `at` (0..1) of the way through a line. */
export interface MoodCue {
  at: number;
  mood: Mood;
}

const cache = new Map<string, MoodCue[]>();

/** The moods a line (as written) was recorded with, in order. */
export function lineMoods(raw: string): MoodCue[] {
  const hit = cache.get(raw);
  if (hit) return hit;
  const cues: MoodCue[] = [];
  const directed = (DIRECTED as Record<string, string>)[raw];
  if (directed) {
    const total = directed.replace(/\[[^\]]*\]/g, '').trim().length || 1;
    const re = /\[([^\]]+)\]/g;
    let said = 0;
    let last = 0;
    for (let m = re.exec(directed); m; m = re.exec(directed)) {
      said += directed.slice(last, m.index).trim().length;
      last = m.index + m[0].length;
      const mood = TAG_MOOD[m[1].trim().toLowerCase()];
      if (mood) cues.push({ at: Math.min(1, said / total), mood });
    }
  }
  cache.set(raw, cues);
  return cues;
}

/** The mood `f` (0..1) of the way through a line: the last cue begun, or the first before it begins. */
export function moodAt(cues: MoodCue[], f: number): Mood {
  let mood: Mood = cues[0]?.mood ?? 'neutral';
  for (const c of cues) if (c.at <= f) mood = c.mood;
  return mood;
}
