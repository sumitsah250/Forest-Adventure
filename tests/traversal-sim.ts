// Vaulting and climbing, headless (no browser): the real player, physics and traversal (src/player/traversal.ts)
// with Campus Quest's tuning, run into obstacles shaped like the campus's own colliders. Checks what must work
// (benches, low walls, desks, platforms; walls and fences hopped with the jump key) and what must not (the shut main
// gate, poles, a parapet over a long drop, a ladder of crates onto a roof, a flight of stairs).
//   node tests/traversal-sim.ts
import { PhysicsWorld, initRapier, type StaticBox } from '../src/physics/physics.ts';
import { Player } from '../src/player/player.ts';
import { Traversal, type TraverseKind } from '../src/player/traversal.ts';
import { campusFeel } from '../src/campus/playerFeel.ts';
import type { TerrainData } from '../src/world/terrain.ts';
import type { Input } from '../src/core/input.ts';

const R = await initRapier();
const n = 81;
const flat = { n, cell: 10, heights: new Float32Array(n * n), heightAt: () => 0, surfaceAt: () => 'gravel', waterAt: () => null, slopeAt: () => 0 } as unknown as TerrainData;
const dt = 1 / 60;

const pad = { x: 0, y: 0, held: new Set<string>(), pressed: new Set<string>() };
const input = {
  moveAxes: () => ({ x: pad.x, y: pad.y }),
  held: (k: string) => pad.held.has(k),
  pressed: (k: string) => pad.pressed.has(k),
} as unknown as Input;

interface Outcome {
  moves: TraverseKind[];
  /** Highest the feet got (m), and where they ended: where the first move put them down, or (none) at the end of the run. */
  peakY: number;
  endY: number;
  endZ: number;
  /** Seconds the move took (0: none). */
  moveTime: number;
}

/**
 * The player at (0, startY, 0) facing -Z (the obstacles stand ahead, at negative z), `how` they approach for
 * `sec` seconds: running (Shift), walking, or walking up pressing jump every 0.35 s (hops on the way, then
 * whatever the jump key takes at the obstacle).
 */
function scenario(boxes: StaticBox[], how: 'run' | 'walk' | 'jump', sec = 4, startY = 0): Outcome {
  const physics = new PhysicsWorld(R, flat);
  for (const b of boxes) physics.addBox(b);
  physics.step();
  const p = new Player(physics, flat, 0, 0, 0);
  campusFeel(p);
  p.traversal = new Traversal(physics, flat);
  if (startY) p.teleport(0, startY, 0, 0);
  const out: Outcome = { moves: [], peakY: -Infinity, endY: 0, endZ: 0, moveTime: 0 };
  let started = -1;
  p.traversal.events.onStart = (pl) => {
    out.moves.push(pl.kind);
    started = t;
  };
  let landed = false;
  p.traversal.events.onEnd = () => {
    if (started >= 0) out.moveTime += t - started;
    if (!landed) {
      landed = true;
      out.endY = p.position.y;
      out.endZ = p.position.z;
    }
  };
  pad.x = 0;
  pad.y = 0;
  pad.held.clear();
  let t = 0;
  for (let i = 0; i < 30; i += 1) {
    p.update(dt, input);
    physics.step();
  }
  pad.y = 1;
  if (how === 'run') pad.held.add('sprint');
  let nextJump = 0.2;
  const steps = Math.round(sec / dt);
  for (let i = 0; i < steps; i += 1) {
    t += dt;
    if (how === 'jump' && t >= nextJump) {
      p.requestJump();
      nextJump += 0.35;
    }
    p.update(dt, input);
    physics.step();
    out.peakY = Math.max(out.peakY, p.position.y);
  }
  if (!landed) {
    out.endY = p.position.y;
    out.endZ = p.position.z;
  }
  pad.y = 0;
  pad.held.clear();
  return out;
}

/** A box standing on the ground (y = bottom), `w` wide across the way, `d` deep along it, its near face at z = -near. */
const block = (near: number, w: number, h: number, d: number, bottom = 0): StaticBox => ({ x: 0, y: bottom + h / 2, z: -near - d / 2, hx: w / 2, hy: h / 2, hz: d / 2 });

const results: [string, boolean, string][] = [];
const check = (name: string, ok: boolean, detail: Outcome | string) => {
  const d = typeof detail === 'string' ? detail : `moves=${detail.moves.join(',') || 'none'} peak=${detail.peakY.toFixed(2)} end y=${detail.endY.toFixed(2)} z=${detail.endZ.toFixed(2)} move=${detail.moveTime.toFixed(2)}s`;
  results.push([name, ok, d]);
};

// ---- what must work
const bench = block(4, 1.8, 0.6, 0.5);
let o = scenario([bench], 'run');
check('run into a bench: vaults over it', o.moves[0] === 'vault' && o.endZ < -5 && o.peakY > 0.6, o);
o = scenario([bench], 'walk', 4);
check('walk into a bench: vaults after a push', o.moves[0] === 'vault' && o.endZ < -5, o);
const lowWall = block(4, 6, 1.0, 0.3);
o = scenario([lowWall], 'run');
check('run into a 1.0 m wall: vaults it', o.moves[0] === 'vault' && o.endZ < -4.6, o);
const highWallVault = block(4, 6, 1.15, 0.25);
o = scenario([highWallVault], 'jump');
check('jump at a 1.15 m wall: vaults it', o.moves[0] === 'vault' && o.endZ < -4.6, o);
const desk = block(3, 1.2, 0.75, 0.6);
o = scenario([desk], 'run');
check('run into a 0.75 m desk: vaults it', o.moves[0] === 'vault' && o.endZ < -4, o);
const platform = block(4, 4, 1.4, 3);
o = scenario([platform], 'jump');
check('jump at a 1.4 m platform: climbs onto it', o.moves[0] === 'climb' && Math.abs(o.endY - 1.4) < 0.08 && o.endZ < -4.2, o);
o = scenario([platform], 'run');
check('run into a 1.4 m platform: no climb without jump', o.moves.length === 0 && o.endZ > -4, o);
const step90 = block(4, 4, 0.9, 3);
o = scenario([step90], 'run');
check('run into a 0.9 m deep ledge: steps up onto it', o.moves[0] === 'climb' && Math.abs(o.endY - 0.9) < 0.08, o);
const ledge17 = block(4, 4, 1.7, 3);
o = scenario([ledge17], 'jump');
check('jump at a 1.7 m ledge: climbs onto it', o.moves[0] === 'climb' && Math.abs(o.endY - 1.7) < 0.08, o);

// ---- what must not
// Walls are hopped with the jump key (a scramble up and over, landing on the far side), never by running into them.
const boundary = block(4, 6, 2.6, 0.36, -0.35); // the campus wall: top 2.25 m above the ground
o = scenario([boundary], 'jump', 7);
check('jump at the boundary wall (2.25 m): hops over it', o.moves[0] === 'vault' && o.endZ < -4.6 && Math.abs(o.endY) < 0.08, o);
o = scenario([boundary], 'run');
check('run into the boundary wall: no hop without jump', o.moves.length === 0 && o.endZ > -4, o);
const fence = block(4, 6, 2.5, 0.24, -0.35); // a chain-link fence: top 2.15 m
o = scenario([fence], 'jump', 7);
check('jump at a fence (2.15 m): hops over it', o.moves[0] === 'vault' && o.endZ < -4.4 && Math.abs(o.endY) < 0.08, o);
const thinHigh = block(4, 6, 1.5, 0.3);
o = scenario([thinHigh], 'jump', 7);
check('jump at a 1.5 m thin wall: hops over it', o.moves[0] === 'vault' && o.endZ < -4.4 && Math.abs(o.endY) < 0.08, o);
const gateBar = block(4, 6, 2.7, 0.4); // the shut main gate's barrier
o = scenario([gateBar], 'jump', 7);
check('shut main gate (2.7 m): not hopped', o.moves.length === 0 && o.endZ > -4, o);
const pole = { x: 0, y: 0.5, z: -4.12, hx: 0.12, hy: 0.5, hz: 0.12 };
o = scenario([pole], 'run');
check('a 1 m post: not vaulted (too narrow)', o.moves.length === 0, o);
// A terrace 3 m up with a 1 m parapet at its edge, the drop beyond.
const terrace = block(-6, 8, 3, 10.3); // spans z from +6 to -4.3
const parapet = block(4.3, 8, 1.0, 0.25, 3);
o = scenario([terrace, parapet], 'run', 3, 3);
check('parapet over a 3 m drop: not vaulted', o.moves.length === 0 && o.endY > 2.9, o);
// A ladder of crates: standing on a 1.2 m crate, another 1.2 m crate on top of it ahead (its top 2.4 m up).
const crate1 = block(-1, 3, 1.2, 6);
const crate2 = block(4, 3, 1.2, 1.0, 1.2);
o = scenario([crate1, crate2], 'jump', 4, 1.2);
check('crate ladder: nothing taken 2.4 m above the ground', o.moves.length === 0 && o.peakY < 2.35, o);
// The boundary wall from a 1.2 m crate beside it: its top only 1.05 m above the feet, still 2.25 m above the ground.
const crateByWall = block(-1, 3, 1.2, 4.7);
const wallBeyond = block(3.7, 6, 2.6, 0.36, -0.35);
o = scenario([crateByWall, wallBeyond], 'jump', 4, 1.2);
check('boundary wall from a crate beside it: never vaulted', o.moves.length === 0, o);
// (Not traversal's doing: an ordinary jump from 1.2 m up mounts the wall's 2.25 m top edge, the character controller
// sliding the capsule's round foot up over it. Reported, not failed: it depends on such a spot existing.)
const jumpedOver = o.endZ < -4.1;
console.log(`INFO  plain jump from a 1.2 m crate over the boundary wall: ${jumpedOver ? 'gets over (character controller, existing behaviour)' : 'stays inside'}`);
// A flight of stairs (0.17 m risers, 0.3 m treads).
const stairs: StaticBox[] = [];
for (let i = 0; i < 8; i += 1) stairs.push(block(3 + i * 0.3, 2, 0.17 * (i + 1), 0.3));
o = scenario(stairs, 'run');
check('stairs: climbed by walking, no vaults', o.moves.length === 0 && o.peakY > 1.2, o);

let bad = 0;
for (const [name, ok, d] of results) {
  if (!ok) bad += 1;
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name.padEnd(64)} ${d}`);
}
console.log(bad ? `\n${bad} failed` : '\nall passed');
(globalThis as unknown as { process: { exitCode: number } }).process.exitCode = bad ? 1 : 0;
