// The presentation's facts and exhibits: what "How it was made" (src/show) loads, built from the working files in art/
// and the ledger of paid requests. Nothing here is paid for, and it can be run again at any time.
//
//   node tools/show.mjs            everything
//   node tools/show.mjs facts      public/assets/show/facts.json: requests and cost by model, triangle counts, the request shown
//   node tools/show.mjs meshes     public/assets/show/mesh/<id>-raw.glb: each generated body, thinned, untextured, compressed
//   node tools/show.mjs pictures   public/assets/show/pic/*.webp: the pictures shown as boards in the hall
//   node tools/show.mjs fonts      public/assets/show/fonts: the three typefaces and their licence
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, EXTMeshoptCompression } from '@gltf-transform/extensions';
import { dedup, meshopt, prune, simplify, weld } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptSimplifier } from 'meshoptimizer';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const ART = join(ROOT, 'art');
const OUT = join(ROOT, 'public', 'assets', 'show');
const KIT_FONTS = process.env.SHOW_FONTS ?? join(ROOT, '..', '..', 'tools', 'howto-kit', 'comp', 'fonts');

const MODELS = {
  'tripo3d/h3.5/multiview-to-3d': { model: 'Tripo H3.5', how: 'multiview to 3D' },
  'tripo3d/h3.5/image-to-3d': { model: 'Tripo H3.5', how: 'image to 3D' },
  'openai/gpt-image-2.6/sunburst/text-to-image': { model: 'GPT Image 2.6', how: 'text to image' },
  'openai/gpt-image-2.6/sunburst/edit': { model: 'GPT Image 2.6', how: 'edit' },
  'google/nano-banana-3': { model: 'Nano Banana 3', how: 'text to image' },
  'google/nano-banana-3/edit': { model: 'Nano Banana 3', how: 'edit' },
  'elevenlabs/sound-effects/v3': { model: 'ElevenLabs Sound Effects v3', how: 'text to sound' },
  'elevenlabs/music/v2.5': { model: 'ElevenLabs Music v2.5', how: 'text to music' },
};

const RAW = [
  { id: 'guard', file: join(ART, 'cast', 'guard', 'model.glb'), keep: 200000 },
  { id: 'mech', file: join(ART, 'cast', 'mech', 'model.glb'), keep: 200000 },
];

const PICTURES = [
  { from: 'cast/guard/concept.png', to: 'guard-concept', w: 1600 },
  { from: 'cast/guard/views.png', to: 'guard-views', w: 2048 },
  { from: 'concept/point-guard-expressions.png', to: 'guard-faces', w: 1024 },
  { from: 'cast/mech/chosen.png', to: 'mech-concept', w: 1600 },
  { from: 'concept/fantasy/court-station.png', to: 'place-concept', w: 2048, q: 84 },
  { from: 'decals/sheet-A.png', to: 'decals-a', w: 1400 },
  { from: 'decals/sheet-B.png', to: 'decals-b', w: 1600 },
  { from: 'decals/sheet-C.png', to: 'decals-c', w: 1400 },
  { from: 'plants/sheet-A.png', to: 'plants-a', w: 1400 },
  { from: 'cast/mech/concept.png', to: 'mech-core', w: 1600 },
  { from: 'cast/mech/views.png', to: 'mech-views', w: 2048 },
  { from: '../public/assets/cast/guard/face.png', to: 'guard-atlas', w: 2048, flat: '#ffffff' },
];

/** pictures set side by side as one board: the surfaces, the outside's skins */
const STRIPS = [
  { to: 'surfaces', from: ['surfaces/deckplate.png', 'surfaces/paintpanel.png', 'surfaces/treadplate.png', 'surfaces/galvanised.png'], h: 512, gap: 16 },
  { to: 'outside', from: ['outside/hull.png', 'outside/cells.png', 'outside/foil.png'], h: 512, gap: 16 },
];

const tris = (doc) => {
  let n = 0;
  for (const m of doc.getRoot().listMeshes()) for (const p of m.listPrimitives()) { const i = p.getIndices(); n += (i ? i.getCount() : p.getAttribute('POSITION').getCount()) / 3; }
  return n;
};
const meshTris = (doc) => Object.fromEntries(doc.getRoot().listMeshes().map((m) => [m.getName(), m.listPrimitives().reduce((n, p) => { const i = p.getIndices(); return n + (i ? i.getCount() : p.getAttribute('POSITION').getCount()) / 3; }, 0)]));
const io = () => new NodeIO().registerExtensions(ALL_EXTENSIONS);
const kb = (f) => Math.round(statSync(f).size / 1024);

async function facts() {
  const ledger = readFileSync(join(ART, 'spend.jsonl'), 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l));
  const endpoints = {}, models = {};
  let n = 0, usd = 0;
  for (const r of ledger) {
    const e = r.endpoint, cost = Number(r.usd ?? r.est_usd ?? 0), m = MODELS[e] ?? { model: e, how: '' };
    (endpoints[e] ??= { id: e, model: m.model, how: m.how, n: 0, usd: 0 }).n++;
    endpoints[e].usd += cost;
    (models[m.model] ??= { name: m.model, n: 0, usd: 0, endpoints: [] }).n++;
    models[m.model].usd += cost;
    if (!models[m.model].endpoints.includes(e)) models[m.model].endpoints.push(e);
    n++; usd += cost;
  }
  const round = (x) => Math.round(x * 100) / 100;
  for (const o of [...Object.values(endpoints), ...Object.values(models)]) o.usd = round(o.usd);

  const R = io();
  const raw = {};
  for (const r of RAW) raw[r.id] = tris(await R.read(r.file));
  const guard = meshTris(await R.read(join(ROOT, 'public/assets/cast/guard/model.glb')));
  const mech = meshTris(await R.read(join(ROOT, 'public/assets/cast/mech/model.glb')));
  const hall = await R.read(join(ROOT, 'public/assets/levels/station/court.glb'));
  const sum = (o) => Object.values(o).reduce((a, b) => a + b, 0);
  const rig = JSON.parse(readFileSync(join(ROOT, 'public/assets/cast/guard/rig.json'), 'utf8'));
  const armor = JSON.parse(readFileSync(join(ART, 'cast/mech/armor.json'), 'utf8')).pieces;
  const job = JSON.parse(readFileSync(join(ART, 'cast/guard/result.json'), 'utf8'));
  const clips = Object.keys(JSON.parse(readFileSync(join(ROOT, 'public/assets/cast/clips.json'), 'utf8')));
  const sounds = JSON.parse(readFileSync(join(ROOT, 'public/assets/audio/sounds.json'), 'utf8'));

  const out = {
    ledger: {
      requests: n, usd: round(usd),
      models: Object.values(models).sort((a, b) => b.n - a.n),
      endpoints: Object.values(endpoints).sort((a, b) => b.n - a.n),
    },
    meshes: {
      guard: { raw: raw.guard, game: sum(guard) },
      mech: { raw: raw.mech, body: sum(mech) - (mech.armor ?? 0), armor: mech.armor ?? 0 },
      hall: tris(hall),
    },
    rig: { joints: Object.keys(rig.joints).length, height: rig.height },
    armor: { kinds: armor.length, pieces: armor.reduce((k, p) => k + (p.mirror ? 2 : 1), 0), names: armor.map((p) => p.name) },
    job: {
      endpoint: job.endpoint,
      seconds: Math.round(job.seconds),
      input: { ...job.input, image_urls: job.input.image_urls.map((u) => u.replace(/^.*_(hero-[a-z]+\.png)$/, '…/$1')) },
      bytes: job.result?.model_mesh?.file_size ?? null,
    },
    clips,
    sounds: { kinds: Object.keys(sounds.sounds).length, takes: Object.values(sounds.sounds).reduce((k, s) => k + s.takes.length, 0) },
  };
  mkdirSync(OUT, { recursive: true });
  writeFileSync(join(OUT, 'facts.json'), JSON.stringify(out, null, 1) + '\n');
  console.log(`facts.json: ${n} requests, $${round(usd)}; raw ${raw.guard} / ${raw.mech} triangles`);
}

async function meshes() {
  await MeshoptSimplifier.ready; await MeshoptEncoder.ready;
  mkdirSync(join(OUT, 'mesh'), { recursive: true });
  for (const r of RAW) {
    const doc = await io().read(r.file);
    const root = doc.getRoot();
    for (const t of root.listTextures()) t.dispose();
    for (const m of root.listMaterials()) m.dispose();
    for (const m of root.listMeshes()) for (const p of m.listPrimitives()) {
      for (const s of p.listSemantics()) if (s !== 'POSITION') p.getAttribute(s).dispose();
      p.setMaterial(null);
    }
    const before = tris(doc);
    await doc.transform(dedup(), weld(), simplify({ simplifier: MeshoptSimplifier, ratio: r.keep / before, error: 0.004, lockBorder: false }), prune());
    doc.createExtension(EXTMeshoptCompression).setRequired(true).setEncoderOptions({ method: EXTMeshoptCompression.EncoderMethod.QUANTIZE });
    await doc.transform(meshopt({ encoder: MeshoptEncoder, level: 'high' }));
    const file = join(OUT, 'mesh', `${r.id}-raw.glb`);
    await io().registerDependencies({ 'meshopt.encoder': MeshoptEncoder }).write(file, doc);
    console.log(`${r.id}-raw.glb: ${before} -> ${tris(doc)} triangles, ${kb(file)} KB`);
  }
}

async function pictures() {
  mkdirSync(join(OUT, 'pic'), { recursive: true });
  for (const p of PICTURES) {
    const from = join(ART, p.from), to = join(OUT, 'pic', `${p.to}.webp`);
    if (!existsSync(from)) { console.warn(`missing ${p.from}`); continue; }
    let img = sharp(from).resize({ width: p.w, withoutEnlargement: true });
    if (p.crop) img = sharp(from).extract(p.crop).resize({ width: p.w, withoutEnlargement: true });
    if (p.flat) img = img.flatten({ background: p.flat });
    await img.webp({ quality: p.q ?? 82, alphaQuality: 90, effort: 5 }).toFile(to);
    console.log(`${p.to}.webp ${kb(to)} KB`);
  }
  for (const st of STRIPS) {
    const to = join(OUT, 'pic', `${st.to}.webp`), h = st.h;
    const tiles = await Promise.all(st.from.map((f) => sharp(join(ART, f)).resize(h, h).toBuffer()));
    await sharp({ create: { width: h * tiles.length + st.gap * (tiles.length - 1), height: h, channels: 3, background: '#0d0c10' } })
      .composite(tiles.map((input, i) => ({ input, left: i * (h + st.gap), top: 0 })))
      .webp({ quality: 82, effort: 5 }).toFile(to);
    console.log(`${st.to}.webp ${kb(to)} KB`);
  }
  const svg = join(ART, 'brand', 'fal-logo.svg');
  if (existsSync(svg)) copyFileSync(svg, join(OUT, 'fal.svg'));
}

const OFL = (names) => `The typefaces in this folder are used under the SIL Open Font License, Version 1.1.

${names}

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at: https://openfontlicense.org

-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide development of collaborative font projects, to
support the font creation efforts of academic and linguistic communities, and to provide a free and open framework in
which fonts may be shared and improved in partnership with others.

The OFL allows the licensed fonts to be used, studied, modified and redistributed freely as long as they are not sold
by themselves. The fonts, including any derivative works, can be bundled, embedded, redistributed and/or sold with any
software provided that any reserved names are not used by derivative works. The fonts and derivatives, however, cannot
be released under any other type of license. The requirement for fonts to remain under this license does not apply to
any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright Holder(s) under this license and clearly marked
as such. This may include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the copyright statement(s).

"Original Version" refers to the collection of Font Software components as distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting, or substituting -- in part or in whole -- any
of the components of the Original Version, by changing formats or by porting the Font Software to a new environment.

"Author" refers to any designer, engineer, programmer, technical writer or other person who contributed to the Font
Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining a copy of the Font Software, to use, study, copy,
merge, embed, modify, redistribute, and sell modified and unmodified copies of the Font Software, subject to the
following conditions:

1) Neither the Font Software nor any of its individual components, in Original or Modified Versions, may be sold by
itself.

2) Original or Modified Versions of the Font Software may be bundled, redistributed and/or sold with any software,
provided that each copy contains the above copyright notice and this license. These can be included either as
stand-alone text files, human-readable headers or in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font Name(s) unless explicit written permission is
granted by the corresponding Copyright Holder. This restriction only applies to the primary font name as presented to
the users.

4) The name(s) of the Copyright Holder(s) and the Author(s) of the Font Software shall not be used to promote, endorse
or advertise any Modified Version, except to acknowledge the contribution(s) of the Copyright Holder(s) and the
Author(s) or with their explicit written permission.

5) The Font Software, modified or unmodified, in part or in whole, must be distributed entirely under this license, and
must not be distributed under any other license. The requirement for fonts to remain under this license does not apply
to any document created using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO ANY
WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT OF COPYRIGHT, PATENT, TRADEMARK, OR
OTHER RIGHT. IN NO EVENT SHALL THE COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, INCLUDING ANY
GENERAL, SPECIAL, INDIRECT, INCIDENTAL, OR CONSEQUENTIAL DAMAGES, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE,
ARISING FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR FROM OTHER DEALINGS IN THE FONT SOFTWARE.
`;

function fonts() {
  const dir = join(OUT, 'fonts');
  mkdirSync(dir, { recursive: true });
  for (const f of ['inter-tight.woff2', 'public-sans.woff2', 'geist-mono.woff2']) {
    const from = join(KIT_FONTS, f);
    if (existsSync(from)) copyFileSync(from, join(dir, f)); else if (!existsSync(join(dir, f))) console.warn(`missing font ${f}`);
  }
  writeFileSync(join(dir, 'OFL.txt'), OFL([
    'Inter Tight: Copyright 2020 The Inter Project Authors (https://github.com/rsms/inter)',
    'Public Sans: Copyright 2015 The Public Sans Project Authors (https://github.com/uswds/public-sans)',
    'Geist Mono: Copyright 2024 The Geist Project Authors (https://github.com/vercel/geist-font)',
  ].join('\n')));
  console.log(`fonts: ${readdirSync(dir).join(', ')}`);
}

const STEPS = { facts, meshes, pictures, fonts };
const asked = process.argv.slice(2);
for (const s of asked.length ? asked : Object.keys(STEPS)) {
  if (!STEPS[s]) { console.error(`no step ${s}; there are: ${Object.keys(STEPS).join(', ')}`); process.exit(1); }
  await STEPS[s]();
}
