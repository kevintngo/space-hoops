// The rules of half-court one-on-one, kept by a referee who watches every frame. Only with a rival on the court; alone,
// the hero just shoots (and none of this runs).
//
//   The game     first to the rung's number (11). A basket is 2, from beyond the arc 3. No fouls.
//   The check    every possession starts at the top of the key: the defender holds the ball, then passes it to the
//                attacker; play is live as soon as the attacker moves or asks for anything, or after a beat (1.2 s).
//                The hero checks first in the first game; after that, whoever lost the last game.
//   A basket     the side that was scored on gets the ball, at a check (loser's ball: it keeps games close).
//   A miss       the ball is live. An offensive rebound is played straight on. A defensive rebound, a block taken by the
//                defence or a steal makes it that side's ball, and they must TAKE IT BACK: the man with it must have his
//                feet beyond the arc before he may score. A shot let go before then is called back at once (no basket)
//                and the ball goes over, at a check.
//   Out          the ball touching the floor outside the lines, or the man with it stepping over them, goes to the side
//                that did not touch it last, at a check.
//   Stuck        a ball nobody can get to (lodged up high, or loose for 6 s) goes to the side that did not touch it last.
//   Held         two hands on a loose ball at once: the nearer man has it (no stoppage).
//   Clock        a possession has 24 s to get a shot to the rim (reset by a shot that hits it); run out, the ball goes over.
//   Game point   called when a side is one basket from the win; the win is called once, then a new game.
import { Match, type Called, type Side } from './match';
import { Ball } from '../play/ball';
import type { Baller } from '../play/baller';
import { Defence, beyond, inside } from '../play/defence';
import { Court } from '../world/court';

/** where the check is taken: the attacker at the top of the key, the defender between him and the rim */
export const CHECK_A = 7.7, CHECK_D = 6.45;
/** how long the defender holds the ball before passing it in, the beat after which play is live anyway, and how long
 *  the play stays dead after a basket and after any other whistle (s) */
const HAND = 0.45, BEAT = 1.2, AFTER_SCORE = 1.1, AFTER_CALL = 0.9;
const SHOT_CLOCK = 24, STUCK_LOOSE = 6;

/** What the referee saw, for anyone counting (the test harness). */
export type Seen =
  | { k: 'shot'; side: Side; d: number; contest: number; kind: string; three: boolean; gap: number; front: number }
  | { k: 'made'; side: Side; worth: number }
  | { k: 'steal' | 'block' | 'reach'; side: Side; got?: boolean }
  | { k: 'rebound'; side: Side; off: boolean }
  | { k: 'poss'; side: Side }
  | { k: 'end'; side: Side; why: string; secs: number; pts: number };

export const Rules = {
  /** the hero and his rival, by side */
  a: [] as Baller[],
  /** time in the present phase; within a check, which step of it (`hand`, `pass`, `ready`) */
  t: 0, step: 'hand' as 'hand' | 'pass' | 'ready',
  /** after a whistle: who checks next, and why */
  next: 0 as Side,
  /** who touched the ball last, who had it last frame, how long it has been loose */
  last: 0 as Side, had: [false, false], loose: 0,
  /** a shot is up (it may yet be blocked, rebounded, or drop), and it has touched the rim or board */
  up: -1 as Side | -1, hit: false,
  /** the possession: whose, when it began, what it has scored */
  poss: { side: 0 as Side, t0: 0, pts: 0, on: false },
  /** the clock of the whole game (s), and the eye should cut to the new check */
  time: 0, cut: false,
  /** the game is won: how long ago; and who checks first in the next one (the loser) */
  overT: 0, opener: 0 as Side,
  /** told everything seen (the harness) */
  onSeen: (_e: Seen): void => {},

  bind(hero: Baller, rival: Baller): void {
    this.a = [hero, rival]; this.opener = 0;
    Defence.onSteal = (by) => { const s = this.side(by); this.last = s; this.onSeen({ k: 'steal', side: s }); Match.say('steal', s); };
    Defence.onBlock = (by) => {
      const s = this.side(by); this.last = s; Match.worth = 0;
      this.onSeen({ k: 'block', side: s }); Match.say('block', s);
    };
    Defence.onReach = (by, got) => { if (!got) this.onSeen({ k: 'reach', side: this.side(by), got }); };
    Match.fresh = true;
  },
  side(b: Baller): Side { return b === this.a[1] ? 1 : 0; },

  /** A new game: the loser of the last one checks first (the hero, in the first). */
  reset(): void {
    Match.fresh = false; Match.rival = true;
    this.overT = 0; this.up = -1; this.hit = false; this.loose = 0; this.poss.on = false;
    Defence.shooter = null;
    this.check(this.opener);
  },

  /** Set up a check: `side` attacks. Both are put on their spots (the eye cuts there). */
  check(side: Side): void {
    const A = this.a[side], D = this.a[1 - side];
    Match.phase = 'check'; Match.ball = side; Match.clear = false; Match.clock = SHOT_CLOCK; Match.worth = 0; Match.contest = 0;
    this.t = 0; this.step = 'hand'; this.up = -1; this.hit = false; this.loose = 0;
    Defence.shooter = null;
    A.has = false; D.has = false; A.beaten = D.beaten = 0; A.press = D.press = 0;
    A.put(0, CHECK_A, false); D.put(0, CHECK_D, true, 0);
    A.noPick = 0; D.noPick = 0;
    this.last = side === 0 ? 1 : 0;
    this.cut = true;
    Match.say('check', side);
  },

  /** A whistle: play stops, and `to` will have the ball at a check. */
  whistle(what: Called['what'], to: Side, wait = AFTER_CALL): void {
    this.end(what);
    Match.phase = 'dead'; this.t = -wait; this.next = to; this.up = -1;
    Defence.shooter = null;
    Match.say(what, to);
  },
  /** The possession is over: count it. */
  end(why: string): void {
    if (!this.poss.on) return;
    this.poss.on = false;
    this.onSeen({ k: 'end', side: this.poss.side, why, secs: this.time - this.poss.t0, pts: this.poss.pts });
  },
  begin(side: Side): void {
    this.end('over');
    this.poss = { side, t0: this.time, pts: 0, on: true };
    this.onSeen({ k: 'poss', side });
  },

  // ---------------------------------------------------------------------------------------- each frame, before minds
  before(dt: number): void {
    this.time += dt;
    if (Match.fresh) this.reset();
    this.t += dt;
    switch (Match.phase) {
      case 'dead':
        if (this.t >= 0) this.check(this.next);
        break;
      case 'over': this.overT += dt; break;
      case 'check': {
        const A = this.a[Match.ball], D = this.a[1 - Match.ball];
        if (this.step === 'hand' && this.t >= HAND && D.has) {
          // the defender passes it in: a short chest pass, into the attacker's hands
          D.has = false; D.noPick = 1.2;
          const fl = 0.32, tx = A.pos.x - Ball.pos.x, tz = A.pos.z - Ball.pos.z, ty = 0.85 - Ball.pos.y;
          Ball.release(Ball.vel.set(tx / fl, ty / fl + 0.5 * 13.5 * fl, tz / fl), Ball.spin.set(0, 0, 0));
          Ball.struck = true;
          this.step = 'pass'; this.t = 0;
        }
        if (this.step === 'pass' && A.has) { this.step = 'ready'; this.t = 0; }
        else if (this.step === 'pass' && this.t > 1.0) { A.put(A.pos.x, A.pos.z, true, A.yaw); this.step = 'ready'; this.t = 0; }
        break;
      }
    }
  },

  /** After the minds have asked: in a check nobody moves until the attacker has the ball; then his first move makes it live. */
  gate(): void {
    if (Match.phase === 'live') return;
    const still = (b: Baller): void => { b.intent.x = 0; b.intent.z = 0; b.intent.sprint = false; b.intent.shoot = false; for (const k in b.intent.tap) b.intent.tap[k] = false; };
    if (Match.phase !== 'check') {
      // (after a whistle they may walk about, but nobody touches the ball)
      for (const b of this.a) { b.intent.shoot = false; for (const k in b.intent.tap) b.intent.tap[k] = false; b.noPick = Math.max(b.noPick, 0.1); }
      return;
    }
    const A = this.a[Match.ball], D = this.a[1 - Match.ball];
    still(D);
    if (this.step !== 'ready') { still(A); return; }
    const I = A.intent, asked = Math.hypot(I.x, I.z) > 0.25 || I.shoot || Object.values(I.tap).some(Boolean);
    if (asked || this.t >= BEAT) this.live();
    else still(A);
  },
  live(): void {
    Match.phase = 'live'; Match.clock = SHOT_CLOCK; this.loose = 0;
    this.begin(Match.ball);
    Match.say('live', Match.ball);
  },

  /** A shot has left `side`'s hand (Match.shot has been told). */
  shot(side: Side): void {
    const b = this.a[side];
    this.last = side;
    if (Match.phase !== 'live') { Match.worth = 0; return; }
    const d = b.toRim(), three = Match.worth === 3;
    const o = this.a[side === 0 ? 1 : 0], gx = o.pos.x - b.pos.x, gz = o.pos.z - b.pos.z, gap = Math.hypot(gx, gz);
    const front = (gx * -b.pos.x + gz * -b.pos.z) / ((gap || 1e-3) * (d || 1e-3));
    this.onSeen({ k: 'shot', side, d, contest: b.press, kind: b.act === 'shoot' ? 'jumper' : b.act, three, gap, front });
    if (Match.clear && side === Match.ball) {
      // he had not taken it back: called back at once, the ball goes over
      Match.worth = 0;
      this.whistle('takeback', side === 0 ? 1 : 0);
      return;
    }
    this.up = side; this.hit = false;
    Defence.shooter = b.act === 'dunk' ? null : b;
  },

  /** The ball dropped through: `side` scored `worth`. */
  scored(side: Side, worth: number): void {
    this.poss.pts += worth;
    this.onSeen({ k: 'made', side, worth });
    if (Match.winner() >= 0) {
      this.end('score');
      Match.phase = 'over'; this.overT = 0; Defence.shooter = null; this.opener = side === 0 ? 1 : 0;
      Match.say('score', side, worth);
      Match.say('won', side);
      return;
    }
    this.whistle('score', side === 0 ? 1 : 0, AFTER_SCORE);
    if (Match.call) Match.call.worth = worth;
    // one basket from the win
    for (const s of [side, side === 0 ? 1 : 0] as Side[]) if (Match.score[s] >= Match.to - 3 && Match.score[s] + 2 >= Match.to) { Match.say('gamepoint', s); break; }
  },

  // ---------------------------------------------------------------------------------------- each frame, after moving
  after(dt: number): void {
    const [h, r] = this.a;
    Match.holder = h.has ? 0 : r.has ? 1 : -1;
    const shooting = Match.holder >= 0 ? this.a[Match.holder] : null;
    Match.contest = shooting ? shooting.press : this.up >= 0 ? this.a[this.up].press : 0;
    if (Match.phase !== 'live') { this.had = [h.has, r.has]; return; }
    const c = Court.dims.court;

    // ---- the ball: hits the rim (the clock starts again), is loose, is picked up
    if (!Ball.held && this.up >= 0 && Ball.struck && !this.hit) {
      const near = Math.hypot(Ball.pos.x, Ball.pos.z) < 0.7 && Ball.pos.y > Court.dims.rim.y - 0.4;
      if (near || Ball.pos.z < Court.dims.board.z + 0.25) { this.hit = true; Match.clock = SHOT_CLOCK; }
    }
    for (const s of [0, 1] as Side[]) {
      const b = this.a[s];
      if (!b.has || this.had[s]) continue;
      // (both reached it in the same frame: the nearer has it)
      const o = this.a[1 - s];
      if (o.has) {
        const dB = Math.hypot(Ball.pos.x - b.pos.x, Ball.pos.z - b.pos.z), dO = Math.hypot(Ball.pos.x - o.pos.x, Ball.pos.z - o.pos.z);
        const keep = dB <= dO ? b : o, lose = keep === b ? o : b;
        lose.has = false; lose.noPick = 0.3;
        if (keep !== b) continue;
      }
      this.gained(s);
    }
    this.had = [h.has, r.has];
    if (Ball.held) this.loose = 0; else this.loose += dt;

    // ---- take it back: the man with the ball has his feet beyond the arc
    if (Match.clear && Match.holder === Match.ball && beyond(this.a[Match.ball].pos.x, this.a[Match.ball].pos.z, 0.05)) {
      Match.clear = false; Match.say('cleared', Match.ball);
    }

    // ---- out: the ball on the floor beyond the lines, or the man with it stepping over them
    if (Match.holder >= 0) {
      const b = this.a[Match.holder];
      if (b.pos.y < 0.05 && !inside(b.pos.x, b.pos.z, 0.15)) { this.whistle('out', Match.holder === 0 ? 1 : 0); return; }
    } else if (!Ball.held) {
      const low = Ball.pos.y < Ball.r + 0.1, p = Ball.pos;
      if ((low && !inside(p.x, p.z)) || !inside(p.x, p.z, 1.6)) { this.whistle('out', this.last === 0 ? 1 : 0); return; }
    }
    // ---- stuck: lodged up high where nobody can reach, or left loose too long
    if (!Ball.held && ((Ball.still > 0.8 && Ball.pos.y > 1.6) || this.loose > STUCK_LOOSE)) { this.whistle('stuck', this.last === 0 ? 1 : 0); return; }
    // ---- the clock runs while the offence holds the ball
    if (Match.holder === Match.ball) {
      Match.clock -= dt;
      if (Match.clock <= 0) { this.whistle('clock', Match.ball === 0 ? 1 : 0); return; }
    }
    void c;
  },

  /** `s` has picked the ball up in live play. */
  gained(s: Side): void {
    const was = this.up;
    this.last = s; this.up = -1; Defence.shooter = null; this.loose = 0;
    if (s !== Match.ball) {
      // the defence has it: theirs now, and they must take it back
      Match.ball = s; Match.clear = true; Match.clock = SHOT_CLOCK;
      if (was >= 0) { this.onSeen({ k: 'rebound', side: s, off: false }); Match.say('rebound', s); }
      this.begin(s);
    } else if (was >= 0) {
      this.onSeen({ k: 'rebound', side: s, off: true });
      if (this.hit) Match.clock = SHOT_CLOCK;
    }
  },
};
