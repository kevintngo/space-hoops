// The cargo bay's garden: leaves, fruit skins, roots and plant tags for the hydroponic racks (tools/blender/stationprops.py,
// `hydro-rack`). Each sheet is one picture of many items on a flat key colour, made with Nano Banana 3; tools/plants.py keys
// the ground away, crops each item, and packs the ones named in tools/plants.json into one atlas and its normal map:
//   public/assets/props/garden.webp     colour and alpha (the cut)
//   public/assets/props/garden_n.webp   a normal map made from the colour (veins pressed in, a little crumple)
//   tools/blender/plants.json           where each item is in it, for stationprops.py
//
//   node tools/plants.mjs draw [sheet...]   make the sheets that are missing (art/plants/sheet-<id>.png); --again remakes
//   node tools/plants.mjs cut               cut every sheet into art/plants/cut/<id>-<nn>.png and a numbered contact sheet
//   node tools/plants.mjs pack              pack the atlas from tools/plants.json
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT, falBanana } from './lib/fal.mjs';

const OUT = join(ROOT, 'art/plants');

const style = (ground, banned) => `Every item is drawn flat and seen straight on from above, as a cut-out texture for a stylised 3D video game: clean hand-painted look, fresh saturated colours, smooth soft gradients, crisp clean silhouettes, gentle painted veins, soft shading only inside each item. Not a photograph: no photographic noise, grain, dirt, blemishes, holes or dew drops. No cast shadow, no drop shadow, no glare, no surface or table under the items. Every item lies straight and upright, whole inside the picture, its stalk end pointing straight down; the items do not touch or overlap one another and there are wide, even gaps of plain background between them. The background is one perfectly flat, uniform, pure ${ground} with nothing else on it: no grid lines, no labels, no numbers, no captions. There is no ${banned} anywhere inside the items themselves.`;

const SHEETS = {
  A: {
    aspect: '1:1',
    ground: 'magenta',
    prompt: `A sheet of sixteen separate leaves, flowers and roots from a hydroponic vegetable garden, laid out in a neat grid of four columns and four rows. ${style('magenta (#FF00FF)', 'magenta, pink or purple')}

Row 1, left to right:
1. A broad, round butterhead lettuce leaf, bright lime green, its edge softly ruffled and wavy, a pale cream-green midrib running up from the stalk with fine paler veins fanning out from it.
2. A second butterhead lettuce leaf, more oval and a deeper fresh green, its base pale yellow-green where it joined the heart, a softly wavy edge.
3. A loose-leaf lettuce leaf with a deeply frilled, crinkled, curly edge all round, light yellow-green, a pale flat midrib.
4. A long upright cos lettuce leaf, a rounded tip, mid green with a thick pale cream midrib and a slightly blistered surface.

Row 2, left to right:
5. A tomato plant's compound leaf: a central green stalk carrying three pairs of toothed, pointed oval leaflets and one larger leaflet at its tip, deep fresh green with paler veins.
6. A smaller tomato compound leaf, two pairs of toothed leaflets and one at the tip, a little lighter green.
7. A single sweet basil leaf: a smooth glossy bright emerald oval with a pointed tip, gently curved veins, on a short stalk.
8. A strawberry leaf: three rounded, coarsely serrated leaflets on one short stalk, rich green, deeply creased veins.

Row 3, left to right:
9. A sprig of flat-leaf parsley: a thin green stalk branching into several lobed, toothed bright-green leaflets.
10. A sprig of mint: a short square stalk with four pairs of oval, finely toothed, textured green leaves, smallest at the top.
11. A young seedling: two round, smooth, plump seed-leaves on a short pale-green stem, with a tiny first true leaf between them.
12. A tomato fruit's green calyx seen from directly above: a five-pointed star of thin, pointed, slightly curled green sepals round a tiny stalk at the centre.

Row 4, left to right:
13. A small truss of tomato flowers: three little bright yellow star-shaped flowers with swept-back petals on thin branching green stalks.
14. A single white strawberry flower seen from the front: five round white petals round a yellow-green centre.
15. A hanging mass of fine pale cream-white hydroponic roots: flat along its top edge, many fine strands and fine branching rootlets falling downward and narrowing to wispy tips at the bottom, taller than wide.
16. The top shoot of a basil plant seen from above: a small rosette of four young glossy green leaves round a bud.`,
  },
  B: {
    aspect: '1:1',
    ground: 'cyan',
    prompt: `A sheet of nine separate items for a hydroponic vegetable garden, laid out in a neat grid of three columns and three rows. ${style('cyan (#00FFFF)', 'cyan, turquoise, teal or blue')}

Row 1, left to right:
1. A lollo rosso lettuce leaf: a deeply frilled, crinkled, curly edge, deep burgundy red at its ruffled outer edge fading to bright fresh green toward the stalk.
2. A red oak-leaf lettuce leaf: rounded lobes along both sides, glossy bronze-red at its edges fading to green at its base, a pale midrib.
3. A single purple basil leaf: a glossy deep purple-burgundy oval with a pointed tip and curved veins, on a short stalk.

Row 2, left to right:
4. A perfectly square swatch, filling its square edge to edge, of ripe strawberry skin seen close: glossy bright red with small evenly spaced golden-yellow seeds sitting in little dimples, a soft highlight.
5. A perfectly square swatch, filling its square edge to edge, of the smooth skin of a tomato seen close: plain and almost white with very faint soft creamy mottling and a few faint fine lines, almost no detail, so that it can be tinted any colour.
6. A perfectly square swatch, filling its square edge to edge, of a green plant stem seen close: fine lengthwise streaks and very fine soft hairs, pale fresh green.

Row 3, left to right:
7. A small white plastic plant label stake, tall and narrow with a rounded top and a pointed bottom, printed in dark green with a small sprout icon and the word "BASIL".
8. The same white plastic plant label stake, printed in dark green with a small sprout icon and the word "TOMATO".
9. The same white plastic plant label stake, printed in dark green with a small sprout icon and the word "LETTUCE".`,
  },
};

const [cmd = 'draw', ...rest] = process.argv.slice(2);
const again = rest.includes('--again');
const ids = rest.filter((a) => !a.startsWith('--'));
await mkdir(join(OUT, 'cut'), { recursive: true });

if (cmd === 'draw') {
  await Promise.all(Object.entries(SHEETS).filter(([id]) => !ids.length || ids.includes(id)).map(async ([id, s]) => {
    const file = join(OUT, `sheet-${id}.png`);
    if (existsSync(file) && !again) { console.log(`sheet ${id}: have it`); return; }
    await falBanana(s.prompt, file, { aspect: s.aspect, note: `garden sheet ${id}` });
    console.log(`sheet ${id}: ${file}`);
  }));
} else if (cmd === 'cut' || cmd === 'pack') {
  const grounds = Object.entries(SHEETS).map(([id, s]) => `${id}=${s.ground}`).join(',');
  execFileSync('python3', [join(ROOT, 'tools/plants.py'), cmd, ROOT, grounds, ...ids], { stdio: 'inherit' });
} else {
  console.log('node tools/plants.mjs draw|cut|pack');
}
