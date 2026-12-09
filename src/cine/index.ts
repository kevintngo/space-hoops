// The cut scenes: a short one as play begins (the hall, the rival at work, the player and his ball) and a shorter one
// when the player challenges (the step up, Rook's visor, the face-off). They are the game's to call
// (Game.cuts.intro / .challenge, awaited); each resolves once it has run out, or been skipped, or could not go on.
//
// The camera is taken the way the title's is (ui/cinema.ts): through Post.before, after the game's own eye has been
// placed for the frame, so that eye's pose is always known and a scene can settle onto it exactly. The scene's clock is
// the game's (hoops.run(t) steps it; a pause stops it). Whatever the post chain was set to is put back as it ends.
//
//   Hold Space (or the Skip chip, held, on touch) about half a second to skip; a tap does nothing.
//   ?cine=off   no cut scenes        ?cine=intro / ?cine=challenge   one, again and again, for review
//   hoops.Cine.play('intro' | 'challenge')
import { Quaternion, Vector3 } from 'three';
import { Look } from '../engine/look';
import { GRADE, Post, camera } from '../engine/post';
import { Game } from '../game/game';
import type { Baller } from '../play/baller';
import { Sound } from '../core/sound';
import { Free } from '../game/free';
import { Cinema } from '../ui/cinema';
import { UI } from '../ui/state';
import { alongV, along, clamp01, fovToTan, lensTan, smooth, smoother, tanToFov, timing, wander } from './lens';
import { FACE, challenge, intro, type Ctx, type Key, type Scene } from './scenes';
import { Screen, type Look as Over } from './screen';

export type Kind = 'intro' | 'challenge';
/** the parts of the game this leans on that are being written alongside it (each is used only if it is there) */
type Flow = {
  cuts?: { intro: () => Promise<void>; challenge: () => Promise<void> };
  stand?: (who: 0 | 1, x: number, z: number, faceX: number, faceZ: number) => void;
  rehearse?: (kind: 'dunk' | 'layup' | 'jumper' | 'freethrow') => number;
};
const G = Game as unknown as Flow;

const ask = new URLSearchParams(location.search).get('cine');
/** how long Space (or the chip) is held to skip (ms) */
const HOLD = 500;
/** the vignette while a scene runs (the level's own comes back after) */
const VIGNETTE = 0.46;

interface Run {
  kind: Kind; scene: Scene; starts: number[]; total: number; calm: boolean;
  t: number; gt: number; shot: number; ctx: Ctx; cued: number;
  /** real time (ms): the scene's clock last moved */
  moved: number;
  holdAt: number | null;
  post: { exposure: number; vignette: number; soft: number; focus: [number, number]; focusBy: number };
  done: () => void;
}
let run: Run | null = null, guard = 0, dog = 0, raf = 0, look: Over = { bars: 0, veil: 0, name: 0, prompt: 0, hold: 0 };
/** the game's camera, as its eye placed it this frame (before a scene moves it) */
const eye = { p: new Vector3(), q: new Quaternion(), fov: 42, focus: 9, ok: false };
const _f = new Vector3(), _w = new Vector3(), _q = new Quaternion();

const devHold = (): boolean => !!(globalThis as unknown as { hoops?: { hold?: boolean } }).hoops?.hold;
const quiet = (): boolean => !!(globalThis as unknown as { hoops?: { view?: unknown } }).hoops?.view;

/** Stand a player (the game's own way when it has one; else put straight there, facing the point given). */
function stand(who: 0 | 1, x: number, z: number, fx: number, fz: number): void {
  if (G.stand) { G.stand(who, x, z, fx, fz); return; }
  const b: Baller | null = who === 0 ? Game.hero : Game.rival;
  b?.put(x, z, false, Math.atan2(fx - x, fz - z));
}

function snapPose(): { p: Vector3; a: Vector3; tv: number } {
  camera.getWorldDirection(_f);
  return { p: camera.position.clone(), a: camera.position.clone().addScaledVector(_f, 12), tv: fovToTan(camera.fov) };
}

export const Cine = {
  /** a scene is running */
  get on(): boolean { return run !== null; },
  get kind(): Kind | null { return run?.kind ?? null; },
  /** (for review) what Rook's rehearsal said: seconds until his ball reached the rim */
  drop: 0,

  init(dev?: Record<string, unknown>): void {
    Screen.init();
    Screen.onPress = (down) => this.press(down);
    // (the scene's camera is set before what follows in the chain: the level draws its mirrors from the camera there,
    // so they must see the scene's. The title's camera, the next in the chain, stands aside while a scene runs.)
    const prev = Post.before;
    Post.before = () => { this.aim(); prev?.(); };
    // Space held: skip (a fresh press, while a scene runs and no menu is up)
    window.addEventListener('keydown', (e) => {
      if (!run || e.code !== 'Space') return;
      e.preventDefault(); e.stopImmediatePropagation();
      if (!e.repeat) this.press(true);
    }, true);
    window.addEventListener('keyup', (e) => { if (run && e.code === 'Space') this.press(false); }, true);
    if (G.cuts && ask !== 'off') {
      // (the opening scene is not part of play any more, by the owner's wish: PLAY goes straight to free play on the
      // title's own short glide, src/ui/cinema.ts. It stays here for ?cine=intro and hoops.Cine.play('intro').)
      G.cuts.challenge = () => this.play('challenge');
    }
    if (dev) dev.Cine = this;
    // (for review: one scene, again and again, once play has begun)
    if (ask === 'intro' || ask === 'challenge') {
      const again = (): void => { if (!UI.started || run) { window.setTimeout(again, 400); return; } void this.play(ask).then(() => window.setTimeout(again, 1500)); };
      window.setTimeout(again, 400);
    }
  },

  /** Run a scene; resolves when it is over (run out, skipped, or unable to go on). */
  play(kind: Kind): Promise<void> {
    if (run) this.finish();
    if (ask === 'off' || !Game.hero) return Promise.resolve();
    return new Promise<void>((done) => {
      try { this.begin(kind, done); } catch (e) { console.error('(cut scene could not start)', e); this.finish(); done(); }
    });
  },

  begin(kind: Kind, done: () => void): void {
    const calm = UI.calm;
    const start = snapPose();
    // the title's own hand-over is not wanted: the scene takes the camera from where the title left it
    Cinema.done();
    let scene: Scene;
    if (kind === 'intro') {
      scene = intro(calm, () => { try { return (this.drop = G.rehearse ? G.rehearse('freethrow') : -1); } catch (e) { console.error(e); return -1; } });
    } else {
      const [hx, hz] = FACE.hero, [rx, rz] = FACE.rival;
      stand(0, hx, hz, rx, rz); stand(1, rx, rz, hx, hz);
      // the player keeps his ball through it (the game puts the balls away again as it sets up the check), and
      // Rook's guard, which the face-off raises, is put back as it was
      if (Game.stage === 'challenge' && !Game.hero.has) Free.hand();
      guard = Game.rival?.guard ?? 0;
      scene = challenge(calm);
    }
    const starts: number[] = [];
    let total = 0;
    for (const s of scene.shots) { starts.push(total); total += s.len; }
    const g = GRADE;
    const ctx: Ctx = {
      hero: Game.hero, rival: Game.rival,
      start, game: { p: new Vector3(), a: new Vector3(), tv: fovToTan(42) },
      reach: g.uFocus.value.y, soft: g.uSoft.value,
      lens: (mm) => lensTan(mm, camera.aspect),
    };
    run = {
      kind, scene, starts, total, calm, t: 0, gt: Game.time, shot: -1, cued: 0, ctx, moved: performance.now(), holdAt: null,
      post: { exposure: g.uExposure.value, vignette: g.uVignette.value, soft: g.uSoft.value, focus: [g.uFocus.value.x, g.uFocus.value.y], focusBy: Look.focusBy },
      done,
    };
    eye.ok = false;
    Screen.show(true);
    // (the scenes' own music and stings, if the sound has them)
    try { (Sound as unknown as { cine?: (k: Kind) => void }).cine?.(kind); } catch (e) { console.error(e); }
    look = { bars: 0, veil: 0, name: 0, prompt: 0, hold: 0 };
    Screen.set(look);
    // never left without control: frames stopping (a hidden page) or the scene's clock standing still past a second
    // (and no menu up) ends it
    window.clearInterval(dog);
    dog = window.setInterval(() => {
      // (the hold is followed here too, for a page whose frames have stopped)
      if (!run || this.held() || devHold()) return;
      if (document.hidden || (!UI.paused && performance.now() - run.moved > 800)) this.finish();
    }, 100);
    const tick = (): void => {
      if (!run || this.held()) return;
      raf = requestAnimationFrame(tick);
    };
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(tick);
  },

  /** Follow a hold of Space (or the chip): its fill, and the skip once it is long enough. True if it skipped. */
  held(): boolean {
    const r = run;
    if (!r || r.holdAt === null) return false;
    if (UI.paused) { r.holdAt = null; look.hold = 0; Screen.set(look); return false; }
    const k = (performance.now() - r.holdAt) / HOLD;
    if (k >= 1) { this.finish(); return true; }
    look.hold = k; Screen.set(look);
    return false;
  },

  /** Space or the chip, down or up. */
  press(down: boolean): void {
    if (!run) return;
    if (down && !UI.paused) { if (run.holdAt === null) run.holdAt = performance.now(); }
    else if (!down) { run.holdAt = null; look.hold = 0; Screen.set(look); }
  },

  /** Skip, or end: the camera is the game's, the post chain as it was, the bars gone, and the scene's promise kept. */
  finish(): void {
    const r = run;
    if (!r) return;
    run = null;
    window.clearInterval(dog); cancelAnimationFrame(raf);
    const g = GRADE;
    g.uExposure.value = r.post.exposure; g.uVignette.value = r.post.vignette; g.uSoft.value = r.post.soft;
    g.uFocus.value.set(r.post.focus[0], r.post.focus[1]);
    Look.focusBy = r.post.focusBy;
    if (eye.ok) {
      camera.position.copy(eye.p); camera.quaternion.copy(eye.q); camera.fov = eye.fov; camera.updateProjectionMatrix();
      g.uFocus.value.x = eye.focus;
    }
    Screen.show(false);
    if (r.kind === 'challenge' && Game.rival) Game.rival.guard = guard;
    try { (Sound as unknown as { cineStop?: () => void }).cineStop?.(); } catch (e) { console.error(e); }
    try { r.done(); } catch (e) { console.error(e); }
  },

  /** Set the camera for this picture (called through Post.before, after the game's eye has been placed). */
  aim(): void {
    const r = run;
    if (!r || quiet()) return;
    try {
      // the game's camera this frame
      eye.p.copy(camera.position); eye.q.copy(camera.quaternion); eye.fov = camera.fov; eye.focus = GRADE.uFocus.value.x; eye.ok = true;
      const c = r.ctx;
      camera.getWorldDirection(_f);
      c.game.p.copy(eye.p);
      c.game.a.copy(eye.p).addScaledVector(_f, Math.max(4, eye.p.distanceTo(c.hero.pos) ));
      c.game.tv = fovToTan(eye.fov); c.game.focus = eye.focus;
      // the scene's clock: the game's
      const dt = Game.time - r.gt;
      r.gt = Game.time;
      if (dt > 0) { r.t += dt; r.moved = performance.now(); }
      if (r.t >= r.total) { this.finish(); return; }
      const cues = r.scene.cues ?? [];
      while (r.cued < cues.length && cues[r.cued].t <= r.t) cues[r.cued++].go();
      let i = r.scene.shots.length - 1;
      while (i > 0 && r.t < r.starts[i]) i--;
      const shot = r.scene.shots[i];
      if (i !== r.shot) { r.shot = i; shot.enter?.(c); }
      const u = clamp01((r.t - r.starts[i]) / shot.len), e = timing(u, shot.v0, shot.v1);
      shot.during?.(c, u);
      const keys: Key[] = shot.keys(c), s = e * (keys.length - 1);
      const last = i === r.scene.shots.length - 1, lands = last && r.scene.lands;
      alongV(keys.map((k) => k.p), s, camera.position);
      const a = alongV(keys.map((k) => k.a), s, _w.set(0, 0, 0)).clone();
      camera.up.set(0, 1, 0);
      camera.lookAt(a);
      // held by hand: less as it lands on the game's camera
      const amp = shot.hand * (lands ? 1 - smooth(u * 1.4) : 1);
      if (amp > 0) {
        wander(r.t * 1.0 + i * 7.3, _w);
        camera.rotateY(_w.x * amp); camera.rotateX(_w.y * amp * 0.8);
      }
      const roll = along(keys.map((k) => k.roll), s) + (amp > 0 ? _w.z * amp * 0.5 : 0);
      if (roll) camera.rotateZ(roll);
      if (lands) camera.quaternion.slerp(_q.copy(eye.q), smoother((u - 0.55) / 0.45));
      const tv = Math.exp(along(keys.map((k) => Math.log(k.tv)), s));
      camera.fov = tanToFov(tv); camera.updateProjectionMatrix();
      // the lens's focus and how soon past it things soften
      GRADE.uFocus.value.set(Math.max(0.5, along(keys.map((k) => k.focus), s)), Math.max(1, along(keys.map((k) => k.reach), s)));
      GRADE.uSoft.value = clamp01(along(keys.map((k) => k.soft), s));
      // the bars, the veil, the name, the prompt
      const t = r.t, left = r.total - t;
      const bars = smooth(t / (r.calm ? 0.6 : 0.45)) * smooth(left / (r.scene.lands ? 0.9 : 0.3));
      const inT = r.t - r.starts[i], outT = shot.len - inT;
      const veil = Math.max(shot.fadeIn ? 1 - smooth(inT / shot.fadeIn) : 0, shot.fadeOut ? 1 - smooth(outT / shot.fadeOut) : 0);
      look.bars = bars; look.veil = veil;
      look.name = shot.plate ? shot.plate(u) * smooth(outT / 0.12) : 0;
      look.prompt = UI.paused ? 0 : Math.min(smooth((t - 0.2) / 0.3), smooth(left / 0.35));
      Screen.set(look);
      GRADE.uVignette.value = r.post.vignette + (VIGNETTE - r.post.vignette) * bars;
      // (the frame's own darkening away from the play is the game's: a composed frame has its subject elsewhere)
      Look.focusBy = r.post.focusBy * (1 - bars);
      if (r.t >= r.total - 1e-4 && lands) this.finish();
    } catch (e) {
      console.error('(cut scene stopped)', e);
      this.finish();
    }
  },
};
