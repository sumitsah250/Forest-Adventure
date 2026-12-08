// Story 3's optional Tech Fest content, as data (docs/STORY_V3_TECHFEST.md section 7b). Nothing here is needed to
// finish the story or reach the ending, and nothing here changes the story's state (progress, clues, the campaign).
//
//   SIDE_MISSIONS  replayable activities run by the mission engine with the existing step kinds. One starts from the
//                  Tech Fest challenge board (the WRC Information Board) or the pause menu; the main mission waits at
//                  its current objective and carries on afterwards. Each keeps its best time and stars by id.
//   QUIZ_STALLS    the Department Challenge Board: one short quiz per department, from questions.ts's pools.
//   FEST_PASSES    the Fest Pass Hunt: twelve pick-ups at named places, kept apart from the 24 memory shards.
//   SPRINT         the Kalki Tech Fest Sprint: a second time-trial course (with its own record and ghost).
//   LIFE           the campus getting busier day by day: small groups and walkers, from the bodies the cast use.
//   BEATS          what Jay, Asha, Lucia and Mama do when the mission under way does not need them.
//   SETUP_SOUNDS   where the setup work is heard (hammering, metal, boxes) on days 2 to 6.
//
// Places are names from the map (an area may carry dx/dz; a walk-in hall may take `inside`), as in missions.ts.
// Every spot is checked in play (scripts/campaign-test.mjs CASES=life,side): clear of buildings and props, off every
// drive and chase route, and away from the main missions' objectives.

import { DEMO_COURSE, FEST_SPRINT, FEST_SPRINT_MEDALS, BY_GUARD_ROOM } from '../routes.ts';
import type { Pool } from '../../questions.ts';
import type { MissionDef, Where } from '../types.ts';
import { FEST } from './text.ts';

const W = FEST;
const CIVIL = 'Department of Civil Engineering';

/** Department stalls: which question pool, and where its stall stands (the department's door). */
export const QUIZ_STALLS: { pool: Pool; at: Where }[] = [
  { pool: 'civil', at: { building: CIVIL } },
  { pool: 'electrical', at: { building: 'Department of Electrical Engineering' } },
  { pool: 'computer', at: { building: 'Department of Electronics and Computer Engineering' } },
  { pool: 'mechanical', at: { building: 'Department of Mechanical and Automobile Engineering' } },
  { pool: 'geomatics', at: { building: 'Department of Geomatics Engineering' } },
  { pool: 'science', at: { point: 'Department of Applied Science and Humanities' } },
  { pool: 'library', at: { building: 'WRC Library' } },
];

/** A side mission keeps the sky, weather and clock of whatever is under way: these are placeholders the engine ignores. */
const side = (d: Omit<MissionDef, 'clock' | 'sky' | 'location'>): MissionDef => ({ ...d, clock: '', sky: 'night' });

const stall = (s: (typeof QUIZ_STALLS)[number]): MissionDef => {
  const dept = W.quiz.depts[s.pool];
  return side({
    id: `v3-side-quiz-${s.pool}`, title: W.quiz.stall.replace('{dept}', dept), par: 120, brief: W.quiz.brief.replace('{dept}', dept),
    steps: [{ kind: 'quiz', npc: '', title: W.quiz.stall.replace('{dept}', dept), pool: s.pool, need: 3, at: s.at, obj: W.quiz.obj.replace('{dept}', dept) }],
    reward: { coins: 90, xp: 60, card: W.quiz.card },
  });
};

export const SIDE_MISSIONS: MissionDef[] = [
  // ------------------------------------------------------------------ Robotics Demo Rehearsal (Jay)
  side({
    id: 'v3-side-demo', title: W.demo.title, par: 200, brief: W.demo.brief,
    steps: [
      { kind: 'talk', npc: 'raju', at: { area: 'WRC Ground', dx: 6, dz: -4 }, lines: W.demo.raju1 },
      {
        kind: 'puzzle', at: { area: 'WRC Ground', dx: 6, dz: -2 }, label: W.demo.simonLabel, obj: W.demo.simonObj, model: 'panel',
        puzzle: { type: 'simon', title: W.demo.simonTitle, clue: W.demo.simonClue, length: 5 },
      },
      {
        kind: 'puzzle', at: { area: 'WRC Ground', dx: 10, dz: -10 }, label: W.demo.mastLabel, obj: W.demo.mastObj, model: 'gnss',
        puzzle: { type: 'bubble', title: W.demo.mastTitle, clue: W.demo.mastClue, hold: 3 },
      },
      { kind: 'checkpoint' },
      { kind: 'kart', obj: W.demo.kartObj },
      { kind: 'drive', obj: W.demo.driveObj, route: DEMO_COURSE, time: 40 },
      { kind: 'radio', from: 'raju', lines: W.demo.rajuEnd },
    ],
    reward: { coins: 160, xp: 120, card: W.demo.card },
  }),
  // ------------------------------------------------------------------ Workshop Skill Challenge
  side({
    id: 'v3-side-workshop', title: W.workshop.title, par: 170, brief: W.workshop.brief,
    steps: [
      { kind: 'goto', at: { building: 'Car Wash Garage', inside: 4, beside: 2 }, label: W.workshop.gotoLabel, obj: W.workshop.gotoObj },
      {
        kind: 'puzzle', at: { building: 'Car Wash Garage', inside: 7.5, beside: 3.7 }, label: W.workshop.torqueLabel, obj: W.workshop.torqueObj, model: 'part',
        puzzle: { type: 'gauge', title: W.workshop.torqueTitle, clue: W.workshop.torqueClue, hits: 4, speed: 1.35 },
      },
      { kind: 'checkpoint' },
      {
        kind: 'puzzle', at: { point: 'Internet Zone' }, label: W.workshop.codeLabel, obj: W.workshop.codeObj, model: 'panel', time: 120,
        puzzle: { type: 'debug', title: W.workshop.codeTitle, clue: W.workshop.codeClue, lines: W.workshop.codeLines, bug: 2, why: W.workshop.codeWhy },
      },
    ],
    reward: { coins: 140, xp: 100, card: W.workshop.card },
  }),
  // ------------------------------------------------------------------ Stage Sound Check (Asha)
  side({
    id: 'v3-side-soundcheck', title: W.soundcheck.title, par: 180, brief: W.soundcheck.brief,
    steps: [
      { kind: 'talk', npc: 'asha', at: { point: 'WRC Auditorium', outside: 'wall', beside: 8 }, lines: W.soundcheck.asha1 },
      { kind: 'hold', at: { point: 'WRC Auditorium', outside: 'wall', beside: 2 }, label: W.soundcheck.deskLabel, obj: W.soundcheck.deskObj, model: 'panel', seconds: 2, prompt: W.soundcheck.deskPrompt },
      {
        kind: 'puzzle', at: { point: 'WRC Auditorium', outside: 'wall', beside: 2 }, label: W.soundcheck.tuneLabel, obj: W.soundcheck.tuneObj, model: 'panel',
        puzzle: { type: 'tuner', title: W.soundcheck.tuneTitle, clue: W.soundcheck.tuneClue },
      },
      {
        kind: 'puzzle', at: { point: 'WRC Auditorium', outside: 'wall', beside: 6 }, label: W.soundcheck.cueLabel, obj: W.soundcheck.cueObj, model: 'relay',
        puzzle: { type: 'simon', title: W.soundcheck.cueTitle, clue: W.soundcheck.cueClue, length: 6 },
      },
      { kind: 'talk', npc: 'asha', at: { point: 'WRC Auditorium', outside: 'wall', beside: 8 }, lines: W.soundcheck.ashaEnd },
    ],
    reward: { coins: 150, xp: 110, card: W.soundcheck.card },
  }),
  // ------------------------------------------------------------------ Booth Setup Rush (Lucia)
  side({
    id: 'v3-side-booths', title: W.booths.title, par: 210, brief: W.booths.brief,
    steps: [
      { kind: 'talk', npc: 'pema', at: { area: 'WRC Ground', dx: -8, dz: 2 }, lines: W.booths.pema1 },
      {
        kind: 'collect', obj: W.booths.collectObj, verb: 'Pick up', time: 150, items: [
          { label: W.booths.frame, model: 'toolbox', at: { area: 'WRC Ground', dx: -24, dz: -6 } },
          { label: W.booths.top, model: 'panel', at: { area: 'WRC Ground', dx: -2, dz: -16 } },
          { label: W.booths.pole, model: 'part', at: { area: 'WRC Ground', dx: 14, dz: 10 } },
          { label: W.booths.power, model: 'relay', at: { area: 'WRC Ground', dx: -14, dz: 22 } },
          { label: W.booths.boards, model: 'book', at: { area: 'WRC Ground', dx: 4, dz: 20 } },
        ],
      },
      { kind: 'hold', at: { area: 'WRC Ground', dx: -4, dz: 6 }, label: W.booths.holdLabel, obj: W.booths.holdObj, model: 'toolbox', seconds: 2.5, prompt: W.booths.holdPrompt },
      { kind: 'talk', npc: 'pema', at: { area: 'WRC Ground', dx: -8, dz: 2 }, lines: W.booths.pemaEnd },
    ],
    reward: { coins: 150, xp: 110, card: W.booths.card },
  }),
  // ------------------------------------------------------------------ Courtside Lights (Mama)
  side({
    id: 'v3-side-courts', title: W.courts.title, par: 200, brief: W.courts.brief,
    steps: [
      { kind: 'talk', npc: 'bahadur', at: { area: 'WRC Basketball Court', dx: -4, dz: -3 }, lines: W.courts.bahadur1 },
      {
        kind: 'collect', obj: W.courts.collectObj, verb: 'Take', time: 120, items: [
          { label: W.courts.relay, model: 'relay', at: { area: 'WRC Basketball Court', dx: 6 } },
          { label: W.courts.relay, model: 'relay', at: { area: 'Volleyball Court', dx: 8, dz: -6 } },
          { label: W.courts.relay, model: 'relay', at: { area: 'Volleyball Court', dx: 4, dz: -4 } },
        ],
      },
      {
        kind: 'puzzle', at: { area: 'WRC Basketball Court', dx: -4 }, label: W.courts.panelLabel, obj: W.courts.panelObj, model: 'breaker',
        puzzle: { type: 'switches', title: W.courts.panelTitle, clue: W.courts.panelClue, bits: 4, target: 11, why: W.courts.panelWhy },
      },
      { kind: 'talk', npc: 'bahadur', at: { area: 'WRC Basketball Court', dx: -4, dz: -3 }, lines: W.courts.bahadurEnd },
    ],
    reward: { coins: 150, xp: 110, card: W.courts.card },
  }),
  // ------------------------------------------------------------------ Department Challenge Board
  ...QUIZ_STALLS.map(stall),
];

/** The ids of the department quizzes (one menu entry opens them). */
export const QUIZ_IDS = QUIZ_STALLS.map((s) => `v3-side-quiz-${s.pool}`);

/** The Tech Fest challenge sheet is pinned to the WRC Information Board, by the Administration Block. */
export const FEST_BOARD: Where = { point: 'WRC Information Board' };

/** The Kalki Tech Fest Sprint: a second course for the time trial (extras.ts), with its own record and ghost. */
export const SPRINT = { id: 'v3-side-sprint', route: FEST_SPRINT, medals: FEST_SPRINT_MEDALS, ghostKey: 'campus-trial-ghost-fest-v1', unlock: 'kalki' };

/**
 * The Fest Pass Hunt: twelve gold passes at named places. Each is at least 8 m from every memory shard spot
 * (extras.ts shardSpots) and outside every building; offsets keep them off the area's middle (where shards, statues
 * and nets stand).
 */
export const FEST_PASSES: Where[] = [
  { area: 'WRC Ground', dx: -44, dz: 18 },
  { area: 'BP Park', dx: 8, dz: 8 },
  { area: 'Gorkhali Park', dx: -8, dz: 6 },
  { area: 'SOKES park', dx: 8, dz: -6 },
  { area: 'Mapa Park', dx: -7, dz: 7 },
  { area: 'WRC Triangle Park', dx: 7, dz: -6 },
  { area: 'SUPA Park', dx: -6, dz: -7 },
  { area: 'BEST Park', dx: 7, dz: 7 },
  { area: 'Lamjung Park', dx: -6, dz: 6 },
  { area: "Children's Playgroung", dx: 8, dz: 8 },
  { area: 'Basketball Court', dx: 9, dz: -9 },
  { area: 'WRC Parapet', dx: 9, dz: 8 },
];
export const PASS_COINS = 20;
export const ALL_PASSES_BONUS = 300;

/**
 * Campus life by day. A group is `n` students standing round `at`, facing in (as on the lawns); with `to`, one student
 * walks between `at` and `to` and back (the route is checked clear of buildings and props). `from`/`to` days inclusive.
 */
export interface LifeRow {
  from: number;
  until?: number;
  at: Where;
  n: number;
  to?: Where;
}

export const LIFE: LifeRow[] = [
  // Day 2: the workshops busy with project work.
  { from: 2, until: 6, at: { building: 'Welding/Fabrication Workshop', beside: 10 }, n: 2 },
  // Day 3: booths taking shape on WRC Ground; someone fetching things across the ground.
  { from: 3, at: { area: 'WRC Ground', dx: -21, dz: 8 }, n: 3 },
  { from: 3, until: 6, at: { area: 'WRC Ground', dx: -18, dz: -3 }, to: { area: 'WRC Ground', dx: -18, dz: 16 }, n: 1 },
  // Day 4: the layout changed: two students at the new barriers.
  { from: 4, until: 6, at: { area: 'WRC Ground', dx: -38, dz: 9 }, n: 2 },
  // Day 5: supplier crates at the north end; volunteers counting them.
  { from: 5, until: 6, at: { area: 'WRC Ground', dx: -45, dz: 1 }, n: 2 },
  // Day 6: the food area in BP Park and the auditorium front.
  { from: 6, at: { area: 'BP Park', dx: -6, dz: -11 }, n: 3 },
  { from: 6, until: 6, at: { point: 'WRC Auditorium', outside: 'wall', beside: -6 }, n: 2 },
  // Day 7: the fest. Visitors at the booths, the food area and the auditorium (the gate crowd comes in as well).
  { from: 7, at: { area: 'WRC Ground', dx: -34, dz: 0 }, n: 3 },
  { from: 7, at: { area: 'WRC Ground', dx: -22, dz: 14 }, n: 2 },
  { from: 7, at: { area: 'BP Park', dx: 2, dz: -10 }, n: 2 },
  { from: 7, at: { point: 'WRC Auditorium', outside: 'wall', beside: -6 }, n: 3 },
  { from: 7, at: { area: 'WRC Ground', dx: -40, dz: 6 }, to: { area: 'WRC Ground', dx: -40, dz: 22 }, n: 1 },
];

/**
 * What the four leads do while the mission under way does not need them (they stay home when it does). A beat with
 * `to` walks between `at` and `to`; without, they stand at `at`. Jay, Asha and Lucia by day; Mama by the
 * campaign's patrol status (routine at his post; a short beat once he is watching, a longer one on alert; posted
 * at the main gate on day 6).
 */
export interface Beat {
  at: Where;
  to?: Where;
}

export const BEATS: { npc: string; from: number; until?: number; beat: Beat }[] = [
  // Jay fetching tools between the workshop door and his cart.
  { npc: 'raju', from: 2, until: 6, beat: { at: { building: 'Automobile Workshop II', beside: -2 }, to: { building: 'Automobile Workshop II', beside: -5 } } },
  // Asha checking the fest boxes by the RIC door.
  { npc: 'asha', from: 2, until: 6, beat: { at: { building: 'Research and Innovation Centre (RIC)', beside: -1 }, to: { building: 'Research and Innovation Centre (RIC)', beside: -4 } } },
  // Lucia walking the booth line on WRC Ground.
  { npc: 'pema', from: 3, until: 6, beat: { at: { area: 'WRC Ground', dx: -23, dz: 5 }, to: { area: 'WRC Ground', dx: -23, dz: 13 } } },
];

export const PATROL_BEATS: Record<string, Beat | null> = {
  routine: null,
  watching: { at: { building: 'Hostel Guard Room', beside: 1 }, to: { building: 'Hostel Guard Room', beside: 5 } },
  alert: { at: { building: 'Hostel Guard Room', beside: -3 }, to: { building: 'Hostel Guard Room', beside: 7 } },
  posted: { at: { xz: BY_GUARD_ROOM } },
  closed: { at: { xz: BY_GUARD_ROOM } },
};

/**
 * Where the setup work is heard on days 2 to 6 (one place per row, from its day): sounds from audio.ts. Never 'knock'
 * (the sound of losing a heart) or anything else that means something in play.
 */
export const SETUP_SOUNDS: { from: number; until: number; at: Where; sounds: string[] }[] = [
  { from: 2, until: 6, at: { building: 'Welding/Fabrication Workshop', beside: 6 }, sounds: ['metal', 'thunk'] },
  { from: 3, until: 6, at: { area: 'WRC Ground', dx: -30, dz: 4 }, sounds: ['wood', 'thunk', 'metal'] },
  { from: 5, until: 6, at: { area: 'WRC Ground', dx: -50, dz: -4 }, sounds: ['thunk', 'paper', 'rummage'] },
  { from: 6, until: 6, at: { area: 'BP Park', dx: -6, dz: -7 }, sounds: ['wood', 'metal'] },
];

/** Where the fest crowd is heard on day 7 (a murmur that swells near them; cheers now and then). */
export const FEST_CROWD: Where[] = [
  { area: 'WRC Ground', dx: -30, dz: 6 },
  { area: 'BP Park', dx: -2, dz: -8 },
  { point: 'WRC Auditorium', outside: 'wall', beside: -6 },
];
