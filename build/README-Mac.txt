CAMPUS QUEST
Version {VERSION} for Mac
Sumix Developers

{ABOUT}


WHICH DOWNLOAD
Two zips hold the same game, one for each kind of Mac:
  CampusAdventure-Mac-AppleSilicon.zip   Macs with Apple silicon: M1, M2, M3, M4 and later
  CampusAdventure-Mac-Intel.zip          Macs with an Intel processor
Not sure? Apple menu > About This Mac. "Chip: Apple M..." means Apple silicon; "Processor: ... Intel" means Intel.


INSTALLING
1. Double-click the zip ({ZIP_SIZE}) to unzip it (Safari may already have done this). You get a folder holding
   Campus Quest and this README.
2. Drag Campus Quest into your Applications folder.
3. Open it. The first time, macOS says "Campus Quest" Not Opened: Apple could not verify that it is free of
   malware. That is because the game is not signed with a paid Apple Developer ID (see KNOWN LIMITATIONS),
   not because anything is wrong with it. Click Done.
4. Open System Settings > Privacy & Security and scroll down to Security, where it says "Campus Quest" was
   blocked. Click Open Anyway, then Open Anyway again, and type your Mac's password if it asks.
   (On macOS 13 Ventura or 14 Sonoma you can instead Control-click Campus Quest in Applications, choose Open,
   then Open.)
From then on it opens like any other app, from Launchpad, Spotlight or the Applications folder.

If macOS says "Campus Quest is damaged and can't be opened" instead, open Terminal (Applications > Utilities)
and run this one line, then open the game again:
    xattr -cr "/Applications/Campus Quest.app"

Nothing else is needed: no internet connection, browser or other software. The game takes about {APP_SIZE}
of disk space.


SYSTEM REQUIREMENTS
  - {MIN_MACOS} or later
  - Apple silicon: any Mac with an M1 chip or later. Intel: a Mac from 2017 or later
  - 8 GB memory (16 GB recommended)
  - 1 GB free disk space
  - On an Intel Mac or a MacBook Air, start with the Low graphics preset (Settings > Display > Graphics quality)
  - A mouse is best; a trackpad works. Headphones help (sound tells you where drones are)


SAVES
Progress saves automatically as you play: the story's missions and clues, coins, Kalki's upgrades and paint, and
all settings (graphics, sound, controls). They are kept for each Mac user in
    ~/Library/Application Support/Campus Quest
(in Finder: Go > Go to Folder, then paste that line), not inside the app, so they survive updates and
reinstalls. To carry your progress to another Mac, copy that folder there.


CONTROLS (keyboard and mouse; a game controller works too, see Controls in the game's menu)
On foot
  W A S D / arrow keys   Move (relative to the camera)        Mouse          Look around
  Shift (hold)           Run; a jog that builds into a sprint Space          Jump, climb a ledge, vault a wall
  Q (hold)               Crouch (Ctrl works too)              E              Talk, use, pick up, get into Kalki
  K                      Call Kalki to you                    X              Take cover
  Click or F             Swing the T-scale                    Tab (hold)     Weapon wheel
Driving Kalki
  W / S                  Accelerate / brake and reverse       A / D          Steer
  Shift (hold)           Boost (once unlocked)                Space (hold)   Handbrake and drift
  E                      Get out                              C              Chase or cockpit camera
  L                      Headlights                           R (hold)       Flip back over
Anywhere
  Esc or P               Pause                                M              Campus map
  G                      Garage (once Kalki is unlocked)      Ctrl+Cmd+F     Full screen / windowed
  Cmd+Q                  Quit (progress is already saved)     Cmd+H          Hide the game


{STORIES}


KNOWN LIMITATIONS
  - The game is not signed with an Apple Developer ID nor notarised by Apple (both need Apple's paid developer
    programme), so macOS asks you to allow it once: see INSTALLING.
  - The first start takes a little longer while the game prepares its graphics.
  - If the frame rate is low, pick Low in Settings > Display > Graphics quality. The game also lowers its
    resolution by itself when frames run slow.
  - Every character speaks in a recorded voice of their own. Settings > Audio > Character voices sets how loud
    they are (0% turns them off); the subtitles always show every line.
  - There is no automatic update: to update, replace Campus Quest in Applications with the new one (your saves
    are kept).


UNINSTALLING
Drag Campus Quest from Applications to the Bin. Your saves stay in ~/Library/Application Support/Campus Quest;
delete that folder too to remove them.


(c) 2026 Sumix Developers. Credits for the free assets the game uses are in the game's Credits screen.
