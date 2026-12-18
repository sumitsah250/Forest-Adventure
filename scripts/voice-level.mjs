// How loud each of story 2's recorded lines is while someone speaks (the RMS of its voiced 20 ms frames, in dBFS),
// as the game's loudness match measures it (src/campus/voiceClips.ts speechLevel). For checking that lines recorded
// at different times sit at one level.
//
//   node scripts/voice-level.mjs            → every line's level by speaker, and the spread
//
// Decodes in headless Chrome (no ffmpeg needed). Starts its own Vite server. Run it alone.

import { existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = 5203;
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));
const manifest = JSON.parse(readFileSync(join(root, 'public/assets/audio/voices/v2/manifest.json'), 'utf8'));
const files = Object.entries(manifest).flatMap(([who, keys]) => keys.map((k) => `${who}/${k}`));
const fresh = new Set(process.argv.slice(2));

const server = await createServer({ root, logLevel: 'error', server: { port, strictPort: true, hmr: false, watch: null } });
await server.listen();
const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage();
try {
  await page.goto(`http://localhost:${port}/campus.html?nothing`, { waitUntil: 'domcontentloaded' });
  const levels = await page.evaluate(async (ids) => {
    const ctx = new OfflineAudioContext(1, 44100, 44100);
    const out = {};
    for (const id of ids) {
      const buf = await fetch(`/assets/audio/voices/v2/${id}.mp3`).then((r) => r.arrayBuffer()).then((b) => ctx.decodeAudioData(b));
      const d = buf.getChannelData(0);
      const n = Math.floor(buf.sampleRate * 0.02);
      const frames = [];
      for (let i = 0; i + n <= d.length; i += n) {
        let s = 0;
        for (let j = i; j < i + n; j += 1) s += d[j] * d[j];
        frames.push(s / n);
      }
      const peak = Math.max(...frames);
      const voiced = frames.filter((f) => f > peak * 0.02);
      const ms = voiced.reduce((a, b) => a + b, 0) / Math.max(1, voiced.length);
      out[id] = 10 * Math.log10(ms + 1e-12);
    }
    return out;
  }, files);
  const by = {};
  for (const [id, db] of Object.entries(levels)) (by[id.split('/')[0]] ??= []).push([id, db]);
  const all = Object.values(levels).sort((a, b) => a - b);
  const median = all[Math.floor(all.length / 2)];
  for (const [who, list] of Object.entries(by)) {
    const v = list.map(([, d]) => d);
    console.log(`${who.padEnd(10)} ${list.length} lines, ${Math.min(...v).toFixed(1)} … ${Math.max(...v).toFixed(1)} dBFS`);
  }
  console.log(`all: median ${median.toFixed(1)} dBFS, ${all[0].toFixed(1)} … ${all[all.length - 1].toFixed(1)}`);
  for (const id of fresh) if (levels[id] !== undefined) console.log(`  ${id}: ${levels[id].toFixed(1)} dBFS (${(levels[id] - median).toFixed(1)} dB from the median)`);
} finally {
  await browser.close();
  await server.close();
}
