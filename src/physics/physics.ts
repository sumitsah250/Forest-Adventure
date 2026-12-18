// Rapier physics world: terrain heightfield, static scenery colliders and helpers.

import RAPIER from '@dimforge/rapier3d-compat';
import type { TerrainData } from '../world/terrain.ts';

export type Rapier = typeof RAPIER;

let initPromise: Promise<Rapier> | null = null;

export function initRapier(): Promise<Rapier> {
  if (!initPromise) initPromise = RAPIER.init().then(() => RAPIER);
  return initPromise;
}

/** Collision groups: membership in the high 16 bits, filter in the low 16 bits. */
export const GROUP = {
  STATIC: 0x0001,
  PLAYER: 0x0002,
  VEHICLE: 0x0004,
  DYNAMIC: 0x0008,
  INTERACT: 0x0010,
  /** Hostile NPC capsules (block movement, never bullets: hits use body-part tests). */
  NPC: 0x0020,
  /**
   * Low walking surfaces (Campus Quest's raised footpaths, world.ts footpathSlabs): people and the player stand on
   * them; vehicles' wheels and bodies don't see them, so Kalki rolls over a pavement edge without a jolt.
   */
  WALKWAY: 0x0040,
} as const;

export function groups(member: number, filter: number): number {
  return ((member & 0xffff) << 16) | (filter & 0xffff);
}

export interface StaticBox {
  x: number;
  y: number;
  z: number;
  hx: number;
  hy: number;
  hz: number;
  /** Rotation about Y in radians. */
  rotY?: number;
  /** Full rotation as quaternion (overrides rotY). */
  quat?: { x: number; y: number; z: number; w: number };
}

export class PhysicsWorld {
  readonly R: Rapier;
  readonly world: RAPIER.World;
  readonly eventQueue: RAPIER.EventQueue;
  readonly terrainCollider: RAPIER.Collider;
  private staticBody: RAPIER.RigidBody;
  /** Material of a collider for bullet impacts (by handle); untagged scenery is wood. */
  readonly surfaces = new Map<number, string>();

  /** Tag a collider's surface material (wood, rock, metal...). */
  tag<T extends RAPIER.Collider | null>(c: T, surface: string): T {
    if (c) this.surfaces.set(c.handle, surface);
    return c;
  }

  constructor(R: Rapier, terrain: TerrainData) {
    this.R = R;
    this.world = new R.World({ x: 0, y: -9.81, z: 0 });
    this.world.timestep = 1 / 60;
    this.eventQueue = new R.EventQueue(true);
    this.staticBody = this.world.createRigidBody(R.RigidBodyDesc.fixed());

    // Rapier heightfields are column-major with rows along Z and columns along X.
    const n = terrain.n;
    const heights = new Float32Array(n * n);
    for (let zi = 0; zi < n; zi += 1) {
      for (let xi = 0; xi < n; xi += 1) heights[xi * n + zi] = terrain.heights[zi * n + xi];
    }
    const size = terrain.cell * (n - 1);
    const desc = R.ColliderDesc.heightfield(n - 1, n - 1, heights, { x: size, y: 1, z: size })
      .setFriction(0.9)
      .setCollisionGroups(groups(GROUP.STATIC, 0xffff));
    this.terrainCollider = this.world.createCollider(desc, this.staticBody);
    // Invisible walls at the map edge (the rim hills hide them visually).
    const half = size / 2 - 6;
    for (const [x, z, hx, hz] of [[half, 0, 1, half], [-half, 0, 1, half], [0, half, half, 1], [0, -half, half, 1]] as const) {
      this.world.createCollider(
        R.ColliderDesc.cuboid(hx, 80, hz).setTranslation(x, 40, z).setCollisionGroups(groups(GROUP.STATIC, 0xffff)),
        this.staticBody,
      );
    }
  }

  /** A fixed box; `member` its collision group (default: static scenery). */
  addBox(b: StaticBox, friction = 0.7, member: number = GROUP.STATIC): RAPIER.Collider {
    const R = this.R;
    const desc = R.ColliderDesc.cuboid(b.hx, b.hy, b.hz)
      .setTranslation(b.x, b.y, b.z)
      .setFriction(friction)
      .setCollisionGroups(groups(member, 0xffff));
    if (b.quat) desc.setRotation(b.quat);
    else if (b.rotY) desc.setRotation(yQuat(b.rotY));
    return this.world.createCollider(desc, this.staticBody);
  }

  addCylinder(x: number, y: number, z: number, halfHeight: number, radius: number): RAPIER.Collider {
    const R = this.R;
    const desc = R.ColliderDesc.cylinder(halfHeight, radius)
      .setTranslation(x, y + halfHeight, z)
      .setFriction(0.8)
      .setCollisionGroups(groups(GROUP.STATIC, 0xffff));
    return this.world.createCollider(desc, this.staticBody);
  }

  addBall(x: number, y: number, z: number, radius: number): RAPIER.Collider {
    const R = this.R;
    const desc = R.ColliderDesc.ball(radius)
      .setTranslation(x, y, z)
      .setFriction(0.8)
      .setCollisionGroups(groups(GROUP.STATIC, 0xffff));
    return this.world.createCollider(desc, this.staticBody);
  }

  addCapsule(
    x: number, y: number, z: number, halfHeight: number, radius: number,
    quat: { x: number; y: number; z: number; w: number },
  ): RAPIER.Collider {
    const R = this.R;
    const desc = R.ColliderDesc.capsule(halfHeight, radius)
      .setTranslation(x, y, z)
      .setRotation(quat)
      .setFriction(0.8)
      .setCollisionGroups(groups(GROUP.STATIC, 0xffff));
    return this.world.createCollider(desc, this.staticBody);
  }

  addConvex(points: Float32Array, x: number, y: number, z: number): RAPIER.Collider | null {
    const R = this.R;
    const desc = R.ColliderDesc.convexHull(points);
    if (!desc) return null;
    desc.setTranslation(x, y, z).setFriction(0.8).setCollisionGroups(groups(GROUP.STATIC, 0xffff));
    return this.world.createCollider(desc, this.staticBody);
  }

  removeCollider(c: RAPIER.Collider): void {
    this.world.removeCollider(c, false);
  }

  /** Downward ray against static geometry; returns hit height or null. */
  groundHeight(x: number, z: number, fromY = 200, filter = groups(0xffff, GROUP.STATIC)): number | null {
    const R = this.R;
    // Nudge off exact grid lines: Rapier's heightfield ray test can miss along cell edges.
    const ray = new R.Ray({ x: x + 1.3e-4, y: fromY, z: z + 1.7e-4 }, { x: 0, y: -1, z: 0 });
    const hit = this.world.castRay(ray, fromY + 200, true, undefined, filter);
    return hit ? fromY - hit.timeOfImpact : null;
  }

  /** Ray in any direction against static geometry: distance to the first hit within `maxDist`, or null. */
  rayDistance(x: number, y: number, z: number, dx: number, dy: number, dz: number, maxDist: number, filter = groups(0xffff, GROUP.STATIC)): number | null {
    const R = this.R;
    const l = Math.hypot(dx, dy, dz) || 1;
    const ray = new R.Ray({ x, y, z }, { x: dx / l, y: dy / l, z: dz / l });
    const hit = this.world.castRay(ray, maxDist, true, undefined, filter);
    return hit ? hit.timeOfImpact : null;
  }

  step(): void {
    // World.step() runs the pipeline and then World.mapNewSoftBodies(), which walks every collider and body
    // handle through wasm↔JS calls to catch objects created inside wasm (torn soft bodies). With the campus's
    // thousands of tree and building colliders that bookkeeping cost ~4 ms per step, more than the physics
    // itself, and a slow frame runs several steps. Nothing here creates objects inside wasm: colliders and
    // bodies are made and removed through the JS API, which keeps its own maps current. So step the
    // pipeline directly.
    const w = this.world;
    w.physicsPipeline.step(w.gravity, w.integrationParameters, w.islands, w.broadPhase, w.narrowPhase, w.bodies, w.colliders, w.softBodies, w.impulseJoints, w.multibodyJoints, w.ccdSolver, this.eventQueue);
  }
}

export function yQuat(angle: number): { x: number; y: number; z: number; w: number } {
  return { x: 0, y: Math.sin(angle / 2), z: 0, w: Math.cos(angle / 2) };
}
