import { Input } from '../core/input';
import { GRADE, Post, camera, renderer } from '../engine/post';
import { Sky } from '../engine/sky';
import { Look } from '../engine/look';
import { Fx } from '../fx';
import { Game } from '../game/game';
import { Match } from '../game/match';
import { Ball } from '../play/ball';
import { Eye } from '../play/eye';
import { HERO_LIGHT, HERO_LOOK } from '../play/herolight';
import { Meter } from '../play/meter';
import { NET } from '../world/chain';
import { Court } from '../world/court';
import { Solid } from '../world/solid';
import { Screens, UI } from '../ui';
import { Challenge } from '../ui/challenge';
import { keep as keepPage } from '../ui/keep';
import { Cine } from '../cine';
import { Sim } from './sim';

type V3 = [number, number, number];

export function install(dev: { hold: boolean } & Record<string, unknown>, canvas: HTMLCanvasElement): void {
  Object.assign(Screens, { keep: keepPage });
  const h = Object.assign(dev, { lock: false, view: null as null | [V3, V3, number] });
  const aim = (): void => {
    const v = h.view;
    if (!v) return;
    camera.position.set(...v[0]); camera.fov = v[2]; camera.updateProjectionMatrix(); camera.lookAt(...v[1]);
  };
  const run = (seconds: number, step = 1 / 60): void => {
    for (let t = 0; t < seconds - 1e-6; t += step) Game.frame(step);
    if (h.lock) { Eye.at.x = Game.hero.pos.x; Eye.at.z = Game.hero.pos.z; Eye.frame(0, Game.time); }
    aim();
    Post.render(Game.time);
  };
  Object.assign(dev, {
    Game, Match, Ball, Court, Eye, Input, Post, GRADE, Solid, Sky, Meter, camera, NET, UI, Screens, Fx, HERO_LIGHT, HERO_LOOK, Look, Challenge,
    sim: Sim, Cine, run, aim,
    strip(n: number, gap: number, cols = 4, each?: (i: number) => void, crop = 1, cy = 0.5): void {
      let sheet = document.getElementById('strip') as HTMLCanvasElement | null;
      if (!sheet) { sheet = document.createElement('canvas'); sheet.id = 'strip'; sheet.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;object-fit:contain;z-index:9;background:#111'; document.body.appendChild(sheet); }
      const rows = Math.ceil(n / cols), w = 1600 / cols, ht = (w * canvas.height) / canvas.width;
      sheet.width = 1600; sheet.height = Math.round(rows * ht);
      const c = sheet.getContext('2d')!, sw = canvas.width * crop, sh = canvas.height * crop;
      for (let i = 0; i < n; i++) {
        each?.(i); run(gap);
        c.drawImage(canvas, (canvas.width - sw) / 2, Math.min(canvas.height - sh, Math.max(0, canvas.height * cy - sh / 2)), sw, sh, (i % cols) * w, Math.floor(i / cols) * ht, w, ht);
      }
    },
    async keep(name: string): Promise<string> {
      const from = (document.getElementById('strip') as HTMLCanvasElement | null) ?? canvas;
      if (from === canvas) Post.render(Game.time);
      const blob = await new Promise<Blob | null>((done) => from.toBlob(done, 'image/jpeg', 0.9));
      if (!blob) return 'no picture';
      return (await fetch(`/__shot?name=${name}`, { method: 'POST', body: blob })).text();
    },
    look(from: V3, to: V3, fov = 42): void {
      h.hold = true; h.view = [from, to, fov];
      aim();
      Post.render(Game.time);
    },
    clear(): void { document.getElementById('strip')?.remove(); },
  });
  Object.defineProperties(dev, {
    Player: { get: () => Game.hero, enumerable: true },
    renderer: { get: () => renderer, enumerable: true },
  });
  Object.assign(window, { hoops: dev });
}
