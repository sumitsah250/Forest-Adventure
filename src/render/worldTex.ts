// World-mapped PBR surface layers for meshes whose own UVs can't carry a real-world texture:
// merged scenery without UVs, walls whose UVs tile a painted window per storey, and the ground
// (one map stretched over the whole campus).
//
// Each layer samples a colour / normal / roughness set by world position: flat faces from above,
// upright faces along the wall (horizontal along it, vertical up it), so a texture keeps its true
// size on every face, rotated or not, with matching normal-map axes. A layer either keeps the
// surface's own colour and adds the texture's light and dark and its relief ('detail': painted
// walls keep their paint), keeps the surface's colour on average but takes the texture's colour
// variation too ('colour': the drone photo's lawns get green blades and brown soil, still the
// photo's green or worn brown overall), or takes the texture's colour ('replace': asphalt, brick).
// Its weight is a GLSL expression: a mask texture, the brightness of the material's own map, noise patches.

import * as THREE from 'three';
import type { PbrSet } from './textures.ts';
import { hctxFormat, type Hctx } from './hctx.ts';

/** A PBR set plus the mean linear luminance and colour of its colour map (for detail and colour layers). */
export interface Surface {
  set: PbrSet;
  mean: number;
  rgb: [number, number, number];
}

/** Mean linear luminance and colour of a set's colour map, measured on a small copy of the image. */
export function surfaceOf(set: PbrSet): Surface {
  // A block-compressed map can't be drawn back: its build measured the mean.
  if (set.mean) {
    const rgb = set.mean.map((v) => Math.max(0.01, v)) as [number, number, number];
    return { set, mean: Math.max(0.02, 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]), rgb };
  }
  const img = set.map.image as CanvasImageSource & { width: number; height: number };
  let mean = 0.35;
  let rgb: [number, number, number] = [0.35, 0.35, 0.35];
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 16;
    const g = c.getContext('2d', { willReadFrequently: true })!;
    g.drawImage(img, 0, 0, 16, 16);
    const d = g.getImageData(0, 0, 16, 16).data;
    const lin = (v: number) => Math.pow(v / 255, 2.2);
    const n = d.length / 4;
    const s = [0, 0, 0];
    for (let i = 0; i < d.length; i += 4) for (let k = 0; k < 3; k += 1) s[k] += lin(d[i + k]);
    rgb = s.map((v) => Math.max(0.01, v / n)) as [number, number, number];
    mean = Math.max(0.02, 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]);
  } catch {
    // An image that can't be read back: a typical mid grey.
  }
  return { set, mean, rgb };
}

export interface WorldLayer {
  surface: Surface;
  /** Metres per repeat of the texture. */
  scale: number;
  mode: 'detail' | 'colour' | 'replace';
  /** Replace: multiplies the texture's colour. */
  tint?: THREE.ColorRepresentation;
  /** How much of the colour, relief and roughness to apply (0..1; defaults 1, 1, 1; a 'colour' albedo over 1 adds contrast). */
  albedo?: number;
  relief?: number;
  rough?: number;
  /**
   * GLSL float expression for where it applies (0..1). Available: wtMask (the material's own map's
   * brightness mask, 1 without one), wtM (the mask texture at the map's UV), wtNoise(vec2), vWtPos.
   */
  weight?: string;
  /**
   * Hide the repeat: the texture is read a second time, turned and rescaled, and the two are blended in
   * patches about this many metres across (by noise, favouring whichever sample is lighter where they meet,
   * so the grain stays sharp through the blend). A long feature of the texture (a crack) no longer lines up
   * every repeat. Costs a second read of the layer's maps.
   */
  antiTile?: number;
  /** How much of the set's ambient occlusion (aoMap) to apply to the indirect light (0..1; packed with normals only). */
  ao?: number;
}

export interface WorldTexOptions {
  layers: WorldLayer[];
  /** Keep the layers off dark parts of the material's own map (windows painted on a wall): linear luminance from, to. */
  mapMask?: [number, number];
  /** A mask texture sampled at the material's map UV (exposed as wtM). */
  maskTex?: THREE.Texture;
  /** A second mask, the same way (exposed as wtM2). */
  maskTex2?: THREE.Texture;
  /**
   * Shader code run after the layers, once colour, roughness and the normal are final (before emission and
   * lighting): it may change diffuseColor, roughnessFactor, metalnessFactor and normal, and use everything
   * above (wtM, wtM2, wtMask, wtUv, wtNoise, wtHash, vWtPos). `decl` goes at file scope (functions, uniforms
   * declared there), `uniforms` are bound to the program, `key` names the variant for the program cache.
   * `lights` runs once three.js has set up the lit material (it may change material.specularF90 and the
   * like); it reaches `glsl` through file-scope variables declared in `decl`.
   */
  post?: { glsl: string; decl?: string; lights?: string; uniforms?: Record<string, { value: unknown }>; key: string };
  /**
   * Shader code run before the layers, once the masks are known (wtMask, wtM, wtM2, wtUv): it may set
   * diffuseColor, and the variables it declares are seen by the layers' weights and by `post`. Its key is
   * the material's `key`.
   */
  pre?: string;
  /** Relief from the normal maps (off on phones). */
  normals?: boolean;
  /** Fade the layers out between these distances from the camera (m): past it their grain can't be seen and nothing is read. */
  fade?: [number, number];
  /** Program cache key: materials with the same options share one program. */
  key: string;
  /**
   * Read the layers from two texture arrays built from their surfaces at this many pixels square
   * (colour with roughness in alpha, and the normal maps) instead of three textures each: two texture
   * units for any number of layers, and two reads per layer instead of three. For a material with many
   * layers (the ground): a fragment shader has only 16 texture units, and three.js takes several of
   * them itself (environment, its DFG table, shadow maps). Costs a copy of each surface.
   */
  packed?: number;
  /** Anisotropic filtering of the packed arrays (three.js clamps it to the GPU's maximum); default: the first surface's. */
  anisotropy?: number;
}

interface Pack {
  colour: THREE.DataArrayTexture | THREE.CompressedArrayTexture;
  normal: THREE.DataArrayTexture | THREE.CompressedArrayTexture | null;
}

const packs = new Map<string, Pack>();

/** The packed texture arrays made so far (for memory reports). */
export function packedTextures(): [string, THREE.Texture][] {
  return [...packs].flatMap(([k, p]) => [[`packed colour ${k}`, p.colour], ...(p.normal ? [[`packed normal ${k}`, p.normal] as [string, THREE.Texture]] : [])] as [string, THREE.Texture][]);
}
const surfaceIds = new WeakMap<Surface, number>();
let nextSurfaceId = 0;
function surfaceId(s: Surface): number {
  let id = surfaceIds.get(s);
  if (id === undefined) {
    id = nextSurfaceId++;
    surfaceIds.set(s, id);
  }
  return id;
}

/**
 * The surfaces as texture-array slices, in order: colour (sRGB) with roughness in alpha, and the
 * normal maps with ambient occlusion in alpha (white for a set without an AO map). Rows run bottom-up,
 * as an image texture is uploaded, so slices and maps line up.
 */
function pack(surfaces: Surface[], size: number, normals: boolean, aniso?: number): Pack {
  // Every surface brought its block-compressed slices at this size (textureLibrary.ts, the High preset's 2K
  // ground): the arrays are made from them as they are. Otherwise the JPEGs are packed, at most 1024 px (2048 px
  // uncompressed would be 300 MB of GPU memory for the ground alone).
  const ready = surfaces.every((s) => s.set.pack && s.set.pack.size === size && (!normals || s.set.pack.normal));
  if (!ready) size = Math.min(size, 1024);
  const key = `${surfaces.map(surfaceId).join(',')}|${size}|${normals ? 1 : 0}|${aniso ?? ''}|${ready ? 'bc' : ''}`;
  const hit = packs.get(key);
  if (hit) return hit;
  if (ready) {
    const p = { colour: packCompressed(surfaces, (s) => s.set.pack!.colour, size, true, aniso), normal: normals ? packCompressed(surfaces, (s) => s.set.pack!.normal, size, false, aniso) : null };
    packs.set(key, p);
    return p;
  }
  const n = surfaces.length;
  const colour = new Uint8Array(size * size * 4 * n);
  const normal = normals ? new Uint8Array(size * size * 4 * n) : null;
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d', { willReadFrequently: true })!;
  g.imageSmoothingEnabled = true;
  g.imageSmoothingQuality = 'high';
  // A block-compressed map can't be drawn back (a High set whose own slices loaded while another layer's failed):
  // it packs as a flat `rgba` (its mean colour, flat relief, mid roughness, no occlusion).
  const read = (t: THREE.Texture, rgba: [number, number, number, number]) => {
    if ((t as THREE.CompressedTexture).isCompressedTexture) {
      const flat = new Uint8ClampedArray(size * size * 4);
      for (let i = 0; i < flat.length; i += 4) flat.set(rgba, i);
      return flat;
    }
    g.clearRect(0, 0, size, size);
    g.drawImage(t.image as CanvasImageSource, 0, 0, size, size);
    return g.getImageData(0, 0, size, size).data;
  };
  const srgb8 = (v: number) => Math.round(255 * Math.pow(Math.min(1, v), 1 / 2.2));
  surfaces.forEach((s, layer) => {
    const d = read(s.set.map, [srgb8(s.rgb[0]), srgb8(s.rgb[1]), srgb8(s.rgb[2]), 255]);
    const r = read(s.set.roughnessMap, [255, 200, 0, 255]);
    const nm = normal ? read(s.set.normalMap, [128, 128, 255, 255]) : null;
    const ao = normal && s.set.aoMap ? read(s.set.aoMap, [255, 200, 0, 255]) : null;
    for (let y = 0; y < size; y += 1) {
      const from = y * size * 4;
      const to = (layer * size + size - 1 - y) * size * 4;
      for (let x = 0; x < size * 4; x += 4) {
        colour[to + x] = d[from + x];
        colour[to + x + 1] = d[from + x + 1];
        colour[to + x + 2] = d[from + x + 2];
        colour[to + x + 3] = r[from + x + 1];
        if (normal && nm) {
          normal[to + x] = nm[from + x];
          normal[to + x + 1] = nm[from + x + 1];
          normal[to + x + 2] = nm[from + x + 2];
          normal[to + x + 3] = ao ? ao[from + x] : 255;
        }
      }
    }
  });
  const make = (data: Uint8Array, srgb: boolean) => {
    const t = new THREE.DataArrayTexture(data, size, size, n);
    t.format = THREE.RGBAFormat;
    t.type = THREE.UnsignedByteType;
    t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.minFilter = THREE.LinearMipmapLinearFilter;
    t.magFilter = THREE.LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = aniso ?? surfaces[0].set.map.anisotropy;
    t.needsUpdate = true;
    return t;
  };
  const p = { colour: make(colour, true), normal: normal ? make(normal, false) : null };
  packs.set(key, p);
  return p;
}

/** A block-compressed texture array: each level holds every surface's slice of that level, in order. */
function packCompressed(surfaces: Surface[], pick: (s: Surface) => Hctx, size: number, srgb: boolean, aniso?: number): THREE.CompressedArrayTexture {
  const first = pick(surfaces[0]);
  const mips = first.mips.map((m, l) => {
    const parts = surfaces.map((s) => pick(s).mips[l].data);
    const data = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
    let o = 0;
    for (const part of parts) {
      data.set(part, o);
      o += part.length;
    }
    return { data, width: m.width, height: m.height };
  });
  const t = new THREE.CompressedArrayTexture(mips, size, size, surfaces.length, hctxFormat(first.format));
  t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.magFilter = THREE.LinearFilter;
  t.generateMipmaps = false;
  t.anisotropy = aniso ?? surfaces[0].set.map.anisotropy;
  t.needsUpdate = true;
  return t;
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
  // Packed: one array slice per distinct surface.
  const slices = o.packed ? [...new Set(L.map((l) => l.surface))] : [];
  const arrays = o.packed ? pack(slices, o.packed, !!o.normals, o.anisotropy) : null;
  L.forEach((l, i) => {
    if (!arrays) {
      uniforms[`wtD${i}`] = { value: l.surface.set.map };
      uniforms[`wtR${i}`] = { value: l.surface.set.roughnessMap };
      if (o.normals) uniforms[`wtN${i}`] = { value: l.surface.set.normalMap };
    }
    const t = new THREE.Color(l.tint ?? '#ffffff');
    uniforms[`wtT${i}`] = { value: new THREE.Vector3(t.r, t.g, t.b) };
  });
  if (arrays) {
    uniforms.wtArrC = { value: arrays.colour };
    if (arrays.normal) uniforms.wtArrN = { value: arrays.normal };
  }
  if (o.maskTex) uniforms.wtMaskTex = { value: o.maskTex };
  if (o.maskTex2) uniforms.wtMaskTex2 = { value: o.maskTex2 };
  if (o.post?.uniforms) Object.assign(uniforms, o.post.uniforms);
  const decl = (arrays
    ? `uniform sampler2DArray wtArrC;\n${arrays.normal ? 'uniform sampler2DArray wtArrN;\n' : ''}${L.map((_, i) => `uniform vec3 wtT${i};\n`).join('')}`
    : L.map((_, i) => `uniform sampler2D wtD${i};\nuniform sampler2D wtR${i};\nuniform vec3 wtT${i};\n${o.normals ? `uniform sampler2D wtN${i};\n` : ''}`).join(''))
    + (o.maskTex ? 'uniform sampler2D wtMaskTex;\n' : '')
    + (o.maskTex2 ? 'uniform sampler2D wtMaskTex2;\n' : '')
    + (o.post?.decl ?? '');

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
  vec4 wtM2 = vec4( 0.0 );
`;
  if (o.fade) albedo += `  wtMask = 1.0 - smoothstep( ${f(o.fade[0])}, ${f(o.fade[1])}, distance( vWtPos, cameraPosition ) );\n`;
  if (o.mapMask) albedo += `#ifdef USE_MAP\n  wtMask *= smoothstep( ${f(o.mapMask[0])}, ${f(o.mapMask[1])}, wtLum( sampledDiffuseColor.rgb ) );\n#endif\n`;
  if (o.maskTex) albedo += '#ifdef USE_MAP\n  wtM = texture2D( wtMaskTex, vMapUv );\n#endif\n';
  if (o.maskTex2) albedo += '#ifdef USE_MAP\n  wtM2 = texture2D( wtMaskTex2, vMapUv );\n#endif\n';
  if (o.pre) albedo += `${o.pre}\n`;
  const hasNormals = arrays ? !!arrays.normal : !!o.normals;
  // AO only rides in the packed normal array's alpha.
  const aoOn = (l: WorldLayer) => !!(l.ao && arrays?.normal);
  L.forEach((l, i) => {
    const a = l.albedo ?? 1;
    const s = f(l.scale);
    const k = slices.indexOf(l.surface).toFixed(1);
    /** One read of the layer's maps at (u, x, y): colour and roughness into `cr`, normal xy into `nv`, AO into `av`. */
    const sample = (u: string, x: string, y: string, cr: string, nv: string, av: string) => (arrays
      ? `vec4 ${cr} = textureGrad( wtArrC, vec3( ${u}, ${k} ), ${x}, ${y} );
    ${hasNormals ? `vec4 ${nv}r = textureGrad( wtArrN, vec3( ${u}, ${k} ), ${x}, ${y} );
    vec2 ${nv} = ${nv}r.xy * 2.0 - 1.0;
    float ${av} = ${nv}r.a;` : `vec2 ${nv} = vec2( 0.0 );\n    float ${av} = 1.0;`}`
      : `vec4 ${cr} = vec4( textureGrad( wtD${i}, ${u}, ${x}, ${y} ).rgb, textureGrad( wtR${i}, ${u}, ${x}, ${y} ).g );
    vec2 ${nv} = ${hasNormals ? `textureGrad( wtN${i}, ${u}, ${x}, ${y} ).xy * 2.0 - 1.0` : 'vec2( 0.0 )'};
    float ${av} = 1.0;`);
    // The second read for antiTile: turned 126° and scaled by 0.83, its normal turned back into the layer's frame.
    // Blended in by noise patches, leaning toward the lighter sample (the raised grain) so the seam doesn't blur.
    const ca = Math.cos(2.2), sa = Math.sin(2.2);
    const anti = l.antiTile
      ? /* glsl */ `
    float wtB = wtNoise( wtUv / ${f(l.antiTile)} + vec2( ${f(19.3 + i * 7.1)}, 7.1 ) );
    if ( wtB > 0.3 ) {
      mat2 wtRot = mat2( ${f(ca)}, ${f(sa)}, ${f(-sa)}, ${f(ca)} ) * 0.83;
      vec2 uv2 = wtRot * uv + vec2( 0.37, 0.61 );
      ${sample('uv2', 'wtRot * gx', 'wtRot * gy', 'cr2', 'nv2', 'av2')}
      nv2 = mat2( ${f(ca)}, ${f(-sa)}, ${f(sa)}, ${f(ca)} ) * nv2;
      float t = clamp( ( wtB - 0.5 ) * 7.0 + 0.5 + ( wtLum( cr2.rgb ) - wtLum( cr.rgb ) ) * 3.0, 0.0, 1.0 );
      cr = mix( cr, cr2, t );
      nv = mix( nv, nv2, t );
      av = mix( av, av2, t );
    }`
      : '';
    albedo += /* glsl */ `
  float wtW${i} = clamp( ${l.weight ?? 'wtMask'}, 0.0, 1.0 );
  float wtRv${i} = 0.8;
  vec2 wtNv${i} = vec2( 0.0 );
  float wtAv${i} = 1.0;
  if ( wtW${i} > 0.002 ) {
    vec2 uv = wtUv / ${s};
    vec2 gx = wtDx / ${s};
    vec2 gy = wtDy / ${s};
    ${sample('uv', 'gx', 'gy', 'cr', 'nv', 'av')}
    ${anti}
    vec3 c = cr.rgb;
    wtRv${i} = cr.a;
    wtNv${i} = nv;
    wtAv${i} = av;
    ${l.mode === 'detail'
    ? `diffuseColor.rgb *= mix( 1.0, wtLum( c ) / ${f(l.surface.mean)}, ${f(a)} * wtW${i} );`
    : l.mode === 'colour'
      // (albedo over 1 strengthens the texture's contrast: kept from going below black.)
      ? `diffuseColor.rgb *= max( mix( vec3( 1.0 ), c / vec3( ${l.surface.rgb.map(f).join(', ')} ), ${f(a)} * wtW${i} ), vec3( 0.0 ) );`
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
  // Ambient occlusion: the layers' AO darkens the indirect light only (sky and environment), as three.js's aoMap
  // does, with its specular occlusion: cracks and pits stay dark in the shade, direct sun is untouched.
  let occlusion = '';
  if (L.some(aoOn)) {
    occlusion = '  {\n    float wtAo = 1.0;\n';
    L.forEach((l, i) => {
      if (aoOn(l)) occlusion += `    wtAo *= mix( 1.0, wtAv${i}, ${f(l.ao!)} * wtW${i} );\n`;
    });
    occlusion += /* glsl */ `    reflectedLight.indirectDiffuse *= wtAo;
    #if defined( USE_ENVMAP ) && defined( STANDARD )
      reflectedLight.indirectSpecular *= computeSpecularOcclusion( saturate( dot( geometryNormal, geometryViewDir ) ), wtAo, material.roughness );
    #endif
  }
`;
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
    if (o.post) shader.fragmentShader = shader.fragmentShader.replace('#include <emissivemap_fragment>', `{\n${o.post.glsl}\n}\n#include <emissivemap_fragment>`);
    if (o.post?.lights) shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>\n${o.post.lights}`);
    if (occlusion) shader.fragmentShader = shader.fragmentShader.replace('#include <aomap_fragment>', `#include <aomap_fragment>\n${occlusion}`);
  };
  mat.customProgramCacheKey = () => `${prevKey()}|wt:${o.key}:${o.normals ? 1 : 0}:${o.packed ? 'p' : ''}:${o.maskTex2 ? 'm2' : ''}:${o.post?.key ?? ''}:${occlusion ? 'ao' : ''}`;
  mat.needsUpdate = true;
}
