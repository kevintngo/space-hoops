// The levels there are. To add one: build its model with a script in tools/blender/levels (it writes
// public/assets/levels/<id>/court.glb and court.json), write its module here beside sundown.ts, and list it below.
// Then give it a rung in the ladder (game/ladder.ts).
import { ICE } from './ice';
import { STATION } from './station';
import { SUNDOWN } from './sundown';
import type { Level } from './types';

export const LEVELS: Record<string, Level> = {
  [SUNDOWN.id]: SUNDOWN,
  [ICE.id]: ICE,
  [STATION.id]: STATION,
};

export function level(id: string): Level {
  const l = LEVELS[id];
  if (!l) throw new Error(`there is no level called ${id}; there are: ${Object.keys(LEVELS).join(', ')}`);
  return l;
}
