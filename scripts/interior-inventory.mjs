// What is inside the campus: every walk-in building, its rooms (name, furnisher kind, floor, size, doors) and the
// buildings inside the campus that cannot be entered. For planning story scenes in real rooms.
//
//   node scripts/interior-inventory.mjs            → test-results/interior-inventory.json and a summary
//
// Starts its own Vite server (no HMR, no file watching). Run it alone (one headless Chrome at a time).

import { existsSync, readFileSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const port = 5199;
const outDir = join(root, 'test-results');
await mkdir(outDir, { recursive: true });
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));

/** Furnisher kinds that exist (interiors/work.ts, study.ts, living.ts); anything else gets the bare fallback. */
const FURNISHED = new Set(['workshop', 'electricalLab', 'civilLab', 'maker', 'power', 'garage', 'store', 'classroom', 'drawing', 'computerLab', 'scienceLab',
  'electronicsLab', 'seminar', 'conference', 'auditorium', 'office', 'chief', 'counter', 'records', 'library', 'reading', 'canteen', 'firstaid', 'lobby', 'union',
  'dorm', 'warden', 'common', 'mess', 'kitchen', 'washroom', 'toilet', 'living', 'bedroom', 'guard', 'changing', 'shop', 'farm', 'utility']);

const server = await createServer({ root, logLevel: 'error', server: { port, strictPort: true, hmr: false, watch: null } });
await server.listen();
const browser = await chromium.launch({ executablePath, headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
try {
  await page.goto(`http://localhost:${port}/campus.html?test&debug=1&quality=low&story=2`, { timeout: 240000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 300000 });
  const err = await page.evaluate(() => window.__error);
  if (err) throw new Error(err);
  const plans = await page.evaluate(() => {
    const st = window.__campus.world.interiors;
    return st.plans.map((p) => ({
      name: p.name,
      mapped: !!p.b.name,
      use: p.prog.use,
      layout: p.layout,
      levels: p.levels,
      cx: Math.round(p.cx * 10) / 10,
      cz: Math.round(p.cz * 10) / 10,
      rooms: p.rooms.map((r) => {
        const [x, z] = p.F.w((r.rect.u0 + r.rect.u1) / 2, (r.rect.v0 + r.rect.v1) / 2);
        return {
          name: r.spec.name, kind: r.spec.kind, floor: r.floor,
          w: Math.round((r.rect.u1 - r.rect.u0) * 10) / 10, d: Math.round((r.rect.v1 - r.rect.v0) * 10) / 10,
          x: Math.round(x * 10) / 10, z: Math.round(z * 10) / 10, doors: r.doors.length,
        };
      }),
    }));
  });
  // Buildings inside the campus that are not walk-in.
  const data = JSON.parse(readFileSync(join(root, 'src/campus/campusData.json'), 'utf8'));
  const cen = (pts) => pts.reduce(([sx, sz], [x, z]) => [sx + x / pts.length, sz + z / pts.length], [0, 0]);
  const closed = data.buildings.filter((b) => b.inside).filter((b) => {
    const [x, z] = cen(b.pts);
    return !plans.some((p) => Math.hypot(p.cx - x, p.cz - z) < 1.5);
  }).map((b) => ({ name: b.name ?? '(unnamed)', at: cen(b.pts).map((v) => Math.round(v)) }));
  const out = { plans, closed };
  await writeFile(join(outDir, 'interior-inventory.json'), JSON.stringify(out, null, 1));
  const rooms = plans.flatMap((p) => p.rooms.map((r) => ({ ...r, b: p.name })));
  console.log(`walk-in buildings: ${plans.length} (${plans.filter((p) => p.mapped).length} named), rooms: ${rooms.length}`);
  console.log(`inside the campus but not walk-in: ${closed.length}: ${closed.map((c) => `${c.name} [${c.at}]`).join('; ')}`);
  const bare = rooms.filter((r) => !FURNISHED.has(r.kind));
  console.log(`rooms with no furnisher of their own (bare fallback): ${bare.length}: ${[...new Set(bare.map((r) => r.kind))].join(', ')}`);
  const kinds = {};
  for (const r of rooms) kinds[r.kind] = (kinds[r.kind] ?? 0) + 1;
  console.log('rooms by kind:', JSON.stringify(kinds));
  for (const p of plans.filter((q) => q.mapped)) {
    console.log(`\n${p.name} [${p.use}, ${p.layout}, ${p.levels} floor(s)]`);
    for (const r of p.rooms) console.log(`  f${r.floor} ${r.name} (${r.kind}) ${r.w} x ${r.d} m, ${r.doors} door(s) at [${r.x}, ${r.z}]`);
  }
  if (errors.length) console.log('\npage errors:', errors.slice(0, 5));
} finally {
  await browser.close();
  await server.close();
}
