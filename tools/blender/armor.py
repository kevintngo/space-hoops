# Armour for a rigged chibi: hard, crisp, separate plates, each held by exactly one bone, drawn as one more skinned
# mesh, `armor`, in the same file as the body and its skeleton.
#
#   Blender -b --factory-startup --python tools/blender/armor.py -- <cast dir> <armor.json> <review dir> [--body body.glb] [--only piece,..]
#
# <cast dir> holds model.glb (written back, with the armour in it) and rig.json. The body read is --body (a copy of the
# rig step's own output, kept so the armour can be fitted again and again to the same untouched skin).
#
# Every piece is modelled here by script, in the game's frame (x his left, y up, z the way he faces, metres), from
# rounded primitives whose edges are chamfered by angle: flat panels stay flat, every edge catches a thin worn
# highlight, and each face is one flat paint from a small palette. armor.json says, for each piece: which builder,
# its bone, where it sits as he rests (`at`), how it is turned (`turn`, degrees about x, y, z in that order), its
# `scale`, whether a mirrored twin goes on the other side (`mirror`), and the builder's own measures (`size`).
#
# Where the armour hides his skin completely (the head inside the helmet, the feet inside the boots) that skin is
# removed, so nothing can poke through as he moves.
import bpy, bmesh, json, math, os, sys
import numpy as np
from mathutils import Matrix, Quaternion, Vector, Euler
from mathutils.bvhtree import BVHTree

argv = sys.argv[sys.argv.index('--') + 1:]
CAST, PLAN, REVIEW = argv[0], argv[1], argv[2]
opt = lambda name, d: (argv[argv.index(name) + 1] if name in argv else d)
BODY = opt('--body', os.path.join(CAST, 'model.glb'))
ONLY = opt('--only', None)
SHOTS = opt('--shots', 'all')

# ---- the palette: one swatch per kind of surface. (colour sRGB, roughness, metal, emission)
KINDS = ['paint', 'accent', 'joint', 'visor', 'light', 'edge', 'grille', 'steel', 'trim']
PAL = {
    'paint':  ((0.54, 0.515, 0.48), 0.42, 0.0, 0.0),   # warm light-grey enamel, satin
    'accent': ((0.88, 0.36, 0.07), 0.42, 0.0, 0.0),   # signal orange, satin
    'joint':  ((0.17, 0.17, 0.19), 0.82, 0.0, 0.0),   # graphite joints and seams: matte, ribbed
    'visor':  ((0.035, 0.038, 0.045), 0.06, 0.0, 0.0),  # smoked glass
    'light':  ((1.00, 0.62, 0.18), 0.40, 0.0, 1.0),   # amber status lights
    'edge':   ((0.70, 0.68, 0.64), 0.28, 0.8, 0.0),   # worn edges: the paint rubbed through to the metal
    'grille': ((0.10, 0.10, 0.11), 0.75, 0.2, 0.0),   # vents
    'steel':  ((0.62, 0.63, 0.66), 0.22, 1.0, 0.0),   # bright steel: rods, bolts, pistons
    'trim':   ((0.55, 0.12, 0.12), 0.45, 0.0, 0.0),   # crimson, the jersey's own colour, sparingly
}
K = {k: i for i, k in enumerate(KINDS)}
ATLAS = 256; CELL = 32                                  # an 8 x 8 grid of flat swatches
def swatch_uv(k):
    i = KINDS.index(k); cx, cy = i % 8, i // 8
    return ((cx + 0.5) * CELL / ATLAS, 1 - (cy + 0.5) * CELL / ATLAS)

# ---- game frame <-> Blender frame
G2B = Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
def B(v): return Vector((v[0], -v[2], v[1]))
def Gv(v): return Vector((v[0], v[2], -v[1]))

# =====================================================================================================================
# primitives, in the game's frame, into one bmesh per piece
def add(bm, other, mat=Matrix()):
    me = bpy.data.meshes.new('tmp'); other.to_mesh(me); other.free()
    me.transform(mat); bm.from_mesh(me); bpy.data.meshes.remove(me)

def paint(bm, k):
    for f in bm.faces: f.material_index = K[k]
    return bm

def rbox(size, r=0.01, segs=2, k='paint'):
    """A box `size` (x, y, z) about the origin with its edges rounded to radius r."""
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0)
    for v in bm.verts: v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    if r > 0: bmesh.ops.bevel(bm, geom=list(bm.edges), offset=r, segments=segs, profile=0.5, affect='EDGES', clamp_overlap=True)
    return paint(bm, k)

def cyl(r, depth, segs=24, k='paint', r2=None, axis='y', bev=0.0):
    """A cylinder along `axis`, centred on the origin."""
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r, radius2=r if r2 is None else r2, depth=depth)
    if bev > 0:
        rims = [e for e in bm.edges if len(e.link_faces) == 2 and abs(e.link_faces[0].normal.dot(e.link_faces[1].normal)) < 0.5]
        bmesh.ops.bevel(bm, geom=rims, offset=bev, segments=2, profile=0.5, affect='EDGES', clamp_overlap=True)
    paint(bm, k)
    # (created along z)
    if axis == 'y': bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'X'))
    elif axis == 'x': bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'Y'))
    return bm

def spow(t, e): return math.copysign(abs(t) ** e, t)

def shell(rad, e1=0.8, e2=0.8, rings=36, segs=64, pole='x', k='paint'):
    """A superellipsoid (rad = half-sizes x, y, z; e < 1 squarer), as a UV sphere whose poles lie on `pole`."""
    bm = bmesh.new(); bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=1.0)
    # (made with its poles on z: turn them onto the axis asked for)
    if pole == 'x': bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(math.pi / 2, 3, 'Y'))
    elif pole == 'y': bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(-math.pi / 2, 3, 'X'))
    for v in bm.verts:
        d = v.co.normalized()
        f = (abs(d.x / rad[0]) ** (2 / e2) + abs(d.z / rad[2]) ** (2 / e2)) ** (e2 / e1) + abs(d.y / rad[1]) ** (2 / e1)
        v.co = d * f ** (-e1 / 2)
    return paint(bm, k)

def cut(bm, co, no, keep_above=True):
    """Cut a bmesh by a plane and throw away one side (no is the side kept)."""
    geom = list(bm.verts) + list(bm.edges) + list(bm.faces)
    bmesh.ops.bisect_plane(bm, geom=geom, plane_co=co, plane_no=no, clear_inner=keep_above, clear_outer=not keep_above)
    return bm

def faces_where(bm, test):
    return [f for f in bm.faces if test(f.calc_center_median(), f.normal)]

def raise_(bm, faces, d, k=None, wall='joint'):
    """Lift a region of faces `d` along their normals (negative: sink it), painting the region `k` and its walls `wall`."""
    if not faces: return []
    r = bmesh.ops.extrude_face_region(bm, geom=faces)
    nv = [e for e in r['geom'] if isinstance(e, bmesh.types.BMVert)]
    nf = [e for e in r['geom'] if isinstance(e, bmesh.types.BMFace)]
    bm.normal_update()
    for v in nv:
        n = Vector()
        for f in v.link_faces:
            if f in nf: n += f.normal
        if n.length: v.co += n.normalized() * d
    # (the region's own faces are left where they were by the extrusion: they go, or a sunk region stays covered)
    bmesh.ops.delete(bm, geom=[f for f in faces if f.is_valid], context='FACES_ONLY')
    walls = set()
    for v in nv:
        for f in v.link_faces:
            if f not in nf: walls.add(f)
    for f in walls: f.material_index = K[wall]
    if k:
        for f in nf: f.material_index = K[k]
    return nf

def sweep(path, profile, closed=True, k='paint'):
    """A profile (list of (u, v) in the plane square to the path: u outward from the ring's middle, v up) carried round a
    closed path of points in the xz plane (a ring)."""
    bm = bmesh.new(); rings = []
    n = len(path)
    for i, p in enumerate(path):
        a, b = Vector(path[i - 1]), Vector(path[(i + 1) % n])
        t = (b - a); t.y = 0; t.normalize()
        out = Vector((t.z, 0, -t.x))                     # in the plane, square to the path
        if out.dot(Vector(p)) < 0: out = -out
        rings.append([bm.verts.new(Vector(p) + out * u + Vector((0, v, 0))) for u, v in profile])
    m = len(profile)
    for i in range(n if closed else n - 1):
        A, Bv = rings[i], rings[(i + 1) % n]
        for j in range(m):
            bm.faces.new((A[j], A[(j + 1) % m], Bv[(j + 1) % m], Bv[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return paint(bm, k)

def tube(path_r, sides=8, k='paint', start=0.0, flat=1.0):
    """A tube down -y: path_r = [(y, rx, rz), ...] its rings, each a rounded polygon of `sides` (flat: how far the
    corners are cut, 1 a plain polygon). Open at both ends (a solidify makes it a wall)."""
    bm = bmesh.new(); rings = []
    for y, rx, rz in path_r:
        ring = []
        for s in range(sides):
            a = (s + 0.5 + start) / sides * 2 * math.pi
            ring.append(bm.verts.new((math.sin(a) * rx, y, math.cos(a) * rz)))
        rings.append(ring)
    for i in range(len(rings) - 1):
        A, Bv = rings[i], rings[i + 1]
        for s in range(sides): bm.faces.new((A[s], A[(s + 1) % sides], Bv[(s + 1) % sides], Bv[s]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    # (outward)
    for f in bm.faces:
        c = f.calc_center_median(); c.y = 0
        if f.normal.dot(c) < 0: f.normal_flip()
    return paint(bm, k)

# =====================================================================================================================
# the pieces. Each takes its `size` from armor.json and returns a bmesh in its own frame.
def thick(bm, t, rim='joint'):
    """Give an open surface a wall `t` thick, inward; the new rim faces are painted `rim`."""
    before = set(bm.faces)
    bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=t)
    for f in bm.faces:
        if f not in before:
            # (the inner skin keeps its paint; the faces round the open edges are the rim)
            pass
    bm.normal_update()
    # the rim: faces with an edge on what was the open border are narrow strips; paint every face no wider than the wall
    for f in bm.faces:
        if f in before: continue
        e = sorted(x.calc_length() for x in f.edges)
        if e[0] <= t * 1.6: f.material_index = K[rim]
    return bm

def band(rad, e1, e2, rings, segs, pole, planes, t, k):
    """A strip of a superellipsoid's skin between cutting planes (each (point, normal kept)), given a wall: a strap, a cap."""
    bm = shell(rad, e1, e2, rings=rings, segs=segs, pole=pole, k=k)
    for co, no in planes: cut(bm, Vector(co), Vector(no))
    return thick(bm, t, k)

def ring(rx, rz, y0, y1, sides, k, t=0.008, start=0.0):
    """A band round the y axis, (rx, rz) its outer half-sizes, from y0 to y1, `t` thick."""
    path = [(math.sin(a) * (rx - t / 2) / rx * rx, 0, math.cos(a) * (rz - t / 2)) for a in np.linspace(0, 2 * math.pi, sides, endpoint=False)]
    h = y1 - y0; prof = [(-t / 2, 0), (t / 2, 0), (t / 2, h), (-t / 2, h)]
    bm = sweep(path, prof, k=k)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, y0, 0))
    return bm

def helmet(S):
    rx, ry, rz = S['r']
    bm = shell((rx, ry, rz), S.get('e1', 0.75), S.get('e2', 0.8), rings=S.get('rings', 24), segs=S.get('segs', 44), pole='x')
    th = lambda c: math.degrees(math.atan2(c.y, c.z))            # angle round the x axis, from straight ahead, up +
    # the open bottom: cut flat, a little higher at the back than the chin
    cut(bm, Vector((0, S['bottom'], 0)), Vector((0, 1, S.get('tilt', 0.18))).normalized())
    vis = S['visor']                                               # [half width, angle low, angle high]
    inside = lambda c, w, a0, a1: abs(c.x) < w and a0 < th(c) < a1 and c.z > 0
    # the visor: one smooth dark recess
    raise_(bm, faces_where(bm, lambda c, n: inside(c, vis[0], vis[1], vis[2])), -S.get('sink', 0.014), 'visor', 'joint')
    # the brow: a thick plate over the visor that juts forward (its silhouette is the helmet's from the side)
    br = S['brow']
    raise_(bm, faces_where(bm, lambda c, n: inside(c, br[0], br[1], br[2])), br[3], 'paint', 'paint')
    # the chin guard
    ch = S['chin']
    raise_(bm, faces_where(bm, lambda c, n: inside(c, ch[0], ch[1], ch[2])), ch[3], 'paint', 'paint')
    # a crest plate down the middle, from the brow over the top to the back, between two orange stripes
    cr = S['crest']
    raise_(bm, faces_where(bm, lambda c, n: abs(c.x) < cr[0] and (th(c) > br[2] + 2 or c.z < 0) and (c.y > cr[1] or (c.z < 0 and c.y > S['bottom'] + 0.075))), cr[2], 'paint', 'joint')
    st = S['stripe']
    for f in faces_where(bm, lambda c, n: st[0] < abs(c.x) < st[1] and (th(c) > br[2] + 2 or c.z < 0) and (c.y > st[2] or (c.z < 0 and c.y > S['bottom'] + 0.075))): f.material_index = K['accent']
    # (down the back they run all the way to the rim: stopped short there, two orange bars read as a pair of eyes)
    # a dark skirt turned in round the open bottom, so the shell has a wall's thickness where it ends
    edges = [e for e in bm.edges if e.is_boundary]
    r = bmesh.ops.extrude_edge_only(bm, edges=edges)
    for v in [x for x in r['geom'] if isinstance(x, bmesh.types.BMVert)]:
        flat = Vector((v.co.x, 0, v.co.z)); v.co -= flat.normalized() * 0.014; v.co.y += 0.006
    for f in [x for x in r['geom'] if isinstance(x, bmesh.types.BMFace)]: f.material_index = K['joint']
    # ear cans: a drum each side with an orange ring and a vented face
    ex, ey, ez, er = S['ear']
    for sg in (1, -1):
        add(bm, cyl(er, 0.05, 22, 'paint', axis='x', bev=0.006), Matrix.Translation((sg * ex, ey, ez)))
        add(bm, cyl(er * 1.12, 0.022, 22, 'accent', axis='x', bev=0.004), Matrix.Translation((sg * (ex - 0.022), ey, ez)))
        add(bm, cyl(er * 0.68, 0.012, 18, 'grille', axis='x'), Matrix.Translation((sg * (ex + 0.022), ey, ez)))
        for j in range(-2, 3):
            add(bm, rbox((0.008, 0.007, er * 1.1 * math.sqrt(max(0.05, 1 - (j / 3.2) ** 2))), 0.002, 1, 'paint'), Matrix.Translation((sg * (ex + 0.027), ey + j * 0.018, ez)))
    # the antenna, on his left only: a rod from the ear can, leaning back
    a = S['antenna']                                                # [length, lean (deg, - back)]
    base = Matrix.Translation((ex + 0.005, ey, ez)) @ Matrix.Rotation(math.radians(a[1]), 4, 'X')
    add(bm, cyl(0.007, a[0], 8, 'steel', axis='y'), base @ Matrix.Translation((0, a[0] / 2 + er * 0.6, 0)))
    add(bm, cyl(0.013, 0.035, 10, 'joint', axis='y', bev=0.003), base @ Matrix.Translation((0, er * 0.6 + 0.02, 0)))
    add(bm, cyl(0.011, 0.016, 10, 'accent', axis='y', bev=0.003), base @ Matrix.Translation((0, er * 0.6 + a[0], 0)))
    # two small amber status lights on the chin guard, on his left (the visor itself is a screen: the game draws his
    # face there). Each sits on the plate where a ray from in front meets it.
    bm.normal_update(); tree = BVHTree.FromBMesh(bm)
    lx, ly = S['lights']
    for i in range(2):
        hit, n, _, _ = tree.ray_cast(Vector((lx + i * 0.024, ly, 1.0)), Vector((0, 0, -1)))
        if hit is None: continue
        add(bm, cyl(0.0075, 0.01, 10, 'light', axis='z'), Matrix.Translation(hit) @ Vector((0, 0, 1)).rotation_difference(n).to_matrix().to_4x4())
    return bm

def collar(S):
    w, d, y, h, t = S['ring']                                      # half width, half depth, height, band height, thickness
    path = [(math.sin(a) * w, y, math.cos(a) * d + S.get('z', 0)) for a in np.linspace(0, 2 * math.pi, 32, endpoint=False)]
    r = t / 2; prof = [(-r, -h / 2), (r, -h / 2), (r + 0.004, 0), (r, h / 2), (-r, h / 2), (-r - 0.002, 0)]
    bm = sweep(path, prof, k='paint')
    # segment seams round the ring
    for f in bm.faces:
        c = f.calc_center_median(); a = math.degrees(math.atan2(c.x, c.z - S.get('z', 0))) % 45
        if a < 3 or a > 42: f.material_index = K['joint']
    # the chest unit at the neckline, with an amber light bar
    cx, cy, cz, cw, ch, cd = S['chest']
    add(bm, rbox((cw, ch, cd), 0.009, 2, 'paint'), Matrix.Translation((cx, cy, cz)))
    add(bm, rbox((cw * 0.9, ch * 0.28, cd * 0.4), 0.004, 1, 'joint'), Matrix.Translation((cx, cy - ch * 0.48, cz + 0.002)))
    add(bm, rbox((cw * 0.75, ch * 0.42, 0.006), 0.002, 1, 'joint'), Matrix.Translation((cx, cy + ch * 0.05, cz + cd / 2 - 0.002)))
    add(bm, rbox((cw * 0.55, ch * 0.22, 0.01), 0.003, 1, 'light'), Matrix.Translation((cx, cy + ch * 0.05, cz + cd / 2)))
    return bm

def pack(S):
    w, h, d = S['box']
    bm = rbox((w, h, d), 0.016, 2, 'paint')
    # the face plate, sunk, and an orange stripe down each side of it
    raise_(bm, faces_where(bm, lambda c, n: n.z < -0.9 and abs(c.x) < w * 0.32 and abs(c.y) < h * 0.4), -0.006, 'paint', 'joint')
    for f in faces_where(bm, lambda c, n: n.z < -0.5 and w * 0.36 < abs(c.x) < w * 0.44): f.material_index = K['accent']
    # vents across the plate, a cell light, side pods
    for j in range(3): add(bm, rbox((w * 0.4, 0.008, 0.01), 0.002, 1, 'grille'), Matrix.Translation((0, h * 0.18 - j * 0.017, -d / 2 - 0.004)))
    add(bm, rbox((w * 0.28, h * 0.1, 0.012), 0.003, 1, 'light'), Matrix.Translation((0, -h * 0.25, -d / 2 - 0.003)))
    for sg in (1, -1):
        add(bm, rbox((0.03, h * 0.7, d * 0.7), 0.008, 2, 'joint'), Matrix.Translation((sg * (w / 2 + 0.008), -h * 0.05, 0.004)))
    # two short exhaust stubs at the bottom
    for sg in (1, -1): add(bm, cyl(0.016, 0.03, 12, 'steel', axis='y', bev=0.003), Matrix.Translation((sg * w * 0.25, -h / 2 - 0.01, -0.004)))
    return bm

def pauldron(S):
    rx, ry, rz = S['r']; o = S['open']; lip = S.get('lip', 0.014)
    bm = shell((rx, ry, rz), 0.7, 0.75, rings=12, segs=24, pole='y')
    cut(bm, Vector((0, o, 0)), Vector((0, 1, 0)))
    # a lip round the rim, standing proud, and an orange band above it (both follow the shell's own rings)
    raise_(bm, faces_where(bm, lambda c, n: c.y < o + lip), 0.007, 'paint', 'paint')
    for f in faces_where(bm, lambda c, n: o + lip + 0.002 < c.y < o + lip + S['band'] and f_is_out(c, n)): f.material_index = K['accent']
    return thick(bm, 0.01, 'joint')

def f_is_out(c, n): return n.dot(c) > 0

def gauntlet(S):
    L, r0, r1, z0 = S['len'], S['r0'], S['r1'], S.get('z', 0)
    rings = [(0.0, r0 * 0.96, r0 * 0.92), (-0.02, r0, r0), (-L * 0.55, (r0 + r1) / 2 * 1.04, (r0 + r1) / 2), (-L, r1, r1 * 0.95)]
    bm = tube(rings, 8, 'paint')
    # the outer plate raised, an orange flash beside it
    raise_(bm, faces_where(bm, lambda c, n: n.x > 0.8 and c.y < -0.025), 0.006, 'paint', 'joint')
    for f in faces_where(bm, lambda c, n: n.x > 0.3 and n.z > 0.3 and c.y < -0.03): f.material_index = K['accent']
    thick(bm, 0.008, 'joint')
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, z0))
    # the wrist cuff, dark, and a ring at the elbow
    add(bm, ring(r1 * 1.07, r1 * 1.03, -L - 0.012, -L + 0.012, 16, 'joint', 0.01), Matrix.Translation((0, 0, z0)))
    add(bm, ring(r0 * 1.05, r0 * 1.0, -0.02, 0.0, 16, 'joint', 0.008), Matrix.Translation((0, 0, z0)))
    return bm

def greave(S):
    top, bot, rx, rz, z0 = S['top'], S['bot'], S['rx'], S['rz'], S.get('z', 0)
    # a shin guard whose front comes to a keel: six sides, a corner on the middle line in front
    mid = bot + (top - bot) * 0.3
    rings = [(top, rx * 0.98, rz), (top - 0.02, rx, rz * 1.04), (mid + 0.012, rx * 0.95, rz * 0.99), (mid - 0.012, rx * 0.94, rz * 0.98), (bot, rx * 0.86, rz * 0.9)]
    bm = tube(rings, 6, 'paint', start=-0.5)
    for f in faces_where(bm, lambda c, n: abs(c.y - mid) < 0.01): f.material_index = K['accent']
    # a raised keel plate down the front
    raise_(bm, faces_where(bm, lambda c, n: n.z > 0.3 and abs(c.y - mid) > 0.013 and c.y < top - 0.021), 0.005, None, 'joint')
    thick(bm, 0.008, 'joint')
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, z0))
    # the knee cap: a rounded plate over the joint, and a disc each side where the knee turns
    kx, ky, kz, kw, kh, kd = S['knee']
    cap = band((kw, kh, kd), 0.6, 0.6, 8, 16, 'z', [((0, 0, 0.0), (0, 0, 1))], 0.012, 'paint')
    raise_(cap, faces_where(cap, lambda c, n: n.z > 0.75 and c.z > kd * 0.8), 0.005, 'paint', 'joint')
    add(bm, cap, Matrix.Translation((kx, ky, kz)) @ Matrix.Rotation(math.radians(-10), 4, 'X'))
    dr, dy = S['disc']
    for sg in (1, -1):
        add(bm, cyl(dr, 0.022, 16, 'paint', axis='x', bev=0.004), Matrix.Translation((sg * (rx * 0.96 + 0.006), dy, z0 - 0.005)))
        add(bm, cyl(dr * 0.55, 0.026, 12, 'accent', axis='x', bev=0.003), Matrix.Translation((sg * (rx * 0.96 + 0.008), dy, z0 - 0.005)))
    return bm

def boot(S):
    w, h0, l = S['sole']                                           # width, sole height, length
    bm = rbox((w, h0, l), 0.016, 2, 'joint')
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, h0 / 2, 0))
    # tread: grooves across the sole's side
    for j in range(7): add(bm, rbox((w + 0.004, h0 * 0.35, 0.012), 0.002, 1, 'grille'), Matrix.Translation((0, h0 * 0.35, -l / 2 + l * (j + 0.5) / 7)))
    rx, ry, rz = S['upper']; uz = S.get('uz', 0)
    E = (0.55, 0.7)
    up = shell((rx, ry, rz), *E, rings=14, segs=26, pole='x')
    cut(up, Vector((0, 0.0, 0)), Vector((0, 1, 0)))
    add(bm, up, Matrix.Translation((0, h0, uz)))
    # an orange strap over the instep, and an orange heel cup: strips of a slightly larger skin, cut clean
    sz = S['strap']; g = 0.012
    add(bm, band((rx + g, ry + g, rz + g), *E, 14, 26, 'x', [((0, 0.03, 0), (0, 1, 0)), ((0, 0, sz[0]), (0, 0, 1)), ((0, 0, sz[1]), (0, 0, -1))], g, 'accent'), Matrix.Translation((0, h0, uz)))
    add(bm, band((rx + 0.008, ry + 0.008, rz + 0.008), *E, 14, 26, 'x', [((0, 0.005, 0), (0, 1, 0)), ((0, 0, -rz * 0.62), (0, 0, -1))], 0.008, 'accent'), Matrix.Translation((0, h0, uz)))
    # the shaft round the ankle, with a dark cuff at its top
    sx, sy0, sy1, sr, szz = S['shaft']
    shaft = thick(tube([(sy1, sr * 1.0, sr * 1.05), (sy1 - 0.015, sr * 1.04, sr * 1.08), (sy0, sr * 1.12, sr * 1.15)], 8, 'paint'), 0.008, 'joint')
    add(bm, shaft, Matrix.Translation((sx, 0, szz)))
    add(bm, ring(sr * 1.06, sr * 1.1, sy1 - 0.02, sy1 + 0.004, 16, 'joint', 0.012), Matrix.Translation((sx, 0, szz)))
    # the ankle disc on the outside
    ax, ay, az, ar = S['ankle']
    add(bm, cyl(ar, 0.022, 20, 'paint', axis='x', bev=0.004), Matrix.Translation((ax, ay, az)))
    add(bm, cyl(ar * 0.55, 0.026, 14, 'joint', axis='x', bev=0.003), Matrix.Translation((ax + 0.002, ay, az)))
    return bm

def knuckle(S):
    w, h, d = S['box']
    bm = rbox((w, h, d), 0.01, 2, 'paint')
    for j in range(3): add(bm, rbox((w * 0.26, h * 0.3, d * 0.6), 0.004, 1, 'joint'), Matrix.Translation(((j - 1) * w * 0.31, -h * 0.5, 0)))
    return bm

BUILD = {'helmet': helmet, 'collar': collar, 'pack': pack, 'pauldron': pauldron, 'gauntlet': gauntlet, 'greave': greave, 'boot': boot, 'knuckle': knuckle}

# =====================================================================================================================
# Detail. A second set of uvs, `detail`, is unwrapped over every piece, and a picture is painted on it from where each
# of its texels lies on its piece (in the piece's own frame): panel seams, fasteners, ribbing, tread, stencils and
# labels, and the paint worn off the edges in bold chips. The flat paint stays the palette's (crisp, face by face);
# this only marks it. Channels: r ink (darkens), g wear (the paint gone: bright metal), b orange paint, a cream label.
# The visor's faces get a rectangle of their own in these uvs, laid flat from in front: the game draws his face there.
DET = int(opt('--detail', '2048'))
VISOR_RECT = (0.0, 0.885, 0.3, 0.995)            # (u0, v0, u1, v1) in the detail uvs
VISOR_BOX = (-0.2, -0.2, 0.2, 0.06)              # (x0, y0, x1, y1): the part of the helmet's own front that rectangle shows
FONT = {   # five by seven, stencil plain
    'R': ['11110', '10001', '10001', '11110', '10100', '10010', '10001'], 'O': ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
    'K': ['10001', '10010', '10100', '11000', '10100', '10010', '10001'], '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
    '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'], '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
    'N': ['10001', '11001', '10101', '10011', '10001', '10001', '10001'], 'S': ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
    'T': ['11111', '00100', '00100', '00100', '00100', '00100', '00100'], 'E': ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
    'P': ['11110', '10001', '10001', '11110', '10000', '10000', '10000'], '0': ['01110', '10011', '10101', '10101', '10101', '11001', '01110'],
    '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'], 'V': ['10001', '11011', '01110', '00100', '00000', '00000', '00000'],
    ' ': ['00000'] * 7,
}
def glyphs(s, bold=False):
    """A string as a bitmap (rows from the top, True where inked)."""
    cols = []
    for ch in s:
        g = FONT[ch]
        for c in range(5): cols.append([g[r][c] == '1' for r in range(7)])
        cols.append([False] * 7)
        if bold: cols.append([False] * 7)
    a = np.array(cols[:-1]).T
    if bold: a = a | np.concatenate([np.zeros((7, 1), bool), a[:, :-1]], 1)
    return a

def vnoise(P, f, seed=0):
    """Smooth value noise, 0..1, at points P (n x 3) with cells 1/f across."""
    Q = P * f; i = np.floor(Q).astype(np.int64); t = Q - i; t = t * t * (3 - 2 * t); acc = np.zeros(len(P))
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                a = i + np.array([dx, dy, dz])
                h = (a[:, 0] * 73856093 ^ a[:, 1] * 19349663 ^ a[:, 2] * 83492791 ^ (seed * 2654435761)) & 0xffffffff
                h = ((h ^ (h >> 13)) * 1274126177) & 0xffffffff; h = ((h ^ (h >> 16)) & 0xffff) / 65535.0
                acc += (t[:, 0] if dx else 1 - t[:, 0]) * (t[:, 1] if dy else 1 - t[:, 1]) * (t[:, 2] if dz else 1 - t[:, 2]) * h
    return acc

class Paint:
    """The texels of one piece (own frame L, face directions N, paint kinds K) and what is put on them."""
    def __init__(s, L, N, K, twin):
        s.L, s.N, s.K, s.twin = L, N, K, twin
        s.ink = np.zeros(len(L)); s.wear = np.zeros(len(L)); s.acc = np.zeros(len(L)); s.lab = np.zeros(len(L))
        s.flat = np.isin(K, [K_['paint'], K_['accent'], K_['edge']])
    def frame(s, c, u, v, tol=0.05, facing=0.45):
        """Each texel's place on a little plane at c (u across, v up, u x v facing out), and whether it faces that way."""
        c, u, v = (np.array(a, float) for a in (c, u, v)); n = np.cross(u, v); d = s.L - c
        x, y = d @ u, d @ v
        if s.twin: x = -x
        return x, y, (s.N @ n > facing) & (np.abs(d @ n) < tol) & s.flat
    def stamp(s, c, u, v, h, text, bold=False, amount=1.0, **k):
        bm = glyphs(text, bold); rows, cols = bm.shape; w = h * cols / rows
        x, y, ok = s.frame(c, u, v, **k)
        X = x / w + 0.5; Y = 0.5 - y / h; ok &= (X >= 0) & (X < 1) & (Y >= 0) & (Y < 1)
        xi = np.clip((X * cols).astype(int), 0, cols - 1); yi = np.clip((Y * rows).astype(int), 0, rows - 1)
        hit = ok & bm[yi, xi]; s.ink[hit] = np.maximum(s.ink[hit], amount)
    def label(s, c, u, v, w, h, **k):
        """A cream warning label: an inked border, a bold bar and lines of small print."""
        x, y, ok = s.frame(c, u, v, **k); ok &= (np.abs(x) < w / 2) & (np.abs(y) < h / 2)
        s.lab[ok] = 1; b = 0.0022
        edge = ok & ((np.abs(x) > w / 2 - b) | (np.abs(y) > h / 2 - b))
        bar = ok & (y > h / 2 - b - h * 0.28) & (np.abs(x) < w / 2 - b * 1.8)
        lines = ok & (y < h / 2 - h * 0.36 - b) & (y > -h / 2 + b * 1.8) & (np.abs(x) < w / 2 - b * 2) & (np.mod(y + h / 2, 0.0042) < 0.0019) & (np.mod(x * 37 + np.floor(y / 0.0042) * 0.3, 1) < 0.8)
        s.ink[edge | bar | lines] = 1
    def hazard(s, c, u, v, w, h, **k):
        """Orange and black diagonal ticks."""
        x, y, ok = s.frame(c, u, v, **k); ok &= (np.abs(x) < w / 2) & (np.abs(y) < h / 2)
        s.acc[ok] = 1; s.ink[ok & (np.mod(x + y, 0.014) < 0.007)] = 1
    def rivet(s, c, n, r=0.0042):
        """A round head of bare metal with a dark ring round it."""
        c, n = np.array(c, float), np.array(n, float); n /= np.linalg.norm(n); d = s.L - c
        along = d @ n; r2 = np.linalg.norm(d - np.outer(along, n), axis=1)
        ok = (np.abs(along) < 0.03) & (s.N @ n > 0.3) & s.flat
        s.wear[ok & (r2 < r)] = 1; s.ink[ok & (r2 < r * 0.35)] = 0.6
        ring = ok & (r2 >= r) & (r2 < r * 1.5); s.ink[ring] = np.maximum(s.ink[ring], 1)
    def seam(s, n, off, w=0.0032, where=True, amount=1.0):
        """A panel line where the plane x.n = off crosses the piece."""
        hit = (np.abs(s.L @ np.array(n, float) - off) < w / 2) & where & s.flat; s.ink[hit] = np.maximum(s.ink[hit], amount)
    def ribs(s, count, amount=0.55, where=True):
        """The matte graphite ribbed, round the piece's own up and down line."""
        a = np.arctan2(s.L[:, 0], s.L[:, 2]) / (2 * math.pi) * count
        hit = (s.K == K_['joint']) & (np.abs(s.N[:, 1]) < 0.6) & (np.mod(a, 1) < 0.38) & where; s.ink[hit] = np.maximum(s.ink[hit], amount)
    def scuff(s, where, seed=1, amount=0.45):
        n = vnoise(s.L * np.array([1.0, 3.0, 1.0]), 45, seed); hit = where & (n > 0.8) & s.flat; s.ink[hit] = np.maximum(s.ink[hit], amount)
K_ = K

X_, Y_, Z_, NX, NY, NZ = (1, 0, 0), (0, 1, 0), (0, 0, 1), (-1, 0, 0), (0, -1, 0), (0, 0, -1)
def deco_helmet(P):
    x, y, z = P.L.T
    for sg in (1, -1):
        # a panel round each ear can, fastened at four corners, and a seam behind it down the side
        ey, ez = -0.02, -0.01; rr = np.hypot(y - ey, z - ez)
        P.seam((0, 0, 0), 0, where=(sg * x > 0.15) & (np.abs(rr - 0.112) < 0.0017))
        for a in (45, 135, 225, 315):
            yy, zz = ey + 0.112 * math.sin(math.radians(a)) * 0.82, ez + 0.112 * math.cos(math.radians(a)) * 0.82
            P.rivet((sg * 0.25, yy, zz), (sg, 0, 0))
        P.seam(Z_, -0.135, where=(sg * x > 0.12) & (y > -0.16) & (y < 0.16))
        # the brow plate bolted at its ends
        P.rivet((sg * 0.19, 0.078, 0.2), (sg * 0.3, 0.1, 1))
    # his name across the crest, at the back; his number on the left of the back, a label and ticks on the right
    P.stamp((0, -0.035, -0.27), NX, Y_, 0.024, 'ROOK')
    P.stamp((0.152, -0.055, -0.232), NX, Y_, 0.046, '21', bold=True)
    P.label((-0.152, -0.025, -0.232), NX, Y_, 0.052, 0.032)
    P.hazard((-0.152, -0.085, -0.225), NX, Y_, 0.06, 0.016)
    # small print on the brow's front, a label on its other end; vent slots in the chin
    P.stamp((0.15, 0.08, 0.25), X_, Y_, 0.016, 'R-21')
    P.label((-0.15, 0.078, 0.25), X_, Y_, 0.036, 0.02)
    for j in range(3): P.seam(Y_, -0.188 - j * 0.011, w=0.0045, where=(x < -0.035) & (x > -0.09) & (z > 0))

def deco_collar(P):
    for sg in (1, -1): P.rivet((sg * 0.038, 1.056, 0.125), Z_, 0.0038)
    P.ribs(40)

def deco_pack(P):
    for sx in (1, -1):
        for sy in (1, -1): P.rivet((sx * 0.068, sy * 0.046, -0.035), NZ, 0.0045)
    P.stamp((0, 0.07, 0.0), NX, Z_, 0.022, 'ROOK', tol=0.03)
    P.hazard((0, -0.048, -0.032), NX, Y_, 0.1, 0.01, tol=0.02)
    P.label((0.108, -0.007, 0.004), NZ, Y_, 0.032, 0.042, tol=0.02)
    P.label((-0.108, -0.007, 0.004), Z_, Y_, 0.032, 0.042, tol=0.02)
    P.seam(X_, 0, w=0.003, where=(P.L[:, 1] > 0.06))

def deco_pauldron(P):
    P.stamp((0.085, 0.026, 0), NZ, Y_, 0.03, '21', bold=True)
    P.seam(X_, 0.0, where=(P.L[:, 1] > 0.035))
    for sz in (1, -1): P.rivet((0.045, 0.045, sz * 0.06), (0.4, 0.6, sz * 0.6), 0.004)

def deco_gauntlet(P):
    x, y, z = P.L.T
    for yy in (-0.042, -0.118): P.rivet((0.088, yy, 0), X_, 0.0042)
    P.seam(Y_, -0.08, where=(P.N[:, 0] > 0.8))
    s2 = math.sqrt(0.5)
    P.stamp((s2 * 0.084, -0.085, s2 * 0.084), (s2, 0, -s2), Y_, 0.012, 'V')
    P.stamp((s2 * 0.084, -0.104, s2 * 0.084), (s2, 0, -s2), Y_, 0.012, 'V')
    P.hazard((0, -0.124, 0.08), X_, Y_, 0.05, 0.012)
    P.label((0, -0.05, 0.082), X_, Y_, 0.032, 0.022)
    P.ribs(36)

def deco_greave(P):
    x, y, z = P.L.T
    P.stamp((0, -0.045, 0.1), X_, Y_, 0.014, 'V', tol=0.04)
    P.stamp((0, -0.065, 0.1), X_, Y_, 0.014, 'V', tol=0.04)
    for sg in (1, -1): P.rivet((sg * 0.092, -0.13, 0), (sg, 0, 0), 0.004)
    P.seam(X_, 0, where=(P.N[:, 2] < -0.5))
    P.label((0.094, -0.08, 0.0), NZ, Y_, 0.036, 0.02, tol=0.03)
    P.scuff((P.N[:, 2] > 0.5) & (y < -0.11), seed=7, amount=0.3)

def deco_boot(P):
    x, y, z = P.L.T
    # the sole: chevron lugs under it, ribbed round its sides
    under = (P.K == K_['joint']) & (P.N[:, 1] < -0.7)
    lug = np.mod((z + np.abs(x) * 0.75) / 0.026, 1) < 0.42
    border = (np.abs(x) > 0.105) | (np.abs(z) > 0.17)
    P.ink[under & lug & ~border] = 0.9
    P.ribs(90, 0.5, where=(y < 0.045))
    # a toe cap's seam, his number on the heel, his name low on the outside, rivets at the strap's ends
    P.seam(Z_, 0.128, where=(y > 0.045))
    P.stamp((0, 0.09, -0.2), NX, Y_, 0.03, '21', bold=True)
    P.stamp((0.123, 0.066, -0.05), NZ, Y_, 0.014, 'ROOK', tol=0.03)
    for sg in (1, -1): P.rivet((sg * 0.124, 0.074, 0.033), (sg, 0.3, 0), 0.0045)
    P.scuff((z > 0.15) & (P.N[:, 2] > 0.4) & (y < 0.1), seed=9, amount=0.3)

DECO = {'helmet': deco_helmet, 'collar': deco_collar, 'pack': deco_pack, 'pauldron': deco_pauldron, 'gauntlet': deco_gauntlet, 'greave': deco_greave, 'boot': deco_boot}

def detail(ob):
    """Unwrap the detail uvs, paint the detail picture, and leave it as <cast>/armor-detail.png (and a copy for review)."""
    from mathutils.kdtree import KDTree
    me = ob.data; S_ = DET
    nP = len(me.polygons)
    kind = np.zeros(nP, int); me.attributes['kind'].data.foreach_get('value', kind)
    pid = np.zeros(nP, int); me.attributes['pid'].data.foreach_get('value', pid)
    lp = np.zeros(len(me.vertices) * 3); me.attributes['lp'].data.foreach_get('vector', lp); lp = lp.reshape(-1, 3)
    ln = np.zeros(nP * 3); me.attributes['ln'].data.foreach_get('vector', ln); ln = ln.reshape(-1, 3)
    helm = NAMES.index('helmet') if 'helmet' in NAMES else -1
    vis = (kind == K['visor']) & (pid == helm)
    # ---- the uvs: everything but the visor unwrapped by angle and packed below the visor's strip
    pal = me.uv_layers[0]; uvd = me.uv_layers.new(name='detail'); me.uv_layers.active = uvd; pal.active_render = True
    bpy.context.view_layer.objects.active = ob; ob.select_set(True)
    for p, v in zip(me.polygons, vis): p.select = not v
    bpy.ops.object.mode_set(mode='EDIT'); bpy.ops.mesh.select_mode(type='FACE')
    bpy.ops.uv.smart_project(angle_limit=math.radians(55), island_margin=0.0035, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.select_all(action='SELECT')
    bpy.ops.uv.pack_islands(udim_source='CLOSEST_UDIM', rotate=True, margin_method='FRACTION', margin=0.0025, shape_method='CONCAVE')
    bpy.ops.object.mode_set(mode='OBJECT')
    me = ob.data; uvd = me.uv_layers['detail']
    nl = len(me.loops); uv = np.zeros(nl * 2); uvd.data.foreach_get('uv', uv); uv = uv.reshape(-1, 2)
    lv = np.zeros(nl, int); me.loops.foreach_get('vertex_index', lv)
    lpoly = np.zeros(nl, int)
    for p in me.polygons: lpoly[p.loop_start:p.loop_start + p.loop_total] = p.index
    lvis = vis[lpoly]
    uv[~lvis, 1] *= VISOR_RECT[1] - 0.006
    u0, v0, u1, v1 = VISOR_RECT; x0, y0, x1, y1 = VISOR_BOX
    q = lp[lv[lvis]]
    uv[lvis, 0] = u0 + (q[:, 0] - x0) / (x1 - x0) * (u1 - u0)
    uv[lvis, 1] = v0 + (q[:, 1] - y0) / (y1 - y0) * (v1 - v0)
    uvd.data.foreach_set('uv', uv.ravel())
    if vis.any(): print('[armor] visor in the helmet\'s frame: x %.3f..%.3f  y %.3f..%.3f' % (q[:, 0].min(), q[:, 0].max(), q[:, 1].min(), q[:, 1].max()))
    # ---- every texel: which face it is on, and where on its piece
    me.calc_loop_triangles(); nt = len(me.loop_triangles)
    tl = np.zeros(nt * 3, int); me.loop_triangles.foreach_get('loops', tl); tl = tl.reshape(-1, 3)
    tp = np.zeros(nt, int); me.loop_triangles.foreach_get('polygon_index', tp)
    F = np.full((S_, S_), -1, int); Lx = np.zeros((S_, S_, 3))
    px = uv * S_ - 0.5
    for t in range(nt):
        if vis[tp[t]]: continue
        a, b, c = px[tl[t]]
        lo = np.floor(np.minimum(np.minimum(a, b), c) - 1).astype(int); hi = np.ceil(np.maximum(np.maximum(a, b), c) + 1).astype(int)
        lo = np.clip(lo, 0, S_ - 1); hi = np.clip(hi, 0, S_ - 1)
        gx, gy = np.meshgrid(np.arange(lo[0], hi[0] + 1), np.arange(lo[1], hi[1] + 1))
        P = np.stack([gx.ravel(), gy.ravel()], 1).astype(float)
        e0, e1 = b - a, c - a; den = e0[0] * e1[1] - e0[1] * e1[0]
        if abs(den) < 1e-12: continue
        d = P - a; wb = (d[:, 0] * e1[1] - d[:, 1] * e1[0]) / den; wc = (e0[0] * d[:, 1] - e0[1] * d[:, 0]) / den; wa = 1 - wb - wc
        # (a texel counts if its middle is within half a texel of the triangle)
        def dist(w, A, Bv): return w * abs(den) / max(np.linalg.norm(Bv - A), 1e-9)
        inside = (dist(wa, b, c) > -0.5) & (dist(wb, c, a) > -0.5) & (dist(wc, a, b) > -0.5)
        if not inside.any(): continue
        W = np.clip(np.stack([wa, wb, wc], 1)[inside], 0, 1); W /= W.sum(1, keepdims=True)
        X = P[inside].astype(int)
        F[X[:, 1], X[:, 0]] = tp[t]; Lx[X[:, 1], X[:, 0]] = W @ lp[lv[tl[t]]]
    cov = F >= 0; fi = F[cov]
    L = Lx[cov]; Nn = ln[fi]; Kk = kind[fi]; Pi = pid[fi]
    ink = np.zeros(len(L)); wear = np.zeros(len(L)); acc = np.zeros(len(L)); lab = np.zeros(len(L))
    # ---- the edges each piece has, to wear the paint off along them
    for i, name in enumerate(NAMES):
        m = Pi == i
        if not m.any(): continue
        base = name[:-2] if name.endswith('_m') else name
        P = Paint(L[m], Nn[m], Kk[m], name.endswith('_m'))
        kd_pts = []
        for p in me.polygons:
            if pid[p.index] != i or kind[p.index] != K['edge']: continue
            vs = [lp[v] for v in p.vertices]
            for j in range(len(vs)):
                A, Bv = vs[j], vs[(j + 1) % len(vs)]; n = max(1, int(np.linalg.norm(Bv - A) / 0.0015))
                for k in range(n + 1): kd_pts.append(A + (Bv - A) * (k / n))
        if kd_pts:
            kd = KDTree(len(kd_pts))
            for j, pt in enumerate(kd_pts): kd.insert(pt, j)
            kd.balance()
            sel = np.where(np.isin(P.K, [K['paint'], K['accent']]))[0]
            dd = np.array([kd.find(P.L[j])[2] for j in sel])
            n = (vnoise(P.L[sel], 30, i) + 0.35 * vnoise(P.L[sel], 100, i + 50)) / 1.35
            reach = 0.0075 * np.clip((n - 0.62) * 4.0, 0, 1)
            P.wear[sel[(dd < reach) & (reach > 0.0022)]] = 1
        if base in DECO: DECO[base](P)
        ink[m], wear[m], acc[m], lab[m] = P.ink, P.wear, P.acc, P.lab
        print('[armor] detail %-12s %7d texels, %d edge samples' % (name, m.sum(), len(kd_pts)))
    img = np.zeros((S_, S_, 4))
    img[cov] = np.stack([ink, wear, acc, lab], 1)
    # (each island's border grown outward a few texels, so filtering never reaches the blank between islands)
    filled = cov.copy()
    for _ in range(4):
        grow = np.zeros_like(img); cnt = np.zeros((S_, S_))
        for dy, dx in ((0, 1), (0, -1), (1, 0), (-1, 0)):
            sf = np.roll(filled, (dy, dx), (0, 1)); grow += np.roll(img, (dy, dx), (0, 1)) * sf[..., None]; cnt += sf
        new = ~filled & (cnt > 0); img[new] = grow[new] / cnt[new][:, None]; filled |= new
    im = bpy.data.images.new('armor-detail', S_, S_, alpha=True, float_buffer=False)
    im.colorspace_settings.name = 'Non-Color'; im.alpha_mode = 'STRAIGHT'
    im.pixels.foreach_set(img.astype(np.float32).ravel())
    im.file_format = 'PNG'
    for path in (os.path.join(CAST, 'armor-detail.png'), os.path.join(REVIEW, 'armor-detail.png')):
        im.filepath_raw = path; im.save()
    print('[armor] detail %dx%d: %.0f%% of it used' % (S_, S_, 100 * cov.mean()))
    for name in ('lp', 'ln', 'kind', 'pid'): me.attributes.remove(me.attributes[name])

# =====================================================================================================================
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=BODY, bone_heuristic='BLENDER')
rig = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
body = next(o for o in bpy.context.scene.objects if o.type == 'MESH' and o.parent == rig)
for o in list(bpy.context.scene.objects):
    if o not in (rig, body): bpy.data.objects.remove(o, do_unlink=True)
body.name = 'body'
plan = json.load(open(PLAN))
META = json.load(open(os.path.join(CAST, 'rig.json')))
J = {k: Vector(v) for k, v in META['joints'].items()}

# measure the limbs (for the placement file): each limb's line and how thick it is round that line
def limb(name, nxt):
    names = [g.name for g in body.vertex_groups]; gi = names.index(name)
    P = []
    for v in body.data.vertices:
        for g in v.groups:
            if g.group == gi and g.weight > 0.6: P.append(Gv(v.co))
    a, b = J[name], J[nxt]; d = (b - a).normalized()
    rs = [((p - a) - d * (p - a).dot(d)).length for p in P]
    t = [(p - a).dot(d) for p in P]
    print('[measure] %-6s from %s along %s length %.3f  radius median %.3f p90 %.3f max %.3f  (along %.3f..%.3f)' % (
        name, tuple(round(x, 3) for x in a), tuple(round(x, 3) for x in d), (b - a).length, float(np.median(rs)), float(np.percentile(rs, 90)), max(rs), min(t), max(t)))
    q = d.to_track_quat('-Y', 'Z') if False else Vector((0, -1, 0)).rotation_difference(d)
    e = q.to_euler('XYZ'); print('[measure] %-6s turn (deg) %s' % (name, tuple(round(math.degrees(x), 1) for x in e)))
if '--measure' in argv:
    for a, b in (('armL', 'foreL'), ('foreL', 'handL'), ('shinL', 'footL'), ('legL', 'shinL')): limb(a, b)
    sys.exit(0)

# ---- build, place, mirror
def piece_object(name, bm):
    me = bpy.data.meshes.new(name); bm.normal_update(); bm.to_mesh(me); bm.free()
    ob = bpy.data.objects.new(name, me); bpy.context.scene.collection.objects.link(ob)
    for k in KINDS:
        m = bpy.data.materials.get('k_' + k) or bpy.data.materials.new('k_' + k)
        m.diffuse_color = (*[c ** 2.2 for c in PAL[k][0]], 1); ob.data.materials.append(m)
    return ob

def finish(ob, mirror):
    """Chamfer every sharp edge thinly (the chamfer is the worn edge), make it one shading, put it in the game's frame."""
    bpy.context.view_layer.objects.active = ob; ob.select_set(True)
    mod = ob.modifiers.new('chamfer', 'BEVEL'); mod.width = 0.0022; mod.segments = 1; mod.limit_method = 'ANGLE'; mod.angle_limit = math.radians(40)
    mod.material = K['edge']; mod.harden_normals = False; mod.profile = 0.6
    bpy.ops.object.modifier_apply(modifier=mod.name)
    me = ob.data
    for p in me.polygons: p.use_smooth = True
    mod = ob.modifiers.new('normals', 'WEIGHTED_NORMAL'); mod.mode = 'FACE_AREA'; mod.keep_sharp = False; mod.weight = 50
    bpy.ops.object.modifier_apply(modifier=mod.name)
    ob.select_set(False)

pieces = []
for spec in plan['pieces']:
    if ONLY and spec['name'] not in ONLY.split(','): continue
    bm = BUILD[spec['build']](spec.get('size', {}))
    sc = spec.get('scale', 1); sc = Vector(sc) if isinstance(sc, list) else Vector((sc, sc, sc))
    rot = Euler([math.radians(a) for a in spec.get('turn', [0, 0, 0])], 'XYZ').to_matrix().to_4x4()
    Mg = Matrix.Translation(Vector(spec['at'])) @ rot @ Matrix.Diagonal((*sc, 1))
    sides = [(spec['bone'], Matrix())]
    if spec.get('mirror'):
        other = spec['bone'][:-1] + ('R' if spec['bone'].endswith('L') else 'L')
        sides.append((other, Matrix.Diagonal((-1, 1, 1, 1))))
    for i, (bone, Mm) in enumerate(sides):
        b2 = bm.copy() if i < len(sides) - 1 else bm
        name = spec['name'] + ('' if i == 0 else '_m')
        ob = piece_object(name, b2)
        ob.data.transform(G2B @ Mm @ Mg)
        if Mm.determinant() < 0: ob.data.flip_normals()
        finish(ob, i > 0)
        ob['bone'] = bone; ob['hides'] = spec.get('hides', False)
        # (for the detail painted later: where each vertex is in the piece's own frame, which way each face looks there,
        # which piece and which paint. A twin's own frame is its original's, mirrored back.)
        me = ob.data; Mi = np.array((G2B @ Mm @ Mg).inverted())
        co = np.zeros(len(me.vertices) * 3); me.vertices.foreach_get('co', co); co = co.reshape(-1, 3)
        me.attributes.new('lp', 'FLOAT_VECTOR', 'POINT').data.foreach_set('vector', (co @ Mi[:3, :3].T + Mi[:3, 3]).ravel())
        fn = np.zeros(len(me.polygons) * 3); me.polygons.foreach_get('normal', fn); fn = fn.reshape(-1, 3) @ Mi[:3, :3].T
        fn /= np.maximum(np.linalg.norm(fn, axis=1, keepdims=True), 1e-9)
        me.attributes.new('ln', 'FLOAT_VECTOR', 'FACE').data.foreach_set('vector', fn.ravel())
        mi = np.zeros(len(me.polygons), int); me.polygons.foreach_get('material_index', mi)
        me.attributes.new('kind', 'INT', 'FACE').data.foreach_set('value', mi)
        me.attributes.new('pid', 'INT', 'FACE').data.foreach_set('value', np.full(len(me.polygons), len(pieces)))
        pieces.append(ob)
        print('[armor] %-12s on %-6s %5d triangles' % (name, bone, sum(len(p.vertices) - 2 for p in ob.data.polygons)))

# ---- each piece alone, for review (before the paint is packed)
def setup_render(w, h, ortho):
    sc = bpy.context.scene; sc.render.engine = 'BLENDER_WORKBENCH'; sc.display.shading.light = 'STUDIO'
    sc.display.shading.color_type = 'MATERIAL'; sc.display.shading.show_cavity = True; sc.display.shading.cavity_type = 'BOTH'
    sc.display.shading.show_object_outline = False; sc.display.shading.show_specular_highlight = True
    sc.render.resolution_x = w; sc.render.resolution_y = h
    if not sc.world: sc.world = bpy.data.worlds.new('w')
    sc.world.color = (0.16, 0.16, 0.18)
    cam = bpy.data.objects.get('cam')
    if not cam:
        cd = bpy.data.cameras.new('cam'); cd.type = 'ORTHO'; cam = bpy.data.objects.new('cam', cd); sc.collection.objects.link(cam); sc.camera = cam
    cam.data.ortho_scale = ortho
    return sc, cam
def look(cam, centre, yaw, pitch, dist=6):
    d = Vector((math.sin(yaw) * math.cos(pitch), -math.cos(yaw) * math.cos(pitch), math.sin(pitch)))
    cam.location = Vector(centre) + d * dist; cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
os.makedirs(REVIEW, exist_ok=True)
if SHOTS in ('all', 'pieces'):
    for ob in pieces:
        if ob.name.endswith('_m'): continue
        hide = [o for o in bpy.context.scene.objects if o.type == 'MESH' and o != ob]
        for o in hide: o.hide_render = True
        P = np.array([ob.matrix_world @ v.co for v in ob.data.vertices]); c = (P.min(0) + P.max(0)) / 2; r = float(np.ptp(P, 0).max())
        sc, cam = setup_render(700, 700, r * 1.35)
        print('[armor] %-12s box %s .. %s (blender)' % (ob.name, np.round(P.min(0), 3), np.round(P.max(0), 3)))
        for i, (yaw, pitch) in enumerate([(0.7, 0.35), (0, 0), (math.pi / 2, 0), (math.pi - 0.6, 0.3)]):
            look(cam, c, yaw, pitch); sc.render.filepath = os.path.join(REVIEW, 'piece-%s-%d.png' % (ob.name, i)); bpy.ops.render.render(write_still=True)
        for o in hide: o.hide_render = False

# ---- hide the skin the armour covers completely: faces of the bone's own skin wholly inside its piece
names = [g.name for g in body.vertex_groups]
Wb = np.zeros((len(body.data.vertices), len(names)))
for v in body.data.vertices:
    for g in v.groups: Wb[v.index, g.group] = g.weight
dead = set()
for ob in pieces:
    if not ob['hides']: continue
    bm = bmesh.new(); bm.from_mesh(ob.data); bm.transform(ob.matrix_world); tree = BVHTree.FromBMesh(bm); bm.free()
    gi = names.index(ob['bone'])
    for v in body.data.vertices:
        if Wb[v.index, gi] < 0.98: continue
        p = body.matrix_world @ v.co
        # inside if a ray up and a ray along +x both hit the piece an odd number of times... (cheaper: both rays hit it)
        hits = 0
        for d in (Vector((0, 0, 1)), Vector((1, 0, 0)), Vector((-1, 0, 0)), Vector((0, -1, 0)), Vector((0, 1, 0))):
            if tree.ray_cast(p + d * 1e-4, d, 1.0)[0] is not None: hits += 1
        if hits >= 5: dead.add(v.index)
if dead:
    bm = bmesh.new(); bm.from_mesh(body.data)
    bm.verts.ensure_lookup_table()
    gone = [f for f in bm.faces if all(v.index in dead for v in f.verts)]
    bmesh.ops.delete(bm, geom=gone, context='FACES_ONLY')
    loose = [v for v in bm.verts if not v.link_faces]; bmesh.ops.delete(bm, geom=loose, context='VERTS')
    bm.to_mesh(body.data); bm.free()
    print('[armor] hid %d faces of skin under the helmet and boots' % len(gone))

# ---- paint: every face's corners to its swatch; one material from the atlas
for ob in pieces:
    me = ob.data
    uv = me.uv_layers.new(name='UVMap') if not me.uv_layers else me.uv_layers[0]
    for p in me.polygons:
        u = swatch_uv(KINDS[p.material_index])
        for li in p.loop_indices: uv.data[li].uv = u
    for g in list(ob.vertex_groups): ob.vertex_groups.remove(g)
    vg = ob.vertex_groups.new(name=ob['bone']); vg.add(list(range(len(me.vertices))), 1.0, 'REPLACE')
    me.materials.clear()

def image(name, px):
    img = bpy.data.images.new(name, ATLAS, ATLAS, alpha=False)
    img.pixels.foreach_set(np.flipud(px).astype(np.float32).ravel())
    img.file_format = 'PNG'; img.filepath_raw = os.path.join(REVIEW, name + '.png'); img.save()
    return img
col = np.ones((ATLAS, ATLAS, 4)); orm = np.ones((ATLAS, ATLAS, 4)); emi = np.zeros((ATLAS, ATLAS, 4)); emi[..., 3] = 1
for k in KINDS:
    i = KINDS.index(k); x0, y0 = (i % 8) * CELL, (i // 8) * CELL
    c, rgh, met, e = PAL[k]
    col[y0:y0 + CELL, x0:x0 + CELL, :3] = c                       # (sRGB values: the image is tagged sRGB)
    orm[y0:y0 + CELL, x0:x0 + CELL, :3] = (1, rgh, met)
    emi[y0:y0 + CELL, x0:x0 + CELL, :3] = np.array(c) * e
iC = image('armor-color', col); iO = image('armor-orm', orm); iO.colorspace_settings.name = 'Non-Color'; iE = image('armor-glow', emi)
mat = bpy.data.materials.new('armor'); mat.use_nodes = True
nt = mat.node_tree; bsdf = nt.nodes['Principled BSDF']
tC = nt.nodes.new('ShaderNodeTexImage'); tC.image = iC; tC.interpolation = 'Closest'
tO = nt.nodes.new('ShaderNodeTexImage'); tO.image = iO; tO.interpolation = 'Closest'
tE = nt.nodes.new('ShaderNodeTexImage'); tE.image = iE; tE.interpolation = 'Closest'
sep = nt.nodes.new('ShaderNodeSeparateColor')
nt.links.new(tC.outputs['Color'], bsdf.inputs['Base Color'])
nt.links.new(tO.outputs['Color'], sep.inputs['Color'])
nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness']); nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
nt.links.new(tE.outputs['Color'], bsdf.inputs['Emission Color']); bsdf.inputs['Emission Strength'].default_value = 1.0

# ---- one mesh, bound to the skeleton
NAMES = [ob.name for ob in pieces]
bpy.ops.object.select_all(action='DESELECT')
for ob in pieces: ob.select_set(True)
bpy.context.view_layer.objects.active = pieces[0]
bpy.ops.object.join()
armor = bpy.context.view_layer.objects.active; armor.name = 'armor'; armor.data.name = 'armor'
armor.data.materials.append(mat)
armor.parent = rig; arm = armor.modifiers.new('Armature', 'ARMATURE'); arm.object = rig
tris = sum(len(p.vertices) - 2 for p in armor.data.polygons)
print('[armor] armour %d triangles, body %d triangles' % (tris, sum(len(p.vertices) - 2 for p in body.data.polygons)))
detail(armor)

bpy.ops.object.select_all(action='DESELECT')
for o in (rig, body, armor): o.select_set(True)
DST = os.path.join(CAST, 'model.glb')
bpy.ops.export_scene.gltf(filepath=DST, use_selection=True, export_skins=True, export_animations=False, export_yup=True, export_apply=False,
                          export_image_format='WEBP', export_image_quality=90)
print('[armor] wrote', DST)

# ---- the whole of him: turning round at rest, and bent the way the game bends him
if SHOTS in ('all', 'figure', 'pose'):
    sc, cam = setup_render(700, 900, 1.95)
    sc.display.shading.color_type = 'TEXTURE'
    for img in bpy.data.images: pass
    C = (0, 0, 0.8)
    if SHOTS != 'pose':
        for i in range(8):
            look(cam, C, i * math.pi / 4, 0.08); sc.render.filepath = os.path.join(REVIEW, 'turn-%d.png' % i); bpy.ops.render.render(write_still=True)
    def turn(name, axis, angle):                     # about an axis in the game's frame, as he rests
        pb = rig.pose.bones[name]; bone = pb.bone
        R = Quaternion(B(axis), angle).to_matrix().to_4x4()
        ml = bone.matrix_local
        pb.matrix_basis = ml.inverted() @ Matrix.Translation(ml.translation) @ R @ Matrix.Translation(-ml.translation) @ ml
    def rest():
        for pb in rig.pose.bones: pb.matrix_basis = Matrix()
    def pose(nm, moves, views):
        rest()
        # (parents first: each turn is about the bone's own resting place, in the frame its parent has already moved it to)
        for name, axis, angle in moves: turn(name, axis, angle)
        bpy.context.view_layer.update()
        for v, yaw in views:
            look(cam, C, yaw, 0.1); sc.render.filepath = os.path.join(REVIEW, '%s_%s.png' % (nm, v)); bpy.ops.render.render(write_still=True)
    pose('shot', [('armR', (1, 0, 0), -2.3), ('foreR', (1, 0, 0), -0.9), ('armL', (1, 0, 0), -1.9), ('foreL', (1, 0, 0), -1.2), ('handR', (1, 0, 0), 0.5),
                  ('legL', (1, 0, 0), -1.0), ('shinL', (1, 0, 0), 1.2), ('torso', (1, 0, 0), -0.1), ('head', (0, 1, 0), 0.5)],
         [('front', 0.5), ('side', math.pi / 2), ('back', math.pi - 0.5)])
    pose('crouch', [('armR', (0, 0, 1), -0.7), ('armL', (0, 0, 1), 0.9), ('foreL', (1, 0, 0), -1.3), ('foreR', (1, 0, 0), -0.6),
                    ('legL', (1, 0, 0), -0.9), ('shinL', (1, 0, 0), 1.3), ('legR', (1, 0, 0), 0.5), ('shinR', (1, 0, 0), 0.9), ('torso', (1, 0, 0), 0.35), ('head', (1, 0, 0), -0.3)],
         [('front', 0.4), ('side', math.pi / 2), ('back', math.pi + 0.4)])
    pose('reach', [('armR', (0, 0, 1), -2.6), ('armL', (0, 0, 1), 2.6), ('head', (1, 0, 0), 0.35), ('torso', (0, 1, 0), 0.4),
                   ('legL', (1, 0, 0), 0.6), ('shinL', (1, 0, 0), 0.4), ('footL', (1, 0, 0), 0.6)],
         [('front', 0.3), ('side', -math.pi / 2), ('back', math.pi - 0.3)])
    rest()
