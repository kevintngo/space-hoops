// Bay 07: a cargo bay in a freight station in deep space, made over into a court by its crew. A nave of steel rib
// frames marching to one great octagonal window on nothing but stars; the hoop stands before it like an altar piece.
// The key light is the near star, outside: one hard cold shaft comes in through the window and lies across the court
// in a long patch, and the hoop, the rails, the crane and the players throw long shadows down the deck toward the eye.
// Round it, warm work-lights in pools, caged bulbs, amber readouts, the marquee round the board; red beacons, a pink
// grow light over the garden, green leaves. The deck is polished steel and mirrors it all.
// (Its model: tools/blender/levels/station.py. Its contract: what every name here means.)
import {
  AdditiveBlending, Box3, BufferAttribute, BufferGeometry, Color, DoubleSide, HalfFloatType, LinearFilter, LinearMipmapLinearFilter, LinearSRGBColorSpace, Matrix4, Mesh,
  MeshStandardMaterial, Object3D, PerspectiveCamera, Plane, PMREMGenerator, PointLight, Points, Quaternion, ShaderChunk, ShaderMaterial, SpotLight, Vector3, Vector4, WebGLRenderTarget,
  type Material, type Texture,
} from 'three';
import { LITE } from '../core/device';
import { Post, camera, renderer, scene } from '../engine/post';
import { LOOK_U, Look, calm } from '../engine/look';
import { Sky } from '../engine/sky';
import { NOISE, after, fetchTile, head, picture, rework, surface, world, type Shader } from '../engine/surfaces';
import { Match } from '../game/match';
import { Ball } from '../play/ball';
import { TIME, courtLines, netMaterial, own, vec3, type RGB } from '../world/paint';
import type { Dims, Level } from './types';
import { gardenLooks } from './station-plants';
import { LIB_FUNCS, fetchLibrary, hallLooks, libraryPlaces, propLooks, wearInto } from './station-materials';
import { hoopLights, hoopMaterials } from './station-hoop';
import { outsideFrame, outsideLeave, outsideLooks, outsideStart } from './station-outside';

// ---- the palette, as light sees it (not as a screen stores it) ----
const ORANGE: RGB = [0.62, 0.12, 0.018], CREAM: RGB = [0.62, 0.56, 0.42], TEAL: RGB = [0.035, 0.16, 0.16], YELLOW: RGB = [0.74, 0.46, 0.012];
const INK: RGB = [0.016, 0.016, 0.018], LINE: RGB = [0.72, 0.71, 0.66], GRAPHITE: RGB = [0.032, 0.034, 0.038];
const AMBER: RGB = [1.0, 0.46, 0.09], TUNGSTEN: RGB = [1.0, 0.6, 0.3], WORK: RGB = [1.0, 0.8, 0.56], COLD: RGB = [0.5, 0.72, 1.25];
/** towards the near star, outside: the key light, and where its picture stands in the sky */
const STAR: RGB = [-0.27, 0.36, -0.89];
const STARLIGHT: RGB = [0.84, 0.91, 1.0], STAR_POWER = 4.4;
/** the hall, where the model does not say: the pen's rails, the side walls, the window wall, the door, the ceiling */
const X1 = 9, Z0 = -3, WX = 12, ZB = -8, Z1 = 15.8, CEIL = 10.4;
const f = (n: number): string => n.toFixed(4);

// ---- what the shaders share: the clock, the last basket, the score, the strikes on the field, the mirror ----
const MADE = { value: -99 }, CLEAN = { value: 0 };
const SCORE = { value: new Vector4(0, 0, 0, 0) };
const HITS = { value: Array.from({ length: 4 }, () => new Vector4(0, -99, 0, -99)) }, HIT_K = { value: [0, 0, 0, 0] };
const MIRROR = { tex: { value: null as Texture | null }, mat: { value: new Matrix4() }, on: { value: 0 } };
/** how many pixels a metre is, a metre from the eye */
const PX = { value: 900 };
/** where the star's glint off the deck rolls off (linear light): below it untouched, never more than about this */
const KNEE = { value: 0.35 };
/** 1: thin bevels' highlights are held to what a pixel can show (see specAA); 0: as the material says */
const SPEC_AA = { value: 1 };
/** the star's shadow on the deck: how far apart its filter's taps are, in the map's texels (see deck()) */
const SOFT = { value: 1.4 };
/** the deck's mirror: its picture's size against the screen's (each way), and above what height of eye it is not drawn */
const MIRROR_SCALE = 1 / 4, MIRROR_HIGH = 6;
/** true: the reflection drawn for every picture (false: every other one, while the eye moves only a little). Every
 *  picture: drawn every other one, a running player's reflection and the parallax of what stands off the deck lag a
 *  picture on alternate frames, a 30 Hz shimmer in the floor; a smaller picture, drawn each time, costs about the same */
const MIRROR_EVERY = { value: true };
/** the side strips' floods: how strong */
const FLOOD = { value: 120 };
/** the door-end light (see extras()): where it hangs if the model marks no `doorlamp`, where it looks, its colour, and how
 *  strong (about 0.6 of irradiance on a face 8 m off at mid court, a third of the players' own fill rig at its floor) */
const DOOR = { at: [0, 4.3, 13.6] as RGB, aim: [0, 1, 6] as RGB, colour: [1, 0.85, 0.7] as RGB, power: { value: 48 } };
/**
 * The owner's mark on the deck (public/assets/levels/station/fal-mark.png, made by tools/floormark.mjs): where its picture
 * lies (its middle at x = 0, z; w by d metres; upright to the game camera), how far its green reaches either side of
 * the edge (m, end to end), and its paint: the lines' cream, a little warmer and a touch less bright.
 */
const MARK = { w: 6.083, d: 2.852, z: 8.35, range: 0.2852, paint: [0.53, 0.49, 0.4] as RGB };
/** the centre circle as its line ring only (the mark is just above it): or filled orange, as the key */
const DISC_RING = false;

const SHARED = /* glsl */ `
uniform float uTime, uMade, uClean, uAA, uLife, uHoopLook, uStill;
// how rough the surface's own picture says it is here (its roughness is not yet worked out where the paint is)
#ifdef USE_ROUGHNESSMAP
#define TEXR (texture2D(roughnessMap, vRoughnessMapUv).g)
#else
#define TEXR 0.5
#endif
float fb2(vec2 p){ return noise2(p)*0.65 + noise2(p*2.3 + 7.)*0.35; }
float fb3(vec3 p){ return noise3(p)*0.65 + noise3(p*2.3 + 7.)*0.35; }
// a frame lying in a face: along it (level), and up it
void faceFrame(vec3 n, out vec3 ft, out vec3 fu){ ft = abs(n.y) > 0.9 ? vec3(1., 0., 0.) : normalize(cross(vec3(0., 1., 0.), n)); fu = cross(n, ft); }
float hueOf(vec3 c){
  vec4 K = vec4(0., -1./3., 2./3., -1.);
  vec4 p = mix(vec4(c.bg, K.wz), vec4(c.gb, K.xy), step(c.b, c.g));
  vec4 q = mix(vec4(p.xyw, c.r), vec4(c.r, p.yzx), step(p.x, c.r));
  float dd = q.x - min(q.w, q.y);
  return abs(q.z + (q.w - q.y)/(6.*dd + 1e-10));
}
// the middle of a flat face, from how the world and its uv run across it (p: the place, uv: its uv, su: how far from the middle in uv)
vec3 faceMid(vec3 p, vec2 uv, vec2 su){
  vec3 dpx = dFdx(p), dpy = dFdy(p); vec2 dux = dFdx(uv), duy = dFdy(uv);
  float det = dux.x*duy.y - dux.y*duy.x;
  return abs(det) > 1e-12 ? p - ((dpx*duy.y - dpy*dux.y)*su.x + (dpy*dux.x - dpx*duy.x)*su.y)/det : p;
}
// which way, in the world, a face's u runs (and its v)
vec3 faceTu(vec3 p, vec2 uv){ vec3 dpx = dFdx(p), dpy = dFdy(p); vec2 dux = dFdx(uv), duy = dFdy(uv); float det = dux.x*duy.y - dux.y*duy.x; return (dpx*duy.y - dpy*dux.y)/(abs(det) > 1e-14 ? det : 1e-14); }
vec3 faceTv(vec3 p, vec2 uv){ vec3 dpx = dFdx(p), dpy = dFdy(p); vec2 dux = dFdx(uv), duy = dFdy(uv); float det = dux.x*duy.y - dux.y*duy.x; return (dpy*dux.x - dpx*duy.x)/(abs(det) > 1e-14 ? det : 1e-14); }
float band(float h, float a, float b){ return smoothstep(a - 0.025, a, h)*(1. - smoothstep(b, b + 0.025, h)); }
// where a curve or an edge is: how fast the facing turns from one pixel to the next, against how far the pixel is
float edgeOf(vec3 n, vec3 p){ return smoothstep(0.6, 4., length(fwidth(n))/(length(fwidth(p)) + 1e-4)); }
// no highlight sharper than the pixel can hold: as a pixel comes to cover more than a thin bevel (far off, or seen
// edge-on), the surface is taken as rougher, so a bevel's glint spreads and fades instead of blinking as the eye moves
float specAA(float r, vec3 p, vec3 n){
  float px = length(fwidth(p)), bend = length(fwidth(n));
  return max(r, uAA*max(0.62*smoothstep(0.0025, 0.022, px), 0.5*smoothstep(0.15, 0.6, bend)));
}
`;
/** Begin reworking one of this level's shaders: it is given its place in the world, chance, the clock and the last basket. */
function begin(s: Shader, more = ''): void {
  world(s);
  s.uniforms.uTime = TIME; s.uniforms.uMade = MADE; s.uniforms.uClean = CLEAN; s.uniforms.uAA = SPEC_AA;
  s.uniforms.uLife = LOOK_U.life; s.uniforms.uHoopLook = LOOK_U.hoop; s.uniforms.uStill = LOOK_U.still;
  s.fragmentShader = head(s.fragmentShader, NOISE + SHARED + more);
}
/** Give a reworked shader the model's own uv (vSuv) and its second set (vKnow: how thick it is there, how little sky it sees). */
function uvs(s: Shader, second = false): void {
  s.vertexShader = head(s.vertexShader, `varying vec2 vSuv;${second ? ' attribute vec2 uv1; varying vec2 vKnow;' : ''}`);
  s.vertexShader = after(s.vertexShader, '#include <begin_vertex>', `vSuv = uv;${second ? ' vKnow = uv1;' : ''}`);
  s.fragmentShader = head(s.fragmentShader, `varying vec2 vSuv;${second ? ' varying vec2 vKnow;' : ''}`);
}

/** A tile, or another in its place if it has not been made yet. */
async function want(name: string, or: string): Promise<string> {
  try { await fetchTile(name); return name; } catch { console.warn(`Bay 07: no tile ${name} yet; ${or} stands in`); await fetchTile(or); return or; }
}

// ======================================================================= the deck =====================================

/**
 * The deck: gunmetal plates 2.4 m square bolted down (a seam along the court's middle), each its own tone and polish,
 * scuffed, stained and smeared glossy. The key and the centre circle in worn signal orange, the lines white and chipped,
 * a band of hazard stripes outside the baseline and the sidelines, and slotted grating outside the pen. And it is a
 * mirror: what the eye's reflection in it sees (drawn for each picture: see mirror()) is added, as much as the plate is
 * polished and the angle is low.
 */
function deck(m: MeshStandardMaterial, d: Dims, mark: Texture | null): void {
  const c = d.court;
  const x1 = d.marks.wall0?.[0] ?? X1, z0 = d.marks.wall0?.[2] ?? Z0, z1 = d.marks.wall1?.[2] ?? Z1;
  rework(m, `station-deck${LITE ? '-lite' : ''}${mark ? '-mark' : ''}${DISC_RING ? '-ring' : ''}`, (s) => {
    begin(s, /* glsl */ `uniform sampler2D tMirror, tMark; uniform float uMirrorOn, uKnee, uSoft; varying vec4 vMirror; float fRough, fMetal, fShine;
// the star's shadow on the deck: a fixed 5 x 5 grid of the map's own filtered taps, weighted as a tent, with no
// per-pixel noise in it, so the edge of the patch is one soft, even ramp (no steps from the map's texels, no dots from
// a thin rail, and nothing that crawls as the eye moves). uSoft: the taps' spacing, in texels of the map
#if defined( USE_SHADOWMAP ) && defined( SHADOWMAP_TYPE_PCF )
float deckShadow(sampler2DShadow sm, vec2 size, float intensity, float bias, float radius, vec4 sc){
  sc.xyz /= sc.w;
  #ifdef USE_REVERSED_DEPTH_BUFFER
  sc.z -= bias;
  #else
  sc.z += bias;
  #endif
  if (sc.x < 0. || sc.x > 1. || sc.y < 0. || sc.y > 1. || sc.z > 1.) return 1.;
  vec2 t = uSoft/size; float acc = 0., wsum = 0.;
  for (int y = -2; y <= 2; y++) for (int x = -2; x <= 2; x++) {
    float w = (3. - abs(float(x)))*(3. - abs(float(y)));
    acc += w*texture(sm, vec3(sc.xy + vec2(float(x), float(y))*t, sc.z)); wsum += w;
  }
  return mix(1., acc/wsum, intensity);
}
#else
#define deckShadow getShadow
#endif`);
    s.uniforms.tMirror = MIRROR.tex; s.uniforms.uMirrorOn = MIRROR.on; s.uniforms.uMirrorMat = MIRROR.mat;
    s.uniforms.tMark = { value: mark }; s.uniforms.uKnee = KNEE; s.uniforms.uSoft = SOFT;
    // the star's glint off the plates: as strong as the plates are polished, but rolled off before it is flat white, so
    // the seams, the paint and the mark still show inside the patch (the work-lights' glints are left as they are)
    s.fragmentShader = s.fragmentShader.replace('#include <lights_fragment_begin>', ShaderChunk.lights_fragment_begin
      .replace('getShadow( directionalShadowMap[ i ]', 'deckShadow( directionalShadowMap[ i ]')
      .replace('#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )', 'vec3 dsBefore = reflectedLight.directSpecular, ddBefore = reflectedLight.directDiffuse;\n#if ( NUM_DIR_LIGHTS > 0 ) && defined( RE_Direct )')
      .replace('#if ( NUM_RECT_AREA_LIGHTS > 0 ) && defined( RE_Direct_RectArea )', /* glsl */ `{
        vec3 ds = reflectedLight.directSpecular - dsBefore; float dl = max(max(ds.r, ds.g), ds.b);
        reflectedLight.directSpecular = dsBefore + ds*(uKnee/(uKnee + dl));
        vec3 dd = reflectedLight.directDiffuse - ddBefore; float dm = max(max(dd.r, dd.g), dd.b);
        reflectedLight.directDiffuse = ddBefore + dd*(1.4*uKnee/(1.4*uKnee + dm));
      }
#if ( NUM_RECT_AREA_LIGHTS > 0 ) && defined( RE_Direct_RectArea )`));
    s.vertexShader = head(s.vertexShader, 'uniform mat4 uMirrorMat; varying vec4 vMirror;');
    s.vertexShader = after(s.vertexShader, '#include <project_vertex>', 'vMirror = uMirrorMat*(modelMatrix*vec4(transformed, 1.));');
    s.fragmentShader = after(s.fragmentShader, '#include <map_fragment>', /* glsl */ `{${courtLines(d)}
      vec3 grain = diffuseColor.rgb;
      float glum = dot(grain, vec3(0.3333));
      // the plates, and which one this is
      vec2 pq = cp/2.4, pid = floor(pq), pf = fract(pq);
      vec2 pe = min(pf, 1. - pf)*2.4;                                          // to the plate's edge, each way (m)
      float seam = 1. - smoothstep(0.0035, 0.0035 + cpx*1.4, min(pe.x, pe.y));
      float seamLip = (1. - smoothstep(0.006, 0.02 + cpx, min(pe.x, pe.y)))*(1. - seam);
      float ph = hash1(pid + 3.7), ph2 = hash1(pid + 9.1), ph3 = hash1(pid + 17.3);
      // a countersunk bolt in from each corner
      float bd = length(pe - 0.11);
      float bolt = 1. - smoothstep(0.019, 0.019 + cpx, bd);
      float boltRim = 1. - smoothstep(0.003, 0.003 + cpx, abs(bd - 0.025));
      float slot = bolt*(1. - smoothstep(0.0025, 0.0025 + cpx, abs(dot(pe - 0.11, normalize(vec2(1., ph*2. - 1.))))));
      // each plate its own tone; stains, scuffs, and long glossy smears of oil
      vec3 plate = mix(vec3(glum), grain, 0.4)*vec3(0.9, 0.95, 1.02)*mix(0.36, 0.56, ph);
      // (the fine grain: three turned octaves, so a hard threshold on it, in the paint's wear and the lines' chips, makes
      // ragged flakes and not the noise's square cells, as it did seen from above)
      float n1 = clouds2(cp*0.33 + 3.), n2 = fb2(cp*2.2 + 11.);
      float n3 = noise2(mat2(0.8, -0.6, 0.6, 0.8)*cp*13. + 3.)*0.5 + noise2(mat2(0.28, 0.96, -0.96, 0.28)*cp*29. + 9.)*0.3 + noise2(mat2(-0.5, 0.87, -0.87, -0.5)*cp*61. + 21.)*0.2;
      n3 = clamp((n3 - 0.5)*1.45 + 0.5, 0., 1.);
      float stain = smoothstep(0.55, 0.85, n1*0.8 + n2*0.3);
      plate *= 1. - 0.42*stain;
      plate = mix(plate, vec3(0.06, 0.035, 0.02), smoothstep(0.7, 0.9, clouds2(cp*0.5 + 40.))*0.6);        // old rust-brown spills
      vec2 sdir = normalize(vec2(cos(ph3*6.28), sin(ph3*6.28)));
      float smear = smoothstep(0.55, 0.85, fb2(vec2(dot(cp, sdir)*0.5, dot(cp, vec2(-sdir.y, sdir.x))*3.2) + pid*3.1));
      float scuff = smoothstep(0.9, 1., noise2(vec2(dot(cp, vec2(0.8, 0.6))*3., dot(cp, vec2(-0.6, 0.8))*90.)))*smoothstep(0.4, 0.7, n1);
      plate = mix(plate, plate*1.5 + 0.02, scuff*0.7);
      plate *= 1. - 0.75*seam - 0.18*seamLip;
      plate = mix(plate, plate*0.35, boltRim);
      plate = mix(plate, plate*1.35 + 0.015, bolt*(1. - slot));
      plate *= 1. - 0.8*slot;
      // paint: the key and the centre circle in signal orange, worn through to the plate where feet go
      float korange = smoothstep(-cpx, cpx, ${DISC_RING ? 'ckey' : 'max(ckey, cmid)'});
      float pworn = smoothstep(0.7, 0.92, n1*0.45 + n2*0.5 + (n3 - 0.5)*0.25 + 0.22*exp(-dot(cp - vec2(0., 1.6), cp - vec2(0., 1.6))/5.));
      vec3 col = plate;
      col = mix(col, ${vec3(ORANGE)}*(0.82 + 0.3*n2)*(1. - 0.2*stain), korange*(1. - pworn)*0.96*(1. - seam));
      col = mix(col, col*1.25 + 0.012, korange*pworn*(1. - seam));
      float lchip = smoothstep(0.55, 0.78, n2*0.6 + n3*0.5);
      col = mix(col, ${vec3(LINE)}*(0.85 + 0.2*n3), cline*(1. - 0.85*lchip)*(1. - seam));
      // the owner's mark, home-court style, in the open floor between the arc and the centre circle: one flat cream,
      // its edge kept crisp by the distance to it in the picture's green (not by its coverage), chipped in from the edge
      // here and there, scuffed through to the plate along the seams and a little where feet turn
      float markA = 0.;
      ${mark ? /* glsl */ `{
        vec2 mu = vec2(0.5 + cp.x/${f(MARK.w)}, 0.5 + (cp.y - ${f(MARK.z)})/${f(MARK.d)});
        float mIn = step(0., mu.x)*step(mu.x, 1.)*step(0., mu.y)*step(mu.y, 1.);
        {
          float md =(texture2D(tMark, vec2(mu.x, 1. - mu.y)).g - 0.5)*${f(MARK.range)};      // to its edge, m (more inside)
          float mc = fb2(cp*7. + 31.), mc2 = noise2(cp*38. + 5.);
          md -= smoothstep(0.7, 0.9, mc)*(0.008 + 0.012*mc2) + (mc2 - 0.5)*0.0015;          // chips, eaten in from the edge
          float mcov = smoothstep(-cpx*0.8, cpx*0.8, md);
          float mseam = (1. - smoothstep(0.006, 0.03 + 0.03*n3, min(pe.x, pe.y)))*smoothstep(0.35, 0.65, fb2(cp*2.6 + 5.));
          float mfeet = smoothstep(0.74, 0.92, fb2(cp*1.3 + 60.)*0.75 + n3*0.3)*smoothstep(0.45, 0.7, n2);
          markA = mIn*mcov*(1. - max(mseam*0.85, mfeet*0.55))*(1. - seam);
          col = mix(col, ${vec3(MARK.paint)}*(0.92 + 0.12*n2)*(1. - 0.12*stain), markA*0.97);
        }
      }` : ''}
      // the hazard band: outside the baseline and both sidelines
      float cb = min(${f(c.halfW)} - abs(cp.x), cp.y - (${f(c.baseZ)}));
      float hzb = smoothstep(-cpx, cpx, -0.3 - cb)*smoothstep(-cpx, cpx, cb + 0.75)*step(cp.y, ${f(z1 - 0.3)});
      float hs = fract((abs(cp.x) + cp.y)/0.44);
      float hstripe = smoothstep(0.5 - cpx*3., 0.5 + cpx*3., hs)*(1. - smoothstep(1. - cpx*3., 1., hs));
      float hworn = smoothstep(0.62, 0.84, n2*0.6 + n3*0.45 + n1*0.2);
      col = mix(col, mix(${vec3(YELLOW)}*(0.85 + 0.2*n2), ${vec3(INK)}, hstripe), hzb*(1. - hworn)*(1. - seam));
      float painted = max(max(max(korange*(1. - pworn), cline*(1. - lchip)), hzb*(1. - hworn)), markA);
      // outside the pen: slotted grating over the dark
      float outPen = max(abs(cp.x) - ${f(x1)}, (${f(z0)}) - cp.y);
      float grate = smoothstep(-0.01, 0.01, outPen);
      float gs = fract(cp.y/0.055), gbar = smoothstep(0.08, 0.18, gs)*(1. - smoothstep(0.52, 0.62, gs));
      float gframe = 1. - smoothstep(0.03, 0.04, min(fract(cp.x/1.2), 1. - fract(cp.x/1.2))*1.2);
      float gsolid = max(1. - gbar, gframe);
      vec3 gcol = mix(vec3(0.004, 0.0045, 0.005), plate*0.75, gsolid);
      col = mix(col, gcol, grate);
      // dark where the deck meets the walls
      float toWall = min(${f(WX)} - abs(cp.x), cp.y - (${f(ZB)}));
      col *= mix(0.45, 1., smoothstep(0., 1.6, toWall));
      diffuseColor.rgb = col;
      // how polished: each plate its own, smears glassy, paint satin, grating and seams dull
      fRough = mix(mix(0.22, 0.5, ph2)*(0.75 + 0.5*TEXR), 0.1, smear*0.8);
      fRough = mix(fRough, 0.95, scuff*0.4 + stain*0.15);
      fRough = mix(fRough, 0.5 + 0.12*n3, painted);
      fRough = mix(fRough, 0.75, max(grate, seam));
      fMetal = mix(0.65, 0.05, painted);
      fShine = (1. - grate*0.85)*(1. - seam)*mix(1., 0.75, painted);
    }`);
    s.fragmentShader = after(s.fragmentShader, '#include <roughnessmap_fragment>', 'roughnessFactor = fRough;');
    s.fragmentShader = after(s.fragmentShader, '#include <metalnessmap_fragment>', 'metalnessFactor = fMetal;');
    if (!LITE) s.fragmentShader = after(s.fragmentShader, '#include <lights_fragment_end>', /* glsl */ `
      if (uMirrorOn > 0.5) {
        // the mirror: what the eye's reflection sees, softened by how dull the plate is, as much as the angle throws back
        vec3 mN = normalize((vec4(normal, 0.)*viewMatrix).xyz);
        vec2 muv = vMirror.xy/vMirror.w + mN.xz*0.04;
        float mr = clamp(fRough, 0., 1.), lod = mr*mr*8.;
        float mt = 0.002 + 0.018*mr*mr;
        vec3 mc = textureLod(tMirror, muv, lod).rgb*0.4;
        mc += (textureLod(tMirror, muv + vec2(mt, 0.), lod + 0.7).rgb + textureLod(tMirror, muv - vec2(mt, 0.), lod + 0.7).rgb
             + textureLod(tMirror, muv + vec2(0., mt*1.8), lod + 0.7).rgb + textureLod(tMirror, muv - vec2(0., mt*1.8), lod + 0.7).rgb)*0.15;
        vec3 mV = normalize(cameraPosition - vWp);
        float mF = mix(0.09, 1., pow(1. - max(dot(mN, mV), 0.), 5.));
        reflectedLight.indirectSpecular += min(mc, vec3(40.))*mF*(1. - mr)*(1. - mr*0.6)*fShine*mix(vec3(1.), diffuseColor.rgb*3. + 0.4, fMetal*0.35);
      }`);
  });
}

// ======================================================================= the shell ====================================

/**
 * The walls: steel panels 2.4 by 1.2 with seams and a rivet at each corner; the lowest 1.3 m painted eggshell cream,
 * a double stripe round the hall above it (teal over orange), bare blue-grey steel above that. Rust weeps from the
 * seams, grime rises from the deck, the paint is chipped. All from the world, so it holds on every wall and chamfer.
 */
function shell(m: MeshStandardMaterial): void {
  rework(m, 'station-wall', (s) => {
    begin(s, 'float wRough, wMetal;' + LIB_FUNCS);
    wearInto(s);
    s.fragmentShader = after(s.fragmentShader, '#include <map_fragment>', /* glsl */ `{
      vec3 wn = normalize(vWn), wt, wb; faceFrame(wn, wt, wb);
      vec2 wq = vec2(dot(vWp, wt), dot(vWp, wb));
      float wpx = length(fwidth(wq))*0.7 + 1e-4, y = vWp.y, u = wq.x;
      vec2 wc = wq/vec2(2.4, 1.2), wid = floor(wc), wf = fract(wc);
      vec2 we = min(wf, 1. - wf)*vec2(2.4, 1.2);
      float wseam = 1. - smoothstep(0.004, 0.004 + wpx*1.5, min(we.x, we.y));
      float wlip = (1. - smoothstep(0.006, 0.03 + wpx, min(we.x, we.y)))*(1. - wseam);
      float rd = length(we - 0.055);
      float rivet = 1. - smoothstep(0.011, 0.011 + wpx, rd), rivetRim = 1. - smoothstep(0.002, 0.002 + wpx, abs(rd - 0.013));
      vec3 pic = diffuseColor.rgb;
      float plum = dot(pic, vec3(0.3333)), wh = hash1(wid + 1.3);
      vec3 bare = mix(vec3(plum), pic, 0.25)*vec3(0.5, 0.56, 0.66)*(0.6 + 0.3*wh);        // blue-grey steel
      float n1 = clouds2(vec2(u, y)*0.6 + wid*0.7), n2 = fb2(vec2(u, y)*4.1 + 2.), n3 = noise2(vec2(u, y)*27.);
      // the paint: the dado, the two stripes
      float dado = 1. - smoothstep(-wpx, wpx, y - 1.3);
      float sO = smoothstep(-wpx, wpx, y - 1.33)*(1. - smoothstep(-wpx, wpx, y - 1.42));
      float sT = smoothstep(-wpx, wpx, y - 1.45)*(1. - smoothstep(-wpx, wpx, y - 1.54));
      // (small flakes: the fine noise leads; led by the coarse one the chips were broad black blots on the cream)
      // chips from the shared masks (station-materials.ts): along the panels' lips, round the rivets and low down where
      // things knock it, a few elsewhere; each with a thin pale halo of paint worn thin
      vec4 wr = libWear(tWear, vWp, wn, vWp, 0.9, 0.31);
      float wreg = clamp(0.35*exp(-y*3.) + wlip*0.6 + rivetRim*0.5 + (wr.a - 0.6)*0.4 + (n1 - 0.5)*0.3 - 0.05, 0., 1.);
      float chip = smoothstep(0.5, 0.56, wr.r*(0.3 + wreg*0.95)), whalo = smoothstep(0.3, 0.5, wr.r*(0.3 + wreg*0.95))*(1. - chip);
      // boot scuffs along the dado's foot
      float wkick = (1. - smoothstep(0.2, 0.45, y))*smoothstep(0.55, 0.85, noise2(vec2(u*2.5, y*30.))*0.7 + wr.a*0.5);
      vec3 cream = ${vec3(CREAM)}*(0.9 + 0.12*wh)*(pic/max(plum, 0.05)*0.25 + 0.75);
      vec3 col = bare;
      col = mix(col, cream*mix(1., 1.1, whalo), dado*(1. - chip));
      col = mix(col, col*0.4, wkick*dado*0.5);
      col = mix(col, ${vec3(ORANGE)}*0.9, sO*(1. - chip));
      col = mix(col, ${vec3(TEAL)}, sT*(1. - chip));
      float painted = max(dado, max(sO, sT))*(1. - chip);
      // rust weeping down from the seam above, in streaks of its own lengths
      float below = (1. - wf.y)*1.2;
      float rlen = 0.15 + 0.9*noise2(vec2(u*2.7, wid.y*3.1));
      float streak = smoothstep(0.42, 0.85, noise2(vec2(u*11., wid.y*7.)) + 0.25*noise2(vec2(u*41., y*0.5)));
      float rust = streak*exp(-below/rlen)*(0.55 + 0.45*n1)*0.6 + rivetRim*0.25 + exp(-rd*30.)*0.2*step(0.5, wh);
      rust = clamp(rust, 0., 1.)*(1. - 0.75*painted);
      col = mix(col, vec3(0.16, 0.05, 0.015)*(0.6 + 0.6*n2), rust*0.75);
      // grime: rising from the deck, and darker in the seams
      // (an even rise from the deck with a little cloud in it: at half cloud it made black blotches on the cream dado,
      // which shows where the garden's racks stand in front of it)
      float grime = exp(-y*1.1)*(0.75 + 0.25*clouds2(vec2(u*0.8, y*2.5) + 9.))*0.8 + 0.2*smoothstep(0.55, 0.9, n1);
      col *= 1. - 0.6*clamp(grime, 0., 1.);
      col *= 1. - 0.8*wseam - 0.22*wlip;
      col = mix(col, col*0.4, rivetRim);
      col = mix(col, col*1.3 + 0.01, rivet);
      // and where the wall meets the deck it is dark
      col *= mix(0.35, 1., smoothstep(0., 0.9, y));
      diffuseColor.rgb = col;
      wRough = mix(mix(0.35, 0.6, wh)*(0.7 + 0.5*TEXR), 0.62 + 0.15*n3, painted);
      wRough = mix(wRough, 0.95, rust*0.8 + grime*0.2);
      wMetal = mix(0.7, 0., max(painted, rust));
    }`);
    s.fragmentShader = after(s.fragmentShader, '#include <roughnessmap_fragment>', 'roughnessFactor = wRough;');
    s.fragmentShader = after(s.fragmentShader, '#include <metalnessmap_fragment>', 'metalnessFactor = wMetal;');
  });
}

/** The great cargo door: horizontal slats, a broad band of chevrons across its foot, a little rust. */
function doorway(m: MeshStandardMaterial): void {
  rework(m, 'station-door', (s) => {
    begin(s, 'float dRough;');
    s.fragmentShader = after(s.fragmentShader, '#include <map_fragment>', /* glsl */ `{
      float y = vWp.y, u = vWp.x, dpx = length(fwidth(vWp.xy))*0.7 + 1e-4;
      vec3 pic = diffuseColor.rgb;
      float sl = fract(y/0.34)*0.34, sid = floor(y/0.34);
      vec3 col = mix(vec3(dot(pic, vec3(0.333))), pic, 0.3)*vec3(0.46, 0.5, 0.56)*(0.75 + 0.2*hash1(vec2(sid, 2.)));
      col *= 0.7 + 0.42*smoothstep(0., 0.05, sl)*(1. - smoothstep(0.2, 0.34, sl));       // each slat rounded: lit above, shaded below
      col *= 1. - 0.85*(1. - smoothstep(0.004, 0.008 + dpx, min(sl, 0.34 - sl)));
      float n2 = fb2(vec2(u, y)*3.3), n3 = noise2(vec2(u, y)*25.);
      // the chevrons, pointing up, across its foot
      float cv = smoothstep(-dpx, dpx, 1.15 - y);
      float cs = fract((abs(u) + y)/0.8);
      float cstripe = smoothstep(0.5 - dpx*2., 0.5 + dpx*2., cs)*(1. - smoothstep(1. - dpx*2., 1., cs));
      float worn = smoothstep(0.66, 0.82, n2*0.7 + n3*0.4 + 0.2*exp(-y*4.));
      col = mix(col, mix(${vec3(YELLOW)}*(0.85 + 0.2*n2), ${vec3(INK)}, cstripe), cv*(1. - worn));
      // rust in the slats' grooves and up from the foot
      float rust = smoothstep(0.55, 0.9, noise2(vec2(u*6., sid*3.)) )*exp(-sl*18.)*0.8 + smoothstep(0.6, 0.9, clouds2(vec2(u, y)*1.2))*exp(-y*0.8)*0.6;
      col = mix(col, vec3(0.15, 0.05, 0.015), clamp(rust, 0., 1.)*0.7);
      col *= mix(0.4, 1., smoothstep(0., 0.8, y));
      diffuseColor.rgb = col;
      dRough = mix(0.45, 0.9, clamp(rust + cv*(1. - worn)*0.3, 0., 1.));
    }`);
    s.fragmentShader = after(s.fragmentShader, '#include <roughnessmap_fragment>', 'roughnessFactor = dRough;');
  });
}

/** A surface varied over the world: patches rougher and darker, grime low down (what every plain steel part gets). */
function grimy(m: MeshStandardMaterial, key: string, amount = 1): MeshStandardMaterial {
  rework(m, `station-grimy-${key}`, (s) => {
    begin(s, 'float gK;');
    s.fragmentShader = after(s.fragmentShader, '#include <map_fragment>', /* glsl */ `{
      gK = fb3(vWp*1.3 + 7.);
      float low = exp(-vWp.y*1.4);
      diffuseColor.rgb *= (1. - ${f(0.35 * amount)}*smoothstep(0.45, 0.85, gK))*(1. - ${f(0.4 * amount)}*low)*(1. + 0.35*edgeOf(normalize(vWn), vWp));
    }`);
    s.fragmentShader = after(s.fragmentShader, '#include <roughnessmap_fragment>', `roughnessFactor = specAA(clamp(roughnessFactor*(0.8 + ${f(0.5 * amount)}*gK), 0.05, 1.), vWp, normalize(vWn));`);
  });
  return m;
}

/** The catwalks' tread plate: dark, and worn bright and smooth down the middle where feet go. */
function tread(m: MeshStandardMaterial): MeshStandardMaterial {
  rework(m, 'station-grate', (s) => {
    begin(s, 'float tWear;');
    s.fragmentShader = after(s.fragmentShader, '#include <map_fragment>', /* glsl */ `{
      float path = exp(-pow((abs(vWp.x) - 11.25)/0.38, 2.))*step(0.7, vWn.y);
      tWear = clamp(path*(0.55 + 0.6*fb2(vWp.xz*2.)) + 0.2*smoothstep(0.6, 0.9, noise2(vWp.xz*9.)), 0., 1.);
      diffuseColor.rgb = mix(diffuseColor.rgb*vec3(0.42, 0.44, 0.48), diffuseColor.rgb*1.1, tWear)*(1. - 0.4*smoothstep(0.5, 0.9, fb2(vWp.xz*0.7 + 3.)));
    }`);
    s.fragmentShader = after(s.fragmentShader, '#include <roughnessmap_fragment>', 'roughnessFactor = mix(roughnessFactor*1.1, 0.25, tWear);');
  });
  return m;
}

/** The safety pads round the mast: the vinyl turned safety yellow, scuffed and grimed where hands and balls hit it. */
function pads(m: MeshStandardMaterial): MeshStandardMaterial {
  rework(m, 'station-pad', (s) => {
    begin(s, 'float pScuff;');
    s.fragmentShader = after(s.fragmentShader, '#include <map_fragment>', /* glsl */ `{
      float pl = dot(diffuseColor.rgb, vec3(0.333));
      pScuff = smoothstep(0.6, 0.85, fb3(vWp*vec3(9., 3., 9.)))*0.8 + smoothstep(0.92, 1., noise3(vWp*vec3(60., 4., 60.)))*0.6;
      vec3 col = ${vec3(YELLOW)}*1.05*(0.7 + 2.4*pl);
      col = mix(col, col*vec3(0.55, 0.5, 0.42), clamp(pScuff, 0., 1.));
      col *= 1. - 0.35*smoothstep(0.5, 0.9, fb3(vWp*1.8 + 3.));
      diffuseColor.rgb = col;
    }`);
    s.fragmentShader = after(s.fragmentShader, '#include <roughnessmap_fragment>', 'roughnessFactor = clamp(0.5 + 0.35*pScuff, 0., 1.);');
  });
  return m;
}

// ======================================================================= what shines ==================================

/** Something that is its own light: a colour and strength, and `how` its strength goes (GLSL, given vWp, vWn, vSuv, uTime, uMade). */
function shining(key: string, colour: RGB, power: number, how = '1.', base: RGB = [0.05, 0.05, 0.05]): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: new Color(...base), roughness: 0.3, metalness: 0, emissive: new Color(...colour), emissiveIntensity: power });
  rework(m, `station-shine-${key}`, (s) => {
    begin(s);
    uvs(s);
    s.fragmentShader = after(s.fragmentShader, '#include <emissivemap_fragment>', `{ totalEmissiveRadiance *= max(${how}, 0.); }`);
  });
  m.userData = { cast: false, receive: false };
  return m;
}
/** A revolving beacon: how bright it is, seen from a face turned this way (the GLSL of it; `spin` rad/s, `phase` per beacon) */
const revolving = (spin: string, phase: string): string => /* glsl */ `pow(max(dot(normalize(normalize(vWn).xz + 1e-4), vec2(cos(uTime*${spin} + ${phase}), sin(uTime*${spin} + ${phase}))), 0.), 5.)*smoothstep(-0.3, 0.4, 1. - abs(normalize(vWn).y))`;

/** (Look.life) the grow lights breathing, slowly, each rack a little after the last: at a place `p` (GLSL), time `t` */
const GROW_PULSE = (p: string, t = 'uTime'): string => `(0.8 + 0.2*(0.5 + 0.5*sin(${t}*0.8 + ${p}.z*0.35)))`;

/**
 * The bulbs round the board: each bulb's uv.x is its place round the ring. Idle, a warm steady glow with one slow soft
 * wave going round; when a basket drops, a fast bright chase for two seconds or so (faster and brighter when clean).
 * (Look.hoop: steady at rest, and the chase alone after a basket, with no strobe; none at all in reduced motion.)
 */
const MARQUEE = /* glsl */ `(uHoopLook > 0.5 ? 0.85 + (uStill < 0.5 && uTime > uMade && uTime - uMade < 2.6 ? pow(fract(vSuv.x*4. - (uTime - uMade)*mix(1.5, 2.6, uClean)), 5.)*mix(4., 7., uClean)*smoothstep(0., 0.12, uTime - uMade)*(1. - smoothstep(1.8, 2.6, uTime - uMade)) : 0.)
  : 0.55 + 0.5*pow(0.5 + 0.5*cos(6.2832*(vSuv.x - uTime*0.08)), 3.)
  + (uTime - uMade < 2.6 && uTime > uMade ? (pow(fract(vSuv.x*4. - (uTime - uMade)*mix(1.5, 2.6, uClean)), 5.)*mix(5., 9., uClean) + step(0.5, fract((uTime - uMade)*7.))*1.5*(1. - smoothstep(0., 0.45, uTime - uMade)))*(1. - smoothstep(1.8, 2.6, uTime - uMade)) : 0.))`;

/** Something of light, drawn over the scene: it adds to what is behind it and hides nothing. */
function lit(g: BufferGeometry, vertexShader: string, fragmentShader: string, order: number, uniforms: Record<string, { value: unknown }> = {}): Mesh {
  const m = new ShaderMaterial({ uniforms: { uTime: TIME, uMade: MADE, uClean: CLEAN, uLife: LOOK_U.life, uHalo: { value: new Vector3(1, 1, 0) }, ...uniforms }, vertexShader, fragmentShader, transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
  m.userData = { cast: false, receive: false };
  const mesh = new Mesh(g, m);
  mesh.frustumCulled = false; mesh.renderOrder = order;
  return mesh;
}

/**
 * The window's pane: the field that holds the air in. Nearly nothing in its middle, so the stars are seen clean;
 * brighter toward the frame, where thin blue-white filaments crawl inward a little way and flicker.
 */
function fieldPane(d: Dims): ShaderMaterial {
  const w = d.marks.window_size ?? [8, 3.2, 1.6];
  const m = new ShaderMaterial({
    uniforms: { uTime: TIME, uWin: { value: new Vector3(w[0], w[1], w[2]) } }, transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide,
    vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.); }',
    fragmentShader: /* glsl */ `precision highp float; uniform float uTime; uniform vec3 uWin; varying vec2 vUv;
    ${NOISE}
    void main(){
      vec2 p = (vUv - 0.5)*2.*uWin.xy;
      float e = max(min(min(uWin.x - abs(p.x), uWin.y - abs(p.y)), (uWin.x + uWin.y - uWin.z - abs(p.x) - abs(p.y))*0.7071), 0.);
      float t = uTime;
      vec2 w = vec2(noise2(p*0.5 + vec2(t*0.07, 0.)), noise2(p*0.5 + vec2(5.2, t*0.06)));
      vec2 q = p*1.5 + w*2.4;
      float r1 = 1. - abs(noise2(q + vec2(t*0.13, -t*0.05))*2. - 1.);
      float r2 = 1. - abs(noise2(q*2.4 + 7. + vec2(-t*0.21, t*0.14))*2. - 1.);
      float fil = pow(r1, 22.)*1.1 + pow(r2, 26.)*0.6;
      float reach = 0.12 + 0.9*pow(noise2(p*0.42 + vec2(t*0.05, 3.)), 2.);
      float flick = 0.7 + 0.3*noise2(vec2(t*4.1, p.x*0.3 + p.y*0.2));
      float k = fil*(1. - smoothstep(0., reach, e))*flick*0.9 + exp(-e/0.05)*0.6 + exp(-e/0.5)*0.025;
      gl_FragColor = vec4(vec3(0.42, 0.68, 1.3)*k, 1.);
    }`,
  });
  m.userData = { cast: false, receive: false };
  return m;
}

/**
 * The unseen field over the rails. Where the ball strikes it, the small hexagons round the point flash cold blue,
 * brightest at the middle, and fade in place in under a second (the last four strikes are kept).
 */
function penField(): ShaderMaterial {
  const m = new ShaderMaterial({
    uniforms: { uTime: TIME, uHits: HITS, uHitK: HIT_K }, transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide,
    vertexShader: 'varying vec3 vWp, vWn; void main(){ vWp = (modelMatrix*vec4(position, 1.)).xyz; vWn = normalize(mat3(modelMatrix)*normal); gl_Position = projectionMatrix*viewMatrix*vec4(vWp, 1.); }',
    fragmentShader: /* glsl */ `precision highp float; uniform float uTime; uniform vec4 uHits[4]; uniform float uHitK[4]; varying vec3 vWp, vWn;
    ${NOISE}
    vec4 hexCell(vec2 p){
      const vec2 s = vec2(1., 1.7320508);
      vec4 hc = floor(vec4(p, p - vec2(0.5, 1.))/s.xyxy) + 0.5;
      vec4 h = vec4(p - hc.xy*s, p - (hc.zw + 0.5)*s);
      return dot(h.xy, h.xy) < dot(h.zw, h.zw) ? vec4(h.xy, hc.xy) : vec4(h.zw, hc.zw + 0.5);
    }
    void main(){
      vec3 n = normalize(vWn);
      bool across = abs(n.z) > 0.5;
      vec2 hp = (across ? vWp.xy : vWp.zy)/0.19;
      vec4 hx = hexCell(hp);
      vec2 cc = (hp - hx.xy)*0.19;
      float hd = max(dot(abs(hx.xy), vec2(0.5, 0.8660254)), abs(hx.x));
      float glow = 0.;
      for (int i = 0; i < 4; i++) {
        float age = uTime - uHits[i].w;
        if (age < 0. || age > 1.) continue;
        vec3 at = uHits[i].xyz;
        float plane = dot(at - vWp, n);
        float r = distance(cc, across ? at.xy : at.zy);
        // (a flash that stays where it struck: the cells round the point light at once, the nearer the brighter, and
        // fade where they are; nothing travels out)
        float on = exp(-r*r/0.1)*1.8*exp(-age*4.)*(1. - smoothstep(0.6, 1., age));
        glow += on*exp(-plane*plane/1.2)*uHitK[i];
      }
      if (glow < 0.004) discard;
      float rim = smoothstep(0.36, 0.47, hd);
      vec3 col = vec3(0.32, 0.62, 1.4)*glow*(0.22 + 2.*rim)*(0.65 + 0.7*hash1(hx.zw));
      gl_FragColor = vec4(col, 1.);
    }`,
  });
  m.userData = { cast: false, receive: false };
  return m;
}

/**
 * The scoreboard: an amber segment display on a dark face, the hero's score and the rival's either side of a colon,
 * unlit segments faintly there, a fine dot screen and a slow scan. It blinks when a basket drops.
 */
function scoreboard(d: Dims): ShaderMaterial {
  const sz = d.marks.score_size ?? [2.8, 1.3, 0];
  const m = new ShaderMaterial({
    uniforms: { uTime: TIME, uMade: MADE, uScore: SCORE, uSize: { value: new Vector3(sz[0], sz[1], 0) } },
    vertexShader: 'varying vec2 vUv; varying vec3 vWp; void main(){ vUv = uv; vec4 w = modelMatrix*vec4(position, 1.); vWp = w.xyz; gl_Position = projectionMatrix*viewMatrix*w; }',
    fragmentShader: /* glsl */ `precision highp float; uniform float uTime, uMade; uniform vec4 uScore; uniform vec3 uSize; varying vec2 vUv; varying vec3 vWp;
    ${NOISE}
    float seg(vec2 q, vec2 a, vec2 b){ vec2 pa = q - a, ba = b - a; float h = clamp(dot(pa, ba)/dot(ba, ba), 0., 1.); return length(pa - ba*h); }
    // a digit's seven segments: lit (x) and unlit (y), at q (its middle at 0, 0.3 m high)
    vec2 digit(vec2 q, int v, float px){
      const int BITS[10] = int[10](0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F);
      int bits = v == -2 ? 0x40 : v < 0 ? 0 : BITS[v];
      q.x -= q.y*0.12;
      const float W = 0.12, H = 0.2, G = 0.022, T = 0.024;
      vec2 A[7] = vec2[7](vec2(-W + G, H), vec2(W, H - G), vec2(W, -G), vec2(-W + G, -H), vec2(-W, -G), vec2(-W, H - G), vec2(-W + G, 0.));
      vec2 B[7] = vec2[7](vec2(W - G, H), vec2(W, G), vec2(W, -H + G), vec2(W - G, -H), vec2(-W, -H + G), vec2(-W, G), vec2(W - G, 0.));
      vec2 o = vec2(0.);
      for (int i = 0; i < 7; i++) {
        float k = 1. - smoothstep(T - px, T + px, seg(q, A[i], B[i]));
        if (((bits >> i) & 1) == 1) o.x = max(o.x, k); else o.y = max(o.y, k);
      }
      return o;
    }
    void main(){
      vec2 p = (vUv - 0.5)*uSize.xy;
      // read from the front, upright: if the face's u runs right to left as one stands before it, or its v down, turn it round
      vec3 dpx = dFdx(vWp), dpy = dFdy(vWp); vec2 dux = dFdx(vUv), duy = dFdy(vUv);
      vec3 tu = dpx*duy.y - dpy*dux.y, fn = normalize(cross(dpx, dpy));
      if (dot(fn, cameraPosition - vWp) < 0.) fn = -fn;
      float fdet = dux.x*duy.y - dux.y*duy.x;
      if (dot(tu, cross(vec3(0., 1., 0.), fn))*fdet < 0.) p.x = -p.x;
      if ((dpy.y*dux.x - dpx.y*duy.x)*fdet < 0.) p.y = -p.y;                 // (and its v runs down)
      float px = length(fwidth(p))*0.7 + 1e-4;
      int h = int(uScore.x + 0.5), r = int(uScore.y + 0.5);
      // (uScore.z: 0 the score as it was, blinking at a basket; 1 the score, brightening a moment when it changes;
      // 2 no game (free play, the title): dashes, a slow sweep going across them)
      bool idle = uScore.z > 1.5;
      vec2 s = vec2(0.);
      float dy = 0.06;
      s = max(s, digit(p - vec2(-0.98, dy), idle ? -2 : h >= 10 ? (h/10)%10 : -1, px));
      s = max(s, digit(p - vec2(-0.6, dy), idle ? -2 : h%10, px));
      s = max(s, digit(p - vec2(0.6, dy), idle ? -2 : r >= 10 ? (r/10)%10 : -1, px));
      s = max(s, digit(p - vec2(0.98, dy), idle ? -2 : r%10, px));
      if (idle) s.x *= 0.35 + 0.65*exp(-pow(p.x - (mod(uTime*0.45, 3.4) - 1.7), 2.)*5.);
      // the colon, ticking (steady with no game); the frame and the rule under the numbers
      float colon = (1. - smoothstep(0.03 - px, 0.03 + px, min(length(p - vec2(0., dy + 0.09)), length(p - vec2(0., dy - 0.09)))));
      s.x = max(s.x, colon*(idle ? 0.35 : 0.45 + 0.55*step(0.5, fract(uTime))));
      vec2 fr = abs(p) - (uSize.xy*0.5 - 0.07);
      float frame = 1. - smoothstep(0.005 - px, 0.005 + px, abs(max(fr.x, fr.y)));
      float rule = (1. - smoothstep(0.004 - px, 0.004 + px, abs(p.y + 0.36)))*step(abs(p.x), 1.15)*step(0.08, abs(p.x));
      s.x = max(s.x, max(frame, rule)*0.35);
      // the dots of the screen, and a scan going down
      float dots = mix(0.72, 0.5 + 0.5*smoothstep(0.42, 0.2, length(fract(p/0.011) - 0.5)), smoothstep(0.011, 0.004, px));
      float scan = 0.9 + 0.1*sin(p.y*90. - uTime*5.) + 0.12*exp(-pow(fract(-uTime*0.18 + p.y*0.3) - 0.5, 2.)*120.);
      float age = uTime - uMade;
      float blink = uScore.z < 0.5 ? (age > 0. && age < 0.85 ? mix(0.06, 1., step(0.45, fract(age*2.4))) : 1.)
        : 1. + 0.9*exp(-max(uTime - uScore.w, 0.)*2.2)*step(uScore.w, uTime);
      vec3 amber = vec3(1., 0.46, 0.1);
      vec3 col = amber*(s.x*4.2*blink*scan + s.y*0.05)*dots + vec3(0.006, 0.005, 0.004)*(0.8 + 0.4*noise2(p*40.));
      gl_FragColor = vec4(col, 1.);
    }`,
  });
  m.userData = { cast: false };
  return m;
}

/** "07" in big stencil numerals (bridges across their strokes), cream paint, chipped, on a face otherwise clear. */
function stencil(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: new Color(...CREAM), roughness: 0.7, metalness: 0, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 });
  rework(m, 'station-stencil', (s) => {
    begin(s);
    uvs(s);
    s.fragmentShader = head(s.fragmentShader, /* glsl */ `
      float sdBox(vec2 p, vec2 b){ vec2 q = abs(p) - b; return length(max(q, 0.)) + min(max(q.x, q.y), 0.); }
      float sdSeg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; return length(pa - ba*clamp(dot(pa, ba)/dot(ba, ba), 0., 1.)); }`);
    s.fragmentShader = after(s.fragmentShader, '#include <map_fragment>', /* glsl */ `{
      vec3 sN = normalize(vWn), sR = normalize(cross(vec3(0., 1., 0.), sN));
      vec2 sflip = vec2(dot(faceTu(vWp, vSuv), sR) < 0. ? -1. : 1., faceTv(vWp, vSuv).y < 0. ? -1. : 1.);
      vec2 sp = (vSuv - 0.5)*sflip*vec2(1.42, 1.);
      float spx = length(fwidth(sp))*0.7 + 1e-4;
      // the 0: a rounded ring, bridged top and bottom
      vec2 q0 = sp - vec2(-0.26, 0.);
      vec2 dq = abs(q0) - vec2(0.2, 0.38) + 0.18;
      float rd = length(max(dq, 0.)) + min(max(dq.x, dq.y), 0.) - 0.18;
      float zero = abs(rd + 0.075) - 0.075;
      if (abs(q0.y) > 0.22) zero = max(zero, 0.024 - abs(q0.x));
      // the 7: a bar and a stroke down, bridged where they meet
      vec2 q7 = sp - vec2(0.26, 0.);
      float bar = sdBox(q7 - vec2(0., 0.31), vec2(0.21, 0.07));
      float leg = max(sdSeg(q7, vec2(0.12, 0.22), vec2(-0.06, -0.38)) - 0.078, q7.y - 0.205);
      float ink = 1. - smoothstep(-spx, spx, min(zero, min(bar, leg)));
      // chipped, and a little overspray at the edges of the stencil
      vec2 wq = vWp.xy + vWp.z*0.3;
      float chip = smoothstep(0.68, 0.74, fb2(wq*4.5) *0.6 + noise2(wq*31.)*0.4);
      float spray = (1. - smoothstep(0., 0.02, min(zero, min(bar, leg))))*0.15*noise2(wq*80.);
      diffuseColor.rgb = ${vec3(CREAM)}*(0.85 + 0.2*fb2(wq*2.));
      diffuseColor.a = clamp(ink*(1. - chip) + spray, 0., 1.)*0.94;
    }`);
  });
  m.userData = { cast: false };
  return m;
}

/**
 * The signs: small enamel plates, each with one pictogram after Ron Cobb's Semiotic Standard for the Nostromo (no
 * entry, an arrow, a pressure door, a fan, power, a vent, a person, a warning), chosen by where the plate is, in two
 * or three flat colours with a border.
 */
function signs(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.4, metalness: 0 });
  rework(m, 'station-sign', (s) => {
    begin(s, 'float sWorn;');
    uvs(s);
    s.fragmentShader = head(s.fragmentShader, /* glsl */ `
      float sdBox(vec2 p, vec2 b){ vec2 q = abs(p) - b; return length(max(q, 0.)) + min(max(q.x, q.y), 0.); }
      float sdSeg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; return length(pa - ba*clamp(dot(pa, ba)/dot(ba, ba), 0., 1.)); }
      float sdTri(vec2 p, float r){ const float k = 1.7320508; p.x = abs(p.x) - r; p.y = p.y + r/k; if (p.x + k*p.y > 0.) p = vec2(p.x - k*p.y, -k*p.x - p.y)/2.; p.x -= clamp(p.x, -2.*r, 0.); return -length(p)*sign(p.y); }
      float glyph(int k, vec2 g){
        if (k == 0) return min(abs(length(g) - 0.72) - 0.11, sdBox(g, vec2(0.48, 0.13)));                                     // no entry
        if (k == 1) return min(sdBox(g - vec2(-0.22, 0.), vec2(0.45, 0.14)), max(max(dot(g - vec2(0.78, 0.), normalize(vec2(1., 0.8))), dot(g - vec2(0.78, 0.), normalize(vec2(1., -0.8)))), 0.1 - g.x));  // way out
        if (k == 2) { float o = abs(sdBox(g, vec2(0.5, 0.72))) - 0.08; o = max(o, 0.06 - abs(g.x));                           // pressure door: two leaves parting
          float a = max(max(dot(vec2(abs(g.x), g.y) - vec2(0.42, 0.), normalize(vec2(1., 0.9))), dot(vec2(abs(g.x), g.y) - vec2(0.42, 0.), normalize(vec2(1., -0.9)))), 0.14 - abs(g.x));
          return min(o, max(a, abs(g.x) - 0.46)); }
        if (k == 3) { float r = length(g), a = atan(g.y, g.x);                                                                 // fan
          float blade = max(0.25 - sin(a*3. + r*2.6), 0.)*0.4 + max(r - 0.66, 0.15 - r);
          return min(min(abs(r - 0.82) - 0.07, blade), r - 0.12); }
        if (k == 4) return min(min(sdSeg(g, vec2(0.12, 0.85), vec2(-0.32, 0.02)), sdSeg(g, vec2(-0.32, 0.02), vec2(0.3, 0.06))), sdSeg(g, vec2(0.3, 0.06), vec2(-0.1, -0.85))) - 0.1;    // power
        if (k == 5) return min(min(sdBox(g - vec2(0., 0.42), vec2(0.6, 0.11)), sdBox(g, vec2(0.45, 0.11))), sdBox(g + vec2(0., 0.42), vec2(0.3, 0.11)));                         // vent
        if (k == 6) return min(length(g - vec2(0., 0.4)) - 0.24, sdBox(g + vec2(0., 0.35), vec2(0.5, 0.26)));                    // crew
        float t = abs(sdTri(g + vec2(0., 0.08), 0.62)) - 0.08;                                                                   // warning
        return min(t, min(sdBox(g - vec2(0., 0.05), vec2(0.06, 0.22)), length(g + vec2(0., 0.32)) - 0.07));
      }`);
    s.fragmentShader = after(s.fragmentShader, '#include <map_fragment>', /* glsl */ `{
      vec2 su = vSuv - 0.5;
      float spx = length(fwidth(su))*0.8 + 1e-4;
      // which plate this is: its middle in the world, from how the world and the uv run across it
      vec3 mid = faceMid(vWp, vSuv, su);
      float id = hash3(floor(mid*4. + 0.5) + 0.37), id2 = hash3(floor(mid*4. + 0.5) + 5.1);
      int k = int(id*8.);
      int bg = int(id2*5.);
      vec3 ground = bg == 0 ? vec3(0.66, 0.62, 0.52) : bg == 1 ? ${vec3(YELLOW)} : bg == 2 ? vec3(0.02, 0.1, 0.3) : bg == 3 ? vec3(0.45, 0.035, 0.02) : vec3(0.025, 0.2, 0.08);
      vec3 mark = bg < 2 ? ${vec3(INK)} : vec3(0.7, 0.68, 0.6);
      float gd = glyph(k, su/0.33);
      float g = 1. - smoothstep(-spx/0.33, spx/0.33, gd);
      float box = max(abs(su.x), abs(su.y));
      float border = smoothstep(0.405 - spx, 0.405 + spx, box)*(1. - smoothstep(0.445 - spx, 0.445 + spx, box));
      float rim = smoothstep(0.465 - spx, 0.465 + spx, box);
      vec3 col = mix(ground, mark, max(g, border));
      sWorn = smoothstep(0.66, 0.8, fb2(vSuv*7. + id*20.)*0.7 + 0.3*smoothstep(0.3, 0.5, box) + noise2(vSuv*40.)*0.2);
      col = mix(col, vec3(0.12), sWorn*0.7);
      col = mix(col, vec3(0.05), rim);
      col *= 0.85 + 0.25*fb2(vSuv*3. + id*9.);
      diffuseColor.rgb = col;
    }`);
    s.fragmentShader = after(s.fragmentShader, '#include <roughnessmap_fragment>', 'roughnessFactor = mix(0.35, 0.8, sWorn);');
  });
  return m;
}

/**
 * The arena banners: heavy cloth hung from the rafters, each a different pair of the palette's colours in bold bands,
 * with a big stencilled number or a simple emblem. They sway, more at the foot than at the bar.
 */
function banners(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0, side: DoubleSide });
  rework(m, 'station-banner', (s) => {
    begin(s);
    uvs(s);
    s.vertexShader = head(s.vertexShader, 'uniform float uTime;');
    s.uniforms.uTime = TIME;
    s.vertexShader = after(s.vertexShader, '#include <begin_vertex>', /* glsl */ `{
      vec4 wpos = modelMatrix*vec4(position, 1.);
      float hang = pow(clamp((9.75 - wpos.y)/3.4, 0., 1.), 1.6);          // (from the world: the model's uv may run either way)
      float ph = wpos.x*0.7;
      float sway = (sin(uTime*0.62 + ph) + 0.4*sin(uTime*1.37 + ph*2.1 + uv.x*1.5))*0.09*hang;
      transformed += normalize(objectNormal)*(sway + 0.025*sin(uv.x*6.2832 + uTime*0.8 + ph)*hang);
    }`);
    s.fragmentShader = head(s.fragmentShader, /* glsl */ `
      float sdBox(vec2 p, vec2 b){ vec2 q = abs(p) - b; return length(max(q, 0.)) + min(max(q.x, q.y), 0.); }
      float sdSeg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; return length(pa - ba*clamp(dot(pa, ba)/dot(ba, ba), 0., 1.)); }
      // a stencilled seven-segment numeral (its gaps are its bridges), 0.5 high
      float numeral(vec2 q, int v){
        const int BITS[10] = int[10](0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F);
        int bits = BITS[v];
        const float W = 0.16, H = 0.25, G = 0.035;
        vec2 A[7] = vec2[7](vec2(-W + G, H), vec2(W, H - G), vec2(W, -G), vec2(-W + G, -H), vec2(-W, -G), vec2(-W, H - G), vec2(-W + G, 0.));
        vec2 B[7] = vec2[7](vec2(W - G, H), vec2(W, G), vec2(W, -H + G), vec2(W - G, -H), vec2(-W, -H + G), vec2(-W, G), vec2(W - G, 0.));
        float dd = 9.;
        for (int i = 0; i < 7; i++) if (((bits >> i) & 1) == 1) dd = min(dd, sdSeg(q, A[i], B[i]));
        return dd - 0.045;
      }`);
    s.fragmentShader = after(s.fragmentShader, '#include <map_fragment>', /* glsl */ `{
      int which = int(clamp(floor((vWp.x + 9.2)/4.6), 0., 3.));
      vec3 ca = which == 0 ? ${vec3(ORANGE)} : which == 1 ? ${vec3(TEAL)} : which == 2 ? ${vec3(YELLOW)}*0.9 : ${vec3(CREAM)};
      vec3 cb = which == 0 ? ${vec3(GRAPHITE)}*1.5 : which == 1 ? ${vec3(CREAM)} : which == 2 ? ${vec3(INK)} : ${vec3(ORANGE)};
      // the right way up and round, whichever way the model's uv runs and whichever side is seen
      vec3 bN = normalize(vWn)*(gl_FrontFacing ? 1. : -1.), bR = normalize(cross(vec3(0., 1., 0.), bN));
      vec2 bu = vSuv;
      if (dot(faceTu(vWp, vSuv), bR) < 0.) bu.x = 1. - bu.x;
      if (faceTv(vWp, vSuv).y < 0.) bu.y = 1. - bu.y;
      // the notch cut up into its foot
      if (bu.y < 0.09*(1. - abs(bu.x - 0.5)*2.)) discard;
      vec2 q = (bu - vec2(0.5, 0.52))*vec2(1.3, 3.4);
      float bpx = length(fwidth(q))*0.8 + 1e-4;
      // bands: a head band, a thin stripe under it, a foot band
      float headBand = step(0.86, bu.y), stripe = step(0.8, bu.y)*step(bu.y, 0.83), foot = step(bu.y, 0.2)*step(0.14, bu.y);
      vec3 col = mix(cb, ca, max(headBand, max(stripe, foot)));
      // the device: two numerals, or an emblem
      float dev;
      if (which == 0) dev = min(numeral(q - vec2(-0.2, 0.), 0), numeral(q - vec2(0.2, 0.), 7));
      else if (which == 3) dev = min(numeral(q - vec2(-0.2, 0.), 1), numeral(q - vec2(0.2, 0.), 1));
      else if (which == 1) { vec2 c = vec2(abs(q.x), q.y); dev = 9.; for (int i = 0; i < 3; i++) dev = min(dev, sdSeg(c, vec2(0., 0.32 - float(i)*0.26), vec2(0.36, 0.1 - float(i)*0.26)) - 0.07); }
      else dev = min(abs(length(q) - 0.36) - 0.07, sdBox(q, vec2(0.36, 0.07)));
      float ink = 1. - smoothstep(-bpx, bpx, dev);
      col = mix(col, ca*1.1 + 0.02, ink*(1. - max(headBand, foot)));
      // cloth: its weave, its folds, dust settled on its upper edge, and its fringe of grime
      float weave = 0.9 + 0.1*sin(vSuv.x*900.)*sin(vSuv.y*2300.);
      col *= weave*(0.88 + 0.2*fb2(vSuv*vec2(4., 12.) + float(which)*7.));
      col *= 0.8 + 0.25*sin(vSuv.x*18.85 + 1.3);
      col *= 1. - 0.3*smoothstep(0.25, 0., bu.y);
      diffuseColor.rgb = col;
    }`);
  });
  return m;
}

// ======================================================================= props ========================================

/**
 * The containers: one crisp mesh (3.2 long on its own x, 2.0 high, 1.85 deep; doors at its +x end), painted here from
 * its own coordinates so the paint goes with each copy, boldly, as on a 1970s paperback's cover: orange with a cream
 * diagonal and a checker row (`a`), deep teal with a hazard-yellow belt and cream castings (`b`), pale blue-grey with
 * an orange end and a big stencilled number (`c`). Enamel over steel, chipped on the castings, the rib crests and the
 * low edges; rust weeping from the roof rail and gathering in the feet of the corrugation; dust on the roof.
 */
function container(m: MeshStandardMaterial, kind: 'a' | 'b' | 'c'): MeshStandardMaterial {
  const base = kind === 'a' ? ORANGE : kind === 'b' ? ([0.012, 0.09, 0.075] as RGB) : ([0.4, 0.47, 0.54] as RGB);
  rework(m, `station-container-${kind}`, (s) => {
    begin(s, 'varying vec3 vNode; float kRough, kMetal;' + LIB_FUNCS);
    wearInto(s);
    own(s);
    s.vertexShader = head(s.vertexShader, 'varying vec3 vNode;');
    s.vertexShader = after(s.vertexShader, '#include <begin_vertex>', 'vNode = modelMatrix[3].xyz;');
    s.fragmentShader = head(s.fragmentShader, /* glsl */ `
      float sdSeg(vec2 p, vec2 a, vec2 b){ vec2 pa = p - a, ba = b - a; return length(pa - ba*clamp(dot(pa, ba)/dot(ba, ba), 0., 1.)); }
      float numeral(vec2 q, int v){
        const int BITS[10] = int[10](0x3F, 0x06, 0x5B, 0x4F, 0x66, 0x6D, 0x7D, 0x07, 0x7F, 0x6F);
        int bits = BITS[v];
        const float W = 0.2, H = 0.36, G = 0.045;
        vec2 A[7] = vec2[7](vec2(-W + G, H), vec2(W, H - G), vec2(W, -G), vec2(-W + G, -H), vec2(-W, -G), vec2(-W, H - G), vec2(-W + G, 0.));
        vec2 B[7] = vec2[7](vec2(W - G, H), vec2(W, G), vec2(W, -H + G), vec2(W - G, -H), vec2(-W, -H + G), vec2(-W, G), vec2(W - G, 0.));
        float dd = 9.;
        for (int i = 0; i < 7; i++) if (((bits >> i) & 1) == 1) dd = min(dd, sdSeg(q, A[i], B[i]));
        return dd - 0.06;
      }`);
    s.fragmentShader = after(s.fragmentShader, '#include <map_fragment>', /* glsl */ `{
      vec3 q = vOp, n = normalize(vOn);
      float px = length(fwidth(q))*0.8 + 1e-4;
      vec3 pic = diffuseColor.rgb;
      vec3 bare = vec3(dot(pic, vec3(0.333)))*vec3(0.85, 0.88, 0.92);
      bool side = abs(n.z) > 0.55, roof = n.y > 0.6, end = abs(n.x) > 0.55;
      // what it is: a corner casting, a locking bar on the doors, the roof rail; the crest or the foot of a rib
      vec3 aq = abs(q);
      float casting = step(1.42, aq.x)*step(0.74, aq.z)*max(step(q.y, 0.17), step(1.83, q.y));
      float bars = step(1.56, q.x)*(1. - smoothstep(0.022, 0.03, min(abs(aq.z - 0.26), abs(aq.z - 0.66))))*step(0.12, q.y)*step(q.y, 1.88);
      float hard = max(casting, bars);
      float crest = side ? smoothstep(0.885, 0.915, aq.z) : 0.;
      float valley = side ? 1. - smoothstep(0.86, 0.885, aq.z) : 0.;
      // the paint and its graphics, crisp
      vec3 col = ${vec3(base)};
      // across a face as it is seen: along a long side, or across an end (stretched to the side's length, for the bands)
      float lx = side ? (q.z >= 0. ? q.x : -q.x) : (n.x > 0. ? -q.z : q.z)*1.73;
      bool face = side || end;
      ${kind === 'a' ? `
      if (face) {
        float dg = abs(lx - (q.y - 1.)*0.85 + 0.25) - 0.34;
        col = mix(col, ${vec3(CREAM)}, 1. - smoothstep(-px, px, dg));
        vec2 ck = floor(vec2(side ? q.x : q.z, q.y - 1.62)/0.1);
        float row = step(1.62, q.y)*step(q.y, 1.82)*step(side ? aq.x : aq.z, side ? 1.38 : 0.76);
        col = mix(col, mod(ck.x + ck.y, 2.) < 0.5 ? ${vec3(INK)} : ${vec3(CREAM)}, row);
      }` : kind === 'b' ? `
      float beltD = abs(q.y - 1.02) - 0.24;
      col = mix(col, ${vec3(YELLOW)}, (1. - smoothstep(-px, px, beltD))*(roof ? 0. : 1.));
      col = mix(col, ${vec3(CREAM)}, casting);` : `
      col = mix(col, ${vec3(ORANGE)}, 1. - smoothstep(-px, px, q.x + 1.02));
      if (face && q.x > -1.4) {
        float hn = fract(sin(dot(floor(vNode.xz*2.), vec2(12.9898, 78.233)))*43758.5453);
        int d0 = int(hn*9.) + 1, d1 = int(fract(hn*13.7)*10.);
        vec2 nq = vec2((side ? lx - 0.3 : lx/1.73), q.y - 1.05);
        float nd = min(numeral(nq + vec2(0.3, 0.), d0), numeral(nq - vec2(0.3, 0.), d1));
        col = mix(col, ${vec3(INK)}*1.2, 1. - smoothstep(-px, px, nd));
      }`}
      // wear: chips to bare steel on castings, crests and low edges; rust from the roof rail and in the feet of the ribs; dust on the roof
      vec3 w = vNode*3.7 + q;
      float n1 = fb3(w*3.), n2 = noise3(w*17.);
      // (chips from the shared masks at a container's scale: centimetres on its castings, rib crests and low edges)
      vec4 wr = libWear(tWear, q, n, vNode + q, 1.1, fract(vNode.x*0.37 + vNode.z*0.11) + 0.01);
      float kreg = clamp(crest*0.45 + 0.5*exp(-q.y*6.) + casting*0.8 + (end ? 0.1 : 0.) + (wr.a - 0.6)*0.4 + (n1 - 0.5)*0.3 - 0.05, 0., 1.);
      float chip = smoothstep(0.5, 0.56, wr.r*(0.3 + kreg*0.95)), khalo = smoothstep(0.3, 0.5, wr.r*(0.3 + kreg*0.95))*(1. - chip);
      col = mix(col, col*1.12 + 0.015, khalo*0.6);
      col = mix(col, mix(vec3(0.16, 0.05, 0.025), bare*0.75 + 0.05, smoothstep(0.55, 0.8, wr.a + kreg*0.3)), chip);
      col = mix(col, bare*0.38, hard*(1. - ${kind === 'b' ? 'casting*0.85' : '0.'}));
      float drip = smoothstep(0.35, 0.8, wr.b)*exp(-(2. - q.y)/(0.25 + 0.7*noise2(vec2(q.x*3.1, 7.))));
      float sump = valley*exp(-q.y*4.5)*(0.5 + 0.5*n1);
      float rust = clamp((drip*0.5 + sump*0.8)*(roof ? 0. : 1.) + hard*0.3*n1, 0., 1.);
      col = mix(col, vec3(0.15, 0.045, 0.012)*(0.6 + 0.6*n2), rust*0.6);
      float dust = roof ? smoothstep(0.3, 0.7, fb3(w*1.3)) : 0.;
      col = mix(col, vec3(0.32, 0.3, 0.27), dust*0.6);
      col *= 1. - 0.25*smoothstep(0.5, 0.9, fb3(w*0.8 + 5.));
      col *= mix(0.55, 1., smoothstep(0., 0.35, q.y));
      diffuseColor.rgb = col;
      kRough = clamp(mix(0.45 + 0.15*n2, 0.35*TEXR + 0.2, max(chip, hard)) + rust*0.4 + dust*0.4, 0.05, 1.);
      kMetal = max(chip*0.6, hard)*(1. - rust);
    }`);
    s.fragmentShader = after(s.fragmentShader, '#include <roughnessmap_fragment>', 'roughnessFactor = kRough;');
    s.fragmentShader = after(s.fragmentShader, '#include <metalnessmap_fragment>', 'metalnessFactor = kMetal;');
  });
  return m;
}

/** Read the model's vertex colour in a reworked shader: `vPaint` its paint, `vOpen` how open that corner is (1 in the open, toward 0 in a crevice). */
function painted(s: Shader): void {
  s.vertexShader = head(s.vertexShader, 'varying vec4 vPaintV;');
  s.vertexShader = after(s.vertexShader, '#include <begin_vertex>', `
    #if defined(USE_COLOR_ALPHA)
    vPaintV = color;
    #elif defined(USE_COLOR)
    vPaintV = vec4(color, 1.);
    #else
    vPaintV = vec4(0.5, 0.5, 0.5, 1.);
    #endif`);
  s.fragmentShader = head(s.fragmentShader, 'varying vec4 vPaintV;');
}

/** Rubber, cloth, moulded plastic, leaves, leather: the vertex colour, rough, a little grime where it is shut in. (`key`, `rough`, `sky`: how rough, how much it mirrors.) */
function propPlain(key: string, rough: number, sky: number): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ vertexColors: true, roughness: rough, metalness: 0, envMapIntensity: sky });
  rework(m, `station-prop-${key}`, (s) => {
    begin(s, 'float qK;');
    painted(s);
    s.fragmentShader = after(s.fragmentShader, '#include <color_fragment>', /* glsl */ `{
      qK = fb3(vWp*2.6);
      diffuseColor.rgb = vPaintV.rgb*(0.88 + 0.2*qK)*(1. - 0.55*(1. - clamp(vPaintV.a, 0., 1.)))*mix(0.65, 1., smoothstep(0., 0.3, vWp.y));
    }`);
    s.fragmentShader = after(s.fragmentShader, '#include <roughnessmap_fragment>', `roughnessFactor = clamp(roughnessFactor*(0.85 + 0.3*qK), 0.04, 1.);`);
    s.fragmentShader = after(s.fragmentShader, '#include <lights_fragment_end>', 'reflectedLight.indirectDiffuse *= 0.35 + 0.65*vPaintV.a; reflectedLight.indirectSpecular *= 0.4 + 0.6*vPaintV.a;');
  });
  return m;
}

/** Lamps, lit buttons, indicators: the vertex colour is the light's, about as strong as the marquee's bulbs, breathing slowly. */
function propGlow(key: string, power: number): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: 0x101010, roughness: 0.3, metalness: 0, emissive: 0xffffff, emissiveIntensity: power, vertexColors: true });
  rework(m, `station-${key}`, (s) => {
    begin(s);
    painted(s);
    s.fragmentShader = after(s.fragmentShader, '#include <emissivemap_fragment>', `{ float gk = hash3(floor(vWp*3.)); vec3 gc = vPaintV.rgb; float gm = max(gc.r, max(gc.g, gc.b)); gc = pow(gc/max(gm, 1e-3), vec3(1.35))*gm; totalEmissiveRadiance *= gc*(0.93 + 0.05*sin(uTime*(0.9 + gk) + gk*40.) + 0.02*noise2(vec2(uTime*5., gk*9.)));
      // (Look.life) the coloured indicators, not the white lamps: some blink, some beat twice, each on its own rhythm
      float gs = 1. - min(vPaintV.r, min(vPaintV.g, vPaintV.b))/max(max(vPaintV.r, max(vPaintV.g, vPaintV.b)), 1e-3);
      float gw = fract(gk*7.31), gph = fract(uTime/(0.8 + 2.2*fract(gk*13.7)) + gk*5.);
      float gb = gw < 0.4 ? mix(0.1, 1., smoothstep(0., 0.03, gph)*(1. - smoothstep(0.47, 0.5, gph)))
        : gw < 0.6 ? mix(0.2, 1., max(exp(-pow((gph - 0.1)*28., 2.)), exp(-pow((gph - 0.24)*28., 2.)))) : 1.;
      totalEmissiveRadiance *= mix(1., gb, uLife*smoothstep(0.45, 0.7, gs)); }`);
  });
  m.userData = { cast: false };
  return m;
}

/**
 * A cathode-ray screen, behind its glass: scan lines, a few rows of blocky text that change now and then, a slow
 * cursor, a small trace running along its foot, the picture bowed and darkened toward its corners. The vertex colour
 * is its phosphor's (amber, green, cyan). Each screen keeps its own text (from where its middle is).
 */
function propScreen(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: 0x050605, roughness: 0.12, metalness: 0, emissive: 0xffffff, emissiveIntensity: 1, envMapIntensity: 1.4, vertexColors: true });
  rework(m, 'station-screen', (s) => {
    begin(s);
    uvs(s);
    painted(s);
    s.fragmentShader = after(s.fragmentShader, '#include <emissivemap_fragment>', /* glsl */ `{
      vec3 mid = faceMid(vWp, vSuv, vSuv - 0.5);
      float sid = hash3(floor(mid*5. + 0.5) + 0.7);
      // the glass is bowed: the picture with it, and it falls off toward the corners
      vec2 c = vSuv - 0.5;
      c *= 1. + 0.14*dot(c, c);
      vec2 q = c + 0.5;
      float inside = smoothstep(0.5, 0.46, max(abs(c.x), abs(c.y)));
      float vig = 1. - 0.55*smoothstep(0.15, 0.55, length(c));
      // text: rows of blocky characters, each row rewritten now and then
      const float ROWS = 9., COLS = 22.;
      vec2 cell = vec2(q.x*COLS, (1. - q.y)*ROWS);
      vec2 ci = floor(cell), cf = fract(cell);
      float epoch = floor(uTime*0.35 + hash1(vec2(ci.y, sid*17.))*3.);
      float rowLen = floor(hash1(vec2(ci.y, epoch + sid*31.))*COLS*0.9) + 2.;
      float lastRow = mod(floor(uTime*0.35 + sid*5.), ROWS - 2.);
      float show = step(ci.x, rowLen)*step(ci.x, COLS - 2.)*step(0.5, ci.x)*step(ci.y, lastRow)*step(0.5, ci.y);
      show *= step(0.18, hash1(vec2(ci.x*1.7 + epoch, ci.y + sid*9.)));                        // spaces between words
      vec2 px = floor(vec2(cf.x*5., cf.y*7.));
      float on = step(0.45, hash1(px + ci*7.3 + epoch*1.9 + sid*13.))*step(0.5, px.x)*step(px.x, 3.5)*step(0.5, px.y)*step(px.y, 5.5);
      float text = on*show;
      // the cursor, after the last row's last character
      float lastLen = floor(hash1(vec2(lastRow, floor(uTime*0.35 + hash1(vec2(lastRow, sid*17.))*3.) + sid*31.))*COLS*0.9) + 2.;
      float cur = step(abs(ci.x - min(lastLen + 1., COLS - 2.)), 0.5)*step(abs(ci.y - lastRow), 0.5)*step(0.15, cf.x)*step(cf.x, 0.85)*step(0.1, cf.y)*step(cf.y, 0.85)*step(0.5, fract(uTime*1.1));
      // a trace running along the foot
      float wave = 0.09 + 0.035*sin(q.x*23. + uTime*2.3 + sid*6.) + 0.02*sin(q.x*57. - uTime*3.1);
      float trace = (1. - smoothstep(0.003, 0.009, abs(q.y - wave)))*step(0.05, q.x)*step(q.x, 0.95);
      float scan = 0.78 + 0.22*sin(q.y*520.) ;
      float roll = 0.9 + 0.1*smoothstep(0.96, 1., fract(q.y*0.5 - uTime*0.15 + sid));
      float k = (max(text, cur)*1. + trace*0.8 + 0.035)*scan*roll*vig*inside;
      // (kept below where the film curve would turn amber and green to white)
      vec3 phos = pow(vPaintV.rgb/max(max(vPaintV.r, max(vPaintV.g, vPaintV.b)), 0.05), vec3(1.3));
      totalEmissiveRadiance = phos*k*1.25;
    }`);
  });
  m.userData = { cast: false };
  return m;
}

/**
 * Decals: labels, placards, stencils and posters, cards 2 mm off the props, cut from one atlas by its alpha (crisp at
 * any distance: the cut is sharpened by how fast the alpha turns across a pixel). Plain ones are printed film: satin,
 * lit and shadowed like the rest, a little grime and wear over them so they are not pasted on. Lit ones are back-lit
 * signs and panels: the picture is their light, at about a screen's strength, with a faint panel grain. Vertex colour:
 * rgb multiplies the picture, alpha is how open it is. With no atlas they are not drawn at all.
 */
function propDecal(atlas: Texture | null, glowing: boolean): MeshStandardMaterial {
  const m = new MeshStandardMaterial({
    map: atlas, color: 0xffffff, roughness: glowing ? 0.25 : 0.6, metalness: 0, vertexColors: true,
    alphaTest: 0.5, alphaToCoverage: true, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4,
    emissive: glowing ? 0xffffff : 0x000000,
  });
  m.visible = !!atlas;
  rework(m, `station-decal${glowing ? '-lit' : ''}`, (s) => {
    begin(s, 'vec3 dTex; float dA;');
    painted(s);
    s.fragmentShader = after(s.fragmentShader, '#include <map_fragment>', 'dTex = diffuseColor.rgb; dA = diffuseColor.a;');
    s.fragmentShader = after(s.fragmentShader, '#include <color_fragment>', /* glsl */ `{
      float open = clamp(vPaintV.a, 0., 1.);
      vec3 pic = dTex*vPaintV.rgb;
      // worn: rubbed thin in spots, and the odd scrape through it
      float n1 = fb3(vWp*3.1 + 4.), n2 = noise3(vWp*23. + 9.);
      float wear = smoothstep(0.66, 0.86, n1*0.6 + n2*0.45);
      dA = dA*(1. - 0.9*smoothstep(0.82, 0.9, n1*0.5 + n2*0.6));
      ${glowing ? 'diffuseColor.rgb = pic*0.06;' : /* glsl */ `
      pic = mix(pic, pic*0.6 + 0.03, wear*0.5);
      pic *= (1. - 0.45*(1. - open))*(1. - 0.22*smoothstep(0.45, 0.85, fb3(vWp*1.3 + 7.)));
      diffuseColor.rgb = pic;`}
      // the cut, kept a pixel wide whatever the distance
      diffuseColor.a = clamp((dA - 0.5)/max(fwidth(dA), 1e-4) + 0.5, 0., 1.);
    }`);
    if (glowing) s.fragmentShader = after(s.fragmentShader, '#include <emissivemap_fragment>', /* glsl */ `{
      float grain = 0.93 + 0.07*sin(vWp.y*900.);
      // (Look.life) about one panel in four stutters a moment every several seconds, as a tired tube does
      float sk = hash3(floor(vWp*2.) + 3.1), st = fract(uTime/(5. + 6.*sk) + sk*7.);
      float stut = sk > 0.75 ? 1. - 0.22*step(st, 0.04)*step(0.5, fract(uTime*11.)) : 1.;
      totalEmissiveRadiance = dTex*vPaintV.rgb*1.15*grain*(0.97 + 0.03*sin(uTime*1.7 + vWp.x*3.))*mix(1., stut, uLife);
    }`);
  });
  m.userData = { cast: false };
  return m;
}

// (what is outside the window, its looks and its motion: levels/station-outside.ts)

// ======================================================================= the air's lights and motes ===================

/**
 * Flat cards, all one mesh: each a strip of `cuts` pieces from end to end (where on it a corner is, is said by `uv`:
 * x along it, y across), and whatever else each card carries.
 */
function cards(n: number, carry: Record<string, [number, (i: number) => number[]]>, cuts = 1): BufferGeometry {
  const per = (cuts + 1) * 2, g = new BufferGeometry(), uv = new Float32Array(n * per * 2), index: number[] = [];
  for (let i = 0; i < n; i++) {
    for (let k = 0; k <= cuts; k++) uv.set([k / cuts, 0, k / cuts, 1], (i * per + k * 2) * 2);
    for (let k = 0; k < cuts; k++) { const a = i * per + k * 2; index.push(a, a + 2, a + 3, a, a + 3, a + 1); }
  }
  g.setAttribute('position', new BufferAttribute(new Float32Array(n * per * 3), 3)); g.setAttribute('uv', new BufferAttribute(uv, 2));
  for (const [name, [size, fill]] of Object.entries(carry)) {
    const a = new Float32Array(n * per * size);
    for (let i = 0; i < n; i++) { const v = fill(i); for (let k = 0; k < per; k++) a.set(v, (i * per + k) * size); }
    g.setAttribute(name, new BufferAttribute(a, size));
  }
  g.setIndex(index);
  return g;
}

/** The soft warm light under each work-light: a card turned about the upright to face the eye, wide at its foot, fading down and out. */
function shafts(at: RGB[]): Mesh {
  return lit(cards(at.length, { at: [4, (i) => [...at[i], (i * 0.618 + 0.2) % 1]] }),
    /* glsl */ `attribute vec4 at; varying vec2 vUv; varying vec3 vWp; varying float vSeed;
    void main(){
      vUv = uv; vSeed = at.w;
      vec3 right = normalize(vec3(viewMatrix[0][0], 0., viewMatrix[2][0]));
      float down = uv.y*(at.y - 0.05);
      vec3 p = at.xyz + right*(uv.x - 0.5)*(0.7 + down*0.42) - vec3(0., down, 0.);
      vWp = p;
      gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.);
    }`,
    /* glsl */ `precision highp float; uniform float uTime; varying vec2 vUv; varying vec3 vWp; varying float vSeed;
    ${NOISE}
    void main(){
      float a = 1. - abs(vUv.x - 0.5)*2.;
      float v = vUv.y;
      float k = pow(max(a, 0.), 1.8)*pow(max(1. - v, 0.), 1.4)*smoothstep(0., 0.05, v);      // (max: at its foot 1 - v can come out a hair below 0, and pow of that is not a number)
      k *= 0.75 + 0.35*noise2(vec2(vWp.x*1.5 + vWp.z, vWp.y*0.8 - uTime*0.12 + vSeed*9.));
      float d = distance(vWp, cameraPosition);
      gl_FragColor = vec4(${vec3(WORK)}*k*0.035*smoothstep(1.5, 5., d), 1.);
    }`, 6);
}

/** A soft round of light about each lamp, facing the eye; `pulse` (GLSL of t and the lamp's place) says how it breathes. */
function halos(at: RGB[], colour: RGB, size: number, gain: number, pulse = '1.', look = false): Mesh {
  return lit(cards(at.length, { at: [3, (i) => at[i]] }),
    /* glsl */ `attribute vec3 at; uniform float uTime, uMade, uLife; uniform vec3 uHalo; varying vec2 vUv; varying float vK;
    void main(){
      vUv = uv*2. - 1.;
      float t = uTime; vec3 p = at;
      vK = max(${pulse}, 0.)*uHalo.y;
      vec4 mv = viewMatrix*vec4(at, 1.);
      mv.xy += vUv*${f(size)}*uHalo.x;
      mv.z += ${f(size * 0.5)};                 // (brought a little toward the eye, so the lamp's own housing does not cut it)
      gl_Position = projectionMatrix*mv;
    }`,
    /* glsl */ `precision highp float; varying vec2 vUv; varying float vK;
    void main(){
      float r = length(vUv);
      float a = pow(max(1. - r, 0.), 2.6) + pow(max(1. - r*3., 0.), 2.)*0.6;
      gl_FragColor = vec4(${vec3(colour)}*a*${f(gain)}*vK, 1.);
    }`, 7, look ? { uHalo: LOOK_U.halo } : {});
}

/** Steam from a vent high on a side wall: a long card leaving the louvres, curling up and out, torn into threads, in puffs. */
function steam(from: { at: RGB; dir: RGB }[]): Mesh {
  return lit(cards(from.length, { at: [4, (i) => [...from[i].at, (i * 0.618 + 0.4) % 1]], dir: [3, (i) => from[i].dir] }, 12),
    /* glsl */ `attribute vec4 at; attribute vec3 dir; varying vec2 vUv; varying vec3 vWp; varying float vSeed;
    void main(){
      float u = uv.x, v = uv.y - 0.5;
      vec3 p0 = at.xyz + dir*(u*2.6) + vec3(0., u*u*1.6, 0.);
      vec3 across = normalize(cross(dir + vec3(0., u*1.2, 0.), cameraPosition - p0));
      vec3 p = p0 + across*v*(0.25 + 1.5*pow(u, 0.8));
      vUv = vec2(u, v*2.); vWp = p; vSeed = at.w;
      gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.);
    }`,
    /* glsl */ `precision highp float; uniform float uTime; varying vec2 vUv; varying vec3 vWp; varying float vSeed;
    ${NOISE}
    void main(){
      float u = clamp(vUv.x, 0., 1.), v = clamp(vUv.y, -1., 1.);
      float puff = 0.55 + 0.45*smoothstep(0.3, 0.7, noise2(vec2(uTime*0.35 + vSeed*13., 1.)));
      float th = noise2(vec2(u*4. - uTime*0.9, v*2. + vSeed*9.))*0.6 + noise2(vec2(u*9. - uTime*1.7, v*4.5 + vSeed*3.))*0.4;
      float soft = 1. - v*v;
      float a = smoothstep(0.3, 0.9, th + 0.3*soft)*smoothstep(0., 0.1, u)*pow(max(1. - u, 0.), 1.3)*soft*puff;
      gl_FragColor = vec4(vec3(0.55, 0.52, 0.5)*a*0.06, 1.);
    }`, 8);
}

/** Dust in the air of the pen: sparse, slow, drifting, in a box that goes where the eye goes; it shows where the work-lights fall. */
function motes(count: number, lamps: RGB[], win: RGB, winSize: RGB): Points {
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < pos.length; i++) pos[i] = Math.random();
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  const L = Array.from({ length: 6 }, (_, i) => new Vector3(...(lamps[i] ?? [0, -99, 0])));
  const m = new ShaderMaterial({
    uniforms: {
      uTime: TIME, uPx: PX, uLamps: { value: L }, uBox: { value: new Vector3(20, 9, 20) },
      uShaft: LOOK_U.shaft, uStar: { value: new Vector3(...STAR).normalize() }, uWinAt: { value: new Vector3(...win) }, uWin: { value: new Vector3(...winSize) },
    }, transparent: true, blending: AdditiveBlending, depthWrite: false,
    vertexShader: /* glsl */ `uniform float uTime, uPx, uShaft; uniform vec3 uBox, uLamps[6], uStar, uWinAt, uWin; varying vec3 vCol;
      void main(){
        vec3 s = position, p = s*uBox;
        float h1 = fract(s.x*91.7 + s.y*13.3), h2 = fract(s.z*57.1 + s.x*7.9);
        float ph = uTime*(0.05 + 0.08*h2) + h1*40.;
        p += vec3(sin(ph), 0.5*sin(ph*0.7 + 2.), cos(ph*0.83 + h2*9.))*(0.5 + 0.8*h1) + vec3(uTime*0.03, -uTime*0.012, 0.);
        vec3 mid = vec3(cameraPosition.x, 4.4, cameraPosition.z);
        p = mod(p - mid + uBox*0.5, uBox) - uBox*0.5 + mid;
        vec4 mv = viewMatrix*vec4(p, 1.); float z = -mv.z;
        gl_Position = projectionMatrix*mv;
        float px = uPx*mix(0.004, 0.011, h1*h1)/max(z, 0.1);
        gl_PointSize = max(px, 1.2);
        float light = 0.05;
        for (int i = 0; i < 6; i++) { vec3 d = p - uLamps[i]; float r = 0.5 + max(-d.y, 0.)*0.36; light += exp(-dot(d.xz, d.xz)/(r*r))*step(d.y, 0.); }
        float glint = 0.6 + 0.4*sin(uTime*(1. + 3.*h2) + h1*60.);
        // (Look.motes) in the star's shaft: back along the light from here, does it come in through the window?
        vec3 sc = vec3(0.);
        if (uShaft > 0. && p.z > uWinAt.z) {
          vec2 wq = abs((p + uStar*((uWinAt.z - p.z)/uStar.z)).xy - uWinAt.xy);
          float e = min(min(uWin.x - wq.x, uWin.y - wq.y), (uWin.x + uWin.y - uWin.z - wq.x - wq.y)*0.7071);
          sc = ${vec3(STARLIGHT)}*smoothstep(0., 0.4, e)*uShaft*0.9;
        }
        vCol = (${vec3(WORK)}*light + sc)*glint*0.55*min(1., px*px/1.5)*smoothstep(0.5, 2.5, z)*(1. - smoothstep(uBox.x*0.35, uBox.x*0.5, length(p.xz - cameraPosition.xz)));
      }`,
    fragmentShader: /* glsl */ `precision highp float; varying vec3 vCol;
      void main(){ float a = 1. - smoothstep(0.1, 1., length(gl_PointCoord - 0.5)*2.); gl_FragColor = vec4(vCol*a, 1.); }`,
  });
  m.userData = { cast: false };
  const o = new Points(g, m);
  o.frustumCulled = false; o.renderOrder = 9;
  return o;
}

/**
 * (Look.motes) Dust in the star's shaft: a few hundred specks drifting in the air over the pen, seen only where the
 * star's light, come in through the window, falls on them; cold, faint, fading out close to the eye and far from it.
 */
function shaftMotes(count: number, win: RGB, winSize: RGB, lo: Vector3, size: Vector3): Points {
  const pos = new Float32Array(count * 3);
  let seed = 7;
  for (let i = 0; i < pos.length; i++) { seed = (seed * 16807) % 2147483647; pos[i] = seed / 2147483647; }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  const m = new ShaderMaterial({
    uniforms: {
      uTime: TIME, uPx: PX, uShaft: LOOK_U.shaft, uLo: { value: lo }, uSize: { value: size },
      uStar: { value: new Vector3(...STAR).normalize() }, uWinAt: { value: new Vector3(...win) }, uWin: { value: new Vector3(...winSize) },
    }, transparent: true, blending: AdditiveBlending, depthWrite: false,
    vertexShader: /* glsl */ `uniform float uTime, uPx, uShaft; uniform vec3 uLo, uSize, uStar, uWinAt, uWin; varying vec3 vCol;
      void main(){
        vec3 s = position;
        float h1 = fract(s.x*91.7 + s.y*13.3), h2 = fract(s.z*57.1 + s.x*7.9);
        float ph = uTime*(0.04 + 0.06*h2) + h1*40.;
        vec3 p = s*uSize + vec3(sin(ph), 0.6*sin(ph*0.7 + 2.), cos(ph*0.83 + h2*9.))*(0.4 + 0.6*h1) + vec3(uTime*0.025, -uTime*0.01, uTime*0.012);
        p = mod(p, uSize) + uLo;
        vec4 mv = viewMatrix*vec4(p, 1.); float z = -mv.z;
        gl_Position = projectionMatrix*mv;
        float px = uPx*mix(0.05, 0.1, h1*h1)/max(z, 0.1);
        gl_PointSize = clamp(px, 4., 16.);
        vec2 wq = abs((p + uStar*((uWinAt.z - p.z)/uStar.z)).xy - uWinAt.xy);
        float e = min(min(uWin.x - wq.x, uWin.y - wq.y), (uWin.x + uWin.y - uWin.z - wq.x - wq.y)*0.7071);
        float glint = 0.55 + 0.45*sin(uTime*(0.7 + 2.*h2) + h1*60.);
        // (not close before the window, where a speck reads as one more star)
        vCol = ${vec3(STARLIGHT)}*smoothstep(0., 0.5, e)*glint*uShaft*2.4*min(1., px*px/64.)*smoothstep(1., 3.5, z)*(1. - smoothstep(14., 24., z))*smoothstep(uWinAt.z + 2., uWinAt.z + 5., p.z);
        if (vCol.r + vCol.g + vCol.b < 1e-4) gl_Position = vec4(2., 2., 2., 1.);
      }`,
    fragmentShader: /* glsl */ `precision highp float; varying vec3 vCol;
      void main(){ float a = 1. - smoothstep(0., 1., length(gl_PointCoord - 0.5)*2.); gl_FragColor = vec4(vCol*a*a, 1.); }`,
  });
  m.userData = { cast: false };
  const o = new Points(g, m);
  o.frustumCulled = false; o.renderOrder = 9;
  return o;
}
let dustShaft: Points | null = null;

// ======================================================================= the probe and the mirror =====================

let probeRT: WebGLRenderTarget | null = null, probed = false;
let mirrorRT: WebGLRenderTarget | null = null;
let deckMat: MeshStandardMaterial | null = null;
let decks: Mesh[] = [], hall: Object3D | null = null, airy: Object3D[] = [];
const probeAt = new Vector3(0, 2.4, 6);

/**
 * What the hall's shiny things mirror: the hall itself, drawn once from the middle of the pen into a picture of every
 * direction (the sky's own picture is wrong indoors). Everything that is not the hall, the sky or a light is hidden
 * while it is drawn.
 */
function probe(): void {
  const hidden: Object3D[] = [];
  const drawn = (o: Object3D): boolean => { let any = false; o.traverse((c) => { const k = c as unknown as Record<string, boolean>; if (k.isMesh || k.isPoints || k.isLine || k.isSprite) any = true; }); return any; };
  for (const o of scene.children) if (o !== hall && o !== Sky.dome && !(o as unknown as { isLight?: boolean }).isLight && o.visible && drawn(o)) { o.visible = false; hidden.push(o); }
  for (const o of airy) if (o.visible) { o.visible = false; hidden.push(o); }
  const on = MIRROR.on.value;
  MIRROR.on.value = 0;
  const pm = new PMREMGenerator(renderer);
  probeRT = pm.fromScene(scene, 0.02, 0.1, 400, { size: 256, position: probeAt });
  pm.dispose();
  MIRROR.on.value = on;
  for (const o of hidden) o.visible = true;
  scene.environment = probeRT.texture;
  scene.environmentIntensity = 1;
}

const eyeCam = new PerspectiveCamera();
let mirrorTick = 0, mirrorFresh = false;
const mirrorEye = new Vector3(), mirrorTurn = new Quaternion();
const _eye = new Vector3(), _look = new Vector3(), _rot = new Matrix4(), _up = new Vector3(0, 1, 0), _o = new Vector3(), _plane = new Plane(), _clip = new Vector4(), _q = new Vector4();
/**
 * What the deck mirrors: the scene drawn from the eye's reflection in the deck (y = 0), into a picture a third the screen's size with
 * its own smaller copies (for the duller plates), the way three's Reflector does it: the eye mirrored, looking at its
 * target mirrored; the picture's matrix taken before the near plane is laid on the deck, so nothing under it is drawn.
 */
function mirror(): void {
  if (!mirrorRT || decks.length === 0 || !Sky.sun.shadow.map) return;
  const w = Math.max(2, Math.round(Post.w * MIRROR_SCALE)), h = Math.max(2, Math.round(Post.h * MIRROR_SCALE));
  if (mirrorRT.width !== w || mirrorRT.height !== h) mirrorRT.setSize(w, h);
  camera.updateMatrixWorld();
  _eye.setFromMatrixPosition(camera.matrixWorld);
  // from high up the deck is seen too steeply to mirror much: the hall's probe stands in, and the picture is not drawn
  const high = _eye.y > MIRROR_HIGH;
  if (deckMat) deckMat.envMapIntensity = high ? 0.6 : 0;
  if (_eye.y < 0.02 || high) { MIRROR.on.value = 0; mirrorFresh = false; return; }
  // drawn every other picture: the deck reads the last one through the matrix it was drawn with, so what stands still
  // is mirrored exactly where it is; only what moves is a picture late. A cut (the eye jumps) draws it at once.
  mirrorTick++;
  if (!MIRROR_EVERY.value && mirrorFresh && (mirrorTick & 1) === 1 && _eye.distanceToSquared(mirrorEye) < 0.25 && camera.quaternion.angleTo(mirrorTurn) < 0.15) return;
  mirrorEye.copy(_eye); mirrorTurn.copy(camera.quaternion); mirrorFresh = true;
  _rot.extractRotation(camera.matrixWorld);
  _look.set(0, 0, -1).applyMatrix4(_rot).add(_eye);
  eyeCam.position.set(_eye.x, -_eye.y, _eye.z);
  eyeCam.up.set(0, 1, 0).applyMatrix4(_rot).reflect(_up);
  eyeCam.lookAt(_look.x, -_look.y, _look.z);
  eyeCam.near = camera.near; eyeCam.far = camera.far;
  eyeCam.updateMatrixWorld();
  eyeCam.projectionMatrix.copy(camera.projectionMatrix);
  MIRROR.mat.value.set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1).multiply(eyeCam.projectionMatrix).multiply(eyeCam.matrixWorldInverse);
  // the near plane laid on the deck
  _plane.setFromNormalAndCoplanarPoint(_up, _o.set(0, 0, 0)).applyMatrix4(eyeCam.matrixWorldInverse);
  _clip.set(_plane.normal.x, _plane.normal.y, _plane.normal.z, _plane.constant);
  const e = eyeCam.projectionMatrix.elements;
  _q.set((Math.sign(_clip.x) + e[8]) / e[0], (Math.sign(_clip.y) + e[9]) / e[5], -1, (1 + e[10]) / e[14]);
  _clip.multiplyScalar(2 / _clip.dot(_q));
  e[2] = _clip.x; e[6] = _clip.y; e[10] = _clip.z + 1; e[14] = _clip.w;
  eyeCam.projectionMatrixInverse.copy(eyeCam.projectionMatrix).invert();

  const was = renderer.getRenderTarget(), auto = renderer.shadowMap.autoUpdate;
  for (const d of decks) d.visible = false;
  renderer.shadowMap.autoUpdate = false;
  renderer.setRenderTarget(mirrorRT);
  renderer.clear();
  renderer.render(scene, eyeCam);
  renderer.setRenderTarget(was);
  renderer.shadowMap.autoUpdate = auto;
  for (const d of decks) d.visible = true;
  MIRROR.on.value = 1;
}

// ======================================================================= what moves ===================================

let hook: { o: Object3D; pos: Vector3; quat: Quaternion; pivot: Vector3 } | null = null;
let drones: { o: Object3D; home: Vector3; seed: number }[] = [];
let beacons: { light: PointLight; toward: number; phase: number }[] = [];
let lamps: PointLight[] = [], floods: SpotLight[] = [], door: SpotLight | null = null;
let hitNext = 0;
/** (Look) the marquee's light on the hoop, as the hoop's file made it; the score as last shown; the hall's metals and how much they mirrored */
let hoopLamp: PointLight | null = null, hoopLampWas = { i: 1.6, d: 3 };
const shown = [-1, -1];
let metals: { m: MeshStandardMaterial; was: number }[] = [];
/** the sun's shadow as the engine had it, to give back */
let wasShadow: { l: number; r: number; t: number; b: number; n: number; f: number; bias: number; nb: number } | null = null;
const _qa = new Quaternion(), _qb = new Quaternion(), _m4 = new Matrix4(), _v = new Vector3(), _pv = new Vector3();
/** which way a drone's lens looks, in its own model: along its own +x */
const LENS = new Quaternion().setFromAxisAngle(new Vector3(0, 1, 0), -Math.PI / 2);

/** Take the sun's shadow camera round the whole hall as the star sees it (it is aimed by Sky from 70 m off, at its target). */
function fitShadow(d: Dims): void {
  const sun = Sky.sun, c = sun.shadow.camera;
  if (!wasShadow) wasShadow = { l: c.left, r: c.right, t: c.top, b: c.bottom, n: c.near, f: c.far, bias: sun.shadow.bias, nb: sun.shadow.normalBias };
  const dir = new Vector3(...STAR).normalize(), tgt = sun.target.position, pos = dir.clone().multiplyScalar(70).add(tgt);
  const view = new Matrix4().lookAt(pos, tgt, new Vector3(0, 1, 0)).setPosition(pos).invert();
  const hl = d.marks.hall ?? [WX, CEIL, ZB], z1 = d.marks.wall1?.[2] ?? Z1;
  const box = new Box3(new Vector3(-hl[0] - 0.6, -0.3, hl[2] - 1.2), new Vector3(hl[0] + 0.6, hl[1] + 1.8, z1 + 0.6));
  const lo = new Vector3(Infinity, Infinity, Infinity), hi = new Vector3(-Infinity, -Infinity, -Infinity);
  for (let i = 0; i < 8; i++) {
    _v.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z).applyMatrix4(view);
    lo.min(_v); hi.max(_v);
  }
  c.left = lo.x; c.right = hi.x; c.bottom = lo.y; c.top = hi.y; c.near = Math.max(0.5, -hi.z - 2); c.far = -lo.z + 2;
  c.updateProjectionMatrix();
  sun.shadow.bias = -0.0003; sun.shadow.normalBias = 0.035;
}


if (import.meta.env.DEV) (globalThis as Record<string, unknown>).__bay = { KNEE, SOFT, SPEC_AA, FLOOD, DOOR, MIRROR_EVERY, floods: (): SpotLight[] => floods, door: (): SpotLight | null => door };

export const STATION: Level = {
  id: 'station',
  name: 'Bay 07',
  sky: {
    sun: STAR, sunColour: STARLIGHT, sunPower: STAR_POWER,
    bands: [[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 0, 0]],
    below: [0, 0, 0], ground: [0.1, 0.09, 0.085],
    glow: [0, 0, 0],
    clouds: 0, cloudLit: [0, 0, 0], cloudShade: [0, 0, 0],
    stars: 1.3,
    skyLight: [0.21, 0.2, 0.2], skyPower: 1, rim: [0.42, 0.58, 1.0], rimPower: 0.35, rimFrom: [0.1, 0.25, -1],
    haze: [0.06, 0.052, 0.046], hazeDensity: 0.006,
    mirror: 1,
    // deep space: a blue-black field and many stars, the lit station the jewel in it; only a faint cool nebula behind the
    // hoop and a little to the right, violet off to the left
    deep: { warm: [0.0035, 0.011, 0.019], cool: [0.007, 0.0035, 0.016], thin: [0.0003, 0.0005, 0.0018], amount: 0.3, heart: [0.3, 0.12, -1], coolAt: [-0.7, 0.45, -0.6], star: [0.6, 0.6, 0.58] },
  },
  // the stars and the station outside stay crisp: little softening, and only far off; a little more glow than elsewhere
  grade: { soft: 0.12, reach: 260, bloom: 0.09 },
  tilt: 0.2,

  async dress(dims: Dims): Promise<Record<string, Material>> {
    const [deckT, panelT, treadT, galvT] = await Promise.all([want('deckplate', 'steel'), want('paintpanel', 'steel'), want('treadplate', 'steel'), want('galvanised', 'steel'), fetchTile('steel'), fetchTile('padding'), fetchLibrary()]);
    // what each thing is made of, and how it wears (station-materials.ts)
    libraryPlaces(dims);
    const L = hallLooks(), PL = propLooks();

    // the owner's mark: numbers, not colour (red: how much of a texel it covers; green: how far to its edge)
    const mark = await picture('assets/levels/station/fal-mark.png', false, false).catch(() => { console.warn('Bay 07: no fal-mark.png; the deck goes without'); return null; });
    // the props' decals: one atlas, laid on by glTF's uv (its top-left is 0, 0)
    const atlas = await picture('assets/props/bay-decals.webp', true, false).then((t) => { t.flipY = false; t.needsUpdate = true; return t; }).catch(() => { console.warn('Bay 07: no bay-decals.webp; the decals are not drawn'); return null; });
    const court = surface(deckT, 2.4);
    deck(court, dims, mark);
    court.envMapIntensity = LITE ? 0.6 : 0;
    court.userData = { cast: false };
    deckMat = court;
    const wall = surface(panelT, 1.6);
    wall.normalScale.setScalar(0.35);
    shell(wall);
    const door = new MeshStandardMaterial({ color: 0x9a9a9a, roughness: 1, metalness: 1 });
    doorway(door);

    // lamps: the work-lights' faces, the tungsten bulbs, the beacons, the grow tubes, the field's emitters, the marquee
    const lamp = shining('lamp', [1.0, 0.9, 0.76], 14, '1.', [0.9, 0.9, 0.9]);
    const lampWarm = shining('lamp-warm', TUNGSTEN, 9, '0.92 + 0.08*noise2(vec2(uTime*7., vWp.x + vWp.z))', [0.9, 0.8, 0.6]);
    const red = shining('beacon-red', [1, 0.06, 0.02], 7, `0.15 + 3.*${revolving('3.1', 'step(0., vWp.x)*2.4')}`, [0.3, 0.01, 0.01]);
    const amber = shining('beacon-amber', AMBER, 8,
      `(uTime > uMade ? smoothstep(0., 0.15, uTime - uMade)*(1. - smoothstep(3.6, 5.2, uTime - uMade)) : 0.)*(0.3 + 3.2*${revolving('9.', '0.')}) + 0.02`, [0.25, 0.1, 0.01]);
    const grow = shining('grow', [1.0, 0.8, 0.88], 6, `mix(0.94 + 0.06*sin(uTime*1.3 + vWp.z), ${GROW_PULSE('vWp')}, uLife)`, [0.9, 0.75, 0.85]);
    const fieldEdge = shining('field-edge', COLD, 2.4, '0.8 + 0.25*noise2(vec2(uTime*2.3 + vWp.x*3., vWp.y*3. + vWp.z*3.))', [0.6, 0.7, 0.9]);
    const marquee = shining('marquee', AMBER, 5, MARQUEE, [0.3, 0.16, 0.04]);

    const duct = grimy(surface(galvT, 1.4, { tint: galvT === 'steel' ? 0x9aa0a6 : 0xffffff }), 'duct', 0.6);
    const stencilM = stencil();
    const chrome = new MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.07, metalness: 1 });
    const fieldM = fieldPane(dims), penM = penField(), score = scoreboard(dims);
    const hoopM = hoopMaterials(dims, marquee);
    // (Look.shine) the metals that mirror the hall: how much they did, to scale each frame
    metals = [L.rail_tube, L.brass, L.chain, chrome, hoopM.board_frame, hoopM.hoop_brass, PL.prop_alu].filter((m): m is MeshStandardMaterial => !!m).map((m) => ({ m, was: m.envMapIntensity }));
    return {
      court, wall, door, duct,
      // rib, rib_hi, crane, hazard, steel, steel_dark, pipe, rail_tube, cast, chain, brass, ceiling, cable, cable_red
      ...L,
      chrome,
      grate: tread(surface(treadT, 0.9, { tint: treadT === 'steel' ? 0x55595f : 0xffffff })),
      padding: pads(surface('padding', 0.9)),
      ...hoopM,
      net: netMaterial(dims, null, null, { metal: 0.92, rough: 0.28 }),
      marquee, lamp, lamp_warm: lampWarm, beacon_red: red, beacon_amber: amber, grow, field_edge: fieldEdge,
      field: fieldM, pen: penM, scoreboard: score, stencil: stencilM, sign: signs(), banner: banners(),
      // the containers, painted here; and every other prop, built by script and coloured at its corners
      cargo_container_a: container(surface(panelT, 1.2, { bump: 0.35 }), 'a'),
      cargo_container_b: container(surface(panelT, 1.2, { bump: 0.35 }), 'b'),
      cargo_container_c: container(surface(panelT, 1.2, { bump: 0.35 }), 'c'),
      // prop_paint, prop_powder, prop_plastic, prop_rubber, prop_cast, prop_alu
      ...PL,
      prop_matte: propPlain('matte', 0.86, 0.5),
      prop_gloss: propPlain('gloss', 0.08, 2.4),
      prop_glow: propGlow('prop-glow', 2.1),
      prop_screen: propScreen(),
      prop_decal: propDecal(atlas, false), prop_decal_lit: propDecal(atlas, true),
      ...(await gardenLooks()),
      // outside: lit by the star alone (outside_hull, outside_glow, outside_rock, outside_gem)
      ...(await outsideLooks(STAR, STARLIGHT)),
    };
  },

  /** The lights of the hall, the light and motes in its air, and whatever of the model moves. */
  extras(dims: Dims, model: Object3D): Object3D[] {
    const marks = (prefix: string): RGB[] => Object.keys(dims.marks).filter((k) => new RegExp(`^${prefix}\\d+$`).test(k)).sort((a, b) => parseInt(a.slice(prefix.length)) - parseInt(b.slice(prefix.length))).map((k) => dims.marks[k]);
    const out: Object3D[] = [];
    // (the model is not yet in its group while this runs: the group it goes into is found once it is, in frame())
    hall = model;
    probed = false;
    const hl = dims.marks.hall ?? [WX, CEIL, ZB], z1 = dims.marks.wall1?.[2] ?? Z1;
    const p = dims.marks.probe; if (p) probeAt.set(p[0], p[1], p[2]); else probeAt.set(0, 2.4, 6);

    // the star's shadow must take in the whole hall; and the beams in the air are the engine's
    fitShadow(dims);
    // (the air begins a little in front of the hoop, not at the back rail: lit air between the eye and the window, looked
    // at along the light, veils the stars grey; the beams are seen best where they cross the pen against the dark deck and
    // walls. A touch cold, as starlight is.)
    Post.air = { light: Sky.sun, density: 0.01, colour: [0.86, 0.94, 1.1], lo: new Vector3(-hl[0], 0, 1.5), hi: new Vector3(hl[0], hl[1], z1), forward: 0.15, uneven: 0.6 };

    // the work-lights: warm spots straight down; the pair at mid-court cast shadows of their own
    const works = marks('light');
    const spotAt = works.filter((w) => w[2] < 10).slice(0, LITE ? 2 : 4);
    for (const w of spotAt) {
      const mid = Math.abs(w[2] - 6.4) < 1.5;
      const s = new SpotLight(new Color(...WORK), mid ? 210 : 160, 20, 0.78, 0.8, 1.6);
      s.position.set(w[0], w[1] - 0.05, w[2]);
      s.target.position.set(w[0] * 0.85, 0, w[2] + 0.3);
      if (mid && !LITE) { s.castShadow = true; s.shadow.mapSize.set(1024, 1024); s.shadow.bias = -0.0004; s.shadow.normalBias = 0.03; s.shadow.radius = 4; s.shadow.camera.near = 0.5; s.shadow.camera.far = 14; }
      out.push(s, s.target);
    }
    // the side strips, where the crew's things stand: warm floods hung under the gallery's edge, thrown out onto the
    // props' court faces and the posters (their backs stay dark). No shadows of their own: a pair of 512 maps cost about
    // 3 ms a picture, and the props already throw the star's and the mid-court spots'
    const walk = dims.walk?.x ?? 8.62, eave = dims.marks.eave?.[1] ?? 6.4;
    const floodZ = LITE ? [5.5] : [1.4, 9.4];
    // (each shines from the middle of its lamp's lens where the model marks one, flood0..3, the nearest within a metre
    // of where it would hang; else from there. Each keeps its own aim, out onto the side strip)
    const floodMarks = marks('flood');
    for (const side of [-1, 1]) for (const z of floodZ) {
      const s = new SpotLight(new Color(...WORK).lerp(new Color(...TUNGSTEN), 0.35), FLOOD.value, 12, 1.15, 0.8, 1.5);
      s.position.set(side * (walk - 0.4), eave - 1.0, z);
      const near = floodMarks.map((m) => ({ m, d: s.position.distanceTo(_v.set(m[0], m[1], m[2])) })).sort((a, b) => a.d - b.d)[0];
      if (near && near.d < 1) s.position.set(near.m[0], near.m[1], near.m[2]);
      s.target.position.set(side * (walk + 2.0), 0.5, z + 0.2);
      floods.push(s);
      out.push(s, s.target);
    }
    // the door end: one warm, soft, unshadowed light high over the door, thrown down the court toward the hoop. It is
    // what the players' faces are lit by when they turn to the eye, and it lays a warm sheen on the near deck
    if (!LITE) {
      const dm = dims.marks.doorlamp ?? DOOR.at;
      const s = new SpotLight(new Color(...DOOR.colour), DOOR.power.value, 24, 0.7, 1, 2);
      s.position.set(dm[0], dm[1], dm[2]);
      s.target.position.set(...DOOR.aim);
      door = s;
      out.push(s, s.target);
    }
    // the caged bulbs that are lights too: the two beside the window
    const bulbs = marks('lamp').map((l, i) => ({ l, i })).sort((a, b) => a.l[2] - b.l[2]);
    lamps = bulbs.slice(0, 2).map(({ l, i }) => {
      const o = new PointLight(new Color(...TUNGSTEN), 4.5, 7, 1.8);
      o.position.set(l[0] - Math.sign(l[0]) * 0.25, l[1], l[2] + (l[2] < -7 ? 0.35 : 0));
      o.userData.phase = i * 1.7;
      return o;
    });
    out.push(...lamps);
    // the red beacons, revolving out of step
    beacons = [];
    if (!LITE) for (const b of marks('beacon')) {
      const o = new PointLight(new Color(1, 0.05, 0.02), 2, 6, 2);
      o.position.set(b[0], b[1] + 0.1, b[2]);
      beacons.push({ light: o, toward: Math.atan2(6 - b[2], -b[0]), phase: b[0] >= 0 ? 2.4 : 0 });
      out.push(o);
    }
    // the grow light over the garden, and the window's cold breath just inside it
    const grows = marks('grow');
    if (grows.length && !LITE) {
      const c = grows.reduce((a, g) => [a[0] + g[0] / grows.length, a[1] + g[1] / grows.length, a[2] + g[2] / grows.length], [0, 0, 0]);
      const o = new PointLight(new Color(1.0, 0.82, 0.9), 9, 7, 2);
      o.position.set(c[0] + 0.4, c[1] - 0.5, c[2]);
      out.push(o);
    }
    // the green airlock light box over the lockers throws a little green on the wall and the locker tops round it
    let litSigns = false;
    model.traverse((o) => { if (o.name === 'props_prop_decal_lit') litSigns = true; });
    if (litSigns && !LITE) {
      const o = new PointLight(new Color(0.25, 1, 0.45), 1.6, 3, 2);
      o.position.set(-(dims.marks.hall?.[0] ?? WX) + 0.35, 2.72, 12.5);
      out.push(o);
    }
    const win = dims.marks.window ?? [0, 4.4, ZB - 0.35];
    const cold = new PointLight(new Color(...COLD), 10, 14, 2);
    cold.position.set(win[0], win[1], win[2] + 1.4);
    out.push(cold);
    const hoopL = hoopLights(dims);
    hoopLamp = (hoopL[0] as PointLight | undefined) ?? null;
    if (hoopLamp) hoopLampWas = { i: hoopLamp.intensity, d: hoopLamp.distance };
    out.push(...hoopL);

    // light in the air: warm shafts under the work-lights, halos on every lamp, steam from the vents, dust in the pen
    const fx: Object3D[] = [shafts(works), motes(LITE ? 450 : 1400, works, dims.marks.window ?? [0, 4.4, ZB - 0.35], dims.marks.window_size ?? [8, 3.2, 1.6])];
    fx.push(halos(works.map((w) => [w[0], w[1] - 0.1, w[2]] as RGB), WORK, 1.3, 0.55, '1.', true));
    dustShaft = LITE ? null : shaftMotes(420, dims.marks.window ?? [0, 4.4, ZB - 0.35], dims.marks.window_size ?? [8, 3.2, 1.6], new Vector3(-hl[0] + 1, 0.2, (dims.marks.window?.[2] ?? ZB) + 0.5), new Vector3(2 * hl[0] - 2, 6, z1 - (dims.marks.window?.[2] ?? ZB) - 1));
    if (dustShaft) fx.push(dustShaft);
    fx.push(halos(marks('lamp'), TUNGSTEN, 0.55, 0.5, '0.92 + 0.08*sin(t*7. + p.x)'));
    fx.push(halos(marks('beacon'), [1, 0.08, 0.03], 0.7, 0.8, `0.2 + 0.8*pow(max(cos(t*3.1 + step(0., p.x)*2.4 - atan(6. - p.z, -p.x)), 0.), 3.)`));
    const hb = dims.marks.hoop_beacon;
    if (hb) fx.push(halos([hb], AMBER, 0.8, 1.0, 't > uMade ? smoothstep(0., 0.15, t - uMade)*(1. - smoothstep(3.6, 5.2, t - uMade))*(0.5 + 0.5*pow(max(cos(t*9.), 0.), 2.)) : 0.'));
    if (grows.length) fx.push(halos(grows, [1.0, 0.5, 0.85], 1.0, 0.45, `mix(1., ${GROW_PULSE('p', 't')}, uLife)`));
    const vents = marks('vent');
    if (vents.length) fx.push(steam(vents.map((v) => ({ at: v, dir: [-Math.sign(v[0] || 1), 0.15, 0.1] as RGB }))));
    airy = fx;
    out.push(...fx);

    // the deck, which mirrors
    decks = [];
    model.traverse((o) => { const m = o as Mesh; if (m.isMesh && m.material === deckMat) decks.push(m); });
    if (!LITE && decks.length) {
      mirrorRT = new WebGLRenderTarget(Math.max(2, Math.round(Post.w * MIRROR_SCALE)), Math.max(2, Math.round(Post.h * MIRROR_SCALE)), {
        type: HalfFloatType, generateMipmaps: true, minFilter: LinearMipmapLinearFilter, magFilter: LinearFilter, depthBuffer: true, colorSpace: LinearSRGBColorSpace,
      });
      MIRROR.tex.value = mirrorRT.texture;
    }

    // what moves: what is outside (station-outside.ts), the hook swaying, the drones
    outsideStart(model);
    drones = []; hook = null;
    let seed = 1;
    const rand = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    model.traverse((o) => {
      if (o.name === 'hook_block') hook = { o, pos: o.position.clone(), quat: o.quaternion.clone(), pivot: new Vector3(...(dims.marks.hook ?? [o.position.x, o.position.y + 2.5, o.position.z])) };
      else if (/^drone_\d+$/.test(o.name)) drones.push({ o, home: o.position.clone(), seed: rand() * 10 });
    });
    return out;
  },

  frame(dt: number, time: number): void {
    // the hall's own reflections, once the hall and the sky are both on
    if (!probed && !LITE && hall?.parent?.parent === scene && scene.environment === Sky.mirror) { hall = hall.parent; probed = true; probe(); }
    // (Look.shine) the hall's own picture, mirrored by its metals alone: everything else keeps the sky's, as it was
    // looked at (the probe was never taken before: the model had no parent yet when extras() ran)
    if (probeRT && scene.environment === probeRT.texture) scene.environment = Sky.mirror;
    PX.value = Post.h / (2 * Math.tan((camera.fov * Math.PI) / 360));
    // the finishing pass's share (engine/look.ts)
    const quiet = calm(), life = Look.life && !quiet ? Look.lifeBy : 0;
    LOOK_U.life.value = life;
    LOOK_U.hoop.value = Look.hoop ? 1 : 0; LOOK_U.still.value = quiet ? 1 : 0;
    LOOK_U.shaft.value = Look.motes ? Look.motesBy : 0;
    if (dustShaft) dustShaft.visible = Look.motes;
    LOOK_U.halo.value.set(Look.halos ? Look.halosSize : 1, Look.halos ? Look.halosBy : 1, 0);
    if (hoopLamp) { hoopLamp.intensity = Look.hoop ? Look.hoopLight : hoopLampWas.i; hoopLamp.distance = Look.hoop ? Look.hoopReach : hoopLampWas.d; }
    for (const o of metals) {
      o.m.envMapIntensity = o.was * (Look.shine ? Look.shineBy : 1);
      const want = Look.shine && probeRT ? probeRT.texture : null;
      if (o.m.envMap !== want) { o.m.envMap = want; o.m.needsUpdate = true; }
    }
    // the scoreboard: the score (brightening a moment when it changes), or with no game going, its idle dashes
    const idle = Match.phase === 'free' || !Match.rival;
    if (Match.score[0] !== shown[0] || Match.score[1] !== shown[1]) {
      if (shown[0] >= 0 && !idle && !quiet) SCORE.value.w = TIME.value;
      shown[0] = Match.score[0]; shown[1] = Match.score[1];
    }
    SCORE.value.x = Match.score[0]; SCORE.value.y = Match.score[1];
    SCORE.value.z = !Look.score ? 0 : idle ? 2 : 1;
    outsideFrame(dt, time);
    // the hook sways a hair about where it hangs from
    const h = hook as { o: Object3D; pos: Vector3; quat: Quaternion; pivot: Vector3 } | null;
    if (h) {
      const parent = h.o.parent;
      _pv.copy(h.pivot); if (parent) parent.worldToLocal(_pv);
      const sw = 1 + 0.8 * life;
      _qa.setFromAxisAngle(_v.set(0, 0, 1), sw * (0.014 * Math.sin(time * 0.71) + 0.006 * Math.sin(time * 1.9)));
      _qb.setFromAxisAngle(_v.set(1, 0, 0), sw * 0.01 * Math.sin(time * 0.53 + 1));
      _qa.multiply(_qb);
      h.o.position.copy(h.pos).sub(_pv).applyQuaternion(_qa).add(_pv);
      h.o.quaternion.copy(_qa).multiply(h.quat);
    }
    // the drones hover and keep their lens on the ball
    for (const d of drones) {
      const s = d.seed, b = 1 + 0.6 * life;
      d.o.position.set(d.home.x + b * 0.06 * Math.sin(time * 0.37 + s), d.home.y + b * (0.07 * Math.sin(time * 1.3 + s) + 0.03 * Math.sin(time * 2.9 + s * 2)), d.home.z + b * 0.08 * Math.sin(time * 0.29 + s * 3));
      d.o.updateMatrixWorld();
      _m4.lookAt(_v.setFromMatrixPosition(d.o.matrixWorld), Ball.pos, _up.set(0, 1, 0));
      _qa.setFromRotationMatrix(_m4).multiply(LENS);
      // (lookAt points -z at the target: turned round, then a quarter turn so its +x, the lens, is the one that looks)
      _qa.multiply(_qb.setFromAxisAngle(_v.set(0, 1, 0), Math.PI));
      _qa.multiply(_qb.setFromAxisAngle(_v.set(1, 0, 0), 0.06 * Math.sin(time * 1.1 + s)));
      d.o.quaternion.slerp(_qa, 1 - Math.exp(-3 * dt));
    }
    _up.set(0, 1, 0);
    // the beacons light the wall as their beam goes by; the bulbs are never quite steady
    for (const b of beacons) b.light.intensity = 0.5 + 4 * Math.pow(Math.max(Math.cos(time * 3.1 + b.phase - b.toward), 0), 3);
    for (const l of lamps) l.intensity = 4.5 * (0.94 + 0.06 * Math.sin(time * 7 + (l.userData.phase as number)));
  },

  draw(): void { if (!LITE) mirror(); },

  struck(stuff: string, hard: number, at: Vector3): void {
    if (stuff !== 'field') return;
    HITS.value[hitNext].set(at.x, at.y, at.z, TIME.value);
    HIT_K.value[hitNext] = Math.min(1.6, 0.35 + hard / 6);
    hitNext = (hitNext + 1) % 4;
  },

  made(clean: boolean): void { MADE.value = TIME.value; CLEAN.value = clean ? 1 : 0; },

  leave(): void {
    if (probeRT) { if (scene.environment === probeRT.texture) scene.environment = Sky.mirror; probeRT.dispose(); probeRT = null; }
    mirrorRT?.dispose(); mirrorRT = null; MIRROR.tex.value = null; MIRROR.on.value = 0; mirrorFresh = false;
    Post.air = null;
    if (wasShadow) {
      const s = wasShadow, c = Sky.sun.shadow.camera;
      c.left = s.l; c.right = s.r; c.top = s.t; c.bottom = s.b; c.near = s.n; c.far = s.f; c.updateProjectionMatrix();
      Sky.sun.shadow.bias = s.bias; Sky.sun.shadow.normalBias = s.nb;
      wasShadow = null;
    }
    outsideLeave();
    drones = []; beacons = []; lamps = []; floods = []; door = null; decks = []; airy = [];
    hoopLamp = null; shown[0] = shown[1] = -1; dustShaft = null;
    for (const o of metals) { o.m.envMapIntensity = o.was; o.m.envMap = null; }
    metals = [];
    hook = null; hall = null; deckMat = null; probed = false;
    MADE.value = -99;
    for (const h of HITS.value) h.w = -99;
  },
};
