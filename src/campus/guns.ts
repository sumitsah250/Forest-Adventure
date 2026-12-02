// Campus Quest's guns: the Poly Haven service pistol and the scoped bolt-action rifle on the forest game's weapon
// system (src/weapons/: aiming, firing, recoil, reloads, the bolt, holsters, spent cases, impacts).
//
//  - Models: public/assets/models/weapons/{pistol,rifle}.glb (scripts/build-weapons.mjs) with the hand, muzzle and
//    stock anchors below, measured on the models; the slide, magazine and bolt move. The cartridge in each file is
//    what spent cases are drawn with.
//  - Sound: recorded takes (public/assets/audio/weapons, all CC0; see its ATTRIBUTION.md): a Walther PPQ and a
//    Mosin-Nagant for the shots, then the bolt, the magazine, the slide, casings landing, impacts by surface and
//    ricochets. Until they have loaded (or if one fails) the synthesised sounds stand in.
//  - What a shot can hit: the world (buildings count as stone and brick, not timber), the people about (head, body
//    and legs) and MITRA's drones. The host decides what happens to them (main.ts).
//  - The HUD: a crosshair that opens with the spread, a hit marker, the rounds left, and the scope.

import * as THREE from 'three';
import { Combat, rayCapsule, raySphere, type CombatGround, type Hittable, type ShotHit } from '../weapons/combat.ts';
import { Effects } from '../weapons/effects.ts';
import { WeaponSystem, type WeaponHudState } from '../weapons/weaponSystem.ts';
import type { WeaponDef } from '../weapons/defs.ts';
import type { HandAnchor, WeaponModel } from '../weapons/models.ts';
import type { AudioEngine } from '../audio/audio.ts';
import type { Player } from '../player/player.ts';
import type { PhysicsWorld } from '../physics/physics.ts';
import type { Input } from '../core/input.ts';
import type { Person } from '../character/person.ts';
import { assetUrl } from '../render/textures.ts';
import { weaponModel } from './arsenal.ts';

export type GunId = 'service' | 'mosin';
/** The wheel's slice for each gun. */
export const WHEEL_GUN = { pistol: 'service', rifle: 'mosin' } as const satisfies Record<string, GunId>;

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);

/** The firing hand round a grip (as src/weapons/models.ts): palm at (z, y), the grip raked back by `rake`. */
function gripHand(z: number, y: number, rake: number): HandAnchor {
  return { pos: V(-0.004, y, z), dir: V(0, -Math.sin(0.25 + rake * 0.5), Math.cos(0.25 + rake * 0.5)).normalize(), thumb: V(0.15, 1, 0.2).normalize() };
}

/** Where the hands, the muzzle and the stock are on each model (its frame: +Z to the muzzle, +Y up, right side -X). */
const ANCHORS: Record<GunId, Omit<WeaponModel, 'id' | 'root' | 'parts'>> = {
  service: {
    grip: gripHand(-0.012, -0.012, 0.3),
    fore: { pos: V(0.02, -0.026, -0.002), dir: V(-0.85, -0.3, 0.42).normalize(), thumb: V(0.2, 0.8, 0.6).normalize() },
    muzzle: V(0, 0.064, 0.176), butt: null, ejection: V(-0.012, 0.074, 0.055), magWell: V(0, -0.056, -0.018), length: 0.23,
  },
  mosin: {
    grip: gripHand(-0.35, -0.045, 0.55),
    fore: { pos: V(0.004, 0.012, 0.1), dir: V(-0.6, 0.15, 0.78).normalize(), thumb: V(0.35, 0.75, 0.55).normalize() },
    muzzle: V(0, 0.066, 0.598), butt: V(0, -0.07, -0.63), ejection: V(-0.02, 0.07, -0.2), magWell: V(0, 0.07, -0.19), length: 1.23,
  },
};

// ---------------------------------------------------------------- recorded sound

const W = (f: string) => assetUrl(`audio/weapons/${f}`);
const PISTOL_RELOAD = W('reload_pistol/a_generic_9mm_pistol_being_reloaded_once_really__fs854499.mp3');
const BOLT = W('reload_sniper/mosin_nagant_bolt_fast_fs267895.mp3');
const BRASS = W('shell_casing/brass_bullet_shell_casing_drop_onto_concrete_mul_fs210102.mp3');
const CONCRETE = W('impact_concrete/hard_impact_on_concrete_fs683774.mp3');
const GROUND = W('impact_bullet/bullet_impact_ground_subsonic_sfx_fs789388.mp3');
const AXE = W('impact_wood/wood_impact_axe_chop_real_int_echo_fs454381.mp3');
const METAL = [
  { url: W('impact_bullet/heavybulletping_fs351371.mp3'), dur: 0.35 },
  { url: W('impact_metal/metal_hit_fs410364.mp3'), dur: 0.2 },
  { url: W('impact_metal/hit_metallic_01_fs406562.mp3'), dur: 0.15 },
  { url: W('impact_bullet/bullet_hits_the_car_fs399550.mp3'), start: 0.08, dur: 1.4 },
];
const STONE = [{ url: CONCRETE, start: 1.15, dur: 0.9 }, { url: CONCRETE, start: 4.75, dur: 0.9 }, { url: GROUND, dur: 0.7 }];
const DIRT = [{ url: W('impact_dirt/single_rock_hit_dirt_2_fs319229.mp3'), start: 0.3, dur: 0.5 }, { url: GROUND, dur: 0.7 }, { url: W('impact_dirt/sticks_in_dirt_2_fs319214.mp3'), start: 0.25, dur: 0.5 }];

/** Each set: files, or regions of them (start and length, s), measured on the recordings. */
const SAMPLES: Record<string, { url: string; start?: number; dur?: number }[]> = {
  'shot:service': [1, 2, 3].map((i) => ({ url: W(`gunshot/pistol_ppq_9mm_near_${i}.wav`) })),
  'shot:mosin': [1, 2, 3].map((i) => ({ url: W(`gunshot/sniper_mosin_nagant_near_${i}.wav`) })),
  'mech:boltOpen': [{ url: BOLT, start: 1.1, dur: 0.45 }],
  'mech:boltClose': [{ url: BOLT, start: 1.94, dur: 0.5 }],
  'mech:roundIn': [{ url: W('reload_sniper/fumbling_to_put_sniper_bullets_in_a_box_mag_fs855600.mp3'), start: 2.7, dur: 0.45 }],
  'mech:magOut': [{ url: W('reload_pistol/a_small_pistol_s_magazine_being_removed_fs719243.mp3') }],
  'mech:magIn': [{ url: PISTOL_RELOAD, start: 1.26, dur: 0.5 }],
  'mech:slideRelease': [{ url: PISTOL_RELOAD, start: 2.33, dur: 0.4 }],
  'mech:slideRack': [{ url: W('slide_and_cock/sig_sauer_p229_handgun_slide_rack_fs442560.mp3'), start: 0.88, dur: 0.5 }],
  'mech:draw': [{ url: W('weapon_switch/gun_draw_holster_fs239959.mp3'), start: 0.62, dur: 0.65 }],
  'mech:holster': [{ url: W('weapon_switch/switch_weapon_fs530775.mp3') }],
  casing: [
    { url: W('shell_casing/shell_casing_5_fs347604.mp3'), start: 0.62, dur: 0.3 },
    { url: BRASS, start: 0.03, dur: 0.9 }, { url: BRASS, start: 2.29, dur: 0.9 }, { url: BRASS, start: 4.05, dur: 0.9 }, { url: BRASS, start: 5.4, dur: 0.9 },
  ],
  ricochet: [
    { url: W('ricochet/ricochet_2_fs392975.mp3'), dur: 0.4 },
    { url: W('ricochet/ricochet_4_fs394187.mp3'), start: 0.12, dur: 0.3 },
    { url: W('ricochet/bullet_ricochet_1_3_fs478345.mp3'), dur: 2.5 },
    { url: W('ricochet/bullet_ricochet_fs30932.mp3'), dur: 0.5 },
  ],
  // Tyres shot: the burst, then the air going.
  tyrePop: [{ url: W('tire/tire_puncture_pop_hit_punch_fs243375.mp3'), dur: 0.8 }, { url: W('tire/puncture_fs457442.mp3'), dur: 0.9 }],
  tyreHiss: [{ url: W('tire/air_hiss_fs367125.mp3'), dur: 1.6 }, { url: W('tire/deflating_tyre_fs457443.mp3'), dur: 2.2 }],
  'impact:metal': METAL,
  'impact:steel': METAL,
  'impact:rock': STONE,
  'impact:gravel': STONE,
  'impact:wood': [{ url: W('impact_wood/snd_impactsmallwood01_fs381617.mp3'), start: 0.08, dur: 0.4 }, { url: AXE, start: 0.23, dur: 0.45 }, { url: AXE, start: 3.53, dur: 0.45 }],
  'impact:dirt': DIRT,
  'impact:mud': DIRT,
  // A round into someone: a heavy body thud and the wet hit under it.
  'impact:cloth': [{ url: W('impact_body/body_hit_fs276600.mp3') }, { url: W('impact_body/blood_splat_fs825524.mp3') }, { url: W('impact_bullet/visceralbulletimpacts_fs423301.mp3'), dur: 0.5 }],
};

// ---------------------------------------------------------------- the HUD

class GunHud {
  private el: HTMLDivElement;
  private cross: HTMLDivElement;
  private ticks: HTMLDivElement[] = [];
  private marker: HTMLDivElement;
  private ammo: HTMLDivElement;
  private mag: HTMLSpanElement;
  private reserve: HTMLSpanElement;
  private name: HTMLDivElement;
  private bar: HTMLDivElement;
  private scope: HTMLDivElement;
  private hitT = 0;
  private last = '';

  constructor(parent: HTMLElement) {
    const d = (cls: string, p: HTMLElement) => {
      const e = document.createElement('div');
      e.className = cls;
      p.appendChild(e);
      return e;
    };
    this.el = d('cq-gunhud', parent);
    this.scope = d('cq-scope', this.el);
    this.cross = d('cq-cross', this.el);
    d('cq-cross-dot', this.cross);
    for (let i = 0; i < 4; i += 1) this.ticks.push(d(`cq-cross-tick t${i}`, this.cross));
    this.marker = d('cq-hitmark', this.el);
    this.ammo = d('cq-ammo', this.el);
    this.name = d('cq-ammo-name', this.ammo);
    const row = d('cq-ammo-row', this.ammo);
    this.mag = document.createElement('span');
    this.mag.className = 'cq-ammo-mag';
    this.reserve = document.createElement('span');
    this.reserve.className = 'cq-ammo-res';
    row.append(this.mag, this.reserve);
    this.bar = d('cq-ammo-bar', this.ammo);
  }

  hit(defeated: boolean): void {
    this.hitT = 1;
    this.marker.classList.toggle('kill', defeated);
  }

  update(dt: number, s: WeaponHudState | null, shown: boolean): void {
    const on = shown && !!s && s.phase !== 'holstered';
    this.el.classList.toggle('on', on);
    this.hitT = Math.max(0, this.hitT - dt * 4);
    this.marker.style.opacity = String(this.hitT);
    if (!on || !s) return;
    const key = `${s.name}|${s.mag}|${s.reserve}|${s.reloading === null ? '' : s.reloading.toFixed(2)}|${s.crosshair}|${s.scoped}`;
    const gap = Math.min(90, 6 + s.spreadPx);
    this.ticks.forEach((t, i) => (t.style.transform = `rotate(${i * 90}deg) translateY(${-gap}px)`));
    if (key === this.last) return;
    this.last = key;
    this.name.textContent = s.name;
    this.mag.textContent = String(s.mag);
    this.reserve.textContent = ` / ${s.reserve}`;
    this.mag.classList.toggle('low', s.mag <= Math.max(1, Math.floor(s.magSize / 4)));
    this.bar.style.transform = `scaleX(${s.reloading ?? 0})`;
    this.bar.style.opacity = s.reloading === null ? '0' : '1';
    this.cross.dataset.state = s.crosshair;
    this.cross.style.display = s.scoped ? 'none' : '';
    this.scope.classList.toggle('on', s.scoped);
  }
}

// ---------------------------------------------------------------- the guns

export class CampusGuns {
  readonly combat: Combat;
  readonly effects: Effects;
  readonly weapons: WeaponSystem;
  /** The gun picked on the wheel (null: something else is in hand). */
  selected: GunId | null = null;
  private player: Player;
  private audio: AudioEngine;
  private camera: THREE.PerspectiveCamera;
  private hud: GunHud;
  private models = new Map<GunId, WeaponModel>();
  private casings = new Map<GunId, { geo: THREE.BufferGeometry; mat: THREE.Material }>();
  private sounds: Promise<void> | null = null;

  constructor(player: Player, physics: PhysicsWorld, ground: CombatGround, audio: AudioEngine, camera: THREE.PerspectiveCamera, uiRoot: HTMLElement) {
    this.player = player;
    this.audio = audio;
    this.camera = camera;
    this.combat = new Combat(physics, ground);
    this.combat.defaultSurface = 'rock';
    this.effects = new Effects(ground);
    this.weapons = new WeaponSystem(player, this.combat, this.effects, audio, camera);
    // The weapon system takes the hands when it is made; they are the T-scale's until a gun is out.
    player.hands = null;
    this.weapons.ownSelection = false;
    this.weapons.modelFactory = (id) => {
      const m = this.models.get(id as GunId);
      if (!m) throw new Error(`gun ${id} not loaded`);
      return m;
    };
    this.effects.onCasingLand = (p) => audio.playSample('casing', p, { gain: 0.35, ref: 1.5, rolloff: 1.6 });
    this.weapons.onHit = (_hit, defeated) => this.hud.hit(defeated);
    this.hud = new GunHud(uiRoot);
  }

  /** The gun is out (in hand, drawing or aiming). */
  get drawn(): boolean {
    return !!this.selected && this.weapons.phase !== 'holstered';
  }

  /** Loads a gun's model (and, the first time, the recorded sounds, in the background). */
  async prepare(id: GunId): Promise<void> {
    this.sounds ??= Promise.all(Object.entries(SAMPLES).map(([n, takes]) => this.audio.loadSamples(n, takes).catch((e) => console.warn('gun sound', n, e)))).then(() => undefined);
    if (this.models.has(id)) return;
    const g = await weaponModel(id === 'service' ? 'pistol' : 'rifle');
    const root = new THREE.Group();
    root.name = `gun-${id}`;
    root.add(g);
    const part = (n: string) => g.getObjectByName(n) ?? undefined;
    this.models.set(id, { id, root, parts: { slide: part('slide'), mag: part('mag'), bolt: part('bolt') }, ...ANCHORS[id] });
    // The cartridge, centred and laid along +Z, for the spent cases.
    let round: THREE.Mesh | null = null;
    part('bullet')?.traverse((o) => {
      if ((o as THREE.Mesh).isMesh && !round) round = o as THREE.Mesh;
    });
    if (round) {
      const r = round as THREE.Mesh;
      const geo = r.geometry.clone();
      geo.computeBoundingBox();
      const size = geo.boundingBox!.getSize(new THREE.Vector3());
      geo.translate(...geo.boundingBox!.getCenter(new THREE.Vector3()).negate().toArray());
      if (size.y > size.z && size.y > size.x) geo.rotateX(Math.PI / 2);
      else if (size.x > size.z) geo.rotateY(Math.PI / 2);
      this.casings.set(id, { geo, mat: r.material as THREE.Material });
    }
  }

  /** Takes a gun in hand (prepared first), or puts the gun away at once (null: a melee weapon or empty hands). */
  equip(id: GunId | null): void {
    const w = this.weapons;
    if (!id) {
      if (this.selected) w.forceHolster();
      this.selected = null;
      if (this.player.hands === w.holdHands) this.player.hands = null;
      this.player.aim = 0;
      this.player.strafe = false;
      return;
    }
    if (!w.has(id)) w.give(id, { silent: true });
    const c = this.casings.get(id);
    if (c) this.effects.setCasingModel(c.geo, c.mat, id === 'service' ? 0.75 : 1.25);
    this.selected = id;
    w.select(id);
    this.player.hands = w.holdHands;
  }

  /** Puts the gun away (H) or brings it back out. */
  toggleHolster(): void {
    if (!this.selected) return;
    if (this.weapons.phase === 'holstered') this.weapons.select(this.selected);
    else this.weapons.holster();
  }

  /**
   * Once a frame before the physics steps. `active`: in play on foot (no message, cutscene or wheel). Only the gun
   * picked shows on the body (the pistol on the thigh, the rifle across the back).
   */
  update(dt: number, input: Input, active: boolean, onFoot: boolean): void {
    const w = this.weapons;
    if (!onFoot && w.phase !== 'holstered') w.forceHolster();
    if (this.selected && onFoot) {
      this.player.hands = w.holdHands;
      w.update(dt, input, active);
    } else if (w.current) w.update(dt, input, false);
    for (const [id, o] of w.owned) o.model.root.visible = id === this.selected && onFoot;
    this.combat.update(dt);
  }

  /** After the player is posed and the camera placed: effects, and the HUD. */
  afterFrame(dt: number, hudShown: boolean): void {
    this.effects.update(dt, this.camera);
    this.hud.update(dt, this.selected ? this.weapons.hudState() : null, hudShown);
  }

  // ---------------------------------------------------------------- what shots hit

  /** Something else to shoot at (a vehicle's tyre, a motorbike): see sphereTarget. */
  addTarget(h: Hittable): void {
    this.combat.add(h);
  }

  private people = new Map<Person, Hittable>();
  private drones = new Map<object, Hittable>();

  /**
   * Keeps a target for everyone about and every drone up (call once a frame). `onPerson` and `onDrone` are told what
   * was hit, where and by which gun.
   */
  syncTargets(people: readonly Person[], drones: readonly { obj: THREE.Object3D; stun: number }[], onPerson: (p: Person, hit: ShotHit, def: WeaponDef) => void, onDrone: (d: { obj: THREE.Object3D }, hit: ShotHit, def: WeaponDef) => void): void {
    for (const p of people) {
      if (this.people.has(p)) continue;
      const h = personTarget(p, (hit, def) => onPerson(p, hit, def));
      this.people.set(p, h);
      this.combat.add(h);
    }
    const live = new Set<object>(drones);
    for (const [d, h] of this.drones) {
      if (live.has(d)) continue;
      this.combat.remove(h);
      this.drones.delete(d);
    }
    for (const d of drones) {
      let h = this.drones.get(d);
      if (!h) {
        h = droneTarget(d, (hit, def) => onDrone(d, hit, def));
        this.drones.set(d, h);
        this.combat.add(h);
      }
    }
  }
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

/** Someone standing about: the head (a ball), the body and the legs (capsules). Not while they are down. */
function personTarget(p: Person, onHit: (hit: ShotHit, def: WeaponDef) => void): Hittable {
  const center = new THREE.Vector3();
  return {
    id: `person-${p.name || Math.random().toString(36).slice(2)}`,
    get active() {
      return p.rig.root.visible && !p.down;
    },
    get center() {
      const at = p.drawnPos;
      return center.set(at.x, at.y + 0.9, at.z);
    },
    radius: 1.05,
    raycast(o, d, max) {
      const at = p.drawnPos;
      const x = at.x;
      const y = at.y;
      const z = at.z;
      const normal = d.clone().negate();
      let best: { dist: number; part: 'head' | 'body' | 'limb' } | null = null;
      const head = p.head;
      const th = raySphere(o, d, head, 0.12);
      if (th !== null && th <= max) best = { dist: th, part: 'head' };
      const tb = rayCapsule(o, d, _a.set(x, y + 0.98, z), _b.set(x, y + 1.42, z), 0.19);
      if (tb !== null && tb <= max && (!best || tb < best.dist)) best = { dist: tb, part: 'body' };
      const tl = rayCapsule(o, d, _a.set(x, y + 0.1, z), _b.set(x, y + 0.95, z), 0.14);
      if (tl !== null && tl <= max && (!best || tl < best.dist)) best = { dist: tl, part: 'limb' };
      return best ? { ...best, normal, surface: 'cloth' } : null;
    },
    onHit(hit, _damage, def) {
      if (def) onHit(hit, def);
    },
  };
}

/** A drone in the air: a ball round its body, while it flies (a stunned one drops through shots). */
function droneTarget(d: { obj: THREE.Object3D; stun: number }, onHit: (hit: ShotHit, def: WeaponDef) => void): Hittable {
  return {
    id: 'drone',
    get active() {
      return d.obj.visible && d.stun <= 0;
    },
    get center() {
      return d.obj.position;
    },
    radius: 0.6,
    raycast(o, dir, max) {
      const t = raySphere(o, dir, d.obj.position, 0.45);
      return t !== null && t <= max ? { dist: t, part: 'body', normal: dir.clone().negate(), surface: 'metal' } : null;
    },
    onHit(hit, _damage, def) {
      if (def) onHit(hit, def);
    },
  };
}

/**
 * A ball to shoot at, wherever `center` says it is now (a wheel, a motorbike's body), while `active`. `onHit`
 * hears where it was struck.
 */
export function sphereTarget(id: string, center: (out: THREE.Vector3) => THREE.Vector3, r: number, surface: 'metal' | 'cloth', active: () => boolean, onHit: (hit: ShotHit, def: WeaponDef) => void): Hittable {
  const c = new THREE.Vector3();
  return {
    id,
    get active() {
      return active();
    },
    get center() {
      return center(c);
    },
    radius: r + 0.1,
    raycast(o, d, max) {
      const t = raySphere(o, d, center(c), r);
      return t !== null && t <= max ? { dist: t, part: 'body', normal: d.clone().negate(), surface } : null;
    },
    onHit(hit, _damage, def) {
      if (def) onHit(hit, def);
    },
  };
}
