// What a level is. A level is a home court: a model built by its own script in tools/blender/levels (court.glb, and
// court.json beside it with the measurements), and a module here that says what its surfaces are, how its sky looks
// and what lights it. Everything the game needs to know about a place comes through these two types.
import type { Material, Object3D } from 'three';
import type { SkyLook } from '../engine/sky';

/** What a level's model says about itself: court.json, written by tools/blender/kit.py. */
export interface Dims {
  rim: { y: number; r: number; t: number };
  ball: number;
  board: { z: number; w: number; h: number; d: number; y0: number; square: [number, number, number] };
  court: { halfW: number; baseZ: number; halfZ: number; apronZ: number; keyW: number; ftZ: number; ftR: number; arcR: number; arcX: number };
  net: { rows: number; seg: number; len: number; r1: number };
  /** where a player may stand: x within +-x, z from z0 to z1 */
  walk: { x: number; z0: number; z1: number };
  /** what the ball bounces off (boxes: two corners; bars: two ends and a radius; each ends with what it is made of) and what players walk round */
  solid: {
    boxes: [number, number, number, number, number, number, string][];
    bars: [number, number, number, number, number, number, number, string][];
    posts: [number, number, number][];
    blocks: [number, number, number, number][];
  };
  /** named places the level's module wants (a lamp, say) */
  marks: Record<string, [number, number, number]>;
}

export interface Level {
  /** its folder under public/assets/levels, and its name in the ladder */
  id: string;
  /** what it is called */
  name: string;
  sky: SkyLook;
  /**
   * A material for every material name its model uses. A material may say, in its userData, `cast: false` (it throws
   * no shadow), `receive: false` (it catches none) or `shade: Material` (what it is drawn with into the shadow map).
   */
  dress(dims: Dims): Promise<Record<string, Material>>;
  /**
   * How the picture is finished here, where that differs from the game's own way: how open the lens stands, how much
   * of what glows spreads, how dark the corners go, and how much (and from how far past the focus, in metres) what is
   * far is softened.
   */
  grade?: { exposure?: number; bloom?: number; vignette?: number; soft?: number; reach?: number };
  /** how far down the eye looks when the level begins (rad; 0.34 when not given): less shows more of what is beyond the court */
  tilt?: number;
  /** What is not in the model: lamps, and anything else that only light can be. */
  extras?(dims: Dims): Object3D[];
  /** Anything of its own that moves. */
  frame?(dt: number, time: number): void;
}
