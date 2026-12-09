// The ladder: who is played, where, and to how many. Each rung is a rival's home court; win there and the next rung
// is the next rival's. The first is the hero's own court, alone, to learn the ball.
export interface Rung {
  /** the level (levels/index.ts) */
  level: string;
  /** who is met there (cast/index.ts); null: nobody, the court is his to shoot on */
  rival: string | null;
  /** the first to this many points takes the rung */
  to: number;
}

export const LADDER: Rung[] = [
  { level: 'sundown', rival: null, to: 11 },
  { level: 'ice', rival: null, to: 11 },          // (the yeti whose court it is has no body yet)
  // To come, once their courts and bodies are built (see art/concept/fantasy):
  // { level: 'forge', rival: 'magma', to: 11 },
  // { level: 'station', rival: 'alien', to: 11 },
];
