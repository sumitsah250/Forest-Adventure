// The campus trees and bushes: Poly Haven models (CC0) turned into game kits by scripts/build-trees.mjs.
// A kit (public/assets/trees/<kit>/) holds several trees, each in three levels of detail: real trunk and
// limb geometry plus leaf cards that show clusters rendered from the tree's own leaves. This loads a kit into
// geometries and the game's bark and foliage materials (wind, moss, translucent leaves).

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { barkMaterial, foliageDepthMaterial, foliageMaterial } from '../render/foliageMaterial.ts';
import { assetUrl, loadImage, shrinkTexture } from '../render/textures.ts';

export interface TreePart {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
  /** Shadow-map material (leaves: alpha-tested and swaying). */
  depth: THREE.Material | null;
}

export interface TreeModel {
  id: string;
  kit: string;
  /** Height of the source model (m) at scale 1. */
  height: number;
  /** Most of the crown lies within this radius of the trunk (m). */
  crownRadius: number;
  /** Trunk radius near the ground (m), for collision. */
  trunkRadius: number;
  /** Levels of detail, nearest first; each is drawn as these parts. */
  lods: TreePart[][];
}

interface KitMeta {
  atlas: number;
  /** The atlas is grid x grid tiles. */
  grid: number;
  wood: Record<string, { size: number }>;
  trees: Record<string, {
    height: number;
    crownRadius: number;
    trunkRadius: number;
    lods: { parts: { mesh: string; kind: 'wood' | 'leaf'; tex?: string; tris: number }[] }[];
  }>;
}

/** Wind sway shared by the bark and the leaves, so a crown moves with its branches. */
const WIND = 0.3;
const ALPHA_TEST = 0.45;

const loader = new GLTFLoader();

/**
 * Mip levels for alpha-tested leaves. A plain box filter averages a thin leaf's alpha below the alpha test, so
 * crowns lose most of their leaves a few metres away. Here each level's alpha is scaled, tile by tile, until the
 * share of texels passing the test matches the full-size tile (coverage-preserving mipmaps).
 */
function coverageMips(rgba: Uint8Array, size: number, grid: number, test: number): { data: Uint8Array; width: number; height: number }[] {
  const levels = [{ data: rgba, width: size, height: size }];
  const cut = test * 255;
  const T0 = Math.max(1, Math.floor(size / grid));
  const cover0 = new Float64Array(grid * grid);
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) if (rgba[(y * size + x) * 4 + 3] > cut) cover0[Math.min(grid - 1, Math.floor(y / T0)) * grid + Math.min(grid - 1, Math.floor(x / T0))] += 1;
  }
  for (let k = 0; k < cover0.length; k += 1) cover0[k] /= T0 * T0;
  // The unscaled alpha chain (each level filters the one above, before scaling).
  let alpha = new Float32Array(size * size);
  for (let i = 0; i < size * size; i += 1) alpha[i] = rgba[i * 4 + 3];
  let prev = rgba;
  let s = size;
  while (s > 1) {
    const n = Math.max(1, s >> 1);
    const out = new Uint8Array(n * n * 4);
    const a = new Float32Array(n * n);
    for (let y = 0; y < n; y += 1) {
      for (let x = 0; x < n; x += 1) {
        let r = 0;
        let g = 0;
        let b = 0;
        let al = 0;
        for (const [ox, oy] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
          const sx = Math.min(s - 1, x * 2 + ox);
          const sy = Math.min(s - 1, y * 2 + oy);
          const p = sy * s + sx;
          r += prev[p * 4];
          g += prev[p * 4 + 1];
          b += prev[p * 4 + 2];
          al += alpha[p];
        }
        const q = y * n + x;
        out[q * 4] = r / 4;
        out[q * 4 + 1] = g / 4;
        out[q * 4 + 2] = b / 4;
        a[q] = al / 4;
      }
    }
    const T = Math.floor(n / grid);
    for (let ty = 0; ty < grid; ty += 1) {
      for (let tx = 0; tx < grid; tx += 1) {
        // Scale found by bisection; levels smaller than one texel per tile keep the plain average.
        let scale = 1;
        if (T >= 1) {
          const want = cover0[ty * grid + tx];
          const passing = (k: number) => {
            let c = 0;
            for (let y = ty * T; y < (ty + 1) * T; y += 1) for (let x = tx * T; x < (tx + 1) * T; x += 1) if (a[y * n + x] * k > cut) c += 1;
            return c / (T * T);
          };
          let lo = 1;
          let hi = 4;
          for (let it = 0; it < 12; it += 1) {
            const mid = (lo + hi) / 2;
            if (passing(mid) < want) lo = mid;
            else hi = mid;
          }
          scale = hi;
        }
        const y0 = T >= 1 ? ty * T : 0;
        const y1 = T >= 1 ? (ty + 1) * T : n;
        const x0 = T >= 1 ? tx * T : 0;
        const x1 = T >= 1 ? (tx + 1) * T : n;
        for (let y = y0; y < y1; y += 1) for (let x = x0; x < x1; x += 1) out[(y * n + x) * 4 + 3] = Math.min(255, a[y * n + x] * scale);
      }
    }
    levels.push({ data: out, width: n, height: n });
    alpha = a;
    prev = out;
    s = n;
  }
  return levels;
}

/**
 * Leaf atlas: colour and alpha come as two jpgs, joined here into one texture. Canvas pixels with no alpha lose
 * their colour, so the two are read separately (both opaque) and joined in a DataTexture, which keeps the
 * colour the build bled into the transparent texels and so keeps distant mip levels leaf-coloured.
 */
async function leafAtlas(kit: string, grid: number, aniso: number): Promise<THREE.DataTexture> {
  const [d, a] = await Promise.all([loadImage(`trees/${kit}/leaves.jpg`), loadImage(`trees/${kit}/leaves_alpha.png`)]);
  // Smaller on devices with a texture cap (phones).
  const dImg = shrinkTexture(new THREE.Texture(d)).image as HTMLImageElement | HTMLCanvasElement;
  const aImg = shrinkTexture(new THREE.Texture(a)).image as HTMLImageElement | HTMLCanvasElement;
  const w = dImg.width;
  const h = dImg.height;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.drawImage(aImg, 0, 0, w, h);
  const mask = g.getImageData(0, 0, w, h).data;
  g.drawImage(dImg, 0, 0, w, h);
  const data = new Uint8Array(g.getImageData(0, 0, w, h).data.buffer);
  // jpg noise in the empty parts of the mask is cleared: the mip levels scale alpha up and would bring it back.
  for (let i = 0; i < w * h; i += 1) data[i * 4 + 3] = mask[i * 4] < 28 ? 0 : mask[i * 4];
  // Rows run top to bottom, as glTF uvs expect (v = 0 at the image top): no flip.
  const tex = new THREE.DataTexture(data, w, h, THREE.RGBAFormat);
  tex.mipmaps = coverageMips(data, w, grid, ALPHA_TEST);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = aniso;
  tex.needsUpdate = true;
  return tex;
}

function woodTexture(img: HTMLImageElement, srgb: boolean, aniso: number): THREE.Texture {
  const t = shrinkTexture(new THREE.Texture(img));
  // glTF uvs: v = 0 at the image top.
  t.flipY = false;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.anisotropy = aniso;
  t.needsUpdate = true;
  return t;
}

/** Loads one kit: its trees in the order the build listed them. */
export async function loadTreeKit(kit: string, aniso = 4): Promise<TreeModel[]> {
  const metaP = fetch(assetUrl(`trees/${kit}/${kit}.json`)).then((r) => {
    if (!r.ok) throw new Error(`trees/${kit}/${kit}.json: ${r.status}`);
    return r.json() as Promise<KitMeta>;
  });
  const [meta, gltf, leaves] = await Promise.all([
    metaP,
    loader.loadAsync(assetUrl(`trees/${kit}/${kit}.glb`)),
    metaP.then((m) => leafAtlas(kit, m.grid ?? 4, aniso)),
  ]);
  const bark = new Map<string, THREE.Material>();
  await Promise.all(Object.keys(meta.wood).map(async (key) => {
    const [d, n, r] = await Promise.all(['diff', 'nor', 'arm'].map((m) => loadImage(`trees/${kit}/${key}_${m}.jpg`)));
    // The arm map's green channel is roughness, which is what three reads from a roughness map.
    bark.set(key, barkMaterial(woodTexture(d, true, aniso), woodTexture(n, false, aniso), woodTexture(r, false, aniso), WIND, `tree-${kit}-${key}`, 0.25));
  }));
  const leafMat = foliageMaterial({ map: leaves, name: `tree-${kit}-leaves`, windScale: WIND, translucency: 0.5, roughness: 0.75, alphaTest: ALPHA_TEST });
  const leafDepth = foliageDepthMaterial(leaves, ALPHA_TEST, WIND);

  const meshes = new Map<string, THREE.Mesh>();
  gltf.scene.traverse((o) => {
    const m = o as THREE.Mesh;
    // The loader strips ':' '.' and '/' from names; the original is kept in userData.
    if (m.isMesh) meshes.set((m.userData.name as string | undefined) ?? m.name, m);
  });
  return Object.entries(meta.trees).map(([id, t]) => ({
    id,
    kit,
    height: t.height,
    crownRadius: t.crownRadius,
    trunkRadius: t.trunkRadius,
    lods: t.lods.map((lod) => lod.parts.flatMap((p): TreePart[] => {
      const mesh = meshes.get(p.mesh);
      if (!mesh) return [];
      const geometry = mesh.geometry;
      // Exported as a custom attribute (_wind); the shaders read aWind.
      const wind = geometry.getAttribute('_wind');
      if (wind) {
        geometry.setAttribute('aWind', wind);
        geometry.deleteAttribute('_wind');
      }
      geometry.computeBoundingSphere();
      if (p.kind === 'leaf') return [{ geometry, material: leafMat, depth: leafDepth }];
      const material = bark.get(p.tex ?? '');
      return material ? [{ geometry, material, depth: null }] : [];
    })),
  }));
}

/** Every campus kit, keyed by tree id. */
export async function loadCampusTrees(aniso = 4): Promise<Map<string, TreeModel>> {
  const kits = await Promise.all(['broadleaf', 'fir', 'searsia', 'lucida'].map((k) => loadTreeKit(k, aniso)));
  return new Map(kits.flat().map((t) => [t.id, t]));
}
