// The surfaces things are made of: asphalt, brick, bench wood, jersey mesh. Each begins as two pictures in
// art/surfaces/ (what it looks like, and how high each part of it stands) and leaves as three the game can wrap
// around anything: colour, the facing of every bump (a normal map), and one that says how shaded, how rough and how
// metallic each point is.
//
//   node tools/surfaces.mjs draw [name ...]    paid: draws the two pictures for a surface that has none yet
//   node tools/surfaces.mjs build [name ...]   free: art/surfaces/<name>.png + <name>_height.png -> public/assets/tex/<name>_{c,n,orm}.webp
//
// How a picture is made to repeat without a visible join: it is laid over a copy of itself slid half way along, and the
// two are mixed so that each one's join falls where only the other shows; once across, then once down.
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { ROOT, falImage, falUpload } from './lib/fal.mjs';

const SRC = join(ROOT, 'art', 'surfaces'), OUT = join(ROOT, 'public', 'assets', 'tex');
const N = 1024;

// what each is, in words (for drawing it), and how it takes the light: how deep its relief reads, how rough it is and
// how much that varies with its relief, and whether it is metal
const SURFACES = {
  asphalt: { relief: 2.4, rough: 0.9, vary: 0.1, metal: 0, words: 'an old neutral mid-grey asphalt blacktop surface seen close: fine even aggregate of small stones bound in tar, slightly worn smooth, a few hairline cracks and tiny pits, faint dust. Even neutral grey all over, no paint, no lines, no stains, no oil.' },
  sidewalk: { relief: 1.8, rough: 0.86, vary: 0.1, metal: 0, words: 'pale warm-grey poured concrete paving slabs, large squares with narrow dark expansion joints, a broom-finished surface, small chips, faint stains and a little dirt and moss in the joints.' },
  block: { relief: 2.2, rough: 0.84, vary: 0.1, metal: 0, words: 'a wall of concrete cinder blocks laid in regular running-bond courses, painted an even pale off-white, the paint a little chipped and scuffed at the block edges, recessed mortar joints, fine pitted texture. Even pale colour all over.' },
  brick: { relief: 2.6, rough: 0.86, vary: 0.1, metal: 0, words: 'a wall of warm red-brown clay bricks in regular running bond with pale recessed mortar joints, slightly uneven colour from brick to brick, weathered and a little chipped.' },
  planks: { relief: 2.0, rough: 0.66, vary: 0.2, metal: 0, words: 'weathered honey-brown wooden bench planks running left to right, sun-bleached, with visible grain, knots, small splits, narrow dark gaps between the boards and a few bolt heads.' },
  steel: { relief: 0.9, rough: 0.46, vary: 0.3, metal: 0.8, words: 'old galvanised grey painted steel plate, dull and slightly brushed, with scratches, chipped paint and blooms and streaks of orange-brown rust around the chips.' },
  padding: { relief: 1.2, rough: 0.52, vary: 0.16, metal: 0, words: 'worn deep red vinyl gym padding seen close: a fine leather-like grain, soft creases, scuff marks and faint cracks. Even red all over, no seams, no stitching.' },
  board: { relief: 0.8, rough: 0.42, vary: 0.25, metal: 0, words: 'an old basketball backboard surface: off-white painted plywood, the paint weathered, with fine cracks, chips showing grey primer, scuffs, ball marks and faint rust-coloured stains. Even off-white all over, no lines, no markings.' },
  grass: { relief: 2.2, rough: 0.9, vary: 0.06, metal: 0, words: 'a short mown lawn seen from straight above: dense green grass blades of slightly varied greens, a few yellowed blades and tiny clover leaves.' },
  ballskin: { relief: 2.0, rough: 0.58, vary: 0.18, metal: 0, words: 'the pebbled composite leather surface of a basketball seen very close: an even field of small round raised pebbles, warm orange-brown, slightly worn and dusty. Even colour all over, no lines, no seams, no logos.' },
  jersey: { relief: 1.6, rough: 0.78, vary: 0.1, metal: 0, words: 'athletic basketball jersey mesh fabric seen close: an even knit with a regular grid of tiny round perforations, neutral light grey, soft matte threads. Even neutral grey all over.' },
  terry: { relief: 2.0, rough: 0.95, vary: 0.04, metal: 0, words: 'thick terry-cloth sweatband towelling seen close: dense fuzzy cotton loops, neutral light grey, soft and matte. Even neutral grey all over.' },
  canvas: { relief: 1.6, rough: 0.86, vary: 0.08, metal: 0, words: 'heavy sneaker canvas seen close: a tight plain basket weave of thick cotton threads, neutral off-white, with a little fuzz and dust. Even colour all over.' },
  felt: { relief: 1.4, rough: 0.97, vary: 0.03, metal: 0, words: 'needle-felted wool seen close: a dense matted surface of fine curly fibres, neutral mid grey, soft and matte, with tiny tufts. Even neutral grey all over.' },
  flagstone: { relief: 2.0, rough: 0.62, vary: 0.2, metal: 0, words: 'a terrace floor of large dark blue-grey slate flagstones of varied rectangular sizes fitted closely together like old castle paving, narrow recessed joints packed with pale frost, the stone faces slightly cleft and worn smooth with a few hairline cracks. Even cool slate grey all over, no snow, no moss, no puddles.' },
  hewn: { relief: 2.2, rough: 0.88, vary: 0.1, metal: 0, words: 'the face of one hand-hewn grey granite building stone seen close: a rough chiselled surface with shallow tool marks, small chips and pits, faint cool mottling and a few pale mineral flecks. Even cool mid grey all over, no joints, no mortar, no separate blocks, no moss.' },
  crag: { relief: 2.6, rough: 0.9, vary: 0.08, metal: 0, words: 'the face of a dark alpine cliff seen close and flat-on: fractured blue-grey gneiss broken into angular blocks and ledges, with sharp vertical and diagonal fissures, rough cleft faces, a few thin pale mineral veins and fine lines of frost caught in the cracks. Even dark cool grey all over, no snow patches, no ice, no moss, no lichen, no sky.' },
  drift: { relief: 1.5, rough: 0.9, vary: 0.05, metal: 0, words: 'wind-packed snow seen from straight above: a smooth field of fine cold white snow sculpted by the wind into low rippled ridges all running the same way from left to right, with soft scalloped lee edges, a faint crust and tiny grains. Even cold white all over with only the gentlest pale blue-grey shading in the hollows, no footprints, no tracks, no rocks, no dirt, no twigs.' },
  deckplate: { relief: 0.8, rough: 0.42, vary: 0.3, metal: 0.85, words: 'one continuous sheet of dark gunmetal steel floor plate seen close, as on the cargo deck of a ship: dull blue-grey steel worn by years of boots and wheels, fine directional scratches, light scuffs, a few shallow dings, some duller patches and a faint oily sheen in others, tiny specks of rust. Even dark grey all over, no seams, no joints, no rivets, no bolts, no edges.' },
  paintpanel: { relief: 0.7, rough: 0.55, vary: 0.2, metal: 0.1, words: 'one continuous steel wall panel painted eggshell cream, seen close: thick old enamel paint with a slight orange-peel texture, small chips and scratches here and there showing grey primer and bare steel, a few small rust blooms around the chips, faint scuffs and hand grime. Even pale cream all over, no seams, no rivets, no panel lines, no edges.' },
  treadplate: { relief: 2.2, rough: 0.45, vary: 0.3, metal: 0.85, words: 'steel diamond tread plate (checker plate) seen from straight above: a perfectly regular fine grid of small raised elongated lozenges in alternating directions, about thirty lozenges across, on a flat dark grey steel sheet, the tops of the lozenges worn brighter, a little dirt in the flats, a few scratches. Even dark grey all over, no seams, no edges, no bolts.' },
  galvanised: { relief: 0.5, rough: 0.38, vary: 0.2, metal: 0.9, words: 'one continuous sheet of galvanised steel seen close, as on a ventilation duct: pale grey zinc showing the large crystalline spangle pattern of hot-dip galvanising, slightly dulled, with faint water staining and a few fine scratches. Even pale grey all over, no seams, no rivets, no folds, no edges.' },
  clay: { relief: 1.1, rough: 0.7, vary: 0.14, metal: 0, words: 'smooth matte modelling clay seen close, neutral light grey: very fine grain, faint fingerprints and the slightest brushed tool marks. Even neutral grey all over, almost featureless.' },
};
// Bay 07's material library (src/levels/station-materials.ts) adds sand-cast metal as a surface, and four masks: wear
// drawn as shapes alone, one picture each, which `build wear` packs into the channels of one picture (r: chips, g:
// scratches, b: runs and drips, a: grime). `build matdetail` packs the small reliefs the library lays under its
// materials: r the cast metal's, g orange peel, b a moulding's stipple, a a metal's fine grain (the last three made here).
SURFACES.castmetal = { relief: 2.4, rough: 0.62, vary: 0.2, metal: 0.9, words: 'the face of a rough sand-cast iron fitting seen close: an even pebbly skin of tiny rounded grains and pits left by the casting sand, dark matte grey iron with a faint bluish sheen on the high grains. Even dark grey all over, no seams, no edges, no letters, no rust.' };
const MASK = 'A seamless tileable greyscale mask texture, perfectly flat and square-on, pure black background, flat with no lighting, no shading, no perspective, no objects, no text, uniform coverage edge to edge: ';
const MASKS = {
  'wear-chips': 'scattered chipped-paint flakes in white: irregular jagged flakes with sharp broken edges, of many sizes from tiny specks to a few larger flakes as wide as a thumbnail, gathered in loose drifts and clusters with a few lone specks, most of the area left empty black. Each flake solid white with a thin soft grey rim.',
  'wear-scratches': 'fine scratches in white and grey: many thin straight and gently curving hairline scratches of different lengths crossing in all directions, a few long bright ones, many short faint ones, some in small parallel bundles, most of the area left empty black.',
  'wear-runs': 'vertical streaks and runs in white and grey, like water stains and trickles running straight down a wall: thin trickles and wider faint streaks, each starting from a small blot and fading as it runs down, of many different lengths, a few ending in a small drop, all running straight down, most of the area left empty black.',
  'wear-grime': 'soft cloudy grime in greys from black to white: smudges, blotches and faint stains of many sizes with fine speckle in them, evenly spread over the whole picture with no single large shape, like dirt on a surface, middle grey on average.',
};
const LOOK = 'Seamless tileable texture, perfectly flat-on top-down orthographic photograph, flat even shadowless lighting, uniform coverage edge to edge, no objects, no perspective, no vignette, no text, no letters, no markings: ';
const HEIGHT = 'Turn this texture into its height map: a greyscale displacement map with exactly the same layout and the same features in the same places. White is raised, black is recessed: joints, seams, cracks, pits and gaps are dark; raised plates, stones, rivets and ridges are light. No lighting, no shadows, no colour, smooth clean gradients.';

async function draw(name) {
  const s = SURFACES[name], colour = join(SRC, `${name}.png`), height = join(SRC, `${name}_height.png`);
  await mkdir(SRC, { recursive: true });
  if (!existsSync(colour)) await falImage(LOOK + s.words, colour, { note: name });
  if (!existsSync(height)) await falImage(HEIGHT, height, { refs: [await falUpload(colour)], note: `${name} height` });
}

/** A picture as numbers 0..1, `ch` to a point, N by N. */
async function load(file, ch) {
  let img = sharp(file).removeAlpha().resize(N, N, { kernel: 'lanczos3' });
  if (ch === 1) img = img.greyscale();
  const raw = await img.raw().toBuffer(), out = new Float32Array(N * N * ch);
  for (let i = 0; i < out.length; i++) out[i] = raw[i] / 255;
  return out;
}

const ramp = (t) => { const x = Math.min(1, Math.max(0, t)); return x * x * (3 - 2 * x); };
/** how much of the picture itself shows at this place along a side (none at either end, all of it through the middle) */
const SHOW = Float32Array.from({ length: N }, (_, i) => ramp(Math.min(i, N - 1 - i) / (N * 0.22)));

/** Mix a picture with itself slid half way along one side, so that it meets itself across that side. */
function meet(src, ch, down) {
  const out = new Float32Array(src.length), mean = new Float64Array(ch), half = N >> 1;
  for (let i = 0; i < src.length; i++) mean[i % ch] += src[i];
  for (let c = 0; c < ch; c++) mean[c] /= N * N;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const w = SHOW[down ? y : x], k = 1 / Math.hypot(w, 1 - w);            // (two things mixed half and half would lose their contrast)
    const a = (y * N + x) * ch, b = ((down ? (y + half) % N : y) * N + (down ? x : (x + half) % N)) * ch;
    for (let c = 0; c < ch; c++) out[a + c] = mean[c] + (w * (src[a + c] - mean[c]) + (1 - w) * (src[b + c] - mean[c])) * k;
  }
  return out;
}
const repeat = (src, ch) => meet(meet(src, ch, false), ch, true);

/** A picture's broad light and dark (nothing finer than an eighth of it), found by averaging blocks and joining them smoothly round the edges. */
function broad(src, ch, cells = 8) {
  const size = N / cells, grid = new Float64Array(cells * cells * ch), out = new Float32Array(src.length);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) for (let c = 0; c < ch; c++) grid[(((y / size) | 0) * cells + ((x / size) | 0)) * ch + c] += src[(y * N + x) * ch + c];
  for (let i = 0; i < grid.length; i++) grid[i] /= size * size;
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const fx = x / size - 0.5, fy = y / size - 0.5, x0 = Math.floor(fx), y0 = Math.floor(fy), tx = ramp(fx - x0), ty = ramp(fy - y0);
    const g = (i, j, c) => grid[((((j % cells) + cells) % cells) * cells + (((i % cells) + cells) % cells)) * ch + c];
    for (let c = 0; c < ch; c++) out[(y * N + x) * ch + c] = (g(x0, y0, c) * (1 - tx) + g(x0 + 1, y0, c) * tx) * (1 - ty) + (g(x0, y0 + 1, c) * (1 - tx) + g(x0 + 1, y0 + 1, c) * tx) * ty;
  }
  return out;
}

/** A blur that goes round the edges: each point the average of those within `r` of it, across then down, twice. */
function blur(src, r) {
  let a = src, b = new Float32Array(src.length);
  for (let pass = 0; pass < 4; pass++) {
    const down = pass & 1;
    for (let j = 0; j < N; j++) {
      let sum = 0;
      for (let k = -r; k <= r; k++) sum += a[down ? (((k + N) % N) * N + j) : (j * N + ((k + N) % N))];
      for (let i = 0; i < N; i++) {
        b[down ? i * N + j : j * N + i] = sum / (2 * r + 1);
        const add = (i + r + 1) % N, drop = (i - r + N) % N;
        sum += a[down ? add * N + j : j * N + add] - a[down ? drop * N + j : j * N + drop];
      }
    }
    [a, b] = [b, a === src ? new Float32Array(src.length) : a];
  }
  return a;
}

async function build(name) {
  const s = SURFACES[name], colourFile = join(SRC, `${name}.png`), heightFile = join(SRC, `${name}_height.png`);
  if (!existsSync(colourFile) || !existsSync(heightFile)) { console.log(`${name}: no pictures in art/surfaces (node tools/surfaces.mjs draw ${name})`); return; }
  let colour = repeat(await load(colourFile, 3), 3), height = repeat(await load(heightFile, 1), 1);
  // even out the colour's broad patches: seen forty times across a court, a darker corner becomes a pattern
  const patch = broad(colour, 3), mean = [0, 0, 0];
  for (let i = 0; i < patch.length; i++) mean[i % 3] += patch[i] / (N * N);
  for (let i = 0; i < colour.length; i++) colour[i] = Math.min(1, Math.max(0, colour[i] - (patch[i] - mean[i % 3]) * 0.75));
  // the relief: what the height picture says, a little of the colour's own fine grain, and no broad slope
  const fine = new Float32Array(N * N);
  for (let i = 0; i < N * N; i++) fine[i] = 0.2126 * colour[i * 3] + 0.7152 * colour[i * 3 + 1] + 0.0722 * colour[i * 3 + 2];
  const fineSoft = blur(fine, 3), slope = broad(height, 1, 4);
  for (let i = 0; i < N * N; i++) height[i] = height[i] - slope[i] + 0.5 + (fine[i] - fineSoft[i]) * 0.35;
  const smooth = blur(height, 1), wide = blur(height, 9);

  const c8 = Buffer.alloc(N * N * 3), n8 = Buffer.alloc(N * N * 3), o8 = Buffer.alloc(N * N * 3);
  const at = (x, y) => smooth[((y + N) % N) * N + ((x + N) % N)];
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const i = y * N + x;
    for (let c = 0; c < 3; c++) c8[i * 3 + c] = Math.round(colour[i * 3 + c] * 255);
    // which way each point faces (x to the right, y up the picture, z out of it)
    const dx = (at(x + 1, y) - at(x - 1, y)) * s.relief * 4, dy = (at(x, y + 1) - at(x, y - 1)) * s.relief * 4, l = Math.hypot(dx, dy, 1);
    n8[i * 3] = Math.round((-dx / l * 0.5 + 0.5) * 255); n8[i * 3 + 1] = Math.round((dy / l * 0.5 + 0.5) * 255); n8[i * 3 + 2] = Math.round((1 / l * 0.5 + 0.5) * 255);
    // a hollow sees less sky; what stands proud is worn smoother
    const pit = Math.max(0, wide[i] - height[i]), proud = height[i] - wide[i];
    o8[i * 3] = Math.round(Math.min(1, Math.max(0, 1 - pit * 2.6)) * 255);
    o8[i * 3 + 1] = Math.round(Math.min(1, Math.max(0.04, s.rough - proud * s.vary * 4)) * 255);
    o8[i * 3 + 2] = Math.round(s.metal * 255);
  }
  await mkdir(OUT, { recursive: true });
  const raw = { raw: { width: N, height: N, channels: 3 } };
  await sharp(c8, raw).webp({ quality: 90 }).toFile(join(OUT, `${name}_c.webp`));
  await sharp(n8, raw).webp({ quality: 92, smartSubsample: false }).toFile(join(OUT, `${name}_n.webp`));
  await sharp(o8, raw).webp({ quality: 88 }).toFile(join(OUT, `${name}_orm.webp`));
  console.log(`built ${name}`);
}

// ---- the material library's masks and reliefs ----
async function drawMask(name) {
  const file = join(SRC, `${name}.png`);
  await mkdir(SRC, { recursive: true });
  if (!existsSync(file)) await falImage(MASK + MASKS[name], file, { note: name });
}
/** Stretch a channel so its darkest hundredth is 0 and its brightest hundredth 1. */
function stretch(a, lo = 0.01, hi = 0.99) {
  const s = Float32Array.from(a).sort(), a0 = s[Math.floor(lo * (s.length - 1))], a1 = s[Math.floor(hi * (s.length - 1))];
  return a.map((v) => Math.min(1, Math.max(0, (v - a0) / Math.max(1e-4, a1 - a0))));
}
/** A seeded chance, so a rebuild makes the same reliefs. */
function chance(seed) { let s = seed >>> 0; return () => { s = (s * 1664525 + 1013904223) >>> 0; return s / 4294967296; }; }
/** Half the size, each texel the average of four (it still repeats without a join). */
function halve(a, ch, n) {
  const h = n >> 1, out = new Float32Array(h * h * ch);
  for (let y = 0; y < h; y++) for (let x = 0; x < h; x++) for (let c = 0; c < ch; c++) {
    const at = (i, j) => a[((y * 2 + j) * n + (x * 2 + i)) * ch + c];
    out[(y * h + x) * ch + c] = (at(0, 0) + at(1, 0) + at(0, 1) + at(1, 1)) / 4;
  }
  return out;
}
async function packed(file, chans, size) {
  let a = new Float32Array(N * N * 4);
  for (let i = 0; i < N * N; i++) for (let c = 0; c < 4; c++) a[i * 4 + c] = chans[c][i];
  let n = N;
  while (n > size) { a = halve(a, 4, n); n >>= 1; }
  const b = Buffer.alloc(n * n * 4);
  for (let i = 0; i < b.length; i++) b[i] = Math.round(Math.min(1, Math.max(0, a[i])) * 255);
  await sharp(b, { raw: { width: n, height: n, channels: 4 } }).webp({ quality: 92, alphaQuality: 100, smartSubsample: false }).toFile(join(OUT, file));
  console.log(`built ${file} (${n})`);
}
/** The wear masks, as fields a threshold can grow from: chips soft round their cores, so a lower threshold widens each into a halo. */
async function buildWear() {
  const get = async (n) => { const f = join(SRC, `${n}.png`); if (!existsSync(f)) throw new Error(`no ${f} (node tools/surfaces.mjs draw ${n})`); return repeat(await load(f, 1), 1); };
  const chips = await get('wear-chips'), scr = await get('wear-scratches'), runs = await get('wear-runs'), grime = await get('wear-grime');
  const c1 = stretch(chips, 0.5, 0.995), cs = blur(c1, 2), cw = blur(c1, 7);
  const r = stretch(cs.map((v, i) => Math.max(c1[i], cs[i] * 0.85, cw[i] * 0.6)));
  const g = stretch(scr, 0.4, 0.998), b = stretch(runs, 0.3, 0.995), a = stretch(grime);
  await packed('wear_m.webp', [r, g, b, a], 1024);
}
/** The small reliefs: cast metal's from its picture, the rest made here. */
async function buildDetail() {
  const f = join(SRC, 'castmetal_height.png');
  if (!existsSync(f)) throw new Error('no castmetal_height.png (node tools/surfaces.mjs draw castmetal)');
  const cast0 = repeat(await load(f, 1), 1), slope = broad(cast0, 1, 8), cast = stretch(cast0.map((v, i) => v - slope[i]));
  const rnd = chance(7), noise = () => Float32Array.from({ length: N * N }, () => rnd());
  const n1 = noise(), n2 = noise(), n3 = noise();
  const b9 = blur(n1, 9), b4 = blur(n1, 4), peel = stretch(b9.map((v, i) => v + 0.45 * b4[i]));
  const s1 = blur(n2, 1), s3 = blur(n2, 3), stip = stretch(s1.map((v, i) => v - s3[i] * 0.9));
  // fine grain: short straight lines every way over a faint noise
  const grain = blur(n3, 1).map((v) => (v - 0.5) * 0.6 + 0.5);
  for (let k = 0; k < 9000; k++) {
    const x0 = rnd() * N, y0 = rnd() * N, ang = rnd() * Math.PI, len = 6 + rnd() * rnd() * 90, v = (rnd() < 0.5 ? -1 : 1) * (0.15 + 0.35 * rnd());
    for (let t = 0; t < len; t++) {
      const x = Math.floor(x0 + Math.cos(ang) * t) & (N - 1), y = Math.floor(y0 + Math.sin(ang) * t) & (N - 1);
      grain[y * N + x] += v * (1 - t / len * 0.5);
    }
  }
  await packed('matdetail.webp', [cast, peel, stip, stretch(blur(grain, 0).map((v) => v))], 512);
}

const [cmd, ...names] = process.argv.slice(2);
const list = names.length ? names : Object.keys(SURFACES);
const PACKS = { wear: buildWear, matdetail: buildDetail };
for (const n of list) if (!SURFACES[n] && !MASKS[n] && !(cmd === 'build' && PACKS[n])) { console.log(`no surface called ${n}; there are: ${[...Object.keys(SURFACES), ...Object.keys(MASKS), ...Object.keys(PACKS)].join(', ')}`); process.exit(1); }
if (cmd === 'draw') for (const n of list) await (MASKS[n] ? drawMask(n) : draw(n));
else if (cmd === 'build') for (const n of list) await (PACKS[n] ? PACKS[n]() : build(n));
else { console.log('commands: draw [name ...], build [name ...]'); process.exit(1); }
