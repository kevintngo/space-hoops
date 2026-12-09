export const TAU = Math.PI * 2;

export const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);
export const sat = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
export const ease = (a: number, b: number, x: number): number => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
export const ss = (t: number): number => { const x = sat(t); return x * x * (3 - 2 * x); };
export const chase = (a: number, b: number, rate: number, dt: number): number => b + (a - b) * Math.exp(-rate * dt);
export const wrap = (a: number): number => { a = (a + Math.PI) % TAU; return (a < 0 ? a + TAU : a) - Math.PI; };
export const chaseAngle = (a: number, b: number, rate: number, dt: number): number => a + wrap(b - a) * (1 - Math.exp(-rate * dt));

export function dice(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
