import { STATION } from './station';
import type { Level } from './types';

const LEVELS: Record<string, Level> = {
  [STATION.id]: STATION,
};

export function level(id: string): Level {
  const l = LEVELS[id];
  if (!l) throw new Error(`there is no level called ${id}; there are: ${Object.keys(LEVELS).join(', ')}`);
  return l;
}
