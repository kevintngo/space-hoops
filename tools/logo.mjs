// The game's logo: the "SPACE HOOPS" wordmark and its compact emblem, drawn by Nano Banana 3 on flat magenta so the
// background can be keyed out, then cut, checked and shipped by tools/logo.py. Everything made lives in
// art/brand/space-hoops/ (gitignored); what the game serves goes to public/assets/brand/.
//
//   node tools/logo.mjs draw <id...> [--force]   art/brand/space-hoops/<id>.png, one picture per id (each costs $0.20;
//                                                one already on disk is skipped unless --force). Ids are the keys of
//                                                DRAWS below: round one is a-e (five directions), then the refinements.
//   node tools/logo.mjs sheet                    art/brand/space-hoops/contact.jpg: every candidate keyed, on dark and light
//   node tools/logo.mjs ship <logo> <mark> <flat> public/assets/brand/*: the lockup, the emblem, the icons and og.jpg
//                                                (as shipped: node tools/logo.mjs ship b3 m3 m2)
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { ROOT, falBanana, falUpload } from './lib/fal.mjs';

const WORK = join(ROOT, 'art', 'brand', 'space-hoops');
const file = (id) => join(WORK, `${id}.png`);

/** What every wordmark shares: the spelling, the palette, the rules, and the flat key colour. */
const WORDMARK = (idea) => `Design the title logo of a video game called "SPACE HOOPS": a one-on-one cartoon basketball game played on a half court built inside the cargo bay of a space station, retro-industrial cassette-futurism style (1970s and 80s space-programme hardware, cargo stencils, hazard stripes). The logo must look like the finished title art of a shipped console game: custom, confident letterforms with real character, professionally designed.

The logo's text is exactly the two words "SPACE HOOPS", spelled S-P-A-C-E and H-O-O-P-S, in capital letters, and nothing else: no other words, no tagline, no subtitle, no numbers, no signature, no watermark.

${idea}

Colours only from this palette: signal orange, hazard yellow, eggshell cream, muted teal, brass and amber, on gunmetal grey and deep navy. A thick, even, deep navy outline runs round the whole logo so that its outer silhouette is one clean, compact shape that reads on any background. Inside that outline the finish can be rich (bevelled enamel, brushed metal, a crisp highlight), but nothing at all extends beyond the outline: no outer glow, no drop shadow on the background, no sparkles or stars floating loose, no lens flare.

Do not draw any planet, moon, or ringed world, and no ring, orbit or ellipse around the ball. It must not resemble the logo of any real sports league, team, brand or existing game.

The background is one perfectly flat pure magenta (#ff00ff) filling the whole picture from edge to edge: no gradient, no vignette, no texture, no shadow, no frame. The logo sits in the middle, whole, with a generous empty margin of magenta on every side, and there is no magenta, pink or purple anywhere in the logo itself.`;

/** The compact emblem, drawn from the chosen wordmark (given as a reference picture). */
const EMBLEM = (idea) => `The picture shows the title logo of a video game called "SPACE HOOPS". Design its matching compact emblem, for use as an app icon and a favicon: the same style, the same colours, the same outline and finish, so that the two clearly belong together. ${idea}

It must read clearly when shrunk to 32 pixels: one bold, simple, square-ish shape, big forms, no fine detail. Do not draw any planet, moon or ringed world, and no ring, orbit or ellipse around the ball. Nothing extends beyond its thick deep navy outline: no glow, no drop shadow, no loose stars.

The background is one perfectly flat pure magenta (#ff00ff) filling the whole square from edge to edge: no gradient, no shadow, no frame. The emblem sits in the middle, whole, with an empty margin of magenta on every side, and there is no magenta, pink or purple anywhere in the emblem itself.`;

/** A redraw of a chosen candidate (given as the reference picture), kept faithful to it. */
const REFINE = `The picture is the title logo of a video game called "SPACE HOOPS". Redraw this same logo as final, professional, high-resolution title art: keep its layout, letterforms, colours, the basketball in place of the second O of HOOPS, the star glint, the gunmetal plate with hazard stripes and the deep navy outline round the whole, but make every edge crisp and every letter clean and even, with a rich glossy enamel and brass-bevel finish. The text is exactly "SPACE HOOPS" (S-P-A-C-E, H-O-O-P-S, the second O being the ball), and nothing else: no other words, no tagline, no numbers. No planet, moon or ringed world, and no ring, orbit or ellipse around the ball. Nothing extends beyond the navy outline: no outer glow, no drop shadow, no loose stars. The background stays one perfectly flat pure magenta (#ff00ff) from edge to edge, with a generous empty margin round the logo and no magenta, pink or purple inside the logo.`;

const DRAWS = {
  // round one: five directions, meant to differ
  a: { note: 'logo a stencil', aspect: '16:9', prompt: WORDMARK(`Direction: cargo stencil. Two stacked lines: "SPACE" smaller on top, in hazard yellow condensed stencil capitals (the little bridges of a spray stencil cut through each letter) on a short gunmetal plate with hazard stripes at its ends; "HOOPS" below, much bigger, in heavy condensed eggshell-cream stencil capitals with a signal-orange inline. The first O of HOOPS is a basketball (signal orange with dark seams), slightly larger than the letters. Under the second O hangs a short white basketball net, as if that O were the rim, the net drawn as part of the logo inside the outline.`) },
  b: { note: 'logo b enamel launch', aspect: '16:9', prompt: WORDMARK(`Direction: enamel badge with a launch trail. One compact lockup: "SPACE" in wide-spaced, smaller eggshell-cream capitals across the top, "HOOPS" below in huge, chunky, slightly italic condensed capitals of glossy signal-orange enamel with a brass bevelled edge, like a cloisonne pin. The O of "HOOPS" nearest the end is a basketball, and behind it a bold three-band launch trail (hazard yellow, signal orange, muted teal), like the exhaust of a rocket, sweeps up from the lower left under the word, as though the ball has just been shot. One small four-pointed star glint sits on the ball's highlight, inside the outline.`) },
  c: { note: 'logo c racing stripes', aspect: '16:9', prompt: WORDMARK(`Direction: 1970s space-programme racing stripes. "SPACE HOOPS" on one line, in heavy, rounded-corner, strongly italic condensed capitals of eggshell cream, with three parallel stripes (signal orange, hazard yellow, muted teal) running behind and through the bottom half of the letters and trailing off to the left like the livery on a vintage rocket. The first O of "HOOPS" is a basketball in signal orange with dark seams. The letters are dense and tightly spaced, with a strong rhythm.`) },
  d: { note: 'logo d rim and net', aspect: '16:9', prompt: WORDMARK(`Direction: the rim and net. A stacked lockup on a gunmetal plate shaped like a station hatch (an elongated octagon with rivets and hazard stripes along its lower edge): "SPACE" on top in condensed hazard-yellow capitals, and "HOOPS" below in bigger, heavy condensed eggshell-cream capitals. A signal-orange basketball rim sticks out from the bottom edge of the plate under "HOOPS", with a white net hanging from it, and a basketball drops into the net. Above the ball a short curved dotted trail shows the arc of its shot.`) },
  e: { note: 'logo e brass plate', aspect: '16:9', prompt: WORDMARK(`Direction: bevelled metal arcade title. "SPACE" and "HOOPS" stacked and the same width, in massive, blocky, square-cornered condensed capitals that look machined from brass and edged in amber, with a muted teal inner shadow and bright specular highlights, like a 1980s arcade title rendered in metal. Both O's of "HOOPS" are basketballs, one with a small four-pointed star glint. The two words are locked tightly together, the counters chunky and the spacing tight.`) },
  // round two: the chosen direction (b), redrawn from itself, crisper
  b2: { note: 'logo b2 refine', aspect: '16:9', refs: ['b'], prompt: `${REFINE}

Make the launch trail read unmistakably as the exhaust trail of the ball just shot upwards: three bands (hazard yellow, signal orange, muted teal) that start thin and pointed at the lower left and widen as they sweep up into the ball, ending right under it, like a rocket's trail; it must not wrap round the ball or pass behind it.` },
  b3: { note: 'logo b3 refine', aspect: '16:9', refs: ['b'], prompt: `${REFINE}

Make "HOOPS" a little heavier and more condensed so the letters lock tighter together, make "SPACE" slightly bolder so it reads at small sizes, and make the launch trail a crisp, tapering three-band exhaust trail (hazard yellow, signal orange, muted teal) that starts pointed at the lower left and sweeps up into the underside of the ball, never wrapping round it.` },
  // the emblem, drawn from the chosen wordmark
  m1: { note: 'mark m1 badge', aspect: '1:1', refs: ['b3'], prompt: EMBLEM(`The emblem is the basketball from the logo, big, with its small four-pointed star glint and its three-band launch trail (hazard yellow, signal orange, muted teal) sweeping up into it from the lower left, set on a compact deep-navy badge shaped like a rounded octagon (a station hatch) with the same brass bevelled edge and a short hazard-stripe strip along its foot. No letters, no words, no text of any kind.`) },
  m2: { note: 'mark m2 flat', aspect: '1:1', refs: ['b3'], prompt: EMBLEM(`The emblem is the basketball from the logo, big, with its small four-pointed star glint and its three-band launch trail (hazard yellow, signal orange, muted teal) sweeping up into it from the lower left, set on a compact deep-navy rounded-octagon badge with a brass edge. This version is FLAT: solid fills only, no gradients, no bevels, no highlights or shading, like an enamel pin's colour separation or an app icon, with bold, even outlines. No letters, no words, no text of any kind.`) },
  // m1's trail curls into a hook that reads as a sportswear swoosh: rejected. m3 is m2's shapes with the logo's finish.
  m3: { note: 'mark m3 enamel', aspect: '1:1', refs: ['m2', 'b3'], prompt: `The first picture is the flat emblem of a video game called "SPACE HOOPS"; the second is the game's title logo. Redraw the emblem with exactly the same composition, shapes and proportions (the same rounded-octagon badge, the same ball, star glint and straight tapering three-band trail), but with the finish of the title logo: glossy enamel colours, a bevelled brass edge, a crisp highlight on the ball, a subtle dark gunmetal texture in the navy field. Keep it bold and simple enough to read at 64 pixels. The trail stays a straight, tapering band: it must not curl or hook. No letters, no words, no text of any kind. No planet, moon or ring. Nothing extends beyond the thick deep navy outline: no glow, no shadow. The background stays one perfectly flat pure magenta (#ff00ff) from edge to edge, with an empty margin round the emblem and no magenta, pink or purple inside it.` },
};

const [cmd, ...rest] = process.argv.slice(2);
const force = rest.includes('--force');
const ids = rest.filter((a) => !a.startsWith('--'));

async function draw() {
  const unknown = ids.filter((id) => !DRAWS[id]);
  if (!ids.length || unknown.length) throw new Error(`draw takes ids from: ${Object.keys(DRAWS).join(' ')}`);
  await mkdir(WORK, { recursive: true });
  const todo = ids.filter((id) => force || !existsSync(file(id)));
  for (const id of ids) if (!todo.includes(id)) console.log(`exists ${id}.png (skipped)`);
  // references are uploaded once each
  const urls = new Map();
  for (const id of todo) for (const r of DRAWS[id].refs ?? []) if (!urls.has(r)) urls.set(r, await falUpload(file(r)));
  const results = await Promise.allSettled(todo.map((id) => {
    const d = DRAWS[id];
    return falBanana(d.prompt, file(id), { aspect: d.aspect, refs: (d.refs ?? []).map((r) => urls.get(r)), note: d.note });
  }));
  for (const [i, r] of results.entries()) console.log(r.status === 'fulfilled' ? `drew ${todo[i]}.png` : `failed ${todo[i]}: ${String(r.reason).slice(0, 300)}`);
}

const py = (...args) => execFileSync('python3', [join(ROOT, 'tools', 'logo.py'), ROOT, ...args], { stdio: 'inherit' });

if (cmd === 'draw') await draw();
else if (cmd === 'sheet') py('sheet');
else if (cmd === 'ship' && ids.length === 3) py('ship', ...ids);
else { console.log('usage: node tools/logo.mjs draw <id...> [--force] | sheet | ship <logo-id> <mark-id> <flat-mark-id>'); process.exit(1); }
