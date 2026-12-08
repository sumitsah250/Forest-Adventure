// Introductions: the first time someone speaks to you in a story, their name card comes up (main.ts introduce):
// their name, their role as the story gives it, and the line here on who they are. In person the camera frames
// them; on the radio the card shows their portrait.
//
// Only each story's own invented characters get a line. Real members of staff are introduced by name and role
// alone, as the stories already give them, with nothing made up about them. No line gives a mystery away.

export const INTRO_LINES: Record<1 | 2 | 3, Record<string, string>> = {
  // Lockdown Night.
  1: {
    mitra: 'The campus AI: doors, cameras, drones. Tonight it has locked the campus down.',
    asha: 'Knows MITRA inside out, has Kalki\'s keys, and is on your side.',
    dai: 'Runs the cafeteria. Sees everyone who comes and goes.',
    guard: 'The night guard. Every name goes in his register.',
  },
  // Blackout at WRC.
  2: {
    mitra: 'Runs the campus, from the gates to the exam vault. Tonight it is not on your side.',
    asha: 'Runs MITRA for the Exam Section. Quick, sharp, and on the radio all night.',
    sumit: 'An old WRC student. He built MITRA, and he is very keen to help.',
    raju: 'Your batchmate. Two back papers, a grey fest hoodie, a joke for every nerve.',
    krishna: 'Runs the cafeteria. Sees everyone who comes and goes.',
    bahadur: 'The night guard. Every name goes in his register.',
  },
  // Seven Days to Showtime.
  3: {
    raju: 'Builds Rakshak-1\'s chassis. Talks to machines, and hates being blamed.',
    asha: 'Writes Rakshak-1\'s navigation. Fast, precise, and rarely wrong.',
    pema: 'Lays out the fest and the test course. Measures twice; quietly funny.',
    bahadur: 'The night guard. Knows every round, every shortcut, every name in his register.',
    krishna: 'Runs the cafeteria. Sees who comes and goes, and remembers.',
    mitra: 'The campus AI, on the radio. Connects the facts; never solves them for you.',
  },
};
