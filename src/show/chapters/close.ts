import { Bus } from '../bus';
import { F, SHOW_COST, fmt } from '../facts';
import type { Chapter } from '../types';
import { S } from './kit';

const SHORT: Record<string, string> = { 'ElevenLabs Sound Effects v3': 'Sound Effects v3', 'ElevenLabs Music v2.5': 'Music v2.5' };

export function close(): Chapter {
  const cost: [string, string][] = SHOW_COST ? [[`$${F.ledger.usd.toFixed(2)}`, 'in all']] : [];
  return {
    id: 'close',
    name: 'Numbers',
    steps: [{
      shot: { p: [-3.6, 2.2, 13.8], a: [0.4, 1.4, 5.0], fov: 46, drift: 1.2 },
      kicker: 'In numbers',
      title: 'Made with [[fal]] and an agent',
      xl: true,
      stats: [[String(F.ledger.models.length), 'models on fal'], [fmt(F.ledger.requests), 'requests'], ...cost],
      ledger: [...F.ledger.models].sort((a, b) => b.n - a.n).map((m) => [SHORT[m.name] ?? m.name, fmt(m.n)] as [string, string]),
      chips: [{ label: 'Play Space Hoops', primary: true, do: () => Bus.play() }],
      view: false,
      enter: () => { S.heroAt(0.6, 8.0, -1, 16); S.rivalAt(2.8, 7.2, 2, 16); },
    }],
  };
}
