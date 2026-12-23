# Player animation: how it works and what to tune

The player's body moves with real motion capture (see CREDITS.md). Two parts:

- **`tools/retarget_player.py`** (run once, see `tools/README.md`) puts eight clips into
  `public/assets/models/player/survivor.glb`: Idle, Walk, Jog, Run (in place, seamless loops, each starting on
  a left heel strike, with the pace it was recorded at) and JumpStart, JumpAir, Fall, Land.
- **`PlayerClips`** in `src/character/playerModel.ts` plays them every frame from what the game already knows:
  the player's speed, whether it is on the ground, its vertical speed, and its own walk / jog / sprint paces.
  The procedural animator still drives a swing's crouch, the Kalki seat and binoculars; the clips hand over to it
  and back with a crossfade.

**With something in the hands** (a gun, a melee weapon out, a grenade) the clips keep the legs and the pelvis, and the
procedural animator keeps everything from the waist up: it aims, grips and swings. The upper body hangs from the
clips' pelvis, a few centimetres from where the animator put its own, and a gun is placed from the animator's pose. So
the pelvis first eases toward the animator's waist with the feet kept planted. It follows the slow differences: the knees
bend for a swing's slight crouch, straighten out of the crouched clips (which squat deeper than the animator's crouch),
and the hips sit back over the heels. The gait's quick bob stays the clips'. Then the spine joint is pinned back to the
animator's spot and the waist takes up the rest (a few cm). Both hands stay on the gun. While aiming the body faces the aim and strafes. The legs turn toward the direction of travel, and
backing off plays the gait in reverse. `node scripts/armed-check.mjs <label>` films all of this in slow motion
(contact sheets in `test-results/armed-<label>-*.png`; `TRACE=1` prints the blend per frame).

**Fists and melee weapons** (Campus Quest): a clip layer (`src/character/clipLayer.ts`) laid over the body after the
clips each frame (`Player.overlay`) plays the fight library's punches, kicks, the guard, blocks, dodges, reactions,
falls and get-ups, and the melee weapons' swings; the same layers play them on campus people. See `docs/FIGHTING.md`.

Over the clips, Campus Quest adds body language (the upper body leaning with acceleration and braking, banking
into turns, leaning into slopes, the feet stepping round on a quick turn) and the poses for vaulting and climbing.
Both are documented, with their tuning, in `docs/TRAVERSAL.md`.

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
| Taking a weapon out or putting it away snaps / drifts at the waist | The upper body hands over at the state's `fadeOut` (the player's `clipFade`) and comes back at `UPPER_BACK` |
| Weapon in hand: the waist looks stretched or squashed | `PIN_DIP` / `PIN_RISE` / `PIN_SLIDE` (how far the pelvis may drop, rise or slide toward the procedural animator's waist), `PIN_RATE` (how quickly it follows; higher takes more of the animator's gait bob into the legs). `TRACE=1 node scripts/armed-check.mjs` prints the shift and the stretch left |
| Strafing while aiming: feet slide sideways | `LEG_TURN` higher (how far the legs turn toward the way the body goes; past about 75° the waist twists visibly), `HIP_SHARE` (the pelvis's part of it) |
| Strafing: the legs swing round too slowly / too suddenly | `LEG_RATE` |
| Backing off diagonally switches between walking backward and forward | `BACK_FROM` (how far off the facing the gait plays backward), `BACK_SLACK` (the dead band) |
| Shoulders look raised (shrugging) | `tools/retarget_player.py`, the "relaxed shoulders" step: it takes out each capture's average collarbone lift. Delete the step to get the captured shoulders back |
| Feet float or sink on flat ground, a clip faces the wrong way, a different take | `tools/retarget_player.py` (`CLIPS`: file, loop window; the printed "floor offset" is how far the feet were moved) |
