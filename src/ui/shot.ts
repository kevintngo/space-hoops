// The shot, as the player sees it, beside the shooter. An upright gauge (drawn on a canvas, so it stays crisp): a fill
// that rises while the shot is held, a bracketed window where to let go, and after the release a tick where it landed.
// Beside it, words on plates: the key to hold (a key cap that goes down with the key), HOLD, then RELEASE by the
// window, then how the release went and by how many milliseconds. It follows him on the screen, on the side away from
// the ball, smoothed so a kick of the camera does not shake it.
//
// What it shows comes from Meter (play/meter.ts): how full, where the window is, whether the shot is held, how it went.
import { Vector3 } from 'three';
import { Input } from '../core/input';
import { camera } from '../engine/post';
import { Game } from '../game/game';
import { Ball } from '../play/ball';
import { Meter } from '../play/meter';
import { UI } from './state';

type Kind = 'perfect' | 'near' | 'off';

/** The top of the gauge stands for this much fill (the shot goes by itself at 1.14: past the window there is room to be late). */
const TOP = 1.16;
/** The gauge's canvas (css px): its width, and the housing inside it. */
const W = 76, HX0 = 16, HX1 = 60, PAD = 4, INSET = 8;
/** How tall the hero stands (m), to find his head on the screen. */
const TALL = 1.3;
/** A player who has let go well this often is shown a quieter prompt (and a run of misses brings the full one back). */
const KNOWS = 4;
const C = { amber: '#ffb340', orange: '#ff7a3d', green: '#6ef29a', red: '#ff6b5a', cream: '#f3ead8', teal: '#4fd8c8' };

const _p = new Vector3();
/** the grain of brushed steel, laid over the housing (public/assets/ui/gunmetal.webp, made by tools/uiart.mjs) */
const grain = new Image();
grain.src = '/assets/ui/gunmetal.webp';
let grainPat: CanvasPattern | null = null;
let box: HTMLElement, cv: HTMLCanvasElement, g: CanvasRenderingContext2D, tag: HTMLElement, verdict: HTMLElement, say: HTMLElement, key: HTMLElement;
let H = 180, dpr = 1;
/** where it is drawn (smoothed), which side of him, and how visible it is (0..1) */
let sx = -1, sy = 0, side = 1, shown = 0;
/** what it is doing: nothing, offering the shot, the shot held, the release being told */
let mode: 'off' | 'idle' | 'hold' | 'told' = 'off';
let told = { kind: 'perfect' as Kind, fill: 0, ms: 0, t: 0 }, inT = 9, wasIn = false, clock = 0;
let shootBtn: HTMLElement | null = null, lastMode = 'off', echoed = '';

const sat = (x: number): number => Math.max(0, Math.min(1, x));

function capsule(x0: number, y0: number, x1: number, y1: number): void {
  const r = (x1 - x0) / 2;
  g.beginPath();
  g.moveTo(x0, y0 + r); g.arc(x0 + r, y0 + r, r, Math.PI, 0); g.lineTo(x1, y1 - r); g.arc(x0 + r, y1 - r, r, 0, Math.PI); g.closePath();
}
/** The height on the canvas of a fill. */
function yOf(f: number): number { const top = PAD + INSET + 6, bot = H - PAD - INSET - 6; return bot - sat(f / TOP) * (bot - top); }

/** Draw the gauge. `ghost`: shown as an offer, not a shot (dim, empty). */
function draw(fill: number, ghost: boolean): void {
  const calm = UI.calm, lo = Meter.lo, hi = Meter.hi, inWin = !ghost && mode === 'hold' && fill >= lo && fill <= hi;
  const near = ghost || mode !== 'hold' ? 0 : sat(1 - (lo - fill) / 0.3);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  g.clearRect(0, 0, W, H);
  g.lineCap = 'butt'; g.lineJoin = 'miter'; g.shadowBlur = 0;

  // the housing: a dark edge all round (so it stands off anything behind it), bevelled gunmetal, a lip of light on top
  capsule(HX0 - 2, PAD - 2, HX1 + 2, H - PAD + 2); g.fillStyle = 'rgba(0,0,0,0.85)'; g.fill();
  capsule(HX0, PAD, HX1, H - PAD);
  const metal = g.createLinearGradient(HX0, 0, HX1, 0);
  metal.addColorStop(0, '#59606b'); metal.addColorStop(0.18, '#3b4049'); metal.addColorStop(0.55, '#1b1e24'); metal.addColorStop(0.85, '#2c3139'); metal.addColorStop(1, '#4a505a');
  g.fillStyle = metal; g.fill();
  if (!grainPat && grain.complete && grain.naturalWidth) grainPat = g.createPattern(grain, 'repeat');
  if (grainPat) { g.save(); g.globalCompositeOperation = 'overlay'; g.globalAlpha = 0.2; g.fillStyle = grainPat; g.fill(); g.restore(); }
  g.strokeStyle = 'rgba(255,255,255,0.22)'; g.lineWidth = 1; g.stroke();
  // rivets, top and bottom
  for (const y of [PAD + 6, H - PAD - 6]) { g.beginPath(); g.arc((HX0 + HX1) / 2, y, 1.6, 0, Math.PI * 2); g.fillStyle = '#8a929c'; g.fill(); }

  // the slot: dark glass, sunk in
  const tx0 = HX0 + INSET, tx1 = HX1 - INSET, ty0 = PAD + INSET + 4, ty1 = H - PAD - INSET - 4;
  capsule(tx0, ty0, tx1, ty1);
  const glass = g.createLinearGradient(tx0, 0, tx1, 0);
  glass.addColorStop(0, '#020305'); glass.addColorStop(0.5, '#0a0d12'); glass.addColorStop(1, '#05070a');
  g.fillStyle = glass; g.fill();
  g.save(); g.clip();

  // the scale: a notch every tenth
  g.fillStyle = 'rgba(243,234,216,0.28)';
  for (let i = 1; i < 11; i++) { const y = Math.round(yOf(i / 10 * TOP)) + 0.5; g.fillRect(tx0, y, 4, 1); g.fillRect(tx1 - 4, y, 4, 1); }

  // the window: hatched, so it is a shape and not only a colour
  const y0 = yOf(lo), y1 = yOf(hi), breathe = calm ? 0 : 0.5 + 0.5 * Math.sin(clock * 14);
  g.fillStyle = `rgba(110,242,154,${ghost ? 0.22 : 0.2 + 0.25 * near + (inWin ? 0.25 : 0)})`;
  g.fillRect(tx0, y1, tx1 - tx0, y0 - y1);
  g.strokeStyle = `rgba(110,242,154,${ghost ? 0.4 : 0.45 + 0.35 * near})`; g.lineWidth = 1.5;
  g.beginPath();
  for (let x = tx0 - (y0 - y1); x < tx1; x += 5) { g.moveTo(x, y0); g.lineTo(x + (y0 - y1), y1); }
  g.stroke();

  // the fill: amber rising, green in the window, red past it
  if (!ghost && fill > 0) {
    // (once told, it keeps the colour of how it went)
    const fy = yOf(fill), tk = mode === 'told' ? told.kind : '';
    const good = inWin || tk === 'perfect', bad = (fill > hi && mode === 'hold') || tk === 'off';
    const col = good ? C.green : bad ? C.red : C.amber;
    const grad = g.createLinearGradient(0, ty1, 0, fy);
    grad.addColorStop(0, good ? '#2c9a57' : bad ? '#a8322a' : '#c4561f'); grad.addColorStop(1, col);
    g.fillStyle = grad; g.fillRect(tx0, fy, tx1 - tx0, ty1 - fy);
    // a shine down its left, and a hot leading edge
    g.fillStyle = 'rgba(255,255,255,0.18)'; g.fillRect(tx0 + 2, fy, 2, ty1 - fy);
    g.fillStyle = '#fff8e8'; g.fillRect(tx0, fy - 1, tx1 - tx0, 2.5);
    if (!calm) { g.shadowColor = col; g.shadowBlur = 10; g.fillRect(tx0, fy - 1, tx1 - tx0, 1); g.shadowBlur = 0; }
  }
  // the window's edges, over the fill too, so the mark never goes under it
  for (const y of [y0, y1]) { g.fillStyle = '#000'; g.fillRect(tx0, y - 2, tx1 - tx0, 4); g.fillStyle = ghost ? 'rgba(110,242,154,0.8)' : C.green; g.fillRect(tx0, y - 1, tx1 - tx0, 2); }
  if (!ghost && fill > hi) { g.fillStyle = 'rgba(110,242,154,0.18)'; g.fillRect(tx0, y1, tx1 - tx0, y0 - y1); }
  // the moment the fill comes into the window: a flash across it
  if (inT < 0.22 && mode === 'hold') { g.fillStyle = `rgba(235,255,240,${0.85 * (1 - inT / 0.22)})`; g.fillRect(tx0, y1, tx1 - tx0, y0 - y1); }
  g.restore();

  // the window's brackets, outside the housing on both sides: a slim [ ] with a chevron pointing in, that opens as the fill comes
  const open = ghost ? 0 : calm ? (inWin ? 2 : 0) : 3 * near * breathe + (inT < 0.2 ? 4 * (1 - inT / 0.2) : 0);
  const bc = ghost ? 'rgba(110,242,154,0.8)' : C.green, ym = (y0 + y1) / 2;
  for (const s of [-1, 1]) {
    // (once told, the right-hand chevron gives way to the tick, which may land just where it points)
    const x = s < 0 ? HX0 - 4 - open : HX1 + 4 + open, xi = s < 0 ? HX0 + 2 : HX1 - 2, c = x + s * 7, chev = !(s > 0 && mode === 'told');
    const path = (): void => { g.beginPath(); g.moveTo(xi, y1); g.lineTo(x, y1); g.lineTo(x, y0); g.lineTo(xi, y0); if (chev) { g.moveTo(c, ym - 6); g.lineTo(x + s * 1.5, ym); g.lineTo(c, ym + 6); } };
    g.strokeStyle = 'rgba(0,0,0,0.9)'; g.lineWidth = inWin ? 6 : 5; path(); g.stroke();
    g.strokeStyle = bc; g.lineWidth = inWin ? 3 : 2; path(); g.stroke();
  }

  // the release: a tick where it landed, pointing in from the right, in the colour of how it went (and a line across)
  if (mode === 'told') {
    // (black, then a white rim, then its colour: so it reads on the green of the window as well as anywhere else)
    const y = yOf(told.fill), col = told.kind === 'perfect' ? C.green : told.kind === 'near' ? C.amber : C.red;
    const tri = (x0: number, x1: number, h: number, c: string): void => { g.fillStyle = c; g.beginPath(); g.moveTo(x0, y); g.lineTo(x1, y - h); g.lineTo(x1, y + h); g.closePath(); g.fill(); };
    tri(HX1 - 6, W, 9.5, '#000'); tri(HX1 - 3, W - 1.5, 7.5, '#fff'); tri(HX1 + 1.5, W - 3.5, 4.5, col);
    g.fillStyle = '#000'; g.fillRect(tx0 - 2, y - 2.5, tx1 - tx0 + 4, 5);
    g.fillStyle = '#fff'; g.fillRect(tx0 - 1, y - 1.5, tx1 - tx0 + 2, 3);
    // on the mark: the whole gauge lights white, once, and fades
    const k = told.kind === 'perfect' ? sat(1 - told.t / 0.35) : 0;
    if (k > 0) { capsule(HX0, PAD, HX1, H - PAD); g.fillStyle = `rgba(200,255,220,${0.55 * k * k})`; g.fill(); }
  }
}

function size(): void {
  H = Math.round(Math.max(128, Math.min(240, innerHeight * 0.3)));
  dpr = Math.min(devicePixelRatio || 1, 2);
  cv.width = W * dpr; cv.height = H * dpr; cv.style.width = `${W}px`; cv.style.height = `${H}px`;
  box.style.height = `${H}px`;
}

/** Where on the screen (css px) a point of the world is. */
function screen(x: number, y: number, z: number): { x: number; y: number; ok: boolean } {
  _p.set(x, y, z).project(camera);
  return { x: (_p.x * 0.5 + 0.5) * innerWidth, y: (-_p.y * 0.5 + 0.5) * innerHeight, ok: _p.z < 1 };
}

export const Shot = {
  init(into: HTMLElement): void {
    box = document.createElement('div');
    box.className = 'shot';
    box.setAttribute('aria-hidden', 'true');
    box.innerHTML = `<canvas></canvas>
      <div class="s-tag"><span class="arr">◀</span><span class="w">Release</span></div>
      <div class="s-verdict"><span class="word"></span><span class="ms"></span></div>
      <div class="s-cue">${UI.touch ? '<span class="s-pill">Shoot</span>' : '<kbd class="s-key">E</kbd>'}<span class="say"><b>Hold</b> to shoot</span></div>`;
    into.appendChild(box);
    cv = box.querySelector('canvas')!; g = cv.getContext('2d')!;
    tag = box.querySelector('.s-tag')!; verdict = box.querySelector('.s-verdict')!;
    say = box.querySelector('.say')!; key = box.querySelector('.s-key, .s-pill')!;
    size();
    addEventListener('resize', size);
    shootBtn = document.querySelector('.tbtn.shoot');

    Meter.onRelease = (kind) => {
      const ms = Math.round(((Meter.fill - Meter.mid) / Math.max(Meter.rate, 0.1)) * 1000);
      told = { kind, fill: Meter.fill, ms, t: 0 };
      mode = 'told';
      const early = ms < 0, by = Math.abs(ms);
      const word = kind === 'perfect' ? 'Perfect' : kind === 'near' ? 'Good' : early ? 'Early' : 'Late';
      const how = kind === 'perfect' ? `on the mark · ${by} ms` : kind === 'near' ? `${early ? '▼' : '▲'} a touch ${early ? 'early' : 'late'} · ${by} ms`
        : `${early ? '▼' : '▲'} ${by} ms ${early ? 'early' : 'late'}`;
      verdict.dataset.k = kind;
      verdict.querySelector('.word')!.textContent = word;
      verdict.querySelector('.ms')!.textContent = how;
      verdict.classList.remove('pop'); void verdict.offsetWidth; verdict.classList.add('pop');
      // how well the player knows the shot: good releases quieten the prompt, misses bring it back
      const used = UI.prefs.used;
      used.shot = Math.max(0, Math.min(8, (used.shot ?? 0) + (kind === 'perfect' ? 1 : kind === 'near' ? 0.5 : -1.5)));
      UI.save();
    };
  },

  /** The shot is called off (a menu has opened while it was held): he comes down with the ball, nothing is thrown. */
  cancel(): void {
    const h = Game.hero;
    if (h.act === 'shoot' && !h.let) { h.pos.y = 0; h.start('land'); }
    if (mode === 'hold') mode = 'off';
  },

  frame(dt: number): void {
    clock += dt;
    const h = Game.hero, calm = UI.calm, knows = (UI.prefs.used.shot ?? 0) >= KNOWS;
    // what it should be doing
    if (mode === 'told' && (told.t += dt) > (told.kind === 'perfect' ? 1.05 : 0.9)) mode = 'off';
    // (a new shot cuts the telling short: one that has started filling afresh, not the frame of the release itself, when the
    // shot was still held as the game's frame began)
    if (mode === 'told' && Meter.held && told.t > 0.1 && Meter.fill < told.fill - 0.1) mode = 'hold';
    if (mode !== 'told') {
      const free = h.has && (h.act === 'free' || h.act === 'hesi' || h.act === 'cross' || h.act === 'land');
      mode = Meter.held ? 'hold' : free ? 'idle' : 'off';
    }
    const inWin = mode === 'hold' && Meter.fill >= Meter.lo && Meter.fill <= Meter.hi;
    if (inWin && !wasIn) inT = 0;
    wasIn = inWin; inT += dt;

    // how much of it shows: the whole thing for a shot; as an offer, a ghost of it (or only the key, once he knows)
    const want = mode === 'off' ? 0 : 1;
    shown += (want - shown) * (calm ? 1 : 1 - Math.exp(-(want ? 16 : 9) * dt));
    box.dataset.mode = mode;
    box.classList.toggle('knows', knows && mode === 'idle');
    box.classList.toggle('in', inWin);
    box.classList.toggle('late', mode === 'hold' && Meter.fill > Meter.hi);
    box.classList.toggle('calm', calm);
    box.style.opacity = shown.toFixed(3);
    if (shown < 0.01 && mode === 'off') { box.style.visibility = 'hidden'; this.echo(0, false); return; }
    box.style.visibility = 'visible';

    // the words: HOLD, then RELEASE by the window as the fill comes to it
    const fill = mode === 'hold' ? Meter.fill : 0, near = mode === 'hold' ? sat(1 - (Meter.lo - fill) / 0.3) : 0;
    const held = mode === 'hold' || (!UI.touch && !!Input.keys.shoot);
    key.classList.toggle('down', held);
    say.innerHTML = mode === 'hold' ? (inWin ? '<b>Release</b> now' : fill > Meter.hi ? '<b>Late</b> · let go' : '<b>Hold</b> …') : knows ? 'Shoot' : '<b>Hold</b> to shoot';
    const winMid = (yOf(Meter.lo) + yOf(Meter.hi)) / 2;
    tag.style.top = `${winMid}px`;
    // (the tag is never faded part way: text at part opacity loses its contrast; nearness shows as a glow round it)
    tag.style.opacity = mode === 'told' || (mode === 'idle' && knows) ? '0' : '1';
    box.classList.toggle('near', near > 0.6 && !inWin);
    tag.querySelector('.w')!.textContent = inWin ? 'Release!' : 'Release';
    verdict.style.top = `${yOf(told.fill)}px`;
    verdict.style.opacity = mode === 'told' ? String(sat((1.05 - told.t) / 0.2)) : '0';

    // the gauge itself
    // (as an offer, the ghost of it only while the prompt is in full: a player who knows the shot sees just the key until E goes down)
    if (mode === 'told') draw(told.fill, false);
    else if (mode === 'idle' && knows) g.clearRect(0, 0, cv.width, cv.height);
    else draw(fill, mode === 'idle');
    this.echo(mode === 'hold' ? sat(fill / Meter.hi) : 0, inWin);

    // where: beside him, on the side away from the ball, kept on the screen and clear of the hoop
    // (from the ground under him, not his feet: the gauge stays put while he rises into the shot)
    const feet = screen(h.pos.x, 0, h.pos.z), head = screen(h.pos.x, TALL, h.pos.z);
    if (!feet.ok) { lastMode = mode; return; }
    const body = Math.max(40, feet.y - head.y), reach = body * 0.36 + 12;
    const ball = screen(Ball.pos.x, Ball.pos.y, Ball.pos.z);
    // (on a narrow screen the words stack above and below the gauge rather than beside it)
    const narrow = innerWidth < 560, wide = narrow ? 64 : W + 150, m = 12, prefer = UI.touch ? -1 : 1;
    box.classList.toggle('narrow', narrow);
    // the side: his right as it is seen, unless the screen's edge is there; decided as a shot begins (away from the ball if
    // it is out wide on that side) and then kept, so a crossover or a kick of the eye never flicks it across
    if (mode === 'hold' && lastMode !== 'hold' && (ball.x - feet.x) * side > reach * 0.7) side = -side as 1 | -1;
    if (mode !== 'hold' && mode !== 'told') {
      if (feet.x + reach + wide > innerWidth - m) side = -1;
      else if (feet.x - reach - wide < m) side = 1;
      else if (mode === 'idle') side = prefer;
    }
    lastMode = mode;
    let x = side > 0 ? feet.x + reach : feet.x - reach - W;
    let y = (feet.y + head.y) / 2 - H * 0.55;
    const edge = narrow ? 48 : 0, below = narrow ? 64 : 40, above = narrow ? 64 + 56 : 64;
    // (with thumbs on the glass, clear of the stick's corner and of the buttons)
    const floor = UI.touch ? innerHeight - (narrow ? 200 : 120) : innerHeight - m;
    x = Math.max(m + edge, Math.min(innerWidth - W - m - edge, x));
    y = Math.max(m + above, Math.min(floor - H - below, y));
    box.classList.toggle('left', side < 0);
    // smoothed: it follows him, but not every shake of the eye
    if (sx < 0 || Math.hypot(x - sx, y - sy) > 260) { sx = x; sy = y; }
    else { const k = 1 - Math.exp(-14 * dt); sx += (x - sx) * k; sy += (y - sy) * k; }
    box.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0)`;
  },

  /** The touch Shoot button echoes the charge: a bar fills along it, and it turns green in the window. */
  echo(k: number, inWin: boolean): void {
    if (!shootBtn) return;
    shootBtn.style.setProperty('--charge', k.toFixed(3));
    shootBtn.classList.toggle('in', inWin);
    const word = inWin ? 'Release' : 'Shoot';
    if (word !== echoed) { (shootBtn.querySelector('.lbl') ?? shootBtn).textContent = word; echoed = word; }
  },
};
