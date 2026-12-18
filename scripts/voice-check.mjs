// Story 2's recorded voices in the game (src/campus/voiceClips.ts): every recording loads and decodes, a line said in
// a conversation, on the radio, by MITRA and in a subtitle plays its recording (heard on the voice output, not the
// browser's speech), a line with the player's name in it finds its recording, and a line with no recording still
// falls back to the browser's voice. Story 3 keeps the browser's voices only.
//
//   node scripts/voice-check.mjs [--show]
//
// Starts its own Vite server (port 5196, no hot reload). About two minutes.

import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import { lines } from './voice-lines.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = 5196;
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

/** The game on `story`, in play, audio running; browser speech counted, the voice output metered. */
async function open(story) {
  const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
  page.on('pageerror', (e) => errors.push(`story ${story}: ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`story ${story}: ${m.text()}`); });
  await page.addInitScript((story) => {
    if (!localStorage.getItem('campus-blackout-profile-v1')) localStorage.setItem('campus-blackout-profile-v1', JSON.stringify({ version: 1, storyVersion: story, name: 'Voice Test', roll: 'PAS000TST000' }));
    // Count what the browser's speech is asked to say.
    window.__spoken = [];
    if (window.speechSynthesis) {
      const speak = speechSynthesis.speak.bind(speechSynthesis);
      speechSynthesis.speak = (u) => { window.__spoken.push(u.text); speak(u); };
    }
  }, story);
  await page.goto(`http://localhost:${port}/campus.html?story=${story}&debug=1&test&quality=low`, { waitUntil: 'commit', timeout: 240000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 240000 });
  const err = await page.evaluate(() => window.__error);
  if (err) throw new Error(err);
  await page.waitForSelector('.m-mi', { timeout: 60000 });
  await page.evaluate(async () => {
    const c = window.__campus;
    await c.audio.start();
    // Meter the recorded voices' output (voiceClips.ts `out`) with an analyser.
    if (c.clips) {
      const an = c.audio.ctx.createAnalyser();
      an.fftSize = 2048;
      c.clips.out.connect(an);
      window.__peak = 0;
      const buf = new Float32Array(an.fftSize);
      setInterval(() => {
        an.getFloatTimeDomainData(buf);
        for (const v of buf) window.__peak = Math.max(window.__peak, Math.abs(v));
      }, 30);
    }
  });
  return page;
}

/**
 * Shows a card (`ui.dialog`) and waits `ms`; returns the voice output's peak and what the browser's speech was asked
 * to say meanwhile. The card is closed after.
 */
async function say(page, how, ms = 2500) {
  await page.evaluate((how) => {
    window.__peak = 0;
    window.__spoken = [];
    void window.__campus.ui.dialog(how.name, how.role, [how.line], how.who);
  }, how);
  await page.waitForTimeout(ms);
  const r = await page.evaluate(() => {
    const img = document.querySelector('.cq-talk__face img');
    return { peak: window.__peak ?? 0, spoken: window.__spoken.slice(), playing: !!window.__campus.clips?.current, face: img?.getAttribute('src') ?? '', faceLoaded: !!img && img.complete && img.naturalWidth > 0 };
  });
  await page.keyboard.press('Enter');
  await page.waitForTimeout(150);
  await page.keyboard.press('Enter');
  await page.evaluate(() => window.__campus.ui.modal && window.__campus.ui.close());
  return r;
}

try {
  // ---- story 2
  const page = await open(2);
  await page.waitForFunction(() => window.__campus.clips?.has('mitra', 'Intruder identified: {name}, roll {roll}. Please remain where you are.'), null, { timeout: 30000 });
  check(true, 'the recordings\' manifest loads');

  // Every recording fetches and decodes.
  const all = await page.evaluate(async () => {
    const m = await (await fetch('/assets/audio/voices/v2/manifest.json')).json();
    const ctx = window.__campus.audio.ctx;
    const bad = [];
    let n = 0;
    let secs = 0;
    for (const [who, keys] of Object.entries(m)) {
      for (const k of keys) {
        n += 1;
        try {
          const b = await ctx.decodeAudioData(await (await fetch(`/assets/audio/voices/v2/${who}/${k}.mp3`)).arrayBuffer());
          secs += b.duration;
          if (b.duration < 0.4) bad.push(`${who}/${k} (${b.duration.toFixed(2)} s)`);
        } catch (e) {
          bad.push(`${who}/${k} (${e})`);
        }
      }
    }
    return { n, secs, bad };
  });
  // Every line story 2 speaks has its recording (scripts/voice-lines.mjs lists them), and each decodes.
  const want = lines().length;
  check(all.n === want && !all.bad.length, `${all.n} of ${want} recordings decode, ${(all.secs / 60).toFixed(1)} minutes${all.bad.length ? `; bad: ${all.bad.join(', ')}` : ''}`);

  const cases = [
    { what: 'a conversation (Krishna Dai)', name: 'Krishna Dai', role: 'Cafeteria', who: 'krishna', line: "Still awake? Me too… and tonight, the chiya's free." },
    { what: 'a radio call (Asha)', name: 'Asha', role: 'on the radio', who: 'asha', line: "It's Sumit! He's on his motorbike with the red pen drive!" },
    { what: 'MITRA, with the player\'s name in the line', name: 'MITRA', role: 'Campus AI', who: 'mitra', line: 'There you are, {name}. The attendance register thanks you.' },
    { what: 'Sumit, the villain', name: 'Sumit dai', role: 'on the radio', who: 'sumit', line: 'You were supposed to be simple.' },
    { what: 'a member of staff (Campus Chief)', name: 'Campus Chief', role: '', who: 'chief', line: "So you're the student who kept our campus safe last night. Thank you." },
  ];
  for (const c of cases) {
    const r = await say(page, c);
    check(r.peak > 0.02 && r.spoken.length === 0, `${c.what}: recording heard (peak ${r.peak.toFixed(3)}), browser speech ${r.spoken.length ? `used: "${r.spoken[0]}"` : 'not used'}`);
    // Sumit's card shows his photo (portraits.ts PHOTOS); everyone else's is made from their model.
    if (c.who === 'sumit') check(r.face.endsWith('portraits/sumit.webp') && r.faceLoaded, `Sumit's card shows his photo (${r.face || 'no picture'}${r.faceLoaded ? ', loaded' : ', not loaded'})`);
    if (c.who === 'krishna') check(r.face.startsWith('data:image') && r.faceLoaded, 'Krishna Dai\'s card keeps the portrait made from his model');
  }
  // A cutscene subtitle line (dialogue.ts Subtitles), through the same speak hook.
  const sub = await page.evaluate(async () => {
    window.__peak = 0;
    window.__spoken = [];
    window.__campus.ui.dialogue.speak({ id: 'mitra', name: 'MITRA', role: '' }, 'mitra', 'Main gate: closing.', 'Main gate: closing.');
    await new Promise((r) => setTimeout(r, 2000));
    return { peak: window.__peak, spoken: window.__spoken.slice() };
  });
  check(sub.peak > 0.02 && !sub.spoken.length, `a cutscene line (MITRA): recording heard (peak ${sub.peak.toFixed(3)})`);
  // Skipping a card stops its line.
  const stop = await page.evaluate(async () => {
    const c = window.__campus;
    c.ui.dialogue.speak({ id: 'asha', name: 'Asha', role: 'on the radio' }, 'radio', 'x', 'Krishna Dai heard that Sumit built MITRA alone and warned it was dangerous in the wrong hands. The committee shelved his report.');
    await new Promise((r) => setTimeout(r, 900));
    const before = !!c.clips.current;
    c.ui.dialogue.hush();
    await new Promise((r) => setTimeout(r, 300));
    return { before, after: !!c.clips.current };
  });
  check(stop.before && !stop.after, 'hushing (a card skipped, the game paused) stops the line');
  // A line with no recording (reworded since): the browser's voice reads it.
  const none = await say(page, { name: 'Asha', role: 'on the radio', who: 'asha', line: 'A line nobody has recorded yet.' }, 1200);
  check(none.peak < 0.005 && none.spoken.length === 1, `a line with no recording: browser speech reads it (${none.spoken.length} call${none.spoken.length === 1 ? '' : 's'})`);
  await page.close();

  // ---- story 3: no recordings, browser voices as before
  const p3 = await open(3);
  const s3 = await p3.evaluate(() => !window.__campus.clips);
  check(s3, 'story 3: no recorded voices (browser voices only)');
  await p3.close();
  check(errors.length === 0, `console errors: ${errors.length ? errors.slice(0, 5).join(' | ') : 'none'}`);
} finally {
  await browser.close();
  await server.close();
}
console.log(failed ? 'FAILED' : 'passed');
if (failed) process.exitCode = 1;
