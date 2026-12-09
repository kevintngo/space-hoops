# Rig a chibi player. A generated A-pose mesh goes in; a skinned, game-ready character comes out:
#   - turned to face forward (its shoes say which way that is), stood on the ground, scaled to height, reduced to a triangle budget
#   - a skeleton fitted by measuring the mesh: the neck is where it is narrowest under the head, the hands are what
#     reaches furthest out to either side, the legs part where nothing crosses the middle
#   - skin weights worked out limb by limb. An arm is what lies beyond the daylight between it and the trunk, seen from
#     the front, so a hand that hangs beside a thigh never pulls the shorts with it
#   - every joint left axis-aligned at rest (the mesh's own A-pose), so the game can drive them with plain rotations
#
# The body is a chibi: a head a third of its height, short limbs, big mitten hands that hang beside the shorts.
#
#   Blender -b --factory-startup --python tools/blender/rig-chibi.py -- in.glb out.glb out.json [--review dir] [--height 1.5] [--tris 30000] [--tex 2048]
import bpy, bmesh, json, math, os, sys
import numpy as np
from mathutils import Quaternion, Vector

argv = sys.argv[sys.argv.index('--') + 1:]
SRC, DST, META = argv[0], argv[1], argv[2]
opt = lambda name, d: (argv[argv.index(name) + 1] if name in argv else d)
REVIEW = opt('--review', None); HEIGHT = float(opt('--height', 1.5)); TRIS = int(opt('--tris', 30000)); TEX = int(opt('--tex', 2048))

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
bpy.ops.object.select_all(action='DESELECT')
for o in meshes: o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1: bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM'); bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
for o in list(bpy.context.scene.objects):
    if o != body: bpy.data.objects.remove(o, do_unlink=True)
body.name = 'body'; me = body.data

# ---- make it one skin. A generated mesh comes cut along the edges of its texture's patches: where two patches meet,
# each has its own copy of the points. They are made one again before anything else, or cutting the mesh down to size
# pulls every patch's edge its own way and the body comes open along its seams. (What the texture shows either side of
# a seam stays with each face's own corner, so the picture is not disturbed.)
def open_edges():
    bm = bmesh.new(); bm.from_mesh(me); n = sum(1 for e in bm.edges if e.is_boundary); bm.free(); return n
co = np.empty(len(me.vertices) * 3); me.vertices.foreach_get('co', co)
bm = bmesh.new(); bm.from_mesh(me); was = len(bm.verts)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=float(np.ptp(co.reshape(-1, 3), axis=0).max()) * 1e-5)
print('[rig] one skin: %d points made %d, %d open edges left' % (was, len(bm.verts), sum(1 for e in bm.edges if e.is_boundary)))
bm.to_mesh(me); bm.free(); me.update()
if me.has_custom_normals: bpy.ops.mesh.customdata_custom_splitnormals_clear()
def pts(): return np.array([v.co[:] for v in me.vertices], dtype=np.float64)
def put(P):
    me.vertices.foreach_set('co', P.ravel()); me.update()

# ---- stand it up: Blender's z is up. Its arms are held out to its sides, so it is wider across than it is deep;
# and its shoes stick out in front of its ankles.
P = pts()
if np.ptp(P[:, 0]) < np.ptp(P[:, 1]): P = P[:, [1, 0, 2]] * np.array([1, -1, 1])       # a quarter turn about z
P[:, 2] -= P[:, 2].min(); P *= HEIGHT / P[:, 2].max()
P[:, 0] -= (P[:, 0].min() + P[:, 0].max()) / 2
low = P[P[:, 2] < 0.07 * HEIGHT]; mid = P[(P[:, 2] > 0.3 * HEIGHT) & (P[:, 2] < 0.6 * HEIGHT) & (np.abs(P[:, 0]) < 0.08 * HEIGHT)]
if low[:, 1].mean() > mid[:, 1].mean(): P[:, :2] *= -1                                 # the game looks along Blender's -y
P[:, 1] -= mid[:, 1].mean() if len(mid) else 0
# (after any turn, the trunk is put back over the middle)
mid = P[(P[:, 2] > 0.3 * HEIGHT) & (P[:, 2] < 0.6 * HEIGHT) & (np.abs(P[:, 0]) < 0.08 * HEIGHT)]
P[:, 1] -= mid[:, 1].mean()
put(P)

# ---- fewer triangles
n = sum(len(p.vertices) - 2 for p in me.polygons)
if n > TRIS * 1.1:
    mod = body.modifiers.new('reduce', 'DECIMATE'); mod.ratio = TRIS / n
    bpy.ops.object.modifier_apply(modifier=mod.name)
    print('[rig] cut down to %d triangles, %d open edges' % (sum(len(p.vertices) - 2 for p in me.polygons), open_edges()))
for p in me.polygons: p.use_smooth = True
P = pts(); N = len(P); H = HEIGHT
X, Y, Z = P[:, 0], P[:, 1], P[:, 2]                                                    # across (+x: its left), back (-y: front), up

# ---- measure
sstep = lambda a, b, x: (lambda t: t * t * (3 - 2 * t))(np.clip((np.asarray(x, dtype=np.float64) - a) / (b - a), 0, 1))
unit = lambda v: v / np.linalg.norm(v)
def width_at(z, band=0.012):
    m = np.abs(Z - z) < band * H
    return np.ptp(X[m]) if m.sum() > 8 else 9.0
zs = np.linspace(0.5 * H, 0.82 * H, 80)
neck_z = float(zs[int(np.argmin([width_at(z) for z in zs]))])

# The arms. Seen from the front there is daylight between an arm and the trunk, from the hand up to the armpit, where
# it closes. A fence down the middle of that daylight, and a second through the armpit square to the arm, mark off
# what is arm. (No walking along the surface: a mitten that brushes the shorts stays a mitten.)
ea = np.array([e.vertices[0] for e in me.edges]); eb = np.array([e.vertices[1] for e in me.edges])
# (the daylight is looked for among more points than the mesh's corners: the middles of its edges and faces too)
DENSE = np.vstack([P, (P[ea] + P[eb]) / 2, np.array([f.center[:] for f in me.polygons])])
hand = {}; S = {}; E = {}; W = {}; ARM = {}
for sd, sg in (('L', 1), ('R', -1)):
    xs = X * sg; qx = DENSE[:, 0] * sg; qz = DENSE[:, 2]
    up = (xs > 0) & (Z > 0.2 * H)                                                     # (above the shoes, which stick out too)
    reach = xs[up].max()
    hm = up & (xs > reach - 0.09 * H) & (Z < neck_z - 0.12 * H)
    tip = P[hm][np.argmin(P[hm][:, 2])]
    track = []; prev = None; miss = 0; z = tip[2] + 0.012 * H
    while z < neck_z + 0.03 * H:
        row = np.sort(qx[(qx > 0.02 * H) & (np.abs(qz - z) < 0.006 * H)])
        if len(row) >= 8:
            gap = np.diff(row); mid = (row[1:] + row[:-1]) / 2
            if prev is None: cand = np.nonzero((gap > 0.004 * H) & (mid < tip[0] * sg))[0]; k = cand[np.argmax(gap[cand])] if len(cand) else -1
            else: cand = np.nonzero((gap > 0.004 * H) & (np.abs(mid - prev) < 0.03 * H))[0]; k = cand[np.argmin(np.abs(mid[cand] - prev))] if len(cand) else -1
            if k >= 0: track.append((z, mid[k], gap[k])); prev = mid[k]; miss = 0
            elif prev is not None:
                miss += 1
                if miss >= 3: break                                                   # the armpit: the daylight has closed
        z += 0.004 * H
    track = np.array(track)
    if len(track) < 8: raise SystemExit('[rig] no daylight between the %s arm and the trunk: the arms must be held away from the body' % sd)
    tz_, tx_, tw_ = track[:, 0], np.convolve(np.pad(track[:, 1], 2, mode='edge'), np.ones(5) / 5, mode='valid'), track[:, 2]
    pit_z = tz_[-1] + 0.006 * H; pit_x = tx_[-1]
    below = np.interp(Z, tz_, tx_)
    pre = (xs > below) & (Z < pit_z) & (Z > tip[2] - 0.01 * H)
    c0 = P[pre].mean(0); _, _, vt = np.linalg.svd(P[pre] - c0, full_matrices=False)
    d = unit(vt[0]); d = d if d[2] < 0 else -d                                         # along the arm, towards the hand
    # above the armpit the arm is buried in the shoulder: there the fence carries on up the way the arm itself runs
    fence = np.where(Z > pit_z, pit_x + (Z - pit_z) * (d[0] * sg / d[2]), below)
    room = np.where(Z > pit_z, 0.006 * H, np.clip(np.interp(Z, tz_, tw_) * 0.2, 0.0005 * H, 0.004 * H))
    outside = sstep(-1, 1, (xs - fence) / room)
    # the arm's own middle line, from two rings of it: one under the armpit, one half way to the hand
    pit = np.array([sg * pit_x, c0[1], pit_z]); along = (P - pit) @ d
    s0 = P[(xs > fence) & (along > 0.0) & (along < 0.03 * H)].mean(0)
    L = float((tip - s0) @ d)
    mid = (xs > fence) & (np.abs(along - 0.45 * L) < 0.03 * H)
    axis = unit(P[mid].mean(0) - s0)
    thick = float(np.median(np.linalg.norm(np.cross(P[mid] - s0, axis), axis=1)))
    # the shoulder joint: up that middle line, to an arm's thickness under the top of the shoulder
    sh = s0.copy()
    for _ in range(3):
        over = (np.abs(xs - sh[0] * sg) < 0.012 * H) & (Z < neck_z - 0.004 * H) & (Z > pit_z) & (np.abs(Y - sh[1]) < 0.08 * H)
        top = Z[over].max() if over.sum() else sh[2] + thick
        sh = s0 + axis * ((top - thick * 1.05 - s0[2]) / axis[2])
    S[sd] = sh
    along = (P - sh) @ axis
    arm = (xs > 0) * outside * sstep(-0.022 * H, 0.034 * H, along) * (Z > tip[2] - 0.02 * H)
    L = float((tip - S[sd]) @ axis)
    E[sd] = S[sd] + axis * L * 0.3; W[sd] = S[sd] + axis * L * 0.6
    hm = (arm > 0.5) & ((P - W[sd]) @ axis > 0)
    hand[sd] = {'c': P[hm].mean(0), 'tip': tip}
    ARM[sd] = (arm, axis)
    print('[rig] %s arm: armpit %.3f, %.3f  shoulder %s  wrist %s  length %.3f' % (sd, pit_x, pit_z, np.round(S[sd], 3), np.round(W[sd], 3), L))

# the legs part where nothing crosses the middle any more
crotch = 0.0
for z in np.linspace(0.2 * H, 0.6 * H, 160):
    if ((np.abs(Z - z) < 0.006 * H) & (np.abs(X) < 0.012 * H)).sum() > 0: crotch = float(z); break
HIP = {}; KNEE = {}; ANK = {}
ank_z = 0.105 * H
for sd, sg in (('L', 1), ('R', -1)):
    def leg_at(z):
        m = (X * sg > 0.01 * H) & (X * sg < 0.2 * H) & (np.abs(Z - z) < 0.012 * H) & (np.abs(Y) < 0.16 * H) & (ARM[sd][0] < 0.1)
        return P[m].mean(0)
    a = leg_at(ank_z + 0.03 * H); t = leg_at(crotch - 0.03 * H)
    hip_z = crotch + 0.05 * H
    HIP[sd] = np.array([t[0], t[1], hip_z]); ANK[sd] = np.array([a[0], a[1], ank_z])
    KNEE[sd] = np.array([(t[0] + a[0]) / 2, (t[1] + a[1]) / 2 - 0.004 * H, (hip_z + ank_z) / 2])
hips = np.array([0, HIP['L'][1], crotch + 0.075 * H])
torso = np.array([0, hips[1], hips[2] + (neck_z - hips[2]) * 0.38])
head = np.array([0, hips[1], neck_z])
J = {'hips': hips, 'torso': torso, 'head': head}
for sd in 'LR':
    J['arm' + sd] = S[sd]; J['fore' + sd] = E[sd]; J['hand' + sd] = W[sd]
    J['leg' + sd] = HIP[sd]; J['shin' + sd] = KNEE[sd]; J['foot' + sd] = ANK[sd]
PARENT = {'hips': None, 'torso': 'hips', 'head': 'torso', 'armL': 'torso', 'foreL': 'armL', 'handL': 'foreL', 'armR': 'torso', 'foreR': 'armR', 'handR': 'foreR',
          'legL': 'hips', 'shinL': 'legL', 'footL': 'shinL', 'legR': 'hips', 'shinR': 'legR', 'footR': 'shinR'}
print('[rig] neck %.3f crotch %.3f' % (neck_z, crotch))

# ---- who moves what
Wt = {k: np.zeros(N) for k in J}
arm_all = np.zeros(N)
for sd in 'LR':
    a, axis = ARM[sd]
    f = sstep(-0.026 * H, 0.026 * H, (P - E[sd]) @ axis)
    hnd = sstep(-0.022 * H, 0.022 * H, (P - W[sd]) @ axis)
    Wt['arm' + sd] = a * (1 - f); Wt['fore' + sd] = a * f * (1 - hnd); Wt['hand' + sd] = a * f * hnd
    arm_all += a
arm_all = np.clip(arm_all, 0, 1)
rest = 1 - arm_all
hd = sstep(neck_z - 0.012 * H, neck_z + 0.02 * H, Z) * rest
Wt['head'] = hd; rest = rest - hd
# the legs: under the hips, the left half and the right half
leg_all = np.zeros(N)
for sd, sg in (('L', 1), ('R', -1)):
    half = sstep(-0.012 * H, 0.012 * H, X * sg)
    l = rest * half * sstep(HIP[sd][2] + 0.03 * H, HIP[sd][2] - 0.045 * H, Z)
    k = sstep(KNEE[sd][2] + 0.024 * H, KNEE[sd][2] - 0.024 * H, Z)
    a = sstep(ANK[sd][2] + 0.04 * H, ANK[sd][2] + 0.005 * H, Z)
    Wt['leg' + sd] = l * (1 - k); Wt['shin' + sd] = l * k * (1 - a); Wt['foot' + sd] = l * k * a
    leg_all += l
rest = np.clip(rest - leg_all, 0, 1)
tz = sstep(hips[2] - 0.005 * H, torso[2] + 0.045 * H, Z)
Wt['torso'] = rest * tz; Wt['hips'] = rest * (1 - tz)
# smooth it a little along the surface, so no edge of the mesh has to stretch across a sudden change. Points that
# share a place (the mesh is split along its texture's seams) are one point here, and stay together.
_, wid = np.unique(np.round(P, 4), axis=0, return_inverse=True); wid = wid.ravel(); NW = int(wid.max()) + 1
ia = np.concatenate([wid[ea], wid[eb]]); ib = np.concatenate([wid[eb], wid[ea]])
deg = np.maximum(np.bincount(ia, minlength=NW), 1)
cnt = np.maximum(np.bincount(wid, minlength=NW), 1)
for k in Wt:
    w = np.bincount(wid, weights=Wt[k], minlength=NW) / cnt
    for _ in range(3): w = 0.5 * w + 0.5 * np.bincount(ia, weights=w[ib], minlength=NW) / deg
    Wt[k] = w[wid]
tot = sum(Wt.values()); tot[tot < 1e-6] = 1
for k in Wt: Wt[k] = Wt[k] / tot
# which way each palm faces as it rests. A mitten is flattest across its palm; one hanging by the thigh has its palm
# towards the body's middle (a curled hand's palm is not where its fingers point, and a pose that turns the hand
# has to know which side is which, or every hand it asks for is turned by however far this is from straight back)
for sd, sg in (('L', 1), ('R', -1)):
    m = Wt['hand' + sd] > 0.5
    n = np.linalg.svd(P[m] - P[m].mean(0), full_matrices=False)[2][2]
    hand[sd]['palm'] = n if n[0] * sg < 0 else -n
    print('[rig] %s palm faces %s' % (sd, np.round(n if n[0] * sg < 0 else -n, 3)))

# ---- the skeleton, and the skin hung on it
ad = bpy.data.armatures.new('rig'); rig = bpy.data.objects.new('rig', ad); bpy.context.scene.collection.objects.link(rig)
bpy.context.view_layer.objects.active = rig; bpy.ops.object.mode_set(mode='EDIT')
for name in PARENT:
    eb = ad.edit_bones.new(name); eb.head = Vector(J[name]); eb.tail = Vector(J[name]) + Vector((0, 0, 0.06)); eb.align_roll(Vector((0, -1, 0)))
for name, par in PARENT.items():
    if par: ad.edit_bones[name].parent = ad.edit_bones[par]; ad.edit_bones[name].use_connect = False
bpy.ops.object.mode_set(mode='OBJECT')
for name in PARENT:
    g = body.vertex_groups.new(name=name); w = Wt[name]
    for i in np.nonzero(w > 0.004)[0]: g.add([int(i)], float(w[i]), 'REPLACE')
body.parent = rig; mod = body.modifiers.new('Armature', 'ARMATURE'); mod.object = rig

# ---- its pictures, no larger than the game needs
for img in bpy.data.images:
    if img.size[0] > TEX: img.scale(TEX, TEX)

game = lambda v: [round(float(v[0]), 4), round(float(v[2]), 4), round(float(-v[1]), 4)]                         # y up, z forward
hm = (Z > neck_z + 0.02 * H)
front = P[hm & (np.abs(X) < 0.03 * H)]
nose = front[np.argmin(front[:, 1])]
out = {
    'height': HEIGHT, 'joints': {k: game(v) for k, v in J.items()}, 'tris': sum(len(p.vertices) - 2 for p in me.polygons),
    'hands': {sd: {'c': game(hand[sd]['c']), 'tip': game(hand[sd]['tip']), 'palm': game(hand[sd]['palm'])} for sd in 'LR'},
    'head': {'min': game(P[hm].min(0) * np.array([1, 0, 1]) + np.array([0, P[hm][:, 1].max(), 0])), 'max': game(P[hm].max(0) * np.array([1, 0, 1]) + np.array([0, P[hm][:, 1].min(), 0])), 'nose': game(nose)},
    'toe': {sd: game(P[(X * sg > 0) & (Z < 0.1 * H)][np.argmin(P[(X * sg > 0) & (Z < 0.1 * H)][:, 1])]) for sd, sg in (('L', 1), ('R', -1))},
}
with open(META, 'w') as f: json.dump(out, f, indent=1)
bpy.ops.object.select_all(action='SELECT')
bpy.ops.export_scene.gltf(filepath=DST, export_format='GLB', export_skins=True, export_animations=False, export_yup=True, export_apply=False, export_image_format='WEBP', export_image_quality=90)
print('[rig] wrote', DST, out['tris'], 'triangles')

# ---- look at it: at rest, and bent the way the game will bend it
if REVIEW:
    os.makedirs(REVIEW, exist_ok=True)
    sc = bpy.context.scene; sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.light = 'STUDIO'; sc.display.shading.color_type = 'TEXTURE'
    sc.render.resolution_x = 900; sc.render.resolution_y = 1000; sc.render.film_transparent = False
    sc.world = bpy.data.worlds.new('w'); sc.world.color = (0.18, 0.18, 0.2)
    cd = bpy.data.cameras.new('cam'); cd.type = 'ORTHO'; cd.ortho_scale = 2.3; cam = bpy.data.objects.new('cam', cd); sc.collection.objects.link(cam); sc.camera = cam
    def shot(name, yaw):
        cam.location = Vector((0, 0, 0.85)) + Vector((math.sin(yaw) * 6, -math.cos(yaw) * 6, 0)); cam.rotation_euler = (math.pi / 2, 0, yaw)
        sc.render.filepath = os.path.join(REVIEW, name + '.png'); bpy.ops.render.render(write_still=True)
    def turn(name, axis, angle):        # about an axis in the game's frame (x across, y up, z forward), as the mesh rests
        pb = rig.pose.bones[name]; pb.rotation_mode = 'QUATERNION'; pb.rotation_quaternion = Quaternion(Vector(axis), angle)
    shot('rest_front', 0); shot('rest_side', math.pi / 2)
    # a shot: both arms up and forward, elbows bent, a knee lifted
    turn('armR', (1, 0, 0), -2.3); turn('foreR', (1, 0, 0), -0.9); turn('armL', (1, 0, 0), -1.9); turn('foreL', (1, 0, 0), -1.2); turn('handR', (1, 0, 0), 0.5)
    turn('legL', (1, 0, 0), -1.0); turn('shinL', (1, 0, 0), 1.2); turn('torso', (1, 0, 0), -0.1); turn('head', (0, 1, 0), 0.5)
    shot('shot_front', 0.5); shot('shot_side', math.pi / 2); shot('shot_back', math.pi - 0.5)
    for pb in rig.pose.bones: pb.rotation_quaternion = Quaternion()
    # a dribble crouch: arms out and down, deep knees, the trunk leant in
    turn('armR', (0, 0, 1), -0.7); turn('armL', (0, 0, 1), 0.9); turn('foreL', (1, 0, 0), -1.3); turn('foreR', (1, 0, 0), -0.6)
    turn('legL', (1, 0, 0), -0.9); turn('shinL', (1, 0, 0), 1.3); turn('legR', (1, 0, 0), 0.5); turn('shinR', (1, 0, 0), 0.9); turn('torso', (1, 0, 0), 0.35); turn('head', (1, 0, 0), -0.3)
    shot('crouch_front', 0.4); shot('crouch_side', math.pi / 2)
