import { Vector3 } from 'three';
import { Input } from '../core/input';
import { dice, sat, wrap } from '../core/math';
import { Match } from '../game/match';
import { Court } from '../world/court';
import { Ball, GRAVITY } from './ball';
import { ASKS, SHOT, type Baller, type Intent } from './baller';
import { Defence, EVEN, walled, type Edge } from './defence';

const _mv = { x: 0, y: 0 };

export function hands(out: Intent): void {
  Input.move(_mv);
  const yaw = Input.yaw;
  out.x = Math.sin(yaw) * _mv.y - Math.cos(yaw) * _mv.x;
  out.z = Math.cos(yaw) * _mv.y + Math.sin(yaw) * _mv.x;
  out.sprint = !!Input.keys.sprint;
  out.shoot = !!Input.keys.shoot;
  for (const k of ASKS) out.tap[k] = !!Input.tap[k];
}

export interface Grit {
  reaction: number;
  release: number;
  aggression: number;
  selection: number;
  bite: number;
  freeze: number;
  room: number;
  recover: number;
  reach: number;
  rise: number;
  pull: number;
  force: number;
  edge: Edge;
}
export const GRITS = {
  standard: { reaction: 0.28, release: 0.075, aggression: 0.45, selection: 0.55, bite: 0.5025, freeze: 0, room: 1, recover: 1,
    reach: 0.18, rise: 1, pull: 0, force: 0, edge: EVEN },
  demo: { reaction: 0.34, release: 0.1, aggression: 0.3, selection: 0.4, bite: 0.75, freeze: 0.3, room: 1.1, recover: 0.7,
    reach: 0.05, rise: 0.5, pull: 0.5, force: 0.5, edge: { press: 0.5, rattle: 0.25, steal: 0.5, block: 0.35 } },
} satisfies Record<string, Grit>;
const PRESET: keyof typeof GRITS = 'demo';
const askedGrit = import.meta.env.DEV && typeof location !== 'undefined' ? new URLSearchParams(location.search).get('grit') : null;
export const GRIT: Grit = GRITS[askedGrit === 'standard' || askedGrit === 'demo' ? askedGrit : PRESET];

interface Glimpse {
  at: number;
  x: number; z: number; vx: number; vz: number; y: number;
  act: string; t: number; has: boolean; beaten: boolean;
  bx: number; by: number; bz: number; bvx: number; bvy: number; bvz: number; held: boolean;
}
const SEEN = 72;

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
  then(now: number, ago: number): Glimpse {
    const want = now - ago;
    for (let k = 0; k < SEEN; k++) {
      const g = this.log[(this.i - k + SEEN) % SEEN];
      if (g.at <= want) return g;
    }
    return this.log[(this.i + 1) % SEEN];
  }
}

function foresee(g: Glimpse, ahead: number, out: { x: number; y: number; z: number }): void {
  out.x = g.bx + g.bvx * ahead; out.z = g.bz + g.bvz * ahead;
  out.y = Math.max(Ball.r, g.by + g.bvy * ahead - 0.5 * GRAVITY * ahead * ahead);
}

function toward(me: Baller, out: Intent, x: number, z: number, ease = 0.5): number {
  const dx = x - me.pos.x, dz = z - me.pos.z, d = Math.hypot(dx, dz);
  if (d < 0.05) { out.x = 0; out.z = 0; return d; }
  const k = Math.min(1, d / ease) / d;
  out.x = dx * k; out.z = dz * k;
  return d;
}
function quiet(out: Intent): void { out.x = 0; out.z = 0; out.sprint = false; out.shoot = false; for (const k of ASKS) out.tap[k] = false; }

type Plan = 'size' | 'drive' | 'jumper' | 'pull' | 'out' | 'after';

export class Mind {
  eyes: Eyes;
  rnd: () => number;
  plan: Plan = 'size'; planT = 0; way: -1 | 1 = -1;
  moveAt = 0; aim = SHOT.SWEET; shooting = false;
  then = ''; thenAt = 0;
  read = -1; bite = false; jumpAt = 9;
  lag = 0.28; now = 0; lagT = 0;
  crash = false;
  spot = { x: 0, y: 0, z: 0 };
  cushion = { base: 1.5, arc: 1.25, far: 1.9, clear: 2.1 };
  pullAt = 4.5; moveSeen = -1; still = 0;

  constructor(readonly me: Baller, readonly him: Baller, readonly mySide: 0 | 1 = 1, public grit: Grit = { ...GRIT }, seed = 4242) {
    this.eyes = new Eyes(him);
    this.rnd = dice(seed);
  }
  gauss(): number { const u = Math.max(1e-6, this.rnd()), v = this.rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

  think(out: Intent, dt: number, now: number): void {
    const me = this.me, G = this.grit;
    this.now = now;
    Defence.edge.set(me, G.edge);
    this.eyes.look(now);
    if ((this.lagT -= dt) <= 0) { this.lag = Math.max(0.12, G.reaction + 0.05 * this.gauss()); this.lagT = 0.4 + this.rnd() * 0.4; }
    const g = this.eyes.then(now, this.lag);
    if (me.act === 'shoot' && !me.let) { quiet(out); out.shoot = (me.t + dt) / SHOT.FILL < this.aim; return; }
    quiet(out);
    if (this.then && now >= this.thenAt) { out.tap[this.then] = true; this.then = ''; }
    if (Match.phase === 'over') return;
    if (Match.phase === 'dead') { this.drift(out); return; }
    if (Match.phase === 'check') {
      if (Match.ball === this.side() && me.has) { this.plan = 'size'; this.planT = now; if (this.rnd() < dt / 0.5) this.offence(out, g, dt); }
      return;
    }
    if (me.has) this.offence(out, g, dt);
    else if (this.him.has || (g.has && g.held)) this.defence(out, g, dt);
    else this.loose(out, g);
  }
  side(): 0 | 1 { return this.mySide; }

  drift(out: Intent): void { if (toward(this.me, out, 0, 6.8, 1.5) < 1) quiet(out); out.sprint = false; this.shooting = false; }

  offence(out: Intent, g: Glimpse, dt: number): void {
    const me = this.me, G = this.grit, rimR = Court.dims.court.arcR, now = this.now;
    const d = me.toRim();
    const hx = g.x - me.pos.x, hz = g.z - me.pos.z, gap = Math.hypot(hx, hz) || 1e-3;
    const front = (hx * -me.pos.x + hz * -me.pos.z) / (gap * (d || 1e-3));
    const lane = front < 0.3 || gap > 2.6 || g.beaten || g.y > 0.15;
    const busy = me.act !== 'free';
    if (me.act === 'shoot' || me.act === 'layup' || me.act === 'dunk') return;
    if (me.act !== 'free' && me.act !== 'hesi' && me.act !== 'cross' && me.act !== 'land') { this.keepGoing(out); return; }

    if (Match.clear) {
      this.plan = 'out';
      let ox = me.pos.x, oz = Math.max(me.pos.z, 1.5);
      const l = Math.hypot(ox, oz) || 1; ox /= l; oz /= l;
      const side = (hx * oz - hz * ox) > 0 ? -1 : 1;
      const tx = ox * (rimR + 1.2) + (gap < 1.6 ? side * oz * 1.2 : 0), tz = oz * (rimR + 1.2) - (gap < 1.6 ? side * ox * 1.2 : 0);
      toward(me, out, Math.max(-5.6, Math.min(5.6, tx)), Math.min(10.5, tz), 0.4);
      out.sprint = gap < 2.5;
      return;
    }
    if (this.plan === 'out') { this.plan = 'size'; this.planT = now; }

    const held = now - this.planT, clock = Match.clock;
    const three = d > rimR + 0.15, range = d < (three ? rimR + 1.6 : rimR);
    const open = sat((gap - 0.9) / 1.6) * (front > 0.3 ? 1 : 1.3) * (g.y > 0.15 ? 1.5 : 1);
    const want = 0.35 + 0.5 * G.selection - (clock < 6 ? 0.4 : 0) - (held > 7 ? 0.3 : 0);
    const likes = three ? 0.55 + 0.25 * (1 - G.selection) : d > 2.8 ? 0.85 : 0.2;
    if (!busy && range && d > 2.8 && open > want && this.plan !== 'drive' && this.rnd() < dt * 6 * likes) { this.shoot(out); return; }
    if (this.plan === 'pull' && !busy && d > 2.8) { this.shoot(out); return; }
    if (this.plan === 'jumper' && !busy && d > 2.8 && d < this.pullAt) { this.shoot(out); return; }
    if (!busy && d > 2.8 && clock < 5 && this.rnd() < dt * G.force) { this.shoot(out); return; }

    if (d < 3.1 && me.pos.z > -0.2) {
      if (d < 2.6 || !walled(me) || this.rnd() < dt * 3) { out.tap.jump = true; this.plan = 'size'; return; }
    }

    if (this.plan === 'size') {
      const wing = this.way * -2.6;
      toward(me, out, wing, Math.max(6.4, Math.min(8, me.pos.z)), 1.0);
      out.x *= 0.5; out.z *= 0.5;
      if (held > 0.5 + this.rnd() * 0.9 || lane) {
        this.plan = !lane && this.rnd() < G.pull ? 'jumper' : 'drive'; this.planT = now; this.way = this.rnd() < 0.68 ? -1 : 1;
        this.pullAt = 3.4 + this.rnd() * 2.2;
      }
    }
    if (this.plan === 'drive' || this.plan === 'jumper') {
      const ux = -me.pos.x / (d || 1), uz = -me.pos.z / (d || 1), off = gap < 2.2 && front > 0.3 ? 0.9 : 0.2;
      toward(me, out, uz * this.way * off, -ux * this.way * off, 0.3);
      out.sprint = true;
      if (this.plan === 'drive' && gap < 1.7 && front > 0.35 && now > this.moveAt && !busy) this.move(gap, d, g);
      if (this.plan === 'jumper' && gap < 1.2 && d > 2.8 && !busy) { if (d < this.pullAt + 1) { this.shoot(out); return; } this.plan = 'drive'; }
      if (held > 4 && gap < 1.0 && Math.hypot(me.vel.x, me.vel.z) < 1) { this.plan = 'size'; this.planT = now; }
    }
    if (this.plan === 'after') {
      const ux = -me.pos.x / (d || 1), uz = -me.pos.z / (d || 1);
      out.x = ux * 0.8 + uz * this.way * 0.6; out.z = uz * 0.8 - ux * this.way * 0.6;
      const l = Math.hypot(out.x, out.z); out.x /= l; out.z /= l; out.sprint = true;
      if (now - this.planT > 0.7) { this.plan = 'drive'; this.planT = now; }
    }
    void dt;
  }
  keepGoing(out: Intent): void {
    const me = this.me, d = me.toRim() || 1;
    if (me.act === 'back' || me.act === 'pump') return;
    const ux = -me.pos.x / d, uz = -me.pos.z / d;
    out.x = ux * 0.75 + uz * this.way * 0.65; out.z = uz * 0.75 - ux * this.way * 0.65; out.sprint = true;
  }
  move(gap: number, d: number, g: Glimpse): void {
    const me = this.me, out = me.intent, r = this.rnd(), now = this.now;
    this.moveAt = now + 0.7 + this.rnd() * 0.7;
    const hx = g.x - me.pos.x, hz = g.z - me.pos.z, ux = -me.pos.x / (d || 1), uz = -me.pos.z / (d || 1);
    const lean = hx * uz - hz * ux;
    const free: -1 | 1 = lean > 0.15 ? -1 : lean < -0.15 ? 1 : this.way;
    const three = d > Court.dims.court.arcR - 0.3 && d < Court.dims.court.arcR + 1.2;
    const mid = d > 3.2 && d < Court.dims.court.arcR;
    const k = me.hand;
    void out;
    if (r < 0.36) {
      const tap = free > 0 ? 'left' : 'right';
      this.ask(tap); this.way = free; this.after();
    } else if (r < 0.54) {
      this.ask(k > 0 ? 'left' : 'right'); this.after();
    } else if (r < 0.68 && gap < 1.2) {
      this.ask(k > 0 ? 'left' : 'right'); this.then = k > 0 ? 'left' : 'right'; this.thenAt = now + 0.2; this.after();
    } else if (r < 0.84 && (three || mid)) {
      this.ask('back'); this.plan = 'pull'; this.planT = now;
    } else if (mid || three) {
      this.ask('pump'); this.plan = 'pull'; this.planT = now;
      if (this.rnd() < 0.5) { this.plan = 'after'; }
    } else {
      this.ask(free > 0 ? 'left' : 'right'); this.way = free; this.after();
    }
  }
  ask(k: string): void { this.me.intent.tap[k] = true; }
  after(): void { this.plan = 'after'; this.planT = this.now; }
  shoot(out: Intent): void {
    const G = this.grit;
    out.tap.shoot = true; out.shoot = true;
    this.aim = SHOT.SWEET + this.gauss() * G.release * (1 + 0.6 * this.me.press);
    this.plan = 'size'; this.planT = this.now;
    this.crash = this.rnd() < 0.25 + 0.45 * G.aggression;
  }

  defence(out: Intent, g: Glimpse, dt: number): void {
    const me = this.me, G = this.grit, rimR = Court.dims.court.arcR;
    if (me.act !== 'free' && me.act !== 'land') return;
    const mx = g.x + g.vx * this.lag, mz = g.z + g.vz * this.lag, md = Math.hypot(mx, mz) || 1e-3;
    const ux = -mx / md, uz = -mz / md;
    const gap = Math.hypot(g.x - me.pos.x, g.z - me.pos.z);
    const C = this.cushion;
    let cushion = C.base;
    if (Match.clear) cushion = C.clear;
    else if (md > rimR + 2.2) cushion = C.far;
    else if (md > rimR - 0.5) cushion = C.arc;
    cushion *= G.room;
    const up = g.act === 'shoot' || g.act === 'pump';
    if (up) {
      const began = g.at - g.t;
      if (Math.abs(began - this.read) > 0.05) {
        this.read = began;
        this.bite = this.rnd() < G.bite;
        this.jumpAt = 0.38 + 0.3 * (G.reaction - 0.2) + 0.07 * this.gauss();
      }
      cushion = 0.75;
      const lift = g.y > 0.04;
      if (gap < 1.9 && ((this.bite && g.t >= this.jumpAt - this.lag) || (!this.bite && lift && gap < 1.4))) { out.tap.shoot = true; this.read = began; this.bite = false; this.jumpAt = 9; }
    } else if (g.act === 'layup' && gap < 1.7 && g.t < 0.3) {
      const began = g.at - g.t;
      if (Math.abs(began - this.read) > 0.05) { this.read = began; this.bite = this.rnd() < G.rise; }
      if (this.bite) out.tap.shoot = true;
    }
    if (g.has && (g.act === 'hesi' || g.act === 'cross' || g.act === 'spin' || g.act === 'back')) {
      const began = g.at - g.t;
      if (Math.abs(began - this.moveSeen) > 0.05) { this.moveSeen = began; if (this.rnd() < G.freeze) this.still = this.now + this.lag + 0.25; }
    }
    if (!up && this.now < this.still) return;
    const along = (me.pos.x - mx) * ux + (me.pos.z - mz) * uz;
    const keep = !up && along > 0.5 && along < cushion ? along : along < 0.3 ? Math.max(cushion, Math.min(md * 0.55, 3)) : cushion;
    toward(me, out, mx + ux * keep, mz + uz * keep, 0.45);
    out.sprint = Math.hypot(mx + ux * keep - me.pos.x, mz + uz * keep - me.pos.z) > 0.25;
    if (along < 0.3) { out.x *= G.recover; out.z *= G.recover; }
    if (!up && g.has && g.act === 'free' && gap < 1.05 && me.beaten <= 0 && this.rnd() < dt * G.reach) {
      me.toOwn(_o, Ball.pos);
      out.tap[_o.x >= 0 ? 'left' : 'right'] = true;
    }
  }

  loose(out: Intent, g: Glimpse): void {
    const me = this.me, G = this.grit;
    if (me.act !== 'free' && me.act !== 'land') return;
    const flying = !g.held && Ball.air < 1.6 && !Ball.struck && Match.worth > 0;
    const mine = Match.shooter === this.side();
    if (flying) {
      if (mine && !this.crash) {
        const hd = Math.hypot(g.x, g.z) || 1;
        toward(me, out, g.x - (g.x / hd) * 1.3, g.z - (g.z / hd) * 1.3, 0.6);
        return;
      }
      const hd = Math.hypot(g.x, g.z) || 1, k = Math.min(1.9, hd - 0.4);
      toward(me, out, (g.x / hd) * k, (g.z / hd) * k, 0.5);
      out.sprint = true;
      return;
    }
    const reach = Math.hypot(g.bx - me.pos.x, g.bz - me.pos.z), ahead = Math.min(0.9, reach / 6.0) + this.lag;
    foresee(g, ahead, this.spot);
    toward(me, out, this.spot.x, this.spot.z, 0.3);
    out.sprint = true;
    const near = Math.hypot(Ball.pos.x - me.pos.x, Ball.pos.z - me.pos.z);
    if (near < 0.9 && Ball.pos.y > 1.45 && Ball.pos.y < 2.3 && Ball.vel.y < 1 && this.rnd() < 0.5 + 0.4 * G.aggression) out.tap.jump = true;
    void wrap;
  }
}
const _o = new Vector3();
