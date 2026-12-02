# Weapon visual effects: sources and licences

Downloaded 2026-12-02. Every file here is **CC0 1.0 (public domain)**: free for commercial use,
no attribution required. Credit is listed anyway. In play: the Unity flipbooks Explosion01, Explosion02, Explosion01-nofire, DiscSmoke01 and WispySmoke01 and Kenney's scorch_02 (`src/campus/explosions.ts`); the rest is on hand. Originals (zips) are kept in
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
