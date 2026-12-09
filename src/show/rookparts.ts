// Rook's armour taken apart and put back, for the presentation. His plates are one skinned mesh, each piece held whole
// by one bone (tools/blender/armor.py), so a piece is moved off him by moving its points out, as he rests, along a way
// of its own: it still goes with its bone. What was there is kept and put back exactly.
import type { SkinnedMesh } from 'three';
import { ss } from '../core/math';

type V3 = [number, number, number];
/** how far each left-side piece (and the helmet) comes off him (m, his frame: x his left, y up, z forward); the right
 *  side's twin goes the mirror of it */
const OUT: Record<string, V3> = { head: [0, 0.24, 0.03], armL: [0.15, 0.07, 0], foreL: [0.15, -0.03, 0.05], shinL: [0.08, 0, 0.14], footL: [0.06, 0, 0.15] };
/** the trunk's two pieces, told apart by how far back a point is: the collar's back edge is at -0.113, the pack's front at -0.12 */
const COLLAR: V3 = [0, 0.08, 0.15], PACK: V3 = [0, 0.03, -0.2], BACK = -0.116;
/** seconds to come apart, or back together */
const TIME = 0.9;

export class Apart {
  /** 1: apart, 0: worn */
  want = 0;
  private t = 0; private shown = 0;
  private mesh: SkinnedMesh | null = null;
  private from: Float32Array | null = null; private way: Float32Array | null = null;

  /** The armour to work on (a figure's `armor`). */
  bind(mesh: SkinnedMesh | null): void {
    if (mesh === this.mesh) return;
    this.reset();
    this.mesh = mesh; this.from = this.way = null;
    if (!mesh) return;
    const g = mesh.geometry, pos = g.attributes.position, si = g.attributes.skinIndex, bones = mesh.skeleton.bones, n = pos.count;
    const from = new Float32Array(n * 3), way = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      from[i * 3] = x; from[i * 3 + 1] = y; from[i * 3 + 2] = z;
      const name = bones[si.getX(i)]?.name ?? '', s = name.endsWith('R') ? -1 : 1;
      const o = name === 'torso' ? (z < BACK ? PACK : COLLAR) : OUT[s < 0 ? name.slice(0, -1) + 'L' : name];
      if (o) { way[i * 3] = o[0] * s; way[i * 3 + 1] = o[1]; way[i * 3 + 2] = o[2]; }
    }
    this.from = from; this.way = way;
  }

  frame(dt: number): void {
    const d = this.want - this.t, step = dt / TIME;
    this.t = Math.abs(d) <= step ? this.want : this.t + Math.sign(d) * step;
    this.put(ss(this.t));
  }

  /** Back on him at once, every point as it was. */
  reset(): void { this.want = 0; this.t = 0; this.put(0); }

  private put(k: number): void {
    const m = this.mesh, from = this.from, way = this.way;
    if (!m || !from || !way || k === this.shown) return;
    this.shown = k;
    const pos = m.geometry.attributes.position;
    for (let i = 0, n = pos.count; i < n; i++) pos.setXYZ(i, from[i * 3] + way[i * 3] * k, from[i * 3 + 1] + way[i * 3 + 1] * k, from[i * 3 + 2] + way[i * 3 + 2] * k);
    pos.needsUpdate = true;
  }
}
