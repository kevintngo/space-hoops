// Thumbs: a stick wherever the left thumb lands on the left of the screen (Input.stick), the moves as buttons under
// the right thumb (Input.set, as keys would), and a drag anywhere else to look round (Input.turn).
import { Input } from '../core/input';

const R = 56;               // how far (px) the stick is pushed to be pushed all the way
const LOOK = 1.5;           // a finger turns the eye a little faster than a mouse does
const BUTTONS: [string, string, string][] = [
  // [what it asks of Input, class, label]
  ['shoot', 'shoot', 'Shoot'], ['jump', 'jump', 'Jump'], ['left', 'left', '◀'], ['right', 'right', '▶'],
  ['back', 'back', 'Back'], ['pump', 'pump', 'Fake'], ['sprint', 'sprint', 'Run'],
];
const NAMES: Record<string, string> = { left: 'Left hand: ball across, or reach for a steal', right: 'Right hand: ball across, or reach for a steal', back: 'Step back', pump: 'Pump fake', sprint: 'Sprint' };

export const Touch = {
  init(into: HTMLElement, canvas: HTMLCanvasElement): void {
    const box = document.createElement('div');
    box.className = 'touch';
    box.innerHTML = `<div class="pad" aria-hidden="true"></div><div class="idle" aria-hidden="true"></div><div class="ring"></div><div class="nub"></div>
      <div class="acts">${BUTTONS.map(([k, c, l]) => `<button type="button" tabindex="-1" class="tbtn ${c}" data-k="${k}"${NAMES[k] ? ` aria-label="${NAMES[k]}"` : ''}><span class="lbl">${l}</span></button>`).join('')}</div>`;
    into.appendChild(box);
    const pad = box.querySelector<HTMLElement>('.pad')!, ring = box.querySelector<HTMLElement>('.ring')!, nub = box.querySelector<HTMLElement>('.nub')!;

    // the stick: centred where the thumb comes down
    let id = -1, ox = 0, oy = 0;
    pad.addEventListener('pointerdown', (e) => {
      if (id >= 0) return;
      e.preventDefault();
      id = e.pointerId; ox = e.clientX; oy = e.clientY; pad.setPointerCapture(id);
      ring.style.left = nub.style.left = `${ox}px`; ring.style.top = nub.style.top = `${oy}px`;
      box.classList.add('held');
      Input.stick = { x: 0, y: 0 };
    });
    pad.addEventListener('pointermove', (e) => {
      if (e.pointerId !== id) return;
      let dx = e.clientX - ox, dy = e.clientY - oy;
      const l = Math.hypot(dx, dy);
      if (l > R) { dx *= R / l; dy *= R / l; }
      nub.style.left = `${ox + dx}px`; nub.style.top = `${oy + dy}px`;
      Input.stick = { x: dx / R, y: -dy / R };
    });
    const let_ = (e: PointerEvent): void => { if (e.pointerId !== id) return; id = -1; Input.stick = null; box.classList.remove('held'); };
    pad.addEventListener('pointerup', let_); pad.addEventListener('pointercancel', let_);

    // the buttons: held while a finger is on them
    box.querySelectorAll<HTMLElement>('.tbtn').forEach((b) => {
      const k = b.dataset.k!;
      b.addEventListener('pointerdown', (e) => { e.preventDefault(); b.setPointerCapture(e.pointerId); b.classList.add('down'); Input.set(k, true); });
      const up = (): void => { b.classList.remove('down'); Input.set(k, false); };
      b.addEventListener('pointerup', up); b.addEventListener('pointercancel', up); b.addEventListener('lostpointercapture', up);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    });

    // looking: a finger dragged on the picture itself
    let look = -1, lx = 0, ly = 0;
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' || look >= 0) return;
      look = e.pointerId; lx = e.clientX; ly = e.clientY; canvas.setPointerCapture(look);
    });
    canvas.addEventListener('pointermove', (e) => {
      if (e.pointerId !== look || Input.off) return;
      Input.turn((e.clientX - lx) * LOOK, (e.clientY - ly) * LOOK); lx = e.clientX; ly = e.clientY;
    });
    const end = (e: PointerEvent): void => { if (e.pointerId === look) look = -1; };
    canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
  },
};
