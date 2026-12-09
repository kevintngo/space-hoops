// Minds. A body on the court (baller.ts) does what its intent says; a mind writes that intent each frame. The hero's
// mind is the player's hands. A rival's mind is beside it: it reads the same court and writes the same few things
// (which way to go, whether to sprint, whether the shot is held, what to ask for), and nothing else. It sees the other
// man late (a reaction delay), times its own release by the same meter with a human's error, and once it has jumped
// it has jumped.
//
// What it does. With the ball: takes it back if it must; sizes the man up (a jab, a hesitation); drives when the lane
// is open, pulls up when given room, uses a move when he is up close (a crossover to the other hand and away, a
// hesitation and go, a spin when he is tight, a step-back into a jumper, a pump fake to get him in the air), and
// finishes at the rim with a dunk or a lay-up. Without it: stands between his man and the rim, closes out on a shooter,
// jumps at the shot (on the first sight of it if he bites, which a pump fake punishes; else late, at the lift), reaches
// now and then, boxes out and goes after the rebound.
//
// His habits, to be learnt and beaten: he likes going to his right; a step-back is always a shot; he bites on fakes
// about half the time; he plays off a man who must take it back; he reaches at a plain dribble up close, not at a
// crossover.
import { Vector3 } from 'three';
import { Input } from '../core/input';
import { dice, sat, wrap } from '../core/math';
import { Match } from '../game/match';
import { Court } from '../world/court';
import { Ball, GRAVITY } from './ball';
import { ASKS, SHOT, type Baller, type Intent } from './baller';
import { Defence, EVEN, walled, type Edge } from './defence';

const _mv = { x: 0, y: 0 };

/** The player's keys (or thumbs): movement is in the eye's own frame, so forward is always away from the camera. */
export function hands(out: Intent): void {
  Input.move(_mv);
  const yaw = Input.yaw;
  out.x = Math.sin(yaw) * _mv.y - Math.cos(yaw) * _mv.x;
  out.z = Math.cos(yaw) * _mv.y + Math.sin(yaw) * _mv.x;
  out.sprint = !!Input.keys.sprint;
  out.shoot = !!Input.keys.shoot;
  for (const k of ASKS) out.tap[k] = !!Input.tap[k];
}

// ===================================================================================================== how good he is
/** The few numbers that make him hard or easy. */
export interface Grit {
  /** how late he sees what the other man does (s) */
  reaction: number;
  /** how far his release strays from the middle of the mark (one standard deviation, as a share of the meter) */
  release: number;
  /** how readily he takes a risk (0..1): drives into a body, reaches for the ball, bites on a fake, crashes the glass */
  aggression: number;
  /** how good a look he waits for (0: he shoots anything, 1: only open shots) */
  selection: number;
  /** the chance he leaves his feet on the first sight of a shot (so a pump fake gets him in the air) */
  bite: number;
  /** the chance a dribble move (hesitation, crossover, spin, step back) freezes him for a beat */
  freeze: number;
  /** how far off his man he plays, as a share of the usual cushion */
  room: number;
  /** how fast he gets back in front once beaten (1: flat out; less: he trails the play) */
  recover: number;
  /** reaches for the ball per second, at a plain dribble up close */
  reach: number;
  /** the chance he goes up at a lay-up he sees coming */
  rise: number;
  /** the chance, done sizing up, that he settles for a pull-up jumper rather than going to the rim */
  pull: number;
  /** chance per second, under 5 s on the clock, that he forces up what he has */
  force: number;
  /** what he does to the other man, as a share of the plain sums (his contest, its rattle, his strip, his block) */
  edge: Edge;
}
/** The presets. `standard`: beaten by a decent player a little more often than not, in close games. `demo`: a fair
 *  game the man at the controls wins most of the time (slower, softer off the ball, kinder to his shooting). */
export const GRITS = {
  standard: { reaction: 0.28, release: 0.075, aggression: 0.45, selection: 0.55, bite: 0.5025, freeze: 0, room: 1, recover: 1,
    reach: 0.18, rise: 1, pull: 0, force: 0, edge: EVEN },
  demo: { reaction: 0.34, release: 0.1, aggression: 0.3, selection: 0.4, bite: 0.75, freeze: 0.3, room: 1.1, recover: 0.7,
    reach: 0.05, rise: 0.5, pull: 0.5, force: 0.5, edge: { press: 0.5, rattle: 0.25, steal: 0.5, block: 0.35 } },
} satisfies Record<string, Grit>;
/** The one word: which preset he plays at (a page can ask for the other with ?grit=standard or ?grit=demo). */
export const PRESET: keyof typeof GRITS = 'demo';
const askedGrit = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('grit');
export const GRIT: Grit = GRITS[askedGrit === 'standard' || askedGrit === 'demo' ? askedGrit : PRESET];

// ===================================================================================================== what he sees
/** The other man and the ball, as they were at a moment. */
interface Glimpse {
  at: number;
  x: number; z: number; vx: number; vz: number; y: number;
  act: string; t: number; has: boolean; beaten: boolean;
  bx: number; by: number; bz: number; bvx: number; bvy: number; bvz: number; held: boolean;
}
const SEEN = 72;

/** A memory of the last second or so of what was in front of him: he acts on it late, as anyone does. */
export class Eyes {
  log: Glimpse[] = Array.from({ length: SEEN }, () => ({ at: -9, x: 0, z: 0, vx: 0, vz: 0, y: 0, act: 'free', t: 0, has: false, beaten: false, bx: 0, by: 0, bz: 0, bvx: 0, bvy: 0, bvz: 0, held: true }));
  i = 0;
  constructor(readonly him: Baller) {}
  look(now: number): void {
    const g = this.log[this.i = (this.i + 1) % SEEN], h = this.him;
    g.at = now; g.x = h.pos.x; g.z = h.pos.z; g.vx = h.vel.x; g.vz = h.vel.z; g.y = h.pos.y;
    g.act = h.act; g.t = h.t; g.has = h.has; g.beaten = h.beaten > 0;
    g.bx = Ball.pos.x; g.by = Ball.pos.y; g.bz = Ball.pos.z; g.bvx = Ball.vel.x; g.bvy = Ball.vel.y; g.bvz = Ball.vel.z; g.held = Ball.held;
  }
  /** What he had seen by `ago` seconds back. */
  then(now: number, ago: number): Glimpse {
    const want = now - ago;
    for (let k = 0; k < SEEN; k++) {
      const g = this.log[(this.i - k + SEEN) % SEEN];
      if (g.at <= want) return g;
    }
    return this.log[(this.i + 1) % SEEN];
  }
}

/** A loose ball, carried on by what he saw of it (anyone can follow a ball in the air): where it will be in `ahead` s. */
function foresee(g: Glimpse, ahead: number, out: { x: number; y: number; z: number }): void {
  out.x = g.bx + g.bvx * ahead; out.z = g.bz + g.bvz * ahead;
  out.y = Math.max(Ball.r, g.by + g.bvy * ahead - 0.5 * GRAVITY * ahead * ahead);
}

/** Point an intent at (x, z), easing in over the last `ease` metres. */
function toward(me: Baller, out: Intent, x: number, z: number, ease = 0.5): number {
  const dx = x - me.pos.x, dz = z - me.pos.z, d = Math.hypot(dx, dz);
  if (d < 0.05) { out.x = 0; out.z = 0; return d; }
  const k = Math.min(1, d / ease) / d;
  out.x = dx * k; out.z = dz * k;
  return d;
}
function quiet(out: Intent): void { out.x = 0; out.z = 0; out.sprint = false; out.shoot = false; for (const k of ASKS) out.tap[k] = false; }

// ===================================================================================================== his mind
type Plan = 'size' | 'drive' | 'jumper' | 'pull' | 'out' | 'after';

export class Mind {
  eyes: Eyes;
  rnd: () => number;
  /** what he is doing with the ball, since when, and which way he means to go (1 his left, -1 his right) */
  plan: Plan = 'size'; planT = 0; way: -1 | 1 = -1;
  /** when he may next make a move; the release he aims at; the shot he is in the middle of */
  moveAt = 0; aim = SHOT.SWEET; shooting = false;
  /** a second tap still to come (a spin is a hesitation and the same hand again), and when */
  then = ''; thenAt = 0;
  /** the other man's shot he has made up his mind about (when it began), whether he bit, and when he will jump */
  read = -1; bite = false; jumpAt = 9;
  /** how late he is seeing just now (it wanders a little), and the clock */
  lag = 0.28; now = 0; lagT = 0;
  /** he goes for an offensive rebound on this shot */
  crash = false;
  spot = { x: 0, y: 0, z: 0 };
  /** how far off his man he plays (m): mostly; out by the arc (a shooter's range); far out; off a man who must take it back */
  cushion = { base: 1.5, arc: 1.25, far: 1.9, clear: 2.1 };
  /** where a pull-up jumper goes up (from the rim, m); a dribble move he has seen, and until when it froze him */
  pullAt = 4.5; moveSeen = -1; still = 0;

  constructor(readonly me: Baller, readonly him: Baller, readonly mySide: 0 | 1 = 1, public grit: Grit = { ...GRIT }, seed = 4242) {
    this.eyes = new Eyes(him);
    this.rnd = dice(seed);
  }
  /** a normal deviate (for errors that bunch round nothing) */
  gauss(): number { const u = Math.max(1e-6, this.rnd()), v = this.rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

  think(out: Intent, dt: number, now: number): void {
    const me = this.me, G = this.grit;
    this.now = now;
    Defence.edge.set(me, G.edge);
    this.eyes.look(now);
    if ((this.lagT -= dt) <= 0) { this.lag = Math.max(0.12, G.reaction + 0.05 * this.gauss()); this.lagT = 0.4 + this.rnd() * 0.4; }
    const g = this.eyes.then(now, this.lag);
    // (the shot he is in: the key stays down till the release he aims at; nothing else is asked meanwhile)
    if (me.act === 'shoot' && !me.let) { quiet(out); out.shoot = (me.t + dt) / SHOT.FILL < this.aim; return; }
    quiet(out);
    if (this.then && now >= this.thenAt) { out.tap[this.then] = true; this.then = ''; }
    if (Match.phase === 'over') return;
    if (Match.phase === 'dead') { this.drift(out); return; }
    if (Match.phase === 'check') {
      // at the top: a beat to look at him, then go
      if (Match.ball === this.side() && me.has) { this.plan = 'size'; this.planT = now; if (this.rnd() < dt / 0.5) this.offence(out, g, dt); }
      return;
    }
    if (me.has) this.offence(out, g, dt);
    else if (this.him.has || (g.has && g.held)) this.defence(out, g, dt);
    else this.loose(out, g, dt);
  }
  side(): 0 | 1 { return this.mySide; }

  /** After a whistle: drift back towards the top, unhurried. */
  drift(out: Intent): void { if (toward(this.me, out, 0, 6.8, 1.5) < 1) quiet(out); out.sprint = false; this.shooting = false; }

  // ------------------------------------------------------------------------------------------------- with the ball
  offence(out: Intent, g: Glimpse, dt: number): void {
    const me = this.me, G = this.grit, rimR = Court.dims.court.arcR, now = this.now;
    const d = me.toRim();
    // the man, as seen: how far, how much in front, how far up
    const hx = g.x - me.pos.x, hz = g.z - me.pos.z, gap = Math.hypot(hx, hz) || 1e-3;
    const front = (hx * -me.pos.x + hz * -me.pos.z) / (gap * (d || 1e-3));
    const lane = front < 0.3 || gap > 2.6 || g.beaten || g.y > 0.15;
    const busy = me.act !== 'free';
    if (me.act === 'shoot' || me.act === 'layup' || me.act === 'dunk') return;
    if (me.act !== 'free' && me.act !== 'hesi' && me.act !== 'cross' && me.act !== 'land') { this.keepGoing(out); return; }

    // ---- he must take it back
    if (Match.clear) {
      this.plan = 'out';
      let ox = me.pos.x, oz = Math.max(me.pos.z, 1.5);
      const l = Math.hypot(ox, oz) || 1; ox /= l; oz /= l;
      // round him if he is in the way
      const side = (hx * oz - hz * ox) > 0 ? -1 : 1;
      const tx = ox * (rimR + 1.2) + (gap < 1.6 ? side * oz * 1.2 : 0), tz = oz * (rimR + 1.2) - (gap < 1.6 ? side * ox * 1.2 : 0);
      toward(me, out, Math.max(-5.6, Math.min(5.6, tx)), Math.min(10.5, tz), 0.4);
      out.sprint = gap < 2.5;
      return;
    }
    if (this.plan === 'out') { this.plan = 'size'; this.planT = now; }

    const held = now - this.planT, clock = Match.clock;
    // ---- a shot (open enough for his taste, or the clock says it must be now)
    const three = d > rimR + 0.15, range = d < (three ? rimR + 1.6 : rimR);
    const open = sat((gap - 0.9) / 1.6) * (front > 0.3 ? 1 : 1.3) * (g.y > 0.15 ? 1.5 : 1);
    const want = 0.35 + 0.5 * G.selection - (clock < 6 ? 0.4 : 0) - (held > 7 ? 0.3 : 0);
    const likes = three ? 0.55 + 0.25 * (1 - G.selection) : d > 2.8 ? 0.85 : 0.2;
    if (!busy && range && d > 2.8 && open > want && this.plan !== 'drive' && this.rnd() < dt * 6 * likes) { this.shoot(out); return; }
    if (this.plan === 'pull' && !busy && d > 2.8) { this.shoot(out); return; }
    if (this.plan === 'jumper' && !busy && d > 2.8 && d < this.pullAt) { this.shoot(out); return; }
    // (late in the clock, now and then, he forces up what he has)
    if (!busy && d > 2.8 && clock < 5 && this.rnd() < dt * G.force) { this.shoot(out); return; }

    // ---- at the rim: finish
    if (d < 3.1 && me.pos.z > -0.2) {
      if (d < 2.6 || !walled(me) || this.rnd() < dt * 3) { out.tap.jump = true; this.plan = 'size'; return; }
    }

    // ---- choose: drive, size him up, or a move
    if (this.plan === 'size') {
      // a jab or two, slow, to the wing he likes, then go
      const wing = this.way * -2.6;
      toward(me, out, wing, Math.max(6.4, Math.min(8, me.pos.z)), 1.0);
      out.x *= 0.5; out.z *= 0.5;
      if (held > 0.5 + this.rnd() * 0.9 || lane) {
        this.plan = !lane && this.rnd() < G.pull ? 'jumper' : 'drive'; this.planT = now; this.way = this.rnd() < 0.68 ? -1 : 1;
        this.pullAt = 3.4 + this.rnd() * 2.2;
      }
    }
    if (this.plan === 'drive' || this.plan === 'jumper') {
      // at the rim, a body's width to the side he is going
      // (his left, as he faces the rim, is (uz, -ux))
      const ux = -me.pos.x / (d || 1), uz = -me.pos.z / (d || 1), off = gap < 2.2 && front > 0.3 ? 0.9 : 0.2;
      toward(me, out, uz * this.way * off, -ux * this.way * off, 0.3);
      out.sprint = true;
      // up close and in front of him: a move
      if (this.plan === 'drive' && gap < 1.7 && front > 0.35 && now > this.moveAt && !busy) this.move(gap, d, g);
      // (going up for a pull-up: the man right on him, it goes up now)
      // (still far out, he puts it on the floor instead)
      if (this.plan === 'jumper' && gap < 1.2 && d > 2.8 && !busy) { if (d < this.pullAt + 1) { this.shoot(out); return; } this.plan = 'drive'; }
      // walled up for long: back out and reset
      if (held > 4 && gap < 1.0 && Math.hypot(me.vel.x, me.vel.z) < 1) { this.plan = 'size'; this.planT = now; }
    }
    if (this.plan === 'after') {
      // just after a move: go hard the way it opened
      const ux = -me.pos.x / (d || 1), uz = -me.pos.z / (d || 1);
      out.x = ux * 0.8 + uz * this.way * 0.6; out.z = uz * 0.8 - ux * this.way * 0.6;
      const l = Math.hypot(out.x, out.z); out.x /= l; out.z /= l; out.sprint = true;
      if (now - this.planT > 0.7) { this.plan = 'drive'; this.planT = now; }
    }
    // (the hand he is going towards is the one he dribbles with)
    void dt;
  }
  /** Mid-move: keep going the way the move was meant to go. */
  keepGoing(out: Intent): void {
    const me = this.me, d = me.toRim() || 1;
    if (me.act === 'back' || me.act === 'pump') return;
    const ux = -me.pos.x / d, uz = -me.pos.z / d;
    out.x = ux * 0.75 + uz * this.way * 0.65; out.z = uz * 0.75 - ux * this.way * 0.65; out.sprint = true;
  }
  /** Pick a move against a man up close. */
  move(gap: number, d: number, g: Glimpse): void {
    const me = this.me, out = me.intent, r = this.rnd(), now = this.now;
    this.moveAt = now + 0.7 + this.rnd() * 0.7;
    // which side of him is open: the side he is not leaning to
    const hx = g.x - me.pos.x, hz = g.z - me.pos.z, ux = -me.pos.x / (d || 1), uz = -me.pos.z / (d || 1);
    const lean = hx * uz - hz * ux;                             // + : he is to my left of the line to the rim
    const free: -1 | 1 = lean > 0.15 ? -1 : lean < -0.15 ? 1 : this.way;
    const three = d > Court.dims.court.arcR - 0.3 && d < Court.dims.court.arcR + 1.2;
    const mid = d > 3.2 && d < Court.dims.court.arcR;
    const k = me.hand;                                          // 1 left, -1 right
    void out;
    if (r < 0.36) {
      // crossover to the open side (or a hesitation if the ball is already there), then away
      const tap = free > 0 ? 'left' : 'right';
      this.ask(tap); this.way = free; this.after();
    } else if (r < 0.54) {
      this.ask(k > 0 ? 'left' : 'right'); this.after();       // hesitation, and go
    } else if (r < 0.68 && gap < 1.2) {
      this.ask(k > 0 ? 'left' : 'right'); this.then = k > 0 ? 'left' : 'right'; this.thenAt = now + 0.2; this.after();   // the spin
    } else if (r < 0.84 && (three || mid)) {
      this.ask('back'); this.plan = 'pull'; this.planT = now;  // step back, and it is a shot
    } else if (mid || three) {
      this.ask('pump'); this.plan = 'pull'; this.planT = now;
      // (after the fake: if he went up, past him; else up with it, half the time)
      if (this.rnd() < 0.5) { this.plan = 'after'; }
    } else {
      this.ask(free > 0 ? 'left' : 'right'); this.way = free; this.after();
    }
  }
  ask(k: string): void { this.me.intent.tap[k] = true; }
  after(): void { this.plan = 'after'; this.planT = this.now; }
  /** Up with it: the key goes down, and the release he will aim at is chosen now (a human's error, worse when guarded). */
  shoot(out: Intent): void {
    const G = this.grit;
    out.tap.shoot = true; out.shoot = true;
    this.aim = SHOT.SWEET + this.gauss() * G.release * (1 + 0.6 * this.me.press);
    this.plan = 'size'; this.planT = this.now;
    this.crash = this.rnd() < 0.25 + 0.45 * G.aggression;
  }

  // ------------------------------------------------------------------------------------------------- without it
  defence(out: Intent, g: Glimpse, dt: number): void {
    const me = this.me, G = this.grit, rimR = Court.dims.court.arcR;
    if (me.act !== 'free' && me.act !== 'land') return;
    const mx = g.x + g.vx * this.lag, mz = g.z + g.vz * this.lag, md = Math.hypot(mx, mz) || 1e-3;
    const ux = -mx / md, uz = -mz / md;
    const gap = Math.hypot(g.x - me.pos.x, g.z - me.pos.z);
    // how far off him: off a man who must take it back, off a man far out; tight on a shooter in his range
    const C = this.cushion;
    let cushion = C.base;
    if (Match.clear) cushion = C.clear;
    else if (md > rimR + 2.2) cushion = C.far;
    else if (md > rimR - 0.5) cushion = C.arc;
    cushion *= G.room;
    // he sees a shot going up (a real one or a fake: the first of them looks the same)
    const up = g.act === 'shoot' || g.act === 'pump';
    if (up) {
      const began = g.at - g.t;
      if (Math.abs(began - this.read) > 0.05) {
        this.read = began;
        this.bite = this.rnd() < G.bite;
        // (when, in his shot, to leave the floor: his peak meets the release at 0.36; he is a little late on the whole)
        this.jumpAt = 0.38 + 0.3 * (G.reaction - 0.2) + 0.07 * this.gauss();
      }
      cushion = 0.75;
      // jump: on the motion if he bit, or at the lift if he waited for it
      const lift = g.y > 0.04;
      if (gap < 1.9 && ((this.bite && g.t >= this.jumpAt - this.lag) || (!this.bite && lift && gap < 1.4))) { out.tap.shoot = true; this.read = began; this.bite = false; this.jumpAt = 9; }
    } else if (g.act === 'layup' && gap < 1.7 && g.t < 0.3) {
      const began = g.at - g.t;
      if (Math.abs(began - this.read) > 0.05) { this.read = began; this.bite = this.rnd() < G.rise; }
      if (this.bite) out.tap.shoot = true;
    }
    // a dribble move he sees may freeze him for a beat (he is still turned the old way)
    if (g.has && (g.act === 'hesi' || g.act === 'cross' || g.act === 'spin' || g.act === 'back')) {
      const began = g.at - g.t;
      if (Math.abs(began - this.moveSeen) > 0.05) { this.moveSeen = began; if (this.rnd() < G.freeze) this.still = this.now + this.lag + 0.25; }
    }
    if (!up && this.now < this.still) return;
    // once he comes inside the cushion he is not given ground: held where he is on the line, he has to go round
    // beaten (not in front of him), he cuts the angle: back for a point on the man's way to the rim, nearer it
    const along = (me.pos.x - mx) * ux + (me.pos.z - mz) * uz;
    const keep = !up && along > 0.5 && along < cushion ? along : along < 0.3 ? Math.max(cushion, Math.min(md * 0.55, 3)) : cushion;
    toward(me, out, mx + ux * keep, mz + uz * keep, 0.45);
    out.sprint = Math.hypot(mx + ux * keep - me.pos.x, mz + uz * keep - me.pos.z) > 0.25;
    // (beaten, he gets back only as fast as he has it in him to)
    if (along < 0.3) { out.x *= G.recover; out.z *= G.recover; }
    // a reach: rarely, at a plain dribble up close, at the ball's side
    if (!up && g.has && g.act === 'free' && gap < 1.05 && me.beaten <= 0 && this.rnd() < dt * G.reach) {
      me.toOwn(_o, Ball.pos);
      out.tap[_o.x >= 0 ? 'left' : 'right'] = true;
    }
  }

  // ------------------------------------------------------------------------------------------------- loose ball
  loose(out: Intent, g: Glimpse, _dt: number): void {
    const me = this.me, G = this.grit;
    if (me.act !== 'free' && me.act !== 'land') return;
    const flying = !g.held && Ball.air < 1.6 && !Ball.struck && Match.worth > 0;
    const mine = Match.shooter === this.side();
    if (flying) {
      if (mine && !this.crash) {
        // back on defence: between him and the rim
        const hd = Math.hypot(g.x, g.z) || 1;
        toward(me, out, g.x - (g.x / hd) * 1.3, g.z - (g.z / hd) * 1.3, 0.6);
        return;
      }
      // box out (or crash): between him and the rim, near it
      const hd = Math.hypot(g.x, g.z) || 1, k = Math.min(1.9, hd - 0.4);
      toward(me, out, (g.x / hd) * k, (g.z / hd) * k, 0.5);
      out.sprint = true;
      return;
    }
    // after it: where it will be when he gets there
    const reach = Math.hypot(g.bx - me.pos.x, g.bz - me.pos.z), ahead = Math.min(0.9, reach / 6.0) + this.lag;
    foresee(g, ahead, this.spot);
    toward(me, out, this.spot.x, this.spot.z, 0.3);
    out.sprint = true;
    // up for it if it is coming down within reach over his head
    const near = Math.hypot(Ball.pos.x - me.pos.x, Ball.pos.z - me.pos.z);
    if (near < 0.9 && Ball.pos.y > 1.45 && Ball.pos.y < 2.3 && Ball.vel.y < 1 && this.rnd() < 0.5 + 0.4 * G.aggression) out.tap.jump = true;
    void wrap;
  }
}
const _o = new Vector3();
