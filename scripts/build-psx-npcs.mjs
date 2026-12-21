// Builds the campus crowd's bodies (public/assets/models/npc/psx/<name>.glb) from the low-poly character pack in
// art-source/Characters_psx_1.2 (not committed):
//
//   node scripts/build-psx-npcs.mjs [name ...] [--preview]
//
// The pack: 130 people (and some monsters), each one FBX of about 500-1100 polygons on a Mixamo skeleton (33-65 bones,
// fingers on some) with one 512 px texture (Textures/<name>.png). Only the ones in ROSTER are built; their ids in the
// game are 'psx-' + the name in lower case with dashes (src/character/humanoid.ts PSX_MODELS lists the same ones).
//
// In Node (scripts/fbx-lib.mjs, scripts/fbx-mesh.mjs): reads the rigged FBX, bakes the mesh in its bind pose to metres
// (Y up), turns it to face +Z (the toes say which way it faces), stands it on y = 0 over the origin, and folds the
// Mixamo bones onto the game's 22 (src/character/humanoid.ts BONE_NAMES): fingers into the hand, Spine1 into the
// spine, HeadTop_End into the head, Toe_End into the toe.
// Then in the local Chrome / Edge (playwright-core), with three.js: one .glb per character, a single 22-bone skin and
// one material (the texture as a JPEG), the same layout as the other NPC bodies (scripts/build-npc-models.mjs).
// src/character/playerModel.ts straightens and re-binds it at load time.
// --preview also writes art-source/.npc-preview/psx-sheet.png: every built model front-on, then mid-step (thigh,
// shin and arms turned) to judge the skin weights.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { parseFbx } from './fbx-lib.mjs';
import { readCharacter } from './fbx-mesh.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const PACK = join(root, 'art-source', 'Characters_psx_1.2', 'Characters_psx_02');
const OUT = join(root, 'public', 'assets', 'models', 'npc', 'psx');
const PREVIEW = join(root, 'art-source', '.npc-preview');

/**
 * Who is built, by the pack's file name (Models/Rig/<folder>/Character_<name>.fbx). Keep in step with
 * src/character/humanoid.ts PSX_MODELS.
 */
const ROSTER = {
  // Students, men: shirts, polos, T-shirts and a sweater or two over jeans and trousers.
  Male: ['01', '02', '05', '06', '08', '10', '16', 'Male_38', 'Male_41', 'Male_45', 'Male_46', 'Male_54',
    // The guards: navy uniform shirts and trousers.
    '17_Police', '18_Police',
    // The workshops' mechanics: work jackets, cargo trousers, a denim jacket, a towel over a shoulder.
    'Male_33', 'Male_34', 'Male_42', 'Male_43', 'Male_44', 'Male_52', 'Male_57'],
  // Students, women: sweaters, shirts over tops, T-shirts, jeans and cargo trousers.
  Female: ['35_Female', '36_Female', '40_Female', '44_Female', '45_Female', '47_Female', '50_Female', '52_Female',
    'Female_10', 'Female_11', 'Female_12', 'Female_16'],
};

// ------------------------------------------------------------------ game rig

const PARENT = {
  root: null, hips: 'root', spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck',
  'shoulder.L': 'chest', 'upperArm.L': 'shoulder.L', 'foreArm.L': 'upperArm.L', 'hand.L': 'foreArm.L',
  'shoulder.R': 'chest', 'upperArm.R': 'shoulder.R', 'foreArm.R': 'upperArm.R', 'hand.R': 'foreArm.R',
  'thigh.L': 'hips', 'shin.L': 'thigh.L', 'foot.L': 'shin.L', 'toe.L': 'foot.L',
  'thigh.R': 'hips', 'shin.R': 'thigh.R', 'foot.R': 'shin.R', 'toe.R': 'foot.R',
};
const NAMES = Object.keys(PARENT);
const BI = Object.fromEntries(NAMES.map((n, i) => [n, i]));

/** Game bone -> the Mixamo bone whose joint it sits on (every other Mixamo bone goes to its nearest mapped ancestor). */
const MIXAMO_JOINT = {
  hips: 'Hips', spine: 'Spine', chest: 'Spine2', neck: 'Neck', head: 'Head',
  'shoulder.L': 'LeftShoulder', 'upperArm.L': 'LeftArm', 'foreArm.L': 'LeftForeArm', 'hand.L': 'LeftHand',
  'shoulder.R': 'RightShoulder', 'upperArm.R': 'RightArm', 'foreArm.R': 'RightForeArm', 'hand.R': 'RightHand',
  'thigh.L': 'LeftUpLeg', 'shin.L': 'LeftLeg', 'foot.L': 'LeftFoot', 'toe.L': 'LeftToeBase',
  'thigh.R': 'RightUpLeg', 'shin.R': 'RightLeg', 'foot.R': 'RightFoot', 'toe.R': 'RightToeBase',
};

/** "mixamorig:LeftArm" -> "LeftArm". */
const bare = (n) => n.replace(/^.*:/, '');

/** The pack name -> the game's model id and the output file name. */
const idOf = (name) => 'psx-' + name.toLowerCase().replace(/_/g, '-');
const fileOf = (name) => name.toLowerCase().replace(/_/g, '-') + '.glb';

// ------------------------------------------------------------------ one character, in Node

function prepare(folder, name) {
  const fbxFile = join(PACK, 'Models', 'Rig', folder, `Character_${name}.fbx`);
  const ch = readCharacter(parseFbx(readFileSync(fbxFile)));
  if (ch.meshes.length !== 1) throw new Error(`${name}: expected one mesh, found ${ch.meshes.length}`);
  const m = ch.meshes[0];
  if (!m.skin) throw new Error(`${name}: the mesh is not skinned`);
  const zUp = ch.up === 'z';
  const conv = (x, y, z) => (zUp ? [x * ch.unit, z * ch.unit, -y * ch.unit] : [x * ch.unit, y * ch.unit, z * ch.unit]);

  const byBare = {};
  for (const [full, b] of Object.entries(ch.bones)) byBare[bare(full)] = { ...b, full };
  const jointOf = (g) => {
    const b = byBare[MIXAMO_JOINT[g]];
    if (!b) throw new Error(`${name}: no bone ${MIXAMO_JOINT[g]}`);
    return conv(b.bind[12], b.bind[13], b.bind[14]);
  };
  const raw = {};
  for (const g of NAMES) if (g !== 'root') raw[g] = jointOf(g);

  // Facing: the toes point forward. Turn about Y so they point +Z, then stand it over the origin on y = 0.
  let fx = 0, fz = 0;
  for (const s of ['L', 'R']) {
    fx += raw[`toe.${s}`][0] - raw[`foot.${s}`][0];
    fz += raw[`toe.${s}`][2] - raw[`foot.${s}`][2];
  }
  const a = -Math.atan2(fx, fz);
  const ca = Math.cos(a), sa = Math.sin(a);
  const turn = ([x, y, z]) => [x * ca + z * sa, y, -x * sa + z * ca];

  // Vertices: one per (control point, UV, normal) corner combination; triangles fanned from the polygons.
  const n = m.poly.length;
  const key = new Map();
  const verts = [];
  const corner = new Int32Array(n);
  for (let i = 0; i < n; i += 1) {
    const u = m.uv ? Math.round(m.uv[i * 2] * 1e5) + ',' + Math.round(m.uv[i * 2 + 1] * 1e5) : '';
    const nr = m.normals ? [0, 1, 2].map((k) => Math.round(m.normals[i * 3 + k] * 1e3)).join(',') : '';
    const k = `${m.poly[i]}|${u}|${nr}`;
    let v = key.get(k);
    if (v === undefined) {
      v = verts.length;
      key.set(k, v);
      verts.push(i);
    }
    corner[i] = v;
  }
  const nv = verts.length;
  const pos = new Float32Array(nv * 3);
  const nor = new Float32Array(nv * 3);
  const uv = new Float32Array(nv * 2);
  verts.forEach((i, v) => {
    const c = m.poly[i];
    const p = turn(conv(m.cp[c * 3], m.cp[c * 3 + 1], m.cp[c * 3 + 2]));
    pos.set(p, v * 3);
    if (m.normals) {
      // Normals turn like positions but are not scaled.
      const q = zUp ? [m.normals[i * 3], m.normals[i * 3 + 2], -m.normals[i * 3 + 1]] : [m.normals[i * 3], m.normals[i * 3 + 1], m.normals[i * 3 + 2]];
      nor.set(turn(q), v * 3);
    }
    if (m.uv) {
      uv[v * 2] = m.uv[i * 2];
      // glTF / three.js flipY=false textures: v measured from the top.
      uv[v * 2 + 1] = 1 - m.uv[i * 2 + 1];
    }
  });
  const tris = [];
  let start = 0;
  for (let i = 0; i < n; i += 1) {
    if (m.polyEnd[i]) {
      for (let k = start + 1; k < i; k += 1) tris.push(corner[start], corner[k], corner[k + 1]);
      start = i + 1;
    }
  }

  // Joints in the same frame; then everything moved so the hips are over the origin and the soles on y = 0.
  const joints = {};
  for (const g of NAMES) joints[g] = g === 'root' ? [0, 0, 0] : turn(raw[g]);
  let minY = Infinity;
  for (let v = 0; v < nv; v += 1) minY = Math.min(minY, pos[v * 3 + 1]);
  const [hx, , hz] = joints.hips;
  for (let v = 0; v < nv; v += 1) {
    pos[v * 3] -= hx;
    pos[v * 3 + 1] -= minY;
    pos[v * 3 + 2] -= hz;
  }
  for (const g of NAMES) if (g !== 'root') joints[g] = [joints[g][0] - hx, joints[g][1] - minY, joints[g][2] - hz];
  // The game's left is +X when facing +Z.
  if (joints['thigh.L'][0] <= joints['thigh.R'][0]) throw new Error(`${name}: left and right are swapped after turning`);

  // Skin: every Mixamo bone's weight to its game bone (its own joint, or its nearest mapped ancestor), top four.
  const bySrc = {};
  for (const [g, s] of Object.entries(MIXAMO_JOINT)) bySrc[s] = g;
  const gameBone = (full) => {
    for (let q = full; q; q = ch.bones[q]?.parent) if (bySrc[bare(q)]) return bySrc[bare(q)];
    return 'hips';
  };
  const jw = new Uint16Array(nv * 4);
  const ww = new Float32Array(nv * 4);
  verts.forEach((i, v) => {
    const w = {};
    for (const [b, x] of m.skin[m.poly[i]] ?? []) {
      const gb = BI[gameBone(b)];
      w[gb] = (w[gb] ?? 0) + x;
    }
    const top4 = Object.entries(w).sort((p, q) => q[1] - p[1]).slice(0, 4);
    const sum = top4.reduce((s, [, x]) => s + x, 0);
    if (!top4.length || !sum) {
      jw[v * 4] = BI.hips;
      ww[v * 4] = 1;
      return;
    }
    top4.forEach(([j, x], k) => {
      jw[v * 4 + k] = Number(j);
      ww[v * 4 + k] = x / sum;
    });
  });

  const height = Math.max(...Array.from({ length: nv }, (_, v) => pos[v * 3 + 1]));
  return { joints, pos, nor, uv, joints4: jw, weights: ww, index: Uint32Array.from(tris), height, texture: join(PACK, 'Textures', `Character_${name}.png`) };
}

// ------------------------------------------------------------------ main

const args = process.argv.slice(2);
const preview = args.includes('--preview');
const only = args.filter((a) => !a.startsWith('--'));
const todo = Object.entries(ROSTER).flatMap(([folder, names]) => names.map((name) => ({ folder, name }))).filter((c) => !only.length || only.includes(c.name));
if (!todo.length) throw new Error('nothing to build: ' + only.join(' '));
if (!existsSync(PACK)) throw new Error('missing ' + PACK);
mkdirSync(OUT, { recursive: true });

const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage();
page.on('console', (msg) => console.log('  [page]', msg.text()));
page.on('pageerror', (e) => console.error('  [page error]', e));
let current = null;
const HTML = `<!doctype html><html><head>
<script type="importmap">{"imports":{"three":"/nm/three/build/three.module.js","three/addons/":"/nm/three/examples/jsm/"}}</script>
</head><body style="margin:0"></body></html>`;
await page.route('http://psx.local/**', async (route) => {
  const p = decodeURIComponent(new URL(route.request().url()).pathname);
  if (p === '/') return route.fulfill({ body: HTML, contentType: 'text/html' });
  if (p === '/manifest') return route.fulfill({ body: JSON.stringify(current.manifest), contentType: 'application/json' });
  if (p === '/bin') return route.fulfill({ body: current.bin, contentType: 'application/octet-stream' });
  if (p === '/tex') return route.fulfill({ body: readFileSync(current.texture), contentType: 'image/png' });
  if (p.startsWith('/glb/')) {
    const f = join(OUT, p.slice(5));
    if (existsSync(f)) return route.fulfill({ body: readFileSync(f), contentType: 'model/gltf-binary' });
  }
  if (p.startsWith('/nm/')) {
    const f = join(root, 'node_modules', p.slice(4));
    if (existsSync(f)) return route.fulfill({ body: readFileSync(f), contentType: 'text/javascript' });
  }
  return route.fulfill({ status: 404, body: 'not found' });
});
await page.goto('http://psx.local/');

const built = [];
for (const { folder, name } of todo) {
  const g = prepare(folder, name);
  const blobs = [];
  let offset = 0;
  const put = (arr) => {
    const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
    const at = offset;
    blobs.push(b);
    offset += b.length;
    const pad = (4 - (offset % 4)) % 4;
    if (pad) {
      blobs.push(Buffer.alloc(pad));
      offset += pad;
    }
    return [at, arr.length];
  };
  const manifest = {
    id: idOf(name), joints: g.joints,
    pos: put(g.pos), nor: put(g.nor), uv: put(g.uv), skinIndex: put(g.joints4), skinWeight: put(g.weights), index: put(g.index),
  };
  current = { manifest, bin: Buffer.concat(blobs), texture: g.texture };
  const glb = Buffer.from(await page.evaluate(buildInPage), 'base64');
  const out = join(OUT, fileOf(name));
  writeFileSync(out, glb);
  built.push(fileOf(name));
  console.log(`${idOf(name).padEnd(20)} ${String(g.index.length / 3).padStart(5)} tris  ${g.height.toFixed(2)} m  ${(glb.length / 1024).toFixed(0)} KB`);
}

if (preview) {
  mkdirSync(PREVIEW, { recursive: true });
  const png = Buffer.from(await page.evaluate(previewInPage, built), 'base64');
  writeFileSync(join(PREVIEW, 'psx-sheet.png'), png);
  console.log('preview: ' + join(PREVIEW, 'psx-sheet.png'));
}
await browser.close();

// ------------------------------------------------------------------ in the page

async function buildInPage() {
  const THREE = await import('three');
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  const m = await (await fetch('/manifest')).json();
  const bin = await (await fetch('/bin')).arrayBuffer();
  const view = (T, [at, n]) => new T(bin, at, n).slice();

  // The texture as a JPEG: the pack's PNGs carry an alpha channel that is only the empty space between UV islands.
  const bmp = await createImageBitmap(await (await fetch('/tex')).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  const c = document.createElement('canvas');
  c.width = bmp.width;
  c.height = bmp.height;
  const g2 = c.getContext('2d');
  g2.fillStyle = '#000';
  g2.fillRect(0, 0, c.width, c.height);
  g2.drawImage(bmp, 0, 0);
  const map = new THREE.CanvasTexture(c);
  map.flipY = false;
  map.colorSpace = THREE.SRGBColorSpace;
  map.userData.mimeType = 'image/jpeg';
  // Single-layer clothes (open coats, sleeves) show their inside.
  const mat = new THREE.MeshStandardMaterial({ name: m.id, map, roughness: 0.85, metalness: 0, side: THREE.DoubleSide });

  const out = new THREE.Group();
  out.name = 'npc-' + m.id;
  const PARENT = {
    root: null, hips: 'root', spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck',
    'shoulder.L': 'chest', 'upperArm.L': 'shoulder.L', 'foreArm.L': 'upperArm.L', 'hand.L': 'foreArm.L',
    'shoulder.R': 'chest', 'upperArm.R': 'shoulder.R', 'foreArm.R': 'upperArm.R', 'hand.R': 'foreArm.R',
    'thigh.L': 'hips', 'shin.L': 'thigh.L', 'foot.L': 'shin.L', 'toe.L': 'foot.L',
    'thigh.R': 'hips', 'shin.R': 'thigh.R', 'foot.R': 'shin.R', 'toe.R': 'foot.R',
  };
  const NAMES = Object.keys(PARENT);
  const bones = {};
  for (const n of NAMES) {
    bones[n] = new THREE.Bone();
    bones[n].name = n;
  }
  for (const n of NAMES) {
    const p = PARENT[n];
    const j = new THREE.Vector3(...m.joints[n]);
    if (p) {
      bones[n].position.copy(j).sub(new THREE.Vector3(...m.joints[p]));
      bones[p].add(bones[n]);
    } else bones[n].position.copy(j);
  }
  out.add(bones.root);
  out.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(NAMES.map((n) => bones[n]));
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(view(Float32Array, m.pos), 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(view(Float32Array, m.nor), 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(view(Float32Array, m.uv), 2));
  geo.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(view(Uint16Array, m.skinIndex), 4));
  geo.setAttribute('skinWeight', new THREE.BufferAttribute(view(Float32Array, m.skinWeight), 4));
  geo.setIndex(new THREE.BufferAttribute(view(Uint32Array, m.index), 1));
  const sm = new THREE.SkinnedMesh(geo, mat);
  sm.name = m.id;
  sm.bind(skeleton, new THREE.Matrix4());
  out.add(sm);
  const glb = await new GLTFExporter().parseAsync(out, { binary: true });
  const bytes = new Uint8Array(glb);
  let str = '';
  for (let i = 0; i < bytes.length; i += 0x8000) str += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(str);
}

/** Every built model twice: front-on in the bind pose, and three-quarter mid-step (limbs turned on the skin). */
async function previewInPage(files) {
  const THREE = await import('three');
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const W = 140, H = 260, COLS = 12;
  const cells = files.length * 2;
  const rows = Math.ceil(cells / COLS);
  const canvas = document.createElement('canvas');
  canvas.width = W * COLS;
  canvas.height = H * rows;
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, preserveDrawingBuffer: true });
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.setScissorTest(true);
  renderer.setClearColor('#3a3f47');
  const out = document.createElement('canvas');
  out.width = canvas.width;
  out.height = canvas.height;
  const g2 = out.getContext('2d');
  const loader = new GLTFLoader();
  let cell = 0;
  for (const f of files) {
    const gltf = await loader.loadAsync('/glb/' + f);
    for (const pose of [0, 1]) {
      const scene = new THREE.Scene();
      scene.add(new THREE.HemisphereLight('#ffffff', '#666666', 2.0));
      const dl = new THREE.DirectionalLight('#ffffff', 1.5);
      dl.position.set(1, 3, 3);
      scene.add(dl);
      const obj = pose ? (await loader.loadAsync('/glb/' + f)).scene : gltf.scene;
      // Ground line at y = 0.
      const ground = new THREE.Mesh(new THREE.PlaneGeometry(1.2, 1.2), new THREE.MeshBasicMaterial({ color: '#2a2d33' }));
      ground.rotation.x = -Math.PI / 2;
      scene.add(ground);
      scene.add(obj);
      if (pose) {
        const b = (n) => obj.getObjectByName(n.replace('.', ''));
        b('thigh.L')?.rotateX(-0.6);
        b('shin.L')?.rotateX(0.8);
        b('thigh.R')?.rotateX(0.35);
        b('upperArm.L')?.rotateX(0.5);
        b('upperArm.R')?.rotateZ(-0.9);
        b('foreArm.R')?.rotateX(-1.2);
        b('head')?.rotateY(0.5);
        b('chest')?.rotateY(0.25);
      }
      obj.updateMatrixWorld(true);
      const cam = new THREE.PerspectiveCamera(24, W / H, 0.05, 50);
      const yaw = pose ? 0.7 : 0;
      cam.position.set(Math.sin(yaw) * 5, 0.95, Math.cos(yaw) * 5);
      cam.lookAt(0, 0.86, 0);
      const x = (cell % COLS) * W, y = Math.floor(cell / COLS) * H;
      renderer.setViewport(x, canvas.height - y - H, W, H);
      renderer.setScissor(x, canvas.height - y - H, W, H);
      renderer.render(scene, cam);
      renderer.getContext().finish();
      g2.drawImage(canvas, x, y, W, H, x, y, W, H);
      g2.fillStyle = '#fff';
      g2.font = '11px sans-serif';
      if (!pose) g2.fillText(f.replace('.glb', ''), x + 3, y + 12);
      cell += 1;
    }
  }
  return out.toDataURL('image/png').split(',')[1];
}
