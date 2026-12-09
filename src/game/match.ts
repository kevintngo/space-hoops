// The score. A game is to a number of points (the rung says how many): a shot from beyond the arc is worth three,
// anything else two. Whoever shot last is whose basket it is when the ball drops.
export type Side = 0 | 1;      // 0: the hero, 1: his rival

export const Match = {
  to: 11,
  score: [0, 0] as [number, number],
  /** whose shot is in the air, and what it is worth if it drops (0: nobody's) */
  shooter: 0 as Side, worth: 0,

  start(to: number): void { this.to = to; this.score = [0, 0]; this.worth = 0; },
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
};
