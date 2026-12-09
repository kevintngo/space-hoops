import { dice, sat } from '../core/math';
import { Court } from '../world/court';
import { Ball } from './ball';
import { ASKS, LEAP, SHOT, type Baller, type Intent } from './baller';

type Drill = 'ft' | 'spot' | 'lay' | 'dunk';
type Step = 'go' | 'settle' | 'drive' | 'shot' | 'fetch' | 'look';

const WEIGHT: Record<Drill, number> = { ft: 1, spot: 1.6, lay: 1.1, dunk: 0.5 };
const DUNK_GAP = 25;
const SPREAD = { ft: 0.045, spot: 0.07 };
export const OFFER = 2.5;
const LOOK = [1.5, 2.6], LOOK_GAP = 6;

function quiet(out: Intent): void { out.x = 0; out.z = 0; out.sprint = false; out.shoot = false; for (const k of ASKS) out.tap[k] = false; }

export class Practice {
  rnd: () => number;
  drill: Drill | null = null; last: Drill | null = null; reps = 0; dunkAt = -99;
  step: Step = 'fetch';
  tx = 0; tz = 7; settle = 0; side: 1 | -1 = 1; aim = SHOT.SWEET; spot = -1;
  moveAt = 0; lookT = 0; lookCool = 0; glanceT = 0;
  away: { x: number; z: number; r: number } | null = null;
  shotAt = 0;
  now = 0;

  constructor(readonly me: Baller, readonly other: Baller, seed = 515) { this.rnd = dice(seed); }
  gauss(): number { const u = Math.max(1e-6, this.rnd()), v = this.rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

  reset(): void { this.drill = null; this.reps = 0; this.step = this.me.has ? 'go' : 'fetch'; this.lookT = 0; this.lookCool = 2; this.me.faceTo = null; }

  think(out: Intent, dt: number, now: number): void {
    const me = this.me, o = this.other;
    this.now = now;
    this.lookCool -= dt; this.glanceT -= dt;
    if (me.act === 'shoot' && !me.let) { quiet(out); out.shoot = (me.t + dt) / SHOT.FILL < this.aim; return; }
    quiet(out);
    me.faceTo = null;
    if (me.act !== 'free' && me.act !== 'hesi' && me.act !== 'cross' && me.act !== 'land') {
      if (me.act === 'spin') this.goTo(out, this.tx, this.tz, false);
      return;
    }
    const ox = o.pos.x - me.pos.x, oz = o.pos.z - me.pos.z, od = Math.hypot(ox, oz);
    if (this.step !== 'look' && od < OFFER && me.pos.y < 0.02 && this.lookCool <= 0 && o.pos.y < 0.3) {
      this.step = 'look'; this.lookT = LOOK[0] + this.rnd() * (LOOK[1] - LOOK[0]);
    }
    if (this.step === 'look') {
      me.faceTo = Math.atan2(ox, oz);
      this.lookT -= dt;
      if (this.lookT <= 0 || od > OFFER + 0.8) { this.lookCool = LOOK_GAP; this.step = me.has ? 'go' : 'fetch'; this.pick(); }
      return;
    }

    if (!me.has) { this.fetch(out); this.giveWay(out); return; }
    if (this.step === 'fetch' || this.step === 'shot' || !this.drill) this.pick();

    switch (this.step) {
      case 'go': {
        if (Math.hypot(o.pos.x - this.tx, o.pos.z - this.tz) < 1.8) { this.pick(true); break; }
        const d = this.goTo(out, this.tx, this.tz, Math.hypot(this.tx - me.pos.x, this.tz - me.pos.z) > 6);
        if (d > 2.5 && now > this.moveAt && this.rnd() < dt * 0.7) {
          out.tap[this.rnd() < 0.5 ? 'left' : 'right'] = true; this.moveAt = now + 1.2 + this.rnd();
        }
        this.giveWay(out);
        if (d < 0.35) { this.step = this.drill === 'lay' || this.drill === 'dunk' ? 'drive' : 'settle'; }
        break;
      }
      case 'settle': {
        me.faceTo = Math.atan2(-me.pos.x, -me.pos.z);
        if (od < 4.5 && this.glanceT < -2 && this.rnd() < dt * 0.6) this.glanceT = 0.7;
        if (this.glanceT > 0) me.faceTo = Math.atan2(ox, oz);
        this.settle -= dt;
        if (this.settle <= 0 && od > 1.5 && !this.inLine()) this.up(out);
        if (this.inLine()) this.giveWay(out, true);
        break;
      }
      case 'drive': {
        const d = me.toRim(), dunk = this.drill === 'dunk';
        this.goTo(out, this.side * (dunk ? 0.15 : 0.6), dunk ? 0.5 : 0.9, true);
        out.sprint = true;
        if (d < (dunk ? LEAP.DUNK_FROM - 0.4 : LEAP.DUNK_FROM + 0.8) && me.pos.z > 0) { out.tap.jump = true; this.step = 'shot'; this.reps--; this.shotAt = now; }
        break;
      }
    }
  }

  up(out: Intent): void {
    out.tap.shoot = true; out.shoot = true;
    this.aim = SHOT.SWEET + this.gauss() * (this.drill === 'ft' ? SPREAD.ft : SPREAD.spot);
    this.step = 'shot'; this.reps--; this.shotAt = this.now;
  }

  inLine(): boolean {
    const o = this.other, me = this.me;
    if (o.act !== 'shoot' && o.act !== 'layup' && o.act !== 'dunk') return false;
    const d = o.toRim() || 1e-3, ux = -o.pos.x / d, uz = -o.pos.z / d;
    const rx = me.pos.x - o.pos.x, rz = me.pos.z - o.pos.z, along = rx * ux + rz * uz, side = Math.abs(rx * uz - rz * ux);
    return along > -0.5 && along < d + 0.5 && side < 1.3;
  }

  giveWay(out: Intent, line = false): void {
    const me = this.me, o = this.other, rx = me.pos.x - o.pos.x, rz = me.pos.z - o.pos.z, d = Math.hypot(rx, rz) || 1e-3;
    let ax = 0, az = 0;
    if (d < 1.6) {
      const vx = o.vel.x, vz = o.vel.z, v = Math.hypot(vx, vz);
      if (v > 0.5) { const s = rx * vz - rz * vx > 0 ? 1 : -1; ax = (vz / v) * s; az = (-vx / v) * s; } else { ax = rx / d; az = rz / d; }
      const k = sat((1.6 - d) / 0.8); ax *= k; az *= k;
    }
    if (line || this.inLine()) {
      const dd = o.toRim() || 1e-3, ux = -o.pos.x / dd, uz = -o.pos.z / dd, s = rx * uz - rz * ux > 0 ? 1 : -1;
      ax += uz * s; az += -ux * s;
    }
    if (ax === 0 && az === 0) return;
    out.x += ax; out.z += az;
    const l = Math.hypot(out.x, out.z); if (l > 1) { out.x /= l; out.z /= l; }
  }

  fetch(out: Intent): void {
    const me = this.me;
    this.step = 'fetch';
    const flying = !Ball.held && !Ball.struck && !Ball.through && Ball.air < 1.6;
    if (flying) {
      const bd = Math.hypot(Ball.pos.x, Ball.pos.z) || 1;
      this.goTo(out, (Ball.pos.x / bd) * 1.5, Math.max(0.4, (Ball.pos.z / bd) * 1.5), false);
      return;
    }
    const reach = Math.hypot(Ball.pos.x - me.pos.x, Ball.pos.z - me.pos.z), ahead = Math.min(0.9, reach / 6);
    const x = Ball.pos.x + Ball.vel.x * ahead, z = Ball.pos.z + Ball.vel.z * ahead;
    this.goTo(out, x, z, reach > 2.5, 0.3, true);
    if (reach < 0.9 && Ball.pos.y > 1.45 && Ball.pos.y < 2.3 && Ball.vel.y < 1) out.tap.jump = true;
  }

  pick(away = false): void {
    if (!away && (!this.drill || this.reps <= 0)) this.choose();
    const C = Court.dims.court, o = this.other;
    const A = this.away, far: 1 | -1 = A ? (A.x > 0 ? -1 : 1) : 1;
    const off = (x: number, z: number): number => (A ? Math.hypot(A.x - x, A.z - z) : 99);
    const clear = (x: number, z: number): boolean => Math.hypot(o.pos.x - x, o.pos.z - z) > 2.5 && (!A || (off(x, z) >= A.r && x * far > -1.5));
    switch (this.drill) {
      case 'ft':
        this.tx = 0; this.tz = C.ftZ + 0.05; this.settle = 0.9 + this.rnd() * 1.1;
        if (!clear(this.tx, this.tz)) { this.drill = 'spot'; this.pick(true); return; }
        break;
      case 'spot': {
        let best = -1, bx = 0, bz = 0, n = 0;
        for (let tries = 0; tries < 14; tries++) {
          const i = Math.floor(this.rnd() * 7);
          const a = (i - 3) * 0.42, three = this.rnd() < 0.25, r = three ? C.arcR + 0.35 : 3.6 + this.rnd() * (C.arcR - 4.0);
          const x = Math.sin(a) * r, z = Math.cos(a) * r;
          if (i !== this.spot && clear(x, z)) { this.spot = i; this.tx = x; this.tz = z; n = 1; break; }
          const d = off(x, z) + (i !== this.spot ? 0.01 : 0);
          if (d > best) { best = d; bx = x; bz = z; }
        }
        if (!n) { this.tx = bx; this.tz = bz; }
        this.settle = 0.25 + this.rnd() * 0.5;
        break;
      }
      case 'lay':
        this.side = A ? far : -this.side as 1 | -1;
        this.tx = this.side * (2.9 + this.rnd() * 0.6); this.tz = 4.9 + this.rnd() * 0.8;
        break;
      case 'dunk':
        this.side = A ? far : this.rnd() < 0.5 ? 1 : -1;
        this.tx = this.side * ((A ? 1.3 : 0.4) + this.rnd() * 0.8); this.tz = 6.4 + this.rnd() * 0.8;
        break;
    }
    this.step = 'go';
  }

  choose(): void {
    const all: Drill[] = ['ft', 'spot', 'lay', 'dunk'];
    const w = all.map((d) => (d === this.last ? 0 : d === 'dunk' && this.now - this.dunkAt < DUNK_GAP ? 0 : WEIGHT[d]));
    let r = this.rnd() * w.reduce((a, b) => a + b, 0), pick: Drill = 'spot';
    for (let i = 0; i < all.length; i++) { r -= w[i]; if (r <= 0) { pick = all[i]; break; } }
    this.drill = this.last = pick;
    this.reps = pick === 'ft' ? 2 + Math.floor(this.rnd() * 3) : pick === 'spot' ? 2 + Math.floor(this.rnd() * 3) : pick === 'lay' ? 2 + Math.floor(this.rnd() * 2) : 1 + Math.floor(this.rnd() * 2);
    if (pick === 'dunk') this.dunkAt = this.now;
  }

  goTo(out: Intent, x: number, z: number, sprint: boolean, ease = 0.5, anywhere = false): number {
    const C = Court.dims.court, W = Court.dims.walk;
    if (anywhere) { x = Math.max(-W.x + 0.3, Math.min(W.x - 0.3, x)); z = Math.max(W.z0 + 0.3, Math.min(W.z1 - 0.3, z)); }
    else { x = Math.max(-C.halfW + 0.4, Math.min(C.halfW - 0.4, x)); z = Math.max(C.baseZ + 0.4, Math.min(C.halfZ - 0.4, z)); }
    const me = this.me, dx = x - me.pos.x, dz = z - me.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.05) { out.x = 0; out.z = 0; return d; }
    const k = Math.min(1, d / ease) / d;
    out.x = dx * k; out.z = dz * k; out.sprint = sprint;
    return d;
  }

  rehearse(kind: 'dunk' | 'layup' | 'jumper' | 'freethrow'): number {
    const me = this.me, C = Court.dims.court, o = this.other;
    this.lookT = 0; this.lookCool = 6; me.faceTo = null;
    const flight = (d: number): number => SHOT.FILL * SHOT.SWEET + 0.6 + 0.085 * Math.max(0.5, d - 0.25);
    switch (kind) {
      case 'freethrow':
        me.put(0, C.ftZ + 0.05, true);
        this.drill = this.last = 'ft'; this.reps = 2;
        me.begin('shoot'); this.aim = SHOT.SWEET; this.step = 'shot'; this.shotAt = this.now;
        return flight(me.toRim());
      case 'jumper': {
        const d = me.toRim();
        if (!(d > 3.4 && d < C.arcR + 0.5 && me.pos.z > 0.5 && Math.hypot(o.pos.x - me.pos.x, o.pos.z - me.pos.z) > 2)) {
          const a = Math.max(-1.2, Math.min(1.2, Math.atan2(me.pos.x, Math.max(0.5, me.pos.z)))), r = 4.6;
          let x = Math.sin(a) * r, z = Math.cos(a) * r;
          if (Math.hypot(o.pos.x - x, o.pos.z - z) < 2) { x = -x; }
          me.put(x, z, true);
        } else me.put(me.pos.x, me.pos.z, true);
        this.drill = this.last = 'spot'; this.reps = 2;
        me.begin('shoot'); this.aim = SHOT.SWEET; this.step = 'shot'; this.shotAt = this.now;
        return flight(me.toRim());
      }
      case 'layup': {
        this.side = me.pos.x >= 0 ? 1 : -1;
        me.put(this.side * 2.3, 3.3, true);
        this.drill = this.last = 'lay'; this.reps = 2;
        me.begin('jump'); this.step = 'shot'; this.shotAt = this.now;
        return 0.3 + 0.46 + 0.07 * 1.25;
      }
      case 'dunk':
        this.side = me.pos.x >= 0 ? 1 : -1;
        me.put(this.side * 0.7, 2.3, true);
        this.drill = this.last = 'dunk'; this.reps = 1; this.dunkAt = this.now;
        me.begin('jump'); this.step = 'shot'; this.shotAt = this.now;
        return LEAP.RISE;
    }
  }
}
