// Builds the campus NPC bodies (public/assets/models/npc/<id>.glb) from the five realistic
// characters in art-source/ (not committed: up to 430 MB per FBX, 4K textures):
//
//   node --max-old-space-size=6144 scripts/build-npc-models.mjs [id ...] [--preview]
//
//   woman01     character1/Woman_01.fbx                        one unrigged mesh: crop top, black jacket, cargo trousers
//   amber       character 2/Amber_Blender/Amber.Fbx            Character Creator 4: leather jacket, crop top, jeans, bun
//   matt        character 3/Blender/Blender/Matt.Fbx           Character Creator 4: pale blue shirt, slim jeans
//   megane      character 4/Mégane_Blender/Mégane_Blender.Fbx  Character Creator 4: white top, black trousers, heels
//   character5  charaacter 5/Blender.Fbx                       Character Creator: green jacket, T-shirt, boots (no textures shipped)
//
// (character 4 ships as a .rar: extract it in place first, e.g. tar -xf "art-source/character 4/Mégane_Blender.rar".)
//
// In Node (scripts/fbx-lib.mjs, scripts/fbx-mesh.mjs): reads the FBX directly (three's FBXLoader can't hold a
// subdivided 900k-vertex body and 500 blend shapes in memory here), bakes every mesh in its bind pose to world
// space in metres (Y up, facing +Z), folds the 101-bone Character Creator rig onto the game's 22 bones
// (src/character/humanoid.ts BONE_NAMES), hides skin that clothing covers, drops what is never seen at a
// distance (tongue, tear lines, corneas, underwear), and simplifies with meshoptimizer. The unrigged mesh gets
// skin weights from the game skeleton fitted to its shape.
// Then in the local Chrome / Edge (playwright-core), with three.js: textures are shrunk (and hair colour +
// opacity packed into one RGBA image) and one .glb is written per character: a single 22-bone skin, one
// material per primitive, the same layout as the player's survivor.glb. src/character/playerModel.ts
// straightens and re-binds it at load time.
// --preview also renders each finished model to art-source/.npc-preview/: front, side, three-quarter and face
// in the bind pose, then limbs down mid-step (as the game poses it) to judge the skin weights.
// --budget-scale=N multiplies every triangle budget (100: unsimplified, to compare against); NPC_DEBUG=1 lists
// the parts with their triangles and maps.

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { MeshoptSimplifier as MS } from 'meshoptimizer';
import { parseFbx } from './fbx-lib.mjs';
import { embeddedImages, readCharacter } from './fbx-mesh.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const ART = join(root, 'art-source');
const OUT = join(root, 'public', 'assets', 'models', 'npc');
const PREVIEW = join(ART, '.npc-preview');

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

/** Game bone -> the Character Creator bone whose joint it sits on. */
const CC_JOINT = {
  root: 'CC_Base_BoneRoot', hips: 'CC_Base_Hip', spine: 'CC_Base_Waist', chest: 'CC_Base_Spine02', neck: 'CC_Base_NeckTwist01', head: 'CC_Base_Head',
  'shoulder.L': 'CC_Base_L_Clavicle', 'upperArm.L': 'CC_Base_L_Upperarm', 'foreArm.L': 'CC_Base_L_Forearm', 'hand.L': 'CC_Base_L_Hand',
  'shoulder.R': 'CC_Base_R_Clavicle', 'upperArm.R': 'CC_Base_R_Upperarm', 'foreArm.R': 'CC_Base_R_Forearm', 'hand.R': 'CC_Base_R_Hand',
  'thigh.L': 'CC_Base_L_Thigh', 'shin.L': 'CC_Base_L_Calf', 'foot.L': 'CC_Base_L_Foot', 'toe.L': 'CC_Base_L_ToeBase',
  'thigh.R': 'CC_Base_R_Thigh', 'shin.R': 'CC_Base_R_Calf', 'foot.R': 'CC_Base_R_Foot', 'toe.R': 'CC_Base_R_ToeBase',
};
/** CC bones whose weights go somewhere other than "their own joint or the nearest mapped ancestor". */
const CC_EXTRA = { CC_Base_Pelvis: 'hips', CC_Base_Spine01: 'spine', CC_Base_NeckTwist02: 'neck' };

// ------------------------------------------------------------------ characters

/** Character Creator meshes never seen on a campus NPC at a distance. */
const CC_SKIP = ['CC_Base_Tongue', 'CC_Base_TearLine', 'CC_Base_EyeOcclusion'];

/**
 * Per character: source, meshes to leave out, which meshes are clothing (skin under them is hidden),
 * triangle budgets per mesh, overall height (m, top of the hair: Character Creator's defaults stand
 * 1.83 to 1.90), and per material: roughness, plain colour.
 * Material kinds (kindOf): skin, cloth (double-sided), hair (alpha-tested, double-sided), lash (alpha-tested),
 * eye, teeth (plain colour), drop.
 */
const CHARACTERS = {
  amber: {
    fbx: 'character 2/Amber_Blender/Amber.Fbx',
    skip: [...CC_SKIP, 'Bra', 'Underwear_Bottoms'],
    cloth: ['Punk_Leather_Jacket', 'Jeans', 'Boots', 'Crop_T_Shirt'],
    budget: { CC_Base_Body: 7000, CC_Base_Eye: 300, CC_Base_Teeth: 300, Camila_Brow: 500, Punk_Leather_Jacket: 3200, Jeans: 2400, Boots: 1400, Crop_T_Shirt: 1600, Hair_Base: 3500, Bun: 2500, Real_Hair: 3000, Bang: 3000 },
    rough: { Punk_Leather_jacket: 0.42, Boots: 0.5 },
    height: 1.64,
  },
  matt: {
    fbx: 'character 3/Blender/Blender/Matt.Fbx',
    skip: [...CC_SKIP, 'Boxers'],
    cloth: ['Slim_Jeans', 'Canvas_shoes', 'Fit_shirts'],
    budget: { CC_Base_Body: 7000, CC_Base_Eye: 300, CC_Base_Teeth: 300, Slim_Jeans: 2800, Canvas_shoes: 1600, Fit_shirts: 3200, Sweeping_Bangs: 4500 },
    height: 1.78,
  },
  megane: {
    fbx: 'character 4/Mégane_Blender/Mégane_Blender.Fbx',
    skip: [...CC_SKIP, 'Underwear_Bottoms'],
    cloth: ['Pants_Shirt_Aesthetician', 'High_Heels'],
    budget: { CC_Base_Body: 7000, CC_Base_Eye: 300, CC_Base_Teeth: 300, Pants_Shirt_Aesthetician: 5000, High_Heels: 1400, Side_bangs: 2000, Side_part_mid: 7000 },
    height: 1.72,
  },
  woman01: {
    fbx: 'character1/Woman_01.fbx',
    skip: [],
    cloth: [],
    budget: { Woman_01: 16000 },
    // One unrigged mesh: skinned to the game skeleton fitted to its shape (autoRig below).
    rig: 'auto',
    autoRig: { facing: '+x', height: 1.64 },
    rough: { Woman_01: 0.75 },
  },
  character5: {
    fbx: 'charaacter 5/Blender.Fbx',
    skip: [...CC_SKIP],
    cloth: ['T__rt__n_', 'Pant', 'Mont', 'Bot'],
    budget: { CC_Base_Body: 7000, CC_Base_Eye: 300, CC_Base_Teeth: 300, T__rt__n_: 1200, Pant: 2400, Mont: 4000, Bot: 1600, Talomo_Hair_365671_Shape: 7000 },
    // No textures came with this one: Character Creator bodies share one UV layout, so the skin and eyes
    // borrow Matt's maps, and the clothes and hair get plain colours.
    borrow: 'matt',
    // Its untextured hair is thousands of tiny opaque cards: simplified as one solid shape instead.
    hairCards: false,
    height: 1.77,
    color: { 'T__rt__n_/pants': '#d9d6cf', 'Pant/pants': '#2b3140', 'Mont/pants': '#3b3f35', 'Bot/pants': '#3a2a1f', Hair: '#17120f', HairCap: '#17120f' },
  },
};

/** Material kind (and default texture sizes) from its name. */
function kindOf(mat) {
  if (/^Std_Skin_/.test(mat)) return { kind: 'skin', size: 512, nsize: mat === 'Std_Skin_Head' ? 512 : 256 };
  if (mat === 'Std_Nails') return { kind: 'skin', size: 128, nsize: 0 };
  if (mat === 'Std_Eyelash') return { kind: 'lash', size: 256, nsize: 0, boost: 1.3 };
  if (/^Std_Eye_[LR]$/.test(mat)) return { kind: 'eye', size: 256, nsize: 0 };
  if (/^Std_Cornea_/.test(mat)) return { kind: 'drop' };
  // Teeth fill the gap between the lips: one plain colour, no texture.
  if (/_Teeth$/.test(mat)) return { kind: 'teeth', size: 0, nsize: 0 };
  // Hair cards lose coverage when their strand maps shrink (thin strands fall under the alpha cut): their
  // opacity is boosted to make up for it, and the scalp layer under the hair far more, so no skin shows through.
  if (/Scalp/i.test(mat)) return { kind: 'hair', size: 256, nsize: 0, boost: 3 };
  if (/Brow|Hair|BabyHair/i.test(mat)) return { kind: 'hair', size: 512, nsize: 0, boost: 1.7 };
  return { kind: 'cloth', size: 512, nsize: 256 };
}

// ------------------------------------------------------------------ node phase

/** Game bone for a CC bone: its own mapping, or the nearest mapped ancestor's. */
function ccGameBone(bones) {
  const bySrc = {};
  for (const [g, s] of Object.entries(CC_JOINT)) bySrc[s] = g;
  Object.assign(bySrc, CC_EXTRA);
  const cache = {};
  return (name) => {
    if (cache[name]) return cache[name];
    let g = 'root';
    for (let q = name; q; q = bones[q]?.parent) {
      if (bySrc[q]) {
        g = bySrc[q];
        break;
      }
    }
    cache[name] = g;
    return g;
  };
}

/** Uniform grid over triangles, for short rays (skin hidden under clothing). */
class TriGrid {
  constructor(tris, cell) {
    this.t = tris; // Float64Array, 9 per triangle
    this.cell = cell;
    this.map = new Map();
    const n = tris.length / 9;
    for (let i = 0; i < n; i += 1) {
      let x0 = Infinity, y0 = Infinity, z0 = Infinity, x1 = -Infinity, y1 = -Infinity, z1 = -Infinity;
      for (let k = 0; k < 3; k += 1) {
        const x = tris[i * 9 + k * 3], y = tris[i * 9 + k * 3 + 1], z = tris[i * 9 + k * 3 + 2];
        x0 = Math.min(x0, x); y0 = Math.min(y0, y); z0 = Math.min(z0, z);
        x1 = Math.max(x1, x); y1 = Math.max(y1, y); z1 = Math.max(z1, z);
      }
      for (let a = Math.floor(x0 / cell); a <= Math.floor(x1 / cell); a += 1)
        for (let b = Math.floor(y0 / cell); b <= Math.floor(y1 / cell); b += 1)
          for (let c = Math.floor(z0 / cell); c <= Math.floor(z1 / cell); c += 1) {
            const key = this.key(a, b, c);
            let l = this.map.get(key);
            if (!l) this.map.set(key, (l = []));
            l.push(i);
          }
    }
  }
  key(a, b, c) {
    return (a + 512) * 1048576 + (b + 512) * 1024 + (c + 512);
  }
  /** Whether the segment from p - d*back to p + d*ahead crosses a triangle. */
  hit(px, py, pz, dx, dy, dz, back, ahead) {
    const ox = px - dx * back, oy = py - dy * back, oz = pz - dz * back;
    const len = back + ahead;
    const seen = new Set();
    const t = this.t;
    for (let s = 0; s <= len + 1e-9; s += this.cell * 0.5) {
      const key = this.key(Math.floor((ox + dx * s) / this.cell), Math.floor((oy + dy * s) / this.cell), Math.floor((oz + dz * s) / this.cell));
      if (seen.has(key)) continue;
      seen.add(key);
      const l = this.map.get(key);
      if (!l) continue;
      for (const i of l) {
        const o = i * 9;
        // Möller–Trumbore.
        const e1x = t[o + 3] - t[o], e1y = t[o + 4] - t[o + 1], e1z = t[o + 5] - t[o + 2];
        const e2x = t[o + 6] - t[o], e2y = t[o + 7] - t[o + 1], e2z = t[o + 8] - t[o + 2];
        const qx = dy * e2z - dz * e2y, qy = dz * e2x - dx * e2z, qz = dx * e2y - dy * e2x;
        const det = e1x * qx + e1y * qy + e1z * qz;
        if (Math.abs(det) < 1e-12) continue;
        const inv = 1 / det;
        const sx = ox - t[o], sy = oy - t[o + 1], sz = oz - t[o + 2];
        const u = (sx * qx + sy * qy + sz * qz) * inv;
        if (u < 0 || u > 1) continue;
        const rx = sy * e1z - sz * e1y, ry = sz * e1x - sx * e1z, rz = sx * e1y - sy * e1x;
        const v = (dx * rx + dy * ry + dz * rz) * inv;
        if (v < 0 || u + v > 1) continue;
        const d = (e2x * rx + e2y * ry + e2z * rz) * inv;
        if (d >= 0 && d <= len) return true;
      }
    }
    return false;
  }
}

/**
 * Indexed geometry of one source mesh: vertices unique per (material, control point, UV), triangles fanned
 * from its polygons, in world metres Y-up. Returns { pos, nor, uv, cp, mat (per vertex), index }.
 */
function indexMesh(m, unit, zUp, keepMat) {
  const n = m.poly.length;
  const map = new Map();
  const cpOf = [];
  const matOf = [];
  const uvKey = m.uv?.keys;
  const corner = new Int32Array(n);
  let pi = 0;
  for (let i = 0; i < n; i += 1) {
    const mat = m.matOfPoly[pi] ?? 0;
    if (!keepMat(mat)) {
      corner[i] = -1;
    } else {
      const key = (mat * 4194304 + (uvKey ? uvKey[i] : 0)) * 1048576 + m.poly[i];
      let v = map.get(key);
      if (v === undefined) {
        v = cpOf.length;
        map.set(key, v);
        cpOf.push(m.poly[i]);
        matOf.push(mat);
      }
      corner[i] = v;
    }
    if (m.polyEnd[i]) pi += 1;
  }
  const nv = cpOf.length;
  const pos = new Float32Array(nv * 3);
  const nor = new Float32Array(nv * 3);
  const uv = new Float32Array(nv * 2);
  const conv = (x, y, z) => (zUp ? [x * unit, z * unit, -y * unit] : [x * unit, y * unit, z * unit]);
  for (let v = 0; v < nv; v += 1) {
    const c = cpOf[v];
    const p = conv(m.cp[c * 3], m.cp[c * 3 + 1], m.cp[c * 3 + 2]);
    pos[v * 3] = p[0]; pos[v * 3 + 1] = p[1]; pos[v * 3 + 2] = p[2];
  }
  const tris = [];
  let start = 0;
  for (let i = 0; i < n; i += 1) {
    const v = corner[i];
    if (v >= 0) {
      if (m.normals) {
        const q = zUp ? [m.normals[i * 3], m.normals[i * 3 + 2], -m.normals[i * 3 + 1]] : [m.normals[i * 3], m.normals[i * 3 + 1], m.normals[i * 3 + 2]];
        nor[v * 3] += q[0]; nor[v * 3 + 1] += q[1]; nor[v * 3 + 2] += q[2];
      }
      if (m.uv) {
        uv[v * 2] = m.uv[i * 2];
        // glTF / three.js flipY=false textures: v measured from the top.
        uv[v * 2 + 1] = 1 - m.uv[i * 2 + 1];
      }
    }
    if (m.polyEnd[i]) {
      if (corner[start] >= 0) for (let k = start + 1; k < i; k += 1) tris.push(corner[start], corner[k], corner[k + 1]);
      start = i + 1;
    }
  }
  for (let v = 0; v < nv; v += 1) {
    const l = Math.hypot(nor[v * 3], nor[v * 3 + 1], nor[v * 3 + 2]) || 1;
    nor[v * 3] /= l; nor[v * 3 + 1] /= l; nor[v * 3 + 2] /= l;
  }
  return { pos, nor, uv, cp: Int32Array.from(cpOf), mat: Int32Array.from(matOf), index: Uint32Array.from(tris) };
}

/** Drops triangles; keeps only the vertices still used. */
function compact(g, keepTri) {
  const old = g.index;
  const tris = [];
  for (let t = 0; t < old.length; t += 3) if (keepTri(old[t], old[t + 1], old[t + 2])) tris.push(old[t], old[t + 1], old[t + 2]);
  return reindex(g, Uint32Array.from(tris));
}

function reindex(g, index) {
  const remap = new Int32Array(g.pos.length / 3).fill(-1);
  const order = [];
  const ni = new Uint32Array(index.length);
  for (let i = 0; i < index.length; i += 1) {
    let r = remap[index[i]];
    if (r < 0) {
      r = remap[index[i]] = order.length;
      order.push(index[i]);
    }
    ni[i] = r;
  }
  const pick = (a, s) => {
    const out = new a.constructor(order.length * s);
    order.forEach((o, i) => out.set(a.subarray(o * s, o * s + s), i * s));
    return out;
  };
  const out = { index: ni };
  for (const [k, s] of [['pos', 3], ['nor', 3], ['uv', 2], ['cp', 1], ['mat', 1], ['joints', 4], ['weights', 4]]) if (g[k]) out[k] = pick(g[k], s);
  return out;
}

/** Simplified to about `target` triangles (seams and material borders kept closed). */
function simplify(g, target, label) {
  const before = g.index.length / 3;
  if (before <= target) {
    console.log(`  ${label}: ${before} tris`);
    return g;
  }
  const nv = g.pos.length / 3;
  // Attributes: UV (seams) and normal; weights relative to position error.
  const attr = new Float32Array(nv * 5);
  for (let v = 0; v < nv; v += 1) attr.set([g.uv[v * 2], g.uv[v * 2 + 1], g.nor[v * 3], g.nor[v * 3 + 1], g.nor[v * 3 + 2]], v * 5);
  let out = g.index;
  for (const err of [0.01, 0.03, 0.08]) {
    [out] = MS.simplifyWithAttributes(g.index, g.pos, 3, attr, 5, [0.5, 0.5, 0.1, 0.1, 0.1], null, target * 3, err, []);
    if (out.length / 3 <= target * 1.15) break;
  }
  const r = reindex(g, out);
  console.log(`  ${label}: ${before} -> ${r.index.length / 3} tris`);
  return r;
}

/**
 * Hair cards simplified one card (connected piece) at a time, each to its share of `target` and never
 * below two triangles: simplifying them all together spends the budget where the error is largest and
 * lets small cards vanish altogether, which leaves bald patches.
 */
function simplifyCards(g, target, label) {
  const nv = g.pos.length / 3;
  const idx = g.index;
  const before = idx.length / 3;
  if (before <= target) {
    console.log(`  ${label}: ${before} tris`);
    return g;
  }
  const parent = new Int32Array(nv);
  for (let i = 0; i < nv; i += 1) parent[i] = i;
  const find = (x) => {
    while (parent[x] !== x) x = parent[x] = parent[parent[x]];
    return x;
  };
  for (let t = 0; t < idx.length; t += 3) {
    for (const k of [1, 2]) {
      const a = find(idx[t]), b = find(idx[t + k]);
      if (a !== b) parent[a] = b;
    }
  }
  const cards = new Map();
  for (let t = 0; t < idx.length; t += 3) {
    const r = find(idx[t]);
    let l = cards.get(r);
    if (!l) cards.set(r, (l = []));
    l.push(idx[t], idx[t + 1], idx[t + 2]);
  }
  const ratio = target / before;
  const pieces = [];
  for (const tri of cards.values()) {
    // A small geometry of just this card.
    const local = new Map();
    const order = [];
    const li = new Uint32Array(tri.length);
    tri.forEach((v, i) => {
      let r = local.get(v);
      if (r === undefined) {
        r = order.length;
        local.set(v, r);
        order.push(v);
      }
      li[i] = r;
    });
    const pick = (a, s) => {
      const out = new a.constructor(order.length * s);
      order.forEach((o, i) => out.set(a.subarray(o * s, o * s + s), i * s));
      return out;
    };
    const card = { index: li };
    for (const [k, s] of [['pos', 3], ['nor', 3], ['uv', 2], ['cp', 1], ['mat', 1], ['joints', 4], ['weights', 4]]) if (g[k]) card[k] = pick(g[k], s);
    const want = Math.max(2, Math.round((tri.length / 3) * ratio));
    if (want >= tri.length / 3) {
      pieces.push(card);
      continue;
    }
    const n = order.length;
    const attr = new Float32Array(n * 2);
    for (let v = 0; v < n; v += 1) attr.set([card.uv[v * 2], card.uv[v * 2 + 1]], v * 2);
    let out = card.index;
    // UVs weigh heavily: a strand map runs across each card, so a collapse across it (thinning it to a
    // spike) costs far more than one along it (which only shortens the curve's segments).
    for (const err of [0.05, 0.15, 0.4]) {
      [out] = MS.simplifyWithAttributes(card.index, card.pos, 3, attr, 2, [4, 4], null, want * 3, err, []);
      if (out.length / 3 <= want * 1.3) break;
    }
    if (out.length < 6) out = card.index;
    pieces.push(reindex(card, out));
  }
  const merged = mergeParts(pieces, () => 0)[0];
  for (const k of ['cp', 'mat']) {
    const total = pieces.reduce((s, p) => s + p[k].length, 0);
    const arr = new Int32Array(total);
    let o = 0;
    for (const p of pieces) {
      arr.set(p[k], o);
      o += p[k].length;
    }
    merged[k] = arr;
  }
  console.log(`  ${label}: ${before} -> ${merged.index.length / 3} tris (${cards.size} cards)`);
  return merged;
}

/** Reads one character into { joints, parts, textures }. */
function prepare(id, def) {
  const file = join(ART, def.fbx);
  console.log(`${id}: reading ${def.fbx}`);
  const ch = readCharacter(parseFbx(readFileSync(file)));
  const zUp = ch.up === 'z';
  const conv = (m) => (zUp ? [m[12] * ch.unit, m[14] * ch.unit, -m[13] * ch.unit] : [m[12] * ch.unit, m[13] * ch.unit, m[14] * ch.unit]);
  const joints = {};
  if (def.rig !== 'auto') {
    for (const [g, s] of Object.entries(CC_JOINT)) {
      if (!ch.bones[s]) throw new Error(`${id}: no bone ${s}`);
      joints[g] = conv(ch.bones[s].bind);
    }
  }
  const gameBone = ccGameBone(ch.bones);

  // Index every kept mesh, with game-bone skin weights per vertex.
  const meshes = [];
  for (const m of ch.meshes) {
    if (def.skip.includes(m.name)) continue;
    const kinds = m.materials.map((mat) => kindOf(mat));
    const g = indexMesh(m, ch.unit, zUp, (mi) => kinds[mi] && kinds[mi].kind !== 'drop');
    const nv = g.pos.length / 3;
    g.joints = new Uint16Array(nv * 4);
    g.weights = new Float32Array(nv * 4);
    for (let v = 0; v < nv; v += 1) {
      const w = {};
      for (const [b, x] of m.skin?.[g.cp[v]] ?? []) {
        const gb = BI[gameBone(b)];
        w[gb] = (w[gb] ?? 0) + x;
      }
      const top4 = Object.entries(w).sort((a, b) => b[1] - a[1]).slice(0, 4);
      const sum = top4.reduce((s, [, x]) => s + x, 0) || 1;
      if (!top4.length) g.weights[v * 4] = 1;
      top4.forEach(([j, x], k) => {
        g.joints[v * 4 + k] = Number(j);
        g.weights[v * 4 + k] = x / sum;
      });
    }
    meshes.push({ src: m, g, kinds });
  }

  // Skin under clothing: a vertex is covered when a short ray along its normal (or just behind it) meets cloth.
  const body = meshes.find((x) => x.src.name === 'CC_Base_Body');
  const cloth = meshes.filter((x) => def.cloth.includes(x.src.name));
  if (body && cloth.length) {
    let nt = 0;
    for (const c of cloth) nt += c.g.index.length / 3;
    const tris = new Float64Array(nt * 9);
    let o = 0;
    for (const c of cloth) {
      const { pos, index } = c.g;
      for (let i = 0; i < index.length; i += 1) {
        tris[o++] = pos[index[i] * 3]; tris[o++] = pos[index[i] * 3 + 1]; tris[o++] = pos[index[i] * 3 + 2];
      }
    }
    const grid = new TriGrid(tris, 0.02);
    const { pos, nor, mat } = body.g;
    const nv = pos.length / 3;
    const hidden = new Uint8Array(nv);
    let count = 0;
    // Covered means cloth along the normal and also along four rays tilted 40 degrees off it: skin that
    // cloth only faces (the neck inside an open collar, a wrist inside a cuff) stays.
    const tilt = Math.tan((40 * Math.PI) / 180);
    for (let v = 0; v < nv; v += 1) {
      if (body.kinds[mat[v]].kind !== 'skin') continue;
      const px = pos[v * 3], py = pos[v * 3 + 1], pz = pos[v * 3 + 2];
      const nx = nor[v * 3], ny = nor[v * 3 + 1], nz = nor[v * 3 + 2];
      if (!grid.hit(px, py, pz, nx, ny, nz, 0.006, 0.07)) continue;
      // Two tangents.
      const ax = Math.abs(ny) < 0.9 ? 0 : 1, ay = Math.abs(ny) < 0.9 ? 1 : 0, az = 0;
      let t1x = ay * nz - az * ny, t1y = az * nx - ax * nz, t1z = ax * ny - ay * nx;
      const l1 = Math.hypot(t1x, t1y, t1z) || 1;
      t1x /= l1; t1y /= l1; t1z /= l1;
      const t2x = ny * t1z - nz * t1y, t2y = nz * t1x - nx * t1z, t2z = nx * t1y - ny * t1x;
      let covered = true;
      for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        let dx = nx + (t1x * a + t2x * b) * tilt, dy = ny + (t1y * a + t2y * b) * tilt, dz = nz + (t1z * a + t2z * b) * tilt;
        const l = Math.hypot(dx, dy, dz);
        dx /= l; dy /= l; dz /= l;
        if (!grid.hit(px, py, pz, dx, dy, dz, 0.004, 0.09)) {
          covered = false;
          break;
        }
      }
      if (covered) {
        hidden[v] = 1;
        count += 1;
      }
    }
    body.g = compact(body.g, (a, b, c) => !(hidden[a] && hidden[b] && hidden[c]));
    console.log(`  skin under clothing: ${count} of ${nv} vertices hidden`);
  }

  // Simplify, then split by material into parts.
  const parts = [];
  for (const { src, g: g0, kinds } of meshes) {
    const budget = (def.budget[src.name] ?? 2000) * BUDGET_SCALE;
    const hair = kinds.some((x) => x?.kind === 'hair');
    const scalp = src.materials.findIndex((m) => /Scalp/i.test(m));
    let g;
    if (hair && scalp >= 0) {
      // The scalp is a smooth cap the simplifier would crush to a dozen triangles (and sink under the skin):
      // it is simplified on its own, to a budget of its own.
      const cap = compact(g0, (a) => g0.mat[a] === scalp);
      const cards = compact(g0, (a) => g0.mat[a] !== scalp);
      const a = simplify(cap, Math.max(500, budget * 0.12), `${src.name} scalp`);
      // Lifted a few millimetres so the simplified head under it can't poke through.
      for (let i = 0; i < a.pos.length; i += 1) a.pos[i] += a.nor[i] * 0.004;
      const b = simplifyCards(cards, budget * 0.88, `${src.name} cards`);
      g = mergeParts([a, b], () => 0)[0];
      g.mat = Int32Array.from([...a.mat, ...b.mat]);
      g.cp = Int32Array.from([...a.cp, ...b.cp]);
    } else g = hair && def.hairCards !== false ? simplifyCards(g0, budget, src.name) : simplify(g0, budget, src.name);
    if (def.rig === 'auto') g = autoRig(g, joints, def.autoRig);
    const byMat = new Map();
    for (let t = 0; t < g.index.length; t += 3) {
      const mi = g.mat[g.index[t]];
      if (!byMat.has(mi)) byMat.set(mi, []);
      byMat.get(mi).push(g.index[t], g.index[t + 1], g.index[t + 2]);
    }
    for (const [mi, tri] of byMat) {
      const p = reindex(g, Uint32Array.from(tri));
      const matName = src.materials[mi];
      const k = kinds[mi];
      parts.push({ ...p, mesh: src.name, mat: matName, ...k, tex: src.materialTex[mi] });
    }
  }
  // Scaled to a real height (feet stay on the ground).
  if (def.height) {
    let top = 0;
    for (const p of parts) for (let i = 1; i < p.pos.length; i += 3) top = Math.max(top, p.pos[i]);
    const k = def.height / top;
    for (const p of parts) for (let i = 0; i < p.pos.length; i += 1) p.pos[i] *= k;
    for (const n of NAMES) joints[n] = joints[n].map((x) => x * k);
    console.log(`  scaled ${top.toFixed(2)} -> ${def.height} m`);
  }
  // Both eyes share one material (the right eye's maps), upper and lower teeth another: one primitive each.
  const eyeTex = parts.find((p) => p.mat === 'Std_Eye_R')?.tex;
  for (const p of parts) if (p.kind === 'eye' && eyeTex) p.tex = eyeTex;
  return { joints, parts: mergeParts(parts, (p) => (p.kind === 'eye' || p.kind === 'teeth' ? p.kind : `${p.mesh}/${p.mat}`)), embedded: ch.embedded };
}

/** Concatenates parts that share a key (same material) into one. */
function mergeParts(parts, keyOf) {
  const groups = new Map();
  for (const p of parts) {
    const k = keyOf(p);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k).push(p);
  }
  return [...groups.values()].map((list) => {
    if (list.length === 1) return list[0];
    const cat = (key) => {
      const total = list.reduce((s, p) => s + p[key].length, 0);
      const out = new list[0][key].constructor(total);
      let o = 0;
      for (const p of list) {
        out.set(p[key], o);
        o += p[key].length;
      }
      return out;
    };
    const index = new Uint32Array(list.reduce((s, p) => s + p.index.length, 0));
    let o = 0;
    let base = 0;
    for (const p of list) {
      for (let i = 0; i < p.index.length; i += 1) index[o + i] = p.index[i] + base;
      o += p.index.length;
      base += p.pos.length / 3;
    }
    return { ...list[0], pos: cat('pos'), nor: cat('nor'), uv: cat('uv'), joints: cat('joints'), weights: cat('weights'), index };
  });
}

// ------------------------------------------------------------------ auto rig

/**
 * Skins an unrigged figure standing in a T-pose (arms straight out to the sides) to the game skeleton:
 * turns it to face +Z, scales it to `height`, fits the joints to its shape from horizontal and vertical
 * slices, and weights every vertex to the nearest bone segments of its own body region (an arm, a leg,
 * or the trunk and head), so a hand never pulls the hip it hangs beside once the arms come down.
 * Fills `joints` (game bone -> [x, y, z]) and returns g with joints / weights.
 */
function autoRig(g, joints, { facing = '+x', height = 1.7 } = {}) {
  const nv = g.pos.length / 3;
  const P = g.pos;
  const N = g.nor;
  // Face +Z: a figure facing +X turns -90 degrees about Y: (x, y, z) -> (-z, y, x).
  if (facing === '+x') {
    for (const A of [P, N]) for (let v = 0; v < nv; v += 1) {
      const x = A[v * 3], z = A[v * 3 + 2];
      A[v * 3] = -z;
      A[v * 3 + 2] = x;
    }
  }
  let y0 = Infinity, y1 = -Infinity;
  for (let v = 0; v < nv; v += 1) { y0 = Math.min(y0, P[v * 3 + 1]); y1 = Math.max(y1, P[v * 3 + 1]); }
  const s = height / (y1 - y0);
  for (let v = 0; v < nv; v += 1) {
    P[v * 3] *= s;
    P[v * 3 + 1] = (P[v * 3 + 1] - y0) * s;
    P[v * 3 + 2] *= s;
  }
  const H = height;
  const k = H / 1.7;
  const at = (v) => [P[v * 3], P[v * 3 + 1], P[v * 3 + 2]];
  /** Mean of the vertices passing `f`. */
  const mean = (f) => {
    let n = 0, x = 0, y = 0, z = 0;
    for (let v = 0; v < nv; v += 1) {
      const p = at(v);
      if (!f(p)) continue;
      n += 1; x += p[0]; y += p[1]; z += p[2];
    }
    return n ? [x / n, y / n, z / n] : null;
  };
  let xMax = 0;
  for (let v = 0; v < nv; v += 1) xMax = Math.max(xMax, Math.abs(P[v * 3]));

  // Arms: straight out at about shoulder height (the hands may droop a little).
  const armY0 = mean((p) => Math.abs(p[0]) > xMax * 0.45 && Math.abs(p[0]) < xMax * 0.6)[1];
  /** Centre of the arm's cross-section at |x| = ax on side sgn. */
  const armAt = (ax, sgn) => mean((p) => p[0] * sgn > 0 && Math.abs(Math.abs(p[0]) - ax) < 0.012 && Math.abs(p[1] - armY0) < 0.12);
  // Chest half-width just under the armpits, where the arms no longer touch it: the shoulder joints sit
  // a little inside that.
  let trunk = 0;
  for (let v = 0; v < nv; v += 1) {
    const p = at(v);
    if (Math.abs(p[1] - (armY0 - 0.1 * k)) < 0.01) trunk = Math.max(trunk, Math.abs(p[0]));
  }
  const shoulderX = trunk - 0.015 * k;
  const armY = (armAt(shoulderX + 0.04, 1)[1] + armAt(shoulderX + 0.04, -1)[1]) / 2;
  const wristX = xMax - 0.18 * k;
  const elbowX = shoulderX + (wristX - shoulderX) * 0.52;
  // Legs: the crotch is the highest level with a gap between them.
  let crotch = H * 0.45;
  for (let y = H * 0.3; y < H * 0.6; y += 0.005) {
    let gap = true;
    for (let v = 0; v < nv && gap; v += 1) {
      const p = at(v);
      if (Math.abs(p[1] - y) < 0.004 && Math.abs(p[0]) < 0.012) gap = false;
    }
    if (!gap) break;
    crotch = y;
  }
  const legAt = (y, sgn, band = 0.015) => mean((p) => p[0] * sgn > 0.01 && Math.abs(p[1] - y) < band && Math.abs(p[0]) < trunk * 1.2);
  const feet = (sgn) => {
    let zMin = Infinity, zMax = -Infinity;
    for (let v = 0; v < nv; v += 1) {
      const p = at(v);
      if (p[0] * sgn > 0.01 && p[1] < 0.05 * H) { zMin = Math.min(zMin, p[2]); zMax = Math.max(zMax, p[2]); }
    }
    return [zMin, zMax];
  };
  const trunkAt = (y) => mean((p) => Math.abs(p[1] - y) < 0.015 && Math.abs(p[0]) < trunk * 0.7) ?? [0, y, 0];

  const j = {};
  j.root = [0, 0, 0];
  const hipY = crotch + 0.085 * k;
  j.hips = [0, hipY, trunkAt(hipY)[2]];
  const spY = hipY + 0.11 * k;
  j.spine = [0, spY, trunkAt(spY)[2]];
  const chY = armY - 0.17 * k;
  j.chest = [0, chY, trunkAt(chY)[2]];
  const neckY = armY + 0.05 * k;
  j.neck = [0, neckY, trunkAt(neckY)[2]];
  const headY = neckY + 0.1 * k;
  j.head = [0, headY, trunkAt(headY)[2]];
  for (const [side, sgn] of [['L', 1], ['R', -1]]) {
    const sh = armAt(shoulderX, sgn);
    j[`shoulder.${side}`] = [0.05 * sgn * k, sh[1], sh[2]];
    j[`upperArm.${side}`] = [shoulderX * sgn, sh[1], sh[2]];
    const el = armAt(elbowX, sgn);
    j[`foreArm.${side}`] = [elbowX * sgn, el[1], el[2]];
    const wr = armAt(wristX, sgn);
    j[`hand.${side}`] = [wristX * sgn, wr[1], wr[2]];
    const th = legAt(crotch - 0.03, sgn);
    j[`thigh.${side}`] = [th[0], hipY - 0.02 * k, th[2]];
    const kneeY = 0.285 * H;
    const kn = legAt(kneeY, sgn);
    j[`shin.${side}`] = [kn[0], kneeY, kn[2]];
    const [zMin, zMax] = feet(sgn);
    const ankleY = 0.055 * H;
    const an = legAt(ankleY + 0.04, sgn, 0.02);
    j[`foot.${side}`] = [an[0], ankleY, zMin + (zMax - zMin) * 0.28];
    j[`toe.${side}`] = [an[0], 0.022 * k, zMin + (zMax - zMin) * 0.74];
  }
  Object.assign(joints, j);

  // Bone segments: each bone runs from its joint to its child's (leaves: on to the end of the body part).
  const tip = {
    head: [j.head[0], H, j.head[2]],
    'hand.L': [xMax, j['hand.L'][1], j['hand.L'][2]], 'hand.R': [-xMax, j['hand.R'][1], j['hand.R'][2]],
    'toe.L': [j['toe.L'][0], 0.02, feet(1)[1]], 'toe.R': [j['toe.R'][0], 0.02, feet(-1)[1]],
  };
  const CHILD = {
    hips: 'spine', spine: 'chest', chest: 'neck', neck: 'head',
    'shoulder.L': 'upperArm.L', 'upperArm.L': 'foreArm.L', 'foreArm.L': 'hand.L',
    'shoulder.R': 'upperArm.R', 'upperArm.R': 'foreArm.R', 'foreArm.R': 'hand.R',
    'thigh.L': 'shin.L', 'shin.L': 'foot.L', 'foot.L': 'toe.L',
    'thigh.R': 'shin.R', 'shin.R': 'foot.R', 'foot.R': 'toe.R',
  };
  const seg = {};
  for (const n of NAMES) if (n !== 'root') seg[n] = [j[n], CHILD[n] ? j[CHILD[n]] : tip[n]];
  const dist = (p, [a, b]) => {
    const ab = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const ap = [p[0] - a[0], p[1] - a[1], p[2] - a[2]];
    const l2 = ab[0] ** 2 + ab[1] ** 2 + ab[2] ** 2 || 1;
    const t = Math.max(0, Math.min(1, (ap[0] * ab[0] + ap[1] * ab[1] + ap[2] * ab[2]) / l2));
    return Math.hypot(ap[0] - ab[0] * t, ap[1] - ab[1] * t, ap[2] - ab[2] * t);
  };
  // Regions: the head (above the neck, inside the shoulders), each arm (a tube along its line, past the
  // shoulder joint; a short blend into the chest at the joint), each leg (below the crotch), and the trunk.
  const ARM = (x) => [`upperArm.${x}`, `foreArm.${x}`, `hand.${x}`];
  const LEG = (x) => [`thigh.${x}`, `shin.${x}`, `foot.${x}`, `toe.${x}`, 'hips'];
  const TRUNK = ['hips', 'spine', 'chest', 'neck', 'thigh.L', 'thigh.R'];
  const HEAD = ['chest', 'neck', 'head'];
  const tube = 0.1 * k;
  const smooth = (x) => {
    const t = Math.max(0, Math.min(1, x));
    return t * t * (3 - 2 * t);
  };
  g.joints = new Uint16Array(nv * 4);
  g.weights = new Float32Array(nv * 4);
  for (let v = 0; v < nv; v += 1) {
    const p = at(v);
    const ax = Math.abs(p[0]);
    const side = p[0] > 0 ? 'L' : 'R';
    // Height of the arm's line at this |x| (shoulder to wrist).
    const ua = j[`upperArm.${side}`];
    const hd = j[`hand.${side}`];
    const lineY = ua[1] + ((hd[1] - ua[1]) * (ax - shoulderX)) / (wristX - shoulderX);
    const inTube = Math.abs(p[1] - lineY) < tube;
    // Around the shoulder joint: how far a vertex lies off the arm's axis, seen from the joint. Within
    // 35 degrees it is arm; past 75 degrees (the chest under the armpit, the collar) it is trunk.
    const dx = p[0] - ua[0], dy = p[1] - ua[1], dz = p[2] - ua[2];
    const r = Math.hypot(dx, dy, dz);
    const axis = [hd[0] - ua[0], hd[1] - ua[1], hd[2] - ua[2]];
    const al = Math.hypot(...axis);
    const cos = r > 1e-6 ? (dx * axis[0] + dy * axis[1] + dz * axis[2]) / (r * al) : 0;
    const nearShoulder = r < 0.2 * k && p[1] > chY && p[1] < neckY + 0.03 * k && ax > shoulderX - 0.09 * k;
    let w;
    if (nearShoulder && !(inTube && ax > shoulderX + 0.06 * k)) {
      const a = smooth((cos - Math.cos((75 * Math.PI) / 180)) / (Math.cos((35 * Math.PI) / 180) - Math.cos((75 * Math.PI) / 180)));
      w = [[`upperArm.${side}`, a], ['chest', 1 - a]];
    } else if (inTube && ax > shoulderX) {
      w = ARM(side).map((b) => [b, 1 / Math.max(1e-4, dist(p, seg[b])) ** 6]);
    } else if (p[1] > neckY - 0.02 * k && ax < shoulderX) {
      w = HEAD.map((b) => [b, 1 / Math.max(1e-4, dist(p, seg[b])) ** 6]);
    } else if (p[1] < crotch + 0.02 * k) {
      w = LEG(side).map((b) => [b, 1 / Math.max(1e-4, dist(p, seg[b])) ** 6]);
    } else {
      w = TRUNK.map((b) => [b, 1 / Math.max(1e-4, dist(p, seg[b])) ** 6]);
    }
    w.sort((a, b) => b[1] - a[1]);
    const top = w.slice(0, 3).filter((x) => x[1] > 0);
    const sum = top.reduce((t, x) => t + x[1], 0) || 1;
    top.forEach(([b, x], i) => {
      g.joints[v * 4 + i] = BI[b];
      g.weights[v * 4 + i] = x / sum;
    });
  }
  console.log(`  auto rig: arms at ${armY.toFixed(2)} m, shoulders ±${shoulderX.toFixed(2)}, crotch ${crotch.toFixed(2)}, hips ${hipY.toFixed(2)}`);
  return g;
}

// ------------------------------------------------------------------ texture files

/** Finds an image by base name: embedded in the FBX, or anywhere under the character's folder. */
function textureSource(def, embedded) {
  const dir = join(ART, dirname(def.fbx));
  const files = new Map();
  const walk = (d) => {
    for (const e of readdirSafe(d)) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.(png|jpe?g)$/i.test(e.name)) files.set(e.name.toLowerCase(), p);
    }
  };
  walk(dir);
  return (name) => {
    if (!name) return null;
    if (embedded.has(name)) return embedded.get(name);
    const f = files.get(name.toLowerCase());
    return f ? readFileSync(f) : null;
  };
}

function readdirSafe(d) {
  try {
    return readdirSync(d, { withFileTypes: true });
  } catch {
    return [];
  }
}

// ------------------------------------------------------------------ browser phase

const args = process.argv.slice(2);
const preview = args.includes('--preview');
const BUDGET_SCALE = Number(args.find((a) => a.startsWith('--budget-scale='))?.split('=')[1] ?? 1);
const ids = args.filter((a) => !a.startsWith('--'));
const todo = ids.length ? ids : Object.keys(CHARACTERS);
await MS.ready;
mkdirSync(OUT, { recursive: true });
if (preview) mkdirSync(PREVIEW, { recursive: true });

const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath, headless: true });

for (const id of todo) {
  const def = CHARACTERS[id];
  if (!def) throw new Error('unknown character ' + id);
  const { joints, parts, embedded } = prepare(id, def);
  const texOf = textureSource(def, embedded);
  const borrowed = def.borrow ? (() => {
    const b = CHARACTERS[def.borrow];
    return textureSource(b, embeddedImages(parseFbx(readFileSync(join(ART, b.fbx)))));
  })() : null;

  // Geometry as one binary blob + manifest; textures served by name.
  const blobs = [];
  let offset = 0;
  const put = (a) => {
    const b = Buffer.from(a.buffer, a.byteOffset, a.byteLength);
    const at = offset;
    blobs.push(b);
    offset += b.length;
    const pad = (4 - (offset % 4)) % 4;
    if (pad) {
      blobs.push(Buffer.alloc(pad));
      offset += pad;
    }
    return [at, a.length];
  };
  const texBytes = new Map();
  const texRef = (name, mesh) => {
    if (!name) return null;
    let bytes = texOf(name);
    // Borrowed maps only for the Character Creator base (skin, eyes), never clothes.
    if (!bytes && borrowed && /^Std_/.test(name)) bytes = borrowed(name.replace(/\.png$/i, '.jpg')) ?? borrowed(name) ?? borrowed(name.replace(/\.jpg$/i, '.png'));
    if (!bytes) {
      console.warn(`  (${mesh}) no image ${name}`);
      return null;
    }
    texBytes.set(name, bytes);
    return name;
  };
  const manifest = {
    id,
    joints,
    parts: parts.map((p) => ({
      name: `${p.mesh}/${p.mat}`, mat: p.mat, kind: p.kind, size: p.size, nsize: p.nsize,
      roughness: def.rough?.[p.mat],
      color: def.color?.[`${p.mesh}/${p.mat}`] ?? def.color?.[p.mat],
      base: p.size ? texRef(p.tex.DiffuseColor, p.mesh) : null,
      normal: p.nsize ? texRef(p.tex.NormalMap ?? p.tex.Bump, p.mesh) : null,
      alpha: p.kind === 'hair' || p.kind === 'lash' ? texRef(p.tex.TransparentColor, p.mesh) : null,
      boost: p.boost ?? 1,
      pos: put(p.pos), nor: put(p.nor), uv: put(p.uv), joints: put(p.joints), weights: put(p.weights), index: put(p.index),
    })),
  };
  const bin = Buffer.concat(blobs);
  console.log(`  ${manifest.parts.length} parts, ${manifest.parts.reduce((s, p) => s + p.index[1] / 3, 0)} tris`);
  if (process.env.NPC_DEBUG) for (const p of manifest.parts) console.log(`    ${p.name} ${p.kind} ${p.index[1] / 3} tris base=${p.base} alpha=${p.alpha}`);

  const page = await browser.newPage();
  page.on('console', (m) => console.log('  [page]', m.text()));
  page.on('pageerror', (e) => console.error('  [page error]', e));
  const HTML = `<!doctype html><html><head>
<script type="importmap">{"imports":{"three":"/nm/three/build/three.module.js","three/addons/":"/nm/three/examples/jsm/"}}</script>
</head><body style="margin:0"></body></html>`;
  await page.route('http://npc.local/**', async (route) => {
    const p = decodeURIComponent(new URL(route.request().url()).pathname);
    if (p === '/') return route.fulfill({ body: HTML, contentType: 'text/html' });
    if (p === '/manifest') return route.fulfill({ body: JSON.stringify(manifest), contentType: 'application/json' });
    if (p === '/bin') return route.fulfill({ body: bin, contentType: 'application/octet-stream' });
    if (p.startsWith('/tex/')) {
      const b = texBytes.get(p.slice(5));
      if (b) return route.fulfill({ body: b, contentType: /\.png$/i.test(p) ? 'image/png' : 'image/jpeg' });
    }
    if (p.startsWith('/nm/')) {
      const f = join(root, 'node_modules', p.slice(4));
      if (existsSync(f)) return route.fulfill({ body: readFileSync(f), contentType: 'text/javascript' });
    }
    return route.fulfill({ status: 404, body: 'not found' });
  });
  await page.goto('http://npc.local/');
  const glb64 = await page.evaluate(buildInPage);
  const glb = Buffer.from(glb64, 'base64');
  const outFile = join(OUT, `${id}.glb`);
  writeFileSync(outFile, glb);
  console.log(`  wrote ${outFile} (${(glb.length / 1048576).toFixed(2)} MB)`);
  if (preview) {
    const shots = await page.evaluate(previewInPage, glb64);
    shots.forEach((s, i) => writeFileSync(join(PREVIEW, `${id}-${i}.png`), Buffer.from(s, 'base64')));
    console.log(`  preview in ${PREVIEW}`);
  }
  await page.close();
}
await browser.close();

// ------------------------------------------------------------------ in the page

async function buildInPage() {
  const THREE = await import('three');
  const { GLTFExporter } = await import('three/addons/exporters/GLTFExporter.js');
  const m = await (await fetch('/manifest')).json();
  const bin = await (await fetch('/bin')).arrayBuffer();
  const view = (T, [at, n]) => new T(bin, at, n);

  const texCache = new Map();
  const bitmap = async (name) => createImageBitmap(await (await fetch('/tex/' + name)).blob(), { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  /** Canvas texture of `name` at most `max` px, optionally with `alphaName`'s red channel as alpha. */
  async function tex(name, max, { color = false, alphaName = null, boost = 1 } = {}) {
    const key = `${name}|${max}|${alphaName}|${boost}`;
    if (texCache.has(key)) return texCache.get(key);
    const bmp = await bitmap(name);
    const s = Math.min(1, max / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.max(4, Math.round(bmp.width * s));
    c.height = Math.max(4, Math.round(bmp.height * s));
    const g = c.getContext('2d');
    g.imageSmoothingQuality = 'high';
    g.drawImage(bmp, 0, 0, c.width, c.height);
    if (alphaName) {
      const ab = await bitmap(alphaName);
      const ac = document.createElement('canvas');
      ac.width = c.width;
      ac.height = c.height;
      const ag = ac.getContext('2d');
      ag.imageSmoothingQuality = 'high';
      ag.drawImage(ab, 0, 0, c.width, c.height);
      const img = g.getImageData(0, 0, c.width, c.height);
      const a = ag.getImageData(0, 0, c.width, c.height).data;
      for (let i = 0; i < img.data.length; i += 4) img.data[i + 3] = Math.min(255, a[i] * boost);
      g.putImageData(img, 0, 0);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.flipY = false;
    if (color) t.colorSpace = THREE.SRGBColorSpace;
    t.userData.mimeType = alphaName ? 'image/png' : 'image/jpeg';
    texCache.set(key, t);
    return t;
  }

  const ROUGH = { skin: 0.55, cloth: 0.85, hair: 0.6, lash: 0.7, eye: 0.15, teeth: 0.35 };
  const matCache = new Map();
  async function material(p) {
    const key = p.kind === 'teeth' ? 'teeth' : `${p.kind}|${p.base}|${p.normal}|${p.alpha}|${p.boost}|${p.color}|${p.roughness}`;
    if (matCache.has(key)) return matCache.get(key);
    const mat = new THREE.MeshStandardMaterial({ name: p.kind === 'teeth' ? 'Teeth' : p.mat, color: p.color ?? (p.kind === 'teeth' ? '#cfc6b6' : 0xffffff), roughness: p.roughness ?? ROUGH[p.kind], metalness: 0 });
    if (p.base && p.size) mat.map = await tex(p.base, p.size, { color: true, alphaName: p.alpha, boost: p.boost });
    if (p.normal) mat.normalMap = await tex(p.normal, p.nsize);
    // Clothes are single layers: their insides show at collars, cuffs and open jackets.
    if (p.kind === 'cloth') mat.side = THREE.DoubleSide;
    if (p.kind === 'hair' || p.kind === 'lash') {
      mat.alphaTest = 0.5;
      mat.side = THREE.DoubleSide;
    }
    matCache.set(key, mat);
    return mat;
  }

  const out = new THREE.Group();
  out.name = 'npc-' + m.id;
  const bones = {};
  const PARENT = {
    root: null, hips: 'root', spine: 'hips', chest: 'spine', neck: 'chest', head: 'neck',
    'shoulder.L': 'chest', 'upperArm.L': 'shoulder.L', 'foreArm.L': 'upperArm.L', 'hand.L': 'foreArm.L',
    'shoulder.R': 'chest', 'upperArm.R': 'shoulder.R', 'foreArm.R': 'upperArm.R', 'hand.R': 'foreArm.R',
    'thigh.L': 'hips', 'shin.L': 'thigh.L', 'foot.L': 'shin.L', 'toe.L': 'foot.L',
    'thigh.R': 'hips', 'shin.R': 'thigh.R', 'foot.R': 'shin.R', 'toe.R': 'foot.R',
  };
  const NAMES = Object.keys(PARENT);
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
  // Opaque parts first, hair and lashes last (the order primitives draw in when sorting ties).
  const order = { skin: 0, teeth: 0, eye: 1, cloth: 2, lash: 3, hair: 4 };
  const parts = [...m.parts].sort((a, b) => order[a.kind] - order[b.kind]);
  for (const p of parts) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(view(Float32Array, p.pos).slice(), 3));
    g.setAttribute('normal', new THREE.BufferAttribute(view(Float32Array, p.nor).slice(), 3));
    g.setAttribute('uv', new THREE.BufferAttribute(view(Float32Array, p.uv).slice(), 2));
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(view(Uint16Array, p.joints).slice(), 4));
    g.setAttribute('skinWeight', new THREE.BufferAttribute(view(Float32Array, p.weights).slice(), 4));
    g.setIndex(new THREE.BufferAttribute(view(Uint32Array, p.index).slice(), 1));
    const sm = new THREE.SkinnedMesh(g, await material(p));
    sm.name = p.name;
    sm.bind(skeleton, new THREE.Matrix4());
    out.add(sm);
  }
  const box = new THREE.Box3().setFromObject(out);
  console.log('bounds', box.min.toArray().map((x) => x.toFixed(2)).join(','), '->', box.max.toArray().map((x) => x.toFixed(2)).join(','));
  const glb = await new GLTFExporter().parseAsync(out, { binary: true });
  const bytes = new Uint8Array(glb);
  let str = '';
  for (let i = 0; i < bytes.length; i += 0x8000) str += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(str);
}

async function previewInPage(glb64) {
  const THREE = await import('three');
  const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
  const bytes = Uint8Array.from(atob(glb64), (c) => c.charCodeAt(0));
  const gltf = await new GLTFLoader().parseAsync(bytes.buffer, '');
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  renderer.setSize(560, 900);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  document.body.appendChild(renderer.domElement);
  const scene = new THREE.Scene();
  scene.background = new THREE.Color('#9aa3ab');
  scene.add(new THREE.HemisphereLight('#dfe8f0', '#5a5048', 1.4));
  const sun = new THREE.DirectionalLight('#fff4e0', 2.6);
  sun.position.set(2, 4, 3);
  scene.add(sun);
  scene.add(gltf.scene);
  const box = new THREE.Box3().setFromObject(gltf.scene);
  const h = box.max.y - box.min.y;
  const cam = new THREE.PerspectiveCamera(30, 560 / 900, 0.1, 50);
  const shots = [];
  for (const [ax, az] of [[0, 1], [1, 0], [0.7, -0.7]]) {
    cam.position.set(ax * 4.2, box.min.y + h * 0.55, az * 4.2);
    cam.lookAt(0, box.min.y + h * 0.5, 0);
    renderer.render(scene, cam);
    shots.push(renderer.domElement.toDataURL('image/png').split(',')[1]);
  }
  // Close-up of the face.
  cam.position.set(0, box.max.y - 0.12, 0.9);
  cam.lookAt(0, box.max.y - 0.14, 0);
  renderer.render(scene, cam);
  shots.push(renderer.domElement.toDataURL('image/png').split(',')[1]);
  // Posed as the game holds a body: limbs hanging straight down (what playerModel.ts re-binds to),
  // then a walking step with bent elbows and knees, to judge the skin weights.
  let skeleton = null;
  gltf.scene.traverse((o) => {
    if (o.isSkinnedMesh) skeleton = o.skeleton;
  });
  const key = (n) => n.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
  const bone = (n) => skeleton.bones.find((b) => key(b.name) === key(n));
  const turnWorld = (b, q) => {
    gltf.scene.updateMatrixWorld(true);
    const bw = b.getWorldQuaternion(new THREE.Quaternion());
    const pw = b.parent.getWorldQuaternion(new THREE.Quaternion());
    b.quaternion.copy(pw.invert().multiply(q.clone().multiply(bw)));
  };
  for (const s of ['L', 'R']) {
    for (const [a, c] of [[`upperArm.${s}`, `foreArm.${s}`], [`foreArm.${s}`, `hand.${s}`], [`thigh.${s}`, `shin.${s}`], [`shin.${s}`, `foot.${s}`]]) {
      gltf.scene.updateMatrixWorld(true);
      const d = bone(c).getWorldPosition(new THREE.Vector3()).sub(bone(a).getWorldPosition(new THREE.Vector3())).normalize();
      turnWorld(bone(a), new THREE.Quaternion().setFromUnitVectors(d, new THREE.Vector3(0, -1, 0)));
    }
  }
  const X = new THREE.Vector3(1, 0, 0);
  const rot = (n, a) => turnWorld(bone(n), new THREE.Quaternion().setFromAxisAngle(X, a));
  rot('upperArm.L', 0.35);
  rot('upperArm.R', -0.3);
  rot('foreArm.L', -0.5);
  rot('foreArm.R', -0.9);
  rot('thigh.L', -0.45);
  rot('shin.L', 0.6);
  rot('thigh.R', 0.25);
  rot('shin.R', 0.2);
  rot('head', 0.2);
  gltf.scene.updateMatrixWorld(true);
  for (const [ax, az] of [[0, 1], [1, 0], [0.7, -0.7]]) {
    cam.position.set(ax * 4.2, box.min.y + h * 0.55, az * 4.2);
    cam.lookAt(0, box.min.y + h * 0.5, 0);
    renderer.render(scene, cam);
    shots.push(renderer.domElement.toDataURL('image/png').split(',')[1]);
  }
  return shots;
}
