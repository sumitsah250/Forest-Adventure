// The Campus Quest story: which version is playing, and its data.
//
// There are two stories while V2 is being built:
//   1  the original sixteen missions            (story/v1.ts)
//   2  the ten-mission rewrite, docs/STORY_V2.md (story/v2/)
//
// Every other file imports the story from here, so switching version needs no other change.
// Pick one in the address bar with ?story=1 or ?story=2; otherwise DEFAULT_STORY_VERSION plays.

import * as v1 from './story/v1.ts';
import * as v2 from './story/v2/index.ts';
import { CUTSCENES as V2_CUTSCENES } from './story/v2/cutscenes.ts';
import type { ClueDef, ClueId, CutsceneDef, Step } from './story/types.ts';

export type { Anchor, ClueDef, ClueId, CutEvent, CutsceneDef, CutsceneId, Ease, ItemDef, ItemModel, MissionDef, NpcDef, PuzzleDef, ShotDef, Sky, Step, TodoId, Where } from './story/types.ts';
export { KART_HOME, TRIAL_MEDALS, TRIAL_ROUTE } from './story/routes.ts';
export type { InterludeDef, InterludeGame } from './story/v2/index.ts';

/** Flip to 2 when V2 is ready to be the game people get. */
export const DEFAULT_STORY_VERSION: 1 | 2 = 1;

const query = typeof location === 'undefined' ? new URLSearchParams() : new URLSearchParams(location.search);

/** ?demo=1: the fest stall build. Name entry, C1 and mission 1 only, then a leaderboard. Never saves. */
export const DEMO_MODE = query.get('demo') === '1';
/** ?debug=1: the developer panel (debug.ts). */
export const DEBUG_MODE = query.get('debug') === '1';

/** The story picked on the title screen (remembered per browser). */
const CHOICE_KEY = 'campus-story-choice';

function pickVersion(): 1 | 2 {
  if (DEMO_MODE) return 2;
  const q = query.get('story');
  if (q === '1' || q === '2') return q === '1' ? 1 : 2;
  try {
    const c = localStorage.getItem(CHOICE_KEY);
    if (c === '1' || c === '2') return c === '1' ? 1 : 2;
  } catch {
    // Storage blocked: fall back to the default.
  }
  return DEFAULT_STORY_VERSION;
}

/**
 * Switches story from the title screen: remembers the choice and reloads with it (each
 * story's progress is parked and restored by profile.ts, so nothing is lost).
 */
export function chooseStory(v: 1 | 2): void {
  try {
    localStorage.setItem(CHOICE_KEY, String(v));
  } catch {
    // Storage blocked: the address bar still carries the choice for this visit.
  }
  const url = new URL(location.href);
  url.searchParams.set('story', String(v));
  location.assign(url.toString());
}

/** Both stories for the title screen's picker: name, a short tag line and the card's picture (a still from the
 *  install page's trailer, public/assets/trailer). */
export const STORY_CHOICES: { v: 1 | 2; name: string; tag: string; art: string }[] = [
  { v: 1, name: v1.STORY_NAME, tag: v1.STORY_TAG, art: 'assets/trailer/still-gate.webp' },
  { v: 2, name: v2.T.title.name, tag: v2.T.title.tag, art: 'assets/trailer/still-storm.webp' },
];
/** Heading over the picker. */
export const STORY_PICK = v2.T.title.pick;
/** Both stories' mission titles (the save slots name where a save of either story stands). */
export const MISSION_TITLES: Record<1 | 2, string[]> = { 1: v1.MISSIONS.map((m) => m.title), 2: v2.MISSIONS.map((m) => m.title) };

export const STORY_VERSION: 1 | 2 = pickVersion();
/** Story 2's text (for screens and lines that only exist in story 2). */
export const V2_TEXT = v2.T;
/** The clues (story 2; story 1 has none). */
export const CLUES: ClueDef[] = STORY_VERSION === 2 ? v2.CLUES : [];
/** Clues never announced (c1, c2): silver at the start of mission 9 if missed. */
export const QUIET_CLUES: ClueId[] = v2.QUIET_CLUES;
/** The accusation in mission 9: questions, the clues each accepts, and what clears the innocent. */
export const ACCUSATION = v2.ACCUSATION;
export const WRONG_ACCUSATION = v2.WRONG_ACCUSATION;

const story = STORY_VERSION === 2 ? v2 : v1;

export const MISSIONS = story.MISSIONS;
/** How many of MISSIONS are missions; anything after them is the epilogue (story 2's ending). */
export const MISSION_COUNT = STORY_VERSION === 2 ? v2.MISSION_COUNT : v1.MISSIONS.length;
export const NPCS = story.NPCS;
export const VOICES = story.VOICES;
export const WEATHER = story.WEATHER;
/** The pitch on the title screen (may contain <b>). */
export const STORY_BLURB = story.STORY_BLURB;
/** Share of campus (0..1) with its power back once `story` missions are finished. */
export const powerLevel = story.powerLevel;
/** Cutscene shot data by id (story 1 has none; its mission intros are built in main.ts). */
export const CUTSCENES: Partial<Record<string, CutsceneDef>> = STORY_VERSION === 2 ? V2_CUTSCENES : {};
/** Mini-games between missions (story 2 only), and Bug Hunt's snippets. */
export const INTERLUDES = STORY_VERSION === 2 ? v2.INTERLUDES : [];
export const BUG_SNIPPETS = v2.BUG_SNIPPETS;
/**
 * Story 2 has no riddles in its missions: the old story's riddles come back as bonus riddles
 * that memory shards unlock.
 */
export const SHARD_RIDDLES = STORY_VERSION === 2 ? v1.MISSIONS.flatMap((m) => m.steps.filter((s): s is Extract<Step, { kind: 'riddle' }> => s.kind === 'riddle')) : [];
/** Words on the fest banner over the main gate (story 2 only). */
export const FEST_BANNER: { title: string; sub: string } | null = STORY_VERSION === 2 ? { title: v2.T.props.festBanner, sub: v2.T.props.festBannerSub } : null;
