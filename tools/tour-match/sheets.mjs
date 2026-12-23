// Contact sheets of the tour's frames: node sheets.mjs <projectRoot> <framesDir> <outDir> [secondsPerFrame=2] [perSheet=30]
// Frame fNNNN.jpg is at (NNNN - 1) * secondsPerFrame seconds; each thumbnail is labelled m:ss.
import { mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const [root, framesDir, outDir] = process.argv.slice(2);
const step = Number(process.argv[5] ?? 2);
const per = Number(process.argv[6] ?? 30);
const sharp = (await import(pathToFileURL(join(root, 'node_modules/sharp/lib/index.js')).href)).default;
mkdirSync(outDir, { recursive: true });
const files = readdirSync(framesDir).filter((f) => /^f\d+\.jpg$/.test(f)).sort();
const W = 384, H = 216, cols = 6;
const stamp = (i) => { const s = (i - 1) * step; return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`; };
for (let k = 0; k * per < files.length; k += 1) {
  const chunk = files.slice(k * per, (k + 1) * per);
  const rows = Math.ceil(chunk.length / cols);
  const tiles = [];
  for (let j = 0; j < chunk.length; j += 1) {
    const n = Number(chunk[j].slice(1, -4));
    const img = await sharp(join(framesDir, chunk[j])).resize(W, H).toBuffer();
    const label = Buffer.from(`<svg width="${W}" height="${H}"><rect x="0" y="0" width="64" height="26" fill="black" opacity="0.7"/><text x="6" y="19" font-family="Arial" font-size="18" font-weight="bold" fill="#ffe14a">${stamp(n)}</text></svg>`);
    tiles.push({ input: await sharp(img).composite([{ input: label, top: 0, left: 0 }]).toBuffer(), left: (j % cols) * W, top: Math.floor(j / cols) * H });
  }
  const file = join(outDir, `sheet-${String(k + 1).padStart(2, '0')}.jpg`);
  await sharp({ create: { width: cols * W, height: rows * H, channels: 3, background: '#000' } }).composite(tiles).jpeg({ quality: 80 }).toFile(file);
  console.log(file, chunk[0], '..', chunk[chunk.length - 1]);
}
