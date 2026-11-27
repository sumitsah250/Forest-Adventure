// Campus Quest loading screen: "restoring power", shot as the opening frame of the title screen.
//
// The same letterbox bars, type and colours as the title screen (src/campus/campus.css, the lobby):
// the studio line in the top bar, the title lockup top-left in Teko, the story in alarm red, the
// place in gold. Between the bars the campus sits blacked out under Machhapuchhre at night; its
// windows are the progress bar: they switch on, each with a fluorescent stutter, as the game loads.
// The bottom bar carries the step, the percentage and a hairline of gold.
//
// Ready: every light comes on in a wave from the west wing to the east, the bars close to black,
// and the title screen opens out of that black with its own shutters (main.ts waits for `done`).
//
// Everything that moves animates transform or opacity only, so the browser keeps it running on
// the compositor while the main thread is busy building the world. Windows switch only when
// progress changes (a handful of class toggles).

import './campusLoading.css';
import type { LoadingScreen } from './loadingScreen.ts';

/** Small seeded generator so the skyline is the same on every visit. */
function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The Annapurna range with Machhapuchhre's twin "fishtail" summit near the middle. */
const PEAKS =
  'M0 300 L0 196 L60 178 L118 190 L190 146 L236 160 L300 118 L352 140 L410 112 L470 132 L540 96 L600 120 L660 104 L716 66 ' +
  'L742 86 L768 34 L786 22 L800 52 L816 30 L838 74 L872 98 L930 84 L990 118 L1052 92 L1110 116 L1180 80 L1236 106 ' +
  'L1300 94 L1372 128 L1440 104 L1520 136 L1600 122 L1600 300 Z';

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
];

/** Timings of the finish (ms): the wave of lights, a beat to see it, the bars closing, the fade. */
const WAVE = 520;
const HOLD = 260;
const CLOSE = 520;
const FADE = 200;

function stars(r: () => number): string {
  const dots: string[] = [];
  for (let i = 0; i < 110; i++) {
    const a = (0.2 + r() * 0.8).toFixed(2);
    dots.push(`${(r() * 100).toFixed(2)}vw ${(r() * 46).toFixed(2)}vh 0 ${r() > 0.92 ? 1 : 0}px rgba(235,240,255,${a})`);
  }
  return dots.join(',');
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

interface Win {
  el: HTMLElement;
  /** Order in which it comes on while loading (0..1). */
  at: number;
  /** Across the skyline (0..1): its moment in the final wave. */
  x: number;
}

export interface CampusLoadingOptions {
  /** The story being loaded, under the title (e.g. "Blackout at WRC"). */
  story?: string;
}

export function createCampusLoading(parent: HTMLElement, o: CampusLoadingOptions = {}): LoadingScreen {
  const r = rng(2044);
  const root = document.createElement('div');
  root.className = 'lc';
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const touch = matchMedia('(hover: none), (pointer: coarse)').matches;

  // Skyline: blocks across the width, tallest near the middle, each with a grid of windows.
  let skyline = '';
  let x = -2;
  let k = 0;
  let mast = false;
  while (x < 100) {
    const w = 6 + r() * 9;
    const mid = 1 - Math.abs(x + w / 2 - 50) / 60;
    const h = 30 + r() * 30 + mid * 38;
    const cols = Math.max(2, Math.round(w / 2.1));
    const rows = Math.max(2, Math.round(h / 13));
    let wins = '';
    for (let i = 0; i < cols * rows; i++) wins += `<i class="${r() > 0.7 ? 'c' : ''}"></i>`;
    const tall = !mast && h > 80;
    if (tall) mast = true;
    const sign = k === 3 ? '<b class="lc__sign">WRC</b>' : '';
    skyline +=
      `<div class="lc__b" style="left:${x.toFixed(1)}%;width:${w.toFixed(1)}%;height:${Math.min(100, h).toFixed(1)}%" data-x="${((x + w / 2) / 100).toFixed(3)}">` +
      `${tall ? '<span class="lc__mast"><i></i></span>' : ''}${sign}` +
      `<div class="lc__w" style="grid-template-columns:repeat(${cols},1fr);grid-template-rows:repeat(${rows},1fr)">${wins}</div></div>`;
    x += w + 0.4 + r() * 1.6;
    k += 1;
  }
  // Lights of the town beyond the wall (it never lost power).
  let town = '';
  for (let i = 0; i < 46; i++) town += `<i style="left:${(r() * 100).toFixed(1)}%;bottom:${(r() * 30).toFixed(1)}%;--o:-${(r() * 6).toFixed(1)}s"></i>`;

  root.innerHTML = `
    <header class="lc__bar lc__bar--top">
      <span>Sumix Developers presents</span>
      <span class="lc__hint">${touch ? 'Tap' : 'Click'} a building to flip its breaker</span>
    </header>
    <div class="lc__scene">
      <div class="lc__sky"></div>
      <div class="lc__stars" style="box-shadow:${stars(r)}"></div>
      <div class="lc__moon"></div>
      <svg class="lc__peaks" viewBox="0 0 1600 300" preserveAspectRatio="xMidYMax slice" aria-hidden="true">
        <defs><linearGradient id="lc-snow" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#c9d6f0"/><stop offset="0.28" stop-color="#7d8fb6"/><stop offset="0.6" stop-color="#2e3d63"/><stop offset="1" stop-color="#1a2544"/></linearGradient></defs>
        <path d="${PEAKS}" fill="url(#lc-snow)"/>
      </svg>
      <div class="lc__haze"></div>
      <div class="lc__town">${town}</div>
      <div class="lc__skyline">${skyline}</div>
      <div class="lc__brand">
        <h1 class="lc__name">Campus Quest</h1>
        ${o.story ? `<div class="lc__story">${esc(o.story)}</div>` : ''}
        <div class="lc__place">IOE Pashchimanchal Campus, Lamachaur, Pokhara</div>
        <p class="lc__tip"><b>Senior's advice</b><span></span></p>
      </div>
    </div>
    <footer class="lc__bar lc__bar--bottom">
      <div class="lc__line" role="progressbar" aria-label="Loading" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0"><i></i></div>
      <span class="lc__status">Restoring power</span>
      <span class="lc__pct">0%</span>
    </footer>
    <div class="lc__shut lc__shut--top"></div>
    <div class="lc__shut lc__shut--bottom"></div>`;
  parent.appendChild(root);

  const status = root.querySelector('.lc__status') as HTMLSpanElement;
  const pct = root.querySelector('.lc__pct') as HTMLSpanElement;
  const line = root.querySelector('.lc__line') as HTMLDivElement;
  const fill = line.firstElementChild as HTMLElement;
  const tip = root.querySelector('.lc__tip') as HTMLParagraphElement;
  const tipText = tip.querySelector('span') as HTMLSpanElement;

  // Windows switch on in a fixed random order as loading progresses (a few stay dark until the end).
  const wins: Win[] = [];
  for (const b of root.querySelectorAll<HTMLElement>('.lc__b')) {
    const bx = Number(b.dataset.x);
    for (const el of b.querySelectorAll<HTMLElement>('.lc__w i')) wins.push({ el, at: r(), x: bx });
  }
  wins.sort((a, b) => a.at - b.at);
  let lit = 0;

  let tipIndex = Math.floor(Math.random() * TIPS.length);
  tipText.textContent = TIPS[tipIndex];
  const tipTimer = window.setInterval(() => {
    tip.classList.add('out');
    window.setTimeout(() => {
      tipIndex = (tipIndex + 1) % TIPS.length;
      tipText.textContent = TIPS[tipIndex];
      tip.classList.remove('out');
    }, 220);
  }, 5600);

  // Tap toy: flip a building's breaker (all its windows flash on for a moment).
  const onTap = (e: PointerEvent) => {
    root.classList.add('tapped');
    const b = (e.target as HTMLElement).closest('.lc__b');
    if (!b) return;
    b.classList.remove('flip');
    void (b as HTMLElement).offsetWidth;
    b.classList.add('flip');
  };
  root.addEventListener('pointerdown', onTap);

  let shown = 0;
  const set = (fraction: number, text: string) => {
    const f = Math.max(shown, Math.min(1, fraction));
    shown = f;
    const n = Math.round(f * 100);
    pct.textContent = `${n}%`;
    line.setAttribute('aria-valuenow', String(n));
    fill.style.transform = `scaleX(${f})`;
    status.textContent = text;
    // 85% of the windows come on while loading, each a moment after the last; the rest wait for "ready".
    const want = Math.floor(f * 0.85 * wins.length);
    for (let i = 0; lit < want; lit++, i++) {
      const w = wins[lit].el;
      if (!reduce) w.style.animationDelay = `${Math.min(420, i * 24 + Math.random() * 60).toFixed(0)}ms`;
      w.classList.add('on');
    }
  };

  return {
    root,
    set,
    fail(message: string) {
      window.clearInterval(tipTimer);
      root.classList.add('lc--error');
      status.textContent = 'The power did not come back';
      tip.innerHTML = `<b>Could not start</b><span>${esc(message)}</span>`;
      tip.classList.remove('out');
    },
    done() {
      set(1, 'Power restored');
      window.clearInterval(tipTimer);
      root.removeEventListener('pointerdown', onTap);
      root.style.pointerEvents = 'none';
      // The last windows come on in a wave from west to east.
      for (let i = lit; i < wins.length; i++) {
        const w = wins[i];
        if (!reduce) w.el.style.animationDelay = `${(w.x * WAVE).toFixed(0)}ms`;
        w.el.classList.add('on');
      }
      lit = wins.length;
      root.classList.add('lc--live');
      const close = reduce ? 0 : WAVE + HOLD;
      return new Promise((resolve) => {
        window.setTimeout(() => root.classList.add('lc--close'), close);
        window.setTimeout(() => root.classList.add('lc--done'), close + CLOSE);
        window.setTimeout(() => {
          root.remove();
          resolve();
        }, close + CLOSE + FADE);
      });
    },
  };
}
