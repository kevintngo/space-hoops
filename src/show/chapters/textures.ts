import { Vector3 } from 'three';
import { Sound } from '../../core/sound';
import { Bus } from '../bus';
import type { Shot } from '../camera';
import { Board, Hall, add } from '../exhibits';
import type { Chapter, ChipSpec, LabelSpec } from '../types';
import { S, choose } from './kit';

const PIC = 'assets/show/pic/';

interface Part { id: string; label: string; by: string; made: string; shot: Shot; sharp: string[]; at: [number, number, number] }

/** Pictures made into surfaces: each source picture stands beside what it became in the bay. */
export function textures(): Chapter {
  const PARTS: Part[] = [
    { id: 'tex-surfaces', label: 'Floor and walls', by: 'GPT Image 2.6', made: 'deck, wall panels, grates, ducts',
      shot: { p: [-1.6, 1.55, 14.6], a: [-5.2, 1.05, 10.4], fov: 42 }, sharp: ['all', 'tex-surfaces'], at: [-5.4, 1.0, 10.8] },
    { id: 'tex-garden', label: 'Garden', by: 'Nano Banana 3', made: 'every leaf, flower and tag on the racks',
      shot: { p: [-4.4, 1.8, 10.8], a: [-8.6, 1.25, 6.6], fov: 40 }, sharp: ['tex-garden', 'court:^(props_prop_leaf|props_prop_clear|props_prop_alu|grow)$'], at: [-7.2, 1.35, 8.6] },
    { id: 'tex-outside', label: 'Outside', by: 'Nano Banana 3', made: 'the station’s hull, solar cells and foil',
      shot: { p: [-0.6, 1.7, 6.2], a: [1.6, 2.9, -8.0], fov: 46 }, sharp: ['tex-outside', 'court:^(station-|outside_)'], at: [-1.2, 2.0, -0.4] },
  ];
  const pick = choose<string>(PARTS[0].id);
  const go = (p: Part, quiet = false): void => {
    pick.set(p.id);
    for (const q of PARTS) Hall.get(q.id)?.show(q === p);
    Bus.focus(p.sharp);
    Bus.fly(p.shot);
    if (!quiet) Sound.ui('move');
  };
  const chips: ChipSpec[] = PARTS.map((p) => ({ label: p.label, on: pick.is(p.id), do: () => go(p) }));
  const label = (p: Part): LabelSpec => ({
    text: p.by, sub: p.made, model: true, delay: 0.5, fade: () => (pick.get() === p.id ? 1 : 0),
    at: () => (Hall.get(p.id) as Board).corner(new Vector3(), 0.1, 1), off: [0, -44],
  });

  return {
    id: 'textures',
    name: 'Textures',
    async load() {
      add('tex-surfaces', new Board(`${PIC}surfaces.webp`, 3.0, (512 * 4 + 48) / 512, PARTS[0].at, 0.7, { gain: 0.85 }));
      add('tex-garden', new Board(`${PIC}plants-a.webp`, 1.4, 1, PARTS[1].at, 0.95, { gain: 0.85 }));
      add('tex-outside', new Board(`${PIC}outside.webp`, 3.0, (512 * 3 + 32) / 512, PARTS[2].at, 0.2, { gain: 0.85 }));
    },
    steps: [{
      shot: PARTS[0].shot,
      kicker: 'Textures',
      title: 'Pictures become [[surfaces]]',
      body: 'Models drew flat pictures; the agent wrapped them round the bay. Each source picture stands next to what it became.',
      lead: 'Look at',
      chips,
      show: [PARTS[0].id],
      subject: PARTS[0].sharp,
      view: { near: 0.3, far: 14 },
      enter: () => { S.heroAt(3.6, 9.8, 2, 14); S.rivalAt(6.4, 1.4, 0, 0); pick.set(PARTS[0].id); },
      reset: () => go(PARTS[0], true),
      labels: PARTS.map(label),
    }],
  };
}
