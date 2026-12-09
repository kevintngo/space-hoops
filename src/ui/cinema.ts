// The eye before play: while the title is up, the hall is shown by a slow camera of its own, one long loop through a few
// views, always moving, never cutting; and when play begins it eases from there to the game's own eye (play/eye.ts),
// which has gone on following him all along. Every view is low on the deck, on his side of the court: he is the near
// figure, whole, on the left third and clear of PLAY; the hoop (and Rook practising round it) sits deeper, right of
// middle in the band between the logo and PLAY, against the window and the stars, with the floor's shine in front.
// A tall screen (a phone held upright) has its own loop from further behind him, so he and the hoop share that band.
//
// It needs no hook of its own in the game: it takes the picture's last word through Post.before (called just before each
// picture is drawn, after the game has placed the eye for the frame). With reduced motion there is no arc, only one still,
// composed view, and the hand-over is a cut. Everything is worked out from the court's measures, so any level will do.
import { CatmullRomCurve3, Quaternion, Vector3 } from 'three';
import { GRADE, Post, camera } from '../engine/post';
import { Court } from '../world/court';
import { UI } from './state';

/** The loop's views, as they are in Bay 07 (where it stands, what it looks at, how wide): other courts are scaled to fit. */
type View = [[number, number, number], [number, number, number], number];
const VIEWS: View[] = [
  [[-3.5, 1.4, 12.1], [-1.8, 3.0, -1], 54],        // low beside him: the whole window, the hoop square in it
  [[-2.5, 1.5, 11.9], [-2.3, 3.0, -1], 54],        // in a little, along the floor's shine
  [[-1.0, 1.7, 12.2], [-2.8, 3.1, -1], 54],        // across, behind him: his look runs to the hoop
  [[-1.5, 1.6, 12.6], [-2.8, 3.0, -1], 52],        // back a step, the court opening between them
  [[-3.0, 1.6, 12.8], [-2.3, 3.0, -1], 54],        // round to where it began
];
/** the loop on a tall screen: from behind and beside him, so he is low in the band and the hoop high */
const TALL: View[] = [
  [[-6.0, 1.5, 13.6], [-2.2, 1.0, 1], 60],
  [[-6.4, 1.6, 12.8], [-3.0, 1.0, 4], 58],
  [[-5.2, 1.7, 14.4], [-1.8, 1.0, -1], 62],
  [[-6.0, 1.4, 14.2], [-1.5, 1.0, -1], 62],
  [[-7.0, 1.6, 13.4], [-2.5, 1.0, 2], 60],
];
/** the still view, with reduced motion (wide, tall) */
const STILL: View = VIEWS[0], STILL_TALL: View = TALL[0];
/** below this width to height the tall loop is used */
const NARROW = 0.9;
/** how long the loop takes (s), and the hand-over into play (s) */
const PERIOD = 80, HAND = 1.1;
const FOV = 40;

const from = { p: new Vector3(), q: new Quaternion(), fov: FOV };
const _p = new Vector3(), _t = new Vector3(), _q = new Quaternion(), _q2 = new Quaternion();
let phase: 'title' | 'hand' | 'play' = 'title', t = 0, k = 0;

const smooth = (x: number): number => x * x * x * (x * (x * 6 - 15) + 10);
let eyes: CatmullRomCurve3 | null = null, aims: CatmullRomCurve3 | null = null, fovs: number[] = [];
let still = { p: new Vector3(), t: new Vector3(), fov: FOV }, made: unknown = null, madeTall = false;

/** A view of Bay 07 put on this court: across by its width, along by its length from the board, kept inside the hall. */
function fit(v: [number, number, number], out: Vector3, eye: boolean): Vector3 {
  const d = Court.dims, sx = d.court.halfW / 6.6, sz = d.court.halfZ / 11.4;
  out.set(v[0] * sx, v[1], d.board.z + (v[2] + 0.44) * sz);
  if (eye) { out.x = Math.max(-d.walk.x + 0.6, Math.min(d.walk.x - 0.6, out.x)); out.z = Math.min(d.walk.z1 - 0.5, out.z); }
  return out;
}
/** The loop, made for the court that is up and the screen's shape (again when either changes). */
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

/** The title's view at time `s`: where it stands, what it looks at (into _p and _t), and how wide. */
function pose(s: number): number {
  build();
  if (UI.calm) { _p.copy(still.p); _t.copy(still.t); return still.fov; }
  const u = ((s / PERIOD) % 1 + 1) % 1, n = fovs.length, f = u * n, i = Math.floor(f);
  eyes!.getPoint(u, _p); aims!.getPoint(u, _t);
  const a = fovs[i % n], b = fovs[(i + 1) % n];
  return a + (b - a) * smooth(f - i);
}

export const Cinema = {
  /** a console test may stand the eye somewhere itself (hoops.look): then this keeps out of the way */
  get quiet(): boolean { return !!(globalThis as unknown as { hoops?: { view?: unknown } }).hoops?.view; },

  init(): void {
    const prev = Post.before;
    Post.before = () => { this.aim(); prev?.(); };
  },

  /** The title's own clock (it stands still while a menu is open). */
  frame(dt: number): void {
    if (phase === 'title') t += dt;
    else if (phase === 'hand') { k += dt / HAND; if (k >= 1) phase = 'play'; }
  },

  /** Put the title's clock at `s` seconds into its loop (for pictures). */
  seek(s: number): void { t = s; },

  /** Play begins: ease from the title's view to the game's (at once, with reduced motion). */
  go(): void {
    if (phase !== 'title') return;
    from.p.copy(camera.position); from.q.copy(camera.quaternion); from.fov = camera.fov;
    phase = UI.calm ? 'play' : 'hand'; k = 0;
  },

  /** Something else takes the camera from here (a cut scene, src/cine): no hand-over of its own. */
  done(): void { if (phase !== 'title') phase = 'play'; },

  /** Set the eye for this picture. */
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
    // the hand-over: the game's eye is where it would be (play/eye.ts has placed it this frame); go part way there
    const e = smooth(Math.min(1, k));
    _p.copy(camera.position); _q.copy(camera.quaternion);
    const fov = camera.fov;
    camera.position.lerpVectors(from.p, _p, e);
    camera.quaternion.copy(_q2.copy(from.q).slerp(_q, e));
    camera.fov = from.fov + (fov - from.fov) * e; camera.updateProjectionMatrix();
  },
};
