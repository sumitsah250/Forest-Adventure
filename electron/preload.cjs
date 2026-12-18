// What the game page may ask of the desktop app (src/desktop.ts reads it as window.desktop): quit, full screen,
// and the version. Nothing else of Electron or Node reaches the page.

const { contextBridge, ipcRenderer } = require('electron');

let fullscreen = false;
ipcRenderer.on('desktop:state', (_e, s) => {
  fullscreen = !!s.fullscreen;
});

contextBridge.exposeInMainWorld('desktop', {
  version: ipcRenderer.sendSync('desktop:version'),
  // The Mac app (scripts/build-mac.mjs) names its own keys: Ctrl+Cmd+F, Cmd+Q.
  mac: process.platform === 'darwin',
  quit: () => ipcRenderer.send('desktop:quit'),
  setFullscreen: (on) => {
    fullscreen = !!on;
    ipcRenderer.send('desktop:fullscreen', !!on);
  },
  isFullscreen: () => fullscreen,
});
