// Fist fights filmed in the real game (src/campus/brawl.ts): on the open sports ground the player throws the combo at
// a student, floors one with a heavy blow (the fall into the ragdoll and the get-up), a student fights back, two
// students fight each other while a crowd gathers, and the player is knocked down. The game runs slowed down; the
// frames, from a test camera beside the fight, go into contact sheets at test-results/brawl-<label>-<shot>.png.
//
//   node scripts/brawl-check.mjs [label] [shot ...]     (shots: combo, knockdown, fightback, npcs, playerdown)
//
// Starts its own Vite server (port 5232, no hot reload). Prints what each fighter plays, frame by frame.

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
const port = 5232;
const outDir = join(root, 'test-results');
const tmp = join(outDir, `brawl-frames-${label}`);
await mkdir(tmp, { recursive: true });
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));

const server = await createServer({ root, configFile: join(root, 'vite.config.ts'), server: { port, strictPort: true, hmr: false, watch: null }, logLevel: 'warn' });
await server.listen();
const browser = await chromium.launch({ executablePath, headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--window-size=1100,700'] });
const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' || m.text().startsWith('[clips]') || m.text().startsWith('[fight]')) console.log(`[${m.type()}] ${m.text()}`); });
const wait = (ms) => page.waitForTimeout(ms);

/** Renders from a test camera looking at (x, z) from `deg` round from +z, `dist` out, as a PNG data URL. */
const frame = (x, z, deg, dist) => page.evaluate(([x, z, deg, dist]) => {
  const c = window.__campus;
  window.__brawlCam ??= new c.camera.constructor(40, 960 / 600, 0.1, 500);
  const cam = window.__brawlCam;
  const a = (deg * Math.PI) / 180;
  const y = c.ground.heightAt(x, z);
  cam.position.set(x + Math.sin(a) * dist, y + 1.35, z + Math.cos(a) * dist);
  cam.lookAt(x, y + 0.85, z);
  cam.updateMatrixWorld();
  c.player.character.root.visible = true;
  const far = c.landscape?.group;
  if (far) far.visible = false;
  // Anyone standing where the camera is (a watcher) is left out of this one render.
  const hid = c.people.filter((p) => p.rig.root.visible && Math.hypot(p.drawnPos.x - cam.position.x, p.drawnPos.z - cam.position.z) < 1.6);
  for (const p of hid) p.rig.root.visible = false;
  c.renderer.render(c.scene, cam);
  for (const p of hid) p.rig.root.visible = true;
  if (far) far.visible = true;
  return c.renderer.domElement.toDataURL('image/png');
}, [x, z, deg, dist]);

/** What every fighter (and the player) is playing now. */
const status = () => page.evaluate(() => {
  const c = window.__campus;
  const b = c.brawl;
  const pl = b.pf.layer;
  const parts = [`player ${pl?.name ?? '-'}@${(pl?.time ?? 0).toFixed(2)} hp ${b.playerHealth.toFixed(0)}${b.pf.down ? ' DOWN' : ''} weapon ${c.weaponId}`];
  for (const [p, f] of b.npcs) {
    const L = p.clips();
    parts.push(`${p.rig.outfit.model}: ${L?.name ?? '-'}@${(L?.time ?? 0).toFixed(2)} hp ${f.health.toFixed(0)} bal ${f.balance.toFixed(0)}${p.down ? ' DOWN' : ''}`);
  }
  parts.push(`kalki ${c.kartDamage.toFixed(2)}`);
  parts.push(`voices ${b.host.voices.ready ? 'on' : 'off'}${b.pf.ko ? ` KO ${b.pf.ko.t.toFixed(1)}/${b.pf.ko.out.toFixed(1)}${b.pf.ko.rd ? ' limp' : ''}` : ''}${b.pf.hurtT > 0 ? ` hurt ${b.pf.hurtT.toFixed(0)}` : ''}`);
  if (b.contacts.length) parts.push(`contact ${(b.contacts.reduce((a, x) => a + x, 0) / b.contacts.length * 100).toFixed(0)}cm (last ${(b.contacts[b.contacts.length - 1] * 100).toFixed(0)})`);
  parts.push(`steps [${[...b.npcs.keys()].map((p) => p.legLayer?.name ?? '-').join(' ')}]`);
  parts.push(`watchers ${b.watchers.size} [${[...b.watchers.keys()].slice(0, 5).map((q) => q.clips()?.name ?? '-').join(' ')}]`);
  return parts.join(' | ');
});

const SHOTS = ['combo', 'knockdown', 'fightback', 'npcs', 'crowd', 'playerdown', 'swings', 'blast', 'kalki'];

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
  await page.evaluate(() => window.__campus.equip('unarmed'));
  await page.evaluate(() => window.__campus.brawl.preload());
  await page.waitForFunction(() => window.__campus.brawl.ready, null, { timeout: 60000 });
  console.log('fight clips loaded');

  /**
   * Puts the player at (x, z) facing -z and `n` students (crowd bodies, not story characters) in front, each placed
   * `gap` m further on, facing the player; the rest of the ambient students are left where they are (some watch).
   */
  const stage = (n, gap = 1.15) => page.evaluate(([n, gap]) => {
    const c = window.__campus;
    const x = -60;
    const z = 78;
    c.timeScale = 1;
    c.player.teleport(x, c.ground.heightAt(x, z), z, 0);
    c.player.yaw = 0;
    c.player.pitch = -0.1;
    const b = c.brawl;
    for (const p of [...b.npcs.keys()]) b.drop(b.npcs.get(p));
    const picks = c.people.filter((p) => !p.hidden && !p.name && /^psx-(0|1|male|36|40|44|45|47|50|52)/.test(p.rig.outfit.model ?? '') && !/police/.test(p.rig.outfit.model) && !p.seated);
    const out = [];
    for (let i = 0; i < n; i += 1) {
      const p = picks[i * 3 + 1];
      // In front of the player (the player faces -z).
      p.place(x + (i % 2 ? 0.6 : 0), z - gap * (i + 1), 0);
      p.route = null;
      out.push(c.people.indexOf(p));
    }
    // A few more near, to watch.
    for (let i = 0; i < 6; i += 1) {
      const p = picks[20 + i];
      if (!p) break;
      const a = (i / 6) * Math.PI * 2;
      p.place(x + Math.sin(a) * 7, z - 2 + Math.cos(a) * 7, a + Math.PI);
      p.route = null;
    }
    return out;
  }, [n, gap]);

  const sheet = async (name, files) => {
    const crop = { left: 130, top: 40, width: 700, height: 540 };
    const w = 360;
    const h = Math.round((w * crop.height) / crop.width);
    const cols = 4;
    const rows = Math.ceil(files.length / cols);
    const tiles = await Promise.all(files.map(async (file) => sharp(await sharp(file).resize(960, 600, { fit: 'fill' }).toBuffer()).extract(crop).resize(w, h).toBuffer()));
    const out = join(outDir, `brawl-${label}-${name}.png`);
    await sharp({ create: { width: w * cols, height: h * rows, channels: 3, background: '#111' } })
      .composite(tiles.map((input, i) => ({ input, left: (i % cols) * w, top: Math.floor(i / cols) * h })))
      .png()
      .toFile(out);
    console.log(`  ${name}: test-results/brawl-${label}-${name}.png`);
  };

  /** Films `count` frames `every` ms apart (game time slowed to `scale`), running `act(i)` before each. */
  const film = async (name, count, every, scale, cam, act) => {
    await page.evaluate((k) => { window.__campus.timeScale = k; }, scale);
    const files = [];
    for (let i = 0; i < count; i += 1) {
      if (act) await act(i);
      await wait(every);
      const c = await page.evaluate((cam) => {
        const cc = window.__campus;
        const b = cc.brawl;
        // Centred on the fight (or the player).
        let x = cc.player.position.x;
        let z = cc.player.position.z;
        let n = 1;
        if (cam.npcsOnly) { x = 0; z = 0; n = 0; }
        for (const p of b.npcs.keys()) { x += p.drawnPos.x; z += p.drawnPos.z; n += 1; }
        return n ? [x / n, z / n] : [cc.player.position.x, cc.player.position.z];
      }, cam);
      const file = join(tmp, `${name}-${String(i).padStart(2, '0')}.png`);
      await writeFile(file, Buffer.from((await frame(c[0], c[1], cam.deg, cam.dist)).split(',')[1], 'base64'));
      files.push(file);
      console.log(`    ${name} ${String(i).padStart(2)}: ${await status()}`);
    }
    await page.evaluate(() => { window.__campus.timeScale = 1; });
    await sheet(name, files);
  };

  const shots = {
    // Jab, cross, hook, body shot, uppercut on a student.
    combo: async () => {
      await stage(1, 1.1);
      await wait(800);
      await film('combo', 16, 260, 0.3, { deg: 90, dist: 4.6 }, async (i) => {
        if (i % 3 === 0) await page.evaluate(() => window.__campus.brawl.testAttack());
      });
    },
    // A head kick floors a student: the fall, the ragdoll, lying, the get-up.
    knockdown: async () => {
      await stage(1, 1.25);
      await wait(800);
      await page.evaluate(() => window.__campus.brawl.testAttack('headkick'));
      await film('knockdown', 20, 320, 0.45, { deg: 100, dist: 5.2 }, null);
    },
    // A student who fights back: provoked until they do, then they punch the player.
    fightback: async () => {
      const [i] = await stage(1, 1.2);
      await page.evaluate((i) => {
        const c = window.__campus;
        const p = c.people[i];
        c.brawl.tempers.set(p, { story: false, guard: false, female: false, fight: 1, skill: 0.7, aggression: 0.9, health: 100 });
        c.brawl.provoke(p, 'player');
      }, i);
      await film('fightback', 16, 320, 0.4, { deg: 90, dist: 4.8 }, null);
    },
    // Two students fight each other; the people round about gather to watch.
    npcs: async () => {
      const [a, b] = await stage(2, 1.1);
      // (People placed from far off are drawn, and fightable, from their next frame.)
      await wait(400);
      await page.evaluate(([a, b]) => {
        const c = window.__campus;
        const pa = c.people[a];
        const pb = c.people[b];
        for (const p of [pa, pb]) c.brawl.tempers.set(p, { story: false, guard: false, female: false, fight: 1, skill: 0.6, aggression: 0.9, health: 60 });
        c.player.teleport(-66, c.ground.heightAt(-66, 72), 72, 0);
        c.brawl.startFight(pa, pb);
        return { fighters: c.brawl.npcs.size, a: [pa.hidden, pa.directed, pa.rig.root.visible, pa.down, pa.busy], b: [pb.hidden, pb.directed, pb.rig.root.visible, pb.down, pb.busy] };
      }, [a, b]).then((r) => console.log('    npcs start:', JSON.stringify(r)));
      await film('npcs', 20, 420, 0.6, { deg: 60, dist: 6.5, npcsOnly: true }, null);
    },
    // The same from further off: the people round about watching (cheering, clapping, filming, cowering).
    crowd: async () => {
      const [a, b] = await stage(2, 1.1);
      await page.evaluate(([a, b]) => {
        const c = window.__campus;
        const pa = c.people[a];
        const pb = c.people[b];
        for (const p of [pa, pb]) c.brawl.tempers.set(p, { story: false, guard: false, female: false, fight: 1, skill: 0.5, aggression: 0.9, health: 200 });
        c.player.teleport(-50, c.ground.heightAt(-50, 90), 90, 0);
        c.brawl.startFight(pa, pb);
      }, [a, b]);
      await wait(3000);
      await film('crowd', 8, 500, 1, { deg: 200, dist: 12, npcsOnly: true }, null);
    },
    // Melee weapons' swings shown with downloaded clips: the T-scale (one-handed) and the katana (two-handed).
    swings: async () => {
      for (const weapon of ['tscale', 'katana']) {
        await stage(1, 1.3);
        await page.evaluate((w) => window.__campus.equip(w), weapon);
        await wait(600);
        await page.keyboard.press('KeyF');
        await wait(1400);
        await film(`swing-${weapon}`, 16, 200, 0.35, { deg: 90, dist: 4.6 }, async (i) => {
          if (i % 4 === 0) await page.keyboard.press('KeyF');
        });
      }
      await page.evaluate(() => window.__campus.equip('unarmed'));
    },
    // A grenade goes off two metres from the player: thrown, knocked out, up again, hurt.
    blast: async () => {
      await stage(0, 1.2);
      await page.evaluate(() => {
        const c = window.__campus;
        const at = c.player.position.clone();
        at.x += 2;
        c.explode(at, c.ground.heightAt(at.x, at.z));
      });
      await film('blast', 24, 420, 0.7, { deg: 120, dist: 6 }, null);
    },
    // Attacks on Kalki: punches and a kick into its side, the T-scale, then a grenade beside it (damage, smoke, fire, scorch).
    kalki: async () => {
      await stage(0, 1.2);
      await page.evaluate(() => {
        const c = window.__campus;
        c.equip('unarmed');
        const p = c.player.position;
        c.kart.place(p.x, p.z - 1.45, Math.PI / 2, c.ground);
      });
      await wait(800);
      await film('kalki', 24, 380, 0.6, { deg: 70, dist: 5.5 }, async (i) => {
        if (i === 0 || i === 3) await page.evaluate(() => window.__campus.brawl.testAttack('cross'));
        if (i === 6) await page.evaluate(() => window.__campus.brawl.testAttack('kick'));
        if (i === 9) await page.evaluate(() => window.__campus.equip('tscale'));
        if (i === 11 || i === 13) await page.keyboard.press('KeyF');
        if (i === 16) await page.evaluate(() => {
          const c = window.__campus;
          const k = c.kart.position.clone();
          k.x += 2.5;
          c.explode(k, c.ground.heightAt(k.x, k.z));
        });
      });
      await page.evaluate(() => window.__campus.equip('unarmed'));
    },
    // The player beaten: health emptied, the player goes down and gets up; the winner crows.
    playerdown: async () => {
      const [i] = await stage(1, 1.2);
      await page.evaluate((i) => {
        const c = window.__campus;
        const p = c.people[i];
        c.brawl.tempers.set(p, { story: false, guard: false, female: false, fight: 1, skill: 0.9, aggression: 1, health: 100 });
        c.brawl.pf.health = 3;
        c.brawl.pf.sinceHurt = 0;
        c.brawl.provoke(p, 'player');
      }, i);
      await film('playerdown', 24, 420, 0.6, { deg: 80, dist: 4.8 }, null);
    },
  };

  for (const s of SHOTS) if (!only.length || only.includes(s)) await shots[s]();
  if (errors.length) console.log('page errors:\n' + errors.join('\n'));
  else console.log('no page errors');
} finally {
  await browser.close();
  await server.close();
  if (!process.env.KEEP) await rm(tmp, { recursive: true, force: true });
}
