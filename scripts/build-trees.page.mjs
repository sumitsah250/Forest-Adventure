// Browser half of scripts/build-trees.mjs: runs in headless Chrome, served by Vite.
//
// A Poly Haven tree carries every leaf and twig as geometry (island_tree_01 alone: 44,000 leaves, 1.6 M
// triangles), far too much to draw hundreds of times. Each tree becomes three levels of detail:
//  - wood: the trunk and the limbs thicker than a per-level limit, simplified with meshoptimizer; thinner
//    twigs leave the geometry and are drawn on the leaf cards instead;
//  - leaves: the leaves (and thin twigs) are grouped into clusters (k-means on their centres), and every
//    cluster becomes one square card facing out of the crown. The cards show real clusters of this tree,
//    rendered from their own leaf and twig geometry into a shared atlas, so the crown keeps the source's
//    leaves, colours and gaps at a few hundred cards.
// Wind weights (aWind, exported as _wind) and ambient occlusion (vertex colour) are baked for the game's
// foliage and bark shaders.

import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { GLTFExporter } from 'three/examples/jsm/exporters/GLTFExporter.js';
import { MeshoptSimplifier } from 'three/examples/jsm/libs/meshopt_simplifier.module.js';

const log = (...a) => console.log(...a);

function mulberry32(a) {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
const pct = (arr, q) => {
  if (!arr.length) return 0;
  const s = Float64Array.from(arr).sort();
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))];
};

// ------------------------------------------------------------------ source

/** Loads a glTF and merges its meshes per material (baked into place, texture transforms baked into the uvs). */
async function loadSource(url, keep) {
  const gltf = await new GLTFLoader().loadAsync(url);
  const scene = gltf.scene;
  scene.updateMatrixWorld(true);
  const re = keep ? new RegExp(keep) : null;
  const byMat = new Map();
  scene.traverse((o) => {
    if (!o.isMesh) return;
    if (re) {
      let n = o;
      let ok = false;
      while (n) {
        if (re.test(n.name || '')) ok = true;
        n = n.parent;
      }
      if (!ok) return;
    }
    let e = byMat.get(o.material);
    if (!e) byMat.set(o.material, (e = []));
    e.push(o);
  });
  const parts = [];
  for (const [mat, meshes] of byMat) {
    let nv = 0;
    let ni = 0;
    for (const m of meshes) {
      nv += m.geometry.attributes.position.count;
      ni += m.geometry.index ? m.geometry.index.count : m.geometry.attributes.position.count;
    }
    const pos = new Float32Array(nv * 3);
    const nor = new Float32Array(nv * 3);
    const uv = new Float32Array(nv * 2);
    const idx = new Uint32Array(ni);
    let uvm = null;
    if (mat.map) {
      mat.map.updateMatrix();
      if (!mat.map.matrix.equals(new THREE.Matrix3())) uvm = mat.map.matrix.clone();
    }
    const v = new THREE.Vector3();
    const t2 = new THREE.Vector2();
    const nm = new THREE.Matrix3();
    let vo = 0;
    let io = 0;
    for (const m of meshes) {
      const g = m.geometry;
      const P = g.attributes.position;
      const N = g.attributes.normal;
      const U = g.attributes.uv;
      nm.getNormalMatrix(m.matrixWorld);
      for (let i = 0; i < P.count; i += 1) {
        v.fromBufferAttribute(P, i).applyMatrix4(m.matrixWorld);
        pos[(vo + i) * 3] = v.x;
        pos[(vo + i) * 3 + 1] = v.y;
        pos[(vo + i) * 3 + 2] = v.z;
        if (N) {
          v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize();
          nor[(vo + i) * 3] = v.x;
          nor[(vo + i) * 3 + 1] = v.y;
          nor[(vo + i) * 3 + 2] = v.z;
        }
        if (U) {
          t2.fromBufferAttribute(U, i);
          if (uvm) t2.applyMatrix3(uvm);
          uv[(vo + i) * 2] = t2.x;
          uv[(vo + i) * 2 + 1] = t2.y;
        }
      }
      if (g.index) for (let k = 0; k < g.index.count; k += 1) idx[io + k] = g.index.getX(k) + vo;
      else for (let k = 0; k < P.count; k += 1) idx[io + k] = vo + k;
      io += g.index ? g.index.count : P.count;
      vo += P.count;
    }
    const leaf = mat.transparent || mat.alphaTest > 0;
    parts.push({ name: mat.name, mat, role: leaf ? 'leaf' : 'wood', pos, nor, uv, idx });
  }
  return parts;
}

/** Connected components by shared vertex index: component id per vertex, and the count. */
function components(idx, nv) {
  const par = new Int32Array(nv);
  for (let i = 0; i < nv; i += 1) par[i] = i;
  const find = (x) => {
    while (par[x] !== x) {
      par[x] = par[par[x]];
      x = par[x];
    }
    return x;
  };
  for (let t = 0; t < idx.length; t += 3) {
    const a = find(idx[t]);
    const b = find(idx[t + 1]);
    const c = find(idx[t + 2]);
    if (b !== a) par[b] = a;
    const c2 = find(c);
    if (c2 !== a) par[c2] = a;
  }
  const id = new Int32Array(nv).fill(-1);
  const comp = new Int32Array(nv);
  let n = 0;
  for (let i = 0; i < nv; i += 1) {
    const r = find(i);
    if (id[r] < 0) id[r] = n++;
    comp[i] = id[r];
  }
  return { comp, n };
}

/** Keeps only the vertices the index uses. */
function compact(src, idx) {
  const nv = src.pos.length / 3;
  const map = new Int32Array(nv).fill(-1);
  let n = 0;
  for (let k = 0; k < idx.length; k += 1) if (map[idx[k]] < 0) map[idx[k]] = n++;
  const pos = new Float32Array(n * 3);
  const nor = new Float32Array(n * 3);
  const uv = new Float32Array(n * 2);
  for (let i = 0; i < nv; i += 1) {
    const j = map[i];
    if (j < 0) continue;
    pos[j * 3] = src.pos[i * 3];
    pos[j * 3 + 1] = src.pos[i * 3 + 1];
    pos[j * 3 + 2] = src.pos[i * 3 + 2];
    nor[j * 3] = src.nor[i * 3];
    nor[j * 3 + 1] = src.nor[i * 3 + 1];
    nor[j * 3 + 2] = src.nor[i * 3 + 2];
    uv[j * 2] = src.uv[i * 2];
    uv[j * 2 + 1] = src.uv[i * 2 + 1];
  }
  const out = new Uint32Array(idx.length);
  for (let k = 0; k < idx.length; k += 1) out[k] = map[idx[k]];
  return { pos, nor, uv, idx: out };
}

/** Eigen-decomposition of a symmetric 3x3 (Jacobi): the unit eigenvector of the smallest eigenvalue. */
function smallestAxis(c) {
  const A = [[c[0], c[1], c[2]], [c[1], c[3], c[4]], [c[2], c[4], c[5]]];
  const V = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  for (let sweep = 0; sweep < 10; sweep += 1) {
    for (const [p, q] of [[0, 1], [0, 2], [1, 2]]) {
      if (Math.abs(A[p][q]) < 1e-14) continue;
      const th = (A[q][q] - A[p][p]) / (2 * A[p][q]);
      const t = (th >= 0 ? 1 : -1) / (Math.abs(th) + Math.sqrt(th * th + 1));
      const cs = 1 / Math.sqrt(t * t + 1);
      const sn = t * cs;
      for (let k = 0; k < 3; k += 1) {
        const akp = A[k][p];
        const akq = A[k][q];
        A[k][p] = cs * akp - sn * akq;
        A[k][q] = sn * akp + cs * akq;
      }
      for (let k = 0; k < 3; k += 1) {
        const apk = A[p][k];
        const aqk = A[q][k];
        A[p][k] = cs * apk - sn * aqk;
        A[q][k] = sn * apk + cs * aqk;
      }
      for (let k = 0; k < 3; k += 1) {
        const vkp = V[k][p];
        const vkq = V[k][q];
        V[k][p] = cs * vkp - sn * vkq;
        V[k][q] = sn * vkp + cs * vkq;
      }
    }
  }
  let m = 0;
  for (let i = 1; i < 3; i += 1) if (A[i][i] < A[m][m]) m = i;
  return new THREE.Vector3(V[0][m], V[1][m], V[2][m]).normalize();
}

/** k-means on points (x,y,z arrays): centres and each point's cluster. */
function kmeans(px, py, pz, N, rand, iters = 9) {
  const E = px.length;
  N = Math.min(N, E);
  const cx = new Float64Array(N);
  const cy = new Float64Array(N);
  const cz = new Float64Array(N);
  const order = Array.from({ length: E }, (_, i) => i);
  for (let i = E - 1; i > 0; i -= 1) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  for (let k = 0; k < N; k += 1) {
    cx[k] = px[order[k]];
    cy[k] = py[order[k]];
    cz[k] = pz[order[k]];
  }
  const assign = new Int32Array(E);
  const sx = new Float64Array(N);
  const sy = new Float64Array(N);
  const sz = new Float64Array(N);
  const cnt = new Int32Array(N);
  for (let it = 0; it < iters; it += 1) {
    for (let i = 0; i < E; i += 1) {
      const x = px[i];
      const y = py[i];
      const z = pz[i];
      let best = 0;
      let bd = Infinity;
      for (let k = 0; k < N; k += 1) {
        const dx = cx[k] - x;
        const dy = cy[k] - y;
        const dz = cz[k] - z;
        const d = dx * dx + dy * dy + dz * dz;
        if (d < bd) {
          bd = d;
          best = k;
        }
      }
      assign[i] = best;
    }
    sx.fill(0);
    sy.fill(0);
    sz.fill(0);
    cnt.fill(0);
    for (let i = 0; i < E; i += 1) {
      const k = assign[i];
      sx[k] += px[i];
      sy[k] += py[i];
      sz[k] += pz[i];
      cnt[k] += 1;
    }
    for (let k = 0; k < N; k += 1) {
      if (cnt[k]) {
        cx[k] = sx[k] / cnt[k];
        cy[k] = sy[k] / cnt[k];
        cz[k] = sz[k] / cnt[k];
      } else {
        const j = Math.floor(rand() * E);
        cx[k] = px[j];
        cy[k] = py[j];
        cz[k] = pz[j];
      }
    }
  }
  return { N, cx, cy, cz, assign };
}

// ------------------------------------------------------------------ tree analysis

/**
 * Prepares one source tree: cuts away the scanned ground under the trunk, moves the trunk base to the origin,
 * and finds the leaf elements (single leaves, leaf cards, twig sprays) and the wood pieces with their thickness.
 */
function analyse(parts, cfg) {
  if (cfg.dropMat) parts = parts.filter((p) => !new RegExp(cfg.dropMat).test(p.name));
  // The scans stand on a disc of sand and pebbles: drop triangles lying at ground level, then loose bits left low.
  if (cfg.groundCut) {
    for (const p of parts) {
      if (p.role !== 'wood') continue;
      const keep = [];
      for (let t = 0; t < p.idx.length; t += 3) {
        const a = p.idx[t];
        const b = p.idx[t + 1];
        const c = p.idx[t + 2];
        if (p.pos[a * 3 + 1] < cfg.groundCut && p.pos[b * 3 + 1] < cfg.groundCut && p.pos[c * 3 + 1] < cfg.groundCut) continue;
        keep.push(a, b, c);
      }
      p.idx = Uint32Array.from(keep);
      const { comp, n } = components(p.idx, p.pos.length / 3);
      const lo = new Float32Array(n).fill(Infinity);
      const hi = new Float32Array(n).fill(-Infinity);
      const tris = new Int32Array(n);
      for (let t = 0; t < p.idx.length; t += 3) tris[comp[p.idx[t]]] += 1;
      for (let k = 0; k < p.idx.length; k += 1) {
        const v = p.idx[k];
        const y = p.pos[v * 3 + 1];
        const c = comp[v];
        lo[c] = Math.min(lo[c], y);
        hi[c] = Math.max(hi[c], y);
      }
      const keep2 = [];
      for (let t = 0; t < p.idx.length; t += 3) {
        const c = comp[p.idx[t]];
        if (hi[c] < 0.3 && tris[c] < 400) continue;
        keep2.push(p.idx[t], p.idx[t + 1], p.idx[t + 2]);
      }
      p.idx = Uint32Array.from(keep2);
    }
  }
  // Trunk base to the origin: the centre of the wood between 0.15 m and 0.6 m up.
  let bx = 0;
  let bz = 0;
  let bn = 0;
  let minY = Infinity;
  for (const p of parts) {
    if (p.role !== 'wood') continue;
    for (let k = 0; k < p.idx.length; k += 1) {
      const v = p.idx[k];
      const y = p.pos[v * 3 + 1];
      minY = Math.min(minY, y);
      if (y > 0.15 && y < 0.6) {
        bx += p.pos[v * 3];
        bz += p.pos[v * 3 + 2];
        bn += 1;
      }
    }
  }
  bx = bn ? bx / bn : 0;
  bz = bn ? bz / bn : 0;
  const dropY = Math.max(0, Math.min(minY, 0.15));
  for (const p of parts) {
    for (let i = 0; i < p.pos.length; i += 3) {
      p.pos[i] -= bx;
      p.pos[i + 1] -= dropY;
      p.pos[i + 2] -= bz;
    }
  }
  // Trunk radius: how far the wood between 0.25 m and 0.6 m up lies from the base (a low quantile, so low limbs
  // reaching out at that height don't fatten it).
  const radial = [];
  for (const p of parts) {
    if (p.role !== 'wood') continue;
    for (let k = 0; k < p.idx.length; k += 1) {
      const v = p.idx[k];
      const y = p.pos[v * 3 + 1];
      if (y > 0.25 && y < 0.6) radial.push(Math.hypot(p.pos[v * 3], p.pos[v * 3 + 2]));
    }
  }
  const trunkRadius = radial.length ? pct(radial, 0.35) : 0.08;

  // Leaf elements.
  const ex = [];
  const ey = [];
  const ez = [];
  const er = [];
  for (const p of parts) {
    if (p.role !== 'leaf') continue;
    const nv = p.pos.length / 3;
    const { comp, n } = components(p.idx, nv);
    const sx = new Float64Array(n);
    const sy = new Float64Array(n);
    const sz = new Float64Array(n);
    const cnt = new Int32Array(n);
    const used = new Uint8Array(nv);
    for (let k = 0; k < p.idx.length; k += 1) used[p.idx[k]] = 1;
    for (let v = 0; v < nv; v += 1) {
      if (!used[v]) continue;
      const c = comp[v];
      sx[c] += p.pos[v * 3];
      sy[c] += p.pos[v * 3 + 1];
      sz[c] += p.pos[v * 3 + 2];
      cnt[c] += 1;
    }
    const base = ex.length;
    const rad = new Float64Array(n);
    for (let c = 0; c < n; c += 1) {
      if (cnt[c]) {
        sx[c] /= cnt[c];
        sy[c] /= cnt[c];
        sz[c] /= cnt[c];
      }
    }
    for (let v = 0; v < nv; v += 1) {
      if (!used[v]) continue;
      const c = comp[v];
      rad[c] = Math.max(rad[c], Math.hypot(p.pos[v * 3] - sx[c], p.pos[v * 3 + 1] - sy[c], p.pos[v * 3 + 2] - sz[c]));
    }
    // Global element ids (components without triangles get one too, never referenced).
    for (let c = 0; c < n; c += 1) {
      ex.push(sx[c]);
      ey.push(sy[c]);
      ez.push(sz[c]);
      er.push(rad[c]);
    }
    p.triElem = new Int32Array(p.idx.length / 3);
    for (let t = 0; t < p.idx.length; t += 3) p.triElem[t / 3] = base + comp[p.idx[t]];
    p.elemUsed = cnt;
    p.elemBase = base;
  }
  const elemLive = new Uint8Array(ex.length);
  for (const p of parts) if (p.role === 'leaf') for (let t = 0; t < p.triElem.length; t += 1) elemLive[p.triElem[t]] = 1;

  // Wood pieces: thickness (mean distance from the piece's main axis), centre and half length. Trunk materials
  // (cfg.keepWood) count as thick throughout: their scraps belong on the trunk, not on a leaf card.
  const keepWood = cfg.keepWood ? new RegExp(cfg.keepWood) : null;
  for (const p of parts) {
    if (p.role !== 'wood') continue;
    p.solid = !!keepWood?.test(p.name);
    const nv = p.pos.length / 3;
    const { comp, n } = components(p.idx, nv);
    const verts = Array.from({ length: n }, () => []);
    const used = new Uint8Array(nv);
    for (let k = 0; k < p.idx.length; k += 1) used[p.idx[k]] = 1;
    for (let v = 0; v < nv; v += 1) if (used[v]) verts[comp[v]].push(v);
    p.comp = comp;
    p.pieces = verts.map((vs) => {
      if (!vs.length) return null;
      let mx = 0;
      let my = 0;
      let mz = 0;
      for (const v of vs) {
        mx += p.pos[v * 3];
        my += p.pos[v * 3 + 1];
        mz += p.pos[v * 3 + 2];
      }
      mx /= vs.length;
      my /= vs.length;
      mz /= vs.length;
      const C = [0, 0, 0, 0, 0, 0];
      for (const v of vs) {
        const x = p.pos[v * 3] - mx;
        const y = p.pos[v * 3 + 1] - my;
        const z = p.pos[v * 3 + 2] - mz;
        C[0] += x * x;
        C[1] += x * y;
        C[2] += x * z;
        C[3] += y * y;
        C[4] += y * z;
        C[5] += z * z;
      }
      let ax = [0.3, 1, 0.2];
      for (let k = 0; k < 24; k += 1) {
        const q = [C[0] * ax[0] + C[1] * ax[1] + C[2] * ax[2], C[1] * ax[0] + C[3] * ax[1] + C[4] * ax[2], C[2] * ax[0] + C[4] * ax[1] + C[5] * ax[2]];
        const l = Math.hypot(...q) || 1;
        ax = q.map((x) => x / l);
      }
      let lo = Infinity;
      let hi = -Infinity;
      let th = 0;
      for (const v of vs) {
        const x = p.pos[v * 3] - mx;
        const y = p.pos[v * 3 + 1] - my;
        const z = p.pos[v * 3 + 2] - mz;
        const t = x * ax[0] + y * ax[1] + z * ax[2];
        lo = Math.min(lo, t);
        hi = Math.max(hi, t);
        th += Math.hypot(x - t * ax[0], y - t * ax[1], z - t * ax[2]);
      }
      return { x: mx, y: my, z: mz, thick: p.solid ? Infinity : th / vs.length, half: (hi - lo) / 2 };
    });
  }

  // Crown: an ellipsoid around the live leaf elements.
  const live = [];
  for (let i = 0; i < ex.length; i += 1) if (elemLive[i]) live.push(i);
  let cxm = 0;
  let czm = 0;
  for (const i of live) {
    cxm += ex[i];
    czm += ez[i];
  }
  cxm /= live.length;
  czm /= live.length;
  const ys = live.map((i) => ey[i]);
  const ylo = pct(ys, 0.03);
  const yhi = pct(ys, 0.97);
  const hd = live.map((i) => Math.hypot(ex[i] - cxm, ez[i] - czm));
  const crown = { x: cxm, y: (ylo + yhi) / 2, z: czm, rx: Math.max(0.2, pct(hd, 0.92)), ry: Math.max(0.2, (yhi - ylo) / 2) };
  let height = 0;
  for (const p of parts) for (let k = 0; k < p.idx.length; k += 1) height = Math.max(height, p.pos[p.idx[k] * 3 + 1]);
  const crownRadius = pct(live.map((i) => Math.hypot(ex[i], ez[i])), 0.9);
  return { parts, ex, ey, ez, er, live, crown, height, crownRadius, trunkRadius };
}

/** Wind weight at a point: none low on the trunk, most at the top and outer edge of the crown. */
function windAt(tree, x, y, z) {
  const H = tree.height;
  const up = clamp((y - 0.22 * H) / (0.78 * H), 0, 1) ** 1.4;
  const out = clamp(Math.hypot(x, z) / Math.max(0.3, tree.crownRadius), 0, 1) ** 1.6 * clamp(y / (0.35 * H), 0, 1);
  return 0.55 * up + 0.45 * out;
}

/** Position in the crown ellipsoid (0 at the centre, 1 on the shell). */
function shellAt(tree, x, y, z) {
  const c = tree.crown;
  return Math.hypot((x - c.x) / c.rx, (y - c.y) / c.ry, (z - c.z) / c.rx);
}

// ------------------------------------------------------------------ level of detail

/** Groups the leaf elements into cards for one level of detail. */
function fitCards(tree, lod, kit, rand) {
  const { ex, ey, ez, er, live, crown } = tree;
  const N = clamp(Math.round(live.length / lod.perCard), lod.minCards ?? 8, lod.maxCards);
  const px = Float64Array.from(live, (i) => ex[i]);
  const py = Float64Array.from(live, (i) => ey[i]);
  const pz = Float64Array.from(live, (i) => ez[i]);
  const km = kmeans(px, py, pz, N, rand);
  const members = Array.from({ length: km.N }, () => []);
  for (let j = 0; j < live.length; j += 1) members[km.assign[j]].push(live[j]);
  const cards = [];
  const UP = new THREE.Vector3(0, 1, 0);
  for (let k = 0; k < km.N; k += 1) {
    const m = members[k];
    if (!m.length) continue;
    const c = new THREE.Vector3(km.cx[k], km.cy[k], km.cz[k]);
    // Outward: the normal of the crown ellipsoid here, tipped up a little.
    const o = new THREE.Vector3((c.x - crown.x) / crown.rx ** 2, (c.y - crown.y) / crown.ry ** 2, (c.z - crown.z) / crown.rx ** 2);
    if (o.lengthSq() < 1e-8) o.set(0, 1, 0);
    o.normalize().add(new THREE.Vector3(0, 0.25, 0)).normalize();
    // The clump's own plane (its flattest axis), turned to face out.
    let p = o.clone();
    if (m.length >= 5) {
      const C = [0, 0, 0, 0, 0, 0];
      for (const i of m) {
        const x = ex[i] - c.x;
        const y = ey[i] - c.y;
        const z = ez[i] - c.z;
        C[0] += x * x;
        C[1] += x * y;
        C[2] += x * z;
        C[3] += y * y;
        C[4] += y * z;
        C[5] += z * z;
      }
      p = smallestAxis(C);
      if (p.dot(o) < 0) p.negate();
    }
    const j = kit.jitter ?? 0.25;
    const n = o.clone().multiplyScalar(1 - kit.orient).addScaledVector(p, kit.orient)
      .add(new THREE.Vector3((rand() - 0.5) * 2 * j, (rand() - 0.5) * 2 * j, (rand() - 0.5) * 2 * j)).normalize();
    const u = UP.clone().addScaledVector(n, -n.dot(UP));
    if (u.lengthSq() < 0.02) u.copy(o).addScaledVector(n, -n.dot(o));
    if (u.lengthSq() < 1e-6) u.set(1, 0, 0).addScaledVector(n, -n.x);
    u.normalize().applyAxisAngle(n, (rand() - 0.5) * 2 * (kit.spin ?? 0.5));
    const r = new THREE.Vector3().crossVectors(u, n).normalize();
    const ext = [];
    for (const i of m) {
      const dx = ex[i] - c.x;
      const dy = ey[i] - c.y;
      const dz = ez[i] - c.z;
      ext.push(Math.max(Math.abs(dx * r.x + dy * r.y + dz * r.z), Math.abs(dx * u.x + dy * u.y + dz * u.z)) + er[i]);
    }
    // A card reaches past its own cluster and shows its neighbours' leaves too: a flat card covers far less of the
    // view than the 3D clump it stands for (and nothing edge-on), and overlapping cards give the crown back its depth.
    const h = Math.max(pct(ext, 0.95), pct(er, 0.5) * 1.2, 0.02) * (lod.reach ?? kit.reach ?? 1.45);
    cards.push({ c, n, u, r, h, count: m.length, shell: shellAt(tree, c.x, c.y, c.z) });
  }
  return cards;
}

/** Picks clusters typical of the outer crown to render into the atlas. */
function pickSamples(cards, count, rand) {
  const counts = cards.map((c) => c.count);
  const lo = pct(counts, 0.35);
  const hi = pct(counts, 0.9);
  let cand = cards.filter((c) => c.count >= lo && c.count <= hi && c.shell > 0.55 && c.shell < 1.15);
  if (cand.length < count) cand = cards.filter((c) => c.count >= lo);
  if (cand.length < count) cand = cards.slice();
  const out = [];
  while (out.length < count && cand.length) out.push(cand.splice(Math.floor(rand() * cand.length), 1)[0]);
  return out;
}

const TILE_VERT = /* glsl */ `
varying vec2 vUv;
varying vec3 vN;
void main() {
  vUv = uv;
  vN = normalize(normalMatrix * normal);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const TILE_FRAG = /* glsl */ `
uniform sampler2D map;
uniform float key;
varying vec2 vUv;
varying vec3 vN;
void main() {
  vec4 c = texture2D(map, vUv);
  // The leaf and twig photographs lie on black, with no alpha in the jpg: key the black out.
  if (key > 0.5 && smoothstep(0.035, 0.11, max(c.r, max(c.g, c.b))) < 0.5) discard;
  float facing = abs(normalize(vN).z);
  float shade = (0.88 + 0.12 * facing) * (1.0 - 0.22 * gl_FragCoord.z);
  gl_FragColor = vec4(c.rgb * shade, 1.0);
}`;

/** Renders one card's cluster (its leaves and its thin twigs) into a T x T RGBA tile (rows bottom to top). */
/**
 * What a card shows: every leaf element and every thin wood piece of this level that lies wholly inside the
 * card's square and within its half-size in depth, and the depth range they span.
 */
function tileContent(tree, card, lod) {
  const { ex, ey, ez, er, live } = tree;
  const { c, n, u, r, h } = card;
  const mark = new Uint8Array(ex.length);
  let dmin = Infinity;
  let dmax = -Infinity;
  for (const i of live) {
    const dx = ex[i] - c.x;
    const dy = ey[i] - c.y;
    const dz = ez[i] - c.z;
    const z = dx * n.x + dy * n.y + dz * n.z;
    if (Math.abs(z) > h * 0.9) continue;
    if (Math.max(Math.abs(dx * r.x + dy * r.y + dz * r.z), Math.abs(dx * u.x + dy * u.y + dz * u.z)) + er[i] > h) continue;
    mark[i] = 1;
    dmin = Math.min(dmin, z - er[i]);
    dmax = Math.max(dmax, z + er[i]);
  }
  const twigs = new Map();
  for (const p of tree.parts) {
    if (p.role !== 'wood') continue;
    p.pieces.forEach((pc, k) => {
      if (!pc || pc.thick >= lod.twig) return;
      const dx = pc.x - c.x;
      const dy = pc.y - c.y;
      const dz = pc.z - c.z;
      const z = dx * n.x + dy * n.y + dz * n.z;
      if (Math.abs(z) > h * 0.9) return;
      if (Math.max(Math.abs(dx * r.x + dy * r.y + dz * r.z), Math.abs(dx * u.x + dy * u.y + dz * u.z)) + pc.half * 0.6 > h) return;
      let set = twigs.get(p);
      if (!set) twigs.set(p, (set = new Set()));
      set.add(k);
      dmin = Math.min(dmin, z - pc.half);
      dmax = Math.max(dmax, z + pc.half);
    });
  }
  if (!Number.isFinite(dmin)) {
    dmin = -h;
    dmax = h;
  }
  return { mark, twigs, dmin, dmax };
}

function renderTile(ctx, tree, card, content, T) {
  const { renderer, rt } = ctx;
  const scene = new THREE.Scene();
  const { mark, twigs } = content;
  const garbage = [];
  for (const p of tree.parts) {
    const tris = [];
    if (p.role === 'leaf') {
      for (let t = 0; t < p.triElem.length; t += 1) if (mark[p.triElem[t]]) tris.push(p.idx[t * 3], p.idx[t * 3 + 1], p.idx[t * 3 + 2]);
    } else {
      const set = twigs.get(p);
      if (!set || !set.size) continue;
      for (let t = 0; t < p.idx.length; t += 3) if (set.has(p.comp[p.idx[t]])) tris.push(p.idx[t], p.idx[t + 1], p.idx[t + 2]);
    }
    if (!tris.length) continue;
    if (!p.gpu) {
      p.gpu = new THREE.BufferGeometry();
      p.gpu.setAttribute('position', new THREE.BufferAttribute(p.pos, 3));
      p.gpu.setAttribute('normal', new THREE.BufferAttribute(p.nor, 3));
      p.gpu.setAttribute('uv', new THREE.BufferAttribute(p.uv, 2));
      const map = p.mat.map;
      if (map) {
        map.colorSpace = THREE.NoColorSpace;
        map.needsUpdate = true;
      }
      p.tileMat = new THREE.ShaderMaterial({
        uniforms: { map: { value: map }, key: { value: p.role === 'leaf' ? 1 : 0 } },
        vertexShader: TILE_VERT,
        fragmentShader: TILE_FRAG,
        side: THREE.DoubleSide,
      });
    }
    const g = new THREE.BufferGeometry();
    for (const k of ['position', 'normal', 'uv']) g.setAttribute(k, p.gpu.getAttribute(k));
    g.setIndex(new THREE.BufferAttribute(Uint32Array.from(tris), 1));
    scene.add(new THREE.Mesh(g, p.tileMat));
    garbage.push(g);
  }
  const h = card.h;
  const D = content.dmax + 1;
  const cam = new THREE.OrthographicCamera(-h, h, h, -h, D - content.dmax - 0.02, D - content.dmin + 0.02);
  cam.position.copy(card.c).addScaledVector(card.n, D);
  cam.up.copy(card.u);
  cam.lookAt(card.c);
  cam.updateMatrixWorld();
  renderer.setRenderTarget(rt);
  renderer.setClearColor(0x000000, 0);
  renderer.clear();
  renderer.render(scene, cam);
  const S = T * 2;
  const big = new Uint8Array(S * S * 4);
  renderer.readRenderTargetPixels(rt, 0, 0, S, S, big);
  renderer.setRenderTarget(null);
  for (const g of garbage) g.dispose();
  // 2x2 down-sample; colour weighted by coverage so edges keep the leaf colour.
  const out = new Uint8Array(T * T * 4);
  for (let y = 0; y < T; y += 1) {
    for (let x = 0; x < T; x += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      let a = 0;
      for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
        const s = ((y * 2 + oy) * S + x * 2 + ox) * 4;
        const w = big[s + 3] / 255;
        r += big[s] * w;
        g += big[s + 1] * w;
        b += big[s + 2] * w;
        a += w;
      }
      const d = (y * T + x) * 4;
      if (a > 0) {
        out[d] = r / a;
        out[d + 1] = g / a;
        out[d + 2] = b / a;
      }
      out[d + 3] = Math.round((a / 4) * 255);
    }
  }
  return out;
}

/** Simplifies wood toward a triangle count (never past the error cap). */
function simplify(m, tris, err, flags) {
  if (m.idx.length / 3 <= tris) return m;
  const nv = m.pos.length / 3;
  const attr = new Float32Array(nv * 5);
  for (let i = 0; i < nv; i += 1) {
    attr[i * 5] = m.nor[i * 3];
    attr[i * 5 + 1] = m.nor[i * 3 + 1];
    attr[i * 5 + 2] = m.nor[i * 3 + 2];
    attr[i * 5 + 3] = m.uv[i * 2];
    attr[i * 5 + 4] = m.uv[i * 2 + 1];
  }
  const [idx] = MeshoptSimplifier.simplifyWithAttributes(m.idx, m.pos, 3, attr, 5, [0.5, 0.5, 0.5, 1, 1], null, Math.max(3, Math.floor(tris) * 3), err, flags);
  return compact(m, idx);
}

/** The wood of one level: pieces at least `twig` thick, simplified, with wind and occlusion. */
function buildWood(tree, lod, kit) {
  const out = [];
  const woods = tree.parts.filter((p) => p.role === 'wood');
  const kept = woods.map((p) => {
    const keep = [];
    for (let t = 0; t < p.idx.length; t += 3) {
      const piece = p.pieces[p.comp[p.idx[t]]];
      if (piece && piece.thick >= lod.twig) keep.push(p.idx[t], p.idx[t + 1], p.idx[t + 2]);
    }
    return keep.length ? compact(p, Uint32Array.from(keep)) : null;
  });
  const total = kept.reduce((s, m) => s + (m ? m.idx.length / 3 : 0), 0);
  woods.forEach((p, i) => {
    let m = kept[i];
    if (!m) return;
    const share = Math.max(60, (lod.woodTris * (m.idx.length / 3)) / Math.max(1, total));
    m = simplify(m, share, lod.err, lod.flags ?? []);
    // Scraps not worth their own draw call (the far level's few remaining twigs).
    if (!m.idx.length || m.idx.length / 3 < (lod.minPartTris ?? 0)) return;
    const nv = m.pos.length / 3;
    const col = new Float32Array(nv * 3);
    const wind = new Float32Array(nv);
    for (let v = 0; v < nv; v += 1) {
      const x = m.pos[v * 3];
      const y = m.pos[v * 3 + 1];
      const z = m.pos[v * 3 + 2];
      const ao = (0.7 + 0.3 * clamp(y / (0.25 * tree.height), 0, 1)) * (shellAt(tree, x, y, z) < 0.8 ? 0.88 : 1);
      col.set([ao, ao, ao], v * 3);
      wind[v] = windAt(tree, x, y, z);
    }
    out.push({ key: woodKey(kit, p.name), pos: m.pos, nor: m.nor, uv: m.uv, idx: m.idx, col, wind });
  });
  return out;
}

function woodKey(kit, name) {
  for (const [re, to] of kit.woodKeys ?? []) if (new RegExp(re).test(name)) return name.replace(new RegExp(re), to);
  return name;
}

/** The leaf cards of one level, each showing a tile of this level from the atlas. */
function buildLeaves(tree, cards, slots, kit, rand) {
  const nCard = cards.length;
  const pos = new Float32Array(nCard * 12);
  const nor = new Float32Array(nCard * 12);
  const uv = new Float32Array(nCard * 8);
  const col = new Float32Array(nCard * 12);
  const wind = new Float32Array(nCard * 4);
  const idx = new Uint32Array(nCard * 6);
  const crown = tree.crown;
  const v = new THREE.Vector3();
  const o = new THREE.Vector3();
  cards.forEach((card, k) => {
    const slot = slots[Math.floor(rand() * slots.length)];
    const corners = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
    corners.forEach(([s, t], q) => {
      v.copy(card.c).addScaledVector(card.r, s * card.h).addScaledVector(card.u, t * card.h);
      const i = k * 4 + q;
      pos.set([v.x, v.y, v.z], i * 3);
      // Crown-volume normal (out of the ellipsoid), blended with the card's own.
      o.set((v.x - crown.x) / crown.rx ** 2, (v.y - crown.y) / crown.ry ** 2, (v.z - crown.z) / crown.rx ** 2);
      if (o.lengthSq() < 1e-8) o.set(0, 1, 0);
      o.normalize().add(new THREE.Vector3(0, 0.3, 0)).normalize().multiplyScalar(1 - kit.cardNormal).addScaledVector(card.n, kit.cardNormal).normalize();
      nor.set([o.x, o.y, o.z], i * 3);
      // glTF uv convention (v = 0 at the image top): t = +1 is the tile's top edge.
      uv.set([s < 0 ? slot.u0 : slot.u1, t > 0 ? slot.v0 : slot.v1], i * 2);
      const shell = clamp(shellAt(tree, v.x, v.y, v.z), 0, 1);
      const ao = (0.64 + 0.36 * shell) * (0.88 + 0.12 * clamp(o.y, 0, 1));
      col.set([ao, ao, ao], i * 3);
      wind[i] = windAt(tree, v.x, v.y, v.z) + 0.12;
    });
    idx.set([k * 4, k * 4 + 1, k * 4 + 2, k * 4, k * 4 + 2, k * 4 + 3], k * 6);
  });
  return { key: 'leaves', pos, nor, uv, idx, col, wind };
}

// ------------------------------------------------------------------ output

function dilate(rgb, alpha, S, x0, y0, T) {
  const filled = new Uint8Array(T * T);
  let sr = 0;
  let sg = 0;
  let sb = 0;
  let sn = 0;
  for (let y = 0; y < T; y += 1) {
    for (let x = 0; x < T; x += 1) {
      const p = (y0 + y) * S + x0 + x;
      if (alpha[p] > 6) {
        filled[y * T + x] = 1;
        sr += rgb[p * 3];
        sg += rgb[p * 3 + 1];
        sb += rgb[p * 3 + 2];
        sn += 1;
      }
    }
  }
  for (let pass = 0; pass < 24; pass += 1) {
    const add = [];
    for (let y = 0; y < T; y += 1) {
      for (let x = 0; x < T; x += 1) {
        if (filled[y * T + x]) continue;
        let r = 0;
        let g = 0;
        let b = 0;
        let n = 0;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= T || ny >= T || !filled[ny * T + nx]) continue;
          const p = (y0 + ny) * S + x0 + nx;
          r += rgb[p * 3];
          g += rgb[p * 3 + 1];
          b += rgb[p * 3 + 2];
          n += 1;
        }
        if (n) add.push(x, y, r / n, g / n, b / n);
      }
    }
    if (!add.length) break;
    for (let k = 0; k < add.length; k += 5) {
      const p = (y0 + add[k + 1]) * S + x0 + add[k];
      rgb[p * 3] = add[k + 2];
      rgb[p * 3 + 1] = add[k + 3];
      rgb[p * 3 + 2] = add[k + 4];
      filled[add[k + 1] * T + add[k]] = 1;
    }
  }
  const mr = sn ? sr / sn : 60;
  const mg = sn ? sg / sn : 70;
  const mb = sn ? sb / sn : 40;
  for (let y = 0; y < T; y += 1) {
    for (let x = 0; x < T; x += 1) {
      if (filled[y * T + x]) continue;
      const p = (y0 + y) * S + x0 + x;
      rgb[p * 3] = mr;
      rgb[p * 3 + 1] = mg;
      rgb[p * 3 + 2] = mb;
    }
  }
}

/** Encodes RGBA pixels as jpg (quality given) or, with quality null, lossless png. */
async function encode(w, h, fill, quality = 0.9) {
  const c = new OffscreenCanvas(w, h);
  const g = c.getContext('2d');
  const img = g.createImageData(w, h);
  fill(img.data);
  g.putImageData(img, 0, 0);
  const blob = await c.convertToBlob(quality === null ? { type: 'image/png' } : { type: 'image/jpeg', quality });
  return b64(new Uint8Array(await blob.arrayBuffer()));
}

function b64(bytes) {
  let s = '';
  for (let k = 0; k < bytes.length; k += 0x8000) s += String.fromCharCode(...bytes.subarray(k, k + 0x8000));
  return btoa(s);
}

async function imageJpeg(image, size, quality = 0.88) {
  const w = Math.min(size, image.width);
  const h = Math.round((image.height / image.width) * w);
  const c = new OffscreenCanvas(w, h);
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(image, 0, 0, w, h);
  const blob = await c.convertToBlob({ type: 'image/jpeg', quality });
  return b64(new Uint8Array(await blob.arrayBuffer()));
}

function meshOf(name, m) {
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.BufferAttribute(m.pos, 3));
  g.setAttribute('normal', new THREE.BufferAttribute(m.nor, 3));
  g.setAttribute('uv', new THREE.BufferAttribute(m.uv, 2));
  g.setAttribute('color', new THREE.BufferAttribute(m.col, 3));
  g.setAttribute('_wind', new THREE.BufferAttribute(m.wind, 1));
  const n = m.pos.length / 3;
  g.setIndex(new THREE.BufferAttribute(n > 65535 ? m.idx : Uint16Array.from(m.idx), 1));
  const mesh = new THREE.Mesh(g, MAT);
  mesh.name = name;
  return mesh;
}
const MAT = new THREE.MeshBasicMaterial({ name: 'tree' });

// ------------------------------------------------------------------ kit

/**
 * Builds one kit (trees sharing a leaf atlas). Returns the GLB, the images and the metadata, base64 encoded.
 * kit: { id, atlas, grid, slots: [per level], orient, cardNormal, woodKeys, woodSize, trees: [{ id, keep, groundCut, dropMat }], lods: [...] }
 */
export async function buildKit(kit, urls) {
  await MeshoptSimplifier.ready;
  const S = kit.atlas;
  const G = kit.grid ?? 4;
  const T = S / G;
  const renderer = new THREE.WebGLRenderer({ antialias: false, alpha: true });
  renderer.setSize(4, 4);
  const rt = new THREE.WebGLRenderTarget(T * 2, T * 2, { depthBuffer: true });
  const ctx = { renderer, rt };
  const rgb = new Uint8Array(S * S * 3);
  const alpha = new Uint8Array(S * S);
  // Atlas slots per level; slot j of a level is rendered from tree (j mod trees).
  const slots = [];
  let sIdx = 0;
  kit.slots.forEach((count, lod) => {
    for (let j = 0; j < count; j += 1, sIdx += 1) {
      const col = sIdx % G;
      const row = Math.floor(sIdx / G);
      const x0 = col * T;
      const y0 = row * T;
      const inset = 1.5;
      slots.push({ lod, j, x0, y0, tree: j % kit.trees.length, u0: (x0 + inset) / S, u1: (x0 + T - inset) / S, v0: (y0 + inset) / S, v1: (y0 + T - inset) / S });
    }
  });
  const group = new THREE.Group();
  const meta = { trees: {}, wood: {}, atlas: S, grid: G };
  const woodImages = new Map();
  for (let ti = 0; ti < kit.trees.length; ti += 1) {
    const cfg = kit.trees[ti];
    const t0 = performance.now();
    const parts = await loadSource(urls[ti], cfg.keep);
    const tree = analyse(parts, cfg);
    log(`  ${cfg.id}: ${tree.live.length} leaf elements, height ${tree.height.toFixed(2)} m, crown r ${tree.crownRadius.toFixed(2)} m, trunk r ${tree.trunkRadius.toFixed(3)} m`);
    for (const p of tree.parts) {
      if (p.role !== 'wood') continue;
      const key = woodKey(kit, p.name);
      if (!woodImages.has(key)) woodImages.set(key, p.mat);
    }
    const rand = mulberry32(1000 + ti * 77);
    const lodsMeta = [];
    for (let li = 0; li < kit.lods.length; li += 1) {
      const lod = kit.lods[li];
      const cards = fitCards(tree, lod, kit, rand);
      // This tree's atlas slots for the level, each rendered from one of its cards (thin twigs included).
      const mine = slots.filter((s) => s.lod === li && s.tree === ti);
      const samples = pickSamples(cards, mine.length, rand);
      samples.forEach((card, q) => {
        const slot = mine[q];
        const tile = renderTile(ctx, tree, card, tileContent(tree, card, lod), T);
        for (let y = 0; y < T; y += 1) {
          // GL rows run bottom to top; the image's run top to bottom.
          const row = slot.y0 + (T - 1 - y);
          for (let x = 0; x < T; x += 1) {
            const s = (y * T + x) * 4;
            const p = row * S + slot.x0 + x;
            rgb[p * 3] = tile[s];
            rgb[p * 3 + 1] = tile[s + 1];
            rgb[p * 3 + 2] = tile[s + 2];
            alpha[p] = tile[s + 3];
          }
        }
      });
      const lodSlots = slots.filter((s) => s.lod === li);
      const leaves = buildLeaves(tree, cards, lodSlots, kit, rand);
      const wood = buildWood(tree, lod, kit);
      const partsMeta = [];
      for (const w of wood) {
        const name = `${cfg.id}|${li}|${w.key}`;
        group.add(meshOf(name, w));
        partsMeta.push({ mesh: name, kind: 'wood', tex: w.key, tris: w.idx.length / 3 });
      }
      const lname = `${cfg.id}|${li}|leaves`;
      group.add(meshOf(lname, leaves));
      partsMeta.push({ mesh: lname, kind: 'leaf', tris: leaves.idx.length / 3 });
      lodsMeta.push({ parts: partsMeta, cards: cards.length, tris: partsMeta.reduce((s, p) => s + p.tris, 0) });
      log(`    lod ${li}: ${cards.length} cards (h~${pct(cards.map((c) => c.h), 0.5).toFixed(2)} m), wood ${wood.map((w) => `${w.key} ${w.idx.length / 3}`).join(', ')}, total ${lodsMeta[li].tris} tris`);
    }
    meta.trees[cfg.id] = {
      height: +tree.height.toFixed(3),
      crownRadius: +tree.crownRadius.toFixed(3),
      trunkRadius: +Math.min(tree.trunkRadius, tree.crownRadius * 0.3).toFixed(3),
      lods: lodsMeta,
    };
    for (const p of tree.parts) p.gpu?.dispose();
    for (const p of tree.parts) p.tileMat?.dispose();
    log(`  ${cfg.id} done in ${((performance.now() - t0) / 1000).toFixed(1)} s`);
  }
  // Atlas: colour bled into the transparent texels (mip levels stay leaf-coloured), alpha separate.
  for (const s of slots) dilate(rgb, alpha, S, s.x0, s.y0, T);
  const images = {};
  images['leaves.jpg'] = await encode(S, S, (d) => {
    for (let p = 0; p < S * S; p += 1) {
      d[p * 4] = rgb[p * 3];
      d[p * 4 + 1] = rgb[p * 3 + 1];
      d[p * 4 + 2] = rgb[p * 3 + 2];
      d[p * 4 + 3] = 255;
    }
  }, 0.9);
  // The mask is mostly empty or solid: lossless png is smaller than jpg here and carries no jpg noise.
  images['leaves_alpha.png'] = await encode(S, S, (d) => {
    for (let p = 0; p < S * S; p += 1) {
      d[p * 4] = d[p * 4 + 1] = d[p * 4 + 2] = alpha[p];
      d[p * 4 + 3] = 255;
    }
  }, null);
  for (const [key, mat] of woodImages) {
    const size = kit.woodSize?.[key] ?? kit.woodSize?.default ?? 512;
    // Colour at full size; relief and roughness at most 512 px.
    const detail = Math.min(size, 512);
    meta.wood[key] = { size };
    if (mat.map?.image) images[`${key}_diff.jpg`] = await imageJpeg(mat.map.image, size);
    if (mat.normalMap?.image) images[`${key}_nor.jpg`] = await imageJpeg(mat.normalMap.image, detail, 0.92);
    if (mat.roughnessMap?.image) images[`${key}_arm.jpg`] = await imageJpeg(mat.roughnessMap.image, detail);
  }
  const glb = await new GLTFExporter().parseAsync(group, { binary: true });
  renderer.dispose();
  rt.dispose();
  return { glb: b64(new Uint8Array(glb)), images, meta };
}
