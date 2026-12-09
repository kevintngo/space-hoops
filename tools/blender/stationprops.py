# Bay 07's scenery, modelled by script: the cargo, the machines and the furniture that stand in the hall, the drones
# that hover in it, and what drifts outside its window. Nothing here comes from a picture: each piece is put together
# from boxes, turned shapes, swept bars and cut plates, with its edges eased so they catch the light.
#
# A piece is split by KIND OF SURFACE, not by part: every face wears one of a handful of materials (enamel paint,
# matte rubber and cloth, glass, lamp, screen, bare steel ...) and carries its own colour at each corner. So a look in
# the game paints a whole roomful of different things with one material, reading the colour from the corner:
#   rgb  the paint (as light sees it)
#   a    how open that corner is: 1 out in the open, toward 0 in a crevice or under the piece (for shade and grime)
#
# The hall's script uses it like this (the game's axes, as everywhere):
#   import stationprops as SP
#   SP.stand('team-bench', x, z, face, y=0)     a piece standing in the hall, merged with the others by material
#   SP.hang('ref-drone', 'drone_00', (x, y, z)) a piece with a node of its own, centred on its middle, for the game to move
#   SP.flush()                                  once, before kit.write(): the standing pieces become objects props_<material>
#
# By itself it draws the pieces, to be looked at:
#   blender -b --factory-startup --python tools/blender/stationprops.py -- <folder> [kind ...]
#
# Inside a piece Blender's own axes are used: +X is the piece's front, +Z is up, and it stands on z = 0 over the origin.
import math
import os
import random
import sys
import zlib

import bmesh
import bpy
from mathutils import Matrix, Quaternion, Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import B, COL, mat  # noqa: E402

# ---- the palette, as light sees it (the same paints as the hall's own: levels/station.ts) ----
def hexc(h):
    """A colour as a screen stores it ('#e8dcc0') -> as light sees it."""
    h = h.lstrip('#')
    def lin(c):
        c = c / 255.0
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return tuple(lin(int(h[i:i + 2], 16)) for i in (0, 2, 4))

ORANGE = (0.62, 0.12, 0.018)
CREAM = (0.62, 0.56, 0.42)
BONE = (0.46, 0.42, 0.33)
TEAL = (0.035, 0.16, 0.16)
SEA = (0.06, 0.3, 0.27)
YELLOW = (0.74, 0.46, 0.012)
RED = (0.42, 0.03, 0.02)
BLUEGREY = (0.2, 0.27, 0.33)
PALE = (0.42, 0.5, 0.56)
NAVY = (0.02, 0.04, 0.085)
GRAPHITE = (0.032, 0.034, 0.038)
INK = (0.012, 0.012, 0.014)
OLIVE = (0.1, 0.12, 0.05)
MUSTARD = (0.5, 0.3, 0.03)
WHITE = (0.8, 0.8, 0.78)
RUBBER = (0.018, 0.018, 0.02)
STEEL = (0.5, 0.52, 0.54)          # (bare metal takes its colour from its material: this is only for the drawings)
AMBER = (1.0, 0.46, 0.09)
GREEN = (0.15, 1.0, 0.3)
CYAN = (0.3, 0.85, 1.0)
REDLAMP = (1.0, 0.06, 0.02)
PINK = (0.95, 0.3, 1.0)
WARM = (1.0, 0.72, 0.42)

def shade(c, k): return tuple(min(max(v * k, 0.0), 4.0) for v in c)
def mix(a, b, t): return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))

# ---- a piece: its faces gathered by material ----
class Soup:
    """Loose faces of one material: corners' places, which corners make each face, and each corner's colour and uv."""
    def __init__(self):
        self.v = []; self.f = []; self.c = []; self.uv = []; self.own_uv = []
        self.uv2 = []          # (only some soups: a second uv set, a pair of numbers at each corner; empty when not used)
    def add(self, other, M=None):
        n = len(self.v)
        if self.uv2 or other.uv2:
            self.uv2 = (self.uv2 or [(0.0, 0.0)] * len(self.c)) + (other.uv2 or [(0.0, 0.0)] * len(other.c))
        self.v += [(M @ Vector(p))[:] for p in other.v] if M is not None else other.v
        self.f += [tuple(i + n for i in f) for f in other.f]
        self.c += other.c; self.uv += other.uv; self.own_uv += other.own_uv

def _frame(axis):
    """A turn that carries +Z onto `axis`."""
    a = Vector(axis).normalized()
    return Vector((0, 0, 1)).rotation_difference(a).to_matrix().to_4x4()

def _rot(rot):
    if rot is None: return None
    if isinstance(rot, Matrix): return rot.to_4x4()
    if isinstance(rot, Quaternion): return rot.to_matrix().to_4x4()
    from mathutils import Euler
    return Euler([math.radians(a) for a in rot], 'XYZ').to_matrix().to_4x4()     # (degrees about x, y, z)

class Piece:
    def __init__(self, kind):
        self.kind = kind; self.soups = {}; self.at = Matrix.Identity(4); self.stack = []

    # -- where the next shapes go: a frame pushed for a sub-assembly (a wheel, a seat) and popped after --
    def push(self, loc=(0, 0, 0), rot=None, scale=1.0):
        self.stack.append(self.at.copy())
        M = Matrix.Translation(Vector(loc))
        if rot is not None: M = M @ _rot(rot)
        if scale != 1.0: M = M @ Matrix.Scale(scale, 4)
        self.at = self.at @ M
        return self
    def pop(self): self.at = self.stack.pop(); return self

    def take(self, material, bm, colour, uv01=False, corners=False):
        """A finished shape goes into the piece: every corner gets the colour (or a colour per face, if `colour` is a function of the face;
        or per corner, a function of its vertex, with `corners`)."""
        if material == 'prop_matte' and not callable(colour) and tuple(colour) == RUBBER: material = 'prop_rubber'
        s = self.soups.setdefault(material, Soup())
        bm.verts.index_update(); n = len(s.v)
        s.v += [(self.at @ v.co)[:] for v in bm.verts]
        uvl = bm.loops.layers.uv.active
        for f in bm.faces:
            s.f.append(tuple(l.vert.index + n for l in f.loops))
            c = colour if not callable(colour) else None if corners else colour(f)
            for l in f.loops:
                if corners: c = colour(l.vert)
                s.c.append((c[0], c[1], c[2], 1.0))
                s.uv.append(tuple(l[uvl].uv) if (uv01 and uvl) else None)
                s.own_uv.append(uv01)
        bm.free()

    # -- the shapes --
    def box(self, m, c, at, size, bevel=0.012, rot=None, top=None, lean=None, segs=1):
        """A box: middle `at`, size (x, y, z). `top` (kx, ky) narrows its upper face; `lean` (dx, dy) slides it."""
        bm = bmesh.new()
        vs = bmesh.ops.create_cube(bm, size=1.0)['verts']
        bmesh.ops.scale(bm, vec=Vector(size), verts=vs)
        if top or lean:
            for v in vs:
                if v.co.z > 0:
                    if top: v.co.x *= top[0]; v.co.y *= top[1]
                    if lean: v.co.x += lean[0]; v.co.y += lean[1]
        if bevel > 0:
            bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(bevel, min(size) * 0.45), segments=segs, profile=0.5, affect='EDGES')
        R = _rot(rot)
        if R is not None: bmesh.ops.transform(bm, matrix=R, verts=bm.verts)
        bmesh.ops.translate(bm, vec=Vector(at), verts=bm.verts)
        bm.normal_update(); self.take(m, bm, c)
        return self

    def cyl(self, m, c, a, b, r, r2=None, segs=20, bevel=0.0, caps=True):
        """A round bar from a to b (a cone if r2 is given), its rims eased by `bevel`."""
        a = Vector(a); b = Vector(b); d = b - a
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=caps, cap_tris=False, segments=segs, radius1=r, radius2=r if r2 is None else r2, depth=d.length)
        if bevel > 0 and caps:
            rims = [e for e in bm.edges if abs(e.verts[0].co.z - e.verts[1].co.z) < 1e-6]
            bmesh.ops.bevel(bm, geom=rims, offset=min(bevel, r * 0.6, d.length * 0.45), segments=1, profile=0.5, affect='EDGES')
        bmesh.ops.transform(bm, matrix=Matrix.Translation((a + b) / 2) @ _frame(d), verts=bm.verts)
        bm.normal_update(); self.take(m, bm, c)
        return self

    def lathe(self, m, c, at, axis, prof, segs=24, turn=1.0):
        """A turned shape: `prof` is [(radius, height), ...] up the axis from `at`. Radius 0 at an end closes it to a point."""
        bm = bmesh.new(); rings = []
        n = segs if turn >= 1.0 else max(2, int(segs * turn)) + 1
        for r, h in prof:
            if r < 1e-6: rings.append([bm.verts.new((0, 0, h))])
            else: rings.append([bm.verts.new((r * math.cos(2 * math.pi * turn * k / (segs if turn >= 1.0 else n - 1)), r * math.sin(2 * math.pi * turn * k / (segs if turn >= 1.0 else n - 1)), h)) for k in range(n)])
        wrap = turn >= 1.0
        for i in range(len(rings) - 1):
            A, Bq = rings[i], rings[i + 1]
            for k in range(n if wrap else n - 1):
                k2 = (k + 1) % n
                if len(A) == 1 and len(Bq) == 1: continue
                if len(A) == 1: bm.faces.new((A[0], Bq[k], Bq[k2]))
                elif len(Bq) == 1: bm.faces.new((A[k], A[k2], Bq[0]))
                else: bm.faces.new((A[k], A[k2], Bq[k2], Bq[k]))
        if wrap:
            if len(rings[0]) > 1: bm.faces.new(list(reversed(rings[0])))
            if len(rings[-1]) > 1: bm.faces.new(rings[-1])
        bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(at)) @ _frame(axis), verts=bm.verts)
        bm.normal_update(); self.take(m, bm, c)
        return self

    def tube(self, m, c, path, r, segs=10, caps=True):
        """A round bar swept along a path of points (thick as `r` at each, if a list)."""
        P = [Vector(p) for p in path]; n = len(P)
        R = r if isinstance(r, (list, tuple)) else [r] * n
        T = [(P[min(i + 1, n - 1)] - P[max(i - 1, 0)]).normalized() for i in range(n)]
        up = Vector((0, 0, 1)) if abs(T[0].z) < 0.9 else Vector((1, 0, 0))
        N = (up - T[0] * up.dot(T[0])).normalized()
        bm = bmesh.new(); rings = []
        for i in range(n):
            if i > 0:
                ax = T[i - 1].cross(T[i])
                if ax.length > 1e-6: N = (Matrix.Rotation(T[i - 1].angle(T[i]), 3, ax.normalized()) @ N).normalized()
            Bn = T[i].cross(N).normalized()
            rings.append([bm.verts.new(P[i] + (N * math.cos(2 * math.pi * k / segs) + Bn * math.sin(2 * math.pi * k / segs)) * R[i]) for k in range(segs)])
        for i in range(n - 1):
            for k in range(segs):
                k2 = (k + 1) % segs
                bm.faces.new((rings[i][k], rings[i][k2], rings[i + 1][k2], rings[i + 1][k]))
        if caps:
            bm.faces.new(list(reversed(rings[0]))); bm.faces.new(rings[-1])
        bm.normal_update(); self.take(m, bm, c)
        return self

    def prism(self, m, c, outline, y0, y1, bevel=0.01, plane='xz'):
        """A flat outline pushed through: `outline` is [(u, v), ...] in the plane (xz: seen from the side; xy: from above;
        yz: from the front), going from y0 to y1 along the third axis."""
        bm = bmesh.new()
        def put(u, v, w): return (u, w, v) if plane == 'xz' else (u, v, w) if plane == 'xy' else (w, u, v)
        A = [bm.verts.new(put(u, v, y0)) for u, v in outline]; Bq = [bm.verts.new(put(u, v, y1)) for u, v in outline]
        n = len(outline)
        bm.faces.new(A); bm.faces.new(list(reversed(Bq)))
        for i in range(n): bm.faces.new((A[i], Bq[i], Bq[(i + 1) % n], A[(i + 1) % n]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        if bevel > 0: bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=1, profile=0.5, affect='EDGES')
        bm.normal_update(); self.take(m, bm, c)
        return self

    def ball(self, m, c, at, r, segs=16, rings=10, scale=None, rot=None):
        bm = bmesh.new()
        bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=r)
        if scale: bmesh.ops.scale(bm, vec=Vector(scale), verts=bm.verts)
        R = _rot(rot)
        if R is not None: bmesh.ops.transform(bm, matrix=R, verts=bm.verts)
        bmesh.ops.translate(bm, vec=Vector(at), verts=bm.verts)
        bm.normal_update(); self.take(m, bm, c)
        return self

    def ring(self, m, c, at, axis, R, r, segs=20, rsegs=8, squash=1.0):
        """A ring (a tyre, a hose coil, a hoop): `R` to the middle of its bar, `r` the bar. `squash` flattens the bar along the axis."""
        bm = bmesh.new(); rows = []
        for i in range(segs):
            a = 2 * math.pi * i / segs
            rows.append([bm.verts.new(((R + r * math.cos(2 * math.pi * k / rsegs)) * math.cos(a), (R + r * math.cos(2 * math.pi * k / rsegs)) * math.sin(a), r * squash * math.sin(2 * math.pi * k / rsegs))) for k in range(rsegs)])
        for i in range(segs):
            for k in range(rsegs):
                i2 = (i + 1) % segs; k2 = (k + 1) % rsegs
                bm.faces.new((rows[i][k], rows[i2][k], rows[i2][k2], rows[i][k2]))
        bmesh.ops.transform(bm, matrix=Matrix.Translation(Vector(at)) @ _frame(axis), verts=bm.verts)
        bm.normal_update(); self.take(m, bm, c)
        return self

    def card(self, m, c, corners):
        """A flat four-cornered face whose uv runs 0..1 across it: corners go bottom-left, bottom-right, top-right, top-left as it is looked at."""
        bm = bmesh.new(); uvl = bm.loops.layers.uv.verify()
        f = bm.faces.new([bm.verts.new(p) for p in corners])
        for l, uv in zip(f.loops, ((0, 0), (1, 0), (1, 1), (0, 1))): l[uvl].uv = uv
        bm.normal_update(); self.take(m, bm, c, uv01=True)
        return self

    def decal(self, name, at, n, w=None, h=None, up=(0, 0, 1), lit=False, lift=0.002):
        """Something printed, stuck on a face: the picture `name` out of the atlas (tools/baydecals.mjs), its middle `at` on the
        face that looks along `n`, standing `lift` off it. Give its width or its height in metres; the other follows the picture."""
        r_ = rects()[name]; asp = r_['w'] / r_['h']
        if w is None: w = h * asp
        if h is None: h = w / asp
        n = Vector(n).normalized(); rt = Vector(up).cross(n).normalized(); u = n.cross(rt)
        c = Vector(at) + n * lift
        bm = bmesh.new(); uvl = bm.loops.layers.uv.verify()
        f = bm.faces.new([bm.verts.new(q) for q in (c - rt * w / 2 - u * h / 2, c + rt * w / 2 - u * h / 2, c + rt * w / 2 + u * h / 2, c - rt * w / 2 + u * h / 2)])
        for l, uv in zip(f.loops, ((r_['u0'], 1 - r_['v1']), (r_['u1'], 1 - r_['v1']), (r_['u1'], 1 - r_['v0']), (r_['u0'], 1 - r_['v0']))): l[uvl].uv = uv
        bm.normal_update(); self.take(DECAL_LIT if lit else DECAL, bm, (1.0, 1.0, 1.0), uv01=True)
        return self

    # -- things made of the shapes, used again and again --
    def bolts(self, m, c, points, axis, r=0.012, h=0.008):
        for p in points:
            p = Vector(p); self.cyl(m, c, p, p + Vector(axis).normalized() * h, r, segs=6)
        return self

    def handle(self, m, c, a, b, out, r=0.01, segs=8):
        """A grab bar from a to b, standing `out` (a vector) off the face."""
        a = Vector(a); b = Vector(b); o = Vector(out)
        self.tube(m, c, round_path([a, a + o, b + o, b], min(o.length * 0.6, 0.03)), r, segs=segs)
        return self

    def slats(self, m, c, at, size, n, along='z', tilt=35.0, bevel=0.003):
        """A louvred vent: `n` slats filling the opening `size` (x thick, y wide, z high) centred `at`, stacked along z (or y)."""
        x, y, z = at; sx, sy, sz = size
        for i in range(n):
            t = (i + 0.5) / n - 0.5
            if along == 'z': self.box(m, c, (x, y, z + t * sz), (sx, sy, sz / n * 0.62), bevel, rot=(0, tilt, 0))
            else: self.box(m, c, (x, y + t * sy, z), (sx, sy / n * 0.62, sz), bevel, rot=(0, 0, tilt))
        return self

def round_path(P, r, n=5):
    """A path of straight runs with its corners turned into bends of radius r."""
    P = [Vector(p) for p in P]; out = [P[0]]
    for i in range(1, len(P) - 1):
        a, b, c = P[i - 1], P[i], P[i + 1]
        u = (a - b); v = (c - b)
        k = min(r, u.length * 0.49, v.length * 0.49)
        p0 = b + u.normalized() * k; p1 = b + v.normalized() * k
        for j in range(n + 1):
            t = j / n
            out.append((1 - t) ** 2 * p0 + 2 * (1 - t) * t * b + t ** 2 * p1)
    out.append(P[-1])
    return out

# ---- how open each corner is: a few rays from it, as far as a hand's reach ----
def openness(piece, ground=True, reach=0.55, rays=14):
    bm = bmesh.new(); spans = []
    for m_, s in piece.soups.items():
        n0 = len(bm.verts)
        vs = [bm.verts.new(p) for p in s.v]
        for f in s.f:
            try: bm.faces.new([vs[i] for i in f])
            except ValueError: pass
        spans.append((s, n0))
    if ground:
        g = 30.0
        bm.faces.new([bm.verts.new(p) for p in ((-g, -g, 0), (g, -g, 0), (g, g, 0), (-g, g, 0))])
    bm.verts.ensure_lookup_table(); bm.normal_update()
    tree = BVHTree.FromBMesh(bm)
    dirs = []
    for i in range(rays):
        t = (i + 0.5) / rays; r = math.sqrt(t); a = i * 2.39996
        dirs.append((r * math.cos(a), r * math.sin(a), math.sqrt(1 - t)))
    for s, n0 in spans:
        op = []
        for i in range(len(s.v)):
            v = bm.verts[n0 + i]; nrm = v.normal
            if nrm.length < 0.5: op.append(1.0); continue
            a = nrm.cross(Vector((0, 0, 1)) if abs(nrm.z) < 0.9 else Vector((1, 0, 0))).normalized(); b = nrm.cross(a)
            o = v.co + nrm * 0.012; hit = 0.0
            for d in dirs:
                h = tree.ray_cast(o, a * d[0] + b * d[1] + nrm * d[2], reach)
                if h[0] is not None: hit += 1.0 - 0.5 * h[3] / reach
            op.append(max(0.0, 1.0 - hit / rays * 1.25))
        k = 0
        for f in s.f:
            for i in f:
                c = s.c[k]; s.c[k] = (c[0], c[1], c[2], op[i]); k += 1
    bm.free()

# ---- a soup becomes a mesh ----
def mesh_of(name, soups, sharp=50.0):
    """One mesh of all the soups, a material slot each. Flat faces stay flat and eased edges are rounded by the shading."""
    me = bpy.data.meshes.new(name)
    V = []; F = []; C = []; UV = []; MI = []
    for i, (m_, s) in enumerate(soups.items()):
        n = len(V); V += s.v; F += [tuple(j + n for j in f) for f in s.f]; MI += [i] * len(s.f)
        C += s.c
        k = 0
        for f in s.f:
            a, b, c = Vector(s.v[f[0]]), Vector(s.v[f[1]]), Vector(s.v[f[2]])
            nrm = (b - a).cross(c - a); ax = max(range(3), key=lambda q: abs(nrm[q]))
            for j in f:
                uv = s.uv[k]
                if uv is None:
                    p = s.v[j]; uv = (p[1], p[2]) if ax == 0 else (p[0], p[2]) if ax == 1 else (p[0], p[1])
                UV.append(uv); k += 1
        me.materials.append(mat(m_))
    me.from_pydata(V, [], F)
    me.polygons.foreach_set('material_index', MI)
    me.polygons.foreach_set('use_smooth', [True] * len(F))
    ca = me.color_attributes.new('Col', 'FLOAT_COLOR', 'CORNER')
    ca.data.foreach_set('color', [x for c in C for x in c])
    me.color_attributes.active_color = ca; me.color_attributes.render_color_index = 0
    uvl = me.uv_layers.new(name='UVMap'); uvl.data.foreach_set('uv', [x for uv in UV for x in uv])
    if any(s.uv2 for s in soups.values()):                    # a second set (glTF's TEXCOORD_1), only where a soup has one
        U2 = [x for s in soups.values() for uv in (s.uv2 or [(0.0, 0.0)] * len(s.c)) for x in uv]
        me.uv_layers.new(name='UV2').data.foreach_set('uv', U2)
        me.uv_layers.active = uvl
    me.update(); me.validate()
    me.set_sharp_from_angle(angle=math.radians(sharp))
    ob = bpy.data.objects.new(name, me); COL.objects.link(ob)
    w = ob.modifiers.new('wn', 'WEIGHTED_NORMAL'); w.keep_sharp = True; w.weight = 60
    bpy.context.view_layer.objects.active = ob
    for o in bpy.context.view_layer.objects: o.select_set(o is ob)
    bpy.ops.object.modifier_apply(modifier='wn')
    return ob

# =====================================================================================================================
# the pieces. Each is a function that builds a Piece; BUILD names them.
BUILD = {}
def piece(kind, hung=False):
    def wrap(fn):
        BUILD[kind] = (fn, hung); return fn
    return wrap

MADE = {}
def make(kind):
    """The piece, built once: its soups (standing: on z = 0 over the origin; hung: centred on its own middle)."""
    if kind in MADE: return MADE[kind]
    fn, hung = BUILD[kind]
    random.seed(hash(kind) % 9973)
    p = Piece(kind); fn(p)
    lo = [min(v[i] for s in p.soups.values() for v in s.v) for i in range(3)]; hi = [max(v[i] for s in p.soups.values() for v in s.v) for i in range(3)]
    p.mid = tuple((lo[i] + hi[i]) / 2 for i in range(3))                  # (where its middle was as it was built: see hang_part)
    if hung:
        M = Matrix.Translation(-Vector([(lo[i] + hi[i]) / 2 for i in range(3)]))
        for s in p.soups.values(): s.v = [(M @ Vector(q))[:] for q in s.v]
    openness(p, ground=not hung, reach=0.55 if max(hi[i] - lo[i] for i in range(3)) < 8 else (hi[0] - lo[0]) * 0.05)
    p.size = tuple(hi[i] - lo[i] for i in range(3))
    p.tris = sum(len(f) - 2 for s in p.soups.values() for f in s.f)
    MADE[kind] = p
    return p

class _Size(dict):
    def __missing__(self, kind): return make(kind).size
SIZE = _Size()

# ---- placing them in the hall ----
STOOD = {}; HUNG = {}; PLACED = []
def stand(kind, x, z, face=0.0, y=0.0):
    """Stand a piece with its foot's middle at (x, z) on whatever is at height y, its front looking `face` radians round from +z toward +x."""
    p = make(kind)
    M = Matrix.Translation(B(x, y, z)) @ Matrix.Rotation(face - math.pi / 2, 4, 'Z')
    # the library's pieces carry a second uv: x = flags (1 near a machine, 2 in the damp) + a seed of their own (0..1),
    # y = the piece's size in metres (written 1 - size, as glTF turns v over; the shader reads it back)
    lib = ('prop_paint', 'prop_powder', 'prop_plastic', 'prop_rubber', 'prop_cast', 'prop_alu')
    flags = (1 if kind in ('generator', 'cargo-loader', 'vending-unit') else 0) + (2 if kind == 'hydro-rack' else 0)
    seed = 0.05 + 0.9 * ((zlib.crc32(('%s %.2f %.2f' % (kind, x, z)).encode()) % 9973) / 9973.0)
    for m_, s in p.soups.items():
        if m_ in lib and s.c and not s.uv2:                       # (a copy: the piece is built once and stood many times)
            ext = max(max(v[i] for v in s.v) - min(v[i] for v in s.v) for i in range(3)) if s.v else 1.0
            t = Soup(); t.add(s); t.uv2 = [(flags + seed, 1.0 - min(max(ext, 0.05), 0.98))] * len(s.c); s = t
        STOOD.setdefault(m_, Soup()).add(s, M)
    PLACED.append(kind)

def hang(kind, name, p, rot=None, scale=1.0):
    """A piece with a node of its own, its middle at the game's point p."""
    if kind not in HUNG:
        ob0 = mesh_of(kind, make(kind).soups); HUNG[kind] = ob0.data
        bpy.data.objects.remove(ob0)
    ob = bpy.data.objects.new(name, HUNG[kind]); COL.objects.link(ob)
    ob.location = B(*p); ob.scale = (scale, scale, scale)
    ob.rotation_mode = 'QUATERNION'; ob.rotation_quaternion = rot or Quaternion((1, 0, 0, 0))
    PLACED.append(kind)
    return ob

def flush():
    """The standing pieces, merged: one object for each material."""
    out = []
    for m_, s in STOOD.items(): out.append(mesh_of('props_' + m_, {m_: s}))
    STOOD.clear()
    print('[props] placed: %s' % ', '.join('%s x%d' % (k, PLACED.count(k)) for k in sorted(set(PLACED))))
    return out

# =====================================================================================================================
# PIECES
# =====================================================================================================================
PAINT, MATTE, GLOSS, GLOW, SCREEN = 'prop_paint', 'prop_matte', 'prop_gloss', 'prop_glow', 'prop_screen'
# the hall's material library (src/levels/station-materials.ts) also gives the standing pieces powder coat (racks, lockers,
# cabinets), moulded plastic (housings, caps, seats, keys), rubber (feet, tyres: any MATTE part in RUBBER's colour goes
# there by itself), cast fittings and aluminium (hangers, lamp bars)
PLASTIC, POWDER, RUBBERM, CASTP, ALUP = 'prop_plastic', 'prop_powder', 'prop_rubber', 'prop_cast', 'prop_alu'
# printed things (placards, labels, posters, lit signs): cards whose uv picks one picture out of the atlas
# public/assets/props/bay-decals.webp; where each picture is, tools/baydecals.mjs writes beside this file
DECAL, DECAL_LIT = 'prop_decal', 'prop_decal_lit'
_RECTS = {}
def rects():
    if not _RECTS:
        import json
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'decals.json')) as f: _RECTS.update(json.load(f))
    return _RECTS

# ---- the team's bench: four moulded seats on a steel beam, and what a team leaves on one ----
CYAN_PAINT = (0.05, 0.32, 0.42)
@piece('team-bench')
def _bench(p):
    # the stand: a beam along the bench on three legs, each a post on a foot bar with rubber ends
    p.box('steel', STEEL, (-0.02, -0.15, 0.385), (0.11, 2.42, 0.07), 0.012)
    for y in (-1.2, -0.15, 0.9):
        p.box('steel', STEEL, (-0.02, y, 0.2), (0.075, 0.075, 0.34), 0.01)
        p.box('steel_dark', STEEL, (0.0, y, 0.035), (0.78, 0.085, 0.05), 0.012)
        for x in (-0.39, 0.39): p.box(MATTE, RUBBER, (x, y, 0.03), (0.07, 0.11, 0.06), 0.012)
        p.prism('steel', STEEL, [(-0.05, 0.06), (-0.24, 0.06), (-0.05, 0.3)], y - 0.012, y + 0.012, 0.0)        # a gusset behind
        p.bolts('steel', STEEL, [(-0.3, y, 0.06), (0.3, y, 0.06)], (0, 0, 1), 0.016, 0.01)
    # the seats: a shell bent from one sheet (seen from the side: lip, pan, the curve up, the back), on two brackets
    shell = [(0.335, 0.455), (0.352, 0.487), (0.325, 0.512), (0.08, 0.492), (-0.13, 0.492), (-0.215, 0.535), (-0.27, 0.66), (-0.325, 0.955),
             (-0.352, 0.985), (-0.385, 0.97), (-0.325, 0.64), (-0.27, 0.49), (-0.17, 0.44), (0.08, 0.445)]
    seats = (-1.08, -0.46, 0.16, 0.78)
    for i, y in enumerate(seats):
        c = (ORANGE, CREAM, ORANGE, CREAM)[i]
        p.prism(PLASTIC, c, shell, y - 0.28, y + 0.28, 0.022)
        for dy in (-0.15, 0.15): p.box('steel_dark', STEEL, (0.0, y + dy, 0.43), (0.3, 0.045, 0.03), 0.006)
        p.box(MATTE, INK, (-0.318, y, 0.845), (0.02, 0.2, 0.05), 0.008, rot=(0, -10, 0))                        # a hand-hold in the back
    # left on the bench: folded towels, a clipboard, a water bottle; a kit bag on the deck
    y = seats[0]
    p.box(MATTE, WHITE, (0.1, y, 0.525), (0.3, 0.36, 0.05), 0.02)
    p.box(MATTE, shade(SEA, 1.2), (0.1, y, 0.562), (0.3, 0.36, 0.022), 0.01)
    p.box(MATTE, WHITE, (0.1, y, 0.59), (0.29, 0.35, 0.034), 0.016)
    p.box(MATTE, BONE, (0.08, seats[2] + 0.03, 0.505), (0.3, 0.22, 0.012), 0.004, rot=(0, 0, 14))
    p.box('chrome', STEEL, (0.2, seats[2], 0.515), (0.03, 0.1, 0.014), 0.004, rot=(0, 0, 14))
    p.cyl(PLASTIC, CYAN_PAINT, (0.16, seats[3] - 0.08, 0.5), (0.16, seats[3] - 0.08, 0.7), 0.04, segs=12, bevel=0.01)
    p.cyl(MATTE, INK, (0.16, seats[3] - 0.08, 0.7), (0.16, seats[3] - 0.08, 0.745), 0.024, segs=10, bevel=0.006)
    p.push((0.42, 0.1, 0.15), rot=(0, 0, 12))                                                                   # the kit bag: a fat roll, two straps and a handle
    p.cyl(MATTE, NAVY, (0, -0.33, 0), (0, 0.33, 0), 0.15, segs=16, bevel=0.05)
    for yy in (-0.14, 0.14): p.ring(MATTE, ORANGE, (0, yy, 0), (0, 1, 0), 0.152, 0.012, segs=16, rsegs=4, squash=2.2)
    p.tube(MATTE, ORANGE, round_path([(0, -0.14, 0.15), (0, -0.1, 0.24), (0, 0.1, 0.24), (0, 0.14, 0.15)], 0.05), 0.012, segs=6)
    p.pop()
    # at the end, the cooler: a ribbed drum on a low steel stand, a lid with a grip, a tap, a stack of cups beside it
    p.push((0.0, 1.2, 0.0))
    for x, yy in ((-0.14, -0.14), (0.14, -0.14), (-0.14, 0.14), (0.14, 0.14)): p.box('steel', STEEL, (x, yy, 0.2), (0.035, 0.035, 0.4), 0.008)
    p.box('steel', STEEL, (0, 0, 0.4), (0.36, 0.36, 0.035), 0.01)
    p.box('steel', STEEL, (0, 0, 0.14), (0.3, 0.3, 0.02), 0.006)
    cool = [(0.17, 0.42), (0.19, 0.44), (0.19, 0.52), (0.182, 0.535), (0.182, 0.66), (0.19, 0.675), (0.19, 0.76), (0.182, 0.775), (0.182, 0.84), (0.175, 0.855)]
    p.lathe(PLASTIC, lambda f: CREAM if 0.53 < f.calc_center_median().z < 0.67 else ORANGE, (0, 0, 0), (0, 0, 1), cool, segs=20)
    p.lathe(PLASTIC, CREAM, (0, 0, 0), (0, 0, 1), [(0.196, 0.85), (0.196, 0.89), (0.17, 0.915), (0.0, 0.92)], segs=20)
    p.box(MATTE, INK, (0, 0, 0.935), (0.05, 0.16, 0.035), 0.012)
    p.cyl('chrome', STEEL, (0.18, 0, 0.5), (0.25, 0, 0.5), 0.018, segs=8)
    p.box(MATTE, INK, (0.25, 0, 0.515), (0.03, 0.035, 0.05), 0.008)
    p.cyl(MATTE, WHITE, (-0.03, -0.1, 0.15), (-0.03, -0.1, 0.33), 0.04, r2=0.048, segs=10)
    p.pop()

# ---- gas bottles chained in a rack ----
@piece('gas-cylinders')
def _gas(p):
    p.box('hazard', YELLOW, (0, 0, 0.07), (1.06, 2.3, 0.06), 0.012)                                   # the skid plate
    for y in (-0.95, 0.95): p.box('steel_dark', STEEL, (0, y, 0.02), (1.0, 0.12, 0.04), 0.008)
    # the frame behind: two posts, three rails, a mesh panel
    for y in (-1.11, 1.11):
        p.box('steel', STEEL, (-0.47, y, 0.85), (0.07, 0.07, 1.5), 0.012)
        p.box('steel', STEEL, (-0.1, y, 0.42), (0.8, 0.05, 0.05), 0.01)                                  # side rails, low
        p.box('steel', STEEL, (-0.2, y, 1.02), (0.6, 0.05, 0.05), 0.01)                                  # and at the chain's height
        p.box('steel', STEEL, (0.09, y, 0.75), (0.05, 0.05, 0.6), 0.01)
    for z in (0.42, 1.02, 1.57): p.box('steel', STEEL, (-0.47, 0, z), (0.05, 2.22, 0.06), 0.01)
    # the tall bottles at the back
    paints = [SEA, CREAM, RED, shade(SEA, 0.7), PALE, CREAM]
    necks = [CREAM, YELLOW, WHITE, CREAM, NAVY, YELLOW]
    for i in range(6):
        y = -0.9 + i * 0.36; x = -0.2; r = 0.158
        body, neck = paints[i], necks[i]
        band = INK if body in (CREAM, PALE) else CREAM
        prof = [(r * 0.9, 0.1), (r, 0.125), (r, 0.8), (r, 0.88), (r, 1.12), (r * 0.93, 1.21), (r * 0.72, 1.3), (r * 0.42, 1.36), (r * 0.3, 1.39), (r * 0.3, 1.43)]
        def paint(f, b=body, n=neck, k=band):
            z = f.calc_center_median().z
            return n if z > 1.14 else k if 0.8 < z < 0.88 else b
        p.lathe(PAINT, paint, (x, y, 0), (0, 0, 1), prof, segs=18)
        p.cyl(CASTP, STEEL, (x, y, 0.1), (x, y, 0.135), r * 1.03, segs=18, bevel=0.008)           # the foot ring
        p.cyl('brass', STEEL, (x, y, 1.43), (x, y, 1.5), 0.034, segs=10, bevel=0.006)
        if i in (1, 4):                                                                                  # capped
            p.lathe('steel_dark', STEEL, (x, y, 1.4), (0, 0, 1), [(0.075, 0), (0.075, 0.11), (0.055, 0.16), (0.0, 0.175)], segs=12)
        else:                                                                                            # a valve with its wheel, and a side outlet
            p.cyl('brass', STEEL, (x, y, 1.47), (x + 0.07, y, 1.47), 0.016, segs=8)
            p.cyl('brass', STEEL, (x, y, 1.5), (x, y, 1.56), 0.012, segs=8)
            p.ring(PLASTIC, RED if i != 2 else INK, (x, y, 1.565), (0, 0, 1), 0.045, 0.009, segs=12, rsegs=6)
            p.box(PLASTIC, RED if i != 2 else INK, (x, y, 1.565), (0.085, 0.012, 0.01), 0.0)
            p.box(PLASTIC, RED if i != 2 else INK, (x, y, 1.565), (0.012, 0.085, 0.01), 0.0)
    # three squat bottles in front, in cradles
    for i, y in enumerate((-0.72, -0.2, 0.32)):
        x = 0.24; r = 0.2
        prof = [(r * 0.86, 0.1), (r, 0.14), (r, 0.6), (r * 0.9, 0.7), (r * 0.6, 0.78), (r * 0.3, 0.81), (r * 0.3, 0.84)]
        p.lathe(PAINT, lambda f: ORANGE if 0.33 < f.calc_center_median().z < 0.47 else MUSTARD, (x, y, 0), (0, 0, 1), prof, segs=20)
        p.cyl('brass', STEEL, (x, y, 0.84), (x, y, 0.9), 0.03, segs=10, bevel=0.005)
        # a guard hoop over the valve, on two legs
        p.tube('steel_dark', STEEL, round_path([(x - 0.11, y, 0.72), (x - 0.11, y, 0.98), (x + 0.11, y, 0.98), (x + 0.11, y, 0.72)], 0.07), 0.012, segs=6)
        p.ring(PLASTIC, RED, (x, y, 0.925), (0, 0, 1), 0.04, 0.008, segs=10, rsegs=5)
    # the chains: one across the tall bottles, one across the squat ones, sagging between their hooks
    def chain(a, b, sag, n=14):
        pts = [(a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t - sag * 4 * t * (1 - t)) for t in [i / n for i in range(n + 1)]]
        p.tube('chain', STEEL, pts, 0.014, segs=6)
    chain((0.0, -1.11, 1.02), (0.0, 1.11, 1.02), 0.07)
    chain((0.48, -1.0, 0.62), (0.48, 0.62, 0.62), 0.06)
    for y in (-1.0, 0.62): p.box('steel', STEEL, (0.48, y, 0.37), (0.045, 0.045, 0.56), 0.01)
    # at the open end: a regulator on a post with two gauges, a coil of red hose, and the warning diamond
    p.box('steel', STEEL, (0.3, 0.98, 0.55), (0.05, 0.05, 0.92), 0.01)
    p.box(PAINT, GRAPHITE, (0.33, 0.98, 1.0), (0.1, 0.16, 0.12), 0.015)
    for dy in (-0.045, 0.045):
        p.cyl('brass', STEEL, (0.38, 0.98 + dy, 1.02), (0.41, 0.98 + dy, 1.02), 0.04, segs=14, bevel=0.006)
        p.cyl(GLOSS, WHITE, (0.41, 0.98 + dy, 1.02), (0.414, 0.98 + dy, 1.02), 0.033, segs=14)
        p.box(PAINT, RED, (0.416, 0.98 + dy, 1.03), (0.004, 0.006, 0.03), 0.0, rot=(25 if dy > 0 else -40, 0, 0))
    p.ring('cable_red', RED, (0.36, 0.98, 0.6), (1, 0, 0), 0.15, 0.022, segs=18, rsegs=6)
    p.ring('cable_red', RED, (0.39, 0.98, 0.6), (1, 0, 0), 0.14, 0.022, segs=18, rsegs=6)
    p.box('steel', STEEL, (0.34, 0.98, 0.76), (0.1, 0.05, 0.03), 0.006)
    p.box('steel', STEEL, (-0.19, -1.135, 0.72), (0.5, 0.012, 0.5), 0.004)
    p.decal('gas-flammable', (-0.19, -1.141, 0.72), (0, -1, 0), w=0.46)
    p.box('steel', STEEL, (-0.27, -1.135, 1.3), (0.36, 0.012, 0.36), 0.004)
    p.decal('no-flame', (-0.27, -1.141, 1.3), (0, -1, 0), w=0.32)

# ---- a pallet of cargo: flight cases, drums, a tote, strapped down ----
def _case(p, at, size, paint, turn=0.0, label=None, latches=2, stuck=()):
    """A flight case: a painted box edged in aluminium, a ball corner at each corner, a lid seam, latches on its front (+x) and a handle at each end."""
    x, y, z = size
    p.push(at, rot=(0, 0, turn))
    p.box(PLASTIC, paint, (0, 0, z / 2), (x - 0.012, y - 0.012, z - 0.012), 0.004)
    e = 0.028
    for sx in (-1, 1):
        for sy in (-1, 1): p.box('steel', STEEL, (sx * (x - e) / 2, sy * (y - e) / 2, z / 2), (e, e, z), 0.0)
        for zz in (e / 2, z - e / 2): p.box('steel', STEEL, (sx * (x - e) / 2, 0, zz), (e, y, e), 0.0)
    for sy in (-1, 1):
        for zz in (e / 2, z - e / 2): p.box('steel', STEEL, (0, sy * (y - e) / 2, zz), (x, e, e), 0.0)
    c = 0.062
    for sx in (-1, 1):
        for sy in (-1, 1):
            for zz in (c / 2 - 0.006, z - c / 2 + 0.006): p.box('steel_dark', STEEL, (sx * (x - c + 0.012) / 2, sy * (y - c + 0.012) / 2, zz), (c, c, c), 0.014)
    seam = z * 0.7
    for sx in (-1, 1): p.box('steel', STEEL, (sx * x / 2, 0, seam), (0.012, y - 0.05, 0.03), 0.004)
    for sy in (-1, 1): p.box('steel', STEEL, (0, sy * y / 2, seam), (x - 0.05, 0.012, 0.03), 0.004)
    for i in range(latches):                                                                        # butterfly latches in a recessed dish
        yy = (i + 0.5) / latches * y * 0.7 - y * 0.35
        p.box('steel_dark', STEEL, (x / 2, yy, seam), (0.014, 0.09, 0.11), 0.006)
        p.box('steel', STEEL, (x / 2 + 0.008, yy, seam), (0.012, 0.05, 0.035), 0.004, rot=(35, 0, 0))
    for sy in (-1, 1):
        p.box('steel_dark', STEEL, (0, sy * y / 2, z * 0.4), (0.2, 0.014, 0.1), 0.006)
        p.handle('steel', STEEL, (-0.07, sy * (y / 2 + 0.006), z * 0.4), (0.07, sy * (y / 2 + 0.006), z * 0.4), (0, sy * 0.03, -0.02), 0.009, segs=6)
    if label: p.decal('ship-label', (x / 2, y * label[0], z * label[1]), (1, 0, 0), h=label[2])     # a shipping label on the front: (across, up, its height)
    for name, fy, fz, hh in stuck: p.decal(name, (x / 2, y * fy, z * fz), (1, 0, 0), h=hh)          # and whatever else is stuck there
    p.pop()

def _strap(p, y, pts, c, w=0.055, t=0.008):
    """A flat strap in the plane y = const, along points seen from the side (x, z): pulled over a load."""
    out = []
    for i, (px, pz) in enumerate(pts):
        a = Vector(pts[max(i - 1, 0)]); b = Vector(pts[min(i + 1, len(pts) - 1)]); d = (b - a).normalized()
        out.append((px - d.y * t, pz + d.x * t))
    p.prism(MATTE, c, list(pts) + list(reversed(out)), y - w / 2, y + w / 2, 0.0)

def _drum(p, x, y, z, body, band, r=0.285, h=0.86):
    prof = [(r * 0.94, 0.0), (r, 0.02), (r, h * 0.31), (r + 0.012, h * 0.325), (r + 0.012, h * 0.355), (r, h * 0.37), (r, h * 0.63), (r + 0.012, h * 0.645), (r + 0.012, h * 0.675),
            (r, h * 0.69), (r, h - 0.02), (r + 0.01, h - 0.012), (r + 0.01, h), (r - 0.02, h), (r - 0.02, h - 0.025), (0.0, h - 0.025)]
    def paint(f):
        zz = f.calc_center_median().z - z
        return band if h * 0.37 < zz < h * 0.63 else body
    p.lathe(PAINT, paint, (x, y, z), (0, 0, 1), prof, segs=22)
    p.cyl(CASTP, STEEL, (x + r * 0.5, y, z + h - 0.025), (x + r * 0.5, y, z + h - 0.008), 0.04, segs=10, bevel=0.005)
    p.cyl(CASTP, STEEL, (x - r * 0.55, y + r * 0.2, z + h - 0.025), (x - r * 0.55, y + r * 0.2, z + h - 0.012), 0.022, segs=8)

@piece('cargo-crates')
def _crates(p):
    # the pallet: a deck on three runners, open to a loader's forks from the front
    T = 0.15
    p.box(PAINT, BLUEGREY, (0, 0, T - 0.02), (1.25, 2.0, 0.04), 0.01)
    for y in (-0.9, 0.0, 0.9): p.box(PAINT, BLUEGREY, (0, y, 0.065), (1.25, 0.17, 0.13), 0.012)
    for x in (-0.5, 0.0, 0.5): p.box(PAINT, shade(BLUEGREY, 0.8), (x, 0, 0.012), (0.14, 2.0, 0.024), 0.004)
    # the load
    _case(p, (0.0, -0.52, T), (1.12, 0.9, 0.72), CREAM, label=(-0.111, 0.33, 0.227), stuck=(('fragile', 0.1, 0.33, 0.22),))
    _case(p, (-0.02, -0.56, T + 0.72), (0.9, 0.72, 0.42), ORANGE, turn=5, label=(0.05, 0.36, 0.18))
    _case(p, (0.28, 0.16, T), (0.56, 0.42, 0.5), SEA, turn=-4, latches=1)
    _case(p, (-0.3, 0.16, T), (0.5, 0.42, 0.78), GRAPHITE, turn=2, latches=1, stuck=(('gas-inert', 0.0, 0.3, 0.26),))
    _case(p, (0.05, -0.5, T + 1.14), (0.46, 0.36, 0.26), YELLOW, turn=-12, latches=1)
    _drum(p, -0.3, 0.68, T, SEA, CREAM)
    _drum(p, 0.3, 0.7, T, MUSTARD, INK)
    # a tote across the two drums, with a lid and a rolled tarpaulin on it
    p.box(PLASTIC, PALE, (0.0, 0.69, T + 0.86 + 0.13), (0.86, 0.5, 0.26), 0.02, top=(1.06, 1.06))
    p.box(PLASTIC, shade(PALE, 0.75), (0.0, 0.69, T + 0.86 + 0.275), (0.95, 0.56, 0.04), 0.012)
    for sy in (-1, 1): p.box(MATTE, INK, (0.0, 0.69 + sy * 0.275, T + 0.86 + 0.19), (0.2, 0.014, 0.05), 0.006)
    p.cyl(MATTE, OLIVE, (-0.36, 0.69, T + 0.86 + 0.37), (0.36, 0.69, T + 0.86 + 0.37), 0.075, segs=12, bevel=0.02)
    for x in (-0.2, 0.2): p.ring(MATTE, BONE, (x, 0.69, T + 0.86 + 0.37), (1, 0, 0), 0.077, 0.008, segs=12, rsegs=4)
    # the straps: two over the stacked cases, one round the drums; a ratchet on each
    for y in (-0.75, -0.3):
        _strap(p, y, [(0.63, T - 0.03), (0.63, T + 0.02), (0.575, T + 0.73), (0.44, T + 1.15), (-0.47, T + 1.15), (-0.575, T + 0.73), (-0.63, T + 0.02), (-0.63, T - 0.03)], ORANGE)
        p.box('steel', STEEL, (0.6, y, T + 0.36), (0.03, 0.075, 0.13), 0.006)
        p.box(MATTE, INK, (0.62, y, T + 0.4), (0.02, 0.06, 0.09), 0.006, rot=(0, -25, 0))
    p.ring(MATTE, ORANGE, (0.0, 0.69, T + 0.55), (0, 0, 1), 0.0, 0.0) if False else None
    pts = []
    for i in range(33):                                                                             # round both drums: a stadium
        a = 2 * math.pi * i / 32; R = 0.3
        cx = 0.3 if math.cos(a) >= 0 else -0.3
        pts.append((cx + R * math.cos(a), 0.69 + R * math.sin(a) * 1.02, T + 0.52))
    p.tube(MATTE, ORANGE, pts, 0.016, segs=4)
    p.box('steel', STEEL, (0.0, 0.385, T + 0.52), (0.13, 0.03, 0.075), 0.006)
    # paperwork in a pouch on the big case's end, and a hazard diamond on the dark case
    p.box(MATTE, WHITE, (0.2, -0.975, T + 0.42), (0.26, 0.008, 0.2), 0.003)
    p.box(GLOSS, PALE, (0.2, -0.98, T + 0.42), (0.3, 0.006, 0.24), 0.003)

# ---- the ball cart: two rows of balls in a wheeled frame ----
BALL = (0.52, 0.17, 0.035)
def _basketball(p, at, r=0.15):
    p.push(at, rot=(random.uniform(0, 360), random.uniform(0, 360), random.uniform(0, 360)))
    p.ball(MATTE, BALL, (0, 0, 0), r, segs=16, rings=10)
    for ax in ((0, 0, 1), (1, 0, 0)): p.ring(MATTE, INK, (0, 0, 0), ax, r + 0.0005, 0.0045, segs=18, rsegs=3)
    for s in (-1, 1): p.ring(MATTE, INK, (0, s * r * 0.55, 0), (0, 1, 0), r * 0.838, 0.0045, segs=14, rsegs=3)
    p.pop()

@piece('ball-rack')
def _rack(p):
    HX, HY = 0.27, 0.75
    # four posts on castors, a push bar at each end
    for sx in (-1, 1):
        for sy in (-1, 1):
            x, y = sx * HX, sy * HY
            p.cyl('chrome', STEEL, (x, y, 0.12), (x, y, 1.14), 0.016, segs=8)
            p.ball('chrome', STEEL, (x, y, 1.14), 0.022, segs=8, rings=5)
            p.box('steel', STEEL, (x, y, 0.105), (0.05, 0.05, 0.02), 0.004)
            p.box('steel', STEEL, (x + 0.012, y, 0.06), (0.012, 0.05, 0.08), 0.003)
            p.cyl(MATTE, RUBBER, (x + 0.012, y - 0.016, 0.045), (x + 0.012, y + 0.016, 0.045), 0.045, segs=12, bevel=0.008)
    for sy in (-1, 1):
        p.tube('chrome', STEEL, round_path([(-HX, sy * HY, 1.0), (-HX, sy * (HY + 0.05), 1.1), (HX, sy * (HY + 0.05), 1.1), (HX, sy * HY, 1.0)], 0.04), 0.014, segs=8)
        # an end board, in the team's paint, with a ball drawn on it as a ring
        p.box(POWDER, SEA, (0, sy * HY, 0.74), (2 * HX - 0.02, 0.016, 0.5), 0.006)
        p.decal('balls-label', (0, sy * (HY + 0.008), 0.74), (0, sy, 0), w=0.44)
        p.box(POWDER, ORANGE, (0, sy * HY, 0.36), (2 * HX - 0.02, 0.016, 0.1), 0.006)
    # two tiers: each a pair of rails the balls sit between, and a guard rail outside them
    for z in (0.3, 0.8):
        for sx in (-1, 1):
            p.cyl('chrome', STEEL, (sx * 0.095, -HY, z), (sx * 0.095, HY, z), 0.012, segs=8)
            p.cyl('chrome', STEEL, (sx * HX, -HY, z + 0.13), (sx * HX, HY, z + 0.13), 0.012, segs=8)
        for sy in (-1, 0, 1): p.cyl('chrome', STEEL, (-HX, sy * HY, z), (HX, sy * HY, z), 0.012, segs=8)
    # the tray underneath, with a pump and a folded cloth
    p.box(POWDER, GRAPHITE, (0, 0, 0.13), (2 * HX + 0.02, 2 * HY + 0.02, 0.03), 0.008)
    p.cyl(PLASTIC, ORANGE, (-0.1, -0.5, 0.185), (-0.1, -0.12, 0.185), 0.035, segs=10, bevel=0.008)
    p.cyl('chrome', STEEL, (-0.1, -0.12, 0.185), (-0.1, 0.02, 0.185), 0.008, segs=6)
    p.box(MATTE, INK, (-0.1, 0.03, 0.185), (0.02, 0.02, 0.12), 0.006)
    p.box(MATTE, WHITE, (0.08, 0.4, 0.17), (0.24, 0.3, 0.05), 0.016)
    # the balls: five below, four above (one is in play)
    zb = math.sqrt(0.162 ** 2 - 0.095 ** 2)
    for i in range(5): _basketball(p, (random.uniform(-0.006, 0.006), -0.6 + i * 0.3, 0.3 + zb))
    for i in (0, 1, 2, 4): _basketball(p, (random.uniform(-0.006, 0.006), -0.6 + i * 0.3 + (0.03 if i == 2 else 0), 0.8 + zb))

# ---- the vending machine: a rounded cabinet, a lit window of cans, a keypad and an amber read-out ----
@piece('vending-unit')
def _vend(p):
    p.box('steel_dark', STEEL, (0, 0, 0.04), (0.68, 0.74, 0.08), 0.01)
    p.box(POWDER, SEA, (0, 0, 1.0), (0.74, 0.8, 1.86), 0.05, segs=2)
    p.box(POWDER, ORANGE, (0, 0, 1.52), (0.745, 0.805, 0.09), 0.0)                                 # a band round it
    p.box(POWDER, CREAM, (0, 0, 1.44), (0.745, 0.805, 0.035), 0.0)
    X = 0.37
    p.box(PLASTIC, CREAM, (X, 0, 0.98), (0.03, 0.7, 1.72), 0.012)                                    # the facia
    # the window: a dark recess with four shelves of cans, lit from above, in a chrome frame
    wy, wz, ww, wh = -0.1, 1.08, 0.42, 0.96
    p.box(MATTE, INK, (X - 0.02, wy, wz), (0.06, ww, wh), 0.0)
    for sy in (-1, 1): p.box('chrome', STEEL, (X + 0.016, wy + sy * (ww / 2 + 0.012), wz), (0.02, 0.026, wh + 0.05), 0.006)
    for sz in (-1, 1): p.box('chrome', STEEL, (X + 0.016, wy, wz + sz * (wh / 2 + 0.012)), (0.02, ww + 0.05, 0.026), 0.006)
    p.box(GLOW, shade(WARM, 0.7), (X + 0.002, wy, wz + wh / 2 - 0.02), (0.03, ww - 0.04, 0.02), 0.0)
    cans = [ORANGE, CYAN_PAINT, RED, WHITE, YELLOW, SEA, CREAM]
    for row in range(4):
        z = wz - wh / 2 + 0.05 + row * 0.225
        p.box('chrome', STEEL, (X, wy, z - 0.012), (0.05, ww - 0.02, 0.012), 0.0)
        for k in range(5):
            y = wy - ww / 2 + 0.05 + k * (ww - 0.1) / 4
            c = cans[(row * 3 + k * 2 + (k // 2)) % len(cans)]
            if (row, k) in ((1, 3), (2, 0)): continue                                               # sold out
            p.cyl(PAINT, c, (X + 0.008, y, z), (X + 0.008, y, z + 0.11), 0.03, segs=10, bevel=0.006)
            p.cyl('steel', STEEL, (X + 0.008, y, z + 0.11), (X + 0.008, y, z + 0.116), 0.024, segs=10)
    # the column beside it: an amber read-out, a keypad, the coin slot, a card plate
    cy = 0.235
    p.box(MATTE, INK, (X + 0.012, cy, 1.42), (0.02, 0.17, 0.11), 0.008)
    p.card(SCREEN, AMBER, [(X + 0.023, cy - 0.07, 1.385), (X + 0.023, cy + 0.07, 1.385), (X + 0.023, cy + 0.07, 1.455), (X + 0.023, cy - 0.07, 1.455)])
    for r in range(4):
        for k in range(3):
            lit = (r, k) == (1, 2)
            col = AMBER if lit else (RED if (r, k) == (3, 0) else (GREEN if (r, k) == (3, 2) else BONE))
            p.box(GLOW if lit else PLASTIC, shade(col, 0.5) if col == GREEN else col, (X + 0.02, cy - 0.05 + k * 0.05, 1.29 - r * 0.05), (0.018, 0.036, 0.036), 0.006)
    p.box('steel', STEEL, (X + 0.016, cy, 1.02), (0.012, 0.11, 0.07), 0.006)
    p.box(MATTE, INK, (X + 0.023, cy, 1.02), (0.004, 0.006, 0.045), 0.0)
    p.box('steel', STEEL, (X + 0.016, cy, 0.9), (0.012, 0.11, 0.1), 0.006)
    p.box(GLOW, shade(GREEN, 0.5), (X + 0.024, cy + 0.035, 0.935), (0.004, 0.014, 0.014), 0.0)
    p.cyl(CASTP, STEEL, (X + 0.02, cy, 0.78), (X + 0.035, cy, 0.78), 0.03, segs=12, bevel=0.005)          # coin return
    # the hatch at the bottom, in a steel frame, with a push flap
    p.box('steel', STEEL, (X + 0.012, -0.02, 0.36), (0.022, 0.56, 0.26), 0.008)
    p.box('steel_dark', STEEL, (X + 0.012, -0.02, 0.36), (0.03, 0.5, 0.2), 0.006, rot=(0, 8, 0))
    p.box(PLASTIC, YELLOW, (X + 0.03, -0.02, 0.425), (0.004, 0.2, 0.03), 0.0)
    # the sign on top: a shallow light box bolted proud of the facia (whose face is at X + 0.015), a lit panel recessed
    # in a dark frame, the printed letters on the panel
    p.box(POWDER, GRAPHITE, (0.0, 0, 1.98), (0.7, 0.76, 0.12), 0.02)
    SX0 = X + 0.015                                                                                 # the facia's face
    p.box(POWDER, GRAPHITE, (SX0 + 0.012, 0, 1.76), (0.026, 0.68, 0.17), 0.004)                     # the box's back
    p.box(GLOW, shade(WARM, 0.8), (SX0 + 0.027, 0, 1.76), (0.008, 0.65, 0.141), 0.0)               # the lit panel
    for sz in (-1, 1): p.box(POWDER, GRAPHITE, (SX0 + 0.02, 0, 1.76 + sz * 0.0765), (0.04, 0.68, 0.018), 0.005)
    for sy in (-1, 1): p.box(POWDER, GRAPHITE, (SX0 + 0.02, sy * 0.331, 1.76), (0.04, 0.018, 0.135), 0.005)
    p.bolts('steel', STEEL, [(SX0 + 0.04, sy * 0.331, 1.76 + sz * 0.0765) for sy in (-1, 1) for sz in (-1, 1)], (1, 0, 0), r=0.006, h=0.004)
    p.decal('sign-noodles', (SX0 + 0.031, 0, 1.76), (1, 0, 0), h=0.126, lit=True)
    # the sides: a vent low down, a maker's plate; a cable out of the back to the wall
    for sy in (-1, 1):
        p.box(MATTE, INK, (-0.1, sy * 0.4, 0.4), (0.36, 0.012, 0.34), 0.0)
        for i in range(7): p.box(POWDER, shade(SEA, 0.8), (-0.1, sy * 0.405, 0.26 + i * 0.047), (0.36, 0.016, 0.026), 0.004, rot=(sy * 28, 0, 0))
        if sy < 0: p.box('brass', STEEL, (0.2, sy * 0.401, 1.2), (0.12, 0.006, 0.07), 0.002)
    p.decal('poster-noodles', (0.0, 0.4, 1.1), (0, 1, 0), w=0.5)
    p.tube('cable', RUBBER, round_path([(-0.37, 0.2, 0.3), (-0.42, 0.2, 0.3), (-0.42, 0.2, 0.03), (-0.42, 0.42, 0.03)], 0.04), 0.014, segs=6)
    for sx in (-1, 1):
        for sy in (-1, 1): p.cyl('chrome', STEEL, (sx * 0.3, sy * 0.33, 0.0), (sx * 0.3, sy * 0.33, 0.012), 0.03, segs=10)

# ---- the scorer's console: a sloped desk of switches under two hooded screens ----
@piece('scorer-console')
def _console(p):
    W = 0.71                                                                                        # half its width
    body = [(0.4, 0.07), (0.4, 0.6), (0.47, 0.66), (0.47, 0.715), (0.06, 0.86), (-0.01, 1.27), (-0.06, 1.31), (-0.4, 1.31), (-0.45, 1.26), (-0.45, 0.07)]
    p.prism(POWDER, CREAM, body, -W, W, 0.012)
    cheek = [(x * 1.045 - 0.0, (z - 0.69) * 1.035 + 0.69) for x, z in body]
    for sy in (-1, 1): p.prism(PLASTIC, SEA, cheek, sy * W - 0.02 + (0.0 if sy < 0 else 0.0), sy * W + 0.02, 0.008)
    p.box('steel_dark', STEEL, (-0.03, 0, 0.04), (0.8, 2 * W - 0.06, 0.08), 0.008)
    for sy in (-1, 1): p.decal('scorer-plate', (-0.2, sy * (W + 0.02), 1.02), (0, sy, 0), w=0.34)
    p.box(PAINT, ORANGE, (0.402, 0, 0.6 - 0.035), (0.012, 2 * W - 0.05, 0.05), 0.0)                # a stripe along the desk's edge
    # the knee panel: a speaker grille, a tape deck with two reels behind a window, a drawer
    p.box(MATTE, INK, (0.402, -0.4, 0.32), (0.012, 0.42, 0.3), 0.0)
    for i in range(7): p.box(PLASTIC, BONE, (0.408, -0.4, 0.2 + i * 0.04), (0.012, 0.42, 0.016), 0.003)
    p.box(PLASTIC, GRAPHITE, (0.404, 0.33, 0.37), (0.016, 0.5, 0.22), 0.008)
    for dy in (-0.11, 0.11):
        p.cyl(PLASTIC, BONE, (0.41, 0.33 + dy, 0.385), (0.424, 0.33 + dy, 0.385), 0.07, segs=16, bevel=0.004)
        p.cyl('steel', STEEL, (0.424, 0.33 + dy, 0.385), (0.432, 0.33 + dy, 0.385), 0.022, segs=6)
        for k in range(3):
            a = k * 2.094 + dy * 9
            p.cyl(MATTE, INK, (0.4245, 0.33 + dy + 0.042 * math.cos(a), 0.385 + 0.042 * math.sin(a)), (0.4255, 0.33 + dy + 0.042 * math.cos(a), 0.385 + 0.042 * math.sin(a)), 0.013, segs=8)
    for k in range(5): p.box(PLASTIC, (BONE, BONE, RED, BONE, BONE)[k], (0.416, 0.19 + k * 0.07, 0.285), (0.012, 0.05, 0.028), 0.004)
    p.box(POWDER, shade(CREAM, 0.85), (0.404, 0.33, 0.16), (0.012, 0.5, 0.11), 0.006)
    p.handle('chrome', STEEL, (0.41, 0.23, 0.16), (0.41, 0.43, 0.16), (0.03, 0, 0), 0.008, segs=6)
    # the desk: a frame laid on its slope, z out of its face and x down toward whoever sits at it
    p.push((0.265, 0, 0.7875), rot=(0, 19.5, 0))
    p.box(POWDER, GRAPHITE, (0, 0, 0.006), (0.4, 2 * W - 0.12, 0.012), 0.004)
    # left: a block of square keys, some lit
    for r in range(4):
        for k in range(6):
            lit = (r, k) in ((0, 1), (2, 4), (3, 0), (1, 5))
            col = AMBER if lit else (RED if (r, k) == (3, 5) else (CREAM if (r + k) % 3 else BONE))
            p.box(GLOW if lit else PLASTIC, col, (-0.12 + r * 0.075, -0.6 + k * 0.066, 0.024), (0.052, 0.048, 0.026), 0.008)
    # middle: a keyboard, three rows of pale keys on a dark plate, with a long bar
    p.box(MATTE, INK, (0.04, 0.04, 0.016), (0.24, 0.42, 0.014), 0.004)
    for r in range(3):
        for k in range(9): p.box(PLASTIC, BONE if (r * 9 + k) % 7 else ORANGE, (-0.04 + r * 0.05, -0.136 + k * 0.044, 0.03), (0.036, 0.034, 0.018), 0.006)
    p.box(PLASTIC, BONE, (0.115, 0.04, 0.03), (0.036, 0.26, 0.018), 0.006)
    # right: a guarded red button, three toggles, two knobs with pointers, four sliders in slots
    p.cyl('steel', STEEL, (-0.1, 0.42, 0.012), (-0.1, 0.42, 0.026), 0.05, segs=16, bevel=0.004)
    p.cyl(GLOW, shade(REDLAMP, 0.35), (-0.1, 0.42, 0.026), (-0.1, 0.42, 0.058), 0.036, segs=14, bevel=0.012)
    for k in range(3):
        y = 0.52 + k * 0.05
        p.cyl('steel', STEEL, (-0.1, y, 0.012), (-0.1, y, 0.022), 0.014, segs=8)
        p.cyl('chrome', STEEL, (-0.1, y, 0.02), (-0.1 + (0.014 if k != 1 else -0.014), y, 0.06), 0.006, r2=0.009, segs=6)
        p.box(GLOW, shade(GREEN, 0.5) if k != 1 else shade(AMBER, 0.6), (-0.145, y, 0.016), (0.014, 0.014, 0.008), 0.002)
    for k in range(2):
        y = 0.44 + k * 0.12
        p.cyl(MATTE, INK, (0.0, y, 0.012), (0.0, y, 0.045), 0.034, r2=0.028, segs=14, bevel=0.004)
        p.box(PLASTIC, WHITE, (-0.016, y + 0.008 * (k * 2 - 1), 0.046), (0.022, 0.005, 0.003), 0.0, rot=(0, 0, 25 * (k * 2 - 1)))
    for k in range(4):
        y = 0.4 + k * 0.058
        p.box(MATTE, INK, (0.115, y, 0.013), (0.11, 0.012, 0.004), 0.0)
        p.box(PLASTIC, (ORANGE, BONE, BONE, ORANGE)[k], (0.115 + (-0.03, 0.01, 0.035, -0.012)[k], y, 0.024), (0.022, 0.034, 0.02), 0.005)
    p.pop()
    # the two screens: each in a dark hooded surround set into the sloped face above the desk
    p.push((0.025, 0, 1.065), rot=(0, -9.5, 0))
    for sy in (-1, 1):
        y = sy * 0.34
        p.box(MATTE, INK, (0.004, y, 0.0), (0.03, 0.58, 0.36), 0.012)
        p.card(SCREEN, AMBER if sy < 0 else GREEN, [(0.021, y - 0.24, -0.14), (0.021, y + 0.24, -0.14), (0.021, y + 0.24, 0.14), (0.021, y - 0.24, 0.14)])
        p.box(MATTE, INK, (0.06, y, 0.19), (0.13, 0.6, 0.02), 0.006, rot=(0, 10, 0))                # the hood
        for dy in (-0.29, 0.29): p.box(MATTE, INK, (0.05, y + dy, 0.03), (0.1, 0.014, 0.33), 0.004)
        p.box(GLOW, shade(AMBER, 0.6), (0.022, y + 0.26, -0.165), (0.006, 0.02, 0.012), 0.0)
    p.box(PLASTIC, SEA, (0.006, 0, 0.0), (0.02, 0.07, 0.36), 0.006)
    p.pop()
    # its back: a louvred vent, two access plates with corner screws, a maker's plate
    p.box(MATTE, INK, (-0.452, 0, 0.42), (0.012, 0.8, 0.3), 0.0)
    for i in range(7): p.box(PLASTIC, BONE, (-0.458, 0, 0.3 + i * 0.04), (0.012, 0.8, 0.016), 0.003)
    for sy in (-1, 1):
        p.box(POWDER, shade(CREAM, 0.88), (-0.453, sy * 0.33, 0.95), (0.012, 0.5, 0.46), 0.006)
        p.bolts('steel', STEEL, [(-0.459, sy * 0.33 + dy, 0.95 + dz) for dy in (-0.22, 0.22) for dz in (-0.2, 0.2)], (-1, 0, 0), 0.01, 0.005)
    p.box('brass', STEEL, (-0.458, 0, 1.2), (0.006, 0.16, 0.06), 0.002)
    # on top: three tell-tales, a whip aerial, a mug; a microphone on a gooseneck from the desk; a cable trunk to the wall
    for k, c in enumerate((GREEN, AMBER, REDLAMP)):
        p.cyl('steel', STEEL, (-0.12, -0.5 + k * 0.1, 1.31), (-0.12, -0.5 + k * 0.1, 1.325), 0.028, segs=10)
        p.lathe(GLOW, shade(c, 0.6), (-0.12, -0.5 + k * 0.1, 1.325), (0, 0, 1), [(0.022, 0), (0.022, 0.02), (0.014, 0.036), (0.0, 0.04)], segs=10)
    p.cyl('steel_dark', STEEL, (-0.3, 0.6, 1.31), (-0.3, 0.6, 1.345), 0.02, segs=8)
    p.cyl('chrome', STEEL, (-0.3, 0.6, 1.345), (-0.3, 0.6, 1.9), 0.004, segs=5)
    p.cyl(PLASTIC, WHITE, (-0.2, 0.25, 1.31), (-0.2, 0.25, 1.4), 0.04, segs=12, bevel=0.008)
    p.cyl(MATTE, hexc('#3a2313'), (-0.2, 0.25, 1.395), (-0.2, 0.25, 1.401), 0.032, segs=12)
    p.ring(PLASTIC, WHITE, (-0.2, 0.295, 1.355), (1, 0, 0), 0.026, 0.007, segs=10, rsegs=5)
    p.tube('steel_dark', STEEL, round_path([(0.3, -0.2, 0.775), (0.3, -0.2, 0.9), (0.36, -0.2, 1.02), (0.4, -0.2, 1.04)], 0.06, 4), 0.008, segs=6)
    p.cyl(MATTE, INK, (0.39, -0.2, 1.036), (0.45, -0.2, 1.06), 0.02, segs=8, bevel=0.008)
    p.tube('cable', RUBBER, round_path([(-0.45, -0.3, 0.25), (-0.5, -0.3, 0.25), (-0.5, -0.3, 0.03), (-0.5, -0.62, 0.03)], 0.04), 0.02, segs=6)
    p.tube('cable', RUBBER, round_path([(-0.45, -0.2, 0.3), (-0.52, -0.2, 0.3), (-0.52, -0.2, 0.025), (-0.52, 0.5, 0.025)], 0.04), 0.014, segs=6)

# ---- the garden: three hydroponic channels of vegetables under grow lamps, fed from a tank at one end ----
# The plants wear one material, prop_leaf: shaped leaves (each a little curved sheet, cupped across and arched along,
# its outline cut by the picture's alpha) out of the atlas public/assets/props/garden.webp (tools/plants.mjs), and stems,
# fruit, roots, flowers and tags. The clear channels and their water wear prop_clear. Their corners carry a second uv:
#   prop_leaf   x = lamp*40 rounded down + how far it sways (0..0.98): how much of the rack's own grow lamp falls on it
#               y = kind + phase (0..0.98): 0 leaf, 1 glossy leaf, 2 fruit, 3 stem and root, 4 petal and tag
#   prop_clear  x = 0 acrylic, 1 water
LEAFM, CLEAR = 'prop_leaf', 'prop_clear'
K_LEAF, K_GLOSS, K_FRUIT, K_STEM, K_FLAT = 0, 1, 2, 3, 4
_PLANTS = {}
def plant_rects():
    if not _PLANTS:
        import json
        with open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'plants.json')) as f: _PLANTS.update(json.load(f))
    return _PLANTS

def _g_uv(rect, u, v):
    """A place in a picture of the atlas (u across, v up from its foot) -> the model's uv (Blender's: v up the atlas)."""
    r = plant_rects()[rect]
    return (r['u0'] + (r['u1'] - r['u0']) * u, 1.0 - (r['v1'] - (r['v1'] - r['v0']) * v))

def _g_put(p, m, verts, quads, cols, uvs, uv2s):
    """Faces straight into a soup, with both uv sets (verts in the piece's present frame)."""
    s = p.soups.setdefault(m, Soup())
    if not s.uv2 and s.c: s.uv2 = [(0.0, 0.0)] * len(s.c)
    n = len(s.v)
    s.v += [(p.at @ Vector(q))[:] for q in verts]
    for f in quads:
        s.f.append(tuple(i + n for i in f))
        for i in f:
            c = cols[i]; s.c.append((c[0], c[1], c[2], 1.0)); s.uv.append(uvs[i]); s.own_uv.append(True); s.uv2.append(uv2s[i])

def _g_after(p, m, c0, uvfn, swayfn, kind, phase):
    """Give the corners a shape just added to `m` has (from corner c0 on) their uvs: uvfn(point) -> uv, swayfn(point) -> sway."""
    s = p.soups[m]
    if len(s.uv2) < c0: s.uv2 += [(0.0, 0.0)] * (c0 - len(s.uv2))
    inv = p.at.inverted(); k = 0; fi = 0
    while k < c0: k += len(s.f[fi]); fi += 1
    for f in s.f[fi:]:
        for i in f:
            q = inv @ Vector(s.v[i])
            s.uv[k] = uvfn(q); s.own_uv[k] = True
            s.uv2.append((min(swayfn(q), 0.98), kind + phase)); k += 1

def _g_stem(p, path, r, tint, phase, sway, segs=5, kind=K_STEM, rect='stem'):
    """A stem swept along a path, the stem picture run along it, swaying as `sway(point)`."""
    s = p.soups.setdefault(LEAFM, Soup()); c0 = len(s.c)
    p.tube(LEAFM, tint, path, r, segs=segs, caps=False)
    P = [Vector(q) for q in path]; L = sum((P[i + 1] - P[i]).length for i in range(len(P) - 1)) or 1.0
    def uvfn(q):
        best = min(range(len(P)), key=lambda i: (P[i] - q).length)
        return _g_uv(rect, 0.3 + 0.4 * ((q.x * 31 + q.y * 17) % 1.0), 0.1 + 0.8 * (best / max(len(P) - 1, 1)))
    _g_after(p, LEAFM, c0, uvfn, sway, kind, phase)

def _g_fruit(p, at, r, tint, phase, sway, rect='skin', stretch=1.0, segs=8, rings=5, kind=K_FRUIT, down=False):
    """A round fruit (a tomato: a little flattened and lobed) or, with `down`, a strawberry's cone hanging tip down."""
    s = p.soups.setdefault(LEAFM, Soup()); c0 = len(s.c)
    at = Vector(at)
    if down:
        prof = [(0.0, 0.0), (r * 0.45, r * 0.25), (r * 0.85, r * 0.8), (r, r * 1.35), (r * 0.8, r * 1.75), (0.0, r * 1.85)]
        p.lathe(LEAFM, tint, at - Vector((0, 0, r * 1.85 * stretch)), (0, 0, 1), [(a, b * stretch) for a, b in prof], segs=segs)
    else:
        p.ball(LEAFM, tint, at, r, segs=segs, rings=rings, scale=(1.0, 1.0, 0.82 * stretch))
    def uvfn(q):
        d = q - at; lon = math.atan2(d.y, d.x) / (2 * math.pi) + 0.5; lat = 0.5 + 0.5 * max(-1.0, min(1.0, d.z / (r * (1.9 if down else 0.82))))
        return _g_uv(rect, 0.06 + 0.88 * (1.0 - abs(2.0 * lon - 1.0)), 0.06 + 0.88 * lat)
    _g_after(p, LEAFM, c0, uvfn, lambda q: sway, kind, phase)

def _g_leaf(p, rect, base, yaw, pitch, length, tint, phase, sway0=0.0, sway1=0.5, droop=0.6, cup=0.25, ruffle=0.0, roll=0.0,
            nu=4, nv=4, kind=K_LEAF, width=None, flip=False):
    """A leaf: the picture `rect` (its stalk at its foot) laid on a curved sheet from `base`, heading `yaw` round from +X and
    rising at `pitch` (radians), its midrib bending down by `droop` toward the tip, its sides lifted by `cup` (of its half
    width; less than 0 lets them fall), its edge waved by `ruffle`, the whole turned about its midrib by `roll`."""
    r = plant_rects()[rect]
    w = width if width is not None else length * r['w'] / r['h']
    base = Vector(base)
    head = Vector((math.cos(yaw), math.sin(yaw), 0.0)); side0 = Vector((-math.sin(yaw), math.cos(yaw), 0.0))
    seed = (base.x * 13.1 + base.y * 7.7 + base.z * 3.3 + yaw) % 6.283
    mid = [base]; frames = []
    for j in range(nv + 1):
        t = j / nv
        a = pitch - droop * t ** 1.5
        d = head * math.cos(a) + Vector((0, 0, math.sin(a)))
        sd = (Matrix.Rotation(roll * (0.4 + 0.6 * t), 3, d) @ side0).normalized()
        n = sd.cross(d).normalized()
        frames.append((d, sd, n))
        if j < nv: mid.append(mid[-1] + d * (length / nv))
    V = []; C = []; UV = []; U2 = []
    for j in range(nv + 1):
        t = j / nv; d, sd, n = frames[j]
        for i in range(nu + 1):
            u = i / nu; x = (u - 0.5) * w; e = abs(2 * u - 1)
            off = cup * (w * 0.5) * e * e * math.sin(math.pi * min(1.0, t * 1.4 + 0.15))
            off += ruffle * (w * 0.5) * e ** 1.5 * math.sin(t * 9.0 + u * 7.0 + seed) * (0.3 + 0.7 * t)
            V.append(mid[j] + sd * x + n * off)
            C.append(tint)
            UV.append(_g_uv(rect, 1.0 - u if flip else u, t))
            U2.append((min(sway0 + (sway1 - sway0) * t ** 1.3, 0.98), kind + phase + 0.04 * t))
    F = [(j * (nu + 1) + i, j * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i + 1, (j + 1) * (nu + 1) + i) for j in range(nv) for i in range(nu)]
    _g_put(p, LEAFM, V, F, C, UV, U2)
    return mid[-1]

def _g_card(p, rect, corners, tint, phase=0.0, sway=0.0, kind=K_FLAT, sway_top=None):
    """A flat picture of the atlas on four corners (bottom-left, bottom-right, top-right, top-left)."""
    st = sway if sway_top is None else sway_top
    _g_put(p, LEAFM, corners, [(0, 1, 2, 3)], [tint] * 4, [_g_uv(rect, 0, 0), _g_uv(rect, 1, 0), _g_uv(rect, 1, 1), _g_uv(rect, 0, 1)],
           [(sway, kind + phase), (sway, kind + phase), (st, kind + phase), (st, kind + phase)])

def _g_jitter(rng, c, k=0.12):
    """A tint, nudged a little in brightness and hue so no two neighbours match."""
    b = 1.0 + rng.uniform(-k, k); h = rng.uniform(-k, k) * 0.6
    return (min(c[0] * b * (1 + h), 1.6), min(c[1] * b, 1.6), min(c[2] * b * (1 - h), 1.6))

WHITE_T = (1.0, 1.0, 1.0)
def _g_pot(p, at, lid):
    """A net pot sunk in the lid, the top of its block of wool showing."""
    x, y = at
    p.cyl(MATTE, GRAPHITE, (x, y, lid - 0.004), (x, y, lid + 0.007), 0.04, segs=8)
    p.box(MATTE, (0.42, 0.36, 0.24), (x, y, lid + 0.009), (0.045, 0.045, 0.01), 0.0)

def _g_roots(p, rng, at, lid, floor, phase):
    """Pale roots trailing from a pot into the channel's water: two crossed cards."""
    x, y = at; h = lid - floor - 0.006
    for k in range(2):
        a = rng.uniform(0, math.pi) + k * math.pi / 2; w = rng.uniform(0.07, 0.1)
        dx, dy = math.cos(a) * w / 2, math.sin(a) * w / 2; lean = rng.uniform(-0.02, 0.02)
        _g_card(p, 'roots', [(x - dx + lean, y - dy, lid - h), (x + dx + lean, y + dy, lid - h), (x + dx, y + dy, lid - 0.045), (x - dx, y - dy, lid - 0.045)],
                _g_jitter(rng, (0.95, 0.92, 0.8), 0.06), phase, 0.12, K_STEM, sway_top=0.0)

def _lettuce(p, rng, at, r, sort):
    """A head of lettuce: rings of leaves round a pale heart, the outer ones broad and spilling, the inner ones upright and
    cupped. `sort`: butter, frilly, lollo, oak or cos."""
    look = {'butter': (('butter-a', 'butter-b'), (0.92, 1.0, 0.82), 0.22, 0.25),
            'frilly': (('frilly',), (0.95, 1.0, 0.78), 0.3, 0.45),
            'lollo': (('lollo',), (1.0, 0.95, 0.95), 0.25, 0.45),
            'oak': (('oak',), (1.0, 0.97, 0.92), 0.18, 0.2),
            'cos': (('cos',), (0.9, 1.0, 0.85), 0.35, 0.1)}[sort]
    rects, tint0, cup, ruffle = look
    phase = rng.random() * 0.9
    p.push(at, rot=(0, 0, rng.uniform(0, 360)))
    upright = 1.35 if sort == 'cos' else 1.0
    rings = [(8, 1.0, math.radians(rng.uniform(26, 34)) * upright, 1.2), (7, 0.85, math.radians(50) * upright, 0.75),
             (5, 0.66, math.radians(66), 0.3), (4, 0.48, math.radians(78), -0.35)]
    if sort == 'cos': rings = rings[1:]
    k = 0
    for ri, (n, size, pitch, droop) in enumerate(rings):
        for i in range(n):
            yaw = 2.399 * k + rng.uniform(-0.2, 0.2); k += 1
            inner = ri / (len(rings) - 1)
            t = _g_jitter(rng, tuple(tint0[c] * (1.0 + 0.25 * inner) for c in range(3)), 0.08)
            ln = r * size * rng.uniform(0.9, 1.1) * (1.25 if sort == 'cos' else 1.0)
            off = 0.008 + 0.012 * (1 - inner)
            _g_leaf(p, rng.choice(rects), (math.cos(yaw) * off, math.sin(yaw) * off, 0.004 + 0.01 * ri), yaw, pitch + rng.uniform(-0.12, 0.12), ln, t, phase,
                    sway0=0.0, sway1=0.25 + 0.25 * (1 - inner), droop=droop + rng.uniform(-0.15, 0.15), cup=cup + 0.25 * inner, ruffle=ruffle,
                    roll=rng.uniform(-0.25, 0.25), nu=3 if ri < 2 else 2, nv=4 if ri < 2 else 3, flip=rng.random() < 0.5)
    p.pop()

def _g_age(c, t):
    """A tint as a leaf's age reads from far: old leaves low down deeper and bluer, new growth at the tips lighter and yellower."""
    old, young = (0.62, 0.8, 0.82), (1.14, 1.18, 0.62)
    k = [old[i] + (young[i] - old[i]) * max(0.0, min(1.0, t)) for i in range(3)]
    return tuple(c[i] * k[i] for i in range(3))

def _g_climb(start, height, drift, arch, n, wobble, phase):
    """A stem's path: up `height` with a little `drift`, then turning over along `arch` and drooping at its head."""
    P = []
    for i in range(n + 1):
        t = i / n
        up = min(t / 0.8, 1.0); over = max(0.0, (t - 0.72) / 0.28)
        q = Vector(start) + Vector((0, 0, height * up - 0.12 * over * over)) + Vector(drift) * t + Vector(arch) * (over * (2 - over))
        q += Vector((wobble * math.cos(t * 9 + phase * 6), wobble * math.sin(t * 9 + phase * 6), 0))
        P.append(q)
    return P

def _tomato(p, rng, at, top, lid, front=False):
    """A tomato plant: a leader up its string to the lamp bar, turning over under it, and one or two side stems leaning out
    along the rack; dense compound leaves (old and blue-green low, young and yellow-green at the tips), side shoots, and
    trusses hanging clear of the stems at several heights, ripening from the bottom up; flowers at the heads. A plant at
    the front throws a truss and a few leaves out past the frame."""
    x0, y0 = at; phase = rng.random() * 0.9
    H = top - lid
    sway = lambda q: min(0.05 + 0.55 * max(q.z - lid, 0.0) / H, 0.7)
    stems = []
    lead = _g_climb((x0, y0, lid + 0.005), H - 0.02, (0.02, rng.uniform(-0.04, 0.04), 0), (rng.uniform(0.1, 0.18), rng.uniform(-0.08, 0.08), 0), 16, 0.01, phase)
    stems.append((lead, 0.008))
    for k in range(rng.randint(1, 2)):
        b = lead[rng.randint(2, 4)]; side = 1 if (k == 0) == (rng.random() < 0.5) else -1
        stems.append((_g_climb(b, (top - b.z) * rng.uniform(0.75, 0.95), (rng.uniform(-0.02, 0.06), side * rng.uniform(0.1, 0.17), 0),
                               (rng.uniform(0.05, 0.14), side * 0.06, 0), 12, 0.008, phase + 0.3 * k), 0.0055))
    stages = [[(0.7, 0.025, 0.012), (0.74, 0.04, 0.014), (0.64, 0.02, 0.01)],                   # ripe
              [(0.8, 0.14, 0.015), (0.76, 0.07, 0.012), (0.8, 0.26, 0.02)],                     # turning
              [(0.42, 0.62, 0.1), (0.36, 0.56, 0.09), (0.52, 0.55, 0.05)]]                      # green
    trusses = 0
    for si, (path, r0) in enumerate(stems):
        n = len(path) - 1
        _g_stem(p, path, [r0 * (1.0 - 0.5 * i / n) for i in range(n + 1)], _g_jitter(rng, (0.5, 0.72, 0.32), 0.06), phase, sway, segs=5)
        # leaves at the nodes, turning round the stem
        for i in range(1, n + 1):
            t = i / n; b = path[i]
            yaw = i * 2.3 + phase * 6.0 + si + rng.uniform(-0.3, 0.3)
            if math.cos(yaw) < -0.35: yaw = math.pi - yaw                           # (not into the backing sheet)
            ln = rng.uniform(0.24, 0.32) * (1.1 - 0.45 * t) * (1.0 if si == 0 else 0.85)
            tint = _g_jitter(rng, _g_age((0.95, 1.0, 0.9), (b.z - lid) / H * 1.1 + 0.1 * rng.random()), 0.07)
            _g_leaf(p, rng.choice(('tomato-a', 'tomato-b')), b, yaw, math.radians(rng.uniform(18, 42)), ln, tint, phase,
                    sway0=sway(b), sway1=min(sway(b) + 0.35, 0.98), droop=rng.uniform(1.0, 1.5), cup=0.1, roll=rng.uniform(-0.45, 0.45), nu=2, nv=3, flip=rng.random() < 0.5)
            if i % 3 == 1 and t < 0.8:                                                   # a side shoot in the axil
                ya = yaw + rng.choice((-1, 1)) * rng.uniform(0.6, 1.0)
                _g_leaf(p, 'tomato-b', b, ya, math.radians(rng.uniform(45, 65)), ln * 0.6, _g_age((1.0, 1.05, 0.9), 0.9), phase,
                        sway0=sway(b), sway1=min(sway(b) + 0.3, 0.98), droop=0.7, cup=0.15, roll=rng.uniform(-0.3, 0.3), nu=2, nv=2, flip=rng.random() < 0.5)
        # trusses: a stalk arching out and down, the fruit hanging clear under it
        ts = (0.42, 0.6, 0.78) if si == 0 else (0.62,)
        for k, t in enumerate(ts):
            b = path[int(t * n)]
            out = front and si == 0 and k == 1
            yaw = rng.uniform(-0.9, 0.9) if not out else rng.uniform(-0.25, 0.25)
            if si > 0: yaw = math.atan2(path[-1].y - path[0].y, 0.4)
            d = Vector((math.cos(yaw), math.sin(yaw), 0.0)); reach = 0.34 if out else rng.uniform(0.1, 0.15)
            stalk = [b, b + d * reach * 0.4 + Vector((0, 0, 0.025)), b + d * reach * 0.8 + Vector((0, 0, 0.0)), b + d * reach - Vector((0, 0, 0.05))]
            _g_stem(p, round_path(stalk, 0.03, 2), 0.003, (0.5, 0.7, 0.32), phase, sway, segs=4)
            nf = rng.randint(4, 5)
            stage = (0, 0, 1)[k] if si == 0 else rng.choice((0, 1))                    # (mostly ripe: red is what reads from the court)
            for j in range(nf):
                u = 0.25 + 0.75 * j / max(nf - 1, 1)
                a_ = stalk[1].lerp(stalk[3], u)
                rad = rng.uniform(0.022, 0.028) * (1.0 - 0.1 * stage)
                q = a_ + Vector((rng.uniform(-0.02, 0.02), rng.uniform(-0.025, 0.025), -0.03 - rad))
                _g_stem(p, [a_, q + Vector((0, 0, rad * 0.8))], 0.0018, (0.5, 0.7, 0.32), phase, sway, segs=3)
                col = rng.choice(stages[min(stage + (1 if j == nf - 1 and stage < 2 else 0), 2)])
                _g_fruit(p, q, rad, col, phase, min(sway(b) + 0.15, 0.98), segs=7, rings=5)
                _g_card(p, 'calyx', [(q.x - rad * 0.8, q.y - rad * 0.8, q.z + rad * 0.78), (q.x + rad * 0.8, q.y - rad * 0.8, q.z + rad * 0.78),
                                     (q.x + rad * 0.8, q.y + rad * 0.8, q.z + rad * 0.84), (q.x - rad * 0.8, q.y + rad * 0.8, q.z + rad * 0.84)], (0.8, 1.0, 0.75), phase, min(sway(b) + 0.15, 0.98), K_LEAF)
            trusses += 1
            if out:                                                                         # and a few leaves out past the frame with it
                for m in range(3):
                    q = b + d * (0.15 + 0.08 * m)
                    _g_leaf(p, 'tomato-a', q, yaw + rng.uniform(-0.8, 0.8), math.radians(rng.uniform(5, 25)), rng.uniform(0.2, 0.26), _g_age((0.95, 1.0, 0.9), 0.6), phase,
                            sway0=sway(q), sway1=min(sway(q) + 0.4, 0.98), droop=1.3, cup=0.1, roll=rng.uniform(-0.3, 0.3), nu=2, nv=3)
        # flowers at the head
        h = path[int(0.9 * n)]; d = Vector((1.0, rng.uniform(-0.6, 0.6), 0)).normalized()
        sd = Vector((-d.y, d.x, 0)) * 0.035
        _g_card(p, 'flowers', [h - sd, h + sd, h + sd + d * 0.03 + Vector((0, 0, 0.06)), h - sd + d * 0.03 + Vector((0, 0, 0.06))], WHITE_T, phase, sway(h), K_FLAT, sway_top=min(sway(h) + 0.2, 0.98))

def _herb(p, rng, at, sort, H):
    """A bush of herbs, `H` tall: basil (green or purple) in pairs of leaves up branching stems with a bud at each tip;
    parsley and mint as a dense clump of sprigs. Old leaves below darker, young ones at the top lighter."""
    phase = rng.random() * 0.9
    p.push(at, rot=(0, 0, rng.uniform(0, 360)))
    if sort in ('basil', 'purple'):
        rect = 'basil' if sort == 'basil' else 'purple-basil'
        tint = (1.0, 1.08, 0.82) if sort == 'basil' else (1.35, 1.2, 1.35)
        stems = rng.randint(6, 7)
        for s_ in range(stems):
            a = 2 * math.pi * s_ / stems + rng.uniform(-0.3, 0.3); lean = rng.uniform(0.15, 0.5) if s_ else 0.05; h = H * rng.uniform(0.75, 1.0) * (1.0 if s_ else 1.1)
            d = Vector((math.cos(a) * math.sin(lean), math.sin(a) * math.sin(lean), math.cos(lean)))
            path = [Vector((0, 0, 0.005)) + d * h * i / 6 + Vector((0, 0, -0.03 * (i / 6) ** 2)) for i in range(7)]
            sw = lambda q, h=h: min(0.05 + 0.6 * q.z / h, 0.75)
            _g_stem(p, path, [0.006 - 0.0005 * i for i in range(7)], (0.48, 0.7, 0.3) if sort == 'basil' else (0.32, 0.16, 0.24), phase, sw, segs=4)
            for i in range(1, 7):
                b = path[i]; t = i / 6; size = 0.13 * (1.25 - 0.55 * t)
                for side in (-1, 1):
                    yaw = a + side * math.pi / 2 + i * 0.8 + rng.uniform(-0.2, 0.2)
                    c = _g_jitter(rng, _g_age(tint, 0.1 + 0.9 * t) if sort == 'basil' else tint, 0.07)
                    _g_leaf(p, rect, b, yaw, math.radians(rng.uniform(15, 35)), size * rng.uniform(0.85, 1.15), c, phase,
                            sway0=sw(b), sway1=min(sw(b) + 0.2, 0.98), droop=0.55, cup=0.18, roll=rng.uniform(-0.15, 0.15), nu=2, nv=2, kind=K_GLOSS)
            top = path[-1]
            if sort == 'basil':
                _g_card(p, 'basil-top', [top + Vector((-0.035, -0.035, 0.004)), top + Vector((0.035, -0.035, 0.004)), top + Vector((0.035, 0.035, 0.014)), top + Vector((-0.035, 0.035, 0.014))],
                        _g_age((1.0, 1.05, 0.9), 1.0), phase, sw(top), K_GLOSS)
    else:
        rect = 'parsley' if sort == 'parsley' else 'mint'
        base = (0.85, 1.0, 0.8) if sort == 'parsley' else (0.78, 1.0, 0.95)
        n = rng.randint(16, 18)
        for i in range(n):
            a = 2.399 * i + rng.uniform(-0.2, 0.2); inner = i / n
            pitch = math.radians(rng.uniform(40, 58) + 30 * inner)
            ln = H * rng.uniform(0.85, 1.15) * (0.8 + 0.35 * inner)
            _g_leaf(p, rect, (math.cos(a) * 0.012, math.sin(a) * 0.012, 0.004), a, pitch, ln,
                    _g_jitter(rng, _g_age(base, 0.25 + 0.75 * inner), 0.08), phase, sway0=0.0, sway1=0.65, droop=rng.uniform(0.5, 0.9), cup=0.15, roll=rng.uniform(-0.6, 0.6), nu=2, nv=3)
    p.pop()

def _strawberry(p, rng, at, lid, lip):
    """A strawberry plant at the channel's front: a full crown of trifoliate leaves, fruit on short sturdy stalks hanging
    well over the lip (red, a pale one), a runner arching out with a plantlet at its end, a white flower."""
    x0, y0 = at; phase = rng.random() * 0.9
    crown = Vector((x0, y0, lid + 0.01))
    sw = lambda q: min(0.05 + 3.0 * abs(q.z - lid) + 2.0 * max(q.x - lip, 0.0), 0.7)
    for i in range(12):
        yaw = 2.399 * i + rng.uniform(-0.25, 0.25)
        if math.cos(yaw) < -0.5: yaw = math.pi - yaw
        d = Vector((math.cos(yaw), math.sin(yaw), 0)); h = rng.uniform(0.05, 0.13)
        end = crown + d * rng.uniform(0.03, 0.07) + Vector((0, 0, h))
        _g_stem(p, [crown, crown + d * 0.01 + Vector((0, 0, h * 0.6)), end], 0.003, (0.5, 0.7, 0.32), phase, sw, segs=4)
        _g_leaf(p, 'strawberry-leaf', end - d * 0.03, yaw, math.radians(rng.uniform(10, 35)), rng.uniform(0.14, 0.18), _g_jitter(rng, _g_age((0.95, 1.0, 0.9), h / 0.13), 0.08), phase,
                sway0=sw(end), sway1=min(sw(end) + 0.25, 0.98), droop=0.4, cup=0.2, roll=rng.uniform(-0.2, 0.2), nu=2, nv=3, kind=K_GLOSS)
    for j in range(3):
        dy = (j - 1) * 0.05 + rng.uniform(-0.015, 0.015)
        a = crown + Vector((0.05, dy * 0.4, 0.03)); b = Vector((lip + 0.015, y0 + dy, lid + 0.015)); c = Vector((lip + 0.04, y0 + dy * 1.15, lid - rng.uniform(0.05, 0.1)))
        _g_stem(p, round_path([crown, a, b, c], 0.025, 3), 0.0032, (0.5, 0.68, 0.3), phase, sw, segs=4)
        ripe = rng.random()
        col = (0.78, 0.02, 0.02) if ripe < 0.75 else (0.95, 0.88, 0.72)
        r = rng.uniform(0.016, 0.02)
        _g_fruit(p, c - Vector((0, 0, 0.004)), r, col, phase, sw(c), rect='berry-skin' if ripe < 0.75 else 'skin', down=True, segs=8, stretch=1.0)
        q = c; s = 0.016
        _g_card(p, 'calyx', [(q.x - s, q.y - s, q.z - 0.002), (q.x + s, q.y - s, q.z - 0.002), (q.x + s, q.y + s, q.z + 0.002), (q.x - s, q.y + s, q.z + 0.002)], (0.8, 1.0, 0.7), phase, sw(c), K_LEAF)
    # a runner: arching out over the lip and down, a little plantlet at its end
    side = rng.choice((-1, 1))
    e = Vector((lip + 0.09, y0 + side * 0.1, lid - rng.uniform(0.18, 0.26)))
    path = round_path([crown, crown + Vector((0.06, side * 0.03, 0.06)), Vector((lip + 0.03, y0 + side * 0.07, lid + 0.03)), e], 0.04, 3)
    _g_stem(p, path, 0.0022, (0.55, 0.3, 0.22), phase, sw, segs=3)
    for m in range(3):
        yaw = 2.1 * m + rng.uniform(-0.3, 0.3)
        _g_leaf(p, 'strawberry-leaf', e, yaw, math.radians(35), 0.08, _g_age((1.0, 1.0, 0.9), 0.9), phase, sway0=sw(e), sway1=0.98, droop=0.5, cup=0.2, nu=2, nv=2, kind=K_GLOSS)
    if rng.random() < 0.8:
        q = crown + Vector((rng.uniform(0.02, 0.05), rng.uniform(-0.04, 0.04), 0.13)); s = 0.018
        _g_stem(p, [crown, q - Vector((0, 0, 0.002))], 0.0022, (0.5, 0.68, 0.3), phase, lambda v: min(3.0 * max(v.z - lid, 0.0), 0.5), segs=3)
        _g_card(p, 'blossom', [(q.x - s * 0.3, q.y - s, q.z - s), (q.x + s * 0.3, q.y + s, q.z - s), (q.x + s * 0.3, q.y + s, q.z + s), (q.x - s * 0.3, q.y - s, q.z + s)], WHITE_T, phase, 0.3, K_FLAT)

def _trailer(p, rng, path, tint, gap=0.045, size=0.11):
    """A trailing vine along `path` (a strand falling from a channel's lip, or a climber up a post): glossy oval leaves at
    its nodes, turned out toward the court, swaying more toward its free end."""
    phase = rng.random() * 0.9
    P = [Vector(q) for q in path]
    L = sum((P[i + 1] - P[i]).length for i in range(len(P) - 1)) or 1.0
    acc = [0.0]
    for i in range(len(P) - 1): acc.append(acc[-1] + (P[i + 1] - P[i]).length)
    def at(s):
        for i in range(len(P) - 1):
            if acc[i + 1] >= s: return P[i].lerp(P[i + 1], (s - acc[i]) / max(acc[i + 1] - acc[i], 1e-6))
        return P[-1]
    hang = P[-1].z < P[0].z
    swf = (lambda s: 0.1 + 0.85 * s / L) if hang else (lambda s: 0.08)
    _g_stem(p, P, 0.003, (0.45, 0.6, 0.3), phase, lambda q: swf(min(range(len(P)), key=lambda i: (P[i] - q).length) / max(len(P) - 1, 1) * L), segs=4)
    s = gap * 0.5; k = 0
    while s < L:
        b = at(s); f = s / L
        yaw = rng.uniform(-1.1, 1.1) + (0.6 if k % 2 else -0.6)                         # (toward the court, either side of the strand)
        c = _g_jitter(rng, _g_age(tint, (1.0 - f) if hang else f), 0.08)
        _g_leaf(p, 'basil', b, yaw, math.radians(rng.uniform(-15, 25)), size * rng.uniform(0.8, 1.2) * (1.0 - 0.35 * f if hang else 1.0), c, phase,
                sway0=swf(s), sway1=min(swf(s) + 0.1, 0.98), droop=0.7, cup=0.25, roll=rng.uniform(-0.3, 0.3), nu=2, nv=2, kind=K_GLOSS)
        s += gap * rng.uniform(0.8, 1.2); k += 1

def _seedlings(p, rng, at, lid):
    """A propagation tray: a black tray of wool blocks, a seedling in each, under a clear dome."""
    x, y = at; nx, ny = 3, 5; cell = 0.045
    p.box(MATTE, RUBBER, (x, y, lid + 0.015), (nx * cell + 0.02, ny * cell + 0.02, 0.03), 0.004)
    for i in range(nx):
        for j in range(ny):
            cx, cy = x + (i - (nx - 1) / 2) * cell, y + (j - (ny - 1) / 2) * cell
            p.box(MATTE, (0.42, 0.36, 0.24), (cx, cy, lid + 0.034), (cell * 0.86, cell * 0.86, 0.012), 0.003)
            if rng.random() < 0.9:
                yaw = rng.uniform(0, math.pi); h = rng.uniform(0.03, 0.05); s = rng.uniform(0.018, 0.026)
                dx, dy = math.cos(yaw) * s, math.sin(yaw) * s
                _g_card(p, 'seedling', [(cx - dx, cy - dy, lid + 0.04), (cx + dx, cy + dy, lid + 0.04), (cx + dx, cy + dy, lid + 0.04 + h), (cx - dx, cy - dy, lid + 0.04 + h)],
                        _g_jitter(rng, (0.9, 1.0, 0.8), 0.1), rng.random() * 0.9, 0.0, K_LEAF, sway_top=0.3)
    # the dome: a clear lid with a rim and two vents
    w, d, h = nx * cell + 0.03, ny * cell + 0.03, 0.09
    _g_clear_box(p, (x, y, lid + 0.03 + h / 2), (w, d, h), 0)
    for k in (-1, 1): p.cyl(MATTE, RUBBER, (x, y + k * d * 0.25, lid + 0.03 + h), (x, y + k * d * 0.25, lid + 0.036 + h), 0.012, segs=8)

def _g_clear_box(p, at, size, what, faces='all'):
    """A clear box (acrylic, or `what` = 1: water): its faces into prop_clear, only those named (front, back, top...)."""
    s = p.soups.setdefault(CLEAR, Soup()); c0 = len(s.c)
    p.box(CLEAR, (0.85, 0.95, 0.95) if what == 0 else (0.3, 0.75, 0.55), at, size, 0.0)
    if faces != 'all':
        # (drop the faces not asked for)
        keep = []; cut_c = 0; kc = []
        k = 0; fi = 0
        while k < c0: k += len(s.f[fi]); fi += 1
        newf = s.f[fi:]; corners = list(range(c0, len(s.c)))
        ci = 0; nf = []; nc = []; nuv = []; nown = []
        for f in newf:
            q = [Vector(s.v[i]) for i in f]; c = sum(q, Vector()) / len(q); dlt = p.at.inverted() @ c - Vector(at)
            name = 'front' if dlt.x > size[0] * 0.49 else 'back' if dlt.x < -size[0] * 0.49 else 'top' if dlt.z > size[2] * 0.49 else 'bottom' if dlt.z < -size[2] * 0.49 else 'end'
            if name in faces:
                nf.append(f); nc += s.c[c0 + ci:c0 + ci + len(f)]; nuv += s.uv[c0 + ci:c0 + ci + len(f)]; nown += s.own_uv[c0 + ci:c0 + ci + len(f)]
            ci += len(f)
        s.f[fi:] = nf; s.c[c0:] = nc; s.uv[c0:] = nuv; s.own_uv[c0:] = nown
    if len(s.uv2) < c0: s.uv2 += [(0.0, 0.0)] * (c0 - len(s.uv2))
    s.uv2 += [(float(what), 0.0)] * (len(s.c) - c0)

def _g_lamp(lamps, q):
    """How much of the rack's own grow lamps falls on a point (0..1): from the bar above it, none under a lid."""
    best = 0.0
    for (zl, lid, y0, y1) in lamps:
        if q.z > zl or q.z < lid - 0.002: continue
        dz = zl - q.z; dx = q.x - 0.02
        e = 0.05 / (dz * dz + 0.035) * math.exp(-dx * dx / 0.18)
        e *= min(1.0, max(0.0, (q.y - y0 + 0.15) / 0.2)) * min(1.0, max(0.0, (y1 + 0.15 - q.y) / 0.2))
        best = max(best, e)
    return min(best, 1.0)

@piece('hydro-rack')
def _hydro(p):
    rng = random.Random(907)
    Y0, Y1 = -0.98, 1.48                                                                             # the channels' run; the tank stands beyond Y0
    ym, L = (Y0 + Y1) / 2, Y1 - Y0 - 0.06
    # the frame: six uprights on feet, a header along the top with its tell-tales, a pale backing sheet to throw the light forward
    for y in (Y0, ym, Y1):
        for x in (-0.38, 0.38):
            p.box(POWDER, CREAM, (x, y, 1.19), (0.05, 0.05, 2.22), 0.01)
            p.cyl(RUBBERM, STEEL, (x, y, 0.0), (x, y, 0.08), 0.035, r2=0.022, segs=8)
    p.box(POWDER, CREAM, (0, ym, 2.31), (0.84, Y1 - Y0 + 0.08, 0.1), 0.016)
    p.box(PLASTIC, SEA, (0.422, ym, 2.31), (0.008, Y1 - Y0 - 0.1, 0.05), 0.0)
    for k, c in enumerate((GREEN, GREEN, AMBER)): p.box(GLOW, shade(c, 0.6), (0.424, Y1 - 0.2 - k * 0.07, 2.31), (0.008, 0.03, 0.022), 0.0)
    p.box(MATTE, (0.5, 0.52, 0.5), (-0.395, ym, 1.2), (0.012, Y1 - Y0 - 0.06, 2.0), 0.0)                # (a clean reflector sheet)
    p.box(PLASTIC, CREAM, (0.428, Y0 + 0.3, 2.12), (0.01, 0.5, 0.3), 0.004)                            # a sign hung from the header, over the end bay
    p.decal('hydro-label', (0.433, Y0 + 0.3, 2.12), (1, 0, 0), w=0.47)
    for x in (-0.38, 0.38): p.box(POWDER, CREAM, (x, ym, 2.2), (0.035, Y1 - Y0, 0.035), 0.006)
    # three channels: each a clear-walled trough on rails (roots and water showing through), a lid with net pots, a lamp bar over it
    tiers = [(0.3, 'lettuce'), (0.9, 'herbs'), (1.5, 'tomato')]
    bars = [0.86, 1.46, 2.15]
    lamps = []
    LIP = 0.335
    for t, (z, what) in enumerate(tiers):
        lid = z + 0.16; zl = bars[t]
        lamps.append((zl, lid, Y0, Y1))
        for x in (-0.38, 0.38): p.box(POWDER, CREAM, (x, ym, z - 0.0175), (0.035, Y1 - Y0, 0.035), 0.006)  # the rails it sits on
        for y in (Y0, Y1): p.box(POWDER, CREAM, (0, y, z - 0.0175), (0.74, 0.035, 0.03), 0.006)
        p.box(PLASTIC, BONE, (0, ym, z + 0.008), (0.68, L, 0.016), 0.006)                                    # its floor
        for y in (Y0 + 0.03, Y1 - 0.03): p.box(PLASTIC, BONE, (0, y, z + 0.08), (0.68, 0.025, 0.16), 0.008)  # its end caps
        _g_clear_box(p, (-0.335 + 0.003, ym, z + 0.085), (0.006, L - 0.05, 0.15), 0, ('back',))
        _g_clear_box(p, (-0.005, ym, z + 0.016 + 0.045), (0.64, L - 0.06, 0.09), 1, ('top', 'front'))          # the water, the nutrient's tint
        _g_clear_box(p, (LIP - 0.003, ym, z + 0.085), (0.006, L - 0.05, 0.15), 0, ('front',))
        p.box(PLASTIC, (0.05, 0.075, 0.07), (0, ym, lid - 0.006), (0.7, L, 0.014), 0.004)                     # the lid
        p.box(PLASTIC, GRAPHITE, (0.352, ym, lid - 0.006), (0.012, L, 0.02), 0.003)                         # its front edge
        p.box(PLASTIC, SEA, (0.36, ym + L * 0.3, lid - 0.008), (0.004, 0.32, 0.012), 0.0)                    # a label strip on it
        # the drip line: a black hose along the back of the lid, a thin spaghetti tube and a stake to each pot
        p.cyl('cable', RUBBER, (-0.3, Y0 + 0.04, lid + 0.008), (-0.3, Y1 - 0.04, lid + 0.008), 0.007, segs=6)
        # the lamp bar: a graphite housing on two hangers, a wide full-spectrum strip with a pink line each side, misters
        hz = tiers[t + 1][0] - 0.004 if t < 2 else 2.26
        p.box(ALUP, GRAPHITE, (0.02, ym, zl + 0.018), (0.4, L - 0.1, 0.028), 0.008)
        p.box(GLOW, (1.0, 0.86, 0.72), (0.02, ym, zl + 0.003), (0.3, L - 0.16, 0.004), 0.0)
        for dx in (-0.17, 0.17): p.box(GLOW, PINK, (0.02 + dx, ym, zl + 0.003), (0.018, L - 0.16, 0.004), 0.0)
        for y in (Y0 + 0.25, Y1 - 0.25):
            p.cyl(ALUP, STEEL, (0.02, y, zl + 0.03), (0.02, y, hz), 0.006, segs=6)
        for k in range(5):
            y = Y0 + 0.2 + k * (L - 0.3) / 4
            p.cyl(ALUP, STEEL, (0.21, y, zl + 0.02), (0.235, y, zl + 0.0), 0.006, segs=6)
            p.cyl('brass', STEEL, (0.235, y, zl + 0.0), (0.24, y, zl - 0.01), 0.005, r2=0.003, segs=6)
        # the plants
        if what == 'lettuce':
            sorts = ['butter', 'lollo', 'frilly', 'oak', 'butter', 'cos', 'lollo', 'butter', 'frilly', 'oak', 'cos', 'butter']
            spots = [(0.17 if i % 2 == 0 else -0.14, Y0 + 0.2 + i * (L - 0.36) / 11) for i in range(12)]
            for i, (x, y) in enumerate(spots):
                if abs(y - ym) < 0.06: y += 0.07 * (1 if i % 2 else -1)
                _g_pot(p, (x, y), lid); _g_roots(p, rng, (x, y), lid, z + 0.02, rng.random())
                _lettuce(p, rng, (x, y, lid + 0.006), rng.uniform(0.21, 0.25) * (1.08 if x > 0 else 1.0), sorts[i])
            for i, y in enumerate((Y0 + 0.2, ym + 0.45)):
                p.push((LIP + 0.012, y, lid - 0.01), rot=(0, rng.uniform(-14, -6), 0))
                _g_card(p, 'tag-lettuce', [(0.0, -0.011, -0.05), (0.0, 0.011, -0.05), (0.0, 0.011, 0.045), (0.0, -0.011, 0.045)], WHITE_T, 0, 0.0, K_FLAT)
                p.pop()
        elif what == 'herbs':
            # strawberries along the front, spilling over the lip; herbs behind; a seedling tray at the far end
            for i, y in enumerate((Y0 + 0.17, Y0 + 0.52, ym - 0.1, ym + 0.24, ym + 0.56)):
                _g_pot(p, (0.2, y), lid); _g_roots(p, rng, (0.2, y), lid, z + 0.02, rng.random())
                _strawberry(p, rng, (0.2, y), lid, LIP + 0.02)
            herbs = ['basil', 'mint', 'purple', 'parsley', 'basil', 'purple', 'mint', 'basil', 'parsley']
            for i, s_ in enumerate(herbs):
                y = Y0 + 0.14 + i * (L - 0.56) / (len(herbs) - 1)
                if abs(y - ym) < 0.05: y += 0.06
                x = -0.16 + rng.uniform(-0.02, 0.02)
                _g_pot(p, (x, y), lid); _g_roots(p, rng, (x, y), lid, z + 0.02, rng.random())
                _herb(p, rng, (x, y, lid + 0.006), s_, rng.uniform(0.3, 0.36) if s_ in ('basil', 'purple') else rng.uniform(0.24, 0.29))
            _seedlings(p, rng, (0.02, Y1 - 0.24), lid)
            p.push((LIP + 0.012, Y0 + 0.42, lid - 0.01), rot=(0, -10, 0))
            _g_card(p, 'tag-basil', [(0.0, -0.011, -0.05), (0.0, 0.011, -0.05), (0.0, 0.011, 0.045), (0.0, -0.011, 0.045)], WHITE_T, 0, 0.0, K_FLAT)
            p.pop()
        else:
            # tomatoes climbing strings from the lid to a wire under the lamp bar
            n = 5
            for i in range(n):
                y = Y0 + 0.24 + i * (L - 0.46) / (n - 1)
                if abs(y - ym) < 0.06: y += 0.08
                x = 0.05 + rng.uniform(-0.03, 0.03)
                p.cyl(MATTE, (0.7, 0.62, 0.45), (x, y, lid), (x + 0.01, y, zl - 0.005), 0.0022, segs=4)       # the string
                _g_pot(p, (x, y), lid); _g_roots(p, rng, (x, y), lid, z + 0.02, rng.random())
                _tomato(p, rng, (x, y), zl - 0.03, lid, front=i % 2 == 0)
                p.tube('cable', RUBBER, [(-0.3, y, lid + 0.01), (-0.15, y, lid + 0.02), (x - 0.03, y + 0.01, lid + 0.006)], 0.0025, segs=4, caps=False)
            p.push((LIP + 0.012, ym + 0.75, lid - 0.01), rot=(0, -12, 0))
            _g_card(p, 'tag-tomato', [(0.0, -0.011, -0.05), (0.0, 0.011, -0.05), (0.0, 0.011, 0.045), (0.0, -0.011, 0.045)], WHITE_T, 0, 0.0, K_FLAT)
            p.pop()
        p.cyl('steel', STEEL, (-0.33, Y0 - 0.06, z + 0.2), (-0.33, Y1 - 0.06, z + 0.2), 0.014, segs=6)       # the feed manifold behind
        p.cyl('cable', RUBBER, (-0.33, Y0 - 0.06, z + 0.2), (-0.3, Y0 + 0.04, lid + 0.008), 0.006, segs=5)
    # what trails and climbs across the tiers: strands falling from the top channel's lip and from the header's ends, in
    # front of the tiers below; a vine up the middle and far front posts
    for k in range(6):
        y = Y0 + 0.35 + k * (L - 0.6) / 5 + rng.uniform(-0.06, 0.06)
        if abs(y - ym) < 0.07: y += 0.09
        z0 = tiers[2][0] + 0.165; z1 = rng.uniform(0.55, 1.15); dy = rng.uniform(-0.12, 0.12)
        path = [(0.34, y, z0 + 0.01), (0.4, y + dy * 0.1, z0 + 0.005), (0.44, y + dy * 0.3, z0 - 0.08)]
        for m in range(1, 9):
            f = m / 8; zz = z0 - 0.08 - (z0 - 0.08 - z1) * f
            path.append((0.445 + 0.02 * math.sin(f * 5 + k), y + dy * (0.3 + 0.7 * f) + 0.025 * math.sin(f * 7 + k * 2), zz))
        _trailer(p, rng, path, (1.08, 1.18, 0.7) if k % 2 else (0.82, 1.0, 0.82))
    for y, z1 in ((Y0 + 0.06, 1.25), (Y1 - 0.06, 0.95)):
        path = [(0.4, y, 2.265), (0.44, y, 2.2)] + [(0.45 + 0.015 * math.sin(m), y + 0.03 * math.sin(m * 1.3), 2.2 - (2.2 - z1) * m / 7) for m in range(1, 8)]
        _trailer(p, rng, path, (0.9, 1.08, 0.8))
    for y in (ym, Y1):
        path = [(0.38 + 0.042 * math.cos(m * 0.55 + 1.2), y + 0.042 * math.sin(m * 0.55 + 1.2), 0.47 + m * 0.05) for m in range(36)]
        path = [q if q[0] > 0.36 else (0.362 + (0.362 - q[0]) * 0.2, q[1], q[2]) for q in path]     # (round the post's front, not through the channels)
        _trailer(p, rng, path, (0.95, 1.1, 0.82), gap=0.05, size=0.095)
    # nothing through the lids, the lamp bars, the channel above or the backing sheet: a leaf that dips into a lid is lifted
    # onto it (or out past its front edge); one that rises into a bar or the channel above is held under it
    s = p.soups[LEAFM]
    sheet = set(); k = 0                                                                # (leaves only: stems and fruit keep their round)
    for f in s.f:
        if s.uv2[k][1] < 2.0: sheet.update(f)
        k += len(f)
    for i, q in enumerate(s.v):
        if i not in sheet: continue
        x, y, zq = q
        for t, (zl, lid, a, b) in enumerate(lamps):
            ceil = tiers[t + 1][0] - 0.008 if t < 2 else 2.255
            if lid - 0.03 < zq < lid + 0.004 and -0.36 < x < 0.362:
                if x > 0.34: x = 0.364
                else: zq = lid + 0.004
            elif -0.2 < x < 0.24 and zl - 0.008 < zq < zl + 0.04: zq = zl - 0.008
            elif -0.36 < x < 0.36 and ceil < zq < ceil + 0.2 and zq > zl: zq = ceil
        if x < -0.383: x = -0.383
        s.v[i] = (x, y, zq)
    # the bake: how much of its own lamp each corner of the plants sees, carried with how it sways
    s = p.soups[LEAFM]
    k = 0
    for f in s.f:
        for i in f:
            sw, ph = s.uv2[k]
            s.uv2[k] = (math.floor(_g_lamp(lamps, Vector(s.v[i])) * 40.0) + min(sw, 0.98), ph); k += 1
    # under the bottom channel: jerry cans of nutrient, A and B
    for k, (y, c) in enumerate(((ym - 0.5, SEA), (ym - 0.18, ORANGE), (ym + 0.5, CREAM))):
        p.box(PLASTIC, c, (0.02, y, 0.13), (0.2, 0.14, 0.24), 0.02)
        p.box(PLASTIC, c, (0.02, y + 0.02, 0.26), (0.1, 0.02, 0.03), 0.006)
        p.cyl(MATTE, GRAPHITE, (0.06, y - 0.04, 0.25), (0.06, y - 0.04, 0.275), 0.018, segs=8)
    # the tank: a drum on a skid with a domed lid, a clear sight tube with the green nutrient in it, a pump, the risers
    ty = -1.26
    p.box('steel_dark', STEEL, (0, ty, 0.04), (0.6, 0.42, 0.08), 0.01)
    p.lathe(PAINT, lambda f: CREAM if 0.86 < f.calc_center_median().z < 1.0 else SEA, (0, ty, 0), (0, 0, 1),
            [(0.19, 0.08), (0.21, 0.1), (0.21, 0.86), (0.21, 1.0), (0.21, 1.46), (0.19, 1.54), (0.12, 1.6), (0.0, 1.62)], segs=20)
    p.cyl('steel', STEEL, (0, ty, 1.61), (0, ty, 1.67), 0.06, segs=10, bevel=0.01)
    for z in (0.3, 1.3): p.ring('steel', STEEL, (0, ty, z), (0, 0, 1), 0.212, 0.012, segs=20, rsegs=4, squash=1.6)
    p.box('steel', STEEL, (0.205, ty, 0.82), (0.03, 0.08, 0.86), 0.008)
    _g_clear_box(p, (0.228, ty, 0.62), (0.014, 0.03, 0.46), 1)
    _g_clear_box(p, (0.228, ty, 0.82), (0.02, 0.036, 0.84), 0, ('front', 'end', 'top'))
    for k in range(9): p.box(PAINT, INK, (0.222, ty + 0.024, 0.45 + k * 0.08), (0.004, 0.012 if k % 2 else 0.02, 0.004), 0.0)
    p.box(PAINT, GRAPHITE, (0.26, ty + 0.02, 0.2), (0.2, 0.3, 0.22), 0.02)                          # the pump
    p.cyl(PAINT, ORANGE, (0.26, ty - 0.1, 0.36), (0.26, ty + 0.12, 0.36), 0.065, segs=12, bevel=0.012)
    p.box(GLOW, shade(GREEN, 0.6), (0.362, ty + 0.1, 0.25), (0.006, 0.022, 0.022), 0.0)
    p.tube('steel', STEEL, round_path([(0.26, ty + 0.12, 0.36), (0.26, Y0 - 0.06, 0.36), (-0.33, Y0 - 0.06, 0.36), (-0.33, Y0 - 0.06, tiers[2][0] + 0.2)], 0.05), 0.016, segs=6)
    p.cyl('brass', STEEL, (0.08, ty + 0.19, 1.2), (0.08, ty + 0.23, 1.2), 0.05, segs=12, bevel=0.006)   # a gauge on the tank's side
    p.cyl(GLOSS, WHITE, (0.08, ty + 0.23, 1.2), (0.08, ty + 0.234, 1.2), 0.04, segs=12)
    p.tube('cable', RUBBER, round_path([(-0.1, ty + 0.1, 1.56), (-0.15, ty + 0.2, 1.75), (-0.3, Y0 - 0.02, 1.85), (-0.3, Y0 + 0.04, tiers[2][0] + 0.17)], 0.06), 0.01, segs=6)
    # the controller on the end post: a small green screen and three keys
    p.box(PLASTIC, GRAPHITE, (0.4, Y0 - 0.02, 1.25), (0.07, 0.26, 0.3), 0.014)
    p.card(SCREEN, GREEN, [(0.437, Y0 - 0.13, 1.25), (0.437, Y0 + 0.09, 1.25), (0.437, Y0 + 0.09, 1.38), (0.437, Y0 - 0.13, 1.38)])
    for k in range(3): p.box(GLOW if k == 0 else PLASTIC, shade(AMBER, 0.7) if k == 0 else BONE, (0.44, Y0 - 0.09 + k * 0.07, 1.17), (0.012, 0.045, 0.035), 0.005)

# ---- the suit lockers: three open stalls, a pressure suit hanging in two of them ----
SUIT = (0.72, 0.7, 0.66)
def _suit(p, y, stripe):
    """A pressure suit on its hanger, front to +x."""
    # trunk, with the collar ring the helmet locks to and a chest pack; a stripe over each shoulder
    p.box(MATTE, SUIT, (0.02, y, 1.28), (0.27, 0.46, 0.52), 0.09, segs=2)
    p.box(MATTE, SUIT, (0.02, y, 0.98), (0.25, 0.4, 0.2), 0.07, segs=2)
    p.ring('chrome', STEEL, (0.02, y, 1.555), (0, 0, 1), 0.11, 0.018, segs=14, rsegs=5)
    p.cyl(MATTE, INK, (0.02, y, 1.53), (0.02, y, 1.56), 0.1, segs=12)
    p.box(PLASTIC, GRAPHITE, (0.165, y, 1.3), (0.07, 0.26, 0.2), 0.02)
    for k, c in enumerate((GREEN, AMBER, REDLAMP)): p.box(GLOW, shade(c, 0.5), (0.203, y - 0.07 + k * 0.035, 1.35), (0.006, 0.018, 0.018), 0.0)
    p.box(PLASTIC, BONE, (0.203, y + 0.06, 1.28), (0.006, 0.07, 0.09), 0.003)
    p.tube('cable', RUBBER, round_path([(0.19, y - 0.1, 1.22), (0.24, y - 0.16, 1.1), (0.16, y - 0.2, 0.98)], 0.06, 4), 0.016, segs=6)
    for s in (-1, 1):
        p.box(MATTE, stripe, (0.02, y + s * 0.17, 1.5), (0.24, 0.07, 0.06), 0.02)
        # an arm hanging a little out, banded at the elbow, ending in a dark glove
        p.push((0.02, y + s * 0.27, 1.44), rot=(s * 9, 4, 0))
        p.ball(MATTE, SUIT, (0, 0, 0), 0.095, segs=10, rings=6)
        p.lathe(MATTE, lambda f, c=stripe: c if -0.36 < f.calc_center_median().z - 1.44 + 0.0 < -0.2 else SUIT, (0, 0, 0), (0, 0, -1),
                [(0.085, 0.0), (0.082, 0.24), (0.088, 0.26), (0.088, 0.3), (0.078, 0.32), (0.07, 0.52)], segs=10)
        p.ring('chrome', STEEL, (0, 0, -0.53), (0, 0, 1), 0.066, 0.012, segs=10, rsegs=4)
        p.box(MATTE, GRAPHITE, (0.01, 0, -0.62), (0.09, 0.11, 0.16), 0.035, segs=2)
        p.pop()
        # a leg, banded at the knee; the boot stands on the stall's floor under it
        p.lathe(MATTE, lambda f, c=stripe: c if 0.62 < f.calc_center_median().z < 0.7 else SUIT, (0.02, y + s * 0.11, 0), (0, 0, 1),
                [(0.085, 0.5), (0.09, 0.62), (0.095, 0.66), (0.09, 0.7), (0.1, 0.9)], segs=10)
        p.box(MATTE, GRAPHITE, (0.05, y + s * 0.11, 0.455), (0.3, 0.15, 0.13), 0.04, segs=2)
        p.box(MATTE, INK, (0.05, y + s * 0.11, 0.4), (0.32, 0.16, 0.035), 0.01)
    p.box(MATTE, SUIT, (0.02, y, 0.9), (0.2, 0.3, 0.1), 0.04)

def _helmet(p, at, visor):
    p.push(at)
    p.ball(PLASTIC, WHITE, (0, 0, 0.17), 0.17, segs=14, rings=9)
    p.ball(GLOSS, visor, (0.055, 0, 0.17), 0.14, segs=12, rings=8, scale=(0.95, 0.98, 0.82))
    p.cyl('chrome', STEEL, (0, 0, 0.0), (0, 0, 0.04), 0.11, segs=14, bevel=0.008)
    for s in (-1, 1): p.cyl(PLASTIC, ORANGE, (0, s * 0.16, 0.17), (0, s * 0.185, 0.17), 0.04, segs=8, bevel=0.006)
    p.pop()

@piece('suit-locker')
def _locker(p):
    HY = 1.26; D = 0.25                                                                             # half its length, half its depth
    p.box('steel_dark', STEEL, (0, 0, 0.05), (2 * D - 0.04, 2 * HY - 0.04, 0.1), 0.008)
    p.box(POWDER, BLUEGREY, (-D + 0.015, 0, 1.2), (0.03, 2 * HY, 2.2), 0.006)                         # the back
    for y in (-HY + 0.02, -0.42, 0.42, HY - 0.02): p.box(POWDER, BLUEGREY, (0, y, 1.2), (2 * D, 0.04, 2.2), 0.008)
    p.box(POWDER, CREAM, (0.0, 0, 2.2), (2 * D + 0.03, 2 * HY + 0.03, 0.2), 0.016)                    # the header
    p.box(POWDER, ORANGE, (D + 0.016, 0, 2.2), (0.008, 2 * HY - 0.04, 0.05), 0.0)
    p.box(POWDER, shade(BLUEGREY, 1.25), (0.0, 0, 0.345), (2 * D, 2 * HY - 0.04, 0.05), 0.008)          # the stalls' floor, a bench height off the deck
    p.box(POWDER, shade(BLUEGREY, 1.25), (-0.03, 0, 1.78), (2 * D - 0.06, 2 * HY - 0.04, 0.03), 0.006)   # the helmet shelf
    for k, y in enumerate((-0.84, 0.0, 0.84)):
        # a number plate and a tell-tale over each stall; a rail to hang from; a vent in the back
        p.box(PLASTIC, INK, (D + 0.016, y - 0.06, 2.2), (0.01, 0.14, 0.12), 0.004)
        p.box(PLASTIC, CREAM, (D + 0.022, y - 0.06, 2.2), (0.004, 0.02 + 0.025 * k, 0.07), 0.0)
        p.box(GLOW, shade((GREEN, AMBER, GREEN)[k], 0.6), (D + 0.02, y + 0.09, 2.2), (0.008, 0.03, 0.03), 0.004)
        p.cyl('chrome', STEEL, (-0.05, y - 0.38, 1.7), (-0.05, y + 0.38, 1.7), 0.012, segs=6)
        p.box(MATTE, INK, (-D + 0.032, y, 0.75), (0.006, 0.3, 0.16), 0.0)
        for i in range(4): p.box(POWDER, shade(BLUEGREY, 0.8), (-D + 0.038, y, 0.69 + i * 0.04), (0.008, 0.3, 0.018), 0.003)
        # under the bench: a drawer with a pull
        p.box(POWDER, shade(BLUEGREY, 0.85), (D - 0.012, y, 0.21), (0.02, 0.74, 0.2), 0.008)
        p.handle('chrome', STEEL, (D, y - 0.08, 0.21), (D, y + 0.08, 0.21), (0.025, 0, 0), 0.007, segs=6)
    p.decal('eva-label', (D + 0.02, -0.42, 2.2), (1, 0, 0), h=0.17)
    p.decal('eva-label', (D + 0.02, 0.44, 2.2), (1, 0, 0), h=0.17)
    for sy in (-1, 1): p.decal('decompression', (0.0, sy * HY, 1.45), (0, sy, 0), w=0.3)
    _suit(p, -0.84, ORANGE); _helmet(p, (0.0, -0.84, 1.795), (0.5, 0.3, 0.06))
    _suit(p, 0.84, SEA); _helmet(p, (0.0, 0.84, 1.795), (0.5, 0.3, 0.06))
    # the middle stall is out on a job: a bare hanger, its helmet left behind, a folded undersuit, two air bottles, a checklist
    _helmet(p, (-0.02, 0.06, 1.795), (0.03, 0.035, 0.05))
    p.tube('chrome', STEEL, round_path([(-0.05, -0.2, 1.52), (-0.05, 0.0, 1.62), (-0.05, 0.2, 1.52)], 0.03, 3), 0.008, segs=5)
    p.cyl('chrome', STEEL, (-0.05, 0.0, 1.62), (-0.05, 0.0, 1.7), 0.006, segs=5)
    p.box(MATTE, ORANGE, (0.02, -0.12, 0.41), (0.3, 0.34, 0.08), 0.03)
    p.box(MATTE, shade(ORANGE, 0.8), (0.02, -0.12, 0.47), (0.28, 0.32, 0.05), 0.022)
    for dy in (0.16, 0.3):
        p.lathe(PLASTIC, lambda f: CREAM if f.calc_center_median().z > 0.86 else YELLOW, (0.04, dy, 0.37), (0, 0, 1), [(0.055, 0), (0.06, 0.02), (0.06, 0.46), (0.045, 0.53), (0.02, 0.56), (0.02, 0.6)], segs=10)
        p.cyl('brass', STEEL, (0.04, dy, 0.97), (0.04, dy, 1.0), 0.024, segs=8)
    p.box(MATTE, BONE, (-D + 0.036, 0.25, 1.35), (0.008, 0.2, 0.28), 0.003)
    p.box('chrome', STEEL, (-D + 0.042, 0.25, 1.475), (0.008, 0.09, 0.025), 0.003)

# ---- the generator: a finned drum on a skid, a fan in a cowl at one end, a cabinet of dials at the other ----
def _gauge(p, at, r=0.06, needle=20.0, face='dial-pressure'):
    """A dial facing +x: a brass bezel, a printed face, a needle."""
    x, y, z = at
    p.cyl('brass', STEEL, (x, y, z), (x + 0.022, y, z), r, segs=14, bevel=0.006)
    p.cyl(GLOSS, WHITE, (x + 0.022, y, z), (x + 0.025, y, z), r * 0.82, segs=14)
    p.decal(face, (x + 0.025, y, z), (1, 0, 0), w=r * 1.66, lift=0.0004)
    p.box(PAINT, RED, (x + 0.027, y, z + r * 0.1), (0.003, r * 0.1, r * 0.75), 0.0, rot=(needle, 0, 0))
    p.cyl(MATTE, INK, (x + 0.025, y, z), (x + 0.03, y, z), r * 0.12, segs=6)

@piece('generator')
def _generator(p):
    # the skid: two rails, cross ties, hazard-painted ends with a lifting slot
    for x in (-0.48, 0.48):
        p.box('steel_dark', STEEL, (x, 0, 0.09), (0.1, 2.5, 0.18), 0.012)
        p.box('steel_dark', STEEL, (x, 0, 0.19), (0.16, 2.5, 0.025), 0.006)
    for y in (-1.0, -0.3, 0.4, 1.05): p.box('steel_dark', STEEL, (0, y, 0.1), (1.0, 0.1, 0.12), 0.01)
    for y in (-1.26, 1.26): p.box('hazard', YELLOW, (0, y, 0.11), (1.16, 0.05, 0.22), 0.01)
    CZ = 0.83; R = 0.48
    # the drum, along the skid: end bells, a belt of cooling fins, two saddles under it, lifting eyes on top
    p.lathe(PAINT, lambda f: SEA, (0, -0.86, CZ), (0, 1, 0),
            [(0.0, -0.06), (R * 0.6, -0.05), (R * 0.93, 0.0), (R, 0.06), (R, 1.3), (R * 0.93, 1.36), (R * 0.62, 1.41), (0.0, 1.42)], segs=28)
    for i in range(9): p.ring(PAINT, shade(SEA, 0.8), (0, -0.62 + i * 0.105, CZ), (0, 1, 0), R + 0.012, 0.022, segs=28, rsegs=4, squash=0.55)
    p.cyl(PAINT, CREAM, (0, 0.36, CZ), (0, 0.44, CZ), R + 0.008, segs=28, caps=False) if False else None
    p.ring(PAINT, CREAM, (0, 0.4, CZ), (0, 1, 0), R + 0.004, 0.03, segs=28, rsegs=4, squash=1.6)
    for y in (-0.6, 0.3):
        p.prism(CASTP, STEEL, [(-0.5, 0.2), (0.5, 0.2), (0.4, 0.52), (0.26, 0.42), (0.0, 0.36), (-0.26, 0.42), (-0.4, 0.52)], y - 0.04, y + 0.04, 0.008)
    for y in (-0.7, 0.42):
        p.ring('steel', STEEL, (0, y, CZ + R + 0.045), (0, 1, 0), 0.045, 0.014, segs=10, rsegs=5)
    p.push((R * 0.72, -0.15, CZ + R * 0.7), rot=(0, -44, 0))                                          # the maker's plate
    p.box('brass', STEEL, (0, 0, 0), (0.008, 0.23, 0.14), 0.003)
    p.decal('maker-plate', (0.004, 0, 0), (1, 0, 0), w=0.22, lift=0.001)
    p.pop()
    # the fan end: an orange cowl, a guard of rings and spokes, the blades behind it
    FY = -1.24
    p.lathe(PAINT, ORANGE, (0, FY, CZ), (0, 1, 0), [(R + 0.07, 0.0), (R + 0.09, 0.04), (R + 0.09, 0.34), (R + 0.02, 0.4)], segs=28)
    p.cyl(MATTE, INK, (0, FY + 0.06, CZ), (0, FY + 0.07, CZ), R + 0.05, segs=28)
    for i in range(6):
        a = i * 60 + 12
        p.push((0, FY + 0.045, CZ), rot=(0, a, 0))
        p.box(PAINT, BONE, (0.27, 0, 0), (0.36, 0.012, 0.17), 0.004, rot=(22, 0, 0))
        p.pop()
    p.cyl(PAINT, GRAPHITE, (0, FY - 0.01, CZ), (0, FY + 0.06, CZ), 0.1, segs=14, bevel=0.02)
    for r in (0.2, 0.36, 0.52): p.ring('chrome', STEEL, (0, FY - 0.005, CZ), (0, 1, 0), r, 0.007, segs=28, rsegs=4)
    for i in range(8):
        a = i * math.pi / 4
        p.cyl('chrome', STEEL, (0.1 * math.cos(a), FY - 0.005, CZ + 0.1 * math.sin(a)), ((R + 0.07) * math.cos(a), FY - 0.005, CZ + (R + 0.07) * math.sin(a)), 0.006, segs=4)
    # the exhaust: a silencer along the top, a stack up from it with a flap cap
    p.cyl('steel_dark', STEEL, (-0.16, -0.5, CZ + R + 0.14), (-0.16, 0.2, CZ + R + 0.14), 0.12, segs=14, bevel=0.03)
    for y in (-0.36, 0.06): p.ring('steel', STEEL, (-0.16, y, CZ + R + 0.14), (0, 1, 0), 0.122, 0.012, segs=14, rsegs=4)
    p.tube('steel_dark', STEEL, round_path([(-0.16, 0.2, CZ + R + 0.14), (-0.16, 0.34, CZ + R + 0.14), (-0.16, 0.34, 2.12)], 0.1), 0.06, segs=10)
    p.cyl('steel', STEEL, (-0.16, 0.34, 2.1), (-0.16, 0.34, 2.14), 0.07, segs=10)
    p.box('steel_dark', STEEL, (-0.14, 0.34, 2.17), (0.17, 0.15, 0.012), 0.004, rot=(0, -24, 0))
    p.tube('steel_dark', STEEL, round_path([(-0.16, -0.5, CZ + R + 0.14), (-0.16, -0.62, CZ + R + 0.14), (-0.16, -0.62, CZ + R - 0.05)], 0.06), 0.05, segs=8)
    # the cabinet: cream, on the skid's end, its face to the front: three dials, a row of lamps, an amber read-out, the breaker
    cy = 0.92
    p.box(PAINT, CREAM, (0.06, cy, 0.95), (1.1, 0.56, 1.5), 0.03, segs=2)
    p.box(PAINT, shade(CREAM, 0.86), (0.615, cy, 0.98), (0.016, 0.48, 1.34), 0.008)                    # the door
    for z in (0.5, 1.45): p.cyl('steel', STEEL, (0.615, cy + 0.25, z - 0.05), (0.615, cy + 0.25, z + 0.05), 0.014, segs=6)
    for k in range(3): _gauge(p, (0.622, cy - 0.15 + k * 0.15, 1.42), 0.058, (-35, 10, 50)[k], ('dial-pressure', 'dial-volts', 'dial-pressure')[k])
    for k, c in enumerate((GREEN, GREEN, AMBER, REDLAMP)):
        p.cyl('steel', STEEL, (0.622, cy - 0.165 + k * 0.11, 1.26), (0.632, cy - 0.165 + k * 0.11, 1.26), 0.026, segs=10)
        p.lathe(GLOW, shade(c, 0.6 if c != REDLAMP else 0.25), (0.632, cy - 0.165 + k * 0.11, 1.26), (1, 0, 0), [(0.02, 0), (0.02, 0.012), (0.012, 0.024), (0.0, 0.027)], segs=10)
    p.box(MATTE, INK, (0.624, cy - 0.08, 1.08), (0.014, 0.26, 0.13), 0.006)
    p.card(SCREEN, AMBER, [(0.633, cy - 0.19, 1.03), (0.633, cy + 0.03, 1.03), (0.633, cy + 0.03, 1.13), (0.633, cy - 0.19, 1.13)])
    p.box('steel', STEEL, (0.626, cy + 0.15, 1.02), (0.014, 0.1, 0.24), 0.006)                         # the breaker: a red lever in a guard
    p.box(PLASTIC, RED, (0.66, cy + 0.15, 1.07), (0.07, 0.035, 0.035), 0.01, rot=(0, -30, 0))
    p.decal('high-voltage', (0.623, cy - 0.07, 0.74), (1, 0, 0), h=0.24)                              # the warning on the door
    p.handle('chrome', STEEL, (0.624, cy - 0.21, 0.55), (0.624, cy - 0.21, 0.8), (0.035, 0, 0), 0.008, segs=6)
    p.slats(PAINT, shade(CREAM, 0.8), (0.628, cy + 0.06, 0.42), (0.012, 0.3, 0.2), 5, tilt=-30)
    p.box(MATTE, INK, (0.62, cy + 0.06, 0.42), (0.008, 0.3, 0.2), 0.0)
    p.box(PAINT, ORANGE, (0.06, cy, 1.64), (1.105, 0.565, 0.05), 0.0)                                 # a band round its head
    # a beacon on the cabinet, heavy cables from its foot to the deck, a conduit to the drum
    p.cyl('steel', STEEL, (-0.25, cy, 1.7), (-0.25, cy, 1.73), 0.06, segs=12)
    p.lathe(GLOW, shade(AMBER, 0.5), (-0.25, cy, 1.73), (0, 0, 1), [(0.05, 0), (0.05, 0.06), (0.035, 0.1), (0.0, 0.11)], segs=12)
    for k, dy in enumerate((-0.12, 0.0, 0.12)):
        p.tube('cable', RUBBER, round_path([(0.5, cy + dy, 0.24), (0.68, cy + dy, 0.2), (0.68, cy + dy, 0.035), (0.68 + 0.02 * k, 1.32, 0.035)], 0.07), 0.028, segs=6)
    p.tube('steel', STEEL, round_path([(0.3, cy - 0.28, 1.0), (0.3, 0.5, 1.0), (0.3, 0.5, CZ + 0.2)], 0.06), 0.02, segs=6)
    # the fuel tank along the back, mustard, with a filler cap and a sight glass; a battery box on the front rail
    p.box(PLASTIC, MUSTARD, (-0.56, -0.3, 0.52), (0.2, 1.3, 0.5), 0.04, segs=2)
    p.cyl('steel', STEEL, (-0.56, -0.7, 0.77), (-0.56, -0.7, 0.81), 0.05, segs=10, bevel=0.008)
    for y in (-0.75, 0.15): p.box('steel_dark', STEEL, (-0.56, y, 0.52), (0.215, 0.04, 0.52), 0.006)
    p.box(PLASTIC, GRAPHITE, (0.52, -0.2, 0.32), (0.2, 0.36, 0.22), 0.02)
    p.box(PLASTIC, RED, (0.52, -0.3, 0.44), (0.05, 0.05, 0.03), 0.006); p.box(PLASTIC, INK, (0.52, -0.1, 0.44), (0.05, 0.05, 0.03), 0.006)
    p.tube('cable_red', RED, round_path([(0.52, -0.3, 0.45), (0.52, -0.3, 0.55), (0.4, -0.3, 0.62)], 0.04, 3), 0.012, segs=5)
    p.tube('cable', RUBBER, round_path([(0.52, -0.1, 0.45), (0.52, -0.1, 0.52), (0.42, -0.1, 0.6)], 0.04, 3), 0.012, segs=5)

# ---- the loader: a stubby robot fork truck with one bright eye ----
def _wheel(p, at, r, w, side):
    x, y, z = at
    p.cyl(MATTE, RUBBER, (x, y - w / 2, z), (x, y + w / 2, z), r, segs=20, bevel=0.035)
    for i in range(10):                                                                            # tread blocks
        a = i * math.pi / 5
        p.push((x, y, z), rot=(0, math.degrees(a), 0))
        p.box(MATTE, INK, (r + 0.004, 0, 0), (0.02, w * 0.9, 0.06), 0.004)
        p.pop()
    yo = y + side * w / 2
    p.cyl(PAINT, CREAM, (x, yo - side * 0.02, z), (x, yo + side * 0.012, z), r * 0.6, segs=16, bevel=0.012)
    p.cyl('steel', STEEL, (x, yo, z), (x, yo + side * 0.03, z), r * 0.22, segs=10, bevel=0.008)
    for i in range(5):
        a = i * 2 * math.pi / 5
        p.cyl('steel', STEEL, (x + r * 0.4 * math.cos(a), yo, z + r * 0.4 * math.sin(a)), (x + r * 0.4 * math.cos(a), yo + side * 0.02, z + r * 0.4 * math.sin(a)), 0.016, segs=6)

@piece('cargo-loader')
def _loader(p):
    p.push((-0.11, 0, 0))
    # the body: an orange hull over its wheels, a dark counterweight behind, a cream cover on top
    p.box(PAINT, ORANGE, (-0.3, 0, 0.66), (1.34, 0.94, 0.66), 0.07, segs=2)
    p.box(PAINT, GRAPHITE, (-0.3, 0, 0.3), (1.2, 0.7, 0.2), 0.02)
    p.box(PAINT, GRAPHITE, (-0.93, 0, 0.56), (0.2, 0.98, 0.62), 0.06, segs=2)
    p.box('hazard', YELLOW, (-1.035, 0, 0.36), (0.02, 0.9, 0.14), 0.004)
    for s in (-1, 1):
        p.box(GLOW, shade(REDLAMP, 0.4), (-1.035, s * 0.36, 0.7), (0.012, 0.12, 0.05), 0.004)
        p.box(PAINT, CREAM, (-0.3, s * 0.472, 0.82), (1.1, 0.008, 0.09), 0.0)                        # a stripe down each flank
        p.box(PAINT, INK, (-0.62, s * 0.474, 0.82), (0.2, 0.008, 0.06), 0.0)                         # and a number block in it
        p.box(MATTE, INK, (-0.6, s * 0.472, 0.56), (0.34, 0.008, 0.2), 0.0)                          # a louvred vent
        for i in range(5): p.box(PAINT, shade(ORANGE, 0.8), (-0.6, s * 0.476, 0.49 + i * 0.04), (0.34, 0.012, 0.02), 0.004, rot=(s * 28, 0, 0))
        p.handle('chrome', STEEL, (-0.05, s * 0.472, 0.62), (0.2, s * 0.472, 0.62), (0, s * 0.04, 0), 0.01, segs=6)
        p.box('steel_dark', STEEL, (0.05, s * 0.5, 0.3), (0.3, 0.08, 0.03), 0.006)                   # a step
        p.decal('loader-plate', (-0.315, s * 0.47, 0.6), (0, s, 0), w=0.22)
    p.box(PAINT, CREAM, (-0.42, 0, 1.03), (0.9, 0.8, 0.1), 0.03, segs=2)
    for i in range(6): p.box(PAINT, shade(CREAM, 0.7), (-0.66 + i * 0.07, 0, 1.085), (0.035, 0.5, 0.012), 0.003)
    p.handle('chrome', STEEL, (-0.12, -0.2, 1.08), (-0.12, 0.2, 1.08), (0, 0, 0.04), 0.01, segs=6)
    p.cyl('steel', STEEL, (-1.03, 0, 0.5), (-1.07, 0, 0.5), 0.03, segs=8)                                # the tow pin
    p.box('steel', STEEL, (-1.06, 0, 0.5), (0.03, 0.1, 0.12), 0.01)
    # its wheels: big in front under the load, smaller behind
    for s in (-1, 1):
        _wheel(p, (0.16, s * 0.5, 0.31), 0.31, 0.2, s)
        _wheel(p, (-0.72, s * 0.5, 0.25), 0.25, 0.18, s)
        p.prism(PAINT, ORANGE, [(-0.2, 0.62), (-0.1, 0.7), (0.4, 0.7), (0.52, 0.56), (0.48, 0.52), (0.38, 0.64), (-0.08, 0.64), (-0.17, 0.58)], s * 0.5 - 0.115, s * 0.5 + 0.115, 0.01)
    # the mast: two channels tied top and bottom, a carriage with a load guard, two tapered forks
    MX = 0.58
    for s in (-1, 1):
        p.box('steel_dark', STEEL, (MX, s * 0.3, 0.84), (0.09, 0.07, 1.5), 0.01)
        p.box('steel', STEEL, (MX + 0.03, s * 0.3, 0.84), (0.03, 0.045, 1.44), 0.004)
        p.prism('steel', STEEL, [(MX + 0.08, 0.05), (MX + 0.8, 0.05), (MX + 0.8, 0.066), (MX + 0.14, 0.105), (MX + 0.14, 0.56), (MX + 0.08, 0.56)], s * 0.24 - 0.055, s * 0.24 + 0.055, 0.006)
        p.cyl('chrome', STEEL, (0.34, s * 0.2, 0.62), (MX - 0.03, s * 0.2, 0.95), 0.018, segs=8)       # the tilt rams
        p.cyl('steel_dark', STEEL, (0.3, s * 0.2, 0.585), (0.44, s * 0.2, 0.74), 0.03, segs=8)
        p.tube('chain', STEEL, [(MX - 0.02, s * 0.1, 0.3), (MX - 0.02, s * 0.1, 1.52)], 0.012, segs=5)
        p.tube('cable', RUBBER, round_path([(0.36, s * 0.38, 0.9), (0.5, s * 0.38, 1.18), (MX - 0.03, s * 0.36, 0.9), (MX - 0.03, s * 0.36, 0.5)], 0.1, 4), 0.014, segs=5)
    for z in (0.14, 0.9, 1.58): p.box('steel_dark', STEEL, (MX, 0, z), (0.07, 0.68, 0.07), 0.01)
    p.box('steel_dark', STEEL, (MX + 0.07, 0, 0.42), (0.03, 0.72, 0.36), 0.008)                         # the carriage
    p.decal('keep-clear', (MX + 0.085, 0, 0.42), (1, 0, 0), w=0.3)
    for y in (-0.33, -0.165, 0.0, 0.165, 0.33): p.box('steel', STEEL, (MX + 0.075, y, 0.84), (0.02, 0.025, 0.56), 0.004)
    p.box('steel', STEEL, (MX + 0.075, 0, 1.12), (0.025, 0.7, 0.03), 0.004)
    p.cyl('steel_dark', STEEL, (MX - 0.02, 0, 0.16), (MX - 0.02, 0, 0.95), 0.045, segs=10)              # the lift ram
    p.cyl('chrome', STEEL, (MX - 0.02, 0, 0.95), (MX - 0.02, 0, 1.56), 0.026, segs=8)
    for s in (-1, 1):                                                                                # two work lamps on the mast's head
        p.box(PLASTIC, GRAPHITE, (MX + 0.02, s * 0.3, 1.66), (0.09, 0.11, 0.09), 0.02)
        p.cyl(GLOW, WARM, (MX + 0.065, s * 0.3, 1.66), (MX + 0.072, s * 0.3, 1.66), 0.036, segs=10)
    # its head: a pod on a short neck behind the mast, one round eye, a beacon on top, two feelers
    p.cyl('steel_dark', STEEL, (0.12, 0, 0.98), (0.12, 0, 1.17), 0.06, segs=10)
    p.ring(MATTE, RUBBER, (0.12, 0, 1.08), (0, 0, 1), 0.062, 0.016, segs=10, rsegs=4)
    p.box(PLASTIC, CREAM, (0.14, 0, 1.31), (0.34, 0.46, 0.28), 0.07, segs=2)
    p.box(PLASTIC, ORANGE, (0.14, 0, 1.205), (0.345, 0.465, 0.03), 0.0)
    p.cyl(PLASTIC, GRAPHITE, (0.3, 0, 1.31), (0.33, 0, 1.31), 0.115, segs=18, bevel=0.012)
    p.cyl(GLOSS, INK, (0.33, 0, 1.31), (0.338, 0, 1.31), 0.095, segs=18)
    p.ring(GLOW, CYAN, (0.34, 0, 1.31), (1, 0, 0), 0.058, 0.012, segs=16, rsegs=4, squash=0.4)
    p.cyl(GLOW, shade(CYAN, 1.4), (0.338, 0, 1.31), (0.343, 0, 1.31), 0.022, segs=10)
    for s in (-1, 1):
        p.cyl('steel_dark', STEEL, (0.1, s * 0.23, 1.33), (0.1, s * 0.26, 1.33), 0.05, segs=10, bevel=0.008)
        p.cyl('chrome', STEEL, (0.06, s * 0.2, 1.44), (0.0, s * 0.26, 1.72), 0.005, segs=4)
        p.ball(PLASTIC, ORANGE, (0.0, s * 0.26, 1.72), 0.014, segs=6, rings=4)
    p.cyl('steel', STEEL, (0.14, 0, 1.45), (0.14, 0, 1.475), 0.07, segs=12)
    p.lathe(GLOW, shade(AMBER, 0.45), (0.14, 0, 1.475), (0, 0, 1), [(0.055, 0), (0.055, 0.07), (0.04, 0.11), (0.0, 0.125)], segs=12)
    for i in range(4):
        a = i * math.pi / 2 + 0.78
        p.tube('steel', STEEL, round_path([(0.14 + 0.066 * math.cos(a), 0.066 * math.sin(a), 1.475), (0.14 + 0.066 * math.cos(a), 0.066 * math.sin(a), 1.6), (0.14, 0, 1.63)], 0.03, 3), 0.005, segs=4)
    p.pop()

# ---- the referee's drone: a striped pod between two ducted fans, one cyan eye ----
@piece('ref-drone', hung=True)
def _drone(p):
    # the pod, turned about its line of sight: striped like a referee's shirt round its middle, pale at the ends
    def shirt(f):
        c = f.calc_center_median()
        if abs(c.x) > 0.085: return CREAM
        return INK if int((math.atan2(c.z, c.y) + math.pi) / (2 * math.pi) * 8 + 0.001) % 2 else WHITE
    p.lathe(PAINT, shirt, (0, 0, 0), (1, 0, 0), [(0.0, -0.17), (0.07, -0.16), (0.115, -0.12), (0.135, -0.085), (0.14, 0.0), (0.135, 0.085), (0.12, 0.12), (0.1, 0.145)], segs=16)
    p.cyl(PAINT, GRAPHITE, (0.14, 0, 0), (0.185, 0, 0), 0.1, segs=16, bevel=0.012)
    p.cyl(GLOSS, INK, (0.185, 0, 0), (0.192, 0, 0), 0.078, segs=16)
    p.ring(GLOW, CYAN, (0.193, 0, 0), (1, 0, 0), 0.05, 0.01, segs=14, rsegs=4, squash=0.4)
    p.cyl(GLOW, shade(CYAN, 1.4), (0.192, 0, 0), (0.196, 0, 0), 0.02, segs=8)
    p.ring(PAINT, ORANGE, (-0.085, 0, 0), (1, 0, 0), 0.136, 0.008, segs=16, rsegs=4, squash=2.0)
    p.ring(PAINT, ORANGE, (0.085, 0, 0), (1, 0, 0), 0.136, 0.008, segs=16, rsegs=4, squash=2.0)
    # the fans: an orange duct each side on a stub arm, a hub on cross struts, three blades
    for s in (-1, 1):
        y = s * 0.37
        p.box('steel_dark', STEEL, (0, s * 0.2, 0.0), (0.07, 0.16, 0.04), 0.012)
        p.ring(PAINT, ORANGE, (0, y, 0), (0, 0, 1), 0.148, 0.018, segs=20, rsegs=6, squash=2.6)
        p.box('steel_dark', STEEL, (0, y, -0.02), (0.29, 0.016, 0.012), 0.0)
        p.box('steel_dark', STEEL, (0, y, -0.02), (0.016, 0.29, 0.012), 0.0)
        p.cyl(PAINT, GRAPHITE, (0, y, -0.05), (0, y, 0.03), 0.035, segs=10, bevel=0.01)
        for k in range(3):
            p.push((0, y, 0.012), rot=(0, 0, k * 120 + 20 * s))
            p.box(MATTE, INK, (0.08, 0, 0), (0.1, 0.035, 0.006), 0.002, rot=(18, 0, 0))
            p.pop()
        p.box(GLOW, shade(REDLAMP, 0.5) if s < 0 else shade(GREEN, 0.5), (0, s * 0.53, 0.0), (0.03, 0.012, 0.016), 0.004)       # port and starboard
    # on top a whip aerial and a strobe; below a speaker for the whistle, two skids, and the cards in a clip
    p.cyl('steel_dark', STEEL, (-0.06, 0, 0.13), (-0.06, 0, 0.15), 0.02, segs=8)
    p.cyl('chrome', STEEL, (-0.06, 0, 0.15), (-0.09, 0, 0.36), 0.003, segs=4)
    p.lathe(GLOW, shade(AMBER, 0.5), (0.04, 0, 0.135), (0, 0, 1), [(0.02, 0), (0.02, 0.014), (0.012, 0.026), (0.0, 0.03)], segs=8)
    p.cyl(PAINT, GRAPHITE, (0.02, 0, -0.13), (0.02, 0, -0.17), 0.05, r2=0.062, segs=12)
    p.cyl(MATTE, INK, (0.02, 0, -0.17), (0.02, 0, -0.172), 0.055, segs=12)
    for s in (-1, 1):
        p.tube('chrome', STEEL, round_path([(-0.1, s * 0.07, -0.11), (-0.12, s * 0.1, -0.23), (0.1, s * 0.1, -0.23), (0.09, s * 0.07, -0.12)], 0.03, 3), 0.006, segs=5)
    p.box(PAINT, YELLOW, (-0.03, -0.142, 0.0), (0.06, 0.006, 0.085), 0.002, rot=(0, 0, 6))
    p.box(PAINT, RED, (-0.03, 0.142, 0.0), (0.06, 0.006, 0.085), 0.002, rot=(0, 0, -6))

# ---- outside: the station. Seen from about 130 m through the bay's window, a little from below and nearly against the
# star, so it is drawn for its silhouette (a long bare truss; pressurised cans of several sizes round a node; a drum that
# turns; great solar wings; radiators; a dish; a robot arm holding a pallet) and for what still reads at that distance:
# rows of lit ports, its own floodlights on its hull, stencilled numbers, gold foil, white blanket in panels.
# It is built in one frame (x along the truss, y the way the wings reach, z toward the window) and hung in parts, each
# a node of its own, so that what turns can turn: STATION_PARTS, placed together by hang_part.
# Its surfaces are told apart by their colour (levels/station-outside.ts): near-white is thermal blanket, mid grey is
# bare aluminium, dark blue is solar cells, gold is foil, near-black is radiator; MARK is a stencilled marking whose uv
# picks it out of public/assets/props/outside-marks.webp (tools/outside.mjs). Lamps: the colour says which (ports,
# floodlights, navigation lights, strobes), and the game makes each behave as it should.
HULL, OGLOW, ROCK, GEM = 'outside_hull', 'outside_glow', 'outside_rock', 'outside_gem'
HWHITE = (0.74, 0.73, 0.69); GOLD = (0.85, 0.52, 0.1); CELL = (0.012, 0.035, 0.13); HDARK = (0.05, 0.055, 0.065)
BLANKET = (0.76, 0.75, 0.71); ALU = (0.36, 0.37, 0.39); RADIATOR = (0.06, 0.065, 0.075); MARK = (1.0, 0.0, 1.0)
CELLBACK = (0.3, 0.3, 0.31); RAIL = (0.62, 0.42, 0.06); TEALPAINT = (0.04, 0.2, 0.22)
PORT_COOL = (0.5, 0.75, 1.0); FLOOD = (1.0, 0.93, 0.8); STROBE = (1.0, 1.0, 1.0); DOCKLAMP = (1.0, 0.5, 0.0)
SPAN = 25.2          # the truss's half length
WING_X = 26.6        # where the wings turn, at each end of it

_OMARKS = {}
def _omarks():
    if not _OMARKS:
        import json
        f = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'outside-marks.json')
        if os.path.exists(f):
            with open(f) as fh: _OMARKS.update(json.load(fh))
    return _OMARKS

def _mark(p, name, at, n, w=None, h=None, up=(0, 1, 0), lift=0.04):
    """A stencilled marking on the hull: the picture `name` (tools/outside.mjs), its middle `at` on the face looking along `n`."""
    r_ = _omarks().get(name)
    if not r_: return
    asp = r_['w'] / r_['h']
    if w is None: w = h * asp
    if h is None: h = w / asp
    n = Vector(n).normalized(); rt = Vector(up).cross(n).normalized(); u = n.cross(rt)
    c = Vector(at) + n * lift
    bm = bmesh.new(); uvl = bm.loops.layers.uv.verify()
    f = bm.faces.new([bm.verts.new(q) for q in (c - rt * w / 2 - u * h / 2, c + rt * w / 2 - u * h / 2, c + rt * w / 2 + u * h / 2, c - rt * w / 2 + u * h / 2)])
    for l, uv in zip(f.loops, ((r_['u0'], 1 - r_['v1']), (r_['u1'], 1 - r_['v1']), (r_['u1'], 1 - r_['v0']), (r_['u0'], 1 - r_['v0']))): l[uvl].uv = uv
    bm.normal_update(); p.take(HULL, bm, MARK, uv01=True)

def _truss(p, x0, x1, w=1.0, bay=2.1, c=ALU):
    """A square truss along x: four longerons, a frame at every bay, a diagonal across each of its four faces."""
    L = x1 - x0; n = max(1, round(L / bay)); d = L / n; m = (x0 + x1) / 2
    for sy in (-1, 1):
        for sz in (-1, 1): p.box(HULL, c, (m, sy * w, sz * w), (L, 0.2, 0.2), 0.0)
    a = math.degrees(math.atan2(2 * w, d)); ln = math.hypot(d, 2 * w)
    for i in range(n + 1):
        x = x0 + i * d
        for s in (-1, 1):
            p.box(HULL, c, (x, s * w, 0), (0.13, 0.13, 2 * w), 0.0); p.box(HULL, c, (x, 0, s * w), (0.13, 2 * w, 0.13), 0.0)
        if i < n:
            k = 1 if i % 2 else -1
            for s in (-1, 1):
                p.box(HULL, shade(c, 0.85), (x + d / 2, s * w, 0), (ln, 0.08, 0.08), 0.0, rot=(0, a * k, 0))
                p.box(HULL, shade(c, 0.85), (x + d / 2, 0, s * w), (ln, 0.08, 0.08), 0.0, rot=(0, 0, a * k))

def _straight(r, h0, h1, ln, cuts=(), step=1.5):
    """The straight run of a turned can's outline, from h0 to h1 at radius r, cut wherever a band begins or ends (`cuts`:
    fractions of the whole length `ln`) and every `step` metres, so each face has one colour and the light runs smoothly."""
    hs = {h0, h1} | {c * ln for c in cuts if h0 < c * ln < h1}
    n = max(1, int((h1 - h0) / step)); hs |= {h0 + (h1 - h0) * k / n for k in range(1, n)}
    out = []
    for h in sorted(hs):
        if not out or h - out[-1][1] > 0.05: out.append((r, h))
    return out

def _can(p, at, axis, r, ln, paint=BLANKET, bands=(), stripe=None, segs=28):
    """A pressurised module: a can along `axis` from `at`, its ends eased down into berthing collars. `bands`: [(from, to, colour)]
    along it (as fractions of its length); `stripe`: (toward, half-width in radians, colour), a stripe down its length on that side."""
    A = Vector(at); ax = Vector(axis).normalized()
    prof = [(r * 0.62, 0.0), (r * 0.86, r * 0.1), (r * 0.97, r * 0.3)] + _straight(r, r * 0.5, ln - r * 0.5, ln, [e for b in bands for e in b[:2]]) + [(r * 0.97, ln - r * 0.3), (r * 0.86, ln - r * 0.1), (r * 0.62, ln)]
    def col(f):
        q = f.calc_center_median() - A; h = q.dot(ax) / ln
        for a, b, c in bands:
            if a <= h <= b: return c
        if stripe and 0.08 < h < 0.92:
            rad = q - ax * q.dot(ax)
            if rad.length > 1e-6 and rad.normalized().angle(Vector(stripe[0])) < stripe[1]: return stripe[2]
        return paint
    p.lathe(HULL, col, A, ax, prof, segs=segs)
    for e in (0.0, ln): p.cyl(HULL, ALU, A + ax * (e - 0.22), A + ax * (e + 0.22), r * 0.64, segs=16, bevel=0.04)

def _ports(p, at, axis, r, hs, dirs, size=0.42, colour=WARM):
    """Rows of lit ports round a can: one at each height `hs` along it, toward each of `dirs`, in a dark frame."""
    A = Vector(at); ax = Vector(axis).normalized()
    for i, h in enumerate(hs):
        for j, d in enumerate(dirs):
            d = Vector(d); d = (d - ax * d.dot(ax)).normalized()
            p.push((A + ax * h + d * (r + 0.005))[:], rot=d.to_track_quat('Z', 'Y'))
            p.box(HULL, HDARK, (0, 0, 0), (size + 0.18, size + 0.18, 0.08), 0.0)
            p.box(OGLOW, colour(i, j) if callable(colour) else colour, (0, 0, 0.04), (size, size, 0.04), 0.0)
            p.pop()

def _rail(p, a, b, out, c=RAIL):
    """A handrail from a to b, standing `out` off the hull."""
    a = Vector(a); b = Vector(b); o = Vector(out)
    p.tube(HULL, c, [a, a + o, b + o, b], 0.04, segs=4, caps=False)

def _flood(p, base, at, aim):
    """A floodlight on a boom from `base`, its lens at `at` looking toward `aim` (the game lights the hull from it)."""
    base, at, aim = Vector(base), Vector(at), Vector(aim)
    d = (aim - at).normalized()
    p.cyl(HULL, ALU, base, at - d * 0.3, 0.08, segs=6)
    p.push(at[:], rot=d.to_track_quat('Z', 'Y'))
    p.box(HULL, HDARK, (0, 0, -0.26), (0.8, 0.56, 0.5), 0.04)
    p.card(OGLOW, FLOOD, [(-0.34, -0.22, 0.0), (0.34, -0.22, 0.0), (0.34, 0.22, 0.0), (-0.34, 0.22, 0.0)])
    p.pop()

@piece('station-arm', hung=True)
def _station(p):
    # the spine: a bare truss end to end, three conduits in clamps along its face toward the window, the rails for the arm's cart
    _truss(p, -SPAN, SPAN)
    for dy, r, c in ((0.55, 0.1, (0.42, 0.16, 0.04)), (0.18, 0.07, ALU), (-0.28, 0.12, BLANKET)):
        p.tube(HULL, c, [(-SPAN + 0.6, dy, 1.24), (SPAN - 0.6, dy, 1.24)], r, segs=6)
    for x in range(-24, 25, 3): p.box(HULL, HDARK, (x + 0.5, 0.14, 1.2), (0.14, 1.0, 0.2), 0.0)
    for dy in (-0.8, 0.8): p.box(HULL, ALU, (0, dy, 1.1), (2 * SPAN - 1, 0.1, 0.12), 0.0)
    # the joints the wings turn on (their turning halves are the wings' own), and where the drum bears on the truss
    for sx in (-1, 1):
        p.cyl(HULL, GOLD, (sx * (SPAN - 0.2), 0, 0), (sx * (WING_X - 0.9), 0, 0), 1.05, segs=16, bevel=0.06)
        p.ring(HULL, HDARK, (sx * (WING_X - 1.4), 0, 0), (1, 0, 0), 1.07, 0.08, segs=16, rsegs=4)
    for x in (-16.35, -5.65): p.cyl(HULL, ALU, (x - 0.3, 0, 0), (x + 0.3, 0, 0), 1.65, segs=20, bevel=0.06)
    # the habitat: a long can on struts in front of the truss, ports along it, the bay's number and a handrail
    A0 = (-3.6, 0.0, 3.6)
    _can(p, A0, (1, 0, 0), 2.1, 11.0, bands=[(0.45, 0.52, ORANGE)], stripe=((0, -1, 0), 0.3, TEALPAINT), segs=32)
    for x in (-1.6, 2.2, 5.8): p.box(HULL, HDARK, (x, 0, 1.3), (0.5, 0.7, 0.6), 0.03)
    hs = [0.9, 4.3, 6.35, 7.5, 8.65, 9.8]
    _ports(p, A0, (1, 0, 0), 2.1, hs, [(0, 0.15, 1), (0, 0.75, 0.66)], colour=lambda i, j: PORT_COOL if (i * 3 + j) % 7 == 2 else WARM)
    _mark(p, 'b7', (-1.4, 0.0, 5.7), (0, 0, 1), h=0.95, lift=0.16)
    _mark(p, 'nostep', (5.0, -1.45, 5.15), (0, -0.7, 0.72), w=0.9, lift=0.08)
    _rail(p, (-2.8, 1.6, 5.1), (7.0, 1.6, 5.1), (0, 0.1, 0.16)); _rail(p, (-2.8, -1.75, 4.95), (2.0, -1.75, 4.95), (0, -0.1, 0.16))
    # the node: a ball with a docking adapter toward the window (its target, its name), a can up, a foil can down, a lab beyond
    N = Vector((9.8, 0.0, 3.6))
    p.ball(HULL, BLANKET, N[:], 2.5, segs=28, rings=16)
    p.lathe(HULL, BLANKET, (N + Vector((0, 0, 2.3)))[:], (0, 0, 1), [(1.6, 0.0), (1.5, 0.55), (1.2, 1.25), (1.2, 1.6)], segs=24)
    p.cyl(HULL, ALU, (N + Vector((0, 0, 3.85)))[:], (N + Vector((0, 0, 4.15)))[:], 1.3, segs=24, bevel=0.05)
    p.ring(HULL, GOLD, (N + Vector((0, 0, 4.0)))[:], (0, 0, 1), 1.32, 0.09, segs=24, rsegs=4)
    _mark(p, 'target', (N + Vector((0, 0, 4.15)))[:], (0, 0, 1), w=0.95, lift=0.03)
    for k in range(4):                                                                              # the docking lights (the game finds the dock by them)
        a = math.pi / 4 + k * math.pi / 2
        p.box(OGLOW, DOCKLAMP, (N + Vector((math.cos(a) * 1.5, math.sin(a) * 1.5, 4.0)))[:], (0.22, 0.22, 0.22), 0.0)
    _mark(p, 'dock2', (N + Vector((0, -1.75, 1.85)))[:], (0, -0.62, 0.78), w=1.5, lift=0.1)
    _can(p, (N + Vector((0, 2.2, 0)))[:], (0, 1, 0), 1.75, 7.0, bands=[(0.3, 0.36, TEALPAINT)], segs=28)
    _ports(p, (N + Vector((0, 2.2, 0)))[:], (0, 1, 0), 1.75, [1.3, 2.5, 4.3, 5.5], [(0, 0, 1), (0.8, 0, 0.6), (-0.8, 0, 0.6)])
    p.lathe(HULL, ALU, (N + Vector((0, 9.1, 0)))[:], (0, 1, 0), [(1.1, 0.0), (1.1, 0.35), (0.82, 0.62), (0.0, 0.75)], segs=16)   # the cupola
    for k in range(5):
        a = math.radians(-60 + k * 30); d = Vector((math.sin(a), 0.0, math.cos(a)))
        p.push((N + Vector((0, 9.6, 0)) + d * 0.86)[:], rot=(d + Vector((0, 0.5, 0))).normalized().to_track_quat('Z', 'Y'))
        p.box(OGLOW, PORT_COOL, (0, 0, 0), (0.42, 0.3, 0.04), 0.0); p.pop()
    p.cyl(HULL, ALU, (N + Vector((0.6, 9.8, 0)))[:], (N + Vector((0.6, 14.2, 0)))[:], 0.06, segs=5)                       # aerials
    for y, w in ((11.4, 2.2), (12.6, 1.6), (13.6, 1.0)): p.box(HULL, ALU, (N + Vector((0.6, y, 0)))[:], (w, 0.05, 0.05), 0.0)
    p.box(OGLOW, STROBE, (N + Vector((0.6, 14.35, 0)))[:], (0.3, 0.3, 0.3), 0.0)
    _can(p, (N + Vector((0, -2.2, 0)))[:], (0, -1, 0), 1.5, 5.0, paint=GOLD, bands=[(0.0, 0.14, BLANKET), (0.86, 1.0, BLANKET)], segs=24)
    _mark(p, 'grapple', (N + Vector((0, -4.6, 1.52)))[:], (0, 0, 1), w=0.85, lift=0.02)
    L0 = (12.1, 0.0, 3.6)
    _can(p, L0, (1, 0, 0), 1.9, 7.4, stripe=((0, 1, 0), 0.32, ORANGE), segs=28)
    _ports(p, L0, (1, 0, 0), 1.9, [0.9, 2.1, 6.5], [(0, 0.5, 0.86)])
    _mark(p, 'n12', (15.0, -0.15, 5.5), (0, 0, 1), h=1.0, lift=0.1)
    for x, c, sz in ((13.0, SEA, (1.2, 0.9, 0.8)), (14.4, GOLD, (1.2, 1.0, 0.9)), (16.6, ORANGE, (1.6, 0.8, 0.7)), (18.2, PALE, (0.9, 0.9, 0.8))):
        p.box(HULL, c, (x, -1.25, 5.2), sz, 0.05)                                                       # experiments on the lab's face
    # tanks in foil slung behind the truss, and a box of gear wrapped in foil
    for x in (-21.0, 2.5, 5.2): p.ball(HULL, GOLD, (x, 0, -2.25), 1.2, segs=16, rings=10)
    p.box(HULL, GOLD, (-1.5, 0, -2.1), (4.0, 2.2, 1.9), 0.2)
    # radiators: dark panels on beams, turned edge-on to the star, rimmed in bare metal
    for x in (-19.8, 20.6):
        for sy in (-1, 1):
            p.box(HULL, ALU, (x, sy * 7.4, 0), (0.18, 12.8, 0.18), 0.0)
            for k in range(3):
                p.push((x, sy * (2.9 + k * 3.95), 0), rot=(0, 52, 0))
                p.box(HULL, RADIATOR, (0, 0, 0), (2.9, 3.7, 0.05), 0.0)
                for e in (-1, 1): p.box(HULL, ALU, (e * 1.45, 0, 0), (0.07, 3.7, 0.09), 0.0)
                p.pop()
    # the robot arm: a cart on the truss's rails between the drum and the habitat, two booms, holding a pallet over the drum
    p.box(HULL, HDARK, (-4.9, 0, 1.45), (1.6, 2.0, 0.5), 0.05); p.box(HULL, BLANKET, (-4.9, 0, 1.75), (1.2, 1.5, 0.2), 0.04)
    S, E, W = Vector((-4.9, 0.0, 2.3)), Vector((-4.9, 5.0, 6.2)), Vector((-10.2, 6.8, 3.4))
    p.cyl(HULL, BLANKET, (-4.9, 0, 1.8), S[:], 0.36, segs=12); p.cyl(HULL, GOLD, (S + Vector((-0.45, 0, 0)))[:], (S + Vector((0.45, 0, 0)))[:], 0.4, segs=12)
    p.cyl(HULL, BLANKET, S[:], E[:], 0.22, segs=10)
    p.cyl(HULL, GOLD, (E + Vector((-0.45, 0, 0)))[:], (E + Vector((0.45, 0, 0)))[:], 0.36, segs=12)
    p.cyl(HULL, BLANKET, E[:], W[:], 0.2, segs=10)
    p.cyl(HULL, HDARK, W[:], (W + Vector((-0.9, 0.3, -0.3)))[:], 0.3, segs=10)
    p.box(HULL, ORANGE, (-11.9, 7.2, 3.0), (2.0, 1.2, 1.4), 0.08); p.box(HULL, HDARK, (-11.9, 7.85, 3.0), (2.1, 0.12, 1.5), 0.0)
    _mark(p, 'hazard_orange', (-11.9, 7.2, 3.72), (0, 0, 1), w=1.8, lift=0.02)
    # its own floodlights, each on a boom, lighting the drum, the habitat, the dock and the lab
    _flood(p, (-4.4, -0.9, 1.0), (-4.4, -2.6, 6.6), (-11.0, -0.4, 4.0))
    _flood(p, (1.0, 0.9, 1.0), (1.0, 4.6, 7.4), (0.8, 0.6, 4.6))
    _flood(p, (6.0, -0.9, 1.0), (6.0, -3.8, 7.3), (9.8, 0.2, 5.0))
    _flood(p, (16.0, 0.9, 1.0), (16.0, 3.9, 7.0), (14.2, -0.4, 4.4))
    # the dish's mast (the dish itself nods: a piece of its own), a mast of aerials at the far end
    p.cyl(HULL, ALU, (17.0, 1.0, -0.4), (17.0, 4.3, -0.4), 0.16, segs=8)
    p.cyl(HULL, ALU, (-22.6, 1.0, 0), (-22.6, 7.6, 0), 0.08, segs=6)
    for y, w in ((4.2, 2.6), (5.6, 1.9), (6.8, 1.2)): p.box(HULL, ALU, (-22.6, y, 0), (0.06, 0.06, w), 0.0)
    # navigation lights: red at the left end, green at the right, a strobe on the far mast
    p.box(OGLOW, REDLAMP, (-SPAN + 0.3, -1.25, 1.0), (0.36, 0.36, 0.36), 0.0)
    p.box(OGLOW, GREEN, (SPAN - 0.3, -1.25, 1.0), (0.36, 0.36, 0.36), 0.0)
    p.box(OGLOW, STROBE, (-22.6, 7.85, 0), (0.3, 0.3, 0.3), 0.0)

@piece('station-drum', hung=True)
def _sdrum(p):
    # the drum that turns about the truss: panels in two whites, a teal stripe down two sides and an orange band round it,
    # rings of ports, "07" on two sides, rails along it, a bearing collar at each end
    x0, L, R = -15.8, 9.6, 4.2
    A = Vector((x0, 0, 0)); ax = Vector((1, 0, 0))
    def col(f):
        q = f.calc_center_median() - A; h = q.dot(ax) / L
        s = int(((math.atan2(q.z, q.y) + math.pi) / (2 * math.pi)) * 12 + 0.5) % 12
        if 0.47 < h < 0.53: return ORANGE
        if s in (1, 7) and 0.12 < h < 0.88: return TEALPAINT
        return shade(BLANKET, 0.9 if s % 2 else 1.0)
    p.lathe(HULL, col, A, ax, [(1.6, 0.0), (2.7, 0.12), (3.75, 0.42)] + _straight(R, 0.95, L - 0.95, L, (0.12, 0.47, 0.53, 0.88), 1.2) + [(3.75, L - 0.42), (2.7, L - 0.12), (1.6, L)], segs=36)
    for h in (0.12, 0.88): p.ring(HULL, ALU, (A + ax * L * h)[:], ax, R + 0.03, 0.09, segs=36, rsegs=4)
    for e in (-0.35, L - 0.05): p.cyl(HULL, GOLD, (A + ax * e)[:], (A + ax * (e + 0.4))[:], 1.5, segs=18, bevel=0.05)
    ang = [k for k in range(12) if k not in (4, 10)]
    for h in (0.27, 0.73):
        for k in ang:
            a = 2 * math.pi * (k + 0.5) / 12 - math.pi; d = Vector((0, math.cos(a), math.sin(a)))
            p.push((A + ax * L * h + d * (R + 0.005))[:], rot=d.to_track_quat('Z', 'Y'))
            p.box(HULL, HDARK, (0, 0, 0), (0.6, 0.6, 0.08), 0.0)
            p.box(OGLOW, PORT_COOL if (k + int(h * 10)) % 5 == 0 else WARM, (0, 0, 0.04), (0.42, 0.42, 0.04), 0.0)
            p.pop()
    for k in (4, 10):
        a = 2 * math.pi * (k + 0.5) / 12 - math.pi; d = Vector((0, math.cos(a), math.sin(a)))
        _mark(p, 'n07', (A + ax * L * 0.5 + d * R)[:], d, w=1.6, up=d.cross(Vector((1, 0, 0))), lift=0.12)
    for k in (0, 3, 6, 9):
        a = 2 * math.pi * k / 12 - math.pi; d = Vector((0, math.cos(a), math.sin(a)))
        _rail(p, (A + ax * L * 0.14 + d * R)[:], (A + ax * L * 0.86 + d * R)[:], (d * 0.16)[:])

@piece('station-wings', hung=True)
def _swings(p):
    # a pair of solar wings on one mast, built about the joint they turn on (x): each two blankets of cells either side of
    # the mast, battened, edged, the box each unfolded from at its foot and its lid at its tip, a strobe beyond
    p.cyl(HULL, GOLD, (-0.9, 0, 0), (0.9, 0, 0), 0.8, segs=16, bevel=0.05)
    p.box(HULL, ALU, (0, 0, 0), (0.34, 34.6, 0.34), 0.0)
    y0, y1 = 2.7, 16.6
    for sy in (-1, 1):
        p.box(HULL, BLANKET, (0, sy * (y0 - 0.55), 0), (1.6, 1.1, 1.1), 0.06)
        p.box(HULL, BLANKET, (0, sy * (y1 + 0.3), 0), (9.8, 0.5, 0.36), 0.05)
        for sx in (-1, 1):
            cx = sx * 2.62
            p.box(HULL, lambda f: CELL if abs(f.normal.z) < 0.5 or f.normal.z > 0 else CELLBACK, (cx, sy * (y0 + y1) / 2, 0), (4.3, y1 - y0, 0.04), 0.0)
            for e in (-1, 1): p.box(HULL, ALU, (cx + e * 2.16, sy * (y0 + y1) / 2, 0), (0.07, y1 - y0, 0.08), 0.0)
            for k in range(1, 4): p.box(HULL, GOLD, (cx, sy * (y0 + (y1 - y0) * k / 4), 0), (4.36, 0.09, 0.07), 0.0)
        p.box(OGLOW, STROBE, (0, sy * (y1 + 0.75), 0), (0.3, 0.3, 0.3), 0.0)

@piece('station-dish', hung=True)
def _sdish(p):
    # the big dish on the truss's far side: a white bowl looking up and toward the window, its feed on three struts, on a yoke
    C = Vector((17.0, 5.7, 0.2)); a = Vector((0, 0.62, 0.78)).normalized()
    p.box(HULL, ALU, (17.0, 4.6, -0.4), (0.5, 0.4, 0.5), 0.03)
    for s in (-1, 1): p.box(HULL, ALU, (17.0 + s * 0.55, 5.1, -0.1), (0.12, 1.2, 0.3), 0.0)
    p.lathe(HULL, BLANKET, C[:], a[:], [(0.0, 0.0), (0.9, 0.06), (1.8, 0.27), (2.5, 0.6), (2.56, 0.58), (1.8, 0.2), (0.9, 0.0), (0.0, -0.05)], segs=32)
    F = C + a * 1.7
    rt = a.cross(Vector((1, 0, 0))).normalized(); up = a.cross(rt)
    for k in range(3):
        t = 2 * math.pi * k / 3; e = C + a * 0.58 + (rt * math.cos(t) + up * math.sin(t)) * 2.4
        p.cyl(HULL, ALU, e[:], F[:], 0.04, segs=4)
    p.cyl(HULL, HDARK, (F - a * 0.1)[:], (F + a * 0.35)[:], 0.18, r2=0.24, segs=10)

# the station's parts: (piece, node name, where its middle is in the station's frame: None for where it was built)
STATION_PARTS = [('station-arm', 'outside_station', None), ('station-drum', 'outside_station_drum', None),
                 ('station-wings', 'outside_station_wing_l', (-WING_X, 0.0, 0.0)), ('station-wings', 'outside_station_wing_r', (WING_X, 0.0, 0.0)),
                 ('station-dish', 'outside_station_dish', None)]

def hang_part(kind, name, at, rot=None, offset=None, scale=1.0):
    """One part of something hung in parts: the frame they were all built in has its origin at the game's point `at` and is
    turned by `rot`; the part's middle goes where it was in that frame (or at `offset` in it)."""
    q = rot or Quaternion((1, 0, 0, 0))
    w = B(*at) + q @ (Vector(offset if offset is not None else make(kind).mid) * scale)
    return hang(kind, name, (w.x, w.z, -w.y), rot=q, scale=scale)

# ---- outside: a cargo shuttle. A cab at its nose (-y), boxes clamped along its spine, three engines behind ----
@piece('cargo-shuttle', hung=True)
def _shuttle(p):
    # the cab: a rounded cream block with an orange band, a dark screen wrapped round its nose, lit ports down its sides
    p.box(HULL, HWHITE, (0, -4.9, 0.2), (3.4, 3.4, 2.7), 0.6, segs=2)
    p.box(HULL, ORANGE, (0, -4.9, -0.55), (3.44, 3.44, 0.4), 0.0)
    p.box(HULL, (0.015, 0.02, 0.035), (0, -6.3, 0.62), (2.5, 0.7, 0.85), 0.2, rot=(-14, 0, 0))
    for k in range(-2, 3): p.box(OGLOW, shade(WARM, 0.8), (k * 0.46, -6.62, 0.6), (0.34, 0.06, 0.5), 0.0, rot=(-14, 0, 0))
    for s in (-1, 1):
        for k in range(3): p.box(OGLOW, shade(WARM, 0.8), (s * 1.71, -5.6 + k * 0.75, 0.6), (0.05, 0.42, 0.42), 0.0)
        p.box(OGLOW, WHITE, (s * 1.2, -6.56, -0.75), (0.4, 0.1, 0.22), 0.0)                              # landing lamps
    p.box(HULL, HDARK, (0, -4.9, 1.65), (1.6, 1.8, 0.3), 0.08)
    p.lathe(HULL, HWHITE, (0.5, -4.6, 1.8), (0.0, -0.3, 1), [(0.0, 0.0), (0.4, 0.06), (0.75, 0.26), (0.78, 0.24), (0.4, 0.0)], segs=12)
    p.cyl(HULL, HDARK, (-0.6, -4.4, 1.8), (-0.6, -4.4, 3.0), 0.03, segs=4)
    # the spine, and eight boxes clamped to it in two rings of four
    p.box(HULL, HDARK, (0, 0.2, 0), (1.1, 7.2, 1.1), 0.08)
    for y in (-3.0, -0.2, 2.6): p.box(HULL, GOLD, (0, y + 0.6, 0), (1.5, 0.3, 1.5), 0.04)
    paints = [ORANGE, SEA, PALE, CREAM, MUSTARD, ORANGE, BLUEGREY, SEA]
    k = 0
    for y in (-1.7, 1.75):
        for (dx, dz) in ((1.85, 0), (-1.85, 0), (0, 1.85), (0, -1.85)):
            c = paints[k]; k += 1
            w = (2.5, 3.1, 2.3) if dz == 0 else (2.3, 3.1, 2.5)
            p.box(HULL, c, (dx, y, dz), w, 0.06)
            for e in (-1.35, -0.45, 0.45, 1.35): p.box(HULL, shade(c, 0.78), (dx, y + e, dz), (w[0] + 0.05, 0.12, w[2] + 0.05), 0.0)       # ribs
            p.box(HULL, WHITE, (dx + (1.26 if dx > 0 else -1.26 if dx < 0 else 0), y - 0.6, dz + (1.26 if dz > 0 else -1.26 if dz < 0 else 0)),
                  (0.03 if dx else 0.9, 0.5, 0.03 if dz else 0.9), 0.0)                                # a pale label on its outer face
    # the engine block: dark, hazard-edged, three bells with a cold light in each; winglets with thruster pods; a fin
    p.box(HULL, HDARK, (0, 4.7, 0), (4.2, 2.2, 3.2), 0.3, segs=2)
    p.box(HULL, YELLOW, (0, 3.66, 0), (4.24, 0.14, 3.24), 0.0)
    p.box(HULL, HWHITE, (0, 4.7, 1.2), (4.24, 1.2, 0.5), 0.0)
    for (dx, dz) in ((-1.15, -0.5), (1.15, -0.5), (0, 0.75)):
        p.lathe(HULL, (0.11, 0.1, 0.1), (dx, 5.7, dz), (0, 1, 0), [(0.42, 0.0), (0.55, 0.25), (0.85, 0.8), (0.9, 0.86), (0.8, 0.8), (0.45, 0.2)], segs=16)
        p.cyl(OGLOW, shade(CYAN, 1.2), (dx, 5.95, dz), (dx, 6.0, dz), 0.5, segs=14)
    for s in (-1, 1):
        p.prism(HULL, HWHITE, [(s * 2.1, 3.9), (s * 3.9, 5.0), (s * 3.9, 5.8), (s * 2.1, 5.7)], -0.12, 0.12, 0.04, plane='xy')
        p.box(HULL, ORANGE, (s * 3.75, 5.3, 0), (0.5, 1.5, 0.5), 0.12)
        p.box(OGLOW, REDLAMP if s < 0 else GREEN, (s * 4.02, 5.0, 0), (0.08, 0.3, 0.2), 0.0)
    p.prism(HULL, HWHITE, [(3.9, 1.6), (5.6, 3.7), (5.9, 3.7), (5.6, 1.6)], -0.1, 0.1, 0.04, plane='yz')
    p.box(HULL, ORANGE, (0, 5.4, 3.3), (0.24, 0.9, 0.5), 0.0)
    p.box(OGLOW, WHITE, (0, 5.75, 3.78), (0.16, 0.16, 0.16), 0.0)
    # its skids, folded under
    for s in (-1, 1):
        p.box(HULL, HDARK, (s * 1.3, 0.5, -2.2), (0.3, 6.4, 0.2), 0.06)
        for y in (-2.0, 3.0): p.cyl(HULL, HDARK, (s * 0.5, y, -0.5), (s * 1.3, y, -2.15), 0.09, segs=5)

# ---- outside: asteroids. Each about a metre across, to be scaled where it is hung ----
from mathutils import noise as _noise  # noqa: E402
def _rock(p, seed, squash=(1.0, 0.82, 0.7), lumps=0.3, craters=6, chisel=0, colour=(0.3, 0.26, 0.22)):
    random.seed(seed)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=4, radius=0.5)
    off = Vector((random.uniform(-50, 50), random.uniform(-50, 50), random.uniform(-50, 50)))
    pits = [(Vector((random.uniform(-1, 1), random.uniform(-1, 1), random.uniform(-1, 1))).normalized(), random.uniform(0.25, 0.55), random.uniform(0.05, 0.11)) for _ in range(craters)]
    planes = [(Vector((random.uniform(-1, 1), random.uniform(-1, 1), random.uniform(-1, 1))).normalized(), random.uniform(0.26, 0.42)) for _ in range(chisel)]
    deep = {}
    for v in bm.verts:
        d = v.co.normalized()
        h = _noise.fractal(d * 1.4 + off, 1.0, 2.0, 4) * lumps + _noise.noise(d * 5.0 + off) * lumps * 0.18
        pit = 0.0
        for c, rad, depth in pits:
            a = d.angle(c) / rad
            if a < 1.25:
                bowl = -depth * (1 - a * a) if a < 1 else depth * 0.35 * (1 - (a - 1) / 0.25)
                h += bowl; pit = max(pit, 1 - a) if a < 1 else pit
        v.co = d * (0.5 + h)
        for n_, dist in planes:                                                                    # flats cut across it
            over = v.co.dot(n_) - dist
            if over > 0: v.co -= n_ * over
        deep[v.index] = pit
    bmesh.ops.scale(bm, vec=Vector(squash), verts=bm.verts)
    bm.normal_update()
    def paint(v):
        d = v.co.normalized()
        k = 0.75 + 0.5 * _noise.noise(d * 3.0 + off) + 0.25 * _noise.noise(d * 9.0 + off)
        c = mix(colour, (colour[0] * 1.15, colour[1] * 0.95, colour[2] * 0.8), 0.5 + 0.5 * _noise.noise(d * 2.0 - off))
        return shade(c, max(0.25, k * (1 - 0.55 * deep[v.index])))
    p.take(ROCK, bm, paint, corners=True)

@piece('asteroid-rock', hung=True)
def _ast_rock(p): _rock(p, 11, (1.0, 0.8, 0.72), 0.3, 7, 0, (0.3, 0.26, 0.22))

@piece('asteroid-slab', hung=True)
def _ast_slab(p): _rock(p, 29, (1.0, 0.62, 0.36), 0.16, 3, 7, (0.24, 0.24, 0.26))

@piece('asteroid-crystal', hung=True)
def _ast_crystal(p):
    _rock(p, 47, (0.9, 0.8, 0.7), 0.24, 4, 2, (0.17, 0.16, 0.2))
    random.seed(5)
    for i in range(11):                                                                            # crystals: six-sided spires in clumps, leaning out
        d = Vector((random.uniform(-1, 1), random.uniform(-0.6, 1), random.uniform(-0.2, 1))).normalized()
        base = Vector((d.x * 0.36, d.y * 0.32, d.z * 0.28))
        for k in range(3):
            lean = (d + Vector((random.uniform(-0.5, 0.5), random.uniform(-0.5, 0.5), random.uniform(-0.5, 0.5)))).normalized()
            h = random.uniform(0.16, 0.42) * (1.0 if k == 0 else 0.6); r = h * random.uniform(0.14, 0.2)
            c = mix((0.2, 0.42, 1.0), (0.55, 0.3, 1.0), random.random())
            p.lathe(GEM, shade(c, random.uniform(0.7, 1.3)), base + lean.cross(d) * 0.04 * k, lean, [(r, -0.06), (r * 0.92, h * 0.72), (0.0, h)], segs=6)

# ---- on the walls: posters in clip rails, the coach's board, the notice board, a lit sign, a banner ----
# Each stands with its back on x = 0 and its foot on z = 0: stand it against a wall at the height of its lower edge.
def _poster(kind, name, w):
    @piece(kind)
    def _p(p):
        h = w * rects()[name]['h'] / rects()[name]['w']
        p.box(MATTE, shade(CREAM, 0.7), (0.003, 0, h / 2), (0.004, w - 0.01, h - 0.01), 0.0)                    # the paper's back, a hair proud of the wall
        p.decal(name, (0.005, 0, h / 2), (1, 0, 0), w=w, lift=0.001)
        for z in (-0.004, h + 0.004):                                                               # a clip rail along the head and the foot, on two screws
            p.box('steel', STEEL, (0.009, 0, z), (0.014, w + 0.04, 0.03), 0.004)
            p.bolts('steel_dark', STEEL, [(0.016, sy * (w / 2 - 0.06), z) for sy in (-1, 1)], (1, 0, 0), 0.007, 0.004)
for _k, _n in (('wall-poster-games', 'poster-games'), ('wall-poster-boots', 'poster-boots'), ('wall-poster-guild', 'poster-guild')): _poster(_k, _n, 0.92)

def _board(kind, name, w, tray):
    @piece(kind)
    def _b(p):
        h = w * rects()[name]['h'] / rects()[name]['w']
        p.box('steel_dark', STEEL, (0.014, 0, h / 2), (0.028, w - 0.03, h - 0.03), 0.004)           # the board's body, off the wall on its fixings
        p.decal(name, (0.028, 0, h / 2), (1, 0, 0), w=w, lift=0.001)
        if tray:                                                                                    # a pen tray, three pens and a wiper
            p.box('steel', STEEL, (0.06, 0, 0.012), (0.07, w * 0.5, 0.014), 0.004)
            for k, c in enumerate((INK, RED, hexc('#2a55b8'))):
                p.cyl(PAINT, c, (0.062, -0.2 + k * 0.17, 0.03), (0.062, -0.2 + k * 0.17 + 0.13, 0.03), 0.009, segs=8, bevel=0.003)
            p.box(MATTE, INK, (0.058, w * 0.2, 0.036), (0.05, 0.12, 0.03), 0.008)
_board('wall-whiteboard', 'whiteboard', 1.5, True)
_board('wall-notices', 'noticeboard', 1.36, False)

@piece('wall-airlock-sign')
def _airlock(p):
    w = 1.15; h = w * rects()['sign-airlock']['h'] / rects()['sign-airlock']['w']
    p.box(PAINT, GRAPHITE, (0.05, 0, h / 2), (0.1, w + 0.05, h + 0.05), 0.012)                      # a light box on two brackets
    p.decal('sign-airlock', (0.1, 0, h / 2), (1, 0, 0), w=w, lit=True, lift=0.001)
    for sy in (-1, 1): p.box('steel', STEEL, (0.02, sy * (w / 2 - 0.12), h + 0.05), (0.04, 0.05, 0.06), 0.006)
    p.tube('cable', RUBBER, round_path([(0.03, w / 2 + 0.025, h / 2), (0.03, w / 2 + 0.12, h / 2), (0.03, w / 2 + 0.12, h + 0.5)], 0.05, 4), 0.012, segs=6)

@piece('wall-banner-home')
def _homebanner(p):
    w = 0.36; h = w * rects()['home-court']['h'] / rects()['home-court']['w']
    p.box('steel_dark', STEEL, (0.006, 0, h / 2), (0.012, w - 0.01, h - 0.01), 0.003)               # an enamel plate, a screw at each corner
    p.decal('home-court', (0.012, 0, h / 2), (1, 0, 0), w=w, lift=0.001)
    p.bolts('steel', STEEL, [(0.013, sy * (w / 2 - 0.025), z) for sy in (-1, 1) for z in (0.03, h - 0.03)], (1, 0, 0), 0.008, 0.004)

#PIECES#

# =====================================================================================================================
# by itself: draw the pieces, to be looked at
def _preview(folder, kinds):
    os.makedirs(folder, exist_ok=True)
    sc = bpy.context.scene
    sc.render.engine = 'BLENDER_EEVEE'
    sc.render.resolution_x = 900; sc.render.resolution_y = 760
    sc.render.image_settings.file_format = 'JPEG'; sc.render.image_settings.quality = 88
    sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'
    try:
        sc.eevee.use_gtao = True
    except Exception: pass
    for k in ('use_raytracing', 'use_shadows'):
        if hasattr(sc.eevee, k): setattr(sc.eevee, k, True)
    world = bpy.data.worlds.new('w'); sc.world = world; world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.09, 0.1, 0.12, 1); world.node_tree.nodes['Background'].inputs[1].default_value = 1.0
    def lamp(kind, loc, energy, colour, size=4.0, rot=None):
        d = bpy.data.lights.new(kind, kind); d.energy = energy; d.color = colour
        if kind == 'AREA': d.size = size
        o = bpy.data.objects.new(kind, d); COL.objects.link(o); o.location = loc
        if rot: o.rotation_euler = [math.radians(a) for a in rot]
        return o
    lamp('SUN', (0, 0, 10), 3.2, (1.0, 0.9, 0.78), rot=(52, 8, 130))
    lamp('SUN', (0, 0, 10), 1.3, (0.6, 0.75, 1.0), rot=(60, 0, -60))
    # what each material is, roughly, for the drawing
    def look(name, colour=None, metal=0.0, rough=0.5, glow=0.0, attr=False):
        m_ = mat(name); m_.use_nodes = True; nt = m_.node_tree; b = nt.nodes.get('Principled BSDF')
        if attr:
            a = nt.nodes.new('ShaderNodeAttribute'); a.attribute_name = 'Col'; a.attribute_type = 'GEOMETRY'
            ao = nt.nodes.new('ShaderNodeMix'); ao.data_type = 'RGBA'; ao.blend_type = 'MULTIPLY'; ao.inputs[0].default_value = 1.0
            ramp = nt.nodes.new('ShaderNodeMapRange'); ramp.inputs[3].default_value = 0.35; ramp.inputs[4].default_value = 1.0
            nt.links.new(a.outputs['Alpha'], ramp.inputs[0])
            nt.links.new(a.outputs['Color'], ao.inputs[6]); nt.links.new(ramp.outputs[0], ao.inputs[7])
            nt.links.new(ao.outputs[2], b.inputs['Base Color'])
            if glow > 0:
                nt.links.new(a.outputs['Color'], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = glow
        else: b.inputs['Base Color'].default_value = (*colour, 1)
        b.inputs['Metallic'].default_value = metal; b.inputs['Roughness'].default_value = rough
    look(PAINT, attr=True, rough=0.42); look(MATTE, attr=True, rough=0.85); look(GLOSS, attr=True, rough=0.06)
    look(GLOW, attr=True, glow=5.0); look(SCREEN, attr=True, glow=2.0)
    atlas = bpy.data.images.load(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/assets/props/bay-decals.webp'))
    for name, glow in ((DECAL, 0.0), (DECAL_LIT, 1.6)):
        m_ = mat(name); m_.use_nodes = True; nt = m_.node_tree; b = nt.nodes.get('Principled BSDF')
        t = nt.nodes.new('ShaderNodeTexImage'); t.image = atlas
        nt.links.new(t.outputs['Color'], b.inputs['Base Color']); nt.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
        b.inputs['Roughness'].default_value = 0.6
        if glow: nt.links.new(t.outputs['Color'], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = glow
    # the garden: the leaf atlas times the corner's tint, cut by its alpha, a little light through it; the clear channels
    garden = bpy.data.images.load(os.path.join(os.path.dirname(os.path.abspath(__file__)), '../../public/assets/props/garden.webp'))
    m_ = mat(LEAFM); m_.use_nodes = True; nt = m_.node_tree; b = nt.nodes.get('Principled BSDF')
    t = nt.nodes.new('ShaderNodeTexImage'); t.image = garden; t.interpolation = 'Closest' if False else 'Linear'
    a = nt.nodes.new('ShaderNodeAttribute'); a.attribute_name = 'Col'; a.attribute_type = 'GEOMETRY'
    mx = nt.nodes.new('ShaderNodeMix'); mx.data_type = 'RGBA'; mx.blend_type = 'MULTIPLY'; mx.inputs[0].default_value = 1.0
    nt.links.new(t.outputs['Color'], mx.inputs[6]); nt.links.new(a.outputs['Color'], mx.inputs[7])
    nt.links.new(mx.outputs[2], b.inputs['Base Color']); nt.links.new(t.outputs['Alpha'], b.inputs['Alpha'])
    b.inputs['Roughness'].default_value = 0.45
    if 'Transmission Weight' in b.inputs: b.inputs['Transmission Weight'].default_value = 0.0
    if 'Subsurface Weight' in b.inputs: b.inputs['Subsurface Weight'].default_value = 0.0
    m_.use_backface_culling = False
    if hasattr(m_, 'surface_render_method'): m_.surface_render_method = 'DITHERED'
    m_ = mat(CLEAR); m_.use_nodes = True; nt = m_.node_tree; b = nt.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (0.6, 0.85, 0.8, 1); b.inputs['Alpha'].default_value = 0.3; b.inputs['Roughness'].default_value = 0.05
    if hasattr(m_, 'surface_render_method'): m_.surface_render_method = 'BLENDED'
    look('outside_hull', attr=True, rough=0.5); look('outside_glow', attr=True, glow=5.0); look('outside_rock', attr=True, rough=0.9); look('outside_gem', attr=True, rough=0.05)
    look('steel', (0.55, 0.57, 0.6), 1.0, 0.42); look('steel_dark', (0.09, 0.095, 0.105), 0.9, 0.5); look('chrome', (0.9, 0.9, 0.9), 1.0, 0.08)
    look('brass', (0.86, 0.6, 0.3), 1.0, 0.35); look('chain', (0.4, 0.4, 0.42), 1.0, 0.4); look('cable_red', (0.35, 0.03, 0.02), 0.0, 0.5); look('hazard', YELLOW, 0.0, 0.5); look('cable', RUBBER, 0.0, 0.6); look('grate', (0.12, 0.125, 0.13), 0.8, 0.5)
    ground = bpy.data.meshes.new('ground'); ground.from_pydata([(-60, -60, 0), (60, -60, 0), (60, 60, 0), (-60, 60, 0)], [], [(0, 1, 2, 3)])
    gm = bpy.data.materials.new('ground'); gm.use_nodes = True; gm.node_tree.nodes['Principled BSDF'].inputs['Base Color'].default_value = (0.055, 0.06, 0.07, 1); gm.node_tree.nodes['Principled BSDF'].inputs['Roughness'].default_value = 0.55
    ground.materials.append(gm); gob = bpy.data.objects.new('ground', ground); COL.objects.link(gob)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); COL.objects.link(cam); sc.camera = cam; cam.data.lens = 60
    for kind in kinds:
        p = make(kind); hung = BUILD[kind][1]
        ob = mesh_of(kind, p.soups)
        s = p.size; big = max(s)
        ob.location = (0, 0, s[2] / 2 + big * 0.25) if hung else (0, 0, 0)
        gob.hide_render = hung
        mid = Vector((0, 0, ob.location.z if hung else s[2] / 2))
        for tag, az, el in (('a', 32, 20), ('b', 212, 28)):
            d = Vector((math.cos(math.radians(az)) * math.cos(math.radians(el)), math.sin(math.radians(az)) * math.cos(math.radians(el)), math.sin(math.radians(el))))
            cam.location = mid + d * big * 2.9
            cam.rotation_euler = (mid - cam.location).to_track_quat('-Z', 'Y').to_euler()
            cam.data.clip_end = big * 20; cam.data.clip_start = big * 0.05
            sc.render.filepath = os.path.join(folder, '%s-%s.jpg' % (kind, tag))
            bpy.ops.render.render(write_still=True)
        print('[props] %-16s %.2f x %.2f x %.2f m, %d triangles, materials: %s' % (kind, s[0], s[1], s[2], p.tris, ', '.join(p.soups)))
        bpy.data.objects.remove(ob)

if __name__ == '__main__':
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if args: _preview(args[0], args[1:] or list(BUILD))
