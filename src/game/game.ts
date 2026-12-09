// The game: which rung of the ladder is being played, who is on the court, and what happens each frame. Arriving at a
// rung loads its level (and, when it has one, its rival); winning it goes on to the next.
import { HERO } from '../cast';
import { Input } from '../core/input';
import { Sound } from '../core/sound';
import { GRADE, camera, renderer, scene } from '../engine/post';
import { Sky } from '../engine/sky';
import { level } from '../levels';
import { Ball } from '../play/ball';
import { Baller } from '../play/baller';
import { hands } from '../play/brain';
import { Eye } from '../play/eye';
import { Figure } from '../play/figure';
import { Meter } from '../play/meter';
import { Court } from '../world/court';
import { Solid } from '../world/solid';
import { LADDER } from './ladder';
import { Match } from './match';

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

  /** Make what every rung shares: the sky, the ball, the hero. */
  async boot(): Promise<void> {
    Sky.init();
    Meter.init();
    const body = new Figure(HERO);
    await Promise.all([Ball.load(), body.load()]);
    this.hero = new Baller(body);
    this.hero.ring = true;
    this.hero.onShot = (worth) => Match.shot(0, worth);
    Eye.follow = this.hero;
    Ball.onStrike = (stuff, hard) => {
      Sound.strike(stuff, hard);
      if (stuff === 'rim') { Court.pullRim(Math.min(hard, 9) * 0.07); Court.kickNet((Math.random() - 0.5) * 0.6, 0.3, (Math.random() - 0.5) * 0.6, 0.6); }
      if (stuff === 'board') Court.pullRim(Math.min(hard, 9) * 0.03);
    };
    Ball.onThrough = (clean) => {
      Sound.net(clean);
      this.glow = clean ? 1 : 0.6;
      if (Match.made() === 0) this.hero.feel('joy', 1.7);
    };
  },

  /** Go to a rung of the ladder: its court, its sky, its rival. */
  async enter(rung: number): Promise<void> {
    this.busy = true;
    // from one court to the next the page goes dark between (coming to the first, the loading screen is still up)
    const from = Court.group !== null;
    if (from) await curtain(1);
    const r = LADDER[rung], lv = level(r.level);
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

  frame(dt: number): void {
    if (this.busy) return;
    this.time += dt;
    hands(this.hero.intent);
    this.hero.frame(dt, this.time);
    Ball.frame(dt);
    // a ball that has come to rest on top of something is tipped off it
    this.lodged = !Ball.held && Ball.vel.lengthSq() < 0.02 && Ball.pos.y > Ball.r + 0.06 ? this.lodged + dt : 0;
    if (this.lodged > 2.5) { Ball.vel.set(-Ball.pos.x * 0.35, 2.6, (6 - Ball.pos.z) * 0.35); this.lodged = 0; }
    Court.frame(dt, this.time, Ball.pos);
    Eye.frame(dt, this.time);
    Meter.frame(dt, this.hero.pos, Input.yaw);
    Sky.frame(this.time);
    this.glow *= Math.exp(-6 * dt);
    GRADE.uFlash.value.set(1.0, 0.72, 0.4).multiplyScalar(this.glow * 0.3);
    Input.flush();
    // the rung is won: on to the next, if there is one (with nobody to play yet, the count just starts again)
    if (Match.winner() >= 0) {
      const next = Match.winner() === 0 && this.rung + 1 < LADDER.length ? this.rung + 1 : -1;
      if (next >= 0) void this.enter(next); else Match.start(Match.to);
    }
  },
};
