// The eye. It stands behind and above the player, where he has been turned to look (drag the mouse), as far back as
// the wheel has set it, and never the wrong side of a fence or the wall. A dunk jolts it.
import { Vector3 } from 'three';
import { Input } from '../core/input';
import { chase } from '../core/math';
import { GRADE, camera } from '../engine/post';
import { Look } from '../engine/look';
import { Solid } from '../world/solid';
import type { Baller } from './baller';

const _look = new Vector3(), _aim = new Vector3();
const FOV = 42;

export const Eye = {
  /** who it watches */
  follow: null as unknown as Baller,
  /** what it turns about: the player's chest, followed a little late */
  at: new Vector3(0, 1.05, 7.4),
  dist: 7.6,
  /** the other man on the court, if there is one; and how much higher it looks down from to see the hero over him */
  other: null as Baller | null,
  lift: 0,
  /** how far it has swung round to show the other man past the hero (-1..1) */
  hide: 0,

  snap(): void { this.at.set(this.follow.pos.x, 1.05, this.follow.pos.z); this.dist = Input.dist; },
  frame(dt: number, time: number): void {
    Input.sinceTurn += dt;
    const who = this.follow, p = who.pos, at = this.at;
    // the other man between it and the hero: it rises and looks down more steeply, over his head
    const o = this.other;
    let up = 0;
    if (o) {
      const sx = Math.sin(Input.yaw), sz = Math.cos(Input.yaw), rx = o.pos.x - p.x, rz = o.pos.z - p.z;
      const near = -(rx * sx + rz * sz), side = Math.abs(rx * sz - rz * sx);
      if (near > 0.2 && near < this.dist && side < 0.9) up = 0.42 * (1 - side / 0.9) * Math.min(1, (near - 0.2) / 0.4);
    }
    // guarding the man with the ball (and he is not in the way), it turns about a point a third of the way to him, so
    // both are in the picture
    // the other man hidden right behind the hero (guarding him, the ball in the hero's hands): it swings a few degrees
    // round toward the side he leans to, and rises a little, so he is seen past the hero's shoulder (look.ts, `frame`).
    // Only the picture turns: which way the keys move him is still the eye's own heading (Input.yaw).
    let hide = 0;
    if (o && Look.frame) {
      const sx = Math.sin(Input.yaw), sz = Math.cos(Input.yaw), rx = o.pos.x - p.x, rz = o.pos.z - p.z;
      const far = rx * sx + rz * sz, lat = rx * sz - rz * sx;
      if (far > 0.3 && far < 4.5 && Math.abs(lat) < 0.9) hide = (lat < 0 ? 1 : -1) * (1 - Math.abs(lat) / 0.9) * Math.min(1, (far - 0.3) / 0.4) * (1 - Math.max(0, (far - 3) / 1.5));
    }
    this.hide = chase(this.hide, hide, 2.5, dt);
    const k = o && o.has && !who.has ? 0.35 * (1 - Math.min(1, up / 0.2)) : 0;
    const fx = o ? p.x + (o.pos.x - p.x) * k : p.x, fz = o ? p.z + (o.pos.z - p.z) * k : p.z;
    at.x = chase(at.x, fx, 11, dt); at.z = chase(at.z, fz, 11, dt); at.y = chase(at.y, 1.05 + p.y * 0.55, 7, dt);
    this.lift = chase(this.lift, up, 7, dt);
    const pitch = Math.min(1.25, Input.pitch + this.lift + 0.04 * Math.abs(this.hide)), cp = Math.cos(pitch), yaw = Input.yaw + 0.19 * this.hide;
    _look.set(Math.sin(yaw) * cp, -Math.sin(pitch), Math.cos(yaw) * cp);
    // as far back as asked, short of whatever is behind it
    let d = Input.dist;
    const w = Solid.walk, lx = w.x + 0.05, z0 = w.z0 + 0.15, z1 = w.z1 + 0.05;
    if (_look.x > 1e-4) d = Math.min(d, (at.x + lx) / _look.x); else if (_look.x < -1e-4) d = Math.min(d, (at.x - lx) / _look.x);
    if (_look.z > 1e-4) d = Math.min(d, (at.z - z0) / _look.z); else if (_look.z < -1e-4) d = Math.min(d, (at.z - z1) / _look.z);
    d = Math.max(d, 1.2);
    this.dist = d < this.dist ? d : chase(this.dist, d, 6, dt);
    camera.position.copy(at).addScaledVector(_look, -this.dist);
    // a jolt
    who.shake *= Math.exp(-7 * dt);
    if (o) o.shake *= Math.exp(-7 * dt);
    const s = Math.max(who.shake, o ? o.shake * 0.6 : 0);
    if (s > 0.002) { camera.position.x += Math.sin(time * 71) * 0.05 * s; camera.position.y += Math.sin(time * 93 + 1) * 0.06 * s; }
    // (a dunk's jolt: a push in, look.ts `push`; it widened the lens before)
    camera.fov = FOV + (Look.push ? -2.4 : 3.5) * s;
    camera.updateProjectionMatrix();
    // it looks a little over his head, so the rim he is going to is in the picture with him
    camera.lookAt(_aim.set(at.x, at.y + 0.04 * this.dist, at.z));
    GRADE.uFocus.value.x = Math.max(9, this.dist + 4);
  },
};
