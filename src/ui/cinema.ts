import { CatmullRomCurve3, Quaternion, Vector3 } from 'three';
import { GRADE, Post, camera } from '../engine/post';
import { Court } from '../world/court';
import { UI } from './state';

type View = [[number, number, number], [number, number, number], number];
const VIEWS: View[] = [
  [[-3.5, 1.4, 12.1], [-1.8, 3.0, -1], 54],
  [[-2.5, 1.5, 11.9], [-2.3, 3.0, -1], 54],
  [[-1.0, 1.7, 12.2], [-2.8, 3.1, -1], 54],
  [[-1.5, 1.6, 12.6], [-2.8, 3.0, -1], 52],
  [[-3.0, 1.6, 12.8], [-2.3, 3.0, -1], 54],
];
const TALL: View[] = [
  [[-6.0, 1.5, 13.6], [-2.2, 1.0, 1], 60],
  [[-6.4, 1.6, 12.8], [-3.0, 1.0, 4], 58],
  [[-5.2, 1.7, 14.4], [-1.8, 1.0, -1], 62],
  [[-6.0, 1.4, 14.2], [-1.5, 1.0, -1], 62],
  [[-7.0, 1.6, 13.4], [-2.5, 1.0, 2], 60],
];
const STILL: View = VIEWS[0], STILL_TALL: View = TALL[0];
const NARROW = 0.9;
const PERIOD = 80, HAND = 1.1;
const FOV = 40;

const from = { p: new Vector3(), q: new Quaternion(), fov: FOV };
const _p = new Vector3(), _t = new Vector3(), _q = new Quaternion(), _q2 = new Quaternion();
let phase: 'title' | 'hand' | 'play' = 'title', t = 0, k = 0;

const smooth = (x: number): number => x * x * x * (x * (x * 6 - 15) + 10);
let eyes: CatmullRomCurve3 | null = null, aims: CatmullRomCurve3 | null = null, fovs: number[] = [];
let still = { p: new Vector3(), t: new Vector3(), fov: FOV }, made: unknown = null, madeTall = false;

function fit(v: [number, number, number], out: Vector3, eye: boolean): Vector3 {
  const d = Court.dims, sx = d.court.halfW / 6.6, sz = d.court.halfZ / 11.4;
  out.set(v[0] * sx, v[1], d.board.z + (v[2] + 0.44) * sz);
  if (eye) { out.x = Math.max(-d.walk.x + 0.6, Math.min(d.walk.x - 0.6, out.x)); out.z = Math.min(d.walk.z1 - 0.5, out.z); }
  return out;
}
function build(): void {
  const tall = camera.aspect < NARROW;
  if (made === Court.dims && madeTall === tall) return;
  made = Court.dims; madeTall = tall;
  const views = tall ? TALL : VIEWS, one = tall ? STILL_TALL : STILL;
  eyes = new CatmullRomCurve3(views.map((v) => fit(v[0], new Vector3(), true)), true, 'centripetal');
  aims = new CatmullRomCurve3(views.map((v) => fit(v[1], new Vector3(), false)), true, 'centripetal');
  fovs = views.map((v) => v[2]);
  fit(one[0], still.p, true); fit(one[1], still.t, false); still.fov = one[2];
}

function pose(s: number): number {
  build();
  if (UI.calm) { _p.copy(still.p); _t.copy(still.t); return still.fov; }
  const u = ((s / PERIOD) % 1 + 1) % 1, n = fovs.length, f = u * n, i = Math.floor(f);
  eyes!.getPoint(u, _p); aims!.getPoint(u, _t);
  const a = fovs[i % n], b = fovs[(i + 1) % n];
  return a + (b - a) * smooth(f - i);
}

export const Cinema = {
  get quiet(): boolean { return import.meta.env.DEV && !!(globalThis as unknown as { hoops?: { view?: unknown } }).hoops?.view; },

  init(): void {
    const prev = Post.before;
    Post.before = () => { this.aim(); prev?.(); };
  },

  frame(dt: number): void {
    if (phase === 'title') t += dt;
    else if (phase === 'hand') { k += dt / HAND; if (k >= 1) phase = 'play'; }
  },

  seek(s: number): void { t = s; },

  go(): void {
    if (phase !== 'title') return;
    from.p.copy(camera.position); from.q.copy(camera.quaternion); from.fov = camera.fov;
    phase = UI.calm ? 'play' : 'hand'; k = 0;
  },

  done(): void { if (phase !== 'title') phase = 'play'; },

  aim(): void {
    if (phase === 'play' || !Court.dims || this.quiet) return;
    if (phase === 'title') {
      const fov = pose(t);
      camera.position.copy(_p);
      camera.fov = fov; camera.updateProjectionMatrix();
      camera.lookAt(_t);
      GRADE.uFocus.value.x = _p.distanceTo(_t);
      return;
    }
    const e = smooth(Math.min(1, k));
    _p.copy(camera.position); _q.copy(camera.quaternion);
    const fov = camera.fov;
    camera.position.lerpVectors(from.p, _p, e);
    camera.quaternion.copy(_q2.copy(from.q).slerp(_q, e));
    camera.fov = from.fov + (fov - from.fov) * e; camera.updateProjectionMatrix();
  },
};
