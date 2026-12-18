// Campus surface-texture check: GPU texture memory, FPS, texture 404s and screenshots of the surfaces the
// Poly Haven sets cover (long walls, roads, roofs, interiors), for before/after comparisons.
//
//   node scripts/texture-check.mjs [low|medium|high] [label]
//     → test-results/tex-<label>-<quality>-<view>.png and test-results/tex-<label>-<quality>.json
//
// GPU memory is tallied by wrapping WebGL2's texture allocation calls (texStorage*, texImage*, generateMipmap,
// deleteTexture): every texture the page holds, render targets included, at its internal format's size.
// renderer.info.memory.textures (three.js's own count) is reported alongside. FPS is headless and noisy
// (another app on the GPU changes it by 5-15 ms): compare runs made back to back.
// Starts its own Vite server (no HMR, no file watching) so edits elsewhere don't reload the page mid-run.

import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const quality = process.argv[2] ?? 'high';
const label = process.argv[3] ?? 'run';
const port = 5199;
const outDir = join(root, 'test-results');
await mkdir(outDir, { recursive: true });
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));

const server = await createServer({ root, logLevel: 'error', server: { port, strictPort: true, hmr: false, watch: null } });
await server.listen();
const browser = await chromium.launch({ executablePath, headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=1280,760'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const missing = [];
const errors = [];
page.on('response', (r) => {
  if (r.status() >= 400) missing.push(`${r.status()} ${r.url()}`);
});
page.on('requestfailed', (r) => missing.push(`failed ${r.url()}`));
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => {
  if (m.type() === 'error') errors.push(m.text());
});

// Texture memory tally (runs before any page script).
await page.addInitScript(() => {
  const P = WebGL2RenderingContext.prototype;
  const BPP = {
    0x8058: 4, 0x8c43: 4, 0x8051: 4, 0x8c41: 4, 0x8229: 1, 0x822b: 2, 0x881a: 8, 0x881b: 8, 0x8814: 16, 0x8815: 16, 0x822d: 2, 0x822e: 4,
    0x822f: 4, 0x8230: 8, 0x8c3a: 4, 0x88f0: 4, 0x81a6: 4, 0x8cac: 4, 0x81a5: 2, 0x1908: 4, 0x1907: 4, 0x1903: 1, 0x8227: 2, 0x8d62: 2,
    // Block-compressed (bytes per texel): S3TC DXT1 / DXT5 and their sRGB forms, RGTC2 (BC5).
    0x83f0: 0.5, 0x83f1: 0.5, 0x83f3: 1, 0x8c4c: 0.5, 0x8c4d: 0.5, 0x8c4f: 1, 0x8dbd: 1,
  };
  const CUBE = 0x8513;
  const info = new Map();
  window.__texMem = info;
  const st = (gl) => (gl.__tm ??= { unit: 0x84c0, bound: new Map() });
  const cur = (gl, target) => st(gl).bound.get(`${st(gl).unit}|${target >= 0x8515 && target <= 0x851a ? CUBE : target}`);
  const wrap = (name, fn) => {
    const orig = P[name];
    P[name] = function (...a) {
      fn.call(this, ...a);
      return orig.apply(this, a);
    };
  };
  wrap('activeTexture', function (u) { st(this).unit = u; });
  wrap('bindTexture', function (t, tex) { st(this).bound.set(`${st(this).unit}|${t}`, tex); });
  wrap('deleteTexture', function (tex) { info.delete(tex); });
  wrap('texStorage2D', function (target, levels, fmt, w, h) {
    const tex = cur(this, target);
    if (!tex) return;
    let b = 0;
    for (let l = 0; l < levels; l += 1) b += Math.max(1, w >> l) * Math.max(1, h >> l);
    info.set(tex, { bytes: b * (BPP[fmt] ?? 4) * (target === CUBE ? 6 : 1), desc: `${w}x${h}${target === CUBE ? ' cube' : ''} fmt 0x${fmt.toString(16)} ${levels} mips` });
  });
  wrap('texStorage3D', function (target, levels, fmt, w, h, d) {
    const tex = cur(this, target);
    if (!tex) return;
    let b = 0;
    for (let l = 0; l < levels; l += 1) b += Math.max(1, w >> l) * Math.max(1, h >> l) * (target === 0x806f ? Math.max(1, d >> l) : d);
    info.set(tex, { bytes: b * (BPP[fmt] ?? 4), desc: `${w}x${h}x${d} fmt 0x${fmt.toString(16)} ${levels} mips` });
  });
  const img = (is3d) => function (target, level, fmt, ...rest) {
    const tex = cur(this, target);
    if (!tex || level !== 0) return;
    let w, h, d = 1;
    if (typeof rest[0] === 'number' && typeof rest[1] === 'number' && (!is3d || typeof rest[2] === 'number')) {
      [w, h] = rest;
      if (is3d) d = rest[2];
    } else {
      const src = rest.find((x) => x && typeof x === 'object' && 'width' in x);
      if (!src) return;
      w = src.width;
      h = src.height;
    }
    const face = target >= 0x8515 && target <= 0x851a;
    const prev = info.get(tex);
    const b = w * h * d * (BPP[fmt] ?? 4);
    info.set(tex, { bytes: face && prev ? prev.bytes + b : b * (face ? 1 : 1), desc: `${w}x${h}${d > 1 ? `x${d}` : ''}${face ? ' cube' : ''} fmt 0x${fmt.toString(16)}`, mip: false });
  };
  wrap('texImage2D', img(false));
  wrap('texImage3D', img(true));
  wrap('generateMipmap', function (target) {
    const tex = cur(this, target);
    const e = tex && info.get(tex);
    if (e && e.mip === false) {
      e.bytes = Math.round(e.bytes * 4 / 3);
      e.mip = true;
      e.desc += ' +mips';
    }
  });
  window.__texReport = () => {
    let total = 0;
    const list = [];
    for (const e of info.values()) {
      total += e.bytes;
      list.push(e);
    }
    list.sort((a, b) => b.bytes - a.bytes);
    return { total, count: info.size, top: list.slice(0, 25).map((e) => `${(e.bytes / 1048576).toFixed(1)} MB  ${e.desc}`) };
  };
});

const t0 = Date.now();
await page.goto(`http://localhost:${port}/campus.html?test&quality=${quality}&story=1`, { timeout: 180000 });
await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 300000 });
const err = await page.evaluate(() => window.__error);
if (err) throw new Error(err);
const loadS = (Date.now() - t0) / 1000;
console.log(`loaded in ${loadS.toFixed(1)} s`);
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
for (let i = 0; i < 6 && (await page.$('.cq-dialog')); i += 1) {
  await page.keyboard.press('KeyE');
  await wait(150);
}
const ov = await page.$('.cq-overlay--click');
if (ov) await ov.click();
await wait(1000);
// Screenshots of the scene only: no dialogue boxes or mission cards over it.
await page.addStyleTag({ content: '.cq-dialog, .cq-message, .cq-overlay, .cq-hud, .cq-objective { display: none !important; }' });

/** Frames over `ms`, and the draw calls of the last frame. */
const fps = (ms) => page.evaluate((ms) => new Promise((res) => {
  let n = 0;
  const t0 = performance.now();
  const tick = () => {
    n += 1;
    if (performance.now() - t0 < ms) requestAnimationFrame(tick);
    else res({ fps: (n * 1000) / (performance.now() - t0), calls: window.__campus.renderer.info.render.calls });
  };
  requestAnimationFrame(tick);
}), ms);

// Walking views (the player's own camera), then held camera shots (cinema.talk) for close-ups.
const walks = [
  ['admin', 112, -150, 2.6, -0.08],
  ['library', 25, 5, 0.9, -0.05],
  ['ground', -60, 60, -0.6, -0.04],
  ['workshops', 230, -20, 1.3, -0.05],
  ['hostels', -40, 140, -0.5, -0.05],
];
const result = { quality, label, loadS, views: {} };
for (const [name, x, z, yaw, pitch] of walks) {
  await page.evaluate(([x, z, yaw, pitch]) => {
    const c = window.__campus;
    c.cinema.release?.();
    c.player.teleport(x, c.ground.heightAt(x, z), z, yaw);
    c.player.pitch = pitch;
  }, [x, z, yaw, pitch]);
  await wait(2500);
  result.views[name] = await fps(4000);
  await page.screenshot({ path: join(outDir, `tex-${label}-${quality}-${name}.png`) });
  console.log(`  ${name}: ${result.views[name].fps.toFixed(1)} fps, ${result.views[name].calls} draws`);
}

// Held shots: [name, camera x, y above ground, z, look-at x, y above ground, z].
const shots = JSON.parse(process.env.TEX_SHOTS ?? '[]');
for (const [name, cx, cy, cz, tx, ty, tz, near] of shots) {
  await page.evaluate(([cx, cy, cz, tx, ty, tz, near]) => {
    const c = window.__campus;
    // The player stands behind the camera, out of the shot: 40 m back, or 1.5 m for an interior (it streams in
    // around the player).
    const dx = cx - tx, dz = cz - tz, l = Math.hypot(dx, dz) || 1;
    const back = near ? 1.5 : 40;
    const px = cx + (dx / l) * back, pz = cz + (dz / l) * back;
    c.player.teleport(px, c.ground.heightAt(px, pz), pz, 0);
    c.cinema.talk(new c.camera.position.constructor(cx, c.ground.heightAt(cx, cz) + cy, cz), new c.camera.position.constructor(tx, c.ground.heightAt(tx, tz) + ty, tz), c.camera);
    c.cinema.setBars?.(false);
  }, [cx, cy, cz, tx, ty, tz, near]);
  await wait(near ? 5000 : 2500);
  await page.screenshot({ path: join(outDir, `tex-${label}-${quality}-${name}.png`) });
  console.log(`  ${name}.png`);
}

result.memory = await page.evaluate(() => ({ three: window.__campus.renderer.info.memory, ...window.__texReport() }));
// The surface textures alone: the library's sets and worldTex's packed arrays (the same modules the game loaded).
result.surfaces = await page.evaluate(async () => {
  try {
    const lib = await import('/src/render/textureLibrary.ts');
    const wt = await import('/src/render/worldTex.ts');
    const r = window.__campus.renderer;
    let bytes = 0;
    let uploaded = 0;
    const list = [];
    for (const [name, t] of [...lib.surfaceTextures(), ...wt.packedTextures()]) {
      const e = window.__texMem.get(r.properties.get(t).__webglTexture);
      if (!e) continue;
      bytes += e.bytes;
      uploaded += 1;
      list.push(`${(e.bytes / 1048576).toFixed(1)} MB  ${name}  ${e.desc}`);
    }
    return { bytes, uploaded, list };
  } catch (e) {
    return { error: String(e) };
  }
});
result.buildings = await page.evaluate(() => {
  const out = {};
  window.__campus.scene.traverse((o) => {
    if (o.isMesh && /^buildings-/.test(o.name)) out[o.name] = o.geometry.getAttribute('position').count;
  });
  return out;
});
console.log(`building meshes (vertices): ${JSON.stringify(result.buildings)}`);
result.missing = missing;
result.errors = errors.slice(0, 20);
console.log(`three.js textures: ${result.memory.three.textures}, geometries: ${result.memory.three.geometries}`);
console.log(`GPU texture memory: ${(result.memory.total / 1048576).toFixed(0)} MB in ${result.memory.count} textures`);
for (const l of result.memory.top.slice(0, 12)) console.log(`    ${l}`);
if (result.surfaces.error) console.log(`surface textures: ${result.surfaces.error}`);
else {
  console.log(`surface textures on the GPU: ${(result.surfaces.bytes / 1048576).toFixed(0)} MB in ${result.surfaces.uploaded}`);
  for (const l of result.surfaces.list) console.log(`    ${l}`);
}
console.log(`404s / failed requests: ${missing.length}`);
for (const m of missing.slice(0, 20)) console.log(`    ${m}`);
if (errors.length) console.log(`console errors: ${errors.length}\n    ${errors.slice(0, 5).join('\n    ')}`);
await writeFile(join(outDir, `tex-${label}-${quality}.json`), JSON.stringify(result, null, 2));
await browser.close();
await server.close();
