// Reads skinned (or plain) meshes out of a parsed binary FBX (scripts/fbx-lib.mjs), in Node,
// without three.js: positions in the bind pose in world space (metres, Y up), per-corner
// normals and UVs, a material per polygon, and skin weights per control point by bone name.
// Character Creator bodies arrive subdivided to millions of corners; three's FBXLoader holds
// all of that as plain JS arrays, so this reads the typed arrays straight from the file.

import { inflateSync } from 'node:zlib';
import { child, objectInfo, propValue, top } from './fbx-lib.mjs';

/** Decoded array property of a node's child (`name`), or null. */
export function arrayOf(node, name) {
  const c = child(node, name);
  if (!c || !c.props.length) return null;
  const p = c.props[0];
  const r = p.raw;
  const len = r.readUInt32LE(0);
  const enc = r.readUInt32LE(4);
  const comp = r.readUInt32LE(8);
  let data = r.subarray(12, 12 + comp);
  if (enc === 1) data = inflateSync(data);
  const bytes = new Uint8Array(data.length);
  bytes.set(data);
  switch (p.type) {
    case 'd': return new Float64Array(bytes.buffer, 0, len);
    case 'f': return new Float32Array(bytes.buffer, 0, len);
    case 'i': return new Int32Array(bytes.buffer, 0, len);
    case 'l': return new BigInt64Array(bytes.buffer, 0, len);
    case 'b': return new Uint8Array(bytes.buffer, 0, len);
    default: throw new Error('not an array: ' + p.type);
  }
}

/** Properties70 of a node as { name: [values...] }. */
export function props70(node) {
  const out = {};
  const p70 = child(node, 'Properties70');
  if (!p70) return out;
  for (const p of p70.children) {
    if (p.name !== 'P') continue;
    const vals = p.props.map(propValue);
    out[vals[0]] = vals.slice(4);
  }
  return out;
}

const str = (n, name) => {
  const c = child(n, name);
  return c ? String(propValue(c.props[0])) : '';
};

// 4x4 column-major helpers (same layout as three.js Matrix4.elements).
export const mat = {
  identity: () => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1],
  mul(a, b) {
    const o = new Array(16).fill(0);
    for (let c = 0; c < 4; c += 1) for (let r = 0; r < 4; r += 1) {
      let s = 0;
      for (let k = 0; k < 4; k += 1) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
    return o;
  },
  point(m, x, y, z) {
    return [m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14]];
  },
  /** Inverse-transpose of the upper 3x3 (row-major 3x3) for normals. */
  normal(m) {
    const [a, b, c, d, e, f, g, h, i] = [m[0], m[4], m[8], m[1], m[5], m[9], m[2], m[6], m[10]];
    const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
    const det = a * A + b * B + c * C || 1;
    // Cofactor matrix / det = inverse transpose.
    return [
      A / det, B / det, C / det,
      -(b * i - c * h) / det, (a * i - c * g) / det, -(a * h - b * g) / det,
      (b * f - c * e) / det, -(a * f - c * d) / det, (a * e - b * d) / det,
    ];
  },
  euler(rx, ry, rz) {
    // FBX default rotation order XYZ: R = Rz * Ry * Rx (degrees).
    const [x, y, z] = [rx, ry, rz].map((v) => (v * Math.PI) / 180);
    const Rx = [1, 0, 0, 0, 0, Math.cos(x), Math.sin(x), 0, 0, -Math.sin(x), Math.cos(x), 0, 0, 0, 0, 1];
    const Ry = [Math.cos(y), 0, -Math.sin(y), 0, 0, 1, 0, 0, Math.sin(y), 0, Math.cos(y), 0, 0, 0, 0, 1];
    const Rz = [Math.cos(z), Math.sin(z), 0, 0, -Math.sin(z), Math.cos(z), 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    return mat.mul(Rz, mat.mul(Ry, Rx));
  },
};

/** Local transform of a Model from its Properties70 (translation, pre-rotation, rotation, scale; pivots ignored). */
function localOf(model) {
  const p = props70(model);
  const t = p['Lcl Translation'] ?? [0, 0, 0];
  const r = p['Lcl Rotation'] ?? [0, 0, 0];
  const s = p['Lcl Scaling'] ?? [1, 1, 1];
  const pre = p.PreRotation ?? [0, 0, 0];
  const T = mat.identity();
  T[12] = t[0]; T[13] = t[1]; T[14] = t[2];
  const S = [s[0], 0, 0, 0, 0, s[1], 0, 0, 0, 0, s[2], 0, 0, 0, 0, 1];
  return mat.mul(T, mat.mul(mat.euler(...pre), mat.mul(mat.euler(...r), S)));
}

/**
 * Everything needed from a character FBX.
 * - `bones`: name -> { parent (name or null), bind (world matrix at bind, file units) }
 * - `meshes`: [{ name, materials: [name], poly: per-corner control point (Int32), polyEnd: Uint8 (1 = last corner of
 *   its polygon), cp: control points (world at bind, file units, Float64 x3), normals per corner (Float32 x3, world),
 *   uv per corner (Float32 x2), matOfPoly (Int32), skin: per control point [[boneName, weight]...] or null }]
 * - `unit`: metres per file unit; `up`: 'y' | 'z'.
 */
export function readCharacter(fbx) {
  const objects = top(fbx, 'Objects');
  const gs = props70(top(fbx, 'GlobalSettings'));
  const unit = (gs.UnitScaleFactor?.[0] ?? 1) / 100;
  const upAxis = gs.UpAxis?.[0] ?? 1;
  const byId = new Map();
  for (const o of objects.children) byId.set(propValue(o.props[0]), o);
  // Connections: child -> parents, parent -> children (in file order).
  const parents = new Map();
  const kids = new Map();
  for (const c of top(fbx, 'Connections').children) {
    const a = propValue(c.props[1]);
    const b = propValue(c.props[2]);
    if (!parents.has(a)) parents.set(a, []);
    parents.get(a).push(b);
    if (!kids.has(b)) kids.set(b, []);
    kids.get(b).push(a);
  }
  const kidsOf = (id, type, cls) => (kids.get(id) ?? []).map((k) => byId.get(k)).filter((o) => o && o.name === type && (cls === undefined || objectInfo(o).cls === cls));
  const modelParent = (id) => (parents.get(id) ?? []).map((p) => byId.get(p)).find((o) => o && o.name === 'Model');

  // World matrices of every Model from the scene graph (fallback where the bind pose has none).
  const worldCache = new Map();
  const worldOf = (o) => {
    const id = propValue(o.props[0]);
    if (worldCache.has(id)) return worldCache.get(id);
    const p = modelParent(id);
    const w = p ? mat.mul(worldOf(p), localOf(o)) : localOf(o);
    worldCache.set(id, w);
    return w;
  };
  const bindPose = new Map();
  for (const o of objects.children) {
    if (o.name !== 'Pose') continue;
    for (const pn of o.children) {
      if (pn.name !== 'PoseNode') continue;
      bindPose.set(propValue(child(pn, 'Node').props[0]), Array.from(arrayOf(pn, 'Matrix')));
    }
  }

  const bones = {};
  for (const o of objects.children) {
    if (o.name !== 'Model') continue;
    const { id, name, cls } = objectInfo(o);
    if (cls !== 'LimbNode' && cls !== 'Null' && cls !== 'Root') continue;
    const p = modelParent(id);
    bones[name] = { id, parent: p ? objectInfo(p).name : null, bind: bindPose.get(id) ?? worldOf(o) };
  }

  const meshes = [];
  for (const o of objects.children) {
    if (o.name !== 'Model' || objectInfo(o).cls !== 'Mesh') continue;
    const { id, name } = objectInfo(o);
    const geo = kidsOf(id, 'Geometry', 'Mesh')[0];
    if (!geo) continue;
    const matNodes = kidsOf(id, 'Material');
    const materials = matNodes.map((m) => objectInfo(m).name);
    // Per material: texture file (base name) by the property it feeds (DiffuseColor, NormalMap, TransparentColor...).
    const materialTex = matNodes.map((m) => {
      const out = {};
      const mid = propValue(m.props[0]);
      for (const c of top(fbx, 'Connections').children) {
        if (propValue(c.props[2]) !== mid || c.props.length < 4) continue;
        const t = byId.get(propValue(c.props[1]));
        if (!t || t.name !== 'Texture') continue;
        const f = child(t, 'RelativeFilename') ?? child(t, 'FileName');
        if (f) out[String(propValue(c.props[3]))] = String(propValue(f.props[0])).split(/[\\/]/).pop();
      }
      return out;
    });
    const gid = propValue(geo.props[0]);
    const verts = arrayOf(geo, 'Vertices');
    const pvi = arrayOf(geo, 'PolygonVertexIndex');
    const n = pvi.length;
    const poly = new Int32Array(n);
    const polyEnd = new Uint8Array(n);
    let polys = 0;
    for (let i = 0; i < n; i += 1) {
      const v = pvi[i];
      if (v < 0) {
        poly[i] = -v - 1;
        polyEnd[i] = 1;
        polys += 1;
      } else poly[i] = v;
    }
    // Skin.
    const skinDef = kidsOf(gid, 'Deformer', 'Skin')[0];
    let skin = null;
    let meshBind = null;
    if (skinDef) {
      skin = new Array(verts.length / 3);
      for (const cl of kidsOf(propValue(skinDef.props[0]), 'Deformer', 'Cluster')) {
        const bone = kidsOf(propValue(cl.props[0]), 'Model')[0];
        if (!bone) continue;
        const bname = objectInfo(bone).name;
        // The file stores Transform in bone space (boneWorld^-1 * meshWorld, whatever the SDK docs say),
        // so the mesh's world matrix at bind is TransformLink * Transform.
        const tr = arrayOf(cl, 'Transform');
        const tl = arrayOf(cl, 'TransformLink');
        if (tr && tl && !meshBind) meshBind = mat.mul(Array.from(tl), Array.from(tr));
        const idx = arrayOf(cl, 'Indexes');
        const w = arrayOf(cl, 'Weights');
        if (!idx || !w) continue;
        for (let k = 0; k < idx.length; k += 1) {
          if (w[k] <= 0) continue;
          (skin[idx[k]] ??= []).push([bname, w[k]]);
        }
      }
    }
    const toWorld = meshBind ?? bindPose.get(id) ?? worldOf(o);
    const cp = new Float64Array(verts.length);
    for (let i = 0; i < verts.length; i += 3) {
      const p = mat.point(toWorld, verts[i], verts[i + 1], verts[i + 2]);
      cp[i] = p[0]; cp[i + 1] = p[1]; cp[i + 2] = p[2];
    }
    // Per-corner layer elements.
    const layer = (elemName, dataName, indexName, size) => {
      const el = geo.children.find((c) => c.name === elemName);
      if (!el) return null;
      const data = arrayOf(el, dataName);
      const index = indexName ? arrayOf(el, indexName) : null;
      const mapping = str(el, 'MappingInformationType');
      const ref = str(el, 'ReferenceInformationType');
      const out = new Float32Array(n * size);
      const keys = new Int32Array(n);
      let pi = 0;
      for (let i = 0; i < n; i += 1) {
        let k;
        if (mapping === 'ByPolygonVertex') k = i;
        else if (mapping === 'ByVertice' || mapping === 'ByVertex' || mapping === 'ByControlPoint') k = poly[i];
        else if (mapping === 'ByPolygon') k = pi;
        else k = 0;
        if (ref === 'IndexToDirect' && index) k = index[k];
        keys[i] = k;
        for (let s = 0; s < size; s += 1) out[i * size + s] = data[k * size + s];
        if (polyEnd[i]) pi += 1;
      }
      out.keys = keys;
      return out;
    };
    const normals = layer('LayerElementNormal', 'Normals', 'NormalsIndex', 3);
    const uv = layer('LayerElementUV', 'UV', 'UVIndex', 2);
    if (normals) {
      const nm = mat.normal(toWorld);
      for (let i = 0; i < n; i += 1) {
        const x = normals[i * 3], y = normals[i * 3 + 1], z = normals[i * 3 + 2];
        const a = nm[0] * x + nm[1] * y + nm[2] * z;
        const b = nm[3] * x + nm[4] * y + nm[5] * z;
        const c = nm[6] * x + nm[7] * y + nm[8] * z;
        const l = Math.hypot(a, b, c) || 1;
        normals[i * 3] = a / l; normals[i * 3 + 1] = b / l; normals[i * 3 + 2] = c / l;
      }
    }
    // Material per polygon.
    const matOfPoly = new Int32Array(polys);
    const mel = geo.children.find((c) => c.name === 'LayerElementMaterial');
    if (mel && str(mel, 'MappingInformationType') === 'ByPolygon') {
      const m = arrayOf(mel, 'Materials');
      for (let i = 0; i < polys; i += 1) matOfPoly[i] = m[i] ?? 0;
    }
    meshes.push({ name, materials, materialTex, poly, polyEnd, cp, normals, uv, matOfPoly, skin });
  }
  return { bones, meshes, unit, up: upAxis === 2 ? 'z' : 'y', embedded: embeddedImages(fbx) };
}

/** Images embedded in the file (Video Content), by base file name. */
export function embeddedImages(fbx) {
  const embedded = new Map();
  for (const o of top(fbx, 'Objects').children) {
    if (o.name !== 'Video') continue;
    const content = child(o, 'Content');
    const rel = child(o, 'RelativeFilename') ?? child(o, 'Filename');
    if (!content || !content.props.length || !rel) continue;
    const bytes = propValue(content.props[0]);
    if (bytes && bytes.length) embedded.set(String(propValue(rel.props[0])).split(/[\\/]/).pop(), bytes);
  }
  return embedded;
}
