import { Sound } from '../core/sound';

export const Meter = {
  asked: false,
  fill: 0, mid: 0.9, lo: 0.85, hi: 0.97,
  held: false, rate: 1.35, was: -1,
  onRelease: (_kind: 'perfect' | 'near' | 'off', _early: boolean): void => {},

  show(fill: number, lo: number, hi: number): void {
    this.asked = true;
    this.fill = fill; this.mid = (lo + hi) / 2; this.lo = lo; this.hi = hi;
    Sound.charge(fill);
  },
  flash(kind: 'perfect' | 'near' | 'off'): void { Sound.release(kind); this.onRelease(kind, this.fill < this.mid); },

  frame(dt: number): void {
    if (this.asked && this.was >= 0 && dt > 0 && this.fill > this.was) this.rate += ((this.fill - this.was) / dt - this.rate) * 0.5;
    this.was = this.asked ? this.fill : -1;
    this.held = this.asked;
    this.asked = false;
  },
};
