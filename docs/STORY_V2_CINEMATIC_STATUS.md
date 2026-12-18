# Story 2 cinematic overhaul: where the work stands

Saved 2026-12-17, ~19:30, when the user paused the session ("when credits renew I will say continue"). Read this first when continuing. The plan is [STORY_V2_CINEMATIC_PLAN.md](STORY_V2_CINEMATIC_PLAN.md); the decisions are [DECISIONS.md](DECISIONS.md) 107-110; the canon note is [STORY_V2.md](STORY_V2.md) §10.

Nothing is committed: all of it is uncommitted work on branch `player-mocap`, mixed in with earlier uncommitted work. Don't commit unless the user asks.

## What the user asked for
- **The first brief:** GTA / RDR2 / Uncharted-style storytelling for **Story 2 only**:
  - indoor briefings and multi-character scenes
  - a film-like camera
  - mission title cards and outro scenes
  - no auto-loading the next mission.
- **The second brief:** build the mission interiors that are missing, from reusable templates (planning office, investigation room, computer lab, mechanical workshop, staff room, private office), with doors, and make them functional.
- **Settings:** the user said "yes, all recommended settings" and "use ElevenLabs for new dialogue". That means:
  - the prologue at the Administration Block
  - new lines recorded
  - Bhurtyal sir in the GIS Lab
  - next missions start from a marker.

## What is built (all type-checks: `npx tsc --noEmit -p .`; `npm run check:story` passes for stories 2 and 3)

| Piece | Files |
|---|---|
| Scene player: staging on marks, actors directed, automatic camera (wide / over-the-shoulder / close / two-shot / insert, 180° rule, walls and people never block a shot), lines timed to the recordings, tap for next line, hold to skip, planning-beat menu, blend back to gameplay | `src/campus/scenes.ts`, `src/campus/sceneUi.ts`, CSS at the end of `src/campus/campus.css` |
| Scene data: 26 scenes, 13 story rooms (`ROOMS`, each with a `near` [x, z] to tell same-named rooms apart) | `src/campus/story/v2/scenes.ts`; words in `src/campus/story/v2/text.ts` (`sc` section, M1 location now EXAM SECTION) |
| Missions rewritten around the scenes (`scene` and `title` steps); gameplay steps unchanged | `src/campus/story/v2/missions.ts` |
| Types: room places (`{ building, room, mark, near }`), `scene` / `title` steps, `SceneDef`, `StoryRoom` | `src/campus/story/types.ts`, exports in `src/campus/story.ts` (`SCENES`, `STORY_ROOMS`) |
| Room templates: planning, investigation, techLab, controlRoom, staffRoom, privateOffice, mechWorkshop, plus bay dressings cafeSet, libraryDesk, examSet, storeBay, auditoriumSet | `src/campus/interiors/sets.ts`, registered in `interiors/furnish.ts` |
| Story pictures drawn from the map data (campus map, the plan, the ring road, evidence board with portraits, whiteboards, drawings, screens, the register) | `src/campus/interiors/storyTex.ts` |
| Interior builder: `setRoomSets`, marks kept across streaming (`MARKS`), posters, swinging door leaves with sounds, queries `room` / `inRoom` / `marks` / `ensureBuilding` (all take `near`), a guard for unknown materials | `src/campus/interior.ts`; `Kit.mark` / `Kit.poster` in `interiors/kit.ts`; `Frame.stage` / `poster`, `Obj.poster` / `stage`, and exported helpers in `interiors/study.ts` |
| Acting: `Person.direct()` (look, face, gestures point / crossed / hips / type / hold / phone / think / open, talking beats), `seated`, `directed` | `src/character/person.ts` |
| Mission runner: scene and title steps, cast staged ahead (`prestage`), walk-in trigger, room places, `actor` / `stageNpc` / `walkNpc` / `homeNpc` / `postHandles`; seated and directed people are skipped by the floor fix | `src/campus/missions.ts` |
| main.ts: the scene host (voices, subtitles, lights, events, clues, board, look-closer glance), `missionTitle`, "Mission passed" banner (story 2), no teleport when a mission opens with a scene, room lamps on during indoor scenes, doors' openers and sounds, input lock, music duck, `__campus.scenes` | `src/campus/main.ts` |
| One practical light: scenes borrow the explosions' point light (`explosions.held`) | `src/campus/explosions.ts` |
| Voices: `say()` with timing, `level()` for talking beats, loudness match at load (`speechGain`, `LEVEL_DB = -23` placeholder) | `src/campus/voiceClips.ts` |
| ElevenLabs: 11 new lines recorded (578 credits; free tier, about 9,000 left), saved as `public/assets/audio/voices/v2/<who>/<key>.mp3`, manifest rebuilt: **189 / 189 lines recorded** | `scripts/voice-lines.mjs` now reads scenes |
| Tools | `scripts/interior-inventory.mjs` (every walk-in room), `scripts/scene-check.mjs` (plays and photographs scenes, rooms), `scripts/voice-level.mjs` (voice loudness), `scripts/campus-test.mjs` (now enters and skips scenes) |

## Verified in the game (headless, `scripts/scene-check.mjs`)
- **Every scene has started at least once.** The last run that tried them all, in batches, started every scene except `m5-office` and `m5-store`. Those two failed because of a harness slip (a card from the previous mission was still open), and the harness has been fixed since.
- **Looked right:**
  - Dhungana sir's workshop scene and its ring-road map insert
  - Sumit in the control room (his close-up, a two-shot, the "Look closer" hotspot)
  - Krishna Dai's cafeteria and the chiya insert
  - the evidence board with portraits
  - the library desk, its slip inserts and captions
  - the GIS Lab screen
  - the M10 planning menu and its captions
  - Mama's name card in M9.
- **Rooms photographed:** the MITRA Lab, the Meeting Room, the Civil HoD office and the Cafeteria are furnished as designed.

## Fixed after those runs (not yet re-photographed; batch "e" was running at the pause)
1. Two "Boys Hostel / Common Room" rooms existed. Rooms now carry `near`, and Mama's room is the big one at [-28.6, 157.3].
2. `door:in` is now always placed on the room's clear floor (the M10 meeting room and the cafeteria didn't start before).
3. Narrow computer labs get one column of desks, so Asha's seat in M9 exists.
4. Cameras check people's heads and chests against their line of sight.
5. Board, screen and map inserts are framed from further back.
6. The cafeteria lamp is higher, the torch is weaker, and there's no torch outdoors (Asha was blown out white).
7. A scene builds its room's furniture before the first shot (`ensureRoom`).
8. Room lamps are on during indoor scenes when the campus has power.
9. The harness now sets story progress per mission (it had the whole campus in the M1 blackout, which made M9-M10 look black) and closes open cards.

Batch "e" finished after the pause (exit 0). **All 8 scenes started and ran to the end**: m1-volunteer, m3-screens, m4-board, m5-office and m5-store (both now start), m9-common, m10-plan and end-stage. Its 30 screenshots are in `test-results/scenes/` and have **not been looked at yet**. The `.gpu-lock` was released.

## Progress after "continue" (2026-12-17, 21:00 onward)
- **All 26 scenes play to the end** in the scene check (batches f, g, h), with their rooms furnished and lit. Fixed on the way:
  - **Camera fallbacks:** a close-up with no listener tries a ring of angles, a wide shot settles for the most faces it can see, and a safe over-the-player shot is the last resort. Before this, the prologue never showed Sumit.
  - **Exam Section:** the cabinet beside the console was removed; it blocked the shots.
  - **Harness:**
    - it abandons the previous mission between scenes (`missions.epoch`)
    - it closes cards with `ui.close()` and clears `missions.busy`
    - it sets story progress per mission.
- **Voice loudness:** measured with `scripts/voice-level.mjs`. The cut takes have a median of −16.5 dBFS; the 11 new single takes run from +8.6 to −10.3 dB off it. `voiceClips.ts`: `LEVEL_DB -16.5`, `LEVEL_SKIP 3`, `LEVEL_MAX 10`.
- **`npm run test:voices` passes:** 189 / 189 recordings decode, and every path plays its recording. The check now counts against `voice-lines.mjs`; it had a hard-coded 180.
- **`npm run test:smoke` passes:** all 11 missions and 8 interludes, no console errors.
- **Running at the time of writing:** the full story 2 playthrough, `node scripts/campus-test.mjs play low 2` → `test-results/playthrough-2.txt`.
- **Peer session** "ElevenLabs account switching" is editing `src/character/playerModel.ts`, `src/player/player.ts`, `docs/PLAYER_ANIMATION.md` and `scripts/armed-check.mjs` (a weapon-handling fix). Don't touch those.

## The voice brief (2026-12-17 evening, DECISIONS.md 111)
The user's new brief: make the ElevenLabs voices sound natural, but test before re-recording anything. Done so far:
- **Voice test:** the "new" and "old" scenes are recorded and play in the game (`?voicetest=new` / `old`).
- **Spend:** 989 credits; about 7,970 left this month.
- **Playback:** the improvements in DECISIONS 111 are in `voiceClips.ts` (`LEVEL_MAX` 13) and `scenes.ts` (gaps, overlap, preload, subtitle sync).

The user said yes to a rewrite, then (2026-12-18) "fill the acent , sentence not only the character": rewrite every speaker's lines, not only the five's, and put the light Indian accent into each line's direction.

**Rewrite written, waiting for the user's approval (2026-12-18).** Nothing is applied to the game and nothing is recorded yet.
- **For the user to read:** `docs/STORY_V2_DIALOGUE_REWRITE.md`, all 189 lines grouped by mission. Rebuild it with `node scripts/dialogue-rewrite.mjs --review`.
- **The data:** `scripts/dialogue-rewrite.json`, one row per line with `old`, `text` (new subtitle), `direct` (v4 tags), `rec` and `batch`. Edit this file for the user's changes, then run `--review` again.
- **What was rewritten:** 144 lines get new wording, and 19 more keep their words with a new delivery.
- **Kept as they are:**
  - MITRA's public announcements
  - the 5 clue cards nobody says aloud (c1, c2, c9, c10, c13)
  - the 7 Story 1 shard riddles
- **Accent:** `scripts/voice-lines.mjs` puts `[light Indian accent]` before every person's directed line; MITRA has none. Turbo lines never get tags, because turbo would read the tag aloud. Directions also get the SPELL fixes now (MITRA becomes Mitra, WRC becomes W.R.C.).
- **Cost:** tags are billed, so 989 credits paid for 989 characters with tags in the test.
  - Batch 1 (the five plus MITRA in missions, scenes and cutscenes): 76 lines, 7,240 credits.
  - Batch 2 (staff, mini-game lines, Asha's handovers, Krishna's long wait, MITRA's searchlight lines): 87 lines, 7,370 credits.
  - Balance: 7,972 credits, renewing 2027-01-16. Batch 1 now, batch 2 after the renewal.
- **Proposed first, if the user agrees:** an accent A/B of about 370 credits.
  - Krishna's k1 and k2 are batch-1 lines anyway.
  - Plus one Asha and one Mama test line, recorded with the accent and compared with their takes that have none.
- **The user approved the rewrite as written (2026-12-18, "ok do that").** The accent A/B is recorded: 380 credits, so 7,592 are left.
  - The four pairs are in `test-results/accent-test/` (`…-WITH-accent.mp3` and `…-without.mp3`).
  - **Waiting on the user's verdict** before batch 1.
  - The two Krishna WITH takes are exactly batch 1's prompts for `T.sc.krishnaChiya` and `T.m4.krishna1[0]`. After `--apply --batch 1`, copy them to `krishna/1ce77910.mp3` and `krishna/960d5be5.mp3` instead of recording them again. That leaves 74 lines, about 7,023 credits.
  - If the user rejects the tag, set `ACCENT` in voice-lines.mjs to `{}`. That brings batch 1 to about 5,900 credits.
- **The user liked the accent ("yes it works", 2026-12-18).** Batch 1 is applied: text.ts and voice-direct.json are written, and the old takes are in `.voice-replaced/`.
  - The two Krishna accent takes were copied in.
  - **Batch 1 is fully recorded (2026-12-18):** all 74 lines, flow `uTKLuwZS7BvTMYLZy887`.
    - The free plan's per-minute limit refused the last 4 in the first run (about 18 calls at once trips it). They were recorded in a second run for 322 credits.
    - **569 credits are left** until the 2027-01-16 renewal.
  - The manifest has 199 of 199 lines recorded, and `--pending` is empty.
    - `--manifest` lists 71 takes of lines that no longer exist. These are the old wordings' recordings, kept as the only copy of them. Delete them only if the user agrees.
  - `npm run test:voices` passes.
    - Its Asha radio-call sample line in `scripts/voice-check.mjs` was updated to the rewritten wording.
  - `voice-level.mjs`: the v4 takes sit 2 to 12.5 dB under the median (Sumit's quietest is -29.9 dBFS).
    - voiceClips.ts speechGain brings each to -16.5 dBFS (up to 13 dB), and its -2 dBFS limiter stops clipping. No change is needed.
- **Batch 2 is applied and fully recorded (2026-12-18, the user said "start batch 2").**
  - Recorded in a second ElevenLabs workspace (`9759b300…`; batch 1 used `28a1553f…`). Flow `2gUCZrgQEMODdrNTcgYt`, 87 lines on eleven_v4, one take each, sent in groups of 10 about a minute apart: none were refused.
    - That workspace then showed 6,406 of 10,000 used.
  - Every prompt matched its line, checked by the scratchpad's `fetch2.mjs`.
    - `tags.mjs` found no tag read aloud. Long tag slots are sighs, laughs and pauses.
    - `tagenergy.mjs` measured the loudness inside the 4 long delivery-tag windows. 3 are quiet (pauses).
    - MITRA's `[pleading]` in `mitra/357f95fb` ("Searchlight on you. Please do not make it worse.") is 63% at speech level. It is probably a drawn-out "Please" (that word is timed at 0.08 s), but it is unconfirmed: the independent transcription was refused by the free plan's busy limit. **Listen to it.**
  - `--apply --batch 2` wrote text.ts and interludes.ts, and moved 12 MITRA takes to `.voice-replaced/` (17 MITRA takes are there in all).
  - The manifest has 199 of 199 lines recorded, and `--pending` is empty. `--manifest` lists 146 recordings of old wordings: keep them until the user agrees to delete them.
  - Checks: `check:story` (Story 2 and Story 3), `npx tsc`, and `npm run test:voices` all pass.
    - Two of the voice test's sample lines, Krishna's and the Chief's, were updated to the new wording.
  - **Loudness problem:** three Khanal lines (`0b78130f`, `7206a3be`, `7a5f790c`) are at -36 to -39 dBFS. speechGain's 13 dB ceiling leaves them about 7-9 dB under the others.
    - Two other low takes are fine: `mitra/5361a358` is `[whispers]`, and `raju/cccaba43` is only 1.4 dB short.
    - The fix (raise `LEVEL_MAX` to about 23 dB, or re-record about 320 credits) **waits on the user's choice**.
- **Applying a batch:** `node scripts/dialogue-rewrite.mjs --apply --batch 1` (`--dry` first).
  - It writes text.ts and interludes.ts, and the directions to `scripts/voice-direct.json`.
  - It moves any take of a line about to be recorded again to `.voice-replaced/`. Recordings are not in git.
  - Then run `node scripts/voice-lines.mjs --pending`: generate each line on eleven_v4, one take, saved to `<who>/<key>.mp3`.
  - Then `--manifest`, `npm run test:voices`, `npm run check:story` and `npx tsc`.
  - Apply a batch only when it is about to be recorded: until then, a changed line plays in the browser voice.

**Full playthrough:** `campus-test.mjs play low 2` played missions 1-10 and the ending's scene through the real UI. It stops at the ending's go-kart race, which it has never driven (`test:race` covers the race). Its autopilot can wedge on a kerb in M2's ring drive; the harness now places Kalki at the ring then.

## Play-test fixes (2026-12-18, the user playing locally)

- **Trapped after the prologue.** The Administration Block's "Entrance Hall" is a thin strip, 12.8 × 1.3 m. The lobby furnisher put 0.8 m benches and sofas on both side walls, which boxed the Exam Section's door in between two benches.
  - Fix: `lobby` in `interiors/study.ts` seats both side walls only from 2.8 m across, one from 2.0 m, and none below that.
  - Check: a real walk-out (W held, steered) from the Exam Section through the hall and out of the front door. The script is the scratchpad's `walkout.mjs`.
- **Main gate.** The leaf on the far side from the guard room swung into campus onto the footpath. It now swings out toward Lamachaur Marg; the guard-room leaf still swings in. This was the user's choice. The code is `mainGate` in `gateArea.ts`.
- **Wall hop** (the user asked to jump over or climb walls). With the jump key only, the player hops a thin wall: up to `WALL_MAX` 2.6 m high and `WALL_DEPTH` 0.6 m thick.
  - That covers the 2.2 m boundary wall, compound walls and fences: a scramble up, over, and down the far side.
  - The shut gate's 2.7 m barrier still stops you. Running into a wall never hops it.
  - `traversal.ts`, `docs/TRAVERSAL.md`; `test:traversal` now expects hops (20 of 20 pass).
- **Real items** (the user asked for real Poly Haven sandbags, and real items in the other missions where they exist).
  - Poly Haven has no sandbag. The `sandbag` prop (`propModels.ts`, a derived prop) is the cement bag's own mesh with a woven polypropylene canvas texture in place of its "CEMENT" print. It is used in M5's four pick-up piles and the Store pile Jay sits on (`storeBay`).
  - M3's "Spare fuse" was the green jerrycan. It is now a `fuse` item: a ceramic HRC fuse with brass caps, procedural, since Poly Haven has no fuse.
  - M10's core modules (and the MITRA reboot) were a glowing cube. They now use Poly Haven's `circuit_board`, glowing faintly from its own print.
  - Already real: books, breakers, the torch, Kalki's fuel.
  - No Poly Haven match, so kept as they were: the relay, the panels, the evidence bags, the pen-drive cap, and the dumpy level and GNSS tripod.
- Checks: `npx tsc`, `check:story` for stories 2 and 3, `test:smoke` and `test:traversal` all pass. `scene-check m5-store` runs.
- **Real drones.** No CC0 drone exists anywhere, so the user approved two CC-BY 3.0 models from Poly Pizza. They are credited in CREDITS.md and on the in-game Credits screen.
  - "Drone" by Silly Fear, a white camera drone: MITRA's searchlight patrols, the pursuer, and the cutscene drones.
  - "Drone" by NateGazzard, a black racing quad: M8's courier.
  - `droneModels.ts` loads both with the props, merges the still parts per material, and spins the four rotors about their hubs. `actors.ts` Drone keeps the searchlight, the eye and the knock-out tumble.
- **Stairs** (the user: they "seem off"; use Nepali house or normal building stairs). The interior dog-leg stair (`interior.ts` stairs) is now built as an RCC stair.
  - Each flight sits on a sloping waist slab with a white plastered soffit, and the steps sit on the slab.
  - A 16 cm well parts the flights, with mild-steel balusters, a wooden handrail and a collider. Railings also go round the opening on each upper floor.
  - Removed: the saw-toothed floating step blocks, the full-height wall down the middle, and the solid rail panels.
  - `Batch.box` gained a `pitch` for the slab and the handrail.
  - Walked up for real in Civil, a staff quarters house and the RIC (the scratchpad's `stairwalk.mjs`).
- **The houses round the main gate are walk-in** (the user: interiors "based on the gates").
  - `program.ts` adds 'house' and 'shophouse'. The grey block is a three-storey home; the red-and-green house has two shops on the ground floor and the home upstairs.
  - `world.ts` now lets a building outside the wall be walk-in when it is overridden on.
  - The blue-grey house stays solid: its mapped footprint is a 27 m² sliver, too small for rooms and a stair.


## Next steps, in order
1. **Look at batch "e"'s screenshots** (`test-results/scenes/`; every scene in it started):
   - Does Sumit show at the exam console in the prologue?
   - Are the M9 and M10 rooms lit and furnished?
   - Do M5's scenes start?
   - Is the board insert wide enough?

   Fix what is off, then run the whole set in batches (about 9 scenes a batch, `low` quality, one at a time, under `.gpu-lock`):
   `node scripts/scene-check.mjs <ids> low`
2. **Voice loudness:** run `node scripts/voice-level.mjs asha/08202768 mitra/c314fd93 sumit/28c64153 krishna/34fff3f8 asha/bcba61c7 asha/bbde961d asha/c31ae2fb bahadur/cde962d3 asha/3343ceee asha/22a13346 bahadur/9a1c5022`. Set `LEVEL_DB` in `voiceClips.ts` to the median of the old recordings, so they change by under 1 dB and the new lines are matched to them.
3. `npm run test:voices` (every recording loads and plays).
4. `npm run test:smoke` (opens every story 2 mission; fails on any console error).
5. **Full story 2 playthrough:** `node scripts/campus-test.mjs play low 2`, about 12 minutes. It now walks into scene rooms and skips scenes. Watch for a step it gets stuck on.
6. **Regressions for the other stories:** `npm run test:campaign` (story 3), and check story 1 starts.
7. **Look at seated typing poses:** Sumit at the control desk (m2-sumit, m3-plan) and Asha at the computer (m9-lab). An arm looked stretched sideways in one early frame. `ARMS.type` and `seatedHands` are in `person.ts`.
8. **Still unverified on screen:**
   - door leaves swinging
   - the prologue's Sumit glimpse
   - Jay running after `m5-parapet`
   - the "Mission passed" banner
   - the title card after each briefing
   - walking (not teleporting) to the next briefing.
9. **Tell the user:**
   - what was built and what was tested
   - credits used: 578
   - the known limits:
     - no lip-sync (no face rig on the NPC bodies)
     - no depth of field (the renderer has no post-processing)
     - door leaves only on story rooms
     - the two orphaned old Asha recordings (`asha/648c1fa6.mp3`, `asha/d6fc0b9e.mp3`) are left in place.

## Things to remember
- **Other sessions:** two other Claude sessions were open on this repo ("ElevenLabs account switching", "hollow-creek-de"), both idle. I told them which files I was editing. Check `ListAgents` again before editing.
- **Line endings:** some files are CRLF; edit them with `$TMPDIR/edit.py`-style exact replacements that keep the file's line endings. Git's autocrlf normalises on commit.
- **No ffmpeg:** there is no full ffmpeg on this machine, so `voice-cut.mjs` cannot run. New lines go one take per line and are level-matched at load.
- **ElevenLabs:** `creative_generate_speech` charges 1 credit per character. Check `account_get_usage` first, and confirm the account with the user if it changed.
