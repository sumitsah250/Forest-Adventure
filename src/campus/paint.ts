// Paints the campus plan onto canvases: the ground colour texture, a surface-class grid
// (footsteps, tree placement) and the clean top-down map used by the minimap.

import { DATA, WORLD_HALF, badmintonCourts, orientedRect, pointInPoly, segDist, type AreaData, type LineData, type Pt } from './geo.ts';
import { CLS } from './ground.ts';
import { SURF, type ScanGround } from './scanGround.ts';

type Style = 'ground' | 'map' | 'class';

const H = WORLD_HALF;

const GROUND: Record<string, string> = {
  outside: '#7b7a52', campus: '#6c8743', grass: '#688a3d', park: '#5c8638', ground: '#978462', orchard: '#5b7838', scrub: '#58703a',
  parking: '#8f8c84', water: '#3d5a66', plaza: '#a7a092', residential: '#86805f', basketball: '#9b9a93', tennis: '#4f6f6c', volleyball: '#9b8360',
  // The WRC ground is hard-packed earth, not turf.
  soccer: '#9a8662', table_tennis: '#9b9a93', badminton: '#4d6b5c', pitch: '#7a8a55',
  // Roads: overridden by the asphalt texture's own average colour on the ground (paintPlan's roadTone, world.ts).
  // (Footways: the grey stone flags' average, stone_tiles_02, seen past the texture's fade.)
  road: '#706f6a', roadEdge: '#76746c', residentialRoad: '#76746e', service: '#73726c', footway: '#66645c', footEdge: '#4a4842', path: '#8b7150', steps: '#9d978c', trail: '#8a7255',
  track: '#86735a', drain: '#4c524c', apron: '#a39e92', footprint: '#77746d',
};

const MAP: Record<string, string> = {
  outside: '#d9d4c4', campus: '#c9dcae', grass: '#b8d69a', park: '#a5cf86', ground: '#b9cf8e', orchard: '#a9c98f', scrub: '#a9c38f',
  parking: '#cfcac0', water: '#9cc3d4', plaza: '#e3dccd', residential: '#dcd5c3', basketball: '#d9c39e', tennis: '#9fc0b8', volleyball: '#dcc5a0',
  soccer: '#9fcf7a', table_tennis: '#d9c39e', badminton: '#a9c6b3', pitch: '#b0cf8e',
  road: '#ffffff', roadEdge: '#b8b2a2', residentialRoad: '#fbf8ef', service: '#fbf8ef', footway: '#f1e7d2', footEdge: '#d6ccb8', path: '#d8c19a', steps: '#e6dccb',
  track: '#d8c19a', drain: '#9cc3d4', apron: '#e8e2d4', footprint: '#b4ab98',
};

const CLS_OF: Record<string, number> = {
  outside: CLS.soil, campus: CLS.grass, grass: CLS.grass, park: CLS.grass, ground: CLS.grass, orchard: CLS.grass, scrub: CLS.grass,
  parking: CLS.paved, water: CLS.water, plaza: CLS.paved, residential: CLS.soil, basketball: CLS.pitch, tennis: CLS.pitch, volleyball: CLS.pitch,
  soccer: CLS.pitch, table_tennis: CLS.pitch, badminton: CLS.pitch, pitch: CLS.pitch,
  road: CLS.road, roadEdge: CLS.road, residentialRoad: CLS.road, service: CLS.road, footway: CLS.paved, footEdge: CLS.paved, path: CLS.path, steps: CLS.path,
  track: CLS.path, drain: CLS.soil, apron: CLS.paved, footprint: CLS.building,
};

function fill(style: Style, key: string): string {
  if (style === 'class') {
    const c = CLS_OF[key] ?? CLS.soil;
    return `rgb(${c * 30},0,0)`;
  }
  return (style === 'map' ? MAP : GROUND)[key] ?? '#888';
}

function areaKey(a: AreaData): string {
  if (a.kind === 'pitch') {
    const s = (a.sport ?? '').split(';')[0];
    return s in GROUND ? s : 'pitch';
  }
  return a.kind;
}

const AREA_ORDER: AreaData['kind'][] = ['residential', 'grass', 'scrub', 'orchard', 'park', 'ground', 'plaza', 'parking', 'water', 'pitch'];

/** Paved width of a walking path (m): never narrower than two people side by side. */
function walkWidth(l: LineData): number {
  return Math.max(1.8, l.w);
}

/** Width of an earth path between the buildings (m): the trodden strip the tour video shows. */
const TRAIL_W = 1.0;

/** Nearest point on a mapped line of `kinds` to (x, z), at least `min` metres away. */
function nearestOn(x: number, z: number, kinds: RegExp, min = 0): { d: number; px: number; pz: number } | null {
  let best: { d: number; px: number; pz: number } | null = null;
  for (const l of DATA.lines) {
    if (l.area || l.pts.length < 2 || !kinds.test(l.kind)) continue;
    for (let i = 0; i < l.pts.length - 1; i += 1) {
      const r = segDist(x, z, l.pts[i], l.pts[i + 1]);
      if (r.d >= min && (!best || r.d < best.d)) best = r;
    }
  }
  return best;
}

/**
 * Paved ways the map lacks, around the Saraswati temple: (1) the approach, from the temple to the
 * nearest path or road (world.ts turns the temple's door to face it), (2) a paved circumambulation
 * walk around the temple (the pradakshina path every Nepali temple has), and (3) a link from that
 * walk to the nearest footpath beyond it, so the temple is reached on paving from the campus paths.
 */
export function approaches(): LineData[] {
  const out: LineData[] = [];
  const paved = (pts: Pt[], w: number): LineData => ({ kind: 'footway', w, pts, surface: 'paving_stones' });
  for (const b of DATA.buildings) {
    if (b.kind !== 'temple') continue;
    const r = orientedRect(b.pts);
    const door = nearestOn(r.cx, r.cz, /^(footway|path|pedestrian|steps|service|residential|unclassified|tertiary|secondary|primary)$/);
    if (!door || door.d > 60) continue;
    out.push(paved([[r.cx, r.cz], [door.px, door.pz]], 2.2));
    // The walk around: 1.3 m out from the footprint, 2.4 m wide.
    const ca = Math.cos(r.angle), sa = Math.sin(r.angle);
    const at = (u: number, v: number): Pt => [r.cx + u * ca - v * sa, r.cz + u * sa + v * ca];
    const L = r.hl + 1.3, W = r.hw + 1.3;
    const ring = [at(L, W), at(-L, W), at(-L, -W), at(L, -W), at(L, W)];
    out.push(paved(ring, 2.4));
    // The link: from the nearest point of the walk to the nearest footpath clear of the temple.
    const walk = nearestOn(r.cx, r.cz, /^(footway|path|pedestrian|steps)$/, Math.hypot(L, W) + 1);
    if (walk && walk.d < 60) {
      let from = ring[0];
      let fd = Infinity;
      for (let i = 0; i < 4; i += 1) {
        const s = segDist(walk.px, walk.pz, ring[i], ring[i + 1]);
        if (s.d < fd) {
          fd = s.d;
          from = [s.px, s.pz];
        }
      }
      out.push(paved([from, [walk.px, walk.pz]], 2.2));
    }
  }
  return out;
}

/** Roads with a pavement beside them: the campus roads and paved service roads. */
const ROADS = /^(primary|secondary|tertiary|trunk|residential|unclassified|living_street|service)$/;
const pavementCache = new WeakMap<LineData, boolean>();

/**
 * A footpath that runs along a road (a pavement), not one between buildings or across the lawns: most of its
 * length (60%) within a few metres of a paved road's edge and running the same way. Pavements stay paved, flat on
 * the ground with a low stone edge (world.ts kerbs); the other paths are trodden earth.
 */
export function isPavement(l: LineData): boolean {
  let v = pavementCache.get(l);
  if (v !== undefined) return v;
  v = false;
  if (/^(footway|pedestrian|path|cycleway)$/.test(l.kind) && !l.area && l.pts.length >= 2) {
    const roads = DATA.lines.filter((r) => ROADS.test(r.kind) && !r.area && r.pts.length >= 2 && r.surface !== 'unpaved' && r.surface !== 'gravel' && r.surface !== 'dirt');
    let near = 0;
    let total = 0;
    for (let i = 0; i + 1 < l.pts.length; i += 1) {
      const [ax, az] = l.pts[i];
      const [bx, bz] = l.pts[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.2) continue;
      const dx = (bx - ax) / len, dz = (bz - az) / len;
      const n = Math.max(1, Math.round(len / 2));
      for (let s = 0; s < n; s += 1) {
        const x = ax + dx * len * ((s + 0.5) / n), z = az + dz * len * ((s + 0.5) / n);
        total += 1;
        const hit = roads.some((r) => {
          for (let j = 0; j + 1 < r.pts.length; j += 1) {
            const q = segDist(x, z, r.pts[j], r.pts[j + 1]);
            if (q.d > r.w / 2 + walkWidth(l) / 2 + 3) continue;
            const rx = r.pts[j + 1][0] - r.pts[j][0], rz = r.pts[j + 1][1] - r.pts[j][1];
            const rl = Math.hypot(rx, rz) || 1;
            if (Math.abs((rx * dx + rz * dz) / rl) > 0.85) return true;
          }
          return false;
        });
        if (hit) near += 1;
      }
    }
    v = total > 0 && near / total >= 0.6;
  }
  pavementCache.set(l, v);
  return v;
}

function lineStyle(l: LineData): { key: string; edge?: string; w: number } | null {
  switch (l.kind) {
    case 'primary': case 'secondary': case 'tertiary': case 'trunk':
      return { key: 'road', edge: 'roadEdge', w: l.w };
    case 'residential': case 'unclassified': case 'living_street':
      return { key: 'residentialRoad', edge: 'roadEdge', w: l.w };
    case 'service': return { key: l.surface === 'unpaved' || l.surface === 'gravel' ? 'track' : 'service', w: l.w };
    // Pavements along the roads are paved; every other walking path is trodden earth (the approaches the game
    // adds to the temple are paving stones). The earth paths are narrow, as the tour video shows them: a strip
    // of packed soil a metre wide worn through the grass.
    case 'footway': case 'pedestrian': case 'cycleway': case 'path':
      return isPavement(l) || (l.surface === 'paving_stones' && !DATA.lines.includes(l)) ? { key: 'footway', edge: 'footEdge', w: walkWidth(l) } : { key: 'path', w: TRAIL_W };
    case 'steps': return { key: 'steps', w: l.w };
    case 'track': return { key: 'track', w: l.w };
    case 'drain': return { key: 'drain', w: l.w };
    default: return null;
  }
}

/** A mapped road painted as asphalt (the roads and paved service roads: roadSurface.ts marks and wears these). */
export function isAsphalt(l: LineData): boolean {
  const k = lineStyle(l)?.key;
  return !l.area && (k === 'road' || k === 'residentialRoad' || k === 'service');
}

/**
 * The campus's relaid asphalt, as the tour video shows it: dark and smooth, solid yellow lines along both edges and
 * no centre line. The road in from the main gate, the loop round the IOE fountain and its link west, and the east
 * ring road from the fountain round past the Girls Hostel to its car park (the junction at x 217, z 57). Each is
 * known by two of its vertices (`zMax`: only the stretch north of that). Every other road inside the campus wall is
 * the old asphalt: greyer, worn and patched, with no markings at all.
 */
const NEW_ROADS: { a: Pt; b: Pt; zMax?: number }[] = [
  { a: [172.6, -257.3], b: [94.8, -189.4] },
  { a: [81, -177.5], b: [96.3, -179.5] },
  { a: [81, -177.5], b: [64.7, -161.3] },
  { a: [228.4, -91.9], b: [94.8, -172.6] },
  { a: [253.4, -114.2], b: [217.3, 56.9], zMax: 57.5 },
];
const newRoadCache = new WeakMap<LineData, { zMax: number } | null>();

function newRoad(l: LineData): { zMax: number } | null {
  let v = newRoadCache.get(l);
  if (v !== undefined) return v;
  const has = (p: Pt) => l.pts.some((q) => Math.hypot(q[0] - p[0], q[1] - p[1]) < 1.5);
  const r = isAsphalt(l) ? NEW_ROADS.find((n) => has(n.a) && has(n.b)) : undefined;
  v = r ? { zMax: r.zMax ?? Infinity } : null;
  newRoadCache.set(l, v);
  return v;
}

/** Relaid campus asphalt at (x, z) of road `l` (a point on or beside it): yellow edge lines, dark and smooth. */
export function newAsphaltAt(l: LineData, x: number, z: number): boolean {
  void x;
  const n = newRoad(l);
  return !!n && z < n.zMax;
}

/** Old campus asphalt at (x, z) of road `l`: inside the campus wall and not relaid (no markings, worn grey). */
export function oldAsphaltAt(l: LineData, x: number, z: number): boolean {
  return isAsphalt(l) && !newAsphaltAt(l, x, z) && pointInPoly(x, z, DATA.boundary);
}

/** The stretches of an asphalt road that are old campus asphalt (split where it changes), as polylines. */
export function oldAsphaltRuns(l: LineData): Pt[][] {
  if (!isAsphalt(l) || l.area) return [];
  const out: Pt[][] = [];
  let run: Pt[] = [];
  for (let i = 0; i + 1 < l.pts.length; i += 1) {
    const a = l.pts[i], b = l.pts[i + 1];
    const old = oldAsphaltAt(l, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2);
    if (old) {
      if (!run.length) run.push(a);
      run.push(b);
    } else if (run.length) {
      out.push(run);
      run = [];
    }
  }
  if (run.length) out.push(run);
  return out;
}

let islandCache: Pt[] | null | undefined;
/**
 * The IOE fountain's island: the mapped railing round the fountain (a closed fence line round its point). Its lawn
 * reaches 35 cm past the railing to its red kerb (streetFurniture.ts); the fountain loop's asphalt stops there.
 */
export function fountainIsland(): Pt[] | null {
  if (islandCache !== undefined) return islandCache;
  const f = DATA.points.find((p) => p.kind === 'fountain' && /ioe/i.test(p.name ?? ''));
  const ring = f ? DATA.lines.find((l) => l.kind === 'fence' && l.pts.length > 3 && pointInPoly(f.x, f.z, l.pts)) : undefined;
  islandCache = ring ? ring.pts : null;
  return islandCache;
}

/** Within `d` metres of the fountain's island (or on it). */
export function nearFountainIsland(x: number, z: number, d: number): boolean {
  const r = fountainIsland();
  if (!r) return false;
  return pointInPoly(x, z, r) || r.some((p, i) => i > 0 && segDist(x, z, r[i - 1], p).d < d);
}

/** Paints the fountain's island (grown by its lawn's margin) in `style` over whatever the roads left there. */
function paintIsland(ctx: CanvasRenderingContext2D, k: number, P: (v: number) => number, colour: string): void {
  const r = fountainIsland();
  if (!r) return;
  ctx.beginPath();
  r.forEach((p, i) => (i ? ctx.lineTo(P(p[0]), P(p[1])) : ctx.moveTo(P(p[0]), P(p[1]))));
  ctx.closePath();
  ctx.fillStyle = colour;
  ctx.fill();
  ctx.lineJoin = 'round';
  ctx.lineWidth = 0.7 * k;
  ctx.strokeStyle = colour;
  ctx.stroke();
}

/** The old asphalt's colour against the relaid road's (linear multiplier): greyer and a little warmer, as filmed. */
export const OLD_ASPHALT_TINT: [number, number, number] = [2.3, 2.15, 1.85];

/** `hex` (sRGB #rrggbb) with OLD_ASPHALT_TINT applied in linear light. */
function oldTone(hex: string): string {
  const lin = (v: number) => Math.pow(v / 255, 2.2);
  const s = (v: number) => Math.round(255 * Math.pow(Math.min(1, v), 1 / 2.2));
  const c = [1, 3, 5].map((i) => lin(parseInt(hex.slice(i, i + 2), 16)));
  return `#${c.map((v, i) => s(v * OLD_ASPHALT_TINT[i]).toString(16).padStart(2, '0')).join('')}`;
}

/** Plan colours for the surveyed surface classes (scanGround.ts codes). */
const SURF_FILL: Record<Exclude<Style, 'ground'>, Record<number, [number, number, number]>> = {
  map: { [SURF.grass]: [184, 214, 154], [SURF.dirt]: [222, 210, 180], [SURF.paved]: [232, 226, 212], [SURF.road]: [246, 244, 238], [SURF.scrub]: [165, 199, 140] },
  class: { [SURF.grass]: [CLS.grass * 30, 0, 0], [SURF.dirt]: [CLS.soil * 30, 0, 0], [SURF.paved]: [CLS.paved * 30, 0, 0], [SURF.road]: [CLS.road * 30, 0, 0], [SURF.scrub]: [CLS.grass * 30, 0, 0] },
};

/** The surveyed surface classes as an image in `style`'s colours (transparent where not surveyed). */
function surfaceLayer(scan: ScanGround, style: Exclude<Style, 'ground'>): HTMLCanvasElement | null {
  if (!scan.surface) return null;
  const n = scan.n;
  const c = document.createElement('canvas');
  c.width = c.height = n;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(n, n);
  const pal = SURF_FILL[style];
  for (let i = 0; i < n * n; i += 1) {
    const col = pal[scan.surface[i]];
    if (!col) continue;
    img.data.set(col, i * 4);
    img.data[i * 4 + 3] = 255;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/**
 * Paints the plan at `size` pixels over the playable square. With the drone survey (`scan`), the
 * ground is the surveyed photo (ground style) or surface classes (map, class) under the mapped roads;
 * footpaths and paved yards then sit exactly where they are on the campus. `roadTone` (ground style): the colour
 * the asphalt is painted, the real asphalt texture's average (world.ts), where the texture has faded out.
 * The ground's fine grain and colour variation come from the real surface textures laid over this plan
 * (world.ts), not from noise painted here.
 */
export function paintPlan(size: number, style: Style, scan?: ScanGround, roadTone?: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  // Every plan is kept in ordinary memory (willReadFrequently): Chrome may throw away a GPU-backed 2D
  // canvas when graphics memory runs short, and these are painted only once, so the minimap went
  // blank, and after the GPU reset the ground texture was re-uploaded from an empty canvas (the roads
  // and paths vanished).
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const k = size / (H * 2);
  const P = (v: number) => (v + H) * k;
  const trace = (pts: Pt[], close: boolean) => {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(P(p[0]), P(p[1])) : ctx.moveTo(P(p[0]), P(p[1]))));
    if (close) ctx.closePath();
  };
  ctx.imageSmoothingEnabled = style !== 'class';
  const tone = (key: string) => (roadTone && style === 'ground' && (key === 'road' || key === 'residentialRoad' || key === 'service') ? roadTone : fill(style, key));
  ctx.fillStyle = fill(style, 'outside');
  ctx.fillRect(0, 0, size, size);

  trace(DATA.boundary, true);
  ctx.fillStyle = fill(style, 'campus');
  ctx.fill();

  const areas = [...DATA.areas].sort((a, b) => AREA_ORDER.indexOf(a.kind) - AREA_ORDER.indexOf(b.kind));
  for (const a of areas) {
    trace(a.pts, true);
    ctx.fillStyle = fill(style, areaKey(a));
    ctx.fill();
    if (a.kind === 'pitch' && style !== 'class') courtLines(ctx, a, k, P, style);
  }

  // The surveyed ground over the mapped areas (pixel centres sit on the survey grid).
  const photo = style === 'ground' ? scan?.photo ?? null : null;
  if (photo) {
    const px = (H * 2) / photo.naturalWidth;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(photo, P(-H - px / 2), P(-H - px / 2), photo.naturalWidth * px * k, photo.naturalWidth * px * k);
    // Court markings stay crisp on top of the photo's courts.
    for (const a of areas) if (a.kind === 'pitch') courtLines(ctx, a, k, P, style);
    // Footpaths (fitted to the trails in the photo by the survey script), every one paved: a
    // concrete kerb edge, then slab paving with its joints, so each path reads clearly where it runs.
    // Roads keep their own surface (drawn below).
    const all = [...DATA.lines.filter((l) => /^(footway|path|pedestrian|steps)$/.test(l.kind) && !l.area && l.pts.length > 1), ...approaches()];
    const walks = all.filter((l) => lineStyle(l)?.key !== 'path');
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // The earth paths between the buildings: packed soil, darker and soft at the edges where the grass is worn.
    const trails = all.filter((l) => lineStyle(l)?.key === 'path');
    for (const l of trails) {
      trace(l.pts, false);
      ctx.strokeStyle = 'rgba(92,74,52,0.45)';
      ctx.lineWidth = (TRAIL_W + 0.6) * k;
      ctx.stroke();
    }
    for (const l of trails) {
      trace(l.pts, false);
      ctx.strokeStyle = GROUND.trail;
      ctx.lineWidth = TRAIL_W * k;
      ctx.stroke();
    }
    for (const l of walks) {
      trace(l.pts, false);
      ctx.strokeStyle = 'rgba(88,84,76,0.92)';
      ctx.lineWidth = (walkWidth(l) + 0.4) * k;
      ctx.stroke();
    }
    // Plain paving colour: the paver joints come from the real texture laid over it (world.ts).
    const paving = GROUND.footway;
    for (const l of walks) {
      trace(l.pts, false);
      ctx.strokeStyle = paving;
      ctx.lineWidth = walkWidth(l) * k;
      ctx.stroke();
    }
  } else if (scan && style !== 'ground') {
    const layer = surfaceLayer(scan, style);
    if (layer) {
      ctx.imageSmoothingEnabled = style === 'map';
      ctx.drawImage(layer, P(-H - 0.5), P(-H - 0.5), scan.n * k, scan.n * k);
      if (style === 'map') for (const a of areas) if (a.kind === 'pitch') { trace(a.pts, true); ctx.fillStyle = fill(style, areaKey(a)); ctx.fill(); courtLines(ctx, a, k, P, style); }
    }
  }

  // Lines: narrow paths first, roads on top; roads get a kerb edge. Over the surveyed photo only the
  // roads are drawn (crisp kerbs); footpaths, steps and tracks are already in the photo where they really are.
  const SURVEYED = new Set(['footway', 'path', 'steps', 'track', 'drain']);
  const lines = [...DATA.lines, ...approaches()].map((l) => ({ l, s: lineStyle(l) })).filter((x) => x.s && !(photo && SURVEYED.has(x.s.key))) as { l: LineData; s: NonNullable<ReturnType<typeof lineStyle>> }[];
  lines.sort((a, b) => a.s.w - b.s.w);
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const { l, s } of lines) {
    if (s.edge) {
      trace(l.pts, false);
      ctx.strokeStyle = fill(style, s.edge);
      ctx.lineWidth = (s.w + (s.edge === 'footEdge' ? 0.4 : 1.2)) * k;
      ctx.stroke();
    }
  }
  for (const { l, s } of lines) {
    trace(l.pts, !!l.area);
    ctx.strokeStyle = tone(s.key);
    ctx.lineWidth = Math.max(style === 'map' ? 1.2 : 1, s.w * k);
    ctx.stroke();
    if (l.area) {
      ctx.fillStyle = tone(s.key);
      ctx.fill();
    }
    // The old campus asphalt, greyer (beyond the asphalt texture's fade; world.ts tints the texture to match).
    if (roadTone && style === 'ground') {
      for (const run of oldAsphaltRuns(l)) {
        trace(run, false);
        ctx.strokeStyle = oldTone(roadTone);
        ctx.stroke();
      }
    }
  }
  // (Lane markings are decals on the road, roadSurface.ts: painted here they were a blur at the canvas's 20 cm a pixel.)
  // The IOE fountain's island is lawn to its kerb (the fountain loop's painted width ran over it).
  paintIsland(ctx, k, P, fill(style, style === 'class' ? 'grass' : 'park'));

  // Paved aprons around campus buildings (the photo has the real ones), then the footprints.
  for (const b of DATA.buildings) {
    if (!b.inside || photo) continue;
    trace(b.pts, true);
    ctx.strokeStyle = fill(style, 'apron');
    ctx.lineWidth = 2.6 * k;
    ctx.stroke();
  }
  for (const b of DATA.buildings) {
    trace(b.pts, true);
    ctx.fillStyle = style === 'map' ? (b.inside ? '#c8b48f' : '#cfc7b6') : fill(style, 'footprint');
    ctx.fill();
    if (style === 'map') {
      ctx.strokeStyle = b.inside ? '#8c7650' : '#aaa08c';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
  if (style === 'map') {
    trace(DATA.boundary, true);
    ctx.strokeStyle = '#7d6b4a';
    ctx.setLineDash([6, 4]);
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.setLineDash([]);
  }
  return c;
}

function courtLines(ctx: CanvasRenderingContext2D, a: AreaData, k: number, P: (v: number) => number, style: Style): void {
  const r = orientedRect(a.pts);
  const sport = (a.sport ?? '').split(';')[0];
  ctx.save();
  ctx.translate(P(r.cx), P(r.cz));
  ctx.rotate(r.angle);
  ctx.strokeStyle = style === 'map' ? 'rgba(255,255,255,0.8)' : 'rgba(236,234,222,0.85)';
  if (sport === 'badminton') {
    // Each court: the doubles boundary, singles sidelines, short service lines 1.98 m from the net,
    // doubles long service lines 0.76 m inside the back, and the centre line behind the short service line.
    ctx.lineWidth = Math.max(1, 0.05 * k);
    const L = 6.7 * k;
    const W = 3.05 * k;
    ctx.beginPath();
    for (const c of badmintonCourts(r.hl)) {
      const u = c * k;
      ctx.rect(u - L, -W, L * 2, W * 2);
      for (const s of [-1, 1]) {
        ctx.moveTo(u - L, s * (W - 0.46 * k));
        ctx.lineTo(u + L, s * (W - 0.46 * k));
        ctx.moveTo(u + s * 1.98 * k, -W);
        ctx.lineTo(u + s * 1.98 * k, W);
        ctx.moveTo(u + s * (L - 0.76 * k), -W);
        ctx.lineTo(u + s * (L - 0.76 * k), W);
        ctx.moveTo(u + s * 1.98 * k, 0);
        ctx.lineTo(u + s * L, 0);
      }
    }
    ctx.stroke();
    ctx.restore();
    return;
  }
  ctx.lineWidth = Math.max(1, 0.1 * k);
  const L = (r.hl - 0.8) * k;
  const W = (r.hw - 0.8) * k;
  ctx.strokeRect(-L, -W, L * 2, W * 2);
  ctx.beginPath();
  ctx.moveTo(0, -W);
  ctx.lineTo(0, W);
  ctx.stroke();
  if (sport === 'basketball' || sport === 'soccer') {
    ctx.beginPath();
    ctx.arc(0, 0, (sport === 'soccer' ? 9.15 : 1.8) * k, 0, Math.PI * 2);
    ctx.stroke();
  }
  if (sport === 'basketball') {
    for (const s of [-1, 1]) {
      ctx.beginPath();
      ctx.arc(s * L, 0, 6.75 * k, s > 0 ? Math.PI / 2 : -Math.PI / 2, s > 0 ? (Math.PI * 3) / 2 : Math.PI / 2);
      ctx.stroke();
    }
  }
  if (sport === 'soccer') {
    for (const s of [-1, 1]) ctx.strokeRect(s > 0 ? L - 16.5 * k : -L, -20 * k, 16.5 * k, 40 * k);
  }
  ctx.restore();
}

/** The hard courts (painted surfaces, never grass). */
const COURTS = /^(basketball|tennis|volleyball|table_tennis|badminton)$/;

/**
 * Where the ground gets real surfaces (world.ts lays textures by it): red where there is asphalt
 * (roads and paved service roads, car parks), green where there is paving (footpaths, steps, plazas),
 * blue on the hard courts (basketball, tennis, volleyball, table tennis, badminton). Same lines and widths as
 * the painted ground, so the textures sit exactly on the roads and paths drawn there.
 */
export function paintSurfaces(size: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const k = size / (H * 2);
  const P = (v: number) => (v + H) * k;
  const trace = (pts: Pt[], close: boolean) => {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(P(p[0]), P(p[1])) : ctx.moveTo(P(p[0]), P(p[1]))));
    if (close) ctx.closePath();
  };
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'lighter';
  for (const a of DATA.areas) {
    const key = areaKey(a);
    const col = a.kind === 'parking' ? '#ff0000' : a.kind === 'plaza' ? '#00ff00' : a.kind === 'pitch' && COURTS.test(key) ? '#0000ff' : null;
    if (!col) continue;
    trace(a.pts, true);
    ctx.fillStyle = col;
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Paths first, roads over them where they cross.
  const lines = [...DATA.lines, ...approaches()].map((l) => ({ l, s: lineStyle(l) })).filter((x) => x.s) as { l: LineData; s: NonNullable<ReturnType<typeof lineStyle>> }[];
  for (const { l, s } of lines) {
    if (s.key !== 'footway' && s.key !== 'steps') continue;
    trace(l.pts, !!l.area);
    ctx.strokeStyle = '#00ff00';
    ctx.lineWidth = s.w * k;
    ctx.stroke();
  }
  for (const { l, s } of lines) {
    if (s.key !== 'road' && s.key !== 'residentialRoad' && s.key !== 'service') continue;
    trace(l.pts, !!l.area);
    ctx.strokeStyle = '#ff0000';
    ctx.lineWidth = s.w * k;
    ctx.stroke();
    if (l.area) {
      ctx.fillStyle = '#ff0000';
      ctx.fill();
    }
  }
  // Nothing on the fountain's island (lawn), nor under the buildings.
  paintIsland(ctx, k, P, '#000');
  ctx.fillStyle = '#000';
  for (const b of DATA.buildings) {
    trace(b.pts, true);
    ctx.fill();
  }
  return c;
}

/**
 * Where the ground is grass (world.ts lays the grass texture by it): white on every natural surface
 * the drone survey found (green lawn, scrub, and the fields beyond its edge), grey on its bare earth (the
 * dry-season lawns it reads as soil get a thinner coat), black on its paving and roads; without the
 * survey, the mapped grassy areas. Then black under the mapped roads, paths, tracks, plazas, car parks,
 * courts, water and buildings, at the same widths as paintSurfaces.
 */
export function paintGrass(size: number, scan?: ScanGround): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  const k = size / (H * 2);
  const P = (v: number) => (v + H) * k;
  const trace = (pts: Pt[], close: boolean) => {
    ctx.beginPath();
    pts.forEach((p, i) => (i ? ctx.lineTo(P(p[0]), P(p[1])) : ctx.moveTo(P(p[0]), P(p[1]))));
    if (close) ctx.closePath();
  };
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  if (scan?.surface) {
    // One pixel per survey cell, smoothed up to the mask's size (cell centres on the survey grid).
    const n = scan.n;
    const cells = document.createElement('canvas');
    cells.width = cells.height = n;
    const cx = cells.getContext('2d')!;
    const img = cx.createImageData(n, n);
    const COAT: Record<number, number> = { [SURF.none]: 255, [SURF.grass]: 255, [SURF.scrub]: 255, [SURF.dirt]: 150 };
    for (let i = 0; i < n * n; i += 1) {
      const v = COAT[scan.surface[i]] ?? 0;
      img.data[i * 4] = img.data[i * 4 + 1] = img.data[i * 4 + 2] = v;
      img.data[i * 4 + 3] = 255;
    }
    cx.putImageData(img, 0, 0);
    const m = (H * 2) / n;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(cells, P(-H - m / 2), P(-H - m / 2), n * m * k, n * m * k);
  } else {
    ctx.fillStyle = '#fff';
    trace(DATA.boundary, true);
    ctx.fill();
    for (const a of DATA.areas) {
      if (CLS_OF[a.kind] !== CLS.grass) continue;
      trace(a.pts, true);
      ctx.fill();
    }
  }
  ctx.fillStyle = '#000';
  for (const a of DATA.areas) {
    const hard = a.kind === 'parking' || a.kind === 'plaza' || a.kind === 'water' || (a.kind === 'pitch' && COURTS.test(areaKey(a)));
    if (!hard) continue;
    trace(a.pts, true);
    ctx.fill();
  }
  ctx.strokeStyle = '#000';
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (const { l, s } of [...DATA.lines, ...approaches()].map((l) => ({ l, s: lineStyle(l) }))) {
    if (!s || s.key === 'drain') continue;
    trace(l.pts, !!l.area);
    ctx.lineWidth = s.w * k;
    ctx.stroke();
    if (l.area) ctx.fill();
  }
  // The fountain's island is lawn.
  paintIsland(ctx, k, P, '#fff');
  ctx.fillStyle = '#000';
  for (const b of DATA.buildings) {
    trace(b.pts, true);
    ctx.fill();
  }
  return c;
}

/**
 * Where the ground is bare (world.ts lays earth, gravel and worn turf by it), as two canvases at `size`:
 * `rgb` red on packed earth (the bare patches the drone survey found, the WRC ground, which is hard-packed
 * earth, and the house plots), green on gravel (unpaved tracks and service roads), blue left for leaf
 * litter (painted under the trees once they are planted); `wear` white along the edges of the footpaths
 * and steps, where the lawn is trodden to earth by people stepping off the paving. Nothing under roads,
 * paving, courts, water or buildings, at the same widths as paintSurfaces.
 */
export function paintEarth(size: number, scan?: ScanGround): { rgb: HTMLCanvasElement; wear: HTMLCanvasElement } {
  const k = size / (H * 2);
  const P = (v: number) => (v + H) * k;
  const canvas = () => {
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const ctx = c.getContext('2d', { willReadFrequently: true })!;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, size, size);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    return { c, ctx };
  };
  const { c, ctx } = canvas();
  const trace = (g: CanvasRenderingContext2D, pts: Pt[], close: boolean) => {
    g.beginPath();
    pts.forEach((p, i) => (i ? g.lineTo(P(p[0]), P(p[1])) : g.moveTo(P(p[0]), P(p[1]))));
    if (close) g.closePath();
  };
  const lines = [...DATA.lines, ...approaches()].map((l) => ({ l, s: lineStyle(l) })).filter((x) => x.s) as { l: LineData; s: NonNullable<ReturnType<typeof lineStyle>> }[];
  ctx.globalCompositeOperation = 'lighter';
  if (scan?.surface) {
    // The survey's bare cells, one pixel each, smoothed up to the mask's size (as paintGrass does).
    const n = scan.n;
    const cells = document.createElement('canvas');
    cells.width = cells.height = n;
    const cx = cells.getContext('2d')!;
    const img = cx.createImageData(n, n);
    for (let i = 0; i < n * n; i += 1) {
      img.data[i * 4] = scan.surface[i] === SURF.dirt ? 255 : 0;
      img.data[i * 4 + 3] = 255;
    }
    cx.putImageData(img, 0, 0);
    const m = (H * 2) / n;
    ctx.imageSmoothingEnabled = true;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(cells, P(-H - m / 2), P(-H - m / 2), n * m * k, n * m * k);
  }
  for (const a of DATA.areas) {
    const key = areaKey(a);
    const earth = key === 'soccer' ? '#ff0000' : a.kind === 'residential' ? '#990000' : null;
    if (!earth) continue;
    trace(ctx, a.pts, true);
    ctx.fillStyle = earth;
    ctx.fill();
  }
  ctx.globalCompositeOperation = 'source-over';
  for (const { l, s } of lines) {
    if (s.key !== 'track' && s.key !== 'path') continue;
    trace(ctx, l.pts, !!l.area);
    ctx.strokeStyle = '#00ff00';
    ctx.lineWidth = s.w * k;
    ctx.stroke();
    if (l.area) {
      ctx.fillStyle = '#00ff00';
      ctx.fill();
    }
  }
  // Trodden lawn beside the footpaths: a soft band a metre or so wide each side.
  const { c: wear, ctx: wctx } = canvas();
  wctx.filter = `blur(${Math.max(1, 0.5 * k)}px)`;
  wctx.strokeStyle = '#fff';
  for (const { l, s } of lines) {
    if (s.key !== 'footway' && s.key !== 'steps' && s.key !== 'path') continue;
    trace(wctx, l.pts, false);
    wctx.lineWidth = (s.w + 2.4) * k;
    wctx.stroke();
  }
  wctx.filter = 'none';
  // Nothing on hard ground or under buildings (both canvases).
  for (const g of [ctx, wctx]) {
    g.fillStyle = '#000';
    g.strokeStyle = '#000';
    for (const a of DATA.areas) {
      const hard = a.kind === 'parking' || a.kind === 'plaza' || a.kind === 'water' || (a.kind === 'pitch' && COURTS.test(areaKey(a)));
      if (!hard) continue;
      trace(g, a.pts, true);
      g.fill();
    }
    for (const { l, s } of lines) {
      if (s.key === 'drain' || (g === ctx && (s.key === 'track' || s.key === 'path'))) continue;
      trace(g, l.pts, !!l.area);
      g.lineWidth = s.w * k;
      g.stroke();
      if (l.area) g.fill();
    }
    for (const b of DATA.buildings) {
      trace(g, b.pts, true);
      g.fill();
    }
  }
  // The old campus asphalt, in green as well (world.ts tells it from gravel by the asphalt under it: gravel never
  // shows on a road, and the old asphalt only on one).
  ctx.strokeStyle = '#00ff00';
  for (const { l, s } of lines) {
    for (const run of oldAsphaltRuns(l)) {
      trace(ctx, run, false);
      ctx.lineWidth = s.w * k;
      ctx.stroke();
    }
  }
  return { rgb: c, wear };
}

/**
 * Leaf litter under the trees (blue in paintEarth's mask): a soft disc under each crown, densest at the
 * trunk, out to about the crown's edge. `out` is the packed mask's data (rows bottom-up, RGBA).
 */
export function paintLeaves(out: Uint8Array, size: number, trees: { x: number; z: number; r: number }[]): void {
  const k = size / (H * 2);
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d', { willReadFrequently: true })!;
  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, size, size);
  ctx.globalCompositeOperation = 'lighter';
  for (const t of trees) {
    const x = (t.x + H) * k;
    const y = (t.z + H) * k;
    const r = Math.max(1.5, t.r * 1.15) * k;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, 'rgba(255,255,255,0.75)');
    g.addColorStop(0.6, 'rgba(255,255,255,0.4)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const d = ctx.getImageData(0, 0, size, size).data;
  for (let y = 0; y < size; y += 1) {
    const from = y * size * 4;
    const to = (size - 1 - y) * size * 4;
    for (let x = 0; x < size * 4; x += 4) out[to + x + 2] = d[from + x];
  }
}

/** Reads the class canvas back into a code grid. */
export function classGrid(c: HTMLCanvasElement): Uint8Array {
  const n = c.width;
  const d = c.getContext('2d')!.getImageData(0, 0, n, n).data;
  const out = new Uint8Array(n * n);
  for (let i = 0; i < n * n; i += 1) out[i] = Math.min(7, Math.round(d[i * 4] / 30));
  return out;
}
