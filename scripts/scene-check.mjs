// Plays story 2's scenes in the game and photographs them: each scene started from its mission step (the player put
// in its room's doorway when it waits for them), lines tapped through, planning menus answered, cards closed. Also
// photographs every story room from its corners. For checking cameras, staging, lighting and furnishing by eye, and
// for errors (a scene that does not start, a mark that is missing, a page error).
//
//   node scripts/scene-check.mjs [scene ids, comma-separated | all | rooms] [low|medium|high]
//     → test-results/scenes/<scene>-<n>.png, test-results/scenes/room-<name>-<n>.png, and a summary
//
// Starts its own Vite server (no HMR, no file watching). Run it alone (one headless Chrome at a time).

import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const which = process.argv[2] ?? 'all';
const quality = process.argv[3] ?? 'medium';
const port = 5201;
const outDir = join(root, 'test-results', 'scenes');
await mkdir(outDir, { recursive: true });
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));

const { MISSIONS } = await import(pathToFileURL(join(root, 'src/campus/story/v2/missions.ts')).href);
const { SCENES, ROOMS } = await import(pathToFileURL(join(root, 'src/campus/story/v2/scenes.ts')).href);

/** Every scene step: [scene id, mission index, step index]. */
const steps = [];
MISSIONS.forEach((m, mi) => m.steps.forEach((s, si) => {
  if (s.kind === 'scene') steps.push([s.id, mi, si]);
}));
const wanted = which === 'all' ? steps : which === 'rooms' ? [] : steps.filter(([id]) => which.split(',').includes(id));
// The voice test's scenes (TEST_SCENES) are no mission's: played straight from free roam.
const { TEST_SCENES } = await import(pathToFileURL(join(root, 'src/campus/story/v2/scenes.ts')).href);
for (const id of which.split(',')) if (TEST_SCENES[id]) wanted.push([id, -1, -1]);
Object.assign(SCENES, TEST_SCENES);

const server = await createServer({ root, logLevel: 'error', server: { port, strictPort: true, hmr: false, watch: null } });
await server.listen();
const browser = await chromium.launch({ executablePath, headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--autoplay-policy=no-user-gesture-required'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
const warns = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => {
  const t = m.text();
  if (m.type() === 'error') errors.push(t);
  else if (m.type() === 'warning' && /Campus Quest|scene|mark/i.test(t)) warns.push(t);
});
const wait = (ms) => page.waitForTimeout(ms);
const shot = async (name) => {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.screenshot({ path: join(outDir, `${name}.png`) });
};

const summary = [];
try {
  await page.goto(`http://localhost:${port}/campus.html?test&debug=1&quality=${quality}&story=2`, { timeout: 240000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 300000 });
  const err = await page.evaluate(() => window.__error);
  if (err) throw new Error(err);
  await wait(2000);
  await page.evaluate(() => localStorage.removeItem('campus-blackout-profile-v1'));
  await page.waitForSelector('form.cq-name, .m-mi', { timeout: 60000 });
  if (await page.$('form.cq-name')) {
    const inputs = await page.$$('form.cq-name input');
    await inputs[0].fill('Test Player');
    if (inputs[1]) await inputs[1].fill('PAS078BCT001');
    await page.click('form.cq-name button[type=submit], form.cq-name .cq-btn');
    await wait(1200);
  }
  // Into the game (free roam), then each scene from its mission step.
  await page.evaluate(() => {
    const c = window.__campus;
    c.profile.story = 0;
  });
  await page.addStyleTag({ content: '.cq-debug { display: none !important; }' });

  // ---------------------------------------------------------------- the rooms
  if (which === 'all' || which === 'rooms') {
    // Into play (the story's first mission opens on a scene and a cutscene: skipped; not awaited, they wait for input).
    page.evaluate(() => void window.__campus.continueStory?.()).catch(() => {});
    for (let i = 0; i < 12; i += 1) {
      await wait(700);
      await page.evaluate(() => {
        const c = window.__campus;
        c.scenes?.skip?.();
        c.cutscenes?.skip?.();
        c.cinema?.skip?.();
        if (document.querySelector('.cq-overlay')) window.dispatchEvent(new KeyboardEvent('keydown', { code: 'KeyE' }));
      });
    }
    for (const r of ROOMS) {
      const info = await page.evaluate(({ b, n, f, near }) => {
        const c = window.__campus;
        const it = c.world.interiors;
        const room = it.room(b, n, f, near);
        const marks = it.marks(b, n, f, near);
        if (!room || !marks) return null;
        return { x: room.x, z: room.z, y: room.y, w: room.w, d: room.d, marks: [...marks.keys()] };
      }, { b: r.building, n: r.room, f: r.floor ?? 0, near: r.near });
      const label = `${r.building} / ${r.room}`;
      if (!info) {
        summary.push(`ROOM MISSING: ${label}`);
        continue;
      }
      summary.push(`room ${label} (${r.kind}): ${info.w.toFixed(1)} x ${info.d.toFixed(1)} m, marks: ${info.marks.join(' ')}`);
      // Two views across the room from opposite corners, at eye height.
      for (const [k, s] of [[0, 1], [1, -1]]) {
        await page.evaluate(({ x, y, z, w, d, s }) => {
          const c = window.__campus;
          c.player.teleport(x, y + 0.05, z, 0);
          const THREE = c.camera.position.constructor;
          const r = Math.hypot(w, d) * 0.42;
          // The conversation camera holds a view (cinema.ts), so the game's own camera does not move it.
          c.cinema.talk(new THREE(x + s * r * 0.7, y + 1.75, z + s * r * 0.7), new THREE(x, y + 1.0, z), c.camera);
        }, { ...info, s });
        await wait(2600);
        await page.screenshot({ path: join(outDir, `room-${r.room.replace(/[^a-z0-9]+/gi, '_')}-${k}.png`) });
        await page.evaluate(() => window.__campus.cinema.release());
      }
    }
  }

  // ---------------------------------------------------------------- the scenes
  for (const [id, mi, si] of wanted) {
    const def = SCENES[id];
    const t0 = Date.now();
    // The last scene's mission is abandoned where it stands (its pending steps see a new epoch and stop, so it never
    // completes into a results card that would start yet another mission), and any card it left open is closed.
    await page.evaluate(() => {
      const c = window.__campus;
      c.missions.epoch += 1;
      c.cutscenes?.skip?.();
      c.scenes?.skip?.();
      c.cinema?.skip?.();
      c.cinema?.release?.();
      if (document.querySelector('.cq-overlay')) c.ui.close();
      // A card closed that way never answers whoever waits on it (the mission's busy flag): clear it.
      c.missions.busy = false;
    });
    await wait(500);
    // The story as far as this mission (the campus power comes back after mission 3).
    await page.evaluate((mi) => {
      const c = window.__campus;
      c.profile.story = mi;
    }, mi);
    await wait(600);
    // The mission at the scene's step (a 'now' scene plays at once; an 'enter' scene waits for the player); a voice
    // test scene straight away, in free roam, with whether each of its lines has a recording.
    if (mi < 0) {
      const rec = await page.evaluate((sid) => {
        const c = window.__campus;
        c.missions.stop();
        const def = c.scenes.get(sid);
        const lines = def.beats.filter((b) => 'say' in b);
        const missing = lines.filter((b) => !c.clips?.has(b.say, b.line)).map((b) => `${b.say}: ${b.line}`);
        void c.scenes.play(sid, c.camera);
        return { n: lines.length, missing };
      }, id);
      summary.push(`${id}: ${rec.n - rec.missing.length} of ${rec.n} lines recorded${rec.missing.length ? `; missing: ${rec.missing.join(' | ')}` : ''}`);
    } else page.evaluate(({ mi, si }) => window.__campus.startMission(mi, si, true), { mi, si }).catch(() => {});
    await wait(2500);
    if (def.start === 'enter' && def.room) {
      await page.evaluate(({ b, n, f, near }) => {
        const c = window.__campus;
        const ms = c.world.interiors.marks(b, n, f, near);
        const m = ms?.get('door:in') ?? ms?.get('centre');
        if (m) c.player.teleport(m.x, m.y + 0.05, m.z, m.facing + Math.PI);
      }, { b: def.room.building, n: def.room.room, f: def.room.floor ?? 0, near: def.room.near });
    } else if (def.start === 'enter' && def.at) {
      // An outdoor scene: walk-in is the marker's own spot.
      await page.evaluate(() => {
        const c = window.__campus;
        const t = c.missions.targets(c.kart.position).main;
        if (t) c.player.teleport(t.x, c.ground.heightAt(t.x, t.z), t.z, 0);
      });
    }
    let started = false;
    for (let i = 0; i < 40 && !started; i += 1) {
      started = await page.evaluate(() => !!window.__campus.scenes?.playing);
      if (!started) await wait(250);
    }
    if (!started) {
      const why = await page.evaluate((def) => {
        const c = window.__campus;
        const m = c.missions;
        const p = c.player.renderPos;
        const r = def.room;
        const room = r ? c.world.interiors.room(r.building, r.room, r.floor ?? 0, r.near) : null;
        const inside = r ? c.world.interiors.inRoom(r.building, r.room, p.x, p.y, p.z, r.floor ?? 0, -0.1, r.near) : null;
        return `step ${m.index}:${m.step} ${m.stepDef?.kind ?? '-'} busy ${m.busy} player (${p.x.toFixed(1)}, ${p.y.toFixed(1)}, ${p.z.toFixed(1)}) room ${room ? `(${room.x.toFixed(1)}, ${room.y.toFixed(1)}, ${room.z.toFixed(1)})` : 'none'} inside ${inside} cutscene ${!!c.cutscenes?.playing} cinema ${!!c.cinema?.playingShots} modal ${!!c.ui.modal}`;
      }, def);
      summary.push(`SCENE DID NOT START: ${id} (mission ${mi + 1} step ${si + 1}): ${why}`);
      continue;
    }
    let n = 0;
    for (let k = 0; k < 90; k += 1) {
      const st = await page.evaluate(() => ({
        playing: !!window.__campus.scenes?.playing,
        menu: !!document.querySelector('.cq-scene-menu.on'),
        overlay: !!document.querySelector('.cq-overlay'),
        board: !!document.querySelector('.cq-board, .cq-overlay--board'),
      }));
      if (!st.playing) break;
      if (k % 2 === 0 && n < 14) await shot(`${id}-${String(n++).padStart(2, '0')}`);
      if (st.menu) {
        // Look at every choice once, then "that's enough".
        const opts = await page.$$('.cq-scene-menu__o:not(.seen):not(.done)');
        if (opts.length) await opts[0].click();
        else await page.click('.cq-scene-menu__o.done');
        await wait(900);
        continue;
      }
      if (st.board) {
        await shot(`${id}-board`);
        // The board's own Back button (a DOM click: the board re-renders, so a Playwright click never settles).
        await page.evaluate(() => (document.querySelector('.cq-board > .cq-btn') ?? document.querySelector('.cq-board .cq-btn:not([disabled])'))?.click());
        await wait(600);
        continue;
      }
      if (st.overlay) {
        await page.keyboard.press('KeyE');
        await wait(400);
        continue;
      }
      // A line: let it play a moment, then tap on.
      await wait(1100);
      await page.keyboard.down('KeyE');
      await wait(60);
      await page.keyboard.up('KeyE');
      await wait(300);
    }
    const still = await page.evaluate(() => !!window.__campus.scenes?.playing);
    if (still) await page.evaluate(() => window.__campus.scenes.skip());
    summary.push(`scene ${id}: ${n} shots, ${((Date.now() - t0) / 1000).toFixed(0)} s${still ? ' (skipped at the end: did not finish)' : ''}`);
  }
} finally {
  await writeFile(join(outDir, 'summary.txt'), [...summary, '', 'warnings:', ...warns, '', 'errors:', ...errors].join('\n'));
  console.log(summary.join('\n'));
  if (warns.length) console.log('\nwarnings:\n' + [...new Set(warns)].slice(0, 30).join('\n'));
  if (errors.length) console.log('\nerrors:\n' + [...new Set(errors)].slice(0, 30).join('\n'));
  await browser.close();
  await server.close();
}
