// Story 3, "Seven Days to Showtime": all 35 missions (docs/AFTER_HOURS_MISSION_MATRIX.md) and the ending
// (`v3-showtime`, after the last mission: not counted in MISSION_COUNT, like story 2's epilogue).
//
// Structure only: every word is in text.ts. Places are names from the map data (an `area` may carry a
// dx/dz offset to spread items across a big field; a hall building may take `inside` metres in through its
// door); routes are the mapped roads in ../routes.ts.
//
// Failing: a timed step that runs out, or losing all three hearts to the camera drones (searchlights in
// stealth and collect steps, the pursuer in a drive), fails the mission; it restarts from its last
// `checkpoint` (or the start). Chases cannot be lost: the rider always gets away (BIKE_RIDER.escapes).

import { ESCAPE, GATE_ROAD, KART_HOME, LAMACHAUR_SOUTH, NORTH_TO_WORKSHOPS, RING_EAST, RING_NORTH, RING_TO_GATE, RING_TO_INSIDE_GATE, TRIAL_ROUTE, BY_GUARD_ROOM, WORKSHOPS_TO_GATE_CORNER } from '../routes.ts';
import type { MissionDef } from '../types.ts';
import { DAY_WEATHER, chapterOf } from './chapters.ts';
import { M } from './text.ts';

const AW2 = 'Automobile Workshop II';
const DOECE = 'Department of Electronics and Computer Engineering';
const CIVIL = 'Department of Civil Engineering';
const MECH = 'Department of Mechanical and Automobile Engineering';
const RIC = 'Research and Innovation Centre (RIC)';
const PARKING = 'मोटरसाइकल पार्किङ्';
/** Nine metres inside the main gate, on the gate road: where the rider throws things as he leaves. */
const INSIDE_GATE = RING_TO_INSIDE_GATE[RING_TO_INSIDE_GATE.length - 1];

export const MISSIONS: MissionDef[] = [
  // ================================================================== DAY 1 · THE CRASH
  // ------------------------------------------------------------------ 1 Cold Start (Jay)
  {
    id: 'v3-cold-start', title: M.m1.title, clock: '10:20 PM', location: M.m1.location, sky: 'night', par: 330, brief: M.m1.brief,
    kartAt: KART_HOME,
    steps: [
      { kind: 'talk', npc: 'raju', lines: M.m1.raju1 },
      { kind: 'kart', obj: M.m1.kartObj },
      { kind: 'goto', at: { area: 'WRC Ground', dx: 6, dz: -4 }, label: M.m1.gotoLabel, obj: M.m1.gotoObj, time: 150 },
      {
        // The tutorial for picking things up: three glowing pieces, E on each. The bracket is clue c1.
        kind: 'collect', obj: M.m1.collectObj, verb: 'Pick up', items: [
          { label: M.m1.driveModule, model: 'module', at: { area: 'WRC Ground', dx: -4, dz: 6 } },
          { label: M.m1.actuator, model: 'part', at: { area: 'WRC Ground', dx: 12, dz: 4 } },
          { label: M.m1.bracket, model: 'part', at: { area: 'WRC Ground', dx: 3, dz: -14 }, clue: 'c1' },
        ],
      },
      { kind: 'radio', from: 'raju', lines: M.m1.rajuRadio },
      { kind: 'goto', at: { building: AW2 }, label: M.m1.backLabel, obj: M.m1.backObj, time: 120 },
      {
        kind: 'puzzle', at: { building: AW2 }, label: M.m1.liftLabel, obj: M.m1.liftObj, model: 'part',
        puzzle: { type: 'gauge', title: M.m1.liftTitle, clue: M.m1.liftClue, hits: 3, speed: 0.8 },
      },
      { kind: 'hold', at: { building: AW2 }, label: M.m1.plugLabel, obj: M.m1.plugObj, model: 'module', seconds: 2, prompt: M.m1.plugPrompt },
      { kind: 'talk', npc: 'raju', lines: M.m1.raju2 },
    ],
    reward: { coins: 150, xp: 150, unlock: 'kalki', card: M.m1.card },
  },
  // ------------------------------------------------------------------ 2 Ghost Input (Asha)
  {
    id: 'v3-ghost-input', title: M.m2.title, clock: '10:50 PM', location: M.m2.location, sky: 'night', par: 360, brief: M.m2.brief,
    steps: [
      { kind: 'radio', from: 'asha', lines: M.m2.ashaStart },
      { kind: 'goto', at: { point: 'Internet Zone' }, label: M.m2.gotoLabel, obj: M.m2.gotoObj, time: 150 },
      { kind: 'talk', npc: 'asha', at: { point: 'Internet Zone' }, lines: M.m2.asha1 },
      {
        kind: 'puzzle', at: { point: 'Internet Zone' }, label: M.m2.decoderLabel, obj: M.m2.decoderObj, model: 'panel',
        puzzle: { type: 'debug', title: M.m2.decoderTitle, clue: M.m2.decoderClue, lines: M.m2.decoderLines, bug: 3, why: M.m2.decoderWhy },
      },
      { kind: 'read', title: M.m2.logTitle, lines: M.m2.log, clue: 'c2' },
      { kind: 'talk', npc: 'asha', lines: M.m2.asha2 },
      { kind: 'stealth', obj: M.m2.stealthObj, at: { building: DOECE }, label: M.m2.stealthLabel, model: 'relay', drones: 2, auto: true },
      {
        kind: 'puzzle', at: { building: DOECE }, label: M.m2.tunerLabel, obj: M.m2.tunerObj, model: 'relay',
        puzzle: { type: 'tuner', title: M.m2.tunerTitle, clue: M.m2.tunerClue },
      },
      { kind: 'radio', from: 'mitra', lines: M.m2.mitra },
    ],
    reward: { coins: 150, xp: 150, card: M.m2.card },
  },
  // ------------------------------------------------------------------ 3 Test Course (Lucia)
  {
    id: 'v3-test-course', title: M.m3.title, clock: '11:20 PM', location: M.m3.location, sky: 'night', par: 330, brief: M.m3.brief,
    steps: [
      { kind: 'radio', from: 'asha', lines: M.m3.ashaRadio },
      { kind: 'talk', npc: 'pema', at: { area: 'WRC Ground', dx: -8, dz: 2 }, lines: M.m3.pema1 },
      {
        kind: 'collect', obj: M.m3.collectObj, verb: 'Check', time: 150, items: [
          { label: M.m3.peg, model: 'gnss', at: { area: 'WRC Ground', dx: -24, dz: -6 } },
          { label: M.m3.peg, model: 'gnss', at: { area: 'WRC Ground', dx: -2, dz: -16 } },
          { label: M.m3.peg, model: 'gnss', at: { area: 'WRC Ground', dx: 14, dz: 10 } },
          { label: M.m3.peg, model: 'gnss', at: { area: 'WRC Ground', dx: -14, dz: 22 } },
        ],
      },
      {
        kind: 'puzzle', at: { area: 'WRC Ground', dx: -8, dz: 2 }, label: M.m3.levelLabel, obj: M.m3.levelObj, model: 'gnss',
        puzzle: { type: 'bubble', title: M.m3.levelTitle, clue: M.m3.levelClue, hold: 3 },
      },
      { kind: 'hold', at: { area: 'WRC Ground', dx: -2, dz: -16 }, label: M.m3.marksLabel, obj: M.m3.marksObj, model: 'evidence', seconds: 2, prompt: M.m3.marksPrompt },
      { kind: 'read', title: M.m3.offsetsTitle, lines: M.m3.offsets },
      { kind: 'goto', at: { building: CIVIL }, label: M.m3.gotoLabel, obj: M.m3.gotoObj, time: 120 },
      { kind: 'read', title: M.m3.planTitle, lines: M.m3.plan, clue: 'c3' },
      { kind: 'talk', npc: 'pema', at: { building: CIVIL }, lines: M.m3.pema2 },
    ],
    reward: { coins: 150, xp: 150, card: M.m3.card },
  },
  // ------------------------------------------------------------------ 4 After Curfew (Mama)
  {
    id: 'v3-after-curfew', title: M.m4.title, clock: '11:50 PM', location: M.m4.location, sky: 'night', par: 360, brief: M.m4.brief,
    steps: [
      { kind: 'talk', npc: 'bahadur', lines: M.m4.bahadur1 },
      { kind: 'goto', at: { building: PARKING }, label: M.m4.parkingLabel, obj: M.m4.parkingObj, time: 180 },
      { kind: 'hold', at: { building: PARKING }, label: M.m4.torchLabel, obj: M.m4.torchObj, model: 'torch', seconds: 2, prompt: M.m4.torchPrompt },
      // The campus incident: Jay carrying Rakshak's spare batteries to the wrong building.
      { kind: 'talk', npc: 'raju', at: { building: 'Power House', beside: 4 }, lines: M.m4.raju },
      { kind: 'radio', from: 'bahadur', lines: M.m4.bahadurRadio },
      {
        kind: 'collect', obj: M.m4.batteryObj, verb: 'Take', items: [
          { label: M.m4.battery, model: 'toolbox', at: { building: 'Power House', beside: -3 } },
          { label: M.m4.battery, model: 'toolbox', at: { building: 'Power House', beside: 7 } },
        ],
      },
      { kind: 'goto', at: { building: 'Electrical Lab' }, label: M.m4.labLabel, obj: M.m4.labObj, time: 90 },
      { kind: 'radio', from: 'bahadur', lines: M.m4.bahadurRadio2 },
      { kind: 'talk', npc: 'bahadur', at: { xz: BY_GUARD_ROOM }, obj: M.m4.gateObj, lines: M.m4.bahadur2 },
      { kind: 'read', title: M.m4.registerTitle, lines: M.m4.register, clue: 'c4' },
      { kind: 'talk', npc: 'bahadur', at: { xz: BY_GUARD_ROOM }, lines: M.m4.bahadur3 },
    ],
    reward: { coins: 150, xp: 150, card: M.m4.card },
  },
  // ------------------------------------------------------------------ 5 Unknown Vehicle (crossover)
  {
    id: 'v3-unknown-vehicle', title: M.m5.title, clock: '12:30 AM', location: M.m5.location, sky: 'night', par: 420, brief: M.m5.brief,
    steps: [
      { kind: 'radio', from: 'bahadur', lines: M.m5.bahadurRadio },
      { kind: 'radio', from: 'raju', lines: M.m5.rajuRadio },
      { kind: 'stealth', obj: M.m5.stealthObj, at: { building: 'Automobile Workshop I' }, label: M.m5.stealthLabel, model: 'relay', drones: 2, auto: true },
      { kind: 'checkpoint' },
      { kind: 'kart', obj: M.m5.kartObj },
      // The rider leaves by the main gate; the chase ends there (he gets away).
      { kind: 'chase', obj: M.m5.chaseObj, route: RING_TO_GATE, time: 150, speed: 12, bike: true },
      { kind: 'radio', from: 'bahadur', lines: M.m5.bahadurStop },
      { kind: 'collect', obj: M.m5.collectObj, verb: 'Pick up', items: [{ label: M.m5.tag, model: 'evidence', at: { xz: INSIDE_GATE }, clue: 'c5' }] },
      { kind: 'talk', npc: 'bahadur', at: { xz: BY_GUARD_ROOM }, lines: M.m5.bahadur },
      { kind: 'radio', from: 'asha', lines: M.m5.asha },
      { kind: 'radio', from: 'pema', lines: M.m5.pema },
      // The first five cards go up on the board.
      { kind: 'board' },
    ],
    reward: { coins: 200, xp: 200, unlock: 'board', card: M.m5.card },
  },

  // ================================================================== DAY 2 · THE MISSING EQUIPMENT
  // ------------------------------------------------------------------ 6 Missing Teeth (Jay)
  {
    id: 'v3-missing-teeth', title: M.m6.title, clock: '6:10 PM', location: M.m6.location, sky: 'dusk', par: 420, brief: M.m6.brief,
    steps: [
      { kind: 'talk', npc: 'raju', lines: M.m6.raju1 },
      {
        // Two camera drones sweep the yard: dodge their lights, or knock them down.
        kind: 'collect', obj: M.m6.collectObj, verb: 'Take', time: 210, drones: 2, items: [
          { label: M.m6.sprocket, model: 'part', at: { building: 'Machining Workshop' } },
          { label: M.m6.bearings, model: 'part', at: { building: 'Welding/Fabrication Workshop' } },
          { label: M.m6.fork, model: 'part', at: { building: 'Sheet Metal Workshop' } },
          { label: M.m6.tensioner, model: 'part', at: { building: 'Automobile Workshop I' } },
        ],
      },
      { kind: 'checkpoint' },
      { kind: 'read', title: M.m6.keyLogTitle, lines: M.m6.keyLog, clue: 'c8' },
      { kind: 'talk', npc: 'raju', lines: M.m6.raju2 },
      {
        kind: 'puzzle', at: { building: AW2 }, label: M.m6.sprocketLabel, obj: M.m6.sprocketObj, model: 'part',
        puzzle: { type: 'gauge', title: M.m6.sprocketTitle, clue: M.m6.sprocketClue, hits: 3, speed: 1 },
      },
      {
        kind: 'puzzle', at: { building: AW2 }, label: M.m6.selectorLabel, obj: M.m6.selectorObj, model: 'panel',
        puzzle: { type: 'switches', title: M.m6.selectorTitle, clue: M.m6.selectorClue, bits: 4, target: 10, why: M.m6.selectorWhy },
      },
      { kind: 'hold', at: { building: AW2 }, label: M.m6.spinLabel, obj: M.m6.spinObj, model: 'part', seconds: 2.5, prompt: M.m6.spinPrompt },
      { kind: 'radio', from: 'raju', lines: M.m6.rajuEnd },
    ],
    reward: { coins: 180, xp: 180, unlock: 'grip', card: M.m6.card },
  },
  // ------------------------------------------------------------------ 7 Borrowed Credentials (Asha)
  {
    id: 'v3-borrowed-credentials', title: M.m7.title, clock: '7:00 PM', location: M.m7.location, sky: 'dusk', par: 390, brief: M.m7.brief,
    steps: [
      { kind: 'radio', from: 'asha', lines: M.m7.ashaStart },
      { kind: 'goto', at: { point: 'Internet Zone' }, label: M.m7.gotoLabel, obj: M.m7.gotoObj, time: 150 },
      { kind: 'talk', npc: 'asha', at: { point: 'Internet Zone' }, lines: M.m7.asha1 },
      {
        kind: 'puzzle', at: { point: 'Internet Zone' }, label: M.m7.cabinetLabel, obj: M.m7.cabinetObj, model: 'panel',
        puzzle: { type: 'keypad', title: M.m7.cabinetTitle, clue: M.m7.cabinetClue, code: '2202', why: M.m7.cabinetWhy },
      },
      { kind: 'read', title: M.m7.signInTitle, lines: M.m7.signIn, clue: 'c6' },
      { kind: 'radio', from: 'mitra', lines: M.m7.mitra },
      { kind: 'collect', obj: M.m7.collectObj, verb: 'Pull', time: 90, drones: 2, items: [{ label: M.m7.stick, model: 'usb', at: { point: 'Internet Zone', dx: 2, dz: 2 } }] },
      {
        kind: 'puzzle', at: { point: 'Internet Zone' }, label: M.m7.readerLabel, obj: M.m7.readerObj, model: 'usb',
        puzzle: { type: 'debug', title: M.m7.readerTitle, clue: M.m7.readerClue, lines: M.m7.readerLines, bug: 2, why: M.m7.readerWhy },
      },
      { kind: 'read', title: M.m7.filesTitle, lines: M.m7.files },
      { kind: 'talk', npc: 'asha', lines: M.m7.asha2 },
    ],
    reward: { coins: 180, xp: 180, card: M.m7.card },
  },
  // ------------------------------------------------------------------ 8 The Wrong Delivery (Mama)
  {
    id: 'v3-wrong-delivery', title: M.m8.title, clock: '8:00 PM', location: M.m8.location, sky: 'night', par: 400, brief: M.m8.brief,
    steps: [
      { kind: 'talk', npc: 'bahadur', at: { building: PARKING }, lines: M.m8.bahadur1 },
      { kind: 'read', title: M.m8.manifestTitle, lines: M.m8.manifest },
      { kind: 'choose', npc: 'bahadur', question: M.m8.question, options: M.m8.options, answer: 1, why: M.m8.why },
      { kind: 'talk', npc: 'bahadur', lines: M.m8.bahadur2 },
      { kind: 'goto', at: { building: 'Store' }, label: M.m8.storeLabel, obj: M.m8.storeObj, time: 120 },
      { kind: 'checkpoint' },
      { kind: 'kart', obj: M.m8.kartObj },
      // Up the east ring road and west to the hostels, where he leaves the road for the footpath.
      { kind: 'chase', obj: M.m8.chaseObj, route: TRIAL_ROUTE, time: 150, speed: 11.5, bike: true },
      { kind: 'radio', from: 'bahadur', lines: M.m8.bahadurRadio },
      {
        kind: 'collect', obj: M.m8.collectObj, verb: 'Pick up', items: [
          { label: M.m8.notes, model: 'evidence', at: { building: 'Hostel Guard Room', beside: 5 } },
          { label: M.m8.bands, model: 'evidence', at: { building: 'Hostel Guard Room', beside: -5 } },
        ],
      },
      { kind: 'talk', npc: 'bahadur', lines: M.m8.bahadurEnd },
    ],
    reward: { coins: 180, xp: 180, card: M.m8.card },
  },
  // ------------------------------------------------------------------ 9 Measure Twice (Lucia)
  {
    id: 'v3-measure-twice', title: M.m9.title, clock: '9:00 PM', location: M.m9.location, sky: 'night', par: 400, brief: M.m9.brief,
    steps: [
      { kind: 'talk', npc: 'pema', at: { building: 'Civil Lab' }, lines: M.m9.pema1 },
      {
        kind: 'collect', obj: M.m9.collectObj, verb: 'Check', time: 180, items: [
          { label: M.m9.barrier, model: 'panel', at: { area: 'WRC Ground', dx: 10, dz: -10 } },
          { label: M.m9.stall, model: 'panel', at: { point: 'IOE fountain', dz: 5 } },
          { label: M.m9.stage, model: 'panel', at: { point: 'WRC Auditorium', outside: 'wall' } },
        ],
      },
      {
        kind: 'puzzle', at: { point: 'IOE fountain', dx: -4, dz: 4 }, label: M.m9.levelLabel, obj: M.m9.levelObj, model: 'gnss',
        puzzle: { type: 'bubble', title: M.m9.levelTitle, clue: M.m9.levelClue, hold: 3 },
      },
      { kind: 'radio', from: 'pema', lines: M.m9.pemaRadio },
      { kind: 'kart', obj: M.m9.kartObj },
      // The coned route, driven: the gate road from the fountain junction to the main gate.
      { kind: 'drive', obj: M.m9.driveObj, route: GATE_ROAD, time: 45 },
      { kind: 'goto', at: { building: CIVIL }, label: M.m9.gotoLabel, obj: M.m9.gotoObj, time: 150 },
      { kind: 'read', title: M.m9.fileTitle, lines: M.m9.file, clue: 'c7' },
      { kind: 'talk', npc: 'pema', at: { building: CIVIL }, lines: M.m9.pema2 },
    ],
    reward: { coins: 180, xp: 180, card: M.m9.card },
  },
  // ------------------------------------------------------------------ 10 One Vehicle, Three Stories (crossover)
  {
    id: 'v3-one-vehicle', title: M.m10.title, clock: '10:30 PM', location: M.m10.location, sky: 'night', par: 540, brief: M.m10.brief,
    steps: [
      { kind: 'radio', from: 'asha', lines: M.m10.ashaStart },
      { kind: 'radio', from: 'mitra', lines: M.m10.mitra },
      { kind: 'kart', obj: M.m10.kartObj },
      { kind: 'drive', obj: M.m10.driveObj, route: RING_EAST, time: 55 },
      { kind: 'checkpoint' },
      // He turns back east when he sees Kalki, and runs for the workshops.
      { kind: 'chase', obj: M.m10.chaseObj, route: NORTH_TO_WORKSHOPS, time: 160, speed: 12, bike: true },
      { kind: 'radio', from: 'raju', lines: M.m10.rajuRadio },
      { kind: 'checkpoint' },
      { kind: 'stealth', obj: M.m10.stealthObj, at: { building: 'Car Wash Garage' }, label: M.m10.stealthLabel, model: 'toolbox', drones: 3, auto: true },
      { kind: 'hold', at: { building: 'Car Wash Garage' }, label: M.m10.pryLabel, obj: M.m10.pryObj, model: 'toolbox', seconds: 2.5, prompt: M.m10.pryPrompt },
      { kind: 'read', title: M.m10.crateTitle, lines: M.m10.crate, clue: 'c10' },
      { kind: 'radio', from: 'asha', lines: M.m10.ashaAlarm },
      { kind: 'checkpoint' },
      { kind: 'kart', obj: M.m10.kart2Obj },
      { kind: 'drive', obj: M.m10.escapeObj, route: RING_TO_GATE, time: 95, pursuer: true },
      { kind: 'talk', npc: 'bahadur', at: { xz: BY_GUARD_ROOM }, lines: M.m10.bahadur },
    ],
    reward: { coins: 250, xp: 250, unlock: 'boost', card: M.m10.card },
  },

  // ================================================================== DAY 3 · SYSTEM FAILURE (drizzle)
  // ------------------------------------------------------------------ 11 Dead Channel (Asha)
  {
    // Two bearings from two named points cross at the relay; the player finds where the signal is relayed from.
    id: 'v3-dead-channel', title: M.m11.title, clock: '6:30 PM', location: M.m11.location, sky: 'dusk', par: 450, brief: M.m11.brief,
    steps: [
      { kind: 'radio', from: 'asha', lines: M.m11.ashaStart },
      { kind: 'goto', at: { point: 'GNSS Receiver Test Station' }, label: M.m11.gotoLabel, obj: M.m11.gotoObj, time: 150 },
      {
        kind: 'puzzle', at: { point: 'GNSS Receiver Test Station' }, label: M.m11.bearing1Label, obj: M.m11.bearing1Obj, model: 'gnss',
        puzzle: { type: 'tuner', title: M.m11.bearing1Title, clue: M.m11.bearing1Clue },
      },
      { kind: 'radio', from: 'asha', lines: M.m11.ashaBearing },
      { kind: 'radio', from: 'pema', lines: M.m11.pemaBearing },
      { kind: 'goto', at: { point: 'BP Koirala Statue', dx: 3, dz: 3 }, label: M.m11.goto2Label, obj: M.m11.goto2Obj, time: 75 },
      {
        kind: 'puzzle', at: { point: 'BP Koirala Statue', dx: 3, dz: 3 }, label: M.m11.sweepLabel, obj: M.m11.sweepObj, model: 'gnss',
        puzzle: { type: 'gauge', title: M.m11.sweepTitle, clue: M.m11.sweepClue, hits: 2, speed: 0.9 },
      },
      { kind: 'radio', from: 'mitra', lines: M.m11.mitra },
      { kind: 'stealth', obj: M.m11.stealthObj, at: { point: 'WRC Information Board', dx: -3, dz: 3 }, label: M.m11.stealthLabel, model: 'relay', drones: 3, auto: true },
      {
        kind: 'puzzle', at: { point: 'WRC Information Board', dx: -3, dz: 3 }, label: M.m11.relayLabel, obj: M.m11.relayObj, model: 'relay',
        puzzle: { type: 'simon', title: M.m11.relayTitle, clue: M.m11.relayClue, length: 5 },
      },
      { kind: 'hold', at: { point: 'WRC Information Board', dx: -3, dz: 3 }, label: M.m11.pullLabel, obj: M.m11.pullObj, model: 'relay', seconds: 2.5, prompt: M.m11.pullPrompt },
      { kind: 'read', title: M.m11.logTitle, lines: M.m11.log },
      { kind: 'radio', from: 'asha', lines: M.m11.ashaEnd },
    ],
    reward: { coins: 200, xp: 200, card: M.m11.card },
  },
  // ------------------------------------------------------------------ 12 The Backup Doesn't Lie (Asha)
  {
    // In past the drones, open the backup against the clock (a drone is coming round to the door), out with the drive.
    id: 'v3-backup', title: M.m12.title, clock: '7:40 PM', location: M.m12.location, sky: 'dusk', par: 420, brief: M.m12.brief,
    steps: [
      { kind: 'talk', npc: 'asha', lines: M.m12.asha1 },
      { kind: 'stealth', obj: M.m12.stealthObj, at: { building: DOECE }, label: M.m12.stealthLabel, model: 'panel', drones: 3, auto: true },
      {
        kind: 'puzzle', at: { building: DOECE }, label: M.m12.slotLabel, obj: M.m12.slotObj, model: 'panel', time: 75,
        puzzle: { type: 'switches', title: M.m12.slotTitle, clue: M.m12.slotClue, bits: 5, target: 22, why: M.m12.slotWhy },
      },
      { kind: 'read', title: M.m12.diffTitle, lines: M.m12.diff, clue: 'c11' },
      { kind: 'read', title: M.m12.indexTitle, lines: M.m12.index },
      { kind: 'collect', obj: M.m12.collectObj, verb: 'Pull', time: 45, drones: 1, items: [{ label: M.m12.drive, model: 'usb', at: { building: DOECE, beside: 2 } }] },
      { kind: 'goto', at: { building: RIC }, label: M.m12.gotoLabel, obj: M.m12.gotoObj, time: 75 },
      { kind: 'talk', npc: 'asha', lines: M.m12.asha2 },
      { kind: 'radio', from: 'raju', lines: M.m12.rajuRadio },
    ],
    reward: { coins: 200, xp: 200, card: M.m12.card },
  },
  // ------------------------------------------------------------------ 13 Unbalanced Load (Jay)
  {
    // Fetch, fit, test on the road (Kalki shares Rakshak's hubs), and the test shows the swapped part.
    id: 'v3-unbalanced-load', title: M.m13.title, clock: '8:40 PM', location: M.m13.location, sky: 'night', par: 400, brief: M.m13.brief,
    kartAt: KART_HOME,
    steps: [
      { kind: 'talk', npc: 'raju', lines: M.m13.raju1 },
      {
        kind: 'collect', obj: M.m13.collectObj, verb: 'Take', time: 150, items: [
          { label: M.m13.hub, model: 'part', at: { building: 'Machining Workshop' } },
          { label: M.m13.weights, model: 'part', at: { building: MECH } },
        ],
      },
      {
        kind: 'puzzle', at: { building: AW2 }, label: M.m13.seatLabel, obj: M.m13.seatObj, model: 'part',
        puzzle: { type: 'gauge', title: M.m13.seatTitle, clue: M.m13.seatClue, hits: 3, speed: 1.1 },
      },
      { kind: 'hold', at: { building: AW2 }, label: M.m13.torqueLabel, obj: M.m13.torqueObj, model: 'part', seconds: 2, prompt: M.m13.torquePrompt },
      { kind: 'kart', obj: M.m13.kartObj },
      { kind: 'drive', obj: M.m13.driveObj, route: RING_EAST, time: 50 },
      { kind: 'radio', from: 'raju', lines: M.m13.rajuShake },
      { kind: 'goto', at: { building: AW2 }, label: M.m13.backLabel, obj: M.m13.backObj, time: 75 },
      { kind: 'read', title: M.m13.marksTitle, lines: M.m13.marks, clue: 'c9' },
      { kind: 'talk', npc: 'raju', lines: M.m13.raju2 },
    ],
    reward: { coins: 200, xp: 200, card: M.m13.card },
  },
  // ------------------------------------------------------------------ 14 Load-Bearing (Lucia)
  {
    // Temporary fest stall frames (not campus buildings) loosened into a lane. The rain hides the marks.
    id: 'v3-load-bearing', title: M.m14.title, clock: '9:40 PM', location: M.m14.location, sky: 'night', par: 380, brief: M.m14.brief,
    steps: [
      { kind: 'talk', npc: 'pema', at: { building: CIVIL }, lines: M.m14.pema1 },
      {
        kind: 'collect', obj: M.m14.collectObj, verb: 'Check', fade: 'rain', items: [
          { label: M.m14.pin, model: 'part', at: { area: 'WRC Ground', dx: 20, dz: 20 } },
          { label: M.m14.pin, model: 'part', at: { area: 'WRC Ground', dx: 6, dz: 34 } },
          { label: M.m14.pin, model: 'part', at: { area: 'WRC Basketball Court', dx: 6 } },
          { label: M.m14.flag, model: 'evidence', at: { area: 'Volleyball Court', dx: 8, dz: -6 } },
        ],
      },
      {
        kind: 'puzzle', at: { area: 'Volleyball Court', dx: 4, dz: -4 }, label: M.m14.levelLabel, obj: M.m14.levelObj, model: 'gnss',
        puzzle: { type: 'bubble', title: M.m14.levelTitle, clue: M.m14.levelClue, hold: 3 },
      },
      { kind: 'read', title: M.m14.bookTitle, lines: M.m14.book },
      { kind: 'hold', at: { area: 'WRC Basketball Court', dx: -4 }, label: M.m14.repinLabel, obj: M.m14.repinObj, model: 'part', seconds: 2, prompt: M.m14.repinPrompt },
      { kind: 'choose', npc: 'pema', question: M.m14.question, options: M.m14.options, answer: 1, why: M.m14.why },
      { kind: 'talk', npc: 'pema', lines: M.m14.pema2 },
      { kind: 'radio', from: 'bahadur', lines: M.m14.bahadurRadio },
    ],
    reward: { coins: 200, xp: 200, card: M.m14.card },
  },
  // ------------------------------------------------------------------ 15 Eyes on the Ring (crossover)
  {
    // Watch from the parapet, sneak up on the idling bike, tail it round the ring, then slip away on foot.
    id: 'v3-eyes-on-the-ring', title: M.m15.title, clock: '11:00 PM', location: M.m15.location, sky: 'night', par: 560, brief: M.m15.brief,
    steps: [
      { kind: 'radio', from: 'bahadur', lines: M.m15.bahadur1 },
      { kind: 'goto', at: { area: 'WRC Parapet' }, label: M.m15.gotoLabel, obj: M.m15.gotoObj, time: 120 },
      { kind: 'hold', at: { area: 'WRC Parapet', dx: 2 }, label: M.m15.watchLabel, obj: M.m15.watchObj, model: 'gnss', seconds: 4, prompt: M.m15.watchPrompt },
      { kind: 'radio', from: 'mitra', lines: M.m15.mitra },
      { kind: 'radio', from: 'pema', lines: M.m15.pema },
      { kind: 'stealth', obj: M.m15.stealthObj, at: { point: 'WRC Auditorium', outside: 'wall' }, label: M.m15.stealthLabel, model: 'relay', drones: 2, auto: true },
      { kind: 'checkpoint' },
      { kind: 'kart', obj: M.m15.kartObj },
      // He starts from the auditorium end of the ring and leaves by the hostel footpath, as the courier did.
      { kind: 'chase', obj: M.m15.chaseObj, route: RING_NORTH, time: 150, speed: 12, bike: true },
      { kind: 'radio', from: 'bahadur', lines: M.m15.bahadurRadio },
      { kind: 'checkpoint' },
      { kind: 'stealth', obj: M.m15.stealth2Obj, at: { building: 'Hostel Guard Room' }, label: M.m15.stealth2Label, model: 'relay', drones: 3, auto: true },
      { kind: 'talk', npc: 'bahadur', lines: M.m15.bahadur2 },
      { kind: 'radio', from: 'asha', lines: M.m15.ashaRadio },
      { kind: 'radio', from: 'raju', lines: M.m15.rajuRadio },
    ],
    reward: { coins: 250, xp: 250, card: M.m15.card },
  },

  // ================================================================== DAY 4 · THE ALTERED GROUND (storm)
  // ------------------------------------------------------------------ 16 Wrong Way In (Lucia)
  {
    // Tracks behind the parapet (the storm washes them out), the slope of the cut, then the route driven to its end.
    id: 'v3-wrong-way-in', title: M.m16.title, clock: '6:00 PM', location: M.m16.location, sky: 'dusk', par: 420, brief: M.m16.brief,
    steps: [
      { kind: 'talk', npc: 'pema', at: { area: 'WRC Parapet', dx: 4 }, lines: M.m16.pema1 },
      {
        kind: 'collect', obj: M.m16.collectObj, verb: 'Mark', fade: 'rain', items: [
          { label: M.m16.tracks, model: 'evidence', at: { area: 'WRC Parapet', dx: -8, dz: -4 } },
          { label: M.m16.tracks, model: 'evidence', at: { area: 'WRC Parapet', dx: 10, dz: 6 } },
          { label: M.m16.tracks, model: 'evidence', at: { area: 'WRC Ground', dx: 22, dz: -14 } },
        ],
      },
      {
        kind: 'puzzle', at: { area: 'WRC Parapet', dx: 2, dz: 4 }, label: M.m16.cutLabel, obj: M.m16.cutObj, model: 'gnss',
        puzzle: { type: 'bubble', title: M.m16.cutTitle, clue: M.m16.cutClue, hold: 3 },
      },
      { kind: 'talk', npc: 'pema', lines: M.m16.pemaCut },
      { kind: 'kart', obj: M.m16.kartObj },
      // The hostel end of the ring road, round to the workshops: the way a loaded trolley would go.
      { kind: 'drive', obj: M.m16.driveObj, route: NORTH_TO_WORKSHOPS, time: 90 },
      { kind: 'hold', at: { building: 'Store', beside: 6 }, label: M.m16.barrierLabel, obj: M.m16.barrierObj, model: 'panel', seconds: 2, prompt: M.m16.barrierPrompt },
      { kind: 'read', title: M.m16.noteTitle, lines: M.m16.note },
      { kind: 'radio', from: 'pema', lines: M.m16.pemaEnd },
      { kind: 'radio', from: 'raju', lines: M.m16.rajuRadio },
    ],
    reward: { coins: 200, xp: 200, card: M.m16.card },
  },
  // ------------------------------------------------------------------ 17 False Floor (Lucia)
  {
    // Inside the Store's hall, among its own shelves: three crates and a pallet, a false floor, the staging list;
    // then the boards back down, and out across the yard unseen.
    id: 'v3-false-floor', title: M.m17.title, clock: '7:10 PM', location: M.m17.location, sky: 'dusk', par: 380, brief: M.m17.brief,
    steps: [
      { kind: 'stealth', obj: M.m17.stealthObj, at: { building: 'Store', beside: -3.5 }, label: M.m17.stealthLabel, model: 'relay', drones: 2, auto: true },
      { kind: 'talk', npc: 'pema', at: { building: 'Store', beside: -3.5 }, lines: M.m17.pema1 },
      {
        // In the aisles between the Store's own rack runs. Items and devices sit 1.8 m further along than `beside`
        // (people do not), so these are aisles 3, 5 and 7.8 m across from the door's line.
        kind: 'collect', obj: M.m17.collectObj, verb: 'Search', items: [
          { label: M.m17.crate1, model: 'toolbox', at: { building: 'Store', inside: 4, beside: 1.2 } },
          { label: M.m17.crate2, model: 'toolbox', at: { building: 'Store', inside: 6.5, beside: 3.2 } },
          { label: M.m17.pallet, model: 'toolbox', at: { building: 'Store', inside: 8, beside: 6 } },
        ],
      },
      // The pallet in the back aisle: lift its boards, open the box under them.
      { kind: 'hold', at: { building: 'Store', inside: 8, beside: 6 }, label: M.m17.liftLabel, obj: M.m17.liftObj, model: 'panel', seconds: 2.5, prompt: M.m17.liftPrompt },
      {
        kind: 'puzzle', at: { building: 'Store', inside: 8, beside: 6 }, label: M.m17.latchLabel, obj: M.m17.latchObj, model: 'toolbox',
        puzzle: { type: 'keypad', title: M.m17.latchTitle, clue: M.m17.latchClue, code: '07', why: M.m17.latchWhy },
      },
      { kind: 'read', title: M.m17.listTitle, lines: M.m17.list, clue: 'c13' },
      { kind: 'talk', npc: 'pema', lines: M.m17.pema2 },
      // Back as they found it, and out before the drones come round again: nobody must know they were here.
      { kind: 'hold', at: { building: 'Store', inside: 8, beside: 6 }, label: M.m17.relayLabel, obj: M.m17.relayObj, model: 'panel', seconds: 2, prompt: M.m17.relayPrompt },
      { kind: 'stealth', obj: M.m17.exitObj, at: { area: 'SOKES park', dx: 8, dz: -6 }, label: M.m17.exitLabel, model: 'relay', drones: 3, auto: true },
      { kind: 'radio', from: 'asha', lines: M.m17.ashaRadio },
    ],
    reward: { coins: 220, xp: 220, card: M.m17.card },
  },
  // ------------------------------------------------------------------ 18 Signal Jam (Asha)
  {
    // Find the noise, reach the Power House, and cut the jammer's circuit while someone cuts through the door.
    id: 'v3-signal-jam', title: M.m18.title, clock: '8:20 PM', location: M.m18.location, sky: 'night', par: 430, brief: M.m18.brief,
    steps: [
      { kind: 'radio', from: 'asha', lines: M.m18.ashaStart },
      { kind: 'collect', obj: M.m18.collectObj, verb: 'Take', time: 150, items: [{ label: M.m18.antenna, model: 'part', at: { building: 'Electrical Lab' } }] },
      {
        kind: 'puzzle', at: { building: 'Electrical Lab' }, label: M.m18.findLabel, obj: M.m18.findObj, model: 'relay',
        puzzle: { type: 'tuner', title: M.m18.findTitle, clue: M.m18.findClue },
      },
      { kind: 'radio', from: 'mitra', lines: M.m18.mitra },
      { kind: 'stealth', obj: M.m18.stealthObj, at: { building: 'Power House' }, label: M.m18.stealthLabel, model: 'breaker', drones: 3, auto: true },
      { kind: 'checkpoint' },
      {
        // time + cutDoor: someone grinds through the Power House door while the player works.
        kind: 'puzzle', at: { building: 'Power House' }, label: M.m18.breakerLabel, obj: M.m18.breakerObj, model: 'breaker', time: 80, cutDoor: { building: 'Power House' },
        puzzle: { type: 'switches', title: M.m18.breakerTitle, clue: M.m18.breakerClue, bits: 5, target: 21, why: M.m18.breakerWhy },
      },
      { kind: 'hold', at: { building: 'Power House', beside: 4 }, label: M.m18.pullLabel, obj: M.m18.pullObj, model: 'relay', seconds: 2.5, prompt: M.m18.pullPrompt },
      { kind: 'read', title: M.m18.traceTitle, lines: M.m18.trace },
      { kind: 'radio', from: 'asha', lines: M.m18.ashaEnd },
    ],
    reward: { coins: 220, xp: 220, card: M.m18.card },
  },
  // ------------------------------------------------------------------ 19 The Decoy Run (Jay)
  {
    // Be seen on purpose: the pursuing drone is the point. The objective changes between the two drives.
    id: 'v3-decoy-run', title: M.m19.title, clock: '9:30 PM', location: M.m19.location, sky: 'night', par: 380, brief: M.m19.brief,
    kartAt: KART_HOME,
    steps: [
      { kind: 'talk', npc: 'raju', lines: M.m19.raju1 },
      { kind: 'kart', obj: M.m19.kartObj },
      {
        kind: 'collect', obj: M.m19.collectObj, verb: 'Grab', time: 100, items: [
          { label: M.m19.beacon, model: 'torch', at: { building: AW2, beside: 5 } },
          { label: M.m19.beacon, model: 'torch', at: { building: 'Car Wash Garage', beside: 4 } },
          { label: M.m19.beacon, model: 'torch', at: { building: 'Automobile Workshop I', beside: 4 } },
        ],
      },
      { kind: 'checkpoint' },
      { kind: 'drive', obj: M.m19.drive1Obj, route: RING_EAST, time: 60, pursuer: true },
      { kind: 'radio', from: 'asha', lines: M.m19.ashaSwitch },
      // RING_EAST ends where RING_NORTH begins: the new objective carries straight on.
      { kind: 'drive', obj: M.m19.drive2Obj, route: RING_NORTH, time: 55, pursuer: true },
      { kind: 'radio', from: 'pema', lines: M.m19.pemaRadio },
      { kind: 'talk', npc: 'bahadur', lines: M.m19.bahadur },
      { kind: 'radio', from: 'raju', lines: M.m19.rajuEnd },
    ],
    reward: { coins: 220, xp: 220, card: M.m19.card },
  },
  // ------------------------------------------------------------------ 20 The Map on the Table (crossover)
  {
    // The four at the RIC, the evidence board in accuse mode (the outsiders' column is the one to name), and Day 5's task.
    id: 'v3-map-on-the-table', title: M.m20.title, clock: '10:45 PM', location: M.m20.location, sky: 'night', par: 520, brief: M.m20.brief,
    steps: [
      { kind: 'radio', from: 'asha', lines: M.m20.ashaStart },
      { kind: 'kart', obj: M.m20.kartObj },
      {
        kind: 'collect', obj: M.m20.collectObj, verb: 'Pick up', time: 240, items: [
          { label: M.m20.bracket, model: 'part', at: { building: AW2, beside: 4 } },
          { label: M.m20.tag, model: 'evidence', at: { building: 'Hostel Guard Room', beside: 3 } },
          { label: M.m20.flags, model: 'evidence', at: { building: CIVIL, beside: 3 } },
        ],
      },
      { kind: 'goto', at: { building: RIC }, label: M.m20.gotoLabel, obj: M.m20.gotoObj, time: 150 },
      { kind: 'talk', npc: 'raju', at: { building: RIC, beside: 3 }, lines: M.m20.raju },
      { kind: 'talk', npc: 'pema', at: { building: RIC, beside: -3 }, lines: M.m20.pema },
      { kind: 'talk', npc: 'bahadur', at: { building: RIC, beside: 6 }, lines: M.m20.bahadur },
      { kind: 'accuse' },
      { kind: 'choose', npc: 'asha', question: M.m20.question, options: M.m20.options, answer: 0, why: M.m20.why },
      { kind: 'talk', npc: 'asha', lines: M.m20.asha },
      { kind: 'talk', npc: 'bahadur', lines: M.m20.bahadur2 },
      { kind: 'radio', from: 'mitra', lines: M.m20.mitra },
    ],
    reward: { coins: 300, xp: 300, card: M.m20.card },
  },

  // ================================================================== DAY 5 · THE NIGHT GUARD (clear)
  // ------------------------------------------------------------------ 21 Night Register (Mama)
  {
    // His own records: the gate desk, the camera, the Store yard and parking logs, then he spots the one man.
    id: 'v3-night-register', title: M.m21.title, clock: '7:00 PM', location: M.m21.location, sky: 'dusk', par: 420, brief: M.m21.brief,
    steps: [
      { kind: 'talk', npc: 'bahadur', lines: M.m21.bahadur1 },
      { kind: 'kart', obj: M.m21.kartObj },
      { kind: 'goto', at: { xz: BY_GUARD_ROOM }, label: M.m21.gateLabel, obj: M.m21.gateObj, time: 150 },
      { kind: 'hold', at: { xz: BY_GUARD_ROOM }, label: M.m21.camLabel, obj: M.m21.camObj, model: 'panel', seconds: 3, prompt: M.m21.camPrompt },
      { kind: 'read', title: M.m21.stillsTitle, lines: M.m21.stills },
      {
        kind: 'collect', obj: M.m21.collectObj, verb: 'Collect', time: 150, items: [
          { label: M.m21.storeLog, model: 'book', at: { building: 'Store', beside: 4 } },
          { label: M.m21.chits, model: 'book', at: { building: PARKING, beside: 3 } },
        ],
      },
      { kind: 'goto', at: { building: 'Hostel Guard Room' }, label: M.m21.backLabel, obj: M.m21.backObj, time: 150 },
      { kind: 'read', title: M.m21.pagesTitle, lines: M.m21.pages },
      { kind: 'choose', npc: 'bahadur', question: M.m21.question, options: M.m21.options, answer: 0, why: M.m21.why },
      { kind: 'read', title: M.m21.noteTitle, lines: M.m21.note, clue: 'c12' },
      { kind: 'talk', npc: 'bahadur', lines: M.m21.bahadur2 },
      { kind: 'radio', from: 'asha', lines: M.m21.ashaRadio },
    ],
    reward: { coins: 220, xp: 220, card: M.m21.card },
  },
  // ------------------------------------------------------------------ 22 The Second Key (Mama)
  {
    // Out of the main gate to the Guest House lane; Krishna Dai leads the way along the wall (a witness, nothing more).
    id: 'v3-second-key', title: M.m22.title, clock: '8:10 PM', location: M.m22.location, sky: 'night', par: 420, brief: M.m22.brief,
    steps: [
      { kind: 'radio', from: 'bahadur', lines: M.m22.bahadurRadio },
      { kind: 'goto', at: { building: 'WRC Guest House' }, label: M.m22.gotoLabel, obj: M.m22.gotoObj, time: 180 },
      { kind: 'talk', npc: 'krishna', at: { building: 'WRC Guest House', beside: -3 }, lines: M.m22.krishna1 },
      { kind: 'run', npc: 'krishna', to: { building: 'WRC Guest House', beside: 9 } },
      { kind: 'stealth', obj: M.m22.stealthObj, at: { building: 'WRC Guest House', beside: 9 }, label: M.m22.stealthLabel, model: 'relay', drones: 3, auto: true },
      {
        kind: 'collect', obj: M.m22.collectObj, verb: 'Pick up', items: [
          { label: M.m22.key, model: 'evidence', at: { building: 'WRC Guest House', beside: 10 } },
          { label: M.m22.slip, model: 'evidence', at: { building: 'WRC Guest House', beside: 12 } },
        ],
      },
      { kind: 'choose', npc: 'krishna', question: M.m22.question, options: M.m22.options, answer: 1, why: M.m22.why },
      { kind: 'talk', npc: 'krishna', lines: M.m22.krishna2 },
      { kind: 'radio', from: 'bahadur', lines: M.m22.bahadurEnd },
    ],
    reward: { coins: 220, xp: 220, card: M.m22.card },
  },
  // ------------------------------------------------------------------ 23 Crate on Wheels (Jay)
  {
    // Inside the Car Wash Garage (between its two parked bays), out past their drone, and Jay's bench work.
    id: 'v3-crate-on-wheels', title: M.m23.title, clock: '9:20 PM', location: M.m23.location, sky: 'night', par: 460, brief: M.m23.brief,
    steps: [
      { kind: 'talk', npc: 'raju', lines: M.m23.raju1 },
      { kind: 'stealth', obj: M.m23.stealthObj, at: { building: 'Car Wash Garage', beside: -3 }, label: M.m23.stealthLabel, model: 'relay', drones: 3, auto: true },
      { kind: 'checkpoint' },
      {
        kind: 'collect', obj: M.m23.collectObj, verb: 'Search', items: [
          { label: M.m23.crate, model: 'toolbox', at: { building: 'Car Wash Garage', inside: 4, beside: 3.7 } },
          { label: M.m23.module, model: 'module', at: { building: 'Car Wash Garage', inside: 7, beside: -0.8 } },
        ],
      },
      { kind: 'hold', at: { building: 'Car Wash Garage', inside: 7.5, beside: 3.7 }, label: M.m23.rigLabel, obj: M.m23.rigObj, model: 'relay', seconds: 2.5, prompt: M.m23.rigPrompt },
      { kind: 'radio', from: 'asha', lines: M.m23.ashaRadio },
      { kind: 'checkpoint' },
      { kind: 'kart', obj: M.m23.kartObj },
      { kind: 'drive', obj: M.m23.driveObj, route: RING_TO_GATE, time: 75, pursuer: true },
      { kind: 'talk', npc: 'raju', at: { xz: BY_GUARD_ROOM }, lines: M.m23.raju2 },
      { kind: 'read', title: M.m23.serialTitle, lines: M.m23.serial },
      {
        kind: 'puzzle', at: { xz: BY_GUARD_ROOM }, label: M.m23.pinsLabel, obj: M.m23.pinsObj, model: 'module',
        puzzle: { type: 'gauge', title: M.m23.pinsTitle, clue: M.m23.pinsClue, hits: 3, speed: 1.15 },
      },
      { kind: 'talk', npc: 'raju', lines: M.m23.raju3 },
    ],
    reward: { coins: 240, xp: 240, card: M.m23.card },
  },
  // ------------------------------------------------------------------ 24 Temporary Works (Lucia)
  {
    // The lane barriers on castors under their sandbags, the exit driven, the drilled gate-road footings.
    id: 'v3-temporary-works', title: M.m24.title, clock: '10:30 PM', location: M.m24.location, sky: 'night', par: 440, brief: M.m24.brief,
    steps: [
      { kind: 'talk', npc: 'pema', at: { area: 'WRC Ground', dx: 12, dz: -6 }, lines: M.m24.pema1 },
      {
        kind: 'collect', obj: M.m24.sandObj, verb: 'Lift', items: [
          { label: M.m24.sandbag, model: 'sandbag', at: { area: 'WRC Ground', dx: 18, dz: 14 } },
          { label: M.m24.sandbag, model: 'sandbag', at: { area: 'WRC Ground', dx: 24, dz: 26 } },
        ],
      },
      { kind: 'read', title: M.m24.underTitle, lines: M.m24.under },
      {
        kind: 'puzzle', at: { area: 'WRC Ground', dx: 20, dz: 20 }, label: M.m24.levelLabel, obj: M.m24.levelObj, model: 'gnss',
        puzzle: { type: 'bubble', title: M.m24.levelTitle, clue: M.m24.levelClue, hold: 3 },
      },
      { kind: 'kart', obj: M.m24.kartObj },
      { kind: 'drive', obj: M.m24.driveObj, route: GATE_ROAD, time: 65 },
      {
        kind: 'collect', obj: M.m24.footObj, verb: 'Check', time: 90, items: [
          { label: M.m24.footing, model: 'part', at: { point: 'IOE fountain', dx: 10, dz: -16 } },
          { label: M.m24.footing, model: 'part', at: { building: PARKING, beside: -6 } },
        ],
      },
      { kind: 'read', title: M.m24.footTitle, lines: M.m24.foot, clue: 'c14' },
      { kind: 'hold', at: { building: PARKING, beside: -4 }, label: M.m24.pinLabel, obj: M.m24.pinObj, model: 'part', seconds: 2, prompt: M.m24.pinPrompt },
      { kind: 'radio', from: 'pema', lines: M.m24.pemaRadio },
      { kind: 'radio', from: 'bahadur', lines: M.m24.bahadurRadio },
    ],
    reward: { coins: 240, xp: 240, card: M.m24.card },
  },
  // ------------------------------------------------------------------ 25 Familiar Faces (crossover)
  {
    // Outside the wall on foot: the KES supervisor along Lamachaur Marg. The eateries are only where the light is.
    id: 'v3-familiar-faces', title: M.m25.title, clock: '11:40 PM', location: M.m25.location, sky: 'night', par: 480, brief: M.m25.brief,
    steps: [
      { kind: 'radio', from: 'bahadur', lines: M.m25.bahadurRadio },
      { kind: 'stealth', obj: M.m25.stealthObj, at: { building: 'Thakali Restaurant' }, label: M.m25.stealthLabel, model: 'relay', drones: 2, auto: true },
      { kind: 'radio', from: 'mitra', lines: M.m25.mitra },
      // He walks on down the road; the paper he dropped is where he stood.
      { kind: 'run', npc: 'kedar', to: { xz: LAMACHAUR_SOUTH[2] } },
      { kind: 'collect', obj: M.m25.receiptObj, verb: 'Pick up', items: [{ label: M.m25.receipt, model: 'evidence', at: { xz: LAMACHAUR_SOUTH[1] } }] },
      { kind: 'stealth', obj: M.m25.stealth2Obj, at: { building: 'Shahi Khaja Ghar' }, label: M.m25.stealth2Label, model: 'relay', drones: 2, auto: true },
      { kind: 'hold', at: { building: 'Shahi Khaja Ghar', beside: 2 }, label: M.m25.recLabel, obj: M.m25.recObj, model: 'usb', seconds: 4, prompt: M.m25.recPrompt },
      { kind: 'read', title: M.m25.callTitle, lines: M.m25.call },
      { kind: 'read', title: M.m25.receiptTitle, lines: M.m25.receiptLines },
      { kind: 'radio', from: 'asha', lines: M.m25.ashaRadio },
      { kind: 'goto', at: { xz: BY_GUARD_ROOM }, label: M.m25.backLabel, obj: M.m25.backObj, time: 60 },
      { kind: 'talk', npc: 'bahadur', at: { xz: BY_GUARD_ROOM }, lines: M.m25.bahadur },
    ],
    reward: { coins: 260, xp: 260, card: M.m25.card },
  },

  // ================================================================== DAY 6 · THE HEIST PLAN (drizzle)
  // ------------------------------------------------------------------ 26 Counterbuild (Jay)
  {
    // The tune is granted at the checkpoint (the mission's own reward, early), so the test drive feels it.
    id: 'v3-counterbuild', title: M.m26.title, clock: '6:00 PM', location: M.m26.location, sky: 'dusk', par: 400, brief: M.m26.brief,
    kartAt: KART_HOME,
    steps: [
      { kind: 'talk', npc: 'raju', lines: M.m26.raju1 },
      {
        kind: 'collect', obj: M.m26.collectObj, verb: 'Take', time: 180, items: [
          { label: M.m26.pump, model: 'part', at: { building: 'Store', beside: 3 } },
          { label: M.m26.injectors, model: 'part', at: { building: 'Machining Workshop', beside: 2 } },
        ],
      },
      {
        kind: 'puzzle', at: { building: AW2 }, label: M.m26.seatLabel, obj: M.m26.seatObj, model: 'part',
        puzzle: { type: 'gauge', title: M.m26.seatTitle, clue: M.m26.seatClue, hits: 3, speed: 1.25 },
      },
      {
        kind: 'puzzle', at: { building: AW2 }, label: M.m26.tuneLabel, obj: M.m26.tuneObj, model: 'panel',
        puzzle: { type: 'tuner', title: M.m26.tuneTitle, clue: M.m26.tuneClue },
      },
      { kind: 'checkpoint', unlock: 'engine' },
      { kind: 'radio', from: 'raju', lines: M.m26.rajuTuned },
      { kind: 'kart', obj: M.m26.kartObj },
      { kind: 'drive', obj: M.m26.driveObj, route: TRIAL_ROUTE, time: 70 },
      { kind: 'radio', from: 'raju', lines: M.m26.rajuEnd },
    ],
    reward: { coins: 240, xp: 240, unlock: 'engine', card: M.m26.card },
  },
  // ------------------------------------------------------------------ 27 Clean Signal (Asha)
  {
    // A second lock on Rakshak, paired against the clock, kept powered with their drone in the yard.
    id: 'v3-clean-signal', title: M.m27.title, clock: '7:10 PM', location: M.m27.location, sky: 'dusk', par: 440, brief: M.m27.brief,
    steps: [
      { kind: 'talk', npc: 'asha', lines: M.m27.asha1 },
      { kind: 'collect', obj: M.m27.cableObj, verb: 'Take', time: 120, items: [{ label: M.m27.cable, model: 'part', at: { building: 'Electrical Lab' } }] },
      { kind: 'stealth', obj: M.m27.stealthObj, at: { building: DOECE }, label: M.m27.stealthLabel, model: 'panel', drones: 3, auto: true },
      {
        kind: 'puzzle', at: { building: DOECE }, label: M.m27.pairLabel, obj: M.m27.pairObj, model: 'panel', time: 70,
        puzzle: { type: 'simon', title: M.m27.pairTitle, clue: M.m27.pairClue, length: 6 },
      },
      {
        kind: 'collect', obj: M.m27.breakerObj, verb: 'Reset', time: 60, drones: 2, items: [
          { label: M.m27.breaker, model: 'breaker', at: { building: DOECE, beside: 5 } },
          { label: M.m27.breaker, model: 'breaker', at: { building: DOECE, beside: -5 } },
        ],
      },
      { kind: 'read', title: M.m27.logTitle, lines: M.m27.log },
      { kind: 'radio', from: 'asha', lines: M.m27.ashaEnd },
      { kind: 'radio', from: 'mitra', lines: M.m27.mitra },
    ],
    reward: { coins: 240, xp: 240, card: M.m27.card },
  },
  // ------------------------------------------------------------------ 28 Secure the Exit (Mama)
  {
    // Lawful and protective: a patrol, where the volunteers stand, radios at the posts; then their drone is on you.
    id: 'v3-secure-the-exit', title: M.m28.title, clock: '8:20 PM', location: M.m28.location, sky: 'night', par: 440, brief: M.m28.brief,
    steps: [
      { kind: 'talk', npc: 'bahadur', at: { xz: BY_GUARD_ROOM }, lines: M.m28.bahadur1 },
      { kind: 'kart', obj: M.m28.kartObj },
      { kind: 'drive', obj: M.m28.patrolObj, route: GATE_ROAD, time: 45 },
      { kind: 'choose', npc: 'bahadur', question: M.m28.question, options: M.m28.options, answer: 1, why: M.m28.why },
      {
        kind: 'collect', obj: M.m28.radiosObj, verb: 'Place', time: 200, items: [
          { label: M.m28.radio, model: 'torch', at: { building: 'Store', beside: 4 } },
          { label: M.m28.radio, model: 'torch', at: { building: PARKING, beside: 4 } },
          { label: M.m28.radio, model: 'torch', at: { building: 'Hostel Guard Room', beside: 3 } },
        ],
      },
      { kind: 'checkpoint' },
      { kind: 'radio', from: 'mitra', lines: M.m28.mitra },
      { kind: 'drive', obj: M.m28.escapeObj, route: NORTH_TO_WORKSHOPS, time: 85, pursuer: true },
      { kind: 'radio', from: 'bahadur', lines: M.m28.bahadurEnd },
    ],
    reward: { coins: 240, xp: 240, card: M.m28.card },
  },
  // ------------------------------------------------------------------ 29 False Alarm (crossover)
  {
    // A decoy tracker; the real loading point goes quiet; they see through it mid-mission; a choice; a getaway.
    id: 'v3-false-alarm', title: M.m29.title, clock: '9:30 PM', location: M.m29.location, sky: 'night', par: 600, brief: M.m29.brief,
    steps: [
      { kind: 'radio', from: 'asha', lines: M.m29.ashaStart },
      { kind: 'kart', obj: M.m29.kartObj },
      { kind: 'collect', obj: M.m29.trackerObj, verb: 'Switch on', time: 90, items: [{ label: M.m29.tracker, model: 'relay', at: { building: 'Car Wash Garage', beside: 3 } }] },
      { kind: 'radio', from: 'pema', lines: M.m29.pemaRadio },
      { kind: 'stealth', obj: M.m29.stealthObj, at: { area: 'Volleyball Court', dx: -12, dz: -8 }, label: M.m29.stealthLabel, model: 'panel', drones: 2, auto: true },
      { kind: 'hold', at: { area: 'Volleyball Court', dx: -12, dz: -8 }, label: M.m29.tarpLabel, obj: M.m29.tarpObj, model: 'panel', seconds: 2, prompt: M.m29.tarpPrompt },
      { kind: 'read', title: M.m29.tarpTitle, lines: M.m29.tarpLines },
      { kind: 'radio', from: 'raju', lines: M.m29.rajuRadio },
      { kind: 'checkpoint' },
      // The rider races back to the workshops to warn the others; he gets away, as always.
      { kind: 'chase', obj: M.m29.chaseObj, route: NORTH_TO_WORKSHOPS, time: 160, speed: 12, bike: true },
      { kind: 'radio', from: 'asha', lines: M.m29.ashaRadio },
      { kind: 'choose', npc: 'raju', question: M.m29.question, options: M.m29.options, answer: 1, why: M.m29.why },
      { kind: 'drive', obj: M.m29.escapeObj, route: RING_TO_INSIDE_GATE, time: 80, pursuer: true },
      { kind: 'talk', npc: 'bahadur', at: { xz: BY_GUARD_ROOM }, lines: M.m29.bahadur },
    ],
    reward: { coins: 300, xp: 300, card: M.m29.card },
  },
  // ------------------------------------------------------------------ 30 Breakout (crossover)
  {
    // Lucia hides in the Civil Lab. Mama draws the rigger off, Asha's circuits kill the floods, Jay holds the door.
    id: 'v3-breakout', title: M.m30.title, clock: '10:45 PM', location: M.m30.location, sky: 'night', par: 600, brief: M.m30.brief,
    steps: [
      { kind: 'radio', from: 'pema', lines: M.m30.pemaStart },
      { kind: 'radio', from: 'asha', lines: M.m30.ashaLights },
      { kind: 'goto', at: { building: 'Civil Lab', beside: -8 }, label: M.m30.gotoLabel, obj: M.m30.gotoObj, time: 90 },
      { kind: 'radio', from: 'bahadur', lines: M.m30.bahadurLure },
      { kind: 'run', npc: 'dipak', to: { point: 'GNSS Receiver Test Station' } },
      { kind: 'stealth', obj: M.m30.stealthObj, at: { building: 'Civil Lab', beside: -2 }, label: M.m30.stealthLabel, model: 'relay', drones: 2, auto: true },
      // Behind the benches, in the hall's aisle (a scan of the built lab).
      { kind: 'talk', npc: 'pema', at: { building: 'Civil Lab', inside: 6, beside: -4 }, lines: M.m30.pema1 },
      {
        kind: 'puzzle', at: { building: 'Civil Lab', inside: 2, beside: -1.8 }, label: M.m30.lightsLabel, obj: M.m30.lightsObj, model: 'breaker',
        puzzle: { type: 'switches', title: M.m30.lightsTitle, clue: M.m30.lightsClue, bits: 4, target: 6, why: M.m30.lightsWhy },
      },
      { kind: 'run', npc: 'pema', to: { building: 'Civil Lab', beside: -8 } },
      { kind: 'checkpoint' },
      { kind: 'radio', from: 'raju', lines: M.m30.rajuRadio },
      { kind: 'kart', obj: M.m30.kartObj },
      { kind: 'drive', obj: M.m30.driveObj, route: ESCAPE, time: 80, pursuer: true },
      { kind: 'talk', npc: 'pema', at: { building: AW2, beside: 3 }, lines: M.m30.pema2 },
      { kind: 'read', title: M.m30.recTitle, lines: M.m30.rec },
      { kind: 'radio', from: 'asha', lines: M.m30.ashaEnd },
      { kind: 'radio', from: 'bahadur', lines: M.m30.bahadurEnd },
    ],
    reward: { coins: 320, xp: 320, card: M.m30.card },
  },

  // ================================================================== DAY 7 · TECH FEST (clear, sunrise)
  // ------------------------------------------------------------------ 31 Doors Open (crossover)
  {
    // The fest opens (C7: the gate, the crowd, Rakshak on its stand). Light the lane, then the first thing out of
    // place: the radio and MITRA notice it before the objective names it.
    id: 'v3-doors-open', title: M.m31.title, clock: '5:50 AM', location: M.m31.location, sky: 'predawn', par: 420, brief: M.m31.brief,
    steps: [
      { kind: 'cutscene', id: 'C7' },
      { kind: 'talk', npc: 'pema', at: { area: 'WRC Ground', dx: 14, dz: 4 }, lines: M.m31.pema1 },
      {
        kind: 'collect', obj: M.m31.lightsObj, verb: 'Switch on', time: 120, items: [
          { label: M.m31.light, model: 'torch', at: { area: 'WRC Ground', dx: 18, dz: 14 } },
          { label: M.m31.light, model: 'torch', at: { area: 'WRC Ground', dx: 24, dz: 26 } },
        ],
      },
      { kind: 'radio', from: 'bahadur', lines: M.m31.bahadurRadio },
      { kind: 'radio', from: 'mitra', lines: M.m31.mitraRadio },
      { kind: 'stealth', obj: M.m31.stealthObj, at: { point: 'WRC Auditorium', outside: 'wall', beside: 4 }, label: M.m31.stealthLabel, model: 'relay', drones: 2, auto: true },
      {
        kind: 'collect', obj: M.m31.smokeObj, verb: 'Pull', time: 90, items: [
          { label: M.m31.smoke, model: 'cube', at: { point: 'WRC Auditorium', outside: 'wall', beside: 6 } },
          { label: M.m31.smoke, model: 'cube', at: { point: 'WRC Auditorium', outside: 'wall', beside: 10 } },
        ],
      },
      {
        kind: 'puzzle', at: { point: 'WRC Auditorium', outside: 'wall', beside: 2 }, label: M.m31.timerLabel, obj: M.m31.timerObj, model: 'panel', time: 60,
        puzzle: { type: 'simon', title: M.m31.timerTitle, clue: M.m31.timerClue, length: 6 },
      },
      { kind: 'radio', from: 'asha', lines: M.m31.ashaEnd },
    ],
    reward: { coins: 300, xp: 300, card: M.m31.card },
  },
  // ------------------------------------------------------------------ 32 Lights Out (Asha)
  {
    // The campus blackout (the town keeps its lights): the mains, then the fest PA. The lights stay on after C6.
    id: 'v3-lights-out', title: M.m32.title, clock: '6:15 AM', location: M.m32.location, sky: 'predawn', par: 420, brief: M.m32.brief,
    steps: [
      { kind: 'cutscene', id: 'C8' },
      { kind: 'radio', from: 'asha', lines: M.m32.ashaStart },
      { kind: 'checkpoint' },
      { kind: 'collect', obj: M.m32.fuseObj, verb: 'Take', time: 120, items: [{ label: M.m32.fuse, model: 'part', at: { building: 'Electrical Lab' } }] },
      { kind: 'stealth', obj: M.m32.stealthObj, at: { building: 'Power House' }, label: M.m32.stealthLabel, model: 'breaker', drones: 3, auto: true },
      {
        kind: 'puzzle', at: { building: 'Power House' }, label: M.m32.codeLabel, obj: M.m32.codeObj, model: 'panel', time: 75,
        puzzle: { type: 'debug', title: M.m32.codeTitle, clue: M.m32.codeClue, lines: M.m32.codeLines, bug: 2, why: M.m32.codeWhy },
      },
      { kind: 'hold', at: { building: 'Power House', beside: 4 }, label: M.m32.breakerLabel, obj: M.m32.breakerObj, model: 'breaker', seconds: 2, prompt: M.m32.breakerPrompt },
      { kind: 'cutscene', id: 'C6' },
      {
        kind: 'puzzle', at: { building: 'Power House', beside: 4 }, label: M.m32.paLabel, obj: M.m32.paObj, model: 'relay',
        puzzle: { type: 'tuner', title: M.m32.paTitle, clue: M.m32.paClue },
      },
      { kind: 'radio', from: 'mitra', lines: M.m32.mitra },
      { kind: 'radio', from: 'asha', lines: M.m32.ashaEnd },
    ],
    reward: { coins: 300, xp: 300, card: M.m32.card },
  },
  // ------------------------------------------------------------------ 33 Hold the Ground (Lucia)
  {
    // Ballast the lane barriers again, stop the rigger rolling the last one, and walk the visitors clear.
    id: 'v3-hold-the-ground', title: M.m33.title, clock: '6:35 AM', location: M.m33.location, sky: 'dawn', par: 420, brief: M.m33.brief,
    steps: [
      { kind: 'run', npc: 'dipak', to: { area: 'WRC Ground', dx: 28, dz: 32 } },
      { kind: 'talk', npc: 'pema', at: { area: 'WRC Ground', dx: 14, dz: 4 }, lines: M.m33.pema1 },
      {
        kind: 'collect', obj: M.m33.sandObj, verb: 'Set', time: 120, items: [
          { label: M.m33.sandbag, model: 'sandbag', at: { area: 'WRC Ground', dx: 18, dz: 14 } },
          { label: M.m33.sandbag, model: 'sandbag', at: { area: 'WRC Ground', dx: 22, dz: 22 } },
          { label: M.m33.sandbag, model: 'sandbag', at: { area: 'WRC Ground', dx: 24, dz: 27 } },
        ],
      },
      { kind: 'run', npc: 'pema', to: { area: 'WRC Ground', dx: 4, dz: 20 } },
      { kind: 'stealth', obj: M.m33.stealthObj, at: { area: 'WRC Ground', dx: 28, dz: 32 }, label: M.m33.stealthLabel, model: 'relay', drones: 2, auto: true },
      { kind: 'hold', at: { area: 'WRC Ground', dx: 30, dz: 34 }, label: M.m33.pinLabel, obj: M.m33.pinObj, model: 'part', seconds: 2, prompt: M.m33.pinPrompt },
      // He gives up on the barrier and runs.
      { kind: 'run', npc: 'dipak', to: { point: 'GNSS Receiver Test Station' } },
      { kind: 'choose', npc: 'pema', question: M.m33.question, options: M.m33.options, answer: 1, why: M.m33.why },
      { kind: 'goto', at: { point: 'WRC First Aid' }, label: M.m33.firstAidLabel, obj: M.m33.firstAidObj, time: 90 },
      { kind: 'radio', from: 'raju', lines: M.m33.rajuRadio },
    ],
    reward: { coins: 300, xp: 300, card: M.m33.card },
  },
  // ------------------------------------------------------------------ 34 Convoy Intercept (Jay)
  {
    // The lead bike is a decoy (it gets away and throws its crate); then Rakshak itself, which must be caught.
    id: 'v3-convoy-intercept', title: M.m34.title, clock: '6:50 AM', location: M.m34.location, sky: 'dawn', par: 480, brief: M.m34.brief,
    steps: [
      { kind: 'radio', from: 'raju', lines: M.m34.rajuRadio },
      { kind: 'kart', obj: M.m34.kartObj },
      { kind: 'chase', obj: M.m34.chaseObj, route: NORTH_TO_WORKSHOPS, time: 160, speed: 12.5, bike: true },
      { kind: 'radio', from: 'pema', lines: M.m34.pemaRadio },
      { kind: 'collect', obj: M.m34.crateObj, verb: 'Grab', items: [{ label: M.m34.crate, model: 'toolbox', at: { xz: NORTH_TO_WORKSHOPS[NORTH_TO_WORKSHOPS.length - 1] } }] },
      { kind: 'checkpoint' },
      { kind: 'radio', from: 'asha', lines: M.m34.ashaRadio },
      // Rakshak on the cloned key, out of the workshops and up the ring road: caught before the fountain junction.
      { kind: 'chase', obj: M.m34.roverObj, route: WORKSHOPS_TO_GATE_CORNER, time: 90, speed: 10.5, target: 'rover', catch: true },
      { kind: 'radio', from: 'asha', lines: M.m34.ashaGot },
      { kind: 'radio', from: 'raju', lines: M.m34.rajuEnd },
    ],
    reward: { coins: 360, xp: 360, card: M.m34.card },
  },
  // ------------------------------------------------------------------ 35 Last Call (Mama)
  {
    // The rider, caught at Lucia's barriers; then the main gate, shut slowly by Mama on the man who signs
    // as Kedar, with Asha's camera on him. Nobody is hurt: the police take over off-screen.
    id: 'v3-last-call', title: M.m35.title, clock: '7:10 AM', location: M.m35.location, sky: 'dawn', par: 480, brief: M.m35.brief,
    steps: [
      { kind: 'run', npc: 'kedar', to: { point: 'IOE fountain', dx: 14, dz: -22 } },
      { kind: 'radio', from: 'bahadur', lines: M.m35.bahadurRadio },
      { kind: 'radio', from: 'pema', lines: M.m35.pemaRadio },
      { kind: 'kart', obj: M.m35.kartObj },
      { kind: 'chase', obj: M.m35.chaseObj, route: RING_NORTH, time: 120, speed: 12, bike: true, catch: true },
      { kind: 'radio', from: 'raju', lines: M.m35.rajuRadio },
      { kind: 'checkpoint' },
      { kind: 'goto', at: { xz: BY_GUARD_ROOM }, label: M.m35.gateLabel, obj: M.m35.gateObj, time: 150 },
      { kind: 'talk', npc: 'bahadur', at: { xz: BY_GUARD_ROOM }, lines: M.m35.bahadur1 },
      { kind: 'hold', at: { xz: BY_GUARD_ROOM }, label: M.m35.camLabel, obj: M.m35.camObj, model: 'panel', seconds: 3, prompt: M.m35.camPrompt },
      { kind: 'run', npc: 'kedar', to: { xz: INSIDE_GATE } },
      { kind: 'cutscene', id: 'C9' },
      { kind: 'collect', obj: M.m35.caseObj, verb: 'Take', items: [{ label: M.m35.case, model: 'toolbox', at: { xz: INSIDE_GATE } }] },
      { kind: 'read', title: M.m35.walletTitle, lines: M.m35.wallet },
      { kind: 'talk', npc: 'bahadur', lines: M.m35.bahadur2 },
    ],
    reward: { coins: 400, xp: 400, card: M.m35.card },
  },

  // ================================================================== ENDING
  {
    // Sunrise over the fest (C10), the four of them, then the credits (C5). Not counted in MISSION_COUNT.
    id: 'v3-showtime', title: M.ending.title, clock: '7:30 AM', location: M.ending.location, sky: 'dawn', par: 300, brief: M.ending.brief,
    steps: [
      { kind: 'cutscene', id: 'C10' },
      { kind: 'talk', npc: 'raju', at: { area: 'WRC Ground', dx: 12, dz: -5 }, lines: M.ending.raju },
      { kind: 'talk', npc: 'asha', at: { area: 'WRC Ground', dx: 6, dz: -2 }, lines: M.ending.asha },
      { kind: 'talk', npc: 'pema', at: { area: 'WRC Ground', dx: 16, dz: 2 }, lines: M.ending.pema },
      { kind: 'talk', npc: 'bahadur', lines: M.ending.bahadur },
      { kind: 'cutscene', id: 'C5' },
    ],
    reward: { coins: 500, xp: 500, unlock: 'hero', card: M.ending.card },
  },
];

/** The 35 missions; the ending entry after them is not counted (like story 2's epilogue). */
export const MISSION_COUNT = MISSIONS.length - 1;

/** The mission whose cutscene brings the lights back for the rest of it (story.ts POWER_HOLD_MISSION). */
export const POWER_HOLD_MISSION = 'v3-lights-out';

/** Weather by mission id, from its day (chapters.ts DAY_WEATHER): days 3 and 4 are wet. Clear is the default. */
export const WEATHER: Record<string, 'clear' | 'drizzle' | 'storm'> = Object.fromEntries(
  MISSIONS.map((m) => [m.id, DAY_WEATHER[(chapterOf(m.id)?.day ?? 1) - 1]] as const).filter(([, w]) => w !== 'clear'),
);

/**
 * Campus power once `story` missions are finished: out from the end of mission 31 until mission 32 is finished
 * (the 6:15 blackout; the town beyond the wall keeps its own power). Lit on every other day and in replays.
 */
export function powerLevel(story: number): number {
  return story === 31 ? 0 : 1;
}
