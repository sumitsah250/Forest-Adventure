# Fist fights: how they work and what to tune

Campus Quest's fist fights, empty-handed on foot. Every move is a downloaded animation (none are keyframed for the
game): Quaternius' Universal Animation Libraries (CC0, by way of the Mesh2Motion library) and CMU motion capture,
retargeted onto the game's skeleton by `tools/retarget_player.py --lib=fight` (see `tools/README.md`). The sounds are
Freesound recordings (CC0), the flash and dust Kenney sprites (CC0). Sources and licences: `CREDITS.md`.

## Controls

| Input | Does |
| --- | --- |
| Attack (left click / F / RT) | Punch: a combo of jab, cross, hook, body shot, uppercut (starts over after a pause) |
| Attack while running (Shift) | A running kick |
| Aim (right click / LT), held | Guard up: blocks blows from the front, faces whoever you fight, slower footwork |
| Attack while guarding | A heavy blow: an uppercut or a head kick, by turns |
| Jump while guarding | Dodge the way you move (left, right, back; forward rolls) |

## What happens

- **A blow lands on its clip's impact frame.** The retarget marks, per clip, when the striking limb reaches furthest
  (`extras.hit`, `limb`) and turns the clip so that blow lands straight ahead. On that frame the game looks for who is
  there (the target, or anyone in the way: the limb's position against each body, or in line within reach), and the
  reaction, sound, flash, dust, hit-stop and camera shake happen together.
- **Reactions suit the blow** and never repeat twice running: head or body, from the left or the right (each reaction
  and its mirror), a stagger (Stumble, Dizzy) when balance runs low, a knockdown when it's gone, the blow was heavy, or
  health is out. Knockdowns: from the front they go over backwards or spin round (six falls), from behind forwards,
  an uppercut lifts them back.
- **Falls become ragdolls.** The fall clip plays until the pelvis nears the ground (`extras.land`), then the body goes
  limp in the pose it is in and keeps the speed it had (`Ragdoll.carry`), lands with a thud and dust, settles, and gets
  up with a get-up for the way it lies: on the back, the player model's GetUp or rolling over (CMU 113_08); face
  down, pushing up from the front (CMU 111_06). With eight ragdolls already down, the old drawn fall stands in.
- **People fight back** by temper: guards always, mechanics mostly, students about half the time (more after a second
  blow, less against a weapon); the rest run (the gunfire flee: sprint away, crouch, cover the head) or glare. A
  fighter keeps its guard, circles, steps in to range, throws weighted blows (jabs most), blocks or dodges what it sees
  coming (by skill), staggers, goes down, gets up and fights on, or runs once beaten. Friends nearby may join in.
- **People fight each other**: a blow that lands on someone other than its target starts their fight with whoever
  threw it. `__campus.brawl.startFight(a, b)` starts one between two people.
- **The crowd**: people within 16 m of a fight stop and watch (facing it) and cheer, clap, film it on their phone, fold
  their arms or cower on the ground; the timid nearby run. A knockdown gets fist pumps, insults, shouts for help and a
  crowd "ooh"; a crowd yelling at a street fight plays while two or more watch.
- **Nobody dies.** The player has health only for fist fights (the red bar above the HUD, while it's below full; it
  refills slowly). Emptied, the player goes down and gets up; the one who did it crows and the fight is over.
- **Story characters and anyone in a scene never fight back** or watch; they react to a blow as everyone does.
- **Melee weapons swing with downloaded swings too.** The T-scale, bat, crowbar, machete, hatchet, katana and
  sledgehammer keep their moves (combo, hit windows, lunges, sounds, the blade's sweep: `src/campus/tscale.ts`), but
  the arms follow a sword or two-handed swing clip (`SWINGS` in brawl.ts), played at the rate that brings its blow
  (where the hand, moving fast, crosses the front) to the middle of the move's hit window; a weapon quicker than 1.8x
  starts the clip partway into its wind-up. The blade is placed from the hand bone, so it follows the clip and the
  sweep finds what it hits. The jump smash and drawing / putting away stay keyframed. People struck by a weapon may
  fight back with their fists (less often than against fists) or run.

## What makes it look physical (character/impactPose.ts and friends)

- **Fists that connect.** Around a blow's impact frame the striking arm (or leg) is bent with two-bone IK so the wrist
  goes a fist's length short of the face or the middle of the chest it was thrown at (the knuckles touch), only when
  the target is about where the clip's blow lands. On the impact frame itself it is re-aimed with that frame's
  positions. People also close the gap through the wind-up (distance matching): they slide in so the target is in
  range when the blow lands. `scripts/brawl-check.mjs` prints how far each landed blow's wrist was from the surface it
  hit ("contact": about 9 cm is the knuckles touching).
- **Every hit different.** Each bone near where a blow lands (head, neck, chest, spine, shoulders, hips) is knocked
  round about the axis the blow would twist it, on a damped spring that overshoots back a little, over whatever
  reaction clip plays (`HitFlinch`): a hook snaps the head round, a body shot turns the shoulders.
- **Falls into ragdolls without somersaults.** The ragdoll keeps the falling body's travel but less than half of its
  tumble (`Ragdoll.carry`'s `spin`), and lies in the pose it settled in until the get-up, which is eased into from that
  pose over 0.45 s (`PoseBlend`) instead of snapping to the clip's first frame.
- **Footwork.** People circling in a fight step sideways and back off on the library's strafe and walk-backwards clips
  (a legs-only layer under the guard), at the pace they move.
- **Faces.** A face with shape keys (Sumit's) grimaces when hit (the `pain` mood) and frowns while fighting.
- **Sound.** Each blow starting swishes the clothes (and a breath out behind heavy ones); each landing layers the
  clothes taking it under the punch; pain grunts are picked by how hard the blow was (an "oof" for a jab, a cry for a
  kick).

## Knockouts, voices, blood, Kalki

- **The player knocked out.** Beaten in a fist fight, or within 6 m of a blast (a grenade, an RPG), the player's body
  becomes a ragdoll (thrown away from a blast, the near side harder, so it tumbles), lies knocked out (2-7.5 s: longer
  the closer the blast) while the screen darkens at the edges, blurs and greys and the ears ring, then gets up with
  the get-up that suits how the body lies (turned and placed to match it, eased out of the ragdoll's pose), and walks
  hurt for 9-14 s after (hunched, holding their side, no running; with a gun in hand, just slower). Weapons are put
  out of reach while down. Nothing kills. (`Brawl.knockOutPlayer`, main.ts `knockout` for the screen and the ring.)
- **Voices, GTA-style.** People shout as they square up, crow over a knockdown, beg or run when beaten, yelp when hit,
  get up grumbling, and the crowd eggs a fight on ("Fight! Fight! Fight!"); the player taunts after a knockdown and
  groans getting up. ElevenLabs recordings (eleven_v4): young men (Devrath), young women (Manisha), the guards
  (Krishna Upadhyay, Nepali-accented English), the player (Kabir); 51 lines in `scripts/fight-voices.json`, one take
  per voice split per line by `scripts/voice-split.mjs` on the takes' word timings into
  `public/assets/audio/voices/fight/` (WAV, 3.2 MB, loaded with the fight library). Each line shows its words in a
  bubble; a speaker never talks over themself and no more than three voices talk at once (`src/campus/fightVoices.ts`).
  To re-record or add lines: edit the JSON, generate one take per voice with the lines a blank line apart, save it as
  `art-source/voices-fight/<V>.mp3` with each line's [start, end] in `times.json`, run the split.
- **Blood and spit.** A blow to the face throws spit and sweat; a hard one (a hook, an uppercut, a head kick) draws
  blood more often the more beaten they are (the guns' blood spray: CC0 sprites from OpenGameArt).
- **Kalki takes attacks.** Rounds into its body (they already left holes), swings of the T-scale and the melee
  weapons, punches and kicks (a clang, a spark off the frame, the buggy rocked) and blasts all add to its damage: it
  smokes, and past a point the engine catches fire (the crash damage it already had); a blast also blackens the paint
  (fading over a few minutes) and throws it.

## Performance

- The fight clips (64, 1.4 MB) and sounds (54, 1.6 MB) load the first time fists come out or a weapon swings, or in an
  idle moment 25 s into play.
- Clips are shared by everyone; a clip layer (one cloned 22-bone skeleton and a mixer) is made only for a person who
  plays a clip, and costs nothing while idle.
- At most six people fight and twelve watch at once; ragdolls are capped at eight, only for people in view.
- The effects are a fixed pool of 32 sprites (a blow shows two to five for half a second).

## Files

| File | What |
| --- | --- |
| `src/campus/brawl.ts` | Moves, the player's controls, people's fight AI, blows landing, reactions, the crowd, the health bar |
| `src/campus/fightFx.ts` | Sounds (banks loaded on demand) and the flash and dust sprites |
| `src/character/clipLayer.ts` | Clip libraries (loaded on demand) and clip layers (two crossfading slots, loops, holds, waist-up masks, root motion) |
| `src/character/person.ts` | `fight` (stepping and turning for the AI), `fallWith` (a captured fall into the ragdoll), `watch`, get-ups for how they lie, `hurtT` |
| `src/character/ragdoll.ts` | `Ragdoll.points` / `carry`: a ragdoll that keeps the speed of the animation it took over from |
| `src/player/player.ts` | `overlay` (the fight layer over the gait clips), `carry` (a dodge or a fall moving the body) |
| `tools/retarget_player.py` | The fight library (`--lib=fight`), cutting moves out of takes (`cut`, `--scan`), mirroring, impact and landing times |
| `scripts/brawl-check.mjs` | Films the combo, a knockdown, a student fighting back, two students fighting, the crowd, the player going down, the T-scale's and katana's swings |

## Tuning (top of `src/campus/brawl.ts`)

| You want | Change |
| --- | --- |
| A blow quicker, slower, harder | `MOVES`: `rate`, `dmg`, `power` (power 2+ can knock down; 2.6+ often does) |
| A different combo | `COMBO` |
| People throwing other blows | `NPC_PICKS` (weights) |
| Other reactions or falls | `REACT_HEAD`, `REACT_BODY`, `FALL_FRONT`, `FALL_BEHIND`, `FALL_UPPER`; `FALL_FROM` skips a fall clip's start |
| People fight back more or less | `temper()`: `fight`, `skill`, `aggression`, `health` per kind of person |
| Bigger or smaller crowds | `crowd()`: 16 m, 12 watchers; `WATCH_LOOPS`, `WATCH_BIG` |
| More or less hit-stop and shake | `land()`: the `host.impact(stop, shake)` calls |
| A new clip | Add it to `CLIPS` in `tools/retarget_player.py` (with `lib='fight'`), run `--lib=fight`, use its name here |
| Fists reaching further or less | `reachWeight()` (when the reach comes in and out), the `near` factor (how far off the clip's own reach a target may be: 0.3 + 0.45 m), `wristFor()` (a fist's length: 9 cm) |
| Hits knocking the body round more or less | `FLINCH` (per bone), `STIFF`, `DAMP`, `MAX_TURN` in `src/character/impactPose.ts` |
| Ragdolls tumbling more or less after a fall | `rd.carry(before, dt, k, spin)` in `person.ts` `goLimpFrom` (k 0.6, spin 0.45) |

## More animations later (Mixamo)

Mixamo (Adobe), ActorCore (Reallusion) and Sketchfab need a signed-in account to download, so the game uses none of
them yet. The retarget reads Mixamo FBX already (`src='mixamo'`; the `MIXAMO` bone map, checked on the character
pack's Mixamo rigs): download clips from https://www.mixamo.com as **FBX Binary, Without Skin, 30 fps** ("In Place" off
for falls and staggers) into `art-source/animation/mixamo/`, check one with `--rig mixamo:<file>.fbx`, add entries to
`CLIPS` (`src='mixamo'`, `lib='fight'`) and use their names in brawl.ts. Mixamo's licence allows them in a game you
distribute (not the raw files on their own). Worth getting: body punches, elbows, knees, "Head Hit", "Stomach Hit",
"Kidney Hit", "Hit Reaction", "Knocked Out", "Falling Back", "Getting Up", "Body Block", "Fist Fight".
