// What is outside Bay 07's window: the pictures the station arm and the shuttle are dressed in. Three repeating
// surfaces (white thermal blanket in panels, solar cells, gold foil) and one sheet of stencilled markings, each drawn
// once by Nano Banana 3 into art/outside/, then made into what the game reads, in public/assets/props/:
//   outside-hull.webp    the blanket, repeating (rgb: its colour, as a near-white the vertex colour tints)
//   outside-cells.webp   the solar cells, repeating
//   outside-foil.webp    the gold foil's crinkle, repeating (grey: the paint and the light take the colour)
//   outside-marks.webp   the markings, cut off their magenta and packed into one atlas (colour and alpha); where each
//                        one is goes to tools/blender/outside-marks.json for tools/blender/stationprops.py
//
//   node tools/outside.mjs draw [name ...]   paid ($0.20 a picture): draws those that are missing (--again: draws again)
//   node tools/outside.mjs build             free: art/outside/*.png -> public/assets/props/outside-*.webp
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { ROOT, falBanana } from './lib/fal.mjs';

const SRC = join(ROOT, 'art', 'outside'), OUT = join(ROOT, 'public', 'assets', 'props');

const FLAT = 'A seamless repeating texture swatch, photographed perfectly flat-on, orthographic, no perspective, flat even shadowless lighting, uniform coverage edge to edge, no objects, no vignette, no frame, no text, no letters, no numbers, no logos: ';
const PICTURES = {
  hull: {
    aspect: '1:1', side: 1024, seam: false,
    prompt: FLAT + 'the exterior skin of a crewed orbital space station module, covered in off-white beta-cloth thermal insulation blankets. A regular grid of rectangular quilted blanket panels, four across and four down, all the same size, separated by straight narrow stitched seams; the seams also run exactly along all four outer edges of the picture, so the picture repeats without a join. Each panel has a few small square tie-down buttons and faint quilting stitch lines; a couple of panels carry a small grey square access plate or a pair of handrail sockets. Very slightly soiled and creased, a gentle sheen. Even bright off-white all over, neutral, no colour cast, no strong shadows.',
  },
  cells: {
    aspect: '1:1', side: 1024, seam: false,
    prompt: FLAT + 'a section of a spacecraft solar array wing seen straight on: deep blue-black monocrystalline solar cells in a precise regular grid, eight across and eight down, every cell the same size with slightly clipped corners, a fine pattern of thin silver contact fingers across each cell and two thin silver busbars along it, narrow pale grey gaps between the cells, and the gaps also run exactly along all four outer edges of the picture so it repeats without a join. Faint violet and teal interference sheen across some cells. Even and dark overall.',
  },
  foil: {
    aspect: '1:1', side: 512, seam: true,
    prompt: FLAT + 'crinkled metallised insulation foil as wrapped round spacecraft equipment, seen close: a continuous sheet of thin reflective foil covered all over in small irregular creases, wrinkles and facets that catch the light, no folds of the whole sheet, no tape, no seams. Neutral silver-grey in colour (no gold, no tint), with lighter and darker facets evenly spread, even overall.',
  },
  marks: {
    aspect: '4:3', side: 0, seam: false,
    prompt: `A sheet of twelve separate exterior markings for a space station and a cargo shuttle, as painted with stencils on their hulls, laid out in a neat grid of four columns and three rows. Every item is drawn perfectly flat and front-on, as flat printed artwork ready to be cut out: orthographic, no perspective, no tilt, no shadow, no glare, no surface behind it, not a photograph and not a mock-up. Every item has crisp clean outer edges and sits whole inside its cell; the items do not touch one another and there are wide even gaps of plain background between them. The background is one perfectly flat, uniform, pure magenta (#FF00FF) with nothing else on it: no grid lines, no labels, no captions. The style is 1970s and 1980s spaceflight hardware livery: bold condensed sans-serif and stencil lettering, flat inks in black, signal orange, red and white, very slightly weathered, all lettering sharp and spelled exactly as written here with no other words added. There is no magenta, pink or purple anywhere inside the items themselves.

Row 1, left to right:
1. The numerals "07" in huge black stencil lettering.
2. The code "B-7" in black stencil lettering.
3. The numerals "12" in signal orange stencil lettering.
4. The word "DOCK 2" in black stencil lettering with a thin black rule under it.

Row 2, left to right:
5. A round docking target: concentric black and white rings with a black cross through the middle.
6. A round grapple fixture target: a white circle divided into quarters, two quarters black and two white, with a thin black outer ring.
7. A long horizontal band of diagonal red and white hazard stripes, much wider than tall.
8. A long horizontal band of diagonal black and signal orange hazard stripes, much wider than tall.

Row 3, left to right:
9. The words "NO STEP" in small black lettering above a thin black line.
10. A bold signal orange arrow pointing right, with the words "HATCH OPEN" in black beside its tail.
11. A white rectangle with a black border, wider than tall, holding the words "FREIGHT 7" in black.
12. A row of three thin horizontal stripes, red, white and black, much wider than tall, like a livery cheat line.`,
  },
};

async function draw(name, again) {
  const p = PICTURES[name], file = join(SRC, `${name}.png`);
  await mkdir(SRC, { recursive: true });
  if (existsSync(file) && !again) return;
  await falBanana(p.prompt, file, { aspect: p.aspect, note: `outside ${name}` });
}

/** A repeating picture: squared, and (with `seam`) laid over a copy of itself slid half way, mixed so neither join shows. */
async function tile(name) {
  const p = PICTURES[name], N = p.side;
  const { data } = await sharp(join(SRC, `${name}.png`)).removeAlpha().resize(N, N, { fit: 'cover', kernel: 'lanczos3' }).raw().toBuffer({ resolveWithObject: true });
  let px = new Float32Array(data);
  if (p.seam) {
    // across, then down: the copy slid half way shows near the picture's edges, the original in its middle
    for (const axis of [0, 1]) {
      const out = new Float32Array(px.length);
      for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
        const t = axis === 0 ? x : y, w = Math.min(1, Math.abs(t - N / 2) / (N / 2)) ** 2;
        const sx = axis === 0 ? (x + N / 2) % N : x, sy = axis === 1 ? (y + N / 2) % N : y;
        for (let c = 0; c < 3; c++) out[(y * N + x) * 3 + c] = px[(y * N + x) * 3 + c] * (1 - w) + px[(sy * N + sx) * 3 + c] * w;
      }
      px = out;
    }
  }
  await sharp(Buffer.from(Uint8ClampedArray.from(px)), { raw: { width: N, height: N, channels: 3 } }).webp({ quality: 88 }).toFile(join(OUT, `outside-${name}.webp`));
  console.log(`outside-${name}.webp  ${N} x ${N}`);
}

const [cmd, ...rest] = process.argv.slice(2);
const again = rest.includes('--again'), names = rest.filter((a) => !a.startsWith('--'));
if (cmd === 'draw') {
  for (const n of names.length ? names : Object.keys(PICTURES)) await draw(n, again);
} else if (cmd === 'build') {
  for (const n of ['hull', 'cells', 'foil']) if (existsSync(join(SRC, `${n}.png`))) await tile(n);
  if (existsSync(join(SRC, 'marks.png'))) execFileSync('python3', [join(ROOT, 'tools', 'outside.py'), ROOT], { stdio: 'inherit' });
} else {
  console.log('node tools/outside.mjs draw [name ...] [--again] | build');
}
