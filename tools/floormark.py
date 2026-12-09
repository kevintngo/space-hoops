"""Coverage and edge distance of a white-on-black drawing: see tools/floormark.mjs."""
import sys
import numpy as np
from PIL import Image
from scipy import ndimage

src, out, W, H, R = sys.argv[1], sys.argv[2], int(sys.argv[3]), int(sys.argv[4]), float(sys.argv[5])
Image.MAX_IMAGE_PIXELS = None
big = Image.open(src).convert('L')
k = big.width // W
a = np.asarray(big, dtype=np.float32) / 255.0
inside = a > 0.5
d = ndimage.distance_transform_edt(inside) - ndimage.distance_transform_edt(~inside)     # big pixels; more inside
d = np.where(inside, d - 0.5, d + 0.5) / k                                               # texels of the small picture
cover = a.reshape(H, k, W, k).mean(axis=(1, 3))
dist = d.reshape(H, k, W, k).mean(axis=(1, 3))
rgb = np.zeros((H, W, 3), dtype=np.uint8)
rgb[..., 0] = np.clip(np.round(cover * 255), 0, 255)
rgb[..., 1] = np.clip(np.round((0.5 + dist / (2 * R)) * 255), 0, 255)
Image.fromarray(rgb).save(out, optimize=True)
print(f'{out}: {W}x{H}, covered {cover.mean() * 100:.1f}%')
