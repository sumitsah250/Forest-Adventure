// Builds the 3D campus from the OpenStreetMap plan: painted ground over the real slope,
// extruded buildings with windows, roofs, doors and department signboards, trees from the
// forest generator, street furniture, sports equipment, walls, the main gate, and the
// Annapurna range on the northern horizon.

import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { SHADOW_ONLY_LAYER } from '../character/playerModel.ts';
import { GeoBuilder } from '../render/geoBuilder.ts';
import { SURFACE_SLUGS, TILE_M, hiResSurfaces, loadSurface, surfaceMaterial, type SurfaceSlug } from '../render/textureLibrary.ts';
import { bikeModel } from './bikeModel.ts';
import { PROP_FRONT, PropField, hasProp, loadProps, placeAt, setPropGlow, type PropId } from './propModels.ts';
import { loadDrones } from './droneModels.ts';
import { surfaceOf, worldTex, type Surface, type WorldLayer, type WorldTexOptions } from '../render/worldTex.ts';
import { GROUP, type PhysicsWorld } from '../physics/physics.ts';
import type { GraphicsPreset } from '../core/settings.ts';
import { loadCampusTrees, type TreeModel } from './treeModels.ts';
import { mulberry32, range, hash2 } from '../world/rng.ts';
import { signTexture } from '../world/build.ts';
import {
  DATA, GATE, GATE_ROAD, GATE_SITE, WORLD_HALF, badmintonCourts, findArea, buildingAt, buildingContaining, centroid, clearOfBuildings, glowSeed, orientedRect, pointInPoly, polyArea, segDist,
  type BuildingData, type LineData, type Pt,
} from './geo.ts';
import { CLS, type CampusGround } from './ground.ts';
import { OLD_ASPHALT_TINT, nearFountainIsland, approaches, classGrid, isPavement, paintEarth, paintGrass, paintLeaves, paintPlan, paintSurfaces } from './paint.ts';
import { loadScanGround, scanGround } from './scanGround.ts';
import { roadDecals } from './roadSurface.ts';
import { LEVELS, MONUMENT, RING, SEAT_DEPTH, arcSolid, gardenFonts, inGarden, monumentGeometry, paintTccAtlas, plaqueGeometry, tccGarden } from './garden.ts';
import { InteriorStreamer, buildShell, planEnterable, type EnterableBuild, type RoofInfo } from './interior.ts';
import { Batch, glowAs, palette, setInteriorPower, texturePalette } from './interiors/kit.ts';
import { wallPaint } from './interiors/wallPaint.ts';
import { programFor, type Use } from './interiors/program.ts';
import { BRIDGES } from './buildingOverrides.ts';
import { exteriorFor, type ExteriorCtx } from './customExteriors.ts';
import { isHostelWall } from './hostelBuilding.ts';
import { parkBarrier } from './stoneBlocks.ts';
import { CAMPUS_FLAG } from './adminBuilding.ts';
import { mainGate } from './gateArea.ts';
import { campusBin, curvedLamp, gateRoadBoards, ioeFountain, lawnKerb, paintedTrunk, slatBench, type BoardSpot } from './streetFurniture.ts';
import { footbridge, type BridgeEnd } from './bridges.ts';
import type { GateSpot } from './props.ts';
import { BY_GUARD_ROOM } from './story/routes.ts';

/** Where a campus guard stands on duty (people.ts puts the Mamas there). */
export interface GuardPost {
  id: 'gate' | 'hostel';
  name: string;
  role: string;
  x: number;
  z: number;
  facing: number;
}
/** The guards' posts, found while the world is built (buildCampus runs before people.ts populates the campus). */
export const GUARD_POSTS: GuardPost[] = [];

/**
 * Where a workshop's mechanic may stand (people.ts puts one there): spots beside the main door, best first. The trees
 * are planted later, so people.ts takes the first spot clear of trunks and props.
 */
export interface WorkPost {
  building: string;
  spots: { x: number; z: number; facing: number }[];
}
/** The workshops' posts, found while the world is built (like GUARD_POSTS). */
export const WORK_POSTS: WorkPost[] = [];

export interface Entrance {
  /** Where a person stands in front of the door, facing out. */
  x: number;
  z: number;
  y: number;
  /** Yaw for a character facing outward (model +Z faces (sin f, 0, cos f)). */
  facing: number;
  /** Door centre on the wall. */
  doorX: number;
  doorZ: number;
  building: BuildingData;
  /** A room's own street door (the cafeteria's): its signboard text. */
  label?: string;
}

export interface CampusWorld {
  group: THREE.Group;
  /** Moves with the camera (mountains). */
  backdrop: THREE.Group;
  /** The mountains' distance haze follows these sky colours (pass the atmosphere's own, they change in place). */
  bindSky(horizon: THREE.Color, zenith: THREE.Color): void;
  /** Extra haze over the whole range (0..1) on top of the distance haze: the mountains after dark (see main.ts). */
  setBackdropHaze(extra: number): void;
  mapCanvas: HTMLCanvasElement;
  /** Every building as built: its floor and wall-top levels (world y). */
  footprints: { b: BuildingData; floor: number; top: number }[];
  entrances: Map<BuildingData, Entrance>;
  /** Rooms' own street doors besides their building's main door (the cafeteria's), each with its sign's text. */
  streetDoors: Entrance[];
  entranceFor(b: BuildingData, label?: string): Entrance;
  flag: THREE.Mesh | null;
  /** The main gate: where it stands and which way is into campus. */
  gate: GateSpot;
  update(t: number, camera: THREE.Camera): void;
  /**
   * Night lighting: `power` 0..1 is how much of campus has its power back (buildings light
   * up in a fixed order as it rises), `night` 0..1 how dark it is (windows glow with it). `evening` 0..1: the
   * evening, when every room has its lights on (until 10 PM; after it, some rooms go dark and the rest dim).
   */
  setLights(power: number, night: number, evening?: number): void;
  /** Rain on the ground, 0..1: glossier and darker. */
  /** How wet everything is (0..1, slow to dry) and how hard it is raining now (0..1: rings on the puddles). */
  setWet(f: number, rain?: number): void;
  /** Walk-in building interiors (contents built near the camera). */
  interiors: InteriorStreamer;
  /** (x, z) moved sideways out of any walk-in doorway's approach lane (unchanged when clear). */
  awayFromDoors(x: number, z: number): [number, number];
  /** Somewhere to stand near (x, z): out of the walk-in doorways and outside every building. */
  standClear(x: number, z: number): [number, number];
  /**
   * Where a free-standing board w wide and up to 3.5 m tall (its face toward `facing`) can stand near (x, z): there
   * when it is clear, else the nearest clear spot along its own line within `reach` m, or null. Clear: outside the
   * buildings and the doorways' ways in, nothing built in its volume (steps, walls, posts, trunks) and no tree's
   * crown over it.
   */
  boardSpot(x: number, z: number, facing: number, w: number, reach?: number): [number, number] | null;
}

/** Shared by every building material: one uniform write per frame, no recompiles. */
const LIGHTS = { uPower: { value: 0 }, uNight: { value: 0 }, uLitTime: { value: 0 }, uAllOn: { value: 1 } };
/** Rain on the campus (setWet): how wet everything is (0..1, slow) and how hard it is raining now (0..1). */
const RAIN = { uWet: { value: 0 }, uRain: { value: 0 } };

/**
 * Rain rings on standing water: drops land in a jittered grid (about 40 cm apart, three offset layers), each
 * ring spreading out and fading over about a second. Returns the slope of the water's surface (x, z).
 */
const RIPPLE_GLSL = /* glsl */ `
vec2 pdRipple( vec2 p, float t ) {
  vec2 acc = vec2( 0.0 );
  for ( int k = 0; k < 3; k ++ ) {
    vec2 q = p * 2.6 + vec2( float( k ) * 0.37, float( k ) * 0.71 );
    vec2 cell = floor( q );
    vec2 f = fract( q ) - 0.5 - ( vec2( wtHash( cell + 3.1 ), wtHash( cell + 5.7 ) ) - 0.5 ) * 0.5;
    float ph = fract( t * 0.85 + wtHash( cell + float( k ) * 17.0 ) );
    float r = length( f );
    float ring = ph * 0.55;
    float w = ( 1.0 - ph ) * exp( - pow( ( r - ring ) * 16.0, 2.0 ) );
    acc += ( f / max( r, 1e-3 ) ) * w * sin( ( r - ring ) * 50.0 );
  }
  return acc * 0.35;
}
`;

/**
 * The asphalt after its texture (worldTex post, before the rain below). Its tone wanders over tens of metres
 * (resurfaced stretches, sun-bleached and darker ones) so no two stretches look alike, and the far road, past the
 * texture's fade, isn't one flat grey. Toward the edges (the asphalt mask read from a blurred mip level, about
 * 1.3 m) it collects grime and silt washed into the gutter: browner, duller. And there are damp or worn-smooth
 * patches, darker and glossier. ROAD_EDGE_LOD is the mask's mip level for that blur (set per mask size).
 */
const ROAD_GLSL = /* glsl */ `
  float rdA = smoothstep( 0.3, 0.7, wtM.r );
  if ( rdA > 0.01 ) {
    vec2 rp = vWtPos.xz;
    float big = wtNoise( rp * 0.021 + 3.7 ) * 0.65 + wtNoise( rp * 0.083 + 8.1 ) * 0.35;
    diffuseColor.rgb *= mix( vec3( 1.0 ), mix( vec3( 0.84, 0.845, 0.86 ), vec3( 1.12, 1.1, 1.06 ), big ), rdA );
    float rdIn = textureLod( wtMaskTex, vMapUv, ROAD_EDGE_LOD ).r;
    float grime = ( 1.0 - smoothstep( 0.5, 0.95, rdIn ) ) * rdA * ( 0.55 + 0.45 * wtNoise( rp * 0.8 + 4.0 ) );
    diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.86, 0.8, 0.7 ), grime );
    roughnessFactor = mix( roughnessFactor, 1.0, grime * 0.6 );
    float dp = smoothstep( 0.6, 0.76, wtNoise( rp * 0.12 + 27.0 ) * 0.75 + wtNoise( rp * 0.55 + 5.0 ) * 0.25 ) * rdA * ( 1.0 - grime );
    diffuseColor.rgb *= 1.0 - 0.2 * dp;
    roughnessFactor *= 1.0 - 0.38 * dp;
    // The old campus asphalt (green in the earth mask): blotched over a few metres, paler where the binder has worn
    // off its stones, darker where it was patched with new, as filmed.
    float rdOld = smoothstep( 0.3, 0.7, wtM2.g ) * rdA;
    if ( rdOld > 0.01 ) {
      float on = wtNoise( rp * 0.31 + 61.0 ) * 0.62 + wtNoise( rp * 1.4 + 7.0 ) * 0.38;
      float rav = smoothstep( 0.56, 0.72, on ) * rdOld;
      float pat = ( 1.0 - smoothstep( 0.27, 0.36, on ) ) * rdOld;
      diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 1.13, 1.11, 1.07 ), rav );
      diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.62, 0.63, 0.66 ), pat );
      roughnessFactor = mix( roughnessFactor, min( 1.0, roughnessFactor * 1.12 ), rav );
      roughnessFactor *= 1.0 - 0.18 * pat;
    }
  }
`;

/**
 * The ground after the rain, and its oil: run after the ground's layers (worldTex post). Oil and tyre grime
 * darken the asphalt in blotches, a little glossier. With rain, the hard ground (asphalt, paving, courts,
 * packed earth, gravel) goes dark and damp and puddles gather in its low spots, growing as it gets wetter:
 * near-mirror standing water (it reflects the sky, street lamps and lit windows), flat, ringed by drops while
 * it rains. The lawns and leaf litter soak it up.
 */
const GROUND_POST = /* glsl */ `
  vec2 pp = vWtPos.xz;
  float oilA = smoothstep( 0.3, 0.7, wtM.r );
  if ( oilA > 0.01 ) {
    float o1 = wtNoise( pp * 0.55 + 41.0 ) * 0.7 + wtNoise( pp * 2.3 + 9.0 ) * 0.3;
    float oil = smoothstep( 0.64, 0.8, o1 ) * oilA;
    diffuseColor.rgb *= 1.0 - 0.36 * oil;
    roughnessFactor *= 1.0 - 0.35 * oil;
  }
  if ( uWet > 0.02 ) {
    float paved = max( max( smoothstep( 0.3, 0.7, wtM.r ), smoothstep( 0.3, 0.7, wtM.g ) ), smoothstep( 0.3, 0.7, wtM.b ) );
    float soil = max( smoothstep( 0.25, 0.7, wtM2.r ), smoothstep( 0.3, 0.7, wtM2.g ) );
    float hard = max( paved, soil );
    // On earth and gravel the water is muddy: browner, and not quite a mirror.
    float muddy = soil * ( 1.0 - paved );
    float pn = wtNoise( pp * 0.29 + 13.0 ) * 0.64 + wtNoise( pp * 1.1 + 2.0 ) * 0.32 + wtNoise( pp * 4.3 ) * 0.04;
    float lvl = 0.75 - 0.13 * uWet;
    float pd = smoothstep( lvl, lvl + 0.04, pn ) * hard * smoothstep( 0.2, 0.6, uWet );
    float damp = smoothstep( lvl - 0.09, lvl, pn ) * hard * uWet;
    // Under standing water the ground is dark (what shows is the water's reflection), its rim damp.
    // (Clear water hides nearly all of it; muddy water keeps a brown body of its own.)
    diffuseColor.rgb *= 1.0 - 0.2 * damp - ( 0.8 - 0.35 * muddy ) * pd;
    diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.85, 0.74, 0.6 ), pd * muddy );
    roughnessFactor = mix( roughnessFactor, roughnessFactor * 0.55, damp );
    roughnessFactor = mix( roughnessFactor, mix( 0.04, 0.12, muddy ), pd );
    // The sky this reflects has no buildings or trees in it, so at a low angle a puddle mirrored all of it
    // and read as a white patch: in its place much of a real puddle's low sky is buildings and trees. The
    // glancing reflection is held to under half (straight down it is unchanged).
    pdF90 = mix( 1.0, 0.42, pd );
    if ( pd > 0.01 ) {
      vec2 rip = uRain > 0.01 ? pdRipple( pp, uLitTime ) * uRain : vec2( 0.0 );
      vec3 still = normalize( ( viewMatrix * vec4( rip.x, 1.0, rip.y, 0.0 ) ).xyz );
      normal = normalize( mix( normal, still, pd ) );
    }
  }
`;
/** Town houses outside the campus wall never lost power. */
const TOWN_POWER = { value: 1 };

/**
 * Lit windows, folded into the facade material: the window rectangle of the tiling texture
 * (in texture space, so no extra texture) glows when the building has power, room by room
 * (some dark, some warm bulbs, some cool tube lights). Unpowered blocks flicker with red
 * emergency lights here and there. `rect` is the window in UV (u0, v0, u1, v1).
 */
function windowGlow(mat: THREE.MeshStandardMaterial, rect: [number, number, number, number], power: { value: number }): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uPower = power;
    shader.uniforms.uNight = LIGHTS.uNight;
    shader.uniforms.uLitTime = LIGHTS.uLitTime;
    shader.uniforms.uAllOn = LIGHTS.uAllOn;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float aWind;\nvarying float vGlowSeed;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvGlowSeed = aWind;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform float uPower;\nuniform float uNight;\nuniform float uLitTime;\nuniform float uAllOn;\nvarying float vGlowSeed;')
      .replace('#include <emissivemap_fragment>', /* glsl */ `#include <emissivemap_fragment>
      if ( vGlowSeed > 0.0 && uNight > 0.01 ) {
        vec2 cell = floor( vMapUv );
        vec2 f = fract( vMapUv );
        float win = step( ${rect[0].toFixed(3)}, f.x ) * step( f.x, ${rect[2].toFixed(3)} ) * step( ${rect[1].toFixed(3)}, f.y ) * step( f.y, ${rect[3].toFixed(3)} );
        win *= step( 0.018, abs( f.x - 0.5 ) );
        float h = fract( sin( dot( cell + vGlowSeed * 17.0, vec2( 12.9898, 78.233 ) ) ) * 43758.5453 );
        float powered = step( vGlowSeed, uPower );
        // Every room lit in the evening; later, some of them dark.
        float on = powered * max( step( 0.3, h ), uAllOn );
        float emerg = ( 1.0 - powered ) * step( vGlowSeed, 0.1 ) * step( 0.62, h ) * ( 0.5 + 0.5 * step( 0.0, sin( uLitTime * 6.0 + h * 40.0 ) ) );
        // Warm bulbs and cool tube lights, each room a little brighter or dimmer.
        vec3 lamp = mix( vec3( 1.0, 0.6, 0.26 ), vec3( 0.62, 0.8, 1.0 ) * 0.85, step( 0.66, h ) ) * ( 0.55 + 0.45 * fract( h * 7.13 ) );
        // Brighter towards the top of the pane, like a ceiling light seen from outside.
        float fall = 0.75 + 0.25 * smoothstep( ${rect[1].toFixed(3)}, ${rect[3].toFixed(3)}, f.y );
        totalEmissiveRadiance += win * uNight * fall * ( on * lamp * 0.95 + emerg * vec3( 0.9, 0.12, 0.05 ) );
      }`);
  };
  // Same program for every building material that uses it.
  mat.customProgramCacheKey = () => `window-glow-${rect.join(',')}`;
}

/** Value noise for the weathering patches (own names: on phones the walls have no worldTex, whose noise this mirrors). */
const WX_NOISE = /* glsl */ `
float wxHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float wxNoise( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( wxHash( i ), wxHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( wxHash( i + vec2( 0.0, 1.0 ) ), wxHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
float wxLum( vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }
`;

/**
 * Chains a shader patch onto a material (after any it has): `vert` and `frag` go at file scope, `vmain`
 * after the vertex position is known, `fmain` once colour, roughness and the normal are final.
 */
function patchShader(mat: THREE.MeshStandardMaterial, key: string, uniforms: Record<string, { value: unknown }>, p: { vert: string; vmain: string; frag: string; fmain: string }): void {
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    // The window seed attribute is declared once (the window glow may have it already).
    const vert = shader.vertexShader.includes('attribute float aWind;') ? p.vert.replace('attribute float aWind;', '') : p.vert;
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${vert}`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${p.vmain}`);
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${p.frag}`)
      .replace('#include <emissivemap_fragment>', `{\n${p.fmain}\n}\n#include <emissivemap_fragment>`);
  };
  mat.customProgramCacheKey = () => `${prevKey()}|${key}`;
  mat.needsUpdate = true;
}

/**
 * Monsoon weathering on walls with windows (facade UVs: u in bays, v in storeys from the ground floor;
 * `rect` is the window in a bay's tile: u0, sill, u1, head). Rain running off every sill leaves dark
 * streaks down the wall below it, heaviest at the sill's two ends and fading over a couple of metres; at
 * the foot of the wall, the splash band: dirt thrown up off the ground, green-black algae on the shady
 * north faces. How grimy varies block to block. Rain darkens the plaster a little, the splash band most.
 * Outside faces only: inside faces of the same walls carry no window seed (aWind 0).
 */
function weathering(mat: THREE.MeshStandardMaterial, rect: [number, number, number, number], key: string): void {
  const [u0, s, u1, h] = rect.map((v) => v.toFixed(4));
  patchShader(mat, `wx:${key}`, { uWet: RAIN.uWet }, {
    vert: 'attribute float aWind;\nvarying float vWxOut;\nvarying vec3 vWxPos;\nvarying vec3 vWxNrm;',
    vmain: 'vWxOut = step( 0.01, aWind );\nvWxPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;\nvWxNrm = normalize( mat3( modelMatrix ) * objectNormal );',
    frag: `uniform float uWet;\nvarying float vWxOut;\nvarying vec3 vWxPos;\nvarying vec3 vWxNrm;\n${WX_NOISE}`,
    fmain: /* glsl */ `
#ifdef USE_MAP
  if ( vWxOut > 0.5 ) {
    vec2 wuv = vMapUv;
    float fu = fract( wuv.x );
    float fv = fract( wuv.y );
    // Distance down from the sill above (storeys): under this storey's window, or above its head (under the next one's).
    float d = fv < ${s} ? ${s} - fv : ( fv > ${h} ? ${s} + 1.0 - fv : -1.0 );
    float inU = smoothstep( ${u0} - 0.03, ${u0} + 0.02, fu ) * smoothstep( ${u1} + 0.03, ${u1} - 0.02, fu );
    float ends = max( exp( - pow( ( fu - ${u0} - 0.03 ) * 18.0, 2.0 ) ), exp( - pow( ( fu - ${u1} + 0.03 ) * 18.0, 2.0 ) ) );
    float bay = floor( wuv.x ) * 7.13 + floor( wuv.y + step( ${h}, fv ) ) * 3.71;
    float st = wxNoise( vec2( fu * 52.0 + bay * 11.0, d * 1.8 + bay ) );
    float streak = d >= 0.0 ? inU * ( 0.3 + 0.7 * ends ) * smoothstep( 0.38, 0.72, st ) * ( 1.0 - smoothstep( 0.02, 0.6, d ) ) : 0.0;
    float grime = 0.45 + 0.55 * wxNoise( vWxPos.xz * 0.03 + 5.0 );
    float band = 1.0 - smoothstep( 0.0, 0.16 + 0.08 * wxNoise( vec2( wuv.x * 3.0, 1.0 ) ), wuv.y );
    float splash = band * ( 0.55 + 0.45 * wxNoise( vec2( wuv.x * 6.0, wuv.y * 9.0 ) ) );
    float north = smoothstep( 0.1, 0.8, - vWxNrm.z );
    // Years of sun and repairs, on the plaster only (not the painted windows): paint faded and darkened in
    // patches a few bays across, bleached most on the sunny south faces; here and there a stretch repainted
    // (a fresher, warmer shade), a rough rectangle with hand-cut edges, in a cell of two bays by a storey.
    // (Patches of bare cracked render are the worn_cracked_plaster texture layer, buildCampus.)
    float plasterOn = smoothstep( 0.16, 0.42, wxLum( sampledDiffuseColor.rgb ) );
    vec2 mp = wuv * vec2( 0.42, 0.55 );
    float tone = wxNoise( mp + 3.1 ) * 0.65 + wxNoise( mp * 2.7 + 9.4 ) * 0.35;
    float south = smoothstep( 0.2, 0.9, vWxNrm.z );
    vec3 aged = diffuseColor.rgb * ( 0.9 + 0.17 * tone );
    aged = mix( aged, vec3( wxLum( aged ) ) * 1.06, 0.22 * south * tone );
    vec2 cq = wuv * vec2( 0.5, 1.0 );
    vec2 cell = floor( cq );
    float pick = wxHash( cell + 31.7 );
    vec2 e = fwidth( cq ) + 0.004;
    if ( pick < 0.11 ) {
      vec2 fq = fract( cq ) + ( vec2( wxNoise( cq * vec2( 3.0, 40.0 ) ), wxNoise( cq * vec2( 40.0, 3.0 ) + 5.0 ) ) - 0.5 ) * 0.025;
      vec2 a = vec2( wxHash( cell + 1.3 ), wxHash( cell + 4.1 ) ) * vec2( 0.55, 0.45 );
      vec2 b = a + vec2( 0.2 + 0.3 * wxHash( cell + 7.7 ), 0.25 + 0.3 * wxHash( cell + 2.2 ) );
      vec2 inA = smoothstep( a - e, a + e, fq ) * ( 1.0 - smoothstep( b - e, b + e, fq ) );
      aged = mix( aged, diffuseColor.rgb * vec3( 1.07, 1.05, 1.0 ), inA.x * inA.y );
    }
    diffuseColor.rgb = mix( diffuseColor.rgb, aged, plasterOn );
    diffuseColor.rgb *= mix( vec3( 1.0 ), vec3( 0.6, 0.6, 0.57 ), streak * grime );
    diffuseColor.rgb *= mix( vec3( 1.0 ), mix( vec3( 0.78, 0.72, 0.62 ), vec3( 0.5, 0.58, 0.44 ), north * 0.85 ), splash * grime );
    diffuseColor.rgb *= 1.0 - uWet * ( 0.1 + 0.18 * band );
    roughnessFactor *= 1.0 - 0.25 * uWet;
  }
#endif
`,
  });
}

/**
 * Tin roofs grow old (UVs run along the sheets): each stretch of town (about 25 m) has its age, so some
 * roofs are bright new galvanised sheet, some dull and grey, and the oldest rust, in streaks down the
 * sheets where water runs, rust's own colour at the roof's brightness. Paint holds rust back (a strongly
 * coloured roof rusts only in its worst patches), and a roof the drone survey saw keeps its photographed
 * colour. Far off, the sheet's fine detail fades to its average. Rain makes the metal glossy.
 */
function roofWeathering(mat: THREE.MeshStandardMaterial, rust: THREE.Texture): void {
  patchShader(mat, 'rx', { uWet: RAIN.uWet, tRust: { value: rust } }, {
    vert: 'varying vec3 vRxPos;',
    vmain: 'vRxPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;',
    frag: `uniform float uWet;\nuniform sampler2D tRust;\nvarying vec3 vRxPos;\n${WX_NOISE}`,
    fmain: /* glsl */ `
#ifdef USE_MAP
    // Far off, the sheet's zinc spangle (fine bright flecks) is finer than a pixel, and seen at a glancing
    // angle the filtering kept some flecks sharp: on a brightly tinted roof they came out as pink-white
    // speckle. Past 20 m or so the sheet takes its average colour instead.
    vec3 flatTin = diffuse * texture2D( map, vMapUv, 6.0 ).rgb;
#ifdef USE_COLOR
    flatTin *= vColor.rgb;
#endif
    diffuseColor.rgb = mix( diffuseColor.rgb, flatTin, smoothstep( 20.0, 70.0, length( vViewPosition ) ) );
    // Underneath (inside a shed, a walkway's cover) the sheet is bare galvanised steel, the paint being on top:
    // corrugated_iron's own colour, with its metalness map (metalnessFactor, from the ARM texture's blue).
    if ( !gl_FrontFacing ) diffuseColor.rgb = sampledDiffuseColor.rgb;
    float age =wxNoise( vRxPos.xz * 0.04 + 7.0 ) * 0.75 + wxNoise( vRxPos.xz * 0.13 ) * 0.25;
    float runs = wxNoise( vec2( vMapUv.x * 6.0, vMapUv.y * 0.8 ) );
    float rust = clamp( ( age - 0.42 ) * 2.4 + ( runs - 0.5 ) * 0.8, 0.0, 1.0 );
#ifdef USE_COLOR
    float hi = max( vColor.r, max( vColor.g, vColor.b ) );
    float sat = ( hi - min( vColor.r, min( vColor.g, vColor.b ) ) ) / max( hi, 1e-3 );
    rust *= 1.0 - 0.7 * smoothstep( 0.25, 0.6, sat );
    // A surveyed roof keeps what the drone saw (its colour comes scaled well past 1 to undo the sheet's grey).
    rust *= 1.0 - smoothstep( 1.2, 2.0, hi );
    // A painted roof (strongly coloured) is paint on top, not bare metal: its sheen is the paint's.
    if ( gl_FrontFacing ) metalnessFactor *= 1.0 - 0.85 * smoothstep( 0.2, 0.5, sat );
#endif
    // A little blurred (its fine streaks shimmer at a distance), brought up toward the roof's brightness but
    // never past twice its own, so rust stays rust-brown on a sunlit or a dull roof. Read at its own size
    // (rusty_corrugated_iron repeats every ${TILE_M.rusty_corrugated_iron} m, the sheet's UVs every ${TILE_M.corrugated_iron} m).
    vec3 rc = texture2D( tRust, vMapUv * ${(TILE_M.corrugated_iron / TILE_M.rusty_corrugated_iron).toFixed(4)}, 1.5 ).rgb;
    diffuseColor.rgb = mix( diffuseColor.rgb, rc * clamp( wxLum( diffuseColor.rgb ) / max( wxLum( rc ), 0.02 ), 0.6, 2.0 ) * 0.8, rust );
    metalnessFactor = mix( metalnessFactor, 0.05, rust );
    roughnessFactor = mix( roughnessFactor, 0.92, rust );
    diffuseColor.rgb *= 1.0 - 0.18 * smoothstep( 0.3, 0.5, age ) * ( 1.0 - rust );
    roughnessFactor *= 1.0 - 0.45 * uWet * ( 1.0 - 0.5 * rust );
#endif
    // Far off, the corrugations are finer than a pixel: their normals glinted pixel by pixel (a sparkle of
    // sky-coloured specks over the roofs seen from a height). Fade them out and soften the sheen instead.
    float far = smoothstep( 25.0, 90.0, length( vViewPosition ) );
    normal = normalize( mix( normal, nonPerturbedNormal, far ) );
    roughnessFactor = max( roughnessFactor, 0.5 * far );
`,
  });
}

export interface WorldOptions {
  ground: CampusGround;
  physics: PhysicsWorld;
  preset: GraphicsPreset;
  /** Texture anisotropy for the trees (the renderer's, capped). */
  aniso: number;
  progress: (f: number, label: string) => void;
}

const STOREY = 3.2;

/**
 * Openings in mapped fences that the map data closes off. The little park around the Sahid
 * Abinash Statue has a gap in its wall at the south-west corner, but a fence drawn along the
 * same line seals it; keep the gap open.
 */
const FENCE_GATES = [
  { x: 100, z: -87, r: 1.8 },
  // The railing ring around the IOE fountain is mapped closed; open it on the path side
  // (north, where the footway from the gate road arrives) and on the road side (east).
  { x: 91.6, z: -175.9, r: 1.7 },
  { x: 95.4, z: -180.5, r: 1.6 },
];

export async function buildCampus(o: WorldOptions): Promise<CampusWorld> {
  const { ground, physics, preset } = o;
  const group = new THREE.Group();
  group.name = 'campus';
  // The tree and bush models load while the rest is built (planted below). The no-op catch keeps an early
  // failure from reporting as unhandled; awaiting the promise still throws it.
  const treesLoading = loadCampusTrees(o.aniso ?? 4);
  treesLoading.catch(() => {});

  // ------------------------------------------------------------------ surfaces
  // Poly Haven surfaces (CC0, scripts/build-textures.mjs, render/textureLibrary.ts): asphalt and pavers on the
  // ground, plaster, brick and paint on walls, corrugated iron on roofs, terrazzo and granite indoors, grass on
  // the lawns, each at its real size (T: metres per repeat). Phones get them at their texture cap and without
  // the relief maps (one shader path fewer per pixel).
  o.progress(0.03, 'Laying asphalt and plaster');
  const T = TILE_M;
  const surf = Object.fromEntries(await Promise.all(SURFACE_SLUGS.map(async (s) => [s, surfaceOf(await loadSurface(s))] as const))) as Record<SurfaceSlug, Surface>;
  const relief = preset.textureSize >= 1024;
  // Building surfaces (walls, the kit's plaster, brick and concrete) carry their photographed grain and relief on
  // every computer, Low included: the campus is draw-bound on the CPU there, with GPU time to spare, and without
  // them a wall seen up close was flat paint. Phones keep the plain painted walls (they fill the screen there).
  const wallDetail = relief || !matchMedia('(pointer: coarse)').matches;
  // Poly Haven models (scripts/build-props.mjs): furniture and kit indoors, bins, lamps, flood
  // lights, cameras and the like outdoors. 256 px textures on phones.
  // With them, the drones' two real quadcopters (droneModels.ts).
  await Promise.all([loadProps(relief ? 512 : 256), loadDrones()]);
  const fields = new Map<PropId, PropField>();
  /** Outdoor props, drawn within this range of the camera (m), at most this many. */
  const FIELD: Partial<Record<PropId, [number, number]>> = {
    metal_trash_can: [90, 60], street_lamp_01: [130, 90], flood_lights: [170, 24], security_camera_01: [70, 40], planter_pot_clay: [60, 80],
    water_manhole_cover: [55, 40], round_wooden_table_01: [70, 12], plastic_monobloc_chair_01: [70, 40], old_tyre: [60, 30], cement_bag: [60, 48],
    potted_plant_04: [60, 8],
  };
  /** One outdoor prop (false when its model isn't in). */
  const put = (id: PropId, x: number, z: number, ry: number, y = ground.heightAt(x, z)): boolean => {
    if (!hasProp(id)) return false;
    let f = fields.get(id);
    if (!f) {
      const [range, cap] = FIELD[id] ?? [80, 40];
      f = new PropField(id, range, cap, id !== 'water_manhole_cover');
      fields.set(id, f);
      group.add(f.group);
    }
    f.add(placeAt(x, y, z, ry + (PROP_FRONT[id] ?? 0)));
    return true;
  };
  // Merged scenery (walls, gate, temple, benches) has no UVs: these surfaces are mapped by world position.
  const plain = (s: Surface, scale: number, mode: WorldLayer['mode'], extra: Partial<WorldLayer> = {}): WorldTexOptions => ({ key: `kit-${scale}-${mode}-${extra.albedo ?? 1}`, normals: wallDetail, fade: [45, 80], layers: [{ surface: s, scale, mode, ...extra }] });
  /** Stone flags on the tops of faces (up to a chamfer), rubble stone on the upright faces. */
  const stoneFlags = (): WorldTexOptions => {
    const top = 'smoothstep( 0.55, 0.85, wtNrm.y )';
    return {
      key: 'kit-stone-flags', normals: wallDetail, fade: [45, 80], layers: [
        { surface: surf.stone_tiles_02, scale: T.stone_tiles_02, mode: 'replace', tint: FLAG_TINT, relief: 1.1, weight: `wtMask * ${top}` },
        { surface: surf.rock_wall_14, scale: T.rock_wall_14 * 0.8, mode: 'replace', tint: KERB_FACE_TINT, albedo: 0.6, relief: 1.0, weight: `wtMask * ( 1.0 - ${top} )` },
      ],
    };
  };
  KIT_SURFACES = {
    // Plain walls and parapets: rough white plaster, painted the kit's colour.
    white: plain(surf.white_plaster_rough_01, T.white_plaster_rough_01, 'detail', { albedo: 0.7, relief: 0.7 }),
    // Boundary walls: painted brick.
    paintwall: plain(surf.painted_worn_brick, T.painted_worn_brick, 'replace'),
    pillar: plain(surf.peeling_painted_wall, T.peeling_painted_wall, 'replace'),
    brick: plain(surf.brick_wall_02, T.brick_wall_02, 'replace'),
    stone: plain(surf.granite_tile, T.granite_tile, 'detail', { albedo: 0.8 }),
    // Path edges, steps, benches, posts: plain cast concrete, pitted and scuffed. (It was painted_concrete, green
    // paint peeling in big patches: taken for its light and dark alone it laid white blotches like camouflage over
    // anything larger than a step.)
    concrete: plain(surf.concrete_floor_worn_001, T.concrete_floor_worn_001, 'detail', { albedo: 0.75, relief: 0.6 }),
    // The water tank's staging and tank: the same concrete, decades of monsoon on it (see AGED_GLSL).
    aged: { ...plain(surf.concrete_floor_worn_001, T.concrete_floor_worn_001, 'detail', { albedo: 0.85, relief: 0.8 }), key: 'kit-aged', post: { key: 'aged', glsl: AGED_GLSL } },
    // The tank itself, painted cream long ago (as filmed): the same weathering, the same program.
    cream: { ...plain(surf.concrete_floor_worn_001, T.concrete_floor_worn_001, 'detail', { albedo: 0.85, relief: 0.8 }), key: 'kit-aged', post: { key: 'aged', glsl: AGED_GLSL } },
    // The WRC parapet's terraces: cast blocks with their joints, dirt and moss (see TERRACE_GLSL).
    terrace: {
      ...plain(surf.concrete_floor_worn_001, T.concrete_floor_worn_001, 'detail', { albedo: 0.85, relief: 0.7 }),
      key: 'kit-terrace', post: { key: 'terrace', glsl: TERRACE_GLSL, decl: 'uniform vec2 uTerO;\nuniform vec2 uTerU;\nuniform vec2 uTerV;\nuniform vec4 uTerDims;', uniforms: TERRACE },
    },
    // The kerbs and the raised footpaths, as the tour video shows them: grey stone flags on top (stone_tiles_02,
    // darkened to the filmed stone), rough rubble stone in grey mortar on the faces (rock_wall_14, greyed). One
    // program for both (kerbs() lays its kerbs in the 'pavers' bucket: one draw call).
    kerb: stoneFlags(),
    pavers: stoneFlags(),
    // TCC Park's orange paint over plaster, and its polished granite.
    orange: plain(surf.white_plaster_rough_01, T.white_plaster_rough_01, 'detail', { albedo: 0.55, relief: 0.6 }),
    granite: plain(surf.granite_tile, T.granite_tile, 'detail', { albedo: 0.9 }),
  };
  // Indoors: terrazzo floors, granite on stairs and washroom walls, brick, plastered walls, painted plaster ceilings.
  texturePalette({ floor: surf.terrazzo_tiles, tile: surf.granite_tile, brick: surf.brick_wall_02, plaster: surf.white_plaster_rough_01, dado: surf.painted_concrete, detail: wallDetail, ceilingSize: preset.textureSize });

  // ------------------------------------------------------------------ ground
  o.progress(0.05, 'Painting the campus grounds');
  const texSize = preset.textureSize >= 1024 ? 4096 : 2048;
  const scan = await loadScanGround();
  // Roads are painted the asphalt's own average colour: past the distance the texture fades out (below), the
  // painted road carries on at the same tone.
  const asphaltTone = `#${new THREE.Color().setRGB(...surf.clean_asphalt.rgb, THREE.LinearSRGBColorSpace).getHexString()}`;
  const groundCanvas = paintPlan(texSize, 'ground', scan, asphaltTone);
  const clsCanvas = paintPlan(1024, 'class', scan);
  ground.cls = classGrid(clsCanvas);
  ground.clsN = 1024;
  paintBanks(groundCanvas, ground);
  const mapCanvas = paintPlan(1024, 'map', scan);
  const groundTex = new THREE.CanvasTexture(groundCanvas);
  groundTex.colorSpace = THREE.SRGBColorSpace;
  groundTex.anisotropy = 8;
  groundTex.generateMipmaps = true;
  const detail = detailTexture();
  const groundObj = groundMesh(ground, groundTex, detail);
  const groundMat = groundObj.material as THREE.MeshStandardMaterial;
  // Real surfaces where the plan has them: asphalt on roads and car parks, pavers on paths and plazas,
  // worn paint on the hard courts, grass on the lawns. Each keeps the colour painted there (road tone,
  // markings, court colours, the photo's green or worn brown) and adds the texture's grain, joints and
  // cracks or blades and soil, and its relief and sheen.
  const maskSize = preset.textureSize >= 1024 ? 2048 : 1024;
  const surfMask = packMask(paintSurfaces(maskSize), paintGrass(maskSize, scan));
  const edge = (c: string) => `smoothstep( 0.3, 0.7, wtM.${c} ) * wtMask`;
  // The lawn's edge wanders a little (the survey is in whole metres).
  const lawn = 'smoothstep( 0.3, 0.75, wtM.a + ( wtNoise( wtUv * 0.5 ) - 0.5 ) * 0.4 ) * wtMask';
  const grass = (weight: string): WorldLayer[] => [{ surface: surf.grass_ground, scale: T.grass_ground, mode: 'colour', weight, relief: 1.25 }];
  // Bare ground (paint.ts paintEarth, a second mask): packed earth on the survey's bare patches, the WRC
  // ground and house plots; gravel on the unpaved tracks; lawn trodden to earth beside the footpaths; leaf
  // litter under the trees (painted in once they are planted, below). The lawn gives way where they lie.
  const bare = paintEarth(maskSize, scan);
  const earthMask = packMask(bare.rgb, bare.wear);
  // Earth, gravel and trodden lawn stop where asphalt or paving is laid: an unpaved track crossing a road or a
  // paved walk is the road or the walk there, not a gravel strip painted across it.
  const unpaved = '( 1.0 - smoothstep( 0.25, 0.6, max( wtM.r, wtM.g ) ) )';
  const earth = `smoothstep( 0.25, 0.7, wtM2.r + ( wtNoise( wtUv * 0.7 + 3.0 ) - 0.5 ) * 0.3 ) * ${unpaved} * wtMask`;
  const gravel = `smoothstep( 0.3, 0.7, wtM2.g ) * ${unpaved} * wtMask`;
  const worn = `smoothstep( 0.25, 0.75, wtM2.a * ( 0.35 + 0.9 * wtNoise( wtUv * 1.3 + 11.0 ) ) ) * ${unpaved} * wtMask`;
  // (In patches under the densest crowns only: in the monsoon the tour video shows grass under the trees, the
  // litter rotted into it.)
  const leaves = `smoothstep( 0.3, 0.75, wtM2.b * ( 0.45 + 0.8 * wtNoise( wtUv * 0.9 + 5.0 ) ) ) * ( 1.0 - 0.6 * max( wtM.r, wtM.g ) ) * wtMask`;
  // The asphalt (roads and car parks): Poly Haven's clean_asphalt, its full PBR set (its own colour, relief,
  // roughness, ambient occlusion) at its real size, 2.1 m a repeat. A plain base with no long features: the lane
  // markings, cracks, patches, oil and skids are decals above it (roadSurface.ts), so the asphalt shows through
  // around them. Read twice, turned, and blended in 9 m patches so even its faint tone doesn't repeat; kept to
  // 70-120 m (the other layers fade at 32-60 m) so the road ahead isn't flat; beyond, the painted road is the
  // asphalt's average colour (asphaltTone above).
  // The relaid roads (paint.ts newAsphaltAt) are this; the old campus asphalt (green in the earth mask where the
  // road mask is red: paint.ts paintEarth) is the same texture laid a little larger, greyer and warmer, as the tour
  // video shows it, with more relief (its stones stand proud of the worn binder).
  const asphaltW = 'smoothstep( 0.3, 0.7, wtM.r ) * ( 1.0 - smoothstep( 70.0, 120.0, distance( vWtPos, cameraPosition ) ) )';
  const oldRoad = 'smoothstep( 0.3, 0.7, wtM2.g )';
  const asphalt: WorldLayer = {
    surface: surf.clean_asphalt, scale: T.clean_asphalt, mode: 'replace', relief: 1.5, antiTile: 9, ao: 1,
    weight: `${asphaltW} * ( 1.0 - ${oldRoad} )`,
  };
  const asphaltOld: WorldLayer = {
    surface: surf.clean_asphalt, scale: T.clean_asphalt * 1.2, mode: 'replace', relief: 2.0, antiTile: 7, ao: 1,
    tint: new THREE.Color(...OLD_ASPHALT_TINT), weight: `${asphaltW} * ${oldRoad}`,
  };
  // The asphalt mask blurred to about 1.3 m for the edge grime: the mip level that gives at this mask's size.
  const edgeLod = Math.max(0, Math.log2(1.3 / ((WORLD_HALF * 2) / maskSize)));
  // Packed into texture arrays: the ground has more layers than a shader has texture units for.
  worldTex(groundMat, {
    key: 'ground', maskTex: surfMask, maskTex2: earthMask, normals: relief, fade: [32, 60], packed: hiResSurfaces() ? 2048 : Math.min(1024, preset.textureSize),
    // Sharp road at a driver's low angle (three.js clamps this to the GPU's maximum); phones keep their default.
    anisotropy: relief ? 16 : undefined,
    post: {
      key: 'rain', glsl: ROAD_GLSL + GROUND_POST, decl: `uniform float uWet;\nuniform float uRain;\nuniform float uLitTime;\nfloat pdF90 = 1.0;\n#define ROAD_EDGE_LOD ${edgeLod.toFixed(2)}\n${RIPPLE_GLSL}`,
      lights: 'material.specularF90 = pdF90;', uniforms: { uWet: RAIN.uWet, uRain: RAIN.uRain, uLitTime: LIGHTS.uLitTime },
    },
    layers: [
      asphalt,
      asphaltOld,
      // Footways, plazas and forecourts: the campus's grey stone flags (stone_tiles_02), darkened to the video's.
      // (Paving paint where the map draws a footway over a road's edge gives way to the road's asphalt: the
      // pavement is built beside it, footpathSlabs.)
      { surface: surf.stone_tiles_02, scale: T.stone_tiles_02, mode: 'replace', tint: FLAG_TINT, weight: `${edge('g')} * ( 1.0 - smoothstep( 0.3, 0.7, wtM.r ) )`, relief: 1.2 },
      // The courts' worn paint: not on phones (a third layer for a few courts).
      ...(relief ? [{ surface: surf.painted_concrete, scale: T.painted_concrete, mode: 'detail' as const, weight: edge('b'), albedo: 0.6, relief: 0.5 }] : []),
      ...grass(`${lawn} * ( 1.0 - ${earth} ) * ( 1.0 - 0.7 * ${worn} )`),
      // Earth and gravel keep the colour painted there (the photo's soil, the track's tan) and add the
      // texture's clods, stones and relief; the trodden edges and the leaves bring their own colour.
      { surface: surf.park_dirt, scale: T.park_dirt, mode: 'colour', weight: earth, relief: 1.1 },
      { surface: surf.stony_dirt_path, scale: T.stony_dirt_path, mode: 'colour', weight: gravel, relief: 1.2 },
      { surface: surf.park_dirt, scale: T.park_dirt, mode: 'replace', weight: worn, albedo: 0.88, relief: 0.8 },
      { surface: surf.dry_decay_leaves, scale: T.dry_decay_leaves, mode: 'replace', weight: leaves, albedo: 0.6, relief: 0.9 },
    ],
  });
  group.add(groundObj);
  // On the asphalt: lane markings, wheel paths, cracks, patches, oil, skid marks and silt (roadSurface.ts).
  const road = roadDecals(ground, { relief, atlas: relief ? 1024 : 512, avoid: manholeSpots() });
  group.add(road.group);
  // The fields and hillside beyond the square are all grass (only seen close up at the square's edge).
  const outer = outerGround(ground, detail);
  worldTex(outer.material as THREE.MeshStandardMaterial, { key: 'outer-ground', normals: relief, fade: [32, 60], layers: grass('wtMask') });
  group.add(outer);
  await nextFrame();

  // ------------------------------------------------------------------ buildings
  o.progress(0.25, 'Raising the buildings');
  // Yellow town houses show yellow_plaster as it is: their walls carry its average colour (the 'colour' layer
  // below then gives back the photo's own colours up close, and that average beyond the layer's fade).
  YELLOW_PLASTER.setRGB(...surf.yellow_plaster.rgb, THREE.LinearSRGBColorSpace);
  const shopMap = shopTexture();
  const mats = {
    // Walls: roughness 1 and metalness 0 as the base; the plaster layers (worldTex, below) set the look.
    facade: new THREE.MeshStandardMaterial({ map: facadeTexture(), vertexColors: true, roughness: 1 }),
    // Walk-in buildings: the same wall with open window panes (glass and reveals are in interior.ts).
    see: new THREE.MeshStandardMaterial({ map: facadeTexture(true), vertexColors: true, roughness: 1, alphaTest: 0.5 }),
    shop: new THREE.MeshStandardMaterial({ map: shopMap, vertexColors: true, roughness: 1 }),
    // Yellow houses: the same window bays, yellow_plaster instead of white plaster painted their colour.
    shopYellow: new THREE.MeshStandardMaterial({ map: shopMap, vertexColors: true, roughness: 1 }),
    plain: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, side: THREE.DoubleSide }),
    // Flat concrete roofs and the corrugated tin (UVs in metres; shared materials from the texture library).
    flat: await surfaceMaterial('concrete_floor_worn_001', { vertexColors: true, side: THREE.DoubleSide }),
    tin: await surfaceMaterial('corrugated_iron', { vertexColors: true, side: THREE.DoubleSide }),
    // The inside faces of walk-in buildings' walls: painted like the partitions (wallPaint.ts), with the
    // window openings of the outside face and the frames seen from within.
    inSee: new THREE.MeshStandardMaterial({ color: '#ece4d2', map: facadeTexture(true, true), vertexColors: true, roughness: 1, alphaTest: 0.5 }),
    inSolid: new THREE.MeshStandardMaterial({ color: '#ece4d2', vertexColors: true, roughness: 1 }),
  };
  // Height above the storey's floor: v counts storeys from the ground floor, its window seed is levels × 16 +
  // the storey height (interior.ts buildShell); a wall running on above the top storey (a shed) stays in it.
  for (const [k, m] of [['shell-see', mats.inSee], ['shell', mats.inSolid]] as const) {
    wallPaint(m, {
      key: k, plaster: surf.white_plaster_rough_01, dado: surf.painted_concrete, detail: wallDetail,
      vertDecl: 'attribute float aWind;', vert: 'vWpA = vec2( uv.y, aWind );',
      height: '( vWpA.x - min( floor( vWpA.x ), floor( vWpA.y / 16.0 ) - 1.0 ) ) * ( vWpA.y - 16.0 * floor( vWpA.y / 16.0 ) )',
    });
    glowAs(m, 'wall');
  }
  // Window rectangles of facadeTexture() and shopTexture() in UV (the canvas is flipped).
  windowGlow(mats.facade, [52 / 256, 1 - 172 / 256, 204 / 256, 1 - 54 / 256], LIGHTS.uPower);
  const houseWin: [number, number, number, number] = [70 / 256, 1 - 170 / 256, 186 / 256, 1 - 70 / 256];
  windowGlow(mats.shop, houseWin, TOWN_POWER);
  windowGlow(mats.shopYellow, houseWin, TOWN_POWER);
  // Real plaster on every wall, at its true size, keeping each building's colour and off the painted
  // windows and frames (only where the wall texture is light). Campus blocks are painted cement plaster,
  // weathered in patches to cracked render after years of monsoon; town houses are white plaster painted
  // their colour (or yellow plaster as it is), peeling in places.
  // Medium and up: the base plaster is read twice, turned, in patches (antiTile), so its cracks no longer line up
  // along a long block. Low (on a computer): read once, and only within 45 m (at Low's resolution the grain is
  // finer than a pixel beyond that); otherwise the walls cost 2-3 ms more GPU time across campus.
  const walls = (
    base: SurfaceSlug, weather: SurfaceSlug | null, key: string, mode: WorldLayer['mode'] = 'detail',
    o: { scale?: number; albedo?: number; relief?: number; antiTile?: number } = {},
  ): WorldTexOptions => ({
    key, normals: wallDetail, mapMask: [0.16, 0.42], fade: relief ? [50, 90] : [25, 45], layers: [
      // (antiTile 0: none, for coursed brick and stone, whose turned second read would stand the courses on end.)
      { surface: surf[base], scale: o.scale ?? T[base], mode, albedo: o.albedo ?? (mode === 'detail' ? 0.55 : 1), relief: o.relief ?? 0.6, ...(relief && o.antiTile !== 0 ? { antiTile: o.antiTile ?? 7 } : {}) },
      ...(weather ? [{ surface: surf[weather], scale: T[weather], mode: 'detail' as const, albedo: 0.6, relief: 0.8, weight: 'wtMask * smoothstep( 0.7, 0.92, wtNoise( wtUv * vec2( 0.22, 0.34 ) + 17.0 ) )' }] : []),
    ],
  });
  // (Not on phones: walls fill much of the screen, and their painted plaster already reads at that size.)
  if (wallDetail) {
    worldTex(mats.facade, walls('plastered_wall_03', 'worn_cracked_plaster', 'wall-block'));
    worldTex(mats.see, walls('plastered_wall_03', 'worn_cracked_plaster', 'wall-block'));
    worldTex(mats.shop, walls('white_plaster_rough_01', 'peeling_painted_wall', 'wall-house'));
    worldTex(mats.shopYellow, walls('yellow_plaster', 'peeling_painted_wall', 'wall-house-yellow', 'colour'));
    worldTex(mats.plain, walls('white_plaster_rough_01', null, 'wall-plain'));
  }
  // Monsoon streaks under the sills and the splash band at the foot of the walls; tin roofs of every age,
  // the oldest rusting (cheap shader arithmetic: on phones too).
  const blockWin: [number, number, number, number] = [52 / 256, 1 - 172 / 256, 204 / 256, 1 - 54 / 256];
  weathering(mats.facade, blockWin, 'block');
  weathering(mats.see, blockWin, 'block');
  weathering(mats.shop, houseWin, 'house');
  weathering(mats.shopYellow, houseWin, 'house');
  roofWeathering(mats.tin, surf.rusty_corrugated_iron.set.map);
  const B = { facade: new GeoBuilder(), see: new GeoBuilder(), shop: new GeoBuilder(), shopYellow: new GeoBuilder(), plain: new GeoBuilder(), flat: new GeoBuilder(), tin: new GeoBuilder(), inSee: new GeoBuilder(), inSolid: new GeoBuilder() };
  // Buildings modelled from photographs (customExteriors.ts): where they add their meshes, and the shared walls' look.
  const env: ExteriorEnv = {
    group,
    wallMaterial: (see, o = {}) => {
      const m = new THREE.MeshStandardMaterial({ map: o.map ?? (see ? mats.see.map : mats.facade.map), vertexColors: true, roughness: 1, ...(see ? { alphaTest: 0.5 } : {}) });
      if (!see) windowGlow(m, blockWin, LIGHTS.uPower);
      const surface = o.surface ?? 'plastered_wall_03';
      const weather = o.weather === undefined ? 'worn_cracked_plaster' : o.weather;
      const mode = o.mode ?? 'detail';
      // The shared walls' program unless the layers differ (each variant its own program).
      const same = surface === 'plastered_wall_03' && weather === 'worn_cracked_plaster' && mode === 'detail' && o.scale === undefined && o.albedo === undefined && o.relief === undefined && o.antiTile === undefined;
      const key = same ? 'wall-block' : `wall-${surface}-${weather ?? 'none'}-${mode}-${o.scale ?? ''}-${o.albedo ?? ''}-${o.relief ?? ''}-${o.antiTile ?? ''}`;
      if (wallDetail) worldTex(m, walls(surface, weather, key, mode, o));
      weathering(m, blockWin, 'block');
      return m;
    },
  };
  const kit = new Kit();
  const rng = mulberry32(2044);
  const footprints: { b: BuildingData; floor: number; top: number }[] = [];
  const walkIn = new Map<BuildingData, Entrance>();
  const backDoors: Entrance[] = [];
  const interiors = new InteriorStreamer(physics);
  group.add(interiors.group);
  // Walls, glass, floors and ceilings of every walk-in building: merged into one mesh per material.
  const shell = new Batch();
  for (const b of DATA.buildings) {
    if (Math.abs(centroid(b.pts)[0]) > WORLD_HALF + 40 || Math.abs(centroid(b.pts)[1]) > WORLD_HALF + 40) continue;
    if (b.standIn === 'table-tennis') {
      tableTennisTable(kit, ground, physics, b.pts);
      continue;
    }
    // Every campus building is walk-in (unless overridden off, or a mapped path tunnels through it), and those
    // outside the wall that are overridden on (the houses round the main gate).
    const hook: WalkInHook | undefined = (b.inside || b.enterable === true) && b.enterable !== false && !exteriorFor(b)?.solid
      ? (m) => {
        const prog = programFor(b, b.use as Use | undefined);
        if (!prog) return null;
        const plan = planEnterable(b, ground, prog, { levels: m.storeys, storeyH: m.storeyH, bay: m.bay, roof: m.roof, scoreOut: (x, z) => doorScore(b, ground, x, z), upperDoors: b.upperDoors, door: b.door, plinth: exteriorFor(b)?.plinth });
        if (!plan) return null;
        const r = buildShell(plan, ground, physics, exteriorFor(b)?.walls?.(B) ?? B, shell, m.wall);
        interiors.add(plan);
        // People wait beside the door, not in the way in: 2 m to the side nearer a path.
        const e = r.entrance;
        const lx = -Math.cos(e.facing);
        const lz = Math.sin(e.facing);
        const side = [1, -1]
          .map((sd) => ({ x: e.x + lx * 2 * sd, z: e.z + lz * 2 * sd }))
          .sort((p, q) => doorScore(b, ground, p.x, p.z) - doorScore(b, ground, q.x, q.z))[0];
        e.x = side.x;
        e.z = side.z;
        e.y = ground.heightAt(side.x, side.z);
        walkIn.set(b, { ...e, building: b });
        for (const e of r.extra) backDoors.push({ ...e, building: b });
        return r;
      }
      : undefined;
    const info = building(b, ground, B, kit, physics, rng, hook, env);
    if (info) footprints.push({ b, ...info });
  }
  // Roofed footbridges between buildings (the Administration building's two halves), at the floors they join.
  for (const br of BRIDGES) {
    const ends = br.between.map((ref) => footprints.find((f) => f.b.ref === ref));
    if (ends[0] && ends[1]) {
      const fb = footbridge(br, ends as [BridgeEnd, BridgeEnd], physics);
      // Some twenty boxes, a draw call each (twice with the shadow): one mesh per material.
      fb.traverse((o) => {
        if ((o as THREE.Group).isGroup) mergeSameMaterial(o as THREE.Group);
      });
      group.add(fb);
    }
  }
  shell.build(group, palette(), 'interior-shell');
  for (const [k, g] of Object.entries(B)) {
    if (!g.vertexCount) continue;
    const m = new THREE.Mesh(g.build(), mats[k as keyof typeof mats]);
    m.castShadow = true;
    m.receiveShadow = true;
    m.name = `buildings-${k}`;
    group.add(m);
  }
  await nextFrame();

  // Entrances with doors and signboards.
  const entrances = new Map<BuildingData, Entrance>();
  const floorOf = new Map(footprints.map((f) => [f.b, f]));
  const signGroup = new THREE.Group();
  group.add(signGroup);
  const entranceFor = (b: BuildingData, label?: string): Entrance => {
    const hit = entrances.get(b);
    if (hit) return hit;
    // The table tennis table: a player's place at one end, facing it (no door, no sign).
    if (b.standIn) {
      const r = orientedRect(b.pts);
      const x = r.cx + Math.cos(r.angle) * (r.hl + 1.1);
      const z = r.cz + Math.sin(r.angle) * (r.hl + 1.1);
      const e: Entrance = { x, z, y: ground.heightAt(x, z), facing: Math.atan2(r.cx - x, r.cz - z), doorX: r.cx, doorZ: r.cz, building: b };
      entrances.set(b, e);
      return e;
    }
    const open = walkIn.get(b);
    const e = open ?? findEntrance(b, ground, floorOf.get(b)?.floor ?? ground.heightAt(...centroid(b.pts)));
    entrances.set(b, e);
    addDoor(signGroup, e, label ?? b.name ?? '', floorOf.get(b)?.floor ?? e.y, physics, ground, !!open);
    return e;
  };
  for (const b of DATA.buildings) if (b.inside && b.name && !/[^\x20-\x7e]/.test(b.name) && polyArea(b.pts) !== 0) entranceFor(b, signName(b.name));
  // Walk-in buildings without a sign still need steps up to their doors.
  for (const b of walkIn.keys()) entranceFor(b, '');
  // Back doors get steps; a room's own street door (the cafeteria's) its signboard too.
  for (const e of backDoors) {
    const floor = floorOf.get(e.building)?.floor ?? e.y;
    if (e.label) addDoor(signGroup, e, e.label, floor, physics, ground, true);
    else doorSteps(signGroup, e, floor, physics, ground);
  }
  const doorLanes = [...walkIn.values(), ...backDoors];
  DOOR_LANES = doorLanes.map((d) => ({ a: [d.doorX, d.doorZ] as Pt, b: [d.doorX + Math.sin(d.facing) * 4, d.doorZ + Math.cos(d.facing) * 4] as Pt }));
  mergeUntextured(signGroup);
  mergeSameMaterial(signGroup);

  // ------------------------------------------------------------------ walls, gate, props
  o.progress(0.45, 'Building walls and the main gate');
  const panels = { grill: new Panels(), chain: new Panels() };
  boundaryWall(kit, ground, physics, panels);
  for (const l of DATA.lines) {
    // (The boys' hostel compound wall is stone with razor wire: hostelBuilding.ts builds it, with the hostel gate.)
    // (The Abinash park's low chained wall and the GNSS station's cage are built as filmed: stoneBlocks.ts.)
    if (l.kind === 'wall' && !isHostelWall(l.pts) && !parkBarrier(l.pts)) linearBarrier(kit, ground, physics, l.pts, 'wall', [], panels);
    // (The IOE fountain's blue railing is drawn with the fountain: streetFurniture.ts.)
    if (l.kind === 'fence' && l !== fountainRing() && !parkBarrier(l.pts)) linearBarrier(kit, ground, physics, l.pts, 'fence', FENCE_GATES, panels);
    if (l.kind === 'steps' && !claimedSteps.has(l)) stairs(kit, ground, physics, l.pts, l.w);
  }
  standTiers(kit, ground, physics);
  kerbs(kit, ground);
  // The lawn in front of the Administration: a stone kerb where the forecourt's asphalt meets it (as filmed).
  const tuta = findArea("Tribhuvan University Teacher's Association Park");
  if (tuta) lawnKerb(kit, ground, tuta.pts, (x, z) => {
    const c = ground.classAt(x, z);
    return c === CLS.road || c === CLS.paved;
  });
  footpathSlabs(kit, ground, physics);

  // The main gate as photographed (gateArea.ts): stone pillars, slate canopy, LED board, blue leaves.
  const gate = mainGate(group, ground, physics);
  // The guards' posts. Gate Mama: just inside the main gate, by the guard room's face, watching the road
  // (clear of the spot the story gives Mama there). Hostel Mama: beside the Hostel Guard Room's door
  // (the doorway itself is the night guard's in the story), on the side clear of walls and the road.
  GUARD_POSTS.length = 0;
  {
    const s = GATE_SITE;
    const ox = s.x - s.ax * (s.guard - 0.8) + s.ix * 1.6;
    const oz = s.z - s.az * (s.guard - 0.8) + s.iz * 1.6;
    let x = ox;
    let z = oz;
    // Too near Mama's spot (the two would stand shoulder to shoulder, like one guard twice): the nearest spot round
    // the post that is 3.5 m from it, still inside the gate, beside the road through it and outside the guard room.
    const clearOfMama = (px: number, pz: number) => Math.hypot(px - BY_GUARD_ROOM[0], pz - BY_GUARD_ROOM[1]) >= 3.5;
    // Clear of the gate's leaves where they stand open, along the road's edges from each pillar about `span` into
    // campus (since the far pillar moved to the road's edge, that leaf swings in where he used to stand).
    const fx = Math.sin(gate.heading);
    const fz = Math.cos(gate.heading);
    const clearOfLeaves = (px: number, pz: number) => {
      const across = Math.abs((px - gate.x) * fz - (pz - gate.z) * fx);
      const inward = (px - gate.x) * fx + (pz - gate.z) * fz;
      return inward > gate.span + 0.4 || Math.abs(across - (gate.span - 0.45)) > 0.75;
    };
    if (!clearOfMama(x, z) || !clearOfLeaves(x, z)) {
      search: for (let r = 1; r <= 5; r += 0.5) {
        for (let k = 0; k < 16; k += 1) {
          const px = ox + Math.sin((k / 16) * Math.PI * 2) * r;
          const pz = oz + Math.cos((k / 16) * Math.PI * 2) * r;
          const along = (px - s.x) * s.ax + (pz - s.z) * s.az;
          const inward = (px - s.x) * s.ix + (pz - s.z) * s.iz;
          if (inward < 1 || Math.abs(along) < s.guard - 1.2 || buildingContaining(px, pz) || !clearOfMama(px, pz) || !clearOfLeaves(px, pz)) continue;
          x = px;
          z = pz;
          break search;
        }
      }
    }
    GUARD_POSTS.push({ id: 'gate', name: 'Gate Mama', role: 'Main gate guard', x, z, facing: Math.atan2(s.ax * 0.8 - s.ix * 0.6, s.az * 0.8 - s.iz * 0.6) });
  }
  const hostelRoom = DATA.buildings.find((b) => b.name === 'Hostel Guard Room');
  const he = hostelRoom ? entrances.get(hostelRoom) : undefined;
  if (he) {
    const fx = Math.sin(he.facing), fz = Math.cos(he.facing);
    const lx = -fz, lz = fx;
    const spots = [1, -1].map((sd) => [he.doorX + fx * 2 + lx * 2.5 * sd, he.doorZ + fz * 2 + lz * 2.5 * sd] as Pt);
    const ok = (p: Pt) => {
      const c = !buildingContaining(p[0], p[1]) && clearOfWays(p[0], p[1], 0.4);
      return !!c && Math.hypot(c[0] - p[0], c[1] - p[1]) < 0.5;
    };
    const spot = spots.find(ok) ?? spots[0];
    GUARD_POSTS.push({ id: 'hostel', name: 'Hostel Mama', role: 'Hostel guard', x: spot[0], z: spot[1], facing: he.facing });
  }
  // A mechanic outside each campus workshop: beside its main door, out of the way in, on open ground (off buildings,
  // roads and paths), half turned toward the doorway.
  WORK_POSTS.length = 0;
  for (const b of DATA.buildings) {
    if (!b.name || !/workshop|garage/i.test(b.name) || !pointInPoly(centroid(b.pts)[0], centroid(b.pts)[1], DATA.boundary)) continue;
    const e = entrances.get(b);
    if (!e) continue;
    const fx = Math.sin(e.facing), fz = Math.cos(e.facing);
    const lx = -fz, lz = fx;
    // Candidates either side of the door, best first: moved least off a path, then nearest the door.
    const spots: (WorkPost['spots'][number] & { score: number })[] = [];
    for (const side of [2.6, 3.0, 3.8, 4.6, 5.6]) {
      for (const out of [1.2, 1.8, 2.6, 3.4]) {
        for (const sd of [1, -1]) {
          const x = e.doorX + fx * out + lx * side * sd;
          const z = e.doorZ + fz * out + lz * side * sd;
          if (buildingContaining(x, z)) continue;
          const c = clearOfWays(x, z, 0.4);
          if (!c || buildingContaining(c[0], c[1])) continue;
          const moved = Math.hypot(c[0] - x, c[1] - z);
          // Not pushed back toward the doorway, nor far off the spot.
          const across = Math.abs((c[0] - e.doorX) * lx + (c[1] - e.doorZ) * lz);
          if (moved > 1.2 || across < 2.4) continue;
          spots.push({ x: c[0], z: c[1], facing: Math.atan2(fx - lx * sd * 0.6, fz - lz * sd * 0.6), score: moved * 4 + side * 0.3 + out * 0.2 });
        }
      }
    }
    spots.sort((p, q) => p.score - q.score);
    if (spots.length) WORK_POSTS.push({ building: b.name, spots: spots.map(({ x, z, facing }) => ({ x, z, facing })) });
  }
  streetPoles(kit, ground, physics);
  o.progress(0.55, 'Placing benches, lamps and statues');
  // TCC Park's photograph captions are partly in Devanagari, the plaque in Mukta: their faces first.
  await gardenFonts();
  let flag: THREE.Mesh | null = null;
  const benches: Pt[] = [];
  // The passage under a footbridge (between the two buildings it joins) stays clear: people walk through it.
  const inGap = (x: number, z: number) => BRIDGES.some((br) => {
    const [a, c] = br.ends;
    const L = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const ux = (c[0] - a[0]) / L;
    const uz = (c[1] - a[1]) / L;
    const mx = (a[0] + c[0]) / 2;
    const mz = (a[1] + c[1]) / 2;
    return Math.abs((x - mx) * ux + (z - mz) * uz) < L / 2 + 1.5 && Math.abs(-(x - mx) * uz + (z - mz) * ux) < 14;
  });
  /**
   * The campus flag out in front of the administration block: as photographed, on the east post of the campus
   * board before the gap between its halves (adminBuilding.ts), the pole rising through the post.
   */
  const adminFlagSpot = (): Pt | null => CAMPUS_FLAG;
  const posters: BoardSpot[] = [];
  for (const p of DATA.points) {
    if (Math.abs(p.x) > WORLD_HALF || Math.abs(p.z) > WORLD_HALF) continue;
    const y = ground.heightAt(p.x, p.z);
    switch (p.kind) {
      case 'bench': placeBench(kit, ground, physics, p.x, p.z, benches); break;
      case 'lamp': placeLamp(kit, ground, physics, p.x, p.z); break;
      case 'statue':
        if (/mithila/i.test(p.name ?? '') && tccGarden(ground)) tccPark(group, kit, ground, physics, preset.textureSize >= 1024 ? 2048 : 1024);
        else statue(group, kit, p.x, y, p.z, p.name ?? '', physics);
        break;
      case 'fountain': fountain(kit, p.x, y, p.z, physics, ground); break;
      case 'flagpole': {
        // The map has the campus flag between the Administration building's halves, where the bridge is: in front instead.
        const [fx, fz] = inGap(p.x, p.z) ? adminFlagSpot() ?? [p.x, p.z] : inDoorLane(p.x, p.z, 0.6) ? clearOfWays(p.x, p.z, 0.6) ?? [p.x, p.z] : [p.x, p.z];
        flag = flagpole(group, kit, fx, ground.heightAt(fx, fz), fz, physics);
        break;
      }
      case 'board': {
        // The unnamed boards along the gate road are its flex posters (as filmed): drawn together below.
        const poster = !p.name ? gatePoster(p.x, p.z) : null;
        if (poster) {
          posters.push(poster);
          break;
        }
        // Not in front of a walk-in doorway (moved aside like a pole if it would be).
        const [bx, bz] = inDoorLane(p.x, p.z, 1.2) ? clearOfWays(p.x, p.z, 0.9) ?? [p.x, p.z] : [p.x, p.z];
        board(group, kit, bx, ground.heightAt(bx, bz), bz, pathAngle(bx, bz), physics);
        break;
      }
      case 'bin': {
        // The campus's green bins with yellow flip lids, as filmed, turned to face the nearest way.
        const spot = clearOfWays(p.x, p.z, 0.35) ?? [p.x, p.z];
        campusBin(kit, physics, spot[0], ground.heightAt(spot[0], spot[1]), spot[1], pathAngle(spot[0], spot[1]));
        break;
      }
      case 'tap': tap(kit, p.x, y, p.z); break;
      case 'watertower': waterTower(kit, p.x, y, p.z, physics, p.h, p.r); break;
      default: break;
    }
  }
  // The gate road's posters and the campus map board facing the way in (streetFurniture.ts): one textured mesh.
  gateRoadBoards(group, kit, physics, ground, posters, campusMapSpot(), {
    boundary: DATA.boundary,
    buildings: DATA.buildings.filter((b) => b.inside).map((b) => b.pts),
    roads: DATA.lines.filter((l) => !l.area && l.pts.length > 1 && /^(service|residential|unclassified|tertiary)$/.test(l.kind)).map((l) => ({ pts: l.pts, w: l.w })),
  }, preset.textureSize >= 1024 ? 2048 : 1024, wallBanners());
  if (!flag) {
    // The campus flag in front of the administration block.
    const at = adminFlagSpot();
    if (at) flag = flagpole(group, kit, at[0], ground.heightAt(at[0], at[1]), at[1], physics);
  }
  // One set of goals per field: a ground with a soccer pitch mapped inside it (the WRC Ground) leaves
  // the goals to the pitch, whose outline is the real one; both would make two overlapping pairs.
  const soccerPitches = DATA.areas.filter((a) => a.kind === 'pitch' && (a.sport ?? '').split(';')[0] === 'soccer');
  for (const a of DATA.areas) {
    if (a.kind !== 'pitch' && a.kind !== 'ground') continue;
    if (a.kind === 'ground' && soccerPitches.some((p) => pointInPoly(...centroid(p.pts), a.pts))) continue;
    sports(kit, ground, physics, a.pts, (a.sport ?? '').split(';')[0], a.kind);
  }
  // Courts with ball games that fly (tennis, futsal) are fenced in chain-link, with a gate in
  // the middle of each long side so players can walk in.
  for (const a of DATA.areas) {
    const sp = (a.sport ?? '').split(';')[0];
    if (a.kind !== 'pitch' || !['tennis', 'futsal'].includes(sp)) continue;
    const ring = [...a.pts, a.pts[0]];
    const sides = ring.slice(0, -1).map((p, i) => {
      const q = ring[i + 1];
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      return { len, x: (p[0] + q[0]) / 2, z: (p[1] + q[1]) / 2, dx: (q[0] - p[0]) / len, dz: (q[1] - p[1]) / len };
    });
    const long = [...sides].sort((s, t) => t.len - s.len).slice(0, 2);
    linearBarrier(kit, ground, physics, ring, 'fence', long.map((s) => ({ x: s.x, z: s.z, r: 1.7 })), panels, 3.2);
    // Gate posts either side of each opening.
    for (const s of long) {
      for (const k of [-1.6, 1.6]) {
        const x = s.x + s.dx * k;
        const z = s.z + s.dz * k;
        kit.cyl('green', 0.07, 3.3, x, ground.heightAt(x, z), z, 8);
      }
    }
  }
  panels.grill.build(group, grillTexture(), 'boundary-grill');
  panels.chain.build(group, chainTexture(), 'chain-link');
  // Rooftop water tanks on the town's flat-roofed houses.
  for (const f of footprints) {
    if (f.b.inside || f.b.roofShape === 'pitched' || polyArea(f.b.pts) === 0) continue;
    if (hash2(f.top * 13, f.floor * 7, 3) > 0.55) continue;
    const [cx, cz] = centroid(f.b.pts);
    if (!pointInPoly(cx, cz, f.b.pts)) continue;
    kit.cyl('tank', 0.65, 1.3, cx + 1, f.top + 0.9, cz, 12);
  }
  // ------------------------------------------------------------------ outdoor props
  campusProps({
    put, ground, physics, footprints, walkIn, kit, ownDoors: backDoors.filter((d) => d.label), group,
    // (The underside only sees the ground and the tables: as a full metal it mirrored their dark and read black.)
    tin: { top: await surfaceMaterial('corrugated_iron', { color: '#6a98d4', metalness: 0.15 }), under: await surfaceMaterial('corrugated_iron', { metalness: 0.35 }) },
  });
  kit.build(group);
  await nextFrame();

  // ------------------------------------------------------------------ trees
  o.progress(0.65, 'Planting trees');
  const crowns: { x: number; z: number; r: number }[] = [];
  const walkInWalls = footprints.filter((f) => f.b.inside && polyArea(f.b.pts) !== 0).map((f) => ({ pts: f.b.pts, top: f.top }));
  const updateTrees = plantTrees(group, o, ground, physics, await treesLoading, crowns, walkInWalls);
  // Leaf litter under them, into the bare-ground mask.
  paintLeaves(earthMask.image.data as Uint8Array, maskSize, crowns);
  earthMask.needsUpdate = true;
  await nextFrame();

  // ------------------------------------------------------------------ backdrop
  o.progress(0.9, 'Lifting the Annapurnas');
  const backdrop = mountains();

  /** Steps (x, z) sideways out of any walk-in doorway's way in. */
  const awayFromDoors = (x: number, z: number): [number, number] => {
    for (const d of doorLanes) {
      const fx = Math.sin(d.facing);
      const fz = Math.cos(d.facing);
      const along = (x - d.doorX) * fx + (z - d.doorZ) * fz;
      const lat = (x - d.doorX) * -fz + (z - d.doorZ) * fx;
      if (along < -0.5 || along > 4 || Math.abs(lat) >= 1.7) continue;
      const to = (lat < 0 ? -1 : 1) * 2;
      x += -fz * (to - lat);
      z += fx * (to - lat);
    }
    return [x, z];
  };
  return {
    group,
    backdrop,
    bindSky(horizon, zenith) {
      BACKDROP_SKY.uHorizon.value = horizon;
      BACKDROP_SKY.uZenith.value = zenith;
    },
    setBackdropHaze(extra) {
      BACKDROP_SKY.uNightHaze.value = extra;
    },
    mapCanvas,
    footprints,
    entrances,
    streetDoors: backDoors.filter((d) => d.label),
    entranceFor,
    flag,
    gate,
    setLights(power: number, night: number, evening = 1) {
      setPropGlow(night * power);
      LIGHTS.uPower.value = power;
      LIGHTS.uNight.value = night;
      LIGHTS.uAllOn.value = evening;
      // The rooms' lamps after dark: full in the evening, dimmer late at night (fewer rooms lit).
      setInteriorPower(power, 1 - night, power * night * (0.4 + 0.6 * evening));
    },
    interiors,
    awayFromDoors,
    standClear(x: number, z: number): [number, number] {
      const [ax, az] = awayFromDoors(x, z);
      const [cx, cz] = clearOfBuildings(ax, az, 0.4, (px, pz) => inDoorLane(px, pz, 0.25));
      return [cx, cz];
    },
    boardSpot(x: number, z: number, facing: number, w: number, reach = 8): [number, number] | null {
      const lx = -Math.cos(facing);
      const lz = Math.sin(facing);
      const fx = Math.sin(facing);
      const fz = Math.cos(facing);
      const ok = (cx: number, cz: number): boolean => {
        // Its footprint (both ends and the middle, a little in front and behind) outside buildings and doorways.
        for (const s of [-w / 2 - 0.15, 0, w / 2 + 0.15]) {
          for (const d of [-0.35, 0.35]) {
            const px = cx + lx * s + fx * d;
            const pz = cz + lz * s + fz * d;
            if (buildingContaining(px, pz) || inDoorLane(px, pz, 0.3)) return false;
          }
        }
        // No tree's crown over the board (the leaves come down to about 2 m, the board's top is at 3.35).
        const a: Pt = [cx - lx * w / 2, cz - lz * w / 2];
        const b: Pt = [cx + lx * w / 2, cz + lz * w / 2];
        if (crowns.some((c) => segDist(c.x, c.z, a, b).d < c.r * 0.85 + 0.3)) return false;
        // Nothing solid through its volume: rays along it at four heights, in front of and behind its face, and
        // down onto where its posts and panel stand (steps, kerbs, walls the outlines miss).
        const gy = ground.heightAt(cx, cz);
        for (const h of [0.35, 1.2, 2.2, 3.2]) {
          for (const d of [-0.25, 0.25]) {
            const sx = cx - lx * (w / 2 + 0.2) + fx * d;
            const sz = cz - lz * (w / 2 + 0.2) + fz * d;
            if (physics.rayDistance(sx, gy + h, sz, lx, 0, lz, w + 0.4) !== null) return false;
          }
        }
        for (const s of [-w / 2, -w / 4, 0, w / 4, w / 2]) {
          const px = cx + lx * s;
          const pz = cz + lz * s;
          const top = physics.groundHeight(px, pz, gy + 3.6);
          if (top !== null && top > ground.heightAt(px, pz) + 0.15) return false;
        }
        return true;
      };
      for (let k = 0; k <= reach * 2; k += 1) {
        const s = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.5;
        if (ok(x + lx * s, z + lz * s)) return [x + lx * s, z + lz * s];
      }
      return null;
    },
    setWet(f: number, rain = 0) {
      RAIN.uWet.value = f;
      RAIN.uRain.value = rain;
      road.setWet(f);
      const g = groundMat;
      if (!g) return;
      // Damp, not mirror-like: a strong moon at grazing angles blows out anything glossier.
      g.roughness = 0.95 - 0.17 * f;
      g.color.setScalar(1 - 0.28 * f);
    },
    update(t: number, camera: THREE.Camera) {
      LIGHTS.uLitTime.value = t;
      backdrop.position.set(camera.position.x, 0, camera.position.z);
      interiors.update(camera.position);
      updateTrees(camera);
      for (const f of fields.values()) f.update(camera.position);
      if (flag) {
        const pos = flag.geometry.getAttribute('position') as THREE.BufferAttribute;
        const base = flag.userData.base as Float32Array;
        for (let i = 0; i < pos.count; i += 1) {
          const u = base[i * 3];
          pos.setZ(i, Math.sin(u * 3.2 - t * 5.5) * 0.12 * u + Math.sin(u * 7 - t * 9) * 0.03 * u);
        }
        pos.needsUpdate = true;
      }
    },
  };
}

/**
 * Merges a group's untextured child meshes that look the same (colour, roughness, shadows) into one mesh each. The
 * entrances are a few hundred separate steps, doors and frames otherwise: a draw call each, twice with shadows.
 */
/**
 * Meshes that share one material object (textured or not: the door timber, the frames) merged into one mesh per
 * material. mergeUntextured leaves textured parts alone, and the campus's doors were then some 60 separate boxes
 * in every frame's shadow map, each its own draw call.
 */
function mergeSameMaterial(group: THREE.Group): void {
  const byMat = new Map<string, THREE.Mesh[]>();
  for (const child of group.children) {
    if (!(child instanceof THREE.Mesh) || Array.isArray(child.material) || (child as THREE.Mesh & { isInstancedMesh?: boolean }).isInstancedMesh) continue;
    if (!child.castShadow || !child.receiveShadow || child.material.transparent) continue;
    const key = `${child.material.uuid}|${child.layers.mask}`;
    const list = byMat.get(key) ?? [];
    list.push(child);
    byMat.set(key, list);
  }
  for (const meshes of byMat.values()) {
    const mat = meshes[0].material as THREE.Material;
    if (meshes.length < 2) continue;
    const geos = meshes.map((mesh) => {
      mesh.updateMatrix();
      return mesh.geometry.clone().applyMatrix4(mesh.matrix);
    });
    const geo = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!geo) continue;
    const merged = new THREE.Mesh(geo, mat);
    merged.castShadow = true;
    merged.receiveShadow = true;
    merged.layers.mask = meshes[0].layers.mask;
    for (const mesh of meshes) {
      group.remove(mesh);
      mesh.geometry.dispose();
    }
    group.add(merged);
  }
}

/** Signboards cast their shadows from plain boxes drawn only into shadow maps (never seen). */
const SIGN_SHADOW = new THREE.MeshBasicMaterial({ colorWrite: false });

function mergeUntextured(group: THREE.Group): void {
  const byKey = new Map<string, { mat: THREE.MeshStandardMaterial; meshes: THREE.Mesh[] }>();
  for (const child of group.children) {
    if (!(child instanceof THREE.Mesh) || Array.isArray(child.material)) continue;
    const m = child.material as THREE.MeshStandardMaterial;
    if (!m.isMeshStandardMaterial || m.map || m.transparent) continue;
    const key = `${m.color.getHexString()}|${m.roughness}|${m.metalness}|${child.castShadow}|${child.receiveShadow}`;
    const e = byKey.get(key) ?? { mat: m, meshes: [] };
    e.meshes.push(child);
    byKey.set(key, e);
  }
  for (const { mat, meshes } of byKey.values()) {
    if (meshes.length < 2) continue;
    const geos = meshes.map((mesh) => {
      mesh.updateMatrix();
      return mesh.geometry.clone().applyMatrix4(mesh.matrix);
    });
    const geo = mergeGeometries(geos, false);
    for (const g of geos) g.dispose();
    if (!geo) continue;
    const merged = new THREE.Mesh(geo, mat);
    merged.castShadow = meshes[0].castShadow;
    merged.receiveShadow = meshes[0].receiveShadow;
    for (const mesh of meshes) {
      group.remove(mesh);
      mesh.geometry.dispose();
    }
    group.add(merged);
  }
}

function nextFrame(): Promise<void> {
  return new Promise((r) => requestAnimationFrame(() => r()));
}

function signName(n: string): string {
  return n.replace('Addministrative', 'Administration Block').replace('Maintainance', 'Maintenance');
}

// ==================================================================== ground meshes

function groundMesh(g: CampusGround, tex: THREE.Texture, detail: THREE.Texture): THREE.Mesh {
  const n = g.n;
  const pos = new Float32Array(n * n * 3);
  const uv = new Float32Array(n * n * 2);
  for (let zi = 0; zi < n; zi += 1) {
    for (let xi = 0; xi < n; xi += 1) {
      const i = zi * n + xi;
      const x = g.origin + xi * g.cell;
      const z = g.origin + zi * g.cell;
      pos[i * 3] = x;
      pos[i * 3 + 1] = g.heights[i];
      pos[i * 3 + 2] = z;
      uv[i * 2] = xi / (n - 1);
      uv[i * 2 + 1] = 1 - zi / (n - 1);
    }
  }
  const idx: number[] = [];
  for (let zi = 0; zi < n - 1; zi += 1) {
    for (let xi = 0; xi < n - 1; xi += 1) {
      const a = zi * n + xi;
      const b = a + 1;
      const c = a + n;
      const d = c + 1;
      idx.push(a, c, b, b, c, d);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ map: tex, roughness: 0.95 });
  detailPatch(mat, detail, 1);
  const m = new THREE.Mesh(geo, mat);
  m.receiveShadow = true;
  m.name = 'ground';
  return m;
}

/** Terraced fields and hillside beyond the playable square, out to the fog. */
function outerGround(g: CampusGround, detail: THREE.Texture): THREE.Mesh {
  const R = 1500;
  const n = 81;
  const geo = new THREE.PlaneGeometry(R * 2, R * 2, n - 1, n - 1);
  geo.rotateX(-Math.PI / 2);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i += 1) {
    const x = pos.getX(i);
    const z = pos.getZ(i);
    const inner = Math.max(Math.abs(x), Math.abs(z)) < WORLD_HALF - 25;
    const out = Math.max(0, Math.hypot(x, z) - WORLD_HALF);
    let y = g.demAt(x, z) + Math.pow(out / 600, 2) * 40 * (0.6 + 0.4 * Math.sin(Math.atan2(z, x) * 3 + 1));
    if (inner) y -= 6;
    pos.setY(i, y);
    const f = hash2(Math.floor(x / 40), Math.floor(z / 30), 5);
    c.set(f > 0.66 ? '#7e7d4f' : f > 0.33 ? '#6b7f41' : '#4f6634');
    col[i * 3] = c.r;
    col[i * 3 + 1] = c.g;
    col[i * 3 + 2] = c.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 });
  detailPatch(mat, detail, 0.3);
  const m = new THREE.Mesh(geo, mat);
  m.receiveShadow = true;
  m.name = 'outer-ground';
  return m;
}

/**
 * The ground's surface mask as one texture: red, green and blue from `rgb` (asphalt, paving, courts),
 * alpha from `a` (grass). Packed by hand because a 2D canvas can't carry it: the canvas keeps colour
 * premultiplied by alpha, so a road with no grass under it would lose its red. Rows go bottom-up, as a
 * canvas texture is uploaded, so the mask lines up with the ground map's UVs.
 */
function packMask(rgb: HTMLCanvasElement, a: HTMLCanvasElement): THREE.DataTexture {
  const n = rgb.width;
  const s = rgb.getContext('2d')!.getImageData(0, 0, n, n).data;
  const g = a.getContext('2d')!.getImageData(0, 0, n, n).data;
  const out = new Uint8Array(n * n * 4);
  for (let y = 0; y < n; y += 1) {
    const from = y * n * 4;
    const to = (n - 1 - y) * n * 4;
    for (let x = 0; x < n * 4; x += 4) {
      out[to + x] = s[from + x];
      out[to + x + 1] = s[from + x + 1];
      out[to + x + 2] = s[from + x + 2];
      out[to + x + 3] = g[from + x];
    }
  }
  const t = new THREE.DataTexture(out, n, n, THREE.RGBAFormat);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

/** Breaks up texture magnification with two octaves of world-space noise. */
function detailPatch(mat: THREE.MeshStandardMaterial, detail: THREE.Texture, strength: number): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.tDetail = { value: detail };
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec2 vDetailXZ;')
      .replace('#include <worldpos_vertex>', '#include <worldpos_vertex>\nvDetailXZ = (modelMatrix * vec4(transformed, 1.0)).xz;');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform sampler2D tDetail;\nvarying vec2 vDetailXZ;')
      .replace(
        '#include <map_fragment>',
        `#include <map_fragment>
        {
          float d1 = texture2D(tDetail, vDetailXZ * 0.42).r;
          float d2 = texture2D(tDetail, vDetailXZ * 0.061).g;
          float d3 = texture2D(tDetail, vDetailXZ * 0.0123).b;
          diffuseColor.rgb *= mix(1.0, 0.8 + 0.34 * d1 + (d2 - 0.5) * 0.3 + (d3 - 0.5) * 0.25, ${strength.toFixed(2)});
        }`,
      );
  };
  mat.customProgramCacheKey = () => `campus-detail-${strength}`;
}

function detailTexture(): THREE.Texture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(s, s);
  const rng = mulberry32(77);
  // Value noise per channel at different frequencies, tileable.
  const chan = (freq: number) => {
    const g = new Float32Array(freq * freq).map(() => rng());
    return (x: number, y: number) => {
      const fx = (x / s) * freq;
      const fy = (y / s) * freq;
      const ix = Math.floor(fx);
      const iy = Math.floor(fy);
      const tx = fx - ix;
      const ty = fy - iy;
      const at = (a: number, b: number) => g[((b + freq) % freq) * freq + ((a + freq) % freq)];
      const sx = tx * tx * (3 - 2 * tx);
      const sy = ty * ty * (3 - 2 * ty);
      return (at(ix, iy) * (1 - sx) + at(ix + 1, iy) * sx) * (1 - sy) + (at(ix, iy + 1) * (1 - sx) + at(ix + 1, iy + 1) * sx) * sy;
    };
  };
  const r1 = chan(64), r2 = chan(16), g1 = chan(8), g2 = chan(24), b1 = chan(4), b2 = chan(12);
  for (let y = 0; y < s; y += 1) {
    for (let x = 0; x < s; x += 1) {
      const i = (y * s + x) * 4;
      img.data[i] = (r1(x, y) * 0.6 + r2(x, y) * 0.4) * 255;
      img.data[i + 1] = (g1(x, y) * 0.6 + g2(x, y) * 0.4) * 255;
      img.data[i + 2] = (b1(x, y) * 0.6 + b2(x, y) * 0.4) * 255;
      img.data[i + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.NoColorSpace;
  return t;
}

// ==================================================================== building textures

/**
 * A bay of a block's wall, a storey high, with its window (frame, grille, glass), sill, hood and floor band.
 * The wall itself is plain white here: its paint is the vertex colour and its plaster the real texture layered
 * over it (worldTex in buildCampus). `see`: the panes are open (walk-in buildings, with real glass and a lit
 * interior behind). `inside`: the same bay from within, with only the frame and bars; its openings match the
 * outside face's exactly.
 */
function facadeTexture(see = false, inside = false): THREE.Texture {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, s, s);
  if (!inside) {
    ctx.fillStyle = 'rgba(0,0,0,0.10)';
    ctx.fillRect(0, s - 18, s, 18); // floor band (bottom of the storey)
    ctx.fillStyle = 'rgba(255,255,255,0.10)';
    ctx.fillRect(0, s - 21, s, 3);
  }
  const wx = 52, wy = 54, ww = 152, wh = 118;
  ctx.fillStyle = '#3b3328';
  ctx.fillRect(wx - 8, wy - 8, ww + 16, wh + 16);
  const g = ctx.createLinearGradient(wx, wy, wx + ww, wy + wh);
  g.addColorStop(0, '#4c5c66');
  g.addColorStop(0.45, '#2a333a');
  g.addColorStop(0.55, '#55656e');
  g.addColorStop(1, '#232b31');
  ctx.fillStyle = g;
  ctx.fillRect(wx, wy, ww, wh);
  ctx.fillStyle = '#3b3328';
  ctx.fillRect(wx + ww / 2 - 4, wy, 8, wh);
  ctx.fillRect(wx, wy + wh * 0.32, ww, 6);
  // Window grille, typical of Nepali campus blocks.
  ctx.strokeStyle = 'rgba(30,26,20,0.75)';
  ctx.lineWidth = 2;
  for (let x = wx + 12; x < wx + ww; x += 15) {
    ctx.beginPath();
    ctx.moveTo(x, wy);
    ctx.lineTo(x, wy + wh);
    ctx.stroke();
  }
  if (!inside) {
    ctx.fillStyle = 'rgba(0,0,0,0.25)';
    ctx.fillRect(wx - 14, wy + wh + 8, ww + 28, 8); // sill shadow
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.fillRect(wx - 14, wy + wh + 6, ww + 28, 4);
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    ctx.fillRect(wx - 12, wy - 22, ww + 24, 10); // chajja (window hood) shadow
    ctx.fillStyle = 'rgba(255,255,255,0.25)';
    ctx.fillRect(wx - 12, wy - 24, ww + 24, 4);
  }
  if (see) {
    const tr = Math.round(wh * 0.32);
    for (const [x0, x1] of [[wx, wx + ww / 2 - 4], [wx + ww / 2 + 4, wx + ww]]) {
      ctx.clearRect(x0, wy, x1 - x0, tr);
      ctx.clearRect(x0, wy + tr + 6, x1 - x0, wh - tr - 6);
    }
    ctx.fillStyle = '#2b261f';
    for (let x = wx + 19; x < wx + ww - 6; x += 19) if (Math.abs(x - (wx + ww / 2)) > 8) ctx.fillRect(x - 1.5, wy, 3, wh);
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

function shopTexture(): THREE.Texture {
  // Town houses: a smaller window in each bay. The wall is plain white (paint and plaster as facadeTexture's).
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const ctx = c.getContext('2d')!;
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, s, s);
  ctx.fillStyle = '#2f3438';
  ctx.fillRect(70, 70, 116, 100);
  ctx.fillStyle = '#6d5a3f';
  ctx.fillRect(62, 62, 132, 8);
  ctx.fillRect(62, 170, 132, 8);
  ctx.fillRect(62, 62, 8, 116);
  ctx.fillRect(186, 62, 8, 116);
  ctx.fillRect(124, 70, 6, 100);
  ctx.fillStyle = 'rgba(0,0,0,0.12)';
  ctx.fillRect(0, s - 14, s, 14);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

// ==================================================================== buildings

const PLINTH = new THREE.Color('#8c877c');
/** yellow_plaster's average colour (set from the texture in buildCampus): the wall colour of yellow town houses. */
const YELLOW_PLASTER = new THREE.Color('#8b784d');
const CEILING = new THREE.Color('#e8e4da');
const HOUSE_COLOURS = ['#efe9dc', '#f2e2c4', '#e9c9b5', '#dfe6e8', '#f0d9a8', '#e8d1d8', '#d6e3cf', '#f4efe6', '#e7b98b', '#cfd8e4'];

/** Builds a walk-in building's walls and inside (interior.ts) once its height and roof are known. */
type WalkInHook = (m: { storeys: number; storeyH: number; bay: number; roof: RoofInfo; wall: THREE.Color }) => EnterableBuild | null;

/** What buildings modelled from photographs (customExteriors.ts) get from buildCampus besides their own data. */
type ExteriorEnv = Pick<ExteriorCtx, 'group' | 'wallMaterial'>;

/** A mapped path that tunnels through the building (it keeps its passage instead of an interior). */
function tunnelled(b: BuildingData): boolean {
  return DATA.lines.some((l) => l.tunnel && l.pts.some((p) => pointInPoly(p[0], p[1], b.pts)));
}

/** How good a spot just outside a wall is for a walk-in building's main door (lower is better). */
function doorScore(b: BuildingData, ground: CampusGround, x: number, z: number): number {
  let s = nearestPathDist(x, z);
  const other = buildingAt(x, z);
  if (other && other !== b && pointInPoly(x, z, other.pts)) s += 100;
  if (ground.classAt(x, z) === CLS.building) s += 50;
  // Mapped steps meeting the wall: that is where the real door is.
  for (const l of DATA.lines) {
    if (l.kind !== 'steps' || l.pts.length < 2) continue;
    for (const p of [l.pts[0], l.pts[l.pts.length - 1]]) if (Math.hypot(p[0] - x, p[1] - z) < 4) s -= 15;
  }
  // The guard room at the main gate: the gate's pillar stands against its road end, right where
  // the door would go, and the gate leaf swings along it. Its door opens into campus instead.
  const g = GATE_SITE;
  if (b === g.room && (x - g.x) * g.ix + (z - g.z) * g.iz < 1.5) s += 200;
  return s + crowding(b, x, z);
}

let BOXES: { b: BuildingData; bb: [number, number, number, number] }[] | null = null;
/**
 * How hemmed in a spot outside a wall is by the buildings around (another one within 5 m): a door there opened
 * into a gap between two buildings (the 4 m between the Administration's halves), its steps, signboard and the
 * people waiting at it all squeezed into the alley.
 */
function crowding(b: BuildingData, x: number, z: number): number {
  BOXES ??= DATA.buildings.map((o) => {
    const xs = o.pts.map((p) => p[0]);
    const zs = o.pts.map((p) => p[1]);
    return { b: o, bb: [Math.min(...xs), Math.min(...zs), Math.max(...xs), Math.max(...zs)] as [number, number, number, number] };
  });
  const R = 5;
  let d = R;
  for (const { b: o, bb } of BOXES) {
    if (o === b || x < bb[0] - R || x > bb[2] + R || z < bb[1] - R || z > bb[3] + R) continue;
    for (let k = 0; k < o.pts.length; k += 1) d = Math.min(d, segDist(x, z, o.pts[k], o.pts[(k + 1) % o.pts.length]).d);
  }
  return (R - d) * 8;
}

function building(
  b: BuildingData, ground: CampusGround, B: Record<'facade' | 'see' | 'shop' | 'shopYellow' | 'plain' | 'flat' | 'tin' | 'inSee' | 'inSolid', GeoBuilder>, kit: Kit, physics: PhysicsWorld, rng: () => number,
  walkIn?: WalkInHook, env?: ExteriorEnv,
): { floor: number; top: number } | null {
  if (b.kind === 'temple') return temple(b, ground, kit, physics);
  const ext = env ? exteriorFor(b) : undefined;
  let pts = b.pts.slice();
  if (pts.length < 3) return null;
  let area = polyArea(pts);
  if (Math.abs(area) < 4) return null;
  if (area < 0) {
    pts = pts.reverse();
    area = -area;
  }
  let gmin = Infinity;
  let gsum = 0;
  for (const [x, z] of pts) {
    const h = ground.heightAt(x, z);
    gmin = Math.min(gmin, h);
    gsum += h;
  }
  // The building stands on its graded platform; the ground floor is raised on a
  // plinth (campus blocks more than town houses), as hillside buildings are here.
  const pad = ground.padLevel(b) ?? gsum / pts.length;
  let floor = pad + (b.inside ? 0.45 : 0.2);
  const y0 = Math.min(gmin, pad) - 0.6;
  const name = b.name ?? '';
  const small = area < 45;
  let storeys: number;
  if (b.levels) storeys = b.levels;
  else if (!b.inside) storeys = small ? 1 : 2 + Math.floor(hash2(pts[0][0], pts[0][1], 1) * 2.6);
  else if (/workshop|lab|garage|store|power|room|toilet|guard|parking|stationery|tennis/i.test(name) || b.kind === 'temple') storeys = 1;
  else if (area > 700) storeys = 3;
  else if (area > 220) storeys = 2;
  else storeys = 1;
  const workshop = b.inside && storeys === 1 && area > 60 && /workshop|lab|garage|store|power/i.test(name);
  const storeyH = b.height && b.levels ? b.height / b.levels : workshop ? 5 : STOREY;
  const height = b.height ?? storeys * storeyH;
  let top = floor + height;
  const wall = new THREE.Color(ext?.wall ?? b.wall ?? (b.inside ? '#f3eccf' : HOUSE_COLOURS[Math.floor(hash2(pts[0][0] * 3, pts[0][1], 2) * HOUSE_COLOURS.length)]));
  // Slight per-building variation so a row of cream blocks does not look cloned (drawn for every building, so the
  // others keep their shades whichever have paint of their own).
  const shade = (rng() - 0.5) * 0.05;
  if (!ext?.wall) {
    wall.offsetHSL(0, 0, shade);
    // Surveyed walls were photographed in shade on most sides: lift them back to their paint.
    if (b.scanned && b.wall) wall.multiplyScalar(1.15);
  }
  // A yellow town house: its walls with windows are yellow plaster as photographed (its average colour here;
  // the texture layer gives back the rest). Its plain walls and parapets take the same average colour.
  const yellow = !b.inside && isYellow(wall);
  if (yellow) wall.copy(YELLOW_PLASTER);
  const facade = b.inside ? B.facade : yellow ? B.shopYellow : B.shop;
  const bay = ext?.bay ?? (workshop ? 4.6 : b.inside ? 3.3 : 3.0);
  // Lit-window order (the aWind channel is free on buildings).
  const seed = glowSeed(b);

  // Roof: surveyed buildings keep the roof the drone saw; the rest are guessed from their use and size.
  const r = orientedRect(pts);
  const rectFill = area / (4 * r.hl * r.hw);
  const pitched = b.scanned
    ? b.roofShape === 'pitched' && rectFill > 0.75 && r.hw > 1.5
    : (b.roofShape === 'pitched' || workshop || (b.inside && storeys === 1 && area < 400)) && rectFill > 0.8 && r.hw > 1.5;

  // A mapped path tunnelling through a block of two or more storeys keeps its passage instead.
  if (walkIn && !(storeys >= 2 && tunnelled(b))) {
    // Storeys tall enough to stand in (the survey measures the eaves, often low on old blocks).
    const sH = Math.max(storeys > 1 ? 2.9 : pitched ? 2.5 : 2.8, storeyH);
    const W = r.hw + 0.55;
    let ridgeV = 0;
    if (b.scanned && b.roofRidge) {
      ridgeV = Math.max(-0.75, Math.min(0.75, (-(b.roofRidge[0] - r.cx) * Math.sin(r.angle) + (b.roofRidge[1] - r.cz) * Math.cos(r.angle)) / r.hw)) * r.hw;
    }
    const built = walkIn({
      storeys, storeyH: sH, bay, wall,
      roof: { pitched, gable: !!b.scanned && b.roofForm === 'gable', rise: b.roofRise !== undefined ? Math.min(W * 0.9, b.roofRise) : Math.min(3.2, W * 0.42), rect: r, ridgeV },
    });
    if (built) {
      floor = built.floor;
      top = built.top;
      if (!ext?.ownRoof) roofAndWings(b, B, pts, area, r, pitched, small, floor, top, storeyH, bay, seed, wall, facade, physics);
      ext?.build({ ...env!, b, pts, ground, physics, floor, top, storeys, storeyH: sH, bay, wall, rect: r, built });
      return { floor, top };
    }
  }

  // Walk-through passages (OSM tunnel paths under the building): an opening at
  // ground level in each wall the path crosses, plastered sides and a ceiling.
  const passH = Math.min(3.0, height - 0.6);
  const openings = new Map<number, { t0: number; t1: number; top: number }[]>();
  const passages: { p0: Pt; p1: Pt; ux: number; uz: number }[] = [];
  for (const l of DATA.lines) {
    if (!l.tunnel || l.pts.length < 2 || storeys < 2) continue;
    const s0 = l.pts[0];
    const s1 = l.pts[l.pts.length - 1];
    const ll = Math.hypot(s1[0] - s0[0], s1[1] - s0[1]);
    if (ll < 0.5) continue;
    const ux = (s1[0] - s0[0]) / ll;
    const uz = (s1[1] - s0[1]) / ll;
    // The mapped line can be a metre or two off: find the nearest parallel line
    // (shifted up to 5 m) that passes cleanly through the building, with open
    // ground at both ends, near where the path is mapped.
    const c0: Pt = [(s0[0] + s1[0]) / 2, (s0[1] + s1[1]) / 2];
    const qx = -uz;
    const qz = ux;
    let run: { a: number; b: number; shift: number } | null = null;
    for (let k = 0; k <= 20 && !run; k += 1) {
      const shift = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.5;
      const ins: boolean[] = [];
      for (let d = -25; d <= 25; d += 0.25) ins.push(pointInPoly(c0[0] + qx * shift + ux * d, c0[1] + qz * shift + uz * d, pts));
      // Runs of inside samples; keep the one nearest the mapped segment.
      let best: { a: number; b: number; gap: number } | null = null;
      for (let i = 0; i < ins.length; i += 1) {
        if (!ins[i] || (i > 0 && ins[i - 1])) continue;
        let j = i;
        while (j + 1 < ins.length && ins[j + 1]) j += 1;
        const da = -25 + i * 0.25;
        const db = -25 + j * 0.25;
        // Open at both ends, and not running far beyond where the path is mapped.
        const ok = i > 0 && j < ins.length - 1 && db - da <= 14 && da >= -ll / 2 - 2.5 && db <= ll / 2 + 2.5;
        const gap = Math.max(0, da - ll / 2, -ll / 2 - db);
        if (ok && gap < 2 && (!best || gap < best.gap)) best = { a: da, b: db, gap };
      }
      if (best) run = { a: best.a, b: best.b, shift };
    }
    if (!run) continue;
    const mid: Pt = [c0[0] + qx * run.shift + ux * (run.a + run.b) / 2, c0[1] + qz * run.shift + uz * (run.a + run.b) / 2];
    const far: [Pt, Pt] = [[mid[0] - ux * ((run.b - run.a) / 2 + 1), mid[1] - uz * ((run.b - run.a) / 2 + 1)], [mid[0] + ux * ((run.b - run.a) / 2 + 1), mid[1] + uz * ((run.b - run.a) / 2 + 1)]];
    let back: { i: number; p: Pt; d: number } | null = null;
    let fwd: { i: number; p: Pt; d: number } | null = null;
    for (let i = 0; i < pts.length; i += 1) {
      const p = intersect(far[0], far[1], pts[i], pts[(i + 1) % pts.length]);
      if (!p) continue;
      const d = (p[0] - mid[0]) * ux + (p[1] - mid[1]) * uz;
      if (d < 0 && (!back || -d < -back.d)) back = { i, p, d };
      if (d > 0 && (!fwd || d < fwd.d)) fwd = { i, p, d };
    }
    if (!back || !fwd) continue;
    for (const h of [back, fwd]) {
      const e0 = pts[h.i];
      const e1 = pts[(h.i + 1) % pts.length];
      const el = Math.hypot(e1[0] - e0[0], e1[1] - e0[1]);
      const sin = Math.abs((ux * (e1[1] - e0[1]) - uz * (e1[0] - e0[0])) / el);
      const t = Math.hypot(h.p[0] - e0[0], h.p[1] - e0[1]) / el;
      const dt = 1.3 / (el * Math.max(0.3, sin));
      const list = openings.get(h.i) ?? [];
      list.push({ t0: Math.max(0, t - dt), t1: Math.min(1, t + dt), top: pad + passH });
      openings.set(h.i, list);
    }
    passages.push({ p0: back.p, p1: fwd.p, ux, uz });
  }

  // A building with an exterior of its own (customExteriors.ts) may take its walls' faces too: the windowed ones
  // (u in bays, v in storeys) and the plain ones (u and v in thirds of a metre).
  const own = ext?.walls?.({ facade, see: B.see, plain: B.plain, inSee: B.inSee, inSolid: B.inSolid });
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const c = pts[(i + 1) % pts.length];
    const dx = c[0] - a[0];
    const dz = c[1] - a[1];
    const len = Math.hypot(dx, dz);
    if (len < 0.05) continue;
    const nx = dz / len;
    const nz = -dx / len;
    const n = new THREE.Vector3(nx, 0, nz);
    // (A small house with walls of its own still gets its windows: it was photographed with them.)
    const windows = len >= 2.6 && (!small || !!own);
    const target = windows ? own?.facade ?? facade : own?.plain ?? B.plain;
    const bays = windows ? Math.max(1, Math.round(len / bay)) : len / 3;
    const v1 = height / storeyH;
    // Pieces along the edge: full height, or above an opening.
    const cuts = (openings.get(i) ?? []).sort((p, q) => p.t0 - q.t0);
    const pieces: { t0: number; t1: number; bottom: number | null }[] = [];
    let at = 0;
    for (const o of cuts) {
      if (o.t0 > at) pieces.push({ t0: at, t1: o.t0, bottom: null });
      pieces.push({ t0: o.t0, t1: o.t1, bottom: o.top });
      at = o.t1;
    }
    if (at < 1) pieces.push({ t0: at, t1: 1, bottom: null });
    for (const pc of pieces) {
      const pa: Pt = [a[0] + dx * pc.t0, a[1] + dz * pc.t0];
      const pb: Pt = [a[0] + dx * pc.t1, a[1] + dz * pc.t1];
      const yb = pc.bottom ?? floor;
      const u0 = bays * pc.t0;
      const u1 = bays * pc.t1;
      const vb = windows ? (yb - floor) / storeyH : yb / 3;
      const gs = windows ? seed : 0;
      const ia = target.vert(new THREE.Vector3(pa[0], yb, pa[1]), n, u0, vb, 0.92, gs, wall);
      const ib = target.vert(new THREE.Vector3(pa[0], top, pa[1]), n, u0, windows ? v1 : top / 3, 1, gs, wall);
      const ic = target.vert(new THREE.Vector3(pb[0], top, pb[1]), n, u1, windows ? v1 : top / 3, 1, gs, wall);
      const id = target.vert(new THREE.Vector3(pb[0], yb, pb[1]), n, u1, vb, 0.92, gs, wall);
      target.quad(ia, ib, ic, id);
      const segLen = len * (pc.t1 - pc.t0);
      if (pc.bottom === null) {
        // Plinth: a darker stone band from below the ground up to the floor.
        const P0 = new THREE.Vector3(pa[0] + nx * 0.06, y0, pa[1] + nz * 0.06);
        const P1 = new THREE.Vector3(pa[0] + nx * 0.06, floor, pa[1] + nz * 0.06);
        const Q1 = new THREE.Vector3(pb[0] + nx * 0.06, floor, pb[1] + nz * 0.06);
        const Q0 = new THREE.Vector3(pb[0] + nx * 0.06, y0, pb[1] + nz * 0.06);
        B.plain.quad(
          B.plain.vert(P0, n, u0 * 3, y0 / 3, 0.85, 0, PLINTH), B.plain.vert(P1, n, u0 * 3, floor / 3, 1, 0, PLINTH),
          B.plain.vert(Q1, n, u0 * 3 + segLen / 3, floor / 3, 1, 0, PLINTH), B.plain.vert(Q0, n, u0 * 3 + segLen / 3, y0 / 3, 0.85, 0, PLINTH),
        );
      }
      // Collision: one thin box per wall piece.
      const cb = pc.bottom ?? y0;
      if (segLen > 0.3) {
        physics.tag(physics.addBox({
          x: (pa[0] + pb[0]) / 2 - nx * 0.25, y: (cb + top) / 2, z: (pa[1] + pb[1]) / 2 - nz * 0.25,
          hx: segLen / 2, hy: (top - cb) / 2, hz: 0.3, rotY: Math.atan2(-dz, dx),
        }), 'rock');
      }
    }
  }
  // Passage sides and ceiling.
  for (const ps of passages) {
    const len = Math.hypot(ps.p1[0] - ps.p0[0], ps.p1[1] - ps.p0[1]);
    const px = -ps.uz;
    const pz = ps.ux;
    const ry = Math.atan2(-ps.uz, ps.ux);
    for (const side of [-1, 1]) {
      const ox = px * 1.3 * side;
      const oz = pz * 1.3 * side;
      const inward = new THREE.Vector3(-px * side, 0, -pz * side);
      const q0 = new THREE.Vector3(ps.p0[0] + ox, pad - 0.2, ps.p0[1] + oz);
      const q1 = new THREE.Vector3(ps.p0[0] + ox, pad + passH, ps.p0[1] + oz);
      const q2 = new THREE.Vector3(ps.p1[0] + ox, pad + passH, ps.p1[1] + oz);
      const q3 = new THREE.Vector3(ps.p1[0] + ox, pad - 0.2, ps.p1[1] + oz);
      const verts = [q0, q1, q2, q3].map((v, k) => B.plain.vert(v, inward, (k >= 2 ? len : 0) / 3, v.y / 3, k % 3 === 0 ? 0.8 : 0.95, 0, wall));
      if (side > 0) B.plain.quad(verts[3], verts[2], verts[1], verts[0]);
      else B.plain.quad(verts[0], verts[1], verts[2], verts[3]);
      physics.tag(physics.addBox({ x: (ps.p0[0] + ps.p1[0]) / 2 + px * 1.42 * side, y: pad + passH / 2, z: (ps.p0[1] + ps.p1[1]) / 2 + pz * 1.42 * side, hx: len / 2, hy: passH / 2 + 0.2, hz: 0.12, rotY: ry }), 'rock');
    }
    const down = new THREE.Vector3(0, -1, 0);
    const corners = [[-1, 0], [1, 0], [1, 1], [-1, 1]].map(([s, t]) => {
      const bx = ps.p0[0] + (ps.p1[0] - ps.p0[0]) * t + px * 1.3 * s;
      const bz = ps.p0[1] + (ps.p1[1] - ps.p0[1]) * t + pz * 1.3 * s;
      return B.plain.vert(new THREE.Vector3(bx, pad + passH, bz), down, bx / 3, bz / 3, 0.9, 0, CEILING);
    });
    // Once, wound to face down (its normal) for the two-sided material: a second copy wound the other way
    // speckled with this one.
    B.plain.quad(corners[0], corners[3], corners[2], corners[1]);
  }

  if (!ext?.ownRoof) roofAndWings(b, B, pts, area, r, pitched, small, floor, top, storeyH, bay, seed, wall, facade, physics);
  ext?.build({ ...env!, b, pts, ground, physics, floor, top, storeys, storeyH, bay, wall, rect: r });
  return { floor, top };
}

/** A yellow wall (sRGB hue 36-65°, clearly coloured): town houses painted yellow get yellow plaster. */
function isYellow(c: THREE.Color): boolean {
  const s = { r: 0, g: 0, b: 0 };
  c.getRGB(s, THREE.SRGBColorSpace);
  const hi = Math.max(s.r, s.g, s.b);
  const lo = Math.min(s.r, s.g, s.b);
  if (hi - lo < 0.22 || hi !== s.r && hi !== s.g) return false;
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl, THREE.SRGBColorSpace);
  return hsl.h >= 36 / 360 && hsl.h <= 65 / 360;
}

/** The roof (pitched or flat with a parapet) and any taller surveyed wings standing on it. */
function roofAndWings(
  b: BuildingData, B: Record<'facade' | 'see' | 'shop' | 'shopYellow' | 'plain' | 'flat' | 'tin', GeoBuilder>, pts: Pt[], area: number,
  r: ReturnType<typeof orientedRect>, pitched: boolean, small: boolean, floor: number, top: number, storeyH: number, bay: number,
  seed: number, wall: THREE.Color, facade: GeoBuilder, physics: PhysicsWorld,
): void {
  void area;
  const roofCol = new THREE.Color(b.roof ?? (b.inside ? '#8a8c8c' : '#9a958c'));
  // The roof textures are already mid-grey: a mapped colour such as "grey" (≈0.25 linear)
  // multiplied on top would read almost black from above, so lift the tint toward white.
  // A surveyed colour is what the roof really looks like: only the texture's own darkening is undone.
  const shed = b.roofForm === 'shed';
  if (b.scanned && b.roof) roofCol.multiplyScalar(pitched || shed ? 12 : 9.5);
  else roofCol.lerp(new THREE.Color(1, 1, 1), pitched || shed ? 0.45 : 0.82);
  if (shed) {
    const covered = b.roofPts ?? pts;
    shedRoof(B.tin, B.plain, covered, top, b.roofRise ?? 1.5, b.roofRidge ?? centroid(covered), roofCol, wall);
    // Any part of the footprint the slope doesn't cover (a lower stair hall) gets a flat roof and its own parapet.
    if (b.roofPts) {
      flatRoof(B.flat, pts, top + 0.02, roofCol);
      parapetWhere(B.plain, pts, top, 0.6, wall, (mx, mz) => !pointInPoly(mx, mz, covered) && covered.every((c, k) => segDist(mx, mz, c, covered[(k + 1) % covered.length]).d > 0.1));
    }
  } else if (pitched) hipRoof(B.tin, r, top, roofCol, b.roofRise, b.scanned ? { gable: b.roofForm === 'gable', ridgeAt: b.roofRidge, endWall: { g: B.plain, col: wall } } : undefined);
  else {
    flatRoof(B.flat, pts, top + 0.02, roofCol);
    if (!small) parapet(B.plain, pts, top, b.inside ? 0.9 : 0.75, wall);
  }
  // Taller wings (surveyed): walls from this roof up to the wing's own, windows continuing the storeys below.
  for (const part of b.parts ?? []) {
    let pp = part.pts.slice();
    if (pp.length < 3) continue;
    if (polyArea(pp) < 0) pp = pp.reverse();
    const ptop = floor + part.height;
    if (ptop < top + 0.8) continue;
    for (let i = 0; i < pp.length; i += 1) {
      const a = pp[i];
      const c = pp[(i + 1) % pp.length];
      const dx = c[0] - a[0];
      const dz = c[1] - a[1];
      const len = Math.hypot(dx, dz);
      if (len < 0.05) continue;
      const n = new THREE.Vector3(dz / len, 0, -dx / len);
      const bays = Math.max(1, Math.round(len / bay));
      const vb = (top - floor) / storeyH;
      const vt = (ptop - floor) / storeyH;
      const ia = facade.vert(new THREE.Vector3(a[0], top, a[1]), n, 0, vb, 0.92, seed, wall);
      const ib = facade.vert(new THREE.Vector3(a[0], ptop, a[1]), n, 0, vt, 1, seed, wall);
      const ic = facade.vert(new THREE.Vector3(c[0], ptop, c[1]), n, bays, vt, 1, seed, wall);
      const id = facade.vert(new THREE.Vector3(c[0], top, c[1]), n, bays, vb, 0.92, seed, wall);
      facade.quad(ia, ib, ic, id);
      if (len > 0.3) {
        physics.tag(physics.addBox({
          x: (a[0] + c[0]) / 2 - (n.x * 0.25), y: (top + ptop) / 2, z: (a[1] + c[1]) / 2 - (n.z * 0.25),
          hx: len / 2, hy: (ptop - top) / 2, hz: 0.3, rotY: Math.atan2(-dz, dx),
        }), 'rock');
      }
    }
    flatRoof(B.flat, pp, ptop + 0.02, roofCol);
    parapet(B.plain, pp, ptop, b.inside ? 0.9 : 0.75, wall);
  }
}

/**
 * A shed (single-slope) metal roof over any outline: eaves at `top` on the low side, `rise` higher on the
 * side `highAt` lies toward, 0.5 m overhang all round (the plane carries on over it), a painted underside,
 * and walls closing the space between the wall tops and the slope on every side that rises.
 */
function shedRoof(tin: GeoBuilder, plain: GeoBuilder, poly: Pt[], top: number, rise: number, highAt: Pt, col: THREE.Color, wall: THREE.Color): void {
  const OVER = 0.5;
  const r = orientedRect(poly);
  const ca = Math.cos(r.angle);
  const sa = Math.sin(r.angle);
  // Which way it rises: along the rectangle's axis toward the high side.
  const hu = ((highAt[0] - r.cx) * ca + (highAt[1] - r.cz) * sa) / r.hl;
  const hv = (-(highAt[0] - r.cx) * sa + (highAt[1] - r.cz) * ca) / r.hw;
  const [dx, dz] = Math.abs(hu) >= Math.abs(hv) ? [ca * Math.sign(hu || 1), sa * Math.sign(hu || 1)] : [-sa * Math.sign(hv || 1), ca * Math.sign(hv || 1)];
  const sOf = (x: number, z: number) => x * dx + z * dz;
  const ss = poly.map(([x, z]) => sOf(x, z));
  const s0 = Math.min(...ss);
  const span = Math.max(0.5, Math.max(...ss) - s0);
  const k = rise / span;
  const yAt = (x: number, z: number) => top + (sOf(x, z) - s0) * k;
  // Outward normal of each edge (whatever the outline's winding).
  const outward = (i: number): [number, number] => {
    const a = poly[i];
    const c = poly[(i + 1) % poly.length];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]) || 1;
    let nx = (c[1] - a[1]) / len;
    let nz = -(c[0] - a[0]) / len;
    if (pointInPoly((a[0] + c[0]) / 2 + nx * 0.05, (a[1] + c[1]) / 2 + nz * 0.05, poly)) {
      nx = -nx;
      nz = -nz;
    }
    return [nx, nz];
  };
  const normals = poly.map((_, i) => outward(i));
  // The overhanging outline: each corner pushed out along its mitre.
  const outer: Pt[] = poly.map((p, i) => {
    const n1 = normals[(i - 1 + poly.length) % poly.length];
    const n2 = normals[i];
    const d = 1 + n1[0] * n2[0] + n1[1] * n2[1];
    const m = d > 0.2 ? OVER / d : OVER;
    return [p[0] + (n1[0] + n2[0]) * m, p[1] + (n1[1] + n2[1]) * m];
  });
  const up = new THREE.Vector3(-dx * k, 1, -dz * k).normalize();
  const down = up.clone().negate();
  const slope = Math.sqrt(1 + k * k);
  const contour = outer.map((p) => new THREE.Vector2(p[0], p[1]));
  const soffit = new THREE.Color(0.75, 0.73, 0.68);
  for (const [i0, i1, i2] of THREE.ShapeUtils.triangulateShape(contour, [])) {
    const ps = [i0, i1, i2].map((i) => new THREE.Vector3(outer[i][0], yAt(outer[i][0], outer[i][1]), outer[i][1]));
    const face = new THREE.Vector3().subVectors(ps[1], ps[0]).cross(new THREE.Vector3().subVectors(ps[2], ps[0]));
    const order = face.y > 0 ? [0, 1, 2] : [0, 2, 1];
    // Corrugations run down the slope: u across it, v along it, in metres (the sheet texture repeats every 1.1 m).
    const uv = (p: THREE.Vector3): [number, number] => [p.x * -dz + p.z * dx, (sOf(p.x, p.z) - s0) * slope];
    const top3 = order.map((o) => tin.vert(ps[o], up, ...uv(ps[o]), 1, 0, col));
    tin.tri(top3[0], top3[1], top3[2]);
    // The painted underside (seen under the eaves), a few centimetres below.
    const under = [...order].reverse().map((o) => plain.vert(ps[o].clone().setY(ps[o].y - 0.06), down, ps[o].x / 3, ps[o].z / 3, 0.8, 0, soffit));
    plain.tri(under[0], under[1], under[2]);
  }
  // Walls from the wall tops up to the slope, on every side where it has risen.
  for (let i = 0; i < poly.length; i += 1) {
    const a = poly[i];
    const c = poly[(i + 1) % poly.length];
    const ya = yAt(a[0], a[1]) - 0.06;
    const yc = yAt(c[0], c[1]) - 0.06;
    if (ya - top < 0.03 && yc - top < 0.03) continue;
    const [nx, nz] = normals[i];
    const n = new THREE.Vector3(nx, 0, nz);
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    const A0 = new THREE.Vector3(a[0], top, a[1]);
    const A1 = new THREE.Vector3(a[0], Math.max(top, ya), a[1]);
    const C1 = new THREE.Vector3(c[0], Math.max(top, yc), c[1]);
    const C0 = new THREE.Vector3(c[0], top, c[1]);
    const face = new THREE.Vector3().subVectors(A1, A0).cross(new THREE.Vector3().subVectors(C0, A0));
    // Front faces wind counter-clockwise seen from outside (as parapet() does).
    const quad = face.dot(n) > 0 ? [A0, A1, C1, C0] : [C0, C1, A1, A0];
    const ids = quad.map((p) => plain.vert(p, n, (p === A0 || p === A1 ? 0 : len) / 3, p.y / 3, p.y > top + 0.01 ? 1 : 0.92, 0, wall));
    plain.quad(ids[0], ids[1], ids[2], ids[3]);
  }
}

/** A parapet along the edges whose midpoints pass `keep` (part of a roof that has one). */
function parapetWhere(g: GeoBuilder, pts: Pt[], top: number, h: number, col: THREE.Color, keep: (x: number, z: number) => boolean): void {
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const c = pts[(i + 1) % pts.length];
    if (!keep((a[0] + c[0]) / 2, (a[1] + c[1]) / 2)) continue;
    parapet(g, [a, c], top, h, col);
  }
}

/**
 * The Saraswati temple as a typical small Nepali temple: a stepped brick plinth, a square brick
 * sanctum with a whitewashed band, a carved wooden door under a gilded torana, two tiers of
 * terracotta pagoda roof on carved struts, a gold gajur finial, and a temple bell at the steps.
 * It faces its paved approach (paint.ts `approaches`).
 */
function temple(b: BuildingData, ground: CampusGround, kit: Kit, physics: PhysicsWorld): { floor: number; top: number } {
  const r = orientedRect(b.pts);
  const [cx, cz] = [r.cx, r.cz];
  // The door faces the approach path: pick the side of the footprint that points most that way.
  const app = approaches().find((l) => Math.hypot(l.pts[0][0] - cx, l.pts[0][1] - cz) < 1);
  const want = app ? Math.atan2(app.pts[1][1] - cz, app.pts[1][0] - cx) : r.angle;
  let best = { score: -Infinity, ang: r.angle, half: r.hl, side: r.hw };
  for (let q = 0; q < 4; q += 1) {
    const ang = r.angle + (q * Math.PI) / 2;
    const score = Math.cos(ang - want);
    if (score > best.score) best = { score, ang, half: q % 2 ? r.hw : r.hl, side: q % 2 ? r.hl : r.hw };
  }
  const fx = Math.cos(best.ang), fz = Math.sin(best.ang);
  const lx = -fz, lz = fx;
  const ry = Math.atan2(fx, fz);
  /** World point `a` metres forward (towards the door) and `s` to the side of the centre. */
  const at = (a: number, s: number) => [cx + fx * a + lx * s, cz + fz * a + lz * s] as const;
  const g0 = ground.padLevel(b) ?? ground.heightAt(cx, cz);

  // Plinth: three stone tiers, each set back 0.4 m, each solid at the height you see (one block to the top
  // left you floating 0.6 m over the lower tiers).
  const tierH = 0.3;
  const depth = best.half * 2, width = best.side * 2;
  for (let t = 0; t < 3; t += 1) {
    const h = tierH + (t ? 0 : 0.4);
    const y = g0 - (t ? 0 : 0.4) + t * tierH;
    kit.box('stone', width - t * 0.8, h, depth - t * 0.8, cx, y, cz, ry);
    physics.addBox({ x: cx, y: y + h / 2, z: cz, hx: (width - t * 0.8) / 2, hy: h / 2, hz: (depth - t * 0.8) / 2, rotY: ry });
  }
  const floor = g0 + tierH * 3;
  // The stair: five 15 cm steps cut into the front of the plinth, from the top tier down past its foot. (Three
  // 30 cm steps were too steep to walk up: the player could not reach the door.)
  const rise = (floor - g0) / 6;
  const tread = 0.3;
  for (let i = 0; i < 5; i += 1) {
    const top = floor - rise * (i + 1);
    const [sx, sz] = at(best.half - 0.8 + tread * (i + 0.5), 0);
    kit.box('stone', 1.8, top - g0 + 0.2, tread, sx, g0 - 0.2, sz, ry);
    physics.addBox({ x: sx, y: (top + g0 - 0.2) / 2, z: sz, hx: 0.9, hy: (top - g0 + 0.2) / 2, hz: tread / 2, rotY: ry });
  }

  // Sanctum: a square brick cella towards the back, door to the front.
  const s = Math.max(2.4, Math.min(4, Math.min(width, depth) - 1.9));
  const back = Math.max(0, best.half - 0.8 - s / 2) * 0.5;
  const [scx, scz] = at(-back, 0);
  const wallH = 2.5;
  // Hollow: four brick walls with a real doorway in the front one, so you can walk in to the goddess.
  const tw = 0.3; // wall thickness
  const dw = 1.1; // doorway width
  const dh = 2.0; // doorway height
  const inner = s - tw * 2;
  const wall = (a: number, side: number, w: number, d: number, y0: number, h: number) => {
    const [wx, wz] = at(-back + a, side);
    kit.box('brick', w, h, d, wx, y0, wz, ry);
    physics.addBox({ x: wx, y: y0 + h / 2, z: wz, hx: w / 2, hy: h / 2, hz: d / 2, rotY: ry });
  };
  wall(-s / 2 + tw / 2, 0, s, tw, floor, wallH); // back
  for (const side of [-1, 1]) wall(0, side * (s / 2 - tw / 2), tw, inner, floor, wallH); // sides
  const jamb = (s - dw) / 2;
  for (const side of [-1, 1]) wall(s / 2 - tw / 2, side * (dw / 2 + jamb / 2), jamb, tw, floor, wallH); // front, beside the door
  wall(s / 2 - tw / 2, 0, dw, tw, floor + dh, wallH - dh); // over the door
  // Whitewashed band round the outside, a stone floor and a dark timber ceiling inside.
  for (const q of [0, 1, 2, 3]) {
    const yaw = ry + (q * Math.PI) / 2;
    const nx = Math.sin(yaw), nz = Math.cos(yaw);
    kit.box('white', s + 0.06, 0.28, 0.04, scx + nx * (s / 2 + 0.01), floor + wallH - 0.5, scz + nz * (s / 2 + 0.01), yaw);
  }
  kit.box('stone', inner, 0.03, inner, scx, floor, scz, ry);
  kit.box('wood', inner, 0.1, inner, scx, floor + wallH - 0.1, scz, ry);
  // Door: a carved wooden frame round the opening, a gilded torana over it.
  for (const side of [-1, 1]) kit.box('wood', 0.12, dh, tw + 0.06, ...at(-back + s / 2 - tw / 2, side * (dw / 2 + 0.06)), floor, ry);
  kit.box('wood', dw + 0.36, 0.14, tw + 0.06, ...at(-back + s / 2 - tw / 2, 0), floor + dh, ry);
  saraswati(kit, physics, (a, side) => at(-back + a, side), floor, ry, inner, s / 2 - tw);
  // The torana: a gilded half-disc standing over the door (a half cylinder turned to face forward, arch up).
  const [tx, tz] = at(-back + s / 2 + 0.09, 0);
  kit.add('gold', new THREE.CylinderGeometry(0.75, 0.75, 0.06, 18, 1, false, -Math.PI / 2, Math.PI), tx, floor + 2.05, tz, ry, -Math.PI / 2);

  // Roof tier 1: a broad pyramid on struts, eaves well past the walls.
  const roof1 = floor + wallH;
  const eave1 = s / 2 + 0.9;
  kit.add('tile', new THREE.ConeGeometry(eave1 * Math.SQRT2, 1.25, 4, 1).translate(0, 0.62, 0), scx, roof1, scz, ry + Math.PI / 4);
  // Carved struts (tunala): three on each face, leaning out from the wall to hold the eaves.
  for (let q = 0; q < 4; q += 1) {
    const yaw = ry + (q * Math.PI) / 2;
    const nx = Math.sin(yaw), nz = Math.cos(yaw);
    for (const t of [-0.35 * s, 0, 0.35 * s]) {
      const px = scx + nx * (s / 2 + 0.25) + Math.cos(yaw) * t;
      const pz = scz + nz * (s / 2 + 0.25) - Math.sin(yaw) * t;
      kit.add('wood', new THREE.BoxGeometry(0.1, 1.0, 0.12), px, roof1 - 0.45, pz, yaw, 0.55);
    }
  }
  // Upper drum and roof tier 2.
  const drum = s * 0.5;
  const roof1Top = roof1 + 0.75;
  kit.box('brick', drum, 0.8, drum, scx, roof1Top, scz, ry);
  const roof2 = roof1Top + 0.8;
  kit.add('tile', new THREE.ConeGeometry((drum / 2 + 0.6) * Math.SQRT2, 0.95, 4, 1).translate(0, 0.47, 0), scx, roof2, scz, ry + Math.PI / 4);
  // Gajur: a gold finial of stacked bell, ball and spike.
  const peak = roof2 + 0.85;
  kit.cyl('gold', 0.16, 0.25, scx, peak, scz, 10, 0.08);
  kit.add('gold', new THREE.SphereGeometry(0.17, 10, 8), scx, peak + 0.42, scz);
  kit.add('gold', new THREE.ConeGeometry(0.07, 0.45, 8).translate(0, 0.22, 0), scx, peak + 0.55, scz);

  // Temple bell on a wooden frame over the stair, high enough to walk under (you ring it on the way up).
  for (const side of [-1, 1]) {
    const [px, pz] = at(best.half + 0.2, side * 1.25);
    kit.box('wood', 0.12, 2.8, 0.12, px, g0, pz, ry);
  }
  const [bx, bz] = at(best.half + 0.2, 0);
  kit.box('wood', 2.6, 0.12, 0.14, bx, g0 + 2.8, bz, ry);
  kit.add('gold', new THREE.CylinderGeometry(0.09, 0.2, 0.32, 12).translate(0, -0.16, 0), bx, g0 + 2.75, bz);
  return { floor, top: peak + 1 };
}

/**
 * Goddess Saraswati inside the temple: a white marble murti seated on a red lotus, on a stone slab
 * table against the back wall, facing the door. Gold crown, halo and necklace; the veena across her
 * lap (her front hands play it); the back hands raised with a book and a mala; two butter lamps lit
 * on the slab. `at(a, side)` is a point `a` metres towards the door from the sanctum's centre;
 * `half` is the inner half-depth (centre to the inside of the back wall).
 */
function saraswati(
  kit: Kit, physics: PhysicsWorld, at: (a: number, side: number) => readonly [number, number],
  floor: number, ry: number, inner: number, half: number,
): void {
  // The slab: a dressed stone table, a red cloth over it.
  const slabW = Math.min(1.6, inner - 0.3);
  const slabD = 0.7;
  const slabH = 0.75;
  const slabA = -half + slabD / 2 + 0.05;
  const [sx, sz] = at(slabA, 0);
  kit.box('stone', slabW, slabH - 0.08, slabD - 0.1, sx, floor, sz, ry);
  kit.box('stone', slabW + 0.08, 0.08, slabD + 0.04, sx, floor + slabH - 0.08, sz, ry);
  kit.box('red', slabW - 0.1, 0.02, slabD - 0.08, sx, floor + slabH, sz, ry);
  kit.box('red', slabW - 0.1, 0.36, 0.02, ...at(slabA + slabD / 2 - 0.02, 0), floor + slabH - 0.36, ry);
  physics.addBox({ x: sx, y: floor + slabH / 2, z: sz, hx: slabW / 2 + 0.04, hy: slabH / 2, hz: slabD / 2 + 0.02, rotY: ry });

  // The murti, built from her lotus up. P(a, side, h): forward, across (her left is +side), height.
  const y0 = floor + slabH + 0.02;
  const base = slabA - 0.04;
  const P = (a: number, side: number) => at(base + a, side);
  const put = (mat: KitMat, g: THREE.BufferGeometry, a: number, side: number, h: number, rx = 0, rz = 0) => {
    const [x, z] = P(a, side);
    kit.add(mat, g, x, y0 + h, z, ry, rx, rz);
  };
  // Lotus: a red cushion ringed with petals.
  put('red', new THREE.CylinderGeometry(0.3, 0.26, 0.1, 16), 0, 0, 0.05);
  for (let i = 0; i < 12; i += 1) {
    const t = (i / 12) * Math.PI * 2;
    put('red', new THREE.ConeGeometry(0.06, 0.16, 6), Math.cos(t) * 0.28, Math.sin(t) * 0.28, 0.1, Math.cos(t) * 0.5, Math.sin(t) * 0.5);
  }
  // Seated: sari falling over crossed legs, then the body, shoulders, neck and head.
  put('white', new THREE.CylinderGeometry(0.17, 0.3, 0.2, 16), 0, 0, 0.2);
  put('white', new THREE.BoxGeometry(0.5, 0.12, 0.34), 0.06, 0, 0.16);
  put('white', new THREE.CylinderGeometry(0.12, 0.15, 0.34, 12), -0.02, 0, 0.45);
  put('white', new THREE.BoxGeometry(0.3, 0.07, 0.15), -0.02, 0, 0.6);
  put('white', new THREE.CylinderGeometry(0.035, 0.04, 0.07, 8), -0.02, 0, 0.66);
  put('white', new THREE.SphereGeometry(0.085, 14, 10), -0.01, 0, 0.75);
  // Painted black hair: over the crown of the head and falling down her back.
  put('metal', new THREE.SphereGeometry(0.09, 14, 10, 0, Math.PI * 2, 0, Math.PI * 0.55).scale(1, 1, 1.05), -0.025, 0, 0.765);
  put('metal', new THREE.BoxGeometry(0.15, 0.3, 0.04), -0.1, 0, 0.58);
  // Crown, halo behind the head, necklace.
  put('gold', new THREE.CylinderGeometry(0.05, 0.075, 0.07, 10), -0.015, 0, 0.84);
  put('gold', new THREE.ConeGeometry(0.035, 0.1, 8), -0.015, 0, 0.92);
  put('gold', new THREE.TorusGeometry(0.17, 0.014, 6, 28), -0.1, 0, 0.76);
  put('gold', new THREE.TorusGeometry(0.075, 0.011, 6, 18), 0.0, 0, 0.6, Math.PI / 2);
  // Front arms reaching for the veena, back arms raised beside the halo.
  for (const side of [-1, 1]) {
    put('white', new THREE.CylinderGeometry(0.03, 0.035, 0.24, 8), 0.03, side * 0.17, 0.48, -0.5, side * 0.35);
    put('white', new THREE.CylinderGeometry(0.025, 0.03, 0.24, 8), -0.05, side * 0.2, 0.68, -0.2, side * 0.45);
  }
  // Veena across the lap: a long neck from the big gourd at her right knee up past her left shoulder.
  put('wood', new THREE.SphereGeometry(0.09, 12, 10), 0.16, -0.2, 0.24);
  put('wood', new THREE.SphereGeometry(0.06, 10, 8), 0.14, 0.24, 0.62);
  put('wood', new THREE.CylinderGeometry(0.022, 0.022, 0.62, 8), 0.15, 0.02, 0.43, 0, 0.83);
  // A book (the Vedas) and a mala in the raised hands.
  put('red', new THREE.BoxGeometry(0.06, 0.09, 0.03), -0.02, -0.3, 0.8);
  put('gold', new THREE.TorusGeometry(0.04, 0.008, 4, 14), -0.02, 0.3, 0.8);
  // Butter lamps lit on the slab's front corners.
  for (const side of [-1, 1]) {
    const [lx, lz] = at(slabA + slabD / 2 - 0.1, side * (slabW / 2 - 0.12));
    kit.cyl('gold', 0.05, 0.04, lx, floor + slabH + 0.02, lz, 10, 0.035);
    kit.add('light', new THREE.ConeGeometry(0.014, 0.05, 6), lx, floor + slabH + 0.085, lz);
  }
}

function flatRoof(g: GeoBuilder, pts: Pt[], y: number, col: THREE.Color): void {
  const contour = pts.map((p) => new THREE.Vector2(p[0], p[1]));
  const tris = THREE.ShapeUtils.triangulateShape(contour, []);
  const up = new THREE.Vector3(0, 1, 0);
  for (const [i0, i1, i2] of tris) {
    const p0 = contour[i0], p1 = contour[i1], p2 = contour[i2];
    const cross = (p1.x - p0.x) * (p2.y - p0.y) - (p1.y - p0.y) * (p2.x - p0.x);
    const order = cross < 0 ? [p0, p1, p2] : [p0, p2, p1];
    // UVs in metres (the concrete texture repeats every 3 m).
    const ids = order.map((p) => g.vert(new THREE.Vector3(p.x, y, p.y), up, p.x, p.y, 1, 0, col));
    g.tri(ids[0], ids[1], ids[2]);
  }
}

function parapet(g: GeoBuilder, pts: Pt[], top: number, h: number, col: THREE.Color): void {
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const c = pts[(i + 1) % pts.length];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (len < 0.05) continue;
    const n = new THREE.Vector3((c[1] - a[1]) / len, 0, -(c[0] - a[0]) / len);
    const ia = g.vert(new THREE.Vector3(a[0], top, a[1]), n, 0, 0, 0.9, 0, col);
    const ib = g.vert(new THREE.Vector3(a[0], top + h, a[1]), n, 0, h / 3, 1, 0, col);
    const ic = g.vert(new THREE.Vector3(c[0], top + h, c[1]), n, len / 3, h / 3, 1, 0, col);
    const id = g.vert(new THREE.Vector3(c[0], top, c[1]), n, len / 3, 0, 0.9, 0, col);
    g.quad(ia, ib, ic, id);
  }
}

/**
 * A pitched roof over the building's oriented rectangle, eaves at `top` with a 0.55 m overhang.
 * Hip (falls on all four sides) or gable (the ridge runs to the ends, closed by triangular end walls).
 * Surveyed roofs give the rise and, when off centre, a point on the ridge line (world x, z).
 */
function hipRoof(
  g: GeoBuilder, r: ReturnType<typeof orientedRect>, top: number, col: THREE.Color,
  surveyed?: number, opts?: { gable?: boolean; ridgeAt?: Pt; endWall?: { g: GeoBuilder; col: THREE.Color } },
): void {
  const L = r.hl + 0.55;
  const W = r.hw + 0.55;
  const rise = surveyed !== undefined ? Math.min(W * 0.9, surveyed) : Math.min(3.2, W * 0.42);
  const gable = !!opts?.gable;
  const ridge = gable ? L : Math.max(0, L - W);
  const ca = Math.cos(r.angle);
  const sa = Math.sin(r.angle);
  // Ridge across the width: where the survey saw it, else down the middle.
  let v0 = 0;
  if (opts?.ridgeAt) v0 = Math.max(-0.75, Math.min(0.75, (-(opts.ridgeAt[0] - r.cx) * sa + (opts.ridgeAt[1] - r.cz) * ca) / r.hw)) * r.hw;
  const P = (u: number, v: number, h: number) => new THREE.Vector3(r.cx + u * ca - v * sa, top + h, r.cz + u * sa + v * ca);
  const c00 = P(-L, -W, 0), c10 = P(L, -W, 0), c11 = P(L, W, 0), c01 = P(-L, W, 0);
  const r0 = P(-ridge, v0, rise), r1 = P(ridge, v0, rise);
  const face = (ps: THREE.Vector3[], uvs: [number, number][], into = g, c = col) => {
    const n = new THREE.Vector3().subVectors(ps[1], ps[0]).cross(new THREE.Vector3().subVectors(ps[2], ps[0])).normalize();
    let order = ps.map((_, i) => i);
    if (n.y < 0) {
      n.negate();
      order = order.reverse();
    }
    const ids = order.map((i) => into.vert(ps[i], n, uvs[i][0], uvs[i][1], 1, 0, c));
    if (ids.length === 3) into.tri(ids[0], ids[1], ids[2]);
    else into.quad(ids[0], ids[1], ids[2], ids[3]);
  };
  // UVs in metres, u along the eaves and v up the slope: the corrugations run down it.
  const sA = Math.hypot(W + v0, rise);
  const sB = Math.hypot(W - v0, rise);
  face([c00, c10, r1, r0], [[-L, 0], [L, 0], [ridge, sA], [-ridge, sA]]);
  face([c11, c01, r0, r1], [[L, 0], [-L, 0], [-ridge, sB], [ridge, sB]]);
  if (!gable) {
    face([c10, c11, r1], [[-W, 0], [W, 0], [0, Math.max(sA, sB)]]);
    face([c01, c00, r0], [[-W, 0], [W, 0], [0, Math.max(sA, sB)]]);
    return;
  }
  // Gable ends: vertical triangles over the end walls, in the wall's colour.
  const ew = opts?.endWall;
  if (!ew) return;
  for (const s of [-1, 1]) {
    const u = s * r.hl;
    const a = P(u, -r.hw, 0), b = P(u, r.hw, 0);
    // Roof height above the wall line at the apex (the eaves overhang slightly below it).
    const apex = P(u, v0, rise);
    const n = new THREE.Vector3(ca * s, 0, sa * s);
    const ids = [a, b, apex].map((p, i) => ew.g.vert(p, n, i === 2 ? (v0 + r.hw) / 3 : i === 0 ? 0 : (2 * r.hw) / 3, i === 2 ? rise / 3 : 0, 1, 0, ew.col));
    // Once, wound to face along n: the material is two-sided and turns the normal for the inside. Drawn a second
    // time the other way round, the two copies fought for each pixel, lit differently: a speckle of bright dots
    // seen from inside.
    const facing = new THREE.Vector3().subVectors(b, a).cross(new THREE.Vector3().subVectors(apex, a)).dot(n);
    if (facing >= 0) ew.g.tri(ids[0], ids[1], ids[2]);
    else ew.g.tri(ids[0], ids[2], ids[1]);
  }
}

/** Picks the wall that faces the nearest path, and the spot in front of it. */
function findEntrance(b: BuildingData, ground: CampusGround, floor: number): Entrance {
  let pts = b.pts.slice();
  if (polyArea(pts) < 0) pts = pts.reverse();
  let best: Entrance | null = null;
  let bestScore = Infinity;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const c = pts[(i + 1) % pts.length];
    const len = Math.hypot(c[0] - a[0], c[1] - a[1]);
    if (len < 3) continue;
    const nx = (c[1] - a[1]) / len;
    const nz = -(c[0] - a[0]) / len;
    const mx = (a[0] + c[0]) / 2;
    const mz = (a[1] + c[1]) / 2;
    const qx = mx + nx * 3;
    const qz = mz + nz * 3;
    let score = nearestPathDist(qx, qz) - Math.min(len, 12) * 0.15 + crowding(b, qx, qz);
    const other = buildingAt(qx, qz);
    if (other && other !== b && pointInPoly(qx, qz, other.pts)) score += 100;
    if (ground.classAt(qx, qz) === CLS.building) score += 50;
    if (DATA.lines.some((l) => l.tunnel && l.pts.some((p, k) => k > 0 && segDist(mx, mz, l.pts[k - 1], p).d < 4))) score += 80;
    if (score < bestScore) {
      bestScore = score;
      best = { x: mx + nx * 2.4, z: mz + nz * 2.4, y: ground.heightAt(mx + nx * 2.4, mz + nz * 2.4), facing: Math.atan2(nx, nz), doorX: mx, doorZ: mz, building: b };
    }
  }
  if (!best) {
    const [cx, cz] = centroid(pts);
    best = { x: cx + 6, z: cz, y: ground.heightAt(cx + 6, cz), facing: Math.PI / 2, doorX: cx, doorZ: cz, building: b };
  }
  best.y = Math.max(best.y, floor - 1.5);
  return best;
}

let pathSegs: [Pt, Pt][] | null = null;
function nearestPath(x: number, z: number): { d: number; ang: number } {
  if (!pathSegs) {
    pathSegs = [];
    for (const l of DATA.lines) {
      if (!['footway', 'path', 'service', 'steps', 'pedestrian', 'residential', 'primary', 'track'].includes(l.kind)) continue;
      for (let i = 0; i < l.pts.length - 1; i += 1) pathSegs.push([l.pts[i], l.pts[i + 1]]);
    }
  }
  let d = Infinity;
  let ang = 0;
  for (const [a, b] of pathSegs) {
    if (Math.abs(a[0] - x) > 80 && Math.abs(b[0] - x) > 80) continue;
    const r = segDist(x, z, a, b);
    if (r.d < d) {
      d = r.d;
      ang = Math.atan2(b[1] - a[1], b[0] - a[0]);
    }
  }
  return { d, ang };
}
function nearestPathDist(x: number, z: number): number {
  return nearestPath(x, z).d;
}
/** Yaw that puts an object's long side parallel to the nearest path. */
function pathAngle(x: number, z: number): number {
  return -nearestPath(x, z).ang;
}

function addDoor(group: THREE.Group, e: Entrance, label: string, floor: number, physics: PhysicsWorld, ground: CampusGround, open = false): void {
  const yaw = e.facing;
  const fx = Math.sin(yaw);
  const fz = Math.cos(yaw);
  /** A box `w` wide, `h` tall and `d` deep, centred `out` metres out from the wall, `side` across and `up` above the floor. */
  const part = (mat: THREE.Material, w: number, h: number, d: number, out: number, side: number, up: number) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(e.doorX + fx * out - fz * side, floor + up, e.doorZ + fz * out + fx * side);
    m.rotation.y = yaw;
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  };
  if (!open) {
    // A closed double door (buildings without an interior), built rather than painted on: a timber frame
    // standing 6 cm proud of the wall, two leaves set 3 cm back in it, a dark gap between them, steel handles.
    const M = doorMats();
    part(M.gap, 1.72, 2.32, 0.02, 0.005, 0, 1.16);
    part(M.frame, 0.1, 2.42, 0.12, 0, -0.91, 1.21);
    part(M.frame, 0.1, 2.42, 0.12, 0, 0.91, 1.21);
    part(M.frame, 1.92, 0.1, 0.12, 0, 0, 2.37);
    for (const sd of [-1, 1]) {
      part(M.leaf, 0.84, 2.3, 0.05, 0.03, sd * 0.43, 1.15);
      // Raised panels and a handle at the meeting edge.
      part(M.panel, 0.62, 0.86, 0.02, 0.06, sd * 0.43, 1.66);
      part(M.panel, 0.62, 0.86, 0.02, 0.06, sd * 0.43, 0.62);
      part(M.handle, 0.03, 0.18, 0.05, 0.08, sd * 0.07, 1.05);
    }
  }
  // A building modelled from photographs may build its own way up to its main door (customExteriors.ts).
  const own = open ? exteriorFor(e.building)?.entrance : undefined;
  if (own && Math.hypot(e.doorX - own.doorX, e.doorZ - own.doorZ) < 0.5) {
    grandStairs(group, e, floor, physics, ground, true);
    e.x = own.wait[0];
    e.z = own.wait[1];
    e.y = ground.heightAt(e.x, e.z);
  } else if (!(open && grandStairs(group, e, floor, physics, ground))) doorSteps(group, e, floor, physics, ground);
  // (Its own board by the door instead: the library's.)
  if (!label || (own && exteriorFor(e.building)?.ownSign)) return;
  const tex = signTexture(
    [
      { text: 'IOE · PASHCHIMANCHAL CAMPUS', size: 30, weight: 600, color: '#f2d27a', gap: 8 },
      { text: label.toUpperCase(), size: label.length > 34 ? 38 : 50, weight: 700, color: '#ffffff' },
    ],
    { w: 1024, h: 200, bg: '#1d3f78', border: '#f2d27a' },
  );
  // The signboard: a 6 cm board on two brackets, the painted face out and dark edges.
  const edge = doorMats().signEdge;
  // Two draw ranges, not six: the box's five edge faces are put together, the painted face (+z) after them.
  const board = new THREE.BoxGeometry(4.4, 0.86, 0.06);
  const idx = Array.from(board.index!.array);
  board.setIndex([...idx.slice(0, 24), ...idx.slice(30, 36), ...idx.slice(24, 30)]);
  board.clearGroups();
  board.addGroup(0, 30, 0);
  board.addGroup(30, 6, 1);
  const sign = new THREE.Mesh(board, [edge, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 })]);
  sign.position.set(e.doorX + fx * 0.11, floor + 2.95, e.doorZ + fz * 0.11);
  sign.rotation.y = yaw;
  sign.receiveShadow = true;
  group.add(sign);
  // Its shadow: a plain box on the shadow-only layer, merged with every other sign's (mergeSameMaterial).
  const caster = new THREE.Mesh(new THREE.BoxGeometry(4.4, 0.86, 0.06), SIGN_SHADOW);
  caster.position.copy(sign.position);
  caster.rotation.y = yaw;
  caster.castShadow = true;
  caster.receiveShadow = true;
  caster.layers.set(SHADOW_ONLY_LAYER);
  group.add(caster);
  for (const sd of [-1.8, 1.8]) part(doorMats().handle, 0.05, 0.05, 0.1, 0.05, sd, 2.95);
}

/** Materials shared by every built door and signboard (so mergeUntextured joins them). */
let DOOR_MATS: Record<'gap' | 'frame' | 'leaf' | 'panel' | 'handle' | 'signEdge', THREE.MeshStandardMaterial> | null = null;
function doorMats(): NonNullable<typeof DOOR_MATS> {
  DOOR_MATS ??= {
    gap: new THREE.MeshStandardMaterial({ color: '#141210', roughness: 0.9 }),
    frame: new THREE.MeshStandardMaterial({ color: '#2b2722', roughness: 0.8 }),
    leaf: new THREE.MeshStandardMaterial({ color: '#4a3424', roughness: 0.7 }),
    panel: new THREE.MeshStandardMaterial({ color: '#56402e', roughness: 0.65 }),
    handle: new THREE.MeshStandardMaterial({ color: '#b9b4a8', roughness: 0.3, metalness: 0.85 }),
    signEdge: new THREE.MeshStandardMaterial({ color: '#16243c', roughness: 0.6 }),
  };
  return DOOR_MATS;
}

/** Mapped stairways that a walk-in entrance staircase has taken over (not drawn again on their own). */
const claimedSteps = new Set<object>();

type StairPart = 'stone' | 'nosing' | 'cheek' | 'coping' | 'rail';
/** Materials every entrance stair shares (so mergeUntextured joins them across entrances), for one set of surfaces. */
let STAIR_MATS: { surfaces: object; mats: Record<StairPart, THREE.MeshStandardMaterial> } | null = null;
function stairMats(): Record<StairPart, THREE.MeshStandardMaterial> {
  if (STAIR_MATS && STAIR_MATS.surfaces === KIT_SURFACES) return STAIR_MATS.mats;
  const m = (color: string, roughness: number, metalness: number, surface?: WorldTexOptions) => {
    const mat = new THREE.MeshStandardMaterial({ color, roughness, metalness });
    if (surface) worldTex(mat, surface);
    return mat;
  };
  const mats = {
    // Granite treads (world-mapped, so the merged steps keep their grain), dark anti-slip nosings,
    // plastered cheek walls with a concrete coping, painted steel rails.
    stone: m('#bab2a3', 0.78, 0, KIT_SURFACES.stone),
    nosing: m('#5d5952', 0.65, 0),
    cheek: m('#d8d0bf', 0.92, 0, KIT_SURFACES.white),
    coping: m('#9a9488', 0.7, 0, KIT_SURFACES.concrete),
    rail: m('#2a2e33', 0.35, 0.75),
  };
  STAIR_MATS = { surfaces: KIT_SURFACES, mats };
  return mats;
}

/**
 * An entrance stair in front of a door: a stone porch at floor level `porch` deep, then `n - 1` equal steps
 * (`n` rises of `drop / n`) running straight out from the wall to the ground, `lat0`..`lat1` across (metres to
 * either side of the door). Every step and the porch has a dark nosing. With `rails` (more than three steps,
 * as built entrances have them): plastered cheek walls with a coping, flat beside the porch then sloping with
 * the steps, and a steel handrail on posts along each. `bottom` is where the blocks start below ground.
 */
function entranceStair(
  group: THREE.Group, e: Entrance, floor: number, physics: PhysicsWorld,
  o: { lat0: number; lat1: number; porch: number; tread: number; n: number; drop: number; bottom: number; rails: boolean },
): void {
  const fx = Math.sin(e.facing);
  const fz = Math.cos(e.facing);
  // Lateral axis (forward × up), so (forward, up, lateral) is a right-handed frame.
  const lx = -fz;
  const lz = fx;
  const { lat0, lat1, porch, tread, n, drop, bottom, rails } = o;
  const W = lat1 - lat0;
  const lc = (lat0 + lat1) / 2;
  const rise = drop / n;
  const dFoot = porch + (n - 1) * tread;
  const P = (d: number, s: number): [number, number] => [e.doorX + fx * d + lx * s, e.doorZ + fz * d + lz * s];
  const geos = new Map<StairPart, THREE.BufferGeometry[]>();
  const put = (mat: StairPart, g: THREE.BufferGeometry) => {
    const list = geos.get(mat) ?? [];
    list.push(g.index ? g.toNonIndexed() : g);
    geos.set(mat, list);
  };
  /** A box centred `d` out from the door and `s` across, `len` long (outwards) and `wid` wide, tilted down by `pitch`. */
  const box = (mat: StairPart, d: number, s: number, y: number, len: number, wid: number, h: number, pitch = 0, solid = false) => {
    const g = new THREE.BoxGeometry(wid, h, len);
    if (pitch) g.rotateX(pitch);
    g.rotateY(e.facing);
    const [x, z] = P(d, s);
    g.translate(x, y, z);
    put(mat, g);
    if (solid) physics.addBox({ x, y, z, hx: wid / 2, hy: h / 2, hz: len / 2, rotY: e.facing });
  };
  const rod = (d: number, s: number, y: number, len: number, pitch: number, upright: boolean) => {
    const g = new THREE.CylinderGeometry(upright ? 0.022 : 0.026, upright ? 0.022 : 0.026, len, 10);
    if (!upright) g.rotateX(Math.PI / 2 + pitch);
    g.rotateY(e.facing);
    const [x, z] = P(d, s);
    g.translate(x, y, z);
    put('rail', g);
  };

  // Porch and steps (walkable boxes), each with a dark anti-slip nosing at its front edge.
  box('stone', porch / 2, lc, (floor + bottom) / 2, porch, W, floor - bottom, 0, true);
  box('nosing', porch - 0.045, lc, floor + 0.006, 0.07, W, 0.014);
  for (let k = 1; k < n; k += 1) {
    const top = floor - k * rise;
    const d0 = porch + (k - 1) * tread;
    box('stone', d0 + tread / 2, lc, (top + bottom) / 2, tread + 0.004, W, top - bottom, 0, true);
    box('nosing', d0 + tread - 0.045, lc, top + 0.006, 0.07, W, 0.014);
  }

  if (rails && n > 1) {
    // Cheek walls: flat beside the porch, then sloping with the steps, 30 cm above the nosings.
    const pitch = Math.atan2(drop - rise, dFoot - porch);
    const slopeLen = Math.hypot(dFoot - porch, drop - rise);
    const basis = new THREE.Matrix4().makeBasis(new THREE.Vector3(fx, 0, fz), new THREE.Vector3(0, 1, 0), new THREE.Vector3(lx, 0, lz));
    for (const s0 of [lat0 - 0.26, lat1]) {
      const sh = new THREE.Shape();
      sh.moveTo(0, bottom);
      sh.lineTo(dFoot + 0.12, bottom);
      sh.lineTo(dFoot + 0.12, floor - drop + rise + 0.3);
      sh.lineTo(porch, floor + 0.3);
      sh.lineTo(0, floor + 0.3);
      const g = new THREE.ExtrudeGeometry(sh, { depth: 0.26, bevelEnabled: false });
      const [x, z] = P(0, s0);
      g.applyMatrix4(new THREE.Matrix4().makeTranslation(x, 0, z).multiply(basis));
      put('cheek', g);
      const sc = s0 + 0.13;
      // Handrail 85 cm above the coping on posts, along the porch and down the steps.
      const railH = 0.85;
      const yAt = (d: number) => (d <= porch ? floor : floor - ((Math.min(d, dFoot) - porch) / (dFoot - porch)) * (drop - rise)) + 0.36;
      // Solid from the wall's foot up to the handrail's top, the porch in one box and then a box a tread long down
      // each step. (Solid only to the coping, the wall was a 30 cm step up from the porch, and from its top the player
      // walked off through the handrail; its sloped part had no collider at all.)
      const solid = (d0: number, d1: number, top: number) => {
        const [cx, cz] = P((d0 + d1) / 2, sc);
        physics.tag(physics.addBox({ x: cx, y: (top + bottom) / 2, z: cz, hx: 0.13, hy: (top - bottom) / 2, hz: (d1 - d0) / 2, rotY: e.facing }), 'rock');
      };
      solid(0, porch, yAt(0) + railH);
      for (let k = 1; k < n; k += 1) {
        const d0 = porch + (k - 1) * tread;
        solid(d0, k === n - 1 ? dFoot + 0.12 : d0 + tread, yAt(d0) + railH);
      }
      // Coping: flat over the porch, sloped over the steps, 2 cm proud of the wall each side.
      box('coping', porch / 2, sc, floor + 0.33, porch, 0.3, 0.06);
      const midD = (porch + dFoot) / 2;
      const midY = floor + 0.33 - (drop - rise) / 2;
      box('coping', midD, sc, midY, slopeLen + 0.06, 0.3, 0.06, pitch);
      box('coping', dFoot + 0.06, sc, floor - drop + rise + 0.33, 0.14, 0.3, 0.06);
      const posts = [0.25, porch];
      const nSlope = Math.max(1, Math.round((dFoot - porch) / 1.3));
      for (let k = 1; k <= nSlope; k += 1) posts.push(porch + ((dFoot - 0.05 - porch) * k) / nSlope);
      for (const d of posts) rod(d, sc, yAt(d) + railH / 2, railH, 0, true);
      rod((0.25 + porch) / 2, sc, floor + 0.36 + railH, porch - 0.25 + 0.05, 0, false);
      rod((porch + dFoot - 0.05) / 2, sc, (yAt(porch) + yAt(dFoot - 0.05)) / 2 + railH, Math.hypot(dFoot - 0.05 - porch, yAt(porch) - yAt(dFoot - 0.05)) + 0.05, pitch, false);
    }
  }
  const mats = stairMats();
  for (const [k, list] of geos) {
    const g = mergeGeometries(list, false);
    for (const x of list) x.dispose();
    if (!g) continue;
    const m = new THREE.Mesh(g, mats[k]);
    m.name = `entrance-stairs-${k}`;
    m.castShadow = true;
    m.receiveShadow = true;
    group.add(m);
  }
}

/** Lowest ground over a stair's footprint (and a little around it), for where its blocks start. */
function stairBottom(ground: CampusGround, e: Entrance, lat0: number, lat1: number, depth: number): number {
  const fx = Math.sin(e.facing);
  const fz = Math.cos(e.facing);
  let gMin = Infinity;
  for (let i = 0; i <= 4; i += 1) {
    for (let j = 0; j <= 4; j += 1) {
      const d = (depth * i) / 4;
      const s = lat0 - 0.3 + ((lat1 - lat0 + 0.6) * j) / 4;
      gMin = Math.min(gMin, ground.heightAt(e.doorX + fx * d - fz * s, e.doorZ + fz * d + fx * s));
    }
  }
  return gMin - 0.4;
}

/**
 * A walk-in building whose door has mapped stairways running out from it (the RIC has two side
 * by side): one wide staircase in their place, out to the stairways' far end. Returns false when no
 * mapped stairway meets the door.
 */
function grandStairs(group: THREE.Group, e: Entrance, floor: number, physics: PhysicsWorld, ground: CampusGround, claimOnly = false): boolean {
  const fx = Math.sin(e.facing);
  const fz = Math.cos(e.facing);
  const lx = -fz;
  const lz = fx;
  const along = (p: Pt) => (p[0] - e.doorX) * fx + (p[1] - e.doorZ) * fz;
  const side = (p: Pt) => (p[0] - e.doorX) * lx + (p[1] - e.doorZ) * lz;
  const found: { l: object; off: number; w: number; run: number }[] = [];
  for (const l of DATA.lines) {
    if (l.kind !== 'steps' || l.pts.length < 2) continue;
    const a = l.pts[0];
    const b = l.pts[l.pts.length - 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const [near, far] = along(a) < along(b) ? [a, b] : [b, a];
    if (len < 1 || Math.abs(along(far) - along(near)) / len < 0.85) continue;
    if (along(near) < -0.6 || along(near) > 2 || Math.abs(side(near)) > 4.5 || along(far) > 9) continue;
    found.push({ l, off: (side(near) + side(far)) / 2, w: l.w ?? 2.4, run: along(far) });
  }
  if (!found.length) return false;
  // (The building builds its own: the mapped stairways are only kept from being drawn again.)
  if (claimOnly) {
    for (const f of found) claimedSteps.add(f.l);
    return true;
  }
  const lat0 = Math.min(-1.7, ...found.map((f) => f.off - f.w / 2));
  const lat1 = Math.max(1.7, ...found.map((f) => f.off + f.w / 2));
  const lc = (lat0 + lat1) / 2;
  const run = Math.max(...found.map((f) => f.run));
  const footG = ground.heightAt(e.doorX + fx * (run + 0.25) + lx * lc, e.doorZ + fz * (run + 0.25) + lz * lc);
  const drop = floor - footG;
  if (drop < 0.3) return false;
  for (const f of found) claimedSteps.add(f.l);
  const n = Math.max(2, Math.ceil(drop / 0.16));
  const tread = Math.min(0.42, Math.max(0.3, (run - 1.6) / (n - 1)));
  const porch = Math.max(1.6, run - (n - 1) * tread);
  const dFoot = porch + (n - 1) * tread;
  entranceStair(group, e, floor, physics, { lat0, lat1, porch, tread, n, drop, bottom: Math.min(stairBottom(ground, e, lat0, lat1, dFoot), footG - 0.4), rails: true });
  // People wait on the ground at the foot of the steps, a little to one side. (On the porch beside the door they
  // stood in the cheek wall: anyone near a doorway's line is moved 2 m to the side of it, out of the way in.)
  const aside = lc + Math.max(0, Math.min(1.2, (lat1 - lat0) / 2 - 0.6));
  e.x = e.doorX + fx * (dFoot + 0.9) + lx * aside;
  e.z = e.doorZ + fz * (dFoot + 0.9) + lz * aside;
  e.y = ground.heightAt(e.x, e.z);
  return true;
}

/**
 * The stretch of wall a door is in, as lateral offsets from the door (to its left is +): the building's
 * outline edge nearest the door. Null when the door is not on an edge.
 */
function doorWall(e: Entrance): [number, number] | null {
  const pts = e.building.pts;
  let best: [Pt, Pt] | null = null;
  let bd = 0.6;
  for (let i = 0; i < pts.length; i += 1) {
    const a = pts[i];
    const b = pts[(i + 1) % pts.length];
    const d = segDist(e.doorX, e.doorZ, a, b).d;
    if (d < bd) {
      bd = d;
      best = [a, b];
    }
  }
  if (!best) return null;
  const lx = -Math.cos(e.facing);
  const lz = Math.sin(e.facing);
  const s = (p: Pt) => (p[0] - e.doorX) * lx + (p[1] - e.doorZ) * lz;
  return [Math.min(s(best[0]), s(best[1])), Math.max(s(best[0]), s(best[1]))];
}

/**
 * Entrance steps at any other door: a porch the width of the doorway and a little more, at floor level and
 * 1.4 m deep, then equal steps (at most 16 cm) straight out to wherever the ground is at their foot. Kept
 * within the wall the door is in (a small hut's porch no longer runs past its corner) and clear of the
 * building's other wings; cheek walls and handrails once there are more than three steps.
 */
function doorSteps(group: THREE.Group, e: Entrance, floor: number, physics: PhysicsWorld, ground: CampusGround): void {
  const fx = Math.sin(e.facing);
  const fz = Math.cos(e.facing);
  const lx = -fz;
  const lz = fx;
  const porch = 1.4;
  const tread = 0.3;
  // Across: 1.35 m either side of the door, inside the wall's ends (15 cm in).
  let lat0 = -1.35;
  let lat1 = 1.35;
  const wall = doorWall(e);
  if (wall) {
    lat0 = Math.max(lat0, wall[0] + 0.15);
    lat1 = Math.min(lat1, wall[1] - 0.15);
    if (lat1 - lat0 < 1.2) {
      // A narrow wall: the steps take what it has, at least 1.2 m, centred on it.
      const mid = (Math.max(wall[0], -1.35) + Math.min(wall[1], 1.35)) / 2;
      const half = Math.max(0.6, (wall[1] - wall[0]) / 2 - 0.1);
      lat0 = mid - Math.min(half, 0.6);
      lat1 = mid + Math.min(half, 0.6);
    }
  }
  const lc = (lat0 + lat1) / 2;
  const at = (d: number, s: number): Pt => [e.doorX + fx * d + lx * s, e.doorZ + fz * d + lz * s];
  // Rises: as many as the ground at their foot needs (the foot moves out with every step added).
  let n = 2;
  let footG = 0;
  for (let pass = 0; pass < 6; pass += 1) {
    footG = ground.heightAt(...at(porch + (n - 1) * tread + 0.25, lc));
    const want = Math.max(1, Math.ceil(Math.max(0, floor - footG) / 0.16));
    if (want === n) break;
    n = Math.min(16, want);
  }
  const drop = Math.max(0.12, floor - footG);
  const dFoot = porch + (n - 1) * tread;
  // Clear of the building's other wings (an L-shaped block): pull a side in while its far corner is indoors.
  for (const side of [0, 1]) {
    for (let k = 0; k < 6; k += 1) {
      const s = side ? lat1 + 0.3 : lat0 - 0.3;
      const [x, z] = at(dFoot, s);
      const [x2, z2] = at(porch * 0.5, s);
      if (!buildingContaining(x, z) && !buildingContaining(x2, z2)) break;
      if (lat1 - lat0 <= 1.3) break;
      if (side) lat1 -= 0.2;
      else lat0 += 0.2;
    }
  }
  entranceStair(group, e, floor, physics, { lat0, lat1, porch, tread, n, drop, bottom: stairBottom(ground, e, lat0, lat1, dFoot), rails: n > 4 });
}

// ==================================================================== kit: merged primitives

type KitMat = 'stone' | 'concrete' | 'metal' | 'white' | 'wood' | 'green' | 'bronze' | 'water' | 'red' | 'gold' | 'tank' | 'net' | 'light' | 'brick' | 'blue' | 'tile' | 'paintwall' | 'pillar' | 'kerb' | 'pavers' | 'aged' | 'terrace' | 'orange' | 'granite' | 'benchred' | 'agave' | 'galv' | 'yellow' | 'cream';

/**
 * Old exposed concrete, as on the campus water tank: rain running off every ledge leaves dark runs down the
 * upright faces, black-green algae grows on the tops of beams and ledges, the undersides stay damp and dark,
 * and the whole is weathered unevenly. The runs are read along the face from world x on faces turned toward x
 * and from z on those turned toward z, blended by the normal, so they run on round round the tank with no seam.
 */
const AGED_GLSL = /* glsl */ `
  float agWx = abs( wtNrm.x ) / max( 1e-3, abs( wtNrm.x ) + abs( wtNrm.z ) );
  float agY = vWtPos.y;
  // Runs about 8 cm wide and a few metres long, thicker and thinner along their length.
  float agRun = mix( wtNoise( vec2( vWtPos.x * 13.0, agY * 0.35 ) ), wtNoise( vec2( vWtPos.z * 13.0 + 17.0, agY * 0.35 ) ), agWx );
  float agLen = mix( wtNoise( vec2( vWtPos.x * 4.0 + 5.0, agY * 0.9 ) ), wtNoise( vec2( vWtPos.z * 4.0 + 9.0, agY * 0.9 ) ), agWx );
  // Broad damp stains a metre or two across, darker and a little green.
  float agStain = mix( wtNoise( vec2( vWtPos.x * 0.7, agY * 0.3 ) + 3.0 ), wtNoise( vec2( vWtPos.z * 0.7, agY * 0.3 ) + 8.0 ), agWx );
  float agSide = 1.0 - smoothstep( 0.5, 0.8, abs( wtNrm.y ) );
  // (Value noise seldom goes far from 0.5: the thresholds sit close to it so the runs and stains cover a good part of
  // the surface, as on the real tank, not a few faint flecks.)
  float agStreak = agSide * smoothstep( 0.45, 0.72, agRun ) * smoothstep( 0.25, 0.6, agLen );
  float agTop = smoothstep( 0.6, 0.9, wtNrm.y );
  float agUnder = smoothstep( 0.6, 0.9, - wtNrm.y );
  float agBlot = wtNoise( vWtPos.xz * 0.8 + agY * 0.4 );
  vec3 agC = diffuseColor.rgb * 0.86;
  agC = mix( agC, agC * vec3( 0.56, 0.6, 0.52 ), smoothstep( 0.38, 0.72, agStain ) * 0.9 );
  agC *= mix( 1.0, 0.42, agStreak );
  agC = mix( agC, agC * vec3( 0.38, 0.43, 0.34 ), agTop * ( 0.45 + 0.55 * agBlot ) );
  agC *= mix( 1.0, 0.7, agUnder );
  diffuseColor.rgb = agC;
  roughnessFactor = min( 1.0, roughnessFactor + 0.06 * agStreak );
`;

/** The stand's frame for TERRACE_GLSL (standTiers sets it): origin and axes of the terraces, then lower level, rise, tread depth and block length. */
const TERRACE = {
  uTerO: { value: new THREE.Vector2() }, uTerU: { value: new THREE.Vector2(1, 0) }, uTerV: { value: new THREE.Vector2(0, 1) },
  uTerDims: { value: new THREE.Vector4(0, 0.45, 0.8, 3) },
};
/**
 * The terraces as cast concrete seats out in the weather: each block a shade of its own and a dark joint
 * between blocks, the front edge of each seat worn paler, dirt and moss gathered at its back where it meets
 * the next riser, and on the risers a green-black line at their foot and rain runs down from the edge above.
 */
const TERRACE_GLSL = /* glsl */ `
  vec2 tp = vWtPos.xz - uTerO;
  float tu = dot( tp, uTerU );
  float tv = dot( tp, uTerV );
  float tLower = uTerDims.x;
  float tRise = uTerDims.y;
  float tDv = uTerDims.z;
  float tDu = uTerDims.w;
  vec3 tc = diffuseColor.rgb;
  vec2 tCell = vec2( floor( tu / tDu ), floor( ( vWtPos.y - tLower ) / tRise ) );
  tc *= 0.9 + 0.17 * wtHash( tCell + 4.7 );
  float tFu = fract( tu / tDu );
  float tJw = 0.014 / tDu;
  float tJ = 1.0 - smoothstep( tJw, tJw + fwidth( tu / tDu ) * 1.5, min( tFu, 1.0 - tFu ) );
  tc *= mix( 1.0, 0.5, tJ );
  float tTop = smoothstep( 0.7, 0.9, wtNrm.y );
  float tFace = smoothstep( 0.5, 0.8, - dot( wtNrm.xz, uTerV ) );
  float tN = wtNoise( vWtPos.xz * 1.7 );
  float tN2 = wtNoise( vec2( tu * 5.0, vWtPos.y * 0.9 ) + 11.0 );
  // Seats: paler at the front edge, dirt and moss at the back.
  float tFv = fract( tv / tDv );
  float tBack = smoothstep( 0.4, 1.0, tFv ) * ( 0.55 + 0.45 * tN );
  tc *= mix( 1.0, 1.08, tTop * ( 1.0 - smoothstep( 0.0, 0.12, tFv ) ) );
  tc = mix( tc, tc * vec3( 0.42, 0.44, 0.33 ), tTop * tBack );
  // Risers: a green-black line at the foot, rain runs down from the seat edge above.
  float tG = fract( ( vWtPos.y - tLower ) / tRise );
  float tFoot = ( 1.0 - smoothstep( 0.0, 0.45, tG ) ) * ( 0.6 + 0.4 * tN );
  float tRun = smoothstep( 0.46, 0.74, tN2 ) * smoothstep( 0.05, 0.9, tG );
  tc = mix( tc, tc * vec3( 0.42, 0.47, 0.36 ), tFace * tFoot );
  tc *= mix( 1.0, 0.58, tFace * tRun );
  // Old water marks over everything, a metre or two across.
  tc *= mix( 1.0, 0.74, smoothstep( 0.4, 0.75, wtNoise( vWtPos.xz * 0.45 + 2.0 ) ) );
  diffuseColor.rgb = tc;
`;

/** World-mapped surfaces for kit materials (set by buildCampus once the textures are in). */
let KIT_SURFACES: Partial<Record<KitMat, WorldTexOptions>> = {};

/** The campus's stone flags (stone_tiles_02 times this, linear): the darker grey the tour video shows them. */
const FLAG_TINT = new THREE.Color(0.66, 0.64, 0.6);
/** Kerb and footpath faces: rock_wall_14 greyed (its white mortar to the filmed grey, its stones cooler). */
const KERB_FACE_TINT = new THREE.Color(0.47, 0.56, 0.78);

const KIT_COLOURS: Record<KitMat, { color: string; roughness: number; metalness?: number; emissive?: string; transparent?: boolean; opacity?: number }> = {
  stone: { color: '#8f8a80', roughness: 0.92 },
  concrete: { color: '#aeaaa1', roughness: 0.9 },
  // The water tank's old concrete (grey, a little warm) and the terraces' (cooler).
  aged: { color: '#a29f96', roughness: 0.93 },
  terrace: { color: '#a19e96', roughness: 0.92 },
  metal: { color: '#3c3f42', roughness: 0.5, metalness: 0.6 },
  white: { color: '#e8e6df', roughness: 0.6 },
  wood: { color: '#6a4a30', roughness: 0.8 },
  green: { color: '#2f6b3c', roughness: 0.6 },
  bronze: { color: '#6b4f2e', roughness: 0.35, metalness: 0.85 },
  water: { color: '#3d6f84', roughness: 0.08, metalness: 0.1, transparent: true, opacity: 0.85 },
  red: { color: '#a8322a', roughness: 0.7 },
  gold: { color: '#c9a03a', roughness: 0.3, metalness: 0.9 },
  tank: { color: '#1d1f22', roughness: 0.5 },
  net: { color: '#e8e8e8', roughness: 0.8, transparent: true, opacity: 0.55 },
  light: { color: '#fff6dc', roughness: 0.4, emissive: '#5a5240' },
  brick: { color: '#9a5a44', roughness: 0.9 },
  // The IOE fountain's railing and basin, the emblem's triangle: the bright blue paint filmed.
  blue: { color: '#2f6fc0', roughness: 0.55 },
  // Terracotta roof tiles (the temple).
  tile: { color: '#4a2a20', roughness: 0.85 },
  // The campus boundary: cream-painted brick between red-painted pillars.
  paintwall: { color: '#e8e6df', roughness: 0.85 },
  pillar: { color: '#9a5a44', roughness: 0.8 },
  // TCC Park: its wall and signboard painted bright orange, its platform and the wall's top polished grey granite,
  // its benches red-painted steel, its agaves blue-green.
  orange: { color: '#f5821f', roughness: 0.88 },
  granite: { color: '#a19f9a', roughness: 0.42 },
  benchred: { color: '#b8412a', roughness: 0.5, metalness: 0.35 },
  agave: { color: '#5b7d4b', roughness: 0.7 },
  // Kerbs and the raised footpaths: stone flags over rubble faces (KIT_SURFACES); this is their average, seen past
  // the textures' fade.
  kerb: { color: '#646259', roughness: 0.9 },
  pavers: { color: '#646259', roughness: 0.9 },
  // Galvanised steel: the street lamps' poles and arms, the boards' frames.
  galv: { color: '#8e9294', roughness: 0.42, metalness: 0.55 },
  // The bins' yellow lids.
  yellow: { color: '#e2b21c', roughness: 0.55 },
  // The water tank's faded cream paint (the 'aged' weathering over it).
  cream: { color: '#c3b992', roughness: 0.9 },
};

class Kit {
  private buckets = new Map<KitMat, THREE.BufferGeometry[]>();
  private m = new THREE.Matrix4();
  private q = new THREE.Quaternion();
  private e = new THREE.Euler();

  add(mat: KitMat, g: THREE.BufferGeometry, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0): void {
    this.e.set(rx, ry, rz, 'YXZ');
    this.q.setFromEuler(this.e);
    this.m.compose(new THREE.Vector3(x, y, z), this.q, new THREE.Vector3(1, 1, 1));
    const geo = g.index ? g.toNonIndexed() : g;
    geo.deleteAttribute('uv');
    geo.applyMatrix4(this.m);
    let list = this.buckets.get(mat);
    if (!list) this.buckets.set(mat, (list = []));
    list.push(geo);
  }

  /** Box resting on y (bottom face at y). */
  box(mat: KitMat, w: number, h: number, d: number, x: number, y: number, z: number, ry = 0): void {
    this.add(mat, new THREE.BoxGeometry(w, h, d), x, y + h / 2, z, ry);
  }

  /** Box placed with a local offset rotated by ry around (x, z). */
  boxAt(mat: KitMat, w: number, h: number, d: number, x: number, y: number, z: number, ry: number, ox: number, oz: number): void {
    const c = Math.cos(ry);
    const s = Math.sin(ry);
    this.box(mat, w, h, d, x + ox * c + oz * s, y, z - ox * s + oz * c, ry);
  }

  cyl(mat: KitMat, r: number, h: number, x: number, y: number, z: number, seg = 8, r2 = r): void {
    this.add(mat, new THREE.CylinderGeometry(r2, r, h, seg), x, y + h / 2, z);
  }

  cone(mat: KitMat, r: number, h: number, x: number, y: number, z: number, seg = 8): void {
    this.add(mat, new THREE.ConeGeometry(r, h, seg), x, y + h / 2, z, Math.PI / seg);
  }

  build(group: THREE.Group): void {
    for (const [mat, list] of this.buckets) {
      const geo = mergeGeometries(list, false);
      if (!geo) continue;
      const c = KIT_COLOURS[mat];
      const material = new THREE.MeshStandardMaterial({
        color: c.color, roughness: c.roughness, metalness: c.metalness ?? 0, emissive: c.emissive ?? '#000000',
        transparent: c.transparent ?? false, opacity: c.opacity ?? 1, side: mat === 'net' ? THREE.DoubleSide : THREE.FrontSide,
      });
      const s = KIT_SURFACES[mat];
      if (s) worldTex(material, s);
      const m = new THREE.Mesh(geo, material);
      m.castShadow = mat !== 'water' && mat !== 'net';
      m.receiveShadow = true;
      m.name = `kit-${mat}`;
      group.add(m);
    }
    this.buckets.clear();
  }
}

// ==================================================================== props

/** A campus bench as filmed: brown wooden slats on a dark steel frame (streetFurniture.ts). */
function bench(kit: Kit, x: number, y: number, z: number, ry: number, physics: PhysicsWorld): void {
  slatBench(kit, physics, x, y, z, ry);
}

/**
 * A campus lamp post; the arm reaches the way `dir` (radians, world x→z) points: over its road or path. As filmed:
 * a galvanised pole curving over into its arm (streetFurniture.ts), lower beside a footpath.
 */
function lamp(kit: Kit, x: number, y: number, z: number, physics: PhysicsWorld, dir = 0, h = 7.4): void {
  curvedLamp(kit, physics, x, y, z, dir, h);
}

/** Nearest mapped line of the given kinds to (x, z): distance, half width, the closest point and the unit normal towards (x, z). */
function nearestLine(x: number, z: number, kinds: RegExp): { d: number; half: number; px: number; pz: number; nx: number; nz: number } | null {
  let best: { d: number; half: number; px: number; pz: number; nx: number; nz: number } | null = null;
  for (const l of DATA.lines) {
    if (!kinds.test(l.kind) || l.area || l.pts.length < 2) continue;
    for (let i = 0; i < l.pts.length - 1; i += 1) {
      const r = segDist(x, z, l.pts[i], l.pts[i + 1]);
      if (best && r.d >= best.d) continue;
      let nx = x - r.px, nz = z - r.pz;
      const len = Math.hypot(nx, nz);
      if (len > 1e-3) { nx /= len; nz /= len; } else {
        // On the centre line: either side of the segment.
        const a = l.pts[i], b = l.pts[i + 1];
        const sl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        nx = (b[1] - a[1]) / sl; nz = -(b[0] - a[0]) / sl;
      }
      best = { d: r.d, half: l.w / 2, px: r.px, pz: r.pz, nx, nz };
    }
  }
  return best;
}

const ROAD_KINDS = /^(primary|secondary|tertiary|residential|unclassified|service|living_street|track)$/;
const WALK_KINDS = /^(footway|path|pedestrian|steps)$/;

/**
 * Where a post of radius `r` near (x, z) can stand clear of every carriageway and paved path
 * (paths count at least 1.8 m wide, as paint.ts paves them). Moving a post off its nearest road
 * can land it in a crossing road or the footway beside it, where Kalki or the player runs into
 * it, so each step pushes it out of whichever way it stands deepest in. Null if it is still
 * inside one after a few pushes (a tight junction): better no post than one in the way.
 */
/** Walk-in doorways: from the door to 4 m out (set once the doors are known). */
let DOOR_LANES: { a: Pt; b: Pt }[] = [];

/** Within `r` of a walk-in doorway's way in. */
function inDoorLane(x: number, z: number, r: number): boolean {
  return DOOR_LANES.some((d) => segDist(x, z, d.a, d.b).d < 1.4 + r);
}

function clearOfWays(x: number, z: number, r: number): Pt | null {
  for (let k = 0; k < 5; k += 1) {
    let worst: { inside: number; px: number; pz: number; half: number; a: Pt; b: Pt } | null = null;
    // The way in to every walk-in doorway counts as a path.
    for (const d of DOOR_LANES) {
      const s = segDist(x, z, d.a, d.b);
      const inside = 1.4 + r - s.d;
      if (inside > 0 && (!worst || inside > worst.inside)) worst = { inside, px: s.px, pz: s.pz, half: 1.4, a: d.a, b: d.b };
    }
    for (const l of DATA.lines) {
      if (l.area || l.pts.length < 2) continue;
      const road = ROAD_KINDS.test(l.kind);
      if (!road && !WALK_KINDS.test(l.kind)) continue;
      const half = road ? l.w / 2 : Math.max(0.9, l.w / 2);
      for (let i = 0; i < l.pts.length - 1; i += 1) {
        const s = segDist(x, z, l.pts[i], l.pts[i + 1]);
        const inside = half + r - s.d;
        if (inside > 0 && (!worst || inside > worst.inside)) worst = { inside, px: s.px, pz: s.pz, half, a: l.pts[i], b: l.pts[i + 1] };
      }
    }
    if (!worst) return [x, z];
    let nx = x - worst.px, nz = z - worst.pz;
    const len = Math.hypot(nx, nz);
    if (len > 1e-3) { nx /= len; nz /= len; } else {
      const sl = Math.hypot(worst.b[0] - worst.a[0], worst.b[1] - worst.a[1]) || 1;
      nx = (worst.b[1] - worst.a[1]) / sl; nz = -(worst.b[0] - worst.a[0]) / sl;
    }
    x = worst.px + nx * (worst.half + r + 0.05);
    z = worst.pz + nz * (worst.half + r + 0.05);
  }
  return null;
}

/**
 * A mapped bench, set the way a campus sets them: beside the nearest path (or road), its back to
 * the grass, its seat facing the walkway and its length along it. The mapped points are rough (many
 * land on the path itself, at odd angles, or in clumps), so a bench within 3 m of one already placed
 * is dropped, as is one that would end up in a building or on a road.
 */
function placeBench(kit: Kit, ground: CampusGround, physics: PhysicsWorld, x: number, z: number, placed: Pt[]): void {
  const walk = nearestLine(x, z, WALK_KINDS);
  const road = nearestLine(x, z, ROAD_KINDS);
  const l = walk && walk.d < walk.half + 6 ? { ...walk, half: Math.max(0.9, walk.half) } : road && road.d < road.half + 5 ? { ...road, half: road.half + 1.2 } : null;
  let ry = pathAngle(x, z);
  if (l) {
    // Back edge 0.3 m off the path edge (the seat is 0.45 m deep, centred 0.55 m out).
    x = l.px + l.nx * (l.half + 0.55);
    z = l.pz + l.nz * (l.half + 0.55);
    ry = Math.atan2(-l.nx, -l.nz);
  } else {
    // Out in the open (beside a pitch, under trees): stay put, but face the nearest way people walk.
    const any = walk && road ? (walk.d - walk.half < road.d - road.half ? walk : road) : walk ?? road;
    if (any) ry = Math.atan2(-any.nx, -any.nz);
  }
  if (placed.some(([px, pz]) => Math.hypot(px - x, pz - z) < 3)) return;
  if (buildingAt(x, z) || inDoorLane(x, z, 1.2)) return;
  const onRoad = nearestLine(x, z, ROAD_KINDS);
  if (onRoad && onRoad.d < onRoad.half + 0.4) return;
  placed.push([x, z]);
  bench(kit, x, ground.heightAt(x, z), z, ry, physics);
}

/**
 * A mapped campus lamp, set at the edge of the road or path it lights (the map points often sit in
 * the carriageway) with its arm over it. Skipped where the survey found a pole within 8 m.
 */
function placeLamp(kit: Kit, ground: CampusGround, physics: PhysicsWorld, x: number, z: number): void {
  if ((DATA.poles ?? []).some((p) => Math.hypot(p[0] - x, p[1] - z) < 8)) return;
  const road = nearestLine(x, z, ROAD_KINDS);
  const path = nearestLine(x, z, /^(footway|path|pedestrian)$/);
  // Paths are paved at least 1.8 m wide (paint.ts), whatever the map says.
  const l = road && road.d < road.half + 4 ? { ...road, gap: 0.7 } : path && path.d < Math.max(0.9, path.half) + 3 ? { ...path, half: Math.max(0.9, path.half), gap: 0.45 } : null;
  if (l) {
    x = l.px + l.nx * (l.half + l.gap);
    z = l.pz + l.nz * (l.half + l.gap);
  }
  // The arm still reaches over the way it was set beside.
  const dir = l ? Math.atan2(-l.nz, -l.nx) : 0;
  const spot = clearOfWays(x, z, 0.15);
  if (!spot || buildingAt(spot[0], spot[1])) return;
  // The campus's curved-arm lamp everywhere (as filmed: no park-style lanterns), a lower one beside a footpath.
  lamp(kit, spot[0], ground.heightAt(spot[0], spot[1]), spot[1], physics, dir, l && l.gap < 0.6 ? 6 : 7.4);
}

/**
 * Electricity poles along the roads, where the survey saw them: Nepal's tapered square concrete
 * poles with a crossarm and three pin insulators, a galvanised street-light arm out over the road,
 * and the three conductors strung to the next pole along the same road (with sag).
 */
function streetPoles(kit: Kit, ground: CampusGround, physics: PhysicsWorld): void {
  const poles = (DATA.poles ?? []).filter(([x, z]) => Math.abs(x) < WORLD_HALF && Math.abs(z) < WORLD_HALF);
  const tops: { x: number; z: number; y: number; ux: number; uz: number; ang: number }[] = [];
  for (const [px0, pz0, sh, ang, side] of poles) {
    let x = px0, z = pz0;
    // Road normal (x, z) on the pole's side; the arm reaches back over the carriageway.
    let nx = Math.sin(ang) * side, nz = -Math.cos(ang) * side;
    // Survey points can land in the carriageway or on a footpath: stand the pole just off the edge.
    const road = nearestLine(x, z, ROAD_KINDS);
    if (road && road.d < road.half + 0.6) {
      x = road.px + road.nx * (road.half + 0.6);
      z = road.pz + road.nz * (road.half + 0.6);
      nx = road.nx;
      nz = road.nz;
    }
    // Off the footway too, and out of any road that put it back in (a junction).
    const spot = clearOfWays(x, z, 0.25);
    if (!spot || buildingAt(spot[0], spot[1])) continue;
    [x, z] = spot;
    const y = ground.heightAt(x, z);
    const h = Math.max(7.5, Math.min(11, sh));
    const ax = -nx, az = -nz;
    kit.cyl('concrete', 0.14, h, x, y, z, 4, 0.08);
    physics.addCylinder(x, y, z, h / 2, 0.16);
    // Crossarm along the road, three insulators.
    const ux = Math.cos(ang), uz = Math.sin(ang);
    const top = y + h - 0.35;
    kit.box('metal', 1.6, 0.08, 0.08, x, top, z, -ang);
    for (const s of [-0.7, 0, 0.7]) kit.cyl('white', 0.05, 0.16, x + ux * s, top + 0.08, z + uz * s, 6);
    tops.push({ x, z, y: top + 0.24, ux, uz, ang });
    // Street light: a galvanised arm 1.6 m out over the road, LED head.
    const ly = y + h * 0.72;
    const armDir = Math.atan2(az, ax);
    kit.box('metal', 1.6, 0.06, 0.06, x + ax * 0.8, ly, z + az * 0.8, -armDir);
    kit.box('light', 0.5, 0.1, 0.24, x + ax * 1.55, ly - 0.08, z + az * 1.55, -armDir);
  }
  // Conductors: each pole to its nearest neighbour further along the same line of poles (15–55 m).
  for (const a of tops) {
    let best: (typeof tops)[number] | null = null;
    let bd = 55;
    for (const b of tops) {
      if (b === a) continue;
      const dx = b.x - a.x, dz = b.z - a.z;
      const d = Math.hypot(dx, dz);
      if (d < 15 || d >= bd) continue;
      // Forward along the road, and roughly in line with it.
      const along = (dx * a.ux + dz * a.uz) / d;
      if (along < 0.85) continue;
      bd = d;
      best = b;
    }
    if (!best) continue;
    for (const s of [-0.7, 0, 0.7]) {
      const p0 = new THREE.Vector3(a.x + a.ux * s, a.y, a.z + a.uz * s);
      const p1 = new THREE.Vector3(best.x + best.ux * s, best.y, best.z + best.uz * s);
      const segs = 6;
      const sag = bd * 0.012;
      let prev = p0;
      for (let k = 1; k <= segs; k += 1) {
        const t = k / segs;
        const p = new THREE.Vector3().lerpVectors(p0, p1, t);
        p.y -= sag * 4 * t * (1 - t);
        const dx = p.x - prev.x, dy = p.y - prev.y, dz = p.z - prev.z;
        const run = Math.hypot(dx, dz);
        kit.add('metal', new THREE.BoxGeometry(Math.hypot(run, dy), 0.02, 0.02), (p.x + prev.x) / 2, (p.y + prev.y) / 2, (p.z + prev.z) / 2, Math.atan2(-dz, dx), 0, Math.atan2(dy, run));
        prev = p;
      }
    }
  }
}

function statue(group: THREE.Group, kit: Kit, x: number, y: number, z: number, name: string, physics: PhysicsWorld): void {
  if (/motorbike/i.test(name)) {
    kit.box('stone', 2.6, 0.5, 1.2, x, y, z);
    // The scrambler model on the plinth, side on along x (the drawn one where it isn't loaded).
    const bike = bikeModel();
    if (bike) {
      bike.position.set(x, y + 0.5, z);
      bike.rotation.y = Math.PI / 2;
      group.add(bike);
      physics.addBox({ x, y: y + 0.95, z, hx: 1.3, hy: 0.95, hz: 0.6 });
      return;
    }
    kit.box('red', 1.6, 0.35, 0.3, x, y + 0.9, z);
    kit.box('metal', 0.5, 0.25, 0.32, x + 0.3, y + 1.2, z);
    for (const s of [-0.75, 0.75]) kit.add('metal', new THREE.TorusGeometry(0.32, 0.08, 6, 14), x + s, y + 0.85, z);
    physics.addBox({ x, y: y + 0.6, z, hx: 1.3, hy: 0.6, hz: 0.6 });
    return;
  }
  if (/sculpture|model|mithila/i.test(name)) {
    kit.box('stone', 1.8, 0.7, 1.8, x, y, z);
    kit.add('concrete', new THREE.TorusKnotGeometry(0.45, 0.16, 48, 8), x, y + 1.5, z);
    physics.addBox({ x, y: y + 0.9, z, hx: 0.9, hy: 0.9, hz: 0.9 });
    return;
  }
  // Memorial bust on a stepped plinth.
  kit.box('stone', 2.4, 0.3, 2.4, x, y, z);
  kit.box('white', 1.3, 1.5, 1.3, x, y + 0.3, z);
  kit.add('bronze', new THREE.CylinderGeometry(0.42, 0.55, 0.55, 14), x, y + 2.08, z);
  kit.add('bronze', new THREE.SphereGeometry(0.27, 14, 10), x, y + 2.62, z);
  kit.add('bronze', new THREE.CylinderGeometry(0.1, 0.12, 0.16, 8), x, y + 2.38, z);
  physics.addBox({ x, y: y + 1.1, z, hx: 1.2, hy: 1.1, hz: 1.2 });
  void group;
}

/**
 * TCC Park (decision 114; garden.ts has the layout and paints the pictures), as the photos show it. In the middle, a
 * round two-tier platform of polished granite with the monument to "Mithila Chitrakala and Province 2 Places" on it:
 * a square base tapering up, a Mithila picture on each face; a granite cap; a square shaft of framed photographs of
 * Madhesh temples; a white cornice and drum; a white dome ringed with teal lotus petals; a gilt finial. Round it, on
 * the drone photo's ring, a knee-high wall painted bright orange under a granite top (a seat), in two arcs with a
 * way in at the front and the back, a concrete path through each; agaves inside it. Outside: the Terai Creative
 * Committee's orange signboard with its white plaque beside the front way in, red steel benches with scrolled
 * backs facing the monument, a big yucca. The monument's front picture looks out through the front way in.
 */
function tccPark(group: THREE.Group, kit: Kit, ground: CampusGround, physics: PhysicsWorld, texMax: number): void {
  const g = tccGarden(ground)!;
  const { cx, cz, y, front: F, frontAngle } = g;
  const M = MONUMENT;
  const L = LEVELS;
  // The platform: two round tiers of polished granite (the lower sunk into the lawn's slope), a square slab on top.
  kit.cyl('granite', M.lowR, M.tier * 2, cx, y - M.tier, cz, 56);
  kit.cyl('granite', M.highR, M.tier, cx, y + M.tier, cz, 48);
  physics.addCylinder(cx, y - M.tier, cz, M.tier, M.lowR);
  physics.addCylinder(cx, y + M.tier, cz, M.tier / 2, M.highR);
  const b = y + M.tier * 2;
  kit.box('granite', M.slabW, M.slab, M.slabW, cx, b, cz, F);
  // The monument (local y 0 is the slab's top): the cap on the painted base, the trim under the shaft, the cornice,
  // the band and drum under the dome, then the finial: a gilt pot, two beads and a spike.
  const m0 = b + M.slab;
  kit.box('granite', M.capW, M.capH, M.capW, cx, m0 + L.cap0, cz, F);
  kit.box('white', M.shaftW + 0.06, M.trimH, M.shaftW + 0.06, cx, m0 + L.cap0 + M.capH, cz, F);
  kit.box('white', M.corniceW, M.corniceH, M.corniceW, cx, m0 + L.shaft1, cz, F);
  kit.box('white', M.shaftW + 0.06, 0.06, M.shaftW + 0.06, cx, m0 + L.cornice1, cz, F);
  kit.cyl('white', M.drumR, M.drumH, cx, m0 + L.band1, cz, 32);
  kit.cyl('gold', 0.06, 0.07, cx, m0 + L.dome1 - 0.02, cz, 16, 0.09);
  kit.add('gold', new THREE.SphereGeometry(0.075, 14, 10), cx, m0 + L.dome1 + 0.13, cz);
  kit.add('gold', new THREE.SphereGeometry(0.052, 12, 8), cx, m0 + L.dome1 + 0.25, cz);
  kit.cone('gold', 0.034, 0.16, cx, m0 + L.dome1 + 0.28, cz, 10);
  physics.addBox({ x: cx, y: m0 + L.cap0 / 2, z: cz, hx: M.pyrBottom / 2 - 0.12, hy: L.cap0 / 2, hz: M.pyrBottom / 2 - 0.12, rotY: F });
  physics.addBox({ x: cx, y: m0 + (L.cap0 + L.dome1) / 2, z: cz, hx: M.shaftW / 2 + 0.05, hy: (L.dome1 - L.cap0) / 2, hz: M.shaftW / 2 + 0.05, rotY: F });
  // The painted parts in one mesh (one texture): the base's pictures, the shaft's photographs, the dome; the plaque
  // joins them below (it shares the monument's facing).
  const painted: THREE.BufferGeometry[] = [monumentGeometry().translate(0, m0 - y, 0)];

  // The wall: orange plaster from its footing to under the granite top, level along each arc.
  for (const arc of g.arcs) {
    const foot = arc.low - 0.15;
    kit.add('orange', arcSolid(RING - 0.15, RING + 0.15, foot, arc.top - 0.06, arc.a0, arc.a1, 44), cx, 0, cz);
    kit.add('granite', arcSolid(RING - SEAT_DEPTH / 2, RING + SEAT_DEPTH / 2, arc.top - 0.06, arc.top, arc.a0, arc.a1, 44), cx, 0, cz);
    const span = arc.a1 - arc.a0;
    const n = 14;
    for (let k = 0; k < n; k += 1) {
      const a = arc.a0 + ((k + 0.5) * span) / n;
      physics.addBox({ x: cx + Math.cos(a) * RING, y: (foot + arc.top) / 2, z: cz + Math.sin(a) * RING, hx: (RING * span) / (2 * n) + 0.02, hy: (arc.top - foot) / 2, hz: SEAT_DEPTH / 2, rotY: -(a + Math.PI / 2) });
    }
  }
  // A concrete path through each way in, from the platform to two metres past the wall, laid on the ground.
  for (const e of g.entries) {
    for (let r = M.lowR; r < RING + 2.2; r += 0.48) {
      const x = cx + Math.cos(e) * (r + 0.24);
      const z = cz + Math.sin(e) * (r + 0.24);
      kit.box('concrete', 1.05, 0.08, 0.5, x, ground.heightAt(x, z) - 0.055, z, -(e + Math.PI / 2));
    }
  }
  // Agaves inside the wall: stiff blue-green leaves fanning up and out from the ground.
  const agave = (x: number, z: number, size: number, leaves: number, seed: number) => {
    const gy = ground.heightAt(x, z) - 0.03;
    for (let i = 0; i < leaves; i += 1) {
      const a = (i / leaves) * Math.PI * 2 + hash2(seed, i, 65) * 0.6;
      const len = size * (0.6 + hash2(seed, i, 66) * 0.4);
      const tilt = 0.25 + hash2(seed, i, 67) * 0.85;
      const leaf = new THREE.ConeGeometry(size * 0.07, len, 4).scale(1, 1, 0.35).translate(0, len / 2, 0);
      kit.add('agave', leaf, x, gy, z, a, tilt);
    }
  };
  g.agaves.forEach((p, i) => agave(p.x, p.z, p.s, 11, 700 + i));

  // Outside the wall: somewhere clear of buildings, roads, paths, doorways and the trees the drone saw.
  const clear = (x: number, z: number, r: number) => {
    if (buildingContaining(x, z)) return false;
    const c = clearOfWays(x, z, r);
    if (!c || Math.hypot(c[0] - x, c[1] - z) > 0.05) return false;
    return !(DATA.trees ?? []).some(([tx, tz]) => Math.hypot(tx - x, tz - z) < 1.8);
  };
  const around = (a: number, r: number): Pt => [cx + Math.cos(a) * r, cz + Math.sin(a) * r];
  const firstClear = (angles: number[], r: number, pad: number): Pt | null => {
    for (const a of angles) {
      const p = around(a, r);
      if (clear(p[0], p[1], pad)) return p;
    }
    return null;
  };
  // The signboard beside the front way in, facing the way people come: orange, a white plaque, an orange cap.
  const sign = firstClear([0.8, -0.8, 1.1, -1.1, 0.55, -0.55].map((d) => frontAngle + d), RING + 1.25, 0.6);
  if (sign) {
    const [sx, sz] = sign;
    const sy = ground.heightAt(sx, sz);
    kit.box('concrete', 1.5, 0.18, 0.46, sx, sy - 0.08, sz, F);
    kit.box('orange', 1.3, 2.3, 0.28, sx, sy + 0.1, sz, F);
    kit.box('orange', 1.42, 0.08, 0.36, sx, sy + 2.4, sz, F);
    physics.addBox({ x: sx, y: sy + 1.24, z: sz, hx: 0.66, hy: 1.24, hz: 0.15, rotY: F });
    // Into the monument's frame (same facing): its world offset turned back by F.
    const dx = sx - cx;
    const dz = sz - cz;
    const lx = dx * Math.cos(F) - dz * Math.sin(F);
    const lz = dx * Math.sin(F) + dz * Math.cos(F);
    painted.push(plaqueGeometry(0.9, 1.44).translate(lx, sy - y + 1.3, lz + 0.142));
  }
  // Red steel benches with scrolled backs, facing the monument; a big yucca by the front way in.
  let benches = 0;
  for (const d of [-1.25, 1.9, Math.PI + 0.9, -2.3, 1.3, Math.PI - 0.4]) {
    if (benches >= 3) break;
    const p = firstClear([frontAngle + d], RING + 1.9, 0.9);
    if (!p || (sign && Math.hypot(p[0] - sign[0], p[1] - sign[1]) < 2.4)) continue;
    scrollBench(kit, physics, p[0], ground.heightAt(p[0], p[1]), p[1], Math.atan2(cx - p[0], cz - p[1]));
    benches += 1;
  }
  const yucca = firstClear([-0.7, 0.75, -1.0].map((d) => frontAngle + d), RING + 1.0, 0.5);
  if (yucca) agave(yucca[0], yucca[1], 1.05, 26, 790);

  const tex = new THREE.CanvasTexture(paintTccAtlas(texMax));
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 8;
  const mesh = new THREE.Mesh(mergeGeometries(painted, false)!, new THREE.MeshStandardMaterial({ map: tex, roughness: 0.6 }));
  for (const p of painted) p.dispose();
  mesh.position.set(cx, y, cz);
  mesh.rotation.y = F;
  mesh.castShadow = true;
  mesh.receiveShadow = true;
  mesh.name = 'tcc-monument';
  group.add(mesh);
}

/**
 * A park bench of red-painted steel (TCC Park's): a seat of five slats on a frame with arms, and a back of bars
 * fanning out under an arched top rail, a scroll at each end. At (x, y, z) on the ground, its front facing `yaw`.
 */
function scrollBench(kit: Kit, physics: PhysicsWorld, x: number, y: number, z: number, yaw: number): void {
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  const part = (geo: THREE.BufferGeometry, ox: number, oy: number, oz: number, rz = 0) =>
    kit.add('benchred', geo, x + ox * c + oz * s, y + oy, z - ox * s + oz * c, yaw, 0, rz);
  const bar = (w: number, h: number, d: number) => new THREE.BoxGeometry(w, h, d);
  for (const sx of [-0.68, 0.68]) {
    for (const sz of [-0.2, 0.18]) part(bar(0.045, 0.44, 0.045), sx, 0.22, sz);
    part(bar(0.05, 0.05, 0.46), sx, 0.44, -0.01);
    // The arm: a post at the front, a rail back to the back post.
    part(bar(0.04, 0.22, 0.04), sx * 1.03, 0.57, 0.18);
    part(bar(0.045, 0.04, 0.44), sx * 1.03, 0.68, -0.02);
    // The back's posts.
    part(bar(0.045, 0.52, 0.045), sx, 0.72, -0.22);
  }
  for (let i = 0; i < 5; i += 1) part(bar(1.4, 0.025, 0.055), 0, 0.47, -0.17 + i * 0.085);
  part(bar(1.36, 0.04, 0.04), 0, 0.52, -0.22);
  // The arched top rail (a half ring, flattened), and bars fanning out to it from the middle of the bottom rail.
  part(new THREE.TorusGeometry(0.66, 0.018, 6, 28, Math.PI).scale(1, 0.62, 1), 0, 0.56, -0.22);
  for (let i = 1; i < 8; i += 1) {
    const t = (i / 8) * Math.PI;
    const dx = Math.cos(t) * 0.66;
    const dy = 0.04 + Math.sin(t) * 0.41;
    const len = Math.hypot(dx, dy);
    part(bar(0.016, len, 0.016), dx / 2, 0.52 + dy / 2, -0.22, Math.atan2(-dx, dy));
  }
  // A scroll curling out at each top corner.
  for (const sx of [-1, 1]) part(new THREE.TorusGeometry(0.06, 0.013, 6, 18, Math.PI * 1.6), sx * 0.6, 1.0, -0.22, sx > 0 ? 0 : Math.PI);
  physics.addBox({ x, y: y + 0.5, z, hx: 0.74, hy: 0.5, hz: 0.26, rotY: yaw });
}

/** A mapped board within 14 m of the gate road, as one of its flex posters: off the ways, facing the road. */
function gatePoster(x: number, z: number): BoardSpot | null {
  if (!GATE_ROAD) return null;
  let best: { d: number; px: number; pz: number } | null = null;
  for (let i = 0; i + 1 < GATE_ROAD.pts.length; i += 1) {
    const s = segDist(x, z, GATE_ROAD.pts[i], GATE_ROAD.pts[i + 1]);
    if (!best || s.d < best.d) best = s;
  }
  if (!best || best.d > 14) return null;
  const [sx, sz] = clearOfWays(x, z, 0.6) ?? [x, z];
  return { x: sx, z: sz, ry: Math.atan2(best.px - sx, best.pz - sz) };
}

/**
 * The campus map board (filmed at 0:16): on the right of the way in, about 26 m past the gate, beside the
 * boundary fence, turned toward the road and the traffic coming in.
 */
function campusMapSpot(): BoardSpot | null {
  if (!GATE_ROAD) return null;
  const p = GATE_ROAD.pts;
  let k = 0;
  for (let i = 1; i + 1 < p.length; i += 1) if (Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]) > Math.hypot(p[k + 1][0] - p[k][0], p[k + 1][1] - p[k][1])) k = i;
  const [a, b] = Math.hypot(p[k][0] - GATE[0], p[k][1] - GATE[1]) < Math.hypot(p[k + 1][0] - GATE[0], p[k + 1][1] - GATE[1]) ? [p[k], p[k + 1]] : [p[k + 1], p[k]];
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const fx = (b[0] - a[0]) / L, fz = (b[1] - a[1]) / L;
  // Right of the way in (looking along f): (-fz, fx). Between the footway and the little shed behind it, nearly
  // square to the road, turned a little toward the traffic coming in.
  const rx = -fz, rz = fx;
  const nx = -rx * 0.92 - fx * 0.4, nz = -rz * 0.92 - fz * 0.4;
  const nl = Math.hypot(nx, nz);
  const tx = -nz / nl, tz = nx / nl;
  for (const s of [25, 23, 27, 21, 29]) {
    const at = clearOfWays(a[0] + fx * s + rx * 5.3, a[1] + fz * s + rz * 5.3, 0.3);
    if (!at) continue;
    // Clear of buildings at both ends of the board (1.3 m either side) and its middle.
    if ([-1.4, 0, 1.4].some((o) => buildingAt(at[0] + tx * o, at[1] + tz * o))) continue;
    return { x: at[0], z: at[1], ry: Math.atan2(nx, nz) };
  }
  return null;
}

/**
 * Banners on the boundary wall left of the way in, from just inside the gate (filmed at 0:12-0:14): every 3 m from 4
 * to 22 m along the road, where a ray to the left from the road's middle meets the wall within 3-9 m, on its face.
 */
function wallBanners(): BoardSpot[] {
  if (!GATE_ROAD) return [];
  const p = GATE_ROAD.pts;
  let k = 0;
  for (let i = 1; i + 1 < p.length; i += 1) if (Math.hypot(p[i + 1][0] - p[i][0], p[i + 1][1] - p[i][1]) > Math.hypot(p[k + 1][0] - p[k][0], p[k + 1][1] - p[k][1])) k = i;
  const [a, b] = Math.hypot(p[k][0] - GATE[0], p[k][1] - GATE[1]) < Math.hypot(p[k + 1][0] - GATE[0], p[k + 1][1] - GATE[1]) ? [p[k], p[k + 1]] : [p[k + 1], p[k]];
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
  const fx = (b[0] - a[0]) / L, fz = (b[1] - a[1]) / L;
  // Left of the way in: (fz, -fx).
  const lx = fz, lz = -fx;
  const ring = [...DATA.boundary, DATA.boundary[0]];
  const out: BoardSpot[] = [];
  for (let s = 4; s <= 22; s += 3) {
    const o: Pt = [a[0] + fx * s, a[1] + fz * s];
    const far: Pt = [o[0] + lx * 9, o[1] + lz * 9];
    let hit: Pt | null = null;
    let hd = Infinity;
    for (let j = 0; j + 1 < ring.length; j += 1) {
      const q = intersect(o, far, ring[j], ring[j + 1]);
      const d = q ? Math.hypot(q[0] - o[0], q[1] - o[1]) : Infinity;
      if (q && d > 3 && d < hd) {
        hd = d;
        hit = q;
      }
    }
    if (!hit) continue;
    // On the wall's face toward the road (the wall is 23 cm thick on its line).
    out.push({ x: hit[0] - lx * 0.14, z: hit[1] - lz * 0.14, ry: Math.atan2(-lx, -lz) });
  }
  return out;
}

/** The mapped railing round the IOE fountain's island (a closed fence line round the fountain point), or null. */
function fountainRing(): LineData | null {
  const f = DATA.points.find((p) => p.kind === 'fountain' && /ioe/i.test(p.name ?? ''));
  if (!f) return null;
  return DATA.lines.find((l) => l.kind === 'fence' && l.pts.length > 3 && pointInPoly(f.x, f.z, l.pts)) ?? null;
}

function fountain(kit: Kit, x: number, y: number, z: number, physics: PhysicsWorld, ground: CampusGround): void {
  // The IOE fountain, as filmed: its island, railing, pool and sculpture (streetFurniture.ts). The way in is where
  // the footpath from the Administration meets the railing (FENCE_GATES' first opening there).
  const ring = fountainRing();
  if (ring && pointInPoly(x, z, ring.pts)) {
    const gate = FENCE_GATES.find((g) => ring.pts.some((p, i) => i > 0 && segDist(g.x, g.z, ring.pts[i - 1], p).d < 1));
    ioeFountain(kit, physics, ground, ring.pts, gate ? [gate.x, gate.z] : null);
    return;
  }
  kit.cyl('stone', 3.0, 0.6, x, y, z, 24);
  kit.cyl('water', 2.75, 0.04, x, y + 0.58, z, 24);
  kit.cyl('stone', 0.35, 1.6, x, y + 0.6, z, 12);
  kit.cyl('stone', 1.0, 0.18, x, y + 2.1, z, 16, 0.6);
  physics.addCylinder(x, y, z, 0.4, 3.0);
}

function flagpole(group: THREE.Group, kit: Kit, x: number, y: number, z: number, physics: PhysicsWorld): THREE.Mesh {
  kit.box('stone', 1.6, 0.4, 1.6, x, y, z);
  kit.cyl('white', 0.07, 9, x, y + 0.4, z, 8, 0.045);
  kit.add('gold', new THREE.SphereGeometry(0.1, 8, 6), x, y + 9.45, z);
  physics.addCylinder(x, y, z, 4.5, 0.12);
  // Nepal's flag: two stacked pennants, crimson with a blue border, white moon and sun.
  const c = document.createElement('canvas');
  c.width = 400;
  c.height = 490;
  const ctx = c.getContext('2d')!;
  const outline = (inset: number) => {
    ctx.beginPath();
    ctx.moveTo(inset, inset);
    ctx.lineTo(400 - inset * 2.3, 245 - inset * 0.6);
    ctx.lineTo(135 + inset * 0.3, 245 - inset * 0.6);
    ctx.lineTo(400 - inset * 2.3, 490 - inset);
    ctx.lineTo(inset, 490 - inset);
    ctx.closePath();
  };
  outline(0);
  ctx.fillStyle = '#003893';
  ctx.fill();
  outline(16);
  ctx.fillStyle = '#dc143c';
  ctx.fill();
  ctx.fillStyle = '#ffffff';
  const star = (cx: number, cy: number, r1: number, r2: number, n: number) => {
    ctx.beginPath();
    for (let i = 0; i < n * 2; i += 1) {
      const r = i % 2 ? r2 : r1;
      const a = (i / (n * 2)) * Math.PI * 2 - Math.PI / 2;
      ctx.lineTo(cx + Math.cos(a) * r, cy + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
  };
  // Crescent moon with rays (upper pennant), sun (lower pennant).
  ctx.beginPath();
  ctx.arc(110, 130, 48, 0, Math.PI);
  ctx.arc(110, 112, 54, Math.PI * 0.92, Math.PI * 0.08, true);
  ctx.fill();
  star(110, 112, 30, 18, 8);
  star(110, 375, 58, 34, 12);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const geo = new THREE.PlaneGeometry(1.6, 1.96, 16, 4);
  geo.translate(0.8, 0, 0);
  const pos = geo.getAttribute('position') as THREE.BufferAttribute;
  const base = new Float32Array(pos.count * 3);
  for (let i = 0; i < pos.count; i += 1) {
    base[i * 3] = pos.getX(i);
    base[i * 3 + 1] = pos.getY(i);
  }
  const flag = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8, transparent: false }));
  flag.userData.base = base;
  flag.position.set(x + 0.05, y + 8.3, z);
  flag.castShadow = true;
  group.add(flag);
  return flag;
}

function board(group: THREE.Group, kit: Kit, x: number, y: number, z: number, ry: number, physics: PhysicsWorld): void {
  kit.boxAt('metal', 0.08, 2.2, 0.08, x, y, z, ry, -1, 0);
  kit.boxAt('metal', 0.08, 2.2, 0.08, x, y, z, ry, 1, 0);
  const tex = signTexture(
    [
      { text: 'WRC INFORMATION BOARD', size: 44, weight: 700, color: '#ffffff', gap: 18 },
      { text: 'Notices · Exam routine · Results', size: 30, color: '#f2d27a', gap: 10 },
      { text: 'Pashchimanchal Campus, Lamachaur', size: 26, color: '#d8dde6' },
    ],
    { w: 768, h: 420, bg: '#24463a', border: '#c9b98a' },
  );
  const m = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.2, 0.06), [
    new THREE.MeshStandardMaterial({ color: '#2d2a24' }), new THREE.MeshStandardMaterial({ color: '#2d2a24' }),
    new THREE.MeshStandardMaterial({ color: '#2d2a24' }), new THREE.MeshStandardMaterial({ color: '#2d2a24' }),
    new THREE.MeshStandardMaterial({ map: tex }), new THREE.MeshStandardMaterial({ map: tex }),
  ]);
  m.position.set(x, y + 1.6, z);
  m.rotation.y = ry;
  m.castShadow = true;
  group.add(m);
  physics.addBox({ x, y: y + 1.1, z, hx: 1.1, hy: 1.1, hz: 0.1, rotY: ry });
}

function tap(kit: Kit, x: number, y: number, z: number): void {
  kit.box('concrete', 0.9, 0.15, 0.6, x, y, z);
  kit.cyl('metal', 0.04, 0.9, x, y + 0.15, z, 6);
  kit.box('metal', 0.2, 0.04, 0.04, x + 0.08, y + 0.95, z);
}

/**
 * An overhead water tank as they are built in Nepal, as the campus's is photographed: a reinforced-concrete
 * Intze tank (conical bottom, cylindrical wall with two plain ledges, shallow dome) on a staging of six columns
 * tied by ring beams every few metres, all bare concrete stained by decades of monsoon (kit 'aged'), a walkway
 * with railings round the foot of the tank, a steel ladder up one column, the supply pipe down the middle,
 * and a red flag on a pole at the top. Height and tank radius as surveyed (default: the campus tank, 20 m by 4 m).
 * As the tour video shows it (0:14-0:34, 5:28-5:34): the tank painted cream long ago and streaked dark, standing on a
 * wide balcony slab with a pipe railing, and the flag at the top is Nepal's (two crimson pennants, blue border).
 */
function waterTower(kit: Kit, x: number, y: number, z: number, physics: PhysicsWorld, height = 20.4, radius = 4): void {
  const R = Math.max(2.5, radius);
  const dome = 1.2;
  const wall = Math.max(3, Math.min(5, R));
  const cone = 1.4;
  const stage = Math.max(6, height - dome - wall - cone);
  const rc = R * 0.7;
  const cols = 6;
  const colAt = (k: number) => {
    const a = (k / cols) * Math.PI * 2;
    return { x: x + Math.cos(a) * rc, z: z + Math.sin(a) * rc, a };
  };
  // Footings and columns.
  for (let k = 0; k < cols; k += 1) {
    const c = colAt(k);
    kit.box('aged', 1.1, 0.4, 1.1, c.x, y - 0.25, c.z, -c.a);
    kit.box('aged', 0.5, stage, 0.5, c.x, y, c.z, -c.a);
    physics.addCylinder(c.x, y, c.z, stage / 2, 0.32);
  }
  // Ring beams tying the columns, every ~3.5 m, and a deeper ring girder under the tank.
  const chord = 2 * rc * Math.sin(Math.PI / cols);
  const rings = Math.max(2, Math.round(stage / 3.5));
  for (let r = 1; r <= rings; r += 1) {
    const top = r === rings;
    const ly = y + (stage * r) / rings - (top ? 0.7 : 0.4);
    for (let k = 0; k < cols; k += 1) {
      const a = ((k + 0.5) / cols) * Math.PI * 2;
      const mx = x + Math.cos(a) * rc * Math.cos(Math.PI / cols);
      const mz = z + Math.sin(a) * rc * Math.cos(Math.PI / cols);
      kit.box('aged', 0.34, top ? 0.7 : 0.4, chord, mx, ly, mz, -a);
    }
  }
  const base = y + stage;
  // Intze tank: conical bottom out to the wall, the wall with a plain ledge round it and another at its top
  // (rain runs off both and darkens the wall under them), and a shallow dome.
  kit.add('aged', new THREE.CylinderGeometry(R, rc + 0.25, cone, 32), x, base + cone / 2, z);
  kit.add('cream', new THREE.CylinderGeometry(R, R, wall, 32), x, base + cone + wall / 2, z);
  kit.add('cream', new THREE.CylinderGeometry(R + 0.12, R + 0.12, 0.18, 32), x, base + cone + wall * 0.58, z);
  kit.add('cream', new THREE.CylinderGeometry(R + 0.16, R + 0.16, 0.3, 32), x, base + cone + wall - 0.12, z);
  const capR = (R * R + dome * dome) / (2 * dome);
  const crown = base + cone + wall + dome;
  kit.add('cream', new THREE.SphereGeometry(capR, 32, 6, 0, Math.PI * 2, 0, Math.asin(R / capR)), x, crown - capR, z);
  // Manhole and vent on the dome.
  kit.box('aged', 0.8, 0.35, 0.8, x + R * 0.35, base + cone + wall + dome * 0.8, z);
  kit.cyl('metal', 0.08, 0.9, x - R * 0.3, base + cone + wall + dome * 0.75, z, 8);
  // Nepal's flag on its pole at the top: two stacked pennants, crimson inside a blue border.
  kit.cyl('metal', 0.035, 3.0, x, crown - 0.05, z, 6);
  const pennants = (inset: number) => {
    const p = new THREE.Shape();
    // (Hoist on the left; the bottom edge level, both tips out on the fly side.)
    p.moveTo(inset * 0.6, 1.2 - inset * 1.8);
    p.lineTo(inset * 0.6, inset);
    p.lineTo(0.95 - inset * 2.2, inset);
    p.lineTo(0.32 + inset * 0.4, 0.56);
    p.lineTo(0.85 - inset * 2.2, 0.56);
    p.lineTo(inset * 0.6, 1.2 - inset * 1.8);
    return p;
  };
  for (const [mat, inset, depth] of [['blue', 0, 0.012], ['red', 0.05, 0.02]] as const) {
    const flag = new THREE.ExtrudeGeometry(pennants(inset), { depth, bevelEnabled: false });
    flag.translate(0.04, -1.2, -depth / 2);
    kit.add(mat, flag, x, crown + 2.9, z, 0.6);
  }
  // The balcony round the foot of the tank (a wide, thick slab, as filmed), with a pipe railing.
  const walkR = R + 1.15;
  kit.add('aged', new THREE.CylinderGeometry(walkR, walkR - 0.05, 0.32, 40), x, base + cone - 0.14, z);
  const posts = Math.round((Math.PI * 2 * walkR) / 1.3);
  for (let k = 0; k < posts; k += 1) {
    const a = (k / posts) * Math.PI * 2;
    kit.cyl('metal', 0.025, 1.0, x + Math.cos(a) * (walkR - 0.08), base + cone + 0.02, z + Math.sin(a) * (walkR - 0.08), 5);
  }
  for (const ry of [0.5, 1.0]) kit.add('metal', new THREE.TorusGeometry(walkR - 0.08, 0.025, 4, 48), x, base + cone + ry, z, 0, Math.PI / 2);
  // Steel ladder on the outside of one column, up to the walkway.
  const lc = colAt(0);
  const ox = Math.cos(lc.a), oz = Math.sin(lc.a);
  const tx = -oz, tz = ox;
  const lx = lc.x + ox * 0.45, lz = lc.z + oz * 0.45;
  const ladderTop = base + cone + 1.0;
  for (const s of [-0.22, 0.22]) kit.cyl('metal', 0.025, ladderTop - y - 0.3, lx + tx * s, y + 0.3, lz + tz * s, 5);
  for (let ry = y + 0.6; ry < ladderTop - 0.2; ry += 0.3) kit.box('metal', 0.03, 0.03, 0.44, lx, ry, lz, Math.atan2(-tz, tx) + Math.PI / 2);
  // Supply pipe down the middle.
  kit.cyl('metal', 0.12, stage + cone, x, y, z, 10);
}

/**
 * The Table Tennis "building" (its mapped footprint is the table itself): an outdoor table on a
 * concrete pad: green top with white lines on two concrete pedestals, the net on steel posts.
 */
function tableTennisTable(kit: Kit, ground: CampusGround, physics: PhysicsWorld, pts: Pt[]): void {
  const r = orientedRect(pts);
  const ry = -r.angle;
  const x = r.cx;
  const z = r.cz;
  const y = ground.heightAt(x, z);
  const L = 2.74;
  const W = 1.525;
  const top = 0.76;
  kit.boxAt('concrete', 5.6, 0.07, 3.4, x, y - 0.03, z, ry, 0, 0);
  const py = y + 0.04;
  for (const s of [-1, 1]) kit.boxAt('concrete', 0.32, top - 0.05, 1.1, x, py, z, ry, s * 0.78, 0);
  kit.boxAt('green', L, 0.05, W, x, py + top - 0.05, z, ry, 0, 0);
  const ly = py + top;
  for (const s of [-1, 1]) {
    kit.boxAt('white', L, 0.004, 0.02, x, ly, z, ry, 0, s * (W / 2 - 0.01));
    kit.boxAt('white', 0.02, 0.004, W, x, ly, z, ry, s * (L / 2 - 0.01), 0);
    kit.boxAt('metal', 0.03, 0.19, 0.03, x, ly - 0.03, z, ry, 0, s * (W / 2 + 0.15));
  }
  kit.boxAt('white', L, 0.004, 0.01, x, ly, z, ry, 0, 0);
  kit.boxAt('net', 0.01, 0.1525, W + 0.3, x, ly, z, ry, 0, 0);
  kit.boxAt('white', 0.014, 0.014, W + 0.3, x, ly + 0.145, z, ry, 0, 0);
  physics.addBox({ x, y: py + top / 2, z, hx: L / 2, hy: top / 2, hz: W / 2, rotY: ry });
}

function sports(kit: Kit, ground: CampusGround, physics: PhysicsWorld, pts: Pt[], sport: string, kind: string): void {
  const r = orientedRect(pts);
  const ca = Math.cos(r.angle);
  const sa = Math.sin(r.angle);
  const at = (u: number, v: number) => [r.cx + u * ca - v * sa, r.cz + u * sa + v * ca] as const;
  const ry = -r.angle;
  if (sport === 'basketball') {
    for (const s of [-1, 1]) {
      const [x, z] = at(s * (r.hl - 0.6), 0);
      const y = ground.heightAt(x, z);
      kit.cyl('metal', 0.09, 3.3, x, y, z, 8);
      const [bx, bz] = at(s * (r.hl - 1.5), 0);
      kit.box('white', 0.06, 1.05, 1.8, bx, y + 2.9, bz, ry);
      const [hx, hz] = at(s * (r.hl - 1.85), 0);
      kit.add('red', new THREE.TorusGeometry(0.23, 0.02, 6, 16), hx, y + 3.05, hz, 0, Math.PI / 2);
      physics.addCylinder(x, y, z, 1.7, 0.12);
    }
  } else if (sport === 'soccer' || (kind === 'ground' && r.hl > 25)) {
    if (kind === 'ground' && sport !== 'soccer') return;
    for (const s of [-1, 1]) {
      for (const v of [-3.66, 3.66]) {
        const [x, z] = at(s * (r.hl - 0.9), v);
        kit.cyl('white', 0.06, 2.44, x, ground.heightAt(x, z), z, 8);
        physics.addCylinder(x, ground.heightAt(x, z), z, 1.22, 0.08);
      }
      const [x, z] = at(s * (r.hl - 0.9), 0);
      kit.add('white', new THREE.BoxGeometry(0.1, 0.1, 7.4), x, ground.heightAt(x, z) + 2.44, z, ry);
      const [nx, nz] = at(s * (r.hl - 0.1), 0);
      kit.add('net', new THREE.BoxGeometry(1.6, 2.4, 7.3), nx, ground.heightAt(nx, nz) + 1.2, nz, ry);
    }
  } else if (sport === 'badminton') {
    // A net across the middle of each court on posts at the doubles sidelines, 1.55 m high.
    for (const u of badmintonCourts(r.hl)) {
      for (const v of [-3.05, 3.05]) {
        const [x, z] = at(u, v);
        const y = ground.heightAt(x, z);
        kit.cyl('metal', 0.025, 1.55, x, y, z, 6);
        physics.addCylinder(x, y, z, 0.78, 0.06);
      }
      const [x, z] = at(u, 0);
      const y = ground.heightAt(x, z);
      kit.add('net', new THREE.BoxGeometry(0.02, 0.76, 6.1), x, y + 1.55 - 0.38, z, ry);
      kit.add('white', new THREE.BoxGeometry(0.03, 0.04, 6.1), x, y + 1.53, z, ry);
    }
  } else if (sport === 'volleyball' || sport === 'tennis') {
    const h = sport === 'volleyball' ? 2.43 : 1.0;
    for (const v of [-1, 1]) {
      const [x, z] = at(0, v * (r.hw - 0.3));
      kit.cyl('metal', 0.05, h + 0.1, x, ground.heightAt(x, z), z, 6);
      physics.addCylinder(x, ground.heightAt(x, z), z, h / 2, 0.08);
    }
    const [x, z] = at(0, 0);
    kit.add('net', new THREE.BoxGeometry(0.02, sport === 'volleyball' ? 1 : 0.9, (r.hw - 0.3) * 2), x, ground.heightAt(x, z) + h - 0.45, z, ry);
  }
}

// ==================================================================== walls and gate

/**
 * Walls and fences, built in 3 m bays that step with the ground (each bay level,
 * as masons build on a slope).
 *  - wall: plastered masonry, 1.2 m, with brick pillars at every bay, a coping,
 *    and an iron grill on top between the pillars (the campus boundary).
 *  - fence: galvanised posts, top rail and chain-link mesh.
 */
function linearBarrier(
  kit: Kit, ground: CampusGround, physics: PhysicsWorld, pts: Pt[], kind: 'wall' | 'fence',
  gaps: { x: number; z: number; r: number }[] = [], panels?: { grill: Panels; chain: Panels }, fenceH = 1.8,
): void {
  const wallH = 1.2;
  const grillH = 0.7;
  for (let i = 0; i < pts.length - 1; i += 1) {
    const a = pts[i];
    const b = pts[i + 1];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const steps = Math.max(1, Math.ceil(len / 3));
    for (let s = 0; s < steps; s += 1) {
      const t0 = s / steps;
      const t1 = (s + 1) / steps;
      const x0 = a[0] + (b[0] - a[0]) * t0, z0 = a[1] + (b[1] - a[1]) * t0;
      const x1 = a[0] + (b[0] - a[0]) * t1, z1 = a[1] + (b[1] - a[1]) * t1;
      const mx = (x0 + x1) / 2, mz = (z0 + z1) / 2;
      if (gaps.some((g) => Math.hypot(g.x - mx, g.z - mz) < g.r)) continue;
      if (Math.abs(mx) > WORLD_HALF - 4 || Math.abs(mz) > WORLD_HALF - 4) continue;
      const seg = Math.hypot(x1 - x0, z1 - z0);
      const ry = Math.atan2(-(z1 - z0), x1 - x0);
      const gy = Math.min(ground.heightAt(x0, z0), ground.heightAt(mx, mz), ground.heightAt(x1, z1));
      const base = gy - 0.35;
      if (kind === 'wall') {
        // Body, coping, pillar at the bay start, and the grill above.
        kit.box('paintwall', seg + 0.02, wallH + 0.35, 0.23, mx, base, mz, ry);
        kit.box('concrete', seg + 0.04, 0.08, 0.32, mx, gy + wallH, mz, ry);
        kit.box('pillar', 0.4, wallH + grillH + 0.5, 0.4, x0, base, z0, ry);
        kit.box('concrete', 0.48, 0.08, 0.48, x0, gy + wallH + grillH + 0.15, z0, ry);
        panels?.grill.add(x0, z0, x1, z1, gy + wallH + 0.08, grillH, 0);
        physics.addBox({ x: mx, y: gy + (wallH + grillH) / 2, z: mz, hx: seg / 2, hy: (wallH + grillH) / 2 + 0.35, hz: 0.18, rotY: ry });
      } else {
        kit.box('metal', 0.06, fenceH + 0.35, 0.06, x0, base, z0, ry);
        kit.box('metal', seg, 0.04, 0.04, mx, gy + fenceH - 0.02, mz, ry);
        panels?.chain.add(x0, z0, x1, z1, gy + 0.02, fenceH - 0.04, 0);
        physics.addBox({ x: mx, y: gy + fenceH / 2, z: mz, hx: seg / 2, hy: fenceH / 2 + 0.35, hz: 0.12, rotY: ry });
      }
      // Closing pillar or post at the very end of the run.
      if (s === steps - 1 && i === pts.length - 2) {
        if (kind === 'wall') kit.box('pillar', 0.4, wallH + grillH + 0.5, 0.4, x1, base, z1, ry);
        else kit.box('metal', 0.06, fenceH + 0.35, 0.06, x1, base, z1, ry);
      }
    }
  }
}

/** Boundary wall along the campus outline, open wherever a road or footpath crosses it. */
function boundaryWall(kit: Kit, ground: CampusGround, physics: PhysicsWorld, panels: { grill: Panels; chain: Panels }): void {
  const ring = [...DATA.boundary, DATA.boundary[0]];
  // The stretch of wall the main gate stands in (guard room, gate, foot gate, notice box at the corner) is left
  // to the gate: no wall bays along it, and no openings cut by the paths crossing it (they would
  // also take a bay off the walls running in from its corners).
  const [ga, gb] = GATE_SITE.ends;
  const gateEdge = (a: Pt, b: Pt) => (a === ga && b === gb) || (a === gb && b === ga);
  const gaps: { x: number; z: number; r: number }[] = [];
  const glen = Math.hypot(gb[0] - ga[0], gb[1] - ga[1]);
  for (let s = 0.9; s <= glen - 0.9; s += 0.5) gaps.push({ x: ga[0] + ((gb[0] - ga[0]) * s) / glen, z: ga[1] + ((gb[1] - ga[1]) * s) / glen, r: 0.8 });
  for (const l of DATA.lines) {
    if (!['footway', 'path', 'service', 'steps', 'pedestrian', 'residential', 'track', 'primary'].includes(l.kind)) continue;
    for (let i = 0; i < l.pts.length - 1; i += 1) {
      for (let j = 0; j < ring.length - 1; j += 1) {
        if (gateEdge(ring[j], ring[j + 1])) continue;
        const p = intersect(l.pts[i], l.pts[i + 1], ring[j], ring[j + 1]);
        if (p) gaps.push({ x: p[0], z: p[1], r: Math.max(3.2, l.w * 0.9 + 1.5) });
      }
    }
    // Paths that end right at the boundary.
    for (const e of [l.pts[0], l.pts[l.pts.length - 1]]) {
      for (let j = 0; j < ring.length - 1; j += 1) if (!gateEdge(ring[j], ring[j + 1]) && segDist(e[0], e[1], ring[j], ring[j + 1]).d < 2.5) gaps.push({ x: e[0], z: e[1], r: 3.5 });
    }
  }
  linearBarrier(kit, ground, physics, ring, 'wall', gaps, panels);
}

/**
 * A flight of stairs along an OSM steps line: concrete treads of equal rise on
 * the graded incline (the ground beneath is the walking surface), side cheeks and
 * a steel handrail on each side. The cheeks and their handrails are solid (the treads are not: the ground is).
 */
function stairs(kit: Kit, ground: CampusGround, physics: PhysicsWorld, pts: Pt[], width: number): void {
  const s = [0];
  for (let i = 1; i < pts.length; i += 1) s.push(s[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
  const len = s[s.length - 1];
  if (len < 1) return;
  const at = (d: number): { x: number; z: number; ry: number } => {
    let i = 1;
    while (i < s.length - 1 && s[i] < d) i += 1;
    const t = (d - s[i - 1]) / Math.max(1e-6, s[i] - s[i - 1]);
    const a = pts[i - 1];
    const b = pts[i];
    return { x: a[0] + (b[0] - a[0]) * t, z: a[1] + (b[1] - a[1]) * t, ry: Math.atan2(-(b[1] - a[1]), b[0] - a[0]) };
  };
  const h = (d: number) => {
    const p = at(d);
    return ground.heightAt(p.x, p.z);
  };
  const drop = h(len) - h(0);
  // Only where the ground really steps: on level ground the mapped line is a path, not a stair block.
  if (Math.abs(drop) < 0.6) return;
  const n = Math.max(2, Math.min(Math.floor(len / 0.28), Math.round(Math.abs(drop) / 0.16)));
  const w = Math.max(1.4, width * 0.85);
  for (let k = 0; k < n; k += 1) {
    const d0 = (k / n) * len;
    const d1 = ((k + 1) / n) * len;
    const p = at((d0 + d1) / 2);
    const top = Math.max(h(d0), h(d1)) + 0.04;
    const bottom = Math.min(h(d0), h(d1)) - 0.35;
    // Box length runs along the line (local x), width across it.
    kit.add('concrete', new THREE.BoxGeometry(d1 - d0 + 0.02, top - bottom, w), p.x, (top + bottom) / 2, p.z, p.ry);
    for (const side of [-1, 1]) {
      const ox = Math.sin(p.ry) * (w / 2 + 0.12) * side;
      const oz = Math.cos(p.ry) * (w / 2 + 0.12) * side;
      kit.add('white', new THREE.BoxGeometry(d1 - d0 + 0.02, top - bottom + 0.3, 0.22), p.x + ox, (top + bottom + 0.3) / 2, p.z + oz, p.ry);
      // The cheek and the handrail on it, solid up to the rail's top (1.2 m over the higher end of the step).
      const railTop = Math.max(h(d0), h(d1)) + 1.2;
      physics.tag(physics.addBox({ x: p.x + ox, y: (railTop + bottom) / 2, z: p.z + oz, hx: (d1 - d0 + 0.02) / 2, hy: (railTop - bottom) / 2, hz: 0.11, rotY: p.ry }), 'rock');
    }
  }
  // Handrails: posts every ~1.8 m and a sloped rail between their tops.
  const posts = Math.max(2, Math.round(len / 1.8) + 1);
  for (const side of [-1, 1]) {
    let prev: THREE.Vector3 | null = null;
    for (let k = 0; k < posts; k += 1) {
      const d = (k / (posts - 1)) * len;
      const p = at(d);
      const ox = Math.sin(p.ry) * (w / 2 + 0.12) * side;
      const oz = Math.cos(p.ry) * (w / 2 + 0.12) * side;
      const y = h(d) + 0.3;
      kit.cyl('metal', 0.025, 0.9, p.x + ox, y, p.z + oz, 6);
      const topP = new THREE.Vector3(p.x + ox, y + 0.9, p.z + oz);
      if (prev) {
        const dx = topP.x - prev.x;
        const dy = topP.y - prev.y;
        const dz = topP.z - prev.z;
        const run = Math.hypot(dx, dz);
        kit.add('metal', new THREE.BoxGeometry(Math.hypot(run, dy) + 0.04, 0.045, 0.045), (topP.x + prev.x) / 2, (topP.y + prev.y) / 2, (topP.z + prev.z) / 2, Math.atan2(-dz, dx), 0, Math.atan2(dy, run));
      }
      prev = topP;
    }
  }
}

/**
 * Concrete spectator tiers on a stand (the WRC parapet), stepping down to the
 * field, built in 3 m blocks so the real stairways that cross the stand stay open.
 */
function standTiers(kit: Kit, ground: CampusGround, physics: PhysicsWorld): void {
  const steps = DATA.lines.filter((l) => l.kind === 'steps');
  for (const t of ground.tiers) {
    const ry = Math.atan2(-t.uz, t.ux);
    const nU = Math.max(1, Math.ceil((t.halfLen * 2) / 3));
    const du = (t.halfLen * 2) / nU;
    const dv = t.depth / t.count;
    // The first stand (the campus has one) gets the weathered terrace look, its frame from the strip's start so
    // the shader's joints fall between the blocks; any other keeps plain concrete.
    const mat: KitMat = t === ground.tiers[0] ? 'terrace' : 'concrete';
    if (mat === 'terrace') {
      TERRACE.uTerO.value.set(t.ox - t.ux * t.halfLen, t.oz - t.uz * t.halfLen);
      TERRACE.uTerU.value.set(t.ux, t.uz);
      TERRACE.uTerV.value.set(t.vx, t.vz);
      TERRACE.uTerDims.value.set(t.lower, t.rise, dv, du);
    }
    for (let k = 0; k < t.count; k += 1) {
      const top = t.lower + (k + 1) * t.rise;
      const bottom = t.lower + k * t.rise - 0.5;
      const vm = (k + 0.5) * dv;
      for (let j = 0; j < nU; j += 1) {
        const um = -t.halfLen + (j + 0.5) * du;
        const x = t.ox + t.ux * um + t.vx * vm;
        const z = t.oz + t.uz * um + t.vz * vm;
        if (steps.some((l) => l.pts.some((p, i) => i > 0 && segDist(x, z, l.pts[i - 1], p).d < 2.2))) continue;
        // Under the pavilion: its own walls and podium take the place of the terraces.
        if (ground.podiums.some((p) => p.t === t && pointInPoly(x, z, p.b.pts))) continue;
        kit.add(mat, new THREE.BoxGeometry(du + 0.01, top - bottom, dv + 0.01), x, (top + bottom) / 2, z, ry);
        physics.addBox({ x, y: (top + bottom) / 2, z, hx: du / 2, hy: (top - bottom) / 2, hz: dv / 2, rotY: ry });
      }
    }
  }
  // The pavilion's podium: a concrete landing across its front at floor level, a step above the
  // terrace it stands on, with a stone nosing, so it reads as a stage facing the ground.
  for (const p of ground.podiums) {
    const t = p.t;
    const floor = (ground.padLevel(p.b) ?? 0) + 0.45;
    const ry = Math.atan2(-t.uz, t.ux);
    const us = p.b.pts.map(([x, z]) => (x - t.ox) * t.ux + (z - t.oz) * t.uz);
    const u0 = Math.min(...us) - 0.6;
    const u1 = Math.max(...us) + 0.6;
    const depth = 2.2;
    const bottom = t.lower - 0.3;
    const um = (u0 + u1) / 2;
    const vm = p.front - depth / 2 + 0.3;
    const x = t.ox + t.ux * um + t.vx * vm;
    const z = t.oz + t.uz * um + t.vz * vm;
    kit.add('concrete', new THREE.BoxGeometry(u1 - u0, floor - bottom, depth), x, (floor + bottom) / 2, z, ry);
    kit.add('stone', new THREE.BoxGeometry(u1 - u0 + 0.1, 0.08, 0.3), x - t.vx * (depth / 2 - 0.12), floor + 0.01, z - t.vz * (depth / 2 - 0.12), ry);
    physics.addBox({ x, y: (floor + bottom) / 2, z, hx: (u1 - u0) / 2, hy: (floor - bottom) / 2, hz: depth / 2, rotY: ry });
    // One step down in front, so no riser is taller than a terrace.
    const sx = x - t.vx * (depth / 2 + 0.25);
    const sz = z - t.vz * (depth / 2 + 0.25);
    const stepTop = floor - 0.45;
    kit.add('concrete', new THREE.BoxGeometry(u1 - u0, stepTop - bottom, 0.5), sx, (stepTop + bottom) / 2, sz, ry);
    physics.addBox({ x: sx, y: (stepTop + bottom) / 2, z: sz, hx: (u1 - u0) / 2, hy: (stepTop - bottom) / 2, hz: 0.25, rotY: ry });
  }
}

/** Steep graded banks get stone pitching (dry masonry), as hillside campuses here do. */
function paintBanks(canvas: HTMLCanvasElement, ground: CampusGround): void {
  const ctx = canvas.getContext('2d')!;
  const S = canvas.width;
  const px = S / (WORLD_HALF * 2);
  const rng = mulberry32(77);
  const cell = 1;
  for (let z = -WORLD_HALF; z < WORLD_HALF; z += cell) {
    for (let x = -WORLD_HALF; x < WORLD_HALF; x += cell) {
      const slope = ground.slopeAt(x + 0.5, z + 0.5);
      if (slope < 0.7) continue;
      if (ground.classAt(x + 0.5, z + 0.5) === CLS.building) continue;
      // Grey-brown stones with darker mortar lines; steeper = more stone, less grass.
      const k = Math.min(1, (slope - 0.7) / 0.4);
      const v = 120 + Math.floor(rng() * 50);
      ctx.globalAlpha = 0.55 + 0.4 * k;
      ctx.fillStyle = `rgb(${v + 8},${v + 2},${v - 10})`;
      ctx.fillRect((x + WORLD_HALF) * px, (z + WORLD_HALF) * px, cell * px + 0.5, cell * px + 0.5);
      ctx.fillStyle = 'rgba(60,56,50,0.7)';
      const sx = (x + WORLD_HALF) * px;
      const sz = (z + WORLD_HALF) * px;
      ctx.fillRect(sx, sz + cell * px * (0.3 + rng() * 0.4), cell * px, Math.max(1, px * 0.06));
      ctx.fillRect(sx + cell * px * rng(), sz, Math.max(1, px * 0.06), cell * px);
    }
  }
  ctx.globalAlpha = 1;
}

/** Textured see-through panels (grills, chain-link): quads between two points, merged into one mesh. */
class Panels {
  private pos: number[] = [];
  private uv: number[] = [];
  private nrm: number[] = [];

  /** A vertical panel from (x0, z0) to (x1, z1), bottom at y, height h; u repeats per metre. */
  add(x0: number, z0: number, x1: number, z1: number, y: number, h: number, inset: number): void {
    const len = Math.hypot(x1 - x0, z1 - z0);
    if (len < 0.05) return;
    const ux = (x1 - x0) / len;
    const uz = (z1 - z0) / len;
    const a = [x0 + ux * inset, z0 + uz * inset];
    const b = [x1 - ux * inset, z1 - uz * inset];
    const u1 = len - 2 * inset;
    const quad = [[a[0], y, a[1], 0, 0], [b[0], y, b[1], u1, 0], [b[0], y + h, b[1], u1, 1], [a[0], y + h, a[1], 0, 1]];
    for (const i of [0, 1, 2, 0, 2, 3]) {
      const q = quad[i];
      this.pos.push(q[0], q[1], q[2]);
      this.uv.push(q[3], q[4]);
      this.nrm.push(uz, 0, -ux);
    }
  }

  build(group: THREE.Group, tex: THREE.Texture, name: string): void {
    if (!this.pos.length) return;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nrm, 3));
    const m = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map: tex, alphaTest: 0.45, side: THREE.DoubleSide, roughness: 0.55, metalness: 0.5 }));
    m.castShadow = true;
    m.receiveShadow = true;
    m.name = name;
    group.add(m);
  }
}

/** Iron grill: vertical bars (about 11 cm apart) between two flat rails; repeats per metre. */
function grillTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 128;
  c.height = 128;
  const x = c.getContext('2d')!;
  x.fillStyle = '#26282a';
  for (let i = 0; i < 9; i += 1) x.fillRect(i * (128 / 9) + 4, 0, 4, 128);
  x.fillRect(0, 2, 128, 7);
  x.fillRect(0, 119, 128, 7);
  // Spear tips along the top rail.
  for (let i = 0; i < 9; i += 1) x.fillRect(i * (128 / 9) + 3, 0, 6, 3);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** Galvanised chain-link: a diamond weave (about 5 cm openings); repeats per metre. */
function chainTexture(): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 256;
  const x = c.getContext('2d')!;
  x.strokeStyle = '#9aa0a2';
  x.lineWidth = 2.2;
  const s = 256 / 20;
  for (let i = -20; i < 40; i += 1) {
    x.beginPath();
    x.moveTo(i * s, 0);
    x.lineTo(i * s + 256, 256);
    x.stroke();
    x.beginPath();
    x.moveTo(i * s, 256);
    x.lineTo(i * s + 256, 0);
    x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(1, 1.8);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

function intersect(a: Pt, b: Pt, c: Pt, d: Pt): Pt | null {
  const r = [b[0] - a[0], b[1] - a[1]];
  const s = [d[0] - c[0], d[1] - c[1]];
  const den = r[0] * s[1] - r[1] * s[0];
  if (Math.abs(den) < 1e-9) return null;
  const t = ((c[0] - a[0]) * s[1] - (c[1] - a[1]) * s[0]) / den;
  const u = ((c[0] - a[0]) * r[1] - (c[1] - a[1]) * r[0]) / den;
  if (t < 0 || t > 1 || u < 0 || u > 1) return null;
  return [a[0] + r[0] * t, a[1] + r[1] * t];
}

// ==================================================================== trees

/**
 * The campus plants, from the Poly Haven models (scripts/build-trees.mjs, loaded by treeModels.ts), with how
 * common each is within its kind: broadleaf shade trees (the island trees), young firs, small trees (Searsia
 * burchellii) and garden bushes (Searsia lucida and the small burchellii).
 */
const PLANTS = {
  broad: [['island01', 0.5], ['island02', 0.32], ['island03', 0.18]],
  conifer: [['fir_a', 0.4], ['fir_b', 0.35], ['fir_c', 0.25]],
  small: [['searsia_l', 0.55], ['searsia_m', 0.45]],
  bush: [['lucida_a', 0.3], ['lucida_b', 0.3], ['lucida_d', 0.2], ['searsia_s', 0.2]],
} as const;
type PlantKind = keyof typeof PLANTS;
/** Scale limits per kind (the models stand 1.4 to 8.7 m): beyond them the leaves would look too big or too small. */
const PLANT_SCALE: Record<PlantKind, [number, number]> = { broad: [0.9, 3.2], conifer: [0.8, 2.6], small: [0.7, 1.7], bush: [0.65, 1.2] };
/** Largest trunk collision radius (m, at scale 1): multi-stemmed bases spread wider than one trunk. Bushes: none. */
const TRUNK_CAP: Record<PlantKind, number> = { broad: 0.24, conifer: 0.07, small: 0.09, bush: 0 };

/**
 * Plants the campus trees and bushes, instanced per model part. Each model has three levels of detail; each
 * frame only the instances the camera can use are drawn: the full model close by, the middle level out to shadow
 * range (both for every instance there, so trees behind the camera still cast shadows into view), and beyond
 * that the light level for the instances inside the view. `crowns` gets each tree's position and crown radius
 * (for the leaf litter under it). Returns the per-frame update.
 */
function plantTrees(
  group: THREE.Group, o: WorldOptions, ground: CampusGround, physics: PhysicsWorld, kit: Map<string, TreeModel>, crowns: { x: number; z: number; r: number }[] = [],
  /** The walk-in buildings' outlines and roof levels (world y): trees keep their limbs out of these. */
  walls: { pts: Pt[]; top: number }[] = [],
): (camera: THREE.Camera) => void {
  const bounds = (pts: Pt[]) => ({
    x0: Math.min(...pts.map((p) => p[0])), x1: Math.max(...pts.map((p) => p[0])),
    z0: Math.min(...pts.map((p) => p[1])), z1: Math.max(...pts.map((p) => p[1])),
  });
  const { preset } = o;
  const models: { model: TreeModel; kind: PlantKind }[] = [];
  const index = new Map<string, number>();
  for (const kind of Object.keys(PLANTS) as PlantKind[]) {
    for (const [id] of PLANTS[kind]) {
      const model = kit.get(id);
      if (!model) continue;
      index.set(id, models.length);
      models.push({ model, kind });
    }
  }

  const rng = mulberry32(1987);
  type Plant = { x: number; z: number; m: number; s: number };
  /** A model of this kind (by how common each is) and the scale that makes it about `h` metres tall. */
  const choose = (kind: PlantKind, h: number): { m: number; s: number } => {
    const list = PLANTS[kind].filter(([id]) => index.has(id));
    let r = rng() * list.reduce((sum, [, w]) => sum + w, 0);
    let id: string = list[list.length - 1][0];
    for (const [k, w] of list) {
      r -= w;
      if (r <= 0) {
        id = k;
        break;
      }
    }
    const m = index.get(id)!;
    const [lo, hi] = PLANT_SCALE[kind];
    return { m, s: Math.min(hi, Math.max(lo, h / models[m].model.height)) };
  };
  const trees: Plant[] = [];
  const shrubs: Plant[] = [];
  const garden = tccGarden(ground);
  const clear = (x: number, z: number, rad: number) => {
    // Nothing planted in TCC Park (its wall, agaves, benches and signboard).
    if (inGarden(garden, x, z, rad)) return false;
    for (const [dx, dz] of [[0, 0], [rad, 0], [-rad, 0], [0, rad], [0, -rad]]) {
      const c = ground.classAt(x + dx, z + dz);
      if (c !== CLS.grass && c !== CLS.soil) return false;
    }
    return true;
  };
  // Where the drone surveyed, the trees are the ones it saw (DATA.trees: crown position and height);
  // the planting below fills in only beyond the survey.
  const scan = scanGround();
  const surveyed = (x: number, z: number) => {
    if (!DATA.trees || !scan?.surface) return false;
    const i = Math.round(x + WORLD_HALF), j = Math.round(z + WORLD_HALF);
    return i >= 0 && j >= 0 && i < scan.n && j < scan.n && scan.surface[j * scan.n + i] !== 0;
  };
  // The survey sees crowns: one over a path, road or roof belongs to a trunk standing beside it,
  // not in the walkway (where the player and Kalki ran into it). Footpaths are classed as paving
  // like the yards (where trees do stand), so they are tested against their own lines, paved at
  // least 1.8 m wide as paint.ts lays them.
  const walkSegs: { a: Pt; b: Pt; half: number }[] = [];
  for (const l of [...DATA.lines, ...approaches()]) {
    if (l.area || l.pts.length < 2 || !WALK_KINDS.test(l.kind)) continue;
    for (let i = 0; i < l.pts.length - 1; i += 1) walkSegs.push({ a: l.pts[i], b: l.pts[i + 1], half: Math.max(1.8, l.w) / 2 });
  }
  const trunkOk = (x: number, z: number) => {
    for (const [dx, dz] of [[0, 0], [0.45, 0], [-0.45, 0], [0, 0.45], [0, -0.45]]) {
      const c = ground.classAt(x + dx, z + dz);
      if (c === CLS.building || c === CLS.road || c === CLS.path) return false;
    }
    return !walkSegs.some((s) => segDist(x, z, s.a, s.b).d < s.half + 0.45) && !DOOR_LANES.some((d) => segDist(x, z, d.a, d.b).d < 1.4 + 0.45);
  };
  for (const [sx, sz, h] of DATA.trees ?? []) {
    let x = sx, z = sz;
    if (!trunkOk(x, z)) {
      let found = false;
      for (let rad = 0.75; rad <= 3 && !found; rad += 0.75) {
        for (let k = 0; k < 12; k += 1) {
          const a = (k / 12) * Math.PI * 2;
          if (trunkOk(sx + Math.cos(a) * rad, sz + Math.sin(a) * rad)) {
            x = sx + Math.cos(a) * rad;
            z = sz + Math.sin(a) * rad;
            found = true;
            break;
          }
        }
      }
      if (!found) continue;
    }
    // Low crowns are small trees; a tall one is sometimes a fir; the rest are broadleaf, scaled to the survey.
    const kind: PlantKind = h < 4.5 ? (rng() < 0.6 ? 'small' : 'broad') : h > 15 && rng() < (h > 19 ? 0.6 : 0.35) ? 'conifer' : 'broad';
    trees.push({ x, z, ...choose(kind, h) });
  }
  // Mapped trees.
  for (const p of DATA.points) if (p.kind === 'tree' && !surveyed(p.x, p.z) && clear(p.x, p.z, 0.8)) trees.push({ x: p.x, z: p.z, ...choose('broad', range(rng, 6, 11)) });
  const density = preset.vegetationDensity;
  // Parks, lawns and the orchard.
  for (const a of DATA.areas) {
    const per = a.kind === 'park' ? 140 : a.kind === 'orchard' ? 60 : a.kind === 'scrub' ? 50 : a.kind === 'grass' ? 380 : 0;
    if (!per) continue;
    const rect = orientedRect(a.pts);
    const area = Math.abs(polyArea(a.pts));
    const n = Math.round((area / per) * density);
    for (let i = 0; i < n * 3 && n > 0; i += 1) {
      const u = range(rng, -rect.hl, rect.hl);
      const v = range(rng, -rect.hw, rect.hw);
      const x = rect.cx + u * Math.cos(rect.angle) - v * Math.sin(rect.angle);
      const z = rect.cz + u * Math.sin(rect.angle) + v * Math.cos(rect.angle);
      if (!pointInPoly(x, z, a.pts) || !clear(x, z, 2.5)) continue;
      if (surveyed(x, z) && a.kind !== 'scrub' && !(a.kind === 'park' && rng() < 0.4)) continue;
      if (a.kind === 'scrub' || (a.kind === 'park' && rng() < 0.4)) shrubs.push({ x, z, ...choose('bush', range(rng, 1.2, 2.3)) });
      else if (a.kind === 'orchard') trees.push({ x, z, ...choose(rng() < 0.5 ? 'small' : 'broad', range(rng, 3.5, 5.5)) });
      else trees.push({ x, z, ...choose('broad', range(rng, 6, 13)) });
      if ((i + 1) / 3 >= n) break;
    }
  }
  // A row of trees just inside the boundary wall.
  const ring = DATA.boundary;
  const [ccx, ccz] = centroid(ring);
  for (let i = 0; i < ring.length; i += 1) {
    const a = ring[i];
    const b = ring[(i + 1) % ring.length];
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    for (let s = 4; s < len; s += 9 / density) {
      const t = s / len;
      let x = a[0] + (b[0] - a[0]) * t;
      let z = a[1] + (b[1] - a[1]) * t;
      const dx = ccx - x;
      const dz = ccz - z;
      const d = Math.hypot(dx, dz);
      x += (dx / d) * 4;
      z += (dz / d) * 4;
      if (!surveyed(x, z) && clear(x, z, 2.5) && rng() < 0.75) trees.push({ x, z, ...(rng() < 0.25 ? choose('conifer', range(rng, 11, 18)) : choose('broad', range(rng, 8, 14))) });
    }
  }
  // Shrubs at the foot of campus buildings.
  for (const bd of DATA.buildings) {
    if (!bd.inside) continue;
    for (let i = 0; i < bd.pts.length; i += 1) {
      const a = bd.pts[i];
      const b = bd.pts[(i + 1) % bd.pts.length];
      const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
      if (len < 6) continue;
      for (let s = 2; s < len - 2; s += 4.5) {
        if (rng() > 0.35 * density) continue;
        const t = s / len;
        const [cx, cz] = centroid(bd.pts);
        let x = a[0] + (b[0] - a[0]) * t;
        let z = a[1] + (b[1] - a[1]) * t;
        const dx = x - cx;
        const dz = z - cz;
        const d = Math.hypot(dx, dz) || 1;
        x += (dx / d) * 2.2;
        z += (dz / d) * 2.2;
        if (clear(x, z, 0.6)) shrubs.push({ x, z, ...choose('bush', range(rng, 1, 1.8)) });
      }
    }
  }
  // Lamachaur beyond the wall: gardens, field edges and hillside trees.
  const outsideN = Math.round(1500 * density);
  for (let i = 0; i < outsideN * 4 && trees.length < 5000; i += 1) {
    const x = range(rng, -WORLD_HALF + 5, WORLD_HALF - 5);
    const z = range(rng, -WORLD_HALF + 5, WORLD_HALF - 5);
    if (pointInPoly(x, z, ring) || surveyed(x, z)) continue;
    // Clumped: keep candidates where a coarse noise field is high.
    if (hash2(Math.floor(x / 35), Math.floor(z / 35), 9) < 0.45) continue;
    if (!clear(x, z, 3)) continue;
    trees.push({ x, z, ...(rng() < 0.3 ? choose('conifer', range(rng, 10, 18)) : choose('broad', range(rng, 7, 14))) });
  }

  // Instanced meshes per model part and level of detail. Low (phones, integrated GPUs) skips the full models.
  const heroR = preset.terrainLow ? 0 : Math.min(40, preset.shadowRange * 0.45);
  const nearR = preset.shadowRange + 10;
  // Beyond this nothing is drawn: on Low only (phones, integrated GPUs), where the fog has thickened.
  const maxR = preset.terrainLow ? 340 : Infinity;
  const dummy = new THREE.Object3D();
  const col = new THREE.Color();
  interface Bucket { mesh: THREE.InstancedMesh; lod: number }
  interface Set_ { n: number; mat: Float32Array; col: Float32Array; sphere: Float32Array; buckets: Bucket[] }
  const sets: Set_[] = [];
  const place = (list: Plant[], collide: boolean) => {
    models.forEach(({ model, kind }, mi) => {
      const mine = list.filter((t) => t.m === mi);
      if (!mine.length) return;
      const n = mine.length;
      const set: Set_ = { n, mat: new Float32Array(n * 16), col: new Float32Array(n * 3), sphere: new Float32Array(n * 4), buckets: [] };
      const reach = Math.max(model.height * 0.55, model.crownRadius) + 1;
      mine.forEach((t, i) => {
        // Sunk a little (more for big ones) so roots meet uneven ground.
        const y = ground.heightAt(t.x, t.z) - 0.05 * Math.max(1, t.s);
        dummy.position.set(t.x, y, t.z);
        dummy.rotation.set(0, hash2(t.x * 7, t.z * 7, 4) * Math.PI * 2, 0);
        dummy.scale.setScalar(t.s);
        dummy.updateMatrix();
        dummy.matrix.toArray(set.mat, i * 16);
        const v = 0.86 + hash2(t.x, t.z, 6) * 0.26;
        col.setRGB(v, v * (0.97 + hash2(t.z, t.x, 8) * 0.06), v * 0.92);
        col.toArray(set.col, i * 3);
        set.sphere.set([t.x, y + model.height * 0.5 * t.s, t.z, reach * t.s], i * 4);
      });
      model.lods.forEach((parts, lod) => {
        if (lod === 0 && heroR <= 0) return;
        for (const p of parts) {
          const mesh = new THREE.InstancedMesh(p.geometry, p.material, n);
          mesh.name = `${model.id}|${lod}|${p.depth ? 'leaves' : 'wood'}`;
          mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(n * 3), 3);
          mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
          mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
          mesh.count = 0;
          mesh.visible = false;
          // Only the levels within shadow range cast shadows; the far ones are past the shadow map anyway.
          mesh.castShadow = preset.shadows && lod < 2;
          mesh.receiveShadow = true;
          mesh.frustumCulled = false;
          if (p.depth) mesh.customDepthMaterial = p.depth;
          group.add(mesh);
          set.buckets.push({ mesh, lod });
        }
      });
      sets.push(set);
      const cap = TRUNK_CAP[kind];
      if (collide && cap > 0) {
        const r = Math.min(model.trunkRadius, cap);
        for (const t of mine) physics.tag(physics.addCylinder(t.x, ground.heightAt(t.x, t.z) - 0.2, t.z, 1.8, r * t.s + 0.05), 'wood');
      }
    });
  };
  // Walk-in buildings show their rooms, so nothing grows into them: no trunk inside one or against its wall, and no
  // branch or leaf below its roof reaching more than 0.3 m through a wall (the island trees' low limbs spread 5 m
  // and came through A block's lobby wall, G Block's ceiling). A tree that would is made smaller; one that would have
  // to be under 60 % of its size is not planted. Over the roof, a crown may spread as it likes.
  const walkIn = walls.map((w) => ({ ...w, box: bounds(w.pts) }));
  /** Distance from (x, z) to the nearest walk-in wall (-1 inside one), and that building's roof level. */
  const wallGap = (x: number, z: number, within: number): { d: number; top: number } => {
    let best = { d: Infinity, top: -Infinity };
    for (const w of walkIn) {
      if (x < w.box.x0 - within || x > w.box.x1 + within || z < w.box.z0 - within || z > w.box.z1 + within) continue;
      if (pointInPoly(x, z, w.pts)) return { d: -1, top: w.top };
      for (let i = 0; i < w.pts.length; i += 1) {
        const d = segDist(x, z, w.pts[i], w.pts[(i + 1) % w.pts.length]).d;
        if (d < best.d) best = { d, top: w.top };
      }
    }
    return best;
  };
  /** Per model: its widest reach (model units) from the trunk at or below each half metre of height (wood and leaves). */
  const reachBelow = models.map(({ model }) => {
    const bins: number[] = [];
    for (const parts of model.lods.slice(0, 2)) {
      for (const p of parts) {
        const a = p.geometry.attributes.position;
        for (let i = 0; i < a.count; i += 1) {
          const b = Math.max(0, Math.floor(a.getY(i) / 0.5));
          bins[b] = Math.max(bins[b] ?? 0, Math.hypot(a.getX(i), a.getZ(i)));
        }
      }
    }
    for (let i = 1; i < bins.length; i += 1) bins[i] = Math.max(bins[i] ?? 0, bins[i - 1] ?? 0);
    return (h: number) => (bins.length ? bins[Math.max(0, Math.min(bins.length - 1, Math.floor(h / 0.5)))] ?? 0 : 0);
  });
  let felled = 0;
  let trimmed = 0;
  let walled = 0;
  for (let i = trees.length - 1; i >= 0; i -= 1) {
    const t = trees[i];
    const reach = reachBelow[t.m];
    const g = wallGap(t.x, t.z, models[t.m].model.crownRadius * t.s * 3 + 8);
    if (g.d < 0.6) {
      trees.splice(i, 1);
      walled += 1;
      continue;
    }
    const above = g.top - ground.heightAt(t.x, t.z);
    let s = t.s;
    for (let k = 0; k < 4 && reach(above / s) * s > g.d + 0.3; k += 1) s *= (g.d + 0.3) / (reach(above / s) * s);
    if (s >= t.s) continue;
    if (s < t.s * 0.6) {
      trees.splice(i, 1);
      felled += 1;
    } else {
      t.s = s;
      trimmed += 1;
    }
  }
  for (let i = shrubs.length - 1; i >= 0; i -= 1) if (wallGap(shrubs[i].x, shrubs[i].z, 2).d < 0.4) shrubs.splice(i, 1);
  if (walled + felled + trimmed) console.info(`Campus Quest: trees by walk-in buildings: ${walled} trunks in or against a wall and ${felled} too big for the gap not planted, ${trimmed} smaller (of ${trees.length + walled + felled})`);
  place(trees, true);
  place(shrubs, false);
  for (const t of trees) crowns.push({ x: t.x, z: t.z, r: models[t.m].model.crownRadius * t.s });
  // The trees along the campus roads have their trunks painted, red and white bands to a metre (as filmed): within
  // 5 m of a campus road's edge, inside the wall (streetFurniture.ts; two meshes for all of them).
  {
    const roads = DATA.lines.filter((l) => !l.area && l.pts.length > 1 && /^(service|residential|unclassified|tertiary|living_street)$/.test(l.kind) && l.surface !== 'unpaved');
    const painted = new Kit();
    let n = 0;
    for (const t of trees) {
      if (!pointInPoly(t.x, t.z, DATA.boundary)) continue;
      const near = roads.some((l) => l.pts.some((p, i) => i > 0 && segDist(t.x, t.z, l.pts[i - 1], p).d < l.w / 2 + 5));
      if (!near) continue;
      const r = Math.min(0.32, models[t.m].model.trunkRadius * t.s) * 1.08 + 0.01;
      paintedTrunk(painted, t.x, ground.heightAt(t.x, t.z), t.z, r);
      n += 1;
    }
    if (n) painted.build(group);
  }

  // Re-sort only when the camera has moved or turned enough; the view test is widened so small turns stay covered.
  const frustum = new THREE.Frustum();
  const pv = new THREE.Matrix4();
  const lastPos = new THREE.Vector3(Infinity, 0, 0);
  const lastDir = new THREE.Vector3();
  const dir = new THREE.Vector3();
  const sphere = new THREE.Sphere();
  const most = Math.max(1, ...sets.map((s) => s.n));
  const idx = [new Int32Array(most), new Int32Array(most), new Int32Array(most)];
  const fill = (mesh: THREE.InstancedMesh, set: Set_, list: Int32Array, count: number) => {
    const m = mesh.instanceMatrix.array as Float32Array;
    const c = mesh.instanceColor!.array as Float32Array;
    for (let k = 0; k < count; k += 1) {
      const i = list[k];
      m.set(set.mat.subarray(i * 16, i * 16 + 16), k * 16);
      c.set(set.col.subarray(i * 3, i * 3 + 3), k * 3);
    }
    mesh.count = count;
    mesh.visible = count > 0;
    mesh.instanceMatrix.clearUpdateRanges();
    mesh.instanceMatrix.addUpdateRange(0, count * 16);
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.clearUpdateRanges();
    mesh.instanceColor!.addUpdateRange(0, count * 3);
    mesh.instanceColor!.needsUpdate = true;
  };
  return (camera: THREE.Camera) => {
    camera.getWorldDirection(dir);
    if (camera.position.distanceToSquared(lastPos) < 4 && dir.dot(lastDir) > 0.9986) return;
    lastPos.copy(camera.position);
    lastDir.copy(dir);
    camera.updateMatrixWorld();
    pv.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(pv);
    const { x: cx, z: cz } = camera.position;
    for (const set of sets) {
      const count = [0, 0, 0];
      const sp = set.sphere;
      for (let i = 0; i < set.n; i += 1) {
        const dx = sp[i * 4] - cx;
        const dz = sp[i * 4 + 2] - cz;
        const d = Math.sqrt(dx * dx + dz * dz);
        if (d < heroR) {
          idx[0][count[0]++] = i;
          continue;
        }
        if (d < nearR) {
          idx[1][count[1]++] = i;
          continue;
        }
        if (d > maxR) continue;
        sphere.center.set(sp[i * 4], sp[i * 4 + 1], sp[i * 4 + 2]);
        sphere.radius = sp[i * 4 + 3] + d * 0.06 + 2;
        if (frustum.intersectsSphere(sphere)) idx[2][count[2]++] = i;
      }
      for (const b of set.buckets) fill(b.mesh, set, idx[b.lod], count[b.lod]);
    }
  };
}

// ==================================================================== mountains

/** Sky colours the mountains fade into with distance (bound to the live atmosphere by bindSky). */
const BACKDROP_SKY = { uHorizon: { value: new THREE.Color('#c9d6de') }, uZenith: { value: new THREE.Color('#3c78c2') }, uNightHaze: { value: 0 } };

/** GLSL-style smoothstep: works with the edges either way round (three's returns 0 when edge0 > edge1). */
function sstep(x: number, e0: number, e1: number): number {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Smooth value noise, 0..1. */
function vnoise(x: number, z: number, seed: number): number {
  const ix = Math.floor(x);
  const iz = Math.floor(z);
  const fx = x - ix;
  const fz = z - iz;
  const ux = fx * fx * (3 - 2 * fx);
  const uz = fz * fz * (3 - 2 * fz);
  const a = hash2(ix, iz, seed);
  const b = hash2(ix + 1, iz, seed);
  const c = hash2(ix, iz + 1, seed);
  const d = hash2(ix + 1, iz + 1, seed);
  return a + (b - a) * ux + (c - a) * uz + (a - b - c + d) * ux * uz;
}

/** Fractal noise, 0..1. */
function fbm(x: number, z: number, seed: number, octaves = 5): number {
  let s = 0;
  let a = 0.5;
  let n = 0;
  for (let i = 0; i < octaves; i += 1) {
    s += a * vnoise(x, z, seed + i);
    n += a;
    x = x * 2.03 + 17.1;
    z = z * 2.03 + 5.3;
    a *= 0.5;
  }
  return s / n;
}

/** Ridged multifractal, about 0..1: knife-edge crests, with fine detail only on the crests (as erosion leaves it). */
function ridged(x: number, z: number, seed: number, octaves = 6): number {
  let s = 0;
  let a = 0.5;
  let w = 1;
  let n = 0;
  for (let i = 0; i < octaves; i += 1) {
    let r = 1 - Math.abs(vnoise(x, z, seed + i) * 2 - 1);
    r *= r * w;
    w = Math.min(1, r * 1.8);
    s += a * r;
    n += a;
    x = x * 2.1 + 3.7;
    z = z * 2.1 + 9.1;
    a *= 0.5;
  }
  return s / n;
}

/**
 * A heightfield ring around the camera: columns by bearing (degrees clockwise from north),
 * rows by radius. The nearest row drops to y −40 so no gap shows under it. `paint` gets each
 * vertex's height and upward normal and returns its distance haze (0..1).
 */
function ringField(
  from: number, to: number, step: number, r0: number, r1: number, rows: number,
  height: (deg: number, r: number) => number,
  paint: (deg: number, r: number, y: number, ny: number, out: THREE.Color) => number,
): THREE.BufferGeometry {
  const cols = Math.round((to - from) / step) + 1;
  const pos = new Float32Array(cols * (rows + 1) * 3);
  for (let i = 0; i < cols; i += 1) {
    const deg = from + i * step;
    const a = (deg * Math.PI) / 180;
    for (let j = 0; j <= rows; j += 1) {
      const r = r0 + ((r1 - r0) * j) / rows;
      const k = (i * (rows + 1) + j) * 3;
      // North is −z; bearings run clockwise (east = +x).
      pos[k] = Math.sin(a) * r;
      pos[k + 1] = j === 0 ? -40 : height(deg, r);
      pos[k + 2] = -Math.cos(a) * r;
    }
  }
  const idx: number[] = [];
  for (let i = 0; i < cols - 1; i += 1) {
    for (let j = 0; j < rows; j += 1) {
      const a = i * (rows + 1) + j;
      const b = a + rows + 1;
      idx.push(a, b, a + 1, a + 1, b, b + 1);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const nrm = geo.getAttribute('normal') as THREE.BufferAttribute;
  const col = new Float32Array(pos.length);
  const haze = new Float32Array(pos.length / 3);
  const c = new THREE.Color();
  for (let i = 0; i < cols; i += 1) {
    const deg = from + i * step;
    for (let j = 0; j <= rows; j += 1) {
      const v = i * (rows + 1) + j;
      const r = r0 + ((r1 - r0) * j) / rows;
      haze[v] = paint(deg, r, pos[v * 3 + 1], nrm.getY(v), c);
      col[v * 3] = c.r;
      col[v * 3 + 1] = c.g;
      col[v * 3 + 2] = c.b;
    }
  }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setAttribute('haze', new THREE.BufferAttribute(haze, 1));
  geo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), r1 + 50);
  return geo;
}

/**
 * The view north from Lamachaur: forested foothills, then the snow wall of the Annapurna
 * range with the fishtail summit of Machhapuchhre almost due north-north-east. Real terrain
 * (ridged spurs, gullies, snow that slides off the steep faces), lit by the game's own sun
 * and sky light so it darkens at dusk and goes silver under the moon, and faded into the sky
 * colour with distance. A camera-centred ring inside the sky dome; sizes are metres at about
 * 940 m, so the angles match the real view.
 */
function mountains(): THREE.Group {
  const g = new THREE.Group();
  g.name = 'backdrop';
  const peaks: { b: number; h: number; w: number; sharp?: number }[] = [
    { b: -62, h: 150, w: 7 }, // Dhaulagiri, far to the west-north-west
    { b: -40, h: 138, w: 6 },
    { b: -19, h: 172, w: 5 }, // Annapurna South
    { b: -11, h: 152, w: 4 }, // Hiunchuli
    { b: -3, h: 180, w: 5 }, // Annapurna I behind
    { b: 9, h: 208, w: 2.6, sharp: 1.15 }, // Machhapuchhre
    { b: 11.6, h: 194, w: 1.8, sharp: 1.15 }, // its second "fish tail" summit
    { b: 24, h: 174, w: 5 }, // Annapurna IV / II
    { b: 34, h: 184, w: 4.5 },
    { b: 52, h: 152, w: 6 }, // Lamjung Himal
    { b: 72, h: 142, w: 7 }, // Manaslu, faint in the east
  ];
  // Summit line: the named peaks over a continuous saw-toothed wall that sinks at the ends.
  const crest = (deg: number) => {
    let h = 0;
    for (const p of peaks) h = Math.max(h, p.h * Math.exp(-Math.pow(Math.abs(deg - p.b) / p.w, p.sharp ?? 1.5)));
    const wall = (96 + 34 * fbm(deg * 0.09, 0.5, 31, 3) + 16 * ridged(deg * 0.2, 1.5, 33, 3)) * sstep(Math.abs(deg), 98, 66);
    return Math.max(h, wall);
  };
  const H0 = 700;
  const HC = 925;
  const H1 = 990;
  const himalHeight = (deg: number, r: number) => {
    const top = crest(deg);
    const u = (deg * Math.PI) / 180 * 940;
    const v = Math.min(1, (r - H0) / (HC - H0));
    // Rising face toward the crest, falling gently behind it.
    const p = r <= HC ? Math.pow(sstep(v, 0, 1), 1.7) : 1 - 0.35 * ((r - HC) / (H1 - HC));
    // Spurs and gullies running down toward the viewer (noise stretched along the radius).
    const face = Math.pow(Math.sin(Math.PI * Math.min(v, 1)), 0.6);
    const fine = (ridged(u / 16, r / 16, 51, 3) - 0.3) * 9 * p;
    return Math.max(0, top * p + top * 0.55 * (spurAt(u, r) - 0.3) * face + fine);
  };
  const spurAt = (u: number, r: number) => ridged(u / 40, r / 80, 41);
  const snow = new THREE.Color('#eef2f8');
  const rockA = new THREE.Color('#4a4a4c');
  const rockB = new THREE.Color('#67635e');
  const forest = new THREE.Color('#2b3a26');
  const tmp = new THREE.Color();
  const himal = new THREE.Mesh(
    ringField(-100, 100, 0.25, H0, H1, 56, himalHeight, (deg, r, y, ny, out) => {
      const u = (deg * Math.PI) / 180 * 940;
      out.copy(rockA).lerp(rockB, fbm(u / 20, r / 20, 61, 3));
      out.lerp(forest, sstep(y, 52, 28));
      // Snow above the snow line, except on faces too steep to hold it (steeper allowed up high).
      const line = 66 + 16 * (fbm(u / 60, 0.3, 71, 3) - 0.5);
      const steep = 0.4 - 0.22 * sstep(y, 110, 180);
      // Bare rock ribs along the spur crests, snow filling the gullies between them.
      const rib = sstep(spurAt(u, r), 0.34, 0.5) * sstep(ny, 0.85, 0.55) * sstep(y, 200, 150);
      const s = sstep(y, line - 6, line + 14) * sstep(ny, steep - 0.12, steep + 0.08) * (1 - 0.6 * rib);
      out.lerp(tmp.copy(snow).multiplyScalar(0.9 + 0.1 * vnoise(u / 6, r / 6, 81)), s);
      // Thinner air higher up: the summits stand out crisper than their feet.
      return 0.44 - 0.3 * sstep(y, 30, 190) + 0.12 * sstep(Math.abs(deg), 40, 95);
    }),
    mountainMaterial(),
  );
  himal.renderOrder = -2;
  himal.frustumCulled = false;
  g.add(himal);

  // Forested foothills all round (the Pokhara valley rim), two or three ridges deep.
  const F0 = 590;
  const F1 = 810;
  const hillHeight = (deg: number, r: number) => {
    const u = (deg * Math.PI) / 180 * 800;
    const v = (r - F0) / (F1 - F0);
    // Lower to the north so the Himalaya shows over them; the valley's far rim to the south.
    const north = 1 - 0.35 * sstep(Math.cos((deg * Math.PI) / 180), 0.3, 0.9);
    const body = 18 + 62 * fbm(u / 240, r / 110, 91, 4);
    const crests = 16 * ridged(u / 80, r / 45, 101, 4);
    // Rises from the valley and falls away again behind (no sunlit plateau at the back).
    return (body + crests) * north * sstep(v, 0, 0.35) * sstep(v, 1, 0.7);
  };
  const dark = new THREE.Color('#203320');
  const green = new THREE.Color('#34492a');
  const field = new THREE.Color('#6b7445');
  const hills = new THREE.Mesh(
    ringField(-180, 180, 0.5, F0, F1, 26, hillHeight, (deg, r, y, ny, out) => {
      const u = (deg * Math.PI) / 180 * 800;
      out.copy(dark).lerp(green, fbm(u / 30, r / 30, 111, 3));
      // Terraced fields on the gentler, lower slopes.
      const terr = sstep(fbm(u / 70, r / 50, 121, 3), 0.52, 0.62) * sstep(ny, 0.8, 0.92) * sstep(y, 55, 25);
      out.lerp(field, terr * 0.8);
      return 0.2 + 0.32 * ((r - F0) / (F1 - F0));
    }),
    mountainMaterial(),
  );
  hills.renderOrder = -1;
  hills.frustumCulled = false;
  g.add(hills);
  return g;
}

let mountainMat: THREE.MeshStandardMaterial | null = null;

/** Lit by the scene's sun and sky light; the per-vertex `haze` fades it toward the sky near the horizon. */
function mountainMaterial(): THREE.MeshStandardMaterial {
  if (mountainMat) return mountainMat;
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0, fog: false });
  m.onBeforeCompile = (s) => {
    s.uniforms.uHorizon = BACKDROP_SKY.uHorizon;
    s.uniforms.uZenith = BACKDROP_SKY.uZenith;
    s.uniforms.uNightHaze = BACKDROP_SKY.uNightHaze;
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nattribute float haze;\nvarying float vHaze;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvHaze = haze;');
    s.fragmentShader = s.fragmentShader
      .replace('#include <common>', '#include <common>\nuniform vec3 uHorizon;\nuniform vec3 uZenith;\nuniform float uNightHaze;\nvarying float vHaze;')
      .replace('#include <opaque_fragment>', '#include <opaque_fragment>\nfloat hz = clamp(vHaze, 0.0, 1.0);\nhz += (1.0 - hz) * uNightHaze;\ngl_FragColor.rgb = mix(gl_FragColor.rgb, mix(uHorizon, uZenith, 0.16), hz);');
  };
  mountainMat = m;
  return m;
}

// ==================================================================== kerbs and edging

/**
 * The roads and paths are painted into the ground, flush with the lawn beside them, so on their own they read
 * as printed on it. Where a paved way meets grass or bare earth it now has a built edge: stone kerbs along the
 * campus roads as the tour video shows them (32 cm wide, 17 cm proud of the road, grey flags on top and rough
 * stone faces, the back battered down into the verge: the footpaths' material, one draw call), low stone edging
 * (4.5 cm) along the footpaths. Each stretch of edge
 * is one swept strip following the ground. None where the way meets other paving (a junction, a plaza, a car
 * park, a court), a building, a doorway or a flight of steps. Visual only: people, Kalki and the karts cross
 * them on the ground as before.
 */
function kerbs(kit: Kit, ground: CampusGround): void {
  const onCampus = (x: number, z: number) => pointInPoly(x, z, DATA.boundary);
  const steps = DATA.lines.filter((l) => l.kind === 'steps' && l.pts.length >= 2);
  type Edge = { mat: KitMat; half: number; w: number; h: number; road: boolean };
  const edgeOf = (l: LineData): Edge | null => {
    if (l.area || l.tunnel || l.pts.length < 2) return null;
    const paved = l.surface !== 'unpaved' && l.surface !== 'gravel' && l.surface !== 'dirt' && l.surface !== 'ground';
    if (/^(primary|secondary|tertiary|residential|unclassified|living_street)$/.test(l.kind) || (l.kind === 'service' && paved)) return { mat: 'pavers', half: l.w / 2, w: 0.32, h: 0.17, road: true };
    // The paved footpaths (the pavements along the roads, and the approaches the game adds, like the temple's) keep
    // a low stone edge, flat on the ground; the earth paths between the buildings have no edging.
    // (A raised paved footpath has its own built edges: footpathSlabs.)
    if (/^(footway|pedestrian|path|cycleway)$/.test(l.kind)) return slabbed(l) || (DATA.lines.includes(l) && !isPavement(l)) ? null : { mat: 'stone', half: Math.max(1.8, l.w) / 2, w: 0.1, h: 0.045, road: false };
    return null;
  };
  const soft = (c: number) => c === CLS.grass || c === CLS.soil;
  // A road keeps its kerb along a footpath beside it too (the usual road-and-pavement edge); a footpath's
  // edging is only against grass or earth.
  const edged = (e: Edge, c: number) => soft(c) || (e.road && c === CLS.path);
  const nearSteps = (x: number, z: number) => steps.some((s) => s.pts.some((p, i) => i > 0 && segDist(x, z, s.pts[i - 1], p).d < s.w / 2 + 1.2));
  const out = new Map<KitMat, number[]>();
  /** Sweeps one run of kerb centres (x, z, outward nx, nz) into triangles. */
  const sweep = (e: Edge, run: [number, number, number, number][]) => {
    const tri = out.get(e.mat) ?? [];
    out.set(e.mat, tri);
    // Profile across the kerb (u outward from the way, v up from the ground): inner face, chamfer, top, outer face.
    // A road's stone kerb: its top falls a little toward the verge and its back is battered down into the ground.
    const c = Math.min(0.025, e.h * 0.4);
    const prof: [number, number][] = e.road
      ? [[-e.w / 2, -0.1], [-e.w / 2, e.h - c], [-e.w / 2 + c, e.h], [e.w / 2 - 0.04, e.h - 0.025], [e.w / 2 + 0.06, -0.1]]
      : [[-e.w / 2, -0.1], [-e.w / 2, e.h - c], [-e.w / 2 + c, e.h], [e.w / 2, e.h], [e.w / 2, -0.1]];
    const ring = run.map(([x, z, nx, nz]) => {
      const y = ground.heightAt(x, z);
      return prof.map(([u, v]) => [x + nx * u, y + v, z + nz * u] as [number, number, number]);
    });
    const centre = (k: number) => {
      const [x, z] = run[k];
      return [x, ground.heightAt(x, z) + e.h / 2, z];
    };
    /** A triangle wound to face away from `mid` (the inside of the kerb). */
    const face = (a: number[], b: number[], cc: number[], mid: number[]) => {
      const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
      const vx = cc[0] - a[0], vy = cc[1] - a[1], vz = cc[2] - a[2];
      const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
      const o = [(a[0] + b[0] + cc[0]) / 3 - mid[0], (a[1] + b[1] + cc[1]) / 3 - mid[1], (a[2] + b[2] + cc[2]) / 3 - mid[2]];
      if (n[0] * o[0] + n[1] * o[1] + n[2] * o[2] >= 0) tri.push(...a, ...b, ...cc);
      else tri.push(...a, ...cc, ...b);
    };
    for (let i = 0; i + 1 < ring.length; i += 1) {
      const m0 = centre(i);
      const m1 = centre(i + 1);
      const mid = [(m0[0] + m1[0]) / 2, (m0[1] + m1[1]) / 2, (m0[2] + m1[2]) / 2];
      for (let j = 0; j + 1 < prof.length; j += 1) {
        face(ring[i][j], ring[i][j + 1], ring[i + 1][j + 1], mid);
        face(ring[i][j], ring[i + 1][j + 1], ring[i + 1][j], mid);
      }
    }
    // End caps (the profile as a fan), facing out of each end.
    for (const [k, next] of [[0, 1], [ring.length - 1, ring.length - 2]]) {
      const inward = centre(next);
      const r = ring[k];
      for (let j = 1; j + 1 < r.length; j += 1) face(r[0], r[j], r[j + 1], inward);
    }
  };
  for (const l of [...DATA.lines, ...approaches()]) {
    const e = edgeOf(l);
    if (!e) continue;
    for (const side of [-1, 1]) {
      let run: [number, number, number, number][] = [];
      const flush = () => {
        if (run.length >= 2) sweep(e, run);
        run = [];
      };
      for (let i = 0; i + 1 < l.pts.length; i += 1) {
        const [ax, az] = l.pts[i];
        const [bx, bz] = l.pts[i + 1];
        const len = Math.hypot(bx - ax, bz - az);
        if (len < 0.3) continue;
        const dx = (bx - ax) / len, dz = (bz - az) / len;
        // Outward normal on this side of the way.
        const nx = -dz * side, nz = dx * side;
        const k = Math.max(1, Math.ceil(len / 1.6));
        for (let s = 0; s <= k; s += 1) {
          const cx = ax + dx * (len * s) / k, cz = az + dz * (len * s) / k;
          const off = e.half + e.w / 2;
          const x = cx + nx * off, z = cz + nz * off;
          // What lies beyond the edge, far enough out to be past the painted way (the class grid is ~0.8 m).
          const ox = cx + nx * (e.half + e.w + 0.9), oz = cz + nz * (e.half + e.w + 0.9);
          // (Not round the IOE fountain's island: its own red kerb hugs its lawn, streetFurniture.ts.)
          const keep = onCampus(x, z) && edged(e, ground.classAt(ox, oz)) && !buildingContaining(x, z) && !inDoorLane(x, z, 0.2) && !nearSteps(x, z) && !nearFountainIsland(x, z, 1.2);
          if (keep) run.push([x, z, nx, nz]);
          else flush();
        }
        // A new stretch at every bend: each segment's edge is straight.
        flush();
      }
    }
  }
  for (const [mat, tri] of out) {
    if (!tri.length) continue;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3));
    g.computeVertexNormals();
    kit.add(mat, g, 0, 0, 0);
  }
}

// ==================================================================== raised footpaths

/** Height of a paved footpath's top over the ground beside it (m): a pavement, a step up from the road. */
const SLAB_H = 0.12;
const PAVED = /^(paved|asphalt|concrete|concrete:plates|paving_stones|sett|bricks)$/;

/** A mapped footpath built as a raised paved slab (footpathSlabs): paved, or a pavement along a road. */
function slabbed(l: LineData): boolean {
  if (l.area || l.tunnel || l.pts.length < 2 || !/^(footway|pedestrian|path|cycleway)$/.test(l.kind)) return false;
  if (l.surface === 'dirt' || l.surface === 'unpaved' || l.surface === 'gravel' || l.surface === 'ground' || l.surface === 'mud') return false;
  return PAVED.test(l.surface ?? '') || isPavement(l);
}

/**
 * The paved footpaths as built pavements, not paint on the ground: a slab SLAB_H high along each one, its top
 * following the ground, edges chamfered and its sides dropping below the ground, in the campus's grey stone flags over rubble faces (as the tour video shows them). A slab stops
 * short of the roads it crosses (a kerb step down to the road), of buildings, of plazas, car parks and courts
 * (paved already) and of steps. Each straight stretch (at most 2.5 m, tilted with the slope) is a walkway box
 * (GROUP.WALKWAY): the player steps up onto it and people walk on it (people.ts walkSurface), while vehicles don't
 * see it, so Kalki crosses a pavement smoothly instead of jolting over every edge.
 */
function footpathSlabs(kit: Kit, ground: CampusGround, physics: PhysicsWorld): void {
  const roads = DATA.lines.filter((r) => !r.area && !r.tunnel && r.pts.length >= 2 && /^(primary|secondary|tertiary|residential|unclassified|living_street|service|track)$/.test(r.kind));
  const steps = DATA.lines.filter((l) => l.kind === 'steps' && l.pts.length >= 2);
  const hard = DATA.areas.filter((a) => a.kind === 'plaza' || a.kind === 'parking' || a.kind === 'pitch');
  const near = (x: number, z: number, lines: LineData[], pad: number) => lines.some((r) => {
    for (let j = 0; j + 1 < r.pts.length; j += 1) if (segDist(x, z, r.pts[j], r.pts[j + 1]).d < r.w / 2 + pad) return true;
    return false;
  });
  /** The nearest road to (x, z): how far outside its carriageway (negative: on it), the nearest point of its centreline, its direction. */
  const nearestRoad = (x: number, z: number) => {
    let best = { gap: Infinity, cx: 0, cz: 0, half: 0, dx: 1, dz: 0 };
    for (const r of roads) {
      for (let j = 0; j + 1 < r.pts.length; j += 1) {
        const a = r.pts[j], b = r.pts[j + 1];
        const q = segDist(x, z, a, b);
        if (q.d - r.w / 2 >= best.gap) continue;
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const t = Math.max(0, Math.min(1, ((x - a[0]) * (b[0] - a[0]) + (z - a[1]) * (b[1] - a[1])) / (l * l)));
        best = { gap: q.d - r.w / 2, cx: a[0] + (b[0] - a[0]) * t, cz: a[1] + (b[1] - a[1]) * t, half: r.w / 2, dx: (b[0] - a[0]) / l, dz: (b[1] - a[1]) / l };
      }
    }
    return best;
  };
  const offRoad = (x: number, z: number) => nearestRoad(x, z).gap;
  /**
   * The slab's half width at a sample, or 0 where none goes: off the map's square, on a road (the path crosses it
   * there), in a building, on a plaza, car park or court, or at steps. Beside a road (a pavement) it narrows so
   * its edge stays 15 cm off the carriageway.
   */
  const widthAt = (x: number, z: number, half: number) => {
    if (Math.max(Math.abs(x), Math.abs(z)) > WORLD_HALF - 3 || buildingContaining(x, z) || hard.some((a) => pointInPoly(x, z, a.pts)) || near(x, z, steps, half + 0.4)) return 0;
    const w = Math.min(half, offRoad(x, z) - 0.15);
    return w < 0.6 ? 0 : w;
  };
  const tri: number[] = [];
  const v = new THREE.Vector3();
  /** A triangle wound to face away from `mid`. */
  const face = (a: number[], b: number[], c: number[], mid: number[]) => {
    const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
    const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
    v.set(uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx);
    const ox = (a[0] + b[0] + c[0]) / 3 - mid[0], oy = (a[1] + b[1] + c[1]) / 3 - mid[1], oz = (a[2] + b[2] + c[2]) / 3 - mid[2];
    if (v.x * ox + v.y * oy + v.z * oz >= 0) tri.push(...a, ...b, ...c);
    else tri.push(...a, ...c, ...b);
  };
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  let boxes = 0;
  /** One run of centre samples [x, z, tangent x, tangent z, half width]: swept, capped, and given its colliders. */
  const build = (run: [number, number, number, number, number][]) => {
    // A stub between a road and a plaza would be a stray block: a slab is at least 5 m long.
    let runLen = 0;
    for (let k = 1; k < run.length; k += 1) runLen += Math.hypot(run[k][0] - run[k - 1][0], run[k][1] - run[k - 1][1]);
    if (run.length < 2 || runLen < 5) return;
    metres += runLen;
    const c = 0.025;
    const prof = (half: number): [number, number][] => [[-half, -0.08], [-half, SLAB_H - c], [-half + c, SLAB_H], [half - c, SLAB_H], [half, SLAB_H - c], [half, -0.08]];
    const P = 6;
    const rings = run.map(([x, z, tx, tz, half]) => prof(half).map(([u, h]) => {
      const px = x - tz * u, pz = z + tx * u;
      return [px, ground.heightAt(px, pz) + h, pz];
    }));
    const mid = (k: number) => [run[k][0], ground.heightAt(run[k][0], run[k][1]) + SLAB_H * 0.4, run[k][1]];
    for (let k = 0; k + 1 < rings.length; k += 1) {
      const m = mid(k);
      for (let j = 0; j + 1 < P; j += 1) {
        face(rings[k][j], rings[k + 1][j], rings[k + 1][j + 1], m);
        face(rings[k][j], rings[k + 1][j + 1], rings[k][j + 1], m);
      }
    }
    for (const [k, next] of [[0, 1], [rings.length - 1, rings.length - 2]]) {
      const inward = mid(next);
      const r = rings[k];
      for (let j = 1; j + 1 < r.length; j += 1) face(r[0], r[j], r[j + 1], inward);
    }
    // Colliders: straight stretches of at most 2.5 m between samples (the ground under a longer one bows away from
    // its flat top), as wide as the narrowest sample in them.
    let a = 0;
    while (a < run.length - 1) {
      let b = a + 1;
      while (b < run.length - 1 && Math.hypot(run[b + 1][0] - run[a][0], run[b + 1][1] - run[a][1]) <= 2.5
        && Math.abs(run[b + 1][2] * run[a][2] + run[b + 1][3] * run[a][3]) > 0.995) b += 1;
      let half = Infinity;
      for (let k = a; k <= b; k += 1) half = Math.min(half, run[k][4]);
      const [ax, az] = run[a];
      const [bx, bz] = run[b];
      const len = Math.hypot(bx - ax, bz - az);
      if (len > 0.05) {
        const ya = ground.heightAt(ax, az), yb = ground.heightAt(bx, bz);
        const hy = (SLAB_H + 0.3) / 2;
        e.set(-Math.atan2(yb - ya, len), Math.atan2(bx - ax, bz - az), 0, 'YXZ');
        q.setFromEuler(e);
        // A walkway, not static scenery: people stand on it, Kalki's wheels roll over the ground beneath.
        physics.addBox({ x: (ax + bx) / 2, y: (ya + yb) / 2 + SLAB_H - hy, z: (az + bz) / 2, hx: half, hy, hz: len / 2 + 0.03, quat: { x: q.x, y: q.y, z: q.z, w: q.w } }, 0.7, GROUP.WALKWAY);
        boxes += 1;
      }
      a = b;
    }
  };
  let metres = 0;
  for (const l of [...DATA.lines, ...approaches()]) {
    if (!slabbed(l)) continue;
    const half = Math.max(1.6, l.w) / 2;
    let run: [number, number, number, number, number][] = [];
    /** Which side of the road a run that hugs one is on (+1 / -1; 0: not beside a road). */
    let runSide = 0;
    const flush = () => {
      build(run);
      run = [];
      runSide = 0;
    };
    for (let i = 0; i + 1 < l.pts.length; i += 1) {
      const [ax, az] = l.pts[i];
      const [bx, bz] = l.pts[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 0.2) continue;
      const tx = (bx - ax) / len, tz = (bz - az) / len;
      const k = Math.max(1, Math.ceil(len / 0.8));
      for (let s = 0; s <= k; s += 1) {
        // A bend's corner sample belongs to the next segment (its tangent), except at the path's end.
        if (s === k && i + 2 < l.pts.length) continue;
        let x = ax + tx * (len * s) / k, z = az + tz * (len * s) / k;
        // A footway the map draws over a road's edge (common along the service roads) is a pavement beside it:
        // moved out to the carriageway's edge on the side it was drawn, so it isn't paint on the road.
        const r = nearestRoad(x, z);
        if (r.gap < half + 0.15) {
          // Crossing the road (not running along it): the slab stops at the carriageway, a kerb step down.
          if (Math.abs(tx * r.dx + tz * r.dz) < 0.85) {
            if (r.gap < 0.15) flush();
            else {
              const w = widthAt(x, z, half);
              if (!w) flush();
              else run.push([x, z, tx, tz, w]);
            }
            continue;
          }
          const ox = x - r.cx, oz = z - r.cz;
          const ol = Math.hypot(ox, oz);
          const side = Math.sign(r.dx * oz - r.dz * ox);
          if (ol < 0.05 || !side || (runSide && side !== runSide)) {
            flush();
            continue;
          }
          runSide = side;
          x = r.cx + (ox / ol) * (r.half + 0.15 + half);
          z = r.cz + (oz / ol) * (r.half + 0.15 + half);
        }
        const w = widthAt(x, z, half);
        if (!w) flush();
        else run.push([x, z, tx, tz, w]);
      }
    }
    flush();
  }
  // A forecourt's rim (buildingOverrides.ts): a low stone edge (the kerbs' flags and faces), 6 cm proud, where its paving meets the
  // bank; none along the building's own walls.
  const rim: number[] = [];
  for (const a of DATA.areas) {
    if (!a.forecourtOf) continue;
    const pts = a.pts;
    for (let i = 0; i < pts.length; i += 1) {
      const [ax, az] = pts[i];
      const [bx, bz] = pts[(i + 1) % pts.length];
      const len = Math.hypot(bx - ax, bz - az);
      const mx = (ax + bx) / 2, mz = (az + bz) / 2;
      if (len < 0.3 || buildingContaining(mx + (bz - az) / len * 0.6, mz - (bx - ax) / len * 0.6) || buildingContaining(mx - (bz - az) / len * 0.6, mz + (bx - ax) / len * 0.6)) continue;
      const k = Math.max(1, Math.ceil(len / 1.5));
      for (let s = 0; s < k; s += 1) {
        const t0 = s / k, t1 = (s + 1) / k;
        const x0 = ax + (bx - ax) * t0, z0 = az + (bz - az) * t0, x1 = ax + (bx - ax) * t1, z1 = az + (bz - az) * t1;
        const y = Math.min(ground.heightAt(x0, z0), ground.heightAt(x1, z1));
        rim.push(x0, z0, x1, z1, y);
      }
    }
  }
  for (let i = 0; i < rim.length; i += 5) {
    const [x0, z0, x1, z1, y] = rim.slice(i, i + 5);
    const len = Math.hypot(x1 - x0, z1 - z0);
    kit.box('pavers', len + 0.02, 0.16, 0.14, (x0 + x1) / 2, y - 0.1, (z0 + z1) / 2, Math.atan2(z1 - z0, x0 - x1) + Math.PI);
  }
  if (!tri.length) return;
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3));
  g.computeVertexNormals();
  kit.add('pavers', g, 0, 0, 0);
  console.info(`[campus] raised footpaths: ${metres.toFixed(0)} m, ${boxes} colliders`);
}

// ==================================================================== Poly Haven props outdoors

/** Manhole covers in the campus roads, every 45 m or so (the props, and the road's decals keep off them). */
function manholeSpots(): { x: number; z: number; ry: number }[] {
  const out: { x: number; z: number; ry: number }[] = [];
  for (const l of DATA.lines) {
    if (l.area || !/^(residential|unclassified|service|living_street|tertiary)$/.test(l.kind) || l.surface === 'unpaved' || l.surface === 'gravel') continue;
    let run = 20;
    for (let i = 0; i < l.pts.length - 1; i += 1) {
      const [ax, az] = l.pts[i], [bx, bz] = l.pts[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      for (; run < len; run += 45) {
        const t = run / len;
        const side = (Math.round(run) % 2 ? 1 : -1) * l.w * 0.22;
        const x = ax + (bx - ax) * t - ((bz - az) / len) * side, z = az + (bz - az) * t + ((bx - ax) / len) * side;
        if (pointInPoly(x, z, DATA.boundary)) out.push({ x, z, ry: Math.atan2(bx - ax, bz - az) });
      }
      run -= len;
    }
  }
  return out;
}

let SPECIALS: THREE.MeshStandardMaterial | null = null;
/** The cafeteria A-frame's chalk (on a transparent ground, over the model's own blackboard): today's specials. */
function chalkSpecials(): THREE.MeshStandardMaterial {
  if (SPECIALS) return SPECIALS;
  const W = 256;
  const H = 373;
  const c = document.createElement('canvas');
  c.width = W;
  c.height = H;
  const x = c.getContext('2d')!;
  const font = (size: number) => `600 ${size}px "Segoe Print", "Bradley Hand", "Chalkboard SE", "Comic Sans MS", cursive`;
  const line = (s: string, y: number, size: number, color = 'rgba(245,243,232,0.93)') => {
    x.font = font(size);
    x.fillStyle = color;
    x.textAlign = 'center';
    x.fillText(s, W / 2, y);
  };
  line('TODAY', 46, 34, 'rgba(250,214,120,0.95)');
  x.strokeStyle = 'rgba(245,243,232,0.7)';
  x.lineWidth = 2;
  x.beginPath();
  x.moveTo(60, 58);
  x.lineTo(W - 60, 58);
  x.stroke();
  [['Momo', '100'], ['Chiya', '20'], ['Samosa', '25'], ['Chowmein', '90'], ['Sel roti', '30']].forEach(([name, price], i) => {
    line(name, 104 + i * 54, 26);
    line(`Rs ${price}`, 128 + i * 54, 19, 'rgba(236,233,220,0.8)');
  });
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  SPECIALS = new THREE.MeshStandardMaterial({ map: t, transparent: true, depthWrite: false, roughness: 0.95, polygonOffset: true, polygonOffsetFactor: -2 });
  return SPECIALS;
}

/**
 * Props around campus: flood lights round the sports ground and courts, security cameras high on the
 * corners of the bigger walk-in blocks (MITRA's eyes), clay planters beside some doorways, manhole
 * covers along the roads, the cafeteria's tables and monobloc chairs out front, tyres by the
 * automobile workshop and cement bags by the stores. Each is skipped where its model isn't in.
 */
function campusProps(o: {
  put: (id: PropId, x: number, z: number, ry: number, y?: number) => boolean;
  ground: CampusGround;
  physics: PhysicsWorld;
  footprints: { b: BuildingData; floor: number; top: number }[];
  walkIn: Map<BuildingData, Entrance>;
  /** Built shapes (the cafeteria's shelter). */
  kit: Kit;
  /** Rooms' own street doors (the cafeteria's), with their signs. */
  ownDoors: Entrance[];
  /** Where meshes of their own go (the shelter's roof sheet). */
  group: THREE.Group;
  /** Corrugated iron (UVs in metres): painted for a roof's top, bare for its underside. */
  tin: { top: THREE.Material; under: THREE.Material };
}): void {
  const { put, ground, physics, kit } = o;
  const onCampus = (x: number, z: number) => pointInPoly(x, z, DATA.boundary);
  /** A clear spot near (x, z) off roads, paths and doorways, or null. */
  const clear = (x: number, z: number, r: number): Pt | null => {
    const s = clearOfWays(x, z, r);
    return s && !buildingContaining(s[0], s[1]) && Math.hypot(s[0] - x, s[1] - z) < 1.5 ? s : null;
  };
  // Flood lights: the corners of the big grounds, the long sides of the courts, aimed at the middle.
  for (const a of DATA.areas) {
    if (a.kind !== 'pitch' || !onCampus(a.pts[0][0], a.pts[0][1])) continue;
    const r = orientedRect(a.pts);
    const ca = Math.cos(r.angle), sa = Math.sin(r.angle);
    const big = r.hl > 20;
    const spots: [number, number][] = big ? [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([u, v]) => [u * (r.hl + 1.6), v * (r.hw + 1.6)]) : [[0, r.hw + 1.4], [0, -(r.hw + 1.4)]];
    for (const [u, v] of spots) {
      const s = clear(r.cx + u * ca - v * sa, r.cz + u * sa + v * ca, 0.6);
      if (!s) continue;
      if (put('flood_lights', s[0], s[1], Math.atan2(r.cx - s[0], r.cz - s[1]))) physics.addBox({ x: s[0], y: ground.heightAt(s[0], s[1]) + 0.9, z: s[1], hx: 0.35, hy: 0.9, hz: 0.35 });
    }
  }
  // Security cameras: at two outside corners of each walk-in block of two storeys or more, bracketed to the
  // wall half a metre from the corner, looking out and back along the facade past it. Only where a wall
  // really stands on the outline there (a ray from just outside meets it): the temple's mapped outline is far
  // bigger than its shrine, and cameras placed on outlines hung in mid-air.
  for (const f of o.footprints) {
    const b = f.b;
    if (!b.inside || !b.name || f.top - f.floor < 5.5) continue;
    const pts = polyArea(b.pts) < 0 ? b.pts.slice().reverse() : b.pts;
    const n = pts.length;
    const y = f.floor + Math.min(f.top - f.floor - 0.8, 6.3);
    for (const k of [0, Math.floor(n / 2)]) {
      const c = pts[k];
      const prev = pts[(k - 1 + n) % n];
      const next = pts[(k + 1) % n];
      // The longer of the corner's two walls; outward is to the right of the outline's direction.
      const toNext = Math.hypot(next[0] - c[0], next[1] - c[1]) >= Math.hypot(prev[0] - c[0], prev[1] - c[1]);
      const o2 = toNext ? next : prev;
      const len = Math.hypot(o2[0] - c[0], o2[1] - c[1]);
      if (len < 2.5) continue;
      const tx = (o2[0] - c[0]) / len, tz = (o2[1] - c[1]) / len;
      const nx = toNext ? tz : -tz, nz = toNext ? -tx : tx;
      const mx = c[0] + tx * 0.55, mz = c[1] + tz * 0.55;
      const wallAt = (h: number) => physics.rayDistance(mx + nx * 1.2, h, mz + nz * 1.2, -nx, 0, -nz, 1.6);
      const d = wallAt(y + 0.15) ?? wallAt(f.floor + 1.4);
      if (d === null || Math.abs(d - 1.2) > 0.25 || buildingContaining(mx + nx * 0.6, mz + nz * 0.6)) continue;
      const wx = mx + nx * (1.2 - d), wz = mz + nz * (1.2 - d);
      const ax = nx * 0.82 - tx * 0.57, az = nz * 0.82 - tz * 0.57;
      put('security_camera_01', wx + nx * 0.29, wz + nz * 0.29, Math.atan2(ax, az), y);
    }
  }
  // Planters either side of about half the doorways, clear of the way in.
  for (const [b, e] of o.walkIn) {
    if (!b.name || hash2(Math.round(e.doorX), Math.round(e.doorZ), 31) > 0.5) continue;
    const ox = Math.sin(e.facing), oz = Math.cos(e.facing);
    const lx = -Math.cos(e.facing), lz = Math.sin(e.facing);
    for (const sd of [-1, 1]) {
      // Beyond the porch's cheek walls (they end 1.6 m either side of the door).
      const x = e.doorX + ox * 0.45 + lx * 2.2 * sd, z = e.doorZ + oz * 0.45 + lz * 2.2 * sd;
      if (!buildingContaining(x, z)) put('planter_pot_clay', x, z, e.facing);
    }
  }
  for (const m of manholeSpots()) put('water_manhole_cover', m.x, m.z, m.ry, ground.heightAt(m.x, m.z) - 0.035);
  // The cafeteria (mapped as a point in the building it shares): round tables with monobloc chairs
  // outside the wall nearest it, where Krishna Dai keeps his stall, and the menu board.
  const caf = DATA.points.find((q) => /cafeteria|canteen/i.test(q.name ?? ''));
  const cb = caf ? buildingContaining(caf.x, caf.z) : undefined;
  if (caf && cb) {
    let wall = { d: Infinity, px: caf.x, pz: caf.z, nx: 0, nz: 1 };
    for (let i = 0; i < cb.pts.length; i += 1) {
      const p0 = cb.pts[i];
      const p1 = cb.pts[(i + 1) % cb.pts.length];
      const sd = segDist(caf.x, caf.z, p0, p1);
      if (sd.d >= wall.d) continue;
      const len = Math.hypot(p1[0] - p0[0], p1[1] - p0[1]) || 1;
      let nx = (p1[1] - p0[1]) / len;
      let nz = -(p1[0] - p0[0]) / len;
      if (pointInPoly(sd.px + nx * 0.5, sd.pz + nz * 0.5, cb.pts)) {
        nx = -nx;
        nz = -nz;
      }
      wall = { d: sd.d, px: sd.px, pz: sd.pz, nx, nz };
    }
    // Laid out round the cafeteria's own door (its tables either side of the way in, under the shelter) when it has
    // one; otherwise outside the wall nearest its mapped point.
    const door = o.ownDoors.find((d) => /cafeteria|canteen/i.test(d.label ?? ''));
    const { px, pz, nx: ox, nz: oz } = door ? { px: door.doorX, pz: door.doorZ, nx: Math.sin(door.facing), nz: Math.cos(door.facing) } : wall;
    const lx = -oz, lz = ox;
    const facing = Math.atan2(ox, oz);
    for (const lat of [-3.4, 3.4]) {
      for (const out of [4.2, 7.2]) {
        const s = clear(px + ox * out + lx * lat, pz + oz * out + lz * lat, 1.5) ?? clear(px + ox * out + lx * lat, pz + oz * out + lz * lat, 1.0);
        if (!s || !put('round_wooden_table_01', s[0], s[1], 0)) continue;
        physics.addCylinder(s[0], ground.heightAt(s[0], s[1]), s[1], 0.38, 0.65);
        for (let c = 0; c < 3; c += 1) {
          const ang = c * ((Math.PI * 2) / 3) + lat;
          const x = s[0] + Math.sin(ang) * 1.0, z = s[1] + Math.cos(ang) * 1.0;
          put('plastic_monobloc_chair_01', x, z, Math.atan2(s[0] - x, s[1] - z));
        }
      }
    }
    const m = clear(px + ox * 1.3 - lx * 5.2, pz + oz * 1.3 - lz * 5.2, 0.6);
    if (m && put('standing_chalkboard_01', m[0], m[1], facing)) {
      physics.addBox({ x: m[0], y: ground.heightAt(m[0], m[1]) + 0.75, z: m[1], hx: 0.46, hy: 0.75, hz: 0.35, rotY: facing });
      // Today's specials chalked on both faces of the A-frame. Its boards (in the model: 0.77 m wide, from 0.32 to
      // 1.44 m up, 0.30 m out at the foot and 0.03 m at the top) lean 13.6° back from upright.
      const board = new THREE.Group();
      board.position.set(m[0], ground.heightAt(m[0], m[1]), m[1]);
      board.rotation.y = facing;
      for (const side of [0, Math.PI]) {
        const face = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 1.02), chalkSpecials());
        face.position.set(0.0135, 0.879, 0.169);
        face.rotation.x = -0.237;
        const turn = new THREE.Group();
        turn.rotation.y = side;
        turn.add(face);
        board.add(turn);
      }
      board.name = 'cafeteria-specials';
      o.group.add(board);
    }
    // The seating's shelter, as campus canteens have: a blue-painted corrugated iron roof on four steel posts over the
    // tables, falling gently away from the building (rain runs off the front), the way to the cafeteria's door left
    // clear between them. Skipped where a post would stand on a path, a road or in a building.
    const LAT = 5.4;
    const OUT0 = 2.6;
    const OUT1 = 8.6;
    const corners: Pt[] = [];
    for (const out of [OUT0, OUT1]) for (const lat of [-LAT, LAT]) corners.push([px + ox * out + lx * lat, pz + oz * out + lz * lat]);
    if (corners.every(([x, z]) => {
      const s = clear(x, z, 0.3);
      return !!s && Math.hypot(s[0] - x, s[1] - z) < 0.05;
    })) {
      const mid = (OUT0 + OUT1) / 2;
      const y0 = ground.heightAt(px + ox * mid, pz + oz * mid);
      // High enough to clear the door's signboard (it hangs from the floor, 2.52 to 3.38 m up, and the floor stands
      // above the ground out here): lower, the roof's back edge cut across the sign from everywhere out front.
      const floorY = (door && o.footprints.find((f) => f.b === door.building)?.floor) ?? y0;
      const back = Math.max(y0 + 2.95, floorY + 3.38 + 0.32);
      const front = back - 0.4;
      corners.forEach(([x, z], k) => {
        const gy = ground.heightAt(x, z);
        const top = (k < 2 ? back : front) - 0.06;
        kit.cyl('metal', 0.05, top - gy, x, gy, z, 8);
        physics.addCylinder(x, gy, z, (top - gy) / 2, 0.07);
      });
      const span = LAT * 2 + 0.3;
      // Beams along the back and the front, then the sheet resting on them.
      for (const [out, h] of [[OUT0, back], [OUT1, front]] as const) {
        kit.add('metal', new THREE.BoxGeometry(span, 0.1, 0.08), px + ox * out, h - 0.11, pz + oz * out, facing);
      }
      const depth = OUT1 - OUT0 + 0.8;
      const tilt = Math.atan2(back - front, OUT1 - OUT0);
      // The sheet: Poly Haven's corrugated iron with its UVs in metres, the ridges running down the slope; painted blue
      // on top, bare galvanised steel underneath (what you see sitting at the tables).
      const sheetW = span + 0.4;
      const sheetD = depth / Math.cos(tilt);
      for (const [mat, down] of [[o.tin.top, false], [o.tin.under, true]] as const) {
        const g = new THREE.PlaneGeometry(sheetW, sheetD);
        const uv = g.attributes.uv as THREE.BufferAttribute;
        for (let i = 0; i < uv.count; i += 1) uv.setXY(i, uv.getX(i) * sheetW, uv.getY(i) * sheetD);
        g.rotateX(down ? Math.PI / 2 : -Math.PI / 2);
        const m = new THREE.Mesh(g, mat);
        m.position.set(px + ox * mid, (back + front) / 2 - (down ? 0.035 : 0.02), pz + oz * mid);
        m.rotation.set(tilt, facing, 0, 'YXZ');
        m.castShadow = !down;
        m.receiveShadow = true;
        m.name = 'cafeteria-shelter';
        o.group.add(m);
      }
      // The gutter along the low edge.
      kit.add('metal', new THREE.BoxGeometry(span + 0.4, 0.08, 0.1), px + ox * (OUT1 + 0.4), front - 0.1, pz + oz * (OUT1 + 0.4), facing);
    }
  }
  // Tyres along the wall by the automobile workshop's door; cement bags stacked by a store's.
  const beside = (re: RegExp, draw: (x: number, z: number, along: [number, number], facing: number) => void) => {
    for (const [b, e] of o.walkIn) {
      if (!re.test(b.name ?? '')) continue;
      const ox = Math.sin(e.facing), oz = Math.cos(e.facing);
      const lx = -Math.cos(e.facing), lz = Math.sin(e.facing);
      draw(e.doorX + ox * 0.5 + lx * 2.6, e.doorZ + oz * 0.5 + lz * 2.6, [lx, lz], e.facing);
      return;
    }
  };
  beside(/automobile/i, (x, z, [lx, lz], f) => {
    for (let i = 0; i < 4; i += 1) put('old_tyre', x + lx * i * 0.2, z + lz * i * 0.2, f + Math.PI / 2, ground.heightAt(x, z) + 0.3);
  });
  beside(/\bstore\b/i, (x, z, [lx, lz], f) => {
    for (let c = 0; c < 2; c += 1) for (let h = 0; h < 3 - c; h += 1) put('cement_bag', x + lx * c * 0.5, z + lz * c * 0.5, f + (h % 2 ? 0.08 : -0.05), ground.heightAt(x, z) + h * 0.17);
  });
}
