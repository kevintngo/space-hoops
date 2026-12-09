# The ball: a sphere of even faces. Its seams and its pebbled skin are the game's (drawn by its shader).
#
#   Blender -b --factory-startup --python tools/blender/ball.py -- public/assets/models
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

out = sys.argv[sys.argv.index('--') + 1]
bm = bmesh.new(); uvl = bm.loops.layers.uv.verify()
bmesh.ops.create_uvsphere(bm, u_segments=48, v_segments=32, radius=BALL_R, calc_uvs=True)
bm.normal_update(); ball = finish('ball', 'ball', bm, sharp=180)
os.makedirs(out, exist_ok=True)
export(os.path.join(out, 'ball.glb'), [ball])
print('[ball] written')
