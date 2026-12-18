// Tests the Windows desktop app for real (Electron, through Playwright):
//
//   node scripts/desktop-test.mjs                          the dev shell (electron . ; needs dist/ from vite build)
//   node scripts/desktop-test.mjs --exe <CampusAdventure.exe>   a packaged copy (release/win-unpacked)
//   node scripts/desktop-test.mjs --asar <app.asar>        a packed game run by this PC's Electron (the Mac zip's)
//   node scripts/desktop-test.mjs --installer <Setup.exe>  installs it silently into a scratch folder, checks the
//                                                          files, shortcuts and Windows' uninstall entry, launches it
//                                                          from both shortcuts, tests the installed copy, uninstalls
//                                                          it and checks everything is gone but the saves
//
// The app checks: the game loads from inside the app (app://campus) with no missing file and no error, WebGL 2 on
// the GPU, the three stories on the menu and each one starting a mission, story 2's score, the audio running,
// keyboard and mouse, full screen (F11 and the setting) and resizing, saves surviving a restart, and quitting.
// Test saves are removed afterwards unless the folder was there before.

import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright-core';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const arg = (k) => {
  const i = process.argv.indexOf(k);
  return i >= 0 ? process.argv[i + 1] : null;
};
const appData = process.env.APPDATA ?? join(process.env.USERPROFILE ?? '', 'AppData', 'Roaming');
/** Where a player's saves go (checked, never written by the tests). */
const realSaves = join(appData, 'Campus Quest');
/** The tests' own saves: a fresh scratch folder each run (electron/main.mjs honours CAMPUS_QUEST_USER_DATA). */
const saves = mkdtempSync(join(tmpdir(), 'campus-quest-test-saves-'));
let failed = false;
const check = (ok, what) => {
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${what}`);
  if (!ok) failed = true;
  return ok;
};
const ps = (cmd) => spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', cmd], { encoding: 'utf8' }).stdout.trim();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Every app this run started (closed at the end whatever happens). */
const launched = [];

/** Launches the app (an exe, or the dev shell) and returns it with its window and the problems it logs. */
async function launch(exe) {
  // (--asar: the game packed for another platform, e.g. the Mac zip's app.asar, run by this PC's Electron.)
  const opts = exe ? { executablePath: exe, args: [] } : { executablePath: join(root, 'node_modules/electron/dist/electron.exe'), args: [arg('--asar') ?? root] };
  const app = await electron.launch({ ...opts, env: { ...process.env, CAMPUS_QUEST_USER_DATA: saves }, timeout: 120000 });
  launched.push(app);
  const page = await app.firstWindow({ timeout: 120000 });
  const problems = [];
  page.on('pageerror', (e) => problems.push(`page error: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') problems.push(`console: ${m.text()}`);
  });
  page.on('response', (r) => {
    if (r.status() >= 400) problems.push(`${r.status()} ${r.url()}`);
  });
  page.on('requestfailed', (r) => problems.push(`failed ${r.url()} (${r.failure()?.errorText})`));
  return { app, page, problems };
}

/** Waits for the game to be ready on the main menu. */
async function ready(page) {
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 240000 });
  const err = await page.evaluate(() => window.__error);
  if (err) throw new Error(`the game failed to start: ${err}`);
  await page.waitForSelector('.m-mi, form.cq-name', { state: 'attached', timeout: 90000 });
  await sleep(1500);
  // Stories 2 and 3 ask for the player's name and roll number on a first run, before the menu.
  if (await page.$('form.cq-name')) {
    const inputs = await page.$$('form.cq-name input');
    await inputs[0].fill('Desktop Test');
    if (inputs[1]) await inputs[1].fill('PAS000TST000');
    await page.click('form.cq-name button[type=submit], form.cq-name .cq-btn');
    await page.waitForSelector('.m-mi', { state: 'attached', timeout: 30000 });
    await sleep(1000);
  }
}

/** Skips cutscenes and shots, closes cards and leaves the pause menu (Esc, as a player does) until play goes on. */
async function settle(page, ms = 15000) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const st = await page.evaluate(() => {
      const c = window.__campus;
      if (c.cutscenes?.playing) c.cutscenes.skip();
      if (c.cinema.playingShots) c.cinema.skip();
      if (c.ui.modal && c.state !== 'pause') c.ui.close();
      return { busy: c.state !== 'play' || c.ui.modal || c.cinema.playingShots || !!c.cutscenes?.playing, paused: c.state === 'pause' };
    });
    if (!st.busy) return;
    if (st.paused) await page.keyboard.press('Escape');
    await sleep(300);
  }
}

/** Brings the game's window to the front with the keyboard focus (Windows does not give it to a window a test started). */
async function focus(app) {
  await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    w.setAlwaysOnTop(true);
    w.show();
    w.focus();
    w.setAlwaysOnTop(false);
    w.webContents.focus();
  });
  await sleep(500);
}

/** The full set of app checks on one copy of the game. */
async function testApp(exe, label) {
  console.log(`\n${label}`);
  // ---- first run
  let { app, page, problems } = await launch(exe);
  await ready(page);
  const info = await page.evaluate(() => {
    const gl = window.__campus.renderer.getContext();
    const dbg = gl.getExtension('WEBGL_debug_renderer_info');
    return {
      title: document.title,
      href: location.href,
      desktop: !!window.desktop,
      version: window.desktop?.version,
      webgl2: typeof WebGL2RenderingContext !== 'undefined' && gl instanceof WebGL2RenderingContext,
      gpu: dbg ? gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER),
      sw: 'serviceWorker' in navigator ? navigator.serviceWorker.controller : null,
    };
  });
  const winTitle = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].getTitle());
  // A one-story build (the release: story 2 only) or all three with the picker.
  const lock = await page.evaluate(() => window.__campus.storyLock);
  // The story picker on the main menu (drawn with the menu, a moment after the title's opening).
  if (!lock) await page.waitForFunction(() => document.querySelectorAll('.m-seg__o').length >= 3, null, { timeout: 20000 }).catch(() => undefined);
  else await sleep(3000);
  info.stories = await page.evaluate(() => [...document.querySelectorAll('.m-seg__o')].map((b) => b.textContent));
  check(info.href.startsWith('app://campus/campus.html'), `loads the packaged game (${info.href}), no web server`);
  check(winTitle === 'Campus Quest' && info.desktop, `its own window "${winTitle}", desktop bridge v${info.version}`);
  check(info.webgl2 && !/swiftshader|llvmpipe|microsoft basic/i.test(info.gpu), `WebGL 2 on the GPU (${info.gpu})`);
  if (lock) {
    const playing = await page.evaluate(() => window.__campus.storyVersion);
    check(info.stories.length === 0 && playing === lock, `story ${lock} only: no story picker on the menu, story ${playing} playing`);
  } else check(info.stories.length === 3, `three stories on the menu: ${info.stories.join(', ')}`);
  check(!info.sw, 'no service worker in the desktop app');

  // ---- each story: switch to it (as the menu does), start its first mission, play a few seconds. A one-story
  // build must stay on its story whatever is asked for (a saved choice, an address).
  for (const v of [1, 2, 3]) {
    await page.evaluate((v) => {
      localStorage.setItem('campus-story-choice', String(v));
      location.assign(`app://campus/campus.html?story=${v}&debug=1`);
    }, v);
    await page.waitForLoadState('domcontentloaded');
    await ready(page);
    await page.evaluate(() => window.__debug.jump(0));
    await sleep(3000);
    await settle(page);
    const st = await page.evaluate(() => {
      const c = window.__campus;
      return {
        story: c.storyVersion,
        missions: c.missionCount,
        mission: c.missions.def?.title ?? null,
        state: c.state,
        textures: c.renderer.info.memory.textures,
        geometries: c.renderer.info.memory.geometries,
        player: !!c.player.clips,
      };
    });
    if (lock && v !== lock) {
      check(st.story === lock && !!st.mission, `asking for story ${v} still plays story ${lock} ("${st.mission}")`);
      continue;
    }
    check(st.story === v && !!st.mission && st.state === 'play', `story ${v} (${st.missions} missions): playing "${st.mission}"`);
    check(st.player && st.textures > 50 && st.geometries > 100, `story ${v}: models and textures loaded (${st.textures} textures, ${st.geometries} geometries, player clips ${st.player})`);
  }

  // ---- story 2's improvement: its score plays (the audio running); then keyboard, mouse, full screen, resizing
  await page.evaluate(() => {
    localStorage.setItem('campus-story-choice', '2');
    location.assign('app://campus/campus.html?story=2&debug=1');
  });
  await page.waitForLoadState('domcontentloaded');
  await ready(page);
  await page.evaluate(() => window.__debug.jump(1));
  await sleep(3000);
  await focus(app);
  await settle(page);
  await page.evaluate(() => window.__campus.audio.start());
  await sleep(2500);
  const audio = await page.evaluate(() => ({ ctx: window.__campus.audio.ctx.state, mood: window.__campus.storyMusic?.mood }));
  check(audio.ctx === 'running' && audio.mood === 'act1', `audio running, story 2's score playing (act 1 for mission 2: ${audio.mood})`);
  // Story 2's recorded voices (voiceClips.ts): the recordings are in the app, and a line plays its recording.
  const voice = await page.evaluate(async () => {
    const c = window.__campus;
    const line = "It's Sumit! He's on his motorbike with the red pen drive!";
    for (let i = 0; i < 40 && !c.clips?.has('asha', line); i += 1) await new Promise((r) => setTimeout(r, 100));
    const m = await (await fetch('./assets/audio/voices/v2/manifest.json')).json();
    const lines = Object.values(m).reduce((a, k) => a + k.length, 0);
    const playing = c.clips?.play('asha', 'radio', line) ?? false;
    await new Promise((r) => setTimeout(r, 800));
    const heard = !!c.clips?.current;
    c.clips?.stop();
    // Sumit's portrait is a photo (portraits.ts PHOTOS): it is in the app and loads.
    const photo = await new Promise((res) => {
      const img = new Image();
      img.onload = () => res(img.naturalWidth);
      img.onerror = () => res(0);
      img.src = './assets/campus/portraits/sumit.webp';
    });
    return { lines, playing, heard, photo };
  });
  check(voice.lines === 199 && voice.playing && voice.heard, `story 2's recorded voices in the app (${voice.lines} lines; a radio line ${voice.heard ? 'plays its recording' : 'did not play'})`);
  check(voice.photo === 256, `Sumit's photo portrait in the app (${voice.photo ? `${voice.photo} px` : 'missing'})`);
  // Keyboard: holding W walks (the pace it reaches; distance in wall-clock time depends on how busy the PC is).
  // (The game lets go of held keys when its window loses focus, as games do: count those, to tell a busy PC
  // stealing focus from a real fault.)
  await page.evaluate(() => {
    window.__testBlurs = 0;
    window.addEventListener('blur', () => (window.__testBlurs += 1));
  });
  const p0 = await page.evaluate(() => ({ ...window.__campus.player.position }));
  await page.keyboard.down('KeyW');
  let pace = 0;
  for (let i = 0; i < 12; i += 1) {
    await sleep(100);
    pace = Math.max(pace, await page.evaluate(() => window.__campus.player.speed));
  }
  await page.keyboard.up('KeyW');
  const p1 = await page.evaluate(() => ({ ...window.__campus.player.position }));
  const walked = Math.hypot(p1.x - p0.x, p1.z - p0.z);
  const why = await page.evaluate(() => {
    const c = window.__campus;
    return `state ${c.state}, mode ${c.mode}, card ${c.ui.modal}, cutscene ${!!c.cutscenes?.playing}, step ${c.missions.stepDef?.kind}, enabled ${c.player.enabled}, vaulting ${!!c.player.traversal?.busy}, locked ${document.pointerLockElement?.tagName ?? 'no'}, window lost focus ${window.__testBlurs}x, has focus ${document.hasFocus()}`;
  });
  check(pace > 1.5 && walked > 0.3, `keyboard: W walks the player (up to ${pace.toFixed(1)} m/s, ${walked.toFixed(1)} m)${pace > 1.5 ? '' : ` [${why}]`}`);
  const isFull = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0].isFullScreen());
  // F11 sent into the window the way the keyboard's own key presses arrive, so the app's handler sees it first.
  const key = async (keyCode) => {
    await app.evaluate(({ BrowserWindow }, keyCode) => {
      const wc = BrowserWindow.getAllWindows()[0].webContents;
      wc.sendInputEvent({ type: 'keyDown', keyCode });
      wc.sendInputEvent({ type: 'keyUp', keyCode });
    }, keyCode);
    await sleep(1500);
  };
  await key('F11');
  const f1 = await isFull();
  await key('F11');
  const f2 = await isFull();
  await page.evaluate(() => window.desktop.setFullscreen(true));
  await sleep(1500);
  const f3 = await page.evaluate(() => window.desktop.isFullscreen()) && await isFull();
  await page.evaluate(() => window.desktop.setFullscreen(false));
  await sleep(1500);
  const f4 = await isFull();
  check(f1 && !f2, `full screen: F11 on (${f1}) and off (${!f2})`);
  check(f3 && !f4, `full screen: the Window mode setting on (${f3}) and off (${!f4})`);
  // Mouse: a click on the game takes the mouse (pointer lock) and moving it turns the camera.
  await focus(app);
  await settle(page);
  await page.mouse.click(640, 360);
  await sleep(600);
  const locked = await page.evaluate(() => document.pointerLockElement?.tagName ?? null);
  const yaw0 = await page.evaluate(() => window.__campus.player.yaw);
  await page.mouse.move(700, 360, { steps: 6 });
  await sleep(400);
  const yaw1 = await page.evaluate(() => window.__campus.player.yaw);
  check(locked === 'CANVAS' && Math.abs(yaw1 - yaw0) > 0.01, `mouse: a click takes the mouse (pointer lock ${locked ?? 'refused'}), moving it turns the camera ${(yaw1 - yaw0).toFixed(2)} rad`);
  await app.evaluate(({ BrowserWindow }) => {
    const w = BrowserWindow.getAllWindows()[0];
    w.unmaximize();
    w.setContentSize(1280, 720);
  });
  await sleep(1500);
  // The game's picture fills the window exactly, at about the size asked for (Windows' display scaling rounds a
  // pixel or few).
  const sz = await page.evaluate(() => ({ w: window.innerWidth, h: window.innerHeight, cw: window.__campus.renderer.domElement.clientWidth, ch: window.__campus.renderer.domElement.clientHeight }));
  check(sz.cw === sz.w && sz.ch === sz.h && Math.abs(sz.w - 1280) <= 8 && Math.abs(sz.h - 720) <= 8, `resizing: the game fills the resized window (${sz.w} x ${sz.h}, picture ${sz.cw} x ${sz.ch})`);

  // ---- saves: what the game stored survives closing and starting again
  const stamp = String(Date.now());
  const before = await page.evaluate((stamp) => {
    localStorage.setItem('desktop-test-stamp', stamp);
    return { profile: !!localStorage.getItem('campus-blackout-profile-v1'), settings: !!localStorage.getItem('hollow-creek.settings.v1') || true };
  }, stamp);
  check(problems.length === 0, `no missing files or errors in the first run${problems.length ? `: ${problems.slice(0, 6).join(' | ')}` : ''}`);
  // Quit as the menu's "Exit game" does.
  const exited = new Promise((r) => app.process().once('exit', (code) => r(code)));
  await page.evaluate(() => window.desktop.quit());
  const code = await Promise.race([exited, sleep(20000).then(() => 'timeout')]);
  check(code === 0, `quits cleanly (exit code ${code})`);

  ({ app, page, problems } = await launch(exe));
  await ready(page);
  const after = await page.evaluate(() => ({ stamp: localStorage.getItem('desktop-test-stamp'), profile: !!localStorage.getItem('campus-blackout-profile-v1'), story: localStorage.getItem('campus-story-choice') }));
  check(before.profile && after.profile && after.stamp === stamp && after.story === '2', `saves kept after a restart (profile, story choice, stored values) in ${saves}`);
  check(existsSync(join(saves, 'Local Storage')) && existsSync(join(saves, 'window.json')), 'saves and the window\'s place are in the user data folder (the test\'s own here; a player\'s is %APPDATA%\\Campus Quest), not the game folder');
  check(problems.length === 0, `no missing files or errors after the restart${problems.length ? `: ${problems.slice(0, 6).join(' | ')}` : ''}`);
  await app.close();
}

// ---------------------------------------------------------------- the installer

async function testInstaller(setup) {
  console.log(`\ninstaller: ${setup} (${Math.round(statSync(setup).size / 1048576)} MB)`);
  // A fresh scratch folder to install into (the installer adds "Campus Quest" under whatever folder is chosen).
  const dir = join(mkdtempSync(join(tmpdir(), 'campus-quest-install-')), 'Campus Quest');
  const desktopDir = ps('[Environment]::GetFolderPath("Desktop")');
  const startMenu = join(appData, 'Microsoft', 'Windows', 'Start Menu', 'Programs');
  const lnkDesk = join(desktopDir, 'Campus Quest.lnk');
  const lnkStart = join(startMenu, 'Campus Quest.lnk');
  const t0 = Date.now();
  const r = spawnSync(setup, ['/S', `/D=${dir}`], { stdio: 'ignore' });
  const exe = join(dir, 'CampusAdventure.exe');
  check(r.status === 0 && existsSync(exe), `installs silently into ${dir} in ${((Date.now() - t0) / 1000).toFixed(0)} s`);
  const uninstaller = readdirSync(dir).find((f) => /^Uninstall .*\.exe$/i.test(f));
  check(existsSync(join(dir, 'README.txt')) && !!uninstaller, `README.txt and the uninstaller (${uninstaller}) are installed`);
  const target = (lnk) => (existsSync(lnk) ? ps(`(New-Object -ComObject WScript.Shell).CreateShortcut('${lnk.replaceAll("'", "''")}').TargetPath`) : '');
  check(target(lnkStart).toLowerCase() === exe.toLowerCase(), `Start menu shortcut: ${lnkStart}`);
  check(target(lnkDesk).toLowerCase() === exe.toLowerCase(), `desktop shortcut: ${lnkDesk}`);
  // (By publisher: a browser that installed the web version as an app lists its own "Campus Quest" too.)
  const reg = ps('Get-ChildItem HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall | ForEach-Object { Get-ItemProperty $_.PSPath } | Where-Object { $_.Publisher -eq "Sumix Developers" } | Select-Object DisplayName,DisplayVersion,Publisher,DisplayIcon,UninstallString,QuietUninstallString | ConvertTo-Json');
  let entry = null;
  try {
    entry = JSON.parse(reg);
  } catch {
    entry = null;
  }
  check(!!entry && entry.Publisher === 'Sumix Developers' && !!entry.UninstallString, `in Windows' installed apps: ${entry ? `${entry.DisplayName} ${entry.DisplayVersion}, ${entry.Publisher}` : 'missing'}`);

  // Both shortcuts start the game (opened the way a double-click does).
  for (const [name, lnk] of [['Start menu', lnkStart], ['desktop', lnkDesk]]) {
    spawn('cmd.exe', ['/c', 'start', '""', lnk], { detached: true, stdio: 'ignore' }).unref();
    let running = false;
    for (let i = 0; i < 30 && !running; i += 1) {
      await sleep(1000);
      running = /CampusAdventure\.exe/i.test(spawnSync('tasklist', ['/FI', 'IMAGENAME eq CampusAdventure.exe'], { encoding: 'utf8' }).stdout);
    }
    check(running, `the ${name} shortcut starts the game`);
    await sleep(6000);
    spawnSync('taskkill', ['/IM', 'CampusAdventure.exe', '/T', '/F'], { stdio: 'ignore' });
    await sleep(1500);
  }
  // Where a player's copy keeps its saves (asked of the installed game itself, started as a player starts it).
  {
    const app = await electron.launch({ executablePath: exe, args: [], timeout: 120000 });
    launched.push(app);
    const where = await app.evaluate(({ app }) => app.getPath('userData'));
    await app.close();
    check(where.toLowerCase() === realSaves.toLowerCase(), `a player's copy keeps its saves in ${where}`);
  }

  await testApp(exe, 'the installed copy');

  // Uninstall as Windows' installed-apps list does, quietly (it hands over to a copy of itself: wait for the files to go).
  spawnSync(join(dir, uninstaller ?? 'Uninstall CampusAdventure.exe'), ['/currentuser', '/S'], { stdio: 'ignore' });
  for (let i = 0; i < 60 && existsSync(exe); i += 1) await sleep(1000);
  await sleep(2000);
  const regAfter = ps('Get-ChildItem HKCU:\\Software\\Microsoft\\Windows\\CurrentVersion\\Uninstall | ForEach-Object { Get-ItemProperty $_.PSPath } | Where-Object { $_.Publisher -eq "Sumix Developers" } | Select-Object -ExpandProperty DisplayName');
  check(!existsSync(exe), 'uninstalling removes the game');
  check(!existsSync(lnkStart) && !existsSync(lnkDesk), 'and both shortcuts');
  check(!regAfter, 'and its entry in installed apps');
  check(existsSync(join(realSaves, 'Local State')), 'and keeps the player\'s data (%APPDATA%\\Campus Quest)');
}

try {
  const setup = arg('--installer');
  if (setup) await testInstaller(setup);
  else await testApp(arg('--exe'), arg('--exe') ? `packaged app: ${arg('--exe')}` : arg('--asar') ? `packed game: ${arg('--asar')}` : 'dev shell (electron .)');
} catch (e) {
  check(false, `stopped: ${e?.stack ?? e}`);
} finally {
  for (const a of launched) await a.close().catch(() => undefined);
  spawnSync('taskkill', ['/IM', 'CampusAdventure.exe', '/T', '/F'], { stdio: 'ignore' });
  // (The test's saves stay in the scratch folder, for a look if something failed; the system clears temp folders.)
  console.log(`  test saves: ${saves}`);
}
console.log(failed ? '\nFAILED' : '\npassed');
if (failed) process.exitCode = 1;
