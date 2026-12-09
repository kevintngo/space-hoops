// The game: which rung of the ladder is being played, who is on the court, and what happens each frame. Arriving at a
// rung loads its level (and, when it has one, its rival); winning it goes on to the next.
//
// With a rival, the game goes by stages: the title (he shoots round behind it), the opening scene once PLAY is pressed,
// free play (each with his own ball: game/free.ts) until the player challenges him, the challenge scene, the game
// itself, a few seconds of its result, and free play again. The scenes are another's (src/cine): they are told when
// to play through `Game.cuts`, and whatever they do, the state they leave is set here once they are done.
//
//   ?start=match   straight into a game when PLAY is pressed (as before free play was; for testing)
import type { MeshStandardMaterial } from 'three';
import { CAST, HERO, character } from '../cast';
import { Input } from '../core/input';
import { UI } from '../ui/state';
import { Sound } from '../core/sound';
import { GRADE, Post, camera, renderer, scene } from '../engine/post';
import { Sky } from '../engine/sky';
import { Fx } from '../fx';
import { level } from '../levels';
import { Ball } from '../play/ball';
import { ASKS, Baller, type Intent } from '../play/baller';
import { Mind, hands } from '../play/brain';
import { Defence } from '../play/defence';
import { Eye } from '../play/eye';
import { Figure } from '../play/figure';
import { Meter } from '../play/meter';
import { Court } from '../world/court';
import { Solid } from '../world/solid';
import { LADDER } from './ladder';
import { Free } from './free';
import { Match } from './match';
import { CHECK_A, CHECK_D, Rules } from './rules';
import { OFFER } from '../play/practice';

/** Where play stands, by stage (see the head of this file). */
export type Stage = 'title' | 'intro' | 'free' | 'challenge' | 'match' | 'after' | 'show';
/** how far the rival keeps from the player on the title and through the opening scene (m) */
const TITLE_ROOM = 5;
/** how long after PLAY he still keeps that room (s) */
const GRACE = 3;
/** ?start=match: no free play, a game at once */
const START = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('start');
function quiet(out: Intent): void { out.x = 0; out.z = 0; out.sprint = false; out.shoot = false; for (const k of ASKS) out.tap[k] = false; }

let veil: HTMLElement | null = null;
/** The curtain between two courts: the page goes dark (1) or clear (0), and says when it has. */
function curtain(to: number): Promise<void> {
  if (!veil) {
    veil = document.createElement('div');
    veil.style.cssText = 'position:fixed;inset:0;z-index:4;background:#05070d;opacity:0;pointer-events:none;transition:opacity 0.45s ease';
    document.body.appendChild(veil);
    void veil.offsetWidth;                  // (so the first darkening is a fade too)
  }
  veil.style.opacity = String(to);
  return new Promise((done) => window.setTimeout(done, 480));
}

export const Game = {
  hero: null as unknown as Baller,
  /** which rung of the ladder is being played */
  rung: 0,
  time: 0,
  /** a warm flush over the picture when a shot drops, and how long the ball has sat where it cannot be reached */
  glow: 0, lodged: 0,
  /** a level is being changed: nothing moves */
  busy: false,
  /** the rival on this rung (null: the court is the hero's alone), his mind, and every rival met so far, by name */
  rival: null as Baller | null,
  mind: null as Mind | null,
  met: {} as Record<string, Baller>,
  /** in place of the player's hands, another mind for the hero (the test harness, src/dev); and a fast run with nobody
   *  watching (nothing is drawn or posed: the harness) */
  pilot: null as ((out: Intent, dt: number, time: number) => void) | null,
  quick: false,
  /** which of the two moves first this frame (it changes every frame, so neither always reaches a loose ball first) */
  flip: false,

  // ---- the stages (read by the scenes, src/cine, and the screens) ----
  /** where things stand: 'title' | 'intro' | 'free' | 'challenge' | 'match' | 'after' */
  stage: 'title' as Stage,
  /** the scenes: each resolves when it has played through or been skipped (the scenes' own module sets them) */
  cuts: { intro: (): Promise<void> => Promise.resolve(), challenge: (): Promise<void> => Promise.resolve() },
  /** the player's keys do nothing (during a scene) */
  locked: false,
  /** where the two are stood for the challenge: the side that checks first at the top, the other just inside him */
  marks: { hero: { x: 0, z: CHECK_A }, rival: { x: 0, z: CHECK_D },
    /** where the player stands on the title, dribbling, and the way he faces (the rival keeps `TITLE_ROOM` m off him) */
    title: { x: -4.4, z: 6.6, faceX: 1.5, faceZ: 9.5 } },
  /** (the title) when he next puts in a crossover or a hesitation, standing on his mark */
  dribbleAt: 2,
  /** when free play began (s): for a moment after, the rival's next spots still keep off the player */
  freeAt: -99,
  /** the challenge is on offer now (the player near the rival, who is on the ground): ui/challenge.ts shows it */
  offer: false,
  /** (the test bench) a game won, another begins at once, rather than free play */
  rematch: false,
  /** (the presentation, src/show) the rival practises while it has the court */
  drill: false,

  /** Make what every rung shares: the sky, the ball, the hero. */
  async boot(): Promise<void> {
    Sky.init();
    Meter.init();
    const body = new Figure(HERO);
    await Promise.all([Ball.load(), body.load()]);
    this.hero = new Baller(body);
    this.hero.ring = true;
    this.hero.onShot = (worth) => { if (this.rival && !this.duel()) return; Match.shot(0, worth); if (this.rival) Rules.shot(0); };
    Eye.follow = this.hero;
    Fx.init(); Fx.watch(this.hero);
    Free.init(this.hero);
    this.hero.onRelease = (kind) => Fx.release(kind);
    Ball.onStrike = (stuff, hard) => {
      Sound.strike(stuff, hard);
      Court.struck(stuff, hard, Ball.pos);
      Fx.strike(stuff, hard, Ball.pos);
    };
    Post.before = () => Court.draw();
    Ball.onThrough = (clean) => {
      Sound.net(clean);
      Court.made(clean);
      Fx.through(clean);
      this.glow = clean ? 1 : 0.6;
      // (free play: nothing is kept)
      if (this.rival && !this.duel()) { this.hero.feel('joy', 1.2); return; }
      const worth = Match.worth, by = Match.made();
      if (by === 0) this.hero.feel('joy', 1.7);
      if (by === 1 && this.rival) this.rival.feel('joy', 1.7);
      if (by !== -1 && this.rival) Rules.scored(by, worth);
    };
  },

  /** Go to a rung of the ladder: its court, its sky, its rival. */
  async enter(rung: number): Promise<void> {
    this.busy = true;
    // from one court to the next the page goes dark between (coming to the first, the loading screen is still up)
    const from = Court.group !== null;
    if (from) await curtain(1);
    const r = LADDER[rung], lv = level(r.level);
    Fx.clear();
    await Court.load(lv);
    Solid.init(Court.dims);
    Sky.set(lv.sky);
    const g = lv.grade ?? {};
    GRADE.uExposure.value = g.exposure ?? 1; GRADE.uBloom.value = g.bloom ?? 0.085; GRADE.uVignette.value = g.vignette ?? 0.32;
    GRADE.uSoft.value = g.soft ?? 0.85; GRADE.uFocus.value.y = g.reach ?? 26;
    Input.pitch = lv.tilt ?? 0.34;
    Match.start(r.to);
    this.rung = rung;
    this.hero.put(0, 7.4);
    await this.meet(r.rival);
    // (with a rival: free play, his ball in his hands, unless a game is to be played at once; on the title the player
    // stands on his own mark, and the rival starts out on the far side of the key from him)
    if (this.rival) {
      if (this.stage === 'match' || this.stage === 'after') this.toFree();
      else {
        if (this.stage === 'title') { const T = this.marks.title; this.stand(0, T.x, T.z, T.faceX, T.faceZ); this.stand(1, 2.6, 3.4, 0, 0); }
        Free.deal(); Match.phase = 'free'; Match.fresh = false;
      }
    }
    Ball.spin.set(0, 0, 0);
    Eye.snap();
    this.lodged = 0;
    this.busy = false;
    if (from) {
      // everything of the new court is drawn once behind the curtain, so nothing is still being built as it lifts
      this.frame(1 / 60);
      renderer.compile(scene, camera);
      void curtain(0);
    }
  },

  /** Put the rung's rival on the court (or take the last one off). A rival not yet in the cast is played by a
   *  stand-in: the hero's own body, lit a little cold. */
  async meet(id: string | null): Promise<void> {
    if (this.rival) { Free.stow(); Ball.mesh.visible = true; this.rival.body.root.visible = false; Fx.unwatch(this.rival); this.rival = null; this.mind = null; this.hero.foe = null; Eye.other = null; Free.bind(null); }
    Match.rival = !!id;
    if (!id) return;
    let b = this.met[id];
    if (!b) {
      const real = !!CAST[id] && id !== HERO.id, body = new Figure(character(real ? id : HERO.id));
      if (!real) console.info(`(${id} is not in the cast yet: the hero's body stands in for him)`);
      await body.load();
      body.toon(this.hero.body.look.uToon.value);
      if (!real) (body.mesh.material as MeshStandardMaterial).emissive.setRGB(0, 0.035, 0.12);
      b = this.met[id] = new Baller(body);
      b.onShot = (worth) => { if (!this.duel()) { Free.stats.shots++; Free.pending = true; return; } Match.shot(1, worth); Rules.shot(1); };
      b.onRelease = (kind) => { if (this.duel()) Fx.release(kind); };
    }
    b.body.root.visible = true;
    this.rival = b;
    this.mind = new Mind(b, this.hero, 1);
    Fx.watch(b);
    Rules.bind(this.hero, b);
    Free.bind(b);
    // (set against each other only in a game)
    const on = this.duel();
    b.foe = on ? this.hero : null; this.hero.foe = on ? b : null; Eye.other = on ? b : null;
  },

  frame(dt: number): void {
    if (this.busy) return;
    this.time += dt;
    const rival = this.rival;
    // PLAY pressed: the opening scene, then free play
    if (this.stage === 'title' && UI.started) void this.play();
    const duel = !!rival && this.duel();
    if (duel) Rules.before(dt);
    const title = this.stage === 'title' && !!rival;
    if (this.locked) quiet(this.hero.intent);
    else if (this.pilot) this.pilot(this.hero.intent, dt, this.time);
    else if (title) this.dribble(this.hero.intent);
    else hands(this.hero.intent);
    // (the title, PLAY, and the first seconds of free play: the rival works well away from the player; then the whole half)
    const room = title || this.stage === 'intro' || (this.stage === 'free' && this.time - this.freeAt < GRACE);
    if (Free.practice) Free.practice.away = room ? { x: this.hero.pos.x, z: this.hero.pos.z, r: TITLE_ROOM } : null;
    // the challenge: on offer near him, taken with its key
    this.offer = this.canChallenge();
    if (this.offer && Input.tap.challenge) void this.challenge();
    if (duel) {
      this.mind!.think(rival.intent, dt, this.time);
      Rules.gate();
      Baller.quick = this.quick;
      if ((this.flip = !this.flip)) { rival.frame(dt, this.time); this.hero.frame(dt, this.time); } else { this.hero.frame(dt, this.time); rival.frame(dt, this.time); }
      Defence.frame(this.hero, rival, dt);
    } else if (rival) {
      // free play (and the title, and the scenes): each with his own ball; he practises, unless the challenge is on
      Baller.quick = this.quick;
      const hx = this.hero.pos.x, hz = this.hero.pos.z;
      this.hero.frame(dt, this.time);
      // (on the title he dribbles where he stands: a crossover's push does not carry him off his mark)
      if (title && !this.pilot) { this.hero.pos.x = hx; this.hero.pos.z = hz; this.hero.vel.set(0, 0, 0); this.hero.body.root.position.copy(this.hero.pos); }
      Free.frame(dt, this.time, this.stage !== 'challenge' && (this.stage !== 'show' || this.drill));
      // (they do not walk through each other; the ball in his hands, his own, goes where he is pushed)
      const rh = rival.has, rx = rival.pos.x, rz = rival.pos.z;
      rival.has = false; Defence.apart(this.hero, rival, dt); rival.has = rh;
      if (rh && Free.on) { Free.spare.pos.x += rival.pos.x - rx; Free.spare.pos.z += rival.pos.z - rz; }
      Match.holder = this.hero.has ? 0 : -1;
      if (Match.phase !== 'free') { Match.phase = 'free'; Match.fresh = false; }
    } else { this.hero.frame(dt, this.time); Match.holder = this.hero.has ? 0 : -1; }
    Ball.frame(dt);
    if (rival) Free.nudge();
    if (duel) { Rules.after(dt); if (Rules.cut) { Rules.cut = false; if (!this.quick) Eye.snap(); } if (Match.phase === 'over') this.stage = 'after'; }
    // a ball that has come to rest on top of something is tipped off it
    this.lodged = !Ball.held && Ball.vel.lengthSq() < 0.02 && Ball.pos.y > Ball.r + 0.06 ? this.lodged + dt : 0;
    if (this.lodged > 2.5) { Ball.vel.set(-Ball.pos.x * 0.35, 2.6, (6 - Ball.pos.z) * 0.35); this.lodged = 0; }
    if (!this.quick) {
      Court.frame(dt, this.time, Free.nearer(), Ball.r);
      Eye.frame(dt, this.time);
      Meter.frame(dt, this.hero.pos, Input.yaw);
      Sky.frame(this.time);
      this.glow *= Math.exp(-6 * dt);
      GRADE.uFlash.value.set(1.0, 0.72, 0.4).multiplyScalar(this.glow * 0.3);
      Fx.frame(dt, this.time);
    }
    Input.flush();
    // the rung is won: on to the next, if there is one (with nobody to play yet, the count just starts again; against a
    // rival, once the win has been seen a few seconds)
    if (Match.winner() >= 0 && (!rival || Rules.overT > 3)) {
      const next = Match.winner() === 0 && this.rung + 1 < LADDER.length ? this.rung + 1 : -1;
      if (next >= 0) void this.enter(next); else if (rival && !this.rematch) this.toFree(); else Match.start(Match.to);
    }
  },

  /** The title: he dribbles on his mark, facing the way the mark says, a crossover or a hesitation every few seconds. */
  dribble(out: Intent): void {
    quiet(out);
    const h = this.hero, T = this.marks.title;
    h.faceTo = Math.atan2(T.faceX - h.pos.x, T.faceZ - h.pos.z);
    if (this.time < this.dribbleAt || h.act !== 'free' || !h.has) return;
    // (the key for the other hand is a crossover; the same hand's, a hesitation)
    const cross = Math.random() < 0.7;
    out.tap[(h.hand > 0) === cross ? 'right' : 'left'] = true;
    this.dribbleAt = this.time + 2.2 + Math.random() * 3.3;
  },

  /** A game is on (or its result is being shown). */
  duel(): boolean { return this.stage === 'match' || this.stage === 'after'; },

  /** PLAY: straight into free play (the title's camera glides to the game's, ui/cinema.ts), or through an opening scene
   *  if one is set in `cuts.intro` (by default none: it resolves at once, and 'intro' lasts only that moment). (?start=match:
   *  a game at once.) */
  async play(): Promise<void> {
    if (this.stage !== 'title') return;
    if (START === 'match' && this.rival) { this.match(); return; }
    this.stage = 'intro'; this.locked = true;
    const t0 = this.time;
    try { await this.cuts.intro(); } catch (e) { console.error(e); }
    if (this.stage !== 'intro') return;
    // (keys held through a scene are let go; with none, the step that pressed PLAY carries straight on, ui/start.ts)
    const scene = this.time > t0;
    // (he goes on from where the title left him: the ball he is dribbling, a crossover finishing as it was; only if a scene
    // took him somewhere else is he stood again, as he faced, the ball in his hands)
    if (!this.hero.has) Free.hand();
    const h = this.hero;
    if (h.act !== 'free' && h.act !== 'cross' && h.act !== 'hesi') this.stand(0, h.pos.x, h.pos.z, h.pos.x + Math.sin(h.yaw), h.pos.z + Math.cos(h.yaw));
    h.vel.set(0, 0, 0); h.faceTo = null;
    Eye.snap();
    this.stage = 'free'; this.locked = false; this.freeAt = this.time;
    if (scene) Input.release();
    if (this.rival) { Match.phase = 'free'; Match.fresh = false; Match.say('free', 0); }
  },

  /** The challenge may be made now: free play, the player within reach of him, and him on the ground. */
  canChallenge(): boolean {
    const r = this.rival, h = this.hero;
    return !!r && this.stage === 'free' && !this.locked && r.pos.y < 0.02 && Math.hypot(r.pos.x - h.pos.x, r.pos.z - h.pos.z) < OFFER;
  },
  /** The player challenges him (F, or the button; `force`: from anywhere, for the test bench): the balls put away, the
   *  two stood at their marks, the scene, and a game from its first check. False if it cannot be made now. */
  async challenge(force = false): Promise<boolean> {
    const r = this.rival;
    if (!r || this.stage !== 'free' || (!force && !this.canChallenge())) return false;
    this.stage = 'challenge'; this.locked = true; this.offer = false; Input.release();
    Match.say('challenge', 0);
    Free.stow();
    // (the first check goes to the side the rules give it to: the attacker at the top, the defender inside him)
    const a = Rules.opener, m = this.marks;
    m.hero.x = 0; m.hero.z = a === 0 ? CHECK_A : CHECK_D; m.rival.x = 0; m.rival.z = a === 0 ? CHECK_D : CHECK_A;
    const place = (): void => { this.stand(0, m.hero.x, m.hero.z, m.rival.x, m.rival.z); this.stand(1, m.rival.x, m.rival.z, m.hero.x, m.hero.z); };
    place();
    try { await this.cuts.challenge(); } catch (e) { console.error(e); }
    if (this.stage !== 'challenge') return false;
    place();
    this.match();
    this.locked = false; Input.release();
    return true;
  },
  /** Into a game now: the balls put away, the two set against each other, the first check called (rules.ts). */
  match(): void {
    const r = this.rival;
    if (!r) return;
    Free.stow();
    this.stage = 'match';
    r.faceTo = null; this.hero.faceTo = null;
    r.foe = this.hero; this.hero.foe = r; Eye.other = r;
    Ball.mesh.visible = true;
    Match.start(Match.to);
    Rules.overT = 0;
  },
  /** Back to free play: the score cleared, his own ball back to him, the player's to the player. */
  toFree(): void {
    const r = this.rival, h = this.hero;
    if (!r) return;
    this.stage = 'free';
    r.foe = null; h.foe = null; Eye.other = null; Defence.shooter = null;
    h.press = r.press = 0; h.guard = r.guard = 0; h.beaten = r.beaten = 0; h.faceTo = r.faceTo = null;
    Match.start(Match.to); Match.fresh = false; Match.phase = 'free';
    // the game's ball stays with whoever has it, as his own; the other ball comes out for the other man
    if (r.has) { Free.trade(); Free.on = true; Free.shade(true); Free.practice?.reset(); Free.hand(); } else Free.deal();
    Match.holder = h.has ? 0 : -1;
    Match.say('free', 0);
  },

  /** Stand one of them (0 the player, 1 the rival) on the deck at (x, z), facing (faceX, faceZ), doing nothing. */
  stand(who: 0 | 1, x: number, z: number, faceX: number, faceZ: number): void {
    const b = who === 0 ? this.hero : this.rival;
    if (!b) return;
    const put = (): void => b.put(x, z, b.has, Math.atan2(faceX - x, faceZ - z));
    if (who === 1 && Free.on) Free.his(put); else put();
    b.faceTo = null; b.beaten = 0;
  },
  /** Have the rival start a practice shot now (the opening scene, free play): the seconds until his ball reaches the
   *  rim, or -1 if he cannot now. */
  rehearse(kind: 'dunk' | 'layup' | 'jumper' | 'freethrow'): number {
    const p = Free.practice;
    if (!this.rival || !p || !Free.on || (this.stage !== 'title' && this.stage !== 'intro' && this.stage !== 'free' && this.stage !== 'show')) return -1;
    Free.jam = 0; Free.loose = 0;
    return Free.his(() => p.rehearse(kind));
  },
};
