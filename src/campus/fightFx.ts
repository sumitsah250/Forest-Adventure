// What a fist fight looks and sounds like (campus/brawl.ts calls it on each blow's impact frame): recorded punches,
// kicks, blocks, whooshes, grunts, falls and a crowd yelling (Freesound, CC0: public/assets/audio/fight/,
// ATTRIBUTION.md there), and a flash and a puff of dust where a blow lands, dust where a body hits the ground
// (Kenney's Particle Pack, CC0: public/assets/vfx/kenney_particle_pack/).
//
// Cheap by design: a fixed pool of 32 camera-facing sprites (hidden ones cost nothing; a blow shows two to five for
// half a second), and the sound banks load only when the first fight starts.

import * as THREE from 'three';
import type { AudioEngine } from '../audio/audio.ts';
import { assetUrl } from '../render/textures.ts';

const AUDIO = (f: string) => assetUrl(`audio/fight/${f}`);
/** The recorded sets, by name (files per set). Loaded on first use. */
const BANKS: Record<string, string[]> = {
  'fight:punch': ['punch_light/punch_in_the_face_fs390462.mp3', 'punch_light/realistic_punch_fs244513.mp3', 'punch_light/punch_hard_2_fs524956.mp3', 'punch_light/punch_2_fs773738.mp3', 'punch_light/punch_3_fs773739.mp3', 'punch_light/punch_1_2_fs94778.mp3'],
  'fight:heavy': ['punch_heavy/hard_punch_fs380616.mp3', 'punch_heavy/punch_fs517744.mp3', 'punch_heavy/punch_boxing_02_fs348243.mp3', 'punch_heavy/face_body_being_punched_fs464492.mp3', 'punch_heavy/face_being_punched_2_fs464491.mp3', 'punch_heavy/face_punch_fs95735.mp3'],
  'fight:body': ['body_hit/soft_punch_1_6_fs483999.mp3', 'body_hit/hand_smack_1_5_fs484020.mp3', 'body_hit/kick_with_some_body_fs486746.mp3', 'body_hit/heavy_slam_impact_fs879268.mp3'],
  'fight:fall': ['body_fall/body_fall_v_hvy_dirt_fs504626.mp3', 'body_fall/body_fall_02_fs346694.mp3', 'body_fall/body_falling_on_the_ground_1_fs395331.mp3', 'body_fall/body_falling_fs504617.mp3', 'body_fall/bodyfall_fs614064.mp3'],
  'fight:whoosh': ['whoosh/basic_melee_swing_miss_whoosh_fs420668.mp3', 'whoosh/strong_melee_swing_fs420670.mp3', 'whoosh/swosh_01_44_1khz_fs59988.mp3', 'whoosh/fast_simple_chop_5_fs127197.mp3', 'whoosh/whoosh_fs9509.mp3'],
  'fight:block': ['block/punch_kick_being_blocked_fs464498.mp3', 'block/punch_kick_being_blocked_2_fs464499.mp3', 'block/blocking_arm_with_hand_fs321810.mp3', 'block/block_fs131142.mp3'],
  // Pain, by how hard the blow was: a grunt or an "oof" for a jab, a cry for a hook, an uppercut or a kick.
  'fight:painM': ['pain_male/voice_adultmale_paingrunts_09_fs547209.mp3', 'pain_male/oof_original_fs719053.mp3', 'pain_male/male_hurt9_fs413186.mp3', 'pain_male/pain1_fs668352.mp3', 'pain_male/maledeepgrunt2_fs464678.mp3'],
  'fight:painMHeavy': ['pain_male/grunt_2_fs257709.mp3', 'pain_male/male_grunting_in_pain_fs464486.mp3', 'pain_male/pain2_fs668351.mp3', 'pain_male/male_pain_hurt_yell_sound_fs885952.mp3'],
  'fight:painF': ['pain_female/ouch_fs547344.mp3', 'pain_female/cute_impact_fs344033.mp3'],
  'fight:painFHeavy': ['pain_female/female_hurt_fs203976.mp3', 'pain_female/woman_getting_pain_fs796094.mp3', 'pain_female/zisa_pain_shout_short_impact_6_fs520275.mp3'],
  // Clothes moving with a swing or a blow, and a breath out behind a heavy one.
  'fight:cloth': ['cloth/jacket_cloth_rustle_9_fs494797.mp3', 'cloth/clothes_rustling_movement_13_22_fs493505.mp3', 'cloth/cloth_flip_fs370325.mp3', 'cloth/denim_and_cloth_step_foley_16_fs778518.mp3'],
  'fight:breath': ['breath/breathe_1_fs389613.mp3', 'breath/exhale5_fs512620.mp3', 'breath/nostril_exhale_noise_fs873829.mp3'],
  'fight:effortM': ['effort_male/grunt1_fs397276.mp3', 'effort_male/grunt_3_fs795468.mp3', 'effort_male/video_game_character_grunt_2_fs849029.mp3', 'effort_male/grunt_sound_hurrrr_fs640259.mp3', 'effort_male/strong_male_grunt1_2_fs667697.mp3'],
  'fight:crowd': ['crowd/medium_crowd_yelling_at_street_fight_fs834338.mp3'],
  'fight:ooh': ['crowd/group_ooh_2_fs870651.mp3', 'crowd/crowd_cheering_and_clapping_fs410868.mp3'],
  'fight:scuff': ['scuff/footsteps_pavement_scuff_01_fs488079.mp3', 'scuff/footsteps_pavement_single_03_fs488080.mp3'],
};

const TEX = (f: string) => assetUrl(`vfx/kenney_particle_pack/${f}`);

interface Puff {
  s: THREE.Sprite;
  t: number;
  life: number;
  size0: number;
  size1: number;
  alpha: number;
  vel: THREE.Vector3;
  spin: number;
}

export class FightFx {
  private audio: AudioEngine;
  private loading: Promise<void> | null = null;
  private flashes: Puff[] = [];
  private dusts: Puff[] = [];
  private group = new THREE.Group();
  private crowdT = 0;

  constructor(scene: THREE.Scene, audio: AudioEngine) {
    this.audio = audio;
    this.group.name = 'fight-fx';
    scene.add(this.group);
    const loader = new THREE.TextureLoader();
    const flashMat = new THREE.SpriteMaterial({ map: loader.load(TEX('light_02.png')), color: '#fff3dc', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false });
    // (Kenney's smoke is white on black with an opaque alpha: its brightness is the puff's shape, so it is the alpha map.)
    const dustMat = new THREE.SpriteMaterial({ alphaMap: loader.load(TEX('smoke_05.png')), color: '#a8998a', transparent: true, depthWrite: false });
    for (let i = 0; i < 8; i += 1) this.flashes.push(this.puff(flashMat));
    for (let i = 0; i < 24; i += 1) this.dusts.push(this.puff(dustMat));
  }

  private puff(mat: THREE.SpriteMaterial): Puff {
    // Each sprite its own material copy (its own opacity), sharing the texture.
    const s = new THREE.Sprite(mat.clone());
    s.visible = false;
    s.renderOrder = 3;
    this.group.add(s);
    return { s, t: 0, life: 0, size0: 0, size1: 0, alpha: 0, vel: new THREE.Vector3(), spin: 0 };
  }

  /** Loads the recorded sets (once; the first fight starts it). */
  load(): Promise<void> {
    this.loading ??= Promise.all(Object.entries(BANKS).map(([name, files]) => this.audio.loadSamples(name, files.map((f) => ({ url: AUDIO(f) }))).catch((err: unknown) => console.warn(`[fight] ${name}:`, err)))).then(() => undefined);
    return this.loading;
  }

  private emit(pool: Puff[], at: THREE.Vector3, life: number, size0: number, size1: number, alpha: number, vel?: THREE.Vector3): void {
    let p = pool.find((q) => q.t >= q.life);
    if (!p) p = pool.reduce((a, b) => (a.t / a.life > b.t / b.life ? a : b));
    p.s.position.copy(at);
    p.t = 0;
    p.life = life;
    p.size0 = size0;
    p.size1 = size1;
    p.alpha = alpha;
    p.spin = (Math.random() - 0.5) * 2;
    (p.s.material as THREE.SpriteMaterial).rotation = Math.random() * Math.PI * 2;
    if (vel) p.vel.copy(vel);
    else p.vel.set(0, 0, 0);
    p.s.visible = true;
  }

  /** A blow landing at `at` along `dir`: the sound for its kind, a flash, a puff off the clothes. */
  impact(at: THREE.Vector3, dir: THREE.Vector3, power: number, kind: 'punch' | 'kick' | 'block', toPlayer: boolean): void {
    const heavy = power >= 2;
    const set = kind === 'block' ? 'fight:block' : kind === 'kick' ? (heavy ? 'fight:heavy' : 'fight:body') : heavy ? 'fight:heavy' : 'fight:punch';
    this.audio.playSample(set, at, { gain: (toPlayer ? 1.1 : 0.95) * (0.75 + Math.min(1, power / 3) * 0.4), ref: 3, rolloff: 1.1, room: 0.08, rate: 0.92 + Math.random() * 0.16 });
    if (kind !== 'block' && power >= 1.6) this.audio.playSample('fight:body', at, { gain: 0.35, ref: 3, rolloff: 1.2, delay: 0.01 });
    // The clothes taking it too.
    if (kind !== 'block') this.audio.playSample('fight:cloth', at, { gain: 0.28 + Math.min(1, power / 3) * 0.2, ref: 2.5, rolloff: 1.3, delay: 0.005, rate: 0.9 + Math.random() * 0.2 });
    this.emit(this.flashes, at, kind === 'block' ? 0.08 : 0.11, 0.08, kind === 'block' ? 0.35 : 0.5 + power * 0.12, kind === 'block' ? 0.5 : 0.85);
    const n = kind === 'block' ? 1 : heavy ? 4 : 2;
    for (let i = 0; i < n; i += 1) {
      const v = new THREE.Vector3(dir.x * (0.6 + Math.random() * 0.8) + (Math.random() - 0.5) * 0.6, 0.15 + Math.random() * 0.4, dir.z * (0.6 + Math.random() * 0.8) + (Math.random() - 0.5) * 0.6);
      this.emit(this.dusts, at, 0.45 + Math.random() * 0.3, 0.06, 0.32 + power * 0.06, 0.32, v);
    }
  }

  /** A swing that met nothing. */
  whoosh(at: THREE.Vector3, heavy: boolean): void {
    this.audio.playSample('fight:whoosh', at, { gain: heavy ? 0.6 : 0.45, ref: 2.5, rolloff: 1.3, rate: heavy ? 0.85 : 1 + Math.random() * 0.15 });
  }

  /** A blow starting: the clothes swish with the arm or leg, and a sharp breath out behind a heavy one (or now and then). */
  swingStart(at: THREE.Vector3, heavy: boolean, female: boolean): void {
    this.audio.playSample('fight:cloth', at, { gain: heavy ? 0.35 : 0.22, ref: 2, rolloff: 1.4, rate: 1.05 + Math.random() * 0.2 });
    if (heavy || Math.random() < 0.35) this.audio.playSample('fight:breath', at, { gain: heavy ? 0.4 : 0.25, ref: 2, rolloff: 1.4, delay: 0.04, rate: female ? 1.2 : 0.95 + Math.random() * 0.1 });
  }

  /** A grunt: pain from a blow (a cry for a hard one), or effort behind one. */
  voice(at: THREE.Vector3, kind: 'pain' | 'effort', female: boolean, strength: number): void {
    const hard = strength > 0.6;
    const set = kind === 'effort' ? 'fight:effortM' : female ? (hard ? 'fight:painFHeavy' : 'fight:painF') : hard ? 'fight:painMHeavy' : 'fight:painM';
    if (kind === 'effort' && female) return;
    this.audio.playSample(set, at, { gain: (kind === 'effort' ? 0.45 : 0.7) * (0.6 + 0.4 * Math.min(1, strength)), ref: 3, rolloff: 1.2, room: 0.06, rate: 0.95 + Math.random() * 0.1 });
  }

  /** Shoes on the ground (a dodge, a quick step). */
  scuff(at: THREE.Vector3): void {
    this.audio.playSample('fight:scuff', at, { gain: 0.5, ref: 2, rolloff: 1.4 });
  }

  /** A body hitting the ground: the thud, and dust thrown out along the ground. Returns false if the sounds aren't loaded. */
  fall(at: THREE.Vector3, force: number): boolean {
    const ok = this.audio.hasSamples('fight:fall');
    if (ok) this.audio.playSample('fight:fall', at, { gain: 0.6 + Math.min(1, force / 6) * 0.5, ref: 3.5, rolloff: 1.1, room: 0.1 });
    for (let i = 0; i < 6; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const v = new THREE.Vector3(Math.cos(a) * (0.6 + Math.random()), 0.12 + Math.random() * 0.2, Math.sin(a) * (0.6 + Math.random()));
      this.emit(this.dusts, new THREE.Vector3(at.x, at.y + 0.08, at.z), 0.7 + Math.random() * 0.5, 0.15, 0.7 + Math.random() * 0.3, 0.38, v);
    }
    return ok;
  }

  /** A big moment watched by a crowd: they gasp. */
  ooh(at: THREE.Vector3): void {
    this.audio.playSample('fight:ooh', at, { gain: 0.55, ref: 6, rolloff: 0.9, room: 0.12 });
  }

  /** The crowd round a fight yelling (call every frame there is one; it re-triggers as the take runs out). */
  crowd(dt: number, at: THREE.Vector3 | null, watchers: number): void {
    this.crowdT -= dt;
    if (!at || watchers < 2) return;
    if (this.crowdT <= 0) {
      this.crowdT = 17;
      this.audio.playSample('fight:crowd', at, { gain: Math.min(0.9, 0.25 + watchers * 0.08), ref: 8, rolloff: 0.8, room: 0.15 });
    }
  }

  update(dt: number): void {
    for (const pool of [this.flashes, this.dusts]) {
      for (const p of pool) {
        if (!p.s.visible) continue;
        p.t += dt;
        const u = p.t / p.life;
        if (u >= 1) {
          p.s.visible = false;
          continue;
        }
        const size = p.size0 + (p.size1 - p.size0) * (1 - (1 - u) * (1 - u));
        p.s.scale.set(size, size, size);
        p.s.position.addScaledVector(p.vel, dt);
        p.vel.multiplyScalar(Math.exp(-3 * dt));
        const m = p.s.material as THREE.SpriteMaterial;
        m.opacity = p.alpha * (1 - u) * (pool === this.flashes ? 1 : Math.min(1, u * 6));
        m.rotation += p.spin * dt;
      }
    }
  }
}
