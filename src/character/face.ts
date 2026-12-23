// Faces that move: a loaded character whose model carries face shape keys (morph targets with the ARKit names, as
// scripts/build-sumit-model.mjs keeps them on Sumit's head, lashes, teeth and tongue) gets a Face. It blinks by itself,
// holds a mood (the scene sets it line by line from how the line was recorded: campus/lineMoods.ts), and moves the
// mouth while the voice is heard (Person.direct's `talking`, the recording's loudness): a new mouth shape every
// syllable or so (open, wide, round, pursed, closed), as far open as the voice is loud.
//
// Every shape key is used: the moods are made of the eye, brow, nose and mouth-corner keys, the talking of the jaw and
// lip keys, the blink of the lids. A mesh without some keys just leaves those out (the lashes have only the eye keys).

import * as THREE from 'three';

export const FACE_KEYS = [
  'eyeBlinkLeft', 'eyeBlinkRight', 'eyeSquintLeft', 'eyeSquintRight', 'eyeWideLeft', 'eyeWideRight',
  'browInnerUp', 'browDownLeft', 'browDownRight', 'browOuterUpLeft', 'browOuterUpRight',
  'jawOpen', 'mouthClose', 'mouthSmileLeft', 'mouthSmileRight', 'mouthFrownLeft', 'mouthFrownRight',
  'mouthPucker', 'mouthFunnel', 'mouthStretchLeft', 'mouthStretchRight', 'noseSneerLeft', 'noseSneerRight',
] as const;
export type FaceKey = (typeof FACE_KEYS)[number];
type Shape = Partial<Record<FaceKey, number>>;

/** Both sides of a left/right key pair at once. */
function both(base: string, w: number): Shape {
  return { [`${base}Left`]: w, [`${base}Right`]: w } as Shape;
}

/** What a face shows between and under the words. */
export const MOODS = {
  neutral: {},
  /** Friendly, gentle: a slight smile. */
  warm: { ...both('mouthSmile', 0.3), ...both('eyeSquint', 0.15) },
  /** A warm smile: the cheeks lift the lower lids. */
  happy: { ...both('mouthSmile', 0.7), ...both('eyeSquint', 0.35), ...both('browOuterUp', 0.15) },
  /** Laughing: a wide smile, the eyes nearly shut, the jaw dropped. */
  laugh: { ...both('mouthSmile', 0.95), ...both('eyeSquint', 0.6), ...both('browOuterUp', 0.2), jawOpen: 0.25 },
  /** One corner up, one brow down: pleased with himself. */
  smug: { mouthSmileLeft: 0.55, mouthSmileRight: 0.12, browDownRight: 0.3, browOuterUpLeft: 0.25, ...both('eyeSquint', 0.25) },
  angry: { ...both('browDown', 0.85), ...both('eyeSquint', 0.4), ...both('noseSneer', 0.35), ...both('mouthFrown', 0.3) },
  /** Cold contempt: the nose and lip up, the brows low. */
  disgust: { ...both('noseSneer', 0.6), ...both('browDown', 0.4), ...both('mouthFrown', 0.25), ...both('eyeSquint', 0.2) },
  sad: { browInnerUp: 0.85, ...both('mouthFrown', 0.55), ...both('eyeSquint', 0.1) },
  /** Tense, urgent, nervous: the inner brows up, the eyes a little wide, the mouth pulled. */
  worried: { browInnerUp: 0.65, ...both('eyeWide', 0.2), ...both('mouthStretch', 0.15), ...both('mouthFrown', 0.2) },
  surprised: { ...both('eyeWide', 0.85), ...both('browOuterUp', 0.75), browInnerUp: 0.45, jawOpen: 0.3 },
  /** Calm, focused, firm: the brows a little low, the eyes narrowed. */
  serious: { ...both('browDown', 0.3), ...both('eyeSquint', 0.2), ...both('mouthFrown', 0.1) },
  /** Hurt (a blow in a fight): the eyes screwed shut, the brows knotted, the teeth bared in a grimace. */
  pain: { ...both('eyeSquint', 0.85), ...both('browDown', 0.55), browInnerUp: 0.45, ...both('mouthStretch', 0.6), ...both('noseSneer', 0.45), ...both('mouthFrown', 0.3), jawOpen: 0.1 },
} satisfies Record<string, Shape>;
export type Mood = keyof typeof MOODS;

/** Mouth shapes while talking (at full loudness), and how often each comes up. */
const VISEMES: { shape: Shape; odds: number }[] = [
  { shape: { jawOpen: 0.55 }, odds: 0.34 }, // aa
  { shape: { jawOpen: 0.22, ...both('mouthStretch', 0.45), ...both('mouthSmile', 0.1) }, odds: 0.24 }, // ee
  { shape: { jawOpen: 0.32, mouthFunnel: 0.6 }, odds: 0.16 }, // oh
  { shape: { jawOpen: 0.1, mouthPucker: 0.7 }, odds: 0.11 }, // oo
  { shape: { jawOpen: 0.04, mouthClose: 0.55 }, odds: 0.15 }, // mm, bb, pp
];

export class Face {
  /** Per key, every (influences, index) it drives: the same key on each mesh that has it. */
  private slots = new Map<FaceKey, { inf: number[]; i: number }[]>();
  /** The keys this face can show. */
  readonly keys: ReadonlySet<FaceKey>;
  /** The mood shown (eased into over about a third of a second). */
  mood: Mood = 'neutral';
  /** How loud the voice is right now, 0..1 (0: not talking). */
  talking = 0;
  private expr = new Map<FaceKey, number>();
  private mouth = new Map<FaceKey, number>();
  private viseme = 0;
  private syllable = 0;
  private open = 0;
  private nextBlink = 1 + Math.random() * 3;
  private blinkT = -1;
  private doubleBlink = false;

  constructor(meshes: THREE.Mesh[]) {
    for (const m of meshes) {
      const dict = m.morphTargetDictionary;
      const inf = m.morphTargetInfluences;
      if (!dict || !inf) continue;
      for (const k of FACE_KEYS) {
        const i = dict[k];
        if (i === undefined) continue;
        let list = this.slots.get(k);
        if (!list) this.slots.set(k, (list = []));
        list.push({ inf, i });
      }
    }
    this.keys = new Set(this.slots.keys());
    for (const k of FACE_KEYS) {
      this.expr.set(k, 0);
      this.mouth.set(k, 0);
    }
  }

  /** Sets one key on every mesh that has it (0..1). */
  set(key: FaceKey, w: number): void {
    const list = this.slots.get(key);
    if (list) for (const s of list) s.inf[s.i] = w;
  }

  /** Blinks now (and holds off the next one). */
  blink(): void {
    if (this.blinkT < 0) this.blinkT = 0;
  }

  update(dt: number): void {
    if (dt <= 0) return;
    // The mood, eased.
    const target: Shape = MOODS[this.mood];
    const ke = 1 - Math.exp(-dt * 7);
    for (const k of FACE_KEYS) {
      const e = this.expr.get(k)!;
      this.expr.set(k, e + ((target[k] ?? 0) - e) * ke);
    }
    // Talking: as open as the voice is loud; a new mouth shape every 0.1 to 0.22 s (about a syllable).
    const loud = THREE.MathUtils.clamp(this.talking * 1.3, 0, 1);
    this.open += (loud - this.open) * (1 - Math.exp(-dt * (loud > this.open ? 30 : 14)));
    this.syllable -= dt;
    if (this.syllable <= 0 && loud > 0.05) {
      this.syllable = 0.1 + Math.random() * 0.12;
      let r = Math.random();
      let pick = 0;
      for (; pick < VISEMES.length - 1; pick += 1) {
        r -= VISEMES[pick].odds;
        if (r <= 0) break;
      }
      // Never the same shape twice running: the lips would hold still.
      this.viseme = pick === this.viseme ? (pick + 1) % VISEMES.length : pick;
    }
    const shape = VISEMES[this.viseme].shape;
    const km = 1 - Math.exp(-dt * 22);
    for (const k of FACE_KEYS) {
      const m = this.mouth.get(k)!;
      this.mouth.set(k, m + ((shape[k] ?? 0) * this.open - m) * km);
    }
    // Blinking: every 2 to 6 s, sometimes twice; a blink is about 0.17 s, quicker shut than open.
    this.nextBlink -= dt;
    if (this.nextBlink <= 0 && this.blinkT < 0) this.blinkT = 0;
    let lid = 0;
    if (this.blinkT >= 0) {
      this.blinkT += dt;
      const u = this.blinkT / 0.17;
      lid = u < 0.35 ? u / 0.35 : u < 0.5 ? 1 : Math.max(0, 1 - (u - 0.5) / 0.5);
      if (u >= 1) {
        this.blinkT = -1;
        if (this.doubleBlink) {
          this.doubleBlink = false;
          this.nextBlink = 0.12;
        } else {
          this.nextBlink = 2 + Math.random() * 4;
          this.doubleBlink = Math.random() < 0.15;
        }
      }
    }
    // Together: mood + mouth, the lids over both.
    for (const k of FACE_KEYS) {
      let w = this.expr.get(k)! + this.mouth.get(k)!;
      if (k === 'eyeBlinkLeft' || k === 'eyeBlinkRight') w = Math.max(w, lid);
      else if (k === 'eyeWideLeft' || k === 'eyeWideRight') w *= 1 - lid;
      else if (k === 'eyeSquintLeft' || k === 'eyeSquintRight') w *= 1 - 0.5 * lid;
      // The mood's smile or frown gives way a little to the words.
      else if (k.startsWith('mouthSmile') || k.startsWith('mouthFrown')) w *= 1 - 0.35 * this.open;
      this.set(k, THREE.MathUtils.clamp(w, 0, 1));
    }
  }
}
