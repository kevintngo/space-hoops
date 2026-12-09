// Scenery too rich to model by script (a cluster of ice crystals, say): a picture of it -> a model -> a piece the game
// can afford. Each has a folder of working files, art/props/<id>.
//
//   node tools/props.mjs <id> concept   art/props/<id>/concept.png   (GPT Image, paid: the thing alone on plain grey)
//   node tools/props.mjs <id> model     art/props/<id>/model.glb     (Tripo H3.5 from that one picture, paid)
//   node tools/props.mjs <id> finish    tools/blender/props/<id>.glb (Blender, tools/blender/prop.py: stood on the
//                                       ground at its real height and thinned to its budget of triangles, with how
//                                       thick it is and how much sky it sees written into every corner) and
//                                       public/assets/props/<id>_c.webp, <id>_n.webp (its paint and its fine relief)
//
// A level's own script then sets copies of piece.glb where it wants them (tools/blender/levels/ice.py does), and the
// level's module gives them their look. A step whose output is already on disk is skipped unless --force is given.
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { copyFile, mkdir, writeFile } from 'node:fs/promises';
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

/** What drifts round the space court is made of two things, so the game can tell rock from what grows in it by colour alone (and light the second). */
const VOID = `The rock is dark neutral charcoal-grey stone with no colour in it at all, a little paler along its sharp edges. The crystals are painted one strong, even, fully saturated magenta-pink all over their faces, with hard flat facets that meet in sharp straight edges like cut gemstone. The mineral veins are painted one strong, even, fully saturated cyan. Nothing glows and nothing is lit from inside: the colours are flat paint.`;

/** What the freight station's gear is made of: painted metal in a few bold colours, worn honestly, nothing lit. */
const BAY = `Everything is painted metal in flat, matte, strong plain colours, chipped to bare grey steel along its edges and corners, with a little rust in the seams. Anything meant to be a lamp, a beacon or a screen is painted one flat even colour and does not glow.`;

const PIECES = {
  'cargo-container-a': {
    tall: 2.0, tris: 2500,
    paint: `${BAY} The container is painted signal orange, the diagonal bands cream, the checker squares black and cream, the locking bars and hinges dark grey steel.`,
    words: `A short freight container standing on the ground, about one and a half times as long as it is tall and a little less wide than it is tall, a chunky slightly toy-like box. Its long sides are deep corrugated steel with strong vertical ribs. At one end are two tall doors meeting in the middle, crossed by four vertical locking bars with handles and heavy hinges. Each of its eight corners has a heavy block-shaped corner casting with an oval hole. One broad diagonal band runs across each long side from a lower corner to the opposite upper corner, and a row of square checkers runs along the top edge of each long side, in the bold decorative manner of a 1970s science-fiction paperback cover.`,
  },
  'cargo-container-b': {
    tall: 2.0, tris: 2500,
    paint: `${BAY} The container is painted deep teal green, the band round its middle hazard yellow, the corner castings cream, the shutter the same teal with dark grey steel slats at its foot, the hinges and bars dark grey steel.`,
    words: `A short freight container standing on the ground, about one and a half times as long as it is tall and a little less wide than it is tall, a chunky slightly toy-like box. One long side is a big roll-up shutter of horizontal slats in a steel frame, with a handle at its foot; the other sides are deep corrugated steel with strong vertical ribs. At one end are two tall doors crossed by vertical locking bars. Each of its eight corners has a heavy block-shaped corner casting with an oval hole. A broad horizontal band runs all the way round the middle of the container.`,
  },
  'cargo-crates': {
    tall: 1.6, tris: 4500,
    paint: `${BAY} The pallet is dark grey steel; the lower hard case olive drab, the upper one eggshell cream, their latches and corners dark steel; one drum signal orange, two drums blue-grey; the hose and the webbing straps black, the buckles bare steel.`,
    words: `A strapped load of freight on a low steel pallet, a little wider than it is tall. On one side of the pallet two big ribbed hard cases are stacked, the lower one larger, each a chunky box with rounded corners, raised ribs, a handle on each end and heavy latches. Beside them stand three steel drums close together, each with two rolled rims round its middle and a lid with a bung. A thick coil of heavy hose lies on top of the upper case. Broad webbing straps with chunky ratchet buckles pass over the cases and round the drums and hook to the pallet's edge.`,
  },
  'cargo-loader': {
    tall: 1.7, tris: 6500,
    paint: `${BAY} The body is safety yellow, the tyres black rubber with dark grey hubs, the fork arms and the roll cage dark grey steel, the bumpers yellow with bold black chevrons, the big round front lamp flat pale cyan, the beacon on top flat red, the hook bare steel.`,
    words: `A squat, friendly cargo-handling robot tug, about as long as it is tall, with no driver and no seat. Its body is one chunky rounded box sitting on four fat deep-treaded tyres in big wheel arches. Two short thick fork arms stick out low at the front. A sturdy roll cage of thick tubes arches over the top of the body. Thick bumpers run across the front and back. In the middle of its front is one big round lamp in a deep rim, like a single eye, and on top of the roll cage sits one small round beacon. A heavy towing hook sticks out of the back. Bolted panels, vents and grab handles on its sides.`,
  },
  'scorer-console': {
    tall: 1.35, tris: 4500,
    paint: `${BAY} The console and its cabinet are eggshell cream with one broad signal-orange stripe along the front edge of the desk; the monitor cases are cream, their screens flat saturated amber; the push-button caps amber, red and cream; the toggle switches bare steel; the dial face cream with a black needle; the telephone handset black; the grille dark grey.`,
    words: `A chunky 1970s control desk, about one and a half times as wide as it is tall. A bolted steel cabinet base with a ventilation grille in its front carries a sloped console top. On the back of the console stand two boxy deep CRT monitors side by side, their screens slightly curved. On the sloped face are rows of big square push-buttons, a bank of toggle switches and one round analogue dial. A telephone handset with a coiled cord rests in a cradle fixed to one side of the desk.`,
  },
  'hydro-rack': {
    tall: 2.4, tris: 6500,
    paint: `${BAY} The shelving frame is dark grey steel; the trays white; the leaves strong leaf green in a few shades, some lettuces yellow-green; the lamp bars flat pale violet-pink; the water tank pale blue-grey; the pump and pipes bare steel.`,
    words: `An industrial hydroponics rack, taller than a man and about one and a half times as long as it is tall but shallow from front to back. A steel shelving frame with four corner posts holds three tiers of long white trays, each overflowing with dense leafy green plants: round lettuces, bushy herbs, and a few trailing vines hanging over the front edges. Under each shelf hangs one long flat lamp bar. At one end of the rack stands a small water tank with a pump, and thin feed pipes run from it to each tray. The leaves are thick, solid sculpted clumps, not thin sheets.`,
  },
  'station-arm': {
    tall: 14, tris: 8000,
    paint: `The hull panels are pale grey-white with dark panel lines, with a few patches of gold foil; the solar panels are dark blue with a fine pale grid; the truss and boom are mid grey; the dish is pale grey; the portholes are dark. Everything is matte; nothing glows.`,
    words: `A section of a space station seen whole, floating free in the middle of the picture with nothing under it, against plain grey with no stars, no planet, no moon and nothing else at all. Two fat cylindrical modules joined end to end by a narrower docking collar; a short square lattice truss running straight on out of one end in the same line; one round dish antenna on a stubby boom on the side of a module. Across the far end of the truss, at right angles to the modules, runs a cross-beam, and from it two pairs of long broad flat rectangular solar-panel wings stretch out to either side, each wing about as long as the two modules together and a quarter as wide, all four lying in one flat plane, so the whole station is shaped like a letter T. A few small round portholes along the modules. The solar wings are thick solid slabs, not thin sheets.`,
  },
  'team-bench': {
    tall: 1.0, tris: 4000,
    paint: `${BAY} The seat cushions are worn orange with cream piping, their shells and the skid dark grey steel; the towel white; the water bottles pale blue-grey with white caps; the first-aid case cream with one plain red square on its lid.`,
    words: `A players' bench made from three bucket seats salvaged from a spacecraft, bolted side by side on a low steel skid, about three times as wide as it is tall. Each seat is a chunky moulded shell with a thick padded cushion and a low padded back with piping round its edges. A folded towel hangs over the back of one seat. On the end of the skid beside the seats stand two squat water bottles and a small hard first-aid case with a handle.`,
  },
  'ball-rack': {
    tall: 1.25, tris: 4500,
    paint: `${BAY} The frame is hazard yellow, chipped to bare steel; the castors black rubber; the balls plain orange with black seam lines; the clipboard brown with a cream sheet and a steel clip.`,
    words: `A welded steel ball cart on four small castors, about one and a half times as wide as it is tall and shallow from front to back. Its frame of thick square tubes holds eight basketballs in two rows of four, one row above the other, each ball resting on a pair of rails. Each ball is a plain sphere with black seam lines. A push handle rises at one end, and a clipboard hangs from a hook on that end.`,
  },
  'vending-unit': {
    tall: 2.0, tris: 4000,
    paint: `${BAY} The cabinet is muted teal, its front panel eggshell cream; the display panel at the top flat saturated amber; the selector buttons cream, amber and red; the coin slot, grille and feet dark grey steel; the delivery hatch dark grey.`,
    words: `A chunky 1970s drinks dispenser: a tall boxy cabinet with well rounded corners, about twice as tall as it is wide, standing on four bolted feet. Its front panel carries a big square display panel at the top, below it a single column of six fat square selector buttons beside a coin slot, and at the bottom a deep square delivery hatch with a flap. A ventilation grille is set into one side. Bolts round the edges of the panels.`,
  },
  'suit-locker': {
    tall: 2.3, tris: 6500,
    paint: `${BAY} The locker frame is graphite grey with a hazard-yellow top rail; the pressure suits cream-white with orange shoulder stripes and dark grey joints and gloves; the helmets cream-white with dark smoky visors painted flat; the boots dark grey; the oxygen backpack cream with orange; the hoses black.`,
    words: `An open steel locker bay for vacuum suits, taller than a man and about one and a half times as wide as it is tall, three stalls side by side with no doors, shallow from front to back. In each of two stalls hangs one bulky pressure suit on a hook, arms hanging down, its chunky boots standing on the floor of the stall below it, and a round helmet with a visor sitting on the shelf above it. The third stall holds a boxy oxygen backpack on its shelf and coils of thick hose hanging on pegs. A heavy top rail runs across the whole bay. The suits are thick solid sculpted shapes, close against the back of their stalls.`,
  },
  'gas-cylinders': {
    tall: 1.8, tris: 4000,
    paint: `${BAY} The cradle is dark grey steel; the cylinders two orange, two blue-grey and one cream, their valve caps bare steel, the gauges cream-faced with steel rims; the hoses and hose reel black and dark grey; the chain bare steel.`,
    words: `A rack of five tall gas cylinders standing upright in a row, close together, in a low steel cradle with a back frame, about as wide as it is tall. Each cylinder is a tall round-shouldered bottle with a valve cap on top and one small round gauge. Thick hoses curve from the valves to a hose reel bolted on one end of the cradle. A heavy chain stretches across the front of the cylinders at half their height.`,
  },
  'generator': {
    tall: 2.2, tris: 6500,
    paint: `${BAY} The machine is graphite grey with one broad signal-orange band round the drum; the skid has yellow-and-black hazard stripes round its base; the indicator lamps flat amber and flat red; the gauges cream-faced; the fan cage and pipes bare steel; the cables black and red.`,
    words: `A big station machinery unit on a heavy steel skid, about one and a half times as long as it is tall. Its main part is a fat horizontal drum housing with deep cooling fins round it. On one end is a big round fan behind a grille cage. On one long side stands a boxy control cabinet with a row of square indicator lamps and two round gauges. Thick pipes with flanges and a bundle of cables rise out of the top and bend away. A lifting eye stands on each top corner of the frame.`,
  },
  'ref-drone': {
    tall: 0.6, tris: 3500,
    paint: `${BAY} The body is cream-white with an orange stripe round its middle; the lens flat pale cyan in a dark grey rim; the fan ducts and arms dark grey with cream rims; the aerial and feet dark grey.`,
    words: `A small friendly hovering camera drone seen whole, floating free in the middle of the picture with nothing under it. Its body is a rounded chunky box, a little wider than it is tall, with one big round camera lens in its front like a single eye. Two stubby round ducted fans sit either side on short thick arms, their ducts facing up. A tiny aerial sticks up from the top, and two small feet are folded underneath. Toy-like, with soft rounded corners.`,
  },
  'cargo-shuttle': {
    tall: 6, tris: 6000,
    paint: `${BAY} The hull is cream-white with one broad signal-orange stripe along each side and a band of black and cream checker squares round the tail; the cockpit windows flat dark grey; the engine nozzles and skids dark grey steel.`,
    words: `A small boxy cargo shuttle seen whole, floating free in the middle of the picture with nothing under it, against plain grey with no stars, no planet, no moon and nothing else at all. A stubby blunt-nosed hull about three times as long as it is tall, chunky and toy-like, with a row of cockpit windows across the nose, one big square cargo door in each side, four fat round engine nozzles at the back, short stabiliser fins at the tail, and landing skids folded up underneath.`,
  },
  'asteroid-crystal': {
    tall: 7.0, tris: 6500, paint: VOID,
    words: `A drifting asteroid seen whole, floating free in the middle of the picture with nothing under it: one great lump of rock, roughly potato-shaped and about one and a half times as wide as it is tall, its surface broken into big angular facets, blunt ledges and a few shallow round craters with raised rims. Out of its top and one side bursts a cluster of about ten big six-sided crystal spikes of different lengths, fanning outward at different angles, the longest a third as long as the asteroid is wide; small sharp crystal points crowd round their feet. A second, smaller cluster of crystals grows out of a hollow low on the other side. Thin straight cracks run across the rock away from the clusters, each filled with a narrow mineral vein.`,
  },
  'asteroid-rock': {
    tall: 5.0, tris: 3000, paint: VOID,
    words: `A drifting asteroid seen whole, floating free in the middle of the picture with nothing under it: one solid lump of rock, lumpy and a little longer than it is tall, like a rough potato with one end broken off flat. Its surface is broken into big chunky angular facets and blunt ridges, with five or six round impact craters of different sizes, each with a raised rim, and a few deep straight cracks. Two or three narrow mineral veins run along the cracks. There are no crystals on it.`,
  },
  'asteroid-slab': {
    tall: 4.0, tris: 3000, paint: VOID,
    words: `A drifting shard of a shattered asteroid, floating free in the middle of the picture with nothing under it: one long thick splinter of rock, about three times as long as it is thick, lying at a slant. One long face is sheared off clean and flat, with fine straight strata lines across it; its other faces are rough and lumpy, with two small round craters. One end is broken into jagged steps. A row of seven or eight small six-sided crystals of different heights grows along one edge of the flat face, and one narrow mineral vein runs the whole length of that face.`,
  },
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
  // the finished shape goes where the level scripts look for it (and where it is kept: art/ is working files only)
  await mkdir(join(ROOT, 'tools', 'blender', 'props'), { recursive: true });
  await copyFile(join(WORK, 'piece.glb'), join(ROOT, 'tools', 'blender', 'props', `${id}.glb`));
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
