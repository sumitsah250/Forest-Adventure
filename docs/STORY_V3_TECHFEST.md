# WRC: SEVEN DAYS TO SHOWTIME (Campus Quest, story 3)

The canon for story 3. Every later prompt, data file and check follows this document. The mission-by-mission plan is
[AFTER_HOURS_MISSION_MATRIX.md](AFTER_HOURS_MISSION_MATRIX.md).

Status: complete. All 35 missions and the ending are built and playable in `src/campus/story/v3/` (decisions 88 to
91). The matrix holds the as-built step lists. `DEFAULT_STORY_VERSION` stays at 1 until story 3 is playtested.

---

## 0. Where story 3 sits

- Campus Quest already has two stories, chosen on the title screen and remembered per browser (`src/campus/story.ts`):
  - **1:** the original sixteen missions (`story/v1.ts`).
  - **2:** "the night before the fest", ten missions plus the ending, with Sumit as the culprit (`story/v2/`, [STORY_V2.md](STORY_V2.md)).
- **Story 3 is a new, separate story.** It replaces the V2 plot as the active main campaign but does not delete or edit it.
  - Story 2 stays playable and unchanged: its data, its clue meanings, its validator rules and [STORY_V2.md](STORY_V2.md) are left as they are (archived in place).
  - Story 3 is the active campaign. Its data lives in `src/campus/story/v3/` and it is picked with `?story=3` or on the title screen.
  - `DEFAULT_STORY_VERSION` changes to 3 only when story 3 is finished and playtested.
- **Nothing from V2's truth is used here.** No Sumit, no MITRA lockdown, no exam leak, no red pen drive.
  - Clue IDs `c1` to `c14` are reused because the engine's `ClueId` type fixes them. In story 3 they mean only what section 6 says.
  - Saves keep each story's clues apart (engine change E2 in section 9).

## 1. Premise

WRC is seven days away from its Tech Fest. The Mechanical, Computer and Civil departments are racing to finish their
projects. The headline exhibit is **RAKSHAK-1**, a cross-department autonomous rescue vehicle:
- Jay's chassis;
- Asha's navigation and control software;
- Lucia's test course and exhibition layout.

**Day 1, 10:02 PM:** during a late-night test on the WRC Ground course, Rakshak swerves, crashes through the barriers
and its navigation control module is gone by the time anyone reaches it. Over the next six evenings:
- workshop parts vanish;
- project files are copied;
- the layout is quietly changed;
- a "delivery" rider keeps getting through the gate.

Each incident looks like an accident, or like one of the three students' fault. It isn't. An outside theft crew posing
as an event supplier is:
- testing how campus security responds;
- picking out the most valuable student projects;
- building an exit route for a coordinated heist during the Tech Fest opening.

The player is the silent volunteer on the Rakshak test team who keeps turning up where it matters.

**Tone:** a grounded GTA-style campus adventure. Energetic and funny in the character moments, suspenseful as the
pattern emerges, action-heavy on days 6 and 7. Not supernatural, not a world-ending cyberattack, not a grim military
thriller.

## 2. Hidden truth (every clue, line and mission must agree with this)

**The crew.** Four fictional outsiders working as **Kestrel Event Supply (KES)**. KES is an invented company with
letterhead, a phone number and hi-vis vests, contracted through the fest committee's open vendor sign-up to supply
barriers, lights and stall frames. No WRC staff member, department head or real local business helps them or is
fooled in a way that mocks them. The crew forged the paperwork well.

| Role | Poses as | Real job in the crew | Body (see section 4) |
|---|---|---|---|
| The Supervisor ("Kedar") | KES site supervisor | Plans it; runs the gate entries; leads on fest day | `character5`, hi-vis over a grey shirt |
| The Technician ("Rina") | KES lights and sound technician | Copies credentials and files; plants the radio relay and jammer | `megane`, dark work jacket, lanyard |
| The Rider ("Suman") | KES delivery rider | Moves stolen parts in a crate on a motorbike | `matt`, rider jacket, helmet |
| The Rigger ("Dipak") | KES barrier and truss crew | Moves barriers and pegs; drills quick-release footings | `character5`, KES vest, cap |

The names in quotes are the aliases on their fake KES ID cards. Their real names are never learned or needed.

**What they want.**
- **Rakshak-1 itself:** worth more than everything else together to a private buyer.
- **The Civil department's survey-grade GNSS receiver kit.**
- **Two student prototype boards from the Computer projects.**

**Their plan:**
1. A **controlled blackout** during the sunrise opening ceremony at the WRC Auditorium, which draws everyone to the
   auditorium.
2. **Re-routed barriers** that funnel visitors away from the workshops.
3. Rakshak **driven out remotely** with its cloned control key, escorted by two motorbikes, down the gate road and out
   along Lamachaur Marg.

**Timeline.**

| When | What really happened |
|---|---|
| Two weeks before | KES registers as a fest supplier with forged papers. "Revision C" of the exhibition layout, sent from a KES address that only looks like the committee's, replaces Lucia's Revision B in the setup pack. |
| Day 1, 9:30 PM | The Rigger moves the WRC Ground test-course barriers about 2 m so the crash lands out of the guard room's line of sight. |
| Day 1, 9:58 PM | The Rider enters at the main gate as "KES delivery, 1 rider". No exit is recorded. |
| Day 1, 10:02 PM | The Technician's cheap 433 MHz relay, hidden near the test course, injects one "steer left" command. Its signature was copied from Asha's test laptop: the Technician skimmed her session at the Internet Zone earlier that day. Rakshak crashes. |
| Day 1, 10:05 PM | In the confusion the Rider unbolts the navigation control module with a socket set. It is not sheared, it is unbolted. He leaves by a gap in the fence near the workshops. |
| Days 2-3 | With a key copied from Jay's workshop hook, the crew takes gears and bearings from four workshops: Jay's key is "used" at 9:50 PM. They copy three project folders to a laptop named KES-LAPTOP-2. They loosen Rakshak's wheel nuts with a 19 mm socket from their hire kit: recon of how fast the students notice. They loosen pins in the stage truss and stall frames: practice for fest-day "accidents". |
| Day 3 | The Technician's relay, hidden behind the WRC Information Board by the Saraswati Temple, carries Rakshak's control handshake out to an uplink on the moving delivery bike, to finish the cloned key. Rakshak's spare hub is swapped for a lookalike with a wider bore. KES-LAPTOP-2 has saved a shortlist of the projects, where each is kept and who holds the key. |
| Day 4 | They cut an unauthorised equipment route behind the WRC Parapet and stage gear under a false pallet floor in the Store. A jammer wired into the Power House's breaker bank is tested on a tag carried along that route (5:32 to 5:39 PM), to see whether Rakshak's tracker can be blinded. The fest's camera drones, booked by KES, are their lookouts. |
| Day 5 | The Night Register shows one phone number and one signature under three company names (KES, K.E. Lights, KES Tent & Barrier). KES was lent a contractor key to the Guest House side gate for barrier deliveries, as fest suppliers are, and kept a copy; they use it to come and go without passing the gate desk. Nobody at WRC did anything wrong. A witness, Krishna Dai, saw them there. The stolen nav module waits at the Car Wash Garage on a clone rig, the key copy not yet finished. The lane barriers on WRC Ground stand on unbraked castors under their sandbags, and the gate-road barrier footings are drilled for quick release. The supervisor ("Kedar") books KES a fest-morning delivery slot, 5:30 to 7 AM, and hires two motorbikes and a trailer for 5 to 9 AM. |
| Day 6 | The team adds a second lock to Rakshak (a paired override; a copied key alone is refused) and posts radios at every way out, and the crew notices. A decoy tracker shows the real loading point: folding ramps under a tarp on the verge by the Volleyball Court, chalked "R1 · 6:50". The Rigger and the Rider come early for the GNSS kit and corner Lucia in the Civil Lab; she hides, records what they say, and gets out with the player's help. Her recording gives the whole plan. |
| Day 7, 5:50 AM | Doors open for the sunrise ceremony. The Rider, in on the KES 5:30 delivery slot, sets stage smoke behind the WRC Auditorium on a 6:15 timer; the player pulls it. |
| Day 7, 6:15 AM | The blackout: a line keyed to their KES-T1 tag holds the Power House's main breaker open, and Rakshak's override dies with the campus network. The town beyond the wall keeps its own power. The player restores the mains and the fest PA; the override server takes ten minutes to boot. |
| Day 7, 6:35 AM | The Rigger rolls the lane barriers aside on their castors. The player sandbags them again and pins the last one; he gives up and runs. Lucia walks the visitors to WRC First Aid. Meanwhile the crew drives Rakshak off its stand. |
| Day 7, 6:50 AM | Rakshak rolls out on the cloned key behind a decoy bike, which throws the stolen GNSS kit and boards and gets away. Kalki catches Rakshak on the east ring road before the fountain junction (where the fest crowd stands), and Asha's override stops it. |
| Day 7, 7:10 AM | The Rider is caught at Lucia's castor barriers on the hostel footpath. The Supervisor ("Kedar") walks for the main gate with the last case; Mama swings it shut, slowly, with Asha's gate camera on him: "Sign out, sir. Properly, this time." The police (off-screen, mentioned only) take over. Nobody is hurt. |
| Day 7, 7:30 AM | Showtime: Rakshak back on its stand for an 8:00 demo; the damage is named (a dent from the crash, three copied folders, two stall frames and the gate-road footings to replace). |

**What the sabotage was for.**
- **Reconnaissance:** guard response times, who holds which key, where projects are kept.
- **Rehearsal:** each incident is a dry run of a fest-day move.
- **Distraction:** on fest day the same tricks fire at once.

The students solve it because each one owns a piece:
- **Jay:** the hardware tells him the parts were unbolted, not broken.
- **Asha:** the logs show copied access, not her mistake.
- **Lucia:** the ground shows the layout and routes were moved on purpose.
- **Mama:** the register shows one fake supplier wearing three names.

## 3. Cast

| id | Name (radio short form) | Who they are | Voice | Body |
|---|---|---|---|---|
| `player` | You | Silent volunteer on the Rakshak test team. Name and roll number typed at the start. | Never speaks | Survival Character (survivor.glb), as now |
| `raju` | Jay | Mechanical and Automobile student. Rakshak's chassis, hardware and mechanical testing. Works out of Automobile Workshop II. | Jokes when nervous, talks to machines, hates being blamed | `matt` (existing V2 Jay outfit `v2-raju`), no hood prop |
| `asha` | Asha Gurung (Asha) | Computer student. Rakshak's navigation and control software; helps run the fest's digital systems from the RIC. | Fast, sarcastic, precise | `amber` (existing outfit `bw-asha`) |
| `pema` | Lucia (Lucia) | **New.** Civil student. Exhibition layout, test course, temporary structures, access routes. Carries a tape measure and a field book. | Dry and exact, measures twice, quietly funny | `woman01`, Civil-site outfit (see section 4) |
| `bahadur` | Mama | The existing night guard (reuses `bahadur`, outfit `bw-guard`). Knows every routine and every shortcut. | Steady, trusts his register, unhurried, fond of the students | `character5` (existing) |
| `krishna` | Krishna Dai | Cafeteria owner (existing). Witness on day 5. | Plain, observant | `character5` (existing `bw-dai`) |
| `mitra` | MITRA | The campus AI, on the radio only. Connects information ("that band matches…", "that number appears twice…"). Never solves a mission, never takes a character's role. | Calm, helpful, dry | No body |
| crew ×4 | See section 2 | Fictional KES crew. In the world: the Rider on his bike (chases); the Supervisor (`kedar`) only in mission 25; the Rigger (`dipak`) only in mission 30 (`NpcDef.missions`, E15). The player never talks to them. | Smooth, businesslike, never cartoonish | As in section 2 (the Supervisor wears a grey jacket, no vest, in mission 25) |

**Name check (done).** Names already used in the code: Asha, Jay, Sumit, Krishna, Mama, Anisha, Bibek, Nisha,
Prakriti and Rohan (race rivals), Gate Mama, Hostel Mama, and the seven real staff names in `story/v2/cast.ts`.
"Lucia" appears nowhere in `src/`, `docs/` or `scripts/`, and it is not close to Asha, Anisha or Nisha. "Tamang" avoids
sharing Asha's surname. The crew aliases (Kedar, Rina, Suman, Dipak) also collide with nothing.

**Mama, not a duplicate.** Story 3 calls him **Mama** but he is the same `bahadur` entity: same id, same
outfit, same post at the Hostel Guard Room. The ambient "Hostel Mama" that `people.ts` places at that guard room
(`GUARD_POSTS`, world.ts) would be a second guard on the same spot in story 3. Engine change E9 makes the post Mama
in story 3.

**Real staff.** Story 3 uses **no real WRC staff** in any role. No real department head or staff member is a suspect,
villain, joke target or criminal. The fest committee, the hire firm's victims and the police are mentioned without
names. The validator enforces this (V3 rule R5).

## 4. Look of the new people (existing bodies only)

All bodies come from the five art-source characters (`scripts/build-npc-models.mjs`: amber, matt, megane, woman01,
character5) and are re-dressed through `Outfit`. Nothing new is modelled. Jay and Asha keep their V2 outfits.
Jay drops V2's hood prop, which was tied to V2's clue c6.
- **Lucia:** `woman01`. Olive field jacket (`top`), tan cargo trousers, dark boots, a cap, hair tied.
- **Crew:** grey or hi-vis tops with a stencilled KES feel, done through colour only. The Rider wears `headwear: 'cap'`
  as a stand-in for a helmet (no helmet asset exists).

## 5. Places (all verified against `src/campus/campusData.json`)

Only these names are used. The spelling is the registry's.

| Use in story 3 | Registry name | Kind |
|---|---|---|
| RIC (Asha's base, the team table) | `Research and Innovation Centre (RIC)` | building |
| Jay's workshop, Rakshak's bay | `Automobile Workshop II` | building |
| Other workshops (parts) | `Automobile Workshop I`, `Machining Workshop`, `Welding/Fabrication Workshop`, `Sheet Metal Workshop` | building |
| Garage lead | `Car Wash Garage` | building |
| Staging, false floor | `Store` | building |
| Power, blackout | `Power House`, `Electrical Lab` | building |
| Records | `WRC Library` | building |
| Mama's post | `Hostel Guard Room` | building |
| Departments | `Department of Civil Engineering`, `Civil Lab`, `Department of Electronics and Computer Engineering`, `Department of Mechanical and Automobile Engineering` | building |
| Guest House (outside the wall, on Lamachaur Marg) | `WRC Guest House` | building |
| Motorcycle parking | `मोटरसाइकल पार्किङ्` | building |
| Computer room | `Internet Zone` | point (inside a building: goes to its door) |
| Signals | `GNSS Receiver Test Station` | point |
| Landmarks | `Cafeteria`, `WRC Auditorium`, `IOE fountain`, `Saraswati Temple`, `Sahid Abinash Statue`, `BP Koirala Statue`, `WRC First Aid`, `WRC Information Board` | point |
| Test course, fest ground | `WRC Ground` | area |
| Fest stalls and courts | `WRC Basketball Court`, `Basketball Court`, `Tennis Court`, `Volleyball Court`, `Badminton Court` | area |
| Vantage, the cut route | `WRC Parapet` | area |
| Parks | `BP Park`, `Sahid Abinash Park` | area |
| Outside the wall (day 5) | `Thakali Restaurant`, `Happy Cafe` | building, **landmarks only** (see below) |

**Inside a building.** A place resolves to a building's door unless it says `inside: N` (engine change E13): N metres
in through the main doorway, for walk-in halls only (store, workshop, garage, lab, power house, library; validator
R10). Mission 17 uses it for the Store, whose hall is racks of cartons in rows with 1.2 m aisles. Its three search
spots and the false-floor pallet are in those aisles, chosen from a scan of the built hall, so nothing new is added to
the room.

**Not in the registry, so not used as place names:**
- "water tower";
- "Main Gate": the gate is the `gate` entity, the end of `GATE_ROAD` and `BY_GUARD_ROOM`;
- "test course": staged on `WRC Ground`;
- "Lamachaur" as a place: only the road `Lamachaur Marg` exists, in `lines`.

**Outside the wall.**
- **What is mapped:** `Lamachaur Marg` (a primary road in `lines`) runs from the main gate at [172.6, −257.3] south-west
  past `Happy Cafe` and `Thakali Restaurant`. A second segment runs north-east along the outside of the east wall,
  past `WRC Guest House` at about (209, −151).
- **What the story uses them for:**
  - The real businesses there are only landmarks the crew passes or parks near. The crew never uses them as a
    hideout and no business is implicated.
  - Private residences in the registry are never used: the named rooms, Thapa House, Rohan House and Nebi Flat.

**Routes** (`src/campus/story/routes.ts`, all exist):
- `RING_EAST`, `RING_NORTH`, `ESCAPE`, `GATE_ROAD`, `RING_TO_GATE`, `RING_TO_INSIDE_GATE` and `TRIAL_ROUTE`;
- the points `BY_GUARD_ROOM` and `KART_HOME`.

Story 3 needs one more route: **`LAMACHAUR_SOUTH`**. It is copied point for point from the mapped `Lamachaur Marg`
segment that starts at the gate: [[172.6, −257.3], [164, −277.2], [144.5, −313.6], [140.6, −321], [125.6, −346.6]]. Like
`GATE_ROAD`, it must pass the validator's "within 1 m of a mapped road" check. Whether the ground, collisions and
drawing are complete outside the wall must be checked in play before mission 25 is built (risk K1).

## 6. Clues c1 to c14 (story 3 meanings)

Schema: `ClueDef` in `src/campus/story/types.ts`:
- `id`, `mission`, `title`, `text`, `pointsTo`, `role`, `clears?`;
- `role` is one of `evidence` / `false-lead` / `clears`.

Story 3 needs `pointsTo` values `raju`, `asha`, `pema` and `crew` (engine change E4 widens `Suspect` per story).
Gold means found by the player. Silver means handed over at mission end by the mission's lead character, as V2's Asha
does.

| id | Mission (id) | Found by (step) | Title | Card text | pointsTo | role |
|---|---|---|---|---|---|---|
| c1 | M1 `v3-cold-start` | collect item at `WRC Ground` | Unbolted, not broken | The nav module's four bolts were undone with a socket. Nothing sheared in the crash. | crew | evidence |
| c2 | M2 `v3-ghost-input` | read (command log) | Asha's signature | The "steer left" at 10:02 PM carries the signature of Asha's test laptop. | asha | false-lead |
| c3 | M3 `v3-test-course` | read (layout sheet) | Lucia's name on the plan | The moved barriers match the setup plan, and Lucia's name is printed on it. | pema | false-lead |
| c4 | M4 `v3-after-curfew` | read (gate register) | 9:58 PM, no exit | "KES delivery, 1 rider" came in at 9:58 PM. Nobody signed him out. | crew | evidence |
| c5 | M5 `v3-unknown-vehicle` | collect item (dropped by the bike) | Crate tag KES-07 | A torn crate tag: KES-07, "RIC, fragile". Kestrel Event Supply. | crew | evidence |
| c6 | M7 `v3-borrowed-credentials` | read (sign-in sheet) | Two places at once | Asha's login was busy in the Internet Zone at 10:02 PM, while Lucia's photo puts her at the test course. | asha | clears (asha) |
| c7 | M9 `v3-measure-twice` | read (committee file) | Revision C | The committee file stops at Lucia's Revision B. Revision C came from an address that only looks like the committee's. | pema | clears (pema) |
| c8 | M6 `v3-missing-teeth` | read (workshop key log) | Jay's key, 9:50 PM | The workshop key log shows Jay's key used at 9:50 PM, just before the parts went. | raju | false-lead |
| c9 | M13 `v3-unbalanced-load` | read (torque marks) | The 19 mm socket | The wheel nuts were turned with a 19 mm socket stamped KES-HIRE. Jay's kit has no 19 mm. | raju | clears (raju) |
| c10 | M10 `v3-one-vehicle` | read (crate contents) | Crate KES-07 | Gears from the workshops, a Computer project board and a survey prism, packed together. | crew | evidence |
| c11 | M12 `v3-backup` | read (backup diff) | KES-LAPTOP-2 | Three project folders were copied to a device named KES-LAPTOP-2. | crew | evidence |
| c12 | M21 `v3-night-register` | read (register pages) | One phone, three names | KES, K.E. Lights and KES Tent & Barrier signed in with the same phone number and hand. | crew | evidence |
| c13 | M17 `v3-false-floor` | read (staging list) | The staging list | Under a false floor in the Store: "Day 7, 6:15 lights, barrier B, gate road", with three items ticked. | crew | evidence |
| c14 | M24 `v3-temporary-works` | read (footing check) | Quick-release footings | The gate-road barrier footings are drilled to drop out in seconds. That is an exit, not a fence. | crew | evidence |

**Rules.**
- Each clue is found in exactly one mission and one place. All fourteen are earned before the climax.
- Three false leads come early (c2 Asha, c3 Lucia, c8 Jay): "the first clues point in different directions". Each is
  cleared by a later clue the player earns (c6, c7, c9). Character conflict comes from the four doubting each other,
  never from a real person.
- **The accusation (M20, the evidence board in accuse mode).** The board shows four faces: Jay, Asha, Lucia, and a
  KES silhouette that becomes "Kestrel Event Supply" once c5 or c10 is found.

  | Question | Accepts |
  |---|---|
  | Who walks in and out after curfew? | c4, c5 |
  | Whose hands took the parts and the files? | c1, c10, c11 |
  | What are they getting ready for? | c13 |

  Wrong accusations show the clearing clue: Jay → c9, Asha → c6, Lucia → c7.
- **After M20.**
  - c12 confirms who the crew are (one identity under three names).
  - c14 shows the exit route.
  - Both feed the day-6 plan; neither is needed for the accusation.
- **Quiet clues** (`QUIET_CLUES`): none in story 3.
- **Always-gold clues:** none in story 3. They are story data (engine change E5), not the V2 constants c9 and c10.

## 7. Seven-day structure, time and weather

- **Seven chapters**, five missions each, **35 missions** plus a short ending scene:
  - six preparation days (evening into night);
  - Tech Fest day, which opens at **sunrise**.
- **Skies.** Only the four existing skies are used: `dusk`, `night`, `predawn`, `dawn`. Prep-day missions run from
  about 6 PM to after midnight, which fits students working late before a fest. Day 7 is a sunrise opening ceremony:
  doors open at 5:50 AM under `predawn`, the heist runs through `dawn`, and the stories close at sunrise. **No new sky
  is needed.**
- **Weather** uses the existing `clear` / `drizzle` / `storm`:
  - days 1, 2, 5 and 7: clear;
  - day 3: drizzle;
  - day 4: storm;
  - day 6: drizzle.
- **The day shown on screen.** A story-level list (`PLAN` in `chapters.ts`, not a mission field) gives each mission's
  day: "DAY 3 · 5 DAYS TO TECH FEST". The location card shows it above the existing "7:50 PM, CAFETERIA" line
  (section 7a: the campaign layer).
- **Mission length.** About 7 minutes of active play on average (5-6 minute missions and 8-10 minute set pieces).
  - The planned total is about 246 minutes (section totals in the matrix).
  - Minutes come from driving, chases, stealth, collecting and puzzles, not dialogue: at most 3 subtitle cards per
    talk step, and no walk longer than about 60 s without a task.
  - Optional activities (mini-games, races, free roam) do not count.
  - The 4-hour goal is checked by measurement (section 10), not by `par` values alone.
- **The sunrise clock.** V2's "minutes to spare" clock is a V2 mechanic. Story 3 replaces it with the day counter. A
  failed mission costs nothing but the retry.

### 7a. The campaign layer (seven playable days)

How seven days of preparation feel like seven days, built on the existing save, cutscene and prop systems
(decision 92):

- **The countdown.** "DAY 1 · 7 DAYS TO TECH FEST" down to "DAY 6 · 2 DAYS TO TECH FEST", then "DAY 7 · TECH FEST
  TODAY" (`DAYS` in `text.ts`). It shows in the HUD corner, in free roam too, with the mission's own story clock set
  apart beside it during a mission. The two are separate: the countdown moves by days, the clock by mission minutes.
  The location card and the missions menu ("Day 3 · 8:40 PM") show the day as well.
- **A day ends on a transition.** After a day's fifth mission (first completion), before the next day's first mission,
  a card of about 7 seconds plays (`DAY2` to `DAY7` in `cutscenes.ts`):
  - the clock runs from that night's last mission to the next day's first while the sun rises over the Annapurnas;
  - then WRC Ground, dressed for the new day, under the new day's sky;
  - the card shows the new countdown and one line on the day that ended (`DAYS[].recap`).
  Skippable like any cutscene. Day 7 keeps the sunrise opening of section 2 (predawn to dawn), not an afternoon.
- **No skipping.** A mission ahead of the story cannot be started (the missions menu locks it, and `startMission`
  refuses it), so day 7 opens only after days 1 to 6. Replays of finished missions stay open and never move the day.
- **The campaign record** (`profile.campaign`, `src/campus/campaign.ts`), in the one existing save:
  - `day` (1-7) is the only field kept for its own sake: it moves on only when a transition is shown.
  - Everything else is rebuilt from the save by `syncCampaign`, so it can never drift:
    - `daysLeft` and `festival` (countdown, today, over);
    - `done` and `next`, from story progress;
    - `evidence`, from the clue cards; `board` (locked, open, solved);
    - `rakshak` and `repairs`, `cs`, `route`, `patrol` and `entries`, from `MILESTONES` in `story/v3/campaign.ts`, applied in mission order;
    - `finale` and `freeRoam`.
  - Rebuilding is idempotent, so a retry, a replay or a reload never duplicates evidence or rewards.
  - The record is parked per story with the clue cards.
  - A save made before it existed gets one on load, on the day of its next mission, with no transition forced.
  - Coins, upgrades, paints, shards, records and side activities are never touched.
- **The campus gets ready** (`DRESSING` in `story/v3/campaign.ts`, drawn by `festDressing.ts`), using existing props at
  named places only, cumulative day by day. Decoration only: no colliders. A browser check (`npm run test:campaign`) holds every prop out of
  buildings and at least 4 m off every chase and drive route.
  - **Day 1:** an ordinary campus after hours, with the first fest boxes by the RIC.
  - **Day 2:** workshop activity, with welding carts and tyres, and cement bags by the Machining Workshop.
  - **Day 3:** booth desks and chairs on WRC Ground, and poster boards at the Computer department.
  - **Day 4:** temporary barriers and work lights on the ground, and a sign at the Civil department.
  - **Day 5:** supplier crates and drums dropped at WRC Ground's north end, and barriers across the WRC Parapet cut. The fest banner goes up over the main gate (`BANNER_DAY`).
  - **Day 6:** the food area in BP Park, flood lights at the auditorium, and more booths.
  - **Day 7:** plants, bins and chairs. The fest crowd comes in through the gate.

  The world shows the day being played, or a replayed mission's own day.
- **Atmosphere** stays per mission and per day:
  - sky by clock;
  - `DAY_WEATHER`: day 3 drizzle, day 4 storm, day 6 drizzle, the rest clear;
  - the blackout of day 7 (campus only; the town keeps its power).

  **The blackout.** Mission 32 is dark from its blackout (C8) until the lights come back (C6). This holds on a first
  play, on a replay, on a retry from its checkpoint, and on Continue after a reload part-way.

  **The fest crowd.** It is hidden while a replay shows an earlier day, and back on day 7.

  **Optional challenges.** Day 7's missions never pause for one.

  Every cutscene effect ends with its cutscene.

### 7b. Optional Tech Fest content (not part of the 35)

The campus getting ready for the fest, and things to do there that the story never needs (decision 93). None of it
counts toward the main-story time estimate. The ending never checks it, and it never moves the story, the day, the
campaign record or the evidence.

**Where to find it.** The challenge sheet is pinned at the **WRC Information Board**. Press E there on foot, or from a
stopped Kalki. It is also under Pause → Tech Fest challenges, and the big map marks the board and the Sprint gate.

**Side activities** (`SIDE_MISSIONS` in `story/v3/side.ts`; ids `v3-side-*`; run by the mission runner at index
`SIDE_BASE + i`):

| Activity | Where | Steps (existing kinds only) |
|---|---|---|
| Robotics Demo Rehearsal | WRC Ground | Jay briefs; a `simon` (5) to load the routine; a `bubble` to level the sensor mast; a `checkpoint`; `kart`; a `drive` of `DEMO_COURSE` (a slice of the ring road) in 40 s; Jay on the radio |
| Workshop Skill Challenge | Car Wash Garage, then the Internet Zone | A `gauge` torque puzzle (4 hits) inside the garage; a `checkpoint`; a `debug` puzzle (the scoreboard picks the slowest team: `>` should be `<`) |
| Stage Sound Check | Auditorium, outside wall | Asha briefs; `hold` the patch box; `tuner` for the PA; a `simon` (6) light cue; Asha signs off |
| Booth Setup Rush | WRC Ground | Lucia briefs; `collect` 5 booth parts in 150 s at verified open-ground spots; `hold` the table straight; Lucia signs off |
| Courtside Lights | Basketball and Volleyball Courts | Mama briefs; `collect` 3 relays; a `switches` puzzle (11 = 8 + 2 + 1); Mama signs off |
| Department Challenge Board (7 stalls) | Civil, Electrical, Computer, Mechanical, Geomatics, the Science block and the Library | One `quiz` each from the department's existing pool, 3 right to clear |

How they run:
- **The main mission waits.** One can start while a main mission is on a quiet step: no clock running, and no
  drive, chase, sneak, riddle, run, hold, cutscene, accusation or decision under way. It asks first. The runner
  starts it as a replay, so `profile.current` keeps the main mission and its step.
- **Finishing, leaving (Pause → Leave this challenge) or reloading** all return through `continueStory`, the same path as
  Continue, to that mission at that step.
- **A failure** restarts the activity, and the main mission stays saved.
- **Rewards** use the existing ones: coins, XP and stars. The first clear pays in full, a replay 40%. There are no
  unlocks, clues, pins or board entries, and the mission count is unchanged.
- The completion card says "Optional challenge complete" and offers "Back to Mission N" (or "Back to free roam").

**Kalki Tech Fest Sprint** (`SPRINT`, a second course for the existing time trial in `extras.ts`):
- The route (`FEST_SPRINT`, about 295 m) runs on two mapped campus roads: from the road by the Saraswati Temple, past
  the RIC, to the courts. It stays at least 6.6 m from buildings and 7.2 m from walls, and away from the fountain
  junction where the day-7 crowd stands.
- Its gate opens once Kalki is unlocked. It has 10 rings and medals of 35, 42 and 52 s.
- It has its own best (`best['v3-side-sprint']`) and its own ghost (`campus-trial-ghost-fest-v1`).
- The ring-road trial, its best and its ghost are untouched. Story 3 never unlocks that trial.

**Fest passes** (`FEST_PASSES`): 12 gold passes at named open-ground places, each at least 8 m from every memory
shard.
- They are picked up like shards and pay 20 coins each, plus 300 for all 12.
- They are kept in `profile.passes`, shared across stories like shards. The HUD counts them as "✦ n / 12".
- The 24 memory shards and the bonus riddles stay exactly as they are.

**Krishna Dai's tea stall.** On foot by Krishna Dai, when the mission in progress does not need him, E gives one friendly line for the day
(`FEST.krishna`): fest gossip, volunteer tea. No one at a real shop is ever a suspect, a criminal or a joke.

**Campus life** (`LIFE`, drawn by `festLife.ts`):
- Students from day 2 on, using the five existing bodies, either standing in small groups (facing in, with glances)
  or walking a short way and back.
- They gather at the welding workshop, WRC Ground, BP Park and the auditorium. The numbers by day are 0, 2, 6, 8, 10,
  15 and 17.
- Each person is made the first day they appear, then only hidden or shown. Someone already there is never moved, so
  nobody pops in or jumps mid-walk.
- **Leads between missions** (`BEATS`): Jay paces outside Automobile Workshop 2, Asha outside the RIC (days 2 to 6)
  and Lucia along the booth rows (days 3 to 6). A beat applies only to a lead the mission in progress does not use.
- **Mama** follows `campaign.patrol`:
  - routine: at his post;
  - watching: a short beat by the Hostel Guard Room;
  - alert: a longer one;
  - posted and closed: standing at the guard room.
- **Setup sounds** (`SETUP_SOUNDS`): metal, wood, boxes and paper near the places being dressed, days 2 to 6, within
  55 m.
- **Day 7** adds a crowd murmur that swells near WRC Ground, BP Park, the auditorium and the gate crowd (it softens
  during the blackout). A crowd set up quietly, after a reload or for a replay, comes in without its cheer.
- **Clearances.** A browser check holds everyone:
  - out of buildings and at least 0.5 m off walls and prop footprints;
  - on the ground;
  - at least 6 m off every drive, chase and sprint route;
  - at least 3 m off every same-day objective.

**Work lights.** The flood lights put up on day 4 (WRC Ground) and day 6 (the auditorium) cast soft additive pools with glowing heads at night. They are
scaled by `dark × power`, so the day-7 blackout turns them off and the town keeps its lights. They are kept dim
enough not to bloom.

**What it does not do (deliberately):**
- Nobody carries boxes: there is no carry pose. Groups stand at the booths and boxes are props.
- Standing groups glance rather than chat, because the friend-talk animation exists only for seated pairs.
- No professors or staff appear, because rule R5 keeps real staff out of story 3.
- The sprint's medal times are scaled from the ring trial's, not measured in a human drive.

## 8. Mechanics story 3 uses (all exist today)

**Step kinds** (verified in `types.ts` and the runner `missions.ts`):
- `talk`, `radio`, `goto`, `collect`, `quiz`, `riddle`, `puzzle`, `drive`, `chase`, `stealth`, `choose`, `kart`,
  `read`, `cutscene`, `board`, `accuse`, `decide`, `checkpoint`, `run`, `hold`, `race`, `stub`;
- `riddle` is not used in story 3 (as in V2).

**Puzzle types:** `switches`, `keypad`, `gauge`, `tuner`, `debug`, `simon`, `bubble`.

**Item models:** `book`, `cube`, `breaker`, `usb`, `toolbox`, `gnss`, `torch`, `sandbag`, `evidence`, `module`, `part`,
`panel`, `relay`.

**Unlock flags already known to the validator:**
- `kalki`, `grip`, `boost`, `board`, `shards`, `engine`, `trial`, `hero`;
- `paint:monsoon`, `paint:marigold`, `paint:gold`.

**Cutscene events** (main.ts `cutEvents`):
- `power`, `glow`, `screens`, `lightning`, `radioStatic`, `silence`, `dronesBlue`, `bike`, `sky`, `clock`, `rain`,
  `crowd`, `credits`, `tarp`, `headlights`, `gate`, `shake`;
- plus `begin` and `end`.

**What the story needs from the existing systems.**
- **Searchlight drones** (stealth and collect with drones; pursuit in drive) are the crew's **hired "aerial filming"
  drones**, the KES camera units booked for the fest, flown as lookouts. Being spotted alerts the crew. MITRA does not
  fly them.
- **Kalki** is Jay's earlier Mechanical buggy and the team's runabout. **Rakshak-1 is a separate vehicle** (risk K2).
- **Weapons, the wheel, cover, grenades:** they remain the player's free-roam kit.
  - Story steps never require hurting a person.
  - Story set pieces may use them against hardware: crew drones (already strikeable), motorbike tyres (already
    shootable) and locks.
  - The crew are stopped by Kalki, by blocking, and by Mama.
  - Cover (X) is the natural move in stealth steps, and crouching (Q) at the outer third of a drone's beam slips past it.
- **No binoculars.** The player has no binoculars or zoom view. Mission 15's lookout is a `hold` at the WRC Parapet
  through Lucia's survey level (a telescope on a tripod, the existing `gnss` model).
- **Someone at the door.** A puzzle with `time` and `cutDoor` (mission 18) is someone grinding through the door while the
  player works: the existing glowing cut line and sparks. Running out costs a heart and restarts the puzzle.

## 9. Engine changes story 3 needs (backward compatible; each documented and tested when made)

Everything below keeps stories 1 and 2 playing exactly as now.

| # | Change | Why | Where |
|---|---|---|---|
| E1 | Story version 3: `pickVersion`, `chooseStory`, `STORY_CHOICES`, `MISSION_TITLES`, and the `1 \| 2` types widened to `1 \| 2 \| 3` | Story 3 must be selectable | `story.ts`, `profile.ts` (`activateStory`), the save/load screens |
| E2 | Park `profile.clues` per story in `activateStory`, as `story`, `current` and `unlocks` are now | Story 3 reuses c1-c14. Today the clue map is shared, so V2 saves would light up story-3 cards | `profile.ts` |
| E3 | Replace `STORY_VERSION === 2` feature checks with story features (`clues`, `board`, `interludes`, `sunriseClock`, `spotted`, `gateLocked`) exported by each story | About 20 checks in `main.ts` / `missions.ts` gate the clue book, board, interludes, sunrise clock, MITRA's spotted lines and the locked gate on version 2 | `story.ts`, `main.ts`, `missions.ts` |
| E4 | The board's suspects come from story data (`SUSPECTS`, portraits), and `Suspect` widens to include `pema` and `crew` | `evidence.ts` hard-codes Jay, Asha and Sumit | `evidence.ts`, `portraits.ts`, `types.ts` |
| E5 | Story-specific ids move into story data: `ALWAYS_GOLD` (clues.ts: c9, c10), the quiet-clue mission (`'v2-whodunit'`), the sunrise mission (`'v2-sunrise'`), the power-hold mission (`'v2-backup-power'`), `V2_TEXT` labels used by the runner (bike chase, MITRA lines) | The runner names V2 mission ids directly | `clues.ts`, `missions.ts`, `main.ts` |
| E6 | Chase: the rider's outfit and labels come from the story; an optional `catch?: true` lets a bike target be caught (Kalki within 4.2 m, the drone rule) or stopped by a shot tyre | The crew's bikes. Only Sumit's never-caught bike exists now. Days 5-7 need a catchable rider | `missions.ts` (`updateBike`), `props.ts` (`Motorbike`), `types.ts` |
| E7 | A second vehicle body for Rakshak-1 (risk K2) and an optional chase `target: 'rover'` that drives it along a route | M34's convoy contains the stolen Rakshak | `props.ts`, `missions.ts`, `types.ts` |
| E8 | `CHAPTERS` (mission id → day number and label) and the day line on the location card | The seven-day frame, without a new mission field | `story/v3/`, the location card in `ui.ts` |
| E9 | The hostel guard post is Mama in story 3 (no ambient "Hostel Mama" next to him) | No duplicate guard | `people.ts` / `world.ts` (`GUARD_POSTS`) |
| E10 | `LAMACHAUR_SOUTH` route, plus a play check outside the wall | Mission 25 | `routes.ts` |
| E11 | Validator for story 3 (`npm run check:story -- --story 3`), with V2's rules unchanged | Section 10 | `scripts/check-story.mjs` |
| E12 | The board's last column can be the culprit: `otherSuspect` makes its heading a button with a silhouette, `otherName` renames it ("Kestrel Event Supply" once c5 or c10 is found). A wrong accusation costs 15 minutes only in story 2 | Story 3's culprit is the outsiders, not a student; the board could only name a portrait column | `evidence.ts`, `main.ts`, `story.ts` (`OTHER_NAMED`), `campus.css` |
| E13 | `inside: N` on a `building` place: a spot N metres in through the main doorway, kept indoors | Mission 17 searches the Store's hall | `types.ts`, `missions.ts` (`resolve`) |
| E14 | `checkpoint` may carry `unlock`: the mission's own reward unlock, granted there instead of at the end | Mission 26: Jay's engine tune (the existing +1 engine level) must be felt in that mission's test drive | `types.ts`, `missions.ts` |
| E15 | `NpcDef.missions`: a character who is in the world only during those missions (hidden, with no collider, everywhere else and in free roam) | The KES supervisor and rigger appear in missions 25 and 30 without standing around campus all story | `types.ts`, `missions.ts` (`castFor`), `character/person.ts` (`hidden`) |
| E16 | Story 3's own `CUTSCENES` (Day 7 and the ending), a `rover` cutscene event (park or hide Rakshak-1) and camera entity, and `POWER_HOLD_MISSION` (story 2's backup-power rule made story data, so the lights stay on after mission 32's C6) | The fest opening, the blackout, the gate and the credits | `story.ts`, `story/v3/cutscenes.ts`, `main.ts` |
| E17 | The ending screen takes a story's own words (ui.ts `ending`); story 3 shows its title, outcome and clue cards found. Stories 1 and 2 keep theirs | Story 2's "Blackout at WRC" was hard-coded | `ui.ts`, `story.ts` (`ENDING_SCREEN`), `main.ts` |

**Done** (all seven days): E1, E2, E4 to E17. E6 is `catch?: boolean` on a bike or rover chase (Kalki within 4.2 m
stops it; reaching the route's end is a getaway, a heart and a retry); Sumit's story 2 bike is never caught. E7 is
`target: 'rover'` with Rakshak-1 from `rover.ts`. Also `START_AT`, `UNFINISHED`, area offsets and the
`NORTH_TO_WORKSHOPS` route (decision 88). E3 was not needed as a whole: story 2's features stay behind their
version checks, and story 3 brings its own data where they differ.

**No new step kinds, puzzle types or item models.** E6 and E7 add optional fields to `chase`, E8 adds a story-level
export, and E13 adds an optional field to a place; they are the only schema additions. Anything else that turns out
to be needed is added to this table first.

## 10. Validation for story 3 (to add in the implementation step; V2's checks stay exactly as they are)

`check-story.mjs` keeps every V2 rule for `--story 2` (the default). `--story 3` runs the same strict checks on
`src/campus/story/v3/`, plus:
- **R1:** exactly 35 missions plus the ending. `CHAPTERS` has 7 days of 5, in order, and each mission id appears once.
- **R2:** clues are exactly c1..c14. Each is found by exactly one step in the mission named in its `ClueDef`. No other
  clue IDs exist.
- **R3:** `accuse` appears only in M20. Every clue the accusation accepts is found in M1 to M17. Every clue a wrong
  accusation shows is found before M20.
- **R4:** every place name exists in the map (as for V2). No point or building from the excluded residence list is used.
- **R5:** no `realStaff` cast entries and no cast id `sumit`. No line contains "Sumit".
- **R6:** subtitle cards at most 2 sentences and 120 characters (as for V2). At most 3 cards per `talk`/`radio` step.
- **R7:** routes on mapped roads, with `LAMACHAUR_SOUTH` held to the 1 m rule.
- **R8:** time budget (a planning key, not a measurement: see "Measured time" below). A per-step estimate gives each
  mission a minimum. The check fails if:
  - the 35 missions estimate under 240 minutes, or
  - any one mission estimates under 4.5 minutes.

  It prints the per-day totals.
- **R9:** a day's clocks run forward; each sky fits its clock (dusk until about 8:30 PM, night from 7:30 PM to 4 AM,
  predawn and dawn on day 7); each mission has its day's weather (`DAY_WEATHER` in `chapters.ts`).
- **R10:** `inside` only in walk-in halls, 1 to 12 m in. Every indoor spot is also checked in play: on the hall's floor,
  with room around it (not under a rack or in a wall).
- **R11:** a checkpoint's `unlock` is that mission's own reward unlock; a character with `missions` appears only in
  those missions and is never talked to; `LAMACHAUR_SOUTH` lies within 1 m of the mapped road.
- **R12:** every cutscene step has shot data; its places are on the map, its cameras on real things, its speakers in
  the cast, its events known (main.ts `cutEvents`), its subtitles within the card rules.
- **R13:** `catch` only on the crew's bike or the rover; with all 35 built, the ending entry comes last and its last
  step is a cutscene that rolls the credits (the story finishes; no cliffhanger).
- **R14:** the campaign: milestones name real missions and known status values; dressing rows use registered props at
  map places; a transition for each of days 2 to 7 passes R12; the countdown runs down to 0 on fest day.
- **R15:** the optional content (section 7b) stays apart from the story:
  - side ids are `v3-side-*`, unique and outside the 35;
  - side activities have no unlocks, no Kalki placement, no clues, pins or board entries;
  - they use no step kind that could move the story (accusation, decision, choice, board, cutscene, riddle, race,
    run, chase, stealth);
  - only the four leads speak, and every card follows R6; quiz pools exist; drive routes pass R7;
  - the sprint has its own route (R7), three medals slowest last and its own ghost key;
  - 12 fest passes at map places;
  - campus-life rows, beats (every patrol status covered) and setup sounds use map places and known sounds (never the
    heart-loss knock);
  - Krishna Dai has one card per day within R6, and no fest text names Sumit.

  It prints the optional total apart from the main estimate.

Validation is never weakened to make data pass. A failing rule means the data is wrong.

**Measured time.** The 4-hour claim is accepted only when a real or scripted human-paced run of all 35 missions
measures at least 240 minutes of active play. Reading cards and menus are excluded. The R8 figure is a planning
budget, not the proof: it counts reading and over-credits chases and short drives.

`scripts/playtime-estimate.mjs` times each mission on the real map instead. It uses:
- travel by distance;
- route lengths at the rider's speed;
- the mini-games' own pacing.

On 2026-12-03 (QA) it gave **112 minutes of efficient active play**, plus about 17 minutes of reading; that is
about 170 to 210 minutes for a first-time player. The bot playthrough (`campus-test.mjs play low 3`) teleports, so
it proves every mission can be finished but measures nothing.

## 11. Risks and open decisions

- **K1, outside the wall: resolved for play on foot (Day 5).** Checked in play: the ground along Lamachaur Marg, the town
  frontages and the Guest House lane is walkable, the town buildings are drawn, and story 3 keeps the main gate open.
  Missions 22 and 25 are on foot outside. Kalki stays inside the wall, as Mama said in mission 5; driving out
  is untested and not used.
- **K2, Rakshak-1 has no model: resolved with the recommended fix (Day 7).** Rakshak-1 is a copy of `kalki.glb`
  (`buildKalkiCopy`) in rescue white with a red trim, with a sensor mast, dome and beacon drawn from primitives
  (`src/campus/rover.ts`). It fits the canon: Jay built both, and they share hubs (mission 13). No new model file.
  If a dedicated rover model is wanted later, only `rover.ts` changes.
- **K3, the crew's vehicles are motorbikes.** No van or truck model exists. Delivery motorbikes with a crate are both
  believable in Pokhara and already built (`Motorbike`). "The convoy" is Rakshak plus two bikes.
- **K4, the 4-hour target: open, and not met by the current content.** The map-timed estimate is about 112 minutes
  of efficient play, against R8's 258-minute budget. Reaching 240 minutes of real play needs about 60 to 120 more
  minutes of genuine content, roughly two to three more encounter phases in every mission. That is a content-production
  step, not a fix.
  - The QA pass added one phase where the story asked for it: mission 17's stealth exit.
  - The map limits chases: the mapped roads form one ring plus the gate road, so a chase cannot run much longer
    than its current route without new roads.
  - Add gameplay steps (collect, stealth, drive, puzzles) to the shortest missions, never dialogue or waiting.
- **K5, KES is invented.** Before release, check that no real Pokhara supplier trades as "Kestrel Event Supply",
  "K.E. Lights" or "KES Tent & Barrier"; rename everywhere if one does.
