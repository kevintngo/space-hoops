// The camera's arithmetic for the cut scenes: how a move is timed (a curve from rest or from speed, to rest or on at
// speed), how it travels through its keys (a spline through them, never a straight line), how a lens is stated (in
// millimetres, on a 36 mm wide frame) and the small living drift of a camera held by hand.
import { Vector3 } from 'three';

export const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
export const smooth = (x: number): number => { x = clamp01(x); return x * x * (3 - 2 * x); };
export const smoother = (x: number): number => { x = clamp01(x); return x * x * x * (x * (x * 6 - 15) + 10); };

/** How far along a move is at `u` (0..1 of its time), leaving at speed `v0` and arriving at speed `v1` (1: the even
 *  speed of a straight run; 0: at rest). Fast out, slow in is a ramp; 0 and 0 is an ease in and out. */
export function timing(u: number, v0: number, v1: number): number {
  u = clamp01(u);
  return v0 * u + (3 - 2 * v0 - v1) * u * u + (v0 + v1 - 2) * u * u * u;
}

/** One coordinate of a spline through `vs` at `s` (0 .. n-1): Catmull-Rom, its ends carried on straight. */
export function along(vs: number[], s: number): number {
  const n = vs.length;
  if (n === 1) return vs[0];
  s = Math.max(0, Math.min(n - 1, s));
  const i = Math.min(Math.floor(s), n - 2), t = s - i;
  const b = vs[i], c = vs[i + 1];
  const a = i > 0 ? vs[i - 1] : 2 * b - c, d = i + 2 < n ? vs[i + 2] : 2 * c - b;
  const t2 = t * t, t3 = t2 * t;
  return 0.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (3 * b - a - 3 * c + d) * t3);
}
const _xs: number[] = [], _ys: number[] = [], _zs: number[] = [];
export function alongV(vs: Vector3[], s: number, out: Vector3): Vector3 {
  _xs.length = _ys.length = _zs.length = 0;
  for (const v of vs) { _xs.push(v.x); _ys.push(v.y); _zs.push(v.z); }
  return out.set(along(_xs, s), along(_ys, s), along(_zs, s));
}

/** A lens (mm, on a 36 mm wide frame) as the half-height tangent of the whole canvas: on a screen wider than it is
 *  tall the lens holds its width (so a frame is composed the same on any landscape screen); held upright, it holds
 *  about its height instead, and a fifth wider, so a two-shot keeps both men in a narrow frame. */
export function lensTan(mm: number, aspect: number): number {
  return (18 / mm / Math.max(aspect, 0.95)) * (aspect < 1 ? 1.2 : 1);
}
export const tanToFov = (tv: number): number => (2 * Math.atan(tv) * 180) / Math.PI;
export const fovToTan = (fov: number): number => Math.tan((fov * Math.PI) / 360);

/** A camera held by hand at rest: a slow, uneven wander, about -1..1 on each of three axes (yaw, pitch, roll). */
export function wander(t: number, out: Vector3): Vector3 {
  return out.set(
    Math.sin(t * 1.13 + 0.4) * 0.55 + Math.sin(t * 2.71 + 1.9) * 0.3 + Math.sin(t * 6.3 + 0.2) * 0.15,
    Math.sin(t * 0.97 + 2.2) * 0.5 + Math.sin(t * 2.37 + 0.7) * 0.35 + Math.sin(t * 5.9 + 1.1) * 0.15,
    Math.sin(t * 0.71 + 4.1) * 0.7 + Math.sin(t * 1.83 + 2.6) * 0.3,
  );
}
