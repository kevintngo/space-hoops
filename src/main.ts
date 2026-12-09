// Sundown Hoops. One ball, one hoop, and a ladder of home courts to win on.
//
//   W A S D   move (Shift: sprint)        mouse drag   look round, wheel: nearer / farther
//   E         hold to shoot, let go on the green mark
//   Space     dunk or lay up near the rim, jump anywhere else
//   Z / C     ball to the left / right hand (the hand it is in already: hesitate; twice: spin)
//   X         step back                   R            pump fake
//
//   ?rung=1   start on another rung of the ladder (game/ladder.ts)      ?meter=0   no shot ring
//   ?toon=0   the hero lit as everything else is (as he comes he is drawn a little: a step of light and shade, a line round him)
import { Input } from './core/input';
import { Sound } from './core/sound';
import { GRADE, Post, camera, renderer, scene } from './engine/post';
import { Sky } from './engine/sky';
import { Loads } from './engine/surfaces';
import { Game } from './game/game';
import { LADDER } from './game/ladder';
import { Match } from './game/match';
import { Ball } from './play/ball';
import { Eye } from './play/eye';
import { Meter } from './play/meter';
import { Court } from './world/court';
import { Solid } from './world/solid';

const canvas = document.getElementById('gl') as HTMLCanvasElement;
const boot = document.getElementById('boot') as HTMLElement, bar = document.getElementById('bar') as HTMLElement;

async function start(): Promise<void> {
  if (!Post.init(canvas)) { boot.title = 'This needs WebGL 2.'; return; }
  Input.init(canvas);
  Sound.init();
  const tick = window.setInterval(() => { bar.style.width = `${Math.round((Loads.got / Math.max(Loads.asked, 12)) * 100)}%`; }, 80);
  await Game.boot();
  const asked = Number(new URLSearchParams(location.search).get('rung') ?? 0);
  await Game.enter(asked >= 0 && asked < LADDER.length ? asked : 0);
  // (he is drawn, a little, unless the address says otherwise)
  Game.hero.body.toon(Number(new URLSearchParams(location.search).get('toon') ?? 1));
  window.addEventListener('resize', () => Post.resize());
  // everything is built and compiled before the curtain lifts
  Game.frame(1 / 60);
  renderer.compile(scene, camera);
  window.clearInterval(tick);
  bar.style.width = '100%';
  boot.classList.add('done');

  let last = performance.now();
  const loop = (now: number): void => {
    const dt = Math.min((now - last) / 1000, 1 / 20);
    last = now;
    if (dt > 0 && !dev.hold) { Game.frame(dt); Post.pace(dt); Post.render(Game.time); }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  Object.assign(window, { hoops: dev });
}

// For looking at it from the console, and for testing without a hand on the keys.
const dev = {
  Game, Match, Ball, Court, Eye, Input, Post, GRADE, Solid, Sky, Meter,
  get Player() { return Game.hero; },
  /** stop the clock: the game then moves only when run() is called */
  hold: false,
  /** run the game on by so many seconds, and draw */
  /** keep the eye dead on him while run() draws (it follows a little late otherwise, and a sprint leaves the picture) */
  lock: false,
  run(seconds: number, step = 1 / 60): void {
    for (let t = 0; t < seconds - 1e-6; t += step) Game.frame(step);
    if (this.lock) { Eye.at.x = Game.hero.pos.x; Eye.at.z = Game.hero.pos.z; Eye.frame(0, Game.time); }
    Post.render(Game.time);
  },
  /** A sheet of pictures, one every `gap` seconds, laid over the page: what he does over a second or two, at a glance.
   *  `each` is called before every picture (to press and let go of keys). */
  strip(n: number, gap: number, cols = 4, each?: (i: number) => void, crop = 1, cy = 0.5): void {
    let sheet = document.getElementById('strip') as HTMLCanvasElement | null;
    if (!sheet) { sheet = document.createElement('canvas'); sheet.id = 'strip'; sheet.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;object-fit:contain;z-index:9;background:#111'; document.body.appendChild(sheet); }
    const rows = Math.ceil(n / cols), w = 1600 / cols, h = (w * canvas.height) / canvas.width;
    sheet.width = 1600; sheet.height = Math.round(rows * h);
    const c = sheet.getContext('2d')!, sw = canvas.width * crop, sh = canvas.height * crop;
    for (let i = 0; i < n; i++) {
      each?.(i); this.run(gap);
      c.drawImage(canvas, (canvas.width - sw) / 2, Math.min(canvas.height - sh, Math.max(0, canvas.height * cy - sh / 2)), sw, sh, (i % cols) * w, Math.floor(i / cols) * h, w, h);
    }
  },
  /** Keep the sheet (or, with none up, the game's own picture) as art/review/shots/<name>.jpg. Only the dev server listens. */
  async keep(name: string): Promise<string> {
    const from = (document.getElementById('strip') as HTMLCanvasElement | null) ?? canvas;
    if (from === canvas) Post.render(Game.time);
    const blob = await new Promise<Blob | null>((done) => from.toBlob(done, 'image/jpeg', 0.9));
    if (!blob) return 'no picture';
    return (await fetch(`/__shot?name=${name}`, { method: 'POST', body: blob })).text();
  },
  /** take the sheet away */
  clear(): void { document.getElementById('strip')?.remove(); },
};

start().catch((e) => { console.error(e); boot.title = String(e); });
