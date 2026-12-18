// The story scenes' own bits of screen (scenes.ts): the planning beat's menu (what to look at next) and a caption
// line for close-ups (a slip's title, a target on the map).

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);

export class SceneUi {
  private menu: HTMLDivElement;
  private cap: HTMLDivElement;
  private pick: ((i: number) => void) | null = null;
  private count = 0;

  constructor(root: HTMLElement) {
    this.menu = document.createElement('div');
    this.menu.className = 'cq-scene-menu';
    this.cap = document.createElement('div');
    this.cap.className = 'cq-scene-cap';
    root.append(this.menu, this.cap);
    window.addEventListener('keydown', (e) => {
      if (!this.pick) return;
      const n = /^Digit([1-9])$/.exec(e.code)?.[1] ?? /^Numpad([1-9])$/.exec(e.code)?.[1];
      if (n && Number(n) <= this.count) {
        e.preventDefault();
        this.done(Number(n) - 1);
      } else if (e.code === 'Escape' || e.code === 'Backspace' || e.code === 'Digit0') {
        e.preventDefault();
        this.done(-1);
      }
    });
  }

  /** Shows the choices (seen ones dimmed); resolves with the one picked, or -1 for `doneLabel`. */
  inspect(prompt: string, options: { label: string; seen: boolean }[], doneLabel: string): Promise<number> {
    this.menu.innerHTML = `<div class="cq-scene-menu__q">${esc(prompt)}</div>`
      + options.map((o, i) => `<button type="button" class="cq-scene-menu__o${o.seen ? ' seen' : ''}" data-i="${i}"><kbd>${i + 1}</kbd>${esc(o.label)}</button>`).join('')
      + `<button type="button" class="cq-scene-menu__o done" data-i="-1"><kbd>0</kbd>${esc(doneLabel)}</button>`;
    this.count = options.length;
    for (const b of this.menu.querySelectorAll<HTMLButtonElement>('button')) {
      b.addEventListener('pointerdown', (e) => e.stopPropagation());
      b.addEventListener('click', (e) => {
        e.stopPropagation();
        this.done(Number(b.dataset.i));
      });
    }
    this.menu.classList.add('on');
    document.exitPointerLock?.();
    return new Promise((r) => (this.pick = r));
  }

  private done(i: number): void {
    const r = this.pick;
    if (!r) return;
    this.pick = null;
    this.menu.classList.remove('on');
    r(i);
  }

  caption(text: string | null): void {
    if (!text) {
      this.cap.classList.remove('on');
      return;
    }
    this.cap.textContent = text;
    this.cap.classList.add('on');
  }
}
