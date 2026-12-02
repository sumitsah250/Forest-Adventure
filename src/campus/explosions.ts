// Explosions (the stick grenade; anything else that goes off): what you see and hear, not what it does to things
// (the host does that).
//
//  - The fireball: a Unity Labs flipbook (Houdini simulation, CC0: public/assets/vfx/unity_labs_flipbooks), drawn
//    facing the camera, fire turning to rolling black smoke. A second, slower one stays as the smoke column.
//  - The dust ring: the DiscSmoke flipbook laid flat on the ground, spreading out.
//  - A flash: a white-hot sprite and a point light for a quarter of a second.
//  - A scorch mark on the ground (Kenney's scorch sprite, CC0) that fades over half a minute.
//  - Sound: recorded blasts (Freesound, CC0), with a long echo off the buildings; a debris rattle after.
// Everything is pooled: a few explosions at once, nothing allocated per blast.

import * as THREE from 'three';
import type { AudioEngine } from '../audio/audio.ts';
import { assetUrl } from '../render/textures.ts';

const VERT = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
/** One frame of a flipbook atlas (frames left to right, top to bottom), blended into the next. */
const FRAG = /* glsl */ `
uniform sampler2D map;
uniform float frame;
uniform vec2 grid;
uniform float opacity;
uniform vec3 tint;
varying vec2 vUv;
vec4 cell(float f) {
  float c = mod(f, grid.x);
  float r = floor(f / grid.x);
  vec2 uv = (vec2(c, grid.y - 1.0 - r) + vUv) / grid;
  return texture2D(map, uv);
}
void main() {
  float n = grid.x * grid.y;
  float f = clamp(frame, 0.0, n - 1.001);
  vec4 a = cell(floor(f));
  vec4 b = cell(min(n - 1.0, floor(f) + 1.0));
  vec4 col = mix(a, b, fract(f));
  gl_FragColor = vec4(col.rgb * tint, col.a * opacity);
  #include <colorspace_fragment>
}`;

interface Book {
  tex: THREE.Texture;
  cols: number;
  rows: number;
}

class Flip {
  readonly mesh: THREE.Mesh;
  readonly mat: THREE.ShaderMaterial;
  t = 1;
  dur = 1;
  size = 1;
  grow = 0;
  flat = false;
  rise = 0;
  fadeIn = 0.04;
  /** Looping (a fire burning): seconds a cycle of the flipbook takes; 0 plays it once over `dur`. */
  loop = 0;
  private frames = 1;

  constructor(geo: THREE.PlaneGeometry) {
    this.mat = new THREE.ShaderMaterial({
      uniforms: { map: { value: null }, frame: { value: 0 }, grid: { value: new THREE.Vector2(1, 1) }, opacity: { value: 1 }, tint: { value: new THREE.Color(1, 1, 1) } },
      vertexShader: VERT, fragmentShader: FRAG, transparent: true, depthWrite: false, side: THREE.DoubleSide,
    });
    this.mesh = new THREE.Mesh(geo, this.mat);
    this.mesh.visible = false;
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 7;
  }

  start(book: Book, at: THREE.Vector3, size: number, dur: number, opts: { flat?: boolean; grow?: number; rise?: number; tint?: THREE.ColorRepresentation; loop?: number } = {}): void {
    this.mat.uniforms.map.value = book.tex;
    (this.mat.uniforms.grid.value as THREE.Vector2).set(book.cols, book.rows);
    (this.mat.uniforms.tint.value as THREE.Color).set(opts.tint ?? '#ffffff');
    this.frames = book.cols * book.rows;
    this.mesh.position.copy(at);
    this.size = size;
    this.dur = dur;
    this.t = 0;
    this.flat = !!opts.flat;
    this.grow = opts.grow ?? 0;
    this.rise = opts.rise ?? 0;
    this.loop = opts.loop ?? 0;
    this.mesh.rotation.set(this.flat ? -Math.PI / 2 : 0, 0, this.flat ? Math.random() * Math.PI * 2 : 0);
    this.mesh.visible = true;
  }

  update(dt: number, camera: THREE.Camera): void {
    if (!this.mesh.visible) return;
    this.t += dt / this.dur;
    if (this.t >= 1) {
      this.mesh.visible = false;
      return;
    }
    const u = this.t;
    if (this.loop > 0) {
      // A fire: the flames cycling, kindling over half a second and dying down over the last two.
      const s = u * this.dur;
      this.mat.uniforms.frame.value = ((s / this.loop) % 1) * this.frames;
      this.mat.uniforms.opacity.value = Math.min(1, s / 0.5, (this.dur - s) / 2);
    } else {
      this.mat.uniforms.frame.value = u * this.frames;
      this.mat.uniforms.opacity.value = Math.min(1, u / this.fadeIn) * (u > 0.8 ? (1 - u) / 0.2 : 1);
    }
    this.mesh.scale.setScalar(this.size * (1 + this.grow * u));
    this.mesh.position.y += this.rise * dt;
    if (!this.flat) this.mesh.quaternion.copy(camera.quaternion);
  }
}

export class Explosions {
  readonly group = new THREE.Group();
  private books = new Map<string, Book>();
  private flips: Flip[] = [];
  private next = 0;
  private flash: THREE.Sprite;
  private flashT = 1;
  readonly light = new THREE.PointLight(0xffb070, 0, 40, 2);
  private scorch: { mesh: THREE.Mesh; t: number }[] = [];
  private nextScorch = 0;
  private audio: AudioEngine;
  private loaded: Promise<void> | null = null;

  constructor(audio: AudioEngine) {
    this.audio = audio;
    this.group.name = 'explosions';
    const geo = new THREE.PlaneGeometry(1, 1);
    for (let i = 0; i < 24; i += 1) {
      const f = new Flip(geo);
      this.flips.push(f);
      this.group.add(f.mesh);
    }
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(255,255,240,1)');
    r.addColorStop(0.3, 'rgba(255,210,140,0.8)');
    r.addColorStop(1, 'rgba(255,140,40,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
    const ft = new THREE.CanvasTexture(c);
    ft.colorSpace = THREE.SRGBColorSpace;
    this.flash = new THREE.Sprite(new THREE.SpriteMaterial({ map: ft, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, fog: false, toneMapped: false }));
    this.flash.visible = false;
    this.flash.renderOrder = 8;
    this.group.add(this.flash, this.light);
  }

  /** Loads the flipbooks, the scorch mark and the sounds (once; call when a grenade is first taken). */
  load(): Promise<void> {
    this.loaded ??= (async () => {
      const L = new THREE.TextureLoader();
      const book = async (name: string, file: string, cols: number, rows: number) => {
        const tex = await L.loadAsync(assetUrl(`vfx/unity_labs_flipbooks/${file}`));
        tex.colorSpace = THREE.SRGBColorSpace;
        tex.generateMipmaps = true;
        this.books.set(name, { tex, cols, rows });
      };
      const scorch = L.loadAsync(assetUrl('vfx/kenney_particle_pack/scorch_02.png')).then((tex) => {
        tex.colorSpace = THREE.SRGBColorSpace;
        const mat = new THREE.MeshBasicMaterial({ color: '#000000', alphaMap: tex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
        const geo = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
        for (let i = 0; i < 6; i += 1) {
          const m = new THREE.Mesh(geo, mat.clone());
          m.visible = false;
          m.renderOrder = 2;
          this.scorch.push({ mesh: m, t: 1 });
          this.group.add(m);
        }
      });
      const W = (f: string) => assetUrl(`audio/weapons/${f}`);
      await Promise.all([
        book('blast', 'Explosion01_5x5.png', 5, 5),
        book('blast2', 'Explosion02_5x5.png', 5, 5),
        book('smoke', 'Explosion01-nofire_5x5.png', 5, 5),
        book('wisp', 'WispySmoke01_8x8.png', 8, 8),
        book('flame', 'Flame02_16x4.png', 16, 4),
        book('smallflame', 'SmallFlame01_16x4.png', 16, 4),
        this.audio.loadSamples('fire', [{ url: W('fire/crackling_fire_crushing_bark_fs415201.mp3') }, { url: W('fire/fire_burning_fs234856.mp3'), dur: 9 }]),
        book('ring', 'DiscSmoke01_16x4.png', 16, 4),
        scorch,
        this.audio.loadSamples('explosion', [
          { url: W('explosion_grenade/grenade_explosion_sfx_medium_sized_meaty_realist_fs609587.mp3'), dur: 2.6 },
          { url: W('explosion_grenade/explosion_medium_blast_fs516914.mp3'), start: 0.9, dur: 2.8 },
          { url: W('explosion_grenade/explosion008_fs337298.mp3'), dur: 1.9 },
        ]),
        this.audio.loadSamples('explosionDebris', [{ url: W('explosion_cinematic/explosion_debris_short_stereo_fs560510.mp3'), dur: 2.5 }]),
        this.audio.loadSamples('explosionFar', [{ url: W('explosion_cinematic/big_far_explosion_fs156500.mp3') }]),
        // Kalki hitting things: a car body struck, steel on concrete, a lighter knock.
        this.audio.loadSamples('crash', [
          { url: W('impact_bullet/bullet_hits_the_car_fs399550.mp3'), start: 0.08, dur: 1.5 },
          { url: W('impact_concrete/hard_impact_on_concrete_fs683774.mp3'), start: 1.15, dur: 1.1 },
          { url: W('impact_concrete/hard_impact_on_concrete_fs683774.mp3'), start: 4.75, dur: 1.1 },
          { url: W('impact_metal/small_metal_hit_12_fs337875.mp3'), start: 0.36, dur: 1.1 },
        ]),
      ]).catch((e) => console.warn('explosion assets', e));
    })();
    return this.loaded;
  }

  private flip(): Flip {
    const f = this.flips[this.next];
    this.next = (this.next + 1) % this.flips.length;
    return f;
  }

  /** A blast at `at` (on or near the ground at `groundY`); `size` 1 for a hand grenade. */
  blast(at: THREE.Vector3, groundY: number, listener: THREE.Vector3, size = 1): void {
    const b = this.books;
    const blast = b.get('blast');
    if (blast) {
      this.flip().start(blast, _p.copy(at).setY(Math.max(at.y, groundY + 1.6 * size)), 6.5 * size, 1.5, { grow: 0.35, rise: 0.6 });
      const b2 = b.get('blast2');
      if (b2) this.flip().start(b2, _p.copy(at).add(_o.set((Math.random() - 0.5) * 1.2, 1.2 * size, (Math.random() - 0.5) * 1.2)), 5 * size, 1.8, { grow: 0.5, rise: 0.9 });
    }
    const smoke = b.get('smoke');
    if (smoke) this.flip().start(smoke, _p.copy(at).setY(groundY + 2.5 * size), 7 * size, 6, { grow: 0.9, rise: 1.1, tint: '#d8d4cc' });
    const ring = b.get('ring');
    if (ring) this.flip().start(ring, _p.copy(at).setY(groundY + 0.12), 7 * size, 1.6, { flat: true, grow: 1.2, tint: '#c9b79c' });
    // The flash and its light.
    this.flash.position.copy(at).setY(Math.max(at.y, groundY + 0.8));
    this.flash.scale.setScalar(9 * size);
    this.flash.visible = true;
    this.flashT = 0;
    this.light.position.copy(this.flash.position);
    this.light.intensity = 900 * size;
    // The scorch.
    if (this.scorch.length) {
      const s = this.scorch[this.nextScorch];
      this.nextScorch = (this.nextScorch + 1) % this.scorch.length;
      s.mesh.position.set(at.x, groundY + 0.03, at.z);
      s.mesh.scale.setScalar(3.6 * size);
      s.mesh.rotation.y = Math.random() * Math.PI * 2;
      s.mesh.visible = true;
      s.t = 0;
    }
    // Sound: close, the blast itself; far, the rolling boom. The debris rattles down after.
    const d = at.distanceTo(listener);
    const delay = Math.min(0.8, d / 343);
    if (d < 120) this.audio.playSample('explosion', at, { gain: 1.4 * size, ref: 14, rolloff: 0.8, bus: 'guns', room: 0.2, echo: 0.55, delay });
    if (d > 40) this.audio.playSample('explosionFar', at, { gain: 0.9, ref: 40, rolloff: 0.6, bus: 'guns', echo: 0.6, delay });
    if (d < 60) this.audio.playSample('explosionDebris', at, { gain: 0.7, ref: 8, rolloff: 1, room: 0.15, delay: delay + 0.35 });
    // Whatever caught: two or three patches burning on the ground a while.
    const n = 2 + Math.floor(Math.random() * 2);
    for (let i = 0; i < n; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const r = 0.6 + Math.random() * 1.8 * size;
      this.fire(_o.set(at.x + Math.cos(a) * r, groundY, at.z + Math.sin(a) * r), (0.9 + Math.random() * 0.7) * size, 6 + Math.random() * 4, i > 0, i === 0);
    }
  }

  /**
   * Flames burning at `at` for `life` seconds (left by a blast, a wrecked engine): a looping flame flipbook standing
   * up off the ground, with its crackle. Returns the flame so a host can carry it along (an engine on fire).
   */
  fire(at: THREE.Vector3, size: number, life: number, small = false, sound = true): THREE.Object3D | null {
    const book = this.books.get(small ? 'smallflame' : 'flame');
    if (!book) return null;
    const f = this.flip();
    f.start(book, _p.copy(at).setY(at.y + size * 0.45), size, life, { loop: 1.4 + Math.random() * 0.4, grow: 0.15 });
    if (sound) this.audio.playSample('fire', at, { gain: 0.55, ref: 3, rolloff: 1.2, room: 0.1 });
    return f.mesh;
  }

  /** A wisp of smoke rising (a damaged engine): `dark` 0 grey steam to 1 black. */
  puff(at: THREE.Vector3, size: number, dark: number): void {
    const wisp = this.books.get('wisp');
    if (!wisp) return;
    const g = 0.85 - dark * 0.65;
    this.flip().start(wisp, at, size, 2.2, { grow: 1.4, rise: 1.4, tint: new THREE.Color(g, g, g * 0.97) });
  }

  update(dt: number, camera: THREE.Camera): void {
    for (const f of this.flips) f.update(dt, camera);
    if (this.flash.visible) {
      this.flashT += dt / 0.22;
      if (this.flashT >= 1) this.flash.visible = false;
      else (this.flash.material as THREE.SpriteMaterial).opacity = 1 - this.flashT;
    }
    this.light.intensity = Math.max(0, this.light.intensity - dt * 4500);
    for (const s of this.scorch) {
      if (!s.mesh.visible) continue;
      s.t += dt / 30;
      if (s.t >= 1) s.mesh.visible = false;
      else (s.mesh.material as THREE.MeshBasicMaterial).opacity = 0.85 * (s.t < 0.7 ? 1 : (1 - s.t) / 0.3);
    }
  }
}

const _p = new THREE.Vector3();
const _o = new THREE.Vector3();
