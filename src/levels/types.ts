import type { Material, Object3D, Vector3 } from 'three';
import type { SkyLook } from '../engine/sky';

export interface Dims {
  rim: { y: number; r: number; t: number };
  ball: number;
  board: { z: number; w: number; h: number; d: number; y0: number; square: [number, number, number, number?]; neck?: number };
  court: { halfW: number; baseZ: number; halfZ: number; apronZ: number; keyW: number; ftZ: number; ftR: number; arcR: number; arcX: number };
  net: { len: number; r1: number; rows: number; cols?: number; r0?: number; y0?: number };
  walk: { x: number; z0: number; z1: number };
  solid: {
    boxes: [number, number, number, number, number, number, string][];
    bars: [number, number, number, number, number, number, number, string][];
    posts: [number, number, number][];
    blocks: [number, number, number, number][];
  };
  marks: Record<string, [number, number, number]>;
}

export interface Level {
  id: string;
  name: string;
  sky: SkyLook;
  dress(dims: Dims): Promise<Record<string, Material>>;
  grade?: { exposure?: number; bloom?: number; vignette?: number; soft?: number; reach?: number };
  tilt?: number;
  extras?(dims: Dims, model: Object3D): Object3D[];
  frame?(dt: number, time: number): void;
  draw?(): void;
  struck?(stuff: string, hard: number, at: Vector3): void;
  made?(clean: boolean): void;
}
