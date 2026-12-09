import { Vector3 } from 'three';
import { Game } from '../../game/game';
import type { Baller } from '../../play/baller';
import { Stagehand } from '../stage';
import type { Where } from '../types';

export const S = Stagehand;

export function joint(who: () => Baller | null, name: string, dy = 0): () => Vector3 {
  const v = new Vector3();
  return () => {
    const b = who();
    if (!b) return v.set(0, -50, 0);
    (b.body.bone as Record<string, { getWorldPosition(o: Vector3): Vector3 }>)[name].getWorldPosition(v);
    v.y += dy;
    return v;
  };
}

export const hero = (): Baller => Game.hero;
export const rival = (): Baller | null => Game.rival;
export const head = (who: () => Baller | null, dy = 0.22): Where => joint(who, 'head', dy);

export function feet(who: () => Baller | null, dy: number): () => Vector3 {
  const v = new Vector3();
  return () => { const b = who(); return b ? v.set(b.pos.x, dy, b.pos.z) : v.set(0, -50, 0); };
}

export function choose<T extends string>(first: T): { get(): T; set(v: T): void; is(v: T): () => boolean } {
  let now = first;
  return { get: () => now, set: (v) => { now = v; }, is: (v) => () => now === v };
}
