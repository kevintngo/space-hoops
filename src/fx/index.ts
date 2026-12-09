// The effects: what makes a play feel like something. Lightning on a slam dunk above all (a bolt from the roof to the
// rim, struck two or three times over, its branches, arcs crawling over the rim and the board's frame after it, sparks
// thrown from the rim, a cold flash of real light, a kick of the eye); a clean trail
// and fire for a shot let go on the mark (the ball burns as it flies, and goes up in a fireball as it drops through); a warm burst at the rim for any basket; dust and a spark or
// two at his feet when he lands; sparks when the ball strikes steel hard.
//
// Everything is made once (Fx.init) and pooled: four meshes (lines, sparks, glows, fire) and one light, drawn only while
// something is alive. Nothing is allocated as it runs.
//   hoops.Fx.test('dunk' | 'win' | 'perfect' | 'boom' | 'rimout' | 'made' | 'rough' | 'strike' | 'land' | 'cut' | 'stop')
import { Color, HalfFloatType, LinearSRGBColorSpace, PointLight, Scene, Vector3, WebGLRenderTarget } from 'three';
import { LITE } from '../core/device';
import { Sound } from '../core/sound';
import { dice } from '../core/math';
import { GRADE, Post, camera, renderer, scene } from '../engine/post';
import { Match } from '../game/match';
import { Ball, GRAVITY } from '../play/ball';
import type { Baller } from '../play/baller';
import { Court } from '../world/court';
import { N, Strands, path, type Route, type Taper } from './bolt';
import { GLOW, Glows, PUFF } from './glows';
import { Fire, type Flame } from './fire';
import { Sparks } from './sparks';
import { Contact } from './contact';
import { Streak } from './streak';
import { Look, calm as lookCalm } from '../engine/look';

const rnd = dice(70707);
const range = (a: number, b: number): number => a + (b - a) * rnd();
const sign = (): number => (rnd() < 0.5 ? -1 : 1);
const seed = (): number => (rnd() * 4294967296) | 0;
const UP = new Vector3(0, 1, 0);
const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _d = new Vector3(), _m = new Vector3();
/** a dunk's own: where it lands, and the eye's axes there */
const HIT = new Vector3(), HIT2 = new Vector3(), BK = new Vector3(), SD = new Vector3();
const reduced = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

// ---- the palette: cold for lightning (white-hot, then electric blue), warm for steel and for a basket ----
const COLD = { r: 0.55, g: 0.78, b: 1.0 }, ICE = { r: 0.85, g: 0.93, b: 1.0 }, WARM = { r: 1.0, g: 0.58, b: 0.22 }, FIRE = { r: 1.0, g: 0.48, b: 0.14 }, DUST = { r: 1.0, g: 0.9, b: 0.76 };
/** the strokes of a strike: when (s after the first) and how strong. Four in a quarter of a second; more for a dunk that wins. */
const STROKES: readonly (readonly [number, number])[] = [[0, 1], [0.075, 0.62], [0.16, 0.85], [0.26, 0.5]];
const STROKES_BIG: readonly (readonly [number, number])[] = [[0, 1], [0.07, 0.66], [0.15, 0.9], [0.24, 0.6], [0.36, 0.8], [0.47, 0.45]];
const TAPER_BRANCH: Taper = { w0: 0.8, w1: 0.25, i0: 0.95, i1: 0 };
const TAPER_TWIG: Taper = { w0: 0.6, w1: 0.2, i0: 0.75, i1: 0 };
const TAPER_CRAWL: Taper = { ends: 0.2 };
/** how bright the lines are drawn, overall (the bloom takes what is over 1) */
const GAIN = 1.7;

// ======================================================================= a strike: the bolt and its branches ==========
const MAXB = 9;
interface Strike {
  on: boolean; t: number; s: number;
  strokes: readonly (readonly [number, number])[]; stroke: number;
  top: Vector3; end: Vector3; side: Vector3; back: Vector3;
  route: Route; pts: Float32Array; n: number; main: number;
  nb: number; br: Int16Array; brK: Int16Array; brOf: Int8Array; brAlong: Float32Array; brLit: Float32Array; brAt: Float32Array;
  brEnd: Vector3[]; brRoute: Route[]; brPts: Float32Array[]; brN: Int16Array;
}
const mkStrike = (): Strike => ({
  on: false, t: 0, s: 1, strokes: STROKES, stroke: -1, top: new Vector3(), end: new Vector3(), side: new Vector3(), back: new Vector3(),
  route: { rough: 0.09, grow: 1.3, side: new Vector3(), depth: 0.55, coarse: 3, seedA: 1, seedB: 1 }, pts: new Float32Array(N * 3), n: 0, main: -1,
  nb: 0, br: new Int16Array(MAXB).fill(-1), brK: new Int16Array(MAXB), brOf: new Int8Array(MAXB), brAlong: new Float32Array(MAXB), brLit: new Float32Array(MAXB), brAt: new Float32Array(MAXB),
  brEnd: Array.from({ length: MAXB }, () => new Vector3()), brRoute: Array.from({ length: MAXB }, () => ({ rough: 0.13, grow: 1.28, side: new Vector3(), depth: 0.6, coarse: 2, seedA: 1, seedB: 1 })),
  brPts: Array.from({ length: MAXB }, () => new Float32Array(33 * 3)), brN: new Int16Array(MAXB),
});

// ======================================================================= crawling arcs: over the rim, the board ======
const RIM = 0, BOARD = 1, MAXC = 4;
interface Crawl {
  on: boolean; where: number; t: number; dur: number; level: number; count: number; s: number;
  h: Int16Array; next: Float32Array; lv: Float32Array;
}
const mkCrawl = (): Crawl => ({
  on: false, where: RIM, t: 0, dur: 0, level: 1, count: 0, s: 1,
  h: new Int16Array(MAXC).fill(-1), next: new Float32Array(MAXC), lv: new Float32Array(MAXC),
});

// ======================================================================= the trail of a shot let go on the mark =======
const TN = 26;
const trail = { on: false, fade: 0, h: -1, pts: new Float32Array(TN * 3), at: new Float32Array(TN), n: 0, wv: new Float32Array(TN), iv: new Float32Array(TN), age: 0 };

let lines: Strands, sparks: Sparks, glows: Glows, fire: Fire, light: PointLight | null = null, contact: Contact, streak: Streak;
/** each other ball's place the frame before (Look.balls, by its place in the list), to tell how fast it goes */
const ballWas: Vector3[] = [], _bv = new Vector3();
const bufA = new Float32Array(N * 3), bufB = new Float32Array(N * 3);
const strikes = [mkStrike(), mkStrike()];
const crawls = [mkCrawl(), mkCrawl(), mkCrawl(), mkCrawl(), mkCrawl()];
/** the light: how bright now, how fast it falls, its colour */
const lamp = { level: 0, tau: 0.1, colour: new Color() };
/** the wash over the picture, and the eye's kick */
const wash = { level: 0, colour: new Vector3() }, kick = { a: 0, t: 0 };
/** the light a burning ball carries with it, this frame */
let carry = 0;
/** when the last three bright flashes began (none more than three in any second) */
const flashes = [-9, -9, -9];
const spark = { p: new Vector3(), v: new Vector3(), life: 0.5, heat: 1.25, cool: 1.2, width: 1.6, drag: 0.8, grav: GRAVITY, bounce: 0.35, tail: 0.03, cold: true, flicker: 0 };

let hero: Baller | null = null;
/** everyone whose plays are watched (the hero, and his rival when there is one), and what each was doing last frame */
const watched: Baller[] = [], seen = new Map<Baller, { act: string; slam: boolean }>();
let lastAct = '', lastSlam = false, now = 0, dunkAt = -9, perfectShot = false;

/** Reduced motion: what the player asked for (the UI's setting, if there is one), or else what the system asks for; or Fx.calm. */
function calm(): boolean {
  const g = globalThis as unknown as { UI?: { calm?: unknown }; hoops?: { UI?: { calm?: unknown } } }, ui = g.UI ?? g.hoops?.UI;
  return Fx.calm || (ui && typeof ui.calm === 'boolean' ? ui.calm : !!reduced?.matches);
}

/** A bright flash may begin: how much of it is allowed (1, or a fraction once there have been three in the last second). */
function allow(): number {
  let oldest = 0;
  for (let i = 1; i < 3; i++) if (flashes[i] < flashes[oldest]) oldest = i;
  if (now - flashes[oldest] < 1) return 0.25;
  flashes[oldest] = now;
  return 1;
}
/** Light the hall from here for a moment. */
function flash(at: Vector3, c: { r: number; g: number; b: number }, peak: number, tau: number): void {
  if (!light) return;
  if (peak < lamp.level * 0.8) return;
  lamp.level = peak * (calm() ? 0.45 : 1); lamp.tau = tau; lamp.colour.setRGB(c.r, c.g, c.b);
  light.position.copy(at); light.color.copy(lamp.colour);
}

/** Across the eye's view of a place, level (`side`), and from it back towards the eye (`back`). */
function axes(p: Vector3, back: Vector3, side: Vector3): void {
  back.set(camera.position.x - p.x, 0, camera.position.z - p.z);
  if (back.lengthSq() < 1e-6) back.set(0, 0, 1);
  back.normalize();
  side.set(back.z, 0, -back.x);
}

// ---- where the hoop is now (it dips and twists): a place as it was at rest, moved as the rim or the board has moved ----
function onRim(out: Vector3, x: number, y: number, z: number): Vector3 {
  const d = Court.dims;
  return out.set(x, y - d.rim.y, z - d.board.z).applyMatrix4(Court.hoop.matrixWorld);
}
function onBoard(out: Vector3, x: number, y: number, z: number): Vector3 {
  const b = Court.dims.board;
  return out.set(x, y - (b.neck ?? b.y0 + b.h * 0.55), z - (b.z - b.d)).applyMatrix4(Court.head.matrixWorld);
}

// ======================================================================= the strike ===================================
function strike(k: Strike, end: Vector3, s: number, lean: number, delay: number, strokes: readonly (readonly [number, number])[]): void {
  release(k);
  k.on = true; k.t = -delay; k.s = s; k.strokes = strokes; k.stroke = -1; k.end.copy(end);
  axes(end, k.back, k.side);
  // from high above and a little in front of the board (so it never passes behind it), leaning to one side so it crosses the picture
  const H = Math.min(6.6 * s, 9.6 - end.y);
  k.top.copy(end).addScaledVector(k.side, lean * H).addScaledVector(k.back, 0.1 * H);
  k.top.y += H;
  const r = k.route;
  r.side.copy(k.side); r.seedA = seed(); r.seedB = seed();
  k.n = path(k.pts, k.top, end, 6, r);
  const rs = Math.sqrt(s);
  k.main = lines.take(0.22 * rs, 0.017 * rs, 0, 0.2);
  lines.shape(k.main, k.pts, k.n);
  // branches off its upper three quarters, down and out to one side or the other; some fork again
  let total = 0;
  for (let i = 1; i < k.n; i++) total += Math.hypot(k.pts[i * 3] - k.pts[i * 3 - 3], k.pts[i * 3 + 1] - k.pts[i * 3 - 2], k.pts[i * 3 + 2] - k.pts[i * 3 - 1]);
  k.nb = 0;
  const want = Math.round(range(3.5, 5.5) * (s > 1.1 ? 1.4 : 1));
  for (let i = 0; i < want && k.nb < MAXB; i++) {
    const j = k.nb, kk = Math.floor(range(5, 46));
    pt(k.pts, kk, _a); pt(k.pts, Math.min(k.n - 1, kk + 3), _b);
    const sd = sign();
    _d.copy(_b).sub(_a).normalize().addScaledVector(k.side, sd * Math.tan(range(0.45, 0.95))).addScaledVector(k.back, range(-0.35, 0.35)).normalize();
    const len = total * (1 - kk / (k.n - 1)) * range(0.16, 0.4);
    k.brEnd[j].copy(_a).addScaledVector(_d, len);
    k.brEnd[j].y = Math.max(k.brEnd[j].y, end.y + 0.3);
    k.brK[j] = kk; k.brOf[j] = -1; k.brAlong[j] = kk / (k.n - 1); k.brLit[j] = 1; k.brAt[j] = 0;
    const br = k.brRoute[j]; br.side.copy(k.side); br.seedA = seed(); br.seedB = seed();
    k.brN[j] = path(k.brPts[j], _a, k.brEnd[j], 5, br);
    k.br[j] = lines.take(0.16 * rs, 0.009 * rs, 0, 0.1);
    lines.shape(k.br[j], k.brPts[j], k.brN[j], TAPER_BRANCH);
    k.nb++;
    if (len > total * 0.1 && rnd() < 0.6 && k.nb < MAXB) {
      const t = k.nb, tk = Math.floor(range(8, 20));
      pt(k.brPts[j], tk, _a);
      _d.addScaledVector(k.side, -sd * range(0.3, 0.8)).normalize();
      k.brEnd[t].copy(_a).addScaledVector(_d, len * range(0.25, 0.45));
      k.brK[t] = tk; k.brOf[t] = j; k.brAlong[t] = Math.min(0.95, k.brAlong[j] + 0.12); k.brLit[t] = 1; k.brAt[t] = 0;
      const tr = k.brRoute[t]; tr.side.copy(k.side); tr.seedA = seed(); tr.seedB = seed();
      k.brN[t] = path(k.brPts[t], _a, k.brEnd[t], 4, tr);
      k.br[t] = lines.take(0.12 * rs, 0.007 * rs, 0, 0.1);
      lines.shape(k.br[t], k.brPts[t], k.brN[t], TAPER_TWIG);
      k.nb++;
    }
  }
}
const pt = (p: Float32Array, i: number, out: Vector3): Vector3 => out.set(p[i * 3], p[i * 3 + 1], p[i * 3 + 2]);

/** A stroke after the first: the same great shape, a new fine jag; some of the branches again, some not. */
function restroke(k: Strike, level: number): void {
  const r = k.route;
  r.seedB = (Math.imul(r.seedB, 1664525) + 1013904223) | 0;
  path(k.pts, k.top, k.end, 6, r);
  lines.shape(k.main, k.pts, k.n);
  for (let j = 0; j < k.nb; j++) {
    const parentLit = k.brOf[j] < 0 || k.brLit[k.brOf[j]] > 0;
    if (!parentLit || rnd() > 0.55) { k.brLit[j] = 0; continue; }
    const br = k.brRoute[j];
    br.seedB = (Math.imul(br.seedB, 1664525) + 1013904223) | 0;
    pt(k.brOf[j] < 0 ? k.pts : k.brPts[k.brOf[j]], k.brK[j], _a);
    k.brN[j] = path(k.brPts[j], _a, k.brEnd[j], k.brOf[j] < 0 ? 5 : 4, br);
    lines.shape(k.br[j], k.brPts[j], k.brN[j], k.brOf[j] < 0 ? TAPER_BRANCH : TAPER_TWIG);
    k.brLit[j] = level * 0.75; k.brAt[j] = k.t;
  }
  // where it lands, again
  const c = calm() ? 0.5 : 1;
  glows.add({ kind: GLOW, p: k.end, s0: 0.14 * k.s, s1: 0.2 * k.s, life: 0.035, r: ICE.r, g: ICE.g, b: ICE.b, i: 2 * level * c, hot: 1, fade: 3, pull: 0.4 });
  burst(k.end, Math.round((LITE ? 3 : 6) * level), true, 1.5, 4.5, 0.2, 0.45);
  // (the hall's light only ripples with it: one flash, not four)
  lamp.level *= 1 + 0.15 * level;
}

function strikeFrame(k: Strike, dt: number): void {
  if (!k.on) return;
  k.t += dt;
  const t = k.t, S = k.strokes;
  if (t < 0) return;
  while (k.stroke + 1 < S.length && t >= S[k.stroke + 1][0]) { k.stroke++; if (k.stroke > 0) restroke(k, S[k.stroke][1]); }
  let pulse = 0, glow = 0;
  for (let i = 0; i <= k.stroke; i++) { const a = t - S[i][0]; pulse = Math.max(pulse, S[i][1] * Math.exp(-a / 0.03)); glow = Math.max(glow, S[i][1] * Math.exp(-a / 0.055)); }
  const last = S[S.length - 1][0];
  const flow = t < last + 0.02 ? 0.07 : 0.07 * Math.exp(-(t - last - 0.02) / 0.035);
  const after = t < last ? 0.24 : 0.24 * Math.exp(-(t - last) / 0.18);
  const flick = 0.72 + 0.28 * rnd(), g = GAIN * flick * (calm() ? 0.7 : 1);
  // the first stroke comes down as a leader: in a couple of frames, its tip brightest
  const head = Math.min(1, t / 0.035);
  lines.set(k.main, (pulse + flow) * g, Math.max(glow + flow * 0.8, after) * g, head);
  for (let j = 0; j < k.nb; j++) {
    const a = t - k.brAt[j], lit = k.brLit[j];
    const bh = Math.max(0.001, Math.min(1, (head - k.brAlong[j]) / 0.3));
    lines.set(k.br[j], lit * 0.9 * Math.exp(-a / 0.028) * g, lit * 0.8 * Math.exp(-a / 0.065) * g, k.stroke === 0 ? bh : 1);
  }
  if (t > last + 0.45) release(k);
}
function release(k: Strike): void {
  if (!k.on) return;
  k.on = false;
  lines.release(k.main); k.main = -1;
  for (let j = 0; j < k.nb; j++) { lines.release(k.br[j]); k.br[j] = -1; }
  k.nb = 0;
}

// ======================================================================= crawling arcs ================================
function crawl(where: number, count: number, dur: number, delay: number, level: number, s = 1): void {
  const c = crawls.find((x) => !x.on);
  if (!c) return;
  c.on = true; c.where = where; c.t = -delay; c.dur = dur; c.level = level; c.s = s;
  c.count = 0;
  for (let i = 0; i < Math.min(count, MAXC); i++) {
    const h = lines.take(0.075, 0.006, 0, 0.1);
    if (h < 0) break;
    c.h[c.count] = h; c.next[c.count] = range(0, 0.03); c.lv[c.count] = 0; c.count++;
    lines.set(h, 0, 0);
  }
}
const crawlRoute: Route = { rough: 0.32, grow: 1.15, side: new Vector3(), depth: 1, coarse: 1, seedA: 1, seedB: 1 };
/** Put one crawling arc somewhere new. */
function jump(c: Crawl, i: number): void {
  const d = Court.dims, R = d.rim.r, r = crawlRoute;
  r.seedA = seed(); r.seedB = seed();
  let n = 0;
  if (c.where === RIM) {
    // round the rim, from one point on its top to another, arching off the steel
    const facing = Math.atan2(camera.position.z, camera.position.x);
    const th = facing + range(-1.7, 1.7), len = range(0.16, 0.42) * c.s, th2 = th + (sign() * len) / R, y = d.rim.y + d.rim.t * 0.8;
    _a.set(Math.cos(th) * R, y, Math.sin(th) * R); _b.set(Math.cos(th2) * R, y, Math.sin(th2) * R);
    r.side.copy(UP);
    n = path(bufB, _a, _b, len > 0.3 ? 4 : 3, r);
    for (let j = 0; j < n; j++) {
      const u = j / (n - 1), x = bufB[j * 3], z = bufB[j * 3 + 2], l = Math.hypot(x, z) || 1, out = len * 0.22 * Math.sin(Math.PI * u);
      onRim(_c, x + (x / l) * out, bufB[j * 3 + 1] + out * 0.6, z + (z / l) * out);
      bufB[j * 3] = _c.x; bufB[j * 3 + 1] = _c.y; bufB[j * 3 + 2] = _c.z;
    }
  } else {
    // along the board's frame, lifting off the glass
    const b = d.board, w = b.w / 2, lo = b.y0, hi = b.y0 + b.h, per = 2 * (b.w + b.h);
    const u0 = rnd() * per, len = range(0.22, 0.55) * c.s;
    frame(_a, u0, w, lo, hi, b.z); frame(_b, u0 + sign() * len, w, lo, hi, b.z);
    r.side.set(0.7, 0.7, 0.15).normalize();
    n = path(bufB, _a, _b, len > 0.35 ? 4 : 3, r);
    for (let j = 0; j < n; j++) {
      const u = j / (n - 1);
      onBoard(_c, bufB[j * 3], bufB[j * 3 + 1], bufB[j * 3 + 2] + 0.015 + len * 0.18 * Math.sin(Math.PI * u));
      bufB[j * 3] = _c.x; bufB[j * 3 + 1] = _c.y; bufB[j * 3 + 2] = _c.z;
    }
  }
  lines.shape(c.h[i], bufB, n, TAPER_CRAWL);
}
/** A point so far round the board's frame (from its lower left corner, up the left side first). */
function frame(out: Vector3, u: number, w: number, lo: number, hi: number, z: number): Vector3 {
  const h = hi - lo, per = 2 * (2 * w + h);
  u = ((u % per) + per) % per;
  if (u < h) return out.set(-w, lo + u, z);
  if ((u -= h) < 2 * w) return out.set(-w + u, hi, z);
  if ((u -= 2 * w) < h) return out.set(w, hi - u, z);
  return out.set(w - (u - h), lo, z);
}
function crawlFrame(c: Crawl, dt: number): void {
  if (!c.on) return;
  c.t += dt;
  if (c.t < 0) return;
  const k = Math.min(1, c.t / c.dur), env = k < 0.5 ? 1 : Math.max(0, 1 - (k - 0.5) / 0.5);
  const g = GAIN * c.level * (calm() ? 0.6 : 1);
  for (let i = 0; i < c.count; i++) {
    if (c.t >= c.next[i]) { jump(c, i); c.next[i] = c.t + range(0.03, 0.075); c.lv[i] = rnd() < 0.2 ? 0 : range(0.45, 1); }
    const f = c.lv[i] * env * g * (0.6 + 0.4 * rnd());
    lines.set(c.h[i], f, f * 0.85);
  }
  if (k >= 1) stopCrawl(c);
}
function stopCrawl(c: Crawl): void {
  if (!c.on) return;
  c.on = false;
  for (let i = 0; i < c.count; i++) { lines.release(c.h[i]); c.h[i] = -1; }
  c.count = 0;
}

// ======================================================================= sparks, in a spray ===========================
/** A spray of sparks from a place: `cold` (lightning) or warm (steel), so fast, living so long, thrown up and out. */
function burst(at: Vector3, n: number, cold: boolean, v0: number, v1: number, l0: number, l1: number, dir: Vector3 | null = null, spread = 1, up = 0.6, width = 1.5): void {
  const o = spark;
  for (let i = 0; i < n; i++) {
    _d.set(range(-1, 1), range(-1, 1), range(-1, 1));
    if (_d.lengthSq() < 1e-4) _d.set(0, 1, 0);
    _d.normalize();
    if (dir) _d.multiplyScalar(spread).add(dir);
    _d.y += up;
    _d.normalize();
    o.p.copy(at); o.v.copy(_d).multiplyScalar(range(v0, v1));
    o.life = range(l0, l1); o.heat = range(1.15, 1.32); o.cool = cold ? 1.0 : 1.5; o.width = width * range(0.75, 1.25);
    o.drag = 0.9; o.grav = GRAVITY; o.bounce = 0.38; o.tail = 0.028; o.cold = cold; o.flicker = cold ? 0.25 : 0;
    sparks.spawn(o);
  }
}

// ======================================================================= the finishing pass's share ===================
/** The shade under the players and the ball; and, for the picture's grade, where the play is and where the pen ends (look.ts). */
function smear(p: Vector3, r: number, v: Vector3): void {
  const s = v.length(), k = Math.min(1, Math.max(0, (s - Look.streakFrom) / (Look.streakFull - Look.streakFrom)));
  if (k > 0) streak.add(p, r, v, Look.streakFor * (0.5 + 0.5 * k), k * k * (3 - 2 * k) * Look.streakBy);
}
function lookFrame(d: typeof Court.dims, dt: number): void {
  // each ball flying fast leaves a smear (not in reduced motion)
  streak.begin();
  const smears = Look.streak && !lookCalm() && !LITE;
  if (smears && !Ball.held) smear(Ball.pos, Ball.r, Ball.vel);
  Look.balls.forEach((o, i) => {
    const was = ballWas[i] ?? (ballWas[i] = o.pos.clone());
    _bv.copy(o.pos).sub(was).multiplyScalar(1 / Math.max(dt, 1e-3));
    was.copy(o.pos);
    // (a jump of more than a metre in a frame is the ball being put somewhere, not flying)
    if (smears && !o.held && dt > 0 && _bv.length() * dt < 1 && o.pos.distanceToSquared(Ball.pos) > 1e-4) smear(o.pos, o.r, _bv);
  });
  streak.end();
  contact.begin();
  let n = 0;
  _m.set(0, 0, 0);
  for (const b of watched) {
    if (!b.body.root.visible) continue;
    contact.add(b.pos, 0, 0.62, 0.8);
    _m.x += b.pos.x; _m.y += 1.0 + b.pos.y; _m.z += b.pos.z; n++;
  }
  if (!Ball.held) contact.add(Ball.pos, -Ball.r, 0.19, 0.5);
  for (const o of Look.balls) if (!o.held) contact.add(o.pos, -o.r, o.r * 1.27, 0.5);
  contact.end();
  // the play: the middle of the players, drawn a little toward the ball
  if (n > 0) { _m.multiplyScalar(1 / n); Look.at.copy(_m).lerp(Ball.pos, 0.3); Look.atOn = true; } else Look.atOn = false;
  // the pen: inside its rails, up to a little over the board; out of the window is the outside
  const w = d.walk, top = d.board.y0 + d.board.h + 0.6;
  Look.lo.set(-w.x - 0.3, -1, w.z0 - 0.4); Look.hi.set(w.x + 0.3, top, w.z1 + 0.4);
  const win = d.marks.window;
  Look.outZ = win ? win[2] + 0.05 : -1e4;
}

// ======================================================================= the effects =================================
export const Fx = {
  /** reduced motion, asked for here (the UI's own setting, globalThis.UI.calm, is read too when there is one): flashes and the kick toned right down */
  calm: false,

  init(): void {
    lines = new Strands(LITE ? 20 : 28);
    sparks = new Sparks(LITE ? 120 : 320, rnd);
    glows = new Glows(48, rnd);
    fire = new Fire(LITE ? 100 : 220, rnd, LITE ? 3 : 4);
    contact = new Contact();
    streak = new Streak();
    // everything compiled (and its buffers made) now, drawn once into a scrap of a picture, so nothing waits on the first dunk
    const warm = new Scene();
    warm.add(lines.mesh, sparks.mesh, glows.mesh, fire.mesh, contact.mesh, streak.mesh);
    streak.mesh.visible = true;
    const h = lines.take(0.1, 0.01); lines.shape(h, bufA, 2); lines.set(h, 0, 0);
    spark.p.set(0, -50, 0); spark.v.set(0, 0, 0); sparks.spawn(spark); sparks.frame(0, 0);
    glows.add({ kind: GLOW, p: _a.set(0, -50, 0), s0: 0.01, life: 1, r: 0, g: 0, b: 0, i: 0 }); glows.frame(0);
    fire.once(_a, 0.01, 0, 0, 0, 0, 0, 0, 0); fire.frame(0);
    for (const m of [lines.mesh, sparks.mesh, glows.mesh, fire.mesh]) m.visible = true;
    const rt = new WebGLRenderTarget(4, 4, { type: HalfFloatType, colorSpace: LinearSRGBColorSpace, depthBuffer: true });
    const was = renderer.getRenderTarget();
    renderer.setRenderTarget(rt); renderer.render(warm, camera); renderer.setRenderTarget(was);
    rt.dispose();
    lines.clear(); sparks.clear(); glows.clear(); fire.clear();
    scene.add(lines.mesh, sparks.mesh, glows.mesh, fire.mesh, contact.mesh, streak.mesh);
    // the light every effect lends the hall (not on a light machine: a light more is a cost in every surface)
    if (!LITE) { light = new PointLight(0xffffff, 0, 18, 2); light.castShadow = false; scene.add(light); }
  },
  /** what it is made of (for looking at from the console) */
  get parts() { return { lines, sparks, glows, fire, light, lamp, strikes, crawls, trail, blaze }; },
  /** whose plays to watch (the hero's) */
  watch(b: Baller): void { if (!hero) hero = b; if (!watched.includes(b)) watched.push(b); },
  /** stop watching someone (a rival who has left the court) */
  unwatch(b: Baller): void { const i = watched.indexOf(b); if (i >= 0) watched.splice(i, 1); seen.delete(b); },

  /** Everything gone at once (a level changing). */
  clear(): void {
    for (const k of strikes) release(k);
    for (const c of crawls) stopCrawl(c);
    trailStop(true);
    lines.clear(); sparks.clear(); glows.clear(); fire.clear();
    lamp.level = 0; if (light) light.intensity = 0;
    wash.level = 0; kick.a = 0; perfectShot = false; dunkAt = -9; blaze.on = 0; licks = 0; carry = 0;
    Sound.fireOut();
  },

  frame(dt: number, time: number): void {
    now = time;
    const d = Court.dims;
    if (!d) return;
    lines.frame(Post.w, Post.h);
    sparks.uViewport.value.set(Post.w, Post.h); sparks.uPx.value = Post.h / 1080;
    for (const b of watched) this.look(b);
    for (const k of strikes) strikeFrame(k, dt);
    for (const c of crawls) crawlFrame(c, dt);
    trailFrame(dt);
    carry = 0;
    blazeFrame(dt);
    licksFrame(dt);
    fire.frame(dt);
    sparks.frame(dt, time);
    glows.frame(dt);
    lookFrame(d, dt);
    // the light falls away; the wash over the picture too; the eye's kick springs back
    if (light) {
      lamp.level *= Math.exp(-dt / lamp.tau);
      if (lamp.level < 0.05) lamp.level = 0;
      // a burning ball lights what it passes (and him, as it leaves his hands)
      if (carry > lamp.level) { lamp.level = carry; lamp.tau = 0.08; lamp.colour.setRGB(FIRE.r, FIRE.g, FIRE.b); light.color.copy(lamp.colour); light.position.copy(Ball.pos).y += 0.3; }
      light.intensity = lamp.level;
    }
    if (wash.level > 1e-3) {
      GRADE.uFlash.value.addScaledVector(wash.colour, wash.level);
      wash.level *= Math.exp(-dt / 0.085);
    }
    if (kick.a > 1e-3) {
      kick.t += dt;
      const e = Math.exp(-kick.t / 0.09), k = kick.a * e;
      camera.position.y -= 0.075 * k * Math.cos(kick.t * 36);
      camera.rotateZ(0.006 * k * Math.sin(kick.t * 29));
      if (e < 0.01) kick.a = 0;
    }
  },

  /** What the hero is doing: the moment of a dunk, a landing. */
  look(h: Baller): void {
    const act = h.act;
    let was = seen.get(h);
    if (!was) seen.set(h, was = { act: '', slam: false });
    lastAct = was.act; lastSlam = was.slam;
    // the strike as it goes down
    const slam = act === 'dunk' && h.slammed;
    if (slam && !lastSlam) { this.dunk(Match.winner() >= 0, h); if (calm()) h.shake *= 0.3; }
    lastSlam = slam;
    if (act !== lastAct) {
      // (dust on a cut or a pull-up did not read at the game's distance, so only landings raise it)
      if (act === 'land') scuff(h, lastAct === 'dunk' ? 2 : 1);
    }
    if (Ball.held) perfectShot = false;
    lastAct = act;
    was.act = act; was.slam = lastSlam;
  },

  /** THE SLAM: lightning strikes the hoop. `big`: the dunk that wins the game. */
  dunk(big = false, by?: Baller): void {
    // its sound, in the frame of the first stroke (quieter the further the dunker is from the player)
    Sound.slam(big, by && hero && by !== hero ? by.pos.distanceTo(hero.pos) : 0);
    const d = Court.dims, s = big ? 1.3 : 1, quiet = calm();
    dunkAt = now;
    // it lands on the rim, on the side towards the eye
    axes(_m.set(0, d.rim.y, 0), BK, SD);
    const th = Math.atan2(BK.z, BK.x) + sign() * range(0.35, 0.9), lean = sign() * range(0.32, 0.55);
    onRim(HIT, Math.cos(th) * d.rim.r, d.rim.y + d.rim.t, Math.sin(th) * d.rim.r);
    strike(strikes[0], HIT, s, lean, 0, big ? STROKES_BIG : STROKES);
    if (big) strike(strikes[1], onRim(HIT2, -Math.cos(th) * d.rim.r, d.rim.y + d.rim.t, -Math.sin(th) * d.rim.r), 0.85, -lean, 0.13, STROKES);
    // then the steel is alive with it for a moment
    crawl(RIM, big ? 4 : 3, 0.8 * s, 0.03, 1, s);
    crawl(BOARD, big ? 3 : 2, 0.7 * s, 0.05, 0.9, s);
    // sparks thrown off the rim, falling to the deck
    burst(HIT, Math.round((LITE ? 18 : 44) * s), true, 2, 6.5 * Math.sqrt(s), 0.7, 1.3, BK, 1.1, 0.7, 1.7);
    burst(HIT, Math.round((LITE ? 6 : 14) * s), false, 1, 3.5, 0.35, 0.7, null, 1, 0.3, 1.3);
    // where it lands: a white heart for two frames, small and gone (his slam and his hang are the point, and must read)
    glows.add({ kind: GLOW, p: HIT, s0: 0.2 * s, s1: 0.26 * s, life: 0.04, r: ICE.r, g: ICE.g, b: ICE.b, i: (quiet ? 1.5 : 3) * s, hot: 1, fade: 3, pull: 0.4 });
    // the shock reaching the deck: dust thrown out low from under the hoop
    kick_dust(onRim(_m, 0, d.rim.y, 0), LITE ? 6 : 12, 2.6 * s, 0.6);
    // a cold flash of real light over the hall, a little wash over the picture, and the eye knocked
    const ok = allow();
    _m.copy(HIT).addScaledVector(BK, 1.2).y += 2.4;
    flash(_m, COLD, (big ? 150 : 110) * ok, 0.17);
    wash.colour.set(COLD.r, COLD.g, COLD.b);
    wash.level = Math.max(wash.level, (big ? 0.45 : 0.35) * ok * (quiet ? 0.3 : 1));
    kick.a = (big ? 1.3 : 1) * (quiet ? 0.2 : 1); kick.t = 0;
  },

  /** A shot has left his hand: how true. On the mark the ball catches fire. */
  release(kind: 'perfect' | 'near' | 'off'): void {
    perfectShot = kind === 'perfect';
    if (perfectShot) ignite();
  },

  /** The ball has dropped through. */
  through(clean: boolean): void {
    const d = Court.dims;
    trailStop(false);
    if (now - dunkAt < 0.5) return;
    // a ball on fire goes up in a fireball
    if (perfectShot && blaze.on === 1) { perfectShot = false; explode(); return; }
    const k = clean ? 1 : 0.55;
    // warm, at the rim
    onRim(_a, 0, d.rim.y + 0.04, 0);
    glows.add({ kind: GLOW, p: _a, s0: 0.55, s1: 1.2, life: 0.4, r: WARM.r, g: WARM.g, b: WARM.b, i: 2 * k, hot: 0.6, fade: 2, pull: 0.5 });
    for (let i = 0, n = Math.round((LITE ? 8 : 16) * k); i < n; i++) {
      const th = rnd() * Math.PI * 2;
      _a.set(Math.cos(th) * d.rim.r, d.rim.y + 0.02, Math.sin(th) * d.rim.r);
      _b.set(Math.cos(th), 0.2, Math.sin(th));
      burst(_a, 1, false, 1.4, 3.2, 0.4, 0.7, _b, 0.5, 0.9, 1.9);
    }
    _a.set(0, d.rim.y + 0.3, 1.7);
    flash(_a, WARM, 14 * k, 0.14);
    perfectShot = false;
  },

  /** The ball has struck something: hard on steel, it throws a few sparks. */
  strike(stuff: string, hard: number, at: Vector3): void {
    if (stuff !== 'floor') trailStop(false);
    // a ball on fire that hits the hoop may yet drop; anything else puts it out
    if (blaze.on === 1) { if (stuff === 'rim' || stuff === 'board' || stuff === 'steel') { if (blaze.doubt < 0) blaze.doubt = 0.9; } else gutter(); }
    if ((stuff !== 'rim' && stuff !== 'steel') || hard < 2.2) return;
    const d = Court.dims, r = Ball.r;
    // where it touched: the nearest point of the rim, or the side it bounced away from
    if (stuff === 'rim') {
      const l = Math.hypot(at.x, at.z) || 1;
      _a.set((at.x / l) * d.rim.r, d.rim.y, (at.z / l) * d.rim.r).sub(at).normalize();
    } else _a.copy(Ball.vel).normalize().negate();
    _a.multiplyScalar(r).add(at);
    _b.copy(Ball.vel).normalize();
    const n = Math.max(2, Math.min(LITE ? 5 : 9, Math.round((hard - 1.8) * 1.6)));
    burst(_a, n, false, 1.4, 2 + hard * 0.45, 0.22, 0.5, _b, 0.8, 0.2, 1.7);
    glows.add({ kind: GLOW, p: _a, s0: 0.12, s1: 0.22, life: 0.08, r: WARM.r, g: WARM.g, b: WARM.b, i: 1.6, hot: 1, fade: 2 });
  },

  /** Fire an effect by hand, at a sensible place (from the console: hoops.Fx.test('dunk')). */
  test(name: string): string {
    const h = hero;
    switch (name) {
      case 'dunk': this.dunk(false); return 'the slam';
      case 'win': this.dunk(true); return 'the slam that wins';
      case 'boom': explode(); return 'the fireball at the hoop';
      case 'rimout': if (!h) return 'nobody to shoot'; shootFrom(h, -0.24, 0.1); this.release('perfect'); return 'a ball on fire off the front of the rim';
      case 'made': perfectShot = false; dunkAt = -9; this.through(true); return 'a clean basket';
      case 'rough': perfectShot = false; dunkAt = -9; this.through(false); return 'a basket off the rim';
      case 'strike': {
        const d = Court.dims;
        Ball.vel.set(0.5, 3, 2.5);
        this.strike('rim', 7, _c.set(0.1, d.rim.y + 0.12, d.rim.r + 0.1));
        return 'the ball on the rim, hard';
      }
      case 'land': case 'cut': case 'stop': if (h) scuff(h, name === 'land' ? 2 : name === 'cut' ? 0 : 3); return 'at his feet';
      case 'perfect': {
        if (!h) return 'nobody to shoot';
        shootFrom(h, 0, 0);
        this.release('perfect');
        return 'a shot on the mark';
      }
    }
    return 'dunk, win, perfect, boom, rimout, made, rough, strike, land, cut, stop';
  },
};


// ======================================================================= the trail ====================================
function trailStart(): void {
  trailStop(true);
  trail.h = lines.take(0.1, 0.012, 1, 0);
  if (trail.h < 0) return;
  trail.on = true; trail.fade = 1; trail.n = 0; trail.age = 0;
}
function trailStop(hard: boolean): void {
  if (hard) { if (trail.h >= 0) lines.release(trail.h); trail.h = -1; trail.on = false; trail.fade = 0; return; }
  trail.on = false;
}
function trailFrame(dt: number): void {
  if (trail.h < 0) return;
  trail.age += dt;
  if (!trail.on || Ball.held || trail.age > 2.5) { trail.on = false; trail.fade -= dt / 0.25; if (trail.fade <= 0) { trailStop(true); return; } }
  const P = trail.pts, A = trail.at, p = Ball.pos;
  // a point every frame the ball has moved, while it flies: the oldest are let go after a third of a second
  if (trail.on) {
    const j = trail.n - 1;
    if (trail.n === 0 || Math.hypot(P[j * 3] - p.x, P[j * 3 + 1] - p.y, P[j * 3 + 2] - p.z) > 0.03) {
      if (trail.n === TN) { P.copyWithin(0, 3); A.copyWithin(0, 1); trail.n--; }
      const i = trail.n++;
      P[i * 3] = p.x; P[i * 3 + 1] = p.y; P[i * 3 + 2] = p.z; A[i] = trail.age;
    }
  }
  let drop = 0;
  while (drop < trail.n - 2 && trail.age - A[drop] > 0.32) drop++;
  if (drop) { P.copyWithin(0, drop * 3, trail.n * 3); A.copyWithin(0, drop, trail.n); trail.n -= drop; }
  if (trail.n < 2) { lines.set(trail.h, 0, 0); return; }
  // narrow and faint at its tail, full at the ball
  const n = trail.n;
  for (let i = 0; i < n; i++) { const u = i / (n - 1), a = Math.max(0, 1 - (trail.age - A[i]) / 0.32); trail.wv[i] = 0.15 + 0.85 * u; trail.iv[i] = a * a * u; }
  lines.wv = trail.wv; lines.iv = trail.iv;
  lines.shape(trail.h, P, n);
  lines.wv = null; lines.iv = null;
  const f = Math.max(0, trail.fade) * GAIN;
  lines.set(trail.h, 0.55 * f, 0.6 * f);
}

// ======================================================================= fire: a shot let go on the mark ==============
/** the ball's fire: 0 out, 1 burning, 2 going out; how long it has burned; how long it has been going out; how long it
 *  may sit on the hoop before it is given up (below 0: it has not touched it); what is owed of flame, smoke and embers */
const blaze = { on: 0, t: 0, g: 0, doubt: -1, acc: 0, smoke: 0, embers: 0 };
/** the fireball's middle, and the eye's axes there */
const BOOM = new Vector3(), BBK = new Vector3(), BSD = new Vector3();
/** how long flame still runs round the rim and up the net */
let licks = 0;
const F: Flame = {
  p: new Vector3(), v: new Vector3(), life: 0.5, delay: 0, s0: 0.1, s1: 0.3, ease: 1.6, rot: 0, spin: 0, heat: 1.2, cool: 2.4, soot: 0.3, sootAt: 0.6,
  a: 0.8, fadeIn: 0.03, fade: 1.2, buoy: 1.5, drag: 2, roll: 0, cx: 0, cz: 0, rr: 1, pull: 0.4, cap: 0,
};
/** the flame to its defaults, before it is shaped */
function flame(): Flame {
  F.v.set(0, 0, 0); F.delay = 0; F.ease = 1.6; F.rot = rnd() * 6.283; F.spin = range(-3, 3); F.heat = 1.2; F.cool = 2.4; F.soot = 0.3; F.sootAt = 0.6;
  F.a = 0.8; F.fadeIn = 0.03; F.fade = 1.2; F.buoy = 1.5; F.drag = 2; F.roll = 0; F.rr = 1; F.pull = 0.4;
  // (in calm, no flame ever looks white)
  F.cap = calm() ? 0.78 : 0;
  return F;
}
/** a way at random, `up` of it upward */
function any(out: Vector3, up: number): Vector3 {
  do out.set(range(-1, 1), range(-1, 1), range(-1, 1)); while (out.lengthSq() > 1 || out.lengthSq() < 1e-3);
  out.normalize(); out.y += up;
  return out.normalize();
}

/** On the mark: the ball catches fire in his hands, in the frame the key comes up. */
function ignite(): void {
  const quiet = calm(), q = quiet ? 0.7 : 1, p = Ball.pos;
  Sound.fire();
  blaze.on = 1; blaze.t = 0; blaze.g = 0; blaze.doubt = -1; blaze.acc = 0; blaze.smoke = 0; blaze.embers = 0;
  // a hot flash, small and gone at once (his Perfect is drawn beside him), and flame thrown off the ball
  glows.add({ kind: GLOW, p, s0: 0.26 * q, s1: 0.42 * q, life: quiet ? 0.2 : 0.08, r: 1, g: quiet ? 0.55 : 0.82, b: quiet ? 0.18 : 0.5, i: quiet ? 1 : 2.4, hot: quiet ? 0 : 1, fadeIn: quiet ? 0.06 : 0.01, fade: 2, pull: 0.6 });
  for (let i = 0, n = LITE ? 6 : 12; i < n; i++) {
    const f = flame(); any(_d, 0.4);
    f.p.copy(p).addScaledVector(_d, 0.08); f.v.copy(_d).multiplyScalar(range(1.6, 3.2) * q).addScaledVector(Ball.vel, 0.3);
    f.life = range(0.16, 0.3); f.s0 = 0.08 * q; f.s1 = range(0.2, 0.3) * q; f.heat = 1.35; f.cool = 2.2; f.drag = 5; f.buoy = 2; f.a = 0.85;
    fire.spawn(f);
  }
  burst(p, LITE ? 4 : 8, false, 1.5, 3.5, 0.2, 0.4, null, 1, 0.4, 1.2);
  flash(p, FIRE, 30, 0.12);
  trailStart();
}

/** The ball burning as it flies: flame shed behind it, a thin line of smoke, embers; its own white-yellow heart. */
function blazeFrame(dt: number): void {
  if (!blaze.on) return;
  blaze.t += dt;
  if (blaze.on === 1) {
    if (Ball.held || blaze.t > 4) gutter();
    else if (blaze.doubt >= 0) {
      // it has touched the hoop: given up once it has had its chance, or is plainly away from it
      const d = Court.dims, off = Math.hypot(Ball.pos.x, Ball.pos.z);
      if ((blaze.doubt -= dt) < 0 || off > d.rim.r + 0.55 || Ball.pos.y < d.rim.y - 0.45) gutter();
    }
  }
  let k = 1;
  if (blaze.on === 2) { blaze.g += dt; k = 1 - blaze.g / 0.55; if (k <= 0) { blaze.on = 0; return; } }
  const p = Ball.pos, v = Ball.vel, quiet = calm(), q = quiet ? 0.75 : 1, slow = quiet ? 1.3 : 1;
  // flame: let go where the ball is, they stay behind it as it goes, and lick and curl up as they cool
  blaze.acc += (LITE ? 45 : 95) * k * dt;
  for (; blaze.acc >= 1; blaze.acc--) {
    const f = flame(); any(_d, 0.3);
    f.p.copy(p).addScaledVector(_d, range(0, 0.07)); f.v.copy(v).multiplyScalar(0.12).addScaledVector(_d, range(0.2, 0.6)); f.v.y += 0.8;
    f.life = range(0.24, 0.42) * slow; f.s0 = 0.12 * q; f.s1 = range(0.28, 0.4) * q * (0.5 + 0.5 * k); f.ease = 1.4;
    f.heat = range(1.05, 1.3) * (0.6 + 0.4 * k); f.cool = 2.6; f.soot = 0.45; f.sootAt = 0.55; f.buoy = 1.6; f.drag = 2.5; f.a = 0.75; f.spin = range(-4, 4);
    fire.spawn(f);
  }
  // a thin dark line of smoke along its arc (thicker as it goes out)
  blaze.smoke += (LITE ? 12 : 28) * (blaze.on === 2 ? 2 : 1) * dt;
  for (; blaze.smoke >= 1; blaze.smoke--) {
    const f = flame();
    f.p.copy(p); f.v.copy(v).multiplyScalar(0.05); f.v.y += 0.3;
    f.life = range(0.7, 1.0); f.s0 = 0.06; f.s1 = range(0.18, 0.26); f.heat = 0.15; f.cool = 2; f.soot = 0.8; f.sootAt = -1; f.a = 0.42; f.fadeIn = 0.08; f.fade = 1.4; f.buoy = 0.5; f.drag = 1.5; f.spin = range(-1, 1);
    fire.spawn(f);
  }
  // embers shed along the arc, falling to the deck
  blaze.embers += (LITE ? 8 : 22) * k * dt;
  for (; blaze.embers >= 1; blaze.embers--) {
    const o = spark; any(_d, 0.2);
    o.p.copy(p).addScaledVector(_d, Ball.r); o.v.copy(v).multiplyScalar(range(0.05, 0.25)).addScaledVector(_d, range(0.4, 1.4));
    o.life = range(0.5, 0.9); o.heat = range(1.1, 1.3); o.cool = 1.6; o.width = range(0.9, 1.3); o.drag = 1.2; o.grav = GRAVITY * 0.5; o.bounce = 0.3; o.tail = 0.025; o.cold = false; o.flicker = 0.3;
    sparks.spawn(o);
  }
  // its heart, white-yellow on the ball, and a body of flame round it
  const cap = quiet ? 0.78 : 0;
  fire.once(p, 0.22 * q * (0.5 + 0.5 * k), now * 3.1, blaze.t, 0.37, 1.55 * k, 0, 1, 0.9, cap);
  fire.once(p, 0.4 * q * k, -now * 2.3, blaze.t * 1.3, 0.71, 1.0 * k, 0.15, 0.8, 0.5, cap);
  if (!LITE) carry = 9 * k;
}

/** A ball on fire that will not drop: it gutters, smokes and is out. */
function gutter(): void {
  if (blaze.on !== 1) return;
  blaze.on = 2; blaze.g = 0;
  trailStop(false);
  Sound.fireHiss();
  for (let i = 0, n = LITE ? 3 : 6; i < n; i++) {
    const f = flame(); any(_d, 0.8);
    f.p.copy(Ball.pos).addScaledVector(_d, 0.1); f.v.copy(_d).multiplyScalar(0.5); f.v.y += 0.6;
    f.life = range(0.8, 1.1); f.s0 = 0.12; f.s1 = range(0.4, 0.55); f.heat = 0.35; f.cool = 3; f.soot = 0.9; f.sootAt = -1; f.a = 0.5; f.fadeIn = 0.06; f.fade = 1.5; f.buoy = 1; f.drag = 2;
    fire.spawn(f);
  }
  burst(Ball.pos, LITE ? 3 : 6, false, 0.8, 2, 0.2, 0.4, null, 1, 0.8, 1);
}

/** THE FIREBALL: a ball on fire has dropped through the net. */
function explode(): void {
  const d = Court.dims, quiet = calm(), q = quiet ? 0.7 : 1, slow = quiet ? 0.65 : 1;
  blaze.on = 0; trailStop(false);
  Sound.fireBoom();
  onRim(BOOM, 0, d.rim.y + 0.12, 0);
  axes(BOOM, BBK, BSD);
  BOOM.addScaledVector(BBK, 0.2);
  // its heart: white, for a moment only, then orange round it
  // (calm: no white heart, an orange one no bigger than the rim, swelling and fading)
  if (quiet) glows.add({ kind: GLOW, p: BOOM, s0: 0.2, s1: 0.28, life: 0.5, r: FIRE.r, g: FIRE.g * 0.9, b: FIRE.b, i: 0.9, hot: 0, fadeIn: 0.2, fade: 1.5, pull: 0.5 });
  else glows.add({ kind: GLOW, p: BOOM, s0: 0.5, s1: 1.0, life: 0.12, r: 1, g: 0.9, b: 0.72, i: 4.5, hot: 1.2, fade: 2, pull: 0.5 });
  glows.add({ kind: GLOW, p: BOOM, s0: 1.4 * q, s1: 3.0 * q, life: 0.5 / slow, r: FIRE.r, g: FIRE.g, b: FIRE.b, i: quiet ? 0.45 : 0.8, hot: 0, fadeIn: quiet ? 0.25 : 0.01, fade: 2, pull: 0.5 });
  // the fireball: flame thrown up and out, held back by the air, its middle rising fastest so it rolls up into a cap,
  // white to yellow to orange to red as it cools, and to soot
  for (let i = 0, n = LITE ? 20 : 52; i < n; i++) {
    const f = flame(); any(_d, 0.45);
    f.p.copy(BOOM).addScaledVector(_d, range(0, 0.35));
    f.v.copy(_d).multiplyScalar(range(3.2, 9) * slow * (quiet ? 0.8 : 1));
    f.life = range(0.7, 1.25) / slow; f.s0 = 0.3 * q; f.s1 = range(1.0, 1.7) * q; f.ease = quiet ? 1.2 : 2.4;
    f.heat = range(1.1, 1.45); f.cool = 3.1; f.soot = 0.9; f.sootAt = 0.5; f.a = range(0.5, 0.75); f.fadeIn = quiet ? 0.3 : 0.02; f.fade = 1.4;
    f.buoy = 2.2 * slow; f.drag = 2.7; f.roll = 4 * slow; f.cx = BOOM.x; f.cz = BOOM.z; f.rr = 1.8 * q;
    // each billow rolls the way it is thrown (over its top, away from the middle)
    f.spin = (_d.x * BSD.x + _d.z * BSD.z >= 0 ? -1 : 1) * range(1.2, 2.6) * slow; f.pull = 0.45;
    fire.spawn(f);
  }
  // soot billows, after it and above it, rising and thinning: gone in two seconds
  for (let i = 0, n = LITE ? 5 : 12; i < n; i++) {
    const f = flame(); any(_d, 1.2);
    f.delay = range(0.12, 0.35); f.p.copy(BOOM).addScaledVector(_d, range(0.2, 0.6)); f.p.y += 0.3;
    f.v.copy(_d).multiplyScalar(range(0.6, 1.4) * slow); f.v.y += 1.6 * slow;
    f.life = range(1.1, 1.6) / slow; f.s0 = 0.6 * q; f.s1 = range(1.6, 2.3) * q; f.ease = 2;
    f.heat = 0.25; f.cool = 3; f.soot = 1; f.sootAt = -1; f.a = 0.42; f.fadeIn = 0.15; f.fade = 1.6; f.buoy = 1.2; f.drag = 1.6; f.spin = range(-0.8, 0.8); f.pull = 0.3;
    fire.spawn(f);
  }
  // flame round the rim and up the net, for a moment
  licks = 0.6;
  // embers, a shower raining onto the deck, bouncing once
  for (let i = 0, n = Math.round((LITE ? 30 : 90) * q); i < n; i++) {
    const o = spark; any(_d, 0.55);
    o.p.copy(BOOM).addScaledVector(_d, range(0.1, 0.4)); o.v.copy(_d).multiplyScalar(range(2.5, 8) * slow);
    o.life = range(1.0, 2.0); o.heat = range(1.15, 1.35); o.cool = 1.5; o.width = range(1.1, 1.9); o.drag = 0.7; o.grav = GRAVITY * 0.75; o.bounce = 0.35; o.tail = 0.03; o.cold = false; o.flicker = 0.25;
    sparks.spawn(o);
  }
  // the shock: dust thrown out low along the deck below it
  kick_dust(BOOM, LITE ? 7 : 14, 3.2 * slow, 0.75);
  // the hall thrown orange for a beat, the picture washed (not in calm), the eye knocked
  const ok = allow();
  _m.copy(BOOM).addScaledVector(BBK, 1.4).y += 0.8;
  flash(_m, FIRE, (quiet ? 70 : 220) * ok, quiet ? 0.5 : 0.33);
  wash.colour.set(1, 0.55, 0.2);
  wash.level = quiet ? 0 : Math.max(wash.level, 0.5 * ok);
  kick.a = quiet ? 0 : 1.4; kick.t = 0;
}

/** Flame running round the rim and licking up the net, for a moment after the fireball. */
function licksFrame(dt: number): void {
  if (licks <= 0) return;
  licks -= dt;
  const d = Court.dims, k = Math.max(0, licks / 0.6), top = d.rim.y, foot = (d.net.y0 ?? d.rim.y - d.rim.t) - d.net.len;
  blaze.acc += (LITE ? 30 : 70) * k * dt;
  for (; blaze.acc >= 1; blaze.acc--) {
    const th = rnd() * 6.283, onNet = rnd() < 0.5, u = onNet ? rnd() : 0;
    const r = d.rim.r + (d.net.r1 - d.rim.r) * u, y = onNet ? top - (top - foot) * u : top + d.rim.t;
    const f = flame();
    onRim(f.p, Math.cos(th) * r, y, Math.sin(th) * r);
    f.v.set(Math.cos(th) * 0.3, range(0.8, 1.6), Math.sin(th) * 0.3);
    f.life = range(0.25, 0.45); f.s0 = 0.06; f.s1 = range(0.16, 0.24); f.heat = range(1.0, 1.3); f.cool = 2.2; f.soot = 0.3; f.sootAt = 0.6; f.buoy = 3; f.drag = 2; f.a = 0.85; f.pull = 0.6; f.spin = range(-2, 2);
    fire.spawn(f);
  }
}

/** A shot on the mark from where he stands (for testing): `along` it falls short (-) or long (+), `across` to one side. */
function shootFrom(h: Baller, along: number, across: number): void {
  h.has = false; h.noPick = 3;
  const d = Court.dims, p = Ball.pos;
  p.set(h.pos.x, 2.1, h.pos.z);
  const dist = Math.max(0.5, Math.hypot(p.x, p.z)), T = 0.6 + 0.085 * dist, ax = -p.x / dist, az = -p.z / dist;
  const tx = ax * along - az * across, tz = az * along + ax * across;
  _a.set((tx - p.x) / T, (d.rim.y - p.y + 0.5 * GRAVITY * T * T) / T, (tz - p.z) / T);
  const hz = Math.hypot(_a.x, _a.z) || 1;
  Ball.release(_a, _b.set((_a.z / hz) * -9, 0, (_a.x / hz) * 9));
}

// ======================================================================= dust thrown out over the deck ================
/** A shock reaching the deck below `at`: puffs of dust thrown outward, low along the floor, slowing as they spread. */
function kick_dust(at: Vector3, n: number, speed: number, k: number): void {
  for (let i = 0; i < n; i++) {
    const th = (i / n) * Math.PI * 2 + rnd() * 0.6;
    _b.set(Math.cos(th), 0, Math.sin(th));
    _a.set(at.x, 0.07, at.z).addScaledVector(_b, range(0.2, 0.5));
    _c.copy(_b).multiplyScalar(speed * range(0.7, 1.2)); _c.y = range(0.05, 0.2);
    glows.add({ kind: PUFF, p: _a, v: _c, s0: range(0.15, 0.25), s1: range(0.5, 0.8), ease: 2.5, life: range(0.55, 0.8), delay: 0.02, r: DUST.r, g: DUST.g, b: DUST.b, i: 0.16 * k, fadeIn: 0.05, fade: 1.6, pull: 0.3 });
  }
}

// ======================================================================= at his feet ==================================
/** Dust and a spark or two where his feet meet the deck. 0: a hard cut, 1: down from a jump, 2: down from a dunk, 3: a sprint pulled up. */
function scuff(h: Baller, kind: number): void {
  const p = h.pos, sp = Math.hypot(h.vel.x, h.vel.z);
  // which way he is going (or facing), and the foot that takes it
  if (sp > 0.3) _d.set(h.vel.x / sp, 0, h.vel.z / sp); else _d.set(Math.sin(h.yaw), 0, Math.cos(h.yaw));
  const big = kind === 2, puffs = big ? 6 : 3, sparksN = LITE ? (big ? 4 : 2) : big ? 9 : kind === 1 ? 3 : 6;
  for (let i = 0; i < puffs; i++) {
    let th: number;
    if (kind >= 1 && kind <= 2) th = (i / puffs) * Math.PI * 2 + rnd() * 0.8;
    else th = Math.atan2(kind === 3 ? _d.z : -_d.z, kind === 3 ? _d.x : -_d.x) + range(-0.7, 0.7);
    _b.set(Math.cos(th), 0, Math.sin(th));
    _a.copy(p).addScaledVector(_b, big ? 0.18 : 0.1); _a.y = 0.06;
    _c.copy(_b).multiplyScalar(range(0.5, 1.1) * (big ? 1.4 : 1)); _c.y = range(0.08, 0.25);
    glows.add({ kind: PUFF, p: _a, v: _c, s0: range(0.08, 0.14), s1: range(0.36, 0.52) * (big ? 1.3 : 1), ease: 2.2, life: range(0.5, 0.75), r: DUST.r, g: DUST.g, b: DUST.b, i: big ? 0.16 : 0.13, fadeIn: 0.04, fade: 1.6, pull: 0.3 });
  }
  // the sparks skitter low over the deck, away from the foot that bit
  if (kind === 0 || kind === 3) _a.copy(p).addScaledVector(_d, kind === 3 ? 0.18 : -0.12);
  else _a.copy(p);
  _a.y = 0.03;
  if (kind === 0) _b.copy(_d).negate(); else if (kind === 3) _b.copy(_d); else _b.set(0, 0, 0);
  burst(_a, sparksN, false, 1.4, big ? 3.2 : 3, 0.18, 0.38, _b.lengthSq() > 0 ? _b : null, kind === 1 || kind === 2 ? 1 : 0.6, 0.2, 1.6);
}
