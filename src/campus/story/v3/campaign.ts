// Story 3's seven-day campaign, as data (the engine side is ../../campaign.ts and ../../festDressing.ts).
//
//   MILESTONES  what finishing each mission changes: Rakshak-1's condition and repairs, Asha's systems (cs),
//               Lucia's routes and layout, Mama's patrol, and the crew's entry points found. Applied in
//               mission order to CAMPAIGN_START, so the state of any save is rebuilt from its progress alone.
//   DRESSING    how the campus readies for Tech Fest: existing props (propModels.ts PROP_IDS) at named places,
//               from the day each appears. Day 1 is an ordinary campus after hours; day 7 is the fest. Decoration
//               only (no colliders), kept off every chase and drive route and clear of mission objectives.
//   BANNER_DAY  the fest banner over the main gate appears from this day.
//
// Words are in text.ts (DAYS: the countdown and each day's one-line recap).

import type { Where } from '../types.ts';

export interface Milestone {
  rakshak?: string;
  repair?: string;
  cs?: string;
  route?: string;
  patrol?: string;
  entries?: string[];
}

/** Before the first mission: Rakshak on its night test, nothing known to be wrong. */
export const CAMPAIGN_START = { rakshak: 'on test', cs: 'normal', route: 'as drawn', patrol: 'routine' };

/** The values each status can take, in story order (the validator holds MILESTONES to them). */
export const STATUS_VALUES = {
  rakshak: ['on test', 'crashed: nav module stolen', 'gearbox rebuilt', 'hub replaced', 'nav module recovered', 'locked with the override', 'stolen', 'recovered', 'on display'],
  cs: ['normal', 'compromised', 'traced', 'secured', 'restored'],
  route: ['as drawn', 'altered', 'mapped', 'secured'],
  patrol: ['routine', 'watching', 'alert', 'posted', 'closed'],
};

export const MILESTONES: Record<string, Milestone> = {
  'v3-cold-start': { rakshak: 'crashed: nav module stolen', repair: 'Drive module reseated' },
  'v3-ghost-input': { cs: 'compromised' },
  'v3-test-course': { route: 'altered' },
  'v3-after-curfew': { patrol: 'watching', entries: ['Main gate: a night delivery that never signed out'] },
  'v3-missing-teeth': { rakshak: 'gearbox rebuilt', repair: 'Gearbox rebuilt' },
  'v3-wrong-delivery': { entries: ['Hostel footpath'] },
  'v3-dead-channel': { cs: 'traced' },
  'v3-unbalanced-load': { rakshak: 'hub replaced', repair: 'Swapped hub replaced' },
  'v3-eyes-on-the-ring': { patrol: 'alert' },
  'v3-wrong-way-in': { route: 'mapped', entries: ['WRC Parapet cut', 'Store yard barrier B'] },
  'v3-second-key': { entries: ['Guest House side gate'] },
  'v3-crate-on-wheels': { rakshak: 'nav module recovered', repair: 'Nav module pins straightened' },
  'v3-temporary-works': { entries: ['Gate road quick-release footings'] },
  'v3-counterbuild': { repair: 'Kalki tuned for the chase' },
  'v3-clean-signal': { cs: 'secured', rakshak: 'locked with the override' },
  'v3-secure-the-exit': { patrol: 'posted' },
  'v3-false-alarm': { entries: ['Verge by the Volleyball Court (loading point)'] },
  'v3-lights-out': { cs: 'restored' },
  'v3-hold-the-ground': { route: 'secured', rakshak: 'stolen' },
  'v3-convoy-intercept': { rakshak: 'recovered' },
  'v3-last-call': { patrol: 'closed' },
  'v3-showtime': { rakshak: 'on display', patrol: 'routine' },
};

/** The accusation is made in this mission: the evidence board is "solved" from then on. */
export const BOARD_SOLVED_BY = 'v3-map-on-the-table';

/** The fest banner over the main gate goes up on this day (supplier signage, day 5). */
export const BANNER_DAY = 5;

/**
 * One row of props: `count` of them `gap` metres apart, along the wall from `at` (as `beside` runs), each turned
 * `turn` radians from the place's facing. Appears from `day` on.
 */
export interface DressingRow {
  day: number;
  prop: string;
  at: Where;
  count?: number;
  gap?: number;
  turn?: number;
}

const AW2 = 'Automobile Workshop II';
const RIC = 'Research and Innovation Centre (RIC)';

export const DRESSING: DressingRow[] = [
  // Day 1: an ordinary campus after hours, the first boxes of fest material by the RIC and Jay's tool cart.
  { day: 1, prop: 'cardboard_box_01', at: { building: RIC, beside: -6 }, count: 3, gap: 0.9 },
  { day: 1, prop: 'tool_cart', at: { building: AW2, beside: -7 } },
  // Day 2: the workshops busy with project work, and building material by the Machining Workshop.
  { day: 2, prop: 'portable_welding_cart', at: { building: 'Welding/Fabrication Workshop', beside: 6 } },
  { day: 2, prop: 'old_tyre', at: { building: 'Automobile Workshop I', beside: -7 }, count: 3, gap: 0.9 },
  { day: 2, prop: 'cement_bag', at: { building: 'Machining Workshop', beside: -8 }, count: 4, gap: 0.7 },
  // Day 3: project booths taking shape: tables and chairs along WRC Ground's west side, posters by the departments.
  { day: 3, prop: 'SchoolDesk_01', at: { area: 'WRC Ground', dx: -30, dz: 2 }, count: 4, gap: 1.6 },
  { day: 3, prop: 'plastic_monobloc_chair_01', at: { area: 'WRC Ground', dx: -30, dz: 4 }, count: 4, gap: 1.6, turn: Math.PI },
  { day: 3, prop: 'standing_chalkboard_01', at: { building: 'Department of Electronics and Computer Engineering', beside: -6 }, count: 2, gap: 2.2 },
  // Day 4: temporary barriers and a changed layout on the ground's west edge; work lights up.
  { day: 4, prop: 'concrete_road_barrier', at: { area: 'WRC Ground', dx: -34, dz: 14 }, count: 4, gap: 2.1, turn: Math.PI / 2 },
  { day: 4, prop: 'flood_lights', at: { area: 'WRC Ground', dx: -26, dz: -8 }, count: 2, gap: 9 },
  { day: 4, prop: 'WetFloorSign_01', at: { building: 'Department of Civil Engineering', beside: -6 } },
  // Day 5: supplier crates and drums dropped by the stands at WRC Ground's north end (the Store's own yard is on the
  // ring road), and security attention: barriers across the WRC Parapet cut the crew made.
  { day: 5, prop: 'cardboard_box_01', at: { area: 'WRC Ground', dx: -52, dz: -6 }, count: 5, gap: 0.8 },
  { day: 5, prop: 'Barrel_01', at: { area: 'WRC Ground', dx: -52, dz: -3 }, count: 3, gap: 0.9 },
  { day: 5, prop: 'concrete_road_barrier', at: { area: 'WRC Parapet', dx: -12, dz: -2 }, count: 3, gap: 2.1 },
  // Day 6: near-complete setup: the food area in BP Park (open lawn; the Cafeteria's own frontage has no room), lights
  // at the auditorium, more booths.
  { day: 6, prop: 'round_wooden_table_01', at: { area: 'BP Park', dx: -9, dz: -7 }, count: 3, gap: 2.6 },
  { day: 6, prop: 'plastic_monobloc_chair_01', at: { area: 'BP Park', dx: -9.5, dz: -5.6 }, count: 6, gap: 1.3, turn: Math.PI },
  { day: 6, prop: 'flood_lights', at: { point: 'WRC Auditorium', outside: 'wall', beside: -9 }, count: 2, gap: 8 },
  { day: 6, prop: 'SchoolDesk_01', at: { area: 'WRC Ground', dx: -30, dz: 10 }, count: 3, gap: 1.6 },
  // Day 7: the fest: plants at the auditorium, bins by the food area and the booths, the stands complete.
  { day: 7, prop: 'potted_plant_04', at: { point: 'WRC Auditorium', outside: 'wall', beside: 4 }, count: 2, gap: 3.2 },
  { day: 7, prop: 'metal_trash_can', at: { area: 'BP Park', dx: -1.5, dz: -7 }, count: 2, gap: 1.2 },
  { day: 7, prop: 'metal_trash_can', at: { area: 'WRC Ground', dx: -30, dz: -2 } },
  { day: 7, prop: 'plastic_monobloc_chair_01', at: { area: 'WRC Ground', dx: -30, dz: 12 }, count: 3, gap: 1.6, turn: Math.PI },
  { day: 7, prop: 'potted_plant_02', at: { building: RIC, beside: 5 }, count: 2, gap: 1.4 },
];
