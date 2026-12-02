// Shared pieces of the menus: DOM helpers, the vertical list with its sliding amber marker (keyboard,
// mouse and gamepad all move the same focus), tabs, footer hints and the confirm dialog.

import './fonts.css';
import './menu.css';
import type { UiSound } from './menuAudio.ts';

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = '', html = ''): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html) e.innerHTML = html;
  return e;
};

export function esc(s: string): string {
  return s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);
}

/** What every menu screen needs from the game's UI (CampusUI). */
export interface MenuHost {
  readonly root: HTMLElement;
  open(cls: string): HTMLDivElement;
  close(): void;
  keyHandler: ((e: KeyboardEvent) => void) | null;
}

export type Sfx = (s: UiSound) => void;

/** A footer hint: keycaps then a word ("[ESC] BACK"). */
export function hint(keys: string[], text: string): string {
  return `<span>${keys.map((k) => `<b class="m-key">${esc(k)}</b>`).join('')}${esc(text)}</span>`;
}

export const isUp = (e: KeyboardEvent) => e.code === 'ArrowUp' || e.code === 'KeyW';
export const isDown = (e: KeyboardEvent) => e.code === 'ArrowDown' || e.code === 'KeyS';
export const isLeft = (e: KeyboardEvent) => e.code === 'ArrowLeft' || e.code === 'KeyA';
export const isRight = (e: KeyboardEvent) => e.code === 'ArrowRight' || e.code === 'KeyD';
export const isBack = (e: KeyboardEvent) => e.code === 'Escape' || e.code === 'Backspace';
/** E presses the focused entry (Enter and Space already press a focused button natively). */
export const isPress = (e: KeyboardEvent) => e.code === 'KeyE' || e.code === 'NumpadEnter';

const usable = (b: HTMLElement) => b.getAttribute('aria-disabled') !== 'true' && !(b as HTMLButtonElement).disabled && b.offsetParent !== null;

/**
 * A vertical menu: entries (buttons) and the amber marker that slides to the focused one. Hover and the
 * gamepad's D-pad move the focus; the marker follows the focus wherever it came from.
 */
export class MenuList {
  readonly el: HTMLDivElement;
  /** One line describing the selected entry (placed by the screen; it never moves the entries). */
  readonly desc: HTMLDivElement;
  private ind: HTMLDivElement;
  private sfx: Sfx;
  private last: HTMLElement | null = null;

  constructor(cls: string, sfx: Sfx) {
    this.sfx = sfx;
    this.el = el('div', `m-list ${cls}`);
    this.desc = el('div', 'm-mdesc');
    this.ind = el('div', 'm-ind');
    this.el.append(this.ind);
    this.el.addEventListener('focusin', (e) => this.mark(e.target as HTMLElement));
    window.addEventListener('resize', this.relayout);
  }

  /**
   * An entry. `sub` describes it on the list's description line while it is selected; with keepSub it is
   * printed under the entry instead, always (so selecting never changes the list's layout).
   */
  add(label: string, run: (() => void) | null, o: { sub?: string; keepSub?: boolean; disabled?: string; cls?: string; sfx?: UiSound } = {}): HTMLButtonElement {
    const sub = o.disabled ?? o.sub ?? '';
    const b = el('button', `m-mi ${o.cls ?? ''}${o.keepSub ? ' keep-sub' : ''}`, `<span>${esc(label)}</span>${o.keepSub && sub ? `<small>${esc(sub)}</small>` : ''}`);
    b.dataset.sub = o.keepSub ? '' : sub;
    b.type = 'button';
    b.style.setProperty('--i', String(this.el.querySelectorAll('.m-mi').length));
    if (!run || o.disabled) b.setAttribute('aria-disabled', 'true');
    b.addEventListener('mouseenter', () => {
      if (document.activeElement !== b) b.focus({ preventScroll: true });
    });
    b.addEventListener('click', () => {
      if (!run || o.disabled) {
        this.sfx('error');
        return;
      }
      this.sfx(o.sfx ?? 'select');
      run();
    });
    this.el.append(b);
    return b;
  }

  section(text: string): void {
    this.el.append(el('div', 'm-sec', esc(text)));
  }

  items(): HTMLElement[] {
    return [...this.el.querySelectorAll<HTMLElement>('.m-mi')].filter((b) => b.offsetParent !== null);
  }

  /** Focuses the first usable entry (or `b`). */
  focus(b?: HTMLElement | null): void {
    const t = b ?? this.items().find(usable) ?? null;
    t?.focus({ preventScroll: true });
  }

  /** Up and down through the entries (disabled ones included: they say why they are locked). */
  move(dir: number): void {
    const list = this.items();
    if (!list.length) return;
    const now = list.indexOf(document.activeElement as HTMLElement);
    const next = list[now < 0 ? 0 : (now + dir + list.length) % list.length];
    next.focus({ preventScroll: false });
  }

  /** Arrow keys / W S move; E presses. Returns true when the key was the list's. */
  key(e: KeyboardEvent): boolean {
    if (isUp(e)) this.move(-1);
    else if (isDown(e)) this.move(1);
    else if (isPress(e)) {
      const f = document.activeElement as HTMLElement | null;
      if (f && this.el.contains(f)) f.click();
    } else return false;
    e.preventDefault();
    return true;
  }

  private mark(b: HTMLElement): void {
    if (!b.classList.contains('m-mi')) return;
    if (this.last && this.last !== b) this.sfx('hover');
    this.last = b;
    this.el.classList.add('has-sel');
    this.place();
    const text = b.dataset.sub ?? '';
    if (this.desc.textContent !== text) {
      this.desc.textContent = text;
      this.desc.classList.remove('in');
      void this.desc.offsetWidth;
      this.desc.classList.add('in');
    }
  }

  private place(): void {
    const b = this.last;
    if (!b || !b.isConnected) return;
    const span = b.firstElementChild as HTMLElement;
    this.ind.style.transform = `translateY(${b.offsetTop + span.offsetTop}px)`;
    this.ind.style.height = `${span.offsetHeight}px`;
  }

  private relayout = () => {
    if (!this.el.isConnected) {
      window.removeEventListener('resize', this.relayout);
      return;
    }
    this.place();
  };
}

/** Horizontal tabs with a sliding underline. `onPick` gets the index. */
export function tabs(labels: string[], start: number, sfx: Sfx, onPick: (i: number) => void, keys = true): { el: HTMLDivElement; set: (i: number, quiet?: boolean) => void; step: (d: number) => void; get: () => number } {
  const row = el('div', 'm-tabs');
  const bar = el('i', 'm-tabs__bar');
  const btns = labels.map((l, i) => {
    const b = el('button', 'm-tab', esc(l));
    b.type = 'button';
    b.onclick = () => set(i);
    return b;
  });
  if (keys) row.append(el('b', 'm-key', 'Q'));
  row.append(...btns);
  if (keys) row.append(el('b', 'm-key', 'E'));
  row.append(bar);
  let cur = -1;
  const place = () => {
    const b = btns[cur];
    if (!b || !b.isConnected) return;
    bar.style.width = `${b.offsetWidth}px`;
    bar.style.transform = `translateX(${b.offsetLeft}px)`;
  };
  const set = (i: number, quiet = false) => {
    if (i === cur) return;
    cur = i;
    btns.forEach((b, k) => b.classList.toggle('on', k === i));
    requestAnimationFrame(place);
    if (!quiet) sfx('tab');
    onPick(i);
  };
  window.addEventListener('resize', place);
  set(start, true);
  requestAnimationFrame(place);
  return { el: row, set, step: (d) => set((cur + d + labels.length) % labels.length), get: () => cur };
}

// ------------------------------------------------------------------ confirm dialog

export interface ConfirmOptions {
  title: string;
  body: string;
  confirm: string;
  cancel?: string;
  /** A third choice between the two (e.g. "Discard"): resolves 'alt'. */
  alt?: string;
  danger?: boolean;
}

/**
 * A question over whatever is open, as its own overlay layer (the gamepad drives the top layer only).
 * Resolves true (confirm), false (cancel, Esc) or 'alt'. The host's key handler is restored after.
 */
export function confirmBox(host: MenuHost, sfx: Sfx, o: ConfirmOptions): Promise<boolean | 'alt'> {
  return new Promise((resolve) => {
    const prevKeys = host.keyHandler;
    const prevFocus = document.activeElement as HTMLElement | null;
    const layer = el('div', 'cq-overlay m-ov m-layer');
    const box = el('div', `m-dlg${o.danger ? ' danger' : ''}`, `<h2>${esc(o.title)}</h2><p>${esc(o.body)}</p>`);
    const acts = el('div', 'm-acts');
    const mk = (label: string, cls: string, v: boolean | 'alt') => {
      const b = el('button', `m-btn ${cls}`, esc(label));
      b.type = 'button';
      b.onclick = () => done(v);
      b.addEventListener('mouseenter', () => b.focus({ preventScroll: true }));
      return b;
    };
    const cancel = mk(o.cancel ?? 'Cancel', '', false);
    const ok = mk(o.confirm, o.danger ? 'm-btn--danger' : 'm-btn--amber', true);
    acts.append(cancel);
    if (o.alt) acts.append(mk(o.alt, '', 'alt'));
    acts.append(ok);
    box.append(acts);
    layer.append(box);
    host.root.append(layer);
    sfx('open');
    // Destructive questions start on Cancel.
    (o.danger ? cancel : ok).focus({ preventScroll: true });
    let gone = false;
    const done = (v: boolean | 'alt') => {
      if (gone) return;
      gone = true;
      sfx(v === false ? 'back' : 'confirm');
      layer.remove();
      host.keyHandler = prevKeys;
      if (prevFocus?.isConnected) prevFocus.focus({ preventScroll: true });
      resolve(v);
    };
    const btns = [...acts.querySelectorAll<HTMLElement>('button')];
    host.keyHandler = (e) => {
      if (e.repeat) return;
      if (isBack(e)) {
        e.preventDefault();
        done(false);
      } else if (isLeft(e) || isRight(e)) {
        e.preventDefault();
        const i = btns.indexOf(document.activeElement as HTMLElement);
        btns[(i + (isLeft(e) ? -1 : 1) + btns.length) % btns.length].focus();
        sfx('hover');
      } else if (isPress(e)) {
        e.preventDefault();
        (document.activeElement as HTMLElement | null)?.click();
      }
    };
  });
}

/** A black dip (garage in and out): resolves when the screen is black; `lift` fades it away again. */
export function dip(root: HTMLElement, ms = 300): Promise<{ lift: () => void }> {
  const f = el('div', 'm-fade');
  f.style.transitionDuration = `${ms}ms`;
  root.append(f);
  void f.offsetWidth;
  f.classList.add('on');
  return new Promise((resolve) => {
    window.setTimeout(() => resolve({
      lift: () => {
        f.classList.remove('on');
        window.setTimeout(() => f.remove(), ms + 50);
      },
    }), ms);
  });
}
