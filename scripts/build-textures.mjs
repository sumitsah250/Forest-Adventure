// Builds the game's copies of the Poly Haven 2K surface textures (CC0) in
// "props texture and 3d  models/polyhaven_textures_2k/polyhaven_textures_2k/<slug>/textures/":
//
//   public/assets/textures/<slug>/diff.jpg     colour, 1024 px
//   public/assets/textures/<slug>/nor_gl.jpg   normal (OpenGL), 1024 px
//   public/assets/textures/<slug>/rough.jpg    roughness, 512 px (from the rough map, or the green channel of the ARM map)
//
// That is the layout render/textures.ts loadPbr() reads. 2K would be four times the memory on the GPU for
// detail nobody sees at play distance (phones shrink them further, to their texture cap).
// Resized and encoded by the local Chrome (playwright-core): there is no image encoder in Node.
// Maps that come only as OpenEXR (some 4K sets: normal and roughness) are decoded here with three's
// EXRLoader and box-filtered down first. A source folder's resolution suffix is dropped from the slug
// ("grass_ground_4k.blend" is built as "grass_ground").
//
//   node scripts/build-textures.mjs            every set
//   node scripts/build-textures.mjs asphalt_02  just these

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { FloatType } from 'three';
import { EXRLoader } from 'three/examples/jsm/loaders/EXRLoader.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(ROOT, 'props texture and 3d  models', 'polyhaven_textures_2k', 'polyhaven_textures_2k');
const OUT = join(ROOT, 'public', 'assets', 'textures');

const only = process.argv.slice(2);
const sets = readdirSync(SRC, { withFileTypes: true }).filter((d) => d.isDirectory() && (!only.length || only.includes(d.name) || only.includes(d.name.replace(/_\dk(\.blend)?$/, '')))).map((d) => d.name);
if (!sets.length) throw new Error(`No texture sets found in ${SRC}`);

const { chromium } = await import('playwright-core');
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/usr/bin/google-chrome', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath: exe, headless: true });
const page = await browser.newPage();

/** Resize a JPEG in the browser; `channel` keeps one channel as grey (the ARM map's roughness is green). */
const convert = (data, size, quality, channel) => page.evaluate(async ({ data, size, quality, channel }) => {
  const img = new Image();
  img.src = `data:image/jpeg;base64,${data}`;
  await img.decode();
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, size, size);
  if (channel >= 0) {
    const d = g.getImageData(0, 0, size, size);
    for (let i = 0; i < d.data.length; i += 4) {
      const v = d.data[i + channel];
      d.data[i] = d.data[i + 1] = d.data[i + 2] = v;
    }
    g.putImageData(d, 0, 0);
  }
  return c.toDataURL('image/jpeg', quality).split(',')[1];
}, { data, size, quality, channel });

/** Encode raw RGBA bytes (size², top row first) as a JPEG in the browser. */
const encode = (rgba, size, quality) => page.evaluate(async ({ data, size, quality }) => {
  const bytes = Uint8ClampedArray.from(atob(data), (ch) => ch.charCodeAt(0));
  const c = document.createElement('canvas');
  c.width = c.height = size;
  c.getContext('2d').putImageData(new ImageData(bytes, size, size), 0, 0);
  return c.toDataURL('image/jpeg', quality).split(',')[1];
}, { data: Buffer.from(rgba).toString('base64'), size, quality });

/**
 * An OpenEXR map box-filtered to size² RGBA bytes, top row first (EXRLoader returns rows bottom-up).
 * Values are taken as they are stored (normal and roughness maps hold 0..1 data, no tone curve);
 * `channel` >= 0 keeps one channel as grey.
 */
function exrBytes(file, size, channel) {
  const loader = new EXRLoader();
  loader.setDataType(FloatType);
  const buf = readFileSync(file);
  const { width, height, data } = loader.parse(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
  const fx = width / size;
  const fy = height / size;
  const out = new Uint8Array(size * size * 4);
  for (let y = 0; y < size; y += 1) {
    const y0 = Math.floor(y * fy);
    const y1 = Math.max(y0 + 1, Math.floor((y + 1) * fy));
    for (let x = 0; x < size; x += 1) {
      const x0 = Math.floor(x * fx);
      const x1 = Math.max(x0 + 1, Math.floor((x + 1) * fx));
      const s = [0, 0, 0];
      for (let sy = y0; sy < y1; sy += 1) {
        const row = (height - 1 - sy) * width;
        for (let sx = x0; sx < x1; sx += 1) {
          const i = (row + sx) * 4;
          s[0] += data[i];
          s[1] += data[i + 1];
          s[2] += data[i + 2];
        }
      }
      const n = (y1 - y0) * (x1 - x0);
      const o = (y * size + x) * 4;
      for (let k = 0; k < 3; k += 1) out[o + k] = Math.round(Math.min(1, Math.max(0, s[channel >= 0 ? channel : k] / n)) * 255);
      out[o + 3] = 255;
    }
  }
  return out;
}

for (const dirName of sets) {
  const slug = dirName.replace(/_\dk(\.blend)?$/, '');
  const dir = join(SRC, dirName, 'textures');
  const files = readdirSync(dir);
  // A JPEG or PNG where there is one, else the EXR.
  const pick = (re) => files.find((f) => re.test(f) && !/\.exr$/i.test(f)) ?? files.find((f) => re.test(f));
  const diff = pick(/_diff_/);
  const nor = pick(/_nor_gl_/);
  const rough = pick(/_rough_/);
  const arm = pick(/_arm_/);
  if (!diff || !nor || (!rough && !arm)) {
    console.warn(`skip ${dirName}: missing maps (${files.join(', ')})`);
    continue;
  }
  const read = (f) => readFileSync(join(dir, f)).toString('base64');
  const exr = (f) => /\.exr$/i.test(f);
  const out = join(OUT, slug);
  mkdirSync(out, { recursive: true });
  const write = (name, b64) => writeFileSync(join(out, name), Buffer.from(b64, 'base64'));
  write('diff.jpg', await convert(read(diff), 1024, 0.86, -1));
  write('nor_gl.jpg', exr(nor) ? await encode(exrBytes(join(dir, nor), 1024, -1), 1024, 0.9) : await convert(read(nor), 1024, 0.9, -1));
  const roughJpg = rough
    ? (exr(rough) ? await encode(exrBytes(join(dir, rough), 512, 0), 512, 0.85) : await convert(read(rough), 512, 0.85, 0))
    : await convert(read(arm), 512, 0.85, 1);
  write('rough.jpg', roughJpg);
  console.log(`${slug}: diff, nor_gl${exr(nor) ? ' (from EXR)' : ''}, rough${rough ? (exr(rough) ? ' (from EXR)' : '') : ' (from ARM green)'}`);
}
await browser.close();
