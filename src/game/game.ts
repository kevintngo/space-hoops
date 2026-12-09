import type { MeshStandardMaterial } from 'three';
import { CAST, HERO, character } from '../cast';
import { Input } from '../core/input';
import { UI } from '../ui/state';
import { Sound } from '../core/sound';
import { GRADE, Post } from '../engine/post';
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

export type Stage = 'title' | 'intro' | 'free' | 'challenge' | 'match' | 'after' | 'show';
const TITLE_ROOM = 5;
const GRACE = 3;
const START = import.meta.env.DEV && typeof location !== 'undefined' ? new URLSearchParams(location.search).get('start') : null;
function quiet(out: Intent): void { out.x = 0; out.z = 0; out.sprint = false; out.shoot = false; for (const k of ASKS) out.tap[k] = false; }

export const Game = {
  hero: null as unknown as Baller,
  rung: 0,
  time: 0,
  glow: 0, lodged: 0,
  busy: false,
  rival: null as Baller | null,
  mind: null as Mind | null,
  met: {} as Record<string, Baller>,
  pilot: null as ((out: Intent, dt: number, time: number) => void) | null,
  quick: false,
  flip: false,

  stage: 'title' as Stage,
  cuts: { intro: (): Promise<void> => Promise.resolve(), challenge: (): Promise<void> => Promise.resolve() },
  locked: false,
  marks: { hero: { x: 0, z: CHECK_A }, rival: { x: 0, z: CHECK_D },
    title: { x: -4.4, z: 6.6, faceX: 1.5, faceZ: 9.5 } },
  dribbleAt: 2,
  freeAt: -99,
  offer: false,
  rematch: false,
  drill: false,

  async boot(): Promise<void> {
    Sky.init();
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
      Sound.net();
      Court.made(clean);
      Fx.through(clean);
      this.glow = clean ? 1 : 0.6;
      if (this.rival && !this.duel()) { this.hero.feel('joy', 1.2); return; }
      const worth = Match.worth, by = Match.made();
      if (by === 0) this.hero.feel('joy', 1.7);
      if (by === 1 && this.rival) this.rival.feel('joy', 1.7);
      if (by !== -1 && this.rival) Rules.scored(by, worth);
    };
  },

  async enter(rung: number): Promise<void> {
    this.busy = true;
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
  },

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
    const on = this.duel();
    b.foe = on ? this.hero : null; this.hero.foe = on ? b : null; Eye.other = on ? b : null;
  },

  frame(dt: number): void {
    if (this.busy) return;
    this.time += dt;
    const rival = this.rival;
    if (this.stage === 'title' && UI.started) void this.play();
    const duel = !!rival && this.duel();
    if (duel) Rules.before(dt);
    const title = this.stage === 'title' && !!rival;
    if (this.locked) quiet(this.hero.intent);
    else if (this.pilot) this.pilot(this.hero.intent, dt, this.time);
    else if (title) this.dribble(this.hero.intent);
    else hands(this.hero.intent);
    const room = title || this.stage === 'intro' || (this.stage === 'free' && this.time - this.freeAt < GRACE);
    if (Free.practice) Free.practice.away = room ? { x: this.hero.pos.x, z: this.hero.pos.z, r: TITLE_ROOM } : null;
    this.offer = this.canChallenge();
    if (this.offer && Input.tap.challenge) void this.challenge();
    if (duel) {
      this.mind!.think(rival.intent, dt, this.time);
      Rules.gate();
      Baller.quick = this.quick;
      if ((this.flip = !this.flip)) { rival.frame(dt, this.time); this.hero.frame(dt, this.time); } else { this.hero.frame(dt, this.time); rival.frame(dt, this.time); }
      Defence.frame(this.hero, rival, dt);
    } else if (rival) {
      Baller.quick = this.quick;
      const hx = this.hero.pos.x, hz = this.hero.pos.z;
      this.hero.frame(dt, this.time);
      if (title && !this.pilot) { this.hero.pos.x = hx; this.hero.pos.z = hz; this.hero.vel.set(0, 0, 0); this.hero.body.root.position.copy(this.hero.pos); }
      Free.frame(dt, this.time, this.stage !== 'challenge' && (this.stage !== 'show' || this.drill));
      const rh = rival.has, rx = rival.pos.x, rz = rival.pos.z;
      rival.has = false; Defence.apart(this.hero, rival, dt); rival.has = rh;
      if (rh && Free.on) { Free.spare.pos.x += rival.pos.x - rx; Free.spare.pos.z += rival.pos.z - rz; }
      Match.holder = this.hero.has ? 0 : -1;
      if (Match.phase !== 'free') { Match.phase = 'free'; Match.fresh = false; }
    } else { this.hero.frame(dt, this.time); Match.holder = this.hero.has ? 0 : -1; }
    Ball.frame(dt);
    if (rival) Free.nudge();
    if (duel) { Rules.after(dt); if (Rules.cut) { Rules.cut = false; if (!this.quick) Eye.snap(); } if (Match.phase === 'over') this.stage = 'after'; }
    this.lodged = !Ball.held && Ball.vel.lengthSq() < 0.02 && Ball.pos.y > Ball.r + 0.06 ? this.lodged + dt : 0;
    if (this.lodged > 2.5) { Ball.vel.set(-Ball.pos.x * 0.35, 2.6, (6 - Ball.pos.z) * 0.35); this.lodged = 0; }
    if (!this.quick) {
      Court.frame(dt, this.time, Free.nearer(), Ball.r);
      Eye.frame(dt, this.time);
      Meter.frame(dt);
      Sky.frame(this.time);
      this.glow *= Math.exp(-6 * dt);
      GRADE.uFlash.value.set(1.0, 0.72, 0.4).multiplyScalar(this.glow * 0.3);
      Fx.frame(dt, this.time);
    }
    Input.flush();
    if (Match.winner() >= 0 && (!rival || Rules.overT > 3)) {
      if (rival && !this.rematch) this.toFree(); else Match.start(Match.to);
    }
  },

  dribble(out: Intent): void {
    quiet(out);
    const h = this.hero, T = this.marks.title;
    h.faceTo = Math.atan2(T.faceX - h.pos.x, T.faceZ - h.pos.z);
    if (this.time < this.dribbleAt || h.act !== 'free' || !h.has) return;
    const cross = Math.random() < 0.7;
    out.tap[(h.hand > 0) === cross ? 'right' : 'left'] = true;
    this.dribbleAt = this.time + 2.2 + Math.random() * 3.3;
  },

  duel(): boolean { return this.stage === 'match' || this.stage === 'after'; },

  async play(): Promise<void> {
    if (this.stage !== 'title') return;
    if (START === 'match' && this.rival) { this.match(); return; }
    this.stage = 'intro'; this.locked = true;
    const t0 = this.time;
    try { await this.cuts.intro(); } catch (e) { console.error(e); }
    if (this.stage !== 'intro') return;
    const scene = this.time > t0;
    if (!this.hero.has) Free.hand();
    const h = this.hero;
    if (h.act !== 'free' && h.act !== 'cross' && h.act !== 'hesi') this.stand(0, h.pos.x, h.pos.z, h.pos.x + Math.sin(h.yaw), h.pos.z + Math.cos(h.yaw));
    h.vel.set(0, 0, 0); h.faceTo = null;
    Eye.snap();
    this.stage = 'free'; this.locked = false; this.freeAt = this.time;
    if (scene) Input.release();
    if (this.rival) { Match.phase = 'free'; Match.fresh = false; Match.say('free', 0); }
  },

  canChallenge(): boolean {
    const r = this.rival, h = this.hero;
    return !!r && this.stage === 'free' && !this.locked && r.pos.y < 0.02 && Math.hypot(r.pos.x - h.pos.x, r.pos.z - h.pos.z) < OFFER;
  },
  async challenge(force = false): Promise<boolean> {
    const r = this.rival;
    if (!r || this.stage !== 'free' || (!force && !this.canChallenge())) return false;
    this.stage = 'challenge'; this.locked = true; this.offer = false; Input.release();
    Match.say('challenge', 0);
    Free.stow();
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
  toFree(): void {
    const r = this.rival, h = this.hero;
    if (!r) return;
    this.stage = 'free';
    r.foe = null; h.foe = null; Eye.other = null; Defence.shooter = null;
    h.press = r.press = 0; h.guard = r.guard = 0; h.beaten = r.beaten = 0; h.faceTo = r.faceTo = null;
    Match.start(Match.to); Match.fresh = false; Match.phase = 'free';
    if (r.has) { Free.trade(); Free.on = true; Free.shade(true); Free.practice?.reset(); Free.hand(); } else Free.deal();
    Match.holder = h.has ? 0 : -1;
    Match.say('free', 0);
  },

  stand(who: 0 | 1, x: number, z: number, faceX: number, faceZ: number): void {
    const b = who === 0 ? this.hero : this.rival;
    if (!b) return;
    const put = (): void => b.put(x, z, b.has, Math.atan2(faceX - x, faceZ - z));
    if (who === 1 && Free.on) Free.his(put); else put();
    b.faceTo = null; b.beaten = 0;
  },
  rehearse(kind: 'dunk' | 'layup' | 'jumper' | 'freethrow'): number {
    const p = Free.practice;
    if (!this.rival || !p || !Free.on || (this.stage !== 'title' && this.stage !== 'intro' && this.stage !== 'free' && this.stage !== 'show')) return -1;
    Free.jam = 0; Free.loose = 0;
    return Free.his(() => p.rehearse(kind));
  },
};
