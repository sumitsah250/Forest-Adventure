CAMPUS QUEST V2

> **Superseded as the active campaign by story 3, [STORY_V3_TECHFEST.md](STORY_V3_TECHFEST.md) (2026-12-02).** Story 2 stays playable with `?story=2` (or its name on the title menu); this document still describes it exactly. Nothing in it (Sumit as culprit, the meanings of c1-c14) applies to story 3. Since 2026-12-09 story 2 also has its own score, to BUILD_PLAN.md's SOUND DIRECTION (`src/campus/storyMusic.ts`, see PROGRESS.md); the story itself is unchanged.

1. PREMISE
The night before the tech fest at IOE Pashchimanchal Campus (WRC), Pokhara. At 6:52 PM the power dies. MITRA, the campus AI, locks every gate and names the PLAYER as the intruder on every speaker and screen. At 6:00 AM MITRA will send the breach report to the Campus Chief and the exam paper will leak under the player's login. The player has one night to find out who really did it. Tone: a fast campus thriller with humour. MITRA is not evil. It is obeying a poisoned order, planted by the hacker who built it.

2. HIDDEN TRUTH (every clue must agree with this)
- 6:30 PM: Sumit, the WRC alumnus and hacker who built MITRA alone, signs out in the guard register as a visitor but stays on campus.
- 6:40 PM: the player swipes a volunteer pass at the Administration Block. Asha badges into the RIC. Jay signs into the library.
- 6:52 PM: Sumit's first bug cuts the power so the cameras go dark. The exam server stays on its UPS.
- 6:55 PM: at the exam console Sumit logs in with his old developer account sumit.dev, switches to agurung, and pushes two bugs from a red pen drive. Bug 1 names the last card swiped at the block (the player's) as the intruder. Bug 2 emails the paper out at 6:00 AM.
- 6:55 PM: MITRA applies Asha's old rule 'protect the exam' (she runs MITRA for the Exam Section) and locks the campus at once. Sumit is trapped inside. He spends the night 'helping' the player so the gates open and the player takes the blame.
- Motive: proving a point. Sumit built MITRA alone and warned the campus committee that one bad rule could turn it on anyone. They shelved his report and handed MITRA to the Exam Section. Tonight he becomes the wrong hands: a framed student and a leaked paper, all on MITRA's watch.

3. CAST
- player: silent. Name and roll number are typed at game start and MITRA uses them. The player is whoever they choose to be; their body is the Survival Character model (public/assets/models/player/survivor.glb). Sumit is the one they have to stop.
- mitra: campus AI on speakers and radio. Missions 1-6: cold, bureaucratic, campus jokes. After mission 7: confused and honest. After mission 9: dry, loyal ally. Speaks only at mission start, when the player is spotted, and at mission end.
- asha: Asha Gurung, final-year student who runs MITRA for the Exam Section (Sumit built it; she wrote its 'protect the exam' rule). Radio partner in missions 1-6 and 8-10. Fast and sarcastic. Found at the RIC.
- sumit: Sumit, called Sumit dai. The hacker mastermind who built MITRA alone, back when he studied at WRC. Warm, helpful, over-explains. Radio partner in mission 7. The culprit. He must stay likeable until mission 9. Wears a navy hoodie over a white T-shirt, blue jeans and white sneakers (his own model, sumit_character.glb, with a face that blinks, talks and shows each line's mood) and a red pen drive on a yellow visitor's lanyard.
- raju: batchmate with two back papers and a grey fest hoodie. Jokes when nervous. False suspect.
- krishna: Krishna Dai, cafeteria owner, the witness.
- bahadur: Mama, night guard, Hostel Guard Room.
- Real staff, helper roles only, two or three kind lines each: Ramanuj Dhungana (HoD Mechanical and Automobile, mission 2), Bhriju Raj Bhattarai (HoD Electrical, mission 3), Subhash Sapkota Chhetri (HoD Civil, mission 5), Shubha Sharma Khanal (Library chief, mission 6), Umesh Bhurtyal (HoD Geomatics, mission 7), Hom Nath Tiwari (HoD Electronics and Computer, mission 9), Dr. Gopal Prasad Ghimire (Campus Chief, ending).

4. MISSIONS (5 to 7 minutes each)
M1 Lights Out, 6:52 PM. Places: RIC, IOE fountain, gate road, workshops. Do: sneak past 3 drones to Asha (this is the tutorial), then escape a pursuit drone in Kalki the dune buggy. End beat: the main gate slams and MITRA says the player's name. Unlock: Kalki. Reuses old mission 1. Sky: dusk, dry.
M2 Pit Stop, 7:10 PM. Places: Automobile Workshop II, east ring road, Power House. Do: prime the fuel pump (timing bar), then race the ring road before drones seal the Power House. End beat: the player meets Sumit dai, who offers help. His red pen drive is visible. Unlock: tyres +1 grip. Reuses old 2. Sky: dusk.
M3 Backup Power, 7:30 PM. Places: Electrical Lab, Power House. Do: fetch the spare fuse, then set the breakers to 19 in binary while a drone cuts through the door (90 second timer). During this Sumit says the locks came at 6:55. End beat: the lights return, every screen shows the player's face, and MITRA says: 'I was told to protect the exam. From you.' Unlock: boost. Reuses old 3 without the riddle. Sky: dusk.
M4 The Witness, 7:50 PM. Places: Cafeteria, WRC Auditorium, MSC Hostel, NESS WRC. Do: hear Krishna Dai's statement (c3), then find 3 clues that fade as the rain grows: c4 by the Auditorium, c5 on the MSC Hostel fence, c14 by the NESS WRC steps. End beat: the evidence board opens with three faces (Jay, Asha, Sumit). Unlock: evidence board. Reuses old 4. Weather: drizzle.
M5 Landslide, 8:20 PM. Places: Tennis Court, workshops, WRC Parapet. Do: fetch the dumpy level, haul 4 sandbags in Kalki through the storm, level the wall (bubble-level mini-game, 36 kPa check). Jay helps in his grey hoodie. End beat: Jay runs when the server room is mentioned. Unlock: Monsoon Blue paint. Reuses old 5 without the riddle. Weather: storm, night.
M6 Silent Shelves, 8:50 PM. Places: Internet Zone, BP Koirala Statue, IOE fountain, WRC Library. Do: recover 3 borrowed books while drone searchlights sweep the parks, return them, unlock the desk (code 472), read the paper register. End beat: the register clears Jay. A note in Asha's book reads 'protect the exam'. Asha admits she wrote it and her radio goes dead. Unlock: none. Reuses old 6 without the riddle. Weather: storm.
M7 Signal Hunt, 9:20 PM. Places: GNSS Receiver Test Station, Sahid Abinash Statue, BP Park, Saraswati Temple. Do: with Sumit on the radio, take two bearings to find the relay, sneak past 4 drones, crack the pattern lock, pull the relay. End beat: all drones freeze and turn blue. MITRA remembers: order at 6:55, account agurung, terminal EXAM-CONSOLE-01. Sumit asks the player to bring him the relay. Unlock: memory shards, Tihar Marigold paint. Merges old 7, 8 and 9. Weather: storm.
M8 Runaway Drone, 10:10 PM. Places: east ring road to the hostels. Do: chase the courier drone carrying MITRA's backup key. End beat: the key's door log clears Asha, and she returns on the radio from the Hostel Guard Room. Unlock: engine +1, time trial. Reuses old 11. Weather: drizzle.
M9 Who Did It?, 11:20 PM. Places: Hostel Guard Room, Dept. of Electronics and Computer. Do: read Mama's register, find two planted C bugs with Hom Nath sir, then name the culprit on the evidence board. End beat: Sumit's voice goes cold ('You were supposed to be simple.') and the firewall goes up. Merges old 12 and 13. Weather: drizzle.
M10 Before Sunrise, 5:20 AM. Places: Exam Section, Power House, Electrical Lab, Machining Workshop, main gate, RIC. Do: (a) sneak past 4 drones and break two firewall layers with MITRA's help, (b) collect three core modules in Kalki, (c) chase Sumit on his motorbike, with the red pen drive, around the ring road to the main gate, where MITRA shuts the gate on him and Mama catches him, (d) carry the pen drive to the RIC and reboot MITRA by 5:59. Final choice: should MITRA remember tonight or forget it? It changes only MITRA's last line. Unlock: Sunrise Gold paint. Merges old 14 and 15. Sky: clear pre-dawn.
ENDING Sunrise Fest, 7:00 AM, WRC Auditorium. Cutscene only. The Campus Chief names the player Hero of WRC. Unlock: Hero of WRC title and free roam. Reuses old 16.
Old mission 10 (generator) becomes a mini-game. All story riddles are removed from missions and reused as optional bonus riddles on memory shards.

5. CLUES (id, where found, text, points to)
c1, M2, Sumit wears a red pen drive on his lanyard (never commented on), sumit
c2, M3, Sumit says the locks came at 6:55 before anyone told him (saved in a re-readable radio log), sumit
c3, M4, Krishna Dai saw a grey hoodie with a red pen drive leave the server room at 6:55, anyone in a fest hoodie
c4, M4, torn yellow lanyard strap by the Auditorium (students wear blue, visitors yellow), sumit
c5, M4, grey hoodie thread on the MSC Hostel fence, raju or asha (false lead)
c6, M5, Jay's hoodie and his panic, raju (false lead)
c7, M6, library paper register: Jay in at 6:40 and out at 7:15, clears raju
c8, M6, note in the book 'Ethics of AI' in Asha's handwriting with the rule 'protect the exam', asha (false lead)
c9, M7, MITRA memory: order at 6:55, account agurung, terminal EXAM-CONSOLE-01, asha's account but someone else's hands
c10, M8, backup key door log: Asha inside the RIC from 6:40 to 7:02, clears asha
c11, M9, guard register: Sumit signed out at 6:30 but his motorbike is still in the motorcycle parking, sumit
c12, M9, console log: login sumit.dev, switch to agurung, both bugs pushed at 6:55, sumit
c13, the long wait after M9 (Krishna Dai at the Cafeteria; Chiya Rush was removed), Krishna Dai's gossip that Sumit built MITRA alone, warned it was dangerous and had his report shelved, sumit (motive)
c14, M4, a red pen-drive cap by the NESS WRC steps, on the same path as the strap, sumit (once linked to c1 and c3)
If the player misses a clue in a mission, Asha 'finds' it at mission end and it is added as a silver card. Self-found clues are gold.
Exceptions (decision 2, BUILD_PLAN.md): c1 and c2 are never announced. c1 turns gold if the player taps Sumit's lanyard during the M2 meeting (the camera glances at the red pen drive). c2 turns gold if the player pins Sumit's '6:55' line from the radio log to the board. If missed, both appear on the board as silver cards with no dialogue. c9 and c10 are always given gold (by C6 and at the end of M8).

6. SYSTEMS
- Sunrise clock: always on the HUD. It shows the story time and 'minutes to spare', starting at 30. A failed mission costs 3, a wrong accusation costs 15, beating par adds 1. At 0 the par times in M10 get tighter. There is no game over. The ending shows the minutes left.
- Evidence board: a full-screen board with three suspect faces and clue cards. In M9 the player taps a suspect and answers three questions by dragging one clue onto each: who could reach the exam console at 6:55 (accept c4 or c11), whose hands were on the keyboard (accept c1, c12 or c14), who knew too much or had a reason (accept c2 or c13). Accusing raju shows c7. Accusing asha shows c9 and c10. Then the player retries.
- Dialogue and radio: subtitle cards with speaker name and portrait, typewriter effect, tap to advance. MITRA uses its own style: monospace, cyan before the reboot, warm white after, with a short chirp sound before each line.
- Name entry: name and roll number at first launch, stored in the save.
- Fest demo mode: the URL parameter demo=1 runs only M1 with name entry, then shows a local leaderboard of escape times.
- Stars: finish, lose no hearts, beat par. In clue missions the third star needs all clues gold.
- Share card: at the ending, draw an image with the player's name, minutes to spare and total stars.
- Location card: at each mission start, type the time and place on screen, for example '7:50 PM, CAFETERIA'.

7. CUTSCENES (in-engine, data-driven, each skippable by holding a key or a long press)
System: playCutscene(id) returns a Promise. A cutscene is a list of shots. A shot has a duration, a camera path of 3 to 5 points (CatmullRomCurve3), a look-at target (a point or an entity), easing, an optional time scale for slow motion, subtitle lines, sound cues and scripted events. Letterbox bars slide in, the HUD hides, input is locked, and the gameplay camera is restored exactly afterwards.
C1 game start, 20 s: glide down from the Annapurna range over the main gate and fest banner to the RIC. Lights die block by block. Red drone eyes open. Title card.
C2 mid M1, 6 s: Asha pulls the tarp off Kalki. Headlight on. Low orbit.
C3 end M3, 10 s: rise above the Power House as lights return block by block. Push in on a screen with the player's face.
C4 start M5, 8 s: lightning silhouettes the WRC Parapet. Mud slides.
C5 end M6, 5 s: Asha's radio portrait breaks into static.
C6 end M7, 12 s: the relay comes out, drones drop a metre, hang, and re-light blue. MITRA's memory types on screen.
C7 M9 correct accusation, 12 s: red string connects the clues. Sumit's portrait loses its smile.
C8 before M10, 8 s: timelapse sky from night to pre-dawn, clock spins from 11:40 PM to 5:20 AM, rain stops.
C9 M10 climax, 10 s: slow motion as Kalki drifts across the gate road, the motorbike skids and the gate closes. Mama steps out.
C10 ending, 25 s: sunrise over the Annapurna range, gates open, students pour in. Credits.

8. MINI-GAMES (30 to 60 seconds, skippable after first play)
- Signal Tuner: match a wave with a radio dial to receive the next call. After M1 and, jammed, after M6.
- Table Tennis with Jay: pong, first to five. Table Tennis hall. After M4.
- Bubble Level: tilt to centre a bubble and hold 3 seconds. Dept. of Civil Engineering. After M5.
- Drone Hack: Simon-style light pattern on a frozen drone. After M7. Gives a scout drone for the next mission.
- Generator Pull-Start: pull the cord in rhythm three times. Machining Workshop. After M8. Gives one boost charge.
- Bug Hunt: find the bug in a six-line C snippet in 30 seconds. Dept. of Electronics and Computer. Free roam and daily challenge.
- Garage: existing upgrades and paint. Offered after M2.
- The long wait: after M9 the player free-roams until they walk to the Exam Section, which starts M10.

9. PHASES
Phase 2: story data (cast, missions, clues) as typed data, old story behind the flag.
Phase 3: cutscene system and dialogue and radio system, with C1 and C2 as proof.
Phase 4: M1 finished, name entry, fest demo mode and leaderboard. I playtest here.
Phase 5: M2 to M7, sunrise clock, C3 to C6.
Phase 6: evidence board, M8 to M10, C7 to C10, ending and share card.
Phase 7: mini-games and the long wait.
Phase 8: polish: sound, MITRA voice, par times, phone performance, and one file listing every text string for my review.

10. PRESENTATION (2026-12-17; the plan is STORY_V2_CINEMATIC_PLAN.md, the choices DECISIONS.md 107-110)
The story above is unchanged; this is how it is told.
- Scenes: briefings, discoveries and turns are played in real rooms with the people in them acting and a camera that cuts between them (src/campus/scenes.ts; the scenes are src/campus/story/v2/scenes.ts, their words text.ts `sc` and the missions' own lines). Tap for the next line, hold to skip.
- Each mission: a scene (indoors where it can be), a planning beat where there is one, the mission's title card, the gameplay as in section 4, an outro scene, "Mission passed" and the results. The next briefing waits in its room; the player walks or drives there.
- Rooms: the MITRA Lab (RIC Computer Lab 1) is Asha's base and holds the evidence board. The Exam Section (prologue), Automobile Workshop II, the Power House control room, the Cafeteria, Chhetri sir's office, the Store, the WRC Library's issue desk, the Geomatics GIS Lab, the boys' hostel common room (Mama's night base, where Asha hides in M8-M9), Computer Lab 2 of the Dept. of Electronics and Computer, the Administration Block's meeting room (M10's plan) and the Auditorium's stage (the ending).
- M1 opens at 6:40 PM with the volunteer pass swiped at the Exam Section (section 2's 6:40 PM); a man in a navy suit with a yellow lanyard leaves the exam console as the player comes in. He is never named there.
- M7's briefing is in the Geomatics GIS Lab, not BP Park (decision 108 replaces decision 7).
