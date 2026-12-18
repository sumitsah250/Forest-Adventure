// The Mac release, built on Windows (npm run dist:mac): electron-builder makes Mac apps only on a Mac, so this
// puts one together by hand from the same pieces.
//   1. type-check and build the game (dist/), locked to one story like the Windows release (CAMPUS_STORY);
//   2. pack it with the desktop shell (electron/) into app.asar, exactly what the Windows build ships;
//   3. for each kind of Mac (Apple silicon: arm64; Intel: x64): take Electron's official macOS build (the same
//      version as the Windows one, checksum-verified by @electron/get), name it Campus Quest, give it the game,
//      its icon and its Info.plist, then ad-hoc sign every piece of code in it (scripts/mac-sign.mjs);
//   4. check the signatures from the bytes (checkApp), zip it with its README, and check the zip again;
//   5. release-mac/CampusAdventure-Mac-AppleSilicon.zip and -Intel.zip, and README-Mac.txt beside them.
//
//   node scripts/build-mac.mjs               (everything)
//   node scripts/build-mac.mjs --skip-build  (reuse dist/ from the last build: it must be a one-story build)
//
// Not signed with an Apple Developer ID nor notarised (that needs Apple's $99/year programme): the first open
// on each Mac needs System Settings > Privacy & Security > Open Anyway. See release-mac/README-Mac.txt.

import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import asar from '@electron/asar';
import { downloadArtifact } from '@electron/get';
import sharp from 'sharp';
import { checkApp, plistString, readZip, signApp, writeZip } from './mac-sign.mjs';
import { aboutText, mb, oneStory, storiesText, storyChoice, storyEnv, wrap } from './release-info.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'release-mac');
const stage = join(out, 'stage');
const require = createRequire(join(root, 'package.json'));
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const electronVersion = require('electron/package.json').version;
const story = storyChoice();
const one = oneStory(story);
const APP = 'Campus Quest.app';
const BUNDLE_ID = 'com.sumixdevelopers.campusquest';
const TARGETS = [
  { arch: 'arm64', file: 'CampusAdventure-Mac-AppleSilicon.zip', chip: 'Apple silicon (M1, M2, M3, M4 and later)' },
  { arch: 'x64', file: 'CampusAdventure-Mac-Intel.zip', chip: 'Intel' },
];

const run = (label, cmd, args, env = {}) => {
  console.log(`\n== ${label}`);
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32', env: { ...process.env, ...env } });
  if (r.status !== 0) {
    console.error(`${label} failed (exit ${r.status})`);
    process.exit(r.status ?? 1);
  }
};

console.log(one ? `Story: ${one.name} only (story ${story})` : 'Stories: all three, with the picker');
if (process.argv.includes('--skip-build')) {
  if (!existsSync(join(root, 'dist', 'campus.html'))) {
    console.error('dist/ has no build: run without --skip-build');
    process.exit(1);
  }
  console.log('Reusing dist/ (--skip-build)');
} else {
  run('type-check and build the game', 'npm', ['run', 'build'], storyEnv(story));
}

// ---------------------------------------------------------------- the game, packed as Windows packs it

rmSync(out, { recursive: true, force: true });
mkdirSync(join(stage, 'app'), { recursive: true });
console.log('\n== pack the game (app.asar)');
cpSync(join(root, 'dist'), join(stage, 'app', 'dist'), { recursive: true });
cpSync(join(root, 'electron'), join(stage, 'app', 'electron'), { recursive: true });
writeFileSync(
  join(stage, 'app', 'package.json'),
  JSON.stringify(
    {
      name: pkg.name,
      productName: pkg.build.productName,
      version: pkg.version,
      description: pkg.build.extraMetadata?.description ?? pkg.description,
      author: pkg.author,
      type: pkg.type,
      main: pkg.main,
    },
    null,
    2,
  ),
);
const asarPath = join(stage, 'app.asar');
await asar.createPackage(join(stage, 'app'), asarPath);
const asarData = readFileSync(asarPath);
// Electron checks app.asar against this when its integrity fuse is on (it is off in stock Electron; kept right anyway).
const asarHeaderHash = createHash('sha256').update(asar.getRawHeader(asarPath).headerString).digest('hex');
console.log(`app.asar ${mb(asarData.length)}`);

// ---------------------------------------------------------------- the icon (the game's, on Apple's icon grid)

/** An .icns of PNGs: the icon drawn at 824/1024 of the square, centred, as Mac app icons are. */
async function icns() {
  const svg = readFileSync(join(root, 'public', 'icons', 'campus.svg'));
  const draw = async (size) => {
    const body = Math.round((size * 824) / 1024);
    const pad = Math.floor((size - body) / 2);
    return sharp(svg, { density: Math.max(72, (72 * body) / 512) * 2 })
      .resize(body, body)
      .extend({ top: pad, bottom: size - body - pad, left: pad, right: size - body - pad, background: { r: 0, g: 0, b: 0, alpha: 0 } })
      .png()
      .toBuffer();
  };
  const types = [['icp4', 16], ['icp5', 32], ['icp6', 64], ['ic07', 128], ['ic08', 256], ['ic09', 512], ['ic10', 1024], ['ic11', 32], ['ic12', 64], ['ic13', 256], ['ic14', 512]];
  const parts = [];
  for (const [type, size] of types) {
    const png = await draw(size);
    const head = Buffer.alloc(8);
    head.write(type, 0, 'latin1');
    head.writeUInt32BE(png.length + 8, 4);
    parts.push(head, png);
  }
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.write('icns', 0, 'latin1');
  head.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([head, body]);
}
const icon = await icns();
writeFileSync(join(root, 'build', 'icon.icns'), icon);

// ---------------------------------------------------------------- Info.plist

const xmlEsc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
/** Sets a top-level key of an XML Info.plist (replacing a string or boolean value, or adding the key). */
function setKey(xml, key, valueXml) {
  const re = new RegExp(`(<key>${key}</key>\\s*)(<string>[^<]*</string>|<true/>|<false/>)`);
  if (re.test(xml)) return xml.replace(re, `$1${valueXml}`);
  return xml.replace(/<\/dict>\s*<\/plist>\s*$/, `\t<key>${key}</key>\n\t${valueXml}\n</dict>\n</plist>\n`);
}
const str = (s) => `<string>${xmlEsc(s)}</string>`;

function appInfo(xml) {
  let s = xml;
  s = setKey(s, 'CFBundleDisplayName', str('Campus Quest'));
  s = setKey(s, 'CFBundleName', str('Campus Quest'));
  s = setKey(s, 'CFBundleIdentifier', str(BUNDLE_ID));
  s = setKey(s, 'CFBundleShortVersionString', str(pkg.version));
  s = setKey(s, 'CFBundleVersion', str(pkg.version));
  s = setKey(s, 'CFBundleIconFile', str('icon.icns'));
  s = setKey(s, 'LSApplicationCategoryType', str('public.app-category.adventure-games'));
  s = setKey(s, 'NSHumanReadableCopyright', str('© 2026 Sumix Developers'));
  const integrity = `<key>ElectronAsarIntegrity</key>\n\t<dict>\n\t\t<key>Resources/app.asar</key>\n\t\t<dict>\n\t\t\t<key>algorithm</key>\n\t\t\t<string>SHA256</string>\n\t\t\t<key>hash</key>\n\t\t\t<string>${asarHeaderHash}</string>\n\t\t</dict>\n\t</dict>`;
  const block = /<key>ElectronAsarIntegrity<\/key>\s*<dict>[\s\S]*?<\/dict>\s*<\/dict>/;
  if (!block.test(s)) throw new Error('Info.plist: no ElectronAsarIntegrity to replace');
  s = s.replace(block, integrity);
  return Buffer.from(s, 'utf8');
}

// ---------------------------------------------------------------- README

const MACOS = { 11: 'Big Sur', 12: 'Monterey', 13: 'Ventura', 14: 'Sonoma', 15: 'Sequoia' };
let minMacos = '';
const readmeFor = (zipSize, appSize) =>
  readFileSync(join(root, 'build', 'README-mac.txt'), 'utf8')
    .replaceAll('{VERSION}', pkg.version)
    .replace('{ABOUT}', wrap(aboutText(story)))
    .replace('{STORIES}', wrap(storiesText(story)))
    .replaceAll('{MIN_MACOS}', minMacos)
    .replaceAll('{ZIP_SIZE}', zipSize)
    .replaceAll('{APP_SIZE}', mb(appSize));

// ---------------------------------------------------------------- each Mac

const made = [];
for (const t of TARGETS) {
  console.log(`\n== ${t.file}: Electron ${electronVersion} for macOS ${t.arch}`);
  const zipPath = await downloadArtifact({ version: electronVersion, artifactName: 'electron', platform: 'darwin', arch: t.arch });
  const src = readZip(readFileSync(zipPath));
  const tree = new Map();
  for (const [path, e] of src) if (path === 'Electron.app' || path.startsWith('Electron.app/')) tree.set(APP + path.slice('Electron.app'.length), e);
  const res = `${APP}/Contents/Resources`;
  // The game in, Electron's sample app out; the licences Electron and Chromium ask to travel with them.
  tree.delete(`${res}/default_app.asar`);
  tree.set(`${res}/app.asar`, { type: 'file', mode: 0o100644, data: asarData });
  tree.delete(`${res}/electron.icns`);
  tree.set(`${res}/icon.icns`, { type: 'file', mode: 0o100644, data: icon });
  tree.set(`${res}/LICENSE.electron.txt`, src.get('LICENSE'));
  tree.set(`${res}/LICENSES.chromium.html`, src.get('LICENSES.chromium.html'));
  const info = tree.get(`${APP}/Contents/Info.plist`);
  info.data = appInfo(info.data.toString('utf8'));
  const min = plistString(info.data, 'LSMinimumSystemVersion') ?? '';
  minMacos = `macOS ${min.replace(/\.0$/, '')}${MACOS[parseInt(min, 10)] ? ` ${MACOS[parseInt(min, 10)]}` : ''}`;
  // Helper apps: name their executables (Electron leaves it to the folder name; signing wants it said).
  for (const [path, e] of tree) {
    const m = /^(.*\/Frameworks\/([^/]+)\.app)\/Contents\/Info\.plist$/.exec(path);
    if (!m || plistString(e.data, 'CFBundleExecutable')) continue;
    if (!tree.has(`${m[1]}/Contents/MacOS/${m[2]}`)) throw new Error(`${m[1]}: no executable named ${m[2]}`);
    e.data = Buffer.from(setKey(e.data.toString('utf8'), 'CFBundleExecutable', str(m[2])), 'utf8');
  }

  console.log('signing (ad-hoc)...');
  signApp(tree, APP);
  const problems = checkApp(tree, APP);
  if (problems.length) {
    console.error(`The signed app does not check out:\n  ${problems.join('\n  ')}`);
    process.exit(1);
  }
  const appSize = [...tree.values()].reduce((n, e) => n + (e.data?.length ?? 0), 0);
  console.log(`signed and checked: ${[...tree.values()].filter((e) => e.type === 'file').length} files, ${mb(appSize)}`);

  // The README rides in the zip next to the app (its size line is filled in after a first write).
  const zipOut = join(out, t.file);
  tree.set('README.txt', { type: 'file', mode: 0o100644, data: Buffer.from(readmeFor('{ZIP_SIZE}', appSize)) });
  writeZip(tree, zipOut);
  const size = mb(statSync(zipOut).size);
  tree.set('README.txt', { type: 'file', mode: 0o100644, data: Buffer.from(readmeFor(size, appSize)) });
  writeZip(tree, zipOut);

  // The zip as a Mac will see it: read back and checked again.
  const back = readZip(readFileSync(zipOut));
  const again = checkApp(back, APP);
  const links = [...back.values()].filter((e) => e.type === 'link').length;
  if (again.length || links !== [...tree.values()].filter((e) => e.type === 'link').length) {
    console.error(`${t.file} does not read back right:\n  ${again.join('\n  ')}`);
    process.exit(1);
  }
  console.log(`${t.file}: ${size}, read back and checked (${links} symlinks kept)`);
  made.push({ t, size, appSize });
}

rmSync(stage, { recursive: true, force: true });
writeFileSync(join(out, 'README-Mac.txt'), readmeFor(made[0].size, made[0].appSize));
console.log('');
for (const { t, size } of made) console.log(`release-mac/${t.file.padEnd(38)} ${size}  (${t.chip})`);
console.log('release-mac/README-Mac.txt');
console.log(one ? `${one.name} only. Ad-hoc signed (no Apple Developer ID): first open needs Open Anyway.` : 'All three stories.');
