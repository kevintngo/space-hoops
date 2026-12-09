import { mood } from '../../cast/visor';
import { Game } from '../../game/game';
import { Ball } from '../../play/ball';
import { Vector3 } from 'three';
import type { Baller, Intent } from '../../play/baller';
import { Pose } from '../../play/figure';
import { HERO_LOOK } from '../../play/herolight';
import type { Chapter } from '../types';
import { S } from './kit';

export const HOLD = 0.62, RISE = 0.32;
const HX = 4.4, HZ = 1.0, GAP = 1.05, BACK = 0.2;
const RIM = 1.4, FILL = 1.1;
const SLIDE = 0.3;
export const ARM = new Vector3(0.3, 0.62, 0.72), REACH = 1.22, TURN = 0.4, TIP = 0.12, LEAN = 0.12;

const _v = new Vector3(), _d = new Vector3();
function reach(r: Baller, ball: Vector3): void {
  const b = r.body, P = new Pose().copy(r.shown), s = r.toOwn(_v, ball).x >= 0 ? 1 : -1, L = s > 0;
  P.spine.y -= s * TURN; P.spine.z += s * TIP; P.lean.x -= LEAN;
  b.level(P, r.lookP, r.lookY);
  b.shoulder(_v, P, s);
  _d.set(s * ARM.x, ARM.y, ARM.z).normalize();
  const len = (b.upper + b.lower) * REACH * 0.99 + (L ? b.palm.L.distanceTo(b.at.handL) : b.palm.R.distanceTo(b.at.handR));
  (L ? P.handL : P.handR).copy(_v).addScaledVector(_d, len);
  (L ? P.fingL : P.fingR).copy(_d);
  (L ? P.palmL : P.palmR).set(-s * 0.2, -0.3, 1).normalize();
  (L ? P.elbowL : P.elbowR).set(s, -0.3, -0.4);
  P.reach = REACH;
  for (let i = 0; i < 40; i++) b.solve(P);
}

export function open(): Chapter {
  let up = 0, went = false;
  const was = { rim: HERO_LOOK.rim, fill: HERO_LOOK.fill };

  const contest = (out: Intent, dt: number): void => {
    const h = Game.hero, r = Game.rival;
    if (!r) return;
    r.foe = h; r.guard = 1;
    if (r.act === 'free') r.faceTo = Math.atan2(h.pos.x - r.pos.x, h.pos.z - r.pos.z);
    if (h.act === 'shoot') up += dt;
    if (!went && up >= RISE) { out.tap.jump = true; went = true; }
  };

  return {
    id: 'open',
    name: 'Open',
    steps: [{
      shot: () => {
        const narrow = Math.min(1, Math.max(0, (16 / 9 - innerWidth / innerHeight) / (16 / 9 - 4 / 3)));
        const x = 3.15 - SLIDE * narrow;
        return { p: [x - 0.18, 1.12, 5.92], a: [x, 1.33, 0.8], fov: 26, drift: 0.3 };
      },
      kicker: 'How it was made',
      title: 'How we made [[Space Hoops]]',
      xl: true,
      body: 'A one-on-one basketball game in a space station bay. Five models on fal made its pictures, bodies and sounds; an AI coding agent wrote all of its code.',
      subject: ['hero', 'rival', 'ball'],
      ball: true,
      view: false,
      enter: () => {
        was.rim = HERO_LOOK.rim; was.fill = HERO_LOOK.fill;
        HERO_LOOK.rim = was.rim * RIM; HERO_LOOK.fill = was.fill * FILL;
        S.pose(() => {
          up = 0; went = false;
          const l = Math.hypot(HX, HZ), rx = HX - (HX / l) * GAP, rz = HZ - (HZ / l) * GAP - BACK;
          S.heroAt(HX, HZ, 0, 0);
          S.rivalAt(rx, rz, HX, HZ);
          S.mind(contest);
          const r = Game.rival;
          if (r) mood(r.body, 'intense', 600);
          S.move('perfect');
        }, HOLD);
        const r = Game.rival;
        if (r) reach(r, Ball.pos);
      },
      leave: () => {
        S.unfreeze(); S.mind(null);
        HERO_LOOK.rim = was.rim; HERO_LOOK.fill = was.fill;
        const r = Game.rival;
        if (r) { r.foe = null; r.guard = 0; r.faceTo = null; mood(r.body, 'neutral', 0); }
        Game.hero.faceTo = null;
      },
    }],
  };
}
