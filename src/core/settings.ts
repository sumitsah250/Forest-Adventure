// Player-facing settings with graphics presets. Persisted per browser.

export type Quality = 'low' | 'medium' | 'high';

export interface GraphicsPreset {
  pixelRatio: number;
  antialias: boolean;
  shadows: boolean;
  shadowMapSize: number;
  shadowRange: number;
  textureSize: number;
  terrainLow: boolean;
  /** Fraction of trees and ground cover placed. */
  vegetationDensity: number;
  /** Full-detail tree radius in metres. */
  treeNear: number;
  /** Radius of the close-up ("hero") tree models with woody limbs, roots and dead branches. */
  treeHero: number;
  /** Impostor tree radius in metres. */
  treeFar: number;
  groundCoverRange: number;
  ambientOcclusion: boolean;
  grading: boolean;
  headlightShadows: boolean;
}

export const PRESETS: Record<Quality, GraphicsPreset> = {
  low: {
    pixelRatio: 0.75,
    antialias: false,
    shadows: true,
    shadowMapSize: 1024,
    shadowRange: 45,
    textureSize: 512,
    terrainLow: true,
    vegetationDensity: 0.62,
    treeNear: 38,
    treeHero: 14,
    treeFar: 230,
    groundCoverRange: 34,
    ambientOcclusion: false,
    grading: false,
    headlightShadows: false,
  },
  medium: {
    pixelRatio: 1,
    antialias: true,
    shadows: true,
    shadowMapSize: 2048,
    shadowRange: 65,
    textureSize: 1024,
    terrainLow: false,
    vegetationDensity: 0.85,
    treeNear: 55,
    treeHero: 20,
    treeFar: 300,
    groundCoverRange: 52,
    ambientOcclusion: false,
    grading: true,
    headlightShadows: false,
  },
  high: {
    pixelRatio: 1.5,
    antialias: true,
    shadows: true,
    shadowMapSize: 4096,
    shadowRange: 85,
    textureSize: 1024,
    terrainLow: false,
    vegetationDensity: 1,
    treeNear: 80,
    treeHero: 34,
    treeFar: 420,
    groundCoverRange: 66,
    ambientOcclusion: true,
    grading: true,
    headlightShadows: true,
  },
};

export type ShadowQuality = 'off' | 'low' | 'medium' | 'high';

/**
 * Campus Quest's graphics overrides on top of the preset (Settings → Graphics). An empty object is the
 * preset as it is; picking a preset clears them. All of them need the game to restart (the world is
 * built for them).
 */
export interface GraphicsCustom {
  /** Render resolution (the preset's pixelRatio). This one applies live. */
  renderScale?: number;
  antialias?: boolean;
  shadows?: ShadowQuality;
  /** 'reduced' caps textures at 512 px. */
  textures?: 'full' | 'reduced';
  /** Trees, bushes and people (the preset's vegetationDensity). */
  density?: number;
  /** The colour grade in tone mapping (post-processing). */
  grading?: boolean;
}

export interface Settings {
  quality: Quality;
  mouseSensitivity: number;
  invertY: boolean;
  fov: number;
  masterVolume: number;
  showFps: boolean;
  /** Campus Quest's mix: the menu music, and the game's effects, ambience and vehicle buses (0..1). */
  musicVolume: number;
  sfxVolume: number;
  ambienceVolume: number;
  vehicleVolume: number;
  /** Campus Quest: the story's lines read aloud in the characters' voices (0: off). */
  voiceVolume: number;
  /** Exposure multiplier (0.7..1.3). */
  brightness: number;
  /** Frames per second cap (0: the display's rate). */
  fpsCap: number;
  /** Gamepad right-stick look speed multiplier. */
  padLook: number;
  /** Campus Quest: how much the camera shakes on impacts, hard landings and at a full sprint (0: never). */
  cameraShake: number;
  /** Campus Quest: brief slow motion and hit-stops on big moments. */
  slowMotion: boolean;
  graphics: GraphicsCustom;
}

const KEY = 'hollow-creek.settings.v1';

export const DEFAULTS: Settings = {
  quality: 'medium',
  mouseSensitivity: 1,
  invertY: false,
  fov: 68,
  masterVolume: 0.8,
  showFps: false,
  musicVolume: 0.7,
  sfxVolume: 1,
  ambienceVolume: 1,
  vehicleVolume: 1,
  voiceVolume: 0.9,
  brightness: 1,
  fpsCap: 0,
  padLook: 1,
  cameraShake: 1,
  slowMotion: true,
  graphics: {},
};

/** Shadow map size and range for each shadow quality (the presets' own pairs). */
export const SHADOW_LEVELS: Record<Exclude<ShadowQuality, 'off'>, { size: number; range: number }> = {
  low: { size: PRESETS.low.shadowMapSize, range: PRESETS.low.shadowRange },
  medium: { size: PRESETS.medium.shadowMapSize, range: PRESETS.medium.shadowRange },
  high: { size: PRESETS.high.shadowMapSize, range: PRESETS.high.shadowRange },
};

/** The shadow quality a preset ships with. */
export function presetShadows(p: GraphicsPreset): ShadowQuality {
  if (!p.shadows) return 'off';
  return p.shadowMapSize >= 4096 ? 'high' : p.shadowMapSize >= 2048 ? 'medium' : 'low';
}

/** The preset for `s.quality` with the player's graphics overrides applied (a copy: PRESETS stay as built). */
export function resolvePreset(s: Settings): GraphicsPreset {
  const p: GraphicsPreset = { ...PRESETS[s.quality] };
  const g = s.graphics ?? {};
  if (g.renderScale !== undefined) p.pixelRatio = g.renderScale;
  if (g.antialias !== undefined) p.antialias = g.antialias;
  if (g.shadows !== undefined) {
    p.shadows = g.shadows !== 'off';
    if (g.shadows !== 'off') {
      p.shadowMapSize = SHADOW_LEVELS[g.shadows].size;
      p.shadowRange = SHADOW_LEVELS[g.shadows].range;
    }
  }
  if (g.textures !== undefined) p.textureSize = g.textures === 'reduced' ? 512 : 1024;
  if (g.density !== undefined) p.vegetationDensity = g.density;
  if (g.grading !== undefined) p.grading = g.grading;
  return p;
}

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const s = { ...DEFAULTS, ...(JSON.parse(raw) as Partial<Settings>) };
      s.graphics = { ...(s.graphics ?? {}) };
      return s;
    }
  } catch {
    // Storage unavailable (private mode); fall back to defaults.
  }
  return { ...DEFAULTS, graphics: {}, quality: detectQuality() };
}

/**
 * First-run default: integrated and mobile GPUs start on Low (measured ~10-15 ms at
 * 720p on Intel Iris Xe; Medium is ~25-28 ms there), discrete GPUs on Medium.
 */
export function detectQuality(): Quality {
  try {
    const gl = document.createElement('canvas').getContext('webgl2');
    if (!gl) return 'low';
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const name = String(ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER));
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    // Entry-level laptop GeForce (MX350, GT 1030...) is slower than the Iris Xe it is often paired with.
    if (/intel|uhd|iris|mali|adreno|powervr|apple gpu|radeon\(tm\) graphics|vega \d|swiftshader|llvmpipe|geforce (mx|gt) ?\d|quadro (p|t)\d{3}\b/i.test(name)) return 'low';
    return 'medium';
  } catch {
    return 'medium';
  }
}

export function saveSettings(s: Settings): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Ignore: settings still apply for this session.
  }
}

/** Allows forcing a preset from the URL, e.g. ?quality=low (used by tests). */
export function qualityOverride(): Quality | null {
  const q = new URLSearchParams(location.search).get('quality');
  return q === 'low' || q === 'medium' || q === 'high' ? q : null;
}
