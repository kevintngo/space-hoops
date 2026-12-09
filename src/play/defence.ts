// Two bodies on one court, and what one can do to the other. Both sides play by these: the player's hero and his
// rival are guarded, blocked and stripped by the same sums, and neither is told anything the other could not see.
//
//   bodies     they do not pass through each other: pushed apart each frame, the one standing his ground giving least,
//              and a man running into another losing the speed he had into him (a dribbler is slowed by a body in his path)
//   guarding   a man without the ball near the one with it, in front of him, faces him and has a hand up
//   contest    how hard the shooter is guarded as he lets go (0..1): near, in front, and up (in the air most of all).
//              It narrows the green window of his shot while he holds it, and a perfect release under it may be knocked
//              off line. Lay-ups drop less often under it (and are bothered from beside as well as from in front). A dunk
//              needs room: a man within 1.2 m of him, or between him and the rim within 2 m, turns it into a lay-up.
//   block      a man in the air whose hands are where the ball is, just after it leaves the shooter's, knocks it away
//   steal      a reach (the hand on that side) at a live dribble may poke it loose; the hand that misses leaves him beaten
//              for a moment. A crossover or a spin keeps the ball away from the hand; a ball held up cannot be reached.
import { Vector3 } from 'three';
import { chase, chaseAngle, dice, mix, sat } from '../core/math';
import { Sound } from '../core/sound';
import { Court } from '../world/court';
import { Solid } from '../world/solid';
import { Ball } from './ball';
import type { Baller } from './baller';

/** how wide a body is: two stand no nearer than twice this */
export const BODY = 0.31;
/** a reach: how long it takes, and when the hand is out (s) */
export const REACH_T = 0.34, REACH_HIT = 0.13;
/** how long a man who reached and missed is beaten (moves slowly) */
export const BEATEN = 0.5;
/** how much a full contest narrows the shot's green window, and the chance it knocks a perfect release off line */
export const SQUEEZE = 0.5, RATTLE = 0.4;

/** What one man does to the other, as a share of the plain sums: how much his contest presses the shooter (and so
 *  narrows his window and spoils his lay-up), how likely it then is to knock a perfect release off line, how often his
 *  reach strips a dribble, and how often a hand he gets to a shot is a block. Set per man (the rival's, from his Grit). */
export interface Edge { press: number; rattle: number; steal: number; block: number }
export const EVEN: Edge = { press: 1, rattle: 1, steal: 1, block: 1 };
const edges = new Map<Baller, Edge>();
export function edgeOf(b: Baller | null): Edge { return (b && edges.get(b)) || EVEN; }
/** The chance a perfect release of `s`'s is knocked off line by the man guarding him. */
export function rattle(s: Baller): number { return RATTLE * s.press * edgeOf(s.foe).rattle; }

const rnd = dice(1010101);
const _a = new Vector3(), _b = new Vector3();

/** A man who has his ground: on the floor without the ball, not reaching, not beaten, and either guarding his man
 *  (in front of him, facing him: he holds his spot as he slides) or not going anywhere much. */
function planted(b: Baller): boolean {
  return b.pos.y < 0.02 && !b.has && (b.act === 'free' || b.act === 'land') && b.beaten <= 0 && (b.guard > 0.5 || Math.hypot(b.vel.x, b.vel.z) < 2.2);
}
/** A body the game is carrying through a move (to the rim): it is not pushed. */
function carried(b: Baller): boolean {
  return (b.act === 'dunk' && b.t >= 0.12) || b.act === 'layup';
}

/** How hard `d` guards `s` now, 0..1: how near, how much in front (between him and the rim), and how far up. */
export function pressure(s: Baller, d: Baller): number {
  const dx = d.pos.x - s.pos.x, dz = d.pos.z - s.pos.z, g = Math.hypot(dx, dz) || 1e-3;
  const r = Math.hypot(s.pos.x, s.pos.z) || 1e-3;
  const front = (dx * -s.pos.x + dz * -s.pos.z) / (g * r);
  // (a lay-up is bothered from beside, even from a step behind; a jump shot only from in front)
  const near = sat((2.1 - g) / 1.25), ahead = s.act === 'layup' ? sat((front + 0.8) / 1.0) : sat((front + 0.25) / 0.85);
  let up: number;
  if (d.pos.y > 0.12) up = 1;                                                       // in the air, arms up
  else if (d.beaten > 0) up = 0.15;
  else if (d.act === 'reach') up = 0.35;
  else if (d.act === 'free' || d.act === 'land' || d.act === 'jump') up = 0.45 + 0.25 * d.guard;
  else up = 0.3;
  return near * ahead * up;
}

/** Is a body between `a` and the rim, close enough to stop him going up to dunk? */
export function walled(a: Baller): boolean {
  const d = a.foe;
  if (!d || d.beaten > 0) return false;
  const dx = d.pos.x - a.pos.x, dz = d.pos.z - a.pos.z, g = Math.hypot(dx, dz), r = a.toRim() || 1e-3;
  const front = (dx * -a.pos.x + dz * -a.pos.z) / ((g || 1e-3) * r);
  return g < 1.2 || (g < 2.0 && front > 0.3 && d.toRim() < r + 0.3);
}

/** How far `a` can carry a lay-up towards the rim before a body in the way stops him (m; Infinity if nobody is). */
export function room(a: Baller): number {
  const d = a.foe;
  if (!d || d.beaten > 0) return Infinity;
  const r = a.toRim() || 1e-3, ux = -a.pos.x / r, uz = -a.pos.z / r;
  const dx = d.pos.x - a.pos.x, dz = d.pos.z - a.pos.z, along = dx * ux + dz * uz, side = Math.abs(dx * uz - dz * ux);
  if (along < 0 || side > 2 * BODY + 0.05) return Infinity;
  return Math.max(0.2, along - 2 * BODY);
}

/** How likely a lay-up of `a`'s drops: high close in, less as a floater from further out, and less again under a contest. */
export function finish(a: Baller): number {
  const d = a.toRim();
  return mix(0.95, 0.7, sat((d - 1.5) / 4.5)) * (1 - 0.85 * a.press);
}

export const Defence = {
  /** whose shot is in the air (to be blocked), and what is told when a play is made */
  shooter: null as Baller | null,
  onSteal: (_by: Baller): void => {},
  onBlock: (_by: Baller): void => {},
  /** told when a reach has missed (for counting) */
  onReach: (_by: Baller, _got: boolean): void => {},
  /** each man's edge (none set: the plain sums) */
  edge: edges,
  /** the flight a block was last decided for (one roll a shot, when the hand first gets there) */
  rolled: { by: null as Baller | null, air: 9, ok: false },

  /** After both have moved: keep them apart, and see to guarding, reaching and blocking. */
  frame(a: Baller, b: Baller, dt: number): void {
    this.apart(a, b, dt);
    for (const [me, him] of [[a, b], [b, a]] as const) {
      this.guard(me, him, dt);
      if (me.act === 'reach' && me.t >= REACH_HIT && me.t - dt < REACH_HIT) this.reach(me, him);
      if (me.has) me.press = chase(me.press, pressure(me, him) * edgeOf(him).press, 14, dt);
      else if (me.act !== 'shoot' && me.act !== 'layup') me.press = 0;
    }
    this.block(a, b); this.block(b, a);
  },

  /** Push the two apart if they overlap. */
  apart(a: Baller, b: Baller, dt: number): void {
    for (let pass = 0; pass < 2; pass++) {
      let dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dz);
      const min = 2 * BODY;
      if (d >= min) return;
      // (a dunker hanging on the rim is above whoever is under it)
      if (Math.abs(a.pos.y - b.pos.y) > 1.0) return;
      if (d < 1e-4) { dx = 1; dz = 0; d = 1; } else { dx /= d; dz /= d; }
      const over = min - d;
      let wa = carried(a) ? 0 : planted(a) ? 0.25 : 1, wb = carried(b) ? 0 : planted(b) ? 0.25 : 1;
      if (wa + wb === 0) wa = wb = 1;
      const ka = wa / (wa + wb), kb = wb / (wa + wb);
      this.shift(a, -dx * over * ka, -dz * over * ka);
      this.shift(b, dx * over * kb, dz * over * kb);
      // each loses the speed he had into the other; a dribbler shouldering into a body loses some of the rest as well
      for (const [m, s] of [[a, 1], [b, -1]] as const) {
        const into = (m.vel.x * dx + m.vel.z * dz) * s;
        if (into > 0) { m.vel.x -= dx * into * s; m.vel.z -= dz * into * s; if (m.has) { const k = Math.exp(-4 * dt); m.vel.x *= k; m.vel.z *= k; } }
      }
    }
  },
  /** Move a body (and the ball in his hand with him), not through what is solid. */
  shift(m: Baller, x: number, z: number): void {
    if (x === 0 && z === 0) return;
    const px = m.pos.x, pz = m.pos.z;
    m.pos.x += x; m.pos.z += z;
    if (!(m.act === 'dunk' && m.t >= 0.12)) Solid.keepOut(m.pos, 0.3);
    const mx = m.pos.x - px, mz = m.pos.z - pz;
    m.body.root.position.copy(m.pos);
    if (m.has) { Ball.pos.x += mx; Ball.pos.z += mz; }
  },

  /** A man near the one with the ball, in front of him, faces him and puts a hand up. */
  guard(me: Baller, him: Baller, dt: number): void {
    let on = false;
    if (!me.has && him.has) {
      const dx = him.pos.x - me.pos.x, dz = him.pos.z - me.pos.z, g = Math.hypot(dx, dz);
      // between him and the rim (or near enough), and near
      const r = him.toRim() || 1e-3, front = (-dx * -him.pos.x + -dz * -him.pos.z) / ((g || 1e-3) * r);
      on = g < 2.4 && front > 0.2 && me.beaten <= 0;
      me.faceTo = on ? Math.atan2(dx, dz) : null;
      if (on && me.act === 'free' && me.pos.y === 0) me.yaw = chaseAngle(me.yaw, me.faceTo!, 10, dt);
    } else me.faceTo = null;
    me.guard = chase(me.guard, on && (me.act === 'free' || me.act === 'land') ? 1 : 0, 8, dt);
  },

  /** The reaching hand is out: is the ball there? */
  reach(me: Baller, him: Baller): void {
    let got = false;
    if (him.has && Ball.held) {
      // the hand: out in front, low, on the side he reached with
      me.toWorld(_a, _b.set(me.reachHand * 0.22, 0.55, 0.62));
      const near = sat((0.66 - _a.distanceTo(Ball.pos)) / 0.42);
      // a ball being crossed or spun is moving away from the hand; one held up (a shot, a fake, a step back) is out of reach
      const guard = him.act === 'free' || him.act === 'land' ? 1 : him.act === 'hesi' ? 0.7 : him.act === 'cross' || him.act === 'spin' ? 0.2 : 0;
      if (rnd() < 0.8 * near * guard * edgeOf(me).steal) {
        got = true;
        // poked loose, away from him and on along the reach
        _b.set(Ball.pos.x - him.pos.x, 0, Ball.pos.z - him.pos.z).normalize();
        const s = 2.4 + rnd() * 1.4;
        him.has = false; him.noPick = 0.45; him.idle();
        Ball.release(_a.set(_b.x * s + me.vel.x * 0.3, 1.2 + rnd() * 1.0, _b.z * s + me.vel.z * 0.3), _b.set(0, 0, 0));
        Ball.struck = true;
        me.noPick = 0.08;
        Sound.thud(0.5);
        me.feel('cool', 1);
        this.onSteal(me);
      }
    }
    if (!got) me.beaten = BEATEN;
    this.onReach(me, got);
  },

  /** A man in the air, his hands where the ball is just after it has left the shooter's: he knocks it away. */
  block(me: Baller, him: Baller): void {
    const s = this.shooter;
    if (s !== him || Ball.held || Ball.struck || Ball.through || Ball.air > 0.4 || me.pos.y < 0.15) return;
    // his hands, over his head and a little in front
    me.toWorld(_a, _b.set(0, 1.58, 0.16));
    if (_a.distanceTo(Ball.pos) > 0.42) return;
    // (a hand there is not always a block: decided once a shot, the first time it gets there)
    const R = this.rolled;
    if (R.by !== me || Ball.air < R.air) { R.by = me; R.ok = rnd() < edgeOf(me).block; }
    R.air = Ball.air;
    if (!R.ok) return;
    // swatted: away from him, back out the way it came, and down
    _b.set(Ball.pos.x - me.pos.x, 0, Ball.pos.z - me.pos.z);
    if (_b.lengthSq() < 1e-4) _b.set(-Ball.vel.x, 0, -Ball.vel.z);
    _b.normalize();
    const sp = 3.6 + rnd() * 1.8;
    Ball.vel.set(_b.x * sp, -1.2 - rnd() * 1.5, _b.z * sp);
    Ball.spin.set(0, 0, 0);
    Ball.struck = true;
    this.shooter = null;
    Sound.thud(1);
    me.feel('cool', 1.2);
    this.onBlock(me);
  },
};

/** Is a place on the court (inside its lines)? `pad`: how far over a line still counts as in. */
export function inside(x: number, z: number, pad = 0): boolean {
  const c = Court.dims.court;
  return Math.abs(x) <= c.halfW + pad && z >= c.baseZ - pad && z <= c.halfZ + pad;
}
/** Is a place beyond the arc (a shot from there is a three)? */
export function beyond(x: number, z: number, pad = 0): boolean {
  return Math.hypot(x, z) > Court.dims.court.arcR + pad;
}
