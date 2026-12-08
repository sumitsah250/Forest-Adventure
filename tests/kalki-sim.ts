// Kalki's handling on flat ground, headless (no browser): the old feel against the new (kalkiHandling.ts).
//   node tests/kalki-sim.ts
// Acceleration, a hard turn at speed (does it spin, how much does it slide), a slalom (does it stay composed),
// letting go of the wheel (how soon it runs straight), braking, a kerb, glancing off a wall and a turn on boost.
// Exits 1 if the new handling spins out, slides more than the old, tips up, climbs a wall it glances off (or does
// not turn along it), or loses its pace.
import { PhysicsWorld, initRapier } from '../src/physics/physics.ts';
import { VehiclePhysics } from '../src/vehicles/vehiclePhysics.ts';
import { ASSIST, kalkiAssist, kartSpec } from '../src/campus/kalkiHandling.ts';
import type { TerrainData } from '../src/world/terrain.ts';

const R = await initRapier();
const n = 81;
// Flat ground 800 m across (asphalt-like grip: the 'gravel' surface's 1.0).
const flat = { n, cell: 10, heights: new Float32Array(n * n), heightAt: () => 0, surfaceAt: () => 'gravel', waterAt: () => null, slopeAt: () => 0 } as unknown as TerrainData;
const dt = 1 / 60;

interface Run { label: string; assist: boolean }
const results: Record<string, Record<string, number>> = {};

for (const run of [{ label: 'old', assist: false }, { label: 'new', assist: true }] as Run[]) {
  const physics = new PhysicsWorld(R, flat);
  const spec = kartSpec({ engine: 0, grip: 0, boost: 0 });
  if (!run.assist) {
    spec.steerRate = 2.6;
    spec.shiftCut = 0.25;
  }
  const car = new VehiclePhysics(physics, flat, spec, 0, 0.6, -300, 0);
  car.engineOn = true;
  const step = (sec: number, each?: (t: number) => void) => {
    const k = Math.round(sec / dt);
    for (let i = 0; i < k; i += 1) {
      car.fixedUpdate(dt);
      if (run.assist) kalkiAssist(car, dt, { drifting: false, handbrake: car.input.handbrake }, ASSIST, physics.world);
      physics.step();
      each?.(i * dt);
    }
  };
  const lat = () => {
    const v = car.body.linvel();
    const b = car.basis();
    return v.x * b.rx + v.y * b.ry + v.z * b.rz;
  };
  const yawRate = () => {
    const w = car.body.angvel();
    const b = car.basis();
    return w.x * b.ux + w.y * b.uy + w.z * b.uz;
  };
  const r: Record<string, number> = {};
  step(1.5);
  // 1. Acceleration.
  car.input = { throttle: 1, steer: 0, handbrake: false };
  let t10 = -1;
  let t14 = -1;
  let t = 0;
  step(8, () => {
    t += dt;
    if (t10 < 0 && car.speed >= 10) t10 = t;
    if (t14 < 0 && car.speed >= 14) t14 = t;
  });
  r['0-10 m/s (s)'] = t10;
  r['0-14 m/s (s)'] = t14;
  r['speed after 8 s'] = car.speed;
  // 2. A hard right turn at speed, full lock for 2.5 s.
  car.input = { throttle: 0.7, steer: 1, handbrake: false };
  let slip = 0;
  let maxYaw = 0;
  let minUp = 1;
  let wrongWay = 0;
  step(2.5, () => {
    slip = Math.max(slip, Math.abs(lat()));
    maxYaw = Math.max(maxYaw, Math.abs(yawRate()));
    minUp = Math.min(minUp, car.basis().uy);
    // Spun: travelling more sideways than forwards, or backwards.
    const v = car.body.linvel();
    const b = car.basis();
    const f = v.x * b.fx + v.z * b.fz;
    if (f < Math.abs(lat()) * 0.8) wrongWay += dt;
  });
  r['turn: max slide (m/s)'] = slip;
  r['turn: max yaw rate'] = maxYaw;
  r['turn: time spun (s)'] = wrongWay;
  r['turn: speed after'] = car.speed;
  // 3. Let go: how soon does it run straight?
  car.input = { throttle: 0.7, steer: 0, handbrake: false };
  let settle = -1;
  t = 0;
  step(3, () => {
    t += dt;
    if (settle < 0 && Math.abs(yawRate()) < 0.08 && Math.abs(lat()) < 0.4) settle = t;
  });
  r['let go: straight after (s)'] = settle;
  // 4. Slalom at speed: steer left and right every 0.7 s.
  car.input = { throttle: 1, steer: 0, handbrake: false };
  step(2);
  let sl = 0;
  t = 0;
  for (let k = 0; k < 7; k += 1) {
    car.input = { throttle: 0.8, steer: k % 2 ? -1 : 1, handbrake: false };
    step(0.7, () => {
      sl = Math.max(sl, Math.abs(lat()));
      minUp = Math.min(minUp, car.basis().uy);
    });
  }
  r['slalom: max slide (m/s)'] = sl;
  r['lowest up (1 level)'] = minUp;
  // 5. Braking from speed.
  car.input = { throttle: 1, steer: 0, handbrake: false };
  step(3);
  const v0 = car.speed;
  const p0 = car.body.translation();
  car.input = { throttle: -1, steer: 0, handbrake: false };
  let stopAt = -1;
  step(5, () => {
    if (stopAt < 0 && Math.abs(car.speed) < 0.3) {
      const p = car.body.translation();
      stopAt = Math.hypot(p.x - p0.x, p.z - p0.z);
    }
  });
  r[`brake from ${v0.toFixed(1)} m/s (m)`] = stopAt;

  // 6. A kerb (15 cm, as the campus roads have) struck at 30°, at speed: does it kick, tip or leave the ground?
  const heading = (h: number) => Math.atan2(car.basis().fx, car.basis().fz) - h;
  const reset = (x: number, z: number, h: number, v: number) => {
    car.reset(x, 0.6, z, h);
    car.body.setLinvel({ x: Math.sin(h) * v, y: 0, z: Math.cos(h) * v }, true);
    step(0.3);
  };
  physics.addBox({ x: 120, y: 0.075, z: 40, hx: 0.15, hy: 0.075, hz: 30, quat: { x: 0, y: Math.sin(Math.PI / 12), z: 0, w: Math.cos(Math.PI / 12) } });
  reset(120 - 0, 0, Math.PI / 2 * 0, 0);
  reset(105, 40 - 25, 0.0, 0);
  // Approach the kerb (it runs along z at x≈120, turned 30°): drive along +x from x=100.
  car.reset(100, 0.6, 40, Math.PI / 2);
  car.body.setLinvel({ x: 14, y: 0, z: 0 }, true);
  car.input = { throttle: 0.8, steer: 0, handbrake: false };
  let kerbUp = 1;
  let kerbAir = 0;
  step(2.2, () => {
    kerbUp = Math.min(kerbUp, car.basis().uy);
    let c = 0;
    for (let i = 0; i < 4; i += 1) if (car.controller.wheelIsInContact(i)) c += 1;
    if (c === 0) kerbAir += dt;
  });
  r['kerb: lowest up'] = kerbUp;
  r['kerb: heading kicked (deg)'] = Math.abs(heading(Math.PI / 2)) * 57.3;
  r['kerb: time airborne (s)'] = kerbAir;

  // 7. Glancing off a wall at 20°: does it slide along, or stick and spin?
  physics.addBox({ x: -150, y: 1, z: 0, hx: 0.3, hy: 1, hz: 60 });
  // (Heading 20° off the wall's line, which runs along z.)
  car.reset(-160, 0.6, -40, 0.35);
  car.body.setLinvel({ x: Math.sin(0.35) * 14, y: 0, z: Math.cos(0.35) * 14 }, true);
  car.input = { throttle: 0.8, steer: 0, handbrake: false };
  let wallSpin = 0;
  let wallUp = 1;
  step(2.5, () => {
    wallSpin = Math.max(wallSpin, Math.abs(yawRate()));
    wallUp = Math.min(wallUp, car.basis().uy);
  });
  r['wall glance: lowest up'] = wallUp;
  r['wall glance: angle to wall after (deg)'] = Math.abs(Math.atan2(car.basis().fx, car.basis().fz)) * 57.3;
  r['wall glance: speed after'] = Math.hypot(car.body.linvel().x, car.body.linvel().z);
  r['wall glance: max yaw rate'] = wallSpin;

  // 8. A hard turn on boost (the speed boost and a mini-turbo add 6 m/s and nearly double the pull).
  const base = { top: spec.topSpeed, torque: spec.torque };
  spec.topSpeed = base.top + 6;
  spec.torque = base.torque * 1.9;
  car.reset(0, 0.6, 200, Math.PI);
  car.input = { throttle: 1, steer: 0, handbrake: false };
  step(5);
  const vb = car.speed;
  car.input = { throttle: 1, steer: -1, handbrake: false };
  let bSlide = 0;
  let bSpun = 0;
  step(1.6, () => {
    bSlide = Math.max(bSlide, Math.abs(lat()));
    const v = car.body.linvel();
    const b = car.basis();
    if (v.x * b.fx + v.z * b.fz < Math.abs(lat()) * 0.8) bSpun += dt;
  });
  spec.topSpeed = base.top;
  spec.torque = base.torque;
  r[`boost turn at ${vb.toFixed(0)} m/s: slide`] = bSlide;
  r['boost turn: time spun (s)'] = bSpun;
  results[run.label] = r;
}

const keys = Object.keys(results.new);
console.log(`${''.padEnd(32)} ${'old'.padStart(8)} ${'new'.padStart(8)}`);
for (const k of keys) {
  const kOld = Object.keys(results.old).find((x) => x.split(' (')[0] === k.split(' (')[0] || x === k) ?? k;
  console.log(`${k.padEnd(32)} ${(results.old[kOld] ?? NaN).toFixed(2).padStart(8)} ${results.new[k].toFixed(2).padStart(8)}`);
}
const N = results.new;
const O = results.old;
const fails: string[] = [];
if (N['turn: time spun (s)'] > 0.05) fails.push('spins in a hard turn');
if (N['turn: max slide (m/s)'] > O['turn: max slide (m/s)']) fails.push('slides more than before');
if (N['lowest up (1 level)'] < 0.85) fails.push('tips up');
if (N['wall glance: lowest up'] < 0.9) fails.push('climbs a wall it glances off');
if (N['wall glance: angle to wall after (deg)'] > 8) fails.push('does not turn along a wall it glances off');
if (N['0-14 m/s (s)'] < 0 || (O['0-14 m/s (s)'] > 0 && N['0-14 m/s (s)'] > O['0-14 m/s (s)'] + 0.2)) fails.push('slower to accelerate');
console.log(fails.length ? `\nFAIL: ${fails.join(', ')}` : '\nOK: the new handling holds the road and keeps its pace.');
(globalThis as unknown as { process: { exitCode: number } }).process.exitCode = fails.length ? 1 : 0;
