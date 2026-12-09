// Space Hoops. One ball, one hoop, and a ladder of home courts to win on.
//
//   W A S D   move (Shift: sprint)        mouse drag   look round, wheel: nearer / farther
//   E         hold to shoot, let go on the green mark
//   Space     dunk or lay up near the rim, jump anywhere else
//   Z / C     ball to the left / right hand (the hand it is in already: hesitate; twice: spin)
//   X         step back                   R            pump fake
//   Esc / P   pause menu: controls, settings, restart (ui/)
//
//   ?rung=1   start on another rung of the ladder (game/ladder.ts)
//   ?level=ice   play one level by name (levels/index.ts), whether or not the ladder has a rung for it
//   ?toon=0   the hero lit as everything else is (as he comes he is drawn a little: a step of light and shade, a line round him)
import { Input } from './core/input';
import { Sound } from './core/sound';
import { GRADE, Post, camera, renderer, scene } from './engine/post';
import { Sky } from './engine/sky';
import { Loads } from './engine/surfaces';
import { Fx } from './fx';
import { Game } from './game/game';
import { Cues } from './game/cues';
import { LADDER } from './game/ladder';
import { LEVELS } from './levels';
import { Match } from './game/match';
import { Ball } from './play/ball';
import { Eye } from './play/eye';
import { HERO_LIGHT, HERO_LOOK } from './play/herolight';
import { Look } from './engine/look';
import { Meter } from './play/meter';
import { NET } from './world/chain';
import { Court } from './world/court';
import { Solid } from './world/solid';
import { Screens, UI } from './ui';
import { Loading } from './ui/loading';
import { Challenge } from './ui/challenge';
import { Cine } from './cine';

const canvas = document.getElementById('gl') as HTMLCanvasElement;

async function start(): Promise<void> {
  if (!Post.init(canvas)) { Loading.fail('This browser cannot draw the game.', 'It needs WebGL 2: try a current Chrome, Firefox, Safari or Edge, with hardware acceleration turned on.', 'WebGL 2 is not available'); return; }
  Input.init(canvas);
  Sound.init();
  Loading.start(() => 0.8 * (Loads.got / Math.max(Loads.asked, 12)));
  await Game.boot();
  // (a level asked for by name becomes the whole ladder: for looking at one that has no rung)
  const named = new URLSearchParams(location.search).get('level');
  if (named && LEVELS[named]) LADDER.splice(0, LADDER.length, { level: named, rival: null, to: 11 });
  const asked = Number(new URLSearchParams(location.search).get('rung') ?? 0);
  await Game.enter(asked >= 0 && asked < LADDER.length ? asked : 0);
  Loading.stage(0.85);
  // (he is drawn, a little, unless the address says otherwise)
  Game.hero.body.toon(Number(new URLSearchParams(location.search).get('toon') ?? 1));
  Game.rival?.body.toon(Game.hero.body.look.uToon.value);
  window.addEventListener('resize', () => Post.resize());
  // everything is built and compiled before the curtain lifts
  Game.frame(1 / 60);
  renderer.compile(scene, camera);
  // the title, the HUD, the menus (ui/)
  Screens.init(canvas);
  Challenge.init();

  let last = performance.now();
  const loop = (now: number): void => {
    // (the title, with nobody playing yet: drawn 30 times a second, and not at all once the page is hidden or left idle)
    if (!Screens.draw(now)) { requestAnimationFrame(loop); return; }
    const dt = Math.min((now - last) / 1000, 1 / 20);
    last = now;
    // (paused, nothing moves and nothing is drawn; the clock goes on being read, so it comes back without a jump)
    if (dt > 0 && !dev.hold && !UI.paused) { Game.frame(dt); if (UI.started) Post.pace(dt); Post.render(Game.time); }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  Object.assign(window, { hoops: dev });
  // (the cut scenes: the opening, and the challenge; src/cine)
  Cine.init(dev);
  void import('./show/gate').then((m) => m.Gate.init(dev));
  // (the test bench for one-on-one, src/dev/sim.ts: only on the dev server)
  if (import.meta.env.DEV) void import('./dev/sim').then((m) => Object.assign(dev, { sim: m.Sim }));
  // (the recorded sounds load once the title has been drawn, and the game's calls get their cues: game/cues.ts)
  Cues.start(() => renderer.info.render.frame);
  // (the loading screen lifts once the title's first picture is drawn)
  void Loading.done(() => renderer.info.render.frame);
}

// For looking at it from the console, and for testing without a hand on the keys.
const dev = {
  Game, Match, Ball, Court, Eye, Input, Post, GRADE, Solid, Sky, Meter, camera, NET, UI, Screens, Fx, HERO_LIGHT, HERO_LOOK, Look, Challenge,
  get Player() { return Game.hero; },
  get renderer() { return renderer; },
  /** stop the clock: the game then moves only when run() is called */
  hold: false,
  /** run the game on by so many seconds, and draw */
  /** keep the eye dead on him while run() draws (it follows a little late otherwise, and a sprint leaves the picture) */
  lock: false,
  run(seconds: number, step = 1 / 60): void {
    for (let t = 0; t < seconds - 1e-6; t += step) Game.frame(step);
    if (this.lock) { Eye.at.x = Game.hero.pos.x; Eye.at.z = Game.hero.pos.z; Eye.frame(0, Game.time); }
    this.aim();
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
  /** where the pictures are taken from, in place of the eye that follows him: from, to, and how wide (null: the eye) */
  view: null as null | [[number, number, number], [number, number, number], number],
  aim(): void {
    const v = this.view;
    if (!v) return;
    camera.position.set(...v[0]); camera.fov = v[2]; camera.updateProjectionMatrix(); camera.lookAt(...v[1]);
  },
  /** Look from one place at another, the clock stopped, and draw: for a picture of something the eye does not go to. */
  look(from: [number, number, number], to: [number, number, number], fov = 42): void {
    this.hold = true; this.view = [from, to, fov];
    this.aim();
    Post.render(Game.time);
  },
  /** take the sheet away */
  clear(): void { document.getElementById('strip')?.remove(); },
};

start().catch((e) => { console.error(e); Loading.fail('The game could not start.', 'Reload the page to try again; if it keeps happening, try another browser.', String(e)); });
