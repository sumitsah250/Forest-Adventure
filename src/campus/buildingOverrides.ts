// Corrections to the mapped buildings, by name (as in OpenStreetMap). The map
// data has accurate footprints but floor counts for only a few buildings; set
// the real number here and the game builds it that tall.
//
//   levels:    floors above ground
//   height:    total height in metres (optional; default 3.2-3.5 m per floor)
//   enterable: false leaves it solid (every campus building is walk-in otherwise; see interior.ts)
//   use:       what it is for when the name doesn't say (interiors/program.ts: 'academic',
//              'hostel', 'quarters', 'workshop', 'library', 'admin', 'store', 'block' ...)
//   door:      where the main entrance really is (world x, z at the wall); otherwise the game picks
//              the wall nearest a path
//   forecourt: a level paved forecourt in front of the entrance (polygon, world x, z), laid at the
//              building's own floor level: for a block cut into a slope, whose door would otherwise open
//              onto a bank of the hillside (geo.ts adds it as a plaza; ground.ts levels it)
//
// BUILDING_REPLACEMENTS swaps a mapped outline for the buildings really standing there, and
// BRIDGES joins two of them on an upper floor (world.ts builds both; interior.ts opens the doorways).

import type { BuildingData, Pt } from './geo.ts';

export interface BuildingOverride {
  levels?: number;
  height?: number;
  enterable?: boolean;
  use?: string;
  door?: Pt;
  forecourt?: Pt[];
}

export const BUILDING_OVERRIDES: Record<string, BuildingOverride> = {
  // Three storeys with departments, classrooms and labs inside.
  'Research and Innovation Centre (RIC)': { levels: 3, height: 10.8, enterable: true },
  // The library's gate is in the recess on its east side, where the paved path from the east ends.
  'WRC Library': { door: [19.2, -28.2] },
  // Cut into the slope: on the north its ground floor opens onto a paved yard about 2.5 m below the footpath (the
  // drone survey: 912 m against 914.8 m), under the porch roofs and along the north face; the mapped steps at its
  // west end (52, 24 to 54, 19) climb from it to the footpath, and the stair's walkway crosses it (civilBuilding.ts).
  'Department of Civil Engineering': {
    forecourt: [[51, 22.5], [55, 22.5], [55, 17.5], [73, 17.5], [73, 30.4], [51, 30.4]],
  },
};

/**
 * Unnamed footprints, found by the middle of their outline (within 1.5 m): a `ref` to know them by (customExteriors.ts
 * looks it up) and any corrections. The houses round the main gate, from photographs taken at it: the grey block of
 * brick-tile panels inside on the left, the red-and-green house with shops outside on the right, and the blue-grey
 * house outside on the left, three storeys with balconies (the drone measured only a 2.5 m part of it).
 */
export const BUILDINGS_AT: { at: Pt; ref: string; o?: BuildingOverride }[] = [
  // Walk-in like the campus's own buildings (the user asked for them, 2026-12-18), furnished as homes, the red
  // house with its shops on the ground floor (interiors/program.ts 'house', 'shophouse'). Not the blue house: its
  // mapped footprint is a 27 m² sliver of it, too small for rooms and a stair over three storeys.
  { at: [149.9, -225.3], ref: 'gate-grey-block', o: { use: 'house', enterable: true } },
  { at: [141.0, -246.0], ref: 'gate-red-house', o: { use: 'shophouse', enterable: true } },
  { at: [171.4, -234.4], ref: 'gate-blue-house', o: { levels: 3, height: 8.6 } },
];

/** A roofed footbridge between two buildings (`ref`s) on an upper floor: its centreline from one wall to the other. */
export interface BridgeData {
  between: [string, string];
  /** Where the bridge meets each building's wall (world x, z). */
  ends: [Pt, Pt];
  width: number;
  /** The floor it joins (1 = first floor above the ground floor). */
  floor: number;
}

/**
 * The Administration building is two halves with a gap between them, joined on the first floor by a
 * roofed bridge with half railings: open below (a path runs under it) and open to the sky above it.
 * The map has the whole group as one outline; these outlines come from the drone survey (the roof
 * photo and heights): the west half (the Administration Section and the Exam Section), and the east
 * half with its rounded stair hall on the gap side, where the bridge lands. Both have two floors under
 * green metal roofs that rise toward the gap. Their stone walls, gable roofs (ridges near the gap), ochre bands
 * and the drum's cap are built from photographs of the front by adminBuilding.ts (customExteriors.ts): the roof
 * fields here are what world.ts would build without it.
 */
const ROUND: Pt[] = (() => {
  // The stair hall's rounded north end: a half circle from its west wall to the east half's.
  const out: Pt[] = [];
  const [cx, cz, r] = [97.65, -137.75, 2.45];
  for (let k = 0; k <= 8; k += 1) {
    const a = Math.PI + (k / 8) * Math.PI;
    out.push([+(cx + Math.cos(a) * r).toFixed(2), +(cz + Math.sin(a) * r).toFixed(2)]);
  }
  return out;
})();

const ADMIN_COMMON = {
  kind: 'yes', inside: true, levels: 2, height: 6.8, use: 'admin', scanned: true,
  wall: '#8f9186', roof: '#6c8c80', roofShape: 'shed', roofForm: 'shed' as const, roofRise: 2.6,
};

export const BUILDING_REPLACEMENTS: Record<string, BuildingData[]> = {
  // The Department of Civil Engineering ("B block"). The map drew its north porch as part of the block (a 9.3 by
  // 3.8 m wing, built four storeys tall); the drone survey and photographs show a plain block of four storeys (eaves
  // 15 m up) under a hipped roof, notched in the middle of its south side, with a one-storey porch roof either side
  // of a stair up to its first-floor door on the north. civilBuilding.ts builds the porch, stair and roof. The
  // ground-floor door is in the yard by the west porch roof (as photographed), near the steps down from the footpath.
  'Department of Civil Engineering': [
    {
      name: 'Department of Civil Engineering', kind: 'college', inside: true, scanned: true, levels: 4, height: 14,
      wall: '#edebd7', roof: '#5d7a79', roofShape: 'flat',
      pts: [[48.2, 48.0], [48.2, 30.6], [74.1, 30.6], [74.1, 48.0], [65.6, 48.0], [65.6, 45.7], [57.3, 45.7], [57.3, 48.0]],
      door: [56.1, 30.6],
      upperDoors: [{ x: 61.15, z: 30.6, floor: 1, w: 1.6 }],
    },
  ],
  Addministrative: [
    {
      ...ADMIN_COMMON,
      name: 'Addministrative',
      ref: 'admin-west',
      pts: [[71.4, -140.6], [80.8, -140.6], [80.8, -139.0], [91.0, -139.0], [91.0, -123.5], [80.8, -123.5], [80.8, -121.0], [71.4, -121.0]],
      // The roof rises east, toward the gap.
      roofRidge: [91.0, -131.3],
      upperDoors: [{ x: 91.0, z: -131.3, floor: 1 }],
      floorWith: ['admin-east'],
    },
    {
      ...ADMIN_COMMON,
      ref: 'admin-east',
      pts: [
        [95.2, -128.1], ...ROUND, [100.1, -137.0], [106.4, -137.0], [106.4, -140.0], [116.0, -140.0],
        [116.0, -123.0], [106.4, -123.0], [106.4, -125.6], [100.1, -125.6], [100.1, -128.1],
      ],
      // The metal roof covers the main block and rises west; the stair hall has a flat roof.
      roofPts: [[100.1, -137.0], [106.4, -137.0], [106.4, -140.0], [116.0, -140.0], [116.0, -123.0], [106.4, -123.0], [106.4, -125.6], [100.1, -125.6]],
      roofRidge: [100.1, -131.3],
      upperDoors: [{ x: 95.2, z: -131.3, floor: 1 }],
      floorWith: ['admin-west'],
    },
  ],
};

export const BRIDGES: BridgeData[] = [
  { between: ['admin-west', 'admin-east'], ends: [[91.0, -131.3], [95.2, -131.3]], width: 3.1, floor: 1 },
];
