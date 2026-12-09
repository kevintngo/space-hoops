// Sparks: bits of hot metal (or of charge) thrown off something. Each is a streak drawn from where it was a moment ago
// to where it is, so it reads as speed, not as a dot; it cools as it flies (white, then its colour, then a dull glow),
// falls, bounces off the deck once and goes out. Cold sparks (charge) cool through blue; warm ones (steel) through amber.
import { AddEquation, CustomBlending, DynamicDrawUsage, Float32BufferAttribute, InstancedBufferAttribute, InstancedBufferGeometry, Mesh, OneFactor, ShaderMaterial, Sphere, Vector2, Vector3 } from 'three';
import { GRAVITY } from '../play/ball';

const VERT = /* glsl */ `
attribute vec4 iHead, iTail, iTint;
uniform vec2 uViewport; uniform float uPx;
varying vec2 vQ; varying float vLen, vW, vHeat; varying vec4 vTint;
void main(){
  vec4 h = projectionMatrix*viewMatrix*vec4(iHead.xyz, 1.), t = projectionMatrix*viewMatrix*vec4(iTail.xyz, 1.);
  if (t.w < 0.05) t = h;
  vec2 hv = 0.5*uViewport, hs = h.xy/h.w*hv, ts = t.xy/t.w*hv, d = hs - ts;
  float len = length(d);
  vec2 dir = len > 1e-3 ? d/len : vec2(1., 0.), nrm = vec2(-dir.y, dir.x);
  // a spark nearer the eye is a little wider, but never much: they are specks, however close
  float w = iTail.w*uPx*clamp(2.5/h.w, 0.7, 1.6);
  float along = position.x;
  vec2 p = mix(ts, hs, along) + dir*(along*2. - 1.)*w + nrm*position.y*w;
  vec4 clip = mix(t, h, along);
  gl_Position = vec4(p/hv*clip.w, clip.z, clip.w);
  vQ = vec2(mix(-w, len + w, along), position.y*w); vLen = len; vW = w; vHeat = iHead.w; vTint = iTint;
}`;
const FRAG = /* glsl */ `precision highp float;
varying vec2 vQ; varying float vLen, vW, vHeat; varying vec4 vTint;
vec3 warm(float h){
  vec3 c = mix(vec3(0.), vec3(0.3, 0.05, 0.01), smoothstep(0., 0.22, h));
  c = mix(c, vec3(1.1, 0.28, 0.04), smoothstep(0.18, 0.5, h));
  c = mix(c, vec3(2.2, 0.95, 0.25), smoothstep(0.45, 0.78, h));
  c = mix(c, vec3(3.2, 2.3, 1.2), smoothstep(0.75, 1.05, h));
  return mix(c, vec3(4., 3.7, 3.3), smoothstep(1., 1.3, h));
}
vec3 cold(float h){
  vec3 c = mix(vec3(0.), vec3(0.05, 0.1, 0.25), smoothstep(0., 0.2, h));
  c = mix(c, vec3(0.25, 0.55, 1.6), smoothstep(0.18, 0.5, h));
  c = mix(c, vec3(1.1, 1.7, 3.2), smoothstep(0.45, 0.85, h));
  return mix(c, vec3(3.4, 3.7, 4.2), smoothstep(0.85, 1.3, h));
}
void main(){
  // a capsule: round at both ends, brightest at its head, fading to its tail
  float dx = max(max(-vQ.x, vQ.x - vLen), 0.), dist = length(vec2(dx, vQ.y));
  float a = 1. - smoothstep(vW*0.25, vW, dist);
  float k = vLen > 0.5 ? clamp(vQ.x/vLen, 0., 1.) : 1.;
  a *= mix(0.15, 1., pow(k, 0.8));
  vec3 c = (vHeat > 5. ? cold(vHeat - 10.) : warm(vHeat))*vTint.rgb*a*vTint.a;
  gl_FragColor = vec4(c, 1.);
}`;

// what is kept of each spark
const P = 0, V = 3, AGE = 6, LIFE = 7, HEAT = 8, COOL = 9, WIDTH = 10, DRAG = 11, GRAV = 12, REST = 13, TAIL = 14, COLD = 15, HITS = 16, FLICK = 17, SEED = 18, STRIDE = 19;

export interface Spark {
  p: Vector3; v: Vector3; life: number;
  /** how hot it starts (1.3: white) and how fast it cools (heat lost a second) */
  heat?: number; cool?: number;
  /** how wide (pixels in a picture 1080 high), how much the air slows it, how hard it falls, how much of its speed a bounce keeps */
  width?: number; drag?: number; grav?: number; bounce?: number;
  /** how long its streak is, in seconds of its flight */
  tail?: number;
  cold?: boolean;
  flicker?: number;
}

export class Sparks {
  readonly mesh: Mesh;
  readonly cap: number;
  private st: Float32Array;
  private geo = new InstancedBufferGeometry();
  private head: InstancedBufferAttribute; private tail: InstancedBufferAttribute; private tint: InstancedBufferAttribute;
  private attrs: InstancedBufferAttribute[];
  readonly uViewport = { value: new Vector2(1920, 1080) };
  readonly uPx = { value: 1 };
  live = 0;
  /** where the deck is */
  floor = 0;

  constructor(cap: number, private rnd: () => number) {
    this.cap = cap;
    this.st = new Float32Array(cap * STRIDE);
    const g = this.geo;
    g.setAttribute('position', new Float32BufferAttribute([0, -1, 0, 1, -1, 0, 1, 1, 0, 0, 1, 0], 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    const mk = (): InstancedBufferAttribute => new InstancedBufferAttribute(new Float32Array(cap * 4), 4).setUsage(DynamicDrawUsage);
    this.head = mk(); this.tail = mk(); this.tint = mk();
    g.setAttribute('iHead', this.head); g.setAttribute('iTail', this.tail); g.setAttribute('iTint', this.tint);
    this.attrs = [this.head, this.tail, this.tint];
    g.boundingSphere = new Sphere(new Vector3(), 1e5);
    g.instanceCount = 0;
    const mat = new ShaderMaterial({
      name: 'fx-sparks', uniforms: { uViewport: this.uViewport, uPx: this.uPx }, vertexShader: VERT, fragmentShader: FRAG,
      transparent: true, depthWrite: false, depthTest: true, fog: false,
      blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor,
    });
    this.mesh = new Mesh(g, mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 10; this.mesh.visible = false;
  }

  spawn(o: Spark): void {
    if (this.live >= this.cap) return;
    const s = this.st, b = this.live++ * STRIDE;
    s[b + P] = o.p.x; s[b + P + 1] = o.p.y; s[b + P + 2] = o.p.z;
    s[b + V] = o.v.x; s[b + V + 1] = o.v.y; s[b + V + 2] = o.v.z;
    s[b + AGE] = 0; s[b + LIFE] = Math.max(0.02, o.life);
    s[b + HEAT] = o.heat ?? 1.25; s[b + COOL] = o.cool ?? 1.2; s[b + WIDTH] = o.width ?? 1.6;
    s[b + DRAG] = o.drag ?? 0.8; s[b + GRAV] = o.grav ?? GRAVITY; s[b + REST] = o.bounce ?? 0.35;
    s[b + TAIL] = o.tail ?? 0.03; s[b + COLD] = o.cold ? 1 : 0; s[b + HITS] = 0;
    s[b + FLICK] = o.flicker ?? 0; s[b + SEED] = this.rnd() * 100;
    this.mesh.visible = true;
  }

  frame(dt: number, time: number): void {
    if (!this.live) return;
    const s = this.st, H = this.head.array as Float32Array, T = this.tail.array as Float32Array, C = this.tint.array as Float32Array, gy = this.floor;
    let n = 0;
    for (let i = 0; i < this.live; i++) {
      const b = i * STRIDE, age = s[b + AGE] + dt;
      if (age >= s[b + LIFE]) continue;
      if (n !== i) s.copyWithin(n * STRIDE, b, b + STRIDE);
      const c = n * STRIDE;
      s[c + AGE] = age;
      const k = Math.exp(-s[c + DRAG] * dt);
      let vx = s[c + V] * k, vy = s[c + V + 1] * k - s[c + GRAV] * dt, vz = s[c + V + 2] * k;
      const px = s[c + P] + vx * dt, pz = s[c + P + 2] + vz * dt;
      let py = s[c + P + 1] + vy * dt;
      if (py < gy && vy < 0) {
        // once off the deck it bounces; the second time it goes out
        if (s[c + HITS] >= 1 || s[c + REST] <= 0) continue;
        s[c + HITS] = 1; py = gy;
        vy = -vy * s[c + REST]; vx *= 0.6; vz *= 0.6; s[c + HEAT] -= 0.1;
        s[c + LIFE] = Math.min(s[c + LIFE], age + 0.45);
      }
      s[c + V] = vx; s[c + V + 1] = vy; s[c + V + 2] = vz; s[c + P] = px; s[c + P + 1] = py; s[c + P + 2] = pz;
      const o = n * 4, heat = Math.max(0, s[c + HEAT] - s[c + COOL] * age);
      H[o] = px; H[o + 1] = py; H[o + 2] = pz; H[o + 3] = heat + (s[c + COLD] > 0 ? 10 : 0);
      // the streak: back along its flight, no further than it has come
      const tl = Math.min(s[c + TAIL], age);
      T[o] = px - vx * tl; T[o + 1] = py - vy * tl; T[o + 2] = pz - vz * tl; T[o + 3] = s[c + WIDTH];
      const life = s[c + LIFE];
      let a = Math.min(1, (life - age) / Math.min(0.12, life * 0.3));
      const fl = s[c + FLICK];
      if (fl) a *= 1 - fl * (0.5 + 0.5 * Math.sin(time * 41 + s[c + SEED] * 7.1));
      C[o] = 1; C[o + 1] = 1; C[o + 2] = 1; C[o + 3] = a;
      n++;
    }
    this.live = n;
    this.geo.instanceCount = n;
    this.mesh.visible = n > 0;
    if (!n) return;
    for (const at of this.attrs) { at.clearUpdateRanges(); at.addUpdateRange(0, n * 4); at.needsUpdate = true; }
  }

  clear(): void { this.live = 0; this.geo.instanceCount = 0; this.mesh.visible = false; }
}
