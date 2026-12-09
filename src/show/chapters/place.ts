import type { Chapter } from '../types';
import { S } from './kit';

export function place(): Chapter {
  return {
    id: 'place',
    name: 'Place',
    steps: [{
      shot: { p: [0, 3.7, 15.2], a: [0, 1.75, 0.4], fov: 40, drift: 0 },
      kicker: 'The place',
      title: 'From one picture to [[the bay]]',
      body: 'Nano Banana 3 repainted a screenshot of the game as a cargo bay. The agent then built the bay in Blender scripts to match. Drag the bar to compare.',
      wipe: { src: 'assets/show/pic/place-concept.webp', aspect: 2720 / 1530, left: 'Nano Banana 3 · the concept', right: 'The game' },
      subject: ['all'],
      view: false,
      enter: () => { S.heroAt(0, 7.4, 0, 0); S.rivalAt(8.2, 13.6, 8.2, 20); },
    }],
  };
}
