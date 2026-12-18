# Story 2 as a directed story: analysis and plan

Proposal, 2026-12-17; approved the same day with all four decisions as recommended, and built (DECISIONS.md 107-110). Where the build differs from the proposal:
- The Hostel Guard Room is a 1.3 × 1.8 m booth, so the M9 reunion is in the boys' hostel common room beside it.
- The Cafeteria, the library desk, the Exam Section, the Store and the Auditorium keep their own furniture with a staging bay inside the door (five dressings besides the six templates).
- New lines were recorded one take per line: 11 lines, 578 credits.

The inventory of every walk-in room is `node scripts/interior-inventory.mjs`; the scenes are checked by `node scripts/scene-check.mjs`.

Scope: Story 2 (Blackout at WRC) only. Stories 1 and 3 must play exactly as they do now. The plot, the 14 clues, the missions they are found in, the mechanics and the timeline all stay as [STORY_V2.md](STORY_V2.md) has them. This plan changes **where and how** the story is told.

---

## A. Story 2 today

One night at WRC, 6:52 PM to 7:00 AM. MITRA frames the player, and Sumit is the culprit. Jay and Asha are false leads. The accusation is in M9 and the climax in M10.

| # | Mission | Clock | Who briefs you, and where | Gameplay | How it ends |
|---|---|---|---|---|---|
| 1 | Lights Out | 6:52 PM | C1 flyover; MITRA and Asha on the radio; Asha in person, **outside** behind the RIC | Stealth past 3 drones, Kalki escape from a pursuer | Gate-slam cutscene; MITRA and Asha on the radio |
| 2 | Pit Stop | 7:10 PM | Dhungana sir **at the workshop door** (2 talks) | Fuel-pump timing, ring-road drive | Sumit **at the Power House door** (c1 look-closer) |
| 3 | Backup Power | 7:30 PM | Bhattarai sir **at the Power House door** (3 talks); Sumit on the radio (c2) | Fetch a fuse; breakers to 19 while a drone cuts the door (90 s) | C3, lights return; MITRA on the radio |
| 4 | The Witness | 7:50 PM | Krishna Dai **outside the cafeteria wall** | 3 clues that fade in the rain | Krishna again, outside; Asha on the radio; the board opens |
| 5 | Landslide | 8:20 PM | C4; Chhetri sir **at the Civil Dept door**; Jay **at the Store door** | Dumpy level, 4 sandbags, bubble level, 36 kPa check | Chhetri and Asha on the radio; Jay runs (c6) |
| 6 | Silent Shelves | 8:50 PM | Khanal ma'am **at the library door** (2 talks) | 3 books under searchlights, desk code 472 | Register and note as cards; Asha's confession on the radio; C5 static |
| 7 | Signal Hunt | 9:20 PM | Sumit on the radio; Bhurtyal sir **in BP Park** | Two bearings, stealth past 4 drones, pattern lock, pull the relay | C6; MITRA (c9) and Sumit on the radio |
| 8 | Runaway Drone | 10:10 PM | MITRA on the radio | Chase | Key-log card (c10); Asha on the radio |
| 9 | Who Did It? | 11:20 PM | Mama **at the Guard Room door**; Tiwari sir **at the DOECE door** (3 talks) | Register, two bug hunts, console log, accusation | C7 on the board; Sumit and MITRA on the radio |
| – | The long wait | | Free roam; Krishna's gossip (c13) | | Walk to the Exam Section |
| 10 | Before Sunrise | 5:20 AM | C8; MITRA and Asha on the radio | Firewall, 3 modules, bike chase, reboot | C9; Mama at the gate; Asha **at the RIC door**; remember or forget |
| – | Sunrise Fest | 7:00 AM | C10; Campus Chief **outside the Auditorium** | Go-kart race | MITRA on the radio |

The problems:

1. **All 17 face-to-face conversations happen outdoors**, at a building's door or in a park. The code enforces this: `resolve()` in [missions.ts](../src/campus/missions.ts) never places a person inside a building.
2. **Every conversation is one person facing the player.** The camera is the same over-the-shoulder shot each time, and the person turns to the player and stands still. No scene has two speaking characters.
3. **The main cast rarely meets you.** Asha appears in person twice (M1, M10), Sumit once (M2) and Jay once (M5). The biggest beats are radio calls: Asha's confession (M6), her return (M8) and Sumit's unmasking (M9).
4. **Missions are bolted together.** Each opens with the same two-shot flyover and a title card over the first marker. Each ends with radio lines, an orbit and a results screen, and "Next" starts the next mission at once.
5. **The 11 cutscenes are strong exterior set pieces** (the blackout, lightning, the gate slam), but none of them is a scene between characters.

## B. Characters

| id | Who | Role in the plot | In person today |
|---|---|---|---|
| player | You (name typed at the start), survivor.glb | Silent fest volunteer, framed by MITRA | always |
| asha | Asha Gurung, final-year Computer | Runs MITRA for the Exam Section and wrote "protect the exam". False lead, cleared by c10. Partner on the radio | M1, M10 |
| sumit | Sumit ("Sumit dai"), WRC alumnus | Built MITRA alone. Warm, over-explains, likeable until M9. Yellow lanyard, red pen drive. **The culprit** | M2 |
| raju | Jay (on screen; the id is still `raju`) | Batchmate, two back papers, grey hoodie, jokes when nervous. False lead, cleared by c7 | M5 |
| krishna | Krishna Dai, cafeteria | Witness (c3), gossip about the motive (c13) | M4, long wait |
| bahadur | Mama, night guard | His register (c11); catches Sumit at the gate | M9, M10 |
| mitra | Campus AI, a voice | Cold (M1-6), confused and honest (after M7), a dry ally (after M9) | never |
| dhungana, bhattarai, chhetri, khanal, bhurtyal, tiwari, chief | Real staff | One mission each, short and kind helper lines (the validator enforces this) | M2, M3, M5, M6, M7, M9, ending |

A rule I'll keep: conflict, suspicion and betrayal are carried only by the invented characters (Asha, Sumit, Jay, Mama, Krishna, MITRA). Real staff host the briefing in their own department and stay kind and brief.

## C. Rooms for the briefings

The whole campus is already walk-in. [interior.ts](../src/campus/interior.ts) builds every mapped building from its footprint, with named rooms, furniture and lights ([interiors/program.ts](../src/campus/interiors/program.ts)). Candidate rooms, using the generator's room names:

| Building | Rooms | Use in the story |
|---|---|---|
| Research and Innovation Centre (RIC) | Research Lab 1/2, Robotics Lab (workbenches), RIC Office, Conference Hall (2nd floor, table and TV) | Asha's MITRA lab: the team's base and where the evidence board hangs (M1, M4, M10 reboot) |
| Administration Block | Campus Chief's Office, Meeting Room, Exam Section (counter), Records Room | Prologue (the pass swipe), M10 planning |
| Automobile Workshop II | Workshop hall, Instructor Room | M2 |
| Power House | Power hall, Control Room | M2's meeting with Sumit, M3's briefing and outro |
| Electrical Lab | Lab hall, Lab Office | M3's fuse |
| Cafeteria | Canteen, with its own street door | M4 |
| Department of Civil Engineering | Head of Department (executive desk, two visitor chairs, sofa), Department Office, labs | M5 |
| WRC Library | Library hall, Librarian's Office, Periodicals | M6 |
| Department of Geomatics Engineering | Head of Department, GNSS Lab, GIS Lab | M7 (instead of BP Park, which reverses decision 7) |
| Hostel Guard Room | One room (guard post) | Asha's hiding place; the M9 reunion |
| Dept. of Electronics and Computer | Head of Department, Computer Lab 1/2 | M9 code review and accusation |
| WRC Auditorium | Hall with a stage | Ending ceremony |
| Table Tennis | Hall | Where Jay hides |

Caveats:
- I haven't looked at each room in the game yet. Room sizes and furniture come from the generator, so Stage 1 starts with a screenshot pass over every candidate room.
- A room's furniture is only built when the camera is within 60 m. The scene system will build it before the scene starts.
- The campus is blacked out until M3, so early scenes need practical light: a torch, an emergency lamp, a laptop's glow.

## D. What the engine can do today

**Camera**
- [cutscene.ts](../src/campus/cutscene.ts) plays shots written as data (C1-C10). It supports:
  - smooth camera paths anchored to places or characters, and a look-at that follows a character
  - zoom and slow motion
  - subtitles, sounds and scripted events (power, rain, gate, drones, shake, screens, sky, clock)
  - letterbox and hold-to-skip.
- When a cutscene ends it puts the gameplay camera back exactly. That is a cut, not a blend.
- [cinema.ts](../src/campus/cinema.ts) has title-card shots, the over-the-shoulder talk framing and the results orbit.
- `introduce()` in main.ts frames a first-meeting close-up and raycasts so the camera never goes through a wall.
- Also available: camera shake, a shared slow-motion time scale, and FOV.
- **Missing:** shot-reverse-shot between speakers, blocking (who stands where), a blend back to gameplay, and depth of field. The renderer has no post-processing at all.

**Dialogue and voice**
- [dialogue.ts](../src/campus/dialogue.ts) has cards for talk, radio, MITRA and documents, with a typewriter effect, portraits, a radio log and pin-to-board.
- There are 181 recorded lines (ElevenLabs, one voice per character). A recording is found by speaker plus exact wording; a reworded line falls back to the browser voice.
- Radio and MITRA lines play through filtered audio chains.
- **Missing:** lines that play on their own timing inside a scene. Today every line waits for a tap.

**Animation**
- People are the five NPC bodies plus Sumit's model. An IK animator poses them, with mocap clips laid over the top: Idle, Walk, Jog, Run, jumps, crouch, GetUp, hits, Throw.
- Procedural arm poses: hanging, a talking hand, hands in the lap, cheering, guarding the face.
- People can sit on a seat and glance at friends. They have head look-at, `notice()`, walking routes and `runTo`.
- **Missing:**
  - The NPC models have no facial rig (no blendshapes, no jaw bone), so there is no lip-sync or facial expression.
  - No gesture clips (pointing, shrugging, arms crossed, typing, writing).
  - No sitting on a chair at a desk.
  - No doors: rooms have open doorways.

**Audio**
- Synthesised sound effects include doorOpen and doorClose, paper, keys, click, switch, radioBeep, chirp and thunder. There is also a campus soundscape.
- Story 2 has its own score ([storyMusic.ts](../src/campus/storyMusic.ts)). It knows which cutscene is playing, ducks, holds silence and plays MITRA's motif.

## E. The redesigned campaign

**Principles**
- The same plot, clues and mechanics. Only the delivery changes.
- Each mission follows the same shape:
  1. a story intro
  2. a briefing, indoors
  3. a planning beat
  4. the title card and the objective
  5. gameplay
  6. an outro scene
  7. a lead to the next mission
- The radio stays for chatter during missions, like GTA's phone calls. It also stays for the beats the canon needs on the radio:
  - c2 must be pinnable from the radio log
  - Asha's radio dies in C5
  - Sumit is the radio partner in M7.
- Characters act. When you walk in they are already doing something. They look at whoever is speaking, react, gesture and handle props.
- The player stays silent (canon). They act physically (nod, take a document, look at a screen) and choose what to inspect during planning beats.
- Missions don't start on their own. The next briefing waits at a marker in its room, and the player gets there by walking or driving. The exception is M10, where the clock forces the pace.

### Chapter 1: The Frame (6:40-7:50 PM)

**Prologue: Volunteer Duty, 6:40 PM, Administration Block** (new, in-engine, about a minute including a short playable walk)
- C1's glide over the Annapurna range and the fest banner becomes the title sequence.
- In the Administration Block corridor, the player swipes their volunteer pass at the Exam Section reader. This is the event that frames them (canon §2, 6:40 PM).
- At the far end of the corridor a visitor with a yellow lanyard walks past, back to the camera. It is Sumit, never named: a fair-play clue for replays.
- The player has control. At 6:52 the lights die block by block, the emergency lights come on, and MITRA names the player on the speakers. Outside the doors, M1's drones are waiting.
- This moves M1's start from the RIC to the Administration Block, about 80 m from Asha's spot behind the RIC.

**M1 Lights Out**
- Asha's radio call stays.
- Her meeting moves inside. She pulls the player through the RIC's back door into her dark lab, lit by a torch.
- A drone's searchlight sweeps across the windows and both freeze. No words.
- Then her two lines. She takes Kalki's keys from a hook, they go out the back, and C2 (the tarp reveal) plays.
- Title card, then the escape, M1_GATE, and MITRA and Asha on the radio, all unchanged.

**M2 Pit Stop**
- Intro in the Automobile Workshop II hall, by a work lamp. Dhungana sir is under Kalki's bonnet as the player drives in.
- Planning beat: the ring-road map on the wall, with his "drones are closing the Power House road".
- The pump puzzle happens at the workbench. The drive is unchanged.
- Outro, inside the Power House Control Room:
  - Sumit sits at the dead control desk with a laptop open and a torch propped up.
  - He stands up, warm, and over-explains with his hands.
  - A two-shot catches the lanyard and the red pen drive. The c1 look-closer still works: tap him or press F.
  - It ends on his offer of radio channel 4 and leads straight into M3 in the same room.

**M3 Backup Power**
- Briefing in the Control Room with three people: Bhattarai sir arrives with a torch, Sumit over-explains, and Bhattarai sir kindly gives the actual plan (the fuse at the Electrical Lab).
- Sumit stays at the desk. His "6:55" line stays a radio call while the player fetches the fuse, so c2 can still be pinned.
- The breaker puzzle and the door-cut timer are unchanged.
- Outro: C3 brings the lights back, then we return to the Control Room. Every screen shows the player's face.
  - No new words. Bhattarai sir looks from the screen to the player. Sumit looks away and quietly closes his laptop, a tell.
  - MITRA: "I was told to protect the exam. From you."

### Chapter 2: The Investigation (7:50-9:20 PM)

**M4 The Witness**
- Intro inside the cafeteria, by candlelight. Krishna Dai is stacking chairs, with chiya on the stove. He pours two glasses before he speaks.
- His statement (c3). Planning beat: he points through the window toward the Auditorium and the hostels as the rain starts on the glass.
- The gameplay is unchanged.
- Outro, in Asha's RIC lab, the new base:
  - Asha is at a corkboard. She pins three photos: Jay, Sumit, and herself ("Yes, I put myself on it").
  - The camera pushes into the corkboard and the evidence board opens from it.
  - Her phone buzzes with news of the landslide (her existing line), and the M5 marker appears.

**M5 Landslide**
- C4 (lightning on the parapet) plays first.
- Briefing in the Civil Dept HoD office, with rain on the windows. Chhetri sir spreads the site drawing over his desk and points out the bank and the Tennis Court.
- Jay is found inside the Store, sitting on a sack of sandbags with his hood up, instead of standing at a door.
- Outro, at the parapet in the storm:
  - Chhetri sir thanks you in person.
  - Asha, on the player's radio speaker, asks Jay where he was at 6:55, near the server room.
  - Close-up on Jay. He drops his sandbag and runs (the `run` step, c6).
  - Asha's existing "He dropped his sandbag and ran" follows.

**M6 Silent Shelves**
- Intro inside the library, by lantern light. The catalogue terminal is dead. Khanal ma'am has the three borrowing slips. Planning beat: inspect each slip; each one shows its place on the map.
- Outro:
  - The desk drawer opens. Close-ups of the register page (c7) and of the note in "Ethics of AI" (c8) in the player's hands, then the document cards.
  - The radio crackles with Asha's confession. C5's static plays on the player's radio, then silence and a quiet look from Khanal ma'am.
  - The chapter ends with Asha gone dark.

### Chapter 3: The Turn (9:20-11:40 PM)

**M7 Signal Hunt**
- Sumit's radio call stays; he is now the partner.
- Briefing in the Geomatics GNSS Lab instead of BP Park. Bhurtyal sir has a receiver on the bench and the campus map on a monitor showing both bearing stations. He hands the player the handheld receiver.
- The gameplay is unchanged.
- Outro: C6 is the midpoint (the drones turn blue and MITRA remembers agurung). Then Sumit's "bring me the relay" on the radio, with the camera holding on the player looking at the relay.

**M8 Runaway Drone**
- MITRA's radio call, the chase and the key log (c10) are unchanged.
- Asha's radio return stays, and now ends with a marker on the Hostel Guard Room.

**M9 Who Did It?**
- Intro in the Hostel Guard Room, a reunion:
  - Asha sits wrapped in a shawl on the cot with her laptop. Mama is at his desk with the register, and a kettle is on.
  - Mama opens the register: a close-up as his finger finds the line (c11). Asha reads over the player's shoulder.
  - Asha wants to act now; Mama wants the facts checked first. This is the one scene that needs a block of new lines.
- In the DOECE Computer Lab, Tiwari sir has the server code on two monitors. The bug hunts happen at the workstations, and the console log is shown on screen (c12).
- The accusation is staged in the lab, with the board on the projector and Asha, Tiwari sir and the player in the room.
- After the right answer:
  - C7 plays (the red string).
  - The player's radio on the desk crackles and everyone turns to it.
  - Sumit's voice goes cold, and the monitors flip red as the firewall goes up.
  - MITRA's line closes the chapter at 11:40 PM.
- The long wait stays: free roam, and Krishna's gossip (c13).

### Chapter 4: Before Sunrise (5:20-7:00 AM)

**M10 Before Sunrise**
- C8 (the timelapse) plays first.
- Briefing in the Administration Block Meeting Room, next to the Exam Section (the long wait still ends by walking to the Exam Section):
  - Asha and Mama wait over a campus map, with MITRA speaking from a laptop.
  - A heist-style planning beat: the firewall at the console, the three modules, then the gate. Each target lights up on the map as it is named.
- Title card. The gameplay stays as now: four parts, each with a checkpoint.
- C9 and Mama at the gate are kept, now staged in person.
- The reboot happens in the RIC lab with Asha at the rack. The player makes the remember-or-forget choice, and MITRA's last line comes as the server lights warm up.

**Ending: Sunrise Fest**
- C10, then inside the Auditorium: the Campus Chief on stage, the crowd seated, and Asha, Jay, Mama and Krishna in the front row. The player walks up onto the stage.
- The race invitation and the race are kept.

### Lines and voices
The plan reuses the 181 recorded lines wherever the wording stays the same. Some lines are new or changed (my estimate is 40-70), mostly in the prologue, the M5 outro, the M9 Guard Room scene and the M10 planning scene. They would need one ElevenLabs batch of roughly 1,500-2,500 credits, against the free plan's 10,000 a month. I'd write them into `story/v2/text.ts` for your approval first. Until they are recorded they play in the browser voice, like any line without a recording.

## F. Technical plan

The existing architecture stays: mission and step data in `story/v2`, the `Missions` runner, `Cutscenes`, the dialogue cards, the voice clips and `Person`. No new dependencies. The new pieces:

1. **Rooms as places** ([story/types.ts](../src/campus/story/types.ts), [interior.ts](../src/campus/interior.ts), [missions.ts](../src/campus/missions.ts))
   - A new kind of place, `{ building, room, mark? }`: a named room of a walk-in building, and optionally a named spot in it.
   - `InteriorStreamer` gets `room(building, name)`, which returns the room's outline, floor height, doorway and facing. It also gets a way to build a room's furniture before a scene.
   - `resolve()` allows indoor spots for this kind only. Every other kind still keeps people outside.
2. **Marks in rooms** ([interiors/kit.ts](../src/campus/interiors/kit.ts), study.ts, work.ts, living.ts)
   - Furnishers record named marks where they put things: desk, desk chair, visitor chair, sofa, window, board or screen, bench, counter, doorway.
   - Start with the room types the briefing rooms use: chief, office, conference, maker, power, workshop, library, canteen, guard, computerLab, auditorium.
3. **Directing people** ([character/person.ts](../src/character/person.ts), [character/animator.ts](../src/character/animator.ts))
   - `direct()` covers:
     - looking at someone or something, and facing a direction
     - an arm pose: talking, pointing, arms crossed, hands on hips, typing, holding a document, radio to the ear
     - a one-off gesture
     - sitting on a chair at a mark, and walking to a mark.
   - Talking motion: head nods and hand beats driven by the loudness of the voice clip (VoiceClips gets an analyser). This is the closest to lip-sync these models allow.
   - People who are not being directed behave exactly as now.
4. **Scenes** (new `src/campus/scenes.ts` player, `src/campus/story/v2/scenes.ts` data, words in `story/v2/text.ts`)
   - A scene has a room, its cast with starting marks and activities, practical lights, ambience, and a list of beats. Beat types: line, move, look, gesture, prop, close-up insert, inspect, event (the existing cutscene events), wait.
   - **Automatic camera.** For each line it picks a framing:
     - close-up, over-the-shoulder or two-shot for lines
     - a wide establishing shot at the start, and whenever someone moves.
   - The camera keeps the 180° line, avoids repeating an angle and raycasts to stay out of walls (the method `introduce()` already uses). Any beat can name its own shot instead.
   - Lines play on their own timing (the recording's length, or reading time) with subtitles. A tap advances; holding skips the scene with all its events still applied, as cutscenes do now.
   - **Interactive beats:**
     - A scene starts when the player walks through the doorway; the characters were already busy.
     - Inspect hotspots during planning beats open a close-up and can find a clue. c1's tap moves onto this.
     - Short walk-and-talk stretches leave the camera with the player.
   - A scene ends with a camera blend back to the gameplay camera. Cutscenes will use the same blend.
5. **Mission flow** (story/types.ts, missions.ts, main.ts, [ui.ts](../src/campus/ui.ts))
   - New step kinds: `scene` (play a scene) and `title` (the mission title card, a short description and the objective, shown after the briefing). `MissionDef` gets a `chapter`.
   - A mission that opens with a scene skips the generic flyover intro.
   - At the end of a mission: the outro scene, then a short "MISSION PASSED" banner with stars and coins. The full results stay reachable from the missions list. The next mission waits at a marker in its briefing room, with a nudge on the radio.
   - Stories 1 and 3 keep today's flow.
6. **Light and sound** (main.ts cutscene events, [audio.ts](../src/audio/audio.ts), [soundscape.ts](../src/campus/soundscape.ts), storyMusic.ts)
   - Practical lights per scene: one or two, without shadows, since the campus is limited by draw calls.
   - Door sounds when crossing a scene room's doorway.
   - Room ambience: rain on glass, generator hum, fans, keyboard clicks, a kettle.
   - Music: a quiet bed under conversations and a stinger on the title card.
   - Depth of field comes last, behind a setting, if at all. A post-processing pass would touch the renderer's colour and fog output and cost GPU on low settings. Close-ups with a long lens come first.
7. **Checks**
   - `npm run check:story` learns rooms, marks and scene speakers. It checks scene lines against the same rules as dialogue lines, and checks that real staff stay in their one mission.
   - A headless scene-shot script captures every scene's camera setups, to catch cameras in walls.
   - The Story 2 playthrough, plus Story 1 and 3 regression runs, after every stage.
8. **Docs:** STORY_V2.md gets a Presentation section (it stays the canon for the plot), and DECISIONS.md records each change.

### Stages (each one playable at the end)
1. **Foundations and proof:** rooms and marks, `direct()`, the scene player with its automatic camera, the blend back to gameplay, and validator support. Two proof scenes: M2's meeting with Sumit in the Power House Control Room, and M4's evidence-board scene in the RIC. **You playtest here.**
2. Chapter 1: the prologue and M1-M3.
3. Chapter 2: M4-M6.
4. Chapter 3: M7-M9, and the long wait.
5. Chapter 4: M10 and the ending, plus the new mission flow (passed banner, markers).
6. Voices for the new lines (one batch, after you approve the text), audio and music polish, optional depth of field, and performance on low settings.

### Limits and risks
- **No faces.** The current NPC models have no facial animation, so faces stay still while heads and hands move. The Character Creator source files often carry facial blendshapes. If they do, a later stage could rebuild the models with visemes for real lip-sync. I haven't checked them yet.
- **Room sizes vary.** Generated rooms differ in size, so a few scenes may need a building override (room order) to get a room that fits.
- **Tight camera indoors.** The third-person gameplay camera is cramped in small rooms. Scene cameras will be fine, but gameplay indoors needs watching.
- **No doors.** Rooms have open doorways. Door leaves for the scene rooms would be a separate item.

### Decisions for you
1. The prologue in the Administration Block, which moves M1's start from the RIC (about 80 m away). OK?
2. Recording the new lines: about 2,000 credits in one batch, after you approve the text?
3. Bhurtyal sir's briefing in the GNSS Lab instead of BP Park (this reverses decision 7)?
4. Next missions start from a marker you walk to, instead of straight from the results screen. (M10 still runs on the clock.)
