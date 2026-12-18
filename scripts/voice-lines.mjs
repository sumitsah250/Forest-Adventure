// Story 2's spoken lines and their recordings (ElevenLabs voices, one per character).
//
//   node scripts/voice-lines.mjs                 what is recorded, what is missing, and the credits to record it
//   node scripts/voice-lines.mjs --pending       the missing lines as JSON: key, speaker, voice, and the text to send
//   node scripts/voice-lines.mjs --manifest      writes public/assets/audio/voices/v2/manifest.json from the files
//                                                on disk, and lists recordings of lines that no longer exist
//
// A recording is public/assets/audio/voices/v2/<cast id>/<key>.mp3, the key from src/campus/voiceKey.ts (the speaker
// and the line as written, {name} unfilled). Change a line's wording and its old recording simply stops matching:
// the game reads that line with the browser's voice until it is recorded again.
//
// Every line goes through every place story 2 speaks: talk and radio steps, scenes, choices, riddles, cutscene subtitles,
// the interludes, MITRA's spotted lines, Krishna Dai's long wait, Asha's handed-over clues and the shard riddles.

import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = (p) => import(pathToFileURL(join(root, p)).href);
const v2 = await load('src/campus/story/v2/index.ts');
const { CUTSCENES } = await load('src/campus/story/v2/cutscenes.ts');
const { SCENES, TEST_SCENES } = await load('src/campus/story/v2/scenes.ts');
const v1 = await load('src/campus/story/v1.ts');
const { voiceKey } = await load('src/campus/voiceKey.ts');

export const DIR = join(root, 'public/assets/audio/voices/v2');
/** The model every line is recorded with (half a credit a character). */
export const MODEL = 'eleven_turbo_v2_5';

/**
 * Who speaks with which ElevenLabs voice: each character a voice nobody else has, matched to the character's age and
 * manner (cast.ts). The people speak fluent English with a light Indian accent (the user's choice, 2026-12-10: the
 * library voices described as neutral, mild or slight), the nearest the library has to English as spoken in Pokhara.
 */
export const CAST = {
  mitra: { voice: 'Pinky - Calm, Sweet AI Assistant', id: 'a2NehSOz92ZlsCuEMmoO' },
  asha: { voice: 'Sonal - Premium Indian English Voice', id: 'NyZqLdjqUb8SpOUKIlWT' },
  sumit: { voice: 'Kabir - Warm Baritone Narrator', id: 'RFCzmMZyMwlVywrn2RLO' },
  raju: { voice: 'Rahul S - Natural Warm Indian English', id: 'txk8uOzZ0iCh0B9mFSRG' },
  krishna: { voice: 'Shobhit - Gentle English in Indian Accent', id: 'RC0x4iZi3WQKkwkGubnK' },
  bahadur: { voice: 'Kushal\'s Voice (neutral, deep)', id: '8sWH93U9U0KfEJZdaI8Z' },
  dhungana: { voice: 'Rishab - Warm Documentary Narrator', id: 'MTqBov4zzTaS7e2ZO6wS' },
  bhattarai: { voice: 'Harish - Professional, Indian, neutral', id: 'ATYMJR0SnaN1mSrsnZEi' },
  chhetri: { voice: 'Prashant Nair - Warm Indian Narrator', id: 'XWBnHn9U9jH8OYZ1nfdO' },
  khanal: { voice: 'Anya - Neutral Indian Professional', id: 'gYf9sqh3BkV9QqFMN9Hs' },
  bhurtyal: { voice: 'Kenny Volume 2', id: 'TjZ0yyT0aNuzQBNEYjLH' },
  tiwari: { voice: 'Deepak - Confident Indian AI & Tech Expert', id: 'kl7otY2fICBwLVzeNEb6' },
  chief: { voice: 'Ram - Deep, grounded, and authoritative', id: '01DQSLgg3WJX3GZ2K4fl' },
};

/** Every spoken line: who says it and the text as written. Repeats are kept once. */
export function lines() {
  const out = new Map();
  const add = (who, text, from) => {
    const key = voiceKey(who, text);
    if (!out.has(key)) out.set(key, { key, who, text, from });
  };
  for (const m of v2.MISSIONS) {
    for (const s of m.steps) {
      if (s.kind === 'talk') s.lines.forEach((l) => add(s.npc, l, m.id));
      if (s.kind === 'radio') s.lines.forEach((l) => add(s.from, l, m.id));
      if (s.kind === 'decide') s.lines.flat().forEach((l) => add(s.from, l, m.id));
      // missions.ts, the riddle step.
      if (s.kind === 'riddle') {
        add(s.from, `Riddle: "${s.riddle}"`, m.id);
        add(s.from, 'Work it out and go there. No marker this time — a hint comes if you need one.', m.id);
      }
    }
  }
  // The story scenes (scenes.ts): lines in person, radio calls, a line said during a planning beat.
  for (const [id, sc] of [...Object.entries(SCENES), ...Object.entries(TEST_SCENES)]) {
    for (const b of sc.beats) {
      if ('say' in b) add(b.say, b.line, id);
      else if ('radio' in b) add(b.radio, b.line, id);
      else if ('inspect' in b) for (const o of b.inspect) if (o.who && o.line) add(o.who, o.line, id);
    }
  }
  for (const [id, c] of Object.entries(CUTSCENES)) {
    for (const shot of c.shots ?? []) for (const sub of shot.subtitles ?? []) if (sub.who) add(sub.who, sub.text, id);
  }
  for (const d of v2.INTERLUDES) [...d.intro, ...d.win, ...d.lose].forEach((l) => add(d.from, l, d.id));
  for (const list of Object.values(v2.T.mitraSpotted)) list.forEach((l) => add('mitra', l, 'spotted'));
  v2.T.longWait.krishna.forEach((l) => add('krishna', l, 'long wait'));
  // missions.ts complete(): Asha hands over the clues the player missed (a clue without a line uses its card text).
  for (const c of v2.CLUES) add('asha', v2.T.ashaFound[c.id] ?? c.text, 'handover');
  // shardRiddles.ts: the old story's riddles, read by MITRA.
  add('mitra', v2.T.shardRiddle.intro, 'shard riddle');
  for (const m of v1.MISSIONS) for (const s of m.steps) if (s.kind === 'riddle') add('mitra', `"${s.riddle}"`, 'shard riddle');
  return [...out.values()];
}

/** Letters said as letters, and the player's name and roll number (typed at the start) left out. */
const SPELL = [
  [/\bWRC\b/g, 'W.R.C.'], [/\bKES\b/g, 'K.E.S.'], [/\bRIC\b/g, 'R.I.C.'], [/\bGNSS\b/g, 'G.N.S.S.'], [/\bIOE\b/g, 'I.O.E.'],
  [/\bMSC\b/g, 'M.S.C.'], [/\bNESS\b/g, 'N.E.S.S.'], [/\bCS\b/g, 'C.S.'], [/\bAI\b/g, 'A.I.'], [/\bPC-(\d+)/g, 'P.C. $1'],
  [/\bMITRA\b/g, 'Mitra'], [/\bsumit\.dev\b/g, 'sumit dot dev'], [/\bagurung\b/g, 'A Gurung'],
  [/\bEXAM-CONSOLE-01\b/g, 'exam console zero one'],
];

/** Lines that need more than leaving the name out to be said without it. */
const SAY = {
  'Intruder identified: {name}, roll {roll}. Please remain where you are.': 'Intruder identified. Please remain where you are.',
  'Main gate sealed. The breach report on {name} goes to the Campus Chief at 6:00 AM.': 'Main gate sealed. The breach report on you goes to the Campus Chief at 6 AM.',
  'Attention, all campus. {name}, roll {roll}, is the intruder.': 'Attention, all campus. The intruder has been identified.',
};

/**
 * Lines recorded with delivery directions: the text sent (eleven_v4 audio tags, pauses and emphasis), by the line as
 * written. The subtitle keeps the plain line, and the recording is still found by it. Tags describe how a line is
 * said, never what the speaker does; one where the delivery changes, not on every sentence. Numbers stay as written
 * (v4 reads "6:55" as a time). A direction leaves out the player's name and roll number, as the plain lines do.
 * The voice test's lines first (story/v2/scenes.ts TEST_SCENES), then the story's own, approved in
 * docs/STORY_V2_DIALOGUE_REWRITE.md and written to scripts/voice-direct.json by scripts/dialogue-rewrite.mjs --apply.
 */
const TEST_DIRECT = {
  "Sit, sit. Chiya first… then I'll tell you what I saw.": "[warmly] Sit, sit. Chiya first… then I'll tell you what I saw.",
  'Around 6:55, someone came out of the server room. Grey fest hoodie… and a red pen drive.': '[softly] Around 6:55, someone came out of the server room. [short pause] Grey fest hoodie… and a red pen drive.',
  "Wait, a grey hoodie? Dai, half the campus wears that hoodie… I'm wearing it right now.": "[nervous laugh] Wait, a grey hoodie? Dai, half the campus wears that hoodie… [laughs] I'm wearing it right now.",
  "Yeah, we noticed, Jay. Okay… a red pen drive, though, that's not nothing.": "[jumping in] [sarcastic] Yeah, we noticed, Jay. [sighs] Okay… a red pen drive, though, that's not nothing.",
  'Hmm. A pen drive means someone needed the console itself, not just the network.': "[thoughtfully] Hmm. A pen drive means someone needed the console itself… not just the network.",
  'Everyone signs my register, everyone. If he was here, his name is there.': '[calm] [deep voice] Everyone signs my register. Everyone. [pause] If he was here, his name is there.',
  "Then let's go check it! Right now, come on.": "[excited] Then let's go check it! Right now, come on!",
  'Slowly, child. It is dark, and the drones are still out there.': '[firmly] Slowly, child. [pause] It is dark… and the drones are still out there.',
  "He's right. Let's just… not get anyone hurt tonight, okay?": "[softly] He's right. [exhales] Let's just… not get anyone hurt tonight, okay?",
  "Listen to Mama. Trust me, those drones don't miss much.": "[chuckles] Listen to Mama. [warmly] Trust me, those drones don't miss much.",
  "Fine. But if I die, I'm haunting all of you, especially Asha.": "[sighs] Fine. [playfully] But if I die, I'm haunting all of you… especially Asha.",
  "You'd get lost on the way, Jay.": "[laughs] You'd get lost on the way, Jay.",
};
const DIRECT_FILE = join(root, 'scripts/voice-direct.json');
export const DIRECT = { ...TEST_DIRECT, ...(existsSync(DIRECT_FILE) ? JSON.parse(readFileSync(DIRECT_FILE, 'utf8')) : {}) };
/**
 * The accent a person's directed lines are said in: eleven_v4 reads it as a tag before the line, and it holds for the
 * whole line. Fluent English with a light Indian accent (the user's choice, 2026-12-10). MITRA is an AI and has none.
 * Lines on turbo (no direction) never get it: turbo would read the tag aloud; their voices carry the accent alone.
 */
export const ACCENT = Object.fromEntries(Object.keys(CAST).filter((w) => w !== 'mitra').map((w) => [w, '[light Indian accent]']));
/** The model a directed line is recorded with (it reads the tags; half the lines of a turbo credit each). */
export const DIRECT_MODEL = 'eleven_v4';
/** The model for a line. */
export const modelOf = (text) => (DIRECT[text] ? DIRECT_MODEL : MODEL);

/** The text sent to ElevenLabs for a line (the subtitle keeps the line as written); a directed line with its accent. */
export function spoken(text, who) {
  return DIRECT[text] ? prompt(DIRECT[text], who) : said(SAY[text] ?? text);
}

/** A direction as sent: the letters spelt out, and the speaker's accent first. */
export function prompt(direct, who) {
  const t = said(direct);
  return who && ACCENT[who] ? `${ACCENT[who]} ${t}` : t;
}

/** A line as said: no name or roll number, letters spelt out. */
function said(line) {
  let t = line
    // "{name}" in the middle of a sentence: "There you are, {name}." "Careful, {name}. Those eyes..."
    .replace(/,\s*\{name\}(?=[.,!?])/g, '')
    .replace(/\{name\},\s*/g, '')
    .replace(/\s*\{name\}/g, '')
    // "Roll {roll}, your file..." and the like: the roll number is not said.
    .replace(/\bRoll \{roll\},\s*(\w)/g, (_, c) => c.toUpperCase())
    .replace(/,?\s*\{roll\}/g, '')
    .replace(/[◈✓✦◆★☆▼]/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  for (const [re, s] of SPELL) t = t.replace(re, s);
  // "the Hero of W.R.C.." ends the sentence once.
  return t.replace(/([A-Z])\.\.(?!\.)/g, '$1.');
}

export const fileOf = (l) => join(DIR, l.who, `${l.key}.mp3`);

// Run as a script (not imported by scripts/voice-cut.mjs).
const main = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href;
const all = main ? lines() : [];
const arg = process.argv[2];
const unknown = [...new Set(all.map((l) => l.who))].filter((w) => !CAST[w]);
if (unknown.length) {
  console.error(`No voice for: ${unknown.join(', ')} (add them to CAST)`);
  process.exit(1);
}

if (!main) {
  // Imported: nothing to print.
} else if (arg === '--pending') {
  const who = process.argv[3];
  const pending = all.filter((l) => !existsSync(fileOf(l)) && (!who || l.who === who));
  console.log(JSON.stringify(pending.map((l) => ({ key: l.key, who: l.who, voice: CAST[l.who].id, model: modelOf(l.text), text: spoken(l.text, l.who) })), null, 1));
} else if (arg === '--manifest') {
  const manifest = {};
  const known = new Set(all.map((l) => `${l.who}/${l.key}`));
  const stale = [];
  for (const who of Object.keys(CAST)) {
    const d = join(DIR, who);
    if (!existsSync(d)) continue;
    const keys = readdirSync(d).filter((f) => f.endsWith('.mp3')).map((f) => f.slice(0, -4));
    for (const k of keys) if (!known.has(`${who}/${k}`)) stale.push(`${who}/${k}.mp3`);
    const used = keys.filter((k) => known.has(`${who}/${k}`)).sort();
    if (used.length) manifest[who] = used;
  }
  mkdirSync(DIR, { recursive: true });
  writeFileSync(join(DIR, 'manifest.json'), `${JSON.stringify(manifest)}\n`);
  const n = Object.values(manifest).reduce((a, k) => a + k.length, 0);
  console.log(`manifest.json: ${n} of ${all.length} lines recorded`);
  if (stale.length) console.log(`Recordings of lines that no longer exist (safe to delete):\n  ${stale.join('\n  ')}`);
} else {
  const by = {};
  for (const l of all) {
    const b = (by[l.who] ??= { lines: 0, recorded: 0, chars: 0 });
    b.lines += 1;
    if (existsSync(fileOf(l))) b.recorded += 1;
    else b.chars += spoken(l.text, l.who).length;
  }
  console.table(Object.fromEntries(Object.entries(by).map(([w, b]) => [w, { voice: CAST[w].voice, ...b }])));
  const chars = Object.values(by).reduce((a, b) => a + b.chars, 0);
  const missing = Object.values(by).reduce((a, b) => a + b.lines - b.recorded, 0);
  console.log(`${all.length} lines, ${missing} not recorded: ${chars} characters, about ${Math.ceil(chars / 2)} credits on ${MODEL}`);
}
