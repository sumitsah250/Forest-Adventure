// The drone orthophoto with every mapped building's outline and name: node ortho-map.mjs <projectRoot> <out.jpg> [x0 z0 x1 z1] [px per m]
// rgb.u8 is a 1761 x 1761 RGB grid, 0.5 m cells, row = round((z + 440) / 0.5), col = round((x + 440) / 0.5).
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const root = process.argv[2];
const out = process.argv[3];
const [x0, z0, x1, z1] = (process.argv.slice(4, 8).length === 4 ? process.argv.slice(4, 8) : ['-340', '-260', '340', '260']).map(Number);
const ppm = Number(process.argv[8] ?? 2);
const sharp = (await import(pathToFileURL(join(root, 'node_modules/sharp/lib/index.js')).href)).default;
const { createServer } = await import(pathToFileURL(join(root, 'node_modules/vite/dist/node/index.js')).href);
const server = await createServer({ root, logLevel: 'error', configFile: false, server: { middlewareMode: true, hmr: false, watch: null }, appType: 'custom' });
try {
  const { DATA } = await server.ssrLoadModule('/src/campus/geo.ts');
  const N = 1761;
  const rgb = readFileSync(join(root, 'actual models/.cache/rgb.u8'));
  const c0 = Math.round((x0 + 440) / 0.5), c1 = Math.round((x1 + 440) / 0.5);
  const r0 = Math.round((z0 + 440) / 0.5), r1 = Math.round((z1 + 440) / 0.5);
  const w = c1 - c0, h = r1 - r0;
  const crop = Buffer.alloc(w * h * 3);
  for (let r = 0; r < h; r += 1) rgb.copy(crop, r * w * 3, ((r0 + r) * N + c0) * 3, ((r0 + r) * N + c0 + w) * 3);
  const W = Math.round((x1 - x0) * ppm), H = Math.round((z1 - z0) * ppm);
  const X = (x) => ((x - x0) * ppm).toFixed(1), Z = (z) => ((z - z0) * ppm).toFixed(1);
  let svg = `<svg width="${W}" height="${H}" xmlns="http://www.w3.org/2000/svg">`;
  for (const l of DATA.lines) {
    if (!['service', 'residential', 'footway', 'path', 'steps', 'primary', 'secondary', 'tertiary', 'unclassified', 'track'].includes(l.kind) || l.area) continue;
    const col = l.kind === 'footway' || l.kind === 'path' ? '#ffd23a' : l.kind === 'steps' ? '#ff6a00' : '#ffffff';
    svg += `<polyline points="${l.pts.map((p) => `${X(p[0])},${Z(p[1])}`).join(' ')}" fill="none" stroke="${col}" stroke-opacity="0.55" stroke-width="${l.kind === 'footway' || l.kind === 'path' ? 1 : 2}"/>`;
  }
  svg += `<polygon points="${DATA.boundary.map((p) => `${X(p[0])},${Z(p[1])}`).join(' ')}" fill="none" stroke="#ff3030" stroke-width="2" stroke-dasharray="6 4"/>`;
  const labels = [];
  for (const b of DATA.buildings) {
    const cx = b.pts.reduce((s, p) => s + p[0], 0) / b.pts.length;
    const cz = b.pts.reduce((s, p) => s + p[1], 0) / b.pts.length;
    if (cx < x0 || cx > x1 || cz < z0 || cz > z1) continue;
    svg += `<polygon points="${b.pts.map((p) => `${X(p[0])},${Z(p[1])}`).join(' ')}" fill="none" stroke="${b.name || b.ref ? '#00e5ff' : '#9cff57'}" stroke-width="1.5"/>`;
    const name = (b.name ?? b.ref ?? `(${cx.toFixed(0)},${cz.toFixed(0)})`).replace(/&/g, '&amp;').replace(/</g, '&lt;');
    labels.push(`<text x="${X(cx)}" y="${Z(cz)}" font-family="Arial" font-size="${b.name || b.ref ? 11 : 8}" font-weight="bold" fill="${b.name || b.ref ? '#ffffff' : '#d8ffb8'}" stroke="#000" stroke-width="2.5" paint-order="stroke" text-anchor="middle">${name}</text>`);
  }
  // A metre grid every 50 m, labelled.
  for (let gx = Math.ceil(x0 / 50) * 50; gx <= x1; gx += 50) svg += `<line x1="${X(gx)}" y1="0" x2="${X(gx)}" y2="${H}" stroke="#fff" stroke-opacity="0.25"/><text x="${+X(gx) + 2}" y="12" font-size="10" fill="#fff" font-family="Arial">x ${gx}</text>`;
  for (let gz = Math.ceil(z0 / 50) * 50; gz <= z1; gz += 50) svg += `<line x1="0" y1="${Z(gz)}" x2="${W}" y2="${Z(gz)}" stroke="#fff" stroke-opacity="0.25"/><text x="2" y="${+Z(gz) - 2}" font-size="10" fill="#fff" font-family="Arial">z ${gz}</text>`;
  svg += labels.join('') + '</svg>';
  const base = await sharp(crop, { raw: { width: w, height: h, channels: 3 } }).resize(W, H).modulate({ brightness: 0.85 }).png().toBuffer();
  await sharp(base).composite([{ input: Buffer.from(svg), top: 0, left: 0 }]).jpeg({ quality: 82 }).toFile(out);
  console.log(out, W, 'x', H);
} finally {
  await server.close();
}
