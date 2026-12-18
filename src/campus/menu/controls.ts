// Controls: the keyboard (and mouse, and the controller) with the keys of the chosen category lit, and
// what each does. The keys come from the game's own bindings (core/input.ts keysFor, and the few keys
// Campus Quest reads directly), so the picture is always what the game really answers to.
//
// Rebinding: the game's keys are fixed. Many screens read keys directly (E, Esc, the number keys), so
// remapping could not be made to work everywhere; the screen says so instead of offering it.

import { keysFor, type Action } from '../../core/input.ts';
import { el, esc, hint, isBack, isDown, isLeft, isRight, isUp, tabs, type MenuHost, type Sfx } from './kit.ts';
import { keyName, keyboardArt, padArt } from './keyboard.ts';

interface Bind { keys: string[]; label: string; note?: string; hold?: boolean }
interface Group { title: string; binds: Bind[] }

/** Keyboard and mouse codes only (an action's list also carries the gamepad's pseudo-keys). */
const kb = (a: Action) => keysFor(a).filter((c) => !c.startsWith('Gamepad'));

function categories(): { name: string; groups: Group[] }[] {
  return [
    {
      name: 'On foot',
      groups: [
        { title: 'Movement', binds: [
          { keys: kb('forward'), label: 'Move forward', note: 'Walking is relative to the camera' },
          { keys: kb('back'), label: 'Move back' },
          { keys: kb('left'), label: 'Move left' },
          { keys: kb('right'), label: 'Move right' },
          { keys: ['MouseMove'], label: 'Look around' },
        ] },
        { title: 'Actions', binds: [
          { keys: kb('sprint'), label: 'Run', note: 'A jog that builds into a sprint; you tire after a while. Run into a bench or a low wall to vault it', hold: true },
          { keys: kb('jump'), label: 'Jump · climb', note: 'At a ledge up to chest height: climb onto it; at a low wall: vault over' },
          { keys: kb('crouch'), label: 'Crouch', hold: true },
          { keys: kb('interact'), label: 'Interact', note: 'Talk, use, pick up, get into Kalki' },
          { keys: ['KeyK'], label: 'Call Kalki', note: 'Kalki drives itself to you' },
        ] },
      ],
    },
    {
      name: 'Kalki',
      groups: [
        { title: 'Driving', binds: [
          { keys: kb('forward'), label: 'Accelerate' },
          { keys: kb('back'), label: 'Brake / reverse', note: 'Brakes while moving, then reverses' },
          { keys: kb('left'), label: 'Steer left' },
          { keys: kb('right'), label: 'Steer right' },
          { keys: kb('sprint'), label: 'Boost', note: 'Once the story unlocks it; the meter refills', hold: true },
          { keys: kb('handbrake'), label: 'Handbrake / drift', note: 'Hold while turning to drift, let go for a mini-turbo', hold: true },
        ] },
        { title: 'Buggy', binds: [
          { keys: kb('interact'), label: 'Get out' },
          { keys: kb('camera'), label: 'Camera', note: 'Chase or cockpit view' },
          { keys: kb('lights'), label: 'Headlights' },
          { keys: kb('recover'), label: 'Flip back over', note: 'Hold when Kalki is on its side or roof', hold: true },
          { keys: ['KeyH'], label: 'Horn', note: 'In the Go-Kart Grand Prix' },
          { keys: ['MouseMove'], label: 'Orbit the camera' },
        ] },
      ],
    },
    {
      name: 'Combat',
      groups: [
        { title: 'T-scale', binds: [
          { keys: kb('attack'), label: 'Swing', note: 'Tap for a three-hit combo' },
          { keys: kb('attack'), label: 'Charged spin', note: 'Keep holding, then let go', hold: true },
          { keys: [...kb('jump'), ...kb('attack')], label: 'Smash down', note: 'Jump, then swing in the air' },
        ] },
        { title: 'Drones', binds: [
          { keys: kb('attack'), label: 'Knock out a drone', note: 'Swing just before a diving drone zaps you: a counter clears every alarm' },
        ] },
      ],
    },
    {
      name: 'General',
      groups: [
        { title: 'Game', binds: [
          { keys: ['Escape', 'KeyP'], label: 'Pause' },
          { keys: kb('map'), label: 'Campus map' },
          { keys: ['KeyG'], label: 'Garage', note: 'Once Kalki is unlocked, on foot or stopped' },
        ] },
        { title: 'Puzzles and menus', binds: [
          { keys: ['Digit1', 'Digit2', 'Digit3', 'Digit4', 'Digit5', 'Digit6'], label: 'Answer / pick', note: 'Or click the answer' },
          { keys: ['KeyE', 'Enter', 'Space'], label: 'Confirm', note: 'Next line in a conversation, press a button' },
          { keys: ['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'], label: 'Move through menus' },
          { keys: ['Escape'], label: 'Back' },
        ] },
      ],
    },
  ];
}

/** The controller (core/gamepad.ts): button → what it does in Campus Quest. */
const PAD_ROWS: { id: string; label: string; note: string }[] = [
  { id: 'LS', label: 'Left stick', note: 'Walk or drive · press it to run' },
  { id: 'RS', label: 'Right stick', note: 'Look around' },
  { id: 'A', label: 'A', note: 'Jump, climb and vault · handbrake and drift · confirm' },
  { id: 'B', label: 'B', note: 'Crouch · back in menus' },
  { id: 'X', label: 'X', note: 'Talk, use, get in and out of Kalki' },
  { id: 'Y', label: 'Y', note: 'Campus map' },
  { id: 'RT', label: 'RT', note: 'Throttle in Kalki · swing the T-scale' },
  { id: 'LT', label: 'LT', note: 'Brake and reverse in Kalki' },
  { id: 'RB', label: 'RB', note: 'Swing the T-scale' },
  { id: 'LB', label: 'LB', note: 'Kalki\'s camera' },
  { id: 'MENU', label: 'Menu', note: 'Pause' },
  { id: 'DP', label: 'D-pad', note: 'Move through menus and pan the map' },
];
const PAD_SHORT: Record<string, string> = { LS: 'Move · run', RS: 'Look', A: 'Jump · climb · confirm', B: 'Crouch · back', X: 'Interact', Y: 'Map', RT: 'Throttle · swing', LT: 'Brake', RB: 'Swing', LB: 'Camera', MENU: 'Pause', DP: 'Menus', VIEW: '' };

export function controls(host: MenuHost, sfx: Sfx, onBack: () => void, o: { gamepad: boolean } = { gamepad: true }): void {
  const ov = host.open('m-ov');
  const shell = el('div', 'm-shell');
  const cats = categories();
  const names = [...cats.map((c) => c.name), ...(o.gamepad ? ['Controller'] : [])];
  const head = el('div', 'm-head', '<div><div class="m-eyebrow">Settings</div><h1 class="m-h1">Controls</h1><p class="m-sub">Every key Campus Quest answers to, on the keyboard, the mouse and a controller.</p></div>');
  const body = el('div', 'm-body');
  const grid = el('div', 'm-ctl');
  const art = el('div', 'm-ctl__art');
  const list = el('div', 'm-ctl__list');
  grid.append(art, list);
  const kbArt = keyboardArt();
  const pad = padArt();
  let rows: { el: HTMLElement; keys: Set<string> }[] = [];

  const show = (i: number) => {
    list.innerHTML = '';
    rows = [];
    art.innerHTML = '';
    let n = 0;
    if (i < cats.length) {
      art.append(kbArt.el);
      const lit = new Set<string>();
      for (const g of cats[i].groups) {
        list.append(el('div', 'm-sec', esc(g.title)));
        for (const b of g.binds) {
          const r = el('div', 'm-bind');
          r.tabIndex = 0;
          r.style.setProperty('--i', String(n++));
          const ks = b.keys.map((k) => `<b class="m-key">${esc(keyName(k))}</b>`);
          r.innerHTML = `<div class="m-bind__keys">${ks.join('')}</div><div class="m-bind__t">${esc(b.label)}${b.hold ? ' <small style="display:inline;margin:0 0 0 6px;color:var(--m-amber);letter-spacing:.18em">HOLD</small>' : ''}${b.note ? `<small>${esc(b.note)}</small>` : ''}</div>`;
          const keys = new Set(b.keys);
          for (const k of b.keys) lit.add(k);
          r.addEventListener('mouseenter', () => r.focus({ preventScroll: true }));
          r.addEventListener('focus', () => {
            kbArt.hot(keys);
            for (const x of rows) x.el.classList.toggle('hot', x.el === r);
          });
          list.append(r);
          rows.push({ el: r, keys });
        }
      }
      // Two frames later, so the sweep animates from the previous category's keys.
      requestAnimationFrame(() => requestAnimationFrame(() => kbArt.light(lit)));
      kbArt.hot(new Set());
    } else {
      art.append(pad.el);
      const ids = new Set<string>();
      list.append(el('div', 'm-sec', 'Controller'));
      for (const p of PAD_ROWS) {
        const r = el('div', 'm-bind', `<div class="m-bind__keys"><b class="m-key">${esc(p.label)}</b></div><div class="m-bind__t">${esc(p.note)}</div>`);
        r.tabIndex = 0;
        r.style.setProperty('--i', String(n++));
        r.addEventListener('mouseenter', () => r.focus({ preventScroll: true }));
        r.addEventListener('focus', () => {
          for (const x of rows) x.el.classList.toggle('hot', x.el === r);
          pad.light(ids, PAD_SHORT, p.id);
        });
        r.addEventListener('blur', () => pad.light(ids, PAD_SHORT));
        list.append(r);
        rows.push({ el: r, keys: new Set([p.id]) });
        ids.add(p.id);
      }
      list.append(el('p', 'm-ctl__note', 'Any standard controller (Xbox or PlayStation layout). In menus the D-pad moves, A selects and B goes back.'));
      pad.light(ids, PAD_SHORT);
    }
    if (i < cats.length) list.append(el('p', 'm-ctl__note', 'Key bindings are fixed in this version: the game cannot remap them yet.'));
  };
  // A key under the pointer: its rows light up.
  kbArt.onHover = (code) => {
    for (const r of rows) r.el.classList.toggle('hot', !!code && r.keys.has(code));
    kbArt.hot(code ? new Set([code]) : new Set());
  };

  const t = tabs(names, 0, sfx, (i) => show(i));
  head.after(t.el);
  const foot = el('div', 'm-foot', `<div class="m-hints">${hint(['Q', 'E'], 'Category')}${hint(['↑', '↓'], 'Navigate')}${hint(['Esc'], 'Back')}</div>`);
  const back = el('button', 'm-btn m-btn--amber', 'Back');
  back.type = 'button';
  back.onclick = () => {
    sfx('back');
    onBack();
  };
  const acts = el('div', 'm-acts');
  acts.append(back);
  foot.append(acts);
  body.append(grid);
  const top = el('div');
  top.append(head, t.el);
  shell.append(top, body, foot);
  ov.append(shell);
  show(0);

  host.keyHandler = (e) => {
    if (e.repeat && !(isUp(e) || isDown(e))) return;
    if (isBack(e)) {
      e.preventDefault();
      sfx('back');
      onBack();
    } else if (e.code === 'KeyQ' || e.code === 'KeyE' || isLeft(e) || isRight(e)) {
      e.preventDefault();
      t.step(e.code === 'KeyQ' || isLeft(e) ? -1 : 1);
    } else if (isUp(e) || isDown(e)) {
      e.preventDefault();
      const i = rows.findIndex((r) => r.el === document.activeElement);
      const next = rows[i < 0 ? 0 : Math.max(0, Math.min(rows.length - 1, i + (isUp(e) ? -1 : 1)))];
      if (next && next.el !== document.activeElement) {
        next.el.focus();
        sfx('key');
      }
    }
  };
}
