import type { Character } from './types';

export const MECH: Character = {
  id: 'mech',
  name: 'Rook',
  cloth:  `
    float crimson = smoothstep(1.7, 2.6, base.r/max(max(base.g, base.b), 1e-3))*smoothstep(0.12, 0.2, base.r);
    float cream = smoothstep(0.42, 0.56, lo)*smoothstep(1.08, 1.25, base.r/max(base.b, 1e-3));
    float suit = 1. - smoothstep(0.06, 0.13, hi);
    float knit = clamp(crimson + cream, 0., 1.);
    float band = 0.;
    float shoe = suit*0.7*(1. - knit);
    {
      float fs = vRest.z > 0. ? 1. : -1.;
      vec2 np = vec2(vRest.x*fs, vRest.y - 0.872);
      float on = step(0.03, abs(vRest.z))*step(0.3, abs(normalize(vRestN).z))*step(abs(np.x), 0.088)*step(abs(np.y), 0.083)*knit;
      #define SEG(p, a, b) { vec2 q_ = abs((p) - ((a) + (b))*0.5) - abs((b) - (a))*0.5 - 0.011; d = min(d, length(max(q_, 0.)) + min(max(q_.x, q_.y), 0.) - 0.003); }
      float d = 1.; vec2 p2 = np - vec2(-0.04, 0.), p1 = np - vec2(0.042, 0.);
      SEG(p2, vec2(-0.024, 0.054), vec2(0.024, 0.054)) SEG(p2, vec2(0.024, 0.054), vec2(0.024, 0.))
      SEG(p2, vec2(-0.024, 0.), vec2(0.024, 0.)) SEG(p2, vec2(-0.024, 0.), vec2(-0.024, -0.054)) SEG(p2, vec2(-0.024, -0.054), vec2(0.026, -0.054))
      SEG(p1, vec2(0.004, 0.054), vec2(0.004, -0.054)) SEG(p1, vec2(-0.014, 0.046), vec2(-0.004, 0.054)) SEG(p1, vec2(-0.016, -0.054), vec2(0.024, -0.054))
      #undef SEG
      float aa = max(fwidth(d), 1e-5);
      base = mix(base, vec3(0.309, 0.019, 0.019), on);
      base = mix(base, vec3(0.12, 0.008, 0.008), on*(1. - smoothstep(-aa, aa, d - 0.006)));
      base = mix(base, vec3(0.71, 0.64, 0.45), on*(1. - smoothstep(-aa, aa, d)));
    }
    float hand = 0.;
    {
      bool L = vRest.x > 0.;
      vec3 hp = vRest - (L ? vec3(0.3042, 0.5779, 0.0235) : vec3(-0.304, 0.5789, 0.025));
      vec3 ha = normalize(L ? vec3(0.003, -0.1004, -0.003) : vec3(-0.0117, -0.1014, -0.0071));
      vec3 hb = -(L ? vec3(-0.7943, -0.1375, -0.5917) : vec3(0.8031, -0.1284, -0.5819)); hb = normalize(hb - ha*dot(hb, ha));
      vec3 hl = cross(ha, hb);
      float al = dot(hp, ha), la = dot(hp, hl), ou = dot(hp, hb);
      hand = step(0.18, abs(vRest.x))*step(length(hp), 0.16)*step(vRest.y, 0.7)*suit;
      float back = smoothstep(0.005, 0.025, ou)*hand;
      vec2 q = vec2(la, al + 0.07); vec2 e = abs(q) - vec2(0.05, 0.042) + 0.014;
      float plate = length(max(e, 0.)) + min(max(e.x, e.y), 0.) - 0.014;
      vec2 k = vec2(mod(la + 0.06, 0.03) - 0.015, al + 0.006); vec2 ke = abs(k) - vec2(0.011, 0.012) + 0.006;
      float pad = max(length(max(ke, 0.)) + min(max(ke.x, ke.y), 0.) - 0.006, abs(la) - 0.06);
      float pa = max(fwidth(plate), 1e-5), ka = max(fwidth(pad), 1e-5);
      base = mix(base, vec3(0.05, 0.05, 0.055), back*(1. - smoothstep(-pa, pa, plate)));
      base = mix(base, vec3(0.006, 0.006, 0.007), back*(1. - smoothstep(-pa, pa, abs(plate) - 0.0025)));
      base = mix(base, vec3(0.006, 0.006, 0.007), back*(1. - smoothstep(-ka, ka, pad - 0.003)));
      base = mix(base, vec3(0.085, 0.085, 0.095), back*(1. - smoothstep(-ka, ka, pad)));
      float jw = fwidth(al)*1.2;
      float joint = (1. - smoothstep(0.002, 0.002 + jw, abs(al - 0.038)))*step(0., ou + 0.06) + (1. - smoothstep(0.002, 0.002 + jw, abs(al - 0.072)));
      base *= 1. - 0.75*clamp(joint, 0., 1.)*hand;
    }
    {
      float r = vRest.y/0.011, w = fwidth(r);
      float rib = smoothstep(0.5 - w, 0.5 + w, abs(fract(r) - 0.5)*2.);
      rib = mix(rib, 0.5, smoothstep(0.3, 0.6, w));
      base *= mix(1., mix(1.25, 0.5, rib), suit*(1. - hand)*(1. - knit));
    }`,
  armor: { glow: 3.2, visor: [-0.2, -0.2, 0.2, 0.06] },
  keepOut: {
    shells: [
      { name: 'helmet', bone: 'head', at: [0, 1.36, -0.005], r: [0.275, 0.27, 0.268], floor: 1.15 },
      { name: 'brow', bone: 'head', at: [0, 1.43, 0.19], r: [0.22, 0.06, 0.1] },
      { name: 'chin', bone: 'head', at: [0, 1.16, 0.1], r: [0.21, 0.07, 0.135] },
      { name: 'earL', bone: 'head', at: [0.255, 1.31, -0.01], r: [0.04, 0.085, 0.085] },
      { name: 'earR', bone: 'head', at: [-0.255, 1.31, -0.01], r: [0.04, 0.085, 0.085] },
      { name: 'padL', bone: 'armL', at: [0.18, 1.045, -0.05], r: [0.085, 0.075, 0.09], turn: [0, 0, -37] },
      { name: 'padR', bone: 'armR', at: [-0.18, 1.045, -0.05], r: [0.085, 0.075, 0.09], turn: [0, 0, 37] },
    ],
    upper: 0.07, fore: 0.086, hand: 0.075,
  },
};
