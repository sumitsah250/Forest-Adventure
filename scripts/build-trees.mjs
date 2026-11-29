// Builds the campus trees and bushes from the Poly Haven models (CC0) in "props texture and 3d  models/":
// one kit per species family at public/assets/trees/<kit>/ holding
//   <kit>.glb          every tree's three levels of detail (meshes named "<tree>|<level>|<part>"),
//   <kit>.json         heights, crown and trunk radii, and which mesh uses which texture,
//   leaves.jpg + leaves_alpha.png   the leaf-card atlas (rendered from the trees' own leaves),
//   <wood>_{diff,nor,arm}.jpg      the bark textures.
// The work happens in headless Chrome (scripts/build-trees.page.mjs explains the method).
//
//   node --max-old-space-size=6144 scripts/build-trees.mjs            every kit
//   node --max-old-space-size=6144 scripts/build-trees.mjs broadleaf  just these

import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(ROOT, 'props texture and 3d  models');
const OUT = join(ROOT, 'public', 'assets', 'trees');

/**
 * Per level: `perCard` leaf elements per card (so a card shows about that many leaves), card count limits,
 * `twig` the thickness (m, in the source's size) below which wood goes onto the cards, `woodTris` the wood's
 * triangle budget, `err` the simplifier's error cap, `flags` meshoptimizer flags.
 * Per kit: atlas size (4 x 4 tiles), `slots` tiles per level, `orient` how much a card follows its clump's own
 * plane (vs facing out of the crown), `cardNormal` how much its shading normal does.
 */
const KITS = [
  {
    // Broadleaf shade trees: the three island trees share their leaf and branch textures.
    id: 'broadleaf',
    atlas: 2048,
    slots: [8, 4, 4],
    orient: 0.3,
    cardNormal: 0.25,
    woodKeys: [['^island_tree_0\\d_branches$', 'branches'], ['^island_tree_0(\\d)$', 'trunk$1']],
    woodSize: { default: 1024, branches: 512 },
    trees: [
      { id: 'island01', slug: 'island_tree_01', groundCut: 0.07, keepWood: '^island_tree_0\\d$' },
      { id: 'island02', slug: 'island_tree_02', groundCut: 0.07, keepWood: '^island_tree_0\\d$' },
      { id: 'island03', slug: 'island_tree_03', groundCut: 0.07, keepWood: '^island_tree_0\\d$' },
    ],
    lods: [
      { perCard: 55, minCards: 60, maxCards: 1000, twig: 0.025, woodTris: 3600, err: 0.012 },
      { perCard: 260, minCards: 30, maxCards: 260, twig: 0.045, woodTris: 650, err: 0.045, flags: ['Prune'], minPartTris: 80 },
      { perCard: 900, minCards: 16, maxCards: 70, twig: 0.07, woodTris: 180, err: 0.1, flags: ['Permissive', 'Prune'], minPartTris: 60 },
    ],
  },
  {
    // Conifers: young firs (8.8, 7.7 and 5.8 m).
    id: 'fir',
    atlas: 2048,
    slots: [8, 4, 4],
    // Spray planes lie flat: cards that followed them would be edge-on from the side.
    orient: 0.25,
    cardNormal: 0.3,
    woodKeys: [['^fir_sapling_medium_branches$', 'bark']],
    woodSize: { default: 512 },
    trees: [
      { id: 'fir_a', slug: 'fir_sapling_medium', keep: '_a_LOD0', dropMat: 'dead' },
      { id: 'fir_b', slug: 'fir_sapling_medium', keep: '_b_LOD0', dropMat: 'dead' },
      { id: 'fir_c', slug: 'fir_sapling_medium', keep: '_c_LOD0', dropMat: 'dead' },
    ],
    lods: [
      { perCard: 110, minCards: 60, maxCards: 750, twig: 0.012, woodTris: 1800, err: 0.006 },
      { perCard: 400, minCards: 40, maxCards: 220, twig: 0.025, woodTris: 450, err: 0.02, flags: ['Prune'] },
      { perCard: 1200, minCards: 28, maxCards: 70, twig: 0.05, woodTris: 120, err: 0.06, flags: ['Permissive', 'Prune'], minPartTris: 40 },
    ],
  },
  {
    // Searsia burchellii (a South African shrub-tree): the large and medium as small trees, the small as a bush.
    id: 'searsia',
    atlas: 1024,
    slots: [8, 4, 4],
    orient: 0.3,
    cardNormal: 0.25,
    woodSize: { default: 512 },
    trees: [
      { id: 'searsia_l', slug: 'searsia_burchellii', keep: 'large' },
      { id: 'searsia_m', slug: 'searsia_burchellii', keep: 'medium' },
      { id: 'searsia_s', slug: 'searsia_burchellii', keep: 'small' },
    ],
    lods: [
      { perCard: 120, minCards: 40, maxCards: 600, twig: 0.013, woodTris: 1600, err: 0.02 },
      { perCard: 500, minCards: 24, maxCards: 160, twig: 0.022, woodTris: 450, err: 0.045, flags: ['Prune'] },
      { perCard: 1600, minCards: 16, maxCards: 50, twig: 0.035, woodTris: 120, err: 0.08, flags: ['Permissive', 'Prune'], minPartTris: 40 },
    ],
  },
  {
    // Searsia lucida: garden bushes, 1.4 to 2.3 m.
    id: 'lucida',
    atlas: 1024,
    slots: [8, 4, 4],
    orient: 0.3,
    cardNormal: 0.25,
    woodSize: { default: 512 },
    trees: [
      { id: 'lucida_a', slug: 'searsia_lucida', keep: '_a_LOD0' },
      { id: 'lucida_b', slug: 'searsia_lucida', keep: '_b_LOD0' },
      { id: 'lucida_d', slug: 'searsia_lucida', keep: '_d_LOD0' },
    ],
    lods: [
      { perCard: 22, minCards: 40, maxCards: 300, twig: 0.009, woodTris: 1200, err: 0.02 },
      { perCard: 80, minCards: 20, maxCards: 90, twig: 0.015, woodTris: 300, err: 0.045, flags: ['Prune'] },
      { perCard: 240, minCards: 14, maxCards: 30, twig: 0.025, woodTris: 80, err: 0.08, flags: ['Permissive', 'Prune'], minPartTris: 30 },
    ],
  },
];

/** Finds a model's .gltf anywhere in the packs. */
function find(slug) {
  const stack = [SRC];
  while (stack.length) {
    const d = stack.pop();
    for (const e of readdirSync(d)) {
      const p = join(d, e);
      if (!statSync(p).isDirectory()) continue;
      if (e === slug) {
        const g = readdirSync(p).find((f) => f.endsWith('.gltf'));
        if (g) return join(p, g);
      }
      stack.push(p);
    }
  }
  return null;
}

const only = process.argv.slice(2);
const list = KITS.filter((k) => !only.length || only.includes(k.id));
const { createServer } = await import('vite');
// No dependency pre-bundling: three is served straight from node_modules, one copy for every import.
const server = await createServer({
  root: ROOT,
  configFile: false,
  logLevel: 'error',
  optimizeDeps: { noDiscovery: true, include: [] },
  server: { port: 5233, strictPort: false, watch: null, hmr: false },
});
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const { chromium } = await import('playwright-core');
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });

for (const kit of list) {
  const urls = kit.trees.map((t) => {
    const file = find(t.slug);
    if (!file) throw new Error(`${t.slug}: not found in the packs`);
    return `${base}/${relative(ROOT, file).split(/[\\/]/).map(encodeURIComponent).join('/')}`;
  });
  console.log(`${kit.id}`);
  const page = await browser.newPage();
  page.on('console', (m) => {
    if (!/Multiple instances|Failed to load resource/.test(m.text())) console.log(m.text());
  });
  page.on('pageerror', (e) => console.error('page error:', e.message));
  await page.goto(`${base}/package.json`);
  const r = await page.evaluate(async ({ kit, urls }) => (await import('/scripts/build-trees.page.mjs')).buildKit(kit, urls), { kit, urls });
  const dir = join(OUT, kit.id);
  mkdirSync(dir, { recursive: true });
  const glb = Buffer.from(r.glb, 'base64');
  writeFileSync(join(dir, `${kit.id}.glb`), glb);
  let bytes = glb.length;
  for (const [name, data] of Object.entries(r.images)) {
    const buf = Buffer.from(data, 'base64');
    writeFileSync(join(dir, name), buf);
    bytes += buf.length;
  }
  writeFileSync(join(dir, `${kit.id}.json`), `${JSON.stringify(r.meta, null, 1)}\n`);
  for (const [id, t] of Object.entries(r.meta.trees)) {
    console.log(`  ${id.padEnd(10)} ${t.height.toFixed(2)} m, crown r ${t.crownRadius.toFixed(2)}, trunk r ${t.trunkRadius.toFixed(3)}; tris ${t.lods.map((l) => l.tris).join(' / ')}`);
  }
  console.log(`  ${(bytes / 1024 / 1024).toFixed(2)} MB written to ${relative(ROOT, dir)}`);
  await page.close();
}
await browser.close();
await server.close();
