// Paint that is drawn, not pictured: the lines of a court, worked out by the shader from the court's measurements, so
// a line is sharp however close you stand and every level's court is marked the same way in its own colours. And the
// net, which every hoop has: a sleeve the shader swings and the ball pushes out.
import { DoubleSide, MeshStandardMaterial, Vector3, Vector4, type Texture } from 'three';
import { NOISE, after, head, rework, world } from '../engine/surfaces';
import type { Dims } from '../levels/types';

export type RGB = [number, number, number];
const f = (n: number): string => n.toFixed(4);
export const vec3 = (c: RGB): string => `vec3(${f(c[0])}, ${f(c[1])}, ${f(c[2])})`;

/** The clock every level's shaders share. */
export const TIME = { value: 0 };

export interface CourtPaint {
  /** the floor's paint, the key's and centre circle's, and the lines' (as light sees them, not as a screen stores them) */
  floor: RGB; key: RGB; line: RGB;
  /** how much of the paint has worn through to what is under it (0: fresh .. 1: an old street court), and how cracked it is */
  wear: number; cracks: number;
  /** how much smoother paint is than the bare floor (0: no different) */
  gloss: number;
}

/**
 * Where a court's lines and areas are, for a floor's shader (which must have vWp: see world()). It leaves: `cp`, the
 * place on the floor; `cpx`, a pixel there in metres; `cin`, `ckey`, `cmid`, each more than 0 inside the court, the
 * key and the centre circle; and `cline`, 1 on a line. What the paint looks like is each level's own business.
 */
export function courtLines(d: Dims): string {
  const c = d.court, zc = Math.sqrt(c.arcR * c.arcR - c.arcX * c.arcX);
  return /* glsl */ `
      vec2 cp = vWp.xz;
      float cpx = length(fwidth(cp))*0.7 + 1e-4;                       // a pixel, in metres
      // the areas (each more than 0 inside)
      float cin = min(${f(c.halfW)} - abs(cp.x), min(cp.y - (${f(c.baseZ)}), ${f(c.halfZ)} - cp.y));
      float ckey = min(${f(c.keyW)} - abs(cp.x), min(cp.y - (${f(c.baseZ)}), ${f(c.ftZ)} - cp.y));
      float cmid = ${f(c.ftR)} - length(cp - vec2(0., ${f(c.halfZ)}));
      // the lines: how far to the nearest
      float cd = min(abs(cin), abs(ckey));
      cd = min(cd, abs(length(cp - vec2(0., ${f(c.ftZ)})) - ${f(c.ftR)}));
      cd = min(cd, abs(cmid));
      cd = min(cd, cp.y > ${f(zc)} ? abs(length(cp) - ${f(c.arcR)}) : max(abs(abs(cp.x) - ${f(c.arcX)}), (${f(c.baseZ)}) - cp.y));
      float hx = abs(abs(cp.x) - ${f(c.keyW + 0.17)}) - 0.17;
      float hz = min(min(abs(cp.y - 0.7), abs(cp.y - 1.55)), min(abs(cp.y - 2.4), abs(cp.y - 3.05)));
      cd = min(cd, max(hx + 0.035, hz));
      float cline = 1. - smoothstep(0.035 - cpx, 0.035 + cpx, cd);`;
}

/** Mark a floor as a court in paint: its colours, its lines, where the paint has worn through and where it has cracked. */
export function paintCourt(m: MeshStandardMaterial, d: Dims, look: CourtPaint, key = 'court'): void {
  rework(m, key, (s) => {
    world(s);
    s.fragmentShader = head(s.fragmentShader, NOISE);
    s.fragmentShader = after(s.fragmentShader, '#include <map_fragment>', /* glsl */ `${courtLines(d)}
      vec3 ctex = diffuseColor.rgb;                                     // the floor itself
      float grit = clamp(dot(ctex, vec3(0.3333))/0.16, 0.4, 1.7);
      vec3 cpaint = mix(${vec3(look.floor)}, ${vec3(look.key)}, smoothstep(-cpx, cpx, max(ckey, cmid)));
      cpaint *= mix(0.8, 1., smoothstep(-0.02, 0.02, cin));             // outside the lines it is older and darker
      // wear: patches where the paint has gone, most where feet go
      float w1 = clouds2(cp*0.55 + 3.), w2 = clouds2(cp*2.3 + 11.), w3 = noise2(cp*15.);
      float worn = smoothstep(0.7, 0.9, w1*0.62 + w2*0.5 + (w3 - 0.5)*0.14);
      vec2 feet = cp - vec2(0., 1.4);
      worn = clamp(worn + 0.4*exp(-dot(feet, feet)/6.)*smoothstep(0.5, 0.75, w2), 0., 1.)*${f(look.wear)};
      float lworn = smoothstep(0.5, 0.72, w2*0.7 + w3*0.45)*${f(look.wear)};   // the lines chip in their own way
      cpaint = mix(cpaint, ${vec3(look.line)}, cline*(1. - 0.55*lworn));
      vec3 ccol = cpaint*(0.84 + 0.32*(w2 - 0.5))*mix(0.7, 1.2, clamp(grit - 0.5, 0., 1.));
      ccol = mix(ccol, ctex*0.72, worn*0.75);
      // cracks: long thin lines that wander
      vec2 cq = cp*0.22 + vec2(clouds2(cp*0.31), clouds2(cp*0.31 + 7.))*0.9;
      float crack = (1. - smoothstep(0., 0.0055 + cpx*0.06, abs(noise2(cq*1.7) - 0.5)))*smoothstep(0.44, 0.58, clouds2(cp*0.17 + 20.))*${f(look.cracks)};
      ccol *= 1. - 0.62*crack;
      diffuseColor.rgb = ccol;
      float cgloss = (1. - worn)*(1. - crack);
    `);
    s.fragmentShader = after(s.fragmentShader, '#include <roughnessmap_fragment>', `roughnessFactor *= mix(1., ${f(1 - look.gloss)}, cgloss);`);
  });
}

/** What the net's shader is told each frame (by world/court.ts): where the ball is, and how the net is swinging. */
export const NETU = { uBall: { value: new Vector3(0, -9, 0) }, uSwing: { value: new Vector4() }, uTime: TIME };

/** The net: a sleeve wearing a picture of links or cord (`map`, with see-through gaps), swung and pushed by its shader. */
export function netMaterial(d: Dims, map: Texture, normalMap: Texture, look: { metal: number; rough: number }): MeshStandardMaterial {
  const net = new MeshStandardMaterial({ map: map.clone(), normalMap: normalMap.clone(), side: DoubleSide, alphaToCoverage: true, metalness: look.metal, roughness: look.rough });
  for (const t of [net.map!, net.normalMap!]) { t.repeat.set(12, 4); t.needsUpdate = true; }
  net.userData = { cast: false, receive: false };
  const top = d.rim.y - d.rim.t;
  rework(net, 'net', (s) => {
    Object.assign(s.uniforms, NETU);
    s.vertexShader = head(s.vertexShader, 'uniform vec3 uBall; uniform vec4 uSwing; uniform float uTime;');
    s.vertexShader = after(s.vertexShader, '#include <begin_vertex>', /* glsl */ `
      float nt = clamp((${f(top)} - position.y)/${f(d.net.len)}, 0., 1.), lag = nt*nt;
      transformed.xz += uSwing.xz*lag;
      transformed.y += uSwing.y*nt;
      transformed.xz += 0.006*lag*uSwing.w*vec2(sin(uTime*23. + position.x*47.), cos(uTime*19. + position.z*43.));
      // the ball, inside, pushes the net out round itself
      float cut = ${f(d.ball * d.ball)} - (transformed.y - uBall.y)*(transformed.y - uBall.y);
      if (cut > 0. && length(uBall.xz) < ${f(d.rim.r)}) {
        vec2 off = transformed.xz - uBall.xz; float need = sqrt(cut) + 0.014, len = length(off);
        if (len < need) transformed.xz = uBall.xz + off/max(len, 1e-4)*need;
      }`);
  });
  return net;
}
