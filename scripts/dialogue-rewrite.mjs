// Story 2's dialogue rewrite for natural, spoken delivery (DECISIONS.md 111): every spoken line, with a proposed
// rewrite and its delivery directions for eleven_v4 (scripts/voice-lines.mjs adds each person's accent).
//
//   node scripts/dialogue-rewrite.mjs --dump [who,…|all]   every line (of the five by default), with where it is written
//   node scripts/dialogue-rewrite.mjs --review             docs/STORY_V2_DIALOGUE_REWRITE.md from scripts/dialogue-rewrite.json
//   node scripts/dialogue-rewrite.mjs --apply --batch 1    writes a batch's rewrites into src/campus/story/v2/text.ts and
//                                                          interludes.ts and their directions into scripts/voice-direct.json
//                                                          (or every row with "ok": true; --all for every row), then:
//                                                          node scripts/voice-lines.mjs --pending to record them
//                                                          (--dry: only say what it would do)
//
// A rewrite keeps the line's meaning and every fact a clue or a later line rests on; it only changes how it is said.
// Apply a batch only when it is about to be recorded: a line whose words change loses its recording until then (the
// game reads it with the browser's voice). A line that keeps its words but gets a new direction has its old take
// moved to .voice-replaced/ (recordings are not in git), so --pending lists it again.

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = (p) => import(pathToFileURL(join(root, p)).href);
const { lines, DIR, prompt } = await load('scripts/voice-lines.mjs');
const { T, MISSIONS } = await load('src/campus/story/v2/index.ts');
const { INTERLUDES } = await load('src/campus/story/v2/interludes.ts');
const { voiceKey } = await load('src/campus/voiceKey.ts');

const FIVE = ['asha', 'sumit', 'raju', 'krishna', 'bahadur'];
const DATA = join(root, 'scripts/dialogue-rewrite.json');
const FILES = ['src/campus/story/v2/text.ts', 'src/campus/story/v2/interludes.ts'];
const NAME = {
  asha: 'Asha', sumit: 'Sumit', raju: 'Jay', krishna: 'Krishna Dai', bahadur: 'Mama', mitra: 'MITRA',
  dhungana: 'Dhungana sir', bhattarai: 'Bhattarai sir', chhetri: 'Chhetri sir', khanal: 'Khanal miss', bhurtyal: 'Bhurtyal sir',
  tiwari: 'Tiwari sir', chief: 'Campus Chief',
};

/** Where a string is written: its path in T (text.ts), or in INTERLUDES (interludes.ts). */
function pathOf(text) {
  const out = [];
  const walk = (o, p) => {
    if (typeof o === 'string') {
      if (o === text) out.push(p);
    } else if (Array.isArray(o)) o.forEach((v, i) => walk(v, `${p}[${i}]`));
    else if (o && typeof o === 'object') for (const [k, v] of Object.entries(o)) walk(v, p ? `${p}.${k}` : k);
  };
  walk(T, 'T');
  INTERLUDES.forEach((d) => {
    for (const k of ['intro', 'win', 'lose']) (d[k] ?? []).forEach((l, i) => l === text && out.push(`INTERLUDES[${d.id}].${k}[${i}]`));
  });
  return out;
}

/** The mission a row is heard in (1-11), or 0 for lines heard around campus. */
function missionOf(r) {
  const m = MISSIONS.findIndex((x) => x.id === r.from);
  if (m >= 0) return m + 1;
  const scene = /^m(\d+)-/.exec(r.from);
  if (scene) return Number(scene[1]);
  const cut = { C1: 1, M1_GATE: 1, C2: 1, C6: 7, C9: 10, C10: 11, 'end-stage': 11 }[r.from];
  if (cut) return cut;
  const inter = INTERLUDES.find((d) => d.id === r.from);
  if (inter?.after) return MISSIONS.findIndex((x) => x.id === inter.after) + 1.5;
  return 0;
}

const arg = process.argv[2];
if (arg === '--dump') {
  const who = process.argv[3] ? process.argv[3].split(',') : FIVE;
  const all = lines().filter((l) => (who[0] === 'all' || who.includes(l.who)) && !String(l.from).startsWith('test-'));
  console.log(JSON.stringify(all.map((l) => ({ who: l.who, from: l.from, path: pathOf(l.text), text: l.text })), null, 1));
} else if (arg === '--review') {
  const rows = JSON.parse(readFileSync(DATA, 'utf8'));
  const esc = (t) => String(t).replace(/\|/g, '\\|');
  const plain = (t) => t.replace(/\[[^\]]*\]/g, '').replace(/[^\w\s{}]/g, ' ').replace(/\s+/g, ' ').trim().toLowerCase();
  const sum = (f) => rows.filter((r) => r.rec && f(r)).reduce((a, r) => a + prompt(r.direct, r.who).length, 0);
  const count = (f) => rows.filter((r) => r.rec && f(r)).length;
  const cell = (r) => {
    if (!r.rec && !r.direct) return `*(kept as it is${r.note && r.note !== 'kept as it is' ? `: ${r.note}` : ''})*`;
    let c = esc(r.direct);
    // The subtitle, when it is not simply the line without its tags (a name left out of the recording, say).
    if (plain(r.direct) !== plain(r.text)) c += `<br>*Subtitle:* ${esc(r.text)}`;
    if (!r.rec) c += `<br>*(${r.note})*`;
    return c;
  };
  const table = (list) => ['| # | Who | Now | Proposed, as spoken | Batch |', '|---|---|---|---|---|',
    ...list.map((r) => `| ${r.n} | ${NAME[r.who] ?? r.who} | ${esc(r.old)} | ${cell(r)} | ${r.rec ? r.batch : ''} |`)];
  const b1 = sum((r) => r.batch === 1);
  const b2 = sum((r) => r.batch === 2);
  const out = [
    '# Story 2 dialogue: natural rewrite, for your approval', '',
    'Every line spoken in Story 2, rewritten to sound like people talking: contractions, small hesitations, a "yeah?" or a "bro" where the character would say one. Each row shows the line now and the line proposed, with how it is said: the words in [square brackets] are the delivery directions ElevenLabs v4 performs (a sigh, a laugh, a pause), and are never shown or read out. A word in capitals is stressed. The subtitle is the line without the brackets.', '',
    '**Accent:** every person\'s line is sent with **[light Indian accent]** in front (fluent English, light accent, as you chose before). MITRA is an AI and has no accent.', '',
    '**What stays the same:** every fact the mystery rests on (times, names, places, numbers, who was where), MITRA\'s public announcements ("Main gate sealed", "Gates opening"), the clue cards, and the Story 1 riddles that the memory shards play.', '',
    '**What it costs:** ElevenLabs bills every character sent, the directions included. ' +
    `**Batch 1** (the five main characters and MITRA in the missions, scenes and cutscenes): ${count((r) => r.batch === 1)} lines, about ${b1.toLocaleString('en')} credits. ` +
    `**Batch 2** (the staff, the mini-game lines, Asha's clue handovers, Krishna Dai's late-night talk and MITRA's searchlight lines): ${count((r) => r.batch === 2)} lines, about ${b2.toLocaleString('en')} credits. ` +
    'The account has 7,972 credits left until it renews on 16 January 2027, so batch 1 fits now and batch 2 after the renewal. A line keeps its old recording until its batch is recorded.', '',
    '**To answer:** say "approved", or give row numbers with what to change.', '',
  ];
  const story = rows.filter((r) => missionOf(r) > 0).sort((a, b) => missionOf(a) - missionOf(b) || a.n - b.n);
  let last = -1;
  let part = [];
  const flush = () => part.length && out.push(...table(part), '') && (part = []);
  for (const r of story) {
    const m = Math.floor(missionOf(r));
    if (m !== last) {
      flush();
      out.push(`## Mission ${m}: ${MISSIONS[m - 1].title}`, '');
      last = m;
    }
    part.push(r);
  }
  flush();
  const side = rows.filter((r) => missionOf(r) === 0);
  const groups = [
    ['Asha hands over a clue you missed', (r) => r.from === 'handover' && r.direct],
    ['Krishna Dai, late at night in the cafeteria', (r) => r.from === 'long wait'],
    ['MITRA, when a searchlight drone spots you (one line at random)', (r) => r.from === 'spotted'],
    ['Free roam', (r) => r.from === 'bughunt' || (r.from === 'shard riddle' && r.path.length)],
  ];
  for (const [title, f] of groups) {
    out.push(`## ${title}`, '', ...table(side.filter(f)), '');
  }
  const kept = side.filter((r) => !groups.some(([, f]) => f(r)));
  out.push('## Not changed', '', ...kept.map((r) => `- ${r.n}. ${NAME[r.who]}: ${r.old} *(${r.note})*`), '');
  writeFileSync(join(root, 'docs/STORY_V2_DIALOGUE_REWRITE.md'), `${out.join('\n')}\n`);
  console.log(`docs/STORY_V2_DIALOGUE_REWRITE.md: ${rows.length} rows; batch 1 ${b1} credits, batch 2 ${b2}`);
} else if (arg === '--apply') {
  const i = process.argv.indexOf('--batch');
  const batch = i > 0 ? Number(process.argv[i + 1]) : null;
  const all = process.argv.includes('--all');
  const dry = process.argv.includes('--dry');
  const rows = JSON.parse(readFileSync(DATA, 'utf8')).filter((r) => (r.direct || r.text !== r.old) && (all || (batch ? r.batch === batch : r.ok)));
  const src = Object.fromEntries(FILES.map((f) => [f, readFileSync(join(root, f), 'utf8')]));
  const directFile = join(root, 'scripts/voice-direct.json');
  const direct = existsSync(directFile) ? JSON.parse(readFileSync(directFile, 'utf8')) : {};
  // Every string in text.ts and interludes.ts is written in single quotes.
  const quote = (t) => `'${t.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  let done = 0;
  const moved = [];
  for (const r of rows) {
    if (r.text !== r.old) {
      const from = quote(r.old);
      const found = FILES.reduce((a, f) => a + src[f].split(from).length - 1, 0);
      if (found !== r.path.length) {
        console.error(`#${r.n}: "${r.old}" is written ${found} times, and said in ${r.path.length} places: skipped`);
        continue;
      }
      for (const f of FILES) src[f] = src[f].split(from).join(quote(r.text));
    }
    if (r.rec) {
      // A take already made of these words (the same words with a new delivery, or a voice test line) moves aside,
      // so the line is recorded again.
      const name = `${voiceKey(r.who, r.text)}.mp3`;
      const file = join(DIR, r.who, name);
      if (existsSync(file) && dry) moved.push(`${r.who}/${name}`);
      else if (existsSync(file)) {
        mkdirSync(join(root, '.voice-replaced', r.who), { recursive: true });
        renameSync(file, join(root, '.voice-replaced', r.who, name));
        moved.push(`${r.who}/${name}`);
      }
    }
    if (r.direct) direct[r.text] = r.direct;
    done += 1;
  }
  if (!dry) {
    for (const f of FILES) writeFileSync(join(root, f), src[f]);
    writeFileSync(directFile, `${JSON.stringify(direct, null, 1)}\n`);
  }
  console.log(`${dry ? '(dry run) ' : ''}${done} of ${rows.length} rows applied (text.ts, interludes.ts, scripts/voice-direct.json)`);
  if (moved.length) console.log(`Old takes moved to .voice-replaced/: ${moved.join(', ')}`);
} else {
  console.log('node scripts/dialogue-rewrite.mjs --dump [who,…|all] | --review | --apply (--batch N | --all)');
}
