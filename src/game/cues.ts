import { Sound } from '../core/sound';
import { UI } from '../ui/state';
import { Game } from './game';
import { Match, type Called } from './match';

const STAGE: Record<string, 'title' | 'intro' | 'free' | 'match'> = { title: 'title', intro: 'intro', free: 'free', challenge: 'intro', match: 'match', after: 'free' };
let tick = 0, last: [number, number] = [0, 0], lastClock = 99, started = false;
let seen: string | undefined, held = 0;
const SETTLE_TICKS = 5;

const mech = (): boolean => Game.rival?.body.who.id === 'mech';

function heard(c: Called): void {
  switch (c.what) {
    case 'check': Sound.check(); break;
    case 'steal': Sound.steal(); break;
    case 'block': Sound.block(); break;
    case 'out': case 'stuck': case 'clock': Sound.turnover(); break;
    case 'gamepoint': Sound.gamePoint(); break;
    case 'won': if (c.side === 0) Sound.win(); else Sound.loss(); break;
    default: break;
  }
}

function frame(): void {
  const stage = (Game as { stage?: string }).stage;
  if (stage !== seen) { seen = stage; held = 0; } else held++;
  if (stage) { if (held === SETTLE_TICKS) Sound.scene(STAGE[stage] ?? 'match'); }
  else if (UI.started && !started) { started = true; Sound.scene('play'); }
  Sound.pause(UI.paused || document.hidden);
  const s = Match.score;
  if (s[0] < last[0] || s[1] < last[1]) last = [s[0], s[1]];
  if (s[0] > last[0]) Sound.score(s[0] - last[0]);
  if (s[1] > last[1] && mech()) Sound.mechAck();
  last = [s[0], s[1]];
  const c = Match.rival && Match.phase === 'live' && !UI.paused ? Match.clock : 99;
  if (c < 5 && Math.ceil(c) < Math.ceil(lastClock) && c > 0) Sound.clock();
  lastClock = c;
}

export const Cues = {
  start(drawn: () => number): void {
    const wait = window.setInterval(() => {
      if (drawn() < 1) return;
      window.clearInterval(wait);
      Sound.preload();
      Match.listen(heard);
      last = [Match.score[0], Match.score[1]];
      if (!tick) tick = window.setInterval(frame, 50);
    }, 200);
  },
};
