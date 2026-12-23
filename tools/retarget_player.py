"""Real motion capture for the player: retargets mocap clips onto the player's rig and writes them,
as named animations, into the model the game already loads (public/assets/models/player/survivor.glb).

    <python with bpy> tools/retarget_player.py            (see tools/README.md for the one-time setup)

Sources (git-ignored, under art-source/animation/; see CREDITS.md):
  cmu/          CMU Graphics Lab Motion Capture Database, BVH conversion (idle, walk, jog, run)
  mesh2motion/  Mesh2Motion human animation library, CC0 (jump start, in the air, falling, landing)

What it does, in Blender (bpy):
  - imports each source (BVH or glTF) and samples every bone's world transform, in glTF axes (Y up, +Z
    forward: BVH and glTF both round-trip through Blender to exactly these);
  - retargets by world rotation relative to each skeleton's rest pose, with a per-bone correction that turns
    the source's rest direction onto the player's (CMU stands in a T-pose with splayed legs, the player in an
    A-pose), so a limb points the same way in the world as the actor's did; legs set the scale;
  - 120 fps mocap is low-pass filtered and resampled to 30 fps; hands and toes are smoothed further;
  - loops: one full gait cycle from a left heel strike to the next (the idle: the best-matching stretch of a
    few seconds), made seamless by spreading the end-to-start mismatch over the cycle;
  - relaxed shoulders: the motion capture's average collarbone lift is taken out (the arms still hang as captured);
  - walk / jog / run in place: the forward travel is removed, the natural bob and sway are kept;
  - feet on the ground: the hips are raised or lowered until the planted foot meets the floor;
  - writes the clips into the GLB's animations (mesh, skin and textures untouched; re-running replaces them),
    each gait with the ground speed it was recorded at (extras.pace, m/s).
The game plays them through PlayerClips (src/character/playerModel.ts).
"""

import json
import math
import os
import struct
import sys

import bpy
from mathutils import Matrix, Quaternion, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
MODEL = os.path.join(ROOT, 'public', 'assets', 'models', 'player', 'survivor.glb')
ANIM = os.path.join(ROOT, 'art-source', 'animation')
# Clip libraries the game loads only when it needs them (src/character/clipLayer.ts): skeleton nodes and animations,
# no mesh. A clip with lib='fight' goes into clips-fight.glb instead of survivor.glb.
LIBS = {'fight': os.path.join(ROOT, 'public', 'assets', 'models', 'player', 'clips-fight.glb')}
# Where each source's files are looked for, in order (the first sets were downloaded for the gaits; the second
# folders hold the whole Mesh2Motion library and the CMU fighting takes, see tools/README.md).
SRC_DIRS = {'cmu': ['cmu', 'cmu-fight'], 'm2m': ['mesh2motion', 'mesh2motion-all'], 'mixamo': ['mixamo']}
FPS = 30


def source_path(clip):
    for d in SRC_DIRS[clip['src']]:
        p = os.path.join(ANIM, d, clip['file'])
        if os.path.exists(p):
            return p
    raise SystemExit(f"{clip['name']}: {clip['file']} not found in {', '.join(SRC_DIRS[clip['src']])} (see tools/README.md)")

# Blender world -> glTF world: (x, y, z) -> (x, z, -y).
C = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))
UP = Vector((0, 1, 0))

# ---------------------------------------------------------------- the player's rig

PARENT = {
    'root': None, 'hips': 'root', 'spine': 'hips', 'chest': 'spine', 'neck': 'chest', 'head': 'neck',
    'shoulder.L': 'chest', 'upperArm.L': 'shoulder.L', 'foreArm.L': 'upperArm.L', 'hand.L': 'foreArm.L',
    'shoulder.R': 'chest', 'upperArm.R': 'shoulder.R', 'foreArm.R': 'upperArm.R', 'hand.R': 'foreArm.R',
    'thigh.L': 'hips', 'shin.L': 'thigh.L', 'foot.L': 'shin.L', 'toe.L': 'foot.L',
    'thigh.R': 'hips', 'shin.R': 'thigh.R', 'foot.R': 'shin.R', 'toe.R': 'foot.R',
}
BONES = list(PARENT)
ANIMATED = [b for b in BONES if b != 'root']
CHILD = {'spine': 'chest', 'chest': 'neck', 'neck': 'head', 'shoulder.L': 'upperArm.L', 'upperArm.L': 'foreArm.L',
         'foreArm.L': 'hand.L', 'shoulder.R': 'upperArm.R', 'upperArm.R': 'foreArm.R', 'foreArm.R': 'hand.R',
         'thigh.L': 'shin.L', 'shin.L': 'foot.L', 'foot.L': 'toe.L', 'thigh.R': 'shin.R', 'shin.R': 'foot.R', 'foot.R': 'toe.R'}
# Leaf bones take their parent's rest correction (the player's rig has nothing past them to aim at).
LEAF_FROM = {'hand.L': 'foreArm.L', 'hand.R': 'foreArm.R', 'toe.L': 'foot.L', 'toe.R': 'foot.R'}
SMOOTH_MORE = {'hand.L', 'hand.R', 'toe.L', 'toe.R'}

# Game bone -> (source bone whose world rotation it takes, source bone its rest direction aims at).
CMU = {
    'hips': ('Hips', None), 'spine': ('Spine', 'Spine1'), 'chest': ('Spine1', 'Neck1'), 'neck': ('Neck1', 'Head'), 'head': ('Head', None),
    'shoulder.L': ('LeftShoulder', 'LeftArm'), 'upperArm.L': ('LeftArm', 'LeftForeArm'), 'foreArm.L': ('LeftForeArm', 'LeftHand'), 'hand.L': ('LeftHand', None),
    'shoulder.R': ('RightShoulder', 'RightArm'), 'upperArm.R': ('RightArm', 'RightForeArm'), 'foreArm.R': ('RightForeArm', 'RightHand'), 'hand.R': ('RightHand', None),
    'thigh.L': ('LeftUpLeg', 'LeftLeg'), 'shin.L': ('LeftLeg', 'LeftFoot'), 'foot.L': ('LeftFoot', 'LeftToeBase'), 'toe.L': ('LeftToeBase', None),
    'thigh.R': ('RightUpLeg', 'RightLeg'), 'shin.R': ('RightLeg', 'RightFoot'), 'foot.R': ('RightFoot', 'RightToeBase'), 'toe.R': ('RightToeBase', None),
}
M2M = {
    'hips': ('pelvis', None), 'spine': ('spine_02', 'spine_03'), 'chest': ('spine_03', 'neck_01'), 'neck': ('neck_01', 'head'), 'head': ('head', None),
    'shoulder.L': ('clavicle_l', 'upperarm_l'), 'upperArm.L': ('upperarm_l', 'lowerarm_l'), 'foreArm.L': ('lowerarm_l', 'hand_l'), 'hand.L': ('hand_l', None),
    'shoulder.R': ('clavicle_r', 'upperarm_r'), 'upperArm.R': ('upperarm_r', 'lowerarm_r'), 'foreArm.R': ('lowerarm_r', 'hand_r'), 'hand.R': ('hand_r', None),
    'thigh.L': ('thigh_l', 'calf_l'), 'shin.L': ('calf_l', 'foot_l'), 'foot.L': ('foot_l', 'ball_l'), 'toe.L': ('ball_l', None),
    'thigh.R': ('thigh_r', 'calf_r'), 'shin.R': ('calf_r', 'foot_r'), 'foot.R': ('foot_r', 'ball_r'), 'toe.R': ('ball_r', None),
}

# Mixamo (FBX, "mixamorig:" bones; any prefix before the colon is ignored). Download as FBX Binary, Without Skin,
# 30 fps into art-source/animation/mixamo/ (Adobe sign-in needed: see tools/README.md).
MIXAMO = {
    'hips': ('Hips', None), 'spine': ('Spine1', 'Spine2'), 'chest': ('Spine2', 'Neck'), 'neck': ('Neck', 'Head'), 'head': ('Head', None),
    'shoulder.L': ('LeftShoulder', 'LeftArm'), 'upperArm.L': ('LeftArm', 'LeftForeArm'), 'foreArm.L': ('LeftForeArm', 'LeftHand'), 'hand.L': ('LeftHand', None),
    'shoulder.R': ('RightShoulder', 'RightArm'), 'upperArm.R': ('RightArm', 'RightForeArm'), 'foreArm.R': ('RightForeArm', 'RightHand'), 'hand.R': ('RightHand', None),
    'thigh.L': ('LeftUpLeg', 'LeftLeg'), 'shin.L': ('LeftLeg', 'LeftFoot'), 'foot.L': ('LeftFoot', 'LeftToeBase'), 'toe.L': ('LeftToeBase', None),
    'thigh.R': ('RightUpLeg', 'RightLeg'), 'shin.R': ('RightLeg', 'RightFoot'), 'foot.R': ('RightFoot', 'RightToeBase'), 'toe.R': ('RightToeBase', None),
}


def resolve_mixamo(arm):
    """MIXAMO with the armature's own bone names (whatever comes before the colon: mixamorig:, mixamorig1:...)."""
    own = {b.name.split(':')[-1]: b.name for b in arm.data.bones}
    missing = [n for pair in MIXAMO.values() for n in pair if n and n not in own]
    if missing:
        raise SystemExit(f"not a Mixamo skeleton (missing {', '.join(sorted(set(missing)))})")
    return {g: (own[s], own[a] if a else None) for g, (s, a) in MIXAMO.items()}

# ---------------------------------------------------------------- the clips (only actions the game has)
#   loop: 'gait' (one cycle, heel strike to heel strike, in place), 'idle' (best-matching stretch), False (one-shot)
#   ground: how the feet meet the floor (see ground_offset)
CLIPS = [
    dict(name='Idle', src='cmu', file='111_28.bvh', loop='idle', ground='low', window=(1.0, 30.0), length=(4.0, 7.0)),
    dict(name='Walk', src='cmu', file='35_01.bvh', loop='gait', ground='low'),
    dict(name='Jog', src='cmu', file='35_17.bvh', loop='gait', ground='low'),
    dict(name='Run', src='cmu', file='09_01.bvh', loop='gait', ground='low'),
    # The game's physics lifts the body: the take-off keeps its crouch and push but not the clip's own rise.
    dict(name='JumpStart', src='m2m', file='jump-start.glb', loop=False, ground='first', rise=False),
    dict(name='JumpAir', src='m2m', file='jump-air.glb', loop='whole', ground='air'),
    dict(name='Fall', src='m2m', file='freefall.glb', loop='whole', ground='air'),
    dict(name='Land', src='m2m', file='jump-land.glb', loop=False, ground='last'),
    # Sneaking and taking cover (the cover key, src/campus/cover.ts): a crouched idle and a crouched walk in place.
    dict(name='CrouchIdle', src='m2m', file='crouch-idle.glb', loop='whole', ground='low'),
    dict(name='CrouchWalk', src='m2m', file='crouch-walk.glb', loop='whole', ground='low'),
    # People knocked down get up with this (on their backs at the start, standing at the end), and flinch at a hit.
    dict(name='GetUp', src='m2m', file='laytoidle.glb', loop=False, ground='last'),
    dict(name='HitChest', src='m2m', file='hit-chest.glb', loop=False, ground='first'),
    dict(name='HitHead', src='m2m', file='hit-head.glb', loop=False, ground='first'),
    dict(name='Throw', src='m2m', file='grenade-throw.glb', loop=False, ground='first'),
]

# ---------------------------------------------------------------- the fight library (clips-fight.glb, loaded on demand)
# Fist fights, hit reactions, knockdowns, get-ups and the crowd round a fight (src/campus/brawl.ts). Every clip is a
# downloaded one, used whole, cut out of a longer take (`cut`, seconds into the source; times from --scan) or mirrored.
#   strike: the limb that lands the blow ('auto': whichever reaches out furthest); its time goes in extras.hit
#   root:   travel kept (the game moves the body with the hips: dodges, staggers, falls)
#   fall:   extras.land = when the pelvis gets low (the thud); get-ups: face_end (they face the way they stand up)
_F = dict(lib='fight')
_HIT = dict(loop=False, ground='first', **_F)
CLIPS += [
    # Stance: guard up, bouncing on the feet.
    dict(name='FightIdle', src='m2m', file='fighting-idle.glb', loop='whole', ground='low', **_F),
    # Punches, hand-animated (Quaternius via Mesh2Motion).
    dict(name='Jab', src='m2m', file='fighting-left-jab.glb', strike='hand.L', **_HIT),
    dict(name='Cross', src='m2m', file='fighting-right-jab.glb', strike='hand.R', **_HIT),
    dict(name='PunchJab', src='m2m', file='punch-jab.glb', strike='auto', **_HIT),
    dict(name='PunchCross', src='m2m', file='punch-cross.glb', strike='auto', **_HIT),
    dict(name='Hook', src='m2m', file='melee-hook.glb', strike='auto', **_HIT),
    dict(name='HookRecover', src='m2m', file='melee-hook-rec.glb', **_HIT),
    # Punches, motion capture (CMU boxing and punching takes).
    dict(name='BoxOneTwo', src='cmu', file='13_17.bvh', cut=(2.6, 3.75), strike='hand.R', **_HIT),
    dict(name='BoxHookR', src='cmu', file='14_01.bvh', cut=(6.3, 7.4), strike='hand.R', **_HIT),
    dict(name='BoxHookL', src='cmu', file='14_01.bvh', cut=(6.3, 7.4), strike='hand.R', mirror=True, **_HIT),
    dict(name='BoxHaymaker', src='cmu', file='14_01.bvh', cut=(36.95, 38.0), strike='hand.R', hit_after=0.3, **_HIT),
    dict(name='BoxUppercutR', src='cmu', file='14_01.bvh', cut=(34.85, 35.95), strike='hand.R', **_HIT),
    dict(name='BoxUppercutL', src='cmu', file='143_23.bvh', cut=(1.4, 2.45), strike='hand.L', **_HIT),
    # Kicks, hand-animated.
    dict(name='KickFront', src='m2m', file='kick-front.glb', strike='auto', **_HIT),
    dict(name='KickRound', src='m2m', file='kick-roundhouse.glb', strike='auto', **_HIT),
    dict(name='KickSide', src='m2m', file='kick-side.glb', strike='auto', **_HIT),
    dict(name='KickSpin', src='m2m', file='kick-spin.glb', strike='auto', **_HIT),
    dict(name='KickPush', src='m2m', file='kick-breach.glb', strike='auto', **_HIT),
    # Kicks, motion capture (CMU karate and kicking takes).
    dict(name='KarateFront', src='cmu', file='135_04.bvh', cut=(2.45, 3.9), strike='toe.R', **_HIT),
    dict(name='KarateRound', src='cmu', file='135_07.bvh', cut=(0.3, 1.75), strike='toe.R', **_HIT),
    dict(name='KarateSide', src='cmu', file='135_11.bvh', cut=(2.2, 3.7), strike='toe.R', **_HIT),
    dict(name='StreetKick', src='cmu', file='143_24.bvh', cut=(4.55, 5.9), strike='toe.R', **_HIT),
    # Defence.
    dict(name='Block', src='m2m', file='defend.glb', **_HIT),
    dict(name='DodgeLeft', src='m2m', file='dodge-left-rm.glb', root=True, **_HIT),
    dict(name='DodgeRight', src='m2m', file='dodge-right-rm.glb', root=True, **_HIT),
    dict(name='DodgeBack', src='m2m', file='dodge-back-rm.glb', root=True, **_HIT),
    dict(name='Roll', src='m2m', file='roll-rm.glb', root=True, **_HIT),
    # Taking a blow (the player's survivor.glb has HitChest and HitHead; these are their mirrors and the bigger ones).
    dict(name='HitChestM', src='m2m', file='hit-chest.glb', mirror=True, **_HIT),
    dict(name='HitHeadM', src='m2m', file='hit-head.glb', mirror=True, **_HIT),
    dict(name='HitKnockback', src='m2m', file='hit-knockback-rm.glb', root=True, **_HIT),
    dict(name='HitKnockbackM', src='m2m', file='hit-knockback-rm.glb', root=True, mirror=True, **_HIT),
    dict(name='Stumble', src='cmu', file='91_59.bvh', cut=(0.1, 2.5), root=True, **_HIT),
    dict(name='StumbleForward', src='cmu', file='104_13.bvh', cut=(0.3, 2.6), root=True, **_HIT),
    dict(name='Dizzy', src='m2m', file='dizzy.glb', loop='whole', ground='low', **_F),
    dict(name='ShakeOff', src='m2m', file='idle-shakeoff.glb', **_HIT),
    dict(name='HurtIdle', src='m2m', file='idle-hurt.glb', loop='whole', ground='low', **_F),
    dict(name='HurtWalk', src='m2m', file='walk-injured.glb', loop='whole', ground='low', **_F),
    # Going down.
    dict(name='FallA', src='m2m', file='death-a.glb', root=True, fall=True, **_HIT),
    dict(name='FallB', src='m2m', file='death-b.glb', root=True, fall=True, **_HIT),
    dict(name='FallC', src='m2m', file='death-c.glb', root=True, fall=True, **_HIT),
    dict(name='FallD', src='m2m', file='death-d.glb', root=True, fall=True, **_HIT),
    dict(name='FallSpin', src='m2m', file='death-spin-rm.glb', root=True, fall=True, **_HIT),
    dict(name='FallFace', src='cmu', file='90_16.bvh', cut=(2.1, 4.4), root=True, fall=True, face_start=True, **_HIT),
    # Getting up (GetUp, on the back, is in survivor.glb): from face down, and rolling over from the back.
    dict(name='GetUpFront', src='cmu', file='111_06.bvh', cut=(6.0, 10.6), loop=False, ground='last', face_end=True, **_F),
    dict(name='GetUpRoll', src='cmu', file='113_08.bvh', cut=(10.9, 14.0), loop=False, ground='last', face_end=True, **_F),
    # Footwork while circling in a fight (people's legs, under the guard): side steps and backing off, in place.
    dict(name='StrafeL', src='m2m', file='strafe-left.glb', loop='whole', ground='low', **_F),
    dict(name='StrafeR', src='m2m', file='strafe-right.glb', loop='whole', ground='low', **_F),
    dict(name='WalkBack', src='m2m', file='walk-backwards.glb', loop='whole', ground='low', **_F),
    # Melee weapons' swings (the T-scale, bat, machete...; src/campus/tscale.ts keeps its own timing and blade
    # sweep, the clip moves the arms): kept facing as captured (a swing's furthest reach is off to one side).
    dict(name='SwordA', src='m2m', file='sword-regular-a.glb', strike='hand.R', aim=False, swing=True, **_HIT),
    dict(name='SwordB', src='m2m', file='sword-regular-b.glb', strike='hand.R', aim=False, swing=True, **_HIT),
    dict(name='SwordC', src='m2m', file='sword-regular-c.glb', strike='hand.R', aim=False, swing=True, **_HIT),
    dict(name='SwordAttack', src='m2m', file='sword-attack.glb', strike='hand.R', aim=False, swing=True, **_HIT),
    dict(name='TwoHandSwing', src='m2m', file='two-handed-horizontal-swing.glb', strike='hand.R', aim=False, swing=True, **_HIT),
    dict(name='TwoHandSlam', src='m2m', file='two-handed-overhead-slam.glb', strike='hand.R', aim=False, swing=True, **_HIT),
    dict(name='DaggerStab', src='m2m', file='dagger-stab.glb', strike='hand.R', aim=False, swing=True, **_HIT),
    # The crowd round a fight.
    dict(name='Cheer', src='m2m', file='cheer-two-arms.glb', loop='whole', ground='low', **_F),
    dict(name='CheerOne', src='m2m', file='cheer-one-arms.glb', loop='whole', ground='low', **_F),
    dict(name='Clap', src='m2m', file='clapping.glb', loop='whole', ground='low', **_F),
    dict(name='Phone', src='m2m', file='idle-talkingphone.glb', loop='whole', ground='low', **_F),
    dict(name='FoldArms', src='m2m', file='idle-foldarms.glb', loop='whole', ground='low', **_F),
    dict(name='Cower', src='m2m', file='sit-ground-crying.glb', loop='whole', ground='low', **_F),
    dict(name='Insult', src='m2m', file='insult.glb', **_HIT),
    dict(name='Angry', src='m2m', file='angry.glb', **_HIT),
    dict(name='Victory', src='m2m', file='victory.glb', **_HIT),
    dict(name='FistPump', src='m2m', file='victory-fist-pump.glb', **_HIT),
    dict(name='Confused', src='m2m', file='confused.glb', **_HIT),
    dict(name='Help', src='m2m', file='help-one-arm.glb', **_HIT),
]


def read_glb(path):
    data = open(path, 'rb').read()
    magic, version, length = struct.unpack_from('<III', data, 0)
    assert magic == 0x46546C67, 'not a GLB'
    jlen, jtype = struct.unpack_from('<II', data, 12)
    j = json.loads(data[20:20 + jlen])
    off = 20 + jlen
    blen, btype = struct.unpack_from('<II', data, off)
    return j, bytearray(data[off + 8:off + 8 + blen])


def write_glb(path, j, binary):
    while len(binary) % 4:
        binary.append(0)
    j['buffers'][0]['byteLength'] = len(binary)
    js = json.dumps(j, separators=(',', ':')).encode('utf8')
    js += b' ' * ((4 - len(js) % 4) % 4)
    out = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(binary))
    out += struct.pack('<II', len(js), 0x4E4F534A) + js
    out += struct.pack('<II', len(binary), 0x004E4942) + bytes(binary)
    open(path, 'wb').write(out)


def node_matrix(n):
    if 'matrix' in n:
        m = n['matrix']
        return Matrix([m[0:4], m[4:8], m[8:12], m[12:16]]).transposed()
    t = Matrix.Translation(Vector(n.get('translation', [0, 0, 0])))
    r = n.get('rotation', [0, 0, 0, 1])
    q = Quaternion((r[3], r[0], r[1], r[2])).to_matrix().to_4x4()
    s = n.get('scale', [1, 1, 1])
    return t @ q @ Matrix.Diagonal((s[0], s[1], s[2], 1))


def player_rig(j):
    """The player's rest joints (world, glTF) and node indices by bone name."""
    index = {n.get('name'): i for i, n in enumerate(j['nodes'])}
    parent_of = {}
    for i, n in enumerate(j['nodes']):
        for c in n.get('children', []):
            parent_of[c] = i
    world = {}

    def w(i):
        if i in world:
            return world[i]
        m = node_matrix(j['nodes'][i])
        if i in parent_of:
            m = w(parent_of[i]) @ m
        world[i] = m
        return m
    rest = {}
    for b in BONES:
        m = w(index[b])
        rest[b] = m.to_translation()
        rot = m.to_3x3().normalized().to_quaternion()
        assert rot.angle < 1e-4, f'{b}: the runtime expects bones without rest rotation'
    return rest, index


# ---------------------------------------------------------------- sampling a source

def bvh_fps(path):
    for line in open(path):
        if line.startswith('Frame Time:'):
            return 1.0 / float(line.split(':')[1])
    return 120.0


def sample_source(clip):
    """World rotations and positions (glTF axes) of the mapped source bones, every source frame, plus rest."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    path = source_path(clip)
    if clip['src'] == 'cmu':
        rate = bvh_fps(path)
        bpy.ops.import_anim.bvh(filepath=path, global_scale=1.0, frame_start=1, use_fps_scale=False, update_scene_fps=False,
                                update_scene_duration=True, rotate_mode='NATIVE', axis_forward='-Z', axis_up='Y')
        mapping = CMU
    elif clip['src'] == 'mixamo':
        scene.render.fps = FPS
        rate = FPS
        bpy.ops.import_scene.fbx(filepath=path, ignore_leaf_bones=True, automatic_bone_orientation=False)
        mapping = None
    else:
        scene.render.fps = FPS
        rate = FPS
        bpy.ops.import_scene.gltf(filepath=path)
        mapping = M2M
    arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
    if mapping is None:
        mapping = resolve_mixamo(arm)
    act = arm.animation_data.action if arm.animation_data and arm.animation_data.action else None
    if act is None:
        raise SystemExit(f"{clip['file']}: no animation in it")
    f0, f1 = (int(round(x)) for x in act.frame_range)
    if clip['src'] == 'cmu':
        f0 += 1  # every file of this release starts with an added T-pose frame
    names = set()
    for src, aim in mapping.values():
        names.add(src)
        if aim:
            names.add(aim)
    rest = {}
    for n in names:
        m = C @ arm.matrix_world @ arm.data.bones[n].matrix_local
        rest[n] = (m.to_3x3().normalized().to_quaternion(), m.to_translation())
    frames = []
    for f in range(f0, f1 + 1):
        scene.frame_set(f)
        pose = {}
        for n in names:
            m = C @ arm.matrix_world @ arm.pose.bones[n].matrix
            pose[n] = (m.to_3x3().normalized().to_quaternion(), m.to_translation())
        frames.append(pose)
    return mapping, rest, frames, rate


# ---------------------------------------------------------------- quaternion series helpers

def qavg(qs, weights=None):
    """Weighted average of nearby rotations (sign-aligned to the first)."""
    ref = qs[0]
    acc = [0.0, 0.0, 0.0, 0.0]
    for k, q in enumerate(qs):
        wgt = weights[k] if weights else 1.0
        s = 1.0 if ref.dot(q) >= 0 else -1.0
        acc[0] += q.w * s * wgt
        acc[1] += q.x * s * wgt
        acc[2] += q.y * s * wgt
        acc[3] += q.z * s * wgt
    out = Quaternion(acc)
    out.normalize()
    return out


def resample(frames, rate, mapping):
    """Low-pass (a box the length of one output frame) and resample to FPS."""
    if abs(rate - FPS) < 1e-3:
        return frames
    step = rate / FPS
    n_out = int((len(frames) - 1) / step) + 1
    out = []
    half = step / 2
    for k in range(n_out):
        c = k * step
        lo = max(0, int(math.ceil(c - half)))
        hi = min(len(frames) - 1, int(math.floor(c + half)))
        idx = list(range(lo, hi + 1)) or [min(len(frames) - 1, int(round(c)))]
        pose = {}
        for n in frames[0]:
            q = qavg([frames[i][n][0] for i in idx])
            p = sum((frames[i][n][1] for i in idx), Vector()) / len(idx)
            pose[n] = (q, p)
        out.append(pose)
    return out


def smooth_series(qs, sigma, cyclic):
    if sigma <= 0:
        return qs
    r = int(math.ceil(sigma * 2.5))
    wts = [math.exp(-0.5 * (d / sigma) ** 2) for d in range(-r, r + 1)]
    n = len(qs)
    out = []
    for i in range(n):
        sel, sw = [], []
        for d in range(-r, r + 1):
            k = i + d
            if cyclic:
                k %= n
            elif k < 0 or k >= n:
                continue
            sel.append(qs[k])
            sw.append(wts[d + r])
        # Average around the centre sample.
        sel = [qs[i]] + sel
        sw = [0.0] + sw
        out.append(qavg(sel, sw))
    return out


# ---------------------------------------------------------------- retarget

def shortest_arc(a, b):
    a = a.normalized()
    b = b.normalized()
    return a.rotation_difference(b)


def heading(v):
    return math.atan2(v.x, v.z)


SWAP = {b: (b[:-1] + ('R' if b.endswith('L') else 'L')) if b.endswith(('.L', '.R')) else b for b in BONES}


def mirror_q(q):
    """A world rotation reflected through the character's median plane (x -> -x)."""
    return Quaternion((q.w, q.x, -q.y, -q.z))


def mirror(rot, hips, rest_h):
    """Left and right swapped: each bone takes its opposite's world rotation, reflected; the hips cross over."""
    out = {g: [mirror_q(q) for q in rot[SWAP[g]]] for g in rot}
    return out, [Vector((2 * rest_h.x - p.x, p.y, p.z)) for p in hips]


def fk_pose(local, hips, rig_rest, t):
    """World joint positions and rotations of the player's rig at frame t, from local rotations."""
    pos = {'root': Vector((0, 0, 0))}
    wr = {'root': Quaternion()}
    for b in BONES:
        if b == 'root':
            continue
        p = PARENT[b]
        wr[b] = wr[p] @ local[b][t]
        pos[b] = hips[t].copy() if b == 'hips' else pos[p] + wr[p] @ (rig_rest[b] - rig_rest[p])
    return pos, wr


# Where a limb's strike lands: the hand (a punch) measured from the chest, the toe (a kick) from the hips.
STRIKE_FROM = {'hand.L': 'chest', 'hand.R': 'chest', 'toe.L': 'hips', 'toe.R': 'hips'}


def analyse(clip, local, hips, rig_rest, m):
    """What the game needs to time a one-shot: when a strike lands (and with which limb), when a fall reaches the
    ground, and how the body ends up (lying face up or down, and which way from the feet the head went)."""
    if clip['loop']:
        return {}
    poses = [fk_pose(local, hips, rig_rest, t) for t in range(m)]
    ex = {}
    strike = clip.get('strike')
    if strike:
        limbs = [SWAP[strike] if clip.get('mirror') else strike] if strike != 'auto' else list(STRIKE_FROM)

        def reach(limb, t):
            p = poses[t][0]
            if limb.startswith('toe'):
                # A kick: the foot up high and out from the body (a planted foot far behind is not a kick).
                d = p[limb] - p['hips']
                return p[limb].y + 0.5 * math.hypot(d.x, d.z)
            return (p[limb] - p[STRIKE_FROM[limb]]).length

        def gain(limb):
            return max(reach(limb, t) for t in range(m)) - reach(limb, 0)
        limb = max(limbs, key=gain)
        lo = int(clip.get('hit_after', 0) * FPS)
        if clip.get('swing'):
            # A weapon's swing lands as the hand, moving fast, crosses the front (its furthest reach is the wind-up):
            # of the frames at half the top hand speed or more, the one with the hand furthest forward.
            speed = {t: (poses[t + 1][0][limb] - poses[t - 1][0][limb]).length for t in range(max(1, lo), m - 1)}
            top = max(speed.values())
            t_hit = max((t for t, v in speed.items() if v >= 0.5 * top), key=lambda t: poses[t][0][limb].z)
        else:
            t_hit = max(range(lo, m), key=lambda t: reach(limb, t))
        p = poses[t_hit][0]
        ex['hit'] = round(t_hit / FPS, 3)
        ex['limb'] = limb
        # Where the blow lands (character space at the clip's start: +x left, +y up, +z ahead).
        ex['at'] = [round(p[limb].x, 3), round(p[limb].y, 3), round(p[limb].z, 3)]
        print(f"  strike: {limb} lands at {t_hit / FPS:.2f} s, at x {p[limb].x:+.2f} y {p[limb].y:.2f} z {p[limb].z:+.2f}")
    if clip.get('fall'):
        start_h = poses[0][0]['hips'].y
        land = next((t for t in range(m) if poses[t][0]['hips'].y < start_h * 0.45), m - 1)
        ex['land'] = round(land / FPS, 3)
        # When the body starts to go down (a fall clip may reel on its feet a while first): the hips dropping 6 cm,
        # less a quarter of a second of the reeling. The game starts a knockdown there, so it reacts at once.
        drop = next((t for t in range(m) if poses[t][0]['hips'].y < start_h - 0.06), 0)
        ex['go'] = round(max(0, drop / FPS - 0.25), 3)
        print(f"  goes down at {drop / FPS:.2f} s (played from {ex['go']:.2f} s)")
    def lying(pose, key):
        pos, wr = pose
        if pos['hips'].y >= 0.45:
            return
        front = wr['chest'] @ Vector((0, 0, 1))
        head = pos['head'] - pos['hips']
        head.y = 0
        ex[key] = 'up' if front.y > 0 else 'down'
        if head.length > 1e-3:
            head.normalize()
            ex[key + 'Head'] = [round(head.x, 3), round(head.z, 3)]
            # Where the pelvis lies from the character's origin (the feet's start), for matching a body on the ground.
            ex[key + 'Pelvis'] = [round(pos['hips'].x, 3), round(pos['hips'].z, 3)]
        print(f"  {'ends' if key == 'lie' else 'starts'} lying face {ex[key]}, head toward x {head.x:+.2f} z {head.z:+.2f}" + (f", lands at {ex['land']:.2f} s" if key == 'lie' and 'land' in ex else ''))
    lying(poses[-1], 'lie')
    lying(poses[0], 'from')
    travel = hips[-1] - hips[0]
    if clip.get('root'):
        ex['root'] = True
        print(f"  travels x {travel.x:+.2f} z {travel.z:+.2f} m")
    return ex


def scan_take(clip, rot, hips, fk, rig_rest, n):
    """For cutting single moves out of a long take: every punch (an arm reaching out fast) and kick (a foot high),
    with its time and shape, in the actor's own frame at that moment (+x left, +y up, +z ahead)."""
    arm = (rig_rest['hand.L'] - rig_rest['upperArm.L']).length
    poses = [fk(rot, hips, t) for t in range(n)]
    floor = min(min(p['foot.L'].y, p['foot.R'].y) for p in poses)

    def frame(t, v):
        f = rot['hips'][t] @ Vector((0, 0, 1))
        h = math.atan2(f.x, f.z)
        return Quaternion(UP, -h) @ v
    events = []
    for side in ('L', 'R'):
        hand, sh = f'hand.{side}', f'upperArm.{side}'
        ext = [(poses[t][hand] - poses[t][sh]).length / arm for t in range(n)]
        for t in range(3, n - 3):
            if ext[t] < 0.86 or ext[t] < max(ext[t - 3:t + 4]):
                continue
            v = poses[t][hand] - poses[t - 4][hand]
            speed = (frame(t, poses[t][hand] - poses[t]['chest']) - frame(t - 4, poses[t - 4][hand] - poses[t - 4]['chest'])).length * FPS / 4
            if speed < 2.0:
                continue
            rel = frame(t, poses[t][hand] - poses[t]['chest'])
            vd = frame(t, v).normalized()
            kind = 'uppercut' if vd.y > 0.55 else 'body' if rel.y < -0.15 else 'hook' if abs(vd.x) > 0.6 else 'straight'
            events.append((t / FPS, f'punch {side} {kind:8s} ext {ext[t]:.2f} speed {speed:4.1f} hand x {rel.x:+.2f} y {rel.y:+.2f} z {rel.z:+.2f}  dir x {vd.x:+.2f} y {vd.y:+.2f} z {vd.z:+.2f}'))
    for side in ('L', 'R'):
        toe = f'toe.{side}'
        hy = [poses[t][toe].y - floor for t in range(n)]
        for t in range(3, n - 3):
            if hy[t] < 0.5 or hy[t] < max(hy[t - 4:t + 5]):
                continue
            rel = frame(t, poses[t][toe] - poses[t]['hips'])
            events.append((t / FPS, f'kick  {side} height {hy[t]:.2f} toe x {rel.x:+.2f} z {rel.z:+.2f}'))
    events.sort()
    print(f"  {n / FPS:.1f} s take, {len(events)} events:")
    for t, e in events:
        print(f"    {t:6.2f} s  {e}")
    if clip.get('timeline', True):
        # The body over time (falls, get-ups, stumbles): pelvis height, chest facing up (+) or down (-), travel.
        line = []
        for t in range(0, n, FPS // 4):
            front = rot['chest'][t] @ Vector((0, 0, 1))
            line.append(f"{t / FPS:.2f}:{poses[t]['hips'].y - floor:.2f}{'^' if front.y > 0.5 else 'v' if front.y < -0.5 else ''}")
        print('  pelvis height over time (^ face up, v face down):')
        for k in range(0, len(line), 10):
            print('    ' + '  '.join(line[k:k + 10]))


def retarget(clip, rig_rest):
    mapping, src_rest, frames, rate = sample_source(clip)
    frames = resample(frames, rate, mapping)
    n = len(frames)
    s_name = {g: mapping[g][0] for g in ANIMATED}

    # Scale from the legs (hip to ankle, both sides).
    def leg(rest_pos, a, b, c):
        return (rest_pos[a] - rest_pos[b]).length + (rest_pos[b] - rest_pos[c]).length
    src_pos = {k: v[1] for k, v in src_rest.items()}
    src_leg = (leg(src_pos, mapping['thigh.L'][0], mapping['shin.L'][0], mapping['foot.L'][0]) + leg(src_pos, mapping['thigh.R'][0], mapping['shin.R'][0], mapping['foot.R'][0])) / 2
    tgt_leg = (leg(rig_rest, 'thigh.L', 'shin.L', 'foot.L') + leg(rig_rest, 'thigh.R', 'shin.R', 'foot.R')) / 2
    scale = tgt_leg / src_leg

    # World-space rotation of each mapped bone relative to the source's rest: delta(t) = Q(t) Q0^-1.
    delta = {g: [frames[t][s_name[g]][0] @ src_rest[s_name[g]][0].inverted() for t in range(n)] for g in ANIMATED}

    # Which way the actor faces: the rest's forward (left hip to right hip, crossed with up), turned by the hips.
    left = src_pos[mapping['thigh.L'][0]] - src_pos[mapping['thigh.R'][0]]
    fwd0 = left.cross(UP)
    fwd0.y = 0
    fwd0.normalize()

    def facing_yaw(lo, hi):
        acc = Vector()
        for t in range(lo, hi + 1):
            f = delta['hips'][t] @ fwd0
            f.y = 0
            if f.length > 1e-6:
                acc += f.normalized()
        return -heading(acc) if acc.length > 1e-6 else 0.0

    def build(lo, hi, yaw):
        """Target world rotations and hips positions for frames lo..hi, the motion turned by yaw to face +Z:
        world(t) = Y * delta(t) * A^-1, delta(t) = source world(t) * source rest^-1."""
        Y = Quaternion(UP, yaw)
        # Rest corrections A: the source's rest direction onto the player's (both rests face +Z; only the
        # motion is turned by Y).
        A = {'hips': Quaternion(), 'head': Quaternion()}
        for g in ANIMATED:
            if g in A or g in LEAF_FROM:
                continue
            src, aim = mapping[g]
            ds = src_pos[aim] - src_pos[src]
            dt = rig_rest[CHILD[g]] - rig_rest[g]
            A[g] = shortest_arc(ds, dt)
        for g, p in LEAF_FROM.items():
            A[g] = A[p]
        rot = {g: [] for g in ANIMATED}
        hips = []
        for t in range(lo, hi + 1):
            for g in ANIMATED:
                d = Y @ delta[g][t]
                rot[g].append(d @ A[g].inverted())
            hips.append((Y @ frames[t][s_name['hips']][1]) * scale)
        return rot, hips

    def fk(rot, hips, t):
        """World joint positions of the player's rig at frame t."""
        pos = {'root': Vector((0, 0, 0))}
        wr = {'root': Quaternion()}
        for b in BONES:
            if b == 'root':
                continue
            p = PARENT[b]
            if b == 'hips':
                pos[b] = hips[t].copy()
            else:
                pos[b] = pos[p] + wr[p] @ (rig_rest[b] - rig_rest[p])
            wr[b] = rot[b][t]
        return pos

    # ---- choose the frames to keep
    loop = clip['loop']
    lo, hi = 0, n - 1
    shift = 0
    if loop == 'gait':
        rot, hips = build(0, n - 1, facing_yaw(0, n - 1))
        body = sorted(((hips[min(n - 1, t + 1)] - hips[max(0, t - 1)]).xz.length * FPS / 2) for t in range(1, n - 1))[(n - 2) // 2]

        def strikes_of(foot):
            """Frames where this foot lands: it comes down near its lowest and stops moving over the ground."""
            ankle = [fk(rot, hips, t)[foot] for t in range(n)]
            hy = [a.y for a in ankle]
            floor = min(hy)
            speed = []
            for t in range(n):
                d = ankle[min(n - 1, t + 1)] - ankle[max(0, t - 1)]
                d.y = 0
                speed.append(d.length * FPS / (2 if 0 < t < n - 1 else 1))
            stance = [hy[t] < floor + 0.05 and speed[t] < max(0.25, body * 0.35) for t in range(n)]
            return [t for t in range(1, n - 1) if stance[t] and not stance[t - 1] and stance[t + 1]]
        left, right = strikes_of('foot.L'), strikes_of('foot.R')
        # A cycle runs from one foot's landing to its next. A short take may hold a full cycle only from the right
        # foot: it is then turned (it loops) to start at the left foot's landing like the others, so walk, jog and
        # run share one phase in the game.
        cycles = [(a, b, 'L') for a, b in zip(left, left[1:])] + [(a, b, 'R') for a, b in zip(right, right[1:])]
        cycles = [c for c in cycles if 0.45 <= (c[1] - c[0]) / FPS <= 1.6]
        if not cycles:
            raise SystemExit(f"{clip['name']}: no full gait cycle (left lands {left}, right {right})")
        lo, hi, foot = min(cycles, key=lambda c: (c[2] != 'L', abs((c[0] + c[1]) / 2 - n / 2)))
        if foot == 'R':
            inside = [t for t in left if lo < t < hi]
            land = inside[0] if inside else lo + (hi - lo) // 2
            shift = land - lo
        print(f"  left lands {left}, right {right} -> cycle {lo}..{hi} ({(hi - lo) / FPS:.2f} s, from the {foot} foot{f', turned {shift} frames' if shift else ''}), body speed {body:.2f} m/s")
    elif loop == 'idle':
        rot, hips = build(0, n - 1, facing_yaw(0, n - 1))
        w0, w1 = (int(x * FPS) for x in clip['window'])
        l0, l1 = (int(x * FPS) for x in clip['length'])
        w1 = min(w1, n - 1)
        l1 = min(l1, w1 - w0)

        def pose_dist(a, b):
            d = sum(rot[g][a].rotation_difference(rot[g][b]).angle for g in ANIMATED)
            return d + 4 * (hips[a] - hips[b]).length
        best = None
        for a in range(w0, w1 - l0, 3):
            for b in range(a + l0, min(w1, a + l1) + 1, 3):
                d = pose_dist(a, b)
                if best is None or d < best[0]:
                    best = (d, a, b)
        _, lo, hi = best
        print(f"  idle loop {lo / FPS:.1f}..{hi / FPS:.1f} s (mismatch {best[0]:.3f})")

    if clip.get('scan'):
        rot, hips = build(0, n - 1, facing_yaw(0, n - 1))
        scan_take(clip, rot, hips, fk, rig_rest, n)
        return None
    # A one-shot cut out of a longer take (a single punch from a boxing session), seconds into the source.
    if not loop and clip.get('cut'):
        lo = max(0, int(round(clip['cut'][0] * FPS)))
        hi = min(n - 1, int(round(clip['cut'][1] * FPS)))
    # Mesh2Motion clips are authored facing forward (their hips twist on purpose in a jump): keep that. Mocap faces
    # the way the actor faced on average over the frames kept, plus any turn the clip asks for (degrees, + left).
    # A get-up faces the way the actor stands at its end (lying, the hips point at the ground or the sky).
    # A fall faces the way the actor stood at its start.
    if clip['src'] == 'm2m':
        yaw = 0.0
    elif clip.get('face_end'):
        yaw = facing_yaw(max(lo, hi - 15), hi)
    elif clip.get('face_start'):
        yaw = facing_yaw(lo, min(hi, lo + 15))
    else:
        yaw = facing_yaw(lo, hi)
    yaw += math.radians(clip.get('yaw', 0))
    rot, hips = build(lo, hi, yaw)
    m = len(hips)
    rest_h = rig_rest['hips']
    # Mirrored (left and right swapped): a hook from the other hand, a blow from the other side.
    if clip.get('mirror'):
        rot, hips = mirror(rot, hips, rest_h)

    # ---- in place: travel removed, bob and sway kept
    if loop:
        drift = hips[-1] - hips[0] if loop != 'idle' else Vector((0, 0, 0))
        for t in range(m):
            k = t / (m - 1)
            hips[t] = hips[t] - drift * k
        mean = sum(hips, Vector()) / m
        for t in range(m):
            hips[t].x += rest_h.x - mean.x
            hips[t].z += rest_h.z - mean.z
    elif clip.get('root'):
        # Root motion kept (a dodge, a roll, a stagger, a fall): the hips start over the feet and travel as the actor
        # did; the game reads the travel off the hips and moves the character with it (clipLayer.ts).
        start = hips[0].copy()
        for t in range(m):
            hips[t].x += rest_h.x - start.x
            hips[t].z += rest_h.z - start.z
    else:
        drift = hips[-1] - hips[0]
        start = hips[0].copy()
        for t in range(m):
            k = t / (m - 1)
            hips[t].x += rest_h.x - start.x - drift.x * k
            hips[t].z += rest_h.z - start.z - drift.z * k

    # ---- local rotations (the rig rests without rotation, so local = parent world^-1 * world)
    local = {g: [] for g in ANIMATED}
    for t in range(m):
        for g in ANIMATED:
            p = PARENT[g]
            pw = rot[p][t] if p != 'root' else Quaternion()
            local[g].append(pw.inverted() @ rot[g][t])

    # ---- relaxed shoulders: mocap collarbones sit well above this rig's relaxed rest (they read as a shrug).
    # Their average lift over the clip is taken out, keeping the shrug and drop of every step, and the upper
    # arm is turned back by the same amount so the arm still hangs the way the actor's did.
    if clip['src'] == 'cmu' and clip.get('relax', True):
        for side in ('L', 'R'):
            c, u = f'shoulder.{side}', f'upperArm.{side}'
            inv = qavg(local[c]).inverted()
            for t in range(m):
                old = local[c][t]
                new = (inv @ old).normalized()
                local[u][t] = (new.inverted() @ old @ local[u][t]).normalized()
                local[c][t] = new

    # ---- seamless loop: spread the end-to-start mismatch over the cycle
    if loop:
        for g in ANIMATED:
            qs = local[g]
            d = qs[0] @ qs[-1].inverted()
            if d.w < 0:
                d.negate()
            for t in range(m):
                k = t / (m - 1)
                qs[t] = Quaternion().slerp(d, k) @ qs[t]
                qs[t].normalize()
        dh = hips[0] - hips[-1]
        for t in range(m):
            hips[t] = hips[t] + dh * (t / (m - 1))

    # ---- smoothing: a light pass everywhere, more on hands and toes (mocap markers jitter there)
    for g in ANIMATED:
        local[g] = smooth_series(local[g], 1.6 if g in SMOOTH_MORE else 0.6, cyclic=bool(loop))
    if loop:
        for g in ANIMATED:
            local[g][-1] = local[g][0].copy()

    # ---- feet on the floor
    def fk_local(t):
        pos = {'root': Vector((0, 0, 0))}
        wr = {'root': Quaternion()}
        for b in BONES:
            if b == 'root':
                continue
            p = PARENT[b]
            wr[b] = wr[p] @ local[b][t]
            pos[b] = hips[t].copy() if b == 'hips' else pos[p] + wr[p] @ (rig_rest[b] - rig_rest[p])
        return pos
    lows = []
    for t in range(m):
        pos = fk_local(t)
        lows.append(min(pos[f].y - rig_rest[f].y for f in ('foot.L', 'foot.R', 'toe.L', 'toe.R')))
    mode = clip['ground']
    if mode == 'low':
        off = sorted(lows)[max(0, int(0.1 * (m - 1)))]
    elif mode == 'first':
        off = lows[0]
    elif mode == 'last':
        off = lows[-1]
    else:
        # In the air: hips kept at their height relative to the start of the clip, so the legs hang below.
        off = hips[0].y - rest_h.y
    for t in range(m):
        hips[t].y -= off
        if clip.get('rise') is False:
            hips[t].y = min(hips[t].y, rest_h.y + 0.02)
    if shift:
        period = m - 1
        for g in ANIMATED:
            seq = local[g][:period]
            local[g] = [seq[(t + shift) % period] for t in range(period)] + [seq[shift % period]]
        seq = hips[:period]
        hips = [seq[(t + shift) % period] for t in range(period)] + [seq[shift % period].copy()]

    travel = None
    if loop == 'gait':
        # Ground speed of the cycle: how fast the planted foot moves back (what the game matches its pace to).
        rot_all, hips_all = build(lo, hi, yaw)
        travel = (hips_all[-1] - hips_all[0]).xz.length / ((m - 1) / FPS)
    print(f"  {m} frames, {(m - 1) / FPS:.2f} s, scale {scale:.4f}, yaw {math.degrees(yaw):.0f} deg, floor offset {off:+.3f} m" + (f", travels {travel:.2f} m/s" if travel else ''))
    extras = analyse(clip, local, hips, rig_rest, m)
    if extras.get('at') and clip.get('aim', True):
        # The whole clip turned about the feet so the blow lands straight ahead (a fighter stands bladed: a karate side
        # kick goes out to the actor's side, a jab lands left of centre). The game faces the character at its target.
        at = extras['at']
        th = math.atan2(at[0] - rest_h.x, at[2] - rest_h.z)
        if abs(th) > math.radians(4):
            R = Quaternion(UP, -th)
            for t in range(m):
                local['hips'][t] = (R @ local['hips'][t]).normalized()
                off = R @ Vector((hips[t].x - rest_h.x, 0, hips[t].z - rest_h.z))
                hips[t].x = rest_h.x + off.x
                hips[t].z = rest_h.z + off.z
            print(f"  turned {math.degrees(-th):+.0f} deg so the blow lands ahead")
            extras = analyse(clip, local, hips, rig_rest, m)
    return dict(name=clip['name'], local=local, hips=hips, frames=m, pace=travel, extras=extras, lib=clip.get('lib'))


# ---------------------------------------------------------------- write into the GLB

def write_clips(clips, path):
    j, binary = read_glb(path)
    # Re-running replaces what an earlier run added (recorded in asset.extras).
    mark = j.get('asset', {}).get('extras', {}).get('playerClips')
    if mark:
        j['accessors'] = j['accessors'][:mark['accessors']]
        j['bufferViews'] = j['bufferViews'][:mark['bufferViews']]
        binary = binary[:mark['bin']]
    j['animations'] = []
    while len(binary) % 4:
        binary.append(0)
    j.setdefault('asset', {}).setdefault('extras', {})['playerClips'] = {
        'accessors': len(j['accessors']), 'bufferViews': len(j['bufferViews']), 'bin': len(binary),
    }
    _, index = player_rig(j)
    binary = encode_clips(j, binary, clips, index)
    write_glb(path, j, binary)
    print(f'wrote {len(clips)} clips into {path} ({os.path.getsize(path) / 1048576:.2f} MB)')


def write_library(clips, path):
    """A clip library: the player's skeleton nodes (same names, same rest) and the animations, nothing else."""
    src, _ = read_glb(MODEL)
    parent_of = {}
    for i, n in enumerate(src['nodes']):
        for c in n.get('children', []):
            parent_of[c] = i
    keep = set()
    for i, n in enumerate(src['nodes']):
        if n.get('name') in PARENT:
            k = i
            while k is not None and k not in keep:
                keep.add(k)
                k = parent_of.get(k)
    order = sorted(keep)
    new = {old: i for i, old in enumerate(order)}
    nodes = []
    for old in order:
        n = src['nodes'][old]
        nn = {k: v for k, v in n.items() if k in ('name', 'translation', 'rotation', 'scale', 'matrix')}
        kids = [new[c] for c in n.get('children', []) if c in new]
        if kids:
            nn['children'] = kids
        nodes.append(nn)
    roots = [new[o] for o in order if parent_of.get(o) not in keep]
    j = {'asset': {'version': '2.0', 'generator': 'hollow-creek tools/retarget_player.py'}, 'scene': 0,
         'scenes': [{'nodes': roots}], 'nodes': nodes, 'buffers': [{'byteLength': 0}], 'bufferViews': [], 'accessors': []}
    index = {n['name']: i for i, n in enumerate(nodes) if 'name' in n}
    binary = encode_clips(j, bytearray(), clips, index)
    write_glb(path, j, binary)
    print(f'wrote {len(clips)} clips into {path} ({os.path.getsize(path) / 1048576:.2f} MB)')


def encode_clips(j, binary, clips, index):
    j['animations'] = []

    def add(values, comps, kind, minmax=False):
        nonlocal binary
        while len(binary) % 4:
            binary.append(0)
        off = len(binary)
        binary += struct.pack(f'<{len(values)}f', *values)
        j['bufferViews'].append({'buffer': 0, 'byteOffset': off, 'byteLength': len(values) * 4})
        acc = {'bufferView': len(j['bufferViews']) - 1, 'componentType': 5126, 'count': len(values) // comps, 'type': kind}
        if minmax:
            acc['min'] = [min(values)]
            acc['max'] = [max(values)]
        j['accessors'].append(acc)
        return len(j['accessors']) - 1

    for c in clips:
        m = c['frames']
        times = add([t / FPS for t in range(m)], 1, 'SCALAR', minmax=True)
        samplers, channels = [], []
        for g in ANIMATED:
            vals = []
            prev = None
            for q in c['local'][g]:
                if prev is not None and prev.dot(q) < 0:
                    q = -q
                prev = q
                vals += [q.x, q.y, q.z, q.w]
            samplers.append({'input': times, 'output': add(vals, 4, 'VEC4'), 'interpolation': 'LINEAR'})
            channels.append({'sampler': len(samplers) - 1, 'target': {'node': index[g], 'path': 'rotation'}})
        vals = []
        for p in c['hips']:
            vals += [p.x, p.y, p.z]
        samplers.append({'input': times, 'output': add(vals, 3, 'VEC3'), 'interpolation': 'LINEAR'})
        channels.append({'sampler': len(samplers) - 1, 'target': {'node': index['hips'], 'path': 'translation'}})
        anim = {'name': c['name'], 'samplers': samplers, 'channels': channels}
        extras = dict(c.get('extras') or {})
        if c.get('pace'):
            # The ground speed the cycle was recorded at (m/s): the game matches its playback to the body's speed.
            extras['pace'] = round(c['pace'], 4)
        if extras:
            # Also when a strike lands, when a fall reaches the ground, how the body ends up (analyse()).
            anim['extras'] = extras
        j['animations'].append(anim)
    return binary


def main():
    """  retarget_player.py                 the player's own clips, into survivor.glb
         retarget_player.py --lib=fight     the fight library (clips-fight.glb)
         ... Name Name                      only those clips, printed, nothing written
         --scan cmu:13_17.bvh ...           every punch and kick in a take, with times (for `cut`)"""
    args = sys.argv[1:]
    j, _ = read_glb(MODEL)
    rig_rest, _ = player_rig(j)
    if '--rig' in args:
        # Does a file's skeleton map? (A Mixamo FBX before using it: imports it and prints the bones it will use.)
        for spec in args[args.index('--rig') + 1:]:
            src, file = spec.split(':', 1)
            bpy.ops.wm.read_factory_settings(use_empty=True)
            path = file if os.path.isabs(file) else source_path(dict(name=file, src=src, file=file))
            bpy.ops.import_scene.fbx(filepath=path, ignore_leaf_bones=True, automatic_bone_orientation=False)
            arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
            mapping = resolve_mixamo(arm)
            has = bool(arm.animation_data and arm.animation_data.action)
            print(f"{os.path.basename(path)}: Mixamo skeleton OK ({len(arm.data.bones)} bones); animation: {'yes' if has else 'none'}")
            for g, (s, a) in mapping.items():
                print(f"  {g:11s} <- {s}" + (f" (aims at {a})" if a else ''))
        return
    if '--scan' in args:
        for spec in args[args.index('--scan') + 1:]:
            src, file = spec.split(':', 1)
            clip = dict(name=file, src=src, file=file, loop=False, ground='first', scan=True)
            print(f'{file}:')
            retarget(clip, rig_rest)
        return
    lib = next((a.split('=', 1)[1] for a in args if a.startswith('--lib=')), None)
    only = [a for a in args if not a.startswith('-')]
    # The hips rest position is a joint of the rig, not of the root: animated translation is relative to root (at origin).
    out = []
    for clip in CLIPS:
        if clip.get('lib') != lib:
            continue
        if only and clip['name'] not in only:
            continue
        print(f"{clip['name']}: {clip['src']} {clip['file']}" + (' (mirrored)' if clip.get('mirror') else ''))
        out.append(retarget(clip, rig_rest))
    if only:
        print('(partial run: GLB not written)')
        return
    if lib:
        write_library(out, LIBS[lib])
    else:
        write_clips(out, MODEL)


if __name__ == '__main__':
    main()
