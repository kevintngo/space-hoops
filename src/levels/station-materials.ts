// Bay 07's material library: what each thing in the hall is made of, and how that stuff wears.
//
// One layered shader does it all (three programs: the hall's own parts, the scripted props, which carry their paint and
// how shut-in they are in the vertex colour, and the hoop's moving parts, painted from their own place). What differs
// between materials is only numbers: a clean base (a colour, how rough and metallic, and a small relief from
// public/assets/tex/matdetail.webp: sand-cast grain, orange peel, a moulding's stipple, a metal's fine grain), then
// wear, drawn from shared masks (public/assets/tex/wear_m.webp: r chips, g scratches, b runs, a grime) by rules that
// each material mixes its own way:
//   paint, powder   chips at edges and kick height to primer, then metal (powder: straight to metal, fewer, smaller),
//                   with the step of the paint's thickness in the relief and a thin worn halo round each
//   plastic         never chips: fine scratches and whitened scuffs at edges and low down
//   rubber          matte, dusty, a faint bloom
//   metal           scratches bright, polished where hands go, tarnish in what is shut in, rust only where it is wet
// and, for all of them: scratches, boot scuffs at kick height, grime in corners and low down, dust on what faces up,
// oil near machines, limescale, runs and a little green near the garden, soot over lamps, and on painted and moulded
// faces now and then a scrap of tape residue or a grease-pencil mark. The masks are laid on from two planes of the
// world (biplanar), twice, offset and mirrored, the two crossfaded over a few metres, at a size each material sets
// (scaled to each prop's own size), and each prop has its own seed (in its second uv set), so no two wear alike.
import { MeshStandardMaterial, Vector4, type Texture } from 'three';
import { NOISE, after, head, picture, rework, world, type Shader } from '../engine/surfaces';
import { own, type RGB } from '../world/paint';
import type { Dims } from './types';

/** what the stuff is: decides which wear rules apply */
export type Kind = 'paint' | 'powder' | 'plastic' | 'rubber' | 'metal';
const KIND: Record<Kind, number> = { paint: 0, powder: 1, plastic: 2, rubber: 3, metal: 4 };

export interface Finish {
  kind: Kind;
  /** its colour (paint, or the metal's own) */
  colour: RGB;
  /** props: take the colour from the vertex colour (1), or keep `colour` (0, for metals) */
  vcol?: number;
  rough: number; metal?: number; sky?: number;
  /** the small relief: how much of each (cast grain, orange peel, stipple, fine grain), one repeat every `size` m, `depth` m high */
  micro?: { cast?: number; peel?: number; stipple?: number; grain?: number; size: number; depth: number };
  /** the wear masks: one repeat every `size` m (the biggest flake is about a tenth of it) */
  size: number;
  /** chips (paint, powder) or whitened scuffs (plastic): how much, how much more at edges and how much more low down */
  chips?: number; edge?: number; low?: number;
  scratches?: number; scuffs?: number; grime?: number; dust?: number;
  rust?: number; oil?: number; polish?: number; tarnish?: number;
  /** what a chip shows first, and the metal under it; `thick`: the paint's step (m) */
  primer?: RGB; bare?: RGB; thick?: number;
  /** tape residue and grease pencil now and then */
  marks?: number;
  /** props: how much their wear varies from one to the next (some newer, some older) */
  age?: number;
  /** how much the garden's damp gets to it */
  damp?: number;
  /** hazard stripes; lines along a drawn bar; rings round a turned one; oil anywhere (not only low) */
  stripes?: boolean; drawn?: number; turned?: number; oilAnywhere?: boolean;
  /** this material's own seed (hall parts: one each) */
  seed?: number;
}

// ---- what every library material shares: the masks, the garden's damp, the hot spots ----
const T = { wear: { value: null as Texture | null }, detail: { value: null as Texture | null } };
/** the garden: a box on the deck (x0, z0, x1, z1) where it is damp */
const WET = { value: new Vector4(-12, 1.6, -9.4, 11.2) };
/** up to four hot spots (x, y, z, reach): soot above them */
const HOT = { value: [0, 1, 2, 3].map(() => new Vector4(0, -99, 0, 0.01)) };

/** Fetch the masks and reliefs (before any material is made). */
export async function fetchLibrary(): Promise<void> {
  const [w, d] = await Promise.all([picture('assets/tex/wear_m.webp', false), picture('assets/tex/matdetail.webp', false)]);
  T.wear.value = w; T.detail.value = d;
}

/** Where the damp and the heat are, from the model's marks: the grow lights over the garden, the lamps. */
export function libraryPlaces(d: Dims): void {
  const grows = Object.keys(d.marks).filter((k) => /^grow\d+$/.test(k)).map((k) => d.marks[k]);
  if (grows.length) {
    const xs = grows.map((g) => g[0]), zs = grows.map((g) => g[2]);
    const x = xs.reduce((a, b) => a + b) / xs.length;
    WET.value.set(Math.min(x, ...xs) - 1.4, Math.min(...zs) - 1.6, Math.max(x, ...xs) + 0.5, Math.max(...zs) + 1.6);
  }
  const hot = Object.keys(d.marks).filter((k) => /^lamp\d+$/.test(k)).map((k) => d.marks[k]).slice(0, 4);
  HOT.value.forEach((h, i) => { const p = hot[i]; if (p) h.set(p[0], p[1], p[2], 0.35); else h.set(0, -99, 0, 0.01); });
}

/** The masks, read from two planes of whichever three the face looks along most (biplanar); vertical planes keep up up, so runs run down. */
export const LIB_FUNCS = /* glsl */ `
vec2 libPlane(int a, vec3 p){ return a == 0 ? vec2(p.z, p.y) : a == 1 ? vec2(p.x, p.z) : vec2(p.x, p.y); }
vec4 libBip(sampler2D t, vec3 p, vec3 n){
  vec3 dx = dFdx(p), dy = dFdy(p); n = abs(n);
  int ma = (n.x > n.y && n.x > n.z) ? 0 : (n.y > n.z ? 1 : 2);
  int me = ma == 2 ? (n.x > n.y ? 0 : 1) : ma == 1 ? (n.x > n.z ? 0 : 2) : (n.y > n.z ? 1 : 2);
  vec4 a = textureGrad(t, libPlane(ma, p), libPlane(ma, dx), libPlane(ma, dy));
  vec4 b = textureGrad(t, libPlane(me, p), libPlane(me, dx), libPlane(me, dy));
  vec2 w = clamp((vec2(n[ma], n[me]) - 0.5773)/(1. - 0.5773), 0., 1.); w *= w; w *= w;
  return (a*w.x + b*w.y)/(w.x + w.y + 1e-5);
}
// the masks at a size, twice (offset, and mirrored), crossfaded over a few metres so the repeat does not show
vec4 libWear(sampler2D t, vec3 p, vec3 n, vec3 w, float S, float seed){
  vec3 off = vec3(seed*37.13, 0., seed*23.71);
  vec4 a = libBip(t, (p + off)/S, n);
  vec4 b = libBip(t, (vec3(-p.x, p.y, -p.z) + off.zyx + vec3(0.37, 0.61, 0.21)*S)/(S*1.17), n);
  return mix(a, b, smoothstep(0.36, 0.64, noise3(w*0.7 + 2. + seed*5.)));
}`;

const GLSL = /* glsl */ `
uniform sampler2D tWear, tDetail;
uniform vec4 uBase, uLook, uMicroW, uMicro, uWearA, uWearB, uWearC, uPrimer, uBare, uKind, uExtra;
uniform float uSeed;
uniform vec4 uWetBox, uHot[4];
${LIB_FUNCS}
float mH, mRough, mMetal, mOpen;
`;

/** The body of the layered shader: sets diffuseColor and mH, mRough, mMetal. */
const BODY = /* glsl */ `{
  #ifdef LIB_OWN
  vec3 P = vOp, PN = normalize(vOn);
  #else
  vec3 P = vWp, PN = normalize(vWn);
  #endif
  vec3 W = vWp, WN = normalize(vWn);
  float open = 1., seed = uSeed, flags = 1., size = 1.4;
  vec3 paint = uBase.rgb;
  #ifdef LIB_VCOL
  open = clamp(vPaintV.a, 0., 1.);
  paint = mix(uBase.rgb, vPaintV.rgb, uBase.a);
  if (vSeedV.x > 0.) { seed = fract(vSeedV.x) + 0.001; flags = floor(vSeedV.x); size = max(1. - vSeedV.y, 0.05); }
  #endif
  mOpen = open;
  float machine = mod(flags, 2.), wetPc = mod(floor(flags/2.), 2.);
  float shut = 1. - open;
  float h1 = hash1(vec2(seed*91.7, 3.1)), h2 = hash1(vec2(seed*53.3, 8.7));
  float age = mix(1., 0.3 + 1.2*h1, uKind.z);
  float S = uWearA.x*clamp(size/1.4, 0.3, 1.);
  float px = length(fwidth(P)) + 1e-6;
  float slow = noise3(W*0.45 + seed*31.), slow2 = noise3(W*1.3 + 5. + seed*7.);
  vec4 wr = libWear(tWear, P, PN, W, S, seed);
  vec4 det = libBip(tDetail, P/uMicro.x, PN);
  float hm = dot(det - 0.5, uMicroW)*uMicro.y*(1. - smoothstep(uMicro.x/512.*1.5, uMicro.x/512.*6., px));
  // edges and rims: how fast the facing turns, per metre
  float curv = length(fwidth(WN))/(length(fwidth(W)) + 1e-4);
  float edge = smoothstep(10., 50., curv);
  float y = W.y;
  float low = 1. - smoothstep(0.04, 0.5, y);
  float up = smoothstep(0.5, 0.95, WN.y);
  float side = 1. - abs(WN.y);
  // the axis a round bar runs along (the way its facing does not turn), squared to the hall's axes
  vec3 dWx = dFdx(W), dWy = dFdy(W);
  float kx = length(dFdx(WN))/(length(dWx) + 1e-5), ky = length(dFdy(WN))/(length(dWy) + 1e-5);
  vec3 ax = abs(cross(WN, normalize((kx > ky ? dWx : dWy) + 1e-6)));
  ax = ax.x > ax.y && ax.x > ax.z ? vec3(1., 0., 0.) : ax.y > ax.z ? vec3(0., 1., 0.) : vec3(0., 0., 1.);
  vec3 rest = P - ax*dot(P, ax);
  float around = rest.x + rest.y + rest.z, along = dot(P, ax);
  // the garden's damp, and soot over the lamps
  vec2 wd = max(max(uWetBox.xy - W.xz, W.xz - uWetBox.zw), 0.);
  float wet = max(1. - smoothstep(0., 0.6, length(wd)), wetPc)*0.6*uKind.w;
  float soot = 0.;
  for (int i = 0; i < 4; i++) { vec3 dh = W - uHot[i].xyz; soot += exp(-max(length(dh) - uHot[i].w, 0.)/0.3)*smoothstep(-0.15, 0.25, dh.y); }
  soot = clamp(soot, 0., 1.)*smoothstep(0.35, 0.7, wr.a + 0.3);

  float kind = uKind.x;
  float paintK = step(kind, 1.5), powder = step(0.5, kind)*paintK, plastic = step(1.5, kind)*step(kind, 2.5);
  float rubber = step(2.5, kind)*step(kind, 3.5), metalK = step(3.5, kind);

  // hazard stripes, from where the face is in the world
  if (uExtra.x > 0.5) {
    vec3 ht = abs(WN.y) > 0.9 ? vec3(1., 0., 0.) : normalize(cross(vec3(0., 1., 0.), WN)), hb = cross(WN, ht);
    float hq = (dot(P, ht) + dot(P, hb))/0.3, hpx = fwidth(hq)*1.2 + 1e-4;
    float hs = fract(hq);
    paint = mix(paint, vec3(0.016, 0.016, 0.018), smoothstep(0.5 - hpx, 0.5 + hpx, hs)*(1. - smoothstep(1. - hpx, 1., hs)));
  }
  vec3 col = paint*(0.93 + 0.12*slow)*(0.95 + 0.1*h2);
  float rough = uLook.x*(0.9 + 0.2*slow2) + (det.a - 0.5)*0.1*metalK;
  float metal = uLook.y;
  float h = hm;
  // a drawn bar's fine lines along it, a turned one's rings round it
  float lf = 1. - smoothstep(0.0006, 0.003, px);
  float dl = noise2(vec2(around*900., along*2.))*0.6 + noise2(vec2(around*2700., along*6.))*0.4;
  float tl = noise2(vec2(along*1300., around*3.))*0.6 + noise2(vec2(along*3100., around*7.))*0.4;
  float lines = (dl - 0.5)*uExtra.y + (tl - 0.5)*uExtra.z;
  h += lines*0.00005*lf; rough += lines*0.14*lf; col *= 1. + lines*0.18*lf;
  // metal: its edges burnished a little brighter
  col = mix(col, col*1.3, edge*0.45*metalK);

  // ---- chips: paint to primer, then to metal; powder straight to metal
  float region = clamp((uWearA.z*edge + uWearA.w*low + 0.15*shut)*age + (wr.a - 0.6)*0.4 + (slow - 0.5)*0.3 - 0.08, 0., 1.)*uWearA.y;
  float cf = wr.r*(0.3 + region*0.95);
  float chip = smoothstep(0.5, 0.56, cf)*paintK;
  float halo = smoothstep(0.3, 0.5, cf)*(1. - chip)*paintK;
  float deep = chip*max(smoothstep(0.6, 0.85, wr.a + region*0.4), powder);
  vec3 bare = uBare.rgb*(0.85 + 0.3*det.a);
  col = mix(col, mix(col, vec3(dot(col, vec3(0.3333))), 0.3)*1.15 + 0.015, halo*0.55);
  col = mix(col, mix(uPrimer.rgb*(0.9 + 0.2*wr.a), bare, deep), chip);
  h -= chip*uBare.a*(1. - smoothstep(S/1024.*2., S/1024.*10., px));
  rough = mix(rough, mix(0.78, 0.38, deep), chip);
  metal = mix(metal, 1., deep);

  // ---- plastic: never chips; whitened scuffs at its edges and low down
  float whiten = plastic*uWearA.y*age*clamp(edge*uWearA.z + low*uWearA.w, 0., 1.)*smoothstep(0.5, 0.85, wr.a*0.4 + slow*0.6);
  col = mix(col, col*0.55 + vec3(0.2, 0.2, 0.19), whiten*0.6); rough = mix(rough, 0.8, whiten*0.6);

  // ---- scratches: pale lines in paint and plastic, bright ones in metal (a faint haze, where too fine to see)
  float scr = smoothstep(0.25, 0.7, wr.g)*uWearB.x*age*(0.35 + 0.65*slow2)*(1. - rubber);
  float sf = 1. - smoothstep(S/1024.*1.5, S/1024.*6., px);
  vec3 scrCol = metalK > 0.5 ? col*1.6 + 0.03 : mix(col*1.2 + 0.05, uPrimer.rgb, 0.3*paintK);
  col = mix(col, scrCol, scr*mix(0.2, 0.75, sf));
  rough = mix(rough, metalK > 0.5 ? rough*0.55 : rough + 0.15, scr*sf);
  h -= scr*sf*0.00008;

  // ---- boot and ball scuffs at kick height, on faces that stand (dark rubber on pale things, rubbed pale on dark ones)
  float kick = (1. - smoothstep(0.32, 0.55, y))*smoothstep(0.02, 0.07, y)*side;
  float scuff = kick*uWearB.y*age*smoothstep(0.62, 0.92, noise3(vec3(W.x*2.5, W.y*30., W.z*2.5) + seed*9.)*0.6 + wr.a*0.3 + slow*0.3);
  bool darkFace = dot(col, vec3(0.3333)) < 0.06;
  col = mix(col, darkFace ? col*1.7 + 0.022 : col*0.35 + 0.012, scuff*0.5); rough = mix(rough, 0.85, scuff*0.5);

  // ---- hands: polished where they hold, tarnish where they do not reach
  float hand = smoothstep(0.8, 0.95, y)*(1. - smoothstep(1.25, 1.45, y));
  float polish = uWearC.z*hand*(0.35 + 0.65*max(WN.y, 0.))*(0.6 + 0.4*wr.a);
  rough = mix(rough, 0.1, polish); col = mix(col, col*1.25, polish*metalK);
  float tar = uWearC.w*clamp(shut*1.2 + (1. - edge)*0.4*smoothstep(0.4, 0.8, wr.a), 0., 1.)*(1. - polish);
  col = mix(col, col*vec3(0.34, 0.28, 0.2), tar*0.8); rough = mix(rough, 0.6, tar*0.6);

  // ---- the damp: limescale runs and crust low down, a little green where shut in; rust only on bare steel that is wet
  float runs = smoothstep(0.5, 0.85, wr.b)*smoothstep(0.35, 0.65, slow2);
  float lime = clamp(wet*(runs*side*0.6 + low*smoothstep(0.6, 0.85, wr.a)*0.5)*(1. - rubber*0.5), 0., 1.);
  col = mix(col, vec3(0.6, 0.6, 0.56), lime*0.3); rough = mix(rough, 0.85, lime*0.7); metal = mix(metal, 0., lime*0.6);
  float algae = wet*shut*shut*smoothstep(0.55, 0.85, slow*0.7 + wr.a*0.3);
  col = mix(col, col*vec3(0.55, 0.75, 0.45), algae*0.6);
  float rust = uWearC.x*clamp(max(deep, metalK)*wet*(0.4 + runs) + deep*0.2*smoothstep(0.55, 0.85, wr.a), 0., 1.);
  col = mix(col, vec3(0.2, 0.065, 0.02)*(0.7 + 0.6*wr.a), rust*0.85); rough = mix(rough, 0.9, rust); metal = mix(metal, 0., rust);

  // ---- grime where shut in and low, dust on what faces up, oil near machines, soot over the lamps
  float grime = uWearB.z*clamp(shut*shut*0.9 + low*smoothstep(0.45, 0.9, wr.a)*0.45, 0., 1.);
  col *= 1. - 0.55*grime; rough = mix(rough, 0.9, grime*0.3);
  // (a soft film that thickens slowly over metres, never blotches: the mask only frays its edge)
  float dust = uWearB.w*up*(0.4 + 0.6*open)*smoothstep(0.3, 0.9, slow*0.85 + slow2*0.25 + (wr.a - 0.5)*0.15);
  col = mix(col, vec3(0.3, 0.29, 0.26), dust*0.3); rough = mix(rough, 0.85, dust*0.6); metal = mix(metal, 0., dust*0.4);
  float oil = uWearC.y*machine*mix(1. - smoothstep(0.15, 0.9, y), 1., uExtra.w)*smoothstep(0.62, 0.85, wr.a*0.6 + noise3(W*2.3 + seed*3.)*0.6);
  col *= 1. - 0.5*oil; rough = mix(rough, 0.12, oil*0.8);
  col *= 1. - 0.6*soot; rough = mix(rough, 0.9, soot*0.5);

  // ---- now and then on a painted or moulded face: a scrap of tape residue, or a grease-pencil mark
  if (uKind.y > 0.) {
    vec3 ft = abs(WN.y) > 0.9 ? vec3(1., 0., 0.) : normalize(cross(vec3(0., 1., 0.), WN)), fu = cross(WN, ft);
    vec2 q = vec2(dot(W, ft), dot(W, fu)), c = floor(q/0.45), fq = q - (c + 0.5)*0.45;
    float hc = hash1(c + seed*13.);
    if (hc < 0.06*uKind.y && y > 0.4 && y < 2.2) {
      vec2 tq = abs(fq - (vec2(hash1(c + 1.), hash1(c + 2.)) - 0.5)*0.2) - vec2(0.025 + 0.03*hash1(c + 3.), 0.009);
      float td = max(tq.x, tq.y), tape = 1. - smoothstep(-0.0008, 0.0008, td), rim = smoothstep(-0.0025, 0., td)*tape;
      col = mix(col, col*0.85 + vec3(0.07, 0.06, 0.03), tape*0.6); col *= 1. - rim*0.45; rough = mix(rough, 0.85, tape*0.7);
    } else if (hc > 1. - 0.05*uKind.y && y > 0.6 && y < 1.9) {
      vec2 g = fq - vec2(-0.045, 0.01);
      float scrawl = (1. - smoothstep(0.001, 0.0024, abs(g.y - 0.007*sin(g.x*95. + hc*40.))))*step(0., g.x)*step(g.x, 0.09);
      float tally = (1. - smoothstep(0.0012, 0.0026, abs(fract(g.x/0.013) - 0.5)*0.013))*step(abs(g.y + 0.028), 0.012)*step(0., g.x)*step(g.x, 0.052);
      float ink = max(scrawl, tally)*(0.7 + 0.3*noise2(g*400.));
      col = mix(col, dot(col, vec3(0.3333)) > 0.2 ? vec3(0.015, 0.02, 0.04) : vec3(0.55, 0.55, 0.5), ink*0.8); rough = mix(rough, 0.5, ink);
    }
  }
  diffuseColor.rgb = col;
  mH = h;
  // no highlight sharper than a pixel can hold on thin bevels
  mRough = clamp(max(rough, 0.5*smoothstep(0.15, 0.6, length(fwidth(WN)))), 0.04, 1.);
  mMetal = clamp(metal, 0., 1.);
}`;

/** The relief worked out above, as a turn of the normal (scale-true: mH is in metres). */
const BUMP = /* glsl */ `{
  vec3 bpx = dFdx(-vViewPosition), bpy = dFdy(-vViewPosition);
  float bhx = dFdx(mH), bhy = dFdy(mH);
  vec3 r1 = cross(bpy, normal), r2 = cross(normal, bpx);
  float bdet = dot(bpx, r1);
  normal = normalize(abs(bdet)*normal - sign(bdet)*(bhx*r1 + bhy*r2));
}`;

const v3 = (c: RGB): Vector4 => new Vector4(c[0], c[1], c[2], 0);
let seeds = 0;

/** A library material. `vcol`: for the scripted props (paint and shut-in in the vertex colour, seed in the second uv);
 *  `space` 'own': painted from its own place (the hoop's parts, which move). */
export function finish(f: Finish, o: { props?: boolean; space?: 'world' | 'own' } = {}): MeshStandardMaterial {
  const vc = !!o.props, ownSpace = o.space === 'own';
  const m = new MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 1, vertexColors: vc });
  m.envMapIntensity = f.sky ?? 1;
  const mi = f.micro ?? { size: 0.1, depth: 0 };
  const u = {
    tWear: T.wear, tDetail: T.detail, uWetBox: WET, uHot: HOT,
    uSeed: { value: f.seed ?? ((++seeds * 0.618034) % 1) + 0.01 },
    uBase: { value: new Vector4(f.colour[0], f.colour[1], f.colour[2], f.vcol ?? (vc ? 1 : 0)) },
    uLook: { value: new Vector4(f.rough, f.metal ?? (f.kind === 'metal' ? 1 : 0), 0, 0) },
    uMicroW: { value: new Vector4(mi.cast ?? 0, mi.peel ?? 0, mi.stipple ?? 0, mi.grain ?? 0) },
    uMicro: { value: new Vector4(mi.size, mi.depth, 0, 0) },
    uWearA: { value: new Vector4(f.size, f.chips ?? 0, f.edge ?? 0, f.low ?? 0) },
    uWearB: { value: new Vector4(f.scratches ?? 0, f.scuffs ?? 0, f.grime ?? 0, f.dust ?? 0) },
    uWearC: { value: new Vector4(f.rust ?? 0, f.oil ?? 0, f.polish ?? 0, f.tarnish ?? 0) },
    uPrimer: { value: v3(f.primer ?? [0.3, 0.29, 0.27]) },
    uBare: { value: (() => { const b = v3(f.bare ?? [0.5, 0.51, 0.53]); b.w = f.thick ?? 0; return b; })() },
    uKind: { value: new Vector4(KIND[f.kind], f.marks ?? 0, vc ? (f.age ?? 0.8) : 0, f.damp ?? 1) },
    uExtra: { value: new Vector4(f.stripes ? 1 : 0, f.drawn ?? 0, f.turned ?? 0, f.oilAnywhere ? 1 : 0) },
  };
  const defs = `${vc ? '#define LIB_VCOL\n' : ''}${ownSpace ? '#define LIB_OWN\n' : ''}`;
  rework(m, `station-lib${vc ? '-v' : ''}${ownSpace ? '-own' : ''}`, (s: Shader) => {
    world(s);
    if (ownSpace) own(s);
    Object.assign(s.uniforms, u);
    if (vc) {
      s.vertexShader = head(s.vertexShader, 'varying vec4 vPaintV; attribute vec2 uv1; varying vec2 vSeedV;');
      s.vertexShader = after(s.vertexShader, '#include <begin_vertex>', `vSeedV = uv1;
        #if defined(USE_COLOR_ALPHA)
        vPaintV = color;
        #elif defined(USE_COLOR)
        vPaintV = vec4(color, 1.);
        #else
        vPaintV = vec4(0.5, 0.5, 0.5, 1.);
        #endif`);
      s.fragmentShader = head(s.fragmentShader, 'varying vec4 vPaintV; varying vec2 vSeedV;');
    }
    s.fragmentShader = head(s.fragmentShader, defs + NOISE + GLSL);
    s.fragmentShader = after(s.fragmentShader, '#include <color_fragment>', BODY);
    s.fragmentShader = after(s.fragmentShader, '#include <roughnessmap_fragment>', 'roughnessFactor = mRough;');
    s.fragmentShader = after(s.fragmentShader, '#include <metalnessmap_fragment>', 'metalnessFactor = mMetal;');
    s.fragmentShader = after(s.fragmentShader, '#include <normal_fragment_maps>', BUMP);
    if (vc) s.fragmentShader = after(s.fragmentShader, '#include <lights_fragment_end>', 'reflectedLight.indirectDiffuse *= 0.55 + 0.45*mOpen; reflectedLight.indirectSpecular *= 0.4 + 0.6*mOpen;');
  });
  return m;
}

/** Let a hand-written shader read the masks too (it gets tWear, LIB_FUNCS and NOISE's noise3 must be in it already). */
export function wearInto(s: Shader): void {
  s.uniforms.tWear = T.wear;
  s.fragmentShader = head(s.fragmentShader, 'uniform sampler2D tWear;');
}

// ======================================================================= the library =================================
// (colours as light sees them)
const OXIDE: RGB = [0.16, 0.05, 0.025], GREY_PRIMER: RGB = [0.3, 0.29, 0.27], STEEL: RGB = [0.52, 0.53, 0.55];
const peel = (k = 1, size = 0.07): Finish['micro'] => ({ peel: k, size, depth: 0.00004 });

/** Enamel on sheet steel: smooth, a faint orange peel; chips at edges to primer, then steel. */
export const enamel = (colour: RGB, more: Partial<Finish> = {}): Finish => ({
  kind: 'paint', colour, rough: 0.42, micro: peel(0.6), size: 0.6, chips: 0.75, edge: 0.9, low: 0.5, primer: GREY_PRIMER, bare: STEEL, thick: 0.00035,
  scratches: 0.45, scuffs: 0.5, grime: 0.6, dust: 0.6, rust: 0.4, marks: 0.6, ...more,
});
/** Powder coat: thicker, tougher, a clear orange peel; few small chips, straight to the metal. */
export const powder = (colour: RGB, more: Partial<Finish> = {}): Finish => ({
  kind: 'powder', colour, rough: 0.5, micro: peel(1, 0.05), size: 0.35, chips: 0.35, edge: 0.7, low: 0.5, primer: STEEL, bare: [0.62, 0.63, 0.65], thick: 0.0005,
  scratches: 0.3, scuffs: 0.6, grime: 0.6, dust: 0.6, rust: 0, marks: 0.5, ...more,
});
/** Moulded plastic: a fine stipple, satin; scratches and whitened scuffs, never chips. */
export const plastic = (colour: RGB, more: Partial<Finish> = {}): Finish => ({
  kind: 'plastic', colour, rough: 0.52, metal: 0, micro: { stipple: 1, size: 0.03, depth: 0.00002 }, size: 0.18, chips: 0.7, edge: 0.8, low: 0.5,
  scratches: 0.55, scuffs: 0.4, grime: 0.6, dust: 0.5, marks: 0.4, damp: 0.6, ...more,
});
/** Rubber: matte, a faint bloom, dusty on top. */
export const rubber = (colour: RGB, more: Partial<Finish> = {}): Finish => ({
  kind: 'rubber', colour, rough: 0.82, metal: 0, micro: { stipple: 0.6, size: 0.04, depth: 0.00002 }, size: 0.3, grime: 0.5, dust: 0.9, damp: 0.5, ...more,
});
/** Bare metal of a colour. */
export const bareMetal = (colour: RGB, more: Partial<Finish> = {}): Finish => ({
  kind: 'metal', colour, rough: 0.36, micro: { grain: 1, size: 0.2, depth: 0.00003 }, size: 0.45, scratches: 0.55, grime: 0.5, dust: 0.4, rust: 0.4, polish: 0.3, ...more,
});

/** The hall's parts (no vertex colour), by the names the model gives them. */
export function hallLooks(): Record<string, MeshStandardMaterial> {
  const GRAPHITE: RGB = [0.04, 0.042, 0.047], ORANGE: RGB = [0.62, 0.12, 0.018], YELLOW: RGB = [0.74, 0.46, 0.012];
  const rib = finish(enamel(GRAPHITE, { size: 1.4, primer: OXIDE, rough: 0.5, chips: 0.6, edge: 1, low: 0.2, scuffs: 0, dust: 0.7, marks: 0, rust: 0.3 }));
  return {
    // structure: heavy graphite enamel over red-oxide primer, centimetre chips on its arrises
    rib, rib_hi: rib,
    // the crane: signal orange enamel, chipped where it is struck, grease about its trolley and hook
    crane: finish(enamel(ORANGE, { size: 1.0, chips: 0.8, edge: 1, low: 0, scuffs: 0, oil: 0.55, oilAnywhere: true, dust: 0.8, marks: 0.3, rust: 0.2 })),
    // hazard plates: striped enamel, kicked and scuffed through low down
    hazard: finish(enamel(YELLOW, { stripes: true, size: 0.7, chips: 0.75, edge: 0.9, low: 0.9, scuffs: 1, rough: 0.48, marks: 0.2 })),
    // bright steel: frames, brackets, bolts, the mast; ground and satin, fine grain, scratched, rust only where wet
    steel: finish(bareMetal([0.6, 0.61, 0.63], { rough: 0.34, oil: 0.15 })),
    // dark steel: the kerb, the kick plates, housings: black powder coat, rubbed pale where boots hit it
    steel_dark: finish(powder([0.03, 0.032, 0.036], { size: 0.6, chips: 0.45, low: 0.8, scuffs: 1, oil: 0.35, marks: 0.2 })),
    // pipe runs: grey enamel on steel pipe; dust on top, chips at flanges
    pipe: finish(enamel([0.15, 0.16, 0.17], { size: 0.55, primer: OXIDE, chips: 0.6, edge: 1, low: 0.2, dust: 0.9, marks: 0.3, rust: 0.5 })),
    // drawn steel tube (the rails): fine lines along it, polished bright where hands and balls go
    rail_tube: finish(bareMetal([0.64, 0.65, 0.67], { rough: 0.3, drawn: 1, polish: 1, scuffs: 0.6, scratches: 0.6, grime: 0.3, dust: 0.3, rust: 0.3, micro: { grain: 0.4, size: 0.2, depth: 0.00002 } })),
    // sand-cast fittings: shoes, valve bodies, tees; pebbly, dark, burnished on their edges
    cast: finish(bareMetal([0.22, 0.22, 0.23], { rough: 0.62, micro: { cast: 1, size: 0.1, depth: 0.0005 }, scratches: 0.25, grime: 0.7, dust: 0.6, polish: 0.15, rust: 0.4 })),
    // zinc-plated chain
    chain: finish(bareMetal([0.52, 0.52, 0.5], { rough: 0.4, polish: 0.5, grime: 0.7, size: 0.2 })),
    // brass: turned, tarnished in its recesses, bright where touched
    brass: finish(bareMetal([0.78, 0.55, 0.27], { rough: 0.28, turned: 1, tarnish: 0.85, polish: 0.7, grime: 0.3, rust: 0, size: 0.25, micro: { grain: 0.5, size: 0.1, depth: 0.00002 } })),
    // the ceiling: dark enamel, dusty, sooted over the lamps
    ceiling: finish(enamel([0.045, 0.047, 0.052], { size: 2.0, chips: 0.25, edge: 0.6, low: 0, rough: 0.7, scuffs: 0, dust: 0, marks: 0, rust: 0.1 })),
    // cables and hoses: rubber
    cable: finish(rubber([0.012, 0.012, 0.013])),
    cable_red: finish(rubber([0.1, 0.004, 0.003], { rough: 0.7 })),
  };
}

/** The scripted props (vertex colour), by the names stationprops.py gives them. */
export function propLooks(): Record<string, MeshStandardMaterial> {
  const p = { props: true };
  return {
    // enamel on steel: tanks, drums, machine bodies
    prop_paint: finish(enamel([1, 1, 1], { size: 0.5, oil: 0.5, age: 1 }), p),
    // powder coat: racks, lockers, cabinets, panels
    prop_powder: finish(powder([1, 1, 1], { age: 0.8 }), p),
    // moulded plastic: housings, caps, seats, keys, signs
    prop_plastic: finish(plastic([1, 1, 1], { age: 0.9 }), p),
    // rubber: feet, tyres, bumpers, grips
    prop_rubber: finish(rubber([1, 1, 1]), p),
    // sand-cast fittings (their colour is their own)
    prop_cast: finish(bareMetal([0.24, 0.24, 0.25], { vcol: 0, rough: 0.62, micro: { cast: 1, size: 0.08, depth: 0.0004 }, scratches: 0.25, grime: 0.7, dust: 0.6, size: 0.3 }), p),
    // aluminium extrusion, anodised (its tint from the vertex colour)
    prop_alu: finish(bareMetal([0.7, 0.71, 0.72], { vcol: 1, rough: 0.34, scratches: 0.7, polish: 0.4, rust: 0, size: 0.3, micro: { grain: 1, size: 0.12, depth: 0.00002 } }), p),
  };
}

/** The hoop's frame and brass, painted from their own place (they shudder with the board). */
export function hoopLooks(): { frame: MeshStandardMaterial; brass: MeshStandardMaterial } {
  return {
    frame: finish(enamel([0.05, 0.056, 0.064], { size: 0.45, chips: 0.5, edge: 0.8, low: 0, rough: 0.42, scuffs: 0, dust: 0.3, marks: 0, rust: 0.15, scratches: 0.35 }), { space: 'own' }),
    brass: finish(bareMetal([0.8, 0.57, 0.28], { rough: 0.26, turned: 1, tarnish: 0.7, polish: 0.6, grime: 0.25, rust: 0, size: 0.2, dust: 0.2 }), { space: 'own' }),
  };
}

