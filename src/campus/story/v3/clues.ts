// Story 3's fourteen clues (docs/STORY_V3_TECHFEST.md, section 6). The ids c1..c14 are the engine's; in
// story 3 they mean only what is written here, and every one agrees with the hidden truth:
// Kestrel Event Supply (KES), a fictional supplier crew, unbolted Rakshak's nav module after spoofing a
// "steer left" with a copy of Asha's laptop key, moved Lucia's barriers with a forged Revision C, used a
// copy of Jay's workshop key and copied project files: recon and rehearsal for a fest-day heist.
//
// Gold: found by the player. Silver: handed over at mission end by that mission's lead.
// Clues of missions not built yet (Day 5 on: c12, c14) are listed so the board and the validator know them.

import type { ClueDef, ClueId } from '../types.ts';

export const CLUES: ClueDef[] = [
  { id: 'c1', mission: 'v3-cold-start', title: 'Unbolted, not broken', text: 'The nav module\'s four bolts were undone with a socket. Nothing sheared in the crash.', pointsTo: 'crew', role: 'evidence' },
  { id: 'c2', mission: 'v3-ghost-input', title: 'Asha\'s signature', text: 'The "steer left" at 10:02 PM carries the signature of Asha\'s test laptop.', pointsTo: 'asha', role: 'false-lead' },
  { id: 'c3', mission: 'v3-test-course', title: 'Lucia\'s name on the plan', text: 'The moved barriers match the setup plan, and Lucia\'s name is printed on it.', pointsTo: 'pema', role: 'false-lead' },
  { id: 'c4', mission: 'v3-after-curfew', title: '9:58 PM, no exit', text: '"KES delivery, 1 rider" came in at 9:58 PM. Nobody signed him out.', pointsTo: 'crew', role: 'evidence' },
  { id: 'c5', mission: 'v3-unknown-vehicle', title: 'Crate tag KES-07', text: 'A torn crate tag: KES-07, "RIC, fragile". Kestrel Event Supply.', pointsTo: 'crew', role: 'evidence' },
  { id: 'c6', mission: 'v3-borrowed-credentials', title: 'Two places at once', text: 'Asha\'s login was busy in the Internet Zone at 10:02 PM, while Lucia\'s photo puts her at the test course.', pointsTo: 'asha', role: 'clears', clears: 'asha' },
  { id: 'c7', mission: 'v3-measure-twice', title: 'Revision C', text: 'The committee file stops at Lucia\'s Revision B. Revision C came from an address that only looks like the committee\'s.', pointsTo: 'pema', role: 'clears', clears: 'pema' },
  { id: 'c8', mission: 'v3-missing-teeth', title: 'Jay\'s key, 9:50 PM', text: 'The workshop key log shows Jay\'s key used at 9:50 PM, just before the parts went.', pointsTo: 'raju', role: 'false-lead' },
  { id: 'c9', mission: 'v3-unbalanced-load', title: 'The 19 mm socket', text: 'The wheel nuts were turned with a 19 mm socket stamped KES-HIRE. Jay\'s kit has no 19 mm.', pointsTo: 'raju', role: 'clears', clears: 'raju' },
  { id: 'c10', mission: 'v3-one-vehicle', title: 'Crate KES-07', text: 'Gears from the workshops, a Computer project board and a survey prism, packed together.', pointsTo: 'crew', role: 'evidence' },
  { id: 'c11', mission: 'v3-backup', title: 'KES-LAPTOP-2', text: 'Three project folders were copied to a device named KES-LAPTOP-2.', pointsTo: 'crew', role: 'evidence' },
  { id: 'c12', mission: 'v3-night-register', title: 'One phone, three names', text: 'KES, K.E. Lights and KES Tent & Barrier signed in with the same phone number and hand.', pointsTo: 'crew', role: 'evidence' },
  { id: 'c13', mission: 'v3-false-floor', title: 'The staging list', text: 'Under a false floor in the Store: "Day 7, 6:15 lights, barrier B, gate road", with three items ticked.', pointsTo: 'crew', role: 'evidence' },
  { id: 'c14', mission: 'v3-temporary-works', title: 'Quick-release footings', text: 'The gate-road barrier footings are drilled to drop out in seconds. That is an exit, not a fence.', pointsTo: 'crew', role: 'evidence' },
];

/** Story 3 has no never-announced clues and none that are always given gold. */
export const QUIET_CLUES: ClueId[] = [];
export const ALWAYS_GOLD: ClueId[] = [];

/** The board's columns: the three students (false leads point at them), then the outsiders. */
export const SUSPECTS = ['raju', 'asha', 'pema'];
export const OUTSIDERS = 'crew';
/** The outsiders' column is "Outsiders?" until a card names the supplier (the crate tag, or the crate). */
export const OUTSIDERS_NAMED: { name: string; after: ClueId[] } = { name: 'Kestrel Event Supply', after: ['c5', 'c10'] };

/**
 * The accusation in mission 20 (v3-map-on-the-table): the player names the outsiders' column and puts one card
 * on each question. Every accepted card is found by mission 17.
 */
export const ACCUSATION: { question: string; accepts: ClueId[] }[] = [
  { question: 'Who walks in and out after curfew?', accepts: ['c4', 'c5'] },
  { question: 'Whose hands took the parts and the files?', accepts: ['c1', 'c10', 'c11'] },
  { question: 'What are they getting ready for?', accepts: ['c13'] },
];

/** A wrong accusation shows the card that clears that student. */
export const WRONG_ACCUSATION: Record<'raju' | 'asha' | 'pema', ClueId[]> = { raju: ['c9'], asha: ['c6'], pema: ['c7'] };
