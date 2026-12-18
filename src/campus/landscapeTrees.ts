// The forest on the land round the campus (out to about 1.15 km): 23 000 trees placed by
// scripts/build-himalaya.mjs where Sentinel-2 sees forest, drawn as one instanced batch of camera-facing
// impostors. Each kind's sprite is painted here once (crowns built from leaf clumps) and stores a normal per
// texel rather than a colour, so the trees are lit by the game's own sun at any hour (and by the moon), take the
// cloud shadows and fade into the same haze as the ground they stand on. A tree is a few to a few tens of pixels
// tall from campus: at that size this reads as forest; the campus's own trees are full models.

import * as THREE from 'three';
import { SKY_GLSL } from '../render/atmosphere.ts';
import { CLOUD_GLSL, CLOUD_SHADE, DECK_ALT, LANDSCAPE_CAMPUS_FOG, landscapeAerial } from './landscapeShaders.ts';

const W = 128;
const H = 256;
/** Kinds: round broadleaf, tall broadleaf, chir pine, bushy. Sprite width as a share of the tree's height. */
const WIDTH = [0.8, 0.62, 0.46, 0.92];
const KINDS = WIDTH.length;
/** Trees thin out (dithered) over this range of distance from the eye (they are drawn with the campus, whose view ends at 1.6 km). */
const FADE: [number, number] = [1200, 1450];
const ALPHA = 0.45;

function rand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Blob { x: number; y: number; r: number; z: number }

/** Leaf clumps of one kind of tree, in metres for a tree 1 m tall (x across, y up). */
function crown(kind: number, rnd: () => number): { blobs: Blob[]; trunkTop: number; trunkW: number } {
  const blobs: Blob[] = [];
  const add = (cx: number, cy: number, rx: number, ry: number, n: number, r0: number, r1: number) => {
    for (let i = 0; i < n; i += 1) {
      const a = rnd() * Math.PI * 2;
      const d = Math.sqrt(rnd());
      const r = r0 + (r1 - r0) * rnd();
      blobs.push({ x: cx + Math.cos(a) * d * (rx - r * 0.6), y: cy + Math.sin(a) * d * (ry - r * 0.6), r, z: Math.sqrt(Math.max(0, 1 - d * d)) * 0.5 + rnd() * 0.15 });
    }
  };
  if (kind === 0) {
    add(0, 0.62, 0.38, 0.34, 46, 0.07, 0.15);
    return { blobs, trunkTop: 0.42, trunkW: 0.04 };
  }
  if (kind === 1) {
    add(-0.08, 0.5, 0.2, 0.17, 18, 0.06, 0.12);
    add(0.09, 0.68, 0.2, 0.17, 18, 0.06, 0.12);
    add(-0.02, 0.85, 0.16, 0.13, 14, 0.05, 0.1);
    return { blobs, trunkTop: 0.55, trunkW: 0.035 };
  }
  if (kind === 2) {
    // Chir pine: a long bare trunk, sparse clumps along the upper branches, a rounded irregular top.
    for (let i = 0; i < 9; i += 1) {
      const y = 0.48 + i * 0.058;
      const reach = 0.2 * (1 - (y - 0.45) / 0.65) + 0.05;
      add((rnd() - 0.5) * 0.06, y, reach, 0.05, 5, 0.035, 0.07);
    }
    return { blobs, trunkTop: 0.95, trunkW: 0.026 };
  }
  add(0, 0.46, 0.44, 0.38, 52, 0.07, 0.15);
  return { blobs, trunkTop: 0.2, trunkW: 0.05 };
}

/**
 * The impostor atlas: KINDS sprites side by side. RG: the surface normal's x and y (z toward the eye), B: how
 * exposed the leaves are (0 marks trunk), A: coverage. Mip levels keep each sprite's coverage (a plain box filter
 * would thin the crowns below the alpha test a few hundred metres away).
 */
function treeAtlas(): THREE.DataTexture {
  const AW = W * KINDS;
  const data = new Uint8Array(AW * H * 4);
  for (let k = 0; k < KINDS; k += 1) {
    const rnd = rand(97 + k * 31);
    const { blobs, trunkTop, trunkW } = crown(k, rnd);
    const width = WIDTH[k];
    for (let py = 0; py < H; py += 1) {
      const y = 1 - (py + 0.5) / H;
      for (let px = 0; px < W; px += 1) {
        const x = ((px + 0.5) / W - 0.5) * width;
        const o = (py * AW + k * W + px) * 4;
        // The front-most clump at this texel.
        let best: Blob | null = null;
        let depth = -Infinity;
        for (const b of blobs) {
          const d2 = ((x - b.x) ** 2 + (y - b.y) ** 2) / (b.r * b.r);
          if (d2 >= 1) continue;
          const z = b.z + Math.sqrt(1 - d2) * b.r;
          if (z > depth) {
            depth = z;
            best = b;
          }
        }
        if (best) {
          const dx = (x - best.x) / best.r;
          const dy = (y - best.y) / best.r;
          const edge = Math.hypot(dx, dy);
          // Ragged leafy rims.
          if (edge > 0.72 && rnd() < (edge - 0.72) * 2.6) continue;
          let nx = dx * 0.75;
          let ny = dy * 0.75 + 0.15;
          const l = Math.hypot(nx, ny);
          if (l > 0.95) {
            nx *= 0.95 / l;
            ny *= 0.95 / l;
          }
          const exposed = Math.min(1, Math.max(0.12, 0.3 + best.z * 0.9 + (y - 0.4) * 0.5 - edge * 0.15 + (rnd() - 0.5) * 0.25));
          data[o] = Math.round((nx * 0.5 + 0.5) * 255);
          data[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
          data[o + 2] = Math.max(8, Math.round(exposed * 255));
          data[o + 3] = 255;
        } else if (y < trunkTop && Math.abs(x) < trunkW * (1 - y * 0.4)) {
          const nx = x / (trunkW * (1 - y * 0.4));
          data[o] = Math.round((nx * 0.7 * 0.5 + 0.5) * 255);
          data[o + 1] = 128;
          data[o + 2] = 0;
          data[o + 3] = 255;
        }
      }
    }
  }
  // Coverage-preserving mips, per sprite.
  const levels: { data: Uint8Array; width: number; height: number }[] = [{ data, width: AW, height: H }];
  const cover = (d: Uint8Array, w: number, h: number, k: number, s: number) => {
    let n = 0;
    const sw = w / KINDS;
    for (let y = 0; y < h; y += 1) for (let x = 0; x < sw; x += 1) if (d[(y * w + k * sw + x) * 4 + 3] * s >= ALPHA * 255) n += 1;
    return n / (sw * h);
  };
  const target = Array.from({ length: KINDS }, (_, k) => cover(data, AW, H, k, 1));
  let prev = levels[0];
  while (prev.width > KINDS && prev.height > 1) {
    const w = prev.width >> 1;
    const h = prev.height >> 1;
    const d = new Uint8Array(w * h * 4);
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        let a = 0;
        const acc = [0, 0, 0];
        for (let j = 0; j < 2; j += 1) for (let i = 0; i < 2; i += 1) {
          const q = ((y * 2 + j) * prev.width + x * 2 + i) * 4;
          const al = prev.data[q + 3];
          a += al;
          for (let c = 0; c < 3; c += 1) acc[c] += prev.data[q + c] * al;
        }
        const o = (y * w + x) * 4;
        for (let c = 0; c < 3; c += 1) d[o + c] = a ? Math.round(acc[c] / a) : 128;
        d[o + 3] = Math.round(a / 4);
      }
    }
    for (let k = 0; k < KINDS && w >= KINDS; k += 1) {
      let lo = 1;
      let hi = 6;
      for (let it = 0; it < 12; it += 1) {
        const mid = (lo + hi) / 2;
        if (cover(d, w, h, k, mid) < target[k]) lo = mid;
        else hi = mid;
      }
      const sw = w / KINDS;
      for (let y = 0; y < h; y += 1) for (let x = 0; x < sw; x += 1) {
        const o = (y * w + k * sw + x) * 4 + 3;
        d[o] = Math.min(255, Math.round(d[o] * hi));
      }
    }
    levels.push({ data: d, width: w, height: h });
    prev = levels[levels.length - 1];
  }
  const tex = new THREE.DataTexture(data, AW, H, THREE.RGBAFormat);
  tex.mipmaps = levels;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.flipY = false;
  tex.needsUpdate = true;
  return tex;
}

/**
 * The trees as one instanced mesh, drawn with the campus (its depth band, its fog), over the near ring of terrain.
 * data: per tree x, y (above the build's base), z, height, seed; lift turns the build's y into game y; base: the
 * altitude of game y = 0; U: the landscape's shared uniforms (sun, sky, clouds, haze).
 */
export function landscapeTrees(data: Float32Array, lift: number, U: Record<string, THREE.IUniform>, base: number): THREE.Mesh {
  const n = data.length / 5;
  const quad = new THREE.PlaneGeometry(1, 1);
  quad.translate(0, 0.5, 0);
  const g = new THREE.InstancedBufferGeometry();
  g.setIndex(quad.getIndex());
  g.setAttribute('position', quad.getAttribute('position'));
  g.setAttribute('uv', quad.getAttribute('uv'));
  const a = new Float32Array(n * 4);
  const b = new Float32Array(n);
  for (let i = 0; i < n; i += 1) {
    a[i * 4] = data[i * 5];
    a[i * 4 + 1] = data[i * 5 + 1] + lift - 0.4;
    a[i * 4 + 2] = data[i * 5 + 2];
    a[i * 4 + 3] = data[i * 5 + 3];
    b[i] = data[i * 5 + 4];
  }
  g.setAttribute('iTree', new THREE.InstancedBufferAttribute(a, 4));
  g.setAttribute('iSeed', new THREE.InstancedBufferAttribute(b, 1));
  g.instanceCount = n;
  const B = base.toFixed(1);
  const m = new THREE.ShaderMaterial({
    uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { tAtlas: { value: treeAtlas() } }]),
    vertexShader: /* glsl */ `
      attribute vec4 iTree;
      attribute float iSeed;
      varying vec2 vUv;
      varying vec3 vWorld;
      varying vec3 vRight;
      varying vec3 vToEye;
      varying float vSeed;
      varying float vKind;
      varying float vFade;
      #include <fog_pars_vertex>
      void main() {
        // Kind from the seed: below 0.25 a pine; then round, tall and bushy broadleaf.
        float kind = iSeed < 0.25 ? 2.0 : iSeed < 0.55 ? 0.0 : iSeed < 0.8 ? 1.0 : 3.0;
        float width = kind < 0.5 ? ${WIDTH[0]} : kind < 1.5 ? ${WIDTH[1]} : kind < 2.5 ? ${WIDTH[2]} : ${WIDTH[3]};
        vec3 foot = iTree.xyz;
        vec3 toEye = cameraPosition - foot;
        float dist = length( toEye );
        toEye.y = 0.0;
        toEye = normalize( toEye + vec3( 1e-4, 0.0, 0.0 ) );
        vec3 right = vec3( toEye.z, 0.0, -toEye.x );
        vFade = 1.0 - smoothstep( ${FADE[0].toFixed(1)}, ${FADE[1].toFixed(1)}, dist );
        // Far trees a touch fuller, so a crown doesn't fall between pixels; at the end of the range they shrink away.
        float h = iTree.w * ( 1.0 + smoothstep( 500.0, 1400.0, dist ) * 0.18 ) * ( 0.55 + 0.45 * vFade );
        vec3 p = foot + right * ( position.x * width * h ) + vec3( 0.0, position.y * h, 0.0 );
        vUv = vec2( ( kind + uv.x ) / ${KINDS.toFixed(1)}, 1.0 - uv.y );
        vWorld = p;
        vRight = right;
        vToEye = toEye;
        vSeed = iSeed;
        vKind = kind;
        vec4 mvPosition = viewMatrix * vec4( p, 1.0 );
        gl_Position = projectionMatrix * mvPosition;
        #include <fog_vertex>
      }`,
    fragmentShader: /* glsl */ `
      ${SKY_GLSL}
      ${CLOUD_GLSL}
      uniform sampler2D tAtlas;
      uniform float uHaze;
      uniform float uSunLight;
      uniform float uEnvIntensity;
      varying vec2 vUv;
      varying vec3 vWorld;
      varying vec3 vRight;
      varying vec3 vToEye;
      varying float vSeed;
      varying float vKind;
      varying float vFade;
      #include <fog_pars_fragment>
      void main() {
        vec4 t = texture2D( tAtlas, vUv );
        // At the end of their range the crowns erode from their leafy rims inward (no stipple).
        if ( t.a < mix( 0.995, ${ALPHA}, vFade ) || vFade <= 0.0 ) discard;
        vec2 nxy = t.rg * 2.0 - 1.0;
        vec3 N = normalize( vRight * nxy.x + vec3( 0.0, nxy.y, 0.0 ) + vToEye * sqrt( max( 0.0, 1.0 - dot( nxy, nxy ) ) ) );
        bool trunk = t.b < 0.02;
        // Forest greens as the satellite sees them (reflectance 0.03-0.07), some trees dry or yellowing in November.
        float s = fract( vSeed * 7.31 );
        vec3 leaf = vKind > 1.5 && vKind < 2.5 ? mix( vec3( 0.024, 0.038, 0.02 ), vec3( 0.035, 0.05, 0.026 ), s )
          : mix( vec3( 0.026, 0.045, 0.018 ), vec3( 0.05, 0.07, 0.028 ), s );
        if ( fract( vSeed * 13.7 ) < 0.08 ) leaf = vec3( 0.07, 0.062, 0.028 );
        vec3 albedo = trunk ? vec3( 0.06, 0.05, 0.04 ) : leaf * ( 0.55 + 0.9 * t.b );
        float up = max( uSunDir.y, 0.04 );
        vec2 at = vWorld.xz + uSunDir.xz / up * max( ${DECK_ALT.toFixed(1)} - ( vWorld.y + ${B} ), 0.0 );
        float cloud = 1.0 - ${CLOUD_SHADE.toFixed(2)} * hcCloudCoarse( at, 0.1 );
        vec3 sun = uSunColor * uSunLight * 3.8 * cloud;
        float ndl = dot( N, uSunDir );
        // Leaves pass some light through: a soft wrap, and a glow when the sun is behind them.
        float diffuse = max( ( ndl + 0.25 ) / 1.25, 0.0 );
        float back = trunk ? 0.0 : pow( max( dot( -vToEye, uSunDir ), 0.0 ), 4.0 ) * 0.35;
        vec3 sky = mix( uHorizon, mix( uZenith, uHorizon, 0.55 ), clamp( N.y * 0.5 + 0.5, 0.0, 1.0 ) );
        vec3 col = albedo * ( sun * ( diffuse + back ) / 3.14159 + sky * uEnvIntensity * ( 0.45 + 0.55 * t.b ) );
        gl_FragColor = vec4( col, 1.0 );
        ${landscapeAerial(B, 'vWorld.y')}
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
        ${LANDSCAPE_CAMPUS_FOG}
      }`,
    fog: true,
  });
  // The landscape's uniforms are shared objects: the same sun, sky and clouds as the terrain.
  for (const k of ['uSunDir', 'uZenith', 'uHorizon', 'uHorizonAway', 'uSunColor', 'uSunVisible', 'uHaze', 'uSunLight', 'uEnvIntensity', 'tCloudNoise', 'uWind', 'uCloudCover']) m.uniforms[k] = U[k];
  m.name = 'landscape-trees';
  const mesh = new THREE.Mesh(g, m);
  mesh.name = 'landscape-trees';
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  return mesh;
}
