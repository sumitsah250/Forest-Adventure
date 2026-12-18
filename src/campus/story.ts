// The Campus Quest story: which version is playing, and its data.
//
// Three stories, side by side:
//   1  the original sixteen missions                         (story/v1.ts)
//   2  the ten-mission rewrite, docs/STORY_V2.md              (story/v2/)
//   3  "Seven Days to Showtime", docs/STORY_V3_TECHFEST.md   (story/v3/), built day by day
//
// Every other file imports the story from here, so switching version needs no other change.
// Pick one in the address bar with ?story=1, 2 or 3; otherwise DEFAULT_STORY_VERSION plays.

import * as v1 from './story/v1.ts';
import * as v2 from './story/v2/index.ts';
import * as v3 from './story/v3/index.ts';
import { INTRO_LINES } from './story/intros.ts';
import { CUTSCENES as V2_CUTSCENES } from './story/v2/cutscenes.ts';
import { ROOMS as V2_ROOMS, SCENES as V2_SCENES, TEST_SCENES as V2_TEST_SCENES } from './story/v2/scenes.ts';
import { CUTSCENES as V3_CUTSCENES, DAY_CUTS as V3_DAY_CUTS } from './story/v3/cutscenes.ts';
import type { Outfit } from '../character/humanoid.ts';
import type { ClueDef, ClueId, CutsceneDef, MissionDef as MissionDefT, SceneDef, Step, StoryRoom, Suspect } from './story/types.ts';

export type { Anchor, ClueDef, ClueId, CutEvent, CutsceneDef, CutsceneId, Ease, ItemDef, ItemModel, MissionDef, NpcDef, PuzzleDef, SceneDef, ShotDef, Sky, Step, StoryRoom, Suspect, TodoId, Where } from './story/types.ts';
export { KART_HOME, TRIAL_COURSE, TRIAL_MEDALS, TRIAL_ROUTE } from './story/routes.ts';
export type { InterludeDef, InterludeGame } from './story/v2/index.ts';

export type StoryVersion = 1 | 2 | 3;
const VERSIONS: readonly StoryVersion[] = [1, 2, 3];

/** Flip when a newer story is ready to be the game people get. */
export const DEFAULT_STORY_VERSION: StoryVersion = 1;

const query = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search);

/** ?demo=1: the fest stall build. Name entry, C1 and mission 1 only, then a leaderboard. Never saves. */
export const DEMO_MODE = query.get('demo') === '1';
/** ?debug=1: the developer panel (debug.ts). */
export const DEBUG_MODE = query.get('debug') === '1';

/** The story picked on the title screen (remembered per browser). */
const CHOICE_KEY = 'campus-story-choice';

const asVersion = (s: string | null): StoryVersion | null => VERSIONS.find((v) => String(v) === s) ?? null;

/**
 * A build with one story only (VITE_STORY_LOCK=2 at build time: the Windows release, scripts/build-desktop.mjs). It
 * always plays that story: no picker on the title menu, and no saved choice or address can switch to another.
 * Unset (the web build): all three, as before.
 */
// (`?.`: scripts run this file under plain Node too, where import.meta.env does not exist.)
export const STORY_LOCK: StoryVersion | null = asVersion((import.meta.env?.VITE_STORY_LOCK as string | undefined) ?? null);

function pickVersion(): StoryVersion {
  if (STORY_LOCK) return STORY_LOCK;
  if (DEMO_MODE) return 2;
  const q = asVersion(query.get('story'));
  if (q) return q;
  try {
    const c = asVersion(localStorage.getItem(CHOICE_KEY));
    if (c) return c;
  } catch {
    // Storage blocked: fall back to the default.
  }
  return DEFAULT_STORY_VERSION;
}

/**
 * Switches story from the title screen: remembers the choice and reloads with it (each
 * story's progress is parked and restored by profile.ts, so nothing is lost).
 */
export function chooseStory(v: StoryVersion): void {
  // A one-story build stays on its story (reloading into it).
  if (STORY_LOCK) v = STORY_LOCK;
  try {
    localStorage.setItem(CHOICE_KEY, String(v));
  } catch {
    // Storage blocked: the address bar still carries the choice for this visit.
  }
  const url = new URL(location.href);
  url.searchParams.set('story', String(v));
  location.assign(url.toString());
}

/** The stories for the title screen's picker: name, a short tag line and the card's picture (a still from the
 *  install page's trailer, public/assets/trailer). */
export const STORY_CHOICES: { v: StoryVersion; name: string; tag: string; art: string }[] = [
  { v: 1, name: v1.STORY_NAME, tag: v1.STORY_TAG, art: 'assets/trailer/still-gate.webp' },
  { v: 2, name: v2.T.title.name, tag: v2.T.title.tag, art: 'assets/trailer/still-storm.webp' },
  { v: 3, name: v3.UI.title.name, tag: v3.UI.title.tag, art: 'assets/trailer/still-gate.webp' },
];
/** Heading over the picker. */
export const STORY_PICK = v2.T.title.pick;
/**
 * A story still being built, by version: what to say once its built missions are done (story 3 arrives a
 * day at a time). Absent when the story is whole.
 */
export const UNFINISHED: Partial<Record<StoryVersion, string>> = v3.MISSIONS.length < v3.PLAN.flat().length
  ? { 3: `To be continued: Day ${v3.chapterOf(v3.PLAN.flat()[v3.MISSIONS.length])?.day} · ${v3.chapterOf(v3.PLAN.flat()[v3.MISSIONS.length])?.title}` }
  : {};
/** Every story's mission titles (the save slots name where a save of any story stands). */
export const MISSION_TITLES: Record<StoryVersion, string[]> = {
  1: v1.MISSIONS.map((m) => m.title),
  2: v2.MISSIONS.map((m) => m.title),
  3: v3.MISSIONS.map((m) => m.title),
};

export const STORY_VERSION: StoryVersion = pickVersion();

/** Story 2's text laid under story 3's own interface wording (one level deep: each group is merged). */
function overlay<T extends Record<string, unknown>>(base: T, over: Record<string, unknown>): T {
  const out: Record<string, unknown> = { ...base };
  for (const [k, v] of Object.entries(over)) {
    const b = base[k];
    out[k] = v && typeof v === 'object' && !Array.isArray(v) && b && typeof b === 'object'
      ? { ...(b as object), ...Object.fromEntries(Object.entries(v as object).map(([kk, vv]) => [kk, vv && typeof vv === 'object' && !Array.isArray(vv) ? { ...((b as Record<string, object>)[kk] ?? {}), ...vv } : vv])) }
      : v;
  }
  return out as T;
}

/**
 * The interface wording for stories 2 and 3 (clue cards, the board, name entry, help for stuck players,
 * the bike chase). Story 2's own; story 3 replaces the parts that name story 2's people and plot.
 */
export const V2_TEXT = STORY_VERSION === 3 ? overlay(v2.T, v3.UI) : v2.T;

/** Stories with clue cards, the evidence board and name entry (2 and 3). */
export const HAS_CLUES = STORY_VERSION >= 2;
/** The clues (stories 2 and 3; story 1 has none). */
export const CLUES: ClueDef[] = STORY_VERSION === 3 ? v3.CLUES : STORY_VERSION === 2 ? v2.CLUES : [];
/** Clues never announced (story 2: c1, c2): silver at the start of mission 9 if missed. */
export const QUIET_CLUES: ClueId[] = STORY_VERSION === 3 ? v3.QUIET_CLUES : v2.QUIET_CLUES;
/** Clues always given gold when their mission comes round (story 2: c9, c10). */
export const ALWAYS_GOLD: ClueId[] = STORY_VERSION === 3 ? v3.ALWAYS_GOLD : ['c9', 'c10'];
/** The board's suspect columns, and the clues' `pointsTo` that goes in the last column. */
export const SUSPECTS: Suspect[] = STORY_VERSION === 3 ? (v3.SUSPECTS as Suspect[]) : ['raju', 'asha', 'sumit'];
export const OTHER_COLUMN: string = STORY_VERSION === 3 ? v3.OUTSIDERS : 'hoodie';
/** The last column's heading once any of `after` is found (story 3: "Kestrel Event Supply" after c5 or c10). */
export const OTHER_NAMED: { name: string; after: ClueId[] } | null = STORY_VERSION === 3 ? v3.OUTSIDERS_NAMED : null;
/** The accusation: questions, the clues each accepts, and what clears the innocent. */
export const ACCUSATION = STORY_VERSION === 3 ? v3.ACCUSATION : v2.ACCUSATION;
export const WRONG_ACCUSATION: Partial<Record<Suspect, ClueId[]>> = STORY_VERSION === 3 ? v3.WRONG_ACCUSATION : v2.WRONG_ACCUSATION;
export const CULPRIT: Suspect = STORY_VERSION === 3 ? 'crew' : 'sumit';

const story = STORY_VERSION === 3 ? v3 : STORY_VERSION === 2 ? v2 : v1;

export const MISSIONS = story.MISSIONS;
/** How many of MISSIONS are missions; anything after them is the epilogue (story 2's ending). */
export const MISSION_COUNT = STORY_VERSION === 3 ? v3.MISSION_COUNT : STORY_VERSION === 2 ? v2.MISSION_COUNT : v1.MISSIONS.length;
export const NPCS = story.NPCS;
export const VOICES = story.VOICES;
export const WEATHER = story.WEATHER;
/** The pitch on the title screen (may contain <b>). */
export const STORY_BLURB = STORY_VERSION === 3 ? v3.UI.title.blurb : STORY_VERSION === 2 ? v2.STORY_BLURB : v1.STORY_BLURB;
/** Share of campus (0..1) with its power back once `story` missions are finished. */
export const powerLevel: (story: number) => number = story.powerLevel;
/** Cutscene shot data by id (story 1 has none; its mission intros are built in main.ts). Story 3: Day 7 and the ending. */
/** Story scenes (scenes.ts) and the rooms the story furnishes for them (story 2 only). */
export const SCENES: Partial<Record<string, SceneDef>> = STORY_VERSION === 2 ? V2_SCENES : {};
export const STORY_ROOMS: StoryRoom[] = STORY_VERSION === 2 ? V2_ROOMS : [];
/** The voice test's scenes (story 2, `?voicetest=new` or `old`): not part of the story. */
export const TEST_SCENES: Partial<Record<string, SceneDef>> = STORY_VERSION === 2 ? V2_TEST_SCENES : {};
export const CUTSCENES: Partial<Record<string, CutsceneDef>> = STORY_VERSION === 2 ? V2_CUTSCENES : STORY_VERSION === 3 ? { ...V3_CUTSCENES, ...V3_DAY_CUTS } : {};

/**
 * Story 3's seven-day campaign (campaign.ts rebuilds its state from these; festDressing.ts dresses the campus):
 * the plan by day, the countdown, the milestones each mission sets, the dressing, the day the fest banner goes up,
 * and the mission whose accusation solves the board. Null in stories 1 and 2.
 */
export const CAMPAIGN = STORY_VERSION === 3
  ? {
      plan: v3.PLAN,
      days: v3.DAYS,
      start: v3.CAMPAIGN_START,
      milestones: v3.MILESTONES as Record<string, { rakshak?: string; repair?: string; cs?: string; route?: string; patrol?: string; entries?: string[] }>,
      dressing: v3.DRESSING,
      bannerDay: v3.BANNER_DAY,
      boardSolvedBy: v3.BOARD_SOLVED_BY,
      ending: 'v3-showtime',
    }
  : null;
/**
 * The mission whose cutscene brings the lights back for the rest of it (a cutscene's power change otherwise ends
 * with the cutscene): story 2's backup power, story 3's Lights Out.
 */
export const POWER_HOLD_MISSION: string | null = STORY_VERSION === 2 ? 'v2-backup-power' : STORY_VERSION === 3 ? v3.POWER_HOLD_MISSION : null;
/** Story 3: Rakshak-1, the rover a chase can target (label for the map and the marker); null in stories 1 and 2. */
export const ROVER_LABEL: string = STORY_VERSION === 3 ? v3.UI.roverLabel : 'Rover';
export const HAS_ROVER = STORY_VERSION === 3;
/** Who someone is, for their introduction on first meeting (story/intros.ts), in this story. */
export const INTRO_LINE: Record<string, string> = INTRO_LINES[STORY_VERSION];
/** The prompt by a locked Kalki: story 2's keeper is real staff, so story 3 says who in its own cast has the key. */
export const KALKI_LOCKED: string = STORY_VERSION === 3 ? v3.UI.kalkiLocked : 'Kalki is locked — Dhungana sir has the key';
/** The end-of-story screen's words (story 3's own; stories 1 and 2 keep theirs). */
export const ENDING_SCREEN: { studio: string; name: string; place: string; third: string; blurb: string } | null = STORY_VERSION === 3 ? v3.UI.endScreen : null;
/**
 * Optional side activities (story 3's Tech Fest challenges): missions run by the same engine, kept out of MISSIONS.
 * The engine numbers them from SIDE_BASE (so `index` stays one number), always as replays: they never move the story.
 */
export const SIDE_BASE = 1000;
export const SIDE_MISSIONS: MissionDefT[] = STORY_VERSION === 3 ? v3.SIDE_MISSIONS : [];
/** Story 3's optional Tech Fest content besides the side missions (the board, the sprint, passes, campus life). */
export const FEST = STORY_VERSION === 3
  ? {
      text: v3.FEST,
      board: v3.FEST_BOARD,
      quizIds: v3.QUIZ_IDS,
      sprint: v3.SPRINT,
      passes: v3.FEST_PASSES,
      passCoins: v3.PASS_COINS,
      allPassesBonus: v3.ALL_PASSES_BONUS,
      life: v3.LIFE,
      beats: v3.BEATS,
      patrolBeats: v3.PATROL_BEATS,
      setupSounds: v3.SETUP_SOUNDS,
      crowd: v3.FEST_CROWD,
      krishna: v3.FEST.krishna,
    }
  : null;
/** Mini-games between missions (story 2 only), and Bug Hunt's snippets. */
export const INTERLUDES = STORY_VERSION === 2 ? v2.INTERLUDES : [];
export const BUG_SNIPPETS = v2.BUG_SNIPPETS;
/**
 * Story 2 has no riddles in its missions: the old story's riddles come back as bonus riddles
 * that memory shards unlock.
 */
export const SHARD_RIDDLES = STORY_VERSION === 2 ? v1.MISSIONS.flatMap((m) => m.steps.filter((s): s is Extract<Step, { kind: 'riddle' }> => s.kind === 'riddle')) : [];
/** Words on the fest banner over the main gate (stories 2 and 3). */
export const FEST_BANNER: { title: string; sub: string } | null = STORY_VERSION >= 2 ? { title: STORY_VERSION === 3 ? 'WRC TECH FEST' : v2.T.props.festBanner, sub: v2.T.props.festBannerSub } : null;

/**
 * Who rides the story's motorbike (the `bike` chase target): Sumit in story 2, the Kestrel delivery
 * rider in story 3. `escapes`: the bike is gone once it reaches the end of a chase route.
 */
export const BIKE_RIDER: { outfit?: Outfit; extras: ('lanyard' | 'hood')[]; escapes: boolean } = STORY_VERSION === 3
  ? v3.BIKE_RIDER
  : (() => {
      const s = NPCS.find((n) => n.id === 'sumit');
      return { outfit: s?.outfit, extras: s?.extras ?? [], escapes: false };
    })();
/** Where a new story wakes the player: outside the RIC (stories 1 and 2), or by Jay's workshop (story 3). */
export const START_AT: { building: string } = { building: STORY_VERSION === 3 ? 'Automobile Workshop II' : 'Research and Innovation Centre (RIC)' };
/** Ambient guard posts a story character stands in for (story 3: Mama is the hostel guard). */
export const GUARD_POSTS_TAKEN: string[] = STORY_VERSION === 3 ? v3.GUARD_POSTS_TAKEN : [];
/** The day a mission belongs to (story 3), for the location card and the HUD. */
export const chapterOf = (missionId: string) => (STORY_VERSION === 3 ? v3.chapterOf(missionId) : null);
/** Who hands over a clue the player missed, at the end of `missionId` (story 2: always Asha). */
export function handoverBy(missionId: string): { id: string; name: string; role: string } {
  const id = STORY_VERSION === 3 ? v3.LEAD[missionId] ?? 'asha' : 'asha';
  const n = NPCS.find((x) => x.id === id);
  return { id, name: VOICES[id]?.name ?? n?.name ?? id, role: 'on the radio' };
}
