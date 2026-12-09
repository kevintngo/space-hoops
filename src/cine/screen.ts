// What the cut scenes lay over the picture: the letterbox (2.39:1, eased in and out), a veil for the soft fades of the
// reduced-motion cut, a name plate, and the skip prompt with its fill (Hold Space; on touch, a Skip chip held down).
// All of it is driven from the scene's own clock each frame (so a picture taken at any instant shows it as it is), and
// sits inside #ui so the review pictures carry it. Its style is its own.
import { UI } from '../ui/state';

const CSS = /* css */ `
#ui .cine { position: absolute; inset: 0; z-index: 30; pointer-events: none; display: none; }
#ui .cine.on { display: block; }
#ui .cine .cb { position: absolute; left: 0; right: 0; height: var(--cb, 0px); background: #000; }
#ui .cine .cb.t { top: 0; } #ui .cine .cb.b { bottom: 0; }
#ui .cine .veil { position: absolute; inset: 0; background: #020306; opacity: 0; }
#ui .cine .name { position: absolute; left: calc(6% + var(--sl)); bottom: calc(var(--cb, 0px) + 7%); opacity: 0;
  display: flex; align-items: baseline; gap: 0.55rem; padding: 0.35rem 0.8rem 0.4rem; border-left: 0.25rem solid var(--red);
  background: rgba(8, 9, 12, 0.86); }
#ui .cine .name b { font-family: var(--stencil); font-weight: 700; font-size: 2.4rem; letter-spacing: 0.14em; text-transform: uppercase; color: var(--cream); line-height: 1; }
#ui .cine .name i { font-family: var(--stencil); font-style: normal; font-weight: 700; font-size: 1.25rem; letter-spacing: 0.1em; color: var(--amber); line-height: 1; }
#ui .cine .skip { position: absolute; right: calc(1rem + var(--sr)); bottom: calc(max(0.6rem, (var(--cb, 0px) - 2.3rem) / 2) + var(--sb));
  display: flex; align-items: center; gap: 0.5rem; min-height: 2.3rem; padding: 0 0.75rem; border-radius: 0.3rem; overflow: hidden;
  background: #0b0c10; border: 1px solid rgba(243, 234, 216, 0.28); color: #f3ead8; opacity: 0;
  font-family: var(--stencil); font-weight: 700; font-size: 0.95rem; letter-spacing: 0.09em; text-transform: uppercase; }
#ui .cine .skip .k { font-family: var(--stencil); font-size: 0.9rem; padding: 0.12rem 0.45rem; border-radius: 0.2rem; background: #f3ead8; color: #0b0c10; }
#ui .cine .skip .fill { position: absolute; left: 0; bottom: 0; height: 0.22rem; width: calc(var(--hold, 0) * 100%); background: var(--amber); }
#ui .cine .skip span { position: relative; }
#ui .cine button.skip { pointer-events: auto; cursor: pointer; touch-action: none; -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
#ui.cine-on > .hud, #ui.cine-on > .shot, #ui.cine-on > .touch, #ui.cine-on > .chal, #ui.cine-on .pl-toast { opacity: 0 !important; visibility: hidden !important; transition: none !important; }
`;

export interface Look { bars: number; veil: number; name: number; prompt: number; hold: number }

let root: HTMLElement | null = null, skip: HTMLElement | null = null, cbH = 0;

export const Screen = {
  /** the chip was pressed (touch) / let go */
  onPress: (_down: boolean): void => {},

  init(): void {
    if (root) return;
    const st = document.createElement('style');
    st.textContent = CSS;
    document.head.appendChild(st);
    root = document.createElement('div');
    root.className = 'cine';
    root.setAttribute('aria-hidden', 'true');
    const touch = UI.touch;
    root.innerHTML = `<div class="veil"></div><div class="cb t"></div><div class="cb b"></div>
      <div class="name"><b>Rook</b><i>#21</i></div>
      ${touch ? '<button type="button" class="skip" tabindex="-1"><span>Hold to skip</span><div class="fill"></div></button>'
        : '<div class="skip"><span class="k">Space</span><span>Hold to skip</span><div class="fill"></div></div>'}`;
    skip = root.querySelector<HTMLElement>('.skip');
    if (touch && skip) {
      skip.addEventListener('pointerdown', (e) => { e.preventDefault(); skip!.setPointerCapture?.(e.pointerId); this.onPress(true); });
      for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) skip.addEventListener(ev, () => this.onPress(false));
      skip.addEventListener('contextmenu', (e) => e.preventDefault());
    }
    this.mount();
  },
  /** (the screens' root is made after this module may first be asked: put in it when it is there) */
  mount(): void {
    const ui = document.getElementById('ui');
    if (root && ui && root.parentElement !== ui) ui.appendChild(root);
  },

  /** The bars' full height (px) on this screen: what a 2.39:1 frame leaves, at most an eighth of the height each. */
  barMax(): number {
    const w = innerWidth, h = innerHeight;
    return Math.max(0, w >= h ? (h - w / 2.39) / 2 : Math.min((h - w / 2.39) / 2, h * 0.125));
  },

  show(on: boolean): void {
    this.mount();
    root?.classList.toggle('on', on);
    document.getElementById('ui')?.classList.toggle('cine-on', on);
    if (!on) this.set({ bars: 0, veil: 0, name: 0, prompt: 0, hold: 0 });
  },

  set(l: Look): void {
    if (!root) return;
    const h = Math.round(this.barMax() * l.bars * 10) / 10;
    if (h !== cbH) { cbH = h; root.style.setProperty('--cb', `${h}px`); }
    (root.firstElementChild as HTMLElement).style.opacity = l.veil.toFixed(3);
    const name = root.querySelector<HTMLElement>('.name')!;
    name.style.opacity = l.name.toFixed(3);
    name.style.transform = `translateX(${((1 - l.name) * -1.2).toFixed(3)}rem)`;
    if (skip) {
      skip.style.opacity = l.prompt.toFixed(3);
      skip.style.setProperty('--hold', l.hold.toFixed(3));
      skip.style.pointerEvents = l.prompt > 0.05 ? '' : 'none';
    }
  },
};
