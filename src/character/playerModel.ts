// Skinned glTF characters (public/assets/models/player/, public/assets/models/npc/): the
// player's own body (survivor.glb, built by scripts/build-player-model.mjs) and anyone
// whose outfit names a model (`outfit.model`): Sumit (sumit_character.glb) and the five
// campus NPC bodies (scripts/build-npc-models.mjs).
// A model's own Idle / Walk / Run / Jump clips, when it has them, play while the
// player moves empty-handed; the game's procedural animator (the same one every
// other humanoid uses) drives everything else, and all of a model without clips.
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
// If a file is missing or fails to load, the built-in procedural character (from
// the outfit) is used instead.

import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { assetUrl, shrinkTexture } from '../render/textures.ts';
import { BONE_NAMES, BONE_PARENT, createHumanoid, type BoneName, type CharacterModel, type Humanoid, type Outfit } from './humanoid.ts';
import { characterLit } from './characterLight.ts';

const MODEL_URLS: Record<CharacterModel, string> = {
  player: 'models/player/survivor.glb',
  sumit: 'models/player/sumit_character.glb',
  woman01: 'models/npc/woman01.glb',
  amber: 'models/npc/amber.glb',
  matt: 'models/npc/matt.glb',
  megane: 'models/npc/megane.glb',
  character5: 'models/npc/character5.glb',
};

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

interface Template {
  geometry: THREE.BufferGeometry;
  materials: THREE.Material[];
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
    .loadAsync(assetUrl(MODEL_URLS[id]))
    .then((gltf) => {
      // Story characters are seen from further away than the player: 512 px textures are plenty.
      templates[id] = buildTemplate(gltf.scene, gltf.animations, id === 'player' ? undefined : 512);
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
 * The game's bone name for a loaded bone. GLTFLoader sanitises node names for
 * animation binding and drops the dots ("shoulder.L" arrives as "shoulderL").
 */
function boneName(loaded: string): BoneName {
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

  // One geometry with a group per original primitive, so the rig has a single mesh.
  const geos: THREE.BufferGeometry[] = [];
  const materials: THREE.Material[] = [];
  for (const m of meshes) {
    const g = m.geometry.clone();
    if (!m.bindMatrix.equals(new THREE.Matrix4())) g.applyMatrix4(m.bindMatrix);
    geos.push(g);
    const mat = Array.isArray(m.material) ? m.material[0] : m.material;
    materials.push(mat);
  }
  const geometry = mergeGeometries(geos, true);
  if (!geometry) throw new Error('player model primitives have mismatched attributes');
  for (const g of geos) g.dispose();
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
  for (const mat of materials) {
    const std = mat as THREE.MeshStandardMaterial;
    for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap'] as const) {
      const t = std[key];
      if (t) shrinkTexture(t, maxTexture);
    }
    if (std.map) std.map.anisotropy = 8;
    // Readable after dark (characterLight.ts); the survivor's near-black outfit also takes the albedo lift.
    characterLit(std, DARK_CLOTH.test(std.name));
  }
  return { geometry, materials, joints, order, boneInverses, armature, clips, unbind };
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
  const mesh = new THREE.SkinnedMesh(t.geometry, t.materials);
  mesh.add(bones.root);
  mesh.bind(skeleton, new THREE.Matrix4());
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.frustumCulled = false;
  mesh.name = id === 'player' ? 'character-player-model' : `character-model-${id}`;
  const root = new THREE.Group();
  root.add(mesh);
  return { root, mesh, bones, outfit, joints: t.joints };
}

// ------------------------------------------------------------------ clips

export interface ClipState {
  /** Horizontal speed (m/s). */
  speed: number;
  grounded: boolean;
  /** Vertical speed (m/s, + up). */
  vy: number;
  /** Clips drive the body (false: the procedural animator does, e.g. weapons out). */
  active: boolean;
  /** How fast the clips hand over when they stop driving the body (1/s; default 8). A swing needs it at once. */
  fadeOut?: number;
}

/** Fastest playback of the walk/run cycles, relative to their own pace. */
const MAX_TEMPO = 1.6;
/**
 * Playback tempo grows more slowly than speed (speed ratio ^ TEMPO_EXP): a person
 * walking faster takes longer steps as well as quicker ones, so a little stride
 * stretch (slight foot slip) reads far more naturally than a sped-up, frantic cycle.
 */
const TEMPO_EXP = 0.6;
/**
 * Above walking pace the procedural gait (planted feet, stride that grows with speed)
 * takes over from the clips: the model's own Run is an in-place jog whose short stride
 * can't keep up with a real run without skating or flailing.
 */
const PROC_FROM = 1.85;
const PROC_FULL = 2.9;

const smoothstep = (x: number) => {
  const t = THREE.MathUtils.clamp(x, 0, 1);
  return t * t * (3 - 2 * t);
};

/**
 * Plays the model's own clips on a player rig. Runs after the procedural animator
 * each frame and blends over its pose (fading in and out as `active` changes).
 * Walk and run are in-place cycles: their playback rate follows the real speed
 * (measured from the planted foot in each clip), so the feet don't slide.
 */
export class PlayerClips {
  private rig: Humanoid;
  private armature: THREE.Object3D;
  private mixer: THREE.AnimationMixer;
  private src = {} as Record<BoneName, THREE.Object3D>;
  private unbind: Record<BoneName, THREE.Quaternion>;
  private idle: THREE.AnimationAction | null;
  private walk: THREE.AnimationAction | null;
  private run: THREE.AnimationAction | null;
  private jump: THREE.AnimationAction | null;
  /** Natural ground speed of the walk and run cycles (m/s). */
  readonly walkSpeed: number;
  readonly runSpeed: number;
  private phase = 0;
  private idleT = 0;
  private jumpT = 0;
  private jumpW = 0;
  private airborne = false;
  private airT = 0;
  /** Overall blend over the procedural pose (0..1). */
  weight = 0;

  private constructor(rig: Humanoid, t: Template) {
    this.rig = rig;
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
    const find = (re: RegExp) => {
      const c = t.clips.find((k) => re.test(k.name));
      if (!c) return null;
      const a = this.mixer.clipAction(c);
      a.play();
      a.setEffectiveWeight(0);
      return a;
    };
    this.idle = find(/idle/i);
    this.walk = find(/walk/i);
    this.run = find(/run|sprint|jog/i);
    this.jump = find(/jump/i);
    this.walkSpeed = this.walk ? this.measureSpeed(this.walk, 1.4) : 1.4;
    this.runSpeed = this.run ? Math.max(this.walkSpeed + 0.5, this.measureSpeed(this.run, 3.8)) : 3.8;
  }

  /** Clip player for a rig made by createPlayerHumanoid (null when it has no clips). */
  static create(rig: Humanoid): PlayerClips | null {
    const t = templates.player;
    if (!t || !t.clips.length || rig.mesh.name !== 'character-player-model') return null;
    return new PlayerClips(rig, t);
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
    for (const a of [this.idle, this.walk, this.run, this.jump]) a?.setEffectiveWeight(a === action ? 1 : 0);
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

  update(dt: number, s: ClipState): void {
    const v = s.speed;
    // Hand over to the procedural gait at running pace (kept while airborne so a jump keeps its clip).
    const proc = s.grounded ? smoothstep((v - PROC_FROM) / (PROC_FULL - PROC_FROM)) : 0;
    const want = s.active ? 1 - proc : 0;
    this.weight = THREE.MathUtils.damp(this.weight, want, want > this.weight ? 6 : s.fadeOut ?? 8, dt);
    if (this.weight < 0.002) return;
    // Locomotion weights: idle -> walk by speed (the run clip only covers the gap up to the procedural run).
    const move = smoothstep(v / 0.5);
    const runF = this.run ? 0.5 * smoothstep((v - this.walkSpeed * 1.5) / Math.max(0.1, PROC_FULL - this.walkSpeed * 1.5)) : 0;
    // One shared cycle phase for walk and run, advanced at the rate that matches the speed.
    if (move > 0.01) {
      const wDur = this.walk?.getClip().duration ?? 1;
      const rDur = this.run?.getClip().duration ?? wDur;
      const tempo = (ratio: number) => Math.min(MAX_TEMPO, Math.pow(Math.max(ratio, 0.35), TEMPO_EXP));
      const rateW = tempo(v / this.walkSpeed) / wDur;
      const rateR = tempo(v / this.runSpeed) / rDur;
      this.phase = (this.phase + dt * THREE.MathUtils.lerp(rateW, rateR, runF)) % 1;
    }
    this.idleT += dt;
    // Jump: skip the wind-up (the jump is instant in game), hold the airborne part,
    // then let the landing play out while blending back to the ground cycle.
    // Real jumps (rising) start at once; a step off a kerb has to last a moment.
    this.airT = s.grounded ? 0 : this.airT + dt;
    if (!s.grounded && !this.airborne && (s.vy > 0.8 || this.airT > 0.2)) {
      this.airborne = true;
      this.jumpT = (this.jump?.getClip().duration ?? 1) * 0.3;
    }
    if (s.grounded) this.airborne = false;
    const jDur = this.jump?.getClip().duration ?? 1;
    this.jumpT = Math.min(this.jumpT + dt, this.airborne ? jDur * 0.62 : jDur);
    this.jumpW = THREE.MathUtils.damp(this.jumpW, this.airborne && this.jump ? 1 : 0, this.airborne ? 14 : 7, dt);
    const ground = 1 - this.jumpW;
    let wIdle = ground * (1 - move);
    let wWalk = ground * move * (1 - runF);
    let wRun = ground * move * runF;
    if (!this.walk) {
      wRun += wWalk;
      wWalk = 0;
    }
    if (!this.run) {
      wWalk += wRun;
      wRun = 0;
    }
    if (!this.idle) {
      wWalk += wIdle;
      wIdle = 0;
    }
    if (this.idle) {
      this.idle.time = this.idleT % this.idle.getClip().duration;
      this.idle.setEffectiveWeight(wIdle);
    }
    if (this.walk) {
      this.walk.time = this.phase * this.walk.getClip().duration;
      this.walk.setEffectiveWeight(wWalk);
    }
    if (this.run) {
      this.run.time = this.phase * this.run.getClip().duration;
      this.run.setEffectiveWeight(wRun);
    }
    if (this.jump) {
      this.jump.time = this.jumpT;
      this.jump.setEffectiveWeight(this.jumpW);
    }
    this.mixer.update(0);
    this.armature.updateMatrixWorld(true);
    this.apply();
  }

  private qProc = new THREE.Quaternion();
  private qClip = new THREE.Quaternion();
  private world = {} as Record<BoneName, THREE.Quaternion>;
  private procWorld = {} as Record<BoneName, THREE.Quaternion>;
  private tmpP = new THREE.Vector3();
  private tmpS = new THREE.Vector3();

  /** Retargets the sampled clip pose onto the rig, blended over the procedural pose. */
  private apply(): void {
    const w = this.weight;
    const bones = this.rig.bones;
    for (const name of BONE_NAMES) {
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
        bw.copy(this.qProc.copy(pw).slerp(this.qClip, w));
        if (name === 'hips') bone.position.lerp(this.tmpP, w);
      }
      bone.quaternion.copy(bw);
      if (parent) bone.quaternion.premultiply(this.qProc.copy(this.world[parent]).invert());
    }
    this.rig.root.updateMatrixWorld(true);
  }
}
