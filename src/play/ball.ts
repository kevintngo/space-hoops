import { Mesh, MeshStandardMaterial, Quaternion, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { scene } from '../engine/post';
import { after, fetchTile, head, rework } from '../engine/surfaces';
import { Court } from '../world/court';
import { Solid, type Stuff } from '../world/solid';

export const GRAVITY = 13.5;
const STEP = 1 / 240;
const _q = new Quaternion(), _axis = new Vector3();

export const Ball = {
  mesh: null as unknown as Mesh,
  r: 0.15,
  pos: new Vector3(0, 1, 6), vel: new Vector3(), spin: new Vector3(),
  held: true,
  air: 0,
  struck: false,
  through: false,
  still: 0,
  left: 0,
  onStrike: (_stuff: Stuff, _hard: number): void => {},
  onThrough: (_clean: boolean): void => {},

  async load(): Promise<void> {
    const [gltf, skin] = await Promise.all([new GLTFLoader().loadAsync('assets/models/ball.glb'), fetchTile('ballskin')]);
    let found: Mesh | null = null;
    gltf.scene.traverse((o) => { if ((o as Mesh).isMesh) found = o as Mesh; });
    if (!found) throw new Error('ball.glb has no ball in it');
    const mat = new MeshStandardMaterial({ color: 0xffffff, roughness: 0.6, metalness: 0 });
    mat.envMapIntensity = 0.7;
    rework(mat, 'ball', (s) => {
      s.uniforms.tSkin = { value: skin.c };
      s.vertexShader = head(s.vertexShader, 'varying vec3 vOp;');
      s.vertexShader = after(s.vertexShader, '#include <begin_vertex>', 'vOp = position;');
      s.fragmentShader = head(s.fragmentShader, 'varying vec3 vOp; uniform sampler2D tSkin;');
      s.fragmentShader = after(s.fragmentShader, '#include <map_fragment>',  `
        vec3 bq = normalize(vOp);
        vec3 bw = pow(abs(bq), vec3(4.)); bw /= bw.x + bw.y + bw.z;
        vec3 skin = texture2D(tSkin, bq.yz*1.7).rgb*bw.x + texture2D(tSkin, bq.zx*1.7).rgb*bw.y + texture2D(tSkin, bq.xy*1.7).rgb*bw.z;
        float ba = length(fwidth(bq));
        float bd = min(abs(bq.x), abs(bq.y));
        bd = min(bd, abs(abs(bq.x) - (0.47 + 0.6*bq.y*bq.y))/sqrt(1. + 1.44*bq.y*bq.y));
        float seam = 1. - smoothstep(0.021 - ba, 0.021 + ba, bd);
        diffuseColor.rgb = mix(skin*1.05, vec3(0.012, 0.01, 0.01), seam);`);
      s.fragmentShader = after(s.fragmentShader, '#include <roughnessmap_fragment>', 'roughnessFactor = mix(roughnessFactor, 0.42, seam);');
    });
    const mesh = found as Mesh;
    mesh.material = mat; mesh.castShadow = true; mesh.receiveShadow = true;
    mesh.removeFromParent();
    this.mesh = mesh;
    scene.add(mesh);
  },

  carry(p: Vector3, dt: number): void {
    if (dt > 1e-5) this.vel.copy(p).sub(this.pos).divideScalar(dt);
    this.pos.copy(p);
    this.held = true;
  },
  release(v: Vector3, spin: Vector3): void {
    this.vel.copy(v); this.spin.copy(spin);
    this.held = false; this.air = 0; this.struck = false; this.through = false; this.still = 0; this.left = 0;
  },

  frame(dt: number): void {
    if (!this.held) {
      this.air += dt;
      this.left += Math.min(dt, 0.05);
      while (this.left >= STEP) { this.sub(STEP); this.left -= STEP; }
      const slow = this.vel.lengthSq() < 0.04 && this.pos.y < this.r + 0.02;
      this.still = slow ? this.still + dt : 0;
    }
    const w = this.spin.length();
    if (w > 1e-3) { _q.setFromAxisAngle(_axis.copy(this.spin).divideScalar(w), w * dt); this.mesh.quaternion.premultiply(_q); }
    this.mesh.position.copy(this.pos);
  },

  sub(h: number): void {
    const p = this.pos, v = this.vel, w = this.spin, r = this.r;
    v.y -= GRAVITY * h;
    const y0 = p.y;
    p.addScaledVector(v, h);
    const rimY = Solid.rimY, hole = Solid.rimR - Solid.rimT, off = Math.hypot(p.x, p.z);
    if (!this.through && y0 > rimY && p.y <= rimY && v.y < 0 && off < hole - 0.01) {
      this.through = true;
      this.onThrough(!this.struck);
    }
    if (off < hole && p.y < rimY && p.y > rimY - Court.dims.net.len - r * 0.4) {
      const k = Math.exp(-16 * h);
      v.x *= k; v.z *= k; v.y *= Math.exp(-3 * h);
      const room = Math.max(0.03, Court.dims.net.r1 + (hole - Court.dims.net.r1) * (1 - (rimY - p.y) / Court.dims.net.len) - r * 0.82);
      if (off > room) { const s = room / off; p.x *= 1 - (1 - s) * 0.2; p.z *= 1 - (1 - s) * 0.2; }
    }
    for (let i = 0; i < 3; i++) {
      const t = Solid.probe(p, r);
      if (!t) break;
      p.x += t.nx * t.depth; p.y += t.ny * t.depth; p.z += t.nz * t.depth;
      const vn = v.x * t.nx + v.y * t.ny + v.z * t.nz;
      if (vn >= 0) continue;
      const rx = -r * t.nx, ry = -r * t.ny, rz = -r * t.nz;
      const tx = v.x - vn * t.nx + (w.y * rz - w.z * ry), ty = v.y - vn * t.ny + (w.z * rx - w.x * rz), tz = v.z - vn * t.nz + (w.x * ry - w.y * rx);
      const back = -vn < 1.1 ? t.back * (-vn / 1.1) : t.back;
      const jn = -(1 + back) * vn;
      v.x += jn * t.nx; v.y += jn * t.ny; v.z += jn * t.nz;
      const slide = Math.hypot(tx, ty, tz);
      if (slide > 1e-4) {
        const jt = Math.min(t.grip * jn, slide * 0.4), dx = -tx / slide * jt, dy = -ty / slide * jt, dz = -tz / slide * jt;
        v.x += dx; v.y += dy; v.z += dz;
        const k = 1.5 / (r * r);
        w.x += (ry * dz - rz * dy) * k; w.y += (rz * dx - rx * dz) * k; w.z += (rx * dy - ry * dx) * k;
      }
      if (jn > 0.7) this.onStrike(t.stuff, jn);
      if (jn > 0.3) this.struck = true;
      if (t.stuff === 'floor' && -vn < 1.1) { const k = Math.exp(-0.9 * h); v.x *= k; v.z *= k; w.multiplyScalar(Math.exp(-0.6 * h)); }
    }
    w.multiplyScalar(1 - 0.05 * h);
  },
};
