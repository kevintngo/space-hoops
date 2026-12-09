import { Input } from '../core/input';
import { Sound } from '../core/sound';
import { Game } from '../game/game';
import { UI } from '../ui/state';

export type From = 'title' | 'menu';
type Heavy = typeof import('./index');

const ask = new URLSearchParams(location.search);
const MARK = `<svg class="fal-mark" viewBox="0 3.9 246.4 247.5" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="M158.829 3.91797C163.096 3.91804 166.516 7.40364 166.924 11.6709C170.562 49.7351 200.714 80.0269 238.601 83.6826C242.848 84.0924 246.318 87.5286 246.318 91.8154V163.49C246.318 167.777 242.848 171.213 238.601 171.623C200.714 175.279 170.562 205.571 166.924 243.635C166.516 247.902 163.096 251.389 158.829 251.389H87.4893C83.2222 251.389 79.8025 247.902 79.3945 243.635C75.7559 205.571 45.6037 175.279 7.7168 171.623C3.46947 171.213 1.99267e-05 167.777 0 163.49V91.8154C0.000164673 87.5287 3.46956 84.0926 7.7168 83.6826C45.6038 80.027 75.7559 49.7352 79.3945 11.6709C79.8025 7.40361 83.2223 3.91797 87.4893 3.91797H158.829ZM123.579 52.8896C82.6419 52.8897 49.4561 86.2685 49.4561 127.443C49.4561 168.618 82.6419 201.997 123.579 201.997C164.516 201.997 197.702 168.618 197.702 127.443C197.702 86.2685 164.516 52.8896 123.579 52.8896Z"/></svg>`;
const CSS = `
.show-entry .fal-mark { width: 1.05em; height: 1.05em; flex: none; margin-right: 0.45em; vertical-align: -0.15em; color: currentColor; }
.show-entry { display: inline-flex; align-items: center; }
.t-more .show-entry { white-space: nowrap; }
html.show-on #ui { display: none !important; }
@media (orientation: portrait) and (max-width: 760px) { .show-entry { display: none !important; } }
`;

let heavy: Promise<Heavy> | null = null;
let styled = false;

function load(): Promise<Heavy> { return (heavy ??= import('./index')); }

export const Gate = {
  on: false,
  mark: MARK,
  label: 'How it was made',

  style(): void {
    if (styled) return;
    styled = true;
    const s = document.createElement('style');
    s.textContent = CSS;
    document.head.appendChild(s);
  },

  button(cls: string, attr = ''): string {
    this.style();
    return `<button type="button" class="${cls} show-entry" ${attr}>${MARK}<span class="lbl">${this.label}</span></button>`;
  },

  /** every layer of the game's own interface (all of it lives under #ui) taken off the page, or given back */
  hush(on: boolean): void { this.style(); document.documentElement.classList.toggle('show-on', on); },

  can(): boolean {
    return !this.on && !Game.busy && Game.stage !== 'intro' && Game.stage !== 'challenge' && Game.stage !== 'show';
  },

  open(from: From, chapter?: string | null, step = 0): void {
    if (!this.can()) return;
    this.on = true;
    const was = { paused: UI.paused, off: Input.off };
    UI.paused = true; Input.off = true; Input.release();
    Sound.world(false);
    this.hush(true);
    void load().then((m) => m.Show.open(from, chapter ?? null, step, was)).catch((e) => {
      console.error('(the presentation could not open)', e);
      this.on = false;
      UI.paused = was.paused; Input.off = was.off;
      Sound.world(true);
      this.hush(false);
      Sound.ui('back');
    });
  },

  init(dev: Record<string, unknown>): void {
    this.style();
    if (import.meta.env.DEV) {
      Object.defineProperty(dev, 'show', { configurable: true, get: () => heavyNow });
      void load().then((m) => { heavyNow = m.Show; });
    }
    if (!ask.has('show')) return;
    const at = ask.get('show') || null;
    const go = (): void => {
      if (document.querySelector('.start') || UI.started) this.open(UI.started ? 'menu' : 'title', at);
      else window.setTimeout(go, 200);
    };
    window.setTimeout(go, 300);
  },
};

let heavyNow: unknown = null;
