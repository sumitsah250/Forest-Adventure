// Builds Campus Quest's weapons from the Poly Haven models (CC0) in "props texture and 3d  models/":
// public/assets/models/weapons/<id>.glb and a side-on icon <id>.png for the weapon wheel.
//
// Each model is loaded in the local Chrome with three.js, turned into the game's frame and written as GLB:
//  - Guns (+Z toward the muzzle, +Y up, the gun's right side -X, as src/weapons/models.ts): the parts that move
//    (slide, hammer, trigger, magazine, bolt) stay separate nodes, each with its pivot at its node position, and
//    the cartridge (`bullet`) is its own node too (the game takes it out for spent cases and rounds in hand).
//    Variants laid out side by side in the source keep only the parts named.
//  - Melee weapons and the grenade (the T-scale's frame, src/campus/tscale.ts): +Z from the grip (the origin)
//    toward the tip, the blade's width (its edge) along Y and its thickness along X.
// Meshes are simplified with meshoptimizer toward a budget (never past a small shape error) and merged per
// material within a part. Textures go out at 1024 px for guns (seen close when aiming) and 512 px for the rest.
//
//   node scripts/build-weapons.mjs           every weapon
//   node scripts/build-weapons.mjs pistol     just these

import { existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(ROOT, 'props texture and 3d  models');
const OUT = join(ROOT, 'public', 'assets', 'models', 'weapons');

/** Source axis order for the game frame: game x, y, z = source[a[0]] * s[0], ... (a proper rotation). */
const GUN = { axes: [2, 1, 0], sign: [-1, 1, 1] };
/** Melee with the blade's width along source Z (machete, crowbar, hatchet). */
const WIDE_Z = { axes: [0, 2, 1], sign: [-1, 1, 1] };
/** Melee with the width along source X (katana, sledgehammer, bat, grenade). */
const WIDE_X = { axes: [2, 0, 1], sign: [1, 1, 1] };

/**
 * id: source slug, frame, texture size, and parts: name -> [node name pattern, triangle budget]. `move` places a
 * part (source units) before the frame turn: the pistol's magazine sits beside the gun in the source.
 * `grip` (melee): the source Y of the hand, which becomes the origin.
 */
const WEAPONS = {
  pistol: {
    slug: 'service_pistol', frame: GUN, tex: 1024,
    parts: { body: ['^service_pistol_pistol_a$', 2600], slide: ['^service_pistol_slide_a$', 900], hammer: ['^service_pistol_hammer_a$', null], trigger: ['^service_pistol_trigger_a$', null], mag: ['^service_pistol_magazine_loaded$', 700], bullet: ['^service_pistol_bullet$', 160] },
    move: { mag: { t: [-0.013, 0.002, 0], rz: -0.17 } },
  },
  rifle: {
    slug: 'bolt_action_rifle_7_62', frame: GUN, tex: 1024,
    parts: { body: ['^bolt_action_rifle_7_62(_scope|_wrap|_trigger)?$', 5200], bolt: ['^bolt_action_rifle_7_62_bolt_[ab]$', 900], bullet: ['^bolt_action_rifle_7_62_bullet_54mm$', 160] },
  },
  grenade: { slug: 'stick_grenade', frame: WIDE_X, grip: -0.075, tex: 512, parts: { body: ['.', 1600] } },
  bat: { slug: 'baseball_bat', frame: WIDE_X, grip: -0.17, tex: 512, parts: { body: ['.', 1400] } },
  machete: { slug: 'machete', frame: WIDE_Z, grip: -0.11, tex: 512, parts: { body: ['.', 1600] } },
  katana: { slug: 'antique_katana_01', frame: WIDE_X, grip: -0.085, tex: 512, parts: { body: ['.', 2200] } },
  crowbar: { slug: 'crowbar_01', frame: WIDE_Z, grip: -0.2, tex: 512, parts: { body: ['.', 1400] } },
  hatchet: { slug: 'hatchet', frame: WIDE_Z, grip: -0.02, tex: 512, parts: { body: ['.', 2000] } },
  sledgehammer: { slug: 'sledgehammer_01', frame: WIDE_X, grip: -0.6, tex: 512, parts: { body: ['.', 1600] } },
};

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
const list = Object.entries(WEAPONS).filter(([id]) => !only.length || only.includes(id));
mkdirSync(OUT, { recursive: true });
const { createServer } = await import('vite');
const server = await createServer({ root: ROOT, configFile: false, logLevel: 'error', server: { port: 5223, strictPort: false, watch: null, hmr: false } });
await server.listen();
const base = server.resolvedUrls.local[0].replace(/\/$/, '');
const { chromium } = await import('playwright-core');
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=d3d11'] });
const page = await browser.newPage();
await page.goto(`${base}/package.json`);

for (const [id, w] of list) {
  const file = find(w.slug);
  if (!file) {
    console.warn(`skip ${id}: ${w.slug} not found in the packs`);
    continue;
  }
  const url = `${base}/${relative(ROOT, file).split(/[\\/]/).map(encodeURIComponent).join('/')}`;
  const r = await page.evaluate(async ({ url, w }) => {
    const THREE = await import('/node_modules/three/build/three.module.js');
    const { GLTFLoader } = await import('/node_modules/three/examples/jsm/loaders/GLTFLoader.js');
    const { GLTFExporter } = await import('/node_modules/three/examples/jsm/exporters/GLTFExporter.js');
    const { MeshoptSimplifier } = await import('/node_modules/three/examples/jsm/libs/meshopt_simplifier.module.js');
    const { mergeGeometries } = await import('/node_modules/three/examples/jsm/utils/BufferGeometryUtils.js');
    await MeshoptSimplifier.ready;
    const simplify = (g, tris, err) => {
      const pos = g.attributes.position;
      const p = new Float32Array(pos.count * 3);
      for (let k = 0; k < pos.count; k += 1) p.set([pos.getX(k), pos.getY(k), pos.getZ(k)], k * 3);
      const nor = g.attributes.normal;
      const uv = g.attributes.uv;
      const a = new Float32Array(pos.count * 5);
      for (let k = 0; k < pos.count; k += 1) a.set([nor.getX(k), nor.getY(k), nor.getZ(k), uv.getX(k), uv.getY(k)], k * 5);
      const src = new Uint32Array(g.index.array);
      const [idx] = MeshoptSimplifier.simplifyWithAttributes(src, p, 3, a, 5, [0.5, 0.5, 0.5, 1, 1], null, Math.min(src.length, Math.max(3, Math.floor(tris) * 3)), err, []);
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
    // The frame turn as a matrix: game axis i = sign[i] * source axis axes[i].
    const F = new THREE.Matrix4();
    const e = new Array(16).fill(0);
    for (let i = 0; i < 3; i += 1) e[w.frame.axes[i] * 4 + i] = w.frame.sign[i];
    e[15] = 1;
    F.fromArray(e);
    if (Math.abs(F.determinant() - 1) > 1e-6) throw new Error('frame is not a rotation');
    const gltf = await new GLTFLoader().loadAsync(url);
    const scene = gltf.scene;
    scene.updateMatrixWorld(true);
    const out = new THREE.Group();
    out.name = w.slug;
    let before = 0;
    let after = 0;
    for (const [part, [pattern, budget]] of Object.entries(w.parts)) {
      const re = new RegExp(pattern);
      const nodes = [];
      scene.traverse((o) => {
        if (!o.isMesh) return;
        // The node named by the pattern is the mesh or the mesh's parent (multi-material meshes are groups).
        const named = re.test(o.name) ? o : o.parent && re.test(o.parent.name) ? o.parent : null;
        if (named) nodes.push({ mesh: o, node: named });
      });
      if (!nodes.length) throw new Error(`${part}: nothing matches ${pattern}`);
      // A part's own placement (the magazine into the grip), then the turn into the game frame.
      const mv = w.move?.[part];
      const M = new THREE.Matrix4();
      if (mv) M.makeRotationZ(mv.rz ?? 0).setPosition(...mv.t);
      // The pivot: the first node's origin (melee: the grip on the handle).
      const pivot = new THREE.Vector3();
      if (w.grip !== undefined) pivot.set(0, 0, 0);
      else {
        const n0 = nodes[0].node;
        pivot.setFromMatrixPosition(n0.matrixWorld);
        if (mv) pivot.set(0, 0, 0).applyMatrix4(M);
        pivot.applyMatrix4(F);
      }
      const byMat = new Map();
      for (const { mesh, node } of nodes) {
        const g = mesh.geometry.clone();
        if (mv) g.applyMatrix4(new THREE.Matrix4().multiplyMatrices(M, new THREE.Matrix4().copy(node.matrixWorld).invert()).multiply(mesh.matrixWorld));
        else g.applyMatrix4(mesh.matrixWorld);
        if (w.grip !== undefined) g.translate(0, -w.grip, 0);
        g.applyMatrix4(F);
        g.translate(-pivot.x, -pivot.y, -pivot.z);
        for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
        if (!g.attributes.normal) g.computeVertexNormals();
        if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
        g.morphAttributes = {};
        const l = byMat.get(mesh.material) ?? [];
        l.push(g);
        byMat.set(mesh.material, l);
      }
      const total = [...byMat.values()].flat().reduce((s, g) => s + g.index.count / 3, 0);
      before += total;
      const holder = new THREE.Group();
      holder.name = part;
      holder.position.copy(pivot);
      let i = 0;
      for (const [mat, l] of byMat) {
        let g = l.length > 1 ? mergeGeometries(l, false) : l[0];
        const share = (g.index.count / 3) / total;
        if (budget && total > budget) g = simplify(g, budget * share, 0.003);
        after += g.index.count / 3;
        const m = new THREE.Mesh(g, mat);
        m.name = `${part}_${i}`;
        holder.add(m);
        i += 1;
      }
      out.add(holder);
    }
    const box = new THREE.Box3().setFromObject(out);
    // The icon: the right side, tip or muzzle to the right, on a clear background.
    const size = box.getSize(new THREE.Vector3());
    const c = box.getCenter(new THREE.Vector3());
    const canvas = document.createElement('canvas');
    canvas.width = 384;
    canvas.height = 192;
    const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.setClearColor(0x000000, 0);
    const iconScene = new THREE.Scene();
    iconScene.add(out);
    const loose = out.getObjectByName('bullet');
    if (loose) loose.visible = false;
    iconScene.add(new THREE.HemisphereLight('#ffffff', '#5a5f6a', 2.4));
    const key = new THREE.DirectionalLight('#ffffff', 2.6);
    key.position.set(-2, 3, 1);
    iconScene.add(key);
    const span = Math.max(size.z / 2, size.y);
    const cam = new THREE.OrthographicCamera(-span * 1.06, span * 1.06, span * 0.53, -span * 0.53, 0.01, 20);
    cam.position.set(c.x - 5, c.y, c.z);
    cam.up.set(0, 1, 0);
    cam.lookAt(c);
    renderer.render(iconScene, cam);
    const icon = canvas.toDataURL('image/png').split(',')[1];
    iconScene.remove(out);
    if (loose) loose.visible = true;
    const glb = await new GLTFExporter().parseAsync(out, { binary: true, maxTextureSize: w.tex });
    const bytes = new Uint8Array(glb);
    let s = '';
    for (let k = 0; k < bytes.length; k += 0x8000) s += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
    const parts = {};
    for (const p of out.children) {
      const b = new THREE.Box3().setFromObject(p);
      parts[p.name] = { pivot: p.position.toArray().map((v) => +v.toFixed(4)), min: b.min.toArray().map((v) => +v.toFixed(3)), max: b.max.toArray().map((v) => +v.toFixed(3)) };
    }
    return { b64: btoa(s), icon, before: Math.round(before), after: Math.round(after), parts, min: box.min.toArray().map((v) => +v.toFixed(3)), max: box.max.toArray().map((v) => +v.toFixed(3)) };
  }, { url, w });
  const buf = Buffer.from(r.b64, 'base64');
  writeFileSync(join(OUT, `${id}.glb`), buf);
  writeFileSync(join(OUT, `${id}.png`), Buffer.from(r.icon, 'base64'));
  console.log(`${id.padEnd(13)} ${String(r.before).padStart(6)} -> ${String(r.after).padStart(5)} tris, ${(buf.length / 1024).toFixed(0)} KB, bounds ${r.min.join(',')} .. ${r.max.join(',')}`);
  for (const [n, p] of Object.entries(r.parts)) console.log(`    ${n.padEnd(8)} pivot ${p.pivot.join(',')}  ${p.min.join(',')} .. ${p.max.join(',')}`);
}
await browser.close();
await server.close();
