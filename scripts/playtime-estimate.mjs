// Story 3's main campaign, timed from the real map rather than a per-step guess (canon §10, R8's companion):
//
//   node scripts/playtime-estimate.mjs [--json | --timers]
//
// --timers lists every timed step with the time an efficient player needs for it, against its limit (a failed try
// gets 50% more time, up to double).
//
// Opens the game headless (its own Vite server, port 5199), resolves every objective of the 35 missions on the map,
// and walks a player through them in order: each mission starts where the last one ended. Time per step:
//   - travel to the step's place, straight-line distance x 1.3 for paths and corners: on foot at 4.2 m/s (jogging
//     3.4 m/s with sprints at 5.8), in Kalki at 10 m/s plus 5 s to get in or out where the step needs feet. Kalki is
//     used once the mission's `kart` step has put the player in it, or for any leg over 150 m once it is unlocked;
//   - collect: the items in nearest-first order, 3 s a pick-up; hold: its seconds + 2 s;
//   - puzzles, first try, from the mini-games' own pacing: gauge 8 s + 3 s a hit (slower markers take longer),
//     keypad 30 s, tuner 22 s (35 s limit), Simon 8 s + 1.3 s a step, bubble 10 s + its hold, switches 35 s,
//     debug 40 s; x 1.3 for a fair share of misses;
//   - stealth: the last 40 m at a sneak (1.9 m/s) + 10 s of waiting per drone;
//   - drive: the route at 11 m/s ring to ring (its clock runs from the step, in Kalki); chase: the route at the rider's speed
//     x 1.2 (the bike waits when Kalki falls behind), + 15 s to box it in when it must be caught;
//   - choose 8 s, board 45 s, accusation 120 s; run 0 (2.6 s of watching); cutscenes 0;
//   - reading (talk, radio, read cards) is NOT counted as play: it is reported apart, at 3.5 s a card.
// No retries beyond the puzzle allowance. It is an estimate for planning; only a human-paced run measures play.

import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const { chromium } = await import('file:///' + join(root, 'node_modules/playwright-core/index.mjs').replace(/\\/g, '/'));
const port = 5199;
const server = await new Promise((res, rej) => {
  const p = spawn(process.execPath, [join(root, 'node_modules/vite/bin/vite.js'), '--port', String(port), '--strictPort'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'] });
  p.stdout.on('data', (d) => /Local:|ready in/i.test(d.toString()) && res(p));
  p.on('exit', (c) => rej(new Error('vite ' + c)));
});
const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath: exe, headless: true, args: ['--use-angle=d3d11', '--enable-gpu', '--ignore-gpu-blocklist'] });
let rows;
let timers;
try {
  const context = await browser.newContext({ viewport: { width: 960, height: 540 } });
  await context.addInitScript(() => {
    if (!sessionStorage.getItem('seeded')) {
      sessionStorage.setItem('seeded', '1');
      localStorage.clear();
      localStorage.setItem('campus-story-choice', '3');
    }
  });
  const page = await context.newPage();
  await page.goto(`http://localhost:${port}/campus.html?test&quality=low&story=3`, { waitUntil: 'commit', timeout: 240000 });
  await page.waitForFunction(() => window.__ready || window.__error, null, { timeout: 240000 });
  ({ rows, timers } = await page.evaluate(async () => {
    const c = window.__campus;
    const { MISSIONS, MISSION_COUNT, NPCS, START_AT, KART_HOME, chapterOf } = await import('/src/campus/story.ts');
    const at = (w) => { const s = c.missions.resolve(w, 'estimate'); return { x: s.x, z: s.z }; };
    const home = Object.fromEntries(NPCS.map((n) => [n.id, at(n.at)]));
    const dist = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
    const len = (r) => { let d = 0; for (let i = 1; i < r.length; i += 1) d += Math.hypot(r[i][0] - r[i - 1][0], r[i][1] - r[i - 1][1]); return d; };
    const PUZZLE = {
      gauge: (p) => 8 + p.hits * 3 / Math.max(0.6, p.speed ?? 1),
      keypad: () => 30, tuner: () => 22, simon: (p) => 8 + p.length * 1.3, bubble: (p) => 10 + (p.hold ?? 3), switches: () => 35, debug: () => 40,
    };
    const FEET = new Set(['talk', 'puzzle', 'hold', 'collect', 'stealth', 'goto']);
    let pos = at(START_AT);
    const out = [];
    const timers = [];
    for (let i = 0; i < MISSION_COUNT; i += 1) {
      const d = MISSIONS[i];
      let inKart = false;
      let kalki = i >= 1;
      const t = { travel: 0, act: 0, read: 0 };
      const go = (to, needsFeet) => {
        const m = dist(pos, to) * 1.3;
        const byKart = (inKart || (kalki && m > 150)) && m > 25;
        t.travel += byKart ? m / 10 + (needsFeet ? 5 : 0) + (inKart ? 0 : 5) : m / 4.2;
        if (byKart && !needsFeet) inKart = true;
        if (needsFeet) inKart = false;
        pos = to;
      };
      for (const s of d.steps) {
        const cards = (s.lines?.length ?? 0);
        const before = t.travel + t.act;
        switch (s.kind) {
          case 'talk': go(s.at ? at(s.at) : home[s.npc] ?? pos, true); t.read += cards * 3.5; break;
          case 'radio': case 'read': t.read += cards * 3.5; break;
          case 'goto': go(at(s.at), false); break;
          case 'collect': {
            const left = s.items.map((it) => at(it.at));
            while (left.length) {
              left.sort((a, b) => dist(pos, a) - dist(pos, b));
              go(left.shift(), true);
              t.act += 3;
            }
            t.act += (s.drones ?? 0) * 10;
            break;
          }
          case 'puzzle': go(at(s.at), true); t.act += PUZZLE[s.puzzle.type](s.puzzle) * 1.3; break;
          case 'hold': go(at(s.at), true); t.act += (s.seconds ?? 2) + 2; break;
          case 'stealth': {
            const to = at(s.at);
            const m = dist(pos, to) * 1.3;
            t.travel += Math.max(0, m - 40) / 4.2;
            t.act += Math.min(40, m) / 1.9 + (s.drones ?? 2) * 10;
            pos = to;
            inKart = false;
            break;
          }
          case 'kart': {
            const k = d.kartAt ? at(KART_HOME) : pos;
            t.travel += Math.min(dist(pos, k) * 1.3 / 4.2, 25) + 3;
            inKart = true;
            kalki = true;
            break;
          }
          case 'drive': {
            const start = { x: s.route[0][0], z: s.route[0][1] };
            go(start, false);
            t.act += len(s.route) / 11;
            const e = s.route[s.route.length - 1];
            pos = { x: e[0], z: e[1] };
            inKart = true;
            break;
          }
          case 'chase': {
            go({ x: s.route[0][0], z: s.route[0][1] }, false);
            t.act += (len(s.route) / (s.speed ?? 12)) * 1.2 + (s.catch ? 15 : 0);
            const e = s.route[s.route.length - 1];
            pos = { x: e[0], z: e[1] };
            inKart = true;
            break;
          }
          case 'choose': t.act += 8; t.read += cards * 3.5; break;
          case 'board': t.act += 45; break;
          case 'accuse': t.act += 120; break;
          default: break;
        }
        if (s.time) timers.push({ n: i + 1, kind: s.kind, limit: s.time, need: t.travel + t.act - before });
      }
      out.push({ n: i + 1, id: d.id, title: d.title, day: chapterOf(d.id)?.day ?? 0, travel: t.travel, act: t.act, read: t.read, play: (t.travel + t.act) / 60 });
    }
    return { rows: out, timers };
  }));
  await context.close();
} finally {
  await browser.close().catch(() => {});
  server.kill();
}

if (process.argv.includes('--timers')) {
  for (const x of timers.sort((a, b) => b.need / b.limit - a.need / a.limit)) {
    const r = x.need / x.limit;
    console.log(`M${String(x.n).padStart(2)} ${x.kind.padEnd(8)} needs ${x.need.toFixed(0).padStart(4)} s of ${String(x.limit).padStart(3)} s  ${(r * 100).toFixed(0).padStart(3)}%${r > 0.75 ? '  TIGHT' : ''}`);
  }
} else if (process.argv.includes('--json')) {
  console.log(JSON.stringify(rows, null, 1));
} else {
  const m = (s) => (s / 60).toFixed(1);
  let total = 0;
  let reading = 0;
  for (let day = 1; day <= 7; day += 1) {
    const r = rows.filter((x) => x.day === day);
    const sum = r.reduce((a, x) => a + x.play, 0);
    console.log(`Day ${day}: ${sum.toFixed(1)} min of play`);
    for (const x of r) console.log(`  M${String(x.n).padStart(2)} ${x.title.padEnd(28)} ${x.play.toFixed(1).padStart(5)} min  (travel ${m(x.travel)}, objectives ${m(x.act)}; reading ${m(x.read)} more)`);
    total += sum;
    reading += r.reduce((a, x) => a + x.read, 0);
  }
  console.log(`\nMain story: ${total.toFixed(1)} min of active play over 35 missions (${(total / 35).toFixed(1)} min each); reading the cards adds about ${(reading / 60).toFixed(0)} min.`);
}
