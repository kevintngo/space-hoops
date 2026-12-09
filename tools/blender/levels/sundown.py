# Sundown: the home court. A neighbourhood half court at the end of a warm day: blacktop, a painted block wall behind
# the hoop, chain-link all round, a bench, bleachers and a street lamp. It stands on its own slab with nothing round it.
#
#   Blender -b --factory-startup --python tools/blender/levels/sundown.py -- public/assets/levels/sundown
import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from kit import *

OUT = sys.argv[sys.argv.index('--') + 1]
random.seed(7)

WALK = 2.5                       # the pavement round the blacktop
WALL_Z = -3.1
WALL_H = 2.3
FENCE_H = 3.9
X1 = HALF_W + WALK               # the fence line, either side
Z0 = WALL_Z - 0.55               # the fence line behind the wall
Z1 = APRON_Z + 1.3               # and the one behind the camera

# =====================================================================================================================
# the ground: the blacktop, the pavement round it, and the slab it all stands on
plane('court', 'court', -HALF_W - 0.25, HALF_W + 0.25, BASE_Z - 0.45, APRON_Z, 0.0, cut=2.0)
walk = []
t = 0.14
walk.append(((-(HALF_W + 0.25 + X1) / 2, -t / 2 + 0.03, (Z0 + Z1) / 2), (X1 - HALF_W - 0.25, t, Z1 - Z0)))
walk.append((((HALF_W + 0.25 + X1) / 2, -t / 2 + 0.03, (Z0 + Z1) / 2), (X1 - HALF_W - 0.25, t, Z1 - Z0)))
walk.append(((0, -t / 2 + 0.03, (Z0 + BASE_Z - 0.45) / 2), (2 * HALF_W + 0.5, t, BASE_Z - 0.45 - Z0)))
walk.append(((0, -t / 2 + 0.03, (APRON_Z + Z1) / 2), (2 * HALF_W + 0.5, t, Z1 - APRON_Z)))
boxes('walk', 'sidewalk', walk, bevel=0.02)
EDGE, DEEP = 0.7, 1.7
box('slab', 'concrete', (0, -0.02 - DEEP / 2, (Z0 + Z1) / 2), (2 * (X1 + EDGE), DEEP, Z1 - Z0 + 2 * EDGE), bevel=0.09, segs=3)

# =====================================================================================================================
# the wall behind the hoop, with its coping
box('wall', 'wall', (0, WALL_H / 2, WALL_Z - 0.18), (2 * X1 - 0.5, WALL_H, 0.36), bevel=0.015)
box('coping', 'concrete', (0, WALL_H + 0.06, WALL_Z - 0.18), (2 * X1 - 0.4, 0.12, 0.48), bevel=0.02)

# =====================================================================================================================
# the fence: posts, rails, and the mesh between them
posts = []; rails = []; mesh_bm = bmesh.new(); mesh_uv = mesh_bm.loops.layers.uv.verify()
def run(ax, az, bx, bz, y0=0.0):
    """A stretch of fence from (ax, az) to (bx, bz): a post every three metres or so, a rail at the head and the foot, mesh between."""
    L = math.hypot(bx - ax, bz - az); n = max(1, round(L / 3.1))
    for i in range(n + 1):
        x = ax + (bx - ax) * i / n; z = az + (bz - az) * i / n
        posts.append(([(x, 0, z), (x, FENCE_H + 0.02, z), (x, FENCE_H + 0.09, z), (x, FENCE_H + 0.13, z)], [0.055, 0.055, 0.05, 0.0]))
        posts.append(([(x, 0, z), (x, 0.05, z), (x, 0.06, z)], [0.085, 0.085, 0.055]))
    for y in (y0 + 0.12, FENCE_H - 0.1): rails.append(([(ax, y, az), (bx, y, bz)], 0.03))
    if y0 < 0.5: rails.append(([(ax, FENCE_H * 0.52, az), (bx, FENCE_H * 0.52, bz)], 0.024))
    q = [B(ax, y0 + 0.12, az), B(bx, y0 + 0.12, bz), B(bx, FENCE_H - 0.1, bz), B(ax, FENCE_H - 0.1, az)]
    f = mesh_bm.faces.new([mesh_bm.verts.new(p) for p in q])
    for l, (u, v) in zip(f.loops, ((0, y0 + 0.12), (L, y0 + 0.12), (L, FENCE_H - 0.1), (0, FENCE_H - 0.1))): l[mesh_uv].uv = (u, v)
run(-X1, Z0, X1, Z0, y0=WALL_H - 0.15)
run(X1, Z0, X1, Z1)
run(X1, Z1, -X1, Z1)
run(-X1, Z1, -X1, Z0)
bars('fence_posts', 'steel', posts, segs=12)
bars('fence_rails', 'steel', rails, segs=8)
mesh_bm.normal_update(); finish('fence_mesh', 'chainlink', mesh_bm, smooth=False)

# =====================================================================================================================
hoop(square=False, bolts=False, pad=True)

# =====================================================================================================================
# a bench against the wall
def bench(cx, cz, w=2.5):
    planks = []; legs = []
    for k in range(3): planks.append(((cx, 0.47, cz - 0.16 + k * 0.16), (w, 0.045, 0.14)))
    tilt = Matrix.Rotation(math.radians(-12), 4, 'X')
    for k in range(2): planks.append(((cx, 0.7 + k * 0.17, cz - 0.3 - k * 0.035), (w, 0.14, 0.04), tilt))
    for sx in (-1, 1):
        x = cx + sx * (w / 2 - 0.3)
        legs.append(((x, 0.22, cz + 0.16), (0.05, 0.44, 0.05))); legs.append(((x, 0.46, cz - 0.3), (0.05, 0.92, 0.05), Matrix.Rotation(math.radians(-8), 4, 'X')))
        legs.append(((x, 0.43, cz - 0.05), (0.05, 0.04, 0.5)))
    return planks, legs
pl, lg = bench(-5.4, WALL_Z + 0.75)
# (its planks run across the court, the bleachers' along it: two objects, so the wood's grain can follow each)
boxes('bench_planks', 'planks', pl, bevel=0.01)
pl = []
# the bleachers along one side: three tiers on a steel frame
bl_x = HALF_W + 0.75; bl_z0, bl_z1 = 0.4, 5.4; bzc = (bl_z0 + bl_z1) / 2; bw = bl_z1 - bl_z0
for k in range(3):
    x = bl_x + k * 0.55; y = 0.42 + k * 0.34
    for q in range(2): pl.append(((x + q * 0.15 - 0.075, y, bzc), (0.14, 0.045, bw)))
    pl.append(((x - 0.3, y - 0.3, bzc), (0.2, 0.04, bw)))
    for z in (bl_z0 + 0.25, bzc, bl_z1 - 0.25):
        lg.append(((x, y / 2 - 0.02, z), (0.05, y - 0.04, 0.05)))
for z in (bl_z0 + 0.25, bzc, bl_z1 - 0.25):
    L = math.hypot(1.25, 0.68); a = math.atan2(0.68, 1.1)
    lg.append(((bl_x + 0.5, 0.55, z), (L + 0.2, 0.05, 0.05), Matrix.Rotation(a, 4, 'Y')))
    lg.append(((bl_x + 0.45, 0.04, z), (1.5, 0.05, 0.05)))
boxes('seats', 'planks', pl, bevel=0.01, turn=True)
boxes('seat_frames', 'steel_dark', lg, bevel=0.006)

# =====================================================================================================================
# the street lamp in the corner: a post, an arm bent over the court, a shade and the lamp in it
LX, LZ = -X1 + 0.75, WALL_Z + 0.95
LAMP_Y = 4.7
lamp_path = [(LX, 0.0, LZ), (LX, 0.5, LZ), (LX, 0.55, LZ), (LX, LAMP_Y - 0.7, LZ)]
lamp_r = [0.11, 0.1, 0.07, 0.06]
for a in range(15, 181, 15):
    lamp_path.append((LX + 0.7 - 0.7 * math.cos(math.radians(a)), LAMP_Y - 0.7 + 0.7 * math.sin(math.radians(a)), LZ + (0.7 - 0.7 * math.cos(math.radians(a))) * 0.55)); lamp_r.append(0.045)
bar('lamp_post', 'steel', lamp_path, lamp_r, segs=16)
boxes('lamp_base', 'steel', [((LX, 0.03, LZ), (0.42, 0.06, 0.42))], bevel=0.012)
HX, HZ = lamp_path[-1][0], lamp_path[-1][2]; HY = lamp_path[-1][1]
shade = [(0.03, HY + 0.02), (0.07, HY), (0.12, HY - 0.06), (0.3, HY - 0.2), (0.33, HY - 0.24), (0.31, HY - 0.25)]
p, r = lathe_path(shade, HX, HZ)
bm = bmesh.new(); sweep(bm, p, r, 28, caps=(True, False)); bm.normal_update()
ob = finish('lamp_shade', 'steel_dark', bm, sharp=60)
s = ob.modifiers.new('solid', 'SOLIDIFY'); s.thickness = 0.012
bulb = [(0.0, HY - 0.08), (0.07, HY - 0.1), (0.1, HY - 0.17), (0.07, HY - 0.24), (0.0, HY - 0.26)]
p, r = lathe_path(bulb, HX, HZ)
bar('lamp_bulb', 'bulb', p, r, segs=16, sharp=180)

# =====================================================================================================================
# what is solid here, beyond the hoop
solid_box(-X1, 0, WALL_Z - 0.36, X1, WALL_H + 0.12, WALL_Z, 'wall')
# the fence all round (which, for the ball, goes on up for ever: it cannot be lost over the top)
solid_box(-X1, WALL_H, Z0 - 1, X1, 60, Z0, 'fence')
solid_box(-X1 - 1, 0, Z0 - 1, -X1, 60, Z1 + 1, 'fence')
solid_box(X1, 0, Z0 - 1, X1 + 1, 60, Z1 + 1, 'fence')
solid_box(-X1, 0, Z1, X1, 60, Z1 + 1, 'fence')
# the bench: its seat and its back
bx, bz, bw = -5.4, WALL_Z + 0.75, 2.5
solid_box(bx - bw / 2, 0.42, bz - 0.25, bx + bw / 2, 0.5, bz + 0.25, 'wood')
solid_box(bx - bw / 2, 0.5, bz - 0.4, bx + bw / 2, 0.98, bz - 0.26, 'wood')
walk_block(bx - bw / 2 - 0.25, bz - 0.7, bx + bw / 2 + 0.25, bz + 0.55)
# the bleachers: three steps up
lx = bl_x - 0.4
for k in range(3): solid_box(lx + 0.2 + k * 0.55, 0, bl_z0, lx + 0.85 + k * 0.55, 0.445 + k * 0.34, bl_z1, 'wood')
walk_block(lx - 0.05, bl_z0 - 0.25, X1, bl_z1 + 0.25)
# the lamp's post
solid_bar((LX, 0, LZ), (LX, 4.0, LZ), 0.075, 'steel')
walk_round(LX, LZ, 0.4)

write(OUT, walk=(X1 - 0.38, WALL_Z + 0.36, Z1 - 0.38), marks={'lamp': (HX, HY - 0.2, HZ)})
