// Every piece of V2 story text: dialogue, radio, documents, objectives, puzzle wording, reward
// cards and cutscene subtitles. Edit wording here; nothing in this file is logic.
//
// Rules (checked by `npm run check:story`):
//   - One string in a `lines` list is one subtitle card: at most two short sentences.
//   - {name} and {roll} are replaced with what the player typed at the start.
//   - The seven real staff members get short, kind helper lines only.
//   - MITRA speaks at mission start, when the player is spotted, and at mission end.
//     Missions 1-6: cold and bureaucratic. After mission 7: confused and honest. After 9: a dry ally.

export const T = {
  title: {
    // Story picker on the title screen (story 1's name and tag are in story/v1.ts).
    pick: 'Choose your story',
    name: 'Blackout at WRC',
    tag: 'The new story · 10 missions',
    blurb: 'The night before the tech fest, the campus AI locks every gate and names <b>you</b> as the intruder. Ten missions, one night, one dune buggy called <b>Kalki</b>. Find who really did it before the exam paper leaks at 6 AM.',
  },

  props: {
    festBanner: 'WRC TECH FEST · TOMORROW',
    festBannerSub: 'IOE PASHCHIMANCHAL CAMPUS',
  },

  /**
   * MITRA's one-liners when a drone spots the player: one act per list (missions 1-3, 4-7, 8-10).
   * Never the same line twice in a row, at most one every 6 seconds.
   */
  mitraSpotted: {
    act1: [
      'Movement detected. Please hold still for processing.',
      'There you are, {name}. The attendance register thanks you.',
      'Running on campus after hours? That is a fifty rupee fine.',
      'Intruder located. Please queue at the Exam Section.',
      'Roll {roll}, your file is getting longer.',
      'Searchlight engaged. Smile for the report.',
      'Unauthorised student detected. This will go on your marksheet.',
      'You are not on the fest volunteer schedule for this. I checked.',
    ],
    act2: [
      'I see you. My records still say you did it… mostly.',
      'Detected again, {name}. The rain does not hide you.',
      'Hold still. I am trying to be sure about you.',
      'Movement in the dark. Probably you… probably.',
      'Spotted. My orders say stop you… my logs say otherwise.',
      'Drone contact. I would like this to be a misunderstanding.',
      'You again. Either you are guilty… or very, very persistent.',
      'Searchlight on you. Please do not make it worse.',
    ],
    act3: [
      'That drone is not mine any more. Move!',
      'Firewall unit, it sees you! Get out of its light.',
      'Careful, {name}. Those eyes belong to the firewall.',
      'His drones have you. I am working on it… hold on.',
      'Out of the light, now! I cannot override that unit.',
      'They see you… and I see them. Keep moving.',
      'Firewall drone locked on. Break line of sight!',
      'Not one of mine. Go left… then wait.',
    ],
  },

  /** Clue cards, the evidence board, the sunrise clock and the campus screens. */
  clueUi: {
    gold: 'Clue found',
    silver: 'Asha found this',
    boardTitle: 'Evidence board',
    boardSub: 'Three people were on campus late. Every card you find is pinned here.',
    boardOther: 'Unclear',
    boardEmpty: 'No cards yet.',
    boardClose: 'Back',
    pin: 'Pin to board',
    pinned: 'Pinned',
    pinNothing: 'That line proves nothing on its own.',
    pinLocked: 'The board opens later tonight.',
    lookCloser: 'Look closer',
    accuseTitle: 'Who did it?',
    accuseSub: 'Pick a suspect, then put one card on each question.',
    accusePick: 'Tap a suspect to begin.',
    accuseGo: 'Accuse',
    accuseWeak: 'That does not prove it. Try other cards.',
    accuseWrong: 'MITRA: {name}? These cards say otherwise. That cost you 15 minutes.',
    accuseRight: 'It all points one way.',
    retryPart: 'Retry this part',
    accuseHint1: 'Hint: the green cards clear Jay and Asha. Who signed out at 6:30 but never left?',
    accuseHint2: 'Hint: the glowing cards answer the questions. Tap a glowing card, then tap a question.',
    accuseHint3: 'Still stuck? Let the board fill itself in.',
    accuseSolve: 'Solve it for me',
    clock: '{min} min to spare',
    screenIntruder: 'INTRUDER',
    screenReopened: 'CASE REOPENED',
    screenHero: 'HERO OF WRC',
    doorCut: 'The drone cut through the door!',
    doorCutting: 'Drone cutting the door: {s} s',
  },

  /** Mini-games (src/campus/minigames/). */
  mini: {
    bubble: {
      holdOk: 'Level. The wall will sit true.',
      holdFail: 'The bubble would not settle. Try again.',
      holding: 'Hold it… {p}%',
      find: 'Centre the bubble between the marks. {s} s',
    },
    tuner: {
      find: 'Turn the dial until the waves match. {s} s',
      locked: 'Locked on… {p}%',
      ok: 'Signal clear. The call comes through.',
      fail: 'Only static. Try the dial again.',
      jammed: 'MITRA is jamming the band. Chase the signal as it drifts.',
    },
    pong: {
      score: 'You {a} : {b} Jay',
      serve: 'First to five. Drag, or use W / S or the arrows.',
      ok: 'You beat Jay, {a} to {b}.',
      fail: 'Jay wins, {b} to {a}. He is smiling, at least.',
    },
    generator: {
      status: 'Pulls: {n} of 3 · {s} s',
      hint: 'Pull (tap, or press Space) when the marker hits the green.',
      miss: 'Too early or too late. The rhythm starts again.',
      ok: 'Brrrm! The generator catches.',
      fail: 'It coughed and died. Find the rhythm and try again.',
    },
    bug: {
      status: 'Tap the line with the bug · {s} s',
      ok: 'Found it in {s} s.',
      fail: 'Time is up. The bug was on line {n}.',
      wrong: 'Not that line. The bug was on line {n}.',
    },
  },

  /** Help for players who are stuck: skips and extra time (decision 44). */
  easy: {
    skip: 'Skip this puzzle',
    skipMini: 'Skip',
    skipped: 'On with the story.',
    skippedHead: 'Skipped.',
    easier: 'Take your time: you get longer on this try.',
    failTitle: 'Mission failed',
    stuck: 'This part keeps tripping you up. Try it again, or skip it and carry on with the story.',
    skipPart: 'Skip this part',
  },

  /** Mini-games between missions (interludes.ts). */
  interlude: {
    play: 'Play',
    skip: 'Skip',
    again: 'You have played this before.',
    menu: 'Mini-games',
    menuTitle: 'Mini-games',
    menuSub: 'Every mini-game you have played, plus the daily Bug Hunt.',
    back: 'Back',
    reward: '+{n}◈',
    dailyDone: 'Daily Bug Hunt solved today. Come back tomorrow for a new snippet.',
    dailyNew: 'Daily Bug Hunt: +{n}◈ for today\'s snippet.',
    scout: 'Scout drone ready: every drone in the next mission shows on your map.',
    boost: 'Boost charge stored: Kalki refills once when the boost runs dry.',
    boostUsed: 'Boost charge used. Kalki is full again!',
  },

  /** After mission 9: free roam until the player walks to the Exam Section. */
  longWait: {
    obj: 'Walk to the Exam Section when you are ready',
    sub: 'Nothing happens until you go. Talk to people, find shards, or rest.',
    label: 'Exam Section',
    krishnaPrompt: 'Talk to Krishna Dai',
    krishna: [
      'Still awake? Me too… and tonight, the chiya\'s free.',
      'People say Sumit dai built MITRA all alone… then warned the committee it was dangerous.',
      'They shelved his report and handed MITRA to the Exam Section. He never forgave them, they say.',
    ],
  },

  /** Old story riddles, now bonus riddles that memory shards unlock. */
  shardRiddle: {
    who: 'MITRA',
    role: 'memory shard',
    intro: 'A memory came back with that shard. It is… a riddle about a place on campus.',
    found: 'Riddle solved! +{n}◈',
    near: 'This is the place! Find it…',
  },

  /** Asha hands over a clue the player missed, at the end of its mission (it becomes a silver card). */
  ashaFound: {
    c3: 'Krishna Dai told me what he saw at 6:55. It\'s on the board.',
    c4: 'I found a yellow lanyard strap by the Auditorium. Pinned it.',
    c5: 'There was a grey hoodie thread caught on the MSC Hostel fence. Pinned.',
    c14: 'A red pen-drive cap, lying by the NESS steps. Pinned.',
    c6: 'Jay bolted the second I said "server room". That goes on the board.',
    c7: 'I copied the library register. Jay was there from 6:40 to 7:15.',
    c8: 'That note in "Ethics of AI"… it\'s mine. I pinned it anyway.',
    c11: 'Mama\'s register says Sumit signed out at 6:30. But his bike never left.',
    c12: 'The console log says sumit.dev, then my account, at 6:55. Pinned.',
  } as Record<string, string>,

  /** Screens outside the missions: name entry, the fest demo leaderboard, the location card. */
  screens: {
    nameTitle: 'Who are you?',
    nameSub: 'MITRA will use these. Please be accurate. It already thinks you are a criminal.',
    nameLabel: 'Your name',
    namePlaceholder: 'e.g. Sita Thapa',
    rollLabel: 'Roll number',
    rollPlaceholder: 'e.g. PAS078BCT001',
    nameStart: 'Start',
    nameSave: 'Save',
    nameNeeded: 'Type a name first.',
    nameMenu: 'Player: {name} · {roll}',
    demoBoard: 'Fastest escapes',
    demoBoardSub: 'Mission 1 · Lights Out',
    demoYourTime: 'Your escape: {time}',
    demoNext: 'Next player',
    demoEmpty: 'No escapes yet. Be the first!',
    demoReset: 'Leaderboard cleared.',
    demoHint: 'Staff: hold the title for 3 seconds to clear the board.',
  },

  m1: {
    title: 'Lights Out',
    location: 'EXAM SECTION',
    brief: 'Blackout. Drones. MITRA says it was you.',
    mitraStart: [
      'Power failure logged at 6:52 PM. Lockdown rule applied: protect the exam.',
      'Intruder identified: {name}, roll {roll}. Please remain where you are.',
    ],
    ashaRun: ['That wasn\'t you, I know it wasn\'t. Get behind the RIC, and stay out of the drone lights!'],
    stealthObj: 'Reach Asha behind the RIC',
    stealthLabel: 'Asha',
    ashaMeet: [
      'I run MITRA for the Exam Section, and it\'s never lied before. Someone fed it your name.',
      'I\'ve got wheels. Don\'t laugh.',
    ],
    kartObj: 'Jump into Kalki!',
    driveObj: 'Lose the drone. Drive through the rings!',
    mitraEnd: [
      'Main gate sealed. The breach report on {name} goes to the Campus Chief at 6:00 AM.',
      'You have one night. Personally… I suggest sleep.',
    ],
    ashaEnd: [
      'Every gate\'s shut. And at six, the exam paper leaks… under your login.',
      'So we find out who really did this. Tonight.',
    ],
    card: 'KALKI IS YOURS. Press K to call it anywhere. Upgrade it in the Garage.',
  },

  m2: {
    title: 'Pit Stop',
    location: 'AUTOMOBILE WORKSHOP II',
    brief: 'Fuel up, then beat the drones to the Power House.',
    dhungana1: [
      'Kalki\'s out, in a lockdown? Then she\'d better run well.',
      'She\'s low on fuel. Prime the pump… three clean strokes.',
    ],
    pumpLabel: 'Kalki\'s fuel pump',
    pumpObj: 'Prime Kalki\'s fuel pump',
    pumpTitle: 'Prime the fuel pump',
    pumpClue: 'Hit SPACE in the green.',
    dhungana2: [
      'Full tank. And listen to her… she sounds healthy.',
      'The drones are closing the Power House road. Drive carefully… but drive now.',
    ],
    driveObj: 'Race the ring road before drones seal the Power House',
    sumit: [
      'Hey, I\'m Sumit. I, uh, built MITRA, back when I studied here.',
      'Call me Sumit dai. My own AI locked me in… can you believe it?',
      'So, let me help. I know every cable on this campus.',
      'Take radio channel 4. Less static… usually.',
    ],
    sumitObj: 'Talk to the man at the Power House',
    card: 'FREE TUNE-UP: Dhungana sir fitted new tyres (+1 grip).',
  },

  m3: {
    title: 'Backup Power',
    location: 'POWER HOUSE',
    brief: 'One fuse, five breakers, ninety seconds.',
    bhattarai1: [
      'Good, you came. Listen, the backup bus needs one spare fuse.',
      'There\'s one at the Electrical Lab door. Bring it, and we\'ll have light.',
    ],
    fuseObj: 'Fetch the spare fuse from the Electrical Lab',
    fuseLabel: 'Spare fuse',
    sumitRadio: [
      'Sumit dai here. There\'s a drone cutting through that door… so be quick, yeah?',
      'These locks came down at 6:55 sharp. Bad luck for all of us, huh?',
    ],
    bhattarai2: ['Well done. Now the breakers… set them to exactly 19.'],
    breakerLabel: 'Backup bus breakers',
    breakerObj: 'Set the backup breakers',
    breakerClue: 'Make exactly 19.',
    breakerWhy: '19 = 16 + 2 + 1, which is 10011 in binary.',
    bhattarai3: [
      'There… the lights are back. Thanks to you.',
      'Kalki charged up while we worked. Hold SHIFT when you need a boost.',
    ],
    mitraEnd: [
      'Power restored. Displaying the intruder on all screens.',
      'I was told to protect the exam. From you.',
    ],
    card: 'KALKI BOOST unlocked. Hold SHIFT while driving.',
  },

  m4: {
    title: 'The Witness',
    location: 'CAFETERIA',
    brief: 'A witness, dropped clues, and rain on the way.',
    krishna1: [
      'Around 6:55, someone came out of the server room. Grey fest hoodie… and a red pen drive.',
      'They dropped a few things, by the Auditorium and the hostel. Go now, before the rain washes them away!',
    ],
    collectObj: 'Find the dropped clues before the rain takes them',
    lanyard: 'Torn yellow lanyard strap',
    thread: 'Grey hoodie thread',
    cap: 'Red pen-drive cap',
    krishna2: [
      'A yellow strap? Hmm… students wear blue, only visitors get yellow.',
      'And half the campus owns that grey hoodie. So… be careful who you blame.',
    ],
    ashaBoard: [
      'Three of us were here late. Jay… me… and Sumit dai.',
      'So all three go on the board. And yes… I put myself up there too.',
    ],
    ashaEnd: ['The bank above the ground is sliding! Chhetri sir needs hands at the parapet, now.'],
    card: 'EVIDENCE BOARD unlocked: three faces, and every clue you find.',
  },

  m5: {
    title: 'Landslide',
    location: 'WRC PARAPET',
    brief: 'The hill is sliding. Sandbags, now.',
    chhetri1: [
      'Thank you for coming out in this rain. The bank is moving… we need a sandbag wall.',
      'But first, my dumpy level, please. Someone left it at the Tennis Court.',
    ],
    levelObj: 'Fetch the dumpy level from the Tennis Court',
    levelLabel: 'Dumpy level',
    raju1: [
      'Sandbags, in this storm? Bro, I already have two back papers… what\'s one more disaster, right?',
      'Four piles by the workshops. I\'ll load, you drive… deal?',
    ],
    sandObj: 'Load four sandbags',
    sandLabel: 'Sandbags',
    gotoObj: 'Rush the sandbags to the WRC Parapet',
    gotoLabel: 'Landslide',
    bubbleLabel: 'Level the wall',
    bubbleObj: 'Level the sandbag wall',
    bubbleTitle: 'Dumpy level',
    bubbleClue: 'Centre the bubble and hold it there.',
    wallLabel: 'Retaining wall check',
    wallObj: 'Check the wall can hold',
    wallClue: 'Soil 18 kN/m³ × wall 2 m = ? kPa',
    wallWhy: '18 kN/m³ × 2 m = 36 kPa.',
    chhetriRadio: ['The wall is holding. Fine work, both of you.'],
    ashaEnd: [
      'I asked Jay where he was at 6:55, near the server room.',
      'He just dropped his sandbag and ran. Grey hoodie and all.',
    ],
    card: 'NEW PAINT for Kalki: Monsoon Blue.',
  },

  m6: {
    title: 'Silent Shelves',
    location: 'WRC LIBRARY',
    brief: 'The catalogue is wiped. Paper never forgets.',
    khanal1: [
      'The catalogue is wiped… but paper doesn\'t forget. My register is locked in the desk.',
      'Three borrowed books hold the code. Could you bring them back for me, please?',
    ],
    collectObj: 'Recover the three borrowed books',
    bookLogic: 'Digital Logic (call no. …4)',
    bookData: 'Data Structures (call no. …7)',
    bookEthics: 'Ethics of AI (call no. …2)',
    khanal2: [
      'All three… and dry! Thank you.',
      'The desk code is their call numbers, in shelf order: Logic, Data, Ethics.',
    ],
    deskLabel: 'Librarian\'s desk',
    deskObj: 'Unlock the librarian\'s desk',
    deskTitle: 'Librarian\'s desk lock',
    // The call numbers flash by only as the books are picked up, so the spines are on the lock too (jumbled).
    deskClue: 'The spines you brought back: Ethics of AI …2 · Digital Logic …4 · Data Structures …7. Enter the last digits in shelf order: Logic, Data, Ethics.',
    deskWhy: 'Logic (4), Data (7), Ethics (2): 472.',
    registerTitle: 'Library register (paper)',
    register: [
      '6:40 PM  IN   Jay. Reading hall, seat 14.',
      '7:15 PM  OUT  Jay. Signed at the desk.',
    ],
    noteTitle: 'Note inside "Ethics of AI"',
    note: [
      'Rule 1 for MITRA: protect the exam. No exceptions.',
      'The handwriting is Asha\'s.',
    ],
    ashaEnd: [
      'Yes… I wrote that rule. Two years ago, when the Exam Section put me in charge of MITRA.',
      'I never thought anyone would aim it at a student. I just need a min—',
    ],
    card: 'The register clears Jay. The note points at Asha.',
  },

  m7: {
    title: 'Signal Hunt',
    location: 'GNSS RECEIVER TEST STATION',
    brief: 'Two bearings, four drones, one relay.',
    sumitStart: [
      'Sumit dai here. Asha\'s not answering… so you get me, lucky you.',
      'MITRA talks to its drones through a hidden relay. I, uh… designed it that way.',
      'Two bearings, and we\'ve got it.',
    ],
    bhurtyal: [
      'Take your first bearing at the GNSS station, then a second one at Sahid Abinash Statue.',
      'Hold the peak steady and the lines will cross. You\'ll do well, don\'t worry.',
    ],
    bearing1Label: 'Bearing 1',
    bearing1Obj: 'Take a bearing at the GNSS station',
    bearing1Title: 'Bearing 1: GNSS station',
    bearing1Clue: 'Find the peak. Hold it.',
    gotoObj: 'Go to Sahid Abinash Statue for the second bearing',
    bearing2Label: 'Bearing 2',
    bearing2Obj: 'Take the second bearing',
    bearing2Title: 'Bearing 2: Sahid Abinash Statue',
    bearing2Clue: 'Again. Peak, hold.',
    sumitCross: [
      'The lines cross at the Saraswati Temple. Four drones… yeah, I count four.',
      'Stay out of the lights. I\'d come myself, but… you know, my knee.',
    ],
    stealthObj: 'Reach MITRA\'s relay at the Saraswati Temple',
    relayLabel: 'MITRA relay',
    lockLabel: 'Relay pattern lock',
    lockObj: 'Crack the relay\'s pattern lock',
    lockClue: 'Watch. Repeat.',
    pullLabel: 'MITRA relay',
    pullObj: 'Pull the relay out of its mast',
    pullPrompt: 'Hold E to pull the relay',
    c6Mitra: 'Order received 6:55 PM. Account: agurung.',
    c6Mitra2: 'Terminal: EXAM-CONSOLE-01. I never checked… whose hands typed it.',
    mitraEnd: [
      'Relay offline. I… I remember an order.',
      'Time 6:55 PM, account agurung. Terminal EXAM-CONSOLE-01.',
    ],
    sumitEnd: [
      'Wait, did it say something? Never mind… it\'s confused.',
      'Bring that relay to me. I\'ll keep it safe, don\'t worry.',
    ],
    card: 'MEMORY SHARDS now glow around campus. NEW PAINT for Kalki: Tihar Marigold.',
  },

  m8: {
    title: 'Runaway Drone',
    location: 'EAST RING ROAD',
    brief: 'Catch the drone. Floor it.',
    mitraStart: [
      'A courier unit is leaving with my backup key. I did not order that.',
      'I do not know who did. This is… new, for me.',
    ],
    chaseObj: 'Catch the courier drone',
    keyLogTitle: 'Backup key: door log',
    keyLog: [
      'RIC lab door. Badge agurung IN 6:40 PM.',
      'Badge agurung OUT 7:02 PM. No exit in between.',
    ],
    ashaEnd: [
      'I am at the Hostel Guard Room. Sorry I went quiet.',
      'I was in the RIC until 7:02. Someone else used my account… not me.',
    ],
    card: 'FREE TUNE-UP: engine +1. TIME TRIAL unlocked on the east ring road.',
  },

  m9: {
    title: 'Who Did It?',
    location: 'HOSTEL GUARD ROOM',
    brief: 'A register, two bugs, one name.',
    bahadur1: [
      'Every name goes in this register. Power or no power.',
      'Read it yourself. One line… does not sit right with me.',
    ],
    guardRegisterTitle: 'Guard register',
    guardRegister: [
      '6:30 PM  OUT  Sumit, visitor (alumnus). Signed.',
      'Night round, 11:05 PM: his motorbike is still in the motorcycle parking.',
    ],
    tiwari1: [
      'Asha sent me the server code. Two lines in it… were planted.',
      'Take your time. Read it carefully, and you\'ll see them.',
    ],
    sourceLabel: 'Exam server source',
    bug1Obj: 'Find the first planted bug',
    bug1Title: 'guard.c: find the planted bug',
    bug1Clue: 'Lock only on a real intruder. Which line is wrong?',
    bug1Lines: ['int intruder = sensor_read(GATE);', 'if (intruder = 1) {', '    lock_all_gates();', '    blame(last_card_swiped());', '}'],
    bug1Why: '"intruder = 1" assigns instead of comparing, so the gates always lock and the last card swiped is always blamed. It should be "intruder == 1".',
    bug2Obj: 'Find the second planted bug',
    bug2Title: 'exam.c: find the second bug',
    bug2Clue: 'Release to 5 halls, then stop. Which line?',
    bug2Lines: ['int halls = 5;', 'for (int i = 0; i <= halls; i++) {', '    release_paper(hall[i]);', '}', 'log("papers released");'],
    bug2Why: '"i <= halls" runs once too many (i = 5) and reads past the end of the list. That extra "release" is the email that goes out at 6:00 AM. It should be "i < halls".',
    tiwari2: [
      'One bug blames whoever swiped their card last. The other mails out the paper at 6:00 AM.',
      'But the console kept its own log. Look who typed them.',
    ],
    consoleTitle: 'EXAM-CONSOLE-01: log',
    console: [
      '6:55 PM  login sumit.dev. Switch user: agurung.',
      '6:55 PM  two patches pushed from a USB drive.',
    ],
    tiwariBoard: [
      'Every card you found is on that board. Now… put a name to it.',
      'One card for each question. Be fair… and be sure.',
    ],
    sumitEnd: [
      'You were supposed to be simple.',
      'Carry the blame, open the gates. That was all you had to do.',
      'I told them MITRA was dangerous in the wrong hands. Tonight… I am the wrong hands.',
    ],
    mitraEnd: [
      'A firewall has gone up around the exam server. It is not mine.',
      'I am with you now. And for the record… I was always polite.',
    ],
    card: 'CASE CLOSED: Sumit, the hacker who built MITRA, did it. The paper still leaks at 6:00 AM.',
  },

  m10: {
    title: 'Before Sunrise',
    location: 'EXAM SECTION',
    brief: 'Firewall, modules, one last chase. 6 AM.',
    mitraStart: [
      '5:20 AM. Forty minutes… and I would very much like my campus back.',
      'Get to the exam console. I will count the firewall layers down for you.',
    ],
    stealthObj: 'Reach the exam console at the Exam Section',
    consoleLabel: 'Exam console',
    fw1Label: 'Firewall layer 1',
    fw1Obj: 'Break firewall layer 1',
    fw1Clue: 'Make exactly 45.',
    fw1Why: '45 = 32 + 8 + 4 + 1, which is 101101 in binary.',
    mitraHint: ['Layer one is down. The second is a handshake: repeat exactly what you see.'],
    fw2Label: 'Firewall layer 2',
    fw2Obj: 'Break firewall layer 2',
    fw2Clue: 'Repeat the handshake.',
    ashaModules: [
      'The firewall\'s down! But three of MITRA\'s core modules are still out there.',
      'Power House, Electrical Lab, Machining Workshop… take Kalki!',
    ],
    modulesObj: 'Collect MITRA\'s core modules',
    moduleA: 'Core module α',
    moduleB: 'Core module β',
    moduleC: 'Core module γ',
    ashaBike: [
      'It\'s Sumit! He\'s on his motorbike with the red pen drive!',
      'He\'s taking the ring road to the main gate. Go, catch him!',
    ],
    chaseObj: 'Chase Sumit to the main gate',
    bikeLabel: 'Sumit',
    chaseWait: 'He is waiting on the east ring road. Get close in Kalki.',
    chaseSub: 'Stay on his tail all the way to the main gate',
    chaseGo: 'Sumit opens the main gate from his phone. After him!',
    c8Kicker: 'The longest night',
    c9Mitra: 'Main gate: closing.',
    c9Mitra2: 'You built me to protect this campus, Sumit. So… I am protecting it.',
    bahadurGate: [
      'Easy, Sumit babu. My register says you left at 6:30.',
      'The pen drive, please. Now run, child… it\'s nearly six!',
    ],
    bahadurObj: 'Talk to Mama at the main gate',
    gotoObj: 'Carry the pen drive to the RIC',
    gotoLabel: 'RIC',
    ashaRic: [
      'You got it! Plug it in, and I can undo both bugs.',
      'Then the reboot handshake. Steady hands now… steady.',
    ],
    rebootLabel: 'MITRA reboot',
    rebootObj: 'Reboot MITRA',
    rebootTitle: 'MITRA reboot handshake',
    rebootClue: 'Repeat the boot pattern.',
    choiceQuestion: 'Should MITRA remember tonight, or forget it?',
    choiceOptions: ['Remember', 'Forget'],
    mitraRemember: [
      'Good morning, {name}. I will remember tonight… and who stood by me.',
      'Exam paper sealed. Gates opening.',
    ],
    mitraForget: [
      'Good morning. I do not know you, {name}… but my logs say I owe you thanks.',
      'Exam paper sealed. Gates opening.',
    ],
    card: 'NEW PAINT for Kalki: Sunrise Gold.',
  },

  ending: {
    title: 'Sunrise Fest',
    location: 'WRC AUDITORIUM',
    brief: 'Sunrise over Machhapuchhre.',
    chief: [
      'So you\'re the student who kept our campus safe last night. Thank you.',
      'On behalf of everyone here… you are the Hero of WRC.',
    ],
    ashaRace: [
      'Oh, one more thing, hero. The Automobile Club\'s go-kart race opens the fest… and they saved a kart for you.',
      'Sign up at their desk by the start line, on the main road by the fountain. Two laps of the whole campus!',
      'Jay says he\'s going to win. Please… prove him wrong!',
    ],
    raceObj: 'Sign up for the go-kart race at the desk by the fountain',
    mitra: ['The fest is open. And please… try the chiya.'],
    c10Mitra: 'Good morning, WRC. Gates opening.',
    c10Kicker: '7:00 AM',
    c10Title: 'SUNRISE FEST',
    credits: [
      'CAMPUS QUEST: BLACKOUT AT WRC',
      'A game by Sumix Developers',
      'Set on the IOE Paschimanchal Campus, Pokhara. A fan-made story; every event in it is fiction.',
      'Map data: © OpenStreetMap contributors',
      'Every sound is synthesised in the browser',
      'Thank you for playing',
    ],
    card: 'HERO OF WRC. Free roam is open: replay missions, find every shard, set a time-trial record.',
  },

  /** The share card at the ending (1080 × 1350). */
  share: {
    button: 'Share card',
    title: 'Share your night',
    sub: 'Download the card, or share it straight from your phone.',
    download: 'Download',
    share: 'Share',
    close: 'Close',
    headline: 'HERO OF WRC',
    kicker: 'CAMPUS QUEST · BLACKOUT AT WRC',
    minutes: '{n} minutes to spare',
    stars: '{n} / {max} stars',
    remember: 'MITRA will remember this night.',
    forget: 'MITRA forgot this night, but its logs did not.',
    footer: 'I kept the campus safe before sunrise. Can you?',
    text: 'I saved WRC before sunrise with {n} minutes to spare in Campus Quest: Blackout at WRC.',
    file: 'campus-quest-hero.png',
    minutesLabel: 'minutes to spare',
  },

  /** Cutscene subtitles and title cards (cutscenes.ts). */
  cut: {
    c1Mitra: 'Power failure at 6:52 PM. Lockdown rule applied: protect the exam.',
    c1Kicker: 'Sumix Developers presents',
    c1Title: 'CAMPUS QUEST',
    c1Sub: 'Blackout at WRC',
    c2Asha: 'Meet Kalki! The Automobile Club built her.',
    c2Asha2: 'And trust me… she\'s faster than she looks.',
    gateMitra: 'Attention, all campus. {name}, roll {roll}, is the intruder.',
    gateMitra2: 'Every gate is now sealed. Thank you for your cooperation.',
  },

  /**
   * The voice test (story/v2/scenes.ts TEST_SCENES, played with ?voicetest=new or old): a short conversation in the
   * cafeteria in natural, spoken English, recorded with delivery directions (scripts/voice-lines.mjs DIRECT), to judge
   * before any story line is re-recorded. Not part of the story.
   */
  vt: {
    k1: 'Sit, sit. Chiya first… then I\'ll tell you what I saw.',
    k2: 'Around 6:55, someone came out of the server room. Grey fest hoodie… and a red pen drive.',
    j1: 'Wait, a grey hoodie? Dai, half the campus wears that hoodie… I\'m wearing it right now.',
    a1: 'Yeah, we noticed, Jay. Okay… a red pen drive, though, that\'s not nothing.',
    s1: 'Hmm. A pen drive means someone needed the console itself, not just the network.',
    m1: 'Everyone signs my register, everyone. If he was here, his name is there.',
    j2: 'Then let\'s go check it! Right now, come on.',
    m2: 'Slowly, child. It is dark, and the drones are still out there.',
    a2: 'He\'s right. Let\'s just… not get anyone hurt tonight, okay?',
    s2: 'Listen to Mama. Trust me, those drones don\'t miss much.',
    j3: 'Fine. But if I die, I\'m haunting all of you, especially Asha.',
    a3: 'You\'d get lost on the way, Jay.',
  },

  /**
   * Story scenes (story/v2/scenes.ts): the objective on the way to each scene and its marker, the planning beats'
   * choices and captions, and the lines written for the scenes. Lines already recorded are used from their missions
   * above: the same wording finds the same recording.
   */
  sc: {
    titleKicker: 'Mission {n}',
    passed: 'Mission passed',
    menuDone: 'That is enough',
    // Mission 1: the prologue at the Exam Section.
    mitraPass: 'Volunteer pass accepted. Exam Section, 6:40 PM.',
    // Mission 2.
    workshopObj: 'Drive Kalki into Automobile Workshop II',
    workshopLabel: 'Automobile Workshop II',
    ringCap: 'The ring road to the Power House. The drones are closing it.',
    powerObj: 'Find whoever is in the Power House control room',
    powerLabel: 'Power House',
    // Mission 3.
    sumitFuse: 'The backup bus takes a sixty-three amp fuse. Ceramic, not glass… the glass ones pop.',
    breakersObj: 'Bring the fuse to Bhattarai sir in the control room',
    breakersLabel: 'Control Room',
    // Mission 4.
    cafeObj: 'Find Krishna Dai in the Cafeteria',
    cafeLabel: 'Cafeteria',
    krishnaChiya: 'Sit, sit. Chiya first… then I\'ll tell you what I saw.',
    cafeBackObj: 'Take what you found back to Krishna Dai',
    ricObj: 'Meet Asha in her lab at the RIC',
    ricLabel: 'MITRA Lab',
    // Mission 5.
    civilObj: 'Get to Chhetri sir\'s office in the Department of Civil Engineering',
    civilLabel: 'Civil Engineering',
    storeObj: 'Find Jay in the Store',
    storeLabel: 'Store',
    ashaAsksJay: 'Jay, quick question… where were you at 6:55? Near the server room, maybe?',
    // Mission 6.
    libraryObj: 'Meet Khanal ma\'am at the library desk',
    libraryLabel: 'WRC Library',
    slipsPrompt: 'Three borrowing slips on the desk. Read one?',
    slipLogic: 'Digital Logic',
    slipLogicCap: 'Digital Logic, call number …4. Last seen by the IOE fountain.',
    slipData: 'Data Structures',
    slipDataCap: 'Data Structures, call number …7. Last seen at the Internet Zone.',
    slipEthics: 'Ethics of AI',
    slipEthicsCap: 'Ethics of AI, call number …2. Last seen by the BP Koirala Statue.',
    libraryBackObj: 'Bring the books to the library desk',
    // Mission 7.
    gnssObj: 'Meet Bhurtyal sir in the GIS Lab, Department of Geomatics Engineering',
    gnssLabel: 'GIS Lab',
    // Mission 8.
    ashaHostel: 'I\'m in the boys\' hostel common room, with Mama. Sorry… I went quiet on you.',
    // Mission 9.
    commonObj: 'Meet Asha and Mama in the boys\' hostel common room',
    commonLabel: 'Common Room',
    ashaTea: 'You came. Sit, have some tea… Mama made it way too sweet.',
    ashaBike: 'His bike never left. So… he never left either.',
    mamaFacts: 'Facts first, child… then names. Tiwari sir has the server code.',
    ashaFast: 'Facts first. Fine… but fast.',
    labObj: 'Meet Tiwari sir in Computer Lab 2, Department of Electronics and Computer Engineering',
    labLabel: 'Computer Lab 2',
    // Mission 10.
    planObj: 'Meet Asha and Mama in the meeting room of the Administration Block',
    planLabel: 'Meeting Room',
    ashaPlan: 'Four parts, one clock. MITRA counts, I drive… and you run.',
    planPrompt: 'The plan, on the map. Which part?',
    plan1: '1 · The exam console',
    plan1Cap: 'The firewall: two layers, at the exam console in the Exam Section.',
    plan2: '2 · Three core modules',
    plan2Cap: 'MITRA\'s core modules: the Power House, the Electrical Lab and the Machining Workshop.',
    plan3: '3 · The main gate',
    plan3Cap: 'Sumit will run for the main gate. Mama will be waiting.',
    plan4: '4 · The reboot',
    plan4Cap: 'The reboot, in the MITRA Lab at the RIC, before 5:59.',
    mamaGate: 'And Sumit babu? Leave the gate… to me.',
    // The ending.
    stageObj: 'Go to the WRC Auditorium',
    stageLabel: 'WRC Auditorium',
  },
};
