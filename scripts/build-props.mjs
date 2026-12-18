// Builds the game's copies of the Poly Haven props and models (CC0) in "props texture and 3d  models/":
// one compact GLB per model at public/assets/models/<slug>/<slug>.glb.
//
// Each model is loaded in the local Chrome with three.js, its meshes baked into place and merged per
// material (a handful of draw calls), simplified with meshoptimizer toward a triangle budget where
// the source is heavy (never past a small shape error, so a model can end above its budget), and
// written as GLB with its textures at 512 px.
// Files that hold several variants side by side keep only the parts named, moved to the origin.
//
//   node scripts/build-props.mjs            every model below
//   node scripts/build-props.mjs ceiling_fan just these

import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(ROOT, 'props texture and 3d  models');
const OUT = join(ROOT, 'public', 'assets', 'models');

/**
 * slug: triangle budget (null keeps the source), and options: parts to `keep` (name pattern) moved
 * by `shift`, a `scale`, the simplifier's error cap `err` (share of the mesh size, default 0.004) and the far version's
 * `farErr` (default 0.05).
 */
const MODELS = [
  // The props pack.
  ['SchoolDesk_01', 1600, { farErr: 0.08 }], ['SchoolChair_01', 1600, { err: 0.012, farErr: 0.08 }], ['standing_chalkboard_01', null], ['ceiling_fan', 2400, { farErr: 0.08 }],
  ['wooden_bookshelf_worn', 3000],
  ['drawer_cabinet', 2500], ['old_bed_frame', 3500, { err: 0.01, farErr: 0.08 }], ['industrial_microscope', 4000, { err: 0.008 }], ['retro_multimeter', 1500],
  ['circuit_board', 2000, { err: 0.012 }], ['metal_stool_01', 1200], ['bench_vice_01', null], ['tool_cart', 3000, { err: 0.01 }], ['cement_bag', null],
  ['old_tyre', null], ['clipboard', 800], ['pot_enamel_01', 1200], ['planter_pot_clay', null],
  ['plastic_monobloc_chair_01', null], ['round_wooden_table_01', 2000, { err: 0.008 }],
  ['metal_trash_can', 2500, { err: 0.008, keep: '^metal_trash_can(?!_rust)', shift: [-0.5, 0, 0] }], ['street_lamp_01', 2500],
  ['flood_lights', 4000, { keep: '^flood_lights_standing_double_a', shift: [2, 0, 0] }],
  // From the models library: what a campus has.
  ['WetFloorSign_01', 1000], ['security_camera_01', 1500, { err: 0.012 }], ['water_manhole_cover', 800],
  ['potted_plant_02', 4000, { err: 0.05 }], ['portable_welding_cart', 3000], ['cardboard_box_01', 600],
  // The cafeteria: wooden tables and benches indoors, a steel water jug on the tables, chiya flasks on the counter.
  ['wooden_table_02', null], ['painted_wooden_bench', null], ['metal_jug', 1200, { err: 0.01 }], ['plastic_thermos', 1200, { err: 0.01 }],
  // TCC Park's garden: the little zebra succulent in its white bowl, grown to a garden pot (decision 63).
  ['potted_plant_04', 5000, { scale: 2.5, err: 0.008 }],
  // The go-kart race (race props, loaded only for a race): concrete barriers and oil drums along the course.
  ['concrete_road_barrier', 1600, { err: 0.01 }], ['Barrel_01', 1200],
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
const list = MODELS.filter(([s]) => !only.length || only.includes(s));
const { createServer } = await import('vite');
const server = await createServer({ root: ROOT, configFile: false, logLevel: 'error', server: { port: 5219, strictPort: false, watch: null, hmr: false } });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const { chromium } = await import('playwright-core');
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath: exe, headless: true });
const page = await browser.newPage();
await page.goto(`${base}/package.json`);

for (const [slug, budget, opts] of list) {
  const file = find(slug);
  if (!file) {
    console.warn(`skip ${slug}: not found in the packs`);
    continue;
  }
  const url = `${base}/${relative(ROOT, file).split(/[\\/]/).map(encodeURIComponent).join('/')}`;
  const r = await page.evaluate(async ({ url, budget, opts }) => {
    const THREE = await import('/node_modules/three/build/three.module.js');
    const { GLTFLoader } = await import('/node_modules/three/examples/jsm/loaders/GLTFLoader.js');
    const { GLTFExporter } = await import('/node_modules/three/examples/jsm/exporters/GLTFExporter.js');
    const { MeshoptSimplifier } = await import('/node_modules/three/examples/jsm/libs/meshopt_simplifier.module.js');
    await MeshoptSimplifier.ready;
    // meshoptimizer with an error cap (a share of the mesh's size): it stops short of the budget
    // rather than collapse thin parts (three's SimplifyModifier allows any error, which broke
    // cabinet frames and microscope arms). Far versions may also collapse across texture seams
    // (Permissive) and drop tiny loose bits (Prune).
    const simplify = (g, tris, err, flags) => {
      const pos = g.attributes.position;
      const p = new Float32Array(pos.count * 3);
      for (let k = 0; k < pos.count; k += 1) p.set([pos.getX(k), pos.getY(k), pos.getZ(k)], k * 3);
      const nor = g.attributes.normal;
      const uv = g.attributes.uv;
      const a = new Float32Array(pos.count * 5);
      for (let k = 0; k < pos.count; k += 1) a.set([nor.getX(k), nor.getY(k), nor.getZ(k), uv.getX(k), uv.getY(k)], k * 5);
      const src = new Uint32Array(g.index.array);
      const [idx] = MeshoptSimplifier.simplifyWithAttributes(src, p, 3, a, 5, [0.5, 0.5, 0.5, 1, 1], null, Math.min(src.length, Math.max(3, Math.floor(tris) * 3)), err, flags);
      const [remap, unique] = MeshoptSimplifier.compactMesh(idx);
      const out = new THREE.BufferGeometry();
      for (const name of ['position', 'normal', 'uv']) {
        const at = g.attributes[name];
        const n = new THREE.BufferAttribute(new Float32Array(unique * at.itemSize), at.itemSize);
        for (let k = 0; k < remap.length; k += 1) {
          if (remap[k] === 0xffffffff) continue;
          for (let c = 0; c < at.itemSize; c += 1) n.setComponent(remap[k], c, at.getComponent(k, c));
        }
        out.setAttribute(name, n);
      }
      out.setIndex(new THREE.BufferAttribute(idx, 1));
      return out;
    };
    const { mergeGeometries } = await import('/node_modules/three/examples/jsm/utils/BufferGeometryUtils.js');
    const gltf = await new GLTFLoader().loadAsync(url);
    const scene = gltf.scene;
    scene.updateMatrixWorld(true);
    const keep = opts?.keep ? new RegExp(opts.keep) : null;
    // Every mesh baked into place, grouped by material, with just position, normal and uv.
    const groups = new Map();
    let before = 0;
    scene.traverse((o) => {
      if (!o.isMesh) return;
      if (keep) {
        let n = o;
        let ok = false;
        while (n) {
          if (keep.test(n.name || '')) ok = true;
          n = n.parent;
        }
        if (!ok) return;
      }
      const g = o.geometry.clone();
      g.applyMatrix4(o.matrixWorld);
      if (opts?.shift) g.translate(...opts.shift);
      if (opts?.scale) g.scale(opts.scale, opts.scale, opts.scale);
      for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
      if (!g.attributes.normal) g.computeVertexNormals();
      if (!g.attributes.uv) g.setAttribute('uv', new THREE.BufferAttribute(new Float32Array(g.attributes.position.count * 2), 2));
      if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
      g.morphAttributes = {};
      before += g.index.count / 3;
      const list = groups.get(o.material) ?? [];
      list.push(g);
      groups.set(o.material, list);
    });
    const ratio = budget ? Math.min(1, budget / before) : 1;
    const out = new THREE.Group();
    let after = 0;
    let far = 0;
    let i = 0;
    const lods = [];
    for (const [mat, list] of groups) {
      let g = list.length > 1 ? mergeGeometries(list, false) : list[0];
      if (ratio < 0.98) g = simplify(g, (g.index.count / 3) * ratio, opts?.err ?? 0.004);
      after += g.index.count / 3;
      const m = new THREE.Mesh(g, mat);
      m.name = `part${i}`;
      out.add(m);
      // The light version drawn away from the camera (part<i> again where it can't get much lighter).
      const f = simplify(g, Math.max(24, (g.index.count / 3) * 0.12), opts?.farErr ?? 0.05, ['Permissive', 'Prune']);
      const lighter = f.index.count < g.index.count * 0.6;
      far += (lighter ? f : g).index.count / 3;
      if (lighter) {
        const fm = new THREE.Mesh(f, mat);
        fm.name = `far${i}`;
        lods.push(fm);
      }
      i += 1;
    }
    const box = new THREE.Box3().setFromObject(out);
    for (const fm of lods) out.add(fm);
    const glb = await new GLTFExporter().parseAsync(out, { binary: true, maxTextureSize: 512 });
    const bytes = new Uint8Array(glb);
    let s = '';
    for (let k = 0; k < bytes.length; k += 0x8000) s += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
    return { b64: btoa(s), before: Math.round(before), after: Math.round(after), far: Math.round(far), parts: groups.size, size: box.getSize(new THREE.Vector3()).toArray().map((v) => +v.toFixed(2)) };
  }, { url, budget, opts });
  const dir = join(OUT, slug);
  mkdirSync(dir, { recursive: true });
  const buf = Buffer.from(r.b64, 'base64');
  writeFileSync(join(dir, `${slug}.glb`), buf);
  console.log(`${slug.padEnd(30)} ${String(r.before).padStart(6)} -> ${String(r.after).padStart(5)} tris (far ${String(r.far).padStart(5)}), ${r.parts} parts, ${r.size.join('x')} m, ${(buf.length / 1024).toFixed(0)} KB`);
}
await browser.close();
await server.close();
