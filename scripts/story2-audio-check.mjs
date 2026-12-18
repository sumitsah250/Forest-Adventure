// Story 2's score, recorded (src/campus/storyMusic.ts): jumps to a mission of each act with the debug panel, lets
// it play with nothing on screen, then a drone "spots" the player; writes each as a WAV to listen to and prints how
// loud the music is. Then checks stories 1 and 3 have no music at all (their missions stay as they were).
//   test-results/story2-act1.wav (M2), story2-act2.wav (M5), story2-act3.wav (M8), story2-ending.wav (the ending)
//
//   node scripts/story2-audio-check.mjs [--show]
//
// Starts its own Vite server (port 5195, no hot reload). About five minutes.

import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = 5195;
const outDir = join(root, 'test-results');
await mkdir(outDir, { recursive: true });
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));
const server = await createServer({ root, configFile: join(root, 'vite.config.ts'), server: { port, strictPort: true, hmr: false, watch: null }, logLevel: 'warn' });
await server.listen();
const browser = await chromium.launch({ executablePath, headless: !process.argv.includes('--show'), args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const errors = [];
let failed = false;
const check = (ok, what) => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failed = true;
};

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

/** Opens the game on `story` with the debug panel, in play with nothing on screen, audio running, the music bus tapped. */
async function open(story) {
  const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
  page.on('pageerror', (e) => errors.push(`story ${story}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`story ${story}: ${m.text()}`); });
  await page.addInitScript((story) => {
    if (!localStorage.getItem('campus-blackout-profile-v1')) localStorage.setItem('campus-blackout-profile-v1', JSON.stringify({ version: 1, storyVersion: story, name: 'Audio Test', roll: 'PAS000TST000' }));
  }, story);
  await page.goto(`http://localhost:${port}/campus.html?story=${story}&debug=1&test&quality=low`, { waitUntil: 'commit', timeout: 240000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 240000 });
  const err = await page.evaluate(() => window.__error);
  if (err) throw new Error(err);
  await page.waitForSelector('.m-mi', { timeout: 60000 });
  await page.evaluate(async () => {
    const c = window.__campus;
    await c.audio.start();
    const ctx = c.audio.ctx;
    const rec = { pcm: [], on: false, rate: 22050 };
    window.__rec = rec;
    const step = ctx.sampleRate / rec.rate;
    const sp = ctx.createScriptProcessor(4096, 1, 1);
    c.audio.buses.music.connect(sp);
    const mute = ctx.createGain();
    mute.gain.value = 0;
    sp.connect(mute).connect(ctx.destination);
    let acc = 0;
    sp.onaudioprocess = (e) => {
      if (!rec.on) return;
      const d = e.inputBuffer.getChannelData(0);
      for (let i = 0; i < d.length; i += 1) {
        acc += 1;
        if (acc >= step) {
          acc -= step;
          rec.pcm.push(Math.max(-32767, Math.min(32767, Math.round(d[i] * 32767))));
        }
      }
    };
  });
  return page;
}

/** Skips cutscenes and shots and closes cards until play goes on with nothing on screen (at most `ms`). */
async function settle(page, ms = 12000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const busy = await page.evaluate(() => {
      const c = window.__campus;
      if (c.cutscenes.playing) c.cutscenes.skip();
      if (c.cinema.playingShots) c.cinema.skip();
      if (c.ui.modal) c.ui.close();
      return c.state !== 'play' || c.ui.modal || c.cinema.playingShots || c.cutscenes.playing;
    });
    if (!busy) return;
    await page.waitForTimeout(250);
  }
}

/** Records `sec` seconds of the music bus; returns the PCM and its loudness (dBFS RMS) in half-second slices. */
async function record(page, sec, during) {
  await page.evaluate(() => { window.__rec.pcm = []; window.__rec.on = true; });
  const t0 = Date.now();
  if (during) await during();
  const left = sec * 1000 - (Date.now() - t0);
  if (left > 0) await page.waitForTimeout(left);
  await page.evaluate(() => { window.__rec.on = false; });
  const len = await page.evaluate(() => window.__rec.pcm.length);
  const pcm = new Int16Array(len);
  for (let i = 0; i < len; i += 400000) pcm.set(await page.evaluate(([a, b]) => window.__rec.pcm.slice(a, b), [i, Math.min(len, i + 400000)]), i);
  const half = 22050 / 2;
  const slices = [];
  for (let i = 0; i + half <= pcm.length; i += half) {
    let s = 0;
    for (let j = i; j < i + half; j += 1) s += (pcm[j] / 32767) ** 2;
    slices.push(20 * Math.log10(Math.sqrt(s / half) + 1e-9));
  }
  return { pcm, slices };
}
const mean = (a) => 20 * Math.log10(Math.sqrt(a.reduce((s, x) => s + 10 ** (x / 10), 0) / Math.max(1, a.length)) + 1e-9);

try {
  // ---- story 2: one mission of each act, and the ending
  const page = await open(2);
  const cases = [['act1', 1, 'M2 Pit Stop (act 1)'], ['act2', 4, 'M5 Landslide (act 2)'], ['act3', 7, 'M8 Runaway Drone (act 3)']];
  for (const [name, index, label] of cases) {
    await page.evaluate((i) => window.__debug.jump(i), index);
    await page.waitForTimeout(2500);
    await settle(page);
    const mood = await page.evaluate(() => {
      const c = window.__campus;
      return { mission: c.missions.index, step: c.missions.stepDef?.kind, state: c.state };
    });
    // 14 s of the act; a drone spots the player 8 s in.
    const r = await record(page, 14, async () => {
      await page.waitForTimeout(8000);
      await page.evaluate(() => window.__campus.storyMusic.spotted());
    });
    await wav(join(outDir, `story2-${name}.wav`), r.pcm, 22050);
    const before = mean(r.slices.slice(4, 15));
    const hit = Math.max(...r.slices.slice(16, 19));
    const after = mean(r.slices.slice(19, 27));
    console.log(`  ${label}: step ${mood.step}, music ${before.toFixed(1)} dBFS; spotted: stinger ${hit.toFixed(1)}, then ${after.toFixed(1)} dBFS (test-results/story2-${name}.wav)`);
    check(before > -45, `${label}: music playing`);
    check(hit > before + 4 && after > before, `${label}: the spotted stinger lands and the percussion drives on`);
  }
  // The ending (the Sunrise Fest scene): bright, MITRA's motif in a major key.
  await page.evaluate(() => window.__debug.jump(10));
  await page.waitForTimeout(3000);
  const end = await record(page, 12);
  await wav(join(outDir, 'story2-ending.wav'), end.pcm, 22050);
  console.log(`  the ending: music ${mean(end.slices).toFixed(1)} dBFS (test-results/story2-ending.wav)`);
  check(mean(end.slices) > -45, 'the ending: music playing');
  // The C7 cut: Sumit's line silences the music.
  await page.evaluate(() => window.__debug.jump(7));
  await page.waitForTimeout(2500);
  await settle(page);
  const cut = await record(page, 6, async () => {
    await page.waitForTimeout(2500);
    await page.evaluate(() => window.__campus.storyMusic.cut(9));
  });
  const pre = mean(cut.slices.slice(1, 5));
  const post = mean(cut.slices.slice(7, 12));
  check(post < pre - 25, `the music cuts out on Sumit's line (${pre.toFixed(1)} → ${post.toFixed(1)} dBFS)`);
  await page.close();

  // ---- stories 1 and 3: no music in their missions (unchanged)
  for (const story of [1, 3]) {
    const p = await open(story);
    await p.evaluate(() => window.__debug.jump(0));
    await p.waitForTimeout(2500);
    await settle(p);
    const r = await record(p, 8);
    const level = mean(r.slices);
    const has = await p.evaluate(() => !!window.__campus.storyMusic);
    check(!has && level < -80, `story ${story}: no story score (music bus ${level < -200 ? 'silent' : `${level.toFixed(1)} dBFS`})`);
    await p.close();
  }
  check(errors.length === 0, `console errors: ${errors.length ? errors.slice(0, 5).join(' | ') : 'none'}`);
} finally {
  await browser.close();
  await server.close();
}
console.log(failed ? 'FAILED' : 'passed');
if (failed) process.exitCode = 1;
