# Campus Quest for Windows and Mac (the desktop app)

The game as a normal Windows program: one installer (`release/CampusAdventure-Setup.exe`), a Start menu entry and
desktop shortcut, its own window, no browser, Node.js or web server, playable offline. It is the same production
build as the web game (`vite build` → `dist/`) inside an Electron shell.

## Make a release

```
npm run dist:win
```

That type-checks and builds the game, makes the icon and installer pictures if they are missing, packages the app
and builds the installer (about 5 minutes). Out:

| File | What |
| --- | --- |
| `release/CampusAdventure-Setup.exe` | The installer to send (about 325 MB) |
| `release/README.txt` | For players: install, requirements, controls, saves, uninstalling (also installed with the game) |
| `release/win-unpacked/CampusAdventure.exe` | The packaged game, runnable without installing (for testing) |
| `release/*.blockmap`, `latest.yml`, `builder-debug.yml` | electron-builder's by-products (for auto-update, unused; not needed by players) |

**One story only.** The release is Story 2 ("Blackout at WRC") only: the build sets `VITE_STORY_LOCK=2`, so the game
always plays it, the title menu has no story picker, and no saved choice or address can reach another story
(`STORY_LOCK` in `src/campus/story.ts`). `CAMPUS_STORY=1`, `2` or `3` builds a release of another single story;
`CAMPUS_STORY=all npm run dist:win` ships all three with the picker. The README and the installer's Welcome page say
what the build holds (`scripts/build-desktop.mjs` writes `build/about.nsh` and fills `build/README.txt`). The web
build (`npm run build`, the Docker deploy) is unaffected: all three stories.

Bump `version` in `package.json` before a new release: the installer, the exe's properties, Windows' installed-apps
list and the game's menu all show it. Installing a newer version over an older one keeps the player's saves.

Try it without packaging: `npm run desktop` (builds the game, opens it in Electron).

## How it is put together

| File | Role |
| --- | --- |
| `electron/main.mjs` | The shell: serves `dist/` from inside the package over a private `app://campus/` scheme (fetch, WebAssembly and relative asset URLs work as on the web; nothing outside `dist/` is reachable), one window (remembered size, position, maximised and full screen; F11 / Alt+Enter; no menu bar), saves location, single instance, display kept awake while focused, a crashed page reloaded |
| `electron/preload.cjs` | The only bridge to the page: `window.desktop` = quit, set / read full screen, version |
| `src/desktop.ts` | The game's side of it: `desktop` or `null` in a browser |
| `src/pwa.ts`, `src/campus/main.ts`, `src/campus/menu/settingsScreen.ts`, `src/campus/menu/mainMenu.ts` | In the app: no service worker or install button; "Exit game" quits; Settings → Display → Window mode is the real window (Esc stays the pause key) |
| `package.json` → `build` | electron-builder: app id, names, files, the NSIS installer's options |
| `build/installer.nsh` | Installer additions: Welcome page, Finish page with "Play Campus Quest now" and "Create a desktop shortcut", the shortcut on silent installs, removed on uninstall |
| `build/icon.ico`, `build/*.bmp`, `build/keyart.png` | Icon (from `public/icons/campus.svg`, 16-256 px) and installer pictures, made by `scripts/build-desktop-assets.mjs` (`--shoot` films new key art in the game) |
| `build/README.txt` | The players' README (version and sizes filled in by the build) |
| `scripts/build-desktop.mjs` | `npm run dist:win` |
| `scripts/desktop-test.mjs` | `npm run test:desktop` (see Testing) |

Security: no Node.js in the page (context isolation, sandbox), only the three calls above cross over, the window
cannot navigate away or open others (https links open in the browser), no remote content is loaded.

Graphics: the app asks Windows for the fast GPU on laptops with two (`force_high_performance_gpu`) and gives WebGL to
drivers Chromium would otherwise block (`ignore-gpu-blocklist`); without a working GPU, Chromium falls back to software
rendering (slow but running).

## Saves

The game keeps its progress (each story's missions, clues and choices, coins, upgrades, paint) and settings
(graphics, audio, controls) in the page's local storage, as on the web. In the app that is written under the user's
profile, `%APPDATA%\Campus Quest` (Chromium's `Local Storage` folder), with the window's place in `window.json`. Never in
the installation folder: updates and reinstalls keep it, uninstalling keeps it (`deleteAppDataOnUninstall: false`).
To move progress to another PC, copy that folder. (`CAMPUS_QUEST_USER_DATA` points the app elsewhere; the tests use
it so they never touch a player's saves.)

## Installer

NSIS, assisted (not one-click): Welcome → Only for me / Anyone who uses this computer → folder (default
`%LOCALAPPDATA%\Programs\CampusAdventure`, or `C:\Program Files\CampusAdventure` for everyone, which asks for
administrator rights) → install → Finish (play now, desktop shortcut). Start menu entry "Campus Quest". Listed in
Settings → Apps → Installed apps as "Campus Quest", publisher Sumix Developers, with its uninstaller. Silent install:
`CampusAdventure-Setup.exe /S` (add `/D=C:\path` last for the folder).

No license page: none was supplied. To add one, put the text in `build/license.txt` and set `"license":
"build/license.txt"` under `build.nsis` in package.json.

## Code signing (not done)

The installer and the game are **not signed**. Windows SmartScreen warns about unsigned programs downloaded from the
internet ("Windows protected your PC": More info → Run anyway), and some antivirus programs are more suspicious of
them. Signing needs a code-signing certificate from a certificate authority (OV, or EV for instant SmartScreen
reputation; yearly cost, identity checks) or Azure Trusted Signing. With one, set `CSC_LINK` (the .pfx) and
`CSC_KEY_PASSWORD` before `npm run dist:win`, or configure `build.win.azureSignOptions`; electron-builder signs the
exe, the uninstaller and the installer. Nothing else changes.

## Testing

```
npm run test:desktop                                                    # the dev shell (needs dist/)
node scripts/desktop-test.mjs --exe release/win-unpacked/CampusAdventure.exe   # the packaged game
node scripts/desktop-test.mjs --installer release/CampusAdventure-Setup.exe    # install, test, uninstall
```

The app checks: loads from inside the app with no missing file or error, WebGL 2 on the GPU, the three stories on the
menu and each starting its first mission with models and textures loaded, story 2's score and the audio running,
keyboard (walking), mouse (pointer lock, camera), F11 and the Window mode setting, resizing, saves surviving a
restart, quitting cleanly. The installer run adds: silent install, README and uninstaller, Start menu and desktop
shortcuts (and that both start the game), the installed-apps entry, where a player's copy keeps its saves, and an
uninstall that removes the game, both shortcuts and the entry but keeps the saves. Its shortcuts appear on the desktop
and in the Start menu for the few minutes it runs.

Not covered by the scripts: a clean Windows machine or virtual machine (they ran on the development PC, which has
Chrome, Node.js and the source; the app uses none of them), other GPUs, and Windows 10.

## The Mac version (built on Windows)

```
npm run dist:mac                         # build the game, then both Mac zips
node scripts/build-mac.mjs --skip-build  # reuse dist/ (must be a one-story build)
```

Writes `release-mac/CampusAdventure-Mac-AppleSilicon.zip` (M1 and later) and `CampusAdventure-Mac-Intel.zip`
(about 335 MB each), each holding `Campus Quest.app` and README.txt, plus `release-mac/README-Mac.txt`. Same
story lock as Windows (`CAMPUS_STORY`, story 2 by default) and the same app.asar contents: the game and electron/.

electron-builder only makes Mac apps on a Mac, so `scripts/build-mac.mjs` assembles one by hand: Electron's official
macOS build of the same version (downloaded and checksum-checked by @electron/get), renamed Campus Quest, with the
game, an .icns made from public/icons/campus.svg, and an Info.plist with the app's name, id
(com.sumixdevelopers.campusquest), version and asar integrity. Electron's sample app and icon come out; its licences
go into Resources. Helper apps keep Electron's names (Electron finds them by those).

Then `scripts/mac-sign.mjs` **ad-hoc signs** it, the way `codesign --sign -` does: every Mach-O (14 in each build)
gets a SHA-256 code directory, inside out (libraries and helpers, then each framework and helper app with its
resource seal, then the app, which binds its Info.plist and seal). Intel builds of Electron carry no signature at
all, so their binaries get an LC_CODE_SIGNATURE first. The zip keeps Unix modes and the frameworks' symlinks. An
Apple-silicon Mac will not run an unsigned or badly signed app at all ("damaged"), so the script checks its work
from the bytes (`checkApp`, written apart from the signer: page hashes, special slots, every seal, nested cdhashes,
symlinks, executable bits) before and after zipping, and stops on any problem.

Ad-hoc is not Developer ID: Gatekeeper still blocks the first open of a downloaded copy ("Apple could not verify…"),
and the player allows it once in System Settings → Privacy & Security → Open Anyway (README-Mac.txt walks through
it, with `xattr -cr` as the fallback). Removing that needs the Apple Developer Program ($99/year), a Developer ID
certificate, signing with the hardened runtime and notarisation, which means a Mac (or a CI Mac runner) and
electron-builder's own `--mac` build.

The Mac-only parts of the shell: a menu bar with Cmd+Q, Cmd+H, Ctrl+Cmd+F (full screen), Cmd+M, and copy and paste
(Windows keeps no menu), and `window.desktop.mac`, which the Window mode setting uses to name Ctrl+Cmd+F instead of
F11. Saves go to ~/Library/Application Support/Campus Quest.

Tested here: the signatures (checkApp, plus a tamper test that breaks one thing at a time: asar byte, Info.plist,
framework page, resource, library, helper, missing and extra files, a symlink, an executable bit; each is caught),
the zip read by libarchive (`tar -tvf`: symlinks and modes intact), the plists through .NET's XML parser, and the
zip's app.asar run by this PC's Electron through the full app test (`node scripts/desktop-test.mjs --asar …`).
**Not tested: running it on a real Mac.** The first Mac build should be tried on one before it goes out widely.
