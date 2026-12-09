import { Euler, Quaternion, Vector3, type Object3D } from 'three';

type V3 = [number, number, number];

interface Shell { name: string; bone: 'head' | 'armL' | 'armR'; at: V3; r: V3; turn?: V3; floor?: number }
export interface KeepOut { shells: Shell[]; upper: number; fore: number; hand: number }

const DEG = Math.PI / 180;

class Live {
  c = new Vector3(); inv = new Quaternion(); r: Vector3; r2: Vector3; off: Vector3; turn: Quaternion; floor: number;
  constructor(readonly s: Shell, joint: Vector3) {
    this.r = new Vector3(...s.r); this.r2 = this.r.clone().multiply(this.r);
    this.off = new Vector3(...s.at).sub(joint);
    this.turn = new Quaternion().setFromEuler(new Euler(...((s.turn ?? [0, 0, 0]).map((d) => d * DEG) as V3), 'XYZ'));
    this.floor = s.floor === undefined ? -Infinity : s.floor - s.at[1];
  }
  place(pos: Vector3, q: Quaternion): void {
    this.c.copy(this.off).applyQuaternion(q).add(pos);
    this.inv.copy(q).multiply(this.turn).invert();
  }
  dist(p: Vector3): number {
    _l.copy(p).sub(this.c).applyQuaternion(this.inv);
    const k0 = Math.hypot(_l.x / this.r.x, _l.y / this.r.y, _l.z / this.r.z), k1 = Math.hypot(_l.x / this.r2.x, _l.y / this.r2.y, _l.z / this.r2.z);
    const d = k1 > 1e-9 ? (k0 * (k0 - 1)) / k1 : -Math.min(this.r.x, this.r.y, this.r.z);
    return Math.max(d, this.floor - _l.y);
  }
  out(o: Vector3, p: Vector3): Vector3 {
    _l.copy(p).sub(this.c).applyQuaternion(this.inv);
    if (this.floor - _l.y > 0) return o.set(0, -1, 0).applyQuaternion(_q.copy(this.inv).invert());
    o.set(_l.x / this.r2.x, _l.y / this.r2.y, _l.z / this.r2.z);
    if (o.lengthSq() < 1e-12) o.set(0, 0, 1);
    return o.applyQuaternion(_q.copy(this.inv).invert()).normalize();
  }
}
const _l = new Vector3(), _q = new Quaternion(), _p = new Vector3(), _b = new Vector3(), _o = new Vector3();
const _qr = new Quaternion(), _ax = new Vector3(), _e = new Vector3(), _t = new Vector3();
const _qh = new Quaternion(), _sw = new Vector3(), _sq = new Quaternion(), _se = new Vector3(), _sb = new Vector3(), _bd = new Vector3(), _e2 = new Vector3(), _da = new Vector3(), _pm = new Vector3(), _c = new Vector3(), _t2 = new Vector3(), _rq = new Quaternion();

const STEPS = 7;
const SLACK = 0.002;
const SWINGS = [0, 1, -1, 2, -2, 3, -3, 4, -4, 6, -6, 8, -8].map((k) => k * 12 * DEG);
const grid = (as: number[], bs: number[]): [number, number][] => as.flatMap((a) => bs.map((b): [number, number] => [a * DEG, b * DEG]))
  .filter(([a, b]) => a !== 0 || b !== 0).sort((p, q) => Math.abs(p[0]) + Math.abs(p[1]) - Math.abs(q[0]) - Math.abs(q[1]));
const SWING_GRID = grid([0, 10, -10, 20, -20, 30, -30, 45, -45, 60, -60], [0, 20, -20, 40, -40]);
const ROLL_GRID = grid([0, 15, 30, 45, 60, 75, 90], [0, 20, -20, 40, -40]);
const SHORT = 0.006;
const NEAR: [number, number][] = [[8, 0], [-8, 0], [0, 8], [0, -8]].map(([a, b]): [number, number] => [a * DEG, b * DEG]);
const BUDGET = 2000;
const FORWARD = new Vector3(0, 0, 1), ACROSS = new Vector3(1, 0, 0), UPRIGHT = new Vector3(0, 1, 0);
const EASE = 22, FRAME = 1 / 60, RATE = 10 * DEG;
const GAP = 0.012, LIFT_EASE = 8, LIFT_GONE = 0.16, GRIP_STEP = 0.05, RISE_MOST = 0.25;
const ss01 = (x: number): number => x * x * (3 - 2 * x);
function lifted(m: Object3D): Vector3 {
  const own = m as Object3D & { ballLift?: Vector3 };
  if (!own.ballLift) {
    const v = new Vector3(), base = m.updateMatrix.bind(m);
    Object.defineProperty(own, 'ballLift', { value: v, enumerable: false });
    m.updateMatrix = (): void => { base(); if (v.x || v.y || v.z) { const e = m.matrix.elements; e[12] += v.x; e[13] += v.y; e[14] += v.z; } };
  }
  return own.ballLift!;
}

export type Limb = 'upper' | 'fore' | 'hand';
export interface Depth { upper: number; fore: number; hand: number; worst: number; limb: Limb; shell: number }

export class Keeper {
  live: Live[] = [];
  state = { L: { out: 0, fwd: 0, roll: 0, under: 0, swing: 0 }, R: { out: 0, fwd: 0, roll: 0, under: 0, swing: 0 } };
  spent = 0;
  short = 0;
  aim = { L: { a: 0, b: 0, ball: false }, R: { a: 0, b: 0, ball: false } };
  pivot = { L: new Vector3(), R: new Vector3() };
  deepT = 0;
  deepAt = new Vector3();

  constructor(readonly k: KeepOut, readonly at: Record<string, Vector3>, readonly palm: { L: Vector3; R: Vector3 }, readonly tip: { L: Vector3; R: Vector3 },
    readonly root?: Object3D, readonly held?: { pos: Vector3 }) {
    for (const s of k.shells) this.live.push(new Live(s, at[s.bone]));
  }

  head(pos: Vector3, q: Quaternion): void {
    _t.copy(this.live[0].c);
    for (const l of this.live) if (l.s.bone === 'head') l.place(pos, q);
    this.moved = this.seen ? Math.min(_t.distanceTo(this.live[0].c), 0.04) : 0; this.seen = true;
  }
  private moved = 0;
  pad(side: 'L' | 'R', pos: Vector3, q: Quaternion): void { for (const l of this.live) if (l.s.bone === `arm${side}`) l.place(pos, q); }

  lift = new Vector3();
  shown = new Vector3();
  fade = 0;
  private seen = false; private had = false;
  private readonly drawn = new Vector3();

  ball(asked: Vector3, has: boolean, r: number, dt: number): Vector3 {
    if (has) {
      if (!this.had) this.lift.copy(this.shown);
      const real = this.root && this.held ? _o.copy(this.held.pos).sub(this.root.position).applyAxisAngle(UPRIGHT, -this.root.rotation.y) : _o.copy(asked);
      this.lift.multiplyScalar(Math.exp(-LIFT_EASE * dt));
      this.clear(this.lift, real, r + GAP + this.moved);
      this.shown.copy(this.lift).add(this.grip); this.last.copy(this.shown); this.fade = 1;
      this.real.copy(real); this.need = r + GAP + this.moved;
    } else {
      this.grip.set(0, 0, 0);
      if (this.fade > 0) { this.fade = Math.max(0, this.fade - dt / LIFT_GONE); this.shown.copy(this.last).multiplyScalar(ss01(this.fade)); }
    }
    this.shortBy.L.set(0, 0, 0); this.shortBy.R.set(0, 0, 0);
    this.had = has;
    return this.drawn.copy(has ? this.real : asked).add(this.lift);
  }

  reachFor(side: 'L' | 'R', W: Vector3, qHand: Quaternion, asked: Vector3, ball: Vector3 | null, r: number): void {
    if (!ball || this.fade < 1) return;
    const at = _b.subVectors(ball, this.grip), want = asked.distanceTo(at);
    if (want > r + 0.09) return;
    _p.copy(this.palm[side]).sub(this.at[`hand${side}`]).applyQuaternion(qHand).add(W);
    const gap = _p.distanceTo(at) - want;
    if (gap > 0.005) this.shortBy[side].subVectors(_p, at).setLength(gap);
  }
  grasp(): void {
    if (this.fade < 1) return;
    const x = this.real.x + this.lift.x, want = x > 0.1 ? this.shortBy.L : x < -0.1 ? this.shortBy.R : this.shortBy.L.lengthSq() > this.shortBy.R.lengthSq() ? this.shortBy.L : this.shortBy.R;
    _t.subVectors(want, this.grip);
    const d = _t.length();
    this.grip.addScaledVector(_t, d > GRIP_STEP ? GRIP_STEP / d : 1);
    this.shown.copy(this.lift).add(this.grip);
    this.clear(this.shown, this.real, this.need);
    this.last.copy(this.shown);
  }
  rise(target: Vector3, stretch = 1.12): number {
    const s = target.x >= 0 ? 'L' : 'R', S = this.at[`arm${s}`];
    const arm = (this.at[`fore${s}`].distanceTo(S) + this.at[`hand${s}`].distanceTo(this.at[`fore${s}`])) * stretch * 0.999 + this.palm[s].distanceTo(this.at[`hand${s}`]);
    const across = Math.hypot(target.x - S.x, target.z - S.z);
    if (across >= arm) return 0;
    return Math.min(Math.max(0, target.y - S.y - Math.sqrt(arm * arm - across * across)), RISE_MOST);
  }
  grip = new Vector3();
  private shortBy = { L: new Vector3(), R: new Vector3() };
  private readonly last = new Vector3(); private readonly real = new Vector3(); private need = 0;

  clear(lift: Vector3, p: Vector3, need: number): Vector3 {
    if (!this.seen) return lift.set(0, 0, 0);
    for (let k = 0; k < 16; k++) {
      _t.copy(p).add(lift);
      let worst = 0, which: Live | null = null;
      for (const l of this.live) if (l.s.bone === 'head') { const d = need - l.dist(_t); if (d > worst) { worst = d; which = l; } }
      if (!which) break;
      which.out(_b, _t); _b.x = 0; _b.z = Math.max(_b.z, 0) + 0.35; _b.y = Math.max(_b.y, -0.25); _b.normalize();
      lift.addScaledVector(_b, worst + 0.001);
    }
    return lift;
  }
  inside(p: Vector3, need: number): boolean {
    for (const l of this.live) if (l.s.bone === 'head' && l.dist(p) < need) return true;
    return false;
  }
  paint(mesh: Object3D, yaw: number): void {
    if (this.fade <= 0 && !this.had) { if (this.painted) { this.painted = false; lifted(mesh).set(0, 0, 0); } return; }
    lifted(mesh).copy(this.shown).applyAxisAngle(UPRIGHT, yaw); this.painted = true;
  }
  private painted = false;

  capsule(a: Vector3, b: Vector3, rad: number, side: 'L' | 'R', limb: Limb): [number, number] {
    let worst = 0, which = -1;
    for (let i = 0; i < this.live.length; i++) {
      const l = this.live[i];
      const own = l.s.bone === `arm${side}`;
      if (own && limb === 'upper') continue;
      _p.addVectors(a, b).multiplyScalar(0.5);
      if (_p.distanceTo(l.c) > Math.max(l.r.x, l.r.y, l.r.z) + a.distanceTo(b) / 2 + rad) continue;
      for (let j = own && limb === 'fore' ? Math.floor(STEPS / 2) : limb === 'upper' ? 2 : 0; j < STEPS; j++) {
        _p.lerpVectors(a, b, j / (STEPS - 1));
        this.spent++;
        const d = rad - l.dist(_p);
        if (d > worst) { worst = d; which = i; this.deepAt.copy(_p); this.deepT = j / (STEPS - 1); }
      }
    }
    return [worst, which];
  }

  depth(out: Depth, S: Vector3, E: Vector3, W: Vector3, T: Vector3, side: 'L' | 'R'): Depth {
    const k = this.k;
    const [u, su] = this.capsule(S, E, k.upper, side, 'upper'), [f, sf] = this.capsule(E, W, k.fore, side, 'fore'), [h, sh] = this.capsule(W, T, k.hand, side, 'hand');
    out.upper = u; out.fore = f; out.hand = h;
    out.worst = Math.max(u, f, h);
    out.limb = h >= f && h >= u ? 'hand' : f >= u ? 'fore' : 'upper';
    out.shell = out.limb === 'hand' ? sh : out.limb === 'fore' ? sf : su;
    return out;
  }

  arm(side: 'L' | 'R', S: Vector3, E: Vector3, W: Vector3, bend: Vector3, qHand: Quaternion, ball: Vector3 | null, ballR: number, upper: number, lower: number): boolean {
    const ease = 1 - Math.exp(-EASE * FRAME), k = this.k, st = this.state[side];
    const T = _t.copy(this.tip[side]).sub(this.at[`hand${side}`]).applyQuaternion(qHand);
    const idle = st.out === 0 && st.fwd === 0 && st.roll === 0 && st.under === 0 && st.swing === 0;
    let near = false;
    for (const l of this.live) if (S.distanceTo(l.c) < Math.max(l.r.x, l.r.y, l.r.z) + upper + lower + T.length() + k.fore) { near = true; break; }
    if (!near && idle) return false;
    const pm = _pm.copy(this.palm[side]).sub(this.at[`hand${side}`]).applyQuaternion(qHand).add(W);
    const held = !!ball && pm.distanceTo(ball) < ballR + 0.09;
    if (!held) this.unpad(side, S, E, W, bend, T, upper, lower);
    const pivot = this.pivot[side], rolled = st.roll !== 0 || st.under !== 0;
    if (held && (!rolled || pivot.distanceTo(ball!) < 0.12)) pivot.copy(ball!);
    const onBall = held && pivot.distanceTo(ball!) < 1e-6;
    let best = Infinity, bo = 0, bf = 0, br = 0, bu = 0, ba = st.swing, left = 0;
    this.spent = 0;
    const tryIt = (o: number, f: number, r: number, u: number): boolean => {
      this.place(_c, _qh, _e, _bd, side, S, E, W, bend, qHand, o, f, r, u, upper, lower);
      if (this.short > SHORT) return false;
      _t2.copy(this.tip[side]).sub(this.at[`hand${side}`]).applyQuaternion(_qh).add(_c);
      const move = (Math.abs(o) + Math.abs(f) + Math.abs(r) + Math.abs(u)) * 0.03 + (Math.abs(o - st.out) + Math.abs(f - st.fwd) + Math.abs(r - st.roll) + Math.abs(u - st.under)) * 0.02;
      const h = Math.max(this.capsule(_c, _t2, k.hand, side, 'hand')[0], this.capsule(_c, _c, k.fore, side, 'hand')[0]);
      if (h > SLACK) { const sc = h * 100 + 50 + move; if (sc < best) { best = sc; bo = o; bf = f; br = r; bu = u; ba = st.swing; left = h; } return false; }
      for (const a of SWINGS) {
        const c = this.cost(S, _e, _c, a, side);
        const sc = Math.max(c - SLACK, 0) * 100 + move + Math.abs(a) * 0.01 + Math.abs(a - st.swing) * 0.02;
        if (sc < best) { best = sc; bo = o; bf = f; br = r; bu = u; ba = a; left = c; }
        if (c <= SLACK) return true;
      }
      return false;
    };
    const aim = this.aim[side];
    if (aim.ball !== onBall) { aim.a = aim.b = 0; aim.ball = onBall; }
    const at = (a: number, b: number): boolean => (onBall ? tryIt(0, 0, a, b) : tryIt(a, b, 0, 0));
    if (!tryIt(0, 0, 0, 0)) {
      const a0 = aim.a, b0 = aim.b;
      if (a0 !== 0 || b0 !== 0) { at(a0, b0); at(a0 * 0.75, b0 * 0.75); }
      for (const [da, db] of NEAR) at(a0 + da, b0 + db);
      if (left > SLACK) for (const [a, b] of onBall ? ROLL_GRID : SWING_GRID) {
        if (this.spent > BUDGET) break;
        if (at(a, b)) break;
      }
    }
    aim.a = onBall ? br : bo; aim.b = onBall ? bu : bf;
    const go = (now: number, want: number): number => {
      const v = Math.abs(want) > Math.abs(now) ? now + clamp(want - now, -RATE, RATE) : now + (want - now) * ease;
      return Math.abs(v) < 1e-4 ? 0 : v;
    };
    const fast = (now: number): number => (Math.abs(now) <= 2 * RATE ? 0 : now - Math.sign(now) * 2 * RATE);
    if (onBall) { st.out = fast(st.out); st.fwd = fast(st.fwd); } else { st.out = go(st.out, bo); st.fwd = go(st.fwd, bf); } st.roll = go(st.roll, br); st.under = go(st.under, bu); st.swing = go(st.swing, ba);
    for (let i = 0; i < 8 && onBall && (st.roll !== 0 || st.under !== 0); i++) {
      this.place(_c, _qh, _e, _bd, side, S, E, W, bend, qHand, st.out, st.fwd, st.roll, st.under, upper, lower);
      if (this.short <= SHORT) break;
      st.roll = fast(st.roll); st.under = fast(st.under);
    }
    if (st.out === 0 && st.fwd === 0 && st.roll === 0 && st.under === 0 && st.swing === 0) return false;
    this.place(W, qHand, E, bend, side, S, E, W, bend, qHand, st.out, st.fwd, st.roll, st.under, upper, lower);
    if (st.swing !== 0) {
      _ax.subVectors(W, S).normalize();
      _qr.setFromAxisAngle(_ax, st.swing);
      E.sub(S).applyQuaternion(_qr).add(S); bend.applyQuaternion(_qr);
    }
    return true;
  }

  private place(oW: Vector3, oQ: Quaternion, oE: Vector3, oB: Vector3, side: 'L' | 'R', S: Vector3, E: Vector3, W: Vector3, bend: Vector3, qHand: Quaternion, o: number, f: number, r: number, u: number, upper: number, lower: number): void {
    const sg = side === 'L' ? 1 : -1, pv = this.pivot[side];
    this.short = 0;
    _sw.copy(W); _sq.copy(qHand); _se.copy(E); _sb.copy(bend);
    if (r !== 0 || u !== 0) {
      _rq.setFromAxisAngle(UPRIGHT, -sg * r).premultiply(_qr.setFromAxisAngle(FORWARD, -sg * u));
      _sw.sub(pv).applyQuaternion(_rq).add(pv); _sq.premultiply(_rq);
      const far = _sw.distanceTo(S), most = (upper + lower) * 0.999;
      this.short = Math.max(0, far - most);
      if (far > most) _sw.sub(S).multiplyScalar(most / far).add(S);
      this.elbow(_se, S, _sw, _sb, upper, lower);
    }
    if (o !== 0 || f !== 0) {
      _rq.setFromAxisAngle(FORWARD, sg * o).premultiply(_qr.setFromAxisAngle(ACROSS, f));
      _sw.sub(S).applyQuaternion(_rq).add(S); _se.sub(S).applyQuaternion(_rq).add(S); _sq.premultiply(_rq); _sb.applyQuaternion(_rq);
    }
    oW.copy(_sw); oQ.copy(_sq); oE.copy(_se); oB.copy(_sb);
  }

  private unpad(side: 'L' | 'R', S: Vector3, E: Vector3, W: Vector3, bend: Vector3, T: Vector3, upper: number, lower: number): void {
    const pad = this.live.find((l) => l.s.bone === `arm${side}`);
    if (!pad) return;
    let moved = false;
    for (let it = 0; it < 4; it++) {
      let worst = SLACK;
      for (let j = 0; j < STEPS; j++) {
        _p.copy(T).multiplyScalar(j / (STEPS - 1)).add(W);
        const d = this.k.hand - pad.dist(_p);
        if (d > worst) { worst = d; _da.copy(_p); }
        if (j < Math.floor(STEPS / 2)) continue;
        _p.lerpVectors(E, W, j / (STEPS - 1));
        const f = this.k.fore - pad.dist(_p);
        if (f > worst) { worst = f; _da.copy(_p); }
      }
      if (worst <= SLACK) break;
      W.addScaledVector(pad.out(_o, _da), worst + 0.002); moved = true;
      this.elbow(E, S, W, bend, upper, lower);
    }
    if (!moved) return;
    const far = W.distanceTo(S), most = (upper + lower) * 0.999;
    if (far > most) W.sub(S).multiplyScalar(most / far).add(S);
    this.elbow(E, S, W, bend, upper, lower);
  }

  deepShell = -1;
  private cost(S: Vector3, E0: Vector3, W: Vector3, a: number, side: 'L' | 'R'): number {
    _ax.subVectors(W, S).normalize();
    _e2.subVectors(E0, S).applyQuaternion(_qr.setFromAxisAngle(_ax, a)).add(S);
    const [u, su] = this.capsule(S, _e2, this.k.upper, side, 'upper');
    _da.copy(this.deepAt); const tu = this.deepT;
    const [f, sf] = this.capsule(_e2, W, this.k.fore, side, 'fore');
    if (u > f) { this.deepAt.copy(_da); this.deepShell = su; this.deepT = 0.5 * tu; return u; }
    this.deepShell = sf; this.deepT = 0.5 + 0.5 * this.deepT; return f;
  }

  private elbow(out: Vector3, S: Vector3, W: Vector3, bend: Vector3, upper: number, lower: number): void {
    _ax.subVectors(W, S);
    const d = clamp(_ax.length(), Math.abs(upper - lower) + 1e-3, upper + lower - 1e-4);
    _ax.normalize();
    bend.addScaledVector(_ax, -bend.dot(_ax));
    if (bend.lengthSq() < 1e-8) bend.set(0, 0, 1).addScaledVector(_ax, -_ax.z);
    bend.normalize();
    const along = (upper * upper - lower * lower + d * d) / (2 * d);
    out.copy(S).addScaledVector(_ax, along).addScaledVector(bend, Math.sqrt(Math.max(0, upper * upper - along * along)));
  }
}

const clamp = (v: number, a: number, b: number): number => Math.min(b, Math.max(a, v));
