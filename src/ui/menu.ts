import { Input } from '../core/input';
import { Sound } from '../core/sound';
import { Game } from '../game/game';
import { Gate } from '../show/gate';
import { LADDER } from '../game/ladder';
import { Match } from '../game/match';
import { level } from '../levels';
import { Ball } from '../play/ball';
import { Eye } from '../play/eye';
import { KEYBOARD, TOUCH, caps, type Group } from './controls';
import { badge, fallback } from './brand';
import { Hud } from './hud';
import { Shot } from './shot';
import { UI, type Prefs } from './state';

type Page = 'main' | 'controls' | 'settings';

let dlg: HTMLDialogElement;
let page: Page = 'main';
let before: HTMLElement | null = null, opener: HTMLElement | null = null;
let solo = false;

function table(groups: Group[]): string {
  return `<div class="cols">${groups.map((g) => `<div><h3>${g.title}</h3><table class="keys"><tbody>${g.rows.map((r) =>
    `<tr><th scope="row">${caps(r)}</th><td><b>${r.what}</b>${r.more ? `<span>${r.more}</span>` : ''}</td></tr>`).join('')}</tbody></table></div>`).join('')}</div>`;
}
function toggle(k: keyof Prefs, name: string, note: string): string {
  return `<div class="set"><label for="ui-${k}">${name}<span class="note">${note}</span></label><input type="checkbox" class="switch" id="ui-${k}" data-pref="${k}"></div>`;
}

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

export const Menu = {
  get open(): boolean { return dlg?.open ?? false; },

  init(into: HTMLElement): void {
    dlg = document.createElement('dialog');
    dlg.className = 'menu';
    dlg.setAttribute('role', 'dialog');
    dlg.setAttribute('aria-modal', 'true');
    dlg.innerHTML = `
      <div class="scrim" data-do="resume"></div>
      <div class="sheet">
        <div class="stripe" aria-hidden="true"></div>
        <section class="page" data-page="main">
          ${badge()}
          <h2 id="ui-h-main" tabindex="-1">Paused</h2>
          <p class="sub" data-where></p>
          <div class="stack">
            <button type="button" class="btn go" data-do="resume"><span class="lbl">Resume</span> <span class="k" aria-hidden="true">Esc</span></button>
            <button type="button" class="btn" data-do="controls" aria-haspopup="true"><span class="lbl">Controls</span></button>
            <button type="button" class="btn" data-do="settings" aria-haspopup="true"><span class="lbl">Settings</span></button>
            <button type="button" class="btn" data-do="restart"><span class="lbl">Restart match</span></button>
            ${Gate.button('btn', 'data-do="show" aria-haspopup="dialog"')}
          </div>
        </section>
        <section class="page" data-page="controls" hidden>
          <h2 id="ui-h-controls" tabindex="-1">Controls</h2>
          <div class="tabs" role="tablist" aria-label="Control scheme">
            <button type="button" role="tab" id="ui-t-keys" aria-controls="ui-p-keys" data-tab="keys">Keyboard and mouse</button>
            <button type="button" role="tab" id="ui-t-touch" aria-controls="ui-p-touch" data-tab="touch">Touch</button>
          </div>
          <div role="tabpanel" id="ui-p-keys" aria-labelledby="ui-t-keys">${table(KEYBOARD)}</div>
          <div role="tabpanel" id="ui-p-touch" aria-labelledby="ui-t-touch" hidden>${table(TOUCH)}</div>
          <button type="button" class="btn back" data-do="main"><span class="lbl">Back</span></button>
        </section>
        <section class="page" data-page="settings" hidden>
          <h2 id="ui-h-settings" tabindex="-1">Settings</h2>
          <div class="set"><label for="ui-volume">Volume</label>
            <span><input type="range" id="ui-volume" min="0" max="100" step="5" data-pref="volume"> <output for="ui-volume"></output></span></div>
          <div class="set"><label for="ui-music">Music</label>
            <span><input type="range" id="ui-music" min="0" max="100" step="5" data-pref="music"> <output for="ui-music"></output></span></div>
          <div class="set"><label for="ui-fx">Effects</label>
            <span><input type="range" id="ui-fx" min="0" max="100" step="5" data-pref="fx"> <output for="ui-fx"></output></span></div>
          ${toggle('mute', 'Mute', 'no sound at all')}
          ${toggle('hints', 'Control hints', 'key caps for what can be done now; turning them on again shows them afresh')}
          ${toggle('calm', 'Reduced motion', 'no flashes, shakes or sliding; follows your system until changed')}
          <div class="set" role="radiogroup" aria-labelledby="ui-size-name"><span class="name" id="ui-size-name">Text size</span>
            <span class="seg"><label><input type="radio" name="ui-size" value="normal">Normal</label><label><input type="radio" name="ui-size" value="large">Large</label></span></div>
          <button type="button" class="btn back" data-do="main"><span class="lbl">Back</span></button>
        </section>
      </div>`;
    into.appendChild(dlg);
    fallback(dlg);

    dlg.addEventListener('click', (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-do], [data-tab]');
      if (!b) return;
      if (b.dataset.tab) { this.tab(b.dataset.tab as 'keys' | 'touch', true); return; }
      const d = b.dataset.do!;
      Sound.ui(d === 'resume' || d === 'main' ? 'back' : 'confirm');
      if (d === 'resume') this.close();
      else if (d === 'show') { this.close(); Gate.open('menu'); }
      else if (d === 'restart') { this.restart(); this.close(); }
      else if (d === 'main' && solo) this.close();
      else this.show(d as Page, b);
    });
    dlg.addEventListener('keydown', (e) => this.key(e));
    dlg.addEventListener('cancel', (e) => { e.preventDefault(); });

    dlg.querySelectorAll<HTMLInputElement>('[data-pref]').forEach((i) => i.addEventListener('input', () => {
      const k = i.dataset.pref as keyof Prefs;
      if (k === 'volume' || k === 'music' || k === 'fx') UI.set(k, Number(i.value) / 100);
      else if (k === 'hints') { if (i.checked) UI.prefs.used = {}; UI.set('hints', i.checked); }
      else UI.set(k, i.checked as never);
    }));
    dlg.querySelectorAll<HTMLInputElement>('input[name="ui-size"]').forEach((i) => i.addEventListener('change', () => UI.set('big', i.value === 'large')));
    UI.hear(() => this.sync());
    this.tab(UI.touch ? 'touch' : 'keys', false);
  },

  sync(): void {
    const p = UI.prefs, q = (id: string): HTMLInputElement => dlg.querySelector<HTMLInputElement>(`#ui-${id}`)!;
    for (const k of ['volume', 'music', 'fx'] as const) {
      q(k).value = String(Math.round(p[k] * 100));
      dlg.querySelector(`output[for="ui-${k}"]`)!.textContent = `${Math.round(p[k] * 100)}%`;
    }
    q('mute').checked = p.mute; q('hints').checked = p.hints; q('calm').checked = UI.calm;
    dlg.querySelectorAll<HTMLInputElement>('input[name="ui-size"]').forEach((i) => { i.checked = (i.value === 'large') === p.big; });
  },

  show(to: Page = 'main', from: HTMLElement | null = null, keep = true, alone = false): void {
    if (Gate.on) return;
    if (!dlg.open) {
      solo = alone;
      before = keep && document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? document.activeElement : null;
      if (alone && from) before = from;
      Shot.cancel();
      UI.paused = true; Input.off = true; Input.release();
      if (!alone) Sound.ui('pause');
      dlg.showModal();
    }
    if (to !== 'main') opener = from;
    const back = page !== 'main' && to === 'main' ? opener : null;
    page = to;
    dlg.querySelectorAll<HTMLElement>('.page').forEach((p) => { p.hidden = p.dataset.page !== to; });
    dlg.setAttribute('aria-labelledby', `ui-h-${to}`);
    dlg.querySelector('.sheet')!.classList.toggle('wide', to === 'controls');
    if (to === 'main') {
      dlg.querySelector<HTMLButtonElement>('[data-do="show"]')!.disabled = !Gate.can();
      let where = '';
      try { where = level(LADDER[Game.rung].level).name; } catch {  }
      dlg.querySelector('[data-where]')!.textContent = `${where} · You ${Match.score[0]}${Hud.rival() ? ` – ${Match.score[1]} ${Hud.rival()}` : ` of ${Match.to}`}`;
      (back ?? dlg.querySelector<HTMLElement>('.btn[data-do="resume"]')!).focus();
    } else {
      dlg.querySelector<HTMLElement>(`#ui-h-${to}`)!.focus();
    }
  },

  close(): void {
    if (!dlg.open) return;
    dlg.close();
    page = 'main'; solo = false;
    UI.paused = false; Input.off = !UI.started;
    if (before?.isConnected) before.focus({ preventScroll: true });
    else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    before = null;
  },

  tab(which: 'keys' | 'touch', focus: boolean): void {
    for (const t of ['keys', 'touch'] as const) {
      const b = dlg.querySelector<HTMLElement>(`#ui-t-${t}`)!, on = t === which;
      b.setAttribute('aria-selected', String(on)); b.tabIndex = on ? 0 : -1;
      dlg.querySelector<HTMLElement>(`#ui-p-${t}`)!.hidden = !on;
      if (on && focus) b.focus();
    }
  },

  key(e: KeyboardEvent): void {
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      Sound.ui('back');
      if (page === 'main' || solo) this.close(); else this.show('main');
      return;
    }
    const t = (e.target as HTMLElement).dataset?.tab;
    if (t && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) { e.preventDefault(); Sound.ui('move'); this.tab(t === 'keys' ? 'touch' : 'keys', true); return; }
    if (e.key !== 'Tab') return;
    Sound.ui('move');
    const all = [...dlg.querySelectorAll<HTMLElement>(`.page[data-page="${page}"] :is(${FOCUSABLE})`)].filter((n) => n.offsetParent !== null && n.tabIndex >= 0);
    if (!all.length) return;
    const first = all[0], last = all[all.length - 1], at = document.activeElement;
    const inside = all.includes(at as HTMLElement);
    if (e.shiftKey && (at === first || !inside)) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && (at === last || !inside)) { e.preventDefault(); first.focus(); }
  },

  restart(): void {
    Match.start(Match.to);
    Game.hero.put(0, 7.4);
    Ball.spin.set(0, 0, 0);
    Eye.snap();
    Hud.reset();
    Hud.say(`New game. First to ${Match.to}.`);
  },
};
