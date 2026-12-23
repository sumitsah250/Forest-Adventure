// Buildings with an exterior of their own, modelled from photographs: world.ts builds their walls (and, for a
// walk-in building, interior.ts their windows and inside) as for any block, then hands them here for the rest.
// Looked up by `ref` (a surveyed replacement, buildingOverrides.ts), by the mapped name, or (an unnamed footprint)
// by where it stands.
//
//   ownRoof: world.ts leaves out its roof, parapet and surveyed wings (roofAndWings): build() makes them
//   solid:   not walk-in (no inside, no door): plain walls, as for a building mapped without one
//   wall:    wall paint (sRGB hex) in place of the mapped colour (vertex colour: it tints the wall texture)
//   bay, plinth: a walk-in building's window bays and the height of its ground floor (see below)
//   walls:   a walk-in building's outside wall faces go to builders of its own (its own materials, e.g. another
//            window texture); the inside faces stay shared. The window openings keep interior.ts's rectangle
//            (WIN_U0..WIN_V1 of each bay and storey): the glass and reveals are cut to it. Called while
//            world.ts builds that building, before build(): turn the builders into meshes in build().
//   build:   everything else, once the walls stand
//   entrance: set by build() when it built the steps to the main door itself
//   ownSign: build() puts up the building's own name board at its main door: world.ts adds none there

import type * as THREE from 'three';
import type { PhysicsWorld } from '../physics/physics.ts';
import type { SurfaceSlug } from '../render/textureLibrary.ts';
import type { WorldLayer } from '../render/worldTex.ts';
import type { BuildingData, Pt, orientedRect } from './geo.ts';
import type { CampusGround } from './ground.ts';
import type { EnterableBuild, ShellBuilders } from './interior.ts';
import { ADMIN_EAST, ADMIN_WEST } from './adminBuilding.ts';
import { CIVIL_EXTERIOR } from './civilBuilding.ts';
import { EAST_COURT } from './eastCourt.ts';
import { BLUE_HOUSE, GREY_BLOCK, GUARD_ROOM, RED_HOUSE } from './gateArea.ts';
import { GIRLS_HOSTEL } from './girlsHostel.ts';
import { HOSTEL_GUARD_ROOM, HOSTEL_HALL } from './hostelBuilding.ts';
import { LIBRARY_EXTERIOR } from './libraryBuilding.ts';
import { QUARTERS, isQuarter } from './quartersBuilding.ts';
import { RIC_EXTERIOR, RIC_SHED } from './ric.ts';
import { STAND_PAVILION } from './stadiumPavilion.ts';
import { APPLIED_SCIENCE_EXTERIOR, C_BLOCK_EXTERIOR, CIVIL_LAB_EXTERIOR, GEOMATICS_EXTERIOR, MULTIMEDIA_EXTERIOR, PATH_BLOCK_EXTERIOR, TOILET_BLOCK_EXTERIOR } from './stoneBlocks.ts';
import { WORKSHOP_SHEDS } from './workshopSheds.ts';

/** A wall layer other than the campus blocks' painted plaster (wallMaterial). */
export interface WallBase {
  /** The texture set (default plastered_wall_03) and its size (m a repeat; default its TILE_M). */
  surface?: SurfaceSlug;
  scale?: number;
  /** 'detail' keeps the vertex colour (paint) and adds the set's grain; 'replace' shows the set as it is. */
  mode?: WorldLayer['mode'];
  albedo?: number;
  relief?: number;
  /** Weathered patches (default worn_cracked_plaster; null for none). */
  weather?: SurfaceSlug | null;
  /** Patch size (m) of the second, turned read that hides the repeat on Medium and up (default 7); 0 for none (coursed brick or stone). */
  antiTile?: number;
  /** The bay texture (window, frame, floor band) in place of the shared one: openings where the shared one has them. */
  map?: THREE.Texture;
}

export interface ExteriorCtx {
  b: BuildingData;
  /** The outline as built: counter-clockwise (positive area), x and z. */
  pts: Pt[];
  ground: CampusGround;
  physics: PhysicsWorld;
  /** The campus group: add meshes here. */
  group: THREE.Group;
  /** The ground floor's level and the wall tops (world y). */
  floor: number;
  top: number;
  storeys: number;
  storeyH: number;
  /** Window bay width along the walls (m). */
  bay: number;
  wall: THREE.Color;
  rect: ReturnType<typeof orientedRect>;
  /** A walk-in building as interior.ts built it: its doors and the openings in its walls. */
  built?: EnterableBuild;
  /**
   * A wall material like the shared block walls (mats.facade or, `see`, mats.see with its open panes): the bay
   * texture, lit windows at night, weathering and the plaster layer, or another layer (`base`).
   */
  wallMaterial(see: boolean, base?: WallBase): THREE.MeshStandardMaterial;
}

export interface CustomExterior {
  ownRoof?: boolean;
  solid?: boolean;
  wall?: string;
  /** Window bay width along the walls (m; walk-in blocks default to 3.3). */
  bay?: number;
  /** A walk-in building's ground floor over its platform (m; default 0.45): a raised plinth needs more steps. */
  plinth?: number;
  walls?(B: ShellBuilders): ShellBuilders;
  build(ctx: ExteriorCtx): void;
  /**
   * Set by build() when it builds the way up to the main door itself (porch, steps): world.ts then adds only the
   * door's signboard there (the mapped stairways at it are not drawn again), and people wait at `wait`.
   */
  entrance?: { doorX: number; doorZ: number; wait: Pt };
  /** build() puts up the building's own name board by its main door (the library's): world.ts adds none there. */
  ownSign?: boolean;
}

const EXTERIORS: Record<string, CustomExterior> = {
  'Research and Innovation Centre (RIC)': RIC_EXTERIOR,
  // The Administration building's halves (stone, gables, bands, the drum's cap, the board before the gap).
  'admin-west': ADMIN_WEST,
  'admin-east': ADMIN_EAST,
  // B block: yellow pilasters, stone panels, slate canopies at every floor, the stair to its first-floor door.
  'Department of Civil Engineering': CIVIL_EXTERIOR,
  // Round the main gate (gateArea.ts): the guard room, and the houses known by where they stand (buildingOverrides.ts BUILDINGS_AT).
  'Guard Room': GUARD_ROOM,
  'gate-grey-block': GREY_BLOCK,
  'gate-red-house': RED_HOUSE,
  'gate-blue-house': BLUE_HOUSE,
  // The library: buff stone, white window bands, slate plinth, concrete fascia, the slate canopy at its gate.
  'WRC Library': LIBRARY_EXTERIOR,
  // Stone and yellow, piers, the porch with its name on the fascia (stoneBlocks.ts).
  'Department of Geomatics Engineering': GEOMATICS_EXTERIOR,
  // Squared grey stone, square piers, the clerestory, the C BLOCK canopy (stoneBlocks.ts).
  'C Block': C_BLOCK_EXTERIOR,
  // The Applied Science blocks and the two small blocks east of them (buildingOverrides.ts BUILDINGS_AT; stoneBlocks.ts).
  'applied-science': APPLIED_SCIENCE_EXTERIOR,
  'path-block': PATH_BLOCK_EXTERIOR,
  'toilet-block': TOILET_BLOCK_EXTERIOR,
  // Electronics and Computer Engineering, its east block the Multimedia Hall and Internet Zone (stoneBlocks.ts).
  'Department of Electronics and Computer Engineering': MULTIMEDIA_EXTERIOR,
  // The Civil Lab: rubble stone, the yellow band with its name, the tall red gable (stoneBlocks.ts).
  'Civil Lab': CIVIL_LAB_EXTERIOR,
  // The boys' hostel gate (hostelBuilding.ts): the yellow hut, and with it the stone compound walls and the gate.
  'Hostel Guard Room': HOSTEL_GUARD_ROOM,
  // The pavilion on the WRC Parapet's terraces, the stadium board and the section markers (stadiumPavilion.ts).
  'stand-pavilion': STAND_PAVILION,
  // The workshops and the Mechanical department: north-light sheds of stone under rust-red sheets (workshopSheds.ts).
  ...WORKSHOP_SHEDS,
  // Ochre plaster, piers of red brick, grilled windows, the banded stair tower (girlsHostel.ts).
  'Girls Hostel': GIRLS_HOSTEL,
};

/** Unnamed footprints, by the middle of their outline (within 1.5 m). */
const PLACED: { at: Pt; ext: CustomExterior }[] = [
  // The RIC's shutter shed, in front of its south-west wing.
  { at: [41.7, -69.75], ext: RIC_SHED },
  // The boys' hostels' common block (its common room and dining hall), at the end of the road through the hostel gate.
  { at: [-46.0, 166.0], ext: HOSTEL_HALL },
  // The cafeteria and auditorium complex round its stone-paved court (eastCourt.ts).
  { at: [150.6, 68.8], ext: EAST_COURT },
];

/** Unnamed footprints of a whole estate built to one design, by a test of where they stand (and their size). */
const AREAS: { test: (b: BuildingData, cx: number, cz: number) => boolean; ext: CustomExterior }[] = [
  // The WRC Quarters: the staff houses south of the campus wall (quartersBuilding.ts).
  { test: isQuarter, ext: QUARTERS },
];

export function exteriorFor(b: BuildingData): CustomExterior | undefined {
  const named = (b.ref ? EXTERIORS[b.ref] : undefined) ?? (b.name ? EXTERIORS[b.name] : undefined);
  if (named || b.name || b.ref) return named;
  const cx = b.pts.reduce((s, p) => s + p[0], 0) / b.pts.length;
  const cz = b.pts.reduce((s, p) => s + p[1], 0) / b.pts.length;
  return PLACED.find((p) => Math.hypot(p.at[0] - cx, p.at[1] - cz) < 1.5)?.ext ?? AREAS.find((a) => a.test(b, cx, cz))?.ext;
}
