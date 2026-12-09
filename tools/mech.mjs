// The rival: a chibi mech in a faceless helmet who wears a basketball jersey. His body is made the way the hero's is
// (tools/cast.mjs mech views|cut|model|rig, from art/cast/mech/concept.png); his armour is a set of separate hard
// pieces, each fitted to one bone and drawn as one more skinned mesh, `armor`, in the same file as the body.
//
//   node tools/mech.mjs concepts            art/cast/mech/concept-{a,b,c,d}.png + concepts.jpg   (Nano Banana 3, paid)
//   node tools/mech.mjs core <a|b|c|d>      art/cast/mech/concept.png: the chosen concept stripped to what is one skin
//   node tools/mech.mjs refs [piece ...]    art/cast/mech/parts/<piece>.png: each armour piece alone (Nano Banana 3, paid)
//   node tools/mech.mjs parts [piece ...]   art/cast/mech/parts/<piece>.glb: each piece as a model (Tripo H3.5, paid)
//   node tools/mech.mjs armor               Blender, tools/blender/armor.py: the pieces cleaned or rebuilt, fitted by
//                                           art/cast/mech/armor.json, bound, packed, and added to public/assets/cast/mech/model.glb
//
// A step whose output is already on disk is skipped unless --force is given.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, statSync } from 'node:fs';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT, falBanana, falRun, falUpload, fetchTo } from './lib/fal.mjs';

const BLENDER = process.env.BLENDER || '/Applications/Blender.app/Contents/MacOS/Blender';
const WORK = join(ROOT, 'art', 'cast', 'mech');
const PARTS = join(WORK, 'parts');
const [cmd, ...rest] = process.argv.slice(2);
const force = rest.includes('--force');
const args = rest.filter((a) => !a.startsWith('--'));

// ---- the look, said once
const STYLE = `Smooth stylised 3D render in exactly the style of the reference picture: a toy-like chibi figure with a big head about a third of his height, a short barrel body, short arms and legs, big chunky hands and big chunky boots. Soft even studio lighting, clean matte and satin materials, flat clean base colours, crisp hard edges on hard parts. Pure plain white background, no ground shadow, no text other than the jersey number, no logos.`;

const BODY = (jersey, armour, helmet, lights) => `Design an original character for a cartoon basketball game: a small chibi robot basketball player, a machine and not a human, with the same proportions, scale and rendering style as the character in the reference picture. Show him three times side by side on one sheet at the same scale: from the front, from three-quarters front, and from behind.

He wears a faceless robot helmet: ${helmet} The front of the helmet is one smooth closed dark glossy visor with no eyes, no mouth and no face of any kind, only ${lights}

Under everything he wears a dark graphite technical undersuit with fine seams (seen at the arms, elbows and thighs). Over it he wears a real sleeveless basketball jersey and long basketball shorts made of soft fabric, ${jersey}, with the number 21 large on the chest and on the back.

Over the suit he wears separate hard armour pieces, each a distinct plate with crisp bevelled edges and clean panel lines, in ${armour}: a collar ring round the neck with a small chest unit showing at the jersey's neckline, a compact power-cell back pack worn over the jersey's upper back that does not hide the number, rounded shoulder pauldrons, forearm gauntlets with chunky armoured gloved hands, knee caps and shin greaves, and heavy chunky boots. The armour never covers the jersey's number. Arms held a little away from the body.

${STYLE}`;

const CONCEPTS = {
  a: BODY('cobalt blue with white side panels and white trim',
    'pearl white ceramic with graphite grey joints and seams',
    'a rounded dome with a low swept-back fin crest running from the brow over the top, two short angled antenna stubs at the back, and squared cheek guards over the sides of the jaw.',
    'one thin horizontal glowing cyan light strip across it.'),
  b: BODY('deep crimson red with cream side panels and cream trim',
    'warm light grey enamel with signal orange edge stripes and dark graphite joints',
    'a squarish box shape with a forward brow ridge over the visor, round vented ear housings on both sides, and a short single antenna on the left side.',
    'two small round amber status lights low on one side.'),
  c: BODY('deep violet with mint teal side panels and mint teal trim',
    'bone white ceramic with dark gunmetal joints',
    'a tall egg-shaped dome with a raised central ridge running from front to back, small swept fins at the temples, and a short rear vent block.',
    'a thin glowing mint light strip across it in a shallow V.'),
  d: BODY('white with cobalt blue side panels and cobalt trim',
    'slate blue enamel with white edge stripes and dark graphite joints',
    'a wide low dome with heavy flared cheek guards, two rows of horizontal vent slots on each side, and a short flat crest at the back.',
    'one thin horizontal glowing white light strip across it.'),
};

async function concepts() {
  await mkdir(WORK, { recursive: true });
  const ref = await falUpload(join(ROOT, 'art/cast/guard/concept.png'));
  for (const k of args.length ? args : Object.keys(CONCEPTS)) {
    const out = join(WORK, `concept-${k}.png`);
    if (!force && existsSync(out)) { console.log(`exists concept-${k}.png (skipped)`); continue; }
    await falBanana(CONCEPTS[k], out, { refs: [ref], aspect: '16:9', note: `mech concept ${k}` });
    console.log(`saved art/cast/mech/concept-${k}.png`);
  }
}

// The core body: what must be one deforming skin. The helmet's place is kept by a plain round head.
const CORE = `Redraw this character as his bare body only, for 3D modelling, keeping exactly his proportions, size, pose spacing and jersey: take off ALL of his armour and his helmet.

What remains, and nothing else: the dark graphite undersuit body (smooth, simple, fitted) wearing the same sleeveless basketball jersey and long basketball shorts, same colours, same trim, same number 21 on the chest. On top: a plain smooth round dark graphite head of the same size as the helmet was, slightly egg shaped, with a short clearly narrower neck under it; no face, no features, no visor, no ears. Simple large rounded mitten hands in dark graphite with the thumb shown. Simple plain rounded dark graphite shoes pointing forward. No armour plates, no pauldrons, no gauntlets, no knee caps, no greaves, no boots, no back pack, no collar ring, no chest unit.

Show him ONCE, from the front, centred, facing the camera, standing straight with arms held out about 30 degrees from his sides with a clear gap between each arm and the body, legs slightly apart with a clear gap between them.

${STYLE}`;

async function core() {
  const k = args[0];
  if (!CONCEPTS[k]) throw new Error('usage: node tools/mech.mjs core <a|b|c|d>');
  const out = join(WORK, 'concept.png');
  if (!force && existsSync(out)) { console.log('exists concept.png (skipped)'); return; }
  const refs = [await falUpload(join(WORK, `concept-${k}.png`)), await falUpload(join(ROOT, 'art/cast/guard/concept.png'))];
  await falBanana(CORE + '\n\nThe first picture is the character; the second shows the body proportions and rendering style to match.', out, { refs, aspect: '16:9', note: 'mech core concept' });
  console.log('saved art/cast/mech/concept.png');
}

// ---- the armour pieces, each alone. One of each mirrored pair (his LEFT one).
const PIECE = (what) => `From the character in the reference picture, draw ONE of his armour pieces alone, as an isolated hard-surface prop for 3D modelling: ${what}

Show only that piece, nothing else: no body, no jersey, no stand, no other parts. Seen from three-quarters front and a little above, centred, filling most of the picture. Same colours and finish as on the character: crisp bevelled edges, flat clean panels, clear panel lines, a smooth satin finish, simple flat colours, no wear, no stickers, no text. Soft even studio lighting, pure plain white background, no shadow.`;
const PIECES = {
  helmet: PIECE('his faceless helmet, whole and closed, with its visor, crest, vents and antenna stubs, seen from three-quarters front. It is hollow underneath but shown closed.'),
  collar: PIECE('his collar ring that sits round the base of the neck, with the small chest unit attached at the front of it, seen from three-quarters front.'),
  pack: PIECE('his compact power-cell back pack, the unit worn on the upper back, seen from three-quarters behind so its outer face shows.'),
  pauldron: PIECE("his left shoulder pauldron, a single rounded shoulder plate, seen from the side and a little above."),
  gauntlet: PIECE('his left forearm gauntlet together with his armoured left glove hand as one piece, fingers together in a loose relaxed curl, thumb along the side, seen from the outside of the arm.'),
  greave: PIECE('his left knee cap and shin greave as one piece: a rounded knee cap above a shin guard that wraps the front and sides of the lower leg, seen from three-quarters front.'),
  boot: PIECE('his left heavy boot, a chunky rounded armoured boot with a thick sole, seen from three-quarters front.'),
};

async function refs() {
  await mkdir(PARTS, { recursive: true });
  const ref = await falUpload(join(WORK, 'chosen.png'));
  for (const k of args.length ? args : Object.keys(PIECES)) {
    const out = join(PARTS, `${k}.png`);
    if (!force && existsSync(out)) { console.log(`exists parts/${k}.png (skipped)`); continue; }
    await falBanana(PIECES[k], out, { refs: [ref], aspect: '1:1', note: `mech part ${k}` });
    console.log(`saved art/cast/mech/parts/${k}.png`);
  }
}

// Tripo H3.5 from one picture, geometry only (the paint is the armour atlas's): $0.30, detailed geometry +$0.15.
async function parts() {
  for (const k of args.length ? args : Object.keys(PIECES)) {
    const out = join(PARTS, `${k}.glb`);
    if (!force && existsSync(out)) { console.log(`exists parts/${k}.glb (skipped)`); continue; }
    const url = await falUpload(join(PARTS, `${k}.png`));
    const made = await falRun('tripo3d/h3.5/image-to-3d', { image_url: url, texture: false, pbr: false, geometry_quality: 'detailed', face_limit: 60000 }, { usd: 0.45, note: `mech part ${k} model` });
    const mesh = made.model_mesh ?? made.base_model ?? made.pbr_model;
    await fetchTo(mesh.url, out);
    await writeFile(join(PARTS, `${k}.json`), JSON.stringify(made, null, 2));
    console.log(`saved art/cast/mech/parts/${k}.glb`);
  }
}

function armor() {
  // the body as the rig step left it, kept aside: the armour is always fitted to that, never to its own last output
  const cast = join(ROOT, 'public/assets/cast/mech'), kept = join(WORK, 'body.glb');
  if (!existsSync(kept) || statSync(join(cast, 'rig.json')).mtimeMs > statSync(kept).mtimeMs) copyFileSync(join(cast, 'model.glb'), kept);
  const out = execFileSync(BLENDER, ['-b', '--factory-startup', '--python', join(ROOT, 'tools/blender/armor.py'), '--',
    cast, join(WORK, 'armor.json'), join(ROOT, 'art/review/cast/mech'), '--body', kept, ...rest], { encoding: 'utf8', maxBuffer: 1 << 26 });
  console.log(out.split('\n').filter((l) => /^\[|Error|error|Traceback/.test(l)).join('\n'));
}

if (cmd === 'concepts') await concepts();
else if (cmd === 'core') await core();
else if (cmd === 'refs') await refs();
else if (cmd === 'parts') await parts();
else if (cmd === 'armor') armor();
else { console.log('commands: concepts, core <k>, refs [piece..], parts [piece..], armor'); process.exit(1); }
