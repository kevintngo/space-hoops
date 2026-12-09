// What the game's moments sound like, beyond the ball and the feet: the calls of the rules (match.ts) heard and given a
// cue, a few and quiet (a check, a steal, a block, a turnover, game point, the win or the loss), the shot clock's last
// five seconds ticked, a basket's sting, and the music told where we are (title, play, paused). Sound is core/sound.ts;
// this only decides when.
import { Sound } from '../core/sound';
import { UI } from '../ui/state';
import { Game } from './game';
import { Match, type Called } from './match';

/** the music's treatment for each of the game's stages (a cut scene sits like the intro; after a game, free play again) */
const STAGE: Record<string, 'title' | 'intro' | 'free' | 'match'> = { title: 'title', intro: 'intro', free: 'free', challenge: 'intro', match: 'match', after: 'free' };
let tick = 0, last: [number, number] = [0, 0], lastClock = 99, started = false;
/** the stage last seen, and for how many ticks it has held */
let seen: string | undefined, held = 0;
const SETTLE_TICKS = 5;

/** the rival is the mech (its own chirp) */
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
  // where we are: the title, a cut scene, free play, the match (Game.stage, where the game has one; else started is play),
  // the menu up or the page left
  // (a stage passed through for a moment, as 'intro' is on the way from PLAY to free play, is not followed: the music
  // moves once, from where it was to where the game settles, a quarter of a second on)
  const stage = (Game as { stage?: string }).stage;
  if (stage !== seen) { seen = stage; held = 0; } else held++;
  if (stage) { if (held === SETTLE_TICKS) Sound.scene(STAGE[stage] ?? 'match'); }
  else if (UI.started && !started) { started = true; Sound.scene('play'); }
  Sound.pause(UI.paused || document.hidden);
  // a basket (heard as the score changes, with or without a rival): the sting, or the mech's chirp
  const s = Match.score;
  if (s[0] < last[0] || s[1] < last[1]) last = [s[0], s[1]];          // a new game
  if (s[0] > last[0]) Sound.score(s[0] - last[0]);
  if (s[1] > last[1] && mech()) Sound.mechAck();
  last = [s[0], s[1]];
  // the shot clock's last five seconds
  const c = Match.rival && Match.phase === 'live' && !UI.paused ? Match.clock : 99;
  if (c < 5 && Math.ceil(c) < Math.ceil(lastClock) && c > 0) Sound.clock();
  lastClock = c;
}

export const Cues = {
  /** Begin, once the title has been drawn (`drawn` counts the pictures): the sounds load, the calls are heard. */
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
