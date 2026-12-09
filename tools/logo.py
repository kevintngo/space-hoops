"""Cut, check and ship the Space Hoops logo: see tools/logo.mjs, which calls this.

  python3 tools/logo.py <root> sheet                 art/brand/space-hoops/contact.jpg (every candidate, keyed)
  python3 tools/logo.py <root> ship <logo> <mark> <flat>  public/assets/brand/* from art/brand/space-hoops/<id>.png
"""
import glob
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFilter
from scipy import ndimage

ROOT, cmd = sys.argv[1], sys.argv[2]
WORK = os.path.join(ROOT, 'art/brand/space-hoops')
OUT = os.path.join(ROOT, 'public/assets/brand')
NAVY = (14, 20, 36)         # the deep navy the icons sit on (close to the logo's own outline)
CREAM = (236, 228, 208)


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


def bleed(rgb, a):
    """Colour under the clear pixels: that of the nearest solid one, so no fringe shows when the picture is shrunk."""
    solid = a > 0.6
    if not solid.any(): return rgb
    idx = ndimage.distance_transform_edt(~solid, return_distances=False, return_indices=True)
    out = rgb[idx[0], idx[1]]
    out[solid] = rgb[solid]
    return out


def key(path):
    """A candidate off its magenta: straight RGBA (float, 0-255), trimmed to the art with a small clear margin."""
    rgb = np.asarray(Image.open(path).convert('RGB'), dtype=np.float32)
    H, W = rgb.shape[:2]
    frame = np.concatenate([rgb[:8].reshape(-1, 3), rgb[-8:].reshape(-1, 3), rgb[:, :8].reshape(-1, 3), rgb[:, -8:].reshape(-1, 3)])
    K = np.median(frame, axis=0)
    full = min(K[0], K[2]) - K[1]
    if full < 100: raise SystemExit(f'{path}: the background is not magenta ({K})')
    m = (np.minimum(rgb[..., 0], rgb[..., 2]) - rgb[..., 1]) / full        # 1 on the ground, about 0 on any ink used
    a = 1.0 - smooth(0.08, 0.8, m)
    # only what touches the outer ground is ground: magenta-ish ink deep inside the art stays (there should be none)
    lab, _ = ndimage.label(a < 0.98)
    outer = np.unique(np.concatenate([lab[0], lab[-1], lab[:, 0], lab[:, -1]]))
    outer = outer[outer > 0]
    ground = np.isin(lab, outer)
    a = np.where(ground, a, 1.0)
    # specks: keep the biggest solid piece and whatever is near it
    solid = a > 0.5
    lab, n = ndimage.label(solid)
    if n > 1:
        sizes = ndimage.sum(solid, lab, range(1, n + 1))
        keep = np.isin(lab, 1 + np.where(sizes > sizes.max() * 0.002)[0])
        a = np.where(solid & ~keep, 0.0, a)
    # the edge: every outer edge of this art is its navy outline, so a pixel that is part ground takes the colour of the
    # nearest wholly solid pixel (unmixing the magenta out of a dark blend leaves it purple); the alpha says the rest
    col = rgb.copy()
    sure = (a >= 0.98) & (m < 0.05)
    idx = ndimage.distance_transform_edt(~sure, return_distances=False, return_indices=True)
    near = ndimage.binary_dilation(ground, iterations=max(3, W // 600))
    col = np.where((sure | ~near)[..., None], rgb, rgb[idx[0], idx[1]])     # (inside the art nothing is touched)
    ys, xs = np.where(a > 0.5)
    pad = 6
    y0, y1, x0, x1 = max(ys.min() - pad, 0), min(ys.max() + pad + 1, H), max(xs.min() - pad, 0), min(xs.max() + pad + 1, W)
    return np.dstack([col, a * 255.0])[y0:y1, x0:x1]


def to_image(px):
    return Image.fromarray(px.round().clip(0, 255).astype(np.uint8))


def resize(px, w, h):
    """Shrink straight RGBA without dark or magenta fringes: premultiply, resample, unpremultiply, bleed."""
    a = px[..., 3:] / 255.0
    pre = Image.fromarray(np.dstack([px[..., :3] * a, px[..., 3:]]).round().clip(0, 255).astype(np.uint8))
    sm = np.asarray(pre.resize((w, h), Image.LANCZOS), dtype=np.float32)
    al = np.maximum(sm[..., 3:], 1.0)
    rgb = np.clip(sm[..., :3] * 255.0 / al, 0, 255)
    return np.dstack([bleed(rgb, sm[..., 3] / 255.0), sm[..., 3]])


def fit(px, w, h):
    s = min(w / px.shape[1], h / px.shape[0])
    return resize(px, max(1, round(px.shape[1] * s)), max(1, round(px.shape[0] * s)))


def square(px, side, fill):
    """Set the art in the middle of a clear square, its longer side `fill` of the square's."""
    art = fit(px, round(side * fill), round(side * fill))
    out = np.zeros((side, side, 4), np.float32)
    y, x = (side - art.shape[0]) // 2, (side - art.shape[1]) // 2
    out[y:y + art.shape[0], x:x + art.shape[1]] = art
    out[..., :3] = bleed(out[..., :3], out[..., 3] / 255.0)
    return out


def over(px, bg):
    """Composite straight RGBA over a background colour or an RGB array."""
    a = px[..., 3:] / 255.0
    base = np.broadcast_to(np.asarray(bg, np.float32), px[..., :3].shape)
    return Image.fromarray((px[..., :3] * a + base * (1 - a)).round().clip(0, 255).astype(np.uint8))


def backdrop(w, h):
    """A dark busy backdrop (the bay) for checks."""
    shot = Image.open(os.path.join(ROOT, 'art/review/shots/pl-default.jpg')).convert('RGB')
    return np.asarray(shot.resize((w, round(shot.height * w / shot.width))).crop((0, 0, w, h)), np.float32)


def sheet():
    paths = sorted(p for p in glob.glob(os.path.join(WORK, '*.png')) if not os.path.basename(p).startswith(('check', 'cut-')))
    T, G = 620, 18
    rows = []
    for p in paths:
        px = key(p)
        art = fit(px, T - 2 * G, round(T * 0.56) - 2 * G)
        cells = []
        for bg in ('dark', 'light', 'bay'):
            h = round(T * 0.56)
            base = backdrop(T, h) * 0.6 if bg == 'bay' else np.full((h, T, 3), (24, 26, 32) if bg == 'dark' else (236, 232, 222), np.float32)
            a = art[..., 3:] / 255.0
            y, x = (h - art.shape[0]) // 2, (T - art.shape[1]) // 2
            region = base[y:y + art.shape[0], x:x + art.shape[1]]
            base[y:y + art.shape[0], x:x + art.shape[1]] = art[..., :3] * a + region * (1 - a)
            cells.append(Image.fromarray(base.round().clip(0, 255).astype(np.uint8)))
        # and at 200 px wide, the size it must still read at
        small = fit(px, 200, 120)
        cells.append(over(np.pad(small, ((8, 8), (8, 8), (0, 0))), (24, 26, 32)))
        rows.append((os.path.basename(p)[:-4], cells))
    W = 3 * (T + G) + 240 + G * 2
    H = len(rows) * (round(T * 0.56) + G + 26) + G
    out = Image.new('RGB', (W, H), (54, 57, 64))
    d = ImageDraw.Draw(out)
    for i, (name, cells) in enumerate(rows):
        y = G + i * (round(T * 0.56) + G + 26)
        d.text((G, y), name, fill=(255, 255, 255))
        x = G
        for c in cells:
            out.paste(c, (x, y + 16)); x += c.width + G
    out.save(os.path.join(WORK, 'contact.jpg'), quality=88)
    print(os.path.join(WORK, 'contact.jpg'))


def ship(logo_id, mark_id, flat_id):
    os.makedirs(OUT, exist_ok=True)
    logo = key(os.path.join(WORK, logo_id + '.png'))
    mark = key(os.path.join(WORK, mark_id + '.png'))
    flat = key(os.path.join(WORK, flat_id + '.png'))      # the flat emblem: favicons, where the finish only blurs
    print(f'logo cut {logo.shape[1]}x{logo.shape[0]}, mark cut {mark.shape[1]}x{mark.shape[0]}')
    # the wide lockup, about 2000 across (upscaled gently if the cut is narrower), and a half-size copy
    w = 2000
    big = resize(logo, w, round(logo.shape[0] * w / logo.shape[1])) if logo.shape[1] != w else logo
    to_image(big).save(os.path.join(OUT, 'space-hoops-logo.webp'), quality=92, alpha_quality=100, method=6, exact=True)
    half = resize(logo, w // 2, round(logo.shape[0] * (w // 2) / logo.shape[1]))
    to_image(half).save(os.path.join(OUT, 'space-hoops-logo@half.webp'), quality=92, alpha_quality=100, method=6, exact=True)
    to_image(big).save(os.path.join(WORK, 'cut-logo.png'))
    # the emblem: 512 square, transparent
    m512 = square(mark, 512, 0.96)
    to_image(m512).save(os.path.join(OUT, 'space-hoops-mark.png'), optimize=True)
    to_image(mark).save(os.path.join(WORK, 'cut-mark.png'))
    # favicons: transparent, filling the square (a 32 has no room for margins)
    to_image(square(flat, 512, 0.96)).save(os.path.join(OUT, 'space-hoops-mark-flat.png'), optimize=True)
    to_image(square(flat, 32, 1.0)).save(os.path.join(OUT, 'favicon.png'), optimize=True)
    to_image(square(flat, 192, 0.98)).save(os.path.join(OUT, 'favicon-192.png'), optimize=True)
    # apple touch icon: on the navy, not transparent; iOS rounds the corners itself
    over(square(mark, 180, 0.84), NAVY).save(os.path.join(OUT, 'apple-touch-icon.png'), optimize=True)
    # og: the lockup over the bay, darkened so the logo reads
    W, H = 1200, 630
    shot = Image.open(os.path.join(ROOT, 'art/review/shots/pl-default.jpg')).convert('RGB')
    s = W / shot.width
    shot = shot.resize((W, round(shot.height * s)), Image.LANCZOS)
    top = round(shot.height * 0.06)              # the window and the hoop, not the floor
    bg = np.asarray(shot.crop((0, top, W, top + H)), np.float32)
    yy, xx = np.mgrid[0:H, 0:W]
    vign = 1.0 - 0.35 * np.clip(((xx - W / 2) / (W * 0.62)) ** 2 + ((yy - H / 2) / (H * 0.7)) ** 2, 0, 1)
    bg = bg * 0.45 * vign[..., None] + np.asarray(NAVY, np.float32) * 0.18
    art = fit(logo, round(W * 0.70), round(H * 0.70))
    y, x = (H - art.shape[0]) // 2, (W - art.shape[1]) // 2
    # a soft dark pool under the logo, so it lifts off the scene
    pool = np.zeros((H, W), np.float32)
    pool[y:y + art.shape[0], x:x + art.shape[1]] = art[..., 3] / 255.0
    pool = np.asarray(Image.fromarray((pool * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(28)), np.float32) / 255.0
    bg = bg * (1 - 0.55 * pool[..., None])
    a = art[..., 3:] / 255.0
    region = bg[y:y + art.shape[0], x:x + art.shape[1]]
    bg[y:y + art.shape[0], x:x + art.shape[1]] = art[..., :3] * a + region * (1 - a)
    Image.fromarray(bg.round().clip(0, 255).astype(np.uint8)).save(os.path.join(OUT, 'og.jpg'), quality=88, optimize=True, progressive=True)
    # checks: the lockup at 100% and shrunk, over dark, light and the bay; the icons at their sizes
    chk = Image.new('RGB', (2100, 1300), (54, 57, 64))
    crop = big[:, :]
    cx, cy = round(big.shape[1] * 0.18), round(big.shape[0] * 0.55)
    zoom = big[cy - 200:cy + 200, cx - 350:cx + 350]
    chk.paste(over(zoom, (24, 26, 32)), (20, 20)); chk.paste(over(zoom, (236, 232, 222)), (760, 20))
    y = 440
    for wpx in (480, 200, 120):
        sm = fit(logo, wpx, wpx)
        for k, bgc in enumerate([(24, 26, 32), (236, 232, 222), None]):
            base = backdrop(sm.shape[1] + 20, sm.shape[0] + 20) * 0.7 if bgc is None else np.full((sm.shape[0] + 20, sm.shape[1] + 20, 3), bgc, np.float32)
            a = sm[..., 3:] / 255.0
            base[10:-10, 10:-10] = sm[..., :3] * a + base[10:-10, 10:-10] * (1 - a)
            chk.paste(Image.fromarray(base.round().clip(0, 255).astype(np.uint8)), (20 + k * 500, y))
        y += sm.shape[0] + 40
    x = 20
    for f in ('space-hoops-mark.png', 'space-hoops-mark-flat.png', 'favicon-192.png', 'apple-touch-icon.png', 'favicon.png'):
        im = Image.open(os.path.join(OUT, f)).convert('RGBA')
        for bgc in ((24, 26, 32), (236, 232, 222)):
            tile = Image.new('RGB', (im.width + 16, im.height + 16), bgc); tile.paste(im, (8, 8), im)
            if im.width > 300: tile = tile.resize((tile.width // 2, tile.height // 2), Image.LANCZOS)
            chk.paste(tile, (x, 1300 - tile.height - 20)); x += tile.width + 12
    # the 32 favicon blown up 8x, nearest, to see every pixel
    f32 = Image.open(os.path.join(OUT, 'favicon.png')).convert('RGBA')
    t = Image.new('RGB', (32, 32), (236, 232, 222)); t.paste(f32, (0, 0), f32)
    chk.paste(t.resize((256, 256), Image.NEAREST), (2100 - 276, 1300 - 276))
    chk.save(os.path.join(WORK, 'check-ship.jpg'), quality=90)
    for f in sorted(os.listdir(OUT)):
        im = Image.open(os.path.join(OUT, f))
        print(f'{f}: {im.width}x{im.height} {im.mode} {os.path.getsize(os.path.join(OUT, f)) // 1024} KB')
    print(os.path.join(WORK, 'check-ship.jpg'))


if cmd == 'sheet': sheet()
elif cmd == 'ship': ship(sys.argv[3], sys.argv[4], sys.argv[5])
else: raise SystemExit(__doc__)
