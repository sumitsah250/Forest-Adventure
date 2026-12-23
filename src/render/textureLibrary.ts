// The campus's real surfaces: Poly Haven PBR sets (CC0), built by scripts/build-textures.mjs into
// public/assets/textures/<slug>/<slug>_{diff,nor_gl,arm}.jpg. Each set is loaded once and cached; its textures
// and the materials made from it are shared by every mesh that uses them (never loaded or cloned per mesh).
//
// The ARM texture packs ambient occlusion (R), roughness (G) and metalness (B) and serves as aoMap, roughnessMap
// and metalnessMap at once (three.js reads those channels). Only the colour map is sRGB; the normal and ARM maps
// are linear data. three.js r151+ reads aoMap from the ordinary uv channel, so no uv2 attribute is needed.
//
// Tiling: every texture repeats once per TILE_M metres, so a mesh whose UVs are in metres shows it at its true
// size and the material stays shared (interior boxes get per-face metre UVs from interiors/kit.ts Batch.box; roofs
// and the menu garage write theirs in metres). World-mapped layers (worldTex.ts: walls, ground, outdoor kit) read
// the same textures by world position at the layer's scale and ignore the repeat.
//
// Displacement maps (_disp) are not loaded: the campus geometry is too coarse for displacementMap. The 2K
// originals are in "props texture and 3d  models/polyhaven_campus_textures_2k/<slug>/".

import * as THREE from 'three';
import { assetUrl, loadImage, maxAnisotropy, shrinkTexture, type PbrSet } from './textures.ts';
import { loadHctx, readHctx } from './hctx.ts';

/** Real-world size of one tile of each set (m). */
export const TILE_M = {
  plastered_wall_03: 4.0,
  worn_cracked_plaster: 1.8,
  yellow_plaster: 2.0,
  peeling_painted_wall: 1.8,
  white_plaster_rough_01: 1.0,
  painted_worn_brick: 1.8,
  brick_wall_02: 2.0,
  // Truly 3.0 m across; laid at 1.6 m so its blocks come out the Administration building's stones (25-35 cm long,
  // in courses of 12-15 cm).
  rough_block_wall: 1.6,
  // Truly 1.4 m across; laid at 0.7 m so its bricks come out Nepal's standard 23 cm by 5.7 cm (the RIC's piers).
  red_brick: 0.7,
  // True size: stones of 15-30 cm in white mortar (the gate's guard room).
  rock_wall_14: 1.8,
  // Truly 4.0 m across; at 2.9 m its bricks are the grey block's 30 cm tiles in 7 cm courses.
  brick_wall_003: 2.9,
  // True size (slates about 30 cm wide in 15 cm rows): the main gate's roof.
  roof_slates_02: 3.0,
  // Truly 1.5 m across: the slates (about 25 by 17 cm showing) on the Civil department's floor canopies and porch roofs.
  grey_roof_tiles_02: 1.5,
  painted_concrete: 2.0,
  granite_tile: 2.3,
  corrugated_iron: 1.1,
  terrazzo_tiles: 2.0,
  concrete_floor_worn_001: 3.0,
  rusty_corrugated_iron: 2.0,
  clean_asphalt: 2.1,
  concrete_pavers: 1.9,
  // Truly 2.0 m across; laid at 3.2 m so its flags come out the campus footpaths' (40-70 cm grey slabs).
  stone_tiles_02: 3.2,
  grass_ground: 2.5,
  park_dirt: 3.0,
  stony_dirt_path: 2.2,
  dry_decay_leaves: 2.0,
} as const;

export type SurfaceSlug = keyof typeof TILE_M;
export const SURFACE_SLUGS = Object.keys(TILE_M) as SurfaceSlug[];

/** Sets with a real metalness map (the ARM's blue channel); the rest have black there. */
const METAL = new Set<SurfaceSlug>(['corrugated_iron']);

export interface SurfaceSet extends PbrSet {
  slug: SurfaceSlug;
  /** AO in R, roughness in G, metalness in B (the same texture as aoMap and roughnessMap). */
  arm: THREE.Texture;
  /** Whether the ARM's blue channel holds a metalness map. */
  metal: boolean;
  /** Metres per repeat. */
  tile: number;
}

const sets = new Map<SurfaceSlug, Promise<SurfaceSet>>();
const textures = new Map<THREE.Texture, string>();

function texture(img: HTMLImageElement, srgb: boolean, tile: number, name: string): THREE.Texture {
  const t = shrinkTexture(new THREE.Texture(img));
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / tile, 1 / tile);
  t.anisotropy = maxAnisotropy();
  t.name = name;
  t.needsUpdate = true;
  textures.set(t, name);
  return t;
}

/** Every surface texture made so far, with its file name (for memory reports). */
export function surfaceTextures(): [string, THREE.Texture][] {
  return [...textures].map(([t, n]) => [n, t]);
}

// ------------------------------------------------------------------ the High preset's compressed surfaces

interface HiresManifest {
  size: number;
  /** files: what the build wrote, by suffix (diff.bc1, nor_gl.bc1, arm.bc5, packc.bc3, packn.bc3). */
  sets: Partial<Record<SurfaceSlug, { kind: string; rgb: [number, number, number]; files: string[] }>>;
}
let hiresOn = false;
let rgtcOn = false;
let hiresManifest: Promise<HiresManifest | null> | null = null;

/**
 * The High preset on a GPU that reads S3TC: the surfaces block-compressed (scripts/build-textures.mjs HIRES,
 * listed in textures/hires.json). Walls and floors get 2K colour and normal maps, roofs, iron sheet and kerbs
 * their 1K ones, at an eighth of the GPU memory the JPEGs take; with `rgtc` (EXT_texture_compression_rgtc) the ARM
 * maps come compressed too. The ground's layers come as ready-made slices for its packed arrays (worldTex.ts).
 * Set before the first loadSurface.
 */
export function useHiResSurfaces(on: boolean, rgtc = false): void {
  hiresOn = on;
  rgtcOn = on && rgtc;
}
/** Whether the 2K walls and ground are on (world.ts packs the ground's arrays at 2048 then). */
export function hiResSurfaces(): boolean {
  return hiresOn;
}
function hires(): Promise<HiresManifest | null> {
  if (!hiresOn) return Promise.resolve(null);
  hiresManifest ??= fetch(assetUrl('textures/hires.json')).then((r) => (r.ok ? (r.json() as Promise<HiresManifest>) : null)).catch(() => null);
  return hiresManifest;
}

function compressed(t: THREE.CompressedTexture, tile: number, name: string): THREE.Texture {
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1 / tile, 1 / tile);
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.anisotropy = maxAnisotropy();
  t.name = name;
  t.needsUpdate = true;
  textures.set(t, name);
  return t;
}

/** One surface's maps, loaded once. */
export function loadSurface(slug: SurfaceSlug): Promise<SurfaceSet> {
  let p = sets.get(slug);
  if (!p) {
    const tile = TILE_M[slug];
    const jpeg = (m: string) => loadImage(`textures/${slug}/${slug}_${m}.jpg`);
    const hctx = (f: string, srgb: boolean) => loadHctx(assetUrl(`textures/${slug}/${slug}_${f}`), srgb);
    p = (async (): Promise<SurfaceSet> => {
      const hi = (await hires())?.sets[slug];
      const has = (f: string) => hi?.files.includes(f) ?? false;
      const metal = METAL.has(slug);
      // Ground layers on High: their 2K slices for the packed arrays.
      let pack: SurfaceSet['pack'];
      if (has('packc.bc3') && has('packn.bc3')) {
        try {
          const [colour, normal] = await Promise.all([
            readHctx(assetUrl(`textures/${slug}/${slug}_packc.bc3`)),
            readHctx(assetUrl(`textures/${slug}/${slug}_packn.bc3`)),
          ]);
          pack = { size: colour.width, colour, normal };
        } catch (e) {
          console.warn(`[textures] ${slug}: 2K ground slices not read, packing the JPEGs`, e);
        }
      }
      // On High: the block-compressed colour and normal maps, and the ARM map where the GPU reads BC5 (a metal set
      // keeps its JPEG ARM, whose blue channel is the metalness). A ground layer whose slices failed is packed from
      // its maps' pixels (worldTex.ts pack), which a compressed map can't give back: it takes the JPEGs.
      let set: SurfaceSet | null = null;
      if (hi && has('diff.bc1') && has('nor_gl.bc1') && (pack || !has('packc.bc3'))) {
        try {
          const armBc = rgtcOn && !metal && has('arm.bc5');
          const [d, n, a] = await Promise.all([hctx('diff.bc1', true), hctx('nor_gl.bc1', false), armBc ? hctx('arm.bc5', false) : jpeg('arm')]);
          const k = `${Math.round(d.image.width / 1024)}K`;
          const arm = a instanceof THREE.CompressedTexture ? compressed(a, tile, `${slug}_arm BC5`) : texture(a, false, tile, `${slug}_arm`);
          set = {
            slug, tile, metal, mean: hi.rgb,
            map: compressed(d, tile, `${slug}_diff ${k}`), normalMap: compressed(n, tile, `${slug}_nor_gl ${k}`),
            roughnessMap: arm, aoMap: arm, arm,
          };
        } catch (e) {
          console.warn(`[textures] ${slug}: compressed maps not read, using the JPEGs`, e);
        }
      }
      if (!set) {
        const [d, n, a] = await Promise.all(['diff', 'nor_gl', 'arm'].map(jpeg));
        const arm = texture(a, false, tile, `${slug}_arm`);
        set = {
          slug,
          tile,
          metal,
          map: texture(d, true, tile, `${slug}_diff`),
          normalMap: texture(n, false, tile, `${slug}_nor_gl`),
          roughnessMap: arm,
          aoMap: arm,
          arm,
        };
      }
      if (pack) set.pack = pack;
      return set;
    })();
    sets.set(slug, p);
  }
  return p;
}

export interface SurfaceMaterialOptions {
  /** Multiplies the colour map (a tint: white plaster painted a colour, the dado's green). */
  color?: THREE.ColorRepresentation;
  /** Scales the roughness map (1: the map as it is). */
  roughness?: number;
  /** Scales the metalness map; default 1 for sets with one, 0 otherwise. */
  metalness?: number;
  normalScale?: number;
  vertexColors?: boolean;
  side?: THREE.Side;
}

const materials = new Map<string, THREE.MeshStandardMaterial>();

/**
 * A shared standard material showing one surface (cached by slug and options). Roughness 1 and metalness 0 as
 * the base, so the maps decide the look; a set with a metalness map (corrugated iron) gets metalness 1, scaled by
 * its map. Its UVs are expected in metres.
 */
export async function surfaceMaterial(slug: SurfaceSlug, o: SurfaceMaterialOptions = {}): Promise<THREE.MeshStandardMaterial> {
  const s = await loadSurface(slug);
  const key = `${slug}|${JSON.stringify(o)}`;
  let m = materials.get(key);
  if (!m) {
    m = new THREE.MeshStandardMaterial({
      color: o.color ?? '#ffffff',
      map: s.map,
      normalMap: s.normalMap,
      roughnessMap: s.arm,
      aoMap: s.arm,
      metalnessMap: s.metal ? s.arm : null,
      roughness: o.roughness ?? 1,
      metalness: o.metalness ?? (s.metal ? 1 : 0),
      vertexColors: o.vertexColors ?? false,
      side: o.side ?? THREE.FrontSide,
    });
    m.normalScale.setScalar(o.normalScale ?? 1);
    m.name = slug;
    materials.set(key, m);
  }
  return m;
}

/** Frees every surface texture and material (leaving the campus). */
export function disposeSurfaces(): void {
  for (const m of materials.values()) m.dispose();
  for (const t of textures.keys()) t.dispose();
  materials.clear();
  textures.clear();
  sets.clear();
}
