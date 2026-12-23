// The Girls Hostel on the east ring road (IOE Pashchimanchal Campus, Pokhara), as filmed on the campus tour
// (9:14-9:34): three storeys over a half-basement, ochre-yellow plaster with wide piers of bare red brick between the
// windows on its long sides, white-framed windows behind white grilles, and on its ends bands of red brick at every
// floor with small louvred windows. A stair tower rises a storey over the roof at the north end, banded the same, a
// solar panel's frame on top. White downpipes run down the long sides; world.ts's low gable roof stays.
//
// world.ts builds the walls (interior.ts the rooms) and sends their outside faces here, laid on a two-row atlas.

import * as THREE from 'three';
import { GeoBuilder } from '../render/geoBuilder.ts';
import { TILE_M, loadSurface } from '../render/textureLibrary.ts';
import { surfaceOf, worldTex, type WorldLayer } from '../render/worldTex.ts';
import type { CustomExterior, ExteriorCtx } from './customExteriors.ts';
import { AtlasWalls, box, mesh, outward, placed } from './exteriorKit.ts';
import type { Pt } from './geo.ts';
import type { ShellBuilders } from './interior.ts';

const V3 = THREE.Vector3;

const PAINT = {
  ochre: '#c49c5c',
  brick: '#ffffff',
  frame: '#eeeeea',
  grille: '#f2f2ee',
  louvre: '#6f6a5c',
  pipe: '#ecece8',
  plinth: '#b8925a',
  vent: '#2e2b25',
  panel: '#2a3036',
  steel: '#555852',
};
const C = Object.fromEntries(Object.entries(PAINT).map(([k, v]) => [k, new THREE.Color(v)])) as Record<keyof typeof PAINT, THREE.Color>;

const PX = 256;
const O = { x0: 52, x1: 204, y0: 54, y1: 172 };
const ROWS = 2;
const LONG = 0;
const END = 1;

/** The long sides (east and west, the building runs north-south) or the ends. */
const rowFor = (n: THREE.Vector3) => (Math.abs(n.x) > Math.abs(n.z) ? LONG : END);

interface Painter { g: CanvasRenderingContext2D; top: number; mask: boolean; see: boolean; y: (h: number) => number }

function fill(p: Painter, x: number, y0: number, w: number, y1: number, col: string, mask = '#000000'): void {
  p.g.fillStyle = p.mask ? mask : col;
  p.g.fillRect(x, y0, w, y1 - y0);
}

function paintRow(p: Painter, row: number): void {
  const { g, top, y } = p;
  const B = top + PX;
  if (row === LONG) {
    fill(p, 0, top, PX, B, PAINT.ochre);
    fill(p, 0, top, 40, B, PAINT.brick, '#00ff00');
    fill(p, PX - 40, top, 40, B, PAINT.brick, '#00ff00');
    // The window: white frame, panes (open on `see`), white grilles over them.
    fill(p, O.x0 - 8, top + O.y0 - 8, O.x1 - O.x0 + 16, top + O.y1 + 8, PAINT.frame);
    fill(p, O.x0 - 12, top + O.y1 + 8, O.x1 - O.x0 + 24, top + O.y1 + 14, '#c9c2ac');
    if (p.mask) return;
    const nx = 3;
    const pw = (O.x1 - O.x0 - 4 * (nx - 1)) / nx;
    for (let i = 0; i < nx; i += 1) {
      const x = Math.round(O.x0 + i * (pw + 4));
      if (p.see) g.clearRect(x, top + O.y0, Math.round(pw), O.y1 - O.y0);
      else {
        g.fillStyle = '#56606a';
        g.fillRect(x, top + O.y0, Math.round(pw), O.y1 - O.y0);
      }
    }
    // A square grille of white bars over the panes.
    g.fillStyle = PAINT.grille;
    for (let x = O.x0 + 9; x < O.x1 - 4; x += 13) g.fillRect(x, top + O.y0, 2, O.y1 - O.y0);
    for (let y = O.y0 + 9; y < O.y1 - 4; y += 13) g.fillRect(O.x0, top + y, O.x1 - O.x0, 2);
    g.fillStyle = PAINT.frame;
    g.fillRect(O.x0, top + Math.round((O.y0 + O.y1) / 2) - 2, O.x1 - O.x0, 4);
  } else {
    // Ends: a band of brick along each floor, ochre over it with a small louvred window (the opening covered).
    fill(p, 0, top, PX, B, PAINT.ochre);
    fill(p, 0, y(0.85), PX, B, PAINT.brick, '#00ff00');
    fill(p, 96, top + 70, 64, top + 120, PAINT.frame);
    if (p.mask) return;
    g.fillStyle = PAINT.louvre;
    g.fillRect(100, top + 74, 56, 42);
    g.fillStyle = 'rgba(255,255,255,0.35)';
    for (let k = top + 77; k < top + 114; k += 6) g.fillRect(100, k, 56, 2);
  }
}

function atlas(H: number, see: boolean, mask: boolean): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = PX;
  c.height = PX * ROWS;
  const g = c.getContext('2d')!;
  for (let r = 0; r < ROWS; r += 1) {
    const top = (ROWS - 1 - r) * PX;
    paintRow({ g, top, mask, see, y: (h: number) => top + Math.round(PX * (1 - h / H)) }, r);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = mask ? THREE.NoColorSpace : THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** The brick: red_brick as it is, a little deeper and browner than the scan (the hostel's piers). */
const BRICK_TINT = new THREE.Color().setRGB(0.62, 0.42, 0.38, THREE.LinearSRGBColorSpace);

let SHELL: { see: AtlasWalls; facade: AtlasWalls; plinth: GeoBuilder } | null = null;

function build(ctx: ExteriorCtx): void {
  const shell = SHELL ?? { see: new AtlasWalls(ROWS, (_k, n) => rowFor(n)), facade: new AtlasWalls(ROWS, (_k, n) => rowFor(n)), plinth: new GeoBuilder() };
  SHELL = null;
  const H = ctx.built?.openings.storeyH ?? ctx.storeyH;
  const mask = atlas(H, false, true);
  const see = new THREE.MeshStandardMaterial({ map: atlas(H, true, false), vertexColors: true, roughness: 1, alphaTest: 0.5 });
  const facade = new THREE.MeshStandardMaterial({ map: atlas(H, false, false), vertexColors: true, roughness: 1 });
  const paint = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.85 });
  const brickM = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  void Promise.all([loadSurface('red_brick'), loadSurface('painted_concrete')]).then(([br, pc]) => {
    const brick: WorldLayer = { surface: surfaceOf(br), scale: TILE_M.red_brick, mode: 'replace', tint: BRICK_TINT, relief: 0.5 };
    const grain: WorldLayer = { surface: surfaceOf(pc), scale: TILE_M.painted_concrete, mode: 'detail', albedo: 0.2, relief: 0.3 };
    const layers = [{ ...brick, weight: 'wtM.g' }, { ...grain, weight: 'clamp( 1.0 - wtM.g, 0.0, 1.0 )' }];
    worldTex(see, { key: 'ghostel-see', normals: true, maskTex: mask, layers });
    worldTex(facade, { key: 'ghostel-facade', normals: true, maskTex: mask, layers });
    worldTex(paint, { key: 'ghostel-paint', normals: true, layers: [grain] });
    worldTex(brickM, { key: 'ghostel-brick', normals: true, layers: [brick] });
  });
  // The plinth (the half-basement's wall) ochre like the walls, small dark vents along the long sides.
  const P = shell.plinth;
  const grey = new THREE.Color('#8c877c');
  for (let i = 0; i < P.col.length; i += 3) {
    const ao = Math.min(1.2, P.col[i] / grey.r);
    P.col[i] = C.plinth.r * ao;
    P.col[i + 1] = C.plinth.g * ao;
    P.col[i + 2] = C.plinth.b * ao;
  }
  const brick = new GeoBuilder();
  const { pts, floor: F, top: T } = ctx;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    if (len < 18) continue;
    const [nx, nz] = outward(pts, i);
    const ux = (b[0] - a[0]) / len;
    const uz = (b[1] - a[1]) / len;
    const ry = Math.atan2(-uz, ux);
    const at = (s: number, t: number): Pt => [a[0] + ux * s + nx * t, a[1] + uz * s + nz * t];
    const bays = Math.max(1, Math.round(len / ctx.bay));
    for (let k = 0; k < bays; k += 1) {
      const [x, z] = at(((k + 0.5) * len) / bays, 0.07);
      box(P, placed(x, F - 0.35, z, ry), 0.7, 0.22, 0.04, C.vent);
    }
    // Downpipes: white, from the eaves to the ground, at the ends and the middle of the side.
    for (const f of [0.02, 0.5, 0.98]) {
      const [x, z] = at(len * f, 0.12);
      const gy = ctx.ground.heightAt(x, z);
      const pipe = new THREE.CylinderGeometry(0.055, 0.055, T - gy + 0.1, 8);
      pipe.translate(x, (T + gy) / 2, z);
      addGeo(P, pipe, C.pipe);
    }
  }
  tower(ctx, P, brick);
  mesh(ctx.group, shell.see, see, 'girls-hostel-walls');
  mesh(ctx.group, shell.facade, facade, 'girls-hostel-walls-solid');
  mesh(ctx.group, P, paint, 'girls-hostel-paint');
  mesh(ctx.group, brick, brickM, 'girls-hostel-brick');
}

/**
 * The stair tower at the north end: a storey over the wall tops (through world.ts's low roof), ochre with a band of
 * brick at its foot, a small window, a flat slab, and a solar panel's frame on it.
 */
function tower(ctx: ExteriorCtx, P: GeoBuilder, brick: GeoBuilder): void {
  const { pts, top: T } = ctx;
  // The north end: the edge whose outward normal points most to -z.
  let best = 0;
  let bestN = 0;
  for (let i = 0; i < pts.length; i += 1) {
    const n = outward(pts, i);
    if (-n[1] > bestN) {
      bestN = -n[1];
      best = i;
    }
  }
  const a = pts[best];
  const b = pts[(best + 1) % pts.length];
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const [nx, nz] = outward(pts, best);
  const ux = (b[0] - a[0]) / len;
  const uz = (b[1] - a[1]) / len;
  const ry = Math.atan2(-uz, ux);
  const W = Math.min(6.5, len * 0.5);
  const D = 4.6;
  const sm = len * 0.35;
  const cx = a[0] + ux * sm - nx * (D / 2 - 0.05);
  const cz = a[1] + uz * sm - nz * (D / 2 - 0.05);
  const y0 = T - 0.4;
  const y1 = T + 3.3;
  box(P, placed(cx, (y0 + y1) / 2 + 0.5, cz, ry), W, y1 - y0 - 0.9, D, C.ochre);
  box(brick, placed(cx, y0 + 0.45, cz, ry), W + 0.02, 0.9, D + 0.02, new THREE.Color(1, 1, 1));
  // A small window on its north face and its slab.
  box(P, placed(cx + nx * (D / 2 + 0.01), T + 1.9, cz + nz * (D / 2 + 0.01), ry), 1.3, 0.9, 0.04, C.frame);
  box(P, placed(cx + nx * (D / 2 + 0.03), T + 1.9, cz + nz * (D / 2 + 0.03), ry), 1.15, 0.75, 0.04, C.panel);
  box(P, placed(cx, y1 + 0.1, cz, ry), W + 0.5, 0.2, D + 0.5, new THREE.Color('#9a3f35'));
  ctx.physics.tag(ctx.physics.addBox({ x: cx, y: (y0 + y1) / 2, z: cz, hx: W / 2, hy: (y1 - y0) / 2, hz: D / 2, rotY: ry }), 'rock');
  // The solar panel on a steel frame, tilted south.
  const pc = new V3(cx, y1 + 1.2, cz);
  const m = new THREE.Matrix4().compose(pc, new THREE.Quaternion().setFromEuler(new THREE.Euler(0.45, ry, 0, 'YXZ')), new V3(1, 1, 1));
  box(P, m, W * 0.8, 0.06, 2.4, C.panel);
  for (const sx of [-1, 1]) {
    box(P, placed(cx + ux * sx * W * 0.35, y1 + 0.7, cz + uz * sx * W * 0.35, ry), 0.06, 1.0, 0.06, C.steel);
  }
}

/** A three.js geometry into a builder in one colour. */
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

export const GIRLS_HOSTEL: CustomExterior = {
  // The paint is in the atlas; the walls' vertex colour stays white.
  wall: '#ffffff',
  walls(B: ShellBuilders): ShellBuilders {
    SHELL = { see: new AtlasWalls(ROWS, (_k, n) => rowFor(n)), facade: new AtlasWalls(ROWS, (_k, n) => rowFor(n)), plinth: new GeoBuilder() };
    return { ...B, see: SHELL.see, facade: SHELL.facade, plain: SHELL.plinth };
  },
  build,
};
