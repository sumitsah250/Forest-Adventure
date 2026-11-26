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
//
//   node scripts/build-textures.mjs            every set
//   node scripts/build-textures.mjs asphalt_02  just these

import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const SRC = join(ROOT, 'props texture and 3d  models', 'polyhaven_textures_2k', 'polyhaven_textures_2k');
const OUT = join(ROOT, 'public', 'assets', 'textures');

const only = process.argv.slice(2);
const sets = readdirSync(SRC, { withFileTypes: true }).filter((d) => d.isDirectory() && (!only.length || only.includes(d.name))).map((d) => d.name);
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

for (const slug of sets) {
  const dir = join(SRC, slug, 'textures');
  const files = readdirSync(dir);
  const pick = (re) => files.find((f) => re.test(f));
  const diff = pick(/_diff_/);
  const nor = pick(/_nor_gl_/);
  const rough = pick(/_rough_/);
  const arm = pick(/_arm_/);
  if (!diff || !nor || (!rough && !arm)) {
    console.warn(`skip ${slug}: missing maps (${files.join(', ')})`);
    continue;
  }
  const read = (f) => readFileSync(join(dir, f)).toString('base64');
  const out = join(OUT, slug);
  mkdirSync(out, { recursive: true });
  const write = (name, b64) => writeFileSync(join(out, name), Buffer.from(b64, 'base64'));
  write('diff.jpg', await convert(read(diff), 1024, 0.86, -1));
  write('nor_gl.jpg', await convert(read(nor), 1024, 0.9, -1));
  write('rough.jpg', rough ? await convert(read(rough), 512, 0.85, 0) : await convert(read(arm), 512, 0.85, 1));
  console.log(`${slug}: diff, nor_gl, rough${rough ? '' : ' (from ARM green)'}`);
}
await browser.close();
