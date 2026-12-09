export type Side = 0 | 1;

export type Phase = 'check' | 'live' | 'dead' | 'over' | 'free';

export type Call =
  | 'check'
  | 'live'
  | 'score'
  | 'cleared'
  | 'takeback'
  | 'steal'
  | 'block'
  | 'rebound'
  | 'out'
  | 'stuck'
  | 'clock'
  | 'gamepoint'
  | 'won'
  | 'free'
  | 'challenge';

export interface Called { what: Call; side: Side; worth: number; at: number; n: number }

export const Match = {
  to: 11,
  score: [0, 0] as [number, number],
  shooter: 0 as Side, worth: 0,

  rival: false,
  ball: 0 as Side,
  holder: -1 as Side | -1,
  phase: 'live' as Phase,
  clear: false,
  contest: 0,
  clock: 24,
  call: null as Called | null,
  calls: 0,
  heard: [] as ((c: Called) => void)[],

  start(to: number): void {
    this.to = to; this.score = [0, 0]; this.worth = 0;
    this.ball = 0; this.holder = -1; this.phase = this.rival ? 'check' : 'live'; this.clear = false; this.contest = 0; this.clock = 24; this.call = null;
    this.fresh = true;
  },
  fresh: true,
  shot(side: Side, worth: number): void { this.shooter = side; this.worth = worth; },
  made(): Side | -1 {
    if (!this.worth) return -1;
    this.score[this.shooter] += this.worth; this.worth = 0;
    return this.shooter;
  },
  winner(): Side | -1 { return this.score[0] >= this.to ? 0 : this.score[1] >= this.to ? 1 : -1; },

  say(what: Call, side: Side, worth = 0, at = 0): void {
    this.calls++;
    this.call = { what, side, worth, at, n: this.calls };
    for (const f of this.heard) f(this.call);
  },
  listen(f: (c: Called) => void): () => void {
    this.heard.push(f);
    return () => { const i = this.heard.indexOf(f); if (i >= 0) this.heard.splice(i, 1); };
  },
};
