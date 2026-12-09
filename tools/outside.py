"""The outside's markings: art/outside/marks.png (twelve items in a grid of four by three on magenta) cut off its magenta,
each item cropped and packed into public/assets/props/outside-marks.webp; where each is goes to tools/blender/outside-marks.json
(u0, v0, u1, v1 from the atlas's top-left, and the item's size in pixels). Run by tools/outside.mjs build."""
import json
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage

ROOT = sys.argv[1]
SRC = os.path.join(ROOT, 'art/outside/marks.png')
ATLAS = os.path.join(ROOT, 'public/assets/props/outside-marks.webp')
RECTS = os.path.join(ROOT, 'tools/blender/outside-marks.json')
NAMES = [['n07', 'b7', 'n12', 'dock2'], ['target', 'grapple', 'hazard_red', 'hazard_orange'], ['nostep', 'arrow', 'freight', 'cheat']]
SIDE = 1024
PAD = 6


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


img = np.asarray(Image.open(SRC).convert('RGB')).astype(np.float32)
r, g, b = img[..., 0], img[..., 1], img[..., 2]
m = np.minimum(r, b) - g                                       # how magenta: 255 on the ground, about 0 on the inks
alpha = 1.0 - smooth(45.0, 120.0, m)
spill = np.clip(m, 0, 255) * (alpha < 0.999) * (alpha > 0)
rgb = img.copy(); rgb[..., 0] -= spill; rgb[..., 2] -= spill; rgb = np.clip(rgb, 0, 255)
H, W = alpha.shape
rows, cols = len(NAMES), len(NAMES[0])
items = []
for i in range(rows):
    for j in range(cols):
        y0, y1, x0, x1 = int(H * i / rows), int(H * (i + 1) / rows), int(W * j / cols), int(W * (j + 1) / cols)
        a = alpha[y0:y1, x0:x1]
        # the item: everything solid in its cell, its largest pieces (specks of noise left out)
        lab, n = ndimage.label(a > 0.5)
        if n == 0: print('[outside] nothing in cell', NAMES[i][j]); continue
        sizes = ndimage.sum(np.ones_like(a), lab, range(1, n + 1))
        keep = np.isin(lab, [k + 1 for k, s in enumerate(sizes) if s > sizes.max() * 0.004])
        ys, xs = np.where(keep)
        cy0, cy1, cx0, cx1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        items.append((NAMES[i][j], rgb[y0 + cy0:y0 + cy1, x0 + cx0:x0 + cx1], a[cy0:cy1, cx0:cx1]))
# scaled so they fit, then packed in shelves, tallest first
area = sum(c.shape[0] * c.shape[1] for _, c, _ in items)
k = min(1.0, (SIDE * SIDE * 0.62 / area) ** 0.5)
while True:
    placed = {}; x = y = shelf = 0
    ok = True
    for name, c, a in sorted(items, key=lambda t: -t[1].shape[0]):
        h, w = max(1, int(c.shape[0] * k)), max(1, int(c.shape[1] * k))
        if x + w + PAD > SIDE: x = 0; y += shelf + PAD; shelf = 0
        if y + h + PAD > SIDE: ok = False; break
        placed[name] = (x + PAD, y + PAD, w, h); x += w + PAD; shelf = max(shelf, h + PAD)
    if ok: break
    k *= 0.95
atlas = np.zeros((SIDE, SIDE, 4), np.float32)
rects = {}
for name, c, a in items:
    x, y, w, h = placed[name]
    ci = np.asarray(Image.fromarray(c.astype(np.uint8)).resize((w, h), Image.LANCZOS)).astype(np.float32)
    ai = np.asarray(Image.fromarray((a * 255).astype(np.uint8)).resize((w, h), Image.LANCZOS)).astype(np.float32)
    atlas[y:y + h, x:x + w, :3] = ci; atlas[y:y + h, x:x + w, 3] = ai
    rects[name] = {'u0': x / SIDE, 'v0': y / SIDE, 'u1': (x + w) / SIDE, 'v1': (y + h) / SIDE, 'w': w, 'h': h}
# colour under the clear pixels: the nearest solid one's, so no fringe shows when it is shrunk
solid = atlas[..., 3] > 150
if solid.any():
    _, (iy, ix) = ndimage.distance_transform_edt(~solid, return_indices=True)
    atlas[..., :3] = np.where(solid[..., None], atlas[..., :3], atlas[iy, ix, :3])
Image.fromarray(atlas.astype(np.uint8)).save(ATLAS, 'WEBP', quality=90, alpha_quality=100)
with open(RECTS, 'w') as f: json.dump(rects, f, indent=1)
print('[outside] marks: %d items packed at %.2f into %s' % (len(rects), k, os.path.basename(ATLAS)))
