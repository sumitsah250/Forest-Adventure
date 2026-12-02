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
FPS = 30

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
    if clip['src'] == 'cmu':
        path = os.path.join(ANIM, 'cmu', clip['file'])
        rate = bvh_fps(path)
        bpy.ops.import_anim.bvh(filepath=path, global_scale=1.0, frame_start=1, use_fps_scale=False, update_scene_fps=False,
                                update_scene_duration=True, rotate_mode='NATIVE', axis_forward='-Z', axis_up='Y')
        mapping = CMU
    else:
        path = os.path.join(ANIM, 'mesh2motion', clip['file'])
        scene.render.fps = FPS
        rate = FPS
        bpy.ops.import_scene.gltf(filepath=path)
        mapping = M2M
    arm = [o for o in bpy.data.objects if o.type == 'ARMATURE'][0]
    f0, f1 = (int(round(x)) for x in arm.animation_data.action.frame_range)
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

    # Mesh2Motion clips are authored facing forward (their hips twist on purpose in a jump): keep that.
    yaw = 0.0 if clip['src'] == 'm2m' else facing_yaw(lo, hi)
    rot, hips = build(lo, hi, yaw)
    m = len(hips)
    rest_h = rig_rest['hips']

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
    if clip['src'] == 'cmu':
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
    return dict(name=clip['name'], local=local, hips=hips, frames=m, pace=travel)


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
        if c.get('pace'):
            # The ground speed the cycle was recorded at (m/s): the game matches its playback to the body's speed.
            anim['extras'] = {'pace': round(c['pace'], 4)}
        j['animations'].append(anim)
    write_glb(path, j, binary)
    print(f'wrote {len(clips)} clips into {path} ({os.path.getsize(path) / 1048576:.2f} MB)')


def main():
    only = [a for a in sys.argv[1:] if not a.startswith('-')]
    j, _ = read_glb(MODEL)
    rig_rest, _ = player_rig(j)
    # The hips rest position is a joint of the rig, not of the root: animated translation is relative to root (at origin).
    out = []
    for clip in CLIPS:
        if only and clip['name'] not in only:
            continue
        print(f"{clip['name']}: {clip['src']} {clip['file']}")
        out.append(retarget(clip, rig_rest))
    if only:
        print('(partial run: GLB not written)')
        return
    write_clips(out, MODEL)


if __name__ == '__main__':
    main()
