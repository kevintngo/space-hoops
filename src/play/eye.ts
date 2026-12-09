// The eye. It stands behind and above the player, where he has been turned to look (drag the mouse), as far back as
// the wheel has set it, and never the wrong side of a fence or the wall. A dunk jolts it.
import { Vector3 } from 'three';
import { Input } from '../core/input';
import { chase } from '../core/math';
import { GRADE, camera } from '../engine/post';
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

  snap(): void { this.at.set(this.follow.pos.x, 1.05, this.follow.pos.z); this.dist = Input.dist; },
  frame(dt: number, time: number): void {
    Input.sinceTurn += dt;
    const who = this.follow, p = who.pos, at = this.at;
    at.x = chase(at.x, p.x, 11, dt); at.z = chase(at.z, p.z, 11, dt); at.y = chase(at.y, 1.05 + p.y * 0.55, 7, dt);
    const cp = Math.cos(Input.pitch);
    _look.set(Math.sin(Input.yaw) * cp, -Math.sin(Input.pitch), Math.cos(Input.yaw) * cp);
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
    const s = who.shake;
    if (s > 0.002) { camera.position.x += Math.sin(time * 71) * 0.05 * s; camera.position.y += Math.sin(time * 93 + 1) * 0.06 * s; }
    camera.fov = FOV + 3.5 * s;
    camera.updateProjectionMatrix();
    // it looks a little over his head, so the rim he is going to is in the picture with him
    camera.lookAt(_aim.set(at.x, at.y + 0.04 * this.dist, at.z));
    GRADE.uFocus.value.x = Math.max(9, this.dist + 4);
  },
};
