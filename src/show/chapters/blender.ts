import { Sound } from '../../core/sound';
import { Hall, add } from '../exhibits';
import { fmt } from '../facts';
import { Grid, SHEET, type GridMode } from '../grid';
import type { Chapter, ChipSpec, Step } from '../types';
import { S, choose } from './kit';

const ID = 'blender-grid';

/** Stop 9: everything the Blender scripts built, on one sheet over the court (show/grid.ts). */
export function blender(): Chapter {
  const mode = choose<GridMode>('paint');
  const grid = (): Grid | undefined => Hall.get(ID) as Grid | undefined;

  const modes = (): ChipSpec[] => (['wire', 'clay', 'paint'] as GridMode[]).map((m) => ({
    label: m === 'wire' ? 'Wireframe' : m === 'clay' ? 'Clay' : 'Textured',
    on: mode.is(m),
    do: () => { mode.set(m); grid()?.setMode(m); Sound.ui('move'); },
  }));

  const step: Step = {
    shot: SHEET,
    kicker: 'Built in Blender',
    title: 'Every piece, [[built by script]]',
    body: 'The coding agent wrote Blender scripts that built the bay and everything in it.',
    lead: 'Show them as',
    chips: modes(),
    show: [ID],
    subject: [ID],
    view: { near: 0.8, far: 20 },
    click: (ray) => {
      const g = grid();
      if (!g || !g.pick(ray)) return false;
      Sound.ui('move');
      return true;
    },
    enter: () => {
      // (the players wait behind the sheet, out of its way)
      S.heroAt(-7.6, -2.2, 0, 5); S.rivalAt(7.6, -2.2, 0, 5);
      grid()?.choose(-1, false);
    },
    // (a double-click: the tile goes back, and the eye to the whole sheet)
    reset: () => { grid()?.choose(-1, false); },
    leave: () => { grid()?.choose(-1, false); },
  };

  return {
    id: 'blender',
    name: 'Blender',
    async load() {
      const g = add(ID, await Grid.build());
      g.setMode(mode.get());
      step.body = `The coding agent wrote Blender scripts that built the bay and everything in it: ${g.tiles.length} pieces, ${fmt(g.total)} triangles in all.`;
    },
    steps: [step],
  };
}
