# Lay review pictures side by side:  python3 tools/dev/sheet.py out.jpg cols width a.jpg b.jpg ...
import sys
from PIL import Image
out, cols, w = sys.argv[1], int(sys.argv[2]), int(sys.argv[3]); ims = [Image.open(p) for p in sys.argv[4:]]
h = int(w * ims[0].size[1] / ims[0].size[0]); rows = (len(ims) + cols - 1) // cols
sheet = Image.new('RGB', (w * cols, h * rows))
for i, im in enumerate(ims): sheet.paste(im.convert('RGB').resize((w, h)), ((i % cols) * w, (i // cols) * h))
sheet.save(out, quality=88)
