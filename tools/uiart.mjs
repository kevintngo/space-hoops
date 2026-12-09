// Art for the screens (ui/): made with an image model, kept under art/ui/, and cut down for the game into
// public/assets/ui/ by tools/uiart.py. Only surfaces: anything that changes, and all lettering, is drawn in code.
//   node tools/uiart.mjs gunmetal      (one image, about $0.20; see art/spend.jsonl)
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, falBanana } from './lib/fal.mjs';

const ART = {
  // the housing of the shot meter: a gauge's casing on a station's work deck
  gunmetal: 'A seamless square texture tile, flat and evenly lit, seen straight on: dark gunmetal grey steel with a fine vertical ' +
    'brushed grain, faint fine scratches and very slight worn edges of darker oxide, subtle and low contrast, no objects, no lettering, ' +
    'no logos, no shadows or perspective, uniform tone across the whole tile so it repeats without seams.',
};

const which = process.argv.slice(2);
if (!which.length) { console.log(`ask for one of: ${Object.keys(ART).join(', ')}`); process.exit(1); }
mkdirSync(join(ROOT, 'art', 'ui'), { recursive: true });
for (const name of which) {
  if (!ART[name]) throw new Error(`no art called ${name}`);
  await falBanana(ART[name], join(ROOT, 'art', 'ui', `${name}.png`), { aspect: '1:1', note: `ui ${name}` });
}
