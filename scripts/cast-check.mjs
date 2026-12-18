// Where story 2's people stand: every place any of them is put (their usual post, each mission's talk and quiz
// spots, where a `run` step sends them), resolved by the game itself and with the person really put there. Fails when
// someone stands on something (a statue, a fountain, a bench: more than 25 cm over the ground and not on a building's
// steps), inside a building, or within a metre of someone else in the same mission. Photographs each one in place:
// test-results/cast-<n>.png, a contact sheet to look at.
//
//   node scripts/cast-check.mjs [--story 3] [--show]
//
// Starts its own Vite server (port 5197, no hot reload). About two minutes.

import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = 5197;
const story = process.argv.includes('--story') ? Number(process.argv[process.argv.indexOf('--story') + 1]) : 2;
const outDir = join(root, 'test-results');
await mkdir(outDir, { recursive: true });
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));
const server = await createServer({ root, configFile: join(root, 'vite.config.ts'), server: { port, strictPort: true, hmr: false, watch: null }, logLevel: 'warn' });
await server.listen();
const browser = await chromium.launch({ executablePath, headless: !process.argv.includes('--show'), args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
let failed = false;

try {
  const page = await browser.newPage({ viewport: { width: 960, height: 600 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.addInitScript((story) => {
    if (!localStorage.getItem('campus-blackout-profile-v1')) localStorage.setItem('campus-blackout-profile-v1', JSON.stringify({ version: 1, storyVersion: story, name: 'Cast Check', roll: 'PAS000TST000' }));
  }, story);
  await page.goto(`http://localhost:${port}/campus.html?story=${story}&debug=1&test&quality=low`, { waitUntil: 'commit', timeout: 240000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 240000 });
  await page.waitForSelector('.m-mi', { timeout: 60000 });
  await page.evaluate(() => window.__debug.jump(0));
  await page.waitForTimeout(3000);
  // Every place a person is put, each resolved and measured with them standing there.
  const guardPosts = [];
  const spots = await page.evaluate(async () => {
    const S = await import('/src/campus/story.ts');
    const G = await import('/src/campus/geo.ts');
    const c = window.__campus;
    const m = c.missions;
    if (c.cutscenes.playing) c.cutscenes.skip();
    if (c.ui.modal) c.ui.close();
    const list = [];
    for (const n of S.NPCS) list.push({ id: n.id, where: 'usual post', mission: -1, at: n.at });
    S.MISSIONS.forEach((d, i) => d.steps.forEach((s, k) => {
      if ((s.kind === 'talk' || s.kind === 'quiz') && s.at) list.push({ id: s.npc, where: `M${i + 1} step ${k + 1} (${s.kind})`, mission: i, at: s.at });
      if (s.kind === 'run') list.push({ id: s.npc, where: `M${i + 1} step ${k + 1} (runs to)`, mission: i, at: s.to });
    }));
    const props = G.DATA.points.filter((p) => ['statue', 'fountain', 'flagpole', 'bench', 'lamp'].includes(p.kind));
    const out = [];
    for (const e of list) {
      const n = m.npcs.get(e.id);
      if (!n) continue;
      const s = m.resolve(e.at, e.id);
      const wasHidden = n.p.hidden;
      n.p.hidden = false;
      m.placeNpc(e.id, s);
      await new Promise((r) => setTimeout(r, 60));
      const pos = n.p.pos;
      const lift = pos.y - c.ground.heightAt(pos.x, pos.z);
      const inside = G.buildingContaining(pos.x, pos.z)?.name ?? null;
      let near = null;
      for (const p of props) {
        const d = Math.hypot(p.x - pos.x, p.z - pos.z);
        if (d < 2.5 && (!near || d < near.d)) near = { kind: p.kind, name: p.name ?? '', d: Math.round(d * 100) / 100 };
      }
      out.push({ ...e, x: pos.x, y: pos.y, z: pos.z, facing: n.p.facing, lift: Math.round(lift * 100) / 100, inside, near, wasHidden });
    }
    // The campus's own guards (people.ts: Gate Mama, Hostel Mama), unless the story's Mama stands in for one.
    const W = await import('/src/campus/world.ts');
    const guards = W.GUARD_POSTS.filter((g) => !S.GUARD_POSTS_TAKEN.includes(g.id)).map((g) => ({ name: g.name, x: g.x, z: g.z, facing: g.facing }));
    return { out, guards };
  }).then((r) => {
    guardPosts.push(...r.guards);
    return r.out;
  });

  // Who stands where in each mission: the usual posts, then that mission's own spots.
  const missions = Math.max(...spots.map((s) => s.mission)) + 1;
  const crowd = [];
  for (let i = 0; i < Math.max(missions, 10); i += 1) {
    const at = new Map();
    for (const s of spots) if (s.mission === -1) at.set(s.id, s);
    for (const s of spots) if (s.mission === i && s.where.includes('talk')) at.set(s.id, s);
    const here = [...at.values()];
    // A campus guard right beside a character reads as two of the same guard.
    for (const s of here) {
      for (const g of guardPosts) {
        const d = Math.hypot(s.x - g.x, s.z - g.z);
        if (d < 2.5) crowd.push(`M${i + 1}: ${s.id} (${s.where}) beside the campus's ${g.name}, ${d.toFixed(2)} m apart`);
      }
    }
    for (let a = 0; a < here.length; a += 1) {
      for (let b = a + 1; b < here.length; b += 1) {
        const d = Math.hypot(here[a].x - here[b].x, here[a].z - here[b].z);
        if (d < 1) crowd.push(`M${i + 1}: ${here[a].id} (${here[a].where}) and ${here[b].id} (${here[b].where}) ${d.toFixed(2)} m apart`);
      }
    }
  }
  const crowded = [...new Set(crowd)];

  console.log(`${spots.length} places people are put in story ${story}:`);
  for (const s of spots) {
    const bad = [];
    // On something: lifted off the ground, unless it is a building's steps (beside a building, nothing built nearby).
    if (s.lift > 0.25 && s.near) bad.push(`on the ${s.near.kind} ${s.near.name} (${s.lift} m up, ${s.near.d} m from it)`);
    else if (s.lift > 0.6) bad.push(`${s.lift} m above the ground`);
    // Inside a building only where the story means it (`inside`: so many metres in through a walk-in hall's door).
    if (s.inside && !s.at.inside) bad.push(`inside ${s.inside}`);
    if (bad.length) failed = true;
    console.log(`  ${bad.length ? 'FAIL' : 'ok  '} ${s.id.padEnd(9)} ${s.where.padEnd(22)} (${s.x.toFixed(1)}, ${s.z.toFixed(1)}) lift ${s.lift.toFixed(2)}${s.near ? `, ${s.near.d} m from ${s.near.kind} ${s.near.name}` : ''}${bad.length ? `  << ${bad.join('; ')}` : ''}`);
  }
  if (crowded.length) {
    failed = true;
    console.log(`Too close together:\n  ${crowded.join('\n  ')}`);
  } else console.log('  ok   nobody within a metre of anyone else in the same mission');

  // Photographs: each person put back at each spot, a camera four metres in front of them; then the campus's guards.
  const shots = [...spots, ...guardPosts.map((g) => ({ id: g.name, guard: true, where: 'campus guard', x: g.x, z: g.z, facing: g.facing }))];
  const per = 12;
  for (let start = 0, sheet = 1; start < shots.length; start += per, sheet += 1) {
    const url = await page.evaluate(async ({ group }) => {
      const c = window.__campus;
      const m = c.missions;
      /** A campus guard (people.ts) is not one of the story's people: found by where they stand. */
      const guard = (s) => c.people.find((p) => Math.hypot(p.pos.x - s.x, p.pos.z - s.z) < 0.6);
      const W = 320;
      const H = 200;
      const cols = 4;
      const cv = document.createElement('canvas');
      cv.width = W * cols;
      cv.height = H * Math.ceil(group.length / cols);
      const g = cv.getContext('2d');
      const gl = c.renderer.getContext();
      for (let k = 0; k < group.length; k += 1) {
        const s = group[k];
        const n = s.guard ? { p: guard(s) } : m.npcs.get(s.id);
        if (!n.p) continue;
        if (!s.guard) m.placeNpc(s.id, { x: s.x, z: s.z, facing: s.facing });
        await new Promise((r) => setTimeout(r, 80));
        const p = n.p.pos;
        const cam = c.camera.clone();
        cam.fov = 50;
        cam.aspect = c.renderer.domElement.width / c.renderer.domElement.height;
        cam.updateProjectionMatrix();
        cam.position.set(p.x + Math.sin(s.facing) * 4 + Math.cos(s.facing) * 1.2, p.y + 1.9, p.z + Math.cos(s.facing) * 4 - Math.sin(s.facing) * 1.2);
        cam.lookAt(p.x, p.y + 1.0, p.z);
        cam.updateMatrixWorld();
        // People far from the game's camera are not drawn: pose this one for the photo's camera.
        n.p.update(0.016, cam.position, null);
        c.renderer.render(c.scene, cam);
        gl.finish();
        g.drawImage(c.renderer.domElement, (k % cols) * W, Math.floor(k / cols) * H, W, H);
        g.fillStyle = 'rgba(0,0,0,0.6)';
        g.fillRect((k % cols) * W, Math.floor(k / cols) * H, W, 22);
        g.fillStyle = '#fff';
        g.font = '13px sans-serif';
        g.fillText(`${s.id} · ${s.where}`, (k % cols) * W + 6, Math.floor(k / cols) * H + 15);
        await new Promise((r) => setTimeout(r, 30));
      }
      return cv.toDataURL('image/png');
    }, { group: shots.slice(start, start + per) });
    const file = join(outDir, `cast-${sheet}.png`);
    await writeFile(file, Buffer.from(url.split(',')[1], 'base64'));
    console.log(`  ${file}`);
  }
  if (errors.length) {
    failed = true;
    console.log(`Page errors: ${errors.slice(0, 3).join(' | ')}`);
  }
} finally {
  await browser.close();
  await server.close();
}
console.log(failed ? 'FAILED' : 'passed');
if (failed) process.exitCode = 1;
