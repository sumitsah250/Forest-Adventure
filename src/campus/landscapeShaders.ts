// GLSL and constants shared by the landscape's terrain, cloud deck and trees (himalaya.ts, landscapeTrees.ts).

/** Distance up to which landscape surfaces are fogged exactly like the campus; beyond, the km-scale haze. */
export const SEAM = 900;
/** Effective radius of the Earth for sight lines (standard refraction, k = 0.13). */
export const EARTH_R = 6371000 / (1 - 0.13);
/** Height drop per square metre of distance from the eye (GLSL literal). */
export const CURVE = (1 / (2 * EARTH_R)).toExponential(6);
/** Cloud base (m above sea level): post-monsoon cumulus over the Pokhara valley. */
export const DECK_ALT = 3200;
/** How much of the sun a full cloud keeps off the ground. */
export const CLOUD_SHADE = 0.72;

/** Cloud density, shared by the deck and the cloud shadows (the CPU copy below must match). */
export const CLOUD_GLSL = /* glsl */ `
uniform sampler2D tCloudNoise;
uniform vec2 uWind;
uniform float uCloudCover;
float hcCloudShape( vec2 p ) {
  vec2 q = p + uWind;
  // Fields of cloud tens of km apart, single clouds 1-3 km across, their rounded tops, and ragged edges.
  float a = texture2D( tCloudNoise, q / 26000.0 ).r;
  float b = texture2D( tCloudNoise, q / 9000.0 + vec2( 0.31, 0.77 ) ).g;
  float c = texture2D( tCloudNoise, q / 3000.0 + vec2( 0.53, 0.19 ) ).b;
  float e = texture2D( tCloudNoise, ( p + uWind * 1.25 ) / 800.0 ).a;
  return a * 0.42 + b * 0.36 + c * 0.17 + e * 0.05;
}
/** 0..1 at world x, z (metres); oro: extra cover over high ground. */
float hcCloudDensity( vec2 p, float oro ) {
  float cov = clamp( uCloudCover + oro, 0.0, 1.0 );
  float lo = mix( 0.7, 0.36, cov );
  return smoothstep( lo, lo + 0.13, hcCloudShape( p ) );
}
/** The same from the two broad octaves only (shadows on the ground: their edges are soft anyway). */
float hcCloudCoarse( vec2 p, float oro ) {
  vec2 q = p + uWind;
  float s = texture2D( tCloudNoise, q / 26000.0 ).r * 0.42 + texture2D( tCloudNoise, q / 9000.0 + vec2( 0.31, 0.77 ) ).g * 0.36 + 0.11;
  float cov = clamp( uCloudCover + oro, 0.0, 1.0 );
  float lo = mix( 0.7, 0.36, cov );
  return smoothstep( lo - 0.04, lo + 0.17, s );
}
`;

/** Ground altitude (m above sea level) from the regions' data textures (R = altitude / 32 m). */
export const GROUND_GLSL = /* glsl */ `
uniform sampler2D tData0, tData1, tData2;
uniform vec4 uReg0, uReg1, uReg2;
float hcEdge( vec2 u ) { vec2 d = min( u, 1.0 - u ); return smoothstep( 0.0, 0.04, min( d.x, d.y ) ); }
float hcGroundAlt( vec2 p ) {
  vec2 u1 = ( p - uReg1.xy ) * uReg1.zw;
  vec2 u2 = ( p - uReg2.xy ) * uReg2.zw;
  float w1 = hcEdge( u1 );
  return ( texture2D( tData1, u1 ).r * w1 + texture2D( tData2, u2 ).r * ( 1.0 - w1 ) ) * 255.0 * 32.0;
}
`;

/**
 * Aerial perspective for landscape surfaces, in linear light before tone mapping (place it just before
 * tonemapping_fragment): beyond SEAM metres, the km-scale haze (atmosphere.ts hcAerial), so far land fades into
 * exactly the sky drawn behind it. `base`: altitude of game y = 0 (GLSL literal); `y`: the surface's game y (GLSL
 * expression). Needs vFogWorld (fog_pars), uHaze and the sky GLSL.
 */
export function landscapeAerial(base: string, y: string): string {
  return /* glsl */ `#ifdef USE_FOG
{
  vec3 hcRay = vFogWorld - cameraPosition;
  float hcDist = length( hcRay );
  vec3 hcDir = hcRay / max( hcDist, 1e-3 );
  if ( hcDist > ${SEAM.toFixed(1)} ) {
    float a0 = cameraPosition.y + hcDir.y * ${SEAM.toFixed(1)} + ${base};
    gl_FragColor.rgb = hcAerial( gl_FragColor.rgb, hcDir, hcDist - ${SEAM.toFixed(1)}, a0, ${y} + ${base}, uHaze );
  }
}
#endif`;
}

/**
 * In place of fog_fragment (after tone mapping and colour space, where three applies the campus's own fog): the
 * campus's height fog for the first SEAM metres of the way only, the same as the campus ground and buildings get.
 */
export const LANDSCAPE_CAMPUS_FOG = /* glsl */ `#ifdef USE_FOG
{
  vec3 hcRay = vFogWorld - cameraPosition;
  float hcDist = length( hcRay );
  gl_FragColor.rgb = hcApplyFog( gl_FragColor.rgb, cameraPosition + hcRay / max( hcDist, 1e-3 ) * min( hcDist, ${SEAM.toFixed(1)} ), uSunDir );
}
#endif`;
