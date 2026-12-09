// Team emblems: a rival's head as a flat sports-team mark, to be painted on his court's floor the way a centre-court
// logo is. Drawn by Nano Banana 3 from words and one picture of our own, the rival's concept, on flat magenta so the
// background can be keyed out (white fur has to survive the keying, which is why the background is not white).
//
//   node tools/emblem.mjs <name> draw      art/emblems/<name>/candidate-1.png, -2.png, -3.png   (three different ideas,
//                                          drawn at once; each costs money. One already on disk is skipped unless
//                                          --force is given; --only 2 redraws just that one)
//   node tools/emblem.mjs <name> cut <n>   public/assets/tex/emblem-<name>.webp   (candidate n with its background keyed
//                                          out: 1024 x 1024, straight alpha, the emblem centred and filling 92% of it)
//   node tools/emblem.mjs <name> sheet     art/review/shots/<sheet>   (the candidates side by side, keyed, on dark grey)
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { ROOT, falBanana, falUpload } from './lib/fal.mjs';

const TEX = join(ROOT, 'public', 'assets', 'tex');
const SHOTS = join(ROOT, 'art', 'review', 'shots');
/** The texture's side in pixels, and how much of it the emblem's box fills. */
const SIZE = 1024, FILL = 0.92;

const mark = (e, idea) => `The picture shows a character design, seen from the front and from the back: ${e.who} Design the emblem of a sports team whose mascot is this character: a bold mark of his HEAD only (no body, no shoulders, no clothes), of the kind a professional basketball team paints in the middle of its court, but an original design that does not resemble the logo of any existing team. He is fierce and proud, and must be recognisable as this same character. ${idea}

Drawn as flat vector art: big simple shapes, a thick clean outline of even weight, and solid fills. Only these colours: ${e.colours}. No gradients, no shading, no soft highlights, no texture, no fine strands of fur, no drop shadow, no glow, no bevel, nothing 3D. Simple enough to read clearly when printed the size of a coin.

Absolutely no text anywhere: no letters, no words, no initials, no numbers, no wordmark, no banner or ribbon, no signature. No ball.

The background is one perfectly flat pure magenta (#ff00ff) filling the whole square from edge to edge: no gradient, no vignette, no shadow under the emblem, no frame. The emblem stands upright in the middle, whole, with a clear empty margin of magenta on every side, and there is no magenta, pink or purple anywhere inside the emblem itself.`;

const EMBLEMS = {
  yeti: {
    ref: join(ROOT, 'art', 'concept', 'fantasy', 'rival-yeti.png'),
    sheet: 'frost2-logo-candidates.jpg',
    who: 'a yeti. He has thick white fur in big chunky tufts, a pale ice-blue leathery face and ears, a heavy brow under bushy white eyebrows, small fierce pale-blue eyes, a broad flat nose, a wide mouth with two blunt fangs standing up from the lower jaw, a full white beard, and two small curved ice-blue horns.',
    colours: 'pure white, pale ice blue, a mid glacier blue, and deep navy for the outline, with at most one small accent of warm orange',
    // three ideas that are meant to differ: a roundel, a shield, and no enclosure at all
    ideas: [
      'The head seen exactly from the front and symmetrical, glowering from under the brow, the mouth shut in a hard grin with the two fangs showing, set in a roundel: a disc of mid glacier blue inside a plain thick navy ring, with one thin white line between ring and disc. The horns and the top tufts of fur break out over the ring at the top, and the beard over it at the bottom. The ring is plain and empty: nothing is written or drawn in it.',
      'The head in three-quarter view, turned towards the right of the picture, snarling with the mouth open so that the two lower fangs stand out, the fur swept back in sharp angular tufts as if by wind, set on a shield: a simple shield with a pointed foot, mid glacier blue with a thick navy border and one thin orange line just inside the border. The head is large and overlaps the edge of the shield at the top and at both sides.',
      'The head alone, with no ring, shield or other enclosure: seen from the front with the chin lowered, glaring up from under the brow, the fur drawn as a few big jagged tufts like shards of ice. Directly behind it rise three sharp angular mountain peaks, the middle one the tallest, in mid glacier blue with white snow caps, so that the head and the peaks make one compact shape with a single thick navy outline round the whole of it.',
    ],
  },
};

const [name, cmd, ...rest] = process.argv.slice(2);
const e = EMBLEMS[name];
if (!e || !['draw', 'cut', 'sheet'].includes(cmd)) { console.log(`usage: node tools/emblem.mjs <${Object.keys(EMBLEMS).join('|')}> draw [--only n] [--force] | cut <n> | sheet`); process.exit(1); }
const force = rest.includes('--force');
const flag = (f) => { const i = rest.indexOf(f); return i >= 0 ? rest[i + 1] : undefined; };
const WORK = join(ROOT, 'art', 'emblems', name);
const candidate = (n) => join(WORK, `candidate-${n}.png`);
const numbers = e.ideas.map((_, i) => i + 1);

async function draw() {
  const only = flag('--only');
  if (only && !numbers.includes(Number(only))) throw new Error(`--only takes one of ${numbers.join(', ')}`);
  const todo = numbers.filter((n) => (only ? n === Number(only) : force || !existsSync(candidate(n))));
  for (const n of numbers) if (!only && !todo.includes(n)) console.log(`exists candidate-${n}.png (skipped)`);
  if (!todo.length) return;
  if (!existsSync(e.ref)) throw new Error(`missing ${e.ref}`);
  const ref = await falUpload(e.ref);
  const results = await Promise.allSettled(todo.map((n) => falBanana(mark(e, e.ideas[n - 1]), candidate(n), { refs: [ref], aspect: '1:1', note: `emblem ${name} ${n}` })));
  for (const [i, r] of results.entries()) console.log(r.status === 'fulfilled' ? `drew candidate-${todo[i]}.png` : `failed candidate-${todo[i]}: ${String(r.reason).slice(0, 300)}`);
}

/** A candidate with its background keyed out: straight (not premultiplied) RGBA, at the size it was drawn. */
async function keyed(file) {
  const { data, info } = await sharp(file).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height, N = W * H;
  // the background is whatever colour the picture's outer frame is: the middle value of each channel there
  const frame = [[], [], []];
  for (let y = 0; y < H; y += 2) for (let x = 0; x < W; x += 2) {
    if (x >= 8 && x < W - 8 && y >= 8 && y < H - 8) continue;
    for (let c = 0; c < 3; c++) frame[c].push(data[(y * W + x) * 3 + c]);
  }
  const K = frame.map((v) => v.sort((a, b) => a - b)[v.length >> 1]);
  // How magenta a colour is: its red and blue both above its green. That is full on the background and nothing on white,
  // blue, navy or orange; and on an edge pixel, which is a blend of the two, it says how much of the blend is background.
  const full = Math.min(K[0], K[2]) - K[1];
  if (full < 100) throw new Error(`the background is not magenta (it is rgb ${K.join(' ')})`);
  const t = new Float32Array(N);
  for (let i = 0; i < N; i++) t[i] = (Math.min(data[i * 3], data[i * 3 + 2]) - data[i * 3 + 1]) / full;
  // only a pixel within a few steps of the background can be an edge: whatever lies deeper is emblem, whatever its colour
  const R = Math.max(2, Math.round(W / 512)), row = new Uint8Array(N), near = new Uint8Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let on = 0; for (let k = Math.max(0, x - R); k <= Math.min(W - 1, x + R) && !on; k++) if (t[y * W + k] > 0.5) on = 1; row[y * W + x] = on; }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let on = 0; for (let k = Math.max(0, y - R); k <= Math.min(H - 1, y + R) && !on; k++) on = row[k * W + x]; near[y * W + x] = on; }
  // (the ramp from clear to solid is pulled in a little at both ends, so that an uneven background still keys out whole;
  // and the picture's outermost pixels are always clear: the generator can leave a line of another shade along an edge)
  const out = Buffer.alloc(N * 4), sure = new Uint8Array(N);
  let edge = [];
  for (let i = 0; i < N; i++) {
    const x = i % W, y = (i - x) / W;
    if (x < R || y < R || x >= W - R || y >= H - R) continue;
    const a = near[i] ? Math.min(1, Math.max(0, (0.9 - t[i]) / 0.8)) : 1;
    out[i * 4 + 3] = Math.round(a * 255);
    // sure: a pixel wholly of the emblem, whose colour can be trusted
    if (!near[i] || t[i] <= 0) { sure[i] = 1; out[i * 4] = data[i * 3]; out[i * 4 + 1] = data[i * 3 + 1]; out[i * 4 + 2] = data[i * 3 + 2]; }
    else if (out[i * 4 + 3] > 0) edge.push(i);
  }
  // Despill: an edge pixel keeps how solid it is and takes its colour from the emblem beside it (the art is flat, so that
  // is the colour it would have had), working inwards-out a ring at a time. Nothing of the background is left on it.
  for (let pass = 0; pass < 8 && edge.length; pass++) {
    const got = [], left = [];
    for (const i of edge) {
      const x = i % W, y = (i - x) / W;
      let r = 0, g = 0, b = 0, n = 0;
      for (let v = Math.max(0, y - 1); v <= Math.min(H - 1, y + 1); v++) for (let u = Math.max(0, x - 1); u <= Math.min(W - 1, x + 1); u++) {
        const j = v * W + u;
        if (sure[j]) { r += out[j * 4]; g += out[j * 4 + 1]; b += out[j * 4 + 2]; n++; }
      }
      if (n) got.push(i, r / n, g / n, b / n); else left.push(i);
    }
    for (let k = 0; k < got.length; k += 4) { const i = got[k]; sure[i] = 1; out[i * 4] = Math.round(got[k + 1]); out[i * 4 + 1] = Math.round(got[k + 2]); out[i * 4 + 2] = Math.round(got[k + 3]); }
    edge = left;
  }
  // (a speck with no emblem beside it: take the background out of its blend, and what magenta is left out of that)
  for (const i of edge) {
    const a = out[i * 4 + 3] / 255, c = [0, 1, 2].map((k) => Math.min(255, Math.max(0, (data[i * 3 + k] - (1 - a) * K[k]) / a)));
    const over = Math.max(0, Math.min(c[0], c[2]) - c[1]);
    out[i * 4] = Math.round(c[0] - over); out[i * 4 + 1] = Math.round(c[1]); out[i * 4 + 2] = Math.round(c[2] - over);
  }
  return { rgba: out, W, H };
}

/** The first and last places along a row of counts that hold more than a speck. */
const span = (counts) => { let a = 0, b = counts.length - 1; while (a < b && counts[a] < 3) a++; while (b > a && counts[b] < 3) b--; return [a, b + 1]; };
const box = (rgba, W, H) => {
  const cols = new Uint32Array(W), rows = new Uint32Array(H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (rgba[(y * W + x) * 4 + 3] > 127) { cols[x]++; rows[y]++; }
  return [...span(cols), ...span(rows)];
};

/** A candidate keyed, its emblem set in the middle of a clear square `size` across and filling FILL of it: straight RGBA. */
async function framed(file, size) {
  const { rgba, W, H } = await keyed(file);
  const [x0, x1, y0, y1] = box(rgba, W, H);
  if (Math.min(x0, y0, W - x1, H - y1) < 8) console.log('warning: the emblem runs off the edge of the picture');
  // the square is cut round it with the margin wanted, then brought to size whole
  // (sharp resizes with the colours weighted by alpha, so the clear pixels lend no colour to the edge)
  const side = Math.round(Math.max(x1 - x0, y1 - y0) / FILL), ox = Math.round((x0 + x1 - side) / 2), oy = Math.round((y0 + y1 - side) / 2);
  const square = Buffer.alloc(side * side * 4), from = Math.max(0, ox), to = Math.min(W, ox + side);
  for (let y = Math.max(0, oy); y < Math.min(H, oy + side); y++) rgba.copy(square, ((y - oy) * side + from - ox) * 4, (y * W + from) * 4, (y * W + to) * 4);
  return sharp(square, { raw: { width: side, height: side, channels: 4 } }).resize(size, size).raw().toBuffer();
}

async function cut(n) {
  if (!numbers.includes(n)) throw new Error(`cut takes a candidate's number: ${numbers.join(', ')}`);
  const px = await framed(candidate(n), SIZE);
  // The alpha is straight, so a renderer that blends neighbouring pixels (texture filtering, mipmaps) mixes in the colour
  // of the clear pixels beside the edge: give every clear or nearly clear pixel the colour of the nearest of the emblem's.
  const queue = new Int32Array(SIZE * SIZE), seen = new Uint8Array(SIZE * SIZE);
  let head = 0, tail = 0;
  for (let i = 0; i < SIZE * SIZE; i++) if (px[i * 4 + 3] >= 48) { seen[i] = 1; queue[tail++] = i; }
  while (head < tail) {
    const i = queue[head++], x = i % SIZE;
    for (const j of [x > 0 ? i - 1 : -1, x < SIZE - 1 ? i + 1 : -1, i - SIZE, i + SIZE]) {
      if (j < 0 || j >= SIZE * SIZE || seen[j]) continue;
      seen[j] = 1; queue[tail++] = j;
      px[j * 4] = px[i * 4]; px[j * 4 + 1] = px[i * 4 + 1]; px[j * 4 + 2] = px[i * 4 + 2];
    }
  }
  await mkdir(TEX, { recursive: true });
  // (the colour is packed as the other textures' is and the alpha kept exactly as keyed; exact: the clear pixels keep
  // the colour just given them. Lossless would be five times the size: the flat colours are not quite flat as drawn.)
  await sharp(px, { raw: { width: SIZE, height: SIZE, channels: 4 } }).webp({ quality: 90, alphaQuality: 100, smartSubsample: true, exact: true, effort: 6 }).toFile(join(TEX, `emblem-${name}.webp`));
  // what was made: where the emblem sits in the square, and its main colours (for whoever paints the floor round it)
  const [a0, a1, b0, b1] = box(px, SIZE, SIZE), bins = new Map();
  let solid = 0;
  for (let i = 0; i < SIZE * SIZE; i++) {
    if (px[i * 4 + 3] < 255) continue;
    const key = (px[i * 4] >> 3) << 10 | (px[i * 4 + 1] >> 3) << 5 | px[i * 4 + 2] >> 3, bin = bins.get(key) ?? [0, 0, 0, 0];
    bin[0]++; bin[1] += px[i * 4]; bin[2] += px[i * 4 + 1]; bin[3] += px[i * 4 + 2]; bins.set(key, bin); solid++;
  }
  // (near shades are counted with the commonest of them, which gives the colour its name)
  const colours = [];
  for (const [count, r, g, b] of [...bins.values()].sort((p, q) => q[0] - p[0])) {
    const c = [r / count, g / count, b / count], like = colours.find((k) => Math.hypot(k.c[0] - c[0], k.c[1] - c[1], k.c[2] - c[2]) < 40);
    if (like) like.count += count; else colours.push({ c, count });
  }
  const hex = (c) => '#' + c.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  console.log(`cut candidate-${n}.png to public/assets/tex/emblem-${name}.webp: ${SIZE} x ${SIZE}, the emblem ${a1 - a0} x ${b1 - b0} at ${a0}, ${b0}`);
  console.log('colours: ' + colours.filter((k) => k.count > solid * 0.01).sort((p, q) => q.count - p.count).map((k) => `${hex(k.c)} ${(k.count / solid * 100).toFixed(0)}%`).join(', '));
}

async function sheet() {
  const CELL = 700, GAP = 24, tiles = [];
  for (const n of numbers) {
    if (!existsSync(candidate(n))) { console.log(`no candidate-${n}.png: its place is left empty`); continue; }
    // keyed and set square as cut would set it, so each is seen on the grey as it would be on a floor and all at one size;
    // one that will not key is shown as it was drawn
    let tile;
    try { tile = sharp(await framed(candidate(n), CELL), { raw: { width: CELL, height: CELL, channels: 4 } }); }
    catch (err) { console.log(`candidate-${n}.png is shown unkeyed: ${err.message}`); tile = sharp(candidate(n)).resize(CELL, CELL, { fit: 'contain' }); }
    tiles.push({ input: await tile.png().toBuffer(), left: GAP + (n - 1) * (CELL + GAP), top: GAP });
  }
  await mkdir(SHOTS, { recursive: true });
  await sharp({ create: { width: numbers.length * (CELL + GAP) + GAP, height: CELL + 2 * GAP, channels: 3, background: '#2a2c30' } }).composite(tiles).jpeg({ quality: 90 }).toFile(join(SHOTS, e.sheet));
  console.log(`saved art/review/shots/${e.sheet}`);
}

if (cmd === 'draw') await draw();
else if (cmd === 'cut') await cut(Number(rest[0]));
else await sheet();
