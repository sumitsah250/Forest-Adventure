// The Go-Kart Grand Prix's sound, recorded: runs one free-roam race (the player's buggy on autopilot) with audio
// running, taps the game's music bus and the whole mix (music, engines, effects, ambience and crowd), logs how
// loud the score is in each part of the race, and writes both as WAV files to listen to:
//   test-results/race-score.wav   the race score alone
//   test-results/race-mix.wav     what the player hears (score, engines, crowd, effects)
//
//   node scripts/race-audio-check.mjs [--show]
//
// Starts its own Vite server (port 5196, no hot reload). About four minutes.

import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = 5196;
const outDir = join(root, 'test-results');
await mkdir(outDir, { recursive: true });
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));

const server = await createServer({ root, configFile: join(root, 'vite.config.ts'), server: { port, strictPort: true, hmr: false, watch: null }, logLevel: 'warn' });
await server.listen();
const browser = await chromium.launch({
  executablePath,
  headless: !process.argv.includes('--show'),
  args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'],
});
const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const wait = (ms) => page.waitForTimeout(ms);

/** Writes 16-bit mono PCM as a WAV file. */
async function wav(path, pcm, rate) {
  const b = Buffer.alloc(44 + pcm.length * 2);
  b.write('RIFF', 0);
  b.writeUInt32LE(36 + pcm.length * 2, 4);
  b.write('WAVEfmt ', 8);
  b.writeUInt32LE(16, 16);
  b.writeUInt16LE(1, 20);
  b.writeUInt16LE(1, 22);
  b.writeUInt32LE(rate, 24);
  b.writeUInt32LE(rate * 2, 28);
  b.writeUInt16LE(2, 32);
  b.writeUInt16LE(16, 34);
  b.write('data', 36);
  b.writeUInt32LE(pcm.length * 2, 40);
  for (let i = 0; i < pcm.length; i += 1) b.writeInt16LE(pcm[i], 44 + i * 2);
  await writeFile(path, b);
}

try {
  await page.addInitScript(() => {
    if (!localStorage.getItem('campus-blackout-profile-v1')) localStorage.setItem('campus-blackout-profile-v1', JSON.stringify({ version: 1, storyVersion: 2, name: 'Race Test', roll: 'PAS000TST000' }));
  });
  await page.goto(`http://localhost:${port}/campus.html?story=2&debug=1&test&quality=low`, { waitUntil: 'commit', timeout: 240000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 240000 });
  const err = await page.evaluate(() => window.__error);
  if (err) throw new Error(err);
  await page.waitForSelector('.m-mi', { timeout: 60000 });
  await page.evaluate(() => window.__debug.jump(0));
  await wait(3000);
  await page.evaluate(() => window.__campus.missions.stop());
  for (let i = 0; i < 40; i += 1) {
    const busy = await page.evaluate(() => {
      const c = window.__campus;
      if (c.cutscenes.playing) c.cutscenes.skip();
      if (c.cinema.playingShots) c.cinema.skip();
      if (c.ui.modal) c.ui.close();
      return c.state !== 'play' || c.ui.modal || c.cinema.playingShots || c.cutscenes.playing;
    });
    if (!busy) break;
    await wait(250);
  }

  // Audio on, and two taps (the score; everything) recorded at 22.05 kHz mono with a loudness log every 0.5 s.
  await page.evaluate(async () => {
    const c = window.__campus;
    await c.audio.start();
    const ctx = c.audio.ctx;
    const b = c.audio.buses;
    const rec = { score: [], mix: [], log: [], rate: 22050 };
    window.__rec = rec;
    const step = ctx.sampleRate / rec.rate;
    const tap = (sources, name) => {
      const sp = ctx.createScriptProcessor(4096, 1, 1);
      const sum = ctx.createGain();
      for (const s of sources) s.connect(sum);
      sum.connect(sp);
      const mute = ctx.createGain();
      mute.gain.value = 0;
      sp.connect(mute).connect(ctx.destination);
      let acc = 0;
      let sq = 0;
      let n = 0;
      sp.onaudioprocess = (e) => {
        const d = e.inputBuffer.getChannelData(0);
        for (let i = 0; i < d.length; i += 1) {
          sq += d[i] * d[i];
          n += 1;
          acc += 1;
          if (acc >= step) {
            acc -= step;
            rec[name].push(Math.max(-32767, Math.min(32767, Math.round(d[i] * 32767))));
          }
        }
        if (name === 'score' && n >= ctx.sampleRate * 0.5) {
          const m = c.race.active ? c.race.mood() : null;
          rec.log.push({ t: ctx.currentTime, rms: Math.sqrt(sq / n), state: m?.state ?? 'idle', lap: m?.lap ?? 0, speed: m?.speed ?? 0, place: m?.place ?? 0 });
          sq = 0;
          n = 0;
        }
      };
    };
    tap([b.music], 'score');
    tap([b.music, b.veh, b.sfx, b.amb], 'mix');
  });

  // The race: signed up at the desk, the player's buggy on autopilot, to the results card.
  await page.evaluate(() => {
    const c = window.__campus;
    c.race.autopilot = true;
    void c.registerRace();
  });
  await page.waitForSelector('.race-signup', { timeout: 10000 });
  await wait(400);
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__campus.race.state !== 'idle', null, { timeout: 60000 });
  console.log('race on');
  for (let i = 0; i < 120; i += 1) {
    const st = await page.evaluate(() => {
      const c = window.__campus;
      const m = c.race.active ? c.race.mood() : null;
      return { state: c.race.state, lap: m?.lap, speed: m?.speed?.toFixed(2), clock: c.race.clock.toFixed(1), samples: window.__rec.score.length, audio: c.audio.ctx.state, t: c.audio.ctx.currentTime.toFixed(1) };
    });
    if (i % 4 === 0 || st.state === 'results') console.log('   ', JSON.stringify(st), errors.length ? `errors: ${errors.length}` : '');
    if (st.state === 'results') break;
    await wait(3000);
  }
  await wait(6000);
  await page.keyboard.press('KeyE');
  await wait(5000);

  const log = await page.evaluate(() => window.__rec.log);
  // Loudness by part of the race (dBFS of the score's RMS).
  const by = new Map();
  for (const e of log) {
    const k = e.state === 'racing' ? `racing lap ${e.lap}` : e.state;
    const a = by.get(k) ?? [];
    a.push(e.rms);
    by.set(k, a);
  }
  console.log('score loudness by part of the race (RMS, dBFS):');
  for (const [k, a] of by) {
    const mean = Math.sqrt(a.reduce((s, x) => s + x * x, 0) / a.length);
    const peak = Math.max(...a);
    console.log(`  ${k.padEnd(14)} ${a.length / 2} s   mean ${(20 * Math.log10(mean + 1e-9)).toFixed(1)}   loudest half-second ${(20 * Math.log10(peak + 1e-9)).toFixed(1)}`);
  }
  // Pull the recordings out in slices and write them.
  for (const name of ['score', 'mix']) {
    const len = await page.evaluate((n) => window.__rec[n].length, name);
    const pcm = new Int16Array(len);
    for (let i = 0; i < len; i += 500000) {
      const part = await page.evaluate(([n, a, b]) => window.__rec[n].slice(a, b), [name, i, Math.min(len, i + 500000)]);
      pcm.set(part, i);
    }
    const file = join(outDir, `race-${name}.wav`);
    await wav(file, pcm, 22050);
    let peak = 0;
    for (const v of pcm) peak = Math.max(peak, Math.abs(v));
    console.log(`  test-results/race-${name}.wav: ${(len / 22050).toFixed(0)} s, peak ${(20 * Math.log10(peak / 32767 + 1e-9)).toFixed(1)} dBFS`);
  }
  if (!errors.length) console.log('no page errors');
} finally {
  if (errors.length) console.log(`page errors (${errors.length}):\n${[...new Set(errors)].slice(0, 8).join('\n')}`);
  await browser.close();
  await server.close();
}
