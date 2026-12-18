// Campus environment check: held camera shots of the horizon (the Annapurna range, Machhapuchhre, the valley
// rim and Pokhara to the south) from several places on campus and at several times of day, plus FPS, draw calls
// and the GPU time of a frame, for before/after comparisons of the sky, terrain and atmosphere.
//
//   node scripts/environment-check.mjs [low|medium|high] [label] [sky,sky,...]
//     → test-results/env-<label>-<quality>-<shot>.png and test-results/env-<label>-<quality>.json
//
// Shots look along real bearings from the campus (degrees clockwise from north; north is -z in the game).
// Starts its own Vite server (no HMR, no file watching) so edits elsewhere don't reload the page mid-run.
// Run it alone: two headless Chromes at once run this laptop out of memory (see the browser-test notes).

import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const quality = process.argv[2] ?? 'high';
const label = process.argv[3] ?? 'run';
const skies = (process.argv[4] ?? 'afternoon').split(',');
const only = process.env.ENV_SHOTS ? process.env.ENV_SHOTS.split(',') : null;
const port = 5198;
const outDir = join(root, 'test-results');
await mkdir(outDir, { recursive: true });
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));

const server = await createServer({ root, logLevel: 'error', server: { port, strictPort: true, hmr: false, watch: null } });
await server.listen();
const browser = await chromium.launch({ executablePath, headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=1600,940'] });
const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
const errors = [];
const missing = [];
page.on('response', (r) => {
  if (r.status() >= 400) missing.push(`${r.status()} ${r.url()}`);
});
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => {
  if (m.type() === 'error' || m.type() === 'warning') errors.push(`${m.type()}: ${m.text()}`);
});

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

/** Frames over `ms`, the draw calls of the last frame and the GPU time of the main render (timer queries). */
const measure = (ms) => page.evaluate((ms) => new Promise((res) => {
  const c = window.__campus;
  const r = c.renderer;
  const gl = r.getContext();
  const ext = gl.getExtension('EXT_disjoint_timer_query_webgl2');
  const gpu = [];
  const pending = [];
  const render = r.render;
  r.render = function (...a) {
    if (!ext || a[0] !== c.scene) return render.apply(this, a);
    const q = gl.createQuery();
    gl.beginQuery(ext.TIME_ELAPSED_EXT, q);
    const out = render.apply(this, a);
    gl.endQuery(ext.TIME_ELAPSED_EXT);
    pending.push(q);
    return out;
  };
  let n = 0;
  const t0 = performance.now();
  const tick = () => {
    n += 1;
    for (let i = pending.length - 1; i >= 0; i -= 1) {
      const q = pending[i];
      if (gl.getQueryParameter(q, gl.QUERY_RESULT_AVAILABLE)) {
        if (!gl.getParameter(ext.GPU_DISJOINT_EXT)) gpu.push(gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6);
        gl.deleteQuery(q);
        pending.splice(i, 1);
      }
    }
    if (performance.now() - t0 < ms) requestAnimationFrame(tick);
    else {
      r.render = render;
      gpu.sort((a, b) => a - b);
      res({
        fps: (n * 1000) / (performance.now() - t0),
        calls: r.info.render.calls,
        triangles: r.info.render.triangles,
        gpuMs: gpu.length ? gpu[Math.floor(gpu.length / 2)] : null,
      });
    }
  };
  requestAnimationFrame(tick);
}), ms);

// Bearings from the campus to the summits (real coordinates, see src/campus/himalaya.ts once it exists).
// [name, camera x, metres above ground, z, bearing (deg), elevation (deg), fov]
const shots = [
  ['north-machhapuchhre', 40, 1.7, -40, -6, 7, 55],
  ['north-wide', -60, 1.7, 60, -12, 6, 70],
  ['annapurna-south', 25, 1.7, 5, -24, 6, 45],
  ['northeast', 120, 1.7, -60, 35, 5, 65],
  ['east', 200, 1.7, -20, 95, 2, 65],
  ['south-pokhara', 60, 1.7, 120, 185, 0, 65],
  ['west-sarangkot', -100, 1.7, 40, 280, 2, 65],
  ['high-north', 60, 70, 160, -4, 3, 60],
  ['high-south', 60, 70, -160, 190, -4, 60],
  ['low-kart', 100, 0.9, -100, 15, 8, 75],
  // Debug views from far above the campus (not a place the player goes): the terrain's texturing and seams.
  ['aerial-south', 0, 1500, -2500, 180, -30, 60],
  ['aerial-north', 0, 900, 3000, 0, -8, 60],
];
const result = { quality, label, shots: {} };

// ENV_DRIVE: Kalki across the sports ground with the chase camera (the landscape seen while driving).
if (process.env.ENV_DRIVE) {
  await page.evaluate(async () => {
    const c = window.__campus;
    c.cinema.release?.();
    c.player.teleport(-60, c.ground.heightAt(-60, 95), 95, 0);
    await new Promise((r) => setTimeout(r, 500));
    c.enterKart();
    await new Promise((r) => setTimeout(r, 600));
    c.kart.place(-60, 95, Math.PI, c.ground);
  });
  await wait(1500);
  // Driven the way campaign-test.mjs moves Kalki: placed along a curve each frame (20 m/s), the chase camera following.
  await page.evaluate(() => {
    const c = window.__campus;
    const t0 = performance.now();
    const step = () => {
      const t = (performance.now() - t0) / 1000;
      if (t > 7) return;
      const a = t * 0.18;
      const x = -60 + Math.sin(a) * 60;
      const z = 95 - t * 14;
      c.kart.place(x, z, Math.PI + a, c.ground);
      // A chase camera 8 m behind and 3 m above, looking ahead along the way.
      const dx = x - c.camera.position.x, dz = z - c.camera.position.z;
      const fx = Math.sin(Math.PI + a), fz = Math.cos(Math.PI + a);
      const y = c.ground.heightAt(x, z);
      c.camera.position.set(x - fx * 8, y + 3, z - fz * 8);
      c.camera.lookAt(x + fx * 12, y + 1.5, z + fz * 12);
      void dx; void dz;
      requestAnimationFrame(step);
    };
    step();
  });
  for (let i = 0; i < 4; i += 1) {
    await wait(1500);
    const m = await measure(300);
    await page.screenshot({ path: join(outDir, `env-${label}-${quality}-drive-${i}.png`) });
    const k = await page.evaluate(() => { const c = window.__campus; return { x: c.kart.position.x, z: c.kart.position.z, cx: c.camera.position.x, cz: c.camera.position.z }; });
    console.log(`  drive ${i}: ${m.fps.toFixed(1)} fps, ${m.calls} draws, kart at (${k.x.toFixed(0)}, ${k.z.toFixed(0)}), camera (${k.cx.toFixed(0)}, ${k.cz.toFixed(0)})`);
  }
}
for (const sky of skies) {
  await page.evaluate((s) => window.__debug?.sky(s), sky);
  await wait(3500);
  for (const [name, x, up, z, bearing, elev, fov] of shots) {
    if (only && !only.includes(name)) continue;
    await page.evaluate(async ([x0, up, z0, bearing, elev, fov]) => {
      const c = window.__campus;
      // Out of any building: the nearest open spot on a spiral round the asked-for place.
      const geo = await import('/src/campus/geo.ts');
      const inside = (x, z) => geo.DATA.buildings.some((b) => geo.pointInPoly(x, z, b.pts) || b.pts.some((p) => Math.hypot(p[0] - x, p[1] - z) < 6));
      let x = x0, z = z0;
      for (let k = 0; up < 20 && inside(x, z) && k < 400; k += 1) {
        x = x0 + Math.cos(k * 0.7) * k * 0.8;
        z = z0 + Math.sin(k * 0.7) * k * 0.8;
      }
      const V = c.camera.position.constructor;
      const b = (bearing * Math.PI) / 180;
      const e = (elev * Math.PI) / 180;
      const y = c.ground.heightAt(x, z) + up;
      // The player stands 30 m behind the camera, out of the shot.
      const px = x - Math.sin(b) * 30, pz = z + Math.cos(b) * 30;
      c.player.teleport(px, c.ground.heightAt(px, pz), pz, 0);
      c.camera.fov = fov;
      c.camera.updateProjectionMatrix();
      c.cinema.talk(new V(x, y, z), new V(x + Math.sin(b) * Math.cos(e) * 100, y + Math.sin(e) * 100, z - Math.cos(b) * Math.cos(e) * 100), c.camera);
      c.cinema.setBars?.(false);
    }, [x, up, z, bearing, elev, fov]);
    await wait(1800);
    // ENV_AB: the frame's GPU time with the landscape and with the old painted backdrop instead, interleaved.
    if (process.env.ENV_AB) {
      const ab = { landscape: [], backdrop: [] };
      const set = (on) => page.evaluate((on) => {
        const c = window.__campus;
        const l = c.landscape;
        l.group.visible = on;
        c.atmosphere.skyUniforms.uDeck.value = on ? 1 : 0;
        if (!on && !c.world.backdrop.parent) c.scene.add(c.world.backdrop);
        c.world.backdrop.visible = !on;
        const outer = c.world.group.getObjectByName('outer-ground');
        if (outer) outer.visible = !on;
      }, on);
      for (let rep = 0; rep < 4; rep += 1) {
        for (const on of [true, false]) {
          await set(on);
          await wait(600);
          const r = await measure(1500);
          if (rep > 0) ab[on ? 'landscape' : 'backdrop'].push(r.gpuMs);
        }
      }
      await set(true);
      const med = (a) => a.slice().sort((x, y) => x - y)[a.length >> 1];
      result.ab ??= {};
      result.ab[name] = { landscape: med(ab.landscape), backdrop: med(ab.backdrop) };
      console.log(`  ${name} A/B GPU ms: landscape ${med(ab.landscape).toFixed(2)}, old backdrop ${med(ab.backdrop).toFixed(2)}`);
    }
    const m = await measure(2500);
    const file = `env-${label}-${quality}-${sky}-${name}.png`;
    await page.screenshot({ path: join(outDir, file) });
    result.shots[`${sky}/${name}`] = m;
    console.log(`  ${sky}/${name}: ${m.fps.toFixed(1)} fps, ${m.calls} draws, ${(m.triangles / 1000).toFixed(0)}k tris, GPU ${m.gpuMs?.toFixed(2) ?? '?'} ms`);
  }
}
result.errors = errors.slice(0, 30);
result.missing = missing;
if (errors.length) console.log(`console errors/warnings: ${errors.length}\n    ${errors.slice(0, 8).join('\n    ')}`);
if (missing.length) console.log(`404s: ${missing.length}\n    ${missing.slice(0, 8).join('\n    ')}`);
await writeFile(join(outDir, `env-${label}-${quality}.json`), JSON.stringify(result, null, 2));
await browser.close();
await server.close();
