// Road polylines for Kalki and the time trial. The points were copied from mapped roads
// (OpenStreetMap service roads in campusData.json); nothing here is invented.
// Shared by both story versions. No imports with side effects: scripts/check-story.mjs loads this in Node.

import type { Pt } from '../geo.ts';

export const RING_EAST: Pt[] = [[229, -56], [230, -35], [231, -18], [232, 12], [233, 40], [227, 48], [217, 57], [187, 85], [174, 91]];
export const RING_NORTH: Pt[] = [[163, 91], [129, 90], [106, 97], [82, 107], [66, 99], [49, 79], [34, 65], [16, 66], [11, 72], [-17, 120], [-37, 145]];
/** Mission 1's getaway: from behind the RIC past the fountain and the gate road, then up to the workshops. */
export const ESCAPE: Pt[] = [[20.8, -106.6], [40, -130], [65, -161], [82, -174], [95, -173], [103, -170], [128, -168], [155, -165], [165, -160], [228, -92], [229, -73], [229, -56]];
/**
 * The road from the gate-road junction round the east side of the fountain loop and out to the
 * main gate (two mapped service roads, joined end to end).
 */
export const GATE_ROAD: Pt[] = [[100.1, -170.8], [94.8, -172.6], [96.3, -174.7], [96.8, -177], [96.3, -179.5], [95.6, -183.7], [94.8, -189.4], [98.7, -192.3], [153.8, -241.1], [155.6, -242.6], [162.2, -248.7], [172.6, -257.3]];
/** V2 mission 10: from the east ring road down to the main gate (ESCAPE driven backwards, then GATE_ROAD). */
export const RING_TO_GATE: Pt[] = [[229, -56], [229, -73], [228, -92], [165, -160], [155, -165], [128, -168], [103, -170], ...GATE_ROAD];
/**
 * V2 mission 10's chase: RING_TO_GATE up to about 9 m short of the main gate (it stands where the
 * gate road passes through the campus wall, by the guard room), so MITRA shuts it in front of
 * Sumit's motorbike (C9) rather than behind it.
 */
export const RING_TO_INSIDE_GATE: Pt[] = [...RING_TO_GATE.slice(0, -4), [149.3, -237.1]];
/** Mission 10: Mama, out of the guard room, just inside the gate on its side. */
export const BY_GUARD_ROOM: Pt = [152.7, -242.1];
/** The time-trial sprint: the east ring road north, then west to the hostels (story 3's mission 8 chase runs it all). */
export const TRIAL_ROUTE: Pt[] = [[229, -73], ...RING_EAST, ...RING_NORTH];
/**
 * The Kalki Time Trial's course: TRIAL_ROUTE as far as the hostel gate, where the road passes the Hostel Guard
 * Room (at -24, 121), instead of on in among the hostel blocks.
 */
export const TRIAL_COURSE: Pt[] = [[229, -73], ...RING_EAST, ...RING_NORTH.slice(0, -1), [-20.2, 124]];
/** Where Kalki waits when the story starts (the asphalt ring road by the workshops). */
export const KART_HOME = { x: 229, z: -45, heading: 0 };


/** Time-trial medals (seconds), for TRIAL_COURSE (about 440 m; the longer course to the hostels was 52 / 62 / 78). */
export const TRIAL_MEDALS = [
  { name: 'Gold', time: 49, coins: 200 },
  { name: 'Silver', time: 58, coins: 110 },
  { name: 'Bronze', time: 73, coins: 60 },
];

/**
 * Story 3: the north ring road driven east (RING_NORTH backwards), then the east ring road south as far
 * as the workshops' corner (RING_EAST backwards, to its [232, 12] point, beside the Car Wash Garage).
 * Both are mapped roads already used above; nothing new is drawn.
 */
export const NORTH_TO_WORKSHOPS: Pt[] = [...[...RING_NORTH].reverse(), ...[...RING_EAST].reverse().slice(0, 6)];

/**
 * Story 3: Lamachaur Marg south from the main gate, copied point for point from the mapped road
 * (campusData.json `lines`, "Lamachaur Marg"), past the Thakali Restaurant, Happy Cafe, Shahi Khaja Ghar,
 * Popular pool house and Spicy and Chat house frontages. Outside the wall; walkable (checked in play).
 */
export const LAMACHAUR_SOUTH: Pt[] = [[172.6, -257.3], [164, -277.2], [144.5, -313.6], [140.6, -321], [125.6, -346.6]];

/**
 * Story 3, Day 7: from the workshops' corner of the east ring road (beside the Car Wash Garage) north, then round
 * the ring towards the gate road, stopping at the corner before the fountain junction (the fest crowd stands at
 * the junction, so the chase never reaches it). RING_EAST's first points backwards, then RING_TO_GATE's next four.
 */
export const WORKSHOPS_TO_GATE_CORNER: Pt[] = [...RING_EAST.slice(0, 4)].reverse().concat(RING_TO_GATE.slice(1, 5));

/**
 * Story 3's optional Tech Fest Sprint (a second time-trial course): the service road from the Saraswati Temple
 * corner past the RIC (its first stretch is mission 1's getaway, driven the other way), then on along the next
 * mapped service road past WRC Triangle Park to the tennis and basketball courts. Two mapped service roads
 * (campusData.json `lines`), copied point for point; 6.6 m or more from every building and 7.2 m from every wall.
 * It keeps well away from the fountain junction, where the fest crowd stands on day 7.
 */
export const FEST_SPRINT: Pt[] = [
  [64.7, -161.3], [12.8, -97.1], [-10.1, -69.5], [-32.3, -41.3], [-37.2, -36.4], [-41.9, -32.7], [-47.3, -29.3], [-58.7, -24.9],
  [-64.5, -21.9], [-85.5, -12.6], [-96.9, -5.7], [-106.1, 2], [-119.1, 18.2], [-122, 22.7], [-122.8, 24], [-128.2, 32.3], [-137.6, 47.1],
];

/** Medals for the Tech Fest Sprint (seconds): the ring-road trial's pace scaled to this shorter, twistier course. */
export const FEST_SPRINT_MEDALS = [
  { name: 'Gold', time: 35, coins: 150 },
  { name: 'Silver', time: 42, coins: 80 },
  { name: 'Bronze', time: 52, coins: 40 },
];

/** Story 3's optional robotics demo run: the north ring road past the courts to the hostel guard room (RING_NORTH's middle). */
export const DEMO_COURSE: Pt[] = RING_NORTH.slice(3, 10);
