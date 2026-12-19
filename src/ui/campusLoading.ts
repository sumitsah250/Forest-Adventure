// Campus Quest loading screen, in the menus' language (src/campus/menu/menu.css): a still taken in the
// game itself (public/assets/loading, `npm run loading-stills`) slowly pushing in under a dark wash, the title
// lower left, a tip, and a hairline amber bar along the foot that follows the real loading steps
// (main.ts reports them; nothing here is simulated).
//
// Ready: the bar fills, then the screen fades out over the main menu, which opens underneath it.
// Everything that moves animates transform or opacity only, so it keeps running on the compositor
// while the main thread builds the world.

import '../campus/menu/fonts.css';
import './campusLoading.css';
import type { LoadingScreen } from './loadingScreen.ts';

const TIPS = [
  'Every mission you finish restores power to more of campus. Watch the windows at night.',
  'Kalki drifts: hold Space while turning, let go for a mini-turbo.',
  'Riddles have no marker. Crack one before the first hint for bonus coins.',
  'Chain pick-ups, rings and right answers into a combo. Listen to the chime climb.',
  'Each mission hides two bonus objectives. Replays count.',
  'Fresh daily goals every day, and the chiya streak pays more each morning.',
  'Race your own ghost in the Kalki Time Trial on the ring road.',
  'Swing your T-scale at a diving drone just before it zaps you: a counter clears every alarm.',
  'Press K to call Kalki to you. Press M when every corridor looks the same.',
  'The garage takes Kalki\'s coins: engine, tyres, boost and seven paint jobs.',
];

/**
 * Pictures taken in the game for this screen (scripts/capture-trailer.mjs, its LOADING list), framed for it:
 * the subject right of centre, clear of the title and the dark wash on the left. Re-take them after the
 * campus changes with `npm run loading-stills`.
 */
const STILLS = ['ric', 'admin', 'civil', 'gate', 'kalki', 'storm', 'sunrise'];

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export interface CampusLoadingOptions {
  /** The story being loaded, under the title (e.g. "Blackout at WRC"). */
  story?: string;
}

export function createCampusLoading(parent: HTMLElement, o: CampusLoadingOptions = {}): LoadingScreen {
  const root = document.createElement('div');
  root.className = 'lc';
  const still = STILLS[Math.floor(Math.random() * STILLS.length)];
  root.innerHTML = `
    <div class="lc__img"></div>
    <div class="lc__wash"></div>
    <div class="lc__grain"></div>
    <div class="lc__brand">
      <div class="lc__pre">Sumix Developers presents</div>
      <h1 class="lc__name">Campus Quest</h1>
      <div class="lc__rule"></div>
      ${o.story ? `<div class="lc__story">${esc(o.story)}</div>` : ''}
      <div class="lc__place">IOE Pashchimanchal Campus · Lamachaur, Pokhara</div>
    </div>
    <p class="lc__tip"><small>Tip</small><span></span></p>
    <footer class="lc__foot">
      <div class="lc__meta"><span class="lc__status">Starting</span><span class="lc__pct">0%</span></div>
      <div class="lc__bar" role="progressbar" aria-label="Loading" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div>
    </footer>`;
  parent.appendChild(root);

  const img = root.querySelector('.lc__img') as HTMLDivElement;
  const pic = new Image();
  pic.decoding = 'async';
  pic.onload = () => {
    img.style.backgroundImage = `url("${pic.src}")`;
    root.classList.add('lc--pic');
  };
  pic.src = `${import.meta.env.BASE_URL}assets/loading/${still}.webp`;

  const status = root.querySelector('.lc__status') as HTMLSpanElement;
  const pct = root.querySelector('.lc__pct') as HTMLSpanElement;
  const bar = root.querySelector('.lc__bar') as HTMLDivElement;
  const fill = bar.firstElementChild as HTMLElement;
  const tip = root.querySelector('.lc__tip') as HTMLParagraphElement;
  const tipText = tip.querySelector('span') as HTMLSpanElement;

  let tipIndex = Math.floor(Math.random() * TIPS.length);
  tipText.textContent = TIPS[tipIndex];
  const tipTimer = window.setInterval(() => {
    tip.classList.add('out');
    window.setTimeout(() => {
      tipIndex = (tipIndex + 1) % TIPS.length;
      tipText.textContent = TIPS[tipIndex];
      tip.classList.remove('out');
    }, 320);
  }, 6200);

  let shown = 0;
  const set = (fraction: number, text: string) => {
    const f = Math.max(shown, Math.min(1, fraction));
    shown = f;
    const n = Math.round(f * 100);
    pct.textContent = `${n}%`;
    bar.setAttribute('aria-valuenow', String(n));
    fill.style.transform = `scaleX(${f})`;
    status.textContent = text;
  };

  return {
    root,
    set,
    fail(message: string) {
      window.clearInterval(tipTimer);
      root.classList.add('lc--error');
      status.textContent = 'Could not start';
      tip.innerHTML = `<small>Error</small><span>${esc(message)}</span>`;
      tip.classList.remove('out');
    },
    done() {
      set(1, 'Ready');
      window.clearInterval(tipTimer);
      root.style.pointerEvents = 'none';
      // The menu opens underneath as this fades: resolve as the fade starts.
      return new Promise((resolve) => {
        window.setTimeout(() => {
          root.classList.add('lc--done');
          resolve();
        }, 320);
        window.setTimeout(() => root.remove(), 1300);
      });
    },
  };
}
