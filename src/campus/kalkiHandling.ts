// Kalki's handling: its physics spec for the garage upgrades, and the driving help that makes it easy to drive,
// the way arcade car games are. No model or DOM here, so tests/kalki-sim.ts runs it in Node.
//
// The help (kalkiAssist), on the ground and not while drifting or on the handbrake:
//  - It turns as much as the front wheels ask, no more: a buggy that starts to spin (the back stepping out)
//    is pulled back to the turn you are steering; one that runs wide is helped round a little.
//  - The tyres hold: a sideways slide dies away, so it goes where it points.
//  - It stays on its wheels: roll and pitch are damped (kerbs, bumps, landings), never the steering.
//  - Downforce at speed keeps it on the road.
// Drifting (handbrake + steer at speed) is untouched: kart.ts steers the slide itself.

import type RAPIER from '@dimforge/rapier3d-compat';
import type { VehiclePhysics, VehicleSpec } from '../vehicles/vehiclePhysics.ts';

export interface KartUpgrades {
  engine: number;
  grip: number;
  boost: number;
}

/** Physics for the current garage upgrades. */
export function kartSpec(u: KartUpgrades): VehicleSpec {
  return {
    // Geometry from kalki.glb (wheel centres, radius); mass, torque and brakes scaled from
    // the old go-kart so the buggy accelerates, brakes and drifts the way Kalki always did.
    mass: 300,
    com: [0, 0.02, -0.12],
    boxes: [[0.72, 0.26, 1.3, 0, 0.18, -0.12]],
    wheelRadius: 0.34,
    frontZ: 1.0,
    rearZ: -0.975,
    halfTrack: 0.87,
    connectionY: 0.2,
    suspensionRest: 0.2,
    suspensionTravel: 0.14,
    stiffness: 55,
    compression: 3.2,
    relaxation: 4.2,
    frictionSlip: 2.3 + u.grip * 0.35,
    sideStiffness: 1.1 + u.grip * 0.12,
    maxSteer: 0.6,
    torque: 75 + u.engine * 15.5,
    gears: [8, 5.5, 4.2, 3.3],
    reverseGear: 7,
    finalDrive: 1,
    idleRpm: 900,
    redline: 4200,
    brakeForce: 8.5,
    topSpeed: 15 + u.engine * 1.6,
    antiRoll: 2900,
    dragCoef: 0.55,
    rearBias: 1,
    // Quick, direct steering, and gear changes you barely feel (an arcade buggy, not a lorry).
    steerRate: 4.4,
    shiftCut: 0.05,
    // It scrapes along a wall it glances off instead of sticking to it and spinning.
    bodyFriction: 0.04,
  };
}

/** How strong each kind of help is (per second; downforce in N per (m/s)²). */
export const ASSIST = {
  /** Pulling an over-rotating (spinning) buggy back to the turn asked for. */
  spin: 9,
  /** Helping one that runs wide (a fraction of `spin`). */
  turnIn: 0.3,
  /** Sideways sliding taken away. */
  grip: 5,
  /** Share of the slide's speed carried on forwards. */
  carry: 0.7,
  /** Roll and pitch rates damped. */
  steady: 4,
  downforce: 1.4,
  /** Share of its speed along a wall it glances off that it keeps. */
  wallKeep: 0.92,
  /** How firmly a buggy rolled onto its side is brought back level (rad/s per unit of roll past 10°). */
  upright: 6,
};

export interface AssistState {
  /** A drift is on (kart.ts steers the slide). */
  drifting: boolean;
  /** The handbrake is held. */
  handbrake: boolean;
}

/** The velocity at the end of the last step (a wall's hit is undone from it). */
const lastV = new WeakMap<VehiclePhysics, { x: number; z: number }>();

/**
 * The driving help, once per fixed step after the vehicle's own update (before the world step). `world`: for
 * glancing off walls (the contacts of the last step); without it, that help is off.
 */
export function kalkiAssist(ph: VehiclePhysics, dt: number, s: AssistState, a = ASSIST, world?: RAPIER.World): void {
  const body = ph.body;
  const before = lastV.get(ph);
  let wheels = 0;
  for (let i = 0; i < 4; i += 1) if (ph.controller.wheelIsInContact(i)) wheels += 1;
  // In the air kart.ts has its own (a little steering); on two wheels or fewer, leave the physics be.
  if (wheels < 3) {
    const v0 = body.linvel();
    lastV.set(ph, { x: v0.x, z: v0.z });
    return;
  }
  const b = ph.basis();
  const spec = ph.spec;
  // 0. A wall struck at a glancing angle (within 60° of running along it): turned along it, still moving, as in
  //    car games; struck head on, it stops (a crash). The physics had swung the nose square into the wall, where
  //    the tyres' own grip stopped it dead.
  if (world && before && Math.hypot(before.x, before.z) > 3) wallSlide(ph, world, before, b, a);
  const v = body.linvel();
  const speed = Math.hypot(v.x, v.z);
  const free = !s.drifting && !s.handbrake;
  if (free && speed > 1.2) {
    // 1. The turn the front wheels ask for at this speed (a bicycle model): yaw rate = v · tan(steer) / wheelbase.
    const fwd = v.x * b.fx + v.y * b.fy + v.z * b.fz;
    const want = (fwd * Math.tan(ph.steerAngle)) / (spec.frontZ - spec.rearZ);
    const av = body.angvel();
    const yaw = av.x * b.ux + av.y * b.uy + av.z * b.uz;
    const off = yaw - want;
    // Turning more than asked (or the wrong way) is a spin starting: held firmly. Less than asked: helped gently.
    const spinning = Math.abs(yaw) > Math.abs(want) || Math.sign(yaw) !== Math.sign(want);
    const k = Math.min(1, (spinning ? a.spin : a.spin * a.turnIn) * dt);
    const d = -off * k;
    body.setAngvel({ x: av.x + b.ux * d, y: av.y + b.uy * d, z: av.z + b.uz * d }, true);
    // 2. The tyres hold: the sideways part of the velocity dies away, most of it carried on forwards (a turn
    //    keeps its speed, the way it does in car games).
    const lat = v.x * b.rx + v.y * b.ry + v.z * b.rz;
    const g = -lat * Math.min(1, a.grip * dt);
    const lost = lat * lat - (lat + g) * (lat + g);
    const fw = v.x * b.fx + v.y * b.fy + v.z * b.fz;
    const add = fw > 1 ? Math.sqrt(fw * fw + lost * a.carry) - fw : 0;
    body.setLinvel({ x: v.x + b.rx * g + b.fx * add, y: v.y + b.ry * g + b.fy * add, z: v.z + b.rz * g + b.fz * add }, true);
  }
  // 3. Steady on its wheels: roll and pitch rates damped (the yaw, the steering, is left alone).
  const w = body.angvel();
  const yw = w.x * b.ux + w.y * b.uy + w.z * b.uz;
  const kd = Math.min(1, a.steady * dt);
  body.setAngvel({ x: w.x - (w.x - b.ux * yw) * kd, y: w.y - (w.y - b.uy * yw) * kd, z: w.z - (w.z - b.uz * yw) * kd }, true);
  // 3b. Rolled past about 10° (against a wall, off a kerb's edge): eased back level, about its own length only (it
  //     still pitches with ramps and hills). The right side up is r.y = 0; rolling about forward lowers r.y.
  const ry = b.ry;
  if (Math.abs(ry) > 0.17) {
    const target = a.upright * (ry - Math.sign(ry) * 0.17);
    const w2 = body.angvel();
    const roll = w2.x * b.fx + w2.y * b.fy + w2.z * b.fz;
    const d = (target - roll) * Math.min(1, 8 * dt);
    body.setAngvel({ x: w2.x + b.fx * d, y: w2.y + b.fy * d, z: w2.z + b.fz * d }, true);
  }
  // 4. Downforce: pressed onto the road, more the faster it goes.
  const f = a.downforce * speed * speed * dt;
  body.applyImpulse({ x: -b.ux * f, y: -b.uy * f, z: -b.uz * f }, true);
  const vEnd = body.linvel();
  lastV.set(ph, { x: vEnd.x, z: vEnd.z });
}

/** See kalkiAssist, 0. `before`: the velocity before the hit (the last step's). */
function wallSlide(ph: VehiclePhysics, world: RAPIER.World, before: { x: number; z: number }, b: ReturnType<VehiclePhysics['basis']>, a: typeof ASSIST): void {
  // The walls touching the body (fixed things only: walls, kerbs, buildings), as one outward normal.
  let wx = 0;
  let wz = 0;
  for (const c of ph.colliders) {
    world.contactPairsWith(c, (o) => {
      const ob = o.parent();
      if (ob && !ob.isFixed()) return;
      world.contactPair(c, o, (m, flipped) => {
        if (!m.numContacts()) return;
        const n = m.normal();
        // The manifold's normal points from the first collider to the second: the wall's, toward the buggy.
        const sgn = flipped ? 1 : -1;
        if (Math.abs(n.y) > 0.5) return;
        wx += n.x * sgn;
        wz += n.z * sgn;
      });
    });
  }
  const wl = Math.hypot(wx, wz);
  if (wl < 1e-3) return;
  wx /= wl;
  wz /= wl;
  // How square it came in: 1 head on, 0 running along the wall.
  const bs = Math.hypot(before.x, before.z);
  const into = -(before.x * wx + before.z * wz) / bs;
  if (into > 0.87) return;
  // Along the wall, the way it was going.
  let tx = wz;
  let tz = -wx;
  if (tx * before.x + tz * before.z < 0) {
    tx = -tx;
    tz = -tz;
  }
  const along = Math.max(0, tx * before.x + tz * before.z) * a.wallKeep;
  const body = ph.body;
  const v = body.linvel();
  const now = tx * v.x + tz * v.z;
  if (now < along) body.setLinvel({ x: tx * along + wx * 0.8, y: v.y, z: tz * along + wz * 0.8 }, true);
  // The nose turned along the wall and a touch away from it (5°), so it peels off rather than riding up it.
  const ax = tx + wx * 0.09;
  const az = tz + wz * 0.09;
  const fx = b.fx;
  const fz = b.fz;
  const ang = Math.atan2(fx * az - fz * ax, fx * ax + fz * az);
  const w = body.angvel();
  const yaw = w.x * b.ux + w.y * b.uy + w.z * b.uz;
  // (Yaw about +Y turns forward from +Z toward +X: a positive angle from forward to the wall turns that way.)
  const want = Math.max(-5, Math.min(5, -ang * 8));
  const d = want - yaw;
  body.setAngvel({ x: w.x + b.ux * d, y: w.y + b.uy * d, z: w.z + b.uz * d }, true);
}
