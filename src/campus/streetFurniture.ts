// Street furniture as the campus tour video shows it (2026-12-23): the IOE fountain on its island at the end of the
// gate road, the curved-arm street lamps, the slatted steel benches in the fields, the green bins with yellow flip
// lids, the painted bands on the trunks of the trees along the roads, and the hoardings of posters along the gate
// road. Each is drawn into world.ts's merged kit (one mesh per material for the whole campus), so none adds a draw
// call of its own; everything solid gets a collider.

import * as THREE from 'three';
import type { PhysicsWorld } from '../physics/physics.ts';
import { pointInPoly, type Pt } from './geo.ts';
import type { CampusGround } from './ground.ts';

/** The kit materials used here (world.ts KitMat). */
export type FurnitureMat = 'white' | 'red' | 'blue' | 'metal' | 'galv' | 'wood' | 'green' | 'yellow' | 'water' | 'brick' | 'light' | 'pavers';

/** world.ts's Kit, as far as these need it: geometry merged into one mesh per material. */
export interface FurnitureKit {
  add(mat: FurnitureMat, g: THREE.BufferGeometry, x: number, y: number, z: number, ry?: number, rx?: number, rz?: number): void;
  box(mat: FurnitureMat, w: number, h: number, d: number, x: number, y: number, z: number, ry?: number): void;
  boxAt(mat: FurnitureMat, w: number, h: number, d: number, x: number, y: number, z: number, ry: number, ox: number, oz: number): void;
  cyl(mat: FurnitureMat, r: number, h: number, x: number, y: number, z: number, seg?: number, r2?: number): void;
}

// ==================================================================== the IOE fountain

/**
 * The IOE fountain as filmed (0:24-0:40): on the triangular island where the gate road meets the ring road, a lawn
 * inside a blue steel railing (square bars on a top and bottom rail, red-painted brick pillars at the corners, one
 * gate toward the footpath from the Administration), and on it a round pool with a white rim banded red inside and
 * a blue-painted basin; in the middle, on a blue plinth, the white sculpture: a swirl of concentric rings on a stem,
 * the IOE emblem above it (an orange-red cog round a blue triangle with a white eye) and a white arrow pointing up.
 * `ring`: the railing's line (the mapped fence round the island, closed); `gate`: where its opening is.
 */
export function ioeFountain(kit: FurnitureKit, physics: PhysicsWorld, ground: CampusGround, ring: Pt[], gate: Pt | null): void {
  // The pool sits at the island's incentre (the point farthest from all three sides).
  const pts = ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1] ? ring.slice(0, -1) : ring;
  let cx = 0;
  let cz = 0;
  let best = -1;
  const x0 = Math.min(...pts.map((p) => p[0])), x1 = Math.max(...pts.map((p) => p[0]));
  const z0 = Math.min(...pts.map((p) => p[1])), z1 = Math.max(...pts.map((p) => p[1]));
  for (let gx = x0; gx <= x1; gx += 0.25) {
    for (let gz = z0; gz <= z1; gz += 0.25) {
      if (!pointInPoly(gx, gz, pts)) continue;
      let d = Infinity;
      for (let i = 0; i < pts.length; i += 1) {
        const a = pts[i], b = pts[(i + 1) % pts.length];
        const l2 = (b[0] - a[0]) ** 2 + (b[1] - a[1]) ** 2 || 1;
        const t = Math.max(0, Math.min(1, ((gx - a[0]) * (b[0] - a[0]) + (gz - a[1]) * (b[1] - a[1])) / l2));
        d = Math.min(d, Math.hypot(gx - a[0] - (b[0] - a[0]) * t, gz - a[1] - (b[1] - a[1]) * t));
      }
      if (d > best) {
        best = d;
        cx = gx;
        cz = gz;
      }
    }
  }
  const y = ground.heightAt(cx, cz);
  // Pool: out to 2.4 m (or less on a small island), its rim 30 cm wide and 35 cm high.
  const R = Math.max(1.6, Math.min(2.4, best - 0.6));
  const rimW = 0.3;
  const rimH = 0.35;
  const lathe = (profile: [number, number][], seg = 48) => new THREE.LatheGeometry(profile.map(([r, h]) => new THREE.Vector2(r, h)), seg);
  // White rim: outer face, top, inner face down to the basin.
  kit.add('white', lathe([[R, -0.05], [R, rimH], [R - rimW + 0.06, rimH], [R - rimW, rimH - 0.06], [R - rimW, 0.08]]), cx, y, cz);
  // The red band inside the rim's top edge.
  kit.add('red', lathe([[R - rimW - 0.005, rimH - 0.07], [R - rimW - 0.005, rimH - 0.2]]), cx, y, cz);
  // The basin, painted blue, and a little water in it.
  kit.add('blue', new THREE.CircleGeometry(R - rimW + 0.01, 40).rotateX(-Math.PI / 2), cx, y + 0.08, cz);
  kit.add('water', new THREE.CircleGeometry(R - rimW, 40).rotateX(-Math.PI / 2), cx, y + 0.17, cz);
  // The plinth: a blue cone frustum, then the sculpture.
  kit.add('blue', lathe([[1.0, 0.08], [0.95, 0.3], [0.5, 0.48], [0, 0.48]], 24), cx, y, cz);
  // Face the emblem toward the gate road (the way the island's apex points: from the centroid to the nearest corner
  // the gate road comes in at, north-east here), so it greets whoever drives in.
  const apex = pts.reduce((b, p) => (p[1] < b[1] ? p : b), pts[0]);
  const yaw = Math.atan2(apex[0] - cx, apex[1] - cz);
  const fx = Math.sin(yaw), fz = Math.cos(yaw);
  // Stem, the swirl (a lathed bulb with concentric rings on its face), neck.
  kit.cyl('white', 0.13, 0.75, cx, y + 0.45, cz, 12, 0.1);
  kit.add('white', lathe([[0.1, 0], [0.42, 0.18], [0.58, 0.42], [0.5, 0.66], [0.26, 0.8], [0.08, 0.86]], 20), cx, y + 1.12, cz);
  for (const [r, t] of [[0.42, 0.045], [0.28, 0.04], [0.15, 0.035]] as const) {
    kit.add('white', new THREE.TorusGeometry(r, t, 6, 28), cx + fx * 0.5, y + 1.55, cz + fz * 0.5, yaw);
  }
  kit.cyl('white', 0.09, 0.7, cx, y + 1.95, cz, 10, 0.07);
  // The emblem: a cog of 14 teeth (extruded), the blue triangle and the eye in it, face on to `yaw`.
  const cog = new THREE.Shape();
  const teeth = 14;
  for (let i = 0; i < teeth * 4; i += 1) {
    const a = (i / (teeth * 4)) * Math.PI * 2;
    const r = i % 4 < 2 ? 0.44 : 0.36;
    if (i === 0) cog.moveTo(Math.cos(a) * r, Math.sin(a) * r);
    else cog.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  cog.closePath();
  const emblemY = y + 2.95;
  const face = (shape: THREE.Shape, depth: number, mat: FurnitureMat, out: number) => {
    const g = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: false, curveSegments: 8 });
    g.translate(0, 0, -depth / 2 + out);
    kit.add(mat, g, cx, emblemY, cz, yaw);
  };
  face(cog, 0.1, 'red', 0);
  const tri = new THREE.Shape();
  for (let i = 0; i < 3; i += 1) {
    const a = Math.PI / 2 + (i / 3) * Math.PI * 2;
    if (i === 0) tri.moveTo(Math.cos(a) * 0.24, Math.sin(a) * 0.24 - 0.03);
    else tri.lineTo(Math.cos(a) * 0.24, Math.sin(a) * 0.24 - 0.03);
  }
  tri.closePath();
  face(tri, 0.12, 'blue', 0.01);
  const eye = new THREE.Shape();
  eye.absellipse(0, 0, 0.09, 0.05, 0, Math.PI * 2, false, 0);
  face(eye, 0.14, 'white', 0.012);
  // Upper stem and the arrow (a flat white arrowhead, face on).
  kit.cyl('white', 0.05, 0.5, cx, y + 3.4, cz, 8);
  const arrow = new THREE.Shape();
  arrow.moveTo(-0.22, 0);
  arrow.lineTo(0, 0.36);
  arrow.lineTo(0.22, 0);
  arrow.lineTo(0.06, 0.04);
  arrow.lineTo(-0.06, 0.04);
  arrow.closePath();
  const ag = new THREE.ExtrudeGeometry(arrow, { depth: 0.06, bevelEnabled: false });
  ag.translate(0, 0, -0.03);
  kit.add('white', ag, cx, y + 3.86, cz, yaw);
  physics.addCylinder(cx, y, cz, rimH / 2, R);
  physics.addCylinder(cx, y, cz, 2.1, 0.62);

  // The railing round the island: posts every 2 m or so, square bars 12 cm apart, flat top and bottom rails, about
  // 1.1 m high; red-painted brick pillars at the corners (where the line turns hard); open at the gate.
  const H = 1.1;
  const gateR = 0.75;
  const closed = [...pts, pts[0]];
  // Corners: where the line turns by over 50° within 1.5 m either side (the mapped corners are rounded over
  // several short pieces), the sharpest first, one pillar per corner.
  const n = pts.length;
  const along = (i: number, dist: number, step: 1 | -1): Pt => {
    let j = i;
    let left = dist;
    for (let guard = 0; guard < n; guard += 1) {
      const nj = (j + step + n) % n;
      const seg = Math.hypot(pts[nj][0] - pts[j][0], pts[nj][1] - pts[j][1]);
      if (seg >= left) return [pts[j][0] + ((pts[nj][0] - pts[j][0]) * left) / seg, pts[j][1] + ((pts[nj][1] - pts[j][1]) * left) / seg];
      left -= seg;
      j = nj;
    }
    return pts[j];
  };
  const turns = pts.map((q, i) => {
    const p = along(i, 1.5, -1), r = along(i, 1.5, 1);
    const a = Math.atan2(q[1] - p[1], q[0] - p[0]), b = Math.atan2(r[1] - q[1], r[0] - q[0]);
    let d = Math.abs(b - a);
    if (d > Math.PI) d = Math.PI * 2 - d;
    return { i, d };
  }).filter((t) => t.d > 0.87).sort((s, t) => t.d - s.d);
  const pillars: Pt[] = [];
  for (const t of turns) if (pillars.every((p) => Math.hypot(p[0] - pts[t.i][0], p[1] - pts[t.i][1]) > 3)) pillars.push(pts[t.i]);
  // The island's kerb, painted red, 30 cm outside the railing: a low block 25 cm wide and 18 cm proud, in straight
  // pieces round the line (mitred by overlapping a little at the joins).
  const inward = (i: number): number => {
    const a = closed[i], b = closed[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const mx = (a[0] + b[0]) / 2 + (-(b[1] - a[1]) / len) * 0.2, mz = (a[1] + b[1]) / 2 + ((b[0] - a[0]) / len) * 0.2;
    return pointInPoly(mx, mz, pts) ? 1 : -1;
  };
  for (let i = 0; i + 1 < closed.length; i += 1) {
    const a = closed[i], b = closed[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.05) continue;
    const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
    // Outward normal: the left normal (-uz, ux) points in when inward() is 1.
    const s = -inward(i);
    const ox = -uz * s * 0.3, oz = ux * s * 0.3;
    const mx = (a[0] + b[0]) / 2 + ox, mz = (a[1] + b[1]) / 2 + oz;
    const gy = Math.min(ground.heightAt(a[0] + ox, a[1] + oz), ground.heightAt(b[0] + ox, b[1] + oz));
    kit.box('red', len + 0.12, 0.28, 0.25, mx, gy - 0.1, mz, Math.atan2(-uz, ux));
  }
  for (const [px, pz] of pillars) {
    const py = ground.heightAt(px, pz);
    kit.box('brick', 0.42, H + 0.25, 0.42, px, py - 0.05, pz);
    kit.box('white', 0.48, 0.06, 0.48, px, py + H + 0.2, pz);
    physics.addBox({ x: px, y: py + (H + 0.2) / 2, z: pz, hx: 0.24, hy: (H + 0.2) / 2, hz: 0.24 });
  }
  for (let i = 0; i + 1 < closed.length; i += 1) {
    const a = closed[i], b = closed[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.05) continue;
    const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
    const ry = Math.atan2(-uz, ux);
    // Split the side round the gate.
    const spans: [number, number][] = [];
    let from = 0;
    if (gate) {
      const t = (gate[0] - a[0]) * ux + (gate[1] - a[1]) * uz;
      const off = Math.abs(-(gate[0] - a[0]) * uz + (gate[1] - a[1]) * ux);
      if (off < 0.8 && t > -gateR && t < len + gateR) {
        if (t - gateR > 0.05) spans.push([0, t - gateR]);
        from = Math.min(len, t + gateR);
      }
    }
    if (len - from > 0.05) spans.push([from, len]);
    for (const [s0, s1] of spans) {
      const L = s1 - s0;
      const mx = a[0] + ux * (s0 + s1) / 2, mz = a[1] + uz * (s0 + s1) / 2;
      const gy = Math.min(ground.heightAt(a[0] + ux * s0, a[1] + uz * s0), ground.heightAt(a[0] + ux * s1, a[1] + uz * s1));
      kit.box('blue', L, 0.05, 0.05, mx, gy + H - 0.05, mz, ry);
      kit.box('blue', L, 0.04, 0.04, mx, gy + 0.12, mz, ry);
      const posts = Math.max(1, Math.round(L / 2));
      for (let k = 0; k <= posts; k += 1) {
        const t = s0 + (L * k) / posts;
        kit.box('blue', 0.06, H + 0.2, 0.06, a[0] + ux * t, gy - 0.2, a[1] + uz * t, ry);
      }
      const bars = Math.max(1, Math.round(L / 0.12));
      for (let k = 1; k < bars; k += 1) {
        const t = s0 + (L * k) / bars;
        kit.box('blue', 0.022, H - 0.16, 0.022, a[0] + ux * t, gy + 0.12, a[1] + uz * t, ry);
      }
      // Solid up to the rail's top.
      physics.addBox({ x: mx, y: gy + H / 2, z: mz, hx: L / 2, hy: H / 2 + 0.2, hz: 0.06, rotY: ry });
    }
  }
}

// ==================================================================== lamps

/**
 * A campus street lamp as filmed: a tapered galvanised pole about 7.5 m, its top bending over in a smooth curve
 * into an arm out over the way (`dir`, radians, world x→z), a flat LED head at its end.
 */
export function curvedLamp(kit: FurnitureKit, physics: PhysicsWorld, x: number, y: number, z: number, dir: number, h = 7.4): void {
  const cx = Math.cos(dir), cz = Math.sin(dir);
  const bend = 1.1;
  const straight = h - bend;
  kit.cyl('galv', 0.09, straight, x, y, z, 8, 0.06);
  // The bend: a quarter circle of radius `bend` from upright to level, in short pieces.
  const n = 6;
  let px = 0, py = straight;
  for (let i = 1; i <= n; i += 1) {
    const a = (i / n) * (Math.PI / 2);
    const qx = bend * (1 - Math.cos(a));
    const qy = straight + bend * Math.sin(a);
    const len = Math.hypot(qx - px, qy - py);
    const g = new THREE.CylinderGeometry(0.055, 0.058, len + 0.02, 7);
    // Tilted from upright toward the arm's direction by the piece's own angle.
    const tilt = Math.atan2(qx - px, qy - py);
    kit.add('galv', g, x + cx * (px + qx) / 2, y + (py + qy) / 2, z + cz * (px + qx) / 2, -dir, 0, -tilt);
    px = qx;
    py = qy;
  }
  // The arm on out, level, and the head.
  const arm = 0.7;
  kit.add('galv', new THREE.CylinderGeometry(0.05, 0.05, arm, 7).rotateZ(Math.PI / 2), x + cx * (px + arm / 2), y + py, z + cz * (px + arm / 2), -dir);
  kit.add('galv', new THREE.BoxGeometry(0.62, 0.08, 0.26), x + cx * (px + arm + 0.2), y + py - 0.02, z + cz * (px + arm + 0.2), -dir);
  kit.add('light', new THREE.BoxGeometry(0.5, 0.02, 0.2), x + cx * (px + arm + 0.22), y + py - 0.07, z + cz * (px + arm + 0.22), -dir);
  physics.addCylinder(x, y, z, h / 2, 0.1);
}

// ==================================================================== benches and bins

/**
 * A field bench as filmed (4:02-4:10, 5:00-5:04): a dark steel frame (two side frames with arm rests), a seat of
 * three brown wooden slats and a back of two, about 1.6 m long. `ry`: the way the seat faces turned from +z.
 */
export function slatBench(kit: FurnitureKit, physics: PhysicsWorld, x: number, y: number, z: number, ry: number): void {
  const L = 1.6;
  for (const s of [-L / 2 + 0.08, L / 2 - 0.08]) {
    // Legs (front and back), the seat rail, the arm rest, the back post.
    kit.boxAt('metal', 0.04, 0.44, 0.04, x, y, z, ry, s, 0.2);
    kit.boxAt('metal', 0.04, 0.44, 0.04, x, y, z, ry, s, -0.2);
    kit.boxAt('metal', 0.04, 0.04, 0.46, x, y + 0.4, z, ry, s, 0);
    kit.boxAt('metal', 0.04, 0.04, 0.44, x, y + 0.64, z, ry, s, 0.02);
    kit.boxAt('metal', 0.04, 0.26, 0.04, x, y + 0.42, z, ry, s, 0.2);
    kit.boxAt('metal', 0.04, 0.48, 0.04, x, y + 0.42, z, ry, s, -0.24);
  }
  for (const oz of [-0.15, 0, 0.15]) kit.boxAt('wood', L, 0.04, 0.12, x, y + 0.42, z, ry, 0, oz);
  for (const oy of [0.6, 0.76]) kit.boxAt('wood', L, 0.11, 0.03, x, y + oy, z, ry, 0, -0.25);
  physics.addBox({ x, y: y + 0.45, z, hx: L / 2, hy: 0.45, hz: 0.28, rotY: ry });
}

/**
 * The campus bins as filmed (0:42, 1:30): a green plastic box, a little wider at the top, under a yellow swing lid
 * with its flap. `post`: hung on a short post (as by the trees in the forecourt) instead of standing on the ground.
 */
export function campusBin(kit: FurnitureKit, physics: PhysicsWorld, x: number, y: number, z: number, ry: number, post = false): void {
  const y0 = post ? y + 0.45 : y;
  if (post) kit.boxAt('metal', 0.05, 0.62, 0.05, x, y, z, ry, 0, -0.26);
  // A tapered box: a 4-sided frustum turned square to `ry`.
  const body = new THREE.CylinderGeometry(0.3, 0.25, 0.58, 4, 1);
  body.rotateY(Math.PI / 4);
  kit.add('green', body, x, y0 + 0.29, z, ry);
  const lid = new THREE.CylinderGeometry(0.31, 0.33, 0.1, 4, 1);
  lid.rotateY(Math.PI / 4);
  kit.add('yellow', lid, x, y0 + 0.63, z, ry);
  kit.add('yellow', new THREE.BoxGeometry(0.34, 0.06, 0.2), x, y0 + 0.7, z, ry);
  physics.addBox({ x, y: y0 / 2 + 0.35, z, hx: 0.25, hy: y0 / 2 + 0.35, hz: 0.25, rotY: ry });
}

// ==================================================================== painted trunks

/**
 * The painted bands on the trunks of the trees along the campus roads and in the forecourts, as filmed: a red foot,
 * then white, red and a white ring, to a metre or so. `r`: the trunk's radius at its foot.
 */
export function paintedTrunk(kit: FurnitureKit, x: number, y: number, z: number, r: number): void {
  const rr = r + 0.012;
  const bands: [FurnitureMat, number, number][] = [['red', -0.1, 0.42], ['white', 0.42, 0.66], ['red', 0.66, 0.92], ['white', 0.92, 1.05]];
  for (const [mat, a, b] of bands) kit.cyl(mat, rr * (1 - a * 0.04), b - a, x, y + a, z, 10, rr * (1 - b * 0.04));
}

// ==================================================================== boards along the gate road

/** Mukta (garden.ts loads it) for the Devanagari, with fallbacks. */
const SANS = 'Mukta, "Segoe UI", "Nirmala UI", Arial, sans-serif';

/** A spot for a board: where it stands and the way its face looks (radians, from +z toward +x). */
export interface BoardSpot {
  x: number;
  z: number;
  ry: number;
}

/**
 * The flex posters on frames along the gate road (filmed at 0:12-0:26: notices, a blood-donation drive, a club's
 * workshop, student-union posters, some faded white) and the campus map board facing the road in (0:16-0:18: a
 * plan of the campus on a cream board with a legend, under a red title). All of their faces share one painted
 * texture and one mesh (one draw call); their posts and frames go into the kit. Generic notices: no real names.
 */
export function gateRoadBoards(group: THREE.Group, kit: FurnitureKit, physics: PhysicsWorld, ground: CampusGround, posters: BoardSpot[], map: BoardSpot | null, plan: { boundary: Pt[]; buildings: Pt[][]; roads: { pts: Pt[]; w: number }[] }, size = 2048, banners: BoardSpot[] = []): void {
  const W = size;
  const H = size / 2;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const g = c.getContext('2d')!;
  const k = W / 2048;
  // Left half: the campus map board. Right half: eight poster faces in a 4 x 2 grid.
  // ---- map
  {
    const x0 = 0, y0 = 0, w = 1024 * k, h = 640 * k;
    g.fillStyle = '#ece3c8';
    g.fillRect(x0, y0, w, h);
    g.strokeStyle = '#7a2c1c';
    g.lineWidth = 10 * k;
    g.strokeRect(x0 + 5 * k, y0 + 5 * k, w - 10 * k, h - 10 * k);
    g.fillStyle = '#8a1e14';
    g.font = `700 ${34 * k}px ${SANS}`;
    g.textAlign = 'center';
    g.fillText('त्रिभुवन विश्वविद्यालय, इन्जिनियरिङ अध्ययन संस्थान', w / 2, 46 * k);
    g.font = `800 ${38 * k}px ${SANS}`;
    g.fillText('PASHCHIMANCHAL CAMPUS — CAMPUS MAP', w / 2, 90 * k);
    // The plan, fitted into the left two thirds.
    const px0 = 24 * k, py0 = 108 * k, pw = 640 * k, ph = 510 * k;
    g.fillStyle = '#5f8f4e';
    g.fillRect(px0, py0, pw, ph);
    const xs = plan.boundary.map((p) => p[0]), zs = plan.boundary.map((p) => p[1]);
    const bx0 = Math.min(...xs), bx1 = Math.max(...xs), bz0 = Math.min(...zs), bz1 = Math.max(...zs);
    const s = Math.min(pw / (bx1 - bx0), ph / (bz1 - bz0)) * 0.96;
    const ox = px0 + (pw - (bx1 - bx0) * s) / 2, oz = py0 + (ph - (bz1 - bz0) * s) / 2;
    const P = (p: Pt): [number, number] => [ox + (p[0] - bx0) * s, oz + (p[1] - bz0) * s];
    const path = (pts: Pt[], close: boolean) => {
      g.beginPath();
      pts.forEach((p, i) => (i ? g.lineTo(...P(p)) : g.moveTo(...P(p))));
      if (close) g.closePath();
    };
    path(plan.boundary, true);
    g.fillStyle = '#8fc27a';
    g.fill();
    g.strokeStyle = '#2f4f2a';
    g.lineWidth = 3 * k;
    g.stroke();
    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const r of plan.roads) {
      path(r.pts, false);
      g.strokeStyle = '#f4f1e6';
      g.lineWidth = Math.max(2, r.w * s);
      g.stroke();
    }
    plan.buildings.forEach((b, i) => {
      path(b, true);
      g.fillStyle = i % 3 ? '#c0583a' : '#d27a3e';
      g.fill();
      g.strokeStyle = '#5a2414';
      g.lineWidth = 1;
      g.stroke();
    });
    // Legend: numbered entries in two columns (generic department names).
    const legend = ['Administration', 'Library', 'Civil Engineering', 'Electrical', 'Electronics & Computer', 'Mechanical', 'Geomatics', 'Applied Science',
      'Architecture', 'Workshops', 'Cafeteria', 'Auditorium', 'Boys Hostel', 'Girls Hostel', 'Staff Quarters', 'Football Ground', 'Health Post', 'Canteen'];
    g.textAlign = 'left';
    g.font = `600 ${17 * k}px ${SANS}`;
    legend.forEach((t, i) => {
      const col = i < 9 ? 0 : 1;
      const row = i % 9;
      const lx = 686 * k + col * 166 * k, ly = 132 * k + row * 54 * k;
      g.fillStyle = '#8a1e14';
      g.beginPath();
      g.arc(lx + 9 * k, ly - 6 * k, 10 * k, 0, Math.PI * 2);
      g.fill();
      g.fillStyle = '#fff';
      g.font = `700 ${13 * k}px ${SANS}`;
      g.textAlign = 'center';
      g.fillText(String(i + 1), lx + 9 * k, ly - 1.5 * k);
      g.textAlign = 'left';
      g.fillStyle = '#2b2118';
      g.font = `600 ${16 * k}px ${SANS}`;
      g.fillText(t, lx + 24 * k, ly);
    });
  }
  // ---- posters (each cell 256 x 384, portrait-ish flex: 1.0 x 1.5 m)
  const posterCell = (i: number) => ({ x: (1024 + (i % 4) * 256) * k, y: Math.floor(i / 4) * 384 * k, w: 256 * k, h: 384 * k });
  const POSTERS: { bg: string; band: string; title: string; lines: string[]; ink: string; faces?: number }[] = [
    { bg: '#f3efe6', band: '#b3261e', title: 'रक्तदान कार्यक्रम', lines: ['Blood Donation Programme', 'Seminar Hall · 10 AM', 'आउनुहोस्, रगत दिनुहोस्'], ink: '#222' },
    { bg: '#e8e4f2', band: '#5b3c8f', title: 'ROBOTICS CLUB', lines: ['Workshop on Embedded', 'Systems · Free entry', 'दर्ता खुला छ'], ink: '#2a2140', faces: 2 },
    { bg: '#f6f4ee', band: '#1f5f99', title: 'सूचना', lines: ['Exam routine', 'Second semester', 'Notice board for details'], ink: '#1d2430' },
    { bg: '#c9312a', band: '#7d1712', title: 'स्वतन्त्र विद्यार्थी युनियन', lines: ['FREE STUDENT UNION', 'सबैलाई हार्दिक स्वागत', ''], ink: '#fff', faces: 6 },
    { bg: '#eef1ea', band: '#3d7a3a', title: 'TREE PLANTATION', lines: ['Green campus drive', 'Saturday · 7 AM', 'हरियाली अभियान'], ink: '#1f2a1d' },
    { bg: '#f2ece0', band: '#c47a1c', title: 'TECH FEST', lines: ['Project exhibition', 'Hackathon · Quiz', 'सबैलाई निम्तो'], ink: '#2a2014', faces: 3 },
    { bg: '#e9e9e6', band: '#6a6a66', title: 'स्वागतम्', lines: ['Welcome, new batch', 'Orientation programme', ''], ink: '#2a2a2a' },
    { bg: '#f4f1ea', band: '#2d6b8f', title: 'SPORTS WEEK', lines: ['Football · Volleyball', 'Table tennis · Chess', 'WRC Ground'], ink: '#1b2a33', faces: 4 },
  ];
  POSTERS.forEach((p, i) => {
    const r = posterCell(i);
    g.fillStyle = p.bg;
    g.fillRect(r.x, r.y, r.w, r.h);
    g.fillStyle = p.band;
    g.fillRect(r.x, r.y, r.w, 70 * k);
    g.fillStyle = '#fff';
    g.textAlign = 'center';
    g.font = `800 ${(p.title.length > 14 ? 21 : 28) * k}px ${SANS}`;
    g.fillText(p.title, r.x + r.w / 2, r.y + 46 * k);
    // A row of portrait circles or a picture block.
    if (p.faces) {
      for (let f = 0; f < p.faces; f += 1) {
        const cols = Math.min(3, p.faces);
        const fx = r.x + ((f % cols) + 0.5) * (r.w / cols);
        const fy = r.y + 110 * k + Math.floor(f / cols) * 70 * k;
        g.fillStyle = p.ink === '#fff' ? '#f2d3c2' : '#c9b8a6';
        g.beginPath();
        g.arc(fx, fy, 26 * k, 0, Math.PI * 2);
        g.fill();
        g.fillStyle = p.ink === '#fff' ? '#7d1712' : '#555';
        g.fillRect(fx - 22 * k, fy + 18 * k, 44 * k, 14 * k);
      }
    } else {
      g.fillStyle = p.band;
      g.globalAlpha = 0.25;
      g.fillRect(r.x + 20 * k, r.y + 86 * k, r.w - 40 * k, 120 * k);
      g.globalAlpha = 1;
    }
    g.fillStyle = p.ink;
    g.font = `600 ${18 * k}px ${SANS}`;
    p.lines.forEach((t, j) => g.fillText(t, r.x + r.w / 2, r.y + (p.faces && p.faces > 3 ? 280 : 250) * k + j * 30 * k));
    // Weathered: faded toward the bottom, a little grime, a curled corner's shadow.
    const fade = g.createLinearGradient(0, r.y, 0, r.y + r.h);
    fade.addColorStop(0, 'rgba(255,255,255,0)');
    fade.addColorStop(1, 'rgba(120,110,90,0.22)');
    g.fillStyle = fade;
    g.fillRect(r.x, r.y, r.w, r.h);
    g.strokeStyle = 'rgba(60,55,45,0.5)';
    g.lineWidth = 4 * k;
    g.strokeRect(r.x + 2 * k, r.y + 2 * k, r.w - 4 * k, r.h - 4 * k);
  });
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  // The faces: one quad each, both sides (the back of a flex is plain white), merged.
  const pos: number[] = [];
  const uv: number[] = [];
  const nrm: number[] = [];
  const quad = (cx: number, cy: number, cz: number, ry: number, w: number, h: number, u0: number, v0: number, u1: number, v1: number) => {
    const ax = Math.cos(ry), az = -Math.sin(ry);
    const nx = Math.sin(ry), nz = Math.cos(ry);
    const corners = [[-w / 2, 0], [w / 2, 0], [w / 2, h], [-w / 2, h]];
    const uvs = [[u0, v0], [u1, v0], [u1, v1], [u0, v1]];
    for (const idx of [0, 1, 2, 0, 2, 3]) {
      const [a, b] = corners[idx];
      pos.push(cx + ax * a + nx * 0.03, cy + b, cz + az * a + nz * 0.03);
      uv.push(uvs[idx][0], uvs[idx][1]);
      nrm.push(nx, 0, nz);
    }
  };
  /** Texture rect (canvas px) as UVs (the canvas's top is v = 1). */
  const rect = (x: number, y: number, w: number, h: number): [number, number, number, number] => [x / W, 1 - (y + h) / H, (x + w) / W, 1 - y / H];
  posters.forEach((s, i) => {
    const y = ground.heightAt(s.x, s.z);
    const w = 1.0, h = 1.5, lift = 0.5;
    const r = posterCell((i * 3 + 1) % POSTERS.length);
    const [u0, v0, u1, v1] = rect(r.x, r.y, r.w, r.h);
    quad(s.x, y + lift, s.z, s.ry, w, h, u0, v0, u1, v1);
    // Frame and two posts (galvanised pipe), a white back.
    for (const sd of [-1, 1]) kit.boxAt('galv', 0.05, lift + h + 0.1, 0.05, s.x, y - 0.1, s.z, s.ry, sd * (w / 2 + 0.02), 0);
    kit.boxAt('galv', w + 0.08, 0.04, 0.04, s.x, y + lift + h, s.z, s.ry, 0, 0);
    kit.boxAt('galv', w + 0.08, 0.04, 0.04, s.x, y + lift - 0.04, s.z, s.ry, 0, 0);
    kit.boxAt('white', w, h, 0.01, s.x, y + lift, s.z, s.ry, 0, -0.005);
    physics.addBox({ x: s.x, y: y + (lift + h) / 2, z: s.z, hx: w / 2 + 0.05, hy: (lift + h) / 2, hz: 0.06, rotY: s.ry });
  });
  if (map) {
    const y = ground.heightAt(map.x, map.z);
    const w = 2.6, h = 1.62, lift = 0.75;
    const [u0, v0, u1, v1] = rect(0, 0, 1024 * k, 640 * k);
    quad(map.x, y + lift, map.z, map.ry, w, h, u0, v0, u1, v1);
    for (const sd of [-1, 1]) kit.boxAt('galv', 0.08, lift + h + 0.12, 0.08, map.x, y - 0.1, map.z, map.ry, sd * (w / 2 + 0.03), -0.02);
    kit.boxAt('white', w + 0.1, h + 0.1, 0.05, map.x, y + lift - 0.05, map.z, map.ry, 0, -0.03);
    physics.addBox({ x: map.x, y: y + (lift + h) / 2, z: map.z, hx: w / 2 + 0.08, hy: (lift + h) / 2, hz: 0.08, rotY: map.ry });
  }
  // Flex banners tied onto the wall's road face by the gate (0:12-0:14): flat on it, no posts.
  banners.forEach((s, i) => {
    const y = ground.heightAt(s.x, s.z);
    const r = posterCell((i * 5 + 3) % POSTERS.length);
    const [u0, v0, u1, v1] = rect(r.x, r.y, r.w, r.h);
    quad(s.x, y + 0.5, s.z, s.ry, 0.82, 1.23, u0, v0, u1, v1);
  });
  if (!pos.length) return;
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nrm, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  const m = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.75 }));
  m.name = 'gate-road-boards';
  m.receiveShadow = true;
  m.castShadow = true;
  group.add(m);
}

// ==================================================================== lawn kerbs

/**
 * A stone kerb round a lawn where asphalt meets it (the lawn in front of the Administration, filmed at 0:42-0:44):
 * 25 cm wide and 18 cm proud, its outer face 12 cm outside the lawn's outline, in pieces of up to 2 m along it, only
 * where the ground just outside is road or paving (`hard`). The kerbs' stone flags and rubble faces ('pavers').
 */
export function lawnKerb(kit: FurnitureKit, ground: CampusGround, outline: Pt[], hard: (x: number, z: number) => boolean): void {
  const pts = outline[0][0] === outline[outline.length - 1][0] && outline[0][1] === outline[outline.length - 1][1] ? outline.slice(0, -1) : outline;
  const n = pts.length;
  for (let i = 0; i < n; i += 1) {
    const a = pts[i], b = pts[(i + 1) % n];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 0.1) continue;
    const ux = (b[0] - a[0]) / len, uz = (b[1] - a[1]) / len;
    // Outward: the left normal (-uz, ux) unless that points into the lawn.
    const mx = (a[0] + b[0]) / 2, mz = (a[1] + b[1]) / 2;
    const sgn = pointInPoly(mx - uz * 0.3, mz + ux * 0.3, pts) ? -1 : 1;
    const nx = -uz * sgn, nz = ux * sgn;
    const k = Math.max(1, Math.ceil(len / 2));
    for (let j = 0; j < k; j += 1) {
      const t0 = (len * j) / k, t1 = (len * (j + 1)) / k;
      const cx = a[0] + ux * (t0 + t1) / 2 + nx * 0.005, cz = a[1] + uz * (t0 + t1) / 2 + nz * 0.005;
      if (!hard(cx + nx * 0.8, cz + nz * 0.8)) continue;
      const y = Math.min(ground.heightAt(a[0] + ux * t0, a[1] + uz * t0), ground.heightAt(a[0] + ux * t1, a[1] + uz * t1));
      kit.box('pavers', t1 - t0 + 0.06, 0.28, 0.25, cx, y - 0.1, cz, Math.atan2(-uz, ux));
    }
  }
}
