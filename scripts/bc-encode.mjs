// GPU block compression for the game's textures (S3TC / RGTC, the formats every desktop GPU reads directly):
// BC1 (RGB, 4 bits a texel), BC3 (RGBA, 8 bits) and BC5 (two channels, 8 bits), with mip chains, written in the
// small "HCTX" container src/render/hctx.ts reads. Used by build-textures.mjs and build-himalaya.mjs.

/** Linear 0..1 to sRGB 0..1. */
export const toSrgb = (v) => (v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055);
/** sRGB 0..255 to linear 0..1. */
export const fromSrgb8 = (v) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
};

/** Box-filtered mip chain of a float image (`ch` channels interleaved), down to 4 px a side (one block). */
export function mipChain(data, w, h, ch) {
  const out = [{ data, w, h }];
  while (w > 4 || h > 4) {
    const nw = Math.max(4, w >> 1);
    const nh = Math.max(4, h >> 1);
    const d = new Float32Array(nw * nh * ch);
    for (let y = 0; y < nh; y += 1) {
      for (let x = 0; x < nw; x += 1) {
        for (let c = 0; c < ch; c += 1) {
          let s = 0;
          for (let j = 0; j < 2; j += 1) for (let i = 0; i < 2; i += 1) s += data[(Math.min(h - 1, y * 2 + j) * w + Math.min(w - 1, x * 2 + i)) * ch + c];
          d[(y * nw + x) * ch + c] = s / 4;
        }
      }
    }
    out.push({ data: d, w: nw, h: nh });
    data = d;
    w = nw;
    h = nh;
  }
  return out;
}

const to565 = (r, g, b) => (Math.round((r / 255) * 31) << 11) | (Math.round((g / 255) * 63) << 5) | Math.round((b / 255) * 31);
const from565 = (c) => [((c >> 11) & 31) * (255 / 31), ((c >> 5) & 63) * (255 / 63), (c & 31) * (255 / 31)];

/**
 * One BC1 colour block (8 bytes at out[o]) from 16 RGB texels (px: 48 floats, 0..255): endpoints along the block's
 * principal colour axis, always in four-colour mode (as BC3's colour block requires).
 */
function bc1Block(px, out, o) {
  let mr = 0, mg = 0, mb = 0;
  for (let p = 0; p < 48; p += 3) { mr += px[p]; mg += px[p + 1]; mb += px[p + 2]; }
  mr /= 16; mg /= 16; mb /= 16;
  let crr = 0, cgg = 0, cbb = 0, crg = 0, crb = 0, cgb = 0;
  for (let p = 0; p < 48; p += 3) {
    const r = px[p] - mr, g = px[p + 1] - mg, b = px[p + 2] - mb;
    crr += r * r; cgg += g * g; cbb += b * b; crg += r * g; crb += r * b; cgb += g * b;
  }
  let ar = 1, ag = 1, ab = 1;
  for (let it = 0; it < 6; it += 1) {
    const nr = crr * ar + crg * ag + crb * ab;
    const ng = crg * ar + cgg * ag + cgb * ab;
    const nb = crb * ar + cgb * ag + cbb * ab;
    const l = Math.hypot(nr, ng, nb) || 1;
    ar = nr / l; ag = ng / l; ab = nb / l;
  }
  let lo = Infinity, hi = -Infinity;
  for (let p = 0; p < 48; p += 3) {
    const t = (px[p] - mr) * ar + (px[p + 1] - mg) * ag + (px[p + 2] - mb) * ab;
    lo = Math.min(lo, t);
    hi = Math.max(hi, t);
  }
  const clamp = (v) => Math.max(0, Math.min(255, v));
  let c0 = to565(clamp(mr + ar * hi), clamp(mg + ag * hi), clamp(mb + ab * hi));
  let c1 = to565(clamp(mr + ar * lo), clamp(mg + ag * lo), clamp(mb + ab * lo));
  if (c0 < c1) [c0, c1] = [c1, c0];
  let bits = 0;
  if (c0 !== c1) {
    const e0 = from565(c0), e1 = from565(c1);
    const pal = [e0, e1, e0.map((v, i) => (2 * v + e1[i]) / 3), e0.map((v, i) => (v + 2 * e1[i]) / 3)];
    for (let p = 0; p < 16; p += 1) {
      let best = 0, bd = Infinity;
      for (let q = 0; q < 4; q += 1) {
        const d = (px[p * 3] - pal[q][0]) ** 2 + (px[p * 3 + 1] - pal[q][1]) ** 2 + (px[p * 3 + 2] - pal[q][2]) ** 2;
        if (d < bd) { bd = d; best = q; }
      }
      bits |= best << (p * 2);
    }
  }
  out.writeUInt16LE(c0, o);
  out.writeUInt16LE(c1, o + 2);
  out.writeUInt32LE(bits >>> 0, o + 4);
}

/** One BC4 block (8 bytes) of 16 single-channel texels (0..255): min/max endpoints, six values between. */
function bc4Block(v, out, o) {
  let lo = 255, hi = 0;
  for (let i = 0; i < 16; i += 1) { lo = Math.min(lo, v[i]); hi = Math.max(hi, v[i]); }
  hi = Math.round(hi);
  lo = Math.round(lo);
  out[o] = hi;
  out[o + 1] = lo;
  const pal = [hi, lo];
  for (let k = 1; k <= 6; k += 1) pal.push(((7 - k) * hi + k * lo) / 7);
  let bits = 0n;
  for (let i = 0; i < 16; i += 1) {
    let best = 0, bd = Infinity;
    if (hi !== lo) for (let q = 0; q < 8; q += 1) { const d = Math.abs(v[i] - pal[q]); if (d < bd) { bd = d; best = q; } }
    bits |= BigInt(best) << BigInt(i * 3);
  }
  for (let k = 0; k < 6; k += 1) out[o + 2 + k] = Number((bits >> BigInt(k * 8)) & 255n);
}

/** Calls fn(bx, by, texel(i, c)) for each 4x4 block of an 8-bit image with `ch` channels. */
function blocks(img, w, h, ch, fn) {
  for (let by = 0; by < h; by += 4) {
    for (let bx = 0; bx < w; bx += 4) fn((i, c) => img[((by + (i >> 2)) * w + bx + (i & 3)) * ch + c]);
  }
}

/** BC1 of an 8-bit RGB image (w and h multiples of 4). */
export function encodeBC1(rgb, w, h) {
  const out = Buffer.alloc((w / 4) * (h / 4) * 8);
  const px = new Float32Array(48);
  let o = 0;
  blocks(rgb, w, h, 3, (t) => {
    for (let i = 0; i < 16; i += 1) for (let c = 0; c < 3; c += 1) px[i * 3 + c] = t(i, c);
    bc1Block(px, out, o);
    o += 8;
  });
  return out;
}

/** BC3 (DXT5) of an 8-bit RGBA image: BC4 alpha block, then a BC1 colour block. */
export function encodeBC3(rgba, w, h) {
  const out = Buffer.alloc((w / 4) * (h / 4) * 16);
  const px = new Float32Array(48);
  const a = new Float32Array(16);
  let o = 0;
  blocks(rgba, w, h, 4, (t) => {
    for (let i = 0; i < 16; i += 1) {
      for (let c = 0; c < 3; c += 1) px[i * 3 + c] = t(i, c);
      a[i] = t(i, 3);
    }
    bc4Block(a, out, o);
    bc1Block(px, out, o + 8);
    o += 16;
  });
  return out;
}

/** BC5 (RGTC2) of an 8-bit two-channel image. */
export function encodeBC5(rg, w, h) {
  const out = Buffer.alloc((w / 4) * (h / 4) * 16);
  const a = new Float32Array(16);
  const b = new Float32Array(16);
  let o = 0;
  blocks(rg, w, h, 2, (t) => {
    for (let i = 0; i < 16; i += 1) { a[i] = t(i, 0); b[i] = t(i, 1); }
    bc4Block(a, out, o);
    bc4Block(b, out, o + 8);
    o += 16;
  });
  return out;
}

/** HCTX format codes (src/render/hctx.ts). */
export const BC1 = 1;
export const BC5 = 2;
export const BC3 = 3;

/** Container: "HCTX", format, width, height, level count; then each level's byte length and blocks. */
export function container(format, levels) {
  const head = Buffer.alloc(20);
  head.write('HCTX', 0, 'ascii');
  head.writeUInt32LE(format, 4);
  head.writeUInt32LE(levels[0].w, 8);
  head.writeUInt32LE(levels[0].h, 12);
  head.writeUInt32LE(levels.length, 16);
  const parts = [head];
  for (const l of levels) {
    const n = Buffer.alloc(4);
    n.writeUInt32LE(l.bytes.length, 0);
    parts.push(n, l.bytes);
  }
  return Buffer.concat(parts);
}
