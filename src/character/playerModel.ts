// Skinned glTF characters (public/assets/models/player/, public/assets/models/npc/): the
// player's own body (survivor.glb, built by scripts/build-player-model.mjs) and anyone
// whose outfit names a model (`outfit.model`): Sumit (sumit_character.glb), the five realistic
// campus NPC bodies (scripts/build-npc-models.mjs) and the crowd's low-poly ones (scripts/build-psx-npcs.mjs).
// The player's model carries motion-capture clips (Idle, Walk, Jog, Run, JumpStart, JumpAir,
// Fall, Land; written by tools/retarget_player.py) that drive the body while it moves
// empty-handed (PlayerClips); the game's procedural animator (the same one every other
// humanoid uses) drives everything else (swings, crouching, the Kalki seat), and all of
// a model without clips.
//
// Each model uses the game's bone names but its own proportions and a relaxed
// A-pose. The animator expects identity bind rotations with every arm and leg
// segment hanging straight down (-Y). So the rig is rebuilt in a "straightened"
// bind pose: each limb segment keeps its modelled length but points straight
// down, feet stay flat as modelled, and the mesh is re-bound so it appears in
// that pose. The animator then reads this rig's own joint table (real height)
// instead of the default 1.80 m one. Clip poses are retargeted onto this rig
// exactly: each bone's world rotation from the clip is multiplied by the inverse
// of its straightening correction (see PlayerClips).
//
// A model whose meshes carry face shape keys (Sumit's: scripts/build-sumit-model.mjs) keeps those meshes apart
// from the one merged body (merged, every vertex of the body would carry every key), each its own skinned mesh on
// the same skeleton, and the character gets a Face (face.ts) that drives them: blinking, moods, the mouth talking.
//
// If a file is missing or fails to load, the built-in procedural character (from
// the outfit) is used instead.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { assetUrl, shrinkTexture, textureCapFor } from '../render/textures.ts';
import { BONE_NAMES, BONE_PARENT, createHumanoid, type BoneName, type CharacterModel, type Humanoid, type Outfit, type PsxModel } from './humanoid.ts';
import { characterLit } from './characterLight.ts';
import { Face } from './face.ts';

const MODEL_URLS: Record<Exclude<CharacterModel, PsxModel>, string> = {
  player: 'models/player/survivor.glb',
  sumit: 'models/player/sumit_character.glb',
  woman01: 'models/npc/woman01.glb',
  amber: 'models/npc/amber.glb',
  matt: 'models/npc/matt.glb',
  megane: 'models/npc/megane.glb',
  character5: 'models/npc/character5.glb',
};
/** A model's file: the crowd's low-poly bodies by their pack name ('psx-male-38' is models/npc/psx/male-38.glb). */
const modelUrl = (id: CharacterModel): string => (id.startsWith('psx-') ? `models/npc/psx/${id.slice(4)}.glb` : MODEL_URLS[id as Exclude<CharacterModel, PsxModel>]);

/** Limb segments straightened to point down: bone -> the child joint it reaches. */
const LIMBS: Partial<Record<BoneName, BoneName>> = {
  'upperArm.L': 'foreArm.L', 'foreArm.L': 'hand.L',
  'upperArm.R': 'foreArm.R', 'foreArm.R': 'hand.R',
  'thigh.L': 'shin.L', 'shin.L': 'foot.L',
  'thigh.R': 'shin.R', 'shin.R': 'foot.R',
};
/** The survivor's near-black clothing materials (black jacket, jeans, shoes, gloves, pack). */
const DARK_CLOTH = /^(Jacket|Jeans|Shoes|Gloves|Backpack)$/;
/** Bones that keep the orientation they were modelled with (feet flat on the ground). */
const KEEP = new Set<BoneName>(['foot.L', 'foot.R']);
const DOWN = new THREE.Vector3(0, -1, 0);

/** One skinned mesh's buffers and materials (a group per material). */
interface Part {
  geometry: THREE.BufferGeometry;
  materials: THREE.Material[];
}

interface Template {
  geometry: THREE.BufferGeometry;
  materials: THREE.Material[];
  /** The meshes with face shape keys, kept apart from the merged body: one per set of keys (none for most models). */
  faces: Part[];
  /** How far the straightened bind pose stands above the modelled one (m): the torso's vertices move up by it. */
  lift: number;
  joints: Record<BoneName, [number, number, number]>;
  /** Skin bone names in the order the vertex joint indices refer to. */
  order: BoneName[];
  boneInverses: THREE.Matrix4[];
  /** The file's own skeleton (bones only) and animation clips. */
  armature: THREE.Object3D;
  clips: THREE.AnimationClip[];
  /** Per bone: inverse of (straightening correction * modelled rest rotation). */
  unbind: Record<BoneName, THREE.Quaternion>;
}

const templates: Partial<Record<CharacterModel, Template>> = {};
const loading: Partial<Record<CharacterModel, Promise<boolean>>> = {};

/** Starts (once) loading a character model. Resolves true when it is ready. */
export function loadCharacterModel(id: CharacterModel): Promise<boolean> {
  loading[id] ??= new GLTFLoader()
    .loadAsync(assetUrl(modelUrl(id)))
    .then((gltf) => {
      // Story characters are seen from further away than the player: 512 px textures are plenty. Sumit's face is seen
      // in close-ups, talking: 2048 px (his skin is one 4096 px image for the whole body; the face is a quarter of it).
      templates[id] = buildTemplate(gltf.scene, gltf.animations, id === 'player' ? undefined : id === 'sumit' ? textureCapFor(2048) : 512);
      return true;
    })
    .catch((err: unknown) => {
      console.warn(`[character] Could not load the "${id}" model; using the built-in character.`, err);
      return false;
    });
  return loading[id];
}

/** Starts (once) loading the player's model. Resolves true when it is ready. */
export function loadPlayerModel(): Promise<boolean> {
  return loadCharacterModel('player');
}

/**
 * The player model's skeleton (bones only) and clips, for clip layers (clipLayer.ts): any character can wear a clip
 * sampled on it. Null until the player model has loaded.
 */
export function playerClipRig(): { armature: THREE.Object3D; unbind: Record<BoneName, THREE.Quaternion>; clips: THREE.AnimationClip[]; hipsY: number } | null {
  const t = templates.player;
  return t && t.clips.length ? { armature: t.armature, unbind: t.unbind, clips: t.clips, hipsY: t.joints.hips[1] } : null;
}

/**
 * The game's bone name for a loaded bone. GLTFLoader sanitises node names for
 * animation binding and drops the dots ("shoulder.L" arrives as "shoulderL").
 */
export function boneName(loaded: string): BoneName {
  const key = loaded.replace(/[^A-Za-z0-9]/g, '').toLowerCase();
  const n = BONE_NAMES.find((b) => b.replace(/[^A-Za-z0-9]/g, '').toLowerCase() === key);
  if (!n) throw new Error(`unknown bone "${loaded}" in player model`);
  return n;
}

function buildTemplate(scene: THREE.Object3D, clips: THREE.AnimationClip[], maxTexture?: number): Template {
  scene.updateMatrixWorld(true);
  const meshes: THREE.SkinnedMesh[] = [];
  scene.traverse((o) => {
    if ((o as THREE.SkinnedMesh).isSkinnedMesh) meshes.push(o as THREE.SkinnedMesh);
  });
  if (!meshes.length) throw new Error('player model has no skinned mesh');
  const skeleton = meshes[0].skeleton;
  const order = skeleton.bones.map((b) => boneName(b.name));
  for (const m of meshes) {
    if (m.skeleton.bones.length !== order.length || m.skeleton.bones.some((b, i) => boneName(b.name) !== order[i])) {
      throw new Error('player model meshes must share one skin');
    }
  }

  // Modelled rest pose: world position and rotation of every joint.
  const restP = {} as Record<BoneName, THREE.Vector3>;
  const restQ = {} as Record<BoneName, THREE.Quaternion>;
  for (const name of BONE_NAMES) {
    restP[name] = new THREE.Vector3();
    restQ[name] = new THREE.Quaternion();
  }
  for (const b of skeleton.bones) {
    b.matrixWorld.decompose(restP[boneName(b.name)], restQ[boneName(b.name)], new THREE.Vector3());
  }
  for (const name of BONE_NAMES) {
    if (!order.includes(name) && name !== 'root') throw new Error(`player model is missing bone "${name}"`);
  }

  // Straightened pose: position s and correction rotation r per joint (parents first).
  const s = {} as Record<BoneName, THREE.Vector3>;
  const r = {} as Record<BoneName, THREE.Quaternion>;
  for (const name of BONE_NAMES) {
    const parent = BONE_PARENT[name];
    if (!parent) {
      s[name] = restP[name].clone();
      r[name] = new THREE.Quaternion();
      continue;
    }
    s[name] = restP[name].clone().sub(restP[parent]).applyQuaternion(r[parent]).add(s[parent]);
    const child = LIMBS[name];
    if (child) {
      const d = restP[child].clone().sub(restP[name]).applyQuaternion(r[parent]).normalize();
      r[name] = new THREE.Quaternion().setFromUnitVectors(d, DOWN).multiply(r[parent]);
    } else if (KEEP.has(name)) {
      r[name] = new THREE.Quaternion();
    } else {
      r[name] = r[parent].clone();
    }
  }
  // Straight legs reach a little lower than bent ones: lift so the soles stay on the ground.
  const lift = ((restP['foot.L'].y - s['foot.L'].y) + (restP['foot.R'].y - s['foot.R'].y)) / 2;
  const joints = {} as Record<BoneName, [number, number, number]>;
  for (const name of BONE_NAMES) {
    if (name !== 'root') s[name].y += lift;
    joints[name] = [s[name].x, s[name].y, s[name].z];
  }

  // Re-bind: at bind the rig's bone world matrix is translate(s), so the inverse
  // that shows the mesh straightened is rotate(r * restQ) * originalInverse.
  const boneInverses = order.map((name, i) =>
    new THREE.Matrix4()
      .makeRotationFromQuaternion(r[name].clone().multiply(restQ[name]))
      .multiply(skeleton.boneInverses[i]),
  );

  // One geometry with a group per original primitive, so the rig has a single mesh; the meshes with face shape keys
  // are merged only with those that have the same keys.
  const bound = (m: THREE.SkinnedMesh): THREE.BufferGeometry => {
    const g = m.geometry.clone();
    if (!m.bindMatrix.equals(new THREE.Matrix4())) {
      g.applyMatrix4(m.bindMatrix);
      // Shape keys are offsets: they turn with the mesh but do not move with it.
      const turn = new THREE.Matrix3().setFromMatrix4(m.bindMatrix);
      for (const list of Object.values(g.morphAttributes)) for (const a of list) (a as THREE.BufferAttribute).applyMatrix3(turn);
    }
    return g;
  };
  /** A mesh's shape key names in order (GLTFLoader puts them on the mesh, not on its morph attributes). */
  const keyNames = (m: THREE.SkinnedMesh): string[] => Object.entries(m.morphTargetDictionary ?? {}).sort((a, b) => a[1] - b[1]).map(([n]) => n);
  const merge = (list: THREE.SkinnedMesh[]): Part => {
    const geos = list.map(bound);
    const geometry = mergeGeometries(geos, true);
    if (!geometry) throw new Error('player model primitives have mismatched attributes');
    // mergeGeometries checks the inputs agree on relative shape keys but does not mark its result: unmarked, the
    // offsets would be read as positions and the face fall to the feet the moment a key is above 0.
    geometry.morphTargetsRelative = geos[0].morphTargetsRelative;
    // Named, so the merged mesh's dictionary (and the face) finds each key by name.
    const names = keyNames(list[0]);
    for (const merged of Object.values(geometry.morphAttributes)) merged.forEach((a, i) => (a.name = names[i] ?? String(i)));
    for (const g of geos) g.dispose();
    return { geometry, materials: list.map((m) => (Array.isArray(m.material) ? m.material[0] : m.material)) };
  };
  const keysOf = (m: THREE.SkinnedMesh) => (m.geometry.morphAttributes.position?.length ? keyNames(m).join(' ') || '?' : '');
  const plain = meshes.filter((m) => !keysOf(m));
  if (!plain.length) throw new Error('player model has no mesh without shape keys');
  const { geometry, materials } = merge(plain);
  const keyed = new Map<string, THREE.SkinnedMesh[]>();
  for (const m of meshes) {
    const k = keysOf(m);
    if (!k) continue;
    if (!keyed.has(k)) keyed.set(k, []);
    keyed.get(k)!.push(m);
  }
  const faces = [...keyed.values()].map(merge);
  for (const side of ['L', 'R'] as const) {
    tightenBend(geometry, order, restP, `thigh.${side}`, `shin.${side}`, 0.035, 0.045);
  }
  // The armature (parent of the hips) is kept, bones only, to sample the clips on.
  const hips = skeleton.bones.find((b) => boneName(b.name) === 'hips')!;
  const armature = (hips.parent ?? hips).clone(false);
  armature.add(hips.clone(true));
  armature.position.set(0, 0, 0);
  armature.quaternion.identity();
  armature.scale.set(1, 1, 1);
  const unbind = {} as Record<BoneName, THREE.Quaternion>;
  for (const name of BONE_NAMES) unbind[name] = r[name].clone().multiply(restQ[name]).invert();
  for (const mat of new Set([...materials, ...faces.flatMap((f) => f.materials)])) {
    const std = mat as THREE.MeshStandardMaterial;
    for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'] as const) {
      const t = std[key];
      if (t) shrinkTexture(t, maxTexture);
    }
    if (std.map) std.map.anisotropy = 8;
    // Readable after dark (characterLight.ts); the survivor's near-black outfit also takes the albedo lift.
    characterLit(std, DARK_CLOTH.test(std.name));
  }
  return { geometry, materials, faces, joints, order, boneInverses, armature, clips, unbind, lift };
}

/**
 * The front of a model's clothed torso, for things hung on it (a lanyard: campus/props.ts dressExtras): the
 * furthest-forward vertex within 3 cm of (x, y), bind pose, character space (+z forward). Null where there is none.
 */
const fronts = new WeakMap<Template, (x: number, y: number) => number | null>();
function frontOf(t: Template): (x: number, y: number) => number | null {
  let f = fronts.get(t);
  if (f) return f;
  const pos = t.geometry.attributes.position;
  f = (x, y) => {
    let best: number | null = null;
    for (let i = 0; i < pos.count; i += 1) {
      if (Math.abs(pos.getX(i) - x) > 0.03 || Math.abs(pos.getY(i) + t.lift - y) > 0.03) continue;
      const z = pos.getZ(i);
      if (best === null || z > best) best = z;
    }
    return best;
  };
  fronts.set(t, f);
  return f;
}

/**
 * Re-splits the skin weights across a hinge joint (knee) so the bend happens in a
 * short band around the joint. The source rigs fade thigh into shin over about 20 cm
 * (Unreal-style rigs leave the rest to corrective bones the game doesn't drive), so a
 * bent knee smeared the jeans between the two bones like rubber. Each vertex keeps its
 * combined upper+lower weight; only the split between them changes, by the vertex's
 * distance along the limb from the joint: all lower bone from `below` under it, all
 * upper bone from `above` over it, smooth in between.
 */
function tightenBend(
  geo: THREE.BufferGeometry, order: BoneName[], restP: Record<BoneName, THREE.Vector3>,
  upper: BoneName, lower: BoneName, below: number, above: number,
): void {
  const iu = order.indexOf(upper);
  const il = order.indexOf(lower);
  if (iu < 0 || il < 0) return;
  const joint = restP[lower];
  const axis = restP[upper].clone().sub(joint).normalize();
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const si = geo.getAttribute('skinIndex') as THREE.BufferAttribute;
  const sw = geo.getAttribute('skinWeight') as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i += 1) {
    let ku = -1;
    let kl = -1;
    let free = -1;
    for (let k = 0; k < 4; k += 1) {
      const b = si.getComponent(i, k);
      const w = sw.getComponent(i, k);
      if (w > 0 && b === iu) ku = k;
      else if (w > 0 && b === il) kl = k;
      else if (w <= 0 && free < 0) free = k;
    }
    if (ku < 0 && kl < 0) continue;
    const total = (ku >= 0 ? sw.getComponent(i, ku) : 0) + (kl >= 0 ? sw.getComponent(i, kl) : 0);
    const t = v.fromBufferAttribute(pos, i).sub(joint).dot(axis);
    // Thigh-only vertices far above the knee (hip, buttock) and shin-only ones far below are left alone.
    if (t > above * 3 || t < -below * 3) continue;
    const x = THREE.MathUtils.clamp((t + below) / (above + below), 0, 1);
    const up = total * x * x * (3 - 2 * x);
    // A vertex that needs the other bone but has no slot free keeps its weights.
    if (ku < 0 && up > 0) {
      if (free < 0) continue;
      ku = free;
      si.setComponent(i, ku, iu);
      free = -1;
    }
    if (kl < 0 && total - up > 0) {
      if (free < 0) continue;
      kl = free;
      si.setComponent(i, kl, il);
    }
    if (ku >= 0) sw.setComponent(i, ku, up);
    if (kl >= 0) sw.setComponent(i, kl, total - up);
  }
  si.needsUpdate = true;
  sw.needsUpdate = true;
}

/** The player's character: the loaded model if ready, otherwise the built-in one. */
export function createPlayerHumanoid(outfit: Outfit): Humanoid {
  return createModelHumanoid('player', outfit);
}

/** Anyone's character: the model the outfit names (if loaded), otherwise the built-in one. */
export function createCharacter(outfit: Outfit): Humanoid {
  return outfit.model ? createModelHumanoid(outfit.model, outfit) : createHumanoid(outfit);
}

/**
 * The layer of things drawn only into shadow maps (characters' and signboards' one-draw shadow casters). three.js
 * tests a shadow caster's layers against the view camera, not the light's, so the shadow pass is wrapped to turn
 * this layer on for its length only (`shadowOnlyLayer`); the view's draw list is made before it and never has them.
 */
export const SHADOW_ONLY_LAYER = 1;

/** Call once per renderer (both games): lets layer SHADOW_ONLY_LAYER into its shadow maps and nowhere else. */
export function shadowOnlyLayer(renderer: THREE.WebGLRenderer): void {
  const sm = renderer.shadowMap as THREE.WebGLShadowMap & { render: (lights: THREE.Light[], scene: THREE.Object3D, camera: THREE.Camera) => void };
  const render = sm.render.bind(sm);
  sm.render = (lights, scene, camera) => {
    const had = camera.layers.isEnabled(SHADOW_ONLY_LAYER);
    camera.layers.enable(SHADOW_ONLY_LAYER);
    try {
      render(lights, scene, camera);
    } finally {
      if (!had) camera.layers.disable(SHADOW_ONLY_LAYER);
    }
  };
}
/** A shadow caster is never drawn in colour: any material does. */
const SHADOW_ONLY = new THREE.MeshBasicMaterial({ colorWrite: false });
/** Face parts too small to see beyond FAR_DETAIL metres (eyes, teeth, nails, lashes, brows, the mouth). */
const FACE_PARTS = /eye|teeth|tongue|nail|lash|brow|mouth|tearline|occlusion|cornea/i;

/**
 * Draw calls, not pixels, are what a character costs: each model is one skinned mesh in 7 to 19 parts (one per
 * material), and every part was a draw call in the view and another in the shadow map. Per model, made once:
 *  - `shadow`: the opaque parts in one group, a single draw for the shadow map (hair and lash cards, which
 *    are alpha-tested, are left out: a few centimetres of hair in a shadow texel tens of centimetres wide);
 *  - `far`: the part list without the face details, for a character more than a few metres away.
 */
const lods = new WeakMap<Template, { shadow: THREE.BufferGeometry; far: THREE.BufferGeometry['groups'] }>();
function lodsOf(t: Template): { shadow: THREE.BufferGeometry; far: THREE.BufferGeometry['groups'] } {
  let l = lods.get(t);
  if (l) return l;
  const g = t.geometry;
  /** A part's opaque triangles (index list into its own vertices). */
  const opaque = (p: Part): number[] => {
    const idx: number[] = [];
    for (const grp of p.geometry.groups) {
      const m = p.materials[grp.materialIndex ?? 0] as THREE.MeshStandardMaterial;
      if (m.alphaTest > 0 || m.transparent) continue;
      for (let i = grp.start; i < grp.start + grp.count; i += 1) idx.push(p.geometry.index!.getX(i));
    }
    return idx;
  };
  const shadow = new THREE.BufferGeometry();
  const idx = opaque(t);
  if (!t.faces.length) {
    for (const [k, a] of Object.entries(g.attributes)) if (k === 'position' || k === 'skinIndex' || k === 'skinWeight') shadow.setAttribute(k, a);
  } else {
    // The face meshes cast their shadow too (as at rest: a shadow does not show an expression).
    const parts = [t, ...t.faces];
    const all = parts.map((p) => {
      const s = new THREE.BufferGeometry();
      for (const k of ['position', 'skinIndex', 'skinWeight']) s.setAttribute(k, p.geometry.attributes[k]);
      s.setIndex(p === t ? idx : opaque(p));
      return s;
    });
    const merged = mergeGeometries(all, false);
    if (!merged) throw new Error('character shadow parts have mismatched attributes');
    for (const k of ['position', 'skinIndex', 'skinWeight']) shadow.setAttribute(k, merged.attributes[k]);
    idx.length = 0;
    for (let i = 0; i < merged.index!.count; i += 1) idx.push(merged.index!.getX(i));
  }
  shadow.setIndex(shadow.attributes.position.count > 65535 ? new THREE.Uint32BufferAttribute(idx, 1) : new THREE.Uint16BufferAttribute(idx, 1));
  const far = g.groups.filter((grp) => !FACE_PARTS.test(t.materials[grp.materialIndex ?? 0].name));
  l = { shadow, far };
  lods.set(t, l);
  return l;
}

/** Bounds a posed character stays inside (character space: feet at 0), lying down or arms up included. */
const CHARACTER_BOUNDS = new THREE.Sphere(new THREE.Vector3(0, 0.9, 0), 2.1);

function createModelHumanoid(id: CharacterModel, outfit: Outfit): Humanoid {
  const t = templates[id];
  if (!t) return createHumanoid(outfit);
  const bones = {} as Record<BoneName, THREE.Bone>;
  for (const name of BONE_NAMES) {
    const b = new THREE.Bone();
    b.name = name;
    bones[name] = b;
  }
  for (const name of BONE_NAMES) {
    const parent = BONE_PARENT[name];
    const j = t.joints[name];
    if (parent) {
      const pj = t.joints[parent];
      bones[name].position.set(j[0] - pj[0], j[1] - pj[1], j[2] - pj[2]);
      bones[parent].add(bones[name]);
    } else {
      bones[name].position.set(...j);
    }
  }
  const skeleton = new THREE.Skeleton(
    t.order.map((n) => bones[n]),
    t.boneInverses.map((m) => m.clone()),
  );
  // This character's own view of the model's buffers (shared, uploaded once), so its part list can drop the
  // face details when it is far without touching anyone else's.
  const geometry = new THREE.BufferGeometry();
  for (const [k, a] of Object.entries(t.geometry.attributes)) geometry.setAttribute(k, a);
  geometry.setIndex(t.geometry.index);
  for (const grp of t.geometry.groups) geometry.addGroup(grp.start, grp.count, grp.materialIndex);
  const near = geometry.groups;
  const lod = lodsOf(t);
  const mesh = new THREE.SkinnedMesh(geometry, t.materials);
  mesh.add(bones.root);
  mesh.bind(skeleton, new THREE.Matrix4());
  // Its shadow comes from the one-draw caster below.
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  // Culled against fixed bounds (the bind-pose bounds would be computed from every vertex): people behind the
  // camera were drawn too.
  mesh.boundingSphere = CHARACTER_BOUNDS.clone();
  mesh.frustumCulled = true;
  mesh.name = id === 'player' ? 'character-player-model' : `character-model-${id}`;
  // The meshes with face shape keys: on the same skeleton, children of the body (hidden with it); each character its
  // own view of the shared buffers, so its expression and its far part list are its own.
  const faceMeshes: { mesh: THREE.SkinnedMesh; near: THREE.BufferGeometry['groups']; far: THREE.BufferGeometry['groups'] }[] = [];
  for (const f of t.faces) {
    const g = new THREE.BufferGeometry();
    for (const [k, a] of Object.entries(f.geometry.attributes)) g.setAttribute(k, a);
    g.setIndex(f.geometry.index);
    g.morphAttributes = f.geometry.morphAttributes;
    g.morphTargetsRelative = f.geometry.morphTargetsRelative;
    for (const grp of f.geometry.groups) g.addGroup(grp.start, grp.count, grp.materialIndex);
    const fm = new THREE.SkinnedMesh(g, f.materials);
    fm.bind(skeleton, new THREE.Matrix4());
    fm.castShadow = false;
    fm.receiveShadow = true;
    fm.boundingSphere = CHARACTER_BOUNDS.clone();
    fm.frustumCulled = true;
    fm.name = `${mesh.name === 'character-player-model' ? 'character-player' : `character-model-${id}`}-face`;
    mesh.add(fm);
    faceMeshes.push({ mesh: fm, near: g.groups, far: g.groups.filter((grp) => !FACE_PARTS.test(f.materials[grp.materialIndex ?? 0].name)) });
  }
  const shadow = new THREE.SkinnedMesh(lod.shadow, SHADOW_ONLY);
  shadow.bind(skeleton, new THREE.Matrix4());
  shadow.castShadow = true;
  shadow.receiveShadow = false;
  shadow.layers.set(SHADOW_ONLY_LAYER);
  shadow.boundingSphere = CHARACTER_BOUNDS.clone();
  shadow.name = `${mesh.name}-shadow`;
  const root = new THREE.Group();
  root.add(mesh, shadow);
  let showFace = true;
  const detail = (on: boolean) => {
    if (on === showFace) return;
    showFace = on;
    geometry.groups = on ? near : lod.far;
    for (const f of faceMeshes) {
      f.mesh.geometry.groups = on ? f.near : f.far;
      f.mesh.visible = on || f.far.length > 0;
    }
  };
  const face = faceMeshes.length ? new Face(faceMeshes.map((f) => f.mesh)) : undefined;
  return { root, mesh, bones, outfit, joints: t.joints, detail, face, front: frontOf(t) };
}

// ------------------------------------------------------------------ clips

export interface ClipState {
  /** Horizontal speed (m/s). */
  speed: number;
  grounded: boolean;
  /** Vertical speed (m/s, + up). */
  vy: number;
  /** Clips drive the body (false: the procedural animator does, e.g. a swing's crouch, the Kalki seat). */
  active: boolean;
  /**
   * Something in the hands (a weapon held, a swing, a throw): the clips keep the legs and the pelvis, and the upper
   * body (waist up, arms, head) stays the procedural animator's, which aims and grips.
   */
  hands?: boolean;
  /**
   * Strafing (the body faces the aim): the way it moves relative to where it faces (rad, + toward the character's
   * left). The legs turn toward it, and walk backward when it backs off. Null or left out: it goes the way it faces.
   */
  strafeYaw?: number | null;
  /** How fast the clips hand over when they stop driving the body or the upper body (1/s; default 8). A swing needs it at once. */
  fadeOut?: number;
  /**
   * The player's own paces (m/s): at each one its gait clip plays on its own; between two, both blend by
   * speed. Default: Campus Quest's walk 1.9, jog 3.4, sprint 5.8.
   */
  paces?: { walk: number; jog: number; run: number };
  /** Something to look at (world), e.g. whoever the player is talking to; the head turns to it while standing. */
  look?: THREE.Vector3 | null;
  /** Crouched (sneaking, in cover): the crouched idle and walk in place of the standing gaits. */
  crouch?: boolean;
  /**
   * Body language (null: none): forward acceleration along the heading (m/s²), the heading's turn rate (rad/s,
   * + to the left) and the grade underfoot (+ uphill). The body leans with them over the clips.
   */
  body?: { accel: number; turn: number; grade: number } | null;
  /** A vault or a climb under way (player/traversal.ts): the pose it wants instead of the ground and air logic. */
  act?: ActPose | null;
}

/** A traversal move's pose for one frame. */
export interface ActPose {
  /** Clip mix (normalised): the take-off push, tucked in the air, the landing crouch. */
  start: number;
  air: number;
  land: number;
  /** Seconds into the take-off and the landing clips. */
  startTime: number;
  landTime: number;
  /** How deep a landing the body carries on with once the move is over (0..1). */
  landStrength: number;
  /** Wrist targets (world) and how much each hand reaches for its own (0..1). */
  handL: THREE.Vector3;
  handR: THREE.Vector3;
  wL: number;
  wR: number;
  /** Upper body pitched forward (rad), and leaned toward the character's right (rad; negative: left). */
  lean: number;
  roll: number;
  /** The body drawn this much lower than the feet path (m): the hips low over the top in a vault. */
  sink: number;
  /** Both thighs swung out to the character's right (rad; negative: left), the legs going round a planted hand. */
  legSwing: number;
}

// Tuning (see docs/PLAYER_ANIMATION.md).
/**
 * Fastest playback of a gait clip relative to its recorded pace. At or below it the cycle runs exactly as
 * fast as the body moves, so a planted foot stays planted; above it the stride stretches instead (the feet
 * slide a little). 2 never limits at the game's paces.
 */
const MAX_TEMPO = 2;
/** Below this speed (m/s) the idle shows through the walk. */
const IDLE_BELOW = 0.45;
/** Crossfade rates (1/s, higher is quicker): into the air, out of the air or the landing, and between ground clips. */
const FADE_AIR = 12;
const FADE_GROUND = 9;
/** Jump: the take-off plays from here (s; its wind-up crouch is skipped, the game's jump is instant) for this long, then the in-air loop. */
const JUMP_FROM = 0.18;
const JUMP_HOLD = 0.75;
/** Airborne this long (s) without a jump (a step off a kerb) before the body reacts. */
const AIR_AFTER = 0.18;
/** Falling this long (s) turns the in-air pose into the long-fall one. */
const FALL_AFTER = 0.9;
/** Landing: played from the moment the feet hit (s into the clip), held this long while standing (less when moving off). */
const LAND_FROM = 0.2;
const LAND_HOLD = 0.6;
/** Terrain foot IK: how far a foot may reach for a step or a slope (m), and how fast it follows (1/s). */
const IK_REACH = 0.35;
const IK_RATE = 18;
/** Where in a gait cycle the right foot lands (the left lands at 0: retarget_player.py cuts every cycle there). */
const RIGHT_LANDS = 0.5;
/**
 * Looking around while standing: after LOOK_AFTER seconds still, the head glances here and there (up to
 * LOOK_YAW to either side, a little up or down), holding each look LOOK_HOLD seconds, now and then back to
 * straight ahead. LOOK_RATE is how quickly the head turns (1/s).
 */
const LOOK_AFTER = 1.5;
const LOOK_YAW = THREE.MathUtils.degToRad(70);
const LOOK_HOLD: [number, number] = [1.1, 3.2];
const LOOK_RATE = 5;
/**
 * Body language (ClipState.body). Lean: radians of upper-body pitch per m/s² of acceleration along the heading
 * (forward when picking up pace, back when braking), capped at LEAN_FWD / LEAN_BACK; it rides a spring
 * (LEAN_HZ, LEAN_DAMP: under 1 overshoots a little, the settle after a sudden stop). Slopes add GRADE_LEAN per
 * unit grade. Bank: the whole body tips into a turn by BANK per (rad/s × m/s), capped at BANK_MAX.
 */
const LEAN_PER_ACCEL = 0.02;
const LEAN_FWD = 0.1;
const LEAN_BACK = 0.16;
const LEAN_HZ = 1.9;
const LEAN_DAMP = 0.5;
const GRADE_LEAN = 0.22;
const BANK = 0.028;
const BANK_MAX = 0.17;
/** Turning on the spot faster than TURN_STEP rad/s steps the feet round (a walk cycle at up to TURN_PACE m/s) instead of gliding. */
const TURN_STEP = 2.2;
const TURN_PACE = 0.9;
/**
 * Something in the hands (ClipState.hands): the upper body hands over to the procedural animator (it aims and grips)
 * at the state's `fadeOut` rate, and comes back at UPPER_BACK (1/s) once the hands are free. The legs stay the clips'.
 */
const UPPER_BACK = 6;
/**
 * Strafing (ClipState.strafeYaw, the body facing the aim): the legs turn toward the way the body moves, up to LEG_TURN
 * either side (the pelvis takes HIP_SHARE of it, the thighs the rest; any more and the feet slide a little), easing at
 * LEG_RATE (1/s). Moving more than BACK_FROM off the facing (give or take BACK_SLACK, so it doesn't flicker), the gait
 * plays backward with the legs turned toward the opposite way.
 */
const LEG_TURN = THREE.MathUtils.degToRad(60);
const HIP_SHARE = 0.5;
const LEG_RATE = 10;
const BACK_FROM = THREE.MathUtils.degToRad(105);
const BACK_SLACK = THREE.MathUtils.degToRad(15);
/**
 * Hands busy: the clips' pelvis goes to the procedural animator's height, the knees bending or straightening (feet
 * planted). Down by up to PIN_DIP when the animator is lower (a swing's slight crouch); up by up to PIN_RISE only in
 * the crouched clips, which squat deeper than the animator's crouch (a standing leg is nearly straight already).
 */
const PIN_DIP = 0.2;
const PIN_RISE = 0.22;
/** ...and sideways or back by up to PIN_SLIDE (m), following the animator's waist at PIN_RATE (1/s: slow enough that a gait's bob, about 2 a second, mostly stays the clips'). */
const PIN_SLIDE = 0.15;
const PIN_RATE = 3;
/** Bones that keep the procedural pose while the hands are busy (everything from the waist up). */
const UPPER_BONES = new Set<BoneName>(['spine', 'chest', 'neck', 'head', 'shoulder.L', 'upperArm.L', 'foreArm.L', 'hand.L', 'shoulder.R', 'upperArm.R', 'foreArm.R', 'hand.R']);
/** Bones that turn with the legs while strafing (the pelvis turns HIP_SHARE as far). */
const LEG_BONES = new Set<BoneName>(['thigh.L', 'shin.L', 'foot.L', 'toe.L', 'thigh.R', 'shin.R', 'foot.R', 'toe.R']);

const smoothstep = (x: number) => {
  const t = THREE.MathUtils.clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};

type ClipName = 'idle' | 'walk' | 'jog' | 'run' | 'jumpStart' | 'jumpAir' | 'fall' | 'land' | 'crouchIdle' | 'crouchWalk';
const CLIP_NAMES: Record<ClipName, RegExp> = {
  idle: /^idle$/i,
  walk: /^walk$/i,
  jog: /^jog$/i,
  run: /^(run|sprint)$/i,
  jumpStart: /^jump_?start$|^jump$/i,
  jumpAir: /^jump_?air$/i,
  fall: /^fall(ing)?$/i,
  land: /^land(ing)?$/i,
  crouchIdle: /^crouch_?idle$/i,
  crouchWalk: /^crouch_?walk$/i,
};
const GAITS = ['walk', 'jog', 'run'] as const;
type Gait = (typeof GAITS)[number];
/** Bones the forward lean is shared over, and their shares. */
const LEAN_BONES: [BoneName, number][] = [['spine', 0.45], ['chest', 0.55]];

/**
 * Plays the player model's motion-capture clips (written into survivor.glb by tools/retarget_player.py):
 * Idle, Walk, Jog, Run, JumpStart, JumpAir, Fall and Land. Runs after the procedural animator each frame
 * and blends over its pose (fading in and out as `active` changes: a T-scale swing, crouching and the
 * Kalki seat stay procedural).
 *
 * - Ground: idle -> walk -> jog -> run blend by the real speed, between the player's own paces. The gait
 *   clips share one cycle phase (each starts on a left heel strike), advanced by distance travelled over the
 *   blended clips' stride, so the planted foot keeps pace with the ground and walk and run swap legs in step.
 * - Air: a jump plays the take-off and then the in-air loop; a step off an edge goes straight to the in-air
 *   pose; a long drop turns into the falling one; touching down plays the landing (harder after more airtime).
 * - Feet: footstep events follow the clips' heel strikes; on steps and slopes each foot reaches the real
 *   ground with two-bone IK (the pelvis drops for the lower one).
 * Every switch is a crossfade (weights ease toward their targets), so nothing snaps.
 */
export class PlayerClips {
  private rig: Humanoid;
  private armature: THREE.Object3D;
  private mixer: THREE.AnimationMixer;
  private src = {} as Record<BoneName, THREE.Object3D>;
  private unbind: Record<BoneName, THREE.Quaternion>;
  private actions = {} as Record<ClipName, THREE.AnimationAction | null>;
  /** Distance travelled over one cycle of each gait clip (m), measured from its planted foot. */
  private stride = {} as Record<Gait, number>;
  /** Ground speed each gait clip was recorded at (m/s). */
  readonly pace = {} as Record<Gait, number>;
  private phase = 0;
  private idleT = 0;
  private airClipT = 0;
  private startT = 0;
  private landT = 99;
  private landStrength = 0;
  private airT = 0;
  private airborne = false;
  private jumped = false;
  private w = { idle: 0, walk: 0, jog: 0, run: 0, jumpStart: 0, jumpAir: 0, fall: 0, land: 0, crouchIdle: 0, crouchWalk: 0 } as Record<ClipName, number>;
  /** The crouched walk's own clock (it plays at the body's pace; it is in place, about 0.8 m a cycle). */
  private crouchT = 0;
  private ground: ((x: number, z: number, fromY: number) => number) | null;
  private ikL = 0;
  private ikR = 0;
  /** Looking around: how long the player has stood still, the gaze now and where it is going (radians), and when to look elsewhere. */
  private stillT = 0;
  private gaze = { yaw: 0, pitch: 0, toYaw: 0, toPitch: 0, next: 0, amount: 0, side: 1 };
  /** Overall blend over the procedural pose (0..1). */
  weight = 0;
  /** How much of that the upper body takes (0: the procedural animator's, while the hands are busy). */
  upper = 1;
  /** Strafing: how far the legs are turned from the facing (rad, + left), and whether the gait plays backward. */
  legYaw = 0;
  private backward = false;
  /** How much the body is strafing (0..1): no banking into turns then (the aim would tilt). */
  private strafeK = 0;
  private qLeg = new THREE.Quaternion();
  private qHip = new THREE.Quaternion();
  private up = new THREE.Vector3(0, 1, 0);
  /** The spine joint as the procedural animator placed it (character root space), and its rest offset from the hips. */
  private pinFrom = new THREE.Vector3();
  private spineRest = new THREE.Vector3();
  private pinned = false;
  /** How far the waist was stretched this frame to keep the upper body on what the hands hold, and how far the pelvis moved for it (m, + up; for tests). */
  pinOffset = 0;
  pinShift = 0;
  /** How much of the pose the crouched clips are (0..1). */
  private crouchShare = 0;
  /** A foot landing in a gait clip (for footstep sounds): side (1 left, -1 right) and strength (0..1). */
  onFootPlant: ((side: 1 | -1, strength: number) => void) | null = null;

  private constructor(rig: Humanoid, t: Template, ground: ((x: number, z: number, fromY: number) => number) | null) {
    this.rig = rig;
    this.ground = ground;
    this.spineRest.copy(rig.bones.spine.position);
    this.armature = t.armature.clone(true);
    this.unbind = t.unbind;
    this.armature.traverse((o) => {
      try {
        this.src[boneName(o.name)] = o;
      } catch {
        // The armature node itself is not a bone.
      }
    });
    this.mixer = new THREE.AnimationMixer(this.armature);
    for (const [name, re] of Object.entries(CLIP_NAMES) as [ClipName, RegExp][]) {
      const c = t.clips.find((k) => re.test(k.name));
      const a = c ? this.mixer.clipAction(c) : null;
      if (a) {
        a.play();
        a.setEffectiveWeight(0);
      }
      this.actions[name] = a;
    }
    const fallback: Record<Gait, number> = { walk: 1.3, jog: 3.1, run: 3.6 };
    for (const g of GAITS) {
      const a = this.actions[g];
      // The pace the retarget measured from the actor's travel (extras.pace); measured from the feet otherwise.
      const recorded = a?.getClip().userData?.pace as number | undefined;
      this.pace[g] = a ? recorded ?? this.measureSpeed(a, fallback[g]) : fallback[g];
      this.stride[g] = this.pace[g] * (a?.getClip().duration ?? 1);
    }
  }

  /** The model has the crouched clips (sneaking plays them; without them the procedural crouch does). */
  get hasCrouch(): boolean {
    return !!this.actions.crouchIdle && !!this.actions.crouchWalk;
  }

  /** Clip player for a rig made by createPlayerHumanoid (null when its model has no clips). */
  static create(rig: Humanoid, ground: ((x: number, z: number, fromY: number) => number) | null = null): PlayerClips | null {
    const t = templates.player;
    if (!t || !t.clips.length || rig.mesh.name !== 'character-player-model') return null;
    return new PlayerClips(rig, t, ground);
  }

  /** Ground speed of an in-place cycle: how fast the lower (planted) foot moves back. */
  private measureSpeed(action: THREE.AnimationAction, fallback: number): number {
    const clip = action.getClip();
    const n = 90;
    const dt = clip.duration / n;
    const footL = this.src['foot.L'];
    const footR = this.src['foot.R'];
    if (!footL || !footR) return fallback;
    const pl = new THREE.Vector3();
    const pr = new THREE.Vector3();
    const prev = { l: 0, r: 0, low: '' };
    const rates: number[] = [];
    for (const a of Object.values(this.actions)) a?.setEffectiveWeight(a === action ? 1 : 0);
    for (let i = 0; i <= n; i += 1) {
      action.time = i * dt;
      this.mixer.update(0);
      this.armature.updateMatrixWorld(true);
      footL.getWorldPosition(pl);
      footR.getWorldPosition(pr);
      const low = pl.y < pr.y ? 'l' : 'r';
      if (i > 0 && low === prev.low) rates.push(-((low === 'l' ? pl.z : pr.z) - (low === 'l' ? prev.l : prev.r)) / dt);
      prev.l = pl.z;
      prev.r = pr.z;
      prev.low = low;
    }
    action.setEffectiveWeight(0);
    rates.sort((a, b) => a - b);
    const v = rates[Math.floor(rates.length / 2)] ?? 0;
    return v > 0.3 && v < 12 ? v : fallback;
  }

  /** Gait mix at a speed: each gait plays alone at its pace, two neighbours blend between. */
  private gaitMix(v: number, p: { walk: number; jog: number; run: number }): Record<Gait, number> {
    const has = (g: Gait) => !!this.actions[g];
    const list = GAITS.filter(has);
    const out: Record<Gait, number> = { walk: 0, jog: 0, run: 0 };
    if (!list.length) return out;
    const at = (g: Gait) => p[g];
    if (v <= at(list[0])) {
      out[list[0]] = 1;
      return out;
    }
    for (let i = 0; i < list.length - 1; i += 1) {
      const a = list[i];
      const b = list[i + 1];
      if (v <= at(b)) {
        const k = smoothstep((v - at(a)) / Math.max(0.01, at(b) - at(a)));
        out[a] = 1 - k;
        out[b] = k;
        return out;
      }
    }
    out[list[list.length - 1]] = 1;
    return out;
  }

  update(dt: number, s: ClipState): void {
    const act = s.act ?? null;
    // Turning on the spot quickly: the feet step round with it (a slow walk cycle) instead of gliding.
    const turnPace = s.body && s.grounded && !act ? Math.min(TURN_PACE, Math.max(0, Math.abs(s.body.turn) - TURN_STEP) * 0.35) : 0;
    const v = Math.max(s.speed, turnPace);
    const want = s.active ? 1 : 0;
    this.weight = THREE.MathUtils.damp(this.weight, want, want > this.weight ? 6 : s.fadeOut ?? 8, dt);
    // The upper body: the clips' while the hands are free, the procedural animator's while they hold something.
    const upWant = s.hands ? 0 : 1;
    this.upper = THREE.MathUtils.damp(this.upper, upWant, upWant < this.upper ? s.fadeOut ?? 8 : UPPER_BACK, dt);
    const sy = s.strafeYaw ?? null;
    this.strafeK = THREE.MathUtils.damp(this.strafeK, sy === null ? 0 : 1, 8, dt);
    if (this.pinned) {
      // Last frame's waist stretch undone (the procedural animator poses from the rest offsets).
      this.rig.bones.spine.position.copy(this.spineRest);
      this.rig.root.updateMatrixWorld(true);
      this.pinned = false;
      this.pinOffset = 0;
      this.pinShift = 0;
    }
    if (this.weight < 0.002) {
      // Not showing: keep the air state honest so a landing after a swing still reads.
      this.airborne = !s.grounded && this.airborne;
      return;
    }
    const A = this.actions;

    // ---- strafing: the legs turn toward the way the body goes (and walk backward when it backs off)
    let legWant = 0;
    if (sy !== null && s.grounded && !act && s.speed > 0.3) {
      this.backward = Math.abs(sy) > BACK_FROM + (this.backward ? -BACK_SLACK : BACK_SLACK);
      legWant = THREE.MathUtils.clamp(this.backward ? sy - Math.PI * Math.sign(sy) : sy, -LEG_TURN, LEG_TURN);
    } else this.backward = false;
    this.legYaw = THREE.MathUtils.damp(this.legYaw, legWant, LEG_RATE, dt);
    const dir = this.backward ? -1 : 1;

    // ---- air and landing, from the existing grounded / vertical speed state
    if (act) {
      // A vault or a climb sets the pose itself; once it is over, the landing it ended in plays on.
      this.airborne = false;
      this.airT = 0;
      this.airClipT += dt;
      this.landT = act.landTime;
      this.landStrength = act.landStrength;
    } else if (!s.grounded) {
      this.airT += dt;
      if (!this.airborne && (s.vy > 0.8 || this.airT > AIR_AFTER)) {
        this.airborne = true;
        this.jumped = s.vy > 0.8;
        this.startT = JUMP_FROM;
        this.airClipT = 0;
      }
    } else {
      if (this.airborne) {
        this.landT = LAND_FROM;
        // A hop barely dips; a real drop lands hard.
        this.landStrength = THREE.MathUtils.clamp((this.airT - 0.15) / 0.55, 0.3, 1);
      }
      this.airborne = false;
      this.airT = 0;
    }
    if (this.airborne) {
      this.startT += dt;
      this.airClipT += dt;
    }
    if (!act) this.landT += dt;
    this.idleT += dt;

    // ---- targets
    const tgt = { idle: 0, walk: 0, jog: 0, run: 0, jumpStart: 0, jumpAir: 0, fall: 0, land: 0, crouchIdle: 0, crouchWalk: 0 } as Record<ClipName, number>;
    if (act) {
      tgt.jumpStart = A.jumpStart ? act.start : 0;
      tgt.jumpAir = act.air + (A.jumpStart ? 0 : act.start);
      tgt.land = A.land ? act.land : 0;
      if (!A.jumpAir) {
        tgt.fall = tgt.jumpAir;
        tgt.jumpAir = 0;
      }
    } else if (this.airborne) {
      const start = this.jumped && A.jumpStart && this.startT < JUMP_FROM + JUMP_HOLD ? 1 : 0;
      const fall = A.fall && this.airT > FALL_AFTER && s.vy < -2 ? 1 : 0;
      tgt.jumpStart = start;
      tgt.fall = (1 - start) * fall;
      tgt.jumpAir = (1 - start) * (1 - fall);
      if (!A.jumpAir) {
        tgt.fall += tgt.jumpAir;
        tgt.jumpAir = 0;
      }
    } else {
      // Landing: held while standing, let go quickly when moving off.
      const moving = smoothstep((v - 0.6) / 1.6);
      const hold = LAND_HOLD * (1 - 0.6 * moving);
      const land = A.land && this.landT < LAND_FROM + hold ? this.landStrength * (1 - 0.5 * moving) : 0;
      const ground = 1 - land;
      const move = smoothstep(v / IDLE_BELOW);
      const mix = this.gaitMix(v, s.paces ?? { walk: 1.9, jog: 3.4, run: 5.8 });
      tgt.land = land;
      tgt.idle = ground * (1 - move);
      for (const g of GAITS) tgt[g] = ground * move * mix[g];
      if (!A.idle) {
        tgt.walk += tgt.idle;
        tgt.idle = 0;
      }
      if (s.crouch && A.crouchIdle && A.crouchWalk) {
        // Crouched: the crouched idle and walk take the standing ones' places.
        tgt.crouchIdle = ground * (1 - move);
        tgt.crouchWalk = ground * move;
        tgt.idle = 0;
        for (const g of GAITS) tgt[g] = 0;
        this.crouchT += dir * dt * THREE.MathUtils.clamp(v / 0.8, 0.25, 2) / (A.crouchWalk.getClip().duration || 1);
      }
    }
    // ---- crossfade every layer toward its target, then normalise (the mixer would show the bind pose in any gap)
    let sum = 0;
    for (const k of Object.keys(this.w) as ClipName[]) {
      if (!A[k]) {
        this.w[k] = 0;
        continue;
      }
      const rate = act ? 16 : this.airborne || k === 'land' || k === 'jumpStart' || k === 'jumpAir' || k === 'fall' ? FADE_AIR : FADE_GROUND;
      this.w[k] = THREE.MathUtils.damp(this.w[k], tgt[k], rate, dt);
      sum += this.w[k];
    }
    if (sum < 1e-4) {
      const first = (Object.keys(A) as ClipName[]).find((k) => A[k]);
      if (first) this.w[first] = sum = 1;
    }
    this.crouchShare = (this.w.crouchIdle + this.w.crouchWalk) / sum;

    // ---- gait phase: distance travelled over the blended stride, so the planted foot keeps pace
    const gw = GAITS.reduce((t, g) => t + this.w[g], 0);
    if (gw > 1e-3 && v > 0.02) {
      let stride = 0;
      for (const g of GAITS) stride += (this.w[g] / gw) * this.stride[g];
      let dur = 0;
      for (const g of GAITS) dur += (this.w[g] / gw) * (A[g]?.getClip().duration ?? 1);
      const rate = Math.min(v / Math.max(0.05, stride), MAX_TEMPO / Math.max(0.05, dur));
      const before = this.phase;
      this.phase = (((this.phase + dir * dt * rate) % 1) + 1) % 1;
      // Footsteps where the clips' heels strike (left at 0, right half a cycle on), in either direction.
      if (s.grounded && gw / sum > 0.5) {
        const strength = THREE.MathUtils.clamp(v / 5, 0.25, 1);
        const left = dir > 0 ? this.phase < before : this.phase > before;
        const right = dir > 0 ? before < RIGHT_LANDS && this.phase >= RIGHT_LANDS : before >= RIGHT_LANDS && this.phase < RIGHT_LANDS;
        if (left) this.onFootPlant?.(1, strength);
        else if (right) this.onFootPlant?.(-1, strength);
      }
    }

    // ---- pose the clips
    for (const k of Object.keys(this.w) as ClipName[]) {
      const a = A[k];
      if (!a) continue;
      const d = a.getClip().duration;
      if (k === 'idle') a.time = this.idleT % d;
      else if (k === 'walk' || k === 'jog' || k === 'run') a.time = this.phase * d;
      else if (k === 'jumpStart') a.time = Math.min(act ? act.startTime : this.startT, d);
      else if (k === 'jumpAir' || k === 'fall') a.time = this.airClipT % d;
      else if (k === 'crouchIdle') a.time = this.idleT % d;
      else if (k === 'crouchWalk') a.time = (((this.crouchT % 1) + 1) % 1) * d;
      else a.time = Math.min(this.landT, d);
      a.setEffectiveWeight(this.w[k] / sum);
    }
    this.mixer.update(0);
    this.armature.updateMatrixWorld(true);
    // Hands busy: where the procedural animator put the waist (what the hands hold was placed from that pose).
    const pin = this.weight * (1 - this.upper);
    if (pin > 1e-3) this.rig.root.worldToLocal(this.rig.bones.spine.getWorldPosition(this.pinFrom));
    this.apply();
    // Leaning with the pace and into turns and slopes; a move's own lean, roll, crouch over the top, legs and hands.
    if (act && act.sink > 1e-3) {
      this.rig.root.position.y -= act.sink * this.weight;
      this.rig.root.updateMatrixWorld(true);
    }
    this.bodyLean(dt, s, act);
    if (act) {
      if (Math.abs(act.legSwing) > 1e-3) this.swingLegs(act.legSwing * this.weight);
      this.reachArm('L', act.handL, act.wL * this.weight);
      this.reachArm('R', act.handR, act.wR * this.weight);
      this.rig.root.updateMatrixWorld(true);
    }
    // Standing still (the idle showing): look around, or at whatever the game points out.
    this.stillT = s.grounded && v < 0.15 && !this.airborne ? this.stillT + dt : 0;
    this.lookAround(dt, this.weight * this.upper * (this.w.idle / sum), s.look ?? null);
    if (this.ground && s.grounded && !this.airborne) this.feetOnGround(dt);
    else {
      this.ikL = THREE.MathUtils.damp(this.ikL, 0, IK_RATE, dt);
      this.ikR = THREE.MathUtils.damp(this.ikR, 0, IK_RATE, dt);
    }
    if (pin > 1e-3) this.pinUpper(pin, dt);
    else this.pinLag.set(0, 0, 0);
  }

  /** The pelvis's shift toward the animator's waist (character root space, m), eased so only its slow drift shows. */
  private pinLag = new THREE.Vector3();
  private pinQ = new THREE.Quaternion();
  private pinD = new THREE.Vector3();

  /**
   * Hands busy: the upper body keeps the procedural animator's pose (rotations), but it hangs from the clips' pelvis,
   * which is elsewhere; a gun is placed from the animator's pose, so the hands would come off it. First the pelvis
   * follows the animator's waist with the feet kept planted, eased (PIN_RATE) so it takes the slow differences (a
   * swing's crouch, the crouched clips' deeper squat, sitting back over the heels) and the gait's quick bob stays the
   * clips'. Then the spine joint goes back to where the animator had it (`k` of the way) and the waist takes up the rest.
   */
  private pinUpper(k: number, dt: number): void {
    const b = this.rig.bones;
    const root = this.rig.root;
    const target = root.localToWorld(this.v1.copy(this.pinFrom));
    let now = b.spine.getWorldPosition(this.v2);
    // The difference in the character's own frame, eased, then limited: down by PIN_DIP, up only in the crouched
    // clips (a standing leg is nearly straight already), sideways and back by PIN_SLIDE.
    const rootQ = root.getWorldQuaternion(this.pinQ);
    const off = this.pinD.copy(target).sub(now).applyQuaternion(this.qa.copy(rootQ).invert());
    this.pinLag.lerp(off, 1 - Math.exp(-PIN_RATE * dt));
    const shift = this.v3.copy(this.pinLag);
    shift.y = THREE.MathUtils.clamp(shift.y, -PIN_DIP, PIN_RISE * this.crouchShare);
    const flat = Math.hypot(shift.x, shift.z);
    if (flat > PIN_SLIDE) {
      shift.x *= PIN_SLIDE / flat;
      shift.z *= PIN_SLIDE / flat;
    }
    shift.multiplyScalar(k);
    this.pinShift = shift.y;
    if (shift.lengthSq() > 1e-6) {
      // (Hips space is the character root's, up to its scale of 1.)
      b.hips.position.add(shift);
      root.updateMatrixWorld(true);
      // (Its own vector: the leg IK uses v3 and v4 for its working.)
      const back = this.pinD.copy(shift).applyQuaternion(rootQ).negate();
      this.reachLeg('L', back);
      this.reachLeg('R', back);
      root.updateMatrixWorld(true);
      now = b.spine.getWorldPosition(this.v2);
    }
    this.pinOffset = target.distanceTo(now);
    if (this.pinOffset < 1e-4) return;
    target.lerp(now, 1 - k);
    b.spine.position.copy(b.hips.worldToLocal(target));
    b.spine.updateMatrixWorld(true);
    this.pinned = true;
  }

  private qProc = new THREE.Quaternion();
  private qClip = new THREE.Quaternion();
  private world = {} as Record<BoneName, THREE.Quaternion>;
  private procWorld = {} as Record<BoneName, THREE.Quaternion>;
  private tmpP = new THREE.Vector3();
  private tmpS = new THREE.Vector3();

  /**
   * Retargets the sampled clip pose onto the rig, blended over the procedural pose (the upper body only `upper` as
   * much; strafing, the legs and the pelvis turned toward the way the body goes).
   */
  private apply(): void {
    const bones = this.rig.bones;
    const turn = Math.abs(this.legYaw) > 1e-4;
    if (turn) {
      this.qLeg.setFromAxisAngle(this.up, this.legYaw);
      this.qHip.setFromAxisAngle(this.up, this.legYaw * HIP_SHARE);
    }
    for (const name of BONE_NAMES) {
      const w = UPPER_BONES.has(name) ? this.weight * this.upper : this.weight;
      const parent = BONE_PARENT[name];
      const bone = bones[name];
      const pw = (this.procWorld[name] ??= new THREE.Quaternion());
      const bw = (this.world[name] ??= new THREE.Quaternion());
      // Procedural world rotation (character space) before this pass.
      pw.copy(bone.quaternion);
      if (parent) pw.premultiply(this.procWorld[parent]);
      const src = this.src[name];
      if (!src || name === 'root') {
        bw.copy(pw);
      } else {
        src.matrixWorld.decompose(this.tmpP, this.qClip, this.tmpS);
        // Clip world rotation, undoing the straightening the rig was bound with.
        this.qClip.multiply(this.unbind[name]);
        if (turn && name === 'hips') {
          this.qClip.premultiply(this.qHip);
          this.tmpP.applyQuaternion(this.qHip);
        } else if (turn && LEG_BONES.has(name)) this.qClip.premultiply(this.qLeg);
        bw.copy(this.qProc.copy(pw).slerp(this.qClip, w));
        if (name === 'hips') bone.position.lerp(this.tmpP, w);
      }
      bone.quaternion.copy(bw);
      if (parent) bone.quaternion.premultiply(this.qProc.copy(this.world[parent]).invert());
    }
    this.rig.root.updateMatrixWorld(true);
  }

  // ---------------------------------------------------------------- looking around

  private axis = new THREE.Vector3();
  private qa = new THREE.Quaternion();
  private qb = new THREE.Quaternion();

  /**
   * Curious glances while standing: a gaze (yaw, pitch relative to the body) that eases toward a new target
   * every second or three, spread over the chest (big turns only), the neck and the head, the way a person
   * turns to look. `weight` is how much the standing idle shows; `look` overrides the random glances.
   */
  private lookAround(dt: number, weight: number, look: THREE.Vector3 | null): void {
    const g = this.gaze;
    const want = look ? 1 : smoothstep((this.stillT - LOOK_AFTER) / 1.2);
    g.amount = THREE.MathUtils.damp(g.amount, want * weight, 3, dt);
    if (look) {
      // Toward the point, relative to the body (capped to what a neck can do).
      const head = this.rig.bones.head.getWorldPosition(this.v1);
      const d = this.v2.copy(look).sub(head);
      const inv = this.qa.copy(this.rig.root.quaternion).invert();
      d.applyQuaternion(inv);
      g.toYaw = THREE.MathUtils.clamp(Math.atan2(d.x, d.z), -LOOK_YAW, LOOK_YAW);
      g.toPitch = THREE.MathUtils.clamp(Math.atan2(d.y, Math.hypot(d.x, d.z)), -0.5, 0.35);
    } else if (g.amount > 0.01) {
      g.next -= dt;
      if (g.next <= 0) {
        // Alternate sides mostly, glance back ahead now and then, sometimes down at the ground or up.
        const r = Math.random();
        if (r < 0.22) {
          g.toYaw = (Math.random() - 0.5) * 0.2;
          g.toPitch = (Math.random() - 0.5) * 0.1;
        } else {
          g.side = Math.random() < 0.75 ? -g.side : g.side;
          g.toYaw = g.side * LOOK_YAW * (0.3 + Math.random() * 0.7);
          const p = Math.random();
          g.toPitch = p < 0.18 ? -0.3 - Math.random() * 0.15 : p > 0.88 ? 0.15 + Math.random() * 0.12 : (Math.random() - 0.5) * 0.16;
        }
        g.next = LOOK_HOLD[0] + Math.random() * (LOOK_HOLD[1] - LOOK_HOLD[0]);
      }
    } else {
      g.toYaw = 0;
      g.toPitch = 0;
      g.next = 0.4;
    }
    g.yaw = THREE.MathUtils.damp(g.yaw, g.toYaw, LOOK_RATE, dt);
    g.pitch = THREE.MathUtils.damp(g.pitch, g.toPitch, LOOK_RATE, dt);
    const yaw = g.yaw * g.amount;
    const pitch = g.pitch * g.amount;
    if (Math.abs(yaw) < 1e-3 && Math.abs(pitch) < 1e-3) return;
    const b = this.rig.bones;
    const up = this.axis.set(0, 1, 0);
    // Chest takes part of a big turn, then the neck and the head share the rest; pitch is neck and head only.
    const chestYaw = Math.sign(yaw) * Math.max(0, Math.abs(yaw) - 0.5) * 0.45;
    const rest = yaw - chestYaw;
    const parts: [BoneName, number, number][] = [['chest', chestYaw, 0], ['neck', rest * 0.4, pitch * 0.4], ['head', rest * 0.6, pitch * 0.6]];
    for (const [name, y, p] of parts) {
      if (Math.abs(y) < 1e-4 && Math.abs(p) < 1e-4) continue;
      const bone = b[name];
      bone.updateMatrixWorld(true);
      const world = bone.getWorldQuaternion(this.qb);
      // Yaw about the world vertical; pitch about the body's own side-to-side axis.
      const turn = this.qa.setFromAxisAngle(up, y);
      const side = this.v3.set(1, 0, 0).applyQuaternion(this.rig.root.quaternion).applyAxisAngle(up, y);
      turn.premultiply(new THREE.Quaternion().setFromAxisAngle(side, -p));
      this.setWorld(bone, world.premultiply(turn));
    }
    this.rig.root.updateMatrixWorld(true);
  }

  // ---------------------------------------------------------------- body language

  /** Lean springs: upper-body pitch and whole-body roll (rad) with their rates; the roll's pivot height above the feet (m). */
  private lean = { p: 0, pv: 0, r: 0, rv: 0, pivot: 0 };
  private qLean = new THREE.Quaternion();
  private a1 = new THREE.Vector3();
  private a2 = new THREE.Vector3();

  /**
   * Leans the body over the clips: the upper body pitches forward picking up pace and back braking (a spring, so a
   * sudden stop rocks back and settles), leans into slopes, and the whole body banks into turns about the feet. A
   * traversal move sets its own pitch and roll instead (the roll then pivots at the hips: the legs swing round).
   */
  private bodyLean(dt: number, s: ClipState, act: ActPose | null): void {
    const b = s.body;
    let wantP = 0;
    let wantR = 0;
    if (act) {
      wantP = act.lean;
      wantR = act.roll;
    } else if (b && s.grounded) {
      wantP = THREE.MathUtils.clamp(b.accel * LEAN_PER_ACCEL, -LEAN_BACK, LEAN_FWD) + THREE.MathUtils.clamp(b.grade * GRADE_LEAN, -0.08, 0.12);
      wantR = THREE.MathUtils.clamp(-b.turn * s.speed * BANK, -BANK_MAX, BANK_MAX);
    }
    const L = this.lean;
    // Springs, in steps no longer than 1/60 s (stable at any frame rate).
    const w = 2 * Math.PI * LEAN_HZ;
    const wr = act ? 15 : 9;
    let left = Math.min(dt, 0.1);
    while (left > 1e-5) {
      const h = Math.min(left, 1 / 60);
      left -= h;
      L.pv += (w * w * (wantP - L.p) - 2 * LEAN_DAMP * w * L.pv) * h;
      L.p += L.pv * h;
      L.rv += (wr * wr * (wantR - L.r) - 2 * 0.85 * wr * L.rv) * h;
      L.r += L.rv * h;
    }
    // How much the roll is a move's (the upper body leaning over a hand) rather than a bank (the whole body).
    L.pivot = THREE.MathUtils.damp(L.pivot, act ? 1 : 0, 10, dt);
    // The upper body's lean only while it is the clips' (a weapon held, the procedural animator leans it); no bank
    // while strafing (the aim would tilt).
    const p = L.p * this.weight * this.upper;
    const r = L.r * this.weight;
    const bank = r * (1 - L.pivot) * (1 - this.strafeK);
    const torso = r * L.pivot;
    const root = this.rig.root;
    if (Math.abs(bank) > 1e-4) {
      // About the heading (local +Z; + tips toward the character's right), pivoting at the feet.
      root.quaternion.multiply(this.qLean.setFromAxisAngle(this.axis.set(0, 0, 1), bank));
      root.updateMatrixWorld(true);
    }
    if (Math.abs(p) > 1e-4 || Math.abs(torso) > 1e-4) {
      // Forward about the character's own left axis (local +X) and sideways about its heading (local +Z),
      // shared by the spine and the chest.
      const side = this.a1.set(1, 0, 0).applyQuaternion(root.quaternion);
      const fwd = this.a2.set(0, 0, 1).applyQuaternion(root.quaternion);
      for (const [name, share] of LEAN_BONES) {
        const bone = this.rig.bones[name];
        const world = bone.getWorldQuaternion(this.qb);
        world.premultiply(this.qLean.setFromAxisAngle(side, p * share));
        if (Math.abs(torso) > 1e-4) world.premultiply(this.qLean.setFromAxisAngle(fwd, torso * share));
        this.setWorld(bone, world);
      }
      root.updateMatrixWorld(true);
    }
  }

  /** Swings both thighs out to the character's right by `angle` (rad; negative: left), about the heading. */
  private swingLegs(angle: number): void {
    const fwd = this.a1.set(0, 0, 1).applyQuaternion(this.rig.root.quaternion);
    // A + turn about the heading swings the feet to the character's left: negate for "out to the right".
    this.qLean.setFromAxisAngle(fwd, -angle);
    for (const name of ['thigh.L', 'thigh.R'] as const) {
      const bone = this.rig.bones[name];
      this.setWorld(bone, bone.getWorldQuaternion(this.qb).premultiply(this.qLean));
    }
  }

  // ---------------------------------------------------------------- hands on a ledge

  private h1 = new THREE.Vector3();
  private h2 = new THREE.Vector3();
  private h3 = new THREE.Vector3();
  private h4 = new THREE.Vector3();
  private h5 = new THREE.Vector3();
  private h6 = new THREE.Vector3();
  private hq = new THREE.Quaternion();
  private hq2 = new THREE.Quaternion();

  /**
   * Reaches one hand for a point (world wrist target), `w` of the way from where the clip has it: two-bone IK on
   * the upper arm and forearm, the elbow bending back, out and down; the hand turns flat to the surface, fingers
   * forward over the edge.
   */
  private reachArm(side: 'L' | 'R', target: THREE.Vector3, w: number): void {
    if (w < 1e-3) return;
    w = Math.min(1, w);
    const b = this.rig.bones;
    const upper = b[`upperArm.${side}`];
    const fore = b[`foreArm.${side}`];
    const hand = b[`hand.${side}`];
    const sh = upper.getWorldPosition(this.h1);
    const el = fore.getWorldPosition(this.h2);
    const wr = hand.getWorldPosition(this.h3);
    const l1 = sh.distanceTo(el);
    const l2 = el.distanceTo(wr);
    const goal = this.h4.copy(wr).lerp(target, w);
    const dir = this.h5.copy(goal).sub(sh);
    let d = dir.length();
    dir.multiplyScalar(1 / Math.max(1e-5, d));
    d = THREE.MathUtils.clamp(d, Math.abs(l1 - l2) + 1e-3, (l1 + l2) * 0.999);
    const q = this.rig.root.quaternion;
    // The character's left is local +X; back is local -Z.
    const pole = this.h6.set(side === 'L' ? 0.5 : -0.5, -0.5, -0.7).applyQuaternion(q);
    pole.addScaledVector(dir, -pole.dot(dir));
    if (pole.lengthSq() < 1e-8) pole.set(0, -1, 0);
    pole.normalize();
    const cosA = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
    const sinA = Math.sqrt(1 - cosA * cosA);
    // New elbow, then turn the upper arm onto it (in the world). (sh stays in h1 and dir in h5 throughout.)
    const newEl = this.h4.copy(sh).addScaledVector(dir, l1 * cosA).addScaledVector(pole, l1 * sinA);
    const from = el.sub(sh).normalize();
    const to = newEl.sub(sh).normalize();
    this.setWorld(upper, upper.getWorldQuaternion(this.hq).premultiply(this.hq2.setFromUnitVectors(from, to)));
    // The forearm from where that left it to the wrist target.
    const elNow = fore.getWorldPosition(this.h2);
    const wrNow = hand.getWorldPosition(this.h3);
    const newWr = this.h4.copy(sh).addScaledVector(dir, d);
    const f2 = wrNow.sub(elNow).normalize();
    const t2 = newWr.sub(elNow).normalize();
    this.setWorld(fore, fore.getWorldQuaternion(this.hq).premultiply(this.hq2.setFromUnitVectors(f2, t2)));
    // The hand flat on the top: its bone axis (the forearm's own, in its frame) turned toward forward, a little down and out.
    const axis = this.h2.copy(hand.position).normalize();
    const handQ = hand.getWorldQuaternion(this.hq);
    const now = axis.applyQuaternion(handQ);
    const want = this.h3.set(side === 'L' ? 0.25 : -0.25, -0.35, 0.9).applyQuaternion(q).normalize();
    const turn = this.hq2.setFromUnitVectors(now, want);
    this.qLean.identity().slerp(turn, w);
    this.setWorld(hand, handQ.premultiply(this.qLean));
  }

  // ---------------------------------------------------------------- terrain foot IK

  private v1 = new THREE.Vector3();
  private v2 = new THREE.Vector3();
  private v3 = new THREE.Vector3();
  private v4 = new THREE.Vector3();
  private q1 = new THREE.Quaternion();
  private q2 = new THREE.Quaternion();
  private q3 = new THREE.Quaternion();

  /**
   * The clips walk on a flat floor at the character's origin. On a stair or a slope, each foot is moved to
   * the real ground under it (eased, within reach): the pelvis drops for the lower foot and the other leg
   * bends with two-bone IK, the knee staying in the plane the clip had it in, the foot keeping its angle.
   */
  private feetOnGround(dt: number): void {
    const b = this.rig.bones;
    const rootY = this.rig.root.position.y;
    const ankleL = b['foot.L'].getWorldPosition(this.v1);
    const ankleR = b['foot.R'].getWorldPosition(this.v2);
    const reach = (p: THREE.Vector3) => THREE.MathUtils.clamp(this.ground!(p.x, p.z, rootY + 0.6) - rootY, -IK_REACH, IK_REACH);
    const w = this.weight;
    this.ikL = THREE.MathUtils.damp(this.ikL, reach(ankleL) * w, IK_RATE, dt);
    this.ikR = THREE.MathUtils.damp(this.ikR, reach(ankleR) * w, IK_RATE, dt);
    const drop = Math.max(0, -Math.min(this.ikL, this.ikR));
    if (drop < 1e-3 && Math.abs(this.ikL) < 1e-3 && Math.abs(this.ikR) < 1e-3) return;
    // Pelvis down (the root bone is not rotated, so hips space y is world y up to the character's scale of 1).
    b.hips.position.y -= drop;
    this.rig.root.updateMatrixWorld(true);
    this.liftLeg('L', this.ikL + drop);
    this.liftLeg('R', this.ikR + drop);
    this.rig.root.updateMatrixWorld(true);
  }

  /** Raises one ankle by `up` metres (world) with two-bone IK on thigh and shin. */
  private liftLeg(side: 'L' | 'R', up: number): void {
    if (Math.abs(up) < 1e-3) return;
    this.reachLeg(side, this.legMove.set(0, up, 0));
  }

  private legMove = new THREE.Vector3();

  /** Moves one ankle by `move` (world, m; as far as the leg reaches) with two-bone IK on thigh and shin, the foot keeping its angle. */
  private reachLeg(side: 'L' | 'R', move: THREE.Vector3): void {
    if (move.lengthSq() < 1e-6) return;
    const b = this.rig.bones;
    const thigh = b[`thigh.${side}`];
    const shin = b[`shin.${side}`];
    const foot = b[`foot.${side}`];
    const hip = thigh.getWorldPosition(new THREE.Vector3());
    const knee = shin.getWorldPosition(new THREE.Vector3());
    const ankle = foot.getWorldPosition(new THREE.Vector3());
    const footWorld = foot.getWorldQuaternion(this.q3);
    const l1 = hip.distanceTo(knee);
    const l2 = knee.distanceTo(ankle);
    const target = this.v3.copy(ankle).add(move);
    // Knee plane: keep the clip's bend direction.
    const toT = this.v4.copy(target).sub(hip);
    let d = toT.length();
    const dir = toT.multiplyScalar(1 / Math.max(1e-5, d));
    d = THREE.MathUtils.clamp(d, Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-3);
    const cosA = THREE.MathUtils.clamp((l1 * l1 + d * d - l2 * l2) / (2 * l1 * d), -1, 1);
    const pole = knee.clone().sub(hip);
    pole.addScaledVector(dir, -pole.dot(dir));
    if (pole.lengthSq() < 1e-8) pole.set(0, 0, 1).applyQuaternion(this.rig.root.quaternion).addScaledVector(dir, -dir.z);
    pole.normalize();
    const newKnee = hip.clone().addScaledVector(dir, l1 * cosA).addScaledVector(pole, l1 * Math.sqrt(1 - cosA * cosA));
    const newAnkle = hip.clone().addScaledVector(dir, d);
    // Thigh: turn (in the world) from the old knee direction to the new one.
    const turnThigh = this.q1.setFromUnitVectors(knee.clone().sub(hip).normalize(), newKnee.clone().sub(hip).normalize());
    const thighWorld = thigh.getWorldQuaternion(new THREE.Quaternion()).premultiply(turnThigh);
    this.setWorld(thigh, thighWorld);
    // Shin: from where the thigh turn left it to the new ankle.
    shin.updateMatrixWorld(true);
    const kneeNow = shin.getWorldPosition(new THREE.Vector3());
    const ankleNow = foot.getWorldPosition(new THREE.Vector3());
    const turnShin = this.q2.setFromUnitVectors(ankleNow.sub(kneeNow).normalize(), newAnkle.clone().sub(kneeNow).normalize());
    const shinWorld = shin.getWorldQuaternion(new THREE.Quaternion()).premultiply(turnShin);
    this.setWorld(shin, shinWorld);
    // Foot keeps the angle the clip gave it.
    foot.updateMatrixWorld(true);
    this.setWorld(foot, footWorld);
  }

  /** Sets a bone's world rotation (its parent's is current). */
  private setWorld(bone: THREE.Object3D, q: THREE.Quaternion): void {
    const parent = bone.parent!.getWorldQuaternion(new THREE.Quaternion());
    bone.quaternion.copy(parent.invert().multiply(q));
    bone.updateMatrixWorld(true);
  }
}

// ------------------------------------------------------------------ one-shot clips on any character

/**
 * Plays one of the player model's motion-capture clips on any character (the campus people: getting up after a
 * fall, flinching at a blow). Every rig is built the same way (straightened limbs, the game's 22 bones), so a clip's
 * world rotations carry from the player's skeleton to theirs; the hips are scaled to the character's own height.
 * Laid over whatever pose the body already has (call after the procedural animator), with a weight.
 */
export class ClipPose {
  private rig: Humanoid;
  private armature: THREE.Object3D;
  private mixer: THREE.AnimationMixer;
  private src = {} as Record<BoneName, THREE.Object3D>;
  private unbind: Record<BoneName, THREE.Quaternion>;
  private clips: THREE.AnimationClip[];
  private action: THREE.AnimationAction | null = null;
  private hipScale: number;
  /** Seconds into the clip playing, and its length. */
  time = 0;
  duration = 0;
  private fadeIn = 0.1;
  private fadeOut = 0.2;
  private w = new THREE.Quaternion();
  private q = new THREE.Quaternion();
  private p = new THREE.Vector3();
  private s = new THREE.Vector3();
  private world = {} as Record<BoneName, THREE.Quaternion>;

  private constructor(rig: Humanoid, t: Template) {
    this.rig = rig;
    this.armature = t.armature.clone(true);
    this.unbind = t.unbind;
    this.clips = t.clips;
    this.armature.traverse((o) => {
      try {
        this.src[boneName(o.name)] = o;
      } catch {
        // The armature node itself is not a bone.
      }
    });
    this.mixer = new THREE.AnimationMixer(this.armature);
    this.hipScale = rig.joints.hips[1] / Math.max(0.1, t.joints.hips[1]);
  }

  /** A clip player for `rig` (null until the player model, which carries the clips, has loaded). */
  static create(rig: Humanoid): ClipPose | null {
    const t = templates.player;
    return t && t.clips.length ? new ClipPose(rig, t) : null;
  }

  has(name: string): boolean {
    return this.clips.some((c) => c.name === name);
  }

  /** Starts a clip from its start (or `from` s), easing in over `fadeIn` and out over the last `fadeOut` seconds. */
  play(name: string, o: { from?: number; fadeIn?: number; fadeOut?: number } = {}): boolean {
    const c = this.clips.find((k) => k.name === name);
    if (!c) return false;
    this.mixer.stopAllAction();
    this.action = this.mixer.clipAction(c);
    this.action.play();
    this.action.setEffectiveWeight(1);
    this.time = o.from ?? 0;
    this.duration = c.duration;
    this.fadeIn = o.fadeIn ?? 0.1;
    this.fadeOut = o.fadeOut ?? 0.2;
    return true;
  }

  get playing(): boolean {
    return !!this.action && this.time < this.duration;
  }

  stop(): void {
    this.action = null;
  }

  /** Advances by `dt` and lays the clip over the body at `weight` (times its own fades). Returns the weight shown. */
  update(dt: number, weight = 1): number {
    if (!this.action) return 0;
    this.time = Math.min(this.duration, this.time + dt);
    const fade = Math.min(1, this.time / Math.max(1e-3, this.fadeIn), (this.duration - this.time) / Math.max(1e-3, this.fadeOut));
    const w = THREE.MathUtils.clamp(weight * fade, 0, 1);
    this.action.time = Math.min(this.time, this.duration - 1e-3);
    this.mixer.update(0);
    this.armature.updateMatrixWorld(true);
    const bones = this.rig.bones;
    const procWorld = {} as Record<BoneName, THREE.Quaternion>;
    for (const name of BONE_NAMES) {
      const parent = BONE_PARENT[name];
      const bone = bones[name];
      const pw = (procWorld[name] = bone.quaternion.clone());
      if (parent) pw.premultiply(procWorld[parent]);
      const bw = (this.world[name] ??= new THREE.Quaternion());
      const src = this.src[name];
      if (!src || name === 'root') bw.copy(pw);
      else {
        src.matrixWorld.decompose(this.p, this.q, this.s);
        this.q.multiply(this.unbind[name]);
        bw.copy(this.w.copy(pw).slerp(this.q, w));
        if (name === 'hips') bone.position.lerp(this.p.multiplyScalar(this.hipScale), w);
      }
      bone.quaternion.copy(bw);
      if (parent) bone.quaternion.premultiply(this.w.copy(this.world[parent]).invert());
    }
    this.rig.root.updateMatrixWorld(true);
    if (this.time >= this.duration) this.action = null;
    return w;
  }
}
