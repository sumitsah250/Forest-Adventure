// The player's weapons and the weapon wheel.
//
// The catalogue: empty hands, the T-scale, six melee weapons, the pistol, the rifle and the stick grenade.
// Every one but the T-scale is a Poly Haven model (CC0) built by scripts/build-weapons.mjs into
// public/assets/models/weapons/<id>.glb, with a side-on icon <id>.png for the wheel.
//
// The wheel (as in the big open-world games): hold Tab (or LB on a pad, on foot) and the world slows; move the
// mouse (or the right stick) toward a slice to pick it; let go to take it in hand. On a touch screen the Weapons
// button opens it and a tap on a slice picks. The mouse wheel steps through the weapons without it.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { assetUrl } from '../render/textures.ts';
import { TSCALE_SPEC, type MeleeSpec } from './tscale.ts';

export type WeaponId = 'unarmed' | 'tscale' | 'bat' | 'crowbar' | 'machete' | 'hatchet' | 'katana' | 'sledgehammer' | 'pistol' | 'rifle' | 'grenade';
export type WeaponKind = 'none' | 'melee' | 'gun' | 'throw';

export interface WeaponEntry {
  id: WeaponId;
  name: string;
  kind: WeaponKind;
  /** One line under the name in the middle of the wheel. */
  line: string;
  melee?: MeleeSpec;
  /** Turn about the handle (rad), so the edge leads the swing. */
  roll?: number;
}

const melee = (id: string, reach: number, pace: number, bonus: number, mass: number, edge: boolean, trail: string, twoHanded?: number): MeleeSpec => ({ id, reach, pace, bonus, mass, edge, trail, twoHanded });

/** Clockwise from the top of the wheel. */
export const WEAPONS: WeaponEntry[] = [
  { id: 'unarmed', name: 'Unarmed', kind: 'none', line: 'Hands free' },
  { id: 'tscale', name: 'T-Scale', kind: 'melee', line: 'Every engineer\'s first weapon', melee: TSCALE_SPEC },
  { id: 'bat', name: 'Baseball Bat', kind: 'melee', line: 'Heavy swings, long reach', melee: melee('bat', 0.74, 1.05, 0, 1.3, false, '#f3e6cf') },
  { id: 'crowbar', name: 'Crowbar', kind: 'melee', line: 'Short, hard and quick', melee: melee('crowbar', 0.42, 0.92, 0, 1.15, false, '#d8dde4') },
  { id: 'machete', name: 'Machete', kind: 'melee', line: 'Fast, light slashes', melee: melee('machete', 0.58, 0.86, 0, 0.9, true, '#f2f6ff'), roll: Math.PI },
  { id: 'hatchet', name: 'Hatchet', kind: 'melee', line: 'Close in, chopping blows', melee: melee('hatchet', 0.22, 0.88, 0, 1.0, true, '#f2f6ff') },
  { id: 'katana', name: 'Katana', kind: 'melee', line: 'Two hands, quickest blade', melee: melee('katana', 0.72, 0.8, 0, 0.95, true, '#ffffff', -0.13), roll: Math.PI },
  { id: 'sledgehammer', name: 'Sledgehammer', kind: 'melee', line: 'Slow, but every hit floors them', melee: melee('sledgehammer', 0.82, 1.38, 1, 1.9, false, '#ffe2a8', 0.3) },
  { id: 'pistol', name: 'Service Pistol', kind: 'gun', line: '9 mm, eight rounds' },
  { id: 'rifle', name: 'Bolt-Action Rifle', kind: 'gun', line: '7.62, scoped, five rounds' },
  { id: 'grenade', name: 'Stick Grenade', kind: 'throw', line: 'Cook, throw, take cover' },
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

/** Below this much mouse travel (px) the pick stays where it was. */
const DEADZONE = 26;
/** The pointer's travel is held within this radius (px), so turning back toward another slice is quick. */
const REACH = 110;

export class WeaponWheel {
  readonly el: HTMLDivElement;
  private slices: HTMLElement[] = [];
  private nameEl: HTMLDivElement;
  private lineEl: HTMLDivElement;
  private v = { x: 0, y: 0 };
  private pick = 0;
  private visible = false;
  /** Weapons that can't be taken yet (dimmed, skipped). */
  private locked = new Set<WeaponId>();
  /** A tap on a slice (touch): the host takes it at once. */
  onTap: ((id: WeaponId) => void) | null = null;

  constructor(parent: HTMLElement) {
    const el = document.createElement('div');
    el.className = 'cq-wheel';
    const n = WEAPONS.length;
    const R = 230;
    const r0 = 92;
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('viewBox', `${-R - 6} ${-R - 6} ${2 * R + 12} ${2 * R + 12}`);
    svg.classList.add('cq-wheel-ring');
    const pt = (a: number, r: number) => `${(Math.sin(a) * r).toFixed(1)} ${(-Math.cos(a) * r).toFixed(1)}`;
    WEAPONS.forEach((w, i) => {
      const a0 = ((i - 0.5) / n) * Math.PI * 2 + 0.012;
      const a1 = ((i + 0.5) / n) * Math.PI * 2 - 0.012;
      const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
      path.setAttribute('d', `M ${pt(a0, r0)} L ${pt(a0, R)} A ${R} ${R} 0 0 1 ${pt(a1, R)} L ${pt(a1, r0)} A ${r0} ${r0} 0 0 0 ${pt(a0, r0)} Z`);
      path.classList.add('cq-wheel-slice');
      path.dataset.id = w.id;
      path.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        if (this.locked.has(w.id)) return;
        this.select(i);
        this.onTap?.(w.id);
      });
      svg.appendChild(path);
      this.slices.push(path as unknown as HTMLElement);
    });
    el.appendChild(svg);
    // Icons sit in the middle of their slice (HTML over the SVG, so the PNGs stay crisp).
    WEAPONS.forEach((w, i) => {
      const a = (i / n) * Math.PI * 2;
      const rr = (R + r0) / 2;
      const icon = document.createElement('div');
      icon.className = 'cq-wheel-icon';
      icon.dataset.weapon = w.id;
      icon.style.left = `${50 + (Math.sin(a) * rr * 50) / (R + 6)}%`;
      icon.style.top = `${50 - (Math.cos(a) * rr * 50) / (R + 6)}%`;
      if (w.kind === 'none') icon.textContent = '✋';
      else if (w.id !== 'tscale') {
        const img = document.createElement('img');
        img.src = assetUrl(`models/weapons/${w.id}.png`);
        img.alt = w.name;
        img.draggable = false;
        icon.appendChild(img);
      } else icon.innerHTML = '<span class="cq-wheel-tbar"></span>';
      el.appendChild(icon);
    });
    const mid = document.createElement('div');
    mid.className = 'cq-wheel-mid';
    this.nameEl = document.createElement('div');
    this.nameEl.className = 'cq-wheel-name';
    this.lineEl = document.createElement('div');
    this.lineEl.className = 'cq-wheel-line';
    mid.append(this.nameEl, this.lineEl);
    el.appendChild(mid);
    parent.appendChild(el);
    this.el = el;
  }

  get open(): boolean {
    return this.visible;
  }

  setLocked(ids: WeaponId[]): void {
    this.locked = new Set(ids);
    WEAPONS.forEach((w, i) => this.slices[i].classList.toggle('locked', this.locked.has(w.id)));
  }

  show(current: WeaponId): void {
    this.visible = true;
    this.v = { x: 0, y: 0 };
    this.select(Math.max(0, WEAPONS.findIndex((w) => w.id === current)));
    this.el.classList.add('open');
  }

  /** Closes; returns the weapon picked. */
  hide(): WeaponId {
    this.visible = false;
    this.el.classList.remove('open');
    return WEAPONS[this.pick].id;
  }

  /** The pointer's (or stick's) movement this frame (px). */
  steer(dx: number, dy: number): void {
    this.v.x += dx;
    this.v.y += dy;
    const l = Math.hypot(this.v.x, this.v.y);
    if (l > REACH) {
      this.v.x *= REACH / l;
      this.v.y *= REACH / l;
    }
    if (l < DEADZONE) return;
    const n = WEAPONS.length;
    const a = Math.atan2(this.v.x, -this.v.y);
    const i = ((Math.round((a / (Math.PI * 2)) * n) % n) + n) % n;
    if (!this.locked.has(WEAPONS[i].id)) this.select(i);
  }

  private select(i: number): void {
    if (i !== this.pick) this.onTick?.();
    this.pick = i;
    this.slices.forEach((s, k) => s.classList.toggle('on', k === i));
    const w = WEAPONS[i];
    this.nameEl.textContent = w.name;
    this.lineEl.textContent = w.line;
  }

  /** The pick moved to another slice (a click for the host to play). */
  onTick: (() => void) | null = null;
}
