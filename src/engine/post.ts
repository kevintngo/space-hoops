import {
  BufferAttribute, BufferGeometry, DepthTexture, type DirectionalLight, HalfFloatType, LinearFilter, LinearSRGBColorSpace, Matrix4, Mesh, NearestFilter, NoToneMapping, OrthographicCamera, PCFShadowMap,
  PerspectiveCamera, RGBAFormat, Scene, ShaderMaterial, UnsignedByteType, UnsignedIntType, Vector2, Vector3, Vector4, WebGLRenderer, WebGLRenderTarget, type IUniform, type Texture,
} from 'three';
import { HAND, LITE } from '../core/device';
import { Look } from './look';

export const scene = new Scene();
export const camera = new PerspectiveCamera(42, 16 / 9, 0.15, 400);
export let renderer: WebGLRenderer;

const fsGeom = new BufferGeometry();
fsGeom.setAttribute('position', new BufferAttribute(new Float32Array([-1, -1, 0, 3, -1, 0, -1, 3, 0]), 3));
fsGeom.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 2, 0, 0, 2]), 2));
const fsScene = new Scene(), fsCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
const fsMesh = new Mesh(fsGeom, undefined as unknown as ShaderMaterial);
fsMesh.frustumCulled = false;
fsScene.add(fsMesh);
const PASS_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }';
const fsMat = (frag: string, uniforms: Record<string, IUniform>): ShaderMaterial =>
  new ShaderMaterial({ vertexShader: PASS_VS, fragmentShader: frag, uniforms, depthTest: false, depthWrite: false });

const DEPTH =  `
uniform sampler2D tDepth; uniform vec2 uNearFar; uniform vec2 uTan;
vec2 depthUv(vec2 uv){ vec2 s = vec2(textureSize(tDepth, 0)); return (floor(uv*s) + 0.5)/s; }
float viewZ(vec2 uv){ float d = texture2D(tDepth, depthUv(uv)).x; return (uNearFar.x*uNearFar.y)/((uNearFar.y - uNearFar.x)*d - uNearFar.y); }
vec3 viewPos(vec2 uv){ uv = depthUv(uv); float z = viewZ(uv); return vec3((uv*2. - 1.)*uTan*-z, z); }
`;

const AOU = { tDepth: { value: null as Texture | null }, uNearFar: { value: new Vector2(0.15, 400) }, uTan: { value: new Vector2(1, 1) }, uPx: { value: new Vector2() }, uRadius: { value: 0.55 }, uFrame: { value: 0 } };
const AO_FS =  `precision highp float; varying vec2 vUv; uniform vec2 uPx; uniform float uRadius; uniform float uFrame;
${DEPTH}
#define N 12
float ign(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main(){
  vec3 p = viewPos(vUv);
  if (p.z < -180.) { gl_FragColor = vec4(1., p.z, 0., 1.); return; }
  vec3 px = viewPos(vUv + vec2(uPx.x, 0.)), nx = viewPos(vUv - vec2(uPx.x, 0.)), py = viewPos(vUv + vec2(0., uPx.y)), ny = viewPos(vUv - vec2(0., uPx.y));
  vec3 dx = abs(px.z - p.z) < abs(p.z - nx.z) ? px - p : p - nx, dy = abs(py.z - p.z) < abs(p.z - ny.z) ? py - p : p - ny;
  vec3 n = normalize(cross(dx, dy));
  float a = ign(gl_FragCoord.xy)*6.2831853, occ = 0.;
  float rpx = uRadius/(-p.z*uTan.y)*0.5;
  for (int i = 0; i < N; i++) {
    float t = (float(i) + 0.5)/float(N), r = sqrt(t)*rpx, th = a + float(i)*2.39996;
    vec2 uv = vUv + vec2(cos(th), sin(th)*uTan.x/uTan.y)*r;
    vec3 d = viewPos(uv) - p; float l = length(d);
    occ += max(0., dot(n, d)/max(l, 1e-4) - 0.06)*smoothstep(uRadius*1.4, uRadius*0.3, l);
  }
  gl_FragColor = vec4(clamp(1. - occ/float(N)*1.9, 0., 1.), p.z, 0., 1.);
}`;
const BLURU = { tAO: { value: null as Texture | null }, uDir: { value: new Vector2() } };
const BLUR_FS =  `precision highp float; varying vec2 vUv; uniform sampler2D tAO; uniform vec2 uDir;
void main(){
  vec2 c = texture2D(tAO, vUv).xy; float s = c.x*1.5, w = 1.5;
  for (int i = 1; i <= 4; i++) { for (int k = -1; k <= 1; k += 2) {
    vec2 t = texture2D(tAO, vUv + uDir*float(i*k)).xy;
    float g = exp(-float(i*i)*0.09)*max(0., 1. - abs(t.y - c.y)/(0.04*abs(c.y) + 0.02));
    s += t.x*g; w += g; } }
  gl_FragColor = vec4(s/w, c.y, 0., 1.);
}`;

export interface Air {
  light: DirectionalLight;
  density: number; colour: [number, number, number];
  lo: Vector3; hi: Vector3;
  forward?: number;
  uneven?: number;
}
const AIRU = {
  tDepth: { value: null as Texture | null }, uNearFar: { value: new Vector2(0.15, 400) }, uTan: { value: new Vector2(1, 1) },
  tShadow: { value: null as Texture | null }, uShadow: { value: new Matrix4() }, uBias: { value: 0 }, uShade: { value: 1 },
  uEye: { value: new Matrix4() }, uLo: { value: new Vector3() }, uHi: { value: new Vector3() },
  uToLight: { value: new Vector3() }, uLight: { value: new Vector3() }, uForward: { value: 0.6 }, uUneven: { value: 0 }, uTime: { value: 0 },
};
const AIR_FS =  `precision highp float; precision highp sampler2DShadow; varying vec2 vUv;
uniform sampler2DShadow tShadow; uniform mat4 uShadow, uEye; uniform float uBias, uShade, uForward, uUneven, uTime; uniform vec3 uLo, uHi, uToLight, uLight;
${DEPTH}
#define STEPS 20
float ign(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(0.06711056, 0.00583715)))); }
float h3(vec3 p){ p = fract(p*0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y)*p.z); }
float vnoise(vec3 p){
  vec3 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f);
  return mix(mix(mix(h3(i), h3(i + vec3(1., 0., 0.)), f.x), mix(h3(i + vec3(0., 1., 0.)), h3(i + vec3(1., 1., 0.)), f.x), f.y),
             mix(mix(h3(i + vec3(0., 0., 1.)), h3(i + vec3(1., 0., 1.)), f.x), mix(h3(i + vec3(0., 1., 1.)), h3(i + vec3(1., 1., 1.)), f.x), f.y), f.z);
}
float thick(vec3 p){
  vec3 drift = vec3(0.13, 0.04, 0.09)*uTime;
  float n = vnoise(p*0.28 + drift)*0.6 + vnoise(p*0.83 - drift*1.6)*0.4;
  return mix(1., smoothstep(0.3, 0.7, n)*2., uUneven);
}
void main(){
  float zv = viewZ(vUv);
  vec3 eye = (uEye*vec4(0., 0., 0., 1.)).xyz, at = (uEye*vec4(viewPos(vUv), 1.)).xyz;
  vec3 d = at - eye; float far = length(d); d /= far;
  vec3 inv = vec3(d.x < 0. ? -1. : 1., d.y < 0. ? -1. : 1., d.z < 0. ? -1. : 1.)/max(abs(d), vec3(1e-6));
  vec3 ta = (uLo - eye)*inv, tb = (uHi - eye)*inv, tn = min(ta, tb), tf = max(ta, tb);
  float t0 = max(max(max(tn.x, tn.y), tn.z), 0.), t1 = min(min(min(tf.x, tf.y), tf.z), far);
  if (t1 <= t0) { gl_FragColor = vec4(0., 0., 0., zv); return; }
  float g = clamp(uForward, 0., 0.95), c = dot(d, uToLight), q = 1. + g*g - 2.*g*c;
  float phase = 0.0795775*(1. - g*g)/(q*sqrt(q));
  float dt = (t1 - t0)/float(STEPS), j = ign(gl_FragCoord.xy);
  vec3 s0 = (uShadow*vec4(eye + d*(t0 + j*dt), 1.)).xyz, ds = (uShadow*vec4(d*dt, 0.)).xyz;
  vec3 w0 = eye + d*(t0 + j*dt), dw = d*dt;
  float sum = 0.;
  for (int i = 0; i < STEPS; i++) {
    vec3 s = s0 + ds*float(i);
    float lit = 1.;
    if (all(greaterThanEqual(s, vec3(0.))) && all(lessThanEqual(s, vec3(1.)))) lit = mix(1., texture(tShadow, vec3(s.xy, s.z + uBias)), uShade);
    if (lit > 0.) sum += lit*(uUneven > 0. ? thick(w0 + dw*float(i)) : 1.);
  }
  gl_FragColor = vec4(uLight*(sum*dt*phase), zv);
}`;
const AIRBLURU = { tAir: { value: null as Texture | null }, uDir: { value: new Vector2() } };
const AIRBLUR_FS =  `precision highp float; varying vec2 vUv; uniform sampler2D tAir; uniform vec2 uDir;
void main(){
  vec4 c = texture2D(tAir, vUv); vec3 s = c.rgb; float w = 1., tol = 0.03*abs(c.a) + 0.03;
  for (int i = 1; i <= 4; i++) { for (int k = -1; k <= 1; k += 2) {
    vec4 t = texture2D(tAir, vUv + uDir*float(i*k));
    float g = exp(-float(i*i)*0.11)*max(0., 1. - abs(t.a - c.a)/tol);
    s += t.rgb*g; w += g; } }
  gl_FragColor = vec4(s/w, c.a);
}`;
const AIRADDU = {
  tScene: { value: null as Texture | null }, tAir: { value: null as Texture | null }, uAirRes: { value: new Vector2() },
  tDepth: { value: null as Texture | null }, uNearFar: { value: new Vector2(0.15, 400) }, uTan: { value: new Vector2(1, 1) },
};
const AIRADD_FS =  `precision highp float; varying vec2 vUv; uniform sampler2D tScene, tAir; uniform vec2 uAirRes;
${DEPTH}
void main(){
  float z = viewZ(vUv), tol = 0.03*abs(z) + 0.03;
  vec2 f = vUv*uAirRes - 0.5, b = floor(f), fr = f - b;
  vec3 s = vec3(0.); float w = 0., best = 1e9; vec3 near = vec3(0.);
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(float(i - (i/2)*2), float(i/2));
    vec4 t = texture2D(tAir, (b + o + 0.5)/uAirRes);
    float dz = abs(t.a - z), bw = (o.x > 0.5 ? fr.x : 1. - fr.x)*(o.y > 0.5 ? fr.y : 1. - fr.y);
    float g = bw*max(0., 1. - dz/tol) + 1e-5*bw;
    s += t.rgb*g; w += g;
    if (dz < best) { best = dz; near = t.rgb; }
  }
  vec3 a = w > 1e-3 ? s/w : near;
  gl_FragColor = vec4(texture2D(tScene, vUv).rgb + a, 1.);
}`;

const PYRU = { tSrc: { value: null as Texture | null }, uPx: { value: new Vector2() }, uAdd: { value: null as Texture | null }, uMix: { value: 0.5 }, uThresh: { value: new Vector2() } };
const DOWN_FS =  `precision highp float; varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uPx, uThresh;
void main(){
  vec3 a = texture2D(tSrc, vUv + uPx*vec2(-2., 2.)).rgb, b = texture2D(tSrc, vUv + uPx*vec2(0., 2.)).rgb, c = texture2D(tSrc, vUv + uPx*vec2(2., 2.)).rgb;
  vec3 d = texture2D(tSrc, vUv + uPx*vec2(-2., 0.)).rgb, e = texture2D(tSrc, vUv).rgb, f = texture2D(tSrc, vUv + uPx*vec2(2., 0.)).rgb;
  vec3 g = texture2D(tSrc, vUv + uPx*vec2(-2., -2.)).rgb, h = texture2D(tSrc, vUv + uPx*vec2(0., -2.)).rgb, i = texture2D(tSrc, vUv + uPx*vec2(2., -2.)).rgb;
  vec3 j = texture2D(tSrc, vUv + uPx*vec2(-1., 1.)).rgb, k = texture2D(tSrc, vUv + uPx*vec2(1., 1.)).rgb, l = texture2D(tSrc, vUv + uPx*vec2(-1., -1.)).rgb, m = texture2D(tSrc, vUv + uPx*vec2(1., -1.)).rgb;
  vec3 o = e*0.125 + (a + c + g + i)*0.03125 + (b + d + f + h)*0.0625 + (j + k + l + m)*0.125;
  if (uThresh.x > 0.) {
    float br = max(o.r, max(o.g, o.b)), s = clamp(br - uThresh.x + uThresh.y, 0., 2.*uThresh.y);
    o *= max(s*s/(4.*uThresh.y + 1e-4), br - uThresh.x)/max(br, 1e-4);
  }
  gl_FragColor = vec4(min(o, vec3(24.)), 1.);
}`;
const UP_FS =  `precision highp float; varying vec2 vUv; uniform sampler2D tSrc; uniform sampler2D uAdd; uniform vec2 uPx, uThresh; uniform float uMix;
void main(){
  vec3 ad = texture2D(uAdd, vUv).rgb;
  if (uThresh.x > 0.) {
    float br = max(ad.r, max(ad.g, ad.b)), k = clamp(br - uThresh.x + uThresh.y, 0., 2.*uThresh.y);
    ad *= max(k*k/(4.*uThresh.y + 1e-4), br - uThresh.x)/max(br, 1e-4);
  }
  vec3 s = texture2D(tSrc, vUv).rgb*4.;
  s += (texture2D(tSrc, vUv + uPx*vec2(1., 0.)).rgb + texture2D(tSrc, vUv - uPx*vec2(1., 0.)).rgb + texture2D(tSrc, vUv + uPx*vec2(0., 1.)).rgb + texture2D(tSrc, vUv - uPx*vec2(0., 1.)).rgb)*2.;
  s += texture2D(tSrc, vUv + uPx).rgb + texture2D(tSrc, vUv - uPx).rgb + texture2D(tSrc, vUv + uPx*vec2(1., -1.)).rgb + texture2D(tSrc, vUv + uPx*vec2(-1., 1.)).rgb;
  gl_FragColor = vec4(mix(ad, s/16., uMix), 1.);
}`;

export const GRADE = {
  tScene: { value: null as Texture | null }, tAO: { value: null as Texture | null }, tBloom: { value: null as Texture | null }, tSoft: { value: null as Texture | null }, tSofter: { value: null as Texture | null },
  tDepth: { value: null as Texture | null }, uNearFar: { value: new Vector2(0.15, 400) }, uTan: { value: new Vector2(1, 1) },
  uAORes: { value: new Vector2() },
  uExposure: { value: 1.0 }, uBloom: { value: 0.085 }, uAO: { value: 0.85 }, uTime: { value: 0 }, uVignette: { value: 0.32 },
  uFocus: { value: new Vector2(9, 26) }, uSoft: { value: 0.85 }, uRes: { value: new Vector2() },
  uFlash: { value: new Vector3() },
  uBloomAdd: { value: 0 },
  uRecede: { value: new Vector2() }, uPlayLo: { value: new Vector3() }, uPlayHi: { value: new Vector3() }, uOutZ: { value: -1e4 },
  uEyeW: { value: new Matrix4() },
  uPlay: { value: new Vector3() },
  uSharp: { value: 0 },
  uTone: { value: new Vector4(1.33, 0.4, 0.55, 0.5) },
};
const GRADE_FS =  `precision highp float; varying vec2 vUv;
uniform sampler2D tScene, tAO, tBloom, tSoft, tSofter; uniform float uExposure, uBloom, uAO, uTime, uVignette, uSoft; uniform vec2 uFocus, uRes, uAORes; uniform vec3 uFlash;
uniform float uBloomAdd, uOutZ, uSharp; uniform vec2 uRecede; uniform vec3 uPlayLo, uPlayHi, uPlay; uniform mat4 uEyeW; uniform vec4 uTone;
${DEPTH}
float shadeAt(vec2 uv, float z){
  float tol = 0.04*abs(z) + 0.02;
  vec2 f = uv*uAORes - 0.5, b = floor(f), fr = f - b;
  float s = 0., w = 0., best = 1e9, near = 1.;
  for (int i = 0; i < 4; i++) {
    vec2 o = vec2(float(i - (i/2)*2), float(i/2));
    vec2 t = texture2D(tAO, (b + o + 0.5)/uAORes).xy;
    float dz = abs(t.y - z), bw = (o.x > 0.5 ? fr.x : 1. - fr.x)*(o.y > 0.5 ? fr.y : 1. - fr.y);
    float g = bw*max(0., 1. - dz/tol) + 1e-5*bw;
    s += t.x*g; w += g;
    if (dz < best) { best = dz; near = t.x; }
  }
  return w > 1e-3 ? s/w : near;
}
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx)*0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
vec3 film(vec3 x){
  const float P = 1., a = 1., m = 0.22, b = 0.; float l = uTone.y, c = uTone.x;
  float l0 = ((P - m)*l)/a, S0 = m + l0, S1 = m + a*l0, C2 = (a*P)/(P - S1), CP = -C2/P;
  vec3 w0 = 1. - smoothstep(0., m, x), w2 = step(m + l0, x), w1 = 1. - w0 - w2;
  vec3 T = m*pow(x/m, vec3(c)) + b, L = m + a*(x - m), S = P - (P - S1)*exp(CP*(x - S0));
  return T*w0 + L*w1 + S*w2;
}
void main(){
  vec3 col = texture2D(tScene, vUv).rgb;
  float vz = viewZ(vUv), z = -vz;
  if (uSharp > 0.) {
    vec2 px = 1./uRes;
    vec3 nb = (texture2D(tScene, vUv + vec2(px.x, 0.)).rgb + texture2D(tScene, vUv - vec2(px.x, 0.)).rgb + texture2D(tScene, vUv + vec2(0., px.y)).rgb + texture2D(tScene, vUv - vec2(0., px.y)).rgb)*0.25;
    float L = dot(col, vec3(0.2126, 0.7152, 0.0722)), La = dot(nb, vec3(0.2126, 0.7152, 0.0722));
    col *= 1. + uSharp*clamp((L - La)/(L + La + 0.02), -0.33, 0.33);
  }
  float far = smoothstep(uFocus.x + uFocus.y*0.25, uFocus.x + uFocus.y, z)*uSoft;
  vec3 soft = mix(texture2D(tSoft, vUv).rgb, texture2D(tSofter, vUv).rgb, smoothstep(0.45, 1., far));
  col = mix(col, soft, smoothstep(0., 0.45, far));
  float ao = mix(1., shadeAt(vUv, vz), uAO);
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col *= mix(ao, 1., smoothstep(0.6, 2.4, lum)*0.6);
  if (uRecede.x > 0. && z < 180.) {
    vec3 w = (uEyeW*vec4(viewPos(vUv), 1.)).xyz;
    if (w.z > uOutZ) {
      vec3 o = max(uPlayLo - w, 0.) + max(w - uPlayHi, 0.);
      float k = smoothstep(0., uRecede.y, length(o))*uRecede.x, l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(col, mix(vec3(l), col, 0.6)*vec3(0.6, 0.63, 0.68), k);
    }
  }
  vec3 bl = texture2D(tBloom, vUv).rgb;
  col = uBloomAdd > 0. ? col + bl*uBloomAdd : mix(col, bl, uBloom);
  col *= uExposure;
  vec2 q = vUv - 0.5; q.x *= mix(1., uRes.x/uRes.y, 0.5);
  col *= 1. - uVignette*smoothstep(0.35, 1.05, length(q)*1.35);
  if (uPlay.z > 0.) { vec2 pq = (vUv - uPlay.xy)*vec2(uRes.x/uRes.y, 1.); col *= 1. - uPlay.z*smoothstep(0.22, 0.95, length(pq)); }
  col += uFlash*0.18;
  col = film(col);
  float l2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(col, col*vec3(0.94, 0.95, 1.08), (1. - smoothstep(0., 0.42, l2))*uTone.z);
  col = mix(col, col*vec3(1.05, 1.0, 0.93), smoothstep(0.45, 1., l2)*uTone.w);
  col = mix(vec3(l2), col, 1.1);
  col = pow(max(col, 0.), vec3(1./2.2));
  float g = hash(gl_FragCoord.xy + fract(uTime)*91.7) - 0.5;
  col += g*(0.022 + 0.016*(1. - abs(l2*2. - 1.)));
  gl_FragColor = vec4(col, 1.);
}`;

const matAO = fsMat(AO_FS, AOU), matBlur = fsMat(BLUR_FS, BLURU), matDown = fsMat(DOWN_FS, PYRU), matUp = fsMat(UP_FS, PYRU), matGrade = fsMat(GRADE_FS, GRADE);
const matAir = fsMat(AIR_FS, AIRU), matAirBlur = fsMat(AIRBLUR_FS, AIRBLURU), matAirAdd = fsMat(AIRADD_FS, AIRADDU);
const _a = new Vector3(), _b = new Vector3();
const PYR_N = 6;

function rt(w: number, h: number, hdr: boolean, o: { depth?: boolean; samples?: number } = {}): WebGLRenderTarget {
  const t = new WebGLRenderTarget(w, h, {
    type: hdr ? HalfFloatType : UnsignedByteType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter,
    depthBuffer: !!o.depth, stencilBuffer: false, generateMipmaps: false, colorSpace: LinearSRGBColorSpace, samples: o.samples ?? 0,
  });
  if (o.depth) { t.depthTexture = new DepthTexture(w, h, UnsignedIntType); t.depthTexture.minFilter = t.depthTexture.magFilter = NearestFilter; }
  return t;
}

const LEVELS = LITE ? [0.55, 0.9, 1.3] : [1.2, 2.1, 3.4, 5.0];
export const Q = { level: LITE ? 1 : 2, slow: 0, fast: 0, cool: 3, shadow: LITE ? 2048 : 4096 };
const DPR_MAX = HAND ? 2 : 2.5;
const _inv = new Matrix4();

export const Post = {
  canvas: null as unknown as HTMLCanvasElement,
  scene: null as unknown as WebGLRenderTarget,
  ao: [] as WebGLRenderTarget[],
  down: [] as WebGLRenderTarget[],
  up: [] as WebGLRenderTarget[],
  airs: [] as WebGLRenderTarget[],
  lit: null as WebGLRenderTarget | null,
  air: null as Air | null,
  w: 0, h: 0, frame: 0,
  before: null as (() => void) | null,

  init(canvas: HTMLCanvasElement): boolean {
    this.canvas = canvas;
    try {
      renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    } catch { return false; }
    if (!renderer.capabilities.isWebGL2) return false;
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = LinearSRGBColorSpace;
    renderer.toneMapping = NoToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.setClearColor(0x000000, 1);
    renderer.transmissionResolutionScale = 0.5;
    renderer.info.autoReset = false;
    this.resize();
    return true;
  },
  resize(): void {
    const dpr = Math.min(window.devicePixelRatio || 1, DPR_MAX);
    const cw = Math.max(320, window.innerWidth) * dpr, ch = Math.max(200, window.innerHeight) * dpr;
    const k = Math.min(1, Math.sqrt((LEVELS[Q.level] * 1e6) / (cw * ch)));
    const w = Math.max(2, Math.round((cw * k) / 2) * 2), h = Math.max(2, Math.round((ch * k) / 2) * 2);
    renderer.setSize(Math.round(cw), Math.round(ch), false);
    if (w === this.w && h === this.h) return;
    this.w = w; this.h = h;
    for (const t of [this.scene, ...this.ao, ...this.down, ...this.up, ...this.airs, this.lit]) { t?.depthTexture?.dispose(); t?.dispose(); }
    this.airs = []; this.lit = null;
    this.scene = rt(w, h, true, { depth: true, samples: 4 });
    this.ao = [rt(w >> 1, h >> 1, true), rt(w >> 1, h >> 1, true)];
    for (const t of this.ao) t.texture.minFilter = t.texture.magFilter = LinearFilter;
    this.down = []; this.up = [];
    for (let i = 0, pw = w, ph = h; i < PYR_N; i++) { pw = Math.max(2, pw >> 1); ph = Math.max(2, ph >> 1); this.down.push(rt(pw, ph, true)); this.up.push(rt(pw, ph, true)); }
    camera.aspect = w / h; camera.updateProjectionMatrix();
    GRADE.uRes.value.set(w, h); GRADE.uAORes.value.set(w >> 1, h >> 1);
    if (this.air && !LITE) this.airMake();
  },
  airMake(): void {
    if (this.lit) return;
    this.airs = [rt(this.w >> 1, this.h >> 1, true), rt(this.w >> 1, this.h >> 1, true)];
    this.lit = rt(this.w, this.h, true);
  },
  pace(dt: number): void {
    Q.cool -= dt;
    if (Q.cool > 0) return;
    if (dt > 1 / 45) Q.slow += dt; else Q.slow = Math.max(0, Q.slow - dt * 0.5);
    if (dt < 1 / 58) Q.fast += dt; else Q.fast = 0;
    if (Q.slow > 1.2 && Q.level > 0) { Q.level--; Q.slow = 0; Q.fast = 0; Q.cool = 2; this.resize(); }
    else if (Q.fast > 14 && Q.level < LEVELS.length - 1 && !Q.slow) { Q.level++; Q.fast = 0; Q.cool = 4; this.resize(); }
  },
  pass(mat: ShaderMaterial, target: WebGLRenderTarget | null): void {
    fsMesh.material = mat;
    renderer.setRenderTarget(target);
    renderer.render(fsScene, fsCam);
  },
  render(time: number): void {
    renderer.info.reset();
    this.frame++;
    this.before?.();
    renderer.setRenderTarget(this.scene);
    renderer.clear();
    renderer.render(scene, camera);

    const ty = Math.tan((camera.fov * Math.PI) / 360), tx = ty * camera.aspect;
    for (const u of [AOU, GRADE]) { u.tDepth.value = this.scene.depthTexture; u.uNearFar.value.set(camera.near, camera.far); u.uTan.value.set(tx, ty); }
    void _inv;
    AOU.uPx.value.set(2 / this.w, 2 / this.h); AOU.uFrame.value = this.frame;
    this.pass(matAO, this.ao[0]);
    BLURU.tAO.value = this.ao[0].texture; BLURU.uDir.value.set(2 / this.w, 0); this.pass(matBlur, this.ao[1]);
    BLURU.tAO.value = this.ao[1].texture; BLURU.uDir.value.set(0, 2 / this.h); this.pass(matBlur, this.ao[0]);

    let pic: Texture = this.scene.texture;
    const air = LITE ? null : this.air, sm = air?.light.shadow.map;
    if (air && sm?.depthTexture) {
      this.airMake();
      const L = air.light, U = AIRU, aw = this.w >> 1, ah = this.h >> 1;
      for (const u of [AIRU, AIRADDU]) { u.tDepth.value = this.scene.depthTexture; u.uNearFar.value.set(camera.near, camera.far); u.uTan.value.set(tx, ty); }
      U.tShadow.value = sm.depthTexture; U.uShadow.value.copy(L.shadow.matrix);
      U.uBias.value = renderer.state.buffers.depth.getReversed() ? -L.shadow.bias : L.shadow.bias; U.uShade.value = L.shadow.intensity;
      U.uEye.value.copy(camera.matrixWorld);
      U.uLo.value.copy(air.lo); U.uHi.value.copy(air.hi);
      U.uToLight.value.copy(_a.setFromMatrixPosition(L.matrixWorld).sub(_b.setFromMatrixPosition(L.target.matrixWorld)).normalize());
      const k = air.density * L.intensity;
      U.uLight.value.set(air.colour[0] * L.color.r * k, air.colour[1] * L.color.g * k, air.colour[2] * L.color.b * k);
      U.uForward.value = air.forward ?? 0.6; U.uUneven.value = air.uneven ?? 0; U.uTime.value = time;
      this.pass(matAir, this.airs[0]);
      AIRBLURU.tAir.value = this.airs[0].texture; AIRBLURU.uDir.value.set(1 / aw, 0); this.pass(matAirBlur, this.airs[1]);
      AIRBLURU.tAir.value = this.airs[1].texture; AIRBLURU.uDir.value.set(0, 1 / ah); this.pass(matAirBlur, this.airs[0]);
      AIRADDU.tScene.value = this.scene.texture; AIRADDU.tAir.value = this.airs[0].texture; AIRADDU.uAirRes.value.set(aw, ah);
      this.pass(matAirAdd, this.lit);
      pic = this.lit!.texture;
    }

    let src: Texture = pic, pw = this.w, ph = this.h;
    for (let i = 0; i < PYR_N; i++) {
      PYRU.tSrc.value = src; PYRU.uPx.value.set(1 / pw, 1 / ph);
      if (i === 2 && Look.bloom) PYRU.uThresh.value.set(Look.bloomAt, Look.bloomKnee); else PYRU.uThresh.value.set(0, 0);
      this.pass(matDown, this.down[i]);
      src = this.down[i].texture; pw = this.down[i].width; ph = this.down[i].height;
    }
    let low: Texture = this.down[PYR_N - 1].texture;
    for (let i = PYR_N - 2; i >= 0; i--) {
      const t = this.down[i];
      PYRU.tSrc.value = low; PYRU.uAdd.value = t.texture; PYRU.uPx.value.set(1 / t.width, 1 / t.height); PYRU.uMix.value = 0.62;
      if (i <= 1 && Look.bloom) PYRU.uThresh.value.set(Look.bloomAt, Look.bloomKnee); else PYRU.uThresh.value.set(0, 0);
      this.pass(matUp, this.up[i]);
      low = this.up[i].texture;
    }
    GRADE.uBloomAdd.value = Look.bloom ? Look.bloomGain : 0;
    GRADE.uRecede.value.set(Look.recede ? Look.recedeBy : 0, Look.recedeFall);
    GRADE.uPlayLo.value.copy(Look.lo); GRADE.uPlayHi.value.copy(Look.hi); GRADE.uOutZ.value = Look.outZ;
    GRADE.uEyeW.value.copy(camera.matrixWorld);
    GRADE.uSharp.value = Look.sharp && !LITE ? Look.sharpBy : 0;
    if (Look.grade) GRADE.uTone.value.set(Look.toe, Look.middle, Look.cool, Look.warm); else GRADE.uTone.value.set(1.33, 0.4, 0.55, 0.5);
    if (Look.focus && Look.atOn) {
      _a.copy(Look.at).project(camera);
      const ok = _a.z < 1 && Math.abs(_a.x) < 1.4 && Math.abs(_a.y) < 1.4;
      GRADE.uPlay.value.set(ok ? _a.x * 0.5 + 0.5 : 0.5, ok ? _a.y * 0.5 + 0.5 : 0.5, Look.focusBy);
    } else GRADE.uPlay.value.z = 0;
    GRADE.tScene.value = pic; GRADE.tAO.value = this.ao[0].texture; GRADE.tBloom.value = this.up[0].texture;
    GRADE.tSoft.value = this.down[0].texture; GRADE.tSofter.value = this.down[1].texture; GRADE.uTime.value = time;
    this.pass(matGrade, null);
  },
};
