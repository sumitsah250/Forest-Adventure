// Story 3's cutscenes as data, played by cutscene.ts: Day 7 and the ending only (Days 1-6 open on the standard
// mission intro). The ids are the engine's CutsceneId values; in story 3 they mean only what is written here.
// How to write a shot, the anchors and the events: see ../v2/cutscenes.ts. Story 3 adds one event:
//   rover   arg 'hide', or a `place` (and value: heading in radians) to park Rakshak-1 there, still, lights off.
// Every place is a map name; offsets are camera framing in metres. All words are in text.ts (C).
//
//   C7   mission 31 opens: the gate opens on fest morning, visitors stream in, Rakshak on its stand, a drone
//        behind the auditorium (the first thing out of place)
//   C8   mission 32 opens: the campus blackout at 6:15 (the town beyond the wall keeps its lights)
//   C6   mission 32: the lights come back, block by block, and the fest PA crackles on
//   C9   mission 35: Mama swings the main gate shut, slowly, in front of the man who signs as Kedar
//   C10  the ending opens: sunrise over the fest, the gate open again, Rakshak back on its stand
//   C5   the ending closes: the credits over WRC Ground

import type { CutsceneDef, CutsceneId } from '../types.ts';
import { PLAN } from './chapters.ts';
import { MISSIONS } from './missions.ts';
import { C, DAYS } from './text.ts';

/** "10:20 PM" as "22:20" (the clock event's form). */
const to24 = (clock: string): string => {
  const [, h, m, ap] = /^(\d{1,2}):(\d\d) (AM|PM)$/.exec(clock) ?? ['', '0', '00', 'AM'];
  return `${String((Number(h) % 12) + (ap === 'PM' ? 12 : 0)).padStart(2, '0')}:${m}`;
};

/**
 * The card between two days (`DAY2` to `DAY7`, played before the first mission of that day, about 7 s): the
 * clock runs from the last mission of the day before to the first of the new day while the sun comes up over the
 * Annapurnas, then WRC Ground (dressed for the new day) under the new day's sky, with the countdown and one line
 * on the day that ended.
 */
function dayTransition(n: number): CutsceneDef {
  const prev = PLAN[n - 2];
  const last = MISSIONS.find((m) => m.id === prev[prev.length - 1]);
  const first = MISSIONS.find((m) => m.id === PLAN[n - 1][0]);
  const d = DAYS[n - 1];
  return {
    shots: [
      {
        dur: 3.8,
        path: [
          { entity: 'gate', off: [0, 10, 46], local: true },
          { entity: 'gate', off: [0, 14, 58], local: true },
          { entity: 'gate', off: [0, 18, 70], local: true },
        ],
        look: [{ entity: 'gate', off: [0, 4, 0] }, { entity: 'gate', off: [-300, 420, -2400] }],
        ease: 'inOut',
        sounds: [{ at: 0.9, name: 'chirp' }],
        events: [
          { at: 0, do: 'clock', arg: `${to24(last?.clock ?? '12:00 AM')}|${to24(first?.clock ?? '6:00 PM')}`, over: 3.4 },
          { at: 0.2, do: 'sky', arg: 'dawn', over: 1.6 },
        ],
      },
      {
        dur: 3.6,
        path: [
          { where: { area: 'WRC Ground' }, off: [10, 16, 34] },
          { where: { area: 'WRC Ground' }, off: [2, 12, 28] },
          { where: { area: 'WRC Ground' }, off: [-6, 9, 22] },
        ],
        look: { where: { area: 'WRC Ground' }, off: [-26, 2, 4] },
        ease: 'out',
        card: { kicker: `DAY ${n} · ${d.title.toUpperCase()}`, title: d.left.toUpperCase(), sub: DAYS[n - 2].recap },
        sounds: [{ at: 0.2, name: n === 7 ? 'speakers' : 'whoosh' }],
        events: [{ at: 0, do: 'sky', arg: first?.sky ?? 'dusk', over: 1.8 }],
      },
    ],
  };
}

/** The day transitions, by key: DAY2 ... DAY7 (story.ts adds them to the cutscene map; no mission step names them). */
export const DAY_CUTS: Record<string, CutsceneDef> = Object.fromEntries([2, 3, 4, 5, 6, 7].map((n) => [`DAY${n}`, dayTransition(n)]));

/** Rakshak's stand on WRC Ground, beside the stage. */
const STAND = { where: { area: 'WRC Ground' }, off: [10, 0, -8] as [number, number, number] };

export const CUTSCENES: Partial<Record<CutsceneId, CutsceneDef>> = {
  C7: {
    shots: [
      {
        dur: 6,
        path: [
          { entity: 'gate', off: [0, 7, 30], local: true },
          { entity: 'gate', off: [0, 5, 22], local: true },
          { entity: 'gate', off: [2, 3.5, 15], local: true },
        ],
        look: { entity: 'gate', off: [0, 2, 0] },
        ease: 'out',
        card: { kicker: C.c7Kicker, title: C.c7Title, sub: C.c7Sub },
        sounds: [{ at: 0.6, name: 'gateCreak' }, { at: 1.4, name: 'speakers' }],
        events: [
          { at: 0, do: 'gate', value: 0, over: 0 },
          { at: 0.6, do: 'gate', value: 1, over: 3 },
          { at: 1.2, do: 'crowd', value: 16 },
          { at: 0, do: 'rover', value: 0.6, place: STAND },
        ],
      },
      {
        dur: 4,
        path: [
          { entity: 'rover', off: [5, 2.4, 6] },
          { entity: 'rover', off: [4, 2, 4.5] },
          { entity: 'rover', off: [3, 1.7, 3.4] },
        ],
        look: { entity: 'rover', off: [0, 0.9, 0] },
        ease: 'inOut',
        subtitles: [{ at: 0.4, who: 'raju', text: C.c7Raju, dur: 3.4 }],
      },
      {
        dur: 4,
        path: [
          { where: { point: 'WRC Auditorium', outside: 'wall' }, off: [14, 9, 14], local: true },
          { where: { point: 'WRC Auditorium', outside: 'wall' }, off: [10, 7, 10], local: true },
          { where: { point: 'WRC Auditorium', outside: 'wall' }, off: [7, 5.5, 7], local: true },
        ],
        look: { where: { point: 'WRC Auditorium', outside: 'wall' }, off: [0, 3, 0] },
        ease: 'in',
        sounds: [{ at: 1.6, name: 'chirp' }],
        subtitles: [{ at: 1.2, who: 'mitra', text: C.c7Mitra, dur: 2.6 }],
        events: [
          { at: 0.8, do: 'drones', value: 1, place: { where: { point: 'WRC Auditorium', outside: 'wall' }, off: [0, 0, 4], local: true } },
          { at: 3.9, do: 'drones', value: 0 },
        ],
      },
    ],
  },

  C8: {
    shots: [
      {
        dur: 4,
        // High over the main gate, looking in across campus, with the town lit behind the camera's shoulder.
        path: [
          { entity: 'gate', off: [-18, 34, 40], local: true },
          { entity: 'gate', off: [-12, 30, 52], local: true },
          { entity: 'gate', off: [-6, 27, 64], local: true },
        ],
        look: { where: { point: 'WRC Auditorium' }, off: [0, 4, 0] },
        ease: 'inOut',
        // The campus goes dark and the emergency alarm sounds twice (the town behind the camera stays lit).
        sounds: [{ at: 1.2, name: 'powerDown' }, { at: 1.9, name: 'alarm' }, { at: 2.7, name: 'alarm' }],
        events: [
          { at: 0, do: 'power', value: 1, over: 0 },
          { at: 1.1, do: 'power', value: 0, over: 2.2 },
          { at: 1.1, do: 'glow', value: 0.7 },
        ],
      },
      {
        dur: 4,
        path: [
          { where: { point: 'WRC Auditorium', outside: 'wall' }, off: [-6, 3, 12], local: true },
          { where: { point: 'WRC Auditorium', outside: 'wall' }, off: [-4, 2.6, 9], local: true },
          { where: { point: 'WRC Auditorium', outside: 'wall' }, off: [-2, 2.2, 7], local: true },
        ],
        look: { where: { point: 'WRC Auditorium', outside: 'wall' }, off: [0, 2.5, 0] },
        ease: 'out',
        subtitles: [{ at: 0.6, who: 'asha', text: C.c8Asha, dur: 3 }],
        events: [
          { at: 0.3, do: 'radioStatic', arg: 'asha', over: 2.5 },
          { at: 0.3, do: 'silence', over: 2 },
          { at: 3.9, do: 'glow', value: 0 },
        ],
      },
    ],
  },

  C6: {
    shots: [
      {
        dur: 6,
        path: [
          { where: { building: 'Power House' }, off: [0, 9, 26], local: true },
          { where: { building: 'Power House' }, off: [0, 14, 38], local: true },
          { where: { building: 'Power House' }, off: [0, 20, 52], local: true },
        ],
        look: [{ where: { building: 'Power House' }, off: [0, 4, 0] }, { where: { point: 'WRC Auditorium' }, off: [0, 4, 0] }],
        ease: 'inOut',
        sounds: [{ at: 0.4, name: 'power' }, { at: 3.6, name: 'speakers' }],
        subtitles: [{ at: 0.6, who: 'asha', text: C.c6Asha, dur: 2.8 }],
        events: [{ at: 0.4, do: 'power', value: 1, over: 4 }],
      },
    ],
  },

  C9: {
    shots: [
      {
        dur: 4,
        // Low beside the guard room, inside the gate: the gate swings shut in front of him, slowly.
        path: [
          { entity: 'gate', off: [4.4, 1.4, 6], local: true },
          { entity: 'gate', off: [4.1, 1.3, 7.5], local: true },
          { entity: 'gate', off: [3.8, 1.2, 9], local: true },
        ],
        look: [{ entity: 'npc:kedar', off: [0, 1.4, 0] }, { entity: 'gate', off: [0, 1.5, 0] }],
        ease: 'inOut',
        fov: [46, 50],
        sounds: [{ at: 0.4, name: 'gateCreak' }, { at: 3.1, name: 'gateSlam' }],
        events: [
          { at: 0, do: 'gate', value: 1, over: 0 },
          { at: 0.4, do: 'gate', value: 0, over: 2.6 },
        ],
      },
      {
        dur: 4,
        path: [
          { entity: 'npc:bahadur', off: [-3.6, 2.1, 3.6] },
          { entity: 'npc:bahadur', off: [-2.8, 1.9, 2.9] },
          { entity: 'npc:bahadur', off: [-2.1, 1.7, 2.3] },
        ],
        look: { entity: 'npc:bahadur', off: [0, 1.5, 0] },
        ease: 'out',
        fov: [48, 42],
        subtitles: [{ at: 0.4, who: 'bahadur', text: C.c9Bahadur, dur: 3.3 }],
      },
      {
        dur: 3,
        path: [
          { entity: 'npc:kedar', off: [3, 2, -3] },
          { entity: 'npc:kedar', off: [2.4, 1.8, -2.4] },
          { entity: 'npc:kedar', off: [2, 1.7, -2] },
        ],
        look: { entity: 'npc:kedar', off: [0, 1.5, 0] },
        ease: 'out',
        sounds: [{ at: 0.3, name: 'thunk' }],
        subtitles: [{ at: 0.4, who: 'mitra', text: C.c9Mitra, dur: 2.5 }],
      },
    ],
  },

  C10: {
    shots: [
      {
        dur: 7,
        path: [
          { entity: 'gate', off: [0, 6, 34], local: true },
          { entity: 'gate', off: [0, 10, 46], local: true },
          { entity: 'gate', off: [0, 16, 60], local: true },
        ],
        look: [{ entity: 'gate', off: [0, 3, 0] }, { entity: 'gate', off: [-300, 420, -2400] }],
        ease: 'inOut',
        fov: [50, 46],
        sounds: [{ at: 1, name: 'gateCreak' }, { at: 1.2, name: 'speakers' }],
        subtitles: [{ at: 1.4, who: 'mitra', text: C.c10Mitra, dur: 3 }],
        events: [
          { at: 0, do: 'sky', arg: 'dawn', over: 0 },
          { at: 0, do: 'gate', value: 0, over: 0 },
          { at: 1, do: 'gate', value: 1, over: 3 },
          { at: 1.6, do: 'crowd', value: 18 },
          { at: 0, do: 'rover', value: 0.6, place: STAND },
        ],
      },
      {
        dur: 6,
        path: [
          { entity: 'rover', off: [6, 3, 7] },
          { entity: 'rover', off: [4.5, 2.4, 5] },
          { entity: 'rover', off: [3.4, 1.9, 3.8] },
        ],
        look: { entity: 'rover', off: [0, 0.9, 0] },
        ease: 'out',
        card: { kicker: C.c10Kicker, title: C.c10Title, sub: C.c10Sub },
      },
    ],
  },

  C5: {
    shots: [
      {
        dur: 12,
        path: [
          { entity: 'rover', off: [8, 4, 10] },
          { where: { area: 'WRC Ground' }, off: [10, 22, 34] },
          { where: { area: 'WRC Ground' }, off: [0, 40, 60] },
        ],
        look: [{ entity: 'rover', off: [0, 1, 0] }, { where: { area: 'WRC Ground' }, off: [0, 0, 0] }],
        ease: 'inOut',
        events: [
          { at: 0, do: 'rover', value: 0.6, place: STAND },
          { at: 0.5, do: 'credits', over: 11 },
        ],
      },
    ],
  },
};
