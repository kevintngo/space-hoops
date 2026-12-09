// Keeping his arms out of his own armour. A cast that wears a big hard helmet and shoulder pads (Rook) says so with
// `keepOut` (types.ts): each piece as an ellipsoid of shell carried by a bone, and how thick each part of his arm is
// with its armour on. The poses in play/baller.ts put the hands where the hero's small head leaves room for them; on
// a head as big as Rook's that is inside it. So once a pose's arm is bent (Figure.solve), each arm is looked at as
// three capsules (upper arm, forearm with its gauntlet, hand) against those shells, and if any is in one:
//  - first the elbow swings round the line from the shoulder to the wrist, which moves nothing the hand holds;
//  - then, if the hand itself is still in the shell, the wrist is put out of it by the shortest way, and if the hand
//    is on the ball it is rolled round the ball's middle rather than pulled off it, so it stays on the ball (where the
//    ball is and where it goes are the game's, not the drawing's: the ball he holds is only DRAWN out of his helmet,
//    and in a hand his arm cannot get to it, below);
// both eased frame to frame, so an arm never jumps. A cast with no `keepOut` (the hero) is not touched at all.
//
// All places are in his own frame (x his left, y up, z forward, m), the frame Figure.solve works in.
import { Euler, Matrix4, Mesh, MeshBasicMaterial, Quaternion, SphereGeometry, Vector3, type Bone, type Object3D } from 'three';

type V3 = [number, number, number];

/** A piece of hard shell, as an ellipsoid carried by a bone: where its middle is and how it is turned as he rests,
 *  its half-sizes, and (`floor`) the height, as he rests, under which it is open (a helmet has no bottom). */
export interface Shell { name: string; bone: 'head' | 'armL' | 'armR'; at: V3; r: V3; turn?: V3; floor?: number }
/** What a cast keeps his arms out of, and how thick his arms are with their armour on (m): the upper arm, the forearm
 *  (its gauntlet) and the hand, which runs from the wrist to the end of the fingers. */
export interface KeepOut { shells: Shell[]; upper: number; fore: number; hand: number }

const DEG = Math.PI / 180;

/** One shell, worked out for this frame: its middle, the turn that takes his frame into its own, and its sizes. */
class Live {
  c = new Vector3(); inv = new Quaternion(); r: Vector3; r2: Vector3; off: Vector3; turn: Quaternion; floor: number;
  constructor(readonly s: Shell, joint: Vector3) {
    this.r = new Vector3(...s.r); this.r2 = this.r.clone().multiply(this.r);
    this.off = new Vector3(...s.at).sub(joint);
    this.turn = new Quaternion().setFromEuler(new Euler(...((s.turn ?? [0, 0, 0]).map((d) => d * DEG) as V3), 'XYZ'));
    this.floor = s.floor === undefined ? -Infinity : s.floor - s.at[1];
  }
  /** Carry it on its bone, at `pos` turned `q`. */
  place(pos: Vector3, q: Quaternion): void {
    this.c.copy(this.off).applyQuaternion(q).add(pos);
    this.inv.copy(q).multiply(this.turn).invert();
  }
  /** How far `p` is outside it (m; less than 0 inside). Near enough near the skin, which is all that matters here. */
  dist(p: Vector3): number {
    _l.copy(p).sub(this.c).applyQuaternion(this.inv);
    const k0 = Math.hypot(_l.x / this.r.x, _l.y / this.r.y, _l.z / this.r.z), k1 = Math.hypot(_l.x / this.r2.x, _l.y / this.r2.y, _l.z / this.r2.z);
    const d = k1 > 1e-9 ? (k0 * (k0 - 1)) / k1 : -Math.min(this.r.x, this.r.y, this.r.z);
    return Math.max(d, this.floor - _l.y);
  }
  /** Which way is out of it from `p`, in his frame. */
  out(o: Vector3, p: Vector3): Vector3 {
    _l.copy(p).sub(this.c).applyQuaternion(this.inv);
    if (this.floor - _l.y > 0) return o.set(0, -1, 0).applyQuaternion(_q.copy(this.inv).invert());
    o.set(_l.x / this.r2.x, _l.y / this.r2.y, _l.z / this.r2.z);
    if (o.lengthSq() < 1e-12) o.set(0, 0, 1);
    return o.applyQuaternion(_q.copy(this.inv).invert()).normalize();
  }
}
const _l = new Vector3(), _q = new Quaternion(), _p = new Vector3(), _a = new Vector3(), _b = new Vector3(), _o = new Vector3();
const _qr = new Quaternion(), _ax = new Vector3(), _e = new Vector3(), _t = new Vector3();
const _qh = new Quaternion(), _sw = new Vector3(), _sq = new Quaternion(), _se = new Vector3(), _sb = new Vector3(), _bd = new Vector3(), _e2 = new Vector3(), _da = new Vector3(), _pm = new Vector3(), _c = new Vector3(), _t2 = new Vector3(), _rq = new Quaternion();

/** samples along each capsule (ends included) */
const STEPS = 7;
/** how deep a capsule may be in a shell before anything is done about it (m) */
const SLACK = 0.002;
/** the swings of the elbow round the shoulder-to-wrist line that are tried (rad), nearest first */
const SWINGS = [0, 1, -1, 2, -2, 3, -3, 4, -4, 6, -6, 8, -8].map((k) => k * 12 * DEG);
/** the moves of a free arm out from his side, and forward, about the shoulder; and of a hand round the ball (rad) */
const grid = (as: number[], bs: number[]): [number, number][] => as.flatMap((a) => bs.map((b): [number, number] => [a * DEG, b * DEG]))
  .filter(([a, b]) => a !== 0 || b !== 0).sort((p, q) => Math.abs(p[0]) + Math.abs(p[1]) - Math.abs(q[0]) - Math.abs(q[1]));
const SWING_GRID = grid([0, 10, -10, 20, -20, 30, -30, 45, -45, 60, -60], [0, 20, -20, 40, -40]);
const ROLL_GRID = grid([0, 15, 30, 45, 60, 75, 90], [0, 20, -20, 40, -40]);
/** how far short of a hand's place on the ball an arm may fall (m) */
const SHORT = 0.006;
/** the steps from last frame's answer that are tried each frame (rad) */
const NEAR: [number, number][] = [[8, 0], [-8, 0], [0, 8], [0, -8]].map(([a, b]): [number, number] => [a * DEG, b * DEG]);
/** the most points looked at for one arm in one frame, past the pose as asked (about 0.05 ms) */
const BUDGET = 2000;
const FORWARD = new Vector3(0, 0, 1), ACROSS = new Vector3(1, 0, 0), UPRIGHT = new Vector3(0, 1, 0);
/** how fast the corrections follow what they are asked to be (1/s), and the frame they take each call to be (s) */
const EASE = 22, FRAME = 1 / 60, RATE = 10 * DEG;
/** how much clear of his helmet the ball he holds is drawn, past its radius (m); how fast it eases back to where it
 *  is once nothing pushes it out (1/s); how long, once it has left his hands, it takes to be drawn where it is again
 *  (s); how far a frame it may be drawn nearer a hand that cannot reach it (m); the most he is drawn higher in a dunk
 *  for his arm to reach the rim (m) */
const GAP = 0.012, LIFT_EASE = 8, LIFT_GONE = 0.16, GRIP_STEP = 0.05, RISE_MOST = 0.25;
const ss01 = (x: number): number => x * x * (3 - 2 * x);
/** How far a ball's mesh is drawn from where the ball is (world, m). Its matrix is moved by that much each time it is
 *  worked out; the mesh's own place (`position`, a copy of the ball's) is never touched, nor is anything else it has. */
// (kept on the mesh itself, unlisted, so that a copy of the mesh, as free play makes for the rival's ball, has none)
export function lifted(m: Object3D): Vector3 {
  const own = m as Object3D & { ballLift?: Vector3 };
  if (!own.ballLift) {
    const v = new Vector3(), base = m.updateMatrix.bind(m);
    Object.defineProperty(own, 'ballLift', { value: v, enumerable: false });
    m.updateMatrix = (): void => { base(); if (v.x || v.y || v.z) { const e = m.matrix.elements; e[12] += v.x; e[13] += v.y; e[14] += v.z; } };
  }
  return own.ballLift!;
}

export type Limb = 'upper' | 'fore' | 'hand';
/** how deep each part of one arm is in any shell, and in which */
export interface Depth { upper: number; fore: number; hand: number; worst: number; limb: Limb; shell: number }

export class Keeper {
  live: Live[] = [];
  /** for each arm: the swing of its elbow, and how far its wrist is put out, as shown */
  state = { L: { out: 0, fwd: 0, roll: 0, under: 0, swing: 0 }, R: { out: 0, fwd: 0, roll: 0, under: 0, swing: 0 } };
  /** points looked at in this call (against BUDGET); (dev) calls that ran out of it, and calls that searched */
  spent = 0; capped = 0; searched = 0;
  /** (dev) what each hand was taken to be doing */
  was = { L: '', R: '' };
  /** how far short of the wrist's place, rolled round the ball, the arm last fell (m) */
  short = 0;
  /** the move each arm was last to make (out and forward, or round the ball and under it) and which of the two it was */
  aim = { L: { a: 0, b: 0, ball: false }, R: { a: 0, b: 0, ball: false } };
  /** where the ball was last held in each hand (his frame): a roll round it eases off about it after the ball has gone */
  pivot = { L: new Vector3(), R: new Vector3() };
  /** (dev) put no arm right: to measure the poses as they are asked for */
  static off = false;
  /** (dev) draw the ball where it is, as the pose asks: to see him as he was before it was drawn out of his helmet */
  static still = false;
  /** (dev) the work done: points looked at, in all */
  evals = 0;
  /** (dev) how deep each arm would still be, as it should be (before easing) */
  left = { L: 0, R: 0 };
  /** how far along its capsule (0 .. 1) the deepest point the last `capsule` found is */
  deepT = 0;
  /** the deepest point the last `capsule` found */
  deepAt = new Vector3();

  /** `root`: his body's root, and `held`, the ball: where it really is, in his hands, to draw it out of his helmet from */
  constructor(readonly k: KeepOut, readonly at: Record<string, Vector3>, readonly palm: { L: Vector3; R: Vector3 }, readonly tip: { L: Vector3; R: Vector3 },
    readonly root?: Object3D, readonly held?: { pos: Vector3 }) {
    for (const s of k.shells) this.live.push(new Live(s, at[s.bone]));
  }

  /** Carry every shell on its bone: the head's at `headPos` turned `headQ`; a pad on its upper arm. */
  head(pos: Vector3, q: Quaternion): void {
    // (and how far it went since the frame before: the ball is drawn clear of where it was by that much more, as it
    // is drawn before his head is put where it is this frame)
    _t.copy(this.live[0].c);
    for (const l of this.live) if (l.s.bone === 'head') l.place(pos, q);
    this.moved = this.seen ? Math.min(_t.distanceTo(this.live[0].c), 0.04) : 0; this.seen = true;
  }
  private moved = 0;
  pad(side: 'L' | 'R', pos: Vector3, q: Quaternion): void { for (const l of this.live) if (l.s.bone === `arm${side}`) l.place(pos, q); }

  // ---- the ball out of his helmet. The poses put the ball where the hero's small head leaves room for it (the set
  // shot at his forehead); on Rook that is inside the helmet. So while he holds it the ball is DRAWN that much further
  // out (forward, and a little up) as it needs to clear the helmet's shells by its own radius and a centimetre more,
  // and his hands are placed on it where it is drawn. Where the ball is, where it goes and everything the game decides
  // from it stay as they were: only the picture moves, and once it has left his hands the picture slides back onto the
  // real ball in a few frames. Nothing of this runs for a cast with no `keepOut`.
  /** how far the ball as drawn is from where it is (his frame), for the pose: held, and kept as it was once let go */
  lift = new Vector3();
  /** the same, as it is drawn: dies away once he has let go of it */
  shown = new Vector3();
  /** while this is more than 0 his ball is drawn moved (1 while he has it, then down to 0) */
  fade = 0;
  private seen = false; private had = false;
  private readonly drawn = new Vector3();

  /** Where his hands should hold the ball the pose asks for at `asked` (his frame); `has`: he has it; `r`: its radius. */
  ball(asked: Vector3, has: boolean, r: number, dt: number): Vector3 {
    if (Keeper.still) { this.lift.set(0, 0, 0); this.grip.set(0, 0, 0); this.shown.set(0, 0, 0); this.fade = 0; this.had = has; return this.drawn.copy(asked); }
    if (has) {
      // (just got it: from where it was being drawn, which by now is where it is)
      if (!this.had) this.lift.copy(this.shown);
      // (from where it really is: as he picks it up that is not yet where the pose asks for it)
      const real = this.root && this.held ? _o.copy(this.held.pos).sub(this.root.position).applyAxisAngle(UPRIGHT, -this.root.rotation.y) : _o.copy(asked);
      // it eases back toward where it is, and is pushed out of the helmet from there: so it is never in it, and never
      // jumps, sliding round the shell as the shell comes at it (from the frame before, nothing needs working out)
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
    // (his hands go to the ball where it is drawn: while he has it that is where the pose has it, moved, except as he
    // picks it up, when the pose still has it where it was last asked to be, which may be inside his helmet)
    return this.drawn.copy(has ? this.real : asked).add(this.lift);
  }

  /** Once an arm is solved (`W` its wrist, `qHand` its hand's turn): if its hand was asked (`asked`, the middle of the
   *  palm) to be on the ball drawn at `ball` and the arm could not get it there (too short: the dunk's reach for the rim,
   *  the gather off the bounce), how much nearer the hand the ball must be drawn to be in it. */
  reachFor(side: 'L' | 'R', W: Vector3, qHand: Quaternion, asked: Vector3, ball: Vector3 | null, r: number): void {
    if (!ball || this.fade < 1) return;
    // (from the ball as the pose has it, before it was drawn nearer any hand)
    const at = _b.subVectors(ball, this.grip), want = asked.distanceTo(at);
    if (want > r + 0.09) return;
    _p.copy(this.palm[side]).sub(this.at[`hand${side}`]).applyQuaternion(qHand).add(W);
    const gap = _p.distanceTo(at) - want;
    if (gap > 0.005) this.shortBy[side].subVectors(_p, at).setLength(gap);
  }
  /** After both arms: the ball drawn in the hand that fell furthest short of it (eased: at most GRIP_STEP a call), and
   *  still out of his helmet. */
  grasp(): void {
    if (this.fade < 1 || Keeper.still) return;
    // (the hand on the ball's side holds it, the other only steadies it; with the ball in the middle, the one further off)
    const x = this.real.x + this.lift.x, want = x > 0.1 ? this.shortBy.L : x < -0.1 ? this.shortBy.R : this.shortBy.L.lengthSq() > this.shortBy.R.lengthSq() ? this.shortBy.L : this.shortBy.R;
    _t.subVectors(want, this.grip);
    const d = _t.length();
    this.grip.addScaledVector(_t, d > GRIP_STEP ? GRIP_STEP / d : 1);
    this.shown.copy(this.lift).add(this.grip);
    this.clear(this.shown, this.real, this.need);
    this.last.copy(this.shown);
  }
  /** How much higher he must be drawn for his hand, at full stretch (`stretch`, as the dunk lets an arm), to hold the
   *  ball at `target` (his frame) from the nearer shoulder as he stands: 0 if it already can. His own reach, not the
   *  hero's: upper arm, forearm and the hand to the middle of its palm, from his rig. */
  rise(target: Vector3, stretch = 1.12): number {
    if (Keeper.still) return 0;
    const s = target.x >= 0 ? 'L' : 'R', S = this.at[`arm${s}`];
    const arm = (this.at[`fore${s}`].distanceTo(S) + this.at[`hand${s}`].distanceTo(this.at[`fore${s}`])) * stretch * 0.999 + this.palm[s].distanceTo(this.at[`hand${s}`]);
    const across = Math.hypot(target.x - S.x, target.z - S.z);
    if (across >= arm) return 0;
    return Math.min(Math.max(0, target.y - S.y - Math.sqrt(arm * arm - across * across)), RISE_MOST);
  }
  /** how much nearer the hand that holds it than the pose asked the ball is drawn, as he reaches further than his arm
   *  goes (his frame); what each hand fell short by this frame */
  grip = new Vector3();
  private shortBy = { L: new Vector3(), R: new Vector3() };
  private readonly last = new Vector3(); private readonly real = new Vector3(); private need = 0;

  /** Push `lift` on until a ball at `p` + `lift` is `need` clear of every shell on his head: each step straight out of
   *  the shell it is deepest in, but never sideways (not out past his ears or round his brow: in the plane up and
   *  forward from him) and leaning forward, so it comes out in front of his face and not down his chest. */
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
  /** Is a ball at `p` nearer than `need` to any shell on his head? */
  inside(p: Vector3, need: number): boolean {
    for (const l of this.live) if (l.s.bone === 'head' && l.dist(p) < need) return true;
    return false;
  }
  /** Draw `mesh` (his ball) moved as it is drawn, `yaw`: his turn; and nothing once it is not his to draw. */
  paint(mesh: Object3D, yaw: number): void {
    if (this.fade <= 0 && !this.had) { if (this.painted) { this.painted = false; lifted(mesh).set(0, 0, 0); } return; }
    lifted(mesh).copy(this.shown).applyAxisAngle(UPRIGHT, yaw); this.painted = true;
  }
  private painted = false;

  /** How deep one capsule from `a` to `b`, `rad` thick, is in the shells it may meet (m, 0 if it is clear), and in which. */
  capsule(a: Vector3, b: Vector3, rad: number, side: 'L' | 'R', limb: Limb): [number, number] {
    let worst = 0, which = -1;
    for (let i = 0; i < this.live.length; i++) {
      const l = this.live[i];
      // (his own pad is on his upper arm: only his hand, and the end of his forearm, can meet it)
      const own = l.s.bone === `arm${side}`;
      if (own && limb === 'upper') continue;
      // (a quick miss: the capsule's middle too far from the shell's for them to touch)
      _p.addVectors(a, b).multiplyScalar(0.5);
      if (_p.distanceTo(l.c) > Math.max(l.r.x, l.r.y, l.r.z) + a.distanceTo(b) / 2 + rad) continue;
      // (and the root of the upper arm is his shoulder, which no move of the arm moves: from a third of the way along)
      for (let j = own && limb === 'fore' ? Math.floor(STEPS / 2) : limb === 'upper' ? 2 : 0; j < STEPS; j++) {
        _p.lerpVectors(a, b, j / (STEPS - 1));
        this.spent++;
        const d = rad - l.dist(_p);
        if (d > worst) { worst = d; which = i; this.deepAt.copy(_p); this.deepT = j / (STEPS - 1); }
      }
    }
    return [worst, which];
  }

  /** How deep one arm is: shoulder `S`, elbow `E`, wrist `W`, end of the fingers `T`. */
  depth(out: Depth, S: Vector3, E: Vector3, W: Vector3, T: Vector3, side: 'L' | 'R'): Depth {
    const k = this.k;
    const [u, su] = this.capsule(S, E, k.upper, side, 'upper'), [f, sf] = this.capsule(E, W, k.fore, side, 'fore'), [h, sh] = this.capsule(W, T, k.hand, side, 'hand');
    out.upper = u; out.fore = f; out.hand = h;
    out.worst = Math.max(u, f, h);
    out.limb = h >= f && h >= u ? 'hand' : f >= u ? 'fore' : 'upper';
    out.shell = out.limb === 'hand' ? sh : out.limb === 'fore' ? sf : su;
    return out;
  }

  /** Keep one arm out of the shells, as Figure.solve bends it: `S` the shoulder, `E` the elbow (moved), `W` the wrist
   *  (moved if the hand must be), `bend` the way the elbow points (turned with it), `qHand` the hand's turn (turned
   *  with it), `ball` the ball's middle if it is in play and held (or null), `upper` and `lower` the arm's bones as
   *  long as they are now. Called once a frame for each arm. Returns whether it moved anything.
   *
   *  What it may do, least first: swing the elbow round the line from the shoulder to the wrist (the hand stays put);
   *  then, for a hand on the ball, roll the hand round the ball's middle towards its front (it stays on the ball, as
   *  it held it); for a free hand, swing the whole arm out from the shoulder, out to his side and forward, as one piece.
   *  Of all those it takes the least that leaves the arm clear, or failing that the one that leaves it least deep. */
  arm(side: 'L' | 'R', S: Vector3, E: Vector3, W: Vector3, bend: Vector3, qHand: Quaternion, ball: Vector3 | null, ballR: number, upper: number, lower: number): boolean {
    const ease = 1 - Math.exp(-EASE * FRAME), k = this.k, st = this.state[side];
    const T = _t.copy(this.tip[side]).sub(this.at[`hand${side}`]).applyQuaternion(qHand);
    const idle = st.out === 0 && st.fwd === 0 && st.roll === 0 && st.under === 0 && st.swing === 0;
    // (a quick miss: the whole arm too far from every shell to touch one, and nothing being eased back)
    let near = false;
    for (const l of this.live) if (S.distanceTo(l.c) < Math.max(l.r.x, l.r.y, l.r.z) + upper + lower + T.length() + k.fore) { near = true; break; }
    if (!near && idle) return false;
    const pm = _pm.copy(this.palm[side]).sub(this.at[`hand${side}`]).applyQuaternion(qHand).add(W);
    const held = !!ball && pm.distanceTo(ball) < ballR + 0.09;
    // (a free fist against the pad on its own upper arm, as the arms come down from overhead after a jump past his
    // shoulder: no swing of the arm helps, the pad goes with it. The wrist is put straight out of the pad, and the elbow
    // opened to it)
    if (!held) this.unpad(side, S, E, W, bend, T, upper, lower);
    // (the ball's middle, which a hand on it is rolled round: followed while it is held, and while a roll eases off after it has
    // gone it stays where it was; a ball that has jumped (a new one in his hands) is taken up only once the old roll is gone)
    const pivot = this.pivot[side], rolled = st.roll !== 0 || st.under !== 0;
    if (held && (!rolled || pivot.distanceTo(ball!) < 0.12)) pivot.copy(ball!);
    const onBall = held && pivot.distanceTo(ball!) < 1e-6;
    this.was[side] = `${held ? 'held' : 'free'}${onBall ? ' on ball' : ''}`;
    // ---- what it should be
    let best = Infinity, bo = 0, bf = 0, br = 0, bu = 0, ba = st.swing, left = 0;
    this.spent = 0;
    const tryIt = (o: number, f: number, r: number, u: number): boolean => {
      this.place(_c, _qh, _e, _bd, side, S, E, W, bend, qHand, o, f, r, u, upper, lower);
      // (a hand rolled round the ball past where his arm reaches would come off it: not that)
      if (this.short > SHORT) return false;
      _t2.copy(this.tip[side]).sub(this.at[`hand${side}`]).applyQuaternion(_qh).add(_c);
      const move = (Math.abs(o) + Math.abs(f) + Math.abs(r) + Math.abs(u)) * 0.03 + (Math.abs(o - st.out) + Math.abs(f - st.fwd) + Math.abs(r - st.roll) + Math.abs(u - st.under)) * 0.02;
      // the hand, and the wrist as thick as the forearm: if they are in, no elbow helps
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
    // (as asked, if that is clear; if not, a step on from last frame's answer, and a step back towards none, and only
    // if none of those is clear a look further afield, nearest first, within a budget)
    const aim = this.aim[side];
    if (aim.ball !== onBall) { aim.a = aim.b = 0; aim.ball = onBall; }
    const at = (a: number, b: number): boolean => (onBall ? tryIt(0, 0, a, b) : tryIt(a, b, 0, 0));
    if (!tryIt(0, 0, 0, 0)) {
      this.searched++;
      const a0 = aim.a, b0 = aim.b;
      if (a0 !== 0 || b0 !== 0) { at(a0, b0); at(a0 * 0.75, b0 * 0.75); }
      for (const [da, db] of NEAR) at(a0 + da, b0 + db);
      if (left > SLACK) for (const [a, b] of onBall ? ROLL_GRID : SWING_GRID) {
        if (this.spent > BUDGET) { this.capped++; break; }
        if (at(a, b)) break;
      }
    }
    aim.a = onBall ? br : bo; aim.b = onBall ? bu : bf;
    this.left[side] = left; this.evals += this.spent;
    // ---- shown: eased, out quickly and back gently, so it never jumps
    // (out of a shell at up to RATE a frame, which is quick but not a jump; back to the pose as asked gently)
    const go = (now: number, want: number): number => {
      const v = Math.abs(want) > Math.abs(now) ? now + clamp(want - now, -RATE, RATE) : now + (want - now) * ease;
      return Math.abs(v) < 1e-4 ? 0 : v;
    };
    // (a hand on the ball is not swung off it with the arm: what swing it had goes as fast as anything moves here)
    const fast = (now: number): number => (Math.abs(now) <= 2 * RATE ? 0 : now - Math.sign(now) * 2 * RATE);
    if (onBall) { st.out = fast(st.out); st.fwd = fast(st.fwd); } else { st.out = go(st.out, bo); st.fwd = go(st.fwd, bf); } st.roll = go(st.roll, br); st.under = go(st.under, bu); st.swing = go(st.swing, ba);
    // (a roll on its way back that the arm no longer reaches, as the ball goes up out of reach, is taken back at once
    // to one it does, so the hand does not come off the ball)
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

  /** Where one arm's wrist `oW`, hand's turn `oQ`, elbow `oE` and bend `oB` are once moved: rolled `r` round the ball's
   *  upright towards its front and `u` round the line through it from back to front, down under it (rad); then
   *  swung `o` out from his side and `f` forward about the shoulder (rad), the whole arm as one piece. (The outs may be
   *  the ins: they may be the same vectors.) */
  private place(oW: Vector3, oQ: Quaternion, oE: Vector3, oB: Vector3, side: 'L' | 'R', S: Vector3, E: Vector3, W: Vector3, bend: Vector3, qHand: Quaternion, o: number, f: number, r: number, u: number, upper: number, lower: number): void {
    const sg = side === 'L' ? 1 : -1, pv = this.pivot[side];
    this.short = 0;
    _sw.copy(W); _sq.copy(qHand); _se.copy(E); _sb.copy(bend);
    if (r !== 0 || u !== 0) {
      _rq.setFromAxisAngle(UPRIGHT, -sg * r).premultiply(_qr.setFromAxisAngle(FORWARD, -sg * u));
      _sw.sub(pv).applyQuaternion(_rq).add(pv); _sq.premultiply(_rq);
      // (no further from the shoulder than the arm reaches; the elbow bent anew to it)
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

  /** Put a free hand (wrist `W`, its fingers' end `W` + `T`) out of the pad on its own arm, and bend the elbow anew. */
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
        // (and the end of the forearm, its gauntlet, which comes with the wrist)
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

  /** shell the last `cost` found its deepest point in */
  deepShell = -1;
  /** How deep the upper arm and forearm are with the elbow `E0` swung `a` round the line from `S` to `W` (deepAt: where). */
  private cost(S: Vector3, E0: Vector3, W: Vector3, a: number, side: 'L' | 'R'): number {
    _ax.subVectors(W, S).normalize();
    _e2.subVectors(E0, S).applyQuaternion(_qr.setFromAxisAngle(_ax, a)).add(S);
    const [u, su] = this.capsule(S, _e2, this.k.upper, side, 'upper');
    _da.copy(this.deepAt); const tu = this.deepT;
    const [f, sf] = this.capsule(_e2, W, this.k.fore, side, 'fore');
    // (how much of a move of the wrist the deepest point would make: all of it at the wrist, none at the shoulder)
    if (u > f) { this.deepAt.copy(_da); this.deepShell = su; this.deepT = 0.5 * tu; return u; }
    this.deepShell = sf; this.deepT = 0.5 + 0.5 * this.deepT; return f;
  }

  /** The elbow for a wrist at `W`, bending the way `bend` says (made square to the arm's line). */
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


// ------------------------------------------------------------------------------------------------- dev: measuring
// In the browser's console, on the dev server (?as=mech&rival=mech, so both men are Rook):
//   const K = await import('/src/cast/keepout.ts'); K.Probe.fit(hoops.Game.rival.body)   his limbs' thickness, his helmet
//   K.Probe.table(await K.Probe.run(hoops, 240))                                         four minutes of play, every frame
interface Bodyish { who: { keepOut?: KeepOut }; root: Object3D; bone: Record<string, Bone>; at: Record<string, Vector3>; palm: { L: Vector3; R: Vector3 }; keeper?: Keeper | null; tipAt?: { L: Vector3; R: Vector3 } }
const _m = new Matrix4(), _mi = new Matrix4(), _s = new Vector3(), _hq = new Quaternion(), _hp = new Vector3();
const S0 = new Vector3(), E0 = new Vector3(), W0 = new Vector3(), T0 = new Vector3();

export const Probe = {
  /** (dev) Show the shells a body keeps out of, as wire ellipsoids that go with him; again to take them away. */
  shells(x: Baller_): string {
    const k = x.body.keeper, root = x.body.root;
    if (!k) return 'he keeps out of nothing';
    const old = root.children.filter((c) => c.name === 'keepout-shell');
    if (old.length) { for (const c of old) root.remove(c); return 'hidden'; }
    k.live.forEach((l, i) => {
      const m = new Mesh(new SphereGeometry(1, 20, 14), new MeshBasicMaterial({ wireframe: true, color: [0x00ffff, 0xffff00, 0xff00ff, 0x00ff00, 0x00ff00, 0xff8800, 0xff8800][i % 7], depthTest: false }));
      m.name = 'keepout-shell'; m.renderOrder = 99; m.frustumCulled = false;
      m.onBeforeRender = () => { m.position.copy(l.c); m.quaternion.copy(l.inv).invert(); m.scale.copy(l.r); m.updateMatrixWorld(true); };
      root.add(m);
    });
    return 'shown';
  },
  /** Put the game's own Keeper off or on (this module, imported from the console, may be another copy of it). */
  off(bodies: Baller_[], v: boolean): void { for (const x of bodies) if (x.body.keeper) (x.body.keeper.constructor as typeof Keeper).off = v; },
  /** Where a bone is and how it is turned in his own frame. */
  frame(b: Bodyish, j: string, pos: Vector3, q: Quaternion): void {
    _mi.copy(b.root.matrixWorld).invert();
    _m.multiplyMatrices(_mi, b.bone[j].matrixWorld).decompose(pos, q, _s);
  },
  /** How deep each of his arms is in his shells, as he is drawn now (from his bones). */
  measure(b: Bodyish, k: Keeper): Record<'L' | 'R', Depth> {
    b.root.updateMatrixWorld(true);
    Probe.frame(b, 'head', _hp, _hq); k.head(_hp, _hq);
    for (const s of ['L', 'R'] as const) { Probe.frame(b, `arm${s}`, _hp, _hq); k.pad(s, _hp, _hq); }
    const out = {} as Record<'L' | 'R', Depth>;
    for (const s of ['L', 'R'] as const) {
      Probe.frame(b, `arm${s}`, S0, _hq); Probe.frame(b, `fore${s}`, E0, _hq); Probe.frame(b, `hand${s}`, W0, _hq);
      T0.copy(k.tip[s]).sub(b.at[`hand${s}`]).applyQuaternion(_hq).add(W0);
      out[s] = k.depth({} as Depth, S0, E0, W0, T0, s);
    }
    return out;
  },
  /** His limbs' thickness, from the vertices of his skin and armour each bone carries, and his head's armour's extent. */
  fit(b: Bodyish & { mesh: { geometry: { attributes: Record<string, { count: number; getX(i: number): number; getY(i: number): number; getZ(i: number): number; getComponent(i: number, k: number): number }> }; skeleton: { bones: Bone[] } }; armor: unknown }): Record<string, unknown> {
    const res: Record<string, unknown> = {};
    const meshes = [b.mesh, b.armor as typeof b.mesh].filter(Boolean);
    const seg = (j: string, a: Vector3, c: Vector3): void => {
      const ds: number[] = [];
      for (const m of meshes) {
        const g = m.geometry.attributes, at = g.position, bi = g.skinIndex, bw = g.skinWeight, idx = m.skeleton.bones.indexOf(b.bone[j]);
        for (let i = 0; i < at.count; i++) {
          let w = 0;
          for (let q = 0; q < 4; q++) if (bi.getComponent(i, q) === idx) w += bw.getComponent(i, q);
          if (w < 0.5) continue;
          _p.set(at.getX(i), at.getY(i), at.getZ(i));
          _a.subVectors(c, a); const t = clamp(_b.subVectors(_p, a).dot(_a) / _a.lengthSq(), 0, 1);
          ds.push(_p.distanceTo(_o.copy(a).addScaledVector(_a, t)));
        }
      }
      ds.sort((x, y) => x - y);
      const pc = (q: number): string => (ds[Math.floor(q * (ds.length - 1))] ?? 0).toFixed(3);
      res[j] = { n: ds.length, p50: pc(0.5), p90: pc(0.9), p98: pc(0.98), max: pc(1) };
    };
    const A = b.at, tip = b.tipAt!;
    for (const s of ['L', 'R']) { seg(`arm${s}`, A[`arm${s}`], A[`fore${s}`]); seg(`fore${s}`, A[`fore${s}`], A[`hand${s}`]); seg(`hand${s}`, A[`hand${s}`], tip[s as 'L' | 'R']); }
    // the helmet: the armour's vertices on the head, by height
    const m = b.armor as typeof b.mesh, g = m.geometry.attributes, idx = m.skeleton.bones.indexOf(b.bone.head), rows: Record<string, number[]> = {};
    let lo = new Vector3(9, 9, 9), hi = new Vector3(-9, -9, -9);
    for (let i = 0; i < g.position.count; i++) {
      let w = 0;
      for (let q = 0; q < 4; q++) if (g.skinIndex.getComponent(i, q) === idx) w += g.skinWeight.getComponent(i, q);
      if (w < 0.5) continue;
      _p.set(g.position.getX(i), g.position.getY(i), g.position.getZ(i));
      lo = lo.min(_p); hi = hi.max(_p);
      const r = (Math.round(_p.y * 25) / 25).toFixed(2);
      const row = (rows[r] ??= [9, -9, 9, -9, 0]);
      row[0] = Math.min(row[0], _p.x); row[1] = Math.max(row[1], _p.x); row[2] = Math.min(row[2], _p.z); row[3] = Math.max(row[3], _p.z); row[4]++;
    }
    res.helmet = { lo: lo.toArray().map((v) => v.toFixed(3)), hi: hi.toArray().map((v) => v.toFixed(3)), rows };
    return res;
  },
  /** Play `seconds` of one-on-one, posed as drawn, both sides thinking for themselves, and note for every body that
   *  keeps out how deep its arms go, by what it is doing: the worst of each, when, and in which limb. */
  async run(hoops: RunHoops, seconds: number, off = false): Promise<Record<string, Worst>> {
    const G = hoops.Game, bodies = [G.hero, G.rival].filter((x): x is Baller_ => !!x && !!x.body.who.keepOut);
    const keepers = bodies.map((x) => new Keeper(x.body.who.keepOut!, x.body.at, x.body.palm, x.body.tipAt!));
    const brain = (await import('../play/brain')) as unknown as { Mind: new (a: unknown, b: unknown, s: number) => { think(o: unknown, dt: number, t: number): void } };
    const twin = new brain.Mind(G.hero, G.rival, 0);
    hoops.hold = true; G.quick = false; G.rematch = true; Probe.off(bodies, off);
    G.pilot = (q: unknown, dt: number, t: number) => twin.think(q, dt, t);
    if (!G.duel()) G.match();
    const worst: Record<string, Worst> = {};
    const t0 = performance.now();
    try {
      for (let f = 0, n = Math.round(seconds * 60); f < n; f++) {
        G.frame(1 / 60);
        bodies.forEach((x, i) => {
          const d = Probe.measure(x.body as unknown as Bodyish, keepers[i]);
          const key = Probe.key(x);
          const w = (worst[key] ??= { pen: 0, t: 0, limb: '', frames: 0, over: 0, ball: 0 });
          // (and the ball, if he has it: how deep it is in his helmet, which no arm can help)
          if (x.has && hoops.Ball) {
            _p.copy(hoops.Ball.pos); if (hoops.Ball.mesh) _p.add(lifted(hoops.Ball.mesh)); x.body.root.worldToLocal(_p);
            for (const l of keepers[i].live) if (l.s.bone === 'head') w.ball = Math.max(w.ball ?? 0, 0.15 - l.dist(_p));
          }
          w.frames++;
          if (Math.max(d.L.worst, d.R.worst) > 0.005) w.over++;
          for (const s of ['L', 'R'] as const) {
            if (d[s].worst > w.pen) {
              // (and the least the arm could be in, swinging its elbow round with the wrist where it is: what is left
              // for the hand to do)
              const k = keepers[i];
              Probe.frame(x.body, `arm${s}`, S0, _hq); Probe.frame(x.body, `fore${s}`, E0, _hq); Probe.frame(x.body, `hand${s}`, W0, _hq);
              _ax.subVectors(W0, S0).normalize(); let least = Infinity;
              for (let a = 0; a < 36; a++) {
                _e.subVectors(E0, S0).applyQuaternion(_qr.setFromAxisAngle(_ax, (a * Math.PI) / 18)).add(S0);
                least = Math.min(least, Math.max(k.capsule(S0, _e, k.k.upper, s, 'upper')[0], k.capsule(_e, W0, k.k.fore, s, 'fore')[0]));
              }
              w.least = least; w.hand = d[s].hand; w.at = [S0, E0, W0].map((v) => v.toArray().map((n) => +n.toFixed(3)));
              const fk = x.body.keeper;
              w.st = fk ? `${s} ${Object.entries(fk.state[s]).map(([n, v]) => n + ' ' + (v / DEG).toFixed(0)).join(' ')} left ${(fk.left[s] * 100).toFixed(1)}` : '';
              w.pen = d[s].worst; w.t = x.t; w.limb = `${d[s].limb}${s} in ${keepers[i].k.shells[d[s].shell]?.name}`; }
          }
        });
        if (f % 600 === 599) await new Promise((r) => setTimeout(r, 0));
      }
    } finally { G.pilot = null; G.rematch = false; Probe.off(bodies, false); }
    (worst as Record<string, unknown>)._ms = performance.now() - t0;
    return worst;
  },
  /** Play on (both sides thinking for themselves, posed as drawn) until one of the bodies that keeps out is doing what
   *  `want` says; that one, or null after `limit` seconds. */
  find(hoops: Hoops, want: (x: Baller_) => boolean, limit = 60, fresh = true): Baller_ | null {
    const G = hoops.Game, bodies = [G.hero, G.rival].filter((x): x is Baller_ => !!x && !!x.body.who.keepOut);
    hoops.hold = true; G.quick = false; G.rematch = true;
    if (!Probe.twin) return null;
    G.pilot = (q: unknown, dt: number, t: number) => Probe.twin!.think(q, dt, t);
    if (fresh || !G.duel()) G.match();
    try {
      for (let f = 0; f < limit * 60; f++) {
        G.frame(1 / 60);
        for (const x of bodies) if (want(x)) return x;
      }
    } finally { G.pilot = null; G.rematch = false; }
    return null;
  },
  twin: null as null | { think(o: unknown, dt: number, t: number): void },
  async mind(hoops: Hoops): Promise<void> {
    const brain = (await import('../play/brain')) as unknown as { Mind: new (a: unknown, b: unknown, s: number) => { think(o: unknown, dt: number, t: number): void } };
    Probe.twin = new brain.Mind(hoops.Game.hero, hoops.Game.rival, 0);
  },
  /** Draw him from `from` (in his own frame: x his left, y up, z forward) looking at `to`, and keep the picture as
   *  art/review/shots/<name>.jpg, cropped about him; `off`: as the poses ask, with nothing kept out. */
  async snap(hoops: Hoops & { look(f: V3, t: V3, fov: number): void; keep(n: string): Promise<string>; renderer: { domElement: HTMLCanvasElement } }, x: Baller_ & { shown: unknown; body: { solve(p: unknown): void; root: Object3D } }, from: V3, to: V3, name: string, off = false): Promise<string> {
    const r = x.body.root, w = (v: V3): V3 => { const p = new Vector3(...v).applyAxisAngle(UPRIGHT, r.rotation.y).add(r.position); return [p.x, p.y, p.z]; };
    Probe.off([x], off); x.body.solve(x.shown); Probe.off([x], false);
    hoops.look(w(from), w(to), 24);
    const c = hoops.renderer.domElement, sheet = document.createElement('canvas'), side = Math.min(c.width, c.height);
    sheet.id = 'strip'; sheet.width = 900; sheet.height = 900; sheet.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;object-fit:contain;z-index:9;background:#111';
    sheet.getContext('2d')!.drawImage(c, (c.width - side) / 2, (c.height - side) / 2, side, side, 0, 0, 900, 900);
    document.getElementById('strip')?.remove(); document.body.appendChild(sheet);
    const res = await hoops.keep(name);
    sheet.remove();
    if (off) x.body.solve(x.shown);
    return res;
  },
  /** Does the ball stay in his hands? Play `seconds`, and for every hand on the ball (asked to be within a hand's
   *  breadth of it) note how far the middle of its palm is from where the pose put it, measured from the ball's middle
   *  (it may roll round the ball, not leave it): the most, by what he is doing; and where the ball was each release. */
  async grip(hoops: RunHoops & { Ball: { pos: Vector3; r: number } }, seconds: number, off = false): Promise<string> {
    const G = hoops.Game, bodies = [G.hero, G.rival].filter((x): x is Baller_ => !!x && !!x.body.who.keepOut);
    if (!Probe.twin) await Probe.mind(hoops as unknown as Hoops);
    hoops.hold = true; G.quick = false; G.rematch = true; Probe.off(bodies, off);
    G.pilot = (q: unknown, dt: number, t: number) => Probe.twin!.think(q, dt, t);
    if (!G.duel()) G.match();
    const most: Record<string, [number, number]> = {}, why: Record<string, string> = {}, B = new Vector3(), pa = new Vector3(), q = new Quaternion();
    try {
      for (let f = 0; f < seconds * 60; f++) {
        G.frame(1 / 60);
        for (const x of bodies) {
          if (!x.has) continue;
          const b = x.body, shown = (x as unknown as { shown: Record<string, Vector3> }).shown;
          b.root.updateMatrixWorld(true);
          B.copy(hoops.Ball.pos); b.root.worldToLocal(B);
          // (where each palm is as drawn, and then as the pose has it with nothing kept out: the bones are put back by
          // the next frame, and nothing in the game reads them)
          const on: Record<string, number> = {};
          for (const s of ['L', 'R'] as const) { Probe.frame(b, `hand${s}`, pa, q); on[s] = pa.add(_p.copy(b.palm[s]).sub(b.at[`hand${s}`]).applyQuaternion(q)).distanceTo(B); }
          Probe.off([x], true); (b as unknown as { solve(p: unknown): void }).solve(shown); Probe.off([x], false); b.root.updateMatrixWorld(true);
          for (const s of ['L', 'R'] as const) {
            if (shown[`hand${s}`].distanceTo(B) > hoops.Ball.r + 0.09) continue;
            Probe.frame(b, `hand${s}`, pa, q);
            const asked = pa.add(_p.copy(b.palm[s]).sub(b.at[`hand${s}`]).applyQuaternion(q)).distanceTo(B);
            // (a hand the pose puts on the ball but his arm cannot get there is not on it, kept out or not)
            if (asked > hoops.Ball.r + 0.09) continue;
            const off = Math.abs(on[s] - asked), key = Probe.key(x), m = (most[key] ??= [0, 0]);
            if (off > m[0]) { const k = b.keeper!; why[key] = `${s} t ${x.t.toFixed(2)} ${k.was[s]} ${Object.entries(k.state[s]).map(([n, v]) => n + ' ' + (v / DEG).toFixed(0)).join(' ')} asked ${(asked * 100).toFixed(1)} on ${(on[s] * 100).toFixed(1)}`; }
            m[0] = Math.max(m[0], off); m[1]++;
          }
        }
      }
    } finally { G.pilot = null; G.rematch = false; Probe.off(bodies, false); }
    return Object.entries(most).map(([k, [m, n]]) => `${k.padEnd(24)} palm to ball, kept out vs as asked: at most ${(m * 100).toFixed(2)} cm apart, over ${n} hand-frames   ${why[k] ?? ''}`).join('\n');
  },
  /** (dev) A fingerprint of a body's pose through a fixed script of moves, run by a fresh Baller of its own on that
   *  body (so nothing of the game's state comes into it): a jump shot held and let go, a pump fake, a lay-up, a dunk,
   *  a hop, a crossover, a spin, a step back, a dribble run, a jump and a reach without the ball. Every frame every
   *  bone's turn and place and every number of the shown pose go into it. `who`: 'hero' or 'rival'. */
  script(hoops: { Game: { hero: unknown; rival: unknown }; hold: boolean }, who: 'hero' | 'rival' = 'hero'): string {
    hoops.hold = true;
    const real = (who === 'hero' ? hoops.Game.hero : hoops.Game.rival) as { constructor: new (b: unknown) => unknown; body: unknown; foe: unknown };
    const B = new real.constructor(real.body) as { put(x: number, z: number, has?: boolean, yaw?: number): void; start(a: string): void; begin(k: string): boolean; frame(dt: number, t: number): void; intent: { x: number; z: number; sprint: boolean; shoot: boolean; tap: Record<string, boolean> }; body: { bone: Record<string, Bone> }; shown: Record<string, unknown>; foe: unknown };
    B.foe = real.foe;
    let h1 = 0, h2 = 0, n = 0, time = 0;
    const mix = (v: number): void => { const k = Math.round(v * 1e6); h1 = (Math.imul(h1 ^ k, 2654435761) + n) | 0; h2 = (h2 + k * 31 + (h1 >>> 7)) | 0; n++; };
    const I = B.intent;
    const step = (frames: number, each?: (i: number) => void): void => {
      for (let i = 0; i < frames; i++) {
        each?.(i); B.frame(1 / 60, (time += 1 / 60));
        for (const k in I.tap) I.tap[k] = false;
        for (const j of Object.values(B.body.bone)) { const q = j.quaternion, p = j.position; mix(q.x); mix(q.y); mix(q.z); mix(q.w); mix(p.x); mix(p.y); mix(p.z); }
        for (const v of Object.values(B.shown)) if (v instanceof Vector3) { mix(v.x); mix(v.y); mix(v.z); } else if (typeof v === 'number') mix(v);
      }
    };
    const go = (x: number, z: number, has: boolean, tap: string, frames: number, hold = 0): void => {
      B.put(x, z, has); I.x = I.z = 0; I.sprint = false; I.shoot = tap === 'shoot'; step(30);
      step(frames, (i) => { if (i === 0) I.tap[tap] = true; if (i === hold) I.shoot = false; });
    };
    go(0, 5.5, true, 'shoot', 90, 34); go(0, 5.5, true, 'pump', 50); go(0, 4.5, true, 'jump', 60); go(0, 2.4, true, 'jump', 110);
    go(0, 8, true, 'jump', 60); go(0, 6, true, 'left', 40); go(0, 6, true, 'right', 40); go(0, 6, true, 'right', 20); step(50, (i) => { if (i === 0) I.tap.right = true; }); go(0, 6, true, 'back', 40);
    B.put(0, 9, true); I.x = 1; I.z = -0.5; I.sprint = true; step(90); I.x = I.z = 0; I.sprint = false;
    go(0, 4, false, 'jump', 60); go(0, 4, false, 'left', 40);
    return `${n} numbers, print ${(h1 >>> 0).toString(16)}-${(h2 >>> 0).toString(16)}`;
  },
  /** what he is doing, as the table sorts it */
  key(x: Baller_): string {
    const a = x.act;
    if (a === 'free' || a === 'land') return x.has ? `${a} (ball)` : x.guard > 0.01 ? `${a} (guarding)` : `${a} (off ball)`;
    if (a === 'shoot') return x.let ? 'shoot: release+follow' : x.t < 0.5 ? 'shoot: gather+set' : 'shoot: set (top)';
    if (a === 'layup' || a === 'dunk') return `${a}${x.let ? ': after release' : ''}`;
    return a;
  },
  /** Run `seconds` more and fold it into what is kept in this tab's session under `name` (a reload loses nothing). */
  async more(hoops: RunHoops, name: string, seconds: number, off: boolean): Promise<string> {
    const w = (await Probe.run(hoops, seconds, off)) as Record<string, Worst>, all = JSON.parse(sessionStorage.getItem('keepout-' + name) ?? '{}') as Record<string, Worst>;
    for (const [k, v] of Object.entries(w)) {
      if (k.startsWith('_')) continue;
      const o = all[k];
      if (!o) { all[k] = v; continue; }
      o.frames += v.frames; o.over += v.over; o.ball = Math.max(o.ball ?? 0, v.ball ?? 0);
      if (v.pen > o.pen) Object.assign(o, { pen: v.pen, t: v.t, limb: v.limb, least: v.least, hand: v.hand, st: v.st });
    }
    sessionStorage.setItem('keepout-' + name, JSON.stringify(all));
    return Probe.table(all);
  },
  table(w: Record<string, Worst>): string {
    return Object.entries(w).filter(([k]) => !k.startsWith('_')).sort((a, b) => b[1].pen - a[1].pen)
      .map(([k, v]) => `${k.padEnd(24)} ${(v.pen * 100).toFixed(1).padStart(5)} cm  t ${v.t.toFixed(2)} s  ${v.limb.padEnd(16)} ${v.frames} frames, ${((100 * v.over) / Math.max(v.frames, 1)).toFixed(0)}% over 0.5 cm  ball ${((v.ball ?? 0) * 100).toFixed(1)} (hand ${((v.hand ?? 0) * 100).toFixed(1)}, best elbow ${((v.least ?? 0) * 100).toFixed(1)}) ${v.st ?? ''}`).join('\n');
  },
};
interface Worst { ball?: number; st?: string; pen: number; t: number; limb: string; frames: number; over: number; least?: number; hand?: number; at?: number[][] }
type RunHoops = { Ball?: { pos: Vector3; mesh?: Object3D }; Game: { hero: Baller_; rival: Baller_ | null; frame(dt: number): void; quick: boolean; pilot: unknown; rematch: boolean; time: number; duel(): boolean; match(): void }; hold: boolean; sim?: unknown };
type Hoops = { Game: { hero: Baller_; rival: Baller_ | null; frame(dt: number): void; quick: boolean; pilot: unknown; rematch: boolean; duel(): boolean; match(): void }; hold: boolean };
interface Baller_ { body: Bodyish; act: string; has: boolean; guard: number; t: number; let: boolean }
