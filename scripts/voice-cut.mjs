// Cuts ElevenLabs takes into story 2's line recordings (public/assets/audio/voices/v2/<cast id>/<key>.mp3).
//
//   FFMPEG=path/to/ffmpeg node scripts/voice-cut.mjs takes.json
//
// A take is one generation that reads several of a character's lines, separated by blank lines (the way
// scripts/voice-lines.mjs --pending lists them, joined with "\n\n"), and takes.json lists them:
//   [{ "who": "asha", "file": "path/to/take.mp3", "prompt": "<the text sent>", "words": [{ "text", "start", "end" }] }]
// `words` are the word timings ElevenLabs returns with the speech, or a transcript's (Scribe) for a take that came
// back without them. The prompt's words are lined up with them (a transcript writes "6:55" as it likes), each line
// is cut halfway into the pause on either side, and every take is brought to the same loudness (a limiter holding the
// peaks), so all the voices sit at one level in the game. Lines too fast or too slow for their length are listed for a listen.
// Then run `node scripts/voice-lines.mjs --manifest`.

import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { CAST, fileOf, lines, spoken } from './voice-lines.mjs';

const FFMPEG = process.env.FFMPEG || 'ffmpeg';
/** Loudness every line is brought to (integrated, LUFS): speech at a comfortable game level. */
const TARGET = -18;
/** Peaks are held under this (dBFS)... */
const CEILING = -1;
/** ...by a limiter taking at most this much off them (dB). */
const LIMIT = 6;
/** Silence kept before the first word and after the last (seconds), at most. */
const LEAD = 0.08;
const TAIL = 0.22;

const takes = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const all = lines();

/** Lower-case letters and digits only: how a prompt word and a heard word are compared. */
const norm = (w) => w.toLowerCase().replace(/[^a-z0-9]/g, '');

/**
 * Lines up the prompt's words with the heard ones (an edit-distance alignment, so a word written differently or
 * split in two only costs locally). Returns, for each prompt word, the index of its heard word (or -1).
 */
function align(said, heard) {
  const n = said.length;
  const m = heard.length;
  const cost = (i, j) => (said[i] === heard[j] ? 0 : said[i] && heard[j] && (said[i].startsWith(heard[j]) || heard[j].startsWith(said[i])) ? 0.5 : 1);
  const d = Array.from({ length: n + 1 }, () => new Float32Array(m + 1));
  for (let i = 1; i <= n; i += 1) d[i][0] = i;
  for (let j = 1; j <= m; j += 1) d[0][j] = j;
  for (let i = 1; i <= n; i += 1) {
    for (let j = 1; j <= m; j += 1) d[i][j] = Math.min(d[i - 1][j - 1] + cost(i - 1, j - 1), d[i - 1][j] + 1, d[i][j - 1] + 1);
  }
  const at = new Array(n).fill(-1);
  let i = n;
  let j = m;
  while (i > 0 && j > 0) {
    if (d[i][j] === d[i - 1][j - 1] + cost(i - 1, j - 1)) {
      if (cost(i - 1, j - 1) < 1) at[i - 1] = j - 1;
      i -= 1;
      j -= 1;
    } else if (d[i][j] === d[i - 1][j] + 1) i -= 1;
    else j -= 1;
  }
  return at;
}

/** Integrated loudness (LUFS) and true peak (dBFS) of a file, by ffmpeg's EBU R128 meter. */
function loudness(file) {
  const r = spawnSync(FFMPEG, ['-hide_banner', '-nostats', '-i', file, '-af', 'ebur128=peak=true', '-f', 'null', '-'], { encoding: 'utf8' });
  const m = [...r.stderr.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].pop();
  const p = [...r.stderr.matchAll(/Peak:\s+(-?[\d.]+|-inf) dBFS/g)].pop();
  if (!m || !p) throw new Error(`no loudness for ${file}`);
  return { lufs: Number(m[1]), peak: Number(p[1]) };
}

let made = 0;
const odd = [];
for (const take of takes) {
  if (!CAST[take.who]) throw new Error(`unknown speaker ${take.who}`);
  const segments = take.prompt.split(/\n\s*\n/).map((s) => s.trim()).filter(Boolean);
  const mine = all.filter((l) => l.who === take.who);
  const keyed = segments.map((s) => {
    const l = mine.find((x) => spoken(x.text) === s);
    if (!l) throw new Error(`${take.who}: no line is said as "${s}"`);
    return l;
  });
  // Prompt words, each tagged with its line.
  const said = [];
  segments.forEach((s, k) => s.split(/\s+/).filter(Boolean).forEach((w) => said.push({ w: norm(w), k })));
  const heard = take.words.filter((w) => (w.type ?? 'word') === 'word' && norm(w.text));
  const at = align(said.map((s) => s.w), heard.map((h) => norm(h.text)));
  // Each line's first and last heard word.
  const span = segments.map((_, k) => {
    const idx = said.map((s, i) => (s.k === k ? at[i] : -1)).filter((x) => x >= 0);
    if (!idx.length) throw new Error(`${take.who}: line ${k + 1} not found in the audio ("${segments[k]}")`);
    return { start: heard[Math.min(...idx)].start, end: heard[Math.max(...idx)].end, matched: idx.length };
  });
  // Up to the target loudness; peaks over -1 dBFS are caught by a limiter, but never more than LIMIT dB of them (a
  // voice recorded very quietly and with sharp peaks then stays a little under the target rather than squashed).
  const level = loudness(take.file);
  const gain = Math.min(TARGET - level.lufs, CEILING - level.peak + LIMIT);
  const rates = [];
  span.forEach((s, k) => {
    const prevEnd = k > 0 ? span[k - 1].end : 0;
    const nextStart = k < span.length - 1 ? span[k + 1].start : Infinity;
    const from = Math.max(s.start - LEAD, (prevEnd + s.start) / 2, 0);
    const to = Math.min(s.end + TAIL, Number.isFinite(nextStart) ? (s.end + nextStart) / 2 : s.end + TAIL);
    const dur = to - from;
    const out = fileOf(keyed[k]);
    mkdirSync(dirname(out), { recursive: true });
    execFileSync(FFMPEG, [
      '-hide_banner', '-loglevel', 'error', '-y', '-ss', from.toFixed(3), '-t', dur.toFixed(3), '-i', take.file,
      '-af', `volume=${gain.toFixed(2)}dB,alimiter=limit=${10 ** (CEILING / 20)}:attack=4:release=60:level=0,afade=t=in:d=0.012,afade=t=out:st=${Math.max(0, dur - 0.06).toFixed(3)}:d=0.06`,
      '-ac', '1', '-ar', '44100', '-c:a', 'libmp3lame', '-b:a', '96k', out,
    ]);
    made += 1;
    // What is heard inside the cut should be this line, all of it and nothing of its neighbours.
    const inside = heard.filter((h) => (h.start + h.end) / 2 >= from && (h.start + h.end) / 2 <= to).map((h) => norm(h.text)).join(' ');
    const want = segments[k].split(/\s+/).map(norm).filter(Boolean).join(' ');
    const first = want.split(' ')[0];
    const last = want.split(' ').pop();
    if (!inside.startsWith(first.slice(0, 3)) || !inside.endsWith(last.slice(-3)) || Math.abs(inside.length - want.length) > Math.max(6, want.length * 0.25)) {
      odd.push(`${take.who}/${keyed[k].key}.mp3  cut hears "${inside}" for "${want}"`);
    }
    rates.push({ k, rate: segments[k].length / Math.max(0.1, s.end - s.start), words: segments[k].split(/\s+/).length, matched: s.matched });
  });
  // A line said far faster or slower than the take's usual pace (for its length) was probably cut wrong.
  const sorted = rates.map((r) => r.rate).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)];
  for (const r of rates) {
    if (r.rate > median * 1.6 || r.rate < median / 1.6 || r.matched < r.words / 2) {
      odd.push(`${take.who}/${keyed[r.k].key}.mp3  ${(r.rate / median).toFixed(2)}x pace, ${r.matched}/${r.words} words heard: "${segments[r.k]}"`);
    }
  }
  console.log(`${take.who}: ${segments.length} lines, ${gain >= 0 ? '+' : ''}${gain.toFixed(1)} dB`);
}
console.log(`${made} lines cut`);
if (odd.length) console.log(`Listen to these (pace or words off):\n  ${odd.join('\n  ')}`);
