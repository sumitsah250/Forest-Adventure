// TCC Park (decision 114, replacing decision 63's shilalekh): the park as the photos show it.
//
// The drone photo shows a pale base in the middle, a ring of lawn, and a pale ring at 3.6-4.2 m;
// the ground photos show what they are. In the middle, a round two-tier platform of polished grey
// granite with the monument to "Mithila Chitrakala and Province 2 Places" on it: a square base
// tapering up, painted all round with Mithila pictures; a square shaft of framed photographs of
// Madhesh Province's temples, each captioned; a white cornice, a white dome ringed with teal lotus
// petals, and a gilt finial. On the ring, a knee-high wall painted bright orange under a granite
// top (people sit on it), in two arcs: a way in at the front, toward the nearest footpath, and one
// at the back, a concrete path through each. Agaves grow inside it. Outside, the Terai Creative
// Committee's orange signboard with its white plaque, red steel benches with scrolled backs, a yucca.
// The mapped point ("Mithila Chitrakala and Province 2 Places") is its centre.
//
// This file holds the layout (shared by the world, which builds it, and the people, who sit on
// the wall), the monument's painted parts, and the picture texture; world.ts builds the rest.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { DATA, segDist } from './geo.ts';

interface Ground {
  heightAt(x: number, z: number): number;
}

/** The wall's centre line (m from the middle) and the depth of its granite top (the seat). */
export const RING = 3.85;
export const SEAT_DEPTH = 0.38;
/** Seat height above the ground in front of it (m), and how wide each way in is between the wall's ends. */
export const SEAT_H = 0.45;
const GAP = 1.4;
/** The agaves' distance from the middle, inside the wall. */
const AGAVE_R = 3.2;
/** Everything the park puts round itself (benches, the signboard, the yucca) is inside this radius. */
export const OUTER = RING + 2.7;

export interface BenchArc {
  /** From angle a0 to a1 (rad, world x towards z: the point at angle a is (cx + r cos a, cz + r sin a)). */
  a0: number;
  a1: number;
  /** The seat's top (world y): level along the arc, a seat's height over the ground in front of it. */
  top: number;
  /** The lowest ground under it (world y), where its footing goes into the ground. */
  low: number;
}

export interface Garden {
  cx: number;
  cz: number;
  /** Ground height at the middle. */
  y: number;
  /** Which way the monument's front looks (yaw: the face's normal is (sin, 0, cos)): out through the front way in. */
  front: number;
  /** The front way in (angle): toward the nearest footpath. */
  frontAngle: number;
  /** Ways in (angles): the front one and the one opposite; the wall's two arcs between them. */
  entries: number[];
  arcs: BenchArc[];
  /** Agaves inside the wall: where, and how big (m, their longest leaf). */
  agaves: { x: number; z: number; y: number; s: number }[];
}

let cached: Garden | null | undefined;

/** The garden's layout (null if the map has no TCC Park monument). */
export function tccGarden(ground: Ground): Garden | null {
  if (cached !== undefined) return cached;
  const p = DATA.points.find((q) => q.kind === 'statue' && /mithila/i.test(q.name ?? ''));
  if (!p) return (cached = null);
  const cx = p.x;
  const cz = p.z;
  const at = (a: number, r: number) => [cx + Math.cos(a) * r, cz + Math.sin(a) * r] as const;
  // The front way in looks toward the nearest footpath.
  let best = Infinity;
  let frontAngle = Math.PI;
  for (const l of DATA.lines) {
    if (!/^(footway|path|pedestrian)$/.test(l.kind) || l.area) continue;
    for (let i = 0; i < l.pts.length - 1; i += 1) {
      const s = segDist(cx, cz, l.pts[i], l.pts[i + 1]);
      if (s.d >= best) continue;
      best = s.d;
      frontAngle = Math.atan2(s.pz - cz, s.px - cx);
    }
  }
  const entries = [frontAngle, frontAngle + Math.PI];
  const half = GAP / 2 / RING;
  const arcs: BenchArc[] = entries.map((e) => {
    const a0 = e + half;
    const a1 = e + Math.PI - half;
    let sum = 0;
    let n = 0;
    let low = Infinity;
    for (let k = 0; k <= 24; k += 1) {
      const a = a0 + ((a1 - a0) * k) / 24;
      // The ground where sitters' feet go, and under the wall itself.
      const [fx, fz] = at(a, RING - 0.62);
      sum += ground.heightAt(fx, fz);
      n += 1;
      for (const r of [RING - 0.3, RING + 0.3]) {
        const [x, z] = at(a, r);
        low = Math.min(low, ground.heightAt(x, z));
      }
    }
    return { a0, a1, top: sum / n + SEAT_H, low };
  });
  // Agaves along the inside of the wall, clear of the ways in; bigger ones at the back.
  const agaves = [0.62, 1.3, 2.05, 2.65, -0.62, -1.3, -2.05, -2.65].map((d, i) => {
    const [x, z] = at(frontAngle + d, AGAVE_R + (i % 2) * 0.12);
    return { x, z, y: ground.heightAt(x, z), s: Math.abs(d) > 1.5 ? 0.62 : 0.48 };
  });
  const front = Math.atan2(Math.cos(frontAngle), Math.sin(frontAngle));
  return (cached = { cx, cz, y: ground.heightAt(cx, cz), front, frontAngle, entries, arcs, agaves });
}

/** Inside the park (with `pad` m to spare): no trees or shrubs planted here. */
export function inGarden(g: Garden | null, x: number, z: number, pad = 0): boolean {
  return !!g && Math.hypot(x - g.cx, z - g.cz) < OUTER + pad;
}

/**
 * A place on the wall at angle `a`: where the sitter's character origin goes (the ground under
 * the hips, level with the feet), facing the middle. The sit pose puts the pelvis 0.53 m over it
 * and 0.05 m behind it, so the origin sits a little in front of the seat's centre line.
 */
export function benchSeat(g: Garden, a: number): { x: number; y: number; z: number; facing: number } | null {
  const arc = g.arcs.find((c) => {
    const d = ((a - c.a0) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2);
    return d > 0.12 && d < c.a1 - c.a0 - 0.12;
  });
  if (!arc) return null;
  const r = RING - 0.12;
  const x = g.cx + Math.cos(a) * r;
  const z = g.cz + Math.sin(a) * r;
  return { x, y: arc.top - SEAT_H, z, facing: Math.atan2(g.cx - x, g.cz - z) };
}

/**
 * A solid ring sector (the bench's footing and seat): inner and outer faces, top and ends, no
 * bottom (it stands in the ground). Centred on the ring's middle, from y0 to y1.
 */
export function arcSolid(r0: number, r1: number, y0: number, y1: number, a0: number, a1: number, steps: number): THREE.BufferGeometry {
  const P: number[] = [];
  const N: number[] = [];
  const V = (r: number, a: number, y: number): [number, number, number] => [r * Math.cos(a), y, r * Math.sin(a)];
  const tri = (a: number[], b: number[], c: number[], na: number[], nb: number[], nc: number[]) => {
    P.push(...a, ...b, ...c);
    N.push(...na, ...nb, ...nc);
  };
  const up = [0, 1, 0];
  for (let i = 0; i < steps; i += 1) {
    const a = a0 + ((a1 - a0) * i) / steps;
    const b = a0 + ((a1 - a0) * (i + 1)) / steps;
    const na = [Math.cos(a), 0, Math.sin(a)];
    const nb = [Math.cos(b), 0, Math.sin(b)];
    const ia = na.map((v) => -v);
    const ib = nb.map((v) => -v);
    // Top.
    tri(V(r0, a, y1), V(r1, b, y1), V(r1, a, y1), up, up, up);
    tri(V(r0, a, y1), V(r0, b, y1), V(r1, b, y1), up, up, up);
    // Outer face.
    tri(V(r1, a, y0), V(r1, a, y1), V(r1, b, y1), na, na, nb);
    tri(V(r1, a, y0), V(r1, b, y1), V(r1, b, y0), na, nb, nb);
    // Inner face.
    tri(V(r0, a, y0), V(r0, b, y1), V(r0, a, y1), ia, ib, ia);
    tri(V(r0, a, y0), V(r0, b, y0), V(r0, b, y1), ia, ib, ib);
  }
  // Ends.
  const e0 = [Math.sin(a0), 0, -Math.cos(a0)];
  const e1 = [-Math.sin(a1), 0, Math.cos(a1)];
  tri(V(r0, a0, y0), V(r0, a0, y1), V(r1, a0, y1), e0, e0, e0);
  tri(V(r0, a0, y0), V(r1, a0, y1), V(r1, a0, y0), e0, e0, e0);
  tri(V(r0, a1, y0), V(r1, a1, y1), V(r0, a1, y1), e1, e1, e1);
  tri(V(r0, a1, y0), V(r1, a1, y0), V(r1, a1, y1), e1, e1, e1);
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  g.setAttribute('normal', new THREE.Float32BufferAttribute(N, 3));
  return g;
}

// ==================================================================== the monument

/** The monument's sizes (m). Local y is up from the top of the platform's slab; its front looks +z. */
export const MONUMENT = {
  /** The platform: two round granite tiers, then a square granite slab. */
  lowR: 1.8, highR: 1.35, tier: 0.2, slab: 0.1, slabW: 1.42,
  /** The painted base, a square frustum: its width at the foot and at the top, its height. */
  pyrBottom: 1.3, pyrTop: 0.72, pyrH: 1.3,
  /** Its granite cap, the white trim under the shaft, the shaft of photographs. */
  capH: 0.08, capW: 0.84, trimH: 0.05, shaftW: 0.6, shaftH: 1.7,
  /** The white cornice and drum, the dome, the gilt finial. */
  corniceH: 0.12, corniceW: 0.78, drumR: 0.34, drumH: 0.12, domeR: 0.44, domeH: 0.53, finialH: 0.42,
} as const;

/** Where each part of the monument starts (m, local y). */
export const LEVELS = (() => {
  const m = MONUMENT;
  const cap0 = m.pyrH;
  const shaft0 = cap0 + m.capH + m.trimH;
  const shaft1 = shaft0 + m.shaftH;
  const cornice1 = shaft1 + m.corniceH;
  const band1 = cornice1 + 0.06;
  const dome0 = band1 + m.drumH;
  const dome1 = dome0 + m.domeH;
  return { cap0, shaft0, shaft1, cornice1, band1, dome0, dome1, top: dome1 + m.finialH };
})();

// The picture texture: [x, y, w, h] regions of a 2048 x 1024 canvas.
const AW = 2048;
const AH = 1024;
type Region = readonly [number, number, number, number];
const MITHILA: Region[] = [0, 1, 2, 3].map((i) => [i * 512, 0, 512, 512] as const);
const SHAFT: Region[] = [0, 1, 2, 3].map((i) => [i * 192, 512, 192, 512] as const);
const DOME: Region = [768, 512, 512, 128];
const PLAQUE: Region = [1280, 512, 320, 512];
/** A point of a region (fu across from its left, fv up from its bottom) as texture coordinates (flipY textures). */
const uvOf = (r: Region, fu: number, fv: number): [number, number] => [(r[0] + fu * r[2]) / AW, 1 - (r[1] + (1 - fv) * r[3]) / AH];

/**
 * The monument's painted parts in one geometry (local frame, see MONUMENT): the base's four Mithila faces, the
 * shaft's four faces of photographs, and the dome with its band of petals. Texture: paintTccAtlas().
 */
export function monumentGeometry(): THREE.BufferGeometry {
  const m = MONUMENT;
  const P: number[] = [];
  const U: number[] = [];
  const turn = (k: number, [x, y, z]: number[]) => {
    const a = (k * Math.PI) / 2;
    return [x * Math.cos(a) + z * Math.sin(a), y, -x * Math.sin(a) + z * Math.cos(a)];
  };
  /** A quad, counter-clockwise seen from outside (a b c d), with its texture coordinates. */
  const quad = (q: number[][], uv: [number, number][]) => {
    for (const i of [0, 1, 2, 0, 2, 3]) {
      P.push(...q[i]);
      U.push(...uv[i]);
    }
  };
  const b = m.pyrBottom / 2;
  const t = m.pyrTop / 2;
  const s = m.shaftW / 2;
  for (let k = 0; k < 4; k += 1) {
    // The painted face is the frustum's face exactly: its picture is painted in the same trapezoid.
    quad([turn(k, [-b, 0, b]), turn(k, [b, 0, b]), turn(k, [t, m.pyrH, t]), turn(k, [-t, m.pyrH, t])],
      [uvOf(MITHILA[k], 0, 0), uvOf(MITHILA[k], 1, 0), uvOf(MITHILA[k], 0.5 + t / (2 * b), 1), uvOf(MITHILA[k], 0.5 - t / (2 * b), 1)]);
    quad([turn(k, [-s, LEVELS.shaft0, s]), turn(k, [s, LEVELS.shaft0, s]), turn(k, [s, LEVELS.shaft1, s]), turn(k, [-s, LEVELS.shaft1, s])],
      [uvOf(SHAFT[k], 0, 0), uvOf(SHAFT[k], 1, 0), uvOf(SHAFT[k], 1, 1), uvOf(SHAFT[k], 0, 1)]);
  }
  const faces = new THREE.BufferGeometry();
  faces.setAttribute('position', new THREE.Float32BufferAttribute(P, 3));
  faces.setAttribute('uv', new THREE.Float32BufferAttribute(U, 2));
  faces.computeVertexNormals();
  // The dome: a bulb wider than the drum, its tip under the finial.
  const profile = [[0.31, 0], [0.4, 0.05], [0.44, 0.14], [0.43, 0.24], [0.37, 0.35], [0.27, 0.44], [0.14, 0.5], [0.0, 0.53]]
    .map(([r, y]) => new THREE.Vector2((r * m.domeR) / 0.44, (y * m.domeH) / 0.53));
  const dome = new THREE.LatheGeometry(profile, 32).toNonIndexed();
  dome.translate(0, LEVELS.dome0, 0);
  const duv = dome.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < duv.count; i += 1) duv.setXY(i, ...uvOf(DOME, duv.getX(i), duv.getY(i)));
  const out = mergeGeometries([faces, dome], false)!;
  faces.dispose();
  dome.dispose();
  return out;
}

/** The signboard's white plaque: a w x h plane facing +z, centred on the origin. Texture: paintTccAtlas(). */
export function plaqueGeometry(w: number, h: number): THREE.BufferGeometry {
  const geo = new THREE.PlaneGeometry(w, h);
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i += 1) uv.setXY(i, ...uvOf(PLAQUE, uv.getX(i), uv.getY(i)));
  // Unindexed, like the monument's geometry it is merged with.
  const flat = geo.toNonIndexed();
  geo.dispose();
  return flat;
}

/** Devanagari faces: Teko (bundled with the title screen), then what the system has. */
const DEVA = '"Teko", "Nirmala UI", "Mangal", "Noto Sans Devanagari", sans-serif';
/** Latin captions and the plaque. */
const SANS = 'Mukta, "Segoe UI", Arial, sans-serif';

/** Waits (briefly) for the Devanagari face, so the captions aren't painted in a fallback. */
export async function gardenFonts(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  const load = Promise.all([document.fonts.load(`500 22px ${DEVA}`, 'जानकी मन्दिर'), document.fonts.load(`700 40px ${SANS}`, 'TCC PARK')]).catch(() => undefined);
  await Promise.race([load, new Promise((r) => setTimeout(r, 2500))]);
}

/**
 * Paints the monument's texture: the base's four Mithila pictures (the wedding of Ram and Sita, the pair of fish
 * round a lotus, peacocks under the tree of life, a woman carrying water), the shaft's eight captioned photographs
 * of Madhesh temples, the dome's petals and the signboard's plaque. `max`: the widest the canvas may be (px).
 */
export function paintTccAtlas(max = AW): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = AW;
  c.height = AH;
  const g = c.getContext('2d')!;
  g.fillStyle = '#f3f1ea';
  g.fillRect(0, 0, AW, AH);
  const region = (r: Region, paint: (g: CanvasRenderingContext2D, w: number, h: number) => void) => {
    g.save();
    g.translate(r[0], r[1]);
    g.beginPath();
    g.rect(0, 0, r[2], r[3]);
    g.clip();
    paint(g, r[2], r[3]);
    g.restore();
  };
  const scenes = [wedding, fishPond, peacockTree, waterCarrier];
  MITHILA.forEach((r, k) => region(r, (g, w, h) => mithilaFace(g, w, h, scenes[k])));
  SHAFT.forEach((r, k) => region(r, (g, w, h) => shaftFace(g, w, h, TEMPLES[k * 2], TEMPLES[k * 2 + 1])));
  region(DOME, domeBand);
  region(PLAQUE, plaque);
  if (max >= AW) return c;
  const s = document.createElement('canvas');
  s.width = max;
  s.height = Math.round((AH * max) / AW);
  const sg = s.getContext('2d')!;
  sg.imageSmoothingQuality = 'high';
  sg.drawImage(c, 0, 0, s.width, s.height);
  return s;
}

// --------------------------------------------------------- Mithila painting (Mithila chitrakala)

const INK = '#17130f';
const PAPER = '#f4e3bd';
const WHITE = '#fbf7ec';
const RED = '#c62a2f';
const YEL = '#f5c12c';
const GRN = '#2f8a3b';
const BLU = '#2160ad';
const SKY = '#7cc3ea';
const PNK = '#e5608b';
const ORG = '#ee8a24';

/** The base's faces are trapezoids: how far in from each side its top corners are, as a fraction of the width. */
const TOP_IN = (1 - MONUMENT.pyrTop / MONUMENT.pyrBottom) / 2;

/** The face's trapezoid, `inset` px inside its edges. */
function trapezoid(g: CanvasRenderingContext2D, w: number, h: number, inset: number): void {
  const slant = Math.hypot(TOP_IN * w, h);
  const x = (y: number) => TOP_IN * w * (1 - y / h) + (inset * slant) / h;
  g.beginPath();
  g.moveTo(x(inset), inset);
  g.lineTo(w - x(inset), inset);
  g.lineTo(w - x(h - inset), h - inset);
  g.lineTo(x(h - inset), h - inset);
  g.closePath();
}

/** Fills and outlines a path in bold black line, as Mithila painting does. */
function ink(g: CanvasRenderingContext2D, path: () => void, fill: string | null, lw = 3): void {
  g.beginPath();
  path();
  if (fill) {
    g.fillStyle = fill;
    g.fill();
  }
  g.lineWidth = lw;
  g.strokeStyle = INK;
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.stroke();
}

/**
 * One face of the base: a red border with a dotted yellow line round the trapezoid, cream ground, a band of blue and
 * white triangles along the foot (as on the real one), a green zigzag under the top, and the scene between.
 */
function mithilaFace(g: CanvasRenderingContext2D, w: number, h: number, scene: (g: CanvasRenderingContext2D, w: number, h: number) => void): void {
  g.fillStyle = RED;
  g.fillRect(0, 0, w, h);
  trapezoid(g, w, h, 0);
  g.fill();
  trapezoid(g, w, h, 8);
  g.setLineDash([7, 9]);
  g.strokeStyle = YEL;
  g.lineWidth = 5;
  g.stroke();
  g.setLineDash([]);
  trapezoid(g, w, h, 16);
  g.fillStyle = PAPER;
  g.fill();
  g.strokeStyle = INK;
  g.lineWidth = 3;
  g.stroke();
  g.save();
  trapezoid(g, w, h, 19);
  g.clip();
  // Blue and white triangles along the foot.
  const t0 = h - 62;
  const tw = 30;
  for (let x = 0, i = 0; x < w; x += tw / 2, i += 1) {
    ink(g, () => {
      if (i % 2 === 0) {
        g.moveTo(x, h - 16);
        g.lineTo(x + tw / 2, t0);
        g.lineTo(x + tw, h - 16);
      } else {
        g.moveTo(x, t0);
        g.lineTo(x + tw / 2, h - 16);
        g.lineTo(x + tw, t0);
      }
      g.closePath();
    }, i % 2 === 0 ? BLU : WHITE, 1.5);
  }
  ink(g, () => g.rect(0, t0 - 6, w, 6), YEL, 2);
  // A green zigzag under the top.
  g.strokeStyle = GRN;
  g.lineWidth = 4;
  g.beginPath();
  for (let x = 0; x < w; x += 16) {
    g.moveTo(x, 30);
    g.lineTo(x + 8, 42);
    g.lineTo(x + 16, 30);
  }
  g.stroke();
  g.save();
  g.beginPath();
  g.rect(0, 48, w, t0 - 54);
  g.clip();
  scene(g, w, h);
  g.restore();
  g.restore();
}

/** The sun with a face: rays of yellow and orange, a red disc, fish-shaped eyes, a smile. */
function sunFace(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  for (let i = 0; i < 16; i += 1) {
    const a = (i / 16) * Math.PI * 2;
    ink(g, () => {
      g.moveTo(x + Math.cos(a - 0.16) * r, y + Math.sin(a - 0.16) * r);
      g.lineTo(x + Math.cos(a) * r * 1.6, y + Math.sin(a) * r * 1.6);
      g.lineTo(x + Math.cos(a + 0.16) * r, y + Math.sin(a + 0.16) * r);
      g.closePath();
    }, i % 2 ? YEL : ORG, 1.5);
  }
  ink(g, () => g.arc(x, y, r, 0, Math.PI * 2), RED, 2.5);
  for (const s of [-1, 1]) {
    ink(g, () => g.ellipse(x + s * r * 0.36, y - r * 0.2, r * 0.22, r * 0.13, 0, 0, Math.PI * 2), WHITE, 1.5);
    g.beginPath();
    g.arc(x + s * r * 0.36, y - r * 0.2, r * 0.07, 0, Math.PI * 2);
    g.fillStyle = INK;
    g.fill();
  }
  g.beginPath();
  g.moveTo(x - r * 0.32, y + r * 0.38);
  g.quadraticCurveTo(x, y + r * 0.62, x + r * 0.32, y + r * 0.38);
  g.lineWidth = 2;
  g.stroke();
}

/** A crescent moon, horns up, white in black line. */
function moon(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  ink(g, () => {
    g.arc(x, y, r, 0.15 * Math.PI, 0.85 * Math.PI);
    g.arc(x, y - r * 0.45, r * 0.85, 0.82 * Math.PI, 0.18 * Math.PI, true);
    g.closePath();
  }, WHITE, 2.5);
}

/** A lotus seen from above: pink petals round a yellow heart. */
function lotus(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    ink(g, () => g.ellipse(x + Math.cos(a) * r * 0.55, y + Math.sin(a) * r * 0.55, r * 0.5, r * 0.24, a, 0, Math.PI * 2), i % 2 ? PNK : '#f39ab6', 2);
  }
  ink(g, () => g.arc(x, y, r * 0.32, 0, Math.PI * 2), YEL, 2);
  g.fillStyle = RED;
  for (let i = 0; i < 6; i += 1) {
    const a = (i / 6) * Math.PI * 2;
    g.beginPath();
    g.arc(x + Math.cos(a) * r * 0.17, y + Math.sin(a) * r * 0.17, r * 0.05, 0, Math.PI * 2);
    g.fill();
  }
}

/** A fish (the sign of good fortune): yellow, red scales, an orange tail; `a` turns it, `s` sizes it. */
function fish(g: CanvasRenderingContext2D, x: number, y: number, s: number, dir: number, a = 0): void {
  g.save();
  g.translate(x, y);
  g.rotate(a);
  g.scale(dir * s, s);
  ink(g, () => {
    g.moveTo(-34, 0);
    g.lineTo(-48, -11);
    g.lineTo(-46, 0);
    g.lineTo(-48, 11);
    g.closePath();
  }, ORG, 2 / s);
  ink(g, () => {
    g.moveTo(-36, 0);
    g.quadraticCurveTo(-6, -22, 24, -2);
    g.quadraticCurveTo(28, 0, 24, 2);
    g.quadraticCurveTo(-6, 22, -36, 0);
    g.closePath();
  }, YEL, 2.5 / s);
  g.strokeStyle = RED;
  g.lineWidth = 1.6 / s;
  for (let k = -18; k < 10; k += 7) {
    g.beginPath();
    g.arc(k, 0, 6, -Math.PI / 2, Math.PI / 2);
    g.stroke();
  }
  ink(g, () => g.arc(14, -3, 4, 0, Math.PI * 2), WHITE, 1.5 / s);
  g.beginPath();
  g.arc(15, -3, 1.8, 0, Math.PI * 2);
  g.fillStyle = INK;
  g.fill();
  g.restore();
}

/** A green parrot with a red beak, facing `dir`. */
function parrot(g: CanvasRenderingContext2D, x: number, y: number, dir: number, s = 1): void {
  g.save();
  g.translate(x, y);
  g.scale(dir * s, s);
  ink(g, () => {
    g.moveTo(-16, 4);
    g.lineTo(-34, 14);
    g.lineTo(-30, 2);
    g.closePath();
  }, GRN, 2);
  ink(g, () => g.ellipse(0, 0, 17, 9, -0.2, 0, Math.PI * 2), GRN, 2);
  ink(g, () => g.ellipse(-2, 0, 10, 5, -0.2, 0, Math.PI * 2), YEL, 1.5);
  ink(g, () => g.arc(15, -6, 7, 0, Math.PI * 2), GRN, 2);
  ink(g, () => {
    g.moveTo(20, -8);
    g.quadraticCurveTo(28, -6, 22, 0);
    g.closePath();
  }, RED, 1.5);
  g.beginPath();
  g.arc(16, -7, 1.6, 0, Math.PI * 2);
  g.fillStyle = INK;
  g.fill();
  g.restore();
}

/** A water pot (kalash): round, banded, mango leaves standing in its mouth. */
function kalash(g: CanvasRenderingContext2D, x: number, base: number, r: number, leaves = true): void {
  if (leaves) {
    for (const a of [-0.7, -0.25, 0.25, 0.7]) {
      ink(g, () => g.ellipse(x + Math.sin(a) * r * 0.7, base - r * 2.25 - Math.cos(a) * r * 0.25, r * 0.18, r * 0.5, a, 0, Math.PI * 2), GRN, 1.5);
    }
  }
  ink(g, () => g.rect(x - r * 0.38, base - r * 2.05, r * 0.76, r * 0.3), ORG, 2);
  ink(g, () => g.arc(x, base - r, r, 0, Math.PI * 2), ORG, 2.5);
  g.strokeStyle = YEL;
  g.lineWidth = 3;
  for (const dy of [-0.25, 0.2]) {
    g.beginPath();
    g.ellipse(x, base - r + dy * r, r * 0.92, r * 0.22, 0, 0.1, Math.PI - 0.1);
    g.stroke();
  }
}

interface FigureLook {
  skin: string;
  top: string;
  garment: string;
  trim: string;
  male?: boolean;
  crown?: boolean;
  /** The front hand: holding out a garland, steadying a pot on the head, or down. */
  hold?: 'garland' | 'pot' | 'down';
}

/**
 * A figure in the Mithila manner, in profile facing `dir`: a long-nosed face with one great fish-shaped eye, black
 * hair (a bun for a woman), a crown for the gods, a patterned garment to the ankles with a bordered hem, a drape
 * across the body, jewellery. Feet at (x, base); about 330 px tall at s = 1.
 */
function figure(g: CanvasRenderingContext2D, x: number, base: number, s: number, dir: number, o: FigureLook): void {
  g.save();
  g.translate(x, base);
  g.scale(dir * s, s);
  const lw = 3 / s;
  const shape = (path: () => void, fill: string | null, w = lw) => ink(g, path, fill, w);
  // Feet.
  for (const fx of [-8, 16]) shape(() => g.ellipse(fx, -6, 15, 6, 0, 0, Math.PI * 2), o.skin);
  // The garment to the ankles, its hem border, its pleats and pattern.
  const skirt = () => {
    g.moveTo(-28, -152);
    g.lineTo(28, -152);
    g.quadraticCurveTo(46, -80, 60, -12);
    g.lineTo(-52, -12);
    g.quadraticCurveTo(-42, -80, -28, -152);
    g.closePath();
  };
  shape(skirt, o.garment);
  g.save();
  g.beginPath();
  skirt();
  g.clip();
  g.fillStyle = o.trim;
  g.fillRect(-60, -34, 130, 22);
  g.strokeStyle = INK;
  g.lineWidth = 2 / s;
  g.beginPath();
  g.moveTo(-60, -34);
  g.lineTo(70, -34);
  g.stroke();
  for (const px of [-14, 4, 22]) {
    g.beginPath();
    g.moveTo(px, -150);
    g.lineTo(px * 1.6 + 4, -36);
    g.stroke();
  }
  g.fillStyle = o.trim;
  for (let k = 0; k < 14; k += 1) {
    g.beginPath();
    g.arc(-30 + ((k * 37) % 80), -60 - ((k * 53) % 84), 3.2, 0, Math.PI * 2);
    g.fill();
  }
  g.restore();
  // The body.
  shape(() => {
    g.moveTo(-26, -150);
    g.lineTo(26, -150);
    g.lineTo(34, -214);
    g.quadraticCurveTo(28, -232, 14, -236);
    g.lineTo(-16, -236);
    g.quadraticCurveTo(-30, -230, -30, -214);
    g.closePath();
  }, o.top);
  // The drape (a woman's sari end, a man's sash) from the far shoulder across to the hip.
  shape(() => {
    g.moveTo(-24, -232);
    g.lineTo(-6, -236);
    g.lineTo(36, -158);
    g.lineTo(24, -146);
    g.closePath();
  }, o.male ? YEL : o.trim);
  // The neck, the head in profile (forehead, long nose, lips, chin), the ear.
  shape(() => g.rect(-6, -252, 16, 20), o.skin);
  shape(() => {
    g.moveTo(-8, -248);
    g.quadraticCurveTo(-24, -262, -20, -284);
    g.quadraticCurveTo(-12, -304, 8, -302);
    g.quadraticCurveTo(24, -300, 26, -286);
    g.lineTo(38, -268);
    g.lineTo(28, -265);
    g.quadraticCurveTo(30, -259, 24, -257);
    g.quadraticCurveTo(27, -252, 20, -249);
    g.quadraticCurveTo(10, -244, -8, -248);
    g.closePath();
  }, o.skin);
  shape(() => g.ellipse(-4, -274, 5, 8, 0, 0, Math.PI * 2), o.skin, 2 / s);
  g.beginPath();
  g.arc(-4, -262, 3.2, 0, Math.PI * 2);
  g.fillStyle = YEL;
  g.fill();
  // The great eye, the brow, the lips.
  shape(() => {
    g.moveTo(2, -280);
    g.quadraticCurveTo(14, -292, 28, -281);
    g.quadraticCurveTo(14, -273, 2, -280);
    g.closePath();
  }, WHITE, 2 / s);
  g.beginPath();
  g.arc(17, -281, 3.4, 0, Math.PI * 2);
  g.fillStyle = INK;
  g.fill();
  g.beginPath();
  g.moveTo(4, -292);
  g.quadraticCurveTo(16, -298, 28, -291);
  g.lineWidth = 2.5 / s;
  g.stroke();
  g.beginPath();
  g.ellipse(25, -256, 3.6, 2, 0, 0, Math.PI * 2);
  g.fillStyle = RED;
  g.fill();
  // Hair: over the crown of the head to the nape, and a bun for a woman (with a red flower).
  shape(() => {
    g.moveTo(24, -294);
    g.quadraticCurveTo(6, -312, -16, -298);
    g.quadraticCurveTo(-26, -284, -16, -258);
    g.lineTo(-8, -266);
    g.quadraticCurveTo(-8, -292, 24, -294);
    g.closePath();
  }, INK, 2 / s);
  if (!o.male) {
    shape(() => g.arc(-27, -274, 13, 0, Math.PI * 2), INK, 2 / s);
    g.beginPath();
    g.arc(-30, -282, 4, 0, Math.PI * 2);
    g.fillStyle = RED;
    g.fill();
  }
  if (o.crown) {
    shape(() => {
      g.moveTo(-14, -298);
      g.lineTo(-10, -328);
      g.lineTo(-2, -310);
      g.lineTo(6, -334);
      g.lineTo(14, -310);
      g.lineTo(22, -326);
      g.lineTo(24, -294);
      g.closePath();
    }, YEL, 2.5 / s);
    g.fillStyle = RED;
    for (const [cx, cy] of [[-8, -310], [6, -318], [18, -308]]) {
      g.beginPath();
      g.arc(cx, cy, 3, 0, Math.PI * 2);
      g.fill();
    }
  }
  // A necklace.
  g.strokeStyle = YEL;
  g.lineWidth = 4 / s;
  g.beginPath();
  g.arc(4, -238, 14, 0.15 * Math.PI, 0.85 * Math.PI);
  g.stroke();
  // The front arm: thick black line round a skin-coloured one, bangles at the wrist.
  const hold = o.hold ?? 'down';
  const arm = hold === 'pot' ? [[10, -228], [32, -262], [22, -318]] : hold === 'garland' ? [[10, -228], [30, -188], [56, -206]] : [[10, -228], [22, -186], [30, -146]];
  for (const [w, c] of [[16, INK], [11, o.skin]] as const) {
    g.beginPath();
    g.moveTo(arm[0][0], arm[0][1]);
    for (const [px, py] of arm.slice(1)) g.lineTo(px, py);
    g.lineWidth = w / s;
    g.strokeStyle = c;
    g.lineCap = 'round';
    g.lineJoin = 'round';
    g.stroke();
  }
  const [hx, hy] = arm[2];
  const [ex, ey] = arm[1];
  const bx = hx + (ex - hx) * 0.18;
  const by = hy + (ey - hy) * 0.18;
  g.strokeStyle = hold === 'down' ? RED : YEL;
  g.lineWidth = 4 / s;
  g.beginPath();
  g.arc(bx, by, 5.5, 0, Math.PI * 2);
  g.stroke();
  g.restore();
}

/** The front face: Ram and Sita's wedding under a canopy, the garland between them, the sun and moon above. */
function wedding(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = '#f8d98a';
  g.fillRect(0, 0, w, h);
  sunFace(g, w * 0.3, 92, 22);
  moon(g, w * 0.7, 96, 22);
  // The canopy: two banded posts, a red and yellow roof, a pot on top.
  for (const px of [w * 0.26, w * 0.74]) {
    ink(g, () => g.rect(px - 7, 170, 14, h - 240), RED, 2.5);
    g.fillStyle = YEL;
    for (let y = 182; y < h - 80; y += 22) g.fillRect(px - 7, y, 14, 6);
  }
  ink(g, () => {
    g.moveTo(w * 0.2, 172);
    g.lineTo(w * 0.5, 118);
    g.lineTo(w * 0.8, 172);
    g.closePath();
  }, ORG, 3);
  for (let i = 1; i < 6; i += 1) {
    g.beginPath();
    g.moveTo(w * 0.5, 118);
    g.lineTo(w * (0.2 + i * 0.1), 172);
    g.strokeStyle = RED;
    g.lineWidth = 2.5;
    g.stroke();
  }
  kalash(g, w * 0.5, 120, 9, false);
  // Ram (blue, crowned) and Sita facing each other, the garland between their hands.
  figure(g, w * 0.36, h - 70, 0.78, 1, { skin: '#3f78c8', top: YEL, garment: YEL, trim: RED, male: true, crown: true, hold: 'garland' });
  figure(g, w * 0.64, h - 70, 0.78, -1, { skin: '#f0b783', top: RED, garment: '#ef4f3a', trim: YEL, crown: true, hold: 'garland' });
  // Their hands are 56 x 0.78 px in front of them, 206 x 0.78 px up.
  const hx0 = w * 0.36 + 56 * 0.78;
  const hx1 = w * 0.64 - 56 * 0.78;
  for (let i = 0; i <= 10; i += 1) {
    const t = i / 10;
    const x = hx0 + (hx1 - hx0) * t;
    const y = h - 70 - 206 * 0.78 + Math.sin(t * Math.PI) * 30;
    ink(g, () => g.arc(x, y, 4.5, 0, Math.PI * 2), i % 2 ? RED : YEL, 1.2);
  }
  lotus(g, w * 0.2, h - 96, 20);
  lotus(g, w * 0.8, h - 96, 20);
}

/** The right face: the pair of fish round a lotus in blue water, small fish, lotus buds, the sun and the moon. */
function fishPond(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = BLU;
  g.fillRect(0, 0, w, h);
  g.strokeStyle = '#9cc6ef';
  g.lineWidth = 2;
  for (let y = 70; y < h; y += 16) {
    g.beginPath();
    for (let x = 0; x < w; x += 16) {
      g.moveTo(x, y);
      g.quadraticCurveTo(x + 4, y - 5, x + 8, y);
    }
    g.stroke();
  }
  g.fillStyle = SKY;
  g.fillRect(0, 48, w, 80);
  sunFace(g, w * 0.32, 92, 20);
  moon(g, w * 0.68, 94, 20);
  ink(g, () => {
    g.moveTo(0, 128);
    g.lineTo(w, 128);
  }, null, 3);
  const cx = w / 2;
  const cy = (h - 62 + 130) / 2;
  fish(g, cx - 6, cy - 62, 2.2, 1, 0.35);
  fish(g, cx + 6, cy + 62, 2.2, -1, 0.35);
  lotus(g, cx, cy, 40);
  for (const [x, y, d] of [[w * 0.22, cy + 70, 1], [w * 0.78, cy - 50, -1], [w * 0.28, cy - 10, 1]] as const) fish(g, x, y, 0.8, d);
  for (const x of [w * 0.15, w * 0.85]) {
    ink(g, () => {
      g.moveTo(x, cy + 90);
      g.quadraticCurveTo(x - 4, cy + 60, x, cy + 40);
    }, null, 2.5);
    ink(g, () => g.ellipse(x, cy + 32, 10, 18, 0, 0, Math.PI * 2), PNK, 2);
  }
}

/** The back face: two peacocks under the tree of life, its branches in leaf and flower, parrots in it. */
function peacockTree(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = PAPER;
  g.fillRect(0, 0, w, h);
  const cx = w / 2;
  const foot = h - 66;
  // The trunk.
  ink(g, () => {
    g.moveTo(cx - 16, foot);
    g.quadraticCurveTo(cx - 4, foot - 140, cx - 8, 110);
    g.lineTo(cx + 8, 110);
    g.quadraticCurveTo(cx + 4, foot - 140, cx + 16, foot);
    g.closePath();
  }, '#8a5a2b', 3);
  // Branches curling out each side, leaves and flowers along them.
  for (let k = 0; k < 4; k += 1) {
    for (const s of [-1, 1]) {
      const y0 = foot - 90 - k * 66;
      const ex = cx + s * (120 - k * 18);
      const ey = y0 - 46;
      ink(g, () => {
        g.moveTo(cx, y0);
        g.quadraticCurveTo(cx + s * 60, y0 + 6, ex, ey);
      }, null, 5);
      for (let i = 1; i <= 4; i += 1) {
        const t = i / 4.5;
        const lx = cx + (ex - cx) * t;
        const ly = y0 + (ey - y0) * t * t + 2;
        ink(g, () => g.ellipse(lx, ly - 10, 6, 13, s * 0.5, 0, Math.PI * 2), GRN, 1.5);
        ink(g, () => g.ellipse(lx + s * 4, ly + 10, 6, 12, s * 2.5, 0, Math.PI * 2), '#4caf50', 1.5);
      }
      ink(g, () => g.arc(ex, ey, 9, 0, Math.PI * 2), k % 2 ? RED : PNK, 2);
      ink(g, () => g.arc(ex, ey, 3.5, 0, Math.PI * 2), YEL, 1);
    }
  }
  lotus(g, cx, 100, 26);
  parrot(g, cx - 78, foot - 268, 1, 0.9);
  parrot(g, cx + 78, foot - 268, -1, 0.9);
  // The peacocks, facing the trunk.
  for (const s of [-1, 1]) peacock(g, cx + s * 104, foot - 4, -s);
}

/** A peacock facing `dir`: its tail of eyed feathers sweeping behind and down, its neck up, a crest of three. */
function peacock(g: CanvasRenderingContext2D, x: number, base: number, dir: number): void {
  g.save();
  g.translate(x, base);
  g.scale(dir, 1);
  for (let i = 0; i < 7; i += 1) {
    const a = Math.PI * (0.88 + i * 0.07);
    const fx = -14 + Math.cos(a) * 52;
    const fy = -44 + Math.sin(a) * 52;
    ink(g, () => g.ellipse(fx, fy, 46, 11, a, 0, Math.PI * 2), GRN, 2);
    const ex = -14 + Math.cos(a) * 88;
    const ey = -44 + Math.sin(a) * 88;
    ink(g, () => g.arc(ex, ey, 9, 0, Math.PI * 2), YEL, 1.5);
    ink(g, () => g.arc(ex, ey, 5, 0, Math.PI * 2), BLU, 1);
  }
  for (const lx of [-6, 8]) {
    ink(g, () => {
      g.moveTo(lx, -24);
      g.lineTo(lx - 2, 0);
      g.lineTo(lx + 6, 0);
    }, null, 2.5);
  }
  ink(g, () => g.ellipse(2, -40, 30, 19, -0.25, 0, Math.PI * 2), BLU, 2.5);
  ink(g, () => g.ellipse(-2, -40, 17, 9, -0.25, 0, Math.PI * 2), GRN, 1.5);
  ink(g, () => {
    g.moveTo(16, -50);
    g.quadraticCurveTo(34, -78, 28, -102);
    g.lineTo(38, -104);
    g.quadraticCurveTo(44, -78, 28, -44);
    g.closePath();
  }, BLU, 2.5);
  ink(g, () => g.arc(34, -106, 9, 0, Math.PI * 2), BLU, 2);
  ink(g, () => {
    g.moveTo(42, -108);
    g.lineTo(54, -104);
    g.lineTo(42, -101);
    g.closePath();
  }, YEL, 1.5);
  g.beginPath();
  g.arc(36, -108, 2, 0, Math.PI * 2);
  g.fillStyle = WHITE;
  g.fill();
  for (const dx of [-6, 0, 6]) {
    ink(g, () => {
      g.moveTo(32, -114);
      g.lineTo(32 + dx, -130);
    }, null, 1.5);
    ink(g, () => g.arc(32 + dx, -132, 2.6, 0, Math.PI * 2), YEL, 1);
  }
  g.restore();
}

/** The left face: a woman carrying water, a pot on her head and one at her hip, the sun, parrots, a lotus pond. */
function waterCarrier(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = '#bfe3c2';
  g.fillRect(0, 0, w, h);
  sunFace(g, w * 0.3, 96, 22);
  parrot(g, w * 0.68, 92, -1, 0.9);
  // The pond along the foot.
  ink(g, () => g.rect(0, h - 120, w, 60), BLU, 3);
  for (const x of [w * 0.2, w * 0.42, w * 0.66, w * 0.84]) lotus(g, x, h - 92, 14);
  const x = w * 0.48;
  figure(g, x, h - 122, 0.82, 1, { skin: '#e9a873', top: GRN, garment: '#f0c228', trim: RED, hold: 'pot' });
  kalash(g, x + 6, h - 122 - 0.82 * 318, 22, false);
  kalash(g, x - 34, h - 122 - 0.82 * 150, 18, false);
  // Flowering stems either side.
  for (const sx of [w * 0.2, w * 0.8]) {
    ink(g, () => {
      g.moveTo(sx, h - 124);
      g.quadraticCurveTo(sx + 10, h - 220, sx, h - 290);
    }, null, 3);
    for (let i = 0; i < 4; i += 1) {
      const yy = h - 150 - i * 40;
      ink(g, () => g.ellipse(sx + (i % 2 ? 12 : -12), yy, 8, 14, i % 2 ? 0.6 : -0.6, 0, Math.PI * 2), GRN, 1.5);
    }
    ink(g, () => g.arc(sx, h - 296, 11, 0, Math.PI * 2), RED, 2);
    ink(g, () => g.arc(sx, h - 296, 4, 0, Math.PI * 2), YEL, 1);
  }
}

// --------------------------------------------------------- the shaft: photographs of Madhesh temples

type TempleKind = 'pagoda' | 'shikhara' | 'palace' | 'shrine' | 'ruins';
interface Temple {
  kind: TempleKind;
  en: string;
  ne: string;
  /** The tower's colour (shikhara), or the walls' (pagoda). */
  tint?: string;
}

/** Two to a face: the front first (Janaki Mandir), then round the shaft. */
const TEMPLES: Temple[] = [
  { kind: 'palace', en: 'Janaki Mandir, Janakpur', ne: 'जानकी मन्दिर, जनकपुर' },
  { kind: 'shikhara', en: 'Jaleshwar Mahadev, Mahottari', ne: 'जलेश्वर महादेव, महोत्तरी' },
  { kind: 'pagoda', en: 'Shivnagar Temple, Rautahat', ne: 'शिवनगर मन्दिर, रौतहट' },
  { kind: 'shrine', en: 'Chameli Mai Temple, Saptari', ne: 'चमेली माई मन्दिर, सप्तरी' },
  { kind: 'shrine', en: 'Gadhimai Temple, Bara', ne: 'गढीमाई मन्दिर, बारा', tint: '#e9e1d2' },
  { kind: 'pagoda', en: 'Chhinnamasta, Saptari', ne: 'छिन्नमस्ता भगवती, सप्तरी', tint: '#b5673c' },
  { kind: 'shikhara', en: 'Rajdevi Temple, Rajbiraj', ne: 'राजदेवी मन्दिर, राजविराज', tint: '#e7b1a0' },
  { kind: 'ruins', en: 'Simraungadh, Bara', ne: 'सिम्रौनगढ, बारा' },
];

/** One face of the shaft: white, a thin frame, two photographs each over its caption (English, then Nepali). */
function shaftFace(g: CanvasRenderingContext2D, w: number, h: number, a: Temple, b: Temple): void {
  g.fillStyle = '#f1f0ea';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = '#7a7a76';
  g.lineWidth = 3;
  g.strokeRect(3, 3, w - 6, h - 6);
  const pw = w - 16;
  const ph = 186;
  for (const [temple, top] of [[a, 14], [b, 262]] as [Temple, number][]) {
    photo(g, 8, top, pw, ph, temple);
    g.fillStyle = '#1c1c1c';
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    fit(g, temple.en, w / 2, top + ph + 15, 15, 600, SANS, pw);
    g.fillStyle = '#7a1d1d';
    fit(g, temple.ne, w / 2, top + ph + 35, 15, 500, DEVA, pw);
  }
}

/** Text shrunk to fit `max` px. */
function fit(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, weight: number, family: string, max: number): void {
  let s = size;
  g.font = `${weight} ${s}px ${family}`;
  while (g.measureText(text).width > max && s > 8) {
    s -= 1;
    g.font = `${weight} ${s}px ${family}`;
  }
  g.fillText(text, x, y);
}

/** A small deterministic random sequence (the photographs' people and clouds). */
function seq(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return s / 2147483647;
  };
}

/** A photograph: sky, trees on the skyline, dusty ground, the temple, people in front of it. */
function photo(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, t: Temple): void {
  const r = seq(t.en.length * 977 + 13);
  g.save();
  g.beginPath();
  g.rect(x, y, w, h);
  g.clip();
  const sky = g.createLinearGradient(0, y, 0, y + h * 0.7);
  sky.addColorStop(0, '#5f97cf');
  sky.addColorStop(1, '#d9e4ec');
  g.fillStyle = sky;
  g.fillRect(x, y, w, h);
  g.fillStyle = 'rgba(255,255,255,0.75)';
  for (let i = 0; i < 3; i += 1) {
    g.beginPath();
    g.ellipse(x + r() * w, y + 12 + r() * h * 0.25, 14 + r() * 16, 5 + r() * 4, 0, 0, Math.PI * 2);
    g.fill();
  }
  const gy = y + h * 0.8;
  g.fillStyle = '#3f5f34';
  for (let tx = x - 10; tx < x + w + 10; tx += 9 + r() * 8) {
    g.beginPath();
    g.arc(tx, gy - 6 - r() * 10, 8 + r() * 9, 0, Math.PI * 2);
    g.fill();
  }
  const ground = g.createLinearGradient(0, gy, 0, y + h);
  ground.addColorStop(0, '#9c9a6c');
  ground.addColorStop(1, '#c2b08a');
  g.fillStyle = ground;
  g.fillRect(x, gy, w, y + h - gy);
  const cx = x + w / 2;
  DRAW[t.kind](g, cx, gy, w, h, t);
  // People in front.
  for (let i = 0; i < 9; i += 1) {
    const px = x + 8 + r() * (w - 16);
    const py = gy + 6 + r() * (y + h - gy - 12);
    const sc = 0.7 + (py - gy) / (y + h - gy);
    g.fillStyle = ['#c0392b', '#f1c40f', '#ecf0f1', '#2c3e50', '#e67e22', '#8e44ad', '#16a085'][Math.floor(r() * 7)];
    g.fillRect(px - 2 * sc, py - 9 * sc, 4 * sc, 9 * sc);
    g.fillStyle = '#4a3020';
    g.beginPath();
    g.arc(px, py - 11 * sc, 2.2 * sc, 0, Math.PI * 2);
    g.fill();
  }
  // A soft darkening toward the corners, as a print has.
  const v = g.createRadialGradient(cx, y + h / 2, h * 0.3, cx, y + h / 2, h * 0.75);
  v.addColorStop(0, 'rgba(0,0,0,0)');
  v.addColorStop(1, 'rgba(0,0,0,0.25)');
  g.fillStyle = v;
  g.fillRect(x, y, w, h);
  g.restore();
  g.strokeStyle = '#2b2b2b';
  g.lineWidth = 2;
  g.strokeRect(x, y, w, h);
}

type Draw = (g: CanvasRenderingContext2D, cx: number, gy: number, w: number, h: number, t: Temple) => void;
const DRAW: Record<TempleKind, Draw> = { pagoda, shikhara, palace, shrine, ruins };

/** A grey stepped plinth under a building. */
function plinth(g: CanvasRenderingContext2D, cx: number, gy: number, half: number): void {
  g.fillStyle = '#b9b2a5';
  g.fillRect(cx - half, gy - 7, half * 2, 7);
  g.fillStyle = '#a49c8e';
  g.fillRect(cx - half * 0.85, gy - 12, half * 1.7, 5);
}

/** A pagoda: brick walls and a dark door under three tiers of wide brown roofs, a gilt pinnacle. */
function pagoda(g: CanvasRenderingContext2D, cx: number, gy: number, w: number, h: number, t: Temple): void {
  plinth(g, cx, gy, w * 0.34);
  const wallTop = gy - 12 - h * 0.2;
  g.fillStyle = t.tint ?? '#a5532f';
  g.fillRect(cx - w * 0.19, wallTop, w * 0.38, h * 0.2);
  g.fillStyle = '#2e1d14';
  g.fillRect(cx - w * 0.05, wallTop + h * 0.07, w * 0.1, h * 0.13);
  for (const s of [-1, 1]) g.fillRect(cx + s * w * 0.13 - 3, wallTop + h * 0.06, 6, 8);
  let base = wallTop;
  for (let i = 0; i < 3; i += 1) {
    const bw = w * (0.62 - i * 0.16);
    const tw = bw * 0.42;
    const rh = h * 0.1;
    g.fillStyle = '#5a3a28';
    g.beginPath();
    g.moveTo(cx - bw / 2, base);
    g.lineTo(cx + bw / 2, base);
    g.lineTo(cx + tw / 2, base - rh);
    g.lineTo(cx - tw / 2, base - rh);
    g.closePath();
    g.fill();
    g.fillStyle = '#d0a24a';
    g.fillRect(cx - bw / 2, base - 2, bw, 2);
    base -= rh;
    if (i < 2) {
      g.fillStyle = t.tint ?? '#a5532f';
      g.fillRect(cx - tw / 2 + 2, base - h * 0.05, tw - 4, h * 0.05);
      base -= h * 0.05;
    }
  }
  g.fillStyle = '#e2b13c';
  g.beginPath();
  g.moveTo(cx - 5, base);
  g.lineTo(cx, base - h * 0.08);
  g.lineTo(cx + 5, base);
  g.closePath();
  g.fill();
}

/** A shikhara: a tall curved tower with horizontal ribs over a little porch, a pot and a red flag at its tip. */
function shikhara(g: CanvasRenderingContext2D, cx: number, gy: number, w: number, h: number, t: Temple): void {
  plinth(g, cx, gy, w * 0.3);
  const base = gy - 12;
  const half = w * 0.17;
  const top = base - h * 0.6;
  const tower = () => {
    g.beginPath();
    g.moveTo(cx - half, base);
    g.quadraticCurveTo(cx - half * 1.05, top + h * 0.2, cx - 4, top);
    g.lineTo(cx + 4, top);
    g.quadraticCurveTo(cx + half * 1.05, top + h * 0.2, cx + half, base);
    g.closePath();
  };
  g.fillStyle = t.tint ?? '#efeae0';
  tower();
  g.fill();
  g.save();
  tower();
  g.clip();
  g.fillStyle = 'rgba(0,0,0,0.12)';
  g.fillRect(cx, top, half * 1.2, base - top);
  g.strokeStyle = 'rgba(90,70,50,0.45)';
  g.lineWidth = 1;
  for (let yy = base - 6; yy > top; yy -= 7) {
    g.beginPath();
    g.moveTo(cx - half, yy);
    g.lineTo(cx + half, yy);
    g.stroke();
  }
  g.restore();
  g.fillStyle = '#e8e2d6';
  g.fillRect(cx - half * 0.7, base - h * 0.14, half * 1.4, h * 0.14);
  g.fillStyle = '#3a2418';
  g.beginPath();
  g.moveTo(cx - 6, base);
  g.lineTo(cx - 6, base - h * 0.08);
  g.arc(cx, base - h * 0.08, 6, Math.PI, 0);
  g.lineTo(cx + 6, base);
  g.fill();
  g.fillStyle = '#e2b13c';
  g.beginPath();
  g.ellipse(cx, top - 4, 6, 4, 0, 0, Math.PI * 2);
  g.fill();
  g.strokeStyle = '#3a2a20';
  g.lineWidth = 1.5;
  g.beginPath();
  g.moveTo(cx, top - 8);
  g.lineTo(cx, top - h * 0.14);
  g.stroke();
  g.fillStyle = '#d4202a';
  g.beginPath();
  g.moveTo(cx, top - h * 0.14);
  g.lineTo(cx + 16, top - h * 0.12);
  g.lineTo(cx, top - h * 0.1);
  g.closePath();
  g.fill();
}

/** Janaki Mandir: the long white front of arched windows, the gate under its dome, a domed tower at each end. */
function palace(g: CanvasRenderingContext2D, cx: number, gy: number, w: number, h: number): void {
  plinth(g, cx, gy, w * 0.46);
  const base = gy - 12;
  const front = (x0: number, x1: number, top: number) => {
    g.fillStyle = '#f3efe6';
    g.fillRect(x0, top, x1 - x0, base - top);
    g.fillStyle = 'rgba(0,0,0,0.08)';
    g.fillRect(x0, base - (base - top) * 0.12, x1 - x0, (base - top) * 0.12);
  };
  const dome = (x: number, y: number, r: number) => {
    g.fillStyle = '#f6f2ea';
    g.beginPath();
    g.ellipse(x, y, r, r * 1.1, 0, Math.PI, 0);
    g.fill();
    g.fillStyle = '#e2b13c';
    g.fillRect(x - 1.5, y - r * 1.1 - 6, 3, 6);
    g.fillStyle = '#f08a24';
    g.beginPath();
    g.moveTo(x + 1.5, y - r * 1.1 - 14);
    g.lineTo(x + 12, y - r * 1.1 - 11);
    g.lineTo(x + 1.5, y - r * 1.1 - 8);
    g.closePath();
    g.fill();
    g.strokeStyle = '#3a2a20';
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(x + 1.5, y - r * 1.1 - 6);
    g.lineTo(x + 1.5, y - r * 1.1 - 15);
    g.stroke();
  };
  const wingTop = base - h * 0.22;
  front(cx - w * 0.44, cx + w * 0.44, wingTop);
  const gateTop = base - h * 0.36;
  front(cx - w * 0.12, cx + w * 0.12, gateTop);
  for (const s of [-1, 1]) {
    front(cx + s * w * 0.44 - w * 0.06, cx + s * w * 0.44 + w * 0.06, base - h * 0.42);
    dome(cx + s * w * 0.44, base - h * 0.42, w * 0.06);
  }
  dome(cx, gateTop, w * 0.1);
  g.fillStyle = '#3d4c66';
  for (let row = 0; row < 2; row += 1) {
    for (let i = -4; i <= 4; i += 1) {
      if (Math.abs(i) < 2) continue;
      const x = cx + i * w * 0.075;
      const yy = wingTop + 8 + row * h * 0.09;
      g.beginPath();
      g.moveTo(x - 3, yy + 10);
      g.lineTo(x - 3, yy + 3);
      g.arc(x, yy + 3, 3, Math.PI, 0);
      g.lineTo(x + 3, yy + 10);
      g.fill();
    }
  }
  g.fillStyle = '#7b1b1f';
  g.beginPath();
  g.moveTo(cx - 10, base);
  g.lineTo(cx - 10, base - h * 0.14);
  g.arc(cx, base - h * 0.14, 10, Math.PI, 0);
  g.lineTo(cx + 10, base);
  g.fill();
}

/** A small white domed shrine hung with red and yellow cloth, a big tree beside it, a crowd before it. */
function shrine(g: CanvasRenderingContext2D, cx: number, gy: number, w: number, h: number, t: Temple): void {
  const sx = cx - w * 0.1;
  ink2(g, '#5b3d27', () => g.rect(cx + w * 0.22, gy - h * 0.3, 7, h * 0.3));
  g.fillStyle = '#4c7a3a';
  g.beginPath();
  g.arc(cx + w * 0.24, gy - h * 0.38, w * 0.2, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = '#3d6a2f';
  g.beginPath();
  g.arc(cx + w * 0.32, gy - h * 0.32, w * 0.12, 0, Math.PI * 2);
  g.fill();
  plinth(g, sx, gy, w * 0.2);
  const base = gy - 12;
  g.fillStyle = t.tint ?? '#f2eee6';
  g.fillRect(sx - w * 0.13, base - h * 0.2, w * 0.26, h * 0.2);
  g.beginPath();
  g.ellipse(sx, base - h * 0.2, w * 0.12, h * 0.14, 0, Math.PI, 0);
  g.fill();
  g.fillStyle = '#e2b13c';
  g.fillRect(sx - 2, base - h * 0.34 - 8, 4, 8);
  g.fillStyle = '#5a2015';
  g.fillRect(sx - w * 0.04, base - h * 0.12, w * 0.08, h * 0.12);
  // Strings of red and yellow cloth from the dome.
  for (const [ex, col] of [[-1, '#d4202a'], [1, '#f2c12c']] as const) {
    g.strokeStyle = col;
    g.lineWidth = 2;
    g.beginPath();
    g.moveTo(sx, base - h * 0.32);
    g.quadraticCurveTo(sx + ex * w * 0.2, base - h * 0.2, sx + ex * w * 0.36, base - h * 0.28);
    g.stroke();
  }
}

/** Simraungadh: the old brick walls standing in fragments, a little shrine on them, a pond in front. */
function ruins(g: CanvasRenderingContext2D, cx: number, gy: number, w: number, h: number): void {
  const r = seq(91);
  g.fillStyle = '#9a5b3b';
  for (let i = 0; i < 7; i += 1) {
    const bw = w * (0.06 + r() * 0.08);
    const bh = h * (0.06 + r() * 0.16);
    const bx = cx - w * 0.42 + i * w * 0.12 + r() * 6;
    g.fillRect(bx, gy - bh, bw, bh);
  }
  g.fillStyle = 'rgba(0,0,0,0.15)';
  for (let i = 0; i < 30; i += 1) g.fillRect(cx - w * 0.45 + r() * w * 0.9, gy - r() * h * 0.2, 5, 1.5);
  g.fillStyle = '#efe6d6';
  g.fillRect(cx - 10, gy - h * 0.3, 20, h * 0.12);
  g.beginPath();
  g.ellipse(cx, gy - h * 0.3, 11, 12, 0, Math.PI, 0);
  g.fill();
  g.fillStyle = '#4f7fa8';
  g.fillRect(cx - w * 0.5, gy + 4, w, 9);
}

function ink2(g: CanvasRenderingContext2D, fill: string, path: () => void): void {
  g.beginPath();
  path();
  g.fillStyle = fill;
  g.fill();
}

// --------------------------------------------------------- the dome's petals and the plaque

/** The dome, round its lower part: teal lotus petals outlined dark, pointing up; white above. */
function domeBand(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = '#f4f2ec';
  g.fillRect(0, 0, w, h);
  const n = 16;
  const pw = w / n;
  const tip = h * 0.5;
  const petal = (x0: number, t: number, fill: string, lw: number) => {
    g.beginPath();
    g.moveTo(x0, h);
    g.quadraticCurveTo(x0 - pw * 0.08, t + (h - t) * 0.35, x0 + pw / 2, t);
    g.quadraticCurveTo(x0 + pw * 1.08, t + (h - t) * 0.35, x0 + pw, h);
    g.closePath();
    g.fillStyle = fill;
    g.fill();
    if (lw) {
      g.strokeStyle = '#0b5a4e';
      g.lineWidth = lw;
      g.stroke();
    }
  };
  for (let i = 0; i < n; i += 1) petal(i * pw, tip, '#19a68f', 2.5);
  for (let i = 0; i < n; i += 1) petal(i * pw + pw * 0.22, tip + (h - tip) * 0.35, '#62d2bd', 0);
  g.fillStyle = '#0f7d6c';
  g.fillRect(0, h - 9, w, 9);
}

/** The Terai Creative Committee's plaque: the park's name, the committee's, the campus; the members' names below. */
function plaque(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = '#f3f2ee';
  g.fillRect(0, 0, w, h);
  g.strokeStyle = '#4a4a48';
  g.lineWidth = 3;
  g.strokeRect(8, 8, w - 16, h - 16);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = '#1d2a44';
  fit(g, 'TCC PARK', w / 2, 58, 46, 800, SANS, w - 40);
  g.fillStyle = '#2b2b2b';
  fit(g, 'TERAI CREATIVE COMMITTEE', w / 2, 98, 20, 700, SANS, w - 36);
  fit(g, 'IOE PASHCHIMANCHAL CAMPUS', w / 2, 124, 14, 600, SANS, w - 40);
  fit(g, 'LAMACHAUR, POKHARA', w / 2, 142, 13, 500, SANS, w - 40);
  g.fillRect(40, 160, w - 80, 2);
  // The members' names: too small to read from where anyone stands.
  const r = seq(321);
  g.fillStyle = '#5c5c5a';
  for (let row = 0; row < 15; row += 1) {
    for (const col of [24, w / 2 + 6]) {
      const yy = 184 + row * 19;
      g.fillRect(col, yy, 18 + r() * 14, 5);
      g.fillRect(col + 40, yy, 40 + r() * 50, 5);
    }
  }
  g.fillRect(60, h - 40, w - 120, 4);
}
