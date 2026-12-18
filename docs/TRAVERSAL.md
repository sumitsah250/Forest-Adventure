# Vaulting, climbing and the body in the world

How the player gets over and onto things in Campus Quest, how the body reacts to moving, and the effects that go
with it. Code: `src/player/traversal.ts` (moves), `src/character/playerModel.ts` (`PlayerClips`: poses, lean),
`src/player/thirdPersonCamera.ts` (shake, framing), `src/core/timeScale.ts` (slow motion, hit-stops),
`src/campus/dust.ts` (dust), `src/audio/audio.ts` (body sounds). Wired up in `src/campus/main.ts` ("the body in
the world").

## What the player can do

- **Vault** a bench, a low wall, a desk (top 0.42–1.2 m above the feet, at most 1.1 m thick, somewhere to land
  within 1.6 m below). Running into it vaults it by itself; walking, after a moment of pushing against it; the jump
  key takes it from up to 0.8 m away. A speed vault: one hand planted on the top, the hips low over it, the legs
  swinging round the other side, then the run carries on.
- **Climb** onto a ledge or platform up to 1.75 m above the feet with room to stand on top (0.8 m in from the edge).
  Up to 1.05 m it happens by running into it; higher needs the jump key. Hop and grab the edge, push up on straight
  arms until the hips are level with it, knee up onto it, stand.
- **Hop a wall** with the jump key: a thin wall or fence (at most 0.6 m thick) up to 2.6 m above the feet, such as
  the 2.2 m boundary wall or a compound wall. A scramble up the face, over the top, and down the far side (about
  1.7 s for the boundary wall). Running into a wall never hops it. Asked for by the user on 2026-12-18 (before that,
  walls and fences were never crossed).
- Nothing is marked up by hand: rays read the physics world in front of the player each step (`Traversal.probe`).

## What it never does

| Limit | Why | Constant |
| --- | --- | --- |
| No climbing onto anything over 1.75 m above the feet | Wall tops are too thin to stand on anyway | `CLIMB_MAX` |
| No vault over 1.2 m above the feet, except a wall hop with the jump key | Running at a tall wall stays a stop | `VAULT_MAX` |
| No wall hop over 2.6 m above the feet, or over anything thicker than 0.6 m | The shut main gate's 2.7 m barrier holds; buildings and containers are not walls | `WALL_MAX`, `WALL_DEPTH` |
| No vault (other than a wall hop) over a top more than 1.8 m above the open ground at its face, however high the player stands | No running vault over the boundary wall from a crate beside it | `VAULT_ABOVE_GROUND` |
| No climb ending more than 2.05 m above the open ground | No ladder of crates onto a roof | `CLIMB_ABOVE_GROUND` |
| No vault with a drop beyond of more than 1.6 m | Parapets, balcony rails and bridge railings | `MAX_DROP` |
| Not with a weapon out, aiming, crouched, in cover, mid-swing, in water or in a scripted view | The pose needs free hands | `Player.canTraverse` |
| People's collision posts are invisible to the probes | Nobody vaults a student | the `PROBE` collision bit |

Upper floors (feet more than 2.6 m above the open ground) go by the player's own height only, so classroom desks
upstairs can still be vaulted. `npm run test:traversal` checks all of these headless, against obstacles shaped like
the campus's own colliders.

An ordinary jump is not traversal's to limit: from 1.2 m up (a crate beside the boundary wall), the character
controller can slide the capsule's round foot up over the wall's 2.25 m edge. The test reports this as INFO.

## Tuning (constants at the top of `src/player/traversal.ts`)

| You see | Change |
| --- | --- |
| Vaults trigger too eagerly when running near low walls | `REACH_RUN` (m beyond the capsule; 0.6), `RUN_FROM` (pace that counts as running; 2.6 m/s) |
| Walking into a bench takes too long / too little to step over | `PUSH_FOR` (s of pushing; 0.22) |
| The jump key reaches ledges from too far / too close | `REACH_JUMP` (0.8 m) |
| Vaulting at an angle is too forgiving | `AIM_COS` (widest angle to the face; 50°) |
| Higher or lower ledges should be climbable | `CLIMB_MAX`, `AUTO_MAX` (without the jump key) |
| Thicker walls should vault | `VAULT_DEPTH` |
| The hips pass too high / too low over a vault | `VAULT_SINK` (m; 0.75) |
| The legs swing out too far / not enough | `VAULT_SWING` (rad; 1.2) |
| The vault's drop feels floaty / heavy | `DROP_G` (m/s²; 15) |
| The climb's push-up ends too low / too high | `PUSH_BELOW` (feet below the top at the end of the push; 0.85 m) |
| A climb is too slow / quick | The times in `begin()` (`tPush`, `tKnee`, `tOver`) |

The poses for each moment of a move are in `Traversal.pose()`: clip mix (take-off, in the air, landing crouch),
hand targets and weights, lean, side lean, sink and leg swing.

## Body language (`PlayerClips`, constants after the look-around ones in `src/character/playerModel.ts`)

| You see | Change |
| --- | --- |
| The upper body leans too much / too little picking up pace or braking | `LEAN_PER_ACCEL` (rad per m/s²), caps `LEAN_FWD`, `LEAN_BACK` |
| A sudden stop rocks too much / looks stiff | `LEAN_HZ` (spring frequency), `LEAN_DAMP` (under 1 overshoots) |
| Leaning into slopes too much / too little | `GRADE_LEAN` |
| Banking into turns too much / too little | `BANK`, `BANK_MAX` |
| Feet glide when turning on the spot | `TURN_STEP` (rad/s above which the feet step round), `TURN_PACE` |

Off by default for other games: Campus Quest sets `player.bodyLanguage = true`.

## Camera (`src/player/thirdPersonCamera.ts`)

- `addShake({ intensity, duration, frequency, decay, rotation })`: procedural shake (smooth noise, not random
  jitter). Used for hard landings (`player.onLand`), running into walls (`player.onBump`); scaled by
  `shakeScale` (Settings → Gameplay → Camera shake; 0 turns it off).
- A jump's rise is followed loosely (no bob with every hop); a long fall pulls the view back 0.45 m; a vault or
  climb frames 0.3 m wider; a full sprint adds a slight handheld drift.

## Time (`src/core/timeScale.ts`)

`timeFx.hitStop(seconds)` and `timeFx.slowMo({ seconds, scale, easeIn, easeOut })` in `src/campus/main.ts`;
the frame time is multiplied by `timeFx.step(rdt)`, so physics, animation and particles slow together. Big
moments already use it (reward sparks, knock-downs, crashes, explosions); a drop of more than 3.2 m adds a 90 ms
hit-stop. Settings → Gameplay → Slow motion turns both off.

## Effects and reactions (`src/campus/main.ts`, "the body in the world")

| Moment | Sound | Visual | People |
| --- | --- | --- | --- |
| Running on dry earth, a path, the sports ground | footsteps (as before) | dust kicked back from each stride | |
| Skidding to a stop from a run | shoe scuff | dust thrown forward | |
| Jump | cloth and a push-off scuff | | |
| Vault / climb | cloth, hand slap, a shoe scrape on the face (climb), breath (high climb), landing steps | a breath of dust from the hand | heads turn within 7 m |
| Landing from more than 1.2 m | body thud | dust ring, camera shake (hit-stop past 3.2 m) | heads turn within 9 m |
| Running into a wall | thump | camera shake, plaster dust | heads turn within 6 m |
| Running into someone | thump | camera shake | they flinch, stumble and glare |

Dust needs dry ground (none in the rain), is lighter than the ground it comes off, and dims at dusk and at night.

## Checking it

- `npm run test:traversal`: what must and must not be vaulted or climbed, headless.
- `node scripts/traversal-check.mjs [low|medium|high]`: films a vault and a climb (side and behind) on test blocks
  on the sports ground, a real campus vault, a sprint stop and a drop, as contact sheets in `test-results/`.
  `TRACE=1` prints the hands' distance to their targets and where the head, feet and hands are each frame;
  `KEEP=1` keeps the single frames.
