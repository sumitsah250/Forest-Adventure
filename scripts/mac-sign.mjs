// Building a Mac app on Windows (scripts/build-mac.mjs): reading and writing zips with Unix modes and symlinks
// (a Mac app's frameworks are full of them), ad-hoc code signing, and an independent check of the result.
//
// Ad-hoc signing is what `codesign --sign -` does: every Mach-O gets a code directory (a hash of each 4 KB page,
// plus the bundle's Info.plist and its resource seal), with no certificate behind it. A Mac runs that code; it
// does not vouch for who made it, so a downloaded copy still needs "Open Anyway" the first time (only an Apple
// Developer ID and notarisation remove that). Without it, an Apple-silicon Mac calls the app "damaged".
//
// The layouts (code directory 0x20400, the embedded signature superblob, _CodeSignature/CodeResources with
// Apple's default resource rules) follow Apple's codesign output. checkApp re-reads everything from the bytes,
// separately from the signing code, so a mistake in one shows up in the other.

import { createHash } from 'node:crypto';
import { closeSync, openSync, writeSync } from 'node:fs';
import { crc32, deflateRawSync, inflateRawSync } from 'node:zlib';

const sha256 = (b) => createHash('sha256').update(b).digest();
const sha1 = (b) => createHash('sha1').update(b).digest();

// ================================================================ zip

/**
 * A zip's contents as a tree: path (no trailing slash) → { type: 'file', mode, data } | { type: 'link', target }
 * | { type: 'dir' }. Modes come from Unix-made zips (Electron's own are); no zip64.
 */
export function readZip(buf) {
  let eocd = buf.length - 22;
  while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error('not a zip file');
  const count = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const tree = new Map();
  for (let i = 0; i < count; i++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad zip central directory');
    const unix = buf.readUInt16LE(p + 4) >> 8 === 3;
    const method = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const csize = buf.readUInt32LE(p + 20);
    const usize = buf.readUInt32LE(p + 24);
    const nlen = buf.readUInt16LE(p + 28);
    const xlen = buf.readUInt16LE(p + 30);
    const clen = buf.readUInt16LE(p + 32);
    const ext = buf.readUInt32LE(p + 38);
    const lho = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nlen);
    if (csize === 0xffffffff || usize === 0xffffffff || lho === 0xffffffff) throw new Error('zip64 is not supported');
    const path = name.replace(/\/$/, '');
    const mode = unix ? ext >>> 16 : 0;
    const kind = mode & 0o170000;
    if (kind === 0o040000 || name.endsWith('/')) {
      tree.set(path, { type: 'dir' });
    } else {
      const at = lho + 30 + buf.readUInt16LE(lho + 26) + buf.readUInt16LE(lho + 28);
      const raw = buf.subarray(at, at + csize);
      const data = method === 0 ? Buffer.from(raw) : method === 8 ? inflateRawSync(raw) : null;
      if (!data) throw new Error(`${name}: unsupported compression ${method}`);
      if (data.length !== usize || crc32(data) !== crc) throw new Error(`${name}: corrupt in the zip`);
      if (kind === 0o120000) tree.set(path, { type: 'link', target: data.toString('utf8') });
      else tree.set(path, { type: 'file', mode: kind ? mode : 0o100644, data });
    }
    p += 46 + nlen + xlen + clen;
  }
  return tree;
}

/** Writes a tree as a zip a Mac unpacks faithfully (Unix modes, symlinks, folders), straight to disk. */
export function writeZip(tree, out) {
  for (const path of [...tree.keys()]) {
    for (let i = path.lastIndexOf('/'); i > 0; i = path.lastIndexOf('/', i - 1)) {
      const dir = path.slice(0, i);
      if (!tree.has(dir)) tree.set(dir, { type: 'dir' });
    }
  }
  const now = new Date();
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const fd = openSync(out, 'w');
  let pos = 0;
  const put = (b) => {
    writeSync(fd, b);
    pos += b.length;
  };
  const central = [];
  try {
    for (const path of [...tree.keys()].sort()) {
      const e = tree.get(path);
      const name = Buffer.from(e.type === 'dir' ? `${path}/` : path, 'utf8');
      let body = Buffer.alloc(0);
      let method = 0;
      let mode = 0o40755;
      let usize = 0;
      let crc = 0;
      if (e.type === 'link') {
        body = Buffer.from(e.target, 'utf8');
        mode = 0o120755;
      } else if (e.type === 'file') {
        body = e.data;
        mode = e.mode ?? 0o100644;
        // (Kept with the entry: writing the same tree again does not compress it again.)
        if (e.packed?.of !== e.data) e.packed = { of: e.data, z: deflateRawSync(e.data, { level: 9 }) };
        if (e.packed.z.length < e.data.length) {
          body = e.packed.z;
          method = 8;
        }
      }
      if (e.type !== 'dir') {
        usize = e.type === 'link' ? body.length : e.data.length;
        crc = crc32(e.type === 'link' ? body : e.data);
      }
      const offset = pos;
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(method ? 20 : 10, 4);
      local.writeUInt16LE(0x0800, 6); // names are UTF-8
      local.writeUInt16LE(method, 8);
      local.writeUInt16LE(time, 10);
      local.writeUInt16LE(date, 12);
      local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(body.length, 18);
      local.writeUInt32LE(usize, 22);
      local.writeUInt16LE(name.length, 26);
      put(local);
      put(name);
      put(body);
      central.push({ name, method, crc, csize: body.length, usize, mode, offset, dir: e.type === 'dir' });
    }
    const cdStart = pos;
    for (const c of central) {
      const h = Buffer.alloc(46);
      h.writeUInt32LE(0x02014b50, 0);
      h.writeUInt16LE(0x031e, 4); // made by Unix, zip 3.0: the external attributes hold the mode
      h.writeUInt16LE(c.method ? 20 : 10, 6);
      h.writeUInt16LE(0x0800, 8);
      h.writeUInt16LE(c.method, 10);
      h.writeUInt16LE(time, 12);
      h.writeUInt16LE(date, 14);
      h.writeUInt32LE(c.crc, 16);
      h.writeUInt32LE(c.csize, 20);
      h.writeUInt32LE(c.usize, 24);
      h.writeUInt16LE(c.name.length, 28);
      h.writeUInt32LE(((c.mode << 16) | (c.dir ? 0x10 : 0)) >>> 0, 38);
      h.writeUInt32LE(c.offset, 42);
      put(h);
      put(c.name);
    }
    if (pos > 0xffffffff || central.length > 0xffff) throw new Error('too big for a zip without zip64');
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0);
    end.writeUInt16LE(central.length, 8);
    end.writeUInt16LE(central.length, 10);
    end.writeUInt32LE(pos - cdStart, 12);
    end.writeUInt32LE(cdStart, 16);
    put(end);
  } finally {
    closeSync(fd);
  }
}

// ================================================================ Mach-O

const MH_MAGIC_64 = 0xfeedfacf;
const MH_EXECUTE = 2;
const LC_SEGMENT_64 = 0x19;
const LC_CODE_SIGNATURE = 0x1d;
const CPU_ARM64 = 0x0100000c;
const CSMAGIC_EMBEDDED_SIGNATURE = 0xfade0cc0;
const CSMAGIC_CODEDIRECTORY = 0xfade0c02;
const CSMAGIC_REQUIREMENTS = 0xfade0c01;
const CSMAGIC_BLOBWRAPPER = 0xfade0b01;
const CS_ADHOC = 0x2;
const CS_LINKER_SIGNED = 0x20000;
const PAGE = 4096;
/** An empty requirement set and an empty CMS wrapper: what an ad-hoc signature carries. */
const EMPTY_REQUIREMENTS = Buffer.from('fade0c010000000c00000000', 'hex');
const EMPTY_CMS = Buffer.from('fade0b0100000008', 'hex');

export const isMachO = (b) => b.length >= 4 && b.readUInt32LE(0) === MH_MAGIC_64;
const isOtherCode = (b) => b.length >= 4 && [0xcafebabe, 0xbebafeca, 0xfeedface, 0xcefaedfe].includes(b.readUInt32BE(0));

function loadCommands(buf) {
  const cputype = buf.readUInt32LE(4);
  const filetype = buf.readUInt32LE(12);
  const ncmds = buf.readUInt32LE(16);
  const segs = [];
  let sig = null;
  let o = 32;
  for (let i = 0; i < ncmds; i++) {
    const cmd = buf.readUInt32LE(o);
    const size = buf.readUInt32LE(o + 4);
    if (cmd === LC_SEGMENT_64) {
      segs.push({
        at: o,
        name: buf.toString('latin1', o + 8, o + 24).replace(/\0+$/, ''),
        vmsize: buf.readBigUInt64LE(o + 32),
        fileoff: Number(buf.readBigUInt64LE(o + 40)),
        filesize: Number(buf.readBigUInt64LE(o + 48)),
      });
    }
    if (cmd === LC_CODE_SIGNATURE) sig = { at: o, off: buf.readUInt32LE(o + 8), size: buf.readUInt32LE(o + 12) };
    o += size;
  }
  return { cputype, filetype, segs, sig };
}

const align = (n, a) => Math.ceil(n / a) * a;

/**
 * An unsigned Mach-O (Intel builds come without even the linker's signature): adds an empty LC_CODE_SIGNATURE in
 * the free space after the load commands, pointing at the (16-byte aligned) end of the file, as codesign does.
 */
function withSignatureCommand(buf, identifier) {
  const ncmds = buf.readUInt32LE(16);
  const sizeofcmds = buf.readUInt32LE(20);
  const end = 32 + sizeofcmds;
  // The first byte of content after the header: the lowest non-zero section offset.
  let first = buf.length;
  let o = 32;
  for (let i = 0; i < ncmds; i++) {
    const cmd = buf.readUInt32LE(o);
    if (cmd === LC_SEGMENT_64) {
      const nsects = buf.readUInt32LE(o + 64);
      for (let s = 0; s < nsects; s++) {
        const off = buf.readUInt32LE(o + 72 + s * 80 + 48);
        if (off > 0) first = Math.min(first, off);
      }
    }
    o += buf.readUInt32LE(o + 4);
  }
  if (end + 16 > first || buf.subarray(end, end + 16).some((b) => b !== 0)) {
    throw new Error(`${identifier}: no room after the load commands for a signature`);
  }
  const linkedit = loadCommands(buf).segs.find((s) => s.name === '__LINKEDIT');
  if (!linkedit || linkedit.fileoff + linkedit.filesize !== buf.length) throw new Error(`${identifier}: __LINKEDIT is not last in the file`);
  const sigOff = align(buf.length, 16);
  const out = Buffer.alloc(sigOff);
  buf.copy(out);
  out.writeUInt32LE(LC_CODE_SIGNATURE, end);
  out.writeUInt32LE(16, end + 4);
  out.writeUInt32LE(sigOff, end + 8);
  out.writeUInt32LE(0, end + 12);
  out.writeUInt32LE(ncmds + 1, 16);
  out.writeUInt32LE(sizeofcmds + 16, 20);
  return out;
}

/**
 * Ad-hoc signs a thin 64-bit Mach-O: one with the linker's signature at its end (Electron's arm64 build), or
 * none at all (its Intel build), which gets an LC_CODE_SIGNATURE first.
 * info and resources: the bundle's Info.plist and CodeResources bytes, for a bundle's main executable.
 * Returns the new file and its cdhash (the first 20 bytes of the code directory's SHA-256).
 */
export function signMachO(input, { identifier, info = null, resources = null }) {
  if (!isMachO(input)) throw new Error(`${identifier}: not a 64-bit Mach-O`);
  const buf = loadCommands(input).sig ? input : withSignatureCommand(input, identifier);
  const m = loadCommands(buf);
  const text = m.segs.find((s) => s.name === '__TEXT');
  const linkedit = m.segs.find((s) => s.name === '__LINKEDIT');
  if (!m.sig || !text || !linkedit) throw new Error(`${identifier}: no signature space or segments`);
  if (m.sig.off + m.sig.size !== buf.length || linkedit.fileoff + linkedit.filesize > m.sig.off + m.sig.size || linkedit.fileoff + linkedit.filesize < m.sig.off - 15) {
    throw new Error(`${identifier}: the signature is not at the end of __LINKEDIT and the file`);
  }
  const codeLimit = m.sig.off;
  const nCode = Math.ceil(codeLimit / PAGE);
  const nSpecial = resources ? 3 : 2; // -1 Info.plist, -2 requirements, -3 resources
  const special = { 1: info ? sha256(info) : null, 2: sha256(EMPTY_REQUIREMENTS), 3: resources ? sha256(resources) : null };
  const ident = Buffer.from(`${identifier}\0`, 'utf8');
  const hashOffset = 88 + ident.length + nSpecial * 32;
  const cdLen = hashOffset + nCode * 32;
  const blobs = 3;
  const sbLen = 12 + blobs * 8 + cdLen + EMPTY_REQUIREMENTS.length + EMPTY_CMS.length;
  const dataSize = align(sbLen, 16);

  const out = Buffer.alloc(codeLimit + dataSize);
  buf.copy(out, 0, 0, codeLimit);
  // The signature grows: LC_CODE_SIGNATURE and __LINKEDIT (the last segment) cover the new size.
  out.writeUInt32LE(dataSize, m.sig.at + 12);
  const linkSize = codeLimit + dataSize - linkedit.fileoff;
  out.writeBigUInt64LE(BigInt(linkSize), linkedit.at + 48);
  const page = m.cputype === CPU_ARM64 ? 0x4000 : 0x1000;
  const vm = BigInt(align(linkSize, page));
  if (vm > linkedit.vmsize) out.writeBigUInt64LE(vm, linkedit.at + 32);

  const cd = Buffer.alloc(cdLen);
  cd.writeUInt32BE(CSMAGIC_CODEDIRECTORY, 0);
  cd.writeUInt32BE(cdLen, 4);
  cd.writeUInt32BE(0x20400, 8);
  cd.writeUInt32BE(CS_ADHOC, 12);
  cd.writeUInt32BE(hashOffset, 16);
  cd.writeUInt32BE(88, 20);
  cd.writeUInt32BE(nSpecial, 24);
  cd.writeUInt32BE(nCode, 28);
  cd.writeUInt32BE(codeLimit, 32);
  cd[36] = 32; // hash size
  cd[37] = 2; // SHA-256
  cd[38] = 0; // platform
  cd[39] = 12; // log2 page size
  // 40 spare2, 44 scatter, 48 team, 52 spare3, 56 codeLimit64: all 0
  cd.writeBigUInt64BE(BigInt(text.fileoff), 64);
  cd.writeBigUInt64BE(BigInt(text.filesize), 72);
  cd.writeBigUInt64BE(m.filetype === MH_EXECUTE ? 1n : 0n, 80); // CS_EXECSEG_MAIN_BINARY
  ident.copy(cd, 88);
  for (let s = 1; s <= nSpecial; s++) special[s]?.copy(cd, hashOffset - s * 32);
  for (let i = 0; i < nCode; i++) sha256(out.subarray(i * PAGE, Math.min(codeLimit, (i + 1) * PAGE))).copy(cd, hashOffset + i * 32);

  const sb = out.subarray(codeLimit);
  sb.writeUInt32BE(CSMAGIC_EMBEDDED_SIGNATURE, 0);
  sb.writeUInt32BE(sbLen, 4);
  sb.writeUInt32BE(blobs, 8);
  let at = 12 + blobs * 8;
  [[0, cd], [2, EMPTY_REQUIREMENTS], [0x10000, EMPTY_CMS]].forEach(([type, blob], i) => {
    sb.writeUInt32BE(type, 12 + i * 8);
    sb.writeUInt32BE(at, 16 + i * 8);
    blob.copy(sb, at);
    at += blob.length;
  });
  return { data: out, cdhash: sha256(cd).subarray(0, 20) };
}

// ================================================================ bundles

/** Apple's default resource rules (what codesign writes), v1 and v2. true = weight 1. */
const RULES1 = {
  '^Resources/': true,
  '^Resources/.*\\.lproj/': { optional: true, weight: 1000 },
  '^Resources/.*\\.lproj/locversion.plist$': { omit: true, weight: 1100 },
  '^Resources/Base\\.lproj/': { weight: 1010 },
  '^version.plist$': true,
};
const RULES2 = {
  '.*\\.dSYM($|/)': { weight: 11 },
  '^(.*/)?\\.DS_Store$': { omit: true, weight: 2000 },
  '^(Frameworks|SharedFrameworks|PlugIns|Plug-ins|XPCServices|Helpers|MacOS|Library/(Automator|Spotlight|LoginItems))/': { nested: true, weight: 10 },
  '^.*': true,
  '^Info\\.plist$': { omit: true, weight: 20 },
  '^PkgInfo$': { omit: true, weight: 20 },
  '^Resources/': { weight: 20 },
  '^Resources/.*\\.lproj/': { optional: true, weight: 1000 },
  '^Resources/.*\\.lproj/locversion.plist$': { omit: true, weight: 1100 },
  '^Resources/Base\\.lproj/': { weight: 1010 },
  '^[^/]+$': { nested: true, weight: 10 },
  '^embedded\\.provisionprofile$': { weight: 20 },
  '^version\\.plist$': { weight: 20 },
};

/** The rule that governs a path: the matching one of highest weight (null when none matches). */
function ruleFor(rules, rel) {
  let best = null;
  let bw = -1;
  for (const [re, v] of Object.entries(rules)) {
    if (!new RegExp(re).test(rel)) continue;
    const r = v === true ? { weight: 1 } : { weight: 1, ...v };
    if (r.weight > bw) {
      bw = r.weight;
      best = r;
    }
  }
  return best;
}

const requirementFor = (cdhash) => `cdhash H"${cdhash.toString('hex')}"`;

/** An XML property list, as Apple writes them (sorted keys, tabs). Numbers are reals (rule weights). */
export function plist(obj) {
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const val = (v, n) => {
    const t = '\t'.repeat(n);
    if (v === true) return `${t}<true/>\n`;
    if (v === false) return `${t}<false/>\n`;
    if (Buffer.isBuffer(v)) return `${t}<data>\n${t}${v.toString('base64')}\n${t}</data>\n`;
    if (typeof v === 'number') return `${t}<real>${v}</real>\n`;
    if (typeof v === 'string') return `${t}<string>${esc(v)}</string>\n`;
    const keys = Object.keys(v).sort();
    return `${t}<dict>\n${keys.map((k) => `${t}\t<key>${esc(k)}</key>\n${val(v[k], n + 1)}`).join('')}${t}</dict>\n`;
  };
  return Buffer.from(
    `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0">\n${val(obj, 0)}</plist>\n`,
    'utf8',
  );
}

/** A top-level string from an XML Info.plist. */
export function plistString(xml, key) {
  return new RegExp(`<key>${key}</key>\\s*<string>([^<]*)</string>`).exec(xml.toString('utf8'))?.[1] ?? null;
}

const children = (tree, dir) => [...tree.keys()].filter((p) => p.startsWith(`${dir}/`) && !p.slice(dir.length + 1).includes('/')).map((p) => p.slice(dir.length + 1));

/** _CodeSignature/CodeResources for the bundle whose sealed root is `root` (Contents, or a framework's Versions/A). */
function codeResources(tree, root, exeRel, nested) {
  const bundles = [...nested.keys()].filter((rel) => tree.get(`${root}/${rel}`)?.type === 'dir');
  const inBundle = (rel) => bundles.some((b) => rel === b || rel.startsWith(`${b}/`));
  const files = {};
  const files2 = {};
  for (const [path, e] of tree) {
    if (!path.startsWith(`${root}/`) || e.type === 'dir') continue;
    const rel = path.slice(root.length + 1);
    if (rel === exeRel || rel.startsWith('_CodeSignature/') || inBundle(rel)) continue;
    const r2 = ruleFor(RULES2, rel);
    if (r2 && !r2.omit) {
      if (e.type === 'link') files2[rel] = { symlink: e.target };
      else if (r2.nested) {
        const cd = nested.get(rel);
        if (!cd) throw new Error(`${path}: unsigned code where nested code belongs`);
        files2[rel] = { cdhash: cd, requirement: requirementFor(cd) };
      } else files2[rel] = { hash: sha1(e.data), hash2: sha256(e.data), ...(r2.optional ? { optional: true } : {}) };
    }
    const r1 = ruleFor(RULES1, rel);
    if (r1 && !r1.omit && e.type === 'file') files[rel] = r1.optional ? { hash: sha1(e.data), optional: true } : sha1(e.data);
  }
  for (const b of bundles) files2[b] = { cdhash: nested.get(b), requirement: requirementFor(nested.get(b)) };
  return plist({ files, files2, rules: RULES1, rules2: RULES2 });
}

/**
 * Signs one bundle, inside out: its loose Mach-Os (a framework's Libraries and Helpers), then its seal, then its
 * main executable. `root` is the sealed folder: an app's Contents, or a framework's Versions/A.
 */
function signBundle(tree, root, { infoRel, exeDir, nested = new Map(), identifier }) {
  const info = tree.get(`${root}/${infoRel}`)?.data;
  if (!info) throw new Error(`${root}: no ${infoRel}`);
  const exeName = plistString(info, 'CFBundleExecutable');
  if (!exeName) throw new Error(`${root}/${infoRel}: no CFBundleExecutable`);
  const exeRel = exeDir ? `${exeDir}/${exeName}` : exeName;
  const id = identifier ?? plistString(info, 'CFBundleIdentifier');
  const bundles = [...nested.keys()];
  for (const [path, e] of tree) {
    if (!path.startsWith(`${root}/`) || e.type !== 'file') continue;
    const rel = path.slice(root.length + 1);
    if (rel === exeRel || bundles.some((b) => rel.startsWith(`${b}/`))) continue;
    if (isOtherCode(e.data)) throw new Error(`${path}: fat or 32-bit code is not supported`);
    if (!isMachO(e.data)) continue;
    const name = rel.split('/').pop().replace(/\.[^.]+$/, '');
    const signed = signMachO(e.data, { identifier: name });
    e.data = signed.data;
    if (ruleFor(RULES2, rel)?.nested) nested.set(rel, signed.cdhash);
  }
  const resources = codeResources(tree, root, exeRel, nested);
  tree.set(`${root}/_CodeSignature/CodeResources`, { type: 'file', mode: 0o100644, data: resources });
  const exe = tree.get(`${root}/${exeRel}`);
  if (exe?.type !== 'file') throw new Error(`${root}: no executable ${exeRel}`);
  const signed = signMachO(exe.data, { identifier: id, info, resources });
  exe.data = signed.data;
  return signed.cdhash;
}

/** Ad-hoc signs a whole .app in the tree: frameworks and helper apps first, then the app itself. */
export function signApp(tree, app) {
  const contents = `${app}/Contents`;
  const nested = new Map();
  for (const name of children(tree, `${contents}/Frameworks`).sort()) {
    const path = `${contents}/Frameworks/${name}`;
    if (name.endsWith('.framework')) {
      const current = tree.get(`${path}/Versions/Current`);
      if (current?.type !== 'link') throw new Error(`${path}: no Versions/Current`);
      nested.set(`Frameworks/${name}`, signBundle(tree, `${path}/Versions/${current.target}`, { infoRel: 'Resources/Info.plist' }));
    } else if (name.endsWith('.app')) {
      nested.set(`Frameworks/${name}`, signBundle(tree, `${path}/Contents`, { infoRel: 'Info.plist', exeDir: 'MacOS' }));
    }
  }
  return signBundle(tree, contents, { infoRel: 'Info.plist', exeDir: 'MacOS', nested });
}

// ================================================================ checking

/** A minimal XML plist reader (dict, key, string, data, true, false, real, integer, array). */
export function parsePlist(xml) {
  const s = xml.toString('utf8');
  const re = /<(\/?)(dict|key|string|data|true|false|real|integer|array)(\/?)>/g;
  let m;
  const unesc = (t) => t.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
  const stack = [];
  const keys = [];
  let key = null;
  let root = null;
  const add = (v) => {
    const top = stack[stack.length - 1];
    if (!top) root = v;
    else if (Array.isArray(top)) top.push(v);
    else {
      top[key] = v;
      key = null;
    }
  };
  while ((m = re.exec(s))) {
    const [, close, tag, selfClose] = m;
    if (selfClose) {
      if (tag === 'true') add(true);
      else if (tag === 'false') add(false);
      else if (tag === 'dict') add({});
      else if (tag === 'array') add([]);
      continue;
    }
    if (tag === 'dict' || tag === 'array') {
      if (close) {
        const v = stack.pop();
        key = keys.pop(); // the key this container is the value of
        add(v);
      } else {
        stack.push(tag === 'dict' ? {} : []);
        keys.push(key);
        key = null;
      }
      continue;
    }
    if (close) continue;
    const end = s.indexOf(`</${tag}>`, re.lastIndex);
    const text = s.slice(re.lastIndex, end);
    re.lastIndex = end + tag.length + 3;
    if (tag === 'key') key = unesc(text);
    else if (tag === 'string') add(unesc(text));
    else if (tag === 'data') add(Buffer.from(text.replace(/\s+/g, ''), 'base64'));
    else add(Number(text));
  }
  return root;
}

/** Reads a Mach-O's embedded signature, checking its structure. */
function readSignature(buf, where) {
  const m = loadCommands(buf);
  if (!m.sig) throw new Error(`${where}: not signed`);
  const linkedit = m.segs.find((s) => s.name === '__LINKEDIT');
  const problems = [];
  if (m.sig.off + m.sig.size > buf.length) problems.push('signature runs past the end of the file');
  if (!linkedit || linkedit.fileoff + linkedit.filesize < m.sig.off + m.sig.size) problems.push('__LINKEDIT does not cover the signature');
  if (linkedit && linkedit.vmsize < BigInt(linkedit.filesize)) problems.push('__LINKEDIT vmsize below its filesize');
  const sb = buf.subarray(m.sig.off, m.sig.off + m.sig.size);
  if (sb.readUInt32BE(0) !== CSMAGIC_EMBEDDED_SIGNATURE) throw new Error(`${where}: bad signature magic`);
  const count = sb.readUInt32BE(8);
  const blob = {};
  for (let i = 0; i < count; i++) {
    const type = sb.readUInt32BE(12 + i * 8);
    const off = sb.readUInt32BE(16 + i * 8);
    blob[type] = sb.subarray(off, off + sb.readUInt32BE(off + 4));
  }
  const cd = blob[0];
  if (!cd || cd.readUInt32BE(0) !== CSMAGIC_CODEDIRECTORY) throw new Error(`${where}: no code directory`);
  if (!blob[2] || blob[2].readUInt32BE(0) !== CSMAGIC_REQUIREMENTS) problems.push('no requirement set');
  if (!blob[0x10000] || blob[0x10000].readUInt32BE(0) !== CSMAGIC_BLOBWRAPPER) problems.push('no signature wrapper');
  const flags = cd.readUInt32BE(12);
  const hashOffset = cd.readUInt32BE(16);
  const identOffset = cd.readUInt32BE(20);
  const nSpecial = cd.readUInt32BE(24);
  const nCode = cd.readUInt32BE(28);
  const codeLimit = cd.readUInt32BE(32);
  if (cd[36] !== 32 || cd[37] !== 2 || cd[39] !== 12) problems.push('not SHA-256 over 4 KB pages');
  if (!(flags & CS_ADHOC) || flags & CS_LINKER_SIGNED) problems.push(`flags 0x${flags.toString(16)}: not a full ad-hoc signature`);
  if (codeLimit !== m.sig.off) problems.push('code limit is not the signature offset');
  if (nCode !== Math.ceil(codeLimit / PAGE)) problems.push('wrong number of page hashes');
  for (let i = 0; i < nCode; i++) {
    const h = sha256(buf.subarray(i * PAGE, Math.min(codeLimit, (i + 1) * PAGE)));
    if (!h.equals(cd.subarray(hashOffset + i * 32, hashOffset + (i + 1) * 32))) {
      problems.push(`page ${i} hash differs`);
      break;
    }
  }
  const slot = (n) => (n <= nSpecial ? cd.subarray(hashOffset - n * 32, hashOffset - (n - 1) * 32) : null);
  if (blob[2] && !slot(2)?.equals(sha256(blob[2]))) problems.push('requirements hash differs');
  const execFlags = cd.readBigUInt64BE(80);
  if (m.filetype === MH_EXECUTE && execFlags !== 1n) problems.push('main binary flag missing');
  const ident = cd.toString('utf8', identOffset, cd.indexOf(0, identOffset));
  return { problems, slot, cdhash: sha256(cd).subarray(0, 20), ident, nSpecial };
}

/**
 * Checks a signed .app in a tree the way a Mac's validation does (`codesign --verify --deep --strict`):
 * every Mach-O's page hashes; each bundle's Info.plist and seal bound into its executable; every file sealed,
 * nothing sealed missing, every nested bundle's cdhash. Returns a list of problems (empty when good).
 */
export function checkApp(tree, app) {
  const problems = [];
  const say = (where, list) => list.forEach((p) => problems.push(`${where}: ${p}`));
  const checkBundle = (root, infoRel, exeDir) => {
    const info = tree.get(`${root}/${infoRel}`)?.data;
    const exeRel = (exeDir ? `${exeDir}/` : '') + plistString(info, 'CFBundleExecutable');
    const exe = tree.get(`${root}/${exeRel}`);
    const sealed = tree.get(`${root}/_CodeSignature/CodeResources`)?.data;
    if (!exe || !sealed) {
      problems.push(`${root}: missing ${!exe ? exeRel : 'CodeResources'}`);
      return null;
    }
    const sig = readSignature(exe.data, `${root}/${exeRel}`);
    say(`${root}/${exeRel}`, sig.problems);
    if (sig.nSpecial < 3) problems.push(`${root}: executable does not bind its Info.plist and seal`);
    if (!sig.slot(1)?.equals(sha256(info))) problems.push(`${root}: Info.plist hash differs`);
    if (!sig.slot(3)?.equals(sha256(sealed))) problems.push(`${root}: CodeResources hash differs`);
    if (sig.ident !== plistString(info, 'CFBundleIdentifier')) problems.push(`${root}: identifier ${sig.ident} is not the bundle's`);
    const res = parsePlist(sealed);
    const rules2 = res.rules2;
    const files2 = res.files2;
    const nestedBundles = Object.keys(files2).filter((k) => files2[k].requirement && tree.get(`${root}/${k}`)?.type === 'dir');
    const seen = new Set();
    for (const [path, e] of tree) {
      if (!path.startsWith(`${root}/`) || e.type === 'dir') continue;
      const rel = path.slice(root.length + 1);
      if (rel === exeRel || rel.startsWith('_CodeSignature/') || nestedBundles.some((b) => rel.startsWith(`${b}/`))) continue;
      const rule = ruleFor(rules2, rel);
      if (!rule || rule.omit) continue;
      const seal = files2[rel];
      seen.add(rel);
      if (!seal) {
        problems.push(`${root}: ${rel} is not sealed`);
        continue;
      }
      if (e.type === 'link') {
        if (seal.symlink !== e.target) problems.push(`${root}: link ${rel} differs`);
      } else if (seal.requirement) {
        const s = readSignature(e.data, path);
        say(path, s.problems);
        if (!seal.cdhash.equals(s.cdhash)) problems.push(`${root}: ${rel} cdhash differs`);
        if (seal.requirement !== requirementFor(s.cdhash)) problems.push(`${root}: ${rel} requirement differs`);
      } else {
        if (!seal.hash2?.equals(sha256(e.data))) problems.push(`${root}: ${rel} hash differs`);
        if (isMachO(e.data)) say(path, readSignature(e.data, path).problems);
      }
    }
    for (const [rel, seal] of Object.entries(files2)) {
      if (seen.has(rel) || nestedBundles.includes(rel) || seal.optional) continue;
      problems.push(`${root}: sealed ${rel} is missing`);
    }
    for (const [rel, h] of Object.entries(res.files)) {
      const e = tree.get(`${root}/${rel}`);
      const want = Buffer.isBuffer(h) ? h : h.hash;
      if (!e && !(h.optional)) problems.push(`${root}: v1 sealed ${rel} is missing`);
      else if (e && !want.equals(sha1(e.data))) problems.push(`${root}: v1 ${rel} hash differs`);
    }
    return { sig, nestedBundles, files2 };
  };
  const contents = `${app}/Contents`;
  const top = checkBundle(contents, 'Info.plist', 'MacOS');
  if (!top) return problems;
  for (const b of top.nestedBundles) {
    const path = `${contents}/${b}`;
    let inner;
    if (b.endsWith('.framework')) {
      const current = tree.get(`${path}/Versions/Current`);
      const root = `${path}/Versions/${current?.target}`;
      inner = checkBundle(root, 'Resources/Info.plist', '');
      // A versioned framework's top level holds only its symlinks into Versions/Current.
      for (const name of children(tree, path)) {
        const e = tree.get(`${path}/${name}`);
        if (name === 'Versions') continue;
        if (e.type !== 'link' || !e.target.startsWith('Versions/Current/')) problems.push(`${path}/${name}: unsealed content at the framework's top level`);
        else if (!tree.has(`${root}/${e.target.slice('Versions/Current/'.length)}`)) problems.push(`${path}/${name}: dangling link`);
      }
    } else inner = checkBundle(`${path}/Contents`, 'Info.plist', 'MacOS');
    if (inner && !inner.sig.cdhash.equals(top.files2[b].cdhash)) problems.push(`${b}: cdhash in the app's seal differs`);
  }
  // Every Mach-O anywhere in the app carries a full signature, and is executable.
  for (const [path, e] of tree) {
    if (!path.startsWith(`${app}/`) || e.type !== 'file' || !isMachO(e.data)) continue;
    say(path, readSignature(e.data, path).problems);
    if (!(e.mode & 0o111)) problems.push(`${path}: not executable`);
  }
  return [...new Set(problems)];
}
