// The hero: a point guard in green and gold.
import type { Character } from './types';

export const GUARD: Character = {
  id: 'guard',
  name: 'The Guard',
  cloth: /* glsl */ `
    float green = smoothstep(1.25, 1.7, base.g/max(max(base.r, base.b), 1e-3));
    float gold = smoothstep(0.34, 0.5, base.r)*(1. - smoothstep(0.25, 0.42, base.b/max(base.r, 1e-3)))*(1. - green);
    float white = smoothstep(0.36, 0.55, lo);
    float sole = step(vRest.y, 0.07);
    float band = gold*step(0.19, abs(vRest.x))*step(0.56, vRest.y);                 // the wristbands
    float knit = clamp(green + gold - band, 0., 1.)*(1. - sole);
    float shoe = white*(1. - sole);`,
  face: { eyes: [0.041, 0.302, 0.151], brows: [0.091, 0.302, 0.151], mouth: [-0.074, 0.242, 0.121], beard: [-0.077, 0.242, 0.121] },
};
