// Minimal binary FBX reader / writer (Node), for slimming huge character exports before
// three.js's FBXLoader sees them. Character Creator exports run to hundreds of MB: 4K
// textures embedded in Video nodes, hundreds of facial blend shapes, baked animation.
// FBXLoader parses all of it into memory at once, which this machine can't afford.
//
//   parseFbx(buf)       -> { version, nodes, footerId }   (property bytes are views, not copies)
//   writeFbx(fbx)       -> Buffer
//   propValue(prop)     -> JS value of a scalar / string property (arrays are not decoded)
//
// A node is { name, props: [{ type, raw }], children: [node] }. `raw` is the property's
// encoded bytes after its type code, so untouched properties are written back verbatim.

const HEADER = Buffer.from('Kaydara FBX Binary  \0\x1a\0', 'latin1');

export function parseFbx(buf) {
  if (!buf.subarray(0, 21).equals(HEADER.subarray(0, 21))) throw new Error('not a binary FBX');
  const version = buf.readUInt32LE(23);
  const wide = version >= 7500;
  let off = 27;
  const readNode = () => {
    const end = wide ? Number(buf.readBigUInt64LE(off)) : buf.readUInt32LE(off);
    const nProps = wide ? Number(buf.readBigUInt64LE(off + 8)) : buf.readUInt32LE(off + 4);
    off += wide ? 24 : 12;
    const nameLen = buf[off];
    off += 1;
    if (end === 0) return null;
    const name = buf.toString('latin1', off, off + nameLen);
    off += nameLen;
    const props = [];
    for (let i = 0; i < nProps; i += 1) {
      const type = String.fromCharCode(buf[off]);
      off += 1;
      const start = off;
      switch (type) {
        case 'Y': off += 2; break;
        case 'C': off += 1; break;
        case 'I': case 'F': off += 4; break;
        case 'D': case 'L': off += 8; break;
        case 'S': case 'R': off += 4 + buf.readUInt32LE(off); break;
        case 'f': case 'd': case 'l': case 'i': case 'b': off += 12 + buf.readUInt32LE(off + 8); break;
        default: throw new Error(`unknown FBX property type ${type} at ${off}`);
      }
      props.push({ type, raw: buf.subarray(start, off) });
    }
    const children = [];
    while (off < end) {
      const c = readNode();
      if (c) children.push(c);
    }
    off = end;
    return { name, props, children };
  };
  const nodes = [];
  for (;;) {
    const n = readNode();
    if (!n) break;
    nodes.push(n);
  }
  const footerId = buf.subarray(off, off + 16);
  return { version, nodes, footerId: Buffer.from(footerId) };
}

export function propValue(p) {
  const r = p.raw;
  switch (p.type) {
    case 'Y': return r.readInt16LE(0);
    case 'C': return r[0] !== 0;
    case 'I': return r.readInt32LE(0);
    case 'F': return r.readFloatLE(0);
    case 'D': return r.readDoubleLE(0);
    case 'L': return r.readBigInt64LE(0);
    case 'S': return r.toString('utf8', 4);
    case 'R': return r.subarray(4);
    default: return undefined;
  }
}

/** String property from raw bytes (FBX names use "\0\x01" between name and class). */
export const strProp = (s) => {
  const b = Buffer.from(s, 'utf8');
  const raw = Buffer.alloc(4 + b.length);
  raw.writeUInt32LE(b.length, 0);
  b.copy(raw, 4);
  return { type: 'S', raw };
};

export function writeFbx(fbx) {
  const wide = fbx.version >= 7500;
  const head = wide ? 25 : 13;
  const size = (n) => {
    let s = head + Buffer.byteLength(n.name, 'latin1');
    for (const p of n.props) s += 1 + p.raw.length;
    if (n.children.length) {
      for (const c of n.children) s += size(c);
      s += head; // null record closing the child list
    }
    n._size = s;
    return s;
  };
  let total = 27;
  for (const n of fbx.nodes) total += size(n);
  total += head; // top-level terminator
  const footerStart = total + 16;
  let pad = ((footerStart + 15) & ~15) - footerStart;
  if (pad === 0) pad = 16;
  total += 16 + pad + 4 + 4 + 120 + 16;
  const out = Buffer.alloc(total);
  HEADER.copy(out, 0);
  out.writeUInt32LE(fbx.version, 23);
  let off = 27;
  const writeNode = (n) => {
    const start = off;
    const end = start + n._size;
    let propLen = 0;
    for (const p of n.props) propLen += 1 + p.raw.length;
    if (wide) {
      out.writeBigUInt64LE(BigInt(end), off);
      out.writeBigUInt64LE(BigInt(n.props.length), off + 8);
      out.writeBigUInt64LE(BigInt(propLen), off + 16);
      off += 24;
    } else {
      out.writeUInt32LE(end, off);
      out.writeUInt32LE(n.props.length, off + 4);
      out.writeUInt32LE(propLen, off + 8);
      off += 12;
    }
    out[off] = Buffer.byteLength(n.name, 'latin1');
    off += 1;
    off += out.write(n.name, off, 'latin1');
    for (const p of n.props) {
      out[off] = p.type.charCodeAt(0);
      off += 1;
      p.raw.copy(out, off);
      off += p.raw.length;
    }
    if (n.children.length) {
      for (const c of n.children) writeNode(c);
      off += head; // zeros
    }
    if (off !== end) throw new Error(`size mismatch writing ${n.name}`);
  };
  for (const n of fbx.nodes) writeNode(n);
  off += head;
  fbx.footerId.copy(out, off);
  off += 16 + pad;
  off += 4;
  out.writeUInt32LE(fbx.version, off);
  off += 4 + 120;
  Buffer.from([0xf8, 0x5a, 0x8c, 0x6a, 0xde, 0xf5, 0xd9, 0x7e, 0xec, 0xe9, 0x0c, 0xe3, 0x75, 0x8f, 0x29, 0x0b]).copy(out, off);
  return out;
}

/** Child node by name. */
export const child = (n, name) => n.children.find((c) => c.name === name);
export const top = (fbx, name) => fbx.nodes.find((c) => c.name === name);

/** An object's id, name ("Name\0\x01Class" -> "Name") and class (third property). */
export function objectInfo(n) {
  const id = propValue(n.props[0]);
  const full = n.props[1] ? propValue(n.props[1]) : '';
  const name = typeof full === 'string' ? full.split('\0')[0] : '';
  const cls = n.props[2] ? propValue(n.props[2]) : '';
  return { id, name, cls };
}

/**
 * Slims a parsed FBX in place:
 * - `embedded`: callback(fileName, bytes) for every Video node's embedded Content, which is then dropped;
 * - drops blend shapes (Shape geometries, BlendShape / BlendShapeChannel deformers),
 *   animation (stacks, layers, curve nodes, curves) and the connections that referenced them;
 * - `dropModels(name)`: also drops Model nodes (meshes) by name, with their geometry,
 *   and connections; their materials stay (harmless).
 * Returns what was removed, by kind.
 */
export function slimFbx(fbx, { embedded, dropModel } = {}) {
  const objects = top(fbx, 'Objects');
  const conns = top(fbx, 'Connections');
  const removed = new Set();
  const stats = {};
  const count = (k) => (stats[k] = (stats[k] ?? 0) + 1);
  // Parent/child maps for cascading model removal.
  const childrenOf = new Map();
  for (const c of conns.children) {
    const a = propValue(c.props[1]);
    const b = propValue(c.props[2]);
    if (!childrenOf.has(b)) childrenOf.set(b, []);
    childrenOf.get(b).push(a);
  }
  const byId = new Map();
  for (const o of objects.children) byId.set(propValue(o.props[0]), o);
  const dropTree = (id) => {
    if (removed.has(id)) return;
    removed.add(id);
    for (const k of childrenOf.get(id) ?? []) {
      const o = byId.get(k);
      if (!o) continue;
      // Geometry, skin deformers and clusters go with the mesh; bones (Model) and materials stay.
      if (o.name === 'Geometry' || o.name === 'Deformer') dropTree(k);
    }
  };
  for (const o of objects.children) {
    const { id, name, cls } = objectInfo(o);
    if (o.name === 'Video') {
      const content = child(o, 'Content');
      if (content && content.props.length) {
        const bytes = propValue(content.props[0]);
        const rel = child(o, 'RelativeFilename') ?? child(o, 'Filename');
        const file = rel ? String(propValue(rel.props[0])) : name;
        if (bytes && bytes.length && embedded) embedded(file, bytes);
        content.props = [];
        count('embedded');
      }
    }
    if (o.name === 'Geometry' && cls === 'Shape') { removed.add(id); count('shape'); }
    if (o.name === 'Deformer' && (cls === 'BlendShape' || cls === 'BlendShapeChannel')) { removed.add(id); count(cls); }
    if (/^Animation(Stack|Layer|CurveNode|Curve)$/.test(o.name)) { removed.add(id); count(o.name); }
    if (o.name === 'Model' && cls === 'Mesh' && dropModel?.(name)) { dropTree(id); count('model'); }
  }
  objects.children = objects.children.filter((o) => !removed.has(propValue(o.props[0])));
  conns.children = conns.children.filter((c) => !removed.has(propValue(c.props[1])) && !removed.has(propValue(c.props[2])));
  // Takes refer to animation stacks.
  fbx.nodes = fbx.nodes.filter((n) => n.name !== 'Takes');
  return stats;
}
