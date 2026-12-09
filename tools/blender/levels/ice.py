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
# stonework: every block is its own: a little out of true, its arrises eased and here and there chipped, set a little
# unevenly, one of three greys. Each corner of a block says two things in a second set of texture coordinates, for the
# game to shade it by: the block's own tone with how high the thing it belongs to stands (in one number: the tone, a
# whole number 0..15, and the height over 8 m after the point), and whether the corner lies on a face (1) or an arris.
STONE = {'stone_a': [], 'stone_b': [], 'stone_c': []}
def stone(c, s, rot=None, kind=None, top=WALL_H, chip=0.2):
    STONE[kind or random.choice(list(STONE))].append((c, s, rot, top, chip))

def hew(dst, c, s, rot=None, top=WALL_H, chip=0.2):
    """One block, cut and poured into the mesh `dst`."""
    t = bmesh.new()
    bmesh.ops.create_cube(t, size=1.0)
    for v in t.verts: v.co = Vector([v.co[i] * s[i] + random.uniform(-0.005, 0.005) for i in range(3)])
    bmesh.ops.bevel(t, geom=list(t.edges), offset=min(random.uniform(0.012, 0.026), min(s) * 0.2), offset_type='OFFSET', segments=1, profile=0.5, affect='EDGES')
    if random.random() < chip:                 # a corner knocked off
        sg = [random.choice((-1, 1)) for i in range(3)]
        n = Vector([sg[i] * random.uniform(0.5, 1.5) for i in range(3)]).normalized()
        co = Vector([sg[i] * s[i] / 2 for i in range(3)]) - n * random.uniform(0.035, 0.09)
        cut = bmesh.ops.bisect_plane(t, geom=list(t.verts) + list(t.edges) + list(t.faces), dist=1e-5, plane_co=co, plane_no=n, clear_outer=True)
        rim = [e for e in cut['geom_cut'] if isinstance(e, bmesh.types.BMEdge)]
        if len(rim) >= 3: bmesh.ops.edgeloop_fill(t, edges=rim)
    bmesh.ops.recalc_face_normals(t, faces=t.faces); t.normal_update()
    uv = dst.loops.layers.uv['UVMap']; knows = dst.loops.layers.uv['knows']
    ou, ov = random.uniform(0, 7), random.uniform(0, 7)
    code = math.floor(random.random() * 15.99) + min(top / 8.0, 0.999)
    M = rot.to_3x3() if rot is not None else None
    made = {}
    for v in t.verts:
        q = (M @ v.co) if M else v.co
        made[v] = dst.verts.new(B(c[0] + q.x, c[1] + q.y, c[2] + q.z))
    for f in t.faces:
        n = f.normal; a = max(range(3), key=lambda i: abs(n[i]))
        face = abs(n[a]) > 0.96 and f.calc_area() > 0.3 * s[(a + 1) % 3] * s[(a + 2) % 3]        # one of its six faces: not an arris, not a chip
        nf = dst.faces.new([made[v] for v in f.verts])
        for ls, ld in zip(f.loops, nf.loops):
            q = ls.vert.co
            ld[uv].uv = ((q.z if a == 0 else q.x) + ou, (q.z if a == 1 else q.y) + ov)
            ld[knows].uv = (code, 1.0 if face else 0.0)
    t.free()
def masonry(name, material, blocks):
    bm = bmesh.new(); bm.loops.layers.uv.new('UVMap'); bm.loops.layers.uv.new('knows')
    for b in blocks: hew(bm, *b)
    return finish(name, material, bm, sharp=50, weighted=True)

COURSES = (0.34, 0.31, 0.25)                # a wall's courses, from the ground; a coping lies on them
COPING = WALL_H - sum(COURSES)
def wall_run(a, b, along_x, at):
    """A wall from a to b: three courses of blocks of all lengths, their joints staggered, and a course of long coping stones that overhang. `at`: where the wall's middle runs."""
    y = 0.0
    for k, h in enumerate(COURSES):
        t = a - (0.0 if k % 2 == 0 else random.uniform(0.2, 0.45))
        while t < b - 0.05:
            L = random.uniform(0.3, 0.45) if random.random() < 0.15 else random.uniform(0.5, 1.05)
            if b - (t + L) < 0.35: L = b - t
            t0 = max(t, a); c = (t0 + t + L) / 2; L2 = t + L - t0
            d = WT + random.uniform(-0.02, 0.03); o = at + random.uniform(-0.008, 0.008)
            stone((c, y + h / 2, o) if along_x else (o, y + h / 2, c), (L2 - 0.012, h - 0.012, d) if along_x else (d, h - 0.012, L2 - 0.012))
            t += L
        y += h
    t = a
    while t < b - 0.05:
        L = random.uniform(0.9, 1.5)
        if b - (t + L) < 0.6: L = b - t
        c = t + L / 2; d = WT + 0.09 + random.uniform(-0.012, 0.012)
        stone((c, y + COPING / 2, at) if along_x else (at, y + COPING / 2, c), (L - 0.012, COPING - 0.004, d) if along_x else (d, COPING - 0.004, L - 0.012), kind='stone_a', chip=0.3)
        t += L
wall_run(-XO, XO, True, Z0 - WT / 2)
wall_run(-XO, XO, True, Z1 + WT / 2)
wall_run(ZB, ZF, False, -(X1 + WT / 2))
wall_run(ZB, ZF, False, X1 + WT / 2)
# what shows between the blocks: the wall's heart, packed with frost
boxes('wall_core', 'joint', [((0, (WALL_H - 0.1) / 2, Z0 - WT / 2), (2 * XO - 0.1, WALL_H - 0.1, WT - 0.07)), ((0, (WALL_H - 0.1) / 2, Z1 + WT / 2), (2 * XO - 0.1, WALL_H - 0.1, WT - 0.07)),
                             ((-(X1 + WT / 2), (WALL_H - 0.1) / 2, (ZB + ZF) / 2), (WT - 0.07, WALL_H - 0.1, ZF - ZB - 0.1)), ((X1 + WT / 2, (WALL_H - 0.1) / 2, (ZB + ZF) / 2), (WT - 0.07, WALL_H - 0.1, ZF - ZB - 0.1))], bevel=0.004)

def course(x, z, y, h, w, turned, top):
    """One course of a pillar: two stones side by side, their joint off the middle and turned from the course below."""
    k = random.uniform(0.4, 0.6); a = w * k; b = w - a
    for (off, wide) in ((-w / 2 + a / 2, a), (w / 2 - b / 2, b)):
        stone((x + (0 if turned else off), y + h / 2, z + (off if turned else 0)), (w if turned else wide - 0.01, h - 0.012, wide - 0.01 if turned else w), top=top)
def pillar(x, z, tall):
    stone((x, 0.2, z), (1.26, 0.4, 1.26), top=tall); y = 0.4
    n = round((tall - 0.4 - 0.55) / 0.45); hh = (tall - 0.4 - 0.55) / n
    for i in range(n):
        course(x + random.uniform(-0.012, 0.012), z + random.uniform(-0.012, 0.012), y, hh, 0.92 + random.uniform(-0.025, 0.025), i % 2 == 1, tall); y += hh
    stone((x, y + 0.14, z), (1.18, 0.28, 1.18), top=tall, kind='stone_a'); y += 0.28
    stone((x, y + 0.135, z), (0.98, 0.27, 0.98), top=tall, kind='stone_a')
CORNERS = [(sx * (X1 + WT / 2), z) for sx in (-1, 1) for z in (Z0 - WT / 2, Z1 + WT / 2)]
for (x, z) in CORNERS: pillar(x, z, PILLAR_H)

# the fire bowls: each on a plinth standing in the wall
FIRES = [(-3.6, Z0 - WT / 2), (3.6, Z0 - WT / 2), (-(X1 + WT / 2), 1.2), (X1 + WT / 2, 1.2), (-(X1 + WT / 2), 8.4), (X1 + WT / 2, 8.4), (-3.6, Z1 + WT / 2), (3.6, Z1 + WT / 2)]
bowls = []; coals = []
for (x, z) in FIRES:
    stone((x, 0.11, z), (1.08, 0.22, 1.08), top=PLINTH_H)
    for i in range(3): course(x, z, 0.22 + i * 1.04 / 3, 1.04 / 3, 0.86 + random.uniform(-0.015, 0.015), i % 2 == 1, PLINTH_H)
    stone((x, 1.26 + 0.08, z), (1.06, 0.16, 1.06), top=PLINTH_H, kind='stone_a')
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
    masonry('hoop_column', 'stone_b', [(c, s, None, NECK_Y + 0.46, 0.25) for (c, s) in blocks])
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
stone((BX - 0.95, 0.21, BZ), (0.42, 0.42, 0.62), top=0.45); stone((BX + 0.95, 0.21, BZ), (0.42, 0.42, 0.62), top=0.45)
boxes('bench', 'wood', [((BX, 0.485, BZ - 0.16), (BW, 0.13, 0.3)), ((BX, 0.485, BZ + 0.16), (BW, 0.13, 0.3))], bevel=0.015)
for name, list_ in STONE.items(): masonry(name, name, list_)
# icicles under the copings, in rows where the melt comes off (on the faces the court sees)
ic = []
def drip(x, z):
    L = random.uniform(0.05, 0.24) * (0.5 + 0.5 * random.random()); r = random.uniform(0.011, 0.02); y = WALL_H - COPING
    ic.append(([(x, y + 0.012, z), (x, y - L * 0.45, z), (x, y - L, z)], [r, r * 0.55, 0.0]))
for (a, b, along_x, at) in ((-X1, X1, True, Z0 + 0.03), (-X1, X1, True, Z1 - 0.03), (Z0, Z1, False, -X1 + 0.03), (Z0, Z1, False, X1 - 0.03)):
    t = a + 0.4
    while t < b - 0.4:
        if wave(t, at, 0.55, 3.0) > 0.05:
            for k in range(random.randint(1, 4)):
                u = t + random.uniform(-0.12, 0.12)
                drip(u, at) if along_x else drip(at, u)
        t += random.uniform(0.18, 0.5)
bars('wall_icicles', 'ice', ic, segs=5, sharp=30)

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
# ice: a frozen fall down the bank above the left wall, crystals in clusters at its foot and up the bank beside it
# (its crystals are not made here: each kind is a model made from a picture and finished by tools/props.mjs, and this
# only sets copies of them about, each stood on the ground where it is put, leaning with the slope, turned and sized)
from mathutils import Quaternion
PROPS = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'props')
PIECES = {}
def piece(kind):
    if kind not in PIECES:
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=os.path.join(PROPS, kind + '.glb'))
        new = [o for o in bpy.data.objects if o not in before]
        me = next(o for o in new if o.type == 'MESH').data
        for o in new: bpy.data.objects.remove(o)
        me.materials.clear(); me.materials.append(mat(kind.replace('-', '_')))
        PIECES[kind] = me
    return PIECES[kind]
STOOD = []
def stand(kind, x, z, turn=0.0, size=1.0, sink=0.3, lean=0.6):
    e = 0.6
    slope = Vector(((ground(x - e, z) - ground(x + e, z)) / (2 * e), 1.0, (ground(x, z - e) - ground(x, z + e)) / (2 * e))).normalized()
    up = Vector((0, 1, 0)).lerp(slope, lean).normalized()
    ob = bpy.data.objects.new('%s.%d' % (kind, len(STOOD)), piece(kind)); COL.objects.link(ob)
    ob.location = B(x, ground(x, z) - sink * size, z); ob.scale = (size, size, size)
    ob.rotation_mode = 'QUATERNION'
    ob.rotation_quaternion = Vector((0, 0, 1)).rotation_difference(B(*up)) @ Quaternion((0, 0, 1), turn)
    STOOD.append((kind, x, z, size))
# along the bank above the left wall, where the fires on that wall shine through them
stand('ice-spikes', -11.9, 0.5, turn=0.4, size=1.0)
stand('ice-shards', -10.7, -2.7, turn=2.2, size=1.0)
stand('ice-shards', -10.9, 5.2, turn=5.1, size=1.1)
stand('ice-spikes', -13.0, 11.8, turn=3.3, size=0.85)
stand('ice-shards', -11.3, 14.6, turn=0.9, size=0.9)
# at the corner behind the hoop and along the back wall
stand('ice-fang', -13.4, -5.6, turn=2.5, size=1.0)
stand('ice-spikes', -7.3, -7.2, turn=1.7, size=0.8)
stand('ice-shards', -4.3, -5.9, turn=3.9, size=0.85)
# and large ones up the bank, by the frozen fall
stand('ice-fang', -17.0, 7.5, turn=5.6, size=1.3)
stand('ice-spikes', -20.5, -11.5, turn=4.4, size=1.5)
stand('ice-fang', -23.0, -4.5, turn=0.8, size=1.7)
stand('ice-shards', -18.5, 1.5, turn=1.2, size=1.8)
stand('ice-fang', -27.5, 6.0, turn=3.6, size=1.9)
print('[ice] %d pieces of ice stood: %s' % (len(STOOD), ', '.join('%s %.1f' % (k[4:], ground(x, z)) for (k, x, z, s_) in STOOD)))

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
DRIFT = 1.2                      # how far in from the wall the drifts may come: players are kept that far off it
def lie(x, z):
    """
    How deep the snow lies on the floor inside the wall. It is banked against the wall, deepest where the wind leaves
    it (the west and north sides): a body of it that holds its height out from the wall and then rolls over a rounded
    shoulder to the paving, never thinning to a sheet; its top sculpted into ridges and hollows that run with the
    wind, its edge coming and going in tongues; scoured away at the feet of the plinths. Nowhere does it come as far
    out as a player may stand (DRIFT).
    """
    n1 = fbm(x * 0.33, z * 0.33, 3, seed=81); n2 = fbm(x * 0.9 + 3.0, z * 0.9, 3, seed=84)
    def bank(d, deep, wide):
        w = np.minimum(wide * (0.72 + 0.5 * (n1 + 0.5) + 0.22 * n2), DRIFT - 0.06)
        t = np.clip(np.maximum(d, 0) / w, 0, 1)
        return deep * (0.62 + 0.75 * (n1 + 0.5)) * (1 - t ** 2.3) ** 0.72
    h = np.sqrt(bank(X1 + x, 0.42, 0.95) ** 2 + bank(z - Z0, 0.38, 0.95) ** 2 + bank(X1 - x, 0.3, 0.8) ** 2 + bank(Z1 - z, 0.32, 0.85) ** 2)
    body = sstep(0.05, 0.2, h)
    # ridges the wind has cut along its top, and the hollows between them
    a = x * WIND[0] + z * WIND[1]; b = z * WIND[0] - x * WIND[1]
    h = h + body * (0.07 * (ridged(a * 0.22, b * 0.9, 3, seed=86) - 0.55) + 0.03 * fbm(x * 1.7, z * 1.7, 2, seed=82))
    for (px, pz) in FIRES + CORNERS: h = h * (1 - 0.6 * np.exp(-((x - px) ** 2 + (z - pz) ** 2) / 0.55))
    # and round the foot of the hoop's column, trailing off down the wind
    a = x * WIND[0] + (z - POLE_Z) * WIND[1] - 0.35; b = (z - POLE_Z) * WIND[0] - x * WIND[1]
    h = h + 0.2 * np.exp(-(a * a / 1.1 + b * b / 0.4)) * (0.55 + 0.9 * (0.5 + 0.5 * fbm(x * 1.6, z * 1.6, 2, seed=83)))
    return np.maximum(h, 0)
def drifts(cell=0.1):
    e = 0.12; nx = round((2 * X1 + 2 * e) / cell); nz = round((Z1 - Z0 + 2 * e) / cell)
    x, z = np.meshgrid(np.linspace(-X1 - e, X1 + e, nx + 1), np.linspace(Z0 - e, Z1 + e, nz + 1))
    h = lie(x, z)
    V = {}
    def vert(j, i):
        if (j, i) not in V: V[(j, i)] = snow.verts.new(B(x[j][i], h[j][i] - 0.02, z[j][i]))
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
def cap(a, b, along_x, at, deep=0.2):
    """Snow along the wall's top from a to b: deeper and shallower by chance, rounded over both edges, thin at its ends."""
    L = b - a; n = max(6, round(L / 0.16)); m = 8; half = WT / 2 + 0.075; seed = random.uniform(0, 90); rows = []
    for i in range(n + 1):
        t = a + L * i / n; row = []
        end = smooth(clamp(min(t - a, b - t) / 0.45))
        deep_ = deep * (0.8 + 0.55 * noise.noise(Vector((t * 0.6 + seed, seed, 0.0)))) * (0.2 + 0.8 * end)
        for j in range(m + 1):
            v = j / m * 2 - 1; y = WALL_H - 0.06 + (deep_ + 0.06) * (1 - abs(v) ** 3.0) ** 0.8; w = at + v * half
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
def heap(c, r, squash, rough=0.12, fine=3):
    made = bmesh.ops.create_icosphere(snow, subdivisions=fine, radius=r)['verts']
    for v in made:
        k = 1 + rough * noise.noise(v.co * (1.6 / r) + Vector(c))
        v.co.x *= k; v.co.y *= k; v.co.z *= squash * k
    bmesh.ops.translate(snow, vec=B(*c), verts=made)
# on the bench, the board, the beam, the stone over it
pillow(BX - 0.15, BZ, 0.55, BW - 0.4, 0.6, 0.1); heap((BX + 1.05, 0.56, BZ + 0.05), 0.3, 0.4)
mound((-BOARD_W / 2 - 0.02, BOARD_Y0 + BOARD_H + 0.03, BOARD_Z - BOARD_D / 2), (BOARD_W / 2 + 0.02, BOARD_Y0 + BOARD_H + 0.03, BOARD_Z - BOARD_D / 2), 0.055, 0.085, 0.75, step=0.2)
mound((0, NECK_Y + 0.15, POLE_Z + 0.4), (0, NECK_Y + 0.15, BOARD_Z - BOARD_D - 0.1), 0.1, 0.15, 0.5, step=0.2)
pillow(0, POLE_Z, NECK_Y + 0.46, 0.66, 0.66, 0.12)
# lumps that have rolled off the drifts and fallen from the wall's top
for i in range(46):
    side = random.choice('wwwnnnes'); t = random.uniform(-1, 1)
    d = random.uniform(0.25, DRIFT + 0.25)
    x, z = {'w': (-X1 + d, Z0 + (Z1 - Z0) * (t * 0.5 + 0.5)), 'e': (X1 - d, Z0 + (Z1 - Z0) * (t * 0.5 + 0.5)), 'n': (X1 * t, Z0 + d), 's': (X1 * t, Z1 - d)}[side]
    if abs(x) < 1.2 and z < 0: continue
    r = random.uniform(0.045, 0.13); y = float(lie(np.array([x]), np.array([z]))[0])
    heap((x, y + r * 0.25, z), r, random.uniform(0.55, 0.8), rough=0.25, fine=1)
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
marks.update({'wall0': (X1, 0.0, Z0), 'wall1': (X1, 0.0, Z1)})          # the wall's inner faces
write(OUT, walk=(X1 - DRIFT, Z0 + DRIFT, Z1 - DRIFT + 0.1), marks=marks)
