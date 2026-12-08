// How the player moves in Campus Quest: natural human paces, with controls that answer at once.
// Shared by the game (main.ts) and the headless check (tests/player-sim.ts: npm run test:player).
//
//  - Paces (unchanged, the animations' own): a brisk walk (1.9 m/s); Shift is a jog (3.4) that builds into a
//    sprint (5.8) in about half a second; about twelve seconds of sprinting before the player is winded.
//  - Quick to start, stop and turn: up to a walk in about a fifth of a second; a sprint pulls up within a stride
//    or two; turning back at a run still plants the feet first, but lightly, so it never feels stuck.
//  - Forgiving jumps: one pressed a moment after stepping off an edge still leaves from it, and one pressed a
//    moment before landing happens on landing.
//  - Slopes and stairs slow the climb; a hard landing dips the view (unchanged).

import type { Player } from '../player/player.ts';

export function campusFeel(p: Player): void {
  p.walkSpeed = 1.9;
  p.runSpeed = 5.8;
  p.jogSpeed = 3.4;
  p.sprintBuild = 0.55;
  p.accelMove = 11;
  p.accelStop = 15;
  p.accelStopFast = 7;
  p.turnWalk = 13;
  p.turnRun = 10;
  p.turnBrake = 0.6;
  p.coyoteTime = 0.12;
  p.jumpBuffer = 0.15;
  p.staminaOn = true;
  p.slopeSpeed = true;
}
