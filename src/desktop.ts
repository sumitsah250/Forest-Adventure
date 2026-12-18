// The desktop app (electron/, for Windows and Mac): what its preload exposes as window.desktop, or null in a browser.
// The game reads it to behave like a desktop game: no service worker or install button, "Exit game" quits
// the app, and Settings switches between a window and full screen.

export interface DesktopApi {
  /** The app's version (package.json). */
  version: string;
  /** The Mac app: full screen is Ctrl+Cmd+F (or the window's green button), not F11. */
  mac?: boolean;
  /** Closes the game (progress is already saved: it is saved as it changes). */
  quit(): void;
  /** Full screen (borderless, the whole monitor) or a window. F11 and Alt+Enter switch too. */
  setFullscreen(on: boolean): void;
  isFullscreen(): boolean;
}

export const desktop: DesktopApi | null = (window as unknown as { desktop?: DesktopApi }).desktop ?? null;
