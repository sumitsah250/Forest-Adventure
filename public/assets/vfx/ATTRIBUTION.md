# Weapon visual effects: sources and licences

Downloaded 2026-12-02. Every file here is **CC0 1.0 (public domain)**: free for commercial use,
no attribution required. Credit is listed anyway. Not wired into the game yet. Originals (zips) are kept in
`props texture and 3d  models/weapon_vfx_sources/` (git-ignored).

## kenney_particle_pack/ — Particle Pack by Kenney (kenney.nl)

- https://kenney.nl/assets/particle-pack (mirror: https://opengameart.org/content/particle-pack-80-sprites), CC0.
- 512x512 greyscale/alpha PNG sprites for tinting: `muzzle_01-05` (muzzle flashes, plus `_rotated` side views),
  `trace_01-07` (bullet tracers), `spark_01-07`, `smoke_01-10`, `scorch_01-03` (scorch and bullet-hole decals),
  `fire_*`, `flame_*`, `dirt_01-03` (impact debris), `flare_01`, `light_*`, `circle_*` (shockwave rings).
  The pack's own `License.txt` is included. Only these effect sprites were copied (not the magic/heart/symbol ones).

## kenney_smoke_particles/ — Smoke Particles by Kenney (kenney.nl)

- https://kenney.nl/assets/smoke-particles (mirror: https://opengameart.org/content/smoke-particle-assets), CC0.
- `explosion/` (9-frame explosion sequence), `flash/` (9 frames), `black_smoke/` and `white_puff/` (25 each).
  `License.txt` included.

## unity_labs_flipbooks/ — Unity Labs VFX image sequences (Houdini simulations)

- https://blog.unity.com/technology/free-vfx-image-sequences-flipbooks — "CC0 license. Feel free to use them in your projects."
- Flipbook atlases (RGBA), converted from the packs' uncompressed TGA to PNG unchanged; the grid is in the file name
  (columns x rows, frames read left to right, top to bottom):
  `Explosion00_5x5`, `Explosion01_5x5`, `Explosion02_5x5` (fireball into smoke), `Explosion01-nofire_5x5` (smoke
  burst), `FireBall01_8x8`, `WispySmoke01_8x8` (muzzle/barrel smoke), `DiscSmoke01_16x4` (ground dust ring).
- The HDR EXR versions are in the source zips.

## Fire (unity_labs_flipbooks/, same Unity Labs CC0 set)

`Flame02_16x4`, `Flame03_16x4`, `SmallFlame01_16x4` (flames), `FireBall02_8x8`, `FireBall03_8x8` (fireballs; these two
have no alpha: drawn additively).

## blood/ — CC0 from OpenGameArt

- `blood_stain_01..03.png`: Horror Texture Pack by Screaming Brain Studios (stains, 512 px),
  https://opengameart.org/content/horror-texture-pack, CC0.
- `blood_spray_sheet.png`: "Animations - Blood Splatter 1" by Sinestesia (sprite sheet, red half used),
  https://opengameart.org/content/animations-blood-splatter-1, CC0.
- `blood_splatter_mask.png`: "Liquid Splatter Pixel Texture" by AlejandroHaibi (white, tinted in game),
  https://opengameart.org/content/liquid-splatter-pixel-texture, CC0.
- Also kept in the source folder: "Blood Splatter" by ExileGL (https://opengameart.org/content/blood-splatter, CC0) and
  "Blood Splatters" by AntumDeluge (https://opengameart.org/content/blood-splatters, CC0).
