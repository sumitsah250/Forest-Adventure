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

import { existsSync, mkdirSync, readdirSync, rmSync, statSync } from 'node:fs';

/** Sets the forest game loads too, under the old names (kept as they are). */
const FOREST_SHARED = new Set(['concrete_floor_worn_001', 'rusty_corrugated_iron']);
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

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
  // Seen from a few metres or more: weathering patches, house walls, roofs, the ground (packed at 1024 anyway).
  worn_cracked_plaster: 1024,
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
for (const slug of sets) {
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
