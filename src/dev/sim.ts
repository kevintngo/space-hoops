// The test bench (loaded only by the dev server): games of one-on-one played far faster than real time with nobody at
// the keys, counted, and watched for anything that breaks. The hero is played by a plainer mind than the rival's (or
// by a second rival's mind, or by nobody at all), and every frame is checked: the ball where it can be, the bodies on
// the court and apart, the play moving on, the score rising only by baskets, each game won once.
//
//   await hoops.sim.run({ games: 4 })                  the plain hero against the rival, four games to 11
//   await hoops.sim.run({ poss: 200, hero: 'mind' })   the rival's mind on both sides
//   await hoops.sim.run({ games: 2, hero: 'idle' })    a hero who never touches a key
// Each call starts the score afresh, runs at most `budget` ms of the page's time, and returns what it counted.
import { Sound } from '../core/sound';
import { dice } from '../core/math';
import { Game } from '../game/game';
import { Match, type Called, type Side } from '../game/match';
import { Rules, type Seen } from '../game/rules';
import { Ball } from '../play/ball';
import { ASKS, SHOT, type Baller, type Intent } from '../play/baller';
import { Eyes, GRIT, GRITS, Mind, type Grit } from '../play/brain';
import { Defence } from '../play/defence';
import { Free } from '../game/free';
import { Court } from '../world/court';

const STEP = 1 / 60;

/** A plain player: goes where it is open, shoots when he has room, drives when he has a lane, a crossover when he is
 *  crowded; on defence stays in front, jumps at shots with a decent player's timing, reaches now and then. */
class Plain {
  eyes: Eyes; rnd: () => number;
  aim = SHOT.SWEET; moveAt = 0; way: 1 | -1 = 1; goT = 0; read = -1; spotX = 0; spotZ = 7;
  constructor(readonly me: Baller, readonly him: Baller, seed: number, public release = 0.06, public reaction = 0.22) {
    this.eyes = new Eyes(him); this.rnd = dice(seed);
  }
  gauss(): number { const u = Math.max(1e-6, this.rnd()), v = this.rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
  go(out: Intent, x: number, z: number): number {
    const dx = x - this.me.pos.x, dz = z - this.me.pos.z, d = Math.hypot(dx, dz);
    const k = d < 0.05 ? 0 : Math.min(1, d / 0.4) / d; out.x = dx * k; out.z = dz * k; return d;
  }
  think(out: Intent, dt: number, now: number): void {
    const me = this.me, arc = Court.dims.court.arcR;
    this.eyes.look(now);
    const g = this.eyes.then(now, this.reaction);
    out.x = out.z = 0; out.sprint = false; out.shoot = false; for (const k of ASKS) out.tap[k] = false;
    if (me.act === 'shoot' && !me.let) { out.shoot = (me.t + dt) / SHOT.FILL < this.aim; return; }
    if (Match.phase === 'check') { if (me.has && this.rnd() < dt * 2) this.go(out, 0, 6); return; }
    if (Match.phase !== 'live') return;
    const d = me.toRim(), hx = g.x - me.pos.x, hz = g.z - me.pos.z, gap = Math.hypot(hx, hz) || 1e-3;
    const front = (hx * -me.pos.x + hz * -me.pos.z) / (gap * (d || 1e-3));
    if (me.has) {
      if (me.act !== 'free' && me.act !== 'cross' && me.act !== 'land') return;
      if (Match.clear) {
        const l = Math.hypot(me.pos.x, Math.max(me.pos.z, 1)) || 1;
        this.go(out, (me.pos.x / l) * (arc + 1), (Math.max(me.pos.z, 1) / l) * (arc + 1)); out.sprint = true; return;
      }
      if (d < 2.7 && me.pos.z > -0.2) { out.tap.jump = true; return; }
      if (gap > 1.9 && d > 3 && d < arc + 1.2 && this.rnd() < dt * 3) { out.tap.shoot = out.shoot = true; this.aim = SHOT.SWEET + this.gauss() * this.release; return; }
      if (gap < 1.4 && front > 0.5 && now > this.moveAt) { out.tap[me.hand > 0 ? 'right' : 'left'] = true; this.way = me.hand > 0 ? -1 : 1; this.moveAt = now + 1 + this.rnd(); this.goT = now; }
      // at the rim, round him to the side he crossed to
      const ux = -me.pos.x / (d || 1), uz = -me.pos.z / (d || 1), off = now - this.goT < 1 ? 1.2 : 0.3;
      this.go(out, uz * this.way * off, -ux * this.way * off); out.sprint = gap > 1 || now - this.goT < 1;
      return;
    }
    if (me.act !== 'free' && me.act !== 'land') return;
    if (this.him.has) {
      const mx = g.x + g.vx * this.reaction, mz = g.z + g.vz * this.reaction, md = Math.hypot(mx, mz) || 1, cush = Match.clear ? 2 : 1.15;
      const along = -((me.pos.x - mx) * mx + (me.pos.z - mz) * mz) / md, keep = along > 0.5 && along < cush ? along : along < 0.3 ? Math.max(cush, Math.min(md * 0.55, 3)) : cush;
      this.go(out, mx - (mx / md) * keep, mz - (mz / md) * keep); out.sprint = true;
      if ((g.act === 'shoot' || g.act === 'pump') && gap < 1.8) {
        const began = g.at - g.t;
        if (Math.abs(began - this.read) > 0.05 && g.t >= 0.4 - this.reaction + 0.06 * this.gauss()) { out.tap.shoot = true; this.read = began; }
      }
      if ((g.act === 'layup' || g.act === 'dunk') && gap < 1.5) out.tap.shoot = true;
      if (g.act === 'free' && gap < 1.0 && this.rnd() < dt * 0.25) out.tap[this.rnd() < 0.5 ? 'left' : 'right'] = true;
      return;
    }
    // loose: after it
    this.go(out, Ball.pos.x + Ball.vel.x * 0.25, Ball.pos.z + Ball.vel.z * 0.25); out.sprint = true;
    if (Math.hypot(Ball.pos.x - me.pos.x, Ball.pos.z - me.pos.z) < 0.9 && Ball.pos.y > 1.45 && Ball.pos.y < 2.3) out.tap.jump = true;
  }
}

/** A player shooting round on his own in free play: off to a place (now and then right through where the rival is),
 *  a dribble move on the way, a jumper or a drive; after his ball when it is loose. */
class Wanderer {
  rnd: () => number; tx = 0; tz = 6; aim = SHOT.SWEET; drive = false; moveAt = 0; until = 0;
  constructor(readonly me: Baller, readonly him: Baller, seed: number) { this.rnd = dice(seed); this.next(0); }
  next(now: number): void {
    const C = Court.dims.court;
    if (this.rnd() < 0.25) { this.tx = this.him.pos.x; this.tz = this.him.pos.z; }       // (into his way)
    else { const a = (this.rnd() - 0.5) * 2.6, r = 2.5 + this.rnd() * (C.arcR + 0.5 - 2.5); this.tx = Math.sin(a) * r; this.tz = Math.max(0.5, Math.cos(a) * r); }
    this.drive = this.rnd() < 0.3; this.until = now + 6;
  }
  think(out: Intent, dt: number, now: number): void {
    const me = this.me;
    out.x = out.z = 0; out.sprint = false; out.shoot = false; for (const k of ASKS) out.tap[k] = false;
    if (me.act === 'shoot' && !me.let) { out.shoot = (me.t + dt) / SHOT.FILL < this.aim; return; }
    if (me.act !== 'free' && me.act !== 'cross' && me.act !== 'hesi' && me.act !== 'land') return;
    const go = (x: number, z: number, sprint: boolean): number => {
      const dx = x - me.pos.x, dz = z - me.pos.z, d = Math.hypot(dx, dz), k = d < 0.05 ? 0 : Math.min(1, d / 0.4) / d;
      out.x = dx * k; out.z = dz * k; out.sprint = sprint; return d;
    };
    if (!me.has) { go(Ball.pos.x + Ball.vel.x * 0.3, Ball.pos.z + Ball.vel.z * 0.3, true); return; }
    if (this.drive) {
      go(0, 0.6, true);
      if (me.toRim() < (this.rnd() < 0.5 ? 2.6 : 4.4)) { out.tap.jump = true; this.next(now); }
      return;
    }
    const d = go(this.tx, this.tz, false);
    if (d > 2 && now > this.moveAt && this.rnd() < dt) { out.tap[this.rnd() < 0.5 ? 'left' : 'right'] = true; this.moveAt = now + 1.5; }
    if (d < 0.4 || now > this.until) {
      if (me.toRim() > 2.8) { out.tap.shoot = out.shoot = true; this.aim = SHOT.SWEET + this.gauss() * 0.07; }
      this.next(now);
    }
  }
  gauss(): number { const u = Math.max(1e-6, this.rnd()), v = this.rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v); }
}

interface Shot { side: Side; d: number; contest: number; kind: string; three: boolean; made: boolean; gap: number; front: number }
type Tally = Record<string, number>;

function band(d: number, three: boolean): string { return three ? '3pt' : d < 2.8 ? 'rim' : d < 4.5 ? 'short' : 'long2'; }
function cband(c: number): string { return c < 0.15 ? 'open' : c < 0.45 ? 'light' : 'tight'; }

export const Sim = {
  /** (the referee, for the console) */
  Rules,
  Free,
  /** Free play with the player shooting round (the Wanderer) for `seconds` of the game's time, every frame checked: both
   *  balls where they can be and not stuck, the rival never stood idle long, the two never inside each other long,
   *  neither ever holding the other's ball. Counts his shots, makes and drills. */
  free(o: { seconds?: number; seed?: number } = {}) {
    const hoops = (window as unknown as { hoops: { hold: boolean } }).hoops;
    const hero = Game.hero, rival = Game.rival;
    if (!rival) return 'no rival';
    const seed = o.seed ?? 1, secs = o.seconds ?? 600;
    hoops.hold = true; Game.quick = true; Sound.loud(0);
    if (Game.stage !== 'free') { if (Game.duel()) Game.toFree(); else { Game.stage = 'free'; Game.locked = false; if (!Free.on) Free.deal(); } }
    const w = new Wanderer(hero, rival, 4000 + seed);
    Game.pilot = (out, dt, t) => w.think(out, dt, t);
    const s0 = { ...Free.stats }, broke: string[] = [], drills: Tally = {};
    let overlapT = 0, idleT = 0, lastX = rival.pos.x, lastZ = rival.pos.z, lastShots = Free.stats.shots, stuckA = 0, stuckB = 0, worstIdle = 0, heroShots = 0, lastDrill = '';
    const shot = hero.onShot; hero.onShot = (v) => { heroShots++; shot(v); };
    const inHall = (p: { x: number; y: number; z: number }): boolean => Number.isFinite(p.x + p.y + p.z) && Math.abs(p.x) < 9.3 && p.z > -3.3 && p.z < 16 && p.y > -0.2 && p.y < 11;
    try {
      for (let i = 0, n = Math.round(secs / STEP); i < n; i++) {
        Game.frame(STEP);
        const B = Free.spare;
        if (!inHall(Ball.pos)) broke.push(`player's ball lost at ${Ball.pos.toArray().map((v) => v.toFixed(2))}`);
        if (Free.on && !inHall(B.pos)) broke.push(`his ball lost at ${B.pos.toArray().map((v) => v.toFixed(2))}`);
        stuckA = !Ball.held && Ball.vel.lengthSq() < 0.05 && Ball.pos.y > Ball.r + 0.06 ? stuckA + STEP : 0;
        stuckB = !B.held && B.vel.lengthSq() < 0.05 && B.pos.y > Ball.r + 0.06 ? stuckB + STEP : 0;
        if (stuckA > 3.5) { broke.push(`player's ball stuck at ${Ball.pos.toArray().map((v) => v.toFixed(2))}`); stuckA = 0; }
        if (stuckB > 3.5) { broke.push(`his ball stuck at ${B.pos.toArray().map((v) => v.toFixed(2))}`); stuckB = 0; }
        if (rival.has && !B.held) broke.push('he holds a ball that is not his');
        if (hero.has && !Ball.held) broke.push('the player holds a ball that is not his');
        const gap = Math.hypot(hero.pos.x - rival.pos.x, hero.pos.z - rival.pos.z);
        overlapT = gap < 0.5 && Math.abs(hero.pos.y - rival.pos.y) < 1 ? overlapT + STEP : 0;
        if (overlapT > 0.4) { broke.push(`inside each other at ${hero.pos.x.toFixed(2)},${hero.pos.z.toFixed(2)}`); overlapT = 0; }
        // idle: not moved half a metre and no shot in 5 s
        if (Math.hypot(rival.pos.x - lastX, rival.pos.z - lastZ) > 0.5 || Free.stats.shots !== lastShots) { lastX = rival.pos.x; lastZ = rival.pos.z; lastShots = Free.stats.shots; idleT = 0; } else idleT += STEP;
        worstIdle = Math.max(worstIdle, idleT);
        if (idleT > 5) { broke.push(`he stood idle 5 s at ${rival.pos.x.toFixed(2)},${rival.pos.z.toFixed(2)} (${Free.practice?.step}, ${rival.act})`); idleT = 0; }
        const d = Free.practice?.drill ?? '';
        if (d && d !== lastDrill) { drills[d] = (drills[d] ?? 0) + 1; lastDrill = d; }
        if (broke.length > 30) break;
      }
    } finally { Game.pilot = null; Game.quick = false; hoops.hold = false; hero.onShot = shot; }
    const S = Free.stats;
    return { seconds: secs, hisShots: S.shots - s0.shots, hisMakes: S.makes - s0.makes, playerShots: heroShots, resets: S.resets - s0.resets, nudges: S.nudges - s0.nudges, drills, worstIdle: +worstIdle.toFixed(2), broke: broke.slice(0, 20), brokeCount: broke.length };
  },
  /** Challenge `n` times at random moments of free play (some mid-shot, some with him or the player in the air), each
   *  checked to land in a clean first check; then back to free play for the next. */
  async challenges(n = 20, seed = 1) {
    const hoops = (window as unknown as { hoops: { hold: boolean } }).hoops;
    const hero = Game.hero, rival = Game.rival!, rnd = dice(600 + seed), out: string[] = [], bad: string[] = [];
    hoops.hold = true; Game.quick = true; Sound.loud(0);
    if (Game.stage !== 'free') { if (Game.duel()) Game.toFree(); else { Game.stage = 'free'; Game.locked = false; if (!Free.on) Free.deal(); } }
    const w = new Wanderer(hero, rival, 7000 + seed), cuts = Game.cuts;
    Game.pilot = (o, dt, t) => w.think(o, dt, t);
    // (the scenes cut short: they are another's, and run on pictures drawn)
    Game.cuts = { intro: () => Promise.resolve(), challenge: () => Promise.resolve() };
    try {
      for (let i = 0; i < n; i++) {
        // a while of free play, then the moment
        for (let k = 0, m = Math.round((0.5 + rnd() * 5) / STEP); k < m; k++) Game.frame(STEP);
        const kind = ['any', 'player mid-shot', 'him in the air', 'player in the air', 'his ball in flight'][i % 5];
        const ok = (): boolean => kind === 'any' || (kind === 'player mid-shot' ? hero.act === 'shoot' : kind === 'him in the air' ? rival.pos.y > 0.15 : kind === 'player in the air' ? hero.pos.y > 0.15 : !Free.spare.held && !Free.spare.struck);
        if (kind === 'player mid-shot' && hero.has) { hero.intent.tap.shoot = true; }
        let k = 0;
        for (; k < 60 * 20 && !ok(); k++) { if (kind === 'player mid-shot' && hero.has && hero.act === 'free') { hero.begin('shoot'); } if (kind === 'player in the air' && hero.act === 'free') hero.begin('jump'); if (kind === 'him in the air' && rival.act === 'free' && k % 120 === 0) Game.rehearse(rnd() < 0.5 ? 'dunk' : 'layup'); Game.frame(STEP); }
        const caught = ok();
        const did = await Game.challenge(true);
        Game.frame(STEP);
        const a = Rules.opener, A = a === 0 ? hero : rival, D = a === 0 ? rival : hero;
        const clean = did && Game.stage === 'match' && Match.phase === 'check' && Match.score[0] === 0 && Match.score[1] === 0 && Match.ball === a
          && Math.abs(A.pos.z - 7.7) < 0.05 && Math.abs(D.pos.z - 6.45) < 0.05 && Math.abs(A.pos.x) < 0.05 && Math.abs(D.pos.x) < 0.05
          && A.pos.y === 0 && D.pos.y === 0 && D.has && !A.has && Ball.held && Ball.mesh.visible && !Free.on && !Free.spare.mesh.visible && !Game.locked;
        out.push(`${i + 1} ${kind}${caught ? '' : ' (not caught)'}: ${clean ? 'clean check' : 'NOT CLEAN'}`);
        if (!clean) bad.push(`${i + 1}: stage ${Game.stage} phase ${Match.phase} A ${A.pos.toArray().map((v) => v.toFixed(2))} ${A.act} has ${A.has} D ${D.pos.toArray().map((v) => v.toFixed(2))} ${D.act} has ${D.has} ball held ${Ball.held} shown ${Ball.mesh.visible} his ${Free.on}`);
        // a few seconds of the game, then back to free play
        for (let k2 = 0; k2 < 60 * 2; k2++) Game.frame(STEP);
        Game.toFree();
      }
    } finally { Game.pilot = null; Game.quick = false; hoops.hold = false; Game.cuts = cuts; }
    return { n, clean: out.filter((x) => x.endsWith('clean check')).length, out, bad };
  },
  /** From free play: challenge, a whole game (the plain player against him), and see it come back to free play. */
  async full(seed = 1) {
    const hoops = (window as unknown as { hoops: { hold: boolean } }).hoops;
    const hero = Game.hero, rival = Game.rival!;
    hoops.hold = true; Game.quick = true; Sound.loud(0); Game.rematch = false;
    if (Game.stage !== 'free') { if (Game.duel()) Game.toFree(); else { Game.stage = 'free'; Game.locked = false; if (!Free.on) Free.deal(); } }
    const cuts = Game.cuts;
    Game.cuts = { intro: () => Promise.resolve(), challenge: () => Promise.resolve() };
    try { await Game.challenge(true); } finally { Game.cuts = cuts; }
    const plain = new Plain(hero, rival, 9100 + seed);
    Game.pilot = (o, dt, t) => plain.think(o, dt, t);
    const seen: string[] = [];
    const stop = Match.listen((c) => { if (c.what === 'won' || c.what === 'free' || c.what === 'challenge') seen.push(`${c.what}:${c.side} ${Match.score}`); });
    let t = 0, final = '';
    try {
      for (; t < 900 && Game.stage !== 'free'; t += STEP) { Game.frame(STEP); if (Match.phase === 'over') final = Match.score.join('-'); }
      // and a few seconds more of free play
      Game.pilot = null;
      for (let k = 0; k < 60 * 5; k++) Game.frame(STEP);
    } finally { stop(); Game.pilot = null; Game.quick = false; hoops.hold = false; }
    return { final, secs: +t.toFixed(1), stage: Game.stage, phase: Match.phase, score: [...Match.score], hisBall: Free.on, hisBallShown: Free.spare.mesh.visible, heHas: rival.has, playerHas: hero.has, seen };
  },
  last: null as unknown,
  /** what happened in the few seconds before the first thing that broke */
  dump: [] as string[],
  /** Film a moment from the game's own eye: both sides played by minds (or the hero by the plain one), drawn as they
   *  play; a picture every `gap` s is kept, and once `want` happens (a seen event: 'block', 'steal', 'shot' (a jumper
   *  with a contest over `contest`), 'layup', 'dunk', or a call: 'check', 'takeback', 'out'...) and `after` s more
   *  have gone by, the last `n` pictures are laid out as a sheet (hoops.keep saves it). Returns what it found. */
  film(want: string, o: { n?: number; gap?: number; after?: number; limit?: number; hero?: 'plain' | 'mind'; side?: Side; contest?: number } = {}): string {
    const n = o.n ?? 12, gap = o.gap ?? 0.15, after = o.after ?? 0.9, rival = Game.rival!, hero = Game.hero;
    const canvas = document.getElementById('gl') as HTMLCanvasElement, post = (window as unknown as { hoops: { Post: { render: (t: number) => void }; hold: boolean } }).hoops;
    const plain = new Plain(hero, rival, 77), twin = new Mind(hero, rival, 0);
    Game.pilot = o.hero === 'plain' ? (q, dt, t) => plain.think(q, dt, t) : (q, dt, t) => twin.think(q, dt, t);
    post.hold = true; Game.quick = false; Sound.loud(0);
    if (!Game.duel()) Game.match();
    Game.rematch = true;
    const w = 400, h = Math.round((w * canvas.height) / canvas.width), ring: HTMLCanvasElement[] = [];
    let hit = '', left = -1;
    const was = Rules.onSeen;
    Rules.onSeen = (e: Seen) => {
      if (hit || (o.side !== undefined && 'side' in e && e.side !== o.side)) return;
      if (e.k === want) hit = `${e.k} by ${'side' in e ? e.side : ''}`;
      if (e.k === 'shot' && (e.kind === want || (want === 'jumper' && e.kind === 'jumper' && e.contest >= (o.contest ?? 0)))) hit = `${e.kind} by ${e.side}, contest ${e.contest.toFixed(2)}, ${e.d.toFixed(1)} m`;
    };
    const stop = Match.listen((c) => { if (!hit && c.what === want && (o.side === undefined || c.side === o.side)) hit = `${c.what} for ${c.side}`; });
    try {
      for (let f = 0, k = Math.round(gap / STEP); f < (o.limit ?? 60 * 240); f++) {
        Game.frame(STEP);
        if (f % k === 0) {
          post.Post.render(Game.time);
          const c = ring.length >= n * 2 ? ring.shift()! : document.createElement('canvas');
          c.width = w; c.height = h; c.getContext('2d')!.drawImage(canvas, 0, 0, w, h); ring.push(c);
          if (hit && left < 0) left = Math.round(after / gap);
          if (left >= 0 && left-- === 0) break;
        }
      }
    } finally { Rules.onSeen = was; stop(); Game.pilot = null; Game.rematch = false; }
    if (!hit) return `no ${want} found`;
    let sheet = document.getElementById('strip') as HTMLCanvasElement | null;
    if (!sheet) { sheet = document.createElement('canvas'); sheet.id = 'strip'; sheet.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;object-fit:contain;z-index:9;background:#111'; document.body.appendChild(sheet); }
    const shots = ring.slice(-n), cols = 4, rows = Math.ceil(shots.length / cols);
    sheet.width = cols * w; sheet.height = rows * h;
    const g = sheet.getContext('2d')!;
    shots.forEach((c, i) => g.drawImage(c, (i % cols) * w, Math.floor(i / cols) * h));
    return hit;
  },
  /** Step a few seconds as `run` does and note, every `every` s, where both are and what they do. */
  trace(seconds: number, every = 0.1, hero: 'plain' | 'mind' | 'idle' = 'plain', fresh = true): string[] {
    const h = Game.hero, r = Game.rival!, out: string[] = [];
    const plain = new Plain(h, r, 5), twin = new Mind(h, r, 0);
    Game.pilot = hero === 'plain' ? (o, dt, t) => plain.think(o, dt, t) : hero === 'mind' ? (o, dt, t) => twin.think(o, dt, t) : (o) => { o.x = o.z = 0; for (const k of ASKS) o.tap[k] = false; o.shoot = o.sprint = false; };
    (window as unknown as { hoops: { hold: boolean } }).hoops.hold = true; Game.quick = true; Sound.loud(0);
    Game.rematch = true;
    if (fresh || !Game.duel()) Game.match();
    const f = (n: number): string => n.toFixed(2);
    for (let i = 0, n = Math.round(seconds / STEP), k = Math.round(every / STEP); i < n; i++) {
      Game.frame(STEP);
      if (i % k === 0) out.push(`${f(Rules.time)} ${Match.phase}${Match.phase === 'check' ? ':' + Rules.step : ''} ball${Match.ball}${Match.clear ? ' CLEAR' : ''} | H ${f(h.pos.x)},${f(h.pos.z)} ${h.act}${h.has ? '*' : ''} | R ${f(r.pos.x)},${f(r.pos.z)} ${r.act}${r.has ? '*' : ''} I(${f(r.intent.x)},${f(r.intent.z)}) | B ${f(Ball.pos.x)},${f(Ball.pos.y)},${f(Ball.pos.z)} | ${Match.score}`);
    }
    Game.pilot = null; Game.quick = false; Game.rematch = false;
    return out;
  },
  /** Play. `games`: stop after so many games; `poss`: or so many possessions; `budget`: or so many ms of real time. */
  run(o: { games?: number; poss?: number; budget?: number; hero?: 'plain' | 'mind' | 'idle'; grit?: Partial<Grit>; heroGrit?: Partial<Grit>; preset?: keyof typeof GRITS; seed?: number; tune?: (m: Mind) => void } = {}) {
    const hoops = (window as unknown as { hoops: { hold: boolean } }).hoops;
    const hero = Game.hero, rival = Game.rival;
    if (!rival) return 'no rival on the court: open the page with ?rival=guard';
    const seed = o.seed ?? 1;
    hoops.hold = true; Game.quick = true; Sound.loud(0);
    const base = o.preset ? GRITS[o.preset] : GRIT;
    Game.mind = new Mind(rival, hero, 1, { ...base, ...o.grit }, 7000 + seed);
    Defence.edge.delete(hero);
    const kind = o.hero ?? 'plain';
    const plain = new Plain(hero, rival, 9000 + seed), twin = new Mind(hero, rival, 0, { ...GRIT, ...o.heroGrit }, 8000 + seed);
    o.tune?.(Game.mind); o.tune?.(twin);
    Game.pilot = kind === 'plain' ? (out, dt, t) => plain.think(out, dt, t) : kind === 'mind' ? (out, dt, t) => twin.think(out, dt, t)
      : (out) => { out.x = out.z = 0; out.sprint = out.shoot = false; for (const k of ASKS) out.tap[k] = false; };

    // ---- the counts
    const T: Tally = {}, add = (k: string, n = 1): void => { T[k] = (T[k] ?? 0) + n; };
    const shots: Shot[] = [], poss = [[], []] as { secs: number; pts: number; why: string }[][];
    const broke: string[] = [], games: { score: [number, number]; secs: number }[] = [];
    let open: Shot | null = null, won = 0, gameT = 0, lastProgress = 0, wonThisGame = 0;
    const wasSeen = Rules.onSeen;
    Rules.onSeen = (e: Seen) => {
      lastProgress = Rules.time;
      switch (e.k) {
        case 'shot': open = { side: e.side, d: e.d, contest: e.contest, kind: e.kind, three: e.three, made: false, gap: e.gap, front: e.front }; shots.push(open); break;
        case 'made': if (open && open.side === e.side) open.made = true; add(`pts${e.side}`, e.worth); break;
        case 'steal': add(`steal${e.side}`); break;
        case 'block': add(`block${e.side}`); break;
        case 'reach': add(`reachMiss${e.side}`); break;
        case 'rebound': add(e.off ? `oreb${e.side}` : `dreb${e.side}`); break;
        case 'poss': break;
        case 'end': poss[e.side].push({ secs: e.secs, pts: e.pts, why: e.why }); break;
      }
    };
    const stop = Match.listen((c: Called) => {
      add(`call.${c.what}`);
      if (c.what === 'live' || c.what === 'check') lastProgress = Rules.time;
      if (c.what === 'check' && Match.score[0] === 0 && Match.score[1] === 0) { gameT = 0; wonThisGame = 0; }
      if (c.what === 'won' && ++wonThisGame > 1) broke.push('a game won twice');
      if (c.what === 'won') {
        won++; games.push({ score: [...Match.score] as [number, number], secs: gameT });
        if (Match.score[c.side] < Match.to) broke.push(`won called for ${c.side} at ${Match.score}`);
      }
    });

    Game.rematch = true;
    Game.match();
    const t0 = performance.now(), budget = o.budget ?? 20000, ring: string[] = [];
    this.dump = [];
    let frames = 0, overlapT = 0, stillT = 0, lastX = rival.pos.x, lastZ = rival.pos.z;
    try {
      while (performance.now() - t0 < budget) {
        const before: [number, number] = [...Match.score] as [number, number];
        const inOver = Match.phase === 'over';
        Game.frame(STEP); frames++; gameT += STEP;
        if (frames % 6 === 0) { ring.push(`${Rules.time.toFixed(1)} ${Match.phase} b${Match.ball}${Match.clear ? 'C' : ''} H ${hero.pos.x.toFixed(2)},${hero.pos.z.toFixed(2)} ${hero.act}${hero.has ? '*' : ''} R ${rival.pos.x.toFixed(2)},${rival.pos.z.toFixed(2)} ${rival.act}${rival.has ? '*' : ''} B ${Ball.pos.x.toFixed(2)},${Ball.pos.y.toFixed(2)},${Ball.pos.z.toFixed(2)}`); if (ring.length > 40) ring.shift(); }
        if (broke.length && !this.dump.length) this.dump = [...ring];
        // ---- what must always hold
        const p = Ball.pos;
        if (!Number.isFinite(p.x + p.y + p.z) || Math.abs(p.x) > 9.3 || p.z < -3.3 || p.z > 16 || p.y < -0.2 || p.y > 11) { broke.push(`ball lost at ${p.x.toFixed(2)},${p.y.toFixed(2)},${p.z.toFixed(2)}`); Match.fresh = true; }
        for (const b of [hero, rival]) if (!Number.isFinite(b.pos.x + b.pos.z) || Math.abs(b.pos.x) > 8.7 || b.pos.z < -2.7 || b.pos.z > 15.5) broke.push(`body out of the hall ${b.pos.x},${b.pos.z}`);
        const ds = [0, 1].map((s) => Match.score[s] - before[s]);
        if (!(Match.score[0] === 0 && Match.score[1] === 0 && (before[0] || before[1]))) for (const s of [0, 1]) if (ds[s] !== 0 && ds[s] !== 2 && ds[s] !== 3) broke.push(`score jumped by ${ds[s]}`);
        if (ds[0] > 0 && ds[1] > 0) broke.push('both scored at once');
        void inOver;
        // bodies through each other, or the rival standing stuck in play
        const gap = Math.hypot(hero.pos.x - rival.pos.x, hero.pos.z - rival.pos.z);
        overlapT = gap < 0.5 && Math.abs(hero.pos.y - rival.pos.y) < 0.5 ? overlapT + STEP : 0;
        if (overlapT > 0.4) { broke.push(`bodies inside each other at ${hero.pos.x.toFixed(1)},${hero.pos.z.toFixed(1)}`); overlapT = -99; }
        const mv = Math.hypot(rival.pos.x - lastX, rival.pos.z - lastZ); lastX = rival.pos.x; lastZ = rival.pos.z;
        stillT = Match.phase === 'live' && mv < 0.002 && !rival.has && !hero.has ? stillT + STEP : 0;
        if (stillT > 5) { broke.push(`rival stood still 5 s at ${rival.pos.x.toFixed(1)},${rival.pos.z.toFixed(1)} (ball ${p.x.toFixed(1)},${p.y.toFixed(1)},${p.z.toFixed(1)})`); stillT = -99; }
        if (Rules.time - lastProgress > 30 && Match.phase !== 'over') { broke.push(`no progress for 30 s in phase ${Match.phase} (${Rules.step})`); lastProgress = Rules.time; Match.fresh = true; }
        if (o.games && won >= o.games) break;
        if (o.poss && poss[0].length + poss[1].length >= o.poss) break;
      }
    } finally {
      Rules.onSeen = wasSeen; stop();
      Game.pilot = null; Game.quick = false; hoops.hold = false; Game.rematch = false;
      Game.mind = new Mind(rival, hero, 1);
      Defence.edge.delete(hero);
    }

    // ---- the table
    const per = (s: Side) => {
      const P = poss[s], n = P.length, pts = P.reduce((a, b) => a + b.pts, 0), secs = P.reduce((a, b) => a + b.secs, 0);
      const mine = shots.filter((x) => x.side === s), mix: Tally = {}, rate: Record<string, string> = {}, crate: Record<string, string> = {};
      for (const x of mine) { const b = band(x.d, x.three); mix[b] = (mix[b] ?? 0) + 1; }
      for (const b of Object.keys(mix)) { const m = mine.filter((x) => band(x.d, x.three) === b); rate[b] = `${m.filter((x) => x.made).length}/${m.length}`; }
      for (const c of ['open', 'light', 'tight']) { const m = mine.filter((x) => cband(x.contest) === c && x.kind === 'jumper'); if (m.length) crate[c] = `${m.filter((x) => x.made).length}/${m.length}`; }
      const kinds: Tally = {}; for (const x of mine) kinds[x.kind] = (kinds[x.kind] ?? 0) + 1;
      const why: Tally = {}; for (const x of P) why[x.why] = (why[x.why] ?? 0) + 1;
      // where the defender was at rim shots: beaten (behind), beside, or in front
      const at: Tally = {}; for (const x of mine) if (x.kind !== 'jumper') { const w = x.front < -0.2 ? 'behind' : x.front < 0.5 ? 'beside' : 'front'; at[w] = (at[w] ?? 0) + 1; }
      const avgC = mine.length ? +(mine.reduce((a, x) => a + x.contest, 0) / mine.length).toFixed(2) : 0;
      return { poss: n, pts, ppp: n ? +(pts / n).toFixed(3) : 0, secsPerPoss: n ? +(secs / n).toFixed(2) : 0, shots: mine.length, kinds, mix, made: rate, jumperByContest: crate, ended: why, rimDefender: at, avgContest: avgC,
        steals: T[`steal${s}`] ?? 0, blocks: T[`block${s}`] ?? 0, reachMisses: T[`reachMiss${s}`] ?? 0, oreb: T[`oreb${s}`] ?? 0, dreb: T[`dreb${s}`] ?? 0 };
    };
    const calls: Tally = {}; for (const k in T) if (k.startsWith('call.')) calls[k.slice(5)] = T[k];
    const res = {
      hero: kind, frames, gameSeconds: +(frames * STEP).toFixed(1), realMs: Math.round(performance.now() - t0),
      games: games.length, heroWins: games.filter((g) => g.score[0] > g.score[1]).length,
      avgGameSecs: games.length ? +(games.reduce((a, g) => a + g.secs, 0) / games.length).toFixed(1) : 0,
      avgMargin: games.length ? +(games.reduce((a, g) => a + Math.abs(g.score[0] - g.score[1]), 0) / games.length).toFixed(2) : 0,
      scores: games.map((g) => g.score.join('-')).join(' '),
      sides: { hero: per(0), rival: per(1) }, calls, broke: broke.slice(0, 20), brokeCount: broke.length,
    };
    this.last = res;
    Match.start(Match.to);
    return res;
  },
};
