# What every court is built with: the measurements all of them share, the handful of ways a shape is made (a box, a
# bar swept along a path, a flat piece of ground), the hoop, and the writing-out. A level's own script (levels/*.py)
# imports this, builds what stands on and round its court, and calls write().
#
# The game's axes are used throughout: x across the court, y up, z out from the baseline toward half court (the hoop
# is at x = 0, z = 0). Blender's own are x, -z, y, and the GLB exporter turns them back.
#
# A level writes two files: court.glb (one object per kind of surface or thing; each object's material is only a name,
# which the game gives a surface to) and court.json (the measurements, where a player may stand, and what the ball
# bounces off). Nothing in the game repeats a number that is here.
import bpy, bmesh, json, math, os, random, sys
from mathutils import Matrix, Vector

# ---- the measurements (metres). The player is 1.5 m tall, so everything is a little under real size, and chunkier. ----
RIM_Y = 2.8                      # the rim's height
RIM_R = 0.29                     # the rim's inner radius
RIM_T = 0.024                    # half the thickness of its bar
BALL_R = 0.15
BOARD_Z = -0.44                  # the backboard's face
BOARD_W, BOARD_H, BOARD_D = 1.95, 1.28, 0.07
BOARD_Y0 = RIM_Y - 0.2           # its lower edge
POLE_Z = -1.72
BASE_Z = -1.25                   # the baseline
HALF_W = 6.6                     # the sidelines
HALF_Z = 11.4                    # the half-court line
APRON_Z = 14.2                   # where the blacktop ends, past half court
KEY_W = 2.1                      # half the lane's width
FT_Z = 3.75                      # the free-throw line
FT_R = 1.5
ARC_R = 5.85                     # the three-point arc, from under the rim
ARC_X = 5.55                     # where it runs straight to the baseline

def B(x, y, z): return Vector((x, -z, y))      # the game's place -> Blender's

bpy.ops.wm.read_factory_settings(use_empty=True)
COL = bpy.context.scene.collection
MATS = {}
def mat(name):
    if name not in MATS:
        m = bpy.data.materials.new(name); MATS[name] = m
    return MATS[name]

def finish(name, material, bm, smooth=True, sharp=42, weighted=False):
    """A bmesh becomes an object wearing one material."""
    me = bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); COL.objects.link(ob)
    me.materials.append(mat(material))
    if smooth:
        for p in me.polygons: p.use_smooth = True
        me.set_sharp_from_angle(angle=math.radians(sharp))
    if weighted:
        w = ob.modifiers.new('wn', 'WEIGHTED_NORMAL'); w.keep_sharp = True; w.weight = 60
    return ob

def uv_box(bm, scale=1.0, turn=False):
    """Every face is laid flat along the axis it most nearly faces: one unit of the picture to a metre."""
    uv = bm.loops.layers.uv.verify()
    for f in bm.faces:
        n = f.normal; a = max(range(3), key=lambda i: abs(n[i]))
        for l in f.loops:
            c = l.vert.co
            u, v = ((c.y, c.z) if a == 0 else (c.x, c.z) if a == 1 else (c.x, c.y))
            if turn: u, v = v, u
            l[uv].uv = (u * scale, v * scale)

def box(name, material, c, s, bevel=0.012, turn=False, rot=None, segs=2, into=None):
    """A box: middle `c` and size `s` (x across, y up, z deep) in the game's axes, its edges eased by `bevel`."""
    bm = into or bmesh.new()
    made = bmesh.ops.create_cube(bm, size=1.0)['verts']
    bmesh.ops.scale(bm, vec=Vector((s[0], s[2], s[1])), verts=made)
    if bevel > 0:
        edges = list({e for v in made for e in v.link_edges})
        r = bmesh.ops.bevel(bm, geom=edges, offset=min(bevel, min(s) * 0.45), segments=segs, profile=0.5, affect='EDGES')
        made = list({v for f in r['faces'] for v in f.verts} | {v for v in made if v.is_valid})
    if rot is not None: bmesh.ops.transform(bm, matrix=rot, verts=made)
    bmesh.ops.translate(bm, vec=B(*c), verts=made)
    if into is not None: return None
    bm.normal_update(); uv_box(bm, turn=turn)
    return finish(name, material, bm, weighted=bevel > 0)

def boxes(name, material, list_, bevel=0.012, turn=False, segs=2):
    """Many boxes as one object: each (c, s) or (c, s, rot)."""
    bm = bmesh.new()
    for it in list_: box(None, None, it[0], it[1], bevel=bevel, rot=it[2] if len(it) > 2 else None, segs=segs, into=bm)
    bm.normal_update(); uv_box(bm, turn=turn)
    return finish(name, material, bm, weighted=bevel > 0)

def sweep(bm, path, radii, segs=20, caps=(True, True), v0=0.0):
    """A round bar along a path of the game's points, as thick at each as `radii` says. The picture runs round it and along it in metres."""
    uv = bm.loops.layers.uv.verify()
    P = [B(*p) for p in path]; n = len(P)
    R = radii if isinstance(radii, (list, tuple)) else [radii] * n
    T = []
    for i in range(n):
        a = P[max(i - 1, 0)]; b = P[min(i + 1, n - 1)]; T.append((b - a).normalized())
    up = Vector((0, 0, 1)) if abs(T[0].z) < 0.9 else Vector((1, 0, 0))
    N = (up - T[0] * up.dot(T[0])).normalized()
    rings = []; along = v0; vs = []
    for i in range(n):
        if i > 0:
            # carry the frame along the bend without twisting it
            ax = T[i - 1].cross(T[i])
            if ax.length > 1e-6: N = (Matrix.Rotation(T[i - 1].angle(T[i]), 3, ax.normalized()) @ N).normalized()
            along += (P[i] - P[i - 1]).length
        Bn = T[i].cross(N).normalized()
        ring = [bm.verts.new(P[i] + (N * math.cos(2 * math.pi * k / segs) + Bn * math.sin(2 * math.pi * k / segs)) * R[i]) for k in range(segs)]
        rings.append(ring); vs.append(along)
    rmax = max(R)
    for i in range(n - 1):
        for k in range(segs):
            k2 = (k + 1) % segs
            f = bm.faces.new((rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k]))
            us = (k / segs, (k + 1) / segs)
            for l, (uu, vv) in zip(f.loops, ((us[0], vs[i]), (us[1], vs[i]), (us[1], vs[i + 1]), (us[0], vs[i + 1]))): l[uv].uv = (uu * 2 * math.pi * rmax, vv)
    for end, on in ((0, caps[0]), (n - 1, caps[1])):
        if not on or R[end] < 1e-4: continue
        ring = rings[end] if end else list(reversed(rings[end]))
        f = bm.faces.new(ring)
        for l in f.loops:
            d = l.vert.co - P[end]; l[uv].uv = (d.dot(N), d.dot(T[end].cross(N)))

def bar(name, material, path, radii, segs=20, sharp=50):
    bm = bmesh.new(); sweep(bm, path, radii, segs); bm.normal_update()
    return finish(name, material, bm, sharp=sharp)
def bars(name, material, list_, segs=14, sharp=50):
    bm = bmesh.new()
    for path, radii in list_: sweep(bm, path, radii, segs)
    bm.normal_update()
    return finish(name, material, bm, sharp=sharp)

def lathe_path(prof, x, z):
    """A profile [(radius, height), ...] stood at (x, z): a path and its radii, for sweep."""
    return [(x, y, z) for _, y in prof], [r for r, _ in prof]

def plane(name, material, x0, x1, z0, z1, y=0.0, cut=1.0):
    """A flat piece of ground, cut into squares about `cut` metres across."""
    bm = bmesh.new(); uv = bm.loops.layers.uv.verify()
    nx = max(1, round((x1 - x0) / cut)); nz = max(1, round((z1 - z0) / cut))
    V = [[bm.verts.new(B(x0 + (x1 - x0) * i / nx, y, z0 + (z1 - z0) * j / nz)) for i in range(nx + 1)] for j in range(nz + 1)]
    for j in range(nz):
        for i in range(nx):
            f = bm.faces.new((V[j][i], V[j + 1][i], V[j + 1][i + 1], V[j][i + 1]))
            for l in f.loops: l[uv].uv = (l.vert.co.x, -l.vert.co.y)
    bm.normal_update()
    return finish(name, material, bm, smooth=False)

def arc(c, r, a0, a1, n, plane_='xy'):
    """Points round an arc in a vertical plane (angles in degrees)."""
    out = []
    for i in range(n + 1):
        a = math.radians(a0 + (a1 - a0) * i / n)
        out.append((c[0] + (r * math.cos(a) if plane_ == 'xy' else 0), c[1] + r * math.sin(a), c[2] + (r * math.cos(a) if plane_ == 'zy' else 0)))
    return out

# =====================================================================================================================
# what is solid: kept as the level is built, written out for the game
# (stuff: floor, board, rim, steel, wall, fence, wood, pad, field -- how it bounces is the game's business)
SOLID = {'boxes': [], 'bars': [], 'posts': [], 'blocks': []}
def solid_box(x0, y0, z0, x1, y1, z1, stuff): SOLID['boxes'].append([x0, y0, z0, x1, y1, z1, stuff])
def solid_bar(a, b, r, stuff): SOLID['bars'].append([*a, *b, r, stuff])
def walk_round(x, z, r): SOLID['posts'].append([x, z, r])                  # a round thing players go round
def walk_block(x0, z0, x1, z1): SOLID['blocks'].append([x0, z0, x1, z1])   # a square one

# =====================================================================================================================
# the hoop: the same on every court in its measurements; a level chooses what it is made of
# the net is chain: the game makes its links and hangs them (world/chain.ts) from the hooks built here. `cols` chains
# hang from as many hooks and are joined into diamonds `rows` deep; at its foot the net is narrower than the ball,
# which has to push its way out.
NET_COLS, NET_ROWS, NET_LEN, NET_R1 = 12, 7, 0.5, 0.135
SQ_W, SQ_H, SQ_T = 0.66, 0.5, 0.045
NECK_Y = BOARD_Y0 + BOARD_H * 0.55
RC = RIM_R + RIM_T
NET_R0 = RC - 0.014              # where the hooks hold the chains: under the rim's bar, a little inside its middle
NET_Y0 = RIM_Y - RIM_T - 0.034   # and how high
HOOP_MATS = {'steel': 'steel', 'padding': 'padding', 'board': 'board', 'paint': 'boardpaint', 'rim': 'rim', 'mount': None}
def steel_pole(m):
    """What holds the board up on a street court: a steel post in padding, with a goose neck over to the back of the board."""
    PX = 0.0
    # a base plate with bolts, a thick steel post, and the neck
    boxes('hoop_base', m['steel'], [((PX, 0.03, POLE_Z), (0.62, 0.06, 0.62))] + [((PX + sx * 0.23, 0.075, POLE_Z + sz * 0.23), (0.07, 0.05, 0.07)) for sx in (-1, 1) for sz in (-1, 1)], bevel=0.012)
    neck = [(PX, 0.05, POLE_Z), (PX, NECK_Y - 0.55, POLE_Z)] + [(PX, NECK_Y - 0.55 + 0.55 * math.sin(math.radians(a)), POLE_Z + 0.55 - 0.55 * math.cos(math.radians(a))) for a in range(10, 91, 10)] + [(PX, NECK_Y, BOARD_Z - BOARD_D - 0.02)]
    bar('hoop_pole', m['steel'], neck, 0.105, segs=24)
    # behind the board, which may be seen through: a bar across it and one down to where the rim is bolted on, the
    # collar the neck ends in, and the braces from the neck out to the board's corners
    zb = BOARD_Z - BOARD_D - 0.03
    boxes('hoop_mount', m['steel'], [((PX, NECK_Y, zb), (BOARD_W + 0.02, 0.075, 0.05)), ((PX, (BOARD_Y0 + NECK_Y) / 2, zb), (0.075, NECK_Y - BOARD_Y0, 0.05)),
                                     ((PX, RIM_Y - 0.06, zb + 0.005), (0.34, 0.3, 0.04))], bevel=0.008)
    bars('hoop_collar', m['steel'], [([(PX, NECK_Y, zb - 0.1), (PX, NECK_Y, zb - 0.085), (PX, NECK_Y, zb - 0.03), (PX, NECK_Y, zb - 0.024)], [0.105, 0.125, 0.125, 0.115])], segs=24)
    br = []
    for sx in (-1, 1):
        for sy in (-1, 1):
            br.append(([(PX, NECK_Y, POLE_Z + 0.75), (PX + sx * (BOARD_W * 0.5 - 0.04), BOARD_Y0 + BOARD_H * (0.5 + sy * 0.46), zb)], 0.026))
    bars('hoop_braces', m['steel'], br, segs=10)
    # the padding round the post: three fat rolls
    pad = []
    for i in range(3):
        y0 = 0.16 + i * 0.6; y1 = y0 + 0.56
        prof = [(0.12, y0), (0.19, y0 + 0.01), (0.225, y0 + 0.06), (0.235, (y0 + y1) / 2), (0.225, y1 - 0.06), (0.19, y1 - 0.01), (0.12, y1)]
        pad.append(lathe_path(prof, PX, POLE_Z))
    bars('hoop_padding', m['padding'], pad, segs=28, sharp=70)
    # what of it the ball can hit: the post in its padding, the bare post above, the neck
    solid_bar((0, 0, POLE_Z), (0, 1.95, POLE_Z), 0.235, 'pad')
    solid_bar((0, 1.95, POLE_Z), (0, NECK_Y - 0.55, POLE_Z), 0.105, 'steel')
    solid_bar((0, NECK_Y - 0.55, POLE_Z), (0, NECK_Y - 0.16, POLE_Z + 0.16), 0.105, 'steel')
    solid_bar((0, NECK_Y - 0.16, POLE_Z + 0.16), (0, NECK_Y, BOARD_Z - BOARD_D), 0.105, 'steel')
    walk_round(0, POLE_Z, 0.235 + 0.26)

def hoop(pole=None, square=True, bolts=True, pad=False, framed=True, **materials):
    """The board and the rim, and what holds them up. The rim, its mount, its struts and its hooks are separate objects
    from the board and what is fixed to that: the game hangs them so the rim can dip and the board shudder, and hangs
    its chain net from the hooks. `pole`: a level's own way of holding the board up (it is given the materials, builds
    what it likes behind the board at NECK_Y, and says what of it is solid); the street court's steel post if none is
    given. `square`: the shooter's square stands on the board as raised paint (a level whose board draws its own lines,
    with boardLines in world/paint.ts, wants none). `bolts`: a bolt through each corner of the board. `pad`: a roll of
    padding along the board's lower edge and up its corners (it wears the level's `padding`). `framed`: the board stands
    in the street court's steel frame (a level that frames its board its own way wants none: what it builds instead, it
    names board_... so that it shudders with the board). The materials: the ring wears `rim`, and so does what bolts it
    to the board unless a `mount` is named for that."""
    m = dict(HOOP_MATS, **materials)
    mount_mat = m['mount'] or m['rim']
    (pole or steel_pole)(m)
    # the board: a slab in a steel frame
    box('board', m['board'], (0, BOARD_Y0 + BOARD_H / 2, BOARD_Z - BOARD_D / 2), (BOARD_W, BOARD_H, BOARD_D), bevel=0.006)
    fr, fd = 0.05, BOARD_D + 0.034
    zc = BOARD_Z - BOARD_D / 2
    frame = [((0, BOARD_Y0 - fr / 2 + 0.006, zc), (BOARD_W + 2 * fr - 0.012, fr, fd)), ((0, BOARD_Y0 + BOARD_H + fr / 2 - 0.006, zc), (BOARD_W + 2 * fr - 0.012, fr, fd)),
             ((-BOARD_W / 2 - fr / 2 + 0.006, BOARD_Y0 + BOARD_H / 2, zc), (fr, BOARD_H + 0.02, fd)), ((BOARD_W / 2 + fr / 2 - 0.006, BOARD_Y0 + BOARD_H / 2, zc), (fr, BOARD_H + 0.02, fd))]
    # (a plate over each corner of the frame, where its lengths are joined)
    for sx in (-1, 1):
        for sy in (-1, 1):
            frame.append(((sx * (BOARD_W / 2 + fr / 2 - 0.02), BOARD_Y0 + BOARD_H / 2 + sy * (BOARD_H / 2 + fr / 2 - 0.02), zc), (0.13, 0.13, fd + 0.012)))
    if framed: boxes('board_frame', m['steel'], frame, bevel=0.012)
    rivets = []
    for sx in (-1, 1):
        for sy in (-1, 1):
            if not framed: continue
            cx = sx * (BOARD_W / 2 + fr / 2 - 0.02); cy = BOARD_Y0 + BOARD_H / 2 + sy * (BOARD_H / 2 + fr / 2 - 0.02)
            for dx, dy in ((-0.032, 0.032), (0.032, -0.032)):
                rivets.append(([(cx + dx, cy + dy, zc + fd / 2 + 0.004), (cx + dx, cy + dy, zc + fd / 2 + 0.012), (cx + dx, cy + dy, zc + fd / 2 + 0.016)], [0.014, 0.014, 0.008]))
    if bolts:
        for sx in (-1, 1):
            for sy in (-1, 1):
                x = sx * (BOARD_W / 2 - 0.1); y = BOARD_Y0 + BOARD_H / 2 + sy * (BOARD_H / 2 - 0.1)
                rivets.append(([(x, y, BOARD_Z - 0.002), (x, y, BOARD_Z + 0.012), (x, y, BOARD_Z + 0.02)], [0.03, 0.03, 0.018]))
    if rivets: bars('board_bolts', m['steel'], rivets, segs=10)
    if square:
        sq_y0 = RIM_Y + 0.02
        sq = [((0, sq_y0 + SQ_T / 2, BOARD_Z + 0.002), (SQ_W, SQ_T, 0.006)), ((0, sq_y0 + SQ_H - SQ_T / 2, BOARD_Z + 0.002), (SQ_W, SQ_T, 0.006)),
              ((-SQ_W / 2 + SQ_T / 2, sq_y0 + SQ_H / 2, BOARD_Z + 0.002), (SQ_T, SQ_H, 0.006)), ((SQ_W / 2 - SQ_T / 2, sq_y0 + SQ_H / 2, BOARD_Z + 0.002), (SQ_T, SQ_H, 0.006))]
        boxes('board_square', m['paint'], sq, bevel=0.0)
    if pad:
        # a fat roll under the board's lower edge, turned up round its two corners
        pr = 0.058; x1 = BOARD_W / 2 + fr - 0.045; y0 = BOARD_Y0 - fr * 0.5; up = 0.24
        path = [(-x1, y0 + up, zc), (-x1, y0 + 0.1, zc)] + [(-x1 + 0.1 - 0.1 * math.cos(math.radians(a)), y0 + 0.1 - 0.1 * math.sin(math.radians(a)), zc) for a in range(15, 91, 15)]
        path += [(x1 - 0.1 + 0.1 * math.sin(math.radians(a)), y0 + 0.1 - 0.1 * math.cos(math.radians(a)), zc) for a in range(0, 76, 15)] + [(x1, y0 + 0.1, zc), (x1, y0 + up, zc)]
        rr = [pr] * len(path)
        # (its two ends are rounded off)
        for sx, at in ((-1, 0), (1, len(path))):
            cap = [((sx * x1, y0 + up + pr * math.sin(math.radians(a)), zc), pr * math.cos(math.radians(a))) for a in (30, 55, 75, 90)]
            if at == 0: cap.reverse()
            path[at:at] = [c[0] for c in cap]; rr[at:at] = [c[1] for c in cap]
        bm = bmesh.new(); sweep(bm, path, rr, 18); bmesh.ops.scale(bm, vec=Vector((1, (fd + 0.05) / (2 * pr), 1)), space=Matrix.Translation(-B(0, 0, zc)), verts=bm.verts)
        bm.normal_update(); finish('board_pad', m['padding'], bm, sharp=70)

    # the rim: a bar bent into a ring
    bm = bmesh.new(); uvl = bm.loops.layers.uv.verify()
    SEG, TUB = 64, 14
    ring = [[bm.verts.new(B((RC + RIM_T * math.cos(2 * math.pi * j / TUB)) * math.sin(2 * math.pi * i / SEG), RIM_Y + RIM_T * math.sin(2 * math.pi * j / TUB), (RC + RIM_T * math.cos(2 * math.pi * j / TUB)) * math.cos(2 * math.pi * i / SEG))) for j in range(TUB)] for i in range(SEG)]
    for i in range(SEG):
        for j in range(TUB):
            f = bm.faces.new((ring[i][j], ring[(i + 1) % SEG][j], ring[(i + 1) % SEG][(j + 1) % TUB], ring[i][(j + 1) % TUB]))
            for l, (u, v) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))): l[uvl].uv = (u / SEG * 2 * math.pi * RC, v / TUB * 2 * math.pi * RIM_T)
    bm.normal_update(); finish('rim', m['rim'], bm)
    # what bolts it to the board: a plate, the box its spring is in, a tongue out to the ring with a rib under it
    zr = -RC - RIM_T + 0.006                          # the back of the ring's bar
    mount = [((0, RIM_Y - 0.065, BOARD_Z + 0.014), (0.34, 0.3, 0.028)),
             ((0, RIM_Y - 0.055, (BOARD_Z + 0.028 + zr) / 2), (0.24, 0.12, zr - BOARD_Z - 0.028 + 0.02)),
             ((0, RIM_Y - 0.004, (BOARD_Z + 0.02 - RC) / 2), (0.2, 0.026, -RC - BOARD_Z - 0.02))]
    boxes('rim_mount', mount_mat, mount, bevel=0.008)
    studs = []
    for sx in (-1, 1):
        for sy in (-1, 1):
            x = sx * 0.125; y = RIM_Y - 0.065 + sy * 0.105
            studs.append(([(x, y, BOARD_Z + 0.026), (x, y, BOARD_Z + 0.04), (x, y, BOARD_Z + 0.046)], [0.02, 0.02, 0.012]))
    bars('rim_bolts', m['steel'], studs, segs=6, sharp=40)
    # the two struts from the foot of the plate out under the ring's sides
    bars('rim_struts', mount_mat, [([(sx * 0.11, RIM_Y - 0.185, BOARD_Z + 0.03), (sx * 0.2, RIM_Y - 0.1, -RC * 0.86), (sx * 0.262, RIM_Y - 0.02, -RC * 0.52)], [0.015, 0.014, 0.013]) for sx in (-1, 1)], segs=10)
    # the hooks the net hangs from: under the ring, one for each of the net's chains
    hooks = []
    for i in range(NET_COLS):
        a = 2 * math.pi * i / NET_COLS; sn, cs = math.sin(a), math.cos(a)
        prof = [(RC, RIM_Y - RIM_T + 0.006), (RC, RIM_Y - RIM_T - 0.02), (RC - 0.004, RIM_Y - RIM_T - 0.034), (RC - 0.014, RIM_Y - RIM_T - 0.04), (RC - 0.025, RIM_Y - RIM_T - 0.034), (RC - 0.03, RIM_Y - RIM_T - 0.02)]
        hooks.append(([(r * sn, y, r * cs) for r, y in prof], 0.0062))
    bars('rim_hooks', m['steel'], hooks, segs=6, sharp=60)
    # what of it the ball can hit: the board in its frame, and the plate the rim hangs from
    solid_box(-BOARD_W / 2 - 0.04, BOARD_Y0 - 0.04, BOARD_Z - BOARD_D - 0.015, BOARD_W / 2 + 0.04, BOARD_Y0 + BOARD_H + 0.04, BOARD_Z, 'board')
    solid_box(-0.1, RIM_Y - 0.03, BOARD_Z, 0.1, RIM_Y + 0.005, -RC + 0.03, 'rim')

# =====================================================================================================================
# out it goes
def export(path, objs):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs: o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    # (a piece that carries a colour at each corner keeps it: its look reads its paint from there)
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_apply=True, export_yup=True, export_materials='EXPORT', export_texcoords=True, export_normals=True, export_cameras=False, export_lights=False,
                              export_vertex_color='ACTIVE', export_all_vertex_colors=False)

def write(out, walk, marks=None):
    """Write the level into the folder `out`. `walk`: where a player may stand (x within +-walk[0], z from walk[1] to walk[2]). `marks`: named places the game wants (a lamp, say)."""
    os.makedirs(out, exist_ok=True)
    place = list(COL.objects)
    export(os.path.join(out, 'court.glb'), place)
    tris = sum(len(p.vertices) - 2 for o in place for p in o.data.polygons)
    r = lambda v: round(v, 4) if isinstance(v, float) else v
    json.dump({
        'rim': {'y': RIM_Y, 'r': RIM_R, 't': RIM_T}, 'ball': BALL_R,
        'board': {'z': BOARD_Z, 'w': BOARD_W, 'h': BOARD_H, 'd': BOARD_D, 'y0': BOARD_Y0, 'square': [SQ_W, SQ_H, RIM_Y + 0.02, SQ_T], 'neck': NECK_Y},
        'court': {'halfW': HALF_W, 'baseZ': BASE_Z, 'halfZ': HALF_Z, 'apronZ': APRON_Z, 'keyW': KEY_W, 'ftZ': FT_Z, 'ftR': FT_R, 'arcR': ARC_R, 'arcX': ARC_X},
        'net': {'cols': NET_COLS, 'rows': NET_ROWS, 'len': NET_LEN, 'r0': NET_R0, 'r1': NET_R1, 'y0': NET_Y0},
        'walk': {'x': walk[0], 'z0': walk[1], 'z1': walk[2]},
        'solid': {k: [[r(v) for v in row] for row in rows] for k, rows in SOLID.items()},
        'marks': {k: [r(v) for v in p] for k, p in (marks or {}).items()},
    }, open(os.path.join(out, 'court.json'), 'w'), indent=1)
    print('[level] %s: %d objects, %d triangles' % (out, len(place), tris))
