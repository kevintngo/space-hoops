import { Input } from './core/input';
import { Sound } from './core/sound';
import { Post, camera, renderer, scene } from './engine/post';
import { Loads } from './engine/surfaces';
import { Game } from './game/game';
import { Cues } from './game/cues';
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
  await Game.enter(0);
  Loading.stage(0.85);
  Game.hero.body.toon(1);
  Game.rival?.body.toon(Game.hero.body.look.uToon.value);
  window.addEventListener('resize', () => Post.resize());
  Game.frame(1 / 60);
  renderer.compile(scene, camera);
  Screens.init(canvas);
  Challenge.init();

  let last = performance.now();
  const loop = (now: number): void => {
    if (!Screens.draw(now)) { requestAnimationFrame(loop); return; }
    const dt = Math.min((now - last) / 1000, 1 / 20);
    last = now;
    if (dt > 0 && !dev.hold && !UI.paused) { Game.frame(dt); if (UI.started) Post.pace(dt); Post.render(Game.time); }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  Cine.init();
  void import('./show/gate').then((m) => m.Gate.init(dev));
  if (import.meta.env.DEV) void import('./dev/hoops').then((m) => m.install(dev, canvas));
  Cues.start(() => renderer.info.render.frame);
  void Loading.done(() => renderer.info.render.frame);
}

const dev: { hold: boolean } & Record<string, unknown> = { hold: false };

start().catch((e) => { console.error(e); Loading.fail('The game could not start.', 'Reload the page to try again; if it keeps happening, try another browser.', String(e)); });
