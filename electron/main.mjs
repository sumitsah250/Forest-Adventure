// Campus Quest for Windows and Mac: the desktop shell around the built game (dist/, made by `vite build`).
// (Windows: scripts/build-desktop.mjs, an installer. Mac: scripts/build-mac.mjs, a zipped app; saves in
// ~/Library/Application Support/Campus Quest.)
//
//  - The game is served from inside the package over a private, secure scheme (app://campus/...), so its
//    relative asset URLs, fetch() and WebAssembly work exactly as on the web, with no local web server and no
//    file:// quirks. Nothing outside dist/ can be read through it.
//  - One window, the game's own: no menu bar, F11 or Alt+Enter for full screen (borderless), Esc left to the
//    game (pause). Its size, position, maximised and full-screen state are remembered between runs.
//  - Saves: the game keeps its progress and settings in the page's storage, which Electron writes under the
//    user's profile (%APPDATA%\Campus Quest), never in the installation folder, so they survive updates and
//    reinstalls (and uninstalling leaves them, as a game's saves should).
//  - Security: no Node in the page (context isolation, sandbox); the preload exposes three calls (quit, full
//    screen, its state); the page cannot navigate away or open windows (https links open in the browser).

import { app, BrowserWindow, Menu, ipcMain, net, powerSaveBlocker, protocol, screen, shell } from 'electron';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, normalize, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
/** The built game: dist/ beside this folder (inside app.asar once packaged). */
const GAME = normalize(join(here, '..', 'dist'));
const SCHEME = 'app';
const HOST = 'campus';
const ORIGIN = `${SCHEME}://${HOST}`;
const START = `${ORIGIN}/campus.html`;
const NAME = 'Campus Quest';

app.setName(NAME);
// Saves and settings live here whatever the installed folder or the exe's name (%APPDATA%\Campus Quest).
// (scripts/desktop-test.mjs points CAMPUS_QUEST_USER_DATA at a scratch folder, so tests never touch a player's saves.)
app.setPath('userData', process.env.CAMPUS_QUEST_USER_DATA || join(app.getPath('appData'), NAME));
if (process.platform === 'win32') app.setAppUserModelId('com.sumixdevelopers.campusquest');
// Laptops with two GPUs: run on the fast one. Graphics drivers Chromium does not trust still get WebGL (the game
// needs it); a driver that cannot cope falls back to software rendering.
app.commandLine.appendSwitch('force_high_performance_gpu');
app.commandLine.appendSwitch('ignore-gpu-blocklist');

protocol.registerSchemesAsPrivileged([
  { scheme: SCHEME, privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
]);

// One copy at a time: starting it again brings the running game to the front.
if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    const w = BrowserWindow.getAllWindows()[0];
    if (!w) return;
    if (w.isMinimized()) w.restore();
    w.focus();
  });
  app.whenReady().then(start);
}

/** Serves app://campus/<path> from dist/ (404 for anything missing, 403 for anything outside it). */
function serveGame() {
  protocol.handle(SCHEME, async (req) => {
    const url = new URL(req.url);
    if (url.host !== HOST) return new Response('Not found', { status: 404 });
    let rel = decodeURIComponent(url.pathname);
    if (rel.endsWith('/')) rel += 'index.html';
    const file = normalize(join(GAME, rel));
    if (!file.startsWith(GAME + sep)) return new Response('Forbidden', { status: 403 });
    try {
      return await net.fetch(pathToFileURL(file).toString());
    } catch {
      return new Response('Not found', { status: 404 });
    }
  });
}

// ---------------------------------------------------------------- the window and its remembered state

const stateFile = () => join(app.getPath('userData'), 'window.json');

function loadState() {
  const fallback = { width: 1600, height: 900, maximized: false, fullscreen: false };
  try {
    const s = JSON.parse(readFileSync(stateFile(), 'utf8'));
    // Only a place that is still on one of the monitors (a laptop unplugged from its second screen).
    if (typeof s.x === 'number' && typeof s.y === 'number') {
      const on = screen.getAllDisplays().some((d) => {
        const b = d.workArea;
        return s.x + 100 > b.x && s.x < b.x + b.width - 100 && s.y >= b.y - 10 && s.y < b.y + b.height - 100;
      });
      if (!on) {
        delete s.x;
        delete s.y;
      }
    }
    return { ...fallback, ...s };
  } catch {
    // First run: a 16:9 window that fits the main monitor's work area.
    const wa = screen.getPrimaryDisplay().workAreaSize;
    const width = Math.min(fallback.width, Math.round(wa.width * 0.9));
    return { ...fallback, width, height: Math.min(Math.round((width * 9) / 16), Math.round(wa.height * 0.9)) };
  }
}

function saveState(win) {
  try {
    const b = win.getNormalBounds();
    const s = { x: b.x, y: b.y, width: b.width, height: b.height, maximized: win.isMaximized(), fullscreen: win.isFullScreen() };
    mkdirSync(app.getPath('userData'), { recursive: true });
    writeFileSync(stateFile(), JSON.stringify(s));
  } catch {
    // Not worth failing a quit over.
  }
}

function createWindow() {
  const s = loadState();
  const icon = join(here, 'icon.png');
  const win = new BrowserWindow({
    title: NAME,
    x: s.x,
    y: s.y,
    width: s.width,
    height: s.height,
    minWidth: 960,
    minHeight: 540,
    show: false,
    backgroundColor: '#05070c',
    icon: existsSync(icon) ? icon : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: join(here, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
      spellcheck: false,
      // Keep the game's clock steady when the window is behind another (the game pauses itself on blur).
      backgroundThrottling: false,
    },
  });

  win.once('ready-to-show', () => {
    if (s.maximized) win.maximize();
    win.show();
    if (s.fullscreen) win.setFullScreen(true);
  });

  // F11 and Alt+Enter: full screen. (The menu bar is gone, so there are no other accelerators; Esc is the game's.)
  win.webContents.on('before-input-event', (e, input) => {
    if (input.type !== 'keyDown') return;
    if (input.key === 'F11' || (input.key === 'Enter' && input.alt)) {
      e.preventDefault();
      win.setFullScreen(!win.isFullScreen());
    }
  });
  const tell = () => win.webContents.send('desktop:state', { fullscreen: win.isFullScreen() });
  win.on('enter-full-screen', tell);
  win.on('leave-full-screen', tell);
  win.webContents.on('did-finish-load', tell);

  // Nowhere else to go: links out open in the user's browser; nothing navigates the game window away.
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) void shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (e, url) => {
    if (!url.startsWith(`${ORIGIN}/`)) e.preventDefault();
  });

  // The display stays awake while the game has the focus (a cutscene or a long drive with no input).
  let blocker = -1;
  const awake = (on) => {
    if (on && blocker < 0) blocker = powerSaveBlocker.start('prevent-display-sleep');
    else if (!on && blocker >= 0) {
      powerSaveBlocker.stop(blocker);
      blocker = -1;
    }
  };
  win.on('focus', () => awake(true));
  win.on('blur', () => awake(false));
  win.on('close', () => {
    saveState(win);
    awake(false);
  });

  // A crashed or hung page comes back rather than leaving a black window.
  win.webContents.on('render-process-gone', (_e, d) => {
    if (d.reason !== 'clean-exit') win.loadURL(START);
  });

  win.loadURL(START);
  return win;
}

/**
 * Windows: no menu bar at all. A Mac always shows its menu bar, and its standard keys live there: Cmd+Q (quit),
 * Cmd+H (hide), Ctrl+Cmd+F (full screen), Cmd+M (minimise), and copy and paste in the name box.
 */
function menu() {
  if (process.platform !== 'darwin') return null;
  return Menu.buildFromTemplate([
    { role: 'appMenu' },
    { role: 'editMenu' },
    { label: 'View', submenu: [{ role: 'togglefullscreen' }] },
    { role: 'windowMenu' },
  ]);
}

function start() {
  Menu.setApplicationMenu(menu());
  serveGame();
  ipcMain.on('desktop:quit', () => app.quit());
  ipcMain.on('desktop:fullscreen', (e, on) => BrowserWindow.fromWebContents(e.sender)?.setFullScreen(!!on));
  ipcMain.on('desktop:version', (e) => {
    e.returnValue = app.getVersion();
  });
  createWindow();
}

app.on('window-all-closed', () => app.quit());
