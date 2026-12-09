import { Vector3 } from 'three';
import { Sound } from '../../core/sound';
import { Game } from '../../game/game';
import { Board, Bones, Hall, Sculpture, add, rawFigure, skinCopy, type Mode } from '../exhibits';
import { F, fmt } from '../facts';
import type { Chapter, ChipSpec } from '../types';
import { S, choose, head, hero as him, joint } from './kit';

const PIC = 'assets/show/pic/';
type Face = 'calm' | 'aim' | 'joy' | 'strain' | 'wow' | 'cool';

/** The hero, one sheet in: the four clean views Tripo was given, beside him. */
export function sheet(): Chapter {
  const AT: [number, number, number] = [-0.95, 1.22, 5.4];
  return {
    id: 'sheet',
    name: 'Hero',
    async load() { add('hero-views', new Board(`${PIC}guard-views.webp`, 2.6, 2048 / 1152, AT, 0.1, { gain: 0.8 })); },
    steps: [{
      shot: { p: [0.25, 1.3, 11.2], a: [0.25, 1.0, 5.5], fov: 36 },
      kicker: 'The hero',
      title: '[[One sheet]] goes in',
      body: 'Nano Banana 3 redrew his concept as four clean views: front, left, back and right. This one sheet is all the 3D model is made from.',
      show: ['hero-views'],
      subject: ['hero-views', 'hero'],
      view: { near: 0.25, far: 9 },
      enter: () => { S.heroAt(1.4, 5.6, 1.0, 12); S.rivalAt(6.4, 1.4, 0, 0); },
      labels: [
        { text: 'Nano Banana 3', sub: 'four clean views', at: () => (Hall.get('hero-views') as Board).corner(new Vector3(), 0.2, 1), off: [0, -46], model: true, delay: 0.5 },
        { text: 'In the game', sub: 'built from that sheet', at: head(him, 0.25), off: [40, -60], delay: 0.5 },
      ],
    }],
  };
}

/** Picture to mesh: Tripo's five million triangles against the game's thirty thousand, close enough to count. */
export function mesh(): Chapter {
  const mode = choose<Mode>('wire');
  const RAW = new Vector3(-0.85, 0, 5.4), GAME = new Vector3(0.65, 0, 5.4);
  const top = (at: Vector3, dy: number) => new Vector3(at.x, dy, at.z);
  const modes = (): ChipSpec[] => (['wire', 'clay', 'paint'] as Mode[]).map((m) => ({
    label: m === 'wire' ? 'Wireframe' : m === 'clay' ? 'Clay' : 'Textured',
    on: mode.is(m),
    do: () => { mode.set(m); Sound.ui('move'); for (const id of ['hero-raw', 'hero-game']) (Hall.get(id) as Sculpture | undefined)?.setMode(m); },
  }));
  return {
    id: 'mesh',
    name: 'Mesh',
    async load() {
      const raw = await rawFigure('assets/show/mesh/guard-raw.glb', 1.5);
      add('hero-raw', new Sculpture(raw, null, [RAW.x, 0, RAW.z], 0.4));
      const game = skinCopy(Game.hero.body.mesh, 1.5);
      add('hero-game', new Sculpture(game.geo, game.mat, [GAME.x, 0, GAME.z], 0.4));
    },
    steps: [{
      shot: { p: [-0.1, 1.3, 10.2], a: [-0.1, 0.85, 5.4], fov: 34 },
      kicker: 'Picture to 3D',
      title: `[[${(F.meshes.guard.raw / 1e6).toFixed(0)} million]] triangles in, ${fmt(F.meshes.guard.game)} in the game`,
      body: `Tripo H3.5 turned the four views into a textured body in ${fmt(F.job.seconds)} seconds. The agent cut it down for the game. Zoom in to see the triangles.`,
      lead: 'Show both as',
      chips: modes(),
      turn: ['hero-raw', 'hero-game'],
      show: ['hero-raw', 'hero-game'],
      subject: ['hero-raw', 'hero-game'],
      view: { near: 0.05, far: 8 },
      enter: () => {
        mode.set('wire');
        for (const id of ['hero-raw', 'hero-game']) { const s = Hall.get(id) as Sculpture; s.setMode('wire'); s.yaw = 0.4; s.yawV = 0; }
        S.heroAt(3.4, 8.6, 1.0, 12); S.rivalAt(6.4, 1.4, 0, 0);
      },
      reset: () => { for (const id of ['hero-raw', 'hero-game']) { const s = Hall.get(id) as Sculpture; s.yaw = 0.4; s.yawV = 0; } },
      labels: [
        { text: 'Tripo H3.5, as it came', sub: `**${fmt(F.meshes.guard.raw)}** triangles · shown at 200,000`, at: top(RAW, 1.62), off: [-30, -60], align: 'right', model: true, delay: 0.5 },
        { text: 'In the game', sub: `**${fmt(F.meshes.guard.game)}** triangles`, at: top(GAME, 1.62), off: [30, -60], delay: 0.5 },
      ],
    }],
  };
}

/** A skeleton, cartoon shading and a painted face: what makes the body a character. */
export function face(): Chapter {
  const mood = choose<Face>('calm');
  let toon = 1, bones = true;
  const moods = (): ChipSpec[] => (['calm', 'aim', 'joy', 'strain', 'wow', 'cool'] as Face[]).map((f, i) => ({
    label: f === 'aim' ? 'Focused' : f === 'wow' ? 'Surprised' : f[0].toUpperCase() + f.slice(1),
    group: i === 0 ? 'His face' : undefined,
    on: mood.is(f),
    do: () => { mood.set(f); Game.hero.feel(f, 60); Sound.ui('move'); },
  }));
  return {
    id: 'face',
    name: 'Face',
    async load() {
      add('hero-atlas', new Board(`${PIC}guard-atlas.webp`, 2.0, 4, [-0.1, 2.05, 3.9], 0, { gain: 0.8, legs: false }));
      add('hero-bones', new Bones()).bind(Game.hero.body);
    },
    steps: [{
      shot: () => { const h = Game.hero.pos; return { p: [h.x + 0.1, 1.4, h.z + 4.8], a: [h.x - 0.1, 1.1, h.z - 0.4], fov: 36 }; },
      kicker: 'The character',
      title: 'A skeleton, and a [[painted face]]',
      body: `A Blender script gave his body ${F.rig.joints} joints. Code draws the cartoon shading and outline; his face is cells of one picture, swapped as his mood changes.`,
      chips: [
        ...moods(),
        { label: 'Skeleton', group: 'Layers', toggle: true, on: () => bones, do: () => { bones = !bones; Hall.get('hero-bones')?.show(bones); Sound.ui('move'); } },
        { label: 'Cartoon shading', toggle: true, on: () => toon > 0.5, do: () => { toon = toon > 0.5 ? 0 : 1; Game.hero.body.toon(toon); Sound.ui('move'); } },
      ],
      show: ['hero-atlas', 'hero-bones'],
      subject: ['hero', 'hero-bones', 'hero-atlas'],
      view: { near: 0.3, far: 7 },
      enter: () => { mood.set('calm'); bones = true; toon = Game.hero.body.look.uToon.value; S.heroAt(-0.1, 5.4, -0.1, 12); S.rivalAt(6.4, 1.4, 0, 0); },
      leave: () => { Game.hero.feel('calm', 0); },
      labels: [
        { text: 'The face sheet', sub: 'eyes, brows, mouths, beard', at: () => (Hall.get('hero-atlas') as Board).corner(new Vector3(), 0.82, 1), off: [0, -44], align: 'right', delay: 0.5 },
        { text: `${F.rig.joints} joints`, sub: 'the hips are the root', at: joint(him, 'hips'), off: [-120, 40], align: 'right', delay: 0.5 },
      ],
    }],
  };
}
