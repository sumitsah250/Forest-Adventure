// The Department of Civil Engineering (B block) from the places its reference photographs were taken: held camera
// shots for before/after comparisons of its exterior (src/campus/civilBuilding.ts), plus FPS and draw calls in each.
//
//   node scripts/civil-check.mjs [low|medium|high] [label] [sky]
//     → test-results/civil-<label>-<quality>-<shot>.png
//
//   CIVIL_SHOTS=south,stairs  only these shots
//   CIVIL_PROBE=1             also print the ground's height round the building, its floor and its doors
//
// Starts its own Vite server (no HMR, no file watching) so edits elsewhere don't reload the page mid-run.
// Run it alone: two headless Chromes at once run this laptop out of memory (see the browser-test notes).

import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const quality = process.argv[2] ?? 'high';
const label = process.argv[3] ?? 'run';
const sky = process.argv[4] ?? 'afternoon';
const only = process.env.CIVIL_SHOTS ? process.env.CIVIL_SHOTS.split(',') : null;
const probe = !!process.env.CIVIL_PROBE;
const port = 5198;
const outDir = join(root, 'test-results');
await mkdir(outDir, { recursive: true });
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));

const server = await createServer({ root, logLevel: 'error', server: { port, strictPort: true, hmr: false, watch: null } });
await server.listen();
const browser = await chromium.launch({ executablePath, headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=1600,940'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(`${m.type()}: ${m.text()}`);
});

try {
  const t0 = Date.now();
  await page.goto(`http://localhost:${port}/campus.html?test&debug=1&quality=${quality}&story=2`, { timeout: 240000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 300000 });
  const err = await page.evaluate(() => window.__error);
  if (err) throw new Error(err);
  console.log(`loaded in ${((Date.now() - t0) / 1000).toFixed(1)} s`);
  const wait = (ms) => page.waitForTimeout(ms);
  await wait(2500);
  await page.evaluate(() => localStorage.removeItem('campus-blackout-profile-v1'));
  await page.waitForSelector('form.cq-name, .m-mi', { timeout: 60000 });
  if (await page.$('form.cq-name')) {
    const inputs = await page.$$('form.cq-name input');
    await inputs[0].fill('Test Player');
    if (inputs[1]) await inputs[1].fill('PAS078BCT001');
    await page.click('form.cq-name button[type=submit], form.cq-name .cq-btn');
    await wait(1200);
  }
  await page.click('.m-mi >> text=/^(Start game|New game)$/i');
  if (await page.$('.m-dlg')) await page.click('.m-dlg .m-btn--amber');
  await wait(1500);
  for (let i = 0; i < 8 && (await page.$('.cq-dialog')); i += 1) {
    await page.keyboard.press('KeyE');
    await wait(150);
  }
  await page.evaluate(() => window.__campus.cutscenes?.skip?.());
  await wait(800);
  const ov = await page.$('.cq-overlay--click');
  if (ov) await ov.click();
  await wait(800);
  await page.addStyleTag({ content: '.cq-dialog, .cq-message, .cq-overlay, .cq-hud, .cq-objective, .cq-debug, .cq-minimap, .cq-toast { display: none !important; }' });
  await page.evaluate((s) => window.__debug?.sky(s), sky);
  await wait(3000);

  if (probe) {
    const info = await page.evaluate(() => {
      const c = window.__campus;
      const h = (x, z) => +c.ground.heightAt(x, z).toFixed(2);
      const dem = (x, z) => (c.ground.demAt ? +c.ground.demAt(x, z).toFixed(2) : NaN);
      const rows = [];
      // Along the south face (z 48) and down the ends.
      for (let x = 46; x <= 76; x += 6) rows.push(`x ${x}: S(z 50) ${h(x, 50)}  S(z 54) ${h(x, 54)}`);
      for (let z = 28; z <= 52; z += 8) rows.push(`z ${z}: W(x 46) ${h(46, z)}  E(x 76) ${h(76, z)}`);
      // North of the building, where the yard, the walkway and the footpath above are: graded / natural.
      rows.push(`north (graded/natural), x across: ${[50, 54, 58, 61, 64, 68, 72].join(' ')}`);
      for (let z = 6; z <= 30; z += 2) rows.push(`  z ${z}: ${[50, 54, 58, 61, 64, 68, 72].map((x) => `${h(x, z)}/${dem(x, z)}`).join('  ')}`);
      const b = c.world?.footprints?.find?.((f) => /Civil Engineering/.test(f.b.name ?? ''));
      if (b) rows.push(`floor ${b.floor?.toFixed?.(2)} top ${b.top?.toFixed?.(2)}`);
      const e = [...(c.world?.entrances ?? [])].find(([bb]) => /Department of Civil/.test(bb.name ?? ''))?.[1];
      if (e) rows.push(`entrance door ${e.doorX.toFixed(2)}, ${e.doorZ.toFixed(2)}; wait ${e.x.toFixed(2)}, ${e.z.toFixed(2)}, y ${e.y.toFixed(2)}`);
      const meshes = [];
      c.scene.traverse((o) => { if (o.isMesh && /^civil-/.test(o.name)) meshes.push(o.name); });
      return { rows, meshes };
    });
    console.log(info.rows.join('\n'));
    console.log(`civil meshes: ${info.meshes.join(', ') || '(none)'}`);
  }

  if (process.env.CIVIL_WALK) {
    // Walk the way in: from the footpath at the walkway's north end, straight south (yaw π faces +z) along the
    // walkway, up the stair and through the first-floor door. Reports where the player got to, every second.
    // First through the story's opening until nothing has been modal for a while, with no mission running (as
    // scripts/traversal-check.mjs does): the overlays hidden above still take the keys.
    await page.evaluate(() => {
      for (const s of document.querySelectorAll('style')) if (s.textContent.includes('.cq-overlay, .cq-hud')) s.remove();
    });
    const settle = async () => {
      let calm = 0;
      for (let i = 0; i < 100 && calm < 5; i += 1) {
        const busy = await page.evaluate(() => {
          const c = window.__campus;
          if (c.cutscenes?.playing) c.cutscenes.skip();
          if (c.cinema.playingShots) c.cinema.skip();
          return c.ui.modal || c.cinema.playingShots || !!c.cutscenes?.playing || !!document.querySelector('.cq-overlay--click');
        });
        if (!busy) {
          calm += 1;
          await wait(300);
          continue;
        }
        calm = 0;
        const ov = await page.$('.cq-overlay--click');
        if (ov) await ov.click().catch(() => {});
        await page.keyboard.press('KeyE');
        await wait(250);
      }
    };
    await settle();
    await page.evaluate(() => window.__campus.missions.stop());
    await settle();
    await page.evaluate(() => {
      const c = window.__campus;
      c.player.teleport(61.15, c.ground.heightAt(61.15, 15.4), 15.4, Math.PI);
      c.player.yaw = Math.PI;
      c.timeScale = 1;
    });
    await wait(800);
    await page.keyboard.down('KeyW');
    for (let s = 1; s <= 15; s += 1) {
      await wait(1000);
      const p = await page.evaluate(() => {
        const q = window.__campus.player.position;
        return `${q.x.toFixed(2)}, ${q.y.toFixed(2)}, ${q.z.toFixed(2)}`;
      });
      console.log(`  walk ${s} s: ${p}`);
    }
    await page.keyboard.up('KeyW');
    await page.addStyleTag({ content: '.cq-dialog, .cq-message, .cq-overlay, .cq-hud, .cq-objective, .cq-debug, .cq-minimap, .cq-toast { display: none !important; }' });
  }

  // Shots in world terms: [name, eye x, eye z, eye height over the ground there, look-at x, z, height over the
  // ground at the building's middle, fov]. The building runs x 48.2-74.1, z 30.6-48; both reference photographs are
  // of its north face (z 30.6): the first from a drone straight in front of the stair, the second from the
  // footpath's far side past the small stone building (x 52-60, z 3-12).
  const shots = [
    ['drone', 61.2, 4, 9, 61.2, 33, 7, 52],
    ['nw', 43, -6, 2.2, 60, 36, 6.5, 45],
    ['north', 61.2, 8, 1.7, 61.2, 30, 5, 60],
    ['walkway', 61.2, 16.2, 1.6, 61.2, 30.6, 4.6, 62],
    ['stair-side', 53.5, 21.5, 1.6, 61.2, 25.5, 2.2, 66],
    ['yard', 66, 25.5, 1.6, 58.5, 30.6, 2.6, 66],
    ['south', 61.2, 80, 1.6, 61.2, 47, 7.5, 50],
    ['east', 96, 39, 1.7, 74, 39, 6, 55],
    ['aerial', 30, 90, 40, 61, 38, 3, 50],
    ['aerial-n', 85, -8, 26, 61, 36, 2, 50],
  ];
  for (const [name, x, z, eye, tx, tz, lookY, fov] of shots) {
    if (only && !only.includes(name)) continue;
    await page.evaluate(async ([x, z, eye, tx, tz, lookY, fov]) => {
      const c = window.__campus;
      const V = c.camera.position.constructor;
      const gy = c.ground.heightAt(x, z);
      const ty = c.ground.heightAt(61.2, 39);
      // The player stands well away, behind the camera.
      const dx = x - tx, dz = z - tz, d = Math.hypot(dx, dz) || 1;
      const px = x + (dx / d) * 30, pz = z + (dz / d) * 30;
      c.player.teleport(px, c.ground.heightAt(px, pz), pz, 0);
      c.camera.fov = fov;
      c.camera.updateProjectionMatrix();
      c.cinema.talk(new V(x, gy + eye, z), new V(tx, ty + lookY, tz), c.camera);
      c.cinema.setBars?.(false);
    }, [x, z, eye, tx, tz, lookY, fov]);
    await wait(2200);
    const m = await page.evaluate(() => new Promise((res) => {
      const r = window.__campus.renderer;
      let n = 0;
      const t0 = performance.now();
      const tick = () => {
        n += 1;
        if (performance.now() - t0 < 1500) requestAnimationFrame(tick);
        else res({ fps: (n * 1000) / (performance.now() - t0), calls: r.info.render.calls });
      };
      requestAnimationFrame(tick);
    }));
    const file = `civil-${label}-${quality}-${name}.png`;
    await page.screenshot({ path: join(outDir, file) });
    // The building's own share of the frame's draws (its meshes are named civil-*): drawn once without them.
    const own = await page.evaluate(() => new Promise((res) => {
      const c = window.__campus;
      const list = [];
      c.scene.traverse((o) => { if (o.isMesh && /^civil-/.test(o.name)) list.push(o); });
      requestAnimationFrame(() => {
        const withIt = c.renderer.info.render.calls;
        for (const o of list) o.visible = false;
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const without = c.renderer.info.render.calls;
          for (const o of list) o.visible = true;
          res({ meshes: list.length, draws: withIt - without });
        }));
      });
    }));
    console.log(`  ${name}: ${m.fps.toFixed(1)} fps, ${m.calls} draws (civil ${own.draws} from ${own.meshes} meshes) → ${file}`);
  }
  if (errors.length) console.log(`console errors: ${errors.length}\n    ${errors.slice(0, 8).join('\n    ')}`);
} finally {
  await browser.close();
  await server.close();
}
