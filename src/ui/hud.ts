import { CAST } from '../cast';
import { Input } from '../core/input';
import { Game } from '../game/game';
import { LADDER } from '../game/ladder';
import { Match } from '../game/match';
import { Ball } from '../play/ball';
import { cap, type Row } from './controls';
import { Plate } from './plate';
import { UI } from './state';

const LEARNT = 3;
const HINTS: Record<string, Row> = {
  dunk: { caps: ['Space'], what: 'Dunk' },
  layup: { caps: ['Space'], what: 'Lay-up' },
  move: { caps: ['W A S D'], what: 'Move' },
  sprint: { caps: ['Shift'], what: 'Sprint' },
  hands: { caps: ['Z', 'C'], join: '/', what: 'Crossover' },
  back: { caps: ['X'], what: 'Step back' },
  pump: { caps: ['R'], what: 'Pump fake' },
  look: { caps: ['Drag'], what: 'Look around' },
};
const TEACH: Record<string, string> = { shoot: 'shoot', dunk: 'rim', layup: 'rim', cross: 'hands', hesi: 'hands', spin: 'hands', back: 'back', pump: 'pump' };

let root: HTMLElement;
const el = {} as Record<'score' | 'toasts' | 'banner' | 'hints' | 'live' | 'menu', HTMLElement>;
let shown = '', bannerT = 0, lastAct = '', shotAct = '', moveT = 0, sprintWas = false, turnWas = 99;

function esc(s: string): string { return s.replace(/[&<>"]/g, (c) => `&#${c.charCodeAt(0)};`); }

export const Hud = {
  onMenu: (_byKeys: boolean): void => {},

  init(into: HTMLElement): void {
    root = document.createElement('div');
    root.className = 'hud';
    root.innerHTML = `
      <section class="score plate" aria-label="Score"></section>
      <div class="toasts" aria-hidden="true"></div>
      <div class="banner plate" aria-hidden="true"></div>
      <div class="hints" aria-hidden="true"></div>
      <div class="ui-quiet" role="status" aria-live="polite" aria-atomic="true"></div>
      <button type="button" class="menu-btn plate" aria-keyshortcuts="Escape P" aria-haspopup="dialog">
        <span class="bars" aria-hidden="true"><i></i><i></i></span><span class="label lbl">Menu</span>${cap('Esc')}
      </button>`;
    into.appendChild(root);
    el.score = root.querySelector('.score')!; el.toasts = root.querySelector('.toasts')!;
    el.banner = root.querySelector('.banner')!; el.hints = root.querySelector('.hints')!; el.live = root.querySelector('[role=status]')!;
    el.menu = root.querySelector('.menu-btn')!;
    el.menu.querySelector('.cap')!.setAttribute('aria-hidden', 'true');
    el.menu.setAttribute('aria-label', 'Pause menu');
    el.menu.addEventListener('click', (e) => this.onMenu(e.detail === 0));

    const shot = Game.hero.onShot;
    Game.hero.onShot = (worth) => { shot(worth); shotAct = Game.hero.act; };
    const through = Ball.onThrough;
    Ball.onThrough = (clean) => {
      const before = [...Match.score];
      through(clean);
      const side = Match.score[0] > before[0] ? 0 : Match.score[1] > before[1] ? 1 : -1;
      if (side === -1) return;
      this.scored(side, Match.score[side] - before[side], clean);
      if (Match.winner() >= 0) this.won(Match.winner() as 0 | 1, [...Match.score] as [number, number]);
    };
    this.drawScore();
  },

  stand: null as string | null,
  rival(): string | null {
    if (this.stand) return this.stand;
    const r = LADDER[Game.rung]?.rival;
    if (r) return CAST[r]?.name ?? r;
    if (!Match.rival) return null;
    const who = Game.rival?.body.who;
    return who && who !== Game.hero?.body.who ? who.name : 'Rival';
  },

  drawScore(): void {
    Plate.draw(el.score, this.rival());
  },

  scored(side: 0 | 1, worth: number, clean: boolean): void {
    this.drawScore();
    const how = side === 0 && shotAct === 'dunk' ? 'Dunk' : side === 0 && shotAct === 'layup' ? 'Lay-up' : clean ? 'Swish' : worth === 3 ? 'From deep' : 'Bucket';
    Plate.toast(el.toasts, side, worth, how, this.rival());
    const rival = this.rival();
    this.say(side === 0
      ? `${how}, ${worth} points. You have ${Match.score[0]} of ${Match.to}${rival ? `, ${rival} ${Match.score[1]}` : ''}.`
      : `${rival ?? 'Rival'} scores ${worth}. ${rival ?? 'Rival'} ${Match.score[1]}, you ${Match.score[0]}.`);
  },

  won(side: 0 | 1, score: [number, number]): void {
    el.toasts.innerHTML = '';
    const rival = this.rival();
    const head = side === 0 ? (rival ? 'You win' : 'Match won') : `${esc(rival ?? 'Rival')} wins`;
    const line = rival ? `${score[0]} – ${score[1]}` : `${score[0]} points · first to ${Match.to}`;
    el.banner.innerHTML = `<div class="big">${head}</div><div class="small">${line} · new game</div>`;
    el.banner.classList.add('on');
    bannerT = 4;
    this.say(rival ? `${head}, ${score[side]} to ${score[1 - side]}. A new game begins.` : `${head} with ${score[0]} points. A new game begins.`);
  },

  say(text: string): void { el.live.textContent = ''; window.setTimeout(() => { el.live.textContent = text; }, 60); },

  reset(): void {
    el.toasts.innerHTML = ''; el.banner.classList.remove('on'); bannerT = 0;
    this.drawScore();
  },

  frame(dt: number): void {
    this.drawScore();
    if (bannerT > 0 && (bannerT -= dt) <= 0) el.banner.classList.remove('on');
    this.learn(dt);
    this.drawHints();
  },

  learn(dt: number): void {
    const h = Game.hero, used = UI.prefs.used;
    let changed = false;
    const bump = (k: string): void => { used[k] = (used[k] ?? 0) + 1; changed = true; };
    if (h.act !== lastAct && TEACH[h.act]) bump(TEACH[h.act]);
    lastAct = h.act;
    const moving = Math.hypot(h.vel.x, h.vel.z) > 1;
    if (moving && (moveT += dt) > 1.2) { moveT = 0; bump('move'); }
    const sprinting = !!Input.keys.sprint && moving;
    if (sprinting && !sprintWas) bump('sprint');
    sprintWas = sprinting;
    if (Input.sinceTurn === 0 && turnWas > 0.5) bump('look');
    turnWas = Input.sinceTurn;
    if (changed) UI.save();
  },

  drawHints(): void {
    const want: string[] = [];
    if (UI.prefs.hints && !UI.touch) {
      const h = Game.hero, used = UI.prefs.used, fresh = (k: string): boolean => (used[k] ?? 0) < LEARNT;
      const d = h.toRim(), front = h.pos.z > -0.3;
      if (h.has) {
        if (fresh('rim') && front && d < 6) want.push(d < 3.5 ? 'dunk' : 'layup');
      }
      if (fresh('move')) want.push('move');
      if (fresh('sprint') && Math.hypot(h.vel.x, h.vel.z) > 1) want.push('sprint');
      if (h.has && (used.shoot ?? 0) >= 1) { const m = ['hands', 'back', 'pump'].find(fresh); if (m) want.push(m); }
      if (fresh('look') && (used.move ?? 0) >= 2) want.push('look');
    }
    const key = want.slice(0, 3).join(',');
    if (key === shown) return;
    shown = key;
    el.hints.innerHTML = want.slice(0, 3).map((k) => {
      const row = HINTS[k];
      return `<div class="hint plate">${row.caps.map(cap).join(row.join ? `<span class="or">${row.join}</span>` : '')}<span>${row.what}</span></div>`;
    }).join('');
  },
};
