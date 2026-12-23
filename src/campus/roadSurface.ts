// The road's paint and wear, laid on the asphalt as decals (the asphalt itself is a layer of the ground's
// material, world.ts): road markings, tyre-polished wheel paths along each lane, and scattered cracks, tar-sealed
// cracks, alligator cracking, repair patches, potholes, ravelled patches, oil stains, skid marks and dust washed in
// from the verge. Two merged meshes (a draw call each), draped on the ground a centimetre up with a polygon offset so
// they never fight it, under the race's own paint (2.5 cm up, raceTrack.ts). Visual only: nothing here collides.
//
// Markings as the campus tour video shows them: the relaid campus roads (paint.ts newAsphaltAt: the gate road, the
// loop round the IOE fountain, the east ring road) have a solid yellow line along each edge and no centre line, and
// so does the lawn in front of the Administration where the forecourt's asphalt meets it; the old campus roads have
// no markings at all, and more wear (patches, potholes, ravelling, cracks); the town roads outside the wall keep their
// off-white centre and edge lines.
//
// The textures are drawn here at load (no downloads): one worn-paint strip that repeats along the road, and one
// atlas of the spot decals with its own roughness and relief.

import * as THREE from 'three';
import { DATA, WORLD_HALF, findArea, pointInPoly, segDist, type LineData, type Pt } from './geo.ts';
import { CLS, type CampusGround } from './ground.ts';
import { fountainIsland, isAsphalt, nearFountainIsland, newAsphaltAt, oldAsphaltAt } from './paint.ts';
import { mulberry32, type Rng } from '../world/rng.ts';

export interface RoadDecals {
  group: THREE.Group;
  /** How wet the road is (0..1): paint and patches darken and turn glossy with the asphalt. */
  setWet(f: number): void;
}

export interface RoadDecalOptions {
  /** Relief (normal map) on the spot decals: off on phones, as on the ground. */
  relief: boolean;
  /** Atlas size (px): 1024 on desktop, 512 on phones. */
  atlas: number;
  /** Manhole covers (world.ts props): no decal on top of one. */
  avoid: { x: number; z: number }[];
}

/** Paint and wear sit this far above the ground (m): above it, below the race's start line and grid. */
const LIFT_LINES = 0.012;
const LIFT_SPOTS = 0.009;
/** Metres of road per repeat of the paint texture (markings), and of its stretched copy on the wheel paths. */
const PAINT_REPEAT = 6;
const POLISH_REPEAT = 37;
/** Off-white road paint, a little warm (not pure white). */
const PAINT = [0xd8, 0xd4, 0xc8];
/** The campus's yellow edge lines (vertex colour over the worn paint). */
const YELLOW = [1.0, 0.74, 0.12] as const;
/**
 * Wear per kind of road: cumulative chances, at each spot, of a crack, sealed crack, alligator cracking, repair
 * patch, oil stain, skid marks, silt, pothole and ravelled patch (spots every 6-12 m; 3-7 m on the old roads).
 */
const WEAR: Record<'fresh' | 'old' | 'town', readonly number[]> = {
  fresh: [0.03, 0.05, 0.05, 0.08, 0.16, 0.18, 0.26, 0.26, 0.26],
  town: [0.14, 0.2, 0.25, 0.32, 0.42, 0.45, 0.53, 0.53, 0.53],
  old: [0.12, 0.17, 0.25, 0.45, 0.49, 0.49, 0.56, 0.66, 0.84],
};

// ==================================================================== a mapped road as a path

class Path {
  readonly pts: Pt[];
  readonly s: number[] = [0];
  readonly len: number;
  constructor(pts: Pt[]) {
    this.pts = pts;
    for (let i = 1; i < pts.length; i += 1) this.s.push(this.s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    this.len = this.s[this.s.length - 1];
  }

  private point(d: number): [number, number] {
    const s = this.s;
    d = Math.min(this.len, Math.max(0, d));
    let lo = 0;
    let hi = s.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (s[m] <= d) lo = m;
      else hi = m;
    }
    const t = (d - s[lo]) / Math.max(1e-6, s[hi] - s[lo]);
    const a = this.pts[lo];
    const b = this.pts[hi];
    return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t];
  }

  /** Point and unit direction at `d` metres along; the direction is smoothed over 3 m so offsets round the corners. */
  at(d: number): { x: number; z: number; dx: number; dz: number } {
    const [x, z] = this.point(d);
    const a = this.point(d - 1.5);
    const b = this.point(d + 1.5);
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return { x, z, dx: (b[0] - a[0]) / l, dz: (b[1] - a[1]) / l };
  }
}

interface Road {
  l: LineData;
  path: Path;
  half: number;
}

/**
 * The asphalt roads' segments on a coarse grid: is a point inside a road crossing this one (a junction)? A road
 * running the same way doesn't count: the map splits one road into several pieces end to end, and the markings
 * carry on across the joins.
 */
class Junctions {
  private cells = new Map<number, { a: Pt; b: Pt; ux: number; uz: number; half: number; road: Road }[]>();
  private static readonly C = 16;
  private key(ix: number, iz: number): number {
    return (ix + 512) * 1024 + iz + 512;
  }

  constructor(roads: Road[]) {
    const C = Junctions.C;
    for (const road of roads) {
      const p = road.l.pts;
      for (let i = 0; i + 1 < p.length; i += 1) {
        const r = road.half + 2;
        const len = Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]) || 1;
        const ux = (p[i + 1][0] - p[i][0]) / len;
        const uz = (p[i + 1][1] - p[i][1]) / len;
        const x0 = Math.floor((Math.min(p[i][0], p[i + 1][0]) - r) / C);
        const x1 = Math.floor((Math.max(p[i][0], p[i + 1][0]) + r) / C);
        const z0 = Math.floor((Math.min(p[i][1], p[i + 1][1]) - r) / C);
        const z1 = Math.floor((Math.max(p[i][1], p[i + 1][1]) + r) / C);
        for (let ix = x0; ix <= x1; ix += 1) {
          for (let iz = z0; iz <= z1; iz += 1) {
            const k = this.key(ix, iz);
            let list = this.cells.get(k);
            if (!list) this.cells.set(k, (list = []));
            list.push({ a: p[i], b: p[i + 1], ux, uz, half: road.half, road });
          }
        }
      }
    }
  }

  /** Within `margin` metres of the edge of a road other than `self` (or inside it) that crosses direction (dx, dz) at over 30°. */
  near(x: number, z: number, self: Road, margin: number, dx: number, dz: number): boolean {
    const list = this.cells.get(this.key(Math.floor(x / Junctions.C), Math.floor(z / Junctions.C)));
    if (!list) return false;
    for (const s of list) {
      if (s.road === self || Math.abs(dx * s.uz - dz * s.ux) < 0.5) continue;
      if (segDist(x, z, s.a, s.b).d < s.half + margin) return true;
    }
    return false;
  }
}

// ==================================================================== geometry

/** Vertices, UVs and RGBA colours (alpha fades a decal) of one merged decal mesh. */
class Builder {
  pos: number[] = [];
  uv: number[] = [];
  col: number[] = [];
  idx: number[] = [];
  private ground: CampusGround;
  private lift: number;
  constructor(ground: CampusGround, lift: number) {
    this.ground = ground;
    this.lift = lift;
  }

  private vert(x: number, z: number, u: number, v: number, r: number, a: number, rgb?: readonly [number, number, number]): number {
    this.pos.push(x, this.ground.heightAt(x, z) + this.lift, z);
    this.uv.push(u, v);
    if (rgb) this.col.push(r * rgb[0], r * rgb[1], r * rgb[2], a);
    else this.col.push(r, r, r, a);
    return this.pos.length / 3 - 1;
  }

  /**
   * A strip along `path` from d0 to d1, its middle `off` metres left of the road's line, `hw` either side; texture u
   * is metres / `rep`, v runs v0 → v1 across. Tone `r` and alpha a0 → a1 across, and a paint colour (`rgb`, white
   * without it). It breaks where a bend is too tight for its offset (the inside edge would fold over).
   */
  strip(path: Path, d0: number, d1: number, off: number, hw: number, rep: number, v0: number, v1: number, r: number, a0: number, a1: number, step = 1.5, rgb?: readonly [number, number, number]): void {
    const n = Math.max(1, Math.ceil((d1 - d0) / step));
    let prev: [number, number] | null = null;
    let last: { dx: number; dz: number } | null = null;
    for (let i = 0; i <= n; i += 1) {
      const d = d0 + ((d1 - d0) * i) / n;
      const p = path.at(d);
      // Turning by more than the step allows at this offset: start a new piece.
      if (last) {
        const turn = Math.abs(Math.atan2(last.dx * p.dz - last.dz * p.dx, last.dx * p.dx + last.dz * p.dz));
        if (turn * (Math.abs(off) + hw) > ((d1 - d0) / n) * 0.7) prev = null;
      }
      last = p;
      const nx = -p.dz;
      const nz = p.dx;
      const u = d / rep;
      const a = this.vert(p.x + nx * (off - hw), p.z + nz * (off - hw), u, v0, r, a0, rgb);
      const b = this.vert(p.x + nx * (off + hw), p.z + nz * (off + hw), u, v1, r, a1, rgb);
      // Wound to face up (a is the strip's left edge, b its right, walking along the road).
      if (prev) this.idx.push(prev[0], prev[1], a, prev[1], b, a);
      prev = [a, b];
    }
  }

  /** A rectangle `len` × `wid` m centred on (x, z), its length along angle `ang`, showing atlas rect `t` (u0, v0, u1, v1), draped in 1 m cells. */
  quad(x: number, z: number, ang: number, len: number, wid: number, t: readonly [number, number, number, number], r: number, alpha: number): void {
    const dx = Math.cos(ang);
    const dz = Math.sin(ang);
    const nu = Math.max(1, Math.ceil(len));
    const nv = Math.max(1, Math.ceil(wid));
    const base = this.pos.length / 3;
    for (let j = 0; j <= nv; j += 1) {
      for (let i = 0; i <= nu; i += 1) {
        const a = (i / nu - 0.5) * len;
        const b = (j / nv - 0.5) * wid;
        this.vert(x + dx * a - dz * b, z + dz * a + dx * b, t[0] + (t[2] - t[0]) * (i / nu), t[1] + (t[3] - t[1]) * (j / nv), r, alpha);
      }
    }
    for (let j = 0; j < nv; j += 1) {
      for (let i = 0; i < nu; i += 1) {
        const a = base + j * (nu + 1) + i;
        const c = a + nu + 1;
        this.idx.push(a, c, a + 1, a + 1, c, c + 1);
      }
    }
  }

  mesh(mat: THREE.Material, name: string, order: number): THREE.Mesh | null {
    if (!this.idx.length) return null;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    // Four components: three.js multiplies the texture's alpha by it (worn dashes, faded decals).
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 4));
    g.setIndex(this.idx);
    g.computeVertexNormals();
    const m = new THREE.Mesh(g, mat);
    m.name = name;
    m.receiveShadow = true;
    m.castShadow = false;
    m.renderOrder = order;
    return m;
  }
}

// ==================================================================== textures

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Value noise on a lattice that wraps every `px` cells in x (so a strip can repeat along the road). */
function periodicNoise(seed: number) {
  const h = (ix: number, iy: number) => {
    let n = Math.imul(ix, 374761393) + Math.imul(iy, 668265263) + Math.imul(seed, 1442695041);
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  return (x: number, y: number, px: number) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const fx = x - ix;
    const fy = y - iy;
    const sx = fx * fx * (3 - 2 * fx);
    const sy = fy * fy * (3 - 2 * fy);
    const w = (i: number) => ((i % px) + px) % px;
    const a = h(w(ix), iy);
    const b = h(w(ix + 1), iy);
    const c = h(w(ix), iy + 1);
    const d = h(w(ix + 1), iy + 1);
    return (a * (1 - sx) + b * sx) * (1 - sy) + (c * (1 - sx) + d * sx) * sy;
  };
}

function dataTex(data: Uint8Array, w: number, h: number, srgb: boolean, repeatU: boolean): THREE.DataTexture {
  const t = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = repeatU ? THREE.RepeatWrapping : THREE.ClampToEdgeWrapping;
  t.wrapT = THREE.ClampToEdgeWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  // Sharp at the low angles a road is seen at: three.js clamps this to the GPU's maximum.
  t.anisotropy = 16;
  t.needsUpdate = true;
  return t;
}

/**
 * Worn road paint, 6 m of it across the texture's width (it repeats along the road), the line's width across its
 * height: off-white, mostly there, worn through in speckles where the stone tops poke out and in patches where
 * tyres cross, ragged at the edges, dusty in places; a little glossier than asphalt. Roughness in a second texture.
 */
function paintTextures(): { map: THREE.DataTexture; rough: THREE.DataTexture } {
  const W = 512;
  const H = 64;
  const col = new Uint8Array(W * H * 4);
  const rough = new Uint8Array(W * H * 4);
  const n1 = periodicNoise(11);
  const n2 = periodicNoise(23);
  const n3 = periodicNoise(37);
  const rng = mulberry32(5);
  for (let y = 0; y < H; y += 1) {
    const v = (y + 0.5) / H;
    for (let x = 0; x < W; x += 1) {
      const u = x / W;
      // Wear: big worn patches (tyres), smaller scuffs, and the aggregate showing through in specks.
      const big = n1(u * 9, v * 1.5, 9);
      const mid = n2(u * 46, v * 5, 46);
      const fine = n3(u * 190, v * 22, 190);
      const wear = big * 0.5 + mid * 0.33 + fine * 0.17;
      let cover = smooth(0.24, 0.5, wear);
      if (rng() < 0.1) cover *= 0.35;
      // Ragged edges across the line.
      const e = 0.09 + (n3(u * 120, 3.3, 120) - 0.5) * 0.08;
      cover *= smooth(0, e, v) * smooth(1, 1 - e, v);
      // Dust and tyre grime on the paint.
      const dirt = smooth(0.45, 0.8, n2(u * 14, v + 7, 14)) * 0.22 + (1 - fine) * 0.06;
      const i = (y * W + x) * 4;
      col[i] = PAINT[0] * (1 - dirt) + 0x8e * dirt;
      col[i + 1] = PAINT[1] * (1 - dirt) + 0x86 * dirt;
      col[i + 2] = PAINT[2] * (1 - dirt) + 0x78 * dirt;
      col[i + 3] = Math.round(255 * 0.93 * cover);
      // Road paint ~0.5-0.6 rough (asphalt ~0.85): dustier spots rougher.
      const r = Math.round(255 * (0.5 + 0.1 * fine + 0.25 * dirt));
      rough[i] = rough[i + 1] = rough[i + 2] = r;
      rough[i + 3] = 255;
    }
  }
  return { map: dataTex(col, W, H, true, true), rough: dataTex(rough, W, H, false, true) };
}

type Rect = readonly [number, number, number, number];
/** Atlas cells in a 1024 px layout: x, y, width, height (scaled to the atlas's size). */
const CELLS = {
  crackA: [0, 0, 512, 256], crackB: [512, 0, 512, 256], alligator: [0, 256, 512, 256], seal: [512, 256, 512, 256],
  patchA: [0, 512, 256, 256], patchB: [256, 512, 256, 256], oilA: [512, 512, 256, 256], pothole: [768, 512, 256, 256],
  skidA: [0, 768, 512, 128], skidB: [0, 896, 512, 128], dustA: [512, 768, 256, 256], ravel: [768, 768, 256, 256],
} as const satisfies Record<string, Rect>;
type Cell = keyof typeof CELLS;

/**
 * The spot decals' atlas: colour with coverage in alpha, roughness, and relief (from a height drawn alongside:
 * cracks sunk, sealant and patch seams raised). Each decal is drawn into four canvases with the same random
 * shapes (colour opaque all over its cell, so its edges never fade toward black; coverage separately).
 */
function atlasTextures(S: number, relief: boolean): { map: THREE.DataTexture; rough: THREE.DataTexture; normal: THREE.DataTexture | null; uv: Record<Cell, Rect> } {
  const k = S / 1024;
  const canvas = (fill: string) => {
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.fillStyle = fill;
    g.fillRect(0, 0, S, S);
    g.lineCap = 'round';
    g.lineJoin = 'round';
    return g;
  };
  const C = canvas('#3a3936');
  const A = canvas('#000');
  const Hh = canvas('rgb(128,128,128)');
  const R = canvas('rgb(225,225,225)');
  const all = [C, A, Hh, R];
  const uv = {} as Record<Cell, Rect>;
  /** Draws `paint` into each canvas, clipped to the cell (with a margin left clear for the mipmaps), with the same random shapes. */
  const cell = (name: Cell, seed: number, base: string, paint: (g: CanvasRenderingContext2D, layer: 'c' | 'a' | 'h' | 'r', rng: Rng, w: number, h: number) => void) => {
    const [x0, y0, w0, h0] = CELLS[name];
    const x = x0 * k;
    const y = y0 * k;
    const w = w0 * k;
    const h = h0 * k;
    const pad = 6 * k;
    uv[name] = [(x + pad) / S, (y + pad) / S, (x + w - pad) / S, (y + h - pad) / S];
    (['c', 'a', 'h', 'r'] as const).forEach((layer, li) => {
      const g = all[li];
      g.save();
      g.beginPath();
      g.rect(x + pad, y + pad, w - pad * 2, h - pad * 2);
      g.clip();
      if (layer === 'c') {
        g.fillStyle = base;
        g.fillRect(x, y, w, h);
      }
      g.translate(x + pad, y + pad);
      paint(g, layer, mulberry32(seed), w - pad * 2, h - pad * 2);
      g.restore();
    });
  };
  /** A wandering line from (x, y) heading `ang` for `len` px (bias back toward `home`), as points. */
  const walk = (rng: Rng, x: number, y: number, ang: number, len: number, jitter: number, home = ang): Pt[] => {
    const pts: Pt[] = [[x, y]];
    const step = 4 * k;
    for (let s = 0; s < len; s += step) {
      ang += (rng() - 0.5) * jitter + (home - ang) * 0.08;
      x += Math.cos(ang) * step;
      y += Math.sin(ang) * step;
      pts.push([x, y]);
    }
    return pts;
  };
  const stroke = (g: CanvasRenderingContext2D, pts: Pt[], width: number, style: string) => {
    g.beginPath();
    pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.lineWidth = width;
    g.strokeStyle = style;
    g.stroke();
  };
  /** Fades the coverage canvas toward a shape's edges: an ellipse filling the cell (soft = how much of it fades). */
  const vignette = (g: CanvasRenderingContext2D, w: number, h: number, soft: number) => {
    g.save();
    g.globalCompositeOperation = 'destination-in';
    g.translate(w / 2, h / 2);
    g.scale(w / 2, h / 2);
    const gr = g.createRadialGradient(0, 0, 0, 0, 0, 1);
    gr.addColorStop(0, 'rgba(0,0,0,1)');
    gr.addColorStop(1 - soft, 'rgba(0,0,0,1)');
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = gr;
    g.fillRect(-1, -1, 2, 2);
    g.restore();
  };

  // A crack with branches: the dark open crack, a dirty halo either side, sunk in the relief.
  const crack = (transverse: boolean) => (g: CanvasRenderingContext2D, layer: 'c' | 'a' | 'h' | 'r', rng: Rng, w: number, h: number) => {
    const main = walk(rng, 0, h * (0.35 + rng() * 0.3), (rng() - 0.5) * 0.3, w, 0.5, 0);
    const branches: Pt[][] = [];
    for (let b = 0; b < 4 + Math.floor(rng() * 4); b += 1) {
      const from = main[Math.floor(rng() * main.length)];
      const ang = (rng() < 0.5 ? -1 : 1) * (0.5 + rng() * 0.8);
      branches.push(walk(rng, from[0], from[1], ang, (25 + rng() * 90) * k, 0.7));
    }
    const core = (transverse ? 2.6 : 2.2) * k;
    for (const [pts, wd] of [[main, core], ...branches.map((p) => [p, core * 0.6] as const)] as const) {
      if (layer === 'c') { stroke(g, pts, wd * 4, '#2e2d2b'); stroke(g, pts, wd, '#121211'); }
      if (layer === 'a') { stroke(g, pts, wd * 4, 'rgba(255,255,255,0.35)'); stroke(g, pts, wd, '#fff'); }
      if (layer === 'h') { stroke(g, pts, wd * 3, 'rgb(112,112,112)'); stroke(g, pts, wd, 'rgb(30,30,30)'); }
      if (layer === 'r') stroke(g, pts, wd * 3, 'rgb(245,245,245)');
    }
    // Faded toward its ends.
    if (layer === 'a') {
      g.save();
      g.globalCompositeOperation = 'destination-in';
      const gr = g.createLinearGradient(0, 0, w, 0);
      gr.addColorStop(0, 'rgba(0,0,0,0)');
      gr.addColorStop(0.12, 'rgba(0,0,0,1)');
      gr.addColorStop(0.88, 'rgba(0,0,0,1)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, w, h);
      g.restore();
    }
  };
  cell('crackA', 101, '#2e2d2b', crack(false));
  cell('crackB', 202, '#2e2d2b', crack(true));
  // Alligator (fatigue) cracking in a wheel path: a net of small polygons, densest in the middle.
  cell('alligator', 303, '#2a2927', (g, layer, rng, w, h) => {
    const step = 26 * k;
    const nx = Math.ceil(w / step) + 1;
    const ny = Math.ceil(h / step) + 1;
    const p: Pt[] = [];
    for (let j = 0; j < ny; j += 1) for (let i = 0; i < nx; i += 1) p.push([i * step + (rng() - 0.5) * step * 0.7, j * step + (rng() - 0.5) * step * 0.7]);
    const edge = (a: Pt, b: Pt) => [a, [(a[0] + b[0]) / 2 + (rng() - 0.5) * step * 0.3, (a[1] + b[1]) / 2 + (rng() - 0.5) * step * 0.3] as Pt, b];
    for (let j = 0; j < ny; j += 1) {
      for (let i = 0; i < nx; i += 1) {
        const a = p[j * nx + i];
        for (const b of [i + 1 < nx ? p[j * nx + i + 1] : null, j + 1 < ny ? p[(j + 1) * nx + i] : null]) {
          if (!b || rng() < 0.12) continue;
          const pts = edge(a, b);
          const wd = 1.6 * k;
          if (layer === 'c') { stroke(g, pts, wd * 3, '#2e2d2b'); stroke(g, pts, wd, '#111110'); }
          if (layer === 'a') { stroke(g, pts, wd * 3, 'rgba(255,255,255,0.3)'); stroke(g, pts, wd, '#fff'); }
          if (layer === 'h') stroke(g, pts, wd, 'rgb(45,45,45)');
          if (layer === 'r') stroke(g, pts, wd * 3, 'rgb(240,240,240)');
        }
      }
    }
    if (layer === 'a') vignette(g, w, h, 0.55);
  });
  // A crack sealed with tar: a glossy black band, a little raised, wandering like the crack under it.
  cell('seal', 404, '#141413', (g, layer, rng, w, h) => {
    const main = walk(rng, 0, h * (0.4 + rng() * 0.2), (rng() - 0.5) * 0.3, w, 0.35, 0);
    const branch = walk(rng, main[Math.floor(main.length * (0.3 + rng() * 0.4))][0], main[Math.floor(main.length / 2)][1], (rng() < 0.5 ? -1 : 1) * 0.9, (40 + rng() * 60) * k, 0.5);
    for (const [pts, wd] of [[main, 8 * k], [branch, 6 * k]] as const) {
      if (layer === 'c') stroke(g, pts, wd, '#0f0f0e');
      if (layer === 'a') { stroke(g, pts, wd, 'rgba(255,255,255,0.92)'); stroke(g, pts, wd * 1.6, 'rgba(255,255,255,0.25)'); }
      if (layer === 'h') stroke(g, pts, wd, 'rgb(168,168,168)');
      if (layer === 'r') stroke(g, pts, wd, 'rgb(85,85,85)');
    }
  });
  // A repair patch: a saw-cut rectangle of newer, darker asphalt, smoother, its seam sealed (raised, glossy).
  const patch = (g: CanvasRenderingContext2D, layer: 'c' | 'a' | 'h' | 'r', rng: Rng, w: number, h: number) => {
    const m = 10 * k;
    const j = () => (rng() - 0.5) * 8 * k;
    const poly: Pt[] = [[m + j(), m + j()], [w - m + j(), m + j()], [w - m + j(), h - m + j()], [m + j(), h - m + j()]];
    g.beginPath();
    poly.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
    g.closePath();
    if (layer === 'c') { g.fillStyle = '#272725'; g.fill(); }
    if (layer === 'a') { g.fillStyle = 'rgba(255,255,255,0.6)'; g.fill(); }
    if (layer === 'h') { g.fillStyle = 'rgb(134,134,134)'; g.fill(); }
    if (layer === 'r') { g.fillStyle = 'rgb(200,200,200)'; g.fill(); }
    // Grain: the patch's own stones.
    for (let s = 0; s < 900 * k * k; s += 1) {
      const x = m + rng() * (w - 2 * m);
      const y = m + rng() * (h - 2 * m);
      const r = (0.6 + rng() * 1.4) * k;
      const light = rng() < 0.5;
      g.fillStyle = layer === 'c' ? (light ? '#4a4945' : '#1a1a19') : layer === 'h' ? (light ? 'rgb(150,150,150)' : 'rgb(118,118,118)') : 'rgba(0,0,0,0)';
      if (layer === 'c' || layer === 'h') g.fillRect(x, y, r, r);
    }
    const seam = 3 * k;
    poly.push(poly[0]);
    if (layer === 'c') stroke(g, poly, seam, '#0e0e0d');
    if (layer === 'a') stroke(g, poly, seam, 'rgba(255,255,255,0.95)');
    if (layer === 'h') stroke(g, poly, seam, 'rgb(170,170,170)');
    if (layer === 'r') stroke(g, poly, seam, 'rgb(90,90,90)');
  };
  cell('patchA', 505, '#272725', patch);
  cell('patchB', 606, '#272725', patch);
  // An oil stain: overlapping soft blots and a few drips, nearly black, glossy.
  const oil = (g: CanvasRenderingContext2D, layer: 'c' | 'a' | 'h' | 'r', rng: Rng, w: number, h: number) => {
    if (layer === 'c' || layer === 'h') return;
    const blots: [number, number, number, number][] = [];
    for (let b = 0; b < 6 + Math.floor(rng() * 4); b += 1) blots.push([w * (0.3 + rng() * 0.4), h * (0.3 + rng() * 0.4), w * (0.1 + rng() * 0.2), 0.25 + rng() * 0.3]);
    const dir = rng() * Math.PI * 2;
    for (let d = 0; d < 5; d += 1) blots.push([w / 2 + Math.cos(dir) * w * (0.25 + d * 0.05), h / 2 + Math.sin(dir) * h * (0.25 + d * 0.05), w * (0.015 + rng() * 0.02), 0.5]);
    for (const [x, y, r, a] of blots) {
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, layer === 'a' ? `rgba(255,255,255,${a})` : `rgba(70,70,70,${a * 1.4})`);
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
  };
  cell('oilA', 707, '#0d0d0c', oil);
  // A pothole, as on the old campus roads: a ragged hole through the surface course, its edge broken paler, loose
  // stones in it and rain standing in its middle (dark and glossy), sunk in the relief.
  cell('pothole', 808, '#2c2b28', (g, layer, rng, w, h) => {
    const blob = (scale: number, rough: number, seed: number): Pt[] => {
      const r2 = mulberry32(seed);
      const pts: Pt[] = [];
      const n = 22;
      for (let i = 0; i < n; i += 1) {
        const a = (i / n) * Math.PI * 2;
        const r = scale * (1 - rough / 2 + r2() * rough) * (0.85 + 0.15 * Math.sin(a * 3 + seed));
        pts.push([w / 2 + Math.cos(a) * r * w * 0.5, h / 2 + Math.sin(a) * r * h * 0.42]);
      }
      return pts;
    };
    const fill = (pts: Pt[], style: string) => {
      g.beginPath();
      pts.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
      g.fillStyle = style;
      g.fill();
    };
    const seed = Math.floor(rng() * 1000);
    const rim = blob(0.92, 0.3, seed);
    const hole = blob(0.72, 0.35, seed + 1);
    const pool = blob(0.4, 0.4, seed + 2);
    if (layer === 'c') { fill(rim, '#55524c'); fill(hole, '#22211f'); fill(pool, '#121314'); }
    if (layer === 'a') { fill(rim, 'rgba(255,255,255,0.55)'); fill(hole, 'rgba(255,255,255,0.96)'); }
    if (layer === 'h') { fill(rim, 'rgb(122,122,122)'); fill(hole, 'rgb(52,52,52)'); fill(pool, 'rgb(40,40,40)'); }
    if (layer === 'r') { fill(rim, 'rgb(240,240,240)'); fill(hole, 'rgb(215,215,215)'); fill(pool, 'rgb(28,28,28)'); }
    // Loose stones in the hole, out of the water.
    if (layer === 'c' || layer === 'h') {
      for (let s = 0; s < 260 * k * k; s += 1) {
        const a = rng() * Math.PI * 2;
        const r = 0.45 + rng() * 0.3;
        const x = w / 2 + Math.cos(a) * r * w * 0.5 * 0.72;
        const y = h / 2 + Math.sin(a) * r * h * 0.42 * 0.72;
        const sz = (1.2 + rng() * 2.4) * k;
        const light = rng() < 0.55;
        g.fillStyle = layer === 'c' ? (light ? '#6e6a62' : '#3a3834') : light ? 'rgb(96,96,96)' : 'rgb(70,70,70)';
        g.fillRect(x, y, sz, sz);
      }
    }
  });
  // Skid marks: two rubber streaks a car's track apart, streaky along their length, fading in where the brakes bit.
  const skid = (g: CanvasRenderingContext2D, layer: 'c' | 'a' | 'h' | 'r', rng: Rng, w: number, h: number) => {
    if (layer === 'c' || layer === 'h') return;
    const bend = (rng() - 0.5) * h * 0.25;
    for (const lane of [0.12, 0.88]) {
      for (let s = 0; s < 7; s += 1) {
        const off = (rng() - 0.5) * h * 0.09;
        const pts: Pt[] = [];
        for (let x = 0; x <= w; x += 8 * k) pts.push([x, h * lane + off + bend * Math.pow(x / w, 2)]);
        const a = 0.2 + rng() * 0.35;
        stroke(g, pts, (1.5 + rng() * 2.5) * k, layer === 'a' ? `rgba(255,255,255,${a})` : `rgba(110,110,110,${a})`);
      }
    }
    if (layer === 'a') {
      g.save();
      g.globalCompositeOperation = 'destination-in';
      const gr = g.createLinearGradient(0, 0, w, 0);
      gr.addColorStop(0, 'rgba(0,0,0,0)');
      gr.addColorStop(0.2, 'rgba(0,0,0,0.9)');
      gr.addColorStop(0.85, 'rgba(0,0,0,1)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(0, 0, w, h);
      g.restore();
    }
  };
  cell('skidA', 909, '#151514', skid);
  cell('skidB', 1001, '#151514', skid);
  // Dust and silt washed onto the road from the verge: light, brownish, matt.
  const dust = (g: CanvasRenderingContext2D, layer: 'c' | 'a' | 'h' | 'r', rng: Rng, w: number, h: number) => {
    if (layer === 'h') return;
    for (let b = 0; b < 40; b += 1) {
      const x = w * (0.15 + rng() * 0.7);
      const y = h * (0.15 + rng() * 0.7);
      const r = w * (0.04 + rng() * 0.12);
      const gr = g.createRadialGradient(x, y, 0, x, y, r);
      const a = 0.1 + rng() * 0.15;
      gr.addColorStop(0, layer === 'a' ? `rgba(255,255,255,${a})` : layer === 'r' ? `rgba(255,255,255,${a})` : `rgba(${150 + rng() * 20},${135 + rng() * 15},${110 + rng() * 10},${a * 2})`);
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      g.fillStyle = gr;
      g.fillRect(x - r, y - r, r * 2, r * 2);
    }
    if (layer === 'a') vignette(g, w, h, 0.5);
  };
  cell('dustA', 1102, '#8b7f6b', dust);
  // Ravelling: the binder worn off the surface so its stones stand bare, paler and rougher, in a soft-edged patch.
  cell('ravel', 1203, '#6f6b64', (g, layer, rng, w, h) => {
    if (layer === 'r') { g.fillStyle = 'rgb(250,250,250)'; g.fillRect(0, 0, w, h); return; }
    if (layer === 'a') {
      for (let b = 0; b < 26; b += 1) {
        const x = w * (0.2 + rng() * 0.6);
        const y = h * (0.2 + rng() * 0.6);
        const r = w * (0.12 + rng() * 0.18);
        const gr = g.createRadialGradient(x, y, 0, x, y, r);
        gr.addColorStop(0, 'rgba(255,255,255,0.32)');
        gr.addColorStop(1, 'rgba(255,255,255,0)');
        g.fillStyle = gr;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      }
      vignette(g, w, h, 0.6);
      return;
    }
    for (let s = 0; s < 3200 * k * k; s += 1) {
      const x = rng() * w;
      const y = rng() * h;
      const sz = (0.8 + rng() * 2.2) * k;
      const t = rng();
      g.fillStyle = layer === 'c' ? (t < 0.4 ? '#8f8a80' : t < 0.75 ? '#57544e' : '#34322f') : t < 0.4 ? 'rgb(150,150,150)' : t < 0.75 ? 'rgb(128,128,128)' : 'rgb(104,104,104)';
      g.fillRect(x, y, sz, sz);
    }
  });

  // Pack: colour with the coverage as alpha; roughness; normals from the height (OpenGL: green = +v = down the canvas).
  const c = C.getImageData(0, 0, S, S).data;
  const a = A.getImageData(0, 0, S, S).data;
  const r = R.getImageData(0, 0, S, S).data;
  const map = new Uint8Array(S * S * 4);
  const rough = new Uint8Array(S * S * 4);
  for (let i = 0; i < S * S * 4; i += 4) {
    map[i] = c[i];
    map[i + 1] = c[i + 1];
    map[i + 2] = c[i + 2];
    map[i + 3] = a[i];
    rough[i] = rough[i + 1] = rough[i + 2] = r[i];
    rough[i + 3] = 255;
  }
  let normal: THREE.DataTexture | null = null;
  if (relief) {
    const hd = Hh.getImageData(0, 0, S, S).data;
    const nm = new Uint8Array(S * S * 4);
    const at = (x: number, y: number) => hd[(Math.min(S - 1, Math.max(0, y)) * S + Math.min(S - 1, Math.max(0, x))) * 4];
    const strength = 0.012;
    for (let y = 0; y < S; y += 1) {
      for (let x = 0; x < S; x += 1) {
        const nx = -(at(x + 1, y) - at(x - 1, y)) * strength;
        const ny = -(at(x, y + 1) - at(x, y - 1)) * strength;
        const l = Math.hypot(nx, ny, 1);
        const i = (y * S + x) * 4;
        nm[i] = Math.round((nx / l * 0.5 + 0.5) * 255);
        nm[i + 1] = Math.round((ny / l * 0.5 + 0.5) * 255);
        nm[i + 2] = Math.round((1 / l * 0.5 + 0.5) * 255);
        nm[i + 3] = 255;
      }
    }
    normal = dataTex(nm, S, S, false, false);
  }
  return { map: dataTex(map, S, S, true, false), rough: dataTex(rough, S, S, false, false), normal, uv };
}

// ==================================================================== the roads

/** Lays the markings and wear on every asphalt road inside the playable square. */
export function roadDecals(ground: CampusGround, o: RoadDecalOptions): RoadDecals {
  const group = new THREE.Group();
  group.name = 'road-surface';
  const inside = (x: number, z: number) => Math.abs(x) < WORLD_HALF - 1 && Math.abs(z) < WORLD_HALF - 1;
  const roads: Road[] = DATA.lines
    .filter((l) => isAsphalt(l) && !l.tunnel && l.pts.length >= 2)
    .map((l) => ({ l, path: new Path(l.pts), half: l.w / 2 }));
  const junctions = new Junctions(roads);
  const lines = new Builder(ground, LIFT_LINES);
  const spots = new Builder(ground, LIFT_SPOTS);
  const rng = mulberry32(4242);
  const atlas = atlasTextures(o.atlas, o.relief);

  for (const road of roads) {
    const { path, half, l } = road;
    if (path.len < 4) continue;
    const ok = (d: number, off: number, margin: number) => {
      const p = path.at(d);
      const x = p.x - p.dz * off;
      const z = p.z + p.dx * off;
      return inside(x, z) && !junctions.near(x, z, road, margin, p.dx, p.dz);
    };

    // Tyre-polished wheel paths: two per lane, a car's track apart, darker and smoother than the asphalt around
    // them, soft at their edges (alpha 0 at the sides, up in the middle). First, so the paint lies over them.
    const lanes = [-half / 2, half / 2];
    for (const lane of lanes) {
      for (const t of [-0.72, 0.72]) {
        const off = lane + t;
        let start = -1;
        for (let d = 0; d <= path.len; d += 1.5) {
          const good = ok(d, off, 0.5) && d < path.len;
          if (good && start < 0) start = d;
          if ((!good || d + 1.5 > path.len) && start >= 0) {
            const end = good ? path.len : d;
            if (end - start > 3) {
              lines.strip(path, start, end, off - 0.18, 0.18, POLISH_REPEAT, 0.5, 0.5, 0.07, 0, 0.42);
              lines.strip(path, start, end, off + 0.18, 0.18, POLISH_REPEAT, 0.5, 0.5, 0.07, 0.42, 0);
            }
            start = -1;
          }
        }
      }
    }

    // Inside the campus wall and where along the road: the relaid campus asphalt, the old, or a town road.
    const at = (d: number) => {
      const p = path.at(d);
      return { fresh: newAsphaltAt(l, p.x, p.z), old: oldAsphaltAt(l, p.x, p.z), campus: pointInPoly(p.x, p.z, DATA.boundary) };
    };
    // The relaid campus roads (the gate road, the fountain's loop, the east ring road) have no centre line and a
    // solid yellow line along each edge (as filmed), 25 cm in, broken where a side road or path joins.
    for (const side of [-1, 1]) {
      const off = side * (half - 0.25);
      let start = -1;
      for (let d = 0; d <= path.len; d += 1.5) {
        const p = path.at(d);
        const good = ok(d, off, 0.4) && at(d).fresh && !nearFountainIsland(p.x - p.dz * off, p.z + p.dx * off, 0.9);
        if (good && start < 0) start = d;
        if ((!good || d + 1.5 > path.len) && start >= 0) {
          const end = good ? path.len : d - 0.75;
          if (end - start > 2) lines.strip(path, start, end, off, 0.06, PAINT_REPEAT, 0, 1, 1, 0.85, 0.85, 1.5, YELLOW);
          start = -1;
        }
      }
    }
    // The town roads outside the wall: a dashed centre line (3 m dash, 5 m gap; 2 and 4 on the narrow service
    // roads), each dash worn its own amount. None on campus: its old roads have no markings at all.
    const narrow = l.w < 5.5;
    const [dash, gap] = narrow ? [2, 4] : [3, 5];
    const lw = narrow ? 0.1 : 0.12;
    for (let d = 1.5; d + dash < path.len - 1; d += dash + gap) {
      if (at(d).campus || at(d + dash).campus) continue;
      if (!ok(d, 0, 1.2) || !ok(d + dash / 2, 0, 1.2) || !ok(d + dash, 0, 1.2)) continue;
      lines.strip(path, d, d + dash, 0, lw / 2, PAINT_REPEAT, 0, 1, 1, 0.55 + 0.42 * rng(), 0.55 + 0.42 * rng(), 1);
    }
    // Edge lines on the main road (9 m): solid, 35 cm in from each edge, broken where a side road joins.
    if (l.w >= 8) {
      for (const side of [-1, 1]) {
        const off = side * (half - 0.35);
        let start = -1;
        for (let d = 0; d <= path.len; d += 1.5) {
          const good = ok(d, off, 0.4) && ok(d, off + side * 1.5, 0.4) && !at(d).campus;
          if (good && start < 0) start = d;
          if ((!good || d + 1.5 > path.len) && start >= 0) {
            const end = good ? path.len : d - 0.75;
            if (end - start > 2) lines.strip(path, start, end, off, 0.07, PAINT_REPEAT, 0, 1, 1, 0.8, 0.8);
            start = -1;
          }
        }
      }
    }

    // Scattered wear. The relaid roads are nearly clean (an oil stain, silt from the verge, the odd crack or
    // patch); the old campus roads are worn as filmed, every few metres a repair patch, ravelled stones, a pothole
    // with rain in it, cracks, sealed cracks, alligator cracking in a wheel path; the town roads in between.
    for (let d = 4 + rng() * 6; d < path.len - 3; ) {
      const p = path.at(d);
      const age = at(d);
      const kind = age.fresh ? 'fresh' : age.old ? 'old' : 'town';
      const roll = rng();
      const along = Math.atan2(p.dz, p.dx);
      const nx = -p.dz;
      const nz = p.dx;
      const place = (lat: number, ang: number, len: number, wid: number, name: Cell, alpha: number) => {
        const x = p.x + nx * lat;
        const z = p.z + nz * lat;
        if (!inside(x, z) || o.avoid.some((m) => Math.hypot(m.x - x, m.z - z) < Math.max(len, wid) / 2 + 0.6)) return;
        spots.quad(x, z, ang, len, wid, atlas.uv[name], 1, alpha);
      };
      const room = (wid: number) => Math.max(0, half - wid / 2 - 0.15);
      // Cumulative chances of each kind of wear on this kind of road (the rest of the time: none).
      const P = WEAR[kind];
      if (roll < P[0]) {
        // Cracks: mostly along the road, some across it.
        const across = rng() < 0.35;
        const len = across ? Math.min(l.w - 0.4, 3 + rng() * 1.5) : 3 + rng() * 2;
        place(across ? (rng() - 0.5) * 0.6 : (rng() - 0.5) * 2 * room(1.8), across ? along + Math.PI / 2 + (rng() - 0.5) * 0.3 : along + (rng() - 0.5) * 0.2, len, 1.8, rng() < 0.5 ? 'crackA' : 'crackB', 0.75 + 0.25 * rng());
      } else if (roll < P[1]) {
        place((rng() - 0.5) * 2 * room(1.8), along + (rng() - 0.5) * 0.3, 3.5 + rng() * 2, 1.8, 'seal', 0.85);
      } else if (roll < P[2]) {
        const lane = lanes[rng() < 0.5 ? 0 : 1] + (rng() < 0.5 ? -0.72 : 0.72);
        place(Math.max(-room(1.6), Math.min(room(1.6), lane)), along + (rng() - 0.5) * 0.2, 2.2 + rng() * 1.5, 1.4, 'alligator', 0.8);
      } else if (roll < P[3]) {
        // Repair patches: on the old (paler) roads a shade darker than the worn surface round them, not black.
        const w = 1.4 + rng() * (kind === 'old' ? 1.8 : 1.4);
        place((rng() - 0.5) * 2 * room(w), along + (rng() - 0.5) * 0.08, 1.8 + rng() * (kind === 'old' ? 2.6 : 2.4), w, rng() < 0.5 ? 'patchA' : 'patchB', kind === 'old' ? 0.5 + 0.15 * rng() : 0.9);
      } else if (roll < P[4]) {
        const s = 1 + rng() * 1.2;
        const lane = lanes[rng() < 0.5 ? 0 : 1];
        place(Math.max(-room(s), Math.min(room(s), lane + (rng() - 0.5) * 0.8)), rng() * Math.PI * 2, s, s * (0.8 + rng() * 0.3), 'oilA', 0.55 + 0.4 * rng());
      } else if (roll < P[5]) {
        // Skid marks only on a straight stretch clear of junctions.
        const len = 6 + rng() * 4;
        if (ok(d - len / 2, 0, 1) && ok(d + len / 2, 0, 1)) {
          const lane = lanes[rng() < 0.5 ? 0 : 1];
          place(Math.max(-room(1.8), Math.min(room(1.8), lane)), along + (rng() < 0.5 ? 0 : Math.PI) + (rng() - 0.5) * 0.06, len, 1.8, rng() < 0.5 ? 'skidA' : 'skidB', 0.6 + 0.3 * rng());
        }
      } else if (roll < P[6]) {
        const side = rng() < 0.5 ? -1 : 1;
        const s = 1.6 + rng() * 1.6;
        place(side * Math.max(0, half - s * 0.35), rng() * Math.PI * 2, s * 1.4, s, 'dustA', 0.8);
      } else if (roll < P[7]) {
        // A pothole, mostly in a wheel path or near the edge where the road breaks up.
        const s = 0.7 + rng() * 0.9;
        const lat = rng() < 0.6 ? lanes[rng() < 0.5 ? 0 : 1] + (rng() < 0.5 ? -0.72 : 0.72) : (rng() < 0.5 ? -1 : 1) * room(s);
        place(Math.max(-room(s), Math.min(room(s), lat)), rng() * Math.PI * 2, s * (1 + rng() * 0.5), s, 'pothole', 1);
      } else if (roll < P[8]) {
        // Ravelling: a soft patch of bare stones, often half the road across.
        const s = 2 + rng() * 2.5;
        place((rng() - 0.5) * 2 * room(s * 0.7), along + (rng() - 0.5) * 0.4, s * (1.2 + rng() * 0.6), s, 'ravel', 0.85);
      }
      d += kind === 'old' ? 3 + rng() * 4 : 6 + rng() * 6;
    }
  }

  // The lawn in front of the Administration (Tribhuvan University Teachers' Association Park): a yellow line on the
  // forecourt's asphalt along its kerb, as filmed, wherever asphalt meets it.
  const tuta = findArea("Tribhuvan University Teacher's Association Park");
  if (tuta && tuta.pts.length > 2) {
    const ring = [...tuta.pts, tuta.pts[0]];
    const ringPath = new Path(ring);
    // The side of the ring outward: the left normal (-dz, dx) of the first edge points in or out.
    const p0 = ringPath.at(Math.min(1, ringPath.len / 2));
    const outward = pointInPoly(p0.x - p0.dz * 1, p0.z + p0.dx * 1, tuta.pts) ? -1 : 1;
    const off = outward * 0.3;
    const asphaltOut = (d: number) => {
      const p = ringPath.at(d);
      const c = ground.classAt(p.x - p.dz * outward * 0.9, p.z + p.dx * outward * 0.9);
      return c === CLS.road || c === CLS.paved;
    };
    let start = -1;
    for (let d = 0; d <= ringPath.len; d += 1) {
      const good = asphaltOut(d) && d < ringPath.len;
      if (good && start < 0) start = d;
      if ((!good || d + 1 > ringPath.len) && start >= 0) {
        const end = good ? ringPath.len : d - 0.5;
        if (end - start > 2) lines.strip(ringPath, start, end, off, 0.06, PAINT_REPEAT, 0, 1, 1, 0.85, 0.85, 1, YELLOW);
        start = -1;
      }
    }
  }

  // Round the IOE fountain's island, on the asphalt 20 cm off its red kerb (as filmed).
  const isle = fountainIsland();
  if (isle && isle.length > 3) {
    const closedIsle = isle[0][0] === isle[isle.length - 1][0] && isle[0][1] === isle[isle.length - 1][1] ? isle : [...isle, isle[0]];
    const ringPath = new Path(closedIsle);
    const p0 = ringPath.at(Math.min(1, ringPath.len / 2));
    const outward = pointInPoly(p0.x - p0.dz, p0.z + p0.dx, isle) ? -1 : 1;
    lines.strip(ringPath, 0, ringPath.len, outward * 0.66, 0.06, PAINT_REPEAT, 0, 1, 1, 0.85, 0.85, 0.5, YELLOW);
  }

  const common = { vertexColors: true, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -4 } as const;
  const paint = paintTextures();
  const lineMat = new THREE.MeshStandardMaterial({ ...common, map: paint.map, roughnessMap: paint.rough, roughness: 1, name: 'road-paint' });
  const spotMat = new THREE.MeshStandardMaterial({
    ...common, map: atlas.map, roughnessMap: atlas.rough, roughness: 1, name: 'road-wear',
    ...(atlas.normal ? { normalMap: atlas.normal, normalScale: new THREE.Vector2(1, 1) } : {}),
  });
  // The patches and cracks first, the paint over them.
  const spotMesh = spots.mesh(spotMat, 'road-wear', 1);
  const lineMesh = lines.mesh(lineMat, 'road-paint', 2);
  if (spotMesh) group.add(spotMesh);
  if (lineMesh) group.add(lineMesh);
  return {
    group,
    setWet(f) {
      // Wet paint and patches go darker and glossy (roughnessMap multiplies this).
      lineMat.roughness = 1 - 0.5 * f;
      lineMat.color.setScalar(1 - 0.15 * f);
      spotMat.roughness = 1 - 0.45 * f;
      spotMat.color.setScalar(1 - 0.2 * f);
    },
  };
}
