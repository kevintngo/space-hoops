// A character: concept turnaround -> four clean views -> 3D model -> rigged, game-ready GLB. The hero and every rival
// go through the same four steps; each has its own folder of working files, art/cast/<id>, which starts with one
// picture, concept.png: the character drawn faceless from the front (faces are painted on in the game).
//
//   node tools/cast.mjs <id> views   art/cast/<id>/views.png     (Nano Banana 3 Edit, paid: the concept redrawn as
//                                                               front, left, back, right in a wide A-pose, one sheet)
//   node tools/cast.mjs <id> cut     art/cast/<id>/{front,left,back,right}.png   (the sheet cut into four square pictures)
//   node tools/cast.mjs <id> model   art/cast/<id>/model.glb     (Tripo H3.5 from all four sides at once, paid)
//   node tools/cast.mjs <id> rig     public/assets/cast/<id>/model.glb, rig.json   (Blender: tools/blender/rig-chibi.py)
//
// A step whose output is already on disk is skipped unless --force is given. --height 1.6 sets how tall he stands (m).
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { ROOT, falRun, falUpload, fetchTo } from './lib/fal.mjs';

const BLENDER = process.env.BLENDER || '/Applications/Blender.app/Contents/MacOS/Blender';
const [id, cmd, ...rest] = process.argv.slice(2);
if (!id || !/^[a-z0-9-]+$/.test(id)) { console.log('usage: node tools/cast.mjs <id> views|cut|model|rig'); process.exit(1); }
const force = rest.includes('--force');
const WORK = join(ROOT, 'art', 'cast', id);
const SHEET = join(WORK, 'views.png');
const flag = (name, otherwise) => { const i = rest.indexOf(name); return i >= 0 ? rest[i + 1] : otherwise; };
const SIDES = ['front', 'left', 'back', 'right'];

const VIEWS_PROMPT = `Redraw this exact 3D character as a clean four-view model sheet for 3D modelling, keeping his design, proportions, colours, blank face and simplified chunky hands exactly as they are.

Four full-body views in one row, evenly spaced with wide empty gaps between them, all at exactly the same scale with feet on the same baseline and heads at the same height, in this order from left to right:
1. FRONT view, facing the camera.
2. LEFT SIDE view: an exact side profile seen from his left-hand side, so he faces the LEFT edge of the picture.
3. BACK view, facing away from the camera.
4. RIGHT SIDE view: an exact side profile seen from his right-hand side, so he faces the RIGHT edge of the picture.

Pose, identical in every view: standing straight in a wide symmetrical A-pose, both arms straight and held out 45 degrees away from the body with a clear wide gap between each arm and the torso, hands well away from the thighs, palms facing down and back, fingers together, thumbs forward; legs straight and slightly apart with a clear gap between them, feet flat and pointing forward. In the two side views the arms hang at the same 45 degree spread, seen edge on.

Completely blank smooth face: no eyes, no eyebrows, no mouth, no facial hair, only the small nose bump and the ears.

Smooth stylised 3D render, soft even shadowless studio lighting, matte materials, flat clean base colours, no outlines, no ground shadow. Pure plain white background. No text, no labels, no numbers, no logos.`;

async function views() {
  if (!force && existsSync(SHEET)) { console.log(`exists art/cast/${id}/views.png (skipped)`); return; }
  const ref = await falUpload(join(WORK, 'concept.png'));
  const out = await falRun('google/nano-banana-3/edit', { prompt: VIEWS_PROMPT, image_urls: [ref], resolution: '4K', aspect_ratio: '16:9', output_format: 'png', thinking_level: 'high' }, { usd: 0.3, note: `${id} views` });
  await mkdir(WORK, { recursive: true });
  await fetchTo(out.images[0].url, SHEET);
  console.log(`saved art/cast/${id}/views.png`);
}

/** Cut the sheet into its figures: runs of columns that are not background, widest four, each set square on white. */
async function cut() {
  const { data, info } = await sharp(SHEET).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const W = info.width, H = info.height, ink = new Uint32Array(W);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 3; if (data[i] < 236 || data[i + 1] < 236 || data[i + 2] < 236) ink[x]++; }
  const runs = []; let x0 = -1;
  for (let x = 0; x <= W; x++) {
    const on = x < W && ink[x] > H * 0.004;
    if (on && x0 < 0) x0 = x; else if (!on && x0 >= 0) { runs.push([x0, x]); x0 = -1; }
  }
  // (a gap narrower than a hand between two runs is a hand held away from the body, not the space between two figures)
  const joined = [];
  for (const r of runs) { const p = joined[joined.length - 1]; if (p && r[0] - p[1] < W * 0.012) p[1] = r[1]; else joined.push([...r]); }
  const figs = joined.filter((r) => r[1] - r[0] > W * 0.04).sort((a, b) => a[0] - b[0]);
  if (figs.length !== 4) throw new Error(`found ${figs.length} figures on the sheet, not 4: ${JSON.stringify(figs)}`);
  // every figure is cut to the same height (the sheet's own rows of ink), so the four agree in scale
  let top = H, bot = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 3; if (data[i] < 236 || data[i + 1] < 236 || data[i + 2] < 236) { if (y < top) top = y; if (y > bot) bot = y; } }
  const h = bot - top + 1, side = Math.round(Math.max(h, ...figs.map((f) => f[1] - f[0])) * 1.08);
  for (const [k, f] of figs.entries()) {
    const w = f[1] - f[0];
    const fig = await sharp(SHEET).extract({ left: f[0], top, width: w, height: h }).toBuffer();
    const out = join(WORK, `${SIDES[k]}.png`);
    // (sharp resizes before it composites, whatever order they are asked for in: so the square is made first, whole)
    const square = await sharp({ create: { width: side, height: side, channels: 3, background: '#ffffff' } }).composite([{ input: fig, left: Math.round((side - w) / 2), top: Math.round((side - h) / 2) }]).png().toBuffer();
    await sharp(square).resize(1536, 1536).png().toFile(out);
    console.log(`cut ${SIDES[k]}.png (${w} x ${h})`);
  }
}

/** The four pictures to a textured model: Tripo H3.5, shown every side at once so it has nothing to guess. */
async function model() {
  const out = join(WORK, 'model.glb');
  if (!force && existsSync(out)) { console.log(`exists art/cast/${id}/model.glb (skipped)`); return; }
  const urls = [];
  for (const s of SIDES) urls.push(await falUpload(join(WORK, `${s}.png`)));
  const made = await falRun('tripo3d/h3.5/multiview-to-3d', { image_urls: urls, pbr: true, texture: true, texture_quality: 'detailed', geometry_quality: 'detailed' }, { usd: 0.65, note: `${id} model` });
  await fetchTo(made.model_mesh.url, out);
  await writeFile(join(WORK, 'result.json'), JSON.stringify(made, null, 2));
  console.log(`saved art/cast/${id}/model.glb`);
}

function rig() {
  const to = join(ROOT, 'public', 'assets', 'cast', id);
  const out = execFileSync(BLENDER, ['-b', '--factory-startup', '--python', join(ROOT, 'tools/blender/rig-chibi.py'), '--', join(WORK, 'model.glb'),
    join(to, 'model.glb'), join(to, 'rig.json'), '--review', join(ROOT, 'art/review/cast', id), '--height', flag('--height', '1.5'), '--tris', flag('--tris', '30000')], { encoding: 'utf8', maxBuffer: 1 << 26 });
  console.log(out.split('\n').filter((l) => /^\[|Error|error/.test(l)).join('\n'));
}

if (cmd === 'views') await views();
else if (cmd === 'cut') await cut();
else if (cmd === 'model') await model();
else if (cmd === 'rig') rig();
else { console.log('commands: views, cut, model, rig'); process.exit(1); }
