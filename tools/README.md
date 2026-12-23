# tools

## retarget_player.py: motion capture for the player

Retargets real motion capture onto the player's 22-bone rig and writes the clips (Idle, Walk, Jog, Run,
JumpStart, JumpAir, Fall, Land) into `public/assets/models/player/survivor.glb`, the file the game already
loads. The mesh, skin and textures in the file are left byte for byte as they were; re-running replaces the
clips. `src/character/playerModel.ts` (`PlayerClips`) plays them. Tuning: `docs/PLAYER_ANIMATION.md`.

### One-time setup

Blender as a Python module (`bpy` 5.3 needs Python 3.13), in a virtual environment outside OneDrive (it is about
1 GB installed):

```
py -3.13 -m venv "%LOCALAPPDATA%\hollow-creek\bpy-venv"
"%LOCALAPPDATA%\hollow-creek\bpy-venv\Scripts\python.exe" -m pip install bpy==5.3.0
```

The source clips go in `art-source/animation/` (git-ignored, like the rest of `art-source/`):

```
art-source/animation/cmu/          111_28.bvh 35_01.bvh 35_17.bvh 09_01.bvh
    from https://github.com/sfd158/cmu-mocap  (data/111/111_28.bvh, data/035/35_01.bvh, ...)
art-source/animation/mesh2motion/  jump-start.glb jump-air.glb freefall.glb jump-land.glb
    from https://github.com/Mesh2Motion/mesh2motion-app  (static/assets/human/animations/)
```

### Run

```
"%LOCALAPPDATA%\hollow-creek\bpy-venv\Scripts\python.exe" tools/retarget_player.py
```

Name clips (`... retarget_player.py Walk Run`) to check them without writing the file. Each clip prints what
it chose: the gait cycle (heel strike to heel strike), the idle loop, the pace it was recorded at, the scale
and how far the feet were moved to meet the floor.

If `scripts/build-player-model.mjs` rebuilds `survivor.glb` from the Survival Character source, run this again
afterwards: the rebuilt file has no clips.

Swapping a clip: change its entry in `CLIPS` at the top of the script (any CMU BVH, or a Mesh2Motion human
animation; other skeletons need a bone map like `CMU` or `M2M`).

### The fight library (clips-fight.glb)

Campus Quest's fist fights and melee swings (`src/campus/brawl.ts`) use 67 more clips, written to a file of their own
that the game loads only when a fight starts (`public/assets/models/player/clips-fight.glb`: the player's skeleton
nodes and the animations, no mesh; 1.5 MB):

```
"%LOCALAPPDATA%\hollow-creek\bpy-venv\Scripts\python.exe" tools/retarget_player.py --lib=fight
```

Their sources, also under `art-source/animation/`:

```
mesh2motion-all/   the whole Mesh2Motion human library (250 GLBs, CC0; it carries Quaternius' Universal Animation
                   Libraries 1 and 2 on its skeleton): every file of
                   https://github.com/Mesh2Motion/mesh2motion-app/tree/main/static/assets/human/animations
cmu-fight/         CMU takes (boxing, karate, stumbles, falls, get-ups) from https://github.com/sfd158/cmu-mocap
                   (data/<subject>/<take>.bvh): 13_17 14_01 143_23 143_24 135_04 135_07 135_11 91_59 104_13 90_16
                   111_06 113_08, and more fighting takes kept for later: boxing 13_18 14_02 14_03 15_13 17_10
                   79_08 80_10, karate blocks 135_05 135_10, punches 135_09 144_13 144_14, kicks 144_05 86_06,
                   blocks 144_07, stumbles 105_59 22_12, a duck 77_09, get-ups 111_07 111_08
quaternius-ual1/, quaternius-ual2/   the free Standard zips from OpenGameArt (the same clips; kept as source)
```

What the fight entries in `CLIPS` can say (besides `loop` and `ground`):

| Key | Meaning |
| --- | --- |
| `lib='fight'` | goes into the fight library, not survivor.glb |
| `cut=(t0, t1)` | a one-shot cut out of a longer take (seconds into the source) |
| `mirror=True` | left and right swapped (a hook from the other hand, a blow from the other side) |
| `strike='hand.L'` / `'toe.R'` / `'auto'` | the limb that lands the blow: its impact time goes in the clip's `extras.hit` (and `limb`, and where it lands, `at`); the clip is turned about the feet so the blow lands straight ahead (`aim=False` keeps the source's facing) |
| `swing=True` | a weapon's swing: the impact is where the hand, moving fast, crosses the front (not its furthest reach, the wind-up) |
| `root=True` | travel kept in the hips (a dodge, a stagger, a fall): the game moves the character by it |
| `fall=True` | `extras.land`: when the pelvis gets low (the game goes limp there); `extras.go`: a quarter of a second before the hips start to drop (the game starts the fall there) |
| `face_end=True` / `face_start=True` | mocap faces the way the actor stood at the end (get-ups) or the start (falls) |

Every one-shot also gets `extras.lie` / `from` (lying face up or down at its end / start) with the head's direction and
the pelvis's place, so a get-up can be laid over a body on the ground.

Finding a move in a long take: `--scan` prints every punch (an arm reaching out fast: straight, hook, uppercut) and
kick (a foot up high) with its time, and the pelvis height over time (falls, get-ups), for choosing `cut` windows:

```
"%LOCALAPPDATA%\hollow-creek\bpy-venv\Scripts\python.exe" tools/retarget_player.py --scan cmu:14_01.bvh cmu:135_07.bvh
```

**Mixamo** (FBX, needs an Adobe sign-in to download, so none are in the game yet): put files in
`art-source/animation/mixamo/` (FBX Binary, Without Skin, 30 fps), check one maps with
`... retarget_player.py --rig mixamo:Some_Clip.fbx`, and add `CLIPS` entries with `src='mixamo'` (any `mixamorig*:`
prefix works; the `MIXAMO` map was checked on the character pack's Mixamo rigs). ActorCore and Sketchfab need accounts
too and would need their own bone maps.
