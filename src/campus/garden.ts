// TCC Park's garden (decision 63): a small round place to sit and talk.
//
// The drone photo shows the park as it is: a pale base in the middle, a ring of lawn, and a pale
// stone ring at 3.6-4.2 m, the path round the edge. The garden follows it: a straight Nepali
// shilalekh (inscribed stone) in the middle with a Mithila painting of Janaki Mandir set in its
// face, a round stone bench on the ring with four ways in, a potted plant on each diagonal
// between the bench and the stone, and stepping stones from each way in to the stone's base.
// The mapped point ("Mithila Chitrakala and Province 2 Places") is its centre.
//
// This file holds the layout (shared by the world, which builds it, and the people, who sit on
// the bench) and the painted textures; world.ts builds the stone and the bench from it.

import * as THREE from 'three';
import { DATA, segDist } from './geo.ts';

interface Ground {
  heightAt(x: number, z: number): number;
}

/** The bench's centre line (m from the middle) and its depth. */
export const RING = 3.85;
export const SEAT_DEPTH = 0.54;
/** Seat height above the ground in front of it (m), and how wide each way in is between the bench ends. */
export const SEAT_H = 0.45;
const GAP = 1.6;
/** The plants' and the stepping stones' distances from the middle. */
const PLANT_R = 2.35;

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
  /** Which way the painted face looks (yaw: the face's normal is (sin, 0, cos)): the way in nearest a footpath. */
  front: number;
  /** The way in that `front` looks through (angle). */
  frontAngle: number;
  /** Ways in (angles), the bench arcs between them, and the plants (one on each diagonal). */
  entries: number[];
  arcs: BenchArc[];
  plants: { x: number; z: number; y: number }[];
}

let cached: Garden | null | undefined;

/** The garden's layout (null if the map has no TCC Park stone). */
export function tccGarden(ground: Ground): Garden | null {
  if (cached !== undefined) return cached;
  const p = DATA.points.find((q) => q.kind === 'statue' && /mithila/i.test(q.name ?? ''));
  if (!p) return (cached = null);
  const cx = p.x;
  const cz = p.z;
  const at = (a: number, r: number) => [cx + Math.cos(a) * r, cz + Math.sin(a) * r] as const;
  // Ways in on the four sides (world axes), the bench on the four diagonals between them.
  const entries = [0, 0.5, 1, 1.5].map((k) => k * Math.PI);
  const half = GAP / 2 / RING;
  const arcs: BenchArc[] = entries.map((e) => {
    const a0 = e + half;
    const a1 = e + Math.PI / 2 - half;
    let sum = 0;
    let n = 0;
    let low = Infinity;
    for (let k = 0; k <= 12; k += 1) {
      const a = a0 + ((a1 - a0) * k) / 12;
      // The ground where sitters' feet go, and under the bench itself.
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
  const plants = entries.map((e) => {
    const [x, z] = at(e + Math.PI / 4, PLANT_R);
    return { x, z, y: ground.heightAt(x, z) };
  });
  // The painted face looks out through the way in that faces the nearest footpath.
  let best = Infinity;
  let frontAngle = Math.PI;
  for (const l of DATA.lines) {
    if (!/^(footway|path|pedestrian)$/.test(l.kind) || l.area) continue;
    for (let i = 0; i < l.pts.length - 1; i += 1) {
      const s = segDist(cx, cz, l.pts[i], l.pts[i + 1]);
      if (s.d >= best) continue;
      best = s.d;
      const a = Math.atan2(s.pz - cz, s.px - cx);
      frontAngle = entries.reduce((m, e) => (Math.abs(angleDiff(a, e)) < Math.abs(angleDiff(a, m)) ? e : m), entries[0]);
    }
  }
  const front = Math.atan2(Math.cos(frontAngle), Math.sin(frontAngle));
  return (cached = { cx, cz, y: ground.heightAt(cx, cz), front, frontAngle, entries, arcs, plants });
}

/** Inside the garden (with `pad` m to spare): no trees or shrubs planted here. */
export function inGarden(g: Garden | null, x: number, z: number, pad = 0): boolean {
  return !!g && Math.hypot(x - g.cx, z - g.cz) < RING + SEAT_DEPTH / 2 + pad;
}

/**
 * A place on the bench at angle `a`: where the sitter's character origin goes (the ground under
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

function angleDiff(a: number, b: number): number {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return d;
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

// ==================================================================== the stone's faces

/** Polished dark stone (the kit's 'slate'): the painted faces' background, so they sit flush in it. */
export const SLATE = '#34332f';
const GOLD = '#d6ae55';
const GROOVE = '#151412';

/** Regions of the stone's 1024 px atlas: [x, y, w, h]. The sun and moon have a clear background. */
export const ATLAS = {
  picture: [0, 0, 512, 640],
  title: [512, 0, 512, 128],
  caption: [512, 128, 512, 128],
  sunMoon: [512, 256, 512, 256],
  back: [512, 512, 512, 512],
  medallion: [0, 640, 256, 256],
} as const;
export type AtlasRegion = keyof typeof ATLAS;

/** Devanagari faces: Teko (bundled with the title screen), then what the system has. */
const DEVA = '"Teko", "Nirmala UI", "Mangal", "Noto Sans Devanagari", sans-serif';

/** Waits (briefly) for the Devanagari face, so the inscriptions aren't painted in a fallback. */
export async function gardenFonts(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts) return;
  const load = Promise.all([document.fonts.load(`600 64px ${DEVA}`, 'जानकी मन्दिर'), document.fonts.load(`500 48px ${DEVA}`, 'TCC Park')]).catch(() => undefined);
  await Promise.race([load, new Promise((r) => setTimeout(r, 2500))]);
}

/** Paints the stone's atlas: the picture, the gilded inscriptions, the sun and moon, the lotus. */
export function paintStoneAtlas(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 1024;
  const g = c.getContext('2d')!;
  const region = (k: AtlasRegion, paint: (g: CanvasRenderingContext2D, w: number, h: number) => void) => {
    const [x, y, w, h] = ATLAS[k];
    g.save();
    g.translate(x, y);
    g.beginPath();
    g.rect(0, 0, w, h);
    g.clip();
    paint(g, w, h);
    g.restore();
  };
  region('picture', janakiMandir);
  region('title', (g, w, h) => {
    stone(g, w, h);
    engrave(g, 'जानकी मन्दिर', w / 2, h * 0.56, 96, 600, w - 40);
  });
  region('caption', (g, w, h) => {
    stone(g, w, h);
    engrave(g, 'जनकपुरधाम  ·  मधेश प्रदेश', w / 2, h * 0.36, 50, 500, w - 40);
    engrave(g, 'मिथिला चित्रकला', w / 2, h * 0.8, 40, 400, w - 60);
  });
  region('sunMoon', sunAndMoon);
  region('back', (g, w, h) => {
    stone(g, w, h);
    g.strokeStyle = GOLD;
    g.lineWidth = 3;
    g.strokeRect(20, 20, w - 40, h - 40);
    g.lineWidth = 1.5;
    g.strokeRect(30, 30, w - 60, h - 60);
    engrave(g, 'शिलालेख', w / 2, 96, 92, 600, w - 100);
    divider(g, w / 2, 140, 150);
    engrave(g, 'मिथिला चित्रकला तथा', w / 2, 210, 54, 500, w - 90);
    engrave(g, 'मधेश प्रदेशका स्थलहरू', w / 2, 270, 54, 500, w - 90);
    divider(g, w / 2, 318, 90);
    engrave(g, 'TCC Park', w / 2, 384, 52, 500, w - 90);
    engrave(g, 'पश्चिमाञ्चल क्याम्पस, लामाचौर', w / 2, 446, 40, 400, w - 90);
  });
  region('medallion', (g, w, h) => {
    stone(g, w, h);
    lotus(g, w / 2, h / 2, w * 0.42);
  });
  return c;
}

/** The atlas region's UVs on a plane (flipY textures: v runs up from the canvas's bottom). */
export function atlasPlane(k: AtlasRegion, w: number, h: number): THREE.PlaneGeometry {
  const [x, y, rw, rh] = ATLAS[k];
  const geo = new THREE.PlaneGeometry(w, h);
  const uv = geo.getAttribute('uv') as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i += 1) {
    const u = (x + uv.getX(i) * rw) / 1024;
    const v = 1 - (y + (1 - uv.getY(i)) * rh) / 1024;
    uv.setXY(i, u, v);
  }
  return geo;
}

function stone(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.fillStyle = SLATE;
  g.fillRect(0, 0, w, h);
}

/** Gilded letters cut into the stone: the groove's shadow, then the gold. Shrinks to fit `max` px. */
function engrave(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number, weight: number, max: number): void {
  let s = size;
  g.font = `${weight} ${s}px ${DEVA}`;
  while (g.measureText(text).width > max && s > 16) {
    s -= 2;
    g.font = `${weight} ${s}px ${DEVA}`;
  }
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = GROOVE;
  g.fillText(text, x + 1.5, y + 2);
  g.fillStyle = GOLD;
  g.fillText(text, x, y);
}

function divider(g: CanvasRenderingContext2D, x: number, y: number, half: number): void {
  g.strokeStyle = GOLD;
  g.lineWidth = 2;
  g.beginPath();
  g.moveTo(x - half, y);
  g.lineTo(x - 12, y);
  g.moveTo(x + 12, y);
  g.lineTo(x + half, y);
  g.stroke();
  g.fillStyle = GOLD;
  g.beginPath();
  g.moveTo(x, y - 8);
  g.lineTo(x + 8, y);
  g.lineTo(x, y + 8);
  g.lineTo(x - 8, y);
  g.closePath();
  g.fill();
}

/** An eight-petal lotus in gold. */
function lotus(g: CanvasRenderingContext2D, x: number, y: number, r: number): void {
  g.fillStyle = GROOVE;
  g.strokeStyle = GOLD;
  g.lineWidth = 3;
  for (let i = 0; i < 8; i += 1) {
    const a = (i / 8) * Math.PI * 2;
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.beginPath();
    g.moveTo(0, -r * 0.22);
    g.quadraticCurveTo(r * 0.32, -r * 0.62, 0, -r);
    g.quadraticCurveTo(-r * 0.32, -r * 0.62, 0, -r * 0.22);
    g.stroke();
    g.restore();
  }
  g.beginPath();
  g.arc(x, y, r * 0.22, 0, Math.PI * 2);
  g.fillStyle = GOLD;
  g.fill();
  g.beginPath();
  g.arc(x, y, r * 1.04, 0, Math.PI * 2);
  g.stroke();
}

/** The stone's arched head: the sun on the left and the moon on the right ("as long as the sun and moon"). */
function sunAndMoon(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.clearRect(0, 0, w, h);
  // The head is a half disc of the stone's half width (512 px across = the stone's width).
  const k = w / 0.5;
  const sx = w / 2 - 0.12 * k;
  const mx = w / 2 + 0.12 * k;
  const cy = h - 0.085 * k;
  const R = 0.05 * k;
  g.fillStyle = GOLD;
  g.strokeStyle = GROOVE;
  g.lineWidth = 3;
  for (let i = 0; i < 12; i += 1) {
    const a = (i / 12) * Math.PI * 2;
    g.beginPath();
    g.moveTo(sx + Math.cos(a - 0.17) * R * 1.12, cy + Math.sin(a - 0.17) * R * 1.12);
    g.lineTo(sx + Math.cos(a) * R * 1.55, cy + Math.sin(a) * R * 1.55);
    g.lineTo(sx + Math.cos(a + 0.17) * R * 1.12, cy + Math.sin(a + 0.17) * R * 1.12);
    g.closePath();
    g.fill();
    g.stroke();
  }
  g.beginPath();
  g.arc(sx, cy, R, 0, Math.PI * 2);
  g.fill();
  g.stroke();
  g.beginPath();
  g.arc(sx, cy, R * 0.62, 0, Math.PI * 2);
  g.stroke();
  // Crescent, horns up.
  g.beginPath();
  crescent(g, mx, cy, R * 1.25, R * 0.55, R * 1.05, 0);
  g.fill();
  g.stroke();
}

/**
 * Adds a crescent to the path: the part of the disc (x, y, r1) outside the disc of radius r2
 * centred `d` from it towards angle `rot` - π/2 (rot 0: horns up).
 */
function crescent(g: CanvasRenderingContext2D, x: number, y: number, r1: number, d: number, r2: number, rot: number): void {
  // Where the two circles cross (local: the second circle's centre is at (0, -d)).
  const yi = (r2 * r2 - r1 * r1 - d * d) / (2 * d);
  const xi = Math.sqrt(Math.max(0, r1 * r1 - yi * yi));
  g.save();
  g.translate(x, y);
  g.rotate(rot);
  g.moveTo(xi, yi);
  g.arc(0, 0, r1, Math.atan2(yi, xi), Math.atan2(yi, -xi), false);
  g.arc(0, -d, r2, Math.atan2(yi + d, -xi), Math.atan2(yi + d, xi), true);
  g.closePath();
  g.restore();
}

// --------------------------------------------------------- the picture: Janaki Mandir, Mithila style

const INK = '#17130f';
const PAPER = '#f4e3bd';
const WHITE = '#fbf7ec';
const RED = '#c62a2f';
const YEL = '#f5c12c';
const GRN = '#2f8a3b';
const BLU = '#2160ad';
const PNK = '#e5608b';
const ORG = '#ee8a24';

/**
 * Janaki Mandir in Janakpurdham as a Mithila painting (Mithila chitrakala): flat bright colours in
 * bold black line, a patterned double border, the sun with a face and the moon in the sky,
 * parrots, and the pair of fish in the pond in front (the painting's sign of good fortune). The
 * temple as it stands: a white front of arched windows behind a raised plinth, the tall gate
 * in the middle under its dome, a domed tower at each end, small domed kiosks along the roof,
 * saffron flags on top.
 */
function janakiMandir(g: CanvasRenderingContext2D, w: number, h: number): void {
  g.lineJoin = 'round';
  g.lineCap = 'round';
  g.fillStyle = PAPER;
  g.fillRect(0, 0, w, h);
  // Border: a red band of yellow petals between double black lines, a flower in each corner.
  g.fillStyle = RED;
  g.fillRect(10, 10, w - 20, h - 20);
  g.fillStyle = PAPER;
  g.fillRect(46, 46, w - 92, h - 92);
  g.strokeStyle = INK;
  g.lineWidth = 3;
  for (const i of [10, 16, 40, 46]) g.strokeRect(i, i, w - i * 2, h - i * 2);
  const petal = (x: number, y: number, rot: number) => {
    g.save();
    g.translate(x, y);
    g.rotate(rot);
    g.beginPath();
    g.ellipse(0, 0, 9, 5, 0, 0, Math.PI * 2);
    g.fillStyle = YEL;
    g.fill();
    g.lineWidth = 1.5;
    g.stroke();
    g.restore();
  };
  for (let x = 58; x < w - 50; x += 24) {
    petal(x, 28, 0.6);
    petal(x, h - 28, -0.6);
  }
  for (let y = 58; y < h - 50; y += 24) {
    petal(28, y, 0.6 + Math.PI / 2);
    petal(w - 28, y, -0.6 + Math.PI / 2);
  }
  for (const [x, y] of [[28, 28], [w - 28, 28], [28, h - 28], [w - 28, h - 28]]) {
    g.beginPath();
    g.arc(x, y, 12, 0, Math.PI * 2);
    g.fillStyle = YEL;
    g.fill();
    g.lineWidth = 2;
    g.stroke();
    g.beginPath();
    g.arc(x, y, 5, 0, Math.PI * 2);
    g.fillStyle = GRN;
    g.fill();
  }
  g.save();
  g.beginPath();
  g.rect(46, 46, w - 92, h - 92);
  g.clip();

  const shape = (path: () => void, fill: string | null, lw = 3) => {
    g.beginPath();
    path();
    if (fill) {
      g.fillStyle = fill;
      g.fill();
    }
    g.lineWidth = lw;
    g.strokeStyle = INK;
    g.stroke();
  };
  const rect = (x: number, y: number, rw: number, rh: number, fill: string, lw = 3) => shape(() => g.rect(x, y, rw, rh), fill, lw);
  const arch = (x: number, y: number, aw: number, ah: number, fill: string, lw = 2.5) =>
    shape(() => {
      g.moveTo(x, y + ah);
      g.lineTo(x, y + aw / 2);
      g.arc(x + aw / 2, y + aw / 2, aw / 2, Math.PI, 0);
      g.lineTo(x + aw, y + ah);
      g.closePath();
    }, fill, lw);
  const flag = (x: number, y: number, tall: number) => {
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x, y - tall);
    g.lineWidth = 2;
    g.strokeStyle = INK;
    g.stroke();
    shape(() => {
      g.moveTo(x, y - tall);
      g.lineTo(x + tall * 0.75, y - tall * 0.78);
      g.lineTo(x, y - tall * 0.55);
      g.closePath();
    }, ORG, 2);
  };
  const dome = (x: number, base: number, dw: number, dh: number, fill: string, stripes: string | null, tall = 22) => {
    const path = () => {
      g.moveTo(x - dw / 2, base);
      g.bezierCurveTo(x - dw * 0.78, base - dh * 0.4, x - dw * 0.3, base - dh * 0.72, x, base - dh);
      g.bezierCurveTo(x + dw * 0.3, base - dh * 0.72, x + dw * 0.78, base - dh * 0.4, x + dw / 2, base);
      g.closePath();
    };
    shape(path, fill);
    if (stripes) {
      g.save();
      g.beginPath();
      path();
      g.clip();
      g.strokeStyle = stripes;
      g.lineWidth = 2.5;
      for (const f of [-0.28, 0, 0.28]) {
        g.beginPath();
        g.moveTo(x + f * dw, base);
        g.quadraticCurveTo(x + f * dw * 1.1, base - dh * 0.5, x, base - dh);
        g.stroke();
      }
      g.restore();
      shape(path, null);
    }
    // Kalash finial, then the flag.
    shape(() => g.arc(x, base - dh - 4, 4, 0, Math.PI * 2), YEL, 1.5);
    flag(x, base - dh - 8, tall);
  };
  const band = (x: number, y: number, bw: number, bh: number) => {
    rect(x, y, bw, bh, RED, 2);
    g.fillStyle = YEL;
    for (let k = x + 6; k < x + bw - 3; k += 9) {
      g.beginPath();
      g.arc(k, y + bh / 2, Math.min(2.6, bh / 3), 0, Math.PI * 2);
      g.fill();
    }
  };
  const kiosk = (x: number, base: number, kw: number) => {
    // A small domed kiosk (chhatri) on the roof: two posts, a slab, a dome.
    rect(x - kw / 2, base - kw * 0.55, kw * 0.16, kw * 0.55, WHITE, 2);
    rect(x + kw / 2 - kw * 0.16, base - kw * 0.55, kw * 0.16, kw * 0.55, WHITE, 2);
    rect(x - kw / 2 - 2, base - kw * 0.55 - 5, kw + 4, 5, PNK, 2);
    dome(x, base - kw * 0.55 - 5, kw * 0.82, kw * 0.75, WHITE, null, 0);
  };

  // Sky: the sun with a face (top left), the moon (top right), two parrots.
  const sun = (x: number, y: number) => {
    for (let i = 0; i < 16; i += 1) {
      const a = (i / 16) * Math.PI * 2;
      shape(() => {
        g.moveTo(x + Math.cos(a - 0.16) * 30, y + Math.sin(a - 0.16) * 30);
        g.lineTo(x + Math.cos(a) * 50, y + Math.sin(a) * 50);
        g.lineTo(x + Math.cos(a + 0.16) * 30, y + Math.sin(a + 0.16) * 30);
        g.closePath();
      }, i % 2 ? YEL : ORG, 2);
    }
    shape(() => g.arc(x, y, 31, 0, Math.PI * 2), RED);
    // Fish-shaped eyes, a nose, a smile.
    g.fillStyle = WHITE;
    g.strokeStyle = INK;
    g.lineWidth = 2;
    for (const s of [-1, 1]) {
      g.beginPath();
      g.ellipse(x + s * 11, y - 6, 7, 4, 0, 0, Math.PI * 2);
      g.fill();
      g.stroke();
      g.beginPath();
      g.arc(x + s * 11, y - 6, 2.2, 0, Math.PI * 2);
      g.fillStyle = INK;
      g.fill();
      g.fillStyle = WHITE;
    }
    g.beginPath();
    g.moveTo(x, y - 2);
    g.lineTo(x - 3, y + 6);
    g.lineTo(x + 2, y + 7);
    g.moveTo(x - 10, y + 13);
    g.quadraticCurveTo(x, y + 20, x + 10, y + 13);
    g.stroke();
  };
  // In the open sky between the end towers' domes and the middle one.
  sun(162, 122);
  shape(() => crescent(g, 346, 104, 27, 13, 23, 0.95), WHITE, 2.5);
  const parrot = (x: number, y: number, s: number) => {
    g.save();
    g.translate(x, y);
    g.scale(s, 1);
    shape(() => {
      g.moveTo(-16, 4);
      g.lineTo(-34, 14);
      g.lineTo(-30, 2);
      g.closePath();
    }, GRN, 2);
    shape(() => g.ellipse(0, 0, 17, 9, -0.2, 0, Math.PI * 2), GRN, 2);
    shape(() => g.ellipse(-2, 0, 10, 5, -0.2, 0, Math.PI * 2), YEL, 1.5);
    shape(() => g.arc(15, -6, 7, 0, Math.PI * 2), GRN, 2);
    shape(() => {
      g.moveTo(20, -8);
      g.quadraticCurveTo(28, -6, 22, 0);
      g.closePath();
    }, RED, 1.5);
    g.beginPath();
    g.arc(16, -7, 1.6, 0, Math.PI * 2);
    g.fillStyle = INK;
    g.fill();
    g.restore();
  };
  // Two parrots face to face over the middle dome.
  parrot(232, 64, 1);
  parrot(300, 64, -1);

  // The temple.
  const base = 470;
  // Raised plinth and the steps up to the gate.
  rect(72, base, 368, 18, '#e9d2a1');
  shape(() => {
    g.moveTo(214, base + 18);
    g.lineTo(298, base + 18);
    g.lineTo(314, base + 46);
    g.lineTo(198, base + 46);
    g.closePath();
  }, '#efdfbd');
  g.lineWidth = 2;
  for (const t of [0.33, 0.66]) {
    g.beginPath();
    g.moveTo(214 - 16 * t, base + 18 + 28 * t);
    g.lineTo(298 + 16 * t, base + 18 + 28 * t);
    g.stroke();
  }
  // The long front: two storeys of arched windows, a patterned cornice, kiosks on the roof.
  rect(96, 344, 320, base - 344, WHITE);
  band(96, 336, 320, 9);
  const cols = [132, 160, 186];
  cols.forEach((x, i) => {
    for (const cx of [x, 512 - x]) {
      arch(cx - 9, 362, 18, 28, i % 2 ? PNK : BLU);
      arch(cx - 10, 410, 20, 50, i % 2 ? GRN : BLU);
    }
  });
  band(96, 398, 320, 6);
  for (const x of [148, 364]) kiosk(x, 336, 30);
  // The gate: the tall middle block, the great arched door, a balcony window, the dome.
  rect(204, 262, 104, base - 262, WHITE);
  band(204, 254, 104, 9);
  arch(224, 372, 64, base - 372, RED);
  arch(233, 384, 46, base - 384, '#7b1b1f', 2);
  g.fillStyle = YEL;
  g.beginPath();
  g.arc(256, 404, 4, 0, Math.PI * 2);
  g.fill();
  shape(() => {
    g.moveTo(232, 300);
    g.quadraticCurveTo(256, 284, 280, 300);
    g.closePath();
  }, PNK, 2);
  arch(240, 302, 32, 48, BLU);
  rect(236, 350, 40, 6, YEL, 2);
  band(204, 362, 104, 6);
  for (const x of [216, 296]) kiosk(x, 254, 22);
  rect(220, 240, 72, 14, PNK, 2.5);
  dome(256, 240, 84, 86, WHITE, ORG, 30);
  // The towers at each end, taller than the front, each under a dome on a pillared gallery.
  for (const x of [96, 416]) {
    rect(x - 26, 214, 52, base - 214, WHITE);
    band(x - 26, 292, 52, 7);
    band(x - 26, 372, 52, 7);
    arch(x - 9, 236, 18, 40, GRN);
    arch(x - 9, 314, 18, 44, BLU);
    arch(x - 10, 396, 20, 58, PNK);
    rect(x - 31, 204, 62, 10, RED, 2.5);
    for (const p of [-26, -9, 4, 21]) rect(x + p, 176, 5, 28, WHITE, 2);
    rect(x - 31, 170, 62, 7, PNK, 2.5);
    dome(x, 170, 58, 62, WHITE, ORG, 24);
  }

  // A round tree either side of the steps.
  for (const x of [150, 362]) {
    rect(x - 4, base + 14, 8, 30, '#8a5a2b', 2);
    shape(() => g.arc(x, base + 4, 26, 0, Math.PI * 2), GRN);
    g.strokeStyle = INK;
    g.lineWidth = 1.5;
    for (let k = 0; k < 6; k += 1) {
      const a = (k / 6) * Math.PI * 2 + 0.3;
      g.beginPath();
      g.moveTo(x, base + 4);
      g.lineTo(x + Math.cos(a) * 20, base + 4 + Math.sin(a) * 20);
      g.stroke();
    }
    for (let k = 0; k < 5; k += 1) {
      g.beginPath();
      g.arc(x - 14 + k * 7, base - 14 + (k % 2) * 30, 3, 0, Math.PI * 2);
      g.fillStyle = k % 2 ? RED : YEL;
      g.fill();
    }
  }
  // The lawn, the pond, the pair of fish.
  rect(46, base + 46, w - 92, 24, GRN, 3);
  for (let x = 60; x < w - 50; x += 22) {
    g.beginPath();
    g.arc(x, base + 58, 3.5, 0, Math.PI * 2);
    g.fillStyle = x % 44 < 22 ? RED : YEL;
    g.fill();
  }
  rect(46, base + 70, w - 92, h - 46 - base - 70, BLU, 3);
  g.strokeStyle = '#9cc6ef';
  g.lineWidth = 2;
  for (let row = 0; row < 3; row += 1) {
    const y = base + 82 + row * 14;
    g.beginPath();
    for (let x = 52; x < w - 52; x += 16) {
      g.moveTo(x, y);
      g.quadraticCurveTo(x + 4, y - 5, x + 8, y);
    }
    g.stroke();
  }
  const fish = (x: number, y: number, dir: number) => {
    g.save();
    g.translate(x, y);
    g.scale(dir, 1);
    shape(() => {
      g.moveTo(-34, 0);
      g.lineTo(-48, -11);
      g.lineTo(-46, 0);
      g.lineTo(-48, 11);
      g.closePath();
    }, ORG, 2);
    shape(() => {
      g.moveTo(-36, 0);
      g.quadraticCurveTo(-6, -22, 24, -2);
      g.quadraticCurveTo(28, 0, 24, 2);
      g.quadraticCurveTo(-6, 22, -36, 0);
      g.closePath();
    }, YEL, 2.5);
    g.strokeStyle = RED;
    g.lineWidth = 1.6;
    for (let k = -18; k < 10; k += 7) {
      g.beginPath();
      g.arc(k, 0, 6, -Math.PI / 2, Math.PI / 2);
      g.stroke();
    }
    shape(() => g.arc(14, -3, 4, 0, Math.PI * 2), WHITE, 1.5);
    g.beginPath();
    g.arc(15, -3, 1.8, 0, Math.PI * 2);
    g.fillStyle = INK;
    g.fill();
    g.restore();
  };
  fish(206, h - 74, 1);
  fish(306, h - 74, -1);
  g.restore();
}
