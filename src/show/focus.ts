import {
  Color, FramebufferTexture, HalfFloatType, LinearFilter, Mesh, MeshBasicMaterial, OrthographicCamera, PlaneGeometry, RGBAFormat, Scene,
  ShaderMaterial, Vector2, WebGLRenderTarget, type Object3D, type Texture,
} from 'three';
import { camera, renderer, scene } from '../engine/post';

/** How soft the hall goes behind the words, at full strength: blur in pixels at 1080p, how much darker (0..1), how much
 *  of its colour is taken out (0..1). The owner's two dials are BLUR and DIM. */
export const BLUR = 14;
export const DIM = 0.6;
export const GREY = 0.35;
/** seconds to ease from sharp to soft, or back */
export const EASE = 0.4;

const LAYER = 7;
const VS = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;
const DOWN = /* glsl */ `uniform sampler2D tSrc; uniform vec2 uTexel; varying vec2 vUv;
void main(){
  vec3 c = texture2D(tSrc, vUv + uTexel*vec2(-1., -1.)).rgb + texture2D(tSrc, vUv + uTexel*vec2(1., -1.)).rgb
         + texture2D(tSrc, vUv + uTexel*vec2(-1., 1.)).rgb + texture2D(tSrc, vUv + uTexel*vec2(1., 1.)).rgb;
  gl_FragColor = vec4(c*0.25, 1.);
}`;
const BLUR_FS = /* glsl */ `uniform sampler2D tSrc; uniform vec2 uStep; varying vec2 vUv;
void main(){
  vec3 c = vec3(0.); float w = 0.;
  for (int i = -6; i <= 6; i++) { float f = float(i); float k = exp(-f*f/18.); c += texture2D(tSrc, vUv + uStep*f).rgb*k; w += k; }
  gl_FragColor = vec4(c/w, 1.);
}`;
const MIX = /* glsl */ `uniform sampler2D tSharp, tSoft, tMask; uniform float uK, uDim, uGrey, uMask; uniform vec2 uMTexel; varying vec2 vUv;
void main(){
  vec3 a = texture2D(tSharp, vUv).rgb, b = texture2D(tSoft, vUv).rgb;
  float m = 0.;
  if (uMask > 0.5) {
    m = texture2D(tMask, vUv).r*0.4;
    m += (texture2D(tMask, vUv + uMTexel*vec2(1.5, 0.)).r + texture2D(tMask, vUv - uMTexel*vec2(1.5, 0.)).r
        + texture2D(tMask, vUv + uMTexel*vec2(0., 1.5)).r + texture2D(tMask, vUv - uMTexel*vec2(0., 1.5)).r)*0.15;
  }
  float l = dot(b, vec3(0.2126, 0.7152, 0.0722));
  vec3 soft = mix(b, vec3(l), uGrey)*(1. - uDim);
  gl_FragColor = vec4(mix(a, soft, uK*(1. - smoothstep(0.15, 0.85, m))), 1.);
}`;

const quadScene = new Scene();
const quadCam = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
const quad = new Mesh(new PlaneGeometry(2, 2));
quad.frustumCulled = false;
quadScene.add(quad);
const white = new MeshBasicMaterial({ color: new Color(1, 1, 1), fog: false });
const size = new Vector2();

const downMat = new ShaderMaterial({ vertexShader: VS, fragmentShader: DOWN, uniforms: { tSrc: { value: null }, uTexel: { value: new Vector2() } }, depthTest: false, depthWrite: false });
const blurMat = new ShaderMaterial({ vertexShader: VS, fragmentShader: BLUR_FS, uniforms: { tSrc: { value: null }, uStep: { value: new Vector2() } }, depthTest: false, depthWrite: false });
const mixMat = new ShaderMaterial({
  vertexShader: VS, fragmentShader: MIX, depthTest: false, depthWrite: false,
  uniforms: { tSharp: { value: null }, tSoft: { value: null }, tMask: { value: null }, uK: { value: 0 }, uDim: { value: DIM }, uGrey: { value: GREY }, uMask: { value: 0 }, uMTexel: { value: new Vector2() } },
});

let grab: FramebufferTexture | null = null;
let rtA: WebGLRenderTarget | null = null, rtB: WebGLRenderTarget | null = null, rtM: WebGLRenderTarget | null = null;
const target = (w: number, h: number): WebGLRenderTarget => new WebGLRenderTarget(w, h, { type: HalfFloatType, format: RGBAFormat, minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: false });
const targetDepth = (w: number, h: number): WebGLRenderTarget => new WebGLRenderTarget(w, h, { minFilter: LinearFilter, magFilter: LinearFilter, depthBuffer: true });

function fit(w: number, h: number): void {
  if (grab && grab.image.width === w && grab.image.height === h) return;
  grab?.dispose(); rtA?.dispose(); rtB?.dispose(); rtM?.dispose();
  grab = new FramebufferTexture(w, h);
  grab.minFilter = LinearFilter; grab.magFilter = LinearFilter;
  const qw = Math.max(1, Math.round(w / 4)), qh = Math.max(1, Math.round(h / 4));
  rtA = target(qw, qh); rtB = target(qw, qh);
  rtM = targetDepth(Math.round(w / 2), Math.round(h / 2));
}

function pass(mat: ShaderMaterial, to: WebGLRenderTarget | null): void {
  quad.material = mat;
  renderer.setRenderTarget(to);
  renderer.render(quadScene, quadCam);
}

let marked: Object3D[] = [];
let k = 0, want = 0, masked = false;

export const Focus = {
  get amount(): number { return k; },
  get words(): boolean { return want > 0.5 && !masked; },

  /** null: a words step, the whole hall soft; a list: an exhibit step, these sharp over the soft hall */
  set(subjects: Object3D[] | null, instant = false): void {
    for (const o of marked) o.traverse((c) => c.layers.disable(LAYER));
    marked = subjects ?? [];
    for (const o of marked) o.traverse((c) => c.layers.enable(LAYER));
    masked = subjects !== null && subjects.length > 0;
    want = 1;
    if (instant) k = want;
  },

  off(instant = false): void { want = 0; if (instant) k = 0; },

  frame(dt: number): void {
    const s = dt / EASE;
    k = Math.abs(want - k) <= s ? want : k + Math.sign(want - k) * s;
  },

  apply(): void {
    if (k < 0.002) return;
    const e = k * k * (3 - 2 * k);
    renderer.getDrawingBufferSize(size);
    const w = size.x, h = size.y;
    fit(w, h);
    renderer.copyFramebufferToTexture(grab!);
    downMat.uniforms.tSrc.value = grab; downMat.uniforms.uTexel.value.set(1 / w, 1 / h);
    pass(downMat, rtA);
    const sigma = (BLUR * (h / 1080)) / 4, stepPx = Math.max(0.5, sigma / 3);
    for (let i = 0; i < 2; i++) {
      const sp = stepPx * (i ? 0.5 : 1);
      blurMat.uniforms.tSrc.value = rtA!.texture; blurMat.uniforms.uStep.value.set(sp / rtA!.width, 0);
      pass(blurMat, rtB);
      blurMat.uniforms.tSrc.value = rtB!.texture; blurMat.uniforms.uStep.value.set(0, sp / rtA!.height);
      pass(blurMat, rtA);
    }
    if (masked) {
      const was = { over: scene.overrideMaterial, bg: scene.background, auto: renderer.shadowMap.autoUpdate, mask: camera.layers.mask };
      scene.overrideMaterial = white; scene.background = null; renderer.shadowMap.autoUpdate = false;
      camera.layers.set(LAYER);
      renderer.setRenderTarget(rtM);
      renderer.setClearColor(0x000000, 1);
      renderer.clear();
      renderer.render(scene, camera);
      camera.layers.mask = was.mask;
      scene.overrideMaterial = was.over; scene.background = was.bg; renderer.shadowMap.autoUpdate = was.auto;
    }
    const u = mixMat.uniforms;
    u.tSharp.value = grab; u.tSoft.value = rtA!.texture; u.tMask.value = rtM!.texture as Texture;
    u.uK.value = e; u.uDim.value = DIM; u.uGrey.value = GREY; u.uMask.value = masked ? 1 : 0;
    u.uMTexel.value.set(1 / rtM!.width, 1 / rtM!.height);
    pass(mixMat, null);
  },

  release(): void {
    for (const o of marked) o.traverse((c) => c.layers.disable(LAYER));
    marked = []; masked = false; k = 0; want = 0;
  },
};
