// Painted interior walls, the way Nepali campus blocks are finished inside: emulsion over cement plaster on
// the wall (the plaster's grain and relief faint through the paint, touched-up patches a shade apart), and
// below it a dado of gloss oil paint, the green kind that takes the knocks of chair backs and shoes, worn
// through in places to the plaster (Poly Haven's painted_concrete). A darker line of the same paint caps the
// dado; the foot of the wall is darker still, where the mop reaches.
//
// Used on the partitions (interiors/kit.ts) and on the inside faces of the outer walls (world.ts), which share
// one look. Each says how high above its floor a point of the wall is: `vert` fills vWpA in the vertex shader,
// `height` reads it back per pixel.

import * as THREE from 'three';
import { TILE_M } from '../../render/textureLibrary.ts';
import { worldTex, type Surface } from '../../render/worldTex.ts';

/** Top of the dado (m above the floor): under the window frames at every storey height (they start at 0.3 of a storey). */
export const DADO_H = 0.9;
/** The dado's oil paint: painted_concrete (already a green paint) tinted a little deeper green. */
const DADO_TINT = new THREE.Color('#dcebd9');

export interface WallPaintOptions {
  /** Names the shader variant (materials with the same key share a program). */
  key: string;
  /** Plaster under the emulsion (only its light and dark and its relief are used). */
  plaster: Surface;
  /** The dado's worn paint (its own colour). */
  dado: Surface;
  /** The photographed layers and their relief. Without them (phones) the paint, dado, line and foot stay, in flat colour. */
  detail: boolean;
  /** Vertex shader declarations at file scope (an attribute `vert` reads). */
  vertDecl?: string;
  /** Vertex shader code (after the position is known) that sets `vec2 vWpA`. */
  vert: string;
  /** Fragment shader float expression: height above the floor in metres, from vWpA. */
  height: string;
}

const f = (v: number) => v.toFixed(4);

export function wallPaint(mat: THREE.MeshStandardMaterial, o: WallPaintOptions): void {
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey.bind(mat);
  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\n${o.vertDecl ?? ''}\nvarying vec2 vWpA;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\n${o.vert}`);
  };
  mat.customProgramCacheKey = () => `${prevKey()}|wp:${o.key}`;
  // Beyond the texture's fade (and on phones) the dado is the tinted paint's average colour.
  const [r, g, b] = o.dado.rgb.map((v, i) => v * [DADO_TINT.r, DADO_TINT.g, DADO_TINT.b][i]);
  const D = f(DADO_H);
  const L = f(DADO_H + 0.025);
  worldTex(mat, {
    key: `wp-${o.key}`,
    normals: o.detail,
    // Off the window frames painted on the map (the inside faces of walls with windows).
    mapMask: [0.16, 0.42],
    fade: [30, 55],
    pre: /* glsl */ `
  float wpH = ${o.height};
  float wpE = fwidth( wpH ) * 0.75 + 0.002;
  float wpOn = 1.0;
#ifdef USE_MAP
  wpOn = smoothstep( 0.16, 0.42, wtLum( sampledDiffuseColor.rgb ) );
#endif
  float wpAbove = smoothstep( ${D} - wpE, ${D} + wpE, wpH );
  float wpDado = 1.0 - wpAbove;
  float wpLine = wpAbove * ( 1.0 - smoothstep( ${L} - wpE, ${L} + wpE, wpH ) );
  float wpFoot = 1.0 - smoothstep( 0.1 - wpE, 0.1 + wpE, wpH );
  // Emulsion touched up over the years: broad patches a shade apart.
  diffuseColor.rgb *= mix( 1.0, 0.95 + 0.07 * wtNoise( wtUv * vec2( 0.45, 0.8 ) + 3.7 ), wpOn * wpAbove );
  diffuseColor.rgb = mix( diffuseColor.rgb, wpDadoC, wpDado * wpOn );
  diffuseColor.rgb = mix( diffuseColor.rgb, wpDadoC * 0.45, wpLine * wpOn );
`,
    layers: o.detail
      ? [
        // Emulsion over rough plaster (white_plaster_rough_01 at its real 1 m), painted the wall's colour.
        { surface: o.plaster, scale: TILE_M.white_plaster_rough_01, mode: 'detail', albedo: 0.32, relief: 0.45, rough: 0.5, weight: 'wtMask * wpAbove * ( 1.0 - wpLine )' },
        // The dado: painted_concrete at its real 2 m, its own chipped green paint, tinted.
        { surface: o.dado, scale: TILE_M.painted_concrete, mode: 'replace', tint: DADO_TINT, relief: 0.5, weight: 'wtMask * wpDado', antiTile: 4 },
      ]
      : [],
    post: {
      key: 'wp',
      decl: 'varying vec2 vWpA;\nuniform vec3 wpDadoC;\n',
      uniforms: { wpDadoC: { value: new THREE.Vector3(r, g, b) } },
      glsl: /* glsl */ `
  diffuseColor.rgb *= 1.0 - 0.3 * wpFoot * wpOn;
  // Oil paint has a sheen; emulsion is matte.
  roughnessFactor = mix( roughnessFactor, roughnessFactor * 0.5, ( wpDado + wpLine ) * wpOn );
  // The room's glow (emissive, standing in for the lights) takes the paint's colour, or it washed the dado out.
  totalEmissiveRadiance *= diffuseColor.rgb / max( diffuse, vec3( 0.02 ) );
`,
    },
  });
}
