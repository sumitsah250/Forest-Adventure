// Dust kicked up by the player: a puff behind a running foot on dry earth or a gravel path, a ring as they land,
// a smear when they skid to a stop, a breath of it where a hand slaps a ledge or a shoulder hits a wall.
//
// One pool of soft round sprites (one draw call), each growing and thinning as it drifts and settles. Sizes are
// in metres whatever the screen or field of view. Nothing is allocated per puff. The colour comes from the
// ground (the game passes it); `light` dims it at dusk and at night so it never glows.

import * as THREE from 'three';

export type PuffKind = 'step' | 'land' | 'skid' | 'hand' | 'bump';

interface Preset {
  /** Sprites per puff at full strength, and the fewest. */
  count: number;
  min: number;
  /** Size at birth and at death (m), life (s), opacity at the peak. */
  size0: number;
  size1: number;
  life: number;
  alpha: number;
  /** Outward speed (m/s), upward speed (m/s), spread of the start points (m). */
  out: number;
  up: number;
  spread: number;
}

const PRESETS: Record<PuffKind, Preset> = {
  step: { count: 3, min: 2, size0: 0.2, size1: 0.85, life: 1.0, alpha: 0.5, out: 0.5, up: 0.35, spread: 0.1 },
  land: { count: 16, min: 6, size0: 0.3, size1: 1.4, life: 1.5, alpha: 0.62, out: 1.9, up: 0.4, spread: 0.25 },
  skid: { count: 6, min: 3, size0: 0.25, size1: 1.05, life: 1.2, alpha: 0.52, out: 1.0, up: 0.3, spread: 0.18 },
  hand: { count: 4, min: 2, size0: 0.1, size1: 0.4, life: 0.8, alpha: 0.34, out: 0.4, up: 0.4, spread: 0.06 },
  bump: { count: 5, min: 3, size0: 0.14, size1: 0.6, life: 0.9, alpha: 0.3, out: 0.55, up: 0.25, spread: 0.14 },
};

const VERT = /* glsl */ `
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
uniform float uScale;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = aSize * uScale / max(0.05, -mv.z);
  vAlpha = aAlpha;
  vColor = aColor;
}
`;

const FRAG = /* glsl */ `
uniform float uLight;
varying float vAlpha;
varying vec3 vColor;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  float r = length(c) * 2.0;
  // A soft puff, a little lumpy at the rim so overlapping sprites don't read as discs.
  float lump = 0.88 + 0.12 * sin(atan(c.y, c.x) * 5.0 + vAlpha * 40.0);
  float a = (1.0 - smoothstep(0.25 * lump, 1.0 * lump, r)) * vAlpha;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vColor * uLight, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export class Dust {
  readonly points: THREE.Points;
  private n: number;
  private pos: Float32Array;
  private vel: Float32Array;
  private size: Float32Array;
  private alpha: Float32Array;
  private color: Float32Array;
  private life: Float32Array;
  private max: Float32Array;
  private s0: Float32Array;
  private s1: Float32Array;
  private a0: Float32Array;
  private next = 0;
  /** Seconds until every sprite is surely dead (no buffer uploads after that). */
  private live = 0;
  private mat: THREE.ShaderMaterial;
  /** Off: no puffs at all (Settings, low graphics). */
  enabled = true;

  constructor(n = 220) {
    this.n = n;
    this.pos = new Float32Array(n * 3).fill(-9999);
    this.vel = new Float32Array(n * 3);
    this.size = new Float32Array(n);
    this.alpha = new Float32Array(n);
    this.color = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.max = new Float32Array(n);
    this.s0 = new Float32Array(n);
    this.s1 = new Float32Array(n);
    this.a0 = new Float32Array(n);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(this.alpha, 1).setUsage(THREE.DynamicDrawUsage));
    g.setAttribute('aColor', new THREE.BufferAttribute(this.color, 3).setUsage(THREE.DynamicDrawUsage));
    this.mat = new THREE.ShaderMaterial({
      vertexShader: VERT,
      fragmentShader: FRAG,
      uniforms: { uScale: { value: 600 }, uLight: { value: 1 } },
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(g, this.mat);
    this.points.frustumCulled = false;
    this.points.renderOrder = 6;
    this.points.name = 'dust';
  }

  /** How lit the dust is (0..1): full in daylight, low at night. */
  set light(v: number) {
    this.mat.uniforms.uLight.value = v;
  }

  /**
   * A puff of `kind` at `at` (world, on the ground or the surface hit), as strong as `strength` (0..1), in the
   * ground's colour. `dir` (optional, level): which way it is thrown (a running foot kicks back, a skid forward).
   */
  puff(kind: PuffKind, at: THREE.Vector3, strength: number, color: THREE.Color, dir?: THREE.Vector3): void {
    if (!this.enabled || strength <= 0) return;
    const p = PRESETS[kind];
    const k = Math.min(1, strength);
    const count = Math.max(p.min, Math.round(p.count * k));
    for (let j = 0; j < count; j += 1) {
      const i = this.next;
      this.next = (this.next + 1) % this.n;
      const a = kind === 'land' ? (j / count) * Math.PI * 2 + Math.random() * 0.5 : Math.random() * Math.PI * 2;
      const r = Math.random() * p.spread;
      const o = i * 3;
      this.pos[o] = at.x + Math.cos(a) * r;
      this.pos[o + 1] = at.y + 0.04 + Math.random() * 0.05;
      this.pos[o + 2] = at.z + Math.sin(a) * r;
      let vx = Math.cos(a) * p.out * (0.5 + Math.random() * 0.6) * (0.5 + 0.5 * k);
      let vz = Math.sin(a) * p.out * (0.5 + Math.random() * 0.6) * (0.5 + 0.5 * k);
      if (dir) {
        vx = vx * 0.45 + dir.x * p.out * (0.6 + Math.random() * 0.5);
        vz = vz * 0.45 + dir.z * p.out * (0.6 + Math.random() * 0.5);
      }
      this.vel[o] = vx;
      this.vel[o + 1] = p.up * (0.5 + Math.random()) * (0.6 + 0.4 * k);
      this.vel[o + 2] = vz;
      const shade = 0.88 + Math.random() * 0.2;
      this.color[o] = color.r * shade;
      this.color[o + 1] = color.g * shade;
      this.color[o + 2] = color.b * shade;
      const life = p.life * (0.75 + Math.random() * 0.5) * (0.7 + 0.3 * k);
      this.life[i] = life;
      this.max[i] = life;
      this.s0[i] = p.size0 * (0.8 + Math.random() * 0.4);
      this.s1[i] = p.size1 * (0.8 + Math.random() * 0.4) * (0.6 + 0.4 * k);
      this.a0[i] = p.alpha * (0.55 + 0.45 * k);
      this.size[i] = this.s0[i];
      this.alpha[i] = 0;
      this.live = Math.max(this.live, life + 0.1);
    }
  }

  /** Each frame: advance the sprites by `dt` (game time) and size them for `camera` on a `heightPx`-tall canvas. */
  update(dt: number, camera: THREE.PerspectiveCamera, heightPx: number): void {
    if (this.live <= 0) return;
    this.live -= dt;
    this.mat.uniforms.uScale.value = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2));
    if (dt <= 0) return;
    const drag = Math.exp(-3.2 * dt);
    for (let i = 0; i < this.n; i += 1) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt;
      const o = i * 3;
      if (this.life[i] <= 0) {
        this.pos[o + 1] = -9999;
        this.alpha[i] = 0;
        continue;
      }
      // Drifting outward and up, slowing, the rise dying away (dust hangs, then settles).
      this.vel[o] *= drag;
      this.vel[o + 2] *= drag;
      this.vel[o + 1] = this.vel[o + 1] * drag - 0.15 * dt;
      this.pos[o] += this.vel[o] * dt;
      this.pos[o + 1] += this.vel[o + 1] * dt;
      this.pos[o + 2] += this.vel[o + 2] * dt;
      const u = 1 - this.life[i] / this.max[i];
      // Grows fast then slowly; fades in over the first tenth, out over the rest.
      this.size[i] = this.s0[i] + (this.s1[i] - this.s0[i]) * (1 - (1 - u) * (1 - u));
      this.alpha[i] = this.a0[i] * Math.min(1, u / 0.1) * (1 - u) * (1 - u * 0.4);
    }
    const g = this.points.geometry;
    (g.getAttribute('position') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('aSize') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('aAlpha') as THREE.BufferAttribute).needsUpdate = true;
    (g.getAttribute('aColor') as THREE.BufferAttribute).needsUpdate = true;
  }
}
