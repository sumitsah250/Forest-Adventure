// The RIC from the places its reference photographs were taken: held camera shots for before/after comparisons
// of its exterior (src/campus/ric.ts), plus FPS and draw calls in each.
//
//   node scripts/ric-check.mjs [low|medium|high] [label] [sky]
//     → test-results/ric-<label>-<quality>-<shot>.png
//
//   RIC_SHOTS=front,porch  only these shots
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
const only = process.env.RIC_SHOTS ? process.env.RIC_SHOTS.split(',') : null;
const port = 5197;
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

  // The RIC's front (south-east) wall runs from (42.6, -79) to (53.8, -93.1); u along it (south-west to north-east),
  // n out of it. Shots: [name, metres along u from the front's middle, metres out, eye height, look-at along u,
  // look-at height, fov].
  const shots = [
    ['front', 0, 42, 1.7, 0, 6, 55],
    ['front-left', -24, 32, 1.7, -2, 6, 60],
    ['front-right', 22, 30, 1.7, 2, 6, 60],
    ['porch', 0, 13, 1.6, 0, 3.2, 65],
    ['tower', 2, 20, 1.7, 0, 10, 50],
    ['sw-wing', -16, 16, 1.7, -14, 5, 65],
    ['ne-end', 30, 8, 1.7, 14, 5, 70],
    ['aerial', -10, 70, 45, 0, 4, 55],
    ['back', 0, -55, 1.7, 0, 6, 60],
  ];
  for (const [name, along, out, eye, lookAlong, lookY, fov] of shots) {
    if (only && !only.includes(name)) continue;
    await page.evaluate(async ([along, out, eye, lookAlong, lookY, fov]) => {
      const c = window.__campus;
      const a = [42.6, -79], b = [53.8, -93.1];
      const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
      const u = [(b[0] - a[0]) / L, (b[1] - a[1]) / L];
      const n = [-u[1], u[0]];
      // Outward: away from the building's middle.
      const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
      if ((35 - mid[0]) * n[0] + (-95 - mid[1]) * n[1] > 0) { n[0] = -n[0]; n[1] = -n[1]; }
      const back = out < 0;
      const d = back ? -out + 22 : out;
      const sgn = back ? -1 : 1;
      const x = mid[0] + u[0] * along + n[0] * d * sgn;
      const z = mid[1] + u[1] * along + n[1] * d * sgn;
      const tx = mid[0] + u[0] * lookAlong + (back ? -n[0] * 22 : 0);
      const tz = mid[1] + u[1] * lookAlong + (back ? -n[1] * 22 : 0);
      const V = c.camera.position.constructor;
      const gy = c.ground.heightAt(x, z);
      const ty = c.ground.heightAt(mid[0], mid[1]);
      // The player stands well away, out of the shot.
      const px = x + n[0] * 30 * sgn, pz = z + n[1] * 30 * sgn;
      c.player.teleport(px, c.ground.heightAt(px, pz), pz, 0);
      c.camera.fov = fov;
      c.camera.updateProjectionMatrix();
      c.cinema.talk(new V(x, gy + eye, z), new V(tx, ty + lookY, tz), c.camera);
      c.cinema.setBars?.(false);
    }, [along, out, eye, lookAlong, lookY, fov]);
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
    const file = `ric-${label}-${quality}-${name}.png`;
    await page.screenshot({ path: join(outDir, file) });
    // The RIC's own share of the frame's draws (its meshes are named ric-*): drawn once without them.
    const own = await page.evaluate(() => new Promise((res) => {
      const c = window.__campus;
      const ric = [];
      c.scene.traverse((o) => { if (o.isMesh && /^ric-/.test(o.name)) ric.push(o); });
      requestAnimationFrame(() => {
        const withRic = c.renderer.info.render.calls;
        for (const o of ric) o.visible = false;
        requestAnimationFrame(() => requestAnimationFrame(() => {
          const without = c.renderer.info.render.calls;
          for (const o of ric) o.visible = true;
          res({ meshes: ric.length, draws: withRic - without });
        }));
      });
    }));
    console.log(`  ${name}: ${m.fps.toFixed(1)} fps, ${m.calls} draws (RIC ${own.draws} from ${own.meshes} meshes) → ${file}`);
  }
  if (errors.length) console.log(`console errors: ${errors.length}\n    ${errors.slice(0, 8).join('\n    ')}`);
} finally {
  await browser.close();
  await server.close();
}
