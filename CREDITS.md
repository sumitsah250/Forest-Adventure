# Credits

## Code

All game code, procedural geometry (trees, undergrowth, rocks, logs, buildings, vehicles, the characters and all
eight firearms) and procedural textures (needle sprays, decals, signs, map, fabrics, wood grain, targets) were
written for this project. Weapon names, manufacturers and the people in the story are fictional.

## Libraries

- three.js (MIT License): https://threejs.org
- Rapier physics, `@dimforge/rapier3d-compat` (Apache-2.0): https://rapier.rs
- Vite (MIT), TypeScript (Apache-2.0), playwright-core (Apache-2.0; tests only)

## Fonts

On the install page and Campus Quest's title screen (`src/fonts/`), from Google Fonts, both SIL Open Font License 1.1:

- Teko, by Indian Type Foundry: https://fonts.google.com/specimen/Teko
- Mukta, by Ek Type: https://fonts.google.com/specimen/Mukta

Campus Quest's menus, loading screen and garage (`src/campus/menu/fonts.css`), Latin subsets from Google Fonts via
Fontsource, SIL Open Font License 1.1:

- Barlow Condensed, by Jeremy Tribby: https://fonts.google.com/specimen/Barlow+Condensed
- Rajdhani, by Indian Type Foundry: https://fonts.google.com/specimen/Rajdhani

## Sound

Every sound in both games, the Campus Quest menu music, the interface clicks and the garage's workshop ambience
included (`src/campus/menu/menuAudio.ts`), is synthesised at runtime with the Web Audio API, except Campus Quest's
guns, grenade and Kalki's crashes (below): shots, bolt, magazine, slide, casings, impacts, ricochets, explosions and crunches are
recordings (`src/campus/guns.ts`, `explosions.ts`).

## Weapon sounds and effects (CC0)

Recorded gunshots (The Free Firearm Sound Library: Ben Jaszczak, Brian Nelson, Kevin Heras, Matthew Nanna), reloads,
casings, ricochets, flybys, impacts, explosions and rocket sounds from Freesound, and muzzle, tracer, spark, smoke and
explosion sprites and flipbooks (Kenney; Unity Labs). All CC0 1.0. Per-file sources, authors and links:
`public/assets/audio/weapons/ATTRIBUTION.md` and `public/assets/vfx/ATTRIBUTION.md`.

Player and character animation clips added for sneaking, getting up, hit reactions and throwing (CrouchIdle,
CrouchWalk, GetUp, HitChest, HitHead, Throw): the Mesh2Motion human animation library, CC0
(https://github.com/Mesh2Motion/mesh2motion-app, static/assets/human/animations/), retargeted by
`tools/retarget_player.py`; 53 more of its clips (pistol, rifle, melee, deaths, dodges) are in
`art-source/animation/mesh2motion/` for later.

## Assets: Poly Haven, CC0 (public domain)

Downloaded by `scripts/fetch-assets.mjs` from https://polyhaven.com.

**Textures:** forest_leaves_04, forrest_ground_03, forest_leaves_02, mud_forest, rocky_trail, mossy_rock,
rock_face_03, pine_bark, bark_brown_02, weathered_planks, weathered_plank_siding, beam_wall_01, old_planks_02,
brown_planks_04, rusty_metal_02, rusty_corrugated_iron, corrugated_iron_02, concrete_floor_worn_001.

**Campus Quest surfaces** (sized for the game by `scripts/build-textures.mjs`): clean_asphalt (the roads, with its AO map), concrete_pavers,
painted_concrete, plastered_wall_03, worn_cracked_plaster, yellow_plaster, peeling_painted_wall,
white_plaster_rough_01, corrugated_iron, painted_worn_brick, brick_wall_02, rough_block_wall (Rob Tuytel; the Administration
building's stone), red_brick (Rob Tuytel; the RIC's exposed-brick piers), rock_wall_14 (Dimitrios Savva; the main gate's guard room and walls),
brick_wall_003 (Rob Tuytel, Dimitrios Savva; the grey block inside the gate), roof_slates_02 (Rob Tuytel; the main gate's roof), grey_roof_tiles_02 (Rob Tuytel; the Civil department's slate
canopies), terrazzo_tiles, granite_tile, grass_ground,
park_dirt, stony_dirt_path, dry_decay_leaves (and rusty_corrugated_iron, above, on the old tin roofs).

**Foliage maps** (used on procedurally built cards): fern_02, grass_medium_01, shrub_02, shrub_04.

**Models:** portable_generator, metal_jerrycan_green, vintage_radio_transceiver, metal_office_desk,
binder_notebook, office_notepads, painted_wooden_chair_01, painted_wooden_cabinet_02,
wooden_picnic_table, stone_fire_pit, ammo_box, bolt_cutters_01, portable_searchlight, signal_flashlight,
binoculars, wooden_crate_02, barrel_03, propane_tank, can_rusted, power_box_01, industrial_wall_lamp,
hanging_industrial_lamp, wall_clock, metal_toolbox, worn_metal_rack, trashbag, wooden_axe_02.

**Campus Quest props** (made compact for the game by `scripts/build-props.mjs`): SchoolDesk_01, SchoolChair_01,
standing_chalkboard_01, ceiling_fan, wooden_bookshelf_worn, drawer_cabinet, old_bed_frame, industrial_microscope,
retro_multimeter, circuit_board, metal_stool_01, bench_vice_01, tool_cart, cement_bag, old_tyre, clipboard,
pot_enamel_01, planter_pot_clay, plastic_monobloc_chair_01, round_wooden_table_01, metal_trash_can, street_lamp_01,
flood_lights, WetFloorSign_01, security_camera_01, water_manhole_cover, potted_plant_02, portable_welding_cart,
cardboard_box_01.

**Campus Quest trees and bushes** (turned into game trees by `scripts/build-trees.mjs`): island_tree_01,
island_tree_02, island_tree_03, fir_sapling_medium, searsia_burchellii, searsia_lucida.

Campus Quest's sandbags are Poly Haven's cement_bag model re-dressed as a woven sack (`src/campus/propModels.ts`).

## Assets: the drones, CC-BY 3.0

Campus Quest's drones (`public/assets/models/drone_white/`, `public/assets/models/drone_black/`,
`src/campus/droneModels.ts`), used unchanged apart from being merged into fewer parts at load. Both are
licensed Creative Commons Attribution 3.0 (https://creativecommons.org/licenses/by/3.0/) and were found on Poly Pizza.

- MITRA's searchlight drones: "Drone" by Silly Fear, https://poly.pizza/m/3Ae_y67lzvd
- The runaway courier drone: "Drone" by NateGazzard, https://poly.pizza/m/DNbUoMtG3H

## Sumit's character

Sumit's model (`public/assets/models/player/sumit_character.glb`, built by `scripts/build-sumit-model.mjs`) was made
for the game in Blender with MPFB2, his face from photos of the real Sumit, with 23 face shape keys for his
expressions.

- Body, skin, eyes, eyelashes, teeth, tongue, hair ("short02"), T-shirt and jeans ("male_casualsuit06") and sneakers
  ("shoes05"): MakeHuman / MPFB2 assets, CC0 (http://www.makehumancommunity.org). Rig: MPFB2's Mixamo-compatible rig.
- His navy hoodie: "elvs_hooded_sweat_jacket1" by Elvaerwyn, a MakeHuman community asset, licensed Creative Commons
  Attribution 4.0 (https://creativecommons.org/licenses/by/4.0/); recoloured navy.

## The campus crowd

The students, the guards and the workshops' mechanics (`public/assets/models/npc/psx/`, built by
`scripts/build-psx-npcs.mjs`) are 33 people from the low-poly character pack "Characters_psx" (version 1.2), supplied
for the game: each model's mesh, Mixamo skeleton and texture, re-rigged onto the game's skeleton.

## Player animation (motion capture)

The player's idle, walk, jog, run, jump, in-air, fall and landing clips (in
`public/assets/models/player/survivor.glb`) are retargeted onto the player's rig by `tools/retarget_player.py`.
The raw source files are not redistributed in this repository.

- **CMU Graphics Lab Motion Capture Database**, http://mocap.cs.cmu.edu, in the BVH conversion by Bruce Hahne
  (cgspeed), as mirrored at https://github.com/sfd158/cmu-mocap. Free for research and commercial use; CMU and
  the converter place no restrictions on it (the raw data itself is not to be resold). Takes used: 111_28
  (standing still: idle), 35_01 (walk), 35_17 (run/jog: jog), 09_01 (run).
  "The data used in this project was obtained from mocap.cs.cmu.edu. The database was created with funding
  from NSF EIA-0196217."
- **Mesh2Motion** human animation library by Scott Petrovic, https://github.com/Mesh2Motion/mesh2motion-app,
  animations licensed **CC0 1.0** (public domain): jump-start, jump-air, freefall, jump-land.

## Campus Quest map data

- Campus and neighbourhood map: © OpenStreetMap contributors, available under the Open Database License
  (ODbL 1.0): https://www.openstreetmap.org/copyright. Extracted with the Overpass API by
  `scripts/build-campus-data.mjs` into `src/campus/campusData.json` (a derived database, also ODbL).
- Elevation: SRTM 1 arc-second (NASA/USGS, public domain) via the AWS Terrain Tiles (Mapzen/Tilezen,
  https://github.com/tilezen/joerd/blob/master/docs/attribution.md), sampled every 10 m by
  `scripts/build-campus-dem.mjs`.
- The landscape round the campus, out to the Annapurna range (`public/assets/environment/`, built by
  `scripts/build-himalaya.mjs`; per-file details in `public/assets/environment/ATTRIBUTION.md`):
  - Elevation: SRTM 1 arc-second (NASA/USGS, public domain) via the AWS Terrain Tiles (Mapzen/Tilezen).
  - Surface colour and forest cover: Copernicus Sentinel-2 L2A, 16 November 2023, from the AWS Open Data
    sentinel-cogs archive (Element 84). **Contains modified Copernicus Sentinel data 2023.**
  - Ground detail: Poly Haven (CC0) aerial_rocks_02, aerial_grass_rock and dirt_aerial_02, by Rob Tuytel.
- Extra building footprints (buildings OpenStreetMap does not have yet): Microsoft Global ML Building
  Footprints, © Microsoft, Open Database License (ODbL 1.0), merged by `scripts/merge-ms-buildings.mjs`.
- Institute of Engineering, Tribhuvan University and Pashchimanchal Campus are real institutions; the game is an
  unofficial fan project. The story of Campus Quest is fictional. The Campus Chief, department heads and the
  library chief appear by their real names (from the campus's published Key Officials list) as a tribute, only
  as friendly helpers; the culprit, the suspects and every student are invented. The campus has not endorsed
  the game.

## Sound

Every sound is synthesised at runtime with the Web Audio API (no recorded samples).

## Fiction

Hollow Creek, the ranger district, its staff and everyone named in the story are fictional.
