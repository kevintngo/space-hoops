// Sundown: the home court. A neighbourhood half court at the end of a warm day: teal blacktop with a clay key, a
// painted block wall behind the hoop, chain-link all round, a bench, bleachers and one street lamp. It stands on its
// own slab in the evening sky. (Its model: tools/blender/levels/sundown.py.)
import { Color, DoubleSide, MeshDepthMaterial, MeshStandardMaterial, SpotLight, type Material, type Object3D } from 'three';
import { NOISE, after, fetchTile, head, picture, rework, sized, surface, world } from '../engine/surfaces';
import { netMaterial, paintCourt, vec3, type RGB } from '../world/paint';
import type { Dims, Level } from './types';

// paint, as light sees it (not as a screen stores it)
const TEAL: RGB = [0.034, 0.2, 0.182], CLAY: RGB = [0.44, 0.098, 0.05], CREAM: RGB = [0.78, 0.68, 0.5], GOLD: RGB = [0.76, 0.39, 0.03];

/** The wall behind the hoop: a mural in four colours over painted block, chipped along the ground. */
function paintWall(m: MeshStandardMaterial): void {
  rework(m, 'sundown-wall', (s) => {
    world(s);
    s.fragmentShader = head(s.fragmentShader, NOISE + `const vec3 TEAL = ${vec3(TEAL)}, CLAY = ${vec3(CLAY)}, CREAM = ${vec3(CREAM)}, GOLD = ${vec3(GOLD)};`);
    s.fragmentShader = after(s.fragmentShader, '#include <map_fragment>', /* glsl */ `
      if (vWn.z > 0.5) {
        vec2 wp = vWp.xy;                                               // along the wall, and up it
        float wpx = length(fwidth(wp))*0.7 + 1e-4;
        vec3 wtex = diffuseColor.rgb;
        float edge = (clouds2(wp*3.1) - 0.5)*0.06;                      // an edge painted by hand wavers
        float lean = wp.x - wp.y*1.25;                                  // the bands lean
        float kSun = smoothstep(-wpx, wpx, 1.78 - length(wp - vec2(-4.3, 0.)) + edge);
        float kA = smoothstep(-wpx, wpx, lean + 3.0 + edge)*(1. - smoothstep(-wpx, wpx, lean + 0.6 + edge));
        float kB = smoothstep(-wpx, wpx, lean + 0.6 + edge)*(1. - smoothstep(-wpx, wpx, lean - 2.6 + edge));
        float kC = smoothstep(-wpx, wpx, lean - 2.6 + edge)*(1. - smoothstep(-0.05, 0.05, lean - 7.5 + edge*9.));
        float kMoon = smoothstep(-wpx, wpx, 0.66 - length(wp - vec2(5.15, 1.22)) + edge*0.4)*kC;
        vec3 wpaint = GOLD; float on = kSun;
        wpaint = mix(wpaint, TEAL*1.15, kA); wpaint = mix(wpaint, CLAY, kB); wpaint = mix(wpaint, TEAL*1.15, kC); wpaint = mix(wpaint, CREAM, kMoon);
        on = max(on, max(kA, max(kB, kC)));
        // chips: where the paint has let go of the block, most near the ground
        float chips = smoothstep(0.73, 0.8, clouds2(wp*4.6 + 2.) + 0.3*exp(-wp.y*2.6));
        on *= 1. - chips;
        diffuseColor.rgb = mix(wtex, wpaint*(wtex/0.7), on*0.95);
      }
    `);
  });
}

export const SUNDOWN: Level = {
  id: 'sundown',
  name: 'Sundown',
  sky: {
    sun: [-0.82, 0.55, 0.16], sunColour: [1.0, 0.7, 0.44], sunPower: 4.6,
    bands: [[1.5, 0.92, 0.5], [1.25, 0.66, 0.52], [0.95, 0.56, 0.62], [0.5, 0.46, 0.78], [0.3, 0.36, 0.72]],
    below: [0.62, 0.4, 0.5], ground: [0.5, 0.33, 0.24],
    glow: [1.3, 0.72, 0.3],
    clouds: 1, cloudLit: [1.75, 1.02, 0.62], cloudShade: [0.62, 0.4, 0.56],
    stars: 0,
    skyLight: [0.78, 0.62, 0.86], skyPower: 1.05, rim: [0.62, 0.6, 1.0], rimPower: 0.9,
    haze: [0.95, 0.6, 0.45], hazeDensity: 0.0052,
    mirror: 0.55,
  },

  async dress(dims: Dims): Promise<Record<string, Material>> {
    const [link, linkN, chain, chainN] = await Promise.all([
      picture('assets/tex/chainlink_c.png', true), picture('assets/tex/chainlink_n.png', false), picture('assets/tex/chainnet_c.png', true), picture('assets/tex/chainnet_n.png', false),
      ...['asphalt', 'sidewalk', 'block', 'planks', 'steel', 'padding', 'board'].map(fetchTile),
    ]);
    const court = surface('asphalt', 2.2);
    paintCourt(court, dims, { floor: TEAL, key: CLAY, line: CREAM, wear: 1, cracks: 1, gloss: 0.26 }, 'sundown-court');
    court.userData = { cast: false };
    const wall = surface('block', 2.0, { bump: 1.2 });
    paintWall(wall);
    // the fence: its wire is a picture with gaps, so its shadow is drawn from the same picture
    const fence = new MeshStandardMaterial({ map: sized(link, 0.5), normalMap: sized(linkN, 0.5), side: DoubleSide, alphaToCoverage: true, metalness: 0.75, roughness: 0.5 });
    fence.userData = { shade: new MeshDepthMaterial({ map: fence.map, alphaTest: 0.45 }) };
    const sidewalk = surface('sidewalk', 2.4);
    sidewalk.userData = { cast: false };
    const bulb = new MeshStandardMaterial({ color: 0xfff0d0, emissive: new Color(1, 0.76, 0.42), emissiveIntensity: 7 });
    bulb.userData = { cast: false, receive: false };
    return {
      court, wall, sidewalk,
      concrete: surface('sidewalk', 3.3, { tint: 0xe2d8cc, bump: 0.5 }),
      steel: surface('steel', 1.1),
      steel_dark: surface('steel', 0.9, { tint: 0x7a7066 }),
      chainlink: fence,
      padding: surface('padding', 0.9),
      board: surface('board', 2.6, { bump: 0.3 }),
      boardpaint: new MeshStandardMaterial({ color: 0xb23e22, roughness: 0.55 }),
      rim: surface('steel', 0.45, { tint: 0xf0602a, metal: 0.4, rough: 0.9 }),
      net: netMaterial(dims, chain, chainN, { metal: 0.85, rough: 0.36 }),
      planks: surface('planks', 1.5),
      bulb,
    };
  },

  /** The street lamp in the corner. */
  extras(dims: Dims): Object3D[] {
    const at = dims.marks.lamp;
    const lamp = new SpotLight(new Color(1.0, 0.72, 0.4), 60, 16, 1.05, 0.7, 1.6);
    lamp.position.set(at[0], at[1], at[2]);
    lamp.target.position.set(at[0] + 0.6, 0, at[2] + 1.2);
    return [lamp, lamp.target];
  },
};
