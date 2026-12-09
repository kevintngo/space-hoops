// The printed things stuck on the cargo bay's props: placards, labels, plates, dials, posters, boards, lit signs.
// Each sheet is one picture of many decals on flat magenta, made with Nano Banana 3; tools/baydecals.py cuts the magenta
// away, crops each decal, and packs the ones named in tools/baydecals.json into one atlas:
//   public/assets/props/bay-decals.webp   the atlas (colour and alpha)
//   tools/blender/decals.json             where each decal is in it, for tools/blender/stationprops.py
//
//   node tools/baydecals.mjs draw [sheet...]   make the sheets that are missing (art/decals/sheet-<id>.png); --again remakes
//   node tools/baydecals.mjs cut               cut every sheet into art/decals/cut/<id>-<nn>.png and a numbered contact sheet
//   node tools/baydecals.mjs pack              pack the atlas from tools/baydecals.json
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { ROOT, falBanana } from './lib/fal.mjs';

const OUT = join(ROOT, 'art/decals');

const STYLE = `Every item is drawn perfectly flat and front-on, as flat printed artwork ready to be cut out: orthographic, no perspective, no tilt, no shadow, no drop shadow, no glare, no reflections, no wall or surface behind it, not a photograph of a room and not a mock-up. Every item has crisp clean outer edges and sits whole inside the picture; the items do not touch or overlap one another and there are wide, even gaps of plain background between them. The background is one perfectly flat, uniform, pure magenta (#FF00FF) with nothing else on it: no grid lines, no labels, no numbers, no captions. The design language is 1970s and 1980s industrial space-station graphics, cassette futurism: bold condensed sans-serif and stencil lettering, simple strong pictograms, flat inks in signal orange, hazard yellow, black, eggshell cream, muted teal and a little red. The print is lightly scuffed and a little faded, as on equipment that has been used for years, but all lettering is sharp and spelled exactly as written here, with no other words added. There is no magenta, pink or purple anywhere inside the items themselves.`;

const SHEETS = {
  A: {
    aspect: '1:1',
    prompt: `A sheet of sixteen separate small printed decals and plates for industrial equipment, laid out in a neat grid of four columns and four rows. ${STYLE}

Row 1, left to right:
1. A red diamond-shaped hazard placard (a square standing on its corner) with a thin white inner border, a white flame pictogram, the words "FLAMMABLE GAS" and the numeral "2" in its bottom corner.
2. A green diamond-shaped hazard placard with a thin white inner border, a white gas-cylinder pictogram, the words "NON-FLAMMABLE GAS" and the numeral "2" in its bottom corner.
3. A yellow rectangular warning sign with a black border: a black triangle holding a lightning bolt, and the words "DANGER" and "HIGH VOLTAGE".
4. A round prohibition sign: a red ring and red diagonal bar over a black burning match on white, with the words "NO OPEN FLAME" curved round the lower edge.

Row 2, left to right:
5. A yellow rectangular safety sign with a black border: a black forklift pictogram and the words "KEEP CLEAR" and "LOADER CROSSING".
6. A white paper shipping label, taller than wide, with rounded corners: a large barcode, the big routing code "B-07", the small lines "CARGO BAY 07 · DECK C" and "MASS 1250 KG", and a block of punched-card dots.
7. A cream rectangular sticker printed in orange: a wine-glass pictogram, two upward arrows, and the words "FRAGILE" and "THIS SIDE UP".
8. A round embroidered mission patch with a stitched border: a basketball in orbit round a ring, small stars, and the words "CARGO BAY 07" round the top and "AFTER-SHIFT LEAGUE" round the bottom, in navy, orange and cream thread.

Row 3, left to right:
9. The round face of a pressure gauge, with no needle and no casing: cream, with black tick marks numbered 0 to 10 round a three-quarter arc, a red band from 8 to 10, and the small words "PRESSURE" and "BAR x10".
10. The round face of an electrical meter, with no needle and no casing: black, with amber tick marks numbered 0, 200, 400, 600 round a three-quarter arc and the word "VOLTS".
11. A brushed brass maker's plate, wider than tall, with a rivet in each corner and engraved black lettering: "HELION POWER WORKS", "GENERATOR UNIT G-7", "400 V · 60 KW · SER. 0077".
12. A yellow rectangular equipment plate, wider than tall, with black lettering "LOADER 03" and "MAX LOAD 2000 KG" above a row of black and yellow chevrons.

Row 4, left to right:
13. A cream rectangular label, wider than tall, printed in teal: a space-helmet pictogram and the words "EVA SUIT 2" and "CHECK SEALS BEFORE EGRESS".
14. A cream rectangular label, wider than tall, printed in green: a leaf pictogram and the words "HYDROPONICS · RACK B" and "LETTUCE  TOMATO  BASIL".
15. A black engraved nameplate, much wider than tall, with amber lettering: "OFFICIAL SCORER".
16. A cream rectangular label, wider than tall, printed in black and orange: a basketball pictogram and the words "GAME BALLS" and "RETURN AFTER USE".`,
  },
  B: {
    aspect: '16:9',
    prompt: `A sheet of four separate paper posters standing side by side in one row, each poster an upright rectangle exactly two wide by three tall, all the same size. ${STYLE} Each poster is a screen print in three or four flat inks on cream paper with a thin cream margin, slightly faded with a few soft creases, and its four corners are square.

Left to right:
1. A game-night poster in navy, signal orange and cream: an orange basketball arcing toward a hoop bolted to a crane arm, in front of a huge window full of stars. Lettering: "PICK-UP GAMES" very large, then "CARGO BAY 07", then "EVERY SHIFT END · FIRST TO 11".
2. A workplace safety poster in hazard yellow, black and cream: a bold simplified figure of a worker in a space suit whose boots grip the deck, a tether line running from the belt. Lettering: "MAG BOOTS ON." and "CHECK YOUR TETHER."
3. A dock workers' guild poster in muted teal, signal orange and cream: a heroic simplified worker shouldering a cargo crate under a ring of stars. Lettering: "CARGO HANDLERS LOCAL 7" and "WE KEEP THE STARS MOVING".
4. A canteen advertisement in red, black and cream: a steaming bowl of noodles with chopsticks. Lettering: "HOT NOODLES" very large, then "DECK C CANTEEN", then "OPEN ALL SHIFTS".`,
  },
  C: {
    aspect: '1:1',
    prompt: `A sheet of seven separate flat items for a space station cargo bay, in three rows. ${STYLE}

Top row, two long signs side by side:
1. A back-lit sign panel four times as wide as it is tall: glowing cream lettering "HOT NOODLES · COLD DRINKS" on a deep red panel with a thin cream line round it.
2. A back-lit sign panel three times as wide as it is tall: a green panel with a white running-figure pictogram, a white arrow pointing right and the white lettering "AIRLOCK 2".

Middle row, two boards side by side, each four wide by three tall:
3. A coach's whiteboard in a thin aluminium frame: a basketball half-court drawn in black marker, with a play marked on it in blue circles, red crosses and curved arrows, and the handwritten notes "BOX OUT!" and "NEXT GAME: SHIFT B".
4. A cork notice board in a thin wooden frame, covered with pinned papers: a duty roster ruled into a grid, a league table headed "LADDER" with tally marks, a handwritten note "LOST: ONE LEFT GLOVE", a small faded photograph of a five-a-side team, and a yellow memo. Coloured pins.

Bottom row, three upright panels side by side:
5. The lit window of a vending machine seen straight on, three wide by four tall, with a thin dark frame: five shelves crowded with drink cans, bottles and noodle cups in orange, teal, cream and red packaging with tiny made-up labels, against a dark interior lit from above.
6. A safety instruction placard, one wide by two tall, in red, black and cream: the heading "EMERGENCY DECOMPRESSION" above four numbered pictogram steps stacked one under another.
7. A tall narrow scoreboard-style banner, one wide by three tall, in navy, orange and cream: a basketball above the lettering "HOME COURT" set vertically, one letter under another.`,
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
    await falBanana(s.prompt, file, { aspect: s.aspect, note: `decal sheet ${id}` });
    console.log(`sheet ${id}: ${file}`);
  }));
} else if (cmd === 'cut' || cmd === 'pack') {
  execFileSync('python3', [join(ROOT, 'tools/baydecals.py'), cmd, ROOT, ...ids], { stdio: 'inherit' });
} else {
  console.log('node tools/baydecals.mjs draw|cut|pack');
}
