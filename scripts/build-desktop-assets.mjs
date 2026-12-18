// The Windows app's artwork, made from the game's own: the icon (public/icons/campus.svg, the same one the web
// app installs with) at every size Windows asks for, and the installer's pictures (the tall sidebar on the
// Welcome and Finish pages, the banner on the others) from key art filmed in the game itself.
//
//   node scripts/build-desktop-assets.mjs            (films the key art if build/keyart.png is missing)
//   node scripts/build-desktop-assets.mjs --shoot    (films it again)
//
// Writes build/icon.ico, build/icon.png, electron/icon.png, build/keyart.png, build/installerSidebar.bmp,
// build/uninstallerSidebar.bmp and build/installerHeader.bmp.

import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const build = join(root, 'build');
await mkdir(build, { recursive: true });
const svg = await readFile(join(root, 'public/icons/campus.svg'));

// ---------------------------------------------------------------- the icon

/** A Windows .ico with PNG images inside (Windows Vista and later read these at every size). */
function ico(pngs) {
  const head = Buffer.alloc(6 + 16 * pngs.length);
  head.writeUInt16LE(0, 0);
  head.writeUInt16LE(1, 2);
  head.writeUInt16LE(pngs.length, 4);
  let offset = head.length;
  pngs.forEach(({ size, data }, i) => {
    const e = 6 + i * 16;
    head.writeUInt8(size >= 256 ? 0 : size, e);
    head.writeUInt8(size >= 256 ? 0 : size, e + 1);
    head.writeUInt8(0, e + 2);
    head.writeUInt8(0, e + 3);
    head.writeUInt16LE(1, e + 4);
    head.writeUInt16LE(32, e + 6);
    head.writeUInt32LE(data.length, e + 8);
    head.writeUInt32LE(offset, e + 12);
    offset += data.length;
  });
  return Buffer.concat([head, ...pngs.map((p) => p.data)]);
}
const render = (size) => sharp(svg, { density: Math.max(72, (72 * size) / 64) }).resize(size, size).png().toBuffer();
const sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256];
const pngs = await Promise.all(sizes.map(async (size) => ({ size, data: await render(size) })));
await writeFile(join(build, 'icon.ico'), ico(pngs));
await writeFile(join(build, 'icon.png'), await render(512));
await writeFile(join(root, 'electron', 'icon.png'), await render(256));
console.log('build/icon.ico (16-256 px), build/icon.png, electron/icon.png');

// ---------------------------------------------------------------- key art, filmed in the game

const keyart = join(build, 'keyart.png');
if (!existsSync(keyart) || process.argv.includes('--shoot')) {
  const { chromium } = await import('playwright-core');
  const { createServer } = await import('vite');
  const server = await createServer({ root, configFile: join(root, 'vite.config.ts'), server: { port: 5193, strictPort: true, hmr: false, watch: null }, logLevel: 'warn' });
  await server.listen();
  const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));
  const browser = await chromium.launch({ executablePath, headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 900 } });
    await page.goto('http://localhost:5193/campus.html?test&quality=high&story=2', { waitUntil: 'commit', timeout: 240000 });
    await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 240000 });
    // The title screen's own camera (a slow pass over the campus at dusk); every interface layer hidden.
    await page.waitForTimeout(9000);
    await page.addStyleTag({ content: 'body > *:not(canvas) { visibility: hidden !important; } canvas { visibility: visible !important; }' });
    await page.waitForTimeout(600);
    await page.screenshot({ path: keyart });
    console.log('build/keyart.png (filmed on the title screen)');
  } finally {
    await browser.close();
    await server.close();
  }
}

// ---------------------------------------------------------------- the installer's pictures (24-bit BMP, as NSIS wants)

/** Raw RGB (top row first) as a 24-bit BMP (bottom row first, rows padded to 4 bytes). */
function bmp(rgb, w, h) {
  const row = Math.ceil((w * 3) / 4) * 4;
  const out = Buffer.alloc(54 + row * h);
  out.write('BM', 0);
  out.writeUInt32LE(out.length, 2);
  out.writeUInt32LE(54, 10);
  out.writeUInt32LE(40, 14);
  out.writeInt32LE(w, 18);
  out.writeInt32LE(h, 22);
  out.writeUInt16LE(1, 26);
  out.writeUInt16LE(24, 28);
  out.writeUInt32LE(row * h, 34);
  out.writeInt32LE(2835, 38);
  out.writeInt32LE(2835, 42);
  for (let y = 0; y < h; y += 1) {
    const dst = 54 + (h - 1 - y) * row;
    for (let x = 0; x < w; x += 1) {
      const s = (y * w + x) * 3;
      out[dst + x * 3] = rgb[s + 2];
      out[dst + x * 3 + 1] = rgb[s + 1];
      out[dst + x * 3 + 2] = rgb[s];
    }
  }
  return out;
}
const toBmp = async (img, w, h) => bmp(await img.removeAlpha().raw().toBuffer(), w, h);

// Sidebar, 164 x 314: a tall slice of the key art under a dusk gradient, the icon, the title and the studio.
const SW = 164;
const SH = 314;
const art = sharp(keyart);
const meta = await art.metadata();
const sliceW = Math.round((meta.height * SW) / SH);
const sideArt = await sharp(keyart)
  .extract({ left: Math.round(meta.width * 0.55 - sliceW / 2), top: 0, width: sliceW, height: meta.height })
  .resize(SW, SH)
  .modulate({ brightness: 0.85, saturation: 1.05 })
  .toBuffer();
const iconSmall = await render(72);
const sideOverlay = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${SW}" height="${SH}">
  <defs>
    <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#0b1730" stop-opacity="0.92"/>
      <stop offset="0.42" stop-color="#0b1730" stop-opacity="0.35"/>
      <stop offset="0.7" stop-color="#05070c" stop-opacity="0.15"/>
      <stop offset="1" stop-color="#05070c" stop-opacity="0.9"/>
    </linearGradient>
  </defs>
  <rect width="${SW}" height="${SH}" fill="url(#g)"/>
  <text x="82" y="122" text-anchor="middle" font-family="Segoe UI, Arial" font-weight="700" font-size="21" letter-spacing="2" fill="#f2d27a">CAMPUS</text>
  <text x="82" y="146" text-anchor="middle" font-family="Segoe UI, Arial" font-weight="700" font-size="21" letter-spacing="2" fill="#f2d27a">QUEST</text>
  <text x="82" y="165" text-anchor="middle" font-family="Segoe UI, Arial" font-size="8" letter-spacing="1" fill="#dfe6f3">IOE PASCHIMANCHAL CAMPUS</text>
  <text x="82" y="176" text-anchor="middle" font-family="Segoe UI, Arial" font-size="8" letter-spacing="1" fill="#dfe6f3">POKHARA</text>
  <text x="82" y="300" text-anchor="middle" font-family="Segoe UI, Arial" font-size="9" letter-spacing="1.5" fill="#c9d2e3">SUMIX DEVELOPERS</text>
</svg>`);
const sidebar = sharp(sideArt).composite([
  { input: sideOverlay, left: 0, top: 0 },
  { input: iconSmall, left: Math.round((SW - 72) / 2), top: 22 },
]);
const sideBmp = await toBmp(sidebar, SW, SH);
await writeFile(join(build, 'installerSidebar.bmp'), sideBmp);
await writeFile(join(build, 'uninstallerSidebar.bmp'), sideBmp);
await sharp(await sharp(sideArt).composite([{ input: sideOverlay }, { input: iconSmall, left: Math.round((SW - 72) / 2), top: 22 }]).png().toBuffer()).toFile(join(build, 'installerSidebar.preview.png'));
console.log('build/installerSidebar.bmp, build/uninstallerSidebar.bmp (164 x 314)');

// Header, 150 x 57 (top right of the inner pages): the icon and the title on a dusk strip of the key art.
const HW = 150;
const HH = 57;
const headArt = await sharp(keyart).resize(HW * 4, Math.round((meta.height * HW * 4) / meta.width)).extract({ left: HW * 2, top: Math.round(HH * 1.2), width: HW, height: HH }).modulate({ brightness: 0.7 }).toBuffer();
const headOverlay = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${HW}" height="${HH}">
  <rect width="${HW}" height="${HH}" fill="#0b1730" fill-opacity="0.55"/>
  <text x="56" y="27" font-family="Segoe UI, Arial" font-weight="700" font-size="14" letter-spacing="1" fill="#f2d27a">CAMPUS</text>
  <text x="56" y="44" font-family="Segoe UI, Arial" font-weight="700" font-size="14" letter-spacing="1" fill="#f2d27a">QUEST</text>
</svg>`);
const header = sharp(headArt).composite([{ input: headOverlay }, { input: await render(42), left: 8, top: 7 }]);
await writeFile(join(build, 'installerHeader.bmp'), await toBmp(header, HW, HH));
console.log('build/installerHeader.bmp (150 x 57)');
await copyFile(join(build, 'icon.png'), join(build, 'icon-512.png'));
