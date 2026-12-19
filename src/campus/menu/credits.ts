// Credits: who made the game and whose work it stands on (the full list is CREDITS.md).

import { el, hint, isBack, isDown, isUp, type MenuHost, type Sfx } from './kit.ts';

const SECTIONS: [string, string][] = [
  ['Made by', '<p><b>Sumix Developers</b></p><p>Game design, code, the procedural world, vehicles, characters and every sound, written for this project.</p>'],
  ['Engine', '<ul><li><b>three.js</b> (MIT)</li><li><b>Rapier</b> physics, @dimforge/rapier3d-compat (Apache-2.0)</li><li><b>Vite</b> (MIT), <b>TypeScript</b> (Apache-2.0)</li></ul>'],
  ['Type', '<ul><li><b>Barlow Condensed</b>, Jeremy Tribby</li><li><b>Rajdhani</b>, Indian Type Foundry</li><li><b>Teko</b>, Indian Type Foundry</li><li><b>Mukta</b>, Ek Type</li></ul><p>All SIL Open Font License 1.1, via Google Fonts.</p>'],
  ['Models and textures', '<p><b>Poly Haven</b> (CC0): the campus surfaces, furniture, workshop props, tyres, barriers and drums, trees and bushes.</p><p>The drones, from Poly Pizza (CC-BY 3.0): MITRA\'s searchlight drones, <b>"Drone" by Silly Fear</b>; the courier drone, <b>"Drone" by NateGazzard</b>.</p><p>Sumit\'s hoodie: <b>"Hooded sweat jacket" by Elvaerwyn</b> (MakeHuman community, CC-BY 4.0); his body, hair and clothes are MakeHuman assets (CC0).</p><p>Kalki, the player, Sumit and the campus characters are the art supplied for the game, built by its scripts.</p>'],
  ['Motion capture', '<p><b>CMU Graphics Lab Motion Capture Database</b>, mocap.cs.cmu.edu (created with funding from NSF EIA-0196217), in the BVH conversion by Bruce Hahne.</p><p><b>Mesh2Motion</b> by Scott Petrovic (CC0): the jump and fall clips.</p>'],
  ['Map data', '<p>Campus and neighbourhood © <b>OpenStreetMap contributors</b>, ODbL 1.0.</p><p>Extra building footprints © <b>Microsoft</b> Global ML Building Footprints, ODbL 1.0.</p><p>Elevation: <b>SRTM</b> (NASA/USGS) via the AWS Terrain Tiles.</p>'],
  ['A note', '<p>The Institute of Engineering, Tribhuvan University and Pashchimanchal Campus are real; this is an unofficial fan game and the campus has not endorsed it. The story is fictional. Campus officials appear by name as a tribute, in friendly roles only.</p>'],
];

export function credits(host: MenuHost, sfx: Sfx, onBack: () => void): void {
  const ov = host.open('m-ov');
  const shell = el('div', 'm-shell');
  shell.append(el('div', 'm-head', '<div><div class="m-eyebrow">Campus Quest</div><h1 class="m-h1">Credits</h1></div>'));
  const body = el('div', 'm-body');
  const scroll = el('div', 'm-credits');
  scroll.append(el('p', 'm-credits__lead', 'A true-to-scale IOE Pashchimanchal Campus, Lamachaur, Pokhara, built in the browser from open map data, a drone survey and free assets (CC0; the drones and Sumit\'s hoodie CC-BY).'));
  const grid = el('div', 'm-credits__grid');
  for (const [h, html] of SECTIONS) grid.append(el('section', '', `<h3>${h}</h3>${html}`));
  scroll.append(grid);
  body.append(scroll);
  const foot = el('div', 'm-foot', `<div class="m-hints">${hint(['↑', '↓'], 'Scroll')}${hint(['Esc'], 'Back')}</div>`);
  const back = el('button', 'm-btn m-btn--amber', 'Back');
  back.type = 'button';
  back.onclick = () => {
    sfx('back');
    onBack();
  };
  const acts = el('div', 'm-acts');
  acts.append(back);
  foot.append(acts);
  shell.append(body, foot);
  ov.append(shell);
  back.focus({ preventScroll: true });
  host.keyHandler = (e) => {
    if (isBack(e)) {
      e.preventDefault();
      sfx('back');
      onBack();
    } else if (isUp(e) || isDown(e)) {
      e.preventDefault();
      scroll.scrollBy({ top: isUp(e) ? -80 : 80, behavior: 'smooth' });
    }
  };
}
