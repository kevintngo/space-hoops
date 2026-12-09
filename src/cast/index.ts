// The cast. To add a rival: put his faceless concept in art/cast/<id>/concept.png, run the four steps of
// tools/cast.mjs, paint his face sheet (public/assets/cast/<id>/face.png, laid out like the hero's), write his
// module here beside guard.ts, and list him below. Then give him a rung in the ladder (game/ladder.ts).
import { GUARD } from './guard';
import { MECH } from './mech';
import type { Character } from './types';

/** (for review: `?as=<id>` in the address puts the player in that character's body) */
export const HERO = [GUARD, MECH].find((c) => typeof location !== 'undefined' && new URLSearchParams(location.search).get('as') === c.id) ?? GUARD;
export const CAST: Record<string, Character> = {
  [GUARD.id]: GUARD,
  [MECH.id]: MECH,
};

export function character(id: string): Character {
  const c = CAST[id];
  if (!c) throw new Error(`there is nobody called ${id}; there are: ${Object.keys(CAST).join(', ')}`);
  return c;
}
