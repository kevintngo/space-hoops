// What is solid. The ball bounces off these, and the player is kept out of the larger ones. They are the simple
// shapes the model was built from (boxes, posts, one ring), set down from the same measurements.
import { Vector3 } from 'three';
import type { Dims } from '../levels/types';

/** what a thing sounds like when struck, and how it gives */
export type Stuff = 'floor' | 'board' | 'rim' | 'steel' | 'wall' | 'fence' | 'wood' | 'pad' | 'field';
const BOUNCE: Record<Stuff, [number, number]> = {
  //        how much speed comes back, how much it grips
  floor: [0.74, 0.55], board: [0.62, 0.35], rim: [0.56, 0.3], steel: [0.5, 0.3], wall: [0.6, 0.45], fence: [0.3, 0.5], wood: [0.5, 0.5], pad: [0.3, 0.6], field: [0.62, 0.2],
};
interface Box { lo: Vector3; hi: Vector3; stuff: Stuff }
interface Bar { a: Vector3; b: Vector3; r: number; stuff: Stuff }

export interface Touch { nx: number; ny: number; nz: number; depth: number; back: number; grip: number; stuff: Stuff }
const touch: Touch = { nx: 0, ny: 1, nz: 0, depth: 0, back: 0, grip: 0, stuff: 'floor' };

export const Solid = {
  boxes: [] as Box[],
  bars: [] as Bar[],
  rimY: 0, rimR: 0, rimT: 0,
  /** where the player may stand: x within +-this, z between these */
  walk: { x: 0, z0: 0, z1: 0 },
  /** round things the player walks round: x, z, radius */
  posts: [] as [number, number, number][],
  /** square things the player walks round: x0, z0, x1, z1 */
  blocks: [] as [number, number, number, number][],

  /** Take a level's solid things (they are listed in its court.json by the script that built it). */
  init(d: Dims): void {
    this.boxes = d.solid.boxes.map(([x0, y0, z0, x1, y1, z1, stuff]) => ({ lo: new Vector3(x0, y0, z0), hi: new Vector3(x1, y1, z1), stuff: stuff as Stuff }));
    this.bars = d.solid.bars.map(([ax, ay, az, bx, by, bz, r, stuff]) => ({ a: new Vector3(ax, ay, az), b: new Vector3(bx, by, bz), r, stuff: stuff as Stuff }));
    for (const s of [...this.boxes, ...this.bars]) if (!BOUNCE[s.stuff]) throw new Error(`the level has a solid made of something unknown: ${s.stuff}`);
    this.rimY = d.rim.y; this.rimR = d.rim.r + d.rim.t; this.rimT = d.rim.t;
    this.walk = { ...d.walk };
    this.posts = d.solid.posts; this.blocks = d.solid.blocks;
  },

  /**
   * Is a ball of radius `r` at `p` inside anything (the ground included)? Returns the deepest thing it is in: which
   * way is out, how far, and how that thing bounces. The answer is one object, reused: read it before asking again.
   */
  probe(p: Vector3, r: number): Touch | null {
    let deep = 0;
    const set = (nx: number, ny: number, nz: number, depth: number, stuff: Stuff): void => {
      if (depth <= deep) return;
      deep = depth; touch.nx = nx; touch.ny = ny; touch.nz = nz; touch.depth = depth; touch.stuff = stuff; touch.back = BOUNCE[stuff][0]; touch.grip = BOUNCE[stuff][1];
    };
    if (p.y < r) set(0, 1, 0, r - p.y, 'floor');
    for (const b of this.boxes) {
      const cx = p.x < b.lo.x ? b.lo.x : p.x > b.hi.x ? b.hi.x : p.x, cy = p.y < b.lo.y ? b.lo.y : p.y > b.hi.y ? b.hi.y : p.y, cz = p.z < b.lo.z ? b.lo.z : p.z > b.hi.z ? b.hi.z : p.z;
      const dx = p.x - cx, dy = p.y - cy, dz = p.z - cz, l2 = dx * dx + dy * dy + dz * dz;
      if (l2 >= r * r) continue;
      if (l2 > 1e-10) { const l = Math.sqrt(l2); set(dx / l, dy / l, dz / l, r - l, b.stuff); continue; }
      // its middle is inside the box: out by the nearest face
      const ex = Math.min(p.x - b.lo.x, b.hi.x - p.x), ey = Math.min(p.y - b.lo.y, b.hi.y - p.y), ez = Math.min(p.z - b.lo.z, b.hi.z - p.z);
      if (ex <= ey && ex <= ez) set(p.x - b.lo.x < b.hi.x - p.x ? -1 : 1, 0, 0, ex + r, b.stuff);
      else if (ey <= ez) set(0, p.y - b.lo.y < b.hi.y - p.y ? -1 : 1, 0, ey + r, b.stuff);
      else set(0, 0, p.z - b.lo.z < b.hi.z - p.z ? -1 : 1, ez + r, b.stuff);
    }
    for (const c of this.bars) {
      const ex = c.b.x - c.a.x, ey = c.b.y - c.a.y, ez = c.b.z - c.a.z;
      let t = ((p.x - c.a.x) * ex + (p.y - c.a.y) * ey + (p.z - c.a.z) * ez) / (ex * ex + ey * ey + ez * ez);
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = p.x - (c.a.x + ex * t), dy = p.y - (c.a.y + ey * t), dz = p.z - (c.a.z + ez * t), l = Math.hypot(dx, dy, dz);
      if (l < r + c.r && l > 1e-6) set(dx / l, dy / l, dz / l, r + c.r - l, c.stuff);
    }
    // the rim: a ring of bar round the point under which the net hangs
    const h = Math.hypot(p.x, p.z);
    if (h > 1e-5 && Math.abs(p.y - this.rimY) < r + this.rimT) {
      const k = this.rimR / h, dx = p.x - p.x * k, dy = p.y - this.rimY, dz = p.z - p.z * k, l = Math.hypot(dx, dy, dz);
      if (l < r + this.rimT && l > 1e-6) set(dx / l, dy / l, dz / l, r + this.rimT - l, 'rim');
    }
    return deep > 0 ? touch : null;
  },

  /** Keep someone of radius `r` standing at (x, z) out of what is solid at ground level: writes back to `p`. */
  keepOut(p: Vector3, r: number): void {
    const w = this.walk;
    p.x = Math.max(-w.x, Math.min(w.x, p.x)); p.z = Math.max(w.z0, Math.min(w.z1, p.z));
    for (const [x, z, rad] of this.posts) {
      const dx = p.x - x, dz = p.z - z, l = Math.hypot(dx, dz), need = rad + r * 0.4;
      if (l < need && l > 1e-5) { p.x = x + (dx / l) * need; p.z = z + (dz / l) * need; }
    }
    for (const [x0, z0, x1, z1] of this.blocks) {
      if (p.x <= x0 - r || p.x >= x1 + r || p.z <= z0 - r || p.z >= z1 + r) continue;
      const a = p.x - (x0 - r), b = x1 + r - p.x, c = p.z - (z0 - r), e = z1 + r - p.z, m = Math.min(a, b, c, e);
      if (m === a) p.x = x0 - r; else if (m === b) p.x = x1 + r; else if (m === c) p.z = z0 - r; else p.z = z1 + r;
    }
  },
};
