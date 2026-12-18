# Environment assets: sources and licences

Everything in `terrain/` is derived by `scripts/build-himalaya.mjs` from the sources below. The raw downloads are
cached in `assets-src/environment/` (not committed). Nothing here is a paid asset, and nothing was taken from
another game.

| Files | Source | Licence | Credit line |
| --- | --- | --- | --- |
| `terrain.bin` (meshes), `*-normal.*`, `*-data.png`, `trees.bin` (tree heights and slopes) | SRTM 1 arc-second elevation (NASA/USGS), served as AWS Terrain Tiles by Mapzen/Tilezen (terrarium encoding, zooms 12-14), https://registry.opendata.aws/terrain-tiles/ | Public domain (SRTM); tile service attribution per https://github.com/tilezen/joerd/blob/master/docs/attribution.md | Elevation: SRTM (NASA/USGS) via Mapzen Terrain Tiles |
| `*-albedo.*` (surface colour), `trees.bin` (where forest grows: NDVI) | Copernicus Sentinel-2 L2A surface reflectance, 16 November 2023, tiles 44RQS 45RTM 44RQR 45RTL 44RQT 45RTN, from the AWS Open Data "sentinel-cogs" archive (Element 84), https://registry.opendata.aws/sentinel-2-l2a-cogs/ | Copernicus Sentinel data legal notice: free, full and open, including commercial use, with attribution | Contains modified Copernicus Sentinel data 2023 |
| `detail.png` (close-range ground texture) | Poly Haven: Aerial Rocks 02 (https://polyhaven.com/a/aerial_rocks_02), Aerial Grass Rock (https://polyhaven.com/a/aerial_grass_rock), Dirt Aerial 02 (https://polyhaven.com/a/dirt_aerial_02), all by Rob Tuytel, 1k diffuse and OpenGL normal maps | CC0 1.0 (public domain) | Not required; credited in CREDITS.md |

Made in code, no source files: the sky, cirrus and stars (`src/render/atmosphere.ts`), the cloud noise
(`src/campus/himalaya.ts`) and the tree impostor sprites (`src/campus/landscapeTrees.ts`).

Considered and not used:

- EOX "Sentinel-2 cloudless" mosaic: the 2016 layer is listed as CC BY 4.0, but EOX's binding licence text requires a
  paid commercial licence for use in a product, so the game builds its own composite from the raw Copernicus data.
- Sketchfab, Fab and Cesium ion: downloads need a signed-in account or API token, so they can't be fetched by the
  build; real elevation data made purchased or hand-modelled mountain meshes unnecessary.
- Poly Haven HDRIs: a fixed photographed sky can't follow the game's moving sun (afternoon, dusk, night, dawn);
  the sky and its image-based light are generated from the time of day instead.
