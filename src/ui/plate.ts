// The score plate (top left) and the toasts that drop under it when someone scores. A brass-rimmed gunmetal plate with
// chamfered corners, like the game's mark: the two scores in sunk digit windows (each figure in a cell of its own, so
// nothing shifts as a number changes), whose they are on a coloured chip beside each (YOU orange, the rival teal), a
// segmented bar per side for how far there is to go, and a foot line: first to so many, game point, who leads, or what
// the possession is doing (CHECK) when the rules say. Alone on the court it is a one-sided plate: you, so many of so many.
// Everything is drawn here (no pictures, no fonts fetched), and everything written is live text.
import { Game } from '../game/game';
import { Match } from '../game/match';
import { UI } from './state';

export interface PlateState {
  me: number; them: number;
  /** the points a game is played to */
  to: number;
  /** the rival's name, or null alone on the court */
  rival: string | null;
  /** whose ball it is (0: mine, 1: his), or null when nobody's / not known */
  ball?: 0 | 1 | null;
  /** what the possession is doing, in a word or two ('check', 'clear', ...), or null while the ball is live */
  phase?: string | null;
}

/** The words a phase is shown as (anything else is shown as it comes, upper-cased). */
const PHASES: Record<string, string> = { live: '', dead: '', over: '', play: '', none: '', check: 'Check ball', checking: 'Check ball', clear: 'Take it back', takeback: 'Take it back', 'take-back': 'Take it back', inbound: 'Check ball' };
/** game point: this many points or fewer from winning (one ordinary basket) */
const NEAR = 2;

function esc(s: string): string { return s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`); }
const two = (n: number): string => String(Math.max(0, n)).padStart(2, '0');

/** a small basketball, drawn: who has the ball */
const BALL = `<svg class="pl-ball" viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8.6" fill="#ff7a2e" stroke="#2a1206" stroke-width="1.6"/>
  <path d="M10 1.6v16.8M1.6 10h16.8M4.2 4.1c3 2.6 3 9.2 0 11.8M15.8 4.1c-3 2.6-3 9.2 0 11.8" fill="none" stroke="#2a1206" stroke-width="1.3"/>
  <ellipse cx="7" cy="6.2" rx="2.6" ry="1.4" fill="#ffd9a8" opacity="0.55"/></svg>`;
/** the emblem on the plate alone: the ball in a brass octagon, as on the game's mark */
const EMBLEM = `<svg class="pl-emblem" viewBox="0 0 40 40" aria-hidden="true">
  <defs><linearGradient id="pl-br" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#f4dc9c"/><stop offset="0.5" stop-color="#a87b34"/><stop offset="1" stop-color="#e6c478"/></linearGradient>
  <radialGradient id="pl-bb" cx="0.38" cy="0.32" r="0.75"><stop offset="0" stop-color="#ffb066"/><stop offset="0.6" stop-color="#f26a1f"/><stop offset="1" stop-color="#9c3a0a"/></radialGradient></defs>
  <path d="M12 1h16l11 11v16L28 39H12L1 28V12z" fill="url(#pl-br)"/><path d="M12.8 3h14.4L37 12.8v14.4L27.2 37H12.8L3 27.2V12.8z" fill="#1a2029"/>
  <circle cx="20" cy="20" r="11" fill="url(#pl-bb)" stroke="#2a1206" stroke-width="1.2"/>
  <path d="M20 9v22M9 20h22M13 12.3c3.6 3.4 3.6 12 0 15.4M27 12.3c-3.6 3.4-3.6 12 0 15.4" fill="none" stroke="#2a1206" stroke-width="1.1"/></svg>`;

let demo: PlateState | null = null;
let drawnKey = '', was: [string, string] | null = null, settle = 0, mode = '', swapT = 0;

/** what the game says now */
function live(rival: string | null): PlateState {
  // with a rival the rules keep whose ball it is (the side on offence) and where play stands
  const on = Match.rival;
  if (on && !rival) {
    const who = Game.rival?.body.who, hero = Game.hero?.body.who;
    rival = who && who !== hero ? who.name : 'Rival';
  }
  let phase: string | null = null;
  if (on && Match.phase === 'free') phase = 'free';
  else if (on && Match.phase === 'check') phase = 'check';
  else if (on && Match.phase === 'live' && Match.clear) phase = 'takeback';
  else if (on && Match.phase === 'live' && Match.clock <= 5) phase = `clock:${Math.max(0, Math.ceil(Match.clock))}`;
  return { me: Match.score[0], them: Match.score[1], to: Match.to, rival: on ? rival : null, ball: on && Match.phase !== 'over' ? Match.ball : null, phase };
}

/** the words for a phase */
function word(p: string | null | undefined): string {
  if (!p) return '';
  if (p.startsWith('clock:')) return `Shot clock ${p.slice(6)}`;
  return PHASES[p.toLowerCase()] ?? p;
}

/** a side's bar: one segment a basket (two points), filled as far as the score has got */
function bar(n: number, to: number, cls: string): string {
  const segs = Math.max(1, Math.ceil(to / 2));
  let s = '';
  for (let i = 0; i < segs; i++) {
    const f = Math.max(0, Math.min(1, (n - i * 2) / Math.min(2, to - i * 2)));
    s += `<i${f >= 1 ? ' class="full"' : ''}><b style="width:${(f * 100).toFixed(0)}%"></b></i>`;
  }
  return `<div class="pl-bar ${cls}" aria-hidden="true">${s}</div>`;
}

/** a score in its window: each figure in its own cell; a figure that has changed rolls in from above */
function digits(now: string, then: string | null, cls: string): string {
  const roll = then !== null && then !== now && !UI.calm;
  const cells = [...now].map((c, i) => {
    const old = then?.[i];
    if (roll && old !== undefined && old !== c) return `<span class="pl-d roll"><i class="o">${old}</i><i class="n">${c}</i></span>`;
    return `<span class="pl-d"><i>${c}</i></span>`;
  }).join('');
  return `<div class="pl-win ${cls}${roll ? ' lit' : ''}" aria-hidden="true">${cells}</div>`;
}

export const Plate = {
  /** Put the plate into a state by hand, for pictures (null: back to the game's own). From the console:
   *  hoops.Plate.demo({ me: 7, them: 5, to: 11, rival: 'Mech', ball: 0 }) */
  demo(s: Partial<PlateState> | null): void {
    demo = s ? { me: 0, them: 0, to: 11, rival: null, ball: null, phase: null, ...s } : null;
  },

  /** Draw the plate into its element, if anything on it has changed. */
  draw(into: HTMLElement, rival: string | null): void {
    const s = demo ?? live(rival);
    const free = s.phase === 'free';
    const key = `${s.me}|${s.them}|${s.to}|${s.rival}|${s.ball}|${s.phase}|${free && UI.touch}`;
    if (key === drawnKey) return;
    drawnKey = key;
    // free play <-> a game: the plate turns over (its parts slide in, a light runs across the brass), or just swaps when calm
    const now = free ? 'free' : s.rival ? 'duel' : 'solo', turn = mode !== '' && mode !== now && !UI.calm;
    mode = now;
    into.classList.toggle('free', free);
    if (free) { this.drawFree(into, s.rival ?? 'Rival', turn); was = null; return; }
    const me = two(s.me), them = two(s.them);
    const then = was;
    was = [me, them];
    const left = (n: number): number => s.to - n;
    const nearMe = left(s.me) > 0 && left(s.me) <= NEAR, nearThem = !!s.rival && left(s.them) > 0 && left(s.them) <= NEAR;
    const phase = word(s.phase);  // (a live ball says nothing)
    into.classList.toggle('duel', !!s.rival);
    into.classList.toggle('solo', !s.rival);

    let main: string, bars: string, right: string;
    if (s.rival) {
      const name = esc(s.rival);
      main = `
        <div class="pl-side me${s.ball === 0 ? ' has' : ''}"><span class="pl-chip me">${BALL}<span class="t">You</span></span>${digits(me, then?.[0] ?? null, 'me')}</div>
        <span class="pl-colon" aria-hidden="true"><i></i><i></i></span>
        <div class="pl-side them${s.ball === 1 ? ' has' : ''}">${digits(them, then?.[1] ?? null, 'them')}<span class="pl-chip them"><span class="t">${name}</span>${BALL}</span></div>`;
      bars = `<div class="pl-bars">${bar(s.me, s.to, 'me')}${bar(s.them, s.to, 'them')}</div>`;
      const d = s.me - s.them;
      right = phase ? `<span class="pl-phase">${esc(phase)}</span>`
        : d === 0 ? `<span>Level</span>` : d > 0 ? `<span>You lead</span>` : `<span class="pl-who">${name}</span><span>&nbsp;leads</span>`;
    } else {
      main = `${EMBLEM}<span class="pl-chip me"><span class="t">You</span></span>${digits(me, then?.[0] ?? null, 'me')}<span class="pl-of">of&nbsp;<b>${s.to}</b></span>`;
      bars = `<div class="pl-bars">${bar(s.me, s.to, 'me')}</div>`;
      right = `<span><b>${Math.max(0, left(s.me))}</b> to go</span>`;
    }
    const gp = nearMe && nearThem ? 'Game point' : nearMe ? (s.rival ? 'Game point · you' : 'Game point') : nearThem ? `Game point · ${esc(s.rival!)}` : '';
    const leftFoot = gp ? `<span class="pl-gp">${gp}</span>` : `<span class="pl-to">First to <b>${s.to}</b></span>`;
    if (!s.rival && !gp) right = phase ? `<span class="pl-phase">${esc(phase)}</span>` : right;
    into.innerHTML = `
      <div class="pl-face${turn ? ' swap' : ''}">
        <div class="pl-main">${main}</div>
        ${bars}
        <div class="pl-foot" aria-hidden="true">${leftFoot}<span class="pl-right">${right}</span></div>
      </div>
      <span class="ui-quiet">${s.rival ? `You ${s.me}, ${esc(s.rival)} ${s.them}, first to ${s.to}` : `You have ${s.me} of ${s.to} points`}${gp ? ', game point' : ''}${phase ? `, ${esc(phase)}` : ''}.</span>`;
    if (turn) this.settleSwap(into);
    // (once rolled in, a figure is left plain: the old one goes, whether or not the animation ran)
    if (into.querySelector('.roll')) {
      window.clearTimeout(settle);
      settle = window.setTimeout(() => {
        into.querySelectorAll('.pl-d.roll .o').forEach((o) => o.remove());
        into.querySelectorAll('.roll, .lit').forEach((e) => e.classList.remove('roll', 'lit'));
      }, 480);
    }
  },

  /** Free play: no game on, so no scores; what there is to do instead. As wide and as tall as the scoreboard it turns
   *  into, so the corner does not jump when a game begins. */
  drawFree(into: HTMLElement, rival: string, turn: boolean): void {
    const name = esc(rival), go = UI.touch ? 'Go up to' : 'Walk up to';
    into.classList.add('duel'); into.classList.remove('solo');
    into.innerHTML = `
      <div class="pl-face${turn ? ' swap' : ''}">
        <div class="pl-main">${EMBLEM}<div class="pl-free"><span class="pl-title">Free play</span><span class="pl-sub">Shoot around, no score</span></div></div>
        <div class="pl-rule" aria-hidden="true"></div>
        <div class="pl-foot"><span class="pl-to">${go}<b class="pl-who">${name}</b>to challenge</span></div>
      </div>
      <span class="ui-quiet">Free play, no score. ${go} ${name} to challenge him to a game.</span>`;
    if (turn) this.settleSwap(into);
  },

  /** the turn-over done: its classes go, whether or not the animation ran */
  settleSwap(into: HTMLElement): void {
    window.clearTimeout(swapT);
    swapT = window.setTimeout(() => into.querySelector('.pl-face')?.classList.remove('swap'), 650);
  },

  /** A toast under the plate: +2 SWISH (mine) or +2 MECH · BUCKET (his). At most three are up. */
  toast(into: HTMLElement, side: 0 | 1, worth: number, how: string, rival: string | null): void {
    const t = document.createElement('div');
    t.className = `toast pl-toast ${side === 0 ? 'me' : 'them'}`;
    t.innerHTML = `<span class="pts">+${worth}</span>${side === 1 ? `<span class="who">${esc(rival ?? 'Rival')}</span>` : ''}<span class="how">${esc(how)}</span>`;
    into.prepend(t);
    while (into.children.length > 3) into.lastElementChild!.remove();
    window.setTimeout(() => t.classList.add('gone'), 2200);
    window.setTimeout(() => t.remove(), 2700);
  },
};

if (import.meta.env.DEV) {
  // (on the console beside the rest: hoops.Plate; window.hoops is put up once the game has booted)
  const hang = (): void => {
    const h = (globalThis as { hoops?: Record<string, unknown> }).hoops;
    if (h) h.Plate = Plate; else window.setTimeout(hang, 500);
  };
  hang();
}

/** The plate's and the toasts' look. */
export const PLATE_CSS = /* css */ `
/* ---- the score plate: top left */
.score { position: absolute; left: calc(0.75rem + var(--sl)); top: calc(0.75rem + var(--st));
  --pl-me: #ffb23f; --pl-them: #8eeee2; --pl-face: #171c23; --pl-k: 0.55rem;
  filter: drop-shadow(0 0.3rem 0.5rem rgba(0, 0, 0, 0.55)) drop-shadow(0 0 1px rgba(0, 0, 0, 0.9)); }
.score.plate { background: none; border: 0; border-radius: 0; box-shadow: none; padding: 2px; }
/* the brass rim: a chamfered plate behind the face, lit from above */
.score::before { content: ""; position: absolute; inset: 0;
  clip-path: polygon(var(--pl-k) 0, calc(100% - var(--pl-k)) 0, 100% var(--pl-k), 100% calc(100% - var(--pl-k)), calc(100% - var(--pl-k)) 100%, var(--pl-k) 100%, 0 calc(100% - var(--pl-k)), 0 var(--pl-k));
  background: linear-gradient(180deg, #f6e0a6 0%, #c79a4c 22%, #8a6428 55%, #b98c42 80%, #e8c983 100%); }
.pl-face { position: relative; padding: 0.5rem 0.7rem 0.4rem;
  clip-path: polygon(calc(var(--pl-k) - 1px) 0, calc(100% - var(--pl-k) + 1px) 0, 100% calc(var(--pl-k) - 1px), 100% calc(100% - var(--pl-k) + 1px), calc(100% - var(--pl-k) + 1px) 100%, calc(var(--pl-k) - 1px) 100%, 0 calc(100% - var(--pl-k) + 1px), 0 calc(var(--pl-k) - 1px));
  background:
    radial-gradient(circle at 0.55rem 0.55rem, #d9b56a 0 0.12rem, #5a4318 0.13rem 0.17rem, transparent 0.18rem),
    radial-gradient(circle at calc(100% - 0.55rem) 0.55rem, #d9b56a 0 0.12rem, #5a4318 0.13rem 0.17rem, transparent 0.18rem),
    repeating-linear-gradient(0deg, rgba(255, 255, 255, 0.018) 0 1px, transparent 1px 3px),
    linear-gradient(180deg, #252c36 0%, var(--pl-face) 45%, #12161c 100%);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.22), inset 0 -1px 0 rgba(0, 0, 0, 0.6), inset 0 0 1.2rem rgba(0, 0, 0, 0.45); }
.pl-main { display: flex; align-items: center; gap: 0.45rem; }
.pl-side { display: flex; align-items: center; gap: 0.4rem; min-width: 0; }
.score.duel .pl-side.me { flex: none; } .score.duel .pl-side.them { flex: 1 1 auto; }
.score.duel .pl-face { width: 19.75rem; }
.score.solo .pl-face { width: 16.5rem; }

/* whose: an enamel chip, the label in stencil; the ball sits on the chip of whoever has it */
.pl-chip { position: relative; display: inline-flex; align-items: center; height: 1.75rem; padding: 0 0.5rem; border-radius: 0.2rem; min-width: 0;
  font-family: var(--stencil); font-weight: 700; font-size: 1.1rem; letter-spacing: 0.08em; text-transform: uppercase; line-height: 1;
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.45), inset 0 -2px 0 rgba(0, 0, 0, 0.28), 0 0 0 1px rgba(0, 0, 0, 0.7); }
.pl-chip .t { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding-top: 0.12em; }
.pl-chip.me { flex: none; background: linear-gradient(#ffb070, #ff8c3a); color: #140902; }
.pl-chip.them { background: linear-gradient(#8ff0e3, #3fc4b4); color: #04201c; max-width: 7.4rem; }
.pl-ball { flex: none; width: 1.1rem; height: 1.1rem; display: none; filter: drop-shadow(0 1px 1px rgba(0,0,0,0.6)); }
.pl-chip.me .pl-ball { margin: 0 0.3rem 0 -0.15rem; } .pl-chip.them .pl-ball { margin: 0 -0.15rem 0 0.3rem; }
.pl-side.has .pl-ball { display: block; }
/* (a chip is as wide with the ball as without, its word centred, so nothing moves when the ball changes hands) */
.score.duel .pl-chip { justify-content: center; min-width: 4.2rem; }
.score.duel .pl-chip.them { flex: 0 1 auto; }

/* the figures: a sunk window, each figure in a cell of its own (fixed width: nothing shifts as they change) */
.pl-win { flex: none; display: inline-flex; gap: 2px; padding: 3px; border-radius: 0.25rem; background: #06080b;
  box-shadow: inset 0 2px 4px rgba(0, 0, 0, 0.9), inset 0 0 0 1px rgba(0, 0, 0, 0.8), 0 1px 0 rgba(255, 255, 255, 0.12); }
.pl-d { position: relative; display: block; width: 1.55rem; height: 2.85rem; overflow: hidden; border-radius: 2px;
  background: linear-gradient(180deg, #161b22 0%, #0d1015 49%, #050608 50%, #0d1015 51%, #12161c 100%); }
.pl-d i { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; font-style: normal;
  font-family: var(--stencil); font-weight: 700; font-size: 2.6rem; line-height: 1; padding-top: 0.08em; font-variant-numeric: tabular-nums; }
.pl-win.me .pl-d i { color: var(--pl-me); text-shadow: 0 0 0.5rem rgba(255, 160, 50, 0.35); }
.pl-win.them .pl-d i { color: var(--pl-them); text-shadow: 0 0 0.5rem rgba(110, 230, 215, 0.3); }
/* a figure that changes rolls down into its cell, bright, and settles */
.pl-d.roll .o { animation: pl-out 0.34s cubic-bezier(0.5, 0, 0.75, 0) both; }
.pl-d.roll .n { animation: pl-in 0.4s cubic-bezier(0.2, 0.9, 0.3, 1.15) both; }
.pl-win.lit { animation: pl-lit 0.45s ease-out; }
@keyframes pl-out { to { transform: translateY(70%); opacity: 0; } }
@keyframes pl-in { from { transform: translateY(-80%); opacity: 0; color: #fff6e0; } 55% { color: #fff6e0; } }
@keyframes pl-lit { 0%, 30% { background: #1e1a10; } }
.pl-colon { flex: none; display: inline-flex; flex-direction: column; gap: 0.5rem; padding: 0 0.1rem; }
.pl-colon i { display: block; width: 0.32rem; height: 0.32rem; background: #d8cfbd; border-radius: 1px; box-shadow: 0 1px 0 #000; }

/* alone: the emblem, you, your figures, of how many */
.pl-emblem { width: 2.6rem; height: 2.6rem; flex: none; }
.pl-of { font-family: var(--stencil); font-weight: 700; font-size: 1.05rem; letter-spacing: 0.08em; text-transform: uppercase; color: #e9e1d2; padding-top: 0.25rem; }
.pl-of b { font-size: 1.45rem; color: #f6efe2; }

/* how far: a segment a basket */
.pl-bars { display: flex; gap: 0.9rem; margin-top: 0.4rem; }
.pl-bar { flex: 1; display: flex; gap: 3px; height: 0.5rem; }
.pl-bar.them { flex-direction: row-reverse; }
.pl-bar i { flex: 1; position: relative; background: #2b323c; border-radius: 1px; box-shadow: inset 0 1px 2px rgba(0, 0, 0, 0.8), 0 1px 0 rgba(255, 255, 255, 0.08); overflow: hidden; }
.pl-bar i b { position: absolute; top: 0; bottom: 0; left: 0; }
.pl-bar.them i b { left: auto; right: 0; }
.pl-bar.me i b { background: linear-gradient(#ffd08a, #ff9a2e); }
.pl-bar.them i b { background: linear-gradient(#c4fff6, #4fd8c8); }
.pl-bar i.full b { box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.5); }

/* the foot line: first to, game point, who leads or what the possession is doing */
.pl-foot { display: flex; justify-content: space-between; align-items: center; gap: 0.6rem; margin-top: 0.4rem; padding-top: 0.3rem;
  border-top: 1px solid rgba(0, 0, 0, 0.55); box-shadow: 0 -1px 0 rgba(255, 255, 255, 0.06);
  font-family: var(--stencil); font-weight: 700; font-size: 0.9rem; letter-spacing: 0.1em; text-transform: uppercase; line-height: 1.15; color: #e9e1d2; white-space: nowrap; }
.pl-foot b { color: #fff6e6; }
.pl-to { display: inline-flex; align-items: center; gap: 0.4rem; }
.pl-to::before { content: ""; width: 1.3rem; height: 0.45rem; background: var(--hazard-stripes); border-radius: 1px; box-shadow: 0 0 0 1px rgba(0,0,0,0.6); }
.pl-right { display: inline-flex; min-width: 0; overflow: hidden; line-height: 1.25; }
.pl-who { overflow: hidden; text-overflow: ellipsis; max-width: 6rem; color: var(--pl-them); }
.pl-gp { color: #1a1403; background: var(--hazard); padding: 0.12rem 0.4rem 0.04rem; border-radius: 2px; box-shadow: inset 0 1px 0 rgba(255,255,255,0.5); }
.pl-phase { color: var(--pl-them); }
.score.solo .pl-phase { color: var(--pl-me); }

/* free play: the same plate, no scores; held to the scoreboard's height so the corner does not jump */
.score.free .pl-face { height: 6.92rem; display: flex; flex-direction: column; }
.score.free .pl-main { flex: 1; gap: 0.7rem; }
.pl-free { display: flex; flex-direction: column; gap: 0.2rem; min-width: 0; }
.pl-title { font-family: var(--stencil); font-weight: 700; font-size: 2rem; line-height: 1; letter-spacing: 0.1em; text-transform: uppercase; color: #f6efe2;
  padding-top: 0.1em; text-shadow: 0 1px 0 #000; }
.pl-sub { font-family: var(--stencil); font-weight: 700; font-size: 0.9rem; letter-spacing: 0.1em; text-transform: uppercase; color: #e9e1d2; white-space: nowrap; }
.pl-rule { height: 0.5rem; margin-top: 0.4rem; }
.score.free .pl-foot { margin-top: 0; }
.score.free .pl-to { white-space: nowrap; overflow: hidden; line-height: 1.3; gap: 0; }
.score.free .pl-to::before { margin-right: 0.4rem; }
.score.free .pl-to .pl-who { color: var(--pl-them); max-width: 7rem; display: inline-block; vertical-align: bottom; margin: 0 0.35em; }
/* turning between free play and a game: the parts rise in one after another, and a light runs over the plate once */
.pl-face.swap .pl-main, .pl-face.swap .pl-bars, .pl-face.swap .pl-rule, .pl-face.swap .pl-foot { animation: pl-rise 0.38s cubic-bezier(0.2, 0.8, 0.3, 1) both; }
.pl-face.swap .pl-bars, .pl-face.swap .pl-rule { animation-delay: 0.06s; }
.pl-face.swap .pl-foot { animation-delay: 0.12s; }
.pl-face.swap::after { content: ""; position: absolute; inset: 0; pointer-events: none;
  background: linear-gradient(105deg, transparent 35%, rgba(255, 236, 190, 0.16) 47%, rgba(255, 236, 190, 0.28) 50%, rgba(255, 236, 190, 0.16) 53%, transparent 65%);
  animation: pl-sheen 0.5s ease-out both; }
@keyframes pl-rise { from { opacity: 0; transform: translateY(0.45rem); } }
@keyframes pl-sheen { from { transform: translateX(-100%); } to { transform: translateX(100%); opacity: 0.4; } }

/* ---- what just happened: toasts under the plate, the same plate in small */
.toasts { position: absolute; left: calc(0.75rem + var(--sl)); top: calc(8.4rem + var(--st)); display: flex; flex-direction: column; gap: 0.3rem; align-items: flex-start; }
.pl-toast { display: flex; align-items: center; gap: 0.5rem; height: 2.1rem; padding: 0 0.75rem 0 0.6rem; max-width: 19rem;
  clip-path: polygon(0.4rem 0, 100% 0, 100% calc(100% - 0.4rem), calc(100% - 0.4rem) 100%, 0 100%, 0 0.4rem);
  background: linear-gradient(180deg, #262d37, #14181e); border-left: 0.3rem solid var(--pl-c);
  box-shadow: inset 0 1px 0 rgba(255, 255, 255, 0.2), inset 0 -1px 0 rgba(0, 0, 0, 0.6);
  font-family: var(--stencil); font-weight: 700; text-transform: uppercase; letter-spacing: 0.1em; line-height: 1; white-space: nowrap;
  animation: pl-drop 0.22s cubic-bezier(0.2, 0.9, 0.3, 1.1); transition: opacity 0.45s ease, transform 0.45s ease; }
.pl-toast.me { --pl-c: #ffb23f; } .pl-toast.them { --pl-c: #8eeee2; }
.pl-toast .pts { font-size: 1.5rem; color: var(--pl-c); font-variant-numeric: tabular-nums; padding-top: 0.1em; }
.pl-toast .who { font-size: 0.95rem; color: #04201c; background: #8eeee2; padding: 0.2rem 0.3rem 0.1rem; border-radius: 2px; max-width: 6rem; overflow: hidden; text-overflow: ellipsis; }
.pl-toast .how { font-size: 1rem; color: #f3ecdf; padding-top: 0.12em; }
.pl-toast.gone { opacity: 0; transform: translateX(-0.6rem); }
@keyframes pl-drop { from { opacity: 0; transform: translateY(-0.5rem); } }
@media (prefers-reduced-motion: reduce) { .score *, .pl-toast { animation: none !important; transition-duration: 0.01s !important; } }

/* phones: the same plate, tighter (the figures still the loudest thing on it) */
@media (max-width: 520px), (max-height: 460px) {
  .score { --pl-k: 0.4rem; left: calc(0.5rem + var(--sl)); top: calc(0.5rem + var(--st)); }
  .pl-face { padding: 0.28rem 0.35rem 0.22rem; }
  .score.duel .pl-face { width: 12.9rem; } .score.solo .pl-face { width: 11.2rem; }
  .pl-main { gap: 0.2rem; } .pl-side { gap: 0.2rem; }
  .pl-chip { height: 1.25rem; padding: 0 0.22rem; font-size: 0.8rem; letter-spacing: 0.04em; }
  .score.duel .pl-chip { min-width: 2.7rem; }
  .pl-chip.them { max-width: 4rem; }
  .pl-ball { width: 0.8rem; height: 0.8rem; }
  .pl-chip.me .pl-ball { margin: 0 0.12rem 0 -0.05rem; } .pl-chip.them .pl-ball { margin: 0 -0.05rem 0 0.12rem; }
  .pl-win { padding: 2px; gap: 1px; }
  .pl-d { width: 1.1rem; height: 1.75rem; } .pl-d i { font-size: 1.75rem; }
  .pl-colon { gap: 0.3rem; padding: 0; } .pl-colon i { width: 0.2rem; height: 0.2rem; }
  .pl-emblem { width: 1.75rem; height: 1.75rem; }
  .pl-of { font-size: 0.85rem; } .pl-of b { font-size: 1.1rem; }
  .pl-bars { margin-top: 0.2rem; gap: 0.5rem; } .pl-bar { height: 0.35rem; gap: 2px; }
  .pl-foot { margin-top: 0.18rem; padding-top: 0.14rem; font-size: 0.8rem; letter-spacing: 0.05em; line-height: 1; gap: 0.3rem; }
  .pl-gp { padding: 0.08rem 0.3rem 0; }
  .pl-to::before { width: 0.9rem; height: 0.35rem; }
  .pl-who { max-width: 3.5rem; }
  .score.free .pl-face { height: 4.45rem; } .score.free .pl-main { gap: 0.4rem; }
  .pl-title { font-size: 1.35rem; } .pl-sub { font-size: 0.8rem; letter-spacing: 0.05em; } .pl-rule { height: 0.2rem; margin-top: 0.15rem; }
  .score.free .pl-to .pl-who { max-width: 3.6rem; }
  .toasts { left: calc(0.5rem + var(--sl)); top: calc(5.5rem + var(--st)); gap: 0.2rem; }
  .pl-toast { height: 1.7rem; gap: 0.35rem; } .pl-toast .pts { font-size: 1.2rem; } .pl-toast .how, .pl-toast .who { font-size: 0.85rem; }
}
`;
