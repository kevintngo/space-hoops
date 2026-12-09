import { Vector3 } from 'three';
import { TAU, chase, chaseAngle, clamp, dice, ease, mix, sat, ss, wrap } from '../core/math';
import { Sound } from '../core/sound';
import { Court } from '../world/court';
import { Solid } from '../world/solid';
import { Ball, GRAVITY } from './ball';
import { Clips, Moment } from './clips';
import { BEATEN, Defence, REACH_HIT, REACH_T, SQUEEZE, finish, rattle, room, walled } from './defence';
import { Pose, type Figure } from './figure';
import { Meter } from './meter';

type Act = 'free' | 'shoot' | 'dunk' | 'layup' | 'hop' | 'jump' | 'cross' | 'hesi' | 'spin' | 'back' | 'pump' | 'land' | 'reach';
type Mood = 'calm' | 'aim' | 'joy' | 'strain' | 'wow' | 'cool';
const FACES: Record<Mood, [number, number, number]> = { calm: [0, 0, 0], aim: [3, 1, 0], joy: [5, 3, 3], strain: [6, 4, 4], wow: [7, 3, 5], cool: [4, 2, 1] };

const JOG = 4.3, SPRINT = 6.3, PUSH = 30;
const FILL = 0.74, LIFT = 0.34, APEX = 0.677, HOP = 0.5;
const SWEET = 0.915, WIDE = 0.062, NARROW = 0.04;
export const SHOT = { FILL, SWEET };
const DUNK_FROM = 3.5, LAY_FROM = 6.0, CROUCH = 0.12, RISE = 0.5, HANG = 0.26;
export const LEAP = { DUNK_FROM, LAY_FROM, RISE };
const DRIBBLE = 0.37;
const pace = (speed: number): number => 1.55 + 0.28 * speed;

const rnd = dice(20261208);
export const ASKS = ['shoot', 'jump', 'left', 'right', 'back', 'pump'] as const;
const P = new Pose();
const _a = new Vector3(), _b = new Vector3(), _v = new Vector3(), _w = new Vector3(), _spin = new Vector3(), ZERO = new Vector3();
const Q = new Pose(), M0 = new Moment(), M1 = new Moment(), M2 = new Moment();
const ELBOW_JOG = 2.05, ELBOW_SPRINT = 1.72;
const _c = new Vector3(), _d = new Vector3(), _sL = new Vector3(), _sR = new Vector3();
const ARM_W = 19, ARM_Z = 0.55, JAB_W = 30;

export interface Intent {
  x: number; z: number;
  sprint: boolean;
  shoot: boolean;
  tap: Record<string, boolean>;
}

export class Baller {
  intent: Intent = { x: 0, z: 0, sprint: false, shoot: false, tap: {} };
  ring = false;
  onShot: (worth: number) => void = () => {};
  onRelease: (kind: 'perfect' | 'near' | 'off') => void = () => {};

  pos = new Vector3(0, 0, 7.4); vel = new Vector3(); yaw = Math.PI;
  twist = 0;
  has = false;
  hand: 1 | -1 = -1;
  act: Act = 'free'; t = 0;
  want = ''; wantT = 0;
  stride = 0; bounce = 0;
  beats = 0; keep = 0; lead = -1;
  ballM = new Vector3(-0.33, 0.6, 0.22); from = new Vector3(-0.33, 0.6, 0.22); pickFrom = new Vector3(); pickT = 9;
  join = 9; foot = 0;
  startPos = new Vector3(); hang = new Vector3(); away = new Vector3(0, 0, 1);
  let = false; letT = 0; slammed = false; vy = 0;
  hesiAge = 9; noPick = 0;
  foe: Baller | null = null; press = 0; beaten = 0; guard = 0; faceTo: number | null = null; reachHand: 1 | -1 = 1;
  static quick = false;
  turn = 0;
  surge = 0; fast = 0; lookP = 0; lookY = 0;
  mood: Mood = 'calm'; moodT = 0; blink = 2.5;
  squeak = 0;
  shake = 0;
  shown = new Pose(); flow = 0;
  loose = 0; was: Act = 'free'; downT = 9;
  fromL = new Vector3(); fromR = new Vector3(); fromToeL = 0; fromToeR = 0;
  stance = 0; low = 1; slideP = 0; trace = new Vector3(0, 0.5, 1); closing = 0; lunge = 0; cSide: 1 | -1 = 1; swatT = 9; headW = 0; armLen = 0;
  def = 0; cJump = 0; springL = new Vector3(); springR = new Vector3(); velL = new Vector3(); velR = new Vector3();

  constructor(readonly body: Figure) {}

  toRim(): number { return Math.hypot(this.pos.x, this.pos.z); }
  toWorld(out: Vector3, m: Vector3): Vector3 {
    const y = this.yaw + this.twist, c = Math.cos(y), s = Math.sin(y);
    return out.set(this.pos.x + m.x * c + m.z * s, this.pos.y + m.y, this.pos.z - m.x * s + m.z * c);
  }
  toOwn(out: Vector3, w: Vector3): Vector3 {
    const y = this.yaw + this.twist, c = Math.cos(y), s = Math.sin(y), dx = w.x - this.pos.x, dz = w.z - this.pos.z;
    return out.set(dx * c - dz * s, w.y - this.pos.y, dx * s + dz * c);
  }

  start(act: Act): void {
    this.act = act; this.t = 0; this.let = false; this.slammed = false;
    this.from.copy(this.ballM); this.startPos.copy(this.pos); this.join = 0;
    if (act === 'jump' || act === 'hop' || act === 'dunk' || act === 'layup') Sound.jump(this.body.who.id);
  }
  idle(): void { this.act = 'free'; this.t = 0; this.join = 0; this.from.copy(this.ballM); this.bounce = 0; }
  feel(mood: Mood, time: number): void { this.mood = mood; this.moodT = time; }

  begin(k: string): boolean {
    const side = k === 'left' ? 1 : -1;
    switch (k) {
      case 'shoot':
        if (!this.has) { if (!this.foe) return false; this.start('jump'); return true; }
        this.start('shoot'); this.feel('aim', 2); return true;
      case 'jump': {
        if (!this.has) { this.start('jump'); return true; }
        const d = this.toRim(), front = this.pos.z > -0.3;
        if (d < DUNK_FROM && front && !walled(this)) { this.start('dunk'); this.feel('strain', 1.2); }
        else if (d < LAY_FROM && front) {
          this.start('layup');
          const go = Math.min(clamp(d - 1.0, 0.2, 2.8), room(this)), k = go / Math.max(d, 0.01);
          this.hang.set(this.pos.x * (1 - k), 0, this.pos.z * (1 - k));
        }
        else this.start('hop');
        return true;
      }
      case 'left': case 'right':
        if (!this.has) { if (!this.foe) return false; this.start('reach'); this.reachHand = side as 1 | -1; return true; }
        if (side !== this.hand) { this.start('cross'); this.push(side * 2.9, 0); this.feel('cool', 0.9); Sound.squeak(); }
        else if (this.hesiAge < 0.75) { this.start('spin'); this.hesiAge = 9; this.feel('cool', 1); Sound.squeak(); }
        else { this.start('hesi'); this.hesiAge = 0; }
        return true;
      case 'back':
        if (!this.has) return false;
        this.start('back'); this.vel.set(-Math.sin(this.yaw) * 7.4, 0, -Math.cos(this.yaw) * 7.4); Sound.squeak();
        return true;
      case 'pump':
        if (!this.has) return false;
        this.start('pump'); return true;
    }
    return false;
  }
  push(left: number, ahead: number): void {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    this.vel.x += left * c + ahead * s; this.vel.z += -left * s + ahead * c;
  }
  steer(dt: number, x: number, z: number, rate: number): void {
    const dx = x - this.vel.x, dz = z - this.vel.z, l = Math.hypot(dx, dz), step = rate * dt;
    if (l <= step) { this.vel.x = x; this.vel.z = z; } else { this.vel.x += (dx / l) * step; this.vel.z += (dz / l) * step; }
  }
  faceRim(dt: number, rate = 14): void { this.yaw = chaseAngle(this.yaw, Math.atan2(-this.pos.x, -this.pos.z), rate, dt); }

  frame(dt: number, time: number): void {
    const I = this.intent, wx = I.x, wz = I.z;
    for (const k of ASKS) if (I.tap[k]) { this.want = k; this.wantT = 0.3; }
    this.wantT -= dt; if (this.wantT <= 0) this.want = '';
    this.t += dt; this.join += dt; this.hesiAge += dt; this.noPick -= dt; this.pickT += dt; this.squeak += dt; this.beaten -= dt;
    const yaw0 = this.yaw;
    this.twist = 0;
    const rimY = Court.dims.rim.y;

    switch (this.act) {
      case 'free': case 'hesi': case 'cross': {
        if (this.act === 'free' && this.want && this.begin(this.want)) { this.want = ''; break; }
        let pace = 1;
        if (this.act === 'hesi') { pace = this.t < 0.2 ? 0.22 : 1.25; if (this.t > 0.36) this.idle(); }
        if (this.act === 'cross') { pace = 0.8; if (this.t > 0.3) { this.hand = -this.hand as 1 | -1; this.idle(); } }
        const top = (I.sprint ? SPRINT : JOG) * (this.has ? (this.foe ? 0.84 : 0.94) : 1) * pace * (this.beaten > 0 ? 0.4 : 1);
        const before = Math.hypot(this.vel.x, this.vel.z);
        this.steer(dt, wx * top, wz * top, wx || wz ? PUSH : 24);
        const sp = Math.hypot(this.vel.x, this.vel.z);
        if (this.faceTo !== null) this.yaw = chaseAngle(this.yaw, this.faceTo, 10, dt);
        else if (sp > 0.5) this.yaw = chaseAngle(this.yaw, Math.atan2(this.vel.x, this.vel.z), 12, dt);
        if (this.squeak > 0.5 && before > 3.4 && (this.vel.x * wx + this.vel.z * wz) < -0.2 * before) { Sound.squeak(); this.squeak = 0; }
        break;
      }
      case 'shoot': {
        this.steer(dt, 0, 0, 16);
        this.faceRim(dt);
        const u = (this.t - APEX) / (APEX - LIFT);
        this.pos.y = this.t > LIFT && u < 1 ? HOP * (1 - u * u) : 0;
        const fill = this.t / FILL, half = mix(WIDE, NARROW, sat((this.toRim() - 3) / 5.5)) * (1 - SQUEEZE * this.press);
        if (!this.let) {
          if (this.ring) Meter.show(fill, SWEET - half, SWEET + half);
          if ((!I.shoot && this.t > 0.07) || fill >= 1.14) this.shoot(fill, half);
        }
        if (this.t > 2 * APEX - LIFT && this.let && this.t - this.letT > 0.34) { this.pos.y = 0; this.start('land'); }
        break;
      }
      case 'dunk': {
        this.faceRim(dt, 18);
        if (this.t < CROUCH) {
          this.steer(dt, 0, 0, 10);
          this.away.set(this.pos.x, 0, this.pos.z);
          if (this.away.lengthSq() < 0.04) this.away.set(0, 0, 1);
          this.away.normalize();
          this.hang.copy(this.away).multiplyScalar(0.4); this.hang.y = rimY - 1.36;
          this.startPos.copy(this.pos);
        } else if (this.t < RISE) {
          const u = (this.t - CROUCH) / (RISE - CROUCH), e = ss(u);
          this.vel.set(0, 0, 0);
          this.pos.x = mix(this.startPos.x, this.hang.x, e); this.pos.z = mix(this.startPos.z, this.hang.z, e);
          this.pos.y = this.hang.y * (1 - (1 - u) * (1 - u));
        } else if (this.t < RISE + HANG) {
          this.pos.copy(this.hang);
          if (!this.slammed) {
            this.slammed = true; this.has = false; this.noPick = 0.7; this.vy = 0;
            this.onShot(2);
            Ball.pos.set(0, rimY + 0.05, 0);
            Ball.release(_v.set(-this.away.x * 0.6, -8.5, -this.away.z * 0.6), _spin.set(0, 0, 0));
            Court.pullRim(3.6); Court.kickNet(0, 1.6, 0);
            this.shake = 1; this.feel('joy', 1.8);
          }
        } else {
          this.vy -= 24 * dt; this.pos.y += this.vy * dt;
          this.pos.x += this.away.x * 0.9 * dt; this.pos.z += this.away.z * 0.9 * dt;
          if (this.pos.y <= 0) { this.pos.y = 0; this.vel.set(this.away.x * 0.9, 0, this.away.z * 0.9); this.start('land'); }
        }
        break;
      }
      case 'layup': {
        const T = 0.64, u = sat(this.t / T);
        this.faceRim(dt, 18);
        const e = 1 - (1 - u) * (1 - u);
        this.vel.set(0, 0, 0);
        this.pos.x = mix(this.startPos.x, this.hang.x, e); this.pos.z = mix(this.startPos.z, this.hang.z, e);
        this.pos.y = 0.8 * 4 * u * (1 - u);
        if (!this.let && this.t >= 0.3) {
          const made = rnd() < (this.foe ? finish(this) : 0.93), d = Math.hypot(Ball.pos.x, Ball.pos.z);
          _a.set(made ? 0 : (rnd() - 0.5) * 0.5, rimY, made ? 0 : (rnd() - 0.5) * 0.5);
          if (!made && this.foe) { const th = rnd() * Math.PI * 2, r = 0.21 + 0.09 * rnd(); _a.set(Math.cos(th) * r, rimY, Math.sin(th) * r); }
          this.onShot(2);
          this.loft(_a, 0.46 + 0.07 * d, 5);
          this.let = true; this.letT = this.t; this.has = false; this.noPick = 0.6;
        }
        if (this.t >= T) { this.pos.y = 0; this.start('land'); }
        break;
      }
      case 'hop': case 'jump': {
        const T = 0.6, u = sat(this.t / T);
        this.pos.y = 0.72 * 4 * u * (1 - u);
        if (this.act === 'jump' && !this.has) this.reachFor(0.55);
        if (this.t >= T) { this.pos.y = 0; this.start('land'); }
        break;
      }
      case 'spin': {
        const T = 0.46, u = sat(this.t / T);
        this.twist = -this.hand * TAU * ss(u);
        this.steer(dt, Math.sin(this.yaw) * 5.4, Math.cos(this.yaw) * 5.4, 60);
        if (this.t >= T) { this.hand = -this.hand as 1 | -1; this.twist = 0; this.idle(); }
        break;
      }
      case 'back': {
        const T = 0.38, u = sat(this.t / T);
        this.vel.multiplyScalar(Math.exp(-3.6 * dt));
        this.pos.y = 0.16 * 4 * u * (1 - u);
        this.faceRim(dt, 6);
        if (this.t >= T) { this.pos.y = 0; this.idle(); this.vel.multiplyScalar(0.3); }
        break;
      }
      case 'reach':
        this.steer(dt, wx * JOG * 0.4, wz * JOG * 0.4, 14);
        if (this.t >= REACH_T) this.idle();
        break;
      case 'pump':
        this.steer(dt, 0, 0, 20);
        this.faceRim(dt, 10);
        if (this.t >= 0.46) this.idle();
        break;
      case 'land':
        this.steer(dt, wx * JOG * 0.5, wz * JOG * 0.5, 20);
        if (this.t >= 0.16) this.idle();
        break;
    }

    const px = this.pos.x, pz = this.pos.z;
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
    const air = this.act === 'dunk' && this.t >= CROUCH;
    if (!air) Solid.keepOut(this.pos, 0.3);
    this.turn = chase(this.turn, wrap(this.yaw - yaw0) / Math.max(dt, 1e-4), 10, dt);

    const speed = Math.min(Math.hypot(this.vel.x, this.vel.z), Math.hypot(this.pos.x - px, this.pos.z - pz) / Math.max(dt, 1e-4));
    this.stride =(this.stride + dt * pace(speed) * sat(speed / 0.6)) % 1;
    const was = this.bounce;
    this.bounce = (this.bounce + dt / mix(0.46, 0.35, sat(speed / SPRINT))) % 1;
    if (this.bounce < was) this.beats++;
    if (this.has && (this.act === 'free') && was < 0.5 && this.bounce >= 0.5) Sound.bounce(0.55 + 0.1 * rnd());
    if (this.has && this.act === 'cross' && this.t - dt < 0.15 && this.t >= 0.15) Sound.bounce(0.7);
    const foot = Math.floor(((this.stride + 0.96) % 1) * 2);
    if (foot !== this.foot && this.act === 'free' && speed > 2) Sound.step(sat(speed / SPRINT), this.body.who.id);
    this.foot = foot;

    this.body.root.position.copy(this.pos); this.body.root.rotation.y = this.yaw + this.twist;
    if (this.has) {
      this.spot(this.ballM, speed);
      this.toWorld(_w, this.ballM);
      if (this.pickT < 0.16) _w.lerpVectors(this.pickFrom, _w, ss(this.pickT / 0.16));
      Ball.carry(_w, dt);
      Ball.spin.set(0, 0, 0);
    } else if (!Ball.held && this.noPick <= 0 && this.act !== 'dunk' && this.act !== 'shoot' && this.act !== 'layup') this.reachFor(0);

    if (!Baller.quick) this.pose(dt, time, speed);
  }

  reachFor(up: number): void {
    if (this.has || Ball.held || this.noPick > 0) return;
    if (!(Ball.struck || Ball.through || Ball.air > 2.2)) return;
    const dx = Ball.pos.x - this.pos.x, dz = Ball.pos.z - this.pos.z, d = Math.hypot(dx, dz), y = Ball.pos.y - this.pos.y;
    if (d > 0.78 || y > 1.5 + up || y < -0.1) return;
    this.has = true; this.pickT = 0; this.pickFrom.copy(Ball.pos);
    this.toOwn(_a, Ball.pos);
    this.hand = _a.x >= 0 ? 1 : -1;
    this.bounce = 0.75;
    Ball.held = true;
    Sound.catch_();
  }

  loft(target: Vector3, flight: number, backspin: number): void {
    const p = Ball.pos;
    _v.set((target.x - p.x) / flight, (target.y - p.y + 0.5 * GRAVITY * flight * flight) / flight, (target.z - p.z) / flight);
    const h = Math.hypot(_v.x, _v.z) || 1;
    Ball.release(_v, _spin.set((_v.z / h) * -backspin, 0, (_v.x / h) * backspin));
  }

  shoot(fill: number, half: number): void {
    const rimY = Court.dims.rim.y, d = Math.max(Math.hypot(Ball.pos.x, Ball.pos.z), 0.01);
    const miss = Math.abs(fill - SWEET) - half;
    const ax = -Ball.pos.x / d, az = -Ball.pos.z / d;
    let along = 0, across = 0, kind: 'perfect' | 'near' | 'off' = 'perfect';
    if (miss > 0) {
      const chance = 0.5 * sat(1 - miss / 0.09) * (d > Court.dims.court.arcR ? 0.8 : 1);
      if (rnd() < chance) { kind = 'near'; along = (rnd() - 0.5) * 0.08; across = (rnd() - 0.5) * 0.08; }
      else {
        const k = sat(miss / 0.3);
        kind = miss < 0.09 ? 'near' : 'off';
        along = (fill < SWEET ? -1 : 1) * (0.22 + 0.5 * k) + (rnd() - 0.5) * 0.08;
        across = (rnd() * 2 - 1) * (0.05 + 0.26 * k);
      }
    }
    if (this.press > 0 && Math.abs(along) < 0.1 && rnd() < rattle(this)) {
      along = (rnd() < 0.55 ? 1 : -1) * (0.14 + 0.1 * rnd()); across = (rnd() - 0.5) * 0.16;
    }
    _a.set(ax * along - az * across, rimY, az * along + ax * across);
    this.onShot(d > Court.dims.court.arcR ? 3 : 2);
    this.loft(_a, 0.6 + 0.085 * d, 9);
    this.let = true; this.letT = this.t; this.has = false; this.noPick = 0.5;
    if (this.ring) { Meter.flash(kind); if (kind === 'perfect') Sound.perfect(); }
    this.onRelease(kind);
  }

  spot(out: Vector3, speed: number): void {
    const h = this.hand, R = Ball.r, run = sat(speed / SPRINT), t = this.t;
    const topY = R + DRIBBLE - 0.03 * run;
    const dribble = (o: Vector3, phase: number): Vector3 => o.set(h * 0.33, R + (topY - R) * Math.abs(Math.cos(Math.PI * phase)), 0.2 + 0.12 * run);
    switch (this.act) {
      case 'shoot': {
        _a.set(h * 0.07, 0.82, 0.25); _b.set(h * 0.08, 1.3, 0.25);
        out.copy(this.from).lerp(_a, ease(0, 0.2, t)).lerp(_b, ease(0.16, 0.5, t)).lerp(_a.set(h * 0.05, 1.5, 0.31), ease(0.48, 0.68, t));
        break;
      }
      case 'pump': {
        const u = t / 0.46;
        _a.set(h * 0.08, 1.26, 0.26);
        out.copy(this.from).lerp(_a, ease(0, 0.42, u)).lerp(dribble(_b, 0), ease(0.55, 1, u));
        break;
      }
      case 'cross': {
        const u = sat(t / 0.3);
        out.set(mix(h * 0.33, -h * 0.33, ss(u)), R + 0.36 * Math.abs(Math.cos(Math.PI * u)), 0.27);
        if (u < 0.25) out.lerpVectors(this.from, out, u / 0.25);
        break;
      }
      case 'hesi': {
        const u = sat(t / 0.36);
        dribble(_a, 0); _a.y += 0.07 * Math.sin(Math.PI * u);
        out.copy(this.from).lerp(_a, ease(0, 0.3, u));
        break;
      }
      case 'spin': {
        const u = sat(t / 0.46);
        _a.set(mix(h * 0.26, -h * 0.26, ss(u)), 0.62, 0.16);
        out.copy(this.from).lerp(_a, ease(0, 0.25, u));
        break;
      }
      case 'back': case 'hop':
        _a.set(h * 0.15, this.act === 'hop' ? 0.98 : 0.74, 0.22);
        out.copy(this.from).lerp(_a, ease(0, 0.14, t));
        break;
      case 'layup': {
        _a.set(h * 0.12, 1.5, 0.34);
        out.copy(this.from).lerp(_a, ease(0.02, 0.28, t));
        break;
      }
      case 'dunk': {
        const u = sat((t - CROUCH) / (RISE - CROUCH));
        out.copy(this.from).lerp(_a.set(h * 0.34, 0.98, 0.28), ease(0, 0.3, u)).lerp(_a.set(h * 0.43, 1.3, 0.04), ease(0.24, 0.56, u));
        this.toOwn(_b, _w.set(0, Court.dims.rim.y + 0.2, 0));
        out.lerp(_b, ease(0.62, 1, u));
        break;
      }
      default:
        dribble(out, this.bounce);
        if (this.join < 0.15) out.lerpVectors(this.from, out, ss(this.join / 0.15));
    }
  }

  pose(dt: number, time: number, speed: number): void {
    const A = this.body.at, R = Ball.r, h = this.hand, t = this.t, st = this.body.stand;
    const run = sat(speed / SPRINT), go = sat(speed / 1.0), ph = this.stride;
    this.surge = chase(this.surge, (speed - this.fast) / Math.max(dt, 1e-4), 10, dt); this.fast = speed;
    P.copy(st);
    const dribbling = this.has && (this.act === 'free' || this.act === 'hesi' || this.act === 'cross' || this.act === 'land');

    this.keep = chase(this.keep, dribbling ? 1 : 0, 9, dt); this.lead = chase(this.lead, h, 7, dt);
    Clips.idle.at(M0, time * Clips.idle.fps);
    if (this.keep > 0.01) {
      Clips.dribble.at(M1, Clips.dribble.beat(this.beats, this.bounce));
      M1.mix(M2.copy(M1).mirror(), (this.lead + 1) / 2);
      M0.mix(M1, this.keep);
    }
    this.body.take(P, M0);
    Clips.jog.at(M1, ph * Clips.jog.n); Clips.sprint.at(M2, ph * Clips.sprint.n);
    const flat = ss((speed - JOG * 1.05) / (SPRINT - JOG * 1.05));
    M1.mix(M2, flat, flat * 0.85);

    Q.copy(st);
    this.toOwn(_a, _b.set(this.pos.x + this.vel.x, this.pos.y, this.pos.z + this.vel.z));
    const gl = Math.hypot(_a.x, _a.z) || 1, gx = _a.x / gl, gz = _a.z / gl;
    const low = (this.has ? 0.065 : 0.03) + 0.03 * go + 0.02 * run;
    const leg = this.body.thigh + this.body.shin, drop = A.legL.y - st.footL.y - low;
    const far = 0.92 * Math.sqrt(Math.max(leg * leg - drop * drop, 0.0004)), rate = pace(speed);
    const down = clamp((2 * far * rate) / Math.max(speed, 0.1), 0.2, 0.5);
    const reachOut = Math.min(far, (speed * down) / (2 * rate));
    const mid = TAU * (ph - down / 2);
    Q.hip.set(0.006 * go * Math.cos(mid), -low - (0.011 * go + 0.01 * run) * Math.cos(2 * mid) + 0.004 * Math.sin(time * 1.7), 0);
    for (const s of [1, -1]) {
      const foot = s > 0 ? Q.footL : Q.footR, f = (ph + (s > 0 ? 0 : 0.5)) % 1;
      let a: number, lift = 0, toe: number;
      if (f < down) { const u = f / down; a = 1 - 2 * u; toe = mix(-0.28, 0.5, u * u); }
      else {
        const u = (f - down) / (1 - down), kick = Math.sin(Math.PI * Math.pow(u, 0.6));
        a = -1 + 2 * ss(u) - 0.3 * run * kick * (1 - u);
        lift = (0.035 + 0.05 * go) * Math.sin(Math.PI * u) + (0.02 + 0.2 * run) * kick;
        toe = mix(0.5, -0.28, ss(u)) + (0.25 + 0.6 * run) * kick * (1 - u);
      }
      foot.x += gx * a * reachOut * go - s * (0.045 + 0.025 * run) * go; foot.z += gz * a * reachOut * go;
      foot.y += lift * go;
      if (s > 0) Q.toeL = toe * go; else Q.toeR = toe * go;
      (s > 0 ? Q.kneeL : Q.kneeR).set(s * 0.2 + gx * 0.5 * go, 0, 1);
    }
    Q.hip.x += M1.hip.x * leg * 0.5;
    const tip = M1.lean.z * 0.3;
    const twist = mix(0.6, 0.45, run);
    Q.lean.set(M1.lean.x * 0.55 + (this.has ? 0.05 : 0), M1.lean.y * twist, tip + clamp(-this.turn * 0.035, -0.22, 0.22));
    Q.spine.set(M1.spine.x * 0.55 + (this.has ? 0.08 : 0), M1.spine.y * twist - (dribbling ? this.lead * 0.12 : 0), M1.spine.z * 0.06 - tip * 0.9);
    Q.hip.x -= 0.5 * Math.sin(Q.lean.x + Q.spine.x) * (M1.lean.y + 0.6 * M1.spine.y) * twist;
    P.mix(Q, go);
    if (this.act === 'free' || this.act === 'hesi' || this.act === 'cross') { const k = clamp(this.surge * 0.011, -0.12, 0.15); P.lean.x += k * 0.6; P.spine.x += k * 0.4; }
    this.body.arms(P, M0.mix(M1, go), mix(Math.PI, mix(ELBOW_JOG, ELBOW_SPRINT, flat), go));
    const B = this.body.keeper ? this.body.keeper.ball(this.ballM, this.has, R, dt) : this.ballM;
    const ball = h > 0 ? P.handL : P.handR, ballFing = h > 0 ? P.fingL : P.fingR, ballPalm = h > 0 ? P.palmL : P.palmR, ballElbow = h > 0 ? P.elbowL : P.elbowR;
    const off = h > 0 ? P.handR : P.handL, offFing = h > 0 ? P.fingR : P.fingL, offPalm = h > 0 ? P.palmR : P.palmL, offElbow = h > 0 ? P.elbowR : P.elbowL;
    const hold = (under: number, wrist: number): void => {
      const g = R + 0.012;
      ball.set(B.x + h * g * (1 - under) + h * 0.02 * under, B.y - g * 0.75 * under, B.z - g * 0.66 * under);
      const a = mix(2.42, -0.5, wrist);
      ballFing.set(0, 0.2, 1).lerp(_v.set(0, Math.sin(a), Math.cos(a)), under).normalize();
      ballPalm.set(-h, 0, 0).lerp(_v.set(-h * 0.1, -Math.cos(a), Math.sin(a)), under).normalize();
      ballElbow.set(h * 0.7, -0.6, -0.4).lerp(_v.set(h * 0.5, -0.8, 0.4), under);
      off.set(B.x - h * g, B.y + 0.02, B.z + 0.02); offFing.set(0, 0.9, 0.4); offPalm.set(h, 0, 0); offElbow.set(-h * 0.9, -0.5, 0.1);
    };
    if (dribbling) {
      const g = R + 0.012, top = R + DRIBBLE - 0.03 * run + g, b = this.bounce;
      const tip = this.act !== 'free' ? 0.25 : b < 0.5 ? mix(0.1, 0.8, ss(sat(b / 0.3))) : b < 0.9 ? mix(0.8, -0.1, ss((b - 0.5) / 0.4)) : mix(-0.1, 0.1, (b - 0.9) / 0.1);
      ball.set(B.x, Math.max(B.y + g, top - 0.1), B.z);
      ballFing.set(h * 0.2, -Math.sin(tip), Math.cos(tip)); ballPalm.set(0, -Math.cos(tip), -Math.sin(tip)); ballElbow.set(h * 0.8, 0.05, -0.6);
      if (this.act === 'cross') {
        const u = sat(t / 0.3), k = Math.sin(Math.PI * u);
        P.hip.y -= 0.07 * k; P.hip.x += -h * 0.05 * (u - 0.5) * 2 * k; P.lean.x += 0.1 * k; P.lean.z += h * 0.16 * (1 - 2 * u);
        if (u > 0.4) { off.set(B.x, Math.max(B.y + g, 0.5), B.z); offFing.set(-h * 0.2, -0.25, 1); offPalm.set(0, -1, -0.25); offElbow.set(-h * 0.8, 0.05, -0.6); }
      }
      if (this.act === 'hesi') { const k = Math.sin(Math.PI * sat(t / 0.36)); P.hip.y += 0.05 * k; P.lean.x -= 0.1 * k; P.spine.x -= 0.1 * k; }
    }
    let lookUp = 0;
    switch (this.act) {
      case 'shoot': {
        const dip = Math.sin(Math.PI * sat(t / LIFT)), up = ease(LIFT, LIFT + 0.14, t) * ss(sat(this.pos.y / 0.22)), rel = this.let ? ease(0, 0.12, t - this.letT) : 0;
        P.hip.set(0, -0.03 - 0.13 * dip, 0); P.lean.set(0.03 + 0.1 * dip - 0.07 * up, 0, 0); P.spine.set(0.1 * dip - 0.1 * up, -h * 0.1, 0);
        P.footL.copy(st.footL).x += 0.02; P.footR.copy(st.footR).x -= 0.02;
        P.footL.y += 0.02 * up; P.footR.y += 0.045 * up; P.toeL = P.toeR = 0.6 * up;
        if (this.let) {
          B.copy(this.ballM.set(h * 0.05, 1.5 + 0.03 * rel, 0.31 + 0.07 * rel)).add(this.body.keeper?.lift ?? ZERO);
          hold(1, 1.12 * rel);
          ball.lerp(_a.set(h * 0.36, 1.42, 0.26), rel); ballElbow.lerp(_a.set(h, -0.3, -0.1), rel);
          off.lerp(_a.set(-h * 0.36, 0.9, 0.14), rel); offFing.lerp(_a.set(-h * 0.15, 1, 0.25), rel).normalize();
          offPalm.lerp(_a.set(h, 0, 0.1), rel).normalize(); offElbow.lerp(_a.set(-h, -0.6, -0.2), rel);
        } else hold(ease(0.14, 0.44, t), 0);
        P.reach = 1.22; lookUp = 0.12;
        break;
      }
      case 'pump': {
        const u = sat(t / 0.46), k = Math.sin(Math.PI * ease(0, 1, u));
        P.hip.set(0, -0.06 + 0.05 * k, 0); P.lean.set(0.05, 0, 0); P.spine.set(0.1 - 0.12 * k, 0, 0);
        P.footL.copy(st.footL); P.footR.copy(st.footR); P.toeL = P.toeR = 0.35 * k;
        hold(ease(0.1, 0.45, u) * (1 - ease(0.6, 0.95, u)), 0);
        P.reach = 1.15; lookUp = 0.1;
        break;
      }
      case 'hop': case 'back': {
        const k = this.act === 'back' ? Math.sin(Math.PI * sat(t / 0.38)) : sat(this.pos.y / 0.4);
        P.hip.set(0, -0.06 - (this.act === 'back' ? 0.05 * (1 - k) : 0), 0); P.lean.set(this.act === 'back' ? -0.1 * k : 0.05, 0, 0); P.spine.set(0.12, 0, 0);
        P.footL.copy(st.footL); P.footR.copy(st.footR);
        P.footL.y += 0.05 * k; P.footR.y += 0.09 * k; P.footL.z += 0.06 * k; P.footR.z -= 0.08 * k; P.toeL = P.toeR = 0.5 * k;
        hold(0, 0);
        break;
      }
      case 'spin': {
        const k = Math.sin(Math.PI * sat(t / 0.46));
        P.hip.y -= 0.06 * k; P.lean.x += 0.12 * k; P.spine.x += 0.1 * k;
        hold(0, 0);
        break;
      }
      case 'jump': {
        if (this.was !== 'jump') this.cJump = this.foe && (this.foe.has || Defence.shooter === this.foe) ? 1 : 0;
        if (this.cJump) { this.contest(t, dt); lookUp = 0.2; break; }
        const k = sat(this.pos.y / 0.3), c = 1 - sat(t / 0.1);
        P.hip.set(0, -0.03 - 0.1 * c, 0); P.lean.set(0.02, 0, 0); P.spine.set(-0.06 * k, 0, 0);
        P.footL.copy(st.footL); P.footR.copy(st.footR); P.footL.y += 0.03 * k; P.footR.y += 0.07 * k; P.toeL = P.toeR = 0.6 * k;
        for (const s of [1, -1]) {
          (s > 0 ? P.handL : P.handR).set(s * 0.17, mix(0.9, 1.5, k), mix(0.2, 0.16, k));
          (s > 0 ? P.fingL : P.fingR).set(0, 1, 0.25); (s > 0 ? P.palmL : P.palmR).set(-s * 0.4, 0, 1); (s > 0 ? P.elbowL : P.elbowR).set(s, -0.3, 0.3);
        }
        P.reach = 1.2; lookUp = 0.22;
        break;
      }
      case 'layup': {
        const u = sat(t / 0.64), k = Math.sin(Math.PI * u), rel = this.let ? ease(0, 0.14, t - this.letT) : 0;
        P.hip.set(0, -0.04, 0); P.lean.set(0.14 - 0.1 * k, 0, 0); P.spine.set(0.02, h * 0.15, 0);
        P.footL.copy(st.footL); P.footR.copy(st.footR);
        const knee = h > 0 ? P.footL : P.footR, trail = h > 0 ? P.footR : P.footL;
        knee.y += 0.2 * k; knee.z += 0.16 * k; trail.z -= 0.12 * k; trail.y += 0.03 * k;
        if (h > 0) { P.toeL = 0.3 * k; P.toeR = 0.7 * k; } else { P.toeR = 0.3 * k; P.toeL = 0.7 * k; }
        if (this.let) B.copy(this.ballM.set(h * 0.12, 1.5, 0.34)).add(this.body.keeper?.lift ?? ZERO);
        ball.set(B.x, B.y - (R + 0.012) * (1 - 0.6 * rel), B.z - 0.03 + 0.1 * rel); ballFing.set(0, 0.5 - 0.6 * rel, 0.86); ballPalm.set(0, 1, 0.1 + 0.5 * rel); ballElbow.set(h * 0.5, -1, 0.2);
        off.set(-h * 0.32, 0.9, 0.18); offFing.set(-h * 0.2, 0.7, 0.7); offPalm.set(h, 0, 0.2); offElbow.set(-h, -0.5, 0);
        if (this.let) {
          const over = Math.PI * ease(0.03, 0.18, t - this.letT), down = ease(this.letT + 0.14, 0.64, t);
          ball.lerp(_a.set(h * 0.2, 1.34, 0.3), ease(0.06, 0.14, t - this.letT)).lerp(_a.set(h * 0.3, 0.8, 0.1), down);
          ballFing.lerp(_a.set(h * 0.1, -0.6, 0.8), over / Math.PI).normalize(); ballPalm.set(-h * Math.sin(over), Math.cos(over), 0.15);
          ballElbow.lerp(_a.set(h, -0.5, -0.3), down);
          off.lerp(_a.set(-h * 0.3, 0.8, 0.08), down); offFing.lerp(_a.set(0, -0.6, 0.8), down).normalize(); offPalm.lerp(_a.set(h * 0.4, -1, 0), down).normalize();
        }
        P.reach = 1.25; lookUp = 0.22;
        break;
      }
      case 'dunk': {
        const u = sat((t - CROUCH) / (RISE - CROUCH)), c = Math.sin(Math.PI * sat(t / CROUCH)) * (t < CROUCH ? 1 : 0);
        const hung = t >= RISE ? 1 : 0, fall = t >= RISE + HANG ? 1 : 0;
        P.hip.set(0, -0.03 - 0.14 * c, 0); P.lean.set(0.08 * c - 0.22 * ease(0.2, 0.7, u) + 0.3 * ease(0.75, 1, u) - 0.12 * fall, 0, 0);
        P.spine.set(0.1 * c - 0.18 * ease(0.2, 0.7, u) + 0.28 * ease(0.75, 1, u), -h * 0.2 * ease(0.2, 0.7, u) * (1 - hung), 0);
        P.footL.copy(st.footL); P.footR.copy(st.footR);
        const near = fall ? ss(sat(this.pos.y / 0.5)) : 1, tuck = ease(0.1, 0.6, u) * (fall ? 0.4 * near : 1);
        P.footL.y += 0.16 * tuck; P.footR.y += 0.1 * tuck; P.footL.z -= 0.1 * tuck; P.footR.z -= 0.14 * tuck; P.toeL = P.toeR = 0.7 * ease(0, 0.3, u) * mix(0.3, 1, near);
        const back = ease(RISE - 0.08, RISE + 0.06, t) * (1 - ease(RISE + HANG + 0.1, RISE + HANG + 0.35, t));
        _v.set(0, 0.05 * back + (this.body.keeper ? this.body.keeper.rise(this.toOwn(_d, _w.set(0, Court.dims.rim.y + 0.2, 0))) * ease(0.5, 1, u) * (1 - ease(RISE + HANG + 0.1, RISE + HANG + 0.35, t)) : 0), -0.2 * back);
        P.hip.add(_v); P.footL.add(_v); P.footR.add(_v); P.lean.x -= 0.1 * back; P.spine.x -= 0.1 * back;
        if (hung && !fall) {
          this.toOwn(ball, _w.set(this.away.x * Solid.rimR, Court.dims.rim.y + 0.02 + Court.dip * -0.3, this.away.z * Solid.rimR));
          ballFing.set(0, 0.2, 1); ballPalm.set(0, -1, 0); ballElbow.set(h * 0.6, -0.3, -0.6);
          P.lean.x += 0.07 * Math.sin((t - RISE) * 16);
        } else if (!hung) {
          ball.set(B.x, B.y, B.z); ball.y += (R + 0.012) * mix(-0.2, 1, ease(0.6, 1, u)); ball.z -= (R + 0.012) * mix(0.9, 0, ease(0.6, 1, u));
          ballFing.set(0, mix(0.9, -0.3, ease(0.6, 1, u)), mix(0.3, 1, ease(0.6, 1, u))); ballPalm.set(0, mix(0.2, -1, ease(0.6, 1, u)), mix(1, 0.1, ease(0.6, 1, u))); ballElbow.set(h * 0.8, -0.2, -0.5);
        } else {
          const f = ease(RISE + HANG, RISE + HANG + 0.22, t);
          this.toOwn(_a, _w.set(this.away.x * Solid.rimR, Court.dims.rim.y + 0.02, this.away.z * Solid.rimR));
          ball.copy(_a).lerp(_b.set(h * 0.42, 1.02, 0.14), ease(RISE + HANG, RISE + HANG + 0.08, t)).lerp(_b.set(h * 0.27, 0.8, 0.22), ease(RISE + HANG + 0.04, RISE + HANG + 0.2, t));
          ballFing.set(0, 0.2, 1).lerp(_b.set(h * 0.2, -0.3, 1), f).normalize(); ballPalm.set(0, -1, 0).lerp(_b.set(-h * 0.3, -1, 0), f).normalize(); ballElbow.set(h * 0.6, -0.3, -0.6).lerp(_b.set(h, -0.5, -0.3), f);
        }
        const g = R + 0.012, held = ease(0.3, 0.5, u), slam = ease(0.72, 1, u), rest = ease(RISE, RISE + 0.16, t), land = ease(RISE + HANG, RISE + HANG + 0.22, t);
        off.set(B.x - h * g, B.y, B.z).lerp(_a.set(-h * 0.27, 1.1, 0.26), held).lerp(_a.set(-h * 0.3, 0.72, -0.1), slam).lerp(_a.set(-h * 0.24, 0.64, 0.03), rest).lerp(_a.set(-h * 0.28, 0.8, 0.22), land).add(_v);
        offFing.set(0, 0.6, 0.8).lerp(_a.set(0, 0.8, 0.6), held).lerp(_a.set(0, -0.8, -0.5), slam).lerp(_a.set(0, -1, 0.15), rest).lerp(_a.set(-h * 0.2, -0.3, 1), land).normalize();
        offPalm.set(h, 0, 0).lerp(_a.set(h * 0.4, 0, 1), held).lerp(_a.set(h * 0.3, 0, -1), slam).lerp(_a.set(h, 0, 0), rest).lerp(_a.set(h * 0.3, -1, 0), land).normalize();
        offElbow.set(-h * 0.9, -0.5, 0.1).lerp(_a.set(-h, -0.4, -0.2), held).lerp(_a.set(-h * 0.6, 0, -1), slam).lerp(_a.set(-h, -0.2, -0.3), rest).lerp(_a.set(-h, -0.5, -0.3), land);
        P.reach = hung && !fall ? 1.2 : 1.12; lookUp = 0.26 * (1 - fall);
        break;
      }
      case 'land':
        break;
      case 'reach':
        break;
    }
    this.defend(dt, time, speed, gx, gz);
    if (this.act !== this.was) { this.fromL.copy(this.shown.footL); this.fromR.copy(this.shown.footR); this.fromToeL = this.shown.toeL; this.fromToeR = this.shown.toeR; }
    if ((this.act === 'shoot' || this.act === 'layup' || this.act === 'dunk' || this.act === 'pump' || this.act === 'jump' || this.act === 'hop') && t < 0.16) {
      const g = ease(0, 0.16, t);
      P.footL.lerpVectors(this.fromL, P.footL, g); P.footR.lerpVectors(this.fromR, P.footR, g);
      P.toeL = mix(this.fromToeL, P.toeL, g); P.toeR = mix(this.fromToeR, P.toeR, g);
    }
    if (this.pos.y > 0) this.downT = 0; else this.downT += dt;
    if (this.downT < 0.3) { const k = Math.sin(Math.PI * this.downT / 0.3); P.hip.y -= 0.09 * k; P.lean.x += 0.07 * k; P.spine.x += 0.06 * k; }
    if (this.has) _w.set(0, Court.dims.rim.y, 0); else _w.copy(Ball.pos);
    if (this.stance > 0.01 && this.foe) _w.lerp(_d.set(this.foe.pos.x, this.foe.pos.y + 0.95, this.foe.pos.z), 0.7 * this.stance);
    this.toOwn(_a, _w);
    const aside = Math.atan2(_a.x, _a.z), see = (1 - ease(1.0, 1.6, Math.abs(aside))) * (this.act === 'spin' ? 0 : 1);
    const lookYaw = clamp(aside, -0.85, 0.85) * see;
    const lookPitch = (this.has ? -lookUp : clamp(-Math.atan2(_a.y - 1.25, Math.hypot(_a.x, _a.z)), -0.3, 0.4)) * (this.has ? 1 : see);
    const into = this.act === 'free' || this.act === 'hesi' || this.act === 'cross' ? clamp(this.turn * 0.06, -0.3, 0.3) : 0;
    this.lookP = chase(this.lookP, (P.lean.x + P.spine.x) * 0.3 + lookPitch, 12, dt); this.lookY = chase(this.lookY, lookYaw + into, 12, dt);
    this.spring(dt);

    this.flow = this.act === 'free' || this.act === 'hesi' || this.act === 'cross' ? chase(this.flow, 1, 5, dt) : 0;
    const kb = 1 - Math.exp(-mix(24, 90, this.flow) * dt), kf = 1 - Math.exp(-mix(45, 600, this.flow) * dt), kh = 1 - Math.exp(-90 * dt);
    this.shown.hip.lerp(P.hip, kb); this.shown.lean.lerp(P.lean, kb); this.shown.spine.lerp(P.spine, kb); this.body.level(this.shown, this.lookP, this.lookY);
    this.shown.footL.lerp(P.footL, kf); this.shown.footR.lerp(P.footR, kf); this.shown.kneeL.lerp(P.kneeL, kb); this.shown.kneeR.lerp(P.kneeR, kb);
    this.shown.toeL += (P.toeL - this.shown.toeL) * kf; this.shown.toeR += (P.toeR - this.shown.toeR) * kf;
    if (this.act !== this.was) {
      if ((this.act === 'land' || this.act === 'free') && (this.was === 'shoot' || this.was === 'layup' || this.was === 'dunk' || this.was === 'jump' || this.was === 'hop')) this.loose = 1;
      this.was = this.act;
    }
    this.loose = Math.max(0, this.loose - dt / 0.6);
    const kl = 1 - Math.exp(-mix(90, 4, Math.sqrt(this.loose)) * dt);
    for (const k of ['handL', 'handR', 'elbowL', 'elbowR', 'fingL', 'fingR', 'palmL', 'palmR'] as const) this.shown[k].lerp(P[k], this.has && k.endsWith(h > 0 ? 'L' : 'R') ? kh : kl);
    this.shown.reach += (P.reach - this.shown.reach) * kb;
    this.body.solve(this.shown);

    this.moodT -= dt;
    if (this.moodT <= 0) this.mood = 'calm';
    const face = FACES[this.mood];
    let eyes = face[0];
    this.blink -= dt;
    if (this.blink < 0 && (eyes === 0 || eyes === 3)) { eyes = this.blink > -0.04 ? 1 : this.blink > -0.11 ? 2 : 1; if (this.blink < -0.15) this.blink = 1.8 + rnd() * 3.2; }
    else if (this.blink < -0.15) this.blink = 1 + rnd() * 2;
    this.body.face.set(eyes, face[1], face[2], 0);
  }

  private measure(): void {
    if (this.headW) return;
    const b = this.body, k = b.who.keepOut;
    this.headW = (0.235 * b.height) / 1.5;
    if (k) for (const s of k.shells) if (s.bone === 'head') this.headW = Math.max(this.headW, Math.abs(s.at[0]) + s.r[0]);
    this.armLen = b.upper + b.lower + b.palm.L.distanceTo(b.at.handL);
  }
  private fit(out: Vector3, sh: Vector3, s: number, mid: number, share: number): Vector3 {
    if (out.y > sh.y - 0.02) { const x = mid + s * (this.headW + 0.1); out.x = s > 0 ? Math.max(out.x, x) : Math.min(out.x, x); }
    _v.subVectors(out, sh);
    const l = _v.length(), m = share * this.armLen;
    if (l > m) out.copy(sh).addScaledVector(_v, m / l);
    return out;
  }
  private hand4(s: number, w: number, at: Vector3, fx: number, fy: number, fz: number, px: number, py: number, pz: number, ex: number, ey: number, ez: number): void {
    if (w <= 0) return;
    const L = s > 0;
    (L ? P.handL : P.handR).lerp(at, w);
    (L ? P.fingL : P.fingR).lerp(_v.set(fx, fy, fz).normalize(), w).normalize();
    (L ? P.palmL : P.palmR).lerp(_v.set(px, py, pz).normalize(), w).normalize();
    (L ? P.elbowL : P.elbowR).lerp(_v.set(ex, ey, ez), w);
  }

  private defend(dt: number, time: number, speed: number, gx: number, gz: number): void {
    const foe = this.foe;
    if (this.has || !foe) { this.stance = this.closing = this.lunge = this.def = 0; return; }
    this.measure();
    const st = this.body.stand, act = this.act, ground = act === 'free' || act === 'land' || act === 'reach';
    this.toOwn(_c, Ball.pos);
    const gap = Math.hypot(foe.pos.x - this.pos.x, foe.pos.z - this.pos.z) || 1e-3, near = sat((2.6 - gap) / 1.3);
    const hold = act === 'reach' || this.beaten > 0;
    this.stance = chase(this.stance, hold ? this.stance : ground && foe.has ? this.guard * (0.55 + 0.45 * near) : 0, 6, dt);
    const at = (this.vel.x * (foe.pos.x - this.pos.x) + this.vel.z * (foe.pos.z - this.pos.z)) / gap;
    this.closing = chase(this.closing, ground && foe.has && gap > 2.0 && gap < 5.5 && at > 1.5 ? 1 : 0, 6, dt);
    this.low = chase(this.low, _c.x >= 0 ? 1 : -1, 8, dt);
    this.trace.lerp(_c, 1 - Math.exp(-11 * dt));
    const rs = this.reachHand;
    if (act === 'reach') { const t = this.t; this.lunge = t < 0.11 ? 1 - (1 - t / 0.11) ** 2 : t < 0.17 ? 1 : mix(1, 0.45, ss((t - 0.17) / (REACH_T - 0.17))); }
    else this.lunge = chase(this.lunge, Math.min(this.lunge, this.beaten > 0 ? 0.45 * ss(sat(this.beaten / (BEATEN - REACH_T + REACH_HIT))) : 0), 9, dt);
    const tall = Math.max(sat((_c.y - 0.95) / 0.35), foe.act === 'shoot' || foe.act === 'pump' ? 1 : 0);
    const S = ground ? this.stance : 0, open = ss((speed - 2.0) / 1.3);
    if (this.pos.y <= 0 && this.downT > 0.5) this.cJump = 0;
    this.def = chase(this.def, this.cJump || act === 'reach' || this.lunge > 0.02 ? 1 : sat(Math.max(S, this.closing) * 1.6), 12, dt);

    if (S > 1e-3) {
      const leg = this.body.thigh + this.body.shin, w = S * (1 - open), k = sat(speed / 0.5);
      const f = clamp(speed / 0.4, 1.6, 4.8);
      this.slideP = (this.slideP + dt * f) % 1;
      const u = this.slideP, vT = speed / f, half = 0.07 + 0.02 * near, stag = 0.035;
      for (let s = 1; s >= -1; s -= 2) {
        const first = s > 0, sw = first ? (u < 0.5 ? ss(u * 2) : 1) : u < 0.5 ? 0 : ss(u * 2 - 1);
        const along = vT * (sw - u - (first ? 0.25 : -0.25)), swing = first ? (u < 0.5 ? u * 2 : -1) : u >= 0.5 ? u * 2 - 1 : -1;
        const rest = first ? st.footL : st.footR, foot = first ? P.footL : P.footR;
        const lift = swing >= 0 ? 0.035 * k * Math.sin(Math.PI * swing) : 0, ahead = stag * (first ? -this.low : this.low);
        foot.lerp(_a.set(rest.x + s * half + gx * along, rest.y + lift, rest.z + ahead + gz * along), w);
        const toe = swing >= 0 ? 0.12 + 0.25 * k * Math.sin(Math.PI * swing) : 0.12;
        if (first) P.toeL = mix(P.toeL, toe, w); else P.toeR = mix(P.toeR, toe, w);
        (first ? P.kneeL : P.kneeR).lerp(_a.set(s * 0.45, 0, 1), w);
      }
      P.hip.lerp(_a.set(0.02 * Math.sin(time * 2.3) * (1 - k) + 0.02 * gx * k, -leg * (0.2 + 0.1 * near) + 0.04 * tall, -0.035), w);
      P.lean.lerp(_a.set(0.24 - 0.1 * tall, 0, -0.06 * gx * k), w);
      P.spine.lerp(_a.set(-0.09, 0, 0), w);
      const tw = S * open;
      if (tw > 1e-3) {
        const th = gx * 1.0 * tw, lane = Math.abs(st.footL.x), c = Math.cos(th), sn = Math.sin(th);
        P.lean.y += th; P.spine.y -= 0.45 * th;
        P.footL.x += lane * (c - 1); P.footL.z -= lane * sn; P.footR.x -= lane * (c - 1); P.footR.z += lane * sn;
        P.kneeL.lerp(_a.set(gx, 0, Math.max(gz, 0.3)), tw); P.kneeR.lerp(_a, tw);
      }
    }
    if (this.closing > 1e-3 && ground) { const k = this.closing * near; P.lean.x -= 0.12 * k; P.hip.y -= 0.04 * k; }
    const L = this.lunge;
    if (L > 1e-3) {
      P.hip.z += 0.06 * L; P.hip.y -= 0.045 * L; P.lean.x += 0.2 * L; P.spine.x += 0.08 * L; P.spine.y -= rs * 0.28 * L; P.spine.z += rs * 0.05 * L;
      const step = rs > 0 ? P.footL : P.footR, back = rs > 0 ? P.footR : P.footL;
      const lift = act === 'reach' ? Math.sin(Math.PI * sat(this.t / 0.13)) : Math.sin(Math.PI * sat(1 - L / 0.45));
      step.z += 0.15 * L; step.x += rs * 0.03 * L; step.y += 0.035 * lift; back.z -= 0.03 * L;
      if (rs > 0) P.toeL += 0.2 * lift; else P.toeR += 0.2 * lift;
    }

    const co = this.closing * sat((3.6 - gap) / 1.2);
    const wa = Math.max(S * (1 - 0.6 * open), act === 'jump' ? 0 : co);
    const up = Math.max(tall, co);
    this.body.shoulder(_sL, P, 1); this.body.shoulder(_sR, P, -1);
    const mid = (_sL.x + _sR.x) / 2;
    if (wa > 1e-3 && act !== 'jump') for (let s = 1; s >= -1; s -= 2) {
      const sh = s > 0 ? _sL : _sR, b = s > 0 ? (1 + this.low) / 2 : (1 - this.low) / 2, la = 1 - b, lo = b * (1 - up), co = b * up;
      _a.set(sh.x + s * 0.25 + s * 0.012 * Math.sin(time * 1.9 + s), sh.y - 0.03 + 0.02 * Math.sin(time * 2.6 + s), sh.z + 0.2);
      _b.set(sh.x + s * 0.08 + clamp(this.trace.x - sh.x, -0.14, 0.14) * 0.7, sh.y - 0.3 + clamp((this.trace.y - 0.45) * 0.45, -0.08, 0.08), sh.z + 0.22);
      _d.subVectors(_c, sh); _d.y = Math.max(_d.y, foe.pos.y - this.pos.y + 1.75 - sh.y); _d.y = Math.max(_d.y, Math.hypot(_d.x, _d.z) * 1.3); _d.normalize();
      _w.copy(sh).addScaledVector(_d, 0.88 * this.armLen);
      _b.lerp(_w, up); _a.lerp(_b, b);
      this.fit(_a, sh, s, mid, 0.9);
      this.hand4(s, wa, _a,
        la * s * 0.15 + lo * s * 0.25 + co * _d.x, la + lo * -0.4 + co * _d.y, la * 0.15 + lo + co * _d.z,
        lo * -s * 0.5, la * 0.1 + lo * 0.45 + co * 0.2, la + lo * 0.4 + co,
        s * (la + lo * 0.8 + co), la * -0.7 + lo * -0.35 + co * -0.3, la * -0.1 + lo * -0.5 + co * -0.2);
    }
    if (L > 1e-3) {
      const sh = rs > 0 ? _sL : _sR, so = rs > 0 ? _sR : _sL, wl = Math.min(1, L * 3);
      _b.set(sh.x + rs * 0.08, sh.y - 0.3, sh.z + 0.2).lerp(_a.set(rs * 0.22, 0.55, 0.62), sat(L / 0.9));
      this.hand4(rs, wl, _b, rs * 0.1, -0.35, 1, -rs * 0.3, -0.6, 0.3, rs * 0.7, -0.6, -0.3);
      _b.set(so.x - rs * 0.24, so.y - 0.15, so.z + 0.05);
      this.hand4(-rs, wl, _b, -rs * 0.6, -0.4, 0.6, 0, -1, 0.1, -rs * 0.8, -0.5, -0.3);
      P.reach = Math.max(P.reach, 1.12);
    }
  }

  private contest(t: number, dt: number): void {
    this.measure();
    const st = this.body.stand, k = sat(this.pos.y / 0.3), c = 1 - sat(t / 0.1);
    this.toOwn(_c, Ball.pos);
    if (this.was !== 'jump') { this.cSide = _c.x >= 0 ? 1 : -1; this.swatT = 9; }
    const s = this.cSide;
    this.swatT += dt;
    if (this.mood === 'cool' && this.moodT > 1.2 - 1.5 * dt && this.swatT > 1) this.swatT = 0;
    const sw = this.swatT < 1 ? ease(0, 0.16, this.swatT) : 0, fall = ease(0.36, 0.6, t);
    P.hip.set(0, -0.03 - 0.1 * c, 0); P.lean.set(0.05, 0, 0); P.spine.set(-0.05 * k, -s * 0.16 * k, s * 0.08 * k);
    P.footL.copy(st.footL); P.footR.copy(st.footR);
    P.footL.x += 0.03; P.footR.x -= 0.03; P.footL.z -= 0.03 * k; P.footR.z -= 0.03 * k;
    P.footL.y += (s > 0 ? 0.08 : 0.045) * k; P.footR.y += (s > 0 ? 0.045 : 0.08) * k; P.toeL = P.toeR = 0.6 * k;
    P.kneeL.set(0.25, 0, 1); P.kneeR.set(-0.25, 0, 1);
    this.body.shoulder(_sL, P, 1); this.body.shoulder(_sR, P, -1);
    const mid = (_sL.x + _sR.x) / 2, sh = s > 0 ? _sL : _sR, so = s > 0 ? _sR : _sL;
    _c.y = Math.max(_c.y, this.foe!.pos.y - this.pos.y + 1.75);
    _d.subVectors(_c, sh); _d.y = Math.max(_d.y, Math.hypot(_d.x, _d.z) * 1.8); _d.normalize();
    _a.copy(sh).addScaledVector(_d, 0.95 * this.armLen);
    _a.y -= 0.26 * sw; _a.z += 0.14 * sw;
    _a.lerp(_b.set(sh.x + s * 0.2, sh.y + 0.08, sh.z + 0.16), 0.5 * fall);
    this.fit(_a, sh, s, mid, 0.97);
    this.hand4(s, 1, _a, mix(_d.x, s * 0.1, sw), mix(_d.y, -0.6, sw), mix(_d.z, 1, sw), 0, mix(0.15, -1, sw), mix(1, 0.3, sw), s, -0.3, -0.3);
    _b.set(so.x - s * 0.24, so.y - 0.04 + 0.08 * k, so.z + 0.1).lerp(_a.set(so.x - s * 0.2, so.y - 0.2, so.z + 0.12), fall);
    this.hand4(-s, 1, _b, -s * 0.8, 0.1, 0.5, 0, -1, 0.2, -s * 0.6, -0.7, -0.3);
    P.reach = 1.04;
  }

  private spring(dt: number): void {
    const w = this.def;
    if (w <= 1e-3) { this.springL.copy(P.handL); this.springR.copy(P.handR); this.velL.set(0, 0, 0); this.velR.set(0, 0, 0); return; }
    const W = this.act === 'reach' ? JAB_W : ARM_W, n = dt > 1 / 45 ? 3 : 1, h = dt / n;
    for (let i = 0; i < n; i++) {
      this.velL.addScaledVector(_v.subVectors(P.handL, this.springL), W * W * h).multiplyScalar(1 - 2 * ARM_Z * W * h);
      this.springL.addScaledVector(this.velL, h);
      this.velR.addScaledVector(_v.subVectors(P.handR, this.springR), W * W * h).multiplyScalar(1 - 2 * ARM_Z * W * h);
      this.springR.addScaledVector(this.velR, h);
    }
    P.handL.lerp(this.springL, w); P.handR.lerp(this.springR, w);
    this.body.shoulder(_sL, P, 1); this.body.shoulder(_sR, P, -1);
    const mid = (_sL.x + _sR.x) / 2, x = this.headW + 0.08;
    if (P.handL.y > _sL.y - 0.08) P.handL.x = mix(P.handL.x, Math.max(P.handL.x, mid + x), w);
    if (P.handR.y > _sR.y - 0.08) P.handR.x = mix(P.handR.x, Math.min(P.handR.x, mid - x), w);
    if (w > 0.5) this.loose = 0;
  }

  put(x: number, z: number, has = true, yaw = Math.atan2(-x, -z)): void {
    this.pos.set(x, 0, z); this.vel.set(0, 0, 0); this.yaw = yaw; this.act = 'free'; this.has = has; this.t = 0; this.join = 9;
    if (has) Ball.held = true;
    this.shown.copy(this.body.stand); this.keep = has ? 1 : 0; this.lead = this.hand;
  }
}
