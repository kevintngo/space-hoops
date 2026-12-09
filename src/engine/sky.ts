import {
  BackSide, CubeCamera, DirectionalLight, FogExp2, HalfFloatType, HemisphereLight, LinearFilter, LinearSRGBColorSpace, Mesh, PMREMGenerator, Scene, ShaderMaterial, SphereGeometry, Vector3,
  WebGLCubeRenderTarget, type Texture,
} from 'three';
import { LITE } from '../core/device';
import { camera, renderer, scene, Q } from './post';
import { NOISE } from './surfaces';

type RGB = [number, number, number];
export interface SkyLook {
  sun: RGB; sunColour: RGB; sunPower: number;
  ground: RGB;
  stars: number;
  skyLight: RGB; skyPower: number; rim: RGB; rimPower: number;
  haze: RGB; hazeDensity: number;
  mirror: number;
  rimFrom?: RGB;
  deep: { warm: RGB; cool: RGB; thin: RGB; amount: number; heart: RGB; coolAt: RGB; star: RGB; starAt?: RGB };
}

const SKY_VS =  `varying vec3 vDir; void main(){ vDir = position; vec4 p = modelViewMatrix*vec4(position, 1.); gl_Position = projectionMatrix*p; }`;
const SKY_FS =  `precision highp float; varying vec3 vDir;
uniform float uTime, uStars, uLighting;
uniform samplerCube tDeep; uniform vec3 uStar, uStarAt;
${NOISE}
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
vec3 deep(vec3 d){
  vec3 col = textureCube(tDeep, d).rgb;
  if (uLighting > 0.5) return col;
  float veil = clamp(dot(col, vec3(0.5, 0.9, 0.6))*1.6, 0., 0.75);
  col += starfield(d)*(1. - veil)*1.15;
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
  vec3 sx = normalize(cross(uStarAt, vec3(0., 1., 0.01))), sy = cross(uStarAt, sx);
  vec2 sv = vec2(dot(d, sx), dot(d, sy));
  float sd = length(sv) + (1. - step(0., dot(d, uStarAt)))*9.;
  col += uStar*(smoothstep(0.0125, 0.0095, sd)*60. + exp(-sd*sd*900.)*2.2 + exp(-sd*16.)*0.45 + exp(-sd*4.5)*0.06 + rays(sv, 0.34)*exp(-sd*5.)*1.6);
  return col;
}
void main(){
  gl_FragColor = vec4(deep(normalize(vDir)), 1.);
}`;

const GAS_FS =  `precision highp float; varying vec3 vDir;
uniform vec3 uWarm, uCool, uThin, uHeart, uCoolAt; uniform float uAmount;
vec3 slope(vec3 p){ p = fract(p*vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx)*p.zyx)*2. - 1.; }
float gn(vec3 p){
  vec3 i = floor(p), f = fract(p), u = f*f*f*(f*(f*6. - 15.) + 10.);
  return mix(mix(mix(dot(slope(i), f), dot(slope(i + vec3(1., 0., 0.)), f - vec3(1., 0., 0.)), u.x),
                 mix(dot(slope(i + vec3(0., 1., 0.)), f - vec3(0., 1., 0.)), dot(slope(i + vec3(1., 1., 0.)), f - vec3(1., 1., 0.)), u.x), u.y),
             mix(mix(dot(slope(i + vec3(0., 0., 1.)), f - vec3(0., 0., 1.)), dot(slope(i + vec3(1., 0., 1.)), f - vec3(1., 0., 1.)), u.x),
                 mix(dot(slope(i + vec3(0., 1., 1.)), f - vec3(0., 1., 1.)), dot(slope(i + vec3(1., 1., 1.)), f - vec3(1., 1., 1.)), u.x), u.y), u.z);
}
float fbm(vec3 p){ float s = 0., a = 0.5; for (int i = 0; i < 7; i++) { s += a*gn(p); p = p*2.03 + vec3(13.1, 7.7, 3.3); a *= 0.5; } return s; }
float wisps(vec3 p){ float s = 0., a = 0.5; for (int i = 0; i < 6; i++) { float n = 1. - abs(gn(p))*1.8; s += a*n*n*n; p = p*2.11 + vec3(5.3, 9.1, 2.7); a *= 0.52; } return s; }
void main(){
  vec3 d = normalize(vDir);
  vec3 q = d*1.25;
  vec3 w = vec3(fbm(q + vec3(1.7, 9.2, 4.1)), fbm(q + vec3(8.3, 2.8, 6.6)), fbm(q + vec3(3.9, 5.4, 0.7)));
  vec3 p = q + w*1.7;
  float broad = fbm(p*0.9 + 2.);
  float fine = fbm(p*2.6 + w*1.3 + vec3(31., 17., 5.));
  float thread = wisps(p*1.5 + w*0.9 + 4.);
  float dusty = fbm(p*1.9 + vec3(50., 3., 21.)) + 0.35*fbm(p*5.3 + 7.);
  float plane = exp(-pow(dot(d, normalize(vec3(0.34, 0.9, -0.27)))*2.6, 2.));
  vec3 col = uThin*(0.22 + 1.2*plane*(0.55 + 1.1*(broad + 0.5)*(0.6 + fine)));
  float reach = mix(0.9, -0.45, uAmount);
  float inWarm = smoothstep(reach, reach + 1.05, dot(d, uHeart) + broad*0.85);
  float inCool = smoothstep(reach + 0.1, reach + 1.1, dot(d, uCoolAt) + fbm(p*0.8 + 60.)*0.85);
  float dw = inWarm*smoothstep(-0.12, 0.42, broad*0.7 + fine*0.75 + 0.1);
  float dc = inCool*smoothstep(-0.1, 0.4, fbm(p*1.1 + 90.)*0.7 + fine*0.75 + 0.08);
  float lw = length(uWarm), lc = length(uCool);
  vec3 warm = mix(uWarm*vec3(0.32, 0.36, 1.25)*0.55, uWarm, smoothstep(0.1, 0.55, dw));
  warm = mix(warm, vec3(1.25, 0.62, 0.5)*lw*1.5, smoothstep(0.55, 1., dw)*0.8);
  vec3 cool = mix(uCool*vec3(0.5, 0.42, 1.3)*0.5, uCool, smoothstep(0.1, 0.6, dc));
  cool = mix(cool, vec3(0.75, 1.15, 1.)*lc*1.3, smoothstep(0.6, 1., dc)*0.7);
  col += warm*dw*(0.55 + 0.9*thread) + cool*dc*(0.5 + 0.9*thread);
  col += vec3(0.5, 0.25, 0.95)*lw*0.5*dw*dc;
  col += (uWarm*inWarm + uCool*inCool)*pow(thread, 3.)*0.9;
  float hd = acos(clamp(dot(d, uHeart), -1., 1.));
  col += vec3(1.3, 0.72, 0.62)*lw*(exp(-hd*hd*9.)*0.9*(0.35 + dw) + exp(-hd*hd*60.)*0.8);
  float lane = smoothstep(0.02, 0.36, dusty)*smoothstep(0.1, 0.5, inWarm + inCool);
  col = col*(1. - 0.86*lane) + uThin*0.35*lane;
  gl_FragColor = vec4(max(col, 0.), 1.);
}`;

const v3 = (): { value: Vector3 } => ({ value: new Vector3() });
const U = {
  uTime: { value: 0 }, uStars: { value: 0 }, uLighting: { value: 0 },
  tDeep: { value: null as Texture | null }, uStar: v3(), uStarAt: v3(),
};

export const Sky = {
  dome: null as unknown as Mesh,
  sun: null as unknown as DirectionalLight,
  hemi: null as unknown as HemisphereLight,
  rim: null as unknown as DirectionalLight,
  sunDir: new Vector3(0, 1, 0),
  mirror: null as Texture | null,
  gas: null as WebGLCubeRenderTarget | null,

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

  set(k: SkyLook): void {
    this.sunDir.set(...k.sun).normalize();
    U.uStars.value = k.stars;
    this.gas?.dispose(); this.gas = null;
    U.tDeep.value = null;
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
    U.tDeep.value = this.gas.texture; U.uStar.value.set(...g.star);
    U.uStarAt.value.set(...(g.starAt ?? k.sun)).normalize();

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
