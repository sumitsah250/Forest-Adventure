// Vaulting and climbing in the real game, filmed: finds a campus bench and a chest-high platform in the physics
// world, puts the player in front of each, runs (or walks and jumps) into it with the game slowed down, and
// writes the frames as contact sheets to test-results/traversal-*.png (side view and from behind).
//
//   node scripts/traversal-check.mjs [low|medium|high] [--show]      (KEEP=1 keeps the single frames)
//
// Starts its own Vite server (port 5197, no hot reload, so edits elsewhere cannot kill a run).

import { existsSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const quality = ['low', 'medium', 'high'].includes(process.argv[2]) ? process.argv[2] : 'medium';
const port = 5197;
const outDir = join(root, 'test-results');
const tmp = join(outDir, 'traversal-frames');
await mkdir(tmp, { recursive: true });
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));

const server = await createServer({ root, configFile: join(root, 'vite.config.ts'), server: { port, strictPort: true, hmr: false, watch: null }, logLevel: 'warn' });
await server.listen();
const browser = await chromium.launch({ executablePath, headless: !process.argv.includes('--show'), args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=1100,700'] });
const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error') console.log(`[error] ${m.text()}`); });
const wait = (ms) => page.waitForTimeout(ms);

try {
  await page.goto(`http://localhost:${port}/campus.html?test&quality=${quality}&story=1`, { waitUntil: 'commit', timeout: 240000 });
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
  // Through the story's opening (cards, dialogue, cutscenes) until nothing has been modal for a while, then free
  // roam: no mission (mission 1's drones would send the player back to its start).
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

  // Obstacles from the physics world: something vaultable (a box 0.5-1.1 m tall, under 0.9 m thick, at least
  // 1.2 m wide: a bench, a low wall) and a platform 1.15-1.7 m tall at least 1 m deep and 1.4 m wide, each with
  // level, open ground for 4.5 m in front of its long face. The candidates nearest the campus centre first.
  const found = await page.evaluate(() => {
    const c = window.__campus;
    const R = c.physics.R;
    const filter = (0x0080 << 16) | 0x0001;
    const out = { bench: null, platform: null, counts: { cuboids: 0, vaultShape: 0, climbShape: 0, level: 0, clear: 0 } };
    const cands = [];
    c.physics.world.forEachCollider((col) => {
      if (col.shapeType() !== R.ShapeType.Cuboid) return;
      out.counts.cuboids += 1;
      const he = col.halfExtents();
      const t = col.translation();
      const r = col.rotation();
      if (Math.abs(r.x) > 0.02 || Math.abs(r.z) > 0.02) return;
      const yaw = 2 * Math.atan2(r.y, r.w);
      const longX = he.x >= he.z;
      const nx = longX ? Math.sin(yaw) : Math.cos(yaw);
      const nz = longX ? Math.cos(yaw) : -Math.sin(yaw);
      const half = longX ? he.z : he.x;
      const width = 2 * (longX ? he.x : he.z);
      for (const s of [1, -1]) {
        const ex = t.x + nx * s * half;
        const ez = t.z + nz * s * half;
        const g = c.ground.heightAt(ex + nx * s * 0.6, ez + nz * s * 0.6);
        const top = t.y + he.y - g;
        const vault = top > 0.5 && top < 1.1 && 2 * half < 0.9 && width >= 1.2;
        const climb = top > 1.15 && top < 1.72 && 2 * half >= 0.9 && width >= 1.2;
        if (!vault && !climb) continue;
        out.counts[vault ? 'vaultShape' : 'climbShape'] += 1;
        const fx = ex + nx * s * 4.5;
        const fz = ez + nz * s * 4.5;
        if (Math.abs(c.ground.heightAt(fx, fz) - g) > 0.2) continue;
        out.counts.level += 1;
        let clear = true;
        for (const h of [0.35, 0.6, 1.0, 1.6]) {
          const d = c.physics.rayDistance(fx, g + h, fz, -nx * s, 0, -nz * s, 4.5, filter);
          if (d !== null && d < 4.4) clear = false;
        }
        if (!clear) continue;
        out.counts.clear += 1;
        // Room for the camera: free distance to the left of the way in (the side view) and behind the start.
        const lx = -nz * s;
        const lz = nx * s;
        let room = 6;
        for (const [ox, oz, rx, rz] of [[fx, fz, -lx, -lz], [ex + nx * s * 0.5, ez + nz * s * 0.5, -lx, -lz], [fx, fz, nx * s, nz * s]]) {
          for (const h of [1.0, 1.9]) room = Math.min(room, c.physics.rayDistance(ox, g + h, oz, rx, 0, rz, 6, filter) ?? 6);
        }
        cands.push({ kind: vault ? 'vault' : 'climb', x: fx, z: fz, dx: -nx * s, dz: -nz * s, top: +top.toFixed(2), width: +width.toFixed(2), depth: +(2 * half).toFixed(2), room: +room.toFixed(1), r: Math.hypot(t.x, t.z) });
      }
    });
    // The most open spot first (then nearest the middle of campus).
    cands.sort((a, b) => b.room - a.room || a.r - b.r);
    out.bench = cands.find((k) => k.kind === 'vault') ?? null;
    out.platform = cands.find((k) => k.kind === 'climb') ?? null;
    return out;
  });
  // Test blocks on the open sports ground (colliders plus a box drawn in the campus's own concrete), so the side
  // and back views have room: a 0.9 m wall 3 m wide and 0.3 m thick, and a 1.5 m platform 3 m wide and 2 m deep.
  const built = await page.evaluate(() => {
    const c = window.__campus;
    const anyMesh = c.scene.getObjectByProperty('isMesh', true);
    const Mesh = anyMesh.constructor;
    const Geo = anyMesh.geometry.constructor;
    const Attr = anyMesh.geometry.attributes.position.constructor;
    let mat = null;
    c.scene.traverse((o) => { if (!mat && o.isMesh && /concrete/.test(o.name)) mat = o.material; });
    mat ??= anyMesh.material;
    const box = (x, y, z, hx, hy, hz) => {
      c.physics.addBox({ x, y, z, hx, hy, hz });
      const P = [];
      const N = [];
      const U = [];
      const I = [];
      const faces = [[0, 1, 2, 1], [0, 1, 2, -1], [1, 2, 0, 1], [1, 2, 0, -1], [2, 0, 1, 1], [2, 0, 1, -1]];
      const he = [hx, hy, hz];
      for (const [a, b, n, sgn] of faces) {
        const base = P.length / 3;
        for (const [u, v] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
          const q = [0, 0, 0];
          q[n] = sgn * he[n];
          q[a] = u * he[a] * sgn;
          q[b] = v * he[b];
          P.push(x + q[0], y + q[1], z + q[2]);
          const nn = [0, 0, 0];
          nn[n] = sgn;
          N.push(...nn);
          U.push((u + 1) * he[a], (v + 1) * he[b]);
        }
        I.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
      const g = new Geo();
      g.setAttribute('position', new Attr(new Float32Array(P), 3));
      g.setAttribute('normal', new Attr(new Float32Array(N), 3));
      g.setAttribute('uv', new Attr(new Float32Array(U), 2));
      g.setIndex(I);
      const m = new Mesh(g, mat);
      m.castShadow = true;
      m.receiveShadow = true;
      m.name = 'traversal-test-block';
      c.scene.add(m);
    };
    // The sports ground: find a level, open stretch near (-60, 60).
    const gx = -60;
    const gz = 60;
    const g = c.ground.heightAt(gx, gz);
    box(gx, g + 0.45 - 0.2, gz, 1.5, 0.45 + 0.2, 0.15);
    const px = gx + 12;
    const g2 = c.ground.heightAt(px, gz);
    box(px, g2 + 0.75 - 0.2, gz - 1, 1.5, 0.75 + 0.2, 1.0);
    return {
      wall: { kind: 'vault', x: gx, z: gz + 0.15 + 4.5, dx: 0, dz: -1, top: 0.9 },
      platform: { kind: 'climb', x: px, z: gz + 4.5, dx: 0, dz: -1, top: 1.5 },
    };
  });
  await wait(300);
  console.log('search:', JSON.stringify(found.counts));
  console.log('bench:', JSON.stringify(found.bench));
  console.log('platform:', JSON.stringify(found.platform));

  /**
   * Films one approach: `keys` held (relative to the camera), jump pressed once within `jumpWithin` m of the face
   * (0: never), `view`: 'side' or 'back'. Frames start 1.4 m before the face and run through the landing.
   */
  const film = async (name, spot, keys, view, jumpWithin = 0, frames = 14, every = 90, timeScale = 0.18) => {
    if (!spot) {
      console.log(`  ${name}: no obstacle found`);
      return;
    }
    const facing = Math.atan2(-spot.dx, -spot.dz);
    await page.evaluate(([x, z, f, side]) => {
      const c = window.__campus;
      c.player.teleport(x, c.ground.heightAt(x, z), z, f);
      // Side view: the camera turned 90 degrees left of the way the player goes (who then moves "right").
      c.player.yaw = side ? f + Math.PI / 2 : f;
      c.player.pitch = side ? -0.08 : -0.12;
      c.timeScale = 1;
    }, [spot.x, spot.z, facing, view === 'side']);
    await wait(800);
    await settle();
    const pre = await page.evaluate(() => {
      const c = window.__campus;
      return { state: c.state, mode: c.mode, modal: c.ui.modal, cine: c.cinema.playingShots, cut: !!c.cutscenes?.playing, enabled: c.player.enabled, overlays: [...document.querySelectorAll('.cq-overlay, .cq-dialog, .m-screen, .cq-menu')].map((e) => e.className).slice(0, 5) };
    });
    console.log(`  ${name} before:`, JSON.stringify(pre));
    await page.screenshot({ path: join(outDir, `traversal-${name}-start.png`) });
    await page.evaluate((k) => { window.__campus.timeScale = k; }, timeScale);
    for (const k of keys) await page.keyboard.down(k);
    const files = [];
    let jumped = false;
    let moved = false;
    for (let i = 0; i < 160 && files.length < frames; i += 1) {
      const st = await page.evaluate(([x, z]) => {
        const p = window.__campus.player;
        return { d: 4.5 - Math.hypot(p.position.x - x, p.position.z - z), busy: !!p.traversal?.busy };
      }, [spot.x, spot.z]);
      if (st.busy) moved = true;
      if (jumpWithin > 0 && !jumped && st.d < jumpWithin) {
        await page.keyboard.press('Space');
        jumped = true;
      }
      if (moved || st.d < 1.4) {
        if (process.env.TRACE) {
          const tr = await page.evaluate(() => {
            const p = window.__campus.player;
            const a = p.traversal?.pose(1);
            const b = p.character.bones;
            const v = (o) => o.getWorldPosition(o.position.clone());
            const hl = v(b['hand.L']);
            const hr = v(b['hand.R']);
            const sl = v(b['upperArm.L']);
            const hip = v(b.hips);
            const fmt = (n) => n.toFixed(2);
            // Sideways offsets from the hips, + to the character's left (its heading from renderFacing).
            const rf = p.renderFacing;
            const lx = -Math.cos(rf);
            const lz = Math.sin(rf);
            const left = (o) => fmt((v(o).x - hip.x) * lx + (v(o).z - hip.z) * lz);
            const side = p.traversal.plan?.side;
            return a
              ? `prog ${fmt(p.traversal.progress)} side ${side} wL ${fmt(a.wL)} wR ${fmt(a.wR)} dL ${fmt(hl.distanceTo(a.handL))} dR ${fmt(hr.distanceTo(a.handR))} hip-top ${fmt(hip.y - a.handL.y)} roll ${fmt(a.roll)} swing ${fmt(a.legSwing)} | left of hips: head ${left(b.head)} footL ${left(b['foot.L'])} footR ${left(b['foot.R'])} handL ${left(b['hand.L'])} handR ${left(b['hand.R'])} tgtL ${fmt((a.handL.x - hip.x) * lx + (a.handL.z - hip.z) * lz)} tgtR ${fmt((a.handR.x - hip.x) * lx + (a.handR.z - hip.z) * lz)}`
              : `no move (clips w ${fmt(p.clips?.weight ?? -1)}, hands ${!!p.hands})`;
          });
          console.log(`    ${name} ${files.length}: ${tr}`);
        }
        const f = join(tmp, `${name}-${String(files.length).padStart(2, '0')}.png`);
        await page.screenshot({ path: f });
        files.push(f);
      }
      await wait(every);
    }
    for (const k of keys) await page.keyboard.up(k);
    await page.evaluate(() => { window.__campus.timeScale = 1; });
    const state = await page.evaluate(() => {
      const p = window.__campus.player;
      return { y: p.position.y.toFixed(2), ground: window.__campus.ground.heightAt(p.position.x, p.position.z).toFixed(2) };
    });
    console.log(`  ${name}: move ${moved ? 'seen' : 'NOT seen'}, ${files.length} frames, ended at y ${state.y} (ground ${state.ground})`);
    if (!files.length) return;
    // Contact sheet: 4 across, each frame at half size.
    const w = 480;
    const h = 300;
    const cols = 4;
    const rows = Math.ceil(files.length / cols);
    const tiles = await Promise.all(files.map((f) => sharp(f).resize(w, h).toBuffer()));
    await sharp({ create: { width: w * cols, height: h * rows, channels: 3, background: '#111' } })
      .composite(tiles.map((input, i) => ({ input, left: (i % cols) * w, top: Math.floor(i / cols) * h })))
      .png()
      .toFile(join(outDir, `traversal-${name}.png`));
    console.log(`  test-results/traversal-${name}.png`);
  };

  await film('vault-side', built.wall, ['ShiftLeft', 'KeyD'], 'side');
  await film('vault-back', built.wall, ['ShiftLeft', 'KeyW'], 'back');
  await film('climb-side', built.platform, ['KeyD'], 'side', 0.75, 16, 90, 0.2);
  await film('climb-back', built.platform, ['KeyW'], 'back', 0.75, 16, 90, 0.2);
  await film('vault-real', found.bench, ['ShiftLeft', 'KeyW'], 'back');

  // Body language and dust on the open ground: a sprint that stops dead (side view), and a drop off the platform.
  const sprintStop = async () => {
    const x = -60;
    const z = 75;
    await page.evaluate(([x, z]) => {
      const c = window.__campus;
      c.player.teleport(x, c.ground.heightAt(x, z), z, 0);
      c.player.yaw = Math.PI / 2;
      c.player.pitch = -0.06;
      c.timeScale = 1;
    }, [x, z]);
    await wait(800);
    await settle();
    await page.keyboard.down('ShiftLeft');
    await page.keyboard.down('KeyD');
    await wait(2200);
    await page.evaluate(() => { window.__campus.timeScale = 0.2; });
    await page.keyboard.up('KeyD');
    await page.keyboard.up('ShiftLeft');
    const files = [];
    for (let i = 0; i < 8; i += 1) {
      const f = join(tmp, `stop-${i}.png`);
      const lean = await page.evaluate(() => {
        const p = window.__campus.player;
        return `speed ${p.speed.toFixed(2)} accel ${p.accelFwd.toFixed(1)} chest pitch ${(p.character.bones.chest.getWorldDirection(p.character.bones.chest.position.clone()).y).toFixed(2)}`;
      });
      console.log(`    stop ${i}: ${lean}`);
      await page.screenshot({ path: f });
      files.push(f);
      await wait(120);
    }
    await page.evaluate(() => { window.__campus.timeScale = 1; });
    const tiles = await Promise.all(files.map((f) => sharp(f).extract({ left: 180, top: 120, width: 600, height: 420 }).resize(480, 336).toBuffer()));
    await sharp({ create: { width: 480 * 4, height: 336 * 2, channels: 3, background: '#111' } })
      .composite(tiles.map((input, i) => ({ input, left: (i % 4) * 480, top: Math.floor(i / 4) * 336 })))
      .png()
      .toFile(join(outDir, 'traversal-stop.png'));
    console.log('  test-results/traversal-stop.png');
  };
  await sprintStop();
  // Off the platform's far edge (it stands on the sports ground's dirt): a 1.5 m drop, dust and a jolt.
  await page.evaluate(([x, z]) => {
    const c = window.__campus;
    c.player.teleport(x, c.ground.heightAt(x, z) + 1.55, z - 0.5, Math.PI);
    c.player.yaw = Math.PI + 0.9;
    c.player.pitch = -0.2;
  }, [built.platform.x, built.platform.z - 4.5]);
  await wait(800);
  await settle();
  await page.keyboard.down('ShiftLeft');
  await page.keyboard.down('KeyW');
  const dropFiles = [];
  for (let i = 0; i < 9; i += 1) {
    if (i === 1) await page.evaluate(() => { window.__campus.timeScale = 0.25; });
    const dust = await page.evaluate(() => {
      const c = window.__campus;
      const d = c.scene.getObjectByName('dust');
      if (!d) return 'no dust object';
      const a = d.geometry.attributes.aAlpha.array;
      const sz = d.geometry.attributes.aSize.array;
      let live = 0;
      let max = 0;
      let big = 0;
      for (let i = 0; i < a.length; i += 1) if (a[i] > 0.001) { live += 1; max = Math.max(max, a[i]); big = Math.max(big, sz[i]); }
      const p = c.player;
      return `live ${live} max alpha ${max.toFixed(2)} max size ${big.toFixed(2)} light ${d.material.uniforms.uLight.value.toFixed(2)} scale ${d.material.uniforms.uScale.value.toFixed(0)} drop ${p.lastDrop.toFixed(2)} grounded ${p.grounded} class ${c.ground.classAt(p.position.x, p.position.z)}`;
    });
    console.log(`    drop ${i}: ${dust}`);
    const f = join(tmp, `drop-${i}.png`);
    await page.screenshot({ path: f });
    dropFiles.push(f);
    await wait(110);
  }
  await page.keyboard.up('KeyW');
  await page.keyboard.up('ShiftLeft');
  await page.evaluate(() => { window.__campus.timeScale = 1; });
  const dt2 = await Promise.all(dropFiles.slice(1).map((f) => sharp(f).extract({ left: 120, top: 80, width: 720, height: 480 }).resize(480, 320).toBuffer()));
  await sharp({ create: { width: 480 * 4, height: 320 * 2, channels: 3, background: '#111' } })
    .composite(dt2.map((input, i) => ({ input, left: (i % 4) * 480, top: Math.floor(i / 4) * 320 })))
    .png()
    .toFile(join(outDir, 'traversal-drop.png'));
  console.log('  test-results/traversal-drop.png');
  if (errors.length) console.log('page errors:\n' + errors.join('\n'));
} finally {
  await browser.close();
  await server.close();
  // The single frames stay with KEEP=1 (test-results/traversal-frames/).
  if (!process.env.KEEP) await rm(tmp, { recursive: true, force: true });
}
