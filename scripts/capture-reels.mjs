// Films three vertical teaser reels from the real game (Reels, Shorts, TikTok), to post a day apart, into
// marketing/reels/:
//   day-1-the-storm.mp4   a slow-burn mystery: the storm, the lights dying, something waking up (Kalki's headlights),
//                         Kalki charging through the rain, the gate shutting, SOMETHING IS COMING, dawn
//   day-2-the-week.mp4    the trailer: a campus and its festival in daylight, a hard cut to the storm, the blackout,
//                         a chase with an explosion, the lights coming back, sunrise
//   day-3-the-race.mp4    the go-kart race: the grid and the countdown, the launch, the pack, a jump in slow motion
// and two that show the campus itself, as it really is:
//   map-1-look-familiar.mp4      the drone survey's map of the real campus turning into the game's, side by side
//                                comparisons, the landmarks from the air with their names and coordinates
//   map-2-a-day-on-campus.mp4    the campus hour by hour at eye level, from the gate at dawn to the hostels at night
// and three launch trailers, each opening cold on its hook (no logo first: the studio's card comes after it), short
// lines over the footage, and an end slate: A NEW GAME BY / the logo / COMING SOON / STAY TUNED:
//   launch-1-what-if.mp4         WHAT IF YOUR CAMPUS WAS A GAME? NOW IT IS. Explore, drive, race, the storm, the
//                                fest, the crew; THREE STORIES. ONE CAMPUS.
//   launch-2-meet-kalki.mp4      the buggy: its headlights waking, its details, driving, the boost, the race's jump
//                                in slow motion, the night, the chase; YOUR RIDE IS READY.
//   launch-3-every-face.mp4      the people: EVERYONE HERE HAS A SECRET; the cast by name and role (Sumit the coder,
//                                made here from his story-2 outfit); friends, rivals,
//                                the fest, the crew; THREE STORIES. ONE CAMPUS. WHO WILL YOU BE?
// Each opens on SUMIX DEVELOPERS PRESENTS and closes on the studio's logo and STAY TUNED, each in its own way (the
// logo shown by lightning, by a sweep of light, slammed in), each with its own grade, titles and score (made here:
// Web Audio, rendered offline). 1080x1920, 30 fps, H.264 + AAC, 40-50 s. Nothing names the game or the place: every
// sign, banner and board in the world is blank while filming (the page's text drawing is switched off).
//
//   node scripts/capture-reels.mjs [1,2,3]                film the reels (all three by default)
//   node scripts/capture-reels.mjs preview DIR [1,2,3]   stills: each shot's start, middle and end, and the cards
//                                                         (ONLY=shot,shot for just those shots)
//   node scripts/capture-reels.mjs remux [1,2,3]          the score again onto a filmed reel (marketing/reels/work)
//   node scripts/capture-reels.mjs patch N A,B[:WAS]      shots of reel N filmed again and spliced in together (B over
//                                                         the shot once named WAS), the score again
//
// Needs a full ffmpeg (H.264 and AAC): FFMPEG=path/to/ffmpeg, or one on the PATH. (Playwright's own ffmpeg only
// writes VP9.) Each frame is rendered on a virtual clock this script advances, so the film is smooth however slow
// the machine is; a browser per shot, as a GPU that has lost a context once tends to lose it again. The studio's
// logo is read from marketing/brand/ (the logo kit's white version, for dark backgrounds); the real campus from
// marketing/map/campus-drone.jpg (the drone survey's colour raster, actual models/.cache/rgb.u8, as an image).

import { spawn } from 'node:child_process';
import fs, { existsSync, readFileSync } from 'node:fs';
import { mkdir, rm, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { createServer } from 'vite';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(root, 'marketing/reels');
/** Each reel's filmed picture and plan (for remux), kept out of the way of the finished reels. */
const WORK = join(OUT, 'work');
const port = 5196;
const FPS = 30;
/** Rendered at 900x1600 (as much as a laptop GPU takes frame after frame) and scaled to 1080x1920 by ffmpeg. */
const W = 900;
const H = 1600;
const FFMPEG = process.env.FFMPEG || 'ffmpeg';
const SETTLE = 30;
const MAP_FILE = join(root, 'marketing/map/campus-drone.jpg');
/** The drone survey's colour map of the campus: north up, 0.5 m a pixel, 880 m square centred on the data's origin. */
const MAP = existsSync(MAP_FILE) ? `data:image/jpeg;base64,${readFileSync(MAP_FILE).toString('base64')}` : null;
const CAMPUS = JSON.parse(readFileSync(join(root, 'src/campus/campusData.json'), 'utf8'));
/** A building (or an area) of the campus by its name in the map data: its centre, size and height. */
function site(name) {
  const b = CAMPUS.buildings.find((x) => x.name === name) ?? CAMPUS.areas.find((x) => x.name === name);
  if (!b) throw new Error(`no building or area named ${name}`);
  const xs = b.pts.map((p) => p[0]);
  const zs = b.pts.map((p) => p[1]);
  return { name, c: [(Math.min(...xs) + Math.max(...xs)) / 2, (Math.min(...zs) + Math.max(...zs)) / 2], w: Math.max(...xs) - Math.min(...xs), l: Math.max(...zs) - Math.min(...zs), h: b.height ?? 0 };
}

// Trees (the drone saw them: crown position and height; a crown's reach taken from its height) and buildings, for
// aiming the eye-level shots past them.
const TREES = [
  ...CAMPUS.trees.map(([x, z, h]) => [x, z, Math.max(2.2, (h ?? 6) * 0.42)]),
  ...CAMPUS.points.filter((p) => p.kind === 'tree').map((p) => [p.x, p.z, 3]),
];
function insidePoly(pts, x, z) {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) {
    const [xi, zi] = pts[i];
    const [xj, zj] = pts[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
}
/** The closest point of segment a-b to p: how far along (0-1) and how far away. */
function nearSeg(px, pz, ax, az, bx, bz) {
  const dx = bx - ax;
  const dz = bz - az;
  const l2 = dx * dx + dz * dz || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2));
  return { t, d: Math.hypot(ax + dx * t - px, az + dz * t - pz) };
}
function polyNear(pts, x, z) {
  let d = Infinity;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) d = Math.min(d, nearSeg(x, z, pts[j][0], pts[j][1], pts[i][0], pts[i][1]).d);
  return d;
}
function segsCross(ax, az, bx, bz, cx, cz, dx, dz) {
  const o = (px, pz, qx, qz, rx, rz) => Math.sign((qx - px) * (rz - pz) - (qz - pz) * (rx - px));
  return o(ax, az, bx, bz, cx, cz) !== o(ax, az, bx, bz, dx, dz) && o(cx, cz, dx, dz, ax, az) !== o(cx, cz, dx, dz, bx, bz);
}
function polyCrossed(pts, ax, az, bx, bz) {
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i, i += 1) if (segsCross(ax, az, bx, bz, pts[j][0], pts[j][1], pts[i][0], pts[i][1])) return true;
  return false;
}
/**
 * A building shot's side, chosen from the map data (the game's own check sees trunks, not crowns): every way round
 * (5 degrees apart), the lens at each end of its move standing clear of buildings and out from under crowns, nothing
 * built across its view of the building, and as few crowns near the line of sight as can be (the nearer the lens, the
 * more of the frame one fills); near the hinted side if it is as good.
 */
function aim(b) {
  const [cx, cz] = b.c;
  const own = CAMPUS.buildings.find((x) => x.name === b.name) ?? null;
  const near = CAMPUS.buildings.filter((x) => x !== own && x.pts.some(([px, pz]) => Math.hypot(px - cx, pz - cz) < 160));
  const trees = TREES.filter(([x, z]) => Math.hypot(x - cx, z - cz) < 160);
  const reach = Math.hypot(b.w, b.l) / 2;
  let best = b.yaw;
  let bestScore = -Infinity;
  for (let i = 0; i < 72; i += 1) {
    const yaw = -Math.PI + (i * Math.PI) / 36;
    let off = Math.abs(yaw - b.yaw) % (Math.PI * 2);
    if (off > Math.PI) off = Math.PI * 2 - off;
    let score = -0.15 * off;
    let ok = true;
    for (const [dist, da, up] of [[b.dist[0], -b.arc / 2, b.up[0]], [(b.dist[0] + b.dist[1]) / 2, 0, (b.up[0] + b.up[1]) / 2], [b.dist[1], b.arc / 2, b.up[1]]]) {
      const x = cx + Math.sin(yaw + da) * dist;
      const z = cz + Math.cos(yaw + da) * dist;
      for (const bb of near) if (insidePoly(bb.pts, x, z) || polyNear(bb.pts, x, z) < 1.5) ok = false;
      if (up < 8) for (const [tx, tz, r] of trees) if (Math.hypot(tx - x, tz - z) < r + 0.8) ok = false;
      const len = Math.hypot(cx - x, cz - z);
      const tEnd = Math.max(0.2, 1 - reach / len);
      const ex = x + (cx - x) * tEnd;
      const ez = z + (cz - z) * tEnd;
      for (const bb of near) if (up < (bb.height ?? 4) + 2 && polyCrossed(bb.pts, x, z, ex, ez)) ok = false;
      if (up < 8) {
        for (const [tx, tz, r] of trees) {
          const { t, d } = nearSeg(tx, tz, x, z, cx, cz);
          if (t > 0 && t < tEnd && d < r) score -= (1.2 - t) * (1 - d / r);
        }
      }
    }
    if (ok && score > bestScore) {
      bestScore = score;
      best = yaw;
    }
  }
  return { ...b, yaw: best, fixed: true };
}
/** Where (x, z) is on Earth (the data's origin; +x east, +z south, in metres), as a caption. */
function latLon([x, z]) {
  const { lat, lon } = CAMPUS.origin;
  const la = lat - z / 111320;
  const lo = lon + x / (111320 * Math.cos((lat * Math.PI) / 180));
  return `${la.toFixed(4)}° N   ${lo.toFixed(4)}° E`;
}
/** Someone standing on a building's aimed side (an aim() result), at the near end of its move, facing out. */
function standAt(b, back = 0) {
  const d = b.dist[1] - back;
  return { at: [b.c[0] + Math.sin(b.yaw) * d, b.c[1] + Math.cos(b.yaw) * d], facing: b.yaw };
}
/** A point `d` m in front of someone standing (and `side` m to their left, as the lens sees it). */
function before(st, d, side = 0) {
  const f = st.facing;
  return [st.at[0] + Math.sin(f) * d + Math.cos(f) * side, st.at[1] + Math.cos(f) * d - Math.sin(f) * side];
}
const LOGOS = { stacked: `data:image/png;base64,${readFileSync(join(root, 'marketing/brand/sumix-stacked-white.png')).toString('base64')}` };

// ------------------------------------------------------------------ the reels
// A reel is a list of segments: the studio's cards (`card: 'open' | 'end'`), titles on black (`black: true`), and
// shots of the game. Camera keys are [x, height above ground, z] (or a named place, resolved in the page: { at: Where,
// off: [dx, h, dz] }); `look` the same; keys are eased over the shot. A shot's `titles` are timed from its start.
// Kalki can stand (`kalki`), or drive a straight line (`drive`, after a run-up off camera) filmed from ahead of it
// (`track`) or from beside the road as it goes by (`pass`), with explosions behind it (`booms`).
const T = (text, t0, t1, y, more = {}) => ({ text, t0, t1, y, size: 84, weight: 600, track: 0.3, ...more });
const NIGHT = { sky: 'night', weather: 'storm', day: 1 };
/** A place's name with its real coordinates under it; the hour, large, at the top. */
const TAG = (text, at, t0, t1) => ({ text, sub: latLon(at), t0, t1, y: 0.72, size: 46, weight: 600, track: 0.12, style: 'tag', shade: true });
const CLOCK = (text, t0, t1) => ({ text, t0, t1, y: 0.19, size: 112, weight: 700, track: 0.04, style: 'clock', shade: true });
const DAY = { day: 1, weather: 'clear' };
const RIC = site('Research and Innovation Centre (RIC)');
const CIVIL = site('Department of Civil Engineering');
const ADMIN = site('Addministrative');
const LIBRARY = site('WRC Library');
const ECE = site('Department of Electronics and Computer Engineering');
const AUTO = site('Automobile Workshop I');
const GROUND = site('WRC Ground');
const HOSTEL = site('Boys Hostel (C Block)');
const GATE = [156.5, -242];
/** A feature line over the footage (slammed in), a big line, a character's name and role. */
const BEAT = { size: 84, weight: 700, track: 0.16, style: 'slam', shade: true };
const BIG = { size: 96, weight: 700, track: 0.2 };
const CAST = (name, role, t0, t1) => ({ text: name, sub: role, t0, t1, y: 0.74, size: 92, weight: 700, track: 0.08, style: 'cast' });
const SLATE = { pre: 'A NEW GAME BY', line: 'COMING SOON', sub: 'STAY TUNED' };
// The characters' places (story 3's own cast; nobody real): in front of their buildings, on sides aimed clear.
const AUTO_A = aim({ ...AUTO, yaw: -2.26, dist: [34, 28], up: [2.2, 2.2], arc: 0.3, lookH: 2.4 });
const RIC_A = aim({ ...RIC, yaw: -2.4, dist: [40, 33], up: [1.8, 1.8], arc: 0.2, lookH: 4 });
const GROUND_A = aim({ ...GROUND, yaw: 2.4, dist: [52, 46], up: [2.4, 2.8], arc: 0.3, lookH: 2 });
const HOSTEL_A = aim({ ...HOSTEL, yaw: -2.28, dist: [42, 35], up: [2.4, 2.4], arc: 0.25, lookH: 5 });
const CIVIL_A = aim({ ...CIVIL, yaw: -0.4, dist: [44, 37], up: [2.2, 2.2], arc: 0.25, lookH: 7 });
const RAJU_AT = standAt(AUTO_A);
const ASHA_AT = standAt(RIC_A);
const PEMA_AT = standAt(GROUND_A);
const BAHADUR_AT = standAt(HOSTEL_A);
const KRISHNA_AT = standAt(CIVIL_A);
const ADMIN_A = aim({ ...ADMIN, yaw: -2.6, dist: [36, 30], up: [1.8, 1.8], arc: 0.2, lookH: 3 });
const SUMIT_AT = standAt(ADMIN_A);
/** The crew's names, over them (by the names the game gives them). */
const NAMES = { Jay: 'JAY', Sumit: 'SUMIT', 'Lucia': 'LUCIA', 'Mama': 'MAMA' };
/**
 * The fest at the gate: the crew walking in through it side by side in slow motion, the fest's crowd behind them,
 * the lens low in front and backing away with them; their names over them.
 */
const WALK = (title) => ({ name: 'fest', dur: 2.8, sky: 'dusk', day: 7, weather: 'clear', rate: 0.55, labels: NAMES,
  walk: { who: ['Jay', 'Sumit', 'Lucia', 'Mama'], crowd: 24, start: 1.5, lead: 8.5, h: 0.95, lookH: 1.35, speed: 1.35 }, fov: 54,
  titles: [T(title, 0.35, 2.7, 0.16, BEAT)] });
/** Kalki off to one side of the lens, its headlights raking across someone (at night): lit from the side, the night kept. */
const LAMPS = (st) => {
  const [x, z] = before(st, 6, 4.5);
  return { x, z, heading: Math.atan2(st.at[0] - x, st.at[1] - z), lights: true };
};
/** The crew in a line in front of Kalki (on the open ground). */
const CREW_K = { x: -40, z: 50, heading: 2, lights: true };
const CREW = { who: ['Jay', 'Sumit', 'Lucia', 'Mama'], at: [-40 + Math.sin(2) * 4.2, 50 + Math.cos(2) * 4.2], facing: 2, spacing: 1.05 };
const REELS = {
  1: {
    file: 'day-1-the-storm.mp4',
    story: 3,
    style: 'storm',
    grade: 'contrast(1.14) saturate(0.82) brightness(0.96)',
    segs: [
      { card: 'open', name: 'open', dur: 4.4 },
      { name: 'text-storm', black: true, dur: 2.8, titles: [
        T('IT STARTED', 0.15, 2.65, 0.46, { style: 'flicker' }),
        T('WITH A STORM', 0.95, 2.65, 0.53, { style: 'flicker' }),
      ] },
      { name: 'storm', dur: 4.6, ...NIGHT, power: 0, flashes: [1.0, 3.1], fadeIn: 0.5,
        cam: [[205, 70, 120], [170, 46, 40], [140, 30, -20]], look: [[95, 6, -120], [90, 6, -140], [85, 8, -160]], fov: 66 },
      { name: 'text-lights', black: true, dur: 2.6, titles: [
        T('THEN THE LIGHTS', 0.15, 2.45, 0.46, { style: 'flicker' }),
        T('WENT OUT', 0.9, 2.45, 0.53, { style: 'flicker' }),
      ] },
      { name: 'flicker', dur: 4.2, ...NIGHT, flashes: [3.0],
        power: { keys: [[0, 1], [1.0, 0.25], [1.08, 1], [1.4, 0.1], [1.5, 0.85], [1.62, 0], [1.9, 0.6], [1.96, 0]] },
        cam: [[6, 20, -36], [14, 18, -44]], look: [[48, 9, -82], [48, 9.5, -83]], fov: 52 },
      { name: 'text-woke', black: true, dur: 3.0, titles: [
        T('AND SOMETHING', 0.15, 2.85, 0.46, { style: 'flicker' }),
        T('WOKE UP', 1.45, 2.85, 0.53, { style: 'flicker', weight: 700 }),
      ] },
      { name: 'headlights', dur: 3.6, ...NIGHT, power: 0, flashes: [0.45, 2.6],
        kalki: { x: -40, z: 50, heading: 2, lights: false, lightsOn: 1.25 },
        orbit: { x: -40, z: 50, r: [6.6, 5.0], h: [1.05, 0.85], a: [3.7, 2.6], lookH: 0.8 }, fov: 46 },
      { name: 'drive-front', dur: 3.2, ...NIGHT, power: 0, flashes: [0.55, 2.2],
        drive: { x: 126, z: -216, heading: 0.52, speed: 12, runUp: 1.4 },
        track: { ahead: [6.2, 4.6], side: [2.6, 1.9], h: [1.5, 1.2], lookH: 0.7 }, fov: 48 },
      { name: 'gate', dur: 3.0, ...NIGHT, power: 0, flashes: [1.3], gateClose: [0.2, 2.8],
        gateCam: { back: [13, 9.5], up: [2.0, 1.7], side: [-2.2, -1.4], lookUp: 3.2 }, fov: 54 },
      { name: 'drive-pass', dur: 2.4, ...NIGHT, power: 0, flashes: [0.3, 1.25],
        drive: { x: 126, z: -216, heading: 0.52, speed: 18, runUp: 2.6 },
        pass: { frac: 0.55, side: 4.5, h: 0.7, lookH: 0.8 }, fov: 54 },
      { name: 'text-coming', black: true, dur: 3.2, titles: [
        T('SOMETHING', 0.25, 3.05, 0.45, { size: 104, weight: 700, track: 0.24 }),
        T('IS COMING', 1.15, 3.05, 0.53, { size: 104, weight: 700, track: 0.24 }),
      ] },
      { name: 'dawn', dur: 4.2, sky: 'dawn', day: 1, fadeIn: 0.4, fadeOut: 0.8,
        cam: [[150, 18, 160], [125, 52, 190], [100, 96, 225]], look: [[95, 12, 0], [75, 40, -150], [60, 80, -400]], fov: 62 },
      { card: 'end', name: 'end', dur: 5.8 },
    ],
  },
  2: {
    file: 'day-2-the-week.mp4',
    story: 3,
    style: 'sweep',
    grade: 'contrast(1.08) saturate(1.12) sepia(0.1) brightness(1.0)',
    segs: [
      { card: 'open', name: 'open', dur: 4.4 },
      { name: 'campus', dur: 3.6, sky: 'day', day: 6, fadeIn: 0.6,
        cam: [[250, 110, 260], [190, 70, 150], [140, 44, 70]], look: [[60, 0, -140], [60, 2, -150], [60, 6, -160]], fov: 64,
        titles: [T('A CAMPUS', 0.7, 3.4, 0.47, { size: 92, style: 'spread' })] },
      { name: 'booths', dur: 3.0, sky: 'dusk', day: 6,
        cam: [{ at: { area: 'WRC Ground', dx: -21, dz: 8 }, off: [9, 1.8, -9] }, { at: { area: 'WRC Ground', dx: -21, dz: 8 }, off: [4, 1.9, -11] }],
        look: [{ at: { area: 'WRC Ground', dx: -21, dz: 8 }, off: [0, 1.2, 0] }, { at: { area: 'WRC Ground', dx: -21, dz: 8 }, off: [-1, 1.2, 1] }], fov: 50,
        titles: [T('A FESTIVAL', 0.3, 2.85, 0.47, { size: 92, style: 'spread' })] },
      { name: 'crowd', dur: 3.0, sky: 'dusk', day: 7, crowdIn: true,
        gateCam: { back: [24, 17], up: [1.8, 2.3], side: [1.6, 0.6], lookUp: 1.8 }, fov: 50 },
      { name: 'kalki', dur: 3.2, sky: 'dusk', day: 6, kalki: { x: -40, z: 50, heading: 2, lights: true },
        orbit: { x: -40, z: 50, r: [6.4, 5.0], h: [0.75, 1.1], a: [3.75, 2.55], lookH: 0.95 }, fov: 46,
        titles: [T('ONE WEEK', 0.4, 3.0, 0.47, { size: 92, style: 'spread' })] },
      { name: 'cut', black: true, dur: 1.0 },
      { name: 'storm-kalki', dur: 2.8, ...NIGHT, power: 0, flashes: [0.15, 1.9],
        kalki: { x: 126, z: -216, heading: 2.3, lights: true },
        orbit: { x: 126, z: -216, r: [7, 5], h: [1.5, 1.0], a: [4.75, 5.45], lookH: 1, ahead: 6 }, fov: 50,
        titles: [T('THE STORM', 0.35, 2.6, 0.47, { size: 96, weight: 700, track: 0.26 })] },
      { name: 'blackout', dur: 2.6, ...NIGHT, flashes: [1.8],
        power: { keys: [[0, 1], [0.7, 0.2], [0.78, 1], [1.0, 0]] },
        cam: [[150, 30, 40], [132, 24, -8]], look: [[90, 10, -120], [86, 9, -140]], fov: 62,
        titles: [T('THE BLACKOUT', 1.05, 2.45, 0.47, { size: 96, weight: 700, track: 0.26 })] },
      { name: 'chase', dur: 3.4, ...NIGHT, power: 0,
        drive: { x: 171, z: -256, heading: 0.52, speed: 16, runUp: 2.0 },
        booms: [{ t: 0.9, back: 12, side: -5 }, { t: 1.7, back: 10, side: 4.5 }],
        track: { ahead: [9, 7], side: [-1.4, -2.2], h: [0.8, 1.0], lookH: 1.0 }, fov: 52,
        titles: [T('THE CHASE', 1.2, 3.2, 0.47, { size: 96, weight: 700, track: 0.26 })] },
      { name: 'pass', dur: 2.2, ...NIGHT, power: 0, flashes: [1.2],
        drive: { x: 171, z: -256, heading: 0.52, speed: 19, runUp: 2.4 },
        pass: { frac: 0.5, side: -4.2, h: 0.6, lookH: 0.8 }, fov: 56 },
      { name: 'lights-back', dur: 3.4, sky: 'night', power: [0, 1, 0.5, 2.0], day: 7,
        cam: [[6, 20, -36], [16, 17, -46]], look: [[48, 9, -82], [48, 10, -84]], fov: 52 },
      { name: 'sunrise', dur: 4.8, sky: 'dawn', day: 7, fadeOut: 0.9,
        cam: [[100, 96, 225], [125, 52, 190], [150, 24, 160]], look: [[60, 80, -400], [75, 40, -150], [95, 14, 0]], fov: 62,
        titles: [
          T('THE WAIT', 0.5, 4.5, 0.45, { size: 92, style: 'spread' }),
          T('IS ALMOST OVER', 1.4, 4.5, 0.52, { size: 92, style: 'spread' }),
        ] },
      { card: 'end', name: 'end', dur: 5.8 },
    ],
  },
  3: {
    file: 'day-3-the-race.mp4',
    story: 2,
    style: 'slam',
    race: true,
    grade: 'contrast(1.14) saturate(1.18) brightness(0.98)',
    // The race's own clock: the shots follow it (filmRace). Times are marks: the shots' names, the lights (L1-L3, GO)
    // and END (the last shot's end), each with an optional offset.
    titles: [
      { text: 'READY?', t0: 'grid+0.6', t1: 'grid+2.7', y: 0.42, size: 96, weight: 700, track: 0.28 },
      { text: '3', t0: 'L1', t1: 'L2', y: 0.42, size: 220, weight: 700, track: 0, style: 'slam' },
      { text: '2', t0: 'L2', t1: 'L3', y: 0.42, size: 220, weight: 700, track: 0, style: 'slam' },
      { text: '1', t0: 'L3', t1: 'GO', y: 0.42, size: 220, weight: 700, track: 0, style: 'slam' },
      { text: 'GO', t0: 'GO', t1: 'GO+0.8', y: 0.42, size: 200, weight: 700, track: 0.1, style: 'slam', gold: true },
      { text: 'NO BRAKES', t0: 'side+0.5', t1: 'side+2.6', y: 0.46, size: 96, weight: 700, track: 0.26, style: 'slam' },
      { text: 'NO MERCY', t0: 'chase+0.5', t1: 'chase+2.6', y: 0.46, size: 96, weight: 700, track: 0.26, style: 'slam' },
      { text: 'SOMETHING FAST', t0: 'END-4.2', t1: 'END-0.3', y: 0.45, size: 80, weight: 700, track: 0.22 },
      { text: 'IS COMING', t0: 'END-3.5', t1: 'END-0.3', y: 0.52, size: 80, weight: 700, track: 0.22 },
    ],
  },
  // The real campus (the drone survey's map) and the game's, straight down at the same scale: the map, a scan that
  // turns it into the game, a drop into the campus, landmarks from the air (name and coordinates), and the two
  // side by side (the real above, the game below) for the academic blocks, the ground and the hostels.
  4: {
    file: 'map-1-look-familiar.mp4',
    story: 3,
    style: 'scan',
    map: true,
    coords: latLon([40, -20]),
    grade: 'contrast(1.06) saturate(1.08)',
    segs: [
      { card: 'open', name: 'open', dur: 3.8 },
      { name: 'real', mapView: { c: [40, -20], h: [660, 610] }, dur: 4.5,
        titles: [T('LOOK FAMILIAR?', 0.6, 4.3, 0.5, { size: 104, weight: 700, track: 0.14, shade: true })] },
      { name: 'morph', dur: 5.0, sky: 'day', ...DAY, shadows: false, top: { c: [40, -20], h: [610, 560] }, wipe: [0.4, 2.6],
        titles: [T('MAPPED FROM THE SKY', 2.6, 4.85, 0.5, { size: 84, weight: 700, track: 0.18, shade: true })] },
      { name: 'drop', dur: 5.0, sky: 'day', ...DAY, shadows: false, drop: { c: [40, -20], h: 560, pos: [30, 95, 90], look: [40, 4, -60], fov: 55 },
        titles: [T('EVERY BUILDING', 2.7, 4.85, 0.47, { size: 92, weight: 700, track: 0.22 })] },
      { name: 'ric', dur: 3.2, sky: 'day', ...DAY, bshot: { ...RIC, yaw: -2.4, dist: [64, 56], up: [26, 21], arc: 0.45, lookH: 5 }, fov: 50,
        titles: [TAG('RESEARCH & INNOVATION CENTRE', RIC.c, 0.35, 3.05)] },
      { name: 'split-academic', dur: 4.0, sky: 'day', ...DAY, shadows: false, split: { c: [40, -60], h: [270, 240] } },
      { name: 'civil', dur: 3.2, sky: 'day', ...DAY, bshot: { ...CIVIL, yaw: 0.3, dist: [54, 47], up: [24, 20], arc: 0.45, lookH: 7 }, fov: 50,
        titles: [TAG('DEPARTMENT OF CIVIL ENGINEERING', CIVIL.c, 0.35, 3.05)] },
      { name: 'split-ground', dur: 4.0, sky: 'day', ...DAY, shadows: false, split: { c: [-30, 70], h: [310, 280], pills: [0.1, 1.8] },
        titles: [T('EVERY ROAD', 1.8, 3.85, 0.5, { size: 72, weight: 700, track: 0.24, shade: true })] },
      { name: 'admin', dur: 3.0, sky: 'day', ...DAY, bshot: { ...ADMIN, yaw: -2.6, dist: [52, 45], up: [20, 17], arc: 0.4, lookH: 3 }, fov: 50,
        titles: [TAG('ADMINISTRATIVE BLOCK', ADMIN.c, 0.35, 2.85)] },
      { name: 'split-hostels', dur: 4.0, sky: 'day', ...DAY, shadows: false, split: { c: [-50, 185], h: [280, 250], pills: [0.1, 1.8] },
        titles: [T('EVERY CORNER', 1.8, 3.85, 0.5, { size: 72, weight: 700, track: 0.24, shade: true })] },
      { name: 'golden', dur: 5.0, sky: 'dusk', ...DAY, fadeOut: 0.8,
        cam: [[-60, 45, 140], [-10, 120, 260]], look: [[40, 4, -40], [40, 0, -80]], fov: 58,
        titles: [
          T('YOUR CAMPUS.', 0.5, 4.7, 0.45, { size: 96, weight: 700, track: 0.2 }),
          T('LIKE NEVER BEFORE.', 1.4, 4.7, 0.52, { size: 96, weight: 700, track: 0.2 }),
        ] },
      { card: 'end', name: 'end', dur: 5.8 },
    ],
  },
  // The campus hour by hour, at eye level: the gate at dawn, the road in, the blocks, the workshops, the court, the
  // Civil block lit at dusk, the hostels at night, the whole campus lit up from above.
  5: {
    file: 'map-2-a-day-on-campus.mp4',
    story: 3,
    style: 'dawn',
    grade: 'contrast(1.06) saturate(1.1)',
    segs: [
      { card: 'open', name: 'open', dur: 3.8 },
      { name: 'gate', dur: 4.0, sky: 'dawn', ...DAY, fadeIn: 0.5,
        gateCam: { back: [17, 12], up: [1.7, 1.7], side: [1.4, 0.6], lookUp: 2.6 }, fov: 56,
        titles: [CLOCK('6:00 AM', 0.4, 3.85), TAG('MAIN GATE', GATE, 0.9, 3.85)] },
      { name: 'road', dur: 3.4, sky: 'day', ...DAY,
        cam: [[142, 1.7, -231], [127, 1.7, -218]], look: [[95, 2.2, -187], [90, 2.4, -178]], fov: 56,
        titles: [CLOCK('8:00 AM', 0.2, 3.25), TAG('THE MAIN ROAD', [120, -212], 0.6, 3.25)] },
      { name: 'library', dur: 3.4, sky: 'day', ...DAY, bshot: aim({ ...LIBRARY, yaw: -1.57, dist: [36, 30], up: [2.6, 2.6], arc: 0.3, lookH: 2.4 }), fov: 56,
        titles: [CLOCK('10:00 AM', 0.2, 3.25), TAG('WRC LIBRARY', LIBRARY.c, 0.6, 3.25)] },
      { name: 'ece', dur: 3.4, sky: 'day', ...DAY, bshot: aim({ ...ECE, yaw: 0.8, dist: [30, 27], up: [2.2, 2.2], arc: 0.12, lookH: 2.2 }), fov: 56,
        titles: [CLOCK('12:00 PM', 0.2, 3.25), TAG('ELECTRONICS & COMPUTER ENGINEERING', ECE.c, 0.6, 3.25)] },
      { name: 'workshop', dur: 3.4, sky: 'day', ...DAY, bshot: aim({ ...AUTO, yaw: -2.26, dist: [34, 28], up: [2.2, 2.2], arc: 0.3, lookH: 2.4 }), fov: 56,
        titles: [CLOCK('2:00 PM', 0.2, 3.25), TAG('AUTOMOBILE WORKSHOP', AUTO.c, 0.6, 3.25)] },
      { name: 'ground', dur: 3.4, sky: 'day', ...DAY, bshot: aim({ ...GROUND, yaw: 2.4, dist: [52, 46], up: [2.4, 2.8], arc: 0.3, lookH: 2 }), fov: 60,
        titles: [CLOCK('4:00 PM', 0.2, 3.25), TAG('WRC GROUND', GROUND.c, 0.6, 3.25)] },
      { name: 'civil', dur: 3.6, sky: 'dusk', ...DAY, power: 1, bshot: aim({ ...CIVIL, yaw: -0.4, dist: [44, 37], up: [2.2, 2.2], arc: 0.25, lookH: 7 }), fov: 58,
        titles: [CLOCK('6:00 PM', 0.2, 3.45), TAG('DEPARTMENT OF CIVIL ENGINEERING', CIVIL.c, 0.6, 3.45)] },
      { name: 'hostel', dur: 3.6, sky: 'night', ...DAY, power: 1, bshot: aim({ ...HOSTEL, yaw: -2.28, dist: [42, 35], up: [2.4, 2.4], arc: 0.25, lookH: 5 }), fov: 58,
        titles: [CLOCK('8:00 PM', 0.2, 3.45), TAG('BOYS HOSTEL', HOSTEL.c, 0.6, 3.45)] },
      { name: 'night', dur: 5.2, sky: 'night', ...DAY, power: 1, fadeOut: 0.8,
        orbit: { x: 40, z: -20, r: [190, 160], h: [95, 70], a: [0.55, 1.0], lookH: 0 }, fov: 58,
        titles: [
          CLOCK('10:00 PM', 0.2, 1.7),
          T('THE CAMPUS YOU KNOW', 1.6, 4.9, 0.45, { size: 84, weight: 700, track: 0.2 }),
          T("LIKE YOU'VE NEVER PLAYED IT", 2.4, 4.9, 0.52, { size: 84, weight: 700, track: 0.2 }),
        ] },
      { card: 'end', name: 'end', dur: 5.8 },
    ],
  },
  // The announcement: a question as the hook, the studio's card, NOW IT IS., then one feature a shot.
  6: {
    file: 'launch-1-what-if.mp4',
    story: 3,
    style: 'sweep',
    end: SLATE,
    grade: 'contrast(1.1) saturate(1.1)',
    segs: [
      { name: 'hook-pass', dur: 2.4, sky: 'dusk', ...DAY, fadeIn: 0.05,
        drive: { x: 171, z: -256, heading: 0.52, speed: 22, runUp: 2.6, boost: true }, pass: { frac: 0.45, side: -3.6, h: 0.55, lookH: 0.8 }, fov: 58,
        titles: [T('WHAT IF YOUR CAMPUS', 0.12, 2.35, 0.46, { ...BEAT, size: 92, track: 0.12 })] },
      { name: 'hook-drop', dur: 2.6, sky: 'day', ...DAY, shadows: false, drop: { c: [40, -20], h: 700, pos: [30, 95, 90], look: [40, 4, -60], fov: 55 },
        titles: [T('WAS A GAME?', 0.12, 2.5, 0.46, { ...BEAT, size: 112, track: 0.12 })] },
      { card: 'open', name: 'open', dur: 3.2, fast: true },
      { name: 'now', black: true, dur: 1.3, titles: [T('NOW IT IS.', 0.1, 1.25, 0.48, { ...BEAT, size: 116, track: 0.14, shade: false })] },
      { name: 'explore', dur: 3.0, sky: 'day', ...DAY, bshot: { ...ADMIN, yaw: -2.6, dist: [52, 45], up: [20, 17], arc: 0.4, lookH: 3 }, fov: 50,
        titles: [T('EXPLORE EVERY BUILDING', 0.35, 2.9, 0.47, BEAT), TAG('ADMINISTRATIVE BLOCK', ADMIN.c, 0.6, 2.9)] },
      { name: 'drive', dur: 3.0, sky: 'dusk', ...DAY, drive: { x: 126, z: -216, heading: 0.52, speed: 14, runUp: 1.6 },
        track: { ahead: [6.5, 5], side: [2.4, 1.7], h: [1.4, 1.1], lookH: 0.7 }, fov: 50,
        titles: [T('DRIVE THE CAMPUS', 0.35, 2.9, 0.47, BEAT)] },
      { name: 'race', dur: 3.4, race: [{ kind: 'launch', dur: 3.4 }], titles: [T('RACE YOUR FRIENDS', 0.7, 3.3, 0.47, BEAT)] },
      { name: 'storm', dur: 2.8, ...NIGHT, power: 0, flashes: [0.3, 1.6], kalki: { x: 126, z: -216, heading: 2.3, lights: true },
        orbit: { x: 126, z: -216, r: [7, 5], h: [1.5, 1.0], a: [4.75, 5.45], lookH: 1, ahead: 6 }, fov: 50,
        titles: [T('SURVIVE THE STORM', 0.35, 2.7, 0.47, BEAT)] },
      WALK('LIVE THE FEST'),
      { name: 'crew', dur: 3.2, sky: 'dusk', ...DAY, kalki: CREW_K, labels: NAMES, crew: { ...CREW, dist: [11, 9], h: [1.6, 1.5], lookH: 1.15 }, fov: 46,
        titles: [T('MEET THE CREW', 0.4, 3.1, 0.16, BEAT)] },
      { name: 'chase', dur: 2.4, ...NIGHT, power: 0, drive: { x: 171, z: -256, heading: 0.52, speed: 16, runUp: 2.0 },
        booms: [{ t: 0.45, back: 12, side: -5 }, { t: 1.25, back: 10, side: 4.5 }], track: { ahead: [9, 7], side: [-1.4, -2.2], h: [0.8, 1.0], lookH: 1.0 }, fov: 52 },
      { name: 'stories', dur: 4.6, sky: 'night', ...DAY, power: 1, fadeOut: 0.6,
        orbit: { x: 40, z: -20, r: [190, 160], h: [95, 70], a: [0.55, 1.0], lookH: 0 }, fov: 58,
        titles: [T('THREE STORIES.', 0.35, 4.4, 0.45, BIG), T('ONE CAMPUS.', 1.35, 4.4, 0.52, BIG)] },
      { card: 'end', name: 'end', dur: 6.0 },
    ],
  },
  // The buggy: its headlights waking in the dark as the hook, then like a car's launch: the reveal, the details,
  // driving, the boost, the jump, the night, the chase, and the last line at sunset.
  7: {
    file: 'launch-2-meet-kalki.mp4',
    story: 3,
    style: 'slam',
    end: SLATE,
    grade: 'contrast(1.14) saturate(1.12) brightness(0.98)',
    segs: [
      { name: 'hook', dur: 2.8, ...NIGHT, weather: 'drizzle', power: 0, flashes: [2.25], fadeIn: 0.05,
        kalki: { x: -40, z: 50, heading: 2, lights: false, lightsOn: 0.7 },
        orbit: { x: -40, z: 50, r: [4.4, 3.7], h: [0.75, 0.65], a: [2.35, 1.95], lookH: 0.6 }, fov: 40,
        titles: [T('READY TO RIDE?', 1.0, 2.75, 0.47, { ...BEAT, size: 100, track: 0.12 })] },
      { card: 'open', name: 'open', dur: 2.8, fast: true },
      { name: 'reveal', dur: 3.4, sky: 'dusk', ...DAY, kalki: { x: -40, z: 50, heading: 2, lights: true },
        orbit: { x: -40, z: 50, r: [6.8, 5.6], h: [0.6, 1.2], a: [2.9, 1.9], lookH: 0.8 }, fov: 44,
        titles: [T('MEET KALKI', 0.5, 3.3, 0.16, { ...BEAT, size: 124, track: 0.2 })] },
      { name: 'wheel', dur: 2.4, sky: 'dusk', ...DAY, kalki: { x: -40, z: 50, heading: 2, lights: true },
        orbit: { x: -40, z: 50, r: [3.1, 2.8], h: [0.45, 0.5], a: [3.2, 2.85], lookH: 0.45 }, fov: 40,
        titles: [T('BUILT FOR THE CAMPUS', 0.35, 2.35, 0.16, BEAT)] },
      { name: 'cage', dur: 2.2, sky: 'dusk', ...DAY, kalki: { x: -40, z: 50, heading: 2, lights: true },
        orbit: { x: -40, z: 50, r: [4.2, 4.0], h: [3.2, 3.6], a: [4.2, 4.9], lookH: 0.6 }, fov: 46 },
      { name: 'drive', dur: 3.0, sky: 'day', ...DAY, drive: { x: 126, z: -216, heading: 0.52, speed: 14, runUp: 1.6 },
        track: { ahead: [6, 4.8], side: [2.6, 1.9], h: [1.3, 1.1], lookH: 0.7 }, fov: 50,
        titles: [T('TAKE THE WHEEL', 0.35, 2.9, 0.47, BEAT)] },
      { name: 'boost', dur: 2.4, sky: 'dusk', ...DAY, drive: { x: 171, z: -256, heading: 0.52, speed: 24, runUp: 2.6, boost: true },
        pass: { frac: 0.45, side: -3.4, h: 0.5, lookH: 0.8 }, fov: 58,
        titles: [T('HIT THE BOOST', 0.15, 2.3, 0.47, BEAT)] },
      { name: 'race', dur: 6.0, race: [{ kind: 'jump', dur: 3.6 }, { kind: 'spot', dur: 2.4, skip: 0.7, fov: 54, set: { kind: 'spot-set', dur: 2.4, frac: 0.6, lat: [3.4, 4.4], up: [0.45, 0.8], latPref: 3.4 } }],
        titles: [T('CATCH SOME AIR', 0.5, 3.45, 0.47, BEAT), T('OWN THE TRACK', 3.85, 5.9, 0.47, BEAT)] },
      { name: 'night', dur: 3.0, ...NIGHT, power: 0, flashes: [0.55, 2.2], drive: { x: 126, z: -216, heading: 0.52, speed: 12, runUp: 1.4 },
        track: { ahead: [6.2, 4.6], side: [2.6, 1.9], h: [1.5, 1.2], lookH: 0.7 }, fov: 48,
        titles: [T('OWN THE NIGHT', 0.45, 2.9, 0.47, BEAT)] },
      { name: 'chase', dur: 3.0, ...NIGHT, power: 0, drive: { x: 171, z: -256, heading: 0.52, speed: 16, runUp: 2.0 },
        booms: [{ t: 0.6, back: 12, side: -5 }, { t: 1.4, back: 10, side: 4.5 }], track: { ahead: [9, 7], side: [-1.4, -2.2], h: [0.8, 1.0], lookH: 1.0 }, fov: 52 },
      { name: 'sunset', dur: 3.8, sky: 'dusk', ...DAY, fadeOut: 0.6, kalki: { x: -40, z: 50, heading: 2, lights: true },
        orbit: { x: -40, z: 50, r: [9, 12], h: [1.2, 3.5], a: [1.7, 1.2], lookH: 0.8 }, fov: 46,
        titles: [T('YOUR RIDE IS READY.', 0.45, 3.65, 0.16, { ...BIG, size: 88, shade: true })] },
      { card: 'end', name: 'end', dur: 6.0 },
    ],
  },
  // The people: a face in the storm as the hook, the studio's card, the cast by name and role, friends, rivals,
  // the fest, the crew, and the stories.
  8: {
    file: 'launch-3-every-face.mp4',
    story: 3,
    style: 'storm',
    end: SLATE,
    grade: 'contrast(1.1) saturate(1.02) brightness(0.98)',
    segs: [
      { name: 'hook', dur: 3.0, ...NIGHT, power: 1, flashes: [0.25, 1.1, 2.0], fadeIn: 0.05,
        cast: { who: 'Krishna Dai', ...KRISHNA_AT, dist: [2.6, 2.1], h: 1.6, lookH: 1.55, arc: 0.15, side: 0.3 }, fov: 38,
        titles: [T('EVERYONE HERE', 0.3, 2.9, 0.16, { ...BEAT, size: 88 }), T('HAS A SECRET.', 1.2, 2.9, 0.23, { ...BEAT, size: 88 })] },
      { card: 'open', name: 'open', dur: 3.4, fast: true },
      { name: 'raju', dur: 2.8, sky: 'day', ...DAY, kalki: { x: before(RAJU_AT, -0.8, 2.6)[0], z: before(RAJU_AT, -0.8, 2.6)[1], heading: RAJU_AT.facing + Math.PI / 2, lights: false },
        cast: { who: 'Jay', ...RAJU_AT, dist: [3.8, 3.0], h: 1.6, lookH: 1.4, arc: 0.3, side: 0.7 }, fov: 42,
        titles: [CAST('JAY', 'THE MECHANIC', 0.4, 2.7)] },
      { name: 'coder', dur: 2.8, sky: 'day', ...DAY, cast: { who: 'Sumit', ...SUMIT_AT, dist: [3.4, 2.6], h: 1.6, lookH: 1.45, arc: 0.3, side: -0.5 }, fov: 42,
        titles: [CAST('SUMIT', 'THE CODER', 0.4, 2.7)] },
      { name: 'pema', dur: 2.8, sky: 'day', ...DAY, cast: { who: 'Lucia', ...PEMA_AT, dist: [3.4, 2.6], h: 1.6, lookH: 1.45, arc: 0.3, side: 0.5 }, fov: 42,
        titles: [CAST('LUCIA', 'THE PLANNER', 0.4, 2.7)] },
      { name: 'bahadur', dur: 2.8, sky: 'dusk', ...DAY, power: 1,
        cast: { who: 'Mama', ...BAHADUR_AT, dist: [3.4, 2.6], h: 1.6, lookH: 1.5, arc: 0.3, side: -0.5 }, fov: 42,
        titles: [CAST('MAMA', 'THE NIGHT GUARD', 0.4, 2.7)] },
      { name: 'friends', dur: 2.8, sky: 'day', ...DAY, group: { idx: [3, 30, 28, 31], at: [-52, 52], r: 1.15 },
        bshot: { c: [-52, 52], w: 2, l: 2, yaw: 0.6, all: true, dist: [5.4, 4.4], up: [1.7, 1.55], arc: 0.5, lookH: 1.35 }, fov: 46,
        titles: [T('MAKE FRIENDS', 0.35, 2.7, 0.16, BEAT)] },
      { name: 'rivals', dur: 3.0, race: [{ kind: 'side', dur: 3.0, skip: 1.0 }], titles: [T('MAKE RIVALS', 0.35, 2.9, 0.16, BEAT)] },
      WALK('JOIN THE FEST'),
      { name: 'crew', dur: 3.4, sky: 'dusk', ...DAY, kalki: CREW_K, labels: NAMES, crew: { ...CREW, dist: [11, 9], h: [1.6, 1.5], lookH: 1.15 }, fov: 46,
        titles: [T('ONE CREW.', 0.45, 3.3, 0.16, { ...BIG, size: 108, shade: true })] },
      { name: 'stories', dur: 3.0, ...NIGHT, power: 0, flashes: [0.3, 1.8],
        cam: [[150, 30, 40], [132, 24, -8]], look: [[90, 10, -120], [86, 9, -140]], fov: 62,
        titles: [T('THREE STORIES.', 0.3, 2.9, 0.47, { ...BIG, shade: true })] },
      { name: 'campus', dur: 3.6, sky: 'dawn', ...DAY, fadeOut: 0.6,
        cam: [[150, 18, 160], [125, 52, 190], [100, 96, 225]], look: [[95, 12, 0], [75, 40, -150], [60, 80, -400]], fov: 62,
        titles: [T('ONE CAMPUS.', 0.3, 3.4, 0.45, BIG), T('WHO WILL YOU BE?', 1.4, 3.4, 0.52, { ...BIG, size: 80 })] },
      { card: 'end', name: 'end', dur: 6.0 },
    ],
  },
  // The view: slow held shots of the campus and the real range behind it (Machhapuchhre, Annapurna South), from
  // first light to dusk; then the storm, the lights out, a flash on the mountains, and SOMETHING IS COMING.
  // Telephoto keys are absolute (a fourth `true`), aimed from the summits' real coordinates.
  9: {
    file: 'day-4-the-view.mp4',
    story: 2,
    style: 'dawn',
    grade: 'contrast(1.06) saturate(1.08)',
    segs: [
      { card: 'open', name: 'open', dur: 4.0 },
      { name: 'first-light', dur: 5.4, sky: 'dawn', ...DAY, fadeIn: 0.8, fadeOut: 0.35,
        cam: [[40, 95, 150, true], [36, 98, 138, true]], look: [[-389, 554, -2784, true], [-351, 582, -2797, true]], fov: [26, 22],
        titles: [TAG('MACHHAPUCHHRE · 6,993 M', [-2960, -26960], 1.0, 5.1)] },
      { name: 'rise', dur: 5.6, sky: 'dawn', ...DAY, fadeIn: 0.35,
        cam: [[60, 20, 160], [58, 46, 175], [55, 90, 198]], look: [[55, 10, 90, true], [45, 60, -400, true], [35, 180, -1300, true]], fov: 58,
        titles: [T('THE MOUNTAINS', 1.2, 5.4, 0.45, { size: 92, style: 'spread' }), T('ARE REAL', 2.0, 5.4, 0.52, { size: 92, style: 'spread' })] },
      { name: 'campus', dur: 5.0, sky: 'day', ...DAY,
        cam: [[250, 110, 290], [205, 88, 200], [165, 66, 120]], look: [[60, 10, -150], [60, 14, -160], [58, 20, -170]], fov: 52,
        titles: [T('THE CAMPUS', 0.6, 4.8, 0.45, { size: 92, style: 'spread' }), T('IS REAL', 1.4, 4.8, 0.52, { size: 92, style: 'spread' })] },
      { name: 'kalki', dur: 4.4, sky: 'dusk', ...DAY, kalki: { x: -40, z: 50, heading: 2, lights: true },
        orbit: { x: -40, z: 50, r: [6.8, 5.2], h: [0.7, 1.05], a: [2.7, 1.5], lookH: 0.95 }, fov: 40 },
      { name: 'alpenglow', dur: 5.2, sky: 'dusk', ...DAY, fadeOut: 0.5,
        cam: [[-20, 150, 120, true], [-14, 151, 114, true]], look: [[-1419, 497, -2511, true], [-1034, 483, -2688, true]], fov: 28,
        titles: [TAG('ANNAPURNA SOUTH · 7,219 M', [-16656, -29197], 0.8, 4.9)] },
      { name: 'storm', dur: 4.6, ...NIGHT, power: 0, flashes: [1.3, 3.4], fadeIn: 0.4,
        cam: [[205, 70, 120], [170, 46, 40], [140, 30, -20]], look: [[95, 6, -120], [90, 6, -140], [85, 8, -160]], fov: 66 },
      { name: 'text-coming', black: true, dur: 3.4, titles: [
        T('SOMETHING', 0.3, 3.2, 0.45, { size: 104, weight: 700, track: 0.24 }),
        T('IS COMING', 1.2, 3.2, 0.53, { size: 104, weight: 700, track: 0.24 }),
      ] },
      { name: 'dawn', dur: 4.4, sky: 'dawn', day: 1, fadeIn: 0.4, fadeOut: 0.8,
        cam: [[150, 18, 160], [125, 52, 190], [100, 96, 225]], look: [[95, 12, 0], [75, 40, -150], [60, 80, -400]], fov: 62 },
      { card: 'end', name: 'end', dur: 5.8 },
    ],
  },
};

// ------------------------------------------------------------------ server, browser, ffmpeg
const executablePath = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => existsSync(p));
const server = await createServer({ root, configFile: join(root, 'vite.config.ts'), logLevel: 'warn', server: { port, strictPort: true, hmr: false, watch: null } });
await server.listen();
const launch = () => chromium.launch({ executablePath, headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist', '--disable-domain-blocking-for-3d-apis', '--autoplay-policy=no-user-gesture-required'] });

/** A save for the story: story 3 at fest week's end (the festival dressing is there to call up), story 2 at its start. */
function saveFor(story) {
  return {
    version: 1, storyVersion: story, name: 'Player', roll: 'PAS000REL000', story: story === 3 ? 35 : 0, current: null,
    unlocks: story === 3 ? ['board', 'grip', 'boost', 'engine', 'hero'] : [], campaign: story === 3 ? { v: 1, day: 7 } : null,
    passes: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
    coins: 0, xp: 0, stars: {}, best: {}, clues: {},
  };
}

/** The game in a new tab, ready to film: no UI, no text in the world, the clock under our control. */
async function openGame(reel) {
  const story = reel.story;
  const browser = await launch();
  const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });
  page.on('pageerror', (e) => console.error('[page]', e.message));
  await page.addInitScript(([save, story]) => {
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1');
      localStorage.clear();
      localStorage.setItem('campus-blackout-profile-v1', JSON.stringify(save));
      localStorage.setItem('campus-story-choice', String(story));
    }
    let s = 0x2f6e2b1;
    Math.random = () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    // No text in the world: signs, banners, boards and screens are drawn blank (the reels name nothing). The
    // film's own titles draw with the originals.
    const P = CanvasRenderingContext2D.prototype;
    const ft = P.fillText;
    const st = P.strokeText;
    window.__ft = ft;
    window.__st = st;
    P.fillText = function (...a) { if (this.canvas && this.canvas.__film) return ft.apply(this, a); };
    P.strokeText = function (...a) { if (this.canvas && this.canvas.__film) return st.apply(this, a); };
    const raf = window.requestAnimationFrame.bind(window);
    const queue = [];
    const cap = { manual: false, now: 0, lost: false };
    window.requestAnimationFrame = (cb) => (cap.manual ? queue.push(cb) : raf(cb));
    cap.start = () => {
      cap.now = performance.now();
      cap.manual = true;
    };
    cap.step = (ms) => {
      cap.now += ms;
      for (const cb of queue.splice(0)) cb(cap.now);
    };
    document.addEventListener('webglcontextlost', () => (cap.lost = true), true);
    window.__cap = cap;
  }, [saveFor(story), story]);
  try {
    await page.goto(`http://localhost:${port}/campus.html?test&quality=high&debug=1&story=${story}`, { waitUntil: 'commit', timeout: 240000 });
    await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 300000 });
    const err = await page.evaluate(() => window.__error);
    if (err) throw new Error(err);
  } catch (e) {
    await browser.close();
    throw e;
  }
  await page.addStyleTag({ content: '#ui, .vignette, .cq-debug { display: none !important; }' });
  await page.waitForSelector('.m-mi', { timeout: 60000 }).catch(() => {});
  await page.waitForTimeout(2000);
  await page.evaluate(async () => { for (const w of [500, 600, 700]) await document.fonts.load(`${w} 80px "Barlow Condensed"`); });
  await page.evaluate(installOverlay, { W, H, logos: LOGOS, map: reel.map ? MAP : null });
  await page.evaluate(installFilm, { W, H, grade: reel.grade });
  // Frames of the game's clock (60 a second of game time, or fewer milliseconds each for slow motion).
  const step = (frames, ms = 1000 / 60) => page.evaluate(async ([n, ms]) => {
    const gl = window.__campus.renderer.getContext();
    for (let i = 0; i < n; i += 1) {
      window.__cap.step(ms);
      gl.finish();
      await new Promise((r) => setTimeout(r, 0));
    }
  }, [frames, ms]);
  return { browser, page, step };
}

/** A blank page for the studio's cards, the titles on black and the drone map (no game). */
async function openCardPage(map = null) {
  const browser = await launch();
  const page = await browser.newPage({ viewport: { width: W, height: H } });
  // The titles' typeface (the game's own Barlow Condensed), inlined: a blank page may not load the game's fonts.
  const font = (w) => `@font-face { font-family: 'Barlow Condensed'; src: url(data:font/woff2;base64,${readFileSync(join(root, `src/fonts/barlow-condensed-${w}-latin.woff2`)).toString('base64')}) format('woff2'); font-weight: ${w}; }`;
  await page.setContent(`<style>${[500, 600, 700].map(font).join(' ')} body { margin: 0; background: #000; }</style>`);
  await page.evaluate(async () => { for (const w of [500, 600, 700]) await document.fonts.load(`${w} 80px "Barlow Condensed"`); });
  await page.evaluate(installOverlay, { W, H, logos: LOGOS, map });
  await page.evaluate(({ W, H }) => {
    const out = document.createElement('canvas');
    out.__film = true;
    out.width = W;
    out.height = H;
    const ctx = out.getContext('2d');
    window.__cardFrame = (t, titles, card, view) => {
      if (card) window.__ov.card(ctx, t, card);
      else if (view) window.__ov.mapFrame(ctx, t, view);
      else {
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, W, H);
      }
      window.__ov.titles(ctx, t, titles ?? []);
      return out.toDataURL('image/jpeg', 0.94).split(',')[1];
    };
  }, { W, H });
  return { browser, page };
}

/** ffmpeg reading JPEG frames on stdin: the reel's picture, grained and scaled to 1080x1920. */
function encoder(file) {
  const ff = spawn(FFMPEG, [
    '-y', '-hide_banner', '-loglevel', 'error',
    '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', 'pipe:0',
    // The JPEG frames are full-range BT.601: out as the limited-range BT.709 the platforms expect (or they wash out).
    '-vf', 'scale=1080:1920:flags=lanczos:in_range=full:out_range=limited:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p,noise=alls=6:allf=t+u,vignette=angle=PI/5',
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '18', '-maxrate', '14M', '-bufsize', '28M', '-profile:v', 'high',
    '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-r', String(FPS), file,
  ], { stdio: ['pipe', 'inherit', 'inherit'] });
  const done = new Promise((res, rej) => ff.on('exit', (c) => (c === 0 ? res() : rej(new Error(`ffmpeg exited ${c}`)))));
  const write = (buf) => new Promise((res) => (ff.stdin.write(buf) ? res() : ff.stdin.once('drain', res)));
  return { write, end: async () => { ff.stdin.end(); await done; } };
}

/** The picture and the score into the reel (AAC, loudness for phones, quick start). */
function mux(video, wav, file) {
  return new Promise((res, rej) => {
    const ff = spawn(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', '-i', video, '-i', wav,
      '-af', 'loudnorm=I=-14:TP=-1.5:LRA=11,alimiter=limit=0.84:level=disabled', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-shortest', '-movflags', '+faststart', file], { stdio: 'inherit' });
    ff.on('exit', (c) => (c === 0 ? res() : rej(new Error(`ffmpeg mux exited ${c}`))));
  });
}

// ------------------------------------------------------------------ filming
/** One shot of the game (its own browser): its frames, and Kalki's speed and distance per frame when it drives. */
async function filmShot(reel, shot) {
  const count = Math.round(shot.dur * FPS);
  let game;
  try {
    game = await openGame(reel);
  } catch (e) {
    console.warn(`  ${shot.name}: the game didn't start (${e.message})`);
    return null;
  }
  const { browser, page, step } = game;
  try {
    await page.evaluate(() => window.__cap.start());
    await page.evaluate((s) => window.__film.setup(s), shot);
    await page.evaluate((s) => window.__film.at(s, 0), shot);
    await step(SETTLE + (shot.weather === 'storm' ? 150 : 0));
    const frames = [];
    const drive = [];
    for (let f = 0; f < count; f += 1) {
      const t = f / FPS;
      const info = await page.evaluate(([s, t]) => window.__film.at(s, t), [shot, t]);
      if (info) drive.push([+info.speed.toFixed(2), +info.dist.toFixed(2)]);
      // (`rate` under 1: slow motion.)
      await step(2, (1000 / 60) * (shot.rate ?? 1));
      const head = shot.fadeIn ?? 0.12;
      const tail = shot.fadeOut ?? 0.12;
      const black = Math.min(1, Math.max(0, 1 - t / head, 1 - (shot.dur - t) / tail));
      const b64 = await page.evaluate(([b, gt, titles]) => window.__film.grab(b, gt, titles), [black, t, shot.titles ?? []]);
      frames.push(Buffer.from(b64, 'base64'));
    }
    const lost = (await page.evaluate(() => window.__cap.lost)) || frames[count >> 1].length < 8000;
    return lost ? null : { frames, drive };
  } finally {
    await browser.close();
  }
}

/** A card or titles on black, in the card page. */
async function filmCard(cards, reel, seg) {
  const count = Math.round(seg.dur * FPS);
  const card = seg.card ? { kind: seg.card, style: reel.style, dur: seg.dur, coords: reel.coords, fast: !!seg.fast, ...(seg.card === 'end' ? reel.end ?? {} : {}) } : null;
  const view = seg.mapView ? { ...seg.mapView, dur: seg.dur } : null;
  const frames = [];
  for (let f = 0; f < count; f += 1) {
    const b64 = await cards.page.evaluate(([t, titles, card, view]) => window.__cardFrame(t, titles, card, view), [f / FPS, seg.titles ?? [], card, view]);
    frames.push(Buffer.from(b64, 'base64'));
  }
  return frames;
}

/** What the score needs to know about a segment that starts at `t` (s into the reel). */
function segPlan(seg, t, drive, race = null) {
  const kind = seg.card ?? (seg.black ? 'black' : seg.mapView ? 'map' : 'shot');
  const p = seg.power;
  return {
    name: seg.name, kind, t, dur: Math.round(seg.dur * FPS) / FPS,
    titles: (seg.titles ?? []).map((x) => t + x.t0),
    tags: (seg.titles ?? []).filter((x) => x.style === 'tag').map((x) => t + x.t0),
    clocks: (seg.titles ?? []).filter((x) => x.style === 'clock').map((x) => t + x.t0),
    big: (seg.titles ?? []).filter((x) => x.style !== 'tag' && x.style !== 'clock' && x.style !== 'cast').map((x) => t + x.t0),
    casts: (seg.titles ?? []).filter((x) => x.style === 'cast').map((x) => t + x.t0),
    fast: !!seg.fast,
    race: race ?? null,
    flashes: (seg.flashes ?? []).map((f) => t + f),
    lightsOn: seg.kalki?.lightsOn !== undefined ? t + seg.kalki.lightsOn : null,
    gate: seg.gateClose ? t + seg.gateClose[0] : null,
    powerKeys: p && !Array.isArray(p) && typeof p === 'object' ? p.keys.map(([k, v]) => [t + k, v]) : null,
    powerRamp: Array.isArray(p) ? [t + p[2], t + p[3]] : null,
    booms: (seg.booms ?? []).map((b) => t + b.t),
    drive: drive && drive.length ? drive : null,
  };
}

/** Every reel but the race: every segment (a game shot retried if the GPU drops out), in order, into the picture. */
async function filmReel(id) {
  const reel = REELS[id];
  const enc = encoder(join(WORK, `_${id}-video.mp4`));
  const cards = await openCardPage(reel.map ? MAP : null);
  let t0 = 0;
  const segs = [];
  try {
    for (const seg of reel.segs) {
      let frames = null;
      let drive = null;
      let race = null;
      if (seg.card || seg.black || seg.mapView) frames = await filmCard(cards, reel, seg);
      else if (seg.race) {
        for (let attempt = 1; !frames; attempt += 1) {
          if (attempt > 3) throw new Error(`reel ${id} shot ${seg.name}: the graphics context kept dropping out`);
          const r = await filmRaceBlock(reel, seg);
          if (r) {
            frames = r.frames;
            race = { speeds: r.speeds, slow: r.slow };
          }
        }
      } else {
        for (let attempt = 1; !frames; attempt += 1) {
          if (attempt > 3) throw new Error(`reel ${id} shot ${seg.name}: the graphics context kept dropping out`);
          const r = await filmShot(reel, seg);
          if (r) ({ frames, drive } = r);
        }
      }
      for (const fr of frames) await enc.write(fr);
      console.log(`  reel ${id} · ${seg.name}: ${frames.length} frames`);
      segs.push(segPlan(seg, t0, drive, race));
      t0 += frames.length / FPS;
    }
  } finally {
    await cards.browser.close();
  }
  await enc.end();
  return { duration: t0, segs };
}

/**
 * A race segment inside a reel (story 2's go-kart race, its own browser): the race started as at the desk, then its
 * shots in order. `launch` films from behind the grid with GO 0.3 s in; the others first wait for GO, skip
 * `skip` s of the race, set their camera up (`set`) and film: `jump` a ramp in slow motion, as in reel 3.
 */
async function filmRaceBlock(reel, seg) {
  let game;
  try {
    game = await openGame({ ...reel, story: 2, map: false });
  } catch (e) {
    console.warn(`  ${seg.name}: the game didn't start (${e.message})`);
    return null;
  }
  const { browser, page, step } = game;
  const frames = [];
  const speeds = [];
  const slow = [];
  let lt = 0;
  const shoot = async (cam, rate = 1) => {
    await page.evaluate((c) => window.__film.raceCam(c), cam);
    await step(2, (1000 / 60) * rate);
    const info = await page.evaluate(() => window.__film.raceInfo());
    const black = Math.min(1, Math.max(0, 1 - lt / (seg.fadeIn ?? 0.12), 1 - (seg.dur - lt) / (seg.fadeOut ?? 0.12)));
    const b64 = await page.evaluate(([b, gt, ti]) => window.__film.grab(b, gt, ti), [black, lt, seg.titles ?? []]);
    frames.push(Buffer.from(b64, 'base64'));
    speeds.push(+info.speed.toFixed(2));
    slow.push(+rate.toFixed(3));
    lt += 1 / FPS;
    return info;
  };
  const stage = () => page.evaluate(() => window.__film.raceInfo().stage);
  try {
    await page.evaluate(() => window.__cap.start());
    await page.evaluate(() => window.__debug.jump(0));
    await step(90);
    await page.evaluate(() => {
      const c = window.__campus;
      c.missions.stop();
      if (c.cutscenes.playing) c.cutscenes.skip();
      if (c.cinema.playingShots) c.cinema.skip();
      if (c.ui.modal) c.ui.close();
      c.race.autopilot = true;
      void c.registerRace();
    });
    await step(20);
    await page.waitForSelector('.race-signup', { state: 'attached', timeout: 20000 });
    await page.keyboard.press('KeyE');
    for (let i = 0; i < 300 && (await page.evaluate(() => window.__campus.race.state)) === 'idle'; i += 1) await step(2);
    let started = false;
    for (const sub of seg.race) {
      const n = Math.round(sub.dur * FPS);
      if (sub.kind === 'launch') {
        // The third light, then 0.6 s: GO comes 0.3 s into the shot.
        for (let i = 0; i < 900 && (await stage()) < 3; i += 1) await step(2);
        await step(36);
        for (let k = 0; k < n; k += 1) await shoot({ kind: 'behind', k: k / n });
        started = true;
        continue;
      }
      if (!started) {
        for (let i = 0; i < 1200 && (await stage()) < 4; i += 1) await step(2);
        started = true;
      }
      if (sub.skip) await step(Math.round(sub.skip * 60));
      if (sub.kind === 'jump') {
        const lip = await page.evaluate(() => window.__film.nextLip(30));
        if (lip === null) {
          for (let k = 0; k < n; k += 1) await shoot({ kind: 'chase', k: k / n });
          continue;
        }
        for (let i = 0; i < 900; i += 1) {
          if ((await page.evaluate((s) => window.__film.leadGap(s), lip)) < 26) break;
          await step(4);
        }
        await page.evaluate((s) => window.__film.raceCam({ kind: 'jump-set', s }), lip);
        let trig = -1;
        for (let k = 0; k < n; k += 1) {
          const since = trig < 0 ? -1 : k - trig;
          const rate = since < 0 ? 1 : since < 8 ? 1 - 0.78 * (since / 8) : since < 60 ? 0.22 : Math.min(1, 0.22 + ((since - 60) / 14) * 0.78);
          const info = await shoot({ kind: 'jump', k: k / n }, rate);
          if (trig < 0 && (info.jumpAir > 0.02 || info.jumpGap < 1.5)) trig = k;
        }
        continue;
      }
      if (sub.set) await page.evaluate((c) => window.__film.raceCam(c), sub.set);
      for (let k = 0; k < n; k += 1) await shoot({ kind: sub.kind, k: k / n, fov: sub.fov });
    }
    const lost = (await page.evaluate(() => window.__cap.lost)) || frames[frames.length >> 1].length < 8000;
    return lost ? null : { frames, speeds, slow };
  } finally {
    await browser.close();
  }
}

/**
 * Reel 3: the go-kart race, filmed as it runs (the player's buggy on autopilot), on cameras of our own: the grid and
 * the lights, the launch from behind, alongside the pack, a low corner, the chase, a jump in slow motion, the pack
 * rushing past, a three-quarter view, an aerial pull-away. The race keeps going between shots (time skipped, not
 * filmed). The studio's cards and the title on black are drawn in the same page.
 */
async function filmRace(id) {
  const reel = REELS[id];
  const game = await openGame(reel);
  const { browser, page, step } = game;
  const enc = encoder(join(WORK, `_${id}-video.mp4`));
  const marks = {};
  const speeds = [];
  const slow = [];
  const segs = [];
  let t = 0;
  const put = async (b64, speed, rate) => {
    await enc.write(Buffer.from(b64, 'base64'));
    speeds.push(+speed.toFixed(2));
    slow.push(+rate.toFixed(3));
    t += 1 / FPS;
  };
  const card = async (name, kind, dur) => {
    marks[name] = t;
    segs.push({ name, kind, t, dur });
    const spec = { kind, style: reel.style, dur };
    for (let f = 0, n = Math.round(dur * FPS); f < n; f += 1) await put(await page.evaluate(([lt, c]) => window.__film.cardFrame(lt, c), [f / FPS, spec]), -1, 1);
  };
  const black = async (name, dur, titles) => {
    marks[name] = t;
    segs.push({ name, kind: 'black', t, dur, titles: titles.map((x) => t + x.t0) });
    for (let f = 0, n = Math.round(dur * FPS); f < n; f += 1) await put(await page.evaluate(([lt, ti]) => window.__film.grab(1, lt, ti), [f / FPS, titles]), -1, 1);
  };
  const shot = (name) => {
    marks[name] = t;
    segs.push({ name, kind: 'shot', t });
  };
  const frame = async (cam, blackA = 0, rate = 1) => {
    await page.evaluate((c) => window.__film.raceCam(c), cam);
    await step(2, (1000 / 60) * rate);
    const info = await page.evaluate(() => window.__film.raceInfo());
    const titles = resolveTitles(reel.titles, marks);
    const b64 = await page.evaluate(([b, gt, ti]) => window.__film.grab(b, gt, ti), [blackA, t, titles]);
    await put(b64, info.speed, rate);
    return info;
  };
  try {
    await page.evaluate(() => window.__cap.start());
    await card('open', 'open', 4.0);
    // Into free roam, then the race (signed up as at the desk), the player's buggy on autopilot.
    await page.evaluate(() => window.__debug.jump(0));
    await step(90);
    await page.evaluate(() => {
      const c = window.__campus;
      c.missions.stop();
      if (c.cutscenes.playing) c.cutscenes.skip();
      if (c.cinema.playingShots) c.cinema.skip();
      if (c.ui.modal) c.ui.close();
      c.race.autopilot = true;
      void c.registerRace();
    });
    await step(20);
    // (The UI is hidden while filming: the card is there, not visible; E still answers it.)
    await page.waitForSelector('.race-signup', { state: 'attached', timeout: 20000 });
    await page.keyboard.press('KeyE');
    for (let i = 0; i < 300 && (await page.evaluate(() => window.__campus.race.state)) === 'idle'; i += 1) await step(2);
    // The intro: skipped to a moment before the lights, then filmed.
    for (let i = 0; i < 400 && (await page.evaluate(() => window.__campus.race.state)) === 'intro'; i += 1) {
      if ((await page.evaluate(() => window.__film.raceInfo().t)) > 2.6) break;
      await step(2);
    }
    // 1. The grid, from high in front, the lights going: 3, 2, 1, GO (marks for the titles and the score).
    shot('grid');
    let lastStage = -1;
    for (let k = 0; k < 400; k += 1) {
      const info = await frame({ kind: 'grid', k: Math.min(1, k / 160) }, Math.max(0, 1 - k / 12));
      if (info.stage !== lastStage) {
        if (info.stage >= 1 && info.stage <= 3) marks[`L${info.stage}`] = t;
        if (info.stage === 4) marks.GO = t;
        lastStage = info.stage;
      }
      if (marks.GO !== undefined && t > marks.GO + 0.35) break;
    }
    // 2. The launch, from low behind the grid.
    shot('behind');
    for (let k = 0; k < 75; k += 1) await frame({ kind: 'behind', k: k / 75 });
    // 3. Alongside the pack (NO BRAKES).
    await step(60);
    shot('side');
    for (let k = 0; k < 90; k += 1) await frame({ kind: 'side', k: k / 90 });
    // 4. A low corner ahead of the leader, the pack coming through it.
    await step(90);
    await page.evaluate(() => window.__film.raceCam({ kind: 'spot-set', dur: 3.5, frac: 0.8 }));
    shot('corner');
    for (let k = 0; k < 105; k += 1) await frame({ kind: 'spot', k: k / 105 });
    // 5. The chase: low behind one buggy (NO MERCY).
    await step(60);
    shot('chase');
    for (let k = 0; k < 96; k += 1) await frame({ kind: 'chase', k: k / 96 });
    // 6. A jump in slow motion: the next built ramp ahead of the pack, from beside it; real speed into the ramp, slow
    // from the take-off, back up to speed after the landing.
    const lip = await page.evaluate(() => window.__film.nextLip(30));
    if (lip !== null) {
      for (let i = 0; i < 900; i += 1) {
        if ((await page.evaluate((s) => window.__film.leadGap(s), lip)) < 26) break;
        await step(4);
      }
      await page.evaluate((s) => window.__film.raceCam({ kind: 'jump-set', s }), lip);
      shot('jump');
      let trig = -1;
      for (let k = 0; k < 108; k += 1) {
        const since = trig < 0 ? -1 : k - trig;
        const rate = since < 0 ? 1 : since < 8 ? 1 - 0.78 * (since / 8) : since < 60 ? 0.22 : Math.min(1, 0.22 + ((since - 60) / 14) * 0.78);
        const info = await frame({ kind: 'jump', k: k / 108 }, 0, rate);
        if (trig < 0 && (info.jumpAir > 0.02 || info.jumpGap < 1.5)) trig = k;
      }
    }
    // 7. One title on black.
    await black('card', 1.7, [{ text: 'ONE FINISH LINE', t0: 0.15, t1: 1.6, y: 0.48, size: 84, weight: 700, track: 0.26, style: 'slam' }]);
    // 8. Low beside the line ahead of the pack: they rush past the lens.
    await step(40);
    await page.evaluate(() => window.__film.raceCam({ kind: 'spot-set', dur: 3.0, frac: 0.6, lat: [3.4, 4.4], up: [0.45, 0.8], latPref: 3.4 }));
    shot('front');
    for (let k = 0; k < 90; k += 1) await frame({ kind: 'spot', k: k / 90, fov: 54 });
    // 9. A three-quarter view from behind another buggy.
    await step(40);
    shot('side2');
    for (let k = 0; k < 78; k += 1) await frame({ kind: 'side2', k: k / 78 });
    // 10. Up and away over the course, SOMETHING FAST IS COMING over it.
    shot('crane');
    const tail = 138;
    for (let k = 0; k < tail; k += 1) {
      marks.END = t + (tail - k) / FPS;
      await frame({ kind: 'crane', k: k / tail }, Math.max(0, (k - (tail - 10)) / 10));
    }
    marks.END = t;
    await card('end', 'end', 5.8);
  } catch (e) {
    // (The encoder, ended with no frames, would hide the real error.)
    await enc.end().catch(() => {});
    await browser.close();
    throw e;
  }
  await enc.end();
  await browser.close();
  return { duration: t, marks, speeds, slow, segs, titles: resolveTitles(reel.titles, marks).map((x) => [x.text, x.t0]) };
}

/** Titles with times given as marks ('GO', 'L1', 'side+0.5', 'END-4.2') turned into seconds. */
function resolveTitles(titles, marks) {
  const at = (v) => {
    if (typeof v === 'number') return v;
    const m = /^([A-Za-z0-9]+)([+-][\d.]+)?$/.exec(v);
    if (!m || marks[m[1]] === undefined) return Infinity;
    return marks[m[1]] + (m[2] ? Number(m[2]) : 0);
  };
  return titles.map((x) => ({ ...x, t0: at(x.t0), t1: at(x.t1) }));
}

// ------------------------------------------------------------------ the score
/** The reel's score, rendered offline in a page (Web Audio) to a WAV file. */
async function score(id, plan) {
  const browser = await launch();
  const page = await browser.newPage();
  await page.goto('about:blank');
  const b64 = await page.evaluate(composeScore, { id, plan });
  await browser.close();
  const wav = join(WORK, `_${id}-score.wav`);
  await writeFile(wav, Buffer.from(b64, 'base64'));
  return wav;
}

async function finish(id, plan) {
  const reel = REELS[id];
  const wav = await score(id, plan);
  const file = join(OUT, reel.file);
  await mux(join(WORK, `_${id}-video.mp4`), wav, file);
  await rm(wav, { force: true });
  console.log(`  wrote ${file} (${plan.duration.toFixed(1)} s)`);
}

// ------------------------------------------------------------------ main
await mkdir(WORK, { recursive: true });
try {
  if (process.argv[2] === 'preview') {
    const dir = process.argv[3];
    const ids = (process.argv[4] ?? '1,2,3').split(',').map(Number);
    await mkdir(dir, { recursive: true });
    for (const id of ids) {
      const reel = REELS[id];
      // The studio's cards.
      const cards = await openCardPage(reel.map ? MAP : null);
      for (const [kind, dur, ts] of [['open', 4.4, [0.6, 1.4, 2.6, 3.9]], ['end', 5.8, [0.5, 1.6, 2.7, 5.4]]]) {
        for (const t of ts) {
          const b64 = await cards.page.evaluate(([t, card]) => window.__cardFrame(t, [], card), [t, { kind, style: reel.style, dur, coords: reel.coords, ...(kind === 'end' ? reel.end ?? {} : {}) }]);
          await writeFile(join(dir, `r${id}-${kind}-${t}.jpg`), Buffer.from(b64, 'base64'));
        }
      }
      for (const seg of reel.segs ?? []) {
        if (seg.mapView) {
          const b64 = await cards.page.evaluate(([t, titles, view]) => window.__cardFrame(t, titles, null, view), [seg.dur * 0.6, seg.titles ?? [], { ...seg.mapView, dur: seg.dur }]);
          await writeFile(join(dir, `r${id}-${seg.name}.jpg`), Buffer.from(b64, 'base64'));
        }
        if (!seg.black) continue;
        const b64 = await cards.page.evaluate(([t, titles]) => window.__cardFrame(t, titles, null), [seg.dur * 0.7, seg.titles ?? []]);
        await writeFile(join(dir, `r${id}-${seg.name}.jpg`), Buffer.from(b64, 'base64'));
      }
      await cards.browser.close();
      console.log(`previewed ${id} cards`);
      if (reel.race) continue;
      // (ONLY=name,name previews just those shots.)
      const only = process.env.ONLY ? process.env.ONLY.split(',') : null;
      for (const shot of reel.segs) {
        if (shot.black || shot.card || shot.mapView || shot.race || (only && !only.includes(shot.name))) continue;
        const { browser, page, step } = await openGame(reel);
        try {
          await page.evaluate(() => window.__cap.start());
          await page.evaluate((s) => window.__film.setup(s), shot);
          let played = 0;
          for (const k of [0, 0.5, 1]) {
            if (shot.drive) {
              for (; played < Math.round(k * shot.dur * FPS); played += 1) await page.evaluate(([s, t]) => window.__film.at(s, t), [shot, played / FPS]);
            }
            await page.evaluate(([s, t]) => window.__film.at(s, t), [shot, k * shot.dur]);
            await step(k === 0 ? SETTLE + (shot.weather === 'storm' ? 150 : 0) : 8);
            const b64 = await page.evaluate(([gt, titles]) => window.__film.grab(0, gt, titles), [k * shot.dur, shot.titles ?? []]);
            await writeFile(join(dir, `r${id}-${shot.name}-${k * 2}.jpg`), Buffer.from(b64, 'base64'));
          }
          console.log(`previewed ${id} ${shot.name}`);
        } finally {
          await browser.close();
        }
      }
    }
  } else if (process.argv[2] === 'patch') {
    // Game shots again, each at its length, put back over their frames in the filmed picture in one pass; the score
    // again. Shots: a,b,c, or name:was for a shot renamed since the reel was filmed.
    const id = Number(process.argv[3]);
    const reel = REELS[id];
    const plan = JSON.parse(readFileSync(join(WORK, `_${id}-plan.json`), 'utf8'));
    const jobs = process.argv[4].split(',').map((x) => {
      const [name, was = name] = x.split(':');
      const seg = reel.segs.find((y) => y.name === name);
      const at = plan.segs.findIndex((y) => y.name === was);
      if (!seg || at < 0 || seg.card || seg.black || seg.mapView || seg.race) throw new Error(`reel ${id} has no game shot ${name}`);
      return { name, seg, at };
    });
    const pieces = [];
    for (const job of jobs) {
      let r = null;
      for (let attempt = 1; !r; attempt += 1) {
        if (attempt > 3) throw new Error(`${job.name}: the graphics context kept dropping out`);
        r = await filmShot(reel, job.seg);
      }
      const file = join(WORK, `_${id}-patch-${job.name}.mp4`);
      const enc = encoder(file);
      for (const fr of r.frames) await enc.write(fr);
      await enc.end();
      const from = Math.round(plan.segs[job.at].t * FPS);
      pieces.push({ ...job, file, from, to: from + r.frames.length, drive: r.drive });
      console.log(`  filmed ${job.name}`);
    }
    pieces.sort((p, q) => p.from - q.from);
    // The picture in pieces: the old between the new.
    const video = join(WORK, `_${id}-video.mp4`);
    const spliced = join(WORK, `_${id}-spliced.mp4`);
    const k = pieces.length;
    const parts = [`[0:v]split=${k + 1}${Array.from({ length: k + 1 }, (_, i) => `[o${i}]`).join('')}`];
    const order = [];
    let last = 0;
    pieces.forEach((p, i) => {
      parts.push(`[o${i}]trim=start_frame=${last}:end_frame=${p.from},setpts=PTS-STARTPTS[a${i}]`);
      parts.push(`[${i + 1}:v]setpts=PTS-STARTPTS[n${i}]`);
      order.push(`[a${i}]`, `[n${i}]`);
      last = p.to;
    });
    parts.push(`[o${k}]trim=start_frame=${last},setpts=PTS-STARTPTS[a${k}]`);
    order.push(`[a${k}]`);
    parts.push(`${order.join('')}concat=n=${order.length}:v=1:a=0[v]`);
    await new Promise((res, rej) => {
      const ff = spawn(FFMPEG, ['-y', '-hide_banner', '-loglevel', 'error', '-i', video, ...pieces.flatMap((p) => ['-i', p.file]), '-filter_complex', parts.join(';'),
        '-map', '[v]', '-c:v', 'libx264', '-preset', 'slow', '-crf', '16', '-maxrate', '16M', '-bufsize', '32M', '-profile:v', 'high', '-pix_fmt', 'yuv420p',
        '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-r', String(FPS), spliced], { stdio: 'inherit' });
      ff.on('exit', (c) => (c === 0 ? res() : rej(new Error(`ffmpeg splice exited ${c}`))));
    });
    await rm(video, { force: true });
    fs.renameSync(spliced, video);
    for (const p of pieces) {
      await rm(p.file, { force: true });
      plan.segs[p.at] = segPlan(p.seg, plan.segs[p.at].t, p.drive);
    }
    await writeFile(join(WORK, `_${id}-plan.json`), JSON.stringify(plan));
    await finish(id, plan);
  } else if (process.argv[2] === 'remux') {
    for (const id of (process.argv[3] ?? '1,2,3').split(',').map(Number)) {
      const plan = JSON.parse(readFileSync(join(WORK, `_${id}-plan.json`), 'utf8'));
      await finish(id, plan);
    }
  } else {
    const ids = (process.argv[2] ?? '1,2,3').split(',').map(Number);
    for (const id of ids) {
      const reel = REELS[id];
      console.log(`reel ${id}: ${reel.file}`);
      const plan = reel.race ? await filmRace(id) : await filmReel(id);
      await writeFile(join(WORK, `_${id}-plan.json`), JSON.stringify(plan));
      await finish(id, plan);
    }
  }
} finally {
  await server.close();
}

// ================================================================== in the page: titles and the studio's cards
async function installOverlay({ W, H, logos, map }) {
  const load = (src) => new Promise((res, rej) => {
    const i = new Image();
    i.onload = () => res(i);
    i.onerror = () => rej(new Error('the logo did not load'));
    i.src = src;
  });
  const logo = await load(logos.stacked);
  const mapImg = map ? await load(map) : null;
  const ft = window.__ft ?? CanvasRenderingContext2D.prototype.fillText;
  const clamp = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
  const sm = (x) => {
    const c = clamp(x);
    return c * c * (3 - 2 * c);
  };
  const outC = (x) => 1 - (1 - clamp(x)) ** 3;
  const inQ = (x) => clamp(x) ** 2;
  const hash = (n) => {
    const s = Math.sin(n * 127.1 + 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const INK = '#f4f1ea';
  const font = (w, s) => `${w} ${s}px "Barlow Condensed", "Rajdhani", sans-serif`;

  /** Letter-spaced text centred on x; `each(i)` gives a letter its own alpha and rise. */
  function tracked(g, text, x, y, size, weight, track, each) {
    g.font = font(weight, size);
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    const chars = [...text];
    const gap = size * track;
    const widths = chars.map((c) => g.measureText(c).width);
    const total = widths.reduce((p, q) => p + q, 0) + gap * (chars.length - 1);
    let cx = x - total / 2;
    const base = g.globalAlpha;
    chars.forEach((c, i) => {
      const e = each ? each(i, chars.length) : null;
      const a = e ? e.a : 1;
      if (a > 0) {
        g.globalAlpha = base * a;
        ft.call(g, c, cx + widths[i] / 2, y + (e?.dy ?? 0));
      }
      cx += widths[i] + gap;
    });
    g.globalAlpha = base;
  }

  const widthOf = (g, text, size, weight, track) => {
    g.font = font(weight, size);
    const chars = [...text];
    return chars.reduce((p, c) => p + g.measureText(c).width, 0) + size * track * (chars.length - 1);
  };

  /** A character's card, low on the left: a gold bar, the name, the role under it; wiped in from the left. */
  function drawCast(g, s, age, a) {
    const x0 = W * 0.09;
    const y0 = H * s.y;
    const reveal = outC(age / 0.55);
    const size = s.size * Math.min(1, (W * 0.78) / widthOf(g, s.text, s.size, s.weight ?? 700, s.track ?? 0.08));
    g.save();
    g.globalAlpha = a;
    const band = g.createLinearGradient(0, 0, W * 0.95, 0);
    band.addColorStop(0, 'rgba(0,0,0,0.5)');
    band.addColorStop(1, 'rgba(0,0,0,0)');
    g.fillStyle = band;
    g.fillRect(0, y0 - size * 1.0, W, size * 2.3);
    g.beginPath();
    g.rect(0, y0 - size * 1.2, x0 + 30 + reveal * W, size * 2.8);
    g.clip();
    g.fillStyle = '#f2c84b';
    g.fillRect(x0, y0 - size * 0.55, 6, size * 1.65);
    g.shadowColor = 'rgba(0,0,0,0.6)';
    g.shadowBlur = 18;
    g.fillStyle = INK;
    const w1 = widthOf(g, s.text, size, s.weight ?? 700, s.track ?? 0.08);
    tracked(g, s.text, x0 + 28 + w1 / 2, y0, size, s.weight ?? 700, s.track ?? 0.08);
    if (s.sub) {
      const rs = Math.round(size * 0.38);
      const w2 = widthOf(g, s.sub, rs, 600, 0.32);
      g.fillStyle = '#ecd9a0';
      tracked(g, s.sub, x0 + 28 + w2 / 2, y0 + size * 0.8, rs, 600, 0.32);
    }
    g.restore();
  }

  /** The drone map of the ground around (cx, cz), `hm` metres top to bottom, into a rectangle of the frame. */
  function drawMap(g, cx, cz, hm, dx, dy, dw, dh) {
    if (!mapImg) return;
    const wm = (hm * dw) / dh;
    // (2 pixels a metre; the image's corner is at -440, -440.)
    g.save();
    g.imageSmoothingEnabled = true;
    g.imageSmoothingQuality = 'high';
    g.drawImage(mapImg, (cx - wm / 2 + 440) * 2, (cz - hm / 2 + 440) * 2, wm * 2, hm * 2, dx, dy, dw, dh);
    g.restore();
  }

  /** A name over someone's head (its foot at x, y): the name, a short gold line under it. */
  function nameTag(g, text, x, y, a) {
    if (a <= 0) return;
    g.save();
    g.globalAlpha = a;
    g.shadowColor = 'rgba(0,0,0,0.8)';
    g.shadowBlur = 14;
    g.fillStyle = INK;
    tracked(g, text, x, y - 26, 32, 700, 0.16);
    g.shadowBlur = 6;
    g.fillStyle = '#f2c84b';
    g.fillRect(x - 14, y - 3, 28, 3);
    g.restore();
  }

  /** A small rounded label (REAL, IN GAME). */
  function pill(g, text, x, y, a = 1) {
    if (a <= 0) return;
    g.save();
    g.globalAlpha = a;
    const w = widthOf(g, text, 28, 600, 0.3) + 40;
    const h = 46;
    g.beginPath();
    g.roundRect(x - w / 2, y - h / 2, w, h, 23);
    g.fillStyle = 'rgba(10,12,14,0.62)';
    g.fill();
    g.strokeStyle = 'rgba(255,255,255,0.4)';
    g.lineWidth = 1.5;
    g.stroke();
    g.fillStyle = INK;
    tracked(g, text, x, y + 1, 28, 600, 0.3);
    g.restore();
  }

  /** The seam between the real map (above) and the game (below), labelled while `pills` [t0, t1] lasts. */
  function seam(g, y, t, dur, pills) {
    const [p0, p1] = pills ?? [0, dur];
    const a = clamp(Math.min((t - p0) / 0.3, (p1 - t) / 0.3));
    g.save();
    g.fillStyle = 'rgba(255,255,255,0.85)';
    g.shadowColor = 'rgba(0,0,0,0.6)';
    g.shadowBlur = 12;
    g.fillRect(0, y - 1.5, W, 3);
    g.restore();
    pill(g, 'REAL', W / 2, y - 46, a);
    pill(g, 'IN GAME', W / 2, y + 46, a);
  }

  /** The scan turning the map into the game: a glowing line, the game above it, the map below. */
  function scanLine(g, y) {
    g.save();
    g.fillStyle = 'rgba(170,245,255,0.95)';
    g.shadowColor = 'rgba(120,230,255,0.95)';
    g.shadowBlur = 26;
    g.fillRect(0, y - 1.5, W, 3);
    g.restore();
    if (y > 70) pill(g, 'IN GAME', W / 2, y - 44, 1);
    if (y < H - 70) pill(g, 'REAL', W / 2, y + 44, 1);
  }

  /** The drone map alone (the reel's opening on the real campus): pushing in slowly, labelled. */
  function mapFrame(g, t, v) {
    g.fillStyle = '#000';
    g.fillRect(0, 0, W, H);
    const hm = v.h[0] + (v.h[1] - v.h[0]) * sm(t / v.dur);
    drawMap(g, v.c[0], v.c[1], hm, 0, 0, W, H);
    const vg = g.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, H * 0.75);
    vg.addColorStop(0, 'rgba(0,0,0,0)');
    vg.addColorStop(1, 'rgba(0,0,0,0.45)');
    g.fillStyle = vg;
    g.fillRect(0, 0, W, H);
    pill(g, 'THE REAL CAMPUS', W / 2, H * 0.13, clamp((t - 0.3) / 0.4));
    const fade = clamp(1 - t / 0.4);
    if (fade > 0) {
      g.fillStyle = `rgba(0,0,0,${fade})`;
      g.fillRect(0, 0, W, H);
    }
  }

  /** Titles at time t: fade (in with a rise), pop, slam (in big, a flash of glow), flicker (a failing light), spread (the letters drifting apart), tag (a place: its name, a line over it, its coordinates under it), clock (the hour). */
  function titles(g, t, list) {
    for (const s of list) {
      if (!(t >= s.t0 && t <= s.t1)) continue;
      const style = s.style ?? 'fade';
      const age = t - s.t0;
      const left = s.t1 - t;
      let a = 1;
      let scale = 1;
      let dy = 0;
      let track = s.track ?? 0.25;
      let glow = 0;
      if (style === 'pop') {
        a = Math.min(age / 0.12, left / 0.18);
        scale = 1.35 - 0.35 * outC(age / 0.12);
      } else if (style === 'slam') {
        a = Math.min(1, age / 0.05, left / 0.22);
        scale = 1 + 0.55 * (1 - outC(age / 0.14));
        glow = clamp(1 - age / 0.45);
      } else if (style === 'flicker') {
        const on = age > 0.55 || hash(Math.floor(age * 30) + s.text.length * 7.3) > 0.45;
        a = (on ? 1 : 0.06) * Math.min(1, left / 0.45);
        glow = 0.35 * clamp(1 - age / 0.7);
      } else if (style === 'tag') {
        a = Math.min(sm(age / 0.45), left / 0.4);
        dy = (1 - outC(age / 0.6)) * 12;
      } else if (style === 'clock') {
        a = Math.min(sm(age / 0.3), left / 0.3);
        scale = 1.06 - 0.06 * outC(age / 0.5);
      } else if (style === 'spread') {
        a = Math.min(sm(age / 0.7), left / 0.6);
        track += 0.1 * clamp(age / (s.t1 - s.t0));
        dy = (1 - outC(age / 0.9)) * 10;
      } else {
        a = Math.min(sm(age / 0.55), left / 0.45);
        dy = (1 - outC(age / 0.55)) * 14;
      }
      if (style === 'cast') a = Math.min(sm(age / 0.35), left / 0.35);
      a = clamp(a);
      if (a <= 0) continue;
      if (style === 'cast') {
        drawCast(g, s, age, a);
        continue;
      }
      // At most 86% of the width (spread at its widest).
      const fit = Math.min(1, (W * 0.86) / widthOf(g, s.text, s.size, s.weight ?? 700, style === 'spread' ? (s.track ?? 0.25) + 0.1 : track));
      if (s.shade) {
        // A soft dark band behind the words (over a bright sky or the map).
        const bh = s.size * (s.sub ? 3.4 : 2.2);
        const cy = H * s.y + (s.sub ? s.size * 0.2 : 0);
        const band = g.createLinearGradient(0, cy - bh / 2, 0, cy + bh / 2);
        band.addColorStop(0, 'rgba(0,0,0,0)');
        band.addColorStop(0.5, 'rgba(0,0,0,0.42)');
        band.addColorStop(1, 'rgba(0,0,0,0)');
        g.save();
        g.globalAlpha = a;
        g.fillStyle = band;
        g.fillRect(0, cy - bh / 2, W, bh);
        g.restore();
      }
      g.save();
      g.globalAlpha = a * (s.dim ? 0.78 : 1);
      g.translate(W / 2, H * s.y + dy);
      g.scale(scale * fit, scale * fit);
      g.shadowColor = glow > 0 ? `rgba(255,255,255,${0.55 * glow})` : 'rgba(0,0,0,0.65)';
      g.shadowBlur = glow > 0 ? 42 : 24;
      g.fillStyle = s.gold ? '#f2c84b' : INK;
      tracked(g, s.text, 0, 0, s.size, s.weight ?? 700, track);
      if (style === 'tag') {
        g.shadowBlur = 8;
        g.fillStyle = 'rgba(244,241,234,0.9)';
        g.fillRect(-28, -s.size * 0.95, 56, 3);
        if (s.sub) {
          g.globalAlpha *= 0.75;
          tracked(g, s.sub, 0, s.size * 0.95, Math.round(s.size * 0.52), 500, 0.16);
        }
      }
      g.restore();
    }
  }

  // The card's ground: a dark radial light, and rain (storm), drifting motes (sweep) or speed lines (slam).
  const TONE = { storm: ['#141b29', '#000'], sweep: ['#211b12', '#000'], slam: ['#1d1d1d', '#000'], scan: ['#0d1c22', '#000'], dawn: ['#2b1a10', '#050302'] };
  function ground(g, t, style, speed) {
    const [c0, c1] = TONE[style];
    const gr = g.createRadialGradient(W / 2, H * 0.42, 0, W / 2, H * 0.42, H * 0.62);
    gr.addColorStop(0, c0);
    gr.addColorStop(1, c1);
    g.fillStyle = gr;
    g.fillRect(0, 0, W, H);
    g.save();
    if (style === 'storm') {
      g.strokeStyle = 'rgba(190,205,235,0.10)';
      g.lineWidth = 1.2;
      g.beginPath();
      for (let i = 0; i < 150; i += 1) {
        const sp = 1500 + hash(i) * 900;
        const y = ((hash(i + 0.7) * (H + 200) + t * sp) % (H + 200)) - 100;
        const x = hash(i + 0.3) * (W + 300) - 150 - (y / H) * 120;
        g.moveTo(x, y);
        g.lineTo(x - 9, y + 46);
      }
      g.stroke();
    } else if (style === 'sweep') {
      for (let i = 0; i < 70; i += 1) {
        const x = hash(i) * W + Math.sin(t * 0.4 + i) * 20;
        const y = H - ((hash(i + 0.5) * H + t * (14 + hash(i + 0.9) * 26)) % H);
        const r = 0.8 + hash(i + 0.2) * 2.2;
        const a = 0.05 + 0.22 * (0.5 + 0.5 * Math.sin(t * (1 + hash(i)) * 2 + i));
        g.fillStyle = `rgba(255,236,200,${a})`;
        g.beginPath();
        g.arc(x, y, r, 0, Math.PI * 2);
        g.fill();
      }
    } else if (style === 'scan') {
      // A map's grid, drifting.
      g.strokeStyle = 'rgba(120,220,235,0.07)';
      g.lineWidth = 1;
      const step = 56;
      const off = (t * 6) % step;
      g.beginPath();
      for (let x = -step + off; x < W + step; x += step) {
        g.moveTo(x, 0);
        g.lineTo(x, H);
      }
      for (let y = -step + off; y < H + step; y += step) {
        g.moveTo(0, y);
        g.lineTo(W, y);
      }
      g.stroke();
    } else if (style === 'dawn') {
      // Light rising from below, and warm motes in it.
      const k = clamp(t / 3);
      const glow = g.createRadialGradient(W / 2, H * 0.98, 0, W / 2, H * 0.98, H * (0.35 + 0.35 * k));
      glow.addColorStop(0, `rgba(255,168,88,${0.22 + 0.35 * k})`);
      glow.addColorStop(1, 'rgba(255,150,80,0)');
      g.fillStyle = glow;
      g.fillRect(0, 0, W, H);
      for (let i = 0; i < 50; i += 1) {
        const x = hash(i) * W + Math.sin(t * 0.4 + i) * 18;
        const y = H - ((hash(i + 0.5) * H + t * (16 + hash(i + 0.9) * 24)) % H);
        const a = (0.05 + 0.2 * (0.5 + 0.5 * Math.sin(t * (1 + hash(i)) * 2 + i))) * (0.4 + 0.6 * (y / H));
        g.fillStyle = `rgba(255,214,160,${a})`;
        g.beginPath();
        g.arc(x, y, 0.8 + hash(i + 0.2) * 2, 0, Math.PI * 2);
        g.fill();
      }
    } else {
      for (let i = 0; i < 46; i += 1) {
        const sp = (900 + hash(i) * 900) * (0.4 + 3 * speed);
        const len = (120 + hash(i + 0.4) * 320) * (0.5 + speed);
        const y = hash(i + 0.8) * H;
        const x = W + 200 - ((hash(i + 0.1) * (W + 600) + t * sp) % (W + 600));
        g.fillStyle = `rgba(255,255,255,${(0.03 + hash(i + 0.6) * 0.07) * (0.4 + speed)})`;
        g.fillRect(x, y, len, 1.4 + hash(i + 0.3) * 1.6);
      }
    }
    g.restore();
  }

  // The logo, with a soft glow; a band of light across it (`sweep`, 0 to 1), masked to its shape.
  const oc = document.createElement('canvas');
  const ox = oc.getContext('2d');
  function drawLogo(g, cx, cy, width, alpha, scale, glow, sweep) {
    const w = width * scale;
    const h = (w * logo.naturalHeight) / logo.naturalWidth;
    if (alpha > 0) {
      g.save();
      g.globalAlpha = alpha;
      g.shadowColor = `rgba(255,255,255,${glow})`;
      g.shadowBlur = 34;
      g.drawImage(logo, cx - w / 2, cy - h / 2, w, h);
      g.restore();
      if (sweep !== null && sweep > -0.3 && sweep < 1.3) {
        oc.width = Math.ceil(w);
        oc.height = Math.ceil(h);
        ox.globalCompositeOperation = 'source-over';
        ox.clearRect(0, 0, oc.width, oc.height);
        ox.drawImage(logo, 0, 0, w, h);
        ox.globalCompositeOperation = 'source-in';
        const x = -0.35 * w + sweep * 1.7 * w;
        const gr = ox.createLinearGradient(x - w * 0.2, 0, x + w * 0.2, h * 0.35);
        gr.addColorStop(0, 'rgba(255,255,255,0)');
        gr.addColorStop(0.5, 'rgba(255,255,255,1)');
        gr.addColorStop(1, 'rgba(255,255,255,0)');
        ox.fillStyle = gr;
        ox.fillRect(0, 0, w, h);
        g.save();
        g.globalAlpha = alpha;
        g.globalCompositeOperation = 'lighter';
        g.shadowColor = 'rgba(255,240,210,0.9)';
        g.shadowBlur = 40;
        g.drawImage(oc, cx - w / 2, cy - h / 2);
        g.restore();
      }
    }
    return { top: cy - h / 2, bottom: cy + h / 2 };
  }

  /**
   * The studio's cards: `open` (SUMIX DEVELOPERS PRESENTS, fading to black at its end) and `end` (the logo, STAY
   * TUNED, COMING SOON, held). The logo comes in by its reel's style: shown by lightning (storm), under a sweep of
   * light (sweep), slammed in (slam). The times here are matched by the score's stings (composeScore).
   */
  function card(g, t, c) {
    const st = c.style;
    const open = c.kind === 'open';
    // (A quick open, after a reel's cold open, comes in sooner: the score's stings start that much earlier.)
    const r0 = open && c.fast ? { storm: 0.2, sweep: 0.15, slam: 0.35, scan: 0.2, dawn: 0.2 }[st] : open ? { storm: 0.5, sweep: 0.35, slam: 0.9, scan: 0.4, dawn: 0.5 }[st] : { storm: 0.3, sweep: 0.2, slam: 0.35, scan: 0.25, dawn: 0.2 }[st];
    let scanAt = null;
    let rise = 0;
    let flash = 0;
    let a = 0;
    let scale = 1;
    let shake = 0;
    let sweep = null;
    let speed = 0.15;
    if (st === 'storm') {
      const fl = (d) => (d >= 0 && d < 0.35 ? (d < 0.07 ? 1 : (Math.sin(d * 50) > 0 ? 0.5 : 0.15) * (1 - d / 0.35)) : 0);
      flash = Math.max(fl(t - r0), fl(t - r0 - 0.32), open ? 0 : fl(t - r0 - 3.0) * 0.5);
      a = Math.max(flash, 0.92 * sm((t - r0 - 0.6) / 1.0));
      scale = 1.04 - 0.04 * sm((t - r0) / 3);
    } else if (st === 'sweep') {
      a = 0.88 * sm((t - r0) / 1.2);
      scale = 1.08 - 0.08 * outC((t - r0) / 2.6);
      sweep = (t - r0 - 1.1) / 0.9;
      if (!open && t - r0 > 2.5) sweep = (t - r0 - 3.4) / 0.9;
    } else if (st === 'scan') {
      // Drawn by a scan line passing down over it (its outline faint before).
      a = 0.95;
      scanAt = clamp((t - r0) / 1.0);
    } else if (st === 'dawn') {
      // Rising into the light.
      a = 0.9 * sm((t - r0) / 1.4);
      rise = (1 - outC((t - r0) / 1.6)) * 26;
    } else {
      const d = t - r0;
      if (d >= 0) {
        a = 0.95 * Math.min(1, d / 0.05);
        scale = d < 0.14 ? 2.4 - 1.4 * inQ(d / 0.14) : 1 + 0.035 * sm((d - 0.14) / 3.5);
        flash = d >= 0.14 ? 0.55 * clamp(1 - (d - 0.14) / 0.35) : 0;
        shake = d >= 0.14 ? 12 * clamp(1 - (d - 0.14) / 0.45) : 0;
        speed = d >= 0.14 ? 0.15 + 0.85 * clamp(1 - (d - 0.14) / 1.4) : 0.05;
      }
    }
    ground(g, t, st, speed);
    const sx = shake ? (hash(Math.floor(t * 60)) - 0.5) * shake : 0;
    const sy = shake ? (hash(Math.floor(t * 60) + 9) - 0.5) * shake : 0;
    g.save();
    g.translate(sx, sy);
    const cy = (open ? H * 0.42 : H * 0.39) + rise;
    const lw = W * (open ? 0.36 : 0.42);
    let box;
    if (scanAt !== null) {
      const lh = (lw * logo.naturalHeight) / logo.naturalWidth;
      const line = cy - lh / 2 - 30 + (lh + 60) * sm(scanAt);
      g.save();
      g.beginPath();
      g.rect(0, 0, W, line);
      g.clip();
      box = drawLogo(g, W / 2, cy, lw, a, 1, 0.3, null);
      g.restore();
      g.save();
      g.beginPath();
      g.rect(0, line, W, H - line);
      g.clip();
      drawLogo(g, W / 2, cy, lw, 0.1 * clamp(t / 0.4), 1, 0, null);
      g.restore();
      const la = scanAt < 1 ? clamp((t - r0) / 0.15) : clamp(1 - (t - r0 - 1.0) / 0.3);
      if (la > 0) {
        g.save();
        g.globalAlpha = la;
        g.fillStyle = 'rgba(170,245,255,0.95)';
        g.shadowColor = 'rgba(120,230,255,0.95)';
        g.shadowBlur = 26;
        g.fillRect(0, line - 1, W, 2);
        g.restore();
      }
    } else box = drawLogo(g, W / 2, cy, lw, a, scale, 0.25 + 0.45 * flash, sweep);
    g.restore();
    if (flash > 0) {
      g.fillStyle = st === 'storm' ? `rgba(205,215,255,${flash * 0.26})` : `rgba(255,255,255,${flash * 0.45})`;
      g.fillRect(0, 0, W, H);
    }
    // The logo at its resting size, for the text under it (not moved by the logo's own scale or shake).
    const restH = (W * (open ? 0.36 : 0.42) * logo.naturalHeight) / logo.naturalWidth;
    const below = (open ? H * 0.42 : H * 0.39) + restH / 2;
    if (open) {
      const p0 = r0 + { storm: 1.9, sweep: 1.75, slam: 1.05, scan: 1.5, dawn: 1.6 }[st];
      const e = t - p0;
      if (e > 0) {
        g.save();
        g.fillStyle = '#dcd8cf';
        tracked(g, 'PRESENTS', W / 2, below + 80, 40, 500, 0.62 + 0.25 * (1 - outC(e / 1.2)), (i) => {
          const k = clamp((e - i * 0.05) / 0.5);
          const fl = st === 'storm' && e < 0.6 ? (hash(i * 13 + Math.floor(t * 30)) > 0.4 ? 1 : 0.2) : 1;
          return { a: sm(k) * fl, dy: (1 - outC(k)) * 8 };
        });
        g.restore();
      }
      if (st === 'scan' && c.coords && t > r0 + 1.4) {
        g.save();
        g.globalAlpha = 0.55 * sm((t - r0 - 1.4) / 0.6);
        g.fillStyle = '#bfeaf0';
        tracked(g, c.coords, W / 2, below + 150, 26, 500, 0.16, (i) => ({ a: t - r0 - 1.4 > i * 0.025 ? 1 : 0 }));
        g.restore();
      }
      // To black at its end.
      const fade = clamp((c.dur - t) / 0.6);
      if (fade < 1) {
        g.fillStyle = `rgba(0,0,0,${1 - fade})`;
        g.fillRect(0, 0, W, H);
      }
      void box;
    } else {
      if (c.pre) {
        // A line over the logo (A NEW GAME BY), first.
        g.save();
        g.globalAlpha = 0.8 * sm((t - 0.05) / 0.5);
        g.fillStyle = INK;
        tracked(g, c.pre, W / 2, H * 0.39 - restH / 2 - 62, 30, 500, 0.55);
        g.restore();
      }
      const lineK = outC((t - r0 - 1.0) / 0.7);
      if (lineK > 0) {
        g.fillStyle = 'rgba(244,241,234,0.5)';
        const lw = 150 * lineK;
        g.fillRect(W / 2 - lw, below + 48, lw * 2, 2);
      }
      const s0 = r0 + 1.25;
      if (t > s0) {
        g.save();
        g.fillStyle = INK;
        g.shadowColor = 'rgba(255,255,255,0.22)';
        g.shadowBlur = 18;
        tracked(g, c.line ?? 'STAY TUNED', W / 2, below + 124, 68, 600, 0.36, (i) => {
          const k = clamp((t - s0 - i * 0.07) / 0.45);
          return { a: sm(k), dy: (1 - outC(k)) * 12 };
        });
        g.restore();
      }
      const c0 = r0 + 2.2;
      if (t > c0) {
        g.save();
        g.globalAlpha = 0.6 * sm((t - c0) / 0.8);
        g.fillStyle = INK;
        tracked(g, c.sub ?? 'COMING SOON', W / 2, below + 190, 30, 500, 0.7);
        g.restore();
      }
      if (st === 'scan' && c.coords && t > r0 + 2.6) {
        g.save();
        g.globalAlpha = 0.5 * sm((t - r0 - 2.6) / 0.6);
        g.fillStyle = '#bfeaf0';
        tracked(g, c.coords, W / 2, below + 244, 24, 500, 0.16, (i) => ({ a: t - r0 - 2.6 > i * 0.025 ? 1 : 0 }));
        g.restore();
      }
    }
  }

  window.__ov = { titles, card, map: drawMap, seam, scanLine, mapFrame, nameTag };
}

// ================================================================== in the page: the film
function installFilm({ W, H, grade }) {
  const C = window.__campus;
  const D = window.__debug;
  const cam = C.camera;
  const V3 = cam.position.constructor;
  const ground = C.ground;
  const hAt = (x, z) => ground.heightAt(x, z);
  let sun = null;
  C.scene.traverse((o) => {
    if (o.isDirectionalLight && o.castShadow) sun = o;
  });
  const film = { pos: null, look: null, fov: 52, power: null, flash: 0, shadowAt: null, kalki: null, drive: null, fired: [], fx: false };
  const lookAt = cam.lookAt.bind(cam);
  const place = () => {
    cam.position.copy(film.pos);
    cam.up.set(0, 1, 0);
    lookAt(film.look);
    if (cam.fov !== film.fov || Math.abs(cam.aspect - W / H) > 1e-3) {
      cam.fov = film.fov;
      cam.aspect = W / H;
      cam.updateProjectionMatrix();
    }
    // (Straight down from 1.6 km: past the game's far plane.)
    if (film.far && cam.far !== film.far) {
      cam.far = film.far;
      cam.updateProjectionMatrix();
    }
    cam.updateMatrixWorld();
  };
  // (The title screen places its camera with lookAt before the people, props and interiors update around it:
  // ours from the start of each frame, so everything near our camera is there.)
  cam.lookAt = (...a) => (film.pos ? place() : lookAt(...a));
  const setLights = C.world.setLights.bind(C.world);
  C.world.setLights = (p, n, e) => setLights(film.power ?? p, n, e);
  const r = C.renderer;
  const render = r.render.bind(r);
  r.render = (s, c) => {
    // Our camera, whatever the game set (the title screen's, the race's).
    if (film.pos) place();
    if (sun && film.shadowAt) {
      const dir = new V3().subVectors(sun.position, sun.target.position).normalize();
      sun.target.position.copy(film.shadowAt);
      sun.position.copy(film.shadowAt).addScaledVector(dir, 200);
      sun.target.updateMatrixWorld();
    }
    const exp = r.toneMappingExposure;
    r.toneMappingExposure = exp + film.flash * 1.6;
    render(s, c);
    r.toneMappingExposure = exp;
  };

  const smooth = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  const ease = (t) => t * t * (3 - 2 * t);
  const lerp = (a, b, t) => a + (b - a) * t;
  const clamp01 = (x) => Math.min(1, Math.max(0, x));
  const wrap = (a) => {
    let x = a;
    while (x > Math.PI) x -= Math.PI * 2;
    while (x < -Math.PI) x += Math.PI * 2;
    return x;
  };
  const where = (k) => {
    // A fourth element `true` makes the height absolute (game y), for aiming at something far off.
    if (Array.isArray(k)) return new V3(k[0], (k[3] ? 0 : hAt(k[0], k[2])) + k[1], k[2]);
    const s = C.missions.resolve(k.at, 'film');
    // (A Where with dx/dz is already offset; `off` adds the camera's own offset and height.)
    const x = s.x + k.off[0];
    const z = s.z + k.off[2];
    return new V3(x, hAt(x, z) + k.off[1], z);
  };
  const path = (keys, t) => {
    const pts = keys.map(where);
    if (pts.length === 1) return pts[0];
    const u = smooth(Math.min(1, Math.max(0, t))) * (pts.length - 1);
    const i = Math.min(pts.length - 2, Math.floor(u));
    const f = u - i;
    const p0 = pts[Math.max(0, i - 1)], p1 = pts[i], p2 = pts[i + 1], p3 = pts[Math.min(pts.length - 1, i + 2)];
    const cr = (a, b, c, d) => 0.5 * (2 * b + (-a + c) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (-a + 3 * b - 3 * c + d) * f * f * f);
    return new V3(cr(p0.x, p1.x, p2.x, p3.x), cr(p0.y, p1.y, p2.y, p3.y), cr(p0.z, p1.z, p2.z, p3.z));
  };
  /** The lights' power at t: fixed, a ramp [from, to, t0, t1], or steps { keys: [[t, power], ...] } (a flicker). */
  const powerAt = (p, t) => {
    if (p === null || p === undefined) return null;
    if (typeof p === 'number') return p;
    if (Array.isArray(p)) return lerp(p[0], p[1], ease(clamp01((t - p[2]) / (p[3] - p[2]))));
    let v = p.keys[0][1];
    for (const [kt, kv] of p.keys) if (t >= kt) v = kv;
    return v;
  };

  // Kalki driving its line: on the throttle toward its speed, steered at a point 12 m down the line (the physics
  // stepped here: the title screen doesn't), up to `sec` seconds of driving.
  const drive = (sec) => {
    const dv = film.drive;
    const d = dv.d;
    const k = C.kart;
    const ph = k.vehicle.phys;
    const want = Math.round(sec * 60);
    const hx = Math.sin(d.heading);
    const hz = Math.cos(d.heading);
    let n = 0;
    while (dv.n < want) {
      const p = ph.body.translation();
      const b = ph.basis();
      const along = (p.x - d.x) * hx + (p.z - d.z) * hz;
      const tx = d.x + hx * (along + 12);
      const tz = d.z + hz * (along + 12);
      const e = wrap(Math.atan2(tx - p.x, tz - p.z) - Math.atan2(b.fx, b.fz));
      ph.input = { throttle: Math.min(1, Math.max(0, 0.4 + (d.speed - ph.speed) * 0.3)), steer: Math.max(-1, Math.min(1, -2 * e)), handbrake: false };
      // (The boost's flame, and its pull.)
      if (d.boost) k.turbo = 1;
      k.fixedUpdate(1 / 60);
      C.physics.step();
      k.postPhysics();
      dv.n += 1;
      n += 1;
    }
    if (n) k.update(n / 60, 1, dv.n / 60);
  };
  const alongNow = (d) => {
    const p = C.kart.vehicle.phys.body.translation();
    return (p.x - d.x) * Math.sin(d.heading) + (p.z - d.z) * Math.cos(d.heading);
  };

  // A building shot's side: the one (near the hint) the lens stands free at and sees the building from, at both ends
  // of its move (a ray that stops short of the building's own walls is something in the way).
  const freeAt = (eye) => C.physics.rayDistance(eye.x, eye.y + 3, eye.z, 0, -1, 0, 3) === null;
  const bestYaw = (b) => {
    const [cx, cz] = b.c;
    const gy = hAt(cx, cz);
    const w = b.w || 10;
    const l = b.l || 10;
    const reach = Math.hypot(w, l) / 2;
    const targets = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]].map(([u, v]) => new V3(cx + (u * w) / 3, gy + (b.lookH ?? 3), cz + (v * l) / 3));
    let best = b.yaw;
    let score = -Infinity;
    // (all: every way round, for a small group with things about.)
    for (const off of b.all ? Array.from({ length: 12 }, (_, i) => (i * Math.PI) / 6) : [0, 0.3, -0.3, 0.6, -0.6, 0.9, -0.9]) {
      const yaw = b.yaw + off;
      let seen = 0;
      let all = 0;
      let ok = true;
      for (const [dist, up, da] of [[b.dist[0], b.up[0], -b.arc / 2], [b.dist[1], b.up[1], b.arc / 2]]) {
        const x = cx + Math.sin(yaw + da) * dist;
        const z = cz + Math.cos(yaw + da) * dist;
        const eye = new V3(x, hAt(x, z) + up, z);
        if (!freeAt(eye)) ok = false;
        for (const p of targets) {
          all += 1;
          const d = p.clone().sub(eye);
          const len = d.length();
          const hit = C.physics.rayDistance(eye.x, eye.y, eye.z, d.x, d.y, d.z, len);
          if (hit === null || hit > len - reach - 1) seen += 1;
        }
      }
      const sc = (ok ? 0 : -1) + seen / all - (b.all ? 0 : Math.abs(off) * 0.15);
      if (sc > score) {
        score = sc;
        best = yaw;
      }
    }
    return best;
  };

  // People by name; Sumit, made from his story-2 outfit if this campus has no Sumit (story 3 doesn't).
  const who = (name) => (C.people ?? []).find((p) => p.name === name) ?? null;
  const ensureSumit = async () => {
    if (who('Sumit')) return;
    const { Person } = await import('/src/character/person.ts');
    const { NPCS } = await import('/src/campus/story/v2/cast.ts');
    const { dressExtras } = await import('/src/campus/props.ts');
    const def = NPCS.find((n) => n.id === 'sumit');
    const p = new Person(C.scene, def.outfit, C.people[0].ground, C.physics, 0, 0, 0, 'Sumit');
    dressExtras(p.rig, def.extras ?? ['lanyard']);
    C.people.push(p);
  };

  // The frame, graded, with the titles; JPEG.
  const out = document.createElement('canvas');
  out.__film = true;
  out.width = W;
  out.height = H;
  const ctx = out.getContext('2d');

  window.__film = {
    /** Sky, weather, the campus's day, Kalki (standing or driving) and power for a shot. */
    async setup(s) {
      if (s.booms) await C.explosions.load();
      // No sun shadows for the views from straight above (the shadow map covers only a square of the campus).
      if (sun) sun.castShadow = s.shadows !== false;
      film.far = s.top || s.split || s.drop ? 6000 : null;
      film.overlay = null;
      film.byaw = s.bshot ? (s.bshot.fixed ? s.bshot.yaw : bestYaw(s.bshot)) : null;
      // People: someone by name, put where the shot wants them; the crew in a line, facing the lens.
      const names = [s.cast?.who, ...(s.crew?.who ?? []), ...(s.walk?.who ?? [])];
      if (names.includes('Sumit')) await ensureSumit();
      film.castP = null;
      film.walk = null;
      film.walkCam = null;
      if (s.cast) {
        const p = who(s.cast.who);
        if (p) {
          if (s.cast.at) p.place(s.cast.at[0], s.cast.at[1], s.cast.facing ?? p.facing);
          p.hidden = false;
          film.castP = p;
        }
      }
      if (s.group) {
        // People (by index) in a loose circle, each facing its middle: talking.
        const g = s.group;
        g.idx.forEach((i, n) => {
          const p = (C.people ?? [])[i];
          if (!p) return;
          const a = (n / g.idx.length) * Math.PI * 2 + 0.4;
          const x = g.at[0] + Math.sin(a) * g.r;
          const z = g.at[1] + Math.cos(a) * g.r;
          p.place(x, z, Math.atan2(g.at[0] - x, g.at[1] - z));
          p.hidden = false;
        });
      }
      if (s.walk) {
        // The crew abreast just inside the gate (its arch behind them), walking in; the crowd behind them coming
        // through it, scattered, some in pairs.
        const g = C.world.gate;
        const ix = -Math.sin(g.heading);
        const iz = -Math.cos(g.heading);
        const ax = iz;
        const az = -ix;
        const w = s.walk;
        const crew = [];
        w.who.forEach((name, i) => {
          const p = who(name);
          if (!p) return;
          const o = (i - (w.who.length - 1) / 2) * 1.0;
          const x0 = g.x + ix * (w.start ?? -3) + ax * o;
          const z0 = g.z + iz * (w.start ?? -3) + az * o;
          p.hidden = false;
          p.place(x0, z0, Math.atan2(ix, iz));
          p.walkOnce([[x0, z0], [x0 + ix * 40, z0 + iz * 40]], w.speed);
          crew.push(p);
        });
        const extras = [...(C.festCrowd ?? []), ...(C.people ?? []).filter((p, i) => i >= 43 && !p.name)].slice(0, w.crowd);
        extras.forEach((p, i) => {
          const back = 5 + (i % 6) * 2.3 + Math.floor(i / 6) * 1.4 + ((i * 7) % 5) * 0.25;
          const lat = (((i * 53) % 11) - 5) * 0.8 + (i % 2 ? 0.35 : -0.35);
          const x0 = g.x - ix * back + ax * lat;
          const z0 = g.z - iz * back + az * lat;
          p.hidden = false;
          p.place(x0, z0, Math.atan2(ix, iz));
          p.walkOnce([[x0, z0], [x0 + ix * 45, z0 + iz * 45]], 1.1 + (i % 4) * 0.09);
        });
        film.walk = { ix, iz, ax, az, crew };
      }
      // Names over people (shot's `labels`: their names in the game → the name shown).
      film.labels = s.labels ? Object.entries(s.labels).map(([name, text]) => ({ p: who(name), text })).filter((x) => x.p) : null;
      if (s.crew) {
        const c = s.crew;
        const ax = Math.cos(c.facing);
        const az = -Math.sin(c.facing);
        c.who.forEach((name, i) => {
          const p = who(name);
          if (!p) return;
          const o = (i - (c.who.length - 1) / 2) * (c.spacing ?? 1.3);
          p.place(c.at[0] + ax * o, c.at[1] + az * o, c.facing);
          p.hidden = false;
        });
      }
      const sky = s.sky === 'day' ? 'auto' : s.sky;
      D.sky(sky);
      D.weather(s.weather ?? 'clear');
      film.power = powerAt(s.power, 0);
      if (s.day && C.dressing) {
        C.dressing.setDay(s.day);
        C.festLife?.setDay(s.day);
        for (const p of C.festCrowd ?? []) p.hidden = s.day < 7;
      }
      C.world.gate.setOpen(1);
      if (s.crowdIn) {
        const g = C.world.gate;
        const ix = -Math.sin(g.heading);
        const iz = -Math.cos(g.heading);
        (C.festCrowd ?? []).forEach((p, i) => {
          const along = 1.5 + (i % 6) * 2.2 + Math.floor(i / 6) * 0.9;
          const lat = ((i * 37) % 7) - 3;
          const x = g.x + ix * along + iz * lat;
          const z = g.z + iz * along - ix * lat;
          p.hidden = false;
          p.place(x, z, Math.atan2(ix, iz));
          p.walkOnce([[x, z], [x + ix * 40, z + iz * 40]], 1.2 + (i % 3) * 0.15);
        });
      }
      film.kalki = s.kalki ?? null;
      film.drive = null;
      film.fired = [];
      film.fx = false;
      film.camLook = null;
      film.camH = undefined;
      const v = C.kart.vehicle;
      if (s.kalki) {
        C.kart.place(s.kalki.x, s.kalki.z, s.kalki.heading, ground);
        v.phys.input = { throttle: 0, steer: 0, handbrake: true };
        for (let i = 0; i < 150; i += 1) {
          C.kart.fixedUpdate(1 / 60);
          v.physics.step();
          C.kart.postPhysics();
        }
        v.syncTransforms(true);
        v.setLights(!!s.kalki.lights);
      }
      if (s.drive) {
        const d = s.drive;
        C.kart.place(d.x, d.z, d.heading, ground);
        v.phys.engineOn = true;
        v.phys.input = { throttle: 0, steer: 0, handbrake: true };
        for (let i = 0; i < 60; i += 1) {
          C.kart.fixedUpdate(1 / 60);
          C.physics.step();
          C.kart.postPhysics();
        }
        v.setLights(d.lights !== false);
        film.drive = { d, n: 0 };
        drive(d.runUp ?? 2);
        if (s.pass) {
          // Beside the line where Kalki will be part way into the shot: it comes at the lens and goes by.
          const along = alongNow(d) + d.speed * s.dur * (s.pass.frac ?? 0.55);
          const hx = Math.sin(d.heading);
          const hz = Math.cos(d.heading);
          const x = d.x + hx * along + hz * s.pass.side;
          const z = d.z + hz * along - hx * s.pass.side;
          film.passAt = new V3(x, hAt(x, z) + s.pass.h, z);
        }
      }
    },
    /** The camera, Kalki's drive, power, lightning, explosions, headlights and the gate at t (s) into a shot. */
    at(s, t) {
      const k = t / s.dur;
      let info = null;
      let fovNow = null;
      film.overlay = null;
      if (film.drive) {
        drive((film.drive.d.runUp ?? 2) + t);
        const ph = C.kart.vehicle.phys;
        const p = ph.body.translation();
        const b = ph.basis();
        const K = new V3(p.x, p.y, p.z);
        const h = Math.atan2(b.fx, b.fz);
        film.camH = film.camH === undefined ? h : film.camH + wrap(h - film.camH) * 0.2;
        const f = new V3(Math.sin(film.camH), 0, Math.cos(film.camH));
        const sd = new V3(Math.cos(film.camH), 0, -Math.sin(film.camH));
        if (s.track) {
          const e = smooth(k);
          const tr = s.track;
          const pos = K.clone().addScaledVector(f, lerp(tr.ahead[0], tr.ahead[1], e)).addScaledVector(sd, lerp(tr.side[0], tr.side[1], e));
          pos.y = hAt(pos.x, pos.z) + lerp(tr.h[0], tr.h[1], e);
          film.pos = pos;
          film.look = K.clone().addScaledVector(f, tr.lookAhead ?? 0).setY(hAt(K.x, K.z) + (tr.lookH ?? 0.9));
        } else {
          film.pos = film.passAt.clone();
          const want = K.clone().setY(hAt(K.x, K.z) + (s.pass?.lookH ?? 0.8));
          film.camLook = film.camLook ? film.camLook.lerp(want, 0.3) : want;
          film.look = film.camLook.clone();
        }
        // Explosions behind it (away from it: a blast close by would throw it).
        (s.booms ?? []).forEach((bm, i) => {
          if (t >= bm.t && !film.fired[i]) {
            film.fired[i] = true;
            const x = K.x - f.x * bm.back + sd.x * bm.side;
            const z = K.z - f.z * bm.back + sd.z * bm.side;
            const y = hAt(x, z);
            C.explode(new V3(x, y + 0.3, z), y);
            film.fx = true;
          }
        });
        info = { speed: Math.abs(ph.speed), dist: film.pos.distanceTo(K) };
      } else if (s.top || s.split) {
        // Straight down from high up, the drone map's view (just south of the spot, so the frame's top is north).
        const v = s.top ?? s.split;
        const hm = lerp(v.h[0], v.h[1], smooth(k));
        const alt = hm / (2 * Math.tan((20 * Math.PI) / 360));
        const gy = hAt(v.c[0], v.c[1]);
        film.pos = new V3(v.c[0], gy + alt, v.c[1] + alt * 0.002);
        film.look = new V3(v.c[0], gy, v.c[1]);
        fovNow = 20;
        if (s.split) film.overlay = { kind: 'split', c: v.c, hm, t, dur: s.dur, pills: s.split.pills ?? null };
        else if (s.wipe) film.overlay = { kind: 'wipe', c: v.c, hm, line: H * smooth(clamp01((t - s.wipe[0]) / (s.wipe[1] - s.wipe[0]))) };
      } else if (s.drop) {
        // From straight down (where the map left off) into the campus at an angle, north still up.
        const d = s.drop;
        const e = smooth(k);
        const alt0 = d.h / (2 * Math.tan((20 * Math.PI) / 360));
        const gy = hAt(d.c[0], d.c[1]);
        const y1 = hAt(d.pos[0], d.pos[2]) + d.pos[1];
        const y = gy + Math.exp(lerp(Math.log(alt0), Math.log(Math.max(1, y1 - gy)), e));
        film.pos = new V3(lerp(d.c[0], d.pos[0], e), y, lerp(d.c[1] + alt0 * 0.002, d.pos[2], e));
        film.look = new V3(lerp(d.c[0], d.look[0], e), lerp(gy, hAt(d.look[0], d.look[2]) + d.look[1], e), lerp(d.c[1], d.look[2], e));
        fovNow = lerp(20, d.fov ?? 55, e);
      } else if (s.cast && film.castP) {
        // Someone close: in front of them, easing in along a little arc, the lens at eye height on their face.
        const c = s.cast;
        const p = film.castP;
        const e = smooth(k);
        const P = p.drawnPos;
        const f = (c.facing ?? p.facing) + (c.arc ?? 0.2) * (e - 0.5);
        const d = lerp(c.dist[0], c.dist[1], e);
        const sd = c.side ?? 0;
        const x = P.x + Math.sin(f) * d + Math.cos(f) * sd;
        const z = P.z + Math.cos(f) * d - Math.sin(f) * sd;
        film.pos = new V3(x, P.y + (c.h ?? 1.6), z);
        film.look = new V3(P.x, P.y + (c.lookH ?? 1.5), P.z);
      } else if (s.walk && film.walk) {
        // Low in front of the crew walking in, backing away with them (eased), looking up at them.
        const wk = film.walk;
        const c = new V3();
        for (const p of wk.crew) c.add(p.drawnPos);
        if (wk.crew.length) c.multiplyScalar(1 / wk.crew.length);
        const want = new V3(c.x + wk.ix * s.walk.lead + wk.ax * 0.5, 0, c.z + wk.iz * s.walk.lead + wk.az * 0.5);
        want.y = hAt(want.x, want.z) + s.walk.h;
        film.walkCam = film.walkCam ? film.walkCam.lerp(want, 0.25) : want;
        film.pos = film.walkCam.clone();
        film.look = new V3(c.x, c.y + s.walk.lookH, c.z);
      } else if (s.crew) {
        // The crew in a line, the lens easing back from them (Kalki behind).
        const c = s.crew;
        const e = smooth(k);
        const d = lerp(c.dist[0], c.dist[1], e);
        const x = c.at[0] + Math.sin(c.facing) * d;
        const z = c.at[1] + Math.cos(c.facing) * d;
        film.pos = new V3(x, hAt(x, z) + lerp(c.h[0], c.h[1], e), z);
        film.look = new V3(c.at[0], hAt(c.at[0], c.at[1]) + (c.lookH ?? 1.2), c.at[1]);
      } else if (s.bshot) {
        // Around a building: drifting along an arc on its best side, easing in.
        const b = s.bshot;
        const e = smooth(k);
        const yaw = (film.byaw ?? b.yaw) + b.arc * (e - 0.5);
        const dist = lerp(b.dist[0], b.dist[1], e);
        const x = b.c[0] + Math.sin(yaw) * dist;
        const z = b.c[1] + Math.cos(yaw) * dist;
        film.pos = new V3(x, hAt(x, z) + lerp(b.up[0], b.up[1], e), z);
        film.look = new V3(b.c[0], hAt(b.c[0], b.c[1]) + (b.lookH ?? 3), b.c[1]);
      } else if (s.orbit) {
        const o = s.orbit;
        const e = smooth(k);
        const a = lerp(o.a[0], o.a[1], e);
        const rr = lerp(o.r[0], o.r[1], e);
        const x = o.x + Math.sin(a) * rr;
        const z = o.z + Math.cos(a) * rr;
        film.pos = new V3(x, hAt(x, z) + lerp(o.h[0], o.h[1], e), z);
        const lx = o.x + Math.sin(s.kalki?.heading ?? 0) * (o.ahead ?? 0);
        const lz = o.z + Math.cos(s.kalki?.heading ?? 0) * (o.ahead ?? 0);
        film.look = new V3(lx, hAt(lx, lz) + o.lookH, lz);
      } else if (s.gateCam) {
        // Inside the campus, looking out at the main gate.
        const g = C.world.gate;
        const e = smooth(k);
        const fx = Math.sin(g.heading);
        const fz = Math.cos(g.heading);
        const back = lerp(s.gateCam.back[0], s.gateCam.back[1], e);
        const side = lerp(s.gateCam.side[0], s.gateCam.side[1], e);
        const x = g.x - fx * back + fz * side;
        const z = g.z - fz * back - fx * side;
        film.pos = new V3(x, hAt(x, z) + lerp(s.gateCam.up[0], s.gateCam.up[1], e), z);
        film.look = new V3(g.x, g.y + s.gateCam.lookUp, g.z);
      } else {
        film.pos = path(s.cam, k);
        film.look = path(s.look, k);
      }
      if (film.fx) C.explosions.update(1 / 30, cam);
      // The names: in after half a second, out before the cut.
      film.labelA = film.labels ? Math.max(0, Math.min(1, (t - 0.5) / 0.4, (s.dur - 0.2 - t) / 0.3)) : 0;
      film.fov = fovNow ?? (Array.isArray(s.fov) ? lerp(s.fov[0], s.fov[1], smooth(k)) : s.fov) ?? 52;
      film.shadowAt = s.top || s.split || s.drop ? film.look.clone() : film.look.clone().lerp(film.pos, 0.35);
      if (s.power !== undefined) film.power = powerAt(s.power, t);
      film.flash = 0;
      for (const f of s.flashes ?? []) {
        const d = t - f;
        if (d >= 0 && d < 0.5) film.flash = Math.max(film.flash, (Math.sin(d * 40) > 0.2 ? 1 : 0.35) * (1 - d / 0.5));
      }
      if (s.kalki && s.kalki.lightsOn !== undefined) C.kart.vehicle.setLights(t >= s.kalki.lightsOn);
      if (s.gateClose) C.world.gate.setOpen(1 - ease(Math.min(1, Math.max(0, (t - s.gateClose[0]) / (s.gateClose[1] - s.gateClose[0])))));
      return info;
    },
    /** The race's cameras (reel 3). */
    raceCam(c) {
      const race = C.race;
      const rs = race.racers ?? [];
      if (!rs.length) return;
      const order = [...rs].sort((a, b) => (b.lap - a.lap) || (b.s - a.s));
      const lead = order[0];
      const me = rs.find((x) => x.player) ?? lead;
      const head = (k) => k.kart.heading;
      const P = (k) => k.kart.position;
      const mid = new V3();
      for (const x of rs) mid.add(P(x));
      mid.multiplyScalar(1 / rs.length);
      const fwd = (h) => new V3(Math.sin(h), 0, Math.cos(h));
      const side = (h) => new V3(Math.cos(h), 0, -Math.sin(h));
      for (const x of rs) x.kart.ghostBlinks = false;
      // A buggy fit to follow: not a ghost (just put back on the line), not spinning.
      const fit = (x) => x && (x.kart.ghostT ?? 0) <= 0 && !(x.kart.spinT > 0);
      // Nothing static (ground, bank, wall, building, post) between two points.
      const clear = (a, b) => {
        const d = b.clone().sub(a);
        const l = d.length();
        return C.physics.rayDistance(a.x, a.y, a.z, d.x, d.y, d.z, l) === null;
      };
      if (c.kind === 'grid') {
        const h = head(lead);
        const f = fwd(h);
        const sd = side(h);
        const e = smooth(c.k);
        const base = race.start0 ?? P(lead);
        film.pos = base.clone().addScaledVector(f, lerp(22, 15, e)).addScaledVector(sd, lerp(7, 4, e)).setY(hAt(base.x, base.z) + lerp(9, 5.5, e));
        film.look = mid.clone().setY(hAt(mid.x, mid.z) + 0.8);
        film.fov = 50;
      } else if (c.kind === 'behind') {
        const h = head(order[order.length - 1]);
        const f = fwd(h);
        const tail = P(order[order.length - 1]);
        film.pos = tail.clone().addScaledVector(f, -6 - 4 * c.k).setY(hAt(tail.x, tail.z) + 0.55);
        film.look = P(lead).clone().addScaledVector(f, 4).setY(hAt(P(lead).x, P(lead).z) + 0.7);
        film.fov = 48;
      } else if (c.kind === 'side') {
        // A three-quarter front view from further out, tracking with one buggy (the whole buggy and its driver).
        const h = head(lead);
        const sd = side(h);
        const f = fwd(h);
        if (c.k === 0 || !film.sideOf) film.sideOf = [order[1], order[0], order[2], ...order].find(fit) ?? order[0];
        const pk = P(film.sideOf);
        film.pos = pk.clone().addScaledVector(sd, 5.2).addScaledVector(f, lerp(5.5, 2.5, smooth(c.k))).setY(hAt(pk.x, pk.z) + 1.15);
        film.look = pk.clone().addScaledVector(f, 0.4).setY(hAt(pk.x, pk.z) + 0.75);
        film.fov = 50;
      } else if (c.kind === 'side2') {
        // Three-quarters from behind another buggy, the other side, drifting up on it.
        if (c.k === 0 || !film.side2Of) film.side2Of = [order[2], order[3], order[1], ...order].find(fit) ?? order[0];
        const x = film.side2Of;
        const h = head(x);
        const f = fwd(h);
        const pk = P(x);
        const eyeAt = (sg) => pk.clone().addScaledVector(side(h), 5.4 * sg).addScaledVector(f, lerp(-3.5, -1.5, smooth(c.k))).setY(hAt(pk.x, pk.z) + 1.35);
        if (c.k === 0) {
          const target = pk.clone().setY(hAt(pk.x, pk.z) + 0.7);
          film.side2Sign = clear(eyeAt(-1), target) || !clear(eyeAt(1), target) ? -1 : 1;
        }
        film.pos = eyeAt(film.side2Sign ?? -1);
        film.look = pk.clone().addScaledVector(f, 1.2).setY(hAt(pk.x, pk.z) + 0.6);
        film.fov = 50;
      } else if (c.kind === 'spot-set') {
        // A spot beside the course where the leader will be `frac` of the way into a shot of `dur` s, which sees the
        // stretch the pack comes down (not in a bank, a wall or a building; nothing between).
        const route = race.miniRoute ?? [];
        const n = route.length;
        const p = P(lead);
        let best = 0;
        let bd = Infinity;
        route.forEach((q, i) => {
          const d = Math.hypot(q[0] - p.x, q[1] - p.z);
          if (d < bd) {
            bd = d;
            best = i;
          }
        });
        const at = (i) => route[((i % n) + n) % n];
        const onLine = (i) => {
          const q = at(i);
          return new V3(q[0], hAt(q[0], q[1]) + 0.7, q[1]);
        };
        // (The line is sampled every 5 m.)
        const speed = Math.max(8, Math.abs(lead.kart.speed ?? 12));
        const want = Math.round((speed * (c.dur ?? 3.5) * (c.frac ?? 0.8)) / 5);
        const lats = c.lat ?? [5, 7, 9.5];
        const ups = c.up ?? [0.8, 1.4, 2.3];
        const latPref = c.latPref ?? 7;
        let pick = null;
        let score = -Infinity;
        for (let ahead = Math.max(3, want - 4); ahead <= want + 6; ahead += 1) {
          const i = best + ahead;
          const q = at(i);
          const q2 = at(i + 1);
          const dir = new V3(q2[0] - q[0], 0, q2[1] - q[1]).normalize();
          const off = new V3(dir.z, 0, -dir.x);
          for (const sgn of [1, -1]) {
            for (const lat of lats) {
              for (const up of ups) {
                const x = q[0] + off.x * lat * sgn;
                const z = q[1] + off.z * lat * sgn;
                const eye = new V3(x, hAt(x, z) + up, z);
                if (!clear(eye.clone().setY(eye.y + 3), eye)) continue;
                let seen = 0;
                let all = 0;
                for (let j = best; j <= i + 2; j += 1) {
                  all += 1;
                  if (clear(eye, onLine(j))) seen += 1;
                }
                const sc = seen / all - up * 0.04 - Math.abs(ahead - want) * 0.015 - Math.abs(lat - latPref) * 0.01;
                if (sc > score) {
                  score = sc;
                  pick = { x, z, up };
                }
              }
            }
          }
        }
        film.corner = pick ?? { x: p.x + 6, z: p.z + 6, up: 1.4 };
        film.cornerLook = null;
      } else if (c.kind === 'spot') {
        const k = film.corner;
        film.pos = new V3(k.x, hAt(k.x, k.z) + k.up, k.z);
        const want = P(lead).clone().setY(hAt(P(lead).x, P(lead).z) + 0.7);
        // (Eased after the leader, so the pan as they go by is a pan, not a snap.)
        film.cornerLook = film.cornerLook ? film.cornerLook.lerp(want, 0.22) : want;
        film.look = film.cornerLook.clone();
        film.fov = c.fov ?? 46;
      } else if (c.kind === 'chase') {
        if (c.k === 0 || !film.chase) film.chase = [order[1], order[2], me, order[0], ...order].find(fit) ?? me;
        const h = head(film.chase);
        const f = fwd(h);
        const p = P(film.chase);
        film.pos = p.clone().addScaledVector(f, -4.6).addScaledVector(side(h), 0.6).setY(hAt(p.x, p.z) + 1.25);
        film.look = p.clone().addScaledVector(f, 8).setY(hAt(p.x, p.z) + 0.9);
        film.fov = 56;
      } else if (c.kind === 'jump-set') {
        // Beside a ramp's lip and above it (looking over the ramp's side, which stands in its own shadow), seeing the
        // run-up and the flight: the buggy nearest before it will fly it first.
        const route = race.route;
        const lipS = c.s;
        film.lipS = lipS;
        film.jumper = rs.filter((x) => x.s < lipS).sort((a, b) => b.s - a.s).find(fit) ?? lead;
        const pt = new V3();
        let pick = null;
        let score = -Infinity;
        for (const along of [0, 2, -2]) {
          for (const sg of [1, -1]) {
            for (const lat of [9, 11]) {
              for (const up of [3.8, 4.6]) {
                route.point(lipS + along, lat * sg, pt);
                const eye = new V3(pt.x, hAt(pt.x, pt.z) + up, pt.z);
                if (!clear(eye.clone().setY(eye.y + 3), eye)) continue;
                let seen = 0;
                let all = 0;
                for (let ds = -18; ds <= 14; ds += 4) {
                  all += 1;
                  route.point(lipS + ds, 0, pt);
                  if (clear(eye, new V3(pt.x, hAt(pt.x, pt.z) + 1.2, pt.z))) seen += 1;
                }
                const sc = seen / all - up * 0.02 - Math.abs(lat - 9) * 0.01 - Math.abs(along) * 0.01;
                if (sc > score) {
                  score = sc;
                  pick = eye;
                }
              }
            }
          }
        }
        if (!pick) {
          route.point(lipS, 9, pt);
          pick = new V3(pt.x, hAt(pt.x, pt.z) + 3.8, pt.z);
        }
        film.jumpCam = pick;
        film.jumpLook = null;
      } else if (c.kind === 'jump') {
        film.pos = film.jumpCam.clone();
        const p = P(film.jumper).clone();
        p.y += 0.5;
        film.jumpLook = film.jumpLook ? film.jumpLook.lerp(p, 0.35) : p;
        film.look = film.jumpLook.clone();
        film.fov = lerp(50, 40, smooth(c.k));
      } else if (c.kind === 'crane') {
        const e = smooth(c.k);
        const h = head(lead);
        const p = P(lead);
        // (From 7 m up: over the ramps and the lamp posts, whose colliders stop at 3 m, so the check below cannot see them.)
        const eyeAt = (sg, u) => p.clone().addScaledVector(fwd(h), -11 - 13 * u).addScaledVector(side(h), 5 * sg).setY(hAt(p.x, p.z) + lerp(7, 26, u));
        if (c.k === 0) {
          const target = p.clone().setY(hAt(p.x, p.z) + 0.8);
          const free = (sg) => [0, 0.15, 0.3, 0.5].filter((u) => clear(eyeAt(sg, u), target)).length;
          film.craneSide = free(-1) > free(1) ? -1 : 1;
        }
        film.pos = eyeAt(film.craneSide ?? 1, e);
        film.look = p.clone().addScaledVector(fwd(h), 10 + 20 * e).setY(hAt(p.x, p.z));
        film.fov = 58;
      }
      // (A camera's set-up alone, first in a fresh page, leaves nothing to aim at yet.)
      if (film.look && film.pos) film.shadowAt = film.look.clone().lerp(film.pos, 0.35);
      film.flash = 0;
    },
    /** The next built ramp's lip at least `ahead` m in front of the leader (its s along the race line), or null. */
    nextLip(ahead) {
      const rs = C.race.racers ?? [];
      const lead = Math.max(...rs.map((x) => x.s));
      const lips = (C.race.route?.lips ?? []).filter((l) => l.ramp.built && l.s > lead + ahead).sort((a, b) => a.s - b.s);
      return lips.length ? lips[0].s : null;
    },
    /** How far the leader is from s. */
    leadGap(s) {
      const rs = C.race.racers ?? [];
      return s - Math.max(...rs.map((x) => x.s));
    },
    /** The race now: its state, the countdown's light, its clock, the leader's speed, the jumper in the air. */
    raceInfo() {
      const race = C.race;
      const rs = race.racers ?? [];
      const order = [...rs].sort((a, b) => (b.lap - a.lap) || (b.s - a.s));
      const lead = order[0];
      const speed = lead?.kart?.speed ?? 0;
      const j = film.jumper;
      return { state: race.state, stage: race.lightsShown ?? -1, t: race.t ?? 0, speed: Math.abs(speed), jumpAir: j ? j.kart.airT : 0, jumpGap: j ? film.lipS - j.s : 99 };
    },
    /** The last rendered frame, graded, dipped toward black, the titles over it; JPEG (base64). */
    grab(black, gt, titles) {
      const ov = film.overlay;
      ctx.filter = grade;
      if (ov && ov.kind === 'split') {
        // The game's middle band (the same ground as the map) below, the real map above.
        const sw = r.domElement.width;
        const sh = r.domElement.height;
        ctx.drawImage(r.domElement, 0, sh / 4, sw, sh / 2, 0, H / 2, W, H / 2);
        ctx.filter = 'none';
        window.__ov.map(ctx, ov.c[0], ov.c[1], ov.hm / 2, 0, 0, W, H / 2);
        window.__ov.seam(ctx, H / 2, ov.t, ov.dur, ov.pills);
      } else {
        ctx.drawImage(r.domElement, 0, 0, W, H);
        ctx.filter = 'none';
        if (ov && ov.kind === 'wipe' && ov.line < H) {
          ctx.save();
          ctx.beginPath();
          ctx.rect(0, ov.line, W, H - ov.line);
          ctx.clip();
          window.__ov.map(ctx, ov.c[0], ov.c[1], ov.hm, 0, 0, W, H);
          ctx.restore();
          if (ov.line > 0) window.__ov.scanLine(ctx, ov.line);
        }
      }
      if (film.labels && film.labelA > 0) {
        // Each over the head, staggered a little so neighbours' names don't touch.
        film.labels.forEach((l, i) => {
          const v = l.p.drawnPos.clone();
          v.y += 2.05;
          v.project(cam);
          if (v.z > 1 || Math.abs(v.x) > 1.1) return;
          window.__ov.nameTag(ctx, l.text, ((v.x + 1) / 2) * W, ((1 - v.y) / 2) * H - (i % 2) * 20, film.labelA);
        });
      }
      if (black > 0) {
        ctx.fillStyle = `rgba(0,0,0,${black})`;
        ctx.fillRect(0, 0, W, H);
      }
      if (gt >= 0) window.__ov.titles(ctx, gt, titles);
      return out.toDataURL('image/jpeg', 0.94).split(',')[1];
    },
    /** One of the studio's cards (the race reel draws them here). */
    cardFrame(t, spec) {
      window.__ov.card(ctx, t, spec);
      return out.toDataURL('image/jpeg', 0.94).split(',')[1];
    },
  };
}

// ================================================================== in the page: the score
async function composeScore({ id, plan }) {
  const SR = 48000;
  const dur = plan.duration + 0.4;
  const ac = new OfflineAudioContext(2, Math.ceil(SR * dur), SR);
  const master = ac.createGain();
  master.gain.value = 0.85;
  const comp = ac.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.knee.value = 10;
  comp.ratio.value = 4;
  comp.attack.value = 0.005;
  comp.release.value = 0.25;
  master.connect(comp).connect(ac.destination);
  // A long hall reverb (decaying noise), a little different left and right.
  const verb = ac.createConvolver();
  {
    const len = Math.floor(SR * 3.2);
    const b = ac.createBuffer(2, len, SR);
    for (let c = 0; c < 2; c += 1) {
      const d = b.getChannelData(c);
      for (let i = 0; i < len; i += 1) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2.6);
    }
    verb.buffer = b;
  }
  const wet = ac.createGain();
  wet.gain.value = 0.32;
  verb.connect(wet).connect(master);
  // The music (drums and bass) through a filter of its own: closed down for the race's slow motion.
  const musF = ac.createBiquadFilter();
  musF.type = 'lowpass';
  musF.frequency.value = 20000;
  musF.Q.value = 0.9;
  musF.connect(master);
  const noiseBuf = (() => {
    const len = SR * 2;
    const b = ac.createBuffer(1, len, SR);
    const d = b.getChannelData(0);
    for (let i = 0; i < len; i += 1) d[i] = Math.random() * 2 - 1;
    return b;
  })();
  const bus = (gain, send = 0, to = master) => {
    const g = ac.createGain();
    g.gain.value = gain;
    g.connect(to);
    if (send) {
      const s = ac.createGain();
      s.gain.value = send;
      g.connect(s).connect(verb);
    }
    return g;
  };
  const env = (g, t, a, hold, rel, peak) => {
    t = Math.max(0, t);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.setValueAtTime(peak, t + a + hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + hold + rel);
  };
  const panned = (node, out, pan) => {
    if (!pan) return node.connect(out);
    const p = ac.createStereoPanner();
    p.pan.value = pan;
    return node.connect(p).connect(out);
  };
  const osc = (type, f, t, end, out, vol, opts = {}) => {
    t = Math.max(0, t);
    end = Math.max(t + 0.02, end);
    const o = ac.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f, t);
    if (opts.to) o.frequency.exponentialRampToValueAtTime(opts.to, Math.max(t + 0.01, opts.toAt ?? end));
    if (opts.detune) o.detune.value = opts.detune;
    const g = ac.createGain();
    env(g, t, opts.a ?? 0.01, Math.max(0, end - t - (opts.a ?? 0.01) - (opts.r ?? 0.2)), opts.r ?? 0.2, vol);
    let node = o;
    if (opts.lp) {
      const f2 = ac.createBiquadFilter();
      f2.type = 'lowpass';
      f2.frequency.setValueAtTime(opts.lp, t);
      if (opts.lpTo) f2.frequency.linearRampToValueAtTime(opts.lpTo, Math.max(t + 0.01, opts.lpToAt ?? end));
      f2.Q.value = opts.q ?? 0.7;
      node = o.connect(f2);
    }
    panned(node.connect(g), out, opts.pan);
    o.start(t);
    o.stop(end + 0.05);
    return o;
  };
  const noise = (t, end, out, vol, type, f, opts = {}) => {
    t = Math.max(0, t);
    end = Math.max(t + 0.02, end);
    const s = ac.createBufferSource();
    s.buffer = noiseBuf;
    s.loop = true;
    const fl = ac.createBiquadFilter();
    fl.type = type;
    fl.frequency.setValueAtTime(f, t);
    if (opts.to) fl.frequency.exponentialRampToValueAtTime(opts.to, Math.max(t + 0.01, opts.toAt ?? end));
    fl.Q.value = opts.q ?? 0.8;
    const g = ac.createGain();
    env(g, t, opts.a ?? 0.005, Math.max(0, end - t - (opts.a ?? 0.005) - (opts.r ?? 0.2)), opts.r ?? 0.2, vol);
    panned(s.connect(fl).connect(g), out, opts.pan);
    s.start(t, Math.random());
    s.stop(end + 0.05);
  };
  const sub = bus(0.9, 0.15);
  const fx = bus(0.6, 0.45);
  const pad = bus(0.35, 0.6);
  const amb = bus(0.4, 0.1);
  const keys = bus(0.4, 0.55);
  const drums = bus(0.75, 0.12, musF);
  const bass = bus(0.85, 0.06, musF);

  // ---- the sounds
  const boom = (t, size = 1) => {
    osc('sine', 62, t, t + 2.4, sub, 0.9 * size, { to: 32, toAt: t + 1.6, a: 0.006, r: 1.6 });
    noise(t, t + 0.6, fx, 0.5 * size, 'lowpass', 1800, { to: 120, toAt: t + 0.5, r: 0.45 });
    noise(t, t + 1.4, fx, 0.12 * size, 'bandpass', 3200, { q: 0.6, r: 1.2 });
  };
  const braam = (t, len = 2.6, root = 55) => {
    for (const [m, d] of [[1, -9], [1, 9], [1.5, 4], [2, -5]]) osc('sawtooth', root * m, t, t + len, fx, 0.09, { detune: d, a: 0.05, r: 1.1, lp: 180, lpTo: 1100, lpToAt: t + len * 0.35, q: 2 });
    osc('sine', root / 2, t, t + len, sub, 0.5, { a: 0.03, r: 1.2 });
  };
  const riser = (t0, t1, v = 1) => {
    noise(t0, t1, fx, 0.32 * v, 'highpass', 300, { to: 9000, toAt: t1, a: (t1 - t0) * 0.9, r: 0.04 });
    osc('sawtooth', 110, t0, t1, fx, 0.06 * v, { to: 880, toAt: t1, a: (t1 - t0) * 0.9, r: 0.04, lp: 2000 });
  };
  const thunder = (t, v = 1) => {
    noise(t, t + 0.3, fx, 0.4 * v, 'highpass', 2400, { r: 0.25 });
    noise(t + 0.08, t + 3.2, amb, 0.9 * v, 'lowpass', 200, { a: 0.08, r: 2.6 });
  };
  const whoosh = (t, v = 1) => noise(t - 0.35, t + 0.15, fx, 0.28 * v, 'bandpass', 700, { to: 2600, toAt: t, a: 0.3, r: 0.1, q: 1.2 });
  const chord = (t, len, notes, vol = 0.05) => {
    for (const f of notes) for (const d of [-7, 7]) osc('sawtooth', f, t, t + len, pad, vol, { detune: d, a: 1.2, r: 1.6, lp: 900, q: 0.5, pan: d > 0 ? 0.3 : -0.3 });
  };
  const kick = (t, v = 1) => {
    osc('sine', 150, t, t + 0.35, drums, 0.9 * v, { to: 42, toAt: t + 0.12, a: 0.002, r: 0.25 });
    noise(t, t + 0.03, drums, 0.25 * v, 'highpass', 3000, { r: 0.02 });
  };
  const snare = (t, v = 1) => {
    noise(t, t + 0.22, drums, 0.45 * v, 'bandpass', 1900, { q: 0.7, r: 0.18 });
    osc('triangle', 190, t, t + 0.12, drums, 0.25 * v, { to: 140, a: 0.002, r: 0.1 });
  };
  const hat = (t, v = 1) => noise(t, t + 0.05, drums, 0.12 * v, 'highpass', 8000, { r: 0.04, pan: 0.25 });
  const tom = (t, v = 1) => osc('sine', 110, t, t + 0.5, drums, 0.7 * v, { to: 60, toAt: t + 0.3, a: 0.004, r: 0.4 });
  const tick = (t, v = 1) => noise(t, t + 0.025, fx, 0.09 * v, 'bandpass', 4200, { q: 6, r: 0.02 });
  const heartbeat = (t, v = 1) => {
    osc('sine', 58, t, t + 0.22, sub, 0.8 * v, { to: 38, toAt: t + 0.18, a: 0.004, r: 0.15 });
    osc('sine', 52, t + 0.24, t + 0.48, sub, 0.6 * v, { to: 36, toAt: t + 0.42, a: 0.004, r: 0.18 });
  };
  const bell = (t, f, v = 0.05, len = 2.4, pan = 0) => {
    for (const [m, g] of [[1, 1], [2.76, 0.4], [5.4, 0.18], [8.93, 0.08]]) {
      const rel = len / Math.sqrt(m);
      osc('sine', f * m, t, t + 0.003 + rel, keys, v * g, { a: 0.003, r: rel, pan });
    }
  };
  const pluck = (t, f, v = 0.08, len = 0.5, pan = 0) => osc('sawtooth', f, t, t + len, keys, v, { a: 0.004, r: len - 0.01, lp: 2600, lpTo: 380, lpToAt: t + len * 0.6, q: 1.6, pan });
  const rain = (t0, t1, v = 1) => {
    noise(t0, t1, amb, 0.22 * v, 'bandpass', 1400, { q: 0.4, a: 1.2, r: 1.2, pan: -0.2 });
    noise(t0, t1, amb, 0.16 * v, 'bandpass', 2600, { q: 0.5, a: 1.2, r: 1.2, pan: 0.25 });
    noise(t0, t1, amb, 0.18 * v, 'lowpass', 300, { a: 1.5, r: 1.5 });
  };
  const drone = (t0, t1, f = 55, v = 0.035) => {
    osc('sawtooth', f, t0, t1, pad, v, { detune: -6, a: 2, r: 1.2, lp: 170, pan: -0.2 });
    osc('sawtooth', f * 1.004, t0, t1, pad, v, { a: 2, r: 1.2, lp: 170, pan: 0.2 });
  };
  const eerie = (t0, t1, f = 1760, v = 0.012) => {
    const o = osc('sine', f, t0, t1, keys, v, { a: 0.5, r: 0.5 });
    const lfo = ac.createOscillator();
    lfo.frequency.value = 5.5;
    const lg = ac.createGain();
    lg.gain.value = f * 0.006;
    lfo.connect(lg).connect(o.frequency);
    lfo.start(Math.max(0, t0));
    lfo.stop(t1 + 0.1);
  };
  const hum = (t0, t1, steps) => {
    // Mains hum, as loud as the lights are bright (steps of [t, power]).
    const o = ac.createOscillator();
    o.type = 'sawtooth';
    o.frequency.value = 50;
    const o2 = ac.createOscillator();
    o2.frequency.value = 100;
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.frequency.value = 420;
    const g = ac.createGain();
    g.gain.setValueAtTime(0, 0);
    o.connect(lp);
    o2.connect(lp);
    lp.connect(g).connect(fx);
    for (const [t, v] of steps) g.gain.setTargetAtTime(0.1 * v, Math.max(0, t), 0.006);
    g.gain.setTargetAtTime(0, t1, 0.05);
    o.start(Math.max(0, t0));
    o2.start(Math.max(0, t0));
    o.stop(t1 + 0.4);
    o2.stop(t1 + 0.4);
  };
  const crackle = (t, v = 1) => {
    for (let i = 0; i < 5; i += 1) {
      const at = t + i * 0.013 + Math.random() * 0.01;
      noise(at, at + 0.02, fx, 0.22 * v, 'bandpass', 2500 + Math.random() * 3000, { q: 2, r: 0.015 });
    }
  };
  const swell = (t1, len, v = 0.3) => noise(t1 - len, t1, fx, v, 'highpass', 1200, { to: 6000, toAt: t1, a: len * 0.95, r: 0.03 });
  const tapeStop = (t, len) => {
    osc('sawtooth', 220, t, t + len, keys, 0.08, { to: 30, toAt: t + len, a: 0.01, r: 0.1, lp: 1200, lpTo: 200 });
    osc('sine', 110, t, t + len, sub, 0.3, { to: 20, toAt: t + len, a: 0.01, r: 0.1 });
  };
  const clang = (t, v = 1) => {
    for (const f of [311, 467, 701, 1033, 1490]) osc('square', f, t, t + 0.9, fx, 0.022 * v, { a: 0.001, r: 0.85, lp: 5000 });
    noise(t, t + 0.12, fx, 0.4 * v, 'highpass', 2500, { r: 0.1 });
  };
  const slamHit = (t, v = 1) => {
    boom(t, 1.5 * v);
    clang(t, v);
    kick(t, 1.2 * v);
  };
  const rev = (t0, t1, v = 0.12) => {
    osc('sawtooth', 42, t0, t1, fx, v, { to: 170, toAt: t1, a: 0.08, r: 0.06, lp: 500, lpTo: 2600, lpToAt: t1, q: 3 });
    osc('square', 21, t0, t1, sub, v * 0.8, { to: 85, toAt: t1, a: 0.08, r: 0.06, lp: 300 });
  };
  const passBy = (t0, len, v = 0.12) => {
    osc('sawtooth', 150, t0, t0 + len, fx, v, { to: 70, toAt: t0 + len * 0.7, a: 0.02, r: len * 0.7, lp: 2600, lpTo: 500, lpToAt: t0 + len, q: 2 });
    noise(t0, t0 + len * 0.6, fx, 0.15, 'bandpass', 1400, { to: 500, toAt: t0 + len * 0.6, r: 0.4 });
  };
  const blast = (t) => {
    boom(t, 1.8);
    noise(t, t + 2.6, fx, 0.55, 'lowpass', 900, { to: 140, toAt: t + 2.2, r: 2 });
    crackle(t + 0.2);
    crackle(t + 0.5, 0.6);
    noise(t + 0.1, t + 1.8, amb, 0.3, 'bandpass', 3000, { q: 0.5, r: 1.5 });
  };
  /** Kalki's engine from a shot's drive (speed and distance from the lens each frame): pitch, loudness, Doppler. */
  const kalkiEngine = (seg, v = 0.11) => {
    const d = seg.drive;
    if (!d) return;
    const o = ac.createOscillator();
    o.type = 'sawtooth';
    const o2 = ac.createOscillator();
    o2.type = 'square';
    const lp = ac.createBiquadFilter();
    lp.type = 'lowpass';
    lp.Q.value = 2.5;
    const g = ac.createGain();
    o.connect(lp);
    o2.connect(lp);
    lp.connect(g).connect(fx);
    g.gain.setValueAtTime(0, seg.t);
    for (let i = 0; i < d.length; i += 1) {
      const t = seg.t + i / 30;
      const [sp, dist] = d[i];
      const vr = (d[Math.min(d.length - 1, i + 1)][1] - dist) * 30;
      const f = ((44 + sp * 4.4) * 1) / (1 + (3 * vr) / 340);
      o.frequency.linearRampToValueAtTime(Math.max(20, f), t);
      o2.frequency.linearRampToValueAtTime(Math.max(10, f / 2), t);
      lp.frequency.linearRampToValueAtTime(400 + sp * 70 * Math.min(1.6, 8 / Math.max(2, dist)), t);
      g.gain.linearRampToValueAtTime(v * Math.min(1.4, 7 / Math.max(2.5, dist)), t);
    }
    const end = seg.t + seg.dur;
    g.gain.linearRampToValueAtTime(0, end + 0.05);
    o.start(seg.t);
    o2.start(seg.t);
    o.stop(end + 0.1);
    o2.stop(end + 0.1);
  };
  /** A scan: a filtered sweep rising across it, a ping at each end. */
  const scanSweep = (t0, t1) => {
    noise(t0, t1, fx, 0.13, 'bandpass', 500, { to: 6000, toAt: t1, a: (t1 - t0) * 0.5, r: 0.2, q: 3 });
    osc('sine', 880, t0, t1, keys, 0.015, { to: 1760, toAt: t1, a: 0.1, r: 0.2 });
    bell(t0, 1760, 0.03, 1.2);
    bell(t1, 2637, 0.03, 1.6);
  };
  /** A bird: a few quick rising whistles. */
  const chirp = (t, f, pan = 0) => {
    const n = 2 + Math.floor(Math.random() * 3);
    for (let i = 0; i < n; i += 1) osc('sine', f, t + i * 0.08, t + i * 0.08 + 0.06, keys, 0.022, { to: f * (1.25 + Math.random() * 0.2), toAt: t + i * 0.08 + 0.05, a: 0.005, r: 0.04, pan });
  };
  const birds = (t0, t1) => {
    for (let t = t0; t < t1; t += 0.35 + Math.random() * 0.75) chirp(t, 2600 + Math.random() * 2200, Math.random() * 1.4 - 0.7);
  };
  const crickets = (t0, t1) => {
    for (let t = t0, n = 0; t < t1; t += 0.9, n += 1) {
      for (let i = 0; i < 3; i += 1) noise(t + i * 0.07, t + i * 0.07 + 0.045, amb, 0.035, 'bandpass', 4700, { q: 12, r: 0.03, pan: n % 2 ? 0.4 : -0.4 });
    }
  };
  /** A race segment's engines (three buggies on the leader's speed, lower in slow motion). */
  const raceEngines = (seg, v = 1) => {
    const sp = seg.race.speeds;
    const sl = seg.race.slow;
    for (const [mul, det, vol] of [[1, 0, 0.07], [1.07, 12, 0.05], [0.93, -14, 0.05]]) {
      const o = ac.createOscillator();
      o.type = 'sawtooth';
      o.detune.value = det;
      const o2 = ac.createOscillator();
      o2.type = 'square';
      const lp = ac.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 3;
      const g = ac.createGain();
      g.gain.setValueAtTime(0, seg.t);
      o.connect(lp);
      o2.connect(lp);
      lp.connect(g).connect(fx);
      for (let i = 0; i < sp.length; i += 1) {
        const t = seg.t + i / 30;
        const sv = Math.min(22, Math.max(0, sp[i]));
        const rate = sl[i] ?? 1;
        const fr = (38 + sv * 5.2) * mul * (0.5 + 0.5 * rate);
        o.frequency.setValueAtTime(fr, t);
        o2.frequency.setValueAtTime(fr * 0.5, t);
        lp.frequency.setValueAtTime((300 + sv * 90) * (0.4 + 0.6 * rate), t);
        g.gain.setValueAtTime(vol * v * (0.5 + sv / 30) * (0.7 + 0.3 * rate), t);
      }
      const end = seg.t + sp.length / 30;
      g.gain.setValueAtTime(0, end);
      o.start(seg.t);
      o2.start(seg.t);
      o.stop(end + 0.05);
      o2.stop(end + 0.05);
    }
  };
  /** A race segment's slow motion: the music muffled, a deep whoosh and a heartbeat, a hit as it ends. */
  const slowMuffle = (seg) => {
    const sl = seg.race.slow;
    const a0 = sl.findIndex((x) => x < 0.9);
    if (a0 < 0) return;
    let b0 = a0;
    while (b0 < sl.length && sl[b0] < 0.9) b0 += 1;
    const a = seg.t + a0 / 30;
    const b = seg.t + b0 / 30;
    musF.frequency.setValueAtTime(20000, Math.max(0, a - 0.01));
    musF.frequency.exponentialRampToValueAtTime(320, a + 0.25);
    musF.frequency.setValueAtTime(320, Math.max(a + 0.3, b - 0.2));
    musF.frequency.exponentialRampToValueAtTime(20000, b + 0.1);
    noise(a, b, fx, 0.3, 'lowpass', 500, { to: 120, toAt: b, a: 0.3, r: 0.4 });
    heartbeat(a + 0.3, 0.9);
    boom(b, 1.0);
  };
  /** The time a shot's drive comes closest to the lens (the pass), from its start. */
  const passAt = (seg) => {
    if (!seg.drive) return seg.dur * 0.55;
    let best = 0;
    seg.drive.forEach(([, dist], i) => {
      if (dist < seg.drive[best][1]) best = i;
    });
    return best / 30;
  };

  // ---- the studio's stings, timed to the cards (installOverlay's card)
  const sting = (style, kind, t0, len) => {
    if (kind === 'open') {
      if (style === 'storm') {
        noise(t0, t0 + len, amb, 0.3, 'lowpass', 140, { a: 0.6, r: 0.8 });
        rain(t0 + 0.2, t0 + len, 0.6);
        thunder(t0 + 0.5);
        noise(t0 + 0.82, t0 + 1.0, fx, 0.35, 'highpass', 3000, { r: 0.15 });
        boom(t0 + 1.12, 1.0);
        chord(t0 + 1.1, len - 1.2, [110, 130.8, 164.8], 0.03);
        swell(t0 + 2.4, 1.0, 0.22);
        boom(t0 + 2.4, 0.55);
      } else if (style === 'sweep') {
        chord(t0 + 0.05, len - 0.2, [110, 164.8, 220, 277.2, 493.9], 0.032);
        [1318.5, 1760, 2217.5].forEach((f, i) => bell(t0 + 0.45 + i * 0.22, f, 0.045, 2.4, [-0.3, 0, 0.3][i]));
        noise(t0 + 1.35, t0 + 2.45, fx, 0.16, 'bandpass', 900, { to: 5200, toAt: t0 + 2.3, a: 0.6, r: 0.25, q: 1.4 });
        boom(t0 + 2.1, 0.6);
        bell(t0 + 2.1, 880, 0.04, 3);
      } else if (style === 'scan') {
        drone(t0, t0 + len, 55, 0.03);
        scanSweep(t0 + 0.4, t0 + 1.4);
        boom(t0 + 1.4, 0.6);
        bell(t0 + 1.4, 1318.5, 0.035, 2.4);
        for (let i = 0; i < 8; i += 1) tick(t0 + 1.8 + i * 0.05, 0.7);
        whoosh(t0 + 1.9, 0.6);
      } else if (style === 'dawn') {
        chord(t0, len, [98, 146.8, 196, 246.9, 293.7], 0.03);
        noise(t0, t0 + 1.8, fx, 0.12, 'highpass', 800, { to: 6000, toAt: t0 + 1.8, a: 1.6, r: 0.3 });
        bell(t0 + 1.3, 1174.7, 0.035, 2.6);
        boom(t0 + 2.1, 0.55);
        chirp(t0 + 0.8, 3400, -0.4);
        chirp(t0 + 2.6, 2900, 0.5);
      } else {
        rev(t0 + 0.05, t0 + 1.04, 0.13);
        whoosh(t0 + 1.04);
        slamHit(t0 + 1.04);
        passBy(t0 + 1.06, 1.6, 0.1);
        whoosh(t0 + 1.95);
        noise(t0 + 1.95, t0 + 2.4, fx, 0.15, 'highpass', 5000, { r: 0.3 });
        drone(t0 + 1.0, t0 + len, 41, 0.03);
      }
    } else if (style === 'storm') {
      rain(t0, t0 + len, 0.5);
      thunder(t0 + 0.3);
      boom(t0 + 0.32, 1.3);
      chord(t0 + 0.4, len - 0.5, [110, 138.6, 164.8, 220, 329.6], 0.04);
      for (let i = 0; i < 10; i += 1) bell(t0 + 1.55 + i * 0.07, [880, 987.8, 1108.7, 1318.5, 1480][i % 5] * (i > 4 ? 2 : 1), 0.016, 1.6, (i / 9 - 0.5) * 0.6);
      boom(t0 + 2.5, 0.5);
      thunder(t0 + 3.3, 0.5);
    } else if (style === 'sweep') {
      boom(t0 + 0.2, 1.2);
      chord(t0 + 0.25, len - 0.35, [110, 138.6, 164.8, 220, 329.6, 440], 0.038);
      bell(t0 + 0.4, 1760, 0.04, 3);
      for (let i = 0; i < 10; i += 1) bell(t0 + 1.45 + i * 0.07, [1318.5, 1480, 1661, 1760, 2217.5][i % 5], 0.012, 1.4, (i / 9 - 0.5) * 0.6);
      noise(t0 + 3.5, t0 + 4.5, fx, 0.12, 'bandpass', 900, { to: 5200, toAt: t0 + 4.4, a: 0.5, r: 0.2, q: 1.4 });
      boom(t0 + 2.4, 0.5);
    } else if (style === 'scan') {
      scanSweep(t0 + 0.25, t0 + 1.25);
      boom(t0 + 1.25, 1.1);
      chord(t0 + 1.2, len - 1.3, [146.8, 220, 293.7, 349.2], 0.035);
      for (let i = 0; i < 10; i += 1) tick(t0 + 1.5 + i * 0.07, 1.1);
      boom(t0 + 2.45, 0.5);
      for (let i = 0; i < 8; i += 1) tick(t0 + 2.85 + i * 0.05, 0.6);
    } else if (style === 'dawn') {
      boom(t0 + 0.25, 1.0);
      chord(t0 + 0.3, len - 0.4, [98, 146.8, 196, 246.9, 293.7, 392], 0.036);
      for (let i = 0; i < 10; i += 1) bell(t0 + 1.45 + i * 0.07, [1174.7, 1318.5, 1568, 1760, 1975.5][i % 5], 0.013, 1.4, (i / 9 - 0.5) * 0.6);
      boom(t0 + 2.4, 0.5);
      chirp(t0 + 1.0, 3200, 0.3);
      chirp(t0 + 3.4, 2800, -0.3);
    } else {
      rev(t0, t0 + 0.49, 0.12);
      whoosh(t0 + 0.49);
      slamHit(t0 + 0.49);
      passBy(t0 + 0.5, 1.8, 0.09);
      for (let i = 0; i < 10; i += 1) tick(t0 + 1.6 + i * 0.07, 1.2);
      boom(t0 + 2.55, 0.9);
      chord(t0 + 0.55, len - 0.65, [55, 82.4, 110, 164.8], 0.035);
    }
  };

  const S = (n) => plan.segs.find((s) => s.name === n);
  const open = S('open');
  const end = S('end');

  if (id === 1) {
    // THE STORM. A drone, rain, heartbeats under the words on black and an eerie tone; thunder on the lightning;
    // the mains hum flickering with the lights and dying with them; silence, then the headlights' clunk and a braam;
    // Kalki's engine, toms coming faster and a riser into the last words; a hit on each; dawn's chord.
    sting('storm', 'open', open.t, open.dur);
    sting('storm', 'end', end.t, end.dur);
    const coming = S('text-coming');
    const dawn = S('dawn');
    const body0 = open.t + open.dur - 0.5;
    rain(body0, coming.t + 0.05, 1);
    drone(body0, coming.t, 55, 0.035);
    for (const s of plan.segs) {
      if (s.kind === 'black' && s.name !== 'text-coming') {
        heartbeat(s.t + 0.12, 0.9);
        heartbeat(s.t + 1.3, 0.7);
        eerie(s.t, s.t + s.dur, s.name === 'text-woke' ? 1480 : 1760);
      }
      for (const f of s.flashes) thunder(f);
    }
    const storm = S('storm');
    boom(storm.t + 0.05, 0.8);
    braam(storm.t, 3.4, 49);
    const fl = S('flicker');
    hum(fl.t, fl.t + fl.dur, fl.powerKeys);
    for (const [t, v] of fl.powerKeys.slice(1)) crackle(t, 0.6 + 0.4 * (1 - v));
    const dead = fl.powerKeys[fl.powerKeys.length - 1][0];
    osc('sine', 90, dead, dead + 1.4, sub, 0.6, { to: 28, toAt: dead + 1.2, a: 0.01, r: 0.9 });
    const hl = S('headlights');
    if (hl.lightsOn !== null) {
      noise(hl.lightsOn, hl.lightsOn + 0.08, fx, 0.45, 'bandpass', 900, { q: 3, r: 0.06 });
      boom(hl.lightsOn + 0.02, 1.2);
      braam(hl.lightsOn + 0.02, 3.4, 55);
    }
    const dr = S('drive-front');
    const dp = S('drive-pass');
    const gate = S('gate');
    kalkiEngine(dr);
    kalkiEngine(dp, 0.13);
    let gap = 0.6;
    for (let t = dr.t; t < coming.t - 0.1; t += gap) {
      tom(t, 0.75);
      gap = Math.max(0.14, gap * 0.9);
    }
    braam(dr.t, 3.0, 52);
    braam(gate.t, 3.0, 49);
    if (gate.gate !== null) noise(gate.gate, gate.gate + 2.6, fx, 0.16, 'bandpass', 520, { q: 9, a: 0.6, r: 0.9, to: 380 });
    whoosh(dp.t + passAt(dp) + 0.08, 1.4);
    riser(coming.t - 2.2, coming.t - 0.02);
    const [c1, c2] = coming.titles;
    boom(c1, 1.1);
    boom(c2, 1.4);
    braam(c2, 3.0, 49);
    chord(dawn.t + 0.1, dawn.dur + 0.4, [110, 138.6, 164.8, 220], 0.04);
    for (let i = 0; i < 6; i += 1) tick(dawn.t + 0.6 + i * 0.5, 0.8);
    swell(end.t + 0.3, 1.2, 0.2);
  } else if (id === 2) {
    // THE WEEK. Act 1, daylight: an arpeggio over Am F C G at 100 bpm, a soft kick, hats as it grows, a gentle hit
    // and a bell on each word. A tape stop into the hard cut, a heartbeat. Act 2, the storm: toms and a low pulse at
    // 120 bpm, braams, thunder, the explosion, Kalki's engine, a hit on each word. A riser into the lights coming
    // back; act 3: the anthem (F C G A), down to a held chord on the last words.
    sting('sweep', 'open', open.t, open.dur);
    sting('sweep', 'end', end.t, end.dur);
    const cut = S('cut');
    const storm = S('storm-kalki');
    const back = S('lights-back');
    const sun = S('sunrise');
    const a0 = open.t + open.dur - 0.1;
    const beat = 0.6;
    const prog = [[220, 261.6, 329.6], [174.6, 220, 261.6], [261.6, 329.6, 392], [196, 246.9, 293.7]];
    for (let t = a0, n = 0; t < cut.t - 0.45; t += beat / 2, n += 1) {
      const ch = prog[Math.floor(n / 8) % 4];
      pluck(t, ch[n % 3] * (n % 6 < 3 ? 1 : 2), 0.05 + 0.025 * Math.min(1, (t - a0) / 8), 0.45, n % 2 ? 0.25 : -0.25);
      if (n % 8 === 0) {
        chord(t, beat * 4, ch.map((f) => f / 2), 0.03);
        osc('sine', ch[0] / 4, t, t + beat * 4, bass, 0.25, { a: 0.05, r: 0.5 });
      }
      if (n % 4 === 0) kick(t, 0.55);
      if (t - a0 > 6 && n % 2 === 1) hat(t, 0.5);
    }
    for (const s of plan.segs) {
      if (s.kind !== 'shot' || s.t < a0 || s.t >= cut.t) continue;
      whoosh(s.t, 0.7);
      for (const tt of s.titles) {
        boom(tt, 0.45);
        bell(tt, 1760, 0.03, 2.4);
      }
    }
    tapeStop(cut.t - 0.42, 0.45);
    heartbeat(cut.t + 0.35, 0.9);
    const b2 = 0.5;
    for (let t = storm.t, n = 0; t < back.t - 0.3; t += b2 / 2, n += 1) {
      osc('sawtooth', n % 16 < 12 ? 55 : 49, t, t + 0.2, bass, 0.14, { a: 0.005, r: 0.12, lp: 260 });
      if (n % 4 === 0) tom(t, 0.85);
      if (n % 8 === 6) snare(t, 0.6);
      hat(t, n % 2 ? 0.35 : 0.6);
    }
    for (let t = storm.t; t < back.t - 1; t += b2 * 8) braam(t, 3.6, 49);
    thunder(storm.t + 0.05);
    boom(storm.t, 1.0);
    for (const s of plan.segs) {
      if (s.kind !== 'shot' || s.t < storm.t || s.t >= back.t) continue;
      if (s.t > storm.t) whoosh(s.t);
      for (const f of s.flashes) thunder(f);
      for (const b of s.booms) blast(b);
      for (const tt of s.titles) boom(tt, 0.8);
      kalkiEngine(s, s.name === 'pass' ? 0.13 : 0.1);
      if (s.powerKeys) {
        for (const [t, v] of s.powerKeys.slice(1)) crackle(t, 0.5 + 0.5 * (1 - v));
        const dead = s.powerKeys[s.powerKeys.length - 1][0];
        osc('sine', 90, dead, dead + 1.4, sub, 0.5, { to: 28, toAt: dead + 1.2, a: 0.01, r: 0.9 });
      }
    }
    const pass = S('pass');
    whoosh(pass.t + passAt(pass) + 0.08, 1.4);
    const on = back.powerRamp ? back.powerRamp[0] + 0.3 : back.t + 0.8;
    riser(back.t - 1.6, on);
    boom(on, 1.4);
    const prog3 = [[174.6, 220, 261.6], [261.6, 329.6, 392], [196, 246.9, 293.7], [220, 277.2, 329.6]];
    const stop = sun.titles[1];
    for (let t = on, n = 0; t < stop - 0.05; t += 0.25, n += 1) {
      const ch = prog3[Math.floor(n / 8) % 4];
      if (n % 2 === 0) kick(t, 0.85);
      if (n % 4 === 2) snare(t, 0.8);
      hat(t, 0.5);
      if (n % 8 === 0) {
        chord(t, 2.0, ch, 0.04);
        osc('sawtooth', ch[0] / 4, t, t + 2.0, bass, 0.12, { a: 0.02, r: 0.3, lp: 400 });
      }
      pluck(t, ch[n % 3] * 2, 0.045, 0.3, n % 2 ? 0.3 : -0.3);
    }
    boom(sun.titles[0], 0.8);
    boom(stop, 1.3);
    chord(stop, end.t - stop + 0.6, [110, 138.6, 164.8, 220, 329.6], 0.04);
  } else if (id === 3) {
    // THE RACE. The crowd; heartbeats and a long riser through the countdown, a beep on each light; on GO a slam
    // and the drop (140 bpm drums, a saw bass riff) with the engines on the pack's speed; a hit on each word; the
    // music muffled and a deep whoosh through the slow motion, a hit on the landing; silence for the words on
    // black; the drums again, a riser into the aerial, a hit on each last word.
    const m = plan.marks;
    sting('slam', 'open', open.t, open.dur);
    sting('slam', 'end', end.t, end.dur);
    const card = S('card');
    const g0 = m.grid;
    const go = m.GO ?? g0 + 3;
    const fin = m.END ?? end.t;
    noise(g0, card.t, amb, 0.35, 'bandpass', 900, { q: 0.5, a: 0.8, r: 0.3 });
    noise(m.front ?? card.t + card.dur, fin, amb, 0.3, 'bandpass', 900, { q: 0.5, a: 0.3, r: 0.8 });
    for (let t = g0 + 0.3; t < go - 0.3; t += 0.85) heartbeat(t, 0.6);
    riser((m.L1 ?? go - 3) - 0.6, go, 0.8);
    for (const k of ['L1', 'L2', 'L3']) if (m[k] !== undefined) osc('square', 520, m[k], m[k] + 0.32, fx, 0.11, { a: 0.004, r: 0.08, lp: 3000 });
    osc('square', 1040, go, go + 0.7, fx, 0.13, { a: 0.004, r: 0.3, lp: 4000 });
    slamHit(go, 0.9);
    noise(go, go + 2.6, amb, 0.55, 'bandpass', 1100, { q: 0.4, a: 0.2, r: 1.6 });
    // Engines: three buggies, their pitch on the leader's speed (lower in slow motion), silent on the cards.
    const sp = plan.speeds;
    const sl = plan.slow;
    for (const [mul, det, vol] of [[1, 0, 0.07], [1.07, 12, 0.05], [0.93, -14, 0.05]]) {
      const o = ac.createOscillator();
      o.type = 'sawtooth';
      o.detune.value = det;
      const o2 = ac.createOscillator();
      o2.type = 'square';
      const lp = ac.createBiquadFilter();
      lp.type = 'lowpass';
      lp.Q.value = 3;
      const g = ac.createGain();
      g.gain.value = 0.0001;
      o.connect(lp);
      o2.connect(lp);
      lp.connect(g).connect(fx);
      for (let i = 0; i < sp.length; i += 1) {
        const t = i / 30;
        const v = Math.min(22, Math.max(0, sp[i]));
        const rate = sl[i] ?? 1;
        const f = (38 + v * 5.2) * mul * (0.5 + 0.5 * rate);
        o.frequency.setValueAtTime(f, t);
        o2.frequency.setValueAtTime(f * 0.5, t);
        lp.frequency.setValueAtTime((300 + v * 90) * (0.4 + 0.6 * rate), t);
        g.gain.setValueAtTime(sp[i] < 0 ? 0 : t < go - 0.2 ? vol * 0.35 : vol * (0.5 + v / 30) * (0.7 + 0.3 * rate), t);
      }
      o.start(0);
      o2.start(0);
      o.stop(plan.duration);
      o2.stop(plan.duration);
    }
    // The drop: from GO to the card, and from the front shot to the aerial's words.
    const beat = 60 / 140;
    const riff = [55, 55, 65.4, 55, 73.4, 55, 65.4, 49];
    const groove = (from, to, busy) => {
      for (let t = from, n = 0; t < to; t += beat, n += 1) {
        kick(t, 0.95);
        if (n % 2 === 1) snare(t, 0.8);
        hat(t + beat / 2, 0.7);
        if (busy) hat(t + beat / 4, 0.4);
        osc('sawtooth', riff[n % 8], t, t + beat * 0.9, bass, 0.16, { a: 0.005, r: 0.1, lp: 420, q: 4 });
      }
    };
    groove(go, card.t - 0.05, false);
    const back = m.front ?? card.t + card.dur;
    const words = fin - 4.2;
    groove(back, words - 0.05, true);
    for (const k of ['behind', 'side', 'corner', 'chase', 'jump', 'side2', 'crane']) if (m[k] !== undefined) whoosh(m[k]);
    for (const [text, t0] of plan.titles) {
      if (text === 'NO BRAKES' || text === 'NO MERCY') {
        boom(t0, 0.9);
        snare(t0, 1.2);
        clang(t0, 0.5);
      }
    }
    // Slow motion: the music muffled, a deep whoosh and a heartbeat; opened again with a hit as it ends.
    const slowFrom = sl.findIndex((x) => x < 0.9);
    if (slowFrom >= 0) {
      let slowTo = slowFrom;
      while (slowTo < sl.length && sl[slowTo] < 0.9) slowTo += 1;
      const a = slowFrom / 30;
      const b = slowTo / 30;
      musF.frequency.setValueAtTime(20000, Math.max(0, a - 0.01));
      musF.frequency.exponentialRampToValueAtTime(320, a + 0.25);
      musF.frequency.setValueAtTime(320, b - 0.2);
      musF.frequency.exponentialRampToValueAtTime(20000, b + 0.1);
      noise(a, b, fx, 0.3, 'lowpass', 500, { to: 120, toAt: b, a: 0.3, r: 0.4 });
      osc('sine', 70, a, b, sub, 0.4, { to: 35, toAt: b, a: 0.2, r: 0.4 });
      heartbeat(a + 0.3, 0.9);
      heartbeat(a + 1.2, 0.8);
      boom(b, 1.0);
    }
    // The words on black: the music stops, one hit, a swell back in.
    boom(card.titles[0], 1.2);
    swell(back, 0.8, 0.25);
    riser(words - 1.8, words);
    boom(words, 1.3);
    boom(fin - 3.5, 1.3);
    braam(fin - 3.5, 3.2, 55);
    chord(words, fin - words + 0.4, [110, 138.6, 164.8, 220], 0.04);
  } else if (id === 4) {
    // LOOK FAMILIAR? A pulse at 110 bpm (plucks over Dm Bb F C and a pad), growing: a kick from the drop, a snare,
    // hats; the scan's sweep and pings; a whoosh and a hit as the camera drops in; a blip on each place's name, a soft
    // hit on each big line, a ping on each side-by-side; a riser into the golden pull-back, a hit on each of its lines.
    sting('scan', 'open', open.t, open.dur);
    sting('scan', 'end', end.t, end.dur);
    const real = S('real');
    const morph = S('morph');
    const drop = S('drop');
    const golden = S('golden');
    const beat = 60 / 110;
    const prog = [[146.8, 174.6, 220], [116.5, 146.8, 174.6], [174.6, 220, 261.6], [130.8, 164.8, 196]];
    const quiet = golden.big[1] ?? end.t;
    for (let t = real.t, n = 0; t < end.t - 0.1; t += beat / 2, n += 1) {
      const ch = prog[Math.floor(n / 8) % 4];
      const late = t >= quiet;
      pluck(t, ch[n % 3] * 2 * (n % 4 === 3 ? 2 : 1), (late ? 0.025 : 0.035) + 0.015 * Math.min(1, (t - real.t) / 12), 0.32, n % 2 ? 0.3 : -0.3);
      if (n % 8 === 0) {
        chord(t, beat * 4, ch, 0.026);
        osc('sine', ch[0] / 2, t, t + beat * 4, bass, 0.22, { a: 0.05, r: 0.5 });
      }
      if (late) continue;
      if (t >= drop.t && n % 2 === 0) kick(t, 0.75);
      if (t >= drop.t + beat * 8 && n % 4 === 2) snare(t, 0.55);
      if (t >= S('ric').t && n % 2 === 1) hat(t, 0.45);
    }
    scanSweep(morph.t + 0.4, morph.t + 2.6);
    riser(drop.t - 1.2, drop.t + 0.2, 0.6);
    whoosh(drop.t + 0.4, 1.2);
    boom(drop.t + 0.5, 0.9);
    for (const s of plan.segs) {
      for (const tt of s.tags ?? []) for (let i = 0; i < 4; i += 1) tick(tt + i * 0.06, 0.9);
      if (s.name !== 'golden') for (const tt of s.big ?? []) boom(tt, 0.5);
      if (s.name.startsWith('split')) {
        whoosh(s.t, 0.7);
        bell(s.t + 0.1, 1318.5, 0.03, 2);
      } else if (s.kind === 'shot' && s.t > drop.t) whoosh(s.t, 0.6);
    }
    riser(golden.t - 1.6, golden.t);
    boom(golden.t, 1.1);
    chord(golden.t, end.t - golden.t + 0.5, [146.8, 220, 293.7, 349.2, 440], 0.035);
    boom(golden.big[1], 1.2);
  } else if (id === 5) {
    // A DAY ON CAMPUS. Birdsong from dawn to dusk over a gentle melody (G D Em C at 84 bpm) that grows a soft kick and
    // hats through the day; a clock's tick and a chime on each hour; warm chords at dusk; crickets and a low pad at
    // night; a swell and a hit for the last lines.
    sting('dawn', 'open', open.t, open.dur);
    sting('dawn', 'end', end.t, end.dur);
    const gate = S('gate');
    const civil = S('civil');
    const hostel = S('hostel');
    const night = S('night');
    birds(gate.t, civil.t + 1.5);
    const beat = 60 / 84;
    const prog = [[196, 246.9, 293.7], [146.8, 185, 220], [164.8, 196, 246.9], [130.8, 164.8, 196]];
    for (let t = gate.t, n = 0; t < night.t + 1.6; t += beat / 2, n += 1) {
      const ch = prog[Math.floor(n / 8) % 4];
      const soft = t >= hostel.t ? 0.6 : 1;
      pluck(t, ch[[0, 1, 2, 1][n % 4]] * 2, 0.04 * soft, 0.5, n % 2 ? 0.25 : -0.25);
      if (n % 8 === 0) {
        chord(t, beat * 4, ch, 0.028);
        osc('sine', ch[0] / 2, t, t + beat * 4, bass, 0.2, { a: 0.05, r: 0.6 });
      }
      if (t >= S('road').t && t < civil.t && n % 4 === 0) kick(t, 0.5);
      if (t >= S('ece').t && t < civil.t && n % 2 === 1) hat(t, 0.35);
    }
    for (const s of plan.segs) {
      for (const tt of s.clocks ?? []) {
        tick(tt, 1.4);
        tick(tt + 0.5, 0.9);
        bell(tt + 0.02, 1568, 0.025, 1.8);
      }
      if (s.kind === 'shot' && s.t > gate.t) whoosh(s.t, 0.45);
    }
    chord(civil.t, civil.dur + 0.6, [130.8, 164.8, 196, 246.9, 329.6], 0.035);
    crickets(hostel.t, end.t + end.dur);
    drone(hostel.t, end.t + 1, 49, 0.025);
    const finale = night.big[0];
    swell(finale, 1.2, 0.22);
    boom(finale, 1.0);
    boom(night.big[1], 1.2);
    chord(finale, end.t - finale + 0.5, [98, 146.8, 196, 246.9, 293.7], 0.035);
  } else if (id === 6) {
    // WHAT IF? The hook: the buggy's pass-by and a hit on each half of the question, a riser into the studio card's
    // sweep (its sting started early, as the card is quick). NOW IT IS. slams in and the drop starts: a 120 bpm
    // anthem (Am F C G: drums, a bass line, an arpeggio, chords) with a hit on each feature; engines, thunder, the
    // fest's crowd, blasts in their shots; the drums stop for THREE STORIES., a hit and a chord for ONE CAMPUS.
    const hookA = S('hook-pass');
    const hookB = S('hook-drop');
    const card = S('open');
    const now = S('now');
    const stories = S('stories');
    sting('sweep', 'open', card.t - 0.2, card.dur + 0.2);
    sting('sweep', 'end', end.t, end.dur);
    kalkiEngine(hookA, 0.14);
    whoosh(hookA.t + passAt(hookA) + 0.08, 1.4);
    for (const tt of hookA.big) {
      boom(tt, 0.9);
      clang(tt, 0.35);
    }
    whoosh(hookB.t, 0.9);
    for (const tt of hookB.big) {
      boom(tt, 1.2);
      clang(tt, 0.45);
    }
    riser(hookB.t + 0.6, card.t + 0.1, 0.6);
    slamHit(now.titles[0], 1.1);
    const beat = 0.5;
    const prog = [[220, 261.6, 329.6], [174.6, 220, 261.6], [261.6, 329.6, 392], [196, 246.9, 293.7]];
    const stop = stories.big[0];
    for (let t = now.t + now.dur, n = 0; t < stop - 0.05; t += beat / 2, n += 1) {
      const ch = prog[Math.floor(n / 8) % 4];
      if (n % 2 === 0) kick(t, 0.9);
      if (n % 4 === 2) snare(t, 0.85);
      hat(t, n % 2 ? 0.45 : 0.7);
      osc('sawtooth', (ch[0] / 4) * (n % 4 === 3 ? 1.5 : 1), t, t + beat * 0.45, bass, 0.15, { a: 0.005, r: 0.1, lp: 420, q: 3 });
      pluck(t, ch[n % 3] * 2, 0.04, 0.3, n % 2 ? 0.3 : -0.3);
      if (n % 8 === 0) chord(t, beat * 4, ch, 0.03);
    }
    for (const s of plan.segs) {
      if (s.kind !== 'shot' || s.t < now.t) continue;
      whoosh(s.t, 0.6);
      if (s.name !== 'stories') {
        for (const tt of s.big) {
          boom(tt, 0.6);
          snare(tt, 0.9);
        }
      }
      for (const fl of s.flashes) thunder(fl, 0.8);
      for (const b of s.booms) blast(b);
      kalkiEngine(s, 0.1);
      if (s.race) raceEngines(s);
    }
    const race = S('race');
    osc('square', 1040, race.t + 0.3, race.t + 0.9, fx, 0.12, { a: 0.004, r: 0.3, lp: 4000 });
    const fest = S('fest');
    noise(fest.t, fest.t + fest.dur, amb, 0.4, 'bandpass', 1000, { q: 0.4, a: 0.3, r: 0.5 });
    boom(stop, 1.3);
    braam(stop, 3.2, 55);
    boom(stories.big[1], 1.2);
    chord(stories.big[1], end.t - stories.big[1] + 0.5, [110, 164.8, 220, 277.2, 329.6], 0.04);
  } else if (id === 7) {
    // MEET KALKI. The hook: rain, a heartbeat, the headlights' clunk with a hit and a braam, a slam on the question;
    // the studio card (a rev into the slam, started early); then a 128 bpm drive (drums, a saw bass riff) under the
    // buggy's engine in every shot it drives, a hit on each line, a rev and a whoosh for the boost, the race's engines
    // and its slow motion muffling the music, thunder and blasts at night; down to a chord for the last line.
    const hook = S('hook');
    const card = S('open');
    const reveal = S('reveal');
    const sunset = S('sunset');
    sting('slam', 'open', card.t - 0.55, card.dur + 0.55);
    sting('slam', 'end', end.t, end.dur);
    rain(hook.t, hook.t + hook.dur + 0.5, 0.5);
    heartbeat(hook.t + 0.1, 0.8);
    if (hook.lightsOn !== null) {
      noise(hook.lightsOn, hook.lightsOn + 0.08, fx, 0.45, 'bandpass', 900, { q: 3, r: 0.06 });
      boom(hook.lightsOn + 0.02, 1.1);
      braam(hook.lightsOn, 2.4, 55);
    }
    for (const fl of hook.flashes) thunder(fl);
    for (const tt of hook.big) {
      boom(tt, 0.8);
      clang(tt, 0.4);
    }
    const beat = 60 / 128;
    const riff = [55, 55, 65.4, 55, 73.4, 55, 65.4, 49];
    const stop = sunset.big[0] ?? sunset.t;
    for (let t = reveal.t, n = 0; t < stop - 0.05; t += beat, n += 1) {
      kick(t, 0.95);
      if (n % 2 === 1) snare(t, 0.8);
      hat(t + beat / 2, 0.7);
      osc('sawtooth', riff[n % 8], t, t + beat * 0.9, bass, 0.16, { a: 0.005, r: 0.1, lp: 420, q: 4 });
    }
    for (const s of plan.segs) {
      if (s.kind !== 'shot' || s.t <= card.t) continue;
      whoosh(s.t, 0.6);
      if (s.name !== 'sunset') {
        for (const tt of s.big) {
          boom(tt, 0.7);
          clang(tt, 0.3);
        }
      }
      for (const fl of s.flashes) thunder(fl, 0.8);
      for (const b of s.booms) blast(b);
      kalkiEngine(s, s.name === 'boost' ? 0.15 : 0.11);
      if (s.race) {
        raceEngines(s);
        slowMuffle(s);
      }
    }
    const boost = S('boost');
    rev(boost.t - 0.3, boost.t + 0.5, 0.1);
    whoosh(boost.t + passAt(boost) + 0.08, 1.5);
    boom(stop, 1.2);
    chord(stop, end.t - stop + 0.5, [55, 82.4, 110, 164.8, 220], 0.04);
  } else if (id === 8) {
    // EVERY FACE. The hook: rain, thunder on the lightning, heartbeats and an eerie tone, a hit on each line; the
    // studio card (started early); the faces: a 90 bpm theme (plucks over Em C G D, a pad, a soft kick) with a hit
    // and a bell on each name; drums in for MAKE FRIENDS / RIVALS / THE FEST (the race's engines, the crowd); a big
    // hit for ONE CREW.; thunder and a braam for THREE STORIES.; dawn's chord for ONE CAMPUS., a swell under the
    // question.
    const hook = S('hook');
    const card = S('open');
    const raju = S('raju');
    const friends = S('friends');
    const crew = S('crew');
    const stories = S('stories');
    const campus = S('campus');
    sting('storm', 'open', card.t - 0.3, card.dur + 0.3);
    sting('storm', 'end', end.t, end.dur);
    rain(hook.t, card.t + 0.6, 0.8);
    heartbeat(hook.t + 0.15, 0.9);
    heartbeat(hook.t + 1.4, 0.8);
    eerie(hook.t, hook.t + hook.dur, 1760);
    for (const fl of hook.flashes) thunder(fl);
    for (const tt of hook.big) boom(tt, 0.8);
    const beat = 60 / 90;
    const prog = [[164.8, 196, 246.9], [130.8, 164.8, 196], [196, 246.9, 293.7], [146.8, 185, 220]];
    const stop = crew.big[0];
    for (let t = raju.t, n = 0; t < stop - 0.05; t += beat / 2, n += 1) {
      const ch = prog[Math.floor(n / 8) % 4];
      pluck(t, ch[[0, 1, 2, 1][n % 4]] * 2, 0.045, 0.45, n % 2 ? 0.25 : -0.25);
      if (n % 8 === 0) {
        chord(t, beat * 4, ch, 0.03);
        osc('sine', ch[0] / 2, t, t + beat * 4, bass, 0.22, { a: 0.05, r: 0.6 });
      }
      if (n % 4 === 0) kick(t, t >= friends.t ? 0.85 : 0.5);
      if (t >= friends.t) {
        if (n % 4 === 2) snare(t, 0.7);
        hat(t, n % 2 ? 0.4 : 0.6);
      }
    }
    for (const s of plan.segs) {
      if (s.kind !== 'shot' || s.t <= card.t) continue;
      whoosh(s.t, 0.55);
      for (const tt of s.casts) {
        boom(tt, 0.5);
        bell(tt + 0.02, 1318.5, 0.03, 2);
      }
      if (!['crew', 'stories', 'campus'].includes(s.name)) {
        for (const tt of s.big) {
          boom(tt, 0.6);
          snare(tt, 0.8);
        }
      }
      for (const fl of s.flashes) thunder(fl, 0.9);
      if (s.race) raceEngines(s, 0.6);
    }
    const fest = S('fest');
    noise(fest.t, fest.t + fest.dur, amb, 0.4, 'bandpass', 1000, { q: 0.4, a: 0.3, r: 0.5 });
    boom(stop, 1.3);
    chord(stop, crew.dur + 0.4, [164.8, 246.9, 329.6, 392], 0.04);
    rain(stories.t, stories.t + stories.dur + 0.4, 0.8);
    boom(stories.big[0], 1.2);
    braam(stories.big[0], 3.0, 49);
    boom(campus.big[0], 1.1);
    chord(campus.big[0], end.t - campus.big[0] + 0.5, [98, 146.8, 196, 246.9, 293.7], 0.04);
    swell(campus.big[1], 1.0, 0.2);
  } else if (id === 9) {
    // THE VIEW. Birdsong at first light over a slow pad (D A Bm G at 66 bpm) and a soft pluck that grows a gentle
    // kick over the campus; a ping and a bell on each summit's name, a soft hit and a bell on each big line, warm
    // chords at dusk. Then it all stops on the cut to the storm: a drone, rain, thunder on the lightning, heartbeats,
    // a riser into the last words and a hit on each; dawn's chord into the end card.
    sting('dawn', 'open', open.t, open.dur);
    sting('dawn', 'end', end.t, end.dur);
    const first = S('first-light');
    const campus = S('campus');
    const kalki = S('kalki');
    const glow = S('alpenglow');
    const storm = S('storm');
    const coming = S('text-coming');
    const dawn = S('dawn');
    birds(first.t, campus.t + campus.dur);
    const beat = 60 / 66;
    const prog = [[146.8, 185, 220], [110, 138.6, 164.8], [123.5, 146.8, 185], [98, 123.5, 146.8]];
    for (let t = first.t + 0.2, n = 0; t < storm.t - 0.3; t += beat / 2, n += 1) {
      const ch = prog[Math.floor(n / 8) % 4];
      const grow = Math.min(1, (t - first.t) / 10);
      pluck(t, ch[[0, 1, 2, 1][n % 4]] * 2, 0.022 + 0.018 * grow, 0.6, n % 2 ? 0.25 : -0.25);
      if (n % 8 === 0) {
        chord(t, beat * 4 + 0.3, ch, 0.03);
        osc('sine', ch[0] / 2, t, t + beat * 4, bass, 0.18, { a: 0.3, r: 0.8 });
      }
      if (t >= campus.t && t < glow.t && n % 4 === 0) kick(t, 0.45);
      if (t >= kalki.t && t < glow.t && n % 2 === 1) hat(t, 0.3);
    }
    for (const s of plan.segs) {
      for (const tt of s.tags ?? []) {
        for (let i = 0; i < 4; i += 1) tick(tt + i * 0.06, 0.7);
        bell(tt + 0.05, 1174.7, 0.03, 2.4);
      }
      if (s.name !== 'text-coming') {
        for (const tt of s.big ?? []) {
          boom(tt, 0.5);
          bell(tt + 0.02, 880, 0.025, 2.2);
        }
      }
      for (const f of s.flashes) thunder(f);
    }
    chord(glow.t, glow.dur + 0.6, [146.8, 220, 293.7, 370, 440], 0.035);
    rain(storm.t, coming.t + 0.4, 0.9);
    drone(storm.t, coming.t + coming.dur, 49, 0.035);
    boom(storm.t + 0.05, 0.9);
    braam(storm.t + 0.05, 3.4, 49);
    heartbeat(storm.t + 0.6, 0.8);
    heartbeat(storm.t + 1.9, 0.7);
    riser(coming.t - 1.8, coming.t - 0.02);
    const [c1, c2] = coming.titles;
    boom(c1, 1.1);
    boom(c2, 1.4);
    braam(c2, 3.0, 49);
    chord(dawn.t + 0.1, dawn.dur + 0.4, [146.8, 220, 293.7, 370], 0.04);
    swell(end.t + 0.3, 1.2, 0.2);
  }

  const buf = await ac.startRendering();
  // 16-bit PCM WAV.
  const n = buf.length;
  const ch = [buf.getChannelData(0), buf.getChannelData(1)];
  const ab = new ArrayBuffer(44 + n * 4);
  const dv = new DataView(ab);
  const str = (o, s) => { for (let i = 0; i < s.length; i += 1) dv.setUint8(o + i, s.charCodeAt(i)); };
  str(0, 'RIFF');
  dv.setUint32(4, 36 + n * 4, true);
  str(8, 'WAVE');
  str(12, 'fmt ');
  dv.setUint32(16, 16, true);
  dv.setUint16(20, 1, true);
  dv.setUint16(22, 2, true);
  dv.setUint32(24, SR, true);
  dv.setUint32(28, SR * 4, true);
  dv.setUint16(32, 4, true);
  dv.setUint16(34, 16, true);
  str(36, 'data');
  dv.setUint32(40, n * 4, true);
  let o = 44;
  for (let i = 0; i < n; i += 1) {
    for (let c = 0; c < 2; c += 1) {
      const v = Math.max(-1, Math.min(1, ch[c][i]));
      dv.setInt16(o, v < 0 ? v * 0x8000 : v * 0x7fff, true);
      o += 2;
    }
  }
  let bin = '';
  const bytes = new Uint8Array(ab);
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(bin);
}
