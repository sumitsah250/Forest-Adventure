// The boys' hostel compound as the tour video shows it (6:24-6:46): the gate in a dark stone wall topped with coils of
// razor wire, the small yellow guard hut beside it, and the hostels' common block at the end of the road.
//
// The gate: two leaves of steel pipe, standing open against the road's edges, between a stone pillar by the hut and a
// steel post where the wall along the road's east side begins. The walls: dark grey stone in rough courses, mossy, a
// concrete coping, razor wire coiled along the top (the mapped compound wall, which world.ts leaves to this file, and
// the unmapped one along the road's east side to the common block).
//
// The guard hut (Hostel Guard Room): cream-yellow plaster, a dark corrugated sheet roof of one slope overhanging it,
// a steel lattice grille over its windows.
//
// The common block (the unnamed outline round (-46, 166), where the common room is): one tall storey of cream
// concrete frame, panels of grey rubble stone under white-framed windows or filling whole bays, a deep cream fascia
// under a flat roof, streaked black by the monsoon; over its middle the dining hall rises (the drone survey: 8.8 m)
// with a ribbon of clerestory windows under its own deep slab. Before the main door a porch: two cream columns, a
// beam with the welcome in Devanagari ("पुरुष छात्रावास तपाईंहरूको हार्दिक स्वागत गर्दछ"), a podium and steps.

import * as THREE from 'three';
import { GeoBuilder } from '../render/geoBuilder.ts';
import { surfaceMaterial } from '../render/textureLibrary.ts';
import type { PhysicsWorld } from '../physics/physics.ts';
import type { CustomExterior, ExteriorCtx } from './customExteriors.ts';
import { atlasCanvas, box, canvasTexture, face, layeredMaterial, mesh, placed } from './exteriorKit.ts';
import type { CampusGround } from './ground.ts';
import { DATA, segDist, type Pt } from './geo.ts';
import type { ShellBuilders } from './interior.ts';

const V3 = THREE.Vector3;
const C = (s: string) => new THREE.Color(s);

const PAINT = {
  cream: '#d9cfa2',
  creamDark: '#b9b08a',
  hut: '#d8cd94',
  stone: '#8a877e',
  frame: '#ecebe4',
  coping: '#77786f',
  steel: '#8d9294',
  pipe: '#a7abab',
  roof: '#7d817d',
  soffit: '#a59f86',
  dark: '#3a3c38',
  bin: '#2f8a3c',
  red: '#a3261f',
};

/** Devanagari faces (the system's). */
const DEVA = '"Nirmala UI", "Mangal", "Noto Sans Devanagari", sans-serif';

// ------------------------------------------------------------------ shared bits

/** A wall's frame: s along it from `a`, t out of it (outward for a counter-clockwise outline). */
class Edge {
  readonly a: Pt;
  readonly len: number;
  readonly u: Pt;
  readonly n: Pt;
  readonly ry: number;

  constructor(a: Pt, b: Pt) {
    this.a = a;
    this.len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    this.u = [(b[0] - a[0]) / this.len, (b[1] - a[1]) / this.len];
    this.n = [this.u[1], -this.u[0]];
    this.ry = Math.atan2(-this.u[1], this.u[0]);
  }

  xz(s: number, t: number): Pt {
    return [this.a[0] + this.u[0] * s + this.n[0] * t, this.a[1] + this.u[1] * s + this.n[1] * t];
  }

  s(p: Pt): number {
    return (p[0] - this.a[0]) * this.u[0] + (p[1] - this.a[1]) * this.u[1];
  }

  box(g: GeoBuilder, col: THREE.Color, s0: number, s1: number, t0: number, t1: number, y0: number, y1: number): void {
    if (s1 - s0 < 1e-3 || Math.abs(t1 - t0) < 1e-3 || y1 - y0 < 1e-3) return;
    const [x, z] = this.xz((s0 + s1) / 2, (t0 + t1) / 2);
    box(g, placed(x, (y0 + y1) / 2, z, this.ry), s1 - s0, y1 - y0, Math.abs(t1 - t0), col);
  }

  solid(physics: PhysicsWorld, s0: number, s1: number, t0: number, t1: number, y0: number, y1: number, tag = 'rock'): void {
    if (s1 - s0 < 0.02 || y1 - y0 < 0.02) return;
    const [x, z] = this.xz((s0 + s1) / 2, (t0 + t1) / 2);
    physics.tag(physics.addBox({ x, y: (y0 + y1) / 2, z, hx: (s1 - s0) / 2, hy: (y1 - y0) / 2, hz: Math.abs(t1 - t0) / 2, rotY: this.ry }), tag);
  }
}

/** A material showing a texture set by its own UVs (metres), filled in once the set has loaded. */
function uvMaterial(slug: 'corrugated_iron', metalness: number): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.85 });
  void surfaceMaterial(slug, { vertexColors: true, side: THREE.DoubleSide, metalness }).then((t) => {
    m.copy(t);
    m.needsUpdate = true;
  });
  return m;
}

type Mats = Record<'paint' | 'wallStone' | 'steel' | 'tin', THREE.MeshStandardMaterial>;
let MATS: Mats | null = null;
function mats(): Mats {
  MATS ??= {
    paint: layeredMaterial('hostel-paint', { roughness: 0.9 }, [
      { slug: 'painted_concrete', mode: 'detail', albedo: 0.4, relief: 0.4 },
      // Monsoon grime in patches.
      { slug: 'worn_cracked_plaster', mode: 'detail', albedo: 0.55, relief: 0.6, weight: 'smoothstep( 0.55, 0.85, wtNoise( vWtPos.xz * 0.35 + vWtPos.y * 0.6 ) )' },
    ]),
    // The compound walls: rough_block_wall's courses turned dark grey-green (moss and monsoon black).
    wallStone: layeredMaterial('hostel-wall-stone', {}, [
      { slug: 'rough_block_wall', mode: 'replace', scale: 2.2, tint: new THREE.Color().setRGB(0.3, 0.34, 0.33, THREE.LinearSRGBColorSpace), relief: 1.1 },
    ]),
    steel: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, metalness: 0.6, side: THREE.DoubleSide }),
    tin: uvMaterial('corrugated_iron', 0.35),
  };
  return MATS;
}

// ------------------------------------------------------------------ the compound walls and the gate

/** The mapped compound wall (its first point at the guard hut): world.ts leaves it to buildCompound. */
const MAPPED_WALL_START: Pt = [-24.7, 118.8];
export function isHostelWall(pts: Pt[]): boolean {
  return pts.length > 2 && Math.hypot(pts[0][0] - MAPPED_WALL_START[0], pts[0][1] - MAPPED_WALL_START[1]) < 0.3;
}
const mappedWall = (): Pt[] | undefined => DATA.lines.find((l) => l.kind === 'wall' && isHostelWall(l.pts))?.pts;

/** The gate across the road by the hut: the road's centre there, its direction (into the compound) and across it (east). */
const GATE = { x: -18.4, z: 121.9, dx: -0.51, dz: 0.86 };
const GATE_HALF = 2.9;
/** The unmapped wall along the road's east side, from the gate's east post to the common block's corner. */
const EAST_WALL: Pt[] = [[-15.9, 123.4], [-17.0, 125.6], [-21.6, 131.2], [-24.6, 135.6], [-24.3, 140.5], [-23.5, 146.1], [-22.8, 150.2]];

const WALL_H = 2.15;

/** Razor wire coiled along a line at height y (a helix of thin crossed strips; double-sided steel). */
function razorWire(g: GeoBuilder, a: THREE.Vector3, b: THREE.Vector3, col: THREE.Color): void {
  const len = a.distanceTo(b);
  if (len < 0.1) return;
  const dir = new V3().subVectors(b, a).normalize();
  const side = new V3(-dir.z, 0, dir.x).normalize();
  const up = new V3(0, 1, 0);
  const R = 0.27;
  const pitch = 0.3;
  const per = 7;
  const steps = Math.ceil((len / pitch) * per);
  const pt = (k: number) => {
    const t = (k / per) * Math.PI * 2;
    const along = (k / steps) * len;
    // (The coil leans as it was stretched: each loop a little ahead at its top.)
    return new V3().copy(a).addScaledVector(dir, along + Math.sin(t) * 0.06).addScaledVector(side, Math.cos(t) * R).addScaledVector(up, R + Math.sin(t) * R * 0.92);
  };
  let p = pt(0);
  const w = 0.012;
  for (let k = 1; k <= steps; k += 1) {
    const q = pt(k);
    const d = new V3().subVectors(q, p).normalize();
    const n1 = new V3().crossVectors(d, side).normalize().multiplyScalar(w);
    const n2 = new V3().crossVectors(d, n1).normalize().multiplyScalar(w);
    for (const n of [n1, n2]) {
      const ids = [p.clone().add(n), q.clone().add(n), q.clone().sub(n), p.clone().sub(n)].map((v) => g.vert(v, up, 0, 0, 1, 0, col));
      g.quad(ids[0], ids[1], ids[2], ids[3]);
    }
    p = q;
  }
}

/** A stone wall along a line: rough courses, a concrete coping, razor wire on top; solid to the wire's top. */
function stoneWall(stone: GeoBuilder, paint: GeoBuilder, steel: GeoBuilder, ground: CampusGround, physics: PhysicsWorld, line: Pt[], coils: boolean): void {
  const white = new THREE.Color(1, 1, 1);
  const coping = C(PAINT.coping);
  const wire = C(PAINT.steel);
  for (let i = 0; i + 1 < line.length; i += 1) {
    const a = line[i];
    const b = line[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const n = Math.max(1, Math.ceil(len / 3));
    for (let k = 0; k < n; k += 1) {
      const t0 = k / n;
      const t1 = (k + 1) / n;
      const x0 = a[0] + (b[0] - a[0]) * t0;
      const z0 = a[1] + (b[1] - a[1]) * t0;
      const x1 = a[0] + (b[0] - a[0]) * t1;
      const z1 = a[1] + (b[1] - a[1]) * t1;
      const mx = (x0 + x1) / 2;
      const mz = (z0 + z1) / 2;
      const seg = Math.hypot(x1 - x0, z1 - z0);
      const ry = Math.atan2(-(z1 - z0), x1 - x0);
      const gy = Math.min(ground.heightAt(x0, z0), ground.heightAt(mx, mz), ground.heightAt(x1, z1));
      const top = gy + WALL_H;
      const base = gy - 0.4;
      // (A little longer than the bay, so the bays of a bending wall meet.)
      box(stone, placed(mx, (top + base) / 2, mz, ry), seg + 0.3, top - base, 0.34, white);
      box(paint, placed(mx, top + 0.04, mz, ry), seg + 0.34, 0.08, 0.42, coping);
      if (coils) razorWire(steel, new V3(x0, top + 0.08, z0), new V3(x1, top + 0.08, z1), wire);
      physics.tag(physics.addBox({ x: mx, y: (base + top + (coils ? 0.6 : 0.1)) / 2, z: mz, hx: seg / 2 + 0.1, hy: (top + (coils ? 0.6 : 0.1) - base) / 2, hz: 0.2, rotY: ry }), 'rock');
    }
  }
}

/** A gate leaf of steel pipe: rails, uprights every 12 cm, a diagonal brace, standing open along `dir` from its hinge. */
function gateLeaf(steel: GeoBuilder, physics: PhysicsWorld, hx: number, hz: number, y: number, dx: number, dz: number, len: number): void {
  const col = C(PAINT.pipe);
  const ry = Math.atan2(-dz, dx);
  const H = 1.75;
  const at = (s: number) => [hx + dx * s, hz + dz * s] as const;
  for (const yy of [0.12, H - 0.05, H * 0.55]) {
    const [x, z] = at(len / 2);
    box(steel, placed(x, y + yy, z, ry), len, 0.05, 0.05, col);
  }
  for (let s = 0.04; s <= len - 0.02; s += 0.12) {
    const [x, z] = at(s);
    box(steel, placed(x, y + H / 2 + 0.05, z, ry), 0.025, H - 0.1, 0.025, col);
  }
  for (const s of [0.02, len - 0.02]) {
    const [x, z] = at(s);
    box(steel, placed(x, y + H / 2 + 0.05, z, ry), 0.06, H + 0.05, 0.06, col);
  }
  const [cx, cz] = at(len / 2);
  physics.tag(physics.addBox({ x: cx, y: y + H / 2 + 0.05, z: cz, hx: len / 2, hy: H / 2 + 0.05, hz: 0.05, rotY: ry }), 'metal');
}

/** The walls, the gate and its pillar (built once, with the guard hut). */
function buildCompound(ctx: ExteriorCtx, paint: GeoBuilder, steel: GeoBuilder): void {
  const { ground, physics } = ctx;
  const stone = new GeoBuilder();
  // The mapped compound wall from the hut, and the east wall.
  const mapped = mappedWall();
  if (mapped) stoneWall(stone, paint, steel, ground, physics, mapped, true);
  // (No wire on the east wall: the video shows none along it.)
  stoneWall(stone, paint, steel, ground, physics, EAST_WALL, false);
  // The gate: across the road, perpendicular to it.
  const ax = -GATE.dz;
  const az = GATE.dx;
  // (Across: east is +x here; the road runs south-west into the compound.)
  const ex = ax < 0 ? -ax : ax;
  const ez = ax < 0 ? -az : az;
  const wx = GATE.x - ex * GATE_HALF;
  const wz = GATE.z - ez * GATE_HALF;
  const kx = GATE.x + ex * GATE_HALF;
  const kz = GATE.z + ez * GATE_HALF;
  const gy = ground.heightAt(GATE.x, GATE.z);
  // The stone pillar by the hut, the steel post at the east end.
  const ry = Math.atan2(-ez, ex);
  const pY = ground.heightAt(wx, wz);
  box(stone, placed(wx, pY + 1.1, wz, ry), 0.62, 2.9, 0.62, new THREE.Color(1, 1, 1));
  box(paint, placed(wx, pY + 2.6, wz, ry), 0.72, 0.1, 0.72, C(PAINT.coping));
  physics.tag(physics.addBox({ x: wx, y: pY + 1.1, z: wz, hx: 0.31, hy: 1.45, hz: 0.31, rotY: ry }), 'rock');
  const kY = ground.heightAt(kx, kz);
  box(steel, placed(kx, kY + 0.9, kz, ry), 0.14, 2.0, 0.14, C(PAINT.pipe));
  physics.tag(physics.addBox({ x: kx, y: kY + 0.9, z: kz, hx: 0.08, hy: 1.0, hz: 0.08 }), 'metal');
  // The leaves stand open against the road's edges, into the compound (the road stays clear for Kalki's trial).
  gateLeaf(steel, physics, wx + ex * 0.36, wz + ez * 0.36, gy, GATE.dx, GATE.dz, 2.3);
  gateLeaf(steel, physics, kx - ex * 0.12, kz - ez * 0.12, gy, GATE.dx, GATE.dz, 3.1);
  mesh(ctx.group, stone, mats().wallStone, 'hostel-walls');
}

// ------------------------------------------------------------------ the guard hut

/** A lattice grille over a window opening, on the wall's outside. */
function grille(steel: GeoBuilder, a: Pt, b: Pt, y0: number, y1: number): void {
  const e = new Edge(a, b);
  const col = C(PAINT.frame);
  const t = 0.06;
  e.box(steel, col, -0.04, e.len + 0.04, t, t + 0.03, y0 - 0.04, y0);
  e.box(steel, col, -0.04, e.len + 0.04, t, t + 0.03, y1, y1 + 0.04);
  e.box(steel, col, -0.04, 0, t, t + 0.03, y0, y1);
  e.box(steel, col, e.len, e.len + 0.04, t, t + 0.03, y0, y1);
  // Diagonal bars both ways: a diamond lattice.
  const H = y1 - y0;
  const step = 0.16;
  for (let s = -H; s < e.len; s += step) {
    for (const dir of [1, -1]) {
      const sa = dir > 0 ? s : s + H;
      const sb = dir > 0 ? s + H : s;
      // Clip the bar to the opening.
      let p0 = { s: sa, y: y0 };
      let p1 = { s: sb, y: y1 };
      const clip = (p: { s: number; y: number }, q: { s: number; y: number }) => {
        if (p.s < 0) return { s: 0, y: p.y + ((q.y - p.y) * (0 - p.s)) / (q.s - p.s) };
        if (p.s > e.len) return { s: e.len, y: p.y + ((q.y - p.y) * (e.len - p.s)) / (q.s - p.s) };
        return p;
      };
      p0 = clip(p0, p1);
      p1 = clip(p1, p0);
      if (Math.abs(p1.s - p0.s) < 0.02) continue;
      const [x0, z0] = e.xz(p0.s, t + 0.015);
      const [x1, z1] = e.xz(p1.s, t + 0.015);
      const A = new V3(x0, p0.y, z0);
      const B = new V3(x1, p1.y, z1);
      const d = new V3().subVectors(B, A);
      const n = new V3(e.n[0], 0, e.n[1]);
      const w = new V3().crossVectors(d, n).normalize().multiplyScalar(0.008);
      face(steel, [A.clone().add(w), B.clone().add(w), B.clone().sub(w), A.clone().sub(w)], n, col);
    }
  }
}

function hutBuild(ctx: ExteriorCtx): void {
  const m = mats();
  const paint = new GeoBuilder();
  const steel = new GeoBuilder();
  const tin = new GeoBuilder();
  const r = ctx.rect;
  // One slope of dark corrugated sheet, high on the road side (east), overhanging all round.
  const ux = Math.cos(r.angle);
  const uz = Math.sin(r.angle);
  const vx = -uz;
  const vz = ux;
  const s = vx * 0.86 + vz * 0.51 >= 0 ? 1 : -1;
  const L = r.hl + 0.4;
  const W = r.hw + 0.5;
  const y0 = ctx.top + 0.08;
  const rise = 0.35;
  const P = (u: number, v: number) => {
    const y = y0 + ((v * s + W) / (2 * W)) * rise;
    return new V3(r.cx + ux * u + vx * v, y, r.cz + uz * u + vz * v);
  };
  const top = [P(-L, -W), P(L, -W), P(L, W), P(-L, W)];
  const n = new V3().subVectors(top[1], top[0]).cross(new V3().subVectors(top[3], top[0])).normalize();
  if (n.y < 0) n.negate();
  const roof = C(PAINT.roof);
  const ids = top.map((p, i) => tin.vert(p, n, i === 0 || i === 3 ? -L : L, i < 2 ? 0 : 2 * W, 1, 0, roof));
  tin.quad(ids[0], ids[1], ids[2], ids[3]);
  tin.quad(ids[0], ids[3], ids[2], ids[1]);
  // Its edge, and the plaster filling the gap under the slope at the ends.
  const cream = C(PAINT.hut);
  for (const su of [-1, 1]) {
    const a = new V3(r.cx + ux * su * r.hl + vx * -s * r.hw, ctx.top, r.cz + uz * su * r.hl + vz * -s * r.hw);
    const b = new V3(r.cx + ux * su * r.hl + vx * s * r.hw, ctx.top, r.cz + uz * su * r.hl + vz * s * r.hw);
    const c = P(su * r.hl, s * r.hw).setY(P(su * r.hl, s * r.hw).y - 0.02);
    face(paint, [a, b, c], new V3(ux * su, 0, uz * su), cream);
  }
  {
    const hi = [-1, 1].map((su) => new V3(r.cx + ux * su * r.hl + vx * s * r.hw, ctx.top, r.cz + uz * su * r.hl + vz * s * r.hw));
    const hiTop = [-1, 1].map((su) => P(su * r.hl, s * r.hw));
    face(paint, [hi[0], hi[1], hiTop[1], hiTop[0]], new V3(vx * s, 0, vz * s), cream);
  }
  const roofPts: number[] = [];
  const c = top.reduce((a, p) => a.add(p), new V3()).multiplyScalar(0.25);
  for (const p of top) roofPts.push(p.x - c.x, p.y - c.y, p.z - c.z, p.x - c.x, p.y - c.y - 0.1, p.z - c.z);
  ctx.physics.tag(ctx.physics.addConvex(new Float32Array(roofPts), c.x, c.y, c.z), 'metal');
  // Grilles over its windows.
  for (const w of ctx.built?.openings.windows ?? []) grille(steel, w.a, w.b, w.y0, w.y1);
  // Its door's step (it carries no signboard: world.ts adds none where the building builds its own way in).
  const door = ctx.built?.entrance;
  if (door) {
    const fx = Math.sin(door.facing);
    const fz = Math.cos(door.facing);
    const ry = door.facing;
    const g = Math.min(ctx.ground.heightAt(door.doorX + fx * 0.4, door.doorZ + fz * 0.4), ctx.ground.heightAt(door.doorX + fx * 0.9, door.doorZ + fz * 0.9));
    const rise = ctx.floor - g;
    const n = rise > 0.38 ? 2 : 1;
    for (let k = 0; k < n; k += 1) {
      const out = 0.3 + k * 0.4;
      const y1 = ctx.floor - (rise * (k + 0.5)) / (n + 0.5) + 0.02;
      const x = door.doorX + fx * out;
      const z = door.doorZ + fz * out;
      box(paint, placed(x, (y1 + g - 0.3) / 2, z, ry), 1.3, y1 - g + 0.3, 0.4, C('#a29e92'));
      ctx.physics.tag(ctx.physics.addBox({ x, y: (y1 + g - 0.3) / 2, z, hx: 0.65, hy: (y1 - g + 0.3) / 2, hz: 0.2, rotY: ry }), 'rock');
    }
    HOSTEL_GUARD_ROOM.entrance = { doorX: door.doorX, doorZ: door.doorZ, wait: [door.x, door.z] };
  }
  buildCompound(ctx, paint, steel);
  mesh(ctx.group, paint, m.paint, 'hostel-hut-paint');
  mesh(ctx.group, steel, m.steel, 'hostel-steel');
  mesh(ctx.group, tin, m.tin, 'hostel-hut-roof');
}

export const HOSTEL_GUARD_ROOM: CustomExterior = {
  ownRoof: true,
  // (No signboard over its door: the video shows none.)
  ownSign: true,
  wall: PAINT.hut,
  build: hutBuild,
};

// ------------------------------------------------------------------ the common block

/** The opening interior.ts cuts in each bay (px of 256): across, and down from the storey's top. */
const O0 = 52;
const O1 = 204;
const OT = 54;
const OB = 172;

/**
 * The block's bays (one storey, 256 px square): with windows (`see`: their panes cut out for the glass behind) or
 * solid. Mask: red = rubble stone, green = painted concrete.
 */
function hallAtlas(see: boolean): { map: THREE.CanvasTexture; mask: THREE.CanvasTexture } {
  const map = atlasCanvas(1);
  const mask = atlasCanvas(1);
  const g = map.g;
  const m = mask.g;
  const fill = (col: string, mcol: string, x: number, y: number, w: number, h: number) => {
    g.fillStyle = col;
    g.fillRect(x, y, w, h);
    m.fillStyle = mcol;
    m.fillRect(x, y, w, h);
  };
  fill(PAINT.cream, '#00ff00', 0, 0, 256, 256);
  // The shadow under the fascia.
  g.fillStyle = 'rgba(60,56,40,0.35)';
  g.fillRect(0, 0, 256, 10);
  // The cream dado at the foot.
  g.fillStyle = 'rgba(0,0,0,0.12)';
  g.fillRect(0, 234, 256, 2);
  if (see) {
    // Rubble under the window band, white frames, panes (3 casements by 2 rows and top lights).
    fill(PAINT.stone, '#ff0000', 14, 182, 228, 52);
    fill(PAINT.frame, '#00ff00', 30, OT - 8, 196, OB - OT + 18);
    g.fillStyle = 'rgba(0,0,0,0.25)';
    g.fillRect(26, OB + 10, 204, 4);
    const cols = [30, O0, O0 + (O1 - O0) / 3, O0 + (2 * (O1 - O0)) / 3, O1, 226];
    for (let k = 0; k < 5; k += 1) {
      const x0 = cols[k] + (k === 0 ? 5 : 3);
      const x1 = cols[k + 1] - (k === 4 ? 5 : 3);
      const open = k >= 1 && k <= 3;
      const rowsY = [OT + 3, OT + 26, OT + 70, OB - 3];
      for (let j = 0; j < 3; j += 1) {
        const y0 = rowsY[j] + 2;
        const y1 = rowsY[j + 1] - 2;
        if (open) {
          g.clearRect(x0, y0, x1 - x0, y1 - y0);
          m.fillStyle = '#000000';
          m.fillRect(x0, y0, x1 - x0, y1 - y0);
        } else {
          const gr = g.createLinearGradient(x0, y0, x1, y1);
          gr.addColorStop(0, '#7d878a');
          gr.addColorStop(1, '#3e4649');
          g.fillStyle = gr;
          g.fillRect(x0, y0, x1 - x0, y1 - y0);
          m.fillStyle = '#000000';
          m.fillRect(x0, y0, x1 - x0, y1 - y0);
        }
      }
    }
  } else {
    // A whole panel of rubble in the frame, a dark ventilation slot over it.
    fill(PAINT.stone, '#ff0000', 14, 104, 228, 130);
    g.fillStyle = 'rgba(0,0,0,0.22)';
    g.fillRect(14, 104, 228, 3);
    fill('#3d3f3b', '#000000', 14, 30, 228, 40);
    g.fillStyle = '#4d4f4a';
    for (let x = 22; x < 240; x += 9) g.fillRect(x, 32, 2, 36);
  }
  return { map: canvasTexture(map.c), mask: canvasTexture(mask.c, false) };
}

/** The dining hall's walls over the roof: cream, a ribbon of clerestory glass between piers. */
function clerestoryMap(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d')!;
  g.fillStyle = PAINT.cream;
  g.fillRect(0, 0, 256, 256);
  const gr = g.createLinearGradient(0, 70, 0, 190);
  gr.addColorStop(0, '#59605f');
  gr.addColorStop(1, '#2a2e2f');
  g.fillStyle = gr;
  g.fillRect(16, 74, 224, 110);
  g.fillStyle = PAINT.frame;
  for (const x of [16, 90, 164, 236]) g.fillRect(x, 74, 4, 110);
  g.fillRect(16, 126, 224, 3);
  g.fillStyle = 'rgba(0,0,0,0.3)';
  g.fillRect(12, 184, 232, 5);
  g.fillStyle = 'rgba(60,56,40,0.35)';
  g.fillRect(0, 0, 256, 12);
  return canvasTexture(c);
}

/** The welcome on the porch beam: the hostel's name in dark letters, the welcome in red, on cream. */
function welcomeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 2048;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = PAINT.cream;
  g.fillRect(0, 0, c.width, c.height);
  g.textBaseline = 'middle';
  g.font = `700 84px ${DEVA}`;
  const a = 'पुरुष छात्रावास तपाईंहरूको ';
  const b = 'हार्दिक स्वागत गर्दछ';
  const wa = g.measureText(a).width;
  const wb = g.measureText(b).width;
  const scale = Math.min(1, (c.width - 80) / (wa + wb));
  g.save();
  g.translate(c.width / 2 - ((wa + wb) * scale) / 2, c.height / 2 + 4);
  g.scale(scale, 1);
  g.fillStyle = '#2b2622';
  g.fillText(a, 0, 0);
  g.fillStyle = PAINT.red;
  g.fillText(b, wa, 0);
  g.restore();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

type HallMats = Record<'see' | 'facade' | 'clere', THREE.MeshStandardMaterial>;
let HALL_MATS: HallMats | null = null;
function hallMats(): HallMats {
  if (HALL_MATS) return HALL_MATS;
  const s = hallAtlas(true);
  const f = hallAtlas(false);
  const layers = [
    { slug: 'rock_wall_14' as const, mode: 'detail' as const, scale: 2.4, weight: 'wtM.r', albedo: 1, relief: 1 },
    { slug: 'painted_concrete' as const, mode: 'detail' as const, weight: 'wtM.g', albedo: 0.4, relief: 0.4 },
  ];
  HALL_MATS = {
    see: layeredMaterial('hostel-hall-see', { map: s.map, alphaTest: 0.5 }, layers, s.mask),
    facade: layeredMaterial('hostel-hall-wall', { map: f.map }, layers, f.mask),
    clere: layeredMaterial('hostel-hall-clere', { map: clerestoryMap(), roughness: 0.9 }, [{ slug: 'painted_concrete', mode: 'detail', albedo: 0.35, relief: 0.4 }]),
  };
  return HALL_MATS;
}

/**
 * The dining hall's raised part over the middle of the block, in the frame of its north face (from (-60.7, 143.4)
 * towards (-22.5, 150.9); v into the block): the drone survey's 8.8 m roof between u 5 and 28, v 8 and 20.
 */
const HALL_FACE: [Pt, Pt] = [[-60.7, 143.4], [-22.5, 150.9]];
const HALL_RAISED = { u0: 5, u1: 28, v0: 8, v1: 20, height: 8.6 };

let HALL_SHELL: { see: GeoBuilder; facade: GeoBuilder; plain: GeoBuilder } | null = null;

/** The flat roof's deep overhang: a slab out past every long wall, its fascia streaked; solid. */
function hallRoof(ctx: ExteriorCtx, paint: GeoBuilder): void {
  const { pts, top, physics } = ctx;
  const cream = C(PAINT.cream);
  const under = C(PAINT.soffit);
  const OUT = 0.95;
  const y0 = top - 0.3;
  const y1 = top + 0.3;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const e = new Edge(a, b);
    if (e.len < 2.5) continue;
    e.box(paint, cream, -OUT, e.len + OUT, 0, OUT, y0, y1);
    e.box(paint, under, -OUT, e.len + OUT, 0.02, OUT - 0.02, y0 - 0.005, y0 + 0.01);
  }
  // The roof itself over the outline (flat; the overhangs above stand round its edge).
  const contour = pts.map((p) => new THREE.Vector2(p[0], p[1]));
  const roof = C('#a39f92');
  for (const tri of THREE.ShapeUtils.triangulateShape(contour, [])) {
    face(paint, tri.map((k) => new V3(pts[k][0], y1 - 0.02, pts[k][1])), new V3(0, 1, 0), roof);
  }
  // Solid: a slab over the whole outline's bounding rectangle would cover too much; the overhang strips are enough
  // to stand on, and the walls hold the rest.
  for (let i = 0; i < pts.length; i += 1) {
    const e = new Edge(pts[i], pts[(i + 1) % pts.length]);
    if (e.len < 2.5) continue;
    e.solid(physics, -OUT, e.len + OUT, -0.3, OUT, y0, y1);
  }
}

/** The dining hall rising over the middle: clerestory walls, a deep slab with its fascia. */
function raisedHall(ctx: ExteriorCtx, clere: GeoBuilder, paint: GeoBuilder): void {
  const { floor, top, physics } = ctx;
  const F = new Edge(HALL_FACE[0], HALL_FACE[1]);
  const R = HALL_RAISED;
  // (v runs into the block: the face's outward normal points out, so inward is -t.)
  const P = (u: number, v: number): Pt => F.xz(u, -v);
  const ring: Pt[] = [P(R.u0, R.v0), P(R.u0, R.v1), P(R.u1, R.v1), P(R.u1, R.v0)];
  // Counter-clockwise (positive area) for outward().
  let area = 0;
  for (let i = 0; i < 4; i += 1) area += ring[i][0] * ring[(i + 1) % 4][1] - ring[(i + 1) % 4][0] * ring[i][1];
  if (area < 0) ring.reverse();
  const y0 = top + 0.28;
  const y1 = floor + R.height - 0.55;
  const white = new THREE.Color(1, 1, 1);
  for (let i = 0; i < 4; i += 1) {
    const e = new Edge(ring[i], ring[(i + 1) % 4]);
    const bays = Math.max(1, Math.round(e.len / 3));
    const n = new V3(e.n[0], 0, e.n[1]);
    const [ax, az] = ring[i];
    const [bx, bz] = ring[(i + 1) % 4];
    const ids = [
      clere.vert(new V3(ax, y0, az), n, 0, 0, 0.9, 0, white), clere.vert(new V3(ax, y1, az), n, 0, 1, 1, 0, white),
      clere.vert(new V3(bx, y1, bz), n, bays, 1, 1, 0, white), clere.vert(new V3(bx, y0, bz), n, bays, 0, 0.9, 0, white),
    ];
    clere.quad(ids[0], ids[1], ids[2], ids[3]);
    e.solid(physics, 0, e.len, -0.3, 0, y0, y1);
  }
  // Its slab: a deep fascia overhanging 0.9 m, the roof on top.
  const cream = C(PAINT.cream);
  const OUT = 0.9;
  for (let i = 0; i < 4; i += 1) {
    const e = new Edge(ring[i], ring[(i + 1) % 4]);
    e.box(paint, cream, -OUT, e.len + OUT, 0, OUT, y1, y1 + 0.55);
    e.box(paint, C(PAINT.soffit), -OUT, e.len + OUT, 0.02, OUT - 0.02, y1 - 0.005, y1 + 0.01);
  }
  const lid = ring;
  const roof = C('#a39f92');
  face(paint, lid.map((p) => new V3(p[0], y1 + 0.54, p[1])), new V3(0, 1, 0), roof);
  const c = ring.reduce((s, p) => [s[0] + p[0] / 4, s[1] + p[1] / 4], [0, 0]);
  const pts: number[] = [];
  for (const p of ring) pts.push(p[0] - c[0], 0, p[1] - c[1], p[0] - c[0], 0.55, p[1] - c[1]);
  physics.tag(physics.addConvex(new Float32Array(pts), c[0], y1, c[1]), 'rock');
}

/** The porch at the main door: podium and steps, two columns, the welcome beam under a slab. Returns where people wait. */
function porch(ctx: ExteriorCtx, paint: GeoBuilder): Pt | null {
  const door = ctx.built?.entrance;
  if (!door) return null;
  const { pts, floor, top, ground, physics } = ctx;
  let best = -1;
  let bestD = Infinity;
  for (let i = 0; i < pts.length; i += 1) {
    const d = segDist(door.doorX, door.doorZ, pts[i], pts[(i + 1) % pts.length]).d;
    if (d < bestD) {
      bestD = d;
      best = i;
    }
  }
  if (best < 0 || bestD > 0.6) return null;
  const E = new Edge(pts[best], pts[(best + 1) % pts.length]);
  const sd = E.s([door.doorX, door.doorZ]);
  const half = Math.min(4.5, Math.max(2.2, Math.min(sd - 0.3, E.len - sd - 0.3)));
  const s0 = sd - half;
  const s1 = sd + half;
  const D = 3.0;
  const cream = C(PAINT.cream);
  // The podium at the floor, and steps down to the forecourt across its front.
  const lowAt = (t0: number, t1: number) => {
    let g = Infinity;
    for (const s of [s0, sd, s1]) for (const t of [t0, t1]) g = Math.min(g, ground.heightAt(...E.xz(s, t)));
    return g;
  };
  const step = C('#9d998d');
  const g0 = lowAt(0, D);
  E.box(paint, step, s0, s1, 0, D, g0 - 0.3, floor);
  E.solid(physics, s0, s1, 0, D, g0 - 0.3, floor);
  const rise = floor - lowAt(D, D + 1.2);
  const n = Math.max(1, Math.min(4, Math.round(rise / 0.15)));
  for (let k = 1; k <= n; k += 1) {
    const y = floor - (rise * k) / (n + 1);
    const t0 = D + (k - 1) * 0.32;
    const yb = lowAt(t0, t0 + 0.32) - 0.3;
    if (y <= yb + 0.31) break;
    E.box(paint, step, s0 + 0.2, s1 - 0.2, t0, t0 + 0.32, yb, y);
    E.solid(physics, s0 + 0.2, s1 - 0.2, t0, t0 + 0.32, yb, y);
  }
  // Two square columns at the front corners, the beam between them, the slab over all, joined to the roof's.
  for (const s of [s0 + 0.25, s1 - 0.25]) {
    E.box(paint, cream, s - 0.24, s + 0.24, D - 0.5, D - 0.02, floor, top - 0.3);
    E.solid(physics, s - 0.24, s + 0.24, D - 0.5, D - 0.02, floor, top - 0.3);
  }
  const by = floor + 3.15;
  E.box(paint, cream, s0, s1, D - 0.5, D, by, top - 0.29);
  E.box(paint, cream, s0 - 0.3, s1 + 0.3, 0.9, D + 0.25, top - 0.3, top + 0.3);
  E.box(paint, C(PAINT.soffit), s0 - 0.28, s1 + 0.28, 0.92, D + 0.23, top - 0.305, top - 0.29);
  E.solid(physics, s0 - 0.3, s1 + 0.3, 0.9, D + 0.25, top - 0.3, top + 0.3);
  // The welcome on the beam's face.
  const W = s1 - s0 - 0.3;
  const H = Math.min(0.62, top - 0.3 - by - 0.12);
  const board = new THREE.Mesh(new THREE.PlaneGeometry(W, H), new THREE.MeshStandardMaterial({ map: welcomeTexture(), roughness: 0.85 }));
  const [x, z] = E.xz(sd, D + 0.005);
  board.position.set(x, (by + top - 0.3) / 2, z);
  board.rotation.y = Math.atan2(E.n[0], E.n[1]);
  board.name = 'hostel-welcome';
  board.receiveShadow = true;
  ctx.group.add(board);
  // A green dustbin by the west column.
  const bs = s0 + 0.9;
  const bt = D - 0.3;
  const by0 = floor;
  E.box(paint, C(PAINT.bin), bs - 0.3, bs + 0.3, bt - 0.25, bt + 0.25, by0, by0 + 0.95);
  E.box(paint, C('#e8e6dc'), bs - 0.18, bs + 0.18, bt + 0.25, bt + 0.26, by0 + 0.45, by0 + 0.75);
  E.solid(physics, bs - 0.3, bs + 0.3, bt - 0.25, bt + 0.25, by0, by0 + 0.95, 'metal');
  return E.xz(Math.max(0.6, sd - 1.6), D + 1.8);
}

function hallBuild(ctx: ExteriorCtx): void {
  const shell = HALL_SHELL;
  HALL_SHELL = null;
  const hm = hallMats();
  const m = mats();
  const paint = new GeoBuilder();
  const clere = new GeoBuilder();
  hallRoof(ctx, paint);
  raisedHall(ctx, clere, paint);
  const wait = porch(ctx, paint);
  const door = ctx.built?.entrance;
  if (door && wait) HOSTEL_HALL.entrance = { doorX: door.doorX, doorZ: door.doorZ, wait };
  if (shell) {
    mesh(ctx.group, shell.see, hm.see, 'hostel-hall-walls');
    mesh(ctx.group, shell.facade, hm.facade, 'hostel-hall-walls-solid');
    // The short wall pieces and the strips over doors: the cream paint (they come white, the walls' vertex colour).
    const cream = C(PAINT.cream);
    for (let i = 0; i < shell.plain.col.length; i += 3) {
      shell.plain.col[i] *= cream.r;
      shell.plain.col[i + 1] *= cream.g;
      shell.plain.col[i + 2] *= cream.b;
    }
    if (shell.plain.idx.length) paint.append(shell.plain);
  }
  mesh(ctx.group, clere, hm.clere, 'hostel-hall-clerestory');
  mesh(ctx.group, paint, m.paint, 'hostel-hall-paint');
}

export const HOSTEL_HALL: CustomExterior = {
  ownRoof: true,
  // The paint is in the bay atlas: the walls' vertex colour stays white.
  wall: '#ffffff',
  walls(B: ShellBuilders): ShellBuilders {
    HALL_SHELL = { see: new GeoBuilder(), facade: new GeoBuilder(), plain: new GeoBuilder() };
    return { ...B, see: HALL_SHELL.see, facade: HALL_SHELL.facade, plain: HALL_SHELL.plain };
  },
  build: hallBuild,
};
