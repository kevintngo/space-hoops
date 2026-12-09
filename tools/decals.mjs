// Pictures that are drawn, not generated: the fence's wire mesh and the hoop's chain net, each a tile with holes in it
// (colour and how solid it is), and each with a normal map worked out from how the wire stands up.
//
//   node tools/decals.mjs      public/assets/tex/chainlink_c.png, chainlink_n.png, chainnet_c.png, chainnet_n.png
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import sharp from 'sharp';
import { ROOT } from './lib/fal.mjs';

const TEX = join(ROOT, 'public', 'assets', 'tex');
await mkdir(TEX, { recursive: true });

/** Render an SVG of white wire on black (its height), and one of its colour, to a colour+alpha tile and a normal map. */
async function wire(name, size, heightSvg, colourSvg, bump) {
  const h = await sharp(Buffer.from(heightSvg)).resize(size, size).removeAlpha().greyscale().blur(1.1).raw().toBuffer();
  const c = await sharp(Buffer.from(colourSvg)).resize(size, size).removeAlpha().raw().toBuffer();
  const a = await sharp(Buffer.from(heightSvg)).resize(size, size).removeAlpha().greyscale().raw().toBuffer();
  const out = Buffer.alloc(size * size * 4), n = Buffer.alloc(size * size * 3);
  const at = (x, y) => h[((y + size) % size) * size + ((x + size) % size)] / 255;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = y * size + x;
    // the wire is round: lighter along its ridge, darker where it turns away
    const k = 0.62 + 0.38 * at(x, y);
    out[i * 4] = Math.round(c[i * 3] * k); out[i * 4 + 1] = Math.round(c[i * 3 + 1] * k); out[i * 4 + 2] = Math.round(c[i * 3 + 2] * k);
    out[i * 4 + 3] = Math.min(255, Math.round(a[i] * 1.6));
    const dx = (at(x + 1, y) - at(x - 1, y)) * bump, dy = (at(x, y + 1) - at(x, y - 1)) * bump, l = Math.hypot(dx, dy, 1);
    n[i * 3] = Math.round((-dx / l * 0.5 + 0.5) * 255); n[i * 3 + 1] = Math.round((dy / l * 0.5 + 0.5) * 255); n[i * 3 + 2] = Math.round((1 / l * 0.5 + 0.5) * 255);
  }
  await sharp(out, { raw: { width: size, height: size, channels: 4 } }).png({ compressionLevel: 9 }).toFile(join(TEX, `${name}_c.png`));
  await sharp(n, { raw: { width: size, height: size, channels: 3 } }).png({ compressionLevel: 9 }).toFile(join(TEX, `${name}_n.png`));
  console.log(`drew ${name}`);
}

// chain link: wires that zigzag down the fence, each hooked through its neighbours, so the holes are diamonds.
// The tile holds 4 x 4 diamonds.
{
  const S = 512, N = 4, d = S / N;
  let hi = '', col = '';
  for (let i = -1; i <= N; i++) for (let j = -1; j <= N; j++) {
    const x = i * d, y = j * d;
    // each diamond's four sides; where two wires cross, one is drawn over the other (a short dark break in the lower one)
    hi += `<path d="M${x},${y + d / 2} L${x + d / 2},${y} L${x + d},${y + d / 2} L${x + d / 2},${y + d} Z" fill="none" stroke="#fff" stroke-width="${d * 0.105}" stroke-linejoin="round"/>`;
    col += `<path d="M${x},${y + d / 2} L${x + d / 2},${y} L${x + d},${y + d / 2} L${x + d / 2},${y + d} Z" fill="none" stroke="#9aa0a3" stroke-width="${d * 0.105}" stroke-linejoin="round"/>`;
    col += `<circle cx="${x + d / 2}" cy="${y}" r="${d * 0.085}" fill="#7d8386"/><circle cx="${x}" cy="${y + d / 2}" r="${d * 0.085}" fill="#878d90"/>`;
  }
  const svg = (body, bg) => `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}"><rect width="${S}" height="${S}" fill="${bg}"/>${body}</svg>`;
  await wire('chainlink', S, svg(hi, '#000'), svg(col, '#8d9396'), 3.2);
}

// the chain net: rows of oval links, each row half a link over from the one above. The tile holds 2 links across, 2 rows down.
{
  const S = 256, d = S / 2;
  let hi = '', col = '';
  for (let r = -1; r <= 2; r++) for (let k = -1; k <= 2; k++) {
    const x = k * d + (r & 1 ? d / 2 : 0) + d / 2, y = r * d + d / 2;
    const link = (stroke, w) => `<ellipse cx="${x}" cy="${y}" rx="${d * 0.2}" ry="${d * 0.62}" fill="none" stroke="${stroke}" stroke-width="${w}" transform="rotate(${r & 1 ? 24 : -24} ${x} ${y})"/>`;
    hi += link('#fff', d * 0.15); col += link(r & 1 ? '#b9bcbd' : '#a9adaf', d * 0.15);
  }
  const svg = (body, bg) => `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}"><rect width="${S}" height="${S}" fill="${bg}"/>${body}</svg>`;
  await wire('chainnet', S, svg(hi, '#000'), svg(col, '#b0b4b6'), 3.6);
}
