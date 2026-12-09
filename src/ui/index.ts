import { HAND } from '../core/device';
import { Sound } from '../core/sound';
import { Post } from '../engine/post';
import { Game } from '../game/game';
import { Fx } from '../fx';
import { Cinema } from './cinema';
import { Hud } from './hud';
import { Menu } from './menu';
import { Shot } from './shot';
import { Start } from './start';
import { UI } from './state';
import { style } from './style';
import { Touch } from './touch';

export { UI } from './state';

const ask = new URLSearchParams(import.meta.env.DEV ? location.search : '');
const TITLE_GAP = 1000 / 30 - 2, TITLE_IDLE = 120_000;
let drawnAt = -1e9, touchedAt = performance.now(), resting = false;
for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart'] as const) addEventListener(ev, () => { touchedAt = performance.now(); }, { passive: true, capture: true });

export const Screens = {
  still: false,
  cinema: Cinema,
  hud: Hud,
  draw(now: number): boolean {
    if (UI.started) return true;
    const rest = document.hidden || now - touchedAt > TITLE_IDLE;
    if (rest !== resting) { resting = rest; document.querySelector('.start')?.classList.toggle('rest', rest); }
    if (rest || now - drawnAt < TITLE_GAP) return false;
    drawnAt = now;
    return true;
  },
  tick(dt: number): void { Cinema.frame(dt); Hud.frame(dt); Shot.frame(dt); },

  init(canvas: HTMLCanvasElement): void {
    style();
    UI.touch = ask.has('touch') ? ask.get('touch') !== '0' : HAND;
    const root = document.createElement('div');
    root.id = 'ui';
    root.className = UI.touch ? 'pre touchy' : 'pre';
    document.body.appendChild(root);

    UI.hear(() => {
      const p = UI.prefs, html = document.documentElement;
      html.classList.toggle('ui-big', p.big);
      html.classList.toggle('ui-calm', UI.calm);
      Sound.loud(p.mute ? 0 : p.volume); Sound.music(p.music); Sound.fx(p.fx);
      Fx.calm = UI.calm;
    });

    Hud.init(root);
    if (UI.touch) Touch.init(root, canvas);
    Menu.init(root);
    Hud.onMenu = (byKeys) => Menu.show('main', null, byKeys);
    Shot.init(root);

    window.addEventListener('keydown', (e) => {
      if (!UI.started || Menu.open || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape' || e.code === 'KeyP') { e.preventDefault(); e.stopPropagation(); Menu.show('main'); }
    }, true);
    Cinema.init();
    Start.onGo = () => window.setTimeout(() => root.classList.remove('pre'), UI.calm ? 0 : 650);
    Start.onPage = (page, from) => Menu.show(page, from, true, true);
    Start.busy = () => Menu.open;
    Start.init(root);

    const away = (): void => { if (UI.started && !Menu.open && ask.get('away') !== '0') Menu.show('main'); };
    window.addEventListener('blur', away);
    document.addEventListener('visibilitychange', () => { if (document.hidden) away(); });
    window.addEventListener('resize', () => { if (UI.paused) requestAnimationFrame(() => Post.render(Game.time)); });

    let last = performance.now();
    const loop = (now: number): void => {
      const dt = this.still ? 0 : Math.min((now - last) / 1000, 0.1);
      last = now;
      if (!UI.paused && !Game.busy) { if (!resting) Cinema.frame(dt); if (UI.started) { Hud.frame(dt); Shot.frame(dt); } }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  },
};
