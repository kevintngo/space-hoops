import { BufferAttribute, BufferGeometry, Color, DynamicDrawUsage, InstancedMesh, type Material, type Matrix4, type Vector3 } from 'three';
import { LITE } from '../core/device';
import type { Dims } from '../levels/types';

const STEP = 1 / 240, ROUNDS = 6;
const G = 13.5;
const PITCH = 0.034, WIRE = 0.0043, HALF = 0.0088;
export const NET = { keep: 0.22, skin: 0.013, grip: 0.3, give: 0.05, least: 0.6, pop: 0.5 };

function link(): BufferGeometry {
  const ends = LITE ? 3 : 5, sides = LITE ? 4 : 6;
  const a = PITCH / 2 + WIRE * 1.6 - HALF;
  const path: [number, number, number, number][] = [];
  for (let e = 0; e < 2; e++) {
    for (let i = 0; i <= ends; i++) {
      const t = -Math.PI / 2 + (Math.PI * i) / ends + e * Math.PI, c = Math.cos(t), s = Math.sin(t);
      path.push([(e ? -a : a) + HALF * c, HALF * s, c, s]);
    }
  }
  const n = path.length, pos = new Float32Array(n * sides * 3), nor = new Float32Array(n * sides * 3), idx: number[] = [];
  for (let i = 0; i < n; i++) {
    const [x, y, ox, oy] = path[i];
    for (let k = 0; k < sides; k++) {
      const f = (2 * Math.PI * k) / sides, c = Math.cos(f), s = Math.sin(f), o = (i * sides + k) * 3;
      nor[o] = ox * c; nor[o + 1] = oy * c; nor[o + 2] = s;
      pos[o] = x + nor[o] * WIRE; pos[o + 1] = y + nor[o + 1] * WIRE; pos[o + 2] = s * WIRE;
      const i2 = (i + 1) % n, k2 = (k + 1) % sides;
      idx.push(i * sides + k, i2 * sides + k, i2 * sides + k2, i * sides + k, i2 * sides + k2, i * sides + k2);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(pos, 3));
  g.setAttribute('normal', new BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

export class Chain {
  readonly mesh: InstancedMesh;
  readonly cols: number; readonly rows: number;
  readonly at: Float32Array; readonly was: Float32Array;
  private readonly hook: Float32Array; private readonly hookNow: Float32Array; private readonly hookWas: Float32Array;
  private readonly ring: Float32Array;
  private readonly ends: Uint16Array; private readonly long: Float32Array; private readonly links: Uint8Array;
  private readonly near: Int16Array;
  private readonly touched: Uint8Array;
  private readonly boardZ: number;
  private readonly ball = new Float32Array(6);
  private left = 0; private fresh = true;
  stir = 0; private quiet = 0;

  constructor(d: Dims, steel: Material) {
    const net = d.net, cols = net.cols ?? 12, rows = net.cols ? net.rows : 7;
    const r0 = net.r0 ?? d.rim.r + d.rim.t - 0.014, y0 = net.y0 ?? d.rim.y - d.rim.t - 0.034, r1 = net.r1, len = net.len;
    this.cols = cols; this.rows = rows; this.boardZ = d.board.z + 0.016;
    const n = cols * (rows + 1);
    this.at = new Float32Array(n * 3); this.was = new Float32Array(n * 3); this.touched = new Uint8Array(n);
    this.hook = new Float32Array(cols * 3); this.hookNow = new Float32Array(cols * 3); this.hookWas = new Float32Array(cols * 3);
    this.ring = new Float32Array(rows + 1);
    const rest = new Float32Array(n * 3);
    for (let j = 0; j <= rows; j++) {
      const t = j / rows, r = r1 + (r0 - r1) * Math.pow(1 - t, 1.7), y = y0 - len * t;
      this.ring[j] = r;
      for (let i = 0; i < cols; i++) {
        const a = ((i + 0.5 * (j % 2)) * 2 * Math.PI) / cols, o = (j * cols + i) * 3;
        rest[o] = r * Math.sin(a); rest[o + 1] = y; rest[o + 2] = r * Math.cos(a);
      }
    }
    for (let i = 0; i < cols; i++) { this.hook[i * 3] = rest[i * 3]; this.hook[i * 3 + 1] = rest[i * 3 + 1] - d.rim.y; this.hook[i * 3 + 2] = rest[i * 3 + 2] - d.board.z; }
    this.at.set(rest); this.was.set(rest);

    const ends: number[] = [], long: number[] = [], near = new Int16Array(n * 4).fill(-1);
    const span = (a: number, b: number): number => Math.hypot(rest[a * 3] - rest[b * 3], rest[a * 3 + 1] - rest[b * 3 + 1], rest[a * 3 + 2] - rest[b * 3 + 2]);
    for (let j = 0; j < rows; j++) {
      for (let i = 0; i < cols; i++) {
        const a = j * cols + i, b1 = (j + 1) * cols + i, b2 = (j + 1) * cols + ((i + (j % 2 ? 1 : cols - 1)) % cols);
        for (const b of [b1, b2]) { ends.push(a, b); long.push(span(a, b)); }
        near[a * 4 + 2] = b1; near[a * 4 + 3] = b2;
        near[b1 * 4 + (near[b1 * 4] < 0 ? 0 : 1)] = a; near[b2 * 4 + (near[b2 * 4] < 0 ? 0 : 1)] = a;
      }
    }
    const mouth = Math.max(r1, d.ball + NET.skin + 0.02);
    for (let i = 0; i < cols; i++) { ends.push(rows * cols + i, rows * cols + ((i + 1) % cols)); long.push(2 * mouth * Math.sin(Math.PI / cols)); }
    this.ends = Uint16Array.from(ends); this.long = Float32Array.from(long); this.near = near;
    this.links = Uint8Array.from(long, (l) => Math.max(1, Math.round(l / PITCH) - 1));
    let count = n;
    for (const k of this.links) count += k;

    this.mesh = new InstancedMesh(link(), steel, count);
    this.mesh.name = 'net';
    this.mesh.instanceMatrix.setUsage(DynamicDrawUsage);
    this.mesh.frustumCulled = false;
    this.mesh.castShadow = true; this.mesh.receiveShadow = true;
    const tone = new Color();
    for (let i = 0; i < count; i++) {
      const v = 0.72 + 0.28 * Math.random(), rust = Math.random() < 0.14 ? 0.25 + 0.5 * Math.random() : 0;
      this.mesh.setColorAt(i, tone.setRGB(v * (1 - 0.25 * rust), v * (1 - 0.52 * rust), v * (1 - 0.72 * rust)));
    }
  }

  kick(x: number, y: number, z: number): void {
    const { cols, rows, was } = this;
    for (let j = 1; j <= rows; j++) {
      const k = (j / rows) ** 2 * STEP;
      for (let i = 0; i < cols; i++) { const o = (j * cols + i) * 3; was[o] -= x * k; was[o + 1] -= y * k; was[o + 2] -= z * k; }
    }
    this.quiet = 0;
  }

  flare(up: number, out: number): void {
    const { cols, rows, at, was } = this;
    for (let j = 1; j <= rows; j++) {
      const k = (j / rows) ** 2.2 * STEP;
      let mx = 0, mz = 0;
      for (let i = 0; i < cols; i++) { const o = (j * cols + i) * 3; mx += at[o]; mz += at[o + 2]; }
      mx /= cols; mz /= cols;
      for (let i = 0; i < cols; i++) {
        const o = (j * cols + i) * 3, dx = at[o] - mx, dz = at[o + 2] - mz, l = Math.hypot(dx, dz) || 1, some = 0.75 + 0.5 * Math.random();
        was[o] -= (dx / l) * out * k * some; was[o + 1] -= up * k * some; was[o + 2] -= (dz / l) * out * k * some;
      }
    }
    this.quiet = 0;
  }

  frame(dt: number, hoop: Matrix4, ball: Vector3, r: number): void {
    const { cols, hook, hookNow, hookWas, at, was } = this, m = hoop.elements, b = this.ball;
    let moved = 0;
    for (let i = 0; i < cols; i++) {
      const o = i * 3, x = hook[o], y = hook[o + 1], z = hook[o + 2];
      hookWas[o] = hookNow[o]; hookWas[o + 1] = hookNow[o + 1]; hookWas[o + 2] = hookNow[o + 2];
      hookNow[o] = m[0] * x + m[4] * y + m[8] * z + m[12]; hookNow[o + 1] = m[1] * x + m[5] * y + m[9] * z + m[13]; hookNow[o + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      moved = Math.max(moved, Math.abs(hookNow[o + 1] - hookWas[o + 1]) + Math.abs(hookNow[o] - hookWas[o]));
    }
    b[0] = b[3]; b[1] = b[4]; b[2] = b[5]; b[3] = ball.x; b[4] = ball.y; b[5] = ball.z;
    if (this.fresh) {
      this.fresh = false;
      hookWas.set(hookNow); b[0] = b[3]; b[1] = b[4]; b[2] = b[5];
      const dx = hookNow[0] - at[0], dy = hookNow[1] - at[1], dz = hookNow[2] - at[2];
      for (let o = 0; o < at.length; o += 3) { at[o] += dx; at[o + 1] += dy; at[o + 2] += dz; }
      was.set(at);
      for (let i = 0; i < 360; i++) this.step(1, 99);
      was.set(at);
    }
    const cx = (hookNow[0] + hookNow[(cols >> 1) * 3]) / 2, cy = hookNow[1], cz = (hookNow[2] + hookNow[(cols >> 1) * 3 + 2]) / 2;
    const far = Math.hypot(b[3] - cx, b[4] - cy + 0.25, b[5] - cz) > 0.75 + r;
    this.quiet = this.stir < 0.012 && far && moved < 1e-5 ? this.quiet + dt : 0;
    if (this.quiet < 0.6) {
      this.left += Math.min(dt, 0.05);
      const steps = Math.floor(this.left / STEP);
      for (let i = 1; i <= steps; i++) this.step(i / steps, far ? 99 : r + NET.skin, (b[3] - b[0]) / steps, (b[4] - b[1]) / steps, (b[5] - b[2]) / steps);
      this.left -= steps * STEP;
      let sum = 0;
      for (let o = cols * 3; o < at.length; o += 3) sum += Math.abs(at[o] - was[o]) + Math.abs(at[o + 1] - was[o + 1]) + Math.abs(at[o + 2] - was[o + 2]);
      const now = sum / (at.length / 3 - cols) / STEP;
      this.stir += (now - this.stir) * Math.min(1, dt * 18);
    } else this.stir = 0;
    this.draw();
  }

  private step(f: number, R: number, ux = 0, uy = 0, uz = 0): void {
    const { cols, rows, at, was, ends, long, ring, touched, hookNow, hookWas, ball } = this;
    const n = at.length / 3, keep = Math.pow(NET.keep, STEP), fall = G * STEP * STEP, GRIP = NET.grip;
    for (let i = 0; i < cols * 3; i++) { was[i] = at[i]; at[i] = hookWas[i] + (hookNow[i] - hookWas[i]) * f; }
    for (let o = cols * 3; o < n * 3; o += 3) {
      const vx = (at[o] - was[o]) * keep, vy = (at[o + 1] - was[o + 1]) * keep, vz = (at[o + 2] - was[o + 2]) * keep;
      was[o] = at[o]; was[o + 1] = at[o + 1]; was[o + 2] = at[o + 2];
      at[o] += vx; at[o + 1] += vy - fall; at[o + 2] += vz;
    }
    const near = R < 50, bx = ball[0] + (ball[3] - ball[0]) * f, by = ball[1] + (ball[4] - ball[1]) * f, bz = ball[2] + (ball[5] - ball[2]) * f;
    if (near) touched.fill(0);
    for (let round = 0; round < ROUNDS; round++) {
      for (let e = 0, k = 0; e < ends.length; e += 2, k++) {
        const a = ends[e] * 3, b = ends[e + 1] * 3, dx = at[b] - at[a], dy = at[b + 1] - at[a + 1], dz = at[b + 2] - at[a + 2];
        const l = Math.hypot(dx, dy, dz);
        if (l <= long[k]) continue;
        const hung = a < cols * 3, s = ((l - long[k]) / l) * (hung ? 1 : 0.5);
        if (!hung) { at[a] += dx * s; at[a + 1] += dy * s; at[a + 2] += dz * s; }
        at[b] -= dx * s; at[b + 1] -= dy * s; at[b + 2] -= dz * s;
      }
      for (let j = 1; j <= rows; j++) {
        let mx = 0, mz = 0;
        for (let i = 0; i < cols; i++) { const o = (j * cols + i) * 3; mx += at[o]; mz += at[o + 2]; }
        mx /= cols; mz /= cols;
        const full = ring[j], least = full * NET.least;
        for (let i = 0; i < cols; i++) {
          const o = (j * cols + i) * 3, dx = at[o] - mx, dz = at[o + 2] - mz, l = Math.hypot(dx, dz);
          if (l >= full || l < 1e-6) continue;
          const to = Math.max(least, l + (full - l) * NET.give), s = (to - l) / l;
          at[o] += dx * s; at[o + 2] += dz * s;
        }
      }
      for (let o = cols * 3; o < n * 3; o += 3) {
        if (near) {
          const dx = at[o] - bx, dy = at[o + 1] - by, dz = at[o + 2] - bz, l2 = dx * dx + dy * dy + dz * dz;
          if (l2 < R * R && l2 > 1e-10) { const l = Math.sqrt(l2), s = (R - l) / l; at[o] += dx * s; at[o + 1] += dy * s; at[o + 2] += dz * s; touched[o / 3] = 1; }
        }
        if (at[o + 2] < this.boardZ) at[o + 2] = this.boardZ;
      }
    }
    if (near) {
      for (let p = cols; p < n; p++) {
        if (!touched[p]) continue;
        const o = p * 3;
        was[o] = at[o] - ((at[o] - was[o]) * (1 - GRIP) + ux * GRIP); was[o + 1] = at[o + 1] - ((at[o + 1] - was[o + 1]) * (1 - GRIP) + uy * GRIP); was[o + 2] = at[o + 2] - ((at[o + 2] - was[o + 2]) * (1 - GRIP) + uz * GRIP);
      }
    }
  }

  private draw(): void {
    const { cols, rows, at, ends, long, links, near, mesh, hookNow } = this, out = mesh.instanceMatrix.array as Float32Array;
    const cx = (hookNow[0] + hookNow[(cols >> 1) * 3]) / 2, cz = (hookNow[2] + hookNow[(cols >> 1) * 3 + 2]) / 2;
    let q = 0;
    const put = (px: number, py: number, pz: number, xx: number, xy: number, xz: number, yx: number, yy: number, yz: number, sx: number, flat: boolean): void => {
      const d = xx * yx + xy * yy + xz * yz;
      yx -= xx * d; yy -= xy * d; yz -= xz * d;
      let l = Math.hypot(yx, yy, yz);
      if (l < 1e-5) { yx = xy; yy = -xx; yz = 0; l = Math.hypot(yx, yy, yz) || 1; }
      yx /= l; yy /= l; yz /= l;
      let zx = xy * yz - xz * yy, zy = xz * yx - xx * yz, zz = xx * yy - xy * yx;
      if (flat) { const tx = yx, ty = yy, tz = yz; yx = zx; yy = zy; yz = zz; zx = -tx; zy = -ty; zz = -tz; }
      out[q] = xx * sx; out[q + 1] = xy * sx; out[q + 2] = xz * sx; out[q + 3] = 0;
      out[q + 4] = yx; out[q + 5] = yy; out[q + 6] = yz; out[q + 7] = 0;
      out[q + 8] = zx; out[q + 9] = zy; out[q + 10] = zz; out[q + 11] = 0;
      out[q + 12] = px; out[q + 13] = py; out[q + 14] = pz; out[q + 15] = 1;
      q += 16;
    };
    for (let e = 0, k = 0; e < ends.length; e += 2, k++) {
      const a = ends[e] * 3, b = ends[e + 1] * 3, n = links[k];
      const dx = at[b] - at[a], dy = at[b + 1] - at[a + 1], dz = at[b + 2] - at[a + 2], l = Math.hypot(dx, dy, dz) || 1e-6;
      const over = Math.max(0, long[k] - l), sag = Math.sqrt(0.375 * Math.min(l, long[k]) * over);
      const ox = (at[a] + at[b]) / 2 - cx, oz = (at[a + 2] + at[b + 2]) / 2 - cz;
      const room = Math.max(l, long[k]) > 0 ? PITCH * 0.5 / long[k] : 0;
      for (let i = 0; i < n; i++) {
        const u = room + ((i + 0.5) / n) * (1 - 2 * room), w = 4 * sag * u * (1 - u);
        const tx = dx, ty = dy - 4 * sag * (1 - 2 * u), tz = dz, tl = Math.hypot(tx, ty, tz) || 1;
        const sx = Math.min(1.12, Math.max(0.7, ((long[k] * (1 - 2 * room)) / n) / PITCH));
        put(at[a] + dx * u, at[a + 1] + dy * u - w, at[a + 2] + dz * u, tx / tl, ty / tl, tz / tl, ox, 0, oz, sx, i % 2 === 1);
      }
    }
    for (let p = 0; p < (rows + 1) * cols; p++) {
      const o = p * 3, ox = at[o] - cx, oz = at[o + 2] - cz;
      let ux = 0, uy = 0, uz = 0;
      for (let s = 0; s < 4; s++) {
        const t = near[p * 4 + s];
        if (t < 0) continue;
        const g = s < 2 ? -1 : 1;
        ux += (at[t * 3] - at[o]) * g; uy += (at[t * 3 + 1] - at[o + 1]) * g; uz += (at[t * 3 + 2] - at[o + 2]) * g;
      }
      const ul = Math.hypot(ux, uy, uz) || 1;
      ux /= ul; uy /= ul; uz /= ul;
      if (p < cols) { put(at[o], at[o + 1] - PITCH * 0.3, at[o + 2], ux, uy, uz, ox, 0, oz, 1, true); continue; }
      const tx = uy * oz - uz * 0, ty = uz * ox - ux * oz, tz = ux * 0 - uy * ox, tl = Math.hypot(tx, ty, tz) || 1;
      put(at[o], at[o + 1], at[o + 2], tx / tl, ty / tl, tz / tl, ux, uy, uz, 1, false);
    }
    mesh.instanceMatrix.needsUpdate = true;
  }
}
