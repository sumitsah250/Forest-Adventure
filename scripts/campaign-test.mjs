// Story 3's seven-day campaign, tested in the real game (headless Chrome, its own Vite server on port 5197):
//
//   node scripts/campaign-test.mjs
//
// Each case starts a fresh browser context with a given save in localStorage and drives the game's own flows
// (mission complete, Continue, the missions it unlocks, a failure and retry, page reloads) through the test hooks
// on window.__campus. Cases: new game start; Day 1 completion and its transition; every chapter transition
// (days 2-7: countdown, dressing, banner, crowd); a failed mission retried without duplicate evidence or rewards;
// evidence surviving a reload; save/reload mid-chapter; save/reload after a chapter's last mission; Day 7 locked
// until days 1-6 are done; campaign completion and free roam; an old save without a campaign record (migrated,
// side progress untouched); story 2 on the same save (its progress and story 3's both kept); the optional Tech Fest
// activities (started mid-mission, cleared, replayed, left, failed, reloaded: the main mission never moves); fest
// passes, the fest sprint and the board's list; and campus life (who is about each day, and nowhere they should not be).
// Exits 1 if any check fails.

import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = await import('file:///' + join(root, 'node_modules/playwright-core/index.mjs').replace(/\\/g, '/'));
const KEY = 'campus-blackout-profile-v1';
const port = 5197;
const server = await new Promise((res, rej) => {
  const p = spawn(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), '--port', String(port), '--strictPort'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  p.stdout.on('data', (d) => /Local:|ready in/i.test(d.toString()) && res(p));
  p.on('exit', (c) => rej(new Error('vite ' + c)));
});
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find((p) => existsSync(p));
const launch = () => chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
/** Run only some cases: CASES=new,days,fail,mid,after,lock,end,dress,side,fest,life,order,checkpoint,evidence,board,day7,old (default: all). */
const only = (process.env.CASES ?? '').split(',').filter(Boolean);
const want = (c) => !only.length || only.includes(c);

const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok });
  console.log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `  (${detail})` : ''}`);
};

/** A save as the game writes it, on story 3, with side progress worth protecting. */
function save(over = {}) {
  return {
    version: 1, story: 0, current: null, stars: {}, best: {}, splits: {}, coins: 1234, xp: 900, unlocks: [],
    upgrades: { engine: 2, grip: 1, boost: 0 }, paint: 'monsoon', paints: ['crimson', 'monsoon'], shards: [3, 7, 12],
    trialBest: 58.4, raceBest: 131.2, raceWins: 2, daily: { last: '2026-11-30', streak: 4 },
    stats: { missions: 9, seconds: 3600, answered: 3, correct: 2, turbos: 5, jumps: 4, coinsGrabbed: 40, bestCombo: 6, closeCalls: 3 },
    bonus: {}, goals: { day: '', list: [] }, badges: ['firstMission'], storyVersion: 3, parked: {}, name: 'Test Player', roll: 'PAS078BCT001',
    clues: {}, minutes: 30, radioLog: [], choices: {}, played: {}, scout: null, boostCharges: 0, riddles: [2, 5], riddleActive: null, bugDay: '', passes: [1, 4],
    ...over,
  };
}
/**
 * Side progress that the campaign must never change. (The game itself may change `daily`, the chiya reward claimed on
 * load, and add badges as they are earned: badges are checked to only grow.)
 */
const SIDE = ['upgrades', 'paint', 'paints', 'shards', 'trialBest', 'raceBest', 'raceWins', 'riddles', 'passes', 'name', 'roll'];
const side = (p) => JSON.stringify(SIDE.map((k) => p[k])) + (save().badges.every((b) => p.badges.includes(b)) ? '' : ' badges lost');
const sideDiff = (a, b) => SIDE.filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k])).map((k) => `${k}: ${JSON.stringify(b[k])} -> ${JSON.stringify(a[k])}`).join('; ');

/** Opens the game with `profile` saved (null: a clean browser) on `story`, and waits for the main menu. */
async function boot(profile, story = 3) {
  // Each case in its own browser: a game session is heavy, and a GPU process that has hosted many ends up crashing.
  const browser = await launch();
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const close = context.close.bind(context);
  context.close = async () => { await close().catch(() => {}); await browser.close().catch(() => {}); };
  await context.addInitScript(([key, value, s]) => {
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1');
      localStorage.clear();
      if (value) localStorage.setItem(key, value);
      localStorage.setItem('campus-story-choice', s);
    }
  }, [KEY, profile ? JSON.stringify(profile) : null, String(story)]);
  const page = await context.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('crash', () => console.log('  (the page crashed)'));
  page.on('console', (m) => { if (m.type() === 'error') console.log(`  [console] ${m.text().slice(0, 200)}`); });
  await open(page, story);
  return { context, page, errors };
}
async function open(page, story = 3) {
  await page.goto(`http://localhost:${port}/campus.html?test&quality=low&story=${story}`, { waitUntil: 'commit', timeout: 240000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 240000 });
  await page.waitForSelector('form.cq-name, .m-mi', { timeout: 60000 });
  if (await page.$('form.cq-name')) {
    const inputs = await page.$$('form.cq-name input');
    await inputs[0].fill('Test Player');
    if (inputs[1]) await inputs[1].fill('PAS078BCT001');
    await page.click('form.cq-name button[type=submit], form.cq-name .cq-btn');
    await page.waitForSelector('.m-mi', { timeout: 60000 });
  }
  await page.waitForTimeout(400);
}
const state = (page) => page.evaluate(() => {
  const c = window.__campus;
  const cs = c.cutscenes;
  const playingId = cs.playing ? Object.keys(cs.defs).find((k) => cs.defs[k] === cs.def) ?? '?' : null;
  return {
    campaign: c.campaign ? JSON.parse(JSON.stringify(c.campaign)) : null,
    story: c.profile.story, current: c.profile.current, mission: c.missions.def?.id ?? null, step: c.missions.step,
    hud: document.querySelector('.cq-sunrise')?.textContent ?? '', hudShown: document.querySelector('.cq-sunrise')?.style.display !== 'none',
    stage: c.dressing?.stage ?? 0, banner: c.scene.children.some((o) => o.name === 'fest-banner' ? o.visible : false), cut: playingId,
    clues: { ...c.profile.clues }, coins: c.profile.coins, people: c.people.length,
    dlg: !!document.querySelector('.cq-dialog, .cq-message, .cq-quiz, .cq-complete'),
    busy: c.missions.busy, cine: c.cinema.playingShots, kind: c.missions.stepDef?.kind ?? null,
    ok: c.sideOk ? c.sideOk() : null, side: c.missions.isSide, stats: c.profile.stats.missions,
    profile: JSON.parse(JSON.stringify(c.profile)),
  };
});
/** Presses through dialogs, cutscenes and the mission-complete card until `until(state)` holds (or the time runs out). */
async function drive(page, until, ms = 60000, seen = []) {
  const t0 = Date.now();
  while (Date.now() - t0 < ms) {
    const s = await state(page);
    if (s.cut && !seen.includes(s.cut)) seen.push(s.cut);
    if (until(s)) return s;
    await page.evaluate(() => {
      const c = window.__campus;
      if (c.cutscenes.playing) c.cutscenes.skip();
    });
    if (await page.$('.cq-complete')) await page.keyboard.press('KeyE');
    else if (await page.$('.cq-dialog, .cq-message')) await page.keyboard.press('KeyE');
    const ov = await page.$('.cq-overlay--click');
    if (ov) await ov.click().catch(() => {});
    await page.waitForTimeout(250);
  }
  return state(page);
}
/** Finishes the mission in progress through the runner's own completion (rewards, afterMission, what follows). */
/**
 * Ends the mission in progress the way its last step would (the runner's complete: rewards, then afterMission and
 * what follows), at a quiet moment: no dialog, cutscene or intro running, and a step that is not itself a dialog.
 * (Ending it mid-dialog is something play never does, and tangles two dialogs.)
 */
const QUIET = ['goto', 'collect', 'stealth', 'kart', 'hold', 'puzzle', 'chase', 'drive', 'talk', 'choose'];
async function finish(page) {
  await drive(page, (x) => x.mission !== null && !x.cut && !x.cine && !x.dlg && !x.busy && QUIET.includes(x.kind), 90000);
  await page.evaluate(() => { void window.__campus.missions.complete(); });
}
/** Presses a confirm box's OK in play (a DOM click: the game loop keeps Playwright's visibility wait from settling). */
const confirm = (page) => page.evaluate(() => document.querySelector('.m-dlg .m-btn--amber')?.click());
const startMission = (page, i, step = 0, replay = false) => page.evaluate(([a, b, r]) => { void window.__campus.startMission(a, b, r); }, [i, step, replay]);

console.log('Story 3 campaign tests');
try {
  // ---------------------------------------------------------------- new game start
  if (want('new')) {
    const { context, page, errors } = await boot(null);
    await page.click('.m-mi >> text=/^(Start game|New game)$/i');
    if (await page.$('.m-dlg')) await page.click('.m-dlg .m-btn--amber');
    const s = await drive(page, (x) => x.mission === 'v3-cold-start' && x.hud.includes('DAY 1'), 90000);
    check('new game: mission 1 starts on day 1', s.mission === 'v3-cold-start' && s.campaign?.day === 1, `day ${s.campaign?.day}`);
    check('new game: countdown "DAY 1 · 7 DAYS TO TECH FEST", mission clock apart', /DAY 1 · 7 DAYS TO TECH FEST/.test(s.hud) && /\d+:\d\d (AM|PM)/.test(s.hud), s.hud);
    check('new game: campaign defaults', s.campaign?.festival === 'countdown' && s.campaign.daysLeft === 7 && s.campaign.next === 'v3-cold-start' && s.campaign.done.length === 0
      && s.campaign.rakshak === 'on test' && s.campaign.cs === 'normal' && s.campaign.route === 'as drawn' && s.campaign.patrol === 'routine' && s.campaign.board === 'locked', JSON.stringify(s.campaign));
    check('new game: campus dressed for day 1, no banner yet', s.stage === 1 && !s.banner, `stage ${s.stage}`);
    check('new game: no page errors', errors.length === 0, errors[0]);
    await context.close();
  }

  // ---------------------------------------------------------------- Day 1 completion, then every chapter transition
  for (let d = 2; d <= 7 && want('days'); d += 1) {
    console.log(`  · day ${d - 1} -> ${d}`);
    const lastOfDay = 5 * (d - 1) - 1;
    const { context, page, errors } = await boot(save({ story: lastOfDay, unlocks: ['kalki', 'board', 'grip', 'boost'], campaign: null }));
    await startMission(page, lastOfDay);
    await drive(page, (x) => x.mission !== null && !x.cut, 60000);
    const before = await state(page);
    await finish(page);
    const seen = [];
    const s = await drive(page, (x) => x.campaign?.day === d && x.mission !== null && x.mission !== before.mission && !x.cut, 90000, seen);
    const label = d === 2 ? 'Day 1 completion' : `transition to day ${d}`;
    check(`${label}: the DAY${d} transition plays`, seen.includes(`DAY${d}`), `seen ${seen.join(',') || 'none'}`);
    check(`${label}: campaign on day ${d}, next mission begun`, s.campaign?.day === d && s.story === lastOfDay + 1 && s.mission === s.campaign.next, `day ${s.campaign?.day} story ${s.story} mission ${s.mission}`);
    const countdown = d === 7 ? 'DAY 7 · TECH FEST TODAY' : `DAY ${d} · ${8 - d + 1 - 1} DAYS TO TECH FEST`;
    check(`${label}: countdown "${countdown}"`, s.hud.includes(countdown), s.hud);
    check(`${label}: dressing stage ${d}, banner ${d >= 5 ? 'up' : 'down'}`, s.stage === d && s.banner === d >= 5, `stage ${s.stage} banner ${s.banner}`);
    if (d === 7) check('day 7: festival "today", the fest crowd on campus', s.campaign?.festival === 'today' && s.people > before.people, `people ${before.people} -> ${s.people}`);
    check(`${label}: side progress untouched`, side(s.profile) === side(save()), sideDiff(s.profile, save()));
    check(`${label}: no page errors`, errors.length === 0, errors[0]);
    await context.close();
  }

  // ---------------------------------------------------------------- failed mission, retried
  if (want('fail')) {
    const { context, page, errors } = await boot(save({ story: 1, unlocks: ['kalki'], clues: { c1: 'gold' }, campaign: null }));
    await startMission(page, 1);
    const a = await drive(page, (x) => x.mission === 'v3-ghost-input' && !x.cut, 60000);
    await page.evaluate(() => window.__campus.clues.find('c2', 'gold'));
    const mid = await state(page);
    await page.evaluate(() => { const m = window.__campus.missions; m.loseHeart('test'); m.loseHeart('test'); m.loseHeart('test'); });
    // Out of hearts: the "Mission failed" card, or (after repeated fails on one step) the retry-or-skip choice.
    await page.waitForSelector('.cq-message, .cq-quiz.decide', { timeout: 15000 }).catch(() => {});
    const failedShown = !!(await page.$('.cq-message, .cq-quiz.decide'));
    if (await page.$('.cq-quiz.decide')) await page.keyboard.press('Digit1');
    else await page.keyboard.press('KeyE');
    await page.waitForTimeout(2500);
    await page.evaluate(() => window.__campus.clues.find('c2', 'gold'));
    const c = await state(page);
    check('failure: the failure card shown, the mission restarts from its start', failedShown && c.mission === 'v3-ghost-input' && c.step <= 1, `${a.mission} -> ${c.mission} step ${c.step}`);
    check('failure: evidence kept once, no duplicates', JSON.stringify(c.clues) === JSON.stringify({ c1: 'gold', c2: 'gold' }) && c.campaign?.evidence?.join() === 'c1,c2', JSON.stringify(c.clues));
    check('failure: no reward paid, story not advanced', c.coins === mid.coins && c.story === 1, `coins ${mid.coins} -> ${c.coins}`);
    // The retry, finished: the mission counts once.
    await finish(page);
    const d = await drive(page, (x) => x.story === 2 && x.mission === 'v3-test-course', 90000);
    check('retry finished: counted once in the campaign', d.campaign?.done.filter((id) => id === 'v3-ghost-input').length === 1 && d.campaign.cs === 'compromised', JSON.stringify(d.campaign?.done));
    // Evidence after a reload.
    await open(page);
    const e = await state(page);
    check('reload: evidence and campaign kept', e.clues.c1 === 'gold' && e.clues.c2 === 'gold' && e.campaign?.evidence.join() === 'c1,c2' && e.campaign.day === 1, JSON.stringify(e.campaign?.evidence));
    check('failure and reload: no page errors', errors.length === 0, errors[0]);
    await context.close();
  }

  // ---------------------------------------------------------------- save and reload mid-chapter
  if (want('mid')) {
    const { context, page, errors } = await boot(save({ story: 7, current: { mission: 7, step: 3 }, unlocks: ['kalki', 'board', 'grip'], campaign: null, clues: { c1: 'gold', c2: 'gold', c4: 'silver' } }));
    await page.click('.m-mi >> text=/^Continue/i');
    const seen = [];
    const s = await drive(page, (x) => x.mission === 'v3-wrong-delivery' && !x.cut, 60000, seen);
    check('mid-chapter reload: Continue resumes mission 8 at its step', s.mission === 'v3-wrong-delivery' && s.step >= 3, `${s.mission} step ${s.step}`);
    check('mid-chapter reload: still day 2, no transition', s.campaign?.day === 2 && !seen.some((x) => x.startsWith('DAY')) && s.hud.includes('DAY 2 · 6 DAYS'), `${s.hud} seen ${seen}`);
    check('mid-chapter reload: completed missions restored', s.campaign?.done.length === 7 && s.campaign.done[6] === 'v3-borrowed-credentials', JSON.stringify(s.campaign?.done));
    const again = await page.evaluate(() => { const c = window.__campus; const a = JSON.stringify(c.campaign); c.syncCampaign(); return a === JSON.stringify(c.campaign); });
    check('mid-chapter reload: the campus shows day 2, and rebuilding the record changes nothing', s.stage === 2 && again && s.campaign?.rakshak && s.campaign.patrol, `stage ${s.stage} rakshak ${s.campaign?.rakshak} patrol ${s.campaign?.patrol} stable ${again}`);
    check('mid-chapter reload: no page errors', errors.length === 0, errors[0]);
    await context.close();
  }

  // ---------------------------------------------------------------- save and reload after a chapter's last mission
  if (want('after')) {
    // Day 2 finished (story 10) and the game closed before the day-3 transition: it plays on Continue.
    const { context, page, errors } = await boot(save({ story: 10, unlocks: ['kalki', 'board', 'grip', 'boost'], campaign: { v: 1, day: 2 } }));
    const pre = await state(page);
    await page.click('.m-mi >> text=/^Continue/i');
    const seen = [];
    const s = await drive(page, (x) => x.mission === 'v3-dead-channel' && !x.cut, 90000, seen);
    check('after-chapter reload: still day 2 before Continue', pre.campaign?.day === 2, `day ${pre.campaign?.day}`);
    check('after-chapter reload: Continue plays DAY3, then mission 11', seen.includes('DAY3') && s.campaign?.day === 3 && s.mission === 'v3-dead-channel', `seen ${seen} day ${s.campaign?.day}`);
    await open(page);
    const r = await state(page);
    check('after-chapter reload: day 3 kept after another reload, the campus dressed for day 3', r.campaign?.day === 3 && r.stage === 3, `day ${r.campaign?.day} stage ${r.stage}`);
    check('after-chapter reload: no page errors', errors.length === 0, errors[0]);
    await context.close();
  }

  // ---------------------------------------------------------------- Day 7 is locked until days 1-6 are done
  if (want('lock')) {
    const { context, page, errors } = await boot(save({ story: 25, unlocks: ['kalki', 'board', 'grip', 'boost', 'engine'], campaign: null }));
    await startMission(page, 30);
    await page.waitForTimeout(1500);
    const s = await state(page);
    check('day 7 locked: mission 31 refused before day 6 is done', s.mission === null && s.campaign?.day === 6 && s.story === 25, `mission ${s.mission} day ${s.campaign?.day}`);
    const menu = await page.evaluate(() => {
      const c = window.__campus;
      return c.profile.story;
    });
    check('day 7 locked: the story did not move', menu === 25, `story ${menu}`);
    check('day 7 locked: no page errors', errors.length === 0, errors[0]);
    await context.close();
  }

  // ---------------------------------------------------------------- campaign completion and free roam
  if (want('end')) {
    const { context, page, errors } = await boot(save({ story: 35, unlocks: ['kalki', 'board', 'grip', 'boost', 'engine'], campaign: { v: 1, day: 7 } }));
    await startMission(page, 35);
    await drive(page, (x) => x.mission === 'v3-showtime', 60000);
    await finish(page);
    const s = await drive(page, () => false, 12000);
    const ending = await page.evaluate(() => document.querySelector('.cq-ending')?.textContent ?? '');
    check('completion: the ending screen, story 3 words', /THE FEST GOES ON/.test(ending), ending.slice(0, 60));
    check('completion: finale complete, free roam open, festival over', s.campaign?.finale === 'complete' && s.campaign.freeRoam && s.campaign.festival === 'over' && s.campaign.next === null && s.campaign.done.length === 35, JSON.stringify({ f: s.campaign?.finale, r: s.campaign?.freeRoam, n: s.campaign?.done.length }));
    await page.click('.cq-ending .cq-btn >> text=/Keep exploring/i');
    await page.waitForTimeout(1500);
    const r = await state(page);
    check('completion: "Keep exploring" is free roam, the fest still dressed', r.mission === null && r.stage === 7 && r.banner, `stage ${r.stage}`);
    await open(page);
    const q = await state(page);
    check('completion: kept after a reload', q.campaign?.finale === 'complete' && q.campaign.freeRoam, '');
    check('completion: no page errors', errors.length === 0, errors[0]);
    await context.close();
  }

  // ---------------------------------------------------------------- the day-7 dressing: on open ground, off every route
  if (want('dress')) {
    const { context, page, errors } = await boot(save({ story: 30, campaign: { v: 1, day: 7 } }));
    const r = await page.evaluate(async () => {
      const c = window.__campus;
      const { DATA, pointInPoly } = await import('/src/campus/geo.ts');
      const { MISSIONS } = await import('/src/campus/story.ts');
      c.dressing.setDay(7);
      const { FEST_SPRINT } = await import('/src/campus/story/routes.ts');
      const routes = [...MISSIONS.flatMap((m) => m.steps.filter((s) => s.kind === 'drive' || s.kind === 'chase').map((s) => s.route)), FEST_SPRINT];
      const seg = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1]; const u = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - a[0] - dx * u, z - a[1] - dz * u); };
      let total = 0, inside = 0, near = Infinity;
      for (const f of c.dressing.fields) for (const it of f.items) {
        total += 1;
        if (DATA.buildings.some((b) => pointInPoly(it.x, it.z, b.pts))) inside += 1;
        for (const rt of routes) for (let i = 0; i < rt.length - 1; i += 1) near = Math.min(near, seg(it.x, it.z, rt[i], rt[i + 1]));
      }
      return { total, inside, near };
    });
    check('dressing: every day-7 prop on open ground, at least 4 m off every chase and drive route (and the fest sprint)', r.total > 40 && r.inside === 0 && r.near >= 4, `${r.total} props, ${r.inside} inside buildings, nearest route ${r.near.toFixed(1)} m`);
    check('dressing: no page errors', errors.length === 0, errors[0]);
    await context.close();
  }

  // ---------------------------------------------------------------- the optional Tech Fest activities
  if (want('side')) {
    // Mission 13 waiting at its third step (a puzzle, no clock): a side activity may start from here.
    const at = { mission: 12, step: 2 };
    const { context, page, errors } = await boot(save({ story: 12, current: at, unlocks: ['kalki', 'board', 'grip', 'boost'], campaign: null, clues: { c1: 'gold', c2: 'gold', c11: 'gold' } }));
    await page.click('.m-mi >> text=/^Continue/i');
    const quiet = (x) => !x.cut && !x.cine && !x.dlg && !x.busy;
    const pre = await drive(page, (x) => x.mission === 'v3-unbalanced-load' && quiet(x) && x.ok === true, 90000);
    const info = await page.evaluate(async () => {
      const { SIDE_MISSIONS, MISSIONS } = await import('/src/campus/story.ts');
      return { side: SIDE_MISSIONS.map((d) => ({ id: d.id, coins: d.reward.coins })), main: MISSIONS.length };
    });
    const bi = info.side.findIndex((d) => d.id === 'v3-side-booths');
    const reward = info.side[bi]?.coins ?? 0;
    check('side: 12 optional activities, apart from the 35 missions', info.side.length === 12 && info.main === 36 && bi >= 0 && info.side.every((d) => d.id.startsWith('v3-side-')), `${info.side.length} side, ${info.main} main`);
    check('side: allowed on a quiet main-mission step', pre.ok === true && pre.step === at.step, `step ${pre.step} ok ${pre.ok}`);
    const runSide = async () => {
      await page.evaluate((i) => { void window.__campus.startSide(i); }, bi);
      await page.waitForSelector('.m-dlg', { timeout: 10000 }).catch(() => {});
      const asked = !!(await page.$('.m-dlg'));
      if (asked) await confirm(page);
      const s = await drive(page, (x) => x.mission === 'v3-side-booths' && quiet(x), 30000);
      return { asked, s };
    };
    const backToMain = () => drive(page, (x) => x.mission === 'v3-unbalanced-load' && quiet(x), 60000);
    const same = (s) => s.story === 12 && JSON.stringify(s.current) === JSON.stringify(at) && s.campaign?.day === 3 && s.campaign.done.length === 12
      && JSON.stringify(s.clues) === JSON.stringify(pre.clues) && s.stats === pre.stats;
    const why = (s) => `story ${s.story} current ${JSON.stringify(s.current)} day ${s.campaign?.day} done ${s.campaign?.done.length} clues ${Object.keys(s.clues)} missions ${s.stats}`;

    // First clear.
    const a = await runSide();
    check('side: started mid-mission, it asks first, then begins', a.asked && a.s.mission === 'v3-side-booths' && a.s.side, `asked ${a.asked} mission ${a.s.mission}`);
    check('side: the main mission waits in the save (story, current, campaign, clues untouched)', same(a.s), why(a.s));
    await finish(page);
    const b = await backToMain();
    const paid1 = b.coins - a.s.coins;
    check('side: once cleared, the main mission carries on at the same step', b.mission === 'v3-unbalanced-load' && b.step === at.step && !b.side, `${b.mission} step ${b.step}`);
    check('side: story, campaign, evidence and mission count unchanged', same(b), why(b));
    check('side: first clear pays the full reward, stars and best time kept', paid1 >= reward && (b.profile.stars['v3-side-booths'] ?? 0) >= 1 && b.profile.best['v3-side-booths'] !== undefined, `paid ${paid1} (reward ${reward}) stars ${b.profile.stars['v3-side-booths']}`);

    // A replay.
    const r = await runSide();
    await finish(page);
    const r2 = await backToMain();
    const paid2 = r2.coins - r.s.coins;
    check('side: a replay pays less (40% of the reward, no first-clear bonus)', paid2 >= Math.round(reward * 0.4) && paid2 < paid1 && same(r2), `paid ${paid2} after ${paid1}`);

    // Left part-way.
    const l = await runSide();
    await page.evaluate(() => { void window.__campus.leaveSide(); });
    await page.waitForSelector('.m-dlg', { timeout: 10000 }).catch(() => {});
    if (await page.$('.m-dlg')) await confirm(page);
    const l2 = await backToMain();
    check('side: left part-way, nothing paid and the main mission resumes', l2.coins === l.s.coins && l2.step === at.step && same(l2), `coins ${l.s.coins} -> ${l2.coins} step ${l2.step}`);

    // Failed: the activity restarts; the main mission is still the one saved.
    await runSide();
    await page.evaluate(() => { const m = window.__campus.missions; m.loseHeart('test'); m.loseHeart('test'); m.loseHeart('test'); });
    await page.waitForSelector('.cq-message, .cq-quiz.decide', { timeout: 15000 }).catch(() => {});
    const failedShown = !!(await page.$('.cq-message, .cq-quiz.decide'));
    if (await page.$('.cq-quiz.decide')) await page.keyboard.press('Digit1');
    else await page.keyboard.press('KeyE');
    await page.waitForTimeout(2500);
    const f = await state(page);
    check('side: failing it restarts the activity, the main mission still saved', failedShown && f.mission === 'v3-side-booths' && f.side && f.step === 0 && same(f), `${f.mission} step ${f.step}; ${why(f)}`);

    // Reloaded in the middle of an activity: the save holds the main mission, the stars earned stay.
    await open(page);
    const q = await state(page);
    check('side: a reload mid-activity keeps the main mission as the one to continue', q.story === 12 && JSON.stringify(q.current) === JSON.stringify(at) && (q.profile.stars['v3-side-booths'] ?? 0) >= 1, `current ${JSON.stringify(q.current)}`);
    await page.click('.m-mi >> text=/^Continue/i');
    const c2 = await backToMain();
    check('side: Continue after that reload resumes mission 13 at its step', c2.mission === 'v3-unbalanced-load' && c2.step === at.step, `${c2.mission} step ${c2.step}`);

    // Refused while the main mission is on a timed step (mission 13's collect has a clock).
    await startMission(page, 12, 1, true);
    await drive(page, (x) => x.mission === 'v3-unbalanced-load' && x.kind === 'collect' && quiet(x), 30000);
    await page.evaluate((i) => { void window.__campus.startSide(i); }, bi);
    await page.waitForTimeout(1200);
    const t = await state(page);
    check('side: refused on a timed main-mission step (no prompt, nothing started)', t.mission === 'v3-unbalanced-load' && !t.side && !(await page.$('.m-dlg')), `${t.mission} side ${t.side}`);
    check('side: no page errors', errors.length === 0, errors[0]);
    await context.close();
  }

  // ---------------------------------------------------------------- fest passes, the fest sprint and the board's list
  if (want('fest')) {
    const { context, page, errors } = await boot(save({ story: 12, current: { mission: 12, step: 2 }, unlocks: ['kalki', 'board', 'grip', 'boost'], campaign: null, passes: [] }));
    const quiet = (x) => !x.cut && !x.cine && !x.dlg && !x.busy;
    await page.click('.m-mi >> text=/^Continue/i');
    await drive(page, (x) => x.mission === 'v3-unbalanced-load' && quiet(x), 90000);
    const p0 = await page.evaluate(() => {
      const c = window.__campus;
      const s = c.extras.passObjs[0];
      const out = { coins: c.profile.coins, n: c.profile.passes.length, total: c.extras.passTotal, shards: c.profile.shards.slice(), hud: document.querySelector('.cq-shards')?.textContent ?? '' };
      c.player.teleport(s.x, c.ground.heightAt(s.x, s.z), s.z, 0);
      return out;
    });
    await page.waitForTimeout(1500);
    const p1 = await page.evaluate(() => ({ coins: window.__campus.profile.coins, passes: window.__campus.profile.passes.slice(), shards: window.__campus.profile.shards.slice(), hud: document.querySelector('.cq-shards')?.textContent ?? '' }));
    check('passes: 12 fest passes, the HUD counts them (not shards)', p0.total === 12 && /✦ 0 \/ 12/.test(p0.hud), `${p0.total} passes, hud "${p0.hud}"`);
    check('passes: one picked up, +20 coins, counted on the HUD', p1.passes.join() === '0' && p1.coins - p0.coins >= 20 && /✦ 1 \/ 12/.test(p1.hud), `passes ${p1.passes} coins +${p1.coins - p0.coins} hud "${p1.hud}"`);
    check('passes: the memory shards untouched', JSON.stringify(p1.shards) === JSON.stringify(p0.shards), `${p0.shards} -> ${p1.shards}`);
    await open(page);
    const p2 = await page.evaluate(() => ({ passes: window.__campus.profile.passes.slice(), hidden: !window.__campus.extras.passObjs[0].obj.visible, shards: window.__campus.profile.shards.slice() }));
    check('passes: kept after a reload (that pass no longer shown)', p2.passes.join() === '0' && p2.hidden && JSON.stringify(p2.shards) === JSON.stringify(p0.shards), JSON.stringify(p2));

    // The sprint: through its gate in Kalki, then every ring in turn.
    await page.click('.m-mi >> text=/^Continue/i');
    await drive(page, (x) => x.mission === 'v3-unbalanced-load' && quiet(x), 90000);
    const course = await page.evaluate(() => {
      const c = window.__campus;
      const k = c.extras.courses.find((q) => q.def.id === 'v3-side-sprint');
      return k ? { gate: { x: k.gate.x, z: k.gate.z }, rings: k.rings.map((r) => ({ x: r.x, z: r.z })), ringGate: c.extras.courses[0].gate.obj.visible, sprintGate: k.gate.obj.visible } : null;
    });
    check('sprint: its gate shown (Kalki unlocked), the ring trial\'s not (not unlocked in story 3)', !!course && course.sprintGate && !course.ringGate, JSON.stringify(course && { s: course.sprintGate, r: course.ringGate, n: course.rings.length }));
    if (course) {
      await page.evaluate((g) => { const c = window.__campus; c.kart.place(g.x, g.z, 0, c.ground); c.enterKart(); }, course.gate);
      await page.waitForTimeout(900);
      const started = await page.evaluate(() => window.__campus.extras.trial?.course.def.id ?? null);
      for (let i = 0; i < course.rings.length; i += 1) {
        const r = course.rings[i];
        const n = course.rings[i + 1] ?? r;
        await page.evaluate(([q, h]) => { const c = window.__campus; c.kart.place(q.x, q.z, h, c.ground); }, [r, Math.atan2(n.x - r.x, n.z - r.z)]);
        await page.waitForTimeout(260);
      }
      await page.waitForTimeout(800);
      const t = await page.evaluate(() => {
        const c = window.__campus;
        return { trial: !!c.extras.trial, best: c.profile.best['v3-side-sprint'] ?? null, ghost: !!localStorage.getItem('campus-trial-ghost-fest-v1'), ringGhost: !!localStorage.getItem('campus-trial-ghost-v2'), trialBest: c.profile.trialBest, story: c.profile.story, stars: c.profile.stars['v3-side-sprint'] ?? null };
      });
      check('sprint: the run starts at its gate and finishes at its last ring', started === 'v3-side-sprint' && !t.trial && t.best !== null, `started ${started} best ${t.best}`);
      check('sprint: its own best and ghost; the ring trial\'s best and ghost untouched', t.ghost && !t.ringGhost && t.trialBest === 58.4 && t.story === 12, JSON.stringify(t));
      await page.evaluate(() => window.__campus.exitKart());
      await open(page);
      const u = await page.evaluate(() => ({ best: window.__campus.profile.best['v3-side-sprint'] ?? null, ghost: !!localStorage.getItem('campus-trial-ghost-fest-v1') }));
      check('sprint: best time and ghost kept after a reload', u.best === t.best && u.ghost, JSON.stringify(u));
    }

    // The board's list: every activity, the department board, the sprint's best and the passes.
    await page.click('.m-mi >> text=/^Continue/i');
    await drive(page, (x) => x.mission === 'v3-unbalanced-load' && quiet(x), 90000);
    await page.evaluate(() => { void window.__campus.openFestMenu(); });
    await page.waitForSelector('.cq-quiz.decide', { timeout: 10000 }).catch(() => {});
    const opts = await page.$$eval('.cq-quiz.decide .cq-quiz__opt span', (els) => els.map((e) => e.textContent ?? ''));
    check('board: 5 activities, the department board, the sprint (with its best), the passes (1 / 12) and Back', opts.length === 9 && /1 \/ 12/.test(opts[7]) && /\d+\.\d s/.test(opts[6]), opts.join(' | '));
    await page.keyboard.press('Digit9');
    await page.waitForTimeout(600);
    const after = await state(page);
    check('board: Back returns to the mission, nothing started', after.mission === 'v3-unbalanced-load' && !after.side && !(await page.$('.cq-quiz.decide')), `${after.mission}`);
    check('fest: no page errors', errors.length === 0, errors[0]);
    await context.close();
  }

  // ---------------------------------------------------------------- campus life: who is about each day, and where
  if (want('life')) {
    const { context, page, errors } = await boot(save({ story: 30, campaign: { v: 1, day: 7 } }));
    const r = await page.evaluate(async () => {
      const c = window.__campus;
      const { DATA, pointInPoly } = await import('/src/campus/geo.ts');
      const { MISSIONS, SIDE_MISSIONS } = await import('/src/campus/story.ts');
      const { FEST_SPRINT } = await import('/src/campus/story/routes.ts');
      const { propSize } = await import('/src/campus/propModels.ts');
      const seg = (x, z, a, b) => { const dx = b[0] - a[0], dz = b[1] - a[1]; const u = Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / (dx * dx + dz * dz || 1))); return Math.hypot(x - a[0] - dx * u, z - a[1] - dz * u); };
      const toLine = (x, z, pts) => { let d = Infinity; for (let i = 0; i < pts.length - 1; i += 1) d = Math.min(d, seg(x, z, pts[i], pts[i + 1])); return d; };
      const toWall = (x, z) => { let d = Infinity; for (const b of DATA.buildings) d = Math.min(d, toLine(x, z, [...b.pts, b.pts[0]])); return d; };
      const inside = (x, z) => DATA.buildings.some((b) => pointInPoly(x, z, b.pts));
      const all = [...MISSIONS, ...SIDE_MISSIONS];
      const routes = [...all.flatMap((m) => m.steps.filter((s) => s.kind === 'drive' || s.kind === 'chase').map((s) => s.route)), FEST_SPRINT];
      // Every place a mission sends the player (step `at`/`to`, collect items), by the day it is played.
      const wheres = (o, out = []) => {
        if (!o || typeof o !== 'object') return out;
        for (const [k, v] of Object.entries(o)) {
          if ((k === 'at' || k === 'to') && v && typeof v === 'object' && ('building' in v || 'point' in v || 'area' in v)) out.push(v);
          else if (typeof v === 'object') wheres(v, out);
        }
        return out;
      };
      const goals = MISSIONS.flatMap((m, i) => wheres(m.steps).map((w) => ({ day: Math.min(7, Math.floor(i / 5) + 1), w })))
        .map(({ day, w }) => { const s = c.missions.resolve(w, 'test'); return { day, x: s.x, z: s.z, inside: 'inside' in w }; });
      const shown = [];
      let inBuilding = 0, nearWall = Infinity, nearRoute = Infinity, nearGoal = Infinity, nearProp = Infinity, raised = 0, count = 0, worstProp = '';
      for (let d = 1; d <= 7; d += 1) {
        c.dressing.setDay(d);
        c.festLife.setDay(d);
        shown.push(c.festLife.shown);
        const props = [];
        for (const f of c.dressing.fields) {
          const id = f.group.name.replace('field-', '');
          const sz = propSize(id);
          for (const it of f.items) props.push({ id, x: it.x, z: it.z, e: it.m.elements, hx: sz.x / 2, hz: sz.z / 2 });
        }
        const pts = [
          ...c.festLife.people.filter((p) => !p.hidden).map((p) => ({ x: p.pos.x, z: p.pos.z, y: p.pos.y, walk: false })),
          ...c.festLife.spots().filter((s) => s.walk && s.day <= d).map((s) => ({ ...s, y: null })),
        ];
        for (const q of pts) {
          count += 1;
          if (inside(q.x, q.z)) inBuilding += 1;
          nearWall = Math.min(nearWall, toWall(q.x, q.z));
          for (const rt of routes) nearRoute = Math.min(nearRoute, toLine(q.x, q.z, rt));
          for (const g of goals) if (g.day === d && !g.inside) nearGoal = Math.min(nearGoal, Math.hypot(g.x - q.x, g.z - q.z));
          for (const p of props) {
            // Distance to the prop's footprint (a rectangle turned with it).
            const dx = q.x - p.x, dz = q.z - p.z;
            const lx = (dx * p.e[0] + dz * p.e[2]) / Math.hypot(p.e[0], p.e[2]);
            const lz = (dx * p.e[8] + dz * p.e[10]) / Math.hypot(p.e[8], p.e[10]);
            const gap = Math.hypot(Math.max(0, Math.abs(lx) - p.hx), Math.max(0, Math.abs(lz) - p.hz));
            if (gap < nearProp) { nearProp = gap; worstProp = `${p.id} day ${d} at ${q.x.toFixed(1)},${q.z.toFixed(1)}`; }
          }
          if (q.y !== null && q.y - c.ground.standAt(q.x, q.z) > 0.35) raised += 1;
        }
      }
      // Fest passes: on open ground, well away from the memory shards (never one on top of the other).
      const passes = c.extras.passObjs;
      const shards = c.extras.shards;
      let passIn = 0, passShard = Infinity;
      for (const p of passes) {
        if (inside(p.x, p.z)) passIn += 1;
        for (const s of shards) passShard = Math.min(passShard, Math.hypot(p.x - s.x, p.z - s.z));
      }
      // Side activities: every place they use resolves outside the buildings (interiors apart).
      let sideIn = 0;
      for (const m of SIDE_MISSIONS) for (const w of wheres(m.steps)) { if ('inside' in w) continue; const s = c.missions.resolve(w, 'test'); if (inside(s.x, s.z)) sideIn += 1; }
      return { shown, inBuilding, nearWall, nearRoute, nearGoal, nearProp, worstProp, raised, count, passes: passes.length, passIn, passShard, sideIn };
    });
    check('life: nobody on day 1, more people as the fest nears, the most on day 7 (and a sane number)', r.shown[0] === 0 && r.shown[1] > 0 && r.shown[6] > r.shown[1] && r.shown[6] <= 40, `by day ${r.shown.join(', ')}`);
    check('life: nobody in a building or against its wall', r.inBuilding === 0 && r.nearWall >= 0.5, `${r.inBuilding} inside, nearest wall ${r.nearWall.toFixed(2)} m`);
    check('life: nobody on a prop (footprint gap at least 0.5 m) or raised off the ground', r.nearProp >= 0.5 && r.raised === 0, `nearest prop ${r.nearProp.toFixed(2)} m (${r.worstProp}), ${r.raised} raised`);
    check('life: nobody stands or walks within 6 m of a drive, chase or sprint route', r.nearRoute >= 6, `nearest route ${r.nearRoute.toFixed(1)} m over ${r.count} spots`);
    check('life: nobody on a same-day mission objective (at least 3 m off)', r.nearGoal >= 3, `nearest objective ${r.nearGoal.toFixed(1)} m`);
    check('passes: 12, none in a building, at least 8 m from every memory shard', r.passes === 12 && r.passIn === 0 && r.passShard >= 8, `${r.passes} passes, ${r.passIn} inside, nearest shard ${r.passShard.toFixed(1)} m`);
    check('side activities: every place outside the buildings (interiors apart)', r.sideIn === 0, `${r.sideIn} inside`);
    check('life: no page errors', errors.length === 0, errors[0]);
    await context.close();
  }

  // ---------------------------------------------------------------- missions open strictly in order; replays stay open
  if (want('order')) {
    const { context, page, errors } = await boot(save({ story: 3, unlocks: ['kalki'], campaign: null, clues: { c1: 'gold', c2: 'gold', c3: 'gold' } }));
    const tries = [];
    for (const i of [4, 5, 9, 34]) {
      await startMission(page, i);
      await page.waitForTimeout(900);
      const s = await state(page);
      tries.push(`${i + 1}:${s.mission ?? '-'}`);
    }
    const ahead = await state(page);
    check('order: every mission past the next one is refused (M5, M6, M10, M35 with M4 next)', tries.every((x) => x.endsWith(':-')) && ahead.story === 3, tries.join(' '));
    await startMission(page, 3);
    const next = await drive(page, (x) => x.mission !== null && !x.cut, 30000);
    check('order: the next mission (M4) starts', next.mission === 'v3-after-curfew', `${next.mission}`);
    await page.evaluate(() => window.__campus.missions.stop());
    await startMission(page, 1, 0, true);
    const replay = await drive(page, (x) => x.mission !== null && !x.cut, 30000);
    check('order: a finished mission replays (M2), and the story stays at M4', replay.mission === 'v3-ghost-input' && replay.story === 3 && replay.campaign?.day === 1, `${replay.mission} story ${replay.story}`);
    await finish(page);
    const after = await drive(page, (x) => !x.dlg && x.mission !== 'v3-ghost-input', 30000);
    check('order: finishing the replay moves nothing (story, day, evidence)', after.story === 3 && after.campaign?.day === 1 && JSON.stringify(after.clues) === JSON.stringify({ c1: 'gold', c2: 'gold', c3: 'gold' }), `story ${after.story} clues ${Object.keys(after.clues)}`);
    check('order: no page errors', errors.length === 0, errors[0]);
    await context.close();
  }

  // ---------------------------------------------------------------- a failure after a checkpoint retries from it
  if (want('checkpoint')) {
    // Mission 5: stealth, then a checkpoint, then Kalki and the chase.
    const { context, page, errors } = await boot(save({ story: 4, unlocks: ['kalki'], campaign: null, clues: { c1: 'gold', c2: 'gold', c3: 'gold', c4: 'gold' } }));
    const cp = await page.evaluate(async () => {
      const { MISSIONS } = await import('/src/campus/story.ts');
      return MISSIONS[4].steps.findIndex((s) => s.kind === 'checkpoint');
    });
    await startMission(page, 4, cp + 2);
    await drive(page, (x) => x.mission === 'v3-unknown-vehicle' && !x.cut && !x.busy && x.step === cp + 2, 30000);
    await page.evaluate(() => { const m = window.__campus.missions; m.loseHeart('test'); m.loseHeart('test'); m.loseHeart('test'); });
    await page.waitForSelector('.cq-message, .cq-quiz.decide', { timeout: 15000 }).catch(() => {});
    const card = await page.evaluate(() => document.querySelector('.cq-message, .cq-quiz.decide')?.textContent ?? '');
    if (await page.$('.cq-quiz.decide')) await page.keyboard.press('Digit1');
    else await page.keyboard.press('KeyE');
    await page.waitForTimeout(2500);
    const r = await state(page);
    check('checkpoint: out of hearts after it, the retry offers "this part"', /Retry this part/i.test(card), card.slice(0, 80));
    check('checkpoint: the retry starts at the checkpoint, not the mission start', r.mission === 'v3-unknown-vehicle' && r.step >= cp && r.step <= cp + 1, `checkpoint at step ${cp}, now step ${r.step}`);
    check('checkpoint: nothing paid, story not moved', r.story === 4, `story ${r.story}`);
    check('checkpoint: no page errors', errors.length === 0, errors[0]);
    await context.close();
  }

  // ---------------------------------------------------------------- evidence only for the action that finds it
  if (want('evidence')) {
    const { context, page, errors } = await boot(save({ story: 1, unlocks: ['kalki'], campaign: null, clues: { c1: 'gold' } }));
    const at = await page.evaluate(async () => {
      const { MISSIONS } = await import('/src/campus/story.ts');
      return MISSIONS[1].steps.findIndex((s) => s.clue === 'c2');
    });
    // Mission 2 from its start: no c2 on any step before the document that holds it.
    await startMission(page, 1, 0);
    await page.waitForTimeout(2500);
    const early = await state(page);
    check('evidence: none for starting the mission', !early.clues.c2, JSON.stringify(early.clues));
    // At the document: still none while it is being read, then gold once it is.
    await startMission(page, 1, at);
    await page.waitForSelector('.cq-dialog', { timeout: 15000 }).catch(() => {});
    const reading = await state(page);
    while (await page.$('.cq-dialog')) {
      await page.keyboard.press('KeyE');
      await page.waitForTimeout(350);
    }
    await page.waitForTimeout(600);
    const read = await state(page);
    check('evidence: not while the document is open, gold once it is read', !reading.clues.c2 && read.clues.c2 === 'gold', `${JSON.stringify(reading.clues)} -> ${JSON.stringify(read.clues)}`);
    check('evidence: the campaign record lists it once', read.campaign?.evidence.filter((x) => x === 'c2').length === 1, JSON.stringify(read.campaign?.evidence));
    check('evidence: no page errors', errors.length === 0, errors[0]);
    await context.close();
  }

  // ---------------------------------------------------------------- the board shows only cards the player has
  if (want('board')) {
    const { context, page, errors } = await boot(save({ story: 8, unlocks: ['kalki', 'board', 'grip'], campaign: null, clues: { c1: 'gold', c3: 'gold', c4: 'silver', c8: 'gold' } }));
    await page.click('.m-mi >> text=/^Continue/i');
    await drive(page, (x) => x.mission !== null && !x.cut && !x.cine && !x.dlg && !x.busy, 60000);
    await page.evaluate(() => { void window.__campus.board(); });
    await page.waitForSelector('.cq-board', { timeout: 10000 }).catch(() => {});
    const b = await page.evaluate(() => ({
      cards: [...document.querySelectorAll('.cq-board .cq-board__card')].map((e) => e.dataset.id).sort(),
      text: document.querySelector('.cq-board')?.textContent ?? '',
    }));
    check('board: exactly the earned cards (c1, c3, c4, c8), nothing else', b.cards.join() === 'c1,c3,c4,c8', b.cards.join());
    check('board: the outsiders stay unnamed until c5 or c10 is found', /Outsiders\?/.test(b.text) && !/Kestrel Event Supply/.test(b.text), b.text.slice(0, 120));
    check('board: no page errors', errors.length === 0, errors[0]);
    await context.close();
  }

  // ---------------------------------------------------------------- fest day: the blackout, the crowd, resets
  if (want('day7')) {
    const quiet = (x) => !x.cut && !x.cine && !x.busy;
    const lights = (page) => page.evaluate(() => window.__campus.power);
    // First play of mission 32: dark after its blackout cutscene.
    let { context, page, errors } = await boot(save({ story: 31, unlocks: ['kalki', 'board', 'grip', 'boost', 'engine'], campaign: { v: 1, day: 7 } }));
    const cuts = await page.evaluate(async () => {
      const { MISSIONS } = await import('/src/campus/story.ts');
      const d = MISSIONS.find((m) => m.id === 'v3-lights-out');
      return { index: MISSIONS.indexOf(d), cuts: d.steps.flatMap((s, i) => (s.kind === 'cutscene' ? [i] : [])), cp: d.steps.findIndex((s) => s.kind === 'checkpoint') };
    });
    const [c8, c6] = [cuts.cuts[0], cuts.cuts[cuts.cuts.length - 1]];
    await page.click('.m-mi >> text=/^Continue/i');
    await drive(page, (x) => x.mission === 'v3-lights-out' && quiet(x) && x.step > c8, 60000);
    check('blackout: mission 32 plays dark after its blackout', (await lights(page)) < 0.5, `power ${await lights(page)}`);
    // Resumed past the lights coming back (Continue after a reload lands here): lit.
    await startMission(page, cuts.index, c6 + 1);
    await drive(page, (x) => x.mission === 'v3-lights-out' && quiet(x) && x.step > c6, 30000);
    check('blackout: resumed after the lights come back, the campus is lit', (await lights(page)) > 0.5, `power ${await lights(page)}`);
    // Failed there: the retry goes back to the checkpoint, before the lights came back, so dark again.
    await page.evaluate(() => { const m = window.__campus.missions; m.loseHeart('test'); m.loseHeart('test'); m.loseHeart('test'); });
    await page.waitForSelector('.cq-message, .cq-quiz.decide', { timeout: 15000 }).catch(() => {});
    if (await page.$('.cq-quiz.decide')) await page.keyboard.press('Digit1');
    else await page.keyboard.press('KeyE');
    await page.waitForTimeout(2500);
    const r = await state(page);
    check('blackout: a retry from the checkpoint is dark again', r.mission === 'v3-lights-out' && r.step <= c6 && (await lights(page)) < 0.5, `step ${r.step} power ${await lights(page)}`);
    const words = await page.evaluate(async () => (await import('/src/campus/story.ts')).KALKI_LOCKED);
    check('story 3: the locked-Kalki prompt names its own cast (no staff)', /Jay/.test(words) && !/Dhungana|sir/i.test(words), words);
    check('day 7 first play: no page errors', errors.length === 0, errors[0]);
    await context.close();

    // After the campaign: replays.
    ({ context, page, errors } = await boot(save({ story: 35, unlocks: ['kalki', 'board', 'grip', 'boost', 'engine', 'hero'], campaign: { v: 1, day: 7 } })));
    const crowdShown = () => page.evaluate(() => window.__campus.festCrowd.filter((p) => !p.hidden).length);
    check('crowd: on campus after fest day', (await crowdShown()) > 0, `${await crowdShown()} shown`);
    await startMission(page, cuts.index, 0, true);
    await drive(page, (x) => x.mission === 'v3-lights-out' && quiet(x) && x.step > c8, 60000);
    check('blackout: a replay of mission 32 is dark after its blackout too', (await lights(page)) < 0.5, `power ${await lights(page)}`);
    await startMission(page, 2, 0, true);
    const d1 = await drive(page, (x) => x.mission === 'v3-test-course' && quiet(x), 60000);
    check('replay of a day-1 mission: lit, day-1 campus, no fest crowd or fest life', (await lights(page)) > 0.5 && d1.stage === 1 && (await crowdShown()) === 0 && (await page.evaluate(() => window.__campus.festLife.shown)) === 0,
      `power ${await lights(page)} stage ${d1.stage} crowd ${await crowdShown()}`);
    await startMission(page, 32, 0, true);
    const d7 = await drive(page, (x) => x.mission === 'v3-hold-the-ground' && quiet(x) && !x.dlg, 60000);
    check('replay of a day-7 mission: the crowd is back, the lights on', d7.stage === 7 && (await crowdShown()) > 0 && (await lights(page)) > 0.5, `stage ${d7.stage} crowd ${await crowdShown()} power ${await lights(page)}`);
    check('fest day: its missions never pause for an optional challenge', d7.ok === false, `sideOk ${d7.ok}`);
    check('day 7 replays: no page errors', errors.length === 0, errors[0]);
    await context.close();
  }

  // ---------------------------------------------------------------- an old save, from before the campaign existed
  if (want('old')) {
    const old = save({ story: 12, unlocks: ['kalki', 'board', 'grip', 'boost'], clues: { c1: 'gold', c3: 'silver', c11: 'gold' }, parked: { 2: { story: 6, current: null, unlocks: ['board'], clues: { c1: 'gold', c9: 'gold' } } } });
    delete old.campaign;
    const { context, page, errors } = await boot(old);
    const s = await state(page);
    check('old save: a campaign record is made on load (day of its next mission)', s.campaign?.day === 3 && s.campaign.next === 'v3-unbalanced-load' && s.campaign.done.length === 12, `day ${s.campaign?.day}`);
    check('old save: milestones rebuilt', s.campaign?.rakshak === 'gearbox rebuilt' && s.campaign.cs === 'traced' && s.campaign.board === 'open' && s.campaign.entries.length === 2, JSON.stringify(s.campaign));
    // (Coins may grow on load: the daily chiya reward. They are never taken.)
    check('old save: side progress and the parked story 2 untouched', side(s.profile) === side(old) && JSON.stringify(s.profile.parked['2']) === JSON.stringify(old.parked[2]) && s.profile.coins >= old.coins,
      `${sideDiff(s.profile, old)} parked ${JSON.stringify(s.profile.parked['2'])} coins ${old.coins} -> ${s.profile.coins}`);
    await page.click('.m-mi >> text=/^Continue/i');
    const seen = [];
    const t = await drive(page, (x) => x.mission === 'v3-unbalanced-load' && !x.cut, 60000, seen);
    check('old save: Continue goes straight to mission 13, no forced transition', t.mission === 'v3-unbalanced-load' && !seen.some((x) => x.startsWith('DAY')), `seen ${seen}`);
    check('old save: no page errors', errors.length === 0, errors[0]);
    // ------------------------------------------------------------- story 2 on the same save
    await page.evaluate(() => localStorage.setItem('campus-story-choice', '2'));
    await open(page, 2);
    const v2 = await state(page);
    check('story 2: its own progress back, no campaign record, story 3 parked with its campaign', v2.story === 6 && v2.campaign === null && v2.profile.parked['3']?.campaign?.day === 3 && v2.profile.parked['3'].story === 12, `story ${v2.story}`);
    await page.evaluate(() => localStorage.setItem('campus-story-choice', '3'));
    await open(page, 3);
    const back = await state(page);
    check('story 3 again: campaign and clues restored', back.story === 12 && back.campaign?.day === 3 && back.clues.c11 === 'gold', `story ${back.story} day ${back.campaign?.day}`);
    check('story switch: no page errors', errors.length === 0, errors[0]);
    await context.close();
  }
} catch (e) {
  check('test run', false, String(e.message).slice(0, 300));
} finally {
  server.kill();
}
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} of ${results.length} checks passed.`);
process.exit(failed.length ? 1 : 0);
