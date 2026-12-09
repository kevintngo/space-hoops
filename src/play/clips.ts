// Recorded movement. People were filmed jogging, sprinting, standing and dribbling (the clips are Mixamo's; they are
// carried over by tools/mocap.mjs into public/assets/cast/clips.json), and what they did is kept here frame by frame
// in a form no one body owns: the hips in leg lengths, the trunk's turns, the line of each upper arm and forearm.
// A body takes a moment of it on in its own size (figure.ts), so the hero and every rival can share one set.
//
// The game does not play these back as they are. It asks for a moment of each (how far through his stride he is, how
// far through a bounce of the ball), mixes them by what he is doing, and then puts on top what has to be exact: the
// hand on the ball, the feet on the floor, the shot.
import { Vector3 } from 'three';

const VECS = ['hip', 'lean', 'spine', 'head', 'footL', 'footR', 'kneeL', 'kneeR', 'upL', 'upR', 'foreL', 'foreR', 'fingL', 'fingR', 'palmL', 'palmR'] as const;
type Vec = (typeof VECS)[number];
const TURNS: readonly Vec[] = ['lean', 'spine', 'head'];
const ARMS: readonly Vec[] = ['upL', 'upR', 'foreL', 'foreR', 'fingL', 'fingR', 'palmL', 'palmR'];
const PAIRS: readonly [Vec, Vec][] = [['footL', 'footR'], ['kneeL', 'kneeR'], ['upL', 'upR'], ['foreL', 'foreR'], ['fingL', 'fingR'], ['palmL', 'palmR']];
const _t = new Vector3();

/** One moment of a move. Places are in leg lengths and in the body's own frame (x to its left, y up, z the way it faces). */
export class Moment {
  /** the hips from where they rest; how they lean, the trunk turns on them and the head on the trunk (rad) */
  hip = new Vector3(); lean = new Vector3(); spine = new Vector3(); head = new Vector3();
  /** each ankle from where it rests, and the way each knee points; toes down (rad) */
  footL = new Vector3(); footR = new Vector3(); kneeL = new Vector3(); kneeR = new Vector3(); toeL = 0; toeR = 0;
  /** the line of each upper arm and forearm, the way each hand's fingers point and its palm faces */
  upL = new Vector3(); upR = new Vector3(); foreL = new Vector3(); foreR = new Vector3();
  fingL = new Vector3(); fingR = new Vector3(); palmL = new Vector3(); palmR = new Vector3();

  copy(o: Moment): this {
    for (const k of VECS) this[k].copy(o[k]);
    this.toeL = o.toeL; this.toeR = o.toeR;
    return this;
  }
  /** Move a share `t` of the way to another moment (its arms a share `arms`, if they are to go a different way). */
  mix(o: Moment, t: number, arms = t): this {
    if (t <= 0 && arms <= 0) return this;
    for (const k of VECS) this[k].lerp(o[k], ARMS.includes(k) ? arms : t);
    this.toeL += (o.toeL - this.toeL) * t; this.toeR += (o.toeR - this.toeR) * t;
    return this;
  }
  /** As in a mirror: what the left did the right now does. */
  mirror(): this {
    for (const [a, b] of PAIRS) { _t.copy(this[a]); this[a].copy(this[b]); this[b].copy(_t); this[a].x *= -1; this[b].x *= -1; }
    const toe = this.toeL; this.toeL = this.toeR; this.toeR = toe;
    this.hip.x *= -1;
    for (const k of TURNS) { this[k].y *= -1; this[k].z *= -1; }
    return this;
  }
}

interface ClipFile { n: number; fps: number; loop: boolean; speed?: number; beats?: number[]; tracks: Record<string, number[]> }

export class Clip {
  /** how many frames, and how many a second it was recorded at */
  n: number; fps: number; loop: boolean;
  /** a move that covers ground: how fast, in leg lengths a second (it starts as the left foot comes down) */
  speed: number;
  /** a move done to a count (a dribble): the frame of each time the hand is at its highest (it starts at the first) */
  beats: number[];
  private v = {} as Record<Vec | 'toeL' | 'toeR', Float32Array>;

  constructor(file: ClipFile) {
    this.n = file.n; this.fps = file.fps; this.loop = file.loop; this.speed = file.speed ?? 0; this.beats = file.beats ?? [0];
    for (const k of [...VECS, 'toeL', 'toeR'] as const) this.v[k] = new Float32Array(file.tracks[k]);
  }

  /** The move at frame `f`: any number (it falls between two frames, and a move that goes round has no end). */
  at(out: Moment, f: number): Moment {
    const n = this.n;
    f = this.loop ? ((f % n) + n) % n : Math.min(Math.max(f, 0), n - 1);
    const i = Math.floor(f), j = this.loop ? (i + 1) % n : Math.min(i + 1, n - 1), t = f - i;
    for (const k of VECS) {
      const a = this.v[k], p = i * 3, q = j * 3;
      out[k].set(a[p] + (a[q] - a[p]) * t, a[p + 1] + (a[q + 1] - a[p + 1]) * t, a[p + 2] + (a[q + 2] - a[p + 2]) * t);
    }
    out.toeL = this.v.toeL[i] + (this.v.toeL[j] - this.v.toeL[i]) * t; out.toeR = this.v.toeR[i] + (this.v.toeR[j] - this.v.toeR[i]) * t;
    return out;
  }

  /** Make a run the same on both feet: each moment is averaged with the mirror of the moment half a stride on. A
   *  recorded runner favours a side (the sprinter's trunk leans 11 degrees to his left all the way round, the jogger's
   *  hips sit turned and tipped); on a body whose head is a third of him that reads as a limp and a wobble. What
   *  swings from side to side once a stride (the hips' and shoulders' turn, the arms) is kept whole; what does not
   *  belong to either foot is taken out. */
  even(): this {
    if (!this.loop) return this;
    const n = this.n, a = new Moment(), b = new Moment(), v = {} as Record<Vec | 'toeL' | 'toeR', Float32Array>;
    for (const k of [...VECS, 'toeL', 'toeR'] as const) v[k] = new Float32Array(this.v[k].length);
    for (let i = 0; i < n; i++) {
      this.at(a, i); this.at(b, i + n / 2).mirror();
      for (const k of VECS) { const p = a[k].add(b[k]).multiplyScalar(0.5); v[k][i * 3] = p.x; v[k][i * 3 + 1] = p.y; v[k][i * 3 + 2] = p.z; }
      v.toeL[i] = (a.toeL + b.toeL) / 2; v.toeR[i] = (a.toeR + b.toeR) / 2;
    }
    this.v = v;
    return this;
  }

  /** The frame for the `count`-th time round a counted move, `phase` (0..1) of the way from one beat to the next. */
  beat(count: number, phase: number): number {
    const b = this.beats, k = ((count % b.length) + b.length) % b.length, from = b[k], to = k + 1 < b.length ? b[k + 1] : this.n;
    return from + (to - from) * phase;
  }
}

/** Every clip, by name. Loaded once, before any body is shown. */
export const Clips = {
  idle: null as unknown as Clip, jog: null as unknown as Clip, sprint: null as unknown as Clip, dribble: null as unknown as Clip,
  back: null as unknown as Clip, strafeLeft: null as unknown as Clip, strafeRight: null as unknown as Clip,
  loading: null as Promise<void> | null,

  load(): Promise<void> {
    return (this.loading ??= fetch('assets/cast/clips.json').then((r) => r.json() as Promise<Record<string, ClipFile>>).then((all) => {
      const get = (name: string): Clip => { if (!all[name]) throw new Error(`no ${name} clip`); return new Clip(all[name]); };
      this.idle = get('idle'); this.jog = get('jog').even(); this.sprint = get('sprint').even(); this.dribble = get('dribble');
      this.back = get('back').even(); this.strafeLeft = get('strafe-left'); this.strafeRight = get('strafe-right');
    }));
  },
};
