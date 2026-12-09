import { Vector3, type PerspectiveCamera } from 'three';
import { Gate } from './gate';
import { CSS } from './style';
import { fit, regions, type Rect, type Side } from './layout';
import type { Chapter, ChipSpec, LabelSpec, SliderSpec, Step } from './types';

const NS = 'http://www.w3.org/2000/svg';
const ARROW_L = '<svg viewBox="0 0 34 34" fill="none" stroke="currentColor" stroke-width="3.2"><path d="M30 17H5M15 6L4 17l11 11"/></svg>';
const ARROW_R = '<svg viewBox="0 0 34 34" fill="none" stroke="currentColor" stroke-width="3.2"><path d="M4 17h25M19 6l11 11-11 11"/></svg>';

const h = <K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, parent?: HTMLElement | null, html?: string): HTMLElementTagNameMap[K] => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (html != null) e.innerHTML = html;
  parent?.appendChild(e);
  return e;
};
const esc = (s: string): string => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
export const rich = (s: string): string => esc(s).replace(/\[\[(.+?)\]\]/g, '<span class="mark">$1</span>').replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
const out3 = (x: number): number => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
const seg = (t: number, a: number, b: number): number => Math.min(1, Math.max(0, (t - a) / (b - a)));

interface Reveal { el: HTMLElement | SVGElement; at: number; dx: number; dy: number; dur: number }
interface Pin { spec: LabelSpec; tag: HTMLElement; line: SVGLineElement; end: SVGRectElement; at: number; len: number; p: Vector3 }

const _p = new Vector3();

export interface Hooks {
  next(): void; prev(): void; jump(chapter: number): void; close(): void;
  /** the viewer: turn, slide, come closer (k below 1) toward a screen point, a plain click, back to the composed view */
  orbit(dx: number, dy: number, fling: boolean): void;
  pan(dx: number, dy: number, fling: boolean): void;
  zoom(k: number, x: number, y: number): void;
  click(x: number, y: number): void;
  reset(): void;
  pointer(x: number, y: number): void;
}

export class Screen {
  root: HTMLElement;
  bg: HTMLElement;
  svg: SVGSVGElement;
  tags: HTMLElement;
  layer: HTMLElement;
  leaving: { el: HTMLElement; t: number }[] = [];
  rail: HTMLElement;
  count: HTMLElement;
  prevB: HTMLButtonElement; nextB: HTMLButtonElement;
  hint: HTMLElement;
  loading: HTMLElement; bar: HTMLElement;
  veil: HTMLElement;
  reveals: Reveal[] = [];
  pins: Pin[] = [];
  chips: { spec: ChipSpec; el: HTMLButtonElement }[] = [];
  t = 0;
  calm = false;
  seen = 0;
  style: HTMLStyleElement;
  slider: { spec: SliderSpec; el: HTMLInputElement } | null = null;
  side: Side = 'none';
  /** the presenter has taken the camera: the labels step aside (0..1, eased) */
  viewing = false; away = 0;
  cap: HTMLElement | null = null;
  /** where the words are, and where the subject is left room, this frame (screen pixels) */
  panel: Rect | null = null;
  clear: Rect = { x: 0, y: 0, w: 1, h: 1 };
  wipe: { box: HTMLElement; pic: HTMLElement; bar: HTMLElement; k: number; aspect: number } | null = null;

  constructor(private hooks: Hooks) {
    this.style = h('style', '', null, CSS);
    document.head.appendChild(this.style);
    const r = this.root = h('div', '');
    r.id = 'show';
    r.setAttribute('role', 'dialog');
    r.setAttribute('aria-modal', 'true');
    r.setAttribute('aria-label', 'How it was made');
    this.bg = h('div', 'abs', r); this.bg.style.inset = '0';
    this.svg = document.createElementNS(NS, 'svg'); this.svg.setAttribute('class', 'lines'); r.appendChild(this.svg);
    this.tags = h('div', 'abs', r); Object.assign(this.tags.style, { inset: '0', pointerEvents: 'none' });
    this.layer = h('div', 'abs', r); Object.assign(this.layer.style, { inset: '0', pointerEvents: 'none' });

    h('div', 'brand', r, `${Gate.mark}<span><b>Space Hoops</b> · how it was made</span>`);
    const close = h('button', 'close', r, 'Close <span class="key">Esc</span>');
    close.setAttribute('aria-label', 'Close the presentation');
    close.addEventListener('click', (e) => { e.stopPropagation(); hooks.close(); });

    const foot = h('div', 'foot', r);
    this.prevB = h('button', 'arrow prev', foot, ARROW_L); this.prevB.setAttribute('aria-label', 'Back');
    this.rail = h('nav', 'rail', foot); this.rail.setAttribute('aria-label', 'Chapters');
    this.count = h('div', 'count', foot);
    this.nextB = h('button', 'arrow next', foot, ARROW_R); this.nextB.setAttribute('aria-label', 'Next');
    this.prevB.addEventListener('click', (e) => { e.stopPropagation(); this.blur(); hooks.prev(); });
    this.nextB.addEventListener('click', (e) => { e.stopPropagation(); this.blur(); hooks.next(); });

    this.hint = h('div', 'hint', r, '<span class="gest">scroll zoom <span class="sep">·</span> drag turn <span class="sep">·</span> shift-drag slide <span class="sep">·</span> double-click reset <span class="sep">·</span></span>'
      + '<span class="key">→</span> next <span class="sep">·</span> <span class="key">←</span> back <span class="sep">·</span> <span class="key">Esc</span> close');
    this.gest = this.hint.querySelector('.gest')!;
    this.loading = h('div', 'loading', r, '<span>Loading the exhibits</span><span class="bar"><i></i></span>');
    this.bar = this.loading.querySelector('i')!;
    this.loading.style.opacity = '0';
    this.veil = h('div', 'veil', r);

    // the viewer. A drag turns (with Shift, the right button or the middle one, it slides); two fingers pinch and slide;
    // the wheel or a pinch on a trackpad zooms toward the pointer, two fingers on a trackpad slide. Nothing here moves
    // the talk on: only the keys and the arrows do.
    const touches = new Map<number, { x: number; y: number }>();
    let down: { x: number; y: number; t: number; pan: boolean } | null = null, dragged = false, last = { dx: 0, dy: 0 };
    let pinch = 0, mid = { x: 0, y: 0 }, tap = { t: -1e9, x: 0, y: 0 };
    const centre = (): { x: number; y: number; d: number } => {
      const [a, b] = [...touches.values()];
      return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, d: Math.hypot(a.x - b.x, a.y - b.y) };
    };
    this.bg.addEventListener('pointerdown', (e) => {
      this.bg.setPointerCapture(e.pointerId);
      touches.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (touches.size === 2) { const c = centre(); pinch = c.d; mid = c; dragged = true; return; }
      down = { x: e.clientX, y: e.clientY, t: performance.now(), pan: e.button !== 0 || e.shiftKey };
      dragged = false; last = { dx: 0, dy: 0 };
    });
    this.bg.addEventListener('pointermove', (e) => {
      hooks.pointer((e.clientX / innerWidth) * 2 - 1, (e.clientY / innerHeight) * 2 - 1);
      const was = touches.get(e.pointerId);
      if (!was) return;
      const dx = e.clientX - was.x, dy = e.clientY - was.y;
      was.x = e.clientX; was.y = e.clientY;
      if (touches.size === 2) {
        const c = centre();
        if (pinch > 0 && c.d > 0) hooks.zoom(pinch / c.d, c.x, c.y);
        hooks.pan(c.x - mid.x, c.y - mid.y, false);
        pinch = c.d; mid = c;
        return;
      }
      if (!down) return;
      if (!dragged && Math.hypot(e.clientX - down.x, e.clientY - down.y) > 5) { dragged = true; r.classList.add('grabbing'); this.seenView(); }
      if (!dragged) return;
      last = { dx, dy };
      if (down.pan) hooks.pan(dx, dy, false); else hooks.orbit(dx, dy, false);
    });
    const up = (e: PointerEvent): void => {
      touches.delete(e.pointerId);
      if (touches.size === 1) { pinch = 0; down = null; return; }
      if (!down) return;
      if (dragged) { if (down.pan) hooks.pan(last.dx, last.dy, true); else hooks.orbit(last.dx, last.dy, true); }
      else if (e.type === 'pointerup' && performance.now() - down.t < 500) {
        // (two quick taps in one place: back to the composed view; read here, as the browser's own double-click can be
        // lost to the pointer capture)
        const now = performance.now();
        if (now - tap.t < 380 && Math.hypot(e.clientX - tap.x, e.clientY - tap.y) < 12) { hooks.reset(); tap.t = -1e9; }
        else { hooks.click(e.clientX, e.clientY); tap = { t: now, x: e.clientX, y: e.clientY }; }
      }
      down = null; dragged = false; r.classList.remove('grabbing');
    };
    this.bg.addEventListener('pointerup', up);
    this.bg.addEventListener('pointercancel', up);
    this.bg.addEventListener('dblclick', (e) => e.preventDefault());
    this.bg.addEventListener('wheel', (e) => {
      e.preventDefault();
      const px = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? innerHeight : 1;
      const x = e.deltaX * px, y = e.deltaY * px;
      // (a pinch on a trackpad comes as the wheel with Ctrl held; two fingers come as small, smooth, often sideways steps)
      if (e.ctrlKey) hooks.zoom(Math.exp(y * 0.01), e.clientX, e.clientY);
      else if (e.deltaMode === 0 && (x !== 0 || Math.abs(y) < 24)) hooks.pan(-x, -y, false);
      else hooks.zoom(Math.exp(Math.max(-120, Math.min(120, y)) * 0.0022), e.clientX, e.clientY);
      this.seenView();
    }, { passive: false });
    r.addEventListener('contextmenu', (e) => e.preventDefault());
    document.body.appendChild(r);
  }

  blur(): void { (document.activeElement as HTMLElement | null)?.blur?.(); }

  destroy(): void { this.root.remove(); this.style.remove(); }

  setRail(chapters: Chapter[], ci: number, total: number, index: number): void {
    if (this.rail.childElementCount !== chapters.length) {
      this.rail.innerHTML = '';
      chapters.forEach((c, i) => {
        const b = h('button', '', this.rail, `<i></i><span class="nm">${esc(c.name)}</span>`);
        b.setAttribute('aria-label', `${i + 1}: ${c.name}`);
        b.addEventListener('click', (e) => { e.stopPropagation(); this.blur(); this.hooks.jump(i); });
      });
    }
    [...this.rail.children].forEach((b, i) => {
      b.classList.toggle('now', i === ci); b.classList.toggle('done', i < ci);
      if (i === ci) b.setAttribute('aria-current', 'step'); else b.removeAttribute('aria-current');
    });
    this.count.textContent = `${index + 1} / ${total}`;
    this.prevB.classList.toggle('off', index === 0);
    this.nextB.setAttribute('aria-label', index === total - 1 ? 'Close' : 'Next');
  }

  setStep(step: Step, chapter: Chapter, side: Side): void {
    this.side = side;
    for (const c of [...this.layer.children] as HTMLElement[]) this.leaving.push({ el: c, t: 0 });
    for (const p of this.pins) this.leaving.push({ el: p.tag, t: 0 });
    for (const p of this.pins) { p.line.remove(); p.end.remove(); }
    this.pins = []; this.chips = []; this.reveals = []; this.slider = null;
    this.t = 0;

    const cap = this.cap = h('div', `cap ${side === 'none' ? 'words' : `panel ${side}`}`, this.layer);
    this.place();
    cap.style.pointerEvents = 'auto';
    cap.addEventListener('pointerdown', (e) => e.stopPropagation());
    const frame = document.createElementNS(NS, 'svg'); frame.setAttribute('class', 'dframe'); frame.innerHTML = '<rect/>'; cap.appendChild(frame);
    const kick = h('div', 'kicker', cap, rich(step.kicker ?? chapter.name));
    const title = h('div', `title${step.xl ? ' xl' : ''}`, cap, rich(step.title));
    this.reveal(cap, 0, 0, 14, 0.5);
    this.reveal(kick, 0.08, 0, 10, 0.45);
    this.reveal(title, 0.14, 0, 16, 0.55);
    let at = 0.3;
    if (step.body) { const b = h('div', 'body', cap, rich(step.body)); this.reveal(b, at, 0, 12, 0.5); at += 0.12; }
    if (step.stats?.length) {
      const g = h('div', 'stats', cap);
      for (const [n, w] of step.stats) h('div', 'stat', g, `<b>${rich(n)}</b><span>${rich(w)}</span>`);
      this.reveal(g, at, 0, 12, 0.5); at += 0.12;
    }
    if (step.ledger?.length) {
      const g = h('div', 'ledger', cap);
      for (const [m, n] of step.ledger) h('div', 'row', g, `<span class="m">${rich(m)}</span><b>${rich(n)}</b>`);
      this.reveal(g, at, 0, 12, 0.5); at += 0.12;
    }
    if (step.chips?.length) {
      const row = h('div', 'chips', cap);
      if (step.lead) h('div', 'lead', row, rich(step.lead));
      step.chips.forEach((c, i) => {
        if (c.group) h('div', 'group', row, rich(c.group));
        const b = h('button', `chip${c.model ? ' model' : ''}${c.dashed ? ' dashed' : ''}${c.primary ? ' primary' : ''}`, row, `${c.toggle ? '<span class="dot"></span>' : ''}${rich(c.label)}${c.n != null ? ` <span class="n">${c.n}</span>` : ''}`);
        b.type = 'button';
        b.addEventListener('pointerdown', (e) => e.stopPropagation());
        b.addEventListener('click', (e) => { e.stopPropagation(); c.do(); this.refreshChips(); if (e.detail > 0) this.blur(); });
        this.chips.push({ spec: c, el: b });
        this.reveal(b, at + i * 0.05, 0, 10, 0.4);
      });
      at += 0.2;
      this.refreshChips();
    }
    if (step.slider) {
      const s = step.slider, row = h('label', 'slider', cap, `<span>${rich(s.label)}</span>`);
      const inp = h('input', '', row);
      inp.type = 'range'; inp.min = '0'; inp.max = '1000'; inp.value = String(Math.round(s.get() * 1000));
      inp.addEventListener('pointerdown', (e) => e.stopPropagation());
      inp.addEventListener('input', () => s.set(Number(inp.value) / 1000));
      inp.addEventListener('keydown', (e) => e.stopPropagation());
      this.slider = { spec: s, el: inp };
      this.reveal(row, at, 0, 10, 0.4);
    }
    for (const l of step.labels ?? []) this.pin(l);
    this.wipe = null;
    if (step.wipe) this.makeWipe(step.wipe);
    this.place();
  }

  /** the picture over the hall, cut at a bar the presenter drags (or moves with the arrow chips) */
  makeWipe(w: NonNullable<Step['wipe']>): void {
    const box = h('div', 'wipe', null);
    this.layer.prepend(box);
    box.style.pointerEvents = 'auto';
    const pic = h('div', 'pic', box);
    pic.style.backgroundImage = `url(${w.src})`;
    const bar = h('div', 'bar', box, '<i></i>');
    h('div', 'side l', box, rich(w.left)); h('div', 'side r', box, rich(w.right));
    box.setAttribute('role', 'slider'); box.setAttribute('aria-label', `${w.left} or ${w.right}`); box.tabIndex = 0;
    const wipe = this.wipe = { box, pic, bar, k: 0.5, aspect: w.aspect };
    const to = (x: number): void => { const b = box.getBoundingClientRect(); this.setWipe((x - b.left) / b.width); };
    box.addEventListener('pointerdown', (e) => { e.stopPropagation(); box.setPointerCapture(e.pointerId); to(e.clientX); box.classList.add('held'); });
    box.addEventListener('pointermove', (e) => { if (box.hasPointerCapture(e.pointerId)) to(e.clientX); });
    box.addEventListener('pointerup', (e) => { box.releasePointerCapture(e.pointerId); box.classList.remove('held'); });
    box.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.stopPropagation(); e.preventDefault(); this.setWipe(wipe.k + (e.key === 'ArrowLeft' ? -0.1 : 0.1));
    });
    box.addEventListener('dblclick', (e) => e.stopPropagation());
    this.reveal(box, 0.2, 0, 0, 0.5);
    this.setWipe(0.5);
  }
  setWipe(k: number): void {
    const w = this.wipe;
    if (!w) return;
    w.k = Math.max(0, Math.min(1, k));
    w.pic.style.clipPath = `inset(0 ${((1 - w.k) * 100).toFixed(2)}% 0 0)`;
    w.bar.style.left = `${(w.k * 100).toFixed(2)}%`;
    w.box.setAttribute('aria-valuenow', String(Math.round(w.k * 100)));
  }

  refreshChips(): void { for (const c of this.chips) c.el.classList.toggle('on', !!c.spec.on?.()); if (this.slider) this.slider.el.value = String(Math.round(this.slider.spec.get() * 1000)); }

  /** the panel and the clear region for this screen size; the words are docked in the panel */
  place(): void {
    const r = regions(this.side, innerWidth, innerHeight);
    this.panel = r.panel; this.clear = r.clear;
    if (this.wipe) {
      const f = fit(r.clear, this.wipe.aspect, 12 * r.unit), s = this.wipe.box.style;
      s.left = `${f.x.toFixed(1)}px`; s.top = `${f.y.toFixed(1)}px`; s.width = `${f.w.toFixed(1)}px`; s.height = `${f.h.toFixed(1)}px`;
    }
    const cap = this.cap;
    if (!cap || !r.panel) return;
    const p = r.panel, s = cap.style;
    s.left = `${p.x.toFixed(1)}px`; s.width = `${p.w.toFixed(1)}px`; s.maxHeight = `${p.h.toFixed(1)}px`;
    if (this.side === 'bottom') { s.top = 'auto'; s.bottom = `${(innerHeight - p.y - p.h).toFixed(1)}px`; }
    else { s.top = `${p.y.toFixed(1)}px`; s.bottom = 'auto'; }
  }

  pin(spec: LabelSpec): void {
    const tag = h('div', `tag${spec.model ? ' model' : ''}${spec.big ? ' big' : ''}`, this.tags, `<span class="t">${rich(spec.text)}</span>${spec.sub ? `<span class="s">${rich(spec.sub)}</span>` : ''}`);
    const line = document.createElementNS(NS, 'line'); line.setAttribute('stroke', spec.colour ?? '#f7f5fa'); line.setAttribute('stroke-width', '2'); line.setAttribute('stroke-linecap', 'square');
    const end = document.createElementNS(NS, 'rect'); end.setAttribute('fill', spec.colour ?? '#f7f5fa');
    if (spec.line !== false) { this.svg.appendChild(line); this.svg.appendChild(end); }
    tag.style.opacity = '0';
    this.pins.push({ spec, tag, line, end, at: spec.delay ?? 0.45, len: 0, p: new Vector3() });
  }

  reveal(el: HTMLElement | SVGElement, at: number, dx: number, dy: number, dur: number): void {
    (el as HTMLElement).style.opacity = '0';
    this.reveals.push({ el, at, dx, dy, dur });
  }


  setLoading(k: number | null): void {
    if (k === null) { this.loading.style.opacity = '0'; return; }
    this.loading.style.opacity = '1';
    this.bar.style.transform = `scaleX(${Math.max(0.04, Math.min(1, k)).toFixed(3)})`;
  }

  tick(dt: number, cam: PerspectiveCamera): void {
    this.t += dt;
    const t = this.t, calm = this.calm;
    for (const r of this.reveals) {
      const q = out3(seg(t, r.at, r.at + r.dur)), o = seg(t, r.at, r.at + r.dur * 0.8);
      const s = (r.el as HTMLElement).style;
      s.opacity = o.toFixed(3);
      s.transform = calm || q >= 1 ? '' : `translate(${(r.dx * (1 - q)).toFixed(2)}px, ${(r.dy * (1 - q)).toFixed(2)}px)`;
    }
    for (let i = this.leaving.length - 1; i >= 0; i--) {
      const l = this.leaving[i];
      l.t += dt;
      const o = 1 - seg(l.t, 0, 0.18);
      l.el.style.opacity = (o * Number(l.el.dataset.op ?? 1)).toFixed(3);
      if (o <= 0) { l.el.remove(); this.leaving.splice(i, 1); }
    }
    const W = innerWidth, H = innerHeight, U = Math.min(H / 1080, W / 1500);
    this.place();
    const C = this.clear, inset = 8 * U;
    this.away += ((this.viewing ? 1 : 0) - this.away) * Math.min(1, dt * 8);
    this.svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    for (const p of this.pins) {
      const s = p.spec;
      if (typeof s.at === 'function') p.p.copy(s.at()); else if (Array.isArray(s.at)) p.p.set(s.at[0], s.at[1], s.at[2]); else p.p.copy(s.at);
      _p.copy(p.p).project(cam);
      const behind = _p.z > 1 || _p.z < -1;
      const px = (_p.x * 0.5 + 0.5) * W, py = (-_p.y * 0.5 + 0.5) * H;
      const k = out3(seg(t, p.at, p.at + 0.45)) * (s.fade ? s.fade() : 1) * (1 - this.away), lk = out3(seg(t, p.at + 0.15, p.at + 0.7));
      const tw = p.tag.offsetWidth, th = p.tag.offsetHeight;
      let x: number, y: number;
      if (s.pos) { x = W / 2 + (s.pos[0] - 960) * U; y = H / 2 + (s.pos[1] - 540) * U; }
      else { const o = s.off ?? [40, -60]; x = px + o[0] * U; y = py + o[1] * U; }
      // the label stays in the clear region, so neither it nor its line can cross the words
      const ax = Math.max(C.x + inset, Math.min(C.x + C.w - inset - tw, s.align === 'right' ? x - tw : s.align === 'center' ? x - tw / 2 : x));
      const ay = Math.max(C.y + inset, Math.min(C.y + C.h - inset - th, y - th / 2));
      p.tag.style.transform = `translate(${ax.toFixed(1)}px, ${(ay + (calm ? 0 : 8 * (1 - k))).toFixed(1)}px)`;
      p.tag.style.opacity = (behind ? 0 : k).toFixed(3);
      p.tag.dataset.op = p.tag.style.opacity;
      if (s.line === false) continue;
      const cx = Math.max(ax, Math.min(ax + tw, px)), cy = Math.max(ay, Math.min(ay + th, py));
      const sx = px < ax ? ax : px > ax + tw ? ax + tw : cx, sy = py < ay ? ay : py > ay + th ? ay + th : (px < ax || px > ax + tw ? ay + th / 2 : cy);
      const ex = sx + (px - sx) * lk, ey = sy + (py - sy) * lk;
      p.line.setAttribute('x1', sx.toFixed(1)); p.line.setAttribute('y1', sy.toFixed(1));
      p.line.setAttribute('x2', ex.toFixed(1)); p.line.setAttribute('y2', ey.toFixed(1));
      p.line.setAttribute('opacity', behind ? '0' : (0.9 * Math.min(1, k * 2)).toFixed(3));
      const e = 9 * U;
      p.end.setAttribute('x', (px - e / 2).toFixed(1)); p.end.setAttribute('y', (py - e / 2).toFixed(1));
      p.end.setAttribute('width', e.toFixed(1)); p.end.setAttribute('height', e.toFixed(1));
      p.end.setAttribute('opacity', behind ? '0' : (seg(lk, 0.9, 1) * (s.fade ? s.fade() : 1) * (1 - this.away)).toFixed(3));
    }
  }

  /** what is on the screen now, for the layout check: the words' boxes, the labels' boxes and their lines */
  boxes(): { panels: Rect[]; tags: Rect[]; lines: [number, number, number, number][]; clear: Rect } {
    const box = (e: Element): Rect => { const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; };
    const shown = this.pins.filter((p) => Number(p.tag.style.opacity) > 0.05);
    return {
      panels: [...this.layer.querySelectorAll('.cap')].filter((c) => !this.leaving.some((l) => l.el === c)).map(box),
      tags: shown.map((p) => box(p.tag)),
      lines: shown.filter((p) => p.spec.line !== false).map((p) => ['x1', 'y1', 'x2', 'y2'].map((a) => Number(p.line.getAttribute(a))) as [number, number, number, number]),
      clear: this.clear,
    };
  }

  hintAt = 0;
  gest: HTMLElement;
  viewed = 0;
  /** the corner hint: clear for the first steps, then almost gone; the gestures only until the viewer has been used */
  setHint(index: number, viewer: boolean): void {
    this.seen = Math.max(this.seen, index);
    const fresh = this.seen < 2 || (viewer && this.viewed < 2);
    this.gest.style.display = viewer && this.viewed < 2 ? '' : 'none';
    this.hint.style.opacity = fresh ? '0.75' : '0.06';
    window.clearTimeout(this.hintAt);
    this.hintAt = window.setTimeout(() => { this.hint.style.opacity = '0.06'; }, 4500);
  }
  seenView(): void { this.viewed++; }
  setVeil(o: number): void { this.veil.style.opacity = o.toFixed(3); }
}
