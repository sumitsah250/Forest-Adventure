// The race buggies for the WRC Go-Kart Grand Prix (race.ts): copies of Kalki, the Automobile Club's dune
// buggy, built from the same model (kart.ts), each in its racer's paint with its race number on the
// hood, and the rivals at the wheel (the campus's own character models, sitting where the player sits in
// Kalki). The player's buggy is in their own Kalki paint, with their garage upgrades; the rivals drive the
// same machine.
//
// Body space: +Z forward, +X left, +Y up; the origin is between the axles at wheel-centre height.
//
// Handling on top of the shared physics:
//   air control  a little steering (the buggy turns) while all four wheels are off the ground, plus a
//                gentle pull back to level, so buggies mostly land on their wheels
//   boost        SHIFT (the player; a rival on a straight): more torque and a higher top speed while the
//                meter lasts, the exhaust flame lit; the meter refills slowly
//   crash        a hard knock (a wall, a tree, another buggy) cuts the drive and lets the rear go for a
//                moment, with a yaw kick (spin-out). A buggy rammed by another is also shoved away from
//                it, and a hard ram pops it up and rolls it: it can go over (race.ts puts it back)
//   drift        SPACE + steer at speed, as in Kalki, with a mini-turbo on release (the player's)

import * as THREE from 'three';
import { GROUP, groups, type PhysicsWorld } from '../physics/physics.ts';
import type { TerrainData } from '../world/terrain.ts';
import type { Input } from '../core/input.ts';
import type { Player } from '../player/player.ts';
import { Animator } from '../character/animator.ts';
import type { Humanoid, Outfit } from '../character/humanoid.ts';
import { createCharacter } from '../character/playerModel.ts';
import { Vehicle } from '../vehicles/vehicle.ts';
import type { VehicleInput, VehicleSpec } from '../vehicles/vehiclePhysics.ts';
import type { VehicleParts } from '../vehicles/vehicleModel.ts';
import { boostCapacity, buildKalkiCopy, kalkiDriverLayout, kartSpec, type KartUpgrades } from './kart.ts';

/** A racer's paint, number and (for a rival) the driver who sits in the buggy. */
export interface Livery {
  name: string;
  /** Kalki paint: the body panels and the trim (null: as the model was built, black and yellow). */
  body: string | null;
  trim: string | null;
  /** The racer's colour in the HUD and the results. */
  colour: string;
  number: number;
  /** The rival's body (null: the player drives this buggy). */
  outfit: Outfit | null;
}

// ---------------------------------------------------------------- tuning
/** Air control: the turn rate (rad/s) full steering asks for, and how fast it takes hold (1/s). */
const AIR_YAW = 1.3;
const AIR_RESPONSE = 4;
/** In the air: the pull back toward level (rad/s² per rad of tilt), and pitch and roll damping (1/s). */
const AIR_LEVEL = 5;
const AIR_PITCH_DAMP = 0.8;
const AIR_ROLL_DAMP = 1.6;
/** A crash: horizontal speed lost within CRASH_WINDOW steps (m/s) that counts as hitting something. */
const CRASH_DV = 4.5;
const CRASH_WINDOW = 5;
/** Spin-out length (s) for the lightest and the hardest crash, and the yaw kick (rad/s). */
const SPIN_MIN = 0.7;
const SPIN_MAX = 1.7;
const SPIN_KICK = [2, 5.5];
/** Rammed: the shove away from the other buggy (m/s, light to hard), the pop up a hard ram gives and its roll (rad/s). */
const SHOVE = [1.2, 4.2];
const POP_FROM = 0.45;
const POP = 4.5;
const ROLL_FROM = 0.55;
const ROLL = 8;
/** Extra grip on bare earth (the campus calls it "mud", grip 0.62; × 1.3 ≈ short grass). */
const DIRT_GRIP = 1.3;
/** Boost: torque and top speed while it burns, and the meter's refill (share per second). */
const BOOST_TORQUE = 1.8;
const BOOST_TOP = 5;
const BOOST_REFILL = 0.07;

// ==================================================================== the buggy

export class GoKart {
  readonly vehicle: Vehicle;
  readonly parts: VehicleParts;
  readonly spec: VehicleSpec;
  private base: VehicleSpec;
  private upgrades: KartUpgrades;
  readonly livery: Livery;
  /** The rival at the wheel (null: the player's buggy). */
  readonly driver: KartDriver | null;
  /** Driving input for the coming physics steps (the AI's or the player's). */
  input: VehicleInput = { throttle: 0, steer: 0, handbrake: true };
  /** Held on the grid: brakes on. */
  held = true;
  /** Top speed as a share of the buggy's (an AI's pace). */
  pace = 1;
  /** Boost: the meter (0..1), whether it is asked for (SHIFT, or the AI) and whether it burns this step. */
  boost = 1;
  boostHeld = false;
  boosting = false;
  /** Seconds with all four wheels off the ground, and the vertical speed when they left it. */
  airT = 0;
  takeoffVy = 0;
  /** Spinning out after a crash (s left), and after a reset: passing through other buggies (s left). */
  spinT = 0;
  ghostT = 0;
  /** Off the start: no spin-outs for a moment, so the scramble off the grid can't set off a chain of them (s left). */
  graceT = 0;
  /** A ghost that blinks (after a reset) or not (a buggy that has finished, out of everyone's way). */
  private ghostBlinks = true;
  /** Seconds upside down or on its side. */
  upsetT = 0;
  /** Seconds since the wheels last came down from the air (a landing scrubs speed; it is not a crash). */
  private landT = 9;
  /** Drifting (+1 right, -1 left, 0 none), its charge (s) and the mini-turbo left (s). Player only. */
  driftDir = 0;
  driftT = 0;
  turbo = 0;
  /** The driver's flinch (0..1), set by a crash; and seconds of smoke after a hard one. */
  flinch = 0;
  smokeT = 0;
  onLand: ((air: number) => void) | null = null;
  onCrash: ((strength: number) => void) | null = null;
  onTurbo: ((level: number) => void) | null = null;
  private hist = new Float32Array(CRASH_WINDOW + 1);
  private hi = 0;
  private terrain: TerrainData;
  private physics: PhysicsWorld;
  private flame: THREE.Mesh;
  private blink = 0;
  /** The model's small parts and its big ones (see the constructor), and whether it is drawn as from afar. */
  private detail: THREE.Mesh[] = [];
  private casters: THREE.Mesh[] = [];
  private far = false;

  /** Seen from afar (`far`): the small parts not drawn, no shadow. */
  lod(far: boolean): void {
    if (far === this.far) return;
    this.far = far;
    for (const m of this.detail) m.visible = !far;
    for (const m of this.casters) m.castShadow = !far;
  }

  constructor(scene: THREE.Scene, physics: PhysicsWorld, terrain: TerrainData, livery: Livery, upgrades: KartUpgrades, x: number, z: number, heading: number) {
    this.physics = physics;
    this.terrain = terrain;
    this.livery = livery;
    this.upgrades = { ...upgrades };
    this.base = kartSpec(this.upgrades);
    this.spec = kartSpec(this.upgrades);
    const built = buildKalkiCopy(livery.body, livery.trim, livery.number);
    this.parts = built.parts;
    this.flame = built.flame;
    this.vehicle = new Vehicle(physics, terrain, this.spec, this.parts, x, z, heading, false);
    // Vehicle gives every vehicle a headlight; six more lights would make every material in the scene
    // recompile with a longer light loop. The lamps still glow at night (lights()).
    for (const o of [...this.parts.root.children]) {
      const l = o as THREE.SpotLight;
      if (l.isSpotLight) {
        l.target.removeFromParent();
        l.removeFromParent();
      }
    }
    // Kalki's model is 37 meshes, each with its own material (no merging them): its small parts (under 300
    // triangles: bolts, lamps, decals, hubs) cast no shadow, and far from the camera (lod) they are not drawn and
    // nothing casts one. Six buggies drew some 560 calls a frame, half of them shadows.
    this.parts.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh || m === this.flame) return;
      const tris = (m.geometry.index ? m.geometry.index.count : m.geometry.getAttribute('position').count) / 3;
      if (tris < 300) {
        m.castShadow = false;
        this.detail.push(m);
      } else this.casters.push(m);
    });
    this.vehicle.chaseDistance = 5.6;
    this.vehicle.chaseHeight = 1.45;
    this.vehicle.chaseStretch = 0.09;
    this.vehicle.phys.engineOn = true;
    // A knock between two buggies reports as a force event (the race spins the one hit).
    for (const c of this.vehicle.phys.colliders) c.setContactForceEventThreshold(2000);
    scene.add(this.parts.root);
    this.driver = livery.outfit ? new KartDriver(scene, livery.outfit, terrain) : null;
    this.place(x, z, heading);
  }

  get root(): THREE.Group {
    return this.parts.root;
  }

  /** Interpolated (drawn) position. */
  get position(): THREE.Vector3 {
    return this.vehicle.position;
  }

  get heading(): number {
    const b = this.vehicle.phys.basis();
    return Math.atan2(b.fx, b.fz);
  }

  /** Signed forward speed (m/s). */
  get speed(): number {
    return this.vehicle.phys.speed;
  }

  get speedKmh(): number {
    return this.vehicle.speedKmh;
  }

  get airborne(): boolean {
    return this.airT > 0.12;
  }

  /** Engine speed and gear for the dashboard. */
  get rpm(): number {
    return this.vehicle.phys.rpm;
  }

  get gear(): number {
    return this.vehicle.phys.gear;
  }

  /** Drift charge level: 0 none, 1 blue, 2 orange, 3 purple. */
  get driftLevel(): number {
    if (!this.driftDir) return 0;
    return this.driftT > 2.3 ? 3 : this.driftT > 1.3 ? 2 : this.driftT > 0.6 ? 1 : 0;
  }

  /** The lamps glow (after dark); no light is cast (see the constructor). */
  lights(on: boolean): void {
    this.vehicle.setLights(on);
  }

  /** Puts the buggy upright at (x, z) (on the surface at height `y` when given, e.g. a ramp), facing `heading`, at rest. */
  place(x: number, z: number, heading: number, y?: number): void {
    const ground = y ?? this.terrain.heightAt(x, z);
    this.vehicle.phys.reset(x, ground + 0.62, z, heading);
    (this.vehicle as unknown as { syncTransforms(snap: boolean): void }).syncTransforms(true);
    this.vehicle.upsetTime = 0;
    this.vehicle.stuckTime = 0;
    this.airT = 0;
    this.spinT = 0;
    this.upsetT = 0;
    this.driftDir = 0;
    this.turbo = 0;
    this.smokeT = 0;
    this.hist.fill(0);
  }

  /** Other buggies pass through it for `seconds`: after a reset (it blinks), or once it has finished (it does not). */
  setGhost(seconds: number, blink = true): void {
    this.ghostT = seconds;
    this.ghostBlinks = blink;
    this.applyGhost(seconds > 0);
  }

  private ghostOn = false;
  private applyGhost(on: boolean): void {
    if (on === this.ghostOn) return;
    this.ghostOn = on;
    const filter = on ? GROUP.STATIC | GROUP.DYNAMIC : GROUP.STATIC | GROUP.PLAYER | GROUP.VEHICLE | GROUP.DYNAMIC;
    for (const c of this.vehicle.phys.colliders) c.setCollisionGroups(groups(GROUP.VEHICLE, filter));
  }

  /**
   * Rammed by another buggy (`dx`, `dz`: the way the blow pushes, unit): shoved that way and, by a hard one,
   * spun out. A blow from the side (a T-bone) also pops it up and rolls it over the way it is pushed; one from
   * behind or ahead mostly shoves it along. A tap only nudges. Returns false when it can't be hit (a ghost, or
   * just off the grid).
   */
  hit(strength: number, dx: number, dz: number): boolean {
    if (this.ghostT > 0 || this.graceT > 0 || this.held) return false;
    const s = THREE.MathUtils.clamp(strength, 0, 1);
    const ph = this.vehicle.phys;
    const body = ph.body;
    const m = body.mass();
    const b = ph.basis();
    // How side-on the blow is: 0 square from behind or ahead, 1 square into the side.
    const across = dx * b.rx + dz * b.rz;
    const sideOn = THREE.MathUtils.smoothstep(Math.abs(across), 0.45, 0.9);
    const shove = THREE.MathUtils.lerp(SHOVE[0], SHOVE[1], s) * (0.35 + 0.65 * sideOn);
    const pop = s > POP_FROM && this.airT === 0 ? ((s - POP_FROM) / (1 - POP_FROM)) * POP * sideOn : 0;
    body.applyImpulse({ x: dx * shove * m, y: pop * m, z: dz * shove * m }, true);
    if (s > ROLL_FROM && sideOn > 0.2) {
      // Tip toward the way it is pushed (the tyres hold the bottom back): a turn about the forward axis
      // carries the top toward the right, so a push to the right is a positive roll.
      const roll = ((s - ROLL_FROM) / (1 - ROLL_FROM)) * ROLL * sideOn * (across >= 0 ? 1 : -1);
      const av = body.angvel();
      body.setAngvel({ x: av.x + b.fx * roll, y: av.y + b.fy * roll, z: av.z + b.fz * roll }, true);
    }
    if (s > 0.6) this.smokeT = 2.5 + s * 2;
    if (s > 0.28) this.crash(s, true);
    else this.flinch = Math.max(this.flinch, 0.6);
    return true;
  }

  /**
   * The velocity at the start of each of the last few physics steps (before any collision in them): how fast it
   * was going into a ram. A frame can run two or three steps before its contacts are reported, so the step of
   * the hit may not be the last. Every buggy writes the same slot each step (race.ts compares slot by slot).
   */
  readonly velHist = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
  private vh = 0;

  /** The crash: drive cut, the rear lets go, a yaw kick. `force`: even while it is already spinning (a ram). */
  crash(strength: number, force = false): void {
    if (this.ghostT > 0 || this.graceT > 0) return;
    if (this.spinT > 0.25 && !force) return;
    const s = THREE.MathUtils.clamp(strength, 0, 1);
    this.spinT = Math.max(this.spinT, THREE.MathUtils.lerp(SPIN_MIN, SPIN_MAX, s));
    this.driftDir = 0;
    this.turbo = 0;
    this.flinch = 1;
    const body = this.vehicle.phys.body;
    const av = body.angvel();
    const dir = Math.abs(av.y) > 0.3 ? Math.sign(av.y) : Math.random() < 0.5 ? -1 : 1;
    body.setAngvel({ x: av.x, y: av.y + dir * THREE.MathUtils.lerp(SPIN_KICK[0], SPIN_KICK[1], s), z: av.z }, true);
    this.vehicle.shake = Math.max(this.vehicle.shake, 0.35 + s * 0.65);
    this.onCrash?.(s);
  }

  /** Per fixed step: boost, drift, spin-out and turbo, the vehicle, then air time, air control and crash checks. */
  fixedUpdate(dt: number): void {
    const ph = this.vehicle.phys;
    const body = ph.body;
    const lv = body.linvel();
    this.velHist[this.vh].set(lv.x, lv.y, lv.z);
    this.vh = (this.vh + 1) % this.velHist.length;
    this.spinT = Math.max(0, this.spinT - dt);
    this.turbo = Math.max(0, this.turbo - dt);
    this.graceT = Math.max(0, this.graceT - dt);
    this.smokeT = Math.max(0, this.smokeT - dt);
    if (this.ghostT > 0) {
      this.ghostT = Math.max(0, this.ghostT - dt);
      if (this.ghostT === 0) this.applyGhost(false);
    }
    let inp = this.input;
    if (this.held) inp = { throttle: 0, steer: inp.steer, handbrake: true };
    else if (this.spinT > 0) inp = { throttle: 0, steer: inp.steer * 0.3, handbrake: false };
    ph.input = inp;
    // Boost while it is asked for, there is some left and the foot is down.
    this.boosting = !this.held && this.spinT <= 0 && this.boostHeld && this.boost > 0.02 && inp.throttle > 0.3;
    if (this.boosting) this.boost = Math.max(0, this.boost - dt / boostCapacity(this.upgrades));
    else this.boost = Math.min(1, this.boost + dt * BOOST_REFILL);
    const fast = this.boosting || this.turbo > 0;
    this.spec.torque = this.base.torque * (fast ? BOOST_TORQUE : 1);
    this.spec.topSpeed = this.base.topSpeed * this.pace + (fast ? BOOST_TOP : 0);
    this.spec.rearGripScale = this.spinT > 0 ? 0.3 : this.driftDir ? 0.7 : 1;
    // Bare earth is "mud" on the campus (grip 0.62): the buggies get the grip of short grass there instead.
    const dirt = ph.wheelSurface[2] === 'mud' ? DIRT_GRIP : 1;
    this.spec.frictionSlip = this.base.frictionSlip * dirt * (this.spinT > 0 ? 0.7 : 1);
    // Drift (as Kalki): a steady yaw, the speed carried round into the new direction.
    if (this.driftDir && this.airT < 0.1 && this.spinT <= 0) {
      const steer = inp.steer;
      const rate = -this.driftDir * (1.2 + steer * this.driftDir * 0.6);
      const av = body.angvel();
      body.setAngvel({ x: av.x, y: av.y + (rate - av.y) * Math.min(1, dt * 6), z: av.z }, true);
      const v = body.linvel();
      const b = ph.basis();
      const sp = Math.hypot(v.x, v.z);
      const k = Math.min(1, dt * 2.4);
      body.setLinvel({ x: v.x + (b.fx * sp - v.x) * k, y: v.y, z: v.z + (b.fz * sp - v.z) * k }, true);
      if (ph.speed > 5) this.driftT += dt;
    }
    this.vehicle.fixedUpdate(dt);
    // Air time: every wheel off the ground.
    let contact = false;
    for (let i = 0; i < 4; i += 1) if (ph.controller.wheelIsInContact(i)) contact = true;
    const v = body.linvel();
    if (!contact) {
      if (this.airT === 0) this.takeoffVy = v.y;
      this.airT += dt;
      if (this.airT > 0.08) this.airControl(dt);
    } else {
      if (this.airT > 0.3) this.onLand?.(this.airT);
      if (this.airT > 0.1) this.landT = 0;
      this.airT = 0;
    }
    this.landT += dt;
    this.upsetT = ph.isUpset() ? this.upsetT + dt : 0;
    // A crash: a lot of speed gone in a few steps, and not from a landing.
    const hs = Math.hypot(v.x, v.z);
    this.hist[this.hi] = hs;
    this.hi = (this.hi + 1) % this.hist.length;
    const before = this.hist[this.hi];
    if (!this.held && this.airT === 0 && this.landT > 0.4 && before - hs > CRASH_DV) {
      this.crash((before - hs - CRASH_DV) / 8 + 0.25);
      this.hist.fill(hs);
    }
  }

  /** A little steering in the air, and a pull back toward level. */
  private airControl(dt: number): void {
    const ph = this.vehicle.phys;
    const body = ph.body;
    const b = ph.basis();
    const av = body.angvel();
    // The rates about the buggy's own axes: up (yaw), left (pitch, + nose down) and forward (roll).
    const lx = -b.rx;
    const ly = -b.ry;
    const lz = -b.rz;
    let wu = av.x * b.ux + av.y * b.uy + av.z * b.uz;
    let wl = av.x * lx + av.y * ly + av.z * lz;
    let wf = av.x * b.fx + av.y * b.fy + av.z * b.fz;
    // Steering turns the buggy a little (its direction); W/S are left alone, because racers hold W through
    // every jump and it would tip the nose into the ground.
    const k = Math.min(1, dt * AIR_RESPONSE);
    const steer = this.spinT > 0 || this.held ? 0 : this.input.steer;
    wu += (-steer * AIR_YAW - wu) * k * Math.abs(steer);
    wl *= Math.max(0, 1 - dt * AIR_PITCH_DAMP);
    // A buggy rolled by a ram keeps rolling: no damping or levelling for a moment.
    const rolled = this.spinT > 0 && this.smokeT > 0;
    if (!rolled) wf *= Math.max(0, 1 - dt * AIR_ROLL_DAMP);
    // Back to world space, plus the levelling pull (up × world up).
    let x = b.ux * wu + lx * wl + b.fx * wf;
    const y = b.uy * wu + ly * wl + b.fy * wf;
    let z = b.uz * wu + lz * wl + b.fz * wf;
    if (!rolled) {
      x += -b.uz * AIR_LEVEL * dt;
      z += b.ux * AIR_LEVEL * dt;
    }
    body.setAngvel({ x, y, z }, true);
  }

  postPhysics(): void {
    this.vehicle.postPhysics();
  }

  /** The player's controls (per frame while racing). SPACE + steer drifts; SHIFT boosts. */
  handleInput(input: Input): void {
    const axes = input.moveAxes();
    const ph = this.vehicle.phys;
    const hb = input.held('handbrake');
    this.input = { throttle: input.throttle(), steer: axes.x, handbrake: hb };
    this.boostHeld = input.held('sprint');
    if (input.pressed('camera')) this.vehicle.cameraMode = this.vehicle.cameraMode === 'chase' ? 'cockpit' : 'chase';
    if (!this.driftDir && hb && Math.abs(axes.x) > 0.3 && ph.speed > 6 && this.airT < 0.1 && this.spinT <= 0) {
      this.driftDir = Math.sign(axes.x);
      this.driftT = 0;
    }
    if (this.driftDir && (!hb || ph.speed < 3.5 || this.spinT > 0)) {
      const level = this.driftLevel;
      this.driftDir = 0;
      if (level > 0 && ph.speed > 3.5 && this.spinT <= 0) {
        this.turbo = [0, 0.5, 0.9, 1.4][level];
        this.onTurbo?.(level);
      }
      this.driftT = 0;
    }
    // While drifting SPACE means "slide", not "handbrake".
    if (this.driftDir) this.input.handbrake = false;
  }

  /** Visuals (per frame): body and wheels, the boost flame, blinking while a ghost, and the rival in the seat. */
  update(dt: number, alpha: number, lookAt: THREE.Vector3 | null, time: number): void {
    this.vehicle.update(dt, alpha);
    this.flinch = Math.max(0, this.flinch - dt * 1.8);
    this.blink += dt;
    const shown = this.ghostT <= 0 || !this.ghostBlinks || Math.floor(this.blink * 12) % 2 === 0;
    this.parts.root.visible = shown;
    const f = this.boosting || this.turbo > 0 ? 0.75 + Math.sin(time * 60) * 0.25 : 0;
    this.flame.visible = f > 0;
    this.flame.scale.set(1, 1, Math.max(0.01, f));
    if (this.driver) {
      this.driver.rig.root.visible = shown;
      this.driver.pose(dt, this, lookAt);
    }
  }

  /** World position of the driver's pelvis on the seat. */
  seatWorld(out = new THREE.Vector3()): THREE.Vector3 {
    return this.vehicle.localToWorld(kalkiDriverLayout().seat, out);
  }

  /** Poses the player in the seat (call after update). */
  seatPlayer(player: Player, dt: number): void {
    const l = kalkiDriverLayout();
    player.animateSeated(dt, this.seatWorld(), this.vehicle.renderQuat, l.hands, l.feet);
  }

  /** World direction out of the back of the buggy. */
  backward(out = new THREE.Vector3()): THREE.Vector3 {
    const b = this.vehicle.phys.basis();
    return out.set(-b.fx, 0, -b.fz).normalize();
  }

  /** World positions where the rear tyres touch the ground (for dust and sparks). */
  rearContacts(): THREE.Vector3[] {
    const s = this.spec;
    const y = s.connectionY - s.suspensionRest - s.wheelRadius;
    return [new THREE.Vector3(s.halfTrack, y, s.rearZ), new THREE.Vector3(-s.halfTrack, y, s.rearZ)].map((v) => this.vehicle.localToWorld(v));
  }

  /** Off the track for good: out of the scene and the physics world, its own materials freed. */
  dispose(): void {
    this.parts.root.removeFromParent();
    this.driver?.dispose();
    const ph = this.vehicle.phys;
    this.physics.world.removeVehicleController(ph.controller);
    this.physics.world.removeRigidBody(ph.body);
    // The model's textures are shared with Kalki's, and so is the name decal; its other materials (and the
    // number on the hood) are this buggy's own.
    const seen = new Set<THREE.Material>();
    this.parts.root.traverse((o) => {
      const m = o as THREE.Mesh;
      if (!m.isMesh) return;
      const mat = m.material as THREE.MeshStandardMaterial;
      if (seen.has(mat) || mat.userData.shared) return;
      seen.add(mat);
      if (mat.userData.number) mat.map?.dispose();
      mat.dispose();
    });
  }
}

// ==================================================================== the rival in the seat

/** A rival sitting in a buggy: one of the campus bodies, at the wheel where the player sits in Kalki. */
export class KartDriver {
  readonly rig: Humanoid;
  private anim: Animator;
  private origin = new THREE.Vector3();
  private seat = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private zero = new THREE.Vector3();

  constructor(scene: THREE.Scene, outfit: Outfit, terrain: TerrainData) {
    this.rig = createCharacter(outfit);
    scene.add(this.rig.root);
    this.anim = new Animator(this.rig, (x: number, z: number) => terrain.heightAt(x, z));
  }

  pose(dt: number, kart: GoKart, lookAt: THREE.Vector3 | null): void {
    const l = kalkiDriverLayout();
    const quat = kart.vehicle.renderQuat;
    const fwd = this.fwd.set(0, 0, 1).applyQuaternion(quat);
    const facing = Math.atan2(fwd.x, fwd.z);
    const origin = this.origin.set(0, -0.53, 0).applyQuaternion(quat).add(kart.seatWorld(this.seat));
    this.anim.update(Math.max(dt, 1e-3), {
      pos: origin, vel: this.zero, facing, grounded: true, crouch: 0, sprint: false,
      aimPitch: 0, aimAmount: 0, lookAt, hands: l.hands, pose: 'sit', flinch: kart.flinch, sitFeet: l.feet,
    });
    const root = this.rig.root;
    root.position.copy(origin);
    root.quaternion.copy(quat);
    root.updateMatrixWorld(true);
  }

  dispose(): void {
    this.rig.root.removeFromParent();
  }
}
