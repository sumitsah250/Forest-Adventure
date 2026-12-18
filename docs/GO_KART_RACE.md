# The WRC Go-Kart Grand Prix: how it works and what to tune

A two-lap race for the player and five rivals in buggies (Kalki's model, each in its own paint, the racers
themselves at the wheel) round the edge of the campus, about a kilometre a lap. From the start line on the main
road by the IOE fountain it goes down the main road past the RIC and the DoECE, down the bank into the WRC Ground
on a plywood ramp, through an S across the ground (a tabletop on the far side, a kicker in front of the Parapet
stands), out of the ground's east end onto the ring road, past the courts and the auditorium to the Girls Hostel,
up the east side and back along the road to the fountain and the line. The ring road's stunt humps are on the
way: six jumps a lap.

## Where to find it

- **The registration desk:** the Automobile Club's red canopy beside the start line on the main road by the fountain,
  with a marshal behind the table (he calls out as you come up). Walk up (or stop Kalki beside it) and press **E**:
  the sign-up card shows the route, the field, the prizes and your best time and wins; **Start the race (E)** puts
  you on the grid, **Not now (Esc)** leaves it. The desk is the only thing there between races (the gantry, the grid,
  the ramps and the rest go up when a race starts and come down after it); it is on the compass and the map
  ("Go-Kart Grand Prix"). **Pause → Go-Kart Grand Prix** opens the same card from anywhere in free roam.
- **Story 2:** the Sunrise Fest ending. After the Campus Chief, Asha radios that the Automobile Club kept you a
  kart; sign up at the desk and the race starts. Any finish moves the story on (a better place pays more); quitting
  sends you back to the desk.
- **Pause → Quit the race** gives up a race.
- **After the finish:** a short orbit, then a replay of the race's best moments (about 6 s: your two best of a big
  jump, a ram or a wipeout, an overtake or the start, then your finish; E skips it), then the results with your lap
  times (best lap marked). In free roam the card offers **Race again (R)**.

Kalki is put away while a race is on (you race a copy of it in your paint, with your garage upgrades; the rivals
get the same machine). When the race ends Kalki is where your buggy stopped, and you are standing beside it.

## Controls in the buggy

W / S throttle and brake, A / D steer, **Shift** boost (the meter under the speed; it refills slowly),
**Space + steer** to drift (let go for a mini-turbo, as in Kalki), **H** horn, **C** switches the camera,
**Hold R** puts you back on the line. In the air, steering turns the buggy a little (air control).

The dashboard (Kalki's too): the speed and gear, the revs across the top (red at the redline), the brake pedal
on the left and the throttle on the right. The minimap shows the course (a yellow band) and every rival as a dot in
its colour; the race panel shows your last lap's time.

## What happens

- **Laps:** an air horn and a roar from the crowd at the line each lap; FINAL LAP on the last.
- **Jumps:** flying the tabletop or the kicker (every time) or a hump (now and then, on a good launch) cuts to a
  slow-motion close-up from beside the jump, or from ahead of the landing, wherever the view is clear.
- **Crashes:** a hard knock against anything spins a buggy out. Between two buggies it depends on how fast they
  close on each other: a scrape throws sparks, a nudge pushes, a ram (over about 3 m/s) spins the one hit, and a
  hard one into its side (a T-bone) also pops it up and rolls it over. Bits of bodywork fly in both buggies'
  colours, the one hit smokes for a few seconds, and the rammed rival shouts about it. In a big one involving the
  player the game slows for a moment and the screen jolts ("RAMMED!", "T-BONED!", "TAKEDOWN!").
- **Crowds** stand at the start line, on the bank, on the Parapet stands, on the far side of the ground, by the
  courts, outside the Girls Hostel, on the back road and by the fountain; they cheer (fists up, bouncing) as the
  buggies go by.
- Rivals held up behind the player honk.

## Files

| File | What it holds |
| --- | --- |
| `src/campus/raceKart.ts` | The race buggy (`GoKart`): Kalki's model in a racer's paint, boost, air control, spin-out, rams (`hit`), drift, the rival in the seat |
| `src/campus/kart.ts` | Kalki, and `buildKalkiCopy` (another buggy from its model, with its own materials and a number on the hood) |
| `src/campus/raceTrack.ts` | The route (`MAIN_ROAD`, `INTO_GROUND`, `ACROSS_GROUND`, `RING_ROAD`, `BACK_ROAD`), the racing line and its speeds (`RaceRoute`), the crowds' spots (`CROWDS`, `STANDS`), and the course put up per race (`RaceCourse`: gantry, grid, ramps, drop-in ramp, tyre walls, arrow boards, closed side roads, crowd barriers, cones) |
| `src/campus/race.ts` | The race: grid, intro sweep, lights, laps and places, the rivals' driving, rams, resets, jump close-ups, finish orbit, crowds, HUD, results |
| `src/campus/raceFx.ts` | Crash bits and smoke |
| `src/campus/raceDesk.ts` | The registration desk (canopy, table, trophy, banner, marshal); the sign-up card is `raceSignup` in race.ts |
| `src/campus/main.ts` | `startRace` (Kalki stowed and brought back, rewards), the `race` mode in the loop, prompt, pause menu, map marker, the dashboard |
| `src/campus/missions.ts` | The `race` mission step |
| `src/character/person.ts` | `cheer()` for the crowds |
| `src/audio/audio.ts` | `airHorn`, `horn`, `crash`; the music bus the score plays on |
| `src/campus/raceMusic.ts` | The race score and the crowd's murmur (`RaceMusic`, fed by `Race.mood()` every frame): see "The race's music" below |
| `scripts/race-test.mjs` | `npm run test:race`: a whole race on autopilot, then the ending's race step |
| `scripts/race-audio-check.mjs` | One race on autopilot with the sound recorded: the score's loudness in each part of the race, and `test-results/race-score.wav` and `race-mix.wav` to listen to |

The tyres, the concrete barriers and the oil drums are the Poly Haven models (`old_tyre`, `concrete_road_barrier`,
`Barrel_01`, built by `scripts/build-props.mjs`); without them the course falls back to drawn stand-ins.

## The race's music

A moody, driving electronic score in D minor at 124 BPM, synthesised as it plays (`src/campus/raceMusic.ts`;
nothing downloaded), on the game's audio context so it pauses with the game, at the Music setting's level.

| Part of the race | What plays |
| --- | --- |
| Grid (the intro sweep) | A low pad and a heartbeat pulse |
| Countdown | Hats ticking in, a riser timed to peak on the green light; an impact (kick, crash, sub drop) on GO |
| Racing | Four-on-the-floor kick, a galloping bass that ducks under it, snare, sixteenth hats, the pad; the bass and pad open up with the player's speed and more with boost; an arpeggio when the player is in the top two or boosting |
| Final lap | A snare roll into it, a darker progression (Dm, Bb, Gm, A) with a lead line, crashes |
| Finish | A stinger: a major chord for a win, a minor one with a falling sub otherwise; then a slow outro under the replay and results |
| Jump close-ups, big crashes (the race's slow motion) and spinning out | The whole score sinks under a low-pass |

Under it, the crowd: a murmur of voices from the nearest group of spectators (louder as the player nears them),
cheers rising out of it, a wave of them at the finish; the roar as the player passes each group stays on top. It is
on the ambience bus.

| You hear | Change (raceMusic.ts) |
| --- | --- |
| The score too loud / quiet against the engines | `level` (0.55; the Music setting scales it too) |
| Too fast / slow | `BPM` |
| Different harmony | `C` (chords) and `PROG` (one chord a bar, per part of the race) |
| A layer too loud / missing in some part of the race | `MIX` (per part, 0..1 each layer) |
| The speed doesn't open the sound up enough | The `bassFilter` and `padFilter` targets in `update()` |
| The crowd too loud / too busy | The crowd `level` and `cheerIn` intervals in `crowdUpdate()` |

## Tuning

| You see | Change |
| --- | --- |
| Buggies too slow / too fast | `kartSpec()` in kart.ts (Kalki's: the race uses the player's upgrades for everyone) |
| Boost too strong / runs out too soon | `BOOST_TORQUE`, `BOOST_TOP`, `BOOST_REFILL` in raceKart.ts; its length `boostCapacity()` in kart.ts |
| Steering in the air too strong / too weak | `AIR_YAW` (rad/s), `AIR_RESPONSE`; the pull back to level `AIR_LEVEL` |
| Crashes against things too easy / too hard | `CRASH_DV` (m/s of speed lost within `CRASH_WINDOW` steps); spin length `SPIN_MIN`/`SPIN_MAX`, yaw kick `SPIN_KICK` |
| Rams too violent / too tame | `RAM_FROM`/`RAM_FULL` in race.ts (closing speeds, m/s); in raceKart.ts the shove `SHOVE`, the pop `POP` (from `POP_FROM`) and the roll `ROLL` (from `ROLL_FROM`) of a T-bone |
| Rivals too fast / too slow | `skill` per rival in `CLUB_RIVALS` (race.ts; 0.91–0.97 of the line's speed); corner speeds `A_LAT`, braking `A_BRAKE` in raceTrack.ts |
| Rivals run away / never get away | `catchUp()` in race.ts (rivals 60 m ahead of the player drive at 92 %, 60 m behind at 106 %) |
| Rivals bunch and bump down the bank | `V_DROP` (raceTrack.ts), the following gap in `drive()` (race.ts) |
| Race too long / too short | `LAPS` in race.ts (about 78 s a lap) |
| The ground's jumps too big / too small | `RAMPS` in raceTrack.ts: each ramp's `profile` (distance, height); the humps are ramps.ts's |
| Close-ups too slow / too often | `JUMP_SLOW`, `JUMP_HOLD`, `JUMP_COOL`, and for the humps `HUMP_COOL` |
| The replay too long / short, or picking the wrong moments | `CLIP_T` (s each, three clips), `FINISH_HOLD`; the moments and their scores where race.ts calls `moment()` (jumps in `landed`, rams in `contact`, wipeouts in `crashed`, overtakes in `updateHud`, the finish in `playerFinished`); cameras in `startClip` |
| Too few / too many spectators, or the race costs too much frame time | `CROWDS` and `STANDS` in raceTrack.ts; `FAN_DRAW`, `FAN_THINK` in race.ts |
| Course layout | the route arrays in raceTrack.ts (mapped road points; `densify` keeps the line on the roads); the ground's S in its own frame `uv(u, v)` (u along the ground, v across it from the Parapet). The way down the bank passes between two poles at (-88.5, -4.5) and (-81.5, -5.5) |
| A side road open / closed | `CLOSURES` in raceTrack.ts |

## How the rivals drive

Each rival follows the racing line: the centre line moved toward the inside of each bend (`ideal`), plus a lane of
its own that wanders a little and moves over to pass a slower buggy (or waits behind it when there is no room,
honking if it is the player). Lined up for a ramp, a hump or the drop-in ramp (`lock`), it keeps to the middle and
goes single file. It aims at a point ahead on its line (further ahead the faster it goes) and drives at the speed
the line allows there (`vmax`: what the grip allows in each bend, with braking for the bends ahead) times its
skill, keeping a gap to the buggy ahead that grows with its speed and with how fast it is closing; it boosts down
long straights. A buggy stuck against something backs out; one upside down, stuck three times, far off the line
or going nowhere is put back on the line a few metres back, passing through the others for two seconds.
