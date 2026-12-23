// Campus Quest entry point: renderer, physics, the campus world, the player and Kalki the
// dune buggy, people, the "Blackout at WRC" missions and side activities, the interface, the
// sky through the night, and the frame loop.

import '../style.css';
import './campus.css';
import * as THREE from 'three';
import type { RenderItem } from 'three/src/renderers/webgl/WebGLRenderLists.js';
import { Input } from '../core/input.ts';
import { PRESETS, loadSettings, qualityOverride, resolvePreset, type Settings } from '../core/settings.ts';
import { installGrade } from '../render/grade.ts';
import { GROUP, PhysicsWorld, groups, initRapier } from '../physics/physics.ts';
import { Atmosphere, type AtmosphereState } from '../render/atmosphere.ts';
import { setMaxAnisotropy, setTextureCap } from '../render/textures.ts';
import { useHiResSurfaces } from '../render/textureLibrary.ts';
import { windUniforms } from '../render/foliageMaterial.ts';
import { Player } from '../player/player.ts';
import { AudioEngine, type MeleeSound } from '../audio/audio.ts';
import { TouchControls } from '../ui/touch.ts';
import type { TerrainData } from '../world/terrain.ts';
import { DATA, GATE, GATE_SITE, WORLD_HALF, centroid, pointInPoly } from './geo.ts';
import { CampusGround, CLS } from './ground.ts';
import { buildCampus } from './world.ts';
import { Landscape } from './himalaya.ts';
import { PROBE, crowd, populate, Person } from './people.ts';
import { GATE_ROAD } from './story/routes.ts';
import { openShareCard } from './share.ts';
import { decide, offerSkip, runMini, runPuzzle } from './minigames.ts';
import type { MiniGame } from './minigames/types.ts';
import { signalTuner } from './minigames/tuner.ts';
import { tableTennis } from './minigames/pong.ts';
import { bubbleLevel } from './minigames/bubble.ts';
import { generatorPull } from './minigames/generator.ts';
import { bugHunt } from './minigames/bughunt.ts';
import { ShardRiddles } from './shardRiddles.ts';
import { NPC_MODELS, PLAYER_SUIT, PSX_MODELS, setCharacterDetail } from '../character/humanoid.ts';
import { characterLightForSky } from '../character/characterLight.ts';
import { loadCharacterModel, loadPlayerModel } from '../character/playerModel.ts';
import { CampusUI, titleOpened, type GarageState, type MissionCard } from './ui.ts';
import { MenuAudio, type UiSound } from './menu/menuAudio.ts';
import { mainMenu } from './menu/mainMenu.ts';
import { pauseMenu } from './menu/pauseMenu.ts';
import { settingsScreen } from './menu/settingsScreen.ts';
import { controls as controlsScreen } from './menu/controls.ts';
import { credits as creditsScreen } from './menu/credits.ts';
import { LOADED_NOTE, hasProgress, slotScreen } from './menu/saveSlots.ts';
import { garage as garageScreen } from './menu/garage.ts';
import { GarageStage } from './menu/garageStage.ts';
import { confirmBox, dip } from './menu/kit.ts';
import { installButton } from '../pwa.ts';
import { desktop } from '../desktop.ts';
import { isEnabled } from '../games.ts';
import pkg from '../../package.json';
import { Missions, castOf, isSideIndex, type MissionResult } from './missions.ts';
import { Extras } from './extras.ts';
import { START_AT, UNFINISHED, ACCUSATION, ALWAYS_GOLD, BIKE_RIDER, BUG_SNIPPETS, CULPRIT, GUARD_POSTS_TAKEN, HAS_CLUES, INTERLUDES, OTHER_COLUMN, OTHER_NAMED, ENDING_SCREEN, HAS_ROVER, KALKI_LOCKED, INTRO_LINE, CAMPAIGN, FEST, SIDE_BASE, SIDE_MISSIONS, POWER_HOLD_MISSION, SHARD_RIDDLES, type Suspect, SUSPECTS, WRONG_ACCUSATION, chapterOf, type InterludeDef, CLUES, CUTSCENES, SCENES, STORY_ROOMS, TEST_SCENES, type SceneDef, DEBUG_MODE, DEMO_MODE, FEST_BANNER, KART_HOME, MISSIONS, MISSION_COUNT, NPCS, STORY_CHOICES, STORY_LOCK, STORY_VERSION, V2_TEXT, VOICES, WEATHER, chooseStory, powerLevel, type CutEvent, type ItemModel, type MissionDef, type Sky, type Where } from './story.ts';
import { LocationCard, addToBoard, leaderboard, nameEntry } from './screens.ts';
import { DebugPanel } from './debug.ts';
import { Cutscenes } from './cutscene.ts';
import { ScenePlayer } from './scenes.ts';
import { SceneUi } from './sceneUi.ts';
import { setRoomSets, type StageMark } from './interior.ts';
import { setPhotoSource } from './interiors/storyTex.ts';
import { Subtitles } from './dialogue.ts';
import { Voices } from './voice.ts';
import { VoiceClips } from './voiceClips.ts';
import { campusFeel } from './playerFeel.ts';
import { TimeScale } from '../core/timeScale.ts';
import { Traversal } from '../player/traversal.ts';
import { Dust } from './dust.ts';
import { RaceMusic } from './raceMusic.ts';
import { StoryMusic } from './storyMusic.ts';
import { Portraits } from './portraits.ts';
import { CampusScreens, DoorCut, DroneEyes, Motorbike, MudSlide, Tarp, festBanner } from './props.ts';
import { Rover } from './rover.ts';
import { countdownFor, dayOf, enterDay, syncCampaign, transitionsDue } from './campaign.ts';
import { FestDressing } from './festDressing.ts';
import { FestLife } from './festLife.ts';
import { loadBikeModel } from './bikeModel.ts';
import { propWarmers } from './propModels.ts';
import { ClueBook } from './clues.ts';
import { openBoard } from './evidence.ts';
import { createPlayerHumanoid, shadowOnlyLayer } from '../character/playerModel.ts';
import { CheckRing, Drone, coinModel, itemModel, shardModel } from './actors.ts';
import { Cinema, type Shot } from './cinema.ts';
import { Fireflies, Lightning, Rain, Sparks } from './fx.ts';
import { Barks, TScale, type MeleeTarget } from './tscale.ts';
import { Brawl } from './brawl.ts';
import { FightFx } from './fightFx.ts';
import { FightVoices } from './fightVoices.ts';
import { CATEGORIES, WEAPONS, WeaponWheel, weaponById, weaponModel, type WeaponId } from './arsenal.ts';
import { CampusGuns, WHEEL_GUN, sphereTarget } from './guns.ts';
import { Grenades } from './grenades.ts';
import { Cover } from './cover.ts';
import { Blood } from './blood.ts';
import { Explosions } from './explosions.ts';
import type { ShotHit } from '../weapons/combat.ts';
import { CAMPUS_GUNS, type WeaponDef } from '../weapons/defs.ts';
import { CampusSound } from './soundscape.ts';
import { buildHumps } from './ramps.ts';
import { WheelSpray } from '../vehicles/spray.ts';
import { Kalki, MAX_UPGRADE, PAINTS, UPGRADE_COST, loadKalkiModel } from './kart.ts';
import { CLUB_RIVALS, Race, ordinal, raceSignup, type RaceResult, type Rival } from './race.ts';
import { claimDaily, has, levelOf, loadProfile, resetForDemo, resetStory, saveProfile, titleFor } from './profile.ts';
import { badgeViews, checkBadges, goalViews, refreshGoals, starsTotal, trackGoal, type GoalEvent } from './meta.ts';
import { createLoadingScreen } from '../ui/loadingScreen.ts';
import { initPwa } from '../pwa.ts';

initPwa();

const FIXED_DT = 1 / 60;
const params = new URLSearchParams(location.search);

const canvas = document.getElementById('view') as HTMLCanvasElement;
const uiRoot = document.getElementById('ui') as HTMLDivElement;
// The loading screen names the story being loaded, as the title screen does after it.
const loading = createLoadingScreen(uiRoot, 'campus', { story: STORY_CHOICES.find((c) => c.v === STORY_VERSION)?.name });
const progress = (f: number, text: string) => loading.set(f, text);
const frame = () => new Promise<void>((r) => requestAnimationFrame(() => r()));

const C = (h: string) => new THREE.Color(h);
/** The title screen: a clear Pokhara afternoon (less haze than the forest, so the Himalaya shows). */
const AFTERNOON: AtmosphereState = { zenith: C('#3c78c2'), horizon: C('#c9d6de'), fog: C('#b4c3cc'), sunColor: C('#ffd29a'), sunIntensity: 3.8, envIntensity: 0.8, fogDensity: 0.0011, fogFalloff: 0.02, cover: 0.28, exposure: 1 };
/** Direction toward a light in the sky: bearing in degrees clockwise from north (-z), elevation in degrees. */
const sky = (bearing: number, elevation: number) => {
  const b = THREE.MathUtils.degToRad(bearing);
  const e = THREE.MathUtils.degToRad(elevation);
  return new THREE.Vector3(Math.sin(b) * Math.cos(e), Math.sin(e), -Math.cos(b) * Math.cos(e));
};
/**
 * The story's skies: the sun going down at 7 PM, a moonlit monsoon night, sunrise over Machhapuchhre.
 * The light moves through the night (sunDir): the dusk sun low in the west-north-west, where it sets over Lamachaur in
 * the monsoon months, so shadows run long to the east; the moon high in the south-east; before dawn the light low in
 * the east; the morning sun up over the east-north-east. The sky is warm only toward the sun (horizon) and cools away
 * from it (horizonAway); the shadows take the blue of the open sky (fill) instead of the sunset's orange.
 */
const SKIES: Record<Sky, AtmosphereState> = {
  dusk: { zenith: C('#33507e'), horizon: C('#e6a676'), horizonAway: C('#9a9db6'), fog: C('#948e98'), sunColor: C('#ffb072'), sunIntensity: 2.5, envIntensity: 0.72, fogDensity: 0.0013, fogFalloff: 0.02, cover: 0.42, exposure: 1.1, sunDir: sky(285, 11), fill: 0.22 },
  // Deep navy overhead, a dim grey-blue horizon and silver (not blue) moonlight: a saturated blue sky
  // plus a strong blue moon washed the whole campus electric blue and turned leaves white.
  night: { zenith: C('#05080f'), horizon: C('#212838'), horizonAway: C('#171c28'), fog: C('#121722'), sunColor: C('#c4cde0'), sunIntensity: 0.95, envIntensity: 0.38, fogDensity: 0.0016, fogFalloff: 0.02, cover: 0.5, exposure: 1.18, sunDir: sky(135, 40) },
  // Clear and still dark, with first light low in the east (V2 mission 10, 5:20 AM).
  predawn: { zenith: C('#080d1c'), horizon: C('#4a4456'), horizonAway: C('#262a3a'), fog: C('#1e2130'), sunColor: C('#c8cfe2'), sunIntensity: 1.05, envIntensity: 0.4, fogDensity: 0.0012, fogFalloff: 0.02, cover: 0.14, exposure: 1.12, sunDir: sky(100, 22) },
  dawn: { zenith: C('#4a6fae'), horizon: C('#f6c08e'), horizonAway: C('#b3b8ca'), fog: C('#bdb2ab'), sunColor: C('#ffc28a'), sunIntensity: 3.1, envIntensity: 0.76, fogDensity: 0.0012, fogFalloff: 0.02, cover: 0.3, exposure: 1.05, sunDir: sky(70, 13), fill: 0.3 },
};

/**
 * Every 2D canvas the game paints (ground, map, signs, faces, decals, the minimap) is kept in
 * ordinary memory. Chrome keeps big canvases on the GPU, and when graphics memory runs out the GPU
 * resets and those come back empty: the roads and the minimap went blank mid-game and stayed blank,
 * because each is painted once and three.js re-uploads textures from the (now empty) canvases.
 */
function keepCanvasesInMemory(): void {
  const proto = HTMLCanvasElement.prototype as unknown as { getContext(type: string, options?: object): unknown };
  const getContext = proto.getContext;
  proto.getContext = function (this: HTMLCanvasElement, type: string, options?: object) {
    return getContext.call(this, type, type === '2d' ? { willReadFrequently: true, ...options } : options);
  };
}

async function boot(): Promise<void> {
  keepCanvasesInMemory();
  const settings = loadSettings();
  const forced = qualityOverride();
  if (forced) settings.quality = forced;
  // The preset with the player's graphics overrides (a ?quality= in the address, used by tests, takes the preset as it is).
  const preset = forced ? { ...PRESETS[forced] } : resolvePreset(settings);
  /** What this world was built with: Settings asks to restart when a change needs a rebuild. */
  const built = { quality: settings.quality, graphics: { ...settings.graphics } };
  setCharacterDetail(settings.quality !== 'low');

  const touchDevice = window.matchMedia('(pointer: coarse)').matches;
  // Phones get MSAA and the colour grade even on Low: tile-based mobile GPUs resolve MSAA almost for free, and the
  // grade is a few ALU ops in tone mapping. Without them foliage and roof edges were jagged and colours flat.
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: preset.antialias || touchDevice, powerPreference: 'high-performance', stencil: false, preserveDrawingBuffer: params.has('test') });
  // Reading each shader's error log makes the browser wait for every compile in turn (seconds on phones).
  renderer.debug.checkShaderErrors = import.meta.env.DEV;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  if (preset.grading || touchDevice) installGrade(renderer);
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  // Characters and signboards cast their shadows from one-draw casters on a shadow-only layer.
  shadowOnlyLayer(renderer);
  // Opaque draws grouped by shader program, then material. three.js orders them by material alone, which
  // interleaves programs: about 125 program switches a frame, each re-sending every light uniform (the sun's
  // shadow matrix alone went 170 times a frame). The order of opaque draws changes nothing on screen.
  const props = renderer.properties;
  const idOf = (m: THREE.Material) => (m as unknown as { id: number }).id;
  const programOf = (m: THREE.Material) => (props.get(m) as { currentProgram?: { id: number } }).currentProgram?.id ?? 0;
  renderer.setOpaqueSort((a: RenderItem, b: RenderItem) =>
    a.groupOrder - b.groupOrder || a.renderOrder - b.renderOrder || programOf(a.material) - programOf(b.material) || idOf(a.material) - idOf(b.material) || a.z - b.z || a.id - b.id);
  setMaxAnisotropy(Math.min(8, renderer.capabilities.getMaxAnisotropy()));
  // Low (phones start there): textures at most textureSize, so the tab stays inside a phone's memory.
  setTextureCap(preset.textureSize < 1024 ? preset.textureSize : 0);
  // High on a desktop GPU: the surfaces block-compressed (2K walls, floors and ground in less GPU memory than the
  // 1K JPEGs), their ARM maps too where the GPU reads BC5.
  useHiResSurfaces(settings.quality === 'high' && preset.textureSize >= 1024 && !touchDevice && params.get('hires') !== '0'
    && renderer.extensions.has('WEBGL_compressed_texture_s3tc') && renderer.extensions.has('WEBGL_compressed_texture_s3tc_srgb'),
    renderer.extensions.has('EXT_texture_compression_rgtc'));
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(settings.fov, 1, 0.08, 1600);
  camera.rotation.order = 'YXZ';
  // Phones and tablets: their screens have 2-3x more pixels than their GPUs can fill at 60 fps, so cap at 1.5x CSS
  // pixels (1x was a third of a 3x phone's resolution: visibly blocky). The adaptive scale below lowers it if frames run slow.
  const maxRatio = 1.5;
  let resScale = 1;
  const resize = () => {
    const w = window.innerWidth;
    const h = window.innerHeight;
    renderer.setPixelRatio(Math.min(Math.min(window.devicePixelRatio || 1, 2) * preset.pixelRatio, maxRatio) * resScale);
    renderer.setSize(w, h, false);
    canvas.style.width = `${w}px`;
    canvas.style.height = `${h}px`;
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  resize();
  window.addEventListener('resize', resize);
  const input = new Input(canvas);
  // Every menu, dialogue and card is a .cq-overlay (ui.ts open()): a gamepad drives them too.
  input.gamepad.menus = '.cq-overlay';

  // The player's body, Sumit's (the story's villain), the five realistic bodies the story cast wears, the crowd's
  // low-poly ones (students, guards, mechanics), Kalki and Sumit's motorbike load alongside the world.
  const playerModel = Promise.all([loadPlayerModel(), loadCharacterModel('sumit'), ...[...NPC_MODELS, ...PSX_MODELS].map((m) => loadCharacterModel(m))]);
  const kalkiModel = loadKalkiModel();
  const bikeLoad = loadBikeModel();
  progress(0.02, 'Starting physics');
  const R = await initRapier();
  progress(0.04, 'Reading the slope of Lamachaur');
  await frame();
  const ground = new CampusGround();
  const physics = new PhysicsWorld(R, ground as unknown as TerrainData);

  const atmosphere = new Atmosphere(scene, { movingSun: true, sky2: true });
  const copySky = (s: AtmosphereState) => {
    const a = atmosphere.state;
    a.zenith.copy(s.zenith);
    a.horizon.copy(s.horizon);
    a.horizonAway?.copy(s.horizonAway ?? s.horizon);
    if (s.sunDir) atmosphere.sunDir.copy(s.sunDir);
    a.fill = s.fill;
    a.fog.copy(s.fog);
    a.sunColor.copy(s.sunColor);
    Object.assign(a, { sunIntensity: s.sunIntensity, envIntensity: s.envIntensity, fogDensity: s.fogDensity, fogFalloff: s.fogFalloff, cover: s.cover, exposure: s.exposure });
  };
  copySky(AFTERNOON);
  atmosphere.apply(scene);
  atmosphere.configureShadows(preset.shadowMapSize, preset.shadowRange, preset.shadows);

  const aniso = Math.min(8, renderer.capabilities.getMaxAnisotropy());
  await bikeLoad;
  // The rooms the story furnishes for its scenes (story 2's briefings, interiors/sets.ts), before any room is furnished.
  setRoomSets(STORY_ROOMS);
  const world = await buildCampus({
    ground, physics, preset, aniso,
    progress: (f, t) => progress(0.08 + f * 0.8, t),
  });
  scene.add(world.group);
  // The real landscape round Pokhara out to the Annapurnas (src/campus/himalaya.ts); the old painted ring of
  // mountains stays as the fallback if its files can't be read.
  progress(0.89, 'Raising the Annapurnas');
  let landscape: Landscape | null = null;
  try {
    landscape = await Landscape.load({ renderer, sky: atmosphere.skyUniforms, quality: settings.quality, groundHeight: (x, z) => ground.heightAt(x, z), datum: ground.datum });
    scene.add(landscape.group);
    landscape.inFarBand(atmosphere.sky);
    // The far projection again inside the render, from the camera actually drawn: anything that moves or zooms the
    // camera after the frame's update (a film, a probe) still gets mountains that line up with the campus.
    const land = landscape;
    scene.onBeforeRender = (_r, _s, cam) => {
      if (land.split.active && (cam as THREE.PerspectiveCamera).isPerspectiveCamera) land.project(cam as THREE.PerspectiveCamera);
    };
    // The cumulus is the landscape's cloud deck now; the dome keeps the high cirrus.
    atmosphere.skyUniforms.uDeck.value = 1;
    // The painted fields round the square (world.ts outerGround) give way to the real ground: drawn with the
    // campus, they would cover it out to 1.5 km.
    const outer = world.group.getObjectByName('outer-ground');
    if (outer) outer.visible = false;
  } catch (e) {
    console.warn('[campus] landscape not loaded, using the painted backdrop', e);
    scene.add(world.backdrop);
  }
  world.bindSky(atmosphere.state.horizon, atmosphere.state.zenith);
  atmosphere.buildEnvironment(renderer, scene);
  atmosphere.apply(scene);
  // The GPU can reset when graphics memory runs out. three.js restores the context and re-uploads
  // textures from their sources (kept in memory, above); the sky's light was a GPU render: redo it.
  canvas.addEventListener('webglcontextrestored', () => {
    atmosphere.rebuildAfterContextLoss(renderer, scene);
    console.warn('[campus] graphics context restored');
  });

  // The player starts outside the main gate on Lamachaur Marg, facing into campus (title camera aside).
  const [ccx, ccz] = centroid(DATA.boundary);
  const ox = GATE[0] - ccx;
  const oz = GATE[1] - ccz;
  const ol = Math.hypot(ox, oz);
  const startX = GATE[0] + (ox / ol) * 9;
  const startZ = GATE[1] + (oz / ol) * 9;
  const startYaw = Math.atan2(ox / ol, oz / ol);
  const player = new Player(physics, ground as unknown as TerrainData, startX, startZ, startYaw);
  player.bounds = WORLD_HALF - 12;
  player.sensitivity = settings.mouseSensitivity;
  player.invertY = settings.invertY;
  player.baseFov = settings.fov;
  // Natural human paces, with controls that answer at once (playerFeel.ts: quick to start, stop and turn;
  // forgiving jumps). Kalki covers the long distances. A hard landing dips the view.
  campusFeel(player);
  player.tpc.landKick = 1;
  // Smoothness: ease the drawn body over stair steps; exact camera follow, soft pull-in past trunks.
  player.smoothSteps = true;
  player.tpc.smoothFollow = true;
  // The player's own model (public/assets/models/player/survivor.glb); the built-in suit is the fallback.
  await playerModel;
  player.attachCharacter(scene, PLAYER_SUIT);
  physics.step();

  progress(0.9, 'Fuelling Kalki');
  const profile = loadProfile();
  // Story 3: the campaign record, rebuilt from progress (a save from before it existed gets one here).
  if (syncCampaign(profile)) saveProfile(profile);
  await kalkiModel;
  const kart = new Kalki(physics, ground as unknown as TerrainData, KART_HOME.x, KART_HOME.z, KART_HOME.heading, preset.headlightShadows);
  scene.add(kart.root);
  kart.setUpgrades(profile.upgrades);
  kart.setPaint(profile.paint);
  kart.boostUnlocked = has(profile, 'boost');
  for (let i = 0; i < 40; i += 1) {
    kart.fixedUpdate(FIXED_DT);
    physics.step();
  }
  kart.postPhysics();
  kart.update(0, 1, 0);

  progress(0.93, 'Students arriving for class');
  await frame();
  // Each passer-by is a dozen draw calls; phones get a smaller crowd.
  const people: Person[] = populate(scene, ground, physics, preset.vegetationDensity * (touchDevice ? 0.6 : 1), GUARD_POSTS_TAKEN);
  const audio = new AudioEngine();
  // Kalki's engine, tyres and wind sat on top of everything else while driving: the vehicle bus runs
  // about 5 dB lower here (the forest game keeps its truck as it was).
  audio.setVehicleLevel(0.55 * settings.vehicleVolume);
  audio.setVolume(settings.masterVolume);
  audio.setMix(settings.sfxVolume, settings.ambienceVolume);
  audio.setMusic(settings.musicVolume);
  input.gamepad.lookScale = settings.padLook;
  // The menus' own sound (menu/menuAudio.ts): music, the town and the workshop, the interface's clicks.
  const menuAudio = new MenuAudio();
  const menuLevels = (s: Settings) => menuAudio.setLevels({ master: s.masterVolume, music: s.musicVolume, sfx: s.sfxVolume, amb: s.ambienceVolume });
  menuLevels(settings);
  const sfx = (s: UiSound) => menuAudio.play(s);
  // Browsers start audio only from a user gesture: the splash's key is one, but the menu can open without
  // it (after a story switch reloads the page), so the first key or tap anywhere also wakes the menu sound.
  const wakeMenuAudio = () => menuAudio.unlock();
  window.addEventListener('pointerdown', wakeMenuAudio, { once: true, capture: true });
  window.addEventListener('keydown', wakeMenuAudio, { once: true, capture: true });
  // Low graphics (and phones): no frosted glass behind the menu panels.
  document.body.classList.toggle('m-lowfx', settings.quality === 'low' || touchDevice);
  // Footsteps and landings: player.onStep / onLand, set with the body's other effects (below, "the body in the world").
  player.onBreath = (inhale, strength) => {
    if (state === 'play' && mode === 'foot') audio.breath(inhale, strength);
  };
  const ui = new CampusUI(uiRoot, world.mapCanvas);
  const sound = new CampusSound(audio);
  // The Go-Kart Grand Prix's race score and crowd (raceMusic.ts): silent and idle outside a race.
  const raceMusic = new RaceMusic(audio);
  // Story 2's own score (storyMusic.ts, docs/BUILD_PLAN.md SOUND DIRECTION); stories 1 and 3 have none.
  const storyMusic = STORY_VERSION === 2 ? new StoryMusic(audio) : null;
  /** A mini-game of an interlude is being played (story 2's playful music). */
  let miniOn = false;
  const nearDrones: Drone[] = [];
  ui.onSound = (n, g) => audio.play(n, undefined, g ?? 1);

  // ------------------------------------------------------------------ cinematics and effects
  const cinema = new Cinema(uiRoot);
  // Dialogue cards: portraits from the 3D characters, the player's name, MITRA's mood, the radio log.
  const portraits = new Portraits(renderer);
  // The evidence board in the story's rooms pins the cast's portraits (interiors/storyTex.ts).
  setPhotoSource((id) => portraits.get(id));
  ui.dialogue.portrait = (id) => portraits.get(id);
  ui.dialogue.fill = (t) => t.replaceAll('{name}', profile.name || 'Student').replaceAll('{roll}', profile.roll || 'not on file');
  ui.dialogue.mitraWarm = () => STORY_VERSION === 2 && profile.story >= 10;
  ui.dialogue.log = (who, text) => {
    profile.radioLog.push({ m: missions.def?.title ?? '', who, text });
    if (profile.radioLog.length > 80) profile.radioLog.splice(0, profile.radioLog.length - 80);
  };
  // The story's lines read aloud, at the voices volume (Settings, Audio; 0 turns them off). Story 2's are recorded, each
  // character in an ElevenLabs voice of their own (voiceClips.ts); any line without a recording, and stories 1 and 3,
  // in the browser's voices (voice.ts: a voice and accent each, the register from the body the game gives them).
  const voiceLevel = () => settings.masterVolume * (settings.voiceVolume ?? 0.9);
  const voices = new Voices(voiceLevel, (id) => NPCS.find((n) => n.id === id)?.outfit.model);
  const clips = STORY_VERSION === 2 ? new VoiceClips(audio.ctx, voiceLevel) : null;
  const hushVoices = () => {
    voices.hush();
    clips?.stop();
  };
  ui.dialogue.speak = (s, kind, text, raw) => {
    // Story 2: the music cuts out on Sumit's "You were supposed to be simple." (BUILD_PLAN.md, SOUND DIRECTION).
    if (storyMusic && text === V2_TEXT.m9.sumitEnd[0]) storyMusic.cut(9);
    hushVoices();
    if (clips && s.id && clips.play(s.id, kind, raw)) return true;
    return voices.speak(s.id, s.name, kind, text);
  };
  ui.dialogue.prepare = (s, lines) => {
    if (clips && s.id) clips.prepare(s.id, lines);
  };
  ui.dialogue.hush = hushVoices;
  document.addEventListener('visibilitychange', () => document.hidden && hushVoices());
  const subs = new Subtitles(uiRoot, ui.dialogue, (id) => VOICES[id]?.name ?? NPCS.find((n) => n.id === id)?.name ?? id);
  // Cutscene props (story 2): the fest banner on the gate, Kalki's tarp, the drones over the RIC.
  const locCard = new LocationCard(uiRoot);
  // The main gate (story 2): open, or shut by MITRA. `gateTo` is where the leaves are heading.
  let gateOpen = 1;
  let gateTo = 1;
  let gateRate = Infinity;
  /** Camera shake for big impacts: seconds left and strength. Applied for the render only. */
  let shakeT = 0;
  let shakeLen = 1;
  let shakeAmp = 0;
  const shakeOff = new THREE.Vector3();
  /**
   * Whether the gate stands open at the start of a mission (story 2): open until MITRA slams it
   * at the end of mission 1, shut from then on. Mission 10 and the ending open and shut it in
   * their cutscenes. Story 1 has no reason to shut it.
   */
  const gateFor = (index: number) => (STORY_VERSION !== 2 || index <= 0 || index >= MISSIONS.length ? 1 : 0);
  // MITRA's spotted lines: never the same twice in a row, at most one every 6 seconds.
  let spottedLast = -1;
  let spottedAt = -1e9;
  let stingerAt = -1e9;
  const spotted = () => {
    storyMusic?.spotted();
    const now = performance.now();
    if (now - stingerAt > 4000) {
      stingerAt = now;
      audio.play('alarm');
    }
    if (STORY_VERSION !== 2 || now - spottedAt < 6000 || cutscenes.playing || ui.modal) return;
    const i = missions.index;
    const lines = i < 3 ? V2_TEXT.mitraSpotted.act1 : i < 7 ? V2_TEXT.mitraSpotted.act2 : V2_TEXT.mitraSpotted.act3;
    let k = Math.floor(Math.random() * lines.length);
    if (k === spottedLast) k = (k + 1) % lines.length;
    spottedLast = k;
    spottedAt = now;
    subs.show('mitra', lines[k]);
    window.setTimeout(() => {
      if (!cutscenes.playing && performance.now() - spottedAt >= 3000) subs.show(null, '');
    }, 3200);
  };
  const tarp = new Tarp();
  const droneEyes = new DroneEyes();
  const doorCut = new DoorCut();
  const mud = new MudSlide();
  // The story's motorbike: Sumit rides it himself (his own model, seated) in story 2; in story 3 it is the
  // Kestrel delivery rider's, and it gets away at the end of every chase.
  const bike = new Motorbike(BIKE_RIDER.outfit, BIKE_RIDER.extras);
  scene.add(tarp.obj, droneEyes.group, doorCut.obj, mud.obj, bike.obj);
  // Story 3: Rakshak-1 (a copy of Kalki's model, so it is built once that has loaded), for Day 7's chase and cutscenes.
  const rover = HAS_ROVER ? new Rover() : null;
  if (rover) scene.add(rover.obj);
  // C8: the clock spinning through the night (digits from tables, so nothing is allocated per frame).
  const clockEl = document.createElement('div');
  clockEl.className = 'cq-clockspin';
  clockEl.innerHTML = '<span></span>:<span></span> <small></small>';
  uiRoot.append(clockEl);
  const [clockH, clockM, clockAp] = Array.from(clockEl.children) as HTMLElement[];
  const HOURS = ['12', '1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11'];
  const MINS = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'));
  let clockFrom = 0;
  let clockTo = 0;
  let clockT = -1;
  let clockOver = 1;
  let clockShown = -1;
  const parseClock = (s: string) => {
    const [h, m] = s.split(':').map(Number);
    return h * 60 + m;
  };
  // C8: the rain dying away; -1 means the weather decides.
  let rainCut = -1;
  let rainCutTo = 0;
  let rainCutRate = 1;
  // C10: the credits roll.
  const creditsEl = document.createElement('div');
  creditsEl.className = 'cq-credits';
  uiRoot.append(creditsEl);
  let crowdSpawned = false;
  /** The fest crowd (story 3): hidden while a replay shows an earlier day, back on day 7. */
  const festCrowd: Person[] = [];
  // Clues (stories 2 and 3): gold and silver cards.
  /** Story 3: the board's outsiders column can be accused, and takes the supplier's name once a card names it. */
  const outsiders = (): { otherSuspect?: Suspect; otherName?: string } => (CULPRIT === OTHER_COLUMN
    ? { otherSuspect: CULPRIT, otherName: OTHER_NAMED && OTHER_NAMED.after.some((c) => profile.clues[c]) ? OTHER_NAMED.name : undefined }
    : {});
  // A card found: saved at once, and (story 3) the campaign record's evidence rebuilt with it, never a mission behind.
  const clueBook = HAS_CLUES ? new ClueBook(uiRoot, CLUES, profile, V2_TEXT.clueUi, (n) => audio.play(n), () => { if (CAMPAIGN) syncCampaign(profile); saveProfile(profile); }, ALWAYS_GOLD) : null;
  // C5: Asha's radio portrait breaking into static.
  const staticEl = document.createElement('div');
  staticEl.className = 'cq-static';
  uiRoot.append(staticEl);
  // M2: "look closer" at a person during a conversation (clue c1). A hotspot over their chest.
  const lookEl = document.createElement('button');
  lookEl.className = 'cq-look';
  lookEl.type = 'button';
  lookEl.setAttribute('aria-label', V2_TEXT.clueUi.lookCloser);
  lookEl.innerHTML = `<span>${V2_TEXT.clueUi.lookCloser} <kbd>F</kbd></span>`;
  uiRoot.append(lookEl);
  let lookAt: { pos: THREE.Vector3; found: () => void } | null = null;
  const lookV = new THREE.Vector3();
  const lookFound = () => {
    if (!lookAt) return;
    const l = lookAt;
    lookAt = null;
    lookEl.classList.remove('on');
    // The camera glances down at the lanyard for a moment (in a scene, the scene's camera does).
    const chest = new THREE.Vector3(l.pos.x, l.pos.y + 1.25, l.pos.z);
    if (scenes.playing) scenes.glance(chest, 1.6);
    else cinema.talk(camera.position.clone(), chest, camera);
    audio.play('click');
    window.setTimeout(() => l.found(), 500);
  };
  lookEl.addEventListener('pointerdown', (e) => {
    e.stopPropagation();
    lookFound();
  });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyF' && lookAt) lookFound();
  });
  const banner = FEST_BANNER ? festBanner(world.gate, FEST_BANNER.title, FEST_BANNER.sub) : null;
  if (banner) scene.add(banner);
  const rain = new Rain(touchDevice ? 700 : 1600);
  const sparks = new Sparks(600);
  const dust = new WheelSpray();
  const lightning = new Lightning();
  const fireflies = new Fireflies(touchDevice ? 60 : 110);
  scene.add(rain.lines, sparks.points, dust.points, fireflies.points, buildHumps(ground, physics));
  lightning.onThunder = () => audio.play('thunder');
  /**
   * Hit-stops and slow motion (core/timeScale.ts): one factor on the frame time for physics, animation and
   * particles alike. `slowmo(s)`: s real seconds at 30 % speed, easing back over the end.
   */
  const timeFx = new TimeScale();
  timeFx.enabled = settings.slowMotion ?? true;
  const slowmo = (s: number) => timeFx.slowMo({ seconds: s, scale: 0.3, easeIn: 0.05, easeOut: 0.25 });

  // ------------------------------------------------------------------ the body in the world
  // Vaulting and climbing (player/traversal.ts), leaning into the pace, turns and slopes (PlayerClips), and what
  // the body does to the world: dust off dry ground (dust.ts), slaps, scuffs and thuds, jolts of the camera,
  // people glancing round or staggering when run into.
  const traversal = new Traversal(physics, ground as unknown as TerrainData, groups(PROBE, GROUP.STATIC));
  player.traversal = traversal;
  player.bodyLanguage = true;
  player.tpc.shakeScale = settings.cameraShake ?? 1;
  const dustFx = new Dust(touchDevice ? 120 : 220);
  scene.add(dustFx.points);
  // Lighter than the ground it comes off: dust in the air catches the light.
  const DUST_SOIL = new THREE.Color('#b59b7c');
  const DUST_PATH = new THREE.Color('#c6baa4');
  const DUST_HARD = new THREE.Color('#d2ccc0');
  const dustOut = { color: DUST_SOIL, k: 0 };
  /** The dust the ground at (x, z) gives up: its colour and how much (0: none). Dry earth most, paths and the sports ground less, paving a little, grass and wet ground none. */
  const dustAt = (x: number, z: number) => {
    dustOut.k = 0;
    if (wet > 0.2) return dustOut;
    const c = ground.classAt(x, z);
    if (c === CLS.soil) {
      dustOut.color = DUST_SOIL;
      dustOut.k = 1;
    } else if (c === CLS.path || c === CLS.pitch) {
      dustOut.color = DUST_PATH;
      dustOut.k = c === CLS.path ? 0.8 : 0.6;
    } else if (c === CLS.paved || c === CLS.road || c === CLS.building) {
      dustOut.color = DUST_HARD;
      dustOut.k = c === CLS.building ? 0.15 : 0.3;
    }
    return dustOut;
  };
  const bv = new THREE.Vector3();
  const bv2 = new THREE.Vector3();
  const forwardOf = (out: THREE.Vector3) => out.set(-Math.sin(player.facing), 0, -Math.cos(player.facing));
  /** Passers-by within `r` m of `at` glance at it. */
  const noticed = (at: THREE.Vector3, r: number, seconds = 1.5) => {
    for (const q of people) if (!q.hidden && q.pos.distanceToSquared(at) < r * r) q.notice(at, seconds * (0.8 + Math.random() * 0.4));
  };
  player.onStep = (e) => {
    audio.footstep(e.surface, e.intensity, player.renderPos);
    // Running on dry ground: a little dust kicked back from each foot.
    if (!player.running || player.speed < 3) return;
    const d = dustAt(player.renderPos.x, player.renderPos.z);
    if (d.k <= 0) return;
    forwardOf(bv);
    bv2.copy(player.renderPos).addScaledVector(bv, -0.12);
    dustFx.puff('step', bv2, d.k * THREE.MathUtils.clamp((player.speed - 2.5) / 3.3, 0.3, 1), d.color, bv.multiplyScalar(-1));
  };
  player.onLand = (e) => {
    audio.footstep(e.surface, e.intensity, player.renderPos);
    const drop = player.lastDrop;
    const d = dustAt(player.renderPos.x, player.renderPos.z);
    if (d.k > 0) dustFx.puff('land', player.renderPos, d.k * THREE.MathUtils.clamp(drop / 2, 0.3, 1), d.color);
    if (drop > 1.2) {
      // A real drop (off a wall, down a level; a hop on the flat comes down 0.8 m): the knees take it, the view
      // jolts; a big one stops time a beat.
      const k = THREE.MathUtils.clamp((drop - 1.2) / 2.6, 0, 1);
      audio.bodyLand(0.45 + 0.55 * k, player.renderPos);
      player.tpc.addShake({ intensity: 0.025 + 0.05 * k, duration: 0.3 + 0.25 * k, frequency: 10, decay: 2.2 });
      noticed(bv.copy(player.renderPos).setY(player.renderPos.y + 1), 9);
      if (drop > 3.2) timeFx.hitStop(0.09);
    }
  };
  player.onJump = () => {
    audio.cloth(0.45, player.renderPos);
    audio.scuff(player.surface(), 0.3, player.renderPos, 0.07);
  };
  player.onBump = (k) => {
    forwardOf(bv);
    const at = bv2.copy(player.renderPos).addScaledVector(bv, 0.42);
    at.y += 1.2;
    // Ran into someone: they stagger and glare. Into a wall: a thump, a jolt and a breath of plaster dust.
    let hitPerson = false;
    for (const q of people) {
      if (q.hidden || q.pos.distanceToSquared(player.renderPos) > 1.1 * 1.1) continue;
      if ((q.pos.x - player.renderPos.x) * bv.x + (q.pos.z - player.renderPos.z) * bv.z < 0.2) continue;
      q.hit(player.renderPos.x, player.renderPos.z, 0.3 + 0.5 * k);
      hitPerson = true;
      break;
    }
    audio.bump(k, 'rock', at);
    player.tpc.addShake({ intensity: 0.012 + 0.03 * k, duration: 0.22 + 0.1 * k, frequency: 16, decay: 2 });
    if (!hitPerson && k > 0.4 && wet < 0.2) dustFx.puff('bump', at, k, DUST_HARD, bv.multiplyScalar(-1));
    noticed(at, 6, 1.2);
  };
  traversal.events = {
    onStart: (p) => {
      audio.cloth(p.kind === 'climb' ? 0.8 : 0.6, player.renderPos);
      if (p.kind === 'climb' && p.height > 1.1) audio.breath(false, 0.75);
    },
    onPlant: (_p, at, k) => {
      audio.handPlant('rock', k, at);
      if (wet < 0.2) dustFx.puff('hand', at, 0.6 * k, DUST_HARD);
    },
    onScrape: (_p, at) => audio.scuff('rock', 0.7, at, 0.28),
    onEnd: (p, at, impact) => {
      const s = player.surface();
      audio.footstep(s, 0.5 + impact * 0.5, at);
      window.setTimeout(() => audio.footstep(s, 0.4 + impact * 0.4, player.renderPos), 90);
      const d = dustAt(at.x, at.z);
      if (d.k > 0 && p.kind === 'vault') dustFx.puff('land', at, d.k * impact * 0.8, d.color);
      if (p.kind === 'vault' && p.top - p.to.y > 1.3) audio.bodyLand(impact, at);
      noticed(bv.copy(at).setY(at.y + 1), 7, 1.3);
    },
  };
  /** Each frame on foot: a skid when pulling up hard from a run (scuff, dust thrown forward), and the dust itself. */
  let skidCool = 0;
  const bodyFx = (dt: number) => {
    dustFx.light = THREE.MathUtils.clamp(0.22 + Math.max(0, atmosphere.sunDir.y) * 2.2, 0.22, 1);
    dustFx.update(dt, camera, renderer.domElement.height);
    skidCool = Math.max(0, skidCool - dt);
    if (mode !== 'foot' || !player.grounded || traversal.busy || dt <= 0 || skidCool > 0) return;
    if (player.accelFwd < -10 && player.speed > 2.4) {
      skidCool = 0.7;
      const k = THREE.MathUtils.clamp((player.speed - 2) / 3.5, 0.3, 1);
      audio.scuff(player.surface(), k, player.renderPos, 0.2 + 0.1 * k);
      const d = dustAt(player.renderPos.x, player.renderPos.z);
      if (d.k > 0) {
        forwardOf(bv);
        bv2.copy(player.renderPos).addScaledVector(bv, 0.25);
        dustFx.puff('skid', bv2, d.k * k, d.color, bv);
      }
    }
  };
  let fireworks = 0;
  const fireworkAt = new THREE.Vector3();
  const FIRE = ['#ff4a5a', '#ffd24a', '#38e1ff', '#7cff8a', '#ff7ae0', '#ffffff'].map((c) => new THREE.Color(c));
  const startFireworks = (at: THREE.Vector3, seconds: number) => {
    fireworkAt.copy(at);
    fireworks = seconds;
  };

  // ------------------------------------------------------------------ reward moments
  /** The camera punch (0..1); big moments also hold time still a moment (timeFx.hitStop). */
  /** Tests only (window.__campus.timeScale): slows the whole game to look at a moment frame by frame. */
  let testTimeScale = 1;
  let punch = 0;
  const GOLD = new THREE.Color('#ffd24a');
  const CYAN = new THREE.Color('#38e1ff');
  const WHITE = new THREE.Color('#fff6dc');
  const sv = new THREE.Vector3();
  const sv2 = new THREE.Vector3();
  const sp = new THREE.Vector3();
  /**
   * Something good happened at `at`: sparks there, coins flying from it into the wallet,
   * and for big moments a 70 ms freeze and a little camera punch.
   */
  const reward = (at: THREE.Vector3, kind: 'small' | 'medium' | 'big', coins: number) => {
    const n = kind === 'big' ? 46 : kind === 'medium' ? 26 : 12;
    for (let i = 0; i < n; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const s = (kind === 'big' ? 3.5 : 2.2) * (0.5 + Math.random());
      sv.set(Math.cos(a) * s, 2 + Math.random() * (kind === 'big' ? 5 : 3), Math.sin(a) * s);
      sparks.emit(at, sv, i % 3 === 0 ? CYAN : i % 3 === 1 ? GOLD : WHITE, 0.45 + Math.random() * 0.4, 6);
    }
    if (kind === 'big') {
      timeFx.hitStop(0.07);
      punch = 1;
    } else if (kind === 'medium') punch = Math.max(punch, 0.5);
    if (coins > 0) {
      sp.copy(at).project(camera);
      const onScreen = sp.z < 1 && Math.abs(sp.x) < 1.1 && Math.abs(sp.y) < 1.1;
      const x = onScreen ? ((sp.x + 1) / 2) * window.innerWidth : window.innerWidth / 2;
      const y = onScreen ? ((1 - sp.y) / 2) * window.innerHeight : window.innerHeight * 0.55;
      ui.coinFly(x, y, coins);
    }
  };

  /** Daily goals and badges: count the event, announce what it completed, save. */
  const announceBadges = () => {
    for (const b of checkBadges(profile)) ui.achievement(b.icon, 'Badge unlocked', b.name);
  };
  const track = (e: GoalEvent, n = 1) => {
    for (const msg of trackGoal(profile, e, n)) ui.achievement('🎯', 'Daily goal', msg.replace(/^Daily goal: /, ''));
    announceBadges();
    saveProfile(profile);
  };

  // ------------------------------------------------------------------ campus power
  /** Share of campus with its power back: grows with the story, lights windows at night. */
  // The sunrise clock: story clock strings ("7:30 PM") as minutes, ordered through midnight.
  const clockMinutes = (c: string) => {
    const m = /(\d+):(\d+)\s*(AM|PM)/.exec(c);
    if (!m) return 0;
    let h = Number(m[1]) % 12;
    if (m[3] === 'PM') h += 12;
    else h += 24;
    return h * 60 + Number(m[2]);
  };
  const clockString = (min: number) => {
    const h24 = Math.floor(min / 60) % 24;
    const h = h24 % 12 === 0 ? 12 : h24 % 12;
    return `${h}:${String(min % 60).padStart(2, '0')} ${h24 < 12 ? 'AM' : 'PM'}`;
  };
  let shownStoryMin = -2;
  let shownMinutes = -1;
  /** A cutscene may switch the power on mid-mission (C3); it holds until the next mission starts. */
  let powerHold: number | null = null;
  const powerFor = () => powerHold ?? powerLevel(profile.story);
  let powerShown = powerFor();
  /** The story clock the room lights go by (minutes; -1 before any mission), and how evening it is (0..1). */
  let litClock = -1;
  let evening = 1;
  let powerTo = powerShown;
  /** How fast the power level moves to its target (per second), and a floor for window glow before full dark (cutscenes set both). */
  let powerRate = 0.05;
  let glowMin = 0;
  let wet = 0;

  /** Mission intro: a high establishing shot pushing in on the first objective, then a low sweep. */
  const intro = async (d: MissionDef, index: number, at: { x: number; z: number } | null): Promise<void> => {
    const label = isSideIndex(index) ? FEST?.text.menu.kicker ?? 'Optional' : `Mission ${index + 1}`;
    if (!at) {
      ui.banner(`${label} · ${d.title}`, d.clock ? `${d.clock} — ${d.brief}` : d.brief);
      audio.play('objective');
      return;
    }
    const gy = ground.heightAt(at.x, at.z);
    const p = focus();
    // Towards the player (along +x when standing on the objective).
    const base = Math.hypot(p.x - at.x, p.z - at.z) > 1e-3 ? Math.atan2(p.z - at.z, p.x - at.x) : 0;
    const target = new THREE.Vector3(at.x, gy + 1.6, at.z);
    // The low sweep passes 8 to 12 m from the objective, 2 to 3 m up: from the player's side when that is
    // clear, otherwise from the first side around it that is. Objectives often stand beside a building, and a
    // fixed side flew the camera through its walls. Clear: both camera spots outside buildings and above
    // the ground, the move unobstructed, and the objective in sight all the way.
    const sight = groups(0xffff, GROUP.STATIC);
    const blocked = (a: THREE.Vector3, b: THREE.Vector3, stopShort = 0) => {
      const dir = b.clone().sub(a);
      const len = dir.length();
      if (len - stopShort <= 0.1) return false;
      return !!physics.world.castRay(new physics.R.Ray(a, dir.divideScalar(len)), len - stopShort, true, undefined, sight);
    };
    const clearSweep = (from: THREE.Vector3, to: THREE.Vector3) => {
      for (const q of [from, to, from.clone().lerp(to, 0.5)]) {
        if (q.y < ground.heightAt(q.x, q.z) + 1 || DATA.buildings.some((b) => pointInPoly(q.x, q.z, b.pts))) return false;
        if (blocked(q, target, 1.5)) return false;
      }
      return !blocked(from, to);
    };
    let dx = Math.cos(base);
    let dz = Math.sin(base);
    let flip = 1;
    const sweepAt = (cx: number, cz: number, f: number) => {
      const W = (u: number, h: number, side: number) => new THREE.Vector3(at.x + cx * u + cz * side * f, gy + h, at.z + cz * u - cx * side * f);
      return [W(12, 3.2, 9), W(8, 2.2, -7)] as const;
    };
    search: for (const turn of [0, 1, -1, 2, -2, 3, -3, 4]) {
      for (const f of [1, -1]) {
        const a = base + (turn * Math.PI) / 4;
        const [from, to] = sweepAt(Math.cos(a), Math.sin(a), f);
        if (clearSweep(from, to)) {
          dx = Math.cos(a);
          dz = Math.sin(a);
          flip = f;
          break search;
        }
      }
    }
    const V =(u: number, h: number, side = 0) => new THREE.Vector3(at.x + dx * u + dz * side * flip, gy + h, at.z + dz * u - dx * side * flip);
    const replay = (profile.stars[d.id] ?? 0) > 0;
    const shots: Shot[] = [];
    if (!replay) shots.push({ from: V(110, 60, -30), to: V(55, 30, -12), look: target.clone().setY(gy - 4), lookTo: target, dur: 3.6, fov: 55 });
    shots.push({ from: V(12, 3.2, 9), to: V(8, 2.2, -7), look: target, dur: replay ? 2.2 : 2.8, fov: 48 });
    audio.play('sting');
    window.setTimeout(() => audio.play('whoosh'), 250);
    document.body.classList.add('cq-cinematic');
    await cinema.play(shots, { kicker: d.clock ? `${label} · ${d.clock}` : label, title: d.title, sub: d.brief }, settings.fov);
    document.body.classList.remove('cq-cinematic');
  };

  /** Over-the-shoulder framing on the person the player is talking to. */
  // ------------------------------------------------------------------ introductions
  /**
   * Someone speaking to you for the first time in this story (missions.ts introduce, before their first talk or
   * radio call): their name card, with their role and who they are (story/intros.ts). In person, a short shot of
   * them (the camera eases in toward their face from a clear angle, never through a wall or the player); on the
   * radio, or from Kalki, or with no clear angle, their portrait on the card. Once per story (profile.met; a new
   * game meets everyone again). Skippable like any shot or card.
   */
  const introSight = groups(0xffff, GROUP.STATIC);
  const introClear = (a: THREE.Vector3, b: THREE.Vector3) => {
    const dir = b.clone().sub(a);
    const len = dir.length();
    if (len < 0.2) return true;
    // (Stopping short of the face: the person stands in a collision post of their own.)
    return !physics.world.castRay(new physics.R.Ray(a, dir.divideScalar(len)), len - 0.75, true, undefined, introSight);
  };
  const introShots = (p: Person): Shot[] | null => {
    const head = new THREE.Vector3(p.pos.x, p.pos.y + 1.55, p.pos.z);
    const me = player.renderPos;
    // Clear of the player's own body (they stand in front of the person): the camera's line to the face passes no
    // nearer than 0.7 m to them.
    const offPlayer = (c: THREE.Vector3) => {
      const dx = head.x - c.x;
      const dz = head.z - c.z;
      const l2 = dx * dx + dz * dz || 1;
      const u = Math.max(0, Math.min(1, ((me.x - c.x) * dx + (me.z - c.z) * dz) / l2));
      return Math.hypot(me.x - c.x - dx * u, me.z - c.z - dz * u) > 0.7;
    };
    const room = (c: THREE.Vector3) => c.y > ground.heightAt(c.x, c.z) + 0.5 && introClear(c, head);
    for (const turn of [0.55, -0.55, 0, 1.05, -1.05, 1.6, -1.6]) {
      const a = p.facing + turn;
      const fx = Math.sin(a);
      const fz = Math.cos(a);
      const from = new THREE.Vector3(head.x + fx * 3.1, head.y + 0.12, head.z + fz * 3.1);
      const to = new THREE.Vector3(head.x + fx * 2.1, head.y + 0.02, head.z + fz * 2.1);
      if (room(from) && room(to) && offPlayer(from) && offPlayer(to)) {
        return [{ from, to, look: head.clone().setY(head.y - 0.08), lookTo: head.clone().setY(head.y - 0.02), dur: 2.9, fov: 38 }];
      }
    }
    return null;
  };
  const escHtml = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c] ?? c);
  const introduce = async (id: string, person: Person | null, radio: boolean): Promise<void> => {
    if (id === 'player' || DEMO_MODE) return;
    const key = String(STORY_VERSION);
    profile.met ??= {};
    const met = (profile.met[key] ??= []);
    if (met.includes(id)) return;
    met.push(id);
    saveProfile(profile);
    const npc = NPCS.find((n) => n.id === id);
    const name = npc?.name ?? VOICES[id]?.name ?? id;
    const roleOf = npc?.role ?? VOICES[id]?.role ?? '';
    const role = roleOf === 'on the radio' ? '' : roleOf;
    const line = INTRO_LINE[id] ?? '';
    const shots = person && !radio && mode === 'foot' && !person.hidden ? introShots(person) : null;
    if (shots) {
      audio.play('whoosh');
      document.body.classList.add('cq-cinematic');
      await cinema.play(shots, { kicker: escHtml(role || 'On campus'), title: escHtml(name), sub: escHtml(line) }, settings.fov);
      document.body.classList.remove('cq-cinematic');
      return;
    }
    audio.play('whoosh');
    await ui.introCard({ name, role: role || (radio ? 'On the radio' : ''), line, portrait: portraits.get(id) });
  };

  const converse = (p: Person | null) => {
    if (!p) {
      cinema.release();
      return;
    }
    if (mode === 'kart') return;
    const me = player.renderPos;
    let dx = p.pos.x - me.x;
    let dz = p.pos.z - me.z;
    const l = Math.hypot(dx, dz) || 1;
    dx /= l;
    dz /= l;
    player.facing = Math.atan2(-dx, -dz);
    const head = me.y + 1.55;
    const cam = new THREE.Vector3(me.x - dx * 1.35 + dz * 0.55, head + 0.12, me.z - dz * 1.35 - dx * 0.55);
    cinema.talk(cam, new THREE.Vector3(p.pos.x, p.pos.y + 1.5, p.pos.z), camera);
  };

  type State = 'title' | 'play' | 'pause' | 'map' | 'menu';
  let state: State = 'title';
  /** On foot, driving Kalki, or racing a go-kart (race.ts; set while a race is on). */
  let mode: 'foot' | 'kart' | 'race' = 'foot';
  let started = false;
  /** The go-kart race; made once the people, effects and barks exist (below). */
  let race = null as unknown as Race;

  // ------------------------------------------------------------------ sky
  let skyFrom: AtmosphereState = AFTERNOON;
  let skyTo: AtmosphereState = AFTERNOON;
  let skyT = 1;
  let skyDur = 2.5;
  let night = false;
  const setSky = (to: AtmosphereState, instant = false, dur = 2.5) => {
    if (to === skyTo && skyT >= 1) return;
    skyDur = dur;
    skyFrom = {
      ...atmosphere.state, zenith: atmosphere.state.zenith.clone(), horizon: atmosphere.state.horizon.clone(),
      fog: atmosphere.state.fog.clone(), sunColor: atmosphere.state.sunColor.clone(),
      horizonAway: atmosphere.state.horizonAway?.clone(), sunDir: atmosphere.sunDir.clone(),
    };
    skyTo = to;
    skyT = instant ? 0.999 : 0;
    night = to === SKIES.night || to === SKIES.predawn;
  };

  // ------------------------------------------------------------------ kart helpers
  const inKart = () => mode === 'kart';
  const focus = () => (mode === 'kart' ? kart.position : mode === 'race' && race.playerKart ? race.playerKart.position : player.renderPos);

  /**
   * The ground under the player, before the physics steps: a step against the clock keeps the pace it was
   * tuned for (no winding), and rain makes grass, paths and bare earth slippery and a little slower
   * (floors indoors stay dry).
   */
  const footing = () => {
    player.tireless = missions.timer !== null;
    const cls = ground.classAt(player.position.x, player.position.z);
    const w = cls === CLS.building ? 0 : wet;
    const soft = cls === CLS.grass || cls === CLS.soil || cls === CLS.path;
    player.groundSpeed = 1 - w * (cls === CLS.soil ? 0.12 : soft ? 0.06 : 0);
    player.groundGrip = 1 - w * (soft ? 0.35 : 0.12);
  };

  /**
   * Where the player's head turns: the person, item or device in reach; a passer-by close in front (held
   * until they pass, so the head doesn't flick from face to face in a crowd); or, standing still while the
   * camera is being turned, where the camera looks (to the side and ahead, never back over the shoulder).
   * Otherwise nothing: left alone, the character glances around by itself (PlayerClips' look-around).
   */
  const headAt = new THREE.Vector3();
  let glance: Person | null = null;
  let idleT = 0;
  /** The camera's last view direction and how long since it last turned (s). */
  const lastView = new THREE.Vector3();
  let viewStill = 99;
  const playerLook = (dt: number): THREE.Vector3 | null => {
    idleT = player.speed < 0.3 ? idleT + dt : 0;
    const view = player.viewForward(headAt);
    viewStill = view.angleTo(lastView) > 0.03 ? 0 : viewStill + dt;
    lastView.copy(view);
    if (state !== 'play' || player.aim > 0.3 || player.faceYaw !== null) return (glance = null);
    // In a story scene, the player looks where the scene says (whoever is talking).
    if (scenes.playing) return sceneLook;
    const at = missions.lookPoint(headAt);
    if (at) return at;
    const p = player.renderPos;
    const fx = -Math.sin(player.facing);
    const fz = -Math.cos(player.facing);
    const ahead = (q: Person, range: number) => {
      const dx = q.pos.x - p.x;
      const dz = q.pos.z - p.z;
      const d = Math.hypot(dx, dz);
      return d > 0.5 && d < range && (dx * fx + dz * fz) / d > 0.25;
    };
    if (glance && !ahead(glance, 4.5)) glance = null;
    if (!glance) {
      let bd = 3.5;
      for (const q of people) {
        const d = Math.hypot(q.pos.x - p.x, q.pos.z - p.z);
        if (d < bd && ahead(q, 3.5)) {
          bd = d;
          glance = q;
        }
      }
    }
    if (glance) return headAt.copy(glance.head);
    if (idleT > 1.2 && viewStill < 2.5) {
      const v = player.viewForward(headAt);
      if (v.x * fx + v.z * fz > -0.15) return headAt.set(p.x + v.x * 10, p.y + 1.6 + v.y * 10, p.z + v.z * 10);
    }
    return null;
  };
  const enterKart = () => {
    if (mode !== 'foot') return;
    mode = 'kart';
    kart.vehicle.enter(player);
    kart.vehicle.setLights(night || skyTo === SKIES.dusk);
    audio.play('thunk', kart.position);
    window.setTimeout(() => audio.engineStart(kart.position, true), 300);
  };
  const exitKart = (): boolean => {
    if (mode !== 'kart') return false;
    if (!kart.vehicle.exit(player)) {
      ui.toast('No room to get out here', 'bad');
      return false;
    }
    kart.vehicle.phys.engineOn = false;
    mode = 'foot';
    audio.play('thunk', kart.position);
    return true;
  };
  let summonCooldown = 0;
  /**
   * The nearest free spot for Kalki around the player: rings outward from 3.5 m to 18 m,
   * trying the direction the player looks first. A spot must be outside buildings, near the
   * player's level, not steep, and clear of anything solid (benches, fences, trees, walls,
   * people) for the whole kart. Paved ground is preferred if it is about as close.
   */
  // Kalki the dune buggy with a little room around it: 2.1 m over the tyres, 2.9 m long, roll cage 1.5 m up
  // (this was still the old go-kart's box, so Kalki could arrive half inside a fence, tree or bench).
  // From 0.4 m up, so gentle slopes and kerbs don't count as blocked.
  const kartShape = new physics.R.Cuboid(1.1, 0.5, 1.5);
  const findKartSpot = (p: { x: number; y: number; z: number } = player.position, lineOfSight = true): { x: number; z: number; heading: number } | null => {
    const look = player.yaw; // view forward is (-sin yaw, -cos yaw)
    const heading = look + Math.PI; // kart forward (sin h, cos h) = view forward
    const rot = { x: 0, y: Math.sin(heading / 2), z: 0, w: Math.cos(heading / 2) };
    const order = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 7, -7, 8];
    let fallback: { x: number; z: number; heading: number; d: number } | null = null;
    for (const r of [3.5, 5, 7, 9.5, 12.5, 15.5, 18]) {
      for (const k of order) {
        const a = look + Math.PI + (k * Math.PI) / 8;
        const x = p.x - Math.sin(a + Math.PI) * r;
        const z = p.z - Math.cos(a + Math.PI) * r;
        if (Math.abs(x) > WORLD_HALF - 16 || Math.abs(z) > WORLD_HALF - 16) continue;
        const gy = ground.heightAt(x, z);
        if (Math.abs(gy - p.y) > 1.6 || ground.slopeAt(x, z) > 0.3) continue;
        if (DATA.buildings.some((b) => pointInPoly(x, z, b.pts))) continue;
        let blocked = false;
        physics.world.intersectionsWithShape(
          { x, y: gy + 0.9, z }, rot, kartShape,
          () => {
            blocked = true;
            return false;
          },
          undefined, groups(GROUP.VEHICLE, GROUP.STATIC | GROUP.DYNAMIC | GROUP.NPC), undefined, kart.vehicle.phys.body,
        );
        if (blocked) continue;
        // Also a clear line from the player to the spot (not behind a wall or fence).
        const dx = x - p.x;
        const dz = z - p.z;
        const len = Math.hypot(dx, dz);
        const ray = new physics.R.Ray({ x: p.x, y: p.y + 0.8, z: p.z }, { x: dx / len, y: 0, z: dz / len });
        if (lineOfSight && physics.world.castRay(ray, len, true, undefined, groups(0xffff, GROUP.STATIC))) continue;
        const paved = ground.surfaceAt(x, z) === 'rock' || ground.surfaceAt(x, z) === 'gravel';
        if (paved) return { x, z, heading };
        if (!fallback) fallback = { x, z, heading, d: r };
      }
      // Grass close by beats a road far away.
      if (fallback && r >= fallback.d + 4) break;
    }
    return fallback;
  };
  const summonKart = () => {
    if (mode !== 'foot' || !missions.kartAllowed()) return;
    // A fresh Kalki: tyres whole.
    kart.vehicle.phys.repair();
    if (summonCooldown > 0) {
      ui.toast(`Kalki is still on the way… (${Math.ceil(summonCooldown)} s)`);
      return;
    }
    if (kart.position.distanceTo(player.renderPos) < 6) {
      ui.toast('Kalki is right here — press E to get in');
      return;
    }
    let spot = findKartSpot();
    let outside = false;
    if (!spot) {
      // Inside a building: Kalki waits outside its door.
      const b = DATA.buildings.find((q) => pointInPoly(player.position.x, player.position.z, q.pts));
      if (b) {
        const e = world.entranceFor(b);
        spot = findKartSpot({ x: e.x, y: ground.heightAt(e.x, e.z), z: e.z }, false);
        outside = !!spot;
      }
    }
    if (!spot) {
      ui.toast('No free space for Kalki here — step somewhere more open', 'bad');
      return;
    }
    kart.place(spot.x, spot.z, spot.heading, ground as unknown as TerrainData);
    summonCooldown = 3;
    // Arrival: a burst of sparks, a whoosh and the engine note.
    const at = new THREE.Vector3(spot.x, ground.heightAt(spot.x, spot.z) + 0.4, spot.z);
    for (let i = 0; i < 40; i += 1) sparks.emit(at, new THREE.Vector3((Math.random() - 0.5) * 6, 1 + Math.random() * 4, (Math.random() - 0.5) * 6), new THREE.Color(i % 2 ? '#38e1ff' : '#ffd24a'), 0.5 + Math.random() * 0.4);
    audio.play('whoosh', at);
    audio.play('keys', player.renderPos);
    ui.toast(outside ? 'Kalki is waiting outside the door' : 'Kalki is here! Press E to get in', 'good');
  };

  ui.onCallKart = () => summonKart();

  // ------------------------------------------------------------------ missions
  const missions: Missions = new Missions({
    scene, world, ground, physics, ui, profile,
    sound: (n) => audio.play(n),
    inKart,
    reposition: (x, z, lx, lz) => {
      const yaw = Math.atan2(x - lx, z - lz);
      if (mode === 'kart') kart.place(x, z, yaw + Math.PI, ground as unknown as TerrainData);
      else player.teleport(x, ground.heightAt(x, z), z, yaw);
    },
    onSky: (sky) => setSky(SKIES[sky]),
    onUnlock: (id) => {
      if (id === 'boost') kart.boostUnlocked = true;
      if (id.startsWith('paint:') && !profile.paints.includes(id.slice(6))) profile.paints.push(id.slice(6));
      if (id === 'engine' || id === 'grip') {
        profile.upgrades[id] = Math.min(MAX_UPGRADE, profile.upgrades[id] + 1);
        kart.setUpgrades(profile.upgrades);
      }
      saveProfile(profile);
      extras.refresh();
    },
    onComplete: (r) => afterMission(r),
    sideKicker: FEST?.text.menu.kicker,
    beats: (d) => beatsFor(d),
    clues: clueBook ?? undefined,
    board: () => openBoardView(),
    storyScene: (id) => scenes.play(id, camera),
    prestage: (id) => scenes.prestage(id),
    title: (d, index) => missionTitle(d, index),
    doorCut: (door, p) => {
      if (!door) {
        doorCut.set(0, 0, 0, 0, null);
        return;
      }
      doorCut.set(door.x, ground.heightAt(door.x, door.z), door.z, door.facing, p);
    },
    lookCloser: (p, onFound) => {
      lookAt = { pos: p.pos, found: onFound };
      lookEl.classList.add('on');
      return () => {
        lookAt = null;
        lookEl.classList.remove('on');
      };
    },
    accuse: () => openBoard(ui, {
      clues: CLUES,
      state: (id) => profile.clues[id] ?? null,
      name: (id) => NPCS.find((n) => n.id === id)?.name ?? id,
      portrait: (id) => portraits.get(id),
      text: V2_TEXT.clueUi,
      sound: (n) => audio.play(n),
      mode: 'accuse',
      suspects: SUSPECTS,
      other: OTHER_COLUMN,
      ...outsiders(),
      questions: ACCUSATION,
      culprit: CULPRIT,
      clearing: WRONG_ACCUSATION,
      // A wrong accusation costs 15 minutes on the sunrise clock (story 2's clock; story 3 has none).
      onWrong: STORY_VERSION === 2 ? () => {
        profile.minutes = Math.max(0, profile.minutes - 15);
        saveProfile(profile);
      } : undefined,
    }),
    bike,
    rover: rover ?? undefined,
    onStep: (st) => {
      // Mission 10: Sumit opens the main gate from his phone as the chase starts (decision 9).
      if (st.kind === 'chase' && st.bike) {
        gateTo = 1;
        gateRate = 1 / 1.6;
        audio.play('gateCreak');
      }
    },
    onBegin: (index, step) => {
      powerHold = null;
      // Story 3's blackout mission picked up part-way (a retry from its checkpoint, Continue after a reload, a
      // replay): dark between its blackout and the lights coming back, lit after that.
      const md = MISSIONS[index];
      if (STORY_VERSION === 3 && POWER_HOLD_MISSION && md?.id === POWER_HOLD_MISSION) {
        const cuts = md.steps.flatMap((s, i) => (s.kind === 'cutscene' ? [i] : []));
        if (cuts.length >= 2 && step > cuts[0]) powerHold = step > cuts[cuts.length - 1] ? 1 : 0;
      }
      if (STORY_VERSION === 3) powerTo = powerFor();
      updateScreens();
      if (CAMPAIGN) {
        syncCampaign(profile);
        setStage(stageNow());
      }
      gateTo = gateOpen = gateFor(index);
      world.gate.setOpen(gateOpen);
    },
    locationCard: (clock, place) => locCard.show(clock, place, chapterOf(missions.def?.id ?? '')?.label),
    spotted,
    // In cover, or sneaking at a beam's edge: the drones miss the player (cover.ts, made further down).
    hidden: (from, d, r) => cover.hiddenFrom(from, d, r),
    cutscene: (id) => cutscenes.play(id, camera),
    reward,
    chime: (n) => audio.chime(n),
    track,
    intro,
    converse,
    introduce: (id, person, radio) => introduce(id, person, radio),
    placeKart: (x, z, heading) => kart.place(x, z, heading, ground as unknown as TerrainData),
    raceStart: () => race.deskAt,
    race: () => registerRace(),
    moment: (kind) => {
      slowmo(kind === 'caught' ? 1.1 : 0.7);
      audio.play('whoosh');
      if (kind === 'caught') ui.trick('GOTCHA!', 'drone caught');
    },
    // A diving drone's zap lands (the heart is taken by missions): the arc, the jolt, the stagger.
    zap: (from, to) => {
      audio.zap(to);
      audio.playerHurt();
      tscale.zap(from, to);
      tscale.interrupt();
      for (let i = 0; i < 30; i += 1) sparks.emit(to, sv.set((Math.random() - 0.5) * 5, Math.random() * 3, (Math.random() - 0.5) * 5), i % 2 ? CYAN : WHITE, 0.3 + Math.random() * 0.3, 6);
      if (mode === 'foot') {
        player.flinch = 1;
        const dx = to.x - from.x;
        const dz = to.z - from.z;
        const l = Math.hypot(dx, dz) || 1;
        player.push((dx / l) * 4.5, (dz / l) * 4.5);
      }
      timeFx.hitStop(0.06);
      shakeAmp = 0.7;
      shakeLen = shakeT = 0.35;
    },
  });

  // ------------------------------------------------------------------ the T-scale
  // Every engineering student's drawing instrument, swung (tscale.ts). It reaches drones that dive
  // at you (the counter) and anyone standing about, who will have something to say about it.
  const barks = new Barks(uiRoot);
  const BARKS = ['Aiya!', 'Oi! Watch it!', 'Ke gareko?!', 'That T-scale is for drawing!', 'Ow! My viva is tomorrow!', 'Bistarai, dai!', "I'll tell the HoD!", 'Go practise orthographic!', 'Hey! Not cool!', 'Aama!', 'My drawing sheet!'];
  /** Struck with anything but the T-scale. */
  const HURT = ['Aiya!', 'Oi! Watch it!', 'Ke gareko?!', 'Ow! My viva is tomorrow!', 'Bistarai, dai!', "I'll tell the HoD!", 'Hey! Not cool!', 'Aama!', 'Put that down!', 'Are you crazy?!'];
  const DUST = new THREE.Color('#9a8e7c');
  const EMBER = new THREE.Color('#ffb25a');
  const meleePool = new Map<object, MeleeTarget>();
  const meleeDrones: Drone[] = [];
  const meleeFor = (key: object, kind: MeleeTarget['kind']): MeleeTarget => {
    let t = meleePool.get(key);
    if (!t) {
      t = { key, kind, a: new THREE.Vector3(), b: new THREE.Vector3(), r: 0.3 };
      meleePool.set(key, t);
    }
    return t;
  };
  const lastLine = new Map<string[], number>();
  /** A line from `list`, never the same one twice running. */
  const pickLine = (list: string[]): string => {
    let k = Math.floor(Math.random() * list.length);
    if (k === lastLine.get(list)) k = (k + 1) % list.length;
    lastLine.set(list, k);
    return list[k];
  };
  /** Knocked over, as they go; once up again (by a T-scale, by Kalki); jumping clear of Kalki. */
  const OOF = ['Ooof!', 'Aaah!', 'Aiya!', 'Whoa—!'];
  const UP_SCALE = ['My back...', 'Was that necessary?!', "I'm telling the HoD!", 'Ow! My viva is tomorrow!', 'Go practise orthographic!', 'Bistarai, dai!'];
  const UP_KART = ['Who taught you to drive?!', 'This is a footpath!', 'Aama! My leg!', 'Kalki! Slow down!', "I'm reporting this buggy!"];
  const DODGE = ['Oi! Watch it!', 'Woah!', 'Slow down!', 'Ke ho yo?!', 'Are you blind?!'];
  // Fist fights' sounds and dust (fightFx.ts, recorded / Kenney, CC0); their banks load with the first fight.
  const fightFx = new FightFx(scene, audio);
  // People going over: a thump and a ring of dust where they land (felt if it is close), a word once up.
  Person.onLand = (p, at, cause, force) => {
    // A recorded body fall once the fight sounds have loaded; the synthesised one until then.
    if (!fightFx.fall(at, force)) audio.play('bodyFall', at, cause === 'vehicle' ? 1.1 : 0.9);
    // Shot (or cut): a pool spreads where they came down.
    if (bleeding.delete(p)) blood.pool(at);
    for (let i = 0; i < 18; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const s = 1.2 + Math.random() * 1.8;
      sparks.emit(at, sv.set(Math.cos(a) * s, 0.3 + Math.random() * 0.9, Math.sin(a) * s), DUST, 0.35 + Math.random() * 0.3, 3);
    }
    if (at.distanceToSquared(player.position) < 64) {
      shakeAmp = Math.max(shakeT > 0 ? shakeAmp : 0, Math.min(0.3, 0.12 + force * 0.02));
      shakeLen = shakeT = 0.18;
    }
    void p;
  };
  const UP_SHOT = ['Are you out of your mind?!', 'Somebody call the police!', "Aama... I can't feel my arm!", 'Stay away from me!', 'Help! Help!'];
  const UP_BLAST = ['My ears...!', 'What was that?!', 'Is everyone okay?!', 'Aama...'];
  Person.onUp = (p, cause) => {
    // A spoken line for a blow or a blast (fightVoices.ts); a vehicle or a shot keeps its own words.
    if ((cause === 'scale' || cause === 'blast') && brawl.sayFor(p, 'up')) return;
    barks.say(p.drawnPos, pickLine(cause === 'vehicle' ? UP_KART : cause === 'shot' ? UP_SHOT : cause === 'blast' ? UP_BLAST : UP_SCALE));
  };
  Person.onDodge = (p) => barks.say(p.drawnPos, pickLine(DODGE));
  // Knocked down, people go limp (character/ragdoll.ts): the ground, and walls, steps and Kalki through Rapier's
  // point projection (the terrain left out: the ground height covers it, exactly and for less).
  const limpFilter = groups(PROBE, GROUP.STATIC | GROUP.VEHICLE);
  const limpN = new THREE.Vector3();
  // People's straight moves (running from gunfire, jumping clear, a fall's slide) stop short of walls, fences and
  // trees: a ray at waist height (the terrain left out; posts too, by the probe group).
  const personRay = new physics.R.Ray({ x: 0, y: 0, z: 0 }, { x: 1, y: 0, z: 0 });
  const personFilter = groups(PROBE, GROUP.STATIC | GROUP.WALKWAY);
  Person.probe = (x, y, z, dx, dz, max) => {
    personRay.origin = { x, y: y + 0.9, z };
    personRay.dir = { x: dx, y: 0, z: dz };
    const hit = physics.world.castRay(personRay, max, true, undefined, personFilter, physics.terrainCollider);
    return hit ? hit.timeOfImpact : max;
  };
  Person.ragdolls = {
    heightAt: (x, z) => ground.standAt(x, z),
    collide: (p, r) => {
      const hit = physics.world.projectPoint(p, false, undefined, limpFilter, physics.terrainCollider);
      if (!hit) return false;
      limpN.set(p.x - hit.point.x, p.y - hit.point.y, p.z - hit.point.z);
      const d = limpN.length();
      if (!hit.isInside && d >= r) return false;
      if (d < 1e-6) return false;
      // Inside: out through the nearest face; just touching: back to the radius.
      limpN.multiplyScalar((hit.isInside ? -1 : 1) / d);
      p.set(hit.point.x + limpN.x * r, hit.point.y + limpN.y * r, hit.point.z + limpN.z * r);
      return true;
    },
  };

  // ------------------------------------------------------------------ the go-kart race (race.ts)
  race = new Race({
    scene, physics, ground, player, ui, hud: uiRoot, people: () => people,
    fx: {
      sound: (n, at, g) => audio.play(n, at, g),
      impact: (k, at) => audio.impact(k, at),
      chime: (s) => audio.chime(s),
      sparks: (at, v, c, life) => sparks.emit(at, v, c, life),
      burst: (at, c, n, sp) => sparks.burst(at, c, n, sp),
      dust: (dt, at, back, sp, surf) => dust.emit(dt, at, back, sp, surf),
      bark: (at, line) => barks.say(at, line),
    },
  });
  // The club's marshal at the registration desk (one of the campus bodies).
  void loadCharacterModel('matt').then(() => race.desk.staff());
  /** Story 2: Jay and Asha race too (in their own clothes), in place of two club racers. */
  const raceRivals = (): Rival[] => {
    if (STORY_VERSION !== 2) return CLUB_RIVALS;
    const raju = NPCS.find((n) => n.id === 'raju');
    const asha = NPCS.find((n) => n.id === 'asha');
    return CLUB_RIVALS.map((r) => (r.name === 'Rohan' && raju ? { ...r, name: 'Jay', outfit: raju.outfit, skill: 0.965 } : r.name === 'Anisha' && asha ? { ...r, name: 'Asha', outfit: asha.outfit } : r));
  };
  /** Coins and XP by place; a first win and a new best time pay extra. */
  const payRace = (r: RaceResult) => {
    if (r.quit) {
      ui.toast('Race abandoned');
      return;
    }
    const coins = [250, 150, 100, 70, 50, 40][r.place - 1] ?? 40;
    const firstWin = r.place === 1 && profile.raceWins === 0;
    const record = profile.raceBest === null || r.time < profile.raceBest;
    if (r.place === 1) profile.raceWins += 1;
    if (record) profile.raceBest = r.time;
    const total = coins + (firstWin ? 200 : 0) + (record ? 50 : 0);
    profile.coins += total;
    profile.xp += [120, 80, 60, 40, 30, 20][r.place - 1] ?? 20;
    saveProfile(profile);
    missions.refreshHud();
    audio.play('clue');
    ui.toast(`${ordinal(r.place)} place · +${total}◈${firstWin ? ' · first win!' : ''}${record ? ' · best time!' : ''}`, 'good');
  };
  let raceStarting = false;
  /**
   * The registration desk's sign-up card (the field, the prizes, the player's record), then the race. Resolves with
   * the race's result, or null when the player said "not now" (or a race could not start).
   */
  const registerRace = async (): Promise<RaceResult | null> => {
    if (race.active || raceStarting || ui.modal) return null;
    const paint = PAINTS[profile.paint] ?? PAINTS.crimson;
    // (The loop lets the mouse go while a card is open and takes it back after.)
    const ok = await raceSignup(ui, {
      me: { name: profile.name || 'You', colour: paint.body ?? '#2b2b2e', number: 7 },
      field: race.field(raceRivals()),
      best: profile.raceBest,
      wins: profile.raceWins,
      prizes: [250, 150, 100, 70, 50, 40],
    });
    if (!ok) return null;
    return startRace();
  };
  /**
   * Kalki away for a race (the player races a copy of it in their paint): its body out of the physics world
   * and its model hidden (not its headlight: the scene's light count stays the same, so nothing recompiles).
   * Back (`at`: where the player's race buggy stopped), it is parked there, the player beside it.
   */
  let kalkiStowed = false;
  const stowKalki = (at: { x: number; z: number; heading: number } | null) => {
    const on = !at;
    kalkiStowed = on;
    for (const c of kart.root.children) {
      const l = c as THREE.SpotLight;
      if (!l.isSpotLight && !kart.root.children.some((o) => (o as THREE.SpotLight).isSpotLight && (o as THREE.SpotLight).target === c)) c.visible = !on;
    }
    kart.vehicle.phys.body.setEnabled(!on);
    if (on) {
      kart.vehicle.setLights(false);
      // A tarp left over Kalki from a cutscene stays with where Kalki was: take it away.
      tarp.clear();
    } else if (at) {
      kart.place(at.x, at.z, at.heading, ground as unknown as TerrainData);
    }
  };
  /**
   * Starts the race from wherever the player is: out of Kalki (stowed for the race), into their buggy on the
   * grid. Resolves once the results close (null if no race started); Kalki is then where their buggy stopped.
   */
  const startRace = async (): Promise<RaceResult | null> => {
    if (race.active || raceStarting) return null;
    raceStarting = true;
    if (mode === 'kart') {
      kart.vehicle.phys.engineOn = false;
      kart.vehicle.occupied = false;
      player.setActive(true);
      mode = 'foot';
    }
    const paint = PAINTS[profile.paint] ?? PAINTS.crimson;
    try {
      const run = race.start({
        playerName: profile.name || 'You',
        player: { body: paint.body, trim: paint.trim, colour: paint.body ?? '#2b2b2e', number: 7 },
        upgrades: profile.upgrades,
        night,
        rivals: raceRivals(),
        // Free roam only: a story race moves the story on.
        again: !missions.def,
      });
      stowKalki(null);
      raceStarting = false;
      const r = await run;
      stowKalki(r.kart);
      payRace(r);
      // "Race again" on the results card: straight back onto the grid.
      if (r.again && !missions.def) window.setTimeout(() => void startRace(), 250);
      return r;
    } catch (err) {
      raceStarting = false;
      if (kalkiStowed) stowKalki({ x: kart.position.x, z: kart.position.z, heading: kart.heading });
      console.error('[race] could not start', err);
      ui.toast('The race could not start', 'bad');
      return null;
    }
  };
  /** The impact character of what is in hand (none for the T-scale: its own clack). */
  const meleeSound = (): MeleeSound | undefined => {
    const w = tscale.weapon;
    if (!w || w.id === 'tscale') return undefined;
    return { edge: w.edge, metal: w.id !== 'bat', mass: w.mass };
  };
  const tscale = new TScale({
    player, physics,
    targets: (out) => {
      out.length = 0;
      const px = player.position.x;
      const pz = player.position.z;
      for (const d of missions.meleeDrones(meleeDrones)) {
        const p = d.obj.position;
        if ((p.x - px) ** 2 + (p.z - pz) ** 2 > 64) continue;
        const t = meleeFor(d, 'drone');
        t.a.copy(p);
        t.b.copy(p);
        t.r = 0.55;
        t.urgent = !!d.divePos;
        out.push(t);
      }
      for (const p of people) {
        // Someone already on the ground (or getting up) is left alone; the rest are where they are drawn.
        if (!p.rig.root.visible || p.down) continue;
        const at = p.drawnPos;
        if ((at.x - px) ** 2 + (at.z - pz) ** 2 > 36) continue;
        const t = meleeFor(p, 'person');
        t.a.set(at.x, p.pos.y + 0.35, at.z);
        t.b.set(at.x, p.pos.y + 1.6, at.z);
        t.r = 0.28;
        out.push(t);
      }
      return out;
    },
    swing: (kind, at) => audio.meleeSwing(kind, at),
    hit: (t, at, dir, power) => {
      if (t.kind === 'drone') {
        missions.strikeDrone(t.key as Drone, dir, power);
        audio.meleeHit('drone', power, at, meleeSound());
        for (let i = 0; i < 28; i += 1) sparks.emit(at, sv.set(dir.x * 3 + (Math.random() - 0.5) * 6, 1 + Math.random() * 4, dir.z * 3 + (Math.random() - 0.5) * 6), i % 3 ? CYAN : WHITE, 0.3 + Math.random() * 0.4, 8);
        return;
      }
      const p = t.key as Person;
      const heavy = power >= 2;
      const ws = meleeSound();
      p.hit(player.position.x, player.position.z, power, dir.x, dir.z);
      // They may fight back (fists against a weapon: less likely) or run (brawl.ts).
      brawl.struck(p, power, at, dir);
      audio.meleeHit('body', power, at, ws);
      // A blade draws blood (a heavy cut leaves them bleeding where they fall).
      if (ws?.edge) {
        guns.effects.blood(at, dir, heavy ? 0.9 : 0.6);
        if (heavy) bleeding.add(p);
      }
      for (let i = 0; i < (heavy ? 14 : 8); i += 1) sparks.emit(at, sv.set(dir.x * (heavy ? 2.5 : 0) + (Math.random() - 0.5) * 2.5, 0.5 + Math.random() * 2, dir.z * (heavy ? 2.5 : 0) + (Math.random() - 0.5) * 2.5), DUST, 0.25 + Math.random() * 0.2, 6);
      // A knock-down: a beat of slow motion as they go over; they say their piece once they are up.
      if (heavy) {
        slowmo(0.32);
        barks.say(p.drawnPos, pickLine(OOF));
      } else if (!brawl.sayFor(p, 'hurt')) barks.say(p.drawnPos, pickLine(ws ? HURT : BARKS));
    },
    wall: (material, at, normal, power) => {
      audio.meleeHit(material, power, at, meleeSound());
      // A swing into Kalki dents it and rocks it.
      if (!kalkiStowed && at.distanceTo(kart.position) < 2.4) damageKalki(0.14 * power, at, sv2.copy(normal).multiplyScalar(-0.5 * power).setY(0.1));
      const metal = material === 'metal';
      for (let i = 0; i < (metal ? 22 : 12); i += 1) sparks.emit(at, sv.set(normal.x * 3 + (Math.random() - 0.5) * 4, 0.8 + Math.random() * 3, normal.z * 3 + (Math.random() - 0.5) * 4), metal ? EMBER : DUST, 0.25 + Math.random() * 0.3, metal ? 9 : 5);
    },
    ground: (at, power) => {
      audio.meleeHit('ground', power, at, meleeSound());
      for (let i = 0; i < 30; i += 1) {
        const a = Math.random() * Math.PI * 2;
        const s = 2 + Math.random() * 3;
        sparks.emit(at, sv.set(Math.cos(a) * s, 0.6 + Math.random() * 1.8, Math.sin(a) * s), DUST, 0.35 + Math.random() * 0.3, 4);
      }
    },
    impact: (f, s) => {
      timeFx.hitStop(f);
      shakeAmp = Math.max(shakeT > 0 ? shakeAmp : 0, s * 0.55);
      shakeLen = shakeT = 0.22;
      if (s >= 0.5) punch = Math.max(punch, 0.35);
    },
    charged: () => audio.chargeReady(),
    // The swing shown with a downloaded clip (brawl.ts; the keyframed one until the clips have loaded).
    swingClip: (id, dur, hitAt, twoHanded) => brawl.swing(id, dur, hitAt, twoHanded),
    drew: () => audio.play('tscaleDraw', player.renderPos),
    sheathed: () => audio.play('tscaleSheath', player.renderPos),
  });
  scene.add(tscale.root);

  // ------------------------------------------------------------------ fist fights (brawl.ts)
  // Spoken fight and crowd lines (fightVoices.ts: ElevenLabs recordings), each with its words in a bubble.
  const fightVoices = new FightVoices(audio, (at, line) => barks.say(at, line));
  // Knocked out (brawl.ts sets how dazed, 0..1): the edges of the screen darken, it blurs and greys, the ears ring.
  const koVeil = document.createElement('div');
  koVeil.style.cssText = 'position:absolute;inset:0;pointer-events:none;opacity:0;transition:opacity .3s;background:radial-gradient(ellipse at center, rgba(0,0,0,0) 30%, rgba(18,4,4,0.9) 100%)';
  uiRoot.appendChild(koVeil);
  let koRing: { osc: OscillatorNode; gain: GainNode } | null = null;
  const knockout = (level: number) => {
    koVeil.style.opacity = level.toFixed(2);
    renderer.domElement.style.filter = level > 0.02 ? `blur(${(level * 2.2).toFixed(2)}px) brightness(${(1 - level * 0.45).toFixed(2)}) saturate(${(1 - level * 0.6).toFixed(2)})` : '';
    const ctx = audio.ctx;
    if (level > 0.05 && !koRing && ctx.state === 'running') {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = 3700;
      const gain = ctx.createGain();
      gain.gain.value = 0;
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      koRing = { osc, gain };
    }
    if (koRing) {
      koRing.gain.gain.setTargetAtTime(level * 0.03, ctx.currentTime, 0.2);
      if (level <= 0.01) {
        const r = koRing;
        koRing = null;
        r.gain.gain.setTargetAtTime(0, ctx.currentTime, 0.3);
        window.setTimeout(() => r.osc.stop(), 2000);
      }
    }
  };
  const SPIT = new THREE.Color('#e9e5de');
  // Empty-handed: punches, kicks, a guard and dodges, all downloaded clips; people take the blows (reactions,
  // staggers, knockdowns into a ragdoll, get-ups), fight back, run, fight each other, and gather to watch.
  const brawl = new Brawl({
    player,
    people: () => people,
    fx: fightFx,
    impact: (stop, shake) => {
      timeFx.hitStop(stop);
      shakeAmp = Math.max(shakeT > 0 ? shakeAmp : 0, shake * 0.55);
      shakeLen = shakeT = 0.2;
      if (shake >= 0.35) punch = Math.max(punch, shake * 0.6);
    },
    slowmo,
    bark: (at, line) => barks.say(at, line),
    hint: (text) => ui.toast(text),
    hud: uiRoot,
    voices: fightVoices,
    knockout,
    // Blood off a hard blow (the guns' blood spray, CC0 sprites), and spit and sweat thrown off a face.
    blood: (at, dir, amount) => guns.effects.blood(at, dir, amount),
    spray: (at, dir) => {
      for (let i = 0; i < 7; i += 1) sparks.emit(at, sv.set(dir.x * 2.2 + (Math.random() - 0.5) * 1.6, 0.5 + Math.random() * 1.3, dir.z * 2.2 + (Math.random() - 0.5) * 1.6), SPIT, 0.22 + Math.random() * 0.2, 2);
    },
    // A punch or a kick into Kalki: a clang off the frame, a puff of dust off the panel, the buggy rocked, a dent.
    solid: (at, dir, power) => {
      if (kalkiStowed || !kart.vehicle.root.visible) return false;
      const b = kart.vehicle.phys.basis();
      const rx = at.x - kart.position.x;
      const rz = at.z - kart.position.z;
      const along = rx * b.fx + rz * b.fz;
      const side = rx * b.fz - rz * b.fx;
      const up = at.y - kart.position.y;
      if (Math.abs(along) > 1.55 || Math.abs(side) > 1.15 || up < -0.6 || up > 1.6) return false;
      audio.meleeHit('metal', power, at);
      fightFx.impact(at, dir, power * 0.6, 'block', false);
      for (let i = 0; i < 6 + power * 4; i += 1) sparks.emit(at, sv.set(-dir.x * 2 + (Math.random() - 0.5) * 3, 0.5 + Math.random() * 2, -dir.z * 2 + (Math.random() - 0.5) * 3), i % 2 ? DUST : EMBER, 0.2 + Math.random() * 0.25, 4);
      damageKalki(0.06 * power, at, sv2.copy(dir).multiplyScalar(0.35 * power).setY(0.12));
      return true;
    },
  });

  // ------------------------------------------------------------------ the weapon wheel (arsenal.ts)
  // Hold Tab (LB on a pad) on foot: the world slows, the mouse picks a slice, letting go takes it in hand.
  const wheel = new WeaponWheel(uiRoot, input.isTouch);
  /** Slices that can't be taken (none now; kept for missions that hand weapons out). */
  const lockedWeapons: WeaponId[] = [];

  // ------------------------------------------------------------------ the guns (guns.ts)
  // The Poly Haven pistol and rifle on the forest game's weapon system, with recorded shots. A round floors whoever it
  // hits (no blood: they go down, lie still a while and get up shaken); a drone hit drops out of the air; every shot
  // scatters the people nearby, who run, crouch with their heads covered, and come back once it has gone quiet.
  const guns = new CampusGuns(player, physics, ground, audio, camera, uiRoot);
  scene.add(guns.effects.group);
  const SHOT_OOF = ['Aaah!', 'Ahh—!', 'Aama!', 'Ugh!'];
  const SCARED = ['Gun!', 'Run!!', 'Bhaga!', 'Get down!', 'Aama!', 'Call security!'];
  const gunDrones: Drone[] = [];
  const shotDir = new THREE.Vector3();
  // Blood on the ground (blood.ts): a spatter behind whoever is hit, a pool under them once they are down.
  const blood = new Blood((x, z) => ground.standAt(x, z));
  blood.load();
  scene.add(blood.group);
  /** People shot and not yet lying still (a pool spreads under each when they land). */
  const bleeding = new Set<Person>();
  const onPersonShot = (p: Person, hit: ShotHit, def: WeaponDef) => {
    shotDir.set(hit.point.x - player.position.x, 0, hit.point.z - player.position.z).normalize();
    const heavy = def.damage > 60;
    guns.effects.blood(hit.point, shotDir, heavy ? 1.6 : 1);
    blood.spatter(hit.point, shotDir, heavy ? 1.2 : 0.85);
    bleeding.add(p);
    p.knockDown(shotDir.x, shotDir.z, 2.5 + def.damage / 25, 'shot', player.position.x, player.position.z, hit.point);
    barks.say(p.drawnPos, pickLine(SHOT_OOF));
    // The rifle's hit lands in a beat of slow motion.
    if (def.id === 'mosin') slowmo(0.35);
  };
  const onDroneShot = (d: { obj: THREE.Object3D }, hit: ShotHit) => {
    shotDir.copy(hit.point).sub(player.eyePosition).normalize();
    missions.strikeDrone(d as Drone, shotDir, 2);
    audio.meleeHit('drone', 2, hit.point);
    for (let i = 0; i < 26; i += 1) sparks.emit(hit.point, sv.set(shotDir.x * 3 + (Math.random() - 0.5) * 6, 1 + Math.random() * 4, shotDir.z * 3 + (Math.random() - 0.5) * 6), i % 3 ? CYAN : WHITE, 0.3 + Math.random() * 0.4, 8);
  };
  // ------------------------------------------------------------------ the stick grenade (grenades.ts, explosions.ts)
  const explosions = new Explosions(audio);
  scene.add(explosions.group);
  const blastDir = new THREE.Vector3();
  /** What a blast does: throws people near it, scatters the rest, drops drones, shoves Kalki and staggers the player. */
  const explode = (at: THREE.Vector3, groundY: number) => {
    explosions.blast(at, groundY, camera.position);
    for (const p of people) {
      if (!p.rig.root.visible) continue;
      const pd = p.drawnPos;
      const d = Math.hypot(pd.x - at.x, pd.z - at.z);
      if (d < 8 && !p.down) {
        blastDir.set(pd.x - at.x, 0, pd.z - at.z).normalize();
        p.knockDown(blastDir.x, blastDir.z, 3 + 11 * (1 - d / 8), 'blast', at.x, at.z);
        if (Math.random() < 0.5) barks.say(p.drawnPos, pickLine(SHOT_OOF));
      } else if (d < 50) {
        p.scare(at.x, at.z);
        if (Math.random() < 0.2) brawl.sayFor(p, 'flee');
      }
    }
    for (const d of missions.meleeDrones(gunDrones)) {
      if (d.obj.position.distanceTo(at) < 9) missions.strikeDrone(d, blastDir.subVectors(d.obj.position, at).setY(0.4).normalize(), 2);
    }
    const kb = kart.vehicle.phys.body;
    const kd = kart.position.distanceTo(at);
    if (kd < 9) {
      blastDir.subVectors(kart.position, at).setY(0.6).normalize();
      const j = kb.mass() * 9 * (1 - kd / 9);
      kb.applyImpulseAtPoint({ x: blastDir.x * j, y: blastDir.y * j, z: blastDir.z * j }, { x: kart.position.x, y: kart.position.y - 0.2, z: kart.position.z }, true);
      // Blackened and battered: a close one sets the engine on fire.
      damageKalki(3.2 * (1 - kd / 9), kart.position);
      scorchKalki(0.7 * (1 - kd / 9));
    }
    const pd = player.position.distanceTo(at);
    if (mode === 'foot' && pd < 7) {
      player.flinch = 1;
      blastDir.subVectors(player.position, at).setY(0).normalize();
      if (pd < 6) {
        // Close enough to be thrown: knocked out a while (longer the closer), hurt after (brawl.ts).
        const sev = 1 - pd / 6;
        brawl.knockOutPlayer('blast', blastDir.clone(), 3 + 9 * sev, 2.5 + 5 * sev);
      } else player.push(blastDir.x * 7 * (1 - pd / 7), blastDir.z * 7 * (1 - pd / 7));
    }
    // Felt as much as heard: the shake by distance, a beat of slow motion close by.
    const near = Math.max(0, 1 - camera.position.distanceTo(at) / 45);
    shakeAmp = Math.max(shakeT > 0 ? shakeAmp : 0, 0.25 + near * 1.1);
    shakeLen = shakeT = 0.5 + near * 0.4;
    punch = Math.max(punch, near * 0.8);
    if (near > 0.55) slowmo(0.45);
    // Dirt and stones thrown up, embers.
    for (let i = 0; i < 70; i += 1) {
      const a = Math.random() * Math.PI * 2;
      const sp = 3 + Math.random() * 9;
      sparks.emit(at, sv.set(Math.cos(a) * sp, 3 + Math.random() * 9, Math.sin(a) * sp), i % 4 ? DUST : EMBER, 0.6 + Math.random() * 0.9, i % 4 ? 9 : 4);
    }
  };
  const grenades = new Grenades({ player, physics, heightAt: (x, z) => ground.standAt(x, z), camera, audio, explode }, uiRoot);
  scene.add(grenades.root);
  // ------------------------------------------------------------------ shooting vehicles
  // Kalki's four tyres and Sumit's bike's two are targets: a tyre bursts (the pop, the air going, a spray of
  // rubber) and Kalki's goes flat (vehiclePhysics: lower, less grip, dragging) until the garage or a fresh summon.
  // Rounds into Kalki's body leave holes that ride with it; the bike's frame sparks.
  const RUBBER = new THREE.Color('#1c1b1a');
  const tyreBurst = (at: THREE.Vector3, first: boolean) => {
    if (first) {
      audio.playSample('tyrePop', at, { gain: 1, ref: 4, rolloff: 1, room: 0.15 });
      audio.playSample('tyreHiss', at, { gain: 0.6, ref: 2, rolloff: 1.3, delay: 0.12 });
    }
    for (let i = 0; i < (first ? 26 : 8); i += 1) sparks.emit(at, sv.set((Math.random() - 0.5) * 4, 0.5 + Math.random() * 2.5, (Math.random() - 0.5) * 4), i % 4 ? RUBBER : DUST, 0.4 + Math.random() * 0.4, 9);
  };
  for (let i = 0; i < 4; i += 1) {
    guns.addTarget(sphereTarget(`kalki-tyre-${i}`, (out) => kart.vehicle.parts.wheels[i].getWorldPosition(out), 0.4, 'cloth', () => !kalkiStowed && kart.vehicle.root.visible, (hit) => {
      tyreBurst(hit.point, kart.vehicle.phys.deflate(i));
    }));
  }
  const bikeTyres = new Set<number>();
  for (let i = 0; i < 2; i += 1) {
    guns.addTarget(sphereTarget(`bike-tyre-${i}`, (out) => (bike.wheels[i] ? bike.wheels[i].getWorldPosition(out) : out.copy(bike.obj.position)), 0.36, 'cloth', () => bike.obj.visible && !!bike.wheels[i], (hit) => {
      const first = !bikeTyres.has(i);
      bikeTyres.add(i);
      tyreBurst(hit.point, first);
    }));
  }
  guns.addTarget(sphereTarget('bike-body', (out) => out.copy(bike.obj.position).setY(bike.obj.position.y + 0.65), 0.42, 'metal', () => bike.obj.visible, () => undefined));
  // Holes in Kalki's bodywork: dark, slightly torn discs parented to it.
  const holeTex = (() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const g = c.getContext('2d')!;
    const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
    r.addColorStop(0, 'rgba(6,6,6,1)');
    r.addColorStop(0.35, 'rgba(18,16,14,0.95)');
    r.addColorStop(0.5, 'rgba(120,118,112,0.7)');
    r.addColorStop(1, 'rgba(60,58,54,0)');
    g.fillStyle = r;
    g.fillRect(0, 0, 64, 64);
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace;
    return t;
  })();
  const holeMat = new THREE.MeshBasicMaterial({ map: holeTex, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
  const holes: THREE.Mesh[] = [];
  let nextHole = 0;
  const holeN = new THREE.Vector3();
  const holeQ = new THREE.Quaternion();
  guns.weapons.onWorldHit = (hit) => {
    if (hit.collider?.parent() !== kart.vehicle.phys.body) return;
    // Each round into the bodywork adds up: smoke, then the engine catches.
    damageKalki(0.09, hit.point);
    let h = holes[nextHole];
    if (!h) {
      h = new THREE.Mesh(new THREE.PlaneGeometry(0.06, 0.06), holeMat);
      h.renderOrder = 3;
      holes.push(h);
    }
    nextHole = (nextHole + 1) % 24;
    const root = kart.vehicle.root;
    root.add(h);
    root.updateMatrixWorld(true);
    h.position.copy(root.worldToLocal(hit.point.clone().addScaledVector(hit.normal, 0.006)));
    holeN.copy(hit.normal).applyQuaternion(holeQ.copy(root.quaternion).invert());
    h.quaternion.setFromUnitVectors(sv.set(0, 0, 1), holeN);
    h.rotateZ(Math.random() * Math.PI);
    h.scale.setScalar(0.8 + Math.random() * 0.5);
  };

  // Taking cover and sneaking (cover.ts): X near anything solid.
  const cover = new Cover(player, physics, uiRoot);

  guns.weapons.onShot = () => {
    for (const p of people) {
      if (!p.rig.root.visible || p.busy) continue;
      const d2 = p.pos.distanceToSquared(player.position);
      if (d2 > 45 * 45 || Math.random() > 0.9) continue;
      p.scare(player.position.x, player.position.z);
      if (d2 < 20 * 20 && Math.random() < 0.25) barks.say(p.drawnPos, pickLine(SCARED));
    }
  };
  wheel.setOwned(WEAPONS.filter((w) => !lockedWeapons.includes(w.id)).map((w) => w.id));
  wheel.onTick = () => sfx('hover');
  let weaponId: WeaponId = 'tscale';
  try {
    const saved = localStorage.getItem('cq-weapon') as WeaponId | null;
    if (saved && WEAPONS.some((w) => w.id === saved) && !lockedWeapons.includes(saved)) weaponId = saved;
  } catch {
    /* private mode: start with the T-scale */
  }
  /** Takes a weapon in hand (`draw`: straight out, as when picked on the wheel). */
  const equip = async (id: WeaponId, draw: boolean): Promise<void> => {
    if (lockedWeapons.includes(id)) return;
    const w = weaponById(id);
    weaponId = id;
    try {
      localStorage.setItem('cq-weapon', id);
    } catch {
      /* not remembered: fine */
    }
    if (w.kind === 'gun') {
      tscale.setWeapon(null, null);
      grenades.equip(false);
      const gun = WHEEL_GUN[id as keyof typeof WHEEL_GUN];
      try {
        await guns.prepare(gun);
      } catch (e) {
        console.warn('gun model', e);
        return;
      }
      if (weaponId !== id) return;
      guns.equip(gun);
      return;
    }
    guns.equip(null);
    if (w.kind === 'throw') {
      tscale.setWeapon(null, null);
      const model = await weaponModel('grenade').catch(() => null);
      if (weaponId !== id || !model) return;
      grenades.setModel(model);
      void explosions.load();
      grenades.equip(true);
      return;
    }
    grenades.equip(false);
    if (w.kind === 'melee') {
      const model = id === 'tscale' ? null : await weaponModel(id).catch(() => null);
      if (weaponId !== id) return;
      tscale.setWeapon(w.melee!, model, draw && mode === 'foot');
    } else tscale.setWeapon(null, null);
  };
  wheel.onTap = (id) => {
    wheel.close();
    sfx('select');
    void equip(id, true);
  };
  // The hub's rounds: the gun's own magazine and reserve (full, as it would come, before it is first taken), grenades carried.
  wheel.info = (id) => {
    const w = weaponById(id);
    if (w.kind === 'throw') return { mag: grenades.count, magSize: grenades.max, reserve: null };
    if (w.kind !== 'gun') return null;
    const g = WHEEL_GUN[id as keyof typeof WHEEL_GUN];
    const def = CAMPUS_GUNS[g];
    const o = guns.weapons.owned.get(g);
    return { mag: o ? o.mag : def.magSize, magSize: def.magSize, reserve: o ? guns.weapons.reserve[def.ammo] : def.startReserve };
  };
  /** Closed with Escape or right-click: shut until the wheel key is let go. */
  let wheelShut = false;
  /** The mouse wheel's step through the weapons that can be taken. */
  const stepWeapon = (d: number) => {
    const list = WEAPONS.filter((w) => !lockedWeapons.includes(w.id));
    const i = list.findIndex((w) => w.id === weaponId);
    const id = list[(i + d + list.length) % list.length].id;
    void equip(id, true);
    // Shown on the wheel for a moment, so the scroll can be seen.
    wheel.peek(id);
    sfx('hover');
  };
  if (weaponId !== 'tscale') void equip(weaponId, false);

  // Kalki stunts.
  let lastDrift = 0;
  kart.onDriftStart = () => audio.play('driftCharge');
  kart.onTurbo = (level) => {
    audio.play('boost');
    missions.noteTurbo();
    profile.stats.turbos += 1;
    track('turbo');
    const coins = missions.stunt(level * 5);
    ui.trick(['', 'MINI-TURBO', 'SUPER TURBO', 'ULTRA TURBO'][level], `+${coins}◈`);
    kart.vehicle.shake = Math.max(kart.vehicle.shake, 0.25);
  };
  kart.onLand = (air) => {
    audio.play('air');
    if (air > 0.35) {
      profile.stats.jumps += 1;
      track('jump');
    }
    const coins = missions.stunt(Math.round(air * 12));
    ui.trick(`AIR ${air.toFixed(1)} s`, `+${coins}◈`);
    kart.vehicle.shake = Math.max(kart.vehicle.shake, Math.min(0.8, air * 0.6));
    if (air > 1) slowmo(0.4);
  };
  people.push(...missions.people);
  // Story 3: the Tech Fest Sprint (a second time-trial course: its record in `best` by id, its own ghost) and the fest passes.
  const sprintId = FEST?.sprint.id ?? '';
  const extras = new Extras({
    scene, ground, ui, profile, sound: (n) => audio.play(n), onCoins: () => missions.refreshHud(), kart: kart.root, track, reward, onShard: () => void riddles?.offer(),
    courses: FEST ? [{
      id: FEST.sprint.id, name: FEST.text.sprint.title, route: FEST.sprint.route, medals: FEST.sprint.medals, ghostKey: FEST.sprint.ghostKey, unlock: FEST.sprint.unlock,
      best: (p) => p.best[sprintId] ?? null,
      setBest: (p, t) => {
        p.best[sprintId] = Math.round(t * 10) / 10;
      },
    }] : undefined,
    passes: FEST ? {
      spots: FEST.passes.map((w) => missions.resolve(w, 'fest pass', true)),
      coins: FEST.passCoins, bonus: FEST.allPassesBonus, found: FEST.text.passes.found, all: FEST.text.passes.all,
    } : undefined,
  });
  // Story 2: the old story's riddles as bonus riddles, one opened by each shard.
  const riddles = STORY_VERSION === 2
    ? new ShardRiddles({
        scene, profile, riddles: SHARD_RIDDLES, text: V2_TEXT.shardRiddle,
        resolve: (w, label) => missions.resolve(w, label, true),
        heightAt: (x, z) => ground.heightAt(x, z),
        dialog: (who, role, lines) => ui.dialog(who, role, lines, 'mitra'),
        toast: (s, k) => ui.toast(s, k),
        sound: (n) => audio.play(n),
        reward: (at, coins) => reward(at, 'big', coins),
      })
    : null;

  // ------------------------------------------------------------------ cutscenes
  /** Scripted events a cutscene shot can fire by name (story/v2/cutscenes.ts lists them). */
  const cutEvents: Record<string, (e: CutEvent, at: THREE.Vector3 | null) => void> = {
    power: (e) => {
      const v = e.value ?? 0;
      powerRate = e.over ? Math.abs(v - powerShown) / e.over : Infinity;
      powerTo = v;
    },
    glow: (e) => (glowMin = e.value ?? 0),
    screens: (e) => {
      screensForced = (e.arg as 'intruder' | 'reopened' | 'hero' | 'off') ?? null;
      updateScreens();
    },
    lightning: () => lightning.strike(),
    mud: (_e, at) => {
      if (at) mud.start(at, -0.53, 0.85);
    },
    radioStatic: (e) => {
      const url = portraits.get(e.arg ?? 'asha');
      staticEl.innerHTML = url ? `<img src="${url}" alt="">` : '';
      staticEl.classList.remove('on');
      void staticEl.offsetWidth;
      staticEl.classList.add('on');
      window.setTimeout(() => staticEl.classList.remove('on'), (e.over ?? 3) * 1000);
    },
    silence: (e) => storyMusic?.silence(e.over ?? 3),
    dronesBlue: () => droneEyes.turnBlue(),
    bike: (e) => {
      if (e.arg === 'skid') {
        bike.skid(1);
        audio.play('skid', bike.obj.position);
      } else if (e.arg === 'hide') bike.hide();
    },
    sky: (e) => {
      const s = SKIES[e.arg as Sky];
      if (s) setSky(s, !e.over, e.over || 2.5);
    },
    clock: (e) => {
      const [a, b] = (e.arg ?? '').split('|');
      clockFrom = parseClock(a);
      clockTo = parseClock(b);
      if (clockTo < clockFrom) clockTo += 24 * 60;
      clockT = 0;
      clockOver = e.over ?? 4;
      clockShown = -1;
      clockEl.classList.add('on');
    },
    rain: (e) => {
      if (rainCut < 0) rainCut = rain.level;
      rainCutTo = e.value ?? 0;
      rainCutRate = e.over ? Math.max(0.01, Math.abs(rainCutTo - rainCut) / e.over) : Infinity;
    },
    crowd: (e) => {
      // Already in (story 3's fest morning brings them in before its cutscenes): a cutscene's crowd is their cheer.
      if (crowdSpawned) {
        if (e.arg !== 'quiet') audio.play('crowd');
        return;
      }
      crowdSpawned = true;
      // They gather on the gate road just outside the gate (by the guard room), then walk in.
      const g = GATE_SITE;
      const inward = [...GATE_ROAD].reverse().filter(([x, z]) => (x - g.x) * g.ix + (z - g.z) * g.iz > 0.5);
      const came = crowd(scene, ground, physics, [g.x, g.z], inward, e.value ?? 16);
      festCrowd.push(...came);
      people.push(...came);
      audio.play('crowd');
    },
    credits: (e) => {
      creditsEl.replaceChildren(...V2_TEXT.ending.credits.map((line, i) => {
        const p = document.createElement(i === 0 ? 'h3' : 'p');
        p.textContent = line;
        return p;
      }));
      creditsEl.style.setProperty('--roll', `${e.over ?? 8}s`);
      creditsEl.classList.remove('on');
      void creditsEl.offsetWidth;
      creditsEl.classList.add('on');
    },
    drones: (e, at) => droneEyes.show(e.value ?? 0, at),
    // Story 3: Rakshak-1 parked on its stand at `place` (value: heading, radians), or 'hide'.
    rover: (e, at) => {
      if (!rover) return;
      if (e.arg === 'hide') rover.hide();
      else if (at) rover.park(at.x, ground.heightAt(at.x, at.z), at.z, e.value ?? 0);
    },
    tarp: (e) => (e.arg === 'on' ? tarp.cover(kart.position, kart.heading) : tarp.pull()),
    headlights: (e) => kart.vehicle.setLights(!!e.value),
    gate: (e) => {
      // Story 2's climax (C9): MITRA's motif plays in full as the gate shuts on Sumit.
      if ((e.value ?? 0) < 0.5 && cutscenes.currentId === 'C9') storyMusic?.motif();
      gateTo = e.value ?? 0;
      gateRate = e.over ? Math.abs(gateTo - gateOpen) / e.over : Infinity;
    },
    shake: (e) => {
      shakeAmp = e.value ?? 0.5;
      shakeLen = shakeT = e.over ?? 0.6;
    },
  };
  // ------------------------------------------------------------------ the seven days (story 3)
  /** The campus dressed for a day: props up to that day, the banner from its day, the fest crowd on day 7. */
  const dressing = CAMPAIGN ? new FestDressing(CAMPAIGN.dressing, (w) => missions.resolve(w, 'dressing'), (x, z) => ground.heightAt(x, z)) : null;
  if (dressing) scene.add(dressing.group);
  /** The day the world shows: the mission's own day (a replay shows its day), else the campaign's. */
  const stageNow = (): number => {
    const d = missions.def;
    const md = d ? dayOf(d.id) : null;
    return md ?? profile.campaign?.day ?? 1;
  };
  /** Story 3: students busier day by day (festLife.ts); each one joins the campus people as it is made. */
  const festLife = FEST
    ? new FestLife(scene, ground, physics, FEST.life, FEST.setupSounds, FEST.crowd, (w) => missions.resolve(w, 'fest life'), (p) => people.push(p))
    : null;
  /** The day a mission (or free roam, null) shows: its own day, else the campaign's (a side activity: the campaign's). */
  const dayFor = (d: MissionDef | null): number => (d ? dayOf(d.id) : null) ?? profile.campaign?.day ?? 1;
  /** Story 3: what the leads do while a mission does not need them, and Mama's patrol (side.ts BEATS). */
  const beatsFor = (d: MissionDef | null): { npc: string; at: Where; to?: Where }[] => {
    if (!FEST) return [];
    const day = dayFor(d);
    const out: { npc: string; at: Where; to?: Where }[] = FEST.beats.filter((b) => day >= b.from && day <= (b.until ?? 7)).map((b) => ({ npc: b.npc, ...b.beat }));
    // A replay shows its own day; Mama's patrol follows the campaign only when the day is the campaign's.
    const patrol = d && dayOf(d.id) !== null && dayOf(d.id) !== profile.campaign?.day ? null : FEST.patrolBeats[profile.campaign?.patrol ?? 'routine'];
    if (patrol) out.push({ npc: 'bahadur', ...patrol });
    return out;
  };
  const setStage = (day: number) => {
    if (!CAMPAIGN || !dressing) return;
    dressing.setDay(day);
    dressing.update(camera.position);
    festLife?.setDay(day);
    if (banner) banner.visible = day >= CAMPAIGN.bannerDay;
    for (const p of festCrowd) p.hidden = day < 7;
    // Fest morning: visitors in through the gate (mission 31 brings them in its own opening shot).
    if (day >= 7 && missions.def?.id !== CAMPAIGN.plan[6][0]) cutEvents.crowd({ at: 0, do: 'crowd', value: 16, arg: 'quiet' }, null);
  };
  /** Before a mission of a new day (never for a replay): each day's transition, then the campaign is on that day. */
  const playDayTransitions = async (index: number, replay: boolean) => {
    if (!CAMPAIGN || replay) return;
    for (const day of transitionsDue(profile, index)) {
      setStage(day);
      await cutscenes.play(`DAY${day}`, camera);
      enterDay(profile, day);
      saveProfile(profile);
    }
  };
  setStage(stageNow());

  const cutscenes = new Cutscenes(CUTSCENES, {
    where: (w, out) => {
      const s = missions.resolve(w, 'cutscene');
      out.set(s.x, ground.heightAt(s.x, s.z), s.z);
      return s.facing;
    },
    // Each resolver is made once per shot; calling it writes into `out` and allocates nothing.
    entity: (ref) => {
      if (ref === 'player') return (out) => (out.copy(player.renderPos), player.facing + Math.PI);
      if (ref === 'kart') return (out) => (out.copy(kart.position), kart.heading);
      if (ref === 'gate') return (out) => (out.set(world.gate.x, world.gate.y, world.gate.z), world.gate.heading);
      if (ref === 'bike') return (out) => (out.copy(bike.obj.position), bike.obj.rotation.y);
      if (ref === 'rover' && rover) return (out) => (out.copy(rover.obj.position), rover.obj.rotation.y);
      if (ref.startsWith('npc:')) {
        const n = missions.npcSpot(ref.slice(4));
        return n ? (out) => (out.copy(n.pos), n.facing()) : null;
      }
      return null;
    },
    sound: (n) => audio.play(n),
    event: (e, at) => {
      const run = cutEvents[e.do];
      if (run) run(e, at);
      else console.warn(`Campus Quest: unknown cutscene event "${e.do}"`);
    },
    subtitle: (who, text) => subs.show(who, text),
    card: (c) => cinema.setCard(c ?? null),
    letterbox: (on) => cinema.setBars(on),
    begin: () => touch?.setVisible(false),
    end: () => {
      touch?.setVisible(state === 'play');
      // Back to what the story says the lights should be. The power mission holds the lights once a cutscene brings
      // them back; story 3's also holds the dark after its blackout, for the rest of it, in a replay too.
      if (POWER_HOLD_MISSION && missions.def?.id === POWER_HOLD_MISSION) {
        if (powerTo > 0.5) powerHold = 1;
        else if (STORY_VERSION === 3) powerHold = 0;
      }
      powerTo = powerFor();
      powerRate = 0.05;
      glowMin = 0;
      clockT = -1;
      clockEl.classList.remove('on');
      creditsEl.classList.remove('on');
      rainCut = -1;
      if (state === 'play' && !ui.modal) lockOrPrompt();
    },
    baseFov: () => settings.fov,
  }, uiRoot);

  // ------------------------------------------------------------------ story scenes
  // Conversations in real rooms with the people in them acting (scenes.ts; story 2's SCENES). The practical light for a
  // dark room (a lamp, a torch) is the explosions' point light, lent out: always in the scene, so lighting it compiles
  // no shaders, and one light on the campus instead of two.
  const sceneUi = new SceneUi(uiRoot);
  /** ?voicetest=new | old: the voice test's conversation (story 2), to listen to the voices side by side. */
  const VOICE_TEST = STORY_VERSION === 2 ? (/^(new|old)$/.exec(new URLSearchParams(location.search).get('voicetest') ?? '')?.[0] ?? null) : null;
  let voiceTestDone = false;
  const passedEl = document.createElement('div');
  passedEl.className = 'cq-passed';
  uiRoot.append(passedEl);
  let sceneLook: THREE.Vector3 | null = null;
  const scenePosts = new Set<number>();
  const sceneSight = groups(0xffff, GROUP.STATIC);
  const sceneDir = new THREE.Vector3();
  const LIGHTS = { lamp: [0xffd9a0, 11], torch: [0xfff1dc, 9], screen: [0x9fdcff, 5], warm: [0xffb46e, 9] } as const;
  /** An outdoor scene's marks: its place, and its spots round it (metres to its right and ahead, facing in degrees). */
  const outdoorMarks = (def: SceneDef): Map<string, StageMark> | null => {
    if (!def.at) return null;
    const s = missions.resolve(def.at, 'scene');
    const f = s.facing;
    const out = new Map<string, StageMark>();
    const put = (name: string, r: number, a: number, deg: number, h = 0) => {
      const x = s.x - Math.cos(f) * r + Math.sin(f) * a;
      const z = s.z + Math.sin(f) * r + Math.cos(f) * a;
      out.set(name, { x, y: ground.heightAt(x, z) + h, z, facing: f + (deg * Math.PI) / 180 });
    };
    put('centre', 0, 0, 0);
    for (const [name, [r, a, deg, h]] of Object.entries(def.spots ?? {})) put(name, r, a, deg, h ?? 0);
    return out;
  };
  /** Who goes back to their post after a scene. */
  const sceneHome = (def: SceneDef) => [...(def.after === 'home' ? def.cast.map((c) => c.id) : []), ...(def.leave ?? [])];
  const scenes = new ScenePlayer({ ...SCENES, ...TEST_SCENES }, {
    marks: (def) => (def.room ? world.interiors.marks(def.room.building, def.room.room, def.room.floor ?? 0, def.room.near) : outdoorMarks(def)),
    ensureRoom: (def) => {
      if (def.room) world.interiors.ensureBuilding(def.room.building, def.room.room, def.room.floor ?? 0, def.room.near);
    },
    inside: (def, p) => def.room
      ? world.interiors.inRoom(def.room.building, def.room.room, p.x, p.y - 1.2, p.z, def.room.floor ?? 0, 0.22, def.room.near)
      : p.y > ground.heightAt(p.x, p.z) + 0.6 && !DATA.buildings.some((b) => pointInPoly(p.x, p.z, b.pts)),
    clear: (a, b) => {
      sceneDir.copy(b).sub(a);
      const len = sceneDir.length();
      if (len < 0.05) return true;
      missions.postHandles(scenePosts);
      return !physics.world.castRay(new physics.R.Ray(a, sceneDir.divideScalar(len)), len, true, undefined, sceneSight, undefined, undefined, (c) => !scenePosts.has(c.handle));
    },
    person: (id) => missions.actor(id),
    place: (id, m, sit) => missions.stageNpc(id, m.x, m.z, m.facing, sit ? m : null),
    walk: (id, m, sit, speed) => missions.walkNpc(id, m.x, m.z, speed).then(() => missions.stageNpc(id, m.x, m.z, m.facing, sit ? m : null)),
    player: {
      pos: () => (mode === 'kart' ? kart.position : player.renderPos),
      place: (m) => {
        if (mode === 'kart') exitKart();
        // The player faces (-sin, -cos) of their yaw: half a turn from a mark's facing.
        player.teleport(m.x, m.y + 0.05, m.z, m.facing + Math.PI);
      },
      look: (at) => (sceneLook = at),
    },
    say: (who, kind, text, overlap) => {
      // Story 2: the music cuts out on Sumit's "You were supposed to be simple." (BUILD_PLAN.md, SOUND DIRECTION).
      if (storyMusic && text === V2_TEXT.m9.sumitEnd[0]) storyMusic.cut(9);
      // Cutting in: the line before plays on under this one.
      if (overlap) voices.hush();
      else hushVoices();
      return clips?.say(who, kind, text, { overlap }) ?? null;
    },
    prepare: (lines) => {
      if (!clips) return;
      for (const l of lines) clips.prepare(l.who, [l.text]);
    },
    level: () => clips?.level() ?? 0,
    speak: (who, kind, text) => void voices.speak(who, VOICES[who]?.name ?? NPCS.find((n) => n.id === who)?.name ?? who, kind, text),
    hush: hushVoices,
    fill: (t) => ui.dialogue.fill(t),
    subtitle: (who, text) => subs.show(who, text),
    caption: (t) => sceneUi.caption(t),
    letterbox: (on) => cinema.setBars(on),
    begin: () => touch?.setVisible(false),
    end: () => {
      touch?.setVisible(state === 'play');
      const def = scenes.lastDef;
      if (def) for (const id of sceneHome(def)) missions.homeNpc(id);
      // The gameplay camera behind the player again (the scene's last view blends into it).
      player.tpc.reset();
      if (state === 'play' && !ui.modal) lockOrPrompt();
    },
    event: (name, value, arg, over) => {
      const run = cutEvents[name];
      if (run) run({ at: 0, do: name, value, arg, over }, null);
      else console.warn(`Campus Quest: unknown scene event "${name}"`);
    },
    sound: (n) => audio.play(n),
    clue: (id) => clueBook?.find(id, 'gold'),
    lookCloser: (p, onFound) => {
      lookAt = { pos: p.pos, found: onFound };
      lookEl.classList.add('on');
      return () => {
        lookAt = null;
        lookEl.classList.remove('on');
      };
    },
    read: (title, lines) => {
      audio.play('paper');
      return ui.dialog(title, 'document', lines);
    },
    board: () => openBoardView(),
    inspect: (prompt, options) => sceneUi.inspect(prompt, options, V2_TEXT.sc.menuDone),
    light: (kind, at) => {
      const l = explosions.light;
      const [color, power] = LIGHTS[kind];
      const keep = { color: l.color.getHex(), distance: l.distance };
      explosions.held = true;
      l.color.setHex(color);
      l.distance = 9;
      l.position.copy(at);
      l.intensity = power;
      return () => {
        l.intensity = 0;
        l.color.setHex(keep.color);
        l.distance = keep.distance;
        explosions.held = false;
      };
    },
    introduce: (id) => introduce(id, null, true),
    baseFov: () => settings.fov,
  }, uiRoot);
  // The story rooms' doors open for the player and for whoever a scene is moving.
  const doorOpeners: { x: number; z: number }[] = [];
  world.interiors.openers = () => {
    doorOpeners.length = 0;
    doorOpeners.push(player.renderPos);
    for (const p of missions.people) if (!p.hidden && p.vel.lengthSq() > 0.01) doorOpeners.push(p.pos);
    return doorOpeners;
  };
  world.interiors.onDoor = (open, x, y, z) => audio.play(open ? 'doorOpen' : 'doorClose', new THREE.Vector3(x, y, z));

  /** A mission's title card after its briefing: the mission, its time and its line, over a slow push on the player. */
  const missionTitle = async (d: MissionDef, index: number): Promise<void> => {
    const head = new THREE.Vector3(player.renderPos.x, player.renderPos.y + 1.5, player.renderPos.z);
    const from = camera.position.clone();
    const to = from.clone().lerp(head, 0.12);
    audio.play('sting');
    document.body.classList.add('cq-cinematic');
    const label = V2_TEXT.sc.titleKicker.replace('{n}', String(index + 1));
    await cinema.play([{ from, to, look: head, lookTo: head, dur: 3.4, fov: settings.fov - 3 }], { kicker: escHtml(d.clock ? `${label} · ${d.clock}` : label), title: escHtml(d.title), sub: escHtml(d.brief) }, settings.fov);
    document.body.classList.remove('cq-cinematic');
  };

  const totalStars = () => `${starsTotal(profile)} / ${MISSIONS.length * 3}`;

  const afterMission = async (r: MissionResult) => {
    if (DEMO_MODE) {
      await demoFinish(r.seconds);
      return;
    }
    const lv = levelOf(profile.xp);
    // The last mission, with the ending to follow (not in a story still being built: story 3 so far).
    const unfinished = UNFINISHED[STORY_VERSION];
    const last = r.index === MISSIONS.length - 1 && !r.replay && !unfinished;
    const nextIndex = profile.story < MISSIONS.length ? profile.story : -1;
    // Victory: slow orbit around the player, fireworks for three stars.
    const f0 = focus();
    cinema.orbit(new THREE.Vector3(f0.x, f0.y + 1.2, f0.z), camera, mode === 'kart' ? 5.5 : 4.2, 1.6);
    if (r.stars >= 3 || last) startFireworks(new THREE.Vector3(f0.x, f0.y + 24, f0.z), last ? 30 : 6);
    // An optional side activity: its results, then back to the mission it interrupted (or free roam). The story,
    // the campaign and the clues are as they were.
    if (isSideIndex(r.index) && FEST) {
      const t = FEST.text.menu;
      announceBadges();
      saveProfile(profile);
      const host = profile.current ? profile.current.mission : profile.story < MISSIONS.length ? profile.story : -1;
      const choice = await ui.missionComplete({
        title: r.mission.title, number: 0, kicker: t.done, stars: r.stars, prevStars: r.prevStars, seconds: r.seconds, par: r.mission.par,
        heartsLeft: r.heartsLeft, coins: r.coins, xp: r.xp,
        level: { before: r.levelBefore, after: r.levelAfter, frac: lv.into / lv.need, title: titleFor(lv.level) },
        card: r.mission.reward.card, newUnlock: false, bestTime: r.bestTime,
        nextLabel: host >= 0 ? t.resume.replace('{n}', String(host + 1)) : t.resumeRoam,
        garage: missions.kartAllowed(), bonus: r.bonus, teaser: null, autoNext: 0,
      });
      missions.refreshHud();
      cinema.release();
      if (choice === 'garage') await new Promise<void>((res) => openGarage(res));
      await continueStory();
      return;
    }
    // Story 3: the campaign record takes the finished mission (a replay changes nothing).
    if (CAMPAIGN) syncCampaign(profile);
    // Power back to another part of campus: the windows come on during the victory orbit.
    const powerBefore = powerTo;
    powerTo = powerFor();
    if (powerTo > powerBefore + 1e-3) window.setTimeout(() => audio.play('power'), 500);
    announceBadges();
    saveProfile(profile);
    const next = nextIndex >= 0 && !last ? MISSIONS[nextIndex] : null;
    // Story 2: "Mission passed" over the victory orbit before the results (the outro scene has already played).
    if (STORY_VERSION === 2 && !r.replay) {
      passedEl.innerHTML = `<b>${escHtml(V2_TEXT.sc.passed)}</b><span>${escHtml(r.mission.title)} · ${'★'.repeat(r.stars)}${'☆'.repeat(Math.max(0, 3 - r.stars))}</span>`;
      passedEl.classList.remove('on');
      void passedEl.offsetWidth;
      passedEl.classList.add('on');
      audio.play('chord');
      await new Promise((res) => window.setTimeout(res, 2600));
    }
    const choice = await ui.missionComplete({
      title: r.mission.title, number: r.index + 1, stars: r.stars, prevStars: r.prevStars, seconds: r.seconds, par: r.mission.par,
      heartsLeft: r.heartsLeft, coins: r.coins, xp: r.xp,
      level: { before: r.levelBefore, after: r.levelAfter, frac: lv.into / lv.need, title: titleFor(lv.level) },
      card: `${powerTo > powerBefore + 1e-3 ? `⚡ Campus power ${Math.round(powerTo * 100)}% · ` : ''}${r.perfect ? `PERFECT RUN +100◈ · ${r.mission.reward.card}` : r.mission.reward.card}`,
      newUnlock: r.newUnlock, bestTime: r.bestTime,
      nextLabel: last ? 'Finish the story' : nextIndex >= 0 ? `Next: ${MISSIONS[nextIndex].title}` : 'Keep exploring',
      garage: missions.kartAllowed(),
      bonus: r.bonus,
      teaser: next ? `Mission ${nextIndex + 1} · ${next.clock} — ${next.title}: ${next.brief}` : unfinished && r.index === MISSIONS.length - 1 ? unfinished : null,
      autoNext: next ? 10 : 0,
    });
    missions.refreshHud();
    if (!last) cinema.release();
    if (choice === 'garage') await new Promise<void>((res) => openGarage(res));
    // Story 2: the mini-game after this mission (first completion only; decision 17).
    const inter = STORY_VERSION === 2 && !r.replay && !last ? INTERLUDES.find((x) => x.after === r.mission.id) : undefined;
    if (inter) await playInterlude(inter, false);
    if (last) {
      // Story 2: the share card, then back to the ending screen.
      const share = () => void openShareCard(ui, {
        text: V2_TEXT.share, name: profile.name, roll: profile.roll, minutes: profile.minutes,
        stars: starsTotal(profile), maxStars: MISSIONS.length * 3, choice: profile.choices.mitraMemory,
        face: portraits.canvas('player'), sound: (n) => audio.play(n),
      }).then(showEnding);
      const showEnding = () => ui.ending(
        { coins: profile.coins, stars: totalStars(), level: lv.level, title: titleFor(lv.level), seconds: profile.stats.seconds, accuracy: profile.stats.correct },
        () => {
          cinema.release();
          missions.stop();
          ui.close();
          play();
        },
        () => {
          cinema.release();
          openMissions(() => toTitle());
        },
        () => {
          cinema.release();
          toTitle();
        },
        STORY_VERSION === 2
          ? { minutes: String(profile.minutes), minutesLabel: V2_TEXT.share.minutesLabel, shareLabel: V2_TEXT.share.button, onShare: share }
          : undefined,
        ENDING_SCREEN ? { ...ENDING_SCREEN, thirdValue: `${Object.values(profile.clues).filter(Boolean).length} / ${CLUES.length}` } : undefined,
      );
      showEnding();
      return;
    }
    if (nextIndex >= 0 && nextIndex === SUNRISE) startLongWait();
    else if (nextIndex >= 0) {
      await playDayTransitions(nextIndex, false);
      await missions.begin(nextIndex);
    }
    else missions.stop();
  };

  // ------------------------------------------------------------------ the long wait (story 2)
  /** Mission 10 in story 2: after mission 9 the player roams until they walk to the Exam Section. */
  const SUNRISE = STORY_VERSION === 2 ? MISSIONS.findIndex((m) => m.id === 'v2-sunrise') : -1;
  const exam = { x: 0, z: 0 };
  let longWait = false;
  let gossiping = false;
  const startLongWait = () => {
    const t = V2_TEXT.longWait;
    const s = missions.resolve({ point: 'Exam Section' }, t.label);
    exam.x = s.x;
    exam.z = s.z;
    longWait = true;
    missions.stop();
    missions.roamGoal = { obj: t.obj, sub: t.sub, target: { x: s.x, z: s.z, label: t.label } };
    missions.refreshHud();
  };

  // style.css only shows the touch layer (joystick, buttons, map) under body.is-touch.
  if (input.isTouch) document.body.classList.add('is-touch');
  const touch = input.isTouch ? new TouchControls(uiRoot, input, (which) => (which === 'map' ? openMap() : openPause())) : null;
  touch?.setVisible(false);

  const lockOrPrompt = () => {
    if (input.isTouch) return;
    input.requestPointerLock();
    // If the browser refuses the lock (no recent gesture), ask for a click.
    window.setTimeout(() => {
      if (state === 'play' && !ui.modal && !input.pointerLocked) ui.clickToPlay(() => {
        ui.close();
        input.requestPointerLock();
      });
    }, 400);
  };

  const play = () => {
    state = 'play';
    started = true;
    ui.close();
    ui.showHud(true);
    touch?.setVisible(true);
    audio.suspend(false);
    menuAudio.setBed('off');
    lockOrPrompt();
    // Once: say there is a T-scale on your back and how to swing it.
    try {
      if (!localStorage.getItem('cq-tscale-tip')) {
        localStorage.setItem('cq-tscale-tip', '1');
        window.setTimeout(() => ui.toast(input.isTouch ? 'Your T-scale is on your back: tap Swing to use it' : 'Your T-scale is on your back: Left click or F to swing, hold to charge a spin', 'good'), 4000);
      }
    } catch {
      // No storage (private window): no tip.
    }
  };

  /** Stand the player near (x, z), facing it. */
  const placeNear = (x: number, z: number, dist = 9) => {
    const a = Math.random() * Math.PI * 2;
    for (let k = 0; k < 8; k += 1) {
      const px = x + Math.cos(a + k) * dist;
      const pz = z + Math.sin(a + k) * dist;
      if (DATA.buildings.some((b) => pointInPoly(px, pz, b.pts))) continue;
      if (mode === 'kart') exitKart();
      player.teleport(px, ground.heightAt(px, pz), pz, Math.atan2(px - x, pz - z));
      return;
    }
  };

  const startMission = async (index: number, step = 0, replay = false) => {
    // Story 3: no mission ahead of the story (a chapter is never skipped), and a new day opens on its transition.
    if (CAMPAIGN && !replay && index > profile.story && !DEBUG_MODE) {
      ui.toast('Finish the missions before this one first.', 'bad');
      return;
    }
    void audio.start();
    touch?.enterImmersive();
    play();
    await playDayTransitions(index, replay);
    // A mission that opens with a scene: the player goes there themselves (a briefing in its room), or the scene
    // puts them where the story starts (the prologue). No jump to the objective.
    const walkIn = MISSIONS[index]?.steps.slice(step).find((s) => s.kind !== 'cutscene' && s.kind !== 'radio')?.kind === 'scene';
    await missions.begin(index, step, replay);
    const t = missions.targets(kart.position).main;
    // Stealth steps: start outside the drones' patrol, not in it.
    if (t && !walkIn) placeNear(t.x, t.z, missions.stepDef?.kind === 'stealth' ? 30 : 9);
  };

  const newStory = async () => {
    resetStory(profile);
    saveProfile(profile);
    powerShown = powerTo = powerFor();
    tarp.clear();
    // A story that opens on a cutscene starts under its own sky (no blend, and no light-map rebuild mid-shot).
    if (MISSIONS[0].steps[0]?.kind === 'cutscene') setSky(SKIES[MISSIONS[0].sky], true);
    // Wake up where the story starts: outside the RIC, where Asha is waiting (story 2), or by Jay's workshop (story 3).
    const s = missions.resolve(START_AT, 'Start');
    const px = s.x + Math.sin(s.facing) * 7;
    const pz = s.z + Math.cos(s.facing) * 7;
    if (mode === 'kart') exitKart();
    player.teleport(px, ground.heightAt(px, pz), pz, s.facing);
    void audio.start();
    touch?.enterImmersive();
    play();
    await missions.begin(0);
  };

  const continueStory = async () => {
    if (!profile.current && profile.story === SUNRISE) {
      // Saved during the long wait: roam again until the Exam Section.
      void audio.start();
      touch?.enterImmersive();
      play();
      setSky(SKIES.night);
      startLongWait();
    } else if (profile.current) await startMission(profile.current.mission, profile.current.step);
    else if (profile.story < MISSIONS.length) await startMission(profile.story);
    else {
      missions.stop();
      setStage(stageNow());
      setSky(SKIES.dawn);
      void audio.start();
      play();
    }
  };

  const continueLabel = (): string | null => {
    if (profile.current) return `Mission ${profile.current.mission + 1} · ${MISSIONS[profile.current.mission].title}`;
    if (profile.story > 0 && profile.story < MISSIONS.length) return `Mission ${profile.story + 1} · ${MISSIONS[profile.story].title}`;
    if (profile.story >= MISSIONS.length) return 'Free roam';
    return null;
  };

  let dailyText: string | null = null;
  const daily = claimDaily(profile);
  refreshGoals(profile);
  announceBadges();
  if (daily) {
    saveProfile(profile);
    dailyText = `☕ Chiya streak: day ${daily.streak} — +${daily.coins}◈${daily.streak < 7 ? ` (day ${daily.streak + 1}: +${50 + Math.min(daily.streak, 6) * 25}◈)` : ''}`;
  }

  // ------------------------------------------------------------------ settings (menu/settingsScreen.ts)
  /** Everything that applies without rebuilding the world: volumes, mouse and stick, field of view, render scale. */
  const applySettings = (s: Settings) => {
    player.sensitivity = s.mouseSensitivity;
    player.invertY = s.invertY;
    player.baseFov = s.fov;
    previewSettings(s);
    input.gamepad.lookScale = s.padLook;
    player.tpc.shakeScale = s.cameraShake ?? 1;
    timeFx.enabled = s.slowMotion ?? true;
    if (!timeFx.enabled) timeFx.clear();
    const scale = s.graphics.renderScale ?? PRESETS[s.quality].pixelRatio;
    if (scale !== preset.pixelRatio && !forced) {
      preset.pixelRatio = scale;
      resize();
    }
  };
  /** While the settings screen is open: the volumes are heard (brightness is read from `settings` each frame). */
  let previewBright: number | null = null;
  const previewSettings = (s: Settings) => {
    audio.setVolume(s.masterVolume);
    audio.setMix(s.sfxVolume, s.ambienceVolume);
    audio.setMusic(s.musicVolume);
    audio.setVehicleLevel(0.55 * s.vehicleVolume);
    menuLevels(s);
    previewBright = s === settings ? null : s.brightness;
  };
  /** The world is built for its graphics level (trees, shadows, textures): a change restarts the page; the story continues from the saved step. */
  const restartGame = () => {
    if (started && missions.def) saveProfile(profile);
    // A ?quality= in the address (tests, shared links) would override the saved choice.
    const url = new URL(location.href);
    url.searchParams.delete('quality');
    location.replace(url.toString());
  };
  const openSettings = (onBack: () => void) => settingsScreen(ui, sfx, {
    settings, built, apply: applySettings, preview: previewSettings, restart: restartGame, noGraphics: DEMO_MODE,
    onBack: () => {
      previewBright = null;
      onBack();
    },
  });
  const openControls = (onBack: () => void) => controlsScreen(ui, sfx, onBack, { gamepad: true });
  /**
   * Kalki and people. Anyone in its path with time to see it coming (a quarter to most of a second
   * away, at 4 m/s or more) jumps clear; anyone it reaches goes over along its way (thrown, and off
   * the ground at speed), and the buggy takes the bump. At a crawl it only nudges them.
   */
  const KART_HL = 1.5;
  const KART_HW = 0.85;
  const kartMeetsPeople = () => {
    const body = kart.vehicle.phys.body;
    const v = body.linvel();
    const sp = Math.hypot(v.x, v.z);
    if (sp < 1.2) return;
    const kp = kart.position;
    const b = kart.vehicle.phys.basis();
    const vx = v.x / sp;
    const vz = v.z / sp;
    let bumped = false;
    for (const p of people) {
      if (!p.rig.root.visible || p.down) continue;
      const at = p.drawnPos;
      const rx = at.x - kp.x;
      const rz = at.z - kp.z;
      if (rx * rx + rz * rz > 144 || Math.abs(at.y - kp.y) > 2.5) continue;
      // In the buggy's own frame: along its length, across it.
      const along = rx * b.fx + rz * b.fz;
      const across = rx * b.fz - rz * b.fx;
      if (Math.abs(along) < KART_HL + 0.3 && Math.abs(across) < KART_HW + 0.3) {
        if (sp < 3) {
          if (!p.busy) p.hit(kp.x, kp.z, 1);
          continue;
        }
        // Thrown along its way and a little to the side they stood on.
        const side = Math.sign(rx * -vz + rz * vx) || 1;
        p.knockDown(vx + -vz * side * 0.45, vz + vx * side * 0.45, sp, 'vehicle', kp.x, kp.z);
        barks.say(p.drawnPos, pickLine(OOF));
        audio.play('carBump', at, Math.min(0.7, 0.3 + sp * 0.025));
        bumped = true;
        continue;
      }
      if (sp < 4 || p.busy) continue;
      const ahead = rx * vx + rz * vz;
      const lat = Math.abs(rx * vz - rz * vx);
      const eta = (ahead - KART_HL) / sp;
      if (ahead > 0 && lat < KART_HW + 0.7 && eta > 0.25 && eta < 0.9) p.dodge(kp.x, kp.z, v.x, v.z);
    }
    if (bumped) {
      body.setLinvel({ x: v.x * 0.84, y: v.y, z: v.z * 0.84 }, true);
      shakeAmp = Math.max(shakeT > 0 ? shakeAmp : 0, 0.35);
      shakeLen = shakeT = 0.2;
    }
  };

  // ------------------------------------------------------------------ Kalki crashing
  // How hard is the speed it loses in the hit (m/s): the recorded crunch, sparks and bits of the bodywork off the
  // bumper, a jolt of the camera that grows with it, slow motion for the worst; the damage adds up, and past a
  // point the engine smokes (grey, then black) until it has been driven a while.
  const kartVPre = new THREE.Vector3();
  const kartVNow = new THREE.Vector3();
  const crashAt = new THREE.Vector3();
  const crashDir = new THREE.Vector3();
  const PLASTIC = new THREE.Color('#26282c');
  let crashCool = 0;
  let kartDamage = 0;
  let smokeT = 0;
  /**
   * Kalki's paint blackened by a blast (0..0.7), fading over a few minutes: its body materials (its own copies, made
   * the first time) darkened by it. Lights and glowing parts are left alone.
   */
  let kalkiScorch = 0;
  let scorchShown = 0;
  const kalkiPaint: { m: THREE.MeshStandardMaterial; base: THREE.Color }[] = [];
  const scorchKalki = (s: number) => {
    kalkiScorch = Math.min(0.7, kalkiScorch + s);
    if (kalkiPaint.length) return;
    kart.vehicle.root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      const own = (m: THREE.Material) => {
        const std = m as THREE.MeshStandardMaterial;
        if (!std.isMeshStandardMaterial || std.emissiveIntensity * std.emissive.getHSL({ h: 0, s: 0, l: 0 }).l > 0.05 || std.transparent) return m;
        const c = std.clone();
        kalkiPaint.push({ m: c, base: c.color.clone() });
        return c;
      };
      mesh.material = Array.isArray(mesh.material) ? mesh.material.map(own) : own(mesh.material);
    });
  };
  /**
   * An attack on Kalki (a round, a blow, a kick, a blast): damage that builds into smoke and then an engine fire
   * (kartAfterCrash), a shove at the point struck (m/s of the buggy's mass), a shake when the player is aboard.
   */
  const damageKalki = (amount: number, at: THREE.Vector3, push?: THREE.Vector3) => {
    if (kalkiStowed) return;
    void explosions.load();
    kartDamage = Math.min(4, kartDamage + amount);
    if (push) {
      const kb = kart.vehicle.phys.body;
      const j = kb.mass();
      kb.applyImpulseAtPoint({ x: push.x * j, y: push.y * j, z: push.z * j }, { x: at.x, y: at.y, z: at.z }, true);
    }
    if (mode === 'kart' && amount > 0.05) {
      shakeAmp = Math.max(shakeT > 0 ? shakeAmp : 0, Math.min(0.6, amount * 1.5));
      shakeLen = shakeT = 0.2;
    }
  };
  const kartCrash = (k: number) => {
    if (crashCool > 0 || mode !== 'kart') return;
    const v = kart.vehicle.phys.body.linvel();
    kartVNow.set(v.x, v.y, v.z);
    const lost = kartVPre.distanceTo(kartVNow);
    const c = THREE.MathUtils.clamp(Math.max(lost / 12, k * 0.6), 0, 1);
    if (c < 0.15) return;
    crashCool = 0.3;
    void explosions.load();
    // The bumper: ahead of the buggy along the way it was going.
    const fb = kart.vehicle.phys.basis();
    const dir = kartVPre.lengthSq() > 0.5 ? crashDir.copy(kartVPre).setY(0).normalize() : crashDir.set(fb.fx, 0, fb.fz);
    crashAt.copy(kart.position).addScaledVector(dir, 1.5).setY(kart.position.y + 0.25);
    // How much of its speed Kalki kept: a glancing blow scrapes along, a square one stops it dead.
    const pre = kartVPre.length();
    const scrape = pre > 4 ? THREE.MathUtils.clamp(kartVNow.length() / pre - 0.35, 0, 1) : 0;
    audio.carCrash(crashAt, c, scrape);
    const n = Math.round(10 + c * 40);
    for (let i = 0; i < n; i += 1) {
      const back = -1.5 - Math.random() * 3;
      const vx = dir.x * back + (Math.random() - 0.5) * 6;
      const vz = dir.z * back + (Math.random() - 0.5) * 6;
      sparks.emit(crashAt, sv.set(vx, 1 + Math.random() * 4 * (0.5 + c), vz), i % 3 === 0 ? PLASTIC : i % 3 === 1 ? EMBER : DUST, 0.4 + Math.random() * 0.6, i % 3 === 0 ? 9 : 5);
    }
    shakeAmp = Math.max(shakeT > 0 ? shakeAmp : 0, 0.3 + c * 0.9);
    shakeLen = shakeT = 0.25 + c * 0.35;
    punch = Math.max(punch, c * 0.7);
    if (c > 0.7) slowmo(0.4);
    // A hard hit raises a cloud of dust off the bumper.
    if (c > 0.4) {
      explosions.puff(crashAt, 1.6 + c, 0);
      explosions.puff(sv.copy(crashAt).add(crashDir.clone().multiplyScalar(-0.6)).setY(crashAt.y + 0.4), 1.2 + c, 0.1);
    }
    kartDamage = Math.min(4, kartDamage + c);
  };
  /** The engine on fire (a wreck: damage past 3), carried along with Kalki until the damage wears down. */
  let engineFire: THREE.Object3D | null = null;
  let engineFireT = 0;
  /** Once a frame: the crash cooldown, and smoke (and fire) from a battered engine. */
  const kartAfterCrash = (dt: number) => {
    crashCool = Math.max(0, crashCool - dt);
    const eb = kart.vehicle.phys.basis();
    if (kartDamage > 3 && engineFireT <= 0) {
      engineFire = explosions.fire(sv.copy(kart.position).addScaledVector(sv2.set(eb.fx, 0, eb.fz), -0.9), 0.9, 4);
      engineFireT = 3.6;
    }
    engineFireT -= dt;
    if (engineFire?.visible && engineFireT > 0) engineFire.position.copy(kart.position).addScaledVector(sv2.set(eb.fx, 0, eb.fz), -0.9).setY(kart.position.y + 0.9);
    else if (engineFireT <= 0) engineFire = null;
    // A blast's scorch fades over a few minutes.
    if (kalkiScorch > 0 || scorchShown > 0) {
      kalkiScorch = Math.max(0, kalkiScorch - dt * 0.003);
      if (Math.abs(kalkiScorch - scorchShown) > 0.004) {
        scorchShown = kalkiScorch;
        for (const p of kalkiPaint) p.m.color.copy(p.base).multiplyScalar(1 - kalkiScorch);
      }
    }
    // The damage wears off in half a minute or so: the smoke thins (smaller, paler, further apart) and stops.
    kartDamage = Math.max(0, kartDamage - dt * 0.1);
    if (kartDamage < 1.2) return;
    const heavy = THREE.MathUtils.clamp((kartDamage - 1.2) / 1.5, 0, 1);
    smokeT -= dt;
    if (smokeT > 0) return;
    smokeT = 0.14 + (1 - heavy) * 0.45 + Math.random() * 0.1;
    const b = kart.vehicle.phys.basis();
    crashAt.copy(kart.position).addScaledVector(sv.set(b.fx, 0, b.fz), -0.9).setY(kart.position.y + 0.7);
    explosions.puff(crashAt, (0.6 + heavy * 0.6) * (1 + Math.random() * 0.5), heavy);
  };

  const toTitle = () => {
    if (started && missions.def) saveProfile(profile);
    state = 'title';
    ui.showHud(false);
    touch?.setVisible(false);
    input.exitPointerLock();
    setSky(AFTERNOON);
    showMainMenu();
  };

  /** The main menu (menu/mainMenu.ts) over the title camera; `focus`: the entry to select (back from its screen). */
  const showMainMenu = (focus?: string) => {
    state = 'title';
    menuAudio.setBed('title');
    const lv = levelOf(profile.xp);
    const fresh = profile.story === 0 && !profile.current && profile.coins === 0;
    const back = (id: string) => () => showMainMenu(id);
    let notice: string | null = null;
    try {
      notice = sessionStorage.getItem(LOADED_NOTE);
      sessionStorage.removeItem(LOADED_NOTE);
    } catch {
      // no storage
    }
    const leave = () => menuAudio.setBed('off');
    mainMenu(ui, sfx, {
      splash: !titleOpened() && !DEMO_MODE && !params.has('test'),
      onWake: () => {
        titleOpened(true);
        menuAudio.unlock();
        menuAudio.setBed('title');
      },
      story: STORY_CHOICES.find((c) => c.v === STORY_VERSION)?.name ?? '',
      place: 'IOE Pashchimanchal Campus · Lamachaur, Pokhara',
      profile: fresh ? null : { level: `Lv ${lv.level} · ${titleFor(lv.level)}`, coins: profile.coins.toLocaleString(), stars: totalStars() },
      continueLabel: continueLabel(),
      onContinue: () => {
        leave();
        void continueStory();
      },
      onNew: async () => {
        if (hasProgress(profile)) {
          const ok = await confirmBox(ui, sfx, { title: 'Start a new game?', body: 'The story starts again from Mission 1. Your coins, upgrades, paint jobs, memory shards, badges and records are kept.', confirm: 'New game' });
          if (ok !== true) return;
        }
        leave();
        void newStory();
      },
      onLoad: DEMO_MODE ? null : () => slotScreen(ui, sfx, {
        mode: 'load', profile, storyVersion: STORY_VERSION, onBack: back('load'),
        onContinue: () => {
          leave();
          void continueStory();
        },
        reloadInto: (v) => (v === STORY_VERSION ? location.reload() : chooseStory(v)),
      }),
      onMissions: () => openMissions(back('missions')),
      onGarage: missions.kartAllowed() ? () => openGarage(back('garage')) : null,
      garageLocked: 'Unlocks when you find Kalki in the story',
      onProgress: () => openProgress(back('progress')),
      progressLine: `${profile.badges.length} / ${badgeViews(profile).length} badges · today's goals`,
      onSettings: () => openSettings(back('settings')),
      onControls: () => openControls(back('controls')),
      onCredits: () => creditsScreen(ui, sfx, back('credits')),
      // The desktop app closes; in a browser, back to the Sumix Games home.
      exitSub: desktop ? 'Close the game' : undefined,
      onExit: async () => {
        const ok = desktop
          ? await confirmBox(ui, sfx, { title: 'Quit Campus Quest?', body: 'Your progress is saved.', confirm: 'Quit' })
          : await confirmBox(ui, sfx, { title: 'Exit Campus Quest?', body: 'Your progress is saved. You go back to the Sumix Games home screen.', confirm: 'Exit' });
        if (ok !== true) return;
        if (desktop) desktop.quit();
        else location.assign('./');
      },
      player: HAS_CLUES
        ? { line: `${profile.name || 'Student'}${profile.roll ? ` · ${profile.roll}` : ''}`, onEdit: () => void askName(false).then(() => showMainMenu()) }
        : null,
      // No picker in the demo, nor in a one-story build (the Windows release plays story 2 only).
      stories: DEMO_MODE || STORY_LOCK ? null : STORY_CHOICES.map((c) => ({
        v: c.v, name: c.name, on: c.v === STORY_VERSION,
        pick: async () => {
          const ok = await confirmBox(ui, sfx, { title: `Play ${c.name}?`, body: 'The game restarts into that story. Each story keeps its own progress; coins, upgrades and paint are shared.', confirm: 'Switch story' });
          if (ok === true) chooseStory(c.v);
        },
      })),
      // The streak's cup emoji does not suit the menu's type: the words alone.
      daily: dailyText ? dailyText.replace(/^\S+\s+/u, '') : null,
      notice,
      version: pkg.version,
      forest: isEnabled('forest') ? './forest.html' : null,
      install: installButton('m-install', 'Install app'),
      focus,
    });
    dailyText = null;
  };

  const openProgress = (onClose: () => void) => {
    const prev = state;
    state = 'menu';
    const clockText = (s: number) => (s >= 3600 ? `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} m` : `${Math.floor(s / 60)} m`);
    const st = profile.stats;
    ui.progress({
      goals: goalViews(profile),
      badges: badgeViews(profile),
      stats: [
        { label: 'missions run', value: String(st.missions) },
        { label: 'played', value: clockText(st.seconds) },
        { label: 'answers right', value: `${st.correct} / ${st.answered}` },
        { label: 'mini-turbos', value: String(st.turbos) },
        { label: 'best combo', value: `×${st.bestCombo}` },
        { label: 'close calls', value: String(st.closeCalls) },
        { label: 'time trial', value: profile.trialBest ? `${profile.trialBest.toFixed(1)} s` : '—' },
        { label: 'memory shards', value: `${profile.shards.length} / ${extras.total}` },
      ],
    }, () => {
      state = prev === 'menu' ? 'title' : prev;
      onClose();
    });
  };

  const openMissions = (onClose: () => void) => {
    const prev = state;
    state = 'menu';
    const list: MissionCard[] = MISSIONS.map((m, i) => ({
      number: i + 1, title: m.title, brief: m.brief, clock: CAMPAIGN && dayOf(m.id) ? `Day ${dayOf(m.id)} · ${m.clock}` : m.clock, stars: profile.stars[m.id] ?? 0, best: profile.best[m.id] ?? null,
      state: i < profile.story ? 'done' : i === profile.story ? 'next' : 'locked',
    }));
    ui.missions(list, {
      totalStars: totalStars(),
      onPick: (i) => void startMission(i, 0, i < profile.story),
      onClose: () => {
        state = prev === 'menu' ? 'title' : prev;
        onClose();
      },
    });
  };

  const garageState = (): GarageState => ({
    coins: profile.coins,
    upgrades: (['engine', 'grip', 'boost'] as const).map((key) => {
      const level = profile.upgrades[key];
      return {
        key, level, max: MAX_UPGRADE,
        name: key === 'engine' ? 'Engine — top speed and pull' : key === 'grip' ? 'Tyres — grip in corners' : 'Boost — longer boost',
        cost: level >= MAX_UPGRADE ? null : UPGRADE_COST[level],
        locked: key === 'boost' && !has(profile, 'boost') ? 'Unlocks in Mission 3' : null,
      };
    }),
    paints: Object.entries(PAINTS).map(([id, p]) => ({
      // The stock paint (null colours) shows the buggy's own black and yellow.
      id, name: p.name, body: p.body ?? '#151515', trim: p.trim ?? '#f2c84b', price: p.price, owned: profile.paints.includes(id), current: profile.paint === id,
      locked: p.price === 0 && !profile.paints.includes(id) ? 'Story reward' : null,
    })),
  });

  /**
   * The garage (menu/garage.ts): Kalki on the turntable in the workshop (menu/garageStage.ts), drawn instead
   * of the world while it is open. The purchases are the game's own: the same costs, levels and paint jobs.
   */
  const garageStage = new GarageStage(renderer, kart.root, { shadows: preset.shadows });
  let garageBusy = false;
  const openGarage = (onClose: () => void) => {
    if (garageBusy) return;
    kart.vehicle.phys.repair();
    garageBusy = true;
    const prev = state;
    state = 'menu';
    // ('menu' here is the G key in play, which sets it first.)
    const from: 'title' | 'pause' | 'play' = prev === 'title' ? 'title' : prev === 'pause' ? 'pause' : 'play';
    // The HUD and touch buttons stay as they are (the garage covers them, and CSS hides the HUD under it),
    // so every way back (play, pause, a mission's end, an interlude) finds them as it left them.
    input.exitPointerLock();
    menuAudio.unlock();
    menuAudio.setBed('garage');
    sfx('garageEnter');
    const close = async () => {
      const black = await dip(uiRoot, 260);
      garageStage.exit();
      ui.close();
      menuAudio.setBed(from === 'title' ? 'title' : from === 'pause' ? 'pause' : 'off');
      state = prev === 'menu' ? 'title' : prev;
      missions.refreshHud();
      garageBusy = false;
      onClose();
      black.lift();
    };
    void (async () => {
      const black = await dip(uiRoot, 320);
      await garageStage.enter();
      garageScreen(ui, sfx, {
        stage: garageStage,
        state: garageState,
        upgrades: () => profile.upgrades,
        onUpgrade: (k) => {
          const lvl = profile.upgrades[k];
          const cost = UPGRADE_COST[lvl];
          if (lvl >= MAX_UPGRADE || cost > profile.coins) return false;
          if (k === 'boost' && !has(profile, 'boost')) return false;
          profile.coins -= cost;
          profile.upgrades[k] = lvl + 1;
          kart.setUpgrades(profile.upgrades);
          saveProfile(profile);
          return true;
        },
        onPaint: (id) => {
          const p = PAINTS[id];
          if (!p) return false;
          if (!profile.paints.includes(id)) {
            if (p.price === 0 || p.price > profile.coins) return false;
            profile.coins -= p.price;
            profile.paints.push(id);
          }
          profile.paint = id;
          kart.setPaint(id);
          saveProfile(profile);
          return true;
        },
        preview: (id) => kart.previewPaint(id),
        onClose: () => void close(),
      });
      black.lift();
    })();
  };

  const openRadioLog = (onClose: () => void) => {
    const prev = state;
    state = 'menu';
    const t = V2_TEXT.clueUi;
    ui.radioLog(profile.radioLog, () => {
      state = prev === 'menu' ? 'title' : prev;
      onClose();
    }, STORY_VERSION === 2 ? {
      label: t.pin,
      done: t.pinned,
      // Pinning a line to the board: only a line that proves something becomes a clue (c2).
      onPin: (e) => {
        if (!has(profile, 'board')) return t.pinLocked;
        if (!e.clue) return t.pinNothing;
        e.pinned = true;
        clueBook?.find(e.clue as 'c2', 'gold');
        saveProfile(profile);
        return clueBook?.def(e.clue)?.title ?? '';
      },
    } : undefined);
  };

  /** The evidence board, read-only. */
  const openBoardView = () => openBoard(ui, {
    clues: CLUES,
    state: (id) => profile.clues[id] ?? null,
    name: (id) => NPCS.find((n) => n.id === id)?.name ?? id,
    portrait: (id) => portraits.get(id),
    text: V2_TEXT.clueUi,
    sound: (n) => audio.play(n),
    mode: 'view',
    suspects: SUSPECTS,
    other: OTHER_COLUMN,
    ...outsiders(),
  });
  const openBoardMenu = (onClose: () => void) => {
    const prev = state;
    state = 'menu';
    void openBoardView().then(() => {
      state = prev === 'menu' ? 'title' : prev;
      onClose();
    });
  };

  // ------------------------------------------------------------------ interludes and mini-games (story 2)
  const voiceOf = (id: string) => VOICES[id] ?? NPCS.find((n) => n.id === id) ?? { name: id, role: '' };
  const today = () => {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };
  /** Today's Bug Hunt snippet: the same for everyone on the same day. */
  const dailySnippet = () => {
    const d = new Date();
    return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000) % BUG_SNIPPETS.length;
  };
  const miniFor = (d: InterludeDef): MiniGame | null => {
    const m = V2_TEXT.mini;
    switch (d.game) {
      case 'tuner': return signalTuner(false, m.tuner);
      case 'tunerJammed': return signalTuner(true, m.tuner);
      case 'pong': return tableTennis(m.pong);
      case 'bubble': return bubbleLevel(3, m.bubble);
      case 'generator': return generatorPull(m.generator);
      case 'bughunt': {
        const daily = profile.bugDay !== today();
        return bugHunt(BUG_SNIPPETS[daily ? dailySnippet() : Math.floor(Math.random() * BUG_SNIPPETS.length)], m.bug);
      }
      default: return null;
    }
  };
  /**
   * An interlude: location card, a few lines, the game, the outcome (decision 17). `menu`: a
   * replay from the pause menu (no location card, no skip question, no scout drone).
   */
  const playInterlude = async (d: InterludeDef, menu: boolean): Promise<void> => {
    const t = V2_TEXT.interlude;
    const v = voiceOf(d.from);
    if (!menu) {
      locCard.show(d.clock, d.place);
      if (profile.played[d.id] && (await decide(ui, { title: d.title, question: t.again, options: [t.play, t.skip] })) === 1) return;
    }
    audio.play('radioBeep');
    await ui.dialog(v.name, v.role, d.intro, d.from);
    const daily = d.game === 'bughunt' && profile.bugDay !== today();
    if (d.game === 'bughunt') ui.toast(daily ? t.dailyNew.replace('{n}', String(d.reward.coins)) : t.dailyDone);
    let ok = true;
    // Mini-games are optional: every one can be skipped (decision 44).
    if (d.game !== 'garage') offerSkip(V2_TEXT.easy.skipMini);
    miniOn = true;
    try {
      if (d.game === 'garage') await new Promise<void>((res) => openGarage(res));
      else if (d.game === 'hack') ok = await runPuzzle(ui, { type: 'simon', title: d.title, clue: d.clue, length: 5 }, '');
      else {
        const game = miniFor(d);
        if (game) ok = (await runMini(ui, d.title, d.clue, '', game)).ok;
      }
    } finally {
      miniOn = false;
    }
    // Coins for the first win of each game, and for each day's Bug Hunt.
    const firstWin = ok && (profile.played[d.id] ?? 0) < 2 && d.game !== 'bughunt';
    profile.played[d.id] = Math.max(profile.played[d.id] ?? 0, ok ? 2 : 1);
    if (ok) {
      if ((firstWin || daily) && d.reward.coins) {
        profile.coins += d.reward.coins;
        ui.toast(`${d.title} ${t.reward.replace('{n}', String(d.reward.coins))}`, 'good');
      }
      if (daily) profile.bugDay = today();
      if (d.reward.clue && profile.clues[d.reward.clue] !== 'gold') clueBook?.find(d.reward.clue, 'gold');
      if (d.reward.scout && !menu) profile.scout = profile.story;
      if (d.reward.boostCharge) {
        profile.boostCharges = 1;
        ui.toast(t.boost, 'good');
      }
    }
    saveProfile(profile);
    missions.refreshHud();
    await ui.dialog(v.name, v.role, ok ? d.win : d.lose, d.from);
  };
  /** Pause → Mini-games: every game played so far, plus Bug Hunt. */
  const openMinisMenu = async (onClose: () => void) => {
    const prev = state;
    state = 'menu';
    audio.suspend(false);
    const t = V2_TEXT.interlude;
    const list = INTERLUDES.filter((d) => d.game !== 'garage' && (d.after === null || profile.played[d.id]));
    const i = await decide(ui, { title: t.menuTitle, question: t.menuSub, options: [...list.map((d) => d.title), t.back] });
    if (i < list.length) await playInterlude(list[i], true);
    state = prev === 'menu' ? 'title' : prev;
    onClose();
  };

  // ------------------------------------------------------------------ Tech Fest challenges (story 3, optional)
  /** Where the challenge sheet is pinned (the WRC Information Board), for the prompt and the big map. */
  const festBoard = FEST ? missions.resolve(FEST.board, 'Tech Fest board') : null;
  /**
   * A quiet moment for a side activity: not racing, no cutscene or card open, and the main mission (if any) on a
   * step with no clock and nothing chasing: driving, chasing, sneaking and timed steps keep the player.
   */
  const sideOk = (): boolean => {
    if (race.active || cutscenes.playing || scenes.playing || ui.modal) return false;
    if (!missions.def || missions.isSide) return true;
    // Fest day is one emergency after another: its missions never wait for a challenge.
    if ((chapterOf(missions.def.id)?.day ?? 0) >= 7) return false;
    const st = missions.stepDef;
    if (!st || missions.timer !== null) return false;
    return !['drive', 'chase', 'stealth', 'riddle', 'run', 'cutscene', 'hold', 'accuse', 'decide', 'race'].includes(st.kind);
  };
  const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(Math.round(s % 60)).padStart(2, '0')}`;
  const sideLine = (id: string, title: string) => {
    const s = profile.stars[id] ?? 0;
    const b = profile.best[id];
    return `${title}  ${'★'.repeat(s)}${'☆'.repeat(3 - s)}  ${b !== undefined ? fmtTime(b) : FEST?.text.menu.notYet ?? ''}`;
  };
  /** Starts side activity `i` (SIDE_MISSIONS): the main mission under way waits at its objective (saved in `current`). */
  const startSide = async (i: number): Promise<void> => {
    if (!FEST || !SIDE_MISSIONS[i]) return;
    const t = FEST.text.menu;
    if (!sideOk()) {
      ui.toast(t.busy, 'bad');
      play();
      return;
    }
    if (missions.def && !missions.isSide) {
      const ok = await confirmBox(ui, sfx, { title: t.pauseTitle, body: t.pauseBody.replace('{n}', String(missions.index + 1)), confirm: t.pauseConfirm });
      if (ok !== true) {
        play();
        return;
      }
    }
    void audio.start();
    play();
    await missions.begin(SIDE_BASE + i, 0, true);
  };
  /** Leaves a side activity part-way: nothing is paid, and the mission it interrupted carries on. */
  const leaveSide = async (): Promise<void> => {
    if (!FEST || !missions.isSide) return;
    const t = FEST.text.menu;
    const ok = await confirmBox(ui, sfx, { title: t.leaveTitle, body: t.leaveBody, confirm: t.leaveConfirm });
    if (ok !== true) {
      openPause2();
      return;
    }
    missions.stop();
    await continueStory();
  };
  /** The challenge list (from the board, or Pause → Tech Fest challenges). */
  const openFestMenu = async (onClose: () => void): Promise<void> => {
    if (!FEST) return;
    const t = FEST.text;
    const quizIds = FEST.quizIds;
    const prev = state;
    state = 'menu';
    audio.suspend(false);
    const main = SIDE_MISSIONS.map((d, i) => ({ d, i })).filter(({ d }) => !quizIds.includes(d.id));
    const sprint = extras.courseInfo(FEST.sprint.id);
    const quizStars = FEST.quizIds.reduce((a, id) => a + (profile.stars[id] ? 1 : 0), 0);
    const options = [
      ...main.map(({ d }) => sideLine(d.id, d.title)),
      `${t.quiz.title}  ${quizStars} / ${FEST.quizIds.length}`,
      `${t.sprint.title}  ${sprint?.best ? `${sprint.best.toFixed(1)} s` : t.menu.notYet}`,
      `${t.passes.title}  ${profile.passes.length} / ${extras.passTotal}`,
      t.menu.back,
    ];
    const k = await decide(ui, { title: t.menu.title, question: t.menu.sub, options });
    state = prev === 'menu' ? 'title' : prev;
    if (k < main.length) {
      await startSide(main[k].i);
      return;
    }
    if (k === main.length) {
      const stalls = SIDE_MISSIONS.map((d, i) => ({ d, i })).filter(({ d }) => quizIds.includes(d.id));
      state = 'menu';
      const q = await decide(ui, { title: t.quiz.title, question: t.quiz.pick, options: [...stalls.map(({ d }) => sideLine(d.id, d.title)), t.menu.back] });
      state = prev === 'menu' ? 'title' : prev;
      if (q < stalls.length) await startSide(stalls[q].i);
      else onClose();
      return;
    }
    if (k === main.length + 1) {
      ui.toast(has(profile, FEST.sprint.unlock) ? t.sprint.hint : t.sprint.needKalki, has(profile, FEST.sprint.unlock) ? 'good' : 'bad');
      play();
      return;
    }
    if (k === main.length + 2) {
      ui.toast(t.passes.hint, 'good');
      play();
      return;
    }
    onClose();
  };

  // ------------------------------------------------------------------ campus screens (story 2)
  /** A cutscene can switch the screens before the story does (C3). */
  let screensForced: 'intruder' | 'reopened' | 'hero' | 'off' | null = null;
  // Each beside its building's door, not in front of it (the Administration Block's stood on its steps, across the
  // doorway), the cafeteria's past the end of its shelter (it stood in front of the CAFETERIA sign); then moved along
  // its line where anything is in its way (the Power House's was in a tree).
  const screens = STORY_VERSION === 2
    ? new CampusScreens(([
        { building: 'Research and Innovation Centre (RIC)', beside: -6 },
        { point: 'Administration Block', beside: -5.5 },
        { point: 'Cafeteria', outside: 'wall', beside: -7.6 },
        { building: 'Power House', beside: -5 },
      ] as Where[]).map((w) => {
        const s = missions.resolve(w, 'screen');
        const [x, z] = world.boardSpot(s.x, s.z, s.facing, 2.6) ?? [s.x, s.z];
        return { x, y: ground.heightAt(x, z), z, facing: s.facing };
      }))
    : null;
  if (screens) scene.add(screens.group);
  const updateScreens = () => {
    if (!screens) return;
    const s = profile.story;
    const mode = screensForced ?? (s >= 10 ? 'hero' : s >= 9 ? 'reopened' : s >= 3 ? 'intruder' : 'off');
    const t = V2_TEXT.clueUi;
    const label = mode === 'hero' ? t.screenHero : mode === 'reopened' ? t.screenReopened : t.screenIntruder;
    screens.show(mode, portraits.canvas('player'), profile.name || 'Student', profile.roll, label);
  };

  const openPause = () => {
    if (state !== 'play' || ui.modal || cutscenes.playing || scenes.playing) return;
    state = 'pause';
    hushVoices();
    // P (or a pad's Menu button) pauses with the mouse still captured: let it go, so the menu can be
    // clicked (Esc releases it by itself, and is how this menu resumes).
    input.exitPointerLock();
    touch?.setVisible(false);
    audio.suspend(true);
    const back = () => {
      state = 'play';
      openPause2();
    };
    // While racing, only what cannot get in the race's way: quitting it, the map, goals, the radio log.
    const racing = race.active;
    menuAudio.setBed('pause');
    const md = missions.def;
    pauseMenu(ui, sfx, {
      context: racing ? { kicker: 'Go-Kart Grand Prix', title: 'Race under way', objective: '' }
        : md ? { kicker: md.clock ? `${missions.labelOf(missions.index)} · ${md.clock}` : missions.labelOf(missions.index), title: md.title, objective: ui.objectiveText } : null,
      onSave: DEMO_MODE || racing ? null : () => slotScreen(ui, sfx, {
        mode: 'save', profile, storyVersion: STORY_VERSION, onBack: back, flush: () => saveProfile(profile),
        reloadInto: (v) => (v === STORY_VERSION ? location.reload() : chooseStory(v)),
      }),
      onSettings: () => openSettings(back),
      onControls: () => openControls(back),
      onResume: play,
      onMap: () => openMap(),
      onGarage: missions.kartAllowed() && !racing ? () => openGarage(back) : null,
      onMissions: racing ? null : () => openMissions(back),
      onProgress: () => openProgress(back),
      onRadioLog: () => openRadioLog(back),
      onBoard: HAS_CLUES && has(profile, 'board') && !racing ? () => openBoardMenu(back) : null,
      boardLabel: V2_TEXT.clueUi.boardTitle,
      onMinis: STORY_VERSION === 2 && !racing ? () => void openMinisMenu(back) : FEST && !racing ? () => void openFestMenu(back) : null,
      minisLabel: FEST ? FEST.text.menu.pause : V2_TEXT.interlude.menu,
      minisSub: FEST ? FEST.text.menu.pauseSub : undefined,
      onLeaveSide: missions.isSide && !racing ? () => void leaveSide() : null,
      leaveSideLabel: FEST?.text.menu.leave,
      leaveSideSub: FEST?.text.menu.leaveSub,
      // The race from anywhere in free roam, through the sign-up card (a mission's race step starts at the desk).
      onRace: !racing && !missions.def ? () => {
        play();
        void registerRace();
      } : null,
      onQuitRace: racing ? () => {
        race.quit();
        play();
      } : null,
      onRestart: missions.def && !racing ? async () => {
        const ok = await confirmBox(ui, sfx, { title: 'Restart this mission?', body: 'It starts again from its first step. Anything done in it so far is lost.', confirm: 'Restart' });
        if (ok === true) void missions.restart().then(play);
      } : null,
      onTitle: async () => {
        // Progress is saved at each objective: say what would be lost before leaving a mission or a race.
        if (missions.def || racing) {
          const ok = await confirmBox(ui, sfx, {
            title: 'Return to the main menu?',
            body: racing ? 'The race ends here and does not count.' : 'Your progress is saved at the start of each objective. What you have done since this objective began will be lost.',
            confirm: 'Main menu',
          });
          if (ok !== true) return;
        }
        race.quit();
        toTitle();
      },
    });
  };
  const openMap = () => {
    if (state !== 'play' && state !== 'pause') return;
    if (state === 'play' && ui.modal) return;
    const from = state;
    state = 'map';
    input.exitPointerLock();
    touch?.setVisible(false);
    const f = focus();
    const tg = missions.targets(kart.position);
    ui.bigMap(f.x, f.z, extras.trialTarget() ?? tg.main, [...tg.extra, ...raceMark(), ...festMarks()], () => (from === 'pause' ? openPause2() : play()), mode === 'foot' && missions.kartAllowed() ? { x: kart.position.x, z: kart.position.z } : null);
  };
  /** In free roam the race's start line is marked on the map and the compass. */
  const raceMark = () => (!missions.def && !race.active ? [{ x: race.deskAt.x, z: race.deskAt.z, label: 'Go-Kart Grand Prix' }] : []);
  /** Story 3 on the big map: the Tech Fest board and the time-trial gates (not on the compass: the mission keeps it). */
  const festMarks = () => (FEST && festBoard && !race.active ? [{ x: festBoard.x, z: festBoard.z, label: FEST.text.menu.boardMark }, ...extras.gates()] : []);
  const openPause2 = () => {
    state = 'play';
    ui.close();
    openPause();
  };
  input.onPointerLockChange = (locked) => {
    // Esc releases the mouse: treat it as pause (unless a dialogue or quiz took the mouse). With the weapon wheel
    // open it only closes the wheel (a click on the game takes the mouse back).
    if (!locked && wheel.open) {
      wheel.close();
      wheelShut = true;
      sfx('back');
      return;
    }
    if (!locked && state === 'play' && !ui.modal) openPause();
  };
  canvas.addEventListener('click', () => {
    if (state === 'play' && !ui.modal) input.requestPointerLock();
  });
  // Dialogues and quizzes need the mouse; give it back when they close.
  let wasModal = false;

  // Shader warm-up: everything that only shows up later (rain, sparks, fireflies, mission
  // props, drones, rings, hidden interiors) is compiled now, behind the loading screen, so
  // nothing stalls the first time it appears in play.
  progress(0.97, 'Warming up the shaders');
  portraits.makeAll([...NPCS, { id: 'player', make: () => createPlayerHumanoid(PLAYER_SUIT), keep: true }]);
  updateScreens();
  {
    const warm = new THREE.Group();
    const kinds: ItemModel[] = ['book', 'cube', 'breaker', 'usb', 'toolbox', 'gnss', 'torch', 'sandbag', 'evidence', 'module', 'part', 'panel', 'relay', 'fuse'];
    warm.add(...(await Promise.all(kinds.map((k) => itemModel(k)))), coinModel(), shardModel());
    const drone = new Drone(3);
    warm.add(drone.obj, drone.light, new CheckRing(0, 0, 0, 0).obj);
    // Furniture and props of buildings not yet built (their interiors stream in near the camera).
    warm.add(...propWarmers());
    warm.position.copy(camera.position);
    scene.add(warm);
    const hidden: THREE.Object3D[] = [];
    scene.traverse((o) => {
      if (!o.visible) {
        hidden.push(o);
        o.visible = true;
      }
    });
    try {
      await renderer.compileAsync(scene, camera);
    } catch {
      renderer.compile(scene, camera);
    }
    for (const o of hidden) o.visible = false;
    // One real frame with the warm-up group in it: compile() leaves out the shadow pass (an alpha-tested or instanced
    // prop's shadow shader compiled when it first cast a shadow in play) and uploads no textures (a prop's first
    // upload froze the frame it appeared in, up to 9.6 Mpx for Kalki's 37 parts).
    renderer.render(scene, camera);
    scene.remove(warm);
  }
  // ------------------------------------------------------------------ name entry and the fest demo
  const askName = async (first: boolean) => {
    const r = await nameEntry(ui, V2_TEXT.screens, { name: profile.name, roll: profile.roll, first, onTap: () => void audio.start() });
    if (r) {
      profile.name = r.name;
      profile.roll = r.roll;
      saveProfile(profile);
    }
  };
  /** Demo: a new player. Name entry, then C1 and mission 1. */
  const demoLoop = async () => {
    state = 'title';
    missions.stop();
    if (mode === 'kart') exitKart();
    ui.showHud(false);
    touch?.setVisible(false);
    input.exitPointerLock();
    resetForDemo(profile);
    setSky(AFTERNOON, true);
    await askName(true);
    await newStory();
  };
  /** Demo: mission 1 is done. Its time goes on the board; after 30 s idle the next player gets the name screen. */
  const demoFinish = async (seconds: number) => {
    cinema.release();
    missions.stop();
    state = 'menu';
    ui.showHud(false);
    touch?.setVisible(false);
    input.exitPointerLock();
    const at = addToBoard({ name: profile.name, roll: profile.roll, time: seconds });
    await leaderboard(ui, V2_TEXT.screens, { highlight: at, yourTime: seconds, idleMs: 30000 });
    void demoLoop();
  };

  // Behind the loading screen the campus is first drawn as the title screen shows it (the afternoon sky
  // straight away, the title camera) for a few frames: the first frames take seconds on some machines
  // (textures and buffers going up to the GPU, the sky light baking), and the loading screen's finish
  // must not stall on them. The title screen then opens out of its closing bars, so it waits for them
  // (its own shutters would otherwise part underneath while the campus is still lighting up).
  if (!DEMO_MODE) setSky(AFTERNOON, true);
  progress(0.99, 'Opening the gates');
  const framesDrawn = (n: number) => new Promise<void>((done) => {
    const next = () => (--n <= 0 ? done() : requestAnimationFrame(next));
    requestAnimationFrame(next);
  });
  const loaded = framesDrawn(4).then(() => loading.done());
  if (DEMO_MODE) void demoLoop();
  else if (HAS_CLUES && !profile.name) void loaded.then(() => askName(true)).then(toTitle);
  else void loaded.then(toTitle);

  // ------------------------------------------------------------------ debug panel (?debug=1 only)
  let debugWeather: 'clear' | 'drizzle' | 'storm' | null = null;
  const debug = DEBUG_MODE
    ? new DebugPanel(uiRoot, {
        missions: MISSIONS.map((m) => m.title),
        interludes: INTERLUDES.map((d) => d.title),
        jump: (i) => {
          ui.close();
          if (cutscenes.playing) cutscenes.skip();
          // Everything before the mission counts as played, so its unlocks and the story state match.
          if (profile.story < i) profile.story = i;
          for (let k = 0; k < i; k += 1) {
            const rw = MISSIONS[k].reward;
            for (const u of [...(rw.unlock ? [rw.unlock] : []), ...(rw.unlocks ?? [])]) if (!profile.unlocks.includes(u)) profile.unlocks.push(u);
          }
          kart.boostUnlocked = has(profile, 'boost');
          powerShown = powerTo = powerFor();
          tarp.clear();
          void startMission(i, 0, false);
        },
        interlude: (i) => {
          ui.close();
          if (cutscenes.playing) cutscenes.skip();
          void playInterlude(INTERLUDES[i], true);
        },
        clues: (kind) => {
          for (const c of CLUES) {
            if (kind === 'clear') delete profile.clues[c.id];
            else profile.clues[c.id] = kind;
          }
          saveProfile(profile);
        },
        minutes: (n) => {
          profile.minutes = Math.max(0, Math.round(n));
          saveProfile(profile);
        },
        weather: (w) => (debugWeather = w === 'auto' ? null : w),
        sky: (s) => setSky(s === 'auto' ? SKIES[missions.def?.sky ?? 'dusk'] : (s as string) === 'afternoon' ? AFTERNOON : SKIES[s] ?? AFTERNOON, true),
        skipCutscene: () => cutscenes.skip(),
        stats: () => ({ calls: renderer.info.render.calls, triangles: renderer.info.render.triangles, mission: missions.def ? `${missions.index + 1}/${MISSION_COUNT} step ${missions.step + 1}` : 'free roam' }),
      })
    : null;
  (window as unknown as { __campus: unknown }).__campus = { storyVersion: STORY_VERSION, storyLock: STORY_LOCK, missionCount: MISSIONS.length, tscale, brawl, wheel, guns, grenades, cover, explosions, explode, get kartDamage() { return kartDamage; }, equip: (id: WeaponId) => equip(id, true), get weaponId() { return weaponId; }, get timeScale() { return testTimeScale; }, set timeScale(v: number) { testTimeScale = v; }, clues: clueBook, board: () => openBoardView(), cutscenes, scenes, rover, dressing, get campaign() { return profile.campaign; }, syncCampaign: () => syncCampaign(profile), startMission: (i: number, s = 0, r = false) => startMission(i, s, r), continueStory: () => continueStory(), festLife, festBoard, festCrowd, voices, clips, get power() { return powerTo; }, sideOk: () => sideOk(), startSide: (i: number) => startSide(i), leaveSide: () => leaveSide(), openFestMenu: () => openFestMenu(play), tarp, bike, people, cinema, missions, extras, fireflies, sound, audio, storyMusic, raceMusic, profile, player, kart, race, startRace, registerRace, physics, input, ui, world, ground, scene, camera, renderer, atmosphere, get landscape() { return landscape; }, enterKart, exitKart, garageStage, menuAudio, get mode() { return mode; }, get state() { return state; } };

  let last = performance.now();
  let acc = 0;
  let time = 0;
  /** The fight clips and sounds have been asked for (brawl.preload, once play is under way). */
  let brawlPreloaded = false;
  let titleT = 0;
  /**
   * The main menu's camera: slow shots of about 26 s with a dip to black between them. Over the campus to
   * the Annapurnas; low past Kalki wherever it is parked; behind the player, looking where they face.
   * A shot whose subject is indoors (or whose camera would be inside a building) is left out.
   */
  const TITLE_SHOT = 26;
  const titleDip = document.createElement('div');
  titleDip.style.cssText = 'position:absolute;inset:0;background:#050506;opacity:0;pointer-events:none';
  canvas.after(titleDip);
  const indoors = (x: number, z: number) => DATA.buildings.some((b) => pointInPoly(x, z, b.pts));
  const lookTmp = new THREE.Vector3();
  const titleShots: ((u: number, t: number) => boolean)[] = [
    // The vista: high over the campus, the Annapurnas behind.
    (_u, t) => {
      const a = t * 0.03;
      const cx = 60 + Math.sin(a) * 150;
      const cz = 160 + Math.cos(a) * 60;
      camera.position.set(cx, ground.heightAt(cx, cz) + 42, cz);
      camera.lookAt(60, 10, -120);
      camera.fov = 58;
      return true;
    },
    // Kalki: a low, slow arc round the front of the buggy.
    (u) => {
      const k = kart.position;
      if (!missions.kartAllowed() || indoors(k.x, k.z) || !kart.root.visible) return false;
      const a = kart.heading + 0.75 + u * 0.55;
      const r = 6.4 - u * 1.1;
      const cx = k.x + Math.sin(a) * r;
      const cz = k.z + Math.cos(a) * r;
      if (indoors(cx, cz)) return false;
      camera.position.set(cx, Math.max(ground.heightAt(cx, cz) + 1.05, k.y + 0.9 + u * 0.25), cz);
      camera.lookAt(lookTmp.set(k.x, k.y + 0.35, k.z));
      camera.fov = 42;
      return true;
    },
    // The player: over the shoulder, pushing in slowly, looking the way they face.
    (u) => {
      const p = player.renderPos;
      if (indoors(p.x, p.z) || mode !== 'foot') return false;
      const fx = -Math.sin(player.renderFacing);
      const fz = -Math.cos(player.renderFacing);
      const back = 4.6 - u * 1.2;
      const cx = p.x - fx * back + fz * 1.3;
      const cz = p.z - fz * back - fx * 1.3;
      if (indoors(cx, cz)) return false;
      camera.position.set(cx, Math.max(ground.heightAt(cx, cz) + 1.2, p.y + 1.75), cz);
      camera.lookAt(lookTmp.set(p.x + fx * 7, p.y + 1.35, p.z + fz * 7));
      camera.fov = 44;
      return true;
    },
  ];
  const titleCamera = (t: number) => {
    const n = Math.floor(t / TITLE_SHOT);
    const u = (t % TITLE_SHOT) / TITLE_SHOT;
    // The shot for this slot; one that can't be filmed now falls back to the vista.
    if (!titleShots[n % titleShots.length](u, t)) titleShots[0](u, t);
    camera.updateProjectionMatrix();
    // Black for a moment at each cut (not before the very first shot).
    const edge = Math.min(t < TITLE_SHOT ? Infinity : u * TITLE_SHOT, (1 - u) * TITLE_SHOT);
    const o = 1 - THREE.MathUtils.smoothstep(edge, 0, 0.9);
    const s = o < 0.01 ? '0' : o.toFixed(2);
    if (titleDip.style.opacity !== s) titleDip.style.opacity = s;
  };
  // Adaptive resolution: every 1.5 s, drop the render scale if frames averaged slower than ~38 fps; raise it again
  // after three windows near 60 fps. Long gaps (tab hidden, a dialog) are not counted.
  // A drop is kept only if it paid off. Where pixels are not what limits the frame (Iris Xe at 720p is held up by
  // geometry, shadows and draw calls), a smaller image ran no faster, so the scale slid to its floor: the picture
  // went soft for nothing, and every step reallocated the canvas (a hitch). Now a drop that doesn't buy 10 % is
  // undone and not tried again for 30 s; the window after a resize is skipped, as the reallocation skews it.
  let winT = 0;
  let winN = 0;
  let good = 0;
  let trial: { from: number; before: number; up: boolean } | null = null;
  let raiseHold = 0;
  let raiseFails = 0;
  let holdUntil = 0;
  let settle = 0;
  // ?pinres=0.75 (tests): hold the render scale fixed, so frame-time comparisons aren't masked by the adaptive scale.
  const pinRes = Number(params.get('pinres'));
  if (pinRes > 0) {
    resScale = THREE.MathUtils.clamp(pinRes, 0.3, 1);
    resize();
  }
  // The loop's own time on the main thread each frame (scripts, physics, issuing the draw calls). When that is
  // most of the frame, the frame is CPU-bound: fewer pixels can't make it faster, so the scale is left alone
  // (on Iris Xe at 720p Low the loop was ~30 ms of a ~32 ms frame, and the scale sank to 0.55 for nothing).
  let winBusy = 0;
  let lastBusy = 0;
  /** Drops tried and undone in a row: each doubles the wait before the next try (30 s, 1, 2, 4, 8 min). */
  let fails = 0;
  const adapt = (ms: number, now: number) => {
    if (pinRes > 0 || ms > 250) return;
    winT += ms;
    winN += 1;
    winBusy += lastBusy;
    if (winT < 1500) return;
    const avg = winT / winN;
    const busy = winBusy / winN;
    winT = 0;
    winN = 0;
    winBusy = 0;
    if (settle > 0) {
      settle -= 1;
      return;
    }
    if (trial) {
      const t = trial;
      trial = null;
      // A drop that didn't buy 10 %, or a raise that cost more than 8 %: undone, and not tried again for a while.
      if (t.up ? avg > t.before * 1.08 : avg > t.before * 0.9) {
        resScale = t.from;
        good = 0;
        settle = 1;
        if (t.up) raiseHold = now + 30000 * 2 ** Math.min(4, raiseFails++);
        else holdUntil = now + 30000 * 2 ** Math.min(4, fails++);
        resize();
        return;
      }
      if (t.up) raiseFails = 0;
      else fails = 0;
    }
    const cpuBound = busy > avg * 0.8;
    if (avg > 26 && !cpuBound && resScale > 0.55 && now >= holdUntil) {
      trial = { from: resScale, before: avg, up: false };
      resScale = Math.max(0.55, resScale * 0.85);
      good = 0;
      settle = 1;
      resize();
    } else if ((avg < 18.5 || cpuBound) && resScale < 1 && now >= raiseHold && ++good >= 3) {
      // Fast frames, or slow ones the pixels aren't to blame for: try the sharper picture back.
      trial = { from: resScale, before: avg, up: true };
      resScale = Math.min(1, resScale * 1.1);
      good = 0;
      settle = 1;
      resize();
    } else if (avg >= 18.5 && !cpuBound) good = 0;
  };
  const kartHint = () => `${kart.boostUnlocked ? '<kbd>Shift</kbd> boost · ' : ''}<kbd>Space</kbd>+turn drift · <kbd>E</kbd> out${kart.vehicle.needsRecovery ? ' · <kbd>Hold R</kbd> flip' : ''}`;

  let lastDrawn = 0;
  const loop = (now: number) => {
    requestAnimationFrame(loop);
    const t0 = performance.now();
    try {
      runFrame(now);
    } finally {
      lastBusy = performance.now() - t0;
    }
  };
  const runFrame = (now: number) => {
    // Frame-rate cap (Settings → Display): skip frames until the interval is up. While capped the frame
    // time says nothing about load, so the automatic resolution waits.
    if (settings.fpsCap > 0) {
      if (now - lastDrawn < 1000 / settings.fpsCap - 2) return;
      lastDrawn = now;
    } else adapt(now - last, now);
    const rdt = THREE.MathUtils.clamp((now - last) / 1000, 0, 0.1);
    last = now;
    // Slow motion for big moments (eases in and back out); a hit-stop holds time still briefly.
    const dt = rdt * timeFx.step(rdt) * cutscenes.timeScale * race.timeScale * (wheel.open ? 0.25 : 1) * testTimeScale;
    // Racing while a race is on (it seats the player in a kart); back on foot when it ends (it puts them beside the finish).
    if (race.active && race.playerKart) mode = 'race';
    else if (mode === 'race') mode = 'foot';
    document.body.classList.toggle('cq-racing', mode === 'race');
    // The E / Space / tap that closed a message must not also jump, talk again or get in Kalki.
    if (wasModal && !ui.modal) input.endFrame();
    if (cinema.playingShots && state === 'play' && (input.pressed('interact') || input.pressed('jump'))) cinema.skip();
    // A cutscene locks input: nothing below reads the controls while one plays.
    const playing = state === 'play' && !ui.modal && !cinema.playingShots && !cutscenes.playing && !scenes.playing;
    if (ui.modal && !wasModal && state === 'play') input.exitPointerLock();
    if (!ui.modal && wasModal && state === 'play') lockOrPrompt();
    wasModal = ui.modal;
    summonCooldown = Math.max(0, summonCooldown - dt);
    kart.locked = !missions.kartAllowed();

    // Sky blend (missions change the time of day), then the image-based light once settled.
    if (skyT < 1) {
      const thirdBefore = Math.floor(skyT * 3);
      skyT = Math.min(1, skyT + rdt / skyDur);
      atmosphere.blend(skyFrom, skyTo, THREE.MathUtils.smoothstep(skyT, 0, 1), scene);
      // The sky's light is re-baked a third and two thirds of the way through too, not only at the end:
      // baked once, the whole change of light landed in one frame and the player went dark all at once
      // as evening came. (Not mid-cutscene: a re-bake can hitch a shot.)
      if (skyT < 1 && Math.floor(skyT * 3) > thirdBefore && !cutscenes.playing) atmosphere.buildEnvironment(renderer, scene);
      const dark = (s: AtmosphereState) => s === SKIES.night || s === SKIES.predawn;
      atmosphere.skyUniforms.uSunVisible.value = (dark(skyTo) ? (dark(skyFrom) ? 0 : 1 - skyT) : dark(skyFrom) ? skyT : 1) * atmosphere.sunHandover;
      renderer.toneMappingExposure = atmosphere.state.exposure * (previewBright ?? settings.brightness);
      if (skyT >= 1) {
        atmosphere.buildEnvironment(renderer, scene);
        atmosphere.apply(scene);
        if (mode === 'kart') kart.vehicle.setLights(night || skyTo === SKIES.dusk);
      }
    }

    // The weapon wheel: held open on foot (a tap of the touch button toggles it); let go to take the pick.
    const wheelOk = playing && mode === 'foot' && !lookAt;
    const held = input.held('inventory') || input.held('camera');
    if (!held) wheelShut = false;
    if (!wheelOk) {
      if (wheel.open) wheel.close();
    } else if (input.isTouch) {
      if (input.pressed('inventory')) {
        if (wheel.open) {
          wheel.close();
          sfx('close');
        } else {
          wheel.show(weaponId);
          sfx('open');
        }
      }
    } else if (wheel.open && (input.pressed('Escape') || input.pressed('MouseRight'))) {
      // Escape or right-click: closed, nothing changed (and it stays shut while the key is still down).
      wheel.close();
      wheelShut = true;
      sfx('back');
    } else if (held && !wheel.open && !wheelShut) {
      wheel.show(weaponId);
      sfx('open');
    } else if (!held && wheel.open) {
      const pick = wheel.hide();
      if (pick && (pick !== weaponId || (weaponById(pick).kind === 'melee' && !tscale.drawn) || (weaponById(pick).kind === 'gun' && !guns.drawn))) {
        sfx('select');
        void equip(pick, true);
      } else sfx('close');
    }
    if (wheelOk && wheel.open) {
      // Inside the wheel: the mouse wheel steps through the highlighted category, number keys pick one.
      if (input.pressed('nextWeapon') || input.pressed('prevWeapon')) wheel.cycle(input.pressed('nextWeapon') ? 1 : -1);
      for (let i = 0; i < CATEGORIES.length; i += 1) if (input.pressed(`weapon${i + 1}`)) wheel.pickCategory(i);
    } else if (wheelOk) {
      if (input.pressed('nextWeapon') || input.pressed('prevWeapon')) stepWeapon(input.pressed('nextWeapon') ? 1 : -1);
      // Number keys without the wheel: that category's weapon (again to step through it).
      for (let i = 0; i < CATEGORIES.length; i += 1) {
        if (!input.pressed(`weapon${i + 1}`)) continue;
        const pick = wheel.quickPick(i, weaponId);
        if (pick) {
          void equip(pick, true);
          wheel.peek(pick);
          sfx('hover');
        } else sfx('denied');
      }
    }

    // The T-scale reads the attack button and sets the body's heading, pace and arms for this frame.
    tscale.update(dt, input, playing && !lookAt && !wheel.open && !brawl.playerDown, mode === 'foot');
    // A gun in hand reads aim, fire and reload (H puts it away and brings it back).
    guns.update(dt, input, playing && !lookAt && !wheel.open && !brawl.playerDown, mode === 'foot');
    if (playing && mode === 'foot' && !wheel.open && input.pressed('holster')) guns.toggleHolster();
    guns.syncTargets(people, missions.meleeDrones(gunDrones), onPersonShot, onDroneShot);
    grenades.update(dt, input, playing && !lookAt && !wheel.open && !brawl.playerDown, mode === 'foot');
    cover.update(dt, input, playing && !lookAt && !wheel.open, mode === 'foot', tscale.busy);
    // Fists (empty hands): read after everything that lets go of the body when nothing is in hand.
    brawl.update(dt, input, playing && !lookAt && !wheel.open, mode === 'foot', weaponId === 'unarmed');
    tscale.hidden = mode !== 'foot';
    let exitPressed = false;
    let look = { x: 0, y: 0 };
    if (playing) {
      time += dt;
      look = input.consumeLook();
      if (wheel.open) {
        // The mouse picks on the wheel; the view holds still.
        wheel.steer(look.x, look.y);
        look = { x: 0, y: 0 };
      }
      if (mode === 'foot') {
        player.look(look.x, look.y);
        // (With the fists' guard up, jump is the dodge.)
        if (input.pressed('jump') && !brawl.takesJump) player.requestJump();
        if (input.pressed('KeyK')) summonKart();
      } else if (mode === 'race') {
        race.handleInput(input, dt);
      } else {
        const { exitRequested } = kart.handleInput(input, dt);
        exitPressed = exitRequested;
      }
      if (input.pressed('map')) openMap();
      if (input.pressed('KeyG') && mode !== 'race' && missions.kartAllowed() && (mode === 'foot' || Math.abs(kart.vehicle.phys.speed) < 1)) {
        state = 'menu';
        input.exitPointerLock();
        openGarage(play);
      }
      // Esc is handled through the pointer-lock release; P pauses directly.
      if (input.pressed('KeyP')) openPause();
      if (mode === 'foot') footing();
      acc += dt;
      // Kalki's velocity before this frame's steps: a crash is how much of it a hit takes away.
      const kv = kart.vehicle.phys.body.linvel();
      kartVPre.set(kv.x, kv.y, kv.z);
      let steps = 0;
      while (acc >= FIXED_DT && steps < 6) {
        player.update(FIXED_DT, input);
        // (Kalki is out of the physics world while a race is on: the player races a copy of it.)
        if (!kalkiStowed) kart.fixedUpdate(FIXED_DT);
        race.fixedUpdate(FIXED_DT);
        physics.step();
        acc -= FIXED_DT;
        steps += 1;
      }
      if (steps === 6) acc = 0;
      kart.postPhysics();
      race.postPhysics();
      physics.eventQueue.drainContactForceEvents((e) => {
        const f = e.totalForceMagnitude();
        // Go-karts knocking into each other and into things are the race's to handle.
        if (race.active && race.contact(e.collider1(), e.collider2(), f)) return;
        if (f > 2500) {
          const k = Math.min(1, f / 15000);
          audio.impact(k * 0.45, kart.position);
          kart.vehicle.shake = Math.max(kart.vehicle.shake, k);
          kartCrash(k);
        }
      });
    } else {
      input.consumeLook();
      if (!kart.occupied) kart.vehicle.phys.input = { throttle: 0, steer: 0, handbrake: true };
      // Physics is paused under a message or cutscene: stand still, don't run in place.
      if (mode === 'foot' && state === 'play') player.halt();
    }
    const alpha = acc / FIXED_DT;
    const adt = state === 'play' ? dt : 0;
    kart.update(adt, alpha, time);
    race.update(adt, rdt, alpha, playing);
    race.idle(adt, camera.position, player.renderPos);
    ui.setMiniRace(race.miniMap());
    if (mode === 'kart') kart.seatDriver(player, adt || 1e-3);
    else if (mode === 'race') race.seatPlayer(player, adt || 1e-3);
    else player.animate(adt, alpha, playerLook(adt));
    ui.setStamina(state === 'play' && mode === 'foot' ? player.stamina : null, player.winded);
    tscale.afterAnimate(adt, time);
    guns.afterFrame(adt, playing && mode === 'foot');
    grenades.afterAnimate(adt);
    kartAfterCrash(adt);
    grenades.updateHud(playing && mode === 'foot');
    explosions.update(adt, camera);
    blood.update(adt);
    bodyFx(adt);

    if (state !== 'title' && titleDip.style.opacity !== '0') titleDip.style.opacity = '0';
    if (state === 'title') {
      titleT += dt;
      titleCamera(titleT);
    } else if (mode === 'kart') {
      if (playing) {
        kart.vehicle.updateCamera(camera, dt, look, settings.mouseSensitivity);
        // A little speed: wider view as Kalki goes faster, more when boosting.
        const want = settings.fov + Math.min(10, kart.speedKmh * 0.12) + (kart.boosting || kart.turbo > 0 ? 9 : 0);
        camera.fov = THREE.MathUtils.damp(camera.fov, want, 4, dt);
        camera.updateProjectionMatrix();
      }
    } else if (mode === 'race') {
      // The race's own cameras: the grid sweep, the chase view, jump close-ups, the finish orbit.
      race.updateCamera(camera, rdt, look, settings.mouseSensitivity, settings.fov);
    } else {
      player.applyCamera(camera, dt);
    }
    // Cinematic cameras (intros, conversations, victory orbit) take over when running.
    cinema.update(rdt, camera);
    cutscenes.update(rdt, camera);
    scenes.update(rdt, camera);
    // The voice test (?voicetest=new or old): once the game is in play, its conversation plays (again on each reload).
    if (VOICE_TEST && state === 'play' && !voiceTestDone && !scenes.playing && !cutscenes.playing && !ui.modal && !cinema.playingShots) {
      voiceTestDone = true;
      missions.stop();
      void scenes.play(`test-voices-${VOICE_TEST}`, camera);
    }
    // The main gate's leaves swing toward where a cutscene (or the story) wants them.
    if (gateOpen !== gateTo) {
      const step = rdt * gateRate;
      gateOpen += THREE.MathUtils.clamp(gateTo - gateOpen, -step, step);
      world.gate.setOpen(gateOpen);
    }
    debug?.frame(now);
    document.body.classList.toggle('cq-cinematic', cinema.active || cutscenes.playing || scenes.playing);
    tarp.update(rdt);
    mud.update(rdt);
    bike.update(dt, camera);
    rover?.update(dt);
    dressing?.update(camera.position);
    // C8: the clock spinning through the night.
    if (clockT >= 0) {
      clockT += rdt;
      const f = Math.min(1, clockT / clockOver);
      const m = Math.round(clockFrom + (clockTo - clockFrom) * f * f * (3 - 2 * f)) % (24 * 60);
      if (m !== clockShown) {
        clockShown = m;
        const h = Math.floor(m / 60);
        clockH.textContent = HOURS[h % 12];
        clockM.textContent = MINS[m % 60];
        clockAp.textContent = h < 12 ? 'AM' : 'PM';
      }
      if (clockT > clockOver + 1.5) {
        clockT = -1;
        clockEl.classList.remove('on');
      }
    }
    // The drone cutting the Power House door: sparks from the tip of the cut.
    if (doorCut.obj.visible && Math.random() < 0.7) {
      sv.set((Math.random() - 0.5) * 3, 1 + Math.random() * 2.5, (Math.random() - 0.5) * 3);
      sparks.emit(doorCut.tip, sv, GOLD, 0.35 + Math.random() * 0.3, 9);
      if (Math.random() < 0.08) audio.play('cutting', doorCut.tip);
    }
    // "Look closer": keep the hotspot over the person's chest.
    if (lookAt) {
      lookV.set(lookAt.pos.x, lookAt.pos.y + 1.25, lookAt.pos.z).project(camera);
      lookEl.style.transform = `translate(${((lookV.x + 1) / 2) * window.innerWidth}px, ${((1 - lookV.y) / 2) * window.innerHeight}px)`;
    }
    // The sunrise clock (story 2): story time and minutes to spare, redrawn when either changes.
    if (STORY_VERSION === 2 && state === 'play') {
      const d = missions.def;
      const storyMin = d ? clockMinutes(d.clock) + Math.floor(missions.seconds / 6) : -1;
      if (storyMin !== shownStoryMin || profile.minutes !== shownMinutes) {
        shownStoryMin = storyMin;
        shownMinutes = profile.minutes;
        ui.setSunrise(d ? `${clockString(storyMin)} · ${V2_TEXT.clueUi.clock.replace('{min}', String(profile.minutes))}` : null, profile.minutes < 10);
      }
    }
    // Story 3: the same corner shows the countdown to Tech Fest and, apart from it, the mission's story clock.
    if (STORY_VERSION === 3 && state === 'play') {
      const d = missions.def;
      const storyMin = d && d.clock ? clockMinutes(d.clock) + Math.floor(missions.seconds / 6) : -1;
      const key = storyMin * 8 + stageNow();
      if (key !== shownStoryMin) {
        shownStoryMin = key;
        ui.setCountdown(countdownFor(stageNow()), storyMin >= 0 ? clockString(storyMin) : null);
      }
    }
    droneEyes.update(rdt, now / 1000);

    // ---------------------------------------------------------------- effects
    if (mode === 'kart' && playing) {
      const sp = Math.abs(kart.vehicle.phys.speed);
      const back = kart.backward();
      const contacts = kart.rearContacts();
      const lvl = kart.driftLevel;
      if (lvl > lastDrift) audio.play('driftCharge');
      lastDrift = lvl;
      if (kart.driftDir) {
        const colour = new THREE.Color(lvl >= 3 ? '#ff4ad8' : lvl >= 2 ? '#ff9a3c' : lvl >= 1 ? '#38c8ff' : '#fff2c0');
        for (const c of contacts) {
          if (Math.random() < (lvl ? 0.9 : 0.35)) sparks.emit(c, new THREE.Vector3(back.x * 3 + (Math.random() - 0.5) * 3, 1.5 + Math.random() * 2, back.z * 3 + (Math.random() - 0.5) * 3), colour, 0.35 + Math.random() * 0.25);
        }
      }
      for (const c of contacts) if (!kart.airborne) dust.emit(dt, c, back, sp * (kart.driftDir ? 1.6 : 1), kart.driftDir ? 'gravel' : kart.vehicle.phys.wheelSurface[2]);
      if (kart.boosting || kart.turbo > 0) {
        const ex = kart.vehicle.localToWorld(kart.parts.anchors.exhaust);
        sparks.emit(ex, back.clone().multiplyScalar(4).setY(0.6), new THREE.Color(kart.turbo > 0 ? '#9fe7ff' : '#ffb44a'), 0.3, 1);
      }
      ui.setSpeedLines(kart.boosting || kart.turbo > 0 ? 0.9 : THREE.MathUtils.clamp((kart.speedKmh - 48) / 40, 0, 0.35));
    } else {
      lastDrift = 0;
      ui.setSpeedLines(0);
    }
    sparks.update(dt);
    dust.update(dt);
    // Weather: the monsoon storm through the middle of the night, lightning and thunder with it.
    // A side activity keeps the weather of the mission it interrupted.
    const wid = missions.isSide ? MISSIONS[profile.current?.mission ?? profile.story]?.id : missions.def?.id;
    const weather = debugWeather ?? (state === 'title' ? 'clear' : wid ? WEATHER[wid] ?? 'clear' : 'clear');
    rain.level = weather === 'storm' ? 1 : weather === 'drizzle' ? 0.35 : 0;
    // A fading-clue step turns the drizzle into a downpour as it runs.
    if (missions.rainBoost > 0) rain.level = Math.max(rain.level, 0.35 + 0.65 * missions.rainBoost);
    // A cutscene easing the rain away (C8).
    if (rainCut >= 0) {
      rainCut += THREE.MathUtils.clamp(rainCutTo - rainCut, -rdt * rainCutRate, rdt * rainCutRate);
      rain.level = rainCut;
    }
    lightning.enabled = weather === 'storm' && !cinema.playingShots;
    rain.update(rdt, camera.position);
    sound.setRain(rain.level, rdt);
    const flash = lightning.update(rdt);
    ui.setFlash(flash);
    // Wet ground follows the rain slowly (it takes a while to dry).
    wet += (rain.level - wet) * Math.min(1, rdt * (rain.level > wet ? 0.35 : 0.08));
    world.setWet(wet, rain.level);
    // Night lighting: how dark it is, and campus power easing up to the story's level.
    const dark = THREE.MathUtils.clamp((3.05 - atmosphere.state.sunIntensity) / 1.7, 0, 1);
    // The survivor's outfit is near black: from dusk on he became a black cut-out against the lit campus.
    // (Raising envMapIntensity did nothing: with scene.environment three.js uses environmentIntensity.)
    // Character fill, sheen and dark-cloth lift, tinted by the sun or moon (character/characterLight.ts).
    characterLightForSky(dark, atmosphere.state.sunColor);
    // After dark the Annapurna range is a pale shape in the haze, not lit white snow: the near-white snow under
    // the moon came out as bright spikes. Thicker the cloudier the night (faint but there before a clear dawn).
    world.setBackdropHaze(dark * THREE.MathUtils.lerp(0.25, 0.75, atmosphere.state.cover));
    const powerStep = rdt * powerRate;
    powerShown += THREE.MathUtils.clamp(powerTo - powerShown, -powerStep, powerStep);
    // Every room has its lights on in the evening, until 10 PM by the story clock (the mission's, or the last one
    // seen when roaming); after that some rooms go dark and the rest dim, easing over a few seconds.
    if (missions.def?.clock) litClock = clockMinutes(missions.def.clock) + Math.floor(missions.seconds / 6);
    {
      const m = litClock < 0 ? 21 * 60 : ((litClock % 1440) + 1440) % 1440;
      const want = m >= 16 * 60 && m < 22 * 60 ? 1 : 0;
      evening += THREE.MathUtils.clamp(want - evening, -rdt / 3, rdt / 3);
    }
    // A story scene indoors with the power on: the rooms' lamps are on (people are in that room, whatever the hour).
    world.setLights(state === 'title' ? 0 : powerShown, Math.max(dark, glowMin), scenes.playing && scenes.get(scenes.currentId ?? '')?.room ? 1 : evening);
    // Sound follows the same night: birds by day, crickets, frogs and dogs after dark.
    audio.dusk = dark;
    audio.wet = wet;
    sound.updateAmbience(rdt, state === 'title' ? 0 : dark, rain.level, wet, state === 'play');
    // Story 3: the setup work heard on days 2 to 6, the fest crowd's murmur on day 7 (uneasy in the blackout), and
    // the work lights' pools with the campus power after dark. Worked out each frame, so nothing outlives a mission.
    if (festLife) {
      const live = state === 'play' && !cutscenes.playing && !ui.modal;
      if (live) festLife.update(rdt, focus(), (n, at) => audio.play(n, at, 0.55));
      const gate = crowdSpawned ? [{ x: GATE_ROAD[0][0], z: GATE_ROAD[0][1] }] : [];
      sound.updateFest(state === 'play' || cutscenes.playing ? festLife.crowdLevel(focus(), gate) : 0, powerShown < 0.5);
    }
    dressing?.setGlow(dark * powerShown);
    fireflies.amount = state === 'play' && weather !== 'storm' ? THREE.MathUtils.clamp((dark - 0.6) * 2.5, 0, 1) * (weather === 'drizzle' ? 0.4 : 1) : 0;
    fireflies.update(rdt, time, focus(), renderer.getPixelRatio());
    if (skyT >= 1) renderer.toneMappingExposure = (atmosphere.state.exposure + flash * 1.2) * (previewBright ?? settings.brightness);
    if (fireworks > 0) {
      fireworks -= rdt;
      if (Math.random() < rdt * 2.8) {
        const p = fireworkAt.clone().add(new THREE.Vector3((Math.random() - 0.5) * 40, (Math.random() - 0.5) * 10, (Math.random() - 0.5) * 40));
        sparks.burst(p, FIRE[Math.floor(Math.random() * FIRE.length)]);
        audio.impact(0.2, p);
      }
    }

    if (state === 'play') kartMeetsPeople();
    // What people keep clear of: the player on foot, and Kalki (three circles along it), parked or crawling.
    const obs = Person.obstacles;
    obs.length = 0;
    if (mode === 'foot') obs.push({ x: player.position.x, z: player.position.z, r: 0.4 });
    if (!kalkiStowed) {
      const kb = kart.vehicle.phys.basis();
      for (const s of [-1, 0, 1]) obs.push({ x: kart.position.x + kb.fx * s, z: kart.position.z + kb.fz * s, r: 0.95 });
    }
    for (const p of people) p.update(state === 'title' ? dt : adt, camera.position, state === 'play' ? focus() : null);
    // People's blows land on their clips' impact frames; the crowd gathers round a fight.
    brawl.afterPeople(adt);
    // The fight clips and sounds load in a quiet moment once play is under way (or at the first punch).
    if (state === 'play' && time > 25 && !brawlPreloaded) {
      brawlPreloaded = true;
      (window.requestIdleCallback ?? ((f: () => void) => window.setTimeout(f, 1)))(() => brawl.preload());
    }

    // Missions take E first; otherwise E gets in / out of Kalki.
    const f = focus();
    const interact = playing && input.pressed('interact');
    // A prompt set outside the missions (Kalki, Krishna Dai's gossip): it also feeds the phone's tap button below,
    // which otherwise only showed mission prompts, so phones had no way to act on these.
    let rovePrompt: string | null = null;
    missions.update(adt, playing, f, interact && mode === 'foot', mode === 'foot' ? kart.position : null, playing && mode === 'foot' && input.held('interact'));
    // Story 2: the long wait after mission 9, the shard riddles, and the stored boost charge.
    if (longWait && playing && missions.index < 0) {
      if (Math.hypot(f.x - exam.x, f.z - exam.z) < 8) {
        longWait = false;
        missions.roamGoal = null;
        void startMission(SUNRISE);
      } else if (!profile.clues.c13 && mode === 'foot' && !missions.promptText && !ui.modal && !gossiping) {
        // Decision 18: Krishna Dai tells the gossip if the player has not heard it yet.
        const k = missions.npcSpot('krishna');
        if (k && Math.hypot(f.x - k.pos.x, f.z - k.pos.z) < 3) {
          rovePrompt = V2_TEXT.longWait.krishnaPrompt;
          ui.setPrompt(rovePrompt);
          if (interact) {
            gossiping = true;
            const v = voiceOf('krishna');
            void ui.dialog(v.name, v.role, V2_TEXT.longWait.krishna, 'krishna').then(() => {
              clueBook?.find('c13', 'gold');
              gossiping = false;
            });
          }
        }
      }
    }
    riddles?.update(playing, !!missions.def, f, mode === 'kart');
    if (mode === 'kart' && profile.boostCharges > 0 && kart.boostUnlocked && kart.boost <= 0.02) {
      kart.boost = 1;
      profile.boostCharges -= 1;
      saveProfile(profile);
      ui.toast(V2_TEXT.interlude.boostUsed, 'good');
      audio.play('boost');
    }
    const busyTrial = race.active || (!!missions.stepDef && (missions.stepDef.kind === 'drive' || missions.stepDef.kind === 'chase'));
    extras.update(adt, playing, f, mode === 'kart', busyTrial);
    // The race's registration desk, in free roam: on foot, or stopped in Kalki beside it (whose E would otherwise get out).
    if (playing && !race.active && !missions.def && !missions.promptText && !gossiping && race.nearDesk(f, mode === 'kart' ? 6 : 2.6) && (mode === 'foot' || (mode === 'kart' && Math.abs(kart.vehicle.phys.speed) < 2))) {
      rovePrompt = 'Sign up for the Go-Kart Grand Prix';
      ui.setPrompt(rovePrompt);
      if (interact) {
        exitPressed = false;
        void registerRace();
      }
    }
    // Story 3: the Tech Fest challenge board (on foot, or stopped in Kalki beside it), and Krishna Dai's chat.
    if (FEST && festBoard && playing && !rovePrompt && !race.active && !missions.promptText && !gossiping && !ui.modal
      && Math.hypot(f.x - festBoard.x, f.z - festBoard.z) < (mode === 'kart' ? 6 : 3) && (mode === 'foot' || (mode === 'kart' && Math.abs(kart.vehicle.phys.speed) < 2))) {
      rovePrompt = FEST.text.menu.boardPrompt;
      ui.setPrompt(rovePrompt);
      if (interact) {
        exitPressed = false;
        void openFestMenu(play);
      }
    }
    if (FEST && playing && mode === 'foot' && !rovePrompt && !missions.promptText && !gossiping && !ui.modal && !castOf(missions.def).has('krishna')) {
      const k = missions.npcSpot('krishna');
      if (k && Math.hypot(f.x - k.pos.x, f.z - k.pos.z) < 3) {
        rovePrompt = FEST.krishna.prompt;
        ui.setPrompt(rovePrompt);
        if (interact) {
          gossiping = true;
          const v = voiceOf('krishna');
          const day = Math.min(FEST.krishna.days.length, Math.max(1, stageNow()));
          void ui.dialog(v.name, v.role, FEST.krishna.days[day - 1], 'krishna').then(() => {
            gossiping = false;
          });
        }
      }
    }
    if (playing && mode === 'foot' && !missions.promptText && !rovePrompt) {
      const door = kart.vehicle.driverDoorWorld();
      const near = Math.hypot(door.x - player.renderPos.x, door.z - player.renderPos.z) < 2.4 || kart.position.distanceTo(player.renderPos) < 2.2;
      if (near) {
        if (kart.locked) ui.setPrompt(KALKI_LOCKED);
        else {
          rovePrompt = 'Get in Kalki';
          ui.setPrompt(rovePrompt);
          // The same E must not also start Krishna Dai's gossip (checked above) and get in.
          if (interact && !gossiping) enterKart();
        }
      }
    }
    if (mode === 'race') ui.setPrompt(null);
    if (mode === 'kart') {
      if (!rovePrompt) ui.setPrompt(null);
      if (exitPressed) {
        if (Math.abs(kart.vehicle.phys.speed) < 3) exitKart();
        else ui.toast('Slow down to get out');
      }
    }

    if (state === 'play') {
      // Compass heading, degrees clockwise from north (-Z).
      const dir = camera.getWorldDirection(new THREE.Vector3());
      const heading = mode !== 'foot' ? ((Math.atan2(dir.x, -dir.z) * 180) / Math.PI + 360) % 360 : (((-player.yaw * 180) / Math.PI) % 360 + 360) % 360;
      const tg = missions.targets(kart.position);
      const trial = extras.trialTarget();
      ui.updateNav(f.x, f.z, heading, trial ?? tg.main, trial ? [] : [...tg.extra, ...raceMark()], extras.nearShards(f.x, f.z), mode === 'foot' && missions.kartAllowed() ? { x: kart.position.x, z: kart.position.z } : null);
      ui.setCallKart(playing && mode === 'foot' && missions.kartAllowed() && kart.position.distanceTo(player.renderPos) > 15);
      const rk = mode === 'race' ? race.playerKart : null;
      const kph = kart.vehicle.phys;
      // The dashboard: throttle and brake pedals, the revs and the gear (Kalki's, or the race buggy's).
      const kalkiDash = { throttle: Math.max(0, kph.input.throttle), brake: kph.braking || kph.input.handbrake ? 1 : 0, rpm: kph.rpm / kart.spec.redline, gear: kph.reversing ? 'R' : `G${kph.gear}` };
      ui.setSpeed(mode === 'kart' ? { kmh: kart.speedKmh, boost: kart.boost, boostOn: kart.boostUnlocked, boosting: kart.boosting || kart.turbo > 0, hint: kartHint(), drift: kart.driftDir ? kart.driftT : 0, driftLevel: kart.driftLevel, dash: kalkiDash }
        : rk && !race.replaying ? { kmh: rk.speedKmh, boost: rk.boost, boostOn: true, boosting: rk.boosting || rk.turbo > 0, hint: '<kbd>Shift</kbd> boost · <kbd>Space</kbd>+turn drift · <kbd>H</kbd> horn · <kbd>Hold R</kbd> reset', drift: rk.driftDir ? rk.driftT : 0, driftLevel: rk.driftLevel, dash: race.dash() ?? undefined }
        : null);
      touch?.update({
        mode: mode === 'foot' ? 'foot' : 'vehicle',
        prompt: missions.promptText ? { text: missions.promptText, progress: 0 } : rovePrompt ? { text: rovePrompt, progress: 0 } : null,
        radio: null, armed: !!guns.selected, drawn: guns.drawn, melee: !!tscale.weapon || grenades.selected, wheel: true, needsRecovery: (mode === 'kart' && kart.vehicle.needsRecovery) || (!!rk && rk.upsetT > 0.5), flashlight: false, lights: kart.vehicle.lightsOn,
        boost: (mode === 'kart' && kart.boostUnlocked) || mode === 'race',
      });
    }
    const ph = kart.vehicle.phys;
    // Messages, puzzles and cutscenes: the engine and the background noise step back.
    audio.duck(!!ui.modal || cutscenes.playing || scenes.playing);
    // The rivals' engines while a race is on (they fade out after it).
    sound.updateRivals(race.rivalSounds(camera.position), rdt);
    raceMusic.update(race.active ? race.mood() : null, rdt);
    if (storyMusic) {
      // What story 2 is doing, for its score: the act, the step, drones close by, a chase, lines and cutscenes.
      const sd = missions.stepDef;
      let near = Infinity;
      for (const d of missions.meleeDrones(nearDrones)) near = Math.min(near, d.obj.position.distanceTo(player.renderPos));
      storyMusic.update({
        playing: state === 'play',
        mission: missions.def && !missions.isSide ? missions.index : -1,
        waiting: !missions.def && !!missions.roamGoal,
        step: sd?.kind ?? null,
        chase: !!sd && (sd.kind === 'chase' || (sd.kind === 'drive' && !!sd.pursuer)),
        drone: near,
        alarm: missions.alarm,
        cutscene: cutscenes.playing ? cutscenes.currentId : scenes.playing ? 'scene' : null,
        talking: (ui.modal && !miniOn) || subs.showing,
        interlude: miniOn,
        minutes: missions.def ? profile.minutes : null,
        yield: race.active,
      }, rdt);
    }
    // One engine voice: Kalki's, or the player's race buggy while racing (the same engine).
    const rk = mode === 'race' ? race.playerKart : null;
    if (rk) {
      const rp = rk.vehicle.phys;
      sound.updateKart({
        on: true, speed: rp.speed, throttle: state === 'play' ? Math.abs(rk.input.throttle) : 0,
        drift: rk.driftDir || rk.spinT > 0 ? 1 : 0, airborne: rk.airborne, boosting: rk.boosting || rk.turbo > 0,
        surface: rp.wheelSurface[2], pos: rk.position,
      }, rdt);
    } else {
      sound.updateKart({
        on: ph.engineOn && mode === 'kart', speed: ph.speed, throttle: state === 'play' ? Math.abs(ph.input.throttle) : 0,
        drift: kart.driftDir ? 1 : 0, airborne: kart.airborne, boosting: kart.boosting || kart.turbo > 0,
        surface: ph.wheelSurface[2], pos: kart.position,
      }, rdt);
    }
    world.update(time, camera);
    atmosphere.update(dt, focus(), camera);
    // A cloud's shadow over the player dims the campus's sun (the landscape draws the shadows on the hills).
    if (landscape) {
      const f = focus();
      atmosphere.setCloudLight(landscape.sunThroughClouds(f.x, f.y, f.z, atmosphere.sunDir, rdt));
    }
    windUniforms.uTime.value = time + titleT;
    windUniforms.uGust.value = 0.45 + 0.35 * Math.sin(time * 0.21) * Math.sin(time * 0.077 + 1.3);
    windUniforms.uSunTrans.value.copy(atmosphere.sun.color).multiplyScalar(atmosphere.sun.intensity * 0.4);
    windUniforms.uSkyTrans.value.copy(atmosphere.state.horizon).multiplyScalar(atmosphere.state.envIntensity);
    audio.update(dt, camera, windUniforms.uGust.value, 0.25, []);
    // Camera punch on big moments: applied for this render only, so no camera rig sees it.
    punch = Math.max(0, punch - rdt * 4);
    const fov0 = camera.fov;
    if (punch > 0) {
      camera.fov = fov0 - punch * punch * 4;
      camera.updateProjectionMatrix();
    }
    // Camera shake, also for this render only.
    if (shakeT > 0) {
      shakeT = Math.max(0, shakeT - rdt);
      const k = shakeAmp * (shakeT / shakeLen) * 0.25;
      shakeOff.set(Math.sin(now * 0.071) * k, Math.sin(now * 0.093 + 1.3) * k, Math.sin(now * 0.057 + 2.1) * k);
      camera.position.add(shakeOff);
    }
    barks.update(rdt, camera);
    // The garage draws its workshop (with Kalki in it) instead of the world.
    if (garageStage.active) {
      garageStage.exposure = previewBright ?? settings.brightness;
      garageStage.update(rdt);
      garageStage.render();
    } else if (landscape) {
      // The campus in the near part of the depth buffer, the landscape and sky behind it (see himalaya.ts).
      landscape.update(camera, rdt, atmosphere.state.fogDensity, atmosphere.state.cover, atmosphere.state.sunIntensity * atmosphere.sunHandover, atmosphere.state.envIntensity);
      landscape.split.begin();
      try {
        renderer.render(scene, camera);
      } finally {
        landscape.split.end();
      }
    } else renderer.render(scene, camera);
    if (shakeT > 0 || shakeOff.x !== 0) {
      camera.position.sub(shakeOff);
      if (shakeT === 0) shakeOff.set(0, 0, 0);
    }
    if (punch > 0) {
      camera.fov = fov0;
      camera.updateProjectionMatrix();
    }
    input.endFrame();
  };
  requestAnimationFrame(loop);
  (window as unknown as { __ready: boolean }).__ready = true;
}

boot().catch((err: unknown) => {
  console.error(err);
  loading.fail(`Failed to start: ${err instanceof Error ? err.message : String(err)}`);
  (window as unknown as { __error: string }).__error = String(err);
});
