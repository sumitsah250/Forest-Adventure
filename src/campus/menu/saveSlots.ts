// Save slots. The game keeps one profile and saves it by itself at every objective (profile.ts): that is
// the Autosave. The three slots are copies of that same profile, made from the pause menu's Save game,
// so a run can be kept and gone back to. Loading a slot makes it the profile again and restarts the
// page into it (every system reads the profile while the world is built), on the slot's own story.
//
// Stored next to the profile in localStorage (campus-blackout-slot-1..3); the profile's own key and format
// are untouched, so older saves load exactly as before.

import { levelOf, saveProfile, titleFor, type Profile } from '../profile.ts';
import { MISSION_TITLES, STORY_CHOICES, UNFINISHED, type StoryVersion } from '../story.ts';
import { confirmBox, el, esc, hint, isBack, isDown, isLeft, isRight, isUp, type MenuHost, type Sfx } from './kit.ts';

export const SLOT_COUNT = 3;
const slotKey = (i: number) => `campus-blackout-slot-${i}`;
const PROFILE_KEY = 'campus-blackout-profile-v1';
/** Set before the reload that loads a slot: the main menu says which one came back. */
export const LOADED_NOTE = 'cq-slot-loaded';

export interface SlotData {
  savedAt: number;
  profile: Profile;
}

export function readSlot(i: number): SlotData | null {
  try {
    const raw = localStorage.getItem(slotKey(i));
    if (!raw) return null;
    const d = JSON.parse(raw) as SlotData;
    return d && d.profile && typeof d.savedAt === 'number' ? d : null;
  } catch {
    return null;
  }
}

function writeSlot(i: number, p: Profile): boolean {
  try {
    localStorage.setItem(slotKey(i), JSON.stringify({ savedAt: Date.now(), profile: p } satisfies SlotData));
    return true;
  } catch {
    return false;
  }
}

function deleteSlot(i: number): void {
  try {
    localStorage.removeItem(slotKey(i));
  } catch {
    // storage blocked
  }
}

/** True when the profile has any story progress worth naming. */
export function hasProgress(p: Profile): boolean {
  return p.story > 0 || !!p.current;
}

function summary(p: Profile): { chapter: string; story: string; stats: string[] } {
  const v = p.storyVersion ?? 1;
  const titles = MISSION_TITLES[v];
  const chapter = p.current
    ? `Mission ${p.current.mission + 1} · ${titles[p.current.mission] ?? ''}`
    : p.story >= titles.length ? UNFINISHED[v] ?? 'Story complete · free roam'
      : p.story > 0 ? `Mission ${p.story + 1} · ${titles[p.story] ?? ''}` : 'Prologue · Mission 1';
  const lv = levelOf(p.xp);
  const stars = Object.values(p.stars ?? {}).reduce((a, b) => a + b, 0);
  const s = p.stats?.seconds ?? 0;
  const time = s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} m` : `${Math.floor(s / 60)} m`;
  return {
    chapter,
    story: STORY_CHOICES.find((c) => c.v === v)?.name ?? `Story ${v}`,
    stats: [`<b>Lv ${lv.level}</b> ${esc(titleFor(lv.level))}`, `<b>◈ ${p.coins.toLocaleString()}</b>`, `<b>★ ${stars}</b>`, `<b>${time}</b> played`],
  };
}

const when = (ms: number) => new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });

export interface SlotScreenDeps {
  mode: 'load' | 'save';
  /** The live profile (the autosave). */
  profile: Profile;
  storyVersion: StoryVersion;
  onBack: () => void;
  /** Load mode: the autosave's Continue. */
  onContinue?: () => void;
  /** Save mode: write the live profile first, so the copy is current. */
  flush?: () => void;
  /** Reloads into the given story (load / delete autosave). */
  reloadInto: (v: StoryVersion) => void;
}

export function slotScreen(host: MenuHost, sfx: Sfx, d: SlotScreenDeps): void {
  const ov = host.open('m-ov');
  const shell = el('div', 'm-shell');
  const load = d.mode === 'load';
  shell.append(el('div', 'm-head', `<div><div class="m-eyebrow">${load ? 'Main menu' : 'Paused'}</div><h1 class="m-h1">${load ? 'Load game' : 'Save game'}</h1><p class="m-sub">${load ? 'Continue the autosave, or go back to a saved run.' : 'Copy your progress to a slot. You can load it from the main menu.'}</p></div>`));
  const body = el('div', 'm-body');
  const slots = el('div', 'm-slots');
  body.append(slots);
  body.append(el('p', 'm-note', load
    ? 'The autosave is written at every objective. Loading a slot replaces the autosave with it and restarts the game into that save (your current run is lost unless it is in a slot).'
    : 'A slot keeps your progress as of the start of the current objective, with your coins, upgrades and paint. Saving over a slot replaces it.'));
  const foot = el('div', 'm-foot', `<div class="m-hints">${hint(['↑', '↓'], 'Slot')}${hint(['←', '→'], 'Action')}${hint(['Enter'], 'Select')}${hint(['Esc'], 'Back')}</div>`);
  const back = el('button', 'm-btn', 'Back');
  back.type = 'button';
  back.onclick = () => {
    sfx('back');
    d.onBack();
  };
  const acts = el('div', 'm-acts');
  acts.append(back);
  foot.append(acts);
  shell.append(body, foot);
  ov.append(shell);

  const btn = (label: string, cls: string, run: () => void) => {
    const b = el('button', `m-btn ${cls}`, esc(label));
    b.type = 'button';
    b.onclick = run;
    b.addEventListener('mouseenter', () => b.focus({ preventScroll: true }));
    return b;
  };
  const cards: HTMLElement[] = [];
  const render = (focusRow = 0) => {
    slots.innerHTML = '';
    cards.length = 0;
    const card = (i: number, label: string, num: string, data: { p: Profile; at: number | null; tag?: string } | null, actions: HTMLButtonElement[]) => {
      const c = el('div', `m-slot${data ? '' : ' empty'}`);
      c.style.setProperty('--i', String(i));
      const info = data ? summary(data.p) : null;
      c.innerHTML = `
        <div class="m-slot__n">${esc(label)}<b>${esc(num)}</b></div>
        <div class="m-slot__main">
          <h3>${info ? esc(info.chapter) : 'Empty slot'}${data?.tag ? `<span class="m-slot__tag">${esc(data.tag)}</span>` : ''}</h3>
          <p>${info ? `${esc(info.story)}${data!.at ? ` · saved ${esc(when(data!.at))}` : ' · saved at every objective'}` : load ? 'Nothing saved here' : 'Save your game here'}</p>
          ${info ? `<div class="m-slot__stats">${info.stats.map((s) => `<span>${s}</span>`).join('')}</div>` : ''}
        </div>`;
      const a = el('div', 'm-slot__acts');
      a.append(...actions);
      c.append(a);
      c.addEventListener('focusin', () => c.classList.add('sel'));
      c.addEventListener('focusout', () => c.classList.remove('sel'));
      slots.append(c);
      cards.push(c);
    };

    // The autosave: the live profile.
    const live = d.profile;
    const autoActs: HTMLButtonElement[] = [];
    if (load && hasProgress(live) && d.onContinue) autoActs.push(btn('Continue', 'm-btn--amber', () => {
      sfx('select');
      d.onContinue!();
    }));
    if (load && (hasProgress(live) || live.coins > 0)) autoActs.push(btn('Delete', 'm-btn--danger', async () => {
      const ok = await confirmBox(host, sfx, { title: 'Delete the autosave?', body: 'This erases all progress on this device: the story, coins, upgrades, paint jobs, badges and records. Save slots are kept. This cannot be undone.', confirm: 'Delete everything', danger: true });
      if (ok !== true) return;
      try {
        localStorage.removeItem(PROFILE_KEY);
      } catch {
        // storage blocked
      }
      d.reloadInto(d.storyVersion);
    }));
    card(0, 'Auto', 'Save', hasProgress(live) || live.coins > 0 ? { p: live, at: null, tag: live.storyVersion === d.storyVersion ? 'Current' : undefined } : null, autoActs);

    for (let i = 1; i <= SLOT_COUNT; i += 1) {
      const s = readSlot(i);
      const acts: HTMLButtonElement[] = [];
      if (load && s) acts.push(btn('Load', 'm-btn--amber', async () => {
        const ok = await confirmBox(host, sfx, { title: `Load slot ${i}?`, body: `The game restarts into this save (${summary(s.profile).chapter}). It replaces your autosave; save the current run to another slot first if you want to keep it.`, confirm: 'Load' });
        if (ok !== true) return;
        // The slot becomes the profile, then a fresh start on its story.
        saveProfile(s.profile);
        try {
          sessionStorage.setItem(LOADED_NOTE, `Slot ${i} · ${summary(s.profile).chapter}`);
        } catch {
          // no note
        }
        d.reloadInto(s.profile.storyVersion ?? 1);
      }));
      if (!load) acts.push(btn(s ? 'Overwrite' : 'Save here', 'm-btn--amber', async () => {
        if (s) {
          const ok = await confirmBox(host, sfx, { title: `Overwrite slot ${i}?`, body: `It holds ${summary(s.profile).chapter}, saved ${when(s.savedAt)}.`, confirm: 'Overwrite' });
          if (ok !== true) return;
        }
        d.flush?.();
        if (writeSlot(i, JSON.parse(JSON.stringify(d.profile)) as Profile)) {
          sfx('save');
          render(i);
        } else {
          sfx('error');
          void confirmBox(host, sfx, { title: 'Could not save', body: 'This browser would not store the save (storage is full or blocked, as in a private window).', confirm: 'OK' });
        }
      }));
      if (s) acts.push(btn('Delete', 'm-btn--danger', async () => {
        const ok = await confirmBox(host, sfx, { title: `Delete slot ${i}?`, body: `${summary(s.profile).chapter}, saved ${when(s.savedAt)}. This cannot be undone.`, confirm: 'Delete', danger: true });
        if (ok !== true) return;
        deleteSlot(i);
        render(i);
      }));
      card(i, 'Slot', String(i), s ? { p: s.profile, at: s.savedAt } : null, acts);
    }
    const row = cards[Math.min(focusRow, cards.length - 1)];
    const first = row?.querySelector<HTMLElement>('button') ?? cards.find((c) => c.querySelector('button'))?.querySelector<HTMLElement>('button') ?? back;
    first.focus({ preventScroll: true });
  };
  render(load ? 0 : 1);

  host.keyHandler = (e) => {
    if (e.repeat && !(isUp(e) || isDown(e))) return;
    const f = document.activeElement as HTMLElement | null;
    const ci = cards.findIndex((c) => c.contains(f));
    if (isBack(e)) {
      e.preventDefault();
      sfx('back');
      d.onBack();
    } else if (isUp(e) || isDown(e)) {
      e.preventDefault();
      const dir = isUp(e) ? -1 : 1;
      for (let k = 1; k <= cards.length; k += 1) {
        const c = cards[(Math.max(ci, 0) + dir * k + cards.length * 4) % cards.length];
        const b = c.querySelector<HTMLElement>('button');
        if (b) {
          b.focus();
          sfx('hover');
          break;
        }
      }
    } else if ((isLeft(e) || isRight(e)) && ci >= 0) {
      e.preventDefault();
      const bs = [...cards[ci].querySelectorAll<HTMLElement>('button')];
      const i = bs.indexOf(f!);
      bs[(i + (isLeft(e) ? -1 : 1) + bs.length) % bs.length]?.focus();
      sfx('hover');
    } else if (e.code === 'KeyE') {
      e.preventDefault();
      f?.click();
    }
  };
}
