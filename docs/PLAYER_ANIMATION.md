# Player animation: how it works and what to tune

The player's body moves with real motion capture (see CREDITS.md). Two parts:

- **`tools/retarget_player.py`** (run once, see `tools/README.md`) puts eight clips into
  `public/assets/models/player/survivor.glb`: Idle, Walk, Jog, Run (in place, seamless loops, each starting on
  a left heel strike, with the pace it was recorded at) and JumpStart, JumpAir, Fall, Land.
- **`PlayerClips`** in `src/character/playerModel.ts` plays them every frame from what the game already knows:
  the player's speed, whether it is on the ground, its vertical speed, and its own walk / jog / sprint paces.
  The procedural animator still drives the T-scale swings, crouching, the Kalki seat and binoculars; the clips
  hand over to it and back with a crossfade.

## Tuning (constants at the top of the clips section in `src/character/playerModel.ts`)

| You see | Change |
| --- | --- |
| Feet slide while moving | Playback follows the body's speed exactly, from each clip's recorded pace (`extras.pace` in the GLB, printed by the tool as "travels"), up to `MAX_TEMPO` times that pace. If you lowered `MAX_TEMPO`, raise it back (2 never limits at the game's paces) |
| Legs cycle too fast at a sprint | `MAX_TEMPO` lower (1.4 to 1.6): the cycle stops speeding up and the stride stretches instead (the feet slide a little) |
| The walk shows up too late / too early when starting off | `IDLE_BELOW` (m/s; default 0.45) |
| Walk-to-run blend at the wrong speeds | The paces come from the player (`walkSpeed`, `jogSpeed`, `runSpeed` in `src/campus/main.ts`); each gait plays alone at its pace and blends between |
| Blends feel slow / snappy | `FADE_GROUND` (between ground clips), `FADE_AIR` (into and out of the air and the landing); higher is quicker |
| Clips take too long to hand over to a T-scale swing | `clipFade` on the player (set by `src/campus/tscale.ts`) |
| The jump starts too crouched / too late | `JUMP_FROM` (s into the take-off clip; its wind-up is skipped because the game's jump is instant) |
| The take-off pose lasts too long before the in-air loop | `JUMP_HOLD` |
| Stepping off a kerb flails the arms | `AIR_AFTER` (s airborne before the in-air pose) |
| The long-fall pose (leaning back, arms up) comes in too soon | `FALL_AFTER` |
| Landing crouch too deep / too long | `LAND_FROM` (s into the land clip), `LAND_HOLD`; light hops dip less automatically |
| Feet float or sink on stairs and slopes | `IK_REACH` (how far a foot reaches, m), `IK_RATE` (how fast it follows) |
| Footsteps out of time with the feet | `RIGHT_LANDS` (where in the cycle the right heel lands; the left lands at 0) |
| Standing still, the head starts looking around too soon / too late | `LOOK_AFTER` (s standing still first). Turning the camera makes the head follow the view instead; it goes back to looking around 2.5 s after the camera stops (`viewStill` in `playerLook`, `src/campus/main.ts`) |
| Glances too wide / too small | `LOOK_YAW` (the widest turn to either side; past about 30° the chest helps the neck) |
| Glances too frequent / too rare | `LOOK_HOLD` (how long each look lasts, s: shortest, longest) |
| The head turns too fast / too slow | `LOOK_RATE` (higher is quicker) |
| Shoulders look raised (shrugging) | `tools/retarget_player.py`, the "relaxed shoulders" step: it takes out each capture's average collarbone lift. Delete the step to get the captured shoulders back |
| Feet float or sink on flat ground, a clip faces the wrong way, a different take | `tools/retarget_player.py` (`CLIPS`: file, loop window; the printed "floor offset" is how far the feet were moved) |
