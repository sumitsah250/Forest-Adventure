// Builds the game's copies of the Poly Haven campus surface textures (CC0, 2K JPEGs) from
// "props texture and 3d  models/polyhaven_campus_textures_2k/<slug>/<slug>_<map>_2k.jpg" into the served folder:
//
//   public/assets/textures/<slug>/<slug>_diff.jpg     colour (sRGB)
//   public/assets/textures/<slug>/<slug>_nor_gl.jpg   normal (OpenGL convention, linear)
//   public/assets/textures/<slug>/<slug>_arm.jpg      R = ambient occlusion, G = roughness, B = metalness (linear;
//                                                     black where the set has no metal map: all but corrugated_iron)
//
// render/textureLibrary.ts reads that layout and uses the one ARM texture as aoMap, roughnessMap and metalnessMap.
// The _disp maps are not built: the campus geometry is too coarse for a displacement map. They stay in the
// source folders above if that changes.
//
// Resolution per set (SIZE below): 2048 only for surfaces the camera comes right up to (floors, walls at arm's
// length, stairs and counters); 1024 for the rest. The ARM map is built at half the set's size: occlusion,
// roughness and metalness change slowly across a surface, and it saves 17 MB of GPU memory per 2K set.
// JPEGs are written without chroma subsampling: the normal and ARM channels are independent data, not colour.
//
//   node scripts/build-textures.mjs                      every set
//   node scripts/build-textures.mjs granite_tile         just these
//   node scripts/build-textures.mjs granite_tile --size=1024   these at another size (overrides SIZE)
//   node scripts/build-textures.mjs --hires-only           only the High preset's compressed 2K maps (below)
//   node scripts/build-textures.mjs --no-hires             only the JPEGs
//
// The High preset's 2K walls and ground (HIRES below) are also written block-compressed (scripts/bc-encode.mjs),
// so the GPU keeps them at a quarter or less of what the same JPEGs would take once decoded: 2048 px from the 2K
// originals, full mip chains, rows bottom-up as an image texture is uploaded.
//   walls ('maps'):  <slug>_diff.bc1 (sRGB colour) and <slug>_nor_gl.bc1 (normal); the ARM stays the JPEG.
//   ground ('pack'): <slug>_packc.bc3 (colour, roughness in alpha) and <slug>_packn.bc3 (normal, ambient occlusion
//                    in alpha): the layout of worldTex.ts's packed arrays, which take them as they are.
// public/assets/textures/hires.json lists them with each set's mean colour (worldTex.ts surfaceOf can't read a
// compressed texture back). Medium, Low, phones and any GPU without S3TC keep reading the JPEGs.

import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';

/** Sets the forest game loads too, under the old names (kept as they are). */
const FOREST_SHARED = new Set(['concrete_floor_worn_001', 'rusty_corrugated_iron']);
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { BC1, BC3, container, encodeBC1, encodeBC3, fromSrgb8, mipChain, toSrgb } from './bc-encode.mjs';
import { readFile, writeFile } from 'node:fs/promises';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(ROOT, 'props texture and 3d  models', 'polyhaven_campus_textures_2k');
const OUT = join(ROOT, 'public', 'assets', 'textures');

/** Served size of each set's colour and normal maps (px). Keep in step with textureLibrary.ts SURFACE_SIZE. */
export const SIZE = {
  // Close up: indoor floors, walls and dado, stairs, counters and benches, and the main blocks' walls.
  terrazzo_tiles: 2048,
  granite_tile: 2048,
  white_plaster_rough_01: 2048,
  painted_concrete: 2048,
  plastered_wall_03: 2048,
  // The Administration building's coursed stone (its walls are walked past on the way in).
  rough_block_wall: 2048,
  // The RIC's exposed-brick piers, beside its entrance.
  red_brick: 2048,
  // The main gate's guard room and walls (rubble stone in white mortar), and the grey brick-tile block inside it.
  rock_wall_14: 1024,
  brick_wall_003: 1024,
  // The main gate's hipped roof.
  roof_slates_02: 1024,
  // Seen from a few metres or more: weathering patches, house walls, roofs, the ground (packed at 1024 anyway).
  worn_cracked_plaster: 1024,
  // The Civil department's slate canopies (a storey or more up, seen from the ground).
  grey_roof_tiles_02: 1024,
  yellow_plaster: 1024,
  peeling_painted_wall: 1024,
  painted_worn_brick: 1024,
  brick_wall_02: 1024,
  corrugated_iron: 1024,
  rusty_corrugated_iron: 1024,
  concrete_floor_worn_001: 1024,
  clean_asphalt: 1024,
  concrete_pavers: 1024,
  grass_ground: 1024,
  park_dirt: 1024,
  stony_dirt_path: 1024,
  dry_decay_leaves: 1024,
};

/** Sets the High preset reads at 2K, block-compressed (keep in step with textureLibrary.ts, which reads hires.json). */
export const HIRES = {
  // Walls, read as maps by their materials.
  plastered_wall_03: 'maps',
  worn_cracked_plaster: 'maps',
  yellow_plaster: 'maps',
  peeling_painted_wall: 'maps',
  white_plaster_rough_01: 'maps',
  painted_worn_brick: 'maps',
  brick_wall_02: 'maps',
  rough_block_wall: 'maps',
  red_brick: 'maps',
  rock_wall_14: 'maps',
  brick_wall_003: 'maps',
  roof_slates_02: 'maps',
  // The ground's layers (roads, paths, courts, lawns, earth, gravel, leaves): world.ts packs them into arrays.
  clean_asphalt: 'pack',
  concrete_pavers: 'pack',
  painted_concrete: 'pack',
  grass_ground: 'pack',
  park_dirt: 'pack',
  stony_dirt_path: 'pack',
  dry_decay_leaves: 'pack',
};
const HIRES_PX = 2048;

const args = process.argv.slice(2);
const sizeArg = args.find((a) => a.startsWith('--size='));
const override = sizeArg ? Number(sizeArg.slice(7)) : 0;
if (sizeArg && ![512, 1024, 2048].includes(override)) throw new Error(`--size must be 512, 1024 or 2048, not ${sizeArg.slice(7)}`);
const only = args.filter((a) => !a.startsWith('--'));
const sets = Object.keys(SIZE).filter((s) => !only.length || only.includes(s));
for (const s of only) if (!(s in SIZE)) throw new Error(`Unknown set ${s} (add it to SIZE)`);

/** The source map `<slug>_<map>_2k.jpg`, or null. */
const source = (slug, map) => {
  const f = join(SRC, slug, `${slug}_${map}_2k.jpg`);
  return existsSync(f) ? f : null;
};

/** One channel of an image as size² bytes (its first channel: the greyscale maps store the same value in all three). */
const grey = async (file, size) => (await sharp(file).resize(size, size, { kernel: 'lanczos3' }).extractChannel(0).raw().toBuffer());

const jpeg = (img, quality) => img.jpeg({ quality, mozjpeg: true, chromaSubsampling: '4:4:4' });

let bytes = 0;
for (const slug of args.includes('--hires-only') ? [] : sets) {
  const size = override || SIZE[slug];
  const diff = source(slug, 'diff');
  const nor = source(slug, 'nor_gl');
  const rough = source(slug, 'rough');
  if (!diff || !nor || !rough) throw new Error(`${slug}: missing a colour, normal or roughness map in ${join(SRC, slug)}`);
  const ao = source(slug, 'ao');
  const metal = source(slug, 'metal');
  const out = join(OUT, slug);
  mkdirSync(out, { recursive: true });
  // The previous layout (diff.jpg, nor_gl.jpg, rough.jpg, ao.jpg): nothing reads it any more.
  // The old one-file-per-map names go, except in the sets the forest game also uses (src/render/textures.ts loadPbr
  // reads diff, nor_gl and rough by those names; deleting them broke its start once).
  if (!FOREST_SHARED.has(slug)) for (const old of ['diff.jpg', 'nor_gl.jpg', 'rough.jpg', 'ao.jpg', 'disp.jpg']) rmSync(join(out, old), { force: true });

  await jpeg(sharp(diff).resize(size, size, { kernel: 'lanczos3' }), 86).toFile(join(out, `${slug}_diff.jpg`));
  await jpeg(sharp(nor).resize(size, size, { kernel: 'lanczos3' }).removeAlpha(), 92).toFile(join(out, `${slug}_nor_gl.jpg`));

  const a = size / 2;
  const n = a * a;
  const [r, g, b] = await Promise.all([ao ? grey(ao, a) : null, grey(rough, a), metal ? grey(metal, a) : null]);
  const arm = Buffer.alloc(n * 3);
  for (let i = 0; i < n; i += 1) {
    arm[i * 3] = r ? r[i] : 255;
    arm[i * 3 + 1] = g[i];
    arm[i * 3 + 2] = b ? b[i] : 0;
  }
  await jpeg(sharp(arm, { raw: { width: a, height: a, channels: 3 } }), 90).toFile(join(out, `${slug}_arm.jpg`));

  const kb = readdirSync(out).reduce((s, f) => s + statSync(join(out, f)).size, 0) / 1024;
  bytes += kb;
  console.log(`${slug.padEnd(24)} ${size} px (arm ${a})  ao ${ao ? 'yes' : 'white'}  metal ${metal ? 'yes' : 'black'}  ${kb.toFixed(0)} KB`);
}
console.log(`${sets.length} sets, ${(bytes / 1024).toFixed(1)} MB on disk`);

// ------------------------------------------------------------------ the High preset's compressed 2K maps

/** A source map at HIRES_PX, flipped bottom-up, as `channels` 8-bit channels. */
const read2k = async (file, channels) => {
  let img = sharp(file).resize(HIRES_PX, HIRES_PX, { kernel: 'lanczos3' }).flip();
  img = channels === 1 ? img.extractChannel(0) : img.removeAlpha();
  return img.raw().toBuffer();
};

/** Mip chain of an 8-bit image (`ch` channels, `srgb` for colour: filtered in linear light), each level encoded. */
function compress(px, ch, srgb, normal, encode) {
  const n = HIRES_PX * HIRES_PX;
  const f = new Float32Array(n * ch);
  for (let i = 0; i < n * ch; i += 1) f[i] = srgb && i % ch < 3 ? fromSrgb8(px[i]) : px[i] / 255;
  return mipChain(f, HIRES_PX, HIRES_PX, ch).map((m) => {
    const b = new Uint8Array(m.w * m.h * ch);
    for (let i = 0; i < m.w * m.h; i += 1) {
      let nx = 0, ny = 0, nz = 1;
      if (normal) {
        nx = m.data[i * ch] * 2 - 1; ny = m.data[i * ch + 1] * 2 - 1; nz = m.data[i * ch + 2] * 2 - 1;
        const l = Math.hypot(nx, ny, nz) || 1;
        nx /= l; ny /= l; nz /= l;
      }
      for (let c = 0; c < ch; c += 1) {
        let v = m.data[i * ch + c];
        if (normal && c < 3) v = [nx, ny, nz][c] * 0.5 + 0.5;
        else if (srgb && c < 3) v = toSrgb(Math.min(1, v));
        b[i * ch + c] = Math.max(0, Math.min(255, Math.round(v * 255)));
      }
    }
    return { w: m.w, h: m.h, bytes: encode(b, m.w, m.h) };
  });
}

/** Interleaves 3-channel and 1-channel images into RGBA. */
const rgbaOf = (rgb, a) => {
  const out = Buffer.alloc(HIRES_PX * HIRES_PX * 4);
  for (let i = 0; i < HIRES_PX * HIRES_PX; i += 1) {
    out[i * 4] = rgb[i * 3];
    out[i * 4 + 1] = rgb[i * 3 + 1];
    out[i * 4 + 2] = rgb[i * 3 + 2];
    out[i * 4 + 3] = a ? a[i] : 255;
  }
  return out;
};

if (!args.includes('--no-hires')) {
  const manifestFile = join(OUT, 'hires.json');
  const manifest = existsSync(manifestFile) ? JSON.parse(await readFile(manifestFile, 'utf8')) : { size: HIRES_PX, sets: {} };
  manifest.size = HIRES_PX;
  for (const slug of Object.keys(HIRES).filter((s) => !only.length || only.includes(s))) {
    const kind = HIRES[slug];
    const out = join(OUT, slug);
    mkdirSync(out, { recursive: true });
    const t0 = Date.now();
    const diff = await read2k(source(slug, 'diff'), 3);
    const nor = await read2k(source(slug, 'nor_gl'), 3);
    // Mean linear colour (for worldTex.ts's distance fades), from the colour map.
    const mean = [0, 0, 0];
    for (let i = 0; i < HIRES_PX * HIRES_PX; i += 1) for (let c = 0; c < 3; c += 1) mean[c] += fromSrgb8(diff[i * 3 + c]);
    const rgb = mean.map((v) => +(v / (HIRES_PX * HIRES_PX)).toFixed(4));
    const files = [];
    if (kind === 'maps') {
      await writeFile(join(out, `${slug}_diff.bc1`), container(BC1, compress(diff, 3, true, false, encodeBC1)));
      await writeFile(join(out, `${slug}_nor_gl.bc1`), container(BC1, compress(nor, 3, false, true, encodeBC1)));
      files.push('diff.bc1', 'nor_gl.bc1');
    } else {
      const rough = await read2k(source(slug, 'rough'), 1);
      const aoFile = source(slug, 'ao');
      const ao = aoFile ? await read2k(aoFile, 1) : null;
      const colour = rgbaOf(diff, rough);
      const normal = rgbaOf(nor, ao);
      // Colour in sRGB with linear roughness in alpha; the normal renormalised per level, occlusion in alpha.
      await writeFile(join(out, `${slug}_packc.bc3`), container(BC3, compress(colour, 4, true, false, encodeBC3)));
      await writeFile(join(out, `${slug}_packn.bc3`), container(BC3, compress(normal, 4, false, true, encodeBC3)));
      files.push('packc.bc3', 'packn.bc3');
    }
    manifest.sets[slug] = { kind, rgb, files };
    const kb = files.reduce((s, f) => s + statSync(join(out, `${slug}_${f}`)).size, 0) / 1024;
    console.log(`${slug.padEnd(24)} 2K ${kind.padEnd(4)}  ${kb.toFixed(0)} KB  ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  }
  await writeFile(manifestFile, JSON.stringify(manifest, null, 2));
}
