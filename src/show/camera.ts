import { PerspectiveCamera, Vector3 } from 'three';
import type { Rect } from './layout';

export type V3 = [number, number, number];
export interface Shot {
  p: V3 | Vector3;
  a: V3 | Vector3;
  fov: number;
  drift?: number;
  lift?: number;
}

const _v = new Vector3(), _w = new Vector3(), _r = new Vector3(), _u = new Vector3(), _f = new Vector3();
const UP = new Vector3(0, 1, 0);
const smoother = (x: number): number => (x <= 0 ? 0 : x >= 1 ? 1 : x * x * x * (x * (x * 6 - 15) + 10));
const set = (out: Vector3, v: V3 | Vector3): Vector3 => (Array.isArray(v) ? out.set(v[0], v[1], v[2]) : out.copy(v));
const tanOf = (fov: number): number => Math.tan((fov * Math.PI) / 360);
const fovOf = (t: number): number => (Math.atan(t) * 360) / Math.PI;

class Spring {
  x = new Vector3(); v = new Vector3();
  step(goal: Vector3, dt: number, w: number, z: number): void {
    const h = Math.min(dt, 1 / 30);
    _v.subVectors(goal, this.x).multiplyScalar(w * w).addScaledVector(this.v, -2 * z * w);
    this.v.addScaledVector(_v, h);
    this.x.addScaledVector(this.v, h);
  }
}

export class Rig {
  readonly pos = new Spring();
  readonly aim = new Spring();
  tan = tanOf(42); tanV = 0;
  private from = { p: new Vector3(), a: new Vector3(), tan: 0 };
  private ctrl = new Vector3();
  private goal = { p: new Vector3(), a: new Vector3(), tan: 0 };
  private gp = new Vector3(); private ga = new Vector3(); private gt = 0;
  private t = 0; private dur = 1; private moving = false;
  private shot: Shot | (() => Shot) | null = null;
  private home: Shot | (() => Shot) | null = null;
  /** the viewer: once the presenter zooms, turns or pans, the camera is theirs until a double-click or the next step */
  free: { p: Vector3; a: Vector3 } | null = null;
  limits = { near: 0.4, far: 14, orbit: true };
  private spin = { yaw: 0, pitch: 0, x: 0, y: 0 };
  private lift = 0;
  drift = 1;
  clock = 0;
  pointer = { x: 0, y: 0, sx: 0, sy: 0 };
  calm = false;
  hush = 0;
  out = { p: new Vector3(), a: new Vector3(), fov: 42 };
  /** the part of the screen the shot is framed for (the rest is under the words), eased toward `room` */
  view: Rect = { x: 0, y: 0, w: 1, h: 1 };
  room: Rect = { x: 0, y: 0, w: 1, h: 1 };
  ref = 16 / 9;
  screen = { w: 1, h: 1 };

  /** frame the shots for `clear`, a part of a W x H screen; `ref` is its shape on the screen the shots were set on */
  compose(clear: Rect, W: number, H: number, ref: number, instant = false): void {
    this.room = { ...clear }; this.ref = ref; this.screen.w = W; this.screen.h = H;
    if (instant || this.calm || this.view.w <= 1) this.view = { ...clear };
  }

  start(cam: PerspectiveCamera): void {
    cam.getWorldDirection(_f);
    this.pos.x.copy(cam.position); this.pos.v.set(0, 0, 0);
    this.aim.x.copy(cam.position).addScaledVector(_f, 8); this.aim.v.set(0, 0, 0);
    this.tan = tanOf(cam.fov); this.tanV = 0;
    this.gp.copy(this.pos.x); this.ga.copy(this.aim.x); this.gt = this.tan;
    this.moving = false; this.shot = null;
  }

  private resolve(): Shot | null {
    const s = typeof this.shot === 'function' ? this.shot() : this.shot;
    if (!s) return null;
    set(this.goal.p, s.p); set(this.goal.a, s.a);
    let t = tanOf(s.fov);
    const aspect = this.room.w / this.room.h;
    if (aspect < this.ref) t *= this.ref / aspect;
    this.goal.tan = t;
    return s;
  }

  go(shot: Shot | (() => Shot), instant = false, home = true): void {
    this.shot = shot;
    if (home) this.home = shot;
    this.free = null; this.spin = { yaw: 0, pitch: 0, x: 0, y: 0 };
    const s = this.resolve();
    if (!s) return;
    this.drift = s.drift ?? 1;
    if (instant || this.calm) {
      this.pos.x.copy(this.goal.p); this.pos.v.set(0, 0, 0);
      this.aim.x.copy(this.goal.a); this.aim.v.set(0, 0, 0);
      this.tan = this.goal.tan; this.tanV = 0;
      this.gp.copy(this.goal.p); this.ga.copy(this.goal.a); this.gt = this.goal.tan;
      this.moving = false;
      return;
    }
    this.from.p.copy(this.pos.x); this.from.a.copy(this.aim.x); this.from.tan = this.tan;
    const d = this.from.p.distanceTo(this.goal.p), turn = _v.subVectors(this.from.a, this.from.p).normalize().angleTo(_w.subVectors(this.goal.a, this.goal.p).normalize());
    this.dur = Math.min(1.6, Math.max(0.85, 0.75 + d * 0.045 + turn * 0.25));
    this.lift = s.lift ?? Math.min(1.6, d * 0.12);
    this.t = 0; this.moving = true;
  }

  /** back to the step's own composed view */
  reset(): void { if (this.home) this.go(this.home); }

  private take(): { p: Vector3; a: Vector3 } {
    if (!this.free) { this.free = { p: this.pos.x.clone(), a: this.aim.x.clone() }; this.moving = false; this.gt = this.goal.tan; }
    return this.free;
  }

  /** turn round the point looked at, by screen pixels */
  orbit(dx: number, dy: number, fling = false): void {
    if (!this.limits.orbit) { this.pan(dx, dy, fling); return; }
    if (fling) { this.spin.yaw = -dx * 0.006; this.spin.pitch = -dy * 0.006; return; }
    this.turn(-dx * 0.006, -dy * 0.006);
  }
  private turn(yaw: number, pitch: number): void {
    const f = this.take();
    _v.subVectors(f.p, f.a);
    const r = _v.length(), az = Math.atan2(_v.x, _v.z), el = Math.asin(Math.max(-1, Math.min(1, _v.y / r)));
    const e = Math.max(-0.05, Math.min(1.3, el + pitch)), a = az + yaw;
    f.p.set(f.a.x + r * Math.cos(e) * Math.sin(a), f.a.y + r * Math.sin(e), f.a.z + r * Math.cos(e) * Math.cos(a));
    this.floor();
  }

  /** slide the view, by screen pixels */
  pan(dx: number, dy: number, fling = false): void {
    if (fling) { this.spin.x = dx; this.spin.y = dy; return; }
    const f = this.take();
    const k = f.p.distanceTo(f.a) * 2 * this.tan / Math.max(1, this.view.h);
    _f.subVectors(f.a, f.p).normalize(); _r.crossVectors(_f, UP).normalize(); _u.crossVectors(_r, _f);
    _w.copy(_r).multiplyScalar(-dx * k).addScaledVector(_u, dy * k);
    f.p.add(_w); f.a.add(_w);
    this.floor();
  }

  /** come closer by `k` (below 1) or go back (above 1), keeping the point `at` where it is on the screen */
  zoom(k: number, at: Vector3): void {
    const f = this.take(), L = this.limits;
    const d = f.p.distanceTo(at), r = f.p.distanceTo(f.a);
    if (k < 1 && d * k < L.near) k = Math.min(1, L.near / Math.max(1e-4, d));
    if (k > 1 && r * k > L.far) k = Math.max(1, L.far / Math.max(1e-4, r));
    f.p.sub(at).multiplyScalar(k).add(at);
    f.a.sub(at).multiplyScalar(k).add(at);
    this.floor();
  }

  /** never under the floor, and never so far off that the subject is lost */
  private floor(): void {
    const f = this.free!;
    if (f.p.y < 0.08) { const d = 0.08 - f.p.y; f.p.y += d; f.a.y += d; }
    _w.subVectors(f.a, this.goal.a);
    const lim = this.limits.far * 0.6;
    if (_w.length() > lim) { _w.setLength(_w.length() - lim); f.a.sub(_w); f.p.sub(_w); }
  }

  frame(dt: number): void {
    this.clock += dt;
    this.resolve();
    const sp = this.spin, fade = Math.exp(-dt * 5);
    if (this.free && (Math.abs(sp.yaw) + Math.abs(sp.pitch) > 1e-4 || Math.abs(sp.x) + Math.abs(sp.y) > 0.05)) {
      const s = dt * 60;
      if (sp.yaw || sp.pitch) this.turn(sp.yaw * s, sp.pitch * s);
      if (sp.x || sp.y) this.pan(sp.x * s, sp.y * s);
      sp.yaw *= fade; sp.pitch *= fade; sp.x *= fade; sp.y *= fade;
    }
    const v = this.view, g = this.room, e = this.calm ? 1 : 1 - Math.exp(-dt * 7);
    v.x += (g.x - v.x) * e; v.y += (g.y - v.y) * e; v.w += (g.w - v.w) * e; v.h += (g.h - v.h) * e;
    if (this.free) {
      this.gp.copy(this.free.p); this.ga.copy(this.free.a);
    } else if (this.moving) {
      this.t += dt;
      const u = Math.min(1, this.t / this.dur), e = smoother(u);
      this.ctrl.lerpVectors(this.from.p, this.goal.p, 0.5).addScaledVector(UP, this.lift);
      const m = 1 - e;
      this.gp.copy(this.from.p).multiplyScalar(m * m).addScaledVector(this.ctrl, 2 * m * e).addScaledVector(this.goal.p, e * e);
      const ea = smoother(Math.min(1, u * 1.08));
      this.ga.lerpVectors(this.from.a, this.goal.a, ea);
      this.gt = Math.exp(Math.log(this.from.tan) + (Math.log(this.goal.tan) - Math.log(this.from.tan)) * e);
      if (u >= 1) this.moving = false;
    } else {
      this.gp.copy(this.goal.p); this.ga.copy(this.goal.a); this.gt = this.goal.tan;
    }
    if (this.calm) {
      this.pos.x.copy(this.gp); this.aim.x.copy(this.ga); this.tan = this.gt; this.pos.v.set(0, 0, 0); this.aim.v.set(0, 0, 0);
    } else {
      this.pos.step(this.gp, dt, 8.5, 0.74);
      this.aim.step(this.ga, dt, 9.5, 0.8);
      const h = Math.min(dt, 1 / 30);
      this.tanV += ((this.gt - this.tan) * 80 - this.tanV * 2 * 0.85 * 9) * h;
      this.tan += this.tanV * h;
    }
    const k = Math.min(1, dt * 4);
    this.pointer.sx += (this.pointer.x - this.pointer.sx) * k;
    this.pointer.sy += (this.pointer.y - this.pointer.sy) * k;

    const o = this.out;
    o.p.copy(this.pos.x); o.a.copy(this.aim.x);
    if (!this.calm) {
      const c = this.clock, amp = this.free ? 0 : this.drift * (1 - 0.8 * this.hush);
      const reach = Math.min(1, o.p.distanceTo(o.a) / 6);
      _f.subVectors(o.a, o.p).normalize();
      _r.crossVectors(_f, UP).normalize(); _u.crossVectors(_r, _f);
      o.p.addScaledVector(_r, (Math.sin(c * 0.29) * 0.035 + Math.sin(c * 0.71 + 1.3) * 0.01) * amp * reach)
        .addScaledVector(_u, (Math.sin(c * 0.23 + 2.1) * 0.022 + Math.sin(c * 0.57) * 0.006) * amp * reach)
        .addScaledVector(_f, Math.sin(c * 0.17 + 0.6) * 0.03 * amp * reach);
      o.a.addScaledVector(_r, Math.sin(c * 0.19 + 0.4) * 0.018 * amp * reach).addScaledVector(_u, Math.sin(c * 0.27 + 1.7) * 0.012 * amp * reach);
      if (!this.free) o.p.addScaledVector(_r, this.pointer.sx * 0.09 * reach).addScaledVector(_u, -this.pointer.sy * 0.05 * reach);
    }
    o.fov = fovOf(this.tan);
  }

  apply(cam: PerspectiveCamera): void {
    cam.position.copy(this.out.p);
    cam.up.set(0, 1, 0);
    cam.lookAt(this.out.a);
    // the shot's lens covers the clear region; the whole screen sees more. The camera turns so the aim sits in the
    // middle of the clear region (a turn, not an off-centre lens, so the depth effects in post stay true)
    const v = this.view, W = this.screen.w, H = this.screen.h;
    const t = tanOf(this.out.fov) * (H / v.h);
    const nx = ((v.x + v.w / 2) / W) * 2 - 1, ny = 1 - ((v.y + v.h / 2) / H) * 2;
    cam.rotateY(Math.atan(nx * t * (W / H)));
    cam.rotateX(-Math.atan(ny * t));
    const fov = fovOf(t);
    if (Math.abs(cam.fov - fov) > 1e-4 || Math.abs(cam.aspect - W / H) > 1e-6) { cam.fov = fov; cam.aspect = W / H; cam.updateProjectionMatrix(); }
  }

  settle(): void {
    this.moving = false;
    this.gp.copy(this.goal.p); this.ga.copy(this.goal.a); this.gt = this.goal.tan;
    this.pos.x.copy(this.gp); this.pos.v.set(0, 0, 0); this.aim.x.copy(this.ga); this.aim.v.set(0, 0, 0);
    this.tan = this.gt; this.tanV = 0;
  }

  get busy(): boolean { return this.moving || this.pos.v.lengthSq() > 1e-4; }
}
