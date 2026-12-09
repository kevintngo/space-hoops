# Cut the screens' art (made by tools/uiart.mjs into art/ui/) down for the game: public/assets/ui/.
#   python3 tools/uiart.py
# gunmetal: a 256 px tile of the brushed grain, centred on mid grey, to be laid over the meter's housing ('overlay').
from pathlib import Path
from PIL import Image, ImageOps, ImageStat

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'public' / 'assets' / 'ui'
OUT.mkdir(parents=True, exist_ok=True)

src = Image.open(ROOT / 'art' / 'ui' / 'gunmetal.png').convert('L')
w, h = src.size
tile = src.crop((w // 2 - 384, h // 2 - 384, w // 2 + 384, h // 2 + 384)).resize((256, 256), Image.LANCZOS)
tile = ImageOps.autocontrast(tile, cutoff=1)
mean = ImageStat.Stat(tile).mean[0]
tile = tile.point(lambda v: max(0, min(255, round(128 + (v - mean) * 0.9))))
tile.save(OUT / 'gunmetal.webp', 'WEBP', quality=88)
print('gunmetal.webp', tile.size, (OUT / 'gunmetal.webp').stat().st_size, 'bytes')
