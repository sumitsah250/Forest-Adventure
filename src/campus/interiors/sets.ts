// Story rooms: six furnished templates for the rooms story scenes are played in (story 2's briefings), each with
// named spots for the people in a scene ("marks", Kit.mark) and the pictures the story needs (storyTex.ts).
//
//   planning       Mission planning office: a big meeting table with the night's map on it, chairs, a whiteboard,
//                  a campus map on the wall, a side desk with monitors, files, a clock.
//   investigation  Investigation room: the evidence board, notes, a whiteboard, two workstations, a table of
//                  printouts; sub 'mitra' adds MITRA's server rack.
//   techLab        Computer laboratory: rows of computers facing a projected screen, a server rack, a diagram;
//                  sub names the screen's picture ('code', 'gnss').
//   controlRoom    The Power House control room: a long desk of monitors, the mimic diagram, breaker cabinets.
//   staffRoom      Staff / common room: a sofa set and tea, a desk with a register and a radio, a TV.
//   privateOffice  A head's office: an executive desk with a drawing on it, a high chair, visitors' chairs, shelves.
//   mechWorkshop   A workshop hall (work.ts's workshop) with a staging bay inside its door: a workbench with a vice
//                  and tools, a tool cart, and a board with a drawing and the ring-road map.
//
// Which room gets which template is the story's choice (interior.ts setRoomSets), never a building's default.
//
// Marks every template sets (the scene data in story/v2/scenes.ts uses these names):
//   player             where the player stands for the scene, facing the main speaker's side
//   host               the main speaker's standing spot; hostSeat when the template has their chair
//   a, b, c            more standing spots (around a table, beside a board)
//   seat1, seat2, …    chairs (the spot is the chair, facing the way one sits)
//   …Look              look-at targets with a height (boardLook, mapLook, screenLook, tableLook, rackLook)
//   window             by a window, facing out (when the room has one)
// interior.ts adds door:in, door:out and centre to every story room.

import type { Furnisher, Mat, Room } from './kit.ts';
import { FURNISH as WORK } from './work.ts';
import { FURNISH as STUDY } from './study.ts';
import {
  Frame, Obj, almirah, at, bookshelf, chair, clamp, clock, desk, dispenser, fans, frameOf, inCorner, keyboard, monitor, officeChair,
  plant, sofa, stool, tv,
} from './study.ts';

/** A spot wanted for a mark, settled once everything is placed (so it lands on clear floor). */
interface Want { name: string; f: number; x: number; df: number; dx: number; y: number; exact?: boolean }

/** Collects marks and puts each on the nearest clear floor round where it was asked for. */
class Marks {
  private list: Want[] = [];
  private readonly F: Frame;
  constructor(F: Frame) {
    this.F = F;
  }

  /** Someone standing at (f, x) facing (df, dx). */
  stand(name: string, f: number, x: number, df: number, dx: number): void {
    this.list.push({ name, f, x, df, dx, y: 0 });
  }

  /** A chair or a look-at target: exactly here. */
  exact(name: string, f: number, x: number, df: number, dx: number, y = 0): void {
    this.list.push({ name, f, x, df, dx, y, exact: true });
  }

  /** Facing toward a point (f, x) from (f0, x0). */
  standToward(name: string, f0: number, x0: number, f: number, x: number): void {
    const l = Math.hypot(f - f0, x - x0) || 1;
    this.stand(name, f0, x0, (f - f0) / l, (x - x0) / l);
  }

  done(): void {
    const F = this.F;
    for (const w of this.list) {
      if (w.exact) {
        F.stage(w.name, w.f, w.x, w.df, w.dx, w.y);
        continue;
      }
      let best: [number, number] | null = null;
      search: for (let r = 0; r <= 1.6; r += 0.15) {
        const n = r === 0 ? 1 : 12;
        for (let k = 0; k < n; k += 1) {
          const a = (k / n) * Math.PI * 2;
          const f = w.f + Math.cos(a) * r;
          const x = w.x + Math.sin(a) * r;
          if (f < 0.35 || f > F.D - 0.35 || Math.abs(x) > F.W / 2 - 0.35) continue;
          if (F.free(f, x, 0.3)) {
            best = [f, x];
            break search;
          }
        }
      }
      const [f, x] = best ?? [clamp(w.f, 0.4, F.D - 0.4), clamp(w.x, -F.W / 2 + 0.4, F.W / 2 - 0.4)];
      F.stage(w.name, f, x, w.df, w.dx, 0);
    }
  }
}

/**
 * A framed picture on frame G's front wall: w × h, bottom at y0, as near `prefer` as the wall allows.
 * Returns the across position, or null when nothing fits.
 */
function wallPicture(G: Frame, tex: string, w: number, h: number, y0: number, prefer = 0, frame: Mat = 'darkwood'): number | null {
  const top = Math.min(G.H - 0.15, y0 + h);
  const hh = top - y0;
  if (hh < h * 0.7) return null;
  const x = G.spot(w + 0.08, y0 - 0.04, top + 0.04, prefer);
  if (x === null) return null;
  G.box(frame, 0.015, x, y0 - 0.04, w + 0.08, hh + 0.08, 0.03);
  G.poster(tex, 0.034, x, y0 + hh / 2, w, hh, 1, 0);
  G.mark(x, w + 0.08, y0 - 0.04, top + 0.04);
  return x;
}

/** A stack of files and folders on a surface (bottom y) at (a, b) of `o`. */
function files(o: Obj, a: number, b: number, y: number, n = 3): void {
  const cols: Mat[] = ['blue', 'red', 'yellow', 'green', 'cream'];
  let h = y;
  for (let i = 0; i < n; i += 1) {
    const t = 0.03 + (i % 2) * 0.02;
    o.box(i % 2 ? 'paper' : cols[(((i * 3 + Math.round(Math.abs(a) * 10)) % cols.length) + cols.length) % cols.length], a + (i % 2) * 0.01, b, h, 0.32, t, 0.24);
    h += t;
  }
}

/** A laptop, open, its screen facing -a of `o` (showing `tex` when given). */
function laptop(o: Obj, a: number, b: number, y: number, tex?: string): void {
  o.box('black', a, b, y, 0.24, 0.015, 0.34);
  o.box('black', a + 0.12, b, y + 0.015, 0.012, 0.22, 0.34);
  if (tex) o.poster(tex, a + 0.112, b, y + 0.125, 0.31, 0.2);
}

/** A desk telephone and a mug. */
function deskBits(o: Obj, a: number, b: number, y: number): void {
  o.box('black', a, b, y, 0.18, 0.06, 0.2);
  o.cyl('white', a + 0.05, b + 0.25, y, 0.04, 0.1, { seg: 8 });
}

/** A server rack (sa deep, sb wide): dark cabinet, blinking fronts (the 'light' and 'screen' strips) on its +a face. */
function serverRack(o: Obj, sb = 0.6, sa = 0.9, h = 2.0): void {
  o.box('machineDark', 0, 0, 0, sa, h, sb, true);
  for (let i = 0; i < 7; i += 1) {
    const y = 0.25 + i * 0.24;
    o.box('black', sa / 2 + 0.005, 0, y, 0.01, 0.16, sb - 0.08);
    o.box(i % 3 === 0 ? 'light' : 'screen', sa / 2 + 0.012, -sb / 2 + 0.1, y + 0.06, 0.006, 0.025, 0.08);
    o.box('light', sa / 2 + 0.012, sb / 2 - 0.1, y + 0.06, 0.006, 0.02, 0.02);
  }
}

/** A small radio set (the guard's), its front facing -a. */
function radio(o: Obj, a: number, b: number, y: number): void {
  o.box('machineDark', a, b, y, 0.12, 0.14, 0.26);
  o.box('metal', a - 0.062, b - 0.05, y + 0.04, 0.005, 0.07, 0.1);
  o.cyl('chrome', a, b + 0.1, y + 0.14, 0.006, 0.32, { seg: 5 });
}

/** A workstation desk against frame F's wall-side: desk, monitor showing `tex`, keyboard, chair; marks the seat. */
function workstation(F: Frame, M: Marks, f: number, x: number, dir: 0 | 1 | 2 | 3, seat: string, tex?: string, wide = 1.3): boolean {
  const o = at(F, f, x, dir);
  // The desk runs along b; the sitter is at -a looking +a.
  if (!o.put(0.32, 0, 0.7, wide, 0.76)) return false;
  desk(o.sub(0.32, 0), 0.7, wide);
  monitor(o, 0.52, -0.15, 0.76, 0.52);
  if (tex) o.poster(tex, 0.485, -0.15, 0.76 + 0.1 + 0.156, 0.49, 0.29);
  keyboard(o, 0.3, -0.15, 0.76);
  files(o, 0.4, wide / 2 - 0.25, 0.76, 2);
  const c = o.sub(-0.32, 0);
  officeChair(c, 'black');
  const [cf, cx] = c.pt(0, 0);
  const [af, ax] = o.pt(1, 0);
  M.exact(seat, cf, cx, af - f, ax - x);
  return true;
}

// ==================================================================== planning office

const planning: Furnisher = (room, k) => {
  const F = frameOf(room, k);
  const M = new Marks(F);
  const { W, D } = F;
  const tableTex = room.sub === 'ring' ? 'map:ring' : 'map:plan';
  // The whiteboard (the plan) on the front wall, a presenter's spot beside it.
  const bw = clamp(W * 0.5, 1.4, 2.4);
  const bx = wallPicture(F, 'whiteboard:night', bw, Math.min(1.1, bw * 0.5), 0.95, 0, 'metal');
  if (bx !== null) {
    M.exact('boardLook', 0.05, bx, 1, 0, 1.45);
    M.stand('b', 0.75, bx + (bx > 0 ? -1 : 1) * (bw / 2 + 0.3), 1, 0);
  }
  // The meeting table down the middle, the night's map laid on it.
  const tw = W >= 4.6 ? 1.2 : W >= 3.6 ? 1.0 : 0.8;
  let L = clamp(D - 3.4, 1.4, 3.6);
  const f0 = 1.55;
  while (L >= 1.2 && !F.fits(f0 + L / 2, 0, tw + 0.1, L)) L -= 0.2;
  if (L >= 1.2) {
    const fm = f0 + L / 2;
    F.reserve(fm, 0, tw, L, 0.76);
    F.box('darkwood', fm, 0, 0.72, tw, 0.05, L);
    for (const s of [-1, 1]) F.box('darkwood', fm + s * (L / 2 - 0.35), 0, 0, tw * 0.5, 0.72, 0.1);
    const mh = Math.min(L - 0.25, (tw - 0.12) * 1.33);
    F.poster(tableTex, fm, 0, 0.775, tw - 0.12, mh, -1, 0, true);
    M.exact('tableLook', fm, 0, -1, 0, 0.8);
    // Papers, a laptop and a mug at the far end.
    const end = at(F, f0 + L - 0.3, 0, 0);
    laptop(end, -0.05, tw / 2 - 0.3, 0.77, 'screen:mitra');
    files(end, 0.0, -tw / 2 + 0.3, 0.77, 3);
    // Chairs down both sides, a spot behind each pair for someone standing.
    const n = Math.max(1, Math.floor((L - 0.2) / 0.72));
    let seat = 0;
    for (let i = 0; i < n; i += 1) {
      const f = fm - ((n - 1) * 0.72) / 2 + i * 0.72;
      for (const s of [-1, 1]) {
        const x = s * (tw / 2 + 0.32);
        if (!F.free(f, x, 0.24)) continue;
        officeChair(at(F, f, x, s > 0 ? 3 : 1), 'black', true);
        seat += 1;
        M.exact(`seat${seat}`, f, x, 0, -s);
      }
    }
    M.stand('host', f0 - 0.55, 0, 1, 0);
    M.stand('player', f0 + L + 0.65, 0, -1, 0);
    M.standToward('a', fm, -(tw / 2 + 1.0), fm, 0);
    M.standToward('c', fm, tw / 2 + 1.0, fm, 0);
  } else {
    M.stand('host', 1.2, 0, 1, 0);
    M.stand('player', Math.min(D - 0.8, 3.2), 0, -1, 0);
  }
  // The campus map framed on a side wall, monitors and files on a side desk under the other.
  const L1 = F.wall('left');
  const mx = wallPicture(L1, 'map', 1.5, 1.1, 1.0);
  if (mx !== null) M.exact('mapLook', 0.05, mx, 1, 0, 1.55);
  const R = F.wall('right');
  const sd = R.D >= 2.2 ? at(R, 0.45, 0, 2) : null;
  if (sd && sd.put(0, 0, 0.7, 1.6, 0.76)) {
    desk(sd, 0.7, 1.6, 'wood', 'wood');
    monitor(sd, 0.18, -0.4, 0.76, 0.5);
    sd.poster('screen:mitra', 0.145, -0.4, 0.76 + 0.1 + 0.15, 0.47, 0.28);
    monitor(sd, 0.18, 0.3, 0.76, 0.5);
    sd.poster('map', 0.145, 0.3, 0.76 + 0.1 + 0.15, 0.47, 0.28);
    files(sd, -0.1, 0.72, 0.76, 4);
    const sp = F.from(R, 0.63, 0);
    M.exact('screenLook', sp.f, sp.x, 0, 0, 1.15);
  }
  wallPicture(F.wall('back'), 'poster:fest', 0.55, 0.78, 1.15, W / 3);
  for (const wl of ['back', 'right', 'left'] as const) {
    const G = F.wall(wl);
    if (G.run(0.9, 0.45, Math.min(1.9, F.H - 0.3), 1, (x) => -Math.abs(x), (o) => almirah(o, 0.9, Math.min(1.9, F.H - 0.3)))) break;
  }
  const cx = F.wall('back').spot(0.3, 2.0, 2.45, 0);
  if (cx !== null) clock(F.wall('back'), cx);
  inCorner(F, 0.5, false, (o) => plant(o, 1.1));
  inCorner(F, 0.45, true, (o) => dispenser(o));
  windowMark(room, F, M);
  fans(F, 3.6, 4);
  M.done();
};

// ==================================================================== investigation room

const investigation: Furnisher = (room, k) => {
  const F = frameOf(room, k);
  const M = new Marks(F);
  const { W, D } = F;
  // The evidence board, big, on the front wall.
  const ew = clamp(W * 0.55, 1.6, 2.4);
  const ex = wallPicture(F, 'evidence', ew, ew * 0.62, 0.85, 0);
  if (ex !== null) {
    M.exact('boardLook', 0.05, ex, 1, 0, 0.85 + ew * 0.31);
    M.stand('host', 0.65, ex + (ex >= 0 ? -1 : 1) * (ew / 2 + 0.25), 1, 0);
    M.stand('a', 1.0, ex + (ex >= 0 ? 1 : -1) * (ew / 2 - 0.2), -1, 0);
  } else M.stand('host', 0.8, 0, 1, 0);
  M.stand('player', Math.min(D - 0.9, 2.6), 0, -1, 0);
  // A whiteboard of MITRA's network on one side wall, the notes board on the other.
  const lw = F.wall('left');
  const wx = wallPicture(lw, 'whiteboard:mitra', 1.7, 0.85, 1.0, 0, 'metal');
  if (wx !== null) M.exact('wallLook', 0.05, wx, 1, 0, 1.4);
  wallPicture(F.wall('right'), 'notes', 1.2, 0.8, 1.05, 0);
  // Two workstations along the side walls (MITRA's console on one), toward the front.
  const sideF = clamp(D * 0.45, 1.6, D - 1.4);
  workstation(F, M, sideF, -W / 2 + 0.75, 3, 'seat1', 'screen:mitra');
  workstation(F, M, sideF, W / 2 - 0.75, 1, 'seat2', 'map');
  // A table of printouts in the middle of the back half.
  const tf = clamp(D * 0.68, 2.2, D - 1.0);
  const t = at(F, tf, W > 4.5 ? -0.6 : 0, 0);
  if (t.put(0, 0, 0.75, 1.3, 0.76)) {
    t.box('wood', 0, 0, 0.72, 0.75, 0.04, 1.3);
    for (const s of [-1, 1]) for (const r of [-1, 1]) t.box('metal', s * 0.33, r * 0.6, 0, 0.04, 0.72, 0.04);
    files(t, 0.05, -0.35, 0.76, 4);
    t.poster('paper:register', 0, 0.25, 0.763, 0.42, 0.28, true, true);
    M.exact('tableLook', ...t.pt(0, 0), -1, 0, 0.8);
  }
  // MITRA's rack in a back corner.
  if (room.sub === 'mitra') {
    for (const s of [1, -1]) {
      const rx = s * (W / 2 - 0.4);
      const rf = D - 0.55;
      if (!F.fits(rf, rx, 0.65, 0.95)) continue;
      const o = at(F, rf, rx, 0);
      serverRack(o, 0.62, 0.9, Math.min(2.0, F.H - 0.3));
      M.exact('rackLook', ...o.pt(0.46, 0), 1, 0, 1.2);
      M.standToward('rack', ...o.pt(1.05, 0), ...o.pt(0, 0));
      break;
    }
  }
  inCorner(F, 0.5, false, (o) => plant(o, 1.0));
  const cx = F.spot(0.3, 2.05, 2.45, W / 3);
  if (cx !== null) clock(F, cx);
  windowMark(room, F, M);
  fans(F, 3.6, 3);
  M.done();
};

// ==================================================================== computer laboratory

const techLab: Furnisher = (room, k) => {
  const F = frameOf(room, k);
  const M = new Marks(F);
  const { W, D } = F;
  const tex = room.sub === 'gnss' ? 'screen:gnss' : room.sub === 'scada' ? 'screen:scada' : 'screen:code';
  // The projected screen (it glows), a presenter beside it.
  const sw = clamp(W * 0.45, 1.6, 2.6);
  const sh = Math.min(sw * 0.62, F.H - 1.15);
  const sx = F.spot(sw + 0.1, 0.9, 0.95 + sh, 0);
  if (sx !== null && sh > 0.7) {
    F.box('black', 0.03, sx, 0.9, sw + 0.1, sh + 0.1, 0.03);
    F.poster(tex, 0.05, sx, 0.95 + sh / 2, sw, sh, 1, 0);
    F.mark(sx, sw + 0.1, 0.9, 1.0 + sh);
    M.exact('screenLook', 0.05, sx, 1, 0, 0.95 + sh / 2);
    M.stand('host', 0.7, sx + (sx >= 0 ? -1 : 1) * (sw / 2 + 0.3), 1, 0);
  } else M.stand('host', 0.8, 0, 1, 0);
  // Rows of desks with computers, the first row's screens showing the same picture: two columns with an aisle
  // down the middle in a wide room, one along a side wall (the aisle beside it) in a narrow one.
  const uw = 1.5;
  let seat = 0;
  const side = W / 2 - uw / 2 - 0.3;
  const cols = W >= 4.9 ? [-side, side] : W >= uw + 1.3 ? [-side] : [];
  for (let ri = 0; ri < 3; ri += 1) {
    const f = 1.9 + ri * 1.6;
    if (f + 0.75 > D - 1.0) break;
    for (const x of cols) {
      const o = at(F, f, x, 0);
      if (!o.put(0.35, 0, 0.7, uw, 0.76)) continue;
      o.box('cream', 0.35, 0, 0.72, 0.7, 0.03, uw);
      for (const e of [-1, 1]) o.box('metal', 0.35, e * (uw / 2 - 0.02), 0, 0.66, 0.72, 0.03);
      for (const b of [-0.37, 0.37]) {
        monitor(o, 0.55, b, 0.75, 0.48);
        if (ri === 0) o.poster(tex, 0.51, b, 0.75 + 0.1 + 0.144, 0.45, 0.27);
        keyboard(o, 0.2, b, 0.75);
        o.box('black', 0.4, b + 0.24, 0, 0.42, 0.4, 0.18);
        const c = o.sub(-0.3, b);
        officeChair(c, 'chair');
        if (ri === 0) {
          seat += 1;
          M.exact(`seat${seat}`, ...c.pt(0, 0), -1, 0);
        }
      }
      if (ri === 0) {
        // Things on the first row: a multimeter, a circuit board.
        if (!o.prop('retro_multimeter', 0.3, 0.0, 0.75)) o.box('yellow', 0.3, 0, 0.75, 0.15, 0.05, 0.1);
      }
    }
  }
  M.stand('player', Math.min(D - 0.9, 4.6), 0, -1, 0);
  M.stand('a', 1.4, 0, 1, 0);
  // Racks in a back corner, a diagram on the side wall.
  for (const s of [1, -1]) {
    const rx = s * (W / 2 - 0.4);
    const rf = D - 0.55;
    if (!F.fits(rf, rx, 0.65, 0.95)) continue;
    const o = at(F, rf, rx, 0);
    serverRack(o, 0.62, 0.9, Math.min(2.0, F.H - 0.3));
    M.exact('rackLook', ...o.pt(0.46, 0), 1, 0, 1.2);
    M.standToward('rack', ...o.pt(1.05, 0), ...o.pt(0, 0));
    break;
  }
  const wx = wallPicture(F.wall('left'), 'whiteboard:mitra', 1.6, 0.8, 1.05, 0, 'metal');
  if (wx !== null) M.exact('wallLook', 0.05, wx, 1, 0, 1.45);
  inCorner(F, 0.4, true, (o) => dispenser(o));
  windowMark(room, F, M);
  fans(F, 4, 4);
  M.done();
};

// ==================================================================== power house control room

const controlRoom: Furnisher = (room, k) => {
  const F = frameOf(room, k);
  const M = new Marks(F);
  const { W, D } = F;
  // The mimic diagram over a long desk of monitors on the front wall.
  const dl = clamp(W - 2.2, 1.8, 4.4);
  const mw = Math.min(dl, 2.6);
  const mx = wallPicture(F, 'screen:scada', mw, Math.min(1.0, F.H - 1.55), 1.35, 0, 'black');
  if (mx !== null) M.exact('screenLook', 0.05, mx, 1, 0, 1.8);
  const o = at(F, 0.42, 0, 0);
  if (o.put(0, 0, 0.75, dl, 0.76)) {
    o.box('metal', 0, 0, 0.72, 0.75, 0.04, dl);
    o.box('machineDark', 0.1, 0, 0, 0.55, 0.72, dl - 0.1);
    const n = Math.max(2, Math.floor(dl / 1.1));
    for (let i = 0; i < n; i += 1) {
      const b = -dl / 2 + (dl / n) * (i + 0.5);
      monitor(o, 0.12, b, 0.76, 0.5);
      o.poster('screen:scada', 0.08, b, 0.76 + 0.1 + 0.15, 0.47, 0.28);
      keyboard(o, -0.15, b, 0.76);
    }
    if (!o.prop('clipboard', -0.2, dl / 2 - 0.3, 0.76)) o.box('paper', -0.2, dl / 2 - 0.3, 0.76, 0.3, 0.02, 0.22);
    // Two chairs at the desk.
    for (const [i, b] of [[1, -dl / 4], [2, dl / 4]] as const) {
      const c = o.sub(-0.72, b, 0);
      if (!c.free(0, 0, 0.24)) continue;
      officeChair(c, 'black');
      M.exact(`seat${i}`, ...c.pt(0, 0), -1, 0);
    }
    M.stand('host', 1.25, dl / 2 + 0.35 > W / 2 - 0.4 ? dl / 2 - 0.4 : dl / 2 + 0.35, 0, -1);
  }
  // Breaker cabinets along the side walls, an emergency lamp.
  for (const wl of ['left', 'right'] as const) {
    const G = F.wall(wl);
    G.run(0.8, 0.45, Math.min(2.0, F.H - 0.3), Math.max(1, Math.floor(G.W / 1.4)), (x) => Math.abs(x), (c) => {
      c.box('machine', 0, 0, 0, 0.45, Math.min(2.0, F.H - 0.3), 0.8);
      for (let i = 0; i < 4; i += 1) c.box(i % 2 ? 'red' : 'light', 0.23, -0.25 + i * 0.16, 1.5, 0.01, 0.04, 0.04);
    });
  }
  M.stand('player', Math.min(D - 0.55, 2.0), -0.8, -1, 0);
  M.stand('a', Math.min(D - 0.6, 1.9), 0.9, -1, 0);
  windowMark(room, F, M);
  M.done();
};

// ==================================================================== staff / common room

const staffRoom: Furnisher = (room, k) => {
  const F = frameOf(room, k);
  const M = new Marks(F);
  const { W, D } = F;
  // A desk at the front with the register open on it, a radio, a lamp: the duty desk.
  const o = at(F, 1.15, W > 5 ? -W / 4 : 0, 2);
  if (o.put(0.05, 0, 0.7, 1.3, 0.76)) {
    desk(o, 0.7, 1.3, 'wood', 'wood');
    o.poster('paper:register', -0.02, -0.2, 0.765, 0.46, 0.3, false, true);
    radio(o, 0.18, 0.4, 0.76);
    if (!o.prop('plastic_thermos', -0.1, 0.5, 0.76)) o.cyl('red', -0.1, 0.5, 0.76, 0.05, 0.26, { seg: 8 });
    const c = o.sub(-0.55, 0);
    chair(c, 'wood', 'darkwood');
    M.exact('hostSeat', ...c.pt(0, 0), ...dirOf(o, 1));
    M.stand('host', ...o.pt(-0.6, 0.85), ...dirOf(o, 1));
    M.exact('deskLook', ...o.pt(0, -0.2), 0, 0, 0.8);
    M.stand('player', ...o.pt(1.25, -0.2), ...dirOf(o, -1));
  }
  // A sofa set and a low table with tea, toward the back.
  const sf = clamp(D * 0.6, 1.6, D - 0.6);
  const s = at(F, sf, W > 5 ? W / 4 : 0, 0);
  if (s.put(0, 0, 0.55, 1.1, 0.45)) {
    s.box('darkwood', 0, 0, 0, 0.55, 0.4, 1.1);
    if (!s.prop('metal_jug', 0, -0.3, 0.4)) s.cyl('chrome', 0, -0.3, 0.4, 0.06, 0.2, { seg: 8 });
    for (const b of [0.05, 0.25]) s.cyl('white', 0.1, b, 0.4, 0.04, 0.09, { seg: 8 });
    M.exact('tableLook', ...s.pt(0, 0), 0, 0, 0.45);
    const so = s.sub(0.85, 0, 2);
    if (so.fits(0, 0, 0.85, 2.0)) {
      so.reserve(0, 0, 0.85, 2.0, 0.85);
      sofa(so, 2.0);
      M.exact('seat1', ...so.pt(0.1, -0.5), ...dirOf(so, 1));
      M.exact('seat2', ...so.pt(0.1, 0.5), ...dirOf(so, 1));
    }
    const c = s.sub(-0.8, 0);
    if (c.free(0, 0, 0.26)) {
      chair(c, 'cushion', 'darkwood');
      M.exact('seat3', ...c.pt(0, 0), ...dirOf(c, 1));
    }
  }
  // A TV on the wall, a notice board, a cupboard, a cot for the night duty.
  const R = F.wall('right');
  const tx = R.spot(1.1, 1.2, 1.9, 0);
  if (tx !== null) tv(R, tx, 1.25, 1.1);
  wallPicture(F.wall('left'), 'notes', 1.0, 0.7, 1.15, 0);
  const B = F.wall('back');
  B.run(0.9, 0.45, Math.min(1.9, F.H - 0.3), 1, (x) => -Math.abs(x), (a) => almirah(a, 0.9, Math.min(1.9, F.H - 0.3), 'metal'));
  M.stand('a', D * 0.45, 0, 0, 1);
  inCorner(F, 0.5, false, (p) => plant(p, 0.9));
  const cx = F.spot(0.3, 2.0, 2.45, W / 3);
  if (cx !== null) clock(F, cx);
  windowMark(room, F, M);
  fans(F, 3.6, 3);
  M.done();
};

// ==================================================================== private office

const privateOffice: Furnisher = (room, k) => {
  const F = frameOf(room, k);
  const M = new Marks(F);
  const { W, D } = F;
  const drawing = room.sub === 'civil' ? 'drawing:wall' : room.sub === 'mech' ? 'drawing:engine' : 'map';
  const sh = Math.min(2.0, F.H - 0.3);
  // Shelves behind the desk, a framed drawing between them.
  F.run(1.0, 0.4, sh, W >= 4.2 ? 2 : 1, (x) => -Math.abs(x), (o) => bookshelf(o, 1.0, 0.4, sh));
  wallPicture(F, drawing, 0.9, 0.65, 1.3, 0);
  // The desk, its chair behind, two visitors' chairs in front; the drawing laid on the desk.
  const df = clamp(D * 0.3, 1.25, 2.0);
  const dw = Math.min(1.7, W - 1.5);
  const o = at(F, df, 0, 2);
  if (dw >= 1.1 && o.put(0.1, 0, 0.85, dw, 0.8)) {
    o.box('darkwood', 0.1, 0, 0.74, 0.85, 0.05, dw);
    o.box('glass', 0.1, 0, 0.79, 0.81, 0.01, dw - 0.06);
    for (const s of [-1, 1]) o.box('darkwood', 0.1, s * (dw / 2 - 0.22), 0, 0.8, 0.74, 0.4);
    o.poster(drawing, 0.15, 0.1, 0.802, 0.6, 0.42, false, true);
    deskBits(o, 0.0, -dw / 2 + 0.25, 0.8);
    files(o, 0.2, dw / 2 - 0.25, 0.8, 3);
    const hc = o.sub(-0.55, 0);
    officeChair(hc, 'black', true);
    M.exact('hostSeat', ...hc.pt(0, 0), ...dirOf(o, 1));
    M.stand('host', ...o.pt(-0.45, dw / 2 + 0.45), ...dirOf(o, 1));
    M.exact('deskLook', ...o.pt(0.15, 0.1), 0, 0, 0.82);
    let v = 0;
    for (const s of [-1, 1]) {
      const c = o.sub(0.95, s * 0.45, 2);
      if (!c.free(0, 0, 0.22)) continue;
      chair(c, 'cushion', 'darkwood');
      v += 1;
      M.exact(`seat${v}`, ...c.pt(0, 0), ...dirOf(c, 1));
    }
    M.stand('player', ...o.pt(1.55, 0), ...dirOf(o, -1));
    M.stand('a', ...o.pt(1.35, dw / 2 + 0.55), ...dirOf(o, -1));
  } else {
    M.stand('host', 1.1, 0, 1, 0);
    M.stand('player', Math.min(D - 0.8, 2.6), 0, -1, 0);
  }
  for (const wl of ['right', 'left'] as const) {
    const G = F.wall(wl);
    if (G.run(0.9, 0.45, sh, 1, (x) => x, (a) => almirah(a, 0.9, sh, 'darkwood'))) break;
  }
  inCorner(F, 0.5, true, (p) => plant(p, 1.1));
  const cx = F.wall('back').spot(0.3, 2.0, 2.45, 0);
  if (cx !== null) clock(F.wall('back'), cx);
  windowMark(room, F, M);
  fans(F, 4, 2);
  M.done();
};

// ==================================================================== rooms dressed round a staging bay

/** A bay kept clear inside a room's main door for a scene: its middle (f, x) and size, and the door's side of it. */
interface Bay { f: number; x: number; w: number; d: number; door: { f: number; x: number } | null; side: 1 | -1 }

/**
 * A room furnished by its usual furnisher (`base`), with a bay inside its main door kept out of that furnisher's way;
 * `dress` then furnishes the bay for the story (everything there is placed knowing it is clear, the doorway path
 * kept open).
 */
function withBay(base: Furnisher | undefined, bw0: number, bd0: number, dress: (F: Frame, M: Marks, bay: Bay, room: Room) => void): Furnisher {
  return (room, k) => {
    const F = frameOf(room, k);
    const { W, D } = F;
    // The main door: the doorway on the back wall (the doors' side) nearest its middle.
    const backDoors = F.doors.filter((d) => d.f > D - 0.6);
    const door = (backDoors.length ? backDoors : F.doors).slice().sort((a, b) => Math.abs(a.x) - Math.abs(b.x))[0] ?? null;
    const w = Math.min(bw0, W - 0.8);
    const d = Math.min(bd0, D * 0.45);
    const bx = door ? clamp(door.x, -W / 2 + w / 2, W / 2 - w / 2) : 0;
    const bf = door && door.f < 0.6 ? d / 2 + 0.1 : D - d / 2 - 0.1;
    const inBay = (u: number, v: number, fw: number, fd: number) => {
      const p = F.local(u, v);
      const r = Math.max(fw, fd) / 2;
      return Math.abs(p.f - bf) < d / 2 + r && Math.abs(p.x - bx) < w / 2 + r;
    };
    const shielded: Room = {
      ...room,
      fits: (u, v, fw, fd) => !inBay(u, v, fw, fd) && room.fits(u, v, fw, fd),
      free: (u, v, r = 0.3) => !inBay(u, v, r * 2, r * 2) && room.free(u, v, r),
    };
    base?.(shielded, k);
    const M = new Marks(F);
    dress(F, M, { f: bf, x: bx, w, d, door, side: (door?.x ?? 0) >= bx ? -1 : 1 }, room);
    windowMark(room, F, M);
    M.done();
  };
}

/**
 * The workshop hall, furnished as work.ts furnishes it, with a staging bay inside its main door: a workbench with a
 * vice and tools on one side, a board with the engine drawing and the ring-road map on the other.
 */
const mechWorkshop: Furnisher = withBay(WORK.workshop, 7, 5, (F, M, bay) => {
  const { side } = bay;
  const wbx = bay.x + side * (bay.w / 2 - 0.5);
  const wb = at(F, bay.f - 0.3, wbx, side > 0 ? 1 : 3);
  // A workbench along the bay's side: its top, a vice, a toolbox and parts; tools hung on a board above it.
  wb.box('wood', 0.0, 0, 0.84, 0.75, 0.06, 2.2, true);
  for (const e of [-1, 1]) wb.box('metal', 0, e * 1.0, 0, 0.7, 0.84, 0.06);
  if (!wb.prop('bench_vice_01', -0.1, -0.7, 0.9)) wb.box('machineDark', -0.1, -0.7, 0.9, 0.2, 0.15, 0.3);
  wb.box('red', 0.05, 0.6, 0.9, 0.3, 0.2, 0.5);
  for (let i = 0; i < 5; i += 1) wb.cyl('machine', -0.15, -0.2 + i * 0.12, 0.92, 0.03, 0.03, { seg: 6, axis: 'a' });
  wb.box('plywood', 0.42, 0, 1.0, 0.03, 1.0, 2.0);
  for (let i = 0; i < 8; i += 1) wb.box(i % 2 ? 'machine' : 'red', 0.4, -0.85 + i * 0.24, 1.25 + (i % 3) * 0.18, 0.02, 0.22, 0.04);
  M.stand('host', ...wb.pt(-0.65, -0.2), ...dirOf(wb, 1));
  M.exact('benchLook', ...wb.pt(0, -0.2), 0, 0, 1.0);
  // A free-standing board on the other side: the pump drawing and the ring-road map.
  const bd = at(F, bay.f - 0.4, bay.x - side * (bay.w / 2 - 0.6), side > 0 ? 3 : 1);
  bd.box('metal', 0, -0.95, 0, 0.05, 1.9, 0.05, true);
  bd.box('metal', 0, 0.95, 0, 0.05, 1.9, 0.05, true);
  bd.box('plywood', 0.0, 0, 0.75, 0.03, 1.1, 1.95);
  bd.poster('drawing:engine', -0.02, -0.48, 1.3, 0.92, 0.65, true);
  bd.poster('map:ring', -0.02, 0.48, 1.3, 0.92, 0.69, true);
  M.exact('boardLook', ...bd.pt(-0.03, 0.48), ...dirOf(bd, -1), 1.3);
  M.stand('b', ...bd.pt(-0.75, -0.6), ...dirOf(bd, -1));
  const tc = at(F, bay.f + 0.9, wbx - side * 0.2, side > 0 ? 1 : 3);
  if (!tc.prop('tool_cart', 0, 0, 0)) tc.box('red', 0, 0, 0, 0.5, 0.9, 0.8);
  M.stand('player', bay.f + 0.2, bay.x, -1, 0);
  M.stand('a', bay.f - 1.1, bay.x + side * 1.2, 0, -side);
});

/** The cafeteria (study.ts canteen) with Krishna Dai's table inside its door: chiya, two glasses, two chairs. */
const cafeSet: Furnisher = withBay(STUDY.canteen, 4.6, 3.6, (F, M, bay) => {
  const { side } = bay;
  const t = at(F, bay.f - 0.2, bay.x + side * 1.1, 0);
  t.box('darkwood', 0, 0, 0.72, 0.8, 0.04, 0.8, true);
  t.box('metal', 0, 0, 0, 0.08, 0.72, 0.08);
  t.box('metal', 0, 0, 0, 0.5, 0.03, 0.5);
  if (!t.prop('plastic_thermos', 0.1, 0.2, 0.76)) t.cyl('red', 0.1, 0.2, 0.76, 0.05, 0.26, { seg: 8 });
  for (const b of [-0.18, 0.0]) t.cyl('glass', -0.15, b, 0.76, 0.035, 0.09, { seg: 8 });
  t.cyl('light', 0.25, -0.25, 0.76, 0.03, 0.1, { seg: 8 });
  M.exact('tableLook', ...t.pt(0, 0), 0, 0, 0.8);
  for (const [i, b] of [[1, -0.75], [2, 0.75]] as const) {
    const c = t.sub(0, b, b < 0 ? 1 : 3);
    chair(c, 'wood', 'metal');
    M.exact(`seat${i}`, ...c.pt(0, 0), ...dirOf(c, 1));
  }
  M.stand('host', ...t.pt(0.75, 0.2), ...dirOf(t, -1));
  M.stand('player', bay.f + 0.4, bay.x - side * 0.2, -1, 0);
  M.stand('a', bay.f - 1.1, bay.x - side * 0.6, 0, side);
});

/** The library hall (study.ts library) with the issue desk inside its door: a lantern, the register, borrowing slips. */
const libraryDesk: Furnisher = withBay(STUDY.library, 4.6, 3.4, (F, M, bay) => {
  const { side } = bay;
  const dk = at(F, bay.f - 0.3, bay.x + side * 1.15, side > 0 ? 3 : 1);
  // The counter: the librarian behind it (+a side), the reader in front (-a).
  dk.box('darkwood', 0, 0, 0, 0.6, 0.95, 1.7, true);
  dk.box('wood', -0.05, 0, 0.95, 0.75, 0.04, 1.8);
  dk.poster('paper:register', -0.1, -0.35, 0.995, 0.42, 0.28, true, true);
  for (let i = 0; i < 3; i += 1) dk.box('paper', -0.15, 0.25 + i * 0.16, 0.99, 0.14, 0.005, 0.1);
  dk.cyl('metal', 0.1, 0.65, 0.99, 0.07, 0.03, { seg: 8 });
  dk.cyl('light', 0.1, 0.65, 1.02, 0.05, 0.16, { seg: 8 });
  M.exact('deskLook', ...dk.pt(-0.1, 0), 0, 0, 1.0);
  const st = dk.sub(0.65, 0.2, 2);
  stool(st, 'wood', 0.62);
  M.stand('host', ...dk.pt(0.7, -0.35), ...dirOf(dk, -1));
  M.stand('player', ...dk.pt(-1.05, -0.1), ...dirOf(dk, 1));
  M.stand('a', bay.f + 0.3, bay.x - side * 0.8, -1, 0);
});

/** The Exam Section (study.ts counter) with the exam console inside its door: a desk, the console, files. */
const examSet: Furnisher = withBay(STUDY.counter, 4.2, 3.0, (F, M, bay) => {
  const { side } = bay;
  const o = at(F, bay.f - 0.4, bay.x + side * 1.0, 0);
  desk(o, 0.7, 1.4, 'wood', 'wood');
  o.reserve(0, 0, 0.7, 1.4, 0.76);
  monitor(o, 0.2, -0.2, 0.76, 0.55);
  o.poster('screen:mitra', 0.165, -0.2, 0.76 + 0.1 + 0.165, 0.52, 0.31);
  keyboard(o, -0.1, -0.2, 0.76);
  files(o, 0.05, 0.45, 0.76, 3);
  M.exact('consoleLook', ...o.pt(0.17, -0.2), 0, 0, 1.0);
  M.stand('console', ...o.pt(-0.75, -0.2), ...dirOf(o, 1));
  M.stand('host', bay.f + 0.2, bay.x - side * 0.6, -1, 0);
  M.stand('player', bay.f + 0.5, bay.x + side * 0.2, -1, 0);
  M.stand('a', bay.f - 1.0, bay.x - side * 1.2, 0, side);
});

/** The Store hall (work.ts store) with a pile of sandbags inside its door, low enough to sit on. */
const storeBay: Furnisher = withBay(WORK.store, 4.6, 3.6, (F, M, bay) => {
  const { side } = bay;
  const p = at(F, bay.f - 0.3, bay.x + side * 1.2, side > 0 ? 3 : 1);
  // Real sacks (propModels.ts `sandbag`, 0.46 × 0.18 × 0.70 m): two rows of two on the floor, ends butted, the front
  // one with a bag square under Jay's seat (seat1), and two on top at the back. The invisible box keeps it solid.
  // Cream boxes if the model is not loaded.
  const bags = p.prop('sandbag', -0.25, 0, 0, 1);
  if (bags) {
    p.prop('sandbag', -0.25, -0.72, 0, 1);
    p.prop('sandbag', 0.25, -0.36, 0, 1);
    p.prop('sandbag', 0.25, 0.36, 0, 1);
    p.prop('sandbag', 0.25, 0.02, 0.17, 1);
    p.prop('sandbag', 0.25, -0.62, 0.17, 1);
    p.box('none', 0.25, 0, 0, 0.48, 0.22, 0.52, true);
  } else {
    for (let row = 0; row < 2; row += 1) for (let i = 0; i < 3; i += 1) p.box('cream', 0.25 - row * 0.5, -0.55 + i * 0.55, row * 0.0, 0.48, 0.22, 0.52, row === 0 && i === 1);
    for (let i = 0; i < 2; i += 1) p.box('cream', 0.25, -0.28 + i * 0.55, 0.22, 0.48, 0.22, 0.52);
  }
  if (!p.prop('cement_bag', -0.4, 0.7, 0)) p.box('paper', -0.4, 0.7, 0, 0.4, 0.15, 0.6);
  M.exact('seat1', ...p.pt(-0.25, 0.0), ...dirOf(p, -1));
  M.stand('player', ...p.pt(-1.5, 0.1), ...dirOf(p, 1));
  M.stand('host', ...p.pt(-0.9, -0.9), ...dirOf(p, 1));
  M.stand('a', bay.f + 0.4, bay.x - side * 0.5, -1, 0);
});

/** The Auditorium (study.ts auditorium), with spots on its stage and before it. */
const auditoriumSet: Furnisher = (room, k) => {
  STUDY.auditorium?.(room, k);
  const F = frameOf(room, k);
  const M = new Marks(F);
  const { D } = F;
  // The stage, as study.ts builds it: its depth (sd).
  const sd = D >= 10 ? clamp(D * 0.22, 3, 6) : clamp(D * 0.28, 1.6, 3);
  M.exact('host', sd * 0.5, -0.9, 1, 0);
  M.exact('player', sd * 0.5, 0.9, 1, 0);
  M.exact('stageLook', sd * 0.5, 0, 1, 0, 1.8);
  for (const [n, x] of [['a', -2.4], ['b', -0.8], ['c', 0.8], ['d', 2.4]] as const) M.stand(n, sd + 0.7, x, -1, 0);
  M.done();
};

// ==================================================================== helpers

/** The facing of `o` turned to +a (sign 1) or -a (sign -1), as (df, dx) in its frame. */
function dirOf(o: Obj, sign: 1 | -1): [number, number] {
  const [f0, x0] = o.pt(0, 0);
  const [f1, x1] = o.pt(sign, 0);
  return [f1 - f0, x1 - x0];
}

/** By the room's first window, facing out through it (when the room has one). */
function windowMark(room: Room, F: Frame, M: Marks): void {
  const w = room.windows[0];
  if (!w) return;
  const along = w.side === 'u0' || w.side === 'u1';
  const mid = (w.a + w.b) / 2;
  const [u, v] = along ? [room[w.side], mid] : [mid, room[w.side]];
  const p = F.local(u, v);
  // 0.7 m in from the wall, facing it.
  const nf = p.f < F.D / 2 && Math.abs(p.f) < 0.3 ? 1 : p.f > F.D - 0.3 ? -1 : 0;
  const nx = nf ? 0 : p.x > 0 ? -1 : 1;
  M.stand('window', p.f + nf * 0.7, p.x + nx * 0.7, -nf, -nx);
}

export const FURNISH: Record<string, Furnisher> = {
  planning, investigation, techLab, controlRoom, staffRoom, privateOffice, mechWorkshop, cafeSet, libraryDesk, examSet, storeBay, auditoriumSet,
};
