import { Vector3 } from 'three';
import { Input } from '../core/input';
import { Look } from '../engine/look';
import { GRADE, Post, camera } from '../engine/post';
import { Fx } from '../fx';
import { Free } from '../game/free';
import { Game, type Stage } from '../game/game';
import { Match } from '../game/match';
import { Rules } from '../game/rules';
import { Ball } from '../play/ball';
import { ASKS, Baller, SHOT, type Intent } from '../play/baller';
import { Defence } from '../play/defence';
import { Eye } from '../play/eye';
import { Shot } from '../ui/shot';
import { UI } from '../ui/state';
import { Gate } from './gate';
import { Court } from '../world/court';

export type Move = 'cross' | 'spin' | 'back' | 'pump' | 'shoot' | 'perfect' | 'dunk' | 'layup' | 'jump';
type LookKey = keyof typeof Look;

interface Saved {
  stage: Stage; locked: boolean; pilot: typeof Game.pilot; drill: boolean;
  paused: boolean; off: boolean; ring: boolean; toon: number; side: 0 | 1;
  hero: { x: number; z: number; yaw: number; has: boolean };
  rival: { x: number; z: number; yaw: number } | null;
  look: Record<string, unknown>;
  grade: { exposure: number; vignette: number; soft: number; bloom: number; focus: [number, number] };
  cam: { p: Vector3; q: [number, number, number, number]; fov: number };
  before: typeof Post.before;
}

const quiet = (o: Intent): void => { o.x = 0; o.z = 0; o.sprint = false; o.shoot = false; for (const k of ASKS) o.tap[k] = false; };
const PLAN: Record<Move, string[]> = {
  cross: ['other'], spin: ['same', 'same'], back: ['back'], pump: ['pump'], shoot: ['miss'], perfect: ['perfect'],
  dunk: ['jump'], layup: ['jump'], jump: ['jump'],
};
const LOOK_KEYS = Object.keys(Look).filter((k) => typeof (Look as Record<string, unknown>)[k] === 'boolean' || typeof (Look as Record<string, unknown>)[k] === 'number') as LookKey[];

export const Director = {
  goal: null as null | { x: number; z: number; fx: number; fz: number; run: boolean },
  ask: null as Move | null,
  held: 0,
  hold: false,
  aim: 0,
  wait: 0,

  pilot(out: Intent, dt: number): void {
    const h = Game.hero;
    quiet(out);
    if (this.hold) {
      this.held += dt;
      out.shoot = h.act === 'shoot' && !h.let ? (h.t + dt) / SHOT.FILL < this.aim : false;
      if (h.act !== 'shoot' || h.let) { if (this.held > 0.12) this.hold = false; }
      return;
    }
    const g = this.goal;
    if (g) {
      const dx = g.x - h.pos.x, dz = g.z - h.pos.z, d = Math.hypot(dx, dz);
      if (d > 0.12) {
        const k = Math.min(1, d / 1.2);
        out.x = (dx / d) * k; out.z = (dz / d) * k; out.sprint = g.run && d > 2;
        h.faceTo = null;
      } else {
        h.faceTo = Math.atan2(g.fx - h.pos.x, g.fz - h.pos.z);
      }
    }
    if (this.ask) { this.queue = PLAN[this.ask].slice(); this.ask = null; }
    this.wait -= dt;
    if (!this.queue.length || this.wait > 0 || h.act !== 'free' || h.pos.y > 0.01) return;
    const k = this.queue.shift()!;
    if (!h.has && k !== 'back') Free.hand();
    if (k === 'perfect' || k === 'miss') {
      out.shoot = true; out.tap.shoot = true; this.hold = true; this.held = 0; h.faceTo = null;
      this.aim = k === 'perfect' ? SHOT.SWEET : SHOT.SWEET + 0.2;
    } else if (k === 'same') out.tap[h.hand > 0 ? 'left' : 'right'] = true;
    else if (k === 'other') out.tap[h.hand > 0 ? 'right' : 'left'] = true;
    else { if (k === 'jump') h.faceTo = null; out.tap[k] = true; }
    this.wait = 0.05;
  },
  queue: [] as string[],

  reset(): void { this.goal = null; this.ask = null; this.hold = false; this.queue = []; this.wait = 0; },
};

let saved: Saved | null = null;
/** the players, the ball and the game held still (Stagehand.pose): the presentation still draws */
let frozen = false;

export const Stagehand = {
  get on(): boolean { return saved !== null; },

  take(was: { paused: boolean; off: boolean } = { paused: UI.paused, off: Input.off }): void {
    const h = Game.hero, r = Game.rival;
    const g = GRADE, q = camera.quaternion;
    saved = {
      stage: Game.stage, locked: Game.locked, pilot: Game.pilot, drill: Game.drill,
      paused: was.paused, off: was.off, side: Match.phase === 'dead' ? Rules.next : Match.ball, ring: h.ring, toon: h.body.look.uToon.value,
      hero: { x: h.pos.x, z: h.pos.z, yaw: h.yaw, has: h.has },
      rival: r ? { x: r.pos.x, z: r.pos.z, yaw: r.yaw } : null,
      look: Object.fromEntries(LOOK_KEYS.map((k) => [k, (Look as Record<string, unknown>)[k]])),
      grade: { exposure: g.uExposure.value, vignette: g.uVignette.value, soft: g.uSoft.value, bloom: g.uBloom.value, focus: [g.uFocus.value.x, g.uFocus.value.y] },
      cam: { p: camera.position.clone(), q: [q.x, q.y, q.z, q.w], fov: camera.fov },
      before: Post.before,
    };
    UI.paused = true; Input.off = true; Input.release();
    Shot.cancel();
    Gate.hush(true);
    const duel = Game.stage === 'match' || Game.stage === 'after';
    Game.stage = 'show';
    Game.locked = false; Game.drill = false; Game.offer = false;
    Game.pilot = (out, dt) => Director.pilot(out, dt);
    Director.reset();
    h.ring = false; h.faceTo = null;
    if (r && duel) {
      Free.stow();
      r.foe = null; h.foe = null; Eye.other = null; Defence.shooter = null;
      h.press = r.press = 0; h.guard = r.guard = 0; h.beaten = r.beaten = 0; r.faceTo = null;
      Free.deal(); Free.hand();
    }
    if (r && !Free.on) Free.deal();
    if (!h.has && !Ball.held) Free.hand();
    Look.focus = false; Look.frame = false; Look.life = false; Look.motes = false; Look.streak = false;
  },

  balls(hero: boolean, rival: boolean): void {
    Free.stow();
    if (rival) Free.deal();
    if (hero) Free.hand();
  },

  give(from: 'title' | 'menu'): void {
    frozen = false;
    const s = saved;
    if (!s) return;
    saved = null;
    const h = Game.hero, r = Game.rival;
    Director.reset();
    Fx.test('stop');
    for (const k of LOOK_KEYS) (Look as Record<string, unknown>)[k] = s.look[k];
    const g = GRADE;
    g.uExposure.value = s.grade.exposure; g.uVignette.value = s.grade.vignette; g.uSoft.value = s.grade.soft; g.uBloom.value = s.grade.bloom;
    g.uFocus.value.set(s.grade.focus[0], s.grade.focus[1]);
    h.body.toon(s.toon); r?.body.toon(s.toon);
    h.ring = s.ring;
    Game.pilot = s.pilot; Game.locked = s.locked; Game.drill = s.drill;
    Post.before = s.before;
    if (s.stage === 'title' || s.stage === 'intro') {
      Game.stage = 'title';
      const T = Game.marks.title;
      if (!h.has) Free.hand();
      Game.stand(0, T.x, T.z, T.faceX, T.faceZ);
      if (r) { Game.stand(1, 2.6, 3.4, 0, 0); Free.deal(); }
      Game.dribbleAt = Game.time + 1.5;
    } else if (s.stage === 'match' && r) {
      Free.stow();
      Game.stage = 'match';
      r.faceTo = null; h.faceTo = null; r.foe = h; h.foe = r; Eye.other = r;
      Ball.mesh.visible = true;
      Rules.check(s.side);
    } else if (s.stage === 'after' && r) {
      Game.stage = 'after';
      Game.toFree();
    } else {
      Game.stage = s.stage === 'show' ? 'free' : s.stage;
      if (!h.has) Free.hand();
      Game.stand(0, s.hero.x, s.hero.z, s.hero.x + Math.sin(s.hero.yaw), s.hero.z + Math.cos(s.hero.yaw));
      if (r && s.rival) { Game.stand(1, s.rival.x, s.rival.z, s.rival.x + Math.sin(s.rival.yaw), s.rival.z + Math.cos(s.rival.yaw)); Free.deal(); }
      Game.freeAt = Game.time - 99;
      if (r) { Match.phase = 'free'; Match.fresh = false; }
    }
    h.vel.set(0, 0, 0); h.faceTo = null;
    camera.position.copy(s.cam.p); camera.quaternion.set(...s.cam.q); camera.fov = s.cam.fov; camera.updateProjectionMatrix();
    Eye.snap();
    Gate.hush(false);
    Input.release();
    UI.paused = from === 'menu' ? true : s.paused;
    Input.off = from === 'menu' ? true : s.off;
    if (from === 'title') { UI.paused = false; Input.off = true; }
    Game.frame(1 / 120);
  },

  frame(dt: number): void { if (!frozen) Game.frame(dt); },
  /** (a step's own) Set something going, run the game on from there for `secs` (at 1/60 s, at once), and hold it
   *  there: a frozen moment. Until `unfreeze` (and on `give`) nothing on the court moves. */
  pose(setup: () => void, secs: number): void {
    frozen = false;
    setup();
    for (let t = 0; t < secs - 1e-6; t += 1 / 60) Game.frame(1 / 60);
    frozen = true;
  },
  unfreeze(): void { frozen = false; },

  heroAt(x: number, z: number, fx: number, fz: number): void {
    Director.goal = null; Director.ask = null;
    Game.stand(0, x, z, fx, fz);
    Game.hero.faceTo = Math.atan2(fx - x, fz - z);
  },
  heroGo(x: number, z: number, fx: number, fz: number, run = false): void { Director.goal = { x, z, fx, fz, run }; },
  rivalAt(x: number, z: number, fx: number, fz: number): void {
    const r = Game.rival;
    if (!r) return;
    Game.drill = false;
    Game.stand(1, x, z, fx, fz);
    r.faceTo = Math.atan2(fx - x, fz - z);
  },
  move(m: Move): void { Director.ask = m; },
  /** (a step's own) more for the hero after the Director, each frame (null: the Director alone, as the show has it) */
  steer(f: ((out: Intent, dt: number) => void) | null): void {
    if (!saved) return;
    Game.pilot = f ? (out, dt) => { Director.pilot(out, dt); f(out, dt); } : (out, dt) => Director.pilot(out, dt);
  },
  /** (a step's own) a mind for the rival: what he is asked to do each frame, written over the stillness the show gives
   *  him (null: he stands, as in the rest of the show) */
  mind(f: ((out: Intent, dt: number) => void) | null): void {
    const r = Game.rival;
    if (!r) return;
    // (he is shown the hero's ball, not his own put-away one, so his eyes, hands and contest go to it; he may not take it)
    if (f) r.frame = (dt, time) => {
      f(r.intent, dt);
      const swap = Free.swapped;
      if (swap) { Free.swap(); r.noPick = Math.max(r.noPick, 0.2); }
      try { Baller.prototype.frame.call(r, dt, time); } finally { if (swap) Free.swap(); }
    };
    else Reflect.deleteProperty(r, 'frame');
  },
  hero(): Baller { return Game.hero; },
  rival(): Baller | null { return Game.rival; },
  rim(): Vector3 { return new Vector3(0, Court.dims.rim.y, 0); },
};
