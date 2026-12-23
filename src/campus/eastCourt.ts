// The cafeteria and auditorium complex east of the academic blocks (IOE Pashchimanchal Campus, Pokhara), as filmed
// on the campus tour (1:48-2:22): the map's one U-shaped outline round a stone-paved court, open to the north.
//
// The court's three sides are grilled verandahs: square piers of grey coursed stone carry a deep concrete beam,
// moss-streaked black and olive by the monsoons, in front of a wall painted brick red to the sill, a cream band, and
// steel grilles between the piers up to a strip of yellow. On the west side, where the verandah meets the north wing,
// five steps climb to a passage closed by a grille gate under a taller beam. Behind the west verandah stands the
// WRC Auditorium: a gabled hall (ridge east-west, nearer its north side, as the drone survey measured) whose east
// gable shows over the verandah roof, a panel of grey stone and a band of clerestory glass on a yellow ledge, framed
// by heavy yellow bargeboards. The south wing (NESS, the MSC hostel rooms) has a low hipped roof of grey sheets that
// overhangs its verandah. The east wing is the CAFETERIA, its front on the road to the east: grey stone between
// yellow corner piers, two maroon doors up three steps, a big drinks-and-snacks board between them, a white-framed
// window, a deep cream hood lettered CAFETERIA in blue wrapping its corners, and over it a set-back upper storey
// with three windows of three panes under a flat slab. The other walls are yellow with grey stone under the windows.
//
// world.ts builds the walls (interior.ts their openings and the inside: the cafeteria and the auditorium are story
// rooms) and sends their outside faces here (walls), cut per bay and laid on a bay atlas; build() adds the rest.
// The real Coca-Cola board and the canteen operator's banner are a generic board here.

import * as THREE from 'three';
import { GeoBuilder } from '../render/geoBuilder.ts';
import { TILE_M, loadSurface, surfaceMaterial } from '../render/textureLibrary.ts';
import { surfaceOf, worldTex, type WorldLayer } from '../render/worldTex.ts';
import type { CustomExterior, ExteriorCtx } from './customExteriors.ts';
import { box, face, grow, hipRoof, placed, slab } from './exteriorKit.ts';
import type { Pt } from './geo.ts';
import type { ShellBuilders } from './interior.ts';

const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0);

/** Paint as filmed on an overcast day (sRGB, lifted from the video's underexposed walls). */
const PAINT = {
  yellow: '#d9c584',
  yellowHall: '#dcd69c',
  cream: '#d6cfb3',
  red: '#9c3a2f',
  concrete: '#a8a497',
  frame: '#e9e7de',
  door: '#4b1e17',
  doorFrame: '#3a2a22',
  step: '#9b988f',
  slab: '#9d998e',
  roofGrey: '#77766e',
  roofHall: '#6a6a64',
  hood: '#d6c78f',
  pot: '#9a5a3a',
  leaf: '#4f7a34',
  board: '#2f4a32',
  steel: '#3a3a36',
  pave: '#a9ad98',
};
const C = Object.fromEntries(Object.entries(PAINT).map(([k, v]) => [k, new THREE.Color(v)])) as Record<keyof typeof PAINT, THREE.Color>;

// ------------------------------------------------------------------ where things are (world x, z)

/** The auditorium's gabled hall over the west wing: its ends, its eaves (north and south) and the ridge. */
const HALL = { x0: 133.15, x1: 145.3, zN: 53.6, zS: 71.6, zR: 60.2, rise: 3.6 };
/** The south wing's hipped roof (its rectangle; the eaves overhang it by SOUTH_OVER). */
const SOUTH = { x0: 137.6, x1: 163.2, z0: 73.7, z1: 82.5, rise: 1.3 };
const SOUTH_OVER = 0.95;
/** The cafeteria's upper storey (set in from the wing's walls) and its height over the wall top. */
const UPPER = { x0: 163.4, x1: 180.7, z0: 54.6, z1: 65.15, h: 2.0 };
/** The court's paving. */
const COURT: Pt[] = [[147.5, 49.6], [158.95, 49.6], [158.95, 73.55], [147.5, 73.55]];

// ------------------------------------------------------------------ the bay atlas

/** Rows of the bay atlas (one bay by one storey each). */
const R = { ver: 0, gate: 1, stone: 2, cafeWin: 3, cafeSide: 4, gen: 5 } as const;
const ROWS = 6;
const PX = 256;
/** interior.ts's window opening in a bay (px; y down from the storey's top). */
const O = { x0: 52, x1: 204, y0: 54, y1: 172 };

type Zone = 'front' | 'ver' | 'verS' | 'cafe' | 'gen';

/** Which kind of wall a face is, by its outward normal and where it stands. */
function zoneOf(n: THREE.Vector3, m: THREE.Vector3): Zone {
  if (n.x > 0.9 && m.x > 179) return 'front';
  if (n.x > 0.9 && m.x > 145.5 && m.x < 149 && m.z > 49 && m.z < 74.5) return 'ver';
  if (n.z < -0.9 && m.z > 72.5 && m.z < 75 && m.x > 145.5 && m.x < 160) return 'verS';
  if (n.x < -0.9 && m.x > 157.5 && m.x < 160.5 && m.z > 52 && m.z < 75) return 'ver';
  if (m.x > 159.5 && m.z < 67 && Math.abs(n.z) > 0.9) return 'cafe';
  return 'gen';
}

/** The atlas row for one bay of a wall. */
function rowOf(n: THREE.Vector3, m: THREE.Vector3): number {
  const z = zoneOf(n, m);
  if (z === 'front') return m.z > 62.6 ? R.cafeWin : R.stone;
  if (z === 'ver' && n.x > 0.9 && m.z > 53.9 && m.z < 57.3) return R.gate;
  if (z === 'ver' || z === 'verS') return R.ver;
  if (z === 'cafe') return R.cafeSide;
  return R.gen;
}

/**
 * Wall faces re-laid on the atlas: each quad as world.ts and interior.ts emit them (a bottom, b top, c top, d bottom;
 * u in bays along the wall, v in storeys) is cut at every bay line, and each bay's v moved into the row rowOf picks
 * for it. The window openings stay where interior.ts cut them: every row keeps its window (or covers it) in place.
 */
class BayAtlas extends GeoBuilder {
  override quad(a: number, b: number, c: number, d: number): void {
    const P = (i: number) => new V3(this.pos[i * 3], this.pos[i * 3 + 1], this.pos[i * 3 + 2]);
    const Cl = (i: number) => new THREE.Color(this.col[i * 3], this.col[i * 3 + 1], this.col[i * 3 + 2]);
    const v0 = this.uv[a * 2 + 1];
    const v1 = this.uv[b * 2 + 1];
    const u0 = this.uv[a * 2];
    const u1 = this.uv[d * 2];
    const n = new V3(this.nor[a * 3], this.nor[a * 3 + 1], this.nor[a * 3 + 2]);
    if (!(v1 - v0 > 1e-5) || !(Math.abs(u1 - u0) > 1e-5)) {
      super.quad(a, b, c, d);
      return;
    }
    const wa = this.wind[a];
    const cuts = [u0];
    for (let k = Math.floor(Math.min(u0, u1) + 1e-5) + 1; k < Math.max(u0, u1) - 1e-5; k += 1) cuts.push(k);
    cuts.push(u1);
    if (u1 < u0) cuts.sort((p, q) => q - p);
    for (let i = 0; i + 1 < cuts.length; i += 1) {
      const ta = (cuts[i] - u0) / (u1 - u0);
      const tb = (cuts[i + 1] - u0) / (u1 - u0);
      const A0 = P(a).lerp(P(d), ta);
      const A1 = P(b).lerp(P(c), ta);
      const B1 = P(b).lerp(P(c), tb);
      const B0 = P(a).lerp(P(d), tb);
      const mid = A0.clone().add(A1).add(B1).add(B0).multiplyScalar(0.25);
      // (One storey: v runs 0..1 within it, or a part of it over a doorway.)
      const row = rowOf(n, mid);
      const vv = (s: number) => (row + 0.003 + Math.min(1, Math.max(0, s - Math.floor(v0 + 1e-5))) * 0.994) / ROWS;
      const ids = [
        this.vert(A0, n, cuts[i], vv(v0), 1, wa, Cl(a).lerp(Cl(d), ta)),
        this.vert(A1, n, cuts[i], vv(v1), 1, wa, Cl(b).lerp(Cl(c), ta)),
        this.vert(B1, n, cuts[i + 1], vv(v1), 1, wa, Cl(b).lerp(Cl(c), tb)),
        this.vert(B0, n, cuts[i + 1], vv(v0), 1, wa, Cl(a).lerp(Cl(d), tb)),
      ];
      super.quad(ids[0], ids[1], ids[2], ids[3]);
    }
  }
}

/** A small seeded random number generator (the same streaks and stones every visit). */
function rand(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface Painter {
  g: CanvasRenderingContext2D;
  /** Canvas y of a height over the floor (m), in the row starting at canvas y `top`. */
  y: (h: number) => number;
  top: number;
  /** Painting the mask (R stone, G brick) rather than the colours. */
  mask: boolean;
  see: boolean;
}

/** Fill a rectangle with a colour, or with a mask value. */
function fill(p: Painter, x: number, y0: number, w: number, y1: number, col: string, mask: string = '#000000'): void {
  p.g.fillStyle = p.mask ? mask : col;
  p.g.fillRect(x, y0, w, y1 - y0);
}

/** Glass behind a frame (painted, or cut out where interior.ts glazed the opening). */
function pane(p: Painter, x: number, y0: number, w: number, y1: number, open: boolean): void {
  if (p.mask) {
    fill(p, x, y0, w, y1, '', '#000000');
    return;
  }
  if (open && p.see) {
    p.g.clearRect(x, y0, w, y1 - y0);
    return;
  }
  const gr = p.g.createLinearGradient(x, y0, x + w * 0.4, y1);
  gr.addColorStop(0, '#8d979b');
  gr.addColorStop(0.5, '#5f686c');
  gr.addColorStop(1, '#454c4f');
  p.g.fillStyle = gr;
  p.g.fillRect(x, y0, w, y1 - y0);
}

/** A window frame round the opening and its panes (nx by ny), the opening's own panes open. */
function windowIn(p: Painter, frame: string, x0: number, y0: number, x1: number, y1: number, nx: number, ny: number, bar = 4): void {
  fill(p, x0, y0, x1 - x0, y1, frame);
  const pw = (O.x1 - O.x0 - bar * (nx - 1)) / nx;
  const ph = (O.y1 - O.y0 - bar * (ny - 1)) / ny;
  for (let i = 0; i < nx; i += 1) {
    for (let j = 0; j < ny; j += 1) {
      const x = O.x0 + i * (pw + bar);
      const y = O.y0 + j * (ph + bar);
      pane(p, Math.round(x), p.top + Math.round(y), Math.round(pw), p.top + Math.round(y + ph), true);
    }
  }
}

/** Steel grille bars over a band (vertical bars, three rails), over whatever is under it. */
function grille(p: Painter, x0: number, x1: number, y0: number, y1: number): void {
  if (p.mask) return;
  const g = p.g;
  g.fillStyle = PAINT.steel;
  for (let x = x0 + 3; x < x1 - 1; x += 9) g.fillRect(x, y0, 2, y1 - y0);
  for (const f of [0, 0.5, 1]) g.fillRect(x0, Math.round(y0 + (y1 - y0 - 3) * f), x1 - x0, 3);
  // A diamond lattice in the middle band, as the grilles have.
  g.strokeStyle = PAINT.steel;
  g.lineWidth = 1.5;
  const ym = (y0 + y1) / 2;
  const hh = (y1 - y0) * 0.22;
  for (let x = x0; x < x1; x += 18) {
    g.beginPath();
    g.moveTo(x, ym - hh);
    g.lineTo(x + 9, ym);
    g.lineTo(x, ym + hh);
    g.moveTo(x + 18, ym - hh);
    g.lineTo(x + 9, ym);
    g.lineTo(x + 18, ym + hh);
    g.stroke();
  }
}

/** One bay of each kind, into its row (see: the opening's panes cut out; mask: R stone, G brick). */
function paintRow(p: Painter, row: number): void {
  const { g, y, top } = p;
  const B = top + PX;
  switch (row) {
    case R.ver: {
      // Beam zone, yellow strip, the grille band (dark verandah behind it outside the opening), cream band, dado.
      fill(p, 0, top, PX, y(3.9), PAINT.concrete);
      fill(p, 0, y(3.9), PX, top + O.y0, PAINT.yellow);
      fill(p, 0, top + O.y0, PX, top + O.y1, '#5b5131');
      if (!p.mask) {
        const gr = g.createLinearGradient(0, top + O.y0, 0, top + O.y1);
        gr.addColorStop(0, '#4a4230');
        gr.addColorStop(1, '#6e6444');
        g.fillStyle = gr;
        g.fillRect(0, top + O.y0, PX, O.y1 - O.y0);
      }
      // (The opening stays covered: from the court the grilles show the dark verandah behind them, as filmed, not
      // the rooms' curtains. From inside, the window still looks out: the face is one-sided.)
      grille(p, 0, PX, top + O.y0, top + O.y1);
      fill(p, 0, top + O.y1, PX, y(1.3), PAINT.cream);
      fill(p, 0, y(1.3), PX, B, PAINT.red, '#00ff00');
      if (!p.mask) {
        // Grime splashed up the dado's foot, and the band's shadow.
        const gr = g.createLinearGradient(0, B - 30, 0, B);
        gr.addColorStop(0, 'rgba(40,30,20,0)');
        gr.addColorStop(1, 'rgba(40,30,20,0.45)');
        g.fillStyle = gr;
        g.fillRect(0, B - 30, PX, 30);
        g.fillStyle = 'rgba(0,0,0,0.25)';
        g.fillRect(0, y(1.3), PX, 2);
      }
      break;
    }
    case R.gate: {
      // The passage behind its gate: dark, its yellow walls running back, light at the far end.
      fill(p, 0, top, PX, y(3.9), PAINT.concrete);
      if (!p.mask) {
        g.fillStyle = '#17150f';
        g.fillRect(0, y(3.9), PX, B - y(3.9));
        g.fillStyle = '#5d5636';
        g.beginPath();
        g.moveTo(0, y(3.9));
        g.lineTo(70, y(3.0));
        g.lineTo(70, y(0.6));
        g.lineTo(0, B);
        g.fill();
        g.beginPath();
        g.moveTo(PX, y(3.9));
        g.lineTo(PX - 70, y(3.0));
        g.lineTo(PX - 70, y(0.6));
        g.lineTo(PX, B);
        g.fill();
        g.fillStyle = '#2a2719';
        g.fillRect(70, y(0.6), PX - 140, B - y(0.6));
        const gl = g.createRadialGradient(PX / 2, y(1.6), 4, PX / 2, y(1.6), 40);
        gl.addColorStop(0, 'rgba(190,200,170,0.95)');
        gl.addColorStop(1, 'rgba(190,200,170,0)');
        g.fillStyle = gl;
        g.fillRect(PX / 2 - 26, y(2.6), 52, y(0.6) - y(2.6));
      }
      // The gate over its left half.
      grille(p, 8, 120, y(2.4), B - 4);
      if (!p.mask) {
        g.fillStyle = PAINT.steel;
        g.fillRect(8, y(2.4), 4, B - y(2.4));
        g.fillRect(116, y(2.4), 4, B - y(2.4));
      }
      break;
    }
    case R.stone: {
      fill(p, 0, top, PX, B, '#8e8b83', '#ff0000');
      break;
    }
    case R.cafeWin: {
      fill(p, 0, top, PX, B, '#8e8b83', '#ff0000');
      windowIn(p, PAINT.frame, O.x0 - 10, top + O.y0 - 8, O.x1 + 10, top + O.y1 + 8, 2, 2, 5);
      break;
    }
    case R.cafeSide: {
      fill(p, 0, top, PX, y(1.3), PAINT.yellow);
      fill(p, 0, y(1.3), PX, B, '#8e8b83', '#ff0000');
      windowIn(p, PAINT.frame, O.x0 - 8, top + O.y0 - 7, O.x1 + 8, top + O.y1 + 7, 3, 2, 4);
      break;
    }
    default: {
      // Yellow wall, a grey stone panel under a yellow-trimmed window, a cream sill.
      fill(p, 0, top, PX, B, PAINT.yellow);
      fill(p, 26, top + O.y1 + 10, PX - 52, y(0.15), '#8e8b83', '#ff0000');
      fill(p, O.x0 - 14, top + O.y0 - 12, O.x1 - O.x0 + 28, top + O.y1 + 12, '#c9ad57');
      windowIn(p, PAINT.frame, O.x0 - 6, top + O.y0 - 5, O.x1 + 6, top + O.y1 + 5, 3, 2, 4);
      fill(p, O.x0 - 18, top + O.y1 + 10, O.x1 - O.x0 + 36, top + O.y1 + 16, PAINT.cream);
      break;
    }
  }
}

/** The atlas (colours, for `see` or not) or its mask, for a storey H metres tall. */
function atlas(H: number, see: boolean, mask: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = PX;
  c.height = PX * ROWS;
  const g = c.getContext('2d')!;
  for (let r = 0; r < ROWS; r += 1) {
    const top = (ROWS - 1 - r) * PX;
    const y = (h: number) => top + Math.round(PX * (1 - h / H));
    paintRow({ g, y, top, mask, see }, r);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = mask ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** The verandah beam's concrete, streaked black and olive from the top (4 m along by the beam's depth). */
function mossTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const g = c.getContext('2d')!;
  const r = rand(77);
  g.fillStyle = '#aeaa9b';
  g.fillRect(0, 0, 512, 128);
  // A dark olive wash over most of it, heaviest along the top where the rain runs off the roof.
  const wash = g.createLinearGradient(0, 0, 0, 128);
  wash.addColorStop(0, 'rgba(48,50,30,0.55)');
  wash.addColorStop(0.6, 'rgba(60,62,38,0.3)');
  wash.addColorStop(1, 'rgba(60,62,38,0.15)');
  g.fillStyle = wash;
  g.fillRect(0, 0, 512, 128);
  for (let k = 0; k < 220; k += 1) {
    const x = r() * 512;
    const w = 2 + r() * 18;
    const len = 20 + r() * 108;
    const a = 0.25 + r() * 0.55;
    const gr = g.createLinearGradient(0, 0, 0, len);
    const col = r() < 0.5 ? '38,40,24' : '62,64,38';
    gr.addColorStop(0, `rgba(${col},${a})`);
    gr.addColorStop(1, `rgba(${col},0)`);
    g.fillStyle = gr;
    for (const ox of [0, -512, 512]) g.fillRect(x + ox, 0, w, len);
  }
  for (let k = 0; k < 50; k += 1) {
    const x = r() * 512;
    const y = r() * 128;
    const rr = 4 + r() * 14;
    g.fillStyle = `rgba(${r() < 0.5 ? '45,50,28' : '90,92,60'},${0.2 + r() * 0.3})`;
    g.beginPath();
    g.ellipse(x, y, rr * 1.6, rr, 0, 0, Math.PI * 2);
    g.fill();
  }
  // The drip edge along the bottom.
  const gb = g.createLinearGradient(0, 100, 0, 128);
  gb.addColorStop(0, 'rgba(30,30,20,0)');
  gb.addColorStop(1, 'rgba(30,30,20,0.5)');
  g.fillStyle = gb;
  g.fillRect(0, 100, 512, 28);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/**
 * The signs: the hood's CAFETERIA in blue capitals on cream (top half), and the board between the doors (bottom
 * half): a snacks panel and a red cold-drinks panel over a white strip, generic in place of the real brand's.
 */
function signTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 512;
  const g = c.getContext('2d')!;
  g.fillStyle = PAINT.hood;
  g.fillRect(0, 0, 1024, 256);
  g.fillStyle = '#1f3b8c';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = '900 178px "Arial Black", "Segoe UI", Arial, sans-serif';
  g.fillText('CAFETERIA', 512, 134, 980);
  g.fillStyle = 'rgba(255,255,255,0.35)';
  g.fillText('CAFETERIA', 509, 131, 980);
  g.fillStyle = '#1f3b8c';
  g.fillText('CAFETERIA', 512, 134, 980);
  // The board.
  const y0 = 256;
  g.fillStyle = '#f2f0ea';
  g.fillRect(0, y0, 1024, 256);
  g.fillStyle = '#2b2622';
  g.fillRect(8, y0 + 8, 488, 168);
  const food = g.createLinearGradient(8, y0 + 8, 496, y0 + 176);
  food.addColorStop(0, '#5a3a22');
  food.addColorStop(1, '#2b1d14');
  g.fillStyle = food;
  g.fillRect(8, y0 + 8, 488, 168);
  // Plates of momo and chowmein.
  for (const [x, y, rr, col] of [[150, y0 + 120, 48, '#efe7d6'], [300, y0 + 118, 42, '#efe7d6'], [420, y0 + 128, 36, '#d9c79a']] as [number, number, number, string][]) {
    g.fillStyle = col;
    g.beginPath();
    g.ellipse(x, y, rr * 1.3, rr * 0.55, 0, 0, Math.PI * 2);
    g.fill();
    g.fillStyle = '#c98b4a';
    g.beginPath();
    g.ellipse(x, y - 6, rr * 0.8, rr * 0.3, 0, 0, Math.PI * 2);
    g.fill();
  }
  g.fillStyle = '#ffffff';
  g.textAlign = 'left';
  g.font = '700 40px "Segoe UI", Arial, sans-serif';
  g.fillText('MOMO • TEA', 28, y0 + 46);
  g.fillText('SNACKS', 28, y0 + 88);
  g.fillStyle = '#c8202a';
  g.fillRect(504, y0 + 8, 512, 168);
  g.fillStyle = '#ffffff';
  g.textAlign = 'center';
  g.font = 'italic 700 74px Georgia, "Times New Roman", serif';
  g.fillText('Cold Drinks', 760, y0 + 92, 480);
  g.fillStyle = '#c8202a';
  g.font = '800 58px "Segoe UI", Arial, sans-serif';
  g.fillText('CAMPUS CANTEEN', 512, y0 + 218, 960);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ------------------------------------------------------------------ materials

type Key = 'paint' | 'stone' | 'beam' | 'roof' | 'glass' | 'sign' | 'pave';
type Mats = Record<Key | 'see' | 'facade', THREE.Material>;

/** The stone: rough_block_wall laid a little larger than its TILE_M (blocks of 30-45 cm), tinted from the scan's tan to grey. */
const STONE_TINT = new THREE.Color().setRGB(1.12, 1.24, 1.5, THREE.LinearSRGBColorSpace);

function materials(H: number): Mats {
  const seeMap = atlas(H, true, false);
  const facMap = atlas(H, false, false);
  const mask = atlas(H, false, true);
  const see = new THREE.MeshStandardMaterial({ map: seeMap, vertexColors: true, roughness: 1, alphaTest: 0.5 });
  const facade = new THREE.MeshStandardMaterial({ map: facMap, vertexColors: true, roughness: 1 });
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 });
  const stone = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  const beam = new THREE.MeshStandardMaterial({ map: mossTexture(), vertexColors: true, roughness: 0.95 });
  const roof = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.2, side: THREE.DoubleSide });
  const glass = new THREE.MeshStandardMaterial({ color: '#3c464c', roughness: 0.12, metalness: 0.5 });
  const sign = new THREE.MeshStandardMaterial({ map: signTexture(), roughness: 0.6 });
  const pave = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  void Promise.all([loadSurface('rough_block_wall'), loadSurface('red_brick'), loadSurface('painted_concrete')]).then(([rb, br, pc]) => {
    const stoneL: WorldLayer = { surface: surfaceOf(rb), scale: TILE_M.rough_block_wall * 1.25, mode: 'replace', tint: STONE_TINT, relief: 0.6 };
    const brick: WorldLayer = { surface: surfaceOf(br), scale: TILE_M.red_brick, mode: 'detail', albedo: 0.45, relief: 0.45 };
    const grain: WorldLayer = { surface: surfaceOf(pc), scale: TILE_M.painted_concrete, mode: 'detail', albedo: 0.3, relief: 0.35 };
    const masked = [{ ...stoneL, weight: 'wtM.r' }, { ...brick, weight: 'wtM.g' }, { ...grain, weight: 'clamp( 1.0 - wtM.r - wtM.g, 0.0, 1.0 )' }];
    worldTex(see, { key: 'eastcourt-see', normals: true, maskTex: mask, layers: masked });
    worldTex(facade, { key: 'eastcourt-facade', normals: true, maskTex: mask, layers: masked });
    worldTex(stone, { key: 'eastcourt-stone', normals: true, layers: [stoneL] });
    worldTex(paint, { key: 'eastcourt-paint', normals: true, layers: [grain] });
    worldTex(beam, { key: 'eastcourt-beam', normals: true, layers: [{ ...grain, albedo: 0.2 }] });
  });
  void surfaceMaterial('corrugated_iron', { vertexColors: true, side: THREE.DoubleSide }).then((m) => {
    roof.copy(m);
    roof.needsUpdate = true;
  });
  void surfaceMaterial('stone_tiles_02', { vertexColors: true }).then((m) => {
    pave.copy(m);
    pave.needsUpdate = true;
  });
  return { see, facade, paint, stone, beam, roof, glass, sign, pave };
}

// ------------------------------------------------------------------ an edge's frame

/** A wall of the outline: s along it from `a`, t out of it (outward), boxes and colliders in those terms. */
class Wall {
  readonly a: Pt;
  readonly b: Pt;
  readonly len: number;
  readonly u: Pt;
  readonly n: Pt;
  readonly ry: number;

  constructor(a: Pt, b: Pt) {
    this.a = a;
    this.b = b;
    this.len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    this.u = [(b[0] - a[0]) / this.len, (b[1] - a[1]) / this.len];
    this.n = [this.u[1], -this.u[0]];
    this.ry = Math.atan2(-this.u[1], this.u[0]);
  }

  xz(s: number, t: number): Pt {
    return [this.a[0] + this.u[0] * s + this.n[0] * t, this.a[1] + this.u[1] * s + this.n[1] * t];
  }

  at(s: number, t: number, y: number): THREE.Vector3 {
    const [x, z] = this.xz(s, t);
    return new V3(x, y, z);
  }

  s(p: Pt): number {
    return (p[0] - this.a[0]) * this.u[0] + (p[1] - this.a[1]) * this.u[1];
  }

  box(g: GeoBuilder, col: THREE.Color, s0: number, s1: number, t0: number, t1: number, y0: number, y1: number): void {
    if (s1 - s0 < 1e-3 || Math.abs(t1 - t0) < 1e-3 || y1 - y0 < 1e-3) return;
    const [x, z] = this.xz((s0 + s1) / 2, (t0 + t1) / 2);
    box(g, placed(x, (y0 + y1) / 2, z, this.ry), s1 - s0, y1 - y0, Math.abs(t1 - t0), col);
  }

  solid(ctx: ExteriorCtx, s0: number, s1: number, t0: number, t1: number, y0: number, y1: number): void {
    if (s1 - s0 < 0.02 || y1 - y0 < 0.02 || Math.abs(t1 - t0) < 0.02) return;
    const [x, z] = this.xz((s0 + s1) / 2, (t0 + t1) / 2);
    ctx.physics.tag(ctx.physics.addBox({ x, y: (y0 + y1) / 2, z, hx: (s1 - s0) / 2, hy: (y1 - y0) / 2, hz: Math.abs(t1 - t0) / 2, rotY: this.ry }), 'rock');
  }
}

/** The outline's edge nearest a point whose outward normal is close to `n`. */
function edgeAt(pts: Pt[], p: Pt, n: Pt): Wall | null {
  let best: Wall | null = null;
  let bestD = 3;
  for (let i = 0; i < pts.length; i += 1) {
    const w = new Wall(pts[i], pts[(i + 1) % pts.length]);
    if (w.len < 1 || w.n[0] * n[0] + w.n[1] * n[1] < 0.9) continue;
    const m = w.xz(w.len / 2, 0);
    const s = Math.max(0, Math.min(w.len, w.s(p)));
    const q = w.xz(s, 0);
    const d = Math.hypot(q[0] - p[0], q[1] - p[1]) + Math.hypot(m[0] - p[0], m[1] - p[1]) * 0.01;
    if (d < bestD) {
      bestD = d;
      best = w;
    }
  }
  return best;
}

/** A box's faces with UVs in metres (along s, up y; the beam's moss runs 4 m a repeat). */
function beamBox(g: GeoBuilder, w: Wall, s0: number, s1: number, t0: number, t1: number, y0: number, y1: number): void {
  const A = (s: number, t: number, y: number) => w.at(s, t, y);
  const n = new V3(w.n[0], 0, w.n[1]);
  const u = new V3(w.u[0], 0, w.u[1]);
  const col = new THREE.Color(1, 1, 1);
  const h = y1 - y0;
  const uvF = (p: THREE.Vector3): [number, number] => [w.s([p.x, p.z]) / 4, 1 - (y1 - p.y) / Math.max(0.74, h)];
  face(g, [A(s0, t1, y0), A(s1, t1, y0), A(s1, t1, y1), A(s0, t1, y1)], n, col, uvF);
  face(g, [A(s0, t0, y0), A(s0, t1, y0), A(s1, t1, y0), A(s1, t0, y0)], new V3(0, -1, 0), col, (p) => [w.s([p.x, p.z]) / 4, 0.02]);
  face(g, [A(s0, t0, y1), A(s0, t1, y1), A(s1, t1, y1), A(s1, t0, y1)], UP, col, (p) => [w.s([p.x, p.z]) / 4, 0.98]);
  face(g, [A(s0, t0, y0), A(s0, t1, y0), A(s0, t1, y1), A(s0, t0, y1)], u.clone().negate(), col, uvF);
  face(g, [A(s1, t0, y0), A(s1, t1, y0), A(s1, t1, y1), A(s1, t0, y1)], u, col, uvF);
}

// ------------------------------------------------------------------ the parts

interface Builders { paint: GeoBuilder; stone: GeoBuilder; beam: GeoBuilder; roof: GeoBuilder; glass: GeoBuilder; sign: GeoBuilder; pave: GeoBuilder }

/** Steps from the ground up to a floor level, `out` metres in front of the wall (s0..s1 along it), with colliders. */
function steps(ctx: ExteriorCtx, P: Builders, w: Wall, s0: number, s1: number, floorY: number, rise = 0.17, tread = 0.32): void {
  const sm = (s0 + s1) / 2;
  let gy = ctx.ground.heightAt(...w.xz(sm, 0.4));
  const n = Math.max(1, Math.min(8, Math.ceil((floorY - gy - 0.02) / rise)));
  const r = (floorY - Math.min(gy, floorY - 0.1)) / n;
  for (let k = 0; k < n; k += 1) {
    const top = floorY - k * r;
    const t0 = k * tread;
    const t1 = (k + 1) * tread;
    gy = Math.min(ctx.ground.heightAt(...w.xz(s0, t1)), ctx.ground.heightAt(...w.xz(s1, t1)), ctx.ground.heightAt(...w.xz(sm, t1)));
    w.box(P.paint, C.step, s0, s1, 0, t1, gy - 0.3, top);
    w.box(P.paint, C.step.clone().multiplyScalar(0.8), s0, s1, t1 - 0.03, t1 + 0.004, top - 0.035, top + 0.004);
    w.solid(ctx, s0, s1, t0, t1, gy - 0.3, top);
  }
}

/** The court's three verandahs: piers, the beam, and the passage's steps and taller beam. */
function verandahs(ctx: ExteriorCtx, P: Builders): void {
  const { pts, top: T, floor: F, ground } = ctx;
  const west = edgeAt(pts, [147.1, 62], [1, 0]);
  const south = edgeAt(pts, [152.8, 73.7], [0, -1]);
  const east = edgeAt(pts, [159.0, 63.5], [-1, 0]);
  const doors = ctx.built?.openings.doors ?? [];
  const piers: Pt[] = [];
  const pier = (w: Wall, s: number, yTop: number) => {
    const [x, z] = w.xz(s, 0.18);
    if (piers.some((p) => Math.hypot(p[0] - x, p[1] - z) < 0.5)) return;
    // Not in a doorway (the cafeteria's street door opens onto the court).
    for (const d of doors) {
      const half = Math.hypot(d.b[0] - d.a[0], d.b[1] - d.a[1]) / 2 + 0.4;
      if (Math.hypot((d.a[0] + d.b[0]) / 2 - x, (d.a[1] + d.b[1]) / 2 - z) < half) return;
    }
    piers.push([x, z]);
    const gy = Math.min(ground.heightAt(...w.xz(s, 0.4)), F) - 0.25;
    w.box(P.stone, new THREE.Color(1, 1, 1), s - 0.22, s + 0.22, -0.02, 0.4, gy, yTop);
    w.solid(ctx, s - 0.22, s + 0.22, -0.02, 0.4, gy, yTop);
  };
  const run = (w: Wall | null, bays: number, startIn: boolean, endIn: boolean, slim: boolean) => {
    if (!w) return;
    const bl = w.len / bays;
    const yB = T - (slim ? 0.32 : 0.62);
    for (let k = 0; k <= bays; k += 1) {
      const s = k === 0 ? (startIn ? 0.22 : 0.0) : k === bays ? (endIn ? w.len - 0.22 : w.len) : k * bl;
      pier(w, s, yB);
    }
    // The beam: stopping at inside corners (the other side's beam covers the corner), running on past outside ones.
    const s0 = startIn ? 0.45 : -0.45;
    const s1 = endIn ? w.len : w.len + 0.45;
    beamBox(P.beam, w, s0, s1, -0.02, 0.46, yB, T + 0.12);
    w.solid(ctx, s0, s1, 0, 0.46, yB, T + 0.12);
  };
  const bays = (w: Wall | null) => (w ? Math.max(1, Math.round(w.len / ctx.bay)) : 1);
  run(west, bays(west), false, true, false);
  run(south, bays(south), true, true, true);
  run(east, bays(east), true, false, false);

  // The passage on the west side (the second bay from the north): five steps up to its gate, a taller beam over it.
  if (west) {
    const bl = west.len / bays(west);
    const s0 = bl + 0.24;
    const s1 = 2 * bl - 0.24;
    steps(ctx, P, west, s0, s1, F, 0.16, 0.34);
    beamBox(P.beam, west, bl - 0.25, 2 * bl + 0.25, -0.02, 0.75, T - 0.66, T + 0.42);
    west.solid(ctx, bl - 0.25, 2 * bl + 0.25, 0, 0.75, T - 0.62, T + 0.42);
  }
}

/** The flat concrete roof over the whole outline (the hall's and the south wing's roofs stand on it). */
function flatRoof(ctx: ExteriorCtx, P: Builders): void {
  const out = grow(ctx.pts, 0.15);
  slab(P.paint, out, ctx.top - 0.18, ctx.top + 0.1, C.slab, C.concrete.clone().multiplyScalar(0.8));
}

/** A slope of roof as a convex collider (its top and the same 0.2 m lower). */
function roofSolid(ctx: ExteriorCtx, ps: THREE.Vector3[]): void {
  const c = ps.reduce((s, p) => s.add(p), new V3()).multiplyScalar(1 / ps.length);
  const arr: number[] = [];
  for (const p of ps) arr.push(p.x - c.x, p.y - c.y, p.z - c.z, p.x - c.x, p.y - c.y - 0.2, p.z - c.z);
  ctx.physics.tag(ctx.physics.addConvex(new Float32Array(arr), c.x, c.y, c.z), 'rock');
}

/**
 * The auditorium's hall: its two roof slopes (ridge east-west, nearer the north eaves), the gables at its ends (the
 * east one dressed as filmed: yellow bargeboards, a stone panel, clerestory glass on a yellow ledge), all on the
 * flat roof.
 */
function hall(ctx: ExteriorCtx, P: Builders): void {
  const y0 = ctx.top + 0.1;
  const { x0, x1, zN, zS, zR, rise } = HALL;
  const yR = y0 + rise;
  const roofY = (z: number) => (z < zR ? y0 + (rise * (z - zN)) / (zR - zN) : y0 + (rise * (zS - z)) / (zS - zR));
  const over = 0.35;
  const gx0 = x0 - 0.3;
  const gx1 = x1 + 0.3;
  const zA = zN - over;
  const zB = zS + over;
  const yA = roofY(zA);
  const yB = roofY(zB);
  const col = C.roofHall;
  // The slopes (UVs in metres: along x, down the slope), and their colliders.
  const north = [new V3(gx0, yA, zA), new V3(gx1, yA, zA), new V3(gx1, yR, zR), new V3(gx0, yR, zR)];
  const south = [new V3(gx0, yR, zR), new V3(gx1, yR, zR), new V3(gx1, yB, zB), new V3(gx0, yB, zB)];
  const kN = rise / (zR - zN);
  const kS = rise / (zS - zR);
  face(P.roof, north, new V3(0, 1, -kN).normalize(), col, (p) => [p.x, (p.z - zA) * Math.hypot(1, kN)]);
  face(P.roof, south, new V3(0, 1, kS).normalize(), col, (p) => [p.x, (zB - p.z) * Math.hypot(1, kS)]);
  roofSolid(ctx, north);
  roofSolid(ctx, south);
  // A ridge cap.
  box(P.paint, placed((gx0 + gx1) / 2, yR + 0.04, zR, 0), gx1 - gx0, 0.12, 0.4, C.roofHall.clone().multiplyScalar(0.8));

  // The gables: walls 0.25 m thick, yellow, with the east one's stone panel and glass band.
  for (const [x, east] of [[x0, false], [x1, true]] as [number, boolean][]) {
    const out = east ? 1 : -1;
    const xo = x + out * 0.02;
    const xi = x - out * 0.23;
    const tri = (xx: number) => [new V3(xx, y0, zN), new V3(xx, yR, zR), new V3(xx, y0, zS)];
    face(P.paint, tri(xo), new V3(out, 0, 0), C.yellowHall);
    face(P.paint, tri(xi), new V3(-out, 0, 0), C.yellowHall.clone().multiplyScalar(0.7));
    const arr: number[] = [];
    const cx = x - out * 0.1;
    for (const p of [...tri(xo), ...tri(xi)]) arr.push(p.x - cx, p.y - (y0 + 1), p.z - (zN + zS) / 2);
    ctx.physics.tag(ctx.physics.addConvex(new Float32Array(arr), cx, y0 + 1, (zN + zS) / 2), 'rock');
    // Heavy yellow bargeboards along both slopes, standing out of the gable.
    const bt = 0.42;
    for (const [za, zb] of [[zA, zR], [zR, zB]]) {
      const ya = roofY(za);
      const yb = roofY(zb);
      const len = Math.hypot(zb - za, yb - ya);
      const ang = Math.atan2(yb - ya, zb - za);
      const m = new THREE.Matrix4().compose(new V3(x + out * 0.12, (ya + yb) / 2 - 0.12, (za + zb) / 2), new THREE.Quaternion().setFromEuler(new THREE.Euler(-ang, 0, 0)), new V3(1, 1, 1));
      box(P.paint, m, 0.32, bt, len + 0.1, C.yellowHall);
    }
    if (!east) {
      // The west gable: a stone panel in its middle.
      const zs0 = zR - 3.6;
      const zs1 = zR + 6.4;
      const yTop = (z: number) => roofY(z) - 0.55;
      face(P.stone, [new V3(xo + out * 0.03, y0 + 0.3, zs0), new V3(xo + out * 0.03, yTop(zs0), zs0), new V3(xo + out * 0.03, yTop(zR), zR), new V3(xo + out * 0.03, yTop(zs1), zs1), new V3(xo + out * 0.03, y0 + 0.3, zs1)], new V3(out, 0, 0), new THREE.Color(1, 1, 1));
      continue;
    }
    // East gable, as filmed: a stone panel under the south slope, a yellow pier at the ridge, and north of it a band
    // of clerestory glass from a yellow ledge up to under the north slope.
    const xs = xo + 0.03;
    const zP = zR + 0.45;
    const zs1 = zS - 0.9;
    const yTop = (z: number) => roofY(z) - 0.5;
    face(P.stone, [new V3(xs, y0 + 0.25, zP), new V3(xs, yTop(zP), zP), new V3(xs, yTop(zs1), zs1), new V3(xs, y0 + 0.25, zs1)], new V3(1, 0, 0), new THREE.Color(1, 1, 1));
    // The pier at the ridge (between the stone and the glass), and one at the south end of the panel.
    box(P.paint, placed(x + 0.1, (y0 + yR) / 2 - 0.2, zR - 0.1, 0), 0.24, yR - y0 - 0.4, 0.7, C.yellowHall);
    box(P.paint, placed(x + 0.1, (y0 + yTop(zs1)) / 2, zs1 + 0.25, 0), 0.24, yTop(zs1) - y0, 0.5, C.yellowHall);
    // The ledge: a yellow concrete shelf across the north half, 1.2 m over the roof.
    const yL = y0 + 1.15;
    const zg0 = zN + 0.6;
    const zg1 = zR - 0.45;
    box(P.paint, placed(x + 0.35, yL, (zg0 + zg1) / 2, 0), 0.7, 0.18, zg1 - zg0 + 0.6, C.yellowHall);
    // The glass, in three lights, from the ledge to under the slope.
    const lights = 3;
    for (let k = 0; k < lights; k += 1) {
      const za = zg0 + ((zg1 - zg0) * k) / lights + 0.06;
      const zb = zg0 + ((zg1 - zg0) * (k + 1)) / lights - 0.06;
      const ya = roofY(za) - 0.4;
      const yb = roofY(zb) - 0.4;
      if (Math.min(ya, yb) < yL + 0.3) continue;
      face(P.glass, [new V3(xs, yL + 0.09, za), new V3(xs, ya, za), new V3(xs, yb, zb), new V3(xs, yL + 0.09, zb)], new V3(1, 0, 0), new THREE.Color(1, 1, 1));
      box(P.paint, placed(xs + 0.04, (yL + Math.max(ya, yb)) / 2, zb + 0.06, 0), 0.1, Math.max(ya, yb) - yL, 0.12, C.yellowHall);
    }
  }
}

/** The south wing's low hipped roof of grey sheets, overhanging its verandah on the court. */
function southRoof(ctx: ExteriorCtx, P: Builders): void {
  const { x0, x1, z0, z1, rise } = SOUTH;
  const hw = (z1 - z0) / 2 + SOUTH_OVER;
  const hl = (x1 - x0) / 2 + SOUTH_OVER;
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const yE = ctx.top + 0.05;
  hipRoof(P.roof, cx, cz, 0, hl, hw, yE, rise, C.roofGrey);
  // A fascia board round the eaves, and the colliders (the four slopes as one hull each side).
  const ring: Pt[] = [[cx - hl, cz - hw], [cx + hl, cz - hw], [cx + hl, cz + hw], [cx - hl, cz + hw]];
  for (let i = 0; i < 4; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % 4];
    const w = new Wall(a, b);
    w.box(P.paint, C.cream.clone().multiplyScalar(0.85), 0, w.len, -0.04, 0.0, yE - 0.18, yE + 0.02);
  }
  const ridge = hl - hw;
  for (const s of [-1, 1]) {
    roofSolid(ctx, [new V3(cx - hl, yE, cz + s * hw), new V3(cx + hl, yE, cz + s * hw), new V3(cx + ridge, yE + rise, cz), new V3(cx - ridge, yE + rise, cz)]);
  }
}

/** The cafeteria's front: corner piers, hood with its letters and lean-to, doors and their steps, the board, pots. */
function cafeteria(ctx: ExteriorCtx, P: Builders): void {
  const { pts, floor: F, top: T } = ctx;
  const w = edgeAt(pts, [180.85, 59.85], [1, 0]);
  const north = edgeAt(pts, [170, 53.5], [0, -1]);
  const south = edgeAt(pts, [171.7, 65.85], [0, 1]);
  if (!w) return;
  const L = w.len;
  const gyAt = (s: number, t: number) => ctx.ground.heightAt(...w.xz(s, t));
  // Positions along the front (from its north end), as filmed (fractions of its 12.3 m).
  const f = (k: number) => (k / 12.3) * L;
  const hood0 = F + 3.0;
  const hood1 = F + 3.95;
  const HD = 1.1;
  // Yellow corner piers.
  for (const [s0, s1] of [[-0.12, 0.5], [L - 0.5, L + 0.12]]) {
    const gy = Math.min(gyAt((s0 + s1) / 2, 0.3), F) - 0.2;
    w.box(P.paint, C.yellow, s0, s1, -0.02, 0.12, gy, hood0);
    w.solid(ctx, s0, s1, -0.02, 0.12, gy, hood0);
  }
  // The hood: a deep cream fascia round the front and a little way along each side, a lean-to of sheet over it up
  // to the wall top, and its soffit.
  const hoodRun = (e: Wall, s0: number, s1: number) => {
    e.box(P.paint, C.hood, s0, s1, 0, HD, hood0, hood1);
    e.solid(ctx, s0, s1, 0, HD, hood0, hood1);
    const n = new V3(e.n[0], 0, e.n[1]);
    const slope = [e.at(s0, HD, hood1), e.at(s1, HD, hood1), e.at(s1, 0, T + 0.12), e.at(s0, 0, T + 0.12)];
    face(P.roof, slope, new V3(0, HD, 0).addScaledVector(n, T + 0.12 - hood1).normalize(), C.roofGrey, (p) => [e.s([p.x, p.z]), Math.hypot(p.y - hood1, 0)]);
    roofSolid(ctx, slope);
  };
  hoodRun(w, -HD, L + HD);
  if (north) hoodRun(north, north.len - 1.8, north.len);
  if (south) hoodRun(south, 0, 1.8);
  // CAFETERIA on the hood's face.
  {
    const sw = Math.min(8.4, L * 0.68);
    const sh = 0.86;
    const sm = L / 2;
    const c = w.at(sm, HD + 0.012, (hood0 + hood1) / 2);
    quadSign(P.sign, c, new V3(w.n[0], 0, w.n[1]), sw, sh, [0, 0.5, 1, 1]);
  }
  // The doors (maroon leaves in dark frames, a glazed transom) and their steps.
  for (const [a, b] of [[f(2.0), f(3.2)], [f(7.8), f(9.0)]]) {
    w.box(P.paint, C.doorFrame, a - 0.12, b + 0.12, 0, 0.14, F, F + 2.4);
    w.box(P.paint, C.door, a, b, 0.14, 0.16, F, F + 2.2);
    w.box(P.paint, C.door.clone().multiplyScalar(0.6), (a + b) / 2 - 0.015, (a + b) / 2 + 0.015, 0.16, 0.17, F, F + 2.2);
    w.box(P.glass, new THREE.Color(1, 1, 1), a, b, 0.13, 0.15, F + 2.24, F + 2.36);
    // Handles.
    for (const s of [(a + b) / 2 - 0.09, (a + b) / 2 + 0.09]) w.box(P.paint, C.frame, s - 0.015, s + 0.015, 0.16, 0.2, F + 0.95, F + 1.15);
    steps(ctx, P, w, a - 0.25, b + 0.25, F);
  }
  // The board between the doors (12 cm off the wall, hiding the sills interior.ts puts under its window openings).
  {
    const a = f(3.32);
    const b = f(7.68);
    w.box(P.paint, C.frame, a, b, 0, 0.11, F + 0.95, F + 2.32);
    const c = w.at((a + b) / 2, 0.112, F + 1.635);
    quadSign(P.sign, c, new V3(w.n[0], 0, w.n[1]), b - a - 0.06, 1.31, [0, 0, 1, 0.5]);
    // A notice board north of the north door (over the sill of the opening there).
    w.box(P.paint, C.board, f(0.62), f(1.88), 0, 0.12, F + 1.15, F + 2.05);
    w.box(P.paint, C.frame, f(0.62) - 0.03, f(1.88) + 0.03, 0, 0.11, F + 1.12, F + 2.08);
    for (let k = 0; k < 5; k += 1) {
      const s = f(0.75) + k * 0.2;
      w.box(P.paint, C.frame.clone().multiplyScalar(0.95 - (k % 2) * 0.08), s, s + 0.16, 0.12, 0.125, F + 1.45 + (k % 3) * 0.12, F + 1.7 + (k % 3) * 0.12);
    }
  }
  // Potted plants along the foot of the board, on a low stone ledge.
  {
    const a = f(3.5);
    const b = f(7.5);
    const gy = gyAt((a + b) / 2, 0.5);
    w.box(P.stone, new THREE.Color(1, 1, 1), a, b, 0, 0.55, gy - 0.2, F + 0.15);
    w.solid(ctx, a, b, 0, 0.55, gy - 0.2, F + 0.15);
    const r = rand(9);
    for (let s = a + 0.3; s < b - 0.2; s += 0.55 + r() * 0.2) {
      const c = w.at(s, 0.28, F + 0.15);
      const h = 0.28 + r() * 0.1;
      const pot = new THREE.CylinderGeometry(0.16, 0.12, h, 10);
      pot.translate(c.x, c.y + h / 2, c.z);
      addGeo(P.paint, pot, C.pot);
      const leaf = new THREE.IcosahedronGeometry(0.22 + r() * 0.12, 1);
      leaf.scale(1, 1.1 + r() * 0.6, 1);
      leaf.translate(c.x, c.y + h + 0.2 + r() * 0.15, c.z);
      addGeo(P.paint, leaf, C.leaf.clone().multiplyScalar(0.8 + r() * 0.4));
    }
  }
}

/**
 * The timber kiosk beside the cafeteria's front (south of it, on the gravel): dark brown boards, a serving hatch
 * toward the road, a sheet roof falling back.
 */
function kiosk(ctx: ExteriorCtx, P: Builders): void {
  const cx = 187.5;
  const cz = 69.5;
  const gy = ctx.ground.heightAt(cx, cz);
  const w = 3.0;
  const d = 2.4;
  const h = 2.5;
  const timber = new THREE.Color('#4b3326');
  box(P.paint, placed(cx, gy + h / 2 - 0.1, cz, 0), d, h + 0.2, w, timber);
  // Boards: a darker line every 25 cm round it.
  for (let y = gy + 0.25; y < gy + h; y += 0.25) {
    box(P.paint, placed(cx, y, cz, 0), d + 0.02, 0.025, w + 0.02, timber.clone().multiplyScalar(0.6));
  }
  // The hatch on its east face (to the road), propped open.
  box(P.paint, placed(cx + d / 2 + 0.01, gy + 1.45, cz, 0), 0.02, 0.8, 1.6, new THREE.Color('#1c1612'));
  box(P.paint, placed(cx + d / 2 + 0.35, gy + 2.0, cz, 0), 0.7, 0.04, 1.7, timber.clone().multiplyScalar(0.85));
  box(P.paint, placed(cx + d / 2 + 0.2, gy + 1.0, cz, 0), 0.4, 0.06, 1.7, timber.clone().multiplyScalar(1.1));
  // The roof: a sheet overhanging 30 cm, falling west.
  const r0 = new V3(cx + d / 2 + 0.35, gy + h + 0.12, cz);
  const r1 = new V3(cx - d / 2 - 0.35, gy + h - 0.12, cz);
  const ps = [new V3(r0.x, r0.y, cz - w / 2 - 0.3), new V3(r0.x, r0.y, cz + w / 2 + 0.3), new V3(r1.x, r1.y, cz + w / 2 + 0.3), new V3(r1.x, r1.y, cz - w / 2 - 0.3)];
  face(P.roof, ps, new V3(0.08, 1, 0).normalize(), C.roofGrey, (p) => [p.z, p.x]);
  ctx.physics.tag(ctx.physics.addBox({ x: cx, y: gy + h / 2, z: cz, hx: d / 2, hy: h / 2, hz: w / 2, rotY: 0 }), 'rock');
}

/** The cafeteria's upper storey: yellow walls set in from the wing's, three-pane windows, a flat slab on top. */
function upperStorey(ctx: ExteriorCtx, P: Builders): void {
  const { x0, x1, z0, z1, h } = UPPER;
  const y0 = ctx.top + 0.1;
  const y1 = y0 + h;
  const ring: Pt[] = [[x0, z0], [x1, z0], [x1, z1], [x0, z1]];
  // Counter-clockwise as the outlines are (positive area), so Wall's n is outward.
  const walls = [new Wall(ring[0], ring[1]), new Wall(ring[1], ring[2]), new Wall(ring[2], ring[3]), new Wall(ring[3], ring[0])];
  for (const w of walls) {
    w.box(P.paint, C.yellow, 0, w.len, -0.25, 0, y0 - 0.1, y1);
    // Windows: three panes each, white frames, set into the wall's face. Three on the front, four on the long sides.
    const front = w.n[0] > 0.9;
    const n = front ? 3 : w.len > 14 ? 4 : 3;
    const ww = front ? 2.55 : 2.4;
    const wy0 = y0 + 0.78;
    const wy1 = y0 + 1.6;
    for (let k = 0; k < n; k += 1) {
      const sm = (w.len * (k + 0.5)) / n;
      const a = sm - ww / 2;
      const b = sm + ww / 2;
      w.box(P.paint, C.frame, a - 0.07, b + 0.07, 0, 0.05, wy0 - 0.07, wy1 + 0.07);
      w.box(P.glass, new THREE.Color(1, 1, 1), a, b, 0, 0.055, wy0, wy1);
      for (let j = 1; j < 3; j += 1) {
        const s = a + ((b - a) * j) / 3;
        w.box(P.paint, C.frame, s - 0.035, s + 0.035, 0.05, 0.075, wy0, wy1);
      }
      w.box(P.paint, C.cream, a - 0.12, b + 0.12, 0, 0.12, wy0 - 0.12, wy0 - 0.04);
    }
  }
  // The slab: 25 cm overhang, a cream fascia.
  const lid: Pt[] = [[x0 - 0.3, z0 - 0.3], [x1 + 0.3, z0 - 0.3], [x1 + 0.3, z1 + 0.3], [x0 - 0.3, z1 + 0.3]];
  slab(P.paint, lid, y1, y1 + 0.24, C.hood, C.cream.clone().multiplyScalar(0.75));
  ctx.physics.tag(ctx.physics.addBox({ x: (x0 + x1) / 2, y: (y0 + y1 + 0.24) / 2, z: (z0 + z1) / 2, hx: (x1 - x0) / 2, hy: (y1 + 0.24 - y0) / 2, hz: (z1 - z0) / 2, rotY: 0 }), 'rock');
}

/** The court's stone flags, laid over the ground (a grid following it, 4 cm up). */
function court(ctx: ExteriorCtx, P: Builders): void {
  const [x0, z0] = COURT[0];
  const [x1, z1] = COURT[2];
  const step = 1.5;
  const nx = Math.max(1, Math.round((x1 - x0) / step));
  const nz = Math.max(1, Math.round((z1 - z0) / step));
  const col = C.pave;
  const ids: number[][] = [];
  for (let i = 0; i <= nx; i += 1) {
    ids.push([]);
    for (let j = 0; j <= nz; j += 1) {
      const x = x0 + ((x1 - x0) * i) / nx;
      const z = z0 + ((z1 - z0) * j) / nz;
      const y = ctx.ground.heightAt(x, z) + 0.04;
      // Moss: greener toward the walls and in patches.
      const k = 0.88 + 0.12 * Math.sin(x * 1.7 + z * 0.9) * Math.cos(z * 1.3);
      ids[i].push(P.pave.vert(new V3(x, y, z), UP, x, z, 1, 0, col.clone().multiplyScalar(k)));
    }
  }
  for (let i = 0; i < nx; i += 1) for (let j = 0; j < nz; j += 1) P.pave.quad(ids[i][j], ids[i][j + 1], ids[i + 1][j + 1], ids[i + 1][j]);
}

/** A sign plane facing n (its UV rectangle [u0, v0, u1, v1] of the sign texture, reading left to right) into a builder. */
function quadSign(g: GeoBuilder, c: THREE.Vector3, n: THREE.Vector3, w: number, h: number, uv: [number, number, number, number]): void {
  const white = new THREE.Color(1, 1, 1);
  // The reader's right, facing the sign (looking along -n).
  const right = new V3(n.z, 0, -n.x).normalize();
  const p = (s: number, t: number) => c.clone().addScaledVector(right, s * w / 2).add(new V3(0, t * h / 2, 0));
  const ids = [
    g.vert(p(-1, -1), n, uv[0], uv[1], 1, 0, white),
    g.vert(p(-1, 1), n, uv[0], uv[3], 1, 0, white),
    g.vert(p(1, 1), n, uv[2], uv[3], 1, 0, white),
    g.vert(p(1, -1), n, uv[2], uv[1], 1, 0, white),
  ];
  // Wound to face n.
  const f = new V3().subVectors(p(-1, 1), p(-1, -1)).cross(new V3().subVectors(p(1, -1), p(-1, -1)));
  if (f.dot(n) >= 0) g.quad(ids[0], ids[1], ids[2], ids[3]);
  else g.quad(ids[0], ids[3], ids[2], ids[1]);
}

/** A three.js geometry (non-indexed or indexed) into a builder in one colour. */
function addGeo(g: GeoBuilder, geo: THREE.BufferGeometry, col: THREE.Color): void {
  const gg = geo.index ? geo.toNonIndexed() : geo;
  const pos = gg.getAttribute('position');
  const nor = gg.getAttribute('normal');
  for (let i = 0; i + 2 < pos.count; i += 3) {
    const ids = [0, 1, 2].map((j) => g.vert(new V3().fromBufferAttribute(pos, i + j), new V3().fromBufferAttribute(nor, i + j), 0, 0, 1, 0, col));
    g.tri(ids[0], ids[1], ids[2]);
  }
  if (gg !== geo) gg.dispose();
  geo.dispose();
}

// ------------------------------------------------------------------ the building

/** Builders the walls go to (walls(), then build()). */
let SHELL: { see: BayAtlas; facade: BayAtlas; plinth: GeoBuilder } | null = null;

function emit(ctx: ExteriorCtx, g: GeoBuilder, mat: THREE.Material, name: string, shadow = true): void {
  if (!g.idx.length) return;
  const m = new THREE.Mesh(g.build(), mat);
  m.name = `eastcourt-${name}`;
  m.castShadow = shadow;
  m.receiveShadow = true;
  ctx.group.add(m);
}

function build(ctx: ExteriorCtx): void {
  const shell = SHELL ?? { see: new BayAtlas(), facade: new BayAtlas(), plinth: new GeoBuilder() };
  SHELL = null;
  const H = ctx.built?.openings.storeyH ?? ctx.storeyH;
  const m = materials(H);
  const P: Builders = { paint: shell.plinth, stone: new GeoBuilder(), beam: new GeoBuilder(), roof: new GeoBuilder(), glass: new GeoBuilder(), sign: new GeoBuilder(), pave: new GeoBuilder() };
  flatRoof(ctx, P);
  verandahs(ctx, P);
  hall(ctx, P);
  southRoof(ctx, P);
  cafeteria(ctx, P);
  kiosk(ctx, P);
  upperStorey(ctx, P);
  court(ctx, P);
  emit(ctx, shell.see, m.see, 'walls');
  emit(ctx, shell.facade, m.facade, 'walls-solid');
  emit(ctx, P.paint, m.paint, 'paint');
  emit(ctx, P.stone, m.stone, 'stone');
  emit(ctx, P.beam, m.beam, 'beam');
  emit(ctx, P.roof, m.roof, 'roof');
  emit(ctx, P.glass, m.glass, 'glass', false);
  emit(ctx, P.sign, m.sign, 'sign', false);
  emit(ctx, P.pave, m.pave, 'court', false);
}

export const EAST_COURT: CustomExterior = {
  ownRoof: true,
  // The paint is in the bay atlas; the walls' vertex colour stays white.
  wall: '#ffffff',
  walls(B: ShellBuilders): ShellBuilders {
    SHELL = { see: new BayAtlas(), facade: new BayAtlas(), plinth: new GeoBuilder() };
    return { ...B, see: SHELL.see, facade: SHELL.facade, plain: SHELL.plinth };
  },
  build,
};
