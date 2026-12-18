// The drones' bodies: two real quadcopter models from Poly Pizza, CC-BY 3.0 (credited in CREDITS.md).
//   patrol   MITRA's searchlight drones and the pursuer: "Drone" by Silly Fear, a white camera drone with skids.
//   courier  the runaway courier drone (no searchlight): "Drone" by NateGazzard, a black racing quad.
//
// Each is loaded once (loadDrones, with the props) and boiled down to a few meshes: the still parts merged per
// material, and each of the four propellers on its own so it can spin about its own hub. Centred on its middle,
// scaled to a span that reads from the ground, +z forward. actors.ts Drone builds its body from these, or keeps its
// own simple one when they did not load.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { assetUrl } from '../render/textures.ts';

export type DroneLook = 'patrol' | 'courier';

interface Part {
  geometry: THREE.BufferGeometry;
  material: THREE.Material;
}

export interface DroneDef {
  body: Part[];
  /** Propellers: geometry about the hub, `at` the hub (model space). */
  rotors: (Part & { at: THREE.Vector3 })[];
  /** Where the camera sits under the nose (model space): MITRA's eye goes there. */
  eye: THREE.Vector3;
  /** Height of the model (m). */
  height: number;
}

const LOOKS: Record<DroneLook, { slug: string; span: number; rotor: (m: THREE.Mesh) => boolean }> = {
  // The white drone's propellers and hubs share one blue-grey material (mat16).
  patrol: { slug: 'drone_white', span: 1.3, rotor: (m) => (m.material as THREE.Material).name === 'mat16' },
  // The black one names its propellers Rotor_FL, Rotor_FR, Rotor_BL, Rotor_BR.
  courier: { slug: 'drone_black', span: 1.1, rotor: (m) => /^Rotor_/.test(m.name) },
};

const defs = new Map<DroneLook, DroneDef>();

export function droneDef(look: DroneLook): DroneDef | null {
  return defs.get(look) ?? null;
}

/** Loads both drones (a missing or broken one is skipped: its drones keep the simple body). */
export async function loadDrones(): Promise<void> {
  const loader = new GLTFLoader();
  await Promise.all((Object.keys(LOOKS) as DroneLook[]).map(async (look) => {
    const o = LOOKS[look];
    try {
      const gltf = await loader.loadAsync(assetUrl(`models/${o.slug}/${o.slug}.glb`));
      gltf.scene.updateMatrixWorld(true);
      const meshes: THREE.Mesh[] = [];
      gltf.scene.traverse((n) => {
        if ((n as THREE.Mesh).isMesh) meshes.push(n as THREE.Mesh);
      });
      // Into model space: centred, scaled to the span.
      const all = new THREE.Box3();
      const geos = new Map<THREE.Mesh, THREE.BufferGeometry>();
      for (const m of meshes) {
        const g = m.geometry.clone().applyMatrix4(m.matrixWorld);
        g.computeBoundingBox();
        all.union(g.boundingBox!);
        geos.set(m, g);
      }
      const size = all.getSize(new THREE.Vector3());
      const centre = all.getCenter(new THREE.Vector3());
      const s = o.span / Math.max(size.x, size.z);
      const fit = new THREE.Matrix4().makeScale(s, s, s).multiply(new THREE.Matrix4().makeTranslation(-centre.x, -centre.y, -centre.z));
      for (const g of geos.values()) {
        g.applyMatrix4(fit);
        g.computeBoundingBox();
      }
      // Propellers, grouped by quadrant (the white drone's blades and hubs are separate parts).
      const quads = new Map<string, THREE.Mesh[]>();
      const still = new Map<THREE.Material, THREE.BufferGeometry[]>();
      for (const m of meshes) {
        const g = geos.get(m)!;
        if (o.rotor(m)) {
          const c = g.boundingBox!.getCenter(new THREE.Vector3());
          const key = `${Math.sign(c.x)}${Math.sign(c.z)}`;
          quads.set(key, [...(quads.get(key) ?? []), m]);
        } else {
          const mat = m.material as THREE.Material;
          still.set(mat, [...(still.get(mat) ?? []), g]);
        }
      }
      const body: Part[] = [];
      for (const [material, gs] of still) {
        const merged = gs.length > 1 ? mergeGeometries(gs.map(plain)) : gs[0];
        if (merged) body.push({ geometry: merged, material });
        else for (const g of gs) body.push({ geometry: g, material });
      }
      const rotors: DroneDef['rotors'] = [];
      for (const ms of quads.values()) {
        // The hub: the smallest part of the group (or the only one); the propeller turns about its centre.
        const parts = ms.map((m) => geos.get(m)!);
        const hub = parts.reduce((a, b) => (a.boundingBox!.getSize(new THREE.Vector3()).length() <= b.boundingBox!.getSize(new THREE.Vector3()).length() ? a : b));
        const at = hub.boundingBox!.getCenter(new THREE.Vector3());
        const merged = parts.length > 1 ? mergeGeometries(parts.map(plain)) : parts[0];
        if (!merged) continue;
        merged.translate(-at.x, -at.y, -at.z);
        rotors.push({ geometry: merged, material: ms[0].material as THREE.Material, at });
      }
      for (const p of [...body, ...rotors]) p.geometry.computeBoundingSphere();
      const box = new THREE.Box3().setFromBufferAttribute((body[0]?.geometry.getAttribute('position') ?? new THREE.BufferAttribute(new Float32Array(3), 3)) as THREE.BufferAttribute);
      for (const p of body.slice(1)) box.union(new THREE.Box3().setFromBufferAttribute(p.geometry.getAttribute('position') as THREE.BufferAttribute));
      const eye = new THREE.Vector3(0, box.min.y + (box.max.y - box.min.y) * 0.3, box.max.z * 0.55);
      defs.set(look, { body, rotors, eye, height: box.max.y - box.min.y });
    } catch {
      // Not there or not readable: Drone keeps its own body.
    }
  }));
}

/** Position and normal only (and uv when there is one), non-indexed: so parts of one material always merge. */
function plain(g: THREE.BufferGeometry): THREE.BufferGeometry {
  const n = g.index ? g.toNonIndexed() : g;
  for (const k of Object.keys(n.attributes)) if (k !== 'position' && k !== 'normal' && k !== 'uv') n.deleteAttribute(k);
  if (!n.getAttribute('normal')) n.computeVertexNormals();
  return n;
}
