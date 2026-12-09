// The sky and the light. Every level has its own (a warm evening, a volcano's glow, deep space), said as a handful
// of colours and strengths: a SkyLook. The same sky lights the scene three ways: the sun itself (with shadows), the
// sky's own glow from above and the ground's from below, and what shiny things mirror.
import {
  BackSide, CubeCamera, DirectionalLight, FogExp2, HalfFloatType, HemisphereLight, LinearFilter, LinearSRGBColorSpace, Mesh, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Vector3,
  Vector4, WebGLCubeRenderTarget, type Texture,
} from 'three';
import { LITE } from '../core/device';
import { camera, renderer, scene, Q } from './post';
import { NOISE } from './surfaces';

type RGB = [number, number, number];
export interface SkyLook {
  /** towards the sun (or whatever the level's one hard light is), its colour and its strength */
  sun: RGB; sunColour: RGB; sunPower: number;
  /** the sky's colours, from the horizon up: at the horizon, a little above it, a third of the way up, two thirds, overhead */
  bands: [RGB, RGB, RGB, RGB, RGB];
  /** what is seen below the horizon (a haze the court stands over), and what the ground throws back up as light */
  below: RGB; ground: RGB;
  /** the warm glow on the sun's side of the sky */
  glow: RGB;
  /** clouds: how much of the sky they cover (0: none), their colour lit and in shade */
  clouds: number; cloudLit: RGB; cloudShade: RGB;
  /** stars: how many (0: none) */
  stars: number;
  /** the sky's light from above: its colour and strength; the cool light from the far side that picks out edges */
  skyLight: RGB; skyPower: number; rim: RGB; rimPower: number;
  /** the haze: its colour and how thick */
  haze: RGB; hazeDensity: number;
  /** how strongly shiny things mirror the sky */
  mirror: number;
  /**
   * A moon hung in the sky: towards it, how wide it is (rad, its middle to its edge) and its colour. It is a picture
   * only, and may hang lower than the light said to come from it (`sun`), so it can be seen from the court.
   */
  moon?: { at: RGB; size: number; colour: RGB };
  /** where the cool light comes from, when not simply from across the sun */
  rimFrom?: RGB;
  /**
   * Deep space: there is no horizon and nothing under the court. The sky goes all the way round the eye, stars in every
   * part of it, with great clouds of lit gas (worked out once, when the level is put on, and kept as a picture of the
   * whole sky). `warm` and `cool`: the colours of its two clouds; `thin`: the faint stuff between them; `amount`: how
   * much of the sky they fill (0..1); `heart`: towards the middle of the warm cloud, where it is brightest; `coolAt`:
   * towards the middle of the cool one; `star`: the colour of the one near star, drawn with its rays (it stands where
   * `sun` says, unless `starAt` says where it is seen: as a moon may, it can hang lower than the light said to come
   * from it). The bands, the clouds and the moon are not used.
   */
  deep?: { warm: RGB; cool: RGB; thin: RGB; amount: number; heart: RGB; coolAt: RGB; star: RGB; starAt?: RGB };
}

const SKY_VS = /* glsl */ `varying vec3 vDir; void main(){ vDir = position; vec4 p = modelViewMatrix*vec4(position, 1.); gl_Position = projectionMatrix*p; }`;
const SKY_FS = /* glsl */ `precision highp float; varying vec3 vDir;
uniform vec3 uSun, uMoon, uB0, uB1, uB2, uB3, uB4, uBelow, uGround, uGlow, uCloudLit, uCloudShade; uniform vec4 uMoonLook; uniform float uTime, uClouds, uStars, uLighting;
uniform samplerCube tDeep; uniform float uDeep; uniform vec3 uStar, uStarAt;
${NOISE}
float cover(vec2 p){ return clouds2(p) + 0.18*noise2(p*0.37 + 4.); }
// stars: fine ones in their thousands and a few bright ones, each with its own colour and never quite steady
vec3 starfield(vec3 d){
  vec3 stars = vec3(0.);
  for (int i = 0; i < 2; i++) {
    vec3 q = d*(i == 0 ? 380. : 170.) + float(i)*17.3; vec3 cell = floor(q);
    float r = hash3(cell);
    vec3 off = (vec3(hash3(cell + 3.1), hash3(cell + 7.7), hash3(cell + 1.3)) - 0.5)*0.5;
    float wide = i == 0 ? 0.26 : 0.14 + 0.12*fract(r*31.7);
    float star = step(1. - (i == 0 ? 0.05 : 0.008)*uStars, r)*smoothstep(wide, 0., length(fract(q) - 0.5 - off));
    float bright = fract(r*71.3); bright *= bright;
    float steady = 0.72 + 0.28*sin(uTime*(1.5 + 4.*fract(r*13.7)) + r*600.);
    stars += mix(vec3(1.3, 1.1, 0.9), vec3(0.85, 1., 1.45), fract(r*23.1))*star*steady*(i == 0 ? 0.2 + 1.3*bright : 1.2 + 5.*bright);
  }
  return stars;
}
// rays: what a bright point throws across a lens (v: from the point to here, across the sky; reach: how far they go)
float rays(vec2 v, float reach){
  float s = 0.;
  for (int i = 0; i < 2; i++) {
    float a = float(i)*1.5708 + 0.42;
    vec2 t = vec2(cos(a), sin(a));
    float along = abs(dot(v, t)), off = abs(dot(v, vec2(-t.y, t.x)));
    s += exp(-off*90./reach)*exp(-along*4.2/reach);
  }
  return s;
}
// deep space: the gas as it was worked out, the stars all round, the great stars with their rays, and the one near star
vec3 deep(vec3 d){
  vec3 col = textureCube(tDeep, d).rgb;
  if (uLighting > 0.5) return col;
  float veil = clamp(dot(col, vec3(0.5, 0.9, 0.6))*1.6, 0., 0.75);              // where the gas is bright, fewer stars show through
  col += starfield(d)*(1. - veil)*1.15;
  // a frame across the sky hereabouts, for the rays to lie in
  vec3 tx = normalize(cross(d, vec3(0.31, 0.9, 0.3))), ty = cross(d, tx);
  vec3 q = d*34. + 5.7, cell = floor(q);
  float r = hash3(cell);
  if (r > 1. - 0.03*uStars) {
    vec3 v3 = fract(q) - 0.5 - (vec3(hash3(cell + 3.1), hash3(cell + 7.7), hash3(cell + 1.3)) - 0.5)*0.3;
    vec2 v = vec2(dot(v3, tx), dot(v3, ty));
    float big = fract(r*91.7), l = length(v3);
    vec3 tint = mix(mix(vec3(1., 0.72, 0.5), vec3(1., 0.95, 0.9), smoothstep(0., 0.45, fract(r*23.1))), vec3(0.62, 0.8, 1.45), smoothstep(0.5, 1., fract(r*23.1)));
    float steady = 0.86 + 0.14*sin(uTime*(0.8 + 2.*fract(r*13.7)) + r*600.);
    float body = smoothstep(0.05 + 0.03*big, 0., l)*9. + exp(-l*l*190.)*0.5 + rays(v, 0.16 + 0.2*big)*(0.5 + 1.1*big)*smoothstep(0.42, 0.2, l);
    col += tint*body*(0.35 + 0.9*big)*steady*(1. - 0.5*veil);
  }
  // the near star: small, far too bright to look at, a haze round it and long rays
  vec3 sx = normalize(cross(uStarAt, vec3(0., 1., 0.01))), sy = cross(uStarAt, sx);
  vec2 sv = vec2(dot(d, sx), dot(d, sy));
  float sd = length(sv) + (1. - step(0., dot(d, uStarAt)))*9.;
  col += uStar*(smoothstep(0.0125, 0.0095, sd)*60. + exp(-sd*sd*900.)*2.2 + exp(-sd*16.)*0.45 + exp(-sd*4.5)*0.06 + rays(sv, 0.34)*exp(-sd*5.)*1.6);
  return col;
}
void main(){
  vec3 d = normalize(vDir);
  if (uDeep > 0.5) { gl_FragColor = vec4(deep(d), 1.); return; }
  float h = max(d.y, 0.);
  vec3 col = mix(uB0, uB1, smoothstep(0., 0.12, h));
  col = mix(col, uB2, smoothstep(0.08, 0.3, h));
  col = mix(col, uB3, smoothstep(0.22, 0.62, h));
  col = mix(col, uB4, smoothstep(0.55, 1., h));
  // the sun's side of the sky (or the moon's, when there is one to see) is brighter and warmer
  vec3 lamp = uMoonLook.w > 0. ? uMoon : uSun;
  float s = max(dot(d, lamp), 0.);
  vec3 flat_ = normalize(vec3(lamp.x, 0., lamp.z));
  float side = max(dot(normalize(vec3(d.x, 0., d.z) + 1e-5), flat_), 0.);
  col += uGlow*(pow(side, 3.)*exp(-h*5.)*0.55 + pow(s, 24.)*0.5);
  if (uStars > 0. && uLighting < 0.5) {
    // the stars, and the dust of the galaxy in a band across the sky. The moon puts out the ones near it, the haze the low ones.
    vec3 stars = starfield(d);
    float band = exp(-pow(dot(d, vec3(0.5, 0.45, 0.74))*3.4, 2.));
    stars += vec3(0.022, 0.027, 0.042)*band*(0.3 + 1.4*clouds2(d.xz*2.6 + d.y*3.1));
    col += stars*smoothstep(0.03, 0.24, d.y)*(1. - 0.8*pow(s, 5.));
  }
  if (uLighting < 0.5 && uMoonLook.w <= 0.) col += uGlow*7.*smoothstep(0.9992, 0.9997, s);       // the sun's own disc (not when the sky is used as light: the sun is its own lamp)
  if (uLighting < 0.5 && uMoonLook.w > 0.) {
    // the moon: a glow round it, and its face, with its seas and a few craters
    float ma = acos(clamp(dot(d, uMoon), -1., 1.))/uMoonLook.w;                 // 0 at its middle, 1 at its edge
    col += uMoonLook.rgb*(0.2*exp(-ma*ma*0.45) + 0.05*exp(-ma*0.5) + 0.018*exp(-ma*0.14));
    if (ma < 1.03) {
      vec3 mx = normalize(cross(vec3(0., 1., 0.), uMoon)), my = cross(uMoon, mx);
      vec2 mp = vec2(dot(d, mx), dot(d, my))/sin(uMoonLook.w);
      float mz = sqrt(max(1. - dot(mp, mp), 0.));
      float seas = smoothstep(0.4, 0.66, clouds2(mp*1.5 + 3.7) + 0.25*(clouds2(mp*4.3 + 1.1) - 0.5));
      float tone = mix(1., 0.6, seas)*(0.86 + 0.2*clouds2(mp*5. + 9.) + 0.12*noise2(mp*17.));
      vec2 cq = mp*3.3 + 1.3, ci = floor(cq);
      vec2 cc = fract(cq) - 0.5 - (vec2(hash1(ci + 7.3), hash1(ci + 2.9)) - 0.5)*0.4; float cr = 0.1 + 0.2*hash1(ci + 5.);
      float crater = step(0.55, hash1(ci))*(smoothstep(0.03, 0., abs(length(cc) - cr))*0.07 - smoothstep(cr, cr*0.6, length(cc))*0.045);
      col = mix(col, uMoonLook.rgb*(tone + crater)*(0.7 + 0.3*mz)*2.2, smoothstep(1., 0.97, ma));
    }
  }
  if (uClouds > 0.) {
    // clouds: a sheet of them seen from below, lit from the sun's side
    vec2 p = d.xz/(d.y + 0.16)*0.62 + vec2(uTime*0.004, uTime*0.0015);
    float c = cover(p);
    float m = smoothstep(1.02 - 0.52*uClouds, 1.28 - 0.52*uClouds, c)*smoothstep(0.015, 0.14, d.y);
    float lit = clamp((c - cover(p + flat_.xz*0.11))*4. + 0.45, 0., 1.);
    vec3 cc = mix(uCloudShade, uCloudLit, lit);
    cc = mix(cc, uB0, exp(-h*7.)*0.5);
    col = mix(col, cc, m*0.92);
  }
  // under the horizon: a haze the court stands over; as light, what the ground throws back
  vec3 under = mix(mix(uB0, uBelow, smoothstep(0., -0.3, d.y)), uGround*0.45, uLighting);
  col = mix(col, under, smoothstep(0.004, -0.03, d.y));
  gl_FragColor = vec4(col, 1.);
}`;

/** Deep space's gas, in every direction: drawn once into a picture of the whole sky (it is far too much to work out for every frame). */
const GAS_FS = /* glsl */ `precision highp float; varying vec3 vDir;
uniform vec3 uWarm, uCool, uThin, uHeart, uCoolAt; uniform float uAmount;
// chance with a slope to it (smoother than plain chance: no grain of its grid shows in a cloud)
vec3 slope(vec3 p){ p = fract(p*vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx)*p.zyx)*2. - 1.; }
float gn(vec3 p){
  vec3 i = floor(p), f = fract(p), u = f*f*f*(f*(f*6. - 15.) + 10.);
  return mix(mix(mix(dot(slope(i), f), dot(slope(i + vec3(1., 0., 0.)), f - vec3(1., 0., 0.)), u.x),
                 mix(dot(slope(i + vec3(0., 1., 0.)), f - vec3(0., 1., 0.)), dot(slope(i + vec3(1., 1., 0.)), f - vec3(1., 1., 0.)), u.x), u.y),
             mix(mix(dot(slope(i + vec3(0., 0., 1.)), f - vec3(0., 0., 1.)), dot(slope(i + vec3(1., 0., 1.)), f - vec3(1., 0., 1.)), u.x),
                 mix(dot(slope(i + vec3(0., 1., 1.)), f - vec3(0., 1., 1.)), dot(slope(i + vec3(1., 1., 1.)), f - vec3(1., 1., 1.)), u.x), u.y), u.z);
}
float fbm(vec3 p){ float s = 0., a = 0.5; for (int i = 0; i < 7; i++) { s += a*gn(p); p = p*2.03 + vec3(13.1, 7.7, 3.3); a *= 0.5; } return s; }                              // about -0.5 .. 0.5
float wisps(vec3 p){ float s = 0., a = 0.5; for (int i = 0; i < 6; i++) { float n = 1. - abs(gn(p))*1.8; s += a*n*n*n; p = p*2.11 + vec3(5.3, 9.1, 2.7); a *= 0.52; } return s; }   // threads: 0 .. 1
void main(){
  vec3 d = normalize(vDir);
  // everything is bent before it is used, so that nothing lies in bands or blobs
  vec3 q = d*1.25;
  vec3 w = vec3(fbm(q + vec3(1.7, 9.2, 4.1)), fbm(q + vec3(8.3, 2.8, 6.6)), fbm(q + vec3(3.9, 5.4, 0.7)));
  vec3 p = q + w*1.7;
  float broad = fbm(p*0.9 + 2.);                               // where there is gas at all
  float fine = fbm(p*2.6 + w*1.3 + vec3(31., 17., 5.));        // its billows
  float thread = wisps(p*1.5 + w*0.9 + 4.);
  float dusty = fbm(p*1.9 + vec3(50., 3., 21.)) + 0.35*fbm(p*5.3 + 7.);
  // the thin stuff: the plane of the galaxy, faint, all the way round the sky
  float plane = exp(-pow(dot(d, normalize(vec3(0.34, 0.9, -0.27)))*2.6, 2.));
  vec3 col = uThin*(0.22 + 1.2*plane*(0.55 + 1.1*(broad + 0.5)*(0.6 + fine)));
  // the two clouds: each fills the sky about its own middle, thick in places and gone in others
  float reach = mix(0.9, -0.45, uAmount);
  float inWarm = smoothstep(reach, reach + 1.05, dot(d, uHeart) + broad*0.85);
  float inCool = smoothstep(reach + 0.1, reach + 1.1, dot(d, uCoolAt) + fbm(p*0.8 + 60.)*0.85);
  float dw = inWarm*smoothstep(-0.12, 0.42, broad*0.7 + fine*0.75 + 0.1);
  float dc = inCool*smoothstep(-0.1, 0.4, fbm(p*1.1 + 90.)*0.7 + fine*0.75 + 0.08);
  // a cloud's colour as it thickens: deep and bluer at its edges, then its own, then paling towards its hot heart
  float lw = length(uWarm), lc = length(uCool);
  vec3 warm = mix(uWarm*vec3(0.32, 0.36, 1.25)*0.55, uWarm, smoothstep(0.1, 0.55, dw));
  warm = mix(warm, vec3(1.25, 0.62, 0.5)*lw*1.5, smoothstep(0.55, 1., dw)*0.8);
  vec3 cool = mix(uCool*vec3(0.5, 0.42, 1.3)*0.5, uCool, smoothstep(0.1, 0.6, dc));
  cool = mix(cool, vec3(0.75, 1.15, 1.)*lc*1.3, smoothstep(0.6, 1., dc)*0.7);
  col += warm*dw*(0.55 + 0.9*thread) + cool*dc*(0.5 + 0.9*thread);
  col += vec3(0.5, 0.25, 0.95)*lw*0.5*dw*dc;                   // where the two meet: violet
  col += (uWarm*inWarm + uCool*inCool)*pow(thread, 3.)*0.9;    // threads of it, lit along their edges
  // the heart of the warm cloud: the stars being born in it light it from inside
  float hd = acos(clamp(dot(d, uHeart), -1., 1.));
  col += vec3(1.3, 0.72, 0.62)*lw*(exp(-hd*hd*9.)*0.9*(0.35 + dw) + exp(-hd*hd*60.)*0.8);
  // dust: dark lanes of it lying across the clouds, nearer than they are
  float lane = smoothstep(0.02, 0.36, dusty)*smoothstep(0.1, 0.5, inWarm + inCool);
  col = col*(1. - 0.86*lane) + uThin*0.35*lane;
  gl_FragColor = vec4(max(col, 0.), 1.);
}`;

const v3 = (): { value: Vector3 } => ({ value: new Vector3() });
const U = {
  uSun: v3(), uMoon: v3(), uMoonLook: { value: new Vector4() }, uB0: v3(), uB1: v3(), uB2: v3(), uB3: v3(), uB4: v3(), uBelow: v3(), uGround: v3(), uGlow: v3(), uCloudLit: v3(), uCloudShade: v3(),
  uTime: { value: 0 }, uClouds: { value: 0 }, uStars: { value: 0 }, uLighting: { value: 0 },
  tDeep: { value: null as Texture | null }, uDeep: { value: 0 }, uStar: v3(), uStarAt: v3(),
};

export const Sky = {
  dome: null as unknown as Mesh,
  sun: null as unknown as DirectionalLight,
  hemi: null as unknown as HemisphereLight,
  rim: null as unknown as DirectionalLight,
  /** towards the sun, as the present level has it */
  sunDir: new Vector3(0, 1, 0),
  mirror: null as Texture | null,
  /** deep space's gas, as a picture of the whole sky (kept only while a level is worn that has it) */
  gas: null as WebGLCubeRenderTarget | null,

  /** Make the sky and its lights, once. They are then set to each level's look. */
  init(): void {
    const mat = new ShaderMaterial({ vertexShader: SKY_VS, fragmentShader: SKY_FS, uniforms: U, side: BackSide, depthWrite: false, fog: false });
    this.dome = new Mesh(new SphereGeometry(300, 48, 24), mat);
    this.dome.frustumCulled = false; this.dome.renderOrder = -10;
    scene.add(this.dome);

    const sun = new DirectionalLight(0xffffff, 1);
    sun.castShadow = true;
    sun.shadow.mapSize.set(Q.shadow, Q.shadow);
    const c = sun.shadow.camera;
    c.left = -17; c.right = 17; c.top = 15; c.bottom = -15; c.near = 20; c.far = 130;
    c.updateProjectionMatrix();
    sun.shadow.bias = -0.0002; sun.shadow.normalBias = 0.028; sun.shadow.radius = 2.2;
    sun.target.position.set(0, 0, 5.5);
    this.sun = sun;
    this.hemi = new HemisphereLight(0xffffff, 0xffffff, 1);
    this.rim = new DirectionalLight(0xffffff, 1);
    scene.add(sun, sun.target, this.hemi, this.rim);
    scene.fog = new FogExp2(0xffffff, 0.005);
  },

  /** Wear a level's sky. */
  set(k: SkyLook): void {
    this.sunDir.set(...k.sun).normalize();
    U.uSun.value.copy(this.sunDir);
    const put = (u: { value: Vector3 }, c: RGB): void => { u.value.set(c[0], c[1], c[2]); };
    put(U.uB0, k.bands[0]); put(U.uB1, k.bands[1]); put(U.uB2, k.bands[2]); put(U.uB3, k.bands[3]); put(U.uB4, k.bands[4]);
    put(U.uBelow, k.below); put(U.uGround, k.ground); put(U.uGlow, k.glow); put(U.uCloudLit, k.cloudLit); put(U.uCloudShade, k.cloudShade);
    U.uClouds.value = k.clouds; U.uStars.value = k.stars;
    if (k.moon) { U.uMoon.value.set(...k.moon.at).normalize(); U.uMoonLook.value.set(...k.moon.colour, k.moon.size); } else U.uMoonLook.value.set(0, 0, 0, 0);
    this.gas?.dispose(); this.gas = null;
    U.uDeep.value = 0; U.tDeep.value = null;
    if (k.deep) {
      // the gas is worked out once, in every direction, and kept: it is far too much to work out again for every picture
      const g = k.deep, v = (c: RGB): { value: Vector3 } => ({ value: new Vector3(c[0], c[1], c[2]) });
      const mat = new ShaderMaterial({
        vertexShader: SKY_VS, fragmentShader: GAS_FS, side: BackSide, depthWrite: false, fog: false,
        uniforms: { uWarm: v(g.warm), uCool: v(g.cool), uThin: v(g.thin), uAmount: { value: g.amount }, uHeart: { value: new Vector3(...g.heart).normalize() }, uCoolAt: { value: new Vector3(...g.coolAt).normalize() } },
      });
      this.gas = new WebGLCubeRenderTarget(LITE ? 512 : 1024, { type: HalfFloatType, minFilter: LinearFilter, magFilter: LinearFilter, generateMipmaps: false, colorSpace: LinearSRGBColorSpace });
      const all = new Scene();
      all.add(new Mesh(this.dome.geometry, mat));
      new CubeCamera(1, 1000, this.gas).update(renderer, all);
      mat.dispose();
      U.tDeep.value = this.gas.texture; U.uDeep.value = 1; put(U.uStar, g.star);
      U.uStarAt.value.set(...(g.starAt ?? k.sun)).normalize();
    }

    // what shiny things mirror, and the sky's part in lighting everything: the same sky, without its sun's hard disc
    const pm = new PMREMGenerator(renderer), box = new Scene();
    box.add(new Mesh(this.dome.geometry, this.dome.material));
    U.uLighting.value = 1;
    this.mirror?.dispose();
    this.mirror = pm.fromScene(box, 0.03, 1, 1000).texture;
    U.uLighting.value = 0;
    scene.environment = this.mirror;
    scene.environmentIntensity = k.mirror;
    pm.dispose();

    this.sun.color.setRGB(...k.sunColour); this.sun.intensity = k.sunPower;
    this.sun.position.copy(this.sunDir).multiplyScalar(70).add(this.sun.target.position);
    this.hemi.color.setRGB(...k.skyLight); this.hemi.groundColor.setRGB(...k.ground); this.hemi.intensity = k.skyPower;
    // the cool light comes from the side away from the sun, a little behind the hoop
    this.rim.color.setRGB(...k.rim); this.rim.intensity = k.rimPower;
    if (k.rimFrom) this.rim.position.set(...k.rimFrom); else this.rim.position.set(-this.sunDir.x, 0.55, -0.5);
    const fog = scene.fog as FogExp2;
    fog.color.setRGB(...k.haze); fog.density = k.hazeDensity;
  },

  frame(time: number): void {
    U.uTime.value = time;
    this.dome.position.copy(camera.position);
  },
};
