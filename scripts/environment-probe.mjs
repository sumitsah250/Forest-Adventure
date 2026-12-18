// Debug probe for the landscape: one held camera shot, then the same shot with parts of the scene hidden, to find
// which layer draws what. Starts its own Vite server (no HMR). Run alone (one headless Chrome at a time).
//
//   node scripts/environment-probe.mjs <label> <x> <metres above ground> <z> <bearing> <elevation> [fov]
//     → test-results/probe-<label>-<variant>.png

import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const [label = 'probe', ...nums] = process.argv.slice(2);
const [x, up, z, bearing, elev, fov = 60] = nums.map(Number);
const outDir = join(root, 'test-results');
await mkdir(outDir, { recursive: true });
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));
const server = await createServer({ root, logLevel: 'error', server: { port: 5197, strictPort: true, hmr: false, watch: null } });
await server.listen();
const browser = await chromium.launch({ executablePath, headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=1280,760'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
page.on('pageerror', (e) => console.log('pageerror', String(e)));
page.on('console', (m) => { if (/\[campus\]/.test(m.text())) console.log('console', m.text()); });
// PROBE_QS: extra query string (e.g. hires=0 for the 1K surfaces).
await page.goto(`http://localhost:5197/campus.html?test&debug=1&quality=high&story=2${process.env.PROBE_QS ? `&${process.env.PROBE_QS}` : ''}`, { timeout: 240000 });
await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 300000 });
await page.waitForTimeout(2500);
await page.waitForSelector('form.cq-name, .m-mi', { timeout: 60000 });
if (await page.$('form.cq-name')) {
  const inputs = await page.$$('form.cq-name input');
  await inputs[0].fill('Test Player');
  if (inputs[1]) await inputs[1].fill('PAS078BCT001');
  await page.click('form.cq-name button[type=submit], form.cq-name .cq-btn');
  await page.waitForTimeout(1200);
}
await page.click('.m-mi >> text=/^(Start game|New game)$/i');
if (await page.$('.m-dlg')) await page.click('.m-dlg .m-btn--amber');
await page.waitForTimeout(1500);
for (let i = 0; i < 8 && (await page.$('.cq-dialog')); i += 1) {
  await page.keyboard.press('KeyE');
  await page.waitForTimeout(150);
}
await page.evaluate(() => window.__campus.cutscenes?.skip?.());
await page.addStyleTag({ content: '.cq-dialog, .cq-message, .cq-overlay, .cq-hud, .cq-objective, .cq-debug, .cq-minimap, .cq-toast { display: none !important; }' });
await page.evaluate(() => window.__debug?.sky('afternoon'));
await page.evaluate(([x, up, z, bearing, elev, fov]) => {
  const c = window.__campus;
  const V = c.camera.position.constructor;
  const b = (bearing * Math.PI) / 180;
  const e = (elev * Math.PI) / 180;
  const y = c.ground.heightAt(x, z) + up;
  c.camera.fov = fov;
  c.camera.updateProjectionMatrix();
  c.cinema.talk(new V(x, y, z), new V(x + Math.sin(b) * Math.cos(e) * 100, y + Math.sin(e) * 100, z - Math.cos(b) * Math.cos(e) * 100), c.camera);
  c.cinema.setBars?.(false);
}, [x, up, z, bearing, elev, fov]);
await page.waitForTimeout(4000);
// PROBE_EVAL: a JS expression evaluated in the page (window.__campus is `c`), printed as JSON; then exit.
if (process.env.PROBE_EVAL) {
  console.log(JSON.stringify(await page.evaluate((src) => new Function('c', `return (${src});`)(window.__campus), process.env.PROBE_EVAL), null, 1));
  await browser.close();
  await server.close();
  process.exit(0);
}
const variants = {
  all: () => {},
  'no-campus': (c) => { c.world.group.visible = false; },
  'no-clouds': (c) => { c.world.group.visible = false; c.landscape.clouds.visible = false; },
  'only-far': (c) => { c.world.group.visible = false; c.landscape.clouds.visible = false; c.landscape.group.children.forEach((m) => { if (m.name === 'landscape-near') m.visible = false; }); },
  'no-sky': (c) => { c.atmosphere.sky.visible = false; },
  'fog-compare': (c) => {
    // Everything of the landscape black, then fogged: what remains is the fog each surface gets.
    c.world.group.visible = true;
    c.atmosphere.sky.visible = false;
    c.landscape.clouds.visible = false;
    for (const m of c.landscape.group.children) {
      m.visible = m.name !== 'landscape-clouds';
      if (m.name === 'landscape-trees') {
        m.userData.src ??= m.material.fragmentShader;
        m.material.fog = true;
        m.material.toneMapped = true;
        m.material.fragmentShader = m.userData.src.replace('gl_FragColor = vec4( col, 1.0 );', 'gl_FragColor = vec4( 0.0, 0.0, 0.0, 1.0 );');
        m.material.needsUpdate = true;
      } else if (m.material && m.material.onBeforeCompile && !m.userData.fogged) {
        m.userData.fogged = true;
        const keep = m.material.onBeforeCompile;
        const key = m.material.customProgramCacheKey();
        m.material = m.material.clone();
        m.material.onBeforeCompile = (s) => { keep(s); s.fragmentShader = s.fragmentShader.replace('#ifdef USE_FOG\n{', '#ifdef USE_FOG\ngl_FragColor.rgb = vec3( 0.0 );\n{'); };
        m.material.customProgramCacheKey = () => 'fogcmp-' + key;
      }
    }
  },
  'trees-raw': (c) => {
    const t = c.landscape.group.children.find((m) => m.name === 'landscape-trees');
    if (!t) return;
    c.world.group.visible = true;
    c.atmosphere.sky.visible = true;
    t.material.fragmentShader = t.material.fragmentShader.replace('gl_FragColor = vec4( col, 1.0 );', 'gl_FragColor = vec4( t.rgb, 1.0 );');
    t.material.fog = false;
    t.material.needsUpdate = true;
  },
};
const listing = await page.evaluate(() => {
  const out = [];
  window.__campus.scene.children.forEach((o) => out.push(`${o.type} ${o.name || '(unnamed)'} visible=${o.visible} children=${o.children.length}`));
  return out;
});
console.log(listing.join('\n'));
const order = process.env.PROBE_ONLY ? process.env.PROBE_ONLY.split(',') : Object.keys(variants).filter((k) => variants[k]);
for (const name of order) {
  const fn = variants[name];
  await page.evaluate(`(${fn.toString()})(window.__campus)`);
  await page.waitForTimeout(800);
  await page.screenshot({ path: join(outDir, `probe-${label}-${name}.png`) });
  console.log(`probe-${label}-${name}.png`);
}
await browser.close();
await server.close();
