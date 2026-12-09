// Lightning, and anything else drawn as a glowing line: bolts, the arcs that crawl over steel, a ball's trail.
//
// A bolt's path is made by halving: a straight line from one end to the other, its middle pushed aside at random, then
// the middle of each half pushed aside (by a share of that half's length), and so on, five or six times over. The first
// few, coarse halvings draw from one stream of chance and the fine ones from another, so a bolt can be struck again with
// the same great shape and a new fine jag (a re-strike flickers; it does not jump about).
//
// Every line is a strand: a ribbon of up to N points, turned to face the eye and widened on the screen (so a far bolt
// is still a line, never a dotted nothing). Each is drawn twice in the one mesh: a thin hot core along the exact path,
// and a wide soft glow along a smoothed copy of it. How bright each layer is, how far down the strand has grown (a
// leader coming down), and whether it is cold (electric) or warm are set per strand without touching the geometry.
import { BufferAttribute, BufferGeometry, CustomBlending, DynamicDrawUsage, Mesh, OneFactor, ShaderMaterial, Sphere, Vector2, Vector3, Vector4, AddEquation } from 'three';

/** points in a strand at most (six halvings) */
export const N = 65;
const VPL = N * 2, VPS = VPL * 2, IPS = (N - 1) * 12;

const VERT = /* glsl */ `
#define S __S__
uniform vec4 uA[S], uB[S];
uniform vec2 uViewport;
attribute vec3 aPrev, aNext, aInfo, aSide;
varying float vAcross, vExt, vHw, vCore, vAlong, vHead, vLayer, vWarm;
varying vec2 vI;
void main(){
  int s = int(aSide.y + 0.5);
  vec4 A = uA[s], B = uB[s];
  if (A.x + A.y <= 0. || aInfo.y <= 0.) { gl_Position = vec4(0., 0., 2., 1.); return; }
  vec4 vp = viewMatrix*vec4(position, 1.);
  vec4 c = projectionMatrix*vp;
  vec4 cp = projectionMatrix*viewMatrix*vec4(aPrev, 1.), cn = projectionMatrix*viewMatrix*vec4(aNext, 1.);
  // which way the line runs on the screen here (the mean of the two segments that meet), and across it
  vec2 hv = uViewport*0.5, sc = c.xy/c.w*hv;
  vec2 d1 = sc - cp.xy/cp.w*hv, d2 = cn.xy/cn.w*hv - sc;
  float l1 = length(d1), l2 = length(d2);
  d1 = l1 > 1e-3 ? d1/l1 : (l2 > 1e-3 ? d2/l2 : vec2(0., 1.));
  d2 = l2 > 1e-3 ? d2/l2 : d1;
  vec2 t = d1 + d2; float lt = length(t); t = lt > 1e-3 ? t/lt : d1;
  vec2 n = vec2(-t.y, t.x);
  float miter = min(1./max(dot(n, vec2(-d1.y, d1.x)), 0.5), 2.);
  // metres to pixels, here
  float k = projectionMatrix[1][1]*hv.y/c.w;
  float hw = A.z*aInfo.y*k, core = A.w*aInfo.y*k;
  float coreDrawn = max(core, 0.8);
  float ext = aSide.z > 0.5 ? max(hw, 2.) : coreDrawn*4. + 1.;
  // drawn as if a little nearer than it is, so what it crawls over does not swallow it
  if (B.z > 0.) { float dist = length(vp.xyz); vec4 cb = projectionMatrix*vec4(vp.xyz*max(0.05, 1. - B.z/max(dist, 1e-3)), 1.); c.z = cb.z/cb.w*c.w; }
  c.xy += n*(aSide.x*ext*miter)/hv*c.w;
  gl_Position = c;
  vAcross = aSide.x*ext; vExt = ext; vHw = max(hw, 1.); vCore = coreDrawn;
  // (a core thinner than a pixel is drawn a pixel wide, and dimmer by as much)
  vI = vec2(A.x*aInfo.z*clamp(core/coreDrawn, 0.25, 1.), A.y*aInfo.z);
  vAlong = aInfo.x; vHead = B.x <= 0. ? 1. : B.x; vLayer = aSide.z; vWarm = B.y;
}`;

const FRAG = /* glsl */ `precision highp float;
varying float vAcross, vExt, vHw, vCore, vAlong, vHead, vLayer, vWarm;
varying vec2 vI;
void main(){
  // a leader coming down: only what it has reached is drawn, its tip brightest
  float behind = vHead - vAlong;
  float m = clamp(behind*160. + 0.5, 0., 1.);
  if (m <= 0.) discard;
  m *= 1. + (vHead < 1. ? 1.5*exp(-max(behind, 0.)*22.) : 0.);
  vec3 coreCol = mix(vec3(2.3, 2.6, 3.4), vec3(3.2, 2.5, 1.7), vWarm), glowCol = mix(vec3(0.22, 0.48, 1.55), vec3(1.5, 0.55, 0.12), vWarm);
  float d = abs(vAcross), edge = 1. - smoothstep(0.7, 1., d/vExt);
  vec3 c;
  if (vLayer > 0.5) { float x = d/vHw; c = glowCol*(exp(-x*5.)*0.55 + exp(-x*x*2.6)*0.45)*vI.y; }
  else {
    float core = exp(-(d*d)/(vCore*vCore)*1.3), fringe = exp(-d/(vCore*1.1));
    c = coreCol*core*vI.x + glowCol*fringe*(0.45*vI.x + 0.2*vI.y);
  }
  gl_FragColor = vec4(c*edge*m, 1.);
}`;

// ---- chance: two streams, for the coarse shape and the fine jag ----
let sa = 1, sb = 1;
const mul = (s: number): number => { let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const ra = (): number => mul((sa = (sa + 0x6d2b79f5) | 0));
const rb = (): number => mul((sb = (sb + 0x6d2b79f5) | 0));

export interface Route {
  /** how far a middle is pushed aside, as a share of its half's length; and how much more for each finer halving */
  rough: number; grow?: number;
  /** the way most of the jag goes (across the eye's view, for a bolt), and how much goes the other way (towards it) */
  side: Vector3; depth?: number;
  /** how many of the halvings are coarse (keep their shape through a re-strike) */
  coarse?: number;
  seedA: number; seedB: number;
}
const _t = new Vector3(), _u = new Vector3(), _w = new Vector3();

/** A jagged path from a to b, written into `out` (from point `at`): 2^levels + 1 points. Returns how many. */
export function path(out: Float32Array, a: Vector3, b: Vector3, levels: number, o: Route, at = 0): number {
  const L = Math.max(1, Math.min(6, levels | 0)), n = (1 << L) + 1, base = at * 3;
  sa = o.seedA | 0 || 1; sb = o.seedB | 0 || 1;
  out[base] = a.x; out[base + 1] = a.y; out[base + 2] = a.z;
  const e = base + (n - 1) * 3;
  out[e] = b.x; out[e + 1] = b.y; out[e + 2] = b.z;
  const grow = o.grow ?? 1.1, depth = o.depth ?? 0.45, coarse = o.coarse ?? 2;
  let rel = o.rough;
  for (let lv = 0; lv < L; lv++) {
    const step = (n - 1) >> (lv + 1), rnd = lv < coarse ? ra : rb;
    for (let i = step; i < n - 1; i += step * 2) {
      const ia = base + (i - step) * 3, ib = base + (i + step) * 3;
      const ax = out[ia], ay = out[ia + 1], az = out[ia + 2];
      _t.set(out[ib] - ax, out[ib + 1] - ay, out[ib + 2] - az);
      const len = _t.length() || 1e-4;
      _t.multiplyScalar(1 / len);
      _u.copy(o.side).addScaledVector(_t, -o.side.dot(_t));
      if (_u.lengthSq() < 1e-6) _u.set(_t.y, -_t.x, 0);
      if (_u.lengthSq() < 1e-6) _u.set(0, _t.z, -_t.y);
      _u.normalize();
      _w.crossVectors(_t, _u);
      // now and then a kink much sharper than the rest: what makes it read as lightning and not as a wiggle
      let x = rnd() * 2 - 1;
      if (rnd() < 0.14) x *= 1.75;
      const y = rnd() * 2 - 1, f = (0.5 + (rnd() - 0.5) * 0.4) * len, amp = rel * len, p = base + i * 3;
      out[p] = ax + _t.x * f + _u.x * x * amp + _w.x * y * amp * depth;
      out[p + 1] = ay + _t.y * f + _u.y * x * amp + _w.y * y * amp * depth;
      out[p + 2] = az + _t.z * f + _u.z * x * amp + _w.z * y * amp * depth;
    }
    rel *= grow;
  }
  return n;
}

/** How a strand narrows and fades from its first point to its last; `ends`: both ends fade in over this share. */
export interface Taper { w0?: number; w1?: number; i0?: number; i1?: number; ends?: number }
const PLAIN: Taper = {};

export class Strands {
  readonly mesh: Mesh;
  readonly cap: number;
  private geo = new BufferGeometry();
  private pos: BufferAttribute; private prev: BufferAttribute; private next: BufferAttribute; private info: BufferAttribute;
  private attrs: BufferAttribute[];
  private A: Vector4[]; private B: Vector4[];
  private busy: Uint8Array;
  private smA = new Float32Array(N * 3); private smB = new Float32Array(N * 3);
  readonly uViewport = { value: new Vector2(1920, 1080) };
  live = 0;
  /** per point widths and brightnesses, for a strand that is not a plain taper (a trail): set before shape() */
  wv: Float32Array | null = null; iv: Float32Array | null = null;

  constructor(cap: number) {
    this.cap = cap;
    const nv = cap * VPS;
    const mk = (size: number): BufferAttribute => new BufferAttribute(new Float32Array(nv * size), size).setUsage(DynamicDrawUsage);
    this.pos = mk(3); this.prev = mk(3); this.next = mk(3); this.info = mk(3);
    this.attrs = [this.pos, this.prev, this.next, this.info];
    const side = new Float32Array(nv * 3);
    for (let s = 0; s < cap; s++) for (let j = 0; j < VPS; j++) { const v = (s * VPS + j) * 3; side[v] = j & 1 ? 1 : -1; side[v + 1] = s; side[v + 2] = j < VPL ? 0 : 1; }
    const idx = new Uint16Array(cap * IPS);
    let k = 0;
    for (let s = 0; s < cap; s++) for (let layer = 0; layer < 2; layer++) for (let j = 0; j < N - 1; j++) {
      const v0 = s * VPS + layer * VPL + j * 2;
      idx[k++] = v0; idx[k++] = v0 + 2; idx[k++] = v0 + 1; idx[k++] = v0 + 1; idx[k++] = v0 + 2; idx[k++] = v0 + 3;
    }
    const g = this.geo;
    g.setAttribute('position', this.pos); g.setAttribute('aPrev', this.prev); g.setAttribute('aNext', this.next); g.setAttribute('aInfo', this.info);
    g.setAttribute('aSide', new BufferAttribute(side, 3));
    g.setIndex(new BufferAttribute(idx, 1));
    g.boundingSphere = new Sphere(new Vector3(), 1e5);
    g.setDrawRange(0, 0);
    this.A = Array.from({ length: cap }, () => new Vector4());
    this.B = Array.from({ length: cap }, () => new Vector4());
    this.busy = new Uint8Array(cap);
    const mat = new ShaderMaterial({
      name: 'fx-strands', uniforms: { uA: { value: this.A }, uB: { value: this.B }, uViewport: this.uViewport },
      vertexShader: VERT.replace('__S__', String(cap)), fragmentShader: FRAG,
      transparent: true, depthWrite: false, depthTest: true, fog: false,
      blending: CustomBlending, blendEquation: AddEquation, blendSrc: OneFactor, blendDst: OneFactor,
    });
    this.mesh = new Mesh(g, mat);
    this.mesh.frustumCulled = false; this.mesh.renderOrder = 10; this.mesh.visible = false;
  }

  /** A free strand (-1 if none): `hw` its glow's half width and `core` its core's (m), `nearer` (m) how far it is drawn in front of itself. */
  take(hw: number, core: number, warm = 0, nearer = 0): number {
    for (let i = 0; i < this.cap; i++) {
      if (this.busy[i]) continue;
      this.busy[i] = 1; this.live++;
      this.A[i].set(0, 0, hw, core); this.B[i].set(0, warm, nearer, 0);
      this.range();
      return i;
    }
    return -1;
  }
  release(s: number): void {
    if (s < 0 || !this.busy[s]) return;
    this.busy[s] = 0; this.live--; this.A[s].x = this.A[s].y = 0;
    this.range();
  }
  /** How bright its core and its glow are now, and how far down it has grown (1: all of it). */
  set(s: number, core: number, glow: number, head = 1): void {
    if (s < 0) return;
    this.A[s].x = Math.max(0, core); this.A[s].y = Math.max(0, glow); this.B[s].x = head >= 0.9999 ? 0 : Math.max(1e-3, head);
  }
  /** Lay a strand along n points of `pts` (from point `at`): the core on them, the glow on a smoothed copy. */
  shape(s: number, pts: Float32Array, n: number, taper: Taper = PLAIN, at = 0): void {
    if (s < 0) return;
    n = Math.max(2, Math.min(N, n));
    this.write(s, 0, pts, at, n, taper);
    const A = this.smA, B = this.smB, r = n >= 33 ? 3 : n >= 17 ? 2 : 1;
    for (let i = 0, o = at * 3; i < n * 3; i++) A[i] = pts[o + i];
    for (let pass = 0; pass < 2; pass++) {
      const src = pass === 0 ? A : B, dst = pass === 0 ? B : A;
      for (let j = 0; j < n; j++) {
        const w = Math.min(r, j, n - 1 - j);
        let x = 0, y = 0, z = 0;
        for (let q = j - w; q <= j + w; q++) { x += src[q * 3]; y += src[q * 3 + 1]; z += src[q * 3 + 2]; }
        const f = 1 / (2 * w + 1);
        dst[j * 3] = x * f; dst[j * 3 + 1] = y * f; dst[j * 3 + 2] = z * f;
      }
    }
    this.write(s, 1, A, 0, n, taper);
    for (const a of this.attrs) { a.addUpdateRange(s * VPS * 3, VPS * 3); a.needsUpdate = true; }
  }
  private write(s: number, layer: number, pts: Float32Array, at: number, n: number, taper: Taper): void {
    const P = this.pos.array as Float32Array, Pv = this.prev.array as Float32Array, Nx = this.next.array as Float32Array, I = this.info.array as Float32Array;
    const w0 = taper.w0 ?? 1, w1 = taper.w1 ?? 1, i0 = taper.i0 ?? 1, i1 = taper.i1 ?? 1, ends = taper.ends ?? 0, o = at * 3, wv = this.wv, iv = this.iv;
    for (let j = 0; j < N; j++) {
      const jj = Math.min(j, n - 1), u = jj / (n - 1), q = o + jj * 3;
      const px = pts[q], py = pts[q + 1], pz = pts[q + 2];
      let ax: number, ay: number, az: number, bx: number, by: number, bz: number;
      if (jj > 0) { ax = pts[q - 3]; ay = pts[q - 2]; az = pts[q - 1]; } else { ax = 2 * px - pts[q + 3]; ay = 2 * py - pts[q + 4]; az = 2 * pz - pts[q + 5]; }
      if (jj < n - 1) { bx = pts[q + 3]; by = pts[q + 4]; bz = pts[q + 5]; } else { bx = 2 * px - ax; by = 2 * py - ay; bz = 2 * pz - az; }
      let w = j < n ? (wv ? wv[jj] : w0 + (w1 - w0) * u) : 0;
      let it = iv ? iv[jj] : i0 + (i1 - i0) * u;
      if (ends > 0) { const e = Math.min(1, u / ends, (1 - u) / ends); it *= e * e * (3 - 2 * e); w *= 0.5 + 0.5 * e; }
      for (let side = 0; side < 2; side++) {
        const v = (s * VPS + layer * VPL + j * 2 + side) * 3;
        P[v] = px; P[v + 1] = py; P[v + 2] = pz; Pv[v] = ax; Pv[v + 1] = ay; Pv[v + 2] = az; Nx[v] = bx; Nx[v + 1] = by; Nx[v + 2] = bz;
        I[v] = u; I[v + 1] = w; I[v + 2] = it;
      }
    }
  }
  private range(): void {
    let top = 0;
    for (let i = this.cap - 1; i >= 0; i--) if (this.busy[i]) { top = i + 1; break; }
    this.geo.setDrawRange(0, top * IPS);
    this.mesh.visible = top > 0;
  }
  /** Before each frame: the size of the picture it is drawn into. (Only what was reshaped is uploaded: three clears the ranges once it has.) */
  frame(w: number, h: number): void { this.uViewport.value.set(w, h); }
  clear(): void {
    for (let i = 0; i < this.cap; i++) { this.busy[i] = 0; this.A[i].x = this.A[i].y = 0; }
    this.live = 0; this.range();
  }
}
