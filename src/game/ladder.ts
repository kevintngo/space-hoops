// The ladder: who is played, where, and to how many. Each rung is a rival's home court; win there and the next rung
// is the next rival's. The first is the hero's own court, alone, to learn the ball.
export interface Rung {
  /** the level (levels/index.ts) */
  level: string;
  /** who is met there (cast/index.ts); null: nobody, the court is his to shoot on. A rival not yet in the cast is
   *  played by a stand-in (the hero's own body, tinted) until he is. */
  rival: string | null;
  /** the first to this many points takes the rung */
  to: number;
}

// For now the game is one court, Bay 07, played alone. Sundown and Frost Terrace are still levels (levels/index.ts),
// ready to be given rungs again; the other rivals' courts and bodies are still to come (see art/concept/fantasy).
// Bay 07's rival is Rook, the mech (?rival=none for the court alone).
export const LADDER: Rung[] = [
  { level: 'station', rival: 'mech', to: 11 },
];

// For development: ?rival=guard (or mech, or none) puts that rival on every rung, whatever the ladder says.
{
  const asked = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('rival');
  if (asked !== null) for (const r of LADDER) r.rival = asked === 'none' || asked === '' ? null : asked;
}
