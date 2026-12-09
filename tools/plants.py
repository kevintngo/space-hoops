"""Cut the garden's sheets off their key colour, pack the named items into an atlas and make its normal map: see tools/plants.mjs."""
import glob
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

cmd, ROOT, grounds = sys.argv[1], sys.argv[2], dict(g.split('=') for g in sys.argv[3].split(','))
only = sys.argv[4:]
ART = os.path.join(ROOT, 'art/plants')
CUT = os.path.join(ART, 'cut')
ATLAS = os.path.join(ROOT, 'public/assets/props/garden.webp')
NORMAL = os.path.join(ROOT, 'public/assets/props/garden_n.webp')
RECTS = os.path.join(ROOT, 'tools/blender/plants.json')
NAMES = os.path.join(ROOT, 'tools/plants.json')
SIDE = 2048


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def key(rgb, ground):
    """The ground out: how solid each pixel is, and its colour with the ground's spill taken back out of the edges."""
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    if ground == 'magenta': m = np.minimum(r, b) - g; spill_ch = (0, 2)
    else: m = np.minimum(g, b) - r; spill_ch = (1, 2)            # cyan
    a = 1.0 - smooth(45.0, 120.0, m)
    spill = np.clip(m, 0.0, 255.0)                               # (the painted outlines are tinged by the ground too)
    out = rgb.copy()
    for c in spill_ch: out[..., c] -= spill
    return a, np.clip(out, 0.0, 255.0)


def bleed(rgb, a):
    """Colour under the clear and the half-clear pixels: that of the nearest wholly solid one, so no fringe of the ground
    shows at the cut or when the picture is shrunk."""
    solid = a > 0.92
    if not solid.any(): return rgb
    core = ndimage.binary_erosion(solid, iterations=4)                # (from inside the painted outline, not from it)
    if not core.any(): core = solid
    idx = ndimage.distance_transform_edt(~core, return_distances=False, return_indices=True)
    out = rgb[idx[0], idx[1]]
    out[solid] = rgb[solid]
    return out


def cut():
    cells = []
    for path in sorted(glob.glob(os.path.join(ART, 'sheet-*.png'))):
        sid = os.path.basename(path)[6:-4]
        if only and sid not in only: continue
        for old in glob.glob(os.path.join(CUT, f'{sid}-*.png')): os.remove(old)
        rgb = np.asarray(Image.open(path).convert('RGB'), dtype=np.float32)
        H, W = rgb.shape[:2]
        a, col = key(rgb, grounds.get(sid, 'magenta'))
        mask = a > 0.5
        gap = max(3, int(W * 0.006))
        lab, n = ndimage.label(ndimage.binary_dilation(mask, iterations=gap))
        boxes = []
        for i, sl in enumerate(ndimage.find_objects(lab), 1):
            part = mask[sl] & (lab[sl] == i)
            if part.sum() < W * H * 0.001: continue
            ys, xs = np.where(part)
            boxes.append((sl[1].start + xs.min(), sl[0].start + ys.min(), sl[1].start + xs.max() + 1, sl[0].start + ys.max() + 1, i))
        boxes.sort(key=lambda b: (b[1] + b[3]) / 2)
        rows = []
        for b in boxes:
            mid = (b[1] + b[3]) / 2
            if rows and mid < rows[-1][0][3]: rows[-1].append(b)
            else: rows.append([b])
        k = 0
        for row in rows:
            for x0, y0, x1, y1, i in sorted(row):
                k += 1
                pad = 4
                X0, Y0, X1, Y1 = max(x0 - pad, 0), max(y0 - pad, 0), min(x1 + pad, W), min(y1 + pad, H)
                aa = a[Y0:Y1, X0:X1] * (lab[Y0:Y1, X0:X1] == i)
                cc = bleed(col[Y0:Y1, X0:X1], aa)
                out = np.dstack([cc, aa * 255.0]).round().clip(0, 255).astype(np.uint8)
                name = f'{sid}-{k:02d}'
                Image.fromarray(out).save(os.path.join(CUT, name + '.png'))
                cells.append((name, out))
        print(f'sheet {sid}: {k} items')
    if not cells: return
    T = 300; cols = 6; rows_n = (len(cells) + cols - 1) // cols
    sheet = Image.new('RGB', (cols * T, rows_n * (T + 22)), (70, 74, 80))
    d = ImageDraw.Draw(sheet)
    for n, (name, px) in enumerate(cells):
        im = Image.fromarray(px); im.thumbnail((T - 12, T - 12), Image.LANCZOS)
        x, y = (n % cols) * T, (n // cols) * (T + 22)
        sheet.paste(im, (x + (T - im.width) // 2, y + 22 + (T - 12 - im.height) // 2), im)
        d.text((x + 6, y + 5), f'{name}  {px.shape[1]}x{px.shape[0]}', fill=(255, 255, 255))
    sheet.save(os.path.join(ART, 'contact.jpg'), quality=88)
    print(os.path.join(ART, 'contact.jpg'))


def resize(im, scale):
    px = np.asarray(im, dtype=np.float32)
    pre = Image.fromarray(np.dstack([px[..., :3] * px[..., 3:] / 255.0, px[..., 3]]).round().astype(np.uint8))
    size = (max(8, round(im.width * scale)), max(8, round(im.height * scale)))
    sm = np.asarray(pre.resize(size, Image.LANCZOS), dtype=np.float32)
    al = np.maximum(sm[..., 3:], 1.0)
    rgb = np.clip(sm[..., :3] * 255.0 / al, 0, 255)
    rgb = bleed(rgb, sm[..., 3] / 255.0)
    return Image.fromarray(np.dstack([rgb, sm[..., 3]]).round().astype(np.uint8))


def normals(px):
    """A normal map from the painted colour: the veins (paler than the blade) pressed in, the blade's painted shading as a
    gentle crumple, flat where the item is clear. Green runs down the picture (the way the model's v runs)."""
    rgb = px[..., :3] / 255.0; a = px[..., 3] / 255.0
    lum = rgb @ np.array([0.3, 0.55, 0.15])
    fine = ndimage.gaussian_filter(lum, 0.8) - ndimage.gaussian_filter(lum, 5.0)       # veins and blisters
    broad = ndimage.gaussian_filter(lum, 3.0) - ndimage.gaussian_filter(lum, 18.0)     # the painted crumple
    h = (-fine * 5.0 + broad * 2.0) * ndimage.gaussian_filter(a, 1.5)
    gy, gx = np.gradient(h)
    n = np.dstack([-gx * 6.0, -gy * 6.0, np.ones_like(h)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return ((n * 0.5 + 0.5) * 255.0).round().clip(0, 255).astype(np.uint8)


def pack():
    names = json.load(open(NAMES))
    items = []
    for cell, spec in names.items():
        if cell.startswith('_'): continue
        name, scale = spec[0], spec[1]
        im = Image.open(os.path.join(CUT, cell + '.png')).convert('RGBA')
        if len(spec) > 2 and spec[2]: im = im.transpose(Image.FLIP_LEFT_RIGHT)
        if len(spec) > 3 and spec[3]:                                   # washed out: the ground's tint off fine strands
            px = np.asarray(im, dtype=np.float32); l = px[..., :3] @ np.array([0.3, 0.55, 0.15])
            px[..., :3] = l[..., None] * np.array([1.0, 0.97, 0.88]) * 1.08
            im = Image.fromarray(px.round().clip(0, 255).astype(np.uint8))
        if scale != 1.0: im = resize(im, scale)
        items.append((name, im))
    items.sort(key=lambda it: -it[1].height)
    atlas = Image.new('RGBA', (SIDE, SIDE), (0, 0, 0, 0))
    rects = {}
    G = 8; x = y = G; shelf = 0
    for name, im in items:
        if x + im.width + G > SIDE: x = G; y += shelf + G; shelf = 0
        if y + im.height + G > SIDE: raise SystemExit(f'the atlas is full at {name}: shrink some in tools/plants.json')
        atlas.paste(im, (x, y))
        e = 1.5
        rects[name] = {'u0': (x + e) / SIDE, 'v0': (y + e) / SIDE, 'u1': (x + im.width - e) / SIDE, 'v1': (y + im.height - e) / SIDE,
                       'w': im.width, 'h': im.height}
        x += im.width + G; shelf = max(shelf, im.height)
    px = np.asarray(atlas, dtype=np.float32)
    rgb = bleed(px[..., :3], px[..., 3] / 255.0)
    out = np.dstack([rgb, px[..., 3]]).round().astype(np.uint8)
    Image.fromarray(out).save(ATLAS, quality=92, alpha_quality=100, method=6, exact=True)
    Image.fromarray(normals(out.astype(np.float32))).resize((SIDE // 2, SIDE // 2), Image.LANCZOS).save(NORMAL, quality=90, method=6)
    Image.fromarray(out).convert('RGB').save(os.path.join(ART, 'atlas-preview.jpg'), quality=85)
    json.dump(rects, open(RECTS, 'w'), indent=1)
    used = (y + shelf + G) / SIDE
    print(f'{ATLAS}: {len(items)} items, {used * 100:.0f}% of the height used, {os.path.getsize(ATLAS) // 1024} KB; normals {os.path.getsize(NORMAL) // 1024} KB')


cut() if cmd == 'cut' else pack()
