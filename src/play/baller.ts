// Someone on the court: what he is asked to do, and how he looks doing it. The hero is one of these with the player's
// keys for a mind; a rival is another with a mind of its own (brain.ts). Either way the body is told the same things.
//
// With the ball he dribbles it (in one hand; it can be put in the left or the right). Asking for a shot gathers it and
// goes up while a ring at his feet fills; letting go is the release, and how near the top of the ring it came decides
// how true the shot flies. A jump goes to the rim when it is near (a dunk close in, a lay-up from a little further)
// and is a plain jump anywhere else. He can hop back, and show a shot without taking it. Without the ball he runs,
// jumps for it, and picks it up when he reaches it.
//
// Each frame a pose is worked out from what he is doing (where the hips are, where each hand and foot should be) and
// the body bends to it (figure.ts). How he stands, how his trunk turns and his arms swing as he runs, and how he sits
// over a dribble come from recordings of people doing those things (clips.ts); what has to be exact is worked out on
// top of them: his feet on the floor, his hand on the ball, the shot, the dunk.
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
// eyes, brows, mouth: which picture of each (see public/assets/face/face_atlas.json)
const FACES: Record<Mood, [number, number, number]> = { calm: [0, 0, 0], aim: [3, 1, 0], joy: [5, 3, 3], strain: [6, 4, 4], wow: [7, 3, 5], cool: [4, 2, 1] };

// how fast he goes (m/s), and how quickly he gets there
const JOG = 4.3, SPRINT = 6.3, PUSH = 30;
// a shot, from the moment E goes down (s): the ring is full at FILL; he dips, leaves the ground at LIFT and is highest at APEX
const FILL = 0.74, LIFT = 0.34, APEX = 0.677, HOP = 0.5;
/** where on the ring a perfect release is (a share of FILL), and half the width of that mark close in and far out */
const SWEET = 0.915, WIDE = 0.062, NARROW = 0.04;
/** (for a mind that times its own release, brain.ts) */
export const SHOT = { FILL, SWEET };
// going to the rim
const DUNK_FROM = 3.5, LAY_FROM = 6.0, CROUCH = 0.12, RISE = 0.5, HANG = 0.26;
/** (how near the rim a dunk and a lay-up go up from, and how long a dunk takes to reach the rim: for the practice) */
export const LEAP = { DUNK_FROM, LAY_FROM, RISE };
/** How far the ball comes up off the floor in a dribble (m, to its middle above its own radius): to his waist. */
const DRIBBLE = 0.37;
/** How many steps (a left and a right) he takes a second, at a speed: short legs go round quickly. */
const pace = (speed: number): number => 1.55 + 0.28 * speed;

const rnd = dice(20261208);
/** what a mind may ask for */
export const ASKS = ['shoot', 'jump', 'left', 'right', 'back', 'pump'] as const;
const P = new Pose();
const _a = new Vector3(), _b = new Vector3(), _v = new Vector3(), _w = new Vector3(), _spin = new Vector3(), ZERO = new Vector3();
/** the pose of running, worked out beside the pose of standing, and moments of what was recorded */
const Q = new Pose(), M0 = new Moment(), M1 = new Moment(), M2 = new Moment();
/** The widest the angle inside a runner's elbow gets as his arm swings back (rad): at a jog, and at a sprint. */
const ELBOW_JOG = 2.05, ELBOW_SPRINT = 1.72;
/** (defending) more places to work in: the ball and his man in his frame, each shoulder */
const _c = new Vector3(), _d = new Vector3(), _sL = new Vector3(), _sR = new Vector3();
/** A defender's hand is raised, not put: it springs after where it is asked to be, this quick (rad/s) and this damped
 *  (a little past it, and back); a jab at the ball is quicker. */
const ARM_W = 19, ARM_Z = 0.55, JAB_W = 30;

/** What a mind asks of a body this frame. */
export interface Intent {
  /** which way to go across the ground, in the world (no longer than 1) */
  x: number; z: number;
  sprint: boolean;
  /** the shot is being held */
  shoot: boolean;
  /** asked for this frame: shoot, jump, left, right, back, pump */
  tap: Record<string, boolean>;
}

export class Baller {
  /** what he is asked to do: written by his mind before each frame */
  intent: Intent = { x: 0, z: 0, sprint: false, shoot: false, tap: {} };
  /** his shot's timing is shown on the ring at his feet (the hero's is) */
  ring = false;
  /** told when a shot of his leaves his hand, and what it is worth if it drops */
  onShot: (worth: number) => void = () => {};
  /** told as a shot leaves his hand how true the release was (fx/index.ts) */
  onRelease: (kind: 'perfect' | 'near' | 'off') => void = () => {};

  /** where his feet are (y: how far off the ground), how fast he is going, which way he faces (rad; 0 is +z) */
  pos = new Vector3(0, 0, 7.4); vel = new Vector3(); yaw = Math.PI;
  /** a turn added to the way he faces, for the picture only (a spin move) */
  twist = 0;
  has = false;
  /** the hand the ball is in: 1 his left, -1 his right */
  hand: 1 | -1 = -1;
  act: Act = 'free'; t = 0;
  /** what was asked for while he was busy, and for how much longer it is remembered */
  want = ''; wantT = 0;
  /** how far through a step he is (0..1 is a left and a right), and through a bounce of the ball */
  stride = 0; bounce = 0;
  /** how many times the ball has bounced; how far he has settled over a dribble (0..1), and to which side (1 his left, -1 his right) */
  beats = 0; keep = 0; lead = -1;
  /** the ball, in his own frame; where it was when the present move began; where it was picked up (in the world) and how long ago */
  ballM = new Vector3(-0.33, 0.6, 0.22); from = new Vector3(-0.33, 0.6, 0.22); pickFrom = new Vector3(); pickT = 9;
  /** how long since the present move began or ended: the ball eases from where it was */
  join = 9; foot = 0;
  startPos = new Vector3(); hang = new Vector3(); away = new Vector3(0, 0, 1);
  /** the shot or lay-up has left his hand, and when; the dunk has gone down */
  let = false; letT = 0; slammed = false; vy = 0;
  /** how long since a hesitation (two in a row make a spin), and how long he may not pick the ball up */
  hesiAge = 9; noPick = 0;
  /** the man he plays against, if there is one (defence.ts): how hard he is guarded now (0..1); how long he is still
   *  beaten after a reach that missed; how far his hand is up guarding; the way he faces his man; which hand reached */
  foe: Baller | null = null; press = 0; beaten = 0; guard = 0; faceTo: number | null = null; reachHand: 1 | -1 = 1;
  /** (nothing of how he looks is worked out: a fast run of the game with nobody watching) */
  static quick = false;
  turn = 0;
  /** how fast he is gaining speed (m/s each second, eased), and his speed last frame; where his head is looking (rad: down, to his left), eased */
  surge = 0; fast = 0; lookP = 0; lookY = 0;
  mood: Mood = 'calm'; moodT = 0; blink = 2.5;
  /** how long since he last pushed off hard (a sneaker squeaks) */
  squeak = 0;
  /** a jolt he has just given the world (a dunk): the eye shakes with it */
  shake = 0;
  /** the pose he is shown in: it eases after the pose he is asked for (hardly at all, `flow` 1, once he is running) */
  shown = new Pose(); flow = 0;
  /** after a jump: how loosely his hands still go to where they are asked (1 .. 0), what he was doing last frame, and
   *  how long his feet have been back on the floor (s) */
  loose = 0; was: Act = 'free'; downT = 9;
  /** where his feet were shown when he began what he is doing, to step from there into it */
  fromL = new Vector3(); fromR = new Vector3(); fromToeL = 0; fromToeR = 0;
  /** (defending: the picture only, nothing here is read by defence.ts) how deep his stance is (0..1); which hand is low
   *  at the ball (1 his left, -1 his right, eased between); how far through a slide step he is; the ball as his low hand
   *  traces it, a little late; how far into a closeout he is; how far he is still thrown forward after a reach; the side
   *  he contests on, and how long since he swatted the ball; how wide his head (or helmet) is either side of its middle
   *  (m); how much of his arms the defending has, and each hand as it springs to its place, and how fast it is going */
  stance = 0; low = 1; slideP = 0; trace = new Vector3(0, 0.5, 1); closing = 0; lunge = 0; cSide: 1 | -1 = 1; swatT = 9; headW = 0; armLen = 0;
  def = 0; cJump = 0; springL = new Vector3(); springR = new Vector3(); velL = new Vector3(); velR = new Vector3();

  constructor(readonly body: Figure) {}

  /** The distance from him to the point under the rim, across the ground. */
  toRim(): number { return Math.hypot(this.pos.x, this.pos.z); }
  /** A place in his own frame, in the world's. */
  toWorld(out: Vector3, m: Vector3): Vector3 {
    const y = this.yaw + this.twist, c = Math.cos(y), s = Math.sin(y);
    return out.set(this.pos.x + m.x * c + m.z * s, this.pos.y + m.y, this.pos.z - m.x * s + m.z * c);
  }
  /** A place in the world, in his own frame. */
  toOwn(out: Vector3, w: Vector3): Vector3 {
    const y = this.yaw + this.twist, c = Math.cos(y), s = Math.sin(y), dx = w.x - this.pos.x, dz = w.z - this.pos.z;
    return out.set(dx * c - dz * s, w.y - this.pos.y, dx * s + dz * c);
  }

  start(act: Act): void {
    this.act = act; this.t = 0; this.let = false; this.slammed = false;
    this.from.copy(this.ballM); this.startPos.copy(this.pos); this.join = 0;
    if (act === 'jump' || act === 'hop' || act === 'dunk' || act === 'layup') Sound.jump(this.body.who.id);
  }
  /** Back to plain dribbling (or plain running). */
  idle(): void { this.act = 'free'; this.t = 0; this.join = 0; this.from.copy(this.ballM); this.bounce = 0; }
  feel(mood: Mood, time: number): void { this.mood = mood; this.moodT = time; }

  /** Begin what a key asks for, if he can. */
  begin(k: string): boolean {
    const side = k === 'left' ? 1 : -1;
    switch (k) {
      case 'shoot':
        // (with nobody to guard there is nothing to do without the ball; against a man it is a jump, to contest or block)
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
  /** Shove him: so fast to his left, so fast forward. */
  push(left: number, ahead: number): void {
    const c = Math.cos(this.yaw), s = Math.sin(this.yaw);
    this.vel.x += left * c + ahead * s; this.vel.z += -left * s + ahead * c;
  }
  /** Bring his speed towards (x, z), no faster than `rate` allows. */
  steer(dt: number, x: number, z: number, rate: number): void {
    const dx = x - this.vel.x, dz = z - this.vel.z, l = Math.hypot(dx, dz), step = rate * dt;
    if (l <= step) { this.vel.x = x; this.vel.z = z; } else { this.vel.x += (dx / l) * step; this.vel.z += (dz / l) * step; }
  }
  faceRim(dt: number, rate = 14): void { this.yaw = chaseAngle(this.yaw, Math.atan2(-this.pos.x, -this.pos.z), rate, dt); }

  // ------------------------------------------------------------------------------------------------- what he does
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
        // a hesitation: he all but stops, then goes
        let pace = 1;
        if (this.act === 'hesi') { pace = this.t < 0.2 ? 0.22 : 1.25; if (this.t > 0.36) this.idle(); }
        if (this.act === 'cross') { pace = 0.8; if (this.t > 0.3) { this.hand = -this.hand as 1 | -1; this.idle(); } }
        const top = (I.sprint ? SPRINT : JOG) * (this.has ? (this.foe ? 0.84 : 0.94) : 1) * pace * (this.beaten > 0 ? 0.4 : 1);
        const before = Math.hypot(this.vel.x, this.vel.z);
        this.steer(dt, wx * top, wz * top, wx || wz ? PUSH : 24);
        const sp = Math.hypot(this.vel.x, this.vel.z);
        if (this.faceTo !== null) this.yaw = chaseAngle(this.yaw, this.faceTo, 10, dt);
        else if (sp > 0.5) this.yaw = chaseAngle(this.yaw, Math.atan2(this.vel.x, this.vel.z), 12, dt);
        // a hard cut squeaks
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
          // where he will hang: under the front of the rim, on the side he came from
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
          // he lets go and comes down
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
          // laid up softly: it nearly always drops
          const made = rnd() < (this.foe ? finish(this) : 0.93), d = Math.hypot(Ball.pos.x, Ball.pos.z);
          _a.set(made ? 0 : (rnd() - 0.5) * 0.5, rimY, made ? 0 : (rnd() - 0.5) * 0.5);
          // (against a man, a lay-up that is off is off: onto the rim's edge, from where it seldom drops)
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
        // a lunge at the ball, and back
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

    // across the ground, and not through things
    const px = this.pos.x, pz = this.pos.z;
    this.pos.x += this.vel.x * dt; this.pos.z += this.vel.z * dt;
    const air = this.act === 'dunk' && this.t >= CROUCH;
    if (!air) Solid.keepOut(this.pos, 0.3);
    this.turn = chase(this.turn, wrap(this.yaw - yaw0) / Math.max(dt, 1e-4), 10, dt);

    // (his legs go at the speed he covers the ground: run into a fence and he is held there, not left running on the spot)
    const speed = Math.min(Math.hypot(this.vel.x, this.vel.z), Math.hypot(this.pos.x - px, this.pos.z - pz) / Math.max(dt, 1e-4));
    this.stride =(this.stride + dt * pace(speed) * sat(speed / 0.6)) % 1;
    const was = this.bounce;
    this.bounce = (this.bounce + dt / mix(0.46, 0.35, sat(speed / SPRINT))) % 1;
    if (this.bounce < was) this.beats++;
    if (this.has && (this.act === 'free') && was < 0.5 && this.bounce >= 0.5) Sound.bounce(0.55 + 0.1 * rnd());
    if (this.has && this.act === 'cross' && this.t - dt < 0.15 && this.t >= 0.15) Sound.bounce(0.7);
    const foot = Math.floor(((this.stride + 0.96) % 1) * 2);                        // (a foot comes down as each half of the step begins)
    if (foot !== this.foot && this.act === 'free' && speed > 2) Sound.step(sat(speed / SPRINT), this.body.who.id);
    this.foot = foot;

    // the ball: in his hand, or his to pick up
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

  /** If the loose ball is within reach, take it. `up`: how much further he reaches overhead (a jump). */
  reachFor(up: number): void {
    if (this.has || Ball.held || this.noPick > 0) return;
    if (!(Ball.struck || Ball.through || Ball.air > 2.2)) return;                // a shot on its way is left to fly
    const dx = Ball.pos.x - this.pos.x, dz = Ball.pos.z - this.pos.z, d = Math.hypot(dx, dz), y = Ball.pos.y - this.pos.y;
    if (d > 0.78 || y > 1.5 + up || y < -0.1) return;
    this.has = true; this.pickT = 0; this.pickFrom.copy(Ball.pos);
    this.toOwn(_a, Ball.pos);
    this.hand = _a.x >= 0 ? 1 : -1;
    this.bounce = 0.75;
    Ball.held = true;
    Sound.catch_();
  }

  /** Send the ball to `target` in `flight` seconds, turning backwards as a shot does. */
  loft(target: Vector3, flight: number, backspin: number): void {
    const p = Ball.pos;
    _v.set((target.x - p.x) / flight, (target.y - p.y + 0.5 * GRAVITY * flight * flight) / flight, (target.z - p.z) / flight);
    const h = Math.hypot(_v.x, _v.z) || 1;
    Ball.release(_v, _spin.set((_v.z / h) * -backspin, 0, (_v.x / h) * backspin));
  }

  /** The release. `fill`: how full the ring was; `half`: half the width of its mark. */
  shoot(fill: number, half: number): void {
    const rimY = Court.dims.rim.y, d = Math.max(Math.hypot(Ball.pos.x, Ball.pos.z), 0.01);
    const miss = Math.abs(fill - SWEET) - half;                                  // 0 or less: on the mark
    // along the shot, and across it
    const ax = -Ball.pos.x / d, az = -Ball.pos.z / d;
    let along = 0, across = 0, kind: 'perfect' | 'near' | 'off' = 'perfect';
    if (miss > 0) {
      const chance = 0.5 * sat(1 - miss / 0.09) * (d > Court.dims.court.arcR ? 0.8 : 1);
      if (rnd() < chance) { kind = 'near'; along = (rnd() - 0.5) * 0.08; across = (rnd() - 0.5) * 0.08; }
      else {
        // let go too soon it falls short, too late it carries long; the worse the timing, the wilder
        const k = sat(miss / 0.3);
        kind = miss < 0.09 ? 'near' : 'off';
        along = (fill < SWEET ? -1 : 1) * (0.22 + 0.5 * k) + (rnd() - 0.5) * 0.08;
        across = (rnd() * 2 - 1) * (0.05 + 0.26 * k);
      }
    }
    // guarded as he let go: even a release on the mark may be knocked off line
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

  /** Where the ball is while he has it, in his own frame. */
  spot(out: Vector3, speed: number): void {
    const h = this.hand, R = Ball.r, run = sat(speed / SPRINT), t = this.t;
    // the dribble: down from the hand, up from the floor
    const topY = R + DRIBBLE - 0.03 * run;
    const dribble = (o: Vector3, phase: number): Vector3 => o.set(h * 0.33, R + (topY - R) * Math.abs(Math.cos(Math.PI * phase)), 0.2 + 0.12 * run);
    switch (this.act) {
      case 'shoot': {
        // gathered at the waist, lifted to the forehead, pushed up and out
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
        // low across the front of him, off the floor once on the way
        const u = sat(t / 0.3);
        out.set(mix(h * 0.33, -h * 0.33, ss(u)), R + 0.36 * Math.abs(Math.cos(Math.PI * u)), 0.27);
        if (u < 0.25) out.lerpVectors(this.from, out, u / 0.25);
        break;
      }
      case 'hesi': {
        // the ball hangs under his hand a moment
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
        // gathered in front of his chest, carried up outside his head (it is wider than his shoulders) and cocked
        // there on the way up, then brought down on the rim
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

  // ------------------------------------------------------------------------------------------------- how he looks
  pose(dt: number, time: number, speed: number): void {
    const A = this.body.at, R = Ball.r, h = this.hand, t = this.t, st = this.body.stand;
    const run = sat(speed / SPRINT), go = sat(speed / 1.0), ph = this.stride;
    this.surge = chase(this.surge, (speed - this.fast) / Math.max(dt, 1e-4), 10, dt); this.fast = speed;
    P.copy(st);
    const dribbling = this.has && (this.act === 'free' || this.act === 'hesi' || this.act === 'cross' || this.act === 'land');

    // ---- what was recorded. Standing: breathing, his weight shifting from foot to foot; or over his dribble, low,
    // the foot on the other side from the ball forward and his body turned to shield it (the clip has the ball in
    // the right hand: for the left it is turned over, and he steps across as the ball changes hands)
    this.keep = chase(this.keep, dribbling ? 1 : 0, 9, dt); this.lead = chase(this.lead, h, 7, dt);
    Clips.idle.at(M0, time * Clips.idle.fps);
    if (this.keep > 0.01) {
      Clips.dribble.at(M1, Clips.dribble.beat(this.beats, this.bounce));
      M1.mix(M2.copy(M1).mirror(), (this.lead + 1) / 2);
      M0.mix(M1, this.keep);
    }
    this.body.take(P, M0);
    // running: a jog, a sprint or between the two, at the point of his stride he has come to
    Clips.jog.at(M1, ph * Clips.jog.n); Clips.sprint.at(M2, ph * Clips.sprint.n);
    // (at a sprint his arms go most of the way to the sprinter's: fists that size, pumped all the way to the chin, would hide his face)
    const flat = ss((speed - JOG * 1.05) / (SPRINT - JOG * 1.05));
    M1.mix(M2, flat, flat * 0.85);

    // ---- on his feet as he runs. Where his feet come down is worked out, not recorded: he covers the ground far faster
    // than legs this short could by striding as the runner recorded did, and feet played back would slide over it
    Q.copy(st);
    // which way he is going, in his own frame (he may be turning into it)
    this.toOwn(_a, _b.set(this.pos.x + this.vel.x, this.pos.y, this.pos.z + this.vel.z));
    const gl = Math.hypot(_a.x, _a.z) || 1, gx = _a.x / gl, gz = _a.z / gl;
    // he sits lower the faster he goes: short legs reach farther from a crouch
    const low = (this.has ? 0.065 : 0.03) + 0.03 * go + 0.02 * run;
    // how far a foot can be from under him and still be on the ground, and so how long each stays down: no longer
    // than the ground takes to pass under it, so the feet do not slide (at a sprint he is in the air between steps)
    const leg = this.body.thigh + this.body.shin, drop = A.legL.y - st.footL.y - low;
    const far = 0.92 * Math.sqrt(Math.max(leg * leg - drop * drop, 0.0004)), rate = pace(speed);
    const down = clamp((2 * far * rate) / Math.max(speed, 0.1), 0.2, 0.5);
    const reachOut = Math.min(far, (speed * down) / (2 * rate));
    // lowest as each foot takes his weight, highest between, and over the foot that is down
    const mid = TAU * (ph - down / 2);
    // (only a little over the foot: his feet come down near the middle line, and a head this size shows every
    // centimetre the hips go from side to side; the bounce is small and grows a little with speed)
    Q.hip.set(0.006 * go * Math.cos(mid), -low - (0.011 * go + 0.01 * run) * Math.cos(2 * mid) + 0.004 * Math.sin(time * 1.7), 0);
    for (const s of [1, -1]) {
      const foot = s > 0 ? Q.footL : Q.footR, f = (ph + (s > 0 ? 0 : 0.5)) % 1;
      let a: number, lift = 0, toe: number;
      if (f < down) { const u = f / down; a = 1 - 2 * u; toe = mix(-0.28, 0.5, u * u); }           // down heel first, carried back under him, and off the toe
      else {
        // the heel kicks up behind him before the knee comes through
        const u = (f - down) / (1 - down), kick = Math.sin(Math.PI * Math.pow(u, 0.6));
        a = -1 + 2 * ss(u) - 0.3 * run * kick * (1 - u);
        lift = (0.035 + 0.05 * go) * Math.sin(Math.PI * u) + (0.02 + 0.2 * run) * kick;
        toe = mix(0.5, -0.28, ss(u)) + (0.25 + 0.6 * run) * kick * (1 - u);
      }
      // (each foot comes down in, nearer the middle line than his hips are wide: a runner's narrow track, not a waddle)
      foot.x += gx * a * reachOut * go - s * (0.045 + 0.025 * run) * go; foot.z += gz * a * reachOut * go;
      foot.y += lift * go;
      if (s > 0) Q.toeL = toe * go; else Q.toeR = toe * go;
      (s > 0 ? Q.kneeL : Q.kneeR).set(s * 0.2 + gx * 0.5 * go, 0, 1);
    }
    // his hips and shoulders turn against each other as the recorded runner's did (not so far), and he leans into it
    // as that runner did, though not as far: his head is a third of him. The recorded hips tip from side to side and
    // the trunk rolls on them, as a grown runner's do; on him that rocks his head 5 to 10 cm from side to side every
    // stride, a wobble. So the hips tip only a little, and the trunk takes that back and stays upright over them.
    // (The only roll left is the bank into a turn.)
    Q.hip.x += M1.hip.x * leg * 0.5;
    const tip = M1.lean.z * 0.3;
    const twist = mix(0.6, 0.45, run);
    Q.lean.set(M1.lean.x * 0.55 + (this.has ? 0.05 : 0), M1.lean.y * twist, tip + clamp(-this.turn * 0.035, -0.22, 0.22));
    Q.spine.set(M1.spine.x * 0.55 + (this.has ? 0.08 : 0), M1.spine.y * twist - (dribbling ? this.lead * 0.12 : 0), M1.spine.z * 0.06 - tip * 0.9);
    // (leant forward, a trunk turning with the stride carries his head out to one side and the other: the hips give a
    // little the other way, so the head runs straight)
    Q.hip.x -= 0.5 * Math.sin(Q.lean.x + Q.spine.x) * (M1.lean.y + 0.6 * M1.spine.y) * twist;
    P.mix(Q, go);
    // he leans into a burst and sits back out of a stop
    if (this.act === 'free' || this.act === 'hesi' || this.act === 'cross') { const k = clamp(this.surge * 0.011, -0.12, 0.15); P.lean.x += k * 0.6; P.spine.x += k * 0.4; }
    // ---- arms, as they were recorded: hanging and easy when he stands, bent and pumping from the shoulder when he runs
    // (and kept bent as they swing back, more so the faster he goes)
    this.body.arms(P, M0.mix(M1, go), mix(Math.PI, mix(ELBOW_JOG, ELBOW_SPRINT, flat), go));
    // ---- the ball in his hand
    // (a cast with a big helmet holds it drawn out of the helmet, if it would be in it: cast/keepout.ts. Only the
    // picture: `ballM`, where the ball is, stays as it was)
    const B = this.body.keeper ? this.body.keeper.ball(this.ballM, this.has, R, dt) : this.ballM;
    const ball = h > 0 ? P.handL : P.handR, ballFing = h > 0 ? P.fingL : P.fingR, ballPalm = h > 0 ? P.palmL : P.palmR, ballElbow = h > 0 ? P.elbowL : P.elbowR;
    const off = h > 0 ? P.handR : P.handL, offFing = h > 0 ? P.fingR : P.fingL, offPalm = h > 0 ? P.palmR : P.palmL, offElbow = h > 0 ? P.elbowR : P.elbowL;
    /** Both hands on the ball. `under`: the shooting hand comes round under it; `wrist`: 0 cocked back .. 1 snapped through. */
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
      // the dribble. His hand is on top of the ball at the top of its bounce, the forearm level and the elbow out
      // behind it; it goes down with the ball as far as his arm will, the wrist bending to follow it further, and waits
      // there with the fingers down until the ball comes back up into it
      const g = R + 0.012, top = R + DRIBBLE - 0.03 * run + g, b = this.bounce;
      const tip = this.act !== 'free' ? 0.25 : b < 0.5 ? mix(0.1, 0.8, ss(sat(b / 0.3))) : b < 0.9 ? mix(0.8, -0.1, ss((b - 0.5) / 0.4)) : mix(-0.1, 0.1, (b - 0.9) / 0.1);
      ball.set(B.x, Math.max(B.y + g, top - 0.1), B.z);
      ballFing.set(h * 0.2, -Math.sin(tip), Math.cos(tip)); ballPalm.set(0, -Math.cos(tip), -Math.sin(tip)); ballElbow.set(h * 0.8, 0.05, -0.6);
      if (this.act === 'cross') {
        // he drops and throws his weight across with the ball
        const u = sat(t / 0.3), k = Math.sin(Math.PI * u);
        P.hip.y -= 0.07 * k; P.hip.x += -h * 0.05 * (u - 0.5) * 2 * k; P.lean.x += 0.1 * k; P.lean.z += h * 0.16 * (1 - 2 * u);
        // the hand that will take it comes down to meet it
        if (u > 0.4) { off.set(B.x, Math.max(B.y + g, 0.5), B.z); offFing.set(-h * 0.2, -0.25, 1); offPalm.set(0, -1, -0.25); offElbow.set(-h * 0.8, 0.05, -0.6); }
      }
      if (this.act === 'hesi') { const k = Math.sin(Math.PI * sat(t / 0.36)); P.hip.y += 0.05 * k; P.lean.x -= 0.1 * k; P.spine.x -= 0.1 * k; }
    }
    let lookUp = 0;
    switch (this.act) {
      case 'shoot': {
        // (his feet reach for the floor as he comes down to it, so they meet it flat rather than being put there)
        const dip = Math.sin(Math.PI * sat(t / LIFT)), up = ease(LIFT, LIFT + 0.14, t) * ss(sat(this.pos.y / 0.22)), rel = this.let ? ease(0, 0.12, t - this.letT) : 0;
        P.hip.set(0, -0.03 - 0.13 * dip, 0); P.lean.set(0.03 + 0.1 * dip - 0.07 * up, 0, 0); P.spine.set(0.1 * dip - 0.1 * up, -h * 0.1, 0);
        P.footL.copy(st.footL).x += 0.02; P.footR.copy(st.footR).x -= 0.02;
        P.footL.y += 0.02 * up; P.footR.y += 0.045 * up; P.toeL = P.toeR = 0.6 * up;
        if (this.let) {
          // the follow-through, held till he is down: the shooting arm reaches on up toward the rim, past the side of
          // his head rather than over it (his arm is shorter than his head is tall) so his face stays clear, the wrist
          // snapped over, fingers to the floor; the guide hand comes off the ball and stays up, out to the side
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
        // (a contest, if he went up at a man shooting or about to: decided as he leaves the floor, and kept)
        if (this.was !== 'jump') this.cJump = this.foe && (this.foe.has || Defence.shooter === this.foe) ? 1 : 0;
        if (this.cJump) { this.contest(t, dt); lookUp = 0.2; break; }
        // up for the ball: both hands high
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
        // one knee driven up, the other leg trailing
        P.footL.copy(st.footL); P.footR.copy(st.footR);
        const knee = h > 0 ? P.footL : P.footR, trail = h > 0 ? P.footR : P.footL;
        knee.y += 0.2 * k; knee.z += 0.16 * k; trail.z -= 0.12 * k; trail.y += 0.03 * k;
        if (h > 0) { P.toeL = 0.3 * k; P.toeR = 0.7 * k; } else { P.toeR = 0.3 * k; P.toeL = 0.7 * k; }
        if (this.let) B.copy(this.ballM.set(h * 0.12, 1.5, 0.34)).add(this.body.keeper?.lift ?? ZERO);
        // the ball sits on his palm, fingers back, and is rolled off them
        ball.set(B.x, B.y - (R + 0.012) * (1 - 0.6 * rel), B.z - 0.03 + 0.1 * rel); ballFing.set(0, 0.5 - 0.6 * rel, 0.86); ballPalm.set(0, 1, 0.1 + 0.5 * rel); ballElbow.set(h * 0.5, -1, 0.2);
        // the other arm up to shield the ball, out to his side and below his chin so it is not across his face
        off.set(-h * 0.32, 0.9, 0.18); offFing.set(-h * 0.2, 0.7, 0.7); offPalm.set(h, 0, 0.2); offElbow.set(-h, -0.5, 0);
        if (this.let) {
          // once it has rolled off his fingers his hand turns over (the palm down, the fingers to the rim) and stays
          // up a beat, then both arms come down with him to land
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
        // knees tucked on the way up, legs let hang as he lets go
        // (and reaching for the floor as he comes down to it, toes first)
        const near = fall ? ss(sat(this.pos.y / 0.5)) : 1, tuck = ease(0.1, 0.6, u) * (fall ? 0.4 * near : 1);
        P.footL.y += 0.16 * tuck; P.footR.y += 0.1 * tuck; P.footL.z -= 0.1 * tuck; P.footR.z -= 0.14 * tuck; P.toeL = P.toeR = 0.7 * ease(0, 0.3, u) * mix(0.3, 1, near);
        // where he hangs the rim's near edge is over his face, and his head is too big to go under it: so from the slam
        // until he has dropped clear he is drawn hanging back off it, lifted on his arm and leant back, his head behind it
        const back = ease(RISE - 0.08, RISE + 0.06, t) * (1 - ease(RISE + HANG + 0.1, RISE + HANG + 0.35, t));
        // (a cast whose arm is too short to put the ball down on the rim from where the hero's would is drawn that much
        // higher through the slam and the hang: cast/keepout.ts. Only the picture: when and whether it scores are not his)
        _v.set(0, 0.05 * back + (this.body.keeper ? this.body.keeper.rise(this.toOwn(_d, _w.set(0, Court.dims.rim.y + 0.2, 0))) * ease(0.5, 1, u) * (1 - ease(RISE + HANG + 0.1, RISE + HANG + 0.35, t)) : 0), -0.2 * back);
        P.hip.add(_v); P.footL.add(_v); P.footR.add(_v); P.lean.x -= 0.1 * back; P.spine.x -= 0.1 * back;
        if (hung && !fall) {
          // hanging from the rim by the hand that put it down
          this.toOwn(ball, _w.set(this.away.x * Solid.rimR, Court.dims.rim.y + 0.02 + Court.dip * -0.3, this.away.z * Solid.rimR));
          ballFing.set(0, 0.2, 1); ballPalm.set(0, -1, 0); ballElbow.set(h * 0.6, -0.3, -0.6);
          P.lean.x += 0.07 * Math.sin((t - RISE) * 16);
        } else if (!hung) {
          ball.set(B.x, B.y, B.z); ball.y += (R + 0.012) * mix(-0.2, 1, ease(0.6, 1, u)); ball.z -= (R + 0.012) * mix(0.9, 0, ease(0.6, 1, u));
          ballFing.set(0, mix(0.9, -0.3, ease(0.6, 1, u)), mix(0.3, 1, ease(0.6, 1, u))); ballPalm.set(0, mix(0.2, -1, ease(0.6, 1, u)), mix(1, 0.1, ease(0.6, 1, u))); ballElbow.set(h * 0.8, -0.2, -0.5);
        } else {
          // he lets go of the rim and both hands come down in front of him to meet the floor
          // (out to his side first, so the arm does not come down across his face)
          const f = ease(RISE + HANG, RISE + HANG + 0.22, t);
          this.toOwn(_a, _w.set(this.away.x * Solid.rimR, Court.dims.rim.y + 0.02, this.away.z * Solid.rimR));
          ball.copy(_a).lerp(_b.set(h * 0.42, 1.02, 0.14), ease(RISE + HANG, RISE + HANG + 0.08, t)).lerp(_b.set(h * 0.27, 0.8, 0.22), ease(RISE + HANG + 0.04, RISE + HANG + 0.2, t));
          ballFing.set(0, 0.2, 1).lerp(_b.set(h * 0.2, -0.3, 1), f).normalize(); ballPalm.set(0, -1, 0).lerp(_b.set(-h * 0.3, -1, 0), f).normalize(); ballElbow.set(h * 0.6, -0.3, -0.6).lerp(_b.set(h, -0.5, -0.3), f);
        }
        // the other hand helps gather the ball, lets it go as it goes up past his head, is thrown up in front of him
        // for balance, swings down and back as he slams it, hangs easy while he hangs, and comes forward to land
        const g = R + 0.012, held = ease(0.3, 0.5, u), slam = ease(0.72, 1, u), rest = ease(RISE, RISE + 0.16, t), land = ease(RISE + HANG, RISE + HANG + 0.22, t);
        off.set(B.x - h * g, B.y, B.z).lerp(_a.set(-h * 0.27, 1.1, 0.26), held).lerp(_a.set(-h * 0.3, 0.72, -0.1), slam).lerp(_a.set(-h * 0.24, 0.64, 0.03), rest).lerp(_a.set(-h * 0.28, 0.8, 0.22), land).add(_v);
        offFing.set(0, 0.6, 0.8).lerp(_a.set(0, 0.8, 0.6), held).lerp(_a.set(0, -0.8, -0.5), slam).lerp(_a.set(0, -1, 0.15), rest).lerp(_a.set(-h * 0.2, -0.3, 1), land).normalize();
        offPalm.set(h, 0, 0).lerp(_a.set(h * 0.4, 0, 1), held).lerp(_a.set(h * 0.3, 0, -1), slam).lerp(_a.set(h, 0, 0), rest).lerp(_a.set(h * 0.3, -1, 0), land).normalize();
        offElbow.set(-h * 0.9, -0.5, 0.1).lerp(_a.set(-h, -0.4, -0.2), held).lerp(_a.set(-h * 0.6, 0, -1), slam).lerp(_a.set(-h, -0.2, -0.3), rest).lerp(_a.set(-h, -0.5, -0.3), land);
        P.reach = hung && !fall ? 1.2 : 1.12; lookUp = 0.26 * (1 - fall);
        break;
      }
      case 'land':
        // (his knees take it: below, for every jump)
        break;
      case 'reach':
        // a jab at the ball with the near hand (below, with the rest of his defending)
        break;
    }
    // ---- defending: his stance, his slide, his hands, a closeout, a reach and what it costs him
    this.defend(dt, time, speed, gx, gz);
    // ---- into a move, from a run or a dribble: his feet go from where they were to where the move wants them (the
    // foot that was up comes down, the one that was down stays) instead of being set there
    if (this.act !== this.was) { this.fromL.copy(this.shown.footL); this.fromR.copy(this.shown.footR); this.fromToeL = this.shown.toeL; this.fromToeR = this.shown.toeR; }
    if ((this.act === 'shoot' || this.act === 'layup' || this.act === 'dunk' || this.act === 'pump' || this.act === 'jump' || this.act === 'hop') && t < 0.16) {
      const g = ease(0, 0.16, t);
      P.footL.lerpVectors(this.fromL, P.footL, g); P.footR.lerpVectors(this.fromR, P.footR, g);
      P.toeL = mix(this.fromToeL, P.toeL, g); P.toeR = mix(this.fromToeR, P.toeR, g);
    }
    // ---- down from a jump: from the moment his feet meet the floor his knees give and take his weight and he comes
    // back up, whatever he does next. It goes on from the touch itself, not from when the move after it begins, so
    // it is one soft give and never a second one
    if (this.pos.y > 0) this.downT = 0; else this.downT += dt;
    if (this.downT < 0.3) { const k = Math.sin(Math.PI * this.downT / 0.3); P.hip.y -= 0.09 * k; P.lean.x += 0.07 * k; P.spine.x += 0.06 * k; }
    // the head: kept level whatever the back is doing. It turns to what matters (the rim with the ball, the ball
    // without) only while that is in front of him: as it passes his shoulder he lets it go and looks where he is going
    if (this.has) _w.set(0, Court.dims.rim.y, 0); else _w.copy(Ball.pos);
    // (guarding, his eyes are on his man's middle as much as on the ball: they do not go down and up with every bounce)
    if (this.stance > 0.01 && this.foe) _w.lerp(_d.set(this.foe.pos.x, this.foe.pos.y + 0.95, this.foe.pos.z), 0.7 * this.stance);
    this.toOwn(_a, _w);
    const aside = Math.atan2(_a.x, _a.z), see = (1 - ease(1.0, 1.6, Math.abs(aside))) * (this.act === 'spin' ? 0 : 1);
    const lookYaw = clamp(aside, -0.85, 0.85) * see;
    const lookPitch = (this.has ? -lookUp : clamp(-Math.atan2(_a.y - 1.25, Math.hypot(_a.x, _a.z)), -0.3, 0.4)) * (this.has ? 1 : see);
    // (where he looks eases round; how the head sits on the trunk does not: it is worked out below from the trunk as it
    // is shown, so the head stays level and square whatever the trunk does under it. Eased by itself it lagged the
    // trunk by a third of a stride and swung 13 to 25 degrees every stride. Running into a turn, he looks into it first.)
    const into = this.act === 'free' || this.act === 'hesi' || this.act === 'cross' ? clamp(this.turn * 0.06, -0.3, 0.3) : 0;
    this.lookP = chase(this.lookP, (P.lean.x + P.spine.x) * 0.3 + lookPitch, 12, dt); this.lookY = chase(this.lookY, lookYaw + into, 12, dt);
    // ---- a defender's hands spring after where they are asked to be (the arm is raised, a little past, and settles)
    this.spring(dt);

    // ---- settle into it: the body eases, the hands keep close to what they hold. Once he has been running a moment
    // the pose worked out is already smooth, and he is shown it nearly as it is: a foot eased after where it is asked
    // to be trails it by as far as he goes in the easing, and slides over the floor while it should be planted
    this.flow = this.act === 'free' || this.act === 'hesi' || this.act === 'cross' ? chase(this.flow, 1, 5, dt) : 0;
    const kb = 1 - Math.exp(-mix(24, 90, this.flow) * dt), kf = 1 - Math.exp(-mix(45, 600, this.flow) * dt), kh = 1 - Math.exp(-90 * dt);
    this.shown.hip.lerp(P.hip, kb); this.shown.lean.lerp(P.lean, kb); this.shown.spine.lerp(P.spine, kb); this.body.level(this.shown, this.lookP, this.lookY);
    this.shown.footL.lerp(P.footL, kf); this.shown.footR.lerp(P.footR, kf); this.shown.kneeL.lerp(P.kneeL, kb); this.shown.kneeR.lerp(P.kneeR, kb);
    this.shown.toeL += (P.toeL - this.shown.toeL) * kf; this.shown.toeR += (P.toeR - this.shown.toeR) * kf;
    // after a jump his arms are let come down out of it rather than put down: loosely at first, then as quick as ever
    // (the hand on the ball, if he has it, stays on it)
    if (this.act !== this.was) {
      if ((this.act === 'land' || this.act === 'free') && (this.was === 'shoot' || this.was === 'layup' || this.was === 'dunk' || this.was === 'jump' || this.was === 'hop')) this.loose = 1;
      this.was = this.act;
    }
    this.loose = Math.max(0, this.loose - dt / 0.6);
    const kl = 1 - Math.exp(-mix(90, 4, Math.sqrt(this.loose)) * dt);
    for (const k of ['handL', 'handR', 'elbowL', 'elbowR', 'fingL', 'fingR', 'palmL', 'palmR'] as const) this.shown[k].lerp(P[k], this.has && k.endsWith(h > 0 ? 'L' : 'R') ? kh : kl);
    this.shown.reach += (P.reach - this.shown.reach) * kb;
    this.body.solve(this.shown);

    // ---- his face
    this.moodT -= dt;
    if (this.moodT <= 0) this.mood = 'calm';
    const face = FACES[this.mood];
    let eyes = face[0];
    this.blink -= dt;
    if (this.blink < 0 && (eyes === 0 || eyes === 3)) { eyes = this.blink > -0.04 ? 1 : this.blink > -0.11 ? 2 : 1; if (this.blink < -0.15) this.blink = 1.8 + rnd() * 3.2; }
    else if (this.blink < -0.15) this.blink = 1 + rnd() * 2;
    this.body.face.set(eyes, face[1], face[2], 0);
  }

  // ------------------------------------------------------------------------------------------------- how he defends
  // All of it is the picture only. Whether a reach strips the ball, a hand blocks a shot or a contest bothers it is
  // decided in defence.ts from where he stands and what he is doing, never from where these put his hands.
  //
  // As a good defender does: a wide base, hips sat back and low, chest up, head level and eyes on his man's middle;
  // the hand on the ball's side low, tracing the dribble, the other up beside his head in the lane, palms open, elbows
  // bent; they change over as the ball changes hands. He slides (a step out, a step to close, the feet never meeting,
  // the hips level) and, too fast to slide, opens his hips and runs. Closing out he gets a hand up early and sits down
  // as he arrives. Up at a shot it is one arm, the near one, up to the ball, the other out for balance, the trunk
  // turned to it. A reach is a jab with the near hand off a short step, and a miss leaves him over his front foot.

  /** How far a hand reaches from its shoulder, the elbow straight (m), and how wide his head (or helmet) is either side. */
  private measure(): void {
    if (this.headW) return;
    const b = this.body, k = b.who.keepOut;
    this.headW = (0.235 * b.height) / 1.5;
    if (k) for (const s of k.shells) if (s.bone === 'head') this.headW = Math.max(this.headW, Math.abs(s.at[0]) + s.r[0]);
    this.armLen = b.upper + b.lower + b.palm.L.distanceTo(b.at.handL);
  }
  /** Keep a hand within `share` of his arm's length of its shoulder (so the elbow is not locked), and, above his
   *  shoulders, out past the side of his head (`mid`: his head's middle, across). */
  private fit(out: Vector3, sh: Vector3, s: number, mid: number, share: number): Vector3 {
    if (out.y > sh.y - 0.02) { const x = mid + s * (this.headW + 0.1); out.x = s > 0 ? Math.max(out.x, x) : Math.min(out.x, x); }
    _v.subVectors(out, sh);
    const l = _v.length(), m = share * this.armLen;
    if (l > m) out.copy(sh).addScaledVector(_v, m / l);
    return out;
  }
  /** One hand (1 his left, -1 his right) a share `w` of the way to a place, its fingers, palm and elbow to those given. */
  private hand4(s: number, w: number, at: Vector3, fx: number, fy: number, fz: number, px: number, py: number, pz: number, ex: number, ey: number, ez: number): void {
    if (w <= 0) return;
    const L = s > 0;
    (L ? P.handL : P.handR).lerp(at, w);
    (L ? P.fingL : P.fingR).lerp(_v.set(fx, fy, fz).normalize(), w).normalize();
    (L ? P.palmL : P.palmR).lerp(_v.set(px, py, pz).normalize(), w).normalize();
    (L ? P.elbowL : P.elbowR).lerp(_v.set(ex, ey, ez), w);
  }

  /** Guarding, sliding, closing out, reaching: on the pose worked out so far. `gx`, `gz`: the way he is going, in his frame. */
  private defend(dt: number, time: number, speed: number, gx: number, gz: number): void {
    const foe = this.foe;
    if (this.has || !foe) { this.stance = this.closing = this.lunge = this.def = 0; return; }
    this.measure();
    const st = this.body.stand, act = this.act, ground = act === 'free' || act === 'land' || act === 'reach';
    this.toOwn(_c, Ball.pos);
    const gap = Math.hypot(foe.pos.x - this.pos.x, foe.pos.z - this.pos.z) || 1e-3, near = sat((2.6 - gap) / 1.3);
    // deeper the nearer the man with the ball is; easy when he is far off; held through a reach and what follows it
    const hold = act === 'reach' || this.beaten > 0;
    this.stance = chase(this.stance, hold ? this.stance : ground && foe.has ? this.guard * (0.55 + 0.45 * near) : 0, 6, dt);
    // running at a man with the ball from beyond guarding distance: a closeout
    const at = (this.vel.x * (foe.pos.x - this.pos.x) + this.vel.z * (foe.pos.z - this.pos.z)) / gap;
    this.closing = chase(this.closing, ground && foe.has && gap > 2.0 && gap < 5.5 && at > 1.5 ? 1 : 0, 6, dt);
    this.low = chase(this.low, _c.x >= 0 ? 1 : -1, 8, dt);
    this.trace.lerp(_c, 1 - Math.exp(-11 * dt));
    // the reach: out fast, held a moment, and only half back by the time it is over; a miss leaves him there while he
    // is beaten, getting back (a ball got leaves him nothing to get back from)
    const rs = this.reachHand;
    if (act === 'reach') { const t = this.t; this.lunge = t < 0.11 ? 1 - (1 - t / 0.11) ** 2 : t < 0.17 ? 1 : mix(1, 0.45, ss((t - 0.17) / (REACH_T - 0.17))); }
    else this.lunge = chase(this.lunge, Math.min(this.lunge, this.beaten > 0 ? 0.45 * ss(sat(this.beaten / (BEATEN - REACH_T + REACH_HIT))) : 0), 9, dt);
    // (the ball held up, to shoot or to fake: he stands tall to it)
    const tall = Math.max(sat((_c.y - 0.95) / 0.35), foe.act === 'shoot' || foe.act === 'pump' ? 1 : 0);
    const S = ground ? this.stance : 0, open = ss((speed - 2.0) / 1.3);
    // (his hands spring only while he defends: running, they swing as recorded)
    if (this.pos.y <= 0 && this.downT > 0.5) this.cJump = 0;
    this.def = chase(this.def, this.cJump || act === 'reach' || this.lunge > 0.02 ? 1 : sat(Math.max(S, this.closing) * 1.6), 12, dt);

    // ---- the stance and the slide
    if (S > 1e-3) {
      const leg = this.body.thigh + this.body.shin, w = S * (1 - open), k = sat(speed / 0.5);
      // a step out and a step to close, a few a second however fast he goes (each foot down while the other moves, so
      // the one down stays where it is on the floor), the feet never nearer than a little apart
      const f = clamp(speed / 0.4, 1.6, 4.8);
      this.slideP = (this.slideP + dt * f) % 1;
      const u = this.slideP, vT = speed / f, half = 0.07 + 0.02 * near, stag = 0.035;
      for (let s = 1; s >= -1; s -= 2) {
        const first = s > 0, sw = first ? (u < 0.5 ? ss(u * 2) : 1) : u < 0.5 ? 0 : ss(u * 2 - 1);
        const along = vT * (sw - u - (first ? 0.25 : -0.25)), swing = first ? (u < 0.5 ? u * 2 : -1) : u >= 0.5 ? u * 2 - 1 : -1;
        const rest = first ? st.footL : st.footR, foot = first ? P.footL : P.footR;
        // (low over the floor; the foot on the side of his high hand a little ahead)
        const lift = swing >= 0 ? 0.035 * k * Math.sin(Math.PI * swing) : 0, ahead = stag * (first ? -this.low : this.low);
        foot.lerp(_a.set(rest.x + s * half + gx * along, rest.y + lift, rest.z + ahead + gz * along), w);
        const toe = swing >= 0 ? 0.12 + 0.25 * k * Math.sin(Math.PI * swing) : 0.12;
        if (first) P.toeL = mix(P.toeL, toe, w); else P.toeR = mix(P.toeR, toe, w);
        (first ? P.kneeL : P.kneeR).lerp(_a.set(s * 0.45, 0, 1), w);
      }
      // hips sat back and low and level (his weight going from foot to foot as he stands), bent forward at the hips
      // with his chest up, square to his man, and leaning into the slide a little; tall to a ball held up
      P.hip.lerp(_a.set(0.02 * Math.sin(time * 2.3) * (1 - k) + 0.02 * gx * k, -leg * (0.2 + 0.1 * near) + 0.04 * tall, -0.035), w);
      P.lean.lerp(_a.set(0.24 - 0.1 * tall, 0, -0.06 * gx * k), w);
      P.spine.lerp(_a.set(-0.09, 0, 0), w);
      // too fast to slide: he opens his hips the way he is going and runs, his shoulders still half to his man
      const tw = S * open;
      if (tw > 1e-3) {
        const th = gx * 1.0 * tw, lane = Math.abs(st.footL.x), c = Math.cos(th), sn = Math.sin(th);
        P.lean.y += th; P.spine.y -= 0.45 * th;
        P.footL.x += lane * (c - 1); P.footL.z -= lane * sn; P.footR.x -= lane * (c - 1); P.footR.z += lane * sn;
        P.kneeL.lerp(_a.set(gx, 0, Math.max(gz, 0.3)), tw); P.kneeR.lerp(_a, tw);
      }
    }
    // ---- a closeout: he sits down and his weight goes back as he arrives
    if (this.closing > 1e-3 && ground) { const k = this.closing * near; P.lean.x -= 0.12 * k; P.hip.y -= 0.04 * k; }
    // ---- a reach and what it costs him: a short step and a jab, his trunk going with the hand, over his front foot
    const L = this.lunge;
    if (L > 1e-3) {
      P.hip.z += 0.06 * L; P.hip.y -= 0.045 * L; P.lean.x += 0.2 * L; P.spine.x += 0.08 * L; P.spine.y -= rs * 0.28 * L; P.spine.z += rs * 0.05 * L;
      const step = rs > 0 ? P.footL : P.footR, back = rs > 0 ? P.footR : P.footL;
      // (the foot is picked up to go out, and again to come back)
      const lift = act === 'reach' ? Math.sin(Math.PI * sat(this.t / 0.13)) : Math.sin(Math.PI * sat(1 - L / 0.45));
      step.z += 0.15 * L; step.x += rs * 0.03 * L; step.y += 0.035 * lift; back.z -= 0.03 * L;
      if (rs > 0) P.toeL += 0.2 * lift; else P.toeR += 0.2 * lift;
    }

    // ---- his hands
    // (closing out, the hand comes up as he gathers himself, two thirds of the way there: not run with all the way)
    const co = this.closing * sat((3.6 - gap) / 1.2);
    const wa = Math.max(S * (1 - 0.6 * open), act === 'jump' ? 0 : co);
    const up = Math.max(tall, co);
    this.body.shoulder(_sL, P, 1); this.body.shoulder(_sR, P, -1);
    const mid = (_sL.x + _sR.x) / 2;
    if (wa > 1e-3 && act !== 'jump') for (let s = 1; s >= -1; s -= 2) {
      const sh = s > 0 ? _sL : _sR, b = s > 0 ? (1 + this.low) / 2 : (1 - this.low) / 2, la = 1 - b, lo = b * (1 - up), co = b * up;
      // in the lane: out wide at his chest (under his head, which is wider than his shoulders), the palm to his man,
      // moving a little all the time
      _a.set(sh.x + s * 0.25 + s * 0.012 * Math.sin(time * 1.9 + s), sh.y - 0.03 + 0.02 * Math.sin(time * 2.6 + s), sh.z + 0.2);
      // at the ball: low in front of his knee on its side, following the bounce and the ball across, a beat late
      _b.set(sh.x + s * 0.08 + clamp(this.trace.x - sh.x, -0.14, 0.14) * 0.7, sh.y - 0.3 + clamp((this.trace.y - 0.45) * 0.45, -0.08, 0.08), sh.z + 0.22);
      // up at a ball held up: the arm reaching tall to it, to where it will be let go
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
      // the jab: the near hand out low at the ball (to where defence.ts looks for it), fingers first; the other out wide
      const sh = rs > 0 ? _sL : _sR, so = rs > 0 ? _sR : _sL, wl = Math.min(1, L * 3);
      _b.set(sh.x + rs * 0.08, sh.y - 0.3, sh.z + 0.2).lerp(_a.set(rs * 0.22, 0.55, 0.62), sat(L / 0.9));
      this.hand4(rs, wl, _b, rs * 0.1, -0.35, 1, -rs * 0.3, -0.6, 0.3, rs * 0.7, -0.6, -0.3);
      _b.set(so.x - rs * 0.24, so.y - 0.15, so.z + 0.05);
      this.hand4(-rs, wl, _b, -rs * 0.6, -0.4, 0.6, 0, -1, 0.1, -rs * 0.8, -0.5, -0.3);
      P.reach = Math.max(P.reach, 1.12);
    }
  }

  /** Up at a shot: the near arm to the ball, the other out for balance, the trunk turned to it; a swat if he gets it. */
  private contest(t: number, dt: number): void {
    this.measure();
    const st = this.body.stand, k = sat(this.pos.y / 0.3), c = 1 - sat(t / 0.1);
    this.toOwn(_c, Ball.pos);
    if (this.was !== 'jump') { this.cSide = _c.x >= 0 ? 1 : -1; this.swatT = 9; }
    const s = this.cSide;
    // (a block: defence.ts has him pleased with himself the moment the ball is knocked away)
    this.swatT += dt;
    if (this.mood === 'cool' && this.moodT > 1.2 - 1.5 * dt && this.swatT > 1) this.swatT = 0;
    const sw = this.swatT < 1 ? ease(0, 0.16, this.swatT) : 0, fall = ease(0.36, 0.6, t);
    P.hip.set(0, -0.03 - 0.1 * c, 0); P.lean.set(0.05, 0, 0); P.spine.set(-0.05 * k, -s * 0.16 * k, s * 0.08 * k);
    // the legs hang under him, a little bent, toes down, one a little lower than the other
    P.footL.copy(st.footL); P.footR.copy(st.footR);
    P.footL.x += 0.03; P.footR.x -= 0.03; P.footL.z -= 0.03 * k; P.footR.z -= 0.03 * k;
    P.footL.y += (s > 0 ? 0.08 : 0.045) * k; P.footR.y += (s > 0 ? 0.045 : 0.08) * k; P.toeL = P.toeR = 0.6 * k;
    P.kneeL.set(0.25, 0, 1); P.kneeR.set(-0.25, 0, 1);
    this.body.shoulder(_sL, P, 1); this.body.shoulder(_sR, P, -1);
    const mid = (_sL.x + _sR.x) / 2, sh = s > 0 ? _sL : _sR, so = s > 0 ? _sR : _sL;
    // the near arm up to the ball, to where it will be let go (over the shooter's head) and as straight up as his own
    // head lets it go; the swat chops on through it, and past the top of his jump the arm comes down with him
    _c.y = Math.max(_c.y, this.foe!.pos.y - this.pos.y + 1.75);
    _d.subVectors(_c, sh); _d.y = Math.max(_d.y, Math.hypot(_d.x, _d.z) * 1.8); _d.normalize();
    _a.copy(sh).addScaledVector(_d, 0.95 * this.armLen);
    _a.y -= 0.26 * sw; _a.z += 0.14 * sw;
    _a.lerp(_b.set(sh.x + s * 0.2, sh.y + 0.08, sh.z + 0.16), 0.5 * fall);
    this.fit(_a, sh, s, mid, 0.97);
    this.hand4(s, 1, _a, mix(_d.x, s * 0.1, sw), mix(_d.y, -0.6, sw), mix(_d.z, 1, sw), 0, mix(0.15, -1, sw), mix(1, 0.3, sw), s, -0.3, -0.3);
    // the other arm out to his side, lower, for balance
    _b.set(so.x - s * 0.24, so.y - 0.04 + 0.08 * k, so.z + 0.1).lerp(_a.set(so.x - s * 0.2, so.y - 0.2, so.z + 0.12), fall);
    this.hand4(-s, 1, _b, -s * 0.8, 0.1, 0.5, 0, -1, 0.2, -s * 0.6, -0.7, -0.3);
    P.reach = 1.04;
  }

  /** A defender's hands spring after where they are asked to be (`def`: how much). */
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
    // (on its way, a hand above his shoulders goes round the side of his head, not across his face; and the spring is
    // all the ease a defender's hands are given, coming down from a jump as well)
    this.body.shoulder(_sL, P, 1); this.body.shoulder(_sR, P, -1);
    const mid = (_sL.x + _sR.x) / 2, x = this.headW + 0.08;
    if (P.handL.y > _sL.y - 0.08) P.handL.x = mix(P.handL.x, Math.max(P.handL.x, mid + x), w);
    if (P.handR.y > _sR.y - 0.08) P.handR.x = mix(P.handR.x, Math.min(P.handR.x, mid - x), w);
    if (w > 0.5) this.loose = 0;
  }

  /** Stand him somewhere (a start, or a test), with the ball or without. */
  put(x: number, z: number, has = true, yaw = Math.atan2(-x, -z)): void {
    this.pos.set(x, 0, z); this.vel.set(0, 0, 0); this.yaw = yaw; this.act = 'free'; this.has = has; this.t = 0; this.join = 9;
    if (has) Ball.held = true;
    this.shown.copy(this.body.stand); this.keep = has ? 1 : 0; this.lead = this.hand;
  }
}
