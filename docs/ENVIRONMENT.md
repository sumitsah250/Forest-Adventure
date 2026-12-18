# Campus Quest: the landscape, sky and clouds round Pokhara

What the player sees beyond the campus walls: the Pokhara valley, the forested ridges, and the Annapurna range
with Machhapuchhre, built from real elevation and satellite data, under a sky and cloud deck that follow the
game's time of day.

## Files

| Where | What |
| --- | --- |
| `scripts/build-himalaya.mjs` | Builds everything in `public/assets/environment/terrain/` from the sources (stages: `meshes`, `textures`, `trees`, `detail`; none named = all). |
| `src/campus/himalaya.ts` | `Landscape`: loads the build, the depth split, terrain meshes and material, the cloud deck, cloud shadows. |
| `src/campus/landscapeTrees.ts` | The forest round the campus: 23 500 instanced tree impostors. |
| `src/campus/landscapeShaders.ts` | GLSL shared by terrain, clouds and trees (cloud density, ground altitude, haze and fog stages). |
| `src/render/atmosphere.ts` | The sky. `SKY_GLSL` (horizon band, sun glow, aerial perspective) and the `sky2` option (cirrus, stars, `uDeck`). |
| `src/campus/main.ts` | Loads the landscape after the world, falls back to the old painted backdrop if it fails, brackets the main render with the depth split, dims the sun under passing clouds. |
| `scripts/environment-check.mjs` | Held shots of the horizon at any time of day, FPS, draws, GPU time; `ENV_AB=1` for a GPU A/B against the old backdrop, `ENV_DRIVE=1` for a drive across the sports ground. |
| `scripts/environment-probe.mjs` | One shot with layers hidden in turn (debugging); `PROBE_EVAL` prints any expression from the page. |
| `public/assets/environment/ATTRIBUTION.md` | Sources and licences of every file. |

Rebuild: `node --max-old-space-size=4096 scripts/build-himalaya.mjs` (about 4 minutes once the ~250 MB of downloads are
cached in `assets-src/environment/`; first run downloads them). Run stages alone with e.g. `... build-himalaya.mjs trees`.

## How it works

**Coordinates.** Local metres from the campus origin (`campusData.json`), x east, z south, as the campus uses.
Heights are stored above `elevation.base`; the game's y = 0 is `CampusGround.datum` (the campus centre's own
altitude, about 65 m higher), and `Landscape` lifts the build's heights by the difference. Getting this wrong puts
the whole valley 65 m in the air.

**Meshes.** Two right-triangulated irregular networks: `inner` (10 m grid, ±10.24 km, SRTM via zoom-14 tiles) and
`outer` (40 m grid, ±81.92 km, zoom 12). Each is refined until the height error is about a pixel seen from campus
(0.0008 rad), and ground that can't be seen from any of eight campus viewpoints (a viewshed with the Earth's
curvature) may be 8 times coarser. High: 256k triangles; Low: 84k. Each mesh is split into four bearing chunks,
culled against the far frustum. The outer mesh is discarded inside ±9.7 km, where the inner mesh draws (pulled 1.5%
toward the eye along each sight line so it wins the overlap; the picture doesn't move). Elevation voids, such as a
column along 84°E, and pits near Phewa Tal are filled in the build. So are the source's gaps stored as heights:
patches of 0-2000 m a few hundred metres across inside the high faces (below Machhapuchhre's summit, on Annapurna
II-IV and Lamjung, by Manaslu), whose walls stood up from the valley as white curtains. A pixel more than 2000 m
below the highest point within 600 m is one (no real slope keeps that up); each patch takes in its smeared edge and
is filled from the ground round it. Triangles are emitted counter-clockwise seen
from above (z points south): the other way round, three.js culls every upward face.

**Depth split.** The camera's 0.08-1600 m range can't hold 80 km of terrain. During the main render the campus
draws in depth [0, 0.5] (`gl.depthRange`); the far terrain, the cloud deck and the sky draw in [0.5, 1] with
their own projection (60 m to 200 km), switching the range in `onBeforeRender`/`onAfterRender`. That projection is
made again in the scene's `onBeforeRender` from the camera being drawn, so a film or probe that moves or zooms the
camera inside the render still gets mountains that line up with the campus. Shadow maps are
drawn with the full range. The terrain just outside the campus square, out to ±1.16 km (the "near ring"), is drawn
in the campus band with the campus projection, so the ground meets it and the trees on it hide behind its hills;
over the 40 m outside the square it rises from the campus ground's own edge to the real terrain. The painted
fields (`outer-ground` in world.ts) are hidden while the landscape is loaded.

**Surface.** Albedo is Sentinel-2 surface reflectance (B04/B03/B02), de-lit by dividing out the image's own sun
shading (the pass's sun was at azimuth 161°, elevation 41°), stored BC1 (sRGB) with a JPEG fallback for devices
without S3TC. Normals come from the DEM, stored BC5 with a PNG fallback. Three regions: inner (10 m/px), mid
(the valley and the Annapurnas, 32 m/px), outer (80 m/px). Lighting is three's own `MeshStandardMaterial` (the
moving sun, the sky's image light), so the terrain lights like the campus at any hour. Within about 2 km, Poly
Haven aerial scans add luminance and relief (rock on steep ground, grass on green, earth on fields), read twice at
two scales so their repeat doesn't show.

**Haze.** Two stages, matching how three.js treats fog: aerial perspective (`hcAerial`: Rayleigh with an 8 km scale
height, valley haze with 1.4 km, fading to the sky's own horizon colour) is applied in linear light before tone
mapping, beyond 900 m; the campus's height fog is applied after tone mapping and colour space, as three applies it to
every campus material, over the first 900 m of the way only. Applying the campus fog before tone mapping instead
makes the same fog amount look far brighter (that turned the trees white).

**Sky.** `sky2`: a thin pale horizon band under a deeper dome (air mass), a sun glow that is exactly the far haze's,
streaked cirrus, twinkling stars when the zenith is dark. The cumulus is the cloud deck's; the dome keeps its old
painted clouds only for the image light (`uDeck` is cleared while it bakes).

**Clouds.** A curved sheet 220 km across at 3200 m (Earth's curvature applied, so it meets the horizon), noise
octaves from 26 km down to 800 m drifting on a west-south-west wind, thicker over high ground, fading where slopes
rise into it, self-shadowed bases, sunlit sides when low in the sky, hazed with distance. The same density throws
moving shadows on the terrain and trees, and a CPU copy dims the campus's sun while a cloud passes over the player.
Cover follows each sky state's `cover`.

**Trees.** Placed in the build where Sentinel-2 NDVI says forest and the slope allows, chir pine on ridges above
~1150 m, broadleaf elsewhere, 470 m to 1150 m from the origin. Impostor sprites are painted in code with a normal
per texel, so they light with the sun and the moon; coverage-preserving mips keep crowns full; past 1.2 km they
erode from their rims and shrink away.

## Performance

Measured on the development laptop (Iris Xe), headless, High, 1600x900 at 1.5x: GPU time per frame with the
landscape vs. the old painted backdrop, interleaved A/B (`ENV_AB=1`): 39.6 vs 41.7 ms (sports ground, north), 29.0 vs
29.3 (south), 33.6 vs 33.9 (west), 36.8 vs 35.6 (high over campus), 38.7 vs 39.8 (low, by Kalki). About 11 more draw
calls (8 terrain chunks, near ring, trees, clouds). Low preset: 10-12 ms GPU per frame in the same views, with the
low meshes and textures from the 1024 px level. GPU texture memory for the landscape is about 20 MB on High (block
compressed), a quarter of that on Low.

## Limits and next steps

- Houses outside the campus square aren't modelled; beyond it, Pokhara's town is the satellite's colour on the
  ground. OpenStreetMap footprints round Lamachaur could become instanced houses, the way the trees are.
- The tree belt ends 1.15 km out; farther forest is the satellite's colour and the terrain's relief.
- The deck is one layer of fair-weather cumulus; towering monsoon cloud or rain shafts would need volumes.
- Phones without S3TC/RGTC load the JPEG/PNG fallbacks (1024 px).
