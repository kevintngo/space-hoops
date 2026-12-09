# A model made from a picture becomes a piece of scenery the game can afford.
#   blender -b --factory-startup --python tools/blender/prop.py -- <model.glb> <folder> --tall 4.6 --tris 9000
# Into <folder> go piece.glb (the shape alone: stood on the ground with its middle over the origin, `tall` metres
# high, thinned to about `tris` triangles, creased where its faces meet sharply) and c.png, n.png (its paint and its
# fine relief, as the model carried them). Each corner of piece.glb says two things in a second set of texture
# coordinates, which a look can read: how thick the thing is there (1 = 1.6 m of it behind that face, going straight
# in) and how much of the sky that point does NOT see (0 in the open, 1 shut in).
import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

args = sys.argv[sys.argv.index('--') + 1:]
src, out = args[0], args[1]
def flag(name, otherwise):
    return float(args[args.index(name) + 1]) if name in args else otherwise
TALL, TRIS = flag('--tall', 3.0), int(flag('--tris', 8000))
THICK = 1.6

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=src)
meshes = [o for o in bpy.context.scene.objects if o.type == 'MESH']
bpy.ops.object.select_all(action='DESELECT')
for o in meshes: o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
if len(meshes) > 1: bpy.ops.object.join()
ob = bpy.context.view_layer.objects.active
bpy.ops.object.parent_clear(type='CLEAR_KEEP_TRANSFORM')
bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
me = ob.data
print('[prop] in: %d triangles' % sum(len(p.vertices) - 2 for p in me.polygons))

# its paint and relief, as pictures on disk
def picture_of(socket):
    """The picture that feeds one input of the model's surface, looking through whatever stands between."""
    seen, todo = set(), [l.from_node for l in socket.links]
    while todo:
        n = todo.pop()
        if n in seen: continue
        seen.add(n)
        if n.type == 'TEX_IMAGE' and n.image: return n.image
        for i in n.inputs: todo += [l.from_node for l in i.links]
    return None
for m in me.materials:
    if not m or not m.use_nodes: continue
    for n in m.node_tree.nodes:
        if n.type != 'BSDF_PRINCIPLED': continue
        for name, file in (('Base Color', 'c.png'), ('Normal', 'n.png')):
            img = picture_of(n.inputs[name])
            if img:
                img.file_format = 'PNG'; img.save(filepath=os.path.join(out, file))
                print('[prop] %s: %d x %d' % (file, img.size[0], img.size[1]))

# stood on the ground, its middle over the origin, at its real height
lo = Vector((min(v.co[i] for v in me.vertices) for i in range(3))); hi = Vector((max(v.co[i] for v in me.vertices) for i in range(3)))
k = TALL / (hi.z - lo.z)
for v in me.vertices: v.co = Vector(((v.co.x - (lo.x + hi.x) / 2) * k, (v.co.y - (lo.y + hi.y) / 2) * k, (v.co.z - lo.z) * k))

# thinned to what the game can afford
bm = bmesh.new(); bm.from_mesh(me)
bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
bmesh.ops.triangulate(bm, faces=bm.faces)
bm.to_mesh(me); bm.free()
now = len(me.polygons)
if now > TRIS:
    d = ob.modifiers.new('thin', 'DECIMATE'); d.decimate_type = 'COLLAPSE'; d.ratio = TRIS / now
    bpy.ops.object.modifier_apply(modifier=d.name)
for p in me.polygons: p.use_smooth = True
me.set_sharp_from_angle(angle=math.radians(38))

# what each corner knows: how thick the thing is behind it, and how shut in it is
bm = bmesh.new(); bm.from_mesh(me); bm.verts.ensure_lookup_table(); bm.normal_update()
tree = BVHTree.FromBMesh(bm)
def frame(n):
    a = n.cross(Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((1, 0, 0))).normalized()
    return a, n.cross(a)
thick, shut = {}, {}
for v in bm.verts:
    n = v.normal
    a, b = frame(n)
    # straight in, and a little to each side of that: the nearest way out is how thick it is
    got = []
    for (sa, sb) in ((0, 0), (0.3, 0), (-0.3, 0), (0, 0.3), (0, -0.3)):
        d = (-n + a * sa + b * sb).normalized()
        hit = tree.ray_cast(v.co - n * 0.004, d, 6.0)
        got.append(hit[3] if hit[0] is not None else 6.0)
    got.sort()
    thick[v.index] = min((got[1] + got[2]) / 2 / THICK, 1.0)
    open_, all_ = 0.0, 0.0
    for i in range(18):
        t = (i + 0.5) / 18; r = math.sqrt(t); ang = i * 2.39996
        d = (a * (r * math.cos(ang)) + b * (r * math.sin(ang)) + n * math.sqrt(1 - t)).normalized()
        all_ += 1
        if d.z > -0.05 and tree.ray_cast(v.co + n * 0.01, d, 4.0)[0] is None: open_ += 1
    shut[v.index] = 1 - open_ / all_
paint = bm.loops.layers.uv.active
knows = bm.loops.layers.uv.new('knows')
for f in bm.faces:
    for l in f.loops: l[knows].uv = (thick[l.vert.index], 1 - shut[l.vert.index])          # (the exporter turns v over)
bm.to_mesh(me); bm.free()
me.uv_layers[0].active_render = True

# its shape alone: the level gives it its look
me.materials.clear(); me.materials.append(bpy.data.materials.new('piece'))
ob.name = 'piece'; me.name = 'piece'
bpy.ops.object.select_all(action='DESELECT'); ob.select_set(True); bpy.context.view_layer.objects.active = ob
bpy.ops.export_scene.gltf(filepath=os.path.join(out, 'piece.glb'), export_format='GLB', use_selection=True, export_apply=True, export_yup=True, export_materials='EXPORT', export_texcoords=True, export_normals=True, export_cameras=False, export_lights=False)
lo = [min(v.co[i] for v in me.vertices) for i in range(3)]; hi = [max(v.co[i] for v in me.vertices) for i in range(3)]
print('[prop] out: %d triangles, %.2f x %.2f x %.2f m' % (len(me.polygons), hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]))
