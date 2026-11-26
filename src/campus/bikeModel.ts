// The RSG scrambler (public/assets/models/bike/bike.glb, made by scripts/build-bike-model.mjs):
// Sumit's motorbike in mission 10 (props.ts Motorbike) and the Vintage Motorbike on its plinth.
// Nodes: body, wheel_front / wheel_back (pivoted at the axles), and markers for a rider and the
// lamps (seat, grip_l, grip_r, peg_l, peg_r, headlight, taillight). Forward is +Z; 2.16 m long.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { assetUrl } from '../render/textures.ts';

let template: THREE.Group | null = null;
let loading: Promise<void> | null = null;

/** Starts (once) loading the bike; callers draw their own stand-in when it fails. */
export function loadBikeModel(): Promise<void> {
  loading ??= new GLTFLoader().loadAsync(assetUrl('models/bike/bike.glb')).then(
    (gltf) => {
      template = gltf.scene;
    },
    () => undefined,
  );
  return loading;
}

/** A copy of the bike (shared geometry and materials, shadows on), or null if it isn't loaded. */
export function bikeModel(): THREE.Group | null {
  if (!template) return null;
  const m = template.clone(true);
  m.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) {
      o.castShadow = true;
      o.receiveShadow = true;
    }
  });
  return m;
}
