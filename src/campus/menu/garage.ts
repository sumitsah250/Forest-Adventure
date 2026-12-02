// The garage: Kalki on the turntable in the workshop (garageStage.ts), the categories on the left, the
// chosen one's details on the right, the wallet top right.
//
// What can be bought is exactly what the game has (kart.ts, main.ts): seven paint jobs, and three
// upgrades of three levels each at 250 / 500 / 900 coins: the Engine (top speed and pull), the Tyres
// (grip) and the Boost (how long it lasts). SPEED and THROTTLE are two views of the one Engine upgrade:
// top speed on one, the pull (torque, the drive force at the wheels) on the other. Every number shown
// is computed from kartSpec / boostCapacity for the current and the next level.
//
// Buying: choose, then confirm (the price is on the button); the coins go once, on confirm. Paint
// previews on the buggy as you browse and is only fitted (or bought) when you say so; leaving puts the
// fitted paint back.

import { MAX_UPGRADE, UPGRADE_COST, boostCapacity, kartSpec, type KartUpgrades } from '../kart.ts';
import type { GarageState } from '../ui.ts';
import { el, esc, hint, isBack, isDown, isLeft, isPress, isRight, isUp, type MenuHost, type Sfx } from './kit.ts';
import type { GarageStage, GarageView } from './garageStage.ts';

type Cat = GarageView;
type UpKey = 'engine' | 'grip' | 'boost';

export interface GarageDeps {
  stage: GarageStage;
  state: () => GarageState;
  upgrades: () => KartUpgrades;
  /** Buys the next level; false if it could not (no coins, max, locked). */
  onUpgrade: (k: UpKey) => boolean;
  /** Buys (if needed) and fits a paint; false if it could not. */
  onPaint: (id: string) => boolean;
  /** Shows a paint on the buggy without fitting it. */
  preview: (id: string) => void;
  onClose: () => void;
}

const CATS: { id: Cat; name: string; key: UpKey | null; sub: string }[] = [
  { id: 'paint', name: 'Color', key: null, sub: 'Paint jobs' },
  { id: 'speed', name: 'Speed', key: 'engine', sub: 'Engine · top speed' },
  { id: 'throttle', name: 'Throttle', key: 'engine', sub: 'Engine · response' },
  { id: 'grip', name: 'Tyres', key: 'grip', sub: 'Grip in corners' },
  { id: 'boost', name: 'Boost', key: 'boost', sub: 'Shift · duration' },
];

const kmh = (ms: number) => ms * 3.6;
/** Drive force at the wheels in first gear at full throttle, at the torque curve's peak (vehiclePhysics.ts). */
const pullN = (u: KartUpgrades) => {
  const s = kartSpec(u);
  return (s.torque * s.gears[0] * s.finalDrive * 0.86) / s.wheelRadius;
};
const withLevel = (u: KartUpgrades, k: UpKey, lvl: number): KartUpgrades => ({ ...u, [k]: Math.min(MAX_UPGRADE, lvl) });
const fmt = (n: number, d = 0) => n.toLocaleString(undefined, { minimumFractionDigits: d, maximumFractionDigits: d });

/** Speedometer: the arc to the top speed, a dashed arc to the next level's, ticks every 10 km/h. */
function gauge(now: number, next: number | null, max = 80): string {
  const R = 96;
  const a0 = Math.PI * 0.8;
  const a1 = Math.PI * 2.2;
  const at = (v: number) => a0 + (a1 - a0) * Math.min(1, v / max);
  const pt = (a: number, r = R) => `${(120 + Math.cos(a) * r).toFixed(1)} ${(120 + Math.sin(a) * r).toFixed(1)}`;
  const arc = (from: number, to: number) => `M ${pt(from)} A ${R} ${R} 0 ${to - from > Math.PI ? 1 : 0} 1 ${pt(to)}`;
  let ticks = '';
  for (let v = 0; v <= max; v += 10) {
    const a = at(v);
    ticks += `<line class="tick ${v % 20 === 0 ? 'big' : ''}" x1="${(120 + Math.cos(a) * (R - 14)).toFixed(1)}" y1="${(120 + Math.sin(a) * (R - 14)).toFixed(1)}" x2="${(120 + Math.cos(a) * (R - 6)).toFixed(1)}" y2="${(120 + Math.sin(a) * (R - 6)).toFixed(1)}"/>`;
    if (v % 20 === 0) ticks += `<text class="tn" x="${(120 + Math.cos(a) * (R - 26)).toFixed(1)}" y="${(124 + Math.sin(a) * (R - 26)).toFixed(1)}">${v}</text>`;
  }
  const needle = ((at(now) * 180) / Math.PI).toFixed(1);
  return `<svg class="m-gauge" viewBox="0 0 240 190" aria-hidden="true">
    <path class="arc" d="${arc(a0, a1)}"/>
    ${next !== null ? `<path class="nxt" d="${arc(at(now), at(next))}"/>` : ''}
    <path class="val" d="${arc(a0, at(now))}"/>
    ${ticks}
    <line class="needle" x1="120" y1="120" x2="${120 + R - 20}" y2="120" style="transform: rotate(${needle}deg)"/>
    <circle class="hub" cx="120" cy="120" r="6"/>
    <text class="big-n" x="120" y="162">${fmt(now)}</text>
    <text class="unit" x="120" y="182">KM/H TOP SPEED</text>
  </svg>`;
}

/** An accelerator pedal on its hinge, pressing now and then; the arc of its travel lit to the response level. */
function pedal(frac: number): string {
  const len = 150;
  return `<svg class="m-pedal" viewBox="0 0 300 150" aria-hidden="true">
    <defs><linearGradient id="m-pedal-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#3a3d43"/><stop offset="1" stop-color="#1d1f23"/></linearGradient></defs>
    <rect class="base" x="20" y="128" width="120" height="12" rx="3"/>
    <path class="trav" d="M 152 120 A 90 90 0 0 0 112 40"/>
    <path class="travon" d="M 152 120 A 90 90 0 0 0 112 40" stroke-dasharray="${len}" stroke-dashoffset="${(len * (1 - frac)).toFixed(1)}"/>
    <g class="press">
      <line class="arm" x1="70" y1="132" x2="96" y2="40"/>
      <rect class="pad" x="70" y="26" width="58" height="96" rx="8" transform="rotate(16 99 74)"/>
      ${[0, 1, 2, 3, 4].map((i) => `<line class="grip" x1="${84 + i * 2}" y1="${44 + i * 16}" x2="${112 + i * 2}" y2="${52 + i * 16}"/>`).join('')}
    </g>
    <text class="lbl" x="176" y="70">TORQUE</text>
    <text class="lbl" x="176" y="90" style="fill: var(--m-amber); font-size: 15px">${Math.round(frac * 100)}%</text>
    <text class="lbl" x="176" y="106">OF FULLY UPGRADED</text>
  </svg>`;
}

export function garage(host: MenuHost, sfx: Sfx, d: GarageDeps): void {
  const ov = host.open('m-ov m-garage-ov');
  const root = el('div', 'm-gar cq-garage');
  root.append(el('div', 'm-gar__wash'));
  const head = el('div', 'm-gar__head', `
    <div><div class="m-eyebrow">Automobile Club · Kalki</div><h1 class="m-h1">Garage</h1><p class="m-sub">Customize your ride.</p></div>
    <div class="m-wallet"><div class="m-eyebrow">Coins</div><div class="m-wallet__n"><i>◈</i><span></span></div></div>`);
  const wallet = head.querySelector('.m-wallet') as HTMLElement;
  const walletN = head.querySelector('.m-wallet__n span') as HTMLElement;
  const catsEl = el('div', 'm-gar__cats');
  const ind = el('div', 'm-ind');
  catsEl.append(ind);
  const hit = el('div', 'm-gar__hit');
  const panel = el('div', 'm-gar__panel');
  const foot = el('div', 'm-gar__foot');
  const info = el('div', 'm-gar__info');
  const hints = el('div', 'm-hints', `${hint(['↑', '↓'], 'Category')}${hint(['←', '→'], 'Option')}${hint(['Enter'], 'Select')}${hint(['Drag'], 'Rotate')}${hint(['Wheel'], 'Zoom')}${hint(['Esc'], 'Back')}`);
  const back = el('button', 'm-btn m-gar__back', 'Back');
  back.type = 'button';
  const acts = el('div', 'm-acts');
  acts.append(back);
  foot.append(info, hints, acts);
  root.append(head, catsEl, hit, panel, foot);
  ov.append(root);

  let cat: Cat = 'paint';
  /** The paint being looked at (previewed on the buggy). */
  let swatch = d.state().paints.find((p) => p.current)?.id ?? 'crimson';
  /** Purchase confirmation pending for this category. */
  let confirming = false;
  let busy = false;
  let msg: { text: string; kind: '' | 'bad' | 'good' | 'max' } = { text: '', kind: '' };
  /** Bars animate from the old values after a purchase. */
  let before: KartUpgrades | null = null;

  const catBtns = CATS.map((c) => {
    const b = el('button', 'm-cat', `<span>${c.name}</span><span class="pips"></span><small>${c.sub}</small>`);
    b.type = 'button';
    b.onclick = () => pick(c.id);
    b.addEventListener('mouseenter', () => b.focus({ preventScroll: true }));
    catsEl.append(b);
    return b;
  });
  const placeInd = () => {
    const b = catBtns[CATS.findIndex((c) => c.id === cat)];
    const span = b.firstElementChild as HTMLElement;
    ind.style.transform = `translateY(${b.offsetTop + span.offsetTop - 2}px)`;
    ind.style.height = `${span.offsetHeight + 4}px`;
  };

  const renderSide = () => {
    const s = d.state();
    walletN.textContent = fmt(s.coins);
    const u = d.upgrades();
    CATS.forEach((c, i) => {
      const b = catBtns[i];
      b.classList.toggle('on', c.id === cat);
      const pips = b.querySelector('.pips') as HTMLElement;
      if (c.key) {
        const lv = u[c.key];
        pips.innerHTML = Array.from({ length: MAX_UPGRADE }, (_, k) => `<i class="${k < lv ? 'on' : ''}"></i>`).join('');
      } else pips.innerHTML = `<i class="on" style="width:22px;background:${esc(s.paints.find((p) => p.current)?.body ?? '#151515')}"></i>`;
    });
    const fitted = s.paints.find((p) => p.current);
    info.innerHTML = `<span>Kalki <b>Dune buggy</b></span><span>Paint <b>${esc(fitted?.name ?? '')}</b></span><span>Engine <b>Lv ${u.engine}</b></span><span>Tyres <b>Lv ${u.grip}</b></span><span>Boost <b>Lv ${u.boost}</b></span>`;
    requestAnimationFrame(placeInd);
  };

  // ---------------------------------------------------------------- panels

  const stat = (label: string, now: string, next: string | null, a: number, b: number, a0?: number) =>
    `<div class="m-stat"><div class="m-stat__row"><span>${esc(label)}</span><b>${now}${next ? `<em>→ ${next}</em>` : ''}</b></div>
      <div class="m-bar"><i class="next" style="--b:${b.toFixed(3)}"></i><i class="now" style="--a:${(a0 ?? a).toFixed(3)}" data-a="${a.toFixed(3)}"></i></div></div>`;

  const upgradePanel = (c: (typeof CATS)[number]) => {
    const s = d.state();
    const k = c.key!;
    const u = d.upgrades();
    const st = s.upgrades.find((x) => x.key === k)!;
    const lv = u[k];
    const max = lv >= MAX_UPGRADE;
    const nu = max ? null : withLevel(u, k, lv + 1);
    const top = withLevel(u, k, MAX_UPGRADE);
    const was = before ?? u;
    let body = '';
    if (c.id === 'speed') {
      const sp = kmh(kartSpec(u).topSpeed);
      const sn = nu ? kmh(kartSpec(nu).topSpeed) : null;
      const sTop = kmh(kartSpec(top).topSpeed);
      body = `<p class="m-gp__d">Kalki's top speed, set by the engine. The same Engine upgrade raises its pull too (see Throttle).</p>
        ${gauge(sp, sn)}
        ${stat('Top speed', `${fmt(sp, 1)} km/h`, sn ? `${fmt(sn, 1)}` : null, sp / sTop, (sn ?? sp) / sTop, kmh(kartSpec(was).topSpeed) / sTop)}
        ${stat('With boost', `${fmt(sp + kmh(6), 1)} km/h`, sn ? `${fmt(sn + kmh(6), 1)}` : null, (sp + kmh(6)) / (sTop + kmh(6)), ((sn ?? sp) + kmh(6)) / (sTop + kmh(6)), (kmh(kartSpec(was).topSpeed) + kmh(6)) / (sTop + kmh(6)))}`;
    } else if (c.id === 'throttle') {
      const tq = kartSpec(u).torque;
      const tn = nu ? kartSpec(nu).torque : null;
      const tTop = kartSpec(top).torque;
      const f = pullN(u);
      const fn = nu ? pullN(nu) : null;
      const fTop = pullN(top);
      const g = (n: number) => n / (kartSpec(u).mass * 9.81);
      body = `<p class="m-gp__d">How hard Kalki pulls when you floor it: the engine's torque and the drive at the wheels. One Engine upgrade improves this and the top speed together.</p>
        ${pedal(tq / tTop)}
        ${stat('Engine torque', `${fmt(tq, 1)} Nm`, tn ? `${fmt(tn, 1)}` : null, tq / tTop, (tn ?? tq) / tTop, kartSpec(was).torque / tTop)}
        ${stat('Drive force, 1st gear', `${fmt(f)} N`, fn ? `${fmt(fn)}` : null, f / fTop, (fn ?? f) / fTop, pullN(was) / fTop)}
        ${stat('Pull', `${fmt(g(f), 2)} g`, fn ? `${fmt(g(fn), 2)}` : null, f / fTop, (fn ?? f) / fTop, pullN(was) / fTop)}`;
    } else if (c.id === 'grip') {
      const base = kartSpec({ ...u, grip: 0 });
      const gp = kartSpec(u);
      const gn = nu ? kartSpec(nu) : null;
      const gt = kartSpec(top);
      const pc = (v: number, b: number) => `${Math.round((v / b) * 100)}%`;
      body = `<p class="m-gp__d">Softer, stickier tyres: Kalki holds the line in corners and slides less. Shown against the stock tyres.</p>
        ${stat('Tyre grip', pc(gp.frictionSlip, base.frictionSlip), gn ? pc(gn.frictionSlip, base.frictionSlip) : null, gp.frictionSlip / gt.frictionSlip, (gn ?? gp).frictionSlip / gt.frictionSlip, kartSpec(was).frictionSlip / gt.frictionSlip)}
        ${stat('Cornering stiffness', pc(gp.sideStiffness, base.sideStiffness), gn ? pc(gn.sideStiffness, base.sideStiffness) : null, gp.sideStiffness / gt.sideStiffness, (gn ?? gp).sideStiffness / gt.sideStiffness, kartSpec(was).sideStiffness / gt.sideStiffness)}`;
    } else {
      const bc = boostCapacity(u);
      const bn = nu ? boostCapacity(nu) : null;
      const bt = boostCapacity(top);
      body = `<p class="m-gp__d">Hold Shift for nearly double the engine's torque and ${fmt(kmh(6), 1)} km/h more top speed, while the meter lasts. It refills by itself in ${fmt(1 / 0.12, 1)} s.</p>
        ${stat('Boost duration', `${fmt(bc, 1)} s`, bn ? `${fmt(bn, 1)} s` : null, bc / bt, (bn ?? bc) / bt, boostCapacity(was) / bt)}`;
    }
    const cost = max ? null : UPGRADE_COST[lv];
    const short = cost !== null && cost > s.coins;
    const pips = Array.from({ length: MAX_UPGRADE }, (_, i) => `<i class="${i < lv ? 'on' : i === lv && !max ? 'next' : ''}"></i>`).join('');
    panel.innerHTML = `
      <div class="m-gp__k">${c.id === 'speed' || c.id === 'throttle' ? 'Engine upgrade' : c.id === 'grip' ? 'Tyre upgrade' : 'Boost upgrade'}</div>
      <h2 class="m-gp__h">${c.id === 'throttle' ? 'Throttle response' : c.id === 'speed' ? 'Top speed' : c.id === 'grip' ? 'Grip' : 'Boost'}</h2>
      <div class="m-gp__lvl"><span>Level ${lv} / ${MAX_UPGRADE}${max ? '' : ` → ${lv + 1}`}</span><span class="pips">${pips}</span></div>
      ${body}
      <div class="m-gp__cost ${short ? 'short' : ''}"><span>${max ? 'Fully upgraded' : st.locked ? 'Locked' : 'Upgrade cost'}</span><b>${max ? 'MAX' : st.locked ? '—' : `<i>◈</i>${fmt(cost!)}`}</b></div>
      <div class="m-gp__msg ${msg.kind}"></div>
      <div class="m-gp__acts"></div>
      <div class="m-gp__done"></div>`;
    (panel.querySelector('.m-gp__msg') as HTMLElement).textContent = msg.text || (max ? 'Max level' : st.locked ? st.locked : short ? `Insufficient funds · ${fmt(cost! - s.coins)}◈ short` : '');
    if (!msg.text) (panel.querySelector('.m-gp__msg') as HTMLElement).className = `m-gp__msg ${max ? 'max' : st.locked || short ? 'bad' : ''}`;
    const a = panel.querySelector('.m-gp__acts') as HTMLElement;
    const label = c.key === 'engine' ? 'Engine' : c.key === 'grip' ? 'Tyres' : 'Boost';
    if (max) a.append(button('Max level', '', () => sfx('maxLevel'), true));
    else if (st.locked) a.append(button(st.locked, '', () => sfx('denied'), true));
    else if (short) a.append(button('Insufficient funds', '', () => {
      sfx('denied');
      flashMsg(`You need ${fmt(cost! - s.coins)}◈ more`, 'bad');
    }, true));
    else if (!confirming) a.append(button(`Upgrade ${label} · ${fmt(cost!)}◈`, 'm-btn--amber', () => {
      confirming = true;
      sfx('upgradeSelect');
      render(false);
      (panel.querySelector('.m-gp__acts .m-btn--amber') as HTMLElement | null)?.focus();
    }));
    else {
      a.classList.add('confirm');
      a.append(button(`Confirm · ${fmt(cost!)}◈`, 'm-btn--amber', () => buy(k)), button('Cancel', '', () => {
        confirming = false;
        sfx('back');
        render(false);
      }));
    }
    // Bars grow from where they were.
    requestAnimationFrame(() => requestAnimationFrame(() => {
      for (const i of panel.querySelectorAll<HTMLElement>('.m-bar .now')) i.style.setProperty('--a', i.dataset.a!);
    }));
    before = null;
  };

  const paintPanel = () => {
    const s = d.state();
    const p = s.paints.find((x) => x.id === swatch) ?? s.paints[0];
    const owned = p.owned;
    const short = !owned && !p.locked && p.price > s.coins;
    panel.innerHTML = `
      <div class="m-gp__k">Paint shop</div>
      <h2 class="m-gp__h">Color</h2>
      <p class="m-gp__d">The body panels and the trim. Browse to see a paint on Kalki; nothing is charged until you confirm.</p>
      <div class="m-swatches"></div>
      <div class="m-gp__swname"><b>${esc(p.name)}</b><span class="${p.current ? 'cur' : ''}">${p.current ? 'Fitted' : owned ? 'Owned' : p.locked ? esc(p.locked) : 'Not owned'}</span></div>
      <div class="m-gp__cost ${short ? 'short' : ''}"><span>${p.current || owned ? 'Price' : p.locked ? 'Earned in the story' : 'Price'}</span><b>${owned ? 'Owned' : p.locked ? '—' : `<i>◈</i>${fmt(p.price)}`}</b></div>
      <div class="m-gp__msg ${msg.kind}">${esc(msg.text || (short ? `Insufficient funds · ${fmt(p.price - s.coins)}◈ short` : ''))}</div>
      <div class="m-gp__acts"></div>
      <div class="m-gp__done"></div>`;
    if (short && !msg.text) panel.querySelector('.m-gp__msg')!.className = 'm-gp__msg bad';
    const sw = panel.querySelector('.m-swatches') as HTMLElement;
    for (const x of s.paints) {
      const b = el('button', `m-sw${x.id === swatch ? ' sel' : ''}${!x.owned && x.locked ? ' locked' : ''}`, `<i style="--a:${esc(x.body)};--b:${esc(x.trim)}"></i>${x.current ? '<span class="st cur">✓</span>' : !x.owned && x.locked ? '<span class="st">🔒</span>' : x.owned ? '' : `<span class="st">◈</span>`}`);
      b.type = 'button';
      b.title = x.name;
      b.dataset.id = x.id;
      b.onclick = () => choose(x.id);
      sw.append(b);
    }
    const a = panel.querySelector('.m-gp__acts') as HTMLElement;
    if (p.current) a.append(button('Fitted', '', () => sfx('maxLevel'), true));
    else if (owned) a.append(button('Apply paint', 'm-btn--amber', () => fit(p.id)));
    else if (p.locked) a.append(button('Story reward', '', () => sfx('denied'), true));
    else if (short) a.append(button('Insufficient funds', '', () => {
      sfx('denied');
      flashMsg(`You need ${fmt(p.price - s.coins)}◈ more`, 'bad');
    }, true));
    else if (!confirming) a.append(button(`Purchase · ${fmt(p.price)}◈`, 'm-btn--amber', () => {
      confirming = true;
      sfx('upgradeSelect');
      render(false);
      (panel.querySelector('.m-gp__acts .m-btn--amber') as HTMLElement | null)?.focus();
    }));
    else {
      a.classList.add('confirm');
      a.append(button(`Confirm · ${fmt(p.price)}◈`, 'm-btn--amber', () => fit(p.id)), button('Cancel', '', () => {
        confirming = false;
        sfx('back');
        render(false);
      }));
    }
  };

  function button(label: string, cls: string, run: () => void, dim = false): HTMLButtonElement {
    const b = el('button', `m-btn ${cls}`, esc(label));
    b.type = 'button';
    if (dim) b.setAttribute('aria-disabled', 'true');
    if (dim) b.style.opacity = '0.55';
    b.onclick = run;
    return b;
  }

  const flashMsg = (text: string, kind: typeof msg.kind) => {
    const m = panel.querySelector('.m-gp__msg') as HTMLElement | null;
    if (!m) return;
    m.textContent = text;
    m.className = `m-gp__msg ${kind}`;
  };

  const celebrate = (text: string) => {
    msg = { text, kind: 'good' };
    const w = wallet;
    w.classList.remove('spent');
    void w.offsetWidth;
    w.classList.add('spent');
    d.stage.punch();
  };

  const buy = (k: UpKey) => {
    if (busy) return;
    busy = true;
    const u0 = { ...d.upgrades() };
    const ok = d.onUpgrade(k);
    confirming = false;
    if (ok) {
      sfx('purchase');
      before = u0;
      celebrate(`Upgraded to level ${d.upgrades()[k]}`);
    } else {
      sfx('denied');
      msg = { text: 'Could not upgrade', kind: 'bad' };
    }
    render(false);
    if (ok) panel.querySelector('.m-gp__done')?.classList.add('go');
    busy = false;
    msg = { text: '', kind: '' };
  };

  const fit = (id: string) => {
    if (busy) return;
    busy = true;
    const s = d.state();
    const was = s.paints.find((p) => p.id === id);
    const ok = d.onPaint(id);
    confirming = false;
    if (ok) {
      sfx(was?.owned ? 'confirm' : 'purchase');
      if (!was?.owned) celebrate('Purchased and fitted');
      else msg = { text: 'Paint fitted', kind: 'good' };
    } else {
      sfx('denied');
      msg = { text: 'Could not buy this paint', kind: 'bad' };
    }
    render(false);
    if (ok && !was?.owned) panel.querySelector('.m-gp__done')?.classList.add('go');
    busy = false;
    msg = { text: '', kind: '' };
  };

  const choose = (id: string) => {
    if (id === swatch) return;
    swatch = id;
    confirming = false;
    sfx('colorSelect');
    d.preview(id);
    render(false);
    (panel.querySelector(`.m-sw[data-id="${id}"]`) as HTMLElement | null)?.focus({ preventScroll: true });
  };

  const render = (swap = true) => {
    renderSide();
    const c = CATS.find((x) => x.id === cat)!;
    if (c.key) upgradePanel(c);
    else paintPanel();
    if (swap) {
      panel.classList.remove('swap');
      void panel.offsetWidth;
      panel.classList.add('swap');
    }
  };

  const fitted = () => d.state().paints.find((p) => p.current)?.id ?? 'crimson';
  const pick = (c: Cat) => {
    // The chosen category again (a click, or A on a controller): on to its main button.
    if (c === cat) {
      (panel.querySelector('.m-gp__acts .m-btn') as HTMLElement | null)?.focus({ preventScroll: true });
      return;
    }
    // Leaving the paint shop puts the fitted paint back on.
    if (cat === 'paint' && swatch !== fitted()) {
      swatch = fitted();
      d.preview(swatch);
    }
    cat = c;
    confirming = false;
    sfx('tab');
    d.stage.setView(c);
    render();
  };

  let closed = false;
  const close = () => {
    // Closing fades to black first: a second click meanwhile must not close it twice.
    if (closed) return;
    closed = true;
    if (swatch !== fitted()) d.preview(fitted());
    sfx('garageExit');
    d.onClose();
  };
  back.onclick = close;

  // Turn and zoom the buggy with the mouse (or a finger).
  let drag: { x: number; y: number } | null = null;
  hit.addEventListener('pointerdown', (e) => {
    hit.setPointerCapture(e.pointerId);
    drag = { x: e.clientX, y: e.clientY };
  });
  hit.addEventListener('pointermove', (e) => {
    if (!drag) return;
    d.stage.drag(e.clientX - drag.x, e.clientY - drag.y);
    drag = { x: e.clientX, y: e.clientY };
  });
  const up = () => (drag = null);
  hit.addEventListener('pointerup', up);
  hit.addEventListener('pointercancel', up);
  ov.addEventListener('wheel', (e) => {
    e.preventDefault();
    d.stage.zoomBy(e.deltaY > 0 ? 1.08 : 1 / 1.08);
  }, { passive: false });

  d.stage.setView(cat);
  render();
  catBtns[0].focus({ preventScroll: true });

  host.keyHandler = (e) => {
    if (e.repeat && !(isUp(e) || isDown(e) || isLeft(e) || isRight(e))) return;
    const f = document.activeElement as HTMLElement | null;
    if (isBack(e)) {
      e.preventDefault();
      if (confirming) {
        confirming = false;
        sfx('back');
        render(false);
      } else close();
    } else if (isUp(e) || isDown(e)) {
      e.preventDefault();
      const i = CATS.findIndex((c) => c.id === cat);
      const n = CATS[(i + (isUp(e) ? -1 : 1) + CATS.length) % CATS.length];
      pick(n.id);
      catBtns[CATS.indexOf(n)].focus({ preventScroll: true });
    } else if ((isLeft(e) || isRight(e)) && cat === 'paint') {
      e.preventDefault();
      const s = d.state();
      const i = s.paints.findIndex((p) => p.id === swatch);
      choose(s.paints[(i + (isLeft(e) ? -1 : 1) + s.paints.length) % s.paints.length].id);
    } else if (e.code === 'Enter' || e.code === 'NumpadEnter' || isPress(e) || e.code === 'Space') {
      // Enter / E: the panel's main button (unless a button of the panel is focused: it presses itself).
      if (f && panel.contains(f) && f.tagName === 'BUTTON' && !f.classList.contains('m-sw')) return;
      e.preventDefault();
      (panel.querySelector('.m-gp__acts .m-btn') as HTMLElement | null)?.click();
    }
  };
}
