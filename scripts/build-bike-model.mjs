// Builds Sumit's motorbike (public/assets/models/bike/bike.glb) from the RSG bike source in
// art-source/SK_RSG_Bike_Reskin-fbx (FBX + 4K texture sets "Clean" and "Dirty", not committed).
//
//   node scripts/build-bike-model.mjs           the Clean set
//   node scripts/build-bike-model.mjs --dirty   the Dirty set
//
// In the local Chrome / Edge (playwright-core), with three.js:
// - loads the FBX (no skeleton: a body, two wheels pivoted at their axles, the rear shock and a
//   front brake part), scales it to a real bike (0.8: seat ~0.97 m, wheels ~0.7 m, ~2.15 m long);
// - merges the body parts per texture set (Body_01: tank, seat, forks, bars, tyres; Body_02:
//   frame, engine, swingarm) and keeps each wheel as its own node to spin;
// - packs AO, roughness and metalness into one ORM image, turns the normal maps from DirectX to
//   OpenGL (green flipped) and writes 1024 px JPEGs;
// - adds marker nodes for the rider: seat (top of the seat), grip_l / grip_r (handlebar grips),
//   peg_l / peg_r (footpegs), headlight and taillight.
// src/campus/props.ts (Motorbike) puts Sumit on it.

import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const SRC = join(root, 'art-source', 'SK_RSG_Bike_Reskin-fbx');
const FBX = join(SRC, 'SK_RSG_Bike.fbx');
const SET = process.argv.includes('--dirty') ? 'Dirty' : 'Clean';
const TEX = join(SRC, SET);
const OUT = join(root, 'public', 'assets', 'models', 'bike', 'bike.glb');

if (!existsSync(FBX)) {
  console.error(`missing ${FBX}`);
  process.exit(1);
}

const TYPES = { '.js': 'text/javascript', '.png': 'image/png', '.fbx': 'application/octet-stream', '.html': 'text/html' };
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage();
page.on('console', (m) => {
  const t = m.text();
  if (!t.startsWith('THREE.FBXLoader')) console.log('[page]', t);
});
page.on('pageerror', (e) => console.error('[page error]', e));

const HTML = `<!doctype html><html><head>
<script type="importmap">{"imports":{"three":"/nm/three/build/three.module.js","three/addons/":"/nm/three/examples/jsm/"}}</script>
</head><body></body></html>`;

await page.route('http://conv.local/**', async (route) => {
  const p = decodeURIComponent(new URL(route.request().url()).pathname);
  if (p === '/') return route.fulfill({ body: HTML, contentType: 'text/html' });
  let file = null;
  if (p.startsWith('/nm/')) file = join(root, 'node_modules', p.slice(4));
  else if (p === '/fbx') file = FBX;
  else if (p.startsWith('/tex/')) file = join(TEX, p.slice(5));
  if (!file || !existsSync(file)) return route.fulfill({ status: 404, body: 'not found' });
  return route.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream' });
});
await page.goto('http://conv.local/');

const result = await page.evaluate(async (SET) => {
  const THREE = await import('three');
  const { FBXLoader } = await import('three/addons/loaders/FBXLoader.js');
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  const { mergeGeometries, mergeVertices } = await import('three/addons/utils/BufferGeometryUtils.js');
  const SCALE = 0.8;
  const SIZE = 1024;

  // ---------------------------------------------------------------- textures
  const image = (name) => new Promise((res, rej) => {
    const im = new Image();
    im.onload = () => res(im);
    im.onerror = () => rej(new Error('texture ' + name));
    im.src = `/tex/${name}`;
  });
  const pixels = (im) => {
    const c = document.createElement('canvas');
    c.width = c.height = SIZE;
    const g = c.getContext('2d');
    g.drawImage(im, 0, 0, SIZE, SIZE);
    return { c, g, d: g.getImageData(0, 0, SIZE, SIZE) };
  };
  const tex = (canvas, srgb) => {
    const t = new THREE.CanvasTexture(canvas);
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.userData.mimeType = 'image/jpeg';
    return t;
  };
  async function set(n) {
    const base = `SK_RSG_Bike_Body_0${n}_${SET}_`;
    const [bc, nm, r, m, ao] = await Promise.all(['BC', 'N', 'R', 'M', 'AO'].map((k) => image(`${base}${k}.png`)));
    const color = pixels(bc);
    // Normal map: DirectX (green down) to OpenGL.
    const normal = pixels(nm);
    for (let i = 1; i < normal.d.data.length; i += 4) normal.d.data[i] = 255 - normal.d.data[i];
    normal.g.putImageData(normal.d, 0, 0);
    // ORM: occlusion, roughness, metalness.
    const R = pixels(r).d.data, M = pixels(m).d.data, A = pixels(ao).d.data;
    const orm = pixels(r);
    for (let i = 0; i < orm.d.data.length; i += 4) {
      orm.d.data[i] = A[i];
      orm.d.data[i + 1] = R[i];
      orm.d.data[i + 2] = M[i];
      orm.d.data[i + 3] = 255;
    }
    orm.g.putImageData(orm.d, 0, 0);
    const ormTex = tex(orm.c, false);
    return new THREE.MeshStandardMaterial({
      name: `body${n}`,
      map: tex(color.c, true),
      normalMap: tex(normal.c, false),
      roughnessMap: ormTex,
      metalnessMap: ormTex,
      aoMap: ormTex,
      roughness: 1,
      metalness: 1,
    });
  }
  const mats = { 1: await set(1), 2: await set(2) };
  /** Source material name -> texture set. */
  const setOf = (name) => (/body_?2/i.test(name) ? 2 : 1);

  // ---------------------------------------------------------------- geometry
  const buf = await (await fetch('/fbx')).arrayBuffer();
  const mgr = new THREE.LoadingManager();
  mgr.setURLModifier(() => 'data:,');
  const fbx = new FBXLoader(mgr).parse(buf, '');
  fbx.updateMatrixWorld(true);
  const scaleM = new THREE.Matrix4().makeScale(SCALE, SCALE, SCALE);
  /** A mesh split per texture set: [set, geometry] with position, normal, uv. */
  function split(mesh, matrix) {
    let g = mesh.geometry.clone().applyMatrix4(matrix);
    if (g.index) g = g.toNonIndexed();
    for (const k of Object.keys(g.attributes)) if (!['position', 'normal', 'uv'].includes(k)) g.deleteAttribute(k);
    const ml = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const groups = g.groups.length ? g.groups : [{ start: 0, count: g.index ? g.index.count : g.attributes.position.count, materialIndex: 0 }];
    const out = [];
    for (const gr of groups) {
      const s = setOf(ml[gr.materialIndex ?? 0].name);
      // Non-indexed in the FBX loader: slice the triangle range.
      const part = new THREE.BufferGeometry();
      for (const [k, a] of Object.entries(g.attributes)) {
        part.setAttribute(k, new THREE.BufferAttribute(a.array.slice(gr.start * a.itemSize, (gr.start + gr.count) * a.itemSize), a.itemSize));
      }
      // Welded: the FBX loader gives every triangle its own three vertices.
      out.push([s, mergeVertices(part, 1e-5)]);
    }
    return out;
  }
  const scene = new THREE.Group();
  scene.name = 'bike';
  const bodyParts = { 1: [], 2: [] };
  const wheels = [];
  fbx.traverse((o) => {
    if (!o.isMesh) return;
    if (/wheel/i.test(o.name)) {
      wheels.push(o);
      return;
    }
    for (const [s, g] of split(o, new THREE.Matrix4().multiplyMatrices(scaleM, o.matrixWorld))) bodyParts[s].push(g);
  });
  const body = new THREE.Group();
  body.name = 'body';
  scene.add(body);
  let tris = 0;
  for (const s of [1, 2]) {
    if (!bodyParts[s].length) continue;
    const g = mergeGeometries(bodyParts[s], false);
    tris += g.index.count / 3;
    const m = new THREE.Mesh(g, mats[s]);
    m.name = `body_${s}`;
    body.add(m);
  }
  for (const w of wheels) {
    const node = new THREE.Group();
    node.name = /front/i.test(w.name) ? 'wheel_front' : 'wheel_back';
    const at = new THREE.Vector3().setFromMatrixPosition(w.matrixWorld).multiplyScalar(SCALE);
    node.position.copy(at);
    // The wheel's own geometry about its axle (rotation and scale of the source kept).
    const local = new THREE.Matrix4().multiplyMatrices(scaleM, w.matrixWorld).premultiply(new THREE.Matrix4().makeTranslation(-at.x, -at.y, -at.z));
    for (const [s, g] of split(w, local)) {
      tris += g.index.count / 3;
      const m = new THREE.Mesh(g, mats[s]);
      m.name = `${node.name}_${s}`;
      node.add(m);
    }
    scene.add(node);
  }

  // ---------------------------------------------------------------- rider markers
  // From the body's vertices (source metres, before SCALE): the seat top over z -0.3..-0.1, the
  // grips (the bars' outer thirds, highest band), the footpegs (low, wide, mid-bike).
  const pts = [];
  fbx.traverse((o) => {
    if (!o.isMesh || !/bike_01/.test(o.name)) return;
    const p = o.geometry.attributes.position;
    const v = new THREE.Vector3();
    for (let i = 0; i < p.count; i += 1) {
      v.fromBufferAttribute(p, i).applyMatrix4(o.matrixWorld);
      pts.push([v.x, v.y, v.z]);
    }
  });
  const mean = (q) => [0, 1, 2].map((k) => q.reduce((a, p) => a + p[k], 0) / Math.max(1, q.length));
  const seatTop = Math.max(...pts.filter((p) => Math.abs(p[0]) < 0.06 && p[2] > -0.3 && p[2] < -0.1).map((p) => p[1]));
  const markers = {
    seat: [0, seatTop, -0.2],
    grip_l: mean(pts.filter((p) => p[1] > 1.55 && p[0] > 0.33 && p[0] < 0.55)),
    grip_r: mean(pts.filter((p) => p[1] > 1.55 && p[0] < -0.33 && p[0] > -0.55)),
    peg_l: mean(pts.filter((p) => p[1] > 0.3 && p[1] < 0.6 && p[0] > 0.18 && p[2] > -0.5 && p[2] < 0.3)),
  };
  markers.peg_r = [-markers.peg_l[0], markers.peg_l[1], markers.peg_l[2]];
  // Lamps: the front of the headlight (most forward point at its height) and the seat's tail.
  const lamp = pts.filter((p) => p[1] > 1.1 && p[1] < 1.5 && Math.abs(p[0]) < 0.12);
  const front = Math.max(...lamp.map((p) => p[2]));
  markers.headlight = mean(lamp.filter((p) => p[2] > front - 0.02));
  const tail = pts.filter((p) => p[1] > 0.9 && Math.abs(p[0]) < 0.08);
  const back = Math.min(...tail.map((p) => p[2]));
  markers.taillight = mean(tail.filter((p) => p[2] < back + 0.02));
  for (const [name, p] of Object.entries(markers)) {
    const o = new THREE.Object3D();
    o.name = name;
    o.position.set(p[0], p[1], p[2]).multiplyScalar(SCALE);
    scene.add(o);
  }

  const box = new THREE.Box3().setFromObject(scene);
  const glb = await new GLTFExporter().parseAsync(scene, { binary: true, maxTextureSize: SIZE });
  const bytes = new Uint8Array(glb);
  let s = '';
  for (let k = 0; k < bytes.length; k += 0x8000) s += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
  return {
    b64: btoa(s),
    tris: Math.round(tris),
    size: box.getSize(new THREE.Vector3()).toArray().map((v) => +v.toFixed(2)),
    markers: Object.fromEntries(Object.entries(markers).map(([k, p]) => [k, p.map((v) => +(v * SCALE).toFixed(3))])),
    wheels: wheels.map((w) => w.name),
  };
}, SET);

mkdirSync(dirname(OUT), { recursive: true });
const buf = Buffer.from(result.b64, 'base64');
writeFileSync(OUT, buf);
console.log(`bike.glb (${SET}): ${result.tris} tris, ${result.size.join(' x ')} m, ${(buf.length / 1024).toFixed(0)} KB`);
console.log('wheels', result.wheels.join(', '));
console.log('markers', JSON.stringify(result.markers));
await browser.close();
