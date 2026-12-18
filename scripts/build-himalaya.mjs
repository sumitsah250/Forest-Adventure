// Builds Campus Quest's real landscape around Lamachaur, out to the Annapurna range and Dhaulagiri:
// terrain meshes and surface textures in public/assets/environment/terrain/, read by src/campus/himalaya.ts.
//
//   node --max-old-space-size=4096 scripts/build-himalaya.mjs
//
// Sources (downloads are cached in assets-src/environment/, which is not committed):
//  - Elevation: SRTM 1 arc-second (NASA/USGS, public domain) via the AWS Terrain Tiles (Mapzen/Tilezen,
//    terrarium encoding), zoom 12 over the whole region, 13 over the Annapurnas and 14 round Pokhara.
//  - Surface colour: Copernicus Sentinel-2 L2A surface reflectance, 16 November 2023 (a cloud-free pass with
//    fresh post-monsoon snow), from the AWS Open Data "sentinel-cogs" bucket (Element 84). Contains modified
//    Copernicus Sentinel data 2023. Bands B04/B03/B02 (and B08 near the campus, for the vegetation mask).
//
// Outputs (local metres: x east, z south, y = altitude - campus base, like campusData.json):
//  - terrain.bin + terrain.json: two adaptive meshes (right-triangulated irregular networks, refined until the
//    height error is under about a pixel seen from the campus): `inner` (10 m grid, ±10.24 km) and `outer`
//    (40 m grid, ±81.92 km), each with a high and a low level of detail, split into four bearing chunks.
//  - <region>-albedo.{bc1,jpg}, <region>-normal.{bc5,png}, <region>-data.png for the regions inner (10 m/px),
//    mid (32 m/px, the Annapurnas and the valley) and outer (80 m/px): de-lit surface albedo (BC1/sRGB, with a
//    JPEG fallback), terrain normals (BC5 RG, PNG fallback), and height + vegetation (PNG: R = altitude / 32 m,
//    G = vegetation 0..1).

import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateSync } from 'node:zlib';
import sharp from 'sharp';
import { BC1, BC5, container, encodeBC1, encodeBC5, mipChain, toSrgb } from './bc-encode.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(ROOT, 'assets-src/environment');
const OUT = join(ROOT, 'public/assets/environment/terrain');
const UA = 'campus-quest-terrain-builder/1.0';
const only = new Set(process.argv.slice(2));
const want = (stage) => only.size === 0 || only.has(stage);

const campus = JSON.parse(await readFile(join(ROOT, 'src/campus/campusData.json'), 'utf8'));
const { lat: LAT0, lon: LON0 } = campus.origin;
const BASE = campus.elevation.base;
const KX = 111320 * Math.cos((LAT0 * Math.PI) / 180);
const KZ = 110574;
const latOf = (z) => LAT0 - z / KZ;
const lonOf = (x) => LON0 + x / KX;
/** The campus's eye level (game y) the meshes are refined for. */
const EYE_Y = 76;

const log = (...a) => console.log(`[${(process.uptime()).toFixed(0).padStart(4)} s]`, ...a);

// ------------------------------------------------------------------ downloads

async function cachedFetch(file, url, headers = {}) {
  if (existsSync(file)) return readFile(file);
  for (let attempt = 0; ; attempt += 1) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, ...headers } });
      if (r.status === 404 || r.status === 403) return null;
      if (!r.ok) throw new Error(`${r.status} ${url}`);
      const b = Buffer.from(await r.arrayBuffer());
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, b);
      return b;
    } catch (e) {
      if (attempt >= 5) throw e;
      await new Promise((res) => setTimeout(res, 1500 * (attempt + 1)));
    }
  }
}

async function pool(items, n, fn) {
  let i = 0;
  let done = 0;
  const workers = Array.from({ length: n }, async () => {
    while (i < items.length) {
      const k = i;
      i += 1;
      await fn(items[k], k);
      done += 1;
      if (done % 50 === 0) log(`  ${done}/${items.length}`);
    }
  });
  await Promise.all(workers);
}

// ------------------------------------------------------------------ elevation (terrarium tiles)

class Dem {
  constructor(z) {
    this.z = z;
    this.n = 2 ** z;
    this.tiles = new Map();
  }
  gx(lon) {
    return ((lon + 180) / 360) * this.n * 256;
  }
  gy(lat) {
    const r = (lat * Math.PI) / 180;
    return ((1 - Math.log(Math.tan(r) + 1 / Math.cos(r)) / Math.PI) / 2) * this.n * 256;
  }
  /** Downloads and decodes every tile covering local x0..x1, z0..z1 (metres). */
  async load(x0, x1, z0, z1) {
    const tx0 = Math.floor(this.gx(lonOf(x0)) / 256) - 1;
    const tx1 = Math.floor(this.gx(lonOf(x1)) / 256) + 1;
    const ty0 = Math.floor(this.gy(latOf(z0)) / 256) - 1;
    const ty1 = Math.floor(this.gy(latOf(z1)) / 256) + 1;
    const list = [];
    for (let ty = ty0; ty <= ty1; ty += 1) for (let tx = tx0; tx <= tx1; tx += 1) if (!this.tiles.has(tx * 65536 + ty)) list.push([tx, ty]);
    log(`elevation z${this.z}: ${list.length} tiles`);
    await pool(list, 8, async ([tx, ty]) => {
      const buf = await cachedFetch(join(CACHE, 'dem', `${this.z}`, `${tx}`, `${ty}.png`), `https://s3.amazonaws.com/elevation-tiles-prod/terrarium/${this.z}/${tx}/${ty}.png`);
      if (!buf) return;
      const { data, info } = await sharp(buf).raw().toBuffer({ resolveWithObject: true });
      const h = new Float32Array(256 * 256);
      const c = info.channels;
      for (let i = 0; i < 256 * 256; i += 1) h[i] = data[i * c] * 256 + data[i * c + 1] + data[i * c + 2] / 256 - 32768;
      fillVoids(h, this.z);
      this.tiles.set(tx * 65536 + ty, h);
    });
  }
  px(ix, iy) {
    const key = (ix >> 8) * 65536 + (iy >> 8);
    if (key !== this.lastKey) {
      this.lastKey = key;
      this.last = this.tiles.get(key);
    }
    return this.last ? this.last[(iy & 255) * 256 + (ix & 255)] : 0;
  }
  /** Altitude (m) at local x, z: bicubic (Catmull-Rom) on the tile mosaic. */
  at(x, z) {
    const fx = this.gx(lonOf(x)) - 0.5;
    const fy = this.gy(latOf(z)) - 0.5;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = fx - ix;
    const ty = fy - iy;
    const w = (t) => [((-t + 2) * t - 1) * t * 0.5, ((3 * t - 5) * t * t + 2) * 0.5, ((-3 * t + 4) * t + 1) * t * 0.5, (t - 1) * t * t * 0.5];
    const wx = w(tx);
    const wy = w(ty);
    let s = 0;
    for (let j = 0; j < 4; j += 1) {
      let r = 0;
      for (let i = 0; i < 4; i += 1) r += wx[i] * this.px(ix - 1 + i, iy - 1 + j);
      s += wy[j] * r;
    }
    return s;
  }
}

/** Running maximum along rows (`horiz`) or columns of a 256x256 tile, window ±r: O(n) with a deque. */
function runMax(src, out, r, horiz) {
  const q = new Int32Array(256);
  for (let l = 0; l < 256; l += 1) {
    const at = (i) => (horiz ? l * 256 + i : i * 256 + l);
    let qh = 0, qt = 0, next = 0;
    for (let i = 0; i < 256; i += 1) {
      const hi = Math.min(255, i + r);
      while (next <= hi) {
        const v = src[at(next)];
        while (qt > qh && src[at(q[qt - 1])] <= v) qt -= 1;
        q[qt] = next;
        qt += 1;
        next += 1;
      }
      while (q[qh] < i - r) qh += 1;
      out[at(i)] = src[at(q[qh])];
    }
  }
}

/** Metres a terrarium pixel spans at zoom z (at the campus's latitude). */
const pixelMetres = (z) => (40075016 * Math.cos((LAT0 * Math.PI) / 180)) / 2 ** z / 256;

/**
 * The source's holes, filled. Two kinds:
 *  - voids: pixels of 0, 0, 0 (-32768 m), e.g. a column along 84°E where two SRTM source tiles meet;
 *  - gaps stored as heights: patches of 0..2000 m (smeared round their edges by the tiles' resampling) inside the
 *    high faces, a few hundred metres across: below Machhapuchhre's summit, on Annapurna II and Lamjung, by
 *    Manaslu. Seen from the valley their walls stood up as white curtains. A pixel is one if it lies more than
 *    2000 m below the highest point within 600 m (no real slope keeps that up: 67-73°); each patch then takes in
 *    its ramp (up to 250 m on, pixels still 400 m under that highest point).
 * Each is filled from the good pixels along its row and its column (linear, the two averaged, nearer counting
 * more), then relaxed toward its neighbours' mean so the fill has no streaks.
 */
function fillVoids(h, z) {
  const pm = pixelMetres(z);
  const bad = new Uint8Array(65536);
  for (let k = 0; k < 65536; k += 1) if (!(h[k] > -500)) bad[k] = 1;
  // The highest point within 600 m (square window), voids not counted.
  const r = Math.max(2, Math.round(600 / pm));
  const lifted = Float32Array.from(h, (v, k) => (bad[k] ? -1e9 : v));
  const rows = new Float32Array(65536);
  const top = new Float32Array(65536);
  runMax(lifted, rows, r, true);
  runMax(rows, top, r, false);
  let pits = 0;
  for (let k = 0; k < 65536; k += 1) {
    if (!bad[k] && top[k] - h[k] > 2000) {
      bad[k] = 2;
      pits += 1;
    }
  }
  if (pits) {
    // Grow each patch over its ramp: up to 250 m, into pixels well below the high ground round them.
    const grow = Math.max(2, Math.round(250 / pm));
    let edge = [];
    for (let k = 0; k < 65536; k += 1) if (bad[k] === 2) edge.push(k);
    for (let s = 0; s < grow && edge.length; s += 1) {
      const next = [];
      for (const k of edge) {
        const x = k & 255, y = k >> 8;
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const xx = x + dx, yy = y + dy;
          if (xx < 0 || yy < 0 || xx > 255 || yy > 255) continue;
          const j = yy * 256 + xx;
          if (!bad[j] && top[j] - h[j] > 400) {
            bad[j] = 2;
            next.push(j);
          }
        }
      }
      edge = next;
    }
  }
  const src = h.slice();
  const holes = [];
  for (let y = 0; y < 256; y += 1) {
    for (let x = 0; x < 256; x += 1) {
      const k = y * 256 + x;
      if (!bad[k]) continue;
      holes.push(k);
      let sum = 0, wsum = 0;
      for (const [dx, dy] of [[1, 0], [0, 1]]) {
        let a = -1, b = -1, da = 0, db = 0;
        for (let s = 1; s < 256 && a < 0; s += 1) { const xx = x - dx * s, yy = y - dy * s; if (xx < 0 || yy < 0) break; if (!bad[yy * 256 + xx]) { a = yy * 256 + xx; da = s; } }
        for (let s = 1; s < 256 && b < 0; s += 1) { const xx = x + dx * s, yy = y + dy * s; if (xx > 255 || yy > 255) break; if (!bad[yy * 256 + xx]) { b = yy * 256 + xx; db = s; } }
        let v = null, span = 0;
        if (a >= 0 && b >= 0) { v = (src[a] * db + src[b] * da) / (da + db); span = da + db; }
        else if (a >= 0) { v = src[a]; span = da * 2; }
        else if (b >= 0) { v = src[b]; span = db * 2; }
        if (v != null) { sum += v / span; wsum += 1 / span; }
      }
      h[k] = wsum ? sum / wsum : 0;
    }
  }
  // Relaxed toward the neighbours' mean (the good pixels round each hole hold it in place).
  for (let it = 0; it < 80 && holes.length; it += 1) {
    for (const k of holes) {
      const x = k & 255, y = k >> 8;
      let s = 0, c = 0;
      if (x > 0) { s += h[k - 1]; c += 1; }
      if (x < 255) { s += h[k + 1]; c += 1; }
      if (y > 0) { s += h[k - 256]; c += 1; }
      if (y < 255) { s += h[k + 256]; c += 1; }
      h[k] = s / c;
    }
  }
  // Pits: single pixels far below all round them (there are some near Phewa Tal's outlet, hundreds of metres deep).
  const fixed = h.slice();
  const nb = [];
  for (let y = 0; y < 256; y += 1) {
    for (let x = 0; x < 256; x += 1) {
      nb.length = 0;
      for (let j = -1; j <= 1; j += 1) for (let i = -1; i <= 1; i += 1) {
        if ((i || j) && x + i >= 0 && x + i < 256 && y + j >= 0 && y + j < 256) nb.push(h[(y + j) * 256 + x + i]);
      }
      nb.sort((a, b) => a - b);
      const med = nb[nb.length >> 1];
      if (h[y * 256 + x] < med - 80) fixed[y * 256 + x] = med;
    }
  }
  h.set(fixed);
}

// ------------------------------------------------------------------ Sentinel-2 (cloud-optimised GeoTIFFs)

/** WGS84 latitude/longitude to UTM easting/northing in `zone` (northern hemisphere). */
function utm(lat, lon, zone) {
  const a = 6378137;
  const f = 1 / 298.257223563;
  const k0 = 0.9996;
  const e2 = f * (2 - f);
  const ep2 = e2 / (1 - e2);
  const phi = (lat * Math.PI) / 180;
  const lam = (lon * Math.PI) / 180;
  const lam0 = (((zone - 1) * 6 - 180 + 3) * Math.PI) / 180;
  const s = Math.sin(phi);
  const c = Math.cos(phi);
  const N = a / Math.sqrt(1 - e2 * s * s);
  const T = (s / c) ** 2;
  const C = ep2 * c * c;
  const A = c * (lam - lam0);
  const e4 = e2 * e2;
  const e6 = e4 * e2;
  const M = a * ((1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * phi - ((3 * e2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * phi)
    + ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * phi) - ((35 * e6) / 3072) * Math.sin(6 * phi));
  const E = k0 * N * (A + ((1 - T + C) * A ** 3) / 6 + ((5 - 18 * T + T * T + 72 * C - 58 * ep2) * A ** 5) / 120) + 500000;
  const Nn = k0 * (M + N * (s / c) * ((A * A) / 2 + ((5 - T + 9 * C + 4 * C * C) * A ** 4) / 24 + ((61 - 58 * T + T * T + 600 * C - 330 * ep2) * A ** 6) / 720));
  return [E, Nn];
}

/** A remote cloud-optimised GeoTIFF: one band, uint16, DEFLATE with horizontal predictor, tiled, with overviews. */
class Cog {
  constructor(url, dir) {
    this.url = url;
    this.dir = dir;
    this.tiles = new Map();
  }
  async open() {
    try {
      return this.parse(await cachedFetch(join(this.dir, 'head64k.bin'), this.url, { Range: 'bytes=0-65535' }));
    } catch (e) {
      if (!/larger/.test(e.message)) throw e;
      return this.parse(await cachedFetch(join(this.dir, 'head1m.bin'), this.url, { Range: 'bytes=0-1048575' }));
    }
  }
  parse(head) {
    if (!head) throw new Error(`missing: ${this.url}`);
    if (head.toString('ascii', 0, 2) !== 'II' || head.readUInt16LE(2) !== 42) throw new Error(`not a little-endian TIFF: ${this.url}`);
    const SIZE = { 3: 2, 4: 4, 16: 8 };
    const read = (type, o) => (type === 3 ? head.readUInt16LE(o) : type === 4 ? head.readUInt32LE(o) : Number(head.readBigUInt64LE(o)));
    this.levels = [];
    let off = head.readUInt32LE(4);
    while (off) {
      const count = head.readUInt16LE(off);
      const tags = {};
      for (let i = 0; i < count; i += 1) {
        const e = off + 2 + i * 12;
        const tag = head.readUInt16LE(e);
        const type = head.readUInt16LE(e + 2);
        const n = head.readUInt32LE(e + 4);
        // Only the image layout tags (the GeoTIFF keys, doubles and strings, aren't needed: the STAC item gives the grid).
        if (![256, 257, 258, 259, 277, 317, 322, 323, 324, 325].includes(tag) || !SIZE[type]) continue;
        const size = SIZE[type] * n;
        const at = size <= 4 ? e + 8 : head.readUInt32LE(e + 8);
        if (at + size > head.length) throw new Error('TIFF header larger than the range read');
        tags[tag] = n === 1 ? read(type, at) : Array.from({ length: n }, (_, k) => read(type, at + k * SIZE[type]));
      }
      const lvl = { w: tags[256], h: tags[257], tw: tags[322], th: tags[323], spp: tags[277] ?? 1, bits: Array.isArray(tags[258]) ? tags[258][0] : tags[258], comp: tags[259], pred: tags[317] ?? 1, offsets: [].concat(tags[324]), counts: [].concat(tags[325]) };
      if (lvl.comp !== 8 || lvl.spp !== 1 || lvl.bits !== 16) throw new Error(`unsupported TIFF level (compression ${lvl.comp}, ${lvl.spp} samples, ${lvl.bits} bits)`);
      lvl.across = Math.ceil(lvl.w / lvl.tw);
      this.levels.push(lvl);
      off = head.readUInt32LE(off + 2 + count * 12);
    }
    return this;
  }
  async fetchTile(l, tx, ty) {
    const key = `${l}/${tx}/${ty}`;
    if (this.tiles.has(key)) return;
    const lvl = this.levels[l];
    const i = ty * lvl.across + tx;
    const o = lvl.offsets[i];
    const n = lvl.counts[i];
    if (!n) {
      this.tiles.set(key, null);
      return;
    }
    const buf = await cachedFetch(join(this.dir, `${l}`, `${tx}_${ty}.bin`), this.url, { Range: `bytes=${o}-${o + n - 1}` });
    const raw = inflateSync(buf);
    const px = new Uint16Array(lvl.tw * lvl.th);
    for (let k = 0; k < px.length; k += 1) px[k] = raw[k * 2] | (raw[k * 2 + 1] << 8);
    if (lvl.pred === 2) {
      for (let y = 0; y < lvl.th; y += 1) for (let x = 1; x < lvl.tw; x += 1) px[y * lvl.tw + x] = (px[y * lvl.tw + x] + px[y * lvl.tw + x - 1]) & 0xffff;
    }
    this.tiles.set(key, px);
  }
  /** Pixel value at integer pixel (x, y) of level l (0 = nodata or not loaded). */
  px(l, x, y) {
    const lvl = this.levels[l];
    if (x < 0 || y < 0 || x >= lvl.w || y >= lvl.h) return 0;
    const t = this.tiles.get(`${l}/${Math.floor(x / lvl.tw)}/${Math.floor(y / lvl.th)}`);
    return t ? t[(y % lvl.th) * lvl.tw + (x % lvl.tw)] : 0;
  }
}

const SCENES = [
  // Zone 44 first: the campus and the Annapurnas west of 84°E are in it.
  { id: 'S2A_44RQS_20231116_0_L2A', zone: 44, path: '44/R/QS', e0: 699960, n0: 3200040 },
  { id: 'S2A_45RTM_20231116_0_L2A', zone: 45, path: '45/R/TM', e0: 199980, n0: 3200040 },
  { id: 'S2A_44RQR_20231116_0_L2A', zone: 44, path: '44/R/QR', e0: 699960, n0: 3100020 },
  { id: 'S2A_45RTL_20231116_0_L2A', zone: 45, path: '45/R/TL', e0: 199980, n0: 3100020 },
  { id: 'S2A_44RQT_20231116_0_L2A', zone: 44, path: '44/R/QT', e0: 699960, n0: 3300000 },
  { id: 'S2A_45RTN_20231116_0_L2A', zone: 45, path: '45/R/TN', e0: 199980, n0: 3300000 },
];
const BANDS = { red: 'B04', green: 'B03', blue: 'B02', nir: 'B08' };
/** Sun at the time of the pass (STAC view:sun_azimuth / view:sun_elevation): bakes these shadows into the image. */
const IMAGE_SUN = { azimuth: 161, elevation: 41 };

async function openScenes(bands) {
  for (const s of SCENES) {
    s.cogs = {};
    for (const b of bands) {
      // Near-infrared only for the campus's own scene (the vegetation mask round Pokhara).
      if (b === 'nir' && s !== SCENES[0]) continue;
      const url = `https://sentinel-cogs.s3.us-west-2.amazonaws.com/sentinel-s2-l2a-cogs/${s.path}/2023/11/${s.id}/${BANDS[b]}.tif`;
      try {
        s.cogs[b] = await new Cog(url, join(CACHE, 's2', s.id, BANDS[b])).open();
      } catch (e) {
        log(`  ${s.id} ${BANDS[b]}: ${e.message}`);
      }
    }
  }
}

/** Scene pixel coordinates (level l) of local x, z. */
function scenePx(s, l, x, z) {
  const [E, N] = utm(latOf(z), lonOf(x), s.zone);
  const cog = s.cogs.red;
  const res = (10 * cog.levels[0].w) / cog.levels[l].w;
  return [(E - s.e0) / res - 0.5, (s.n0 - N) / res - 0.5];
}

/** Downloads the tiles (level l, bands) a region needs. */
async function prefetchImagery(region, l, bands) {
  const jobs = new Map();
  const step = region.res * 8;
  for (let z = region.z0; z <= region.z0 + region.h * region.res; z += step) {
    for (let x = region.x0; x <= region.x0 + region.w * region.res; x += step) {
      for (const s of SCENES) {
        if (!s.cogs.red) continue;
        const [px, py] = scenePx(s, l, x, z);
        const lvl = s.cogs.red.levels[l];
        if (px < -2 || py < -2 || px > lvl.w + 1 || py > lvl.h + 1) continue;
        for (const [dx, dy] of [[-2, -2], [2, -2], [-2, 2], [2, 2], [0, 0]]) {
          const tx = Math.floor((px + dx) / lvl.tw);
          const ty = Math.floor((py + dy) / lvl.th);
          if (tx < 0 || ty < 0 || tx >= lvl.across || ty >= Math.ceil(lvl.h / lvl.th)) continue;
          for (const b of bands) if (s.cogs[b]) jobs.set(`${s.id}/${b}/${tx}/${ty}`, [s.cogs[b], tx, ty]);
        }
      }
    }
  }
  log(`imagery for ${region.name} (level ${l}): ${jobs.size} tiles`);
  await pool([...jobs.values()], 6, ([cog, tx, ty]) => cog.fetchTile(l, tx, ty));
}

/** Surface reflectance [r, g, b, nir] at local x, z (bilinear), or null where no scene has data. */
function reflectance(l, x, z, bands) {
  for (const s of SCENES) {
    if (!s.cogs.red) continue;
    const [px, py] = scenePx(s, l, x, z);
    const ix = Math.floor(px);
    const iy = Math.floor(py);
    const fx = px - ix;
    const fy = py - iy;
    const out = [];
    let ok = true;
    for (const b of bands) {
      const c = s.cogs[b];
      if (!c) {
        out.push(null);
        continue;
      }
      const a = c.px(l, ix, iy), bb = c.px(l, ix + 1, iy), cc = c.px(l, ix, iy + 1), d = c.px(l, ix + 1, iy + 1);
      if (!a || !bb || !cc || !d) {
        ok = false;
        break;
      }
      const v = (a * (1 - fx) + bb * fx) * (1 - fy) + (cc * (1 - fx) + d * fx) * fy;
      // Reflectance x 10000. (The STAC items list an offset of -0.1 for processing baseline 04+, but this archive's
      // files are already harmonised: forest reads 0.035 red, 0.05 green, 0.24 near-infrared without it.)
      out.push(v * 1e-4);
    }
    if (ok) return out;
  }
  return null;
}

// ------------------------------------------------------------------ regions (textures)

const REGIONS = [
  { name: 'inner', x0: -10240, z0: -10240, w: 2048, h: 2048, res: 10, dem: 14, level: 0, bands: ['red', 'green', 'blue', 'nir'] },
  { name: 'mid', x0: -32768, z0: -49152, w: 2048, h: 2048, res: 32, dem: 13, level: 1, bands: ['red', 'green', 'blue'], data: true },
  { name: 'outer', x0: -81920, z0: -81920, w: 2048, h: 2048, res: 80, dem: 12, level: 3, bands: ['red', 'green', 'blue'], data: true, normalSkip: 1 },
];

const dems = { 12: new Dem(12), 13: new Dem(13), 14: new Dem(14) };

async function buildRegion(r) {
  const dem = dems[r.dem];
  await dem.load(r.x0 - 200, r.x0 + r.w * r.res + 200, r.z0 - 200, r.z0 + r.h * r.res + 200);
  await prefetchImagery(r, r.level, r.bands);
  const W = r.w, H = r.h, n = W * H;
  log(`${r.name}: heights`);
  // Heights one pixel beyond each edge, for the normals.
  const hw = W + 2;
  const hgt = new Float32Array(hw * (H + 2));
  for (let j = -1; j <= H; j += 1) for (let i = -1; i <= W; i += 1) hgt[(j + 1) * hw + i + 1] = dem.at(r.x0 + (i + 0.5) * r.res, r.z0 + (j + 0.5) * r.res);
  const sun = [Math.sin((IMAGE_SUN.azimuth * Math.PI) / 180) * Math.cos((IMAGE_SUN.elevation * Math.PI) / 180), Math.sin((IMAGE_SUN.elevation * Math.PI) / 180), -Math.cos((IMAGE_SUN.azimuth * Math.PI) / 180) * Math.cos((IMAGE_SUN.elevation * Math.PI) / 180)];
  const albedo = new Float32Array(n * 3);
  const normal = new Uint8Array(n * 2);
  const dataPx = new Uint8Array(n * 3);
  let missing = 0;
  log(`${r.name}: colour and normals`);
  for (let j = 0; j < H; j += 1) {
    for (let i = 0; i < W; i += 1) {
      const k = j * W + i;
      const hc = hgt[(j + 1) * hw + i + 1];
      const dx = (hgt[(j + 1) * hw + i + 2] - hgt[(j + 1) * hw + i]) / (2 * r.res);
      const dz = (hgt[(j + 2) * hw + i + 1] - hgt[j * hw + i + 1]) / (2 * r.res);
      const l = Math.hypot(dx, 1, dz);
      const nx = -dx / l, ny = 1 / l, nz = -dz / l;
      normal[k * 2] = Math.round((nx * 0.5 + 0.5) * 255);
      normal[k * 2 + 1] = Math.round((nz * 0.5 + 0.5) * 255);
      const x = r.x0 + (i + 0.5) * r.res;
      const z = r.z0 + (j + 0.5) * r.res;
      const refl = reflectance(r.level, x, z, r.bands);
      let cr, cg, cb, veg;
      if (refl) {
        // De-light: divide out the image's own sun shading (a share of sky light that doesn't change with slope).
        const lam = Math.max(0, nx * sun[0] + ny * sun[1] + nz * sun[2]);
        const shade = 0.42 + 0.58 * (lam / sun[1]);
        const gain = Math.min(1.8, Math.max(0.7, 1 / Math.max(shade, 0.05)));
        [cr, cg, cb] = refl;
        cr *= gain; cg *= gain; cb *= gain;
        // Vegetation: NDVI where the near-infrared band was read, else the green excess of the visible bands.
        const nir = refl[3];
        veg = nir != null ? Math.min(1, Math.max(0, ((nir - refl[0]) / (nir + refl[0] + 1e-4) - 0.25) / 0.45))
          : Math.min(1, Math.max(0, ((refl[1] - refl[0]) / (refl[1] + refl[0] + 1e-4)) * 4 + 0.3)) * (refl[1] < 0.15 ? 1 : 0);
      } else {
        missing += 1;
        const alt = hc;
        const snow = Math.min(1, Math.max(0, (alt - 4800) / 600)) * Math.min(1, ny * 1.6);
        cr = 0.05 + snow * 0.7; cg = 0.06 + snow * 0.7; cb = 0.04 + snow * 0.75;
        veg = alt < 3800 ? 0.8 : 0;
      }
      albedo[k * 3] = Math.min(1, cr);
      albedo[k * 3 + 1] = Math.min(1, cg);
      albedo[k * 3 + 2] = Math.min(1, cb);
      dataPx[k * 3] = Math.max(0, Math.min(255, Math.round(hc / 32)));
      dataPx[k * 3 + 1] = Math.round(veg * 255);
    }
  }
  log(`${r.name}: ${missing} of ${n} pixels had no imagery`);
  for (const s of SCENES) for (const c of Object.values(s.cogs)) c.tiles.clear();
  await mkdir(OUT, { recursive: true });
  // Albedo: sRGB-encoded, BC1 mip chain + JPEG fallback (1024 px).
  const mips = mipChain(albedo, W, H, 3);
  const bc1 = mips.map((m) => {
    const rgb = new Uint8Array(m.w * m.h * 3);
    for (let i = 0; i < rgb.length; i += 1) rgb[i] = Math.round(toSrgb(Math.min(1, m.data[i])) * 255);
    return { w: m.w, h: m.h, bytes: encodeBC1(rgb, m.w, m.h), rgb };
  });
  await writeFile(join(OUT, `${r.name}-albedo.bc1`), container(BC1, bc1));
  await sharp(Buffer.from(bc1[1].rgb), { raw: { width: bc1[1].w, height: bc1[1].h, channels: 3 } }).jpeg({ quality: 88 }).toFile(join(OUT, `${r.name}-albedo.jpg`));
  // Normals: BC5 mip chain (renormalised per level) + PNG fallback (1024 px).
  const nf = new Float32Array(n * 2);
  for (let i = 0; i < n * 2; i += 1) nf[i] = normal[i] / 255;
  const nm = mipChain(nf, W, H, 2).map((m) => {
    const rg = new Uint8Array(m.w * m.h * 2);
    for (let i = 0; i < m.w * m.h; i += 1) {
      let x = m.data[i * 2] * 2 - 1, z = m.data[i * 2 + 1] * 2 - 1;
      const y = Math.sqrt(Math.max(0, 1 - x * x - z * z));
      const l = Math.hypot(x, y, z) || 1;
      x /= l; z /= l;
      rg[i * 2] = Math.round((x * 0.5 + 0.5) * 255);
      rg[i * 2 + 1] = Math.round((z * 0.5 + 0.5) * 255);
    }
    return { w: m.w, h: m.h, bytes: encodeBC5(rg, m.w, m.h), rg };
  });
  // (The outer region's normals, 50-80 km off, need only every other texel.)
  await writeFile(join(OUT, `${r.name}-normal.bc5`), container(BC5, nm.slice(r.normalSkip ?? 0)));
  const fb = nm[1];
  const rgb = new Uint8Array(fb.w * fb.h * 3);
  for (let i = 0; i < fb.w * fb.h; i += 1) { rgb[i * 3] = fb.rg[i * 2]; rgb[i * 3 + 1] = fb.rg[i * 2 + 1]; rgb[i * 3 + 2] = 255; }
  await sharp(Buffer.from(rgb), { raw: { width: fb.w, height: fb.h, channels: 3 } }).png({ compressionLevel: 9 }).toFile(join(OUT, `${r.name}-normal.png`));
  // Height + vegetation, for the clouds (where the ground rises into them): a quarter of the size is plenty.
  if (r.data) await sharp(Buffer.from(dataPx), { raw: { width: W, height: H, channels: 3 } }).resize(W / 4, H / 4, { kernel: 'cubic' }).png({ compressionLevel: 9 }).toFile(join(OUT, `${r.name}-data.png`));
  return { name: r.name, x0: r.x0, z0: r.z0, size: [W * r.res, H * r.res], px: [W, H], metresPerPixel: r.res };
}

// ------------------------------------------------------------------ adaptive meshes (RTIN)

/**
 * A right-triangulated irregular network over a (2^n + 1)^2 height grid, refined where the height error
 * exceeds `tol` (metres, per vertex: about a pixel's worth at that vertex's distance from the campus). Errors are
 * normalised by the tolerance and carried up to the coarser vertices each one depends on, so the mesh has no cracks.
 */
function rtin(S, H, tol) {
  const N = S + 1;
  const E = new Float32Array(N * N);
  const at = (i, j) => j * N + i;
  for (let s = 2; s <= S; s *= 2) {
    const half = s / 2;
    // Midpoints of axis-aligned edges of length s; the triangles sharing such an edge have their apexes at the
    // centres of the two squares of side s on either side of it.
    const edge = (v, a, b, p1, p2) => {
      const e = Math.max(E[v], Math.abs(H[v] - (H[a] + H[b]) / 2) / tol[v]);
      E[v] = e;
      if (p1 >= 0 && E[p1] < e) E[p1] = e;
      if (p2 >= 0 && E[p2] < e) E[p2] = e;
    };
    for (let j = 0; j <= S; j += s) {
      for (let i = half; i < S; i += s) edge(at(i, j), at(i - half, j), at(i + half, j), j > 0 ? at(i, j - half) : -1, j < S ? at(i, j + half) : -1);
    }
    for (let i = 0; i <= S; i += s) {
      for (let j = half; j < S; j += s) edge(at(i, j), at(i, j - half), at(i, j + half), i > 0 ? at(i - half, j) : -1, i < S ? at(i + half, j) : -1);
    }
    // Centres of squares of side s: the midpoint of the square's diagonal (main diagonal when the square's
    // index parity is even, as the two root triangles split it); the apexes are the square's other two corners.
    for (let j = 0; j < S; j += s) {
      for (let i = 0; i < S; i += s) {
        const v = at(i + half, j + half);
        const main = ((i / s + j / s) & 1) === 0;
        const a = main ? at(i, j) : at(i + s, j);
        const b = main ? at(i + s, j + s) : at(i, j + s);
        const p1 = main ? at(i + s, j) : at(i, j);
        const p2 = main ? at(i, j + s) : at(i + s, j + s);
        const e = Math.max(E[v], Math.abs(H[v] - (H[a] + H[b]) / 2) / tol[v]);
        E[v] = e;
        if (E[p1] < e) E[p1] = e;
        if (E[p2] < e) E[p2] = e;
      }
    }
  }
  /** Triangles (grid vertex indices) where every split vertex's normalised error is above `limit`. */
  const extract = (limit, keep) => {
    const tris = [];
    const walk = (ax, ay, bx, by, cx, cy) => {
      const mx = (ax + bx) >> 1;
      const my = (ay + by) >> 1;
      if (Math.abs(ax - cx) + Math.abs(ay - cy) > 1 && E[at(mx, my)] > limit) {
        walk(cx, cy, ax, ay, mx, my);
        walk(bx, by, cx, cy, mx, my);
      // (a, b, c) turn anticlockwise in grid (x, z); with z pointing south that is clockwise seen from above,
      // so they're emitted as (a, c, b): counter-clockwise from above, three.js's front face.
      } else if (keep(ax, ay, bx, by, cx, cy)) tris.push(at(ax, ay), at(cx, cy), at(bx, by));
    };
    walk(S, S, 0, 0, S, 0);
    walk(0, 0, S, S, 0, S);
    return tris;
  };
  return { extract };
}

/** Effective Earth radius for sight lines (standard refraction, k = 0.13). */
const EARTH_R = 6371000 / (1 - 0.13);
/** Places on campus the player's camera can be: eye level across the grounds, and high over them (title shots). */
const VIEWPOINTS = [[0, 2], [0, 75], [-330, 2], [330, 2], [0, 2, -330], [0, 2, 330], [300, 45, 300], [-300, 45, -300]];

/**
 * Which grid vertices can be seen from the campus (or lie within `margin` radians below the skyline there): rays
 * from each viewpoint, every bearing, tracking the highest elevation angle so far (with the Earth's curvature).
 * Hidden valleys behind the first ridges can be far coarser without changing the picture.
 */
function viewshed(S, step, H, margin) {
  const N = S + 1;
  const half = (S * step) / 2;
  const seen = new Uint8Array(N * N);
  const rMax = half * Math.SQRT2;
  const rays = Math.ceil((2 * Math.PI * rMax) / step);
  for (const [vx, up, vzOpt] of VIEWPOINTS) {
    const vz = vzOpt ?? 0;
    const gi = Math.round((vx + half) / step);
    const gj = Math.round((vz + half) / step);
    const eye = H[gj * N + gi] + up;
    for (let k = 0; k < rays; k += 1) {
      const b = (k / rays) * Math.PI * 2;
      const sx = Math.sin(b) * step * 0.7;
      const sz = -Math.cos(b) * step * 0.7;
      let best = -Infinity;
      let x = vx, z = vz;
      for (let r = step * 0.7; r < rMax; r += step * 0.7) {
        x += sx;
        z += sz;
        const i = Math.round((x + half) / step);
        const j = Math.round((z + half) / step);
        if (i < 0 || j < 0 || i > S || j > S) break;
        const idx = j * N + i;
        const a = (H[idx] - eye - (r * r) / (2 * EARTH_R)) / r;
        if (a >= best - margin) seen[idx] = 1;
        if (a > best) best = a;
      }
    }
  }
  // Grow by two cells: the camera moves between the viewpoints.
  for (let pass = 0; pass < 2; pass += 1) {
    const prev = seen.slice();
    for (let j = 1; j < S; j += 1) {
      for (let i = 1; i < S; i += 1) {
        const idx = j * N + i;
        if (!prev[idx] && (prev[idx - 1] || prev[idx + 1] || prev[idx - N] || prev[idx + N])) seen[idx] = 1;
      }
    }
  }
  return seen;
}

async function buildMesh(name, S, step, demZoom, tolOf, dropInside) {
  const half = (S * step) / 2;
  const N = S + 1;
  const dem = dems[demZoom];
  await dem.load(-half - 200, half + 200, -half - 200, half + 200);
  log(`${name}: sampling ${N}x${N} heights`);
  const H = new Float32Array(N * N);
  const tol = new Float32Array(N * N);
  for (let j = 0; j <= S; j += 1) {
    const z = -half + j * step;
    for (let i = 0; i <= S; i += 1) {
      const x = -half + i * step;
      const y = dem.at(x, z) - BASE;
      H[j * N + i] = y;
      tol[j * N + i] = tolOf(Math.hypot(x, z, y - EYE_Y), x, z);
    }
  }
  log(`${name}: viewshed`);
  // Hidden ground may be 8x coarser; the margin keeps full detail where that coarser surface could reach the skyline.
  const HIDDEN = 8;
  const seen = viewshed(S, step, H, (tolOf(1e4) / 1e4) * HIDDEN * 1.3);
  let visible = 0;
  for (let k = 0; k < N * N; k += 1) {
    if (seen[k]) visible += 1;
    else tol[k] *= HIDDEN;
  }
  log(`${name}: ${((visible / (N * N)) * 100).toFixed(1)}% of the grid is in view from campus`);
  log(`${name}: errors`);
  const net = rtin(S, H, tol);
  const keep = (ax, ay, bx, by, cx, cy) => {
    const lim = dropInside / step;
    const c = S / 2;
    return !(Math.max(Math.abs(ax - c), Math.abs(ay - c)) < lim && Math.max(Math.abs(bx - c), Math.abs(by - c)) < lim && Math.max(Math.abs(cx - c), Math.abs(cy - c)) < lim);
  };
  const lods = { high: net.extract(1, keep), low: net.extract(2.4, keep) };
  // Vertices used by either level (the low level's are a subset of the high level's).
  const remap = new Int32Array(N * N).fill(-1);
  const verts = [];
  for (const t of lods.high) if (remap[t] < 0) { remap[t] = verts.length; verts.push(t); }
  for (const t of lods.low) if (remap[t] < 0) { remap[t] = verts.length; verts.push(t); }
  const pos = Buffer.alloc(verts.length * 6);
  verts.forEach((g, k) => {
    pos.writeUInt16LE(g % N, k * 6);
    pos.writeUInt16LE(Math.floor(g / N), k * 6 + 2);
    pos.writeInt16LE(Math.max(-32768, Math.min(32767, Math.round(H[g] * 4))), k * 6 + 4);
  });
  // Chunks by bearing of each triangle's centre from the campus (north, east, south, west), for frustum culling.
  const chunked = {};
  const idxParts = [];
  let indexStart = 0;
  for (const [lod, tris] of Object.entries(lods)) {
    const buckets = [[], [], [], []];
    for (let t = 0; t < tris.length; t += 3) {
      let x = 0, z = 0;
      for (let k = 0; k < 3; k += 1) { x += (tris[t + k] % N) - S / 2; z += Math.floor(tris[t + k] / N) - S / 2; }
      const bearing = Math.atan2(x, -z);
      const q = ((Math.round(bearing / (Math.PI / 2)) % 4) + 4) % 4;
      buckets[q].push(remap[tris[t]], remap[tris[t + 1]], remap[tris[t + 2]]);
    }
    chunked[lod] = buckets.map((b) => {
      const c = { start: indexStart, count: b.length };
      indexStart += b.length;
      idxParts.push(Uint32Array.from(b));
      return c;
    });
    log(`${name} ${lod}: ${tris.length / 3} triangles`);
  }
  const index = Buffer.concat(idxParts.map((a) => Buffer.from(a.buffer, a.byteOffset, a.byteLength)));
  return { meta: { grid: S, step, half, vertexCount: verts.length, chunks: chunked }, pos, index };
}

// ------------------------------------------------------------------ trees

/** Trees stand on the real ground between the campus's own square and this far (square, metres). */
const TREE_IN = 470;
const TREE_OUT = 1150;

/**
 * Trees on the land round the campus, where Sentinel-2 sees forest (NDVI from the 10 m red and near-infrared bands)
 * on slopes trees grow on: one candidate every 7 m, jittered, kept with the forest's density. Chir pine on the higher
 * ridges, broadleaf (Schima-Castanopsis) elsewhere. Writes trees.bin: per tree x, y (height above `base`), z,
 * height (m), seed (0..1, also picks the kind: < 0.25 pine).
 */
async function buildTrees() {
  const dem = dems[14];
  await dem.load(-TREE_OUT - 100, TREE_OUT + 100, -TREE_OUT - 100, TREE_OUT + 100);
  const region = { name: 'trees', x0: -TREE_OUT, z0: -TREE_OUT, w: Math.ceil((2 * TREE_OUT) / 10), h: Math.ceil((2 * TREE_OUT) / 10), res: 10 };
  await prefetchImagery(region, 0, ['red', 'nir']);
  const out = [];
  const cell = 7;
  let i = 0;
  for (let z = -TREE_OUT; z <= TREE_OUT; z += cell) {
    for (let x = -TREE_OUT; x <= TREE_OUT; x += cell) {
      i += 1;
      const jx = x + (hashF(i, 1) - 0.5) * cell;
      const jz = z + (hashF(i, 2) - 0.5) * cell;
      if (Math.max(Math.abs(jx), Math.abs(jz)) < TREE_IN) continue;
      const r = reflectance(0, jx, jz, ['red', 'nir']);
      if (!r || r[1] == null) continue;
      const ndvi = (r[1] - r[0]) / (r[1] + r[0] + 1e-4);
      const forest = Math.min(1, Math.max(0, (ndvi - 0.5) / 0.3));
      if (forest <= 0) continue;
      const h0 = dem.at(jx, jz);
      const gx = (dem.at(jx + 5, jz) - dem.at(jx - 5, jz)) / 10;
      const gz = (dem.at(jx, jz + 5) - dem.at(jx, jz - 5)) / 10;
      if (Math.hypot(gx, gz) > 1.4) continue;
      if (hashF(i, 3) > forest ** 1.3 * 0.9) continue;
      const seedRaw = hashF(i, 4);
      // Pines on the ridges above about 1200 m; elsewhere the broadleaf forest.
      const pine = h0 > 1150 && seedRaw < 0.55;
      const seed = pine ? seedRaw * 0.25 / 0.55 : 0.25 + 0.75 * seedRaw;
      const height = (pine ? 14 : 9) + hashF(i, 5) * (pine ? 12 : 13) * (0.6 + 0.4 * forest);
      out.push(jx, h0 - BASE, jz, height, seed);
    }
  }
  log(`trees: ${out.length / 5}`);
  await writeFile(join(OUT, 'trees.bin'), Buffer.from(Float32Array.from(out).buffer));
  return { count: out.length / 5, within: [TREE_IN, TREE_OUT], file: 'trees.bin' };
}

function hashF(i, s) {
  let h = (i * 374761393 + s * 668265263) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

// ------------------------------------------------------------------ surface detail (Poly Haven, CC0)

/**
 * Close-range detail for the terrain round the campus, from Poly Haven's aerial scans (CC0): rock outcrops on
 * steep ground, grass and rock on the vegetated slopes, bare earth on the fields. The satellite gives the colour;
 * these give texture where its 10 m pixels are too soft (within a couple of km). Written as one PNG, the three
 * layers stacked: R = luminance over the layer's mean (x0.5), G and B = the scan's normal (OpenGL convention).
 */
const DETAIL = [
  { id: 'aerial_rocks_02', tile: 50 },
  { id: 'aerial_grass_rock', tile: 15 },
  { id: 'dirt_aerial_02', tile: 20 },
];
const DETAIL_PX = 512;

async function buildDetail() {
  const layers = [];
  for (const d of DETAIL) {
    const get = async (map) => {
      const file = join(CACHE, 'polyhaven', `${d.id}_${map}_1k.jpg`);
      const buf = await cachedFetch(file, `https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/${d.id}/${d.id}_${map}_1k.jpg`);
      if (!buf) throw new Error(`missing ${d.id} ${map}`);
      return (await sharp(buf).resize(DETAIL_PX, DETAIL_PX, { kernel: 'lanczos3' }).removeAlpha().raw().toBuffer());
    };
    const diff = await get('diff');
    const nor = await get('nor_gl');
    const n = DETAIL_PX * DETAIL_PX;
    const lum = new Float32Array(n);
    let mean = 0;
    for (let i = 0; i < n; i += 1) {
      const l = 0.2126 * (diff[i * 3] / 255) ** 2.2 + 0.7152 * (diff[i * 3 + 1] / 255) ** 2.2 + 0.0722 * (diff[i * 3 + 2] / 255) ** 2.2;
      lum[i] = l;
      mean += l / n;
    }
    const px = Buffer.alloc(n * 3);
    for (let i = 0; i < n; i += 1) {
      px[i * 3] = Math.min(255, Math.round((lum[i] / mean) * 0.5 * 255));
      px[i * 3 + 1] = nor[i * 3];
      px[i * 3 + 2] = nor[i * 3 + 1];
    }
    layers.push(px);
    log(`detail ${d.id}: mean linear luminance ${mean.toFixed(3)}`);
  }
  await sharp(Buffer.concat(layers), { raw: { width: DETAIL_PX, height: DETAIL_PX * DETAIL.length, channels: 3 } }).png({ compressionLevel: 9 }).toFile(join(OUT, 'detail.png'));
  return { file: 'detail.png', size: DETAIL_PX, layers: DETAIL.map((d) => ({ id: d.id, tile: d.tile, source: `https://polyhaven.com/a/${d.id}`, license: 'CC0' })) };
}

// ------------------------------------------------------------------ main

const meta = {
  generatedBy: 'scripts/build-himalaya.mjs',
  origin: { lat: LAT0, lon: LON0 },
  base: BASE,
  sources: [
    'Elevation: SRTM 1 arc-second (NASA/USGS, public domain) via AWS Terrain Tiles (Mapzen/Tilezen, terrarium)',
    'Surface reflectance: Copernicus Sentinel-2 L2A, 2023-11-16, tiles 44RQS 45RTM 44RQR 45RTL 44RQT 45RTN (AWS Open Data sentinel-cogs). Contains modified Copernicus Sentinel data 2023.',
  ],
  imageSun: IMAGE_SUN,
};
const old = existsSync(join(OUT, 'terrain.json')) ? JSON.parse(await readFile(join(OUT, 'terrain.json'), 'utf8')) : {};

if (want('textures')) {
  await openScenes(['red', 'green', 'blue', 'nir']);
  meta.regions = [];
  for (const r of REGIONS) meta.regions.push(await buildRegion(r));
} else meta.regions = old.regions;

if (want('meshes')) {
  // Tolerance: about a pixel at 1600 px across a 65 degree view (0.0008 rad), never below half a metre.
  const tol = (d) => Math.max(0.5, d * 0.0008);
  const inner = await buildMesh('inner', 2048, 10, 14, tol, 380);
  const outer = await buildMesh('outer', 4096, 40, 12, tol, 9200);
  const parts = [inner.pos, inner.index, outer.pos, outer.index];
  let off = 0;
  const at = parts.map((p) => { const o = off; off += p.length; return o; });
  meta.meshes = {
    inner: { ...inner.meta, positions: at[0], indices: at[1] },
    outer: { ...outer.meta, positions: at[2], indices: at[3] },
  };
  meta.bytes = off;
  await mkdir(OUT, { recursive: true });
  await writeFile(join(OUT, 'terrain.bin'), Buffer.concat(parts));
} else {
  meta.meshes = old.meshes;
  meta.bytes = old.bytes;
}
if (want('detail')) meta.detail = await buildDetail();
else meta.detail = old.detail;

if (want('trees')) {
  if (!SCENES[0].cogs) await openScenes(['red', 'nir']);
  meta.trees = await buildTrees();
} else meta.trees = old.trees;
await writeFile(join(OUT, 'terrain.json'), JSON.stringify(meta, null, 2));
log('done');
