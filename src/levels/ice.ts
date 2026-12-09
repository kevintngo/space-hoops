// Frost Terrace: the second rung. A paved terrace cut into the shoulder of a mountain, at night under a full moon:
// flagstones glazed with ice, the key blue ice and the lines frost, a low wall of hewn blocks under snow, fire bowls
// along it, a frozen fall and crystals of ice on the bank above, a valley under mist and a great range across it.
// Cold light from the moon, low and from the right; warm light from the fires; fine snow in the air, coming down,
// blowing off the crests and running over the ice. (Its model: tools/blender/levels/ice.py.)
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Color, DoubleSide, Mesh, MeshStandardMaterial, PointLight, Points, ShaderMaterial, Vector2, Vector3,
  type Material, type Object3D, type Texture,
} from 'three';
import { Post, camera } from '../engine/post';
import { NOISE, after, fetchTile, head, picture, rework, sized, surface, tile, world, type Shader } from '../engine/surfaces';
import { TIME, courtLines, netMaterial, vec3, type RGB } from '../world/paint';
import type { Dims, Level } from './types';

// colours, as light sees them (not as a screen stores them)
const SNOW: RGB = [0.8, 0.84, 0.9], FROST: RGB = [0.82, 0.87, 0.93], KEY: RGB = [0.035, 0.12, 0.3];
/** the air: what the fine snow in it looks like against the night (and the sky at the horizon), the mist lying in the valley, and the moon's glow in both */
const HAZE: RGB = [0.064, 0.088, 0.146], MIST: RGB = [0.078, 0.105, 0.166], GLOW: RGB = [0.15, 0.19, 0.29];
/** towards the moon as it is seen, and towards the light said to come from it (higher and further round, so shadows are not a court long and things are lit from the side) */
const MOON: RGB = [0.397, 0.216, -0.892], LIGHT: RGB = [0.533, 0.5, -0.682];
/** and towards it as the range across the valley is lit: from further round still and lower, so that every face of it stands out (the model's baked shadows are cast the same way) */
const FAR_LIGHT: RGB = [0.925, 0.342, -0.163];
const MOONLIGHT: RGB = [0.74, 0.84, 1.0], MOON_POWER = 3.2;
/** the way the wind goes (x, z) */
const WIND: [number, number] = [0.93, 0.37];
const FIRE = 26, FIRES = 8;
const f = (n: number): string => n.toFixed(4);

/** What every shader here knows: where the moon and the wind are, and the air between a thing and the eye. */
const AIR = /* glsl */ `
uniform float uTime;
const vec3 MOOND = ${vec3(MOON)}; const vec3 LIGHTD = ${vec3(LIGHT)}; const vec3 FARD = ${vec3(FAR_LIGHT)}; const vec2 WINDV = vec2(${f(WIND[0])}, ${f(WIND[1])});
float fb2(vec2 p){ return noise2(p)*0.65 + noise2(p*2.3 + 7.)*0.35; }
vec3 air(vec3 col, vec3 wp){
  vec3 v = wp - cameraPosition; float d = length(v); vec3 rd = v/max(d, 1e-4);
  float side = max(dot(normalize(rd.xz + 1e-5), normalize(MOOND.xz)), 0.), to = max(dot(rd, MOOND), 0.);
  // the mist that lies in the valley, in banks that drift: thick below, gone a little above
  float y0 = cameraPosition.y, dy = wp.y - y0;
  float e0 = exp(-(y0 + 34.)/9.), e1 = exp(min(-(wp.y + 34.)/9., 9.));
  float mist = 0.017*d*(abs(dy) < 0.05 ? e0 : 9.*(e0 - e1)/dy);
  mist *= 0.55 + 0.9*noise2(wp.xz*0.011 + vec2(uTime*0.006, 0.));
  col = mix(col, ${vec3(MIST)}*(1. + 1.1*pow(side, 3.)), 1. - exp(-mist));
  // the fine snow in the air everywhere, thinner the higher up; it holds the moon's light on the moon's side
  float k = rd.y*d/70.;
  float haze = 0.0014*exp(-max(y0, 0.)/70.)*d*(abs(k) < 1e-3 ? 1. : (1. - exp(-k))/k);
  vec3 hc = ${vec3(HAZE)} + ${vec3(GLOW)}*(pow(side, 3.)*0.55*exp(-max(rd.y, 0.)*5.) + pow(to, 24.)*0.5);
  return mix(col, hc, 1. - exp(-haze));
}`;
/** Begin reworking one of this level's shaders: it is given its place in the world, chance, and the air (and whatever else `more` declares). */
function begin(s: Shader, more = ''): void {
  world(s);
  s.uniforms.uTime = TIME;
  s.fragmentShader = head(s.fragmentShader, NOISE + AIR + more);
  s.fragmentShader = after(s.fragmentShader, '#include <fog_fragment>', 'gl_FragColor.rgb = air(gl_FragColor.rgb, vWp);');
}

/** Frost on a thing: white on whatever of it faces up, and creeping over the rest in patches (`amount`: how much of the rest). */
function rimed<M extends MeshStandardMaterial>(m: M, amount: number): M {
  rework(m, `rime-${amount}`, (s) => {
    begin(s, 'float rime;');
    s.fragmentShader = after(s.fragmentShader, '#include <map_fragment>', /* glsl */ `
      float rup = smoothstep(0.3, 0.9, vWn.y);
      float rpatch = smoothstep(0.52, 0.8, noise3(vWp*1.9)*0.62 + noise3(vWp*5.3 + 3.)*0.38 + 0.2*rup);
      rime = clamp(rup*0.8 + rpatch*${f(amount)}, 0., 1.);
      diffuseColor.rgb = mix(diffuseColor.rgb, ${vec3(SNOW)}, rime*0.85);`);
    s.fragmentShader = after(s.fragmentShader, '#include <roughnessmap_fragment>', 'roughnessFactor = mix(roughnessFactor, 0.92, rime);');
    s.fragmentShader = after(s.fragmentShader, '#include <metalnessmap_fragment>', 'metalnessFactor *= 1. - rime;');
  });
  return m;
}

/**
 * The floor: slate flagstones under a skin of ice. The key and the centre circle are blue ice with cracks caught a
 * little below its face, the lines are frost, snow has blown in from the walls in feathers that lie along the wind,
 * and thin snakes of it are always running across.
 */
function iceCourt(m: MeshStandardMaterial, d: Dims): void {
  // the wall's inner faces (a player may stand to within 0.38 m of them)
  const ex = d.walk.x + 0.38, ez0 = d.walk.z0 - 0.36, ez1 = d.walk.z1 + 0.38;
  rework(m, 'ice-court', (s) => {
    begin(s, 'float cice, cink, cbare;');
    s.fragmentShader = after(s.fragmentShader, '#include <map_fragment>', /* glsl */ `${courtLines(d)}
      vec3 stone = diffuseColor.rgb;
      float clum = dot(stone, vec3(0.3333));
      stone = mix(vec3(clum), stone, 0.35)*vec3(0.99, 1., 1.03)*1.25;                    // slate: greyer than its picture
      float n1 = clouds2(cp*0.45 + 3.), n2 = fb2(cp*2.1 + 11.), n3 = fb2(cp*6.3 + 5.);
      // a skin of ice lies over the stone, thicker in patches, and cools it
      cice = smoothstep(0.38, 0.7, n1*0.75 + n2*0.4);
      vec3 ccol = stone*mix(vec3(0.97, 0.98, 1.02), vec3(0.7, 0.79, 0.93), cice);
      // what is caught in the ice is seen a little below its face: cracks, and clouds of fine bubbles
      vec3 cv = normalize(cameraPosition - vWp);
      vec2 under = cp - cv.xz/max(cv.y, 0.3)*0.06;
      float crack = smoothstep(0.82, 0.985, 1. - abs(noise2(under*1.5 + 9.)*2. - 1.))*smoothstep(0.3, 0.6, noise2(under*0.5 + 2.));
      float bubble = smoothstep(0.55, 0.9, noise2(under*6. + 30.));
      // the key and the centre circle are blue ice
      cink = smoothstep(-cpx, cpx, max(ckey, cmid));
      vec3 blue = ${vec3(KEY)}*(0.6 + 3.*clum)*(0.85 + 0.3*n2) + vec3(0.22, 0.36, 0.5)*(crack*0.55 + bubble*0.07);
      ccol = mix(ccol + vec3(0.2, 0.28, 0.36)*crack*0.3*cice, blue, cink*0.9);
      // the lines are frost, a little broken
      float cfrost = cline*(1. - 0.45*smoothstep(0.5, 0.75, n2*0.6 + n3*0.5));
      ccol = mix(ccol, ${vec3(FROST)}, cfrost);
      // rime creeps over the stone in patches
      float crime = smoothstep(0.56, 0.86, clouds2(cp*1.3 + 31.)*0.8 + n3*0.3)*0.35*(1. - 0.5*cink);
      ccol = mix(ccol, ${vec3(FROST)}*0.9, crime);
      // snow blown in from the walls lies in feathers along the wind, and in patches outside the lines
      vec2 cw = vec2(dot(cp, WINDV), dot(cp, vec2(-WINDV.y, WINDV.x)));
      float streak = fb2(vec2(cw.x*0.3, cw.y*1.5) + 20.);
      float cedge = min(${f(ex)} - abs(cp.x), min(cp.y - (${f(ez0)}), ${f(ez1)} - cp.y));
      float csnow = 1. - smoothstep(0.1, 2.4, cedge + (streak - 0.5)*3.2 + (n2 - 0.5)*0.9);
      csnow = max(csnow, smoothstep(0.66, 0.9, fb2(cp*0.33 + 50.) + 0.3*streak)*0.7*(1. - smoothstep(-0.8, 0.5, cin)));
      // and snow on the move: snakes of it running over the ice with the wind, coming in gusts
      vec2 sn = vec2(cw.x*0.2 - uTime*0.5, cw.y*1.25);
      float snake = smoothstep(0.5, 0.78, fb2(sn + vec2(0., fb2(sn*0.45 + 5.)*1.6)))*smoothstep(0.35, 0.7, noise2(vec2(cw.x*0.045 - uTime*0.08, cw.y*0.1 + 3.)));
      csnow = max(csnow, snake*0.4);
      ccol = mix(ccol, ${vec3(SNOW)}*(0.9 + 0.2*n3), csnow);
      diffuseColor.rgb = ccol;
      cbare = 1. - max(csnow, max(cfrost*0.7, crime));`);
    s.fragmentShader = after(s.fragmentShader, '#include <roughnessmap_fragment>', 'roughnessFactor = mix(0.92, mix(mix(0.3, 0.11, cice)*(0.7 + 0.5*roughnessFactor), 0.09, cink*0.6), cbare);');
  });
}

/** Snow lying on things: rippled by the wind, and glinting near the eye. */
function snowy(key: string): MeshStandardMaterial {
  const ripples = sized(tile('drift').n, 1.9);
  ripples.rotation = Math.PI / 2 - 0.38;                // (its ripples lie square to the wind)
  const m = new MeshStandardMaterial({ color: new Color(...SNOW), roughness: 0.88, metalness: 0, normalMap: ripples });
  m.normalScale.setScalar(0.7);
  rework(m, key, (s) => {
    begin(s);
    s.fragmentShader = after(s.fragmentShader, '#include <emissivemap_fragment>', /* glsl */ `
      // glints: grains that happen to face half way between the eye and the moon
      vec3 gv = cameraPosition - vWp; float gd = length(gv);
      vec3 gc = floor(vWp*52.);
      vec3 gn = normalize(vec3(hash3(gc + 3.1), hash3(gc + 7.7), hash3(gc + 1.3)) - 0.5);
      float glint = step(0.88, hash3(gc))*smoothstep(0.94, 1., dot(gn, normalize(gv/gd + LIGHTD)));
      totalEmissiveRadiance += vec3(0.8, 0.9, 1.2)*glint*2.*(1. - smoothstep(4., 18., gd));`);
  });
  return m;
}

/** Ice you can nearly see into: deep blue face on, pale at its edges, flaws caught in it, and a little light of its own. */
function icy(key: string, o: { deep: RGB; pale: RGB; glow: RGB; rough: number }): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: 0xffffff, roughness: o.rough, metalness: 0, envMapIntensity: 2 });
  rework(m, key, (s) => {
    begin(s, 'float ifr, iin, ivein;');
    s.fragmentShader = after(s.fragmentShader, '#include <map_fragment>', /* glsl */ `
      ifr = pow(1. - abs(dot(normalize(vWn), normalize(cameraPosition - vWp))), 2.);
      iin = noise3(vWp*1.7)*0.6 + noise3(vWp*5.3 + 4.)*0.4;                       // what is caught inside it
      ivein = smoothstep(0.55, 0.8, noise3(vWp*vec3(2.6, 0.22, 2.6) + 9.))*0.3;                     // pale streaks standing in it
      diffuseColor.rgb = mix(${vec3(o.deep)}, ${vec3(o.pale)}, clamp(ifr*0.8 + iin*0.4 + ivein, 0., 1.));
      diffuseColor.rgb = mix(diffuseColor.rgb, ${vec3(SNOW)}, smoothstep(0.45, 0.9, vWn.y)*0.9);              // frost on whatever of it faces up`);
    s.fragmentShader = after(s.fragmentShader, '#include <emissivemap_fragment>', `totalEmissiveRadiance += ${vec3(o.glow)}*(0.35 + 0.9*ifr + ivein)*(0.6 + 0.8*iin)*(1. - smoothstep(0.45, 0.9, vWn.y));`);
  });
  return m;
}

/**
 * The mountain: everything outside the wall, out to the range across the valley. Snow lies on what is not too steep
 * and rock shows on the rest; near the eye the snow is rippled by the wind and the rock is broken as the cliff's own
 * picture is. Far from the court no shadow is worked out, so each point of the model says how much of the moon reaches
 * it over the ridges and how much of the sky it sees (its `uv`, which it has no other use for).
 */
function mountain(d: Dims): MeshStandardMaterial {
  const cz = (d.walk.z0 - 0.36 + d.walk.z1 + 0.38) / 2;                  // the terrace's middle
  const m = new MeshStandardMaterial({ color: 0xffffff, roughness: 1, metalness: 0 });
  rework(m, 'ice-mountain', (s) => {
    begin(s, 'uniform sampler2D tCrag, tDrift; varying vec2 vBake; float mSnow, mD, mFar; vec3 mWn;');
    s.uniforms.tCrag = { value: tile('crag').c }; s.uniforms.tDrift = { value: tile('drift').n };
    s.vertexShader = head(s.vertexShader, 'varying vec2 vBake;');
    s.vertexShader = after(s.vertexShader, '#include <begin_vertex>', 'vBake = uv;');
    s.fragmentShader = after(s.fragmentShader, '#include <map_fragment>', /* glsl */ `
      vec3 mN = normalize(vWn);
      mD = distance(cameraPosition, vWp);
      float mNear = 1. - smoothstep(30., 120., mD);
      float mA = noise2(vWp.xz*0.03), mB = noise2(vWp.xz*0.17 + 7.), mC = noise3(vWp*0.9 + 3.);
      mFar = smoothstep(110., 190., length(vWp.xz - vec2(0., ${f(cz)})));                  // 1: across the valley
      // snow holds on what is not too steep, less where the wind gets at it; the high range is plastered with it
      float mHold = 0.6 - 0.24*mFar;
      mSnow = smoothstep(mHold, mHold + 0.1, mN.y + (mA - 0.5)*0.2 + (mB - 0.5)*0.12 + (mC - 0.5)*0.1*mNear);
      // rock: the cliff's picture laid on from three sides, once small and once large, in bands as it was laid down
      vec3 bw = pow(abs(mN), vec3(5.)); bw /= bw.x + bw.y + bw.z;
      vec3 q1 = vWp/7.5, q2 = vWp/33.;
      vec3 r1 = texture2D(tCrag, q1.zy).rgb*bw.x + texture2D(tCrag, q1.xz).rgb*bw.y + texture2D(tCrag, q1.xy).rgb*bw.z;
      vec3 r2 = texture2D(tCrag, q2.zy).rgb*bw.x + texture2D(tCrag, q2.xz).rgb*bw.y + texture2D(tCrag, q2.xy).rgb*bw.z;
      vec3 rock = mix(r2, r1, 0.25 + 0.5*mNear)*vec3(0.9, 0.95, 1.05)*1.5;
      rock *= 0.7 + 0.6*noise2(vec2(vWp.y*0.4 + mA*5., mA*9.));
      diffuseColor.rgb = mix(rock, ${vec3(SNOW)}*(0.94 + 0.1*mB), mSnow);`);
    s.fragmentShader = after(s.fragmentShader, '#include <normal_fragment_maps>', /* glsl */ `{
      // the wind's ripples in the snow: small ones near the eye, and long low dunes that show from farther off
      vec2 ra = vec2(dot(vWp.xz, vec2(-WINDV.y, WINDV.x)), dot(vWp.xz, WINDV));
      vec2 t1 = texture2D(tDrift, ra/2.4).xy*2. - 1., t2 = texture2D(tDrift, ra/13. + 0.37).xy*2. - 1.;
      vec2 dn = (t1*0.8*(1. - smoothstep(16., 70., mD)) + t2*1.2*(1. - smoothstep(80., 300., mD)))*mSnow;
      mWn = normalize(normalize(vWn) + vec3(-WINDV.y, 0., WINDV.x)*dn.x + vec3(WINDV.x, 0., WINDV.y)*dn.y);
      normal = normalize((viewMatrix*vec4(mWn, 0.)).xyz); }`);
    s.fragmentShader = after(s.fragmentShader, '#include <lights_fragment_end>', /* glsl */ `{
      // past where shadows are worked out, the model's own word for what the moon reaches; and everywhere, how much sky is seen
      float shade = mix(1., vBake.x, smoothstep(15., 28., length(vWp.xz - vec2(0., 6.))));
      // and what is across the valley is lit from further round, raked, with only a breath of the light that fills in the near things
      float far = mFar;
      vec3 raked = BRDF_Lambert(material.diffuseColor)*${vec3(MOONLIGHT)}*${f(MOON_POWER)}*max(dot(mWn, normalize(mix(LIGHTD, FARD, far))), 0.)*vBake.x;
      reflectedLight.directDiffuse = mix(reflectedLight.directDiffuse*shade, raked, far); reflectedLight.directSpecular *= shade*(1. - far);
      reflectedLight.indirectDiffuse *= 0.3 + 0.7*vBake.y; }`);
    s.fragmentShader = after(s.fragmentShader, '#include <emissivemap_fragment>', /* glsl */ `{
      vec3 gv = cameraPosition - vWp;
      vec3 gc = floor(vWp*40.);
      vec3 gn = normalize(vec3(hash3(gc + 3.1), hash3(gc + 7.7), hash3(gc + 1.3)) - 0.5);
      float glint = step(0.9, hash3(gc))*smoothstep(0.94, 1., dot(gn, normalize(gv/mD + LIGHTD)));
      totalEmissiveRadiance += vec3(0.8, 0.9, 1.2)*glint*2.*mSnow*(1. - smoothstep(6., 30., mD)); }`);
  });
  m.userData = { cast: false };
  return m;
}

/** what was on the screen a frame ago, softened (the picture's own half-size copy of itself), and how large the screen is: what clear ice shows of the world behind it */
const BEHIND = { value: null as Texture | null }, SCREEN = { value: new Vector2(1, 1) };

/**
 * A thing made from a picture (tools/props.mjs), ice above all: crystals standing out of snow and rock. (`clear`: whether
 * any of it is ice to be seen into; a cairn or a boulder is not.) Its paint says what is what:
 * strong blue-green is clear ice, pale is frost, white is snow, grey is rock. Clear ice has almost no colour on its
 * face and is very smooth. What shows in it is the picture behind it, bent on the way through and gone blue-green
 * with the ice it crossed (the model says at every corner how thick it is there); the moon beyond it lights it
 * through, and so does a fire; cracks and the white of old breaks hang in it at two depths and keep their places
 * as the eye moves round; and it holds a faint light of its own, most where it is thick and along the breaks,
 * breathing slowly.
 */
function crystal(paint: Texture, relief: Texture, clear = true): MeshStandardMaterial {
  for (const t of [paint, relief]) { t.flipY = false; t.needsUpdate = true; }                  // (a model's pictures are the other way up)
  const m = new MeshStandardMaterial({ map: paint, normalMap: relief, roughness: 1, metalness: 0, envMapIntensity: 1.5 });
  m.normalScale.setScalar(0.8);
  rework(m, clear ? 'ice-crystal' : 'ice-prop', (s) => {
    begin(s, `uniform sampler2D tBehind; uniform vec2 uScreen; uniform mat4 uLens; varying vec2 vKnow; float kIce, kClear, kFrost;`);
    s.uniforms.tBehind = BEHIND; s.uniforms.uScreen = SCREEN; s.uniforms.uLens = { value: camera.projectionMatrix };
    s.vertexShader = head(s.vertexShader, 'attribute vec2 uv1; varying vec2 vKnow;');
    s.vertexShader = after(s.vertexShader, '#include <begin_vertex>', 'vKnow = uv1;');
    s.fragmentShader = after(s.fragmentShader, '#include <map_fragment>', /* glsl */ `
      vec3 paint = diffuseColor.rgb;
      float pHi = max(paint.r, max(paint.g, paint.b)), pLo = min(paint.r, min(paint.g, paint.b));
      kIce = ${clear ? 'smoothstep(0.38, 0.62, (pHi - pLo)/max(pHi, 1e-3))*step(paint.r, paint.b)' : '0.*pHi*pLo'};
      // frost and snow settle on whatever of it faces up, in patches, and a little anywhere
      float cup = smoothstep(0.45, 0.9, normalize(vWn).y);
      kFrost = clamp(cup*(0.35 + 0.9*noise3(vWp*2.1)) + 0.14*smoothstep(0.6, 0.9, noise3(vWp*5.7 + 8.)), 0., 1.);
      kClear = kIce*(1. - kFrost);
      float pale = dot(paint, vec3(0.3333));
      vec3 foot = mix(paint*vec3(0.92, 0.96, 1.05), ${vec3(SNOW)}, max(smoothstep(${clear ? '0.3, 0.55' : '0.5, 0.8'}, pale), cup*0.9)*fireFar(vWp, 1.4));
      diffuseColor.rgb = mix(foot, mix(vec3(0.02, 0.045, 0.06), ${vec3(FROST)}, kFrost), kIce);`);
    s.fragmentShader = after(s.fragmentShader, '#include <roughnessmap_fragment>', 'roughnessFactor = mix(0.9, 0.06, kClear);');
    s.fragmentShader = after(s.fragmentShader, '#include <lights_fragment_end>', 'reflectedLight.indirectDiffuse *= 1. - 0.6*vKnow.y;');
    s.fragmentShader = after(s.fragmentShader, '#include <emissivemap_fragment>', /* glsl */ `
      if (kClear > 0.01) {
        vec3 cV = normalize(cameraPosition - vWp);
        vec3 cN = normalize((vec4(normal, 0.)*viewMatrix).xyz);
        float cnv = abs(dot(cN, cV));
        float glance = 0.03 + 0.97*pow(1. - cnv, 5.);                                 // what its face throws back instead of letting through
        // how much ice the eye looks through here: what stands behind this face, less of it at a glancing edge
        float thick = vKnow.x*1.6*(0.3 + 0.7*cnv);
        // the picture behind, bent: where the sight line comes out, a frame ago
        vec3 bent = refract(-cV, cN, 0.76);
        vec4 bc = uLens*viewMatrix*vec4(vWp + bent*(0.3 + thick), 1.);
        vec2 suv = gl_FragCoord.xy/uScreen, buv = bc.xy/max(bc.w, 1e-3)*0.5 + 0.5;
        buv = mix(suv, buv, smoothstep(0., 0.05, min(min(buv.x, 1. - buv.x), min(buv.y, 1. - buv.y)))*step(0.01, bc.w));
        vec3 behind = min(texture2D(tBehind, buv).rgb, vec3(2.5));
        vec3 through = exp(-thick*vec3(2.4, 0.7, 0.4));                               // red is lost first
        // what hangs inside it, at two depths: cracks, and the white of old breaks
        vec3 p1 = vWp + bent*0.09, p2 = vWp + bent*0.32;
        float crack = pow(1. - abs(noise3(p1*vec3(2.9, 1.1, 2.9) + 4.)*2. - 1.), 16.)*0.9 + pow(1. - abs(noise3(p2*vec3(1.6, 0.6, 1.6) + 11.)*2. - 1.), 11.)*0.6;
        float flaws = crack + smoothstep(0.6, 0.85, noise3(p2*1.2 + 20.))*(0.4 + 0.6*noise3(p2*6. + 3.))*0.7;
        // the light that comes through it: the moon's from beyond, and a fire's
        vec3 lit = ${vec3(MOONLIGHT)}*${f(MOON_POWER)}*(0.03 + 0.05*max(dot(-cN, LIGHTD), 0.) + 0.5*pow(max(dot(-cV, MOOND), 0.), 6.));
        for (int i = 0; i < ${FIRES}; i++) {
          vec3 fl = uFires[i] - vWp; float d2 = dot(fl, fl); fl *= inversesqrt(d2);
          lit += vec3(1., 0.44, 0.12)*(${f(FIRE)}/(2. + d2))*(0.2 + 0.8*pow(max(dot(-cV, fl), 0.), 2.))*0.09;
        }
        vec3 body = mix(vec3(1.), vec3(0.3, 0.78, 0.9), clamp(thick*1.4, 0., 1.));        // light inside it takes its colour
        float breathe = 0.82 + 0.18*sin(uTime*0.55 + vWp.x*0.31 + vWp.z*0.23);
        vec3 own = vec3(0.012, 0.075, 0.12)*(0.3 + 1.2*vKnow.x + 1.5*flaws)*breathe;
        totalEmissiveRadiance += kClear*(1. - glance)*(behind*through*0.9 + lit*body*(0.6 + 1.6*flaws) + own)*(1. - 0.5*vKnow.y);
      }`);
  });
  return m;
}

// ---- what only light can be: the fires and their glow, their sparks, the snow coming down, the snow the wind carries ----
/** how many pixels a metre is, a metre from the eye: a point's size on the screen comes from it */
const PX = { value: 900 };
const FIRE_AT = { value: Array.from({ length: FIRES }, () => new Vector3(0, -99, 0)) };
let lights: PointLight[] = [];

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
/** Something of light, drawn over the scene: it adds to what is behind it and hides nothing. */
function lit(g: BufferGeometry, vertexShader: string, fragmentShader: string, order: number, uniforms: Record<string, { value: unknown }> = {}): Mesh {
  const m = new ShaderMaterial({ uniforms: { uTime: TIME, ...uniforms }, vertexShader, fragmentShader, transparent: true, blending: AdditiveBlending, depthWrite: false, side: DoubleSide });
  const mesh = new Mesh(g, m);
  mesh.frustumCulled = false; mesh.renderOrder = order;
  return mesh;
}

/** The fires: one card to a bowl, turned about its own upright to face the eye. */
function flames(at: RGB[]): Mesh {
  return lit(cards(at.length, { at: [3, (i) => [at[i][0], at[i][1] - 0.08, at[i][2]]], seed: [1, (i) => [(i * 0.618 + 0.13) % 1]] }),
    /* glsl */ `attribute vec3 at; attribute float seed; varying vec2 vUv; varying float vSeed;
    void main(){
      vUv = uv; vSeed = seed;
      vec3 right = normalize(vec3(viewMatrix[0][0], 0., viewMatrix[2][0]));
      gl_Position = projectionMatrix*viewMatrix*vec4(at + right*(uv.x - 0.5)*1.04 + vec3(0., uv.y*1.5, 0.), 1.);
    }`,
    /* glsl */ `precision highp float; uniform float uTime; varying vec2 vUv; varying float vSeed;
    ${NOISE}
    void main(){
      vec2 p = vec2((vUv.x - 0.5)*2., vUv.y);
      float t = uTime + vSeed*31.7;
      // it leans and licks, more the higher up it is
      p.x += (noise2(vec2(p.y*2.2 - t*2.3, vSeed*7.)) - 0.5)*0.9*p.y + (noise2(vec2(p.y*5. - t*4.1, vSeed*3. + 9.)) - 0.5)*0.35*p.y;
      // its outline: wide over the coals and drawn to a point, the point rising and falling
      float tall = 0.7 + 0.24*noise2(vec2(t*2.6, vSeed*5.));
      float w = 0.7*pow(max(1. - p.y/tall, 0.), 0.65)*smoothstep(-0.04, 0.05, p.y);
      float k = 1. - abs(p.x)/max(w, 1e-3) + (noise2(vec2(p.x*5., p.y*6. - t*5.)) - 0.5)*0.5;      // 1 along its middle, 0 at its edge, with tongues
      // three bands of it, hard edged: red at the edge, orange, and the pale heart
      float body = smoothstep(0., 0.1, k), mid = smoothstep(0.3, 0.4, k - p.y*0.35), core = smoothstep(0.62, 0.72, k - p.y*0.7);
      vec3 col = mix(mix(vec3(1., 0.2, 0.03)*1.5, vec3(1., 0.5, 0.08)*3., mid), vec3(1., 0.85, 0.45)*5., core);
      if (body < 0.01) discard;
      gl_FragColor = vec4(col*body, 1.);
    }`, 5);
}

/** The glow a fire makes in the snowy air round it: a soft round of light facing the eye, never quite still. */
function glows(at: RGB[]): Mesh {
  return lit(cards(at.length, { at: [3, (i) => [at[i][0], at[i][1] + 0.3, at[i][2]]], seed: [1, (i) => [(i * 0.618 + 0.13) % 1]] }),
    /* glsl */ `attribute vec3 at; attribute float seed; uniform float uTime; varying vec2 vUv; varying float vK;
    void main(){
      vUv = uv*2. - 1.;
      float t = uTime + seed*31.7;
      vK = 0.8 + 0.14*sin(t*9.1) + 0.1*sin(t*14.7 + 2.);
      vec4 mv = viewMatrix*vec4(at, 1.);
      mv.xy += vUv*2.6;
      gl_Position = projectionMatrix*mv;
    }`,
    /* glsl */ `precision highp float; varying vec2 vUv; varying float vK;
    void main(){
      float r = length(vUv), a = pow(max(1. - r, 0.), 2.4);
      gl_FragColor = vec4(vec3(1., 0.42, 0.13)*(a*0.5 + pow(max(1. - r*2.2, 0.), 2.)*0.5)*vK, 1.);
    }`, 4);
}

/** Sparks going up from each bowl. */
function embers(at: RGB[]): Points {
  const per = 12, n = at.length * per, pos = new Float32Array(n * 3), seed = new Float32Array(n * 4);
  for (let i = 0; i < n; i++) { pos.set(at[Math.floor(i / per)], i * 3); for (let k = 0; k < 4; k++) seed[i * 4 + k] = Math.random(); }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3)); g.setAttribute('seed', new BufferAttribute(seed, 4));
  const m = new ShaderMaterial({
    uniforms: { uTime: TIME, uPx: PX }, transparent: true, blending: AdditiveBlending, depthWrite: false,
    vertexShader: /* glsl */ `attribute vec4 seed; uniform float uTime, uPx; varying float vLife;
      void main(){
        float life = fract(uTime*(0.2 + seed.x*0.2) + seed.y);
        // up, wandering, and away with the wind the higher it gets
        vec3 p = position + vec3((seed.z - 0.5)*0.5 + sin(life*9. + seed.w*20.)*0.2*life, 0.2 + life*(1.5 + seed.x*1.9), (seed.w - 0.5)*0.5 + cos(life*7. + seed.z*20.)*0.2*life);
        p.xz += vec2(${f(WIND[0])}, ${f(WIND[1])})*life*life*1.4;
        vec4 mv = viewMatrix*vec4(p, 1.);
        gl_Position = projectionMatrix*mv; gl_PointSize = max(uPx*0.045*(1. - life*0.6)/-mv.z, 1.); vLife = life;
      }`,
    fragmentShader: /* glsl */ `precision highp float; varying float vLife;
      void main(){ float d = length(gl_PointCoord - 0.5); if (d > 0.5) discard; gl_FragColor = vec4(vec3(1., 0.5, 0.12)*5.*(1. - vLife)*(1. - vLife), 1.); }`,
  });
  const o = new Points(g, m);
  o.frustumCulled = false; o.renderOrder = 6;
  return o;
}

/**
 * Snow coming down: a box of flakes that goes wherever the eye goes and stays where it is in the world. Each falls at
 * its own pace, goes with the wind and wanders; the moon shows through them on its side of the sky, and a fire warms
 * the ones that pass it. `size`: the smallest and largest flake (m); `gain`: how bright.
 */
function snowfall(count: number, box: RGB, size: [number, number], gain: number): Points {
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < pos.length; i++) pos[i] = Math.random();
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  const m = new ShaderMaterial({
    uniforms: { uTime: TIME, uPx: PX, uFires: FIRE_AT, uBox: { value: new Vector3(...box) }, uSize: { value: new Vector2(...size) }, uGain: { value: gain } },
    transparent: true, blending: AdditiveBlending, depthWrite: false,
    vertexShader: /* glsl */ `uniform float uTime, uPx, uGain; uniform vec3 uBox, uFires[${FIRES}]; uniform vec2 uSize; varying vec3 vCol;
      void main(){
        vec3 s = position, p = s*uBox;
        float h1 = fract(s.x*91.7 + s.y*13.3), h2 = fract(s.z*57.1 + s.x*7.9);
        p.y -= uTime*(0.85 + 0.8*h1);
        p.xz += vec2(${f(WIND[0])}, ${f(WIND[1])})*uTime*(1.2 + 0.9*h2);
        float ph = uTime*(0.6 + 0.8*h2) + h1*40.;
        p += vec3(sin(ph), 0.35*sin(ph*0.7 + 2.), cos(ph*0.83 + h2*9.))*(0.12 + 0.3*h1);
        vec3 mid = cameraPosition + vec3(0., uBox.y*0.2, 0.);                    // (more of it above the eye than below)
        p = mod(p - mid + uBox*0.5, uBox) - uBox*0.5 + mid;
        vec4 mv = viewMatrix*vec4(p, 1.); float z = -mv.z;
        gl_Position = projectionMatrix*mv;
        // a flake is drawn no smaller than a pixel or so, and dimmed by what it lacks
        float px = uPx*mix(uSize.x, uSize.y, h1*h1)/max(z, 0.1);
        gl_PointSize = max(px, 1.3);
        vec3 rd = normalize(p - cameraPosition);
        vec3 light = vec3(0.56, 0.66, 0.9)*(0.6 + 2.4*pow(max(dot(rd, ${vec3(MOON)}), 0.), 3.));
        for (int i = 0; i < ${FIRES}; i++) { vec3 d = uFires[i] - p; light += vec3(1., 0.46, 0.14)*(3.5/(1.5 + dot(d, d))); }
        // (it is a plate and turns as it falls: now broad, now edge on)
        float turn = 0.62 + 0.38*sin(uTime*(2. + 5.*h1) + h2*60.);
        float edge = smoothstep(uBox.x*0.5, uBox.x*0.36, length(p.xz - cameraPosition.xz));
        vCol = light*uGain*turn*edge*min(1., px*px/1.7)*smoothstep(0.4, 1.8, z);
      }`,
    fragmentShader: /* glsl */ `precision highp float; varying vec3 vCol;
      void main(){ float a = 1. - smoothstep(0.15, 1., length(gl_PointCoord - 0.5)*2.); gl_FragColor = vec4(vCol*a, 1.); }`,
  });
  const o = new Points(g, m);
  o.frustumCulled = false; o.renderOrder = 9;
  return o;
}

/**
 * Snow the wind takes off a crest: a plume of it flung up from the lip, carried out along the wind, thinning and
 * falling. Each is one long card lying along the wind and turned about the wind's line to face the eye; it comes in
 * gusts, each crest in its own time, and shows brightest with the moon behind it. `from`: where each leaves the
 * ground, how long it is and how wide.
 */
function plumes(from: { at: RGB; long: number; wide: number; gain: number }[]): Mesh {
  return lit(cards(from.length, {
    at: [4, (i) => [...from[i].at, (i * 0.618 + 0.31) % 1]],
    span: [3, (i) => [from[i].long, from[i].wide, from[i].gain]],
  }, 12),
    /* glsl */ `attribute vec4 at; attribute vec3 span; varying vec2 vUv; varying vec3 vK; varying vec3 vWp;
    void main(){
      float u = uv.x, v = uv.y - 0.5;
      vec3 along = vec3(${f(WIND[0])}, 0., ${f(WIND[1])});
      vec3 mid = at.xyz + along*span.x*0.5;
      vec3 across = normalize(cross(along, cameraPosition - mid));
      // flung up off the lip, then it falls as it goes; narrow where it leaves, wide where it ends
      float rise = (0.2*sqrt(u) - 0.16*u*u)*span.x;
      vec3 p = at.xyz + along*(u*span.x) + across*(v*span.y*(0.12 + 0.88*pow(u, 0.6))) + vec3(0., rise, 0.);
      vUv = vec2(u, v*2.); vK = vec3(at.w, span.x/span.y, span.z); vWp = p;
      gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.);
    }`,
    /* glsl */ `precision highp float; uniform float uTime; varying vec2 vUv; varying vec3 vK; varying vec3 vWp;
    ${NOISE}
    void main(){
      float u = clamp(vUv.x, 0., 1.), v = clamp(vUv.y, -1., 1.), sd = vK.x;
      // a gust: it builds, blows and dies, each crest in its own time
      float gust = smoothstep(0.42, 0.75, noise2(vec2(uTime*0.11 + sd*17., sd*5.)))*(0.6 + 0.4*noise2(vec2(uTime*0.7 + sd*3., 1.)));
      // torn into threads along the wind, the threads running out from the crest
      float th = noise2(vec2(u*vK.y*0.5 - uTime*1.3, v*2.6 + sd*9.))*0.6 + noise2(vec2(u*vK.y*1.4 - uTime*2.4, v*6. + sd*4.))*0.4;
      float soft = 1. - v*v;
      float a = smoothstep(0.25, 0.95, th + 0.3*soft)*smoothstep(0., 0.08, u)*pow(1. - u, 1.6)*soft*soft*gust;
      vec3 rd = normalize(vWp - cameraPosition);
      float d = distance(vWp, cameraPosition);
      vec3 col = vec3(0.34, 0.42, 0.58)*(0.35 + 2.3*pow(max(dot(rd, ${vec3(MOON)}), 0.), 2.5));
      gl_FragColor = vec4(col*a*vK.z*0.8*smoothstep(1.5, 6., d)*exp(-d*0.0012), 1.);
    }`, 8);
}

/**
 * The cold lying on the snow outside the wall: rags of ice mist standing a little off the ground and creeping along
 * with the wind. Each is a low card facing the eye; what is drawn on them belongs to the place and not to the card,
 * so together they are one mist.
 */
function rags(at: RGB[]): Mesh {
  return lit(cards(at.length, { at: [4, (i) => [...at[i], (i * 0.618 + 0.7) % 1]], size: [2, (i) => [7 + 5 * ((i * 0.37) % 1), 1.1 + 1.3 * ((i * 0.73) % 1)]] }),
    /* glsl */ `attribute vec4 at; attribute vec2 size; varying vec2 vUv; varying vec3 vWp; varying float vSeed;
    void main(){
      vec3 right = normalize(vec3(viewMatrix[0][0], 0., viewMatrix[2][0]));
      vec3 p = at.xyz + right*(uv.x - 0.5)*size.x + vec3(0., uv.y*size.y - 0.1, 0.);
      vUv = uv; vWp = p; vSeed = at.w;
      gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.);
    }`,
    /* glsl */ `precision highp float; uniform float uTime; varying vec2 vUv; varying vec3 vWp; varying float vSeed;
    ${NOISE}
    void main(){
      vec2 w = vec2(${f(WIND[0])}, ${f(WIND[1])});
      vec2 q = vec2(dot(vWp.xz, w) - uTime*0.7, dot(vWp.xz, vec2(-w.y, w.x)))*0.16;
      float n = noise2(q + vWp.y*0.3)*0.6 + noise2(q*2.6 + vec2(-uTime*0.25, vWp.y*0.9))*0.4;
      float up = clamp(vUv.y, 0., 1.);
      float a = smoothstep(0.38, 0.8, n)*smoothstep(0., 0.3, up)*pow(1. - up, 1.4)*(1. - smoothstep(0.2, 0.5, abs(vUv.x - 0.5)));
      float d = distance(vWp, cameraPosition);
      vec3 rd = (vWp - cameraPosition)/d;
      vec3 col = vec3(0.3, 0.38, 0.54)*(0.3 + 1.8*pow(max(dot(rd, ${vec3(MOON)}), 0.), 2.5));
      gl_FragColor = vec4(col*a*0.32*smoothstep(2., 7., d), 1.);
    }`, 7);
}

export const ICE: Level = {
  id: 'ice',
  name: 'Frost Terrace',
  sky: {
    sun: LIGHT, sunColour: MOONLIGHT, sunPower: MOON_POWER,
    bands: [HAZE, [0.06, 0.085, 0.145], [0.035, 0.052, 0.1], [0.018, 0.028, 0.062], [0.009, 0.014, 0.036]],
    below: MIST, ground: [0.2, 0.24, 0.33],
    glow: GLOW,
    clouds: 0.42, cloudLit: [0.2, 0.25, 0.36], cloudShade: [0.03, 0.045, 0.085],
    stars: 1.0,
    // (the cool light that picks out edges comes here from the eye's side and above: it is what the faces turned away from the moon are seen by)
    skyLight: [0.37, 0.45, 0.62], skyPower: 1.0, rim: [0.5, 0.6, 0.85], rimPower: 0.6,
    haze: HAZE, hazeDensity: 0.0004,
    mirror: 0.8,
    moon: { at: MOON, size: 0.056, colour: [1.0, 0.98, 0.92] },
    rimFrom: [-0.45, 0.6, 0.66],
  },
  // snow is all fine grain and the range is the picture: what is far is left nearly as sharp as what is near
  grade: { soft: 0.15, reach: 150 },
  // and the eye begins lower than it does elsewhere, so the range and the moon's edge are in the picture
  tilt: 0.19,

  async dress(dims: Dims): Promise<Record<string, Material>> {
    const [chain, chainN] = await Promise.all([
      picture('assets/tex/chainnet_c.png', true), picture('assets/tex/chainnet_n.png', false),
      ...['flagstone', 'hewn', 'steel', 'planks', 'canvas', 'crag', 'drift'].map(fetchTile),
    ]);
    // the crystals: each kind's paint and fine relief
    const kinds = ['ice-spikes', 'ice-fang', 'ice-shards', 'icicle-ledge', 'rock-boulders', 'rock-scree', 'cairn-standard', 'waystone', 'spear-rack'];
    const drawn = await Promise.all(kinds.flatMap((k) => [picture(`assets/props/${k}_c.webp`, true, false), picture(`assets/props/${k}_n.webp`, false, false)]));
    const court = surface('flagstone', 3.2, { bump: 0.6 });
    iceCourt(court, dims);
    court.userData = { cast: false };
    const coals = new MeshStandardMaterial({ color: 0x120805, roughness: 1, emissive: new Color(1, 0.32, 0.06), emissiveIntensity: 1 });
    rework(coals, 'ice-coals', (s) => {
      begin(s);
      s.fragmentShader = after(s.fragmentShader, '#include <emissivemap_fragment>', 'totalEmissiveRadiance *= 0.4 + 5.*smoothstep(0.35, 0.8, noise3(vWp*9. + vec3(0., -uTime*0.5, 0.)));');
    });
    coals.userData = { cast: false };
    return {
      court, coals,
      mountain: mountain(dims),
      cliff: rimed(surface('hewn', 3.0, { tint: 0x7c8494 }), 0.2),
      stone_a: rimed(surface('hewn', 1.7, { tint: 0xb9c0cc }), 0.35),
      stone_b: rimed(surface('hewn', 1.7, { tint: 0x9aa3b2 }), 0.35),
      stone_c: rimed(surface('hewn', 1.7, { tint: 0xa9adb5 }), 0.35),
      snow: snowy('ice-snow'),
      ice: icy('ice-ice', { deep: [0.04, 0.16, 0.32], pale: [0.55, 0.78, 0.93], glow: [0.035, 0.11, 0.2], rough: 0.14 }),
      ...Object.fromEntries(kinds.map((k, i) => [k.replace('-', '_'), crystal(drawn[i * 2], drawn[i * 2 + 1], i < 4)])),
      iceboard: icy('ice-board', { deep: [0.1, 0.25, 0.42], pale: [0.64, 0.82, 0.94], glow: [0.03, 0.07, 0.12], rough: 0.2 }),
      frost: new MeshStandardMaterial({ color: 0xdfeaf5, roughness: 0.8 }),
      iron: rimed(surface('steel', 0.9, { tint: 0x2c3038, metal: 0.9 }), 0.45),
      rim: surface('steel', 0.45, { tint: 0x56606e, metal: 0.8, rough: 0.9 }),
      net: netMaterial(dims, chain, chainN, { metal: 0.85, rough: 0.36 }),
      wood: rimed(surface('planks', 1.4, { tint: 0x6f5f52 }), 0.4),
      rope: surface('canvas', 0.22, { tint: 0xa58a5c }),
    };
  },

  /** The fires on their plinths, and everything in the air. */
  extras(dims: Dims): Object3D[] {
    const marks = (name: string): RGB[] => Object.keys(dims.marks).filter((k) => k.startsWith(name)).sort().map((k) => dims.marks[k]);
    const fires = marks('fire');
    FIRE_AT.value.forEach((v, i) => { if (fires[i]) v.set(fires[i][0], fires[i][1] + 0.35, fires[i][2]); else v.set(0, -99, 0); });
    lights = fires.map((p) => {
      const l = new PointLight(new Color(1, 0.52, 0.22), FIRE, 24, 2);
      l.position.set(p[0], p[1] + 0.35, p[2]);
      return l;
    });
    // off every crest the model names, a plume the larger the farther off it is (it is seen across a valley); and off the wall's own corners
    const far = (p: RGB): number => Math.hypot(p[0], p[2]);
    const blown = marks('gust').map((p) => ({ at: p, long: 7 + far(p) * 0.13, wide: 2.2 + far(p) * 0.045, gain: 0.55 + 0.45 * Math.min(1, far(p) / 200) }));
    const ex = dims.walk.x + 0.68, z0 = dims.walk.z0 - 0.66, z1 = dims.walk.z1 + 0.68;
    for (const [x, z] of [[-ex, z0], [-ex, z1], [ex, z0], [ex, z1]]) blown.push({ at: [x, 3.85, z], long: 3.4, wide: 1.1, gain: 0.3 });
    for (let z = z0 + 3; z < z1 - 2; z += 4.3) blown.push({ at: [-ex, 1.12, z], long: 2.6, wide: 1.5, gain: 0.22 });
    return [
      ...lights, glows(fires), flames(fires), embers(fires), rags(marks('rag')), plumes(blown),
      snowfall(4200, [24, 14, 24], [0.008, 0.022], 0.75), snowfall(7000, [60, 30, 60], [0.02, 0.045], 0.65), snowfall(9000, [130, 60, 130], [0.045, 0.085], 0.5),
    ];
  },

  frame(_dt: number, time: number): void {
    PX.value = Post.h / (2 * Math.tan((camera.fov * Math.PI) / 360));
    if (Post.down[0]) BEHIND.value = Post.down[0].texture;
    SCREEN.value.set(Post.w, Post.h);
    // a fire is never quite the same brightness twice
    lights.forEach((l, i) => { l.intensity = FIRE * (0.8 + 0.14 * Math.sin(time * 9.1 + i * 2.3) + 0.1 * Math.sin(time * 14.7 + i * 5.1) + 0.06 * Math.sin(time * 23.3 + i)); });
  },
};
