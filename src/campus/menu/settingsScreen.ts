// Settings: display, graphics, audio and gameplay. Every row is a real setting (core/settings.ts) the game
// reads. Changes are a draft until Apply; volumes and brightness are heard and seen while you change them,
// and Cancel puts them back. The graphics rows rebuild the world, so applying one of them asks to restart.

import { desktop } from '../../desktop.ts';
import { DEFAULTS, PRESETS, SHADOW_LEVELS, detectQuality, presetShadows, resolvePreset, saveSettings, type GraphicsCustom, type Quality, type Settings, type ShadowQuality } from '../../core/settings.ts';
import { confirmBox, el, esc, hint, isBack, isDown, isLeft, isRight, isUp, tabs, type MenuHost, type Sfx } from './kit.ts';

export interface SettingsDeps {
  /** The live settings (updated on Apply). */
  settings: Settings;
  /** What the world was built with (to tell when Apply needs a restart). */
  built: { quality: Quality; graphics: GraphicsCustom };
  /** Applies everything that can change without a restart. */
  apply: (s: Settings) => void;
  /** Live preview while editing (volumes, brightness). */
  preview: (s: Settings) => void;
  /** Restarts the game (after saving progress). */
  restart: () => void;
  onBack: () => void;
  /** The fest demo: no graphics changes (each player starts the same). */
  noGraphics?: boolean;
}

type Opt = { v: string | number | boolean; label: string };
interface Row {
  id: string;
  label: string;
  desc: string;
  restart?: boolean;
  slider?: { min: number; max: number; step: number; fmt: (v: number) => string };
  opts?: (d: Settings) => Opt[];
  get: (d: Settings) => string | number | boolean;
  set: (d: Settings, v: string | number | boolean) => void;
  /** Applies on change (not a draft): the fullscreen toggle. */
  instant?: boolean;
  hidden?: boolean;
}

const pct = (v: number) => `${Math.round(v * 100)}%`;
const QUALITY_NAME: Record<Quality, string> = { low: 'Low', medium: 'Medium', high: 'High' };
const RESTART_KEYS: (keyof GraphicsCustom)[] = ['antialias', 'shadows', 'textures', 'density', 'grading'];

/** Sets or clears a graphics override (cleared when it matches the preset, so "Custom" means something). */
function setOverride<K extends keyof GraphicsCustom>(d: Settings, k: K, v: GraphicsCustom[K], presetValue: GraphicsCustom[K]): void {
  d.graphics = { ...d.graphics };
  if (v === presetValue) delete d.graphics[k];
  else d.graphics[k] = v;
}

function isCustom(d: Settings): boolean {
  return RESTART_KEYS.some((k) => d.graphics[k] !== undefined);
}

function rows(noGraphics: boolean): { tab: string; rows: Row[] }[] {
  const preset = (d: Settings) => PRESETS[d.quality];
  const fsOk = !!document.fullscreenEnabled;
  return [
    {
      tab: 'Display',
      rows: [
        desktop
          ? {
            // The desktop app: its own window, full screen (the whole monitor) or windowed; Esc stays the game's
            // pause key. F11 and Alt+Enter switch too on Windows, Ctrl+Cmd+F on a Mac.
            id: 'window', label: 'Window mode', desc: desktop.mac
              ? 'Fullscreen covers the whole display; Windowed can be moved and resized. Ctrl+Cmd+F or the green window button switches at any time.'
              : 'Fullscreen covers the whole monitor (borderless); Windowed can be moved, resized and maximised. F11 or Alt+Enter switches at any time.',
            opts: () => [{ v: false, label: 'Windowed' }, { v: true, label: 'Fullscreen' }],
            get: () => desktop?.isFullscreen() ?? false, instant: true,
            set: (_d, v) => desktop?.setFullscreen(v as boolean),
          }
          : {
            id: 'window', label: 'Window mode', desc: 'Fill the whole screen, or play in the browser window. Esc leaves full screen too (the browser asks for it).',
            opts: () => [{ v: false, label: 'Windowed' }, { v: true, label: 'Fullscreen' }],
            get: () => !!document.fullscreenElement, instant: true, hidden: !fsOk,
            set: (_d, v) => {
              if (v) void document.documentElement.requestFullscreen?.().catch(() => undefined);
              else if (document.fullscreenElement) void document.exitFullscreen().catch(() => undefined);
            },
          },
        {
          id: 'res', label: 'Render resolution', desc: 'How many pixels the 3D view draws, against your screen\'s. Lower is smoother on a laptop. When frames run slow the game also lowers it by itself for a while.',
          opts: () => [0.5, 0.6, 0.75, 0.85, 1, 1.25, 1.5].map((v) => ({ v, label: pct(v) })),
          get: (d) => d.graphics.renderScale ?? preset(d).pixelRatio,
          set: (d, v) => setOverride(d, 'renderScale', v as number, preset(d).pixelRatio),
          hidden: noGraphics,
        },
        {
          id: 'fps', label: 'Frame rate limit', desc: 'Caps frames per second to save battery and heat. While a cap is on, the automatic resolution drop waits.',
          opts: () => [{ v: 0, label: 'Display rate' }, { v: 120, label: '120 fps' }, { v: 60, label: '60 fps' }, { v: 30, label: '30 fps' }],
          get: (d) => d.fpsCap, set: (d, v) => (d.fpsCap = v as number),
        },
        {
          id: 'bright', label: 'Brightness', desc: 'The exposure of the whole scene, day and night.',
          slider: { min: 0.7, max: 1.3, step: 0.05, fmt: pct }, get: (d) => d.brightness, set: (d, v) => (d.brightness = v as number),
        },
        {
          id: 'quality', label: 'Graphics quality', restart: true, hidden: noGraphics,
          desc: 'A preset for everything on the Graphics tab. Low suits integrated graphics and phones, Medium most laptops, High a gaming GPU.',
          opts: (d) => [...(['low', 'medium', 'high'] as Quality[]).map((q) => ({ v: q, label: QUALITY_NAME[q] })), ...(isCustom(d) ? [{ v: 'custom', label: 'Custom' }] : [])],
          get: (d) => (isCustom(d) ? 'custom' : d.quality),
          set: (d, v) => {
            if (v === 'custom') return;
            d.quality = v as Quality;
            d.graphics = {};
          },
        },
      ],
    },
    {
      tab: 'Graphics',
      rows: noGraphics ? [] : [
        {
          id: 'tex', label: 'Texture quality', restart: true, desc: 'Reduced keeps every texture at 512 pixels or less: less graphics memory, softer surfaces up close.',
          opts: () => [{ v: 'reduced', label: 'Reduced' }, { v: 'full', label: 'Full' }],
          get: (d) => d.graphics.textures ?? (preset(d).textureSize < 1024 ? 'reduced' : 'full'),
          set: (d, v) => setOverride(d, 'textures', v as 'full' | 'reduced', preset(d).textureSize < 1024 ? 'reduced' : 'full'),
        },
        {
          id: 'shadow', label: 'Shadow quality', restart: true, desc: `Shadow detail and how far shadows reach (Low ${SHADOW_LEVELS.low.range} m, Medium ${SHADOW_LEVELS.medium.range} m, High ${SHADOW_LEVELS.high.range} m). Off is the fastest.`,
          opts: () => (['off', 'low', 'medium', 'high'] as ShadowQuality[]).map((v) => ({ v, label: v === 'off' ? 'Off' : QUALITY_NAME[v] })),
          get: (d) => d.graphics.shadows ?? presetShadows(preset(d)),
          set: (d, v) => setOverride(d, 'shadows', v as ShadowQuality, presetShadows(preset(d))),
        },
        {
          id: 'aa', label: 'Anti-aliasing', restart: true, desc: 'Smooths jagged edges on roofs, poles and leaves (multisampling). Phones keep it on.',
          opts: () => [{ v: false, label: 'Off' }, { v: true, label: 'MSAA' }],
          get: (d) => d.graphics.antialias ?? preset(d).antialias, set: (d, v) => setOverride(d, 'antialias', v as boolean, preset(d).antialias),
        },
        {
          id: 'density', label: 'Detail density', restart: true, desc: 'How many trees, bushes and people fill the campus. The biggest cost after shadows.',
          opts: () => [{ v: 0.62, label: 'Low' }, { v: 0.85, label: 'Medium' }, { v: 1, label: 'High' }],
          get: (d) => d.graphics.density ?? preset(d).vegetationDensity, set: (d, v) => setOverride(d, 'density', v as number, preset(d).vegetationDensity),
        },
        {
          id: 'grade', label: 'Post-processing', restart: true, desc: 'The film-like colour grade on the final image. Phones keep it on.',
          opts: () => [{ v: false, label: 'Off' }, { v: true, label: 'Colour grade' }],
          get: (d) => d.graphics.grading ?? preset(d).grading, set: (d, v) => setOverride(d, 'grading', v as boolean, preset(d).grading),
        },
      ],
    },
    {
      tab: 'Audio',
      rows: [
        { id: 'master', label: 'Master volume', desc: 'Everything.', slider: { min: 0, max: 1, step: 0.05, fmt: pct }, get: (d) => d.masterVolume, set: (d, v) => (d.masterVolume = v as number) },
        { id: 'music', label: 'Music', desc: 'The music under the menus and in the garage, and the score of the Go-Kart Grand Prix. (Walking and driving round campus have no music: the campus has its own sound.)', slider: { min: 0, max: 1, step: 0.05, fmt: pct }, get: (d) => d.musicVolume, set: (d, v) => (d.musicVolume = v as number) },
        { id: 'sfx', label: 'Sound effects', desc: 'Footsteps, the T-scale, impacts, pick-ups, voices in conversations and the interface clicks.', slider: { min: 0, max: 1, step: 0.05, fmt: pct }, get: (d) => d.sfxVolume, set: (d, v) => (d.sfxVolume = v as number) },
        { id: 'amb', label: 'Ambience', desc: 'Rain, thunder, wind, crickets and the town; in the menus, the road beyond the wall and the workshop.', slider: { min: 0, max: 1, step: 0.05, fmt: pct }, get: (d) => d.ambienceVolume, set: (d, v) => (d.ambienceVolume = v as number) },
        { id: 'veh', label: 'Vehicles', desc: 'Kalki\'s engine, tyres and wind, the motorbike, and the rivals in the Grand Prix.', slider: { min: 0, max: 1, step: 0.05, fmt: pct }, get: (d) => d.vehicleVolume, set: (d, v) => (d.vehicleVolume = v as number) },
        { id: 'voice', label: 'Character voices', desc: 'The story\'s conversations, radio calls and cutscene lines read aloud, each character in a voice of their own (recorded voices in Blackout at WRC; your browser\'s speech voices in the other stories). 0% turns them off.', slider: { min: 0, max: 1, step: 0.05, fmt: (v) => (v <= 0 ? 'Off' : pct(v)) }, get: (d) => d.voiceVolume, set: (d, v) => (d.voiceVolume = v as number) },
      ],
    },
    {
      tab: 'Gameplay',
      rows: [
        { id: 'sens', label: 'Mouse sensitivity', desc: 'How far the camera turns for a move of the mouse (and a drag on a touch screen).', slider: { min: 0.2, max: 3, step: 0.05, fmt: (v) => `${v.toFixed(2)}×` }, get: (d) => d.mouseSensitivity, set: (d, v) => (d.mouseSensitivity = v as number) },
        { id: 'pad', label: 'Controller look speed', desc: 'How fast the right stick turns the camera.', slider: { min: 0.5, max: 2, step: 0.05, fmt: (v) => `${v.toFixed(2)}×` }, get: (d) => d.padLook, set: (d, v) => (d.padLook = v as number) },
        { id: 'invert', label: 'Invert Y axis', desc: 'On foot: pushing the mouse (or stick) up looks down.', opts: () => [{ v: false, label: 'Off' }, { v: true, label: 'On' }], get: (d) => d.invertY, set: (d, v) => (d.invertY = v as boolean) },
        { id: 'fov', label: 'Field of view', desc: 'How much of the world the camera takes in. Kalki widens it further with speed and boost.', slider: { min: 55, max: 90, step: 1, fmt: (v) => `${Math.round(v)}°` }, get: (d) => d.fov, set: (d, v) => (d.fov = v as number) },
        { id: 'shake', label: 'Camera shake', desc: 'How much the view jolts on hard landings, impacts and explosions, and drifts at a full sprint. 0% keeps it steady.', slider: { min: 0, max: 1, step: 0.05, fmt: (v) => (v <= 0 ? 'Off' : pct(v)) }, get: (d) => d.cameraShake ?? 1, set: (d, v) => (d.cameraShake = v as number) },
        { id: 'slowmo', label: 'Slow motion', desc: 'A beat of slow motion on big moments (a heavy blow, a crash, a near miss) and a split-second pause on hard impacts.', opts: () => [{ v: true, label: 'On' }, { v: false, label: 'Off' }], get: (d) => d.slowMotion ?? true, set: (d, v) => (d.slowMotion = v as boolean) },
      ],
    },
  ];
}

const clone = (s: Settings): Settings => ({ ...s, graphics: { ...s.graphics } });
const needsRestart = (s: Settings, built: SettingsDeps['built']) => {
  const a = resolvePreset({ ...s });
  const b = resolvePreset({ ...s, quality: built.quality, graphics: built.graphics });
  return a.antialias !== b.antialias || a.shadows !== b.shadows || a.shadowMapSize !== b.shadowMapSize || a.textureSize !== b.textureSize || a.vegetationDensity !== b.vegetationDensity || a.grading !== b.grading;
};

export function settingsScreen(host: MenuHost, sfx: Sfx, d: SettingsDeps): void {
  const ov = host.open('m-ov');
  const shell = el('div', 'm-shell');
  const live = d.settings;
  let draft = clone(live);
  const groups = rows(!!d.noGraphics).filter((g) => g.rows.some((r) => !r.hidden));
  const head = el('div', 'm-head', '<div><div class="m-eyebrow">Options</div><h1 class="m-h1">Settings</h1><p class="m-sub">Display, graphics, audio and gameplay.</p></div>');
  const body = el('div', 'm-body');
  const grid = el('div', 'm-set');
  const list = el('div', 'm-set__rows');
  const desc = el('div', 'm-desc');
  grid.append(list, desc);
  body.append(grid);
  let rowEls: { r: Row; el: HTMLElement; paint: () => void }[] = [];

  const value = (r: Row, s: Settings) => r.get(s);
  const dirty = () => groups.some((g) => g.rows.some((r) => !r.instant && value(r, draft) !== value(r, live)));
  const describe = (r: Row) => {
    desc.innerHTML = `<h3>${esc(r.label)}</h3><p>${esc(r.desc)}</p>${r.restart ? '<p class="warn">Applying this restarts the game to rebuild the world. Your progress is saved first.</p>' : ''}`;
  };

  const change = (r: Row, v: string | number | boolean, sound = true) => {
    const before = value(r, draft);
    r.set(draft, v);
    if (value(r, draft) === before && !r.instant) return;
    if (sound) sfx('adjust');
    d.preview(draft);
    for (const x of rowEls) x.paint();
  };

  const build = (gi: number) => {
    list.innerHTML = '';
    rowEls = [];
    let n = 0;
    for (const r of groups[gi].rows) {
      if (r.hidden) continue;
      const row = el('div', 'm-row');
      row.tabIndex = 0;
      row.style.setProperty('--i', String(n++));
      const label = el('div', 'm-row__l', `${esc(r.label)}${r.restart ? '<small>Restart</small>' : ''}`);
      const ctl = el('div', 'm-row__c');
      row.append(label, ctl);
      let paint: () => void;
      if (r.slider) {
        const sl = r.slider;
        const track = el('div', 'm-slider', '<i></i><b></b>');
        const val = el('div', 'm-val');
        ctl.append(track, val);
        paint = () => {
          const v = value(r, draft) as number;
          track.style.setProperty('--f', String((v - sl.min) / (sl.max - sl.min)));
          val.textContent = sl.fmt(v);
          row.classList.toggle('dirty', v !== value(r, live));
        };
        const fromX = (x: number) => {
          const b = track.getBoundingClientRect();
          const f = Math.max(0, Math.min(1, (x - b.left) / b.width));
          const v = Math.round((sl.min + f * (sl.max - sl.min)) / sl.step) * sl.step;
          change(r, Number(Math.max(sl.min, Math.min(sl.max, v)).toFixed(4)));
        };
        track.addEventListener('pointerdown', (e) => {
          track.setPointerCapture(e.pointerId);
          row.focus({ preventScroll: true });
          fromX(e.clientX);
        });
        track.addEventListener('pointermove', (e) => {
          if (track.hasPointerCapture(e.pointerId)) fromX(e.clientX);
        });
        (row as unknown as { step: (dir: number) => void }).step = (dir) => {
          const v = value(r, draft) as number;
          change(r, Number(Math.max(sl.min, Math.min(sl.max, v + dir * sl.step)).toFixed(4)));
        };
      } else {
        const pick = el('div', 'm-pick');
        const prev = el('button', 'm-pick__arr', '‹');
        const next = el('button', 'm-pick__arr', '›');
        prev.type = next.type = 'button';
        prev.tabIndex = next.tabIndex = -1;
        const mid = el('div', '', '<div class="m-pick__v"></div><div class="m-pick__dots"></div>');
        pick.append(prev, mid, next);
        ctl.append(pick);
        const step = (dir: number) => {
          const opts = r.opts!(draft).filter((o) => o.v !== 'custom');
          const cur = value(r, r.instant ? live : draft);
          let i = opts.findIndex((o) => o.v === cur);
          if (i < 0) i = dir > 0 ? -1 : opts.length;
          const o = opts[Math.max(0, Math.min(opts.length - 1, i + dir))];
          if (o.v === cur) return;
          if (r.instant) {
            r.set(draft, o.v);
            sfx('adjust');
            window.setTimeout(paint, 250);
          } else change(r, o.v);
        };
        prev.onclick = () => {
          row.focus({ preventScroll: true });
          step(-1);
        };
        next.onclick = () => {
          row.focus({ preventScroll: true });
          step(1);
        };
        paint = () => {
          const opts = r.opts!(draft);
          const cur = value(r, r.instant ? live : draft);
          const o = opts.find((x) => x.v === cur);
          (mid.firstElementChild as HTMLElement).textContent = o?.label ?? String(cur);
          (mid.lastElementChild as HTMLElement).innerHTML = opts.filter((x) => x.v !== 'custom').map((x) => `<i class="${x.v === cur ? 'on' : ''}"></i>`).join('');
          row.classList.toggle('dirty', !r.instant && cur !== value(r, live));
        };
        (row as unknown as { step: (dir: number) => void }).step = step;
      }
      row.addEventListener('mouseenter', () => row.focus({ preventScroll: true }));
      row.addEventListener('focus', () => {
        describe(r);
        sfx('hover');
      });
      paint();
      list.append(row);
      rowEls.push({ r, el: row, paint });
    }
    rowEls[0]?.el.focus({ preventScroll: true });
    if (rowEls[0]) describe(rowEls[0].r);
  };

  const t = tabs(groups.map((g) => g.tab), 0, sfx, (i) => build(i));
  const top = el('div');
  top.append(head, t.el);

  const applyNow = async () => {
    const restart = needsRestart(draft, d.built);
    Object.assign(live, clone(draft));
    saveSettings(live);
    d.apply(live);
    for (const x of rowEls) x.paint();
    sfx('confirm');
    if (restart) {
      const ok = await confirmBox(host, sfx, { title: 'Restart now?', body: 'The new graphics settings rebuild the world, so the game restarts. Your progress is saved first. Choose Later to keep playing: they apply the next time the game starts.', confirm: 'Restart', cancel: 'Later' });
      if (ok === true) d.restart();
    }
  };
  const leave = async () => {
    if (dirty()) {
      const r = await confirmBox(host, sfx, { title: 'Apply changes?', body: 'Some settings were changed but not applied.', confirm: 'Apply', alt: 'Discard', cancel: 'Keep editing' });
      if (r === false) return;
      if (r === true) await applyNow();
      else d.preview(live);
    }
    sfx('back');
    d.onBack();
  };

  const foot = el('div', 'm-foot', `<div class="m-hints">${hint(['Q', 'E'], 'Tab')}${hint(['↑', '↓'], 'Setting')}${hint(['←', '→'], 'Change')}${hint(['Esc'], 'Back')}</div>`);
  const acts = el('div', 'm-acts');
  const mk = (label: string, cls: string, run: () => void) => {
    const b = el('button', `m-btn ${cls}`, esc(label));
    b.type = 'button';
    b.onclick = run;
    acts.append(b);
    return b;
  };
  mk('Reset to defaults', '', async () => {
    const ok = await confirmBox(host, sfx, { title: 'Reset to defaults?', body: 'Every setting goes back to how the game first starts (graphics to the level picked for this device). Nothing changes until you apply.', confirm: 'Reset' });
    if (ok !== true) return;
    draft = { ...clone(DEFAULTS), quality: detectQuality() };
    d.preview(draft);
    build(t.get());
  });
  mk('Back', '', () => void leave());
  mk('Apply', 'm-btn--amber', () => void applyNow());
  foot.append(acts);
  shell.append(top, body, foot);
  ov.append(shell);
  build(0);

  host.keyHandler = (e) => {
    const f = document.activeElement as HTMLElement | null;
    if (isBack(e)) {
      if (e.repeat) return;
      e.preventDefault();
      void leave();
    } else if (e.code === 'KeyQ' || e.code === 'KeyE') {
      if (e.repeat) return;
      e.preventDefault();
      t.step(e.code === 'KeyQ' ? -1 : 1);
    } else if (isUp(e) || isDown(e)) {
      e.preventDefault();
      const i = rowEls.findIndex((x) => x.el === f);
      const n = rowEls[i < 0 ? 0 : Math.max(0, Math.min(rowEls.length - 1, i + (isUp(e) ? -1 : 1)))];
      n?.el.focus();
    } else if ((isLeft(e) || isRight(e)) && f?.classList.contains('m-row')) {
      e.preventDefault();
      (f as unknown as { step: (dir: number) => void }).step(isLeft(e) ? -1 : 1);
    } else if (e.code === 'Enter' && f?.classList.contains('m-row')) {
      e.preventDefault();
      void applyNow();
    }
  };
}
