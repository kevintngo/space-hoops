// Bay 07's hoop: how its board, its frame and its rim look (the model: the hoop in tools/blender/levels/station.py).
// The board is vitreous enamel on steel, eggshell, opaque: in front of the great window a pane of glass showed the stars
// and the station through it, muddled the square and the board's edge, and (drawn through three's transmission pass, a
// second picture of the whole hall at a lower size) its stars and bright struts shimmered as the eye moved. The square
// and the border are fired-on signal orange, worked out here from the board's measurements; the wear is honest: chips
// at the edges and round where the rim is bolted, the ball's grey scuffs round the square, rust weeping from the bolts
// and down from the top lip. The marquee's bulbs light the face a little, each from where it stands, and pulse with it.
// Everything on the board and the rim is painted from its own place in its own model (vOp), so nothing swims when the
// board shudders or the rim dips.
import { Color, MeshStandardMaterial, PointLight, type Object3D } from 'three';
import { LITE } from '../core/device';
import { NOISE, after, head, rework, type Shader } from '../engine/surfaces';
import { hoopLooks } from './station-materials';
import { LOOK_U } from '../engine/look';
import { TIME, own, vec3, type RGB } from '../world/paint';
import type { Dims } from './types';

const f = (n: number): string => n.toFixed(4);
const ORANGE: RGB = [0.62, 0.12, 0.018], EGGSHELL: RGB = [0.76, 0.72, 0.6], IRON: RGB = [0.03, 0.028, 0.026], RUST: RGB = [0.2, 0.065, 0.018];
const AMBER: RGB = [1.0, 0.46, 0.09];
/** the bulbs round the frame (as the model sets them): along the long sides, along the short, and how far out from the board's edge */
const BULB_X = [-0.79, 0.79], BULB_Y = [0.45, -0.45], BULB_OUT = 0.0225, BULBS = 32;

/** The last basket, read from the marquee's own shader when it is built, so the face's glow chases with its bulbs. */
const caught: { made?: { value: number }; clean?: { value: number } } = {};
const MADE = { get value(): number { return caught.made?.value ?? -99; } };
const CLEAN = { get value(): number { return caught.clean?.value ?? 0; } };

const COMMON = /* glsl */ `
uniform float uTime, uMade, uClean;
float fb2(vec2 p){ return noise2(p)*0.65 + noise2(p*2.3 + 7.)*0.35; }
float fb3(vec3 p){ return noise3(p)*0.65 + noise3(p*2.3 + 7.)*0.35; }
// where a curve or an edge is: how fast the facing turns from one pixel to the next, against how far the pixel is
float edgeAt(vec3 n, vec3 p){ return smoothstep(0.6, 4., length(fwidth(n))/(length(fwidth(p)) + 1e-4)); }
`;
function begin(s: Shader, more = ''): void {
  own(s);
  s.uniforms.uTime = TIME; s.uniforms.uMade = MADE; s.uniforms.uClean = CLEAN;
  s.uniforms.uHoopLook = LOOK_U.hoop; s.uniforms.uStill = LOOK_U.still;
  s.fragmentShader = head(s.fragmentShader, NOISE + COMMON + more);
}

/** How bright bulb u (its place round the ring, 0..1) is now: the marquee's own idle wave and its chase after a basket. */
const BULB = /* glsl */ `
uniform float uHoopLook, uStill;
float bulbK(float u){
  float t = uTime - uMade;
  // (the look pass's hoop, engine/look.ts: steady at rest; after a basket the chase alone, no strobe; none in reduced motion)
  if (uHoopLook > 0.5) return 0.85 + (uStill < 0.5 && t > 0. && t < 2.6 ? pow(fract(u*4. - t*mix(1.5, 2.6, uClean)), 5.)*mix(4., 7., uClean)*smoothstep(0., 0.12, t)*(1. - smoothstep(1.8, 2.6, t)) : 0.);
  float k = 0.55 + 0.5*pow(0.5 + 0.5*cos(6.2832*(u - uTime*0.08)), 3.);
  if (t > 0. && t < 2.6) k += (pow(fract(u*4. - t*mix(1.5, 2.6, uClean)), 5.)*mix(5., 9., uClean) + step(0.5, fract(t*7.))*1.5*(1. - smoothstep(0., 0.45, t)))*(1. - smoothstep(1.8, 2.6, t));
  return k;
}
// what one bulb at s (on the face's plane, b: its place round the ring) gives the face at p; e: how far p is in from that bulb's edge
// (the frame's lip shades the face for the first 9 cm or so)
float bulbOn(vec2 p, vec2 s, float e, float b){
  vec2 d = p - s; float h = 0.05, r2 = dot(d, d) + h*h;
  return h*inversesqrt(r2*r2*r2)*smoothstep(0.05, 0.14, e)*bulbK(b);
}`;

/** The board's face: eggshell enamel, the lines in signal orange, and its wear. */
export function boardFace(d: Dims): MeshStandardMaterial {
  const b = d.board, q = b.square, t = q[3] ?? 0.045, w2 = b.w / 2;
  // (plain enamel: no relief of its own)
  const m = new MeshStandardMaterial({ roughness: 1, metalness: 0 });
  m.envMapIntensity = 0.8;
  const sqc = q[2] - b.y0 + q[1] / 2;
  // the bolts the corner brackets are held by, whose rust runs down the face (x from the middle, y up from the lower edge)
  const weeps: [number, number, number][] = [];
  for (const sx of [-1, 1]) for (const sy of [-1, 1]) {
    const cx = sx * w2, cy = sy > 0 ? b.h : 0;
    for (const [u, v, k] of [[0.235, 0.028, 0.9], [0.028, 0.235, 0.6], [0.1, 0.1, 0.75]] as const) weeps.push([cx - sx * u, cy - sy * v, k * (sy > 0 ? 1 : 0.5) * (sx > 0 ? 1 : 0.8)]);
  }
  for (const sx of [-1, 1]) weeps.push([sx * 0.122, d.rim.y - 0.175 - b.y0, 0.7]);
  rework(m, 'station-hoop-face', (s) => {
    begin(s, BULB + 'float fRough;');
    s.fragmentShader = after(s.fragmentShader, '#include <map_fragment>', /* glsl */ `{
      vec2 bp = vec2(vOp.x, vOp.y - ${f(b.y0)});
      float bpx = length(fwidth(bp))*0.75 + 1e-4;
      // how far in from the board's edge, its corners rounded as the frame's are
      vec2 bq0 = abs(bp - vec2(0., ${f(b.h / 2)})) - vec2(${f(w2)}, ${f(b.h / 2)}) + 0.075;
      float bedge = -(length(max(bq0, 0.)) + min(max(bq0.x, bq0.y), 0.) - 0.075);
      // the lines: a band in from the frame, a hairline outside it, and the shooter's square
      float border = smoothstep(0.072 - bpx, 0.072 + bpx, bedge)*(1. - smoothstep(0.112 - bpx, 0.112 + bpx, bedge));
      float hair = smoothstep(0.046 - bpx, 0.046 + bpx, bedge)*(1. - smoothstep(0.052 - bpx, 0.052 + bpx, bedge));
      vec2 bq = abs(bp - vec2(0., ${f(sqc)})) - vec2(${f(q[0] / 2)}, ${f(q[1] / 2)});
      float bsq = max(bq.x, bq.y);
      float square = smoothstep(-${f(t)} - bpx, -${f(t)} + bpx, bsq)*(1. - smoothstep(-bpx, bpx, bsq));
      float paint = max(border, square);
      // the enamel, a little uneven, dirtier toward the frame and low down
      float n1 = fb2(bp*3.1), n2 = noise2(bp*37.), n3 = noise2(bp*90. + 5.);
      vec3 col = ${vec3(EGGSHELL)}*(0.93 + 0.1*n1);
      col = mix(col, ${vec3(ORANGE)}*(0.92 + 0.14*n1), paint);
      col = mix(col, vec3(0.03, 0.032, 0.036), hair*0.85);
      col *= (1. - 0.22*exp(-max(bedge - 0.02, 0.)/0.05))*(1. - 0.12*exp(-bp.y/0.25))*(1. - 0.1*smoothstep(0.55, 0.85, fb2(bp*1.3 + 4.)));
      // the ball's marks: grey rubber, a broken ring where it struck and a little smear below, gathered about the square
      float scuff = 0.;
      vec2 cg = bp/0.15;
      for (int i = -1; i <= 1; i++) for (int j = -1; j <= 1; j++) {
        vec2 cell = floor(cg) + vec2(float(i), float(j));
        vec2 at = (cell + 0.2 + 0.6*vec2(hash1(cell + 11.3), hash1(cell + 7.9)))*0.15;
        vec2 near = (at - vec2(0., ${f(sqc + 0.06)}))/vec2(0.5, 0.36);
        if (hash1(cell*1.7 + 3.1) > exp(-dot(near, near))*0.85) continue;
        float r = 0.055 + 0.035*hash1(cell + 2.2);
        vec2 dv = bp - at;
        dv.y += clamp(-dv.y, 0., 0.06)*0.5;
        float dd = length(dv), an = atan(dv.y, dv.x);
        float ring = smoothstep(r*0.55, r*0.9, dd)*(1. - smoothstep(r*0.9, r*1.08, dd));
        float broken = smoothstep(0.35, 0.65, noise2(vec2(an*1.6 + hash1(cell)*20., hash1(cell + 4.)*9.)));
        scuff = max(scuff, (ring*broken*0.45 + (1. - smoothstep(0., r, dd))*0.22)*(0.4 + 0.6*hash1(cell + 9.1))*(0.6 + 0.4*n2));
      }
      vec2 cloud = (bp - vec2(0., ${f(sqc + 0.02)}))/vec2(0.55, 0.4);
      col *= 1. - 0.07*exp(-dot(cloud, cloud));
      scuff *= 0.5;
      col = mix(col, col*vec3(0.52, 0.5, 0.49), scuff);
      // chips: where the edges are knocked, and round the rim's plate; dark iron in them, a ring of rust round each
      vec2 pq = abs(bp - vec2(0., ${f(d.rim.y - 0.04 - b.y0)})) - vec2(0.155, 0.135);
      float plate = length(max(pq, 0.)) + min(max(pq.x, pq.y), 0.);
      float near = exp(-max(bedge - 0.025, 0.)/0.035) + 0.8*exp(-max(plate, 0.)/0.03) + 0.25*exp(-abs(bsq + ${f(t / 2)})/0.03);
      float cn = noise2(bp*24.)*0.6 + n2*0.25 + n3*0.15;
      float chip = smoothstep(0.86, 0.875, cn + 0.3*near - 0.08);
      float halo = smoothstep(0.81, 0.86, cn + 0.3*near - 0.08)*(1. - chip);
      // rust weeping from the brackets' bolts and the rim plate's, and down from the top lip
      float weep = 0.;
      ${weeps.map(([x, y, k]) => `{ vec2 w = bp - vec2(${f(x)}, ${f(y)}); float dy = -w.y; float wid = 0.005 + dy*0.035; float wig = 0.012*sin(dy*23. + ${f(x * 7)}); weep = max(weep, ${f(k)}*step(0.012, dy)*exp(-dy/${f(0.09 + k * 0.12)})*exp(-pow((w.x - wig)/wid, 2.))*(0.6 + 0.4*noise2(vec2(w.x*60., dy*9.)))); }`).join('\n      ')}
      float topw = smoothstep(0.62, 0.95, noise2(vec2(bp.x*21., 3.)))*exp(-max(${f(b.h)} - 0.03 - bp.y, 0.)/0.13)*(0.5 + 0.5*noise2(vec2(bp.x*70., bp.y*8.)));
      weep = clamp(max(weep, topw*0.7)*(1. - paint*0.4), 0., 1.);
      col = mix(col, ${vec3(RUST)}*(0.8 + 0.5*n2), weep*0.75);
      col = mix(col, ${vec3(RUST)}*0.7, halo*0.8);
      col = mix(col, ${vec3(IRON)}*(0.8 + 0.6*n3), chip);
      diffuseColor.rgb = col;
      fRough = clamp(0.27 + 0.06*n1 + 0.05*paint + scuff*0.4 + weep*0.4 + halo*0.5 + chip*0.6, 0.08, 1.);
      // the bulbs' light on the face
      float glow = 0.;
      for (int i = 0; i < 10; i++) {
        float x = ${f(BULB_X[0])} + ${f(BULB_X[1] - BULB_X[0])}*float(i)/9.;
        glow += bulbOn(bp, vec2(x, ${f(b.h + BULB_OUT)}), ${f(b.h)} - bp.y, float(i)/${f(BULBS)});
        glow += bulbOn(bp, vec2(-x, ${f(-BULB_OUT)}), bp.y, float(i + 16)/${f(BULBS)});
      }
      for (int i = 0; i < 6; i++) {
        float y = ${f(b.h / 2)} + ${f(BULB_Y[0])} + ${f(BULB_Y[1] - BULB_Y[0])}*float(i)/5.;
        glow += bulbOn(bp, vec2(${f(w2 + BULB_OUT)}, y), ${f(w2)} - bp.x, float(i + 10)/${f(BULBS)});
        glow += bulbOn(bp, vec2(${f(-w2 - BULB_OUT)}, ${f(b.h)} - y), ${f(w2)} + bp.x, float(i + 26)/${f(BULBS)});
      }
      fGlow = glow;
    }`);
    s.fragmentShader = head(s.fragmentShader, 'float fGlow;');
    s.fragmentShader = after(s.fragmentShader, '#include <roughnessmap_fragment>', 'roughnessFactor = fRough;');
    s.fragmentShader = after(s.fragmentShader, '#include <metalnessmap_fragment>', 'metalnessFactor = 0.;');
    s.fragmentShader = after(s.fragmentShader, '#include <emissivemap_fragment>', `totalEmissiveRadiance += diffuseColor.rgb*${vec3(AMBER)}*fGlow*0.0022;`);
  });
  return m;
}

/**
 * Paint on steel, from its own place: `paint`, and bare steel where it has chipped and at its edges. The frame (gunmetal,
 * its chamfers rubbed bright), and the rim (signal orange, worn to steel along its top where the ball rolls round it).
 */
function enamel(key: string, paint: RGB, o: { chips: number; edge: number; rough: number; ring?: boolean }): MeshStandardMaterial {
  // (the steel under the paint: an even grey, no relief of its own)
  const m = new MeshStandardMaterial({ color: 0x9aa0a6, roughness: 1, metalness: 1 });
  rework(m, `station-hoop-${key}`, (s) => {
    begin(s, 'float eRough, eMetal;');
    s.fragmentShader = after(s.fragmentShader, '#include <map_fragment>', /* glsl */ `{
      vec3 en = normalize(vOn), ep = vOp;
      float edge = edgeAt(en, ep);
      vec3 pic = diffuseColor.rgb;
      float e1 = fb3(ep*5.), e2 = noise3(ep*31. + 3.), e3 = noise3(ep*90.);
      float chip = smoothstep(0.74, 0.77, e1*0.55 + e2*0.3 + e3*0.15 + edge*${f(o.edge)})*${f(o.chips)};
      float wear = 0.;
      ${o.ring ? /* glsl */ `
      // the ring: worn along its top, most at its front and back, where the ball strikes and rolls round it
      float onRing = 1. - smoothstep(0.03, 0.045, length(vec2(length(ep.xz) - ${f(0.314)}, ep.y - 2.8)));
      float ang = atan(ep.x, ep.z);
      float streak = noise2(vec2(ang*48., en.y*5.))*0.6 + noise2(vec2(ang*160., en.y*14.))*0.4;
      wear = onRing*smoothstep(0.78, 0.9, en.y*(0.5 + 0.5*pow(abs(ep.z)/0.314, 2.)) + 0.4*(streak - 0.5));
      float rubber = onRing*smoothstep(0.62, 0.8, noise2(vec2(ang*9., en.y*3.)) )*smoothstep(-0.2, 0.4, en.y)*0.5;` : 'float rubber = 0.;'}
      chip = max(chip, wear);
      vec3 col = ${vec3(paint)}*(0.85 + 0.3*fb3(ep*1.7 + 5.));
      vec3 bare = mix(vec3(dot(pic, vec3(0.333))), pic, 0.3)*1.05 + 0.08;
      col *= 1. - 0.3*smoothstep(0.5, 0.9, e1)*(1. - chip);
      col = mix(col, col*0.35, rubber);
      col = mix(col, bare, chip);
      diffuseColor.rgb = col;
      eRough = mix(${f(o.rough)} + 0.15*(e2 - 0.5) + rubber*0.3, 0.22 + 0.2*e3, chip);
      eMetal = chip;
    }`);
    s.fragmentShader = after(s.fragmentShader, '#include <roughnessmap_fragment>', 'roughnessFactor = eRough;');
    s.fragmentShader = after(s.fragmentShader, '#include <metalnessmap_fragment>', 'metalnessFactor = eMetal;');
  });
  return m;
}

/** The hoop's materials, by the names its model gives them. `marquee`: the bulbs' own, whose last basket the face's glow follows. */
export function hoopMaterials(d: Dims, marquee: MeshStandardMaterial): Record<string, MeshStandardMaterial> {
  const was = marquee.onBeforeCompile;
  marquee.onBeforeCompile = (s, r): void => {
    was.call(marquee, s, r);
    caught.made = s.uniforms.uMade as { value: number } | undefined;
    caught.clean = s.uniforms.uClean as { value: number } | undefined;
  };
  const looks = hoopLooks();
  return {
    board_face: boardFace(d),
    // the frame and the brass: the hall's material library (station-materials.ts), painted from their own place
    board_frame: looks.frame,
    rim_enamel: enamel('rim', [0.75, 0.11, 0.01], { chips: 0.3, edge: 0.35, rough: 0.55, ring: true }),
    hoop_brass: looks.brass,
  };
}

/** The light the marquee throws forward onto the rim and the net (and back onto the face): one warm point, no shadow. */
export function hoopLights(d: Dims): Object3D[] {
  if (LITE) return [];
  const o = new PointLight(new Color(1.0, 0.72, 0.45), 1.6, 3, 2);
  o.position.set(0, d.board.y0 + d.board.h + 0.12, d.board.z + 0.7);
  return [o];
}
