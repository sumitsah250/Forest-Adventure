# WRC: SEVEN DAYS TO SHOWTIME: mission matrix

The 35 main missions of story 3, the mission ids, and the step plan for each. The canon (truth, cast, clues, places,
engine changes) is [STORY_V3_TECHFEST.md](STORY_V3_TECHFEST.md). Section numbers like "§6" below refer to that document.

If this file and the canon ever disagree, the canon wins. A title may be refined only if every reference to it changes
too: this file, the canon, the data and the `CHAPTERS` list.

**What the step plans use.**
- Only the step kinds, puzzle types and item models listed in §8.
- Every place name is checked against the registry (§5).
- Routes are existing exports of `src/campus/story/routes.ts`, plus `LAMACHAUR_SOUTH` (E10).
- `xz` values are only existing route points such as `BY_GUARD_ROOM`.

**Mission ids.** All start with `v3-`.

**Built: all seven days (missions 1-35) and the ending.** Their rows and step plans below are the data as built
(`src/campus/story/v3/missions.ts`), not the first plan, which changed during the build (clocks, some steps and
places).

**Cutscene ids.** `CutsceneId` is fixed to `C1`–`C10` and `M1_GATE`. Story 3 has its own `CUTSCENES` map under the
same ids, just as it reuses the clue ids (`src/campus/story/v3/cutscenes.ts`). Days 1 to 6 have none: each opens on
the standard mission intro. Day 7 and the ending use six (table at the end).

## Time estimate key

Rule R8 in the validator uses these numbers as a planning budget (minutes). They are generous for chases, drives and dialogue: see the map-timed estimate above the step plans.

| Step | Estimate |
|---|---|
| `cutscene`, `checkpoint`, `run` | 0 (not play) |
| `talk`, `radio`, `read` (at most 3 cards) | 0.25 |
| `kart` | 0.2 |
| `hold` | 0.3 |
| `choose` | 0.5 |
| `goto` (timed or across campus) | 1.0 |
| `collect`, per item | 0.8 (0.9 when spread over several buildings, 0.67 inside one building) |
| `stealth` | 2.0 with 2–3 drones, 2.5 with 4 |
| `puzzle` | `gauge` / `keypad` / `tuner` / `simon` / `bubble` 1.0; `switches` / `debug` 1.5; +0.5 with a `time` limit |
| `drive` | 1.0–2.0, by route length and time limit |
| `chase` | 2.5–3.0 |
| `board` | 1.0 |
| `accuse` | 3.0 |

## Master matrix

| # | id | Title | Lead | Clock | Sky | Weather | Main places | Clue | Est. min |
|---|---|---|---|---|---|---|---|---|---|
| **Day 1** | | **The Crash** · 7 days to Tech Fest | | | | | | | **34.0** |
| 1 | `v3-cold-start` | Cold Start | Jay | 10:20 PM | night | clear | WRC Ground, Automobile Workshop II | c1 | 6.7 |
| 2 | `v3-ghost-input` | Ghost Input | Asha | 10:50 PM | night | clear | Internet Zone, Department of Electronics and Computer Engineering | c2 | 6.8 |
| 3 | `v3-test-course` | Test Course | Lucia | 11:20 PM | night | clear | WRC Ground, Department of Civil Engineering | c3 | 6.8 |
| 4 | `v3-after-curfew` | After Curfew | Mama | 11:50 PM | night | clear | मोटरसाइकल पार्किङ्, Power House, Electrical Lab | c4 | 5.7 |
| 5 | `v3-unknown-vehicle` | Unknown Vehicle | crossover | 12:30 AM | night | clear | Automobile Workshop I, `RING_TO_GATE` | c5 | 8.2 |
| **Day 2** | | **The Missing Equipment** · 6 days to Tech Fest | | | | | | | **38.8** |
| 6 | `v3-missing-teeth` | Missing Teeth | Jay | 6:10 PM | dusk | clear | Machining Workshop, Welding/Fabrication Workshop, Sheet Metal Workshop, Automobile Workshop I, Automobile Workshop II | c8 | 8.0 |
| 7 | `v3-borrowed-credentials` | Borrowed Credentials | Asha | 7:00 PM | dusk | clear | Internet Zone | c6 | 6.8 |
| 8 | `v3-wrong-delivery` | The Wrong Delivery | Mama | 8:00 PM | night | clear | मोटरसाइकल पार्किङ्, Store, `TRIAL_ROUTE`, Hostel Guard Room | none | 7.3 |
| 9 | `v3-measure-twice` | Measure Twice | Lucia | 9:00 PM | night | clear | Civil Lab, WRC Ground, IOE fountain, WRC Auditorium, `GATE_ROAD` | c7 | 6.6 |
| 10 | `v3-one-vehicle` | One Vehicle, Three Stories | crossover | 10:30 PM | night | clear | `RING_EAST`, `NORTH_TO_WORKSHOPS`, Car Wash Garage, `RING_TO_GATE` | c10 | 10.1 |
| **Day 3** | | **System Failure** · 5 days to Tech Fest | | | | | | | **38.4** |
| 11 | `v3-dead-channel` | Dead Channel | Asha | 6:30 PM | dusk | drizzle | GNSS Receiver Test Station, BP Koirala Statue, WRC Information Board | none | 8.8 |
| 12 | `v3-backup` | The Backup Doesn't Lie | Asha | 7:40 PM | dusk | drizzle | Department of Electronics and Computer Engineering, Research and Innovation Centre (RIC) | c11 | 7.5 |
| 13 | `v3-unbalanced-load` | Unbalanced Load | Jay | 8:40 PM | night | drizzle | Machining Workshop, Department of Mechanical and Automobile Engineering, Automobile Workshop II, `RING_EAST` | c9 | 6.1 |
| 14 | `v3-load-bearing` | Load-Bearing | Lucia | 9:40 PM | night | drizzle | Department of Civil Engineering, WRC Ground, WRC Basketball Court, Volleyball Court | none | 6.0 |
| 15 | `v3-eyes-on-the-ring` | Eyes on the Ring | crossover | 11:00 PM | night | drizzle | WRC Parapet, WRC Auditorium, `RING_NORTH`, Hostel Guard Room | none | 10.0 |
| **Day 4** | | **The Altered Ground** · 4 days to Tech Fest | | | | | | | **38.0** |
| 16 | `v3-wrong-way-in` | Wrong Way In | Lucia | 6:00 PM | dusk | storm | WRC Parapet, WRC Ground, `NORTH_TO_WORKSHOPS`, Store | none | 7.0 |
| 17 | `v3-false-floor` | False Floor | Lucia | 7:10 PM | dusk | storm | Store, SOKES park | c13 | 9.0 |
| 18 | `v3-signal-jam` | Signal Jam | Asha | 8:20 PM | night | storm | Electrical Lab, Power House | none | 7.1 |
| 19 | `v3-decoy-run` | The Decoy Run | Jay | 9:30 PM | night | storm | Automobile Workshop II, Car Wash Garage, Automobile Workshop I, `RING_EAST`, `RING_NORTH` | none | 6.2 |
| 20 | `v3-map-on-the-table` | The Map on the Table | crossover | 10:45 PM | night | storm | Automobile Workshop II, Hostel Guard Room, Department of Civil Engineering, Research and Innovation Centre (RIC) | (accusation) | 8.9 |
| **Day 5** | | **The Night Guard** · 3 days to Tech Fest | | | | | | | **34.9** |
| 21 | `v3-night-register` | Night Register | Mama | 7:00 PM | dusk | clear | Store, मोटरसाइकल पार्किङ्, Hostel Guard Room | c12 | 6.1 |
| 22 | `v3-second-key` | The Second Key | Mama | 8:10 PM | night | clear | WRC Guest House | none | 6.1 |
| 23 | `v3-crate-on-wheels` | Crate on Wheels | Jay | 9:20 PM | night | clear | Car Wash Garage, `RING_TO_GATE` | none | 7.9 |
| 24 | `v3-temporary-works` | Temporary Works | Lucia | 10:30 PM | night | clear | WRC Ground, `GATE_ROAD`, IOE fountain, मोटरसाइकल पार्किङ् | c14 | 7.3 |
| 25 | `v3-familiar-faces` | Familiar Faces | crossover | 11:40 PM | night | clear | Thakali Restaurant, Shahi Khaja Ghar | none | 7.6 |
| **Day 6** | | **The Heist Plan** · 2 days to Tech Fest | | | | | | | **38.8** |
| 26 | `v3-counterbuild` | Counterbuild | Jay | 6:00 PM | dusk | drizzle | Store, Machining Workshop, Automobile Workshop II, `TRIAL_ROUTE` | none | 5.9 |
| 27 | `v3-clean-signal` | Clean Signal | Asha | 7:10 PM | dusk | drizzle | Electrical Lab, Department of Electronics and Computer Engineering | none | 7.9 |
| 28 | `v3-secure-the-exit` | Secure the Exit | Mama | 8:20 PM | night | drizzle | `GATE_ROAD`, Store, मोटरसाइकल पार्किङ्, Hostel Guard Room, `NORTH_TO_WORKSHOPS` | none | 6.6 |
| 29 | `v3-false-alarm` | False Alarm | crossover | 9:30 PM | night | drizzle | Car Wash Garage, Volleyball Court, `NORTH_TO_WORKSHOPS`, `RING_TO_INSIDE_GATE` | none | 9.8 |
| 30 | `v3-breakout` | Breakout | crossover | 10:45 PM | night | drizzle | Civil Lab, GNSS Receiver Test Station, `ESCAPE`, Automobile Workshop II | none | 8.6 |
| **Day 7** | | **Tech Fest** · Tech Fest today | | | | | | | **35.2** |
| 31 | `v3-doors-open` | Doors Open | crossover | 5:50 AM | predawn | clear | WRC Ground, WRC Auditorium | none | 7.7 |
| 32 | `v3-lights-out` | Lights Out | Asha | 6:15 AM | predawn | clear | Electrical Lab, Power House | none | 6.8 |
| 33 | `v3-hold-the-ground` | Hold the Ground | Lucia | 6:35 AM | dawn | clear | WRC Ground, GNSS Receiver Test Station, WRC First Aid | none | 6.7 |
| 34 | `v3-convoy-intercept` | Convoy Intercept | Jay | 6:50 AM | dawn | clear | `NORTH_TO_WORKSHOPS`, `WORKSHOPS_TO_GATE_CORNER` | none | 7.7 |
| 35 | `v3-last-call` | Last Call | Mama | 7:10 AM | dawn | clear | IOE fountain, `RING_NORTH` | none | 6.3 |
| | | | | | | | | **Total (R8 budget)** | **258.2** |

Ending entry: `v3-showtime`, 7:30 AM, dawn, WRC Ground: C10, the four of them, then the credits (C5). It is not counted.

The "Est. min" column is the validator's R8 **budget** from the per-step key below (it was 246.0 when everything was still
a plan). It is not a measurement:
- it counts reading the cards as play;
- it credits every chase 2.5 to 3 minutes, though the routes take 30 to 60 s at the rider's speed;
- it gives every drive and goto a flat minute, whatever the distance.

**Timed on the map (QA, 2026-12-03, `node scripts/playtime-estimate.mjs`).** This resolves every objective on the real
map and walks a player through the 35 missions in order. Travel is the distance x 1.3, at 4.2 m/s on foot or
10 m/s in Kalki. Puzzles follow their mini-games' pacing, x 1.3 for misses. Chases run along their route at the
rider's speed and drives along theirs, and reading is counted apart.

| Day | 1 | 2 | 3 | 4 | 5 | 6 | 7 | Total |
|---|---|---|---|---|---|---|---|---|
| Active play, min | 14.7 | 18.1 | 16.0 | 16.9 | 14.1 | 18.4 | 14.0 | **112.2** |

That is 3.2 minutes a mission on an efficient path, plus about 17 minutes of reading. A first-time player who looks
around, misses jumps and retries a stealth or a chase plausibly takes 1.5 to 1.9 times as long: about 170 to 210
minutes of active play. **The 240-minute target is not met by the current content** (canon §11, K4). Only a
human-paced run measures it.

## Step plans

One line per step, in order. Clues are in **bold**. "(E6)", "(E7)" and so on mark a step that needs that engine
change (canon §9). Days 1 to 6 are generated from the data. Items (`collect`) and devices (`hold`, `puzzle`, `stealth`)
sit 1.8 m further along the wall than their `beside`; people (`talk`, `run`) and `goto` spots do not.

### Day 1: The Crash

**1 Cold Start** (Jay). 10:20 PM, night, clear; par 330 s. Unlocks `kalki`. Kalki starts at its home spot.
1. `talk` raju.
2. `kart`.
3. `goto` WRC Ground, time 150.
4. `collect` 3: Drive control module (`module`) at WRC Ground; Steering actuator (`part`) at WRC Ground; Nav module bracket (`part`) at WRC Ground: **c1**.
5. `radio` raju.
6. `goto` Automobile Workshop II, time 120.
7. `puzzle` gauge at Automobile Workshop II: "Raise the lift".
8. `hold` 2 s at Automobile Workshop II: "Drive module socket".
9. `talk` raju.

**2 Ghost Input** (Asha). 10:50 PM, night, clear; par 360 s.
1. `radio` asha.
2. `goto` Internet Zone, time 150.
3. `talk` asha at Internet Zone.
4. `puzzle` debug at Internet Zone: "decode.c: why are the times missing?".
5. `read` "Drive module log, last minute": **c2**.
6. `talk` asha.
7. `stealth` to Department of Electronics and Computer Engineering past 2 drones, `auto`.
8. `puzzle` tuner at Department of Electronics and Computer Engineering: "Scan for the stray band".
9. `radio` mitra.

**3 Test Course** (Lucia). 11:20 PM, night, clear; par 330 s.
1. `radio` asha.
2. `talk` pema at WRC Ground.
3. `collect` 4, time 150: Barrier peg (`gnss`) at WRC Ground; Barrier peg (`gnss`) at WRC Ground; Barrier peg (`gnss`) at WRC Ground; Barrier peg (`gnss`) at WRC Ground.
4. `puzzle` bubble at WRC Ground: "Sight the line".
5. `hold` 2 s at WRC Ground: "Drag marks".
6. `read` "Barrier check".
7. `goto` Department of Civil Engineering, time 120.
8. `read` "Setup plan · Revision C": **c3**.
9. `talk` pema at Department of Civil Engineering.

**4 After Curfew** (Mama). 11:50 PM, night, clear; par 360 s.
1. `talk` bahadur.
2. `goto` मोटरसाइकल पार्किङ्, time 180.
3. `hold` 2 s at मोटरसाइकल पार्किङ्: "Bike rows".
4. `talk` raju at Power House.
5. `radio` bahadur.
6. `collect` 2: Battery pack (`toolbox`) at Power House; Battery pack (`toolbox`) at Power House.
7. `goto` Electrical Lab, time 90.
8. `radio` bahadur.
9. `talk` bahadur at `BY_GUARD_ROOM`.
10. `read` "Night register, main gate": **c4**.
11. `talk` bahadur at `BY_GUARD_ROOM`.

**5 Unknown Vehicle** (crossover). 12:30 AM, night, clear; par 420 s. Unlocks `board`.
1. `radio` bahadur.
2. `radio` raju.
3. `stealth` to Automobile Workshop I past 2 drones, `auto`.
4. `checkpoint`.
5. `kart`.
6. `chase` `RING_TO_GATE`, time 150, speed 12, the crew rider (gets away).
7. `radio` bahadur.
8. `collect` 1: Torn crate tag (`evidence`) at `RING_TO_INSIDE_GATE`'s last point: **c5**.
9. `talk` bahadur at `BY_GUARD_ROOM`.
10. `radio` asha.
11. `radio` pema.
12. `board`.

### Day 2: The Missing Equipment

**6 Missing Teeth** (Jay). 6:10 PM, dusk, clear; par 420 s. Unlocks `grip`.
1. `talk` raju.
2. `collect` 4, time 210, 2 drones: Drive sprocket (`part`) at Machining Workshop; Wheel bearings (`part`) at Welding/Fabrication Workshop; Gear selector fork (`part`) at Sheet Metal Workshop; Chain tensioner (`part`) at Automobile Workshop I.
3. `checkpoint`.
4. `read` "Workshop key log": **c8**.
5. `talk` raju.
6. `puzzle` gauge at Automobile Workshop II: "Seat the sprocket".
7. `puzzle` switches at Automobile Workshop II: "Selector mode 10".
8. `hold` 2.5 s at Automobile Workshop II: "Gearbox".
9. `radio` raju.

**7 Borrowed Credentials** (Asha). 7:00 PM, dusk, clear; par 390 s.
1. `radio` asha.
2. `goto` Internet Zone, time 150.
3. `talk` asha at Internet Zone.
4. `puzzle` keypad at Internet Zone: "Cabinet code".
5. `read` "Sign-in server": **c6**.
6. `radio` mitra.
7. `collect` 1, time 90, 2 drones: USB stick on PC-07 (`usb`) at Internet Zone.
8. `puzzle` debug at Internet Zone: "copy.sh: what did it take?".
9. `read` "Copied folders".
10. `talk` asha.

**8 The Wrong Delivery** (Mama). 8:00 PM, night, clear; par 400 s.
1. `talk` bahadur at मोटरसाइकल पार्किङ्.
2. `read` "Delivery manifest".
3. `choose` bahadur: "What is wrong with this delivery?"
4. `talk` bahadur.
5. `goto` Store, time 120.
6. `checkpoint`.
7. `kart`.
8. `chase` `TRIAL_ROUTE`, time 150, speed 11.5, the crew rider (gets away).
9. `radio` bahadur.
10. `collect` 2: Blank KES delivery notes (`evidence`) at Hostel Guard Room; Fest volunteer wristbands (`evidence`) at Hostel Guard Room.
11. `talk` bahadur.

**9 Measure Twice** (Lucia). 9:00 PM, night, clear; par 400 s.
1. `talk` pema at Civil Lab.
2. `collect` 3, time 180: Course barrier (`panel`) at WRC Ground; Stall frame (`panel`) at IOE fountain; Stage barrier (`panel`) at WRC Auditorium (outside: wall).
3. `puzzle` bubble at IOE fountain: "Sight the cones".
4. `radio` pema.
5. `kart`.
6. `drive` `GATE_ROAD`, time 45.
7. `goto` Department of Civil Engineering, time 150.
8. `read` "Committee file": **c7**.
9. `talk` pema at Department of Civil Engineering.

**10 One Vehicle, Three Stories** (crossover). 10:30 PM, night, clear; par 540 s. Unlocks `boost`.
1. `radio` asha.
2. `radio` mitra.
3. `kart`.
4. `drive` `RING_EAST`, time 55.
5. `checkpoint`.
6. `chase` `NORTH_TO_WORKSHOPS`, time 160, speed 12, the crew rider (gets away).
7. `radio` raju.
8. `checkpoint`.
9. `stealth` to Car Wash Garage past 3 drones, `auto`.
10. `hold` 2.5 s at Car Wash Garage: "Crate".
11. `read` "Crate KES-07": **c10**.
12. `radio` asha.
13. `checkpoint`.
14. `kart`.
15. `drive` `RING_TO_GATE`, time 95, `pursuer`.
16. `talk` bahadur at `BY_GUARD_ROOM`.

### Day 3: System Failure

**11 Dead Channel** (Asha). 6:30 PM, dusk, drizzle; par 450 s.
1. `radio` asha.
2. `goto` GNSS Receiver Test Station, time 150.
3. `puzzle` tuner at GNSS Receiver Test Station: "Bearing one".
4. `radio` asha.
5. `radio` pema.
6. `goto` BP Koirala Statue, time 75.
7. `puzzle` gauge at BP Koirala Statue: "Bearing two".
8. `radio` mitra.
9. `stealth` to WRC Information Board past 3 drones, `auto`.
10. `puzzle` simon at WRC Information Board: "Wake the relay".
11. `hold` 2.5 s at WRC Information Board: "Hidden relay".
12. `read` "Relay log".
13. `radio` asha.

**12 The Backup Doesn't Lie** (Asha). 7:40 PM, dusk, drizzle; par 420 s.
1. `talk` asha.
2. `stealth` to Department of Electronics and Computer Engineering past 3 drones, `auto`.
3. `puzzle` switches at Department of Electronics and Computer Engineering, time 75: "Backup slot 22".
4. `read` "Backup: devices on the project share": **c11**.
5. `read` "shortlist.txt, saved by KES-LAPTOP-2".
6. `collect` 1, time 45, 1 drone: Backup drive (`usb`) at Department of Electronics and Computer Engineering.
7. `goto` Research and Innovation Centre (RIC), time 75.
8. `talk` asha.
9. `radio` raju.

**13 Unbalanced Load** (Jay). 8:40 PM, night, drizzle; par 400 s. Kalki starts at its home spot.
1. `talk` raju.
2. `collect` 2, time 150: Spare hub (`part`) at Machining Workshop; Balance weights (`part`) at Department of Mechanical and Automobile Engineering.
3. `puzzle` gauge at Automobile Workshop II: "Press the bearings".
4. `hold` 2 s at Automobile Workshop II: "Wheel balancer".
5. `kart`.
6. `drive` `RING_EAST`, time 50.
7. `radio` raju.
8. `goto` Automobile Workshop II, time 75.
9. `read` "Rakshak's wheel nuts": **c9**.
10. `talk` raju.

**14 Load-Bearing** (Lucia). 9:40 PM, night, drizzle; par 380 s.
1. `talk` pema at Department of Civil Engineering.
2. `collect` 4, fading in the rain: Stall frame pin (`part`) at WRC Ground; Stall frame pin (`part`) at WRC Ground; Stall frame pin (`part`) at WRC Basketball Court; Orange survey flag (`evidence`) at Volleyball Court.
3. `puzzle` bubble at Volleyball Court: "Sight the flags".
4. `read` "Lucia's field book".
5. `hold` 2 s at WRC Basketball Court: "Stall frame".
6. `choose` pema: "What is a 4.2 m lane through the stalls for?"
7. `talk` pema.
8. `radio` bahadur.

**15 Eyes on the Ring** (crossover). 11:00 PM, night, drizzle; par 560 s.
1. `radio` bahadur.
2. `goto` WRC Parapet, time 120.
3. `hold` 4 s at WRC Parapet: "Lucia's level".
4. `radio` mitra.
5. `radio` pema.
6. `stealth` to WRC Auditorium (outside: wall) past 2 drones, `auto`.
7. `checkpoint`.
8. `kart`.
9. `chase` `RING_NORTH`, time 150, speed 12, the crew rider (gets away).
10. `radio` bahadur.
11. `checkpoint`.
12. `stealth` to Hostel Guard Room past 3 drones, `auto`.
13. `talk` bahadur.
14. `radio` asha.
15. `radio` raju.

### Day 4: The Altered Ground

**16 Wrong Way In** (Lucia). 6:00 PM, dusk, storm; par 420 s.
1. `talk` pema at WRC Parapet.
2. `collect` 3, fading in the rain: Tyre tracks (`evidence`) at WRC Parapet; Tyre tracks (`evidence`) at WRC Parapet; Tyre tracks (`evidence`) at WRC Ground.
3. `puzzle` bubble at WRC Parapet: "Sight the cut".
4. `talk` pema.
5. `kart`.
6. `drive` `NORTH_TO_WORKSHOPS`, time 90.
7. `hold` 2 s at Store: "Store yard barrier".
8. `read` "Store yard".
9. `radio` pema.
10. `radio` raju.

**17 False Floor** (Lucia). 7:10 PM, dusk, storm; par 380 s.
1. `stealth` to Store past 2 drones, `auto`.
2. `talk` pema at Store.
3. `collect` 3: Crate of barrier feet (`toolbox`) at Store (4 m inside); Case of light stands (`toolbox`) at Store (6.5 m inside); Pallet, far too heavy (`toolbox`) at Store (8 m inside).
4. `hold` 2.5 s at Store (8 m inside): "Heavy pallet".
5. `puzzle` keypad at Store (8 m inside): "Box latch".
6. `read` "Staging list, under the false floor": **c13**.
7. `talk` pema.
8. `hold` 2 s at Store (8 m inside): "Pallet boards", laid back as they were (added in QA, decision 94).
9. `stealth` out across the Store yard to SOKES park past 3 drones, `auto` (added in QA: "They must not know we were here").
10. `radio` asha.

**18 Signal Jam** (Asha). 8:20 PM, night, storm; par 430 s.
1. `radio` asha.
2. `collect` 1, time 150: Direction-finding antenna (`part`) at Electrical Lab.
3. `puzzle` tuner at Electrical Lab: "Find the jammer".
4. `radio` mitra.
5. `stealth` to Power House past 3 drones, `auto`.
6. `checkpoint`.
7. `puzzle` switches at Power House, time 80, door cut: "Isolate circuit 21".
8. `hold` 2.5 s at Power House: "Jammer".
9. `read` "Jammer test log".
10. `radio` asha.

**19 The Decoy Run** (Jay). 9:30 PM, night, storm; par 380 s. Kalki starts at its home spot.
1. `talk` raju.
2. `kart`.
3. `collect` 3, time 100: Hazard beacon (`torch`) at Automobile Workshop II; Hazard beacon (`torch`) at Car Wash Garage; Hazard beacon (`torch`) at Automobile Workshop I.
4. `checkpoint`.
5. `drive` `RING_EAST`, time 60, `pursuer` (45 before QA: the clock runs from the step, so the drive to the road counts).
6. `radio` asha.
7. `drive` `RING_NORTH`, time 55, `pursuer`.
8. `radio` pema.
9. `talk` bahadur.
10. `radio` raju.

**20 The Map on the Table** (crossover). 10:45 PM, night, storm; par 520 s.
1. `radio` asha.
2. `kart`.
3. `collect` 3, time 240: Unbolted bracket (`part`) at Automobile Workshop II; Torn crate tag (`evidence`) at Hostel Guard Room; Orange survey flags (`evidence`) at Department of Civil Engineering.
4. `goto` Research and Innovation Centre (RIC), time 150.
5. `talk` raju at Research and Innovation Centre (RIC).
6. `talk` pema at Research and Innovation Centre (RIC).
7. `talk` bahadur at Research and Innovation Centre (RIC).
8. `accuse`: name the outsiders' column (canon §6).
9. `choose` asha: "What were all these incidents for?"
10. `talk` asha.
11. `talk` bahadur.
12. `radio` mitra.

### Day 5: The Night Guard

**21 Night Register** (Mama). 7:00 PM, dusk, clear; par 420 s.
1. `talk` bahadur.
2. `kart`.
3. `goto` `BY_GUARD_ROOM`, time 150.
4. `hold` 3 s at `BY_GUARD_ROOM`: "Gate camera".
5. `read` "Gate camera, night stills".
6. `collect` 2, time 150: Store yard delivery log (`book`) at Store; Parking chit book (`book`) at मोटरसाइकल पार्किङ्.
7. `goto` Hostel Guard Room, time 150.
8. `read` "Three registers, side by side".
9. `choose` bahadur: "Which entries belong to the same man?"
10. `read` "Mama's note": **c12**.
11. `talk` bahadur.
12. `radio` asha.

**22 The Second Key** (Mama). 8:10 PM, night, clear; par 420 s.
1. `radio` bahadur.
2. `goto` WRC Guest House, time 180.
3. `talk` krishna at WRC Guest House.
4. `run` krishna to WRC Guest House.
5. `stealth` to WRC Guest House past 3 drones, `auto`.
6. `collect` 2: Fresh key on a KES ring (`evidence`) at WRC Guest House; KES visitor slip (`evidence`) at WRC Guest House.
7. `choose` krishna: "How did they get a key to this gate?"
8. `talk` krishna.
9. `radio` bahadur.

**23 Crate on Wheels** (Jay). 9:20 PM, night, clear; par 460 s.
1. `talk` raju.
2. `stealth` to Car Wash Garage past 3 drones, `auto`.
3. `checkpoint`.
4. `collect` 2: Crate of hire tools (`toolbox`) at Car Wash Garage (4 m inside); Nav module, packed in foam (`module`) at Car Wash Garage (7 m inside).
5. `hold` 2.5 s at Car Wash Garage (7.5 m inside): "Clone rig".
6. `radio` asha.
7. `checkpoint`.
8. `kart`.
9. `drive` `RING_TO_GATE`, time 75, `pursuer`.
10. `talk` raju at `BY_GUARD_ROOM`.
11. `read` "Nav module".
12. `puzzle` gauge at `BY_GUARD_ROOM`: "Straighten the pins".
13. `talk` raju.

**24 Temporary Works** (Lucia). 10:30 PM, night, clear; par 440 s.
1. `talk` pema at WRC Ground.
2. `collect` 2: Sandbags on a barrier foot (`sandbag`) at WRC Ground; Sandbags on a barrier foot (`sandbag`) at WRC Ground.
3. `read` "Under the sandbags".
4. `puzzle` bubble at WRC Ground: "Sight the lane".
5. `kart`.
6. `drive` `GATE_ROAD`, time 65 (40 before QA: about 45 s were needed counting the drive to the road).
7. `collect` 2, time 90: Barrier footing (`part`) at IOE fountain; Barrier footing (`part`) at मोटरसाइकल पार्किङ्.
8. `read` "Footing check": **c14**.
9. `hold` 2 s at मोटरसाइकल पार्किङ्: "Barrier footing".
10. `radio` pema.
11. `radio` bahadur.

**25 Familiar Faces** (crossover). 11:40 PM, night, clear; par 480 s.
1. `radio` bahadur.
2. `stealth` to Thakali Restaurant past 2 drones, `auto`.
3. `radio` mitra.
4. `run` kedar to `LAMACHAUR_SOUTH[2]` (Lamachaur Marg).
5. `collect` 1: Dropped receipt (`evidence`) at `LAMACHAUR_SOUTH[1]` (Lamachaur Marg).
6. `stealth` to Shahi Khaja Ghar past 2 drones, `auto`.
7. `hold` 4 s at Shahi Khaja Ghar: "Phone recorder".
8. `read` "What he said on the phone".
9. `read` "Dropped receipt".
10. `radio` asha.
11. `goto` `BY_GUARD_ROOM`, time 60.
12. `talk` bahadur at `BY_GUARD_ROOM`.

### Day 6: The Heist Plan

**26 Counterbuild** (Jay). 6:00 PM, dusk, drizzle; par 400 s. Unlocks `engine`. Kalki starts at its home spot.
1. `talk` raju.
2. `collect` 2, time 180: Fuel pump (`part`) at Store; Injector set (`part`) at Machining Workshop.
3. `puzzle` gauge at Automobile Workshop II: "Seat the injectors".
4. `puzzle` tuner at Automobile Workshop II: "Tune the mixture".
5. `checkpoint`, granting the reward unlock `engine` here (E14).
6. `radio` raju.
7. `kart`.
8. `drive` `TRIAL_ROUTE`, time 70.
9. `radio` raju.

**27 Clean Signal** (Asha). 7:10 PM, dusk, drizzle; par 440 s.
1. `talk` asha.
2. `collect` 1, time 120: Shielded cable drum (`part`) at Electrical Lab.
3. `stealth` to Department of Electronics and Computer Engineering past 3 drones, `auto`.
4. `puzzle` simon at Department of Electronics and Computer Engineering, time 70: "Pair the override".
5. `collect` 2, time 60, 2 drones: Tripped breaker (`breaker`) at Department of Electronics and Computer Engineering; Tripped breaker (`breaker`) at Department of Electronics and Computer Engineering.
6. `read` "Pairing log".
7. `radio` asha.
8. `radio` mitra.

**28 Secure the Exit** (Mama). 8:20 PM, night, drizzle; par 440 s.
1. `talk` bahadur at `BY_GUARD_ROOM`.
2. `kart`.
3. `drive` `GATE_ROAD`, time 45.
4. `choose` bahadur: "Where do the volunteers stand on fest morning?"
5. `collect` 3, time 200: Post radio (`torch`) at Store; Post radio (`torch`) at मोटरसाइकल पार्किङ्; Post radio (`torch`) at Hostel Guard Room.
6. `checkpoint`.
7. `radio` mitra.
8. `drive` `NORTH_TO_WORKSHOPS`, time 85, `pursuer`.
9. `radio` bahadur.

**29 False Alarm** (crossover). 9:30 PM, night, drizzle; par 600 s.
1. `radio` asha.
2. `kart`.
3. `collect` 1, time 90: Rakshak's spare tracker (`relay`) at Car Wash Garage.
4. `radio` pema.
5. `stealth` to Volleyball Court past 2 drones, `auto`.
6. `hold` 2 s at Volleyball Court: "Tarp".
7. `read` "Under the tarp".
8. `radio` raju.
9. `checkpoint`.
10. `chase` `NORTH_TO_WORKSHOPS`, time 160, speed 12, the crew rider (gets away).
11. `radio` asha.
12. `choose` raju: "They know someone is on to them. What now?"
13. `drive` `RING_TO_INSIDE_GATE`, time 80, `pursuer`.
14. `talk` bahadur at `BY_GUARD_ROOM`.

**30 Breakout** (crossover). 10:45 PM, night, drizzle; par 600 s.
1. `radio` pema.
2. `radio` asha.
3. `goto` Civil Lab, time 90.
4. `radio` bahadur.
5. `run` dipak to GNSS Receiver Test Station.
6. `stealth` to Civil Lab past 2 drones, `auto`.
7. `talk` pema at Civil Lab (6 m inside).
8. `puzzle` switches at Civil Lab (2 m inside): "Yard floods off".
9. `run` pema to Civil Lab.
10. `checkpoint`.
11. `radio` raju.
12. `kart`.
13. `drive` `ESCAPE`, time 80, `pursuer`.
14. `talk` pema at Automobile Workshop II.
15. `read` "Lucia's recording".
16. `radio` asha.
17. `radio` bahadur.

### Day 7: Tech Fest

**31 Doors Open** (crossover). 5:50 AM, predawn, clear; par 420 s.
1. `cutscene` C7.
2. `talk` pema at WRC Ground.
3. `collect` 2, time 120: Stall light (`torch`) at WRC Ground; Stall light (`torch`) at WRC Ground.
4. `radio` bahadur.
5. `radio` mitra.
6. `stealth` to WRC Auditorium (outside: wall) past 2 drones, `auto`.
7. `collect` 2, time 90: Smoke canister (`cube`) at WRC Auditorium (outside: wall); Smoke canister (`cube`) at WRC Auditorium (outside: wall).
8. `puzzle` simon at WRC Auditorium (outside: wall), time 60: "Stop the timer".
9. `radio` asha.

**32 Lights Out** (Asha). 6:15 AM, predawn, clear; par 420 s.
1. `cutscene` C8.
2. `radio` asha.
3. `checkpoint`.
4. `collect` 1, time 120: Spare main fuse (`part`) at Electrical Lab.
5. `stealth` to Power House past 3 drones, `auto`.
6. `puzzle` debug at Power House, time 75: "changeover.c: why will the main breaker not close?".
7. `hold` 2 s at Power House: "Main breaker".
8. `cutscene` C6.
9. `puzzle` tuner at Power House: "Fest PA channel".
10. `radio` mitra.
11. `radio` asha.

**33 Hold the Ground** (Lucia). 6:35 AM, dawn, clear; par 420 s.
1. `run` dipak to WRC Ground.
2. `talk` pema at WRC Ground.
3. `collect` 3, time 120: Sandbags for a barrier foot (`sandbag`) at WRC Ground; Sandbags for a barrier foot (`sandbag`) at WRC Ground; Sandbags for a barrier foot (`sandbag`) at WRC Ground.
4. `run` pema to WRC Ground.
5. `stealth` to WRC Ground past 2 drones, `auto`.
6. `hold` 2 s at WRC Ground: "Barrier pin".
7. `run` dipak to GNSS Receiver Test Station.
8. `choose` pema: "The lane is shut. Where do the visitors go now?"
9. `goto` WRC First Aid, time 90.
10. `radio` raju.

**34 Convoy Intercept** (Jay). 6:50 AM, dawn, clear; par 480 s.
1. `radio` raju.
2. `kart`.
3. `chase` `NORTH_TO_WORKSHOPS`, time 160, speed 12.5, the crew rider (gets away).
4. `radio` pema.
5. `collect` 1: Thrown crate: GNSS kit and demo boards (`toolbox`) at `NORTH_TO_WORKSHOPS`'s last point (by the Car Wash Garage).
6. `checkpoint`.
7. `radio` asha.
8. `chase` `WORKSHOPS_TO_GATE_CORNER`, time 90, speed 10.5, Rakshak-1 (E7), `catch`: must be stopped (E6).
9. `radio` asha.
10. `radio` raju.

**35 Last Call** (Mama). 7:10 AM, dawn, clear; par 480 s.
1. `run` kedar to IOE fountain.
2. `radio` bahadur.
3. `radio` pema.
4. `kart`.
5. `chase` `RING_NORTH`, time 120, speed 12, the crew rider, `catch`: must be stopped (E6).
6. `radio` raju.
7. `checkpoint`.
8. `goto` `BY_GUARD_ROOM`, time 150.
9. `talk` bahadur at `BY_GUARD_ROOM`.
10. `hold` 3 s at `BY_GUARD_ROOM`: "Gate camera".
11. `run` kedar to `RING_TO_INSIDE_GATE`'s last point.
12. `cutscene` C9.
13. `collect` 1: KES case: two prototype boards (`toolbox`) at `RING_TO_INSIDE_GATE`'s last point.
14. `read` "In his jacket".
15. `talk` bahadur.

### Ending

**Showtime** (`v3-showtime`). 7:30 AM, dawn; par 300 s. Unlocks `hero`. Not counted in MISSION_COUNT or the time estimate.
1. `cutscene` C10.
2. `talk` raju at WRC Ground.
3. `talk` asha at WRC Ground.
4. `talk` pema at WRC Ground.
5. `talk` bahadur.
6. `cutscene` C5.

## Optional Tech Fest activities (not counted)

Canon §7b. They are kept apart from the 35 and run by the same runner at `SIDE_BASE + i`.
- They are never needed for the ending and never move the story, the day or the evidence.
- They cover about 20 minutes by the key above, and that time is **not** in the main budget or the map-timed estimate.
- Each pays the listed reward on its first clear and 40% on a replay. None has an unlock.

| id | Title | Lead | Main places | Steps | Coins / XP |
|---|---|---|---|---|---|
| `v3-side-demo` | Robotics Demo Rehearsal | Jay | WRC Ground, ring road | talk, `simon` 5, `bubble`, checkpoint, kart, drive `DEMO_COURSE` 40 s, radio | 160 / 120 |
| `v3-side-workshop` | Workshop Skill Challenge | (none) | Car Wash Garage (inside), Internet Zone | goto, `gauge` 4 hits, checkpoint, `debug` 120 s | 140 / 100 |
| `v3-side-soundcheck` | Stage Sound Check | Asha | WRC Auditorium (outside wall) | talk, hold, `tuner`, `simon` 6, talk | 150 / 110 |
| `v3-side-booths` | Booth Setup Rush | Lucia | WRC Ground | talk, collect 5 in 150 s, hold, talk | 150 / 110 |
| `v3-side-courts` | Courtside Lights | Mama | Basketball Court, Volleyball Court | talk, collect 3, `switches` (11), talk | 150 / 110 |
| `v3-side-quiz-*` (7) | Department Challenge Board | (stall) | Civil, Electrical, Computer, Mechanical, Geomatics, Science, Library | `quiz` from the department's pool, 3 right | 90 / 60 each |

Also optional, outside the runner:
- **Kalki Tech Fest Sprint:** `FEST_SPRINT`, 10 rings, with medals at 35, 42 and 52 s. It has its own best and ghost.
- **Fest Pass Hunt:** 12 passes at 20 coins each, plus 300 for all 12.

## Cutscenes (story 3's own `CUTSCENES` map)

As built. The first plan (C1 to C6 in days 1 to 6) was dropped: those missions open on the standard intro.

| id | Where | What happens |
|---|---|---|
| C7 | mission 31, first step | The gate opens on fest morning, visitors stream in, Rakshak on its stand, a KES camera drone behind the auditorium |
| C8 | mission 32, first step | The campus blackout at 6:15; the town beyond the wall stays lit |
| C6 | mission 32, after the breaker | The lights come back block by block and the fest PA crackles on (the power then stays on: `POWER_HOLD_MISSION`) |
| C9 | mission 35 | Mama swings the main gate shut, slowly, on the man who signs as Kedar |
| C10 | ending, first step | Sunrise over the fest, the gate open again, Rakshak back on its stand |
| C5 | ending, last step | The credits over WRC Ground |

Each cutscene uses the existing events (canon §8) and camera anchors on registry places or entities, plus one new
event, `rover` (park Rakshak-1 at a place, or hide it). C1 to C4, C10's v2 meaning and `M1_GATE` are not used.

## Recommended build order

The user's later prompts take precedence over this order.

1. **Engine generalisation (E1–E5, E8, E9, E11 skeleton).** Done with step 3: story 3 was selectable from its first
   built missions, and the plan (`PLAN` in `chapters.ts`) stands in for the stubs.
2. **Data and cast.** Done: CAST, NPCS, CLUES, `PLAN`, text.
3. **Day 1 and Day 2** fully playable. Done (decision 88).
4. **Day 3 and Day 4,** including the board and accusation. Done (decision 89, engine changes E12 and E13).
5. **Day 5 and Day 6,** including E10 / K1 outside the wall. Done (decision 90, engine changes E10, E14 and E15). A
   catchable rider (the rest of E6) was not needed: every Day 5-6 rider still gets away; it moves to Day 7.
6. **Day 7,** with E7 (Rakshak), cutscenes and the ending. Done (decision 91: E6 completed, E7, E16 and E17).
7. **Timing.** A measured playthrough, then par times, then the R8 estimate replaced by measured minutes.
