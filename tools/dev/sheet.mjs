// A contact sheet of built surfaces, each laid twice across and twice down so a join would show.
//   node tools/dev/sheet.mjs c|n|orm out.jpg name ...
import sharp from 'sharp';
import { join } from 'node:path';
import { ROOT } from '../lib/fal.mjs';
const [kind, out, ...names] = process.argv.slice(2), C = 320, parts = [];
for (const [i, n] of names.entries()) {
  const t = await sharp(join(ROOT, 'public/assets/tex', `${n}_${kind}.webp`)).resize(C / 2, C / 2).png().toBuffer();
  for (let a = 0; a < 2; a++) for (let b = 0; b < 2; b++) parts.push({ input: t, left: (i % 5) * (C + 8) + a * C / 2, top: Math.floor(i / 5) * (C + 8) + b * C / 2 });
}
await sharp({ create: { width: 5 * (C + 8), height: Math.ceil(names.length / 5) * (C + 8), channels: 3, background: '#202020' } }).composite(parts).jpeg({ quality: 88 }).toFile(out);
