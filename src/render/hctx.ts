// Block-compressed textures written by scripts/bc-encode.mjs: "HCTX", format (1 BC1, 2 BC5, 3 BC3), width, height,
// level count, then each mip level's byte length and blocks. The GPU keeps them compressed: a 2048 px BC1 map with
// its mips is 2.8 MB, where the same JPEG decodes to 22 MB. Needs WEBGL_compressed_texture_s3tc (+ _srgb for
// colour) or EXT_texture_compression_rgtc (BC5): every desktop GPU, few phones.

import * as THREE from 'three';

export const HCTX_BC1 = 1;
export const HCTX_BC5 = 2;
export const HCTX_BC3 = 3;

export interface Hctx {
  format: number;
  width: number;
  height: number;
  mips: { data: Uint8Array; width: number; height: number }[];
}

/** Reads a container; `skip` drops that many top levels (a smaller texture). */
export async function readHctx(url: string, skip = 0): Promise<Hctx> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  const buf = await r.arrayBuffer();
  const dv = new DataView(buf);
  if (String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3)) !== 'HCTX') throw new Error(`not a texture: ${url}`);
  const format = dv.getUint32(4, true);
  const w = dv.getUint32(8, true);
  const h = dv.getUint32(12, true);
  const levels = dv.getUint32(16, true);
  const mips: Hctx['mips'] = [];
  let o = 20;
  for (let l = 0; l < levels; l += 1) {
    const n = dv.getUint32(o, true);
    o += 4;
    if (l >= skip) mips.push({ data: new Uint8Array(buf, o, n), width: Math.max(4, w >> l), height: Math.max(4, h >> l) });
    o += n;
  }
  return { format, width: mips[0].width, height: mips[0].height, mips };
}

/** three.js's format for a container's format code. */
export function hctxFormat(format: number): THREE.CompressedPixelFormat {
  if (format === HCTX_BC1) return THREE.RGB_S3TC_DXT1_Format;
  if (format === HCTX_BC3) return THREE.RGBA_S3TC_DXT5_Format;
  return THREE.RED_GREEN_RGTC2_Format;
}

/** A compressed texture from a container (sRGB for colour maps). Wrapping and filtering are left to the caller. */
export async function loadHctx(url: string, srgb: boolean, skip = 0): Promise<THREE.CompressedTexture> {
  const c = await readHctx(url, skip);
  const tex = new THREE.CompressedTexture(c.mips, c.width, c.height, hctxFormat(c.format));
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return tex;
}
