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

// The wheel, end to end: each check opens it (Tab held), steers, maybe scrolls or cancels, lets go, and reads what
// is in hand. Screenshots of the open wheel along the way.
if (!only.length || only.includes('wheel')) {
  const frame = () => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r()))));
  const c = (fn, arg) => page.evaluate(fn, arg);
  const open = async () => {
    await c(() => window.__campus.input.simulatePress('Tab', true));
    await wait(350);
  };
  const steer = async (dx, dy) => {
    await c(([dx, dy]) => window.__campus.wheel.steer(dx, dy), [dx, dy]);
    await frame();
  };
  const release = async () => {
    await c(() => window.__campus.input.simulateRelease('Tab'));
    await wait(700);
  };
  const state = () => c(() => ({ weapon: window.__campus.weaponId, open: window.__campus.wheel.open }));
  const results = [];
  const check = (name, got, want) => {
    const ok = JSON.stringify(got) === JSON.stringify(want);
    results.push(`${ok ? 'ok  ' : 'FAIL'} ${name}: ${JSON.stringify(got)}${ok ? '' : ` (wanted ${JSON.stringify(want)})`}`);
  };
  await c(() => window.__campus.equip('tscale'));
  await wait(800);
  // 1. Opens on the weapon in hand; steer to the pistol (up and right), let go: the pistol.
  await open();
  check('opens', (await state()).open, true);
  await shot('wheel-open');
  await steer(70, -70);
  await shot('wheel-pistol');
  await release();
  check('pistol taken', await state(), { weapon: 'pistol', open: false });
  // 2. Melee (up), scrolled twice: the second weapon after the one shown.
  await open();
  await steer(0, -90);
  const shown = await c(() => window.__campus.wheel.current().id);
  await c(() => window.__campus.input.simulatePress('WheelDown'));
  await frame();
  await c(() => window.__campus.input.simulatePress('WheelDown'));
  await frame();
  const scrolled = await c(() => window.__campus.wheel.current().id);
  await shot('wheel-melee');
  await release();
  check(`melee scrolled from ${shown}`, (await state()).weapon, scrolled);
  // 3. An empty category (SMG, to the right): nothing changes.
  await open();
  await steer(100, 0);
  check('SMG empty', await c(() => window.__campus.wheel.current()), null);
  await shot('wheel-empty');
  await release();
  check('nothing taken from empty', (await state()).weapon, scrolled);
  // 4. Right-click cancels; held Tab doesn't reopen it; then Escape cancels too.
  await open();
  await steer(-70, 70);
  await c(() => window.__campus.input.simulatePress('MouseRight'));
  await frame();
  await wait(200);
  check('right-click closes', (await state()).open, false);
  await release();
  check('right-click kept the weapon', (await state()).weapon, scrolled);
  await open();
  await steer(0, 90);
  await c(() => window.__campus.input.simulatePress('Escape'));
  await frame();
  await wait(200);
  check('escape closes', (await state()).open, false);
  await release();
  check('escape kept the weapon', (await state()).weapon, scrolled);
  // 5. Number keys without the wheel: 5 sniper, 7 grenade, 1 melee, 1 again the next melee weapon.
  const key = async (k) => {
    await c((k) => window.__campus.input.simulatePress(k), k);
    await wait(700);
    return (await state()).weapon;
  };
  check('5: sniper', await key('Digit5'), 'rifle');
  check('7: throwable', await key('Digit7'), 'grenade');
  const m1 = await key('Digit1');
  const m2 = await key('Digit1');
  check(`1, 1: melee steps (${m1} then ${m2})`, m1 !== m2 && m1 !== null && m2 !== null, true);
  check('3: empty SMG keeps the weapon', await key('Digit3'), m2);
  // 6. The hub's rounds: the rifle, after two shots.
  await c(() => window.__campus.equip('rifle'));
  await wait(2500);
  await c(() => window.__campus.input.simulatePress('MouseLeft'));
  await wait(1600);
  await open();
  await steer(0, 100);
  const ammo = await c(() => document.querySelector('.cq-ww-hub-ammo')?.textContent);
  await shot('wheel-sniper');
  await release();
  check('hub shows rifle rounds', ammo, '4/ 20Mag 5');
  console.log(results.join(String.fromCharCode(10)));
}

// Guns: aimed, fired (frames right after each shot catch the flash), reloaded; then a shot at someone nearby.
for (const id of only.filter((i) => i === 'pistol' || i === 'rifle')) {
  await page.evaluate((id) => window.__campus.equip(id), id);
  await wait(2500);
  await page.evaluate(() => window.__campus.input.simulatePress('MouseRight', true));
  // The rifle is looked at partway up (fully up, the scope takes the screen and hides the body).
  await wait(id === 'rifle' ? 200 : 900);
  // Frozen mid-aim, seen from the right side and from the front-left, close.
  for (const [name, side, fwd] of [['side', -1.6, 0.3], ['front', 1.1, 1.5]]) {
    await page.evaluate(([side, fwd]) => {
      const c = window.__campus;
      c.timeScale = 0.0001;
      // Keep aiming where the player's own camera aimed (the gun follows the camera's ray otherwise).
      c.guns.weapons.aimOverride ??= c.guns.weapons.aimPoint.clone();
      const p = c.player.position;
      const yaw = c.player.yaw;
      const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
      const V = c.camera.position.constructor;
      const cam = new V(p.x + fx * fwd - fz * side, p.y + 1.45, p.z + fz * fwd + fx * side);
      c.cinema.talk(cam, new V(p.x + fx * 0.35, p.y + 1.35, p.z + fz * 0.35), c.camera);
      c.cinema.setBars?.(false);
    }, [side, fwd]);
    await wait(700);
    await shot(`${id}-${name}`);
  }
  await page.evaluate(() => {
    const c = window.__campus;
    c.cinema.release?.();
    c.guns.weapons.aimOverride = null;
    c.timeScale = 1;
  });
  await wait(900);
  await shot(`${id}-aim`);
  for (let k = 0; k < 3; k += 1) {
    await page.evaluate(() => window.__campus.input.simulatePress('MouseLeft'));
    await wait(30);
    await shot(`${id}-fire${k}`);
    await wait(id === 'rifle' ? 1400 : 350);
  }
  console.log(`${id}:`, JSON.stringify(await page.evaluate(() => {
    const h = window.__campus.guns.weapons.hudState();
    return { mag: h?.mag, reserve: h?.reserve, phase: h?.phase, scoped: h?.scoped, casings: window.__campus.guns.effects.casingMesh?.count };
  })));
  await page.evaluate(() => window.__campus.input.simulateRelease('MouseRight'));
  await page.evaluate(() => window.__campus.input.simulatePress('KeyR'));
  await wait(500);
  await shot(`${id}-reload`);
  await wait(4000);
  console.log(`${id} after reload:`, JSON.stringify(await page.evaluate(() => window.__campus.guns.weapons.hudState()?.mag)));
}
if (only.includes('people')) {
  if (!only.includes('pistol') && !only.includes('rifle')) {
    await page.evaluate(() => window.__campus.equip('pistol'));
    await wait(2500);
  }
  // The nearest person: shot through the aim override, and the others about watched as they scatter.
  const r = await page.evaluate(async () => {
    const c = window.__campus;
    const near = c.people.filter((p) => p.rig.root.visible).sort((a, b) => a.pos.distanceTo(c.player.position) - b.pos.distanceTo(c.player.position));
    const p = near[0];
    if (!p) return 'nobody about';
    const back = p.pos.clone().sub(c.player.position).setY(0).normalize();
    c.player.teleport(p.pos.x - back.x * 8, c.ground.heightAt(p.pos.x - back.x * 8, p.pos.z - back.z * 8), p.pos.z - back.z * 8, Math.atan2(-back.x, -back.z));
    await new Promise((r) => setTimeout(r, 1500));
    c.guns.weapons.aimOverride = p.head.clone().setY(p.pos.y + 1.2);
    c.input.simulatePress('MouseRight', true);
    await new Promise((r) => setTimeout(r, 800));
    c.input.simulatePress('MouseLeft');
    await new Promise((r) => setTimeout(r, 400));
    const scared = c.people.filter((q) => q.busy).length;
    return { down: p.down, scared, near: near.length };
  });
  console.log('people:', JSON.stringify(r));
  await shot('people-hit');
  await wait(1500);
  await shot('people-after');
  await page.evaluate(() => {
    const c = window.__campus;
    c.guns.weapons.aimOverride = null;
    c.input.simulateRelease('MouseRight');
  });
}

// Ragdolls: a student on the open ground, hit by Kalki, a sledgehammer and a rifle round, filmed from the side at 30%.
for (const mode of only.filter((i) => ['kart', 'smash', 'shoot'].includes(i))) {
  const setup = await page.evaluate(async (mode) => {
    const c = window.__campus;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const X = -40, Z = 42;
    const p = c.people.find((q) => !q.route && !q.down) ?? c.people[0];
    p.place(X, Z, -Math.PI / 2);
    if (mode === 'kart') {
      c.enterKart();
      await sleep(600);
      c.kart.place(X - 4.2, Z, Math.PI / 2, c.ground);
    } else {
      if (c.mode !== 'foot') c.exitKart?.();
      c.equip(mode === 'smash' ? 'sledgehammer' : 'rifle');
      await sleep(1800);
      const d = mode === 'smash' ? 1.25 : 12;
      c.player.teleport(X - d, c.ground.heightAt(X - d, Z), Z, -Math.PI / 2);
      c.player.yaw = -Math.PI / 2;
    }
    await sleep(1200);
    p.place(X, Z, -Math.PI / 2);
    const V = c.camera.position.constructor;
    const h = c.ground.heightAt(X, Z);
    c.cinema.talk(new V(X + 1, h + 1.8, Z + 7.5), new V(X + 1, h + 0.8, Z), c.camera);
    c.cinema.setBars?.(false);
    c.timeScale = 0.3;
    if (mode === 'kart') {
      c.input.simulatePress('KeyW', true);
      c.kart.vehicle.phys.body.setLinvel({ x: 14, y: 0, z: 0 }, true);
    } else if (mode === 'smash') {
      c.input.simulatePress('KeyF');
    } else {
      c.guns.weapons.aimOverride = new V(X, h + 1.25, Z);
      c.input.simulatePress('MouseRight', true);
      await sleep(1600);
      c.input.simulatePress('MouseLeft');
    }
    window.__rdPerson = p;
    return { name: p.name, at: [X, Z] };
  }, mode);
  for (let k = 0; k < 14; k += 1) {
    await wait(mode === 'kart' ? 140 : 220);
    await page.screenshot({ path: join(outDir, `weapons-${label}-${mode}${String(k).padStart(2, '0')}.png`), clip: { x: 240, y: 110, width: 800, height: 500 } });
  }
  await wait(6000);
  await page.screenshot({ path: join(outDir, `weapons-${label}-${mode}-late.png`), clip: { x: 240, y: 110, width: 800, height: 500 } });
  console.log(mode, JSON.stringify(setup), JSON.stringify(await page.evaluate(() => ({ down: window.__rdPerson.down, ragdoll: !!window.__rdPerson.rd }))));
  await page.evaluate(() => {
    const c = window.__campus;
    c.input.simulateRelease('KeyW');
    c.input.simulateRelease('MouseRight');
    c.guns.weapons.aimOverride = null;
    c.timeScale = 1;
    c.cinema.release?.();
    if (c.mode === 'kart') c.exitKart?.();
  });
  await wait(1500);
}

// The grenade: wound up (the arc), thrown among three people, the blast filmed from the side at half speed.
if (only.includes('grenade')) {
  await page.evaluate(async () => {
    const c = window.__campus;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    if (c.mode !== 'foot') c.exitKart?.();
    c.equip('grenade');
    await sleep(2500);
    const X = -40, Z = 42;
    c.player.teleport(X - 16, c.ground.heightAt(X - 16, Z), Z, -Math.PI / 2);
    c.player.yaw = -Math.PI / 2;
    c.player.pitch = -0.1;
    const free = c.people.filter((q) => !q.route && !q.down).slice(0, 3);
    free.forEach((q, i) => q.place(X + (i - 1) * 2.2, Z + (i === 1 ? 1.5 : -1), -Math.PI / 2));
    window.__gPeople = free;
    await sleep(1200);
    c.input.simulatePress('KeyF', true);
  });
  await wait(900);
  await shot('grenade-arc');
  await page.evaluate(() => {
    const c = window.__campus;
    c.input.simulateRelease('KeyF');
  });
  await wait(700);
  await page.evaluate(() => {
    const c = window.__campus;
    const V = c.camera.position.constructor;
    const X = -40, Z = 42, h = c.ground.heightAt(X, Z);
    c.cinema.talk(new V(X - 3, h + 3, Z + 16), new V(X - 2, h + 1.5, Z), c.camera);
    c.cinema.setBars?.(false);
    c.timeScale = 0.5;
  });
  for (let k = 0; k < 12; k += 1) {
    await wait(330);
    await page.screenshot({ path: join(outDir, `weapons-${label}-grenade${String(k).padStart(2, '0')}.png`), clip: { x: 140, y: 60, width: 1000, height: 600 } });
  }
  console.log('grenade:', JSON.stringify(await page.evaluate(() => ({ down: window.__gPeople.map((q) => q.down), left: window.__campus.grenades.count }))));
  await page.evaluate(() => {
    const c = window.__campus;
    c.timeScale = 1;
    c.cinema.release?.();
  });
}
// Kalki into the library wall at about 60 km/h, from the side.
if (only.includes('crash')) {
  await page.evaluate(async () => {
    const c = window.__campus;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    c.equip('tscale');
    c.enterKart();
    await sleep(800);
    c.kart.place(-22, -20, Math.PI / 2, c.ground);
    await sleep(800);
    const V = c.camera.position.constructor;
    const h = c.ground.heightAt(-4, -20);
    c.cinema.talk(new V(-9, h + 1.8, -15.5), new V(-4.5, h + 0.8, -20.5), c.camera);
    c.cinema.setBars?.(false);
    c.input.simulatePress('KeyW', true);
    c.kart.vehicle.phys.body.setLinvel({ x: 17, y: 0, z: 0 }, true);
    c.timeScale = 0.4;
  });
  for (let k = 0; k < 12; k += 1) {
    await wait(150);
    await page.screenshot({ path: join(outDir, `weapons-${label}-crash${String(k).padStart(2, '0')}.png`), clip: { x: 140, y: 60, width: 1000, height: 600 } });
  }
  console.log('crash: kart at', JSON.stringify(await page.evaluate(() => window.__campus.kart.position.toArray().map((v) => +v.toFixed(1)))), 'damage', await page.evaluate(() => window.__campus.kartDamage.toFixed(2)), 'fx', JSON.stringify(await page.evaluate(() => {
    const e = window.__campus.explosions;
    return { books: [...e.books.keys()], visible: e.flips.filter((f) => f.mesh.visible).map((f) => [f.mesh.position.toArray().map((v) => +v.toFixed(1)), +f.mesh.scale.x.toFixed(2), +f.mat.uniforms.opacity.value.toFixed(2)]) };
  })));
  await page.evaluate(() => {
    const c = window.__campus;
    c.input.simulateRelease('KeyW');
    c.timeScale = 1;
    c.cinema.release?.();
  });
}

// People and walls, Kalki and the player: nobody runs into a wall, through a parked Kalki or through the player.
if (only.includes('npc')) {
  const r = await page.evaluate(async () => {
    const c = window.__campus;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    const out = {};
    // 1. Scared beside the library's west wall (x = -4.4 there), the shot from the open side.
    const p = c.people.find((q) => !q.route && !q.down);
    p.place(-6, -21, Math.PI / 2);
    c.player.teleport(-20, c.ground.heightAt(-20, -21), -21, -Math.PI / 2);
    await sleep(600);
    // Every step of the run checked with a ray at waist height against everything solid but the ground.
    const ray = new c.physics.R.Ray({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 });
    let prev = p.drawnPos.clone();
    let crossed = 0;
    let moved = 0;
    p.scare(-20, -21);
    for (let t = 0; t < 40; t += 1) {
      await sleep(100);
      const now = p.drawnPos.clone();
      const d = now.clone().sub(prev).setY(0);
      const len = d.length();
      if (len > 1e-3) {
        moved += len;
        d.normalize();
        ray.origin = { x: prev.x, y: prev.y + 0.9, z: prev.z };
        ray.dir = { x: d.x, y: 0, z: d.z };
        const hit = c.physics.world.castRay(ray, len, true, undefined, undefined, c.physics.terrainCollider);
        if (hit) crossed += 1;
      }
      prev = now;
    }
    out.wall = { ran: +moved.toFixed(1), stepsThroughWalls: crossed, clear: crossed === 0 };
    // 2. Kalki parked across a walker's path: the walkers never come inside it.
    // A walker on the move (the player brought near so walkers are posed), Kalki parked across its way 5 m ahead.
    const w = c.people.filter((q) => q.route && !q.down).sort((a, b) => a.pos.distanceTo(c.player.position) - b.pos.distanceTo(c.player.position))[0];
    c.player.teleport(w.pos.x + 8, c.ground.heightAt(w.pos.x + 8, w.pos.z), w.pos.z + 8, 0);
    let vel = null;
    for (let t = 0; t < 60 && !vel; t += 1) {
      await sleep(100);
      if (w.vel.lengthSq() > 0.3) vel = w.vel.clone().setY(0).normalize();
    }
    const mx = w.pos.x + vel.x * 5, mz = w.pos.z + vel.z * 5;
    c.kart.place(mx, mz, Math.atan2(-vel.z, vel.x), c.ground);
    out.walker = { start: [+w.pos.x.toFixed(1), +w.pos.z.toFixed(1)], kart: [+mx.toFixed(1), +mz.toFixed(1)] };
    let minK = 99;
    for (let t = 0; t < 150; t += 1) {
      await sleep(100);
      for (const q of c.people) {
        if (!q.rig.root.visible || q.down) continue;
        if (q !== w) continue;
        const d = q.drawnPos;
        const b = c.kart.vehicle.phys.basis();
        for (const s of [-1, 0, 1]) minK = Math.min(minK, Math.hypot(d.x - (c.kart.position.x + b.fx * s), d.z - (c.kart.position.z + b.fz * s)));
      }
    }
    out.kart = { minDistance: +minK.toFixed(2), clear: minK > 0.95, walkerMoved: +w.pos.distanceTo(new w.pos.constructor(out.walker.start[0], w.pos.y, out.walker.start[1])).toFixed(1) };
    // 3. The player standing in a walker's path.
    c.kart.place(mx + 40, mz + 40, 0, c.ground);
    let v2 = null;
    for (let t = 0; t < 80 && !v2; t += 1) {
      await sleep(100);
      if (w.vel.lengthSq() > 0.3) v2 = w.vel.clone().setY(0).normalize();
    }
    const px = w.pos.x + v2.x * 4, pz = w.pos.z + v2.z * 4;
    c.player.teleport(px, c.ground.heightAt(px, pz), pz, 0);
    let minP = 99;
    for (let t = 0; t < 150; t += 1) {
      await sleep(100);
      for (const q of [w]) {
        if (!q.rig.root.visible || q.down) continue;
        minP = Math.min(minP, Math.hypot(q.drawnPos.x - c.player.position.x, q.drawnPos.z - c.player.position.z));
      }
    }
    out.player = { minDistance: +minP.toFixed(2), clear: minP > 0.4 };
    return out;
  });
  console.log('npc:', JSON.stringify(r));
}

// Taking cover against the library's west wall, then sneaking along it; a shot tyre; blood and the get-up.
if (only.includes('cover')) {
  const r = await page.evaluate(async () => {
    const c = window.__campus;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    c.equip('unarmed');
    c.player.teleport(-6.2, c.ground.heightAt(-6.2, -21), -21, Math.PI / 2);
    await sleep(900);
    c.input.simulatePress('KeyX');
    await sleep(1200);
    const inCover = c.cover.active;
    const crouch = +c.player.crouch.toFixed(2);
    const V = c.camera.position.constructor;
    const p = c.player.position;
    c.cinema.talk(new V(p.x - 3.5, p.y + 1.4, p.z + 3), new V(p.x, p.y + 0.6, p.z), c.camera);
    c.cinema.setBars?.(false);
    return { inCover, crouch, hint: document.querySelector('.cq-cover-hint')?.textContent };
  });
  await wait(700);
  await shot('cover');
  await page.evaluate(() => {
    const c = window.__campus;
    c.cinema.release?.();
    c.input.simulatePress('KeyX');
  });
  await wait(500);
  console.log('cover:', JSON.stringify(r), 'left:', await page.evaluate(() => !window.__campus.cover.active));
}
if (only.includes('tyre')) {
  const r = await page.evaluate(async () => {
    const c = window.__campus;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    if (c.mode !== 'foot') c.exitKart?.();
    c.equip('pistol');
    await sleep(2500);
    c.kart.place(-40, 30, 0, c.ground);
    c.player.teleport(-46, c.ground.heightAt(-46, 30), 30, -Math.PI / 2);
    await sleep(1500);
    const w = c.kart.vehicle.parts.wheels[0].getWorldPosition(new c.camera.position.constructor());
    c.guns.weapons.aimOverride = w;
    c.input.simulatePress('MouseRight', true);
    await sleep(900);
    c.input.simulatePress('MouseLeft');
    await sleep(600);
    const flat = [...c.kart.vehicle.phys.flat];
    c.input.simulateRelease('MouseRight');
    c.guns.weapons.aimOverride = null;
    const V = c.camera.position.constructor;
    c.cinema.talk(new V(w.x - 2.2, w.y + 0.6, w.z + 2.2), w, c.camera);
    c.cinema.setBars?.(false);
    return { flat };
  });
  await wait(800);
  await shot('tyre');
  await page.evaluate(() => window.__campus.cinema.release?.());
  console.log('tyre:', JSON.stringify(r));
}
if (only.includes('blood')) {
  await page.evaluate(async () => {
    const c = window.__campus;
    const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
    if (c.mode !== 'foot') c.exitKart?.();
    c.equip('rifle');
    await sleep(2500);
    const p = c.people.find((q) => !q.route && !q.down);
    // Facing the shooter (as people do when someone comes near): a round to the chest puts them on their back.
    p.place(-40, 42, -Math.PI / 2);
    window.__bp = p;
    c.player.teleport(-50, c.ground.heightAt(-50, 42), 42, -Math.PI / 2);
    await sleep(1500);
    p.place(-40, 42, -Math.PI / 2);
    c.guns.weapons.aimOverride = new c.camera.position.constructor(-40, c.ground.heightAt(-40, 42) + 1.25, 42);
    c.input.simulatePress('MouseRight', true);
    await sleep(1500);
    c.input.simulatePress('MouseLeft');
    await sleep(80);
    c.input.simulateRelease('MouseRight');
    c.guns.weapons.aimOverride = null;
    const V = c.camera.position.constructor;
    const h = c.ground.heightAt(-40, 42);
    c.cinema.talk(new V(-42.5, h + 1.6, 45.5), new V(-39, h + 0.5, 42), c.camera);
    c.cinema.setBars?.(false);
  });
  for (let k = 0; k < 2; k += 1) {
    await wait(k === 0 ? 150 : 1200);
    await shot(`blood${k}`);
  }
  // Then up off the ground: the captured get-up, caught as it starts and slowed to a fifth.
  const rose = await page.evaluate(async () => {
    for (let t = 0; t < 240; t += 1) {
      if (window.__bp.clipRise) {
        window.__campus.timeScale = 0.2;
        return true;
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    return `no: lying ${window.__bp.tiltSign > 0 ? 'face up' : 'face down'}`;
  });
  for (let k = 0; k < 8; k += 1) {
    await wait(900);
    await shot(`getup${k}`);
  }
  await page.evaluate(() => (window.__campus.timeScale = 1));
  console.log('get-up with the clip:', rose);
  console.log('blood:', JSON.stringify(await page.evaluate(() => ({ down: window.__bp.down, marks: window.__campus.scene.getObjectByName('blood')?.children.filter((m) => m.visible).length }))));
  await page.evaluate(() => window.__campus.cinema.release?.());
}

// Scrolling without the wheel: the wheel shows for a moment on the new weapon, then goes.
if (only.includes('scroll')) {
  const before = await page.evaluate(() => window.__campus.weaponId);
  for (let k = 0; k < 2; k += 1) {
    await page.evaluate(() => window.__campus.input.simulatePress('WheelDown'));
    await wait(250);
  }
  const during = await page.evaluate(() => ({ weapon: window.__campus.weaponId, shown: document.querySelector('.cq-ww')?.classList.contains('peek'), name: document.querySelector('.cq-ww-hub-name')?.textContent }));
  await shot('scroll');
  await wait(2200);
  const after = await page.evaluate(() => document.querySelector('.cq-ww')?.classList.contains('open'));
  console.log('scroll:', JSON.stringify({ before, during, stillShownAfter2s: after }));
}

const ids = only.filter((i) => !['wheel', 'pistol', 'rifle', 'people', 'kart', 'smash', 'shoot', 'grenade', 'crash', 'npc', 'cover', 'tyre', 'blood', 'scroll'].includes(i));
for (const id of ids.length || only.length ? ids : ['tscale', 'bat', 'crowbar', 'machete', 'hatchet', 'katana', 'sledgehammer']) {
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
