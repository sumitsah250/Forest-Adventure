// The WRC Ground's stand as the tour video shows it from the field (6:48-7:34): the pavilion at the top of the stone
// terraces in the middle of the Parapet, cream under a thick red roof slab, its front open between cream piers over
// a balustrade and a maroon dado; below it, at the front of its landing, the white board with "PASCHIMANCHAL CAMPUS
// STADIUM" between two maroon wing walls; and the cream-and-maroon section markers standing on the upper terraces
// either side of it.
//
// The pavilion is the small mapped footprint on the stand (buildingOverrides.ts BUILDINGS_AT 'stand-pavilion': one
// tall storey, as the drone survey measured it, 4.3 m over the top terrace). The terraces, the landing and the
// stand's frame are ground.ts's and world.ts's (standTiers): nothing here moves them; the board and the markers
// stand on them clear of the race's crowd seats (raceTrack.ts STANDS) and of the landing's ends.

import * as THREE from 'three';
import { GeoBuilder } from '../render/geoBuilder.ts';
import type { CustomExterior, ExteriorCtx } from './customExteriors.ts';
import { atlasCanvas, box, canvasTexture, grow, layeredMaterial, mesh, placed, slab } from './exteriorKit.ts';
import type { ShellBuilders } from './interior.ts';

const PAINT = {
  cream: '#e2d6a8',
  maroon: '#8e2a27',
  red: '#b2372d',
  white: '#f1efe8',
  dark: '#2f302d',
  soffit: '#cbbf95',
};
const C = (s: string) => new THREE.Color(s);

/** One bay of the pavilion's walls (one storey): cream piers and lintel, the loggia's dark opening, the balustrade, the maroon dado. */
function pavilionAtlas(see: boolean): THREE.CanvasTexture {
  const a = atlasCanvas(1);
  const g = a.g;
  g.fillStyle = PAINT.cream;
  g.fillRect(0, 0, 256, 256);
  // The opening (interior.ts's window rectangle: cut out where there is one, dark where the wall is solid).
  if (see) g.clearRect(52, 54, 152, 118);
  else {
    g.fillStyle = '#3b3a35';
    g.fillRect(52, 54, 152, 118);
  }
  // The balustrade along the foot of the opening, and the maroon dado under it.
  g.fillStyle = PAINT.cream;
  g.fillRect(40, 172, 176, 10);
  g.fillStyle = '#4a4740';
  for (let x = 48; x < 210; x += 16) g.fillRect(x, 184, 8, 26);
  g.fillStyle = PAINT.cream;
  g.fillRect(40, 210, 176, 8);
  g.fillStyle = PAINT.maroon;
  g.fillRect(0, 218, 256, 38);
  g.fillStyle = 'rgba(0,0,0,0.18)';
  g.fillRect(0, 218, 256, 3);
  // The shadow under the roof slab.
  g.fillStyle = 'rgba(70,60,40,0.3)';
  g.fillRect(0, 0, 256, 12);
  return canvasTexture(a.c);
}

/** The stadium board: white with an arched top on maroon, the campus's name round the arch, STADIUM under it. */
function boardTexture(): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 1024;
  c.height = 384;
  const g = c.getContext('2d')!;
  g.fillStyle = PAINT.maroon;
  g.fillRect(0, 0, c.width, c.height);
  g.fillStyle = PAINT.white;
  g.beginPath();
  g.moveTo(24, c.height);
  g.lineTo(24, 170);
  g.quadraticCurveTo(c.width / 2, -40, c.width - 24, 170);
  g.lineTo(c.width - 24, c.height);
  g.closePath();
  g.fill();
  g.fillStyle = '#2a3f7a';
  g.font = '700 52px "Segoe UI", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  // The name along the arch, letter by letter.
  const text = 'PASCHIMANCHAL CAMPUS';
  const R = 520;
  const cx = c.width / 2;
  const cy = 120 + R;
  const span = 0.86;
  for (let i = 0; i < text.length; i += 1) {
    const t = -span / 2 + (span * (i + 0.5)) / text.length;
    g.save();
    g.translate(cx + Math.sin(t) * (R - 30), cy - Math.cos(t) * (R - 30));
    g.rotate(t);
    g.fillText(text[i], 0, 0);
    g.restore();
  }
  g.fillStyle = '#20232a';
  g.font = '800 92px "Segoe UI", Arial, sans-serif';
  g.fillText('STADIUM', c.width / 2, 268);
  // The campus emblem beside it.
  g.strokeStyle = '#2a3f7a';
  g.lineWidth = 8;
  for (const x of [190, c.width - 190]) {
    g.beginPath();
    g.arc(x, 268, 34, 0, Math.PI * 2);
    g.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

/** A section marker's face: cream with a maroon end and a few lines of dark lettering. */
function markerTexture(letter: string): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 128;
  const g = c.getContext('2d')!;
  g.fillStyle = PAINT.cream;
  g.fillRect(0, 0, 256, 128);
  g.fillStyle = PAINT.maroon;
  g.fillRect(0, 0, 58, 128);
  g.fillStyle = '#f0e6c4';
  g.font = '800 64px "Segoe UI", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(letter, 29, 66);
  g.fillStyle = '#3a3630';
  for (let k = 0; k < 4; k += 1) g.fillRect(76, 22 + k * 24, 150 - (k % 2) * 40, 10);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

type Mats = Record<'see' | 'facade' | 'paint', THREE.MeshStandardMaterial>;
let MATS: Mats | null = null;
function mats(): Mats {
  const grain = [{ slug: 'painted_concrete' as const, mode: 'detail' as const, albedo: 0.4, relief: 0.4 }];
  MATS ??= {
    see: layeredMaterial('pavilion-wall-see', { map: pavilionAtlas(true), alphaTest: 0.5 }, grain),
    facade: layeredMaterial('pavilion-wall', { map: pavilionAtlas(false) }, grain),
    paint: layeredMaterial('pavilion-paint', { roughness: 0.9 }, [
      ...grain,
      { slug: 'worn_cracked_plaster', mode: 'detail', albedo: 0.5, relief: 0.5, weight: 'smoothstep( 0.6, 0.85, wtNoise( vWtPos.xz * 0.4 + vWtPos.y * 0.5 ) )' },
    ]),
  };
  return MATS;
}

let SHELL: { see: GeoBuilder; facade: GeoBuilder; plain: GeoBuilder } | null = null;

function build(ctx: ExteriorCtx): void {
  const shell = SHELL;
  SHELL = null;
  const m = mats();
  const paint = new GeoBuilder();
  const { pts, top, floor, ground, physics } = ctx;
  // The roof: a thick red slab overhanging every wall, cream underneath.
  const y0 = top - 0.05;
  const y1 = top + 0.45;
  slab(paint, grow(pts, 0.55), y0, y1, C(PAINT.red), C(PAINT.soffit));
  const c = pts.reduce((s, p) => [s[0] + p[0] / pts.length, s[1] + p[1] / pts.length], [0, 0]);
  const hull: number[] = [];
  for (const p of grow(pts, 0.55)) hull.push(p[0] - c[0], 0, p[1] - c[1], p[0] - c[0], y1 - y0, p[1] - c[1]);
  physics.tag(physics.addConvex(new Float32Array(hull), c[0], y0, c[1]), 'rock');
  // The plain wall pieces (short ones, over doors) in cream.
  if (shell) {
    const cream = C(PAINT.cream);
    for (let i = 0; i < shell.plain.col.length; i += 3) {
      shell.plain.col[i] *= cream.r;
      shell.plain.col[i + 1] *= cream.g;
      shell.plain.col[i + 2] *= cream.b;
    }
    paint.append(shell.plain);
  }

  // In front, on the stand: the board and its wing walls, and the section markers.
  const pod = ground.podiums.find((p) => p.b === ctx.b);
  const t = pod?.t ?? ground.tiers[0];
  if (t) {
    const ry = Math.atan2(-t.uz, t.ux);
    const W = (u: number, v: number): [number, number] => [t.ox + t.ux * u + t.vx * v, t.oz + t.uz * u + t.vz * v];
    const pu = (c[0] - t.ox) * t.ux + (c[1] - t.oz) * t.uz;
    const dv = t.depth / t.count;
    const tierTop = (v: number) => t.lower + (Math.max(0, Math.min(t.count - 1, Math.floor(v / dv))) + 1) * t.rise;
    if (pod) {
      // The board at the front of the pavilion's landing, standing on the terrace below it, up to the landing's level
      // and a little over; the maroon wing walls either side, capped in cream.
      const vb = pod.front - 1.9 - 0.35;
      const base = tierTop(vb) - 0.05;
      const boardTop = floor + 0.55;
      if (boardTop - base > 0.8) {
        const [bx, bz] = W(pu, vb);
        const H = boardTop - base;
        box(paint, placed(bx, base + H / 2, bz, ry), 4.3, H, 0.24, C(PAINT.maroon));
        physics.tag(physics.addBox({ x: bx, y: base + H / 2, z: bz, hx: 2.15, hy: H / 2, hz: 0.12, rotY: ry }), 'rock');
        const face = new THREE.Mesh(new THREE.PlaneGeometry(4.2, Math.min(H - 0.04, 4.2 * (384 / 1024))), new THREE.MeshStandardMaterial({ map: boardTexture(), roughness: 0.7 }));
        const [fx, fz] = W(pu, vb - 0.125);
        face.position.set(fx, base + H - Math.min(H - 0.04, 4.2 * (384 / 1024)) / 2 - 0.02, fz);
        // Facing the field (-v).
        face.rotation.y = Math.atan2(-t.vx, -t.vz);
        face.receiveShadow = true;
        face.name = 'stadium-board';
        ctx.group.add(face);
        for (const side of [-1, 1]) {
          const [wx, wz] = W(pu + side * 2.95, vb + 0.15);
          const wh = H - 0.35;
          box(paint, placed(wx, base + wh / 2, wz, ry), 1.6, wh, 0.5, C(PAINT.maroon));
          box(paint, placed(wx, base + wh + 0.05, wz, ry), 1.7, 0.1, 0.6, C(PAINT.cream));
          physics.tag(physics.addBox({ x: wx, y: base + wh / 2, z: wz, hx: 0.8, hy: wh / 2, hz: 0.25, rotY: ry }), 'rock');
        }
      }
    }
    // Section markers on the third terrace from the top, either side of the pavilion (clear of the race crowd's
    // seats, which are further east along the stand).
    const k = Math.max(0, t.count - 3);
    const vm = (k + 0.5) * dv;
    const y = t.lower + (k + 1) * t.rise;
    const letters = ['A', 'B', 'C', 'D'];
    [-22, -12, 12, 20].forEach((du, i) => {
      const u = pu + du;
      if (Math.abs(u) > t.halfLen - 3) return;
      const [x, z] = W(u, vm);
      box(paint, placed(x, y + 0.5, z, ry), 2.3, 1.0, 0.36, C(PAINT.cream));
      box(paint, placed(x, y + 1.03, z, ry), 2.4, 0.06, 0.42, C('#b9b29a'));
      physics.tag(physics.addBox({ x, y: y + 0.5, z, hx: 1.15, hy: 0.5, hz: 0.18, rotY: ry }), 'rock');
      const plate = new THREE.Mesh(new THREE.PlaneGeometry(2.2, 0.95), new THREE.MeshStandardMaterial({ map: markerTexture(letters[i]), roughness: 0.8 }));
      const [px, pz] = W(u, vm - 0.185);
      plate.position.set(px, y + 0.5, pz);
      plate.rotation.y = Math.atan2(-t.vx, -t.vz);
      plate.name = 'stand-marker';
      ctx.group.add(plate);
    });
  }
  if (shell) {
    mesh(ctx.group, shell.see, m.see, 'pavilion-walls');
    mesh(ctx.group, shell.facade, m.facade, 'pavilion-walls-solid');
  }
  mesh(ctx.group, paint, m.paint, 'pavilion-paint');
}

export const STAND_PAVILION: CustomExterior = {
  ownRoof: true,
  // The paint is in the bay atlas: the walls' vertex colour stays white.
  wall: '#ffffff',
  walls(B: ShellBuilders): ShellBuilders {
    SHELL = { see: new GeoBuilder(), facade: new GeoBuilder(), plain: new GeoBuilder() };
    return { ...B, see: SHELL.see, facade: SHELL.facade, plain: SHELL.plain };
  },
  build,
};
