// (dev only, loaded from the console) Pictures of defending: the two put on the court, one with the ball and the other
// guarding him, each scripted, stepped by hand with the game's own clock held, and drawn from where the camera is put.
//
//   const D = (await import('/src/dev/defpose.ts')).Def
//   D.setup('hero')            the hero defends, Rook has the ball ('rook': the other way round)
//   D.go('stance')             stance | slide | closeout | contest | block | reach: set the scene up
//   D.view('front')            front | side | q3 (three-quarters), round the defender; D.snap(name) keeps one picture
//   await D.strip(name, 8, 0.12)  8 pictures 0.12 s apart, laid out four across, kept as art/review/shots/<name>.jpg
import { Vector3 } from 'three';
import { Sound } from '../core/sound';
import { Game } from '../game/game';
import { Ball } from '../play/ball';
import { Baller } from '../play/baller';
import { Defence, EVEN } from '../play/defence';
import { Court } from '../world/court';

type Move = 'stance' | 'slide' | 'run' | 'closeout' | 'contest' | 'block' | 'reach';
const STEP = 1 / 60;
interface Hoops { hold: boolean; view: null | [[number, number, number], [number, number, number], number]; aim(): void; keep(n: string): Promise<string>; Post: { render(t: number): void } }
const hoops = (): Hoops => (window as unknown as { hoops: Hoops }).hoops;
const _f = new Vector3();

export const Def = {
  D: null as unknown as Baller, A: null as unknown as Baller,
  move: 'stance' as Move, t: 0, jumped: false, v: 'q3' as string,
  /** the attacker's sideways drift (slide): metres either side, and how fast he goes round */
  setup(defender: 'hero' | 'rook'): string {
    const H = Game.hero, R = Game.rival!;
    if (!R) return 'no rival';
    Game.match();
    hoops().hold = true; Game.quick = false; Baller.quick = false; Sound.loud(0);
    this.D = defender === 'hero' ? H : R; this.A = defender === 'hero' ? R : H;
    this.D.foe = this.A; this.A.foe = this.D;
    return `${this.D.body.who.id} defends ${this.A.body.who.id}`;
  },
  go(move: Move): void {
    const A = this.A, D = this.D;
    this.move = move; this.t = 0; this.jumped = false;
    Defence.shooter = null; Defence.edge.delete(D);
    for (const b of [A, D]) { b.intent.x = b.intent.z = 0; b.intent.sprint = b.intent.shoot = false; b.intent.tap = {}; b.beaten = 0; b.guard = 0; b.press = 0; b.vel.set(0, 0, 0); b.want = ''; b.downT = 9; b.loose = 0; }
    A.put(0, 6.9, true); A.hand = -1;
    const gap = move === 'closeout' ? 4.2 : move === 'block' ? 0.8 : move === 'contest' ? 1.0 : move === 'reach' ? 0.95 : 1.15;
    D.put(0, 6.9 - gap, false, 0);
    A.onShot = () => { Defence.shooter = A; };
    if (move === 'block') Defence.edge.set(D, { ...EVEN, block: 1 });
    // (settled before the first picture: on his mark, guarding)
    if (move !== 'closeout') for (let i = 0; i < 60; i++) this.step();
    this.t = 0;
  },
  /** One frame of both, as the game would play it, with the script for both minds. */
  step(): void {
    const A = this.A, D = this.D, t = this.t, m = this.move;
    A.intent.tap = {}; D.intent.tap = {};
    // the man with the ball
    A.intent.x = A.intent.z = 0; A.intent.sprint = false;
    if (m === 'slide' || m === 'run') { const k = Math.sin(t * 2.2); A.intent.x = (Math.abs(k) > 0.25 ? Math.sign(k) : 0) * (m === 'slide' ? 0.42 : 1); }
    if ((m === 'contest' || m === 'block') && t >= 1.0 && t < 1.0 + STEP) A.begin('shoot');
    if (A.act === 'shoot') A.intent.shoot = A.t < 0.66;
    // the man guarding him: in front, between him and the rim, a cushion off him
    const r = Math.hypot(A.pos.x, A.pos.z) || 1, cush = m === 'block' ? 0.8 : m === 'contest' ? 1.0 : m === 'reach' ? 0.95 : 1.15;
    const tx = A.pos.x - (A.pos.x / r) * cush, tz = A.pos.z - (A.pos.z / r) * cush;
    const dx = tx - D.pos.x, dz = tz - D.pos.z, d = Math.hypot(dx, dz), k = d < 0.03 ? 0 : Math.min(1, d / 0.4) / d;
    D.intent.x = dx * k; D.intent.z = dz * k; D.intent.sprint = d > 0.25;
    if ((m === 'contest' || m === 'block') && A.act === 'shoot' && !this.jumped && A.t >= (m === 'block' ? 0.3 : 0.26)) { D.begin('jump'); this.jumped = true; }
    if (m === 'reach' && t >= 1.0 && t < 1.0 + STEP) D.begin(A.hand > 0 ? 'right' : 'left');
    if (Game.flip = !Game.flip) { A.frame(STEP, Game.time); D.frame(STEP, Game.time); } else { D.frame(STEP, Game.time); A.frame(STEP, Game.time); }
    Defence.frame(Game.hero, Game.rival!, STEP);
    Ball.frame(STEP);
    Court.frame(STEP, Game.time, Ball.pos, Ball.r);
    Game.time += STEP; this.t += STEP;
  },
  run(s: number): void { for (let i = 0, n = Math.round(s / STEP); i < n; i++) this.step(); },
  /** Put the camera round the defender: in front of him (over the shoulder of the man he guards), beside him, or three-quarters. */
  view(v: string, dist = 3.0, fov = 30): void {
    const D = this.D; this.v = v;
    const y = 0, fx = Math.sin(y), fz = Math.cos(y), lx = Math.cos(y), lz = -Math.sin(y);
    const a = v === 'front' ? 0.52 : v === 'wide' ? 1.0 : v === 'top' ? 0 : v === 'side' ? Math.PI / 2 : v === 'q3' ? -Math.PI / 4 : v === 'q3l' ? Math.PI / 4 : Math.PI;
    _f.set(fx * Math.cos(a) + lx * Math.sin(a), 0, fz * Math.cos(a) + lz * Math.sin(a));
    const side = v === 'top' ? 0.45 : 0, h = v === 'top' ? 2.35 : 1.1;
    const at: [number, number, number] = [D.pos.x, (v === 'top' ? 0.6 : 0.8) + D.pos.y * 0.7, D.pos.z];
    hoops().view = [[D.pos.x + _f.x * dist + lx * side, h, D.pos.z + _f.z * dist + lz * side], at, fov];
    hoops().aim();
  },
  draw(): void { if (this.v) this.view(this.v); hoops().Post.render(Game.time); },
  /** Every picture of one defender: three stills of his stance, and a strip of each move. `only`: just these. */
  async all(who: 'hero' | 'rook', sfx: string, only?: string[]): Promise<string> {
    const out: string[] = [], want = (m: string): boolean => !only || only.includes(m);
    this.setup(who);
    if (want('stills')) { this.go('stance'); for (const v of ['front', 'side', 'q3']) { this.view(v, 3.4, 30); out.push(await this.snap(`def-stance-${who}-${v}-${sfx}`)); } }
    if (want('stance')) { this.go('stance'); this.view('front', 3.4, 30); out.push(await this.strip(`def-strip-stance-${who}-${sfx}`, 8, 0.2)); }
    if (want('slide')) { this.go('slide'); this.run(0.4); this.view('wide', 3.8, 34); out.push(await this.strip(`def-strip-slide-${who}-${sfx}`, 8, 0.12)); }
    if (want('run')) { this.go('run'); this.run(0.4); this.view('side', 5.5, 34); out.push(await this.strip(`def-strip-run-${who}-${sfx}`, 8, 0.12)); }
    if (want('closeout')) { this.go('closeout'); this.view('side', 4.2, 36); out.push(await this.strip(`def-strip-closeout-${who}-${sfx}`, 8, 0.12)); }
    if (want('contest')) { this.go('contest'); Defence.edge.set(this.D, { ...EVEN, block: 0 }); this.run(1.2); this.view('side', 3.6, 32); out.push(await this.strip(`def-strip-contest-${who}-${sfx}`, 8, 0.11)); }
    if (want('block')) { this.go('block'); this.run(1.25); this.view('q3l', 3.6, 32); out.push(await this.strip(`def-strip-block-${who}-${sfx}`, 8, 0.1)); }
    if (want('reach')) { this.go('reach'); this.run(0.95); this.view('front', 3.4, 30); out.push(await this.strip(`def-strip-reach-${who}-${sfx}`, 8, 0.12)); }
    Defence.edge.delete(this.D);
    return out.join();
  },
  async snap(name: string): Promise<string> { this.draw(); return hoops().keep(name); },
  /** `n` pictures `gap` s apart (the first now), laid out four across, cropped round the middle. */
  async strip(name: string, n = 8, gap = 0.12, crop = 1): Promise<string> {
    const canvas = document.getElementById('gl') as HTMLCanvasElement, cols = 4, rows = Math.ceil(n / cols);
    const sh = canvas.height * crop, sw = Math.min(canvas.width, sh * 1.25), w = 400, h = Math.round((w * sh) / sw);
    const sheet = document.createElement('canvas'); sheet.width = cols * w; sheet.height = rows * h;
    const g = sheet.getContext('2d')!;
    g.font = '16px sans-serif'; g.fillStyle = '#fff';
    for (let i = 0; i < n; i++) {
      if (i) this.run(gap);
      this.draw();
      g.drawImage(canvas, (canvas.width - sw) / 2, (canvas.height - sh) / 2, sw, sh, (i % cols) * w, Math.floor(i / cols) * h, w, h);
      g.fillText(`${this.t.toFixed(2)}s ${this.D.act} ${this.D.t.toFixed(2)}`, (i % cols) * w + 6, Math.floor(i / cols) * h + 20);
    }
    sheet.id = 'strip'; document.body.appendChild(sheet); sheet.style.display = 'none';
    try { return await hoops().keep(name); } finally { sheet.remove(); }
  },
};
