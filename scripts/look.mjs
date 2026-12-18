// Held camera shots of any part of the campus, for before/after comparisons of a change to it.
//
//   SHOTS='[{"name":"tank","at":[100,-170,1.7],"look":[114,-184,10],"fov":55}]' node scripts/look.mjs [low|medium|high] [label] [sky]
//     → test-results/look-<label>-<quality>-<name>.png
//
// `at` is the camera (x, z, metres above the ground there), `look` what it points at (x, z, metres above the ground
// there). Starts its own Vite server (no HMR, no file watching), so edits elsewhere don't reload the page mid-run.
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
const shots = JSON.parse(process.env.SHOTS ?? '[]');
if (!shots.length) throw new Error('Give the shots in SHOTS (see the top of this file).');
const port = 5196;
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
  // PROBE: a function body run in the page (window.__campus as c), its result printed: for inspecting the scene.
  if (process.env.PROBE) console.log('probe:', JSON.stringify(await page.evaluate(`(() => { const c = window.__campus; ${process.env.PROBE} })()`)));

  for (const s of shots) {
    await page.evaluate(async (s) => {
      const c = window.__campus;
      const V = c.camera.position.constructor;
      const [x, z, up] = s.at;
      const [tx, tz, tup] = s.look;
      // The player stands well away, behind the camera and out of the shot.
      const dx = x - tx, dz = z - tz;
      const l = Math.hypot(dx, dz) || 1;
      const px = x + (dx / l) * 25, pz = z + (dz / l) * 25;
      c.player.teleport(px, c.ground.heightAt(px, pz), pz, 0);
      c.camera.fov = s.fov ?? 55;
      c.camera.updateProjectionMatrix();
      c.cinema.talk(new V(x, c.ground.heightAt(x, z) + up, z), new V(tx, c.ground.heightAt(tx, tz) + tup, tz), c.camera);
      c.cinema.setBars?.(false);
    }, s);
    await wait(2200);
    const calls = await page.evaluate(() => new Promise((res) => requestAnimationFrame(() => res(window.__campus.renderer.info.render.calls))));
    const file = `look-${label}-${quality}-${s.name}.png`;
    await page.screenshot({ path: join(outDir, file) });
    console.log(`  ${s.name}: ${calls} draws → ${file}`);
  }
  if (errors.length) console.log(`console errors: ${errors.length}\n    ${errors.slice(0, 8).join('\n    ')}`);
} finally {
  await browser.close();
  await server.close();
}
