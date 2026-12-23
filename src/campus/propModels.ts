// Poly Haven props (CC0) drawn as instances: school desks and chairs, ceiling fans, shelves, beds,
// lab and workshop kit, bins, lamps, flood lights, planters, cameras. scripts/build-props.mjs makes
// the compact GLBs (public/assets/models/<slug>/<slug>.glb: parts merged per material, simplified,
// 512 px textures, and a light far version of each part).
//
// Each model is drawn twice over: the full one near the viewer, the light one beyond (a classroom
// block holds some three hundred desks and chairs, a hostel ninety beds). Props in a building come
// and go with its interior (PropSet: full ones on the viewer's storey and close by); props out on
// campus are re-picked near the camera every few frames (PropField), so the far ones cost nothing.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { assetUrl, shrinkTexture } from '../render/textures.ts';
import { litIndoors } from './interiors/kit.ts';

export const PROP_IDS = [
  'SchoolDesk_01', 'SchoolChair_01', 'standing_chalkboard_01', 'ceiling_fan', 'wooden_bookshelf_worn', 'drawer_cabinet', 'old_bed_frame',
  'industrial_microscope', 'retro_multimeter', 'circuit_board', 'metal_stool_01', 'bench_vice_01', 'tool_cart', 'cement_bag', 'old_tyre',
  'clipboard', 'pot_enamel_01', 'planter_pot_clay', 'plastic_monobloc_chair_01', 'round_wooden_table_01', 'metal_trash_can',
  'street_lamp_01', 'flood_lights', 'WetFloorSign_01', 'security_camera_01', 'water_manhole_cover', 'potted_plant_02',
  'portable_welding_cart', 'cardboard_box_01', 'potted_plant_04',
  // The cafeteria (study.ts canteen): its tables, benches, water jugs and chiya flasks.
  'wooden_table_02', 'painted_wooden_bench', 'metal_jug', 'plastic_thermos',
  // The go-kart race's course (raceTrack.ts), with old_tyre above: barriers closing side roads, oil drums.
  'concrete_road_barrier', 'Barrel_01',
  // The game's own vehicles, parked: Kalki's buggy (kart.ts) and the scrambler (bikeModel.ts), in the
  // Automobile workshops, the car wash and the motorcycle parking.
  'kalki', 'bike',
] as const;
/**
 * Props made from another one's model rather than a GLB of their own. `sandbag`: Poly Haven has no sandbag, so it is
 * the cement bag's mesh (the same filled sack: its creases are in the geometry and the normal map) laid flat, its
 * printed paper swapped for plain woven polypropylene, the white sacks sandbags are filled in here.
 */
export type DerivedPropId = 'sandbag';
export type PropId = (typeof PROP_IDS)[number] | DerivedPropId;

/** `cast`: false for a small part that throws no shadow worth its draw (see VEHICLES). */
type Part = { geometry: THREE.BufferGeometry; material: THREE.Material; cast?: boolean };

/**
 * The vehicles aren't built like the props (their origin is not at their foot, and Kalki is 37 textured parts):
 * here they are set down on y = 0, centred, the scrambler leaning on its side stand, and only the biggest parts
 * cast shadows (each part is a draw, again in the shadow map).
 */
const VEHICLES: Partial<Record<PropId, { lean: number; casters: number }>> = { kalki: { lean: 0, casters: 8 }, bike: { lean: 0.11, casters: 3 } };

interface PropDef {
  /** The full model. */
  parts: Part[];
  /** The light version (empty: the model is light already, drawn full at any distance). */
  far: Part[];
  size: THREE.Vector3;
}

const defs = new Map<PropId, PropDef>();
/** Lamp glass and bulbs: they glow with the campus power after dark (setPropGlow). */
const glowing = new Set<THREE.MeshStandardMaterial>();

/** Loads every prop model (missing ones are skipped: the game then keeps its own simple version). */
export async function loadProps(maxTex = 512): Promise<void> {
  const loader = new GLTFLoader();
  await Promise.all(PROP_IDS.map(async (id) => {
    try {
      const gltf = await loader.loadAsync(assetUrl(`models/${id}/${id}.glb`));
      const parts: Part[] = [];
      const far: Part[] = [];
      gltf.scene.updateMatrixWorld(true);
      gltf.scene.traverse((o) => {
        const m = o as THREE.Mesh;
        if (!m.isMesh) return;
        const g = m.geometry.clone().applyMatrix4(m.matrixWorld);
        const mat = m.material as THREE.MeshStandardMaterial;
        for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'] as const) {
          const t = mat[key];
          if (t) shrinkTexture(t, maxTex);
        }
        if (mat.map) mat.map.anisotropy = 4;
        if (/glass|light|lamp|bulb|tube/i.test(mat.name) && id !== 'flood_lights' && !glowing.has(mat)) {
          mat.emissive = new THREE.Color('#ffe2b0');
          mat.emissiveIntensity = 0;
          glowing.add(mat);
        }
        (/^far/.test(m.name) ? far : parts).push({ geometry: g, material: mat });
      });
      // A vehicle's parts sharing a material become one (the scrambler: six parts, two materials).
      if (VEHICLES[id]) {
        const byMat = new Map<THREE.Material, THREE.BufferGeometry[]>();
        for (const p of parts) byMat.set(p.material, [...(byMat.get(p.material) ?? []), p.geometry]);
        const merged: Part[] = [];
        for (const [material, gs] of byMat) {
          const g = gs.length > 1 ? mergeGeometries(gs) : gs[0];
          if (!g) {
            merged.length = 0;
            break;
          }
          merged.push({ geometry: g, material });
        }
        if (merged.length) parts.splice(0, parts.length, ...merged);
      }
      const box = new THREE.Box3();
      for (const p of parts) {
        p.geometry.computeBoundingBox();
        box.union(p.geometry.boundingBox!);
      }
      const veh = VEHICLES[id];
      if (veh) {
        const c = box.getCenter(new THREE.Vector3());
        const m = new THREE.Matrix4().makeRotationZ(veh.lean).multiply(new THREE.Matrix4().makeTranslation(-c.x, -box.min.y, -c.z));
        box.makeEmpty();
        for (const p of parts) {
          p.geometry.applyMatrix4(m);
          p.geometry.computeBoundingBox();
          box.union(p.geometry.boundingBox!);
        }
        // A lean lifts one side's tyre edge off the ground: set it back down.
        const lift = box.min.y;
        for (const p of parts) p.geometry.translate(0, -lift, 0);
        box.translate(new THREE.Vector3(0, -lift, 0));
        const big = parts.map((p) => p.geometry.boundingBox!.getSize(new THREE.Vector3()).length()).sort((a, b) => b - a)[veh.casters - 1] ?? 0;
        for (const p of parts) p.cast = p.geometry.boundingBox!.getSize(new THREE.Vector3()).length() >= big;
      }
      for (const p of [...parts, ...far]) p.geometry.computeBoundingSphere();
      // A part without a light version keeps its full one at a distance too.
      const lite = far.length ? parts.map((p) => far.find((f) => f.material === p.material) ?? p) : [];
      defs.set(id, { parts, far: lite, size: box.getSize(new THREE.Vector3()) });
    } catch {
      // Not built (or failed to load): callers fall back.
    }
  }));
  deriveSandbag();
}

/** The sandbag (DerivedPropId): the cement bag (it lies flat, 0.46 × 0.18 × 0.70 m) re-dressed as a woven sack. */
function deriveSandbag(): void {
  const cb = defs.get('cement_bag');
  if (!cb) return;
  const weave = wovenSackTexture();
  const mats = new Map<THREE.Material, THREE.MeshStandardMaterial>();
  const sack = (m: THREE.Material): THREE.MeshStandardMaterial => {
    let s = mats.get(m);
    if (!s) {
      s = (m as THREE.MeshStandardMaterial).clone();
      s.name = 'sandbag';
      s.map = weave;
      s.color.set('#ffffff');
      s.metalness = 0;
      s.roughness = 0.95;
      s.roughnessMap = null;
      mats.set(m, s);
    }
    return s;
  };
  const parts: Part[] = cb.parts.map((p) => ({ geometry: p.geometry.clone(), material: sack(p.material) }));
  const box = new THREE.Box3();
  for (const p of parts) {
    p.geometry.computeBoundingBox();
    box.union(p.geometry.boundingBox!);
  }
  const c = box.getCenter(new THREE.Vector3());
  for (const p of parts) {
    p.geometry.translate(-c.x, -box.min.y, -c.z);
    p.geometry.computeBoundingSphere();
  }
  defs.set('sandbag', { parts, far: [], size: box.getSize(new THREE.Vector3()) });
}

/** Woven polypropylene: an off-white weave of flat tapes, a stitched hem across each end, rain and mud on it. */
function wovenSackTexture(): THREE.CanvasTexture {
  const S = 256;
  const cv = document.createElement('canvas');
  cv.width = S;
  cv.height = S;
  const g = cv.getContext('2d')!;
  g.fillStyle = '#d9d2bf';
  g.fillRect(0, 0, S, S);
  // The tapes: 4 px each way, alternately a shade lighter and darker (over and under).
  for (let y = 0; y < S; y += 4) {
    for (let x = 0; x < S; x += 4) {
      const over = ((x >> 2) + (y >> 2)) % 2 === 0;
      const n = Math.sin(x * 12.9898 + y * 78.233) * 43758.5453;
      const j = (n - Math.floor(n) - 0.5) * 10;
      const v = (over ? 222 : 200) + j;
      g.fillStyle = `rgb(${v},${v - 6},${v - 22})`;
      g.fillRect(x, y, over ? 4 : 3, over ? 3 : 4);
    }
  }
  // A hem stitched across near each end.
  g.strokeStyle = 'rgba(120,110,90,0.7)';
  g.lineWidth = 1.5;
  g.setLineDash([5, 3]);
  for (const y of [14, S - 14]) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(S, y);
    g.stroke();
  }
  g.setLineDash([]);
  // Mud and wet patches.
  for (let i = 0; i < 18; i += 1) {
    const n = Math.sin(i * 91.7) * 1e4;
    const r = n - Math.floor(n);
    const x = r * S;
    const y = ((r * 7.13) % 1) * S;
    const rad = 6 + ((r * 13.7) % 1) * 22;
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, i % 3 ? 'rgba(110,92,64,0.35)' : 'rgba(80,70,55,0.3)');
    grd.addColorStop(1, 'rgba(110,92,64,0)');
    g.fillStyle = grd;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 4;
  return t;
}

/** One copy of a prop as ordinary meshes (for a single thing, such as a mission's pick-up), or null when not loaded. */
export function propObject(id: PropId): THREE.Group | null {
  const def = defs.get(id);
  if (!def) return null;
  const g = new THREE.Group();
  for (const p of def.parts) {
    const m = new THREE.Mesh(p.geometry, p.material);
    m.castShadow = p.cast !== false;
    m.receiveShadow = true;
    g.add(m);
  }
  g.name = id;
  return g;
}

export function hasProp(id: PropId): boolean {
  return defs.has(id);
}

/** Size of a prop's model (m): x across, y up, z deep. */
export function propSize(id: PropId): THREE.Vector3 {
  return defs.get(id)?.size ?? new THREE.Vector3(1, 1, 1);
}

/**
 * One instance of every model part (full and light), for the shader warm-up behind the loading
 * screen: most props only reach the scene when a building's interior is built near the camera,
 * and compiling their shaders then stalled the first frames after loading. Each part comes twice, as
 * the campus draws it (full parts casting shadows) and as a room draws it (interior.ts PropSet: the
 * lamp-lit copy of its material, interiors/kit.ts litIndoors, and no shadow). Those copies are shaders
 * of their own, and compiling one when a building streamed in froze play for up to a second.
 */
export function propWarmers(): THREE.Object3D[] {
  const out: THREE.Object3D[] = [];
  const add = (p: Part, material: THREE.Material, cast: boolean) => {
    const im = new THREE.InstancedMesh(p.geometry, material, 1);
    im.setMatrixAt(0, new THREE.Matrix4());
    im.castShadow = cast;
    im.receiveShadow = true;
    im.frustumCulled = false;
    out.push(im);
  };
  for (const def of defs.values()) {
    for (const p of new Set([...def.parts, ...def.far])) {
      add(p, p.material, def.parts.includes(p) && p.cast !== false);
      add(p, litIndoors(p.material), false);
    }
  }
  return out;
}

/** Lamp glass and bulbs: 0 off, 1 full (the campus power after dark). */
export function setPropGlow(v: number): void {
  for (const m of glowing) m.emissiveIntensity = v * 1.6;
}

const _q = new THREE.Quaternion();
const _s = new THREE.Vector3();
const _p = new THREE.Vector3();
const UP = new THREE.Vector3(0, 1, 0);

/** A placement matrix: at (x, y, z), turned ry about up, scaled. */
export function placeAt(x: number, y: number, z: number, ry: number, scale = 1, out = new THREE.Matrix4()): THREE.Matrix4 {
  return out.compose(_p.set(x, y, z), _q.setFromAxisAngle(UP, ry), _s.setScalar(scale));
}

/**
 * One model's instances: the full model's parts and the light version's, each an InstancedMesh
 * with room for `cap`. Only the full ones cast shadows (when `shadows`).
 */
class Batch {
  readonly meshes: THREE.InstancedMesh[] = [];
  private readonly near: THREE.InstancedMesh[] = [];
  private readonly far: THREE.InstancedMesh[] = [];

  /** `material`: swaps each part's material (indoors, the rooms' lamp-lit copies: interiors/kit.ts litIndoors). */
  constructor(id: PropId, def: PropDef, cap: number, shadows: boolean, cull: boolean, group: THREE.Group, material?: (m: THREE.Material) => THREE.Material) {
    const make = (p: Part, cast: boolean, tag: string) => {
      const mat = material ? (Array.isArray(p.material) ? p.material.map(material) : material(p.material)) : p.material;
      const im = new THREE.InstancedMesh(p.geometry, mat, cap);
      im.count = 0;
      im.castShadow = cast;
      im.receiveShadow = true;
      im.frustumCulled = cull;
      im.name = `prop-${id}${tag}`;
      this.meshes.push(im);
      group.add(im);
      return im;
    };
    for (const p of def.parts) this.near.push(make(p, shadows && p.cast !== false, ''));
    for (const p of def.far) this.far.push(make(p, false, '-far'));
  }

  /** Draws `near` placements as the full model and `far` ones as the light version. */
  fill(near: readonly THREE.Matrix4[], far: readonly THREE.Matrix4[]): void {
    // No light version: the full model everywhere.
    const n = this.far.length ? near : [...near, ...far];
    const set = (ims: THREE.InstancedMesh[], list: readonly THREE.Matrix4[]) => {
      for (const im of ims) {
        for (let i = 0; i < list.length; i += 1) im.setMatrixAt(i, list[i]);
        im.count = list.length;
        im.instanceMatrix.needsUpdate = true;
        if (im.frustumCulled && list.length) im.computeBoundingSphere();
        im.visible = list.length > 0;
      }
    };
    set(this.near, n);
    if (this.far.length) set(this.far, far);
  }
}

export interface PropPlacement {
  id: PropId;
  m: THREE.Matrix4;
  /** Floor level of its storey (indoors). */
  floor?: number;
}

/**
 * A building's props: the full models within `near` metres on the viewer's storey (`storey` high),
 * the light ones elsewhere. Re-sorted as the viewer moves.
 */
export class PropSet {
  readonly group = new THREE.Group();
  private readonly batches = new Map<PropId, { b: Batch; items: { x: number; z: number; floor: number; m: THREE.Matrix4 }[] }>();
  private readonly near: number;
  private readonly storey: number;
  private readonly last = new THREE.Vector3(Infinity, 0, 0);
  private readonly n: THREE.Matrix4[] = [];
  private readonly f: THREE.Matrix4[] = [];

  constructor(list: PropPlacement[], o: { shadows: boolean; near: number; storey: number; material?: (m: THREE.Material) => THREE.Material }) {
    this.group.name = 'props';
    this.near = o.near;
    this.storey = o.storey;
    const byId = new Map<PropId, PropPlacement[]>();
    for (const p of list) {
      if (!defs.has(p.id)) continue;
      const l = byId.get(p.id) ?? [];
      l.push(p);
      byId.set(p.id, l);
    }
    for (const [id, ps] of byId) {
      const b = new Batch(id, defs.get(id)!, ps.length, o.shadows, true, this.group, o.material);
      const items = ps.map((p) => ({ x: p.m.elements[12], z: p.m.elements[14], floor: p.floor ?? p.m.elements[13], m: p.m }));
      b.fill([], items.map((it) => it.m));
      this.batches.set(id, { b, items });
    }
  }

  /** Re-sorts near and far when the viewer has moved half a metre (or `force`). */
  update(cam: THREE.Vector3, force = false): void {
    if (!force && this.last.distanceToSquared(cam) < 0.25) return;
    this.last.copy(cam);
    const r2 = this.near * this.near;
    for (const { b, items } of this.batches.values()) {
      this.n.length = 0;
      this.f.length = 0;
      for (const it of items) {
        const onStorey = cam.y > it.floor - 0.3 && cam.y < it.floor + this.storey + 0.6;
        const close = onStorey && (it.x - cam.x) ** 2 + (it.z - cam.z) ** 2 < r2;
        (close ? this.n : this.f).push(it.m);
      }
      b.fill(this.n, this.f);
    }
  }

  dispose(): void {
    for (const { b } of this.batches.values()) for (const im of b.meshes) im.dispose();
  }
}

/**
 * Props out on campus: every placement of one model, drawn only within `range` of the camera
 * (nearest first, up to `cap`), the full model within `near`, re-picked every few frames.
 */
export class PropField {
  readonly group = new THREE.Group();
  private items: { x: number; z: number; m: THREE.Matrix4 }[] = [];
  private batch: Batch | null = null;
  private range: number;
  private cap: number;
  private nearR: number;
  private wait = 0;
  private order: number[] = [];
  private readonly n: THREE.Matrix4[] = [];
  private readonly f: THREE.Matrix4[] = [];

  constructor(id: PropId, range: number, cap: number, shadows: boolean, near = 35) {
    this.range = range;
    this.cap = cap;
    this.nearR = near;
    this.group.name = `field-${id}`;
    const def = defs.get(id);
    // Spread over the campus: one bounding sphere would cull nothing, so none.
    if (def) this.batch = new Batch(id, def, cap, shadows, false, this.group);
  }

  get ready(): boolean {
    return this.batch !== null;
  }

  add(m: THREE.Matrix4): void {
    const e = m.elements;
    this.items.push({ x: e[12], z: e[14], m: m.clone() });
  }

  get size(): number {
    return this.items.length;
  }

  update(cam: THREE.Vector3, force = false): void {
    if (!this.batch) return;
    if (!force && (this.wait -= 1) > 0) return;
    this.wait = 8;
    const r2 = this.range * this.range;
    const d2 = (i: number) => (this.items[i].x - cam.x) ** 2 + (this.items[i].z - cam.z) ** 2;
    const d = this.order;
    d.length = 0;
    for (let i = 0; i < this.items.length; i += 1) if (d2(i) < r2) d.push(i);
    if (d.length > this.cap) d.sort((a, b) => d2(a) - d2(b));
    const k = Math.min(this.cap, d.length);
    const n2 = this.nearR * this.nearR;
    this.n.length = 0;
    this.f.length = 0;
    for (let i = 0; i < k; i += 1) (d2(d[i]) < n2 ? this.n : this.f).push(this.items[d[i]].m);
    this.batch.fill(this.n, this.f);
  }
}

/**
 * Turn applied to each model so that its front (what the game means by facing) points along +Z:
 * measured in game (scripts/build-props.mjs keeps the sources' axes). Unlisted: already +Z.
 */
export const PROP_FRONT: Partial<Record<PropId, number>> = {};
