import { Vector3 } from 'three';
import { UI } from '../ui/state';

export const Look = {
  bloom: true,
  recede: true,
  focus: true,
  sharp: true,
  rim: true,
  contact: true,
  frame: true,
  push: true,
  life: true,
  score: true,
  motes: true,
  hoop: true,
  streak: true,
  halos: true,
  grade: false,
  shine: true,

  bloomAt: 1.1, bloomKnee: 0.6, bloomGain: 0.2,
  recedeBy: 0.8, recedeFall: 1.2,
  focusBy: 0.16,
  sharpBy: 0.32,
  lifeBy: 1,
  motesBy: 1,
  hoopLight: 4.2, hoopReach: 4.5,
  streakFor: 0.045, streakFrom: 7.5, streakFull: 11, streakBy: 0.55,
  halosSize: 0.75, halosBy: 0.45,
  toe: 1.45, middle: 0.34, cool: 0.65, warm: 0.55,
  shineBy: 1,

  lo: new Vector3(-8.9, -1, -3), hi: new Vector3(8.9, 4.6, 15.6), outZ: -8.3,
  at: new Vector3(0, 1, 6), atOn: false,
  balls: [] as { pos: Vector3; r: number; held: boolean }[],
};

export function calm(): boolean {
  return UI.calm;
}

export const LOOK_U = {
  life: { value: 1 },
  hoop: { value: 1 },
  still: { value: 0 },
  shaft: { value: 1 },
  halo: { value: new Vector3(1, 1, 0) },
};
