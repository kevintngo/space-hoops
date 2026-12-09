# Recorded movement, made ready for the game's bodies. A clip goes in as it was downloaded (an FBX of a skeleton moving,
# no skin, from Mixamo); what comes out is what the game's poses are made of (src/play/figure.ts), frame by frame, with
# nothing of the recorded skeleton's own size left in it:
#   hip          where the hips are from where they rest, in leg lengths
#   lean, spine, head   how the hips lean, the trunk turns on them and the head on the trunk (rad: x forward, y to its left, z a tip to its right)
#   footL/R      each ankle from where it rests, in leg lengths       kneeL/R   the way each knee points       toeL/R   toes down (rad)
#   upL/R, foreL/R      the line of each upper arm and forearm        fingL/R, palmL/R   the way each hand's fingers point and its palm faces
# All in the body's own frame: x to its left, y up, z the way it faces. A body of any build can then take the move on:
# its legs by its own leg length, its arms by their own angles (a short arm bends as the recorded one did, and its
# hand falls where that puts it).
#
# What kind of clip it is decides how it is trimmed:
#   loop   goes round (an idle): the last frame, which is the first again, is dropped
#   gait   goes round and covers ground (a jog): also turned so that it starts as the left foot comes down, and told
#          how fast it covers the ground (leg lengths a second) and which way, so the game can keep step with the floor;
#          one that goes forward has its arms kept in time against its legs (ARM_LAG)
#   beat   goes round to a count (a dribble): turned to start with the right hand at its highest, and told the frame of
#          each time it is there again, so the game can keep it in time with the ball
#
#   Blender -b --factory-startup --python tools/blender/clip.py -- out.json name kind clip.fbx [name kind clip.fbx ...]
import bpy, json, math, sys
import numpy as np

argv = sys.argv[sys.argv.index('--') + 1:]
DST, JOBS = argv[0], [argv[i:i + 3] for i in range(1, len(argv), 3)]

C = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], dtype=np.float64)       # Blender (z up, facing -y) to the game (y up, facing z)
FRONT = np.array([0.0, 0.0, 1.0]); DOWN = np.array([0.0, -1.0, 0.0])
BONES = ['Hips', 'Spine2', 'Head', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand',
         'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot']
SIDES = (('L', 'Left', 1.0), ('R', 'Right', -1.0))

def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)

def turns(R):
    """The three turns (about x, y, z) that make R when made in the order y, x, z: what the game calls 'YXZ'."""
    x = math.asin(max(-1.0, min(1.0, -R[1, 2])))
    if abs(R[1, 2]) < 0.9999999: return [x, math.atan2(R[0, 2], R[2, 2]), math.atan2(R[1, 0], R[1, 1])]
    return [x, math.atan2(-R[2, 0], R[0, 0]), 0.0]

ARMS = ['upL', 'upR', 'foreL', 'foreR', 'fingL', 'fingR', 'palmL', 'palmR']
ARM_LAG = 0.42

def wave(x):
    """Where (0..1 of the way round) a track that goes round once is at its highest, by its slowest swing."""
    a = np.arange(len(x)) * 2 * math.pi / len(x)
    return (math.atan2(float(np.sum(x * np.sin(a))), float(np.sum(x * np.cos(a)))) / (2 * math.pi)) % 1.0

def arm_swing(T):
    """How far forward the left hand is of the right, from the lines of the arms (arm lengths)."""
    return ((T['upL'][:, 2] + T['foreL'][:, 2]) - (T['upR'][:, 2] + T['foreR'][:, 2])) / 4

def late(v, d):
    """A track that goes round, played `d` frames later (between frames, read in a straight line; ways stay unit long)."""
    n = len(v); f = (np.arange(n) - d) % n; i = np.floor(f).astype(int); t = (f - i)[:, None]
    return unit(v[i] * (1 - t) + v[(i + 1) % n] * t)

def read(path):
    """Every frame of a clip: where each bone is and how it is turned from the way it rests, in the game's frame."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.fbx(filepath=path, automatic_bone_orientation=False)
    sc = bpy.context.scene
    rig = next(o for o in sc.objects if o.type == 'ARMATURE')
    f0, f1 = (int(round(v)) for v in rig.animation_data.action.frame_range)
    named = {b.name.split(':')[-1]: b.name for b in rig.data.bones}
    missing = [b for b in BONES if b not in named]
    if missing: raise SystemExit('[clip] %s has no %s' % (path, ', '.join(missing)))
    W = np.array(rig.matrix_world)
    def split(M):
        R = M[:3, :3] / np.linalg.norm(M[:3, :3], axis=0, keepdims=True)
        return C @ M[:3, 3], R
    rest = {b: split(W @ np.array(rig.data.bones[named[b]].matrix_local)) for b in BONES}
    # (which way the fingers run as the hand rests: to the first joint of the middle finger, or straight out to the side)
    fing = {}
    for sd, word, sg in SIDES:
        k = named.get(word + 'HandMiddle1')
        fing[sd] = unit(C @ (W @ np.array(rig.data.bones[k].matrix_local))[:3, 3] - rest[word + 'Hand'][0]) if k else np.array([sg, 0.0, 0.0])
    pos = {b: [] for b in BONES}; rot = {b: [] for b in BONES}
    for f in range(f0, f1 + 1):
        sc.frame_set(f)
        for b in BONES:
            p, R = split(W @ np.array(rig.pose.bones[named[b]].matrix))
            pos[b].append(p); rot[b].append(C @ (R @ rest[b][1].T) @ C.T)
    return {b: np.array(v) for b, v in pos.items()}, {b: np.array(v) for b, v in rot.items()}, rest, fing, sc.render.fps

def carry(name, kind, path):
    pos, rot, rest, fing, fps = read(path)
    n = len(pos['Hips'])
    leg = float(np.mean([np.linalg.norm(rest[w + 'UpLeg'][0] - rest[w + 'Leg'][0]) + np.linalg.norm(rest[w + 'Leg'][0] - rest[w + 'Foot'][0]) for _, w, _ in SIDES]))
    # ---- he stays where he is: whatever ground the clip covers is taken out, and he is stood over his own middle
    hips = pos['Hips'].copy()
    ramp = np.outer(np.arange(n) / max(n - 1, 1), hips[-1] - hips[0]) if kind != 'once' else np.zeros_like(hips)
    ramp[:, 1] = 0
    hips -= ramp
    off = hips.mean(0) - rest['Hips'][0]; off[1] = 0
    shift = ramp + off
    closes = float(np.abs(rot['Hips'][0] - rot['Hips'][-1]).max())
    T = {}
    T['hip'] = (pos['Hips'] - shift - rest['Hips'][0]) / leg
    T['lean'] = np.array([turns(R) for R in rot['Hips']])
    T['spine'] = np.array([turns(H.T @ S) for H, S in zip(rot['Hips'], rot['Spine2'])])
    T['head'] = np.array([turns(S.T @ H) for S, H in zip(rot['Spine2'], rot['Head'])])
    for sd, w, sg in SIDES:
        hip, knee, ankle = pos[w + 'UpLeg'], pos[w + 'Leg'], pos[w + 'Foot']
        T['foot' + sd] = (ankle - shift - rest[w + 'Foot'][0]) / leg
        # the way the knee points: off the line from hip to ankle when the leg is bent enough to say, and the way the
        # thigh has turned when it is not
        line = unit(ankle - hip); k = knee - hip
        out = (k - line * np.sum(k * line, axis=1, keepdims=True)) / leg
        T['knee' + sd] = unit(out * 6 + 0.25 * np.array([R @ FRONT for R in rot[w + 'UpLeg']]))
        T['toe' + sd] = np.array([math.asin(max(-1.0, min(1.0, -(R @ FRONT)[1]))) for R in rot[w + 'Foot']])
        T['up' + sd] = unit(pos[w + 'ForeArm'] - pos[w + 'Arm'])
        T['fore' + sd] = unit(pos[w + 'Hand'] - pos[w + 'ForeArm'])
        T['fing' + sd] = np.array([R @ fing[sd] for R in rot[w + 'Hand']])
        T['palm' + sd] = np.array([R @ DOWN for R in rot[w + 'Hand']])
    meta = {'loop': kind != 'once'}
    if kind != 'once':
        for k in T: T[k] = T[k][:-1]
        n -= 1
    roll = 0
    if kind == 'gait':
        # each foot is on the ground while it is low; the left one coming down is where the clip starts
        y = T['footL'][:, 1]; lo, hi = y.min(), y.max(); thr = lo + 0.2 * (hi - lo)
        roll = next(i for i in range(n) if y[i - 1] > thr >= y[i])
        vel = []
        for sd in 'LR':
            p = T['foot' + sd]; low = p[:, 1] <= p[:, 1].min() + 0.2 * np.ptp(p[:, 1])
            v = (np.roll(p, -1, axis=0) - np.roll(p, 1, axis=0)) * fps / 2
            vel.append(v[low][:, [0, 2]].mean(0))
        v = -np.mean(vel, axis=0)
        meta['speed'] = round(float(np.linalg.norm(v)), 4); meta['dir'] = [round(float(c), 3) for c in unit(v)]
    if kind == 'beat':
        y = pos['RightHand'][:n, 1]; span = np.ptp(y)
        tops = [i for i in range(n) if y[i] >= y[i - 1] and y[i] > y[(i + 1) % n] and y[i] > y.min() + 0.5 * span]
        # (two tops a few frames apart are one)
        tops = [t for j, t in enumerate(tops) if j == 0 or t - tops[j - 1] > 4]
        roll = tops[0]
        meta['beats'] = [t - roll for t in tops]
    for k in T: T[k] = np.roll(T[k], -roll, axis=0)
    if kind == 'gait' and meta['dir'][1] > 0.7:
        # a run's arms swing against its legs: each arm is furthest forward a little before the other foot is (ARM_LAG
        # of a step after its own side's foot). A recording whose arms keep another time (the sprint's are a quarter of
        # a step early, so mixed with the jog the two swings cancel and the arms barely move) has its arms re-timed to
        # that; nothing else of it is moved
        lag = (wave(arm_swing(T)) - wave((T['footL'][:, 2] - T['footR'][:, 2]) / 2)) % 1.0
        shift = ((ARM_LAG - lag + 0.5) % 1.0 - 0.5) * n
        if abs(shift) > 0.25:
            for k in ARMS: T[k] = late(T[k], shift)
        print('[clip] %-13s arms %.2f of a step after the feet, moved %.2f frames' % (name, lag, shift if abs(shift) > 0.25 else 0))
    meta.update({'n': n, 'fps': fps, 'leg': round(leg, 4)})
    print('[clip] %-13s %-4s %3d frames at %d a second, leg %.3f m, closes to %.3f%s%s' % (
        name, kind, n, fps, leg, closes, ', %.2f legs/s towards %s, starts at frame %d' % (meta['speed'], meta['dir'], roll) if kind == 'gait' else '',
        ', beats %s' % meta['beats'] if kind == 'beat' else ''))
    meta['tracks'] = {k: [round(float(x), 4) for x in v.ravel()] for k, v in T.items()}
    return meta

out = {name: carry(name, kind, path) for name, kind, path in JOBS}
with open(DST, 'w') as f: json.dump(out, f, separators=(',', ':'))
print('[clip] wrote', DST)
