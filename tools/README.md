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
