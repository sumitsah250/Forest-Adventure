# Matching the campus to the tour video (2026-12-23)

The user asked: take frames from their campus tour video and make every building it shows match it: textures,
details, and where things stand round them (benches, bins, boards, poles, planters...), the way the RIC, the
Administration and Civil (B block) were matched before. Roads, kerbs and footpaths too. Poly Haven (CC0) materials
and textures may be used wherever they help. Work one building at a time.

Video: "I.O.E, Paschimanchal Campus ... Pokhara Lamachaur TOUR", 10:04, overcast monsoon day, wide action camera
(fisheye-like; vertical FOV about 90-100 degrees, straight lines bow near the edges). Colours are fairly natural
(overcast), slightly saturated greens.

## Material (all under C:/Users/sumit/AppData/Local/Temp/claude/s/925657636221/scratchpad)

- `video/tour.mp4` the video (1080p, AV1). `video/frames/fNNNN.jpg` 1280 px frames, one every 2 s: frame N is at
  second (N - 1) * 2. `video/sheets/sheet-MM.jpg` contact sheets, minute MM - 1, every thumbnail labelled m:ss.
- `tools/frame.sh <m:ss> <out.jpg>` a full-resolution 1920x1080 frame; `tools/frame.sh --burst <m:ss> <secs> <fps> <dir>`.
- `video/map-north.jpg` (x -60..300, z -260..20, 3 px per m) and `video/map-south.jpg` (x -200..300, z -20..250,
  2.4 px per m): the drone orthophoto with every mapped building's outline and name (cyan named, green unnamed with
  its centre), roads white, footpaths yellow, steps orange, the campus boundary red dashed, a 50 m grid.
  `node <scratchpad>/ortho-map.mjs <projectRoot> <out.jpg> x0 z0 x1 z1 <px per m>` renders any other crop.
  World axes: +x east, +z south, metres. The drone survey rasters (heights too) are in "actual models/.cache"
  (see the campus-buildings-from-photos notes below).
- `tools/shots.mjs` held in-game shots from given viewpoints (story 2, free roam, midday, HUD hidden, wide FOV):
  `bash tools/gpu-lock-as.sh "<your name>" node tools/shots.mjs "<projectRoot>" <shots.json> high <outDir>`.
  shots.json: `[{ "name": "...", "cam": [x, heightAboveGround, z], "look": [x, h, z], "fov": 95 }]`. About 3-4 min
  per run (most of it loading). Put several shots in one run.
- `tools/gpu-lock-as.sh "<your name>" <command...>` the shared GPU lock: wrap EVERY tsc, vite build, headless
  Chrome run and texture build in it (this laptop has ~16 GB and one GPU; two at once crash). Other agents and other
  Claude sessions use the same lock, so expect to wait.

## The route, as the lead read it (verify before relying on it)

| Time | What | Where (map) | Package |
|---|---|---|---|
| 0:04-0:10 | Main gate from Lamachaur Marg (already matched, gateArea.ts) | (155, -243) | none |
| 0:10-0:22 | Gate road into campus: grey block on the left, banners hung on the fence, the water tower ahead, a campus map board on the right, green bin, curved-arm street lamps, stone-slab footpath, stone kerbs, yellow edge lines | gate to (114, -184) | A1 |
| 0:24-0:38 | IOE fountain: white statue in a pool inside a blue steel railing, red-and-blue painted base, yellow-lined roads round it | (91.6, -179.7) | A1 |
| 0:40-0:58 | Road south with tall columnar (Ashoka) trees, tree trunks painted white/red at the foot, low stone blocks behind, blue campus board in the distance | the road east of Admin / G Block | A1 (road), A3 (blocks) |
| 1:00-1:46 | Workshop sheds: long stone walls, rust-red/brown roofs with clerestory/sawtooth glazing; stone gable buildings with yellow window trims; blue drums; rough stone kerbs | x 170-280, z -95..10 | A2 |
| 1:48-2:00 | CAFETERIA: two-storey cream/yellow front with the sign and drinks boards | point (167, 64), in the big unnamed building centred (151, 69) | A2 |
| 2:00-2:12 | "Mechanical Engineering Department" (caption): long one-storey building, red roof, seen across a field | (175.9, 13.4) | A2 |
| 2:12-2:22 | "Auditorium Hall" (caption): stone gable ends with yellow fascia and clerestory glass, a covered walk of moss-stained concrete on stone piers round a stone-paved court, red-painted dado, Devanagari name | point (138.7, 55.9), same complex (151, 69) | A2 |
| 2:24-2:40 | Earth path through trees west | | A1 (path) |
| 2:40-2:56 | Department of Geomatics Engineering: two storeys, yellow and grey stone, entrance porch with the name on its fascia, planters | (91.2, -2.8) | A3 |
| 2:58-3:14 | Civil (B block), already matched | (61, 43) | none |
| 3:16-3:36 | One-storey stone blocks with grey roofs and yellow fascias, paths between, felled logs | round TCC Park; probably Dept of Electrical Engineering (140, -71), C Block (135, 1.5) or the blocks at (112, -39) | A3 |
| 3:40-3:46 | TCC Park (orange ring wall, already matched) with long red-roofed buildings behind | (146, -52) | none (check only) |
| 3:48-4:16 | Open field with steel benches, the RIC far off | west of the academic blocks | A1 (benches) |
| 4:18-4:38 | RIC, already matched | | none |
| 4:40-4:46 | "Multimedia Hall" (caption): stone and yellow | near the RIC; find it | A3 |
| 4:48-4:58 | "Department Of Applied Science" (caption) | point (98.1, -44.1), in the blocks at (112, -39) | A3 |
| 5:00-5:14 | Field with benches, a white arch memorial, a blue steel-mesh cage | Sahid Abinash Statue park (108.3, -73.8); GNSS Receiver Test Station (111, -94.3) | A3 |
| 5:16-5:24 | Red-brick building with big steel windows; blue-roofed carport with cars beside it | north core: Civil Lab (147.9, -130.5)? G Block (140, -106)? | A3 |
| 5:24-5:34 | Stone building with "... ENGINEERING LAB" and "... BUILDING" signs, the water tower behind | north core | A3 |
| 5:36-5:58 | Roads south; a three-storey stone-and-yellow building with balconies at 5:42-5:50 | find it | A3 |
| 6:00-6:22 | Road south-west past Civil to the football ground | | A1 (road), A4 |
| 6:24-6:46 | Boys Hostel: gate in a wall topped with barbed wire, small yellow guard hut, the hostel's front with its entrance canopy and name | Hostel Guard Room (-24.4, 120.6), Boys Hostel (C Block) (-17.6, 168) and neighbours | A4 |
| 6:48-7:34 | WRC Football Ground: goals, the Parapet stands with their red-roofed pavilions | x -120..30, z 10..130 | A4 |
| 7:36-8:50 | "WRC Quarters" (caption): rows of two-storey stone staff houses with yellow frames, laundry lines, banana plants, cars | the grid of houses x 60-230, z 110-240 | A4 |
| 8:52-9:12 | Roads back north, blue railings | | A1 |
| 9:14-9:34 | Four-storey block in red and yellow bands on the east ring road, a two-storey neighbour with balconies | Girls Hostel (249.4, 35.9)? | A2 |
| 9:36-9:58 | East road back to the fountain and the water tower; the Administration's blue board with flags | | A1 |

## Packages (one agent each)

- **A1 Roads, footpaths and street furniture** (everywhere): asphalt tone and wear, which roads have yellow edge
  lines, the rough stone kerbs and their height, stone-slab and flagstone footpaths, earth paths, verges; street
  lamps, poles and wires, benches, bins, boards (the campus map board), banners, painted tree trunks; the IOE
  fountain, the water tower. Code: paint.ts, roadSurface.ts, ground.ts, world.ts (kerbs, lamps, props, fountain,
  water tower), propModels.ts.
- **A2 East: workshops, the cafeteria and auditorium complex, Mechanical, the Girls Hostel.**
- **A3 Academic core: Geomatics, the blocks round TCC Park, Applied Science, Multimedia Hall, the Abinash memorial
  and the GNSS cage, the north core (red-brick lab, carport, "... Engineering Lab", the three-storey block).**
- **A4 South-west and quarters: Boys Hostel complex (gate, wall, guard hut, hostel blocks), the football ground and
  its stands, the WRC Quarters.**

Within a package: the buildings with the most screen time and the clearest frames first. Finish one building
(match, check in game, compare, fix) before the next. Skip buildings already matched (RIC, Administration, Civil,
Library, the main gate) unless the video shows something plainly wrong.

## Rules for every agent (several agents and other Claude sessions edit this repo at the same time)

1. A building's code goes in its own new file (src/campus/<name>Building.ts or one file per group, as
   libraryBuilding.ts / civilBuilding.ts / ric.ts do), registered with one line in customExteriors.ts
   (EXTERIORS by name or ref, PLACED by outline centre). Unnamed footprints get a ref via buildingOverrides.ts
   BUILDINGS_AT. Shared files (customExteriors.ts, buildingOverrides.ts, world.ts, exteriorKit.ts,
   textureLibrary.ts, hires.json, CREDITS.md): Read right before each Edit, make the smallest edit, never reformat
   or reorder, never rewrite the whole file. Add helpers to exteriorKit.ts only as new exports.
2. Keep every saved file compiling: others typecheck and load the game while you work.
3. No git commands that change files or the index (no stash, checkout, reset, restore, add, commit). Read-only git
   (status, diff, log, show) is fine.
4. Don't touch: main.ts, audio files, src/character/*, brawl/fight files, gateArea.ts mainGate(), the collider code
   in world.ts entranceStair()/stairs() (just fixed), ric.ts / adminBuilding.ts / civilBuilding.ts /
   libraryBuilding.ts unless your package says so.
5. Write a line in video/COORD.md (append) before editing a shared file outside your own files: who, which file,
   which function or section. Check it for others' claims first.
6. Anything solid must be solid: walls, railings, fences, gates, posts, benches, cars, bins get colliders that match
   them (railings up to the rail's top; the player steps up 0.38 m without jumping). Decoration that a person
   couldn't walk through in real life must not be walk-through in the game.
7. Performance: the campus is limited by draw calls, not triangles. Merge each building's parts per material
   (GeoBuilder, mergeStatic / mergeSameMaterial); reuse existing materials; use instanced PropFields for repeated
   props; avoid new materials per object; nothing that compiles a new shader per building if a shared material
   will do.
8. Poly Haven: use the sets already in the game (public/assets/textures) or in "props texture and 3d  models"
   first. New CC0 sets are fine: download the 2K maps into "props texture and 3d  models/polyhaven_campus_textures_2k/<slug>/",
   then `node scripts/build-textures.mjs <slug>` (inside the GPU lock), add its TILE_M and a CREDITS.md line;
   read build-textures.mjs's header first (sets get compressed .bc1/.bc5 maps). Models from
   "props texture and 3d  models/polyhaven_*" go through scripts/build-props.mjs / propModels.ts.
9. Real brands in the video (Coca-Cola boards, bank logos) become generic signs. Text the campus itself shows
   (building names, Devanagari names) may be reproduced.
10. Check in the game: held shots (tools/shots.mjs) from the video's viewpoints, compared side by side with the
    frames (sharp is in node_modules for crops and side-by-side sheets). Look at them yourself before calling a
    building done. Also `npx tsc --noEmit -p tsconfig.json` (inside the lock) before you finish.
11. Don't commit. Don't write docs/DECISIONS.md rows (the lead writes them from your reports).
12. Write scratch files in your own folder under <scratchpad>/agents/<A1|A2|A3|A4>/. Test images may also go in
    test-results/ with a prefix of your package (a1-..., a2-...).

Background reading in the repo: docs/DECISIONS.md rows 55, 57, 72, 106, 113, 114 (gate, surfaces, stairs, gate
area, TCC park), src/campus/libraryBuilding.ts (a recent building from photos), src/campus/exteriorKit.ts,
src/campus/customExteriors.ts, scripts/library-check.mjs, scripts/civil-check.mjs.
Notes from earlier sessions on matching from photos: YouTube stills can be colour-graded, so sample colours with
sharp and correct for the grade; the map's outline or storey count can be wrong: settle them from the drone survey
rasters in "actual models/.cache" (dsm.f32 and rgb.u8 are 1761 x 1761 float32 / RGB grids, 0.5 m cells,
row = round((z + 440) / 0.5), col = round((x + 440) / 0.5); eave height over the ground gives the storeys);
a photo looking into a recess can show a neighbouring building the map joins to the subject.
