// Fire: flame and smoke as camera-facing sprites, one instanced mesh. Each sprite is a ragged ball of domain-warped noise
// that licks upward as it lives; its heat runs it down a blackbody ramp (white, yellow, orange, deep red) and, as it
// cools, soot takes over at its edges. One blend does both: the flame is added (alpha 0) and the soot darkens what lies
// behind it (premultiplied: out = src + dst*(1 - a)). The smoke is drawn first, the flames over it.
// Sprites thin out where they meet the deck, and are drawn from a little in front of themselves so the hoop does not
// cut them in two.
import { AddEquation, CustomBlending, DynamicDrawUsage, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, OneMinusSrcAlphaFactor, ShaderMaterial, Sphere, Vector3 } from 'three';

const VERT = /* glsl */ `
attribute vec4 iPos, iA, iB;
varying vec2 vQ; varying vec4 vA, vB; varying float vY;
void main(){
  vec3 p = iPos.xyz; float size = iPos.w;
  vec3 to = cameraPosition - p; float d = length(to);
  float pull = min(size*iA.w, d*0.5);
  vec3 c = p + to/max(d, 1e-4)*pull;
  float s = size*(d - pull)/max(d, 1e-4);
  vec3 right = vec3(viewMatrix[0][0], viewMatrix[1][0], viewMatrix[2][0]), up = vec3(viewMatrix[0][1], viewMatrix[1][1], viewMatrix[2][1]);
  float cr = cos(iA.x), sr = sin(iA.x);
  vec2 q = vec2(cr*position.x - sr*position.y, sr*position.x + cr*position.y);
  vec3 w = c + (right*q.x + up*q.y)*s;
  gl_Position = projectionMatrix*viewMatrix*vec4(w, 1.);
  vQ = position.xy; vA = iA; vB = iB; vY = p.y + (w.y - c.y)/max(s, 1e-4)*size;
}`;
const FRAG = /* glsl */ `precision highp float;
varying vec2 vQ; varying vec4 vA, vB; varying float vY;
float h2(vec2 p){ vec3 q = fract(vec3(p.xyx)*0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
float vn(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f); return mix(mix(h2(i), h2(i + vec2(1., 0.)), f.x), mix(h2(i + vec2(0., 1.)), h2(i + vec2(1., 1.)), f.x), f.y); }
float fbm(vec2 p){ float a = 0.5, s = 0.; for (int i = 0; i < OCT; i++){ s += a*vn(p); p = p*2.03 + vec2(17.1, 9.2); a *= 0.5; } return s/(1. - pow(0.5, float(OCT))); }
// a blackbody, more or less: deep red, orange, yellow, white, and brighter all the way
vec3 bb(float t){
  t = max(t, 0.);
  vec3 c = vec3(1.5, 0.26, 0.04)*smoothstep(0.06, 0.42, t);
  c += vec3(0.45, 0.72, 0.1)*smoothstep(0.38, 0.82, t);
  c += vec3(0.55, 0.8, 1.05)*smoothstep(0.8, 1.35, t);
  return c*(0.2 + 2.0*t*t);
}
void main(){
  float r = length(vQ);
  if (r > 1.) discard;
  float age = vA.y, sd = vA.z*97.;
  vec2 p = vQ*1.6 + vec2(sd, sd*0.73);
  p.y -= age*1.7;
  vec2 w = vec2(fbm(p + vec2(0., age*0.7)), fbm(p + vec2(5.2, 1.3) - vec2(age*0.5, 0.)));
  float n = fbm(p*1.15 + (w - 0.5)*2.4);
  // a ragged ball, its tongues up
  float edge = r + (0.5 - n)*1.05 - vQ.y*0.14;
  float dens = 1. - smoothstep(0.22, 0.8, edge);
  if (dens <= 0.003) discard;
  float heat = vB.x, soot = vB.y, a = vB.z;
  float core = 1. - smoothstep(-0.1, 0.7, edge);
  float t = heat*(0.3 + 0.9*core)*(0.6 + 0.8*n);
  if (vB.w > 0.) t = min(t, vB.w);                 // kept below white (calm)
  float ground = smoothstep(0., 0.22, vY);
  vec3 fire = bb(t)*dens*a*ground;
  float sa = soot*dens*a*ground*(1. - smoothstep(0.2, 0.75, t))*0.92;
  gl_FragColor = vec4(fire + vec3(0.03, 0.026, 0.024)*sa, sa);
}`;

// what is kept of each
const P = 0, V = 3, DELAY = 6, AGE = 7, LIFE = 8, S0 = 9, S1 = 10, EASE = 11, ROT = 12, SPIN = 13, SEED = 14, HEAT = 15, COOL = 16, SOOT = 17, SOOTAT = 18,
  A = 19, IN = 20, OUT = 21, BUOY = 22, DRAG = 23, ROLL = 24, CX = 25, CZ = 26, RR = 27, PULL = 28, CAP = 29, STRIDE = 30;

/** One flame or puff of smoke. Filled in place and handed to `spawn` (it is copied, so one can be used for all). */
export interface Flame {
  p: Vector3; v: Vector3;
  life: number; delay: number;
  /** its radius (m) at first and at last, and how early it grows (1: evenly; 3: fast then slow) */
  s0: number; s1: number; ease: number;
  /** turned (rad), and turning (rad/s): a fireball rolls */
  rot: number; spin: number;
  /** how hot at first (1.3: white; 0.9: yellow; 0.5: orange-red), and how fast it cools over its life */
  heat: number; cool: number;
  /** how much soot it turns to, and when (a share of its life; below 0, from the start) */
  soot: number; sootAt: number;
  /** how strong, how long to come up (s), how its fade goes (1: evenly; 2: early) */
  a: number; fadeIn: number; fade: number;
  /** it rises (m/s²) and is slowed by the air (1/s) */
  buoy: number; drag: number;
  /** the middle of a fireball rises faster than its rim, so it rolls up into a cap: how much faster (m/s²), round where, how wide */
  roll: number; cx: number; cz: number; rr: number;
  /** how far in front of itself it is drawn, as a share of its size */
  pull: number;
  /** the hottest it may look (0: no limit; 0.78: orange-yellow, never white) */
  cap: number;
}

export class Fire {
  readonly mesh: Mesh;
  readonly cap: number;
  private st: Float32Array;
  private geo = new InstancedBufferGeometry();
  private aPos: InstancedBufferAttribute; private aA: InstancedBufferAttribute; private aB: InstancedBufferAttribute;
  private attrs: InstancedBufferAttribute[];
  /** sprites drawn this frame only (the ball's own fire), laid in by `once` */
  private extra: Float32Array; private nx = 0;
  live = 0;

  constructor(cap: number, private rnd: () => number, octaves: number) {
    this.cap = cap;
    this.st = new Float32Array(cap * STRIDE);
    this.extra = new Float32Array(4 * 12);
    const g = this.geo;
    g.setAttribute('position', new Float32BufferAttribute([-1, -1, 0, 1, -1, 0, 1, 1, 0, -1, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const n = cap + 4;
    const mk = (): InstancedBufferAttribute => new InstancedBufferAttribute(new Float32Array(n * 4), 4).setUsage(DynamicDrawUsage);
    this.aPos = mk(); this.aA = mk(); this.aB = mk();
    g.setAttribute('iPos', this.aPos); g.setAttribute('iA', this.aA); g.setAttribute('iB', this.aB);
    this.attrs = [this.aPos, this.aA, this.aB];
    g.boundingSphere = new Sphere(new Vector3(), 1e5);
    g.instanceCount = 0;
    const mat = new ShaderMaterial({
      name: 'fx-fire', vertexShader: VERT, fragmentShader: FRAG, defines: { OCT: octaves },
      transparent: true, depthWrite: false, depthTest: true, fog: false,
      blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneMinusSrcAlphaFactor,
      blendSrcAlpha: OneFactor, blendDstAlpha: OneMinusSrcAlphaFactor,
    });
    this.mesh = new Mesh(g, mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 9; this.mesh.visible = false;
  }

  spawn(o: Flame): void {
    if (this.live >= this.cap) return;
    const s = this.st, b = this.live++ * STRIDE;
    s[b + P] = o.p.x; s[b + P + 1] = o.p.y; s[b + P + 2] = o.p.z;
    s[b + V] = o.v.x; s[b + V + 1] = o.v.y; s[b + V + 2] = o.v.z;
    s[b + DELAY] = o.delay; s[b + AGE] = 0; s[b + LIFE] = Math.max(0.02, o.life);
    s[b + S0] = o.s0; s[b + S1] = o.s1; s[b + EASE] = o.ease; s[b + ROT] = o.rot; s[b + SPIN] = o.spin; s[b + SEED] = this.rnd();
    s[b + HEAT] = o.heat; s[b + COOL] = o.cool; s[b + SOOT] = o.soot; s[b + SOOTAT] = o.sootAt;
    s[b + A] = o.a; s[b + IN] = Math.max(0.005, o.fadeIn); s[b + OUT] = o.fade; s[b + BUOY] = o.buoy; s[b + DRAG] = o.drag;
    s[b + ROLL] = o.roll; s[b + CX] = o.cx; s[b + CZ] = o.cz; s[b + RR] = Math.max(0.05, o.rr); s[b + PULL] = o.pull; s[b + CAP] = o.cap;
  }

  /** A sprite for this frame only (the fire on the ball, which goes where the ball goes). */
  once(p: Vector3, size: number, rot: number, age: number, seed: number, heat: number, soot: number, a: number, pull: number, cap = 0): void {
    if (this.nx >= 4) return;
    const e = this.extra, o = this.nx++ * 12;
    e[o] = p.x; e[o + 1] = p.y; e[o + 2] = p.z; e[o + 3] = size;
    e[o + 4] = rot; e[o + 5] = age; e[o + 6] = seed; e[o + 7] = pull;
    e[o + 8] = heat; e[o + 9] = soot; e[o + 10] = a; e[o + 11] = cap;
  }

  frame(dt: number): void {
    const s = this.st;
    let n = 0;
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
      const k = Math.exp(-s[c + DRAG] * dt);
      s[c + V] *= k; s[c + V + 2] *= k;
      s[c + V + 1] = s[c + V + 1] * k + s[c + BUOY] * dt;
      if (s[c + ROLL]) {
        const hd = Math.hypot(s[c + P] - s[c + CX], s[c + P + 2] - s[c + CZ]);
        s[c + V + 1] += s[c + ROLL] * Math.max(0, 1 - hd / s[c + RR]) * dt;
      }
      s[c + P] += s[c + V] * dt; s[c + P + 1] += s[c + V + 1] * dt; s[c + P + 2] += s[c + V + 2] * dt;
      if (s[c + P + 1] < 0.04) { s[c + P + 1] = 0.04; if (s[c + V + 1] < 0) s[c + V + 1] *= -0.2; }
    }
    this.live = n;
    // the smoke first, then the flames over it, then the ball's own
    const X = this.aPos.array as Float32Array, YA = this.aA.array as Float32Array, YB = this.aB.array as Float32Array;
    let shown = 0;
    for (let pass = 0; pass < 2; pass++) {
      for (let i = 0; i < n; i++) {
        const c = i * STRIDE;
        if (s[c + DELAY] > 0 || (s[c + SOOT] >= 0.5 && s[c + HEAT] < 0.5) !== (pass === 0)) continue;
        const age = s[c + AGE], u = age / s[c + LIFE];
        const g = 1 - Math.pow(1 - u, s[c + EASE]);
        const at = s[c + SOOTAT], sw = Math.min(1, Math.max(0, (u - at + 0.25) / 0.5));
        const o = shown * 4;
        X[o] = s[c + P]; X[o + 1] = s[c + P + 1]; X[o + 2] = s[c + P + 2]; X[o + 3] = s[c + S0] + (s[c + S1] - s[c + S0]) * g;
        YA[o] = s[c + ROT] + s[c + SPIN] * age; YA[o + 1] = age; YA[o + 2] = s[c + SEED]; YA[o + 3] = s[c + PULL];
        YB[o] = s[c + HEAT] * Math.exp(-u * s[c + COOL]); YB[o + 1] = s[c + SOOT] * sw * sw * (3 - 2 * sw);
        YB[o + 2] = s[c + A] * Math.min(1, age / s[c + IN]) * Math.pow(1 - u, s[c + OUT]); YB[o + 3] = s[c + CAP];
        shown++;
      }
    }
    const e = this.extra;
    for (let j = 0; j < this.nx; j++) {
      const o = shown * 4, q = j * 12;
      X[o] = e[q]; X[o + 1] = e[q + 1]; X[o + 2] = e[q + 2]; X[o + 3] = e[q + 3];
      YA[o] = e[q + 4]; YA[o + 1] = e[q + 5]; YA[o + 2] = e[q + 6]; YA[o + 3] = e[q + 7];
      YB[o] = e[q + 8]; YB[o + 1] = e[q + 9]; YB[o + 2] = e[q + 10]; YB[o + 3] = e[q + 11];
      shown++;
    }
    this.nx = 0;
    this.geo.instanceCount = shown;
    this.mesh.visible = shown > 0;
    if (!shown) return;
    for (const at of this.attrs) { at.clearUpdateRanges(); at.addUpdateRange(0, shown * 4); at.needsUpdate = true; }
  }

  clear(): void { this.live = 0; this.nx = 0; this.geo.instanceCount = 0; this.mesh.visible = false; }
}
