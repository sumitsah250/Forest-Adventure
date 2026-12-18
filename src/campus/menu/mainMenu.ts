// The main menu, over the live campus (main.ts flies the title camera behind it): the title on the left
// with the menu under it, a profile line top right, version, studio and navigation hints along the foot.
// Once per visit it opens on a splash ("press any key"): that first key or tap is also what lets the
// browser start the menu music.

import { MenuList, el, esc, hint, isBack, type MenuHost, type Sfx } from './kit.ts';
import type { StoryVersion } from '../story.ts';

export interface MainMenuOptions {
  splash: boolean;
  /** Called on the splash's key or tap (a user gesture: start audio here). */
  onWake: () => void;
  story: string;
  place: string;
  /** "Lv 3 · Lab Rat", coins, stars (null: a new player, nothing to show). */
  profile: { level: string; coins: string; stars: string } | null;
  /** What Continue resumes ("Mission 4 · Backup Power"); null: no save to continue. */
  continueLabel: string | null;
  onContinue: () => void;
  onNew: () => void;
  onLoad: (() => void) | null;
  onMissions: () => void;
  /** null with a reason: Kalki is not unlocked yet. */
  onGarage: (() => void) | null;
  garageLocked: string;
  onProgress: () => void;
  progressLine: string;
  onSettings: () => void;
  onControls: () => void;
  onCredits: () => void;
  onExit: () => void;
  /** The line under Exit game (default: back to the Sumix Games home). */
  exitSub?: string;
  /** Story 2: who is playing, and a way to change it. */
  player: { line: string; onEdit: () => void } | null;
  /** The stories, the current one marked; picking another reloads into it. */
  stories: { v: StoryVersion; name: string; on: boolean; pick: () => void }[] | null;
  /** The chiya streak's reward today, shown once. */
  daily: string | null;
  /** Shown once after a save was loaded. */
  notice: string | null;
  version: string;
  forest: string | null;
  install: HTMLElement | null;
  /** Which entry to select first (back from a screen: the entry that opened it). */
  focus?: string;
}

/** Dust in the light: a few dozen motes drifting (transform and opacity only). */
function dust(n: number): HTMLDivElement {
  const d = el('div', 'm-dust');
  for (let i = 0; i < n; i += 1) {
    const m = el('i');
    const s = (1.2 + Math.random() * 2.6).toFixed(1);
    m.style.cssText = `left:${(30 + Math.random() * 70).toFixed(1)}%;top:${(Math.random() * 90).toFixed(1)}%;--s:${s}px;--d:${(14 + Math.random() * 18).toFixed(1)}s;--o:-${(Math.random() * 30).toFixed(1)}s;--dx:${(-40 + Math.random() * 80).toFixed(0)}px;--dy:${(-60 - Math.random() * 90).toFixed(0)}px;--a:${(0.25 + Math.random() * 0.5).toFixed(2)}`;
    d.append(m);
  }
  return d;
}

export function mainMenu(host: MenuHost, sfx: Sfx, o: MainMenuOptions): void {
  const ov = host.open('m-ov m-main-ov');
  const root = el('div', `m-main ${o.splash ? 'is-splash' : 'is-open'}`);
  root.append(el('div', 'm-main__wash'), el('div', 'm-main__vig'), dust(34), el('div', 'm-grain'));

  const col = el('div', 'm-main__col');
  const logo = el('div', 'm-logo', `
    <div class="m-logo__pre">Sumix Developers presents</div>
    <h1 class="m-logo__name">Campus Quest</h1>
    <div class="m-logo__rule"></div>
    <div class="m-logo__story">${esc(o.story)}</div>
    <div class="m-logo__place">${esc(o.place)}</div>`);
  const chips = el('div', 'm-chips');
  if (o.player) {
    const p = el('button', 'm-chip', `Playing as <b>${esc(o.player.line)}</b> ✎`);
    p.type = 'button';
    p.onclick = () => {
      sfx('select');
      o.player!.onEdit();
    };
    chips.append(p);
  }
  // The story being played, and the other one a click away (switching restarts the page into it).
  if (o.stories?.length) {
    const seg = el('div', 'm-seg', '<span class="m-seg__l">Story</span>');
    for (const s of o.stories) {
      const b = el('button', `m-seg__o${s.on ? ' on' : ''}`, esc(s.name));
      b.type = 'button';
      b.setAttribute('aria-pressed', String(s.on));
      b.onclick = () => {
        if (s.on) return;
        sfx('select');
        s.pick();
      };
      seg.append(b);
    }
    chips.append(seg);
  }
  logo.append(chips);

  const list = new MenuList('m-mm', sfx);
  const entries = new Map<string, HTMLButtonElement>();
  const add = (id: string, label: string, run: (() => void) | null, x: { sub?: string; keepSub?: boolean; disabled?: string } = {}) => {
    entries.set(id, list.add(label, run ? () => {
      lastFocus = id;
      run();
    } : null, x));
  };
  if (o.continueLabel) add('continue', 'Continue', o.onContinue, { sub: o.continueLabel, keepSub: true });
  else add('continue', 'Continue', null, { disabled: 'No saved game yet' });
  add('new', o.continueLabel ? 'New game' : 'Start game', o.onNew, { sub: o.continueLabel ? 'Restart the story from Mission 1' : 'Begin the story' });
  if (o.onLoad) add('load', 'Load game', o.onLoad, { sub: 'Save slots' });
  add('missions', 'Missions', o.onMissions, { sub: 'Replay any mission for ★★★' });
  add('garage', 'Garage', o.onGarage, o.onGarage ? { sub: 'Kalki: paint, speed, throttle' } : { disabled: o.garageLocked });
  add('progress', 'Goals & badges', o.onProgress, { sub: o.progressLine });
  add('settings', 'Settings', o.onSettings, { sub: 'Display, graphics, audio, gameplay' });
  add('controls', 'Controls', o.onControls, { sub: 'Keyboard, mouse and controller' });
  add('credits', 'Credits', o.onCredits);
  add('exit', 'Exit game', o.onExit, { sub: o.exitSub ?? 'Back to the Sumix Games home' });
  col.append(logo, list.el, list.desc);

  const prof = el('div', 'm-profile');
  if (o.profile) prof.innerHTML = `<span><b>${esc(o.profile.level)}</b></span><span><b class="amb">◈</b> ${esc(o.profile.coins)}</span><span><b class="amb">★</b> ${esc(o.profile.stars)}</span>`;

  const foot = el('div', 'm-foot');
  const meta = el('div', 'm-meta', `<b>Sumix Developers</b><span>v${esc(o.version)}</span><span class="m-osm">Map data © OpenStreetMap contributors (ODbL) · footprints © Microsoft · elevation SRTM</span>`);
  if (o.forest) {
    const a = el('a', '', 'Poacher Panic ↗');
    a.href = o.forest;
    meta.append(a);
  }
  if (o.install) meta.append(o.install);
  const hints = el('div', 'm-hints', `${hint(['↑', '↓'], 'Navigate')}${hint(['Enter'], 'Select')}${hint(['Esc'], 'Back')}`);
  foot.append(meta, hints);

  const press = el('div', 'm-press', document.body.classList.contains('is-touch') ? 'Tap to start' : 'Press any key');
  root.append(col, prof, press, foot);
  const note = o.notice ?? o.daily;
  if (note) root.append(el('div', 'm-toast', `<small>${o.notice ? 'Save loaded' : 'Daily reward'}</small>${esc(note)}`));
  ov.append(root);

  let lastFocus = o.focus ?? (o.continueLabel ? 'continue' : 'new');
  const focusFirst = () => list.focus(entries.get(lastFocus) ?? null);

  const keys = (e: KeyboardEvent) => {
    if (e.repeat && !['ArrowUp', 'ArrowDown', 'KeyW', 'KeyS'].includes(e.code)) return;
    if (list.key(e)) return;
    if (isBack(e)) {
      e.preventDefault();
      // Esc on the main menu goes to Exit (and asks there), as on a console.
      const ex = entries.get('exit');
      if (document.activeElement === ex) ex?.click();
      else ex?.focus();
    }
  };

  if (o.splash) {
    const wake = () => {
      if (!root.classList.contains('is-splash')) return;
      o.onWake();
      root.classList.replace('is-splash', 'is-open');
      sfx('open');
      host.keyHandler = keys;
      window.setTimeout(focusFirst, 60);
    };
    ov.addEventListener('pointerdown', wake, { once: true });
    host.keyHandler = (e) => {
      if (e.repeat || ['Tab', 'Shift', 'Control', 'Alt', 'Meta'].includes(e.key)) return;
      e.preventDefault();
      wake();
    };
  } else {
    host.keyHandler = keys;
    focusFirst();
  }
}
