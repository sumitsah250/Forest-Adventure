// The seven-day campaign layer (story 3): one compact record in the save, `profile.campaign`, rebuilt by
// syncCampaign from what the save already holds, so there is no second store to drift:
//
//   day          the chapter being played (1-7). The only field kept for its own sake: it moves on only when a
//                day transition is shown (main.ts), never by finishing a mission alone. A save made before the
//                campaign existed gets the day of its next mission, so no transition is forced on it.
//   daysLeft, festival   the countdown, from the day (7 down to 2, then 0: Tech Fest today; 'over' once finished)
//   done, next   main missions finished (profile.story) and the one unlocked next
//   evidence, board      clue cards earned (profile.clues) and the board: locked, open (the 'board' unlock), solved
//   rakshak, repairs, cs, route, patrol, entries   the story's milestones (story data) applied in mission order
//   finale, freeRoam     the story finished (the ending entry done), and the free roam that follows it
//
// Rebuilding is idempotent: a retried mission, a replay or a reload never duplicates anything. Other progress
// (coins, upgrades, paints, shards, records, side activities) is not touched here.

import { CAMPAIGN, MISSIONS } from './story.ts';
import type { Profile } from './profile.ts';

export interface CampaignState {
  v: 1;
  day: number;
  daysLeft: number;
  festival: 'countdown' | 'today' | 'over';
  done: string[];
  next: string | null;
  evidence: string[];
  board: 'locked' | 'open' | 'solved';
  rakshak: string;
  repairs: string[];
  cs: string;
  route: string;
  patrol: string;
  entries: string[];
  finale: 'pending' | 'complete';
  freeRoam: boolean;
}

/** The day (1-7) a main mission belongs to, or null (not a main mission: the ending, or another story). */
export function dayOf(missionId: string): number | null {
  if (!CAMPAIGN) return null;
  const i = CAMPAIGN.plan.findIndex((d) => d.includes(missionId));
  return i < 0 ? null : i + 1;
}

/** The day of the mission at `index` in MISSIONS (null for the ending). */
export const dayOfIndex = (index: number): number | null => (MISSIONS[index] ? dayOf(MISSIONS[index].id) : null);

/** Rebuilds `p.campaign` from the save's progress (story 3 only; null otherwise). Returns it. */
export function syncCampaign(p: Profile): CampaignState | null {
  if (!CAMPAIGN) return null;
  const plan = CAMPAIGN.plan.flat();
  const finished = Math.min(p.story, MISSIONS.length);
  const doneAll = MISSIONS.slice(0, finished).map((m) => m.id);
  const done = doneAll.filter((id) => plan.includes(id));
  const next = finished < MISSIONS.length ? MISSIONS[finished].id : null;
  const nextDay = next ? dayOf(next) ?? 7 : 7;
  // The day: kept from the save, never ahead of the next mission's day, never before day 1. A save without
  // a campaign record (made before it existed) starts on its next mission's day.
  const day = Math.max(1, Math.min(nextDay, p.campaign?.day ?? nextDay));
  const s = { ...CAMPAIGN.start, repairs: [] as string[], entries: [] as string[] };
  for (const id of doneAll) {
    const m = CAMPAIGN.milestones[id];
    if (!m) continue;
    if (m.rakshak) s.rakshak = m.rakshak;
    if (m.cs) s.cs = m.cs;
    if (m.route) s.route = m.route;
    if (m.patrol) s.patrol = m.patrol;
    if (m.repair && !s.repairs.includes(m.repair)) s.repairs.push(m.repair);
    for (const e of m.entries ?? []) if (!s.entries.includes(e)) s.entries.push(e);
  }
  const finale = doneAll.includes(CAMPAIGN.ending) ? 'complete' : 'pending';
  const state: CampaignState = {
    v: 1,
    day,
    daysLeft: CAMPAIGN.days[day - 1]?.daysLeft ?? 0,
    festival: finale === 'complete' ? 'over' : day >= 7 ? 'today' : 'countdown',
    done,
    next,
    evidence: Object.keys(p.clues).filter((id) => p.clues[id]).sort((a, b) => Number(a.slice(1)) - Number(b.slice(1))),
    board: done.includes(CAMPAIGN.boardSolvedBy) ? 'solved' : p.unlocks.includes('board') ? 'open' : 'locked',
    rakshak: s.rakshak,
    repairs: s.repairs,
    cs: s.cs,
    route: s.route,
    patrol: s.patrol,
    entries: s.entries,
    finale,
    freeRoam: finale === 'complete',
  };
  p.campaign = state;
  return state;
}

/**
 * The days whose transitions must play before the mission at `index` can begin (none for a replay, the ending,
 * or a mission of the current day). Normally one: the day the mission opens.
 */
export function transitionsDue(p: Profile, index: number): number[] {
  if (!CAMPAIGN || !p.campaign) return [];
  const target = dayOfIndex(index);
  if (target === null) return [];
  const out: number[] = [];
  for (let d = p.campaign.day + 1; d <= target; d += 1) out.push(d);
  return out;
}

/** A day transition was shown: the campaign is now on `day`. */
export function enterDay(p: Profile, day: number): void {
  if (!p.campaign) syncCampaign(p);
  if (!p.campaign) return;
  p.campaign.day = Math.max(p.campaign.day, day);
  syncCampaign(p);
}

/** The countdown line for the HUD and the cards: "DAY 2 · 6 DAYS TO TECH FEST". */
export function countdownFor(day: number): string {
  const d = CAMPAIGN?.days[day - 1];
  return d ? `Day ${d.day} · ${d.left}`.toUpperCase() : '';
}
