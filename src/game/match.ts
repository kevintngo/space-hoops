// The score, and (with a rival on the court) whose ball it is. A game is to a number of points (the rung says how
// many): a shot from beyond the arc is worth three, anything else two. Whoever shot last is whose basket it is when the
// ball drops. The rules of one-on-one that move the ball from side to side are in rules.ts; what they decide is kept
// here, where the HUD reads it.
export type Side = 0 | 1;      // 0: the hero, 1: his rival

/** Where play stands. `check`: the ball is being checked at the top of the key (the defender hands it over, and play
 *  is live when the attacker moves or after a beat). `live`: play. `dead`: a whistle has gone (a basket, the ball out,
 *  a violation) and the next check is coming. `over`: the game is won. `free`: no game: free play, each man with his
 *  own ball, nothing kept (the player may go up to the rival and challenge him). */
export type Phase = 'check' | 'live' | 'dead' | 'over' | 'free';

/** What has just been called, for the HUD to show once (see `Match.call`). */
export type Call =
  | 'check'      // a check at the top: `side` has the ball
  | 'live'       // the check is done, play on
  | 'score'      // `side` scored (`worth` points)
  | 'cleared'    // `side` has taken it back behind the arc and may score
  | 'takeback'   // `side` shot without taking it back: no shot, the ball goes over
  | 'steal'      // `side` stole it (must take it back)
  | 'block'      // `side` blocked a shot
  | 'rebound'    // `side` took a defensive rebound (must take it back)
  | 'out'        // the ball went out: `side` gets it
  | 'stuck'      // the ball could not be got to: `side` gets it
  | 'clock'      // the possession ran too long: `side` gets it
  | 'gamepoint' // `side` is one basket from winning
  | 'won'        // `side` has won the game
  | 'free'       // free play begins (no game; each man shoots round with his own ball)
  | 'challenge'; // the player has challenged the rival (side 0): the one-on-one is coming

export interface Called { what: Call; side: Side; worth: number; at: number; n: number }

export const Match = {
  to: 11,
  score: [0, 0] as [number, number],
  /** whose shot is in the air, and what it is worth if it drops (0: nobody's) */
  shooter: 0 as Side, worth: 0,

  // ---- with a rival (all of this stays as it is when the court is the hero's alone) ----
  /** there is a rival: the rules are being kept */
  rival: false,
  /** whose ball it is: the side on offence */
  ball: 0 as Side,
  /** who has it in his hands this moment: 0 the hero, 1 the rival, -1 nobody (loose, in the air, being passed) */
  holder: -1 as Side | -1,
  phase: 'live' as Phase,
  /** the side with the ball must take it back behind the arc before it can score (after a defensive rebound or a steal) */
  clear: false,
  /** how hard the shooter (or the man with the ball) is being guarded now, 0..1: the shot's green window narrows by it */
  contest: 0,
  /** seconds left to get a shot up this possession (the shot clock: it only matters to the HUD when under 5) */
  clock: 24,
  /** the last call made, and a count of calls (it changes when there is a new one) */
  call: null as Called | null,
  calls: 0,
  /** everyone who wants to hear the calls (the HUD, the effects, the test harness) */
  heard: [] as ((c: Called) => void)[],

  /** A new game. (rules.ts hears of it and sets up the first check.) */
  start(to: number): void {
    this.to = to; this.score = [0, 0]; this.worth = 0;
    this.ball = 0; this.holder = -1; this.phase = this.rival ? 'check' : 'live'; this.clear = false; this.contest = 0; this.clock = 24; this.call = null;
    this.fresh = true;
  },
  /** a new game has begun and the rules have not yet set it up */
  fresh: true,
  /** A shot has left someone's hand. */
  shot(side: Side, worth: number): void { this.shooter = side; this.worth = worth; },
  /** The ball has dropped through the hoop. Returns who scored, or -1 if it was nobody's shot. */
  made(): Side | -1 {
    if (!this.worth) return -1;
    this.score[this.shooter] += this.worth; this.worth = 0;
    return this.shooter;
  },
  /** Who has won, or -1 while it is still being played. */
  winner(): Side | -1 { return this.score[0] >= this.to ? 0 : this.score[1] >= this.to ? 1 : -1; },

  /** Make a call (rules.ts). */
  say(what: Call, side: Side, worth = 0, at = 0): void {
    this.calls++;
    this.call = { what, side, worth, at, n: this.calls };
    for (const f of this.heard) f(this.call);
  },
  /** Hear every call from now on. Returns a function that stops it. */
  listen(f: (c: Called) => void): () => void {
    this.heard.push(f);
    return () => { const i = this.heard.indexOf(f); if (i >= 0) this.heard.splice(i, 1); };
  },
};
