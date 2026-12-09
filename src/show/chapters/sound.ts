import { Vector3 } from 'three';
import { Sound } from '../../core/sound';
import { Court } from '../../world/court';
import { F, fmt, model } from '../facts';
import type { Chapter, ChipSpec } from '../types';
import { S } from './kit';

const SFX = 'ElevenLabs Sound Effects v3';

/** The sound board: the game's real recordings, played through its own Sound calls (let through the presentation's hush
 *  for as long as each lasts). Grouped by what makes them: the ball, the players, Rook, the game. */
export function sounds(): Chapter {
  const rimAt = new Vector3();
  const rim = (): Vector3 => rimAt.set(0, Court.dims.rim.y + 0.1, Court.dims.rim.r);
  // (the first of each group carries the group's name, in bold)
  const pad = (label: string, hear: number, go: () => void, group?: string): ChipSpec => ({ label, group, do: () => { Sound.let(hear); go(); } });

  return {
    id: 'sound',
    name: 'Sound',
    steps: [
      {
        shot: { p: [3.4, 1.8, 10.6], a: [0.1, 1.9, 2.4], fov: 42 },
        kicker: 'Sound',
        title: `[[${F.sounds.kinds} sounds]], each made from a sentence`,
        body: `ElevenLabs Sound Effects v3 made them in ${fmt(model(SFX).n)} requests, ElevenLabs Music v2.5 the music. Gemini 4 Neon listened blind before each pick.`,
        lead: 'Play them',
        chips: [
          pad('Bounce', 1, () => Sound.bounce(0.85), 'The ball'),
          pad('Rim', 1.2, () => Sound.rim(0.85)),
          pad('Board', 1, () => Sound.board(0.85)),
          pad('Net', 1, () => Sound.net(true, 1)),
          pad('Step', 0.8, () => Sound.step(0.9), 'The players'),
          pad('Squeak', 0.8, () => Sound.squeak()),
          pad('Jump', 0.8, () => Sound.jump()),
          pad('Step', 0.8, () => Sound.mechStep(0.9), 'Rook'),
          pad('Chirp', 0.8, () => Sound.mechAck()),
          pad('Slam', 2, () => Sound.slam(false, 0), 'The game'),
          pad('Fireball', 3, () => Sound.fireBoom()),
          pad('Basket', 1.5, () => Sound.score(2)),
          pad('Win', 4, () => Sound.win()),
        ],
        subject: ['hero', 'rival', 'hoop', 'ball'],
        ball: true,
        view: { near: 2.5, far: 16 },
        enter: () => { S.heroAt(1.0, 3.8, 3.4, 10.6); S.rivalAt(-1.5, 4.4, 3.4, 10.6); },
        labels: [
          { text: 'Sound Effects v3', sub: `**${fmt(F.sounds.takes)}** takes in the game`, at: rim, off: [90, -70], model: true, delay: 0.5 },
          { text: 'Music v2.5', sub: 'the music loop', at: [0, 0, 0], pos: [1840, 150], align: 'right', line: false, model: true, delay: 0.65 },
        ],
      },
    ],
  };
}
