// Renderer, render targets and the frame. The scene is drawn once into a floating-point picture with a depth map;
// from those come the shade things cast on what is near them (ambient occlusion), the glow of what is bright (bloom),
// a softening of what is far (as a lens would), and last the grade: exposure, a film curve, a little colour and grain.
import {
  BufferAttribute, BufferGeometry, DepthTexture, HalfFloatType, LinearFilter, LinearSRGBColorSpace, Matrix4, Mesh, NearestFilter, NoToneMapping, OrthographicCamera, PCFShadowMap,
  PerspectiveCamera, RGBAFormat, Scene, ShaderMaterial, UnsignedByteType, UnsignedIntType, Vector2, Vector3, WebGLRenderer, WebGLRenderTarget, type IUniform, type Texture,
} from 'three';
import { HAND, LITE } from '../core/device';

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

const DEPTH = /* glsl */ `
uniform sampler2D tDepth; uniform vec2 uNearFar; uniform vec2 uTan;
float viewZ(vec2 uv){ float d = texture2D(tDepth, uv).x; return (uNearFar.x*uNearFar.y)/((uNearFar.y - uNearFar.x)*d - uNearFar.y); }
vec3 viewPos(vec2 uv){ float z = viewZ(uv); return vec3((uv*2. - 1.)*uTan*-z, z); }
`;

// ---- ambient occlusion: how much of the sky each point can see, from the depth map alone ----
const AOU = { tDepth: { value: null as Texture | null }, uNearFar: { value: new Vector2(0.15, 400) }, uTan: { value: new Vector2(1, 1) }, uPx: { value: new Vector2() }, uRadius: { value: 0.55 }, uFrame: { value: 0 } };
const AO_FS = /* glsl */ `precision highp float; varying vec2 vUv; uniform vec2 uPx; uniform float uRadius; uniform float uFrame;
${DEPTH}
#define N 12
float ign(vec2 p){ return fract(52.9829189*fract(dot(p, vec2(0.06711056, 0.00583715)))); }
void main(){
  vec3 p = viewPos(vUv);
  if (p.z < -180.) { gl_FragColor = vec4(1.); return; }
  // the surface's facing, from its neighbours in the depth map (the nearer pair either way, so an edge is not smeared)
  vec3 px = viewPos(vUv + vec2(uPx.x, 0.)), nx = viewPos(vUv - vec2(uPx.x, 0.)), py = viewPos(vUv + vec2(0., uPx.y)), ny = viewPos(vUv - vec2(0., uPx.y));
  vec3 dx = abs(px.z - p.z) < abs(p.z - nx.z) ? px - p : p - nx, dy = abs(py.z - p.z) < abs(p.z - ny.z) ? py - p : p - ny;
  vec3 n = normalize(cross(dx, dy));
  float a = ign(gl_FragCoord.xy)*6.2831853, occ = 0.;
  // points spiralled out on the screen about this one: each that stands above this point's own horizon hides some sky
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
const BLUR_FS = /* glsl */ `precision highp float; varying vec2 vUv; uniform sampler2D tAO; uniform vec2 uDir;
void main(){
  vec2 c = texture2D(tAO, vUv).xy; float s = c.x*2., w = 2.;
  for (int i = 1; i <= 3; i++) { for (int k = -1; k <= 1; k += 2) {
    vec2 t = texture2D(tAO, vUv + uDir*float(i*k)*1.5).xy;
    // only what lies at much the same depth is blurred together
    float g = (1. - float(i)*0.22)*max(0., 1. - abs(t.y - c.y)/(0.04*abs(c.y) + 0.02));
    s += t.x*g; w += g; } }
  gl_FragColor = vec4(s/w, c.y, 0., 1.);
}`;

// ---- bloom: the picture halved again and again, then built back up, each step a little blurred ----
const PYRU = { tSrc: { value: null as Texture | null }, uPx: { value: new Vector2() }, uAdd: { value: null as Texture | null }, uMix: { value: 0.5 } };
const DOWN_FS = /* glsl */ `precision highp float; varying vec2 vUv; uniform sampler2D tSrc; uniform vec2 uPx;
void main(){
  vec3 a = texture2D(tSrc, vUv + uPx*vec2(-2., 2.)).rgb, b = texture2D(tSrc, vUv + uPx*vec2(0., 2.)).rgb, c = texture2D(tSrc, vUv + uPx*vec2(2., 2.)).rgb;
  vec3 d = texture2D(tSrc, vUv + uPx*vec2(-2., 0.)).rgb, e = texture2D(tSrc, vUv).rgb, f = texture2D(tSrc, vUv + uPx*vec2(2., 0.)).rgb;
  vec3 g = texture2D(tSrc, vUv + uPx*vec2(-2., -2.)).rgb, h = texture2D(tSrc, vUv + uPx*vec2(0., -2.)).rgb, i = texture2D(tSrc, vUv + uPx*vec2(2., -2.)).rgb;
  vec3 j = texture2D(tSrc, vUv + uPx*vec2(-1., 1.)).rgb, k = texture2D(tSrc, vUv + uPx*vec2(1., 1.)).rgb, l = texture2D(tSrc, vUv + uPx*vec2(-1., -1.)).rgb, m = texture2D(tSrc, vUv + uPx*vec2(1., -1.)).rgb;
  vec3 o = e*0.125 + (a + c + g + i)*0.03125 + (b + d + f + h)*0.0625 + (j + k + l + m)*0.125;
  gl_FragColor = vec4(min(o, vec3(24.)), 1.);
}`;
const UP_FS = /* glsl */ `precision highp float; varying vec2 vUv; uniform sampler2D tSrc; uniform sampler2D uAdd; uniform vec2 uPx; uniform float uMix;
void main(){
  vec3 s = texture2D(tSrc, vUv).rgb*4.;
  s += (texture2D(tSrc, vUv + uPx*vec2(1., 0.)).rgb + texture2D(tSrc, vUv - uPx*vec2(1., 0.)).rgb + texture2D(tSrc, vUv + uPx*vec2(0., 1.)).rgb + texture2D(tSrc, vUv - uPx*vec2(0., 1.)).rgb)*2.;
  s += texture2D(tSrc, vUv + uPx).rgb + texture2D(tSrc, vUv - uPx).rgb + texture2D(tSrc, vUv + uPx*vec2(1., -1.)).rgb + texture2D(tSrc, vUv + uPx*vec2(-1., 1.)).rgb;
  gl_FragColor = vec4(mix(texture2D(uAdd, vUv).rgb, s/16., uMix), 1.);
}`;

// ---- the grade ----
export const GRADE = {
  tScene: { value: null as Texture | null }, tAO: { value: null as Texture | null }, tBloom: { value: null as Texture | null }, tSoft: { value: null as Texture | null }, tSofter: { value: null as Texture | null },
  tDepth: { value: null as Texture | null }, uNearFar: { value: new Vector2(0.15, 400) }, uTan: { value: new Vector2(1, 1) },
  uExposure: { value: 1.0 }, uBloom: { value: 0.085 }, uAO: { value: 0.85 }, uTime: { value: 0 }, uVignette: { value: 0.32 },
  /** how far off the lens is focused, and how far past that things begin to soften (m) */
  uFocus: { value: new Vector2(9, 26) }, uSoft: { value: 0.85 }, uRes: { value: new Vector2() },
  /** a wash laid over the whole picture for an instant (a made basket's warmth): colour and how much */
  uFlash: { value: new Vector3() },
};
const GRADE_FS = /* glsl */ `precision highp float; varying vec2 vUv;
uniform sampler2D tScene, tAO, tBloom, tSoft, tSofter; uniform float uExposure, uBloom, uAO, uTime, uVignette, uSoft; uniform vec2 uFocus, uRes; uniform vec3 uFlash;
${DEPTH}
float hash(vec2 p){ vec3 q = fract(vec3(p.xyx)*0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
// a film curve (Uchimura's): a toe, a straight middle, a long soft shoulder
vec3 film(vec3 x){
  const float P = 1., a = 1., m = 0.22, l = 0.4, c = 1.33, b = 0.;
  float l0 = ((P - m)*l)/a, S0 = m + l0, S1 = m + a*l0, C2 = (a*P)/(P - S1), CP = -C2/P;
  vec3 w0 = 1. - smoothstep(0., m, x), w2 = step(m + l0, x), w1 = 1. - w0 - w2;
  vec3 T = m*pow(x/m, vec3(c)) + b, L = m + a*(x - m), S = P - (P - S1)*exp(CP*(x - S0));
  return T*w0 + L*w1 + S*w2;
}
void main(){
  vec3 col = texture2D(tScene, vUv).rgb;
  float z = -viewZ(vUv);
  // what is far past the focus is taken from the softened pictures: a lens, and the look of a small set seen close
  float far = smoothstep(uFocus.x + uFocus.y*0.25, uFocus.x + uFocus.y, z)*uSoft;
  vec3 soft = mix(texture2D(tSoft, vUv).rgb, texture2D(tSofter, vUv).rgb, smoothstep(0.45, 1., far));
  col = mix(col, soft, smoothstep(0., 0.45, far));
  // the shade of near things darkens what the sky lights more than what the sun does: taken out of the dim end
  float ao = mix(1., texture2D(tAO, vUv).x, uAO);
  float lum = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col *= mix(ao, 1., smoothstep(0.6, 2.4, lum)*0.6);
  col = mix(col, texture2D(tBloom, vUv).rgb, uBloom);
  col *= uExposure;
  // the corners fall off, as through a lens
  vec2 q = vUv - 0.5; q.x *= mix(1., uRes.x/uRes.y, 0.5);
  col *= 1. - uVignette*smoothstep(0.35, 1.05, length(q)*1.35);
  col += uFlash*0.18;
  col = film(col);
  // the shadows a little cool and violet, the lights warm: evening
  float l2 = dot(col, vec3(0.2126, 0.7152, 0.0722));
  col = mix(col, col*vec3(0.94, 0.95, 1.08), (1. - smoothstep(0., 0.42, l2))*0.55);
  col = mix(col, col*vec3(1.05, 1.0, 0.93), smoothstep(0.45, 1., l2)*0.5);
  col = mix(vec3(l2), col, 1.1);
  col = pow(max(col, 0.), vec3(1./2.2));
  // grain, finest in the middle tones; it also breaks up banding in the sky
  float g = hash(gl_FragCoord.xy + fract(uTime)*91.7) - 0.5;
  col += g*(0.022 + 0.016*(1. - abs(l2*2. - 1.)));
  gl_FragColor = vec4(col, 1.);
}`;

const matAO = fsMat(AO_FS, AOU), matBlur = fsMat(BLUR_FS, BLURU), matDown = fsMat(DOWN_FS, PYRU), matUp = fsMat(UP_FS, PYRU), matGrade = fsMat(GRADE_FS, GRADE);
const PYR_N = 6;

function rt(w: number, h: number, hdr: boolean, o: { depth?: boolean; samples?: number } = {}): WebGLRenderTarget {
  const t = new WebGLRenderTarget(w, h, {
    type: hdr ? HalfFloatType : UnsignedByteType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter,
    depthBuffer: !!o.depth, stencilBuffer: false, generateMipmaps: false, colorSpace: LinearSRGBColorSpace, samples: o.samples ?? 0,
  });
  if (o.depth) { t.depthTexture = new DepthTexture(w, h, UnsignedIntType); t.depthTexture.minFilter = t.depthTexture.magFilter = NearestFilter; }
  return t;
}

// how many million pixels the scene is drawn at, by how hard the machine finds it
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
  w: 0, h: 0, frame: 0,

  init(canvas: HTMLCanvasElement): boolean {
    this.canvas = canvas;
    try {
      renderer = new WebGLRenderer({ canvas, antialias: false, alpha: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    } catch { return false; }
    if (!renderer.capabilities.isWebGL2) return false;
    renderer.setPixelRatio(1);
    renderer.outputColorSpace = LinearSRGBColorSpace;      // the grade does its own film curve and gamma
    renderer.toneMapping = NoToneMapping;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = PCFShadowMap;
    renderer.setClearColor(0x000000, 1);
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
    for (const t of [this.scene, ...this.ao, ...this.down, ...this.up]) { t?.depthTexture?.dispose(); t?.dispose(); }
    this.scene = rt(w, h, true, { depth: true, samples: 4 });
    this.ao = [rt(w >> 1, h >> 1, false), rt(w >> 1, h >> 1, false)];
    for (const t of this.ao) t.texture.minFilter = t.texture.magFilter = LinearFilter;
    this.down = []; this.up = [];
    for (let i = 0, pw = w, ph = h; i < PYR_N; i++) { pw = Math.max(2, pw >> 1); ph = Math.max(2, ph >> 1); this.down.push(rt(pw, ph, true)); this.up.push(rt(pw, ph, true)); }
    camera.aspect = w / h; camera.updateProjectionMatrix();
    GRADE.uRes.value.set(w, h);
  },
  /** The picture is drawn smaller when frames come late, and larger again when there is time to spare. */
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
    renderer.setRenderTarget(this.scene);
    renderer.clear();
    renderer.render(scene, camera);

    const ty = Math.tan((camera.fov * Math.PI) / 360), tx = ty * camera.aspect;
    for (const u of [AOU, GRADE]) { u.tDepth.value = this.scene.depthTexture; u.uNearFar.value.set(camera.near, camera.far); u.uTan.value.set(tx, ty); }
    void _inv;
    // ambient occlusion at half size, then smoothed across and down
    AOU.uPx.value.set(2 / this.w, 2 / this.h); AOU.uFrame.value = this.frame;
    this.pass(matAO, this.ao[0]);
    BLURU.tAO.value = this.ao[0].texture; BLURU.uDir.value.set(2 / this.w, 0); this.pass(matBlur, this.ao[1]);
    BLURU.tAO.value = this.ao[1].texture; BLURU.uDir.value.set(0, 2 / this.h); this.pass(matBlur, this.ao[0]);

    // the pyramid down ...
    let src: Texture = this.scene.texture, pw = this.w, ph = this.h;
    for (let i = 0; i < PYR_N; i++) {
      PYRU.tSrc.value = src; PYRU.uPx.value.set(1 / pw, 1 / ph);
      this.pass(matDown, this.down[i]);
      src = this.down[i].texture; pw = this.down[i].width; ph = this.down[i].height;
    }
    // ... and back up
    let low: Texture = this.down[PYR_N - 1].texture;
    for (let i = PYR_N - 2; i >= 0; i--) {
      const t = this.down[i];
      PYRU.tSrc.value = low; PYRU.uAdd.value = t.texture; PYRU.uPx.value.set(1 / t.width, 1 / t.height); PYRU.uMix.value = 0.62;
      this.pass(matUp, this.up[i]);
      low = this.up[i].texture;
    }
    GRADE.tScene.value = this.scene.texture; GRADE.tAO.value = this.ao[0].texture; GRADE.tBloom.value = this.up[0].texture;
    GRADE.tSoft.value = this.down[0].texture; GRADE.tSofter.value = this.down[1].texture; GRADE.uTime.value = time;
    this.pass(matGrade, null);
  },
};
