// The seven days of story 3 and the 35 missions planned in them (docs/AFTER_HOURS_MISSION_MATRIX.md).
// A story-level list, not a mission field: the location card and the HUD read the day from here, and
// the validator checks that every built mission is in it, in order.

import { DAYS } from './text.ts';

/** Every planned mission id by day, five a day. Built missions are in missions.ts; the rest come later. */
export const PLAN: string[][] = [
  ['v3-cold-start', 'v3-ghost-input', 'v3-test-course', 'v3-after-curfew', 'v3-unknown-vehicle'],
  ['v3-missing-teeth', 'v3-borrowed-credentials', 'v3-wrong-delivery', 'v3-measure-twice', 'v3-one-vehicle'],
  ['v3-dead-channel', 'v3-backup', 'v3-unbalanced-load', 'v3-load-bearing', 'v3-eyes-on-the-ring'],
  ['v3-wrong-way-in', 'v3-false-floor', 'v3-signal-jam', 'v3-decoy-run', 'v3-map-on-the-table'],
  ['v3-night-register', 'v3-second-key', 'v3-crate-on-wheels', 'v3-temporary-works', 'v3-familiar-faces'],
  ['v3-counterbuild', 'v3-clean-signal', 'v3-secure-the-exit', 'v3-false-alarm', 'v3-breakout'],
  ['v3-doors-open', 'v3-lights-out', 'v3-hold-the-ground', 'v3-convoy-intercept', 'v3-last-call'],
];

/** The day a mission belongs to: "DAY 1 · 7 DAYS TO SHOWTIME" (null for a mission not in the plan). */
export function chapterOf(missionId: string): { day: number; title: string; label: string } | null {
  const i = PLAN.findIndex((d) => d.includes(missionId));
  if (i < 0) return null;
  const d = DAYS[i];
  return { day: d.day, title: d.title, label: `Day ${d.day} · ${d.left}` };
}

/** Who hands over a missed clue at the end of each built mission (its lead). */
export const LEAD: Record<string, string> = {
  'v3-cold-start': 'raju', 'v3-ghost-input': 'asha', 'v3-test-course': 'pema', 'v3-after-curfew': 'bahadur', 'v3-unknown-vehicle': 'asha',
  'v3-missing-teeth': 'raju', 'v3-borrowed-credentials': 'asha', 'v3-wrong-delivery': 'bahadur', 'v3-measure-twice': 'pema', 'v3-one-vehicle': 'asha',
  'v3-dead-channel': 'asha', 'v3-backup': 'asha', 'v3-unbalanced-load': 'raju', 'v3-load-bearing': 'pema', 'v3-eyes-on-the-ring': 'bahadur',
  'v3-wrong-way-in': 'pema', 'v3-false-floor': 'pema', 'v3-signal-jam': 'asha', 'v3-decoy-run': 'raju', 'v3-map-on-the-table': 'asha',
  'v3-night-register': 'bahadur', 'v3-second-key': 'bahadur', 'v3-crate-on-wheels': 'raju', 'v3-temporary-works': 'pema', 'v3-familiar-faces': 'bahadur',
  'v3-counterbuild': 'raju', 'v3-clean-signal': 'asha', 'v3-secure-the-exit': 'bahadur', 'v3-false-alarm': 'asha', 'v3-breakout': 'asha',
  'v3-doors-open': 'pema', 'v3-lights-out': 'asha', 'v3-hold-the-ground': 'pema', 'v3-convoy-intercept': 'raju', 'v3-last-call': 'bahadur',
};

/**
 * Each day's weather (docs/STORY_V3_TECHFEST.md section 7): days 1, 2, 5 and 7 clear, day 3 drizzle, day 4 storm,
 * day 6 drizzle. Every mission of a day has its day's weather.
 */
export const DAY_WEATHER: ('clear' | 'drizzle' | 'storm')[] = ['clear', 'clear', 'drizzle', 'storm', 'clear', 'drizzle', 'clear'];
