"""Cut decal sheets off their magenta and pack the named ones into an atlas: see tools/baydecals.mjs."""
import glob
import json
import os
import sys

import numpy as np
from PIL import Image, ImageDraw
from scipy import ndimage

cmd, ROOT = sys.argv[1], sys.argv[2]
only = sys.argv[3:]
ART = os.path.join(ROOT, 'art/decals')
CUT = os.path.join(ART, 'cut')
ATLAS = os.path.join(ROOT, 'public/assets/props/bay-decals.webp')
RECTS = os.path.join(ROOT, 'tools/blender/decals.json')
NAMES = os.path.join(ROOT, 'tools/baydecals.json')
SIDE = 2048


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def key(rgb):
    """Magenta out: how solid each pixel is, and its colour with the magenta taken back out of the edges."""
    r, g, b = rgb[..., 0], rgb[..., 1], rgb[..., 2]
    m = np.minimum(r, b) - g                                   # how magenta: 255 on the ground, about 0 on any ink used
    a = 1.0 - smooth(45.0, 120.0, m)
    spill = np.clip(m, 0.0, 255.0) * (a < 0.999) * (a > 0.0)
    out = rgb.copy()
    out[..., 0] -= spill; out[..., 2] -= spill
    return a, np.clip(out, 0.0, 255.0)


def bleed(rgb, a):
    """Colour under the clear pixels: that of the nearest solid one, so no fringe shows when the picture is shrunk."""
    solid = a > 0.6
    if not solid.any(): return rgb
    idx = ndimage.distance_transform_edt(~solid, return_distances=False, return_indices=True)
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
        a, col = key(rgb)
        mask = a > 0.5
        gap = max(3, int(W * 0.004))
        lab, n = ndimage.label(ndimage.binary_dilation(mask, iterations=gap))
        boxes = []
        for i, sl in enumerate(ndimage.find_objects(lab), 1):
            part = mask[sl] & (lab[sl] == i)
            if part.sum() < W * H * 0.0015: continue
            ys, xs = np.where(part)
            y0, y1 = sl[0].start + ys.min(), sl[0].start + ys.max() + 1
            x0, x1 = sl[1].start + xs.min(), sl[1].start + xs.max() + 1
            boxes.append((x0, y0, x1, y1, i))
        # reading order: rows by their middles, then left to right
        boxes.sort(key=lambda b: (b[1] + b[3]) / 2)
        rows = []
        for b in boxes:
            mid = (b[1] + b[3]) / 2
            if rows and mid < rows[-1][0][3] - (rows[-1][0][3] - rows[-1][0][1]) * 0.35: rows[-1].append(b)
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
        print(f'sheet {sid}: {k} decals')
    # a numbered contact sheet to name them from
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


def pack():
    names = json.load(open(NAMES))
    items = []
    for cell, spec in names.items():
        name, scale = (spec, 1.0) if isinstance(spec, str) else (spec[0], spec[1])
        im = Image.open(os.path.join(CUT, cell + '.png')).convert('RGBA')
        if scale != 1.0:
            px = np.asarray(im, dtype=np.float32)
            pre = Image.fromarray(np.dstack([px[..., :3] * px[..., 3:] / 255.0, px[..., 3]]).round().astype(np.uint8))
            size = (max(8, round(im.width * scale)), max(8, round(im.height * scale)))
            sm = np.asarray(pre.resize(size, Image.LANCZOS), dtype=np.float32)
            al = np.maximum(sm[..., 3:], 1.0)
            rgb = np.clip(sm[..., :3] * 255.0 / al, 0, 255)
            rgb = bleed(rgb, sm[..., 3] / 255.0)
            im = Image.fromarray(np.dstack([rgb, sm[..., 3]]).round().astype(np.uint8))
        items.append((name, im))
    items.sort(key=lambda it: -it[1].height)
    atlas = Image.new('RGBA', (SIDE, SIDE), (0, 0, 0, 0))
    rects = {}
    G = 6; x = y = G; shelf = 0
    for name, im in items:
        if x + im.width + G > SIDE: x = G; y += shelf + G; shelf = 0
        if y + im.height + G > SIDE: raise SystemExit(f'the atlas is full at {name}: shrink some in tools/baydecals.json')
        atlas.paste(im, (x, y))
        # the rect keeps 1.5 pixels inside the crop, so neighbours never show at a card's edge
        e = 1.5
        rects[name] = {'u0': (x + e) / SIDE, 'v0': (y + e) / SIDE, 'u1': (x + im.width - e) / SIDE, 'v1': (y + im.height - e) / SIDE,
                       'w': im.width, 'h': im.height}
        x += im.width + G; shelf = max(shelf, im.height)
    # colour everywhere, even where clear, so the picture shrinks without dark edges
    px = np.asarray(atlas, dtype=np.float32)
    rgb = bleed(px[..., :3], px[..., 3] / 255.0)
    atlas = Image.fromarray(np.dstack([rgb, px[..., 3]]).round().astype(np.uint8))
    atlas.save(ATLAS, quality=92, alpha_quality=100, method=6, exact=True)
    atlas.convert('RGB').save(os.path.join(ART, 'atlas-preview.jpg'), quality=85)
    json.dump(rects, open(RECTS, 'w'), indent=1)
    used = (y + shelf + G) / SIDE
    print(f'{ATLAS}: {len(items)} decals, {used * 100:.0f}% of the height used, {os.path.getsize(ATLAS) // 1024} KB')


cut() if cmd == 'cut' else pack()
