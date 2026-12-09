// The cast. To add a rival: put his faceless concept in art/cast/<id>/concept.png, run the four steps of
// tools/cast.mjs, paint his face sheet (public/assets/cast/<id>/face.png, laid out like the hero's), write his
// module here beside guard.ts, and list him below. Then give him a rung in the ladder (game/ladder.ts).
import { GUARD } from './guard';
import type { Character } from './types';

export const HERO = GUARD;
export const CAST: Record<string, Character> = {
  [GUARD.id]: GUARD,
};

export function character(id: string): Character {
  const c = CAST[id];
  if (!c) throw new Error(`there is nobody called ${id}; there are: ${Object.keys(CAST).join(', ')}`);
  return c;
}
