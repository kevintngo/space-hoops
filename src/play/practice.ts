// The rival on his own, between games: shooting round with his own ball. Not a loop: he works through sets of drills,
// each a few reps, the next drill picked by weighted chance (never the same twice running; a dunk only now and then),
// each rep from a place picked afresh, with his timing a little off each time, so he misses sometimes.
//
//   free throws   to the line, a bounce or two while he settles, up, then after his rebound
//   spot-ups      a place round the arc (or inside it, or a step beyond it), set, up
//   lay-ups       out to a wing, then in at the rim from that side: the next rep from the other
//   a dunk        from the top, at speed (at most one set in a while)
// On his way between places he puts in a dribble move now and then. He chases only his own ball. He keeps out of the
// player's way: steps aside from a man coming at him, does not settle where the player is, and moves off the line of a
// shot the player is taking; a player who comes up to him he turns to and looks at (the challenge is on offer then).
//
// The ball module is swapped to his ball while he thinks and moves (game/free.ts), so `Ball` here is his.
import { dice, sat } from '../core/math';
import { Court } from '../world/court';
import { Ball } from './ball';
import { ASKS, LEAP, SHOT, type Baller, type Intent } from './baller';

type Drill = 'ft' | 'spot' | 'lay' | 'dunk';
type Step = 'go' | 'settle' | 'drive' | 'shot' | 'fetch' | 'look';

/** how readily each drill is picked (a dunk also waits `DUNK_GAP` s after the last) */
const WEIGHT: Record<Drill, number> = { ft: 1, spot: 1.6, lay: 1.1, dunk: 0.5 };
const DUNK_GAP = 25;
/** his timing: how far his release strays (one deviation, as a share of the meter), at the line and elsewhere */
const SPREAD = { ft: 0.045, spot: 0.07 };
/** a player this near, and him on the ground: he stops and looks (s, at most), and not again for a while */
export const OFFER = 2.5;
const LOOK = [1.5, 2.6], LOOK_GAP = 6;

function quiet(out: Intent): void { out.x = 0; out.z = 0; out.sprint = false; out.shoot = false; for (const k of ASKS) out.tap[k] = false; }

export class Practice {
  rnd: () => number;
  drill: Drill | null = null; last: Drill | null = null; reps = 0; dunkAt = -99;
  step: Step = 'fetch';
  /** where he is going, how long he settles there, which side he works from, the release he aims at */
  tx = 0; tz = 7; settle = 0; side: 1 | -1 = 1; aim = SHOT.SWEET; spot = -1;
  /** when he may next put in a dribble move; how long he looks at the player, and before he does again; a glance */
  moveAt = 0; lookT = 0; lookCool = 0; glanceT = 0;
  /** (the title, the opening scene) a place he keeps well off: every place he goes to is at least `r` m from it, and
   *  his lay-ups and dunks go in from the other side */
  away: { x: number; z: number; r: number } | null = null;
  /** when he last let a shot go, and was last on the move (for anyone who checks he is not stood idle) */
  shotAt = 0;
  now = 0;

  constructor(readonly me: Baller, readonly other: Baller, seed = 515) { this.rnd = dice(seed); }
  gauss(): number { const u = Math.max(1e-6, this.rnd()), v = this.rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }

  /** Start afresh (free play begins): whatever he has, he goes on from there. */
  reset(): void { this.drill = null; this.reps = 0; this.step = this.me.has ? 'go' : 'fetch'; this.lookT = 0; this.lookCool = 2; this.me.faceTo = null; }

  think(out: Intent, dt: number, now: number): void {
    const me = this.me, o = this.other;
    this.now = now;
    this.lookCool -= dt; this.glanceT -= dt;
    // mid-shot: the key stays down till the release he aims at
    if (me.act === 'shoot' && !me.let) { quiet(out); out.shoot = (me.t + dt) / SHOT.FILL < this.aim; return; }
    quiet(out);
    me.faceTo = null;
    if (me.act !== 'free' && me.act !== 'hesi' && me.act !== 'cross' && me.act !== 'land') {
      if (me.act === 'spin') this.goTo(out, this.tx, this.tz, false);
      return;
    }
    const ox = o.pos.x - me.pos.x, oz = o.pos.z - me.pos.z, od = Math.hypot(ox, oz);
    // the player comes up to him: he stops and looks at him (for a while)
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
        // a place the player has come to is no place to settle: another
        if (Math.hypot(o.pos.x - this.tx, o.pos.z - this.tz) < 1.8) { this.pick(true); break; }
        const d = this.goTo(out, this.tx, this.tz, Math.hypot(this.tx - me.pos.x, this.tz - me.pos.z) > 6);
        // a move on the way, now and then
        if (d > 2.5 && now > this.moveAt && this.rnd() < dt * 0.7) {
          out.tap[this.rnd() < 0.5 ? 'left' : 'right'] = true; this.moveAt = now + 1.2 + this.rnd();
        }
        this.giveWay(out);
        if (d < 0.35) { this.step = this.drill === 'lay' || this.drill === 'dunk' ? 'drive' : 'settle'; }
        break;
      }
      case 'settle': {
        // standing: facing the rim, a glance at the player if he is about
        me.faceTo = Math.atan2(-me.pos.x, -me.pos.z);
        if (od < 4.5 && this.glanceT < -2 && this.rnd() < dt * 0.6) this.glanceT = 0.7;
        if (this.glanceT > 0) me.faceTo = Math.atan2(ox, oz);
        this.settle -= dt;
        // (not with the player in his face, nor across the line of a shot the player is taking)
        if (this.settle <= 0 && od > 1.5 && !this.inLine()) this.up(out);
        if (this.inLine()) this.giveWay(out, true);
        break;
      }
      case 'drive': {
        // in at the rim from his side, and up: from further out for a lay-up, close for a dunk
        const d = me.toRim(), dunk = this.drill === 'dunk';
        this.goTo(out, this.side * (dunk ? 0.15 : 0.6), dunk ? 0.5 : 0.9, true);
        out.sprint = true;
        if (d < (dunk ? LEAP.DUNK_FROM - 0.4 : LEAP.DUNK_FROM + 0.8) && me.pos.z > 0) { out.tap.jump = true; this.step = 'shot'; this.reps--; this.shotAt = now; }
        break;
      }
    }
  }

  /** Up with it: the key goes down, the release he will aim at chosen now. */
  up(out: Intent): void {
    out.tap.shoot = true; out.shoot = true;
    this.aim = SHOT.SWEET + this.gauss() * (this.drill === 'ft' ? SPREAD.ft : SPREAD.spot);
    this.step = 'shot'; this.reps--; this.shotAt = this.now;
  }

  /** The player is shooting and he is near the line of it (between the player and the rim). */
  inLine(): boolean {
    const o = this.other, me = this.me;
    if (o.act !== 'shoot' && o.act !== 'layup' && o.act !== 'dunk') return false;
    const d = o.toRim() || 1e-3, ux = -o.pos.x / d, uz = -o.pos.z / d;
    const rx = me.pos.x - o.pos.x, rz = me.pos.z - o.pos.z, along = rx * ux + rz * uz, side = Math.abs(rx * uz - rz * ux);
    return along > -0.5 && along < d + 0.5 && side < 1.3;
  }

  /** Out of the player's way: from a man coming at him, and (`line`) off the line of the player's shot. */
  giveWay(out: Intent, line = false): void {
    const me = this.me, o = this.other, rx = me.pos.x - o.pos.x, rz = me.pos.z - o.pos.z, d = Math.hypot(rx, rz) || 1e-3;
    let ax = 0, az = 0;
    if (d < 1.6) {
      // aside, not straight back: square to the way the player is going (or straight off him if he stands)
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

  /** After his ball: under the rim while his shot is on its way, then where it will be when he gets there. */
  fetch(out: Intent): void {
    const me = this.me;
    this.step = 'fetch';
    const flying = !Ball.held && !Ball.struck && !Ball.through && Ball.air < 1.6;
    if (flying) {
      // a step or two in, on the side the shot came from
      const bd = Math.hypot(Ball.pos.x, Ball.pos.z) || 1;
      this.goTo(out, (Ball.pos.x / bd) * 1.5, Math.max(0.4, (Ball.pos.z / bd) * 1.5), false);
      return;
    }
    const reach = Math.hypot(Ball.pos.x - me.pos.x, Ball.pos.z - me.pos.z), ahead = Math.min(0.9, reach / 6);
    const x = Ball.pos.x + Ball.vel.x * ahead, z = Ball.pos.z + Ball.vel.z * ahead;
    this.goTo(out, x, z, reach > 2.5, 0.3, true);
    // up for it if it is coming down within reach over his head
    if (reach < 0.9 && Ball.pos.y > 1.45 && Ball.pos.y < 2.3 && Ball.vel.y < 1) out.tap.jump = true;
  }

  /** The next rep (and, the drill done, the next drill). `away`: the place picked was taken, pick another like it. */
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
        // a place round the arc, not the last one, clear of the player (and of the place he keeps off): one of those at
        // random, or with none, the one furthest from it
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

  /** The next drill, by weighted chance: never the one just done; a dunk only after a while. */
  choose(): void {
    const all: Drill[] = ['ft', 'spot', 'lay', 'dunk'];
    const w = all.map((d) => (d === this.last ? 0 : d === 'dunk' && this.now - this.dunkAt < DUNK_GAP ? 0 : WEIGHT[d]));
    let r = this.rnd() * w.reduce((a, b) => a + b, 0), pick: Drill = 'spot';
    for (let i = 0; i < all.length; i++) { r -= w[i]; if (r <= 0) { pick = all[i]; break; } }
    this.drill = this.last = pick;
    this.reps = pick === 'ft' ? 2 + Math.floor(this.rnd() * 3) : pick === 'spot' ? 2 + Math.floor(this.rnd() * 3) : pick === 'lay' ? 2 + Math.floor(this.rnd() * 2) : 1 + Math.floor(this.rnd() * 2);
    if (pick === 'dunk') this.dunkAt = this.now;
  }

  /** Point the intent at (x, z), easing in over the last `ease` m (inside the lines, or `anywhere` he can walk: after
   *  a ball gone out); the distance there. */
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

  /** Begin a practice action now, from a sensible place, his ball in his hands (for a camera): the seconds until his
   *  ball reaches the rim. (Ball must be his: game/free.ts calls this with it swapped in.) */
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
        // where he is, if that is a shooter's place and clear of the player; else the nearest such place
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
        // (he carries it in to within about a metre, and lays it up 0.3 s in)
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
