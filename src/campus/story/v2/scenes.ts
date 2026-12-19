// Story 2's scenes: the briefings, discoveries and turns of the night, played in real rooms on campus with the people
// in them acting (campus/scenes.ts plays them; docs/STORY_V2_CINEMATIC_PLAN.md is the plan). Words are in text.ts;
// a line already recorded is used from its mission there, so its recording plays.
//
// HOW TO WRITE A SCENE
//   room     a story room (ROOMS below); its template's marks are where people stand and sit (interiors/sets.ts lists
//            them: player, host, hostSeat, a, b, c, seat1…, boardLook, screenLook, tableLook, deskLook, door:in…)
//   start    'enter': the objective (obj) and marker (label) lead there and it plays as the player walks in;
//            'now': it plays at once (the player is put on their mark)
//   cast     who is there when it starts: their mark, sitting or not, what their hands do, where they look
//   beats    in order: say (a line in person), radio, move, look, gesture, insert (a close-up of a mark), inspect
//            (the planning beat: the player picks what to look at), wait, event, sound, clue, lookCloser, read, board
//
// Real members of staff appear only in their own mission's scenes, with short, kind lines (check:story checks it).

import { BY_GUARD_ROOM } from '../routes.ts';
import type { SceneDef, StoryRoom } from '../types.ts';
import { T } from './text.ts';

const RIC = 'Research and Innovation Centre (RIC)';
const DOECE = 'Department of Electronics and Computer Engineering';
/** Behind the RIC, where Asha waits with Kalki (missions.ts). */
const BEHIND_RIC: [number, number] = [17, -103];

const LAB = { building: RIC, room: 'Computer Lab 1', near: [50.1, -103.5] as [number, number] };
const EXAM = { building: 'Addministrative', room: 'Exam Section', near: [83.9, -128.1] as [number, number] };
const MEETING = { building: 'Administration Block', room: 'Meeting Room', near: [113.3, -127.7] as [number, number] };
const WORKSHOP = { building: 'Automobile Workshop II', room: 'Automobile Workshop II', near: [260.2, -1.7] as [number, number] };
const CONTROL = { building: 'Power House', room: 'Control Room', near: [193.8, 125.8] as [number, number] };
const CAFE = { building: 'Campus Building', room: 'Cafeteria', near: [163.6, 59.6] as [number, number] };
const CIVIL = { building: 'Department of Civil Engineering', room: 'Head of Department', near: [69.6, 34.1] as [number, number] };
const STORE = { building: 'Store', room: 'Store', near: [213.1, 33.2] as [number, number] };
const LIBRARY = { building: 'WRC Library', room: 'WRC Library', near: [9.3, -22.4] as [number, number] };
const GIS = { building: 'Department of Geomatics Engineering', room: 'GIS Lab', near: [95, -6.9] as [number, number] };
// Several unnamed hostels are each "Boys Hostel" with a "Common Room": this is the big one by the Hostel Guard Room.
const COMMON = { building: 'Boys Hostel', room: 'Common Room', near: [-28.6, 157.3] as [number, number] };
const CODELAB = { building: DOECE, room: 'Computer Lab 2', near: [16.5, -37.5] as [number, number] };
const STAGE = { building: 'Campus Building', room: 'WRC Auditorium', near: [140.4, 58.4] as [number, number] };

/** The rooms story 2 furnishes for its scenes (interiors/sets.ts), and the name on their doors. */
export const ROOMS: StoryRoom[] = [
  { ...LAB, kind: 'investigation', sub: 'mitra', label: 'MITRA Lab' },
  { ...EXAM, kind: 'examSet' },
  { ...MEETING, kind: 'planning' },
  { ...WORKSHOP, kind: 'mechWorkshop' },
  { ...CONTROL, kind: 'controlRoom' },
  { ...CAFE, kind: 'cafeSet' },
  { ...CIVIL, kind: 'privateOffice', sub: 'civil' },
  { ...STORE, kind: 'storeBay' },
  { ...LIBRARY, kind: 'libraryDesk' },
  { ...GIS, kind: 'techLab', sub: 'gnss' },
  { ...COMMON, kind: 'staffRoom' },
  { ...CODELAB, kind: 'techLab', sub: 'code' },
  { ...STAGE, kind: 'auditoriumSet' },
];

/** A room as a mission step's place: the room, at a mark. */
export const inRoom = (r: { building: string; room: string; near?: [number, number] }, mark: string) => ({ building: r.building, room: r.room, near: r.near, mark });
export const ROOM = { LAB, EXAM, MEETING, WORKSHOP, CONTROL, CAFE, CIVIL, STORE, LIBRARY, GIS, COMMON, CODELAB, STAGE };

export const SCENES: Record<string, SceneDef> = {
  // ------------------------------------------------------------------ mission 1
  // 6:40 PM. The player swipes their volunteer pass at the Exam Section: the swipe that frames them. A visitor in a
  // navy hoodie with a yellow lanyard is at the exam console, and leaves without a word.
  'm1-volunteer': {
    room: EXAM, start: 'now',
    cast: [{ id: 'sumit', mark: 'console', look: 'consoleLook', right: 'type' }],
    leave: ['sumit'],
    beats: [
      { event: 'power', value: 1 },
      { sound: 'badge' },
      { radio: 'mitra', line: T.sc.mitraPass },
      { wait: 1.2, shot: 'close', on: 'sumit' },
      { look: 'sumit', at: 'door:in' },
      { move: 'sumit', to: 'door:out', speed: 1.5 },
      { wait: 1.0, shot: 'player' },
    ],
  },
  // Behind the RIC, in the dark: Asha, Kalki under its tarp, the drones over the roofs.
  'm1-kalki': {
    at: { xz: BEHIND_RIC }, start: 'now',
    spots: { asha: [0, 0, 0], player: [0.3, 1.6, 180], kalkiLook: [-3.8, -3.6, 0, 0.9] },
    cast: [{ id: 'asha', mark: 'asha', look: 'player' }],
    beats: [
      { say: 'asha', line: T.m1.ashaMeet[0], do: 'open' },
      { say: 'asha', line: T.m1.ashaMeet[1], do: 'point', to: 'kalkiLook' },
    ],
  },

  // ------------------------------------------------------------------ mission 2
  'm2-workshop': {
    room: WORKSHOP, start: 'enter', obj: T.sc.workshopObj, label: T.sc.workshopLabel,
    cast: [{ id: 'dhungana', mark: 'host', look: 'benchLook', right: 'hold' }],
    lights: [{ kind: 'lamp', mark: 'benchLook', y: 1.0 }],
    beats: [
      { look: 'dhungana', at: 'player' },
      { say: 'dhungana', line: T.m2.dhungana1[0], do: 'open' },
      { say: 'dhungana', line: T.m2.dhungana1[1], do: 'point', to: 'benchLook' },
      { insert: 'boardLook', caption: T.sc.ringCap, dur: 2.6 },
    ],
  },
  'm2-pumped': {
    room: WORKSHOP, start: 'now',
    cast: [{ id: 'dhungana', mark: 'host', look: 'player' }],
    lights: [{ kind: 'lamp', mark: 'benchLook', y: 1.0 }],
    beats: [
      { say: 'dhungana', line: T.m2.dhungana2[0], do: 'open' },
      { say: 'dhungana', line: T.m2.dhungana2[1], do: 'point', to: 'boardLook' },
    ],
  },
  // The Power House control room by torchlight: a man at the dead desk, typing. Sumit, warm, keen to help. The red
  // pen drive on his yellow lanyard is never mentioned (c1: tap him, or press F, to look closer).
  'm2-sumit': {
    room: CONTROL, start: 'enter', obj: T.sc.powerObj, label: T.sc.powerLabel,
    cast: [{ id: 'sumit', mark: 'seat1', sit: true, right: 'type', look: 'screenLook' }],
    lights: [{ kind: 'torch', mark: 'screenLook', y: -0.6 }],
    ambience: ['click'],
    beats: [
      { wait: 1.6, shot: 'wide' },
      { look: 'sumit', at: 'player' },
      { move: 'sumit', to: 'host' },
      { lookCloser: 'sumit', clue: 'c1' },
      { say: 'sumit', line: T.m2.sumit[0], do: 'open' },
      { say: 'sumit', line: T.m2.sumit[1], do: 'hips' },
      { say: 'sumit', line: T.m2.sumit[2], do: 'open' },
      { say: 'sumit', line: T.m2.sumit[3], do: 'point' },
    ],
  },

  // ------------------------------------------------------------------ mission 3
  // Bhattarai sir arrives. Sumit over-explains; Bhattarai sir, kindly, gives the plan.
  'm3-plan': {
    room: CONTROL, start: 'now',
    cast: [
      { id: 'sumit', mark: 'seat1', sit: true, right: 'type', look: 'screenLook' },
      { id: 'bhattarai', mark: 'door:in', look: 'player' },
    ],
    lights: [{ kind: 'torch', mark: 'screenLook', y: -0.6 }],
    beats: [
      { move: 'bhattarai', to: 'a' },
      { say: 'bhattarai', line: T.m3.bhattarai1[0], to: 'player', do: 'open' },
      { say: 'sumit', line: T.sc.sumitFuse, to: 'npc:bhattarai', do: 'open' },
      { say: 'bhattarai', line: T.m3.bhattarai1[1], to: 'player', do: 'point' },
    ],
  },
  'm3-breakers': {
    room: CONTROL, start: 'enter', obj: T.sc.breakersObj, label: T.sc.breakersLabel,
    cast: [
      { id: 'sumit', mark: 'seat1', sit: true, right: 'type', look: 'screenLook' },
      { id: 'bhattarai', mark: 'a', look: 'player' },
    ],
    lights: [{ kind: 'torch', mark: 'screenLook', y: -0.6 }],
    beats: [{ say: 'bhattarai', line: T.m3.bhattarai2[0], do: 'point', to: 'screenLook' }],
  },
  // The lights are back, and every screen in the room shows the player's face. MITRA. Sumit looks away.
  'm3-screens': {
    room: CONTROL, start: 'now',
    cast: [
      { id: 'sumit', mark: 'host', look: 'screenLook' },
      { id: 'bhattarai', mark: 'a', look: 'player' },
    ],
    beats: [
      { say: 'bhattarai', line: T.m3.bhattarai3[0], to: 'player', do: 'open' },
      { look: 'all', at: 'screenLook' },
      { radio: 'mitra', line: T.m3.mitraEnd[0] },
      { radio: 'mitra', line: T.m3.mitraEnd[1] },
      { look: 'bhattarai', at: 'player' },
      { look: 'sumit', at: 'door:in' },
      { wait: 1.8, shot: 'two', on: 'sumit' },
      { say: 'bhattarai', line: T.m3.bhattarai3[1], to: 'player' },
    ],
  },

  // ------------------------------------------------------------------ mission 4
  // The cafeteria by candlelight. Krishna Dai pours two glasses of chiya before he says what he saw.
  'm4-cafe': {
    room: CAFE, start: 'enter', obj: T.sc.cafeObj, label: T.sc.cafeLabel,
    cast: [{ id: 'krishna', mark: 'host', look: 'tableLook', right: 'hold' }],
    lights: [{ kind: 'warm', mark: 'tableLook', y: 1.5 }],
    beats: [
      { look: 'krishna', at: 'player' },
      { say: 'krishna', line: T.sc.krishnaChiya, do: 'open' },
      { insert: 'tableLook', dur: 1.8, sound: 'pour' },
      { say: 'krishna', line: T.m4.krishna1[0] },
      { clue: 'c3' },
      { say: 'krishna', line: T.m4.krishna1[1], do: 'point', to: 'doorLook' },
    ],
  },
  'm4-cafe2': {
    room: CAFE, start: 'enter', obj: T.sc.cafeBackObj, label: T.sc.cafeLabel,
    cast: [{ id: 'krishna', mark: 'host', look: 'player' }],
    lights: [{ kind: 'warm', mark: 'tableLook', y: 1.5 }],
    beats: [
      { say: 'krishna', line: T.m4.krishna2[0], do: 'open' },
      { say: 'krishna', line: T.m4.krishna2[1], do: 'think' },
    ],
  },
  // Asha's lab at the RIC: she has put three faces on a board, her own among them.
  'm4-board': {
    room: LAB, start: 'enter', obj: T.sc.ricObj, label: T.sc.ricLabel,
    cast: [{ id: 'asha', mark: 'host', look: 'boardLook', left: 'crossed', right: 'crossed' }],
    beats: [
      { look: 'asha', at: 'player' },
      { say: 'asha', line: T.m4.ashaBoard[0], do: 'point', to: 'boardLook' },
      { insert: 'boardLook', dur: 2.4 },
      { say: 'asha', line: T.m4.ashaBoard[1], to: 'player', do: 'open' },
      { board: true },
      { sound: 'radioBeep' },
      { gesture: 'asha', left: 'hang', right: 'phone' },
      { say: 'asha', line: T.m4.ashaEnd[0], to: 'player' },
    ],
  },

  // ------------------------------------------------------------------ mission 5
  'm5-office': {
    room: CIVIL, start: 'enter', obj: T.sc.civilObj, label: T.sc.civilLabel,
    cast: [{ id: 'chhetri', mark: 'hostSeat', sit: true, look: 'deskLook' }],
    lights: [{ kind: 'lamp', mark: 'deskLook', y: 0.9 }],
    ambience: ['thunder'],
    beats: [
      { look: 'chhetri', at: 'player' },
      { say: 'chhetri', line: T.m5.chhetri1[0] },
      { insert: 'deskLook', dur: 2.2 },
      { say: 'chhetri', line: T.m5.chhetri1[1], to: 'player' },
    ],
  },
  // Jay, hood up, sitting on the sandbags in the Store, out of the rain.
  'm5-store': {
    room: STORE, start: 'enter', obj: T.sc.storeObj, label: T.sc.storeLabel,
    cast: [{ id: 'raju', mark: 'seat1', sit: true, look: 'door:in' }],
    ambience: ['thunder'],
    beats: [
      { look: 'raju', at: 'player' },
      { say: 'raju', line: T.m5.raju1[0], do: 'open' },
      { say: 'raju', line: T.m5.raju1[1], do: 'point', to: 'player' },
    ],
  },
  // The wall holds. Then Asha, on the radio, asks Jay where he was at 6:55.
  'm5-parapet': {
    at: { area: 'WRC Parapet' }, start: 'now',
    spots: { raju: [1.2, 0.6, 200], chhetri: [-1.3, 0.5, 160], player: [0, -1.2, 0] },
    cast: [
      { id: 'raju', mark: 'raju', look: 'player', right: 'hips' },
      { id: 'chhetri', mark: 'chhetri', look: 'player' },
    ],
    beats: [
      { say: 'chhetri', line: T.m5.chhetriRadio[0], to: 'player', do: 'open' },
      { sound: 'radioBeep' },
      { radio: 'asha', line: T.sc.ashaAsksJay },
      { look: 'raju', at: 'player' },
      { wait: 1.4, shot: 'close', on: 'raju' },
    ],
  },

  // ------------------------------------------------------------------ mission 6
  // The library by lantern light: the catalogue is dead, the register is locked, three books are out.
  'm6-library': {
    room: LIBRARY, start: 'enter', obj: T.sc.libraryObj, label: T.sc.libraryLabel,
    cast: [{ id: 'khanal', mark: 'host', look: 'deskLook' }],
    lights: [{ kind: 'lamp', mark: 'deskLook', y: 0.5 }],
    ambience: ['thunder'],
    beats: [
      { look: 'khanal', at: 'player' },
      { say: 'khanal', line: T.m6.khanal1[0], do: 'open' },
      { say: 'khanal', line: T.m6.khanal1[1], do: 'point', to: 'deskLook' },
      {
        inspect: [
          { label: T.sc.slipLogic, look: 'deskLook', caption: T.sc.slipLogicCap },
          { label: T.sc.slipData, look: 'deskLook', caption: T.sc.slipDataCap },
          { label: T.sc.slipEthics, look: 'deskLook', caption: T.sc.slipEthicsCap },
        ],
        prompt: T.sc.slipsPrompt,
      },
    ],
  },
  'm6-desk': {
    room: LIBRARY, start: 'enter', obj: T.sc.libraryBackObj, label: T.sc.libraryLabel,
    cast: [{ id: 'khanal', mark: 'host', look: 'player' }],
    lights: [{ kind: 'lamp', mark: 'deskLook', y: 0.5 }],
    beats: [
      { say: 'khanal', line: T.m6.khanal2[0], do: 'open' },
      { say: 'khanal', line: T.m6.khanal2[1], do: 'point', to: 'deskLook' },
    ],
  },
  // The register clears Jay. The note in Asha's book. Asha, on the radio, admits she wrote it, and goes dead.
  'm6-note': {
    room: LIBRARY, start: 'now',
    cast: [{ id: 'khanal', mark: 'host', look: 'deskLook' }],
    lights: [{ kind: 'lamp', mark: 'deskLook', y: 0.5 }],
    beats: [
      { insert: 'deskLook', dur: 1.4, sound: 'paper' },
      { read: T.m6.registerTitle, lines: T.m6.register, clue: 'c7' },
      { read: T.m6.noteTitle, lines: T.m6.note, clue: 'c8' },
      { sound: 'radioBeep' },
      { radio: 'asha', line: T.m6.ashaEnd[0] },
      { radio: 'asha', line: T.m6.ashaEnd[1] },
      { look: 'khanal', at: 'player' },
      { wait: 1.6, shot: 'close', on: 'khanal' },
    ],
  },

  // ------------------------------------------------------------------ mission 7
  'm7-gnss': {
    room: GIS, start: 'enter', obj: T.sc.gnssObj, label: T.sc.gnssLabel,
    cast: [{ id: 'bhurtyal', mark: 'host', look: 'screenLook' }],
    beats: [
      { look: 'bhurtyal', at: 'player' },
      { say: 'bhurtyal', line: T.m7.bhurtyal[0], do: 'point', to: 'screenLook' },
      { insert: 'screenLook', dur: 2.2 },
      { say: 'bhurtyal', line: T.m7.bhurtyal[1], to: 'player', do: 'open' },
    ],
  },

  // ------------------------------------------------------------------ mission 9
  // The boys' hostel common room: Asha, wrapped up on the sofa with her laptop and tea, Mama at his desk with his
  // register. A reunion, then the register, then the first friction: Asha wants a name now, Mama wants facts.
  'm9-common': {
    room: COMMON, start: 'enter', obj: T.sc.commonObj, label: T.sc.commonLabel,
    cast: [
      { id: 'bahadur', mark: 'hostSeat', sit: true, look: 'deskLook' },
      { id: 'asha', mark: 'seat1', sit: true, look: 'player', right: 'hold' },
    ],
    lights: [{ kind: 'warm', mark: 'tableLook', y: 1.4 }],
    beats: [
      { say: 'asha', line: T.sc.ashaTea, to: 'player' },
      { say: 'bahadur', line: T.m9.bahadur1[0], to: 'player' },
      { say: 'bahadur', line: T.m9.bahadur1[1], to: 'player', do: 'point' },
      { insert: 'deskLook', dur: 1.4, sound: 'paper' },
      { read: T.m9.guardRegisterTitle, lines: T.m9.guardRegister, clue: 'c11' },
      { say: 'asha', line: T.sc.ashaBike, to: 'npc:bahadur', do: 'open' },
      { say: 'bahadur', line: T.sc.mamaFacts, to: 'npc:asha' },
      { say: 'asha', line: T.sc.ashaFast, to: 'npc:bahadur', do: 'crossed' },
    ],
  },
  // Computer Lab 2: Tiwari sir has the exam server's code up on the screen; Asha came with the player.
  'm9-lab': {
    room: CODELAB, start: 'enter', obj: T.sc.labObj, label: T.sc.labLabel,
    cast: [
      { id: 'tiwari', mark: 'host', look: 'screenLook' },
      { id: 'asha', mark: 'seat1', sit: true, right: 'type', look: 'screenLook' },
    ],
    ambience: ['click'],
    beats: [
      { look: 'tiwari', at: 'player' },
      { say: 'tiwari', line: T.m9.tiwari1[0], do: 'point', to: 'screenLook' },
      { insert: 'screenLook', dur: 2.0 },
      { say: 'tiwari', line: T.m9.tiwari1[1], to: 'player', do: 'open' },
    ],
  },
  'm9-console': {
    room: CODELAB, start: 'now',
    cast: [
      { id: 'tiwari', mark: 'host', look: 'player' },
      { id: 'asha', mark: 'seat1', sit: true, right: 'type', look: 'screenLook' },
    ],
    beats: [
      { say: 'tiwari', line: T.m9.tiwari2[0], do: 'open' },
      { say: 'tiwari', line: T.m9.tiwari2[1], do: 'point', to: 'screenLook' },
      { read: T.m9.consoleTitle, lines: T.m9.console, clue: 'c12' },
      { say: 'tiwari', line: T.m9.tiwariBoard[0], to: 'player' },
      { say: 'tiwari', line: T.m9.tiwariBoard[1], to: 'player', do: 'open' },
    ],
  },
  // The name is on the board. The radio on the desk crackles, and everyone turns to it: Sumit, cold. The screens go
  // red with a firewall that is not MITRA's.
  'm9-reveal': {
    room: CODELAB, start: 'now',
    cast: [
      { id: 'tiwari', mark: 'host', look: 'player' },
      { id: 'asha', mark: 'a', look: 'player', left: 'crossed', right: 'crossed' },
    ],
    beats: [
      { sound: 'radioBeep' },
      { look: 'all', at: 'player' },
      { radio: 'sumit', line: T.m9.sumitEnd[0] },
      { radio: 'sumit', line: T.m9.sumitEnd[1] },
      { radio: 'sumit', line: T.m9.sumitEnd[2] },
      { event: 'shake', value: 0.25, over: 0.5 },
      { look: 'all', at: 'screenLook' },
      { radio: 'mitra', line: T.m9.mitraEnd[0] },
      { radio: 'mitra', line: T.m9.mitraEnd[1] },
      { wait: 1.4, shot: 'two', on: 'asha' },
    ],
  },

  // ------------------------------------------------------------------ mission 10
  // 5:20 AM, the Administration Block's meeting room: the last plan, on a map, with MITRA on a laptop.
  'm10-plan': {
    room: MEETING, start: 'enter', obj: T.sc.planObj, label: T.sc.planLabel,
    cast: [
      { id: 'asha', mark: 'host', look: 'tableLook', right: 'hips' },
      { id: 'bahadur', mark: 'a', look: 'npc:asha', left: 'crossed', right: 'crossed' },
    ],
    beats: [
      { look: 'all', at: 'player' },
      { radio: 'mitra', line: T.m10.mitraStart[0] },
      { say: 'asha', line: T.sc.ashaPlan, to: 'player', do: 'open' },
      {
        inspect: [
          { label: T.sc.plan1, look: 'tableLook', caption: T.sc.plan1Cap },
          { label: T.sc.plan2, look: 'tableLook', caption: T.sc.plan2Cap },
          { label: T.sc.plan3, look: 'tableLook', caption: T.sc.plan3Cap },
          { label: T.sc.plan4, look: 'tableLook', caption: T.sc.plan4Cap },
        ],
        prompt: T.sc.planPrompt,
      },
      { radio: 'mitra', line: T.m10.mitraStart[1] },
      { say: 'bahadur', line: T.sc.mamaGate, to: 'npc:asha' },
    ],
  },
  // The gate shut on Sumit; Mama takes the pen drive.
  'm10-gate': {
    at: { xz: BY_GUARD_ROOM }, start: 'now',
    spots: { bahadur: [0, 0, 0], player: [0.4, 1.7, 180] },
    cast: [{ id: 'bahadur', mark: 'bahadur', look: 'player' }],
    beats: [
      { say: 'bahadur', line: T.m10.bahadurGate[0], do: 'open' },
      { say: 'bahadur', line: T.m10.bahadurGate[1], do: 'point' },
    ],
  },
  'm10-reboot': {
    room: LAB, start: 'enter', obj: T.m10.gotoObj, label: T.sc.ricLabel,
    cast: [{ id: 'asha', mark: 'rack', look: 'rackLook', right: 'type' }],
    beats: [
      { look: 'asha', at: 'player' },
      { say: 'asha', line: T.m10.ashaRic[0], to: 'player', do: 'open' },
      { say: 'asha', line: T.m10.ashaRic[1], do: 'point', to: 'rackLook' },
    ],
  },

  // ------------------------------------------------------------------ the ending
  'end-stage': {
    room: STAGE, start: 'enter', obj: T.sc.stageObj, label: T.sc.stageLabel,
    cast: [
      { id: 'chief', mark: 'host', look: 'player' },
      { id: 'asha', mark: 'a', look: 'stageLook' },
      { id: 'raju', mark: 'b', look: 'stageLook' },
      { id: 'krishna', mark: 'c', look: 'stageLook' },
      { id: 'bahadur', mark: 'd', look: 'stageLook' },
    ],
    beats: [
      { say: 'chief', line: T.ending.chief[0], to: 'player', do: 'open' },
      { sound: 'crowd' },
      { say: 'chief', line: T.ending.chief[1], to: 'player', do: 'open' },
      { wait: 1.6, shot: 'wide' },
    ],
  },
};

/**
 * The voice test (not part of the story; `?voicetest=new` or `?voicetest=old`): the five voices in one conversation at
 * Krishna Dai's table. `test-voices-new` is natural, spoken English recorded with delivery directions (eleven_v4 and
 * audio tags, scripts/voice-lines.mjs DIRECT), with interruptions; `test-voices-old` is the same people saying lines the
 * story has now, as recorded, for comparison.
 */
const TEST_CAST = (): SceneDef['cast'] => [
  { id: 'krishna', mark: 'host', look: 'tableLook', right: 'hold' },
  { id: 'asha', mark: 'seat1', sit: true, look: 'npc:krishna' },
  { id: 'raju', mark: 'seat2', sit: true, look: 'npc:krishna' },
  { id: 'bahadur', mark: 'a', look: 'npc:krishna', left: 'crossed', right: 'crossed' },
  { id: 'sumit', mark: 'window', look: 'npc:krishna' },
];

export const TEST_SCENES: Record<string, SceneDef> = {
  'test-voices-new': {
    room: CAFE, start: 'now', cast: TEST_CAST(),
    lights: [{ kind: 'warm', mark: 'tableLook', y: 1.5 }],
    beats: [
      { say: 'krishna', line: T.vt.k1, to: 'npc:raju', do: 'open' },
      { say: 'krishna', line: T.vt.k2, to: 'npc:asha' },
      { say: 'raju', line: T.vt.j1, to: 'npc:krishna', do: 'open' },
      { say: 'asha', line: T.vt.a1, to: 'npc:raju', overlap: 0.35 },
      { say: 'sumit', line: T.vt.s1, to: 'npc:asha', do: 'think' },
      { say: 'bahadur', line: T.vt.m1, to: 'npc:sumit' },
      { say: 'raju', line: T.vt.j2, to: 'npc:bahadur', do: 'point' },
      { say: 'bahadur', line: T.vt.m2, to: 'npc:raju', overlap: 0.25 },
      { say: 'asha', line: T.vt.a2, to: 'npc:raju' },
      { say: 'sumit', line: T.vt.s2, to: 'npc:raju', do: 'open' },
      { say: 'raju', line: T.vt.j3, to: 'npc:asha' },
      { say: 'asha', line: T.vt.a3, to: 'npc:raju', gap: 0.6 },
    ],
  },
  'test-voices-old': {
    room: CAFE, start: 'now', cast: TEST_CAST(),
    lights: [{ kind: 'warm', mark: 'tableLook', y: 1.5 }],
    beats: [
      { say: 'krishna', line: T.sc.krishnaChiya, to: 'npc:raju', do: 'open' },
      { say: 'krishna', line: T.m4.krishna1[0], to: 'npc:asha' },
      { say: 'krishna', line: T.m4.krishna2[1], to: 'npc:raju' },
      { say: 'asha', line: T.m4.ashaBoard[0], to: 'npc:raju' },
      { say: 'sumit', line: T.m2.sumit[2], to: 'npc:asha' },
      { say: 'bahadur', line: T.m9.bahadur1[0], to: 'npc:sumit' },
      { say: 'raju', line: T.m5.raju1[0], to: 'npc:bahadur' },
      { say: 'bahadur', line: T.sc.mamaFacts, to: 'npc:raju' },
      { say: 'asha', line: T.sc.ashaFast, to: 'npc:raju' },
      { say: 'raju', line: T.m5.raju1[1], to: 'npc:asha' },
    ],
  },
};
