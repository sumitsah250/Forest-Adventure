// What the desktop releases say about themselves (the Windows installer, scripts/build-desktop.mjs, and the Mac
// app, scripts/build-mac.mjs): which story they hold, and the words for their READMEs and the installer.
//
// The release holds story 2 only ("Blackout at WRC"): the game plays it and nothing else, no story picker.
// CAMPUS_STORY=1, 2 or 3 picks another single story; CAMPUS_STORY=all ships all three with the picker.

export const STORIES = {
  1: { name: 'Lockdown Night', blurb: 'The original story, 16 missions: one night locked in on campus.' },
  2: { name: 'Blackout at WRC', blurb: 'One night to clear your name, 10 missions. At 6:52 PM the power dies, MITRA, the campus AI, locks every gate and names you as the intruder. Find out who really did it before sunrise.' },
  3: { name: 'Seven Days to Showtime', blurb: '35 missions over the week before Tech Fest: parts vanish, files are copied, and a delivery rider keeps slipping in.' },
};

/** CAMPUS_STORY, checked: '1', '2', '3' or 'all' (default '2'). Exits on anything else. */
export function storyChoice() {
  const story = process.env.CAMPUS_STORY ?? '2';
  if (!['1', '2', '3', 'all'].includes(story)) {
    console.error(`CAMPUS_STORY must be 1, 2, 3 or all (got ${story})`);
    process.exit(1);
  }
  return story;
}

/** The build's environment: VITE_STORY_LOCK for vite (empty = all stories). */
export const storyEnv = (story) => ({ VITE_STORY_LOCK: story === 'all' ? '' : story });

/** The one story a release holds, or null for all three. */
export const oneStory = (story) => (story === 'all' ? null : STORIES[story]);

/** The README's opening paragraph. */
export function aboutText(story) {
  const one = oneStory(story);
  return one
    ? `Campus Quest: ${one.name}. An open-world 3D adventure at IOE Paschimanchal Campus (WRC), Pokhara.\n${one.blurb}\nWith Kalki the dune buggy, the Go-Kart Grand Prix, mini-games, and the whole campus to explore on foot.`
    : 'An open-world 3D adventure set at IOE Paschimanchal Campus (WRC), Pokhara. Three stories, Kalki the dune buggy,\nthe Go-Kart Grand Prix, mini-games, and the whole campus to explore on foot.';
}

/** The README's story section. */
export function storiesText(story) {
  const one = oneStory(story);
  return one
    ? `THE STORY\n${one.name}: ${one.blurb}\nThe game starts with your name and roll number, then the night begins. Your progress saves as you play;\nContinue on the main menu picks up where you left off.`
    : `STORIES\nChoose a story on the main menu. Each keeps its own progress; coins, upgrades and paint are shared.\n${[1, 2, 3].map((v) => `  ${STORIES[v].name.padEnd(24)} ${STORIES[v].blurb}`).join('\n')}`;
}

/** Wraps long lines at 110 characters, for the plain-text READMEs. */
export const wrap = (s) => s.split('\n').map((line) => line.replace(/(.{1,110})(\s+|$)/g, '$1\n').trimEnd()).join('\n');

export const mb = (b) => `${Math.round(b / (1024 * 1024))} MB`;
