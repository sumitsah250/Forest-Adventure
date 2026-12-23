// Held in-game camera shots of the campus (story 2, free roam, daylight, no HUD), for comparing with the tour video.
//   node shots.mjs <projectRoot> <shots.json> [quality=high] [outDir=<root>/test-results]
// shots.json: [{ "name": "geomatics-front", "cam": [x, h, z], "look": [x, h, z], "fov": 95, "sky": "overcast" }, ...]
//   cam/look heights are metres above the ground there; fov is vertical degrees (the tour's camera is a wide
//   action cam: about 90-100 matches it); sky is "overcast" (default, like the tour) or "afternoon".
// Writes <outDir>/<name>.png for each shot and prints the paths. Run it inside the GPU lock (gpu-lock-as.sh).
// Starts its own Vite server with no hot reload or file watching (port 5197).
import { existsSync, readFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.argv[2];
const shots = JSON.parse(readFileSync(process.argv[3], 'utf8'));
const quality = process.argv[4] ?? 'high';
const outDir = process.argv[5] ?? join(root, 'test-results');
mkdirSync(outDir, { recursive: true });
const { chromium } = await import(pathToFileURL(join(root, 'node_modules/playwright-core/index.mjs')).href);
const { createServer } = await import(pathToFileURL(join(root, 'node_modules/vite/dist/node/index.js')).href);
const port = 5197;
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));
const server = await createServer({ root, configFile: join(root, 'vite.config.ts'), logLevel: 'error', server: { port, strictPort: true, hmr: false, watch: null } });
await server.listen();
const browser = await chromium.launch({ executablePath, headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=1300,800'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
const wait = (ms) => page.waitForTimeout(ms);
try {
  await page.goto(`http://localhost:${port}/campus.html?test&quality=${quality}&story=2`, { waitUntil: 'commit', timeout: 240000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 400000 });
  const err = await page.evaluate(() => window.__error);
  if (err) throw new Error(err);
  await page.evaluate(() => localStorage.removeItem('campus-blackout-profile-v1'));
  await page.waitForSelector('form.cq-name, .cq-menu .cq-btn, .m-mi', { timeout: 120000 });
  if (await page.$('form.cq-name')) {
    const inputs = await page.$$('form.cq-name input');
    await inputs[0].fill('Test Player');
    if (inputs[1]) await inputs[1].fill('PAS078BCT001');
    await page.click('form.cq-name button[type=submit], form.cq-name .cq-btn');
    await wait(1200);
  }
  await page.click('.m-mi >> text=/^(Start game|New game)$/i');
  if (await page.$('.m-dlg')) await page.click('.m-dlg .m-btn--amber');
  await wait(2500);
  // Through the opening (cards, dialogue, cutscenes) until nothing is modal, then free roam.
  const settle = async () => {
    let calm = 0;
    for (let i = 0; i < 120 && calm < 5; i += 1) {
      const busy = await page.evaluate(() => {
        const c = window.__campus;
        if (c.cutscenes?.playing) c.cutscenes.skip();
        if (c.cinema.playingShots) c.cinema.skip();
        return c.ui.modal || c.cinema.playingShots || !!c.cutscenes?.playing || !!c.scenes?.playing || !!document.querySelector('.cq-overlay--click');
      });
      if (!busy) { calm += 1; await wait(300); continue; }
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
    document.querySelectorAll('.cq-hud, .hud, .cq-toast').forEach((e) => (e.style.display = 'none'));
    // The FOV the shot asks for, whatever the game's camera code sets each frame.
    const r = c.renderer;
    const render = r.render.bind(r);
    r.render = (s, cam) => {
      if (window.__shotFov && cam === c.camera && cam.fov !== window.__shotFov) { cam.fov = window.__shotFov; cam.updateProjectionMatrix(); }
      return render(s, cam);
    };
  });
  // Daylight like the tour's (story 2 starts at dusk): an overcast monsoon sky by default, or "afternoon" sun.
  let skyNow = null;
  const setSky = async (sky) => {
    if (sky === skyNow) return;
    skyNow = sky;
    await page.evaluate((sky) => {
      const c = window.__campus;
      const a = c.atmosphere;
      const Col = a.state.zenith.constructor;
      const V = c.camera.position.constructor;
      const C = (h) => new Col(h);
      const st = sky === 'afternoon'
        ? { zenith: C('#3c78c2'), horizon: C('#c9d6de'), fog: C('#b4c3cc'), sunColor: C('#ffd29a'), sunIntensity: 3.8, envIntensity: 0.8, fogDensity: 0.0011, fogFalloff: 0.02, cover: 0.28, exposure: 1, sunDir: new V(0.35, 0.8, 0.45).normalize() }
        : { zenith: C('#8e99a6'), horizon: C('#c8ccd0'), horizonAway: C('#c0c5ca'), fog: C('#b6bcc2'), sunColor: C('#f1efe9'), sunIntensity: 1.9, envIntensity: 1.05, fogDensity: 0.0011, fogFalloff: 0.02, cover: 0.92, exposure: 1.05, sunDir: new V(0.2, 0.9, 0.35).normalize(), fill: 0.55 };
      a.blend(st, st, 1, c.scene);
      a.buildEnvironment(c.renderer, c.scene);
    }, sky);
  };
  for (const s of shots) {
    await setSky(s.sky ?? 'overcast');
    await page.evaluate((s) => {
      const c = window.__campus;
      window.__shotFov = s.fov ?? 95;
      const [cx, ch, cz] = s.cam;
      const [tx, th, tz] = s.look;
      // The player out of the way, behind the camera.
      const dx = cx - tx, dz = cz - tz, l = Math.hypot(dx, dz) || 1;
      const px = cx + (dx / l) * 6, pz = cz + (dz / l) * 6;
      c.player.teleport(px, c.ground.heightAt(px, pz), pz, 0);
      const V = c.camera.position.constructor;
      c.cinema.talk(new V(cx, c.ground.heightAt(cx, cz) + ch, cz), new V(tx, c.ground.heightAt(tx, tz) + th, tz), c.camera);
      c.cinema.setBars?.(false);
    }, s);
    await wait(s.settle ?? 3500);
    const file = join(outDir, `${s.name}.png`);
    await page.screenshot({ path: file });
    console.log(file);
  }
} finally {
  if (errors.length) console.log(`page errors: ${errors.length}\n  ${errors.slice(0, 8).join('\n  ')}`);
  await browser.close();
  await server.close();
}
