// Player character: Rapier kinematic capsule (slope limits, step-up, ground
// snapping, smooth acceleration) driving a visible procedural character, seen
// through a third-person orbit camera.
//
// Movement is relative to the camera. The body turns toward the direction of
// travel; while aiming it faces where the camera looks and strafes instead.

import * as THREE from 'three';
import type RAPIER from '@dimforge/rapier3d-compat';
import { GROUP, groups, type PhysicsWorld } from '../physics/physics.ts';
import type { TerrainData, SurfaceKind } from '../world/terrain.ts';
import type { Input } from '../core/input.ts';
import { PLAYER_SUIT, type Humanoid, type Outfit } from '../character/humanoid.ts';
import { PlayerClips, createPlayerHumanoid } from '../character/playerModel.ts';
import { Animator, type HandTargets } from '../character/animator.ts';
import { ThirdPersonCamera } from './thirdPersonCamera.ts';
import type { Traversal, TraverseBody } from './traversal.ts';

const HALF_HEIGHT = 0.56;
const RADIUS = 0.3;
/** Default pace: a brisk walk (kept below the run blend so the gait stays a clean walk). */
const JOG = 2.5;
const SPRINT = 5.8;
/** Moving while aiming a weapon. */
const AIM_WALK = 2.0;
const CROUCH = 1.5;
const GRAVITY = 18;
const JUMP_SPEED = 5.4;

export interface StepEvent {
  surface: SurfaceKind | 'wood' | 'metal';
  intensity: number;
}

/** Shortest signed angle from a to b. */
export function angleDelta(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
}

export class Player implements TraverseBody {
  readonly body: RAPIER.RigidBody;
  readonly collider: RAPIER.Collider;
  private controller: RAPIER.KinematicCharacterController;
  private physics: PhysicsWorld;
  private terrain: TerrainData;
  /** Feet position (physics, updated per fixed step). */
  readonly position = new THREE.Vector3();
  /** Feet position interpolated for rendering. */
  readonly renderPos = new THREE.Vector3();
  private prevPos = new THREE.Vector3();
  /** Camera (view) angles. Forward is (-sin yaw, 0, -cos yaw). */
  yaw = 0;
  pitch = 0;
  /** Body heading in the same convention as yaw. */
  facing = 0;
  /** Body heading as drawn: blended between physics steps like the position (see animate()). */
  renderFacing = 0;
  /** Heading at the start of the last physics step, and at its end. */
  private prevFacing = 0;
  private stepFacing = 0;
  /**
   * Smooth the drawn body over step-ups and step-downs (stairs, kerbs): the capsule climbs a
   * riser in one physics step, which jerked the whole body up 15-20 cm in one frame. Off by
   * default (the forest game keeps its own feel); Campus Quest turns it on.
   */
  smoothSteps = false;
  /** Feet position as drawn: renderPos plus the easing step offset. */
  readonly drawPos = new THREE.Vector3();
  private stepOff = 0;
  private lastRenderY = 0;
  /** `grounded` as of the last drawn frame (step smoothing ignores the frame a jump lands). */
  private drawnGrounded = false;
  private hVel = new THREE.Vector2();
  /** The part of hVel that is a shove (lunge, knock-back), fading on its own; the rest is the player's own. */
  private shove = new THREE.Vector2();
  private vVel = 0;
  readonly velocity = new THREE.Vector3();
  grounded = false;
  private wasGrounded = true;
  private airTime = 0;
  private crouchT = 0;
  /** Held crouched by the game (in cover), whatever the crouch key says. */
  forceCrouch = false;
  speed = 0;
  sensitivity = 1;
  invertY = false;
  enabled = true;
  sprinting = false;
  /** Set by the weapon system: aim blend, aim distance, scope blend. */
  aim = 0;
  aimDistance = 1.7;
  /** Field-of-view factor at full aim (per weapon). */
  aimFovScale = 0.86;
  scope = 0;
  scopeFov = 14;
  /** Set by the weapon system while firing or aiming. */
  noSprint = false;
  /** Carry weight factor of the weapon in hand. */
  speedScale = 1;
  /** Face the camera direction (aiming or firing). */
  strafe = false;
  /** Scripted views (binoculars): camera at the eyes along yaw/pitch. */
  firstPerson = false;
  /** Upper-body flinch when hit (0..1, decays). */
  flinch = 0;
  /**
   * Actions (Campus Quest's T-scale swings), all inert by default: a body heading to hold (null:
   * free) and how fast to turn to it (Infinity: exactly, for a spin), an upper-body turn and
   * bend, extra crouch, a head target, and how fast the model's clips hand over to the
   * procedural pose when the action takes the body.
   */
  faceYaw: number | null = null;
  faceRate = 18;
  torso: { yaw: number; pitch: number; roll: number } | null = null;
  actionCrouch = 0;
  actionLook: THREE.Vector3 | null = null;
  clipFade = 8;
  /** Weapon hold provider (null = free arms). */
  hands: ((a: Animator) => HandTargets | null) | null = null;
  /**
   * Poses laid over the body after the clips each drawn frame (Campus Quest's fist fights: punches, kicks, blocks and
   * reactions from campus/brawl.ts), or null.
   */
  overlay: ((dt: number) => void) | null = null;
  /** Surface override when standing on structures (decks, floors). */
  surfaceOverride: (() => StepEvent['surface'] | null) | null = null;
  onStep: ((e: StepEvent) => void) | null = null;
  onLand: ((e: StepEvent) => void) | null = null;
  inWater = 0;
  character: Humanoid | null = null;
  animator: Animator | null = null;
  /** The player model's motion-capture clips (null for the built-in character, or a model without clips). */
  clips: PlayerClips | null = null;
  tpc: ThirdPersonCamera;
  baseFov = 68;
  /** Half-size of the square the player may walk in (metres from the map centre). */
  bounds = 286;
  /** Default pace and Shift pace (m/s). Games can retune them (Campus Quest walks and runs at natural human speeds). */
  walkSpeed = JOG;
  runSpeed = SPRINT;
  /** Acceleration toward the wanted speed (1/s) when moving and when stopping, and the body's turn rate. */
  accelMove = 8.5;
  accelStop = 10;
  turnWalk = 10;
  turnRun = 7;
  /**
   * A jog between the two (m/s), or null for Shift straight to `runSpeed` (the forest game). With one,
   * Shift starts at a jog and builds into the full sprint while it stays held (`sprintBuild` seconds),
   * the way a person picks up pace.
   */
  jogSpeed: number | null = null;
  sprintBuild = 1.2;
  /** Seconds Shift has been held while moving (the jog building into a sprint). */
  private runHeld = 0;
  /** Running at all (a jog or a sprint): Shift held while moving. `sprinting` is the full sprint only. */
  running = false;
  /**
   * Stamina for the full sprint (0..1), off by default. A full tank lasts `sprintSeconds` of sprinting and
   * refills from empty in `refillSeconds` walking or standing (slower at a jog). Emptied, the player is
   * winded: a jog only, until it is back over a third.
   */
  staminaOn = false;
  stamina = 1;
  sprintSeconds = 12;
  refillSeconds = 9;
  winded = false;
  /** No drain (a step against the clock: its time was tuned for an endless sprint). */
  tireless = false;
  /** How hard the player is breathing (0..1): builds over a sprint, settles over the next ten seconds or so. */
  exertion = 0;
  private effort = 0;
  /** A breath in or out (inhale), as hard as `strength` (0..1): the animator's breathing cycle. */
  onBreath: ((inhale: boolean, strength: number) => void) | null = null;
  /**
   * How much the body's heading steers the velocity on the ground (0..1, off by default): the feet grip
   * sideways and speed builds only along the facing, so a sharp turn brakes, turns and sets off instead of
   * sliding sideways through it.
   */
  turnBrake = 0;
  /** Slower up slopes and stairs, careful down steep ones (off by default). */
  slopeSpeed = false;
  /** Smoothed rise over run of the ground the player is moving over (+ uphill). */
  private grade = 0;
  /** Stopping from a sprint (1/s): lower than `accelStop` for a step or two of run-out (null: always accelStop). */
  accelStopFast: number | null = null;
  /** The ground underfoot, set each frame by the game: speed and grip factors (wet grass and mud). */
  groundSpeed = 1;
  groundGrip = 1;
  private eyeY = 0;
  /**
   * Vaulting and climbing (traversal.ts), off by default: Campus Quest gives the player one. While a move runs it
   * owns the body; otherwise it is asked each physics step whether the way ahead calls for one.
   */
  traversal: Traversal | null = null;
  /** A jump leaves the ground (not a vault or a climb). */
  onJump: (() => void) | null = null;
  /** How far the last landing came down from the top of its arc (m): a hop on the flat is about 0.8. */
  lastDrop = 0;
  private airPeak = 0;
  /** Ran into something solid at pace (0..1: how much speed it took away, up to a full sprint). */
  onBump: ((strength: number) => void) | null = null;
  private bumpCool = 0;
  /**
   * Body language (off by default; Campus Quest turns it on): the body leans with the pace picking up or
   * dropping, banks into turns and leans into slopes, over the motion-capture clips (PlayerClips).
   */
  bodyLanguage = false;
  /** Forward acceleration along the heading (m/s², smoothed) and the heading's turn rate (rad/s, + to the left). */
  accelFwd = 0;
  yawRate = 0;
  private lastFwd = 0;
  /** Smoothed while drawing (the physics values step at 60 Hz). */
  private drawAccel = 0;
  private drawYaw = 0;

  constructor(physics: PhysicsWorld, terrain: TerrainData, x: number, z: number, yaw: number) {
    this.physics = physics;
    this.terrain = terrain;
    const R = physics.R;
    const y = terrain.heightAt(x, z) + 0.05;
    this.body = physics.world.createRigidBody(
      R.RigidBodyDesc.kinematicPositionBased().setTranslation(x, y + HALF_HEIGHT + RADIUS, z),
    );
    this.collider = physics.world.createCollider(
      R.ColliderDesc.capsule(HALF_HEIGHT, RADIUS)
        .setCollisionGroups(groups(GROUP.PLAYER, GROUP.STATIC | GROUP.WALKWAY | GROUP.VEHICLE | GROUP.DYNAMIC | GROUP.NPC))
        .setFriction(0),
      this.body,
    );
    this.controller = physics.world.createCharacterController(0.03);
    this.controller.setUp({ x: 0, y: 1, z: 0 });
    this.controller.setMaxSlopeClimbAngle((46 * Math.PI) / 180);
    this.controller.setMinSlopeSlideAngle((40 * Math.PI) / 180);
    this.controller.enableAutostep(0.38, 0.18, false);
    this.controller.enableSnapToGround(0.45);
    this.controller.setSlideEnabled(true);
    this.controller.setApplyImpulsesToDynamicBodies(false);
    this.position.set(x, y, z);
    this.prevPos.copy(this.position);
    this.renderPos.copy(this.position);
    this.yaw = yaw;
    this.facing = yaw;
    this.renderFacing = this.prevFacing = this.stepFacing = yaw;
    this.drawPos.copy(this.position);
    this.lastRenderY = this.position.y;
    this.eyeY = y + 1.64;
    this.tpc = new ThirdPersonCamera(physics, terrain);
  }

  /**
   * Creates the visible character (after the scene exists): the player's own model
   * when `loadPlayerModel()` has finished, otherwise the built-in one.
   */
  attachCharacter(scene: THREE.Scene, outfit: Outfit = PLAYER_SUIT): void {
    this.character = createPlayerHumanoid(outfit);
    scene.add(this.character.root);
    const ground = (x: number, z: number, fromY: number) => this.physics.groundHeight(x, z, fromY, groups(0xffff, GROUP.STATIC | GROUP.WALKWAY)) ?? this.terrain.heightAt(x, z);
    this.animator = new Animator(this.character, ground);
    this.clips = PlayerClips.create(this.character, ground);
    // Footsteps follow whichever drives the legs: the motion-capture clips' heel strikes, or the procedural gait.
    this.animator.onFootPlant = (_side, _pos, strength) => {
      if (this.enabled && !(this.clips && this.clips.weight > 0.5)) this.onStep?.({ surface: this.surface(), intensity: strength });
    };
    if (this.clips) {
      this.clips.onFootPlant = (_side, strength) => {
        if (this.enabled && this.clips!.weight > 0.5) this.onStep?.({ surface: this.surface(), intensity: strength });
      };
    }
    this.animator.onBreath = (inhale, strength) => {
      if (this.enabled) this.onBreath?.(inhale, strength);
    };
  }

  teleport(x: number, y: number, z: number, yaw?: number): void {
    this.traversal?.cancel();
    this.body.setTranslation({ x, y: y + HALF_HEIGHT + RADIUS + 0.02, z }, true);
    this.body.setNextKinematicTranslation({ x, y: y + HALF_HEIGHT + RADIUS + 0.02, z });
    this.position.set(x, y, z);
    this.prevPos.copy(this.position);
    this.renderPos.copy(this.position);
    this.eyeY = y + 1.64;
    this.hVel.set(0, 0);
    this.shove.set(0, 0);
    this.vVel = 0;
    this.grade = 0;
    this.runHeld = 0;
    // Teleports set the player down on the ground. Say so: a story or mission start teleports and then
    // pauses physics (the intro, the opening radio lines), and until the next physics step the pose
    // thought the player was falling and held them tucked up, crouched, the whole time.
    this.grounded = true;
    this.wasGrounded = true;
    this.airTime = 0;
    if (yaw !== undefined) {
      this.yaw = yaw;
      this.facing = yaw;
    }
    this.renderFacing = this.prevFacing = this.stepFacing = this.facing;
    this.drawPos.copy(this.position);
    this.stepOff = 0;
    this.lastRenderY = this.position.y;
    this.animator?.reset(this.position, this.facing + Math.PI);
    this.tpc.reset();
  }

  setActive(on: boolean): void {
    this.traversal?.cancel();
    this.enabled = on;
    this.collider.setEnabled(on);
    this.hVel.set(0, 0);
    this.shove.set(0, 0);
    this.vVel = 0;
    if (this.character) this.character.root.visible = on;
    if (on) this.tpc.reset();
  }

  /** Mouse look; called every frame while playing on foot. */
  look(dx: number, dy: number): void {
    const k = 0.0021 * this.sensitivity * (1 - this.scope * 0.7) * (1 - this.aim * 0.25);
    this.yaw -= dx * k;
    this.pitch -= dy * k * (this.invertY ? -1 : 1);
    this.pitch = THREE.MathUtils.clamp(this.pitch, this.firstPerson ? -1.45 : -1.2, this.firstPerson ? 1.45 : 1.1);
  }

  private jumpQueued = false;
  /**
   * Forgiving jumps (0: off, as the forest game has it). `coyoteTime`: a jump pressed this long after stepping off
   * an edge still leaves from it. `jumpBuffer`: one pressed this long before landing happens on landing.
   */
  coyoteTime = 0;
  jumpBuffer = 0;
  /** Time left on a buffered jump press; whether the player has jumped since last on the ground. */
  private jumpLeft = 0;
  private jumped = false;

  /**
   * The simulation is paused around the player (a dialogue, a quiz, a cutscene) but the
   * pose still animates: drop the walking speed so the body settles to idle instead of
   * running in place with the last frame's velocity.
   */
  halt(): void {
    this.hVel.set(0, 0);
    this.shove.set(0, 0);
    this.velocity.x = 0;
    this.velocity.z = 0;
    this.speed = 0;
    this.sprinting = false;
    this.running = false;
    this.runHeld = 0;
    this.jumpQueued = false;
    this.jumpLeft = 0;
  }

  /** Queue a jump from per-frame input; consumed by the next fixed step. */
  requestJump(): void {
    this.jumpQueued = true;
  }

  /** A scripted move (traversal.ts) puts the feet here for this physics step, heading `facing`. */
  scriptStep(x: number, y: number, z: number, facing: number, dt: number): void {
    const lim = this.bounds;
    x = THREE.MathUtils.clamp(x, -lim, lim);
    z = THREE.MathUtils.clamp(z, -lim, lim);
    const inv = 1 / Math.max(dt, 1e-4);
    this.velocity.set((x - this.position.x) * inv, (y - this.position.y) * inv, (z - this.position.z) * inv);
    this.body.setNextKinematicTranslation({ x, y: y + HALF_HEIGHT + RADIUS, z });
    this.position.set(x, y, z);
    this.hVel.set(this.velocity.x, this.velocity.z);
    this.shove.set(0, 0);
    this.vVel = this.velocity.y;
    this.speed = Math.hypot(this.velocity.x, this.velocity.z);
    this.facing = facing;
    this.stepFacing = facing;
    this.grounded = false;
    this.wasGrounded = false;
    this.airTime = 0;
    this.airPeak = y;
    this.sprinting = false;
  }

  /** The scripted move is over: on the ground, walking on at (vx, vz) m/s. */
  scriptEnd(vx: number, vz: number): void {
    this.hVel.set(vx, vz);
    this.shove.set(0, 0);
    this.vVel = -2;
    this.grounded = true;
    this.wasGrounded = true;
    this.airTime = 0;
    this.jumped = false;
    this.lastFwd = Math.hypot(vx, vz);
  }

  /**
   * Holds the shove at (vx, vz) m/s for now, in place of whatever shove there was (a dodge or a stagger travelling as
   * its clip does: Campus Quest's fist fights). Call every frame it lasts; left alone it fades like any shove.
   */
  carry(vx: number, vz: number): void {
    const cx = this.hVel.x - this.shove.x;
    const cz = this.hVel.y - this.shove.y;
    this.shove.set(vx, vz);
    this.hVel.set(cx + vx, cz + vz);
  }

  /** A shove (m/s, world x and z): a lunge into a swing, or a knock-back. It fades with the normal acceleration. */
  push(vx: number, vz: number): void {
    this.shove.x += vx;
    this.shove.y += vz;
    this.hVel.x += vx;
    this.hVel.y += vz;
  }

  update(dt: number, input: Input): void {
    this.prevPos.copy(this.position);
    // From the heading as it is now (a script may have set it since the last step: no blend across that).
    this.prevFacing = this.facing;
    if (!this.enabled) {
      this.stepFacing = this.facing;
      this.jumpQueued = false;
      return;
    }
    // A vault or a climb under way owns the body until it is done.
    if (this.traversal?.busy) {
      this.traversal.step(dt, this);
      this.jumpQueued = false;
      this.jumpLeft = 0;
      this.signals(dt);
      return;
    }
    const axes = input.moveAxes();
    const crouching = input.held('crouch') || this.forceCrouch;
    this.crouchT = THREE.MathUtils.damp(this.crouchT, crouching ? 1 : 0, 10, dt);
    const len = Math.hypot(axes.x, axes.y);
    this.running = input.held('sprint') && !crouching && len > 0.3 && this.aim < 0.3 && !this.noSprint;
    this.runHeld = this.running ? this.runHeld + dt : 0;
    // How much of the full sprint (0..1): all of it at once without a jog; with one, after a moment at a
    // jog, and none while winded.
    let sprintF = 0;
    if (this.running && !this.winded) sprintF = this.jogSpeed === null ? 1 : THREE.MathUtils.smoothstep(this.runHeld, 0.3, this.sprintBuild);
    this.sprinting = sprintF > 0.5;
    const runPace = this.jogSpeed === null ? this.runSpeed : THREE.MathUtils.lerp(this.jogSpeed, this.runSpeed, sprintF);

    // Water slows wading and stops sprinting.
    const water = this.terrain.waterAt(this.position.x, this.position.z);
    this.inWater = water ? Math.max(0, water.level - this.position.y) : 0;
    const wade = this.inWater > 0.05 ? THREE.MathUtils.clamp(1 - this.inWater * 0.65, 0.35, 1) : 1;

    let target = crouching ? CROUCH : this.aim > 0.3 ? AIM_WALK : this.running ? runPace : this.walkSpeed;
    target *= wade * this.speedScale * this.groundSpeed * this.slopeFactor();
    const ax = len > 1 ? axes.x / len : axes.x;
    const ay = len > 1 ? axes.y / len : axes.y;
    const sin = Math.sin(this.yaw);
    const cos = Math.cos(this.yaw);
    // Camera-relative: forward is -Z rotated by the view yaw.
    const dirX = -sin * ay + cos * ax;
    const dirZ = -cos * ay - sin * ax;
    const wishX = dirX * target;
    const wishZ = dirZ * target;
    const wishYaw = Math.atan2(-dirX, -dirZ);

    // Something to vault or climb in the way: running into it, pushing against it, or the jump key near it.
    if (this.traversal && !crouching && this.canTraverse()) {
      const jump = this.jumpQueued || this.jumpLeft > 0;
      const k = Math.min(1, len);
      if (this.traversal.consider(this, dirX * k, dirZ * k, this.speed, jump, dt)) {
        this.jumpQueued = false;
        this.jumpLeft = 0;
        this.runHeld = this.running ? this.runHeld : 0;
        this.signals(dt);
        return;
      }
    }

    // Velocity: the player's own (eased toward the wish) plus any shove, which fades on its own.
    const ctrlX = this.hVel.x - this.shove.x;
    const ctrlZ = this.hVel.y - this.shove.y;
    const speedNow = Math.hypot(ctrlX, ctrlZ);
    const steer = this.grounded && this.faceYaw === null && !this.strafe ? this.turnBrake : 0;

    // Body heading: toward the direction of travel, or the view when aiming.
    let want = this.facing;
    if (this.faceYaw !== null) want = this.faceYaw;
    else if (this.strafe) want = this.yaw;
    else if (len > 0.1) want = wishYaw;
    let turnRate = this.faceYaw !== null ? this.faceRate : this.strafe ? 18 : this.running ? this.turnRun : this.turnWalk;
    const d = angleDelta(this.facing, want);
    // Turning back at speed: the feet plant and brake first, and the body comes round once it has slowed.
    if (steer > 0 && turnRate !== Infinity) turnRate *= 1 - 0.8 * steer * THREE.MathUtils.smoothstep(speedNow, 1.5, 5) * THREE.MathUtils.smoothstep(Math.abs(d), 1.2, 2.6);
    if (turnRate === Infinity) this.facing = want;
    else this.facing += d * (1 - Math.exp(-turnRate * dt));
    this.stepFacing = this.facing;

    let accel = 1.6;
    if (this.grounded) {
      if (len > 0.01) accel = this.accelMove;
      // A sprint takes a stride or two to pull up; a walk stops at once.
      else accel = this.accelStopFast === null ? this.accelStop : THREE.MathUtils.lerp(this.accelStop, this.accelStopFast, THREE.MathUtils.smoothstep(speedNow, 2.5, 5.5));
      accel *= this.groundGrip;
    }
    let vx = THREE.MathUtils.damp(ctrlX, wishX, accel, dt);
    let vz = THREE.MathUtils.damp(ctrlZ, wishZ, accel, dt);
    if (steer > 0) {
      // Feet grip: no sliding sideways to where the body faces. Speed builds only along the facing, never
      // backwards, so a body turned away from where it wants to go slows nearly to a stop, turns, then goes
      // (braking as hard as a stop while the way it wants to go is behind it).
      const fx = -Math.sin(this.facing);
      const fz = -Math.cos(this.facing);
      const wishF = wishX * fx + wishZ * fz;
      const brakeK = wishF < 0 ? Math.max(accel, this.accelStop * this.groundGrip) : accel;
      const fwd = THREE.MathUtils.damp(ctrlX * fx + ctrlZ * fz, Math.max(0, wishF), brakeK, dt);
      const side = THREE.MathUtils.damp(ctrlX * -fz + ctrlZ * fx, 0, 14 * this.groundGrip, dt);
      vx = THREE.MathUtils.lerp(vx, fwd * fx - side * fz, steer);
      vz = THREE.MathUtils.lerp(vz, fwd * fz + side * fx, steer);
    }
    this.shove.x = THREE.MathUtils.damp(this.shove.x, 0, accel, dt);
    this.shove.y = THREE.MathUtils.damp(this.shove.y, 0, accel, dt);
    this.hVel.set(vx + this.shove.x, vz + this.shove.y);
    this.updateStamina(dt, sprintF);

    // A press counts for this step, or for `jumpBuffer` seconds (it happens on landing). Off the ground, a jump
    // still leaves for `coyoteTime` seconds after walking off an edge (not after a jump, nor rising).
    if (this.jumpQueued) this.jumpLeft = Math.max(this.jumpBuffer, dt * 0.5);
    const coyote = this.coyoteTime > 0 && !this.jumped && this.vVel <= 0 && this.airTime <= this.coyoteTime;
    if (this.grounded) {
      this.airTime = 0;
      this.jumped = false;
      if (this.vVel < 0) this.vVel = -2;
    } else {
      this.airTime += dt;
    }
    if (this.jumpLeft > 0 && (this.grounded || coyote) && this.inWater < 0.6 && this.crouchT < 0.5) {
      this.vVel = JUMP_SPEED;
      this.grounded = false;
      this.jumped = true;
      this.jumpLeft = 0;
      this.onJump?.();
    }
    this.jumpLeft = Math.max(0, this.jumpLeft - dt);
    this.jumpQueued = false;
    this.vVel -= GRAVITY * dt;
    this.vVel = Math.max(this.vVel, -40);

    // On the ground the move has no downward part: snap-to-ground keeps the feet on slopes and down
    // steps, and Rapier only steps up (autostep) a move without one. With it, the player could not climb
    // a single stair anywhere (the RIC's steps, the temple's), only walk into the first riser.
    const desired = { x: this.hVel.x * dt, y: this.grounded && this.vVel <= 0 ? 0 : this.vVel * dt, z: this.hVel.y * dt };
    this.controller.computeColliderMovement(this.collider, desired, undefined, groups(GROUP.PLAYER, GROUP.STATIC | GROUP.WALKWAY | GROUP.VEHICLE | GROUP.DYNAMIC | GROUP.NPC));
    const mv = this.controller.computedMovement();
    const t = this.body.translation();
    const next = { x: t.x + mv.x, y: t.y + mv.y, z: t.z + mv.z };
    // Stay inside the playable area.
    const lim = this.bounds;
    next.x = THREE.MathUtils.clamp(next.x, -lim, lim);
    next.z = THREE.MathUtils.clamp(next.z, -lim, lim);
    // Safety net: never fall through the terrain.
    const ground = this.terrain.heightAt(next.x, next.z);
    if (next.y - HALF_HEIGHT - RADIUS < ground - 0.5) next.y = ground + HALF_HEIGHT + RADIUS;
    this.body.setNextKinematicTranslation(next);

    const actualVx = mv.x / Math.max(dt, 1e-4);
    const actualVz = mv.z / Math.max(dt, 1e-4);
    // Kill velocity into walls so it doesn't accumulate, but not while the controller
    // is lifting us up a slope, stair ramp or step (that also shortens the move).
    const climbing = mv.y > desired.y + 0.002;
    // Running into something solid (a wall, a pillar, a person's post): how much pace it took away.
    const paceIn = Math.hypot(this.hVel.x, this.hVel.y);
    this.bumpCool = Math.max(0, this.bumpCool - dt);
    if (!climbing) {
      if (Math.abs(actualVx) < Math.abs(this.hVel.x) * 0.5) {
        this.hVel.x = actualVx;
        this.shove.x = 0;
      }
      if (Math.abs(actualVz) < Math.abs(this.hVel.y) * 0.5) {
        this.hVel.y = actualVz;
        this.shove.y = 0;
      }
      const lost = paceIn - Math.hypot(this.hVel.x, this.hVel.y);
      if (this.grounded && lost > 2.6 && this.bumpCool <= 0 && this.onBump) {
        this.bumpCool = 0.5;
        this.onBump(Math.min(1, (lost - 1.5) / 4.3));
      }
    }
    this.grounded = this.controller.computedGrounded();
    if (this.grounded && mv.y > desired.y + 0.001 && this.vVel > 0) this.vVel = 0;
    if (!this.grounded && mv.y > desired.y + 1e-4 && this.vVel > 0) this.vVel = 0; // bumped head

    this.position.set(next.x, next.y - HALF_HEIGHT - RADIUS, next.z);
    this.speed = Math.hypot(actualVx, actualVz);
    this.velocity.set(actualVx, mv.y / Math.max(dt, 1e-4), actualVz);
    // The grade underfoot, from the move the controller made (it climbs slopes and steps up stairs): a
    // single kerb is one short spike and barely moves it; a flight of stairs or a ramp settles it.
    const run = Math.hypot(mv.x, mv.z);
    if (this.grounded && run > 0.3 * dt) this.grade = THREE.MathUtils.damp(this.grade, THREE.MathUtils.clamp(mv.y / run, -1, 1), 3, dt);
    else if (this.grounded) this.grade = THREE.MathUtils.damp(this.grade, 0, 1, dt);

    // Landing feedback (and how far it came down from the top of the arc).
    if (!this.grounded) this.airPeak = Math.max(this.airPeak, this.position.y);
    if (this.grounded && !this.wasGrounded && this.airTime > 0.25) {
      this.lastDrop = Math.max(0, this.airPeak - this.position.y);
      const impact = THREE.MathUtils.clamp(this.airTime * 1.6, 0.2, 1);
      this.onLand?.({ surface: this.surface(), intensity: impact });
      this.tpc.land(impact);
    }
    if (this.grounded) this.airPeak = this.position.y;
    this.wasGrounded = this.grounded;
    this.flinch = Math.max(0, this.flinch - dt * 3);
    this.signals(dt);
  }

  /** A vault or a climb may start: on the ground (or just off an edge), hands free, upright, not aiming or scripted. */
  private canTraverse(): boolean {
    const onGround = this.grounded || (this.airTime <= 0.15 && !this.jumped);
    return onGround && this.aim < 0.1 && !this.strafe && this.faceYaw === null && !this.torso && this.actionCrouch < 0.1
      && this.crouchT < 0.3 && this.inWater < 0.3 && !this.firstPerson && !this.hands;
  }

  /** Body-language inputs from this step's motion: acceleration along the heading and the turn rate. */
  private signals(dt: number): void {
    const fwd = -this.velocity.x * Math.sin(this.facing) - this.velocity.z * Math.cos(this.facing);
    const a = this.traversal?.busy ? 0 : THREE.MathUtils.clamp((fwd - this.lastFwd) / Math.max(dt, 1e-4), -30, 30);
    this.lastFwd = fwd;
    this.accelFwd = THREE.MathUtils.damp(this.accelFwd, a, 14, dt);
    this.yawRate = THREE.MathUtils.damp(this.yawRate, angleDelta(this.prevFacing, this.facing) / Math.max(dt, 1e-4), 14, dt);
  }

  /** Rise over run of the ground being crossed (+ uphill, smoothed). */
  get slope(): number {
    return this.grade;
  }

  /** Speed factor for the grade underfoot: slower uphill and up stairs, a touch quicker down a gentle slope, careful down a steep one. */
  private slopeFactor(): number {
    if (!this.slopeSpeed) return 1;
    const g = this.grade;
    if (g >= 0) return 1 - 0.55 * Math.min(g, 0.8);
    const d = -g;
    return d < 0.2 ? 1 + 0.4 * d : 1.08 - 0.45 * Math.min(d - 0.2, 0.6);
  }

  /** Stamina drains over a full sprint and refills after; breathing follows both. */
  private updateStamina(dt: number, sprintF: number): void {
    // Really sprinting: past a jog (not running into a wall or held back by a slope).
    const hard = sprintF > 0.05 && this.speed > (this.jogSpeed ?? this.walkSpeed) + 0.4;
    if (this.staminaOn) {
      if (hard) {
        if (!this.tireless) this.stamina -= (dt / this.sprintSeconds) * sprintF;
      } else this.stamina += (dt / this.refillSeconds) * (this.running ? 0.4 : 1);
      this.stamina = THREE.MathUtils.clamp(this.stamina, 0, 1);
      if (this.stamina <= 0) this.winded = true;
      else if (this.winded && this.stamina > 0.35) this.winded = false;
    }
    // Breathing builds over about eight seconds of sprinting and eases off over ten or so after (slowly at a jog).
    this.effort = THREE.MathUtils.clamp(this.effort + (hard ? dt / 8 : -dt / (this.running ? 30 : 11)), 0, 1);
    this.exertion = Math.max(this.effort, this.staminaOn ? (1 - this.stamina) * 0.9 : 0);
  }

  surface(): StepEvent['surface'] {
    const o = this.surfaceOverride?.();
    if (o) return o;
    if (this.inWater > 0.05) return 'water';
    return this.terrain.surfaceAt(this.position.x, this.position.z);
  }

  get crouch(): number {
    return this.crouchT;
  }

  /** Per rendered frame: interpolate the body and pose the character. */
  animate(dt: number, alpha: number, lookAt: THREE.Vector3 | null): void {
    const a = THREE.MathUtils.clamp(alpha, 0, 1);
    this.renderPos.lerpVectors(this.prevPos, this.position, a);
    if (this.facing !== this.stepFacing) {
      // The heading was set from outside while the simulation is paused (a conversation turns the
      // player to the person): turn there at a natural pace instead of snapping round in one frame.
      this.renderFacing += angleDelta(this.renderFacing, this.facing) * (1 - Math.exp(-7 * Math.max(dt, 0)));
    } else {
      // Blended between physics steps like the position, so turns are smooth at any frame rate
      // (at 144 Hz the body otherwise turned in steps on two frames out of three).
      this.renderFacing = this.prevFacing + angleDelta(this.prevFacing, this.facing) * a;
    }
    this.drawPos.copy(this.renderPos);
    if (this.smoothSteps) {
      // A step-up or step-down moves the capsule faster than any walkable slope: hold the drawn body
      // where it was and ease it over the step (the feet IK keeps them on the treads meanwhile).
      // (Over 3.5 m/s vertical counts as a step; what a steep ramp explains is left in, so running up a
      // stair ramp doesn't sink the body.)
      // Only while on the ground on the frame before too: the frame a jump or fall lands is grounded and
      // drops fast, and counting it as a step held the body up in the air while the feet planted.
      const dy = this.renderPos.y - this.lastRenderY;
      if (this.grounded && this.drawnGrounded && dt > 0 && Math.abs(dy) > Math.max(0.035, 3.5 * dt) && Math.abs(dy) < 0.6) this.stepOff -= dy - Math.sign(dy) * 1.6 * dt;
      if (!this.grounded) this.stepOff *= Math.exp(-25 * Math.max(dt, 0));
      this.stepOff = THREE.MathUtils.clamp(this.stepOff, -0.45, 0.45) * Math.exp(-14 * Math.max(dt, 0));
      this.drawPos.y += this.stepOff;
    }
    this.lastRenderY = this.renderPos.y;
    this.drawnGrounded = this.grounded;
    if (!this.animator || !this.enabled || dt <= 0) return;
    const act = this.traversal?.pose(a) ?? null;
    this.drawAccel = THREE.MathUtils.damp(this.drawAccel, this.accelFwd, 20, dt);
    this.drawYaw = THREE.MathUtils.damp(this.drawYaw, this.yawRate, 20, dt);
    this.animator.update(dt, {
      pos: this.drawPos,
      vel: this.velocity,
      facing: this.renderFacing + Math.PI,
      grounded: this.grounded,
      crouch: Math.max(this.crouchT, this.actionCrouch),
      sprint: this.sprinting,
      aimPitch: this.pitch,
      aimAmount: Math.max(this.aim, this.hands && !this.torso ? 0.35 : 0),
      lookAt: lookAt ?? this.actionLook,
      hands: this.hands,
      pose: 'normal',
      flinch: this.flinch,
      torso: this.torso,
      exertion: this.exertion,
    });
    // The model's motion-capture clips (idle, walk, jog, run, jump, fall, land, crouch) walk the body. With something
    // in the hands (a weapon, a swing, a throw) they keep the legs only: the procedural animator poses the upper body
    // (grips, aim, swings; a swing's slight crouch bends the clips' knees). An overhead smash's deep crouch and
    // scripted views stay with the procedural animator.
    const hSpeed = Math.hypot(this.velocity.x, this.velocity.z);
    this.clips?.update(dt, {
      speed: hSpeed,
      grounded: this.grounded,
      vy: this.vVel,
      active: (this.crouchT < 0.15 || !!this.clips?.hasCrouch) && this.actionCrouch < 0.35 && !this.firstPerson,
      hands: this.animator.handsActive,
      // Facing the aim: which way the body goes relative to where it faces (+ to its left).
      strafeYaw: this.strafe && hSpeed > 0.05 ? angleDelta(this.renderFacing, Math.atan2(-this.velocity.x, -this.velocity.z)) : null,
      crouch: this.crouchT > 0.5,
      fadeOut: this.clipFade,
      paces: { walk: this.walkSpeed, jog: this.jogSpeed ?? (this.walkSpeed + this.runSpeed) / 2, run: this.runSpeed },
      look: act ? null : lookAt ?? this.actionLook,
      body: this.bodyLanguage ? { accel: this.drawAccel, turn: this.drawYaw, grade: this.grade } : null,
      act,
    });
    this.overlay?.(dt);
  }

  /**
   * Seated in an open vehicle (Kalki, the dune buggy): the character stays visible, sits with the
   * pelvis on `seat` (world) and follows the vehicle's full orientation `quat` (+Z forward).
   * `hands` are wrist targets in character space (null: hands rest in the lap).
   */
  private seatFwd = new THREE.Vector3();
  private seatOrigin = new THREE.Vector3();
  private seatVel = new THREE.Vector3();

  animateSeated(dt: number, seat: THREE.Vector3, quat: THREE.Quaternion, hands: HandTargets | null, sitFeet?: { y: number; z: number }): void {
    if (!this.character || !this.animator) return;
    const fwd = this.seatFwd.set(0, 0, 1).applyQuaternion(quat);
    const facing = Math.atan2(fwd.x, fwd.z);
    // The sit pose puts the pelvis 0.53 m above the character origin.
    const origin = this.seatOrigin.set(0, -0.53, 0).applyQuaternion(quat).add(seat);
    this.animator.update(Math.max(dt, 1e-3), {
      pos: origin, vel: this.seatVel.set(0, 0, 0), facing, grounded: true, crouch: 0, sprint: false,
      aimPitch: 0, aimAmount: 0, lookAt: null, hands, pose: 'sit', flinch: 0, sitFeet,
    });
    this.clips?.update(dt, { speed: 0, grounded: true, vy: 0, active: false });
    const root = this.character.root;
    root.position.copy(origin);
    root.quaternion.copy(quat);
    root.visible = true;
    root.updateMatrixWorld(true);
  }

  /** Writes the camera transform for the active player view. */
  applyCamera(camera: THREE.PerspectiveCamera, dt: number): void {
    const p = this.renderPos;
    if (this.firstPerson) {
      // Scripted close view from the eyes (binoculars).
      const targetY = p.y + 1.64 - this.crouchT * 0.5;
      this.eyeY = THREE.MathUtils.damp(this.eyeY, targetY, 16, dt);
      camera.position.set(p.x, this.eyeY, p.z);
      camera.rotation.set(this.pitch, this.yaw, 0, 'YXZ');
      if (this.character) this.character.root.visible = false;
      return;
    }
    this.tpc.update(dt, camera, {
      pos: p, yaw: this.yaw, pitch: this.pitch, aim: this.aim, aimDistance: this.aimDistance, aimFovScale: this.aimFovScale,
      scope: this.scope, sprint: this.sprinting, crouch: this.crouchT, baseFov: this.baseFov, scopeFov: this.scopeFov,
      airborne: !this.grounded && !this.traversal?.busy, vy: this.vVel, airTime: this.airTime, traverse: this.traversal?.busy ? 1 : 0,
    });
    if (this.character) this.character.root.visible = this.enabled && this.tpc.closeness > 0.45 && this.scope < 0.6;
  }

  /** Head position (world), for reach checks and audio. */
  get eyePosition(): THREE.Vector3 {
    return new THREE.Vector3(this.renderPos.x, this.renderPos.y + 1.62 - this.crouchT * 0.45, this.renderPos.z);
  }

  /** World-space forward of the camera view. */
  viewForward(out = new THREE.Vector3()): THREE.Vector3 {
    const cp = Math.cos(this.pitch);
    return out.set(-Math.sin(this.yaw) * cp, Math.sin(this.pitch), -Math.cos(this.yaw) * cp);
  }
}
