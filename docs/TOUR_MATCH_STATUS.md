# Matching the campus to the tour video: status (paused 2026-12-23)

**On "continue":** read this file, then `tools/tour-match/PLAN.md` (the full plan, route and rules), then each
agent's status (below). Re-create the scratch material if the temp folder was cleared (see "Material").

## The request

The user (2026-12-23): take frames from their campus tour video, https://youtu.be/yY29aVPoKr4 ("I.O.E,
Paschimanchal Campus ... Pokhara Lamachaur TOUR", 10:04), and make every building it shows match it, the way the
RIC, the Administration and Civil were matched: textures, details, and the placing of things round them; roads,
kerbs and footpaths too. Work building by building with 4 agents. Poly Haven materials allowed.

Also done in this session (finished, tested): walking through the main gate and railings fixed (DECISIONS row 115).

## Material

- Plan, route with timestamps, packages, rules: `tools/tour-match/PLAN.md`.
- Tools (copied into the repo; their paths point at the session's temp folder):
  `tools/tour-match/shots.mjs` (held in-game shots, overcast daylight, wide FOV), `frame.sh` (full-res frames),
  `gpu-lock-as.sh` (the shared GPU lock), `ortho-map.mjs` (drone orthophoto with outlines and names),
  `sheets.mjs` (contact sheets), `buildings.mjs` / `points.mjs` (map listings).
- Scratch (may be wiped by a reboot): `C:/Users/sumit/AppData/Local/Temp/claude/s/925657636221/scratchpad/`
  `video/` (tour.mp4, frames/fNNNN.jpg every 2 s, sheets/, map-north.jpg, map-south.jpg, COORD.md claims log,
  base/ before-shots), `agents/A1..A4/` (each agent's work files and STATUS.md).
- To rebuild it: `uvx yt-dlp --js-runtimes node -f "bestvideo[height<=1080][ext=mp4]" -o tour.mp4 <url>`;
  ffmpeg from `uvx --from imageio-ffmpeg python -I -c "import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())"`;
  frames `ffmpeg -i tour.mp4 -vf "fps=1/2,scale=1280:-2" -q:v 3 frames/f%04d.jpg`; then sheets.mjs and ortho-map.mjs.

## Packages and where each stood at the pause

The usage limit stopped all four agents mid-work at about 14:05 (only A2 had written its STATUS.md); their work
was committed at the pause as it stood. `npx tsc --noEmit` passed on the whole tree at 18:05.

- **A1 roads, footpaths, street furniture** (in progress): new src/campus/streetFurniture.ts (lamps, benches,
  bins, boards, the IOE fountain drawn as filmed with its railing ring, painted trunk bands); Poly Haven
  stone_tiles_02 for stone paving; roadSurface.ts markings and wear; paint.ts footway/trail colours; world.ts kerbs,
  ground asphalt layers. Was on: the fountain's red kerb and the island's yellow line.
- **A2 east** (most done; full notes in agents/A2/STATUS.md): the cafeteria and auditorium complex
  (src/campus/eastCourt.ts, verandahs on stone piers, the hall's gable and clerestory, the CAFETERIA front, the
  stone-paved court), all ten north-light workshop sheds plus Mechanical and the Store's walls
  (src/campus/workshopSheds.ts; buildingOverrides roofRidge/roofRise so the trusses fit), the Girls Hostel
  (src/campus/girlsHostel.ts). Left: check the new kiosk and a workshop interior in shots, tone down the workshops'
  yellow window surrounds, cream walls for Mechanical, final side-by-side sheets.
- **A3 academic core** (in progress): new src/campus/stoneBlocks.ts (the one-storey stone blocks, the Abinash
  park's wall and the GNSS station's fence as filmed); Geomatics height 3.5 in buildingOverrides. Was on: registering
  C Block and its height.
- **A4 south-west and quarters** (in progress): new src/campus/hostelBuilding.ts (the boys' hostel compound wall in
  stone with razor wire, the hostel front), quartersBuilding.ts (the WRC Quarters houses, applied by area through a
  new AREAS hook in customExteriors.ts), stadiumPavilion.ts (the Parapet's pavilion, BUILDINGS_AT 'stand-pavilion').
  Was on: the quarters' banana plants, stone and colours.

## Files touched so far (uncommitted work was committed at the pause, see git log)

New: src/campus/streetFurniture.ts (A1), eastCourt.ts, workshopSheds.ts, girlsHostel.ts (A2), stoneBlocks.ts (A3),
hostelBuilding.ts, quartersBuilding.ts, stadiumPavilion.ts (A4); Poly Haven stone_tiles_02 (A1).
Shared edits (claims in COORD.md): customExteriors.ts (registrations, A4's AREAS hook), buildingOverrides.ts
(heights, refs, roofRidge/roofRise), geo.ts (copies roofRidge/roofRise), world.ts (kerbs, ground asphalt, lamps,
benches, bins, boards, fountain, water tower, painted trunks, mapped-wall exceptions for the hostel compound and
the Abinash park), paint.ts, roadSurface.ts, build-textures.mjs, textureLibrary.ts, hires.json, CREDITS.md.

## To finish

1. Resume each package from its STATUS.md (one building at a time; check with held shots against the frames).
2. When all four are done: `npx tsc --noEmit`, `npm run test:cast`, `npm run test:smoke` (inside the GPU lock),
   a draw-call check on Low (see the campus-perf-draw-calls notes), then a DECISIONS.md row for the whole pass.
