// Splits ElevenLabs takes (one per voice, its lines a blank line apart) into one file per line, on the pauses between
// them: Chrome decodes the MP3 (there is no ffmpeg here), the pauses are found by loudness, and each line is written as
// a trimmed, level-matched 22 kHz mono WAV. Lines and voices come from scripts/fight-voices.json.
//
//   node scripts/voice-split.mjs <take dir: M.mp3 F.mp3 ...> [outDir = public/assets/audio/voices/fight]
//
// Writes <outDir>/<voice>/<voice><nn>.wav and <outDir>/manifest.json ({ voice: [{ key, cat, text, file, dur }] }).
// A take whose pauses don't give exactly one piece per line is reported and skipped (nothing guessed).

import { readFileSync, writeFileSync, mkdirSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const takes = process.argv[2];
const outDir = process.argv[3] ?? join(root, 'public/assets/audio/voices/fight');
const spec = JSON.parse(readFileSync(join(root, 'scripts/fight-voices.json'), 'utf8'));
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));
const RATE = 22050;

const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage();
await page.setContent('<html><body></body></html>');

/** Decodes an MP3 to mono samples (Float32) at 22050 Hz, in the page. */
async function decode(file) {
  const b64 = readFileSync(file).toString('base64');
  const out = await page.evaluate(async ([b64, rate]) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
    const ctx = new OfflineAudioContext(1, 1, rate);
    const buf = await ctx.decodeAudioData(bytes.buffer);
    // Down-mix and resample through an offline render at the target rate.
    const len = Math.ceil(buf.duration * rate);
    const off = new OfflineAudioContext(1, len, rate);
    const src = off.createBufferSource();
    src.buffer = buf;
    src.connect(off.destination);
    src.start();
    const r = await off.startRendering();
    const f = r.getChannelData(0);
    let s = '';
    const u8 = new Uint8Array(f.buffer);
    for (let i = 0; i < u8.length; i += 32768) s += String.fromCharCode(...u8.subarray(i, i + 32768));
    return btoa(s);
  }, [b64, RATE]);
  const raw = Buffer.from(out, 'base64');
  return new Float32Array(raw.buffer, raw.byteOffset, raw.length / 4);
}

/** Loud stretches split by silences at least `gap` s long (quieter than `db` below the take's loudest 10 ms). */
function pieces(x, gap, db) {
  const win = Math.round(RATE * 0.01);
  const rms = [];
  for (let i = 0; i + win <= x.length; i += win) {
    let s = 0;
    for (let k = 0; k < win; k += 1) s += x[i + k] * x[i + k];
    rms.push(Math.sqrt(s / win));
  }
  const peak = Math.max(...rms);
  const floor = peak * 10 ** (-db / 20);
  const out = [];
  let start = -1;
  let quiet = 0;
  for (let i = 0; i < rms.length; i += 1) {
    if (rms[i] > floor) {
      if (start < 0) start = i;
      quiet = 0;
    } else if (start >= 0) {
      quiet += 1;
      if (quiet * 0.01 >= gap) {
        out.push([start, i - quiet + 1]);
        start = -1;
        quiet = 0;
      }
    }
  }
  if (start >= 0) out.push([start, rms.length]);
  // A blip (a breath, a click) is not a line.
  return out.filter(([a, b]) => (b - a) * 0.01 >= 0.12).map(([a, b]) => [a * win, b * win]);
}

/** A 16-bit mono WAV of x[a..b] with a little air either side, faded at the edges, peaking at -2 dBFS. */
function wav(x, a, b) {
  const pre = Math.round(RATE * 0.04);
  const post = Math.round(RATE * 0.1);
  const s = Math.max(0, a - pre);
  const e = Math.min(x.length, b + post);
  const seg = x.slice(s, e);
  let peak = 0;
  for (const v of seg) peak = Math.max(peak, Math.abs(v));
  const g = peak > 0 ? 10 ** (-2 / 20) / peak : 1;
  const fade = Math.round(RATE * 0.006);
  const data = Buffer.alloc(seg.length * 2);
  for (let i = 0; i < seg.length; i += 1) {
    const f = Math.min(1, i / fade, (seg.length - 1 - i) / fade);
    data.writeInt16LE(Math.round(Math.max(-1, Math.min(1, seg[i] * g * f)) * 32767), i * 2);
  }
  const h = Buffer.alloc(44);
  h.write('RIFF', 0);
  h.writeUInt32LE(36 + data.length, 4);
  h.write('WAVEfmt ', 8);
  h.writeUInt32LE(16, 16);
  h.writeUInt16LE(1, 20);
  h.writeUInt16LE(1, 22);
  h.writeUInt32LE(RATE, 24);
  h.writeUInt32LE(RATE * 2, 28);
  h.writeUInt16LE(2, 32);
  h.writeUInt16LE(16, 34);
  h.write('data', 36);
  h.writeUInt32LE(data.length, 40);
  return { buf: Buffer.concat([h, data]), dur: seg.length / RATE };
}

const manifestPath = join(outDir, 'manifest.json');
const manifest = existsSync(manifestPath) ? JSON.parse(readFileSync(manifestPath, 'utf8')) : {};
for (const [voice, lines] of Object.entries(spec.lines)) {
  const file = join(takes, `${voice}.mp3`);
  if (!existsSync(file)) {
    console.log(`${voice}: no take (${file})`);
    continue;
  }
  const x = await decode(file);
  // Line times from the generation's word timings (times.json beside the takes: [start, end] per line), if there are
  // any: each cut half-way between one line's last word and the next one's first.
  const timesPath = join(takes, 'times.json');
  const times = existsSync(timesPath) ? JSON.parse(readFileSync(timesPath, 'utf8'))[voice] : null;
  let found = null;
  if (times && times.length === lines.length) {
    const p = times.map(([a, b], i) => {
      const lo = i ? (times[i - 1][1] + a) / 2 : Math.max(0, a - 0.05);
      const hi = i < times.length - 1 ? (b + times[i + 1][0]) / 2 : b + 0.25;
      return [Math.round(Math.max(lo, a - 0.08) * RATE), Math.round(Math.min(hi, b + 0.18) * RATE)];
    });
    found = { p, gap: 'word timings', db: '-' };
  }
  for (const gap of found ? [] : [0.45, 0.38, 0.32, 0.27, 0.23, 0.2, 0.17, 0.14]) {
    for (const db of [32, 28, 36, 24, 40]) {
      const p = pieces(x, gap, db);
      if (p.length === lines.length) {
        found = { p, gap, db };
        break;
      }
    }
    if (found) break;
  }
  if (!found) {
    const counts = [0.45, 0.3, 0.2, 0.14].map((g) => `${g}s: ${pieces(x, g, 32).length}`).join(', ');
    console.log(`${voice}: ${(x.length / RATE).toFixed(1)} s take, could not find ${lines.length} pieces (${counts}); skipped`);
    continue;
  }
  mkdirSync(join(outDir, voice), { recursive: true });
  manifest[voice] = lines.map(([cat, text], i) => {
    const key = `${voice}${String(i + 1).padStart(2, '0')}`;
    const { buf, dur } = wav(x, found.p[i][0], found.p[i][1]);
    writeFileSync(join(outDir, voice, `${key}.wav`), buf);
    return { key, cat, text, file: `${voice}/${key}.wav`, dur: Math.round(dur * 100) / 100 };
  });
  console.log(`${voice}: ${lines.length} lines (pauses of ${found.gap} s, ${found.db} dB): ${manifest[voice].map((l) => `${l.text} ${l.dur}s`).join(' | ')}`);
}
writeFileSync(manifestPath, JSON.stringify(manifest, null, 1));
await browser.close();
