# Hollow Creek

A third-person forest action-mystery you play in the browser. Ranger Mara Hale stopped answering her radio two
days ago. Qualify on the district range, drive the old 4x4 into the Hollow Creek valley, read what the forest tells
you, find her, and then take apart the poaching ring that ran her off the road, across eight missions.

Built with three.js (WebGL 2) and Rapier physics. Everything in the world is generated or assembled at load
time from code and CC0 photographic assets: terrain, roads, creek, a 10,000-tree forest, buildings, vehicles,
props and all of the sound.

## Run it

```sh
npm install
npm run dev          # http://localhost:5173
```

For a production build: `npm run build`, then `npm run preview` (http://localhost:4173). The `dist/` folder is a
static site and can be hosted anywhere.

The game picks a graphics preset on first run: **Low** for integrated or mobile GPUs, **Medium** otherwise. Change
it in *Settings*. Measured on an Intel Iris Xe laptop GPU at 1280×720: Low runs at about 10–15 ms per frame,
Medium at about 25–28 ms.

## Install as an app (phone, tablet or laptop)

The site's front page (`index.html`) is an install page for **Sumix Games**, one app containing both games. It
opens on Campus Quest's trailer, filmed in the game itself by `npm run trailer` (`scripts/capture-trailer.mjs`: a
32 s, 3.6 MB WebM that streams; browsers that can't play WebM, and phones on Data Saver, get its stills instead),
with the story clock and captions following each shot. Below it are the night's missions on a timeline and an
**Install** button (on iPhone/iPad it shows the *Share → Add to Home Screen* steps). Re-film the trailer after map
or lighting changes. Opened as the installed app, the same page downloads every game file to the device once, with
a progress bar, then offers **Play** for each game. From then on the games load from the device and work offline.
On Android, Chrome turns the installed app into a real home-screen app (a "WebAPK").

| Page | What it is |
|---|---|
| `/` | Install page; the installed app's home screen and downloader |
| `/forest.html` | Poacher Panic |
| `/campus.html` | Campus Quest |

All the game work (3D, physics, logic, saves) runs on the player's device; the server only hands out files.
Installing needs HTTPS (or `localhost`). See *Deploy* below. Add `?app` to the front page URL to preview the
installed-app screen in a normal browser tab.

How it fits together: `scripts/vite-sw-plugin.mjs` writes `sw.js` (from `src/pwa-sw/sw.template.js`) and
`offline.json` (every game asset with its content hash and size) at build time. The service worker precaches the
pages and bundles; the launcher (`src/launcher/`) downloads the assets listed in `offline.json` into the same
cache the worker serves from. A new release only downloads the files that changed. Icons come from
`npm run icons` (needs local Chrome or Edge). None of this runs under `npm run dev`.

## Windows desktop game

`npm run dist:win` builds Campus Quest as a normal Windows program: `release/CampusAdventure-Setup.exe` (one
installer to send to anyone, about 325 MB; no browser, Node.js or internet needed to play) and
`release/README.txt` for players. Electron around the same production build; saves in `%APPDATA%\Campus Quest`.
How it works, signing and testing (`npm run test:desktop`): [docs/DESKTOP.md](docs/DESKTOP.md).

## Deploy

`Dockerfile` builds the site and serves it with nginx on port 80 (`docker-compose.yml` wraps it). On Coolify:
add the repository (GitHub App for a private repo), Build Pack *Dockerfile* or *Docker Compose*, port 80, and an
`https://` domain. `deploy/coolify/Dockerfile` is a stand-alone version that clones the public repo instead.

## Campus Quest: IOE Pashchimanchal Campus, Pokhara

A second game in the same engine: a walkable, true-to-scale model of the Institute of Engineering,
Pashchimanchal Campus (Lamachaur, Pokhara), with a sixteen-mission story, *Blackout at WRC*. Open
http://localhost:5173/campus.html (or choose *Campus Quest* on the forest game's title screen).

- **The map is real.** Every building footprint, road, footpath, lawn, sports ground, tree, bench, lamp and
  statue comes from OpenStreetMap, placed at its true position (a top-down render lines up with the OSM map
  to within a metre or two; Microsoft's building footprints agree with it to about a metre and fill in the
  few buildings OSM lacks). The ground follows the real slope from SRTM elevation sampled every 10 m, graded
  the way the hillside campus is built: each building on its own platform, the flat hard WRC Ground with the
  stepped parapet above it, real stairways, stone-pitched banks. The Research and Innovation Centre (RIC) can
  be entered: three floors of departments, classrooms and labs. The
  surrounding Lamachaur neighbourhood is included, and the Annapurna range with Machhapuchhre stands on the
  northern horizon.
- **Measured from a drone survey** (`scripts/build-campus-scan.mjs`). A photogrammetry model of the campus
  (Agisoft Metashape mesh and 15 cm surface model) sets every surveyed building's height, flat or pitched
  roof (gable or hip, ridge where it really is), taller wings, roof and wall colours; the ground at 4 m
  from the survey's bare earth; footpaths, yards and lawns from the drone's top-down photo; and the trees
  where their crowns are, at their height. `npm run test:scan` checks the game against the survey: roofs
  within 7 cm (median, 90% within 0.4 m), ground within 14 cm, plus side-by-side renders.
- **Blackout at WRC** (`src/campus/story.ts`). The night before the tech fest, the campus AI MITRA locks
  every gate and seizes the exam server. Sixteen missions from dusk (6:52 PM) through a moonlit night to
  sunrise: collect evidence against the clock, sneak past searchlight drones, chase a courier drone, solve
  puzzles (breaker switches, keypad codes, timing gauges, a signal tuner, C debugging, pattern locks), crack
  riddle hunts (a riddle about a real campus place, no marker until the hints), and name the culprit.
- **Cinematic** (`src/campus/cinema.ts`, `fx.ts`): a letterboxed fly-in with a title card for every mission,
  over-the-shoulder conversations, a victory orbit, slow motion on big moments, monsoon rain with lightning
  and thunder through the night, and fireworks at the end.
- **Kalki** (`src/campus/kart.ts`), the Automobile Club's dune buggy (model built from art-source/ by `scripts/build-kalki-model.mjs`): rear drive on the shared ray-cast
  vehicle physics, the driver seated with hands on the wheel, **Shift** boost, **Space** + turn to drift
  (release for a mini-turbo), stunt humps on the ring road (`ramps.ts`) for air time, **K** calls it to you.
- **Rewards after every mission** (`src/campus/profile.ts`): 1–3 stars (finish, no hearts lost, under the
  par time), coins, XP and player levels, unlocks (Kalki, boost, paints, memory shards, time trial), a
  Garage for engine / tyre / boost upgrades and paint jobs, and a daily chiya streak. During a mission a
  live ★ par clock, a combo chain, bonus coins around each objective and splits against your best run.
- **Side activities** (`src/campus/extras.ts`): 24 memory shards around campus and the Kalki time trial
  (medals and a personal record). Missions can be replayed from the Missions menu.
- **Menus** (`src/campus/menu/`): one dark, cinematic design for every screen. The main menu sits over the
  live campus (slow camera shots: the skyline, Kalki, the player) with its own synthesised music and the town
  beyond the wall. It has Continue, New game, Load game, Missions, Garage, Goals & badges, Settings, Controls,
  Credits and Exit. The pause menu slides in over the frozen game. Settings covers display (fullscreen,
  render resolution, frame-rate cap, brightness, quality), graphics (textures, shadows, anti-aliasing,
  density, post-processing; these restart the game), audio (master, music, effects, ambience, vehicles) and
  gameplay (mouse and stick sensitivity, invert Y, field of view). Controls draws a keyboard, mouse and
  controller with each category's real keys lit; the bindings are fixed. **Save game** (pause) copies the
  autosave to one of three slots, and **Load game** brings one back. The **garage** is a workshop with Kalki
  on a turntable: Color (paint, previewed before you buy), Speed and Throttle (the two sides of the Engine
  upgrade), Tyres and Boost, with every number computed from the buggy's physics and each purchase confirmed.
- Gold beacon, compass and a heading-up minimap point the way; **M** opens the full campus map. Progress
  autosaves. The story is fictional. Campus officials (from the official Key Officials page) appear by name as
  a tribute, only in friendly helper roles; the culprit, the suspects, the students, the cafeteria owner and
  the night guard are invented.

Regenerate the map data in this order: `node scripts/build-campus-data.mjs` (OpenStreetMap Overpass),
`node scripts/build-campus-dem.mjs` (10 m elevation), `node scripts/merge-ms-buildings.mjs` (missing
buildings), then `npm run campus:scan` (the drone survey in `actual models/`, kept out of git: heights,
roofs, ground, surfaces, trees). Every campus building is walk-in: what it is and its rooms come from `src/campus/interiors/program.ts` (correct a guess with `use` in `src/campus/buildingOverrides.ts`), the layout and streaming from `src/campus/interior.ts`, the furniture from `src/campus/interiors/`.

## Controls

| Key | Action |
|---|---|
| W A S D | Move (relative to the camera); drive and steer |
| Mouse | Camera (orbits the truck while driving) |
| Shift | Sprint; hold breath while scoped |
| Ctrl or Q | Crouch |
| Space | Jump; handbrake while driving |
| Left mouse / right mouse | Fire / aim (over-the-shoulder; the marksman rifle uses its scope) |
| R | Reload; hold R to recover the truck when it is stuck or on its side |
| 1–8, mouse wheel | Select or cycle weapons |
| H | Holster / draw |
| Tab (hold) | Weapon inventory |
| V | Swap camera shoulder |
| E | Interact, pick up, get in and out of the truck (hold for some actions) |
| F | Flashlight |
| L / C | Headlights / chase or cockpit camera |
| T | Radio from the truck (when available) |
| J / M | Journal (evidence and mission log) / topographic map |
| Esc | Pause |

On touch screens: left thumbstick, drag on the right half to look, and on-screen buttons (Fire, Aim, Reload,
Weapon and Holster appear once you carry a gun).

## Missions

1. **Range Day**: collect your sidearm, learn to draw, holster, aim, fire and reload, and qualify on the targets.
2. **The Silent Station**: search Hale's station, open the gun locker, restore power, hear her last transmission.
3. **The Lost Patrol**: cross the ford, find Unit 4 and Hale's revolver, deal with the poachers who come back for the
   wreck, follow the flagging tape to Hale.
4. **Protect the Ranger Route**: call it in, clear the roadblock on Ridge Road so rescue can reach her.
5. **The Hidden Supply Cache**: follow the poachers' GPS, read the ground, cut the chain, open the cache.
6. **Clear the Blocked Route**: pick a loadout, clear the crew holding the ford, winch the felled tree off the track.
7. **Track the Source**: review the evidence, follow the ATV trail, take the poachers' base camp.
8. **Final Forest Operation**: stop Dale Kessler's handover to his buyer at the trailhead and arrest him.

### Weapons

| Slot | Weapon | Role | Found |
|---|---|---|---|
| 1 | Warden P9 (compact pistol) | Quick, accurate service sidearm | Range lockbox (M1) |
| 2 | Bridger .44 (heavy revolver) | Six hard-hitting rounds, slow, speedloader | Beside Unit 4 (M3) |
| 3 | Ranger 12 (pump shotgun) | Decisive inside 15 m, shell-by-shell reload | Station gun locker (M2) |
| 4 | Vireo SMG | Fast automatic, close/medium | Roadblock truck (M4) |
| 5 | Marten AR (assault rifle) | All-rounder with red dot | Supply cache (M5) |
| 6 | Ironwood BR (battle rifle) | Heavy semi-auto 7.62; staggers | Blockade truck (M6) |
| 7 | Ridgeline .30-06 (hunting rifle) | Bolt-action precision | Lookout tower cab (optional) |
| 8 | Longwatch DMR (scoped) | 6x scope, long range; Shift steadies | Kessler's camp (M7) |

Poachers who lose a fight surrender (they kneel with their hands on their heads and drop their guns, which you can
take ammunition from). Your condition regenerates after a few seconds out of fire; if you are downed you wake at
the mission checkpoint. The truck's lockbox restocks ammunition once per mission.

## What's in the valley

- **Hollow Creek Road**: trailhead with a notice board, an abandoned maroon SUV in the ditch, the ranger station
  spur, and a collapsed timber bridge.
- **The ford**: fresh tyre tracks leave the road before the bridge and cross the creek downstream.
- **Ranger station**: logbook, wall map, key cabinet and a radio with no power. The generator under the lean-to is
  dry, and there's a jerrycan on your truck.
- **Ridge Gate and Ridge Road**: a new padlock, a cut chain, and a road climbing along the ravine to the fire
  lookout.
- **The ravine**: something went over the edge at the bend. A trail of orange flagging tape leads down the creek
  to the old Miller cabin.
- **Off the path**: a hidden camp east of the gate, and the lookout tower with binoculars.

Objectives adapt to the order you find things in. If you make no progress for about three minutes, a context
hint appears; the journal also offers hints on demand. Progress autosaves; use *Continue* on the title screen.

## Tests

```sh
npm run typecheck                         # TypeScript
npm run test:sim                          # headless: terrain, roads, ford, physics, vehicle routes (Node)
node scripts/browser-test.mjs missions    # all eight missions through real gameplay, to the ending screen
node scripts/browser-test.mjs play        # the story's interactions, trailhead to the medevac call
node scripts/browser-test.mjs weapons     # every weapon: draw, aim, fire, reload, ammunition bookkeeping
node scripts/browser-test.mjs combat      # three poachers: detection, cover, return fire, surrender
node scripts/browser-test.mjs savegame    # play to Mission 4, save, reload with Continue, compare state
node scripts/browser-test.mjs poses       # side views of every weapon hold, aim and reload
node scripts/browser-test.mjs chars       # character showcase: idle, walk, run, sprint, kneel
node scripts/browser-test.mjs cams        # free-camera views of the forest and mission sites
node scripts/browser-test.mjs drive       # on the road: enter, accelerate, brake, reverse, turn, exit
node scripts/browser-test.mjs walk        # climb the lookout stairs, walk into the station
node scripts/browser-test.mjs shots       # screenshots from scripted viewpoints → test-results/
node scripts/browser-test.mjs bench       # GPU-synchronised frame cost with subsystems toggled
node scripts/browser-test.mjs ui          # title, journal, map, driving HUD, cockpit screenshots
node scripts/browser-test.mjs touch       # touch controls in a phone-sized emulated viewport
node scripts/campus-test.mjs play        # Campus Quest: all ten levels through the real UI, to convocation
node scripts/campus-test.mjs shots       # Campus Quest: title, viewpoints and map → test-results/campus-*.png
```

The browser tests use the locally installed Chrome or Edge through `playwright-core` (no browser download) and
start their own Vite server. Add `low`, `medium` or `high` after the mode to choose a preset.

## Assets

`assets.manifest.json` lists every downloaded asset; `node scripts/fetch-assets.mjs` re-downloads them into
`public/assets/` from Poly Haven. All of them are CC0 (public domain). See [CREDITS.md](CREDITS.md).

## Code map

| Path | What it does |
|---|---|
| `src/world/layout.ts` | The designed map: roads, creek, clearings, story sites |
| `src/world/terrain.ts` | Heightfield: landform, creek carving, road grading, surface data |
| `src/world/vegetation.ts`, `treeGen.ts` | Forest placement, procedural trees and undergrowth, impostors |
| `src/world/debris.ts` | Rocks, fallen logs, stumps, branches |
| `src/world/structures.ts` | Station, bridge, gate, tower, cabin, SUV, wreck, camp, tape trail |
| `src/render/*` | Terrain shader, atmosphere and fog, foliage atlas and materials, water, models |
| `src/vehicles/*` | Vehicle physics (Rapier ray-cast vehicle), procedural models, cameras |
| `src/player/player.ts`, `thirdPersonCamera.ts` | Character controller and third-person camera |
| `src/character/*` | Procedural skinned humanoid (ranger, poachers) and procedural animation (IK gait, holds) |
| `src/weapons/*` | Weapon definitions, procedural gun models, weapon system, shared hit detection, effects |
| `src/game/npc.ts` | Hostile NPCs: perception, cover, firing, surrender |
| `src/game/missions.ts`, `pickups.ts`, `targets.ts` | The eight missions, pickups, range targets |
| `src/world/missionSites.ts` | Range, gun locker, roadblock, cache, blockade, base camp, meeting site |
| `src/game/*` | Session (modes, saving), interactions, the mystery |
| `src/ui/*` | HUD, menus, journal, map, touch controls |
| `src/audio/audio.ts` | Procedural WebAudio: ambience, wildlife, footsteps, engine, interactions |
| `src/campus/*` | Campus Quest: OSM map data, ground, buildings and props, people, levels, questions, UI |
| `src/character/head.ts` | Sculpted heads, eyes, hair cards, beards and painted faces for all characters |

# Forest-Adventure
