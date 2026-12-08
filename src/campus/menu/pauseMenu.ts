// The pause menu: a panel slides in from the left over the frozen game (the world stays visible behind a
// light dark wash), with where you are in the story at its top. Only what the game has is listed.

import { MenuList, el, esc, hint, isBack, type MenuHost, type Sfx } from './kit.ts';

export interface PauseOptions {
  /** The mission and objective under way (null in free roam). */
  context: { kicker: string; title: string; objective: string } | null;
  onResume: () => void;
  onSave: (() => void) | null;
  onMap: () => void;
  onGarage: (() => void) | null;
  onSettings: () => void;
  onControls: () => void;
  onMissions: (() => void) | null;
  onRace: (() => void) | null;
  onQuitRace: (() => void) | null;
  onBoard: (() => void) | null;
  boardLabel: string;
  onMinis: (() => void) | null;
  minisLabel: string;
  minisSub?: string;
  /** Story 3: leave the optional challenge under way (back to the mission it interrupted). */
  onLeaveSide?: (() => void) | null;
  leaveSideLabel?: string;
  leaveSideSub?: string;
  onProgress: () => void;
  onRadioLog: () => void;
  onRestart: (() => void) | null;
  onTitle: () => void;
  focus?: string;
}

export function pauseMenu(host: MenuHost, sfx: Sfx, o: PauseOptions): void {
  const ov = host.open('m-ov m-pause-ov');
  const root = el('div', 'm-pause');
  const panel = el('div', 'm-pause__panel');
  panel.append(el('div', 'm-eyebrow', 'Paused'));
  if (o.context) {
    panel.append(el('div', 'm-pause__ctx', `
      <div class="m-pause__kick">${esc(o.context.kicker)}</div>
      <h2 class="m-pause__title">${esc(o.context.title)}</h2>
      ${o.context.objective ? `<div class="m-pause__obj">${esc(o.context.objective)}</div>` : ''}`));
  } else panel.append(el('div', 'm-pause__ctx', '<div class="m-pause__kick">Free roam</div><h2 class="m-pause__title">IOE Pashchimanchal</h2>'));

  const list = new MenuList('m-pm', sfx);
  const ids = new Map<string, HTMLButtonElement>();
  let last = o.focus ?? 'resume';
  const add = (id: string, label: string, run: (() => void) | null, sub?: string) => {
    if (!run) return;
    ids.set(id, list.add(label, () => {
      last = id;
      run();
    }, { sub, cls: 'm-mi--sm', sfx: id === 'resume' ? 'close' : 'select' }));
  };
  add('resume', 'Resume', o.onResume);
  add('quitRace', 'Quit the race', o.onQuitRace, 'Give up this race');
  add('save', 'Save game', o.onSave, 'Copy your progress to a save slot');
  add('map', 'Campus map', o.onMap, 'M');
  add('garage', 'Garage', o.onGarage, 'Paint, speed, throttle, tyres, boost');
  add('settings', 'Settings', o.onSettings);
  add('controls', 'Controls', o.onControls);
  if (o.onMissions || o.onRace || o.onBoard || o.onMinis) list.section('Campus');
  add('race', 'Go-Kart Grand Prix', o.onRace, 'Sign up at the start line');
  add('missions', 'Missions', o.onMissions, 'Replay for ★★★');
  add('board', o.boardLabel, o.onBoard);
  add('minis', o.minisLabel, o.onMinis, o.minisSub);
  add('progress', 'Goals & badges', o.onProgress);
  add('radio', 'Radio log', o.onRadioLog, 'Every line heard so far');
  list.section('Leave');
  add('leaveSide', o.leaveSideLabel ?? 'Leave this challenge', o.onLeaveSide ?? null, o.leaveSideSub);
  add('restart', 'Restart mission', o.onRestart, 'From its first step');
  add('title', 'Main menu', o.onTitle, 'Progress is saved at each objective');
  panel.append(list.el, list.desc);
  panel.append(el('div', 'm-foot', `<div class="m-hints">${hint(['↑', '↓'], 'Navigate')}${hint(['Enter'], 'Select')}${hint(['Esc'], 'Resume')}</div>`));
  root.append(panel);
  ov.append(root);
  // Clicking the world beside the panel resumes, as Esc does.
  root.addEventListener('pointerdown', (e) => {
    if (e.target === root) {
      sfx('close');
      o.onResume();
    }
  });
  list.focus(ids.get(last) ?? null);
  host.keyHandler = (e) => {
    if (e.repeat && !['ArrowUp', 'ArrowDown', 'KeyW', 'KeyS'].includes(e.code)) return;
    if (list.key(e)) return;
    if (isBack(e) || e.code === 'KeyP') {
      e.preventDefault();
      sfx('close');
      o.onResume();
    } else if (e.code === 'KeyM') {
      e.preventDefault();
      o.onMap();
    }
  };
}
