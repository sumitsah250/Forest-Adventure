// Audio lag check: measures the three things that make the game's sound lag, in headless Chrome, no WebGL.
//
//   1. Music through hitches: the race score driven frame by frame while the page stalls (busy-waits of 0.3 to 0.8 s,
//      as a loading step or a garbage-collection pause would). Counts the holes in the groove (gaps between notes
//      longer than a sixteenth and a half) with the old fixed 0.25 s lookahead and with the adaptive one (lookahead.ts).
//   2. The voice budget: a flood of one-shots in one frame (crashes, footsteps, impacts, swings) and how many are
//      built, against how many were asked for; must-play cues still play past the budget.
//   3. Panning cost: 32 one-shot-like sources rendered offline through HRTF and equal-power panners with the listener
//      turning, and the audio-thread time each takes per second of sound.
//
// Usage: node scripts/audio-check.mjs   (wrap it in the shared .gpu-lock when other sessions run browser tests)

import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';
import { chromium } from 'playwright-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = 5277;
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));

const server = await createServer({ root, configFile: join(root, 'vite.config.ts'), server: { port, strictPort: true, hmr: false, watch: null }, logLevel: 'warn' });
await server.listen();
const browser = await chromium.launch({ executablePath, headless: true, args: ['--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log(`[pageerror] ${e}`));
page.on('console', (m) => { if (m.type() === 'error') console.log(`[error] ${m.text()}`); });
await page.route(`http://localhost:${port}/__audio-check.html`, (r) => r.fulfill({ contentType: 'text/html', body: '<!doctype html><title>audio check</title>' }));

try {
  await page.goto(`http://localhost:${port}/__audio-check.html`, { timeout: 240000 });

  // ---------------------------------------------------------------- 1. music through hitches
  const music = await page.evaluate(async () => {
    const { AudioEngine } = await import('/src/audio/audio.ts');
    const { RaceMusic } = await import('/src/campus/raceMusic.ts');
    const STEP = 60 / 124 / 4;
    // [seconds into the run, stall length]: one on its own, then clusters (a loading burst is several long frames).
    const STALLS = [[3, 0.3], [6, 0.5], [6.7, 0.45], [7.4, 0.6], [11, 0.8], [11.9, 0.7], [12.8, 0.4], [17, 0.35]];
    const run = async (variant) => {
      const audio = new AudioEngine();
      await audio.start();
      audio.setVolume(0);
      const m = new RaceMusic(audio);
      if (variant === 'old') m.ahead = { at: () => 0.25, reset() {} };
      const notes = [];
      const late = [];
      const start = m.q.start.bind(m.q);
      m.q.start = (n, t, o, d) => {
        if (m.q.on) {
          notes.push(t);
          // Written after its own start time: [seconds into the run, ms late].
          if (t < audio.ctx.currentTime) late.push([+(t - t0).toFixed(2), +((audio.ctx.currentTime - t) * 1000).toFixed(1)]);
        }
        start(n, t, o, d);
      };
      const mood = { state: 'racing', toGreen: 0, lap: 1, laps: 3, place: 3, field: 6, speed: 0.6, boost: false, hurt: 0, slow: 1, finished: null, crowds: [] };
      var t0 = audio.ctx.currentTime;
      let si = 0;
      let wall = performance.now();
      while (audio.ctx.currentTime - t0 < 21) {
        const now = performance.now();
        m.update(mood, (now - wall) / 1000);
        wall = now;
        const el = audio.ctx.currentTime - t0;
        if (si < STALLS.length && el >= STALLS[si][0]) {
          const end = performance.now() + STALLS[si][1] * 1000;
          while (performance.now() < end) { /* the page is busy */ }
          si += 1;
        }
        await new Promise((r) => setTimeout(r, 16));
      }
      const times = [...new Set(notes.map((t) => Math.round(t * 1000)))].sort((a, b) => a - b).map((t) => t / 1000);
      const holes = [];
      for (let i = 1; i < times.length; i += 1) {
        const gap = times[i] - times[i - 1];
        if (gap > STEP * 1.5) holes.push(+(gap - STEP).toFixed(3));
      }
      await audio.ctx.close();
      return { variant, stalls: STALLS.length, holes: holes.length, silentSeconds: +holes.reduce((a, b) => a + b, 0).toFixed(2), holeLengths: holes, lateNotes: late.length, late: late.slice(0, 6) };
    };
    return [await run('old'), await run('new'), await run('old'), await run('new')];
  });
  console.log('\n1. Race music through page stalls (0.3-0.8 s busy-waits, 8 of them in 21 s)');
  for (const r of music) {
    console.log(`   ${r.variant === 'old' ? 'fixed 0.25 s lookahead (before)' : 'adaptive lookahead (after)    '}: ${r.holes} holes in the groove, ${r.silentSeconds} s silent  [${r.holeLengths.join(', ')}]`);
    if (r.lateNotes) console.log(`      ${r.lateNotes} notes written after their start time, [s into run, ms late]: ${JSON.stringify(r.late)}`);
  }

  // ---------------------------------------------------------------- 2. the voice budget
  const budget = await page.evaluate(async () => {
    const { AudioEngine } = await import('/src/audio/audio.ts');
    let nodes = 0;
    const proto = AudioContext.prototype;
    for (const k of ['createGain', 'createBiquadFilter', 'createOscillator', 'createBufferSource', 'createPanner', 'createDynamicsCompressor']) {
      const f = proto[k];
      proto[k] = function (...a) {
        nodes += 1;
        return f.apply(this, a);
      };
    }
    // The same flood with the budget switched off (every sound built), for comparison.
    const off = new AudioEngine();
    await off.start();
    off.setVolume(0);
    off.voice = () => true;
    const before = nodes;
    {
      const at = (x, z) => off.listener.clone().set(x, 0, z);
      for (let i = 0; i < 30; i += 1) off.carCrash(at(i, 5), 1, 0.5);
      for (let i = 0; i < 60; i += 1) off.footstep('rock', 1, at(i * 0.3, 2));
      for (let i = 0; i < 40; i += 1) off.bulletImpact('metal', at(i * 0.5, 8));
      for (let i = 0; i < 20; i += 1) off.meleeHit('body', 1, at(1, 1));
      for (let i = 0; i < 20; i += 1) off.whizz(at(0.5, 0.5));
    }
    const nodesNoBudget = nodes - before;
    await off.ctx.close();
    const audio = new AudioEngine();
    await audio.start();
    audio.setVolume(0);
    nodes = 0;
    const at = (x, z) => audio.listener.clone().set(x, 0, z);
    let asked = 0;
    // One frame of chaos: a pile-up, a crowd running, a firefight's bullet strikes, a brawl.
    for (let i = 0; i < 30; i += 1, asked += 1) audio.carCrash(at(i, 5), 1, 0.5);
    for (let i = 0; i < 60; i += 1, asked += 1) audio.footstep('rock', 1, at(i * 0.3, 2));
    for (let i = 0; i < 40; i += 1, asked += 1) audio.bulletImpact('metal', at(i * 0.5, 8));
    for (let i = 0; i < 20; i += 1, asked += 1) audio.meleeHit('body', 1, at(1, 1));
    for (let i = 0; i < 20; i += 1, asked += 1) audio.whizz(at(0.5, 0.5));
    const built = audio.voiceCount;
    const nodesInFlood = nodes;
    // Past the budget, the game's own cues still play.
    audio.play('objective');
    audio.hitTick(true);
    const afterCues = audio.voiceCount;
    await audio.ctx.close();
    return { asked, built, nodesInFlood, nodesNoBudget, afterCues };
  });
  console.log('\n2. Voice budget: one frame asking for 170 one-shots (30 crashes, 60 footsteps, 40 bullet strikes, 20 punches, 20 whizzes)');
  console.log(`   with the budget: ${budget.built} built, ${budget.nodesInFlood} audio nodes; without it: all 170 built, ${budget.nodesNoBudget} audio nodes`);
  console.log(`   two must-play cues after the flood: ${budget.afterCues - budget.built} of 2 played`);

  // ---------------------------------------------------------------- 3. panning cost
  const pan = await page.evaluate(async () => {
    const SR = 48000;
    const SECONDS = 10;
    const N = 32;
    const FRAME = 1 / 60;
    // `listener`: how the camera reaches the audio listener each frame. static: never moves. target: setTargetAtTime
    // (smoothed on the audio thread). value: the value set directly.
    const render = async (model, listener) => {
      const oc = new OfflineAudioContext(2, SR * SECONDS, SR);
      const noise = oc.createBuffer(1, SR, SR);
      const d = noise.getChannelData(0);
      for (let i = 0; i < d.length; i += 1) d[i] = Math.random() * 2 - 1;
      // The camera turning and walking, a frame at a time (the render pauses at each frame, like the game loop).
      const l = oc.listener;
      for (let k = 1; k * FRAME < SECONDS; k += 1) {
        const s = k * FRAME;
        oc.suspend(Math.round(s * SR / 128) * 128 / SR).then(() => {
          const fx = Math.sin(s * 0.8);
          const fz = -Math.cos(s * 0.8);
          const px = s * 1.4;
          if (listener === 'target') {
            l.positionX.setTargetAtTime(px, oc.currentTime, 0.02);
            l.forwardX.setTargetAtTime(fx, oc.currentTime, 0.02);
            l.forwardZ.setTargetAtTime(fz, oc.currentTime, 0.02);
          } else if (listener === 'value') {
            l.positionX.value = px;
            l.forwardX.value = fx;
            l.forwardZ.value = fz;
          }
          oc.resume();
        });
      }
      for (let i = 0; i < N; i += 1) {
        const src = oc.createBufferSource();
        src.buffer = noise;
        src.loop = true;
        const f = oc.createBiquadFilter();
        f.type = 'bandpass';
        f.frequency.value = 400 + i * 120;
        const p = oc.createPanner();
        p.panningModel = model;
        p.distanceModel = 'inverse';
        p.positionX.value = Math.cos(i) * (3 + i);
        p.positionZ.value = Math.sin(i) * (3 + i);
        const g = oc.createGain();
        g.gain.value = 0.02;
        src.connect(f).connect(p).connect(g).connect(oc.destination);
        src.start(0);
      }
      const t = performance.now();
      await oc.startRendering();
      return performance.now() - t;
    };
    const res = {};
    const configs = [];
    for (const listener of ['static', 'target', 'value']) for (const model of ['HRTF', 'equalpower']) configs.push([model, listener]);
    for (const [m, l] of configs) res[`${m} ${l}`] = [];
    // Interleaved, three rounds; the median is kept.
    for (let k = 0; k < 3; k += 1) for (const [m, l] of configs) res[`${m} ${l}`].push(await render(m, l));
    const med = (a) => [...a].sort((x, y) => x - y)[1];
    return { N, seconds: SECONDS, ms: Object.fromEntries(Object.entries(res).map(([k, v]) => [k, med(v)])) };
  });
  const per = (ms) => (ms / pan.seconds / 1000) * 100;
  console.log(`\n3. Panning cost: ${pan.N} panned sources, ${pan.seconds} s rendered offline, the listener moved every 1/60 s (median of 3)`);
  for (const [k, ms] of Object.entries(pan.ms)) console.log(`   ${k.padEnd(18)} ${ms.toFixed(0).padStart(6)} ms  (${per(ms).toFixed(1)}% of real time)`);
} finally {
  await browser.close();
  await server.close();
}
