# Frost Terrace: the second rung. A paved stone terrace cut into the shoulder of a mountain, at night under a full
# moon: flagstones glazed with ice, a low wall of hewn blocks capped with snow, fire bowls on plinths along it, a tall
# square pillar at each corner. The mountain goes on up to the left and behind the eye, a frozen fall and great
# crystals of ice on the bank above the wall; behind the hoop and to the right the ground falls away into a valley
# under mist, with foothills across it and a great range behind them. The hoop is a column of stone with a timber
# beam, its board a slab of ice. No trees, no temple, no stair.
#
#   Blender -b --factory-startup --python tools/blender/levels/ice.py -- public/assets/levels/ice
import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from kit import *
from mathutils import noise

OUT = sys.argv[sys.argv.index('--') + 1]
random.seed(11)

WALK = 2.4                       # the paving round the court
X1 = HALF_W + WALK               # the wall's inner face, either side
Z0 = -3.4                        # the wall's inner face behind the hoop
Z1 = APRON_Z + 1.6               # and behind the camera
WT = 0.6                         # how thick the wall is
WALL_H = 1.0
XO, ZB, ZF = X1 + WT, Z0 - WT, Z1 + WT        # the wall's outer faces
PILLAR_H = 3.7
PLINTH_H = 1.42

clamp = lambda v, a=0.0, b=1.0: max(a, min(b, v))
smooth = lambda t: t * t * (3 - 2 * t)
def wave(x, z, s, k=0.0): return noise.noise(Vector((x * s, z * s, k)))        # chance that looks the same every time: -1 .. 1

# =====================================================================================================================
# the ground: one floor of flagstones from wall to wall (the game paints the court on it), on a block of masonry
plane('court', 'court', -XO, XO, ZB, ZF, 0.0, cut=2.0)
box('base', 'cliff', (0, -0.03 - 7, (ZB + ZF) / 2), (2 * XO + 0.5, 14, ZF - ZB + 0.5), bevel=0.14, segs=2)

# =====================================================================================================================
# stonework: every block is its own, a little out of true, and one of three greys
STONE = {'stone_a': [], 'stone_b': [], 'stone_c': []}
def stone(c, s, rot=None, kind=None):
    STONE[kind or random.choice(list(STONE))].append((c, s) if rot is None else (c, s, rot))

def wall_run(a, b, along_x, at):
    """Two courses of blocks from a to b, their joints staggered. `at`: where the wall's middle runs."""
    h = WALL_H / 2
    for k in range(2):
        t = a - (0.0 if k == 0 else random.uniform(0.35, 0.6))
        while t < b - 0.05:
            L = random.uniform(0.85, 1.4)
            if b - (t + L) < 0.55: L = b - t
            d = WT + random.uniform(-0.04, 0.05); c = t + L / 2; y = h * (k + 0.5)
            stone((c, y, at) if along_x else (at, y, c), (L - 0.016, h - 0.014, d) if along_x else (d, h - 0.014, L - 0.016))
            t += L
wall_run(-XO, XO, True, Z0 - WT / 2)
wall_run(-XO, XO, True, Z1 + WT / 2)
wall_run(ZB, ZF, False, -(X1 + WT / 2))
wall_run(ZB, ZF, False, X1 + WT / 2)

def pillar(x, z, tall):
    stone((x, 0.2, z), (1.26, 0.4, 1.26)); y = 0.4
    n = round((tall - 0.4 - 0.55) / 0.62); hh = (tall - 0.4 - 0.55) / n
    for i in range(n):
        w = 0.92 + random.uniform(-0.03, 0.03)
        stone((x + random.uniform(-0.015, 0.015), y + hh / 2, z + random.uniform(-0.015, 0.015)), (w, hh - 0.014, w)); y += hh
    stone((x, y + 0.14, z), (1.18, 0.28, 1.18)); y += 0.28
    stone((x, y + 0.135, z), (0.98, 0.27, 0.98))
CORNERS = [(sx * (X1 + WT / 2), z) for sx in (-1, 1) for z in (Z0 - WT / 2, Z1 + WT / 2)]
for (x, z) in CORNERS: pillar(x, z, PILLAR_H)

# the fire bowls: each on a plinth standing in the wall
FIRES = [(-3.6, Z0 - WT / 2), (3.6, Z0 - WT / 2), (-(X1 + WT / 2), 1.2), (X1 + WT / 2, 1.2), (-(X1 + WT / 2), 8.4), (X1 + WT / 2, 8.4), (-3.6, Z1 + WT / 2), (3.6, Z1 + WT / 2)]
bowls = []; coals = []
for (x, z) in FIRES:
    stone((x, 0.11, z), (1.08, 0.22, 1.08)); stone((x, 0.22 + 0.52, z), (0.86, 1.04, 0.86)); stone((x, 1.26 + 0.08, z), (1.06, 0.16, 1.06))
    t = PLINTH_H
    bowls.append(lathe_path([(0.2, t), (0.22, t + 0.03), (0.1, t + 0.07), (0.085, t + 0.2), (0.17, t + 0.25), (0.34, t + 0.32), (0.43, t + 0.42), (0.455, t + 0.47), (0.475, t + 0.5), (0.44, t + 0.505)], x, z))
    coals.append(lathe_path([(0.43, t + 0.49), (0.37, t + 0.545), (0.22, t + 0.59), (0.0, t + 0.6)], x, z))
bars('bowls', 'iron', bowls, segs=10, sharp=28)
bars('coals', 'coals', coals, segs=10, sharp=28)

# =====================================================================================================================
# the hoop: a column of stone, a timber beam out to the board, rope round the column, the board a slab of ice
def stone_pole(m):
    top = NECK_Y - 0.16
    blocks = [((0, 0.15, POLE_Z), (1.0, 0.3, 1.0))]
    n = 5; y = 0.3; hh = (top - 0.3) / n; widths = []
    for i in range(n):
        w = 0.74 - i * 0.035; widths.append((y, y + hh, w))
        blocks.append(((random.uniform(-0.012, 0.012), y + hh / 2, POLE_Z + random.uniform(-0.012, 0.012)), (w, hh - 0.014, w))); y += hh
    blocks.append(((0, NECK_Y + 0.16 + 0.15, POLE_Z), (0.66, 0.3, 0.66)))                  # the stone that holds the beam down
    boxes('hoop_column', 'stone_b', blocks, bevel=0.04)
    # the beam, and a strut under it
    z0 = POLE_Z - 0.5; z1 = BOARD_Z - BOARD_D - 0.03
    rise, run = 0.8, 0.72
    strut = ((0, NECK_Y - 0.16 - rise / 2, POLE_Z + 0.3 + run / 2), (0.16, 0.16, math.hypot(rise, run) + 0.1), Matrix.Rotation(-math.atan2(rise, run), 4, 'X'))
    boxes('hoop_beam', 'wood', [((0, NECK_Y, (z0 + z1) / 2), (0.3, 0.32, z1 - z0)), strut], bevel=0.02, turn=True)
    # iron: the plate at the board's back, straps round the beam, rods out to the board's corners
    boxes('hoop_iron', m['steel'], [((0, NECK_Y, BOARD_Z - BOARD_D - 0.03), (0.56, 0.56, 0.04)), ((0, NECK_Y, POLE_Z + 0.46), (0.34, 0.36, 0.07)), ((0, NECK_Y, z1 - 0.2), (0.34, 0.36, 0.07)), ((0, NECK_Y, z0 + 0.1), (0.34, 0.36, 0.07))], bevel=0.008)
    rods = []
    for sx in (-1, 1):
        for sy in (-1, 1):
            rods.append(([(0, NECK_Y, POLE_Z + 0.9), (sx * BOARD_W * 0.36, BOARD_Y0 + BOARD_H * (0.5 + sy * 0.36), BOARD_Z - BOARD_D - 0.01)], 0.02))
    bars('hoop_rods', m['steel'], rods, segs=6)
    # rope: lashed round the column twice
    ropes = []
    for at in (0.98, 2.1):
        w = next(w for (a, b, w) in widths if a <= at < b); half = w / 2 + 0.016; pts = []
        for i in range(5 * 40 + 1):
            th = 2 * math.pi * i / 40; c, s = math.cos(th), math.sin(th)
            pts.append((half * math.copysign(abs(c) ** 0.16, c), at + 0.054 * i / 40, POLE_Z + half * math.copysign(abs(s) ** 0.16, s)))
        ropes.append((pts, 0.027))
    bars('hoop_rope', 'rope', ropes, segs=8, sharp=60)
    solid_box(-0.4, 0, POLE_Z - 0.4, 0.4, NECK_Y + 0.46, POLE_Z + 0.4, 'wall')
    solid_box(-0.15, NECK_Y - 0.16, POLE_Z, 0.15, NECK_Y + 0.16, BOARD_Z - BOARD_D, 'wood')
    walk_block(-0.66, POLE_Z - 0.66, 0.66, POLE_Z + 0.66)
hoop(pole=stone_pole, steel='iron', board='iceboard', paint='frost')

# icicles under the board, longest at its corners
ic = []
for sx in (-1, 1):
    for k in range(5):
        x = sx * (BOARD_W / 2 + 0.02 - k * 0.11 - random.uniform(0, 0.03)); L = random.uniform(0.2, 0.44) * (1 - k * 0.14)
        y = BOARD_Y0 - 0.04; z = BOARD_Z - BOARD_D / 2 + random.uniform(-0.02, 0.02)
        ic.append(([(x, y + 0.03, z), (x, y - L * 0.4, z), (x, y - L, z)], [random.uniform(0.03, 0.042), 0.019, 0.0]))
for k in range(6):
    z = POLE_Z + 0.75 + k * 0.1 + random.uniform(-0.03, 0.03); L = random.uniform(0.08, 0.2)
    ic.append(([(random.uniform(-0.08, 0.08), NECK_Y - 0.15, z), (0, NECK_Y - 0.16 - L * 0.4, z), (0, NECK_Y - 0.16 - L, z)], [0.022, 0.012, 0.0]))
bars('icicles', 'ice', ic, segs=6, sharp=30)

# =====================================================================================================================
# a bench against the wall: a plank seat on two stones
BX, BZ, BW = -5.3, Z0 + 0.8, 2.7
stone((BX - 0.95, 0.21, BZ), (0.42, 0.42, 0.62)); stone((BX + 0.95, 0.21, BZ), (0.42, 0.42, 0.62))
boxes('bench', 'wood', [((BX, 0.485, BZ - 0.16), (BW, 0.13, 0.3)), ((BX, 0.485, BZ + 0.16), (BW, 0.13, 0.3))], bevel=0.015)
for name, list_ in STONE.items(): boxes(name, name, list_, bevel=0.04)

# =====================================================================================================================
# the mountain. The terrace is cut level into its shoulder: the ground climbs away to the west and south-west (left of
# the hoop, and behind the eye) to a crest far overhead, and falls to the north and east into a valley that lies under
# mist. Across the valley stand a line of foothills and, behind them, the great range. It is all one skin, made from
# one function of where you stand (land), finest near the terrace and coarser the farther off.
import numpy as np
from mathutils.bvhtree import BVHTree

LIGHT = (0.533, 0.5, -0.682)     # towards the moon's light: the same as in src/levels/ice.ts
FAR_LIGHT = (0.925, 0.342, -0.163)                # and towards it as the range across the valley is lit: from further round, so its faces stand out (the same again)
WIND = (0.93, 0.37)              # the way the wind goes (x, z): the same as in src/levels/ice.ts
MOON_AZ = math.atan2(0.397, 0.892)                # where the moon hangs, east of north: the range stands lower under it
CX, CZ = 0.0, (ZB + ZF) / 2      # the terrace's middle
UP = (-0.9, 0.436)               # uphill (x, z)

def _grad(ix, iy, seed):
    h = (ix * 374761393 + iy * 668265263 + seed * 2147483647) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    h ^= h >> 16
    a = (h & 0xFFFF) * (2 * math.pi / 65536.0)
    return np.cos(a), np.sin(a)
def gnoise(x, y, seed=0):
    """Chance that looks the same every time, for many points at once: about -1 .. 1."""
    x = np.asarray(x, dtype=np.float64); y = np.asarray(y, dtype=np.float64) + x * 0
    xi = np.floor(x).astype(np.int64); yi = np.floor(y).astype(np.int64)
    fx = x - xi; fy = y - yi
    u = fx * fx * fx * (fx * (fx * 6 - 15) + 10); v = fy * fy * fy * (fy * (fy * 6 - 15) + 10)
    def corner(ix, iy, dx, dy):
        gx, gy = _grad(ix, iy, seed); return gx * dx + gy * dy
    a = corner(xi, yi, fx, fy); b = corner(xi + 1, yi, fx - 1, fy); c = corner(xi, yi + 1, fx, fy - 1); d = corner(xi + 1, yi + 1, fx - 1, fy - 1)
    return (a + (b - a) * u + (c - a + (a - b - c + d) * u) * v) * 1.41
def fbm(x, y, octaves=4, gain=0.5, lac=2.03, seed=0):
    s = 0.0; a = 1.0; f = 1.0; t = 0.0
    for i in range(octaves): s = s + a * gnoise(np.asarray(x) * f, np.asarray(y) * f, seed + i * 17); t += a; a *= gain; f *= lac
    return s / t
def ridged(x, y, octaves=5, gain=0.5, lac=2.07, seed=0):
    """Sharp crests with hollows between: 0 .. 1."""
    s = 0.0; a = 1.0; f = 1.0; t = 0.0; w = 1.0
    for i in range(octaves):
        n = 1.0 - np.abs(gnoise(np.asarray(x) * f, np.asarray(y) * f, seed + i * 31)); n = n * n * w
        w = np.clip(n * 1.7, 0.0, 1.0)
        s = s + a * n; t += a; a *= gain; f *= lac
    return s / t
def sstep(a, b, t):
    t = np.clip((np.asarray(t, dtype=np.float64) - a) / (b - a), 0.0, 1.0); return t * t * (3 - 2 * t)
def tent(d, w, p): return np.maximum(0.0, 1 - np.abs(d) / w) ** p
def crags(x, z, seed, size=52.0):
    """What a mountain's face is made of: crests with gullies between them, bent as they run. About -0.45 .. 0.55."""
    wx = x + 0.17 * size * fbm(x / size, z / size, 2, seed=seed + 1); wz = z + 0.17 * size * fbm(x / size + 9.1, z / size, 2, seed=seed + 2)
    return ridged(wx / size, wz / size, 5, gain=0.55, seed=seed) - 0.45

def outside(x, z):
    """How far a place is outside the wall's outer face (0 on the terrace)."""
    return np.hypot(np.maximum(np.abs(x) - XO, 0), np.maximum(np.maximum(ZB - z, z - ZF), 0))

def land(x, z):
    """How high the ground stands, anywhere."""
    x = np.asarray(x, dtype=np.float64); z = np.asarray(z, dtype=np.float64)
    r = np.hypot(x - CX, z - CZ)
    # ---- this mountain: up to a crest of peaks and saddles, down into the valley, with spurs and ribs standing out of it
    wx = x + 16 * fbm(x * 0.009, z * 0.009, 3, seed=5); wz = z + 16 * fbm(x * 0.009 + 31.7, z * 0.009, 3, seed=6)
    s = (wx - CX) * UP[0] + (wz - CZ) * UP[1]; t = (wz - CZ) * UP[0] - (wx - CX) * UP[1]
    crest = 172.0
    up = np.clip(s, 0, crest); dn = np.minimum(s, 0)
    top = 0.78 + 0.3 * ridged(t * 0.007, 0.5, 4, seed=9)
    h = (0.55 * up + 0.0016 * up * up) * top - 1.1 * np.maximum(s - crest, 0) + 0.8 * dn - 0.0022 * dn * dn
    h = np.maximum(h, -108.0)
    h = h + (ridged(x * 0.0062, z * 0.0062, 5, seed=11) - 0.42) * (24 + 0.15 * up) + crags(x, z, 23, 50.0) * (13 + 0.06 * up) + crags(x, z, 29, 19.0) * 4.0
    # ---- across the valley: the foothills, and the range behind them, all teeth
    foot_r = 248 + 26 * fbm(x * 0.006, z * 0.006, 3, seed=41); main_r = 345 + 22 * fbm(x * 0.005, z * 0.005, 3, seed=42)
    az = np.arctan2(x - CX, -(z - CZ))
    low = 1 - 0.72 * np.exp(-((az - MOON_AZ) / 0.3) ** 2)
    tf = tent(r - foot_r, 48, 1.3); tm = tent(r - main_r, 96, 1.45)
    foot = tf * (72 + 24 * ridged(x * 0.012, z * 0.012, 5, seed=43)) + tf * (1 - 0.5 * tf) * crags(x, z, 51, 30.0) * 16
    main = tm * (74 + 124 * low * ridged(x * 0.0068, z * 0.0068, 6, seed=47) ** 1.5) + tm * (1 - 0.45 * tm) * (crags(x, z, 57, 56.0) * 44 + crags(x, z, 61, 21.0) * 9)
    far = -76 + np.maximum(foot, main) + 2.5 * fbm(x * 0.03, z * 0.03, 4, seed=48)
    k = sstep(168, 214, r)
    h = h * (1 - k) + far * k
    # ---- the terrace: the ground is cut level to it, with a bank above it on the uphill side and a drop below it on the other
    d = outside(x, z)
    pad = -1.5 + 2.0 * sstep(-9, 7, (x - CX) * UP[0] + (z - CZ) * UP[1])
    k = sstep(0.4, 9 + 5 * fbm(x * 0.05, z * 0.05, 3, seed=2), d)
    h = pad + (h - pad) * k
    return h + sstep(2, 20, d) * 1.5 * fbm(x * 0.085, z * 0.085, 4, seed=3) + sstep(0.5, 5, d) * 0.22 * fbm(x * 0.45, z * 0.45, 3, seed=4)
def ground(x, z): return float(land(x, z))

def mountain():
    rings = []; r = 7.0
    for (r_end, n, stretch) in ((70.0, 256, 1.15), (200.0, 512, 1.7), (379.0, 1024, 2.3)):
        while r < r_end: rings.append((r, n)); r *= 1 + 2 * math.pi / n * stretch
    rings.append((380.0, 1024))
    start = []; xs = []; zs = []; at = 0
    for (r, n) in rings:
        th = 2 * math.pi * np.arange(n) / n
        start.append(at); at += n; xs.append(CX + r * np.cos(th)); zs.append(CZ + r * np.sin(th))
    X = np.concatenate(xs); Z = np.concatenate(zs)
    # a point under the terrace is drawn out to its nearest edge, so the ground ends at the foot of the wall
    ins = (np.abs(X) < XO) & (Z > ZB) & (Z < ZF)
    e = np.argmin(np.stack([XO - X, X + XO, Z - ZB, ZF - Z]), axis=0)
    X = np.where(ins & (e == 0), XO, np.where(ins & (e == 1), -XO, X)); Z = np.where(ins & (e == 2), ZB, np.where(ins & (e == 3), ZF, Z))
    Y = land(X, Z)
    bm = bmesh.new()
    V = [bm.verts.new((X[i], -Z[i], Y[i])) for i in range(len(X))]
    def face(ids):
        if all(ins[i] for i in ids): return
        try: bm.faces.new([V[i] for i in ids])
        except ValueError: pass
    for k in range(len(rings) - 1):
        na, nb = rings[k][1], rings[k + 1][1]; a0, b0 = start[k], start[k + 1]
        for i in range(na):
            j = (i + 1) % na
            if na == nb: face((a0 + i, b0 + i, b0 + j, a0 + j))
            else:
                # twice as many round the next ring: three triangles to each side of this one
                face((a0 + i, b0 + 2 * i, b0 + 2 * i + 1)); face((a0 + i, b0 + 2 * i + 1, a0 + j)); face((a0 + j, b0 + 2 * i + 1, b0 + (2 * i + 2) % nb))
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=0.01)
    bmesh.ops.dissolve_degenerate(bm, edges=bm.edges, dist=0.01)
    loose = [v for v in bm.verts if not v.link_faces]
    if loose: bmesh.ops.delete(bm, geom=loose, context='VERTS')
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if sum(f.normal.z for f in bm.faces) < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.normal_update(); bm.verts.ensure_lookup_table(); bm.verts.index_update()
    # what the game cannot work out for itself so far from the court, kept with every point (as its place in a picture
    # it has none of): how much of the moon reaches it over the ridges, and how much of the sky it sees
    tree = BVHTree.FromBMesh(bm)
    def cone_(towards):
        L = B(*towards).normalized(); side = L.cross(Vector((0, 0, 1))).normalized(); over = L.cross(side)
        return [L] + [(L + (side * math.cos(a) + over * math.sin(a)) * 0.035).normalized() for a in (0.4, 2.0, 3.5, 5.1)]
    near_cone = cone_(LIGHT); mid = B(CX, 0, CZ)
    sky = [Vector((math.cos(el) * math.cos(az), math.cos(el) * math.sin(az), math.sin(el))) for el in (0.26, 0.7, 1.2) for az in [2 * math.pi * (i + el) / 8 for i in range(8)]]
    lit = []; seen = []
    for v in bm.verts:
        o = v.co + v.normal * 0.3
        # (the game lights what is far from further round: see mountain() in ice.ts)
        k = float(sstep(110, 190, math.hypot(v.co.x - mid.x, v.co.y - mid.y)))
        cone = near_cone if k <= 0 else cone_(tuple(LIGHT[i] + (FAR_LIGHT[i] - LIGHT[i]) * k for i in range(3)))
        lit.append(sum(1 for d in cone if tree.ray_cast(o, d, 900.0)[0] is None) / len(cone))
        a = 0.0; b = 0.0
        for d in sky:
            w = v.normal.dot(d)
            if w <= 0.02: continue
            b += w
            if tree.ray_cast(o, d, 110.0)[0] is None: a += w
        seen.append(a / b if b > 0 else 1.0)
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        for l in f.loops: l[uv].uv = (lit[l.vert.index], 1 - seen[l.vert.index])          # (the game reads the second upside down)
    return finish('mountain', 'mountain', bm, sharp=179)
mountain()

# where the wind takes the snow off a crest: wherever the ground stands above what is upwind and downwind of it and
# falls away in the lee. The game hangs a streamer of blown snow from each.
def crests(x0, x1, z0, z1, step, keep, apart, r0, r1, proud):
    gx, gz = np.meshgrid(np.arange(x0, x1, step), np.arange(z0, z1, step))
    gx = gx.ravel(); gz = gz.ravel()
    r = np.hypot(gx - CX, gz - CZ); ok = (r > r0) & (r < r1) & (outside(gx, gz) > 14)
    gx = gx[ok]; gz = gz[ok]; r = r[ok]
    reach = 5 + r * 0.03
    h = land(gx, gz); up = land(gx - WIND[0] * reach, gz - WIND[1] * reach); dn = land(gx + WIND[0] * reach, gz + WIND[1] * reach)
    score = (2 * h - up - dn) / reach
    # (only what can be seen from the court over its wall, and not what is behind the eye)
    ok = (score > proud) & (dn < h - reach * 0.25) & (h > 3.6 - 0.13 * r) & (gz < 30)
    order = np.argsort(-score[ok]); took = []
    for i in order:
        x, z, y = gx[ok][i], gz[ok][i], h[ok][i]
        if any(math.hypot(x - a, z - b) < apart for (a, _, b) in took): continue
        took.append((float(x), float(y) + 0.2, float(z)))
        if len(took) >= keep: break
    return took
GUSTS = crests(-150, 150, -170, 34, 3.0, 26, 13, 24, 205, 0.5) + crests(-330, 330, -330, 34, 6.0, 14, 34, 215, 292, 0.4) + crests(-390, 390, -390, 34, 6.0, 18, 40, 300, 372, 0.4)

# and where the cold lies in rags on the snow just outside the wall
RAGS = []
while len(RAGS) < 46:
    x = random.uniform(-34, 30); z = random.uniform(-30, 34); d = float(outside(x, z))
    if 1.5 < d < 22 and (x - CX) * UP[0] + (z - CZ) * UP[1] > -16: RAGS.append((x, ground(x, z), z))

# =====================================================================================================================
# ice: a frozen fall down the bank above the left wall, crystals in clusters at its foot, and blocks of the glacier
def prism(bm, x, z, y0, y1, r, sides=6, yaw=0.0, taper=1.0, lean=(0.0, 0.0), point=0.0, cut=0.0):
    """A many-sided block standing from y0 to y1; `point`: how much of its height is a point at the top; `cut`: its top tipped."""
    hgt = y1 - y0; shaft = hgt * (1 - point)
    def at(t, rr, a, tip=0.0):
        y = t * hgt
        return bm.verts.new(B(x + lean[0] * y + rr * math.cos(a), y0 + y + tip, z + lean[1] * y + rr * math.sin(a)))
    ang = [yaw + 2 * math.pi * (i + random.uniform(-0.18, 0.18)) / sides for i in range(sides)]
    rad = [r * random.uniform(0.82, 1.1) for _ in range(sides)]
    lo = [at(0.0, rad[i] * 0.86, ang[i]) for i in range(sides)]
    hi = [at(shaft / hgt, rad[i] * taper, ang[i], cut * rad[i] * math.cos(ang[i] - yaw)) for i in range(sides)]
    for i in range(sides): bm.faces.new((lo[i], lo[(i + 1) % sides], hi[(i + 1) % sides], hi[i]))
    if point > 0:
        tip = at(1.0, 0.0, 0.0)
        for i in range(sides): bm.faces.new((hi[i], hi[(i + 1) % sides], tip))
    else: bm.faces.new(hi)

ice = bmesh.new()
def cluster(x, z, tall, r, n, sink=0.4):
    y = ground(x, z) - sink
    prism(ice, x, z, y, y + tall, r, yaw=random.uniform(0, 1), taper=0.9, lean=(random.uniform(-0.08, 0.08), random.uniform(-0.08, 0.08)), point=0.24)
    for i in range(n):
        a = 2 * math.pi * (i + random.uniform(-0.3, 0.3)) / n; out = random.uniform(0.5, 1.5) * r; k = random.uniform(0.3, 0.72)
        px, pz = x + out * math.cos(a), z + out * math.sin(a); tilt = random.uniform(0.22, 0.6)
        prism(ice, px, pz, ground(px, pz) - sink, ground(px, pz) - sink + tall * k, r * random.uniform(0.38, 0.7), yaw=random.uniform(0, 1), taper=0.9,
              lean=(tilt * math.cos(a), tilt * math.sin(a)), point=random.uniform(0.2, 0.34))
cluster(-11.6, 0.6, 4.8, 0.66, 7)
cluster(-11.2, -5.6, 3.7, 0.55, 6)
cluster(-14.6, 6.0, 5.6, 0.75, 6)
cluster(-8.6, -6.3, 3.0, 0.45, 5)
cluster(-12.4, 12.5, 3.2, 0.5, 5)
cluster(-17.5, -1.5, 4.2, 0.6, 5)
cluster(-20.5, -9.0, 5.2, 0.7, 6)
# the glacier's blocks, standing out of the bank above
snowcaps = []
for i in range(40):
    x = random.uniform(-34, -15); z = random.uniform(-20, 12)
    if float(outside(x, z)) < 6.5 or len(snowcaps) >= 16: continue
    y = ground(x, z); top = y + random.uniform(2.4, 6.5); r = random.uniform(1.3, 2.5)
    prism(ice, x, z, y - 2.0, top, r, sides=random.choice((5, 6, 6, 7)), yaw=random.uniform(0, 1), taper=random.uniform(0.8, 0.94), cut=random.uniform(-0.12, 0.12))
    snowcaps.append((x, top, z, r))
bmesh.ops.recalc_face_normals(ice, faces=ice.faces)
ice.normal_update(); uv_box(ice)
finish('ice', 'ice', ice, smooth=False)

# the frozen fall: a tongue of ice lying down the bank, in pipes like an organ's and in steps one above another
def frozen_fall(foot, long, wide, cell=0.25):
    bm = bmesh.new()
    ns = round(long / cell); nt = round(2 * wide / cell)
    S, T = np.meshgrid(np.linspace(-1.0, long, ns + 1), np.linspace(-wide, wide, nt + 1))
    x = foot[0] + UP[0] * S - UP[1] * T; z = foot[1] + UP[1] * S + UP[0] * T
    bend = 1.5 * fbm(S * 0.09, 0.3, 2, seed=71)
    across = np.abs(T + bend) / (wide * (1.0 - 0.4 * sstep(0, long, S)))            # (it fans out as it comes down)
    mask = (1 - sstep(0.5, 1.0, across)) * sstep(long, long - 5, S) * sstep(0.15, 1.3, outside(x, z))
    pipes = ridged(T * 0.6, S * 0.05, 3, seed=73)
    steps = 0.5 + 0.5 * np.sin(S * 0.95 + 2.2 * fbm(T * 0.2, S * 0.1, 2, seed=75))
    thick = mask * (0.3 + 0.9 * pipes + 0.75 * steps * steps)
    y = land(x, z) + thick - 0.25                    # (its edges go under the snow)
    V = [[bm.verts.new(B(x[j][i], y[j][i], z[j][i])) for i in range(ns + 1)] for j in range(nt + 1)]
    for j in range(nt):
        for i in range(ns):
            if max(mask[j][i], mask[j + 1][i], mask[j][i + 1], mask[j + 1][i + 1]) < 0.02: continue
            bm.faces.new((V[j][i], V[j + 1][i], V[j + 1][i + 1], V[j][i + 1]))
    loose = [v for v in bm.verts if not v.link_faces]
    bmesh.ops.delete(bm, geom=loose, context='VERTS')
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if sum(f.normal.z for f in bm.faces) < 0: bmesh.ops.reverse_faces(bm, faces=bm.faces)
    bm.normal_update(); uv_box(bm)
    finish('fall', 'ice', bm, sharp=60)
frozen_fall((-13.2, -0.5), 17.0, 5.4)

# =====================================================================================================================
# snow: drifted against the foot of the wall inside, lying along its top, sitting on everything flat
snow = bmesh.new()
def lie(x, z):
    """How deep the snow lies on the floor inside the wall: banked against it, deepest where the wind leaves it (the west and north sides)."""
    n1 = fbm(x * 0.33, z * 0.33, 3, seed=81)
    def bank(d, deep, wide): return deep * (1 + 0.5 * n1) * (1 - sstep(0.0, 1.0, np.maximum(d, 0) / (wide * (1 + 0.55 * n1)))) ** 1.6
    h = np.sqrt(bank(X1 + x, 0.34, 1.9) ** 2 + bank(z - Z0, 0.3, 1.6) ** 2 + bank(X1 - x, 0.2, 1.1) ** 2 + bank(Z1 - z, 0.24, 1.3) ** 2)
    # and round the foot of the hoop's column, trailing off down the wind
    a = x * WIND[0] + (z - POLE_Z) * WIND[1] - 0.35; b = (z - POLE_Z) * WIND[0] - x * WIND[1]
    h = h + 0.17 * np.exp(-(a * a / 1.3 + b * b / 0.42)) * (0.55 + 0.9 * (0.5 + 0.5 * fbm(x * 1.6, z * 1.6, 2, seed=83)))
    return h + 0.025 * fbm(x * 1.3, z * 1.3, 2, seed=82) * sstep(0.01, 0.1, h)
def drifts(cell=0.13):
    e = 0.12; nx = round((2 * X1 + 2 * e) / cell); nz = round((Z1 - Z0 + 2 * e) / cell)
    x, z = np.meshgrid(np.linspace(-X1 - e, X1 + e, nx + 1), np.linspace(Z0 - e, Z1 + e, nz + 1))
    h = lie(x, z); uv = snow.loops.layers.uv.verify()
    V = {}
    def vert(j, i):
        if (j, i) not in V: V[(j, i)] = snow.verts.new(B(x[j][i], h[j][i] - 0.015, z[j][i]))
        return V[(j, i)]
    for j in range(nz):
        for i in range(nx):
            if max(h[j][i], h[j + 1][i], h[j][i + 1], h[j + 1][i + 1]) < 0.012: continue
            snow.faces.new((vert(j, i), vert(j + 1, i), vert(j + 1, i + 1), vert(j, i + 1)))
drifts()

def pillow(cx, cz, y0, wx, wz, deep, lip=0.035, n=8):
    """Snow sitting on something flat: a cushion of it, rounded over the edges."""
    seed = random.uniform(0, 50); rows = []
    for j in range(n + 1):
        row = []
        for i in range(n + 1):
            u = i / n * 2 - 1; v = j / n * 2 - 1
            k = (1 - abs(u) ** 2.6) * (1 - abs(v) ** 2.6)
            y = y0 - 0.04 + (deep + 0.04) * k * (1 + 0.3 * noise.noise(Vector((u * 1.3 + seed, v * 1.3, seed))))
            row.append(snow.verts.new(B(cx + u * (wx / 2 + lip), y, cz + v * (wz / 2 + lip))))
        rows.append(row)
    for j in range(n):
        for i in range(n): snow.faces.new((rows[j][i], rows[j + 1][i], rows[j + 1][i + 1], rows[j][i + 1]))
def cap(a, b, along_x, at, deep=0.17):
    """Snow along the wall's top from a to b: deeper and shallower by chance, rounded over both edges, thin at its ends."""
    L = b - a; n = max(6, round(L / 0.16)); m = 8; half = WT / 2 + 0.05; seed = random.uniform(0, 90); rows = []
    for i in range(n + 1):
        t = a + L * i / n; row = []
        end = smooth(clamp(min(t - a, b - t) / 0.45))
        deep_ = deep * (0.8 + 0.55 * noise.noise(Vector((t * 0.6 + seed, seed, 0.0)))) * (0.2 + 0.8 * end)
        for j in range(m + 1):
            v = j / m * 2 - 1; y = WALL_H - 0.05 + (deep_ + 0.05) * (1 - abs(v) ** 2.4); w = at + v * half
            row.append(snow.verts.new(B(t, y, w) if along_x else B(w, y, t)))
        rows.append(row)
    for i in range(n):
        for j in range(m): snow.faces.new((rows[i][j], rows[i + 1][j], rows[i + 1][j + 1], rows[i][j + 1]))
for z in (Z0 - WT / 2, Z1 + WT / 2):
    for (a, b) in ((-X1 + 0.1, -4.2), (-3.0, 3.0), (4.2, X1 - 0.1)): cap(a, b, True, z)
for sx in (-1, 1):
    for (a, b) in ((Z0 + 0.3, 0.6), (1.8, 7.8), (9.0, Z1 - 0.3)): cap(a, b, False, sx * (X1 + WT / 2))
for (x, z) in CORNERS: pillow(x, z, PILLAR_H, 0.98, 0.98, 0.2)
for (x, z) in FIRES: pillow(x, z, PLINTH_H, 1.06, 1.06, 0.06, lip=0.02)

def mound(a, b, r0, r1, squash, step=0.45):
    """A long heap along the line a..b (which lies at its base): a round bar, thick and thin by chance, pressed flat."""
    L = math.dist(a, b); n = max(4, round(L / step)); seed = random.uniform(0, 90)
    pts = []; rad = []
    for i in range(n + 1):
        t = i / n
        pts.append(tuple(a[k] + (b[k] - a[k]) * t for k in range(3)))
        k = 0.5 + 0.5 * noise.noise(Vector((t * L * 0.55 + seed, seed, 0.0)))
        rad.append(max(0.03, (r0 + (r1 - r0) * k) * (0.2 + 0.8 * min(1.0, math.sin(math.pi * t) * 4))))
    first = len(snow.verts)
    sweep(snow, pts, rad, segs=10)
    for v in list(snow.verts)[first:]: v.co.z = a[1] + (v.co.z - a[1]) * squash
def heap(c, r, squash, rough=0.12):
    made = bmesh.ops.create_icosphere(snow, subdivisions=3, radius=r)['verts']
    for v in made:
        k = 1 + rough * noise.noise(v.co * (1.6 / r) + Vector(c))
        v.co.x *= k; v.co.y *= k; v.co.z *= squash * k
    bmesh.ops.translate(snow, vec=B(*c), verts=made)
# on the bench, the board, the beam, the stone over it
pillow(BX - 0.15, BZ, 0.55, BW - 0.4, 0.6, 0.1); heap((BX + 1.05, 0.56, BZ + 0.05), 0.3, 0.4)
mound((-BOARD_W / 2 - 0.02, BOARD_Y0 + BOARD_H + 0.03, BOARD_Z - BOARD_D / 2), (BOARD_W / 2 + 0.02, BOARD_Y0 + BOARD_H + 0.03, BOARD_Z - BOARD_D / 2), 0.055, 0.085, 0.75, step=0.2)
mound((0, NECK_Y + 0.15, POLE_Z + 0.4), (0, NECK_Y + 0.15, BOARD_Z - BOARD_D - 0.1), 0.1, 0.15, 0.5, step=0.2)
pillow(0, POLE_Z, NECK_Y + 0.46, 0.66, 0.66, 0.12)
# and on the glacier's blocks
for (x, y, z, r) in snowcaps: heap((x, y - 0.05, z), r * 1.02, 0.3, rough=0.2)
bmesh.ops.recalc_face_normals(snow, faces=snow.faces)
snow.normal_update(); uv_box(snow)
finish('snow', 'snow', snow, sharp=70)

# =====================================================================================================================
# what is solid here, beyond the hoop
solid_box(-XO, 0, ZB, XO, WALL_H + 0.1, Z0, 'wall'); solid_box(-XO, 0, Z1, XO, WALL_H + 0.1, ZF, 'wall')
solid_box(-XO, 0, ZB, -X1, WALL_H + 0.1, ZF, 'wall'); solid_box(X1, 0, ZB, XO, WALL_H + 0.1, ZF, 'wall')
# (past the wall there is nothing for a long way down: for the ball the air there is as good as a fence)
solid_box(-XO - 1, 0, ZB - 1, XO + 1, 60, ZB, 'fence'); solid_box(-XO - 1, 0, ZF, XO + 1, 60, ZF + 1, 'fence')
solid_box(-XO - 1, 0, ZB - 1, -XO, 60, ZF + 1, 'fence'); solid_box(XO, 0, ZB - 1, XO + 1, 60, ZF + 1, 'fence')
for (x, z) in CORNERS: solid_box(x - 0.5, 0, z - 0.5, x + 0.5, PILLAR_H + 0.2, z + 0.5, 'wall')
for (x, z) in FIRES:
    solid_box(x - 0.48, 0, z - 0.48, x + 0.48, PLINTH_H, z + 0.48, 'wall')
    solid_bar((x, PLINTH_H + 0.1, z), (x, PLINTH_H + 0.36, z), 0.42, 'steel')
solid_box(BX - BW / 2, 0, BZ - 0.33, BX + BW / 2, 0.56, BZ + 0.33, 'wood')
walk_block(BX - BW / 2 - 0.25, BZ - 0.6, BX + BW / 2 + 0.25, BZ + 0.6)

marks = {'fire%d' % i: (x, PLINTH_H + 0.52, z) for i, (x, z) in enumerate(FIRES)}
marks.update({'gust%02d' % i: p for i, p in enumerate(GUSTS)})
marks.update({'rag%02d' % i: p for i, p in enumerate(RAGS)})
print('[ice] %d crests, %d rags' % (len(GUSTS), len(RAGS)))
write(OUT, walk=(X1 - 0.38, Z0 + 0.36, Z1 - 0.38), marks=marks)
