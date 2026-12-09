// Soft light that is not a line: the bloom of a strike where it lands, a flash in his hands, a puff of dust at his
// feet. One quad each, in one mesh, facing the eye (and drawn from a little in front of where they are, so a board or a
// rim behind does not cut them in two).
import { AddEquation, CustomBlending, DynamicDrawUsage, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, ShaderMaterial, Sphere, Vector3 } from 'three';

export const GLOW = 0, PUFF = 2;

const VERT = /* glsl */ `
attribute vec4 iPos, iCol, iPar;
varying vec2 vQ; varying vec4 vCol; varying vec4 vPar;
void main(){
  vec3 p = iPos.xyz; float size = iPos.w;
  vec3 to = cameraPosition - p; float d = length(to);
  float pull = min(size*iPar.z, d*0.5);
  vec3 c = p + to/max(d, 1e-4)*pull;
  float s = size*(d - pull)/max(d, 1e-4);
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  vec3 w = c + (right*position.x + up*position.y)*s;
  gl_Position = projectionMatrix*viewMatrix*vec4(w, 1.);
  vQ = position.xy; vCol = iCol; vPar = iPar;
}`;
const FRAG = /* glsl */ `precision highp float;
varying vec2 vQ; varying vec4 vCol; varying vec4 vPar;
float h2(vec2 p){ vec3 q = fract(vec3(p.xyx)*0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f); return mix(mix(h2(i), h2(i + vec2(1., 0.)), f.x), mix(h2(i + vec2(0., 1.)), h2(i + vec2(1., 1.)), f.x), f.y); }
void main(){
  float r = length(vQ), kind = vCol.w;
  if (r > 1.) discard;
  vec3 col = vCol.rgb, c;
  float top = max(col.r, max(col.g, col.b));
  if (kind < 0.5) {
    // a glow, white at its heart
    c = col*(exp(-r*r*5.)*0.75 + exp(-r*r*22.)*0.6) + vec3(top)*exp(-r*r*70.)*vPar.y;
    c *= 1. - smoothstep(0.75, 1., r);
  } else {
    // dust: a ragged soft blob
    float n = vn(vQ*2.6 + vPar.y*17.)*0.6 + vn(vQ*5.3 - vPar.y*11.)*0.4;
    float a = 1. - smoothstep(0.15, 1., r + (n - 0.5)*0.55);
    c = col*a*a;
  }
  gl_FragColor = vec4(c, 1.);
}`;

// what is kept of each
const P = 0, V = 3, DELAY = 6, AGE = 7, LIFE = 8, S0 = 9, S1 = 10, EASE = 11, I = 12, R = 13, IN = 16, OUT = 17, KIND = 21, SEED = 22, HOT = 24, PULL = 25, STRIDE = 26;

export interface Glow {
  kind: number; p: Vector3; v?: Vector3;
  /** how big (m, its radius) at first and at last, and how much of that growth comes early (1: evenly; 3: fast then slow) */
  s0: number; s1?: number; ease?: number;
  life: number; delay?: number;
  /** colour, times how bright */
  r: number; g: number; b: number; i: number;
  /** how long it takes to come up (s), and how its fade goes (1: evenly; 2: falls away early) */
  fadeIn?: number; fade?: number;
  /** how white its heart is (a glow) */
  hot?: number;
  /** how far in front of itself it is drawn, as a share of its size (a glow, a puff) */
  pull?: number;
}

export class Glows {
  readonly mesh: Mesh;
  readonly cap: number;
  private st: Float32Array;
  private geo = new InstancedBufferGeometry();
  private aPos: InstancedBufferAttribute; private aCol: InstancedBufferAttribute; private aPar: InstancedBufferAttribute;
  private attrs: InstancedBufferAttribute[];
  live = 0;

  constructor(cap: number, private rnd: () => number) {
    this.cap = cap;
    this.st = new Float32Array(cap * STRIDE);
    const g = this.geo;
    g.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const mk = (): InstancedBufferAttribute => new InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(DynamicDrawUsage);
    this.aPos = mk(); this.aCol = mk(); this.aPar = mk();
    g.setAttribute('iPos', this.aPos); g.setAttribute('iCol', this.aCol); g.setAttribute('iPar', this.aPar);
    this.attrs = [this.aPos, this.aCol, this.aPar];
    g.boundingSphere = new Sphere(new Vector3(), 1e5);
    g.instanceCount = 0;
    const mat = new ShaderMaterial({
      name: 'fx-glows', vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, depthTest: true, fog: false,
      blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor,
    });
    this.mesh = new Mesh(g, mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 10; this.mesh.visible = false;
  }

  add(o: Glow): void {
    if (this.live >= this.cap) return;
    const s = this.st, b = this.live++ * STRIDE;
    s[b + P] = o.p.x; s[b + P + 1] = o.p.y; s[b + P + 2] = o.p.z;
    s[b + V] = o.v?.x ?? 0; s[b + V + 1] = o.v?.y ?? 0; s[b + V + 2] = o.v?.z ?? 0;
    s[b + DELAY] = o.delay ?? 0; s[b + AGE] = 0; s[b + LIFE] = Math.max(0.02, o.life);
    s[b + S0] = o.s0; s[b + S1] = o.s1 ?? o.s0; s[b + EASE] = o.ease ?? 1; s[b + I] = o.i;
    s[b + R] = o.r; s[b + R + 1] = o.g; s[b + R + 2] = o.b;
    s[b + IN] = o.fadeIn ?? 0.01; s[b + OUT] = o.fade ?? 1.5;
    s[b + KIND] = o.kind; s[b + SEED] = this.rnd();
    s[b + HOT] = o.hot ?? 0.6; s[b + PULL] = o.pull ?? 0.8;
  }

  frame(dt: number): void {
    if (!this.live) { this.mesh.visible = false; return; }
    const s = this.st, A = this.aPos.array as Float32Array, C = this.aCol.array as Float32Array, Q = this.aPar.array as Float32Array;
    let n = 0, shown = 0;
    for (let i = 0; i < this.live; i++) {
      const b = i * STRIDE;
      let delay = s[b + DELAY];
      const age = delay > 0 ? 0 : s[b + AGE] + dt;
      if (age >= s[b + LIFE]) continue;
      if (n !== i) s.copyWithin(n * STRIDE, b, b + STRIDE);
      const c = n * STRIDE;
      n++;
      if (delay > 0) { delay -= dt; s[c + DELAY] = delay; if (delay > 0) continue; }
      s[c + AGE] = age;
      const px = s[c + P] += s[c + V] * dt, py = s[c + P + 1] += s[c + V + 1] * dt, pz = s[c + P + 2] += s[c + V + 2] * dt;
      const u = age / s[c + LIFE], g = 1 - Math.pow(1 - u, s[c + EASE]);
      const size = s[c + S0] + (s[c + S1] - s[c + S0]) * g;
      const a = s[c + I] * Math.min(1, age / s[c + IN]) * Math.pow(1 - u, s[c + OUT]);
      const o = shown * 4;
      A[o] = px; A[o + 1] = py; A[o + 2] = pz; A[o + 3] = size;
      C[o] = s[c + R] * a; C[o + 1] = s[c + R + 1] * a; C[o + 2] = s[c + R + 2] * a; C[o + 3] = s[c + KIND];
      Q[o] = 0; Q[o + 1] = s[c + HOT]; Q[o + 2] = s[c + PULL]; Q[o + 3] = 0;
      if (s[c + KIND] === PUFF) Q[o + 1] = s[c + SEED];
      shown++;
    }
    this.live = n;
    this.geo.instanceCount = shown;
    this.mesh.visible = shown > 0;
    if (!shown) return;
    for (const at of this.attrs) { at.clearUpdateRanges(); at.addUpdateRange(0, shown * 4); at.needsUpdate = true; }
  }

  clear(): void { this.live = 0; this.geo.instanceCount = 0; this.mesh.visible = false; }
}
