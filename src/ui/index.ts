// Everything drawn over the picture: the title, the HUD, the pause menu, the touch controls. `Screens.init` puts them
// up once the court is ready; `UI` (state.ts) is what the rest of the game may read (UI.paused, UI.calm).
import { HAND } from '../core/device';
import { Sound } from '../core/sound';
import { Post } from '../engine/post';
import { Game } from '../game/game';
import { Fx } from '../fx';
import { Cinema } from './cinema';
import { keep } from './keep';
import { Hud } from './hud';
import { Menu } from './menu';
import { Shot } from './shot';
import { Start } from './start';
import { UI } from './state';
import { style } from './style';
import { Touch } from './touch';

export { UI } from './state';

const ask = new URLSearchParams(location.search);
/** the title, while nobody plays: drawn this often (ms between pictures), and not at all once left this long (ms) */
const TITLE_GAP = 1000 / 30 - 2, TITLE_IDLE = 120_000;
let drawnAt = -1e9, touchedAt = performance.now(), resting = false;
for (const ev of ['pointermove', 'pointerdown', 'keydown', 'wheel', 'touchstart'] as const) addEventListener(ev, () => { touchedAt = performance.now(); }, { passive: true, capture: true });

export const Screens = {
  /** the screens' own clock stands still (for pictures from the console: hoops.Screens.still = true) */
  still: false,
  /** the title's camera (for pictures: hoops.Screens.cinema.seek(s)) */
  cinema: Cinema,
  /** the HUD (for pictures) */
  hud: Hud,
  /** a review picture of the whole page, screens and all, at its own size (art/review/shots/<name>.jpg) */
  keep,
  /** Whether the game's picture should be drawn this frame (main.ts asks): always in play; on the title 30 times a second,
   *  and not at all while the page is hidden or nobody has touched it for two minutes (the last picture stays up). */
  draw(now: number): boolean {
    if (UI.started) return true;
    const rest = document.hidden || now - touchedAt > TITLE_IDLE;
    if (rest !== resting) { resting = rest; document.querySelector('.start')?.classList.toggle('rest', rest); }
    if (rest || now - drawnAt < TITLE_GAP) return false;
    drawnAt = now;
    return true;
  },
  /** Move the screens on by so long, by hand (for pictures, with the clock stood still). */
  tick(dt: number): void { Cinema.frame(dt); Hud.frame(dt); Shot.frame(dt); },

  init(canvas: HTMLCanvasElement): void {
    style();
    UI.touch = ask.has('touch') ? ask.get('touch') !== '0' : HAND;
    const root = document.createElement('div');
    root.id = 'ui';
    root.className = UI.touch ? 'pre touchy' : 'pre';
    document.body.appendChild(root);

    // what the preferences change, everywhere they reach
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

    // Esc (or P) brings the menu up; the menu itself takes Esc while it is open. (Listened for before the title's own
    // listener, so the key that starts the game does not also open the menu.)
    window.addEventListener('keydown', (e) => {
      if (!UI.started || Menu.open || e.repeat || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === 'Escape' || e.code === 'KeyP') { e.preventDefault(); e.stopPropagation(); Menu.show('main'); }
    }, true);
    // the title, over the hall as the slow camera shows it; play begins: the eye eases down to him and the HUD comes in
    Cinema.init();
    Start.onGo = () => window.setTimeout(() => root.classList.remove('pre'), UI.calm ? 0 : 650);
    Start.onPage = (page, from) => Menu.show(page, from, true, true);
    Start.busy = () => Menu.open;
    Start.init(root);

    // the page is left (another tab, another window): the game waits. (?away=0: it does not, for a console or a test)
    const away = (): void => { if (UI.started && !Menu.open && ask.get('away') !== '0') Menu.show('main'); };
    window.addEventListener('blur', away);
    document.addEventListener('visibilitychange', () => { if (document.hidden) away(); });
    // a stopped game is not drawn each frame: when the window changes size the picture is drawn again once
    window.addEventListener('resize', () => { if (UI.paused) requestAnimationFrame(() => Post.render(Game.time)); });

    let last = performance.now();
    const loop = (now: number): void => {
      const dt = this.still ? 0 : Math.min((now - last) / 1000, 0.1);
      last = now;
      // (on the title only the camera's clock goes on, and not while the title rests)
      if (!UI.paused && !Game.busy) { if (!resting) Cinema.frame(dt); if (UI.started) { Hud.frame(dt); Shot.frame(dt); } }
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  },
};
