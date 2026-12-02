// Gamepad support (the browser's standard mapping: Xbox and PlayStation layouts).
//
// The left stick moves (analog: a light push walks slowly), the right stick looks, the triggers drive
// a vehicle. Every button presses the keyboard key it stands for, as a real key event, so each screen
// that works from the keyboard (dialogues, cutscene skip, the map, the pause menu) works from the pad
// without knowing about it.
//
//   A / Cross          Space    jump · handbrake · confirm
//   B / Circle         KeyQ     crouch
//   X / Square         KeyE     interact · talk · get in and out
//   Y / Triangle       KeyM     map
//   LB / L1            KeyC     camera
//   RB / R1            KeyF     attack (T-scale) · flashlight (forest)
//   LT / L2            aim (forest) · brake and reverse in a vehicle
//   RT / R2            fire · attack · throttle in a vehicle
//   View / Share       KeyJ     journal
//   Menu / Options     KeyP     pause
//   L3 (click stick)   run      toggled (like Shift held): a jog that builds into a sprint; off when the stick is let go
//   R3                 KeyV     shoulder
//   D-pad              arrows   menus and the map
//
// Menus (when the game names its overlay selector in `menus`): while one is open, the D-pad moves a
// highlight between its buttons, A presses the highlighted one (with none highlighted it confirms, as
// the keyboard does), and B goes back (the menu's Resume, Back or Close button, else Escape). A menu
// with no buttons (click to continue) is pressed as a whole.

import type { Input } from './input.ts';

/** Button index (standard mapping) to the key code it presses. */
const BUTTONS: Record<number, string> = {
  0: 'Space', 1: 'KeyQ', 2: 'KeyE', 3: 'KeyM', 4: 'KeyC', 5: 'KeyF', 6: 'GamepadLT', 7: 'GamepadRT',
  8: 'KeyJ', 9: 'KeyP', 11: 'KeyV', 12: 'ArrowUp', 13: 'ArrowDown', 14: 'ArrowLeft', 15: 'ArrowRight',
};
const L3 = 10;
/** The run toggle's key (its own code, so letting the stick go never releases a Shift held on the keyboard). */
const RUN = 'GamepadRun';
const STICK_DEAD = 0.16;
const TRIGGER_DEAD = 0.06;
/** Right stick at full tilt, in mouse pixels per second (with the default sensitivity, about 150° a second). */
const LOOK_RATE = 1250;

function keyOf(code: string): string {
  if (code.startsWith('Key')) return code.slice(3).toLowerCase();
  if (code === 'Space') return ' ';
  if (code.startsWith('Arrow')) return code;
  return 'Unidentified';
}

/** A stick's two axes with a round dead zone, rescaled so motion starts from zero at its edge. */
function stick(x: number, y: number, curve: number): { x: number; y: number; m: number } {
  const r = Math.hypot(x, y);
  if (r < STICK_DEAD) return { x: 0, y: 0, m: 0 };
  const m = Math.min(1, (r - STICK_DEAD) / (1 - STICK_DEAD)) ** curve;
  return { x: (x / r) * m, y: (y / r) * m, m };
}

/** Buttons a menu can be driven with (index: what it does there). */
const MENU_BUTTONS = [0, 1, 12, 13, 14, 15];
const PAD_FOCUS = 'pad-focus';

function shown(e: HTMLElement): boolean {
  return e.offsetParent !== null || getComputedStyle(e).position === 'fixed';
}

export class GamepadInput {
  private input: Input;
  private held = new Set<string>();
  private runOn = false;
  private l3Was = false;
  private last = performance.now();
  private menuWas = new Set<number>();
  private swallow = new Set<number>();
  /** A pad has been used this session (true after its first button or stick movement). */
  active = false;
  /** CSS selector of the game's menu and dialog overlays (null: no menu control). */
  menus: string | null = null;
  /** Right-stick look speed multiplier (the player's setting). */
  lookScale = 1;

  /** The open menu (the last one shown): null in play. */
  private openMenu(): HTMLElement | null {
    if (!this.menus) return null;
    const all = Array.from(document.querySelectorAll<HTMLElement>(this.menus)).filter(shown);
    return all.length ? all[all.length - 1] : null;
  }

  /** Moves the highlight to the previous (-1) or next (+1) button of the menu. */
  private step(buttons: HTMLElement[], dir: number): void {
    const now = buttons.findIndex((b) => b === document.activeElement);
    const next = buttons[now < 0 ? (dir > 0 ? 0 : buttons.length - 1) : (now + dir + buttons.length) % buttons.length];
    for (const b of document.querySelectorAll(`.${PAD_FOCUS}`)) b.classList.remove(PAD_FOCUS);
    next.classList.add(PAD_FOCUS);
    next.focus({ preventScroll: false });
  }

  /** A, B and the D-pad while a menu is open. Returns false when there is none (they act as keys). */
  private menu(b: (i: number) => boolean): boolean {
    const menu = this.openMenu();
    if (!menu) {
      // A button still down as its menu closes (A on "Start") does nothing in play until let go.
      for (const i of this.menuWas) this.swallow.add(i);
      this.menuWas.clear();
      return false;
    }
    // The map pans with the arrows, and Campus Quest's menus (.m-ov) move their own selection with them:
    // only A and B are taken there.
    const panning = menu.matches('.cq-overlay--map, .m-ov');
    const buttons = Array.from(menu.querySelectorAll<HTMLElement>('button:not([disabled]), a.cq-btn, [role="button"]')).filter(shown);
    for (const i of MENU_BUTTONS) {
      const down = b(i);
      const pressed = down && !this.menuWas.has(i);
      if (down) this.menuWas.add(i);
      else this.menuWas.delete(i);
      if (panning && i >= 12) {
        this.set(BUTTONS[i], down);
        continue;
      }
      // Held keys from play are let go (a menu opened while A was down mustn't keep jumping).
      if (this.held.has(BUTTONS[i])) this.set(BUTTONS[i], false);
      if (!pressed) continue;
      if (i === 1) {
        // Back: the menu's own way out if it has one (Resume, Back, Close), else Escape.
        const out = buttons.find((x) => /^\s*(resume|back|close|done)\b/i.test(x.textContent ?? ''));
        if (out) out.click();
        else {
          this.send('keydown', 'Escape');
          this.send('keyup', 'Escape');
        }
      } else if (i === 0) {
        const focused = buttons.find((x) => x === document.activeElement);
        if (focused) focused.click();
        else if (!buttons.length && menu.onclick) menu.click();
        else {
          this.send('keydown', 'Space');
          this.send('keyup', 'Space');
        }
      } else if (buttons.length) this.step(buttons, i === 12 || i === 14 ? -1 : 1);
    }
    return true;
  }

  constructor(input: Input) {
    this.input = input;
  }

  private send(type: 'keydown' | 'keyup', code: string): void {
    const target = document.activeElement instanceof HTMLElement ? document.activeElement : document.body;
    target.dispatchEvent(new KeyboardEvent(type, { code, key: keyOf(code), bubbles: true, cancelable: true }));
  }

  private set(code: string, on: boolean): void {
    if (on === this.held.has(code)) return;
    if (on) this.held.add(code);
    else this.held.delete(code);
    this.send(on ? 'keydown' : 'keyup', code);
  }

  /** Reads the first connected pad (once a frame). */
  poll(): void {
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    const pads = typeof navigator.getGamepads === 'function' ? navigator.getGamepads() : [];
    const pad = Array.from(pads).find((p) => p && p.connected && p.mapping === 'standard') ?? null;
    if (!pad) {
      if (this.held.size || this.runOn) this.releaseAll();
      return;
    }
    const b = (i: number) => !!pad.buttons[i]?.pressed;
    const inMenu = this.menu(b);
    for (const [i, code] of Object.entries(BUTTONS)) {
      const n = Number(i);
      if (inMenu && MENU_BUTTONS.includes(n)) continue;
      if (this.swallow.has(n)) {
        if (b(n)) continue;
        this.swallow.delete(n);
      }
      this.set(code, b(n));
    }
    const move = stick(pad.axes[0] ?? 0, pad.axes[1] ?? 0, 1.2);
    this.input.padMove.x = move.x;
    this.input.padMove.y = -move.y;
    // Run: L3 toggles it; letting the stick go stops it (the console convention).
    const l3 = b(L3);
    if (l3 && !this.l3Was) this.runOn = !this.runOn;
    this.l3Was = l3;
    if (move.m < 0.05) this.runOn = false;
    this.set(RUN, this.runOn);
    const look = stick(pad.axes[2] ?? 0, pad.axes[3] ?? 0, 1.8);
    if (look.m > 0) this.input.addTouchLook(look.x * LOOK_RATE * this.lookScale * dt, look.y * LOOK_RATE * 0.7 * this.lookScale * dt);
    const trig = (i: number) => {
      const v = pad.buttons[i]?.value ?? 0;
      return v < TRIGGER_DEAD ? 0 : (v - TRIGGER_DEAD) / (1 - TRIGGER_DEAD);
    };
    this.input.padTriggers.l = trig(6);
    this.input.padTriggers.r = trig(7);
    if (!this.active && (this.held.size || move.m > 0 || look.m > 0)) this.active = true;
  }

  private releaseAll(): void {
    for (const code of [...this.held]) this.set(code, false);
    this.runOn = false;
    this.input.padMove.x = 0;
    this.input.padMove.y = 0;
    this.input.padTriggers.l = 0;
    this.input.padTriggers.r = 0;
  }
}
