import bpy, json, math, sys
import numpy as np

argv = sys.argv[sys.argv.index('--') + 1:]
DST, JOBS = argv[0], [argv[i:i + 3] for i in range(1, len(argv), 3)]

C = np.array([[1, 0, 0], [0, 0, 1], [0, -1, 0]], dtype=np.float64)
FRONT = np.array([0.0, 0.0, 1.0]); DOWN = np.array([0.0, -1.0, 0.0])
BONES = ['Hips', 'Spine2', 'Head', 'LeftArm', 'LeftForeArm', 'LeftHand', 'RightArm', 'RightForeArm', 'RightHand',
         'LeftUpLeg', 'LeftLeg', 'LeftFoot', 'RightUpLeg', 'RightLeg', 'RightFoot']
SIDES = (('L', 'Left', 1.0), ('R', 'Right', -1.0))

def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)

def turns(R):
    x = math.asin(max(-1.0, min(1.0, -R[1, 2])))
    if abs(R[1, 2]) < 0.9999999: return [x, math.atan2(R[0, 2], R[2, 2]), math.atan2(R[1, 0], R[1, 1])]
    return [x, math.atan2(-R[2, 0], R[0, 0]), 0.0]

ARMS = ['upL', 'upR', 'foreL', 'foreR', 'fingL', 'fingR', 'palmL', 'palmR']
ARM_LAG = 0.42

def wave(x):
    a = np.arange(len(x)) * 2 * math.pi / len(x)
    return (math.atan2(float(np.sum(x * np.sin(a))), float(np.sum(x * np.cos(a)))) / (2 * math.pi)) % 1.0

def arm_swing(T):
    return ((T['upL'][:, 2] + T['foreL'][:, 2]) - (T['upR'][:, 2] + T['foreR'][:, 2])) / 4

def late(v, d):
    n = len(v); f = (np.arange(n) - d) % n; i = np.floor(f).astype(int); t = (f - i)[:, None]
    return unit(v[i] * (1 - t) + v[(i + 1) % n] * t)

def read(path):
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
        tops = [t for j, t in enumerate(tops) if j == 0 or t - tops[j - 1] > 4]
        roll = tops[0]
        meta['beats'] = [t - roll for t in tops]
    for k in T: T[k] = np.roll(T[k], -roll, axis=0)
    if kind == 'gait' and meta['dir'][1] > 0.7:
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
