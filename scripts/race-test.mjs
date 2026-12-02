// Go-kart race test (story 2): a whole WRC Go-Kart Grand Prix (two laps of the campus in Kalki buggies) from
// free roam with the player's buggy on autopilot, then the Sunrise Fest ending's race step (reaching the start
// line starts the race, a finish moves the story on). Fails on any console error, a race that does not finish,
// buggies that keep needing to be put back on the line, a course that is not put up for the race or not taken
// down after it, or Kalki not back where the player stopped.
//
//   npm run test:race            (add --show to watch it; about 7 minutes)
//
// Starts its own Vite server on port 5198 and uses the local Chrome or Edge (playwright-core).

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = 5198;
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => existsSync(p));

const server = await new Promise((resolve, reject) => {
  const proc = spawn(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), '--port', String(port), '--strictPort'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  let done = false;
  proc.stdout.on('data', (d) => {
    if (!done && /Local:|ready in/i.test(d.toString())) {
      done = true;
      resolve(proc);
    }
  });
  proc.on('exit', (code) => {
    if (!done) reject(new Error(`vite exited ${code}`));
  });
});

const browser = await chromium.launch({ executablePath, headless: !process.argv.includes('--show'), args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});
const wait = (ms) => page.waitForTimeout(ms);
let failed = false;
const check = (ok, what) => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failed = true;
};

/** Until the game is playing with nothing over it: skips cutscenes and shots, closes cards. */
async function settle() {
  for (let i = 0; i < 40; i += 1) {
    const busy = await page.evaluate(() => {
      const c = window.__campus;
      if (c.cutscenes.playing) c.cutscenes.skip();
      if (c.cinema.playingShots) c.cinema.skip();
      if (c.ui.modal) c.ui.close();
      return c.state !== 'play' || c.ui.modal || c.cinema.playingShots || c.cutscenes.playing;
    });
    if (!busy) return;
    await wait(250);
  }
  throw new Error(`the game did not settle into play (state ${await page.evaluate(() => window.__campus.state)})`);
}

/** Runs one race to its results card (the player on autopilot), closes it, and returns the result. */
async function runRace(start) {
  await page.evaluate((start) => {
    const c = window.__campus;
    window.__race = null;
    const go = c.race.start.bind(c.race);
    c.race.start = (o) => go(o).then((r) => ((window.__race = r), r));
    c.race.autopilot = true;
    // Free roam: sign up as at the desk (the card's Start is pressed below).
    if (start) void c.registerRace();
  }, start);
  if (start) {
    await page.waitForSelector('.race-signup', { timeout: 10000 });
    await wait(400);
    await page.keyboard.press('KeyE');
  }
  await page.waitForFunction(() => window.__campus.race.state !== 'idle', null, { timeout: 60000 });
  const up = await page.evaluate(() => {
    const c = window.__campus;
    return { counts: c.race.courseNow?.counts ?? null, course: !!c.scene.getObjectByName('race-course'), kalkiHidden: !c.kart.vehicle.phys.body.isEnabled() };
  });
  await page.waitForFunction(() => window.__campus.race.state === 'results' && window.__campus.ui.modal, null, { timeout: 400000 });
  const stats = await page.evaluate(() => ({ ...window.__campus.race.stats }));
  const lapsShown = await page.evaluate(() => !!document.querySelector('.race-results__laps'));
  await wait(500);
  await page.keyboard.press('KeyE');
  await page.waitForFunction(() => window.__race !== null, null, { timeout: 10000 });
  return { result: await page.evaluate(() => window.__race), stats, up, lapsShown };
}

try {
  await page.addInitScript(() => {
    if (!localStorage.getItem('campus-blackout-profile-v1')) localStorage.setItem('campus-blackout-profile-v1', JSON.stringify({ version: 1, storyVersion: 2, name: 'Race Test', roll: 'PAS000TST000' }));
  });
  const t0 = Date.now();
  await page.goto(`http://localhost:${port}/campus.html?story=2&debug=1&test&quality=low`);
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 240000 });
  const err = await page.evaluate(() => window.__error);
  if (err) throw new Error(err);
  console.log(`loaded in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  // Into the game (mission 1), then free roam with nothing on screen (cutscene, intro shot or card).
  // The title screen comes up a few seconds after loading; a jump before it would be undone by it.
  await page.waitForSelector('.m-mi', { timeout: 60000 });
  await page.evaluate(() => window.__debug.jump(0));
  await wait(3000);
  await page.evaluate(() => window.__campus.missions.stop());
  await settle();

  console.log('free roam race');
  const a = await runRace(true);
  check(!!a.result && !a.result.quit, `finished ${a.result?.place ? `${a.result.place} of ${a.result.board.length}` : ''} in ${a.result?.time?.toFixed(1)} s`);
  check(a.result?.board.length === 6, 'six racers on the board');
  check((a.result?.board[0]?.time ?? 999) < 190, `winner inside 190 s (${a.result?.board[0]?.time.toFixed(1)} s)`);
  check(a.stats.resets <= 4, `buggies put back on the line: ${a.stats.resets}`);
  check(a.stats.jumpCams >= 3, `jump close-ups: ${a.stats.jumpCams}`);
  check(a.stats.horns >= 1 && a.stats.cheers >= 4, `lap horn and crowds cheering (horns ${a.stats.horns}, cheers ${a.stats.cheers})`);
  const c0 = a.up.counts;
  check(a.up.course && !!c0 && c0.tyres > 40 && c0.closures >= 8 && c0.boards >= 6 && c0.cones > 20, `course put up for the race (${JSON.stringify(c0)})`);
  check(a.up.kalkiHidden, 'Kalki stowed while racing');
  check(a.stats.replays === 1 && a.stats.moments >= 2, `replay of the best moments played (${a.stats.moments} moments)`);
  check(a.lapsShown && a.result?.laps?.length === 2, `lap times on the results (${a.result?.laps?.map((t) => t.toFixed(1)).join(', ')})`);
  const after = await page.evaluate(() => {
    const c = window.__campus;
    const k = c.kart.position;
    const p = c.player.position;
    return { mode: c.mode, raceBest: c.profile.raceBest, course: !!c.scene.getObjectByName('race-course'), kalki: c.kart.vehicle.phys.body.isEnabled() && c.kart.root.children.some((o) => o.visible), near: Math.hypot(k.x - p.x, k.z - p.z) };
  });
  check(after.mode === 'foot' && after.raceBest !== null, `back on foot, best time saved (${after.mode}, ${after.raceBest?.toFixed(1)})`);
  check(!after.course, 'course taken down after the race');
  check(after.kalki && after.near < 4, `Kalki back beside the player (${after.near.toFixed(1)} m)`);

  console.log('Sunrise Fest race step');
  await page.evaluate(() => {
    const c = window.__campus;
    void c.missions.begin(c.missionCount - 1, 3);
  });
  await wait(2500);
  await settle();
  check(await page.evaluate(() => window.__campus.missions.stepDef?.kind === 'race'), 'the ending is on its race step');
  // At the registration desk: E to sign up, E again on the card's Start.
  await page.evaluate(() => {
    const c = window.__campus;
    const g = c.race.deskAt;
    c.player.teleport(g.x, g.y + 0.05, g.z, 0);
  });
  await wait(1200);
  check(await page.evaluate(() => window.__campus.missions.promptText === 'Sign up for the Go-Kart Grand Prix'), 'the desk offers the sign-up');
  await page.keyboard.press('KeyE');
  await page.waitForSelector('.race-signup', { timeout: 10000 });
  await wait(400);
  await page.keyboard.press('KeyE');
  const b = await runRace(false);
  check(!!b.result && !b.result.quit, `story race finished ${b.result?.place ?? '?'}`);
  await wait(2500);
  const step = await page.evaluate(() => ({ step: window.__campus.missions.step, kind: window.__campus.missions.stepDef?.kind }));
  check(step.step === 4, `the story moved on (step ${step.step}, ${step.kind})`);
  check(errors.length === 0, `console errors: ${errors.length ? errors.slice(0, 5).join(' | ') : 'none'}`);
} catch (e) {
  failed = true;
  console.error(e);
} finally {
  await browser.close();
  server.kill();
}
console.log(failed ? 'FAILED' : 'passed');
process.exit(failed ? 1 : 0);
