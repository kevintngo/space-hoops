// The shot's timing, as numbers: how full it is as E is held, where the mark to let go on lies, whether the shot is held,
// how fast it fills, and how each release went. The player reads it on the gauge drawn beside him (ui/shot.ts); nothing of
// it is drawn in the world. (There was once a ring on the ground at his feet; it has gone: the gauge is the meter.)
import type { Vector3 } from 'three';
import { Sound } from '../core/sound';

export const Meter = {
  asked: false,
  /** how full it was when last shown, its mark (lo..hi) and the middle of the mark (to tell an early release from a late one) */
  fill: 0, mid: 0.9, lo: 0.85, hi: 0.97,
  /** the shot was being held at the last frame (for the gauge, ui/shot.ts), and how fast the fill rises (a second's worth) */
  held: false, rate: 1.35, was: -1,
  /** told at each release of a timed shot: how it was timed, and whether it came before the middle of the mark */
  onRelease: (_kind: 'perfect' | 'near' | 'off', _early: boolean): void => {},

  /** (nothing to make: kept so the game's boot need not change) */
  init(): void {},
  /** Called every frame the shot is being held: how full it is, and where its mark lies. */
  show(fill: number, lo: number, hi: number): void {
    this.asked = true;
    this.fill = fill; this.mid = (lo + hi) / 2; this.lo = lo; this.hi = hi;
    Sound.charge(fill);
  },
  /** The release, and how it was timed. */
  flash(kind: 'perfect' | 'near' | 'off'): void { Sound.release(kind); this.onRelease(kind, this.fill < this.mid); },

  frame(dt: number, _at?: Vector3, _yaw?: number): void {
    // how fast it fills, as measured (so a release can be told in milliseconds whatever the shot's own timing is)
    if (this.asked && this.was >= 0 && dt > 0 && this.fill > this.was) this.rate += ((this.fill - this.was) / dt - this.rate) * 0.5;
    this.was = this.asked ? this.fill : -1;
    this.held = this.asked;
    this.asked = false;
  },
};
