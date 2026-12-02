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
}

export const BUILDING_OVERRIDES: Record<string, BuildingOverride> = {
  // Three storeys with departments, classrooms and labs inside.
  'Research and Innovation Centre (RIC)': { levels: 3, height: 10.8, enterable: true },
  // The library's gate is in the recess on its east side, where the paved path from the east ends.
  'WRC Library': { door: [19.2, -28.2] },
};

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
 * half with its rounded white stair hall on the gap side, where the bridge lands. Both have two floors
 * under green metal roofs that rise toward the gap.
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
