// How the player moves, headless (no browser), with Campus Quest's tuning (src/campus/main.ts and
// src/campus/playerFeel.ts): how soon they are up to a walk, a jog and a sprint, how far a sprint takes to stop,
// how long a turn back takes, and whether a jump pressed a moment late (off a ledge) or early (before landing)
// still counts.
//   node tests/player-sim.ts
import { PhysicsWorld, initRapier } from '../src/physics/physics.ts';
import { Player } from '../src/player/player.ts';
import { campusFeel } from '../src/campus/playerFeel.ts';
import type { TerrainData } from '../src/world/terrain.ts';
import type { Input } from '../src/core/input.ts';

const R = await initRapier();
const n = 81;
const flat = { n, cell: 10, heights: new Float32Array(n * n), heightAt: () => 0, surfaceAt: () => 'gravel', waterAt: () => null, slopeAt: () => 0 } as unknown as TerrainData;
const dt = 1 / 60;

/** A fake controller: stick (x right, y forward), held and pressed buttons. */
const pad = { x: 0, y: 0, held: new Set<string>(), pressed: new Set<string>() };
const input = {
  moveAxes: () => ({ x: pad.x, y: pad.y }),
  held: (k: string) => pad.held.has(k),
  pressed: (k: string) => pad.pressed.has(k),
} as unknown as Input;

function run(label: string, tune: (p: Player) => void): Record<string, number> {
  const physics = new PhysicsWorld(R, flat);
  const p = new Player(physics, flat, 0, 0, 0);
  tune(p);
  const step = (sec: number, each?: (t: number) => void) => {
    const k = Math.round(sec / dt);
    for (let i = 0; i < k; i += 1) {
      p.update(dt, input);
      physics.step();
      each?.(i * dt);
    }
  };
  const r: Record<string, number> = {};
  const reach = (want: number, sec: number) => {
    let at = -1;
    let t = 0;
    step(sec, () => {
      t += dt;
      if (at < 0 && p.speed >= want * 0.95) at = t;
    });
    return at;
  };
  step(0.5);
  // Walking off from a standstill.
  pad.y = 1;
  r['walk: up to pace (s)'] = reach(p.walkSpeed, 2);
  r['walk pace (m/s)'] = p.speed;
  // Shift: up to a full sprint.
  pad.held.add('sprint');
  r['sprint: up to pace (s)'] = reach(p.runSpeed, 3);
  r['sprint pace (m/s)'] = p.speed;
  // Let go at a sprint: how far to a stop?
  const a = p.position.clone();
  pad.y = 0;
  pad.held.clear();
  let stopT = -1;
  let t = 0;
  step(2, () => {
    t += dt;
    if (stopT < 0 && p.speed < 0.2) stopT = t;
  });
  r['sprint: stop distance (m)'] = p.position.distanceTo(a);
  r['sprint: stop time (s)'] = stopT;
  // Running, then back the other way: how long to be running the new way?
  pad.y = 1;
  pad.held.add('sprint');
  step(2);
  pad.y = -1;
  let backT = -1;
  t = 0;
  step(2, () => {
    t += dt;
    if (backT < 0 && p.velocity.z > 3) backT = t;
  });
  r['turn back at a run (s)'] = backT;
  pad.y = 0;
  pad.held.clear();
  step(1.5);
  // Jump pressed 0.1 s after walking off a 1 m ledge (a fresh player on a box, 0.8 m from its edge).
  {
    const ph = new PhysicsWorld(R, flat);
    ph.addBox({ x: 0, y: 0.5, z: -20, hx: 3, hy: 0.5, hz: 3 });
    const q = new Player(ph, flat, 0, -22.2, 0);
    tune(q);
    q.teleport(0, 1.0, -22.2, 0);
    for (let i = 0; i < 30; i += 1) { q.update(dt, input); ph.step(); }
    pad.x = 0; pad.y = 1; pad.held.clear();
    let off = -1;
    let jumped = 0;
    for (let i = 0; i < 90; i += 1) {
      const tt = i * dt;
      if (off < 0 && !q.grounded) off = tt;
      if (off > 0 && Math.abs(tt - (off + 0.1)) < dt / 2) q.requestJump();
      q.update(dt, input);
      ph.step();
      if (q.velocity.y > 2) jumped = 1;
    }
    r['jump 0.1 s after the ledge counts'] = jumped;
    pad.y = 0;
  }
  // Jump pressed a moment before landing (falling from a jump, low over the ground): does it jump again?
  {
    const ph = new PhysicsWorld(R, flat);
    const q = new Player(ph, flat, 0, 0, 0);
    tune(q);
    for (let i = 0; i < 60; i += 1) { q.update(dt, input); ph.step(); }
    q.requestJump();
    let pressed = false;
    let landed = false;
    let again = 0;
    for (let i = 0; i < 100; i += 1) {
      if (!pressed && q.velocity.y < -2.5 && q.position.y < 0.5) {
        q.requestJump();
        pressed = true;
      }
      q.update(dt, input);
      ph.step();
      if (pressed && q.grounded) landed = true;
      if (pressed && (landed || q.position.y < 0.2) && q.velocity.y > 2) again = 1;
    }
    r['jump 0.1 s before landing counts'] = again;
  }
  console.log(`  (${label})`);
  return r;
}

const old = run('as it was', (p) => {
  // Campus Quest's tuning before (src/campus/main.ts until 2026-12-07).
  p.walkSpeed = 1.9; p.runSpeed = 5.8; p.accelMove = 6.5; p.accelStop = 9; p.turnWalk = 8.5; p.turnRun = 6.5;
  p.jogSpeed = 3.4; p.turnBrake = 1; p.accelStopFast = 2.8; p.sprintBuild = 1.2; p.coyoteTime = 0; p.jumpBuffer = 0;
});
const now = run('now', campusFeel);
console.log(`\n${''.padEnd(36)} ${'before'.padStart(8)} ${'now'.padStart(8)}`);
for (const k of Object.keys(now)) console.log(`${k.padEnd(36)} ${(old[k] ?? NaN).toFixed(2).padStart(8)} ${now[k].toFixed(2).padStart(8)}`);
const fails: string[] = [];
if (now['walk: up to pace (s)'] > 0.45) fails.push('slow to get going');
if (now['sprint: stop distance (m)'] > 2.5) fails.push('slides on after letting go of a sprint');
if (now['turn back at a run (s)'] > 0.9) fails.push('slow to turn back');
if (!now['jump 0.1 s after the ledge counts']) fails.push('a late jump off a ledge is lost');
if (!now['jump 0.1 s before landing counts']) fails.push('an early jump before landing is lost');
console.log(fails.length ? `\nFAIL: ${fails.join(', ')}` : '\nOK: quick to start, stop and turn, and jumps are forgiving.');
(globalThis as unknown as { process: { exitCode: number } }).process.exitCode = fails.length ? 1 : 0;
