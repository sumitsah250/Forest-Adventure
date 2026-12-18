// Checks story 3 ("Seven Days to Showtime") against docs/STORY_V3_TECHFEST.md section 10 and the map.
//
//   npm run check:story            (story 2, then story 3)
//   node scripts/check-story.mjs --story 3
//
// Story 3 is built day by day: the missions not built yet are only in the plan (v3/chapters.ts PLAN), and
// their clues are reported as planned, not as errors. Everything that is built is held to every rule:
//   R1  the plan is 7 days of 5 unique ids; built missions are the plan's first ones, in order
//   R2  clues are exactly c1..c14; each built clue is found by exactly one step of the mission it names
//   R3  `accuse` only in mission 20; its cards are found by mission 17; clearing cards before mission 20
//   R4  every place name is in the map; no private residence is used
//   R5  no real staff, no Sumit, anywhere in story 3
//   R6  cards: at most 2 sentences and 120 characters; at most 3 cards per talk or radio step
//   R7  every route point lies on a mapped road
//   R8  each mission budgets at least 4.5 minutes by the per-step key; the full plan must budget 240 minutes.
//       The key is a planning budget, not a measurement: it credits reading and gives chases and short drives
//       more than their routes take. scripts/playtime-estimate.mjs times the missions on the map.
//   R9  a day's clocks run forward; each sky fits its clock; each mission has its day's weather
//   R10 `inside` (a spot in through a building's door) only in walk-in halls, 1 to 12 m in (the deepest hall
//       used, the Car Wash Garage, is clear to 12 m along its door axis; every spot was chosen from a scan in play)
//   R11 a checkpoint's `unlock` is that mission's own reward unlock; a character with `missions` (the crew)
//       appears only in those missions and is never talked to; LAMACHAUR_SOUTH lies within 1 m of the mapped road
//   R12 every cutscene step has shot data; its places are on the map, its cameras on real things, its speakers
//       in the cast, its events known, its subtitles within the card rules
//   R14 the campaign: milestones name real missions and known status values; dressing uses registered props at
//       map places; a day transition for each of days 2 to 7 passes R12; the countdown runs down to fest day
//   R13 a chase may `catch` only the crew's bike or the rover; with all 35 built, the ending entry comes last and
//       ends on the credits (the story finishes; no cliffhanger)
// Fails (exit 1) on any error. Node runs the TypeScript data files directly.

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const load = (p) => import(pathToFileURL(join(root, p)).href);
const S = await load('src/campus/story/v3/index.ts');
const { LAMACHAUR_SOUTH } = await load('src/campus/story/routes.ts');
const { CAST, NPCS, VOICES, CLUES, ACCUSATION, WRONG_ACCUSATION, MISSIONS, MISSION_COUNT, WEATHER, DAY_WEATHER, PLAN, LEAD, SUSPECTS, OUTSIDERS, OUTSIDERS_NAMED, M, UI, C, BIKE_RIDER, CUTSCENES, DAY_CUTS, DAYS, MILESTONES, STATUS_VALUES, DRESSING, BANNER_DAY, BOARD_SOLVED_BY } = S;
const map = JSON.parse(readFileSync(join(root, 'src/campus/campusData.json'), 'utf8'));

const errors = [];
const warnings = [];
const err = (m) => errors.push(m);

// ------------------------------------------------------------------ R1 the plan
const planIds = PLAN.flat();
if (PLAN.length !== 7 || PLAN.some((d) => d.length !== 5)) err('R1: PLAN must be 7 days of 5 missions');
if (new Set(planIds).size !== planIds.length) err('R1: PLAN mission ids are not unique');
const ENDING = 'v3-showtime';
const built = MISSIONS.filter((m) => m.id !== ENDING);
built.forEach((m, i) => {
  if (planIds[i] !== m.id) err(`R1: mission ${i + 1} is "${m.id}", but the plan has "${planIds[i]}" there`);
});
if (MISSION_COUNT !== built.length) err(`R1: MISSION_COUNT is ${MISSION_COUNT}, but ${built.length} missions are built`);
if (new Set(MISSIONS.map((m) => m.id)).size !== MISSIONS.length) err('R1: mission ids are not unique');
const planIndex = (id) => planIds.indexOf(id);

// ------------------------------------------------------------------ R4 places
const names = (list) => new Set(list.filter((o) => o.name).map((o) => o.name.toLowerCase()));
const buildings = names(map.buildings);
const points = names(map.points);
const areas = names(map.areas);
/** Private homes and rooms in the map data: never a story location. */
const RESIDENCES = ['pradip raaz room', 'shishir patel umesh sundar sanam ko room', 'thapa house', 'rohan house', 'nebi flat'];
/** Buildings laid out as one open hall (interiors/program.ts: store, workshop, garage, lab, power house, library). */
const HALL = /store|workshop|garage|car wash|power house|^(electrical|civil) lab$|library/i;
function checkWhere(w, ctx) {
  if (!w) return;
  if ('xz' in w) return; // only existing route points (routes.ts)
  const name = (w.building ?? w.point ?? w.area ?? '').toLowerCase();
  if (RESIDENCES.includes(name)) err(`R4 ${ctx}: "${name}" is a private residence`);
  if ('building' in w) {
    if (!buildings.has(w.building.toLowerCase())) err(`R4 ${ctx}: building "${w.building}" is not in the map`);
    if (w.inside !== undefined) {
      if (!HALL.test(w.building)) err(`R10 ${ctx}: "${w.building}" is not a walk-in hall; \`inside\` needs one`);
      if (!(w.inside >= 1 && w.inside <= 12)) err(`R10 ${ctx}: inside ${w.inside} m (1 to 12)`);
    }
  } else if ('point' in w) {
    if (!points.has(w.point.toLowerCase())) err(`R4 ${ctx}: point "${w.point}" is not in the map`);
  } else if ('area' in w) {
    if (!areas.has(w.area.toLowerCase())) err(`R4 ${ctx}: area "${w.area}" is not in the map`);
  }
}

// ------------------------------------------------------------------ R6 cards
const MAX_CHARS = 120;
const sentences = (t) => t.split(/[.!?]+(?=\s|$|["')\]])/).filter((s) => s.trim().length > 0).length;
function checkCard(text, ctx) {
  if (typeof text !== 'string' || !text.trim()) return err(`R6 ${ctx}: empty card`);
  const n = sentences(text);
  if (n > 2) err(`R6 ${ctx}: ${n} sentences (at most 2): "${text}"`);
  if (text.length > MAX_CHARS) err(`R6 ${ctx}: ${text.length} characters (at most ${MAX_CHARS}): "${text}"`);
}
const checkLines = (lines, ctx) => {
  if (lines.length > 3) err(`R6 ${ctx}: ${lines.length} cards (at most 3 per step)`);
  lines.forEach((l, k) => checkCard(l, `${ctx} card ${k + 1}`));
};

// ------------------------------------------------------------------ R5 cast
const npcIds = new Set(NPCS.map((n) => n.id));
for (const n of NPCS) {
  if (!CAST[n.id]) err(`NPC "${n.id}" is not in CAST`);
  checkWhere(n.at, `NPC ${n.id}`);
}
for (const id of Object.keys(VOICES)) if (!CAST[id]) err(`voice "${id}" is not in CAST`);
for (const [id, c] of Object.entries(CAST)) {
  if (c.realStaff) err(`R5: ${id} is real staff; story 3 has none`);
  if (id === 'sumit' || /sumit/i.test(c.name)) err(`R5: ${id} is Sumit; story 3 does not use him`);
}
for (const s of [...SUSPECTS, OUTSIDERS]) if (s !== OUTSIDERS && !npcIds.has(s)) err(`board suspect "${s}" has no body`);
if (!BIKE_RIDER.outfit?.model) err('BIKE_RIDER needs one of the five bodies');
(function walk(o, path) {
  for (const [k, v] of Object.entries(o)) {
    if (typeof v === 'string') {
      if (!v.trim()) err(`text ${path}.${k} is empty`);
      if (/sumit/i.test(v)) err(`R5: text ${path}.${k} names Sumit`);
    } else if (Array.isArray(v)) v.forEach((x, i) => typeof x === 'string' && (!x.trim() ? err(`text ${path}.${k}[${i}] is empty`) : /sumit/i.test(x) && err(`R5: text ${path}.${k}[${i}] names Sumit`)));
    else if (v && typeof v === 'object') walk(v, `${path}.${k}`);
  }
})({ M, UI, C }, 'T');

// ------------------------------------------------------------------ R12 cutscenes
/** The events main.ts knows (cutEvents), plus begin/end. */
const CUT_EVENTS = new Set(['power', 'glow', 'screens', 'lightning', 'mud', 'radioStatic', 'silence', 'dronesBlue', 'bike', 'sky', 'clock', 'rain', 'crowd', 'credits', 'drones', 'tarp', 'headlights', 'gate', 'shake', 'rover']);
const ENTITIES = new Set(['player', 'kart', 'gate', 'bike', 'rover']);
const checkedCuts = new Set();
function checkAnchor(a, ctx) {
  if (!a) return err(`R12 ${ctx}: missing anchor`);
  if ('where' in a) checkWhere(a.where, ctx);
  else if (a.entity?.startsWith('npc:')) {
    if (!npcIds.has(a.entity.slice(4))) err(`R12 ${ctx}: camera on "${a.entity}", who has no body`);
  } else if (!ENTITIES.has(a.entity)) err(`R12 ${ctx}: unknown entity "${a.entity}"`);
}
function checkCutscene(id, ctx, map = CUTSCENES) {
  const cs = map[id];
  if (!cs) return err(`R12 ${ctx}: cutscene ${id} has no shot data`);
  if (checkedCuts.has(id)) return;
  checkedCuts.add(id);
  cs.shots.forEach((sh, k) => {
    const c = `${ctx} ${id} shot ${k + 1}`;
    if (!(sh.dur > 0)) err(`R12 ${c}: no length`);
    if (sh.path.length < 3 || sh.path.length > 5) err(`R12 ${c}: ${sh.path.length} camera points (3 to 5)`);
    sh.path.forEach((a, i) => checkAnchor(a, `${c} path ${i + 1}`));
    (Array.isArray(sh.look) ? sh.look : [sh.look]).forEach((a) => checkAnchor(a, `${c} look`));
    for (const sub of sh.subtitles ?? []) {
      if (!VOICES[sub.who] && !npcIds.has(sub.who)) err(`R12 ${c}: subtitle speaker "${sub.who}" is not in the cast`);
      checkCard(sub.text, `${c} subtitle`);
    }
    for (const e of sh.events ?? []) {
      if (!CUT_EVENTS.has(e.do)) err(`R12 ${c}: unknown event "${e.do}"`);
      if (e.place) checkAnchor(e.place, `${c} event ${e.do}`);
      if (e.do === 'credits' && !(UI.ending?.credits?.length > 0)) err(`R12 ${c}: credits roll but UI.ending.credits is empty`);
    }
  });
}

// ------------------------------------------------------------------ R7 routes
const roads = map.lines.filter((l) => ['service', 'residential', 'footway', 'path', 'track', 'primary', 'pedestrian'].includes(l.kind));
function roadDist(x, z) {
  let best = Infinity;
  for (const l of roads) {
    for (let i = 0; i < l.pts.length - 1; i += 1) {
      const [ax, az] = l.pts[i];
      const [bx, bz] = l.pts[i + 1];
      const dx = bx - ax;
      const dz = bz - az;
      const t = Math.max(0, Math.min(1, ((x - ax) * dx + (z - az) * dz) / (dx * dx + dz * dz || 1)));
      best = Math.min(best, Math.hypot(x - ax - dx * t, z - az - dz * t));
    }
  }
  return best;
}
const checkedRoutes = new Set();
function checkRoute(route, ctx) {
  if (!route || route.length < 2) return err(`R7 ${ctx}: route too short`);
  if (checkedRoutes.has(route)) return;
  checkedRoutes.add(route);
  for (const [x, z] of route) {
    const d = roadDist(x, z);
    if (d > 12) err(`R7 ${ctx}: point [${x}, ${z}] is ${d.toFixed(1)} m from any mapped road`);
    else if (d > 6) warnings.push(`R7 ${ctx}: point [${x}, ${z}] is ${d.toFixed(1)} m from the nearest mapped road (old story data)`);
  }
}

// ------------------------------------------------------------------ R8 time budget (the per-step key, minutes)
const PUZZLE_MIN = { gauge: 1, keypad: 1, tuner: 1, simon: 1, bubble: 1, switches: 1.5, debug: 1.5 };
function estimate(s) {
  switch (s.kind) {
    case 'talk': case 'radio': case 'read': return 0.25;
    case 'kart': return 0.2;
    case 'hold': return 0.3;
    case 'choose': case 'decide': return 0.5;
    case 'goto': return 1;
    case 'collect': return s.items.length * 0.8 + (s.drones ? 0.5 * Math.min(2, s.drones) : 0);
    case 'stealth': return s.drones >= 4 ? 2.5 : 2;
    case 'puzzle': return PUZZLE_MIN[s.puzzle.type] + (s.time ? 0.5 : 0);
    case 'drive': return Math.min(2, Math.max(1, s.time / 50));
    case 'chase': return Math.min(3, Math.max(2.5, s.time / 55));
    case 'board': return 1;
    case 'accuse': return 3;
    default: return 0;
  }
}

// ------------------------------------------------------------------ missions
const KNOWN_UNLOCKS = new Set(['kalki', 'grip', 'boost', 'board', 'shards', 'engine', 'trial', 'hero', 'paint:monsoon', 'paint:marigold', 'paint:gold']);
const SKIES = new Set(['dusk', 'night', 'predawn', 'dawn']);
const clueIds = new Set(CLUES.map((c) => c.id));
const found = new Map();
const minutes = [];
for (const m of MISSIONS) {
  const n = planIndex(m.id) + 1;
  const MM = m.id === ENDING ? 'Ending' : `M${n}`;
  if (!m.location) err(`${MM}: no location for the location card`);
  if (!/^\d{1,2}:\d\d (AM|PM)$/.test(m.clock)) err(`${MM}: clock "${m.clock}" is not like "7:50 PM"`);
  if (!SKIES.has(m.sky)) err(`${MM}: sky "${m.sky}" does not exist`);
  if (!(m.par > 0)) err(`${MM}: no par time`);
  for (const u of [...(m.reward.unlock ? [m.reward.unlock] : []), ...(m.reward.unlocks ?? [])]) if (!KNOWN_UNLOCKS.has(u)) err(`${MM}: unknown unlock "${u}"`);
  if (m.id !== ENDING && !LEAD[m.id]) err(`${MM}: no LEAD (who hands over missed clues)`);
  if (LEAD[m.id] && !npcIds.has(LEAD[m.id])) err(`${MM}: LEAD "${LEAD[m.id]}" has no body`);
  const clue = (id, ctx) => {
    if (!id) return;
    if (!clueIds.has(id)) return err(`R2 ${ctx}: unknown clue "${id}"`);
    if (found.has(id)) err(`R2 ${ctx}: clue ${id} is already found in ${found.get(id)}`);
    found.set(id, m.id);
  };
  const speaker = (id, ctx, needsBody) => {
    if (needsBody ? !npcIds.has(id) : !VOICES[id] && !npcIds.has(id)) err(`${ctx}: unknown ${needsBody ? 'NPC' : 'voice'} "${id}"`);
  };
  let est = 0;
  let play = 0;
  const rewardUnlocks = [...(m.reward.unlock ? [m.reward.unlock] : []), ...(m.reward.unlocks ?? [])];
  /** R11: a character who belongs to certain missions only (the crew) may appear only there, and is never talked to. */
  const castHere = (id, ctx, talked) => {
    const n = NPCS.find((x) => x.id === id);
    if (!n?.missions) return;
    if (!n.missions.includes(m.id)) err(`R11 ${ctx}: "${id}" is only in ${n.missions.join(', ')}`);
    if (talked) err(`R11 ${ctx}: the player never talks to "${id}" (the crew)`);
  };
  m.steps.forEach((s, si) => {
    const ctx = `${MM} step ${si + 1} (${s.kind})`;
    est += estimate(s);
    if (s.kind === 'talk' || s.kind === 'choose') castHere(s.npc, ctx, true);
    if (s.kind === 'run') castHere(s.npc, ctx, false);
    if (s.kind === 'checkpoint' && s.unlock !== undefined && !rewardUnlocks.includes(s.unlock)) err(`R11 ${ctx}: unlock "${s.unlock}" is not this mission's reward unlock`);
    if (!['talk', 'radio', 'read', 'checkpoint', 'cutscene', 'board'].includes(s.kind)) play += 1;
    switch (s.kind) {
      case 'talk':
        speaker(s.npc, ctx, true);
        checkWhere(s.at, ctx);
        checkLines(s.lines, ctx);
        clue(s.clue, ctx);
        clue(s.lookCloser, `${ctx} (look closer)`);
        break;
      case 'radio':
        speaker(s.from, ctx, false);
        checkLines(s.lines, ctx);
        clue(s.clue, ctx);
        if (s.pin) clue(s.pin.clue, `${ctx} (pinned line)`);
        break;
      case 'read':
        checkLines(s.lines, ctx);
        clue(s.clue, ctx);
        break;
      case 'collect':
        if (!s.items.length) err(`${ctx}: nothing to collect`);
        for (const it of s.items) {
          checkWhere(it.at, `${ctx} "${it.label}"`);
          clue(it.clue, ctx);
        }
        break;
      case 'goto':
      case 'stealth':
      case 'hold':
        checkWhere(s.at, ctx);
        if (s.kind === 'hold') checkCard(s.prompt, `${ctx} prompt`);
        break;
      case 'puzzle': {
        checkWhere(s.at, ctx);
        const p = s.puzzle;
        if (p.type === 'switches' && (p.target < 0 || p.target >= 2 ** p.bits)) err(`${ctx}: target ${p.target} does not fit in ${p.bits} bits`);
        if (p.type === 'debug' && (p.bug < 0 || p.bug >= p.lines.length)) err(`${ctx}: bug line out of range`);
        if (p.type === 'keypad' && !/^\d+$/.test(p.code)) err(`${ctx}: keypad code must be digits`);
        break;
      }
      case 'choose':
        speaker(s.npc, ctx, true);
        if (s.answer < 0 || s.answer >= s.options.length) err(`${ctx}: answer out of range`);
        checkCard(s.question, `${ctx} question`);
        break;
      case 'drive':
      case 'chase':
        checkRoute(s.route, ctx);
        if (s.kind === 'chase' && s.catch && !(s.bike || s.target === 'rover')) err(`R13 ${ctx}: catch is for the crew's bike or the rover`);
        if (s.kind === 'chase' && s.target !== undefined && s.target !== 'rover') err(`R13 ${ctx}: unknown chase target "${s.target}"`);
        break;
      case 'cutscene':
        checkCutscene(s.id, ctx);
        break;
      case 'run':
        speaker(s.npc, ctx, true);
        checkWhere(s.to, ctx);
        clue(s.clue, ctx);
        break;
      case 'accuse':
        if (m.id !== 'v3-map-on-the-table') err(`R3 ${ctx}: the accusation belongs in mission 20`);
        break;
      case 'riddle':
        err(`${ctx}: story 3 has no riddles in missions`);
        break;
      case 'stub':
        err(`${ctx}: story 3 builds whole missions, no stubs`);
        break;
      case 'kart': case 'checkpoint': case 'board': case 'quiz': case 'race': case 'decide':
        break;
      default:
        err(`${ctx}: unknown step kind`);
    }
  });
  if (m.id !== ENDING) {
    if (play < 4 || play > 8) err(`${MM}: ${play} gameplay steps (4 to 8)`);
    if (est < 4.5) err(`R8 ${MM}: estimates ${est.toFixed(1)} min of play (at least 4.5)`);
    minutes.push([MM, m.id, est]);
  }
}
for (const id of Object.keys(WEATHER)) if (!MISSIONS.some((m) => m.id === id)) err(`WEATHER: unknown mission "${id}"`);
for (const n of NPCS) for (const id of n.missions ?? []) if (!planIds.includes(id)) err(`R11 NPC ${n.id}: mission "${id}" is not in the plan`);
// R11 / canon section 5: LAMACHAUR_SOUTH is copied from the mapped Lamachaur Marg and held to 1 m.
for (const [x, z] of LAMACHAUR_SOUTH) {
  const d = roadDist(x, z);
  if (d > 1) err(`R11: LAMACHAUR_SOUTH point [${x}, ${z}] is ${d.toFixed(1)} m from the mapped road (at most 1)`);
}

// ------------------------------------------------------------------ R9 clock, sky and weather by day
/** Minutes after midnight; on the six preparation days a morning clock is after midnight (the same night). */
const clockMin = (clock, day) => {
  const [, h, mm, ap] = /^(\d{1,2}):(\d\d) (AM|PM)$/.exec(clock) ?? [];
  if (!h) return NaN;
  let t = ((Number(h) % 12) + (ap === 'PM' ? 12 : 0)) * 60 + Number(mm);
  if (day < 7 && t < 12 * 60) t += 24 * 60;
  return t;
};
/** When each sky can be up (minutes, as clockMin counts them). Dusk overlaps night a little either way. */
const SKY_WINDOW = { dusk: [17 * 60, 20 * 60 + 30], night: [19 * 60 + 30, 28 * 60], predawn: [4 * 60, 6 * 60 + 30], dawn: [5 * 60 + 45, 9 * 60] };
if (DAY_WEATHER.length !== PLAN.length) err(`R9: DAY_WEATHER has ${DAY_WEATHER.length} days, PLAN has ${PLAN.length}`);
PLAN.forEach((ids, d) => {
  let last = -Infinity;
  for (const id of ids) {
    const m = MISSIONS.find((x) => x.id === id);
    if (!m) continue;
    const MM = `M${planIndex(id) + 1}`;
    const t = clockMin(m.clock, d + 1);
    if (t <= last) err(`R9 ${MM}: clock ${m.clock} is not after the mission before it on Day ${d + 1}`);
    last = t;
    const [a, b] = SKY_WINDOW[m.sky] ?? [0, 0];
    if (!(t >= a && t <= b)) err(`R9 ${MM}: a "${m.sky}" sky does not fit ${m.clock}`);
    if ((WEATHER[id] ?? 'clear') !== DAY_WEATHER[d]) err(`R9 ${MM}: weather "${WEATHER[id] ?? 'clear'}", but Day ${d + 1} is "${DAY_WEATHER[d]}"`);
  }
});

// ------------------------------------------------------------------ R2 / R3 clues
for (let i = 1; i <= 14; i += 1) if (!clueIds.has(`c${i}`)) err(`R2: clue c${i} is missing`);
if (CLUES.length !== 14) err(`R2: expected exactly 14 clues, found ${CLUES.length}`);
const planned = [];
for (const c of CLUES) {
  if (!planIds.includes(c.mission)) err(`R2: clue ${c.id} names "${c.mission}", which is not in the plan`);
  else if (MISSIONS.some((m) => m.id === c.mission)) {
    if (found.get(c.id) !== c.mission) err(`R2: clue ${c.id}: no step in ${c.mission} finds it (found in: ${found.get(c.id) ?? 'nowhere'})`);
  } else planned.push(`${c.id} (${c.mission})`);
  if (c.role === 'clears' && !c.clears) err(`R2: clue ${c.id} clears nobody`);
  if (![...SUSPECTS, OUTSIDERS].includes(c.pointsTo)) err(`R2: clue ${c.id} points at "${c.pointsTo}", which has no board column`);
}
const clueMission = (id) => planIndex(CLUES.find((c) => c.id === id)?.mission);
const M17 = planIndex('v3-false-floor');
const M20 = planIndex('v3-map-on-the-table');
for (const q of ACCUSATION) for (const id of q.accepts) {
  if (!clueIds.has(id)) err(`R3: accusation: unknown clue ${id}`);
  else if (clueMission(id) > M17) err(`R3: accusation accepts ${id}, found after mission 17`);
}
// The culprit is the outsiders' column, named on the board by a card found before the accusation.
for (const id of OUTSIDERS_NAMED.after) {
  if (!clueIds.has(id)) err(`R3: OUTSIDERS_NAMED: unknown clue ${id}`);
  else if (CLUES.find((c) => c.id === id).pointsTo !== OUTSIDERS) err(`R3: OUTSIDERS_NAMED: ${id} does not point at the outsiders`);
  else if (clueMission(id) >= M20) err(`R3: OUTSIDERS_NAMED: ${id} is found in or after mission 20`);
}
for (const [who, ids] of Object.entries(WRONG_ACCUSATION)) {
  if (!SUSPECTS.includes(who)) err(`R3: wrong accusation for "${who}", who is not on the board`);
  for (const id of ids) if (!clueIds.has(id)) err(`R3: unknown clue ${id}`);
  else if (clueMission(id) >= M20) err(`R3: ${id} clears ${who} but is found in or after mission 20`);
}

// ------------------------------------------------------------------ report
const total = minutes.reduce((a, [, , e]) => a + e, 0);
console.log(`Story 3: ${built.length} of ${planIds.length} missions built, ${MISSIONS.reduce((n, m) => n + m.steps.length, 0)} steps, ${CLUES.length} clues (${CLUES.length - planned.length} in built missions).`);
for (let d = 0; d < PLAN.length; d += 1) {
  const rows = minutes.filter(([, id]) => PLAN[d].includes(id));
  if (!rows.length) continue;
  console.log(`  Day ${d + 1}: ${rows.map(([mm, , e]) => `${mm} ${e.toFixed(1)}`).join(' · ')} = ${rows.reduce((a, [, , e]) => a + e, 0).toFixed(1)} min`);
}
console.log(`  R8 budget (per-step key, not a measurement): ${total.toFixed(1)} min. Planned missions left: ${planIds.length - built.length}.`);
console.log('  Timed on the map: node scripts/playtime-estimate.mjs (travel, routes and puzzle pacing; reading apart).');
if (built.length === planIds.length && total < 240) err(`R8: the 35 missions estimate ${total.toFixed(1)} min (at least 240)`);
// ------------------------------------------------------------------ R14 the seven-day campaign
{
  const known = new Set([...planIds, ENDING]);
  for (const [id, m] of Object.entries(MILESTONES)) {
    if (!known.has(id)) err(`R14: milestone for "${id}", which is not a mission`);
    for (const k of ['rakshak', 'cs', 'route', 'patrol']) if (m[k] !== undefined && !STATUS_VALUES[k].includes(m[k])) err(`R14: ${id}: ${k} "${m[k]}" is not one of STATUS_VALUES.${k}`);
  }
  const propIds = new Set([...readFileSync(join(root, 'src/campus/propModels.ts'), 'utf8').matchAll(/'([A-Za-z0-9_]+)'/g)].map((x) => x[1]));
  DRESSING.forEach((r, i) => {
    const ctx = `R14 dressing row ${i + 1} (day ${r.day}, ${r.prop})`;
    if (!(r.day >= 1 && r.day <= 7)) err(`${ctx}: day out of range`);
    if (!propIds.has(r.prop)) err(`${ctx}: "${r.prop}" is not a registered prop (propModels.ts PROP_IDS)`);
    checkWhere(r.at, ctx);
  });
  for (let d = 2; d <= 7; d += 1) {
    if (!DAY_CUTS[`DAY${d}`]) err(`R14: no transition DAY${d}`);
    else checkCutscene(`DAY${d}`, `R14 transition`, DAY_CUTS);
  }
  if (DAYS.length !== 7 || DAYS[6].daysLeft !== 0 || DAYS.some((d, i) => i > 0 && d.daysLeft >= DAYS[i - 1].daysLeft)) err('R14: the countdown must run down day by day to 0 on fest day');
  if (!(BANNER_DAY >= 1 && BANNER_DAY <= 7)) err('R14: BANNER_DAY out of range');
  const solver = MISSIONS.find((m) => m.id === BOARD_SOLVED_BY);
  if (!solver?.steps.some((s) => s.kind === 'accuse')) err(`R14: BOARD_SOLVED_BY "${BOARD_SOLVED_BY}" has no accusation`);
  console.log(`  Campaign: ${Object.keys(MILESTONES).length} milestones, ${DRESSING.length} dressing rows, ${Object.keys(DAY_CUTS).length} day transitions.`);
}

// R13: a finished story ends: the ending entry after the 35, and its last step rolls the credits.
if (built.length === planIds.length) {
  const end = MISSIONS[MISSIONS.length - 1];
  if (end?.id !== ENDING) err(`R13: the 35 missions are built but the last entry is "${end?.id}", not the ending (${ENDING})`);
  else {
    const lastStep = end.steps[end.steps.length - 1];
    const rolls = lastStep?.kind === 'cutscene' && CUTSCENES[lastStep.id]?.shots.some((sh) => (sh.events ?? []).some((e) => e.do === 'credits'));
    if (!rolls) err('R13: the ending does not finish on a cutscene that rolls the credits');
  }
  console.log(`  Ending: ${ENDING}, ${MISSIONS[MISSIONS.length - 1]?.steps.length} steps, credits at the close.`);
}
// ------------------------------------------------------------------ R15 optional Tech Fest content
// Side activities are optional and separate: never in the plan, never moving the story, no clues, no unlocks, no
// accusation or story choice; places on the map; cards by R6; routes by R7; only the four leads talk; real staff never.
// The main story's estimate above (R8) counts none of them.
{
  const LEADS = new Set(['raju', 'asha', 'pema', 'bahadur']);
  const POOLS = new Set(Object.keys((await load('src/campus/questions.ts')).QUESTIONS));
  const FORBIDDEN = new Set(['accuse', 'board', 'decide', 'choose', 'cutscene', 'stub', 'riddle', 'race', 'run', 'chase', 'stealth']);
  const sideIds = new Set();
  let sideMin = 0;
  for (const d of S.SIDE_MISSIONS) {
    const ctx = `R15 ${d.id}`;
    if (!/^v3-side-/.test(d.id)) err(`${ctx}: side activity ids start with "v3-side-"`);
    if (sideIds.has(d.id)) err(`${ctx}: id used twice`);
    sideIds.add(d.id);
    if (planIds.includes(d.id) || MISSIONS.some((m) => m.id === d.id)) err(`${ctx}: a side activity cannot be a main mission`);
    if (d.reward.unlock || d.reward.unlocks?.length) err(`${ctx}: a side activity unlocks nothing (the story's unlocks come from its missions)`);
    if (d.kartAt) err(`${ctx}: a side activity does not move Kalki`);
    checkCard(d.reward.card, `${ctx} reward card`);
    d.steps.forEach((s, i) => {
      const c = `${ctx} step ${i + 1} (${s.kind})`;
      if (FORBIDDEN.has(s.kind)) err(`${c}: not a side-activity step`);
      if (s.clue || s.lookCloser || s.pin) err(`${c}: a side activity finds no clues`);
      if (s.kind === 'talk' || s.kind === 'radio') {
        const who = s.kind === 'talk' ? s.npc : s.from;
        if (!LEADS.has(who)) err(`${c}: only Jay, Asha, Lucia and Mama speak in side activities ("${who}")`);
        checkLines(s.lines, c);
      }
      if (s.kind === 'quiz' && !POOLS.has(s.pool)) err(`${c}: no question pool "${s.pool}"`);
      if (s.kind === 'drive') checkRoute(s.route, c);
      if (s.kind === 'collect') s.items.forEach((it, k) => checkWhere(it.at, `${c} item ${k + 1}`));
      for (const k of ['at', 'to']) if (s[k]) checkWhere(s[k], c);
      sideMin += estimate(s);
    });
  }
  checkRoute(S.SPRINT.route, 'R15 Tech Fest Sprint');
  if (S.SPRINT.route.length < 2 || S.SPRINT.medals.length !== 3 || S.SPRINT.medals.some((m, i) => i > 0 && m.time <= S.SPRINT.medals[i - 1].time)) err('R15: the sprint needs a route and three medals, slowest last');
  if (S.SPRINT.ghostKey === 'campus-trial-ghost-v2') err('R15: the sprint keeps its own ghost (the ring-road trial\'s stays as it is)');
  if (S.FEST_PASSES.length !== 12) err(`R15: ${S.FEST_PASSES.length} fest passes (12)`);
  S.FEST_PASSES.forEach((w, i) => checkWhere(w, `R15 fest pass ${i + 1}`));
  for (const r of S.LIFE) {
    checkWhere(r.at, 'R15 life');
    if (r.to) checkWhere(r.to, 'R15 life walk');
    if (!(r.n >= 1 && r.n <= 4) || !(r.from >= 1 && r.from <= 7) || (r.until !== undefined && r.until < r.from)) err('R15 life: groups of 1 to 4, days 1 to 7');
  }
  for (const b of S.BEATS) {
    if (!LEADS.has(b.npc)) err(`R15 beat: "${b.npc}" is not one of the four leads`);
    checkWhere(b.beat.at, `R15 beat ${b.npc}`);
    if (b.beat.to) checkWhere(b.beat.to, `R15 beat ${b.npc}`);
  }
  for (const v of STATUS_VALUES.patrol) if (!(v in S.PATROL_BEATS)) err(`R15: no patrol beat for "${v}"`);
  for (const r of S.SETUP_SOUNDS) {
    checkWhere(r.at, 'R15 setup sound');
    if (r.sounds.includes('knock')) err('R15 setup sound: "knock" is the sound of losing a heart');
  }
  S.FEST_CROWD.forEach((w) => checkWhere(w, 'R15 crowd'));
  checkWhere(S.FEST_BOARD, 'R15 board');
  S.FEST.krishna.days.forEach((l, i) => checkLines(l, `R15 Krishna Dai day ${i + 1}`));
  if (S.FEST.krishna.days.length !== 7) err('R15: one Krishna Dai line a day');
  (function walk(o, path) {
    for (const [k, v] of Object.entries(o)) {
      if (typeof v === 'string' && /sumit/i.test(v)) err(`R5: text ${path}.${k} names Sumit`);
      else if (v && typeof v === 'object') walk(v, `${path}.${k}`);
    }
  })(S.FEST, 'FEST');
  console.log(`  Optional: ${S.SIDE_MISSIONS.length} side activities (about ${sideMin.toFixed(0)} min, not counted above), the sprint, ${S.FEST_PASSES.length} fest passes, ${S.LIFE.length} campus-life rows.`);
}

if (planned.length) console.log(`  Clues in missions not built yet: ${planned.join(', ')}`);
if (warnings.length) console.log(`\nWarnings:\n  ${warnings.join('\n  ')}`);
if (errors.length) {
  console.error(`\n${errors.length} problem(s):\n  ${errors.join('\n  ')}`);
  process.exit(1);
}
console.log('\nStory 3 data OK.');
