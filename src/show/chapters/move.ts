import { Vector3 } from 'three';
import { mood } from '../../cast/visor';
import { Sound } from '../../core/sound';
import { Free } from '../../game/free';
import { Game } from '../../game/game';
import type { Intent } from '../../play/baller';
import type { Chapter, ChipSpec } from '../types';
import { S, head, rival } from './kit';

/** the hero's mark, facing the rim; Rook guards him from between him and the rim, this far off (m) */
const MARK = new Vector3(0.3, 0, 6.9), GAP = 1.2;
/** a slide: the hero goes this far to one side and the other (m), at this share of a jog, and when (s) */
const WIDE = 1.3, SLOW = 0.4, OUT = 1.2, BACK = 2.8, HOME = 3.6;

export function move(): Chapter {
  const goal = MARK.clone();
  let slide = -1, shot = -1, jumpAt = -1, jab = false, bare = 0, clock = 0;

  /** the hero: to his mark (or along a slide), facing the rim, moves left to the Director */
  const drive = (out: Intent): void => {
    const h = Game.hero;
    h.faceTo = Math.atan2(-h.pos.x, -h.pos.z);
    if (h.act !== 'free') { if (h.act === 'cross') { out.x = 0; out.z = 0; } return; }
    const dx = goal.x - h.pos.x, dz = goal.z - h.pos.z, d = Math.hypot(dx, dz);
    if (d < 0.08) return;
    const k = Math.min(slide >= 0 ? SLOW : 0.7, d / 1.0);
    out.x = (dx / d) * k; out.z = (dz / d) * k; out.sprint = false;
  };
  /** Rook: between the hero and the rim, square to him, his stance and hands those of a man guarding */
  const guard = (out: Intent): void => {
    const h = Game.hero, r = Game.rival;
    if (!r) return;
    r.foe = h; r.guard = 1;
    const l = Math.hypot(h.pos.x, h.pos.z) || 1, tx = h.pos.x - (h.pos.x / l) * GAP, tz = h.pos.z - (h.pos.z / l) * GAP;
    const dx = tx - r.pos.x, dz = tz - r.pos.z, d = Math.hypot(dx, dz);
    if (d > 0.08 && r.act === 'free') { const k = Math.min(0.5, d / 0.6); out.x = (dx / d) * k; out.z = (dz / d) * k; }
    r.faceTo = Math.atan2(h.pos.x - r.pos.x, h.pos.z - r.pos.z);
    if (jumpAt >= 0 && clock >= jumpAt) { out.tap.jump = true; jumpAt = -1; }
    // (the jab goes at the ball: the hero's left hand is Rook's right)
    if (jab && r.act === 'free') { out.tap[h.hand > 0 ? 'right' : 'left'] = true; jab = false; }
  };

  const chip = (label: string, go: () => void): ChipSpec => ({ label, do: () => { Sound.let(3); go(); } });
  const chips: ChipSpec[] = [
    chip('Crossover', () => S.move('cross')),
    chip('Spin', () => S.move('spin')),
    chip('Jump shot', () => S.move('perfect')),
    chip('Rook slides', () => { slide = 0; }),
    chip('Rook contests', () => { S.move('perfect'); shot = 0; }),
    chip('Rook jabs', () => { jab = true; }),
  ];

  return {
    id: 'move',
    name: 'Movement',
    steps: [
      {
        shot: { p: [4.2, 1.6, 9.4], a: [0.3, 0.95, 6.2], fov: 36 },
        kicker: 'Movement',
        title: 'Make him [[move]]',
        body: 'Pick a move and he does it, live in the game. Rook guards him: low, sliding with him, a hand up at the shot.',
        lead: 'Make them move',
        chips,
        subject: ['hero', 'rival'],
        ball: true,
        view: { near: 2.5, far: 10 },
        enter: () => {
          goal.copy(MARK); slide = shot = jumpAt = -1; jab = false; bare = 0; clock = 0;
          S.heroAt(MARK.x, MARK.z, 0, 0);
          const l = Math.hypot(MARK.x, MARK.z);
          S.rivalAt(MARK.x - (MARK.x / l) * GAP, MARK.z - (MARK.z / l) * GAP, MARK.x, MARK.z);
          S.steer(drive); S.mind(guard);
          const r = Game.rival;
          if (r) { r.foe = Game.hero; r.guard = 1; mood(r.body, 'focused', 600); }
        },
        frame: (dt) => {
          clock += dt;
          const h = Game.hero;
          if (slide >= 0) {
            slide += dt;
            goal.set(MARK.x + (slide < OUT ? WIDE : slide < BACK ? -WIDE : 0), 0, MARK.z);
            if (slide > HOME) slide = -1;
          }
          // the contest: Rook goes up a beat after the hero does, to be at the top of his jump as the ball leaves
          if (shot >= 0) { if (h.act === 'shoot') { jumpAt = clock + 0.32; shot = -1; } else if ((shot += dt) > 1.5) shot = -1; }
          // (the ball back in his hands a while after a shot, so Rook has a man with the ball to guard)
          bare = h.has || h.act !== 'free' ? 0 : bare + dt;
          if (bare > 2.2) { Free.hand(); bare = 0; }
        },
        leave: () => {
          S.steer(null); S.mind(null);
          const r = Game.rival;
          if (r) { r.foe = null; r.guard = 0; r.faceTo = null; mood(r.body, 'neutral', 0); }
          Game.hero.faceTo = null;
        },
        labels: [
          { text: 'Rook guards him', at: head(rival, 0.4), off: [70, -60], delay: 0.5 },
        ],
      },
    ],
  };
}
