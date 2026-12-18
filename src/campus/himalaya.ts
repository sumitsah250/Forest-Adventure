// The real landscape round the campus, out to the Annapurna range and Dhaulagiri: the Pokhara valley, the
// forested ridges, Machhapuchhre and its neighbours, from measured elevation (SRTM) coloured by the surface's
// own reflectance from a cloud-free Sentinel-2 pass (built by scripts/build-himalaya.mjs), under a deck of
// cumulus that drifts with the wind, builds up over high ground and throws moving shadows. It all sits at its
// true place in the world (x east, z south, metres from the campus origin), so it shifts as it should when the
// player walks or drives, and the Earth's curvature lowers the far peaks as it really does.
//
// Depth: the campus is drawn in the near part of the depth buffer and the landscape behind it, in its own band
// with its own far projection (60 m to 200 km), so mountains 70 km away never fight over depth with a kerb a
// metre away. The terrain just outside the campus's own ground is also drawn in the campus's band, so the
// ground meets it without a gap.
//
// Haze: up to SEAM metres the terrain takes the campus's own height fog; beyond, a km-scale aerial perspective
// (atmosphere.ts SKY_GLSL) fades it into the colour of the sky behind it.

import * as THREE from 'three';
import { SKY_GLSL } from '../render/atmosphere.ts';
import { assetUrl, maxAnisotropy } from '../render/textures.ts';
import { loadHctx } from '../render/hctx.ts';
import { CLOUD_GLSL, CLOUD_SHADE, CURVE, DECK_ALT, GROUND_GLSL, LANDSCAPE_CAMPUS_FOG, landscapeAerial } from './landscapeShaders.ts';
import { landscapeTrees } from './landscapeTrees.ts';

const DIR = 'environment/terrain/';
/** The campus draws in depth [0, NEAR_TOP]; the landscape, clouds and sky in [NEAR_TOP, 1]. */
const NEAR_TOP = 0.5;
const FAR_NEAR = 60;
const FAR_FAR = 200000;
/**
 * Near ring (drawn in the campus's band): inner-mesh triangles out to NEAR_OUT (square), beyond NEAR_HOLE. It
 * reaches as far as the trees (landscapeTrees.ts), which are drawn in the same band and must hide behind its hills.
 */
const NEAR_OUT = 1160;
const NEAR_HOLE = 380;
/** The campus's own ground covers |x|, |z| <= GROUND_HALF. */
const GROUND_HALF = 420;
/** The outer mesh is clipped inside this square (the inner mesh, ±10.24 km, covers it). */
const OUTER_CLIP = 9700;
/** Wind at cloud level (m/s, x east, z south): from the west-south-west. */
const WIND = new THREE.Vector2(7.5, -2.2);

interface MeshMeta {
  grid: number;
  step: number;
  half: number;
  vertexCount: number;
  positions: number;
  indices: number;
  chunks: Record<'high' | 'low', { start: number; count: number }[]>;
}
interface RegionMeta {
  name: string;
  x0: number;
  z0: number;
  size: [number, number];
}
interface TerrainMeta {
  base: number;
  meshes: { inner: MeshMeta; outer: MeshMeta };
  regions: RegionMeta[];
  trees?: { count: number; file: string };
  detail?: { file: string; size: number; layers: { id: string; tile: number }[] };
}

export type LandscapeQuality = 'low' | 'medium' | 'high';

export interface LandscapeOptions {
  renderer: THREE.WebGLRenderer;
  /** The atmosphere's sky uniforms (sun direction and colour, zenith, horizon...): shared, so the haze follows the sky. */
  sky: Record<string, THREE.IUniform>;
  quality: LandscapeQuality;
  /** The campus ground's height (game y) at x, z inside its square: the near ring meets it at the edge. */
  groundHeight: (x: number, z: number) => number;
  /** Altitude (m above sea level) of game y = 0 (CampusGround.datum: the campus centre's own level). */
  datum: number;
}

/**
 * Splits the depth buffer between the campus (near band) and the landscape (far band) for one render. The far
 * band's objects switch the range round their own draw (onBeforeRender / onAfterRender). Shadow maps are drawn with
 * the full range: they compare depths written with it.
 */
class DepthSplit {
  active = false;
  private readonly gl: WebGL2RenderingContext;
  constructor(renderer: THREE.WebGLRenderer) {
    this.gl = renderer.getContext() as WebGL2RenderingContext;
    const sm = renderer.shadowMap as THREE.WebGLShadowMap & { render: (...a: unknown[]) => void };
    const render = sm.render.bind(sm);
    sm.render = (...a: unknown[]) => {
      if (this.active) this.gl.depthRange(0, 1);
      try {
        render(...a);
      } finally {
        if (this.active) this.gl.depthRange(0, NEAR_TOP);
      }
    };
  }
  begin(): void {
    this.active = true;
    this.gl.depthRange(0, NEAR_TOP);
  }
  end(): void {
    this.active = false;
    this.gl.depthRange(0, 1);
  }
  readonly far = (): void => {
    if (this.active) this.gl.depthRange(NEAR_TOP, 1);
  };
  readonly near = (): void => {
    if (this.active) this.gl.depthRange(0, NEAR_TOP);
  };
}

type Tex = THREE.Texture;

/** A block-compressed texture written by the build (src/render/hctx.ts); `skip` drops top levels. */
const loadCompressed = (url: string, srgb: boolean, skip: number) => loadHctx(url, srgb, skip);

/**
 * The Poly Haven detail layers (build: buildDetail): one PNG, the layers stacked, read into a texture array.
 * R: luminance over the layer's mean (x0.5), G and B: the scan's normal.
 */
async function detailTexture(url: string, size: number, layers: number): Promise<THREE.DataArrayTexture> {
  const img = await new THREE.ImageLoader().loadAsync(url);
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size * layers;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0);
  const data = new Uint8Array(ctx.getImageData(0, 0, c.width, c.height).data.buffer);
  const t = new THREE.DataArrayTexture(data, size, size, layers);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = maxAnisotropy();
  t.needsUpdate = true;
  return t;
}

async function loadPlain(url: string, srgb: boolean): Promise<Tex> {
  const tex = await new THREE.TextureLoader().loadAsync(url);
  tex.flipY = false;
  tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  return tex;
}

function finish(t: Tex): Tex {
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = maxAnisotropy();
  t.needsUpdate = true;
  return t;
}

// ------------------------------------------------------------------ cloud noise

const NOISE = 256;

/** Integer hash to 0..1. */
function hash(i: number, j: number, seed: number): number {
  let h = (i * 374761393 + j * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}

/** Tileable value-noise fbm over a NOISE-px square: `cells` lattice cells across at the first octave. */
function tileFbm(x: number, y: number, cells: number, octaves: number, seed: number): number {
  let s = 0;
  let a = 0.5;
  let n = 0;
  for (let o = 0; o < octaves; o += 1) {
    const P = cells << o;
    const fx = (x / NOISE) * P;
    const fy = (y / NOISE) * P;
    const ix = Math.floor(fx);
    const iy = Math.floor(fy);
    const tx = fx - ix;
    const ty = fy - iy;
    const ux = tx * tx * (3 - 2 * tx);
    const uy = ty * ty * (3 - 2 * ty);
    const h = (i: number, j: number) => hash(((i % P) + P) % P, ((j % P) + P) % P, seed + o * 31);
    const v = (h(ix, iy) * (1 - ux) + h(ix + 1, iy) * ux) * (1 - uy) + (h(ix, iy + 1) * (1 - ux) + h(ix + 1, iy + 1) * ux) * uy;
    s += v * a;
    n += a;
    a *= 0.5;
  }
  return s / n;
}

/** Tileable cellular noise (1 at a cell's feature point, falling to 0): rounded cumulus "puffs". */
function tilePuffs(x: number, y: number, cells: number, seed: number): number {
  const fx = (x / NOISE) * cells;
  const fy = (y / NOISE) * cells;
  const ix = Math.floor(fx);
  const iy = Math.floor(fy);
  let best = 9;
  for (let j = -1; j <= 1; j += 1) {
    for (let i = -1; i <= 1; i += 1) {
      const ci = (((ix + i) % cells) + cells) % cells;
      const cj = (((iy + j) % cells) + cells) % cells;
      const px = ix + i + hash(ci, cj, seed);
      const py = iy + j + hash(ci, cj, seed + 7);
      best = Math.min(best, Math.hypot(fx - px, fy - py));
    }
  }
  return Math.max(0, 1 - best);
}

/** The clouds' noise: R big cloud fields, G single clouds, B puffs, A fine detail. All tile. */
function cloudNoise(): Uint8Array {
  const d = new Uint8Array(NOISE * NOISE * 4);
  for (let y = 0; y < NOISE; y += 1) {
    for (let x = 0; x < NOISE; x += 1) {
      const k = (y * NOISE + x) * 4;
      d[k] = Math.round(tileFbm(x, y, 4, 4, 11) * 255);
      d[k + 1] = Math.round(tileFbm(x, y, 8, 3, 23) * 255);
      d[k + 2] = Math.round((tilePuffs(x, y, 10, 37) * 0.7 + tileFbm(x, y, 16, 2, 41) * 0.3) * 255);
      d[k + 3] = Math.round(tileFbm(x, y, 32, 3, 53) * 255);
    }
  }
  return d;
}

// ------------------------------------------------------------------ landscape

export class Landscape {
  readonly group = new THREE.Group();
  readonly split: DepthSplit;
  /** Uniforms shared by the terrain materials and the clouds. */
  readonly uniforms: Record<string, THREE.IUniform>;
  private readonly farCam = new THREE.PerspectiveCamera();
  private readonly frustum = new THREE.Frustum();
  private readonly m4 = new THREE.Matrix4();
  private readonly chunks: { mesh: THREE.Mesh; sphere: THREE.Sphere }[] = [];
  private readonly noise: Uint8Array;
  private readonly wind = new THREE.Vector2(1800, -900);
  private sunLight = 1;
  /** Altitude (m above sea level) of game y = 0. */
  readonly base: number;
  /** Added to the build's heights to put them in game y. */
  private readonly lift: number;
  /** Real-world size (m) of each detail layer's tile. */
  private readonly tiles: number[];
  readonly regions: RegionMeta[];
  readonly clouds: THREE.Mesh;

  private constructor(o: LandscapeOptions, meta: TerrainMeta, bin: ArrayBuffer, tex: Record<string, Tex>, trees: Float32Array | null) {
    this.split = new DepthSplit(o.renderer);
    // The build stores heights above meta.base; the game's y = 0 is the ground's datum.
    this.base = o.datum;
    this.lift = meta.base - o.datum;
    this.tiles = meta.detail?.layers.map((l) => l.tile) ?? [];
    this.regions = meta.regions;
    this.group.name = 'landscape';
    const region = (name: string) => {
      const r = meta.regions.find((q) => q.name === name)!;
      return new THREE.Vector4(r.x0, r.z0, 1 / r.size[0], 1 / r.size[1]);
    };
    this.noise = cloudNoise();
    const noiseTex = new THREE.DataTexture(this.noise, NOISE, NOISE, THREE.RGBAFormat);
    noiseTex.wrapS = noiseTex.wrapT = THREE.RepeatWrapping;
    noiseTex.minFilter = THREE.LinearMipmapLinearFilter;
    noiseTex.magFilter = THREE.LinearFilter;
    noiseTex.generateMipmaps = true;
    noiseTex.needsUpdate = true;
    this.uniforms = {
      uFarProj: { value: new THREE.Matrix4() },
      uSunDir: o.sky.uSunDir,
      uZenith: o.sky.uZenith,
      uHorizon: o.sky.uHorizon,
      uHorizonAway: o.sky.uHorizonAway,
      uSunColor: o.sky.uSunColor,
      uSunVisible: o.sky.uSunVisible,
      uHaze: { value: 3e-5 },
      uSunLight: { value: 1 },
      uEnvIntensity: { value: 0.8 },
      tCloudNoise: { value: noiseTex },
      uWind: { value: this.wind },
      uCloudCover: { value: 0.3 },
      tAlb0: { value: tex.innerA }, tAlb1: { value: tex.midA }, tAlb2: { value: tex.outerA },
      tNor0: { value: tex.innerN }, tNor1: { value: tex.midN }, tNor2: { value: tex.outerN },
      tData1: { value: tex.midD }, tData2: { value: tex.outerD },
      tDetail: { value: tex.detail ?? null },
      uReg0: { value: region('inner') }, uReg1: { value: region('mid') }, uReg2: { value: region('outer') },
    };
    const lod = o.quality === 'low' ? 'low' : 'high';
    const inner = this.geometry(bin, meta.meshes.inner);
    const outer = this.geometry(bin, meta.meshes.outer);
    this.addChunks(inner, meta.meshes.inner.chunks[lod], terrainMaterial('inner', this.uniforms, this.base, this.tiles));
    this.addChunks(outer, meta.meshes.outer.chunks[lod], terrainMaterial('outer', this.uniforms, this.base, this.tiles));
    this.group.add(this.nearRing(inner, meta.meshes.inner, o.groundHeight));
    this.clouds = this.cloudDeck();
    this.group.add(this.clouds);
    if (trees) this.group.add(landscapeTrees(trees, this.lift, this.uniforms, this.base));
  }

  /** Loads the landscape (about 25 MB); rejects if a file is missing, so the caller can keep its old backdrop. */
  static async load(o: LandscapeOptions): Promise<Landscape> {
    const res = await fetch(assetUrl(`${DIR}terrain.json`));
    if (!res.ok) throw new Error(`${res.status} terrain.json`);
    const meta = (await res.json()) as TerrainMeta;
    const ext = o.renderer.extensions;
    const bc1 = ext.has('WEBGL_compressed_texture_s3tc') && ext.has('WEBGL_compressed_texture_s3tc_srgb');
    const bc5 = ext.has('EXT_texture_compression_rgtc');
    // Low: the 1024 px level and below (a quarter of the memory).
    const skip = o.quality === 'low' ? 1 : 0;
    const albedo = (n: string) => (bc1 ? loadCompressed(assetUrl(`${DIR}${n}-albedo.bc1`), true, skip) : loadPlain(assetUrl(`${DIR}${n}-albedo.jpg`), true));
    const normal = (n: string) => (bc5 ? loadCompressed(assetUrl(`${DIR}${n}-normal.bc5`), false, skip) : loadPlain(assetUrl(`${DIR}${n}-normal.png`), false));
    const data = (n: string) => loadPlain(assetUrl(`${DIR}${n}-data.png`), false);
    const [bin, trees, detail, innerA, midA, outerA, innerN, midN, outerN, midD, outerD] = await Promise.all([
      fetch(assetUrl(`${DIR}terrain.bin`)).then((r) => {
        if (!r.ok) throw new Error(`${r.status} terrain.bin`);
        return r.arrayBuffer();
      }),
      // The forest round the campus is optional (the landscape stands without it).
      meta.trees ? fetch(assetUrl(`${DIR}${meta.trees.file}`)).then((r) => (r.ok ? r.arrayBuffer() : null)).catch(() => null) : Promise.resolve(null),
      meta.detail ? detailTexture(assetUrl(`${DIR}${meta.detail.file}`), meta.detail.size, meta.detail.layers.length).catch(() => null) : Promise.resolve(null),
      albedo('inner'), albedo('mid'), albedo('outer'), normal('inner'), normal('mid'), normal('outer'), data('mid'), data('outer'),
    ]);
    const tex: Record<string, Tex> = { innerA, midA, outerA, innerN, midN, outerN, midD, outerD };
    for (const t of Object.values(tex)) finish(t);
    if (detail) tex.detail = detail;
    return new Landscape(o, meta, bin as ArrayBuffer, tex, trees ? new Float32Array(trees as ArrayBuffer) : null);
  }

  private geometry(bin: ArrayBuffer, m: MeshMeta): THREE.BufferGeometry {
    const n = m.vertexCount;
    const dv = new DataView(bin, m.positions, n * 6);
    const pos = new Float32Array(n * 3);
    for (let k = 0; k < n; k += 1) {
      pos[k * 3] = -m.half + dv.getUint16(k * 6, true) * m.step;
      pos[k * 3 + 1] = dv.getInt16(k * 6 + 4, true) / 4 + this.lift;
      pos[k * 3 + 2] = -m.half + dv.getUint16(k * 6 + 2, true) * m.step;
    }
    let count = 0;
    for (const c of [...m.chunks.high, ...m.chunks.low]) count = Math.max(count, c.start + c.count);
    const index = new Uint32Array(bin.slice(m.indices, m.indices + count * 4));
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setIndex(new THREE.BufferAttribute(index, 1));
    return g;
  }

  /** One mesh per bearing chunk, sharing the geometry's buffers, culled against the far frustum. */
  private addChunks(g: THREE.BufferGeometry, chunks: { start: number; count: number }[], mat: THREE.Material): void {
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const index = g.getIndex()!;
    for (const c of chunks) {
      if (!c.count) continue;
      const part = new THREE.BufferGeometry();
      part.setAttribute('position', pos);
      part.setIndex(index);
      part.setDrawRange(c.start, c.count);
      const box = new THREE.Box3();
      const v = new THREE.Vector3();
      for (let i = c.start; i < c.start + c.count; i += 1) box.expandByPoint(v.fromBufferAttribute(pos, index.getX(i)));
      const sphere = box.getBoundingSphere(new THREE.Sphere());
      part.boundingSphere = sphere;
      const mesh = new THREE.Mesh(part, mat);
      mesh.name = 'landscape-far';
      mesh.frustumCulled = false;
      mesh.matrixAutoUpdate = false;
      mesh.renderOrder = 900;
      this.inFarBand(mesh);
      this.group.add(mesh);
      this.chunks.push({ mesh, sphere });
    }
  }

  /**
   * The terrain just outside the campus's ground, drawn with the campus (same depth band, same fog, its shadows):
   * the inner mesh's triangles from NEAR_HOLE to NEAR_OUT (square). Under the campus's ground it sinks out of
   * sight; over the 40 m outside it, it rises from the ground's own edge to the real terrain.
   */
  private nearRing(g: THREE.BufferGeometry, m: MeshMeta, groundHeight: (x: number, z: number) => number): THREE.Mesh {
    const pos = g.getAttribute('position') as THREE.BufferAttribute;
    const src = g.getIndex()!;
    const cheb = (i: number) => Math.max(Math.abs(pos.getX(i)), Math.abs(pos.getZ(i)));
    const tris: number[] = [];
    for (const c of m.chunks.high) {
      for (let i = c.start; i < c.start + c.count; i += 3) {
        const a = src.getX(i), b = src.getX(i + 1), d = src.getX(i + 2);
        const far = Math.max(cheb(a), cheb(b), cheb(d));
        if (far <= NEAR_OUT && far > NEAR_HOLE) tris.push(a, b, d);
      }
    }
    const lim = GROUND_HALF - 0.05;
    const done = new Set<number>();
    for (const i of tris) {
      if (done.has(i)) continue;
      done.add(i);
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const c = cheb(i);
      if (c > GROUND_HALF + 40) continue;
      const edge = groundHeight(THREE.MathUtils.clamp(x, -lim, lim), THREE.MathUtils.clamp(z, -lim, lim));
      if (c < GROUND_HALF) pos.setY(i, edge - 1.5);
      else pos.setY(i, THREE.MathUtils.lerp(edge, pos.getY(i), THREE.MathUtils.smoothstep(c, GROUND_HALF, GROUND_HALF + 40)));
    }
    pos.needsUpdate = true;
    const ring = new THREE.BufferGeometry();
    ring.setAttribute('position', pos);
    ring.setIndex(tris);
    ring.computeBoundingSphere();
    const mesh = new THREE.Mesh(ring, terrainMaterial('near', this.uniforms, this.base, this.tiles));
    mesh.name = 'landscape-near';
    mesh.matrixAutoUpdate = false;
    mesh.receiveShadow = true;
    return mesh;
  }

  /** The cumulus deck: a curved sheet at cloud base, 220 km across, drawn first among the see-through things. */
  private cloudDeck(): THREE.Mesh {
    const g = new THREE.PlaneGeometry(220000, 220000, 96, 96);
    g.rotateX(Math.PI / 2);
    g.translate(0, DECK_ALT - this.base, 0);
    const m = new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader: /* glsl */ `
        uniform mat4 uFarProj;
        varying vec3 vWorld;
        void main() {
          vec3 p = position;
          vec2 dc = p.xz - cameraPosition.xz;
          p.y -= dot( dc, dc ) * ${CURVE};
          vWorld = p;
          gl_Position = uFarProj * viewMatrix * vec4( p, 1.0 );
        }`,
      fragmentShader: /* glsl */ `
        ${SKY_GLSL}
        ${CLOUD_GLSL}
        ${GROUND_GLSL}
        uniform float uHaze;
        uniform float uSunLight;
        varying vec3 vWorld;
        void main() {
          vec3 ray = vWorld - cameraPosition;
          float dist = length( ray );
          vec3 V = ray / dist;
          vec2 p = vWorld.xz;
          float ground = hcGroundAlt( p );
          // More cloud over the hills and the range (afternoon build-ups), none inside the rock it meets.
          float oro = 0.22 * smoothstep( 1300.0, 4500.0, ground );
          float dens = hcCloudDensity( p, oro ) * smoothstep( 0.0, 220.0, ${DECK_ALT.toFixed(1)} - ground );
          float far = length( p - cameraPosition.xz );
          dens *= 1.0 - smoothstep( 60000.0, 100000.0, far );
          if ( dens < 0.004 ) discard;
          // Self-shadow: thick cloud between this point and the sun darkens it.
          vec2 toSun = normalize( uSunDir.xz + vec2( 1e-4 ) ) * 380.0;
          float occ = hcCloudDensity( p + toSun, oro );
          float up = smoothstep( -0.04, 0.1, uSunDir.y );
          vec3 skyLight = mix( uZenith, hcHorizon( V ), 0.6 );
          vec3 col = skyLight * ( 1.2 - 0.5 * dens );
          // Seen from below the bases are in shade; farther off, low in the sky, their sunlit sides show.
          float side = 1.0 - smoothstep( 0.04, 0.45, V.y );
          float fwd = pow( max( dot( V, uSunDir ), 0.0 ), 6.0 ) * ( 1.0 - dens );
          col += uSunColor * uSunLight * up * ( ( 0.25 + 0.75 * side ) * ( 1.0 - 0.65 * occ ) * 0.6 + fwd * 1.4 );
          float a0 = cameraPosition.y + ${this.base.toFixed(1)};
          col = hcAerial( col, V, dist, a0, ${DECK_ALT.toFixed(1)}, uHaze );
          gl_FragColor = vec4( col, dens );
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    m.name = 'landscape-clouds';
    const mesh = new THREE.Mesh(g, m);
    mesh.name = 'landscape-clouds';
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    mesh.renderOrder = -1000;
    this.inFarBand(mesh);
    return mesh;
  }

  /**
   * The far projection for `camera` as it is now (its fov, aspect and zoom with the far band's near and far planes),
   * and which chunks it can see. update() calls it; so does the scene's onBeforeRender (main.ts), inside the
   * render with the camera being drawn, so a camera moved or re-zoomed after update() (a film, a probe) still
   * gets a landscape that matches the campus.
   */
  project(camera: THREE.PerspectiveCamera): void {
    camera.updateMatrixWorld();
    const f = this.farCam;
    f.fov = camera.fov;
    f.aspect = camera.aspect;
    f.zoom = camera.zoom;
    f.near = FAR_NEAR;
    f.far = FAR_FAR;
    f.updateProjectionMatrix();
    (this.uniforms.uFarProj.value as THREE.Matrix4).copy(f.projectionMatrix);
    this.frustum.setFromProjectionMatrix(this.m4.multiplyMatrices(f.projectionMatrix, camera.matrixWorldInverse));
    for (const c of this.chunks) c.mesh.visible = this.frustum.intersectsSphere(c.sphere);
  }

  /**
   * Each frame before the render: the far projection (project()), the clouds' drift, and the sky state the haze and
   * clouds follow (fog density, cloud cover 0..1, the sun's strength).
   */
  update(camera: THREE.PerspectiveCamera, dt: number, fogDensity: number, cover: number, sunIntensity: number, envIntensity: number): void {
    this.project(camera);
    // The pattern moves with the wind (texture coordinates are world position plus this offset).
    this.wind.addScaledVector(WIND, -dt);
    this.uniforms.uHaze.value = fogDensity * 0.03;
    this.uniforms.uCloudCover.value = THREE.MathUtils.clamp(cover * 0.95, 0, 1);
    this.uniforms.uSunLight.value = sunIntensity / 3.8;
    this.uniforms.uEnvIntensity.value = envIntensity;
  }

  /**
   * Share of the sun's light reaching (x, y, z) through the clouds (1 = clear sky): the same density the shader
   * draws, sampled where the sun's ray from that point crosses the cloud base. Smoothed over a few seconds.
   */
  sunThroughClouds(x: number, y: number, z: number, sunDir: THREE.Vector3, dt: number): number {
    const up = Math.max(sunDir.y, 0.04);
    const lift = Math.max(0, DECK_ALT - (y + this.base));
    const px = x + (sunDir.x / up) * lift;
    const pz = z + (sunDir.z / up) * lift;
    const cov = this.uniforms.uCloudCover.value as number;
    const lo = 0.7 + (0.36 - 0.7) * cov;
    const t = THREE.MathUtils.clamp((this.cloudShape(px, pz) - lo) / 0.13, 0, 1);
    const dens = t * t * (3 - 2 * t) * THREE.MathUtils.smoothstep(sunDir.y, -0.02, 0.08);
    const want = 1 - CLOUD_SHADE * dens;
    this.sunLight += (want - this.sunLight) * (1 - Math.exp(-dt / 1.5));
    return this.sunLight;
  }

  /** CPU copy of hcCloudShape (bilinear on the noise's full-size level). */
  private cloudShape(x: number, z: number): number {
    const w = this.wind;
    const tap = (u: number, v: number, ch: number) => {
      const fx = (((u * NOISE) % NOISE) + NOISE) % NOISE - 0.5;
      const fy = (((v * NOISE) % NOISE) + NOISE) % NOISE - 0.5;
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      const tx = fx - ix;
      const ty = fy - iy;
      const at = (i: number, j: number) => this.noise[((((j % NOISE) + NOISE) % NOISE) * NOISE + (((i % NOISE) + NOISE) % NOISE)) * 4 + ch] / 255;
      return (at(ix, iy) * (1 - tx) + at(ix + 1, iy) * tx) * (1 - ty) + (at(ix, iy + 1) * (1 - tx) + at(ix + 1, iy + 1) * tx) * ty;
    };
    const qx = x + w.x;
    const qz = z + w.y;
    return tap(qx / 26000, qz / 26000, 0) * 0.42 + tap(qx / 9000 + 0.31, qz / 9000 + 0.77, 1) * 0.36
      + tap(qx / 3000 + 0.53, qz / 3000 + 0.19, 2) * 0.17 + tap((x + w.x * 1.25) / 800, (z + w.y * 1.25) / 800, 3) * 0.05;
  }

  /** Puts an object (the sky, the clouds, the far terrain) in the landscape's depth band. */
  inFarBand(o: THREE.Object3D): void {
    o.onBeforeRender = this.split.far;
    o.onAfterRender = this.split.near;
  }
}

/**
 * The terrain's material: three's standard lighting (the sun, the sky's image light) on the surface's measured
 * albedo and normals, with moving cloud shadows. `near` is the ring drawn with the campus; `inner` and `outer`
 * draw in the far band (inner, the finer mesh, is pulled 1.5% toward the camera along each sight line so it wins
 * where the two overlap: the picture doesn't move, only the depth).
 */
function terrainMaterial(kind: 'near' | 'inner' | 'outer', U: Record<string, THREE.IUniform>, base: number, tiles: number[]): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ roughness: 0.95, metalness: 0 });
  m.name = `landscape-${kind}`;
  m.defines = { HC_TERRAIN: '' } as Record<string, string>;
  if (kind !== 'near') m.defines.HC_FAR = '';
  if (kind === 'inner') m.defines.HC_PULL = '';
  if (kind === 'outer') m.defines.HC_OUTER = '';
  if (kind !== 'outer' && U.tDetail.value && tiles.length >= 3) m.defines.HC_DETAIL = '';
  m.customProgramCacheKey = () => `hc-landscape-${kind}`;
  const B = base.toFixed(1);
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, U);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', `#include <common>\nuniform mat4 uFarProj;\nvarying vec3 vTerrain;`)
      .replace('#include <beginnormal_vertex>', 'vec3 objectNormal = vec3( 0.0, 1.0, 0.0 );')
      .replace('#include <begin_vertex>', `vec3 transformed = vec3( position );
vTerrain = transformed;
vec2 hcDc = transformed.xz - cameraPosition.xz;
transformed.y -= dot( hcDc, hcDc ) * ${CURVE};`)
      .replace('#include <project_vertex>', `#include <project_vertex>
#ifdef HC_PULL
  mvPosition.xyz *= 0.985;
#endif
#ifdef HC_FAR
  gl_Position = uFarProj * mvPosition;
#endif`);
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', `#include <common>
varying vec3 vTerrain;
uniform sampler2D tAlb0, tAlb1, tAlb2, tNor0, tNor1, tNor2;
#ifdef HC_DETAIL
uniform sampler2DArray tDetail;
#endif
uniform float uHaze;
${SKY_GLSL}
${CLOUD_GLSL}
${GROUND_GLSL}
vec3 hcN( vec2 rg ) { vec2 xz = rg * 2.0 - 1.0; return vec3( xz.x, sqrt( max( 0.0, 1.0 - dot( xz, xz ) ) ), xz.y ); }
vec3 hcNormal; float hcRough; float hcCloud;`)
      .replace('#include <map_fragment>', `{
  vec2 p = vTerrain.xz;
#ifdef HC_OUTER
  // The outer mesh's coarse triangles (in valleys hidden from campus) can reach kilometres into the inner mesh's
  // square: there, only the inner mesh draws.
  if ( max( abs( p.x ), abs( p.y ) ) < ${OUTER_CLIP.toFixed(1)} ) discard;
#endif
  vec2 u0 = ( p - uReg0.xy ) * uReg0.zw;
  vec2 u1 = ( p - uReg1.xy ) * uReg1.zw;
  vec2 u2 = ( p - uReg2.xy ) * uReg2.zw;
  float w0 = hcEdge( u0 );
  float w1 = hcEdge( u1 ) * ( 1.0 - w0 );
  float w2 = 1.0 - w0 - w1;
  // Only the regions that show here are read (gradients taken outside the branches, for the mip level).
  vec3 alb = vec3( 0.0 );
  vec3 n = vec3( 0.0 );
  vec2 g0x = dFdx( u0 ), g0y = dFdy( u0 ), g1x = dFdx( u1 ), g1y = dFdy( u1 ), g2x = dFdx( u2 ), g2y = dFdy( u2 );
  if ( w0 > 0.0 ) {
    alb += textureGrad( tAlb0, u0, g0x, g0y ).rgb * w0;
    n += hcN( textureGrad( tNor0, u0, g0x, g0y ).rg ) * w0;
  }
  if ( w1 > 0.0 ) {
    alb += textureGrad( tAlb1, u1, g1x, g1y ).rgb * w1;
    n += hcN( textureGrad( tNor1, u1, g1x, g1y ).rg ) * w1;
  }
  if ( w2 > 0.0 ) {
    alb += textureGrad( tAlb2, u2, g2x, g2y ).rgb * w2;
    n += hcN( textureGrad( tNor2, u2, g2x, g2y ).rg ) * w2;
  }
  hcNormal = normalize( n );
#ifdef HC_DETAIL
  // Close up (within about 2 km), the ground's texture from Poly Haven's aerial scans: rock on steep ground, grass
  // and rock where the satellite sees green, bare earth on the fields. Luminance and relief only; the colour stays
  // the satellite's.
  float hcNear = 1.0 - smoothstep( 700.0, 2200.0, length( vViewPosition ) );
  if ( hcNear > 0.0 ) {
    // Each layer read twice, the second rotated and 2.7 times larger, so its repeat doesn't show.
    vec2 q = mat2( 0.8, 0.6, -0.6, 0.8 ) * p / 2.7 + 37.0;
    float steep = smoothstep( 0.85, 0.62, hcNormal.y );
    float green = smoothstep( 1.0, 1.25, alb.g / max( alb.r, 1e-3 ) );
    vec4 det = vec4( 0.0 );
    for ( int k = 0; k < 3; k ++ ) {
      float w = k == 0 ? steep : k == 1 ? ( 1.0 - steep ) * green : ( 1.0 - steep ) * ( 1.0 - green );
      float tile = k == 0 ? ${tiles[0].toFixed(1)} : k == 1 ? ${tiles[1].toFixed(1)} : ${tiles[2].toFixed(1)};
      vec2 u1 = p / tile, u2 = q / tile;
      det += w * 0.5 * ( textureGrad( tDetail, vec3( u1, float( k ) ), dFdx( u1 ), dFdy( u1 ) ) + textureGrad( tDetail, vec3( u2, float( k ) ), dFdx( u2 ), dFdy( u2 ) ) );
    }
    alb *= mix( 1.0, det.r * 2.0, hcNear * 0.65 );
    vec2 dn = ( det.gb * 2.0 - 1.0 ) * hcNear * 0.5;
    hcNormal = normalize( hcNormal + vec3( dn.x, 0.0, -dn.y ) );
  }
#endif
  float snow = smoothstep( 0.3, 0.55, min( alb.r, alb.b ) );
  hcRough = mix( 0.95, 0.62, snow );
  diffuseColor.rgb *= alb;
  // Cloud shadow: the cloud where the sun's ray from here crosses the cloud base.
  float alt = vTerrain.y + ${B};
  float up = max( uSunDir.y, 0.04 );
  vec2 at = p + uSunDir.xz / up * max( ${DECK_ALT.toFixed(1)} - alt, 0.0 );
  hcCloud = 1.0 - ${CLOUD_SHADE.toFixed(2)} * hcCloudCoarse( at, 0.22 * smoothstep( 1300.0, 4500.0, alt ) ) * step( alt, ${DECK_ALT.toFixed(1)} );
}`)
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
normal = normalize( ( viewMatrix * vec4( hcNormal, 0.0 ) ).xyz );`)
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = hcRough;')
      .replace('#include <lights_fragment_begin>', THREE.ShaderChunk.lights_fragment_begin.replace(
        'getDirectionalLightInfo( directionalLight, directLight );',
        'getDirectionalLightInfo( directionalLight, directLight );\n\t\tdirectLight.color *= ( UNROLLED_LOOP_INDEX == 0 ? hcCloud : 1.0 );',
      ))
      .replace('#include <tonemapping_fragment>', `${landscapeAerial(B, 'vTerrain.y')}\n#include <tonemapping_fragment>`)
      .replace('#include <fog_fragment>', LANDSCAPE_CAMPUS_FOG);
  };
  return m;
}
