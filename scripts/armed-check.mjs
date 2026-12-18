// Walking, running and strafing with a weapon in hand, filmed in the real game: puts the player on the open sports
// ground, takes each weapon out, moves (or aims and strafes) with the game slowed down, and writes the frames as
// contact sheets to test-results/armed-<label>-<shot>.png. An empty-handed run comes first, for comparison.
//
//   node scripts/armed-check.mjs [label] [shot ...]     (shots: see SHOTS below; default all)
//
// Starts its own Vite server (port 5231, no hot reload, so edits elsewhere cannot kill a run). TRACE=1 prints, per
// frame, how much the motion-capture clips drive the legs and the upper body.

import { existsSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const label = process.argv[2] ?? 'run';
const only = process.argv.slice(3);
const port = 5231;
const outDir = join(root, 'test-results');
const tmp = join(outDir, `armed-frames-${label}`);
await mkdir(tmp, { recursive: true });
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));

/**
 * Each shot: the weapon, the view ('side': the camera 90 degrees left of the way the player goes; 'back': behind),
 * the keys held (camera-relative), whether the aim button is held, and how fast the game runs while filming.
 * `orbit`: film from a test camera instead, this many degrees round from in front of the player (90: its left),
 * 4.2 m out (the aim camera is too close over the shoulder to see the legs).
 */
const SHOTS = [
  { name: 'unarmed-run', weapon: 'unarmed', view: 'side', keys: ['ShiftLeft', 'KeyD'] },
  { name: 'unarmed-crouch', weapon: 'unarmed', view: 'side', keys: ['KeyQ', 'KeyD'], scale: 0.3 },
  { name: 'pistol-walk', weapon: 'pistol', view: 'side', keys: ['KeyD'] },
  { name: 'pistol-run', weapon: 'pistol', view: 'side', keys: ['ShiftLeft', 'KeyD'] },
  { name: 'rifle-walk', weapon: 'rifle', view: 'side', keys: ['KeyD'], scale: 0.3 },
  { name: 'pistol-crouch', weapon: 'pistol', view: 'side', keys: ['KeyQ', 'KeyD'], scale: 0.3 },
  { name: 'rifle-run', weapon: 'rifle', view: 'side', keys: ['ShiftLeft', 'KeyD'] },
  { name: 'bat-walk', weapon: 'bat', view: 'side', keys: ['KeyD'], draw: true },
  { name: 'pistol-aim-strafe', weapon: 'pistol', view: 'back', keys: ['KeyD'], aim: true, scale: 0.3, orbit: 20 },
  { name: 'pistol-aim-back', weapon: 'pistol', view: 'back', keys: ['KeyS'], aim: true, scale: 0.3, orbit: 70 },
  { name: 'rifle-aim-diag', weapon: 'rifle', view: 'back', keys: ['KeyW', 'KeyA'], aim: true, scale: 0.3, orbit: 60 },
];

/** Renders the scene from a test camera `deg` round from in front of the player, as a PNG data URL. */
const orbitFrame = (deg) => page.evaluate((deg) => {
  const c = window.__campus;
  const p = c.player;
  window.__armedCam ??= new c.camera.constructor(38, 960 / 600, 0.1, 500);
  const cam = window.__armedCam;
  const a = p.renderFacing + (deg * Math.PI) / 180;
  const pos = p.renderPos;
  cam.position.set(pos.x - Math.sin(a) * 4.2, pos.y + 1.25, pos.z - Math.cos(a) * 4.2);
  cam.lookAt(pos.x, pos.y + 0.8, pos.z);
  cam.updateMatrixWorld();
  p.character.root.visible = true;
  // The far mountains are drawn in a depth pass of their own in the game: hidden for this one plain render.
  const far = c.landscape?.group;
  if (far) far.visible = false;
  c.renderer.render(c.scene, cam);
  if (far) far.visible = true;
  return c.renderer.domElement.toDataURL('image/png');
}, deg);

const server = await createServer({ root, configFile: join(root, 'vite.config.ts'), server: { port, strictPort: true, hmr: false, watch: null }, logLevel: 'warn' });
await server.listen();
const browser = await chromium.launch({ executablePath, headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=1100,700'] });
const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') console.log(`[error] ${m.text()}`); });
const wait = (ms) => page.waitForTimeout(ms);

try {
  await page.goto(`http://localhost:${port}/campus.html?test&quality=medium&story=1`, { waitUntil: 'commit', timeout: 240000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 240000 });
  const err = await page.evaluate(() => window.__error);
  if (err) throw new Error(err);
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

  const film = async (shot) => {
    const x = -60;
    const z = 78;
    // Heading -Z (facing 0): the player crosses the sports ground toward z = 60.
    const f = 0;
    await page.evaluate(([x, z, f, side]) => {
      const c = window.__campus;
      c.timeScale = 1;
      c.player.teleport(x, c.ground.heightAt(x, z), z, f);
      c.player.yaw = side ? f + Math.PI / 2 : f;
      c.player.pitch = side ? -0.08 : -0.12;
    }, [x, z, f, shot.view === 'side']);
    await page.evaluate((id) => window.__campus.equip(id), shot.weapon);
    // Guns: wait until drawn. Melee: swing once (F draws and swings), then it rests on the shoulder for 4 s.
    for (let i = 0; i < 40; i += 1) {
      const ready = await page.evaluate((id) => {
        const c = window.__campus;
        if (id === 'pistol' || id === 'rifle') return c.guns.weapons.phase === 'ready';
        return true;
      }, shot.weapon);
      if (ready) break;
      await wait(150);
    }
    await settle();
    if (shot.draw) {
      await page.keyboard.press('KeyF');
      await wait(1600);
    }
    if (shot.aim) {
      await page.mouse.move(480, 300);
      await page.mouse.down({ button: 'right' });
      await wait(500);
    }
    for (const k of shot.keys) await page.keyboard.down(k);
    await wait(shot.keys.includes('ShiftLeft') ? 1800 : 1100);
    await page.evaluate((k) => { window.__campus.timeScale = k; }, shot.scale ?? 0.22);
    const files = [];
    for (let i = 0; i < 12; i += 1) {
      if (process.env.TRACE) {
        const tr = await page.evaluate(() => {
          const p = window.__campus.player;
          const v = Math.hypot(p.velocity.x, p.velocity.z);
          const dir = Math.atan2(-p.velocity.x, -p.velocity.z);
          let rel = dir - p.facing;
          rel = Math.atan2(Math.sin(rel), Math.cos(rel));
          const cl = p.clips;
          const hips = p.character.bones.hips.getWorldPosition(p.character.bones.hips.position.clone()).y - p.renderPos.y;
          const cm = (x) => (x === undefined ? '-' : `${(x * 100).toFixed(1)}cm`);
          return `speed ${v.toFixed(2)} move-vs-facing ${(rel * 180 / Math.PI).toFixed(0)}deg hands ${!!p.hands} strafe ${p.strafe} aim ${p.aim.toFixed(2)} clips ${cl ? cl.weight.toFixed(2) : '-'} upper ${cl?.upper?.toFixed?.(2) ?? '-'} legYaw ${cl?.legYaw !== undefined ? (cl.legYaw * 180 / Math.PI).toFixed(0) : '-'} hips ${cm(hips)} pelvis-shift ${cm(cl?.pinShift)} waist ${cm(cl?.pinOffset)}`;
        });
        console.log(`    ${shot.name} ${i}: ${tr}`);
      }
      const file = join(tmp, `${shot.name}-${String(i).padStart(2, '0')}.png`);
      if (shot.orbit !== undefined) await writeFile(file, Buffer.from((await orbitFrame(shot.orbit)).split(',')[1], 'base64'));
      else await page.screenshot({ path: file });
      files.push(file);
      await wait(90);
    }
    for (const k of shot.keys) await page.keyboard.up(k);
    if (shot.aim) await page.mouse.up({ button: 'right' });
    await page.evaluate(() => { window.__campus.timeScale = 1; });
    // Contact sheet: 4 across, the middle of each frame (where the player stands) at a readable size.
    const crop = shot.orbit !== undefined ? { left: 255, top: 30, width: 450, height: 540 } : shot.view === 'side' ? { left: 230, top: 60, width: 500, height: 500 } : { left: 180, top: 40, width: 560, height: 540 };
    const w = 400;
    const h = Math.round((w * crop.height) / crop.width);
    // (The test camera's frames come at the canvas's own resolution: brought to the page's size first.)
    const tiles = await Promise.all(files.map(async (file) => sharp(await sharp(file).resize(960, 600, { fit: 'fill' }).toBuffer()).extract(crop).resize(w, h).toBuffer()));
    const out = join(outDir, `armed-${label}-${shot.name}.png`);
    await sharp({ create: { width: w * 4, height: h * 3, channels: 3, background: '#111' } })
      .composite(tiles.map((input, i) => ({ input, left: (i % 4) * w, top: Math.floor(i / 4) * h })))
      .png()
      .toFile(out);
    console.log(`  ${shot.name}: test-results/armed-${label}-${shot.name}.png`);
  };

  for (const shot of SHOTS) if (!only.length || only.includes(shot.name)) await film(shot);
  if (errors.length) console.log('page errors:\n' + errors.join('\n'));
} finally {
  await browser.close();
  await server.close();
  if (!process.env.KEEP) await rm(tmp, { recursive: true, force: true });
}
