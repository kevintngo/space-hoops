// Paint that is drawn, not pictured: the lines of a court, worked out by the shader from the court's measurements, so
// a line is sharp however close you stand and every level's court is marked the same way in its own colours. And the
// board's lines, worked out the same way, for a board that is a pane of glass (or of anything else a level likes).
import { MeshPhysicalMaterial, MeshStandardMaterial, ShaderChunk, type Texture } from 'three';
import { LITE } from '../core/device';
import { NOISE, after, head, rework, world, type Shader } from '../engine/surfaces';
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
 * key and the centre circle; `cd`, how far it is to the nearest line's middle (and to the nearest of each kind:
 * `cdEdge` the court's own edge, `cdKey` the key's, `cdFt` the free-throw circle, `cdMid` the centre circle, `cdArc`
 * the three-point line, `cdHash` the marks along the key); and `cline`, 1 on a line. What the paint looks like is
 * each level's own business.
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
      float cdEdge = abs(cin), cdKey = abs(ckey), cdMid = abs(cmid);
      float cdFt = abs(length(cp - vec2(0., ${f(c.ftZ)})) - ${f(c.ftR)});
      float cdArc = cp.y > ${f(zc)} ? abs(length(cp) - ${f(c.arcR)}) : max(abs(abs(cp.x) - ${f(c.arcX)}), (${f(c.baseZ)}) - cp.y);
      float hx = abs(abs(cp.x) - ${f(c.keyW + 0.17)}) - 0.17;
      float hz = min(min(abs(cp.y - 0.7), abs(cp.y - 1.55)), min(abs(cp.y - 2.4), abs(cp.y - 3.05)));
      float cdHash = max(hx + 0.035, hz);
      float cd = min(min(min(cdEdge, cdKey), min(cdFt, cdMid)), min(cdArc, cdHash));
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

/** The net's links (world/chain.ts): steel, as bright and as smooth as the level says. (`map` and `normalMap` are not used: the net is not a picture of chain any more.) */
export function netMaterial(_d: Dims, _map: Texture | null, _normalMap: Texture | null, look: { metal: number; rough: number; tint?: number }): MeshStandardMaterial {
  return new MeshStandardMaterial({ color: look.tint ?? 0xc9ced4, metalness: look.metal, roughness: look.rough });
}

/** Give a shader each point's place and facing in its own object, as it was built: vOp, vOn. (What is hung and swings keeps its paint where it is.) */
export function own(s: Shader): void {
  s.vertexShader = head(s.vertexShader, 'varying vec3 vOp; varying vec3 vOn;');
  s.vertexShader = after(s.vertexShader, '#include <beginnormal_vertex>', 'vOn = objectNormal;');
  s.vertexShader = after(s.vertexShader, '#include <begin_vertex>', 'vOp = position;');
  s.fragmentShader = head(s.fragmentShader, 'varying vec3 vOp; varying vec3 vOn;');
}

/**
 * Where a board's lines are, for the board's own shader (which must have vOp and vOn: see own()). It leaves: `bp`,
 * the place on the board (x across from its middle, y up from its lower edge); `bpx`, a pixel there in metres; `bedge`,
 * how far in from the board's edge; `bsq`, less than 0 inside the shooter's square; and `bline`, 1 on a line (the band
 * round the edge, and the square), on both of the board's faces. What the lines are made of is each level's business.
 */
export function boardLines(d: Dims): string {
  const b = d.board, q = b.square, t = q[3] ?? 0.045;
  return /* glsl */ `
      vec2 bp = vec2(vOp.x, vOp.y - ${f(b.y0)});
      float bpx = length(fwidth(bp))*0.7 + 1e-4;
      float bedge = min(${f(b.w / 2)} - abs(bp.x), min(bp.y, ${f(b.h)} - bp.y));
      vec2 bq = abs(bp - vec2(0., ${f(q[2] - b.y0 + q[1] / 2)})) - vec2(${f(q[0] / 2)}, ${f(q[1] / 2)});
      float bsq = max(bq.x, bq.y);
      float bline = max(1. - smoothstep(0.06 - bpx, 0.06 + bpx, bedge), smoothstep(-${f(t)} - bpx, -${f(t)} + bpx, bsq)*(1. - smoothstep(-bpx, bpx, bsq)));
      bline *= step(0.5, abs(vOn.z));`;
}

export interface BoardGlass {
  /** what the pane does to what is seen through it, and its lines' paint (as light sees them) */
  tint: RGB; line: RGB;
  /** how scuffed and dusty it is (0: new .. 1: an old street court's), and how much its paint has chipped */
  scuff: number; chips: number;
}
/**
 * A board that is a pane: what is behind it is seen through it, a little softened, more so where it is scuffed and
 * dusty (most along its frame, and round the square where the ball is banked off it). Its lines are paint on it.
 * (On a small machine what is behind is not drawn a second time to be bent and softened: the pane is only thin.)
 */
export function glassBoard(d: Dims, look: BoardGlass, key = 'board-glass'): MeshPhysicalMaterial {
  const m = new MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.08, metalness: 0, ior: 1.32, thickness: d.board.d, transmission: LITE ? 0 : 1, transparent: LITE, specularIntensity: 1 });
  m.envMapIntensity = 1.5;
  m.userData = { cast: false };
  const q = d.board.square;
  rework(m, key + (LITE ? '-lite' : ''), (s) => {
    own(s);
    s.fragmentShader = head(s.fragmentShader, NOISE + 'float bHaze = 0., bPaint = 0.;');
    s.fragmentShader = after(s.fragmentShader, '#include <map_fragment>', /* glsl */ `${boardLines(d)}
      // scuffs: long smears, finer scratches, and where the ball strikes round the square
      vec2 bm = bp - vec2(0., ${f(q[2] - d.board.y0 + q[1] * 0.45)});
      float bnear = exp(-dot(bm, bm)/0.42);
      float bs = clouds2(bp*vec2(1.6, 4.2) + 3.)*0.62 + clouds2(bp*9. + 11.)*0.34 + bnear*0.3;
      float bscratch = smoothstep(0.93, 1., noise2(vec2(dot(bp, vec2(0.83, 0.56))*7., dot(bp, vec2(-0.56, 0.83))*170.)))*smoothstep(0.35, 0.7, clouds2(bp*1.3 + 7.));
      float bdust = exp(-bedge*7.5)*(0.55 + 0.45*noise2(bp*23.)) + 0.25*exp(-bp.y*5.);
      bHaze = clamp(0.07 + (smoothstep(0.52, 0.86, bs)*0.75 + bscratch*0.6 + bdust*0.8)*${f(look.scuff)}, 0., 1.)*step(0.5, abs(vOn.z));
      // the paint: chipped, most where the ball strikes
      float bchip = smoothstep(0.6, 0.68, clouds2(bp*14. + 40.) + 0.12*bnear)*${f(look.chips)};
      bPaint = bline*(1. - bchip);
      diffuseColor.rgb = mix(mix(${vec3(look.tint)}, vec3(0.86, 0.88, 0.86), bHaze*0.5), ${vec3(look.line)}*(0.9 + 0.2*noise2(bp*31.)), bPaint);
      ${LITE ? 'diffuseColor.a *= mix(0.16 + 0.5*bHaze, 0.97, bPaint);' : ''}
    `);
    s.fragmentShader = after(s.fragmentShader, '#include <roughnessmap_fragment>', 'roughnessFactor = mix(mix(0.06, 0.6, bHaze), 0.7, bPaint);');
    if (!LITE) {
      const chunk = ShaderChunk.transmission_fragment, mark = 'material.transmission = transmission;';
      if (!chunk.includes(mark)) throw new Error('the pane: three no longer sets transmission where it did');
      s.fragmentShader = s.fragmentShader.replace('#include <transmission_fragment>', chunk.replace(mark, 'material.transmission = transmission*(1. - 0.93*bPaint)*(1. - 0.42*bHaze);'));
    }
  });
  return m;
}
