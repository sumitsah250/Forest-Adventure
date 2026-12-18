// The WRC Library from the place its reference photograph was taken (on the paved path east of its gate, looking
// west into the entrance recess): held camera shots for before/after comparisons of its exterior
// (src/campus/libraryBuilding.ts), plus FPS and draw calls in each.
//
//   node scripts/library-check.mjs [low|medium|high] [label] [sky]
//     → test-results/library-<label>-<quality>-<shot>.png
//
//   LIB_SHOTS=photo,porch  only these shots
//   LIB_PROBE=1            also print the ground's height round the entrance, the floor and the door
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
const only = process.env.LIB_SHOTS ? process.env.LIB_SHOTS.split(',') : null;
const probe = !!process.env.LIB_PROBE;
const port = 5199;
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
      const rows = [];
      const xs = [16, 19, 21, 23, 25, 27, 29, 32, 36];
      rows.push(`ground, x across: ${xs.join(' ')}`);
      for (let z = -38; z <= -16; z += 2) rows.push(`  z ${z}: ${xs.map((x) => h(x, z)).join('  ')}`);
      const b = c.world?.footprints?.find?.((f) => /WRC Library/.test(f.b.name ?? ''));
      if (b) rows.push(`floor ${b.floor?.toFixed?.(2)} top ${b.top?.toFixed?.(2)}`);
      const e = [...(c.world?.entrances ?? [])].find(([bb]) => /WRC Library/.test(bb.name ?? ''))?.[1];
      if (e) rows.push(`entrance door ${e.doorX.toFixed(2)}, ${e.doorZ.toFixed(2)}; wait ${e.x.toFixed(2)}, ${e.z.toFixed(2)}, y ${e.y.toFixed(2)}`);
      const meshes = [];
      c.scene.traverse((o) => { if (o.isMesh && /^library-/.test(o.name)) meshes.push(o.name); });
      return { rows, meshes };
    });
    console.log(info.rows.join('\n'));
    console.log(`library meshes: ${info.meshes.join(', ') || '(none)'}`);
  }

  // Shots in world terms: [name, eye x, eye z, eye height over the ground there, look-at x, z, height over the
  // ground at the gate, fov]. The gate is at (19.2, -28.2) in the east wall of the recess; the wing south of it
  // (its east face x 25.2, z -26.7 to -17.5) stands forward on the photo's left; the Electronics block's
  // two-storey south face (z -38) is on its right.
  const shots = [
    ['photo', 32.6, -29.2, 1.25, 19.2, -26.8, 2.5, 50],
    ['near', 30, -28.6, 1.5, 19.2, -27.6, 2.2, 55],
    ['porch', 24, -28.6, 1.6, 19.2, -28.4, 1.8, 65],
    ['wing', 34, -16, 1.6, 25.2, -22.5, 2, 55],
    ['north', 1.5, -43, 1.7, 8, -32.4, 2, 60],
    ['aerial', 48, -10, 22, 14, -22, 1, 55],
  ];
  for (const [name, x, z, eye, tx, tz, lookY, fov] of shots) {
    if (only && !only.includes(name)) continue;
    await page.evaluate(async ([x, z, eye, tx, tz, lookY, fov]) => {
      const c = window.__campus;
      const V = c.camera.position.constructor;
      const gy = c.ground.heightAt(x, z);
      const ty = c.ground.heightAt(19.6, -28.2);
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
    const file = `library-${label}-${quality}-${name}.png`;
    await page.screenshot({ path: join(outDir, file) });
    // The building's own share of the frame's draws (its meshes are named library-*): drawn once without them.
    const own = await page.evaluate(() => new Promise((res) => {
      const c = window.__campus;
      const list = [];
      c.scene.traverse((o) => { if (o.isMesh && /^library-/.test(o.name)) list.push(o); });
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
    console.log(`  ${name}: ${m.fps.toFixed(1)} fps, ${m.calls} draws (library ${own.draws} from ${own.meshes} meshes) → ${file}`);
  }
  if (errors.length) console.log(`console errors: ${errors.length}\n    ${errors.slice(0, 8).join('\n    ')}`);
} finally {
  await browser.close();
  await server.close();
}
