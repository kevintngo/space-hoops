import { MeshStandardMaterial } from 'three';
import { after, head, type Shader } from '../engine/surfaces';
import type { Dims } from '../levels/types';

export type RGB = [number, number, number];
const f = (n: number): string => n.toFixed(4);
export const vec3 = (c: RGB): string => `vec3(${f(c[0])}, ${f(c[1])}, ${f(c[2])})`;

export const TIME = { value: 0 };

export function courtLines(d: Dims): string {
  const c = d.court, zc = Math.sqrt(c.arcR * c.arcR - c.arcX * c.arcX);
  return  `
      vec2 cp = vWp.xz;
      float cpx = length(fwidth(cp))*0.7 + 1e-4;
      float cin = min(${f(c.halfW)} - abs(cp.x), min(cp.y - (${f(c.baseZ)}), ${f(c.halfZ)} - cp.y));
      float ckey = min(${f(c.keyW)} - abs(cp.x), min(cp.y - (${f(c.baseZ)}), ${f(c.ftZ)} - cp.y));
      float cmid = ${f(c.ftR)} - length(cp - vec2(0., ${f(c.halfZ)}));
      float cdEdge = abs(cin), cdKey = abs(ckey), cdMid = abs(cmid);
      float cdFt = abs(length(cp - vec2(0., ${f(c.ftZ)})) - ${f(c.ftR)});
      float cdArc = cp.y > ${f(zc)} ? abs(length(cp) - ${f(c.arcR)}) : max(abs(abs(cp.x) - ${f(c.arcX)}), (${f(c.baseZ)}) - cp.y);
      float hx = abs(abs(cp.x) - ${f(c.keyW + 0.17)}) - 0.17;
      float hz = min(min(abs(cp.y - 0.7), abs(cp.y - 1.55)), min(abs(cp.y - 2.4), abs(cp.y - 3.05)));
      float cdHash = max(hx + 0.035, hz);
      float cd = min(min(min(cdEdge, cdKey), min(cdFt, cdMid)), min(cdArc, cdHash));
      float cline = 1. - smoothstep(0.035 - cpx, 0.035 + cpx, cd);`;
}

export function netMaterial(look: { metal: number; rough: number; tint?: number }): MeshStandardMaterial {
  return new MeshStandardMaterial({ color: look.tint ?? 0xc9ced4, metalness: look.metal, roughness: look.rough });
}

export function own(s: Shader): void {
  s.vertexShader = head(s.vertexShader, 'varying vec3 vOp; varying vec3 vOn;');
  s.vertexShader = after(s.vertexShader, '#include <beginnormal_vertex>', 'vOn = objectNormal;');
  s.vertexShader = after(s.vertexShader, '#include <begin_vertex>', 'vOp = position;');
  s.fragmentShader = head(s.fragmentShader, 'varying vec3 vOp; varying vec3 vOn;');
}
