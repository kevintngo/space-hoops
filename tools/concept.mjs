import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { ROOT, falBanana, falUpload } from './lib/fal.mjs';

const OUT = join(ROOT, 'art', 'concept', 'fantasy');
const COURT_REF = join(ROOT, 'art', 'review', 'shots', 'view-net.jpg');

const court = (what) => `This is a screenshot of our stylised 3D basketball video game: a half court seen from behind the player, one hoop on a padded pole in front of a low wall, a fence round the court. Keep exactly the same camera angle and framing, the same half-court layout and line markings (the key, the free-throw circle, the three-point arc), the same hoop position and size, and the same small chibi player in a green jersey seen from behind. Redesign everything else as the fantasy home court of a villain. ${what} Keep the same clean, colourful, slightly toy-like stylised 3D game look as the screenshot: readable shapes, rich materials, beautiful lighting; not photoreal, not grim or gory. The court floor must stay flat, clear of obstacles and easy to read. No text, no HUD, no logos, no other characters.`;
const BUILT = 'Everything is built from simple, chunky, hard-edged shapes (slabs, blocks, columns, beams, plates, pipes, chains) of the kind a level artist models by hand from primitives: clean, bold and readable, with no fussy sculpted detail.';

const PICTURES = {
  'court-station': { ref: COURT_REF, words: court('THE STATION, the space court: the cargo deck of a vast orbital refinery. Hard industrial science fiction, not a neon arcade. The floor is worn gunmetal deck plating with bolted seams, and yellow and black hazard stripes along its edges; its line markings are painted in scuffed white and safety orange, and the key is faded orange paint. Round it: heavy steel girders and gantries, a crane arm overhead, thick pipes and cable runs, stacked cargo containers, ribbed bulkhead walls with small white and amber work lamps and a few red warning beacons, and steam leaking from a vent. Behind the hoop the deck opens through a huge hangar bay, edged with a faint blue field, onto black space, stars, and the curve of a rust-coloured planet. The hoop is bolted to a steel gantry post with yellow safety padding: a backboard of thick scratched glass in a heavy steel frame, an orange steel rim, a chain net. In place of the wall and fence: steel safety railings and low bulkhead barriers with hazard stripes. Cold white floodlights from above, warm amber accents, a little haze. Weighty, used and real. ' + BUILT) },
};

const asked = process.argv.slice(2);
const names = asked.length ? asked : Object.keys(PICTURES);
for (const n of names) if (!PICTURES[n]) { console.error(`no picture called ${n}; there are: ${Object.keys(PICTURES).join(', ')}`); process.exit(1); }
const uploads = new Map();
const address = (file) => { if (!existsSync(file)) throw new Error(`missing ${file}`); if (!uploads.has(file)) uploads.set(file, falUpload(file)); return uploads.get(file); };
const results = await Promise.allSettled(names.map(async (n) => {
  const p = PICTURES[n];
  await falBanana(p.words, join(OUT, `${n}.png`), { refs: [await address(p.ref)], aspect: '16:9', note: n });
  return n;
}));
for (const [i, r] of results.entries()) console.log(r.status === 'fulfilled' ? `drew ${names[i]}` : `failed ${names[i]}: ${String(r.reason).slice(0, 300)}`);
