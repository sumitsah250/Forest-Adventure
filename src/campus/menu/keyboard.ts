// The controls screen's illustrations: a tenkeyless gaming keyboard (QWERTY, function row, navigation
// cluster and arrows, every keycap separate), a mouse beside it, and a controller. Keys are placed in key
// units (1u = one letter key) by CSS from --x / --y / --w, so the board scales with the screen; the board
// is tilted back in 3D. Lit keys turn amber in a sweep from left to right.

import { el } from './kit.ts';

interface KeyDef { code: string; label: string; x: number; y: number; w?: number; cls?: string }

const LETTERS = (codes: string, x0: number, y: number): KeyDef[] => [...codes].map((c, i) => ({ code: `Key${c}`, label: c, x: x0 + i, y }));

function layout(): KeyDef[] {
  const k: KeyDef[] = [];
  const s = (code: string, label: string, x: number, y: number, w = 1, cls = 's') => k.push({ code, label, x, y, w, cls });
  const c = (code: string, label: string, x: number, y: number, w = 1) => k.push({ code, label, x, y, w, cls: 'c' });
  // Function row.
  s('Escape', 'Esc', 0, 0);
  for (let i = 0; i < 12; i += 1) s(`F${i + 1}`, `F${i + 1}`, 2 + i + Math.floor(i / 4) * 0.5, 0);
  s('PrintScreen', 'PrtSc', 15.25, 0);
  s('ScrollLock', 'ScrLk', 16.25, 0);
  s('Pause', 'Pause', 17.25, 0);
  // Number row.
  c('Backquote', '`', 0, 1.25);
  for (let i = 1; i <= 10; i += 1) c(`Digit${i % 10}`, String(i % 10), i, 1.25);
  c('Minus', '-', 11, 1.25);
  c('Equal', '=', 12, 1.25);
  s('Backspace', 'Backspace', 13, 1.25, 2);
  s('Insert', 'Ins', 15.25, 1.25);
  s('Home', 'Home', 16.25, 1.25);
  s('PageUp', 'PgUp', 17.25, 1.25);
  // Top letter row.
  s('Tab', 'Tab', 0, 2.25, 1.5);
  k.push(...LETTERS('QWERTYUIOP', 1.5, 2.25));
  c('BracketLeft', '[', 11.5, 2.25);
  c('BracketRight', ']', 12.5, 2.25);
  c('Backslash', '\\', 13.5, 2.25, 1.5);
  s('Delete', 'Del', 15.25, 2.25);
  s('End', 'End', 16.25, 2.25);
  s('PageDown', 'PgDn', 17.25, 2.25);
  // Home row.
  s('CapsLock', 'Caps', 0, 3.25, 1.75);
  k.push(...LETTERS('ASDFGHJKL', 1.75, 3.25));
  c('Semicolon', ';', 10.75, 3.25);
  c('Quote', "'", 11.75, 3.25);
  s('Enter', 'Enter', 12.75, 3.25, 2.25);
  // Bottom letter row.
  s('ShiftLeft', 'Shift', 0, 4.25, 2.25);
  k.push(...LETTERS('ZXCVBNM', 2.25, 4.25));
  c('Comma', ',', 9.25, 4.25);
  c('Period', '.', 10.25, 4.25);
  c('Slash', '/', 11.25, 4.25);
  s('ShiftRight', 'Shift', 12.25, 4.25, 2.75);
  c('ArrowUp', '↑', 16.25, 4.25);
  // Space row.
  s('ControlLeft', 'Ctrl', 0, 5.25, 1.25);
  s('MetaLeft', 'Win', 1.25, 5.25, 1.25);
  s('AltLeft', 'Alt', 2.5, 5.25, 1.25);
  s('Space', 'Space', 3.75, 5.25, 6.25);
  s('AltRight', 'Alt', 10, 5.25, 1.25);
  s('MetaRight', 'Win', 11.25, 5.25, 1.25);
  s('ContextMenu', 'Menu', 12.5, 5.25, 1.25);
  s('ControlRight', 'Ctrl', 13.75, 5.25, 1.25);
  c('ArrowLeft', '←', 15.25, 5.25);
  c('ArrowDown', '↓', 16.25, 5.25);
  c('ArrowRight', '→', 17.25, 5.25);
  return k;
}

/** Short names for key codes, as printed in the action list. */
export function keyName(code: string): string {
  const m: Record<string, string> = {
    ShiftLeft: 'Shift', ShiftRight: 'R Shift', ControlLeft: 'Ctrl', ControlRight: 'R Ctrl', AltLeft: 'Alt', Space: 'Space', Escape: 'Esc',
    Enter: 'Enter', NumpadEnter: 'Enter', Backspace: 'Bksp', Tab: 'Tab', ArrowUp: '↑', ArrowDown: '↓', ArrowLeft: '←', ArrowRight: '→',
    MouseLeft: 'LMB', MouseRight: 'RMB', MouseMove: 'Mouse', WheelUp: 'Wheel', WheelDown: 'Wheel',
  };
  if (m[code]) return m[code];
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  return code;
}

export interface KeyboardArt {
  el: HTMLElement;
  /** Lights these codes (amber), the rest go dark. */
  light(codes: Set<string>): void;
  /** Marks codes as hovered (the row the pointer is on). */
  hot(codes: Set<string>): void;
  /** Called with a code when the pointer is over a key (null when it leaves). */
  onHover: ((code: string | null) => void) | null;
}

const MOUSE_SVG = `
<svg viewBox="0 0 100 160" aria-hidden="true">
  <defs>
    <linearGradient id="m-mouse-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#34373d"/><stop offset="1" stop-color="#1c1e22"/></linearGradient>
    <linearGradient id="m-mouse-a" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f6b65a"/><stop offset="1" stop-color="#d88c28"/></linearGradient>
  </defs>
  <path class="z" data-code="MouseMove" d="M8 64 C8 40 18 30 50 30 C82 30 92 40 92 64 L92 108 C92 140 74 156 50 156 C26 156 8 140 8 108 Z"/>
  <path class="z" data-code="MouseLeft" d="M8 62 C8 22 22 4 48 4 L48 58 L8 64 Z"/>
  <path class="z" data-code="MouseRight" d="M92 62 C92 22 78 4 52 4 L52 58 L92 64 Z"/>
  <rect class="z" data-code="WheelUp" x="44" y="16" width="12" height="26" rx="6"/>
  <text class="lbl" data-code="MouseLeft" x="27" y="40">L</text>
  <text class="lbl" data-code="MouseRight" x="73" y="40">R</text>
  <text class="lbl" data-code="MouseMove" x="50" y="112">LOOK</text>
</svg>`;

export function keyboardArt(): KeyboardArt {
  const wrap = el('div', 'm-kb-wrap');
  const board = el('div', 'm-kb');
  board.append(el('div', 'm-kb__plate'));
  const keys = new Map<string, HTMLElement[]>();
  for (const k of layout()) {
    const e = el('div', `m-k ${k.cls ?? ''}`, `<span>${k.label === 'Space' ? '' : k.label}</span>`);
    e.style.setProperty('--x', String(k.x));
    e.style.setProperty('--y', String(k.y));
    e.style.setProperty('--w', String(k.w ?? 1));
    e.style.setProperty('--d', `${Math.round(k.x * 14)}ms`);
    e.dataset.code = k.code;
    board.append(e);
    const l = keys.get(k.code) ?? [];
    l.push(e);
    keys.set(k.code, l);
  }
  const mouse = el('div', 'm-mouse', MOUSE_SVG);
  board.append(mouse);
  wrap.append(board);
  const zones = [...mouse.querySelectorAll<SVGElement>('[data-code]')];
  const art: KeyboardArt = {
    el: wrap,
    light(codes) {
      for (const [code, list] of keys) for (const e of list) e.classList.toggle('on', codes.has(code));
      for (const z of zones) {
        const c = z.dataset.code!;
        z.classList.toggle('on', codes.has(c) || (c === 'WheelUp' && codes.has('WheelDown')));
      }
    },
    hot(codes) {
      for (const [code, list] of keys) for (const e of list) e.classList.toggle('hot', codes.has(code));
    },
    onHover: null,
  };
  board.addEventListener('pointerover', (e) => {
    const t = (e.target as HTMLElement).closest<HTMLElement>('[data-code]');
    art.onHover?.(t?.dataset.code ?? null);
  });
  board.addEventListener('pointerleave', () => art.onHover?.(null));
  return art;
}

// ------------------------------------------------------------------ controller

/**
 * The controller drawing (viewBox 860 × 370): each button, and its callout's route out to a label column
 * (left: triggers, bumper, stick, D-pad; right: the face buttons, the right stick and Menu), planned so
 * that no two lines cross.
 */
const PAD: Record<string, { shape: string; t?: [number, number, string]; route: string; label: [number, number, 'start' | 'end'] }> = {
  LT: { shape: '<rect x="218" y="57" width="64" height="22" rx="6"/>', t: [250, 68, 'LT'], route: 'M218 68 H104', label: [96, 68, 'end'] },
  LB: { shape: '<rect x="211" y="94" width="78" height="16" rx="6"/>', t: [250, 102, 'LB'], route: 'M211 102 H104', label: [96, 102, 'end'] },
  LS: { shape: '<circle cx="276" cy="182" r="30"/>', t: [276, 182, 'L'], route: 'M246 182 H104', label: [96, 182, 'end'] },
  DP: { shape: '<circle cx="330" cy="264" r="30"/>', t: [330, 264, '✚'], route: 'M300 264 L270 300 H104', label: [96, 300, 'end'] },
  RT: { shape: '<rect x="518" y="57" width="64" height="22" rx="6"/>', t: [550, 68, 'RT'], route: 'M582 68 H708', label: [716, 68, 'start'] },
  RB: { shape: '<rect x="511" y="94" width="78" height="16" rx="6"/>', t: [550, 102, 'RB'], route: 'M589 102 H708', label: [716, 102, 'start'] },
  Y: { shape: '<circle cx="540" cy="150" r="16"/>', t: [540, 150, 'Y'], route: 'M556 150 H708', label: [716, 150, 'start'] },
  B: { shape: '<circle cx="574" cy="184" r="16"/>', t: [574, 184, 'B'], route: 'M590 184 H708', label: [716, 184, 'start'] },
  A: { shape: '<circle cx="540" cy="218" r="16"/>', t: [540, 218, 'A'], route: 'M556 218 H708', label: [716, 218, 'start'] },
  X: { shape: '<circle cx="506" cy="184" r="16"/>', t: [506, 184, 'X'], route: 'M506 200 V252 H708', label: [716, 252, 'start'] },
  RS: { shape: '<circle cx="472" cy="264" r="30"/>', t: [472, 264, 'R'], route: 'M496 282 L520 292 H708', label: [716, 292, 'start'] },
  MENU: { shape: '<circle cx="432" cy="178" r="9"/>', route: 'M432 187 V336 H708', label: [716, 336, 'start'] },
  VIEW: { shape: '<circle cx="368" cy="178" r="9"/>', route: '', label: [0, 0, 'end'] },
};

export interface PadArt {
  el: HTMLElement;
  /** `mapped`: buttons that do something (outlined); `focus`: the one being read about (filled). */
  light(mapped: Set<string>, labels: Record<string, string>, focus?: string | null): void;
}

export function padArt(): PadArt {
  const wrap = el('div', 'm-pad');
  const parts: string[] = [];
  parts.push('<defs><linearGradient id="m-pad-g" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2f3237"/><stop offset="1" stop-color="#18191c"/></linearGradient></defs>');
  // An original controller outline: a wide body with two grips.
  parts.push('<path class="body" d="M308 106 L492 106 C550 106 592 120 616 160 C646 210 668 294 652 340 C638 380 596 388 568 356 C548 332 532 310 500 310 L300 310 C268 310 252 332 232 356 C204 388 162 380 148 340 C132 294 154 210 184 160 C208 120 250 106 308 106 Z"/>');
  for (const [id, b] of Object.entries(PAD)) {
    if (b.route) parts.push(`<path class="cl" data-id="${id}" d="${b.route}"/>`);
    parts.push(b.shape.replace(/^<(\w+)/, `<$1 class="b" data-id="${id}"`));
    if (b.t) parts.push(`<text class="t" data-id="${id}" x="${b.t[0]}" y="${b.t[1]}">${b.t[2]}</text>`);
    if (b.route) parts.push(`<text class="ct" data-id="${id}" x="${b.label[0]}" y="${b.label[1]}" text-anchor="${b.label[2]}" dominant-baseline="central"></text>`);
  }
  wrap.innerHTML = `<svg viewBox="0 30 860 340" aria-hidden="true">${parts.join('')}</svg>`;
  return {
    el: wrap,
    light(mapped, labels, focus = null) {
      for (const n of wrap.querySelectorAll<SVGElement>('[data-id]')) {
        const id = n.dataset.id!;
        n.classList.toggle('map', mapped.has(id));
        n.classList.toggle('on', id === focus);
        if (n.classList.contains('ct')) n.textContent = mapped.has(id) ? labels[id] ?? '' : '';
      }
    },
  };
}
