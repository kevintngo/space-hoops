# Bay 07: the third rung. An indoor court in the cargo bay of a deep-space freight station, built like a nave: great
# rib frames march down the hall to an end wall that is one enormous chamfered window on deep space, and the hoop
# stands before it like an altar piece. Steel and brass, cream paint, a crane over the back of the bay, pipes and ducts,
# a catwalk along each side wall, banners from the roof. Outside: stars, a station's arm, a few asteroids. No planet.
#
# The only way light gets in is the window, so the shell (walls, chamfers, ceiling, door) is all slab with thickness,
# every joint overlapped.
#
#   Blender -b --factory-startup --python tools/blender/levels/station.py -- public/assets/levels/station
import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
from kit import *
from mathutils import Quaternion
from mathutils.geometry import tessellate_polygon

OUT = sys.argv[sys.argv.index('--') + 1]
random.seed(7)
S2 = math.sqrt(2)

# ---- the hall (see the contract: these are fixed) ----
X1 = 9.0                         # the pen: inner faces of the side rails
Z0 = -3.0                        # inner face of the rail behind the hoop
Z1 = 15.8                        # inner face of the front wall (the cargo door)
WX = 12.0                        # inner faces of the side walls
ZB = -8.0                        # inner face of the window wall
EAVE = 6.4                       # the side walls are upright to here
CEIL = 10.4                      # the flat ceiling, over x within +-CX
CX = WX - (CEIL - EAVE)          # 8.0: where the 45 degree chamfers meet the ceiling
RAIL_H = 1.1
WT = 0.6                         # the window wall's thickness (its reveal)
SHELL = 0.3                      # how thick the rest of the shell is
WIN_Y, WIN_HW, WIN_HH, WIN_C = 4.4, 8.0, 3.2, 1.6          # the window: centre height, half-sizes, corner chamfer
RIBS = [-8.0, -3.2, 1.6, 6.4, 11.2, 15.6]
RIB_D, RIB_W = 0.5, 0.45         # a rib's depth in from the shell, its width along the hall
RIB_SPLIT = 8.0                  # above this a rib is rib_hi
DECK_Y = 4.4                     # the catwalks' deck
DECK_X = 10.5                    # their inner edge
RUN_X = 10.4                     # the crane runway's middle, either side
BRIDGE_Z = -5.6                  # the crane bridge
TROLLEY_X = -5.0
PZ = POLE_Z

def rib_z(z):
    """Where a rib's middle stands: the first against the window wall, the last against the door."""
    return max(ZB + RIB_W / 2, min(Z1 - RIB_W / 2, z))

# =====================================================================================================================
# helpers: everything of one material goes into one mesh, finished at the end
ACC = {}
def acc(m):
    if m not in ACC: ACC[m] = bmesh.new()
    return ACC[m]
def abox(m, c, s, bevel=0.01, rot=None, segs=1): box(None, None, c, s, bevel=bevel, rot=rot, segs=segs, into=acc(m))
def abar(m, path, r, segs=12, caps=(True, True)): sweep(acc(m), path, r, segs, caps)

def member(a, b, w, h=None):
    """A box from a to b (game points), `w` wide across the hall's z (or its own side) and `h` thick: (c, s, rot) for box()."""
    a = Vector(a); b = Vector(b); d = b - a
    rot = Vector((1, 0, 0)).rotation_difference(B(*d).normalized()).to_matrix().to_4x4()
    return (tuple((a + b) / 2), (d.length, h if h is not None else w, w), rot)
def amember(m, a, b, w, h=None, bevel=0.006): c, s, r = member(a, b, w, h); abox(m, c, s, bevel=bevel, rot=r)

TO3 = {'z': lambda u, v, a: (u, v, a), 'x': lambda u, v, a: (a, v, u), 'y': lambda u, v, a: (u, a, v)}
def prism(bm, poly, a0, a1, axis='z', holes=()):
    """An outline (with holes, if any) drawn in a plane and pushed out between a0 and a1 along `axis`: on 'z' the outline
    is (x, y), on 'x' it is (z, y), on 'y' it is (x, z)."""
    f3 = TO3[axis]
    loops = [list(poly)] + [list(h) for h in holes]
    flat = [p for l in loops for p in l]
    tris = tessellate_polygon([[Vector((p[0], p[1], 0.0)) for p in l] for l in loops])
    made = []; caps = []
    for a in (a0, a1):
        vs = [bm.verts.new(B(*f3(p[0], p[1], a))) for p in flat]; caps.append(vs)
        for t in tris:
            try: made.append(bm.faces.new([vs[i] for i in t]))
            except ValueError: pass
    off = 0
    for l in loops:
        n = len(l)
        for i in range(n):
            j = (i + 1) % n
            made.append(bm.faces.new((caps[0][off + i], caps[0][off + j], caps[1][off + j], caps[1][off + i])))
        off += n
    bmesh.ops.recalc_face_normals(bm, faces=made)
def aprism(m, poly, a0, a1, axis='z', holes=()): prism(acc(m), poly, a0, a1, axis, holes)

def loft(bm, rings, closed=True):
    """Rings of points joined one to the next (each ring going round anticlockwise as seen from where its faces look)."""
    R = [[bm.verts.new(B(*p)) for p in ring] for ring in rings]
    for k in range(len(R) - 1):
        n = len(R[k])
        for i in range(n if closed else n - 1):
            j = (i + 1) % n
            bm.faces.new((R[k][i], R[k + 1][i], R[k + 1][j], R[k][j]))

def sheet(bm, o, u, v, nu, nv, unit=False):
    """A flat grid from o along u and v (game vectors), looking along u x v. Its picture runs in metres, or 0..1 if `unit`."""
    o, u, v = Vector(o), Vector(u), Vector(v)
    uvl = bm.loops.layers.uv.verify()
    V = [[bm.verts.new(B(*(o + u * (i / nu) + v * (j / nv)))) for i in range(nu + 1)] for j in range(nv + 1)]
    su, sv = (1.0, 1.0) if unit else (u.length, v.length)
    for j in range(nv):
        for i in range(nu):
            f = bm.faces.new((V[j][i], V[j][i + 1], V[j + 1][i + 1], V[j + 1][i]))
            for l, (a, b) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))): l[uvl].uv = (a / nu * su, b / nv * sv)
def flat(name, material, o, u, v, nu=1, nv=1, unit=True):
    bm = bmesh.new(); sheet(bm, o, u, v, nu, nv, unit); bm.normal_update()
    return finish(name, material, bm, smooth=False)

def hexbolt(m, p, d, r=0.026, h=0.03):
    p = Vector(p); d = Vector(d).normalized()
    abar(m, [tuple(p - d * 0.004), tuple(p + d * h * 0.6), tuple(p + d * h)], [r, r, r * 0.7], segs=6)

def fillet(pts, r, n=6):
    """A path through `pts` with each corner rounded to radius r (pipes bend like this)."""
    P = [Vector(p) for p in pts]; out = [P[0]]
    for i in range(1, len(P) - 1):
        a = (P[i] - P[i - 1]).normalized(); b = (P[i + 1] - P[i]).normalized()
        th = a.angle(b)
        if th < 1e-3: out.append(P[i]); continue
        t = r * math.tan(th / 2); nrm = (b - a * a.dot(b)).normalized(); c = P[i] - a * t + nrm * r
        for k in range(n + 1):
            ph = th * k / n; out.append(c + (-nrm * math.cos(ph) + a * math.sin(ph)) * r)
    out.append(P[-1])
    return [tuple(p) for p in out]

def split_at(bm, y):
    """Cut a mesh at the height y: what is below, what is above."""
    hi = bm.copy()
    g = lambda b: list(b.verts) + list(b.edges) + list(b.faces)
    bmesh.ops.bisect_plane(bm, geom=g(bm), dist=1e-5, plane_co=Vector((0, 0, y)), plane_no=Vector((0, 0, 1)), clear_outer=True)
    bmesh.ops.bisect_plane(hi, geom=g(hi), dist=1e-5, plane_co=Vector((0, 0, y)), plane_no=Vector((0, 0, 1)), clear_inner=True)
    return bm, hi

# the hall's cross-section: the line d in from the shell, right half (from the floor up to where it meets the ceiling)
def right(d): return [(WX - d, 0.0), (WX - d, EAVE + d * (1 - S2)), (CX + d * (1 - S2), CEIL - d)]
def section(d, y0=0.0):
    pts = right(d) + [(-x, y) for (x, y) in reversed(right(d))]
    pts[0] = (pts[0][0], y0); pts[-1] = (pts[-1][0], y0)
    return pts

# the window: an octagon, and the same pushed out by d (corners stay at 45 degrees)
def octagon(d, cx=0.0):
    hw, hh, c, cy = WIN_HW + d, WIN_HH + d, WIN_C + d * (2 - S2), WIN_Y
    return [(-hw + c, cy - hh), (hw - c, cy - hh), (hw, cy - hh + c), (hw, cy + hh - c), (hw - c, cy + hh), (-hw + c, cy + hh), (-hw, cy + hh - c), (-hw, cy - hh + c)]
def oct3(d, z): return [(x, y, z) for (x, y) in octagon(d)]
def oct_loop(d, z):
    """Round the octagon, starting and ending in the middle of its bottom edge (for a tube)."""
    o = oct3(d, z); m = (0.0, o[0][1], z)
    return [m] + o[1:] + [o[0], m]

# =====================================================================================================================
# the shell: floor, side walls, chamfers, ceiling, window wall, door wall. Each face the hall sees is a grid sheet; behind
# each a slab, so nothing leaks at an edge.
plane('court', 'court', -WX, WX, ZB, Z1, 0.0, cut=2.0)
box('court_slab', 'steel_dark', (0, -0.16, (ZB + Z1) / 2), (2 * WX + 0.6, 0.3, Z1 - ZB + 1.2), bevel=0.0)
L = Z1 - ZB
wall = bmesh.new()
for sx in (-1, 1):
    # the side wall: from the door to the window, looking in
    o = (sx * WX, 0.0, Z1 if sx < 0 else ZB); u = (0, 0, -L if sx < 0 else L)
    sheet(wall, o, u, (0, EAVE, 0), 12, 3)
    # the chamfer
    o = (sx * WX, EAVE, Z1 if sx < 0 else ZB)
    sheet(wall, o, u, (-sx * (WX - CX), CEIL - EAVE, 0), 12, 3)
    # and the slabs behind them
    box(None, None, (sx * (WX + 0.005 + SHELL / 2), (EAVE + 0.3 - 0.3) / 2, (ZB + Z1) / 2), (SHELL, EAVE + 0.6, L + 2 * WT + 0.4), bevel=0.0, into=wall)
    c, s, r = member((sx * (WX + 0.4), EAVE - 0.4, 0), (sx * (CX - 0.4), CEIL + 0.4, 0), L + 2 * WT + 0.4, SHELL)
    off = Vector((sx, 1, 0)).normalized() * (0.005 + SHELL / 2)
    box(None, None, ((sx * (WX + CX) / 2 + off.x), (EAVE + CEIL) / 2 + off.y, (ZB + Z1) / 2), s, bevel=0.0, rot=r, into=wall)
# the window wall: the hall's own section with the octagon cut out of it, 0.6 thick, so the opening has a reveal
prism(wall, section(-SHELL, -SHELL), ZB - WT, ZB, 'z', holes=[octagon(0)])
# the door wall: the section again, with the doorway in it
DOOR_W, DOOR_H = 7.0, 9.2
dw = section(-SHELL, -SHELL) + [(-DOOR_W, -SHELL), (-DOOR_W, DOOR_H), (DOOR_W, DOOR_H), (DOOR_W, -SHELL)]
prism(wall, dw, Z1, Z1 + 0.5, 'z')
bm = wall; bm.normal_update(); uv_box(bm); finish('wall', 'wall', bm, sharp=30)
ceil = bmesh.new()
sheet(ceil, (-CX, CEIL, ZB), (2 * CX, 0, 0), (0, 0, L), 8, 12)
box(None, None, (0, CEIL + 0.005 + SHELL / 2, (ZB + Z1) / 2), (2 * CX + 1.2, SHELL, L + 2 * WT + 0.4), bevel=0.0, into=ceil)
ceil.normal_update(); finish('ceiling', 'ceiling', ceil, smooth=False)

# the cargo door: slats one above another in the doorway, a plate behind them, a heavy frame round it
door = bmesh.new()
n = 20
for i in range(n):
    h = DOOR_H / n
    box(None, None, (0, h * (i + 0.5), Z1 + 0.13), (2 * DOOR_W + 0.1, h - 0.01, 0.14), bevel=0.035, segs=2, into=door)
box(None, None, (0, DOOR_H / 2, Z1 + 0.28), (2 * DOOR_W + 0.2, DOOR_H + 0.2, 0.06), bevel=0.0, into=door)
door.normal_update(); uv_box(door); finish('door', 'door', door, weighted=True)
for sx in (-1, 1):
    abox('steel', (sx * (DOOR_W + 0.3), (DOOR_H + 0.55) / 2, Z1 - 0.15), (0.6, DOOR_H + 0.55, 0.3), bevel=0.03)
    abox('hazard', (sx * (DOOR_W + 0.3), 0.6, Z1 - 0.31), (0.6, 1.2, 0.02), bevel=0.0)
    for y in (1.6, 4.6, 7.6): hexbolt('steel', (sx * (DOOR_W + 0.3), y, Z1 - 0.3), (0, 0, -1), 0.04, 0.04)
abox('steel', (0, DOOR_H + 0.3, Z1 - 0.15), (2 * DOOR_W + 1.2, 0.6, 0.3), bevel=0.03)
abox('steel_dark', (0, 0.05, Z1 - 0.05), (2 * DOOR_W, 0.1, 0.1), bevel=0.01)          # the door's sill
flat('door_number', 'stencil', (2.5, 4.6 - 1.7, Z1 + 0.055), (-5.0, 0, 0), (0, 3.4, 0))

# =====================================================================================================================
# the ribs: I-section frames that follow the hall's section 0.5 in from the shell (a web, an inner and an outer flange),
# stiffeners down the columns, a haunch at each knee with bolted gusset plates either side, base plates on the floor
KNEE = right(RIB_D)[1]           # the inner corner where a column turns into its chamfer leg
TOPC = right(RIB_D)[2]           # and where the chamfer leg meets the top beam
def leg_pt(t): return (KNEE[0] - t / S2, KNEE[1] + t / S2)                 # t metres up the leg's inner face from the knee
HAUNCH = [(WX - RIB_D, KNEE[1] - 0.95), KNEE, leg_pt(1.0)]
GUSSET = [(WX - 0.02, KNEE[1] - 0.9), (WX - 0.02, EAVE + 0.02), (WX - 0.02 - 0.95, EAVE + 0.02 + 0.95), leg_pt(0.92), (WX - RIB_D - 0.03, KNEE[1] - 0.86)]
GBOLTS = [(11.74, 5.45), (11.74, 5.75), (11.74, 6.05), (11.38, 6.0), (11.5, 6.62), (11.3, 6.85), (11.1, 7.07), (11.73, 6.35)]
TGUSSET = [(CX + 0.4, CEIL - 0.02), (TOPC[0] + 0.7 / S2 + 0.25, TOPC[1] - 0.7 / S2), (TOPC[0] + 0.6 / S2, TOPC[1] - 0.6 / S2), (TOPC[0], TOPC[1] - 0.25), (TOPC[0] - 0.7, TOPC[1] - 0.02), (TOPC[0] - 0.7, CEIL - 0.02)]
rib = bmesh.new()
for z in RIBS:
    zc = rib_z(z)
    prism(rib, section(0.0) + list(reversed(section(RIB_D))), zc - 0.025, zc + 0.025)                       # the web
    prism(rib, section(RIB_D - 0.045) + list(reversed(section(RIB_D))), zc - RIB_W / 2, zc + RIB_W / 2)     # the inner flange
    prism(rib, section(0.0) + list(reversed(section(0.035))), zc - RIB_W / 2, zc + RIB_W / 2)               # the outer flange
    for sx in (-1, 1):
        m = lambda pts: [(sx * x, y) for (x, y) in pts] if sx > 0 else [(sx * x, y) for (x, y) in reversed(pts)]
        prism(rib, m(HAUNCH), zc - 0.025, zc + 0.025)
        c, s, r = member((sx * HAUNCH[0][0], HAUNCH[0][1], zc), (sx * HAUNCH[2][0], HAUNCH[2][1], zc), RIB_W, 0.045)
        box(None, None, c, s, bevel=0.004, rot=r, into=rib)                                                 # the haunch's flange
        for side in (-1, 1):
            prism(rib, m(GUSSET), zc + side * 0.025, zc + side * 0.045)
            prism(rib, m(TGUSSET), zc + side * 0.025, zc + side * 0.045)
            for (bx, by) in GBOLTS + [(TOPC[0] - 0.45, CEIL - 0.2), (TOPC[0] + 0.15, CEIL - 0.18), (TOPC[0] + 0.45, CEIL - 0.42)]:
                p = (sx * bx, by, zc + side * 0.045)
                sweep(rib, [p, (p[0], p[1], p[2] + side * 0.018), (p[0], p[1], p[2] + side * 0.026)], [0.026, 0.026, 0.018], 6)
        for y in (0.9, 2.1, 3.2 - 0.45, 4.6, 5.3):                                                          # stiffeners
            for side in (-1, 1):
                box(None, None, (sx * (WX - RIB_D / 2), y, zc + side * (RIB_W / 4 + 0.006)), (RIB_D - 0.08, 0.03, RIB_W / 2 - 0.04), bevel=0.0, into=rib)
        box(None, None, (sx * (WX - 0.3), 0.025, zc), (0.62, 0.05, 0.62), bevel=0.008, into=rib)            # base plate
        for bx in (-0.22, 0.12):
            for bz in (-0.22, 0.22):
                p = (sx * (WX - 0.3) + bx, 0.05, zc + bz)
                sweep(rib, [p, (p[0], 0.075, p[2]), (p[0], 0.085, p[2])], [0.028, 0.028, 0.02], 6)
    for x in (-5.0, -2.5, 0.0, 2.5, 5.0):                                                                   # the top beam's stiffeners
        for side in (-1, 1):
            box(None, None, (x, CEIL - RIB_D / 2, zc + side * (RIB_W / 4 + 0.006)), (0.03, RIB_D - 0.08, RIB_W / 2 - 0.04), bevel=0.0, into=rib)
rib.normal_update()
lo, hi = split_at(rib, RIB_SPLIT)
for b in (lo, hi): b.normal_update(); uv_box(b)
finish('rib', 'rib', lo, sharp=30, weighted=True)
RIB_HI = hi            # (finished with the roof below)

# =====================================================================================================================
# the roof: purlins along the hall between the top beams, diagonal bracing between them, and a light truss either side
# (all rib_hi: it is seen in the floor's reflection)
roof = RIB_HI
PURLINS = [-7.0, -3.5, 0.0, 3.5, 7.0]
for a, b in zip(RIBS[:-1], RIBS[1:]):
    za, zb = rib_z(a) + RIB_W / 2, rib_z(b) - RIB_W / 2
    for x in PURLINS:
        box(None, None, (x, CEIL - 0.13, (za + zb) / 2), (0.16, 0.26, zb - za + 0.02), bevel=0.0, into=roof)
    for x0, x1 in zip(PURLINS[:-1], PURLINS[1:]):
        for (p, q) in (((x0, za), (x1, zb)), ((x1, za), (x0, zb))):
            c, s, r = member((p[0], CEIL - 0.08, p[1]), (q[0], CEIL - 0.08, q[1]), 0.05, 0.06)
            box(None, None, c, s, bevel=0.0, rot=r, into=roof)
    for x in (-3.5, 3.5):                                                   # a light truss under each of these two purlins
        yb = CEIL - 0.75
        box(None, None, (x, yb, (za + zb) / 2), (0.1, 0.1, zb - za + 0.02), bevel=0.0, into=roof)
        k = 4
        for i in range(k):
            z0_ = za + (zb - za) * i / k; z1_ = za + (zb - za) * (i + 1) / k
            box(None, None, (x, (yb + CEIL - 0.26) / 2, z0_), (0.07, CEIL - 0.26 - yb, 0.07), bevel=0.0, into=roof)
            p, q = ((x, yb, z0_), (x, CEIL - 0.26, z1_)) if i % 2 == 0 else ((x, CEIL - 0.26, z0_), (x, yb, z1_))
            c, s, r = member(p, q, 0.06, 0.06); box(None, None, c, s, bevel=0.0, rot=r, into=roof)
    for sx in (-1, 1):                                                      # a purlin on each chamfer
        mid = Vector((sx * (WX + CX) / 2, (EAVE + CEIL) / 2, 0)) - Vector((sx, 1, 0)).normalized() * 0.13
        box(None, None, (mid.x, mid.y, (za + zb) / 2), (0.2, 0.2, zb - za + 0.02), bevel=0.0, rot=Matrix.Rotation(math.radians(45), 4, 'Y'), into=roof)
roof.normal_update(); uv_box(roof)
finish('rib_hi', 'rib_hi', roof, sharp=30, weighted=True)

# =====================================================================================================================
# the window: a heavy chamfered steel surround with a brass inlay and bolts, the field's emitters as a tube of light
# round the reveal, the field itself, the blast shutter's housing above and its guide rails either side
bm = bmesh.new()
prof = [(0.04, ZB), (0.04, ZB + 0.2), (0.12, ZB + 0.28), (0.30, ZB + 0.28), (0.34, ZB + 0.22), (0.46, ZB + 0.18), (0.46, ZB)]
loft(bm, [oct3(d, z) for (d, z) in prof])
loft(bm, [oct3(0.0, ZB - 0.02), oct3(0.0, ZB + 0.2), oct3(0.04, ZB + 0.2)])            # the frame's lip, into the reveal
bm.normal_update(); uv_box(bm); finish('window_frame', 'steel', bm, sharp=30, weighted=True)
bm = bmesh.new()
loft(bm, [oct3(d, z) for (d, z) in [(0.125, ZB + 0.28), (0.13, ZB + 0.295), (0.2, ZB + 0.295), (0.205, ZB + 0.28)]])
bm.normal_update(); uv_box(bm); finish('window_trim', 'brass', bm, sharp=50)
# bolts round the surround's outer step, evenly along its edges
ring = octagon(0.4); per = []
for i in range(8):
    a, b = Vector(ring[i]), Vector(ring[(i + 1) % 8]); k = max(2, round((b - a).length / 0.55))
    for j in range(k): p = a + (b - a) * (j + 0.5) / k; hexbolt('steel', (p.x, p.y, ZB + 0.2 + (0.46 - 0.4) * 0.3), (0, 0, 1), 0.03, 0.035)
abar('field_edge', oct_loop(-0.035, ZB - 0.12), 0.035, segs=10)
bm = bmesh.new(); uvl = bm.loops.layers.uv.verify()
f = bm.faces.new([bm.verts.new(B(*p)) for p in oct3(0.005, ZB - 0.35)])
for l in f.loops:
    c = l.vert.co; l[uvl].uv = ((c.x + WIN_HW) / (2 * WIN_HW), (c.z - (WIN_Y - WIN_HH)) / (2 * WIN_HH))
bm.normal_update(); finish('window_field', 'field', bm, smooth=False)
# the blast shutter, retracted: its housing over the window, the bottom slats showing under it, rails down both sides
SH_Y0 = WIN_Y + WIN_HH + 0.52
abox('rib', (0, SH_Y0 + 0.65, ZB + 0.32), (13.4, 1.3, 0.64), bevel=0.04, segs=2)
abox('rib', (0, SH_Y0 + 1.36, ZB + 0.38), (13.7, 0.14, 0.76), bevel=0.02)
abox('rib', (0, SH_Y0 - 0.05, ZB + 0.38), (13.7, 0.12, 0.76), bevel=0.02)
for x in (-6.0, -3.0, 0.0, 3.0, 6.0):
    abox('rib', (x, SH_Y0 + 0.65, ZB + 0.66), (0.14, 1.3, 0.06), bevel=0.01)
    for y in (SH_Y0 + 0.2, SH_Y0 + 1.1): hexbolt('steel', (x, y, ZB + 0.69), (0, 0, 1), 0.025, 0.03)
for k in range(3):
    abox('steel', (0, SH_Y0 - 0.17 - k * 0.15, ZB + 0.36 - k * 0.01), (13.2, 0.13, 0.1), bevel=0.025, segs=2)
for sx in (-1, 1):
    x = sx * (WIN_HW + 0.31)
    abox('steel', (x, (0.6 + SH_Y0) / 2, ZB + 0.38), (0.22, SH_Y0 - 0.6, 0.12), bevel=0.012)        # the guide's channel
    abox('steel', (x, (0.6 + SH_Y0) / 2, ZB + 0.46), (0.08, SH_Y0 - 0.6, 0.06), bevel=0.01)
    for y in [0.9 + 0.95 * i for i in range(8)]:
        abox('steel_dark', (x, y, ZB + 0.3), (0.3, 0.08, 0.16), bevel=0.01)
        hexbolt('steel', (x, y, ZB + 0.44), (0, 0, 1), 0.022, 0.03)
    abox('hazard', (x, 0.35, ZB + 0.38), (0.24, 0.5, 0.14), bevel=0.01)

# the scoreboard on the window wall's left section, the stencil on its right
SC = (-10.0, 5.2, ZB + 0.26)
abox('steel_dark', (SC[0], SC[1], ZB + 0.12), (2.96, 1.5, 0.24), bevel=0.03, segs=2)
for (cx, cy, sx_, sy_) in ((SC[0], SC[1] + 0.71, 2.96, 0.08), (SC[0], SC[1] - 0.71, 2.96, 0.08), (SC[0] - 1.44, SC[1], 0.08, 1.5), (SC[0] + 1.44, SC[1], 0.08, 1.5)):
    abox('steel_dark', (cx, cy, ZB + 0.28), (sx_, sy_, 0.08), bevel=0.01)
for bx in (-0.9, 0.9):
    abox('steel', (SC[0] + bx, SC[1] + 0.82, ZB + 0.13), (0.12, 0.12, 0.26), bevel=0.01)
    c, s, r = member((SC[0] + bx, SC[1] + 0.76, ZB + 0.24), (SC[0] + bx, SC[1] + 1.35, ZB + 0.02), 0.06)
    abox('steel', c, s, rot=r)
flat('scoreboard', 'scoreboard', (SC[0] - 1.4, SC[1] - 0.65, SC[2]), (2.8, 0, 0), (0, 1.3, 0))
flat('bay_number', 'stencil', (10.0 - 1.4, 4.7 - 1.0, ZB + 0.02), (2.8, 0, 0), (0, 2.0, 0))

# =====================================================================================================================
# light: work-lights hung under the roof, caged bulkhead lamps on the ribs and beside the window, red beacons
LIGHTS = [(sx * 4.6, z) for z in (0.4, 6.4, 12.4) for sx in (-1, 1)]
lamp = bmesh.new(); marks = {}
for i, (x, z) in enumerate(LIGHTS):
    abox('steel_dark', (x, 8.6 + 0.14, z), (0.6, 0.28, 1.4), bevel=0.03, segs=2)
    abox('steel_dark', (x, 8.6 + 0.32, z), (0.3, 0.1, 0.9), bevel=0.02)
    for k in range(5): abox('steel_dark', (x, 8.585, z - 0.56 + k * 0.28), (0.56, 0.025, 0.02), bevel=0.0)
    sheet(lamp, (x - 0.24, 8.597, z - 0.62), (0.48, 0, 0), (0, 0, 1.24), 1, 1, unit=True)
    top = CEIL - (RIB_D if any(abs(z - rib_z(r_)) < 0.3 for r_ in RIBS) else 0.0)
    for dz in (-0.5, 0.5): abar('steel', [(x, 8.97, z + dz), (x, top, z + dz)], 0.014, segs=6)
    marks['light%d' % i] = (x, 8.6, z)
lamp.normal_update(); finish('lamp', 'lamp', lamp, smooth=False)

def bulkhead(p, n, i):
    """A caged lamp on a wall: a back plate, a hood, a glass bulb in a wire cage. p: where it is fixed; n: out from the wall."""
    p = Vector(p); n = Vector(n); u = Vector((0, 1, 0))
    c = p + n * 0.12
    abox('steel_dark', tuple(p + n * 0.02), (0.2 if abs(n.z) > 0.5 else 0.04, 0.3, 0.04 if abs(n.z) > 0.5 else 0.2), bevel=0.01)
    abox('steel_dark', tuple(p + n * 0.1 + u * 0.13), (0.18 if abs(n.z) > 0.5 else 0.18, 0.05, 0.18), bevel=0.015)
    abar('steel_dark', [tuple(p + n * 0.02 - u * 0.11), tuple(p + n * 0.12 - u * 0.11)], 0.03, segs=8)
    prof = [(0.0, -0.1), (0.035, -0.095), (0.06, -0.06), (0.065, 0.0), (0.06, 0.06), (0.04, 0.095), (0.0, 0.1)]
    path = [tuple(c + u * y) for _, y in prof]; rr = [r for r, _ in prof]
    sweep(acc('lamp_warm'), path, rr, 12)
    for y in (-0.075, 0.075):
        abar('steel_dark', [tuple(c + u * y + Vector((0.082 * math.cos(a), 0, 0.082 * math.sin(a)))) for a in [2 * math.pi * k / 16 for k in range(17)]], 0.006, segs=5, caps=(False, False))
    for a in (0.4, 2.0, 3.6, 5.2):
        d = Vector((math.cos(a), 0, math.sin(a)))
        abar('steel_dark', [tuple(c + u * -0.09 + d * 0.07), tuple(c + u * -0.075 + d * 0.082), tuple(c + u * 0.075 + d * 0.082), tuple(c + u * 0.09 + d * 0.07)], 0.006, segs=5)
    marks['lamp%d' % i] = tuple(round(v, 3) for v in c)
k = 0
for z in (-3.2, 1.6, 6.4, 11.2):
    for sx in (-1, 1):
        bulkhead((sx * (WX - RIB_D), 3.2, rib_z(z)), (-sx, 0, 0), k); k += 1
for sx in (-1, 1):
    bulkhead((sx * 9.0, 3.0, ZB), (0, 0, 1), k); k += 1

# =====================================================================================================================
# the rails round the pen: tube posts about every 1.8 m, a top rail and a mid rail, a kerb, and low plates between the
# posts (hazard in every other bay, a dark kick plate in the rest: nothing higher than 0.55, so the window's light
# comes through in bars). A small emitter caps each post: the field stands on them.
RLX = X1 + 0.075; RLZ = Z0 - 0.075   # the posts' line
PLATE_H = 0.55
# Seen from the game's camera the foot of the far rail is 15 to 20 m off and nearly edge on, so it is shaped to have no
# thin bright bands there: the kerb is a ridge whose pen side is one broad 45 degree wash (no flat top, no narrow bevel),
# the plates stand buried in its ridge, the strips that frame them are pitched (no flat top), and the posts stand in
# round cast shoes instead of thin square plates.
KERB = [(-0.11, -0.01), (0.085, -0.01), (0.085, 0.075), (0.0, 0.16), (-0.11, 0.05)]          # (in toward the pen, up)
STRIP_LO = [(-0.016, 0.14), (0.016, 0.14), (0.016, 0.16), (0.0, 0.185), (-0.016, 0.16)]
STRIP_HI = [(-0.016, 0.505), (0.016, 0.505), (0.016, 0.525), (0.0, PLATE_H), (-0.016, 0.525)]
def rail_prism(m, a, b, inn, prof):
    """A cross-section [(s, y), ...] (s: metres in toward the pen from the posts' line) pushed along the line from a to b."""
    bm = acc(m)
    R = [[bm.verts.new(B(*(e + inn * s + Vector((0, y, 0))))) for s, y in prof] for e in (a, b)]
    k = len(prof)
    made = [bm.faces.new(R[0]), bm.faces.new(list(reversed(R[1])))]
    for i in range(k):
        j = (i + 1) % k
        made.append(bm.faces.new((R[0][i], R[0][j], R[1][j], R[1][i])))
    bmesh.ops.recalc_face_normals(bm, faces=made)
def run(a, b, skip_first):
    a = Vector((a[0], 0, a[1])); b = Vector((b[0], 0, b[1])); L_ = (b - a).length; d = (b - a) / L_
    inn = Vector((0, 0, 1)) if abs(d.x) > 0.5 else Vector((-math.copysign(1, a.x), 0, 0))       # toward the pen
    n = max(1, round(L_ / 1.8))
    rail_prism('steel_dark', a - d * 0.1, b + d * 0.1, inn, KERB)
    for y, r in ((RAIL_H - 0.04, 0.04), (0.62, 0.028)):
        abar('rail_tube', [tuple(a + Vector((0, y, 0))), tuple(b + Vector((0, y, 0)))], r, segs=12)
    for i in range(n + 1):
        p = a + d * L_ * i / n
        if i == 0 and skip_first: continue
        if i == n and abs(p.z - Z1) < 0.1:
            continue
        corner = (i == 0 and not skip_first) or (i == n and abs(p.z - RLZ) < 0.01)
        top = 1.37 if corner else RAIL_H + 0.02
        r_ = 0.045 if not corner else 0.055
        abar('rail_tube', [(p.x, 0.06, p.z), (p.x, top, p.z)], r_, segs=12)
        abar('cast', [(p.x, 0.03, p.z), (p.x, 0.15, p.z), (p.x, 0.185, p.z), (p.x, 0.205, p.z)], [r_ + 0.02, r_ + 0.02, r_ + 0.01, r_ + 0.003], segs=12)   # its shoe
        if not corner:
            abar('field_edge', [(p.x, top - 0.005, p.z), (p.x, top + 0.03, p.z), (p.x, top + 0.05, p.z)], [0.04, 0.04, 0.028], segs=10)
    for i in range(n):
        p = a + d * L_ * (i + 0.5) / n; w = L_ / n - 0.12
        e0, e1 = p - d * w / 2, p + d * w / 2
        # (the plates a centimetre shorter than their strips, and their top and bottom edges inside the strips and the kerb)
        if i % 2 == 0:
            abox('hazard', (p.x, (0.145 + 0.53) / 2, p.z), (w - 0.01, 0.53 - 0.145, 0.02) if abs(d.x) > 0.5 else (0.02, 0.53 - 0.145, w - 0.01), bevel=0.0)
        else:
            abox('steel_dark', (p.x, (0.15 + 0.535) / 2, p.z), (w - 0.01, 0.535 - 0.15, 0.012) if abs(d.x) > 0.5 else (0.012, 0.535 - 0.15, w - 0.01), bevel=0.0)
            rail_prism('steel_dark', e0, e1, inn, STRIP_LO)
            for k_ in range(1, 6):          # (pressed ribs in it, so it reads as a perforated panel)
                q = p + d * (w * (k_ / 6 - 0.5))
                abox('steel_dark', (q.x, (0.155 + 0.52) / 2, q.z), (0.025, 0.52 - 0.155, 0.022) if abs(d.x) > 0.5 else (0.022, 0.52 - 0.155, 0.025), bevel=0.0)
        rail_prism('steel_dark', e0, e1, inn, STRIP_HI)
run((-RLX, RLZ), (RLX, RLZ), False)
run((-RLX, RLZ), (-RLX, Z1), True)
run((RLX, RLZ), (RLX, Z1), True)
for i, sx in enumerate((-1, 1)):
    x, z = sx * RLX, RLZ
    abar('steel_dark', [(x, 1.36, z), (x, 1.39, z), (x, 1.40, z)], [0.075, 0.075, 0.06], segs=16)
    bars_ = lathe_path([(0.06, 1.395), (0.064, 1.43), (0.06, 1.47), (0.045, 1.5), (0.02, 1.515), (0.0, 1.518)], x, z)
    sweep(acc('beacon_red'), bars_[0], bars_[1], 16)
    for a in (0.6, 2.2, 3.8, 5.4):
        d = Vector((math.cos(a), 0, math.sin(a)))
        abar('steel_dark', [(x + d.x * 0.07, 1.40, z + d.z * 0.07), (x + d.x * 0.074, 1.47, z + d.z * 0.074), (x + d.x * 0.03, 1.535, z + d.z * 0.03)], 0.006, segs=5)
    marks['beacon%d' % i] = (x, 1.45, z)
# the unseen field over the rails: faces the module draws, each looking into the pen
flat('pen_back', 'pen', (-X1, RAIL_H, Z0 + 0.03), (2 * X1, 0, 0), (0, 9.4 - RAIL_H, 0))
flat('pen_left', 'pen', (-X1 + 0.03, RAIL_H, Z1), (0, 0, -(Z1 - Z0)), (0, 9.4 - RAIL_H, 0))
flat('pen_right', 'pen', (X1 - 0.03, RAIL_H, Z0), (0, 0, Z1 - Z0), (0, 9.4 - RAIL_H, 0))

# =====================================================================================================================
# the catwalks: a grated deck along each side wall at DECK_Y, on brackets off every rib, a tube rail on its inner
# edge, a cable tray under it, and a steep ship's ladder up to its front end
CW0, CW1 = rib_z(-3.2) - RIB_W / 2, rib_z(15.6) - RIB_W / 2
LAD_Z0, LAD_Z1 = 13.65, 15.1        # the ladder's foot and head (and the hatch in the deck over it)
LAD_X0, LAD_X1 = 10.72, 11.38
for sx in (-1, 1):
    X = lambda x: sx * x
    # the deck, with the hatch over the ladder
    for (xa, xb, za, zb) in ((DECK_X, WX, CW0, LAD_Z0 - 0.15), (DECK_X, LAD_X0 - 0.04, LAD_Z0 - 0.15, CW1), (LAD_X1 + 0.04, WX, LAD_Z0 - 0.15, CW1), (LAD_X0 - 0.04, LAD_X1 + 0.04, LAD_Z1, CW1)):
        abox('grate', (X((xa + xb) / 2), DECK_Y - 0.02, (za + zb) / 2), (xb - xa, 0.04, zb - za), bevel=0.0)
    # its edge channel, stringers, the rail
    abox('steel', (X(DECK_X + 0.04), DECK_Y - 0.1, (CW0 + CW1) / 2), (0.08, 0.22, CW1 - CW0), bevel=0.008)
    abox('steel', (X(DECK_X + 0.04), DECK_Y + 0.06, (CW0 + CW1) / 2), (0.08, 0.1, CW1 - CW0), bevel=0.006)           # toe board
    abox('steel', (X(WX - 0.06), DECK_Y - 0.1, (CW0 + CW1) / 2), (0.1, 0.18, CW1 - CW0), bevel=0.006)
    abox('steel', (X(11.25), DECK_Y - 0.09, (CW0 + CW1) / 2), (0.06, 0.14, CW1 - CW0), bevel=0.004)
    n = round((CW1 - CW0) / 1.6)
    for i in range(n + 1):
        z = CW0 + 0.1 + (CW1 - CW0 - 0.2) * i / n
        abar('rail_tube', [(X(DECK_X + 0.05), DECK_Y + 0.02, z), (X(DECK_X + 0.05), DECK_Y + 1.06, z)], 0.025, segs=8)
    for y in (DECK_Y + 1.05, DECK_Y + 0.55):
        abar('rail_tube', [(X(DECK_X + 0.05), y, CW0 + 0.1), (X(DECK_X + 0.05), y, CW1 - 0.1)], 0.026, segs=10)
    # the brackets off every rib, under it
    for z in RIBS[1:]:
        zc = rib_z(z)
        aprism('rib', [(X(x), y) for (x, y) in ([(WX - RIB_D, DECK_Y - 0.95), (WX - RIB_D, DECK_Y - 0.04), (DECK_X, DECK_Y - 0.04), (DECK_X, DECK_Y - 0.22)] if sx > 0 else [(WX - RIB_D, DECK_Y - 0.95), (DECK_X, DECK_Y - 0.22), (DECK_X, DECK_Y - 0.04), (WX - RIB_D, DECK_Y - 0.04)])], zc - 0.035, zc + 0.035)
        amember('rib', (X(WX - RIB_D), DECK_Y - 0.95, zc), (X(DECK_X), DECK_Y - 0.22, zc), 0.16, 0.03)
    # the cable tray under it, cables lying in it
    abox('steel_dark', (X(11.3), DECK_Y - 0.42, (CW0 + CW1) / 2), (0.32, 0.02, CW1 - CW0), bevel=0.0)
    for dx in (-0.155, 0.155): abox('steel_dark', (X(11.3 + dx), DECK_Y - 0.37, (CW0 + CW1) / 2), (0.015, 0.1, CW1 - CW0), bevel=0.0)
    for i in range(int((CW1 - CW0) / 1.2)):
        z = CW0 + 0.6 + i * 1.2
        if any(abs(z - rib_z(r_)) < 0.35 for r_ in RIBS): continue
        abar('steel_dark', [(X(11.3), DECK_Y - 0.43, z), (X(11.3), DECK_Y - 0.1, z)], 0.008, segs=5)
    for k, dx in enumerate((-0.08, 0.0, 0.08)):
        abar('cable_red' if k == 1 else 'cable', [(X(11.3 + dx), DECK_Y - 0.39, CW0), (X(11.3 + dx + 0.01), DECK_Y - 0.39, CW1)], 0.022, segs=6)
    # the ship's ladder: two stringers, treads, hand rails
    th = math.atan2(DECK_Y, LAD_Z1 - LAD_Z0)
    for x in (LAD_X0, LAD_X1):
        amember('steel', (X(x), 0.0, LAD_Z0), (X(x), DECK_Y, LAD_Z1), 0.04, 0.16)
        amember('steel', (X(x), 0.95, LAD_Z0 - 0.05), (X(x), DECK_Y + 1.0, LAD_Z1 - 0.05), 0.03)
        abar('rail_tube', [(X(x), DECK_Y + 0.0, LAD_Z1 + 0.05), (X(x), DECK_Y + 1.05, LAD_Z1 + 0.05)], 0.022, segs=8)
    for k in range(1, 17):
        t = k / 17; y = DECK_Y * t; z = LAD_Z0 + (LAD_Z1 - LAD_Z0) * t
        abox('grate', (X((LAD_X0 + LAD_X1) / 2), y - 0.02, z + 0.04), (LAD_X1 - LAD_X0 - 0.04, 0.03, 0.16), bevel=0.0)
    abox('hazard', (X((LAD_X0 + LAD_X1) / 2), DECK_Y - 0.06, LAD_Z0 - 0.15 - 0.02), (LAD_X1 - LAD_X0 + 0.1, 0.12, 0.04), bevel=0.0)

# =====================================================================================================================
# the flood lamps the level lights the side strips with (src/levels/station.ts: four floods at x = +-(walk - 0.4),
# y = eave - 1, z = 1.4 and 9.4, each thrown out and down at the strip; and a twin-head work light over the door end).
# Each is a cast housing (a stepped, chamfered shell, cooling fins on its back and top, a bezel round a recessed lens
# in a wire guard) tilted in a yoke that pans under a clamp. The side ones hang off outriggers bolted to the catwalks'
# edge (a stanchion, a boom out over the pen's edge, a knee brace); the door one hangs on a bar on two drop rods from a
# channel under the roof's middle purlin. A mark at the middle of each lens: flood0..3, doorlamp.
BM_ = Matrix(((1, 0, 0), (0, 0, -1), (0, 1, 0)))
def rotm(r, u, f):
    """The turn (in Blender's axes) that carries a box's own across, up and deep (the game's x, y, z) onto r, u and f."""
    return (BM_ @ Matrix((r, u, f)).transposed() @ BM_.transposed()).to_4x4()
def frame_of(f):
    f = Vector(f).normalized(); r = Vector((0, 1, 0)).cross(f).normalized(); return r, f.cross(r), f
def oct_ring(c, r, u, z_, a, b, k):
    """A rectangle a x b (half-sizes) with its corners cut by k, round the axis, `z_` along it: clockwise seen from in front."""
    P = [(a, b - k), (a, -b + k), (a - k, -b), (-a + k, -b), (-a, -b + k), (-a, b - k), (-a + k, b), (a - k, b)]
    return [c + r * x + u * y + z_ for (x, y) in P]
LENS_AT = 0.07                   # how far in front of the tilt axis the lens is
def lamp_head(c, aim, top):
    """A housing tilting about c, looking at `aim`, in a yoke that pans under the point `top` (above c). Returns the lens's middle."""
    c = Vector(c); r, u, f = frame_of(Vector(aim) - c)
    bm = acc('steel_dark')
    # the shell: back, rear shoulder, body, bezel, the lip turned in, the recess back to the lens
    prof = [(-0.10, 0.12, 0.08, 0.03), (-0.07, 0.155, 0.115, 0.04), (0.055, 0.17, 0.13, 0.045), (0.066, 0.18, 0.14, 0.048),
            (0.10, 0.18, 0.14, 0.048), (0.10, 0.148, 0.108, 0.036), (LENS_AT, 0.142, 0.102, 0.034)]
    R = [[bm.verts.new(B(*p)) for p in oct_ring(c, r, u, f * z_, a, b, k)] for (z_, a, b, k) in prof]
    for i in range(len(R) - 1):
        for j in range(8):
            j2 = (j + 1) % 8; bm.faces.new((R[i][j], R[i + 1][j], R[i + 1][j2], R[i][j2]))
    bm.faces.new(R[0])
    lb = acc('lamp')
    lens = [lb.verts.new(B(*p)) for p in oct_ring(c, r, u, f * (LENS_AT + 0.002), 0.142, 0.102, 0.034)]
    lb.faces.new(list(reversed(lens)))
    # cooling fins: upright ones across the back, and three along the top
    rot = rotm(r, u, f)
    for k in range(7):
        x = -0.12 + k * 0.04
        abox('steel_dark', tuple(c + r * x - f * 0.105), (0.012, 0.19, 0.07), bevel=0.0, rot=rot)
    for x in (-0.07, 0.0, 0.07):
        abox('steel_dark', tuple(c + r * x + u * 0.135 - f * 0.005), (0.012, 0.04, 0.13), bevel=0.0, rot=rot)
    # the guard: wires across the lens's opening, ends sunk in the lip
    for y in (-0.05, 0.0, 0.05):
        abar('steel_dark', [tuple(c + f * 0.088 + u * y - r * 0.152), tuple(c + f * 0.088 + u * y + r * 0.152)], 0.0045, segs=5)
    for x in (-0.07, 0.07):
        abar('steel_dark', [tuple(c + f * 0.092 + r * x - u * 0.112), tuple(c + f * 0.092 + r * x + u * 0.112)], 0.0045, segs=5)
    # the trunnions, and the yoke: two arms up from them, a bridge over the top, the pan pivot
    for s in (-1, 1):
        abar('steel', [tuple(c + r * s * 0.165), tuple(c + r * s * 0.222)], 0.032, segs=8)
    yr = Vector((r.x, 0, r.z)).normalized(); yu = Vector((0, 1, 0)); yf = yr.cross(yu)
    yrot = rotm(yr, yu, yf); ytop = Vector(top)
    h = ytop.y - 0.05 - c.y
    for s in (-1, 1):
        abox('steel', tuple(c + yr * s * 0.205 + yu * (h / 2 - 0.02)), (0.016, h + 0.04, 0.055), bevel=0.004, rot=yrot)
    abox('steel', tuple(Vector((c.x, ytop.y - 0.065, c.z))), (0.43, 0.03, 0.06), bevel=0.006, rot=yrot)
    abar('steel', [(c.x, ytop.y - 0.05, c.z), (c.x, ytop.y + 0.004, c.z)], [0.028, 0.022], segs=10)
    return c + f * (LENS_AT + 0.002)
# the side floods, in the order the level makes their lights (side -1 first, then z)
FL_WALK = X1 - 0.38
FLOODS = [((s * (FL_WALK - 0.4), EAVE - 1.0, z), (s * (FL_WALK + 2.0), 0.5, z + 0.2)) for s in (-1, 1) for z in (1.4, 9.4)]
BOOM_Y = 5.83                    # the boom's middle (it is 0.1 high, 0.08 wide)
ST_X = DECK_X - 0.07             # the stanchion's middle, just in front of the deck's edge channel
for i, (L0, aim) in enumerate(FLOODS):
    sx = math.copysign(1, L0[0]); X = lambda x: sx * x; zf = L0[2]
    _, _, f = frame_of(Vector(aim) - Vector(L0))
    c = Vector(L0) - f * (LENS_AT + 0.002)
    tip = abs(c.x) - 0.12
    lens = lamp_head(c, aim, (c.x, BOOM_Y - 0.05, c.z))
    marks['flood%d' % i] = tuple(round(v, 3) for v in lens)
    # the clamp round the boom over the yoke's pivot, and its two bolts
    abox('steel_dark', (c.x, BOOM_Y, c.z), (0.1, 0.13, 0.11), bevel=0.01)
    for dz in (-1, 1): hexbolt('steel', (c.x, BOOM_Y + 0.02, c.z + dz * 0.055), (0, 0, dz), 0.014, 0.02)
    # the outrigger: a stanchion bolted to the deck's edge channel and clamped to the top rail, the boom, a knee brace
    abox('steel', (X(ST_X), (4.12 + 5.95) / 2, zf), (0.1, 5.95 - 4.12, 0.1), bevel=0.008)
    abox('steel', (X(ST_X), 5.96, zf), (0.13, 0.02, 0.13), bevel=0.0)
    abox('steel_dark', (X(DECK_X - 0.008), 4.34, zf), (0.026, 0.4, 0.2), bevel=0.006)                 # the bolting plate
    for y in (4.22, 4.46):
        for dz in ((-0.065, 0.065) if y < 4.3 else (0.065, -0.065))[:1]: hexbolt('steel', (X(DECK_X - 0.021), y, zf + dz), (-sx, 0, 0), 0.016, 0.02)
    abox('steel_dark', (X(DECK_X + 0.0), DECK_Y + 1.05, zf), (0.13, 0.07, 0.05), bevel=0.008)         # the strap to the top rail
    x0, x1 = tip, ST_X + 0.03
    abox('steel', (X((x0 + x1) / 2), BOOM_Y, zf), (x1 - x0, 0.1, 0.08), bevel=0.008)
    abox('steel_dark', (X(x0 - 0.006), BOOM_Y, zf), (0.012, 0.12, 0.1), bevel=0.0)                   # the boom's end cap
    abar('steel', [(X(ST_X - 0.05), 4.78, zf), (X(9.25), BOOM_Y - 0.05, zf)], 0.024, segs=8)
    for (bx, by) in ((ST_X - 0.06, 4.8), (9.28, BOOM_Y - 0.058)):
        abox('steel_dark', (X(bx), by, zf), (0.05, 0.03, 0.07), bevel=0.0)
    # its cable: out of the housing's back, over to the boom, along it, down the stanchion and out under the deck to the tray
    zc_ = zf + 0.06
    back = c - f * 0.11
    path = fillet([tuple(back), (back.x, BOOM_Y - 0.09, back.z + 0.03), (X(tip + 0.12), BOOM_Y - 0.03, zc_), (X(ST_X - 0.06), BOOM_Y - 0.03, zc_),
                   (X(ST_X - 0.06), 4.3, zc_), (X(ST_X), 4.1, zc_), (X(11.08), 4.1, zc_), (X(11.17), 4.006, zc_), (X(11.17), 4.006, zc_ + 0.5)], 0.06, n=1)
    abar('cable', path, 0.011, segs=5)
# the twin-head work light over the door end: two heads under a bar hung on drop rods from a channel under the purlin
DL_C, DL_AIM = Vector((0.0, 4.3, 13.6)), Vector((0.0, 1.0, 6.0))
_, _, f = frame_of(DL_AIM - DL_C)
BAR_Y = DL_C.y - f.y * (LENS_AT + 0.002) + 0.32       # the bar's middle
BAR_Z = DL_C.z - f.z * (LENS_AT + 0.002)
lenses = []
for s in (-1, 1):
    c = Vector((s * 0.3, DL_C.y, DL_C.z)) - f * (LENS_AT + 0.002)
    lenses.append(lamp_head(c, (s * 0.1, DL_AIM.y, DL_AIM.z), (c.x, BAR_Y - 0.05, c.z)))
marks['doorlamp'] = tuple(round(v, 3) for v in (lenses[0] + lenses[1]) / 2)
abox('steel', (0, BAR_Y, BAR_Z), (1.44, 0.1, 0.08), bevel=0.008)
for s in (-1, 1): abox('steel_dark', (s * 0.726, BAR_Y, BAR_Z), (0.012, 0.12, 0.1), bevel=0.003)
abox('steel_dark', (0, BAR_Y + 0.02, BAR_Z + 0.07), (0.2, 0.14, 0.07), bevel=0.012)                       # the junction box
ROD_TOP = CEIL - 0.26 - 0.08
abox('steel_dark', (0, ROD_TOP + 0.045, BAR_Z), (1.6, 0.09, 0.06), bevel=0.006)                         # the channel
for s in (-1, 1):
    x = s * 0.64
    abar('steel', [(x, BAR_Y - 0.06, BAR_Z), (x, ROD_TOP + 0.02, BAR_Z)], 0.011, segs=6)
    for y in (BAR_Y - 0.065, BAR_Y + 0.065, ROD_TOP - 0.005):
        abar('steel_dark', [(x, y - 0.012, BAR_Z), (x, y + 0.012, BAR_Z)], 0.022, segs=6)              # nuts
    hexbolt('steel', (s * 0.3, ROD_TOP + 0.09, BAR_Z), (0, 1, 0), 0.02, 0.02)
for s in (-1, 1):
    back = Vector((s * 0.3, DL_C.y, DL_C.z)) - f * 0.18
    abar('cable', fillet([tuple(back), (s * 0.3, BAR_Y - 0.08, BAR_Z + 0.1), (s * 0.06, BAR_Y - 0.03, BAR_Z + 0.105)], 0.06, n=2), 0.01, segs=5)
abar('cable', fillet([(0.04, BAR_Y + 0.09, BAR_Z + 0.07), (0.04, BAR_Y + 0.2, BAR_Z + 0.07), (0.6, BAR_Y + 0.3, BAR_Z + 0.035), (0.6, ROD_TOP - 0.03, BAR_Z + 0.035),
                      (0.12, ROD_TOP + 0.0, BAR_Z + 0.04), (0.12, ROD_TOP + 0.0, rib_z(15.6) - RIB_W / 2 + 0.03)], 0.08, n=2), 0.013, segs=5)

# =====================================================================================================================
# the crane: a runway beam along each side wall on brackets off the ribs, a double-girder bridge across the hall over
# the back zone, an underslung trolley on it, and the hook block hanging from that (an object of its own: it may sway)
RUN_Y = 6.4
for sx in (-1, 1):
    X = lambda x: sx * x
    za, zb = rib_z(ZB) + RIB_W / 2 - 0.05, rib_z(15.6) - RIB_W / 2 + 0.05
    abox('steel', (X(RUN_X), RUN_Y + 0.02, (za + zb) / 2), (0.34, 0.04, zb - za), bevel=0.004)
    abox('steel', (X(RUN_X), RUN_Y + 0.25, (za + zb) / 2), (0.03, 0.42, zb - za), bevel=0.0)
    abox('steel', (X(RUN_X), RUN_Y + 0.48, (za + zb) / 2), (0.34, 0.04, zb - za), bevel=0.004)
    abox('steel_dark', (X(RUN_X), RUN_Y + 0.53, (za + zb) / 2), (0.07, 0.06, zb - za), bevel=0.006)
    for z in RIBS:
        zc = rib_z(z)
        poly = [(WX - RIB_D, RUN_Y - 0.45), (WX - RIB_D, RUN_Y), (RUN_X - 0.2, RUN_Y), (RUN_X - 0.2, RUN_Y - 0.1)]
        aprism('steel', [(X(x), y) for (x, y) in (poly if sx > 0 else list(reversed(poly)))], zc - 0.1, zc + 0.1)
        for dz in (-0.12, 0.12): hexbolt('steel', (X(RUN_X + 0.12), RUN_Y + 0.04, zc + dz), (0, 1, 0), 0.02, 0.025)
    for z in (za + 0.15, zb - 0.15):
        abox('hazard', (X(RUN_X), RUN_Y + 0.7, z), (0.3, 0.3, 0.2), bevel=0.02)                 # the end stops
# the bridge: two box girders on end trucks
GZ = (BRIDGE_Z - 0.5, BRIDGE_Z + 0.5)
GY0, GY1 = 7.0, 7.8
for gz in GZ:
    abox('crane', (0, (GY0 + GY1) / 2, gz), (2 * RUN_X + 0.3, GY1 - GY0, 0.3), bevel=0.02, segs=2)
    for i in range(1, 26):
        x = -RUN_X + 2 * RUN_X * i / 26
        for side in (-1, 1): abox('crane', (x, (GY0 + GY1) / 2, gz + side * 0.16), (0.05, GY1 - GY0 - 0.06, 0.03), bevel=0.006)
    abox('steel', (0, GY0 - 0.015, gz), (2 * RUN_X - 0.2, 0.03, 0.44), bevel=0.004)                   # the flange the trolley runs on
    abox('steel', (0, GY1 + 0.03, gz), (2 * RUN_X + 0.3, 0.05, 0.36), bevel=0.006)
for sx in (-1, 1):
    abox('crane', (sx * RUN_X, RUN_Y + 0.85, BRIDGE_Z), (0.4, 0.55, 2.8), bevel=0.03, segs=2)
    abox('hazard', (sx * RUN_X, RUN_Y + 0.85, BRIDGE_Z - 1.43), (0.36, 0.4, 0.06), bevel=0.01)
    abox('hazard', (sx * RUN_X, RUN_Y + 0.85, BRIDGE_Z + 1.43), (0.36, 0.4, 0.06), bevel=0.01)
    for dz in (-1.0, 1.0):
        abar('steel_dark', [(sx * (RUN_X - 0.22), RUN_Y + 0.72, BRIDGE_Z + dz), (sx * (RUN_X + 0.22), RUN_Y + 0.72, BRIDGE_Z + dz)], 0.15, segs=16)
        abar('chrome', [(sx * (RUN_X - 0.26), RUN_Y + 0.72, BRIDGE_Z + dz), (sx * (RUN_X + 0.26), RUN_Y + 0.72, BRIDGE_Z + dz)], 0.03, segs=8)
    abox('steel_dark', (sx * (RUN_X - 0.4), RUN_Y + 1.0, BRIDGE_Z + 0.9), (0.35, 0.3, 0.45), bevel=0.02)        # the travel motor
# the trolley: two side frames hanging from wheels on the girders' bottom flanges, a hoist drum between them, a motor
TY0 = 6.35                       # its underside: the hook hangs from here
TX = TROLLEY_X
for sx in (-1, 1):
    x = TX + sx * 0.5
    abox('crane', (x, TY0 + 0.27, BRIDGE_Z), (0.06, 0.54, 1.3), bevel=0.015)
    for gz in GZ:
        abox('crane', (x, TY0 + 0.6, gz), (0.06, 0.2, 0.22), bevel=0.01)
        abar('steel_dark', [(x - sx * 0.02, GY0 - 0.05, gz - 0.1), (x - sx * 0.02, GY0 - 0.05, gz + 0.1)], 0.055, segs=12)
abox('crane', (TX, TY0 + 0.03, BRIDGE_Z), (1.06, 0.06, 1.3), bevel=0.015)
abar('steel_dark', [(TX - 0.44, TY0 + 0.3, BRIDGE_Z), (TX + 0.44, TY0 + 0.3, BRIDGE_Z)], 0.17, segs=20)                  # the drum
for k in range(9):
    x = TX - 0.4 + k * 0.1
    abar('chain', [(x, TY0 + 0.3 + 0.175 * math.sin(a), BRIDGE_Z + 0.175 * math.cos(a)) for a in [2 * math.pi * j / 12 for j in range(13)]], 0.012, segs=5, caps=(False, False))
abar('chrome', [(TX - 0.62, TY0 + 0.3, BRIDGE_Z), (TX + 0.62, TY0 + 0.3, BRIDGE_Z)], 0.035, segs=10)
abox('crane', (TX + 0.78, TY0 + 0.3, BRIDGE_Z + 0.2), (0.4, 0.38, 0.55), bevel=0.03, segs=2)
abox('steel_dark', (TX - 0.72, TY0 + 0.3, BRIDGE_Z), (0.2, 0.34, 0.4), bevel=0.02)
abox('hazard', (TX, TY0 + 0.03, BRIDGE_Z - 0.66), (1.06, 0.08, 0.03), bevel=0.0)
marks['hook'] = (TX, TY0, BRIDGE_Z)
# the hook block (one object, three materials, its origin at the trolley's underside so that it can swing from there)
def hook_block():
    pivot = Vector((TX, TY0, BRIDGE_Z))
    parts = {}
    def bmf(m):
        if m not in parts: parts[m] = bmesh.new()
        return parts[m]
    BY = 5.25                                                       # the block's middle
    for dx in (-0.07, 0.07):
        sweep(bmf('chain'), [(TX + dx, TY0 - 0.01, BRIDGE_Z), (TX + dx, BY + 0.14, BRIDGE_Z)], 0.011, 8)
    box(None, None, (TX, BY, BRIDGE_Z), (0.3, 0.38, 0.12), bevel=0.03, segs=2, into=bmf('crane'))
    for dz in (-0.075, 0.075):
        box(None, None, (TX, BY, BRIDGE_Z + dz), (0.34, 0.3, 0.03), bevel=0.012, into=bmf('crane'))
    for dx in (-0.09, 0.09):
        sweep(bmf('steel'), [(TX + dx, BY + 0.08, BRIDGE_Z - 0.11), (TX + dx, BY + 0.08, BRIDGE_Z + 0.11)], 0.03, 8)
    box(None, None, (TX, BY - 0.13, BRIDGE_Z + 0.091), (0.22, 0.07, 0.006), bevel=0.0, into=bmf('hazard'))
    sweep(bmf('steel'), [(TX, BY - 0.19, BRIDGE_Z), (TX, BY - 0.24, BRIDGE_Z), (TX, BY - 0.3, BRIDGE_Z)], [0.05, 0.05, 0.035], 12)     # the swivel
    # the hook: a bar tapering along a J
    cx, cy, r = TX + 0.085, 4.66, 0.085
    path = [(TX, BY - 0.3, BRIDGE_Z), (TX, cy + 0.06, BRIDGE_Z)] + [(cx + r * math.cos(math.radians(a)), cy + r * math.sin(math.radians(a)), BRIDGE_Z) for a in range(180, 395, 15)]
    rr = [0.034 - 0.022 * i / (len(path) - 1) for i in range(len(path))]
    sweep(bmf('chain'), path, rr, 10)
    objs = []
    me = bpy.data.meshes.new('hook_block'); big = bmesh.new()
    for k, (m, b) in enumerate(parts.items()):
        b.normal_update(); uv_box(b)
        for f_ in b.faces: f_.material_index = k
        tmp = bpy.data.meshes.new('tmp'); b.to_mesh(tmp); big.from_mesh(tmp); bpy.data.meshes.remove(tmp); b.free()
    big.to_mesh(me); big.free()
    for m in parts: me.materials.append(mat(m))
    me.transform(Matrix.Translation(-B(*pivot)))
    for p in me.polygons: p.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(40))
    ob = bpy.data.objects.new('hook_block', me); COL.objects.link(ob); ob.location = B(*pivot)
hook_block()

# =====================================================================================================================
# pipes along the side walls (flanged every few metres, clipped to the ribs), drops with valves, brass lines, the big
# vents, ducts under the roof, cables
PIPE_X = WX - 0.7
RUNS = [(0.7, 0.14, 'pipe'), (1.1, 0.09, 'pipe'), (5.75, 0.1, 'pipe'), (3.75, 0.045, 'brass'), (3.9, 0.035, 'brass')]
def flanges(m, path, r, every=3.0):
    """Flanges along a straight run every so often."""
    a, b = Vector(path[0]), Vector(path[-1]); d = (b - a); L_ = d.length; d /= L_
    t = every * 0.5
    while t < L_ - 0.3:
        p = a + d * t
        if not any(abs(p.z - rib_z(r_)) < 0.4 for r_ in RIBS):
            abar(m, [tuple(p - d * 0.035), tuple(p + d * 0.035)], r + 0.035, segs=14)
        t += every
for sx in (-1, 1):
    X = lambda x: sx * x
    for (y, r, m) in RUNS:
        x = PIPE_X + (0.08 if m == 'brass' else 0.0)
        if y == 0.7:      # rises out of the floor by the window, turns along the window wall, then down the hall
            path = fillet([(X(10.6), -0.05, ZB + 0.17), (X(10.6), y, ZB + 0.17), (X(x), y, ZB + 0.17), (X(x), y, Z1 + 0.05)], 0.3)
        elif y == 1.1:
            path = fillet([(X(9.75), -0.05, ZB + 0.12), (X(9.75), y, ZB + 0.12), (X(x), y, ZB + 0.12), (X(x), y, Z1 + 0.05)], 0.25)
        else:
            path = [(X(x), y, ZB - 0.05), (X(x), y, Z1 + 0.05)]
        abar(m, path, r, segs=14 if r > 0.06 else 8)
        flanges(m, [path[-2] if len(path) > 2 else path[0], path[-1]], r)
        for z in RIBS[1:-1]:                       # a clip round it at each rib, and a bracket to the column
            zc = rib_z(z) + RIB_W / 2 + 0.12
            abar('steel_dark', [(X(x), y, zc - 0.025), (X(x), y, zc + 0.025)], r + 0.015, segs=12)
            abox('steel_dark', (X((x + WX - RIB_D) / 2 + 0.02), y, zc - 0.12), (WX - RIB_D - x + 0.04, 0.04, 0.27), bevel=0.0)
    for (x, ) in ((10.6, ), (9.75, )):
        abar('pipe', [(X(x), -0.02, ZB + 0.17 if x == 10.6 else ZB + 0.12), (X(x), 0.04, ZB + 0.17 if x == 10.6 else ZB + 0.12)], 0.2 if x == 10.6 else 0.14, segs=14)
# drops off the high pipe, through the catwalk, down to valves near the floor
DROPS = [(-1, 0.6), (1, 7.3), (1, 13.0)]
for k, (sx, z) in enumerate(DROPS):
    x0 = sx * PIPE_X; x1 = sx * (PIPE_X - 0.42)
    path = fillet([(x0, 5.75, z), (x1, 5.75, z), (x1, 0.4, z), (x1 + sx * 0.42, 0.4, z), (x1 + sx * 0.42, 0.25, z)], 0.22)
    abar('pipe', path, 0.08, segs=12)
    abar('cast', [(x0, 5.75, z - 0.14), (x0, 5.75, z + 0.14)], 0.13, segs=14)                 # the tee
    for y in (4.9, 3.0):
        abar('cast', [(x1, y - 0.035, z), (x1, y + 0.035, z)], 0.115, segs=14)
    vy = 1.55
    abar('cast', [(x1, vy - 0.2, z), (x1, vy - 0.16, z), (x1, vy - 0.12, z), (x1, vy + 0.12, z), (x1, vy + 0.16, z), (x1, vy + 0.2, z)], [0.115, 0.115, 0.13, 0.13, 0.115, 0.115], segs=14)
    abar('steel', [(x1, vy, z), (x1 - sx * 0.38, vy, z)], 0.025, segs=8)
    abar('pipe', [(x1 - sx * 0.12, vy, z), (x1 - sx * 0.2, vy, z)], 0.06, segs=10)
    wx_ = x1 - sx * 0.36
    abar('brass', [(wx_, vy + 0.15 * math.cos(a), z + 0.15 * math.sin(a)) for a in [2 * math.pi * j / 24 for j in range(25)]], 0.016, segs=8, caps=(False, False))
    for a in (0.3, 0.3 + 2.094, 0.3 + 4.189):
        abar('brass', [(wx_, vy, z), (wx_, vy + 0.15 * math.cos(a), z + 0.15 * math.sin(a))], 0.01, segs=6)
    abar('brass', [(wx_ + sx * 0.02, vy, z), (wx_ - sx * 0.02, vy, z)], 0.03, segs=8)
    abox('steel_dark', (sx * (WX - 0.12), 2.4, z), (0.2, 0.4, 0.3), bevel=0.02)           # a junction box beside it
    abar('cable', fillet([(sx * (WX - 0.12), 2.2, z + 0.08), (sx * (WX - 0.12), 1.4, z + 0.08), (sx * (WX - 0.12), 1.4 - 0.3, z + 0.5), (sx * (WX - 0.12), 0.0, z + 0.5)], 0.12), 0.015, segs=6)
# vents high on the side walls behind the hoop: a frame, louvres, a dark throat
for i, sx in enumerate((-1, 1)):
    x = sx * (WX - 0.1); vz, vy = -5.5, 5.0
    for (c, s) in (((x, vy + 0.6, vz), (0.24, 0.12, 1.8)), ((x, vy - 0.6, vz), (0.24, 0.12, 1.8)), ((x, vy, vz - 0.85), (0.24, 1.32, 0.1)), ((x, vy, vz + 0.85), (0.24, 1.32, 0.1))):
        abox('steel_dark', c, s, bevel=0.02)
    abox('steel_dark', (sx * (WX - 0.01), vy, vz), (0.02, 1.1, 1.6), bevel=0.0)
    for k in range(8):
        y = vy - 0.48 + k * 0.137
        abox('steel_dark', (sx * (WX - 0.12), y, vz), (0.16, 0.02, 1.6), bevel=0.0, rot=Matrix.Rotation(sx * math.radians(-35), 4, 'Y'))
    for yy in (vy - 0.6, vy + 0.6):
        for zz in (vz - 0.85, vz + 0.85): hexbolt('steel', (sx * (WX - 0.22), yy, zz), (-sx, 0, 0), 0.02, 0.025)
    marks['vent%d' % i] = (sx * 11.8, vy, vz)
# ducts: two square ones high along the hall, inside the ribs, a round one along the middle, hung from the roof
duct = bmesh.new()
for sx in (-1, 1):
    x = sx * 8.25; y = 8.65
    box(None, None, (x, y, (ZB + Z1) / 2), (0.85, 0.65, Z1 - ZB), bevel=0.03, segs=1, into=duct)
    z = ZB + 1.2
    while z < Z1 - 0.5:
        box(None, None, (x, y, z), (0.93, 0.73, 0.08), bevel=0.012, into=duct); z += 2.4
    for z in RIBS[1:]:
        box(None, None, (x, y + 0.6, rib_z(z) + 0.4), (0.04, 0.6, 0.04), bevel=0.0, into=duct)
sweep(duct, [(0, 9.45, ZB), (0, 9.45, Z1)], 0.34, 24)
z = ZB + 1.0
while z < Z1 - 0.3:
    sweep(duct, [(0, 9.45, z - 0.04), (0, 9.45, z + 0.04)], 0.37, 24); z += 2.0
duct.normal_update(); uv_box(duct); finish('duct', 'duct', duct, sharp=40)
# cables: catenaries slung across the top of the window from the first rib, and down the second rib's columns
def catenary(a, b, sag, n=28):
    a, b = Vector(a), Vector(b); pts = []
    for i in range(n + 1):
        t = i / n; p = a.lerp(b, t); p.y -= sag * 4 * t * (1 - t); pts.append(tuple(p))
    return pts
zc = rib_z(ZB) + RIB_W / 2 + 0.06
abar('cable', catenary((-7.6, CEIL - RIB_D - 0.05, zc), (-1.2, CEIL - RIB_D - 0.05, zc + 0.1), 1.9), 0.03, segs=7)
abar('cable_red', catenary((-6.6, CEIL - RIB_D - 0.05, zc + 0.05), (2.4, CEIL - RIB_D - 0.05, zc + 0.1), 2.5), 0.024, segs=7)
abar('cable', catenary((1.0, CEIL - RIB_D - 0.05, zc + 0.12), (8.3, 9.3, zc + 0.15), 1.6), 0.035, segs=7)
abar('cable', catenary((3.5, CEIL - RIB_D - 0.05, zc + 0.2), (9.6, 8.1, zc + 0.1), 0.9), 0.02, segs=7)
abar('cable_red', catenary((-9.4, 8.2, zc + 0.08), (-4.0, CEIL - RIB_D - 0.05, zc + 0.15), 1.0), 0.02, segs=7)
for sx in (-1, 1):
    zz = rib_z(-3.2) + RIB_W / 2 + 0.05
    pts = [(sx * 2.0, CEIL - RIB_D - 0.06, zz), (sx * TOPC[0], CEIL - RIB_D - 0.06, zz), (sx * (KNEE[0] - 0.06), KNEE[1] - 0.02, zz), (sx * (KNEE[0] - 0.06), 2.6, zz)]
    for k, dz in enumerate((0.0, 0.05)):
        abar('cable' if k == 0 else 'cable_red', fillet([(p[0], p[1], p[2] + dz) for p in pts], 0.3), 0.02, segs=6)
    for y in (3.8, 5.0, 7.2):
        abox('steel_dark', (sx * (KNEE[0] - 0.06), y, zz + 0.025), (0.06, 0.05, 0.1), bevel=0.0)
    abox('steel_dark', (sx * (KNEE[0] - 0.1), 2.45, zz + 0.05), (0.18, 0.3, 0.16), bevel=0.02)

# =====================================================================================================================
# the garden in the left strip: grow lights hung under the catwalk over the plant racks (the racks are props)
RACKS = [3.4, 6.45, 9.5]
RACK_X = -10.7
grow = []
for zc in RACKS:
    for dx in (-0.2, 0.2):
        x = RACK_X + dx
        sweep(acc('grow'), [(x, 2.78, zc - 1.25), (x, 2.78, zc + 1.25)], 0.024, 10)
        abox('steel_dark', (x, 2.84, zc), (0.12, 0.04, 2.6), bevel=0.01)
        for dz in (-1.0, 1.0): abar('steel', [(x, 2.86, zc + dz), (x, DECK_Y - 0.25, zc + dz)], 0.007, segs=5)
        marks['grow%d' % len(grow)] = (x, 2.78, zc); grow.append(1)

# =====================================================================================================================
# the signs: small square plates at eye height, each its own picture (the module draws a pictogram on each)
SIGNS = [((-10.6, 1.8, ZB + 0.015), (1, 0, 0)), ((10.6, 1.8, ZB + 0.015), (1, 0, 0))]
for z in (-3.2, 11.2):
    for sx in (-1, 1): SIGNS.append(((sx * (WX - RIB_D - 0.015), 1.8, rib_z(z)), (0, 0, sx)))
SIGNS.append(((WX - RIB_D - 0.015, 1.8, rib_z(1.6)), (0, 0, 1)))
SIGNS.append(((-(DOOR_W + 0.3), 2.4, Z1 - 0.315), (-1, 0, 0)))
SIGNS.append(((-(WX - RIB_D - 0.015), 2.3, rib_z(6.4)), (0, 0, -1)))
SIGNS.append(((DOOR_W + 0.3, 2.4, Z1 - 0.315), (-1, 0, 0)))
sg = bmesh.new()
for (c, u) in SIGNS:
    c = Vector(c); u = Vector(u); v = Vector((0, 1, 0)); n = u.cross(v)
    sheet(sg, tuple(c - u * 0.21 - v * 0.21 + n * 0.012), tuple(u * 0.42), tuple(v * 0.42), 1, 1, unit=True)
    abox('steel_dark', tuple(c + n * 0.004), (abs(u.x) * 0.46 + abs(n.x) * 0.008, 0.46, abs(u.z) * 0.46 + abs(n.z) * 0.008), bevel=0.0)
sg.normal_update(); finish('signs', 'sign', sg, smooth=False)

# =====================================================================================================================
# the banners hung from the top beam of the rib at z = 1.6: cloth, cut fine so that the module can sway it
BAN_Z = rib_z(1.6) + RIB_W / 2 + 0.06
for i, x in enumerate((-6.9, -2.3, 2.3, 6.9)):
    w, h, top = 1.3, 3.4, 9.7
    flat('banner_%d' % i, 'banner', (x - w / 2, top - h, BAN_Z), (w, 0, 0), (0, h, 0), 6, 14)
    abar('steel', [(x - w / 2 - 0.06, top + 0.01, BAN_Z), (x + w / 2 + 0.06, top + 0.01, BAN_Z)], 0.02, segs=8)
    for dx in (-0.5, 0.5):
        abar('chain', [(x + dx, top + 0.02, BAN_Z), (x + dx, CEIL - RIB_D, BAN_Z - 0.03)], 0.007, segs=5)

# =====================================================================================================================
# the hoop: a square steel mast in fat yellow pads on a bolted foot, a tapering orange box truss out to the board, a
# hydraulic ram under it, stays from the mast head to the board's top corners, a beacon on top; on the board, brass
# gussets and a ring of marquee bulbs
MAST_TOP = 4.3
PADS = [(0.32 + i * 0.58, 0.32 + i * 0.58 + 0.52) for i in range(3)]
ARM_Z0, ARM_Z1 = PZ - 0.02, BOARD_Z - BOARD_D - 0.11         # the arm, from the mast to the collar behind the board
def arm_top(z): return NECK_Y + 0.3 + (0.14 - 0.3) * (z - ARM_Z0) / (ARM_Z1 - ARM_Z0)
def arm_bot(z): return NECK_Y - 0.3 - (0.14 - 0.3) * (z - ARM_Z0) / (ARM_Z1 - ARM_Z0)
RAM_A = (0.0, 2.35, PZ + 0.19)
RAM_ZB = ARM_Z0 + (ARM_Z1 - ARM_Z0) * 0.72
RAM_B = (0.0, arm_bot(RAM_ZB) - 0.08, RAM_ZB)
LAMPS_N = 30

def station_pole(m):
    parts = {}
    def P(k):
        if k not in parts: parts[k] = bmesh.new()
        return parts[k]
    st, dk = P('hoop_steel'), P('hoop_dark')
    # the foot: a plate with eight bolts, a tapered plinth, four fins, a hazard collar
    box(None, None, (0, 0.025, PZ), (1.2, 0.05, 1.2), bevel=0.01, segs=2, into=st)
    made = bmesh.ops.create_cube(st, size=1.0)['verts']
    for v in made:
        k = 0.36 / 0.7 if v.co.z > 0 else 1.0
        v.co = Vector((v.co.x * 0.7 * k, v.co.y * 0.7 * k, v.co.z * 0.17))
    bmesh.ops.translate(st, vec=B(0, 0.05 + 0.085, PZ), verts=made)
    for (ax, sgn) in (('x', 1), ('x', -1), ('z', 1), ('z', -1)):
        tri = [(0.17, 0.05), (0.56, 0.05), (0.56, 0.09), (0.17, 0.34)]
        if ax == 'x': prism(st, [(sgn * a, y) for (a, y) in (tri if sgn > 0 else list(reversed(tri)))], PZ - 0.018, PZ + 0.018, 'z')
        else: prism(st, [(PZ + sgn * a, y) for (a, y) in (tri if sgn > 0 else list(reversed(tri)))], -0.018, 0.018, 'x')
    for (bx, bz) in [(sx * 0.47, sz * 0.25) for sx in (-1, 1) for sz in (-1, 1)] + [(sx * 0.25, sz * 0.47) for sx in (-1, 1) for sz in (-1, 1)]:
        sweep(st, [(bx, 0.046, PZ + bz), (bx, 0.07, PZ + bz), (bx, 0.09, PZ + bz)], [0.04, 0.04, 0.03], 6)
        sweep(st, [(bx, 0.09, PZ + bz), (bx, 0.115, PZ + bz)], [0.016, 0.012], 8)
    box(None, None, (0, 0.27, PZ), (0.36, 0.1, 0.36), bevel=0.012, segs=2, into=P('hoop_hazard'))
    # the mast
    box(None, None, (0, (0.2 + MAST_TOP) / 2, PZ), (0.2, MAST_TOP - 0.2, 0.2), bevel=0.016, segs=2, into=st)
    # the pads, each cinched by two straps with buckles; a steel band between them
    for (y0, y1) in PADS:
        box(None, None, (0, (y0 + y1) / 2, PZ), (0.44, y1 - y0, 0.44), bevel=0.075, segs=3, into=P('hoop_padding'))
        for y in (y0 + 0.12, y1 - 0.12):
            box(None, None, (0, y, PZ), (0.448, 0.045, 0.448), bevel=0.012, segs=1, into=dk)
            box(None, None, (0.06, y, PZ + 0.228), (0.075, 0.07, 0.016), bevel=0.004, into=dk)
            box(None, None, (0.06, y, PZ + 0.237), (0.035, 0.03, 0.006), bevel=0.0, into=st)
    for y in [PADS[0][1] + 0.03, PADS[1][1] + 0.03, PADS[2][1] + 0.025]:
        box(None, None, (0, y, PZ), (0.27, 0.05, 0.27), bevel=0.008, into=st)
    # the sleeve the arm is clamped to, its bolts
    box(None, None, (0, NECK_Y, PZ), (0.27, 0.76, 0.27), bevel=0.014, segs=2, into=P('hoop_crane'))
    for y in (NECK_Y - 0.28, NECK_Y + 0.28):
        for sx in (-1, 1):
            sweep(st, [(sx * 0.135, y, PZ - 0.07), (sx * 0.15, y, PZ - 0.07), (sx * 0.16, y, PZ - 0.07)], [0.022, 0.022, 0.015], 6)
            sweep(st, [(sx * 0.135, y, PZ + 0.07), (sx * 0.15, y, PZ + 0.07), (sx * 0.16, y, PZ + 0.07)], [0.022, 0.022, 0.015], 6)
    # the arm: a box truss, chords in the planes x = +-0.1, verticals and diagonals between them, ties across
    cr = P('hoop_crane')
    zs = [ARM_Z0 + (ARM_Z1 - ARM_Z0) * k / 4 for k in range(5)]
    for sx in (-0.1, 0.1):
        for f_ in (arm_top, arm_bot):
            c, s, r = member((sx, f_(ARM_Z0), ARM_Z0 + 0.12), (sx, f_(ARM_Z1), ARM_Z1), 0.05); box(None, None, c, s, bevel=0.008, rot=r, into=cr)
        for k, z in enumerate(zs[1:], 1):
            box(None, None, (sx, (arm_top(z) + arm_bot(z)) / 2, z), (0.04, arm_top(z) - arm_bot(z), 0.04), bevel=0.006, into=cr)
            za_ = zs[k - 1] + (0.14 if k == 1 else 0.0)
            p, q = ((sx, arm_bot(za_), za_), (sx, arm_top(z), z)) if k % 2 else ((sx, arm_top(za_), za_), (sx, arm_bot(z), z))
            c, s, r = member(p, q, 0.035); box(None, None, c, s, bevel=0.005, rot=r, into=cr)
    for z in zs[1:]:
        for f_ in (arm_top, arm_bot):
            box(None, None, (0, f_(z), z), (0.24, 0.035, 0.035), bevel=0.005, into=cr)
    for k in range(1, 4):
        z = (zs[k] + zs[k + 1]) / 2
        c, s, r = member((-0.1, arm_top(z), zs[k]), (0.1, arm_top(z), zs[k + 1]), 0.025); box(None, None, c, s, bevel=0.0, rot=r, into=cr)
    for sx in (-0.1, 0.1):                          # gusset plates where the chords meet the sleeve, and bolts
        for f_, sgn in ((arm_top, 1), (arm_bot, -1)):
            tri = [(ARM_Z0 + 0.13, f_(ARM_Z0) - sgn * 0.02), (ARM_Z0 + 0.4, f_(ARM_Z0 + 0.4)), (ARM_Z0 + 0.13, f_(ARM_Z0) - sgn * 0.3)]
            if sgn < 0: tri = list(reversed(tri))
            prism(cr, tri, sx - 0.006, sx + 0.006, 'x')
    for sx in (-0.11, 0.11):
        for (z, y) in ((ARM_Z0 + 0.2, arm_top(ARM_Z0) - 0.1), (ARM_Z0 + 0.2, arm_bot(ARM_Z0) + 0.1)):
            sweep(st, [(sx, y, z), (sx + math.copysign(0.02, sx), y, z)], [0.02, 0.014], 6)
    # the ram: a clevis on the mast, a dark barrel, a chrome rod, pins, a hose looping to it
    ax = Vector(RAM_B) - Vector(RAM_A); Lr = ax.length; d = ax / Lr
    A = Vector(RAM_A); Bv = Vector(RAM_B)
    for sx in (-1, 1):
        box(None, None, (sx * 0.05, RAM_A[1], PZ + 0.1 + 0.07), (0.02, 0.2, 0.16), bevel=0.006, into=st)
        box(None, None, (sx * 0.05, RAM_B[1] + 0.07, RAM_B[2]), (0.02, 0.2, 0.12), bevel=0.006, into=st)
    sweep(st, [(-0.075, RAM_A[1], RAM_A[2]), (0.075, RAM_A[1], RAM_A[2])], 0.02, 10)
    sweep(st, [(-0.075, RAM_B[1], RAM_B[2]), (0.075, RAM_B[1], RAM_B[2])], 0.02, 10)
    box(None, None, (0, arm_bot(RAM_B[2]) - 0.01, RAM_B[2]), (0.24, 0.02, 0.16), bevel=0.004, into=st)
    pa = [A + d * t for t in (0.0, 0.03, 0.06, 0.08, Lr * 0.5, Lr * 0.5 + 0.02, Lr * 0.5 + 0.04)]
    sweep(dk, [tuple(p) for p in pa], [0.03, 0.03, 0.05, 0.055, 0.055, 0.05, 0.03], 16)
    sweep(P('hoop_chrome'), [tuple(A + d * (Lr * 0.5)), tuple(Bv - d * 0.05)], 0.024, 14)
    sweep(st, [tuple(Bv - d * 0.06), tuple(Bv - d * 0.03), tuple(Bv)], [0.03, 0.03, 0.03], 10)
    sweep(st, [tuple(A), tuple(A + d * 0.03)], [0.03, 0.03], 10)
    port = A + d * 0.12 + Vector((0.06, 0, 0))
    hose = fillet([tuple(port), tuple(port + Vector((0.06, -0.12, -0.02))), (0.13, 2.1, PZ + 0.08), (0.13, 2.08, PZ)], 0.06)
    sweep(P('hoop_cable'), hose, 0.014, 8)
    # the mast head: a cap platform, the beacon in a guard, a whip aerial
    box(None, None, (0, MAST_TOP + 0.015, PZ), (0.36, 0.03, 0.36), bevel=0.006, into=st)
    for (bx, bz) in [(sx * 0.14, sz * 0.14) for sx in (-1, 1) for sz in (-1, 1)]:
        sweep(st, [(bx, MAST_TOP + 0.03, PZ + bz), (bx, MAST_TOP + 0.045, PZ + bz)], [0.014, 0.01], 6)
    sweep(dk, [(0, MAST_TOP + 0.03, PZ), (0, MAST_TOP + 0.07, PZ)], [0.075, 0.075], 16)
    bp = lathe_path([(0.06, MAST_TOP + 0.07), (0.064, MAST_TOP + 0.11), (0.06, MAST_TOP + 0.15), (0.045, MAST_TOP + 0.18), (0.02, MAST_TOP + 0.195), (0.0, MAST_TOP + 0.198)], 0, PZ)
    sweep(P('hoop_beacon'), bp[0], bp[1], 16)
    for a in (0.6, 2.2, 3.8, 5.4):
        dd = Vector((math.cos(a), 0, math.sin(a)))
        sweep(dk, [(dd.x * 0.07, MAST_TOP + 0.07, PZ + dd.z * 0.07), (dd.x * 0.075, MAST_TOP + 0.15, PZ + dd.z * 0.075), (dd.x * 0.03, MAST_TOP + 0.215, PZ + dd.z * 0.03)], 0.006, 5)
    sweep(st, [(0.14, MAST_TOP + 0.03, PZ - 0.14), (0.14, MAST_TOP + 0.08, PZ - 0.14), (0.14, MAST_TOP + 0.9, PZ - 0.14), (0.14, MAST_TOP + 0.92, PZ - 0.14)], [0.018, 0.008, 0.004, 0.009], 6)
    # behind the board: the backing plate and the bar down to the rim's mount (fixed to the board), the collar the arm
    # ends in, a junction box, a cable back along the arm and down the mast
    zb = BOARD_Z - BOARD_D - 0.03
    mt = P('hoop_mount')
    box(None, None, (0, NECK_Y, zb), (BOARD_W + 0.02, 0.075, 0.05), bevel=0.008, into=mt)
    box(None, None, (0, (BOARD_Y0 + NECK_Y) / 2, zb), (0.075, NECK_Y - BOARD_Y0, 0.05), bevel=0.008, into=mt)
    box(None, None, (0, RIM_Y - 0.06, zb + 0.009), (0.34, 0.3, 0.04), bevel=0.008, into=mt)              # (proud of the bar behind it, not flush)
    box(None, None, (0, NECK_Y, zb - 0.033), (0.5, 0.42, 0.02), bevel=0.006, into=mt)              # (sunk 2 mm into the bar, not face to face)
    for (bx, by) in [(sx * 0.2, NECK_Y + sy * 0.16) for sx in (-1, 1) for sy in (-1, 1)]:
        sweep(mt, [(bx, by, zb - 0.045), (bx, by, zb - 0.06), (bx, by, zb - 0.07)], [0.02, 0.02, 0.014], 6)
    box(None, None, (0, NECK_Y, (ARM_Z1 + zb - 0.045) / 2), (0.3, 0.34, zb - 0.045 - ARM_Z1 + 0.02), bevel=0.01, into=P('hoop_collar'))
    jb = P('hoop_mount_box')
    box(None, None, (0.42, NECK_Y + 0.04, zb - 0.1), (0.2, 0.26, 0.11), bevel=0.012, into=jb)
    box(None, None, (0.42, NECK_Y + 0.04, zb - 0.158), (0.16, 0.2, 0.01), bevel=0.0, into=jb)
    cable = fillet([(0.42, NECK_Y - 0.09, zb - 0.1), (0.42, NECK_Y - 0.2, zb - 0.1), (0.15, arm_bot(ARM_Z1 - 0.1) - 0.04, ARM_Z1 - 0.1),
                    (0.15, arm_bot(zs[1]) - 0.04, zs[1]), (0.15, arm_bot(ARM_Z0 + 0.2) - 0.08, ARM_Z0 + 0.2), (0.15, NECK_Y - 0.5, PZ + 0.13), (0.125, PADS[2][1] + 0.08, PZ + 0.125)], 0.1)
    sweep(P('hoop_cable'), cable, 0.016, 8)
    for z in (zs[1], zs[2], zs[3]):
        box(None, None, (0.13, arm_bot(z) - 0.035, z), (0.06, 0.03, 0.03), bevel=0.0, into=dk)
    # the stays: tension rods from the mast head to the board frame's top corners, each with a turnbuckle (fixed to the board)
    br = P('hoop_braces')
    for sx in (-1, 1):
        a = Vector((sx * 0.08, MAST_TOP - 0.1, PZ + 0.1)); b = Vector((sx * (BOARD_W / 2 + 0.02), BOARD_Y0 + BOARD_H + 0.02, BOARD_Z - BOARD_D - 0.045))
        d = (b - a).normalized(); Lb = (b - a).length; mid = a + d * Lb * 0.45
        sweep(br, [tuple(a), tuple(mid - d * 0.12)], 0.011, 8)
        sweep(br, [tuple(mid - d * 0.12), tuple(mid - d * 0.1), tuple(mid - d * 0.08), tuple(mid + d * 0.08), tuple(mid + d * 0.1), tuple(mid + d * 0.12)], [0.012, 0.02, 0.022, 0.022, 0.02, 0.012], 8)
        sweep(br, [tuple(mid + d * 0.12), tuple(b)], 0.011, 8)
        box(None, None, tuple(b), (0.06, 0.06, 0.05), bevel=0.008, into=br)
        box(None, None, (sx * 0.08, MAST_TOP - 0.1, PZ + 0.1), (0.05, 0.08, 0.04), bevel=0.006, into=br)
    names = {'hoop_steel': 'steel', 'hoop_dark': 'steel_dark', 'hoop_hazard': 'hazard', 'hoop_padding': m['padding'], 'hoop_crane': 'crane',
             'hoop_chrome': 'chrome', 'hoop_cable': 'cable', 'hoop_beacon': 'beacon_amber', 'hoop_mount': 'steel', 'hoop_collar': 'steel',
             'hoop_mount_box': 'steel_dark', 'hoop_braces': 'steel'}
    for k, b in parts.items():
        b.normal_update(); uv_box(b)
        finish(k, names[k], b, sharp=40 if k != 'hoop_padding' else 70, weighted=k in ('hoop_steel', 'hoop_crane', 'hoop_mount', 'hoop_padding'))
    marks['hoop_beacon'] = (0.0, MAST_TOP + 0.13, PZ)
    # what of it the ball can hit
    solid_bar((0, 0, PZ), (0, PADS[2][1], PZ), 0.27, 'pad')
    solid_bar((0, PADS[2][1], PZ), (0, MAST_TOP + 0.2, PZ), 0.15, 'steel')
    solid_box(-0.13, NECK_Y - 0.31, PZ, 0.13, NECK_Y + 0.31, BOARD_Z - BOARD_D, 'steel')
    solid_bar(RAM_A, RAM_B, 0.06, 'steel')
    walk_round(0, PZ, 0.6)

# the board and the rim are Bay 07's own (the kit's are built, then taken away; its solids stay): a vitreous-enamel steel
# board, eggshell, its shooter's square and border line in signal orange (painted by the module, never laid on as faces),
# in a deep gunmetal frame with rounded corners; brass corner brackets and bolt heads; the marquee bulbs in brass sockets
# round the frame; ribs and the mount on its back. A breakaway rim: a plate bolted through the board, a hinge, a spring
# under a hood, the ring on a fork with struts, and under the ring a thin second ring with an eye for each chain.
# Nothing lies in another's plane: whatever meets another is sunk into it.
hoop(pole=station_pole, square=False, bolts=False, pad=False, framed=False, steel='steel', padding='padding', board='board_face', rim='rim_enamel', mount='steel')
for n_ in ('board', 'rim', 'rim_mount', 'rim_bolts', 'rim_struts', 'rim_hooks'):
    o_ = bpy.data.objects.get(n_)
    if o_ is not None: me_ = o_.data; bpy.data.objects.remove(o_); bpy.data.meshes.remove(me_)
BZ, W2, H2 = BOARD_Z, BOARD_W / 2, BOARD_H / 2
YC = BOARD_Y0 + H2
FR_R = 0.075                                                   # the frame's corner radius, on the board's edge

def rrect(hw, hh, r, n=6):
    """A rectangle's outline with its corners rounded (half its width, half its height, the radius), anticlockwise from its right."""
    pts = []
    for (cx, cy, a0) in ((hw - r, hh - r, 0), (-hw + r, hh - r, 90), (-hw + r, -hh + r, 180), (hw - r, -hh + r, 270)):
        for k in range(n + 1):
            a = math.radians(a0 + 90 * k / n); pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts

def ring_of(bm, profile, n=7):
    """The frame: the profile [(out from the board's edge, out from its face), ...] carried round the board's rounded outline."""
    rings = [[(x, YC + y, BZ + dz) for (x, y) in rrect(W2 + o, H2 + o, FR_R + o, n)] for (o, dz) in profile]
    made = len(bm.faces)
    loft(bm, rings + [rings[0]], closed=True)
    bm.faces.ensure_lookup_table()
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces[made:])

def slab(bm, poly, a0, a1, axis='z', bevel=0.0, segs=1):
    """An outline pushed out between a0 and a1 along an axis (as prism() has it), its faces whole and its edges eased."""
    f3 = TO3[axis]
    caps = [[bm.verts.new(B(*f3(p[0], p[1], a))) for p in poly] for a in (a0, a1)]
    made = [bm.faces.new(caps[0]), bm.faces.new(list(reversed(caps[1])))]
    n = len(poly)
    for i in range(n):
        j = (i + 1) % n
        made.append(bm.faces.new((caps[0][i], caps[0][j], caps[1][j], caps[1][i])))
    bmesh.ops.recalc_face_normals(bm, faces=made)
    if bevel > 0:
        edges = list({e for f in made for e in f.edges})
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=segs, profile=0.5, affect='EDGES', clamp_overlap=True)

def torus(bm, c, u, v, R, r, nu=12, nv=6):
    """A ring about c in the plane of the game vectors u and v (unit, square to each other): radius R, its bar r thick."""
    c, u, v = Vector(c), Vector(u), Vector(v); w = u.cross(v)
    V = [[bm.verts.new(B(*(c + (u * math.cos(2 * math.pi * i / nu) + v * math.sin(2 * math.pi * i / nu)) * (R + r * math.cos(2 * math.pi * j / nv))
                         + w * r * math.sin(2 * math.pi * j / nv)))) for j in range(nv)] for i in range(nu)]
    made = []
    for i in range(nu):
        for j in range(nv):
            made.append(bm.faces.new((V[i][j], V[(i + 1) % nu][j], V[(i + 1) % nu][(j + 1) % nv], V[i][(j + 1) % nv])))
    bmesh.ops.recalc_face_normals(bm, faces=made)

def stud(bm, x, y, z, d=(0, 0, 1), r=0.016):
    """A brass dome-headed bolt on its washer, standing out from (x, y, z) along d."""
    d = Vector(d).normalized(); p = Vector((x, y, z))
    prof = [(-0.003, r), (0.0045, r), (0.0046, r * 0.7), (0.0075, r * 0.66), (0.01, r * 0.44), (0.0112, 0.0)]
    sweep(bm, [tuple(p + d * h) for h, _ in prof], [q for _, q in prof], 10)

# ---- the face: a steel pan, its front the board's face exactly ------------------------------------------------------
box('board_face', 'board_face', (0, YC, BZ - 0.0175), (BOARD_W + 0.02, BOARD_H + 0.02, 0.035), bevel=0.002, segs=1)

# ---- the frame: a deep gunmetal channel, its lip chamfered down onto the face; behind, a back sheet, ribs, lugs -------
fm = bmesh.new()
ring_of(fm, [(-0.03, -0.03), (-0.024, 0.02), (-0.019, 0.03), (-0.009, 0.036), (0.054, 0.036), (0.064, 0.031), (0.07, 0.021),
             (0.07, -0.056), (0.064, -0.066), (0.052, -0.07), (-0.04, -0.07), (-0.04, -0.052)])
box(None, None, (0, YC, BZ - 0.0385), (BOARD_W + 0.06, BOARD_H + 0.06, 0.015), bevel=0.003, segs=1, into=fm)
for x in (-0.74, -0.3, 0.3, 0.74):                                            # ribs: a hat section, up and down
    box(None, None, (x, YC, BZ - 0.0625), (0.05, BOARD_H + 0.06, 0.045), bevel=0.006, segs=1, into=fm)
    box(None, None, (x, YC, BZ - 0.044), (0.1, BOARD_H + 0.05, 0.008), bevel=0.002, segs=1, into=fm)
for y in (BOARD_Y0 + 0.2, BOARD_Y0 + BOARD_H - 0.2):                          # and across, a little shallower
    box(None, None, (0, y, BZ - 0.059), (BOARD_W + 0.06, 0.045, 0.038), bevel=0.006, segs=1, into=fm)
for sx in (-1, 1):                                                           # the lugs the stays pull on
    prism(fm, [(sx * (W2 - 0.02), BOARD_Y0 + BOARD_H + 0.02), (sx * (W2 + 0.03), BOARD_Y0 + BOARD_H + 0.065), (sx * (W2 + 0.03), BOARD_Y0 + BOARD_H - 0.12),
               (sx * (W2 - 0.02), BOARD_Y0 + BOARD_H - 0.12)][::sx], BZ - 0.122, BZ - 0.058, 'z')
fm.normal_update(); uv_box(fm); finish('board_frame', 'board_frame', fm, sharp=35, weighted=True)

# ---- brass: corner brackets on the face, corner caps on the frame, the sockets the bulbs sit in, bolt heads ----------
br = bmesh.new()
for sx in (-1, 1):
    for sy in (-1, 1):
        cx_, cy_ = sx * W2, YC + sy * H2
        arc_ = [(0.31 + 0.255 * math.cos(a), 0.31 + 0.255 * math.sin(a)) for a in [math.radians(-90 - 90 * k / 10) for k in range(11)]]
        uv_ = [(0.0, 0.0), (0.31, 0.0)] + arc_ + [(0.0, 0.31)]
        poly = [(cx_ - sx * u, cy_ - sy * v) for (u, v) in uv_]
        if sx * sy < 0: poly.reverse()
        slab(br, poly, BZ - 0.003, BZ + 0.006, 'z', bevel=0.0025, segs=1)
        for (u, v) in ((0.235, 0.028), (0.028, 0.235), (0.1, 0.1)):
            stud(br, cx_ - sx * u, cy_ - sy * v, BZ + 0.004)
        # the cap over the frame's corner: a band round the bend, from the lip to the outer edge, with two rivets
        hw, hh = W2, H2
        c0 = Vector((sx * (W2 - FR_R), YC + sy * (H2 - FR_R)))
        a0 = {(1, 1): 0, (-1, 1): 90, (-1, -1): 180, (1, -1): 270}[(sx, sy)]
        def along(o, a, ext):
            r = FR_R + o; p = c0 + Vector((math.cos(a), math.sin(a))) * r
            return p + Vector((-math.sin(a), math.cos(a))) * ext
        outer = [along(0.06, math.radians(a0), -0.11)] + [along(0.06, math.radians(a0 + 90 * k / 8), 0) for k in range(9)] + [along(0.06, math.radians(a0 + 90), 0.11)]
        inner = [along(-0.012, math.radians(a0 + 90), 0.11)] + [along(-0.012, math.radians(a0 + 90 - 90 * k / 8), 0) for k in range(9)] + [along(-0.012, math.radians(a0), -0.11)]
        slab(br, [tuple(p) for p in outer + inner], BZ + 0.033, BZ + 0.041, 'z', bevel=0.002, segs=1)
        for a in (a0 + 45,):
            p = along(0.024, math.radians(a), 0); stud(br, p.x, p.y, BZ + 0.039, r=0.013)
        for e in (-0.07, 0.07):
            a = a0 if e < 0 else a0 + 90
            p = along(0.024, math.radians(a), e); stud(br, p.x, p.y, BZ + 0.039, r=0.011)

# the marquee: bulbs round the frame on its middle line, clear of the corner caps, numbered clockwise from the top left
# as the court sees it; every corner of bulb i carries (i / count, 0) for the module to chase light round them
OB = 0.0225                                                        # the middle of the frame's face, out from the board's edge
xs_ = [-0.79 + 1.58 * i / 9 for i in range(10)]; ys_ = [0.45 - 0.9 * i / 5 for i in range(6)]
spots = [(x, YC + H2 + OB) for x in xs_] + [(W2 + OB, YC + y) for y in ys_] + [(-x, YC - H2 - OB) for x in xs_] + [(-W2 - OB, YC - y) for y in ys_]
bl = bmesh.new(); uvl = bl.loops.layers.uv.verify(); RB = 0.0175; ZBULB = BZ + 0.05
for i, (x, y) in enumerate(spots):
    sweep(br, [(x, y, BZ + z) for z in (0.032, 0.041, 0.046, 0.0495, 0.051)], [0.027, 0.027, 0.025, 0.0215, 0.0195], 14)
    n0 = len(bl.faces)
    angs = (-45, -20, 5, 30, 55, 75, 90)
    sweep(bl, [(x, y, ZBULB + RB * math.sin(math.radians(a))) for a in angs], [RB * math.cos(math.radians(a)) for a in angs], 12)
    bl.faces.ensure_lookup_table()
    for f_ in bl.faces[n0:]:
        for l in f_.loops: l[uvl].uv = (i / len(spots), 0.0)
bl.normal_update(); finish('board_lamps', 'marquee', bl, sharp=80)
marks['board_lamps'] = (len(spots), 0, 0)
br.normal_update(); uv_box(br); finish('board_brass', 'hoop_brass', br, sharp=40)

# ---- the rim ----------------------------------------------------------------------------------------------------------
rm = bmesh.new()
SEG, TUB = 64, 14
ring = [[rm.verts.new(B((RC + RIM_T * math.cos(2 * math.pi * j / TUB)) * math.sin(2 * math.pi * i / SEG), RIM_Y + RIM_T * math.sin(2 * math.pi * j / TUB),
                       (RC + RIM_T * math.cos(2 * math.pi * j / TUB)) * math.cos(2 * math.pi * i / SEG))) for j in range(TUB)] for i in range(SEG)]
for i in range(SEG):
    for j in range(TUB):
        rm.faces.new((ring[i][j], ring[(i + 1) % SEG][j], ring[(i + 1) % SEG][(j + 1) % TUB], ring[i][(j + 1) % TUB]))
# the net ring under it, and a welded lug between the two between each pair of chains; an eye for each chain
NR_Y = NET_Y0 + 0.016
torus(rm, (0, NR_Y, 0), (1, 0, 0), (0, 0, 1), NET_R0, 0.0055, 64, 6)
for i in range(NET_COLS):
    a = 2 * math.pi * (i + 0.5) / NET_COLS; sn, cs = math.sin(a), math.cos(a)
    c, s, r = member((NET_R0 * sn, NR_Y - 0.002, NET_R0 * cs), (NET_R0 * sn, RIM_Y - RIM_T + 0.008, NET_R0 * cs), 0.012, 0.006)
    box(None, None, c, s, bevel=0.0015, rot=r, segs=1, into=rm)
    a = 2 * math.pi * i / NET_COLS; sn, cs = math.sin(a), math.cos(a)
    torus(rm, (NET_R0 * sn, NET_Y0 + 0.0088, NET_R0 * cs), (sn, 0, cs), (0, 1, 0), 0.0068, 0.0024, 10, 5)
# the fork: two plates from the hinge out under the ring's back, a tongue across their tops the spring bears on
for sx in (-1, 1):
    slab(rm, [(BZ + 0.03, RIM_Y - 0.14), (BZ + 0.08, RIM_Y - 0.14), (-0.298, RIM_Y - 0.032), (-0.298, RIM_Y - 0.004), (BZ + 0.03, RIM_Y - 0.004)],
         sx * 0.062, sx * 0.068, 'x', bevel=0.0018, segs=1)
box(None, None, (0, RIM_Y - 0.008, BZ + 0.068), (0.146, 0.014, 0.082), bevel=0.003, segs=1, into=rm)
box(None, None, (0, RIM_Y - 0.03, -0.305), (0.146, 0.012, 0.03), bevel=0.003, segs=1, into=rm)
# the struts from the fork's foot out under the ring's sides
for sx in (-1, 1):
    sweep(rm, [(sx * 0.064, RIM_Y - 0.122, BZ + 0.078), (sx * 0.17, RIM_Y - 0.075, -0.26), (sx * 0.262, RIM_Y - 0.018, -RC * 0.53)], [0.0095, 0.009, 0.0085], 10)
rm.normal_update(); finish('rim', 'rim_enamel', rm, sharp=40)

# what holds it: a plate sunk into the face, two cheeks and a hood over the spring, the hinge pin; gunmetal, as the frame
mm = bmesh.new()
PY0, PY1 = RIM_Y - 0.175, RIM_Y + 0.095
slab(mm, [(x, (PY0 + PY1) / 2 + y) for (x, y) in rrect(0.155, (PY1 - PY0) / 2, 0.03, 4)], BZ - 0.004, BZ + 0.02, 'z', bevel=0.004, segs=2)
for sx in (-1, 1):
    slab(mm, [(BZ + 0.015, RIM_Y - 0.15), (BZ + 0.072, RIM_Y - 0.15), (BZ + 0.1, RIM_Y - 0.115), (BZ + 0.1, RIM_Y + 0.06), (BZ + 0.015, RIM_Y + 0.08)],
         sx * 0.08, sx * 0.09, 'x', bevel=0.002, segs=1)
box(None, None, (0, RIM_Y + 0.07, BZ + 0.062), (0.198, 0.03, 0.1), bevel=0.012, segs=3, into=mm)
sweep(mm, [(-0.104, RIM_Y - 0.105, BZ + 0.05), (0.104, RIM_Y - 0.105, BZ + 0.05)], 0.0115, 12)
for sx in (-1, 1):
    sweep(mm, [(sx * 0.088, RIM_Y - 0.105, BZ + 0.05), (sx * 0.1, RIM_Y - 0.105, BZ + 0.05), (sx * 0.108, RIM_Y - 0.105, BZ + 0.05)], [0.019, 0.019, 0.015], 6)
mm.normal_update(); uv_box(mm); finish('rim_mount', 'board_frame', mm, sharp=35, weighted=True)
# the spring: a coil from the hood down onto the tongue
sp = bmesh.new()
coil = [(0.024 * math.cos(t), RIM_Y + 0.0 + (0.057 * t / (2 * math.pi * 5.5)), BZ + 0.064 + 0.024 * math.sin(t)) for t in [2 * math.pi * 5.5 * k / 110 for k in range(111)]]
sweep(sp, coil, 0.0042, 6)
sp.normal_update(); finish('rim_spring', 'chrome', sp, sharp=60)
# its bolts: four through the board, two through the hood
rb = bmesh.new()
for sx in (-1, 1):
    for y in (PY0 + 0.03, PY1 - 0.03):
        stud(rb, sx * 0.122, y, BZ + 0.018, r=0.017)
    stud(rb, sx * 0.06, RIM_Y + 0.0845, BZ + 0.062, d=(0, 1, 0), r=0.01)
rb.normal_update(); finish('rim_bolts', 'hoop_brass', rb, sharp=40)

# =====================================================================================================================
# props: modelled by script (tools/blender/stationprops.py), not made from pictures. Those that stand in the hall are
# merged by material into a few objects (SP.flush, below); those the game moves (the drones, what is outside) have a
# node each, centred on their own middle. Every piece's front is its own +x; a kind not yet written is skipped.
import stationprops as SP
MISSING = set()
def stand(kind, x, z, face=0.0, y=0.0):
    """Stand a piece at (x, z) on whatever is at height y, its front looking `face` radians round from +z toward +x."""
    if kind not in SP.BUILD: MISSING.add(kind); return
    SP.stand(kind, x, z, face, y)
def hang(kind, name, p, size=1.0, rot=None):
    if kind not in SP.BUILD: MISSING.add(kind); return None
    return SP.hang(kind, name, p, rot=rot, scale=size)
def place(me, name, x, z, face, y=0.0, kind=None):
    ob = bpy.data.objects.new(name, me); COL.objects.link(ob)
    ob.location = B(x, y, z); ob.rotation_euler = (0, 0, face - math.pi / 2)
    return ob

# the cargo containers are built here, not made from pictures: one crisp mesh, 3.2 long (its own x) x 2.0 high x 1.85
# deep, origin at the middle of its base, doors at its own +x. Corrugated sides, back and roof, a frame of square posts
# and rails, a casting at each corner, two doors with locking bars, handles and hinges, fork pockets. Three copies of
# the mesh, identical, for its three paints (the module paints each from the mesh's own coordinates).
CL, CH, CD = 3.2, 2.0, 1.85
def container_mesh():
    bm = bmesh.new(); F = 0.11; hl, hd = CL / 2, CD / 2
    def corr(a0, a1, n, base, peak):
        """A corrugated line from a0 to a1: n trapezoid ribs, at depth base between them and peak on them."""
        pts = []; p = (a1 - a0) / n
        for i in range(n):
            x = a0 + i * p
            pts += [(x, base), (x + 0.12 * p, peak), (x + 0.5 * p, peak), (x + 0.62 * p, base)]
        return pts + [(a1, base)]
    # the long sides (ribs upright), the back end, the roof (ribs across)
    for sz in (-1, 1):
        line = corr(-hl + F, hl - F, 14, hd - 0.045, hd - 0.012)
        poly = [(x, sz * z) for (x, z) in line] + [(hl - F, sz * (hd - 0.08)), (-hl + F, sz * (hd - 0.08))]
        prism(bm, poly if sz < 0 else list(reversed(poly)), F, CH - F, 'y')
    line = corr(-hd + F, hd - F, 8, hl - 0.045, hl - 0.012)
    poly = [(-x, z) for (z, x) in line] + [(-(hl - 0.08), hd - F), (-(hl - 0.08), -hd + F)]
    prism(bm, poly, F, CH - F, 'y')
    line = corr(-hl + F, hl - F, 16, CH - 0.04, CH - 0.015)
    prism(bm, line + [(hl - F, CH - 0.09), (-hl + F, CH - 0.09)], -hd + F, hd - F, 'z')
    # the frame: four posts, top and bottom rails round it, eight corner castings
    for sx in (-1, 1):
        for sz in (-1, 1):
            box(None, None, (sx * (hl - F / 2), CH / 2, sz * (hd - F / 2)), (F, CH - 0.2, F), bevel=0.0, into=bm)
            for y in (0.07, CH - 0.07):
                box(None, None, (sx * (hl - 0.08), y, sz * (hd - 0.08)), (0.16, 0.14, 0.16), bevel=0.012, into=bm)
    for y, h in ((0.075, 0.15), (CH - 0.06, 0.12)):
        for sz in (-1, 1):
            if y < 1:          # the bottom side rail, with two fork pockets in it
                for (x0, x1) in ((-hl + 0.16, -0.95), (-0.55, 0.55), (0.95, hl - 0.16)):
                    box(None, None, ((x0 + x1) / 2, y, sz * (hd - F / 2)), (x1 - x0, h, F), bevel=0.0, into=bm)
                for xc in (-0.75, 0.75):
                    box(None, None, (xc, y + 0.06, sz * (hd - F / 2)), (0.4, 0.03, F + 0.01), bevel=0.0, into=bm)
                    box(None, None, (xc, y - 0.06, sz * (hd - F / 2)), (0.4, 0.03, F + 0.01), bevel=0.0, into=bm)
                    box(None, None, (xc, y, sz * (hd - F / 2) - sz * 0.04), (0.4, 0.1, 0.02), bevel=0.0, into=bm)
            else:
                box(None, None, (0, y, sz * (hd - F / 2)), (CL - 0.32, h, F), bevel=0.0, into=bm)
        for sx in (-1, 1):
            box(None, None, (sx * (hl - F / 2), y, 0), (F, h, CD - 0.32), bevel=0.0, into=bm)
    box(None, None, (0, 0.05, 0), (CL - 0.2, 0.06, CD - 0.2), bevel=0.0, into=bm)                           # the floor
    # the doors: two leaves, four locking bars with their brackets and handles, hinge barrels at the outer edges
    for sz in (-1, 1):
        box(None, None, (hl - 0.06, CH / 2, sz * (hd - F) / 2), (0.03, CH - 2 * F - 0.02, hd - F - 0.02), bevel=0.006, into=bm)
        for k in (0.33, 0.66):
            box(None, None, (hl - 0.045, F + (CH - 2 * F) * k, sz * (hd - F) / 2), (0.02, 0.05, hd - F - 0.06), bevel=0.0, into=bm)
        for zb in (sz * 0.17, sz * 0.62):
            sweep(bm, [(hl - 0.02, 0.16, zb), (hl - 0.02, CH - 0.16, zb)], 0.018, 6)
            for y in (0.3, 1.0, CH - 0.3):
                box(None, None, (hl - 0.03, y, zb), (0.03, 0.06, 0.07), bevel=0.0, into=bm)
            box(None, None, (hl - 0.0, 0.95, zb - sz * 0.09), (0.03, 0.04, 0.2), bevel=0.0, into=bm)
            for y in (0.13, CH - 0.13):
                box(None, None, (hl - 0.02, y, zb), (0.05, 0.05, 0.05), bevel=0.0, into=bm)
        for y in (0.4, 1.0, 1.6):
            sweep(bm, [(hl - 0.01, y - 0.07, sz * (hd - 0.12)), (hl - 0.01, y + 0.07, sz * (hd - 0.12))], 0.025, 6)
    bm.normal_update(); uv_box(bm)
    me = bpy.data.meshes.new('cargo_container'); bm.to_mesh(me); bm.free()
    for p in me.polygons: p.use_smooth = True
    me.set_sharp_from_angle(angle=math.radians(35))
    out = {}
    for m_ in ('cargo_container_a', 'cargo_container_b', 'cargo_container_c'):
        c = me.copy(); c.name = m_; c.materials.clear(); c.materials.append(mat(m_)); out[m_] = c
    bpy.data.meshes.remove(me)
    return out
CONT = container_mesh()
NC = [0]
def container(paint, x, z, face, y=0.0):
    """A container: `face` is where its doors look."""
    NC[0] += 1
    return place(CONT['cargo_container_' + paint], 'container_%02d' % NC[0], x, z, face, y, 'container')

TURN = math.pi / 2
# the back zone (nothing in its middle 10 m; two high only where |x| > 8.5, clear of the pipes on the side walls). Left
# corner: a pair stacked lengthwise by the wall, doors to the court, and one more one high; right corner the same in
# b's and a c, the gas cylinders in front of the stack. The generator stands just in front of the corner, by the wall.
CXS = WX - 0.9 - CD / 2          # the stacks' middle line
container('a', -CXS, -5.95, 0.0)
container('c', -CXS + 0.03, -5.9, 0.05, y=CH)
container('a', -6.95, -5.85, math.pi - 0.04)
container('b', CXS, -5.95, 0.0)
container('b', CXS - 0.02, -6.0, -0.04, y=CH)
container('c', 6.95, -5.85, 0.03)
stand('gas-cylinders', 10.05, -3.78, 0.0)
stand('generator', -10.35, -1.6, TURN)
# the working side: the loader parked near the back, turned three-quarters to the court; crates; the bench and the
# ball rack against the rail; the scorer's console at the rail; the vending unit against the wall
stand('cargo-loader', 10.45, -0.8, -math.pi / 4)
stand('cargo-crates', 10.65, 2.0, -TURN + 0.06)
stand('team-bench', 9.72, 5.0, -TURN)
stand('ball-rack', 9.55, 7.3, -TURN)
stand('scorer-console', 9.62, 9.0, -TURN)
stand('vending-unit', 10.75, 12.0, -TURN)
# the garden: three plant racks along the left wall, facing the court; the suit locker near the front
for z in RACKS: stand('hydro-rack', RACK_X, z, TURN)
stand('suit-locker', -10.85, 12.3, TURN)
# on the walls, above the dado and its stripes: posters, the coach's board and the notice board behind the bench and the
# scorer, a plate on a rib, and a lit sign over the lockers (each piece's back is on x = 0, its foot at the height given)
WALL = WX - 0.004
stand('wall-poster-boots', WALL, 0.0, -TURN, 1.75)
stand('wall-poster-games', WALL, 2.75, -TURN, 1.75)
stand('wall-whiteboard', WALL, 4.75, -TURN, 1.6)
stand('wall-notices', WALL, 8.75, -TURN, 1.65)
stand('wall-poster-guild', WALL, 10.2, -TURN, 1.75)
stand('wall-banner-home', WX - RIB_D - 0.004, rib_z(6.4), -TURN, 1.95)
stand('wall-airlock-sign', -WALL, 12.5, TURN, 2.55)
# two ref drones hovering outside the pen, their lenses to the court
hang('ref-drone', 'drone_00', (9.9, 3.3, 3.0), 1.0, rot=Quaternion((0, 0, 1), math.pi))
hang('ref-drone', 'drone_01', (-9.9, 3.9, 9.5), 1.0)
# outside: another arm of the station, to the right of the hoop, in parts (its drum, its wings and its dish turn), its
# truss level and its face to the window, turned so its far end recedes; a shuttle (the game flies it in to dock and out)
for kind_, name_, off_ in SP.STATION_PARTS:
    SP.hang_part(kind_, name_, (44, 15, -190), Quaternion((0, 0, 1), math.radians(16)) @ Quaternion((1, 0, 0), math.radians(98)), off_)
hang('cargo-shuttle', 'outside_shuttle', (-70, 14, -95), 1.0, rot=Quaternion((0, 0, 1), math.radians(90)))
DRIFT = [('asteroid-rock', -16, 3, -46, 0.3), ('asteroid-crystal', -24, 18, -70, 0.5), ('asteroid-slab', 12, -9, -58, 0.45),
         ('asteroid-rock', -8, -14, -105, 0.9), ('asteroid-crystal', -52, -6, -130, 1.5), ('asteroid-slab', 70, 34, -160, 1.9),
         ('asteroid-rock', -24, 52, -175, 2.2), ('asteroid-rock', 96, -22, -205, 3.0), ('asteroid-crystal', -120, 34, -215, 3.6),
         ('asteroid-slab', 150, 64, -190, 3.3), ('asteroid-rock', -165, -55, -185, 3.4), ('asteroid-slab', 62, -62, -112, 2.0),
         ('asteroid-crystal', -86, 72, -104, 2.2), ('asteroid-rock', 130, 12, -72, 1.5)]
for i, (kind, x, y, z, s) in enumerate(DRIFT):
    q = Quaternion(Vector((random.uniform(-1, 1), random.uniform(-1, 1), random.uniform(-1, 1))).normalized(), random.uniform(0, 2 * math.pi))
    hang(kind, 'drift_%02d' % i, (x, y, z), s, rot=q)

# =====================================================================================================================
# the materials gathered as the hall was built, each one object
for m_, bm_ in ACC.items():
    bm_.normal_update(); uv_box(bm_)
    finish(m_, m_, bm_, sharp=40, weighted=m_ in ('steel', 'steel_dark', 'crane', 'rib', 'hazard'))

# =====================================================================================================================
# what is solid: the rails (nothing rolls under them), the field over them, the front wall, the ceiling
solid_box(-13, 0, -9, 13, RAIL_H, Z0, 'steel')
solid_box(-13, 0, -9, -X1, RAIL_H, 17, 'steel')
solid_box(X1, 0, -9, 13, RAIL_H, 17, 'steel')
solid_box(-13, RAIL_H, -9, 13, 60, Z0, 'field')
solid_box(-13, RAIL_H, -9, -X1, 60, 17, 'field')
solid_box(X1, RAIL_H, -9, 13, 60, 17, 'field')
solid_box(-13, 0, Z1, 13, 60, 17, 'wall')
solid_box(-13, CEIL, -9, 13, 12, 17, 'steel')

marks.update({'window': (0.0, WIN_Y, ZB - 0.35), 'window_size': (WIN_HW, WIN_HH, WIN_C), 'hall': (WX, CEIL, ZB), 'eave': (WX, EAVE, 0.0),
              'wall0': (X1, 0.0, Z0), 'wall1': (X1, 0.0, Z1), 'pen_top': (X1, 9.4, 0.0), 'score': SC, 'score_size': (2.8, 1.3, 0.0), 'probe': (0.0, 2.4, 6.0)})
SP.flush()
print('[station] props not written yet: %s' % (', '.join(sorted(MISSING)) or 'none'))
write(OUT, walk=(X1 - 0.38, Z0 + 0.36, Z1 - 0.38), marks=marks)
