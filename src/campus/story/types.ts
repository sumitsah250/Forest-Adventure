// Types for the Campus Quest story data (both versions). Types only: nothing here runs.
//
// A mission is a list of steps. Step kinds the runner (missions.ts) plays today:
//   talk     walk to a person and talk (E)               radio    someone speaks over the radio
//   goto     reach a place (optionally timed)            collect  pick up items (on foot with E, or drive through them in Kalki)
//   quiz     answer questions (wrong answers cost hearts) puzzle   a hands-on minigame at a device
//   drive    Kalki through checkpoint rings, timed        chase    catch a fleeing target (Kalki)
//   stealth  reach a target past searchlight drones       choose   pick one answer
//   kart     get into Kalki                               riddle   work out a place from a riddle
//   read     a document shown as a card                   cutscene a scripted camera scene (cutscene.ts)
//   race     the WRC Go-Kart Grand Prix (race.ts): get to the start line, race, any finish counts
//   stub     a named piece of V2 that is not built yet: the runner logs it and moves on

import type { Outfit } from '../../character/humanoid.ts';
import type { Gesture } from '../../character/person.ts';
import type { Pool } from '../questions.ts';
import type { Pt } from '../geo.ts';

/**
 * A place, always by a name that exists in the map data (campusData.json).
 *   building  stands at that building's door. `beside` shifts along the wall (metres). `inside`: that
 *             many metres in through the main doorway instead (walk-in halls only: a store, workshop,
 *             garage, lab, power house or library), for a search inside the room.
 *   point     a mapped point, plus an optional offset. A point inside a building goes to that
 *             building's door, or with `outside: 'wall'` to just outside the wall nearest the point
 *             (several mapped points share one building, and would otherwise share one door).
 *   area      the middle of a mapped area, plus an optional offset (to spread items over a big field).
 *   xz        raw map coordinates. Only for values that already exist in the game.
 *   room      (with building) a story room inside that building (interiors/sets.ts, the story's ROOMS): `room` is
 *             the generated room's name, `floor` its storey (0 by default), `mark` a named spot in it (the room's
 *             middle without one). Only rooms the story furnishes have marks. `near` [x, z] picks between rooms of
 *             the same names (several unnamed hostels are each "Boys Hostel" with a "Common Room").
 */
export type Where =
  | { building: string; poi?: string; label?: string; beside?: number; inside?: number; room?: string; floor?: number; mark?: string; near?: [number, number] }
  | { point: string; dx?: number; dz?: number; outside?: 'door' | 'wall'; beside?: number }
  | { area: string; dx?: number; dz?: number }
  | { xz: Pt };

export type ItemModel = 'book' | 'cube' | 'breaker' | 'usb' | 'toolbox' | 'gnss' | 'torch' | 'sandbag' | 'evidence' | 'module' | 'part' | 'panel' | 'relay' | 'fuse';

export type ClueId = 'c1' | 'c2' | 'c3' | 'c4' | 'c5' | 'c6' | 'c7' | 'c8' | 'c9' | 'c10' | 'c11' | 'c12' | 'c13' | 'c14';
/** The spec's C1-C10, plus short scripted moments (M1_GATE: the gate slam at the end of mission 1). */
export type CutsceneId = 'C1' | 'C2' | 'C3' | 'C4' | 'C5' | 'C6' | 'C7' | 'C8' | 'C9' | 'C10' | 'M1_GATE';

/**
 * Pieces of V2 that are not built yet. Each name is searchable in the code and says which
 * phase builds it. A `stub` step with one of these is skipped by the runner with a log line.
 */
export type TodoId = `TODO_${string}`;

export interface ItemDef {
  label: string;
  model: ItemModel;
  at: Where;
  /** Picking this up finds a clue (a gold card). Clue objects sparkle within 6 m. */
  clue?: ClueId;
}

export type PuzzleDef =
  | { type: 'switches'; title: string; clue: string; bits: number; target: number; why: string }
  | { type: 'keypad'; title: string; clue: string; code: string; why: string }
  | { type: 'gauge'; title: string; clue: string; hits: number; speed: number }
  | { type: 'tuner'; title: string; clue: string }
  | { type: 'debug'; title: string; clue: string; lines: string[]; bug: number; why: string }
  | { type: 'simon'; title: string; clue: string; length: number }
  /** Centre a bubble and hold it there for `hold` seconds (the Bubble Level mini-game). */
  | { type: 'bubble'; title: string; clue: string; hold: number };

export type Step =
  /**
   * clue: talking finds it (gold). lookCloser: a clue the player can find by tapping the person
   * during the conversation (or pressing F); never mentioned by anyone.
   */
  | { kind: 'talk'; npc: string; lines: string[]; at?: Where; obj?: string; clue?: ClueId; lookCloser?: ClueId }
  /**
   * clue: hearing it finds it (gold). pin: line `line` goes into the radio log marked with a clue,
   * found (gold) only if the player pins that line to the evidence board.
   */
  | { kind: 'radio'; from: string; lines: string[]; clue?: ClueId; pin?: { clue: ClueId; line: number } }
  | { kind: 'goto'; at: Where; label: string; obj: string; time?: number }
  /**
   * drones: searchlight drones sweep around the items. fade: the items fade away over 90 s as the
   * rain grows; a faded clue is missed (Asha gives it as silver at the end).
   */
  | { kind: 'collect'; obj: string; verb: string; items: ItemDef[]; time?: number; drones?: number; fade?: 'rain' }
  | { kind: 'quiz'; npc: string; title: string; pool: Pool | 'final'; need: number; timer?: number; at?: Where; obj?: string }
  /**
   * A riddle about a real place on campus. No marker: work it out and go there. A hint
   * after a while, the beacon after longer; solving it before the hints pays a bonus.
   */
  | { kind: 'riddle'; from: string; title: string; riddle: string; answer: Where; label: string; model: ItemModel; hints: [string, string]; time?: number }
  /**
   * time: a countdown that keeps running while the puzzle is open (M3: a drone cutting through
   * the door). At zero the player loses a heart and the step starts again.
   */
  | { kind: 'puzzle'; at: Where; label: string; obj: string; model: ItemModel; puzzle: PuzzleDef; time?: number; cutDoor?: Where }
  /** pursuer: a MITRA drone hunts Kalki; let it sit on you and you lose a heart. */
  | { kind: 'drive'; obj: string; route: Pt[]; time: number; pursuer?: boolean }
  /**
   * bike: the target is Sumit's motorbike (mission 10). It is never caught: it stays at most 60 m
   * ahead, and the step ends when it reaches the end of the route (the main gate, then C9).
   * The main gate opens when a bike chase starts.
   * target 'rover': the target is story 3's Rakshak-1 (main's rover) instead of the bike.
   * catch: the bike or rover can be stopped (story 3's crew, never story 2's Sumit): Kalki within 4.2 m stops it
   * and ends the step; reaching the end of the route means it got away (a heart, and the step again).
   */
  | { kind: 'chase'; obj: string; route: Pt[]; time: number; speed: number; bike?: boolean; target?: 'rover'; catch?: boolean }
  /** auto: reaching the target completes it (no pick-up). */
  | { kind: 'stealth'; obj: string; at: Where; label: string; model: ItemModel; drones: number; auto?: boolean }
  | { kind: 'choose'; npc: string; question: string; options: string[]; answer: number; why: string }
  | { kind: 'kart'; obj: string }
  /** A document (register, log, note) shown as a card. */
  | { kind: 'read'; title: string; lines: string[]; clue?: ClueId }
  | { kind: 'cutscene'; id: CutsceneId }
  /** The evidence board opens (read-only until mission 9). */
  | { kind: 'board' }
  /**
   * Mission 9: the evidence board in accuse mode (ACCUSATION in clues.ts). A wrong suspect costs
   * 15 minutes and lights up the cards that clear them; the right one plays C7 on the board.
   */
  | { kind: 'accuse' }
  /**
   * A choice with no wrong answer: the player picks an option, it is saved under `key`, and
   * `from` says the matching lines on the radio.
   */
  | { kind: 'decide'; key: 'mitraMemory'; from: string; question: string; options: string[]; values: string[]; lines: string[][] }
  /**
   * A failure after this point restarts the mission here, not at the start (decision 15). unlock: the
   * mission's own reward unlock, granted here instead of at the end, so the rest of the mission is played
   * with it (story 3: Jay's engine tune before a test drive).
   */
  | { kind: 'checkpoint'; unlock?: string }
  /** A character runs to a place along a scripted path (and stays there). */
  | { kind: 'run'; npc: string; to: Where; clue?: ClueId }
  /** Hold E (or the use button) at a device for `seconds`. */
  | { kind: 'hold'; at: Where; label: string; obj: string; model: ItemModel; seconds: number; prompt: string }
  /**
   * The go-kart race: the start line on the main road (by the fountain) is the marker; reaching it starts the race
   * (race.ts). Any finish completes the step (the place only changes the coins); quitting starts it again.
   */
  | { kind: 'race'; obj: string }
  /**
   * A story scene (campus/scenes.ts plays it; the data is the story's SCENES): with `start: 'enter'` the objective
   * and the marker lead to its room (or place) and it plays as the player walks in; with 'now' it plays at once.
   */
  | { kind: 'scene'; id: string }
  /** The mission's title card, its line and the first objective, after its briefing (story 2's missions). */
  | { kind: 'title' }
  | { kind: 'stub'; todo: TodoId; note: string; clue?: ClueId };

export type Sky = 'dusk' | 'night' | 'predawn' | 'dawn';

export interface MissionDef {
  id: string;
  title: string;
  /** Story clock shown in the HUD. */
  clock: string;
  /** Place for the location card at mission start ("7:50 PM, CAFETERIA"). */
  location?: string;
  sky: Sky;
  /** One line for the mission banner and the missions menu. */
  brief: string;
  /** Seconds of play for the time star. */
  par: number;
  /** Where Kalki waits when this mission starts from its first step (if not already driven there). */
  kartAt?: { x: number; z: number; heading: number };
  steps: Step[];
  /** unlock: one flag. unlocks: several (both are applied). */
  reward: { coins: number; xp: number; unlock?: string; unlocks?: string[]; card: string };
}

export interface NpcDef {
  /** Props worn over the outfit: a visitor's lanyard with a red pen drive, a hood. */
  extras?: ('lanyard' | 'hood')[];
  id: string;
  name: string;
  role: string;
  outfit: Outfit;
  at: Where;
  /**
   * Only in these missions (ids). Anywhere else, and in free roam, the person is not in the world at all.
   * Their `at` is where they stand in those missions (story 3: the supplier crew).
   */
  missions?: string[];
}

// ------------------------------------------------------------------ cast and clues (stories 2 and 3)

/** Who a clue points at: story 2's three suspects; story 3's three students and the outside crew. */
export type Suspect = 'raju' | 'asha' | 'sumit' | 'pema' | 'crew';

export interface CastDef {
  /** Full name and the short form used on the radio. */
  name: string;
  short: string;
  role: string;
  /** A real member of staff: short, kind helper lines only; never a suspect or the target of a joke. */
  realStaff?: boolean;
  /** The one mission a real member of staff appears in ('ending' for the Campus Chief). */
  mission?: string;
  suspect?: boolean;
  /** One line on how the character talks, for whoever edits their lines. */
  voice: string;
}

export interface ClueDef {
  id: ClueId;
  /** Mission id where it is found, or null for a mini-game clue. */
  mission: string | null;
  minigame?: string;
  /** Card title and text for the evidence board. */
  title: string;
  text: string;
  pointsTo: Suspect | 'hoodie';
  /** evidence: against the culprit. false-lead: looks bad for someone innocent. clears: proves someone innocent. */
  role: 'evidence' | 'false-lead' | 'clears';
  /** Who a `clears` clue clears. */
  clears?: Suspect;
}

// ------------------------------------------------------------------ cutscenes (played by cutscene.ts)

/** Metres. For a place: [east, up, south]. For an entity with `local`: [to its right, up, ahead of it]. */
export type Vec3 = [number, number, number];

/** Things a camera can be placed around or pointed at. `npc:<id>` is a character from the cast. */
export type EntityRef = 'player' | 'kart' | 'gate' | 'bike' | 'rover' | `npc:${string}`;

/**
 * A point in the world for the camera, always relative to something that already exists:
 *   where   a named place from the map (same names as mission steps), plus an offset
 *   entity  the player, Kalki, the main gate or a character, plus an offset
 * With `local: true` the offset turns with the thing: [to its right, up, ahead of it]. For a
 * building, "ahead" is out from its door, so [0, 6, 20] is 20 m in front of the door, 6 m up.
 * No raw map coordinates: offsets are camera framing, in metres.
 */
export type Anchor =
  | { where: Where; off?: Vec3; local?: boolean }
  | { entity: EntityRef; off?: Vec3; local?: boolean };

export type Ease = 'linear' | 'in' | 'out' | 'inOut';

/** Something that happens at a moment in a shot. All times are seconds from the start of the shot. */
export interface CutEvent {
  at: number;
  /** A scripted event by name; the list is in main.ts (cutEvents). */
  do: string;
  value?: number;
  /** Seconds the change takes (for events that fade something). */
  over?: number;
  arg?: string;
  /** Where it happens, for events that need a place. */
  place?: Anchor;
}

export interface ShotDef {
  /** Length in seconds. */
  dur: number;
  /** The camera's path: 3 to 5 points, joined by a smooth curve. Entity points are fixed when the shot starts. */
  path: Anchor[];
  /** What the camera looks at. One target (an entity target is followed as it moves), or [from, to] to pan between two. */
  look: Anchor | [Anchor, Anchor];
  /** How the camera moves along the path. Default 'inOut'. */
  ease?: Ease;
  /** Field of view in degrees, or [from, to] to zoom. Default: the player's setting. */
  fov?: number | [number, number];
  /** Game speed during the shot: 1 normal, 0.3 slow motion. The shot's own length stays in real seconds. */
  timeScale?: number;
  /** A big title card over the shot. */
  card?: { kicker: string; title: string; sub: string };
  /** Subtitle cards: who speaks (a cast id), the text (two short sentences at most) and how long it stays. */
  subtitles?: { at: number; who: string; text: string; dur?: number }[];
  /** Sounds by name (the names audio.play() knows). */
  sounds?: { at: number; name: string }[];
  events?: CutEvent[];
}

export interface CutsceneDef {
  shots: ShotDef[];
}

// ------------------------------------------------------------------ scenes (played by scenes.ts)

/**
 * Where people in a scene look: 'player', another person ('npc:<id>'), a mark of the room (its name, e.g.
 * 'boardLook'), or a point a few metres ahead of where they face (null).
 */
export type LookRef = string | null;

/** How the camera frames a beat: chosen for you ('auto'), or named. */
export type ShotKind = 'auto' | 'wide' | 'close' | 'ots' | 'two' | 'insert' | 'player';

/** Someone in a scene: where they start (a mark), sitting or standing, what their hands do, where they look. */
export interface SceneCast {
  id: string;
  mark: string;
  sit?: boolean;
  left?: Gesture;
  right?: Gesture;
  look?: LookRef;
}

/** One thing that happens in a scene, in order. */
export type SceneBeat =
  /**
   * A line said in person (the speaker's recorded voice); `to` where the speaker looks, `do` their gesture while
   * saying it. `gap`: seconds of quiet after it (default: a beat if the same person goes on, a little more when
   * someone answers). `overlap`: seconds this line cuts in over the end of the one before (an interruption).
   */
  | { say: string; line: string; to?: LookRef; do?: Gesture; hand?: 'left' | 'right'; shot?: ShotKind; others?: LookRef; gap?: number; overlap?: number }
  /** A voice on the player's radio during the scene (or MITRA on the room's speakers when `from` is 'mitra'). */
  | { radio: string; line: string; shot?: ShotKind; gap?: number; overlap?: number }
  /** Someone walks to a mark (and stands, or sits there). */
  | { move: string; to: string; sit?: boolean; speed?: number; wait?: boolean }
  /** Where someone ('all': everyone but the player) looks now. */
  | { look: string; at: LookRef }
  /** What someone's hands do now. */
  | { gesture: string; left?: Gesture; right?: Gesture }
  /** A close-up of something in the room (a mark), held `dur` seconds, with an optional caption. */
  | { insert: string; dur?: number; caption?: string; sound?: string }
  /**
   * The planning beat: the player picks what to look at (each a mark and an optional line by someone there), in any
   * order; it goes on once all are seen (or with "That's enough").
   */
  | { inspect: { label: string; look: string; who?: string; line?: string; caption?: string; clue?: ClueId }[]; prompt: string }
  /** A pause (a held look, a reaction), the camera on the shot named or on everyone. */
  | { wait: number; shot?: ShotKind; on?: string }
  /** A cutscene event (main.ts cutEvents: power, screens, shake, rain…) or a sound. */
  | { event: string; value?: number; arg?: string; over?: number }
  | { sound: string }
  /** A clue found here (gold). */
  | { clue: ClueId }
  /** A quiet clue on someone, found by tapping them (or F) for the rest of the scene (c1). */
  | { lookCloser: string; clue: ClueId }
  /** A document card (a register, a note), read in the room. */
  | { read: string; lines: string[]; clue?: ClueId }
  /** The evidence board opens (read-only). */
  | { board: true };

/**
 * A room the story furnishes for its scenes (interiors/sets.ts templates): the building as the interior plan names it
 * (its mapped name, or the program's display name for an unnamed one), the generated room's name and floor, the
 * template and its variant, and the name on its door. scripts/interior-inventory.mjs lists every room there is.
 */
export interface StoryRoom {
  building: string;
  room: string;
  floor?: number;
  kind: 'planning' | 'investigation' | 'techLab' | 'controlRoom' | 'staffRoom' | 'privateOffice' | 'mechWorkshop'
    | 'cafeSet' | 'libraryDesk' | 'examSet' | 'storeBay' | 'auditoriumSet';
  sub?: string;
  label?: string;
  /** Near this point [x, z] (the room's middle within 4 m): for rooms whose names are not unique. */
  near?: [number, number];
}

export interface SceneDef {
  /** The story room it plays in (building, room and floor as the story's ROOMS name it). */
  room?: { building: string; room: string; floor?: number; near?: [number, number] };
  /** Or a place outdoors: its people stand at `spots` round it. */
  at?: Where;
  /**
   * Outdoors, the marks: metres to the place's right and ahead of it (ahead: the way the place faces, out from a
   * building's door), the facing in degrees from the place's facing (0: the same way, 180: back toward it), and an
   * optional height for a look-at target.
   */
  spots?: Record<string, [number, number, number, number?]>;
  /** 'enter': walk into the room (or within 5 m of `at`) and it plays; 'now': it plays at once. */
  start: 'enter' | 'now';
  /** The objective while walking there, and the marker's label. */
  obj?: string;
  label?: string;
  cast: SceneCast[];
  /** The player's mark (default 'player'). */
  player?: string;
  /** Practical lights for a dark room: a lamp, a torch, screens' glow, at marks (or the room's middle). */
  lights?: { kind: 'lamp' | 'torch' | 'screen' | 'warm'; mark?: string; y?: number }[];
  /** Sounds as it starts (the room's own: rain on the glass, a generator, keyboards). */
  ambience?: string[];
  beats: SceneBeat[];
  /** Where the cast stays afterwards: their last spot (default), or back to their posts. */
  after?: 'stay' | 'home';
  /** Cast members who go back to their posts afterwards while the rest stay (a passer-by). */
  leave?: string[];
}
