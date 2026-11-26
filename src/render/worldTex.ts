// World-mapped PBR surface layers for meshes whose own UVs can't carry a real-world texture:
// merged scenery without UVs, walls whose UVs tile a painted window per storey, and the ground
// (one map stretched over the whole campus).
//
// Each layer samples a colour / normal / roughness set by world position: flat faces from above,
// upright faces along the wall (horizontal along it, vertical up it), so a texture keeps its true
// size on every face, rotated or not, with matching normal-map axes. A layer either keeps the
// surface's own colour and adds the texture's light and dark and its relief ('detail': painted
// walls keep their paint), or takes the texture's colour ('replace': asphalt, brick). Its weight
// is a GLSL expression: a mask texture, the brightness of the material's own map, noise patches.

import * as THREE from 'three';
import type { PbrSet } from './textures.ts';

/** A PBR set plus the mean linear luminance of its colour map (for detail layers). */
export interface Surface {
  set: PbrSet;
  mean: number;
}

/** Mean linear luminance of a set's colour map, measured on a small copy of the image. */
export function surfaceOf(set: PbrSet): Surface {
  const img = set.map.image as CanvasImageSource & { width: number; height: number };
  let mean = 0.35;
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 16;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, 0, 0, 16, 16);
    const d = g.getImageData(0, 0, 16, 16).data;
    const lin = (v: number) => Math.pow(v / 255, 2.2);
    let s = 0;
    for (let i = 0; i < d.length; i += 4) s += 0.2126 * lin(d[i]) + 0.7152 * lin(d[i + 1]) + 0.0722 * lin(d[i + 2]);
    mean = Math.max(0.02, s / (d.length / 4));
  } catch {
    // An image that can't be read back: a typical mid grey.
  }
  return { set, mean };
}

export interface WorldLayer {
  surface: Surface;
  /** Metres per repeat of the texture. */
  scale: number;
  mode: 'detail' | 'replace';
  /** Replace: multiplies the texture's colour. */
  tint?: THREE.ColorRepresentation;
  /** How much of the colour, relief and roughness to apply (0..1; defaults 1, 1, 1). */
  albedo?: number;
  relief?: number;
  rough?: number;
  /**
   * GLSL float expression for where it applies (0..1). Available: wtMask (the material's own map's
   * brightness mask, 1 without one), wtM (the mask texture at the map's UV), wtNoise(vec2), vWtPos.
   */
  weight?: string;
}

export interface WorldTexOptions {
  layers: WorldLayer[];
  /** Keep the layers off dark parts of the material's own map (windows painted on a wall): linear luminance from, to. */
  mapMask?: [number, number];
  /** A mask texture sampled at the material's map UV (exposed as wtM). */
  maskTex?: THREE.Texture;
  /** Relief from the normal maps (off on phones). */
  normals?: boolean;
  /** Fade the layers out between these distances from the camera (m): past it their grain can't be seen and nothing is read. */
  fade?: [number, number];
  /** Program cache key: materials with the same options share one program. */
  key: string;
}

const COMMON_FRAG = /* glsl */ `
varying vec3 vWtPos;
varying vec3 vWtNrm;
float wtHash( vec2 p ) { return fract( sin( dot( p, vec2( 127.1, 311.7 ) ) ) * 43758.5453 ); }
float wtNoise( vec2 p ) {
  vec2 i = floor( p );
  vec2 f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( wtHash( i ), wtHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( wtHash( i + vec2( 0.0, 1.0 ) ), wtHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
float wtLum( vec3 c ) { return dot( c, vec3( 0.2126, 0.7152, 0.0722 ) ); }
`;

/** Adds world-mapped layers to a standard material (on top of any shader patch it already has). */
export function worldTex(mat: THREE.MeshStandardMaterial, o: WorldTexOptions): void {
  const prev = mat.onBeforeCompile;
  const prevKey = mat.customProgramCacheKey.bind(mat);
  const L = o.layers;
  const f = (v: number) => v.toFixed(4);
  const uniforms: Record<string, { value: unknown }> = {};
  L.forEach((l, i) => {
    uniforms[`wtD${i}`] = { value: l.surface.set.map };
    uniforms[`wtR${i}`] = { value: l.surface.set.roughnessMap };
    if (o.normals) uniforms[`wtN${i}`] = { value: l.surface.set.normalMap };
    const t = new THREE.Color(l.tint ?? '#ffffff');
    uniforms[`wtT${i}`] = { value: new THREE.Vector3(t.r, t.g, t.b) };
  });
  if (o.maskTex) uniforms.wtMaskTex = { value: o.maskTex };
  const decl = L.map((_, i) => `uniform sampler2D wtD${i};\nuniform sampler2D wtR${i};\nuniform vec3 wtT${i};\n${o.normals ? `uniform sampler2D wtN${i};\n` : ''}`).join('') + (o.maskTex ? 'uniform sampler2D wtMaskTex;\n' : '');

  // Colour: where each layer applies and what it does to the surface. A layer's maps are read only
  // where it applies (most of the ground is neither road nor path), with the UV gradients taken
  // outside the branch so the mip level stays right at its edges.
  let albedo = /* glsl */ `
  vec3 wtNrm = normalize( vWtNrm );
  vec3 wtTan = abs( wtNrm.y ) > 0.7 ? vec3( 1.0, 0.0, 0.0 ) : vec3( wtNrm.z, 0.0, - wtNrm.x );
  wtTan = normalize( wtTan - wtNrm * dot( wtNrm, wtTan ) );
  vec3 wtBit = cross( wtNrm, wtTan );
  vec2 wtUv = vec2( dot( vWtPos, wtTan ), dot( vWtPos, wtBit ) );
  vec2 wtDx = dFdx( wtUv );
  vec2 wtDy = dFdy( wtUv );
  float wtMask = 1.0;
  vec4 wtM = vec4( 0.0 );
`;
  if (o.fade) albedo += `  wtMask = 1.0 - smoothstep( ${f(o.fade[0])}, ${f(o.fade[1])}, distance( vWtPos, cameraPosition ) );\n`;
  if (o.mapMask) albedo += `#ifdef USE_MAP\n  wtMask *= smoothstep( ${f(o.mapMask[0])}, ${f(o.mapMask[1])}, wtLum( sampledDiffuseColor.rgb ) );\n#endif\n`;
  if (o.maskTex) albedo += '#ifdef USE_MAP\n  wtM = texture2D( wtMaskTex, vMapUv );\n#endif\n';
  L.forEach((l, i) => {
    const a = l.albedo ?? 1;
    const s = f(l.scale);
    albedo += /* glsl */ `
  float wtW${i} = clamp( ${l.weight ?? 'wtMask'}, 0.0, 1.0 );
  float wtRv${i} = 0.8;
  vec2 wtNv${i} = vec2( 0.0 );
  if ( wtW${i} > 0.002 ) {
    vec2 uv = wtUv / ${s};
    vec2 gx = wtDx / ${s};
    vec2 gy = wtDy / ${s};
    vec3 c = textureGrad( wtD${i}, uv, gx, gy ).rgb;
    wtRv${i} = textureGrad( wtR${i}, uv, gx, gy ).g;
    ${o.normals ? `wtNv${i} = textureGrad( wtN${i}, uv, gx, gy ).xy * 2.0 - 1.0;` : ''}
    ${l.mode === 'detail'
    ? `diffuseColor.rgb *= mix( 1.0, wtLum( c ) / ${f(l.surface.mean)}, ${f(a)} * wtW${i} );`
    : `diffuseColor.rgb = mix( diffuseColor.rgb, c * wtT${i}, ${f(a)} * wtW${i} );`}
  }
`;
  });
  // Roughness: scaled by the map around its middle, so wet and dry settings of the material still tell.
  let rough = '';
  L.forEach((l, i) => {
    rough += `  roughnessFactor = clamp( roughnessFactor * mix( 1.0, wtRv${i} * 1.25, ${f(l.rough ?? 1)} * wtW${i} ), 0.04, 1.0 );\n`;
  });
  // Relief: the layers' normals blended by weight, in the face's world frame, back into view space.
  let relief = '';
  if (o.normals) {
    relief = '  {\n    vec3 wtTs = vec3( 0.0, 0.0, 1.0 );\n';
    L.forEach((l, i) => {
      relief += `    wtTs.xy += wtNv${i} * ${f(l.relief ?? 1)} * wtW${i};\n`;
    });
    relief += '    vec3 wtWn = normalize( wtTan * wtTs.x + wtBit * wtTs.y + wtNrm * wtTs.z ) * faceDirection;\n    normal = normalize( ( viewMatrix * vec4( wtWn, 0.0 ) ).xyz );\n  }\n';
  }

  mat.onBeforeCompile = (shader, renderer) => {
    prev.call(mat, shader, renderer);
    Object.assign(shader.uniforms, uniforms);
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vWtPos;\nvarying vec3 vWtNrm;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvWtPos = ( modelMatrix * vec4( transformed, 1.0 ) ).xyz;\nvWtNrm = normalize( mat3( modelMatrix ) * objectNormal );');
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${COMMON_FRAG}${decl}`)
      .replace('#include <map_fragment>', `#include <map_fragment>\n${albedo}`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${rough}`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>\n${relief}`);
  };
  mat.customProgramCacheKey = () => `${prevKey()}|wt:${o.key}:${o.normals ? 1 : 0}`;
  mat.needsUpdate = true;
}
