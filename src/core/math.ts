// Small sums the whole game leans on.
export const TAU = Math.PI * 2;

export const clamp = (x: number, lo: number, hi: number): number => (x < lo ? lo : x > hi ? hi : x);
export const sat = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
export const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
/** 0 at `a`, 1 at `b`, eased at both ends */
export const ease = (a: number, b: number, x: number): number => { const t = sat((x - a) / (b - a)); return t * t * (3 - 2 * t); };
/** 0..1 eased at both ends */
export const ss = (t: number): number => { const x = sat(t); return x * x * (3 - 2 * x); };
/** Move `a` towards `b`, closing a fixed share of the distance every second whatever the frame rate. */
export const chase = (a: number, b: number, rate: number, dt: number): number => b + (a - b) * Math.exp(-rate * dt);
/** An angle brought into -pi..pi. */
export const wrap = (a: number): number => { a = (a + Math.PI) % TAU; return (a < 0 ? a + TAU : a) - Math.PI; };
/** As `chase`, for a heading: the short way round. */
export const chaseAngle = (a: number, b: number, rate: number, dt: number): number => a + wrap(b - a) * (1 - Math.exp(-rate * dt));
/** Move `a` towards `b` by no more than `step`. */
export const toward = (a: number, b: number, step: number): number => (Math.abs(b - a) <= step ? b : a + Math.sign(b - a) * step);

/** Numbers that look like chance but come out the same every run. */
export function dice(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s / 4294967296; };
}
