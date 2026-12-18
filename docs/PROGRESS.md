# Progress

Building Story V2 to the plan in [BUILD_PLAN.md](BUILD_PLAN.md). Decisions are in [DECISIONS.md](DECISIONS.md).
Work is on the `story-v2` branch, one commit per phase.

## Done

### Phase 4: mission 1 complete, name entry, fest demo
- **Debug panel** (`?story=2&debug=1`, button at the bottom left): jump to any mission, all clues gold / silver / clear, minutes to spare, weather, time of day, skip cutscene, FPS and draw calls. `src/campus/debug.ts`.
- **`npm run test:smoke`**: opens every mission through the debug jump, 5 s each, fails on any console error. `scripts/smoke-test.mjs`.
- **Name and roll number** on first launch (story 2), saved, editable from the title menu ("Player: …"). The first tap starts the audio. `src/campus/screens.ts`.
- **Location card** at every mission start ("6:52 PM, RIC"), typed on, gone after 2.5 s.
- **Gate slam** at the end of M1: two iron gate leaves swing shut (they block the road while shut), the camera shakes, MITRA names the player over the campus speakers (cutscene `M1_GATE`).
- **MITRA's spotted lines**: 8 per act in `story/v2/text.ts`, never the same twice in a row, at most one every 6 s, plus an alarm stinger at most every 4 s.
- **Fest demo** (`?demo=1`): name entry, C1, M1, then the 10 best escape times. Hold the title for 3 s (or hold Delete) to clear the board. 30 s idle returns to the name screen. The demo never touches the player's save.

### Phase 5: missions 2 to 7, clues, evidence board, sunrise clock
- **Clues** (`src/campus/clues.ts`): gold or silver, a card slides in at the right, saved in the profile. c1 by tapping Sunil's lanyard in M2 ("Look closer", F key or tap), c2 by pinning Sunil's 6:55 line in the radio log (pause → Radio log → Pin). Missed clues come back silver from Asha at mission end (c1 and c2 quietly, at M9).
- **Evidence board** (`src/campus/evidence.ts`): pause → Evidence board, or automatically at the end of M4. Columns for Raju, Asha, Sunil and the hoodie, with portraits. The accuse mode (drag or tap cards onto three questions, red string, cold portrait = C7) is built and is wired into M9 in Phase 6.
- **Sunrise clock**: "N min to spare" at the top. Starts at 30; −3 per failed attempt, +1 for beating par. At 0 the M10 par times get tighter.
- **Third star** in clue missions = every clue of that mission gold.
- **M2**: Sunil's lanyard with the red pen-drive (c1).
- **M3**: 90 s puzzle timer with door-cut sparks at the Power House; C3 (power back, campus screens show your face as INTRUDER).
- **M4**: three clue objects (c4, c5, c14) fade as the rain grows (90 s); the board opens at the end. C4.
- **M5**: Bubble Level at the WRC parapet before the 36 keypad; C5 (static face); Raju runs to Table Tennis (c6).
- **M6**: three searchlight drones patrol the clue spots.
- **M7**: Bhurtyal sir at BP Park; hold E for 2.5 s to pull the relay; C6 (drones turn blue, c9).
- **Cutscenes**: C3, C4, C5, C6 with shot data.
- `node scripts/campus-test.mjs play low 2` plays story 2 from the name screen to the ending through the real UI (all 11 missions).

### Phase 6: the accusation, Before Sunrise, the ending and the share card
- **M9 accusation** on the evidence board: pick a suspect, drag or tap one card onto each of the three questions, Accuse. A wrong suspect costs 15 minutes and lights up the cards that clear them; the right one plays C7 (red string, cold portrait). The questions stay pinned at the bottom of the board on small screens.
- **M10 in four parts with checkpoints**: a failure restarts the current part ("Retry this part").
- **Sunil's motorbike**: a low-poly bike with a helmeted rider (`Motorbike` in props.ts). He opens the main gate from his phone and rides the ring road to it, never more than 60 m ahead and never caught.
- **C8** (timelapse sky, the clock spinning from 11:40 PM to 5:20 AM, rain dying away, title card), **C9** (slow motion, the bike skids and falls, MITRA shuts the gate, Bahadur Dai), **C10** (sunrise, the gate opens, 18 students walk in, credits).
- **Bahadur Dai** at the gate after C9: he takes the pen drive off Sunil and hands it over.
- **Final choice**: remember or forget. It is saved, and changes MITRA's last line and the share card.
- **Ending screen** (story 2): minutes to spare, and a **Share card** button: a 1080 × 1350 image to download, or to share on phones (Web Share).
- `check:story` reports **0 stubs**; every referenced cutscene has shot data.
- New sounds: motorbike rev, tyre skid, crowd cheer (synthesised).

### Phase 7: mini-games, interludes, the long wait, shard riddles
- **Mini-game modules** on one interface (`start`, `update`, `finish`; `src/campus/minigames/`): Signal Tuner (and jammed), Chiya Rush, Table Tennis with Raju, Bubble Level, Generator Pull-Start, Bug Hunt; Drone Hack uses the Simon puzzle. Touch (tap / drag) and keyboard on each.
- **Interludes** (`story/v2/interludes.ts`): after M1 tuner, M2 garage, M3 Chiya Rush (c13), M4 table tennis, M5 bubble level, M6 jammed tuner, M7 drone hack (scout drone: drones on the minimap next mission), M8 generator (one boost refill). Location card, lines before and after; Play / Skip once played. Pause → **Mini-games** replays any played game, plus the **daily Bug Hunt** (12 C snippets).
- **The long wait** after M9: free roam, objective and map marker for the Exam Section; walking there starts M10 with C8. Krishna Dai gives c13 at the Cafeteria if it is still missing.
- **Shard riddles**: each memory shard opens one of the old story's 7 riddles; find the place for 60 coins.
- Debug panel interlude jumps; `check:story` validates interludes and snippets and reports 0 stubs.

### Phase 8 (part): the score (2026-12-09)
- **Story 2's music** (`src/campus/storyMusic.ts`, to BUILD_PLAN.md's SOUND DIRECTION; story 2 only, stories 1 and 3 have none):
  - Synthesised, original, on the music bus (Settings → Audio → Music).
  - Title / C1: a low drone, distant thunder and MITRA's four-note motif on a bansuri-like flute.
  - Act 1 (M1-M3): a tense synth pulse at 115 BPM over a madal hand-drum loop.
  - Act 2 (M4-M7): slow storm pads at 90 BPM, plucked notes while investigating.
  - Act 3 (M8-M10): builds back up; the M10 chase is the fullest mix, MITRA's motif plays in full as the gate shuts (C9).
  - Interludes are playful; the ending is warm, with the motif in a major key and birds.
  - Layers over every act, about 1.5 s crossfades: stealth (a searching drone within 15 m), spotted (a stinger, then percussion), chase.
  - Silence: the `silence` cutscene event (after C5) leaves only the rain; the music cuts out on Sumit's "You were supposed to be simple." (C7, M9).
  - Ducking: 40 % under any line on screen and during cutscenes.
  - The sunrise clock ticks under 10 minutes to spare, with a heartbeat under 5.
- `node scripts/story2-audio-check.mjs`: records each act, the spotted stinger, the ending and the cut (WAVs in `test-results/`), and checks stories 1 and 3 stay silent.
- Shared changes (backward compatible): `Cutscenes.currentId`, `Subtitles.showing`, a music bus in `audio.ts`.

### Placement fixes and real materials (2026-12-10)
- **The cafeteria**:
  - Its shelter's roof is Poly Haven's corrugated iron (painted blue on top, bare underneath), raised to clear the CAFETERIA sign; its edge used to cut across the sign.
  - Its MITRA screen stands past the shelter's end. It had lost its `beside` offset and stood in front of the sign, with Krishna Dai under it.
  - Inside: Poly Haven tables (`wooden_table_02`), monobloc chairs, painted benches (`painted_wooden_bench`), steel water jugs (`metal_jug`) and chiya flasks (`plastic_thermos`) replace the drawn boxes.
  - A chalk menu board (Mat `menu`) and today's specials chalked on the A-frame outside.
- **Nothing hangs over a window** in any building: a Room now carries its windows (`Room.windows`, from the same window maths as the shell, `interior.ts` `windowsOf`).
  - Wall things keep off them: study.ts `Frame.spot`/`glassFree`, living.ts' hung list.
  - A room's main board (classroom chalkboard, whiteboards, projector screens, lab boards) goes between windows when one of 60 % of its width or more fits there, and over them only when none does.
  - The canteen's menu board used to hang across a window.
- **MITRA's screens** go through `world.boardSpot`: out of buildings and doorways, nothing solid in their volume, no tree crown over them, slid along their line until clear. The Administration Block's stood on its entrance steps across the doorway; it now has `beside: -5.5`.
- **Trees keep out of walk-in buildings**: no trunk inside or against a wall, and nothing below the roof reaching more than 0.3 m through a wall. Big island trees' low limbs came through A block's lobby and G Block's ceiling. Of 2200 trees, 117 are not planted and 80 are smaller; the load logs the counts.

## Left
- Phase 8: the rest of the sound direction (positional drone hum and scan pings, the temple bell, the clue sparkle loop, evidence-board pin and string sounds), MITRA's voice on/off setting, par times, strings export. (Voices, five volume sliders and performance presets exist already.)
- Phase 9: graphics, mobile, Kalki, menu (see BUILD_PLAN.md).

## How to test
- `npm run dev`, then `http://localhost:5173/campus.html?story=2`. A new browser profile (or a cleared save) shows the name screen first.
- Debug: `http://localhost:5173/campus.html?story=2&debug=1`, click DEBUG at the bottom left.
- Demo: `http://localhost:5173/campus.html?demo=1`.
- Checks: `npx tsc --noEmit`, `npm run build`, `npm run check:story`, `npm run test:smoke`.
- Whole story through the real UI: `node scripts/campus-test.mjs play low 2` (screenshots in `test-results/`).
- Phase 6 by hand: debug panel → M9, talk your way to the board; or M10 to watch C8, then drive the chase to the gate for C9. Finishing the story for the first time (M10, then the Sunrise Fest scene) shows the ending screen with the share card.

- Phase 7 by hand: debug panel → Interlude → any mini-game; or pause → Mini-games. For the long wait, jump to M9 and finish it.

## Next step
Phase 8's remaining sounds: the drones' positional hum and scanning ping (audible from 40 m, loud within 10 m), the clue sparkle loop with gold and silver chimes, and the evidence board's pin, string and verdict sounds.
