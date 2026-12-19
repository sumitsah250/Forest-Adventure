// Builds Sumit's character (public/assets/models/player/sumit_character.glb) from the glTF export of the Sumit
// Character Blender project (art-source/sumit-character/sumit_expressions.glb, not committed): an MPFB2 body with his
// face from photos, short hair, T-shirt and jeans, sneakers and a navy hooded sweat jacket on a Mixamo-compatible rig
// (66 bones: fingers, and spring bones in the hood and the hem), and 23 face shape keys with ARKit names on the head,
// mirrored where they reach the lashes, teeth and tongue.
//
//   node scripts/build-sumit-model.mjs [--source <file.glb>]
//
// The export's hair (the MakeHuman short02 mesh: the strand hair the renders show cannot go into glTF) comes with a
// 4 px placeholder texture; its real one is art-source/sumit-character/hair_short02.png, the 2048 px colour + alpha
// image the project's earlier exports (sumit_college.glb) carried for the same mesh and UVs (written at 1024 px).
//
// The 2026-12-19 export's body skin lost its body shape: its export script baked the shape keys' values into the new
// Basis, and the body-shape keys read as 0 there, so the skin is the unshaped MPFB body (the head 8 to 15 cm low,
// inside the hood, the eyes, teeth and hair floating above it) while the clothes, hair, eyes and teeth kept the shaped
// positions. While art-source/sumit-character/sumit_college.glb (the 2026-12-12 export, correctly shaped) is there,
// the skin's rest shape, and the eyes' and lashes' that fit it, are taken from it: the same vertices in the same
// order, the same UVs and skin weights (checked). The expressions are offsets, so they are kept from the new export:
// shaped body + offsets is what Blender shows. Remove that file once the export is fixed.
//
// In the local Chrome / Edge (playwright-core), with three.js:
// - bakes every mesh in its rest pose to world space (metres, Y up, facing +Z), the shape keys with it;
// - folds the 66 bones onto the game's 22 (src/character/humanoid.ts BONE_NAMES): fingers into the hand, the
//   hood's spring bones into the chest, the hem's into the hips, Spine1 into the spine;
// - keeps every mesh, material, texture and shape key (materials made plain MeshStandardMaterial: the export's
//   KHR_materials_specular would make each a MeshPhysicalMaterial, a heavier shader, for a sheen too slight to see);
// - splits the body skin in two: the face (every vertex a shape key moves, and each triangle touching one) keeps
//   the shape keys, the rest of the body has none, so the file carries 23 copies of the face, not of the body;
// - writes one .glb, a single 22-bone skin; the parts with shape keys stay their own meshes.
// src/character/playerModel.ts straightens and re-binds it at load time, and keeps the shape-key meshes apart
// (merged, every vertex would carry every key); src/character/face.ts makes the expressions from them.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, extname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const argSource = process.argv.indexOf('--source');
const SRC = argSource > 0 ? process.argv[argSource + 1] : join(root, 'art-source', 'sumit-character', 'sumit_expressions.glb');
const HAIR = join(dirname(SRC), 'hair_short02.png');
const SHAPED = join(dirname(SRC), 'sumit_college.glb');
const OUT = join(root, 'public', 'assets', 'models', 'player', 'sumit_character.glb');

for (const f of [SRC, HAIR]) {
  if (!existsSync(f)) {
    console.error(`missing ${f}`);
    process.exit(1);
  }
}

const TYPES = { '.js': 'text/javascript', '.html': 'text/html', '.png': 'image/png' };
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath, headless: true });
const page = await browser.newPage();
page.on('console', (m) => console.log('[page]', m.text()));
page.on('pageerror', (e) => console.error('[page error]', e));

const HTML = `<!doctype html><html><head>
<script type="importmap">{"imports":{"three":"/nm/three/build/three.module.js","three/addons/":"/nm/three/examples/jsm/"}}</script>
</head><body></body></html>`;

await page.route('http://conv.local/**', async (route) => {
  const p = decodeURIComponent(new URL(route.request().url()).pathname);
  if (p === '/') return route.fulfill({ body: HTML, contentType: 'text/html' });
  let file = null;
  if (p.startsWith('/nm/')) file = join(root, 'node_modules', p.slice(4));
  else if (p === '/source.glb') file = SRC;
  else if (p === '/hair.png') file = HAIR;
  else if (p === '/shaped.glb') file = SHAPED;
  if (!file || !existsSync(file)) return route.fulfill({ status: 404, body: 'not found' });
  return route.fulfill({ body: readFileSync(file), contentType: TYPES[extname(file).toLowerCase()] ?? 'application/octet-stream' });
});
await page.goto('http://conv.local/');

const result = await page.evaluate(async (useShaped) => {
  const THREE = await import('three');
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');

  // ---------------------------------------------------------------- game rig
  const PARENT = {
    root: null, hips: 'root', spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck',
    'shoulder.L': 'chest', 'upperArm.L': 'shoulder.L', 'foreArm.L': 'upperArm.L', 'hand.L': 'foreArm.L',
    'shoulder.R': 'chest', 'upperArm.R': 'shoulder.R', 'foreArm.R': 'upperArm.R', 'hand.R': 'foreArm.R',
    'thigh.L': 'hips', 'shin.L': 'thigh.L', 'foot.L': 'shin.L', 'toe.L': 'foot.L',
    'thigh.R': 'hips', 'shin.R': 'thigh.R', 'foot.R': 'shin.R', 'toe.R': 'foot.R',
  };
  const NAMES = Object.keys(PARENT);
  const BI = Object.fromEntries(NAMES.map((n, i) => [n, i]));
  /** GLTFLoader drops ':' from node names ("mixamorig:Hips" arrives as "mixamorigHips"): compare letters and digits. */
  const key = (n) => n.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
  // Source bone -> game bone. The first source bone listed for a game bone is the joint it sits on (so the spine
  // joint is Spine, and Spine1 only gives it its weights). Mixamo's Left is the character's left, as the game's L.
  // Chest is Spine2: 60% of the way from hips to neck, where the game's own rig has it (57%).
  const MAP = [
    ['mixamorig:Hips', 'hips'], ['mixamorig:Spine', 'spine'], ['mixamorig:Spine1', 'spine'], ['mixamorig:Spine2', 'chest'],
    ['mixamorig:Neck', 'neck'], ['mixamorig:Head', 'head'],
  ];
  for (const [side, s] of [['Left', 'L'], ['Right', 'R']]) {
    MAP.push(
      [`mixamorig:${side}Shoulder`, `shoulder.${s}`], [`mixamorig:${side}Arm`, `upperArm.${s}`], [`mixamorig:${side}ForeArm`, `foreArm.${s}`], [`mixamorig:${side}Hand`, `hand.${s}`],
      [`mixamorig:${side}UpLeg`, `thigh.${s}`], [`mixamorig:${side}Leg`, `shin.${s}`], [`mixamorig:${side}Foot`, `foot.${s}`], [`mixamorig:${side}ToeBase`, `toe.${s}`],
    );
  }
  const GAME_OF = new Map(MAP.map(([src, g]) => [key(src), g]));
  const JOINT_OF = {};
  for (const [src, g] of MAP) JOINT_OF[g] ??= key(src);
  /** A source bone's game bone: its own, or (fingers, spring bones) its nearest mapped ancestor's. */
  function gameOf(b) {
    for (let o = b; o; o = o.parent) {
      const g = GAME_OF.get(key(o.name));
      if (g) return g;
    }
    throw new Error('bone with no game bone above it: ' + b.name);
  }

  // ---------------------------------------------------------------- source
  const gltf = await new GLTFLoader().loadAsync('/source.glb');
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const meshes = [];
  scene.traverse((o) => {
    if (o.isSkinnedMesh) meshes.push(o);
  });
  if (!meshes.length) throw new Error('no skinned meshes in the source');
  // The correctly shaped skin, eyes and lashes (see the header), by material name.
  const shaped = new Map();
  if (useShaped) {
    const ref = (await new GLTFLoader().loadAsync('/shaped.glb')).scene;
    ref.updateMatrixWorld(true);
    ref.traverse((o) => {
      if (o.isSkinnedMesh && ['Human.body', 'Human.low-poly', 'Human.eyelashes01'].includes(o.material.name)) shaped.set(o.material.name, o);
    });
  }

  const jointPos = {};
  scene.traverse((o) => {
    if (!o.isBone) return;
    for (const [g, k] of Object.entries(JOINT_OF)) if (k === key(o.name)) jointPos[g] = new THREE.Vector3().setFromMatrixPosition(o.matrixWorld);
  });
  jointPos.root = new THREE.Vector3(0, 0, 0);
  for (const n of NAMES) if (!jointPos[n]) throw new Error('no joint for ' + n);
  console.log('hips', jointPos.hips.toArray().map((v) => v.toFixed(3)).join(','), 'head', jointPos.head.toArray().map((v) => v.toFixed(3)).join(','), 'thigh.L x', jointPos['thigh.L'].x.toFixed(3));

  // ---------------------------------------------------------------- materials
  /** Source material -> the name the game knows it by (playerModel.ts leaves eyes, lashes, teeth and tongue out at a distance). */
  const MAT_NAMES = {
    'Human.body': 'Skin', 'Human.elvs_hooded_sweat_jacket1': 'Hoodie', 'Human.eyelashes01': 'Eyelashes', 'Human.low-poly': 'Eyes',
    'Human.male_casualsuit06': 'Clothes', 'Human.shoes05': 'Sneakers', 'Human.short02.001': 'Hair', 'Human.teeth_base': 'Teeth', 'Human.tongue01': 'Tongue',
  };
  // At 1024 px (the source is 2048): the hair is about 500 px across in the closest shot, so one texel a pixel.
  const hairImg = (await new THREE.TextureLoader().loadAsync('/hair.png')).image;
  const hairCanvas = document.createElement('canvas');
  hairCanvas.width = hairCanvas.height = 1024;
  const hc = hairCanvas.getContext('2d');
  hc.imageSmoothingQuality = 'high';
  hc.drawImage(hairImg, 0, 0, 1024, 1024);
  const hairTex = new THREE.CanvasTexture(hairCanvas);
  hairTex.flipY = false;
  hairTex.colorSpace = THREE.SRGBColorSpace;
  hairTex.wrapS = hairTex.wrapT = THREE.RepeatWrapping;
  hairTex.userData.mimeType = 'image/png';
  const matCache = new Map();
  function material(src) {
    if (matCache.has(src)) return matCache.get(src);
    const name = MAT_NAMES[src.name];
    if (!name) throw new Error('no name for material ' + src.name);
    const m = new THREE.MeshStandardMaterial({ name });
    for (const k of ['color', 'emissive']) m[k].copy(src[k]);
    for (const k of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap']) m[k] = src[k] ?? null;
    for (const k of ['roughness', 'metalness', 'emissiveIntensity', 'aoMapIntensity', 'opacity', 'alphaTest', 'transparent', 'side', 'depthWrite']) m[k] = src[k];
    m.normalScale.copy(src.normalScale);
    if (name === 'Hair' && (m.map?.image?.width ?? 0) <= 16) m.map = hairTex;
    // Cards with alpha (lashes, hair) as cut-outs: blended, they would sort against each other every frame.
    if (src.transparent && src.map) {
      m.transparent = false;
      m.depthWrite = true;
      m.alphaTest = Math.max(0.5, src.alphaTest || 0);
    }
    const maps = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap'].filter((k) => m[k]).map((k) => `${k} ${m[k].image?.width}x${m[k].image?.height}`);
    console.log(`material ${src.name} -> ${name} (${src.type}) color #${m.color.getHexString()} rough ${m.roughness.toFixed(2)} metal ${m.metalness.toFixed(2)} alphaTest ${m.alphaTest} transparent ${src.transparent} side ${m.side} | ${maps.join(', ')}`);
    matCache.set(src, m);
    return m;
  }

  // ---------------------------------------------------------------- bake
  /** One mesh in its rest pose, world space: positions, normals, uvs, game skin (4 bones), shape keys (relative). */
  function bake(mesh) {
    const g = mesh.geometry;
    const P = g.attributes.position;
    const N = g.attributes.normal;
    const UV = g.attributes.uv;
    const SI = g.attributes.skinIndex;
    const SW = g.attributes.skinWeight;
    const sk = mesh.skeleton;
    const boneM = sk.bones.map((b, i) => new THREE.Matrix4().multiplyMatrices(b.matrixWorld, sk.boneInverses[i]));
    const gameIdx = sk.bones.map((b) => BI[gameOf(b)]);
    const names = Object.entries(mesh.morphTargetDictionary ?? {}).sort((a, b) => a[1] - b[1]).map(([n]) => n);
    const mp = g.morphAttributes.position ?? [];
    const mn = g.morphAttributes.normal ?? [];
    if (mp.length && !g.morphTargetsRelative) throw new Error('absolute shape keys in ' + mesh.name);
    const n = P.count;
    const out = {
      n, names,
      P: new Float32Array(n * 3), N: new Float32Array(n * 3), U: new Float32Array(n * 2), J: new Uint16Array(n * 4), W: new Float32Array(n * 4),
      DP: names.map(() => new Float32Array(n * 3)), DN: names.map(() => new Float32Array(n * 3)),
      index: g.index ? Array.from(g.index.array) : Array.from({ length: n }, (_, i) => i),
    };
    const M = new THREE.Matrix4();
    const tmp = new THREE.Matrix4();
    const m3 = new THREE.Matrix3();
    const nm = new THREE.Matrix3();
    const v = new THREE.Vector3();
    const nv = new THREE.Vector3();
    const d = new THREE.Vector3();
    const dn = new THREE.Vector3();
    for (let i = 0; i < n; i += 1) {
      M.elements.fill(0);
      const w = new Map();
      for (let k = 0; k < 4; k += 1) {
        const wi = SW.getComponent(i, k);
        if (wi <= 0) continue;
        const bi = SI.getComponent(i, k);
        tmp.copy(boneM[bi]).multiplyScalar(wi);
        for (let e = 0; e < 16; e += 1) M.elements[e] += tmp.elements[e];
        w.set(gameIdx[bi], (w.get(gameIdx[bi]) ?? 0) + wi);
      }
      M.multiply(mesh.bindMatrix);
      m3.setFromMatrix4(M);
      nm.getNormalMatrix(M);
      v.fromBufferAttribute(P, i).applyMatrix4(M);
      out.P.set([v.x, v.y, v.z], i * 3);
      nv.fromBufferAttribute(N, i);
      const base = nv.clone().applyMatrix3(nm).normalize();
      out.N.set([base.x, base.y, base.z], i * 3);
      if (UV) out.U.set([UV.getX(i), UV.getY(i)], i * 2);
      const top = [...w.entries()].sort((a, b) => b[1] - a[1]).slice(0, 4);
      const sum = top.reduce((s, [, x]) => s + x, 0) || 1;
      top.forEach(([b, x], k) => {
        out.J[i * 4 + k] = b;
        out.W[i * 4 + k] = x / sum;
      });
      for (let t = 0; t < names.length; t += 1) {
        d.fromBufferAttribute(mp[t], i).applyMatrix3(m3);
        out.DP[t].set([d.x, d.y, d.z], i * 3);
        if (mn[t]) {
          dn.fromBufferAttribute(mn[t], i).add(nv).applyMatrix3(nm).normalize().sub(base);
          out.DN[t].set([dn.x, dn.y, dn.z], i * 3);
        }
      }
    }
    out.hasNormals = mn.length === names.length && names.length > 0;
    return out;
  }

  /** A sub-mesh of a baked mesh: the given triangles, their vertices renumbered; shape keys kept or dropped. */
  function geometryOf(b, tris, keys) {
    const remap = new Int32Array(b.n).fill(-1);
    const used = [];
    const idx = [];
    for (const t of tris) {
      for (let k = 0; k < 3; k += 1) {
        const o = b.index[t * 3 + k];
        if (remap[o] < 0) {
          remap[o] = used.length;
          used.push(o);
        }
        idx.push(remap[o]);
      }
    }
    const pick = (src, size, Type = Float32Array) => {
      const a = new Type(used.length * size);
      used.forEach((o, i) => a.set(src.subarray(o * size, o * size + size), i * size));
      return a;
    };
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pick(b.P, 3), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(pick(b.N, 3), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(pick(b.U, 2), 2));
    g.setAttribute('skinIndex', new THREE.BufferAttribute(pick(b.J, 4, Uint16Array), 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(pick(b.W, 4), 4));
    g.setIndex(used.length > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
    if (keys && b.names.length) {
      g.morphTargetsRelative = true;
      g.morphAttributes.position = b.names.map((name, t) => {
        const a = new THREE.BufferAttribute(pick(b.DP[t], 3), 3);
        a.name = name;
        return a;
      });
      if (b.hasNormals) {
        g.morphAttributes.normal = b.names.map((name, t) => {
          const a = new THREE.BufferAttribute(pick(b.DN[t], 3), 3);
          a.name = name;
          return a;
        });
      }
    }
    return g;
  }

  // ---------------------------------------------------------------- build
  const out = new THREE.Group();
  out.name = 'Sumit';
  const bones = {};
  for (const n of NAMES) {
    bones[n] = new THREE.Bone();
    bones[n].name = n;
  }
  for (const n of NAMES) {
    const p = PARENT[n];
    if (p) {
      bones[n].position.copy(jointPos[n]).sub(jointPos[p]);
      bones[p].add(bones[n]);
    } else bones[n].position.copy(jointPos[n]);
  }
  out.add(bones.root);
  out.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton(NAMES.map((n) => bones[n]));

  const parts = [];
  for (const mesh of meshes) {
    const b = bake(mesh);
    const ref = shaped.get(mesh.material.name);
    if (ref) {
      const r = bake(ref);
      const uvA = mesh.geometry.attributes.uv.array;
      const uvB = ref.geometry.attributes.uv.array;
      let same = r.n === b.n && uvA.length === uvB.length;
      for (let i = 0; same && i < uvA.length; i += 1) if (Math.abs(uvA[i] - uvB[i]) > 1e-5) same = false;
      for (let i = 0; same && i < b.J.length; i += 1) if (b.J[i] !== r.J[i] || Math.abs(b.W[i] - r.W[i]) > 0.02) same = false;
      if (!same) throw new Error('the shaped export does not match the source vertex for vertex: ' + mesh.material.name);
      let moved = 0;
      for (let i = 0; i < b.n; i += 1) moved = Math.max(moved, Math.hypot(b.P[i * 3] - r.P[i * 3], b.P[i * 3 + 1] - r.P[i * 3 + 1], b.P[i * 3 + 2] - r.P[i * 3 + 2]));
      b.P = r.P;
      b.N = r.N;
      console.log(`rest shape of ${mesh.material.name} from the shaped export (moved up to ${(moved * 100).toFixed(1)} cm)`);
    }
    const mat = material(Array.isArray(mesh.material) ? mesh.material[0] : mesh.material);
    const all = Array.from({ length: b.index.length / 3 }, (_, t) => t);
    if (!b.names.length) {
      parts.push({ name: mat.name, g: geometryOf(b, all, false), mat });
      continue;
    }
    if (mat.name !== 'Skin') {
      // Lashes, teeth, tongue: small, and their keys reach most of them.
      parts.push({ name: mat.name, g: geometryOf(b, all, true), mat });
      continue;
    }
    // The body skin: the face keeps the keys, the rest goes without.
    const moved = new Uint8Array(b.n);
    for (let i = 0; i < b.n; i += 1) {
      for (let t = 0; t < b.names.length && !moved[i]; t += 1) {
        const dp = Math.hypot(b.DP[t][i * 3], b.DP[t][i * 3 + 1], b.DP[t][i * 3 + 2]);
        const dn = Math.hypot(b.DN[t][i * 3], b.DN[t][i * 3 + 1], b.DN[t][i * 3 + 2]);
        if (dp > 1e-5 || dn > 1e-3) moved[i] = 1;
      }
    }
    const face = [];
    const rest = [];
    for (const t of all) (moved[b.index[t * 3]] || moved[b.index[t * 3 + 1]] || moved[b.index[t * 3 + 2]] ? face : rest).push(t);
    parts.push({ name: 'Face', g: geometryOf(b, face, true), mat });
    parts.push({ name: 'Body', g: geometryOf(b, rest, false), mat });
  }

  let tris = 0;
  let keyBytes = 0;
  for (const p of parts) {
    const sm = new THREE.SkinnedMesh(p.g, p.mat);
    sm.name = p.name;
    sm.bind(skeleton, new THREE.Matrix4());
    out.add(sm);
    const keys = p.g.morphAttributes.position?.map((a) => a.name) ?? [];
    for (const list of Object.values(p.g.morphAttributes)) for (const a of list) keyBytes += a.array.byteLength;
    tris += p.g.index.count / 3;
    console.log(`part ${p.name}: ${p.g.attributes.position.count} verts, ${p.g.index.count / 3} tris, material ${p.mat.name}, ${keys.length} keys${keys.length ? ' (' + keys.join(' ') + ')' : ''}${p.g.morphAttributes.normal ? ' +normals' : ''}`);
  }
  console.log(`total ${tris} tris; shape keys ${(keyBytes / 1048576).toFixed(2)} MB`);
  const box = new THREE.Box3();
  for (const p of parts) {
    p.g.computeBoundingBox();
    box.union(p.g.boundingBox);
  }
  console.log('bounds', box.min.toArray().map((x) => x.toFixed(2)).join(','), '->', box.max.toArray().map((x) => x.toFixed(2)).join(','));

  const glb = await new GLTFExporter().parseAsync(out, { binary: true });
  const bytes = new Uint8Array(glb);
  let str = '';
  for (let i = 0; i < bytes.length; i += 0x8000) str += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(str);
}, existsSync(SHAPED));

writeFileSync(OUT, Buffer.from(result, 'base64'));
console.log(`wrote ${OUT} (${(Buffer.byteLength(result, 'base64') / 1048576).toFixed(2)} MB)`);
await browser.close();
