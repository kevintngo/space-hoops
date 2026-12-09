// The mark painted on the deck: art/brand/fal-logo.svg (the symbol and the wordmark, as published, one colour)
// drawn into public/assets/levels/station/fal-mark.png, a picture of numbers rather than of colour:
//   red   how much of the texel the mark covers (0..1)
//   green how far the texel is from the mark's edge: 0.5 on the edge, more inside, less outside, 48 texels each way
// The picture is 2048 by 960 and the mark sits in the middle of it with room all round, so the edge distance is whole.
//   node tools/floormark.mjs
import { execFileSync } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { ROOT } from './lib/fal.mjs';

const W = 2048, H = 960, BIG = 4;                                    // drawn four times the size, for the distances
const PAD = 40, VW = 632 + PAD*2, VH = VW*H/W, PY = (VH - 254)/2;    // the logo is 632 by 254
const src = await readFile(join(ROOT, 'art/brand/fal-logo.svg'), 'utf8');
const body = src.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '').replace(/fill="black"/g, 'fill="white"');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W*BIG}" height="${H*BIG}" viewBox="${-PAD} ${-PY} ${VW} ${VH}"><rect x="${-PAD}" y="${-PY}" width="${VW}" height="${VH}" fill="black"/>${body}</svg>`;
const big = join(process.env.TMPDIR ?? '/tmp', 'fal-mark-big.png');
await sharp(Buffer.from(svg), { density: 72 }).removeAlpha().extractChannel(0).png().toFile(big);
const out = join(ROOT, 'public/assets/levels/station/fal-mark.png');
execFileSync('python3', [join(ROOT, 'tools/floormark.py'), big, out, String(W), String(H), '48'], { stdio: 'inherit' });
const r = (x0, x1, y0, y1) => [(x0 + PAD)/VW, (y0 + PY)/VH, (x1 + PAD)/VW, (y1 + PY)/VH].map((v) => +v.toFixed(4));
console.log('whole mark  ', r(0, 632, 0, 254), ' (u0, v0, u1, v1; v down from the top of the picture)');
console.log('the symbol  ', r(0, 246.318, 3.918, 251.389));
console.log('the wordmark', r(295.464, 632, 0, 254));
console.log(`one unit of the logo is ${(W/VW).toFixed(4)} texels; the picture is ${VW} by ${VH} units`);
