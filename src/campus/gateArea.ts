// The main gate on Lamachaur Marg and the buildings round it, from photographs taken at it.
//
// The gate: two square pillars of grey-tan coursed stone under white concrete capitals, with cream notice panels
// on their faces, carrying a deep flat canopy (white underside, dark fascia) under a hipped roof of grey slates that
// reaches some 2 m past the pillars. Between the pillars, under the canopy, the LED board in red dots (the
// university's star and a clock to the left, the IOE mark to the right). Blue slatted leaves with spear tips, a
// cattle grid in the road before them. Beyond the left pillar (seen from the road) a narrow blue gate for people
// on foot, a cream notice box on a stone base, and the green board with the campus's name in Devanagari.
//
// Round it (customExteriors.ts): the guard room on the right, rubble stone in white mortar under cream plaster
// (its face to the road all stone); inside on the left the grey block, grey brick-tile panels in a smooth grey
// frame; outside on the right the red-and-green house, shops behind green pilasters under a rusty tin awning, red
// brick and wooden louvred windows above; outside on the left the blue-grey house with its balconies. Shop signs
// are generic (no real brands' marks).

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { yQuat, type PhysicsWorld } from '../physics/physics.ts';
import { GeoBuilder } from '../render/geoBuilder.ts';
import { surfaceMaterial } from '../render/textureLibrary.ts';
import type { CustomExterior, ExteriorCtx } from './customExteriors.ts';
import { AtlasWalls, atlasCanvas, box, canvasTexture, face, grow, hipRoof, layeredMaterial, mesh, outward, placed, railing, slab, type SurfaceLayer } from './exteriorKit.ts';
import { GATE, GATE_ROAD, GATE_SITE, type Pt } from './geo.ts';
import type { CampusGround } from './ground.ts';
import type { ShellBuilders } from './interior.ts';
import type { GateSpot } from './props.ts';

const C = (hex: string) => new THREE.Color(hex);
const WHITE = new THREE.Color(1, 1, 1);
/** Devanagari faces (the system's; Teko first where the title screen has loaded it). */
const DEVA = '"Nirmala UI", "Mangal", "Noto Sans Devanagari", sans-serif';
/** The middle of the road between the gate and Lamachaur Marg: the houses' fronts face it. */
const STREET: Pt = [(GATE[0] + GATE_SITE.x) / 2, (GATE[1] + GATE_SITE.z) / 2];
/** A wall faces the street when its outward normal points within about 60° of the way to STREET. */
const facesStreet = (n: THREE.Vector3, mid: THREE.Vector3) => {
  const dx = STREET[0] - mid.x;
  const dz = STREET[1] - mid.z;
  const l = Math.hypot(dx, dz) || 1;
  return (n.x * dx + n.z * dz) / l > 0.5;
};

/** An outline's signed area (positive: counter-clockwise as outward() takes it). */
const area = (p: Pt[]) => p.reduce((s, q, i) => s + q[0] * p[(i + 1) % p.length][1] - p[(i + 1) % p.length][0] * q[1], 0) / 2;
const ccw = (p: Pt[]) => (area(p) >= 0 ? p : [...p].reverse());

/** A material copied from a texture library set once it has loaded (UVs in metres; for roofs and sheets). */
function libraryMaterial(slug: 'roof_slates_02' | 'corrugated_iron', params: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8, ...params });
  void surfaceMaterial(slug, { vertexColors: true, side: THREE.DoubleSide }).then((t) => {
    m.copy(t);
    m.needsUpdate = true;
  });
  return m;
}

// ==================================================================== the gate

type GateMats = Record<'stone' | 'paint' | 'slate' | 'blue' | 'steel' | 'dark', THREE.MeshStandardMaterial>;
let gm: GateMats | null = null;
function gateMats(): GateMats {
  gm ??= {
    // The pillars' grey-tan blocks (rough_block_wall turned grey; about 40 cm blocks).
    stone: layeredMaterial('gate-stone', {}, [{ slug: 'rough_block_wall', mode: 'replace', scale: 2.4, tint: new THREE.Color().setRGB(1.25, 1.4, 1.65, THREE.LinearSRGBColorSpace) }]),
    paint: layeredMaterial('gate-paint', { roughness: 0.9 }, [{ slug: 'painted_concrete', mode: 'detail', albedo: 0.5, relief: 0.4 }]),
    slate: libraryMaterial('roof_slates_02'),
    blue: new THREE.MeshStandardMaterial({ color: '#2a5fd2', roughness: 0.5, metalness: 0.25 }),
    steel: new THREE.MeshStandardMaterial({ color: '#5b5f61', roughness: 0.45, metalness: 0.7 }),
    dark: new THREE.MeshStandardMaterial({ color: '#161616', roughness: 0.55 }),
  };
  return gm;
}

/** The LED board's face: red dots on black, the star and a clock to the left, the IOE mark to the right. */
function ledTexture(): THREE.CanvasTexture {
  const W = 1536;
  const H = 192;
  const src = document.createElement('canvas');
  src.width = W;
  src.height = H;
  const s = src.getContext('2d')!;
  s.fillStyle = '#000';
  s.fillRect(0, 0, W, H);
  s.textAlign = 'center';
  s.textBaseline = 'middle';
  // The university's star in blue and white, the clock under it.
  const star = (cx: number, cy: number, r: number) => {
    s.fillStyle = '#d8e6ff';
    s.beginPath();
    s.arc(cx, cy, r, 0, Math.PI * 2);
    s.fill();
    s.fillStyle = '#2f6dff';
    for (const r0 of [0, Math.PI]) {
      s.beginPath();
      for (let k = 0; k < 3; k += 1) {
        const a = r0 - Math.PI / 2 + (k * Math.PI * 2) / 3;
        if (k) s.lineTo(cx + Math.cos(a) * r * 0.9, cy + Math.sin(a) * r * 0.9);
        else s.moveTo(cx + Math.cos(a) * r * 0.9, cy + Math.sin(a) * r * 0.9);
      }
      s.closePath();
      s.fill();
    }
    s.fillStyle = '#ff3b2a';
    s.beginPath();
    s.arc(cx, cy, r * 0.25, 0, Math.PI * 2);
    s.fill();
  };
  star(95, 64, 46);
  s.fillStyle = '#6fa8ff';
  s.font = '700 34px Consolas, "Courier New", monospace';
  s.fillText('10:23', 95, 148);
  s.fillStyle = '#ff4a1f';
  s.font = '700 38px Arial, sans-serif';
  s.fillText('Tribhuvan University, Institute of Engineering', 780, 38, 1150);
  s.font = `700 62px ${DEVA}`;
  s.fillText('पश्चिमाञ्चल क्याम्पस', 780, 100, 1150);
  s.font = '700 34px Arial, sans-serif';
  s.fillText('Lamachaur, Pokhara-16', 780, 160, 1150);
  s.strokeStyle = '#ff4a1f';
  s.lineWidth = 5;
  s.strokeRect(1408, 112, 104, 56);
  s.font = '700 40px Arial, sans-serif';
  s.fillText('IOE', 1460, 141);
  // Dot matrix: each 6 px cell a round lamp of its colour, dim lamps where it is dark.
  const out = document.createElement('canvas');
  out.width = W;
  out.height = H;
  const g = out.getContext('2d')!;
  g.fillStyle = '#050505';
  g.fillRect(0, 0, W, H);
  const d = s.getImageData(0, 0, W, H).data;
  const cell = 6;
  for (let y = cell / 2; y < H; y += cell) {
    for (let x = cell / 2; x < W; x += cell) {
      const i = (Math.floor(y) * W + Math.floor(x)) * 4;
      const lit = Math.max(d[i], d[i + 1], d[i + 2]) > 70;
      g.fillStyle = lit ? `rgb(${d[i]},${d[i + 1]},${d[i + 2]})` : '#1c0806';
      g.beginPath();
      g.arc(x, y, lit ? 2.6 : 1.6, 0, Math.PI * 2);
      g.fill();
    }
  }
  const t = new THREE.CanvasTexture(out);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** The green board: the university, the institute and the campus in pale yellow Devanagari. */
function greenBoardTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 400;
  const g = c.getContext('2d')!;
  g.fillStyle = '#0f4a35';
  g.fillRect(0, 0, c.width, c.height);
  g.strokeStyle = '#e8e2b0';
  g.lineWidth = 6;
  g.strokeRect(10, 10, c.width - 20, c.height - 20);
  g.fillStyle = '#f2e48a';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `700 58px ${DEVA}`;
  g.fillText('त्रिभुवन विश्वविद्यालय', 512, 70, 900);
  g.font = `700 82px ${DEVA}`;
  g.fillText('इन्जिनियरिङ्ग अध्ययन संस्थान', 512, 175, 960);
  g.font = `800 116px ${DEVA}`;
  g.fillText('पश्चिमाञ्चल क्याम्पस', 512, 305, 980);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** Notices pinned on a cream panel. */
function noticeTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 192;
  const g = c.getContext('2d')!;
  g.fillStyle = '#e8dcb4';
  g.fillRect(0, 0, 128, 192);
  const sheets: [number, number, number, number][] = [[12, 18, 52, 70], [70, 12, 48, 64], [18, 100, 60, 78], [84, 92, 34, 46]];
  for (const [x, y, w, h] of sheets) {
    g.fillStyle = '#f7f5ef';
    g.fillRect(x, y, w, h);
    g.fillStyle = 'rgba(40,40,40,0.55)';
    for (let k = y + 8; k < y + h - 6; k += 6) g.fillRect(x + 5, k, w - 10 - ((k * 7) % 11), 1.5);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * The main gate across the gate road where it passes through the campus wall (GATE_SITE, about 22 m in from
 * Lamachaur Marg). One pillar stands against the guard room, the other at the road's far edge: beyond it the gate
 * for people on foot opens onto the footpath that runs in between the road and the wall, and the notice box stands
 * at the wall's corner. Both leaves open (setOpen) into campus, the foot gate with them; every leaf is solid open or shut.
 */
export function mainGate(group: THREE.Group, ground: CampusGround, physics: PhysicsWorld): GateSpot {
  const m = gateMats();
  const site = GATE_SITE;
  // Pillars: pw across the road, pd along it, H up to the canopy. The guard-side one touches the guard room.
  const pw = 0.9;
  const pd = 0.9;
  const H = 4.6;
  const aG = -site.guard + pw / 2 - 0.05;
  // The far pillar against the road's edge, not on the wall's corner: the pillar on the corner put the foot gate
  // and notice box outside the wall (its corner is where it turns in along the footpath), so the foot gate led out
  // beside the blue house instead of onto the campus footpath, which ran in through the main opening.
  const roadHalf = (GATE_ROAD?.w ?? 6) / 2;
  const aF = Math.min(site.far, aG + pw + 7, Math.max(aG + pw + 3.5, roadHalf + pw / 2));
  const aC = (aG + aF) / 2;
  const gx = site.x + site.ax * aC;
  const gz = site.z + site.az * aC;
  const ang = Math.atan2(site.iz, site.ix);
  // Across the road (+ toward the guard room) and along it (+ into campus).
  const px = -Math.sin(ang);
  const pz = Math.cos(ang);
  const rx = Math.cos(ang);
  const rz = Math.sin(ang);
  const span = (aF - aG) / 2;
  const open = span - pw / 2;
  const y = ground.heightAt(gx, gz);
  const ry = -ang;
  /** World x, z at `u` across the road and `v` along it from the gate's middle. */
  const W = (u: number, v: number): [number, number] => [gx + px * u + rx * v, gz + pz * u + rz * v];
  const at = (u: number, yy: number, v: number) => {
    const [x, z] = W(u, v);
    return placed(x, yy, z, ry);
  };
  const local = (p: THREE.Vector3) => ({ u: (p.x - gx) * px + (p.z - gz) * pz, v: (p.x - gx) * rx + (p.z - gz) * rz });

  const stone = new GeoBuilder();
  const paint = new GeoBuilder();
  const slate = new GeoBuilder();
  const dark = new GeoBuilder();
  const steel = new GeoBuilder();
  const blue = new GeoBuilder();
  const CREAM = C('#e6d6a6');
  const CONCRETE = C('#e9e7e1');
  const FASCIA = C('#4f433b');
  const SOFFIT = C('#ecebe6');

  // ---- the pillars
  const notices = noticeTexture();
  const noticeMat = new THREE.MeshStandardMaterial({ map: notices, roughness: 0.9 });
  for (const s of [-1, 1]) {
    const u = s * span;
    box(stone, at(u, y - 0.3 + (H - 0.42 + 0.3) / 2, 0), pd, H - 0.42 + 0.3, pw, WHITE);
    box(paint, at(u, y + H - 0.21, 0), pd + 0.18, 0.42, pw + 0.18, CONCRETE);
    for (const side of [-1, 1]) {
      // A cream notice panel on each face along the road, a small white plaque over it.
      const v = side * (pd / 2 + 0.025);
      box(paint, at(u, y + 1.9, v), 0.05, 1.15, 0.74, CREAM);
      box(paint, at(u, y + 2.68, v), 0.04, 0.26, 0.6, CONCRETE);
      const [x, z] = W(u, side * (pd / 2 + 0.052));
      const sheet = new THREE.Mesh(new THREE.PlaneGeometry(0.66, 1.0), noticeMat);
      sheet.position.set(x, y + 1.9, z);
      sheet.rotation.y = Math.atan2(rx * side, rz * side);
      group.add(sheet);
    }
    const [x, z] = W(u, 0);
    physics.addBox({ x, y: y + H / 2, z, hx: pd / 2, hy: H / 2, hz: pw / 2, rotY: ry });
  }

  // ---- the canopy: a slab with a dark fascia and white underside, the hipped slate roof on it
  const uMax = span + pw / 2 + 1.9;
  const vMax = 1.7;
  const corner = (u: number, v: number): Pt => W(u, v);
  const outline = ccw([corner(-uMax, -vMax), corner(uMax, -vMax), corner(uMax, vMax), corner(-uMax, vMax)]);
  const ys = y + H;
  const yt = ys + 0.42;
  slab(paint, outline, ys, yt, FASCIA, SOFFIT);
  const uB = uMax + 0.3;
  const vB = vMax + 0.3;
  const rise = 1.3;
  const ridge = uB - vB;
  const k = rise / vB;
  const slope = Math.sqrt(1 + k * k);
  const P3 = (u: number, v: number, yy: number) => {
    const [x, z] = W(u, v);
    return new THREE.Vector3(x, yy, z);
  };
  // Slates in rows along the eaves: u along them, v up the slope (metres). The scan is darker than the gate's
  // weathered grey slates: lifted.
  const SLATE = new THREE.Color(1.45, 1.42, 1.38);
  for (const sv of [-1, 1]) {
    const n = new THREE.Vector3(rx * sv * k, 1, rz * sv * k).normalize();
    face(slate, [P3(-uB, sv * vB, yt), P3(uB, sv * vB, yt), P3(ridge, 0, yt + rise), P3(-ridge, 0, yt + rise)], n, SLATE, (p) => {
      const l = local(p);
      return [l.u, (vB - Math.abs(l.v)) * slope];
    });
  }
  for (const su of [-1, 1]) {
    const n = new THREE.Vector3(px * su * k, 1, pz * su * k).normalize();
    face(slate, [P3(su * uB, -vB, yt), P3(su * uB, vB, yt), P3(su * ridge, 0, yt + rise)], n, SLATE, (p) => {
      const l = local(p);
      return [l.v, (uB - Math.abs(l.u)) * slope];
    });
  }
  // Ridge and hip caps.
  const capCol = C('#5a5650');
  box(paint, placed(gx, yt + rise + 0.03, gz, ry), 0.12, 0.08, ridge * 2 + 0.1, capCol);
  physics.addBox({ x: gx, y: ys + 0.21, z: gz, hx: vMax, hy: 0.21, hz: uMax, rotY: ry });

  // ---- the LED board between the pillars, under the canopy
  const boardW = open * 2;
  // Its face keeps the texture's 8:1 (1536 x 192): a narrower gate has a lower board, not taller lettering.
  const boardH = Math.min(0.9, (boardW - 0.16) / 8 + 0.14);
  box(dark, at(0, ys - boardH / 2 - 0.02, 0), 0.3, boardH, boardW, WHITE);
  const led = ledTexture();
  const ledMat = new THREE.MeshStandardMaterial({ map: led, emissive: '#ffffff', emissiveMap: led, emissiveIntensity: 1.3, roughness: 0.4 });
  const face1 = new THREE.Mesh(new THREE.PlaneGeometry(boardW - 0.16, boardH - 0.14), ledMat);
  const [lx, lz] = W(0, -0.155);
  face1.position.set(lx, ys - boardH / 2 - 0.02, lz);
  face1.rotation.y = Math.atan2(-rx, -rz);
  group.add(face1);

  // ---- the cattle grid before the leaves (bars across the road over a dark pit)
  box(dark, at(0, y + 0.012, -0.95), 1.6, 0.02, boardW - 0.1, WHITE);
  for (let v = -1.7; v <= -0.2; v += 0.13) box(steel, at(0, y + 0.035, v), 0.035, 0.04, boardW - 0.1, WHITE);

  // ---- beyond the far pillar (left, seen from the road): the gate for people on foot, the notice box, the board
  const u0 = -(span + pw / 2);
  const boxU0 = u0 - 1.25;
  const boxU1 = boxU0 - 2.4;
  const boxMid = (boxU0 + boxU1) / 2;
  box(stone, at(boxMid, y - 0.2 + 0.475, 0), 0.5, 0.95, 2.4, WHITE);
  box(paint, at(boxMid, y + 0.75 + 0.65, 0), 0.46, 1.3, 2.36, CREAM);
  box(paint, at(boxMid, y + 2.08, 0), 0.56, 0.08, 2.46, CONCRETE);
  {
    const [x, z] = W(boxMid, 0);
    physics.addBox({ x, y: y + 1.05, z, hx: 0.25, hy: 1.05, hz: 1.2, rotY: ry });
    const sheet = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.9), noticeMat);
    const [sx, sz] = W(boxMid, -0.235);
    sheet.position.set(sx, y + 1.42, sz);
    sheet.rotation.y = Math.atan2(-rx, -rz);
    group.add(sheet);
  }
  // The board on two posts, over the foot gate and the box.
  const boardMid = u0 - 1.55;
  const bw = 2.9;
  for (const e of [-1, 1]) {
    const u = boardMid + e * (bw / 2 - 0.1);
    const [x, z] = W(u, 0.08);
    box(steel, placed(x, y + 1.7, z, ry), 0.07, 3.4, 0.07, WHITE);
    physics.addCylinder(x, y, z, 1.6, 0.06);
  }
  const gb = new THREE.Mesh(new THREE.BoxGeometry(bw, 1.13, 0.05), [
    m.dark, m.dark, m.dark, m.dark,
    new THREE.MeshStandardMaterial({ color: '#0f4a35', roughness: 0.6 }),
    new THREE.MeshStandardMaterial({ map: greenBoardTexture(), roughness: 0.55 }),
  ]);
  {
    const [x, z] = W(boardMid, 0.03);
    gb.position.set(x, y + 2.85, z);
    // BoxGeometry's -z face (index 5) faces the road.
    gb.rotation.y = Math.atan2(rx, rz);
    gb.castShadow = true;
    group.add(gb);
  }
  // Every leaf is solid wherever it stands, open or shut: a box from its hinge along it (12 cm thick), moved with it.
  // 2.7 m tall, over the spear tips, so nobody climbs a shut gate (traversal.ts climbs thin walls up to 2.6 m).
  const LEAF_HY = 1.35;
  const leafBox = (len: number) => physics.tag(physics.addBox({ x: gx, y: y + LEAF_HY, z: gz, hx: len / 2, hy: LEAF_HY, hz: 0.06 }), 'metal');
  /** Puts a leaf's box along the leaf: hinge at `at`, the leaf's local +x turned by `angle` (its rotation.y). */
  const swing = (c: ReturnType<PhysicsWorld['addBox']>, at: THREE.Vector3, angle: number, len: number) => {
    c.setTranslationWrtParent({ x: at.x + (Math.cos(angle) * len) / 2, y: y + LEAF_HY, z: at.z - (Math.sin(angle) * len) / 2 });
    c.setRotationWrtParent(yQuat(angle));
  };

  // The foot gate: a narrow blue leaf hinged on the box. It opens and shuts with the main leaves (MITRA locks every
  // gate; open, it let anyone walk round the shut main gate): open, it stands into campus along the wall that runs in
  // from the corner beside the footpath; shut, it spans the footpath to the far pillar, just inside the board's post.
  let foot: { leaf: THREE.Group; shut: number; delta: number; collider: ReturnType<PhysicsWorld['addBox']> } | null = null;
  {
    const [hx, hz] = W(boxU0 + 0.03, 0.16);
    const leaf = new THREE.Group();
    leaf.position.set(hx, y, hz);
    const shut = Math.atan2(-pz, px);
    let delta = Math.atan2(-rz, rx) - shut;
    delta = Math.atan2(Math.sin(delta), Math.cos(delta));
    leaf.rotation.y = shut + delta;
    const parts: THREE.BufferGeometry[] = [];
    const lw = 1.1;
    const lh = 2.05;
    parts.push(new THREE.BoxGeometry(lw, 0.06, 0.05).translate(lw / 2, lh - 0.03, 0), new THREE.BoxGeometry(lw, 0.08, 0.05).translate(lw / 2, 0.12, 0));
    for (let x = 0.05; x < lw - 0.04; x += 0.115) {
      parts.push(new THREE.BoxGeometry(0.09, lh - 0.12, 0.02).translate(x + 0.045, lh / 2 + 0.02, 0));
      parts.push(new THREE.ConeGeometry(0.03, 0.12, 4).translate(x + 0.045, lh + 0.05, 0));
    }
    const g = mergeGeometries(parts)!;
    for (const p of parts) p.dispose();
    const mm = new THREE.Mesh(g, m.blue);
    mm.castShadow = true;
    leaf.add(mm);
    group.add(leaf);
    foot = { leaf, shut, delta, collider: leafBox(u0 - boxU0 - 0.05) };
  }

  // ---- the leaves: blue slats between rails, spear tips along the top; each one merged mesh in a pivot group
  const hinge = open;
  const leafW = hinge - 0.04;
  const leafH = 2.3;
  const parts: THREE.BufferGeometry[] = [];
  const rod = (w: number, h: number, d: number, x: number, yy: number) => parts.push(new THREE.BoxGeometry(w, h, d).translate(x, yy, 0));
  rod(leafW, 0.07, 0.06, leafW / 2, leafH - 0.035);
  rod(leafW, 0.1, 0.06, leafW / 2, 0.14);
  rod(leafW, 0.06, 0.05, leafW / 2, leafH * 0.5);
  rod(0.08, leafH, 0.06, 0.04, leafH / 2);
  rod(0.08, leafH, 0.06, leafW - 0.04, leafH / 2);
  for (let x = 0.1; x < leafW - 0.12; x += 0.115) {
    rod(0.09, leafH - 0.12, 0.022, x + 0.045, leafH / 2 + 0.02);
    parts.push(new THREE.ConeGeometry(0.032, 0.13, 4).translate(x + 0.045, leafH + 0.06, 0));
  }
  const leafGeo = mergeGeometries(parts)!;
  for (const p of parts) p.dispose();
  // Rotation that points a leaf's local +x along a world direction (x, z).
  const yaw = (x: number, z: number) => Math.atan2(-z, x);
  const leaves: { pivot: THREE.Group; shut: number; delta: number; collider: ReturnType<PhysicsWorld['addBox']> }[] = [];
  for (const s of [-1, 1]) {
    const pivot = new THREE.Group();
    pivot.position.set(gx + px * hinge * s, y, gz + pz * hinge * s);
    const leaf = new THREE.Mesh(leafGeo, m.blue);
    leaf.castShadow = true;
    pivot.add(leaf);
    group.add(pivot);
    // Shut: the leaf reaches from its hinge to the middle. Open: both swing into campus, the far one along the road's
    // edge beside the footpath (the far pillar stands at that edge now; on the wall's corner, its leaf swung out
    // toward Lamachaur Marg to stay off the footpath).
    const shut = yaw(-px * s, -pz * s);
    let delta = yaw(rx, rz) - shut;
    delta = Math.atan2(Math.sin(delta), Math.cos(delta));
    // Its collider runs from the hinge right to the middle, so the two shut leave no gap between them.
    leaves.push({ pivot, shut, delta, collider: leafBox(hinge) });
  }
  const setOpen = (o: number) => {
    const t = Math.max(0, Math.min(1, o));
    for (const l of leaves) {
      l.pivot.rotation.y = l.shut + l.delta * t;
      swing(l.collider, l.pivot.position, l.pivot.rotation.y, hinge);
    }
    if (foot) {
      foot.leaf.rotation.y = foot.shut + foot.delta * t;
      swing(foot.collider, foot.leaf.position, foot.leaf.rotation.y, u0 - boxU0 - 0.05);
    }
  };
  setOpen(1);

  const parent = new THREE.Group();
  parent.name = 'main-gate';
  mesh(parent, stone, m.stone, 'gate-stone');
  mesh(parent, paint, m.paint, 'gate-paint');
  mesh(parent, slate, m.slate, 'gate-roof');
  mesh(parent, dark, m.dark, 'gate-dark');
  mesh(parent, steel, m.steel, 'gate-steel');
  mesh(parent, blue, m.blue, 'gate-blue');
  group.add(parent);
  return { x: gx, y, z: gz, heading: Math.atan2(rx, rz), span, setOpen };
}

// ==================================================================== the buildings round it

/** Window rectangle of interior.ts (52..204 across, 54..172 down a 256 px bay): walk-in walls draw it there. */
const WX = 52;
const WY = 54;
const WW = 152;
const WH = 118;

/** An exterior whose wall faces go to a bay atlas (`rows` rows) with materials made once; build() adds the rest. */
function atlasExterior(o: {
  rows: number;
  pick: (storey: number, n: THREE.Vector3, mid: THREE.Vector3) => number;
  materials: () => { facade: THREE.MeshStandardMaterial; see?: THREE.MeshStandardMaterial; plain: THREE.MeshStandardMaterial };
  ownRoof?: boolean;
  bay?: number;
  extra?: (ctx: ExteriorCtx, b: Record<'paint' | 'steel' | 'tin', GeoBuilder>) => void;
}): CustomExterior {
  let mine: { facade: GeoBuilder; see: GeoBuilder; plain: GeoBuilder } | null = null;
  return {
    wall: '#ffffff',
    ownRoof: o.ownRoof,
    bay: o.bay,
    walls(B: ShellBuilders): ShellBuilders {
      mine = { facade: new AtlasWalls(o.rows, o.pick), see: new AtlasWalls(o.rows, o.pick), plain: new GeoBuilder() };
      return { ...B, facade: mine.facade, see: mine.see, plain: mine.plain };
    },
    build(ctx: ExteriorCtx): void {
      const m = o.materials();
      const g = ctx.group;
      const ref = ctx.b.ref ?? ctx.b.name ?? 'house';
      const b = { paint: new GeoBuilder(), steel: new GeoBuilder(), tin: new GeoBuilder() };
      o.extra?.(ctx, b);
      mesh(g, mine?.facade, m.facade, `${ref}-walls`);
      mesh(g, mine?.see, m.see ?? m.facade, `${ref}-walls-see`);
      mesh(g, mine?.plain, m.plain, `${ref}-walls-plain`);
      mesh(g, b.paint, housePaint(), `${ref}-paint`);
      mesh(g, b.steel, houseSteel(), `${ref}-steel`);
      mesh(g, b.tin, houseTin(), `${ref}-tin`);
      mine = null;
    },
  };
}

let paintMat: THREE.MeshStandardMaterial | null = null;
const housePaint = () => (paintMat ??= layeredMaterial('house-paint', { roughness: 0.9 }, [{ slug: 'plastered_wall_03', mode: 'detail', albedo: 0.35, relief: 0.5 }]));
let steelMat: THREE.MeshStandardMaterial | null = null;
const houseSteel = () => (steelMat ??= new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, metalness: 0.55 }));
let tinMat: THREE.MeshStandardMaterial | null = null;
const houseTin = () => (tinMat ??= libraryMaterial('corrugated_iron'));

/** A flat roof: a concrete slab a little over the walls, and a steel railing round the terrace. */
function roofTerrace(ctx: ExteriorCtx, b: Record<'paint' | 'steel' | 'tin', GeoBuilder>, slabCol: THREE.Color, railCol: THREE.Color): void {
  const pts = ccw(ctx.pts);
  slab(b.paint, grow(pts, 0.12), ctx.top - 0.05, ctx.top + 0.16, slabCol);
  railing(b.steel, grow(pts, -0.06), ctx.top + 0.16, 0.95, railCol);
}

/** Edges of the outline facing the street, as [a, c, outward normal]. */
function streetEdges(pts: Pt[]): [Pt, Pt, THREE.Vector3][] {
  const p = ccw(pts);
  const out: [Pt, Pt, THREE.Vector3][] = [];
  for (let i = 0; i < p.length; i += 1) {
    const a = p[i];
    const c = p[(i + 1) % p.length];
    if (Math.hypot(c[0] - a[0], c[1] - a[1]) < 1.5) continue;
    const [nx, nz] = outward(p, i);
    const n = new THREE.Vector3(nx, 0, nz);
    if (facesStreet(n, new THREE.Vector3((a[0] + c[0]) / 2, 0, (a[1] + c[1]) / 2))) out.push([a, c, n]);
  }
  return out;
}

/** A sign board flat on a wall: a canvas on a thin box, `w` wide, centred at (x, y, z), facing n. */
function wallSign(group: THREE.Group, tex: THREE.Texture, w: number, h: number, x: number, y: number, z: number, n: THREE.Vector3): void {
  const s = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: tex, roughness: 0.5 }));
  s.position.set(x + n.x * 0.06, y, z + n.z * 0.06);
  s.rotation.y = Math.atan2(n.x, n.z);
  group.add(s);
  const back = new THREE.Mesh(new THREE.BoxGeometry(w + 0.06, h + 0.06, 0.08), new THREE.MeshStandardMaterial({ color: '#2a2a2a', roughness: 0.7 }));
  back.position.set(x + n.x * 0.02, y, z + n.z * 0.02);
  back.rotation.y = s.rotation.y;
  group.add(back);
}

function signTex(w: number, h: number, bg: string, lines: { text: string; font: string; color: string; y: number }[]): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  g.fillStyle = bg;
  g.fillRect(0, 0, w, h);
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  for (const l of lines) {
    g.fillStyle = l.color;
    g.font = l.font;
    g.fillText(l.text, w / 2, l.y, w - 30);
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ------------------------------------------------------------------ the guard room

/**
 * Two rows: the face into campus (rubble stone up to the sills, cream plaster above, a window with a brown frame and
 * a grille) and the face to the road (rubble stone all over). Mask: red = rubble, green = plaster.
 */
function guardAtlas(see: boolean) {
  const rows = 2;
  const map = atlasCanvas(rows);
  const mask = atlasCanvas(rows);
  for (let r = 0; r < rows; r += 1) {
    const y0 = map.row(r);
    const stoneTop = r === 0 ? WY + WH + 18 : 0;
    map.g.fillStyle = '#e8d9b0';
    map.g.fillRect(0, y0, 256, stoneTop);
    map.g.fillStyle = '#a3a39e';
    map.g.fillRect(0, y0 + stoneTop, 256, 256 - stoneTop);
    mask.g.fillStyle = '#00ff00';
    mask.g.fillRect(0, y0, 256, stoneTop);
    mask.g.fillStyle = '#ff0000';
    mask.g.fillRect(0, y0 + stoneTop, 256, 256 - stoneTop);
    // The window: a brown frame, glass (or the open panes, as interior.ts cuts them), a grille.
    map.g.fillStyle = '#4a2f1e';
    map.g.fillRect(WX - 8, y0 + WY - 8, WW + 16, WH + 16);
    mask.g.fillStyle = '#000000';
    mask.g.fillRect(WX - 8, y0 + WY - 8, WW + 16, WH + 22);
    const tr = Math.round(WH * 0.32);
    if (see) {
      for (const [x0, x1] of [[WX, WX + WW / 2 - 4], [WX + WW / 2 + 4, WX + WW]]) {
        map.g.clearRect(x0, y0 + WY, x1 - x0, tr);
        map.g.clearRect(x0, y0 + WY + tr + 6, x1 - x0, WH - tr - 6);
      }
    } else {
      map.g.fillStyle = '#2b3338';
      map.g.fillRect(WX, y0 + WY, WW, WH);
    }
    map.g.fillStyle = '#3a2416';
    for (let x = WX + 12; x < WX + WW; x += 15) map.g.fillRect(x - 1.5, y0 + WY, 3, WH);
    map.g.fillRect(WX - 14, y0 + WY + WH + 6, WW + 28, 6);
  }
  return { map: canvasTexture(map.c), mask: canvasTexture(mask.c, false) };
}

let guardMats: { facade: THREE.MeshStandardMaterial; see: THREE.MeshStandardMaterial; plain: THREE.MeshStandardMaterial } | null = null;
const GUARD_LAYERS: SurfaceLayer[] = [
  { slug: 'rock_wall_14', mode: 'detail', weight: 'wtM.r', albedo: 1, relief: 1 },
  { slug: 'painted_concrete', mode: 'detail', weight: 'wtM.g', albedo: 0.45, relief: 0.4 },
];

export const GUARD_ROOM: CustomExterior = atlasExterior({
  rows: 2,
  // A low hipped roof of grey corrugated sheet (as seen over the gate's right pillar), not the survey's blue.
  ownRoof: true,
  extra: (ctx, b) => {
    const r = ctx.rect;
    hipRoof(b.tin, r.cx, r.cz, r.angle, r.hl + 0.45, r.hw + 0.45, ctx.top - 0.05, 0.75, C('#a3a6a7'));
  },
  // The road side: the face pointing out of campus (against the way in).
  pick: (_s, n) => (n.x * -GATE_SITE.ix + n.z * -GATE_SITE.iz > 0.6 ? 1 : 0),
  materials: () => {
    if (guardMats) return guardMats;
    const f = guardAtlas(false);
    const s = guardAtlas(true);
    guardMats = {
      facade: layeredMaterial('guard-wall', { map: f.map }, GUARD_LAYERS, f.mask),
      see: layeredMaterial('guard-wall-see', { map: s.map, alphaTest: 0.5 }, GUARD_LAYERS, s.mask),
      plain: layeredMaterial('guard-plain', { color: '#a3a39e' }, [{ slug: 'rock_wall_14', mode: 'detail', albedo: 1, relief: 1 }]),
    };
    return guardMats;
  },
});

// ------------------------------------------------------------------ the grey block inside the gate

/** One storey of a bay: grey brick-tile panel framed by smooth grey columns and the floor beam, a white-framed window. Mask: red = brick, green = plaster. */
function greyAtlas() {
  const map = atlasCanvas(1);
  const mask = atlasCanvas(1);
  const g = map.g;
  g.fillStyle = '#b6b9b8';
  g.fillRect(0, 0, 256, 256);
  mask.g.fillStyle = '#ff0000';
  mask.g.fillRect(0, 0, 256, 256);
  // Columns at the bay's sides and the beam along the storey's floor (smooth plaster).
  g.fillStyle = '#98a3a9';
  mask.g.fillStyle = '#00ff00';
  for (const [x, w] of [[0, 18], [238, 18]]) {
    g.fillRect(x, 0, w, 256);
    mask.g.fillRect(x, 0, w, 256);
  }
  g.fillRect(0, 230, 256, 26);
  mask.g.fillRect(0, 230, 256, 26);
  // The window: white frame, two dark panes, a sill.
  const wx = 74;
  const wy = 56;
  const ww = 108;
  const wh = 120;
  g.fillStyle = '#eeeeea';
  g.fillRect(wx - 6, wy - 6, ww + 12, wh + 12);
  g.fillRect(wx - 10, wy + wh + 6, ww + 20, 8);
  const gl = g.createLinearGradient(wx, wy, wx + ww, wy + wh);
  gl.addColorStop(0, '#46535b');
  gl.addColorStop(0.5, '#20272c');
  gl.addColorStop(1, '#39444b');
  g.fillStyle = gl;
  g.fillRect(wx, wy, ww, wh);
  g.fillStyle = '#eeeeea';
  g.fillRect(wx + ww / 2 - 3, wy, 6, wh);
  mask.g.fillStyle = '#000000';
  mask.g.fillRect(wx - 10, wy - 6, ww + 20, wh + 20);
  return { map: canvasTexture(map.c), mask: canvasTexture(mask.c, false) };
}

let greyMats: { facade: THREE.MeshStandardMaterial; plain: THREE.MeshStandardMaterial } | null = null;
export const GREY_BLOCK: CustomExterior = atlasExterior({
  rows: 1,
  pick: () => 0,
  bay: 3.2,
  ownRoof: true,
  materials: () => {
    if (greyMats) return greyMats;
    const a = greyAtlas();
    greyMats = {
      facade: layeredMaterial('grey-block', { map: a.map }, [
        { slug: 'brick_wall_003', mode: 'detail', weight: 'wtM.r', albedo: 1, relief: 1 },
        { slug: 'plastered_wall_03', mode: 'detail', weight: 'wtM.g', albedo: 0.35, relief: 0.5 },
      ], a.mask),
      plain: layeredMaterial('grey-block-plain', { color: '#b6b9b8' }, [{ slug: 'brick_wall_003', mode: 'detail', albedo: 1, relief: 1 }]),
    };
    return greyMats;
  },
  extra: (ctx, b) => roofTerrace(ctx, b, C('#b3b8ba'), C('#3d4246')),
});

// ------------------------------------------------------------------ the red-and-green house outside on the right

/**
 * Three rows: shopfronts on the street (glass between green pilasters), the ground floor elsewhere (red brick and a
 * shuttered window), and the upper storey (red brick, green pilasters, a wooden window with louvred shutters).
 * Mask: red = brick.
 */
function redAtlas() {
  const rows = 3;
  const map = atlasCanvas(rows);
  const mask = atlasCanvas(rows);
  const brick = (r: number) => {
    map.g.fillStyle = '#b8352c';
    map.g.fillRect(0, map.row(r), 256, 256);
    mask.g.fillStyle = '#ff0000';
    mask.g.fillRect(0, map.row(r), 256, 256);
  };
  const pilasters = (r: number) => {
    map.g.fillStyle = '#2f9a48';
    mask.g.fillStyle = '#000000';
    for (const x of [0, 240]) {
      map.g.fillRect(x, map.row(r), 16, 256);
      mask.g.fillRect(x, map.row(r), 16, 256);
    }
  };
  const louvred = (r: number, x: number, y: number, w: number, h: number) => {
    const y0 = map.row(r) + y;
    map.g.fillStyle = '#3c2416';
    map.g.fillRect(x - 6, y0 - 6, w + 12, h + 12);
    mask.g.fillStyle = '#000000';
    mask.g.fillRect(x - 8, y0 - 8, w + 16, h + 20);
    for (const [sx, sw] of [[x, w / 2 - 2], [x + w / 2 + 2, w / 2 - 2]]) {
      map.g.fillStyle = '#5a3a24';
      map.g.fillRect(sx, y0, sw, h);
      map.g.fillStyle = '#2a170c';
      for (let k = y0 + 6; k < y0 + h - 4; k += 7) map.g.fillRect(sx + 4, k, sw - 8, 3);
    }
    map.g.fillStyle = '#d9d2c4';
    map.g.fillRect(x - 10, y0 + h + 6, w + 20, 6);
  };
  // Row 0: the shops.
  {
    const y0 = map.row(0);
    map.g.fillStyle = '#d6d4ce';
    map.g.fillRect(0, y0, 256, 256);
    mask.g.fillStyle = '#000000';
    mask.g.fillRect(0, y0, 256, 256);
    const gl = map.g.createLinearGradient(0, y0 + 40, 0, y0 + 240);
    gl.addColorStop(0, '#5f6d73');
    gl.addColorStop(0.6, '#2a3135');
    gl.addColorStop(1, '#1c2024');
    map.g.fillStyle = gl;
    map.g.fillRect(22, y0 + 30, 212, 218);
    // Shelves of goods behind the glass.
    for (let k = 0; k < 4; k += 1) {
      map.g.fillStyle = '#8c8676';
      map.g.fillRect(30, y0 + 70 + k * 42, 196, 4);
      for (let x = 34; x < 222; x += 9) {
        map.g.fillStyle = ['#c84a3a', '#e0c04a', '#4a7ac8', '#e8e4d8', '#4aa86a'][(x + k * 3) % 5];
        map.g.fillRect(x, y0 + 52 + k * 42, 7, 18);
      }
    }
    map.g.fillStyle = '#c9c9c4';
    map.g.fillRect(126, y0 + 30, 4, 218);
    map.g.fillRect(22, y0 + 26, 212, 6);
    pilasters(0);
  }
  // Row 1: the ground floor round the back.
  brick(1);
  pilasters(1);
  louvred(1, 76, 70, 104, 110);
  // Row 2: the upper storey.
  brick(2);
  pilasters(2);
  louvred(2, 64, 52, 128, 136);
  return { map: canvasTexture(map.c), mask: canvasTexture(mask.c, false) };
}

let redMats: { facade: THREE.MeshStandardMaterial; plain: THREE.MeshStandardMaterial } | null = null;
export const RED_HOUSE: CustomExterior = atlasExterior({
  rows: 3,
  pick: (storey, n, mid) => (storey > 0 ? 2 : facesStreet(n, mid) ? 0 : 1),
  bay: 2.9,
  ownRoof: true,
  materials: () => {
    if (redMats) return redMats;
    const a = redAtlas();
    redMats = {
      facade: layeredMaterial('red-house', { map: a.map }, [{ slug: 'red_brick', mode: 'detail', weight: 'wtM.r', albedo: 0.9, relief: 1, scale: 1.1 }], a.mask),
      plain: layeredMaterial('red-house-plain', { color: '#b8352c' }, [{ slug: 'red_brick', mode: 'detail', albedo: 0.9, relief: 1, scale: 1.1 }]),
    };
    return redMats;
  },
  extra: (ctx, b) => {
    roofTerrace(ctx, b, C('#9aa0a4'), C('#454b50'));
    // A grey band along the first floor's slab and a rusty tin awning over the shops, on the street.
    const yb = ctx.floor + ctx.storeyH;
    const rust = C('#b9673e');
    for (const [a, c, n] of streetEdges(ctx.pts)) {
      const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
      const ry = Math.atan2(-(c[1] - a[1]), c[0] - a[0]);
      const mx = (a[0] + c[0]) / 2;
      const mz = (a[1] + c[1]) / 2;
      box(b.paint, placed(mx + n.x * 0.15, yb, mz + n.z * 0.15, ry), len + 0.2, 0.22, 0.3, C('#8e969b'));
      const out = 1.15;
      const P = (t: number, o: number, yy: number) => new THREE.Vector3(a[0] + (c[0] - a[0]) * t + n.x * o, yy, a[1] + (c[1] - a[1]) * t + n.z * o);
      const drop = 0.35;
      const up = new THREE.Vector3(n.x * drop, out, n.z * drop).normalize();
      face(b.tin, [P(0, 0.3, yb - 0.12), P(1, 0.3, yb - 0.12), P(1, out, yb - 0.12 - drop), P(0, out, yb - 0.12 - drop)], up, rust, (p) => {
        const along = (p.x - a[0]) * (c[0] - a[0]) / len + (p.z - a[1]) * (c[1] - a[1]) / len;
        const across = (p.x - a[0]) * n.x + (p.z - a[1]) * n.z;
        return [along, across];
      });
      // Shop signs: an ATM sign by the gate end, a shop board up on the first floor.
      const gateEnd = Math.hypot(a[0] - GATE_SITE.x, a[1] - GATE_SITE.z) < Math.hypot(c[0] - GATE_SITE.x, c[1] - GATE_SITE.z) ? a : c;
      const other = gateEnd === a ? c : a;
      const t = 0.9 / len;
      const atX = gateEnd[0] + (other[0] - gateEnd[0]) * t;
      const atZ = gateEnd[1] + (other[1] - gateEnd[1]) * t;
      wallSign(ctx.group, signTex(160, 400, '#c8202a', [{ text: 'ATM', font: '800 96px Arial, sans-serif', color: '#ffffff', y: 300 }, { text: '24 HRS', font: '700 34px Arial, sans-serif', color: '#ffe0e0', y: 380 }]), 0.55, 1.35, atX, ctx.floor + 1.45, atZ, n);
      const m2 = 0.62;
      wallSign(ctx.group, signTex(640, 160, '#c8202a', [{ text: 'किराना तथा स्टेशनरी', font: `700 64px ${DEVA}`, color: '#ffffff', y: 62 }, { text: 'GENERAL STORE', font: '700 34px Arial, sans-serif', color: '#ffe0d0', y: 130 }]), 2.4, 0.6, a[0] + (c[0] - a[0]) * m2, yb + 1.0, a[1] + (c[1] - a[1]) * m2, n);
    }
  },
});

// ------------------------------------------------------------------ the blue-grey house outside on the left

/**
 * Two rows: the shop on the street side of the ground floor (a rolled-up shutter over an open shop) and the plaster
 * storeys (blue-grey, a grey brick-tile panel under each white-framed window). Mask: red = brick, green = plaster.
 */
function blueAtlas() {
  const map = atlasCanvas(2);
  const mask = atlasCanvas(2);
  for (let r = 0; r < 2; r += 1) {
    const y0 = map.row(r);
    map.g.fillStyle = '#a3b5c5';
    map.g.fillRect(0, y0, 256, 256);
    mask.g.fillStyle = '#00ff00';
    mask.g.fillRect(0, y0, 256, 256);
    map.g.fillStyle = '#dde3e8';
    map.g.fillRect(0, y0 + 236, 256, 20);
  }
  {
    // The shop: a dark open front under its rolled shutter.
    const y0 = map.row(0);
    map.g.fillStyle = '#8b9196';
    map.g.fillRect(26, y0 + 30, 204, 24);
    const gl = map.g.createLinearGradient(0, y0 + 54, 0, y0 + 236);
    gl.addColorStop(0, '#2a2622');
    gl.addColorStop(1, '#4a4038');
    map.g.fillStyle = gl;
    map.g.fillRect(26, y0 + 54, 204, 182);
    for (let k = 0; k < 3; k += 1) {
      for (let x = 34; x < 222; x += 11) {
        map.g.fillStyle = ['#e8e2d0', '#3c6fc0', '#d8b040', '#c04a3a'][(x + k) % 4];
        map.g.fillRect(x, y0 + 80 + k * 46, 8, 26);
      }
    }
    mask.g.fillStyle = '#000000';
    mask.g.fillRect(26, y0 + 30, 204, 206);
  }
  {
    const y0 = map.row(1);
    // Brick-tile panel under the window, the window over it.
    map.g.fillStyle = '#c3c5c3';
    map.g.fillRect(40, y0 + 168, 176, 66);
    mask.g.fillStyle = '#ff0000';
    mask.g.fillRect(40, y0 + 168, 176, 66);
    map.g.fillStyle = '#f0f0ec';
    map.g.fillRect(58, y0 + 40, 140, 126);
    const gl = map.g.createLinearGradient(64, y0 + 46, 192, y0 + 160);
    gl.addColorStop(0, '#4b5961');
    gl.addColorStop(1, '#232a2f');
    map.g.fillStyle = gl;
    map.g.fillRect(64, y0 + 46, 128, 114);
    map.g.fillStyle = '#f0f0ec';
    map.g.fillRect(126, y0 + 46, 5, 114);
    mask.g.fillStyle = '#000000';
    mask.g.fillRect(58, y0 + 40, 140, 126);
  }
  return { map: canvasTexture(map.c), mask: canvasTexture(mask.c, false) };
}

let blueMats: { facade: THREE.MeshStandardMaterial; plain: THREE.MeshStandardMaterial } | null = null;
export const BLUE_HOUSE: CustomExterior = atlasExterior({
  rows: 2,
  pick: (storey, n, mid) => (storey === 0 && facesStreet(n, mid) ? 0 : 1),
  bay: 2.6,
  ownRoof: true,
  materials: () => {
    if (blueMats) return blueMats;
    const a = blueAtlas();
    blueMats = {
      facade: layeredMaterial('blue-house', { map: a.map }, [
        { slug: 'brick_wall_003', mode: 'detail', weight: 'wtM.r', albedo: 1, relief: 1 },
        { slug: 'plastered_wall_03', mode: 'detail', weight: 'wtM.g', albedo: 0.35, relief: 0.5 },
      ], a.mask),
      plain: layeredMaterial('blue-house-plain', { color: '#a3b5c5' }, [{ slug: 'plastered_wall_03', mode: 'detail', albedo: 0.35, relief: 0.5 }]),
    };
    return blueMats;
  },
  extra: (ctx, b) => {
    roofTerrace(ctx, b, C('#d9dee2'), C('#3d4348'));
    // Balconies on the street at each upper storey: a slab and a railing round it; the shop's board over the ground floor.
    const rail = C('#3d4348');
    for (const [a, c, n] of streetEdges(ctx.pts)) {
      for (let s = 1; s < ctx.storeys; s += 1) {
        const yb = ctx.floor + s * ctx.storeyH;
        const d = 1.0;
        const P = (q: Pt, o: number): Pt => [q[0] + n.x * o, q[1] + n.z * o];
        const along = [c[0] - a[0], c[1] - a[1]];
        const len = Math.hypot(along[0], along[1]);
        const ux = along[0] / len;
        const uz = along[1] / len;
        const a2: Pt = [a[0] + ux * 0.15, a[1] + uz * 0.15];
        const c2: Pt = [c[0] - ux * 0.15, c[1] - uz * 0.15];
        slab(b.paint, ccw([a2, c2, P(c2, d), P(a2, d)]), yb - 0.15, yb, C('#e4e8ea'));
        railing(b.steel, [P(a2, 0.02), P(a2, d - 0.06), P(c2, d - 0.06), P(c2, 0.02)], yb, 1.0, rail, false);
      }
      const mx = (a[0] + c[0]) / 2;
      const mz = (a[1] + c[1]) / 2;
      wallSign(ctx.group, signTex(640, 160, '#f2d23a', [{ text: 'EDU STORE', font: '800 74px Arial, sans-serif', color: '#1d3f8a', y: 66 }, { text: 'Stationery · Photocopy · Books', font: '600 30px Arial, sans-serif', color: '#7a1f1f', y: 128 }]), Math.min(2.6, Math.hypot(c[0] - a[0], c[1] - a[1]) - 0.6), 0.62, mx, ctx.floor + ctx.storeyH - 0.4, mz, n);
    }
  },
});
