// The title, over the hall itself (the slow camera is cinema.ts): the logo high in the middle, and under it one thing to
// do, PLAY, with the controls and the settings quietly beside. Any key or a tap begins (and so lets the browser start
// the sound). A key that moves him moves him at once; any other only begins, so the first press is never a wasted shot.
// Controls and Settings open the pause menu's own pages; leaving them comes back here.
import { Input } from '../core/input';
import { Sound } from '../core/sound';
import { Gate } from '../show/gate';
import { fallback, title } from './brand';
import { Cinema } from './cinema';
import { UI } from './state';

const MOVES = new Set(['KeyW', 'KeyA', 'KeyS', 'KeyD', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight']);
let card: HTMLElement;

export const Start = {
  /** told once play begins */
  onGo: (): void => {},
  /** Controls or Settings was chosen: open that page (and come back to `from` after) */
  onPage: (_page: 'controls' | 'settings', _from: HTMLElement): void => {},
  /** a page opened from here is up: keys belong to it */
  busy: (): boolean => false,

  init(into: HTMLElement): void {
    card = document.createElement('div');
    card.className = 'start';
    card.setAttribute('role', 'dialog');
    card.setAttribute('aria-modal', 'true');
    card.setAttribute('aria-labelledby', 'ui-title');
    card.setAttribute('aria-describedby', 'ui-title-how');
    card.innerHTML = `
      <div class="t-shade" aria-hidden="true"></div>
      <div class="t-top">
        ${title('ui-title', 't-logo')}
      </div>
      <div class="t-foot">
        <button type="button" class="play"><span class="lbl">Play</span></button>
        <p class="hint-line" id="ui-title-how">${UI.touch
          ? '<span class="blink">Tap to play</span>'
          : '<span class="blink">Press any key</span> or click to play · Esc pauses'}</p>
        <div class="t-more">
          <button type="button" class="t-btn" data-page="controls" aria-haspopup="dialog"><span class="lbl">Controls</span></button>
          <button type="button" class="t-btn" data-page="settings" aria-haspopup="dialog"><span class="lbl">Settings</span></button>
          ${Gate.button('t-btn', 'data-show aria-haspopup="dialog"')}
        </div>
      </div>`;
    into.appendChild(card);
    fallback(card);
    Input.off = true;
    // (the entrance: the logo settles, then what can be done fades up; at once with reduced motion)
    requestAnimationFrame(() => card.classList.add('in'));
    card.querySelector<HTMLElement>('.play')!.focus({ preventScroll: true });

    const more = (t: EventTarget | null): HTMLElement | null => (t as HTMLElement | null)?.closest?.<HTMLElement>('.t-btn') ?? null;
    card.querySelector<HTMLElement>('[data-show]')?.addEventListener('click', (e) => { e.stopPropagation(); Sound.ui('confirm'); Gate.open('title'); });
    card.querySelectorAll<HTMLElement>('.t-btn[data-page]').forEach((b) => b.addEventListener('click', (e) => {
      e.stopPropagation();
      Sound.ui('confirm');
      this.onPage(b.dataset.page as 'controls' | 'settings', b);
    }));

    const go = (e: Event): void => {
      if (UI.started || this.busy() || Gate.on) return;
      if (e instanceof KeyboardEvent) {
        if (['Tab', 'Shift', 'Control', 'Alt', 'Meta', 'CapsLock'].includes(e.key) || e.metaKey || e.ctrlKey || e.altKey) return;
        // (Enter or Space on Controls or Settings is that button's, not the knock on the door)
        if (more(e.target) && (e.key === 'Enter' || e.key === ' ')) return;
        // a step goes straight to the game; anything else (a shot, a jump) is only the knock on the door
        if (MOVES.has(e.code)) Input.off = false; else { e.preventDefault(); window.setTimeout(() => { Input.off = false; }, 0); }
      } else {
        if (more(e.target)) return;
        window.setTimeout(() => { Input.off = false; }, 0);
      }
      UI.started = true;
      card.classList.add('gone');
      (document.activeElement as HTMLElement | null)?.blur?.();
      window.setTimeout(() => card.remove(), UI.calm ? 0 : 700);
      window.removeEventListener('keydown', go, true);
      Cinema.go();
      this.onGo();
    };
    window.addEventListener('keydown', go, true);
    card.addEventListener('pointerdown', go);
  },
};
