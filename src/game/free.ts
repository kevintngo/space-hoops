import { Mesh, Vector3 } from 'three';
import { mood } from '../cast/visor';
import { Sound } from '../core/sound';
import { Look } from '../engine/look';
import { scene } from '../engine/post';
import { Ball } from '../play/ball';
import type { Baller } from '../play/baller';
import { Practice } from '../play/practice';
import { Court } from '../world/court';
import type { Stuff } from '../world/solid';

const STATE = ['mesh', 'pos', 'vel', 'spin', 'held', 'air', 'struck', 'through', 'still', 'left', 'onStrike', 'onThrough'] as const;
type BallState = { [K in (typeof STATE)[number]]: (typeof Ball)[K] };

const JAMMED = 1.5, LOST = 9, AWAY = 1.5;

export const Free = {
  spare: {
    mesh: null as unknown as Mesh, pos: new Vector3(0, -5, 0), vel: new Vector3(), spin: new Vector3(),
    held: true, air: 0, struck: false, through: false, still: 0, left: 0,
    onStrike: (_s: Stuff, _h: number): void => {}, onThrough: (_c: boolean): void => {},
  } as BallState,
  on: false,
  swapped: false,
  practice: null as Practice | null,
  hero: null as unknown as Baller,
  rival: null as Baller | null,
  jam: 0, loose: 0, away: 0,
  pending: false,
  shadow: {
    get pos(): Vector3 { return Free.spare.pos; },
    get held(): boolean { return Free.spare.held; },
    r: 0.15,
  },
  shade(on: boolean): void {
    const list = (Look as unknown as { balls?: unknown[] }).balls;
    if (!Array.isArray(list)) return;
    const i = list.indexOf(this.shadow);
    if (on && i < 0) { this.shadow.r = Ball.r; list.push(this.shadow); } else if (!on && i >= 0) list.splice(i, 1);
  },
  stats: { shots: 0, makes: 0, resets: 0, nudges: 0 },

  init(hero: Baller): void {
    this.hero = hero;
    const m = Ball.mesh.clone();
    m.visible = false;
    scene.add(m);
    this.spare.mesh = m;
    this.spare.onStrike = (stuff, hard) => {
      Sound.strike(stuff, hard * this.near());
      Court.struck(stuff, hard, Ball.pos);
    };
    this.spare.onThrough = (clean) => {
      this.stats.makes++;
      if (this.pending && this.rival) mood(this.rival.body, 'content', 1.5);
      this.pending = false;
      Sound.net(this.near());
      Court.made(clean);
    };
  },
  near(): number {
    const h = this.hero.pos, d = Math.hypot(Ball.pos.x - h.x, Ball.pos.y - 1 - h.y, Ball.pos.z - h.z);
    return Math.max(0.25, Math.min(1, 3.5 / (d + 1.5)));
  },
  swap(): void {
    const B = Ball as unknown as Record<string, unknown>, S = this.spare as unknown as Record<string, unknown>;
    for (const k of STATE) { const t = B[k]; B[k] = S[k]; S[k] = t; }
    this.swapped = !this.swapped;
  },
  trade(): void {
    const B = Ball as unknown as Record<string, unknown>, S = this.spare as unknown as Record<string, unknown>;
    for (const k of STATE) if (k !== 'onStrike' && k !== 'onThrough') { const t = B[k]; B[k] = S[k]; S[k] = t; }
  },
  his<T>(f: () => T): T { this.swap(); try { return f(); } finally { this.swap(); } },

  bind(rival: Baller | null): void {
    this.rival = rival;
    this.practice = rival ? new Practice(rival, this.hero, 515) : null;
  },

  deal(): void {
    const r = this.rival;
    if (!r) return;
    this.his(() => {
      r.has = true; r.pickT = 1; Ball.held = true; Ball.through = false; Ball.struck = false;
      Ball.pos.copy(r.pos).y = 1;
      Ball.mesh.visible = true;
    });
    this.on = true; this.jam = 0; this.loose = 0;
    this.shade(true);
    this.practice?.reset();
  },
  stow(): void {
    const r = this.rival, h = this.hero;
    if (r) this.his(() => { if (this.on) r.has = false; Ball.held = true; Ball.pos.set(0, -5, 0); Ball.vel.set(0, 0, 0); Ball.mesh.visible = false; });
    this.on = false; this.shade(false); this.pending = false;
    h.has = false; if (r) r.has = false;
    Ball.held = true; Ball.pos.set(0, -5, 0); Ball.vel.set(0, 0, 0); Ball.spin.set(0, 0, 0); Ball.mesh.visible = false;
  },
  hand(): void {
    const h = this.hero;
    h.has = true; h.pickT = 1; Ball.held = true; Ball.struck = false; Ball.through = false;
    Ball.pos.copy(h.pos).y = 1; Ball.mesh.visible = true;
  },

  frame(dt: number, time: number, act: boolean): void {
    const r = this.rival;
    if (!r) return;
    this.his(() => {
      if (act && this.on && this.practice) this.practice.think(r.intent, dt, time);
      else { r.intent.x = r.intent.z = 0; r.intent.sprint = r.intent.shoot = false; for (const k in r.intent.tap) r.intent.tap[k] = false; }
      r.frame(dt, time);
      if (!this.on) return;
      Ball.frame(dt);
      if (this.pending && !Ball.through && ((Ball.struck && Ball.pos.y < Court.dims.rim.y - 1) || Ball.held)) { this.pending = false; mood(r.body, 'wince', 0.8); }
      const off = !Ball.held && Ball.vel.lengthSq() < 0.05 && Ball.pos.y > Ball.r + 0.06;
      this.jam = off ? this.jam + dt : 0;
      this.loose = Ball.held ? 0 : this.loose + dt;
      const W = Court.dims.walk, gone = !Ball.held && (Math.abs(Ball.pos.x) > W.x - 0.2 || Ball.pos.z < W.z0 + 0.2 || Ball.pos.z > W.z1 - 0.2);
      this.away = gone ? this.away + dt : 0;
      if (this.jam > JAMMED || this.loose > LOST || this.away > AWAY || !Number.isFinite(Ball.pos.x + Ball.pos.y + Ball.pos.z)) this.restore();
    });
  },
  restore(): void {
    const r = this.rival!;
    const fx = Math.sin(r.yaw), fz = Math.cos(r.yaw);
    Ball.pos.set(r.pos.x + fx * 0.6, Ball.r, r.pos.z + fz * 0.6); Ball.vel.set(0, 0, 0); Ball.spin.set(0, 0, 0);
    Ball.held = false; Ball.struck = true; Ball.through = false; Ball.air = 3; Ball.still = 0;
    r.noPick = 0;
    this.jam = 0; this.loose = 0; this.away = 0; this.stats.resets++;
  },

  nudge(): void {
    if (!this.on) return;
    const a = Ball, b = this.spare, r = Ball.r;
    if (!a.mesh.visible) return;
    const dx = b.pos.x - a.pos.x, dy = b.pos.y - a.pos.y, dz = b.pos.z - a.pos.z, d = Math.hypot(dx, dy, dz), min = 2 * r;
    if (d >= min || d < 1e-6) return;
    const wa = a.held ? 0 : 1, wb = b.held ? 0 : 1;
    if (wa + wb === 0) return;
    const nx = dx / d, ny = dy / d, nz = dz / d, over = min - d;
    a.pos.x -= nx * over * wa / (wa + wb); a.pos.y -= ny * over * wa / (wa + wb); a.pos.z -= nz * over * wa / (wa + wb);
    b.pos.x += nx * over * wb / (wa + wb); b.pos.y += ny * over * wb / (wa + wb); b.pos.z += nz * over * wb / (wa + wb);
    const vn = (b.vel.x - a.vel.x) * nx + (b.vel.y - a.vel.y) * ny + (b.vel.z - a.vel.z) * nz;
    if (vn < 0) {
      const j = (-1.6 * vn) / (wa + wb);
      a.vel.x -= j * wa * nx; a.vel.y -= j * wa * ny; a.vel.z -= j * wa * nz;
      b.vel.x += j * wb * nx; b.vel.y += j * wb * ny; b.vel.z += j * wb * nz;
      if (-vn > 0.7) Sound.strike('floor', -vn * 0.4);
    }
    this.stats.nudges++;
  },

  nearer(): Vector3 {
    if (!this.on) return Ball.pos;
    const y = Court.dims.rim.y, a = Ball.pos, b = this.spare.pos;
    return Math.hypot(a.x, a.y - y, a.z) <= Math.hypot(b.x, b.y - y, b.z) ? a : b;
  },
};
