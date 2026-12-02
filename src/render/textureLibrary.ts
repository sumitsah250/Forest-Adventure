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
import { loadImage, maxAnisotropy, shrinkTexture, type PbrSet } from './textures.ts';

/** Real-world size of one tile of each set (m). */
export const TILE_M = {
  plastered_wall_03: 4.0,
  worn_cracked_plaster: 1.8,
  yellow_plaster: 2.0,
  peeling_painted_wall: 1.8,
  white_plaster_rough_01: 1.0,
  painted_worn_brick: 1.8,
  brick_wall_02: 2.0,
  painted_concrete: 2.0,
  granite_tile: 2.3,
  corrugated_iron: 1.1,
  terrazzo_tiles: 2.0,
  concrete_floor_worn_001: 3.0,
  rusty_corrugated_iron: 2.0,
  clean_asphalt: 2.1,
  concrete_pavers: 1.9,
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

/** One surface's maps, loaded once. */
export function loadSurface(slug: SurfaceSlug): Promise<SurfaceSet> {
  let p = sets.get(slug);
  if (!p) {
    const tile = TILE_M[slug];
    p = Promise.all(['diff', 'nor_gl', 'arm'].map((m) => loadImage(`textures/${slug}/${slug}_${m}.jpg`))).then(([d, n, a]) => {
      const arm = texture(a, false, tile, `${slug}_arm`);
      return {
        slug,
        tile,
        metal: METAL.has(slug),
        map: texture(d, true, tile, `${slug}_diff`),
        normalMap: texture(n, false, tile, `${slug}_nor_gl`),
        roughnessMap: arm,
        aoMap: arm,
        arm,
      };
    });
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
