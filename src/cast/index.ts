import { GUARD } from './guard';
import { MECH } from './mech';
import type { Character } from './types';

export const HERO = [GUARD, MECH].find((c) => import.meta.env.DEV && typeof location !== 'undefined' && new URLSearchParams(location.search).get('as') === c.id) ?? GUARD;
export const CAST: Record<string, Character> = {
  [GUARD.id]: GUARD,
  [MECH.id]: MECH,
};

export function character(id: string): Character {
  const c = CAST[id];
  if (!c) throw new Error(`there is nobody called ${id}; there are: ${Object.keys(CAST).join(', ')}`);
  return c;
}
