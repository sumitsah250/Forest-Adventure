// Roofed footbridges between buildings on an upper floor (buildingOverrides.ts BRIDGES): the one
// joining the Administration building's two halves across the gap between them.
//
// A concrete deck on two edge beams, level with the floor it joins at each end (each building's own
// floor height, so a few centimetres between them become a gentle slope), half-height steel railings
// along both sides, four steel posts carrying a solid roof of the same green metal as the buildings,
// a little wider than the deck. Open underneath (people walk through the gap) and open to the sky
// above the roof. The doorways at both ends are cut by interior.ts (BuildingData.upperDoors).
// Colliders: the deck to walk on, the railings to lean on, the posts and the roof.

import * as THREE from 'three';
import type { PhysicsWorld } from '../physics/physics.ts';
import type { BridgeData } from './buildingOverrides.ts';
import type { BuildingData } from './geo.ts';

/** A building the bridge meets: its ground floor level and wall top (world y), as built. */
export interface BridgeEnd {
  b: BuildingData;
  floor: number;
  top: number;
}

const DECK = 0.22;
const BEAM = 0.32;
const RAIL_H = 1.0;
const CLEAR = 2.55;
const ROOF_T = 0.12;

let mats: Record<'concrete' | 'beam' | 'steel' | 'roof' | 'soffit', THREE.MeshStandardMaterial> | null = null;
function materials() {
  mats ??= {
    concrete: new THREE.MeshStandardMaterial({ color: '#b9b4a8', roughness: 0.9 }),
    beam: new THREE.MeshStandardMaterial({ color: '#d8d2c2', roughness: 0.85 }),
    steel: new THREE.MeshStandardMaterial({ color: '#3d4442', roughness: 0.55, metalness: 0.6 }),
    roof: new THREE.MeshStandardMaterial({ color: '#4f7b6e', roughness: 0.45, metalness: 0.35 }),
    soffit: new THREE.MeshStandardMaterial({ color: '#e7e1d2', roughness: 0.9 }),
  };
  return mats;
}

export function footbridge(br: BridgeData, ends: [BridgeEnd, BridgeEnd], physics: PhysicsWorld): THREE.Group {
  const m = materials();
  const g = new THREE.Group();
  g.name = 'footbridge';
  const [a, c] = br.ends;
  const dx = c[0] - a[0];
  const dz = c[1] - a[1];
  const len = Math.hypot(dx, dz);
  const ux = dx / len;
  const uz = dz / len;
  // Each end at the floor it joins (ground floor + storeys).
  const floorAt = (e: BridgeEnd) => {
    const levels = Math.max(1, e.b.levels ?? 1);
    return e.floor + ((e.top - e.floor) / levels) * br.floor;
  };
  const ya = floorAt(ends[0]);
  const yc = floorAt(ends[1]);
  // Into each wall a little, so the deck meets the doorway sills.
  const over = 0.3;
  const L = len + over * 2;
  const mid = new THREE.Vector3((a[0] + c[0]) / 2, (ya + yc) / 2, (a[1] + c[1]) / 2);
  const ry = Math.atan2(-uz, ux);
  const pitch = Math.atan2(yc - ya, len);
  // Local frame: x along the bridge, y up, z across.
  const frame = new THREE.Group();
  frame.position.copy(mid);
  frame.rotation.set(0, ry, pitch, 'YXZ');
  g.add(frame);
  const W = br.width;
  const box = (mat: THREE.Material, sx: number, sy: number, sz: number, x: number, y: number, z: number, cast = true) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat);
    mesh.position.set(x, y, z);
    mesh.castShadow = cast;
    mesh.receiveShadow = true;
    frame.add(mesh);
    return mesh;
  };
  // Deck and the edge beams under it.
  box(m.concrete, L, DECK, W, 0, -DECK / 2, 0);
  for (const s of [-1, 1]) box(m.beam, L, BEAM, 0.22, 0, -DECK - BEAM / 2 + 0.05, s * (W / 2 - 0.11));
  // Railings: a top rail, a mid rail and balusters, on each side.
  const posts = Math.max(2, Math.round(len / 1.2) + 1);
  for (const s of [-1, 1]) {
    const z = s * (W / 2 - 0.06);
    box(m.steel, len, 0.06, 0.06, 0, RAIL_H, z);
    box(m.steel, len, 0.04, 0.04, 0, RAIL_H * 0.5, z);
    box(m.steel, len, 0.08, 0.08, 0, 0.04, z);
    for (let k = 0; k < posts; k += 1) box(m.steel, 0.04, RAIL_H, 0.04, -len / 2 + (len * k) / (posts - 1), RAIL_H / 2, z, false);
  }
  // Roof posts at the corners and the roof: a slab with its green metal top, falling slightly to one side.
  for (const sx of [-1, 1]) for (const s of [-1, 1]) box(m.steel, 0.1, CLEAR, 0.1, sx * (len / 2 - 0.15), CLEAR / 2, s * (W / 2 - 0.06));
  const roofW = W + 0.5;
  box(m.soffit, L, ROOF_T, roofW, 0, CLEAR + ROOF_T / 2, 0);
  box(m.roof, L + 0.1, 0.05, roofW + 0.1, 0, CLEAR + ROOF_T + 0.025, 0);
  // Fascia along both edges.
  for (const s of [-1, 1]) box(m.roof, L + 0.1, 0.18, 0.04, 0, CLEAR + ROOF_T - 0.02, s * (roofW / 2 + 0.05));
  frame.updateMatrixWorld(true);

  // Colliders (world): deck, railings, posts, roof. Boxes follow the bridge's direction and slope.
  const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, ry, pitch, 'YXZ'));
  const at = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z).applyQuaternion(q).add(mid);
  const addBox = (hx: number, hy: number, hz: number, x: number, y: number, z: number) => {
    const p = at(x, y, z);
    // physics.addBox turns about y only: a slope of a few centimetres over the span is within its step tolerance.
    physics.tag(physics.addBox({ x: p.x, y: p.y, z: p.z, hx, hy, hz, rotY: ry }), 'rock');
  };
  addBox(L / 2, (DECK + BEAM) / 2, W / 2, 0, -(DECK + BEAM) / 2, 0);
  for (const s of [-1, 1]) addBox(len / 2, (RAIL_H + 0.1) / 2, 0.08, 0, (RAIL_H + 0.1) / 2, s * (W / 2 - 0.06));
  addBox(L / 2, ROOF_T, roofW / 2, 0, CLEAR + ROOF_T / 2, 0);
  return g;
}
