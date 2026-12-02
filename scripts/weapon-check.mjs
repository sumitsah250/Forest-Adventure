// Headless look at the weapons: the wheel, and each melee weapon on the back, drawn and mid-swing.
//   node scripts/weapon-check.mjs [label] [ids...]
// Screenshots go to test-results/weapons-<label>-*.png; console errors and 404s are printed.

import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const label = process.argv[2] ?? 'run';
const only = process.argv.slice(3);
const port = 5197;
const outDir = join(root, 'test-results');
await mkdir(outDir, { recursive: true });
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));
const server = await createServer({ root, logLevel: 'error', server: { port, strictPort: true, hmr: false, watch: null } });
await server.listen();
const browser = await chromium.launch({ executablePath, headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=1280,760'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const problems = [];
page.on('response', (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`));
page.on('pageerror', (e) => problems.push(String(e)));
page.on('console', (m) => m.type() === 'error' && problems.push(m.text()));
const wait = (ms) => page.waitForTimeout(ms);
const shot = (name) => page.screenshot({ path: join(outDir, `weapons-${label}-${name}.png`) });

await page.goto(`http://localhost:${port}/campus.html?test&quality=low&story=1`, { timeout: 180000 });
await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 300000 });
await wait(2500);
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
const ov = await page.$('.cq-overlay--click');
if (ov) await ov.click();
await wait(800);
// Past the opening: skip cutscenes and dialogue until the game is in play.
for (let i = 0; i < 40; i += 1) {
  const busy = await page.evaluate(() => {
    const c = window.__campus;
    return c.cutscenes.playing || c.cinema.playingShots || !!document.querySelector('.cq-dialog, .cq-overlay');
  });
  if (!busy) break;
  await page.keyboard.press('KeyE');
  const o = await page.$('.cq-overlay--click, .cq-overlay .cq-btn');
  if (o) await o.click().catch(() => {});
  await wait(400);
}
await page.addStyleTag({ content: '.cq-dialog, .cq-message, .cq-objective { display: none !important; }' });

// An open spot on the WRC Ground, facing along it.
await page.evaluate(() => {
  const c = window.__campus;
  c.player.teleport(-40, c.ground.heightAt(-40, 30), 30, 2.2);
  c.player.pitch = -0.12;
});
await wait(1500);

// The wheel: held open, steered toward the right (the machete's slice), let go.
if (!only.length || only.includes('wheel')) {
  await page.evaluate(() => window.__campus.input.simulatePress('Tab', true));
  await wait(400);
  await page.evaluate(() => window.__campus.wheel.steer(60, 10));
  await wait(300);
  await shot('wheel');
  await page.evaluate(() => window.__campus.input.simulateRelease('Tab'));
  await wait(900);
  console.log('wheel: picked', await page.evaluate(() => window.__campus.weaponId));
}

const ids = only.filter((i) => i !== 'wheel');
for (const id of ids.length ? ids : ['tscale', 'bat', 'crowbar', 'machete', 'hatchet', 'katana', 'sledgehammer']) {
  await page.evaluate((id) => window.__campus.equip(id), id);
  await wait(1200);
  await shot(`${id}-drawn`);
  // A swing, photographed through the strike.
  // A swing in slow motion (4%), the camera swung round to the player's right side, close in.
  await page.evaluate(() => window.__campus.input.simulatePress('KeyF'));
  await wait(60);
  await page.evaluate(() => {
    const c = window.__campus;
    c.timeScale = 0.04;
    c.player.yaw += Math.PI / 2;
    c.player.pitch = -0.05;
  });
  // Which way the edge faces through the strike: the weapon's +Y (its width) against the head's motion.
  const edge = [];
  for (let k = 0; k < 6; k += 1) {
    edge.push(await page.evaluate(async () => {
      const t = window.__campus.tscale;
      const frame = () => new Promise((r) => requestAnimationFrame(() => r()));
      const h0 = t.head.clone();
      for (let f = 0; f < 3; f += 1) await frame();
      const y = new t.head.constructor(0, 1, 0).applyQuaternion(t.model.getWorldQuaternion(new t.model.quaternion.constructor()));
      const v = t.head.clone().sub(h0);
      return v.length() > 1e-4 ? +(y.dot(v.normalize())).toFixed(2) : null;
    }));
    await wait(650);
    await page.screenshot({ path: join(outDir, `weapons-${label}-${id}-swing${k}.png`), clip: { x: 340, y: 170, width: 600, height: 500 } });
  }
  console.log(`${id}: +Y against the swing ${edge.join(' ')}`);
  await page.evaluate(() => {
    const c = window.__campus;
    c.timeScale = 1;
    c.player.yaw -= Math.PI / 2;
    c.player.pitch = -0.12;
  });
  await wait(5200);
  await shot(`${id}-back`);
  console.log(`${id}: drawn ${await page.evaluate(() => window.__campus.tscale.drawn)}`);
}
console.log(problems.length ? `problems:\n  ${[...new Set(problems)].join('\n  ')}` : 'no errors, no 404s');
await browser.close();
await server.close();
