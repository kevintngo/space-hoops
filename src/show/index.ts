import { Box3, Plane, Raycaster, SkinnedMesh, Vector2, Vector3, type Object3D } from 'three';
import { Sound } from '../core/sound';
import { Post, camera, renderer } from '../engine/post';
import { Game } from '../game/game';
import { Ball } from '../play/ball';
import { Menu } from '../ui/menu';
import { UI } from '../ui/state';
import { Court } from '../world/court';
import { Rig } from './camera';
import { chapters as build } from './chapters';
import { Hall, Loads, Sculpture, mount, unmount } from './exhibits';
import { crosses, fit, overlaps, reference, regions, type Rect, type Side } from './layout';
import { loadFacts } from './facts';
import { Bus } from './bus';
import { Focus } from './focus';
import { Gate, type From } from './gate';
import { Stagehand } from './stage';
import type { Chapter, Step } from './types';
import { Screen } from './ui';

const rig = new Rig();
let screen: Screen | null = null;
let list: Chapter[] = [];
let ci = 0, si = 0, from: From = 'title';
let live = false, raf = 0, last = 0;
let stepT = 0;
let turning: Sculpture[] = [];
let fade: { t: number; go: () => void } | null = null;
let veil = 0;
let want: [number, number] | null = null;
const ready = new Map<string, Promise<void>>();
const done = new Set<string>();

const side = (st: Step): Side => st.panel ?? (st.xl ? 'none' : 'left');
function compose(instant = false): void {
  const W = innerWidth, H = innerHeight, st = step(), sd = side(st), r = regions(sd, W, H);
  if (st.wipe) rig.compose(fit(r.clear, st.wipe.aspect, 12 * r.unit), W, H, st.wipe.aspect, instant);
  else rig.compose(r.clear, W, H, reference(sd), instant);
}
const flat = (c: number, s: number): number => list.slice(0, c).reduce((n, ch) => n + ch.steps.length, 0) + s;
const total = (): number => list.reduce((n, ch) => n + ch.steps.length, 0);
const step = (): Step => list[ci].steps[si];

function ensure(ch: Chapter): Promise<void> {
  let p = ready.get(ch.id);
  if (!p) {
    p = (ch.load ? ch.load() : Promise.resolve()).then(() => { done.add(ch.id); });
    p.catch((e) => console.error(`(the chapter "${ch.id}" could not load)`, e));
    ready.set(ch.id, p);
  }
  return p;
}

function find(at: string | number | null): number {
  if (at == null || at === '') return 0;
  const n = typeof at === 'number' ? at : Number(at);
  if (Number.isInteger(n) && n >= 1 && n <= list.length) return n - 1;
  const i = list.findIndex((c) => c.id === at || c.name.toLowerCase() === String(at).toLowerCase());
  return i < 0 ? 0 : i;
}

/** the hall's own pieces whose names match, e.g. 'court:^outside_' */
function pieces(re: RegExp): Object3D[] {
  const out: Object3D[] = [];
  Court.group?.traverse((o) => { if (o !== Court.group && re.test(o.name) && !out.some((p) => p === o.parent)) out.push(o); });
  return out;
}

function subjects(ids: string[]): Object3D[] {
  const out: Object3D[] = [];
  for (const id of ids) {
    if (id === 'hero') { out.push(Game.hero.body.root); if (Game.hero.has) out.push(Ball.mesh); }
    else if (id === 'rival') { if (Game.rival) out.push(Game.rival.body.root); }
    else if (id === 'ball') out.push(Ball.mesh);
    else if (id === 'hoop') { if (Court.head) out.push(Court.head); if (Court.net) out.push(Court.net.mesh); out.push(...pieces(/^hoop_/)); }
    else if (id.startsWith('court:')) out.push(...pieces(new RegExp(id.slice(6))));
    else { const ex = Hall.get(id); if (ex) out.push(ex.group); }
  }
  return out;
}

const ray = new Raycaster(), ndc = new Vector2(), _hit = new Vector3(), _plane = new Plane(), _dir = new Vector3();
function aimAt(x: number, y: number): Raycaster {
  ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  camera.updateMatrixWorld();
  ray.setFromCamera(ndc, camera);
  return ray;
}
/** the point under the pointer: on the subject if it is there, else as deep as what the camera looks at */
let marked: Object3D[] = [];
function under(x: number, y: number): Vector3 {
  const r = aimAt(x, y);
  const hits = marked.length ? r.intersectObjects(marked, true).filter((h) => h.object.visible) : [];
  if (hits.length) return _hit.copy(hits[0].point);
  camera.getWorldDirection(_dir);
  _plane.setFromNormalAndCoplanarPoint(_dir, rig.free?.a ?? rig.out.a);
  return r.ray.intersectPlane(_plane, _hit) ?? _hit.copy(rig.out.a);
}

function sharpen(ids: string[] | null, instant = false): void {
  marked = ids ? subjects(ids.includes('all') ? ids.filter((i) => i !== 'all') : ids) : [];
  if (ids?.includes('all')) Focus.off(instant);
  else Focus.set(ids ? marked : null, instant);
}
/** where a subject is on the screen: its box, projected (pieces of the hall's shell, wider than 6 m, are left out) */
const _b = new Box3(), _c = new Vector3();
function onScreen(o: Object3D): Rect | null {
  o.updateMatrixWorld(true);
  o.traverse((m) => { if (m instanceof SkinnedMesh) m.computeBoundingBox(); });
  _b.setFromObject(o);
  if (_b.isEmpty() || _b.getSize(_c).x > 6 || _c.z > 6) return null;
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (let i = 0; i < 8; i++) {
    _c.set(i & 1 ? _b.max.x : _b.min.x, i & 2 ? _b.max.y : _b.min.y, i & 4 ? _b.max.z : _b.min.z).project(camera);
    const x = (_c.x * 0.5 + 0.5) * innerWidth, y = (-_c.y * 0.5 + 0.5) * innerHeight;
    x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y);
  }
  x0 = Math.max(0, x0); y0 = Math.max(0, y0); x1 = Math.min(innerWidth, x1); y1 = Math.min(innerHeight, y1);
  return x1 > x0 && y1 > y0 ? { x: x0, y: y0, w: x1 - x0, h: y1 - y0 } : null;
}
let drawn: SVGSVGElement | null = null;

const viewer = (st: Step): boolean => st.view !== false && !st.xl;

function place(c: number, s: number, instant: boolean): void {
  const ch = list[c];
  drawn?.remove(); drawn = null;
  if (live && list[ci]) step().leave?.();
  ci = c; si = s;
  const st = ch.steps[s];
  for (const [id, ex] of Hall) ex.show(st.show?.includes(id) ?? false);
  turning = (st.turn ?? []).map((id) => Hall.get(id)).filter((x): x is Sculpture => x instanceof Sculpture);
  screen!.root.classList.toggle('grab', viewer(st));
  stepT = 0;
  Stagehand.balls(!!st.ball, false);
  st.enter?.();
  sharpen(st.subject ?? null, instant);
  compose(instant);
  const v = st.view || {};
  rig.limits = { near: v.near ?? 0.4, far: v.far ?? 14, orbit: v.orbit ?? true };
  rig.go(st.shot, instant);
  if (instant) for (const ex of Hall.values()) ex.snap();
  screen!.setStep(st, ch, side(st));
  screen!.setRail(list, ci, total(), flat(ci, si));
  screen!.setHint(flat(ci, si), viewer(st));
  const next = list[ci + 1];
  if (next) void ensure(next);
}

function go(c: number, s: number, instant = false): void {
  if (!live || !screen) return;
  c = Math.max(0, Math.min(list.length - 1, c));
  s = Math.max(0, Math.min(list[c].steps.length - 1, s));
  want = [c, s];
  const ch = list[c];
  if (!done.has(ch.id)) {
    screen.setLoading(0);
    void ensure(ch).then(() => {
      if (!live || !want || want[0] !== c || want[1] !== s) return;
      screen?.setLoading(null);
      go(c, s, instant);
    });
    return;
  }
  screen.setLoading(null);
  if (UI.calm && !instant) { fade = { t: 0, go: () => place(c, s, true) }; return; }
  place(c, s, instant);
}

function next(): void {
  if (fade) return;
  const ch = list[ci];
  if (si + 1 < ch.steps.length) go(ci, si + 1);
  else if (ci + 1 < list.length) go(ci + 1, 0);
  else Show.close();
}
function prev(): void {
  if (fade) return;
  if (si > 0) go(ci, si - 1);
  else if (ci > 0) go(ci - 1, list[ci - 1].steps.length - 1);
}

function key(e: KeyboardEvent): void {
  if (!live || e.metaKey || e.ctrlKey || e.altKey) return;
  const t = e.target as HTMLElement | null;
  const field = t?.tagName === 'INPUT';
  const button = t?.tagName === 'BUTTON' && t.closest('#show');
  if (e.key === 'Tab') return;
  if (field && e.key !== 'Escape') return;
  if (button && (e.key === 'Enter' || e.key === ' ')) return;
  e.preventDefault();
  if (e.repeat && e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
  switch (e.key) {
    case 'ArrowRight': case 'ArrowDown': case ' ': case 'Enter': case 'PageDown': next(); break;
    case 'ArrowLeft': case 'ArrowUp': case 'PageUp': case 'Backspace': prev(); break;
    case 'Home': go(0, 0); break;
    case 'End': go(list.length - 1, list[list.length - 1].steps.length - 1); break;
    case 'Escape': Show.close(); break;
    default:
      if (/^[0-9]$/.test(e.key)) { const n = e.key === '0' ? 9 : Number(e.key) - 1; if (n < list.length) go(n, 0); }
  }
}

function sim(dt: number): void {
  stepT += dt;
  rig.calm = UI.calm;
  if (screen) screen.calm = UI.calm;
  Stagehand.frame(dt);
  if (fade) {
    fade.t += dt;
    veil = Math.min(1, fade.t / 0.16);
    if (veil >= 1) { const f = fade; fade = null; f.go(); }
  } else veil = Math.max(0, veil - dt / 0.24);
  step()?.frame?.(dt, stepT);
  Focus.frame(dt);
  rig.hush = Focus.words ? Focus.amount : 0;
  if (list[ci]) compose();
  rig.frame(dt);
  for (const s of turning) s.held = !!rig.free;
  for (const ex of Hall.values()) ex.tick(dt);
  const far = rig.free ? rig.out.p.distanceTo(rig.out.a) : 9;
  const near = Math.max(0.01, Math.min(nearWas, far * 0.04));
  if (Math.abs(camera.near - near) > 1e-4) { camera.near = near; camera.updateProjectionMatrix(); }
}
let nearWas = 0.1;

function paint(): void {
  Post.render(Game.time);
  Focus.apply();
}

function draw(dt: number): void {
  paint();
  if (screen) screen.viewing = !!rig.free;
  screen?.tick(dt, camera);
  screen?.setVeil(veil);
  if (want && !done.has(list[want[0]].id)) screen?.setLoading(Loads.got / Math.max(1, Loads.asked));
}

function loop(now: number): void {
  if (!live) return;
  raf = requestAnimationFrame(loop);
  const dt = Math.min((now - last) / 1000, 1 / 20);
  last = now;
  if (Show.hold || dt <= 0) return;
  sim(dt);
  Post.pace(dt);
  draw(dt);
}

const FONT_FILES = ['inter-tight', 'public-sans', 'geist-mono'];
let inlined: string | null = null;
async function fonts(): Promise<string> {
  if (inlined != null) return inlined;
  const names: Record<string, string> = { 'inter-tight': 'Inter Tight', 'public-sans': 'Public Sans', 'geist-mono': 'Geist Mono' };
  const parts = await Promise.all(FONT_FILES.map(async (f) => {
    const b = await (await fetch(`assets/show/fonts/${f}.woff2`)).blob();
    const url = await new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.readAsDataURL(b); });
    return `@font-face { font-family: '${names[f]}'; src: url(${url}) format('woff2'); font-weight: 100 900; }`;
  }));
  return (inlined = parts.join('\n'));
}

export const Show = {
  hold: false,
  get on(): boolean { return live; },
  get where(): { chapter: string; step: number; index: number; total: number } { return { chapter: list[ci]?.id, step: si, index: flat(ci, si), total: total() }; },
  get chapters(): string[] { return list.map((c) => c.id); },
  get viewing(): boolean { return !!rig.free; },

  async open(f: From, chapter: string | null, at = 0, was?: { paused: boolean; off: boolean }): Promise<void> {
    if (live) return;
    from = f;
    Sound.world(false);
    screen = new Screen({
      next, prev, jump: (c) => go(c, 0), close: () => Show.close(),
      orbit: (dx, dy, f) => { if (live && viewer(step())) rig.orbit(dx, dy, f); },
      pan: (dx, dy, f) => { if (live && viewer(step())) rig.pan(dx, dy, f); },
      zoom: (k, x, y) => { if (live && viewer(step())) rig.zoom(k, under(x, y).clone()); },
      click: (x, y) => { if (live) step().click?.(aimAt(x, y)); },
      reset: () => { if (!live) return; step().reset?.(); rig.reset(); },
      pointer: (x, y) => { rig.pointer.x = x; rig.pointer.y = y; },
    });
    screen.setLoading(0.05);
    live = true;
    window.addEventListener('keydown', key, true);
    try {
      await Promise.all([loadFacts(), document.fonts.load("500 40px 'Inter Tight'"), document.fonts.load("400 30px 'Public Sans'"), document.fonts.load("400 20px 'Geist Mono'")]);
    } catch (e) { console.error(e); }
    if (!live) return;
    try {
      Bus.focus = (ids) => sharpen(ids);
      Bus.fly = (shot) => rig.go(shot, false, false);
      Bus.play = () => {
        const f = from;
        Show.close();
        const b = f === 'title' ? document.querySelector<HTMLElement>('.start .play') : document.querySelector<HTMLElement>('dialog.menu [data-do="resume"]');
        window.setTimeout(() => b?.click(), 0);
      };
      list = build();
      Stagehand.take(was);
      mount();
      nearWas = camera.near;
      rig.start(camera);
      rig.calm = UI.calm;
      Post.before = () => { rig.apply(camera); Court.draw(); };
      Sound.ui('confirm');
      const c = find(chapter);
      go(c, Math.min(at, list[c].steps.length - 1));
      last = performance.now();
      raf = requestAnimationFrame(loop);
    } catch (e) {
      Show.close();
      throw e;
    }
  },

  close(): void {
    if (!live) return;
    live = false;
    cancelAnimationFrame(raf);
    Sound.world(true);
    window.removeEventListener('keydown', key, true);
    if (list[ci]) step()?.leave?.();
    fade = null; want = null; veil = 0;
    for (const ex of Hall.values()) { ex.show(false); ex.snap(); }
    unmount();
    Focus.release();
    camera.near = nearWas; camera.updateProjectionMatrix();
    const opened = Stagehand.on;
    if (opened) Stagehand.give(from);
    screen?.destroy(); screen = null;
    Gate.hush(false);
    Gate.on = false;
    if (from === 'menu') Menu.show('main');
    else Sound.ui('back');
    if (opened) Post.render(Game.time);
    if (from === 'title') document.querySelector<HTMLElement>('.start .show-entry')?.focus({ preventScroll: true });
  },

  at(chapter: string | number, s = 0): string {
    if (!live) return 'closed';
    const c = typeof chapter === 'number' ? chapter : find(chapter);
    go(c, s, true);
    rig.settle();
    return `${list[ci].id} ${si + 1}/${list[ci].steps.length}`;
  },

  run(seconds: number, dt = 1 / 60): void {
    if (!live) return;
    this.hold = true;
    let t = 0;
    for (; t < seconds - 1e-6; t += dt) { sim(dt); screen?.tick(dt, camera); }
    draw(0);
  },

  play(): void { this.hold = false; last = performance.now(); },

  /** the layout check for the step that is up: the words' panel against the subjects, the labels and their lines */
  audit(draw = false): { step: string; ok: boolean; problems: string[] } {
    if (!screen) return { step: 'closed', ok: false, problems: ['closed'] };
    const b = screen.boxes(), problems: string[] = [];
    const subs = marked.map((o) => ({ name: o.name || o.type, r: onScreen(o) })).filter((s): s is { name: string; r: Rect } => !!s.r);
    const extra = step().wipe ? [screen.wipe!.box.getBoundingClientRect()].map((r) => ({ name: 'wipe', r: { x: r.left, y: r.top, w: r.width, h: r.height } })) : [];
    for (const p of b.panels) {
      for (const s of [...subs, ...extra]) if (overlaps(p, s.r, 2)) problems.push(`panel covers ${s.name}`);
      b.tags.forEach((t, i) => { if (overlaps(p, t, 0)) problems.push(`panel covers label ${i + 1}`); });
      b.lines.forEach((l, i) => { if (crosses(l[0], l[1], l[2], l[3], p)) problems.push(`line ${i + 1} crosses the panel`); });
    }
    b.tags.forEach((t, i) => b.tags.forEach((u, j) => { if (j > i && overlaps(t, u, 1)) problems.push(`labels ${i + 1} and ${j + 1} overlap`); }));
    const C = b.clear;
    for (const id of step().show ?? []) problems.push(...(Hall.get(id)?.check(camera, innerWidth, innerHeight, C) ?? []));
    for (const s of subs) if (s.r.x < C.x - 2 || s.r.x + s.r.w > C.x + C.w + 2) problems.push(`${s.name} leaves the clear region`);
    drawn?.remove(); drawn = null;
    if (draw) {
      const ns = 'http://www.w3.org/2000/svg', svg = drawn = document.createElementNS(ns, 'svg');
      svg.setAttribute('style', 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:60');
      const rect = (r: Rect, c: string, dash = ''): void => {
        const e = document.createElementNS(ns, 'rect');
        for (const [k, v] of Object.entries({ x: r.x, y: r.y, width: r.w, height: r.h })) e.setAttribute(k, String(v));
        e.setAttribute('style', `fill:none;stroke:${c};stroke-width:3;${dash ? `stroke-dasharray:${dash}` : ''}`);
        svg.appendChild(e);
      };
      rect(C, '#99edff', '10 8');
      for (const p of b.panels) rect(p, '#ec0648');
      for (const s of [...subs, ...extra]) rect(s.r, '#7dff9a');
      for (const t of b.tags) rect(t, '#f2b45a');
      screen.root.appendChild(svg);
    }
    return { step: `${list[ci].id}`, ok: problems.length === 0, problems };
  },

  async keep(name: string): Promise<string> {
    if (!screen) return 'closed';
    const w = innerWidth, h = innerHeight, gl = renderer.domElement;
    const src = screen.root, clone = src.cloneNode(true) as HTMLElement;
    const a = src.querySelectorAll<HTMLElement | SVGElement>('*'), b = clone.querySelectorAll<HTMLElement | SVGElement>('*');
    a.forEach((n, i) => {
      const cs = getComputedStyle(n), d = b[i] as HTMLElement;
      if (!d?.style) return;
      d.style.opacity = cs.opacity; d.style.transform = cs.transform; d.style.transition = 'none'; d.style.animation = 'none';
      if (n instanceof HTMLInputElement) d.setAttribute('value', n.value);
    });
    for (const p of clone.querySelectorAll<HTMLElement>('.wipe .pic')) {
      const url = /url\("?([^")]+)"?\)/.exec(p.style.backgroundImage)?.[1];
      if (!url) continue;
      const b = await (await fetch(url)).blob();
      p.style.backgroundImage = `url(${await new Promise<string>((ok) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.readAsDataURL(b); })})`;
    }
    const css = `${await fonts()}\n${[...document.querySelectorAll('style')].map((s) => s.textContent).join('\n').replace(/@font-face\s*{[^}]*}/g, '')}`;
    const html = new XMLSerializer().serializeToString(clone);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><foreignObject x="0" y="0" width="100%" height="100%">`
      + `<div xmlns="http://www.w3.org/1999/xhtml" style="position:relative;width:${w}px;height:${h}px;overflow:hidden"><style>${css}</style>${html}</div></foreignObject></svg>`;
    const pic = new Image();
    pic.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
    await pic.decode();
    const out = document.createElement('canvas');
    out.width = w; out.height = h;
    const g = out.getContext('2d')!;
    paint();
    g.drawImage(gl, 0, 0, w, h);
    g.drawImage(pic, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((ok) => out.toBlob(ok, 'image/jpeg', 0.9));
    if (!blob) return 'no picture';
    return (await fetch(`/__shot?name=${encodeURIComponent(name)}`, { method: 'POST', body: blob })).text();
  },
};
