// Scenery too rich to model by script (a cluster of ice crystals, say): a picture of it -> a model -> a piece the game
// can afford. Each has a folder of working files, art/props/<id>.
//
//   node tools/props.mjs <id> concept   art/props/<id>/concept.png   (GPT Image, paid: the thing alone on plain grey)
//   node tools/props.mjs <id> model     art/props/<id>/model.glb     (Tripo H3.5 from that one picture, paid)
//   node tools/props.mjs <id> finish    art/props/<id>/piece.glb     (Blender, tools/blender/prop.py: stood on the
//                                       ground at its real height and thinned to its budget of triangles, with how
//                                       thick it is and how much sky it sees written into every corner) and
//                                       public/assets/props/<id>_c.webp, <id>_n.webp (its paint and its fine relief)
//
// A level's own script then sets copies of piece.glb where it wants them (tools/blender/levels/ice.py does), and the
// level's module gives them their look. A step whose output is already on disk is skipped unless --force is given.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { ROOT, falImage, falRun, falUpload, fetchTo } from './lib/fal.mjs';

const BLENDER = process.env.BLENDER || '/Applications/Blender.app/Contents/MacOS/Blender';

/** How every piece is drawn so a model can be made of it: alone, whole, evenly lit, and painted in flat honest colours. */
const DRAWN = `One single object, whole and centred with a clear margin all round it, alone on a perfectly plain flat mid-grey background. Seen from a three-quarter view a little above eye level. Soft, even, shadowless studio light from every side: no cast shadow, no ground plane, no rim light, no glow, no light coming from inside anything. Every surface is solid and matte: nothing transparent, nothing see-through, no reflections, no sparkles, no mist, no falling snow, no loose floating bits. Stylised 3D art for a video game in the manner of a carefully hand-sculpted scenery asset: bold, readable, chunky shapes with crisp planes and clean bevelled edges, rich but tidy surface detail. No text, no labels, no border.`;
/** And what all the ice here is made of, so the three belong together and the game can tell ice from frost, snow and rock by colour alone. */
const ICE = `The ice is glacier ice painted one strong, even, saturated cyan-blue all over its faces, a little deeper blue in its grooves, with hard flat facets that meet in sharp straight edges like cut gemstone. White frost and small caps of snow sit only on its tips and upper edges. The rock is dark neutral slate-grey with no blue in it; the snow is clean white.`;

// A piece may carry its own `paint` sentence, used in place of the shared ICE paragraph (rock, wood and cloth pieces).
const SLATE = `The rock is dark neutral slate-grey with no blue in it; the snow is clean white; the rime is off-white.`;

const PIECES = {
  'ice-spikes': {
    tall: 4.6, tris: 7000,
    words: `A great cluster of ice crystals bursting out of a mound of snow-covered rock. Eight or nine tall, straight, sharp six-sided crystal spikes of very different heights and thicknesses fan upward and outward from the middle of the mound, each at its own angle: the tallest stands near the middle and leans a little, two more reach out wide to either side, shorter ones fill the gaps. Dozens of small sharp crystal points crowd round their feet like a collar. The mound is low and wide: rough blocks of dark rock almost buried under soft heaped snow, with snow packed into the hollows between the crystals. The cluster is about as tall as it is wide.`,
  },
  'ice-fang': {
    tall: 6.2, tris: 5000,
    words: `One huge leaning fang of glacier ice: a single massive blade, about three times as tall as it is wide, thick at the foot and tapering to a sharp broken point, tilted well off upright as if it had been thrust up through the ground. Long straight flutes and ridges run up its length, and a few flat fracture faces cut across it. Four or five much smaller blades of the same ice stand and lean round its foot at different angles. Frost and a row of short icicles hang along its upper edge and under its overhanging side. It rises from a small heap of snow with a few dark rocks showing.`,
  },
  'ice-shards': {
    tall: 1.5, tris: 3500,
    words: `A low heap of broken glacier ice, much wider than it is tall: six or seven thick angular slabs and long splinters of ice lying tilted and tumbled across each other, half sunk in a drift of snow. The largest slab is propped up at a low angle on another; two long splinters point upward out of the heap; small sharp chips lie scattered between them. Every piece is thick, with flat faces and sharp broken edges. Snow is drifted up against the slabs on one side and lies in a thin layer on their upper faces; one or two dark rocks show at the edge of the heap.`,
  },
  'rock-boulders': {
    tall: 2.4, tris: 3500, paint: SLATE,
    words: `A group of four big mountain boulders standing together on a patch of snow. The largest, a little taller than a man, has split clean in two from top to bottom along a straight frost crack, its halves leaning a hand's width apart; a second boulder leans against it; two smaller ones sit at their feet with a few broken chunks. The rock is angular and blocky, with flat cleaved faces, edges chipped here and there, and fine lines of strata. Thick soft caps of snow lie on every top and fill the cracks and hollows, and snow is drifted up against one side of the group; one side of each boulder is frosted with rime.`,
  },
  'rock-scree': {
    tall: 0.8, tris: 2200, paint: SLATE,
    words: `A low, wide scatter of broken mountain rock, far wider than it is tall: a dozen angular slabs and chunks, from the size of a loaf of bread to the size of a table, lying tilted where they fell and half buried in a windblown drift of snow. A few slabs overlap; the largest lies nearly flat with snow on its top; small sharp chips lie between them. The snow drift is smooth and rounded, heaped higher on one side.`,
  },
  'cairn-standard': {
    tall: 5.0, tris: 4500,
    paint: `The stones are dark neutral slate-grey; the wood is weathered grey-brown; the rope is tan; each pennant is one flat colour; the snow is clean white.`,
    words: `A tall mountain cairn carrying a standard. A broad cone of rough flat stones stacked dry, a little taller than a man; rising from its top a thick weathered wooden pole twice as tall again, bound to the stones with heavy rope. Near the top of the pole a short crossbar carries three long cloth pennants hanging straight down, one deep blue, one white, one faded orange-red, stiff and heavy with frost, their lower ends cut into broad tattered points; each pennant is one thick solid sculpted shape. The pole is topped with a pair of short curved pale-blue horns lashed on with rope. Snow lies thick on the cairn's ledges, on the crossbar and along the tops of the pennants.`,
  },
  'waystone': {
    tall: 3.2, tris: 3500, paint: SLATE,
    words: `An ancient standing stone carved as the head of a yeti, leaning a little and sunk to the chin in a drift of snow. It is one tall block of rock, about twice the height of a man, cut in a bold, blocky, primitive style: a heavy overhanging brow, deep-set eye hollows, a broad flat nose, a wide straight mouth with two blunt fangs rising from the lower jaw, and two short stubby horns on top. The carving is very old: its edges are rounded and chipped, a long crack runs down one cheek, and the surface is pitted. Snow caps the head and the brow and lies in the hollows; rime frosts one side.`,
  },
  'icicle-ledge': {
    tall: 3.2, tris: 4000,
    words: `An overhanging shelf of rock hung with a curtain of icicles. A thick slab of layered rock juts out from a rough rock base like a small natural porch, about as tall as two men. From the whole front lip of the slab hangs a dense row of long, thick icicles of different lengths, the longest reaching nearly to the ground and joining a low mound of smooth ice at the foot. Thick snow lies heaped on top of the slab and is drifted round the base.`,
  },
  'spear-rack': {
    tall: 1.9, tris: 3500,
    paint: `The timber is weathered brown; the rope and cord are tan; the stone spearheads are dark slate-grey; the fur is off-white; the snow is clean white.`,
    words: `A hunter's weapon rack standing in the snow: a sturdy frame of two forked timber posts and two crossbars lashed together with thick rope, as tall as a man. Leaning in it side by side are four old spears with thick wooden shafts and broad chipped stone heads bound on with cord, one of them broken short. A round shield of hide stretched on a wooden rim, painted with a simple blue zigzag, leans against one post, and a heavy shaggy white fur is thrown over one end of the top bar. Snow lies along the top bar, on the fur and on the shield's rim, and is heaped round the feet of the posts.`,
  },
};

const [id, cmd, ...rest] = process.argv.slice(2);
const piece = PIECES[id];
if (!piece) { console.log(`usage: node tools/props.mjs <id> concept|model|finish   (pieces: ${Object.keys(PIECES).join(', ')})`); process.exit(1); }
const force = rest.includes('--force');
const WORK = join(ROOT, 'art', 'props', id), OUT = join(ROOT, 'public', 'assets', 'props');

async function concept() {
  const file = join(WORK, 'concept.png');
  if (!force && existsSync(file)) { console.log(`exists art/props/${id}/concept.png (skipped)`); return; }
  await mkdir(WORK, { recursive: true });
  await falImage(`${piece.words}\n\n${piece.paint ?? ICE}\n\n${DRAWN}`, file, { size: 'square_hd', note: `${id} concept` });
  console.log(`saved art/props/${id}/concept.png`);
}

async function model() {
  const file = join(WORK, 'model.glb');
  if (!force && existsSync(file)) { console.log(`exists art/props/${id}/model.glb (skipped)`); return; }
  const image_url = await falUpload(join(WORK, 'concept.png'));
  // (what it is expected to cost is a guess: the ledger's other Tripo rows are for four pictures at once)
  const made = await falRun('tripo3d/h3.5/image-to-3d', { image_url, pbr: true, texture: true, texture_quality: 'detailed', geometry_quality: 'detailed', face_limit: 40000 }, { usd: 0.65, note: `${id} model` });
  await fetchTo(made.model_mesh.url, file);
  await writeFile(join(WORK, 'result.json'), JSON.stringify(made, null, 2));
  console.log(`saved art/props/${id}/model.glb`);
}

async function finish() {
  const out = execFileSync(BLENDER, ['-b', '--factory-startup', '--python', join(ROOT, 'tools/blender/prop.py'), '--', join(WORK, 'model.glb'), WORK, '--tall', String(piece.tall), '--tris', String(piece.tris)], { encoding: 'utf8', maxBuffer: 1 << 26 });
  console.log(out.split('\n').filter((l) => /^\[|Error|error/.test(l)).join('\n'));
  await mkdir(OUT, { recursive: true });
  // its paint at a size a phone can hold; its fine relief smaller still (the facets themselves are in the model)
  await sharp(join(WORK, 'c.png')).removeAlpha().resize(1024, 1024).webp({ quality: 86 }).toFile(join(OUT, `${id}_c.webp`));
  if (existsSync(join(WORK, 'n.png'))) await sharp(join(WORK, 'n.png')).removeAlpha().resize(512, 512).webp({ quality: 92 }).toFile(join(OUT, `${id}_n.webp`));
  else await sharp({ create: { width: 4, height: 4, channels: 3, background: { r: 128, g: 128, b: 255 } } }).webp({ lossless: true }).toFile(join(OUT, `${id}_n.webp`));
  console.log(`saved public/assets/props/${id}_c.webp, ${id}_n.webp`);
}

if (cmd === 'concept') await concept();
else if (cmd === 'model') await model();
else if (cmd === 'finish') await finish();
else { console.log('commands: concept, model, finish'); process.exit(1); }
