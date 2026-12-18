// Pictures for the story's rooms (interiors/sets.ts): the campus map from the real map data, mission maps with their
// targets, the evidence board, whiteboards, engineering drawings, computer screens and papers. Drawn on canvases at
// first use (nothing to download), one texture and one material each, shared by every room that hangs it.
//
// Screens glow (an emissive map), so they read in a blacked-out room; paper and boards are lit like the room
// (kit.ts litIndoors: the room lamps reach them).

import * as THREE from 'three';
import { DATA, type Pt } from '../geo.ts';
import { RING_EAST, RING_TO_INSIDE_GATE } from '../story/routes.ts';
import { litIndoors } from './kit.ts';

type Ctx = CanvasRenderingContext2D;

/** Where photographs for the evidence board come from (main sets it: the story's portraits). */
let photoSource: (id: string) => string | null = () => null;
export function setPhotoSource(fn: (id: string) => string | null): void {
  photoSource = fn;
}

const HAND = '"Segoe Print", "Bradley Hand", "Comic Sans MS", cursive';
const MONO = 'Consolas, "Courier New", monospace';
const SANS = '"Segoe UI", Arial, sans-serif';

interface TexDef {
  w: number;
  h: number;
  screen?: boolean;
  draw(g: Ctx, w: number, h: number, redraw: () => void): void;
}

// ------------------------------------------------------------------ the campus map

/** The campus's own buildings (inside the boundary), for the map's frame. */
const CAMPUS = DATA.buildings.filter((b) => b.inside);
const BOUNDS = (() => {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const b of CAMPUS) for (const [x, z] of b.pts) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x); z0 = Math.min(z0, z); z1 = Math.max(z1, z);
  }
  return { x0: x0 - 25, x1: x1 + 25, z0: z0 - 25, z1: z1 + 25 };
})();

/** Map coordinates (east x, south z) to the canvas: north up, the campus fitted inside a margin. */
function mapper(w: number, h: number, margin: number): (p: Pt) => [number, number] {
  const s = Math.min((w - 2 * margin) / (BOUNDS.x1 - BOUNDS.x0), (h - 2 * margin) / (BOUNDS.z1 - BOUNDS.z0));
  const ox = (w - (BOUNDS.x1 - BOUNDS.x0) * s) / 2;
  const oy = (h - (BOUNDS.z1 - BOUNDS.z0) * s) / 2;
  return ([x, z]) => [ox + (x - BOUNDS.x0) * s, oy + (z - BOUNDS.z0) * s];
}

const LABELS: [string, Pt][] = [
  ['RIC', [40, -92]], ['ADMIN', [92, -131]], ['LIBRARY', [9, -21]], ['POWER HOUSE', [190, 120]], ['CAFETERIA', [164, 60]],
  ['AUDITORIUM', [140, 58]], ['WORKSHOPS', [205, -30]], ['CIVIL', [61, 40]], ['GEOMATICS', [91, -3]], ['DOECE', [25, -43]],
  ['HOSTELS', [-40, 175]], ['MAIN GATE', [160, -236]], ['ELECTRICAL LAB', [252, -60]],
];

function drawMap(g: Ctx, w: number, h: number, opts: { paper: string; ink: string; label: boolean; margin?: number }): (p: Pt) => [number, number] {
  const P = mapper(w, h, opts.margin ?? 40);
  g.fillStyle = opts.paper;
  g.fillRect(0, 0, w, h);
  // Green areas and pitches.
  for (const a of DATA.areas) {
    if (!/park|grass|pitch|ground|garden|orchard/.test(a.kind)) continue;
    g.fillStyle = 'rgba(110,150,90,0.28)';
    g.beginPath();
    a.pts.forEach((p, i) => (i ? g.lineTo(...P(p)) : g.moveTo(...P(p))));
    g.fill();
  }
  // Roads and paths.
  for (const l of DATA.lines) {
    const road = /primary|residential|service|unclassified|track/.test(l.kind);
    const path = /footway|path|pedestrian|steps/.test(l.kind);
    if (!road && !path) continue;
    g.strokeStyle = road ? 'rgba(90,80,70,0.55)' : 'rgba(120,110,95,0.35)';
    g.lineWidth = road ? Math.max(2, w / 260) : Math.max(1, w / 700);
    g.beginPath();
    l.pts.forEach((p, i) => (i ? g.lineTo(...P(p)) : g.moveTo(...P(p))));
    g.stroke();
  }
  // Buildings.
  for (const b of DATA.buildings) {
    const named = !!b.name;
    g.fillStyle = b.inside ? (named ? 'rgba(70,72,80,0.75)' : 'rgba(90,92,100,0.5)') : 'rgba(120,120,120,0.25)';
    g.beginPath();
    b.pts.forEach((p, i) => (i ? g.lineTo(...P(p)) : g.moveTo(...P(p))));
    g.closePath();
    g.fill();
  }
  // The boundary wall.
  g.strokeStyle = opts.ink;
  g.lineWidth = Math.max(1.5, w / 500);
  g.setLineDash([w / 120, w / 200]);
  g.beginPath();
  DATA.boundary.forEach((p, i) => (i ? g.lineTo(...P(p)) : g.moveTo(...P(p))));
  g.closePath();
  g.stroke();
  g.setLineDash([]);
  if (opts.label) {
    g.fillStyle = opts.ink;
    g.font = `600 ${Math.round(w / 64)}px ${SANS}`;
    g.textAlign = 'center';
    for (const [t, p] of LABELS) g.fillText(t, ...P(p));
  }
  // North arrow and a title block.
  const nx = w - 60;
  g.fillStyle = opts.ink;
  g.beginPath();
  g.moveTo(nx, 26);
  g.lineTo(nx - 12, 60);
  g.lineTo(nx + 12, 60);
  g.fill();
  g.font = `700 ${Math.round(w / 50)}px ${SANS}`;
  g.textAlign = 'center';
  g.fillText('N', nx, 82);
  g.textAlign = 'left';
  g.font = `700 ${Math.round(w / 48)}px ${SANS}`;
  g.fillText('IOE PASHCHIMANCHAL CAMPUS · WRC', 28, h - 26);
  return P;
}

function route(g: Ctx, P: (p: Pt) => [number, number], pts: Pt[], color: string, width: number, dash: number[] = []): void {
  g.strokeStyle = color;
  g.lineWidth = width;
  g.lineJoin = 'round';
  g.setLineDash(dash);
  g.beginPath();
  pts.forEach((p, i) => (i ? g.lineTo(...P(p)) : g.moveTo(...P(p))));
  g.stroke();
  g.setLineDash([]);
}

function ring(g: Ctx, [x, y]: [number, number], r: number, color: string, label?: string, size = 22): void {
  g.strokeStyle = color;
  g.lineWidth = r / 4;
  g.beginPath();
  g.arc(x, y, r, 0, Math.PI * 2);
  g.stroke();
  if (label) {
    g.fillStyle = color;
    g.font = `700 ${size}px ${HAND}`;
    g.textAlign = 'left';
    g.fillText(label, x + r + 6, y + size / 3);
  }
}

// ------------------------------------------------------------------ pictures

function cork(g: Ctx, w: number, h: number): void {
  g.fillStyle = '#5a3d22';
  g.fillRect(0, 0, w, h);
  g.fillStyle = '#b48552';
  g.fillRect(16, 16, w - 32, h - 32);
  // Cork grain.
  const rnd = mulberry(7);
  for (let i = 0; i < 2600; i += 1) {
    g.fillStyle = `rgba(${90 + rnd() * 60},${60 + rnd() * 40},${30 + rnd() * 20},0.35)`;
    g.fillRect(16 + rnd() * (w - 32), 16 + rnd() * (h - 32), 2 + rnd() * 3, 2 + rnd() * 3);
  }
}

function card(g: Ctx, x: number, y: number, w: number, h: number, lines: string[], tilt: number, color = '#f4efe2'): void {
  g.save();
  g.translate(x + w / 2, y + h / 2);
  g.rotate(tilt);
  g.fillStyle = 'rgba(0,0,0,0.25)';
  g.fillRect(-w / 2 + 4, -h / 2 + 5, w, h);
  g.fillStyle = color;
  g.fillRect(-w / 2, -h / 2, w, h);
  g.fillStyle = '#2a2a33';
  g.font = `600 ${Math.round(h / (lines.length + 2.2))}px ${HAND}`;
  g.textAlign = 'center';
  lines.forEach((t, i) => g.fillText(t, 0, -h / 2 + (h / (lines.length + 1)) * (i + 1) + 6));
  pin(g, 0, -h / 2 + 8);
  g.restore();
}

function pin(g: Ctx, x: number, y: number, c = '#c0262e'): void {
  g.fillStyle = c;
  g.beginPath();
  g.arc(x, y, 7, 0, Math.PI * 2);
  g.fill();
  g.fillStyle = 'rgba(255,255,255,0.5)';
  g.beginPath();
  g.arc(x - 2, y - 2, 2.5, 0, Math.PI * 2);
  g.fill();
}

/** A photograph pinned to a board: the portrait when it has loaded, a silhouette until then. */
function photo(g: Ctx, id: string, name: string, x: number, y: number, w: number, h: number, tilt: number, redraw: () => void, cache: Map<string, HTMLImageElement | null>): void {
  g.save();
  g.translate(x + w / 2, y + h / 2);
  g.rotate(tilt);
  g.fillStyle = 'rgba(0,0,0,0.3)';
  g.fillRect(-w / 2 + 5, -h / 2 + 6, w, h);
  g.fillStyle = '#f7f5ee';
  g.fillRect(-w / 2, -h / 2, w, h);
  const pw = w - 16;
  const ph = h - 54;
  let img = cache.get(id);
  if (img === undefined) {
    const url = photoSource(id);
    if (url) {
      const im = new Image();
      im.onload = () => {
        cache.set(id, im);
        redraw();
      };
      im.src = url;
    }
    cache.set(id, null);
    img = null;
  }
  if (img) {
    const s = Math.max(pw / img.width, ph / img.height);
    g.save();
    g.beginPath();
    g.rect(-pw / 2, -h / 2 + 8, pw, ph);
    g.clip();
    g.drawImage(img, -img.width * s / 2, -h / 2 + 8 + ph / 2 - img.height * s / 2, img.width * s, img.height * s);
    g.restore();
  } else {
    g.fillStyle = '#7f8794';
    g.fillRect(-pw / 2, -h / 2 + 8, pw, ph);
    g.fillStyle = '#545a64';
    g.beginPath();
    g.arc(0, -h / 2 + 8 + ph * 0.38, ph * 0.18, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.ellipse(0, -h / 2 + 8 + ph, pw * 0.36, ph * 0.34, 0, Math.PI, 0);
    g.fill();
  }
  g.fillStyle = '#1e1e26';
  g.font = `700 ${Math.round(h / 10)}px ${HAND}`;
  g.textAlign = 'center';
  g.fillText(name, 0, h / 2 - 14);
  pin(g, 0, -h / 2 + 4);
  g.restore();
}

function stringLine(g: Ctx, a: [number, number], b: [number, number]): void {
  g.strokeStyle = '#b3141c';
  g.lineWidth = 3;
  g.beginPath();
  g.moveTo(...a);
  const mx = (a[0] + b[0]) / 2;
  const my = Math.max(a[1], b[1]) + 24;
  g.quadraticCurveTo(mx, my, ...b);
  g.stroke();
}

function screenFrame(g: Ctx, w: number, h: number, bg: string): void {
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  // Scan lines, faint.
  g.fillStyle = 'rgba(255,255,255,0.025)';
  for (let y = 0; y < h; y += 4) g.fillRect(0, y, w, 1);
}

function mulberry(a: number): () => number {
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function handLines(g: Ctx, lines: [string, string?][], x: number, y: number, size: number, gap: number): void {
  g.textAlign = 'left';
  g.font = `600 ${size}px ${HAND}`;
  lines.forEach(([t, c], i) => {
    g.fillStyle = c ?? '#1f3f8a';
    g.fillText(t, x, y + i * gap);
  });
}

const PHOTOS = new Map<string, HTMLImageElement | null>();

const DEFS: Record<string, TexDef> = {
  // The plain campus map, framed on a wall.
  map: { w: 1024, h: 768, draw: (g, w, h) => void drawMap(g, w, h, { paper: '#efe8d6', ink: '#2c2a26', label: true }) },
  // M2: the ring road the drones are closing, and the Power House.
  'map:ring': {
    w: 1024, h: 768, draw: (g, w, h) => {
      const P = drawMap(g, w, h, { paper: '#efe8d6', ink: '#2c2a26', label: true });
      route(g, P, RING_EAST, '#d2361f', 9, [18, 10]);
      ring(g, P([190, 120]), 26, '#d2361f', 'drones?');
      ring(g, P([260, -2]), 18, '#1f6fd2', 'Kalki');
    },
  },
  // M10: the night's last plan, the targets numbered.
  'map:plan': {
    w: 1024, h: 768, draw: (g, w, h) => {
      const P = drawMap(g, w, h, { paper: '#eef1f4', ink: '#22303c', label: true });
      ring(g, P([82, -126]), 22, '#d2361f', '1 firewall');
      ring(g, P([190, 120]), 20, '#e08a12', '2a');
      ring(g, P([252, -60]), 20, '#e08a12', '2b');
      ring(g, P([202, 0]), 20, '#e08a12', '2c');
      route(g, P, RING_TO_INSIDE_GATE, '#1f6fd2', 6, [14, 8]);
      ring(g, P([150, -238]), 22, '#1f6fd2', '3 gate');
      ring(g, P([40, -92]), 22, '#2b9a4a', '4 reboot');
    },
  },
  // M7: two bearings crossing at the Saraswati Temple.
  'screen:gnss': {
    w: 1024, h: 640, screen: true, draw: (g, w, h) => {
      const P = drawMap(g, w, h, { paper: '#0e1a22', ink: '#7fd0e8', label: true, margin: 30 });
      const t = P([74, -154]);
      for (const s of [[118, -8], [-6, -54]] as Pt[]) {
        const a = P(s);
        g.strokeStyle = '#ffd24a';
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(...a);
        g.lineTo(a[0] + (t[0] - a[0]) * 1.25, a[1] + (t[1] - a[1]) * 1.25);
        g.stroke();
        ring(g, a, 12, '#7fd0e8');
      }
      ring(g, t, 18, '#ff5a4a', 'relay?');
      g.fillStyle = '#7fd0e8';
      g.font = `600 22px ${MONO}`;
      g.fillText('GNSS · BEARING PLOT · STATIONS 1-2', 24, 34);
    },
  },
  // Asha's evidence board: three faces, the cards, the string.
  evidence: {
    w: 1024, h: 640, draw: (g, w, h, redraw) => {
      cork(g, w, h);
      photo(g, 'raju', 'JAY', 90, 70, 170, 210, -0.05, redraw, PHOTOS);
      photo(g, 'asha', 'ASHA', 420, 54, 170, 210, 0.03, redraw, PHOTOS);
      photo(g, 'sumit', 'SUMIT DAI', 750, 74, 170, 210, -0.02, redraw, PHOTOS);
      card(g, 70, 360, 200, 110, ['6:55 PM', 'server room'], 0.04);
      card(g, 300, 330, 210, 120, ['grey hoodie', '+ red pen drive'], -0.05, '#fff4b8');
      card(g, 560, 360, 190, 110, ['yellow strap =', 'VISITOR'], 0.06, '#fff4b8');
      card(g, 790, 350, 180, 110, ['red pen-drive', 'cap? find it'], -0.03);
      card(g, 420, 500, 230, 100, ['6:00 AM', 'paper leaks'], 0.02, '#ffd9d0');
      stringLine(g, [175, 86], [400, 340]);
      stringLine(g, [835, 90], [655, 370]);
      stringLine(g, [505, 70], [880, 360]);
    },
  },
  // The planning whiteboard (M10 and the investigation room): the night so far, in marker.
  'whiteboard:night': {
    w: 1024, h: 512, draw: (g, w, h) => {
      g.fillStyle = '#f6f7f8';
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#c8ccd2';
      g.fillRect(0, h - 18, w, 18);
      handLines(g, [
        ['TONIGHT', '#c0262e'],
        ['6:40  pass swiped @ Admin (us)'],
        ['6:52  power cut · cameras dark'],
        ['6:55  locks · order from agurung', '#c0262e'],
        ['6:00 AM  report + paper LEAKS', '#c0262e'],
      ], 40, 70, 40, 74);
      g.strokeStyle = '#1f3f8a';
      g.lineWidth = 4;
      g.beginPath();
      g.moveTo(640, 120);
      g.lineTo(900, 120);
      g.lineTo(900, 380);
      g.stroke();
      handLines(g, [['firewall L1 / L2'], ['3 core modules'], ['gate · Mama'], ['reboot @ RIC', '#2b7a3a']], 650, 170, 32, 60);
    },
  },
  // MITRA's network, on a whiteboard (the investigation room and the computer lab).
  'whiteboard:mitra': {
    w: 1024, h: 512, draw: (g, w, h) => {
      g.fillStyle = '#f6f7f8';
      g.fillRect(0, 0, w, h);
      const box = (x: number, y: number, t: string, c = '#1f3f8a') => {
        g.strokeStyle = c;
        g.lineWidth = 4;
        g.strokeRect(x, y, 200, 80);
        g.fillStyle = c;
        g.font = `700 30px ${HAND}`;
        g.textAlign = 'center';
        g.fillText(t, x + 100, y + 52);
      };
      const arrow = (a: [number, number], b: [number, number]) => {
        g.strokeStyle = '#333';
        g.lineWidth = 3;
        g.beginPath();
        g.moveTo(...a);
        g.lineTo(...b);
        g.stroke();
      };
      box(60, 60, 'EXAM SERVER', '#c0262e');
      box(410, 60, 'MITRA CORE');
      box(760, 60, 'RELAY ?');
      box(410, 300, 'GATES / LOCKS');
      box(760, 300, 'DRONES');
      arrow([260, 100], [410, 100]);
      arrow([610, 100], [760, 100]);
      arrow([510, 140], [510, 300]);
      arrow([860, 140], [860, 300]);
      handLines(g, [['rule 1: protect the exam', '#c0262e']], 60, 470, 34, 0);
    },
  },
  // M2 and the workshop: a mechanical drawing (Kalki's fuel pump, a gear).
  'drawing:engine': {
    w: 1024, h: 720, draw: (g, w, h) => {
      g.fillStyle = '#1d4d86';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = 'rgba(255,255,255,0.12)';
      g.lineWidth = 1;
      for (let x = 0; x < w; x += 32) { g.beginPath(); g.moveTo(x, 0); g.lineTo(x, h); g.stroke(); }
      for (let y = 0; y < h; y += 32) { g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); }
      g.strokeStyle = '#e8f1ff';
      g.lineWidth = 3;
      // A gear.
      const cx = 300, cy = 340, r = 170;
      g.beginPath();
      for (let i = 0; i <= 48; i += 1) {
        const a = (i / 48) * Math.PI * 2;
        const rr = i % 2 ? r : r + 22;
        g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
      }
      g.stroke();
      g.beginPath(); g.arc(cx, cy, 50, 0, Math.PI * 2); g.stroke();
      // The pump body.
      g.strokeRect(600, 200, 300, 260);
      g.strokeRect(650, 250, 200, 80);
      g.beginPath(); g.arc(750, 400, 40, 0, Math.PI * 2); g.stroke();
      g.fillStyle = '#e8f1ff';
      g.font = `600 26px ${MONO}`;
      g.fillText('FUEL PUMP ASSY · KALKI', 600, 520);
      g.fillText('SPUR GEAR m=4 z=24', 150, 580);
      g.strokeRect(20, h - 110, w - 40, 90);
      g.font = `600 22px ${MONO}`;
      g.fillText('WRC AUTOMOBILE CLUB · DRG NO. AC-07 · SCALE 1:2', 40, h - 56);
    },
  },
  // M5: the retaining wall's section (Chhetri sir's desk).
  'drawing:wall': {
    w: 1024, h: 720, draw: (g, w, h) => {
      g.fillStyle = '#f3f0e6';
      g.fillRect(0, 0, w, h);
      g.strokeStyle = '#2a2a2a';
      g.lineWidth = 4;
      // Slope, wall and sandbags.
      g.beginPath(); g.moveTo(40, 600); g.lineTo(380, 600); g.lineTo(700, 260); g.lineTo(980, 200); g.stroke();
      g.fillStyle = '#9a8f78';
      g.fillRect(380, 440, 80, 160);
      g.strokeRect(380, 440, 80, 160);
      for (let i = 0; i < 4; i += 1) { g.beginPath(); g.ellipse(470, 580 - i * 38, 46, 18, 0, 0, Math.PI * 2); g.stroke(); }
      g.strokeStyle = '#c0262e';
      g.setLineDash([10, 8]);
      g.beginPath(); g.moveTo(460, 440); g.lineTo(720, 300); g.stroke();
      g.setLineDash([]);
      handLines(g, [['γ = 18 kN/m³', '#1f3f8a'], ['h = 2 m', '#1f3f8a'], ['p = γh = ? kPa', '#c0262e']], 560, 470, 36, 52);
      g.fillStyle = '#2a2a2a';
      g.font = `700 28px ${SANS}`;
      g.fillText('WRC PARAPET · SECTION A-A · DEPT. OF CIVIL ENGINEERING', 40, 60);
    },
  },
  // M9: the planted bug, on a monitor.
  'screen:code': {
    w: 1024, h: 640, screen: true, draw: (g, w, h) => {
      screenFrame(g, w, h, '#101418');
      g.font = `500 28px ${MONO}`;
      const lines: [string, string][] = [
        ['// guard.c  (exam server)', '#6a9955'], ['int intruder = sensor_read(GATE);', '#d4d4d4'], ['if (intruder = 1) {', '#f48771'],
        ['    lock_all_gates();', '#d4d4d4'], ['    blame(last_card_swiped());', '#f48771'], ['}', '#d4d4d4'], ['', '#d4d4d4'],
        ['// exam.c', '#6a9955'], ['for (int i = 0; i <= halls; i++)', '#f48771'], ['    release_paper(hall[i]);', '#d4d4d4'],
      ];
      lines.forEach(([t, c], i) => {
        g.fillStyle = '#5a6470';
        g.fillText(String(i + 1).padStart(2, ' '), 20, 60 + i * 48);
        g.fillStyle = c;
        g.fillText(t, 80, 60 + i * 48);
      });
    },
  },
  // MITRA's console (the RIC lab and the exam console).
  'screen:mitra': {
    w: 1024, h: 640, screen: true, draw: (g, w, h) => {
      screenFrame(g, w, h, '#06141a');
      g.fillStyle = '#4fd8ff';
      g.font = `700 46px ${MONO}`;
      g.fillText('MITRA', 40, 80);
      g.font = `500 26px ${MONO}`;
      const lines = ['STATUS ........ LOCKDOWN', 'RULE 1 ........ PROTECT THE EXAM', 'GATES ......... SEALED (14/14)', 'DRONES ........ 23 ACTIVE',
        'BREACH REPORT . QUEUED 06:00', 'LAST ORDER .... ACCESS DENIED', 'TERMINAL ...... ACCESS DENIED'];
      lines.forEach((t, i) => {
        g.fillStyle = i === 5 ? '#ffb347' : '#9fe8ff';
        g.fillText(t, 40, 150 + i * 56);
      });
      // MITRA's eye.
      const gr = g.createRadialGradient(850, 320, 10, 850, 320, 120);
      gr.addColorStop(0, '#d6f8ff');
      gr.addColorStop(0.35, '#3fc7ff');
      gr.addColorStop(1, 'rgba(0,40,60,0)');
      g.fillStyle = gr;
      g.beginPath();
      g.arc(850, 320, 120, 0, Math.PI * 2);
      g.fill();
    },
  },
  // The Power House's mimic diagram (M2 and M3).
  'screen:scada': {
    w: 1024, h: 640, screen: true, draw: (g, w, h) => {
      screenFrame(g, w, h, '#0d1410');
      g.strokeStyle = '#3fe07a';
      g.lineWidth = 4;
      g.beginPath(); g.moveTo(80, 160); g.lineTo(940, 160); g.stroke();
      for (let i = 0; i < 5; i += 1) {
        const x = 160 + i * 180;
        g.beginPath(); g.moveTo(x, 160); g.lineTo(x, 300); g.stroke();
        g.strokeStyle = i === 1 || i === 4 ? '#ff4d4d' : '#3fe07a';
        g.strokeRect(x - 30, 300, 60, 60);
        g.strokeStyle = '#3fe07a';
        g.fillStyle = '#9fe8b0';
        g.font = `500 22px ${MONO}`;
        g.fillText(`CB-${i + 1}`, x - 28, 400);
      }
      g.fillStyle = '#ff4d4d';
      g.font = `700 34px ${MONO}`;
      g.fillText('MAINS LOST 18:52 · UPS: EXAM SERVER ONLY', 60, 520);
      g.fillStyle = '#9fe8b0';
      g.font = `600 30px ${MONO}`;
      g.fillText('WRC POWER HOUSE · 11 kV / 400 V', 60, 90);
    },
  },
  // A guard register, open (Mama's desk, M9).
  'paper:register': {
    w: 1024, h: 640, draw: (g, w, h) => {
      g.fillStyle = '#efe6cf';
      g.fillRect(0, 0, w, h);
      g.fillStyle = 'rgba(0,0,0,0.25)';
      g.fillRect(w / 2 - 3, 0, 6, h);
      g.strokeStyle = 'rgba(60,90,160,0.4)';
      g.lineWidth = 1.5;
      for (let y = 70; y < h; y += 44) { g.beginPath(); g.moveTo(20, y); g.lineTo(w - 20, y); g.stroke(); }
      handLines(g, [['17:40  IN  delivery (tea)', '#24304a'], ['18:30  OUT  Sumit (visitor, alumnus)', '#24304a'], ['18:40  IN  volunteers x3', '#24304a'],
        ['18:52  power cut - noted', '#24304a']], 40, 104, 30, 88);
      handLines(g, [['23:05  round: motorbike', '#24304a'], ['   still in parking!', '#c0262e'], ['   (Sumit babu?)', '#c0262e']], 540, 104, 30, 88);
    },
  },
  // The fest poster (the planning office, corridors).
  'poster:fest': {
    w: 512, h: 724, draw: (g, w, h) => {
      const gr = g.createLinearGradient(0, 0, 0, h);
      gr.addColorStop(0, '#f2a93b');
      gr.addColorStop(1, '#c2410c');
      g.fillStyle = gr;
      g.fillRect(0, 0, w, h);
      g.fillStyle = '#fff';
      g.font = `800 74px ${SANS}`;
      g.textAlign = 'center';
      g.fillText('WRC', w / 2, 160);
      g.fillText('TECH FEST', w / 2, 250);
      g.font = `600 32px ${SANS}`;
      g.fillText('TOMORROW · 7:00 AM', w / 2, 330);
      g.fillText('Go-kart race · Robotics', w / 2, 460);
      g.fillText('Project expo · Food', w / 2, 510);
      g.font = `600 24px ${SANS}`;
      g.fillText('IOE PASHCHIMANCHAL CAMPUS', w / 2, h - 50);
    },
  },
  // Pinned notes and printouts (the investigation room).
  notes: {
    w: 768, h: 512, draw: (g, w, h) => {
      cork(g, w, h);
      card(g, 40, 40, 200, 140, ['catalogue', 'WIPED 18:55'], -0.06, '#fff4b8');
      card(g, 280, 60, 210, 150, ['drones: 23', 'relay where?'], 0.05);
      card(g, 530, 40, 190, 140, ['ask Krishna Dai', 'saw someone'], -0.03, '#d7f0ff');
      card(g, 120, 270, 230, 160, ['backup key', '= door log'], 0.04, '#fff4b8');
      card(g, 420, 280, 260, 160, ['MITRA logs', 'locked to me??'], -0.05, '#ffd9d0');
    },
  },
};

const CACHE = new Map<string, THREE.Material>();

/** The material for a picture (null for an unknown name). Made once; screens glow. */
export function storyMaterial(name: string): THREE.Material | null {
  const hit = CACHE.get(name);
  if (hit) return hit;
  const def = DEFS[name];
  if (!def || typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = def.w;
  canvas.height = def.h;
  const g = canvas.getContext('2d')!;
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  const redraw = () => {
    g.clearRect(0, 0, def.w, def.h);
    def.draw(g, def.w, def.h, redraw);
    tex.needsUpdate = true;
  };
  def.draw(g, def.w, def.h, redraw);
  const mat = def.screen
    ? new THREE.MeshStandardMaterial({ map: tex, emissiveMap: tex, emissive: new THREE.Color(0xffffff), emissiveIntensity: 0.85, roughness: 0.35, metalness: 0 })
    : litIndoors(new THREE.MeshStandardMaterial({ map: tex, roughness: 0.85, metalness: 0 }));
  CACHE.set(name, mat);
  return mat;
}

/** Every picture name (for the story checker and tests). */
export const STORY_TEXTURES = Object.keys(DEFS);
