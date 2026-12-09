import { Vector3 } from 'three';
import { mood, type Mood } from '../../cast/visor';
import { Sound } from '../../core/sound';
import { Game } from '../../game/game';
import { Ball } from '../../play/ball';
import { Bus } from '../bus';
import { Board, Hall, Sculpture, add, rawFigure } from '../exhibits';
import { F, fmt } from '../facts';
import { Apart } from '../rookparts';
import type { Chapter, ChipSpec } from '../types';
import { S, choose, joint, rival } from './kit';

const PIC = 'assets/show/pic/';
type Look = 'mech-concept' | 'mech-views' | 'mech-raw';

export function rook(): Chapter {
  const look = choose<Look>('mech-concept');
  const face = choose<Mood | ''>('');
  const apart = new Apart();
  /** Rook stands here, facing the eye; what he came from stands to his right as he faces it */
  const ROOK = new Vector3(1.0, 0, 6.2), LEFT = new Vector3(-0.62, 0, 6.05);
  const SEE = 0.18;

  const show = (id: Look): ChipSpec => ({
    label: id === 'mech-concept' ? 'Concept' : id === 'mech-views' ? 'Four views' : 'Generated body',
    on: look.is(id),
    do: () => {
      look.set(id); Sound.ui('move');
      for (const k of ['mech-concept', 'mech-views', 'mech-raw']) Hall.get(k)?.show(k === id);
      Bus.focus(['rival', id]);
    },
  });
  const feel = (m: Mood, label: string): ChipSpec => ({
    label, on: face.is(m),
    do: () => { const r = Game.rival; face.set(m); Sound.ui('move'); if (r) mood(r.body, m, 600); },
  });
  const fade = (id: Look) => (): number => (look.get() === id ? 1 : 0);

  return {
    id: 'rook',
    name: 'Rook',
    async load() {
      add('mech-concept', new Board(`${PIC}mech-concept.webp`, 1.5, 2720 / 1530, [LEFT.x, 1.12, LEFT.z], SEE, { gain: 0.8 }));
      add('mech-views', new Board(`${PIC}mech-views.webp`, 1.5, 16 / 9, [LEFT.x, 1.12, LEFT.z], SEE, { gain: 0.8 }));
      const raw = await rawFigure('assets/show/mesh/mech-raw.glb', Game.rival?.body.height ?? 1.58);
      const s = add('mech-raw', new Sculpture(raw, null, [LEFT.x, 0, LEFT.z], 0.5));
      s.setMode('clay');
    },
    steps: [
      {
        shot: { p: [0.15, 1.3, 10.6], a: [0.15, 0.92, 6.1], fov: 35 },
        kicker: 'The rival',
        title: 'Rook began as [[an edit of the hero]]',
        body: `Nano Banana 3 drew four clean views, Tripo H3.5 made his body, and a Blender script built his ${F.armor.pieces} armour pieces. His visor shows moods.`,
        lead: 'Look closer',
        chips: [
          show('mech-concept'), show('mech-views'), show('mech-raw'),
          { label: 'Armour apart', toggle: true, on: () => apart.want > 0.5, do: () => { apart.want = apart.want > 0.5 ? 0 : 1; Sound.ui('move'); } },
          feel('happy', 'Happy'), feel('annoyed', 'Annoyed'), feel('surprised', 'Surprised'), feel('smug', 'Smug'),
        ],
        show: ['mech-concept'],
        subject: ['rival', 'mech-concept'],
        turn: ['mech-raw'],
        view: { near: 1.5, far: 7 },
        enter: () => {
          look.set('mech-concept'); face.set('');
          S.heroAt(-5.2, 9.8, -8, 14);
          S.rivalAt(ROOK.x, ROOK.z, 0.3, 10.2);
          const r = Game.rival;
          apart.bind(r?.body.armor ?? null); apart.reset();
          if (r) mood(r.body, 'neutral', 0);
          // (his eyes follow the ball: the put-away ball, out of sight, is held where the eye is, so he looks at us)
          if (Ball.held && !Ball.mesh.visible) Ball.pos.set(0.15, 1.3, 10.2);
          const s = Hall.get('mech-raw') as Sculpture | undefined;
          if (s) { s.yaw = 0.5; s.yawV = 0; }
        },
        frame: (dt) => apart.frame(dt),
        leave: () => {
          apart.reset();
          const r = Game.rival;
          if (r) mood(r.body, 'neutral', 0);
          if (Ball.held && !Ball.mesh.visible) Ball.pos.set(0, -5, 0);
        },
        labels: [
          { text: 'Nano Banana 3', sub: 'the chosen concept: an edit of the hero’s', at: () => (Hall.get('mech-concept') as Board).corner(new Vector3(), 0.1, 1), off: [0, -46], model: true, fade: fade('mech-concept'), delay: 0.5 },
          { text: 'Nano Banana 3', sub: 'four clean views of him', at: () => (Hall.get('mech-views') as Board).corner(new Vector3(), 0.1, 1), off: [0, -46], model: true, fade: fade('mech-views'), delay: 0.5 },
          { text: 'Tripo H3.5, as it came', sub: `**${fmt(F.meshes.mech.raw)}** triangles · shown at 200,000`, at: new Vector3(LEFT.x, 1.75, LEFT.z), off: [0, -50], model: true, fade: fade('mech-raw'), delay: 0.5 },
          { text: 'Armour from a Blender script', sub: `**${F.armor.pieces}** pieces of ${F.armor.kinds} kinds`, at: joint(rival, 'head', 0.55), off: [30, -80], delay: 0.5 },
        ],
      },
    ],
  };
}
