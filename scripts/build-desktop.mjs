// The Windows release, in one go (npm run dist:win):
//   1. type-check and build the game (dist/, the production build), locked to one story (see STORY below);
//   2. the icon and installer pictures (scripts/build-desktop-assets.mjs, if they are missing);
//   3. package the app (release/win-unpacked/CampusAdventure.exe), then measure it for the README;
//   4. build the installer from that folder (release/CampusAdventure-Setup.exe, NSIS);
//   5. release/README.txt, with the version, the story and the real sizes.
// Unsigned (no certificate): see release/README.txt and docs/DESKTOP.md.
//
// STORY: the release holds story 2 only ("Blackout at WRC"): the game plays it and nothing else, no story picker.
// CAMPUS_STORY=1, 2 or 3 picks another single story; CAMPUS_STORY=all ships all three with the picker.
// (The Mac app is scripts/build-mac.mjs; both take their words from scripts/release-info.mjs.)

import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { aboutText, mb, oneStory, storiesText as storySection, storyChoice, storyEnv, wrap } from './release-info.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const release = join(root, 'release');
const unpacked = join(release, 'win-unpacked');
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const story = storyChoice();
const env = { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false', ...storyEnv(story) };

/** What the README and the installer's Welcome page say the release holds. */
const one = oneStory(story);
const about = aboutText(story);
const storiesText = storySection(story);

const run = (label, cmd, args) => {
  console.log(`\n== ${label}`);
  const r = spawnSync(cmd, args, { cwd: root, stdio: 'inherit', shell: process.platform === 'win32', env });
  if (r.status !== 0) {
    console.error(`${label} failed (exit ${r.status})`);
    process.exit(r.status ?? 1);
  }
};
const sizeOf = (p) => {
  const s = statSync(p);
  if (!s.isDirectory()) return s.size;
  return readdirSync(p).reduce((t, f) => t + sizeOf(join(p, f)), 0);
};

console.log(one ? `Story: ${one.name} only (story ${story})` : 'Stories: all three, with the picker');
run('type-check and build the game', 'npm', ['run', 'build']);
if (!existsSync(join(root, 'build', 'icon.ico')) || !existsSync(join(root, 'build', 'installerSidebar.bmp'))) {
  run('icon and installer pictures', 'node', ['scripts/build-desktop-assets.mjs']);
}
rmSync(release, { recursive: true, force: true });
run('package the app', 'npx', ['electron-builder', '--win', '--x64', '--dir']);

// The README inside the game's folder: version, story and installed size (the installer's own size is not known yet).
const installed = sizeOf(unpacked);
const readme = readFileSync(join(root, 'build', 'README.txt'), 'utf8')
  .replaceAll('{VERSION}', pkg.version)
  .replace('{ABOUT}', wrap(about))
  .replace('{STORIES}', wrap(storiesText))
  .replaceAll('{INSTALLED_SIZE}', mb(installed));
writeFileSync(join(unpacked, 'README.txt'), readme.replace(' ({SETUP_SIZE})', ''));
// The installer's Welcome page: what this release holds and the space it needs.
const nsis = (s) => s.replaceAll('"', "'").replaceAll('\n', '$\\r$\\n');
const welcome = one ? `${one.name}: ${one.blurb}$\\r$\\n$\\r$\\nAn open-world adventure at IOE Paschimanchal Campus, Pokhara, with Kalki the dune buggy, the go-kart Grand Prix and a whole campus to explore.` : 'An open-world adventure at IOE Paschimanchal Campus, Pokhara: three stories, Kalki the dune buggy, the go-kart Grand Prix, and a whole campus to explore.';
writeFileSync(join(root, 'build', 'about.nsh'), `; Written by scripts/build-desktop.mjs for each build.\n!define GAME_ABOUT "${nsis(welcome)}"\n!define GAME_SIZE "${mb(installed)}"\n`);

// (Relative: the shell would split a full path at its spaces.)
run('build the installer', 'npx', ['electron-builder', '--win', 'nsis', '--x64', '--prepackaged', 'release/win-unpacked']);
const setup = join(release, 'CampusAdventure-Setup.exe');
if (!existsSync(setup)) {
  console.error('release/CampusAdventure-Setup.exe was not made');
  process.exit(1);
}
writeFileSync(join(release, 'README.txt'), readme.replaceAll('{SETUP_SIZE}', mb(statSync(setup).size)));
console.log(`\nrelease/CampusAdventure-Setup.exe   ${mb(statSync(setup).size)}  (${one ? `${one.name} only` : 'all three stories'})`);
console.log(`release/win-unpacked/               ${mb(installed)} (installed size)`);
console.log('release/README.txt');
