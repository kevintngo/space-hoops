// The challenge, offered: in free play, with the player near the rival (and the rival on the ground), a plate low in
// the middle of the screen says so, with the key to press (F) or, on a touch screen, a button to tap. It is said once
// to a screen reader each time it comes up. Hidden at any other time (Game.offer is false outside free play).
import { Game } from '../game/game';
import { UI } from './state';

const CSS = /* css */ `
.chal { position: absolute; left: 50%; bottom: calc(5.5rem + var(--sb)); transform: translateX(-50%); display: flex; align-items: center;
  gap: 0.6rem; padding: 0.45rem 0.8rem 0.45rem 0.5rem; font-size: 1rem; color: var(--cream); white-space: nowrap;
  opacity: 0; visibility: hidden; transition: opacity 0.25s ease, visibility 0s linear 0.25s; }
.chal.on { opacity: 1; visibility: visible; transition: opacity 0.25s ease; }
.chal .what { font-family: var(--stencil); font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; font-size: 1.05rem; }
.chal .who { color: var(--amber); }
.chal button { display: none; pointer-events: auto; min-height: 2.75rem; min-width: 2.75rem; padding: 0 1rem; font: inherit;
  font-family: var(--stencil); font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; font-size: 1rem;
  color: #16181c; background: var(--amber); border: 2px solid var(--amber); border-radius: 1.4rem; cursor: pointer; }
.chal button:focus-visible { outline: 2px solid var(--cream); outline-offset: 2px; }
#ui.touchy .chal .cap { display: none; }
#ui.touchy .chal button { display: inline-flex; align-items: center; }
#ui.touchy .chal { bottom: auto; top: calc(5.5rem + var(--st)); }
#ui.pre .chal { visibility: hidden !important; }
`;

let box: HTMLElement | null = null, who: HTMLElement, said: HTMLElement, shown = false;

export const Challenge = {
  /** Put the plate up (hidden) inside the screens' root, and keep it to the game's offer. */
  init(): void {
    const root = document.getElementById('ui');
    if (!root || box) return;
    const st = document.createElement('style');
    st.id = 'ui-challenge'; st.textContent = CSS;
    document.head.appendChild(st);
    box = document.createElement('div');
    box.className = 'chal plate';
    box.innerHTML = `<span class="cap" aria-hidden="true">F</span><span class="what" aria-hidden="true">Challenge <span class="who">Rook</span></span>
      <button type="button" tabindex="-1">Challenge</button><span class="ui-quiet" role="status" aria-live="polite"></span>`;
    root.appendChild(box);
    who = box.querySelector<HTMLElement>('.who')!;
    said = box.querySelector<HTMLElement>('[role=status]')!;
    const btn = box.querySelector<HTMLButtonElement>('button')!;
    btn.addEventListener('click', (e) => { e.preventDefault(); void Game.challenge(); });
    btn.addEventListener('pointerdown', (e) => e.stopPropagation());
    const loop = (): void => { this.frame(); requestAnimationFrame(loop); };
    requestAnimationFrame(loop);
  },
  /** Show it while the challenge is on offer (and nothing is over the game). */
  frame(): void {
    if (!box) return;
    const on = Game.offer && UI.started && !UI.paused;
    if (on === shown) return;
    shown = on;
    box.classList.toggle('on', on);
    if (on) {
      const name = Game.rival?.body.who.name ?? 'the rival';
      who.textContent = name;
      box.querySelector('button')!.textContent = `Challenge ${name}`;
      said.textContent = UI.touch ? `${name} is here. Tap Challenge to play him, first to 11.` : `${name} is here. Press F to challenge him, first to 11.`;
    } else said.textContent = '';
  },
};
