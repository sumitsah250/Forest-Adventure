// The WRC Quarters: the staff houses south of the campus wall (the grid of small mapped houses at about x 60-250,
// z 105-250), as the tour video shows them (7:36-8:50, the "WRC Quarters" caption).
//
// Old stone houses of one design: walls of dark grey rubble laid in a cobweb pattern, every stone outlined by raised
// pale pointing; window openings in projecting pale-yellow concrete surrounds with cream frames, yellow hoods over
// the ground-floor windows and yellow sill bands under the upper ones; a pale-yellow wall plate under the eaves; a
// dark sheet roof of one slope (high on the road side) with deep overhangs, the stone gable walls rising with it.
// The taller blocks (three storeys) have concrete balconies with solid parapets on the front and hipped roofs.
// Round them: laundry lines, banana plants, a few parked cars and scooters.
//
// Every house in the estate is one CustomExterior (customExteriors.ts AREAS, by where it stands). They are not
// walk-in. Their walls, roofs and dressing are gathered from all the houses and drawn as a handful of meshes for the
// whole estate (they are built one after another without a pause, so the meshes go up once the last is done).

import * as THREE from 'three';
import { GeoBuilder } from '../render/geoBuilder.ts';
import { surfaceMaterial } from '../render/textureLibrary.ts';
import type { PhysicsWorld } from '../physics/physics.ts';
import type { CustomExterior, ExteriorCtx } from './customExteriors.ts';
import { AtlasWalls, atlasCanvas, box, canvasTexture, face, hipRoof, layeredMaterial, placed } from './exteriorKit.ts';
import { DATA, pointInPoly, polyArea, segDist, type BuildingData, type Pt } from './geo.ts';
import type { ShellBuilders } from './interior.ts';

const V3 = THREE.Vector3;
const UP = new V3(0, 1, 0);
const C = (s: string) => new THREE.Color(s);

/** Colours as filmed (the overcast video exposed for the sky: the walls lifted back to their paint). */
const COL = {
  stone: '#86837a',
  yellow: '#cbbb7c',
  cream: '#e7e0c8',
  hood: '#d5cca0',
  concrete: '#a39f93',
  // (A tint on the corrugated sheet's own grey: the roofs come out a dark grey-green.)
  roof: '#8b928d',
  soffit: '#5d574e',
  fascia: '#3f4340',
  door: '#5b3a24',
  steel: '#6d7275',
  glass: '#2b3235',
};

// ------------------------------------------------------------------ which houses

/** Where the estate stands: unnamed, not walk-in houses of 50 to 180 m² in this box. */
export function isQuarter(b: BuildingData, cx: number, cz: number): boolean {
  if (b.name || b.ref || b.inside || b.standIn) return false;
  if (cx < 58 || cx > 250 || cz < 105 || cz > 252) return false;
  const a = Math.abs(polyArea(b.pts));
  return a >= 50 && a <= 180;
}

// ------------------------------------------------------------------ the bay atlas

/** Rows of the atlas: the ground floor, the floors above, and the end walls (a small window). */
const ROW_GROUND = 0;
const ROW_UPPER = 1;
const ROW_END = 2;

/**
 * One bay (3 m) and storey (about 2.9 m) per 256 px cell. Map: the stone's base colour (red in the mask: the rubble
 * layer), the yellow surrounds, bands and the concrete plinth (green: the painted concrete's grain), the glass.
 */
function atlas(): { map: THREE.CanvasTexture; mask: THREE.CanvasTexture } {
  const rows = 3;
  const map = atlasCanvas(rows);
  const mask = atlasCanvas(rows);
  const g = map.g;
  const m = mask.g;
  for (let r = 0; r < rows; r += 1) {
    const y = map.row(r);
    g.fillStyle = COL.stone;
    g.fillRect(0, y, 256, 256);
    m.fillStyle = '#ff0000';
    m.fillRect(0, y, 256, 256);
  }
  const paint = (r: number, col: string, x: number, y: number, w: number, h: number) => {
    g.fillStyle = col;
    g.fillRect(x, map.row(r) + y, w, h);
    m.fillStyle = '#00ff00';
    m.fillRect(x, map.row(r) + y, w, h);
  };
  /** A window: the yellow surround, cream casements and dark glass with curtains behind some panes. */
  const win = (r: number, x0: number, x1: number, top: number, bot: number, panes: number) => {
    const y = map.row(r);
    paint(r, COL.yellow, x0 - 11, top - 11, x1 - x0 + 22, bot - top + 19);
    g.fillStyle = 'rgba(0,0,0,0.28)';
    g.fillRect(x0 - 11, y + bot + 8, x1 - x0 + 22, 3);
    paint(r, COL.cream, x0, top, x1 - x0, bot - top);
    const pw = (x1 - x0 - 4 * (panes + 1)) / panes;
    for (let k = 0; k < panes; k += 1) {
      const px = x0 + 4 + k * (pw + 4);
      const ph = bot - top - 8;
      const gr = g.createLinearGradient(px, y + top, px + pw * 0.6, y + bot);
      gr.addColorStop(0, '#59656a');
      gr.addColorStop(0.5, '#2c3336');
      gr.addColorStop(1, '#3b4447');
      g.fillStyle = gr;
      g.fillRect(px, y + top + 4, pw, ph);
      // Curtains: a printed one drawn across some panes, a pale net on others.
      if ((k + r) % 3 === 0) {
        g.fillStyle = r === ROW_UPPER ? 'rgba(196,92,84,0.55)' : 'rgba(214,206,182,0.5)';
        g.fillRect(px + 2, y + top + 6, pw * 0.55, ph - 4);
      }
      m.fillStyle = '#000000';
      m.fillRect(px, y + top + 4, pw, ph);
    }
    // The transom.
    paint(r, COL.cream, x0, top + Math.round((bot - top) * 0.28), x1 - x0, 4);
  };
  // Ground floor: the concrete plinth band, the window (sill 0.95 m, head 2.05 m), the yellow hood over it.
  paint(ROW_GROUND, COL.concrete, 0, 230, 256, 26);
  g.fillStyle = 'rgba(0,0,0,0.15)';
  g.fillRect(0, map.row(ROW_GROUND) + 230, 256, 2);
  win(ROW_GROUND, 66, 190, 76, 172, 3);
  paint(ROW_GROUND, COL.yellow, 42, 52, 172, 13);
  // Upper floors: the window, and the yellow sill band under it.
  win(ROW_UPPER, 66, 190, 70, 166, 3);
  paint(ROW_UPPER, COL.yellow, 40, 184, 176, 11);
  // End walls: a small window.
  win(ROW_END, 98, 158, 92, 158, 2);
  return { map: canvasTexture(map.c), mask: canvasTexture(mask.c, false) };
}

// ------------------------------------------------------------------ materials

interface Mats {
  wall: THREE.MeshStandardMaterial;
  plain: THREE.MeshStandardMaterial;
  roof: THREE.MeshStandardMaterial;
  paint: THREE.MeshStandardMaterial;
  steel: THREE.MeshStandardMaterial;
}
let MATS: Mats | null = null;

/** The rubble: rock_wall_14's dark stones in pale mortar, read as light and dark over the stone grey (stones 20-40 cm). */
const RUBBLE = { slug: 'rock_wall_14' as const, mode: 'detail' as const, scale: 2.1, albedo: 0.5, relief: 1.1 };

/** A material showing a texture set by its own UVs (metres), filled in once the set has loaded. */
function uvMaterial(slug: 'corrugated_iron', o: { metalness: number }): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85 });
  void surfaceMaterial(slug, { vertexColors: true, side: THREE.DoubleSide, metalness: o.metalness }).then((t) => {
    m.copy(t);
    m.needsUpdate = true;
  });
  return m;
}

function mats(): Mats {
  if (MATS) return MATS;
  const a = atlas();
  MATS = {
    wall: layeredMaterial('quarters-wall', { map: a.map }, [
      { ...RUBBLE, weight: 'wtM.r' },
      { slug: 'painted_concrete', mode: 'detail', weight: 'wtM.g', albedo: 0.4, relief: 0.4 },
    ], a.mask),
    plain: layeredMaterial('quarters-stone', { color: COL.stone }, [RUBBLE]),
    roof: uvMaterial('corrugated_iron', { metalness: 0.2 }),
    paint: layeredMaterial('quarters-paint', { roughness: 0.9, side: THREE.DoubleSide }, [{ slug: 'painted_concrete', mode: 'detail', albedo: 0.35, relief: 0.4 }]),
    steel: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.5 }),
  };
  return MATS;
}

// ------------------------------------------------------------------ the estate's builders

interface Estate {
  wall: GeoBuilder;
  plain: GeoBuilder;
  roof: GeoBuilder;
  paint: GeoBuilder;
  steel: GeoBuilder;
}
let EST: Estate | null = null;
/** This house's wall faces as world.ts lays them (u in bays, v in storeys), re-laid on the atlas in build(). */
let RAW: { facade: GeoBuilder; plain: GeoBuilder } | null = null;

/** The estate's meshes, once every house is built (the houses go up in one go: after them, the first pause). */
function estate(group: THREE.Group): Estate {
  if (EST) return EST;
  const e: Estate = { wall: new GeoBuilder(), plain: new GeoBuilder(), roof: new GeoBuilder(), paint: new GeoBuilder(), steel: new GeoBuilder() };
  EST = e;
  queueMicrotask(() => {
    const m = mats();
    const add = (g: GeoBuilder, mat: THREE.Material, name: string, shadow = true) => {
      if (!g.idx.length) return;
      const mesh = new THREE.Mesh(g.build(), mat);
      mesh.castShadow = shadow;
      mesh.receiveShadow = true;
      mesh.name = name;
      group.add(mesh);
    };
    add(e.wall, m.wall, 'quarters-walls');
    add(e.plain, m.plain, 'quarters-stone');
    add(e.roof, m.roof, 'quarters-roofs');
    add(e.paint, m.paint, 'quarters-paint');
    add(e.steel, m.steel, 'quarters-steel', false);
    if (EST === e) EST = null;
  });
  return e;
}

/** Copies a builder's quads (as world.ts emits them: a, b, c then a, c, d) into another (an atlas re-lays them). */
function replay(from: GeoBuilder, to: GeoBuilder): void {
  const P = (i: number) => new V3(from.pos[i * 3], from.pos[i * 3 + 1], from.pos[i * 3 + 2]);
  const N = (i: number) => new V3(from.nor[i * 3], from.nor[i * 3 + 1], from.nor[i * 3 + 2]);
  const Cc = (i: number) => new THREE.Color(from.col[i * 3], from.col[i * 3 + 1], from.col[i * 3 + 2]);
  const v = (i: number) => to.vert(P(i), N(i), from.uv[i * 2], from.uv[i * 2 + 1], 1, from.wind[i], Cc(i));
  for (let k = 0; k + 5 < from.idx.length; k += 6) {
    const [a, b, c, , , d] = from.idx.slice(k, k + 6);
    to.quad(v(a), v(b), v(c), v(d));
  }
}

// ------------------------------------------------------------------ small helpers

/** A deterministic 0..1 from a point and a salt. */
function hash(x: number, z: number, k: number): number {
  const s = Math.sin(x * 12.9898 + z * 78.233 + k * 37.719) * 43758.5453;
  return s - Math.floor(s);
}

/** The house's frame: u along its long side, v across it (hw), from its oriented rectangle. */
interface Frame {
  cx: number;
  cz: number;
  ux: number;
  uz: number;
  vx: number;
  vz: number;
  hl: number;
  hw: number;
  ry: number;
}

function frameOf(r: ExteriorCtx['rect']): Frame {
  const ux = Math.cos(r.angle);
  const uz = Math.sin(r.angle);
  return { cx: r.cx, cz: r.cz, ux, uz, vx: -uz, vz: ux, hl: r.hl, hw: r.hw, ry: Math.atan2(-uz, ux) };
}

const at = (f: Frame, u: number, v: number): Pt => [f.cx + f.ux * u + f.vx * v, f.cz + f.uz * u + f.vz * v];
const p3 = (f: Frame, u: number, v: number, y: number) => {
  const [x, z] = at(f, u, v);
  return new V3(x, y, z);
};

/** A box in the house's frame (centre u, v, y; sizes along u, up, along v), and its collider if `solid`. */
function fbox(g: GeoBuilder, f: Frame, u: number, v: number, y: number, su: number, sy: number, sv: number, col: THREE.Color, physics?: PhysicsWorld, tag = 'rock'): void {
  const [x, z] = at(f, u, v);
  box(g, placed(x, y, z, f.ry), su, sy, sv, col);
  if (physics) physics.tag(physics.addBox({ x, y, z, hx: su / 2, hy: sy / 2, hz: sv / 2, rotY: f.ry }), tag);
}

const ROAD = /^(residential|service|unclassified|living_street|tertiary|secondary|primary|track)$/;
let ROADS: { a: Pt; b: Pt; half: number }[] | null = null;
function roads(): { a: Pt; b: Pt; half: number }[] {
  ROADS ??= DATA.lines
    .filter((l) => !l.area && ROAD.test(l.kind) && l.pts.length >= 2)
    .flatMap((l) => l.pts.slice(1).map((p, i) => ({ a: l.pts[i], b: p, half: (l.w ?? 4.5) / 2 })));
  return ROADS;
}

/** The nearest road to a point: its closest point and how far beyond its edge the point is. */
function nearestRoad(x: number, z: number): { px: number; pz: number; d: number; edge: number } | null {
  let best: { px: number; pz: number; d: number; edge: number } | null = null;
  for (const r of roads()) {
    const s = segDist(x, z, r.a, r.b);
    if (!best || s.d < best.d) best = { px: s.px, pz: s.pz, d: s.d, edge: s.d - r.half };
  }
  return best;
}

let NEAR: BuildingData[] | null = null;
/** Open ground: off every building (with a margin) and clear of the roads' edges by `road` metres. */
function clear(x: number, z: number, margin: number, road: number): boolean {
  NEAR ??= DATA.buildings.filter((b) => b.pts.some((p) => p[0] > 30 && p[0] < 280 && p[1] > 80 && p[1] < 280));
  for (const b of NEAR) {
    if (pointInPoly(x, z, b.pts)) return false;
    for (let i = 0; i < b.pts.length; i += 1) if (segDist(x, z, b.pts[i], b.pts[(i + 1) % b.pts.length]).d < margin) return false;
  }
  const r = nearestRoad(x, z);
  return !r || r.edge > road;
}

// ------------------------------------------------------------------ the roofs

/**
 * One slope over the house's rectangle: the low eaves along v = -s·hw, the high side along v = +s·hw `rise` higher,
 * overhanging `over` all round (more at the eaves). The stone of the end walls rises under it, and the high side's
 * wall is carried up to it.
 */
function shedRoof(e: Estate, f: Frame, s: number, eave: number, rise: number, physics: PhysicsWorld): void {
  const { hl, hw } = f;
  const k = rise / (2 * hw);
  const oLow = 0.85;
  const oHigh = 0.6;
  const oEnd = 0.55;
  const T = 0.1;
  const yAt = (v: number) => eave + (v * s + hw) * k;
  const u0 = -hl - oEnd;
  const u1 = hl + oEnd;
  const vL = -s * (hw + oLow);
  const vH = s * (hw + oHigh);
  const slope = Math.sqrt(1 + k * k);
  const roof = C(COL.roof);
  const n = new V3(f.vx * -s * k, 1, f.vz * -s * k).normalize();
  // The top, UVs along the eaves and up the slope (metres).
  const top = [p3(f, u0, vL, yAt(vL) + T), p3(f, u1, vL, yAt(vL) + T), p3(f, u1, vH, yAt(vH) + T), p3(f, u0, vH, yAt(vH) + T)];
  const ids = top.map((p, i) => e.roof.vert(p, n, i === 0 || i === 3 ? u0 : u1, (i < 2 ? 0 : (2 * hw + oLow + oHigh) * slope), 1, 0, roof));
  // (Wound to face up.)
  const want = new V3().subVectors(top[1], top[0]).cross(new V3().subVectors(top[2], top[0])).dot(n) > 0;
  if (want) e.roof.quad(ids[0], ids[1], ids[2], ids[3]);
  else e.roof.quad(ids[0], ids[3], ids[2], ids[1]);
  // The underside and the edges, in the dark soffit and fascia.
  const under = [p3(f, u0, vL, yAt(vL)), p3(f, u1, vL, yAt(vL)), p3(f, u1, vH, yAt(vH)), p3(f, u0, vH, yAt(vH))];
  face(e.paint, under, n.clone().negate(), C(COL.soffit));
  const fascia = C(COL.fascia);
  for (let i = 0; i < 4; i += 1) {
    const j = (i + 1) % 4;
    const mid = new V3().addVectors(top[i], top[j]).multiplyScalar(0.5);
    const out = new V3(mid.x - f.cx, 0, mid.z - f.cz).normalize();
    face(e.paint, [under[i], under[j], top[j], top[i]], out, fascia);
  }
  // A collider for the slope (the roof's top and underside).
  const c = top.reduce((a, p) => a.add(p), new V3()).multiplyScalar(0.25);
  const pts: number[] = [];
  for (const p of [...top, ...under]) pts.push(p.x - c.x, p.y - c.y, p.z - c.z);
  physics.tag(physics.addConvex(new Float32Array(pts), c.x, c.y, c.z), 'metal');
  // The stone rising under the slope: the end walls' triangles and the high side's strip.
  const stone = new THREE.Color(1, 1, 1);
  for (const su of [-1, 1]) {
    const tri = [p3(f, su * hl, -s * hw, eave), p3(f, su * hl, s * hw, eave), p3(f, su * hl, s * hw, eave + rise)];
    face(e.plain, tri, new V3(f.ux * su, 0, f.uz * su), stone, (p) => [((p.x - f.cx) * f.vx + (p.z - f.cz) * f.vz) / 3, p.y / 3]);
  }
  const strip = [p3(f, -hl, s * hw, eave), p3(f, hl, s * hw, eave), p3(f, hl, s * hw, eave + rise), p3(f, -hl, s * hw, eave + rise)];
  face(e.plain, strip, new V3(f.vx * s, 0, f.vz * s), stone, (p) => [((p.x - f.cx) * f.ux + (p.z - f.cz) * f.uz) / 3, p.y / 3]);
  // The yellow wall plate along the top of the high side's strip, under the eaves.
  fbox(e.paint, f, 0, s * (hw + 0.02), eave + rise - 0.12, 2 * hl + 0.06, 0.24, 0.06, C(COL.yellow));
  if (rise > 0.3) {
    // Its collider: the strip and the end walls' triangles (a box to half their height is enough to stop a climb).
    const [x, z] = at(f, 0, s * (hw - 0.15));
    physics.tag(physics.addBox({ x, y: eave + rise / 2, z, hx: hl, hy: rise / 2, hz: 0.15, rotY: f.ry }), 'rock');
  }
}

// ------------------------------------------------------------------ dressing

/** A banana plant: a green-brown pseudo-stem and broad arching leaves, a few torn and browning. */
function banana(e: Estate, x: number, y: number, z: number, h: number, seed: number, physics: PhysicsWorld): void {
  const stem = C('#6d7a45');
  const n = 7;
  for (let i = 0; i < n; i += 1) {
    const a0 = (i / n) * Math.PI * 2;
    const a1 = ((i + 1) / n) * Math.PI * 2;
    const r0 = 0.13;
    const r1 = 0.08;
    const q = [
      new V3(x + Math.cos(a0) * r0, y, z + Math.sin(a0) * r0), new V3(x + Math.cos(a1) * r0, y, z + Math.sin(a1) * r0),
      new V3(x + Math.cos(a1) * r1, y + h, z + Math.sin(a1) * r1), new V3(x + Math.cos(a0) * r1, y + h, z + Math.sin(a0) * r1),
    ];
    face(e.paint, q, new V3(Math.cos((a0 + a1) / 2), 0, Math.sin((a0 + a1) / 2)), stem);
  }
  const leaves = 9 + Math.floor(hash(x, z, seed) * 4);
  const SEG = 6;
  for (let i = 0; i < leaves; i += 1) {
    const yaw = (i / leaves) * Math.PI * 2 + hash(x, z, seed + i) * 0.7;
    // Young leaves stand up from the crown, old ones arch out and hang.
    const age = hash(z, x, seed + i * 3);
    const len = 1.6 + hash(z, x, seed + i) * 0.9;
    const wid = 0.28 + hash(x + i, z, seed) * 0.1;
    const dry = hash(x, z + i, seed) < 0.14;
    const torn = hash(i, z, x) < 0.45;
    const g = hash(x + i, z + i, 3);
    const col = dry ? C('#857740') : C(g < 0.33 ? '#3f6e27' : g < 0.66 ? '#4a7a2c' : '#567f31');
    const dx = Math.cos(yaw);
    const dz = Math.sin(yaw);
    // The midrib: up at the leaf's angle, curving over and down under its own weight.
    const rib: THREE.Vector3[] = [];
    const up0 = 1.25 - age * 0.9;
    for (let k = 0; k <= SEG; k += 1) {
      const t = k / SEG;
      const a = up0 - t * t * (1.6 + age * 0.6);
      const s = len * t;
      // Integrate the slope roughly: out and up by the angle along the way.
      const out = 0.08 + s * Math.cos(Math.max(-1.2, Math.min(1.3, a)) * 0.85);
      const rise = s * Math.sin(Math.max(-1.2, Math.min(1.3, a)) * 0.85) * 0.9;
      rib.push(new V3(x + dx * out, y + h - 0.15 + rise, z + dz * out));
    }
    const sx = -dz;
    const sz = dx;
    for (let k = 0; k < SEG; k += 1) {
      const w0 = wid * Math.min(1, Math.sin(((k + 0.25) / (SEG + 0.3)) * Math.PI) * 1.4);
      const w1 = wid * Math.min(1, Math.sin(((k + 1.25) / (SEG + 0.3)) * Math.PI) * 1.4);
      for (const side of [-1, 1]) {
        // A torn leaf: gaps in its blade on one side.
        if (torn && side > 0 && k % 2 === 1) continue;
        const a = rib[k];
        const b = rib[k + 1];
        // The blade folds down from the midrib.
        const q = [a, b, new V3(b.x + sx * w1 * side, b.y - w1 * 0.35, b.z + sz * w1 * side), new V3(a.x + sx * w0 * side, a.y - w0 * 0.35, a.z + sz * w0 * side)];
        face(e.paint, q, UP, col);
      }
    }
  }
  physics.tag(physics.addBox({ x, y: y + h / 2, z, hx: 0.14, hy: h / 2, hz: 0.14 }), 'wood');
}

const CLOTHES = ['#c8312e', '#2f57a8', '#e9e6dc', '#d9729b', '#2a2a2e', '#6a3f8f', '#e0b23a', '#4f9bb8', '#b5452d', '#f1f0ea'];

/** A laundry line: two steel posts, a wire between them, and the washing on it. */
function laundry(e: Estate, a: Pt, b: Pt, ground: (x: number, z: number) => number, seed: number, physics: PhysicsWorld): void {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const ry = Math.atan2(-(b[1] - a[1]), b[0] - a[0]);
  const ux = (b[0] - a[0]) / len;
  const uz = (b[1] - a[1]) / len;
  const steel = C(COL.steel);
  const ya = ground(a[0], a[1]);
  const yb = ground(b[0], b[1]);
  const H = 1.85;
  for (const [p, y] of [[a, ya], [b, yb]] as [Pt, number][]) {
    box(e.steel, placed(p[0], y + H / 2, p[1], ry), 0.05, H, 0.05, steel);
    physics.tag(physics.addBox({ x: p[0], y: y + H / 2, z: p[1], hx: 0.04, hy: H / 2, hz: 0.04 }), 'metal');
  }
  const wy = (ya + yb) / 2 + H - 0.08;
  box(e.steel, placed((a[0] + b[0]) / 2, wy, (a[1] + b[1]) / 2, ry), len, 0.012, 0.012, steel);
  // The washing: shirts, towels and saris pegged along it.
  let s = 0.25;
  let k = 0;
  while (s < len - 0.4) {
    const w = 0.35 + hash(a[0] + k, a[1], seed) * 0.45;
    const h = 0.45 + hash(a[1], a[0] + k, seed) * 0.55;
    if (s + w > len - 0.2) break;
    const col = C(CLOTHES[Math.floor(hash(seed, k, a[0]) * CLOTHES.length)]);
    const x0 = a[0] + ux * s;
    const z0 = a[1] + uz * s;
    const x1 = a[0] + ux * (s + w);
    const z1 = a[1] + uz * (s + w);
    const sag = 0.03;
    const q = [new V3(x0, wy - sag, z0), new V3(x1, wy - sag, z1), new V3(x1, wy - h, z1), new V3(x0, wy - h, z0)];
    face(e.paint, q, new V3(-uz, 0, ux), col);
    s += w + 0.08 + hash(k, seed, a[1]) * 0.3;
    k += 1;
  }
}

/** A small hatchback or a jeep, parked: body, cabin with dark glass, wheels; one solid box. */
function car(e: Estate, x: number, y: number, z: number, ry: number, seed: number, physics: PhysicsWorld): void {
  const cols = ['#c9c4b8', '#9da2a6', '#e8e8e4', '#7a2a2a', '#3b4a63', '#b8ab92'];
  const body = C(cols[Math.floor(hash(x, z, seed) * cols.length)]);
  const jeep = hash(z, x, seed) < 0.3;
  const L = jeep ? 4.3 : 3.7;
  const W = jeep ? 1.75 : 1.62;
  const cos = Math.cos(ry);
  const sin = Math.sin(ry);
  // Local (along, up, across) to world.
  const P = (a: number, c: number) => [x + cos * a + sin * c, z - sin * a + cos * c] as Pt;
  const b = (a: number, yy: number, c: number, sa: number, sy: number, sc: number, col: THREE.Color, g = e.paint) => {
    const [px, pz] = P(a, c);
    box(g, placed(px, y + yy, pz, ry), sa, sy, sc, col);
  };
  const glass = C(COL.glass);
  const dark = C('#1c1c1c');
  b(0, 0.62, 0, L, 0.52, W, body);
  const cabL = jeep ? 2.5 : 2.1;
  const cabY = jeep ? 1.26 : 1.16;
  const cabH = jeep ? 0.78 : 0.58;
  b(jeep ? -0.35 : -0.15, cabY, 0, cabL, cabH, W - 0.12, body);
  b(jeep ? -0.35 : -0.15, cabY + 0.02, 0, cabL + 0.03, cabH - 0.18, W - 0.08, glass);
  // Bumpers, lamps and the number plate.
  b(L / 2 + 0.02, 0.5, 0, 0.08, 0.18, W - 0.1, dark);
  b(-L / 2 - 0.02, 0.5, 0, 0.08, 0.18, W - 0.1, dark);
  b(L / 2 + 0.03, 0.75, 0, 0.04, 0.12, 0.42, C('#b8322c'));
  for (const sa of [-1, 1]) for (const sc of [-1, 1]) {
    // Wheels: short octagonal drums.
    const [wx, wz] = P(sa * (L / 2 - 0.68), sc * (W / 2 - 0.02));
    const r = jeep ? 0.36 : 0.3;
    const ax = new V3(sin * sc, 0, cos * sc);
    const fw = new V3(cos, 0, -sin);
    const ring: THREE.Vector3[] = [];
    for (let k = 0; k < 8; k += 1) {
      const t = (k / 8) * Math.PI * 2;
      ring.push(new V3(wx + fw.x * Math.cos(t) * r, y + r + Math.sin(t) * r, wz + fw.z * Math.cos(t) * r));
    }
    for (let k = 0; k < 8; k += 1) {
      const a = ring[k];
      const c = ring[(k + 1) % 8];
      const off = ax.clone().multiplyScalar(0.11);
      const n = new V3().addVectors(a, c).multiplyScalar(0.5).sub(new V3(wx, y + r, wz)).normalize();
      face(e.paint, [a.clone().sub(off), c.clone().sub(off), c.clone().add(off), a.clone().add(off)], n, dark);
    }
    face(e.paint, ring.map((p) => p.clone().add(ax.clone().multiplyScalar(0.11))), ax, C('#4a4a4a'));
  }
  const [cx, cz] = P(0, 0);
  physics.tag(physics.addBox({ x: cx, y: y + 0.8, z: cz, hx: L / 2, hy: 0.78, hz: W / 2, rotY: ry }), 'metal');
}

/** A scooter on its stand. */
function scooter(e: Estate, x: number, y: number, z: number, ry: number, seed: number, physics: PhysicsWorld): void {
  const cols = ['#1f3f8f', '#b02a2a', '#1b1b1b', '#e2e2de', '#6b6f73'];
  const col = C(cols[Math.floor(hash(x, z, seed) * cols.length)]);
  const dark = C('#1a1a1a');
  const cos = Math.cos(ry);
  const sin = Math.sin(ry);
  const b = (a: number, yy: number, sa: number, sy: number, sc: number, c: THREE.Color) => box(e.paint, placed(x + cos * a, y + yy, z - sin * a, ry, 0.0), sa, sy, sc, c);
  b(0.55, 0.26, 0.5, 0.5, 0.1, dark);
  b(-0.55, 0.26, 0.5, 0.5, 0.1, dark);
  b(-0.1, 0.55, 1.0, 0.35, 0.36, col);
  b(-0.25, 0.8, 0.6, 0.12, 0.3, dark);
  b(0.48, 0.75, 0.12, 0.6, 0.28, col);
  b(0.5, 1.08, 0.08, 0.06, 0.65, dark);
  physics.tag(physics.addBox({ x, y: y + 0.55, z, hx: 0.9, hy: 0.55, hz: 0.3, rotY: ry }), 'metal');
}

// ------------------------------------------------------------------ the house

function build(ctx: ExteriorCtx): void {
  const e = estate(ctx.group);
  const raw = RAW;
  RAW = null;
  const { physics, ground, floor, b } = ctx;
  const f = frameOf(ctx.rect);
  const cx = f.cx;
  const cz = f.cz;
  const storeys = Math.max(1, ctx.storeys);
  const sH = ctx.storeyH;
  const eave = ctx.top;
  const area = Math.abs(polyArea(ctx.pts));
  const fill = area / (4 * f.hl * f.hw);

  // The front: the side facing the nearest road (the door's side; the roof is high there).
  const road = nearestRoad(cx, cz);
  const toRoad = road ? new V3(road.px - cx, 0, road.pz - cz).normalize() : new V3(f.vx, 0, f.vz);
  const dv = toRoad.x * f.vx + toRoad.z * f.vz;
  let s = dv >= 0 ? 1 : -1;
  // A surveyed ridge point says which side is high.
  if (b.roofRidge) s = (b.roofRidge[0] - cx) * f.vx + (b.roofRidge[1] - cz) * f.vz >= 0 ? 1 : -1;

  // The walls, re-laid on the atlas: the ground floor and the floors above on the long sides, the end walls with
  // their small windows.
  if (raw) {
    const walls = new AtlasWalls(3, (storey, n) => {
      if (Math.abs(n.x * f.ux + n.z * f.uz) > 0.7) return ROW_END;
      return storey === 0 ? ROW_GROUND : ROW_UPPER;
    });
    replay(raw.facade, walls);
    e.wall.append(walls);
    e.plain.append(raw.plain);
  }

  // The roof.
  const tall = storeys >= 3;
  const partTop = b.parts?.[0] ? floor + b.parts[0].height : 0;
  const rise = Math.max(1.1, Math.min(3.2, b.roofRise ?? (partTop > eave + 1 ? partTop - eave : 1.6 + hash(cx, cz, 9) * 0.6)));
  if (tall) {
    // The three-storey blocks: a low hipped roof with deep eaves over a yellow wall plate.
    hipRoof(e.roof, f.cx, f.cz, Math.atan2(f.uz, f.ux), f.hl + 0.8, f.hw + 0.8, eave + 0.05, Math.min(2.2, f.hw * 0.42), C(COL.roof));
    const c = [p3(f, -f.hl - 0.8, -f.hw - 0.8, eave + 0.05), p3(f, f.hl + 0.8, -f.hw - 0.8, eave + 0.05), p3(f, f.hl + 0.8, f.hw + 0.8, eave + 0.05), p3(f, -f.hl - 0.8, f.hw + 0.8, eave + 0.05)];
    face(e.paint, c, new V3(0, -1, 0), C(COL.soffit));
    const pts: number[] = [];
    const mid = new V3(f.cx, eave + 0.6, f.cz);
    for (const p of c) pts.push(p.x - mid.x, p.y - mid.y, p.z - mid.z);
    pts.push(0, Math.min(2.2, f.hw * 0.42) - 0.55, 0);
    physics.tag(physics.addConvex(new Float32Array(pts), mid.x, mid.y, mid.z), 'metal');
  } else if (fill > 0.8) {
    shedRoof(e, f, s, eave, rise, physics);
  } else {
    // An irregular outline: a flat concrete slab with a low stone parapet's worth of overhang.
    const c = [p3(f, -f.hl - 0.4, -f.hw - 0.4, eave + 0.12), p3(f, f.hl + 0.4, -f.hw - 0.4, eave + 0.12), p3(f, f.hl + 0.4, f.hw + 0.4, eave + 0.12), p3(f, -f.hl - 0.4, f.hw + 0.4, eave + 0.12)];
    face(e.paint, c, UP, C(COL.concrete));
  }

  // The yellow wall plate round the top of the walls (under the eaves).
  const pts = ctx.pts;
  const yellow = C(COL.yellow);
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const c = pts[(i + 1) % pts.length];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (len < 0.5) continue;
    const ry = Math.atan2(-(c[1] - a[1]), c[0] - a[0]);
    const nx = (c[1] - a[1]) / len;
    const nz = -(c[0] - a[0]) / len;
    box(e.paint, placed((a[0] + c[0]) / 2 + nx * 0.03, eave - 0.13, (a[1] + c[1]) / 2 + nz * 0.03, ry), len + 0.04, 0.26, 0.06, yellow);
  }

  // The front wall (the outline's longest edge facing the road side): hoods over the ground-floor windows, the door,
  // balconies on the tall blocks.
  let front = -1;
  let frontScore = -Infinity;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const c = pts[(i + 1) % pts.length];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (len < 2.6) continue;
    const nx = (c[1] - a[1]) / len;
    const nz = -(c[0] - a[0]) / len;
    const sc = (nx * toRoad.x + nz * toRoad.z) * 10 + len * 0.1;
    if (sc > frontScore) {
      frontScore = sc;
      front = i;
    }
  }
  const gy = (x: number, z: number) => ground.heightAt(x, z);
  if (front >= 0) {
    const a = pts[front];
    const c = pts[(front + 1) % pts.length];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const ux = (c[0] - a[0]) / len;
    const uz = (c[1] - a[1]) / len;
    const nx = uz;
    const nz = -ux;
    const ry = Math.atan2(-uz, ux);
    const bays = Math.max(1, Math.round(len / (ctx.bay || 3)));
    const bw = len / bays;
    const door = Math.min(bays - 1, Math.floor(bays / 2));
    const W = (sx: number, t: number): Pt => [a[0] + ux * sx + nx * t, a[1] + uz * sx + nz * t];
    for (let k = 0; k < bays; k += 1) {
      const sm = (k + 0.5) * bw;
      if (k === door) {
        // The door: a timber leaf in a yellow frame, a glazed light beside it (over the window the atlas paints), a step.
        const [dx, dz] = W(sm, 0.04);
        box(e.paint, placed(dx, floor + 1.12, dz, ry), 1.72, 2.28, 0.06, yellow);
        const [lx, lz] = W(sm - 0.28, 0.08);
        box(e.paint, placed(lx, floor + 1.06, lz, ry), 0.92, 2.08, 0.04, C(COL.door));
        const [gx, gz] = W(sm + 0.48, 0.08);
        box(e.paint, placed(gx, floor + 1.3, gz, ry), 0.52, 1.5, 0.03, C(COL.glass));
        const [sx, sz] = W(sm - 0.1, 0.45);
        const sy = gy(sx, sz);
        const top = Math.max(sy + 0.05, floor - 0.02);
        box(e.paint, placed(sx, (top + sy - 0.3) / 2, sz, ry), 1.5, top - sy + 0.3, 0.8, C(COL.concrete));
        physics.tag(physics.addBox({ x: sx, y: (top + sy - 0.3) / 2, z: sz, hx: 0.75, hy: (top - sy + 0.3) / 2, hz: 0.4, rotY: ry }), 'rock');
      } else {
        // The ground-floor window's concrete hood (paler than the surrounds).
        const [hx, hz] = W(sm, 0.17);
        box(e.paint, placed(hx, floor + sH * (196 / 256), hz, ry), bw * 0.68, 0.09, 0.34, C(COL.hood));
      }
    }
    // Balconies on the tall blocks: a concrete slab and solid parapet across the middle of the front, every floor up.
    if (tall) {
      const bl = Math.min(len - 1.2, Math.max(3, len * 0.6));
      const concrete = C('#a8a59b');
      for (let fl = 1; fl < storeys; fl += 1) {
        const y = floor + fl * sH;
        const [x, z] = W(len / 2, 0.6);
        box(e.paint, placed(x, y - 0.08, z, ry), bl, 0.16, 1.2, concrete);
        const [px, pz] = W(len / 2, 1.16);
        box(e.paint, placed(px, y + 0.45, pz, ry), bl, 0.9, 0.1, concrete);
        for (const side of [-1, 1]) {
          const [ex, ez] = W(len / 2 + side * (bl / 2 - 0.05), 0.65);
          box(e.paint, placed(ex, y + 0.45, ez, ry), 0.1, 0.9, 1.0, concrete);
        }
        physics.tag(physics.addBox({ x, y: y + 0.4, z, hx: bl / 2, hy: 0.56, hz: 0.6, rotY: ry }), 'rock');
      }
    }

    // In front: washing on a line, a parked car or scooter now and then.
    const h1 = hash(cx, cz, 1);
    if (h1 < 0.42) {
      const t = 2.2 + hash(cx, cz, 2) * 0.8;
      const s0 = 0.6 + hash(cx, cz, 3) * Math.max(0, len - 5);
      const p0 = W(s0, t);
      const p1 = W(Math.min(len - 0.4, s0 + 3.2 + hash(cx, cz, 4)), t);
      if (clear(p0[0], p0[1], 0.6, 0.8) && clear(p1[0], p1[1], 0.6, 0.8)) laundry(e, p0, p1, gy, Math.floor(h1 * 1000), physics);
    }
    const h5 = hash(cx, cz, 5);
    if (h5 < 0.16) {
      const [x, z] = W(len * (0.25 + hash(cx, cz, 6) * 0.5), 4.2);
      if (clear(x, z, 2.2, -0.6)) car(e, x, gy(x, z), z, ry, Math.floor(h5 * 1000), physics);
    } else if (h5 < 0.34) {
      const [x, z] = W(len * (0.15 + hash(cx, cz, 7) * 0.2), 1.6);
      if (clear(x, z, 1.0, 0.5)) scooter(e, x, gy(x, z), z, ry + Math.PI / 2 + (hash(cx, cz, 8) - 0.5) * 0.6, Math.floor(h5 * 1000), physics);
    }
  }

  // The windows' projecting concrete surrounds on the long walls (where the atlas paints them: jambs, head, sill).
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const c = pts[(i + 1) % pts.length];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (len < 2.6) continue;
    const ux = (c[0] - a[0]) / len;
    const uz = (c[1] - a[1]) / len;
    const nx = uz;
    const nz = -ux;
    if (Math.abs(nx * f.ux + nz * f.uz) > 0.7) continue;
    const ry = Math.atan2(-uz, ux);
    const bays = Math.max(1, Math.round(len / (ctx.bay || 3)));
    const bw = len / bays;
    const door = i === front ? Math.min(bays - 1, Math.floor(bays / 2)) : -1;
    const W = (sx: number, t: number): Pt => [a[0] + ux * sx + nx * t, a[1] + uz * sx + nz * t];
    for (let st = 0; st < storeys; st += 1) {
      const yb = floor + st * sH;
      const [v0, v1] = st === 0 ? [84 / 256, 180 / 256] : [90 / 256, 186 / 256];
      const y0 = yb + sH * v0;
      const y1 = yb + sH * v1;
      for (let k = 0; k < bays; k += 1) {
        if (st === 0 && k === door) continue;
        const s0 = k * bw + bw * (60 / 256);
        const s1 = k * bw + bw * (196 / 256);
        const box2 = (sa: number, sb: number, ya: number, yy: number, depth: number) => {
          const [x, z] = W((sa + sb) / 2, depth / 2);
          box(e.paint, placed(x, (ya + yy) / 2, z, ry), sb - sa, yy - ya, depth, yellow);
        };
        box2(s0, s0 + 0.11, y0, y1, 0.09);
        box2(s1 - 0.11, s1, y0, y1, 0.09);
        box2(s0, s1, y1 - 0.02, y1 + 0.1, 0.1);
        box2(s0 - 0.05, s1 + 0.05, y0 - 0.1, y0 + 0.01, 0.14);
      }
    }
  }

  // Banana plants in the yards: a clump at a back or side corner of most houses.
  const clumps = hash(cx, cz, 11) < 0.7 ? 1 + Math.floor(hash(cx, cz, 12) * 2.2) : 0;
  for (let k = 0; k < clumps; k += 1) {
    const cu = (hash(cx, cz, 13 + k) < 0.5 ? -1 : 1) * (f.hl + 1.4 + hash(cx, cz, 15 + k) * 1.2);
    const cv = -s * (f.hw * (hash(cx, cz, 17 + k) * 1.6 - 0.6));
    const [x, z] = at(f, cu, cv);
    const stems = 2 + Math.floor(hash(x, z, 19) * 3);
    for (let j = 0; j < stems; j += 1) {
      const a = hash(x, z, 21 + j) * Math.PI * 2;
      const r = j === 0 ? 0 : 0.5 + hash(z, x, 23 + j) * 0.5;
      const bx = x + Math.cos(a) * r;
      const bz = z + Math.sin(a) * r;
      if (!clear(bx, bz, 0.9, 1.2)) continue;
      banana(e, bx, gy(bx, bz) - 0.05, bz, 1.6 + hash(bx, bz, 25) * 1.3, 31 + j, physics);
    }
  }
}

export const QUARTERS: CustomExterior = {
  ownRoof: true,
  // The stone, the yellow and the glass are in the atlas: the walls' vertex colour stays white.
  wall: '#ffffff',
  bay: 3.0,
  walls(B: ShellBuilders): ShellBuilders {
    RAW = { facade: new GeoBuilder(), plain: new GeoBuilder() };
    return { ...B, facade: RAW.facade, see: RAW.facade, plain: RAW.plain };
  },
  build,
};
