// The two cut scenes, shot by shot. A shot is a move through a few keys (where the camera stands, what it looks at,
// the lens, the focus), timed by a curve that leaves and arrives at a chosen speed, with a little hand-held life on
// top. Keys are worked out from where the players really are when the shot begins, so the frames hold whatever the
// game has done; a key may also be the title's camera as the scene took over, or the game's own camera this frame
// (a scene that ends on it settles there with no cut).
//
//   intro      1  THE BAY     from the title's view, a rising push down the hall toward the great window: the hoop
//                             passes under, the station outside comes up in the frame
//              2  ROOK        cut on his shot: from low behind the hoop, the ball drops through the chain net toward
//                             the lens and the focus racks out to him following through at the line
//              3  THE PLAYER  low beside him at the ball, then up and round behind him as the court opens ahead: it
//                             settles into the game's camera and play is his
//   challenge  A  STEP UP     a hard cut in over his shoulder and a fast push that brakes on Rook (a speed ramp)
//              B  THE VISOR   cut on the move to Rook's visor, close, as his face changes; his name plate
//              C  FACE-OFF    a low wide two-shot across the key, the hoop between them; out on a hard cut
import { Vector3 } from 'three';
import { mood } from '../cast/visor';
import type { Baller } from '../play/baller';

export interface Pose { p: Vector3; a: Vector3; tv: number; focus?: number }
export interface Key { p: Vector3; a: Vector3; tv: number; roll: number; focus: number; reach: number; soft: number }
export interface Ctx {
  hero: Baller; rival: Baller | null;
  /** the camera as the scene took over; the game's camera this frame */
  start: Pose; game: Pose;
  /** the level's own far-softening (restored after) */
  reach: number; soft: number;
  /** a lens (mm) as the canvas' half-height tangent, on this screen */
  lens(mm: number): number;
}
export interface Shot {
  name: string;
  len: number;
  /** speed leaving the first key and arriving at the last (see lens.ts `timing`) */
  v0: number; v1: number;
  /** how much it is held by hand (radians at the wander's peak) */
  hand: number;
  keys(c: Ctx): Key[];
  /** called once as the shot begins; and every frame of it, with how far through it is (0..1) */
  enter?(c: Ctx): void;
  during?(c: Ctx, u: number): void;
  /** fades from and to dark (s), for the reduced-motion cut */
  fadeIn?: number; fadeOut?: number;
  /** the name plate's coming and going, by the shot's 0..1 */
  plate?: (u: number) => number;
}
export interface Scene {
  shots: Shot[];
  /** it ends on the game's camera with no cut (else: a hard cut out) */
  lands: boolean;
  /** things set going at a time in the scene (once each) */
  cues?: { t: number; go: () => void }[];
}

const V = (x: number, y: number, z: number): Vector3 => new Vector3(x, y, z);
const RIM = V(0, 2.8, 0);
/** a key; focus defaults to the aim point's distance, the far-softening to a shallow one */
function K(c: Ctx, p: Vector3, a: Vector3, mm: number | { tv: number }, o: { roll?: number; focus?: number | Vector3; reach?: number; soft?: number } = {}): Key {
  const f = o.focus instanceof Vector3 ? p.distanceTo(o.focus) : o.focus ?? p.distanceTo(a);
  return { p, a, tv: typeof mm === 'number' ? c.lens(mm) : mm.tv, roll: o.roll ?? 0, focus: f, reach: o.reach ?? 9, soft: o.soft ?? 1 };
}
const fromPose = (c: Ctx, s: Pose, o: { reach?: number; soft?: number } = {}): Key => K(c, s.p.clone(), s.a.clone(), { tv: s.tv }, { reach: o.reach ?? c.reach, soft: o.soft ?? c.soft });
/** the game's camera, live, with the level's own focus */
const gameKey = (c: Ctx): Key => K(c, c.game.p.clone(), c.game.a.clone(), { tv: c.game.tv }, { focus: c.game.focus, reach: c.reach, soft: c.soft });

/** where a player faces, flat, and his right hand */
function facing(b: Baller): { f: Vector3; r: Vector3 } {
  const f = V(Math.sin(b.yaw), 0, Math.cos(b.yaw));
  return { f, r: V(-f.z, 0, f.x) };
}

/** Each shot's keys are worked out once, as it begins (the players placed then); the game's key stays live. */
function once(make: (c: Ctx) => (c: Ctx) => Key[]): (c: Ctx) => Key[] {
  let made: ((c: Ctx) => Key[]) | null = null;
  return (c) => (made ??= make(c))(c);
}

// ---------------------------------------------------------------- intro

/** `shoot()`: Rook takes a free throw now (seconds until it reaches the rim; not above 0 if he cannot). */
export function intro(calm: boolean, shoot: () => number): Scene {
  // the first cut falls a beat before his ball reaches the rim, so it is seen to drop: he is set shooting so that it
  // does (a free throw reaches the rim about 1.6 s after it is begun)
  const t1 = 2.3, cues = calm ? [] : [{ t: t1 + 0.4 - 1.58, go: () => { shoot(); } }];
  // ---- 2: Rook, from behind the hoop at the rim's own height, looking out through the chain net at him: the net
  // close above, him small and far below it until the focus racks out to him
  const rook = (still: boolean) => once((c: Ctx) => {
    const R = c.rival ? c.rival.pos.clone().setY(0) : V(0, 0, 4.2);
    const d = V(R.x, 0, Math.max(R.z, 1.5)).normalize(), side = V(d.z, 0, -d.x);
    const sx = R.x > 0.4 ? -1 : 1;
    const p0 = d.clone().multiplyScalar(-2.35).addScaledVector(side, 1.05 * sx).setY(2.14);
    p0.z = Math.max(p0.z, -2.42);
    const p1 = p0.clone().addScaledVector(d, 0.3).setY(2.06);
    const dist = Math.hypot(R.x - p0.x, R.z - p0.z);
    const chest = R.clone().setY(0.95), net = V(0, 2.45, 0);
    const a0 = net.clone().lerp(chest, 0.3).addScaledVector(side, 0.3 * sx), a1 = net.clone().lerp(chest, 0.5).addScaledVector(side, 0.2 * sx);
    const mm = Math.max(28, Math.min(50, 10 + dist * 3));
    return (cc) => still
      ? [K(cc, p0, a1, mm, { focus: chest, reach: 8 })]
      : [K(cc, p0, a0, mm, { focus: 2.6, reach: 3 }), K(cc, p0.clone().lerp(p1, 0.45), a0.clone().lerp(a1, 0.4), mm * 1.04, { focus: 2.8, reach: 3 }), K(cc, p1, a1, mm * 1.1, { focus: chest, reach: 9 })];
  });
  // ---- 3: the player: in profile at his right, low, the ball at his hand; then round behind him and up, the court
  // opening ahead, into the game's own camera
  const hero = (still: boolean) => once((c: Ctx) => {
    const H = c.hero.pos.clone().setY(0), { f, r } = facing(c.hero);
    const p0 = H.clone().addScaledVector(r, 2.6).addScaledVector(f, 1.25).setY(0.68);
    const a0 = H.clone().addScaledVector(f, 0.15).setY(0.8);
    const p1 = H.clone().addScaledVector(r, 1.35).addScaledVector(f, -1.9).setY(1.7);
    const a1 = H.clone().addScaledVector(f, 1.8).setY(1.1);
    return (cc) => still ? [K(cc, p0, a0, 28, { reach: 5 })] : [K(cc, p0, a0, 27, { reach: 5 }), K(cc, p1, a1, 30, { reach: 9 }), gameKey(cc)];
  });

  if (calm) return {
    lands: true,
    shots: [
      { name: 'bay', len: 1.1, v0: 0, v1: 0, hand: 0, fadeOut: 0.3, keys: once((c) => { const k = fromPose(c, c.start); return () => [k]; }) },
      { name: 'rook', len: 1.1, v0: 0, v1: 0, hand: 0, fadeIn: 0.3, fadeOut: 0.3, keys: rook(true) },
      { name: 'player', len: 1.1, v0: 0, v1: 0, hand: 0, fadeIn: 0.3, fadeOut: 0.3, keys: hero(true) },
      { name: 'play', len: 0.35, v0: 0, v1: 0, hand: 0, fadeIn: 0.35, keys: (c) => [gameKey(c)] },
    ],
  };
  return {
    lands: true, cues,
    shots: [
      {
        name: 'bay', len: t1, v0: 0.2, v1: 1.15, hand: 0.0012,
        keys: once((c) => {
          const s = fromPose(c, c.start);
          const k1 = K(c, V(-1.5, 5.2, 8.4), V(0.2, 3.4, -4), 28, { focus: 14, reach: 16, soft: 0.6 });
          const k2 = K(c, V(-2.2, 5.0, 4.0), V(0.2, 2.6, -8.35), 22, { focus: 11, reach: 16, soft: 0.5, roll: -0.03 });
          return () => [s, k1, k2];
        }),
      },
      { name: 'rook', len: 1.5, v0: 0.55, v1: 0.35, hand: 0.0028, keys: rook(false) },
      { name: 'player', len: 2.1, v0: 1.0, v1: 0, hand: 0.0022, keys: hero(false) },
    ],
  };
}

// ---------------------------------------------------------------- challenge

/** Where the two stand for it: across the key, face to face, the hoop between them as the low camera sees it. */
export const FACE = { hero: [-1.05, 5.4] as [number, number], rival: [1.05, 5.4] as [number, number] };

export function challenge(calm: boolean): Scene {
  // the pair: from him to Rook (u), and the side the cameras keep to (s: his back is to the left of the frame)
  const pair = (c: Ctx) => {
    const H = c.hero.pos.clone().setY(0), R = (c.rival?.pos ?? V(H.x + 2, 0, H.z)).clone().setY(0);
    const u = R.clone().sub(H).normalize(), s = V(-u.z, 0, u.x);
    // (the cameras' side is the one toward half court, so the hoop is behind the pair)
    if (s.z < 0) s.negate();
    return { H, R, u, s, M: H.clone().lerp(R, 0.5) };
  };
  const step = once((c: Ctx) => {
    const { H, R, u, s } = pair(c);
    const p0 = H.clone().addScaledVector(u, -2.7).addScaledVector(s, 1.05).setY(1.75);
    const p1 = H.clone().addScaledVector(u, -1.1).addScaledVector(s, 1.35).setY(1.42);
    const a0 = H.clone().lerp(R, 0.6).setY(1.0), a1 = R.clone().addScaledVector(s, -0.42).setY(1.14);
    return (cc) => [K(cc, p0, a0, 30, { focus: R, reach: 6 }), K(cc, p1, a1, 56, { focus: R, reach: 3.5 })];
  });
  const visor = (still: boolean) => once((c: Ctx) => {
    const { R, u, s } = pair(c);
    const head = R.clone().setY(1.27);
    const p0 = R.clone().addScaledVector(u, -1.75).addScaledVector(s, 0.3).setY(1.18);
    const p1 = R.clone().addScaledVector(u, -1.5).addScaledVector(s, 0.26).setY(1.2);
    const a = head.clone().addScaledVector(s, -0.02).setY(1.22);
    return (cc) => still ? [K(cc, p1, a, 46, { reach: 2.5 })] : [K(cc, p0, a, 40, { reach: 2.5 }), K(cc, p1, a.clone().setY(1.25), 48, { reach: 2 })];
  });
  const face = (still: boolean) => once((c: Ctx) => {
    const { M, s } = pair(c);
    const p0 = M.clone().addScaledVector(s, 3.85).setY(0.3), p1 = M.clone().addScaledVector(s, 3.5).setY(0.33);
    const a0 = M.clone().addScaledVector(s, -2.6).setY(1.4), a1 = M.clone().addScaledVector(s, -2.6).setY(1.45);
    return (cc) => still ? [K(cc, p1, a1, 24, { focus: M, reach: 8 })] : [K(cc, p0, a0, 22, { focus: M, reach: 8 }), K(cc, p1, a1, 24, { focus: M, reach: 8 })];
  });
  const name = (u: number): number => Math.min(1, Math.max(0, (u - 0.18) / 0.22));
  // his visor keeps a level look while the player steps up, and snaps to its game face (the flash, the scan) as the
  // close-up cuts in
  const snap = (c: Ctx): void => { if (c.rival) mood(c.rival.body, 'challenge', 2.9); };
  const level = (c: Ctx): void => { if (c.rival) mood(c.rival.body, 'focused', 1.3); };
  // on the cut to the face-off Rook drops into his guard (a hand up on the side of the ball, a little lower), as a
  // defender does in the game (play/baller.ts reads `guard`; nothing sets it outside a game, so it holds as set here)
  const stance = (c: Ctx, u: number): void => { if (c.rival) c.rival.guard = Math.min(1, u / 0.12); };

  if (calm) return {
    lands: false,
    shots: [
      { name: 'visor', len: 1.0, v0: 0, v1: 0, hand: 0, fadeIn: 0.25, fadeOut: 0.25, enter: snap, keys: visor(true), plate: (u) => Math.min(1, u * 3) },
      { name: 'face', len: 1.0, v0: 0, v1: 0, hand: 0, fadeIn: 0.25, fadeOut: 0.3, keys: face(true), during: (c) => stance(c, 1) },
    ],
  };
  return {
    lands: false,
    shots: [
      { name: 'step', len: 1.15, v0: 2.1, v1: 0.12, hand: 0.0018, keys: step, enter: level },
      { name: 'visor', len: 1.05, v0: 2.2, v1: 0.15, hand: 0.0026, keys: visor(false), plate: name, enter: snap },
      { name: 'face', len: 1.6, v0: 0.45, v1: 0.25, hand: 0.0014, keys: face(false), during: stance },
    ],
  };
}
export { RIM };
