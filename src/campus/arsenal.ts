// The player's weapons and the weapon wheel.
//
// The catalogue: empty hands, the T-scale, six melee weapons, the pistol, the rifle and the stick grenade.
// Every one but the T-scale is a Poly Haven model (CC0) built by scripts/build-weapons.mjs into
// public/assets/models/weapons/<id>.glb, with a side-on icon <id>.png for the wheel.
//
// The weapon wheel (in the manner of the big open-world games, in Campus Quest's own gold): eight category segments
// round a hub. Hold Tab (LB on a pad, on foot) and the world slows to a quarter behind a dark, blurred veil; move the
// mouse (or the right stick) toward a segment to pick its category; the mouse wheel steps through the weapons inside
// it (melee holds eight); let go to take it in hand. Escape or right-click closes it with nothing changed. The hub
// shows the weapon, its category, the rounds in it and in reserve and its magazine size. Number keys 1-8 take a
// category straight away (again to step through it). Categories the game has nothing in (SMG, assault rifle,
// heavy, shotgun) stay on the wheel, empty. Only weapons the player has are offered. On a touch screen the Weapons
// button opens it, a tap on a segment takes its weapon, and the hub's arrows step through a category.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { assetUrl } from '../render/textures.ts';
import { TSCALE_SPEC, type MeleeSpec } from './tscale.ts';

export type WeaponId = 'unarmed' | 'tscale' | 'bat' | 'crowbar' | 'machete' | 'hatchet' | 'katana' | 'sledgehammer' | 'pistol' | 'rifle' | 'grenade';
export type WeaponKind = 'none' | 'melee' | 'gun' | 'throw';
export type Category = 'melee' | 'pistol' | 'smg' | 'rifle' | 'sniper' | 'heavy' | 'throw' | 'shotgun';

/** The wheel's segments, clockwise from the top (number keys 1-8 in this order). */
export const CATEGORIES: { id: Category; name: string }[] = [
  { id: 'melee', name: 'Melee' }, { id: 'pistol', name: 'Pistol' }, { id: 'smg', name: 'SMG' }, { id: 'rifle', name: 'Assault Rifle' },
  { id: 'sniper', name: 'Sniper' }, { id: 'heavy', name: 'Heavy' }, { id: 'throw', name: 'Throwable' }, { id: 'shotgun', name: 'Shotgun' },
];

export interface WeaponEntry {
  id: WeaponId;
  name: string;
  kind: WeaponKind;
  category: Category;
  /** One line under the name in the middle of the wheel. */
  line: string;
  melee?: MeleeSpec;
  /** Turn about the handle (rad), so the edge leads the swing. */
  roll?: number;
}

const melee = (id: string, reach: number, pace: number, bonus: number, mass: number, edge: boolean, trail: string, twoHanded?: number): MeleeSpec => ({ id, reach, pace, bonus, mass, edge, trail, twoHanded });

/** Clockwise from the top of the wheel. */
export const WEAPONS: WeaponEntry[] = [
  { id: 'unarmed', name: 'Unarmed', kind: 'none', category: 'melee', line: 'Hands free' },
  { id: 'tscale', name: 'T-Scale', kind: 'melee', category: 'melee', line: 'Every engineer\'s first weapon', melee: TSCALE_SPEC },
  { id: 'bat', name: 'Baseball Bat', kind: 'melee', category: 'melee', line: 'Heavy swings, long reach', melee: melee('bat', 0.74, 1.05, 0, 1.3, false, '#f3e6cf') },
  { id: 'crowbar', name: 'Crowbar', kind: 'melee', category: 'melee', line: 'Short, hard and quick', melee: melee('crowbar', 0.42, 0.92, 0, 1.15, false, '#d8dde4') },
  { id: 'machete', name: 'Machete', kind: 'melee', category: 'melee', line: 'Fast, light slashes', melee: melee('machete', 0.58, 0.86, 0, 0.9, true, '#f2f6ff'), roll: Math.PI },
  { id: 'hatchet', name: 'Hatchet', kind: 'melee', category: 'melee', line: 'Close in, chopping blows', melee: melee('hatchet', 0.22, 0.88, 0, 1.0, true, '#f2f6ff') },
  { id: 'katana', name: 'Katana', kind: 'melee', category: 'melee', line: 'Two hands, quickest blade', melee: melee('katana', 0.72, 0.8, 0, 0.95, true, '#ffffff', -0.13), roll: Math.PI },
  { id: 'sledgehammer', name: 'Sledgehammer', kind: 'melee', category: 'melee', line: 'Slow, but every hit floors them', melee: melee('sledgehammer', 0.82, 1.38, 1, 1.9, false, '#ffe2a8', 0.3) },
  { id: 'pistol', name: 'Service Pistol', kind: 'gun', category: 'pistol', line: '9 mm, eight rounds' },
  { id: 'rifle', name: 'Bolt-Action Rifle', kind: 'gun', category: 'sniper', line: '7.62, scoped, five rounds' },
  { id: 'grenade', name: 'Stick Grenade', kind: 'throw', category: 'throw', line: 'Cook, throw, take cover' },
];

export const weaponById = (id: WeaponId): WeaponEntry => WEAPONS.find((w) => w.id === id)!;

// ---------------------------------------------------------------- models

const loader = new GLTFLoader();
const models = new Map<WeaponId, Promise<THREE.Group>>();

/**
 * One weapon's model (loaded once; the result is shared, so each call site clones it if it needs two).
 * The loose cartridge in a gun's file (`bullet`) is hidden: the game draws spent cases with it.
 */
export function weaponModel(id: WeaponId): Promise<THREE.Group> {
  let p = models.get(id);
  if (!p) {
    p = loader.loadAsync(assetUrl(`models/weapons/${id}.glb`)).then((g) => {
      const root = g.scene;
      root.name = `weapon-${id}`;
      root.traverse((o) => {
        if ((o as THREE.Mesh).isMesh) {
          o.castShadow = true;
          o.receiveShadow = false;
        }
      });
      const bullet = root.getObjectByName('bullet');
      if (bullet) bullet.visible = false;
      const roll = weaponById(id).roll;
      if (roll) root.rotation.z = roll;
      return root;
    });
    models.set(id, p);
  }
  return p;
}

// ---------------------------------------------------------------- the wheel

/** What the hub says about a weapon's ammunition (none: a melee weapon or empty hands). */
export interface WheelAmmo {
  /** Rounds in it (grenades: carried). */
  mag: number;
  /** Magazine capacity (grenades: most carried). */
  magSize: number;
  /** Rounds in reserve (null: no reserve, as with grenades). */
  reserve: number | null;
}

/** Below this much mouse travel (px) the pick stays where it was. */
const DEADZONE = 22;
/** The pointer's travel is held within this radius (px), so turning back toward another segment is quick. */
const REACH = 110;
/** Geometry (SVG units): the ring's inner and outer radii, the gap between segments (rad). */
const R0 = 128;
const R1 = 282;
const GAP = 0.034;
const SVG = 'http://www.w3.org/2000/svg';

/** An empty hand: an open palm (line art). */
const PALM_ICON = '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M17 26V12a2.6 2.6 0 0 1 5.2 0v11M22.2 22V8.6a2.6 2.6 0 0 1 5.2 0V22M27.4 22V10.6a2.6 2.6 0 0 1 5.2 0V24M32.6 24v-8a2.6 2.6 0 0 1 5.2 0v13.5c0 7-5 12.5-12 12.5h-2c-4.6 0-7.4-2.2-9.6-5.8L9 29.4a2.7 2.7 0 0 1 4.3-3.2L17 31"/></svg>';

/** A weapon's picture: its rendered model, the T-scale drawn, or the open palm. */
function weaponIcon(w: WeaponEntry): HTMLElement {
  const el = document.createElement('div');
  el.className = 'cq-ww-icon';
  if (w.kind === 'none') el.innerHTML = PALM_ICON;
  else if (w.id === 'tscale') el.innerHTML = '<span class="cq-ww-tbar"></span>';
  else {
    const img = document.createElement('img');
    img.src = assetUrl(`models/weapons/${w.id}.png`);
    img.alt = '';
    img.draggable = false;
    el.appendChild(img);
  }
  return el;
}

interface Segment {
  cat: (typeof CATEGORIES)[number];
  g: SVGGElement;
  content: HTMLDivElement;
  iconBox: HTMLDivElement;
  pips: HTMLDivElement;
  /** Weapons the player has in it, in catalogue order. */
  list: WeaponEntry[];
  /** The one shown (the last taken from it). */
  pick: number;
}

export class WeaponWheel {
  readonly el: HTMLDivElement;
  private segs: Segment[] = [];
  private hub: { box: HTMLDivElement; icon: HTMLDivElement; name: HTMLDivElement; cat: HTMLDivElement; ammo: HTMLDivElement; line: HTMLDivElement; prev: HTMLButtonElement; next: HTMLButtonElement; hint: HTMLDivElement };
  private v = { x: 0, y: 0 };
  private active = 0;
  private visible = false;
  private owned = new Set<WeaponId>(WEAPONS.map((w) => w.id));
  /** Rounds for the hub (the host's guns and grenades). */
  info: ((id: WeaponId) => WheelAmmo | null) | null = null;
  /** A tap on a segment (touch): the host takes it at once. */
  onTap: ((id: WeaponId) => void) | null = null;
  /** The highlight moved (a click for the host to play). */
  onTick: (() => void) | null = null;

  constructor(parent: HTMLElement, touch = false) {
    const el = document.createElement('div');
    el.className = 'cq-ww';
    if (touch) el.classList.add('touch');
    el.innerHTML = '<div class="cq-ww-veil"></div>';
    const dial = document.createElement('div');
    dial.className = 'cq-ww-dial';
    el.appendChild(dial);
    const svg = document.createElementNS(SVG, 'svg');
    svg.setAttribute('viewBox', '-300 -300 600 600');
    svg.classList.add('cq-ww-ring');
    svg.innerHTML = `<defs>
      <radialGradient id="cq-ww-glass" cx="0" cy="0" r="${R1}" gradientUnits="userSpaceOnUse">
        <stop offset="${R0 / R1}" stop-color="#0b1220" stop-opacity="0.82"/><stop offset="1" stop-color="#162238" stop-opacity="0.74"/></radialGradient>
      <radialGradient id="cq-ww-hot" cx="0" cy="0" r="${R1}" gradientUnits="userSpaceOnUse">
        <stop offset="${R0 / R1}" stop-color="#f2d27a" stop-opacity="0.08"/><stop offset="1" stop-color="#f2d27a" stop-opacity="0.42"/></radialGradient>
      <filter id="cq-ww-glow" x="-20%" y="-20%" width="140%" height="140%"><feGaussianBlur stdDeviation="5"/></filter>
    </defs>
    <circle r="${R1 + 9}" class="cq-ww-bezel"/><circle r="${R0 - 9}" class="cq-ww-bezel inner"/>`;
    const n = CATEGORIES.length;
    const pt = (a: number, r: number) => `${(Math.sin(a) * r).toFixed(2)} ${(-Math.cos(a) * r).toFixed(2)}`;
    CATEGORIES.forEach((cat, i) => {
      const a0 = ((i - 0.5) / n) * Math.PI * 2 + GAP;
      const a1 = ((i + 0.5) / n) * Math.PI * 2 - GAP;
      const g = document.createElementNS(SVG, 'g');
      g.classList.add('cq-ww-seg');
      const d = `M ${pt(a0, R0)} L ${pt(a0, R1)} A ${R1} ${R1} 0 0 1 ${pt(a1, R1)} L ${pt(a1, R0)} A ${R0} ${R0} 0 0 0 ${pt(a0, R0)} Z`;
      g.innerHTML = `<path class="fill" d="${d}"/><path class="hot" d="${d}"/>
        <path class="edge glow" d="M ${pt(a0 + 0.01, R1 + 1)} A ${R1 + 1} ${R1 + 1} 0 0 1 ${pt(a1 - 0.01, R1 + 1)}" filter="url(#cq-ww-glow)"/>
        <path class="edge" d="M ${pt(a0 + 0.01, R1 + 1)} A ${R1 + 1} ${R1 + 1} 0 0 1 ${pt(a1 - 0.01, R1 + 1)}"/>`;
      g.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        this.focus(i);
        const w = this.current();
        if (w) this.onTap?.(w.id);
      });
      svg.appendChild(g);
      // The segment's label, picture and pips (HTML over the SVG, so the PNGs stay crisp).
      const a = (i / n) * Math.PI * 2;
      const rr = (R0 + R1) / 2 + 4;
      const content = document.createElement('div');
      content.className = 'cq-ww-content';
      content.style.left = `${50 + (Math.sin(a) * rr * 100) / 600}%`;
      content.style.top = `${50 - (Math.cos(a) * rr * 100) / 600}%`;
      const label = document.createElement('div');
      label.className = 'cq-ww-label';
      label.textContent = cat.name;
      const iconBox = document.createElement('div');
      iconBox.className = 'cq-ww-iconbox';
      const pips = document.createElement('div');
      pips.className = 'cq-ww-pips';
      content.append(label, iconBox, pips);
      dial.appendChild(content);
      this.segs.push({ cat, g, content, iconBox, pips, list: [], pick: 0 });
    });
    dial.prepend(svg);
    // The hub.
    const box = document.createElement('div');
    box.className = 'cq-ww-hub';
    box.innerHTML = '<div class="cq-ww-hub-icon"></div><div class="cq-ww-hub-cat"></div><div class="cq-ww-hub-name"></div><div class="cq-ww-hub-ammo"></div><div class="cq-ww-hub-line"></div><div class="cq-ww-hub-hint"></div>';
    const prev = document.createElement('button');
    prev.className = 'cq-ww-step prev';
    prev.setAttribute('aria-label', 'Previous weapon in this category');
    prev.innerHTML = '&#8249;';
    const next = document.createElement('button');
    next.className = 'cq-ww-step next';
    next.setAttribute('aria-label', 'Next weapon in this category');
    next.innerHTML = '&#8250;';
    prev.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.cycle(-1);
    });
    next.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      e.stopPropagation();
      this.cycle(1);
    });
    box.append(prev, next);
    dial.appendChild(box);
    const q = <T extends Element>(c: string) => box.querySelector(c) as T;
    this.hub = { box, icon: q('.cq-ww-hub-icon'), cat: q('.cq-ww-hub-cat'), name: q('.cq-ww-hub-name'), ammo: q('.cq-ww-hub-ammo'), line: q('.cq-ww-hub-line'), prev, next, hint: q('.cq-ww-hub-hint') };
    this.hub.hint.textContent = touch ? 'Tap a segment to equip' : 'Scroll to switch  ·  Release to equip  ·  Esc to cancel';
    // The hint sits at the foot of the screen, clear of the ring.
    el.appendChild(this.hub.hint);
    parent.appendChild(el);
    this.el = el;
    this.refresh();
  }

  get open(): boolean {
    return this.visible;
  }

  /** The weapons the player has (the rest are not offered; a category with none stays empty). */
  setOwned(ids: WeaponId[]): void {
    this.owned = new Set(ids);
    this.refresh();
  }

  /** Each segment's weapons and the one shown, kept on the last one taken from it. */
  private refresh(): void {
    for (const s of this.segs) {
      const before = s.list[s.pick]?.id;
      s.list = WEAPONS.filter((w) => w.category === s.cat.id && this.owned.has(w.id));
      s.pick = Math.max(0, s.list.findIndex((w) => w.id === before));
      s.g.classList.toggle('empty', !s.list.length);
      s.content.classList.toggle('empty', !s.list.length);
      this.drawSegment(s);
    }
  }

  private drawSegment(s: Segment): void {
    const w = s.list[s.pick];
    s.iconBox.replaceChildren(w ? weaponIcon(w) : Object.assign(document.createElement('div'), { className: 'cq-ww-none', textContent: 'None' }));
    s.pips.replaceChildren(...(s.list.length > 1 ? s.list.map((_, k) => Object.assign(document.createElement('span'), { className: k === s.pick ? 'on' : '' })) : []));
  }

  private peekTimer = 0;

  /**
   * A glimpse of the wheel without opening it (the mouse wheel or a number key changed the weapon): shown for a
   * moment, the weapon now in hand highlighted, nothing to steer and the world not slowed.
   */
  peek(id: WeaponId): void {
    if (this.visible) return;
    this.refresh();
    const w = weaponById(id);
    const i = CATEGORIES.findIndex((c) => c.id === w.category);
    const s = this.segs[i];
    const k = s.list.findIndex((x) => x.id === id);
    if (k >= 0) s.pick = k;
    this.drawSegment(s);
    this.focus(i, true);
    this.el.classList.add('open', 'peek');
    clearTimeout(this.peekTimer);
    this.peekTimer = window.setTimeout(() => {
      if (!this.visible) this.el.classList.remove('open');
      this.el.classList.remove('peek');
    }, 1500);
  }

  /** Opens on the weapon in hand. */
  show(current: WeaponId): void {
    clearTimeout(this.peekTimer);
    this.el.classList.remove('peek');
    this.refresh();
    const w = weaponById(current);
    const i = CATEGORIES.findIndex((c) => c.id === w.category);
    const s = this.segs[i];
    const k = s.list.findIndex((x) => x.id === current);
    if (k >= 0) s.pick = k;
    this.drawSegment(s);
    this.v = { x: 0, y: 0 };
    this.visible = true;
    this.focus(i, true);
    this.el.classList.add('open');
  }

  /** Closes; the weapon picked (null: the segment picked is empty). */
  hide(): WeaponId | null {
    const w = this.current();
    this.close();
    return w?.id ?? null;
  }

  /** Closes with nothing taken. */
  close(): void {
    this.visible = false;
    this.el.classList.remove('open');
  }

  /** The highlighted segment's weapon. */
  current(): WeaponEntry | null {
    const s = this.segs[this.active];
    return s.list[s.pick] ?? null;
  }

  /** The pointer's (or stick's) movement this frame (px): the segment it points at. */
  steer(dx: number, dy: number): void {
    this.v.x += dx;
    this.v.y += dy;
    const l = Math.hypot(this.v.x, this.v.y);
    if (l > REACH) {
      this.v.x *= REACH / l;
      this.v.y *= REACH / l;
    }
    if (l < DEADZONE) return;
    const n = CATEGORIES.length;
    const a = Math.atan2(this.v.x, -this.v.y);
    this.focus(((Math.round((a / (Math.PI * 2)) * n) % n) + n) % n);
  }

  /** The next (or previous) weapon in the highlighted category. */
  cycle(d: number): void {
    const s = this.segs[this.active];
    if (s.list.length < 2) return;
    s.pick = (s.pick + d + s.list.length) % s.list.length;
    this.drawSegment(s);
    this.drawHub();
    this.onTick?.();
  }

  /** A category by number (0-7): highlighted, or stepped through if it already is. */
  pickCategory(i: number): void {
    if (i === this.active) this.cycle(1);
    else this.focus(i);
  }

  /**
   * The weapon a number key takes without the wheel: the category's last one, or the next in it when the weapon in
   * hand is already from it. Null for an empty category.
   */
  quickPick(i: number, current: WeaponId): WeaponId | null {
    this.refresh();
    const s = this.segs[i];
    if (!s.list.length) return null;
    if (weaponById(current).category === s.cat.id) s.pick = (s.list.findIndex((w) => w.id === current) + 1) % s.list.length;
    this.drawSegment(s);
    return s.list[s.pick].id;
  }

  private focus(i: number, force = false): void {
    if (i === this.active && !force) return;
    if (i !== this.active) this.onTick?.();
    this.active = i;
    this.segs.forEach((s, k) => {
      s.g.classList.toggle('on', k === i);
      s.content.classList.toggle('on', k === i);
    });
    this.drawHub();
  }

  private drawHub(): void {
    const s = this.segs[this.active];
    const w = s.list[s.pick];
    const h = this.hub;
    h.cat.textContent = s.cat.name;
    h.box.classList.toggle('empty', !w);
    const many = s.list.length > 1;
    h.prev.style.visibility = h.next.style.visibility = many ? 'visible' : 'hidden';
    if (!w) {
      h.icon.replaceChildren();
      h.name.textContent = 'Nothing here';
      h.ammo.replaceChildren();
      h.line.textContent = 'No weapons of this kind yet';
    } else {
      h.icon.replaceChildren(weaponIcon(w));
      h.name.textContent = w.name;
      h.line.textContent = many ? `${w.line}  ·  ${s.pick + 1} of ${s.list.length}` : w.line;
      const ammo = this.info?.(w.id) ?? null;
      if (ammo) {
        const reserve = ammo.reserve === null ? '' : `<span class="res">/ ${ammo.reserve}</span>`;
        h.ammo.innerHTML = `<span class="mag${ammo.mag === 0 ? ' out' : ''}">${ammo.mag}</span>${reserve}<span class="cap">${ammo.reserve === null ? 'Carried' : 'Mag'} ${ammo.magSize}</span>`;
      } else h.ammo.innerHTML = `<span class="cap solo">${w.kind === 'none' ? 'Hands free' : 'Melee'}</span>`;
    }
    // Re-run the hub's change animation.
    h.box.classList.remove('swap');
    void h.box.offsetWidth;
    h.box.classList.add('swap');
  }
}
