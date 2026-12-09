import { Euler, Quaternion, Vector3 } from 'three';
import { mood } from '../../cast/visor';
import { Game } from '../../game/game';
import type { Baller } from '../../play/baller';
import { Clip, Moment } from '../../play/clips';
import { Pose } from '../../play/figure';
import { Bus } from '../bus';
import { Hall, add } from '../exhibits';
import { FAL_LOGO, Mark } from '../mark';
import type { Chapter } from '../types';
import { S } from './kit';

const SPOT = { x: 1.2, z: 7.6 };
const ROOK = { x: 1.3, z: -0.2, turn: -0.5 };
const EYE = { y: 1.04, look: 0.98, fov: 26, side: -0.2, least: 4.7 };
const PAIR = { mid: 0.7, wide: 2.6 };
const WIDE = 0.4, DEEP = 0.1;
const CHEST = { y: -0.135, z: 0.312, turn: 0.08, twist: 0.17, sway: 0.4 };
const TILT = -0.14;
const GRIP = { at: [0.17, -0.089, -0.02], skew: 0.018, palm: [-0.3, 1, 0], fing: [-0.05, -0.1, 1], elbow: [0.8, -1, -0.5], reach: 1.12 };
const HEAD = { keep: 0.6, yaw: 0.9, up: 0.5, down: 0.6 };
const BOOT = { toe: 0.271, heel: 0.137 };
const CHEST_BACK = 0.8;
const SOFT = 0.05;
const soft = { live: false, pose: new Pose() };
const SETTLE = 0.6, GROW = [0.18, 0.62];

const _P = new Pose(), _T = new Pose(), _q = new Quaternion(), _e = new Euler();
const _a = new Vector3(), _b = new Vector3(), _c = new Vector3(), _M = new Moment();
const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
const ease = (x: number): number => { const k = Math.min(1, Math.max(0, x)); return k * k * (3 - 2 * k); };

function hold(h: Baller, mark: Mark, t: number, k: number): void {
  const b = h.body, to = _T.copy(h.shown);
  const bob = Math.sin(t * 1.8), rock = Math.sin(t * 1.1 + 0.6);
  to.spine.x -= 0.05; to.spine.y = to.spine.y * CHEST.sway + CHEST.twist; to.spine.z += 0.02 * rock;
  const P = _P.copy(h.shown).mix(to, k);
  b.shoulder(_a, P, 1); b.shoulder(_b, P, -1);
  const yaw = Math.atan2(_b.z - _a.z, _a.x - _b.x);
  _q.setFromEuler(_e.set(TILT + 0.03 * bob, yaw + CHEST.turn + 0.05 * rock, 0.04 * rock, 'YXZ'));
  _c.addVectors(_a, _b).multiplyScalar(0.5);
  _c.x += Math.sin(yaw) * CHEST.z; _c.y += CHEST.y + 0.006 * bob; _c.z += Math.cos(yaw) * CHEST.z;
  for (const s of [1, -1]) {
    const L = s > 0;
    (L ? to.handL : to.handR).set(s * GRIP.at[0], GRIP.at[1], GRIP.at[2] + s * GRIP.skew).applyQuaternion(_q).add(_c);
    (L ? to.palmL : to.palmR).set(s * GRIP.palm[0], GRIP.palm[1], GRIP.palm[2]).normalize().applyQuaternion(_q);
    (L ? to.fingL : to.fingR).set(s * GRIP.fing[0], GRIP.fing[1], GRIP.fing[2]).normalize().applyQuaternion(_q);
    (L ? to.elbowL : to.elbowR).set(s * GRIP.elbow[0], GRIP.elbow[1], GRIP.elbow[2]);
  }
  to.reach = GRIP.reach;
  P.copy(h.shown).mix(to, k);
  b.level(P, 0, 0);
  P.head.z += 0.05 * rock * k;
  b.solve(P);
  b.root.updateMatrixWorld();
  mark.group.position.copy(_c).applyMatrix4(b.root.matrixWorld);
  mark.group.quaternion.copy(b.root.quaternion).multiply(_q);
}

function dance(r: Baller, clip: Clip, t: number, dt: number, k: number): void {
  const b = r.body, to = _T.copy(r.shown);
  clip.at(_M, t * clip.fps);
  b.take(to, _M);
  for (const s of [1, -1]) {
    const f = s > 0 ? to.footL : to.footR, tip = s > 0 ? to.toeL : to.toeR, h = (s > 0 ? b.at.footL : b.at.footR).y;
    f.y = Math.max(f.y, h * Math.cos(tip) + Math.max(BOOT.toe * Math.sin(tip), -BOOT.heel * Math.sin(tip)));
  }
  b.arms(to, _M, Math.PI, CHEST_BACK);
  const a = soft.live ? 1 - Math.exp(-dt / SOFT) : 1, S = soft.pose;
  for (const s of [1, -1]) {
    const L = s > 0, hand = L ? to.handL : to.handR, was = L ? S.handL : S.handR;
    b.shoulder(_a, to, s);
    hand.copy(was.lerp(_b.copy(hand).sub(_a), a)).add(_a);
    for (const [now, old] of L ? [[to.fingL, S.fingL], [to.palmL, S.palmL], [to.elbowL, S.elbowL]] : [[to.fingR, S.fingR], [to.palmR, S.palmR], [to.elbowR, S.elbowR]]) {
      if (old.lerp(now, a).lengthSq() > 1e-6) now.copy(old.normalize());
    }
  }
  soft.live = true;
  b.level(to, 0, 0);
  to.head.set(
    _M.head.x + (clamp(to.head.x, -HEAD.up, HEAD.down) - _M.head.x) * HEAD.keep,
    _M.head.y + (clamp(to.head.y, -HEAD.yaw, HEAD.yaw) - _M.head.y) * HEAD.keep,
    _M.head.z * (1 - HEAD.keep),
  );
  b.solve(_P.copy(r.shown).mix(to, k));
}

export function close(): Chapter {
  let steps: Clip | null = null;
  return {
    id: 'close',
    name: 'Thank you',
    async load() {
      add('fal-mark', new Mark(WIDE, DEEP));
      const r = await fetch('assets/show/dance.json');
      if (!r.ok) throw new Error('no dance.json');
      steps = new Clip(((await r.json()) as Record<string, ConstructorParameters<typeof Clip>[0]>).dance);
    },
    steps: [{
      shot: () => {
        const W = innerWidth, H = innerHeight, u = Math.min(H / 1080, W / 1500);
        const words = ((64 + (W / H <= 4 / 3 ? 620 : 760)) * u) / W;
        const free = 1 - words - 0.06;
        const lens = 2 * Math.tan((EYE.fov * Math.PI) / 360) * Math.max(W / H, 16 / 9);
        const back = Math.max(EYE.least, PAIR.wide / free / lens);
        const cx = SPOT.x + PAIR.mid - (words + 0.03 + free / 2 - 0.5) * lens * back;
        return { p: [cx + EYE.side, EYE.y, SPOT.z + back], a: [cx, EYE.look, SPOT.z], fov: EYE.fov, drift: 0.3 };
      },
      kicker: 'That’s how it was made',
      title: 'Thank you',
      xl: true,
      logo: FAL_LOGO,
      chips: [{ label: 'Play Space Hoops', primary: true, do: () => Bus.play() }],
      show: ['fal-mark'],
      subject: ['hero', 'rival', 'fal-mark'],
      view: false,
      enter: () => {
        const rx = SPOT.x + ROOK.x, rz = SPOT.z + ROOK.z;
        S.heroAt(SPOT.x, SPOT.z, SPOT.x, SPOT.z + 10);
        S.rivalAt(rx, rz, rx + ROOK.turn, rz + 10);
        soft.live = false;
        Game.hero.feel('joy', 1e6);
        const r = Game.rival;
        if (r) mood(r.body, 'happy', 1e6);
      },
      frame: (dt, t) => {
        const k = ease(t / SETTLE), mark = Hall.get('fal-mark') as Mark | undefined, r = Game.rival;
        if (mark) {
          const g = ease((t - GROW[0]) / (GROW[1] - GROW[0]));
          mark.grown = g * (1 + 0.9 * (1 - g) * g);
          hold(Game.hero, mark, t, k);
          mark.outline(Game.hero.body.line.visible);
        }
        if (r && steps) dance(r, steps, t, dt, k);
      },
      leave: () => {
        const r = Game.rival;
        Game.hero.feel('calm', 0); Game.hero.faceTo = null;
        if (r) { mood(r.body, 'neutral', 0); r.faceTo = null; }
      },
    }],
  };
}
