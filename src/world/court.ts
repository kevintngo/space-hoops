// The place the game is played: whichever level is loaded. A level's model (built by its script in
// tools/blender/levels) is fetched with its measurements, each of its objects is given the surface the level names
// for it, and the hoop is hung so that it can dip and its net can swing. Nothing here knows one level from another.
import { Group, Mesh, Vector3, Vector4, type Material, type Object3D, type Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { scene } from '../engine/post';
import type { Dims, Level } from '../levels/types';
import { NETU, TIME } from './paint';

const MAPS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap'] as const;

export const Court = {
  level: null as unknown as Level,
  dims: null as unknown as Dims,
  /** everything of the present level: taken away whole when another is loaded */
  group: null as Group | null,
  /** the rim, its net and what holds it: they dip together when it is hung on */
  hoop: new Group(),
  net: null as unknown as Mesh,
  /** the net's swing: sideways (x, z), how far it is thrown up (y), how lively it is (w), and how fast each is changing */
  swing: new Vector4(), swingV: new Vector4(),
  /** the rim's dip (rad) and how fast it is changing */
  dip: 0, dipV: 0,

  async load(level: Level): Promise<void> {
    const dir = `assets/levels/${level.id}/`;
    const [gltf, dims] = await Promise.all([new GLTFLoader().loadAsync(dir + 'court.glb'), fetch(dir + 'court.json').then((r) => r.json() as Promise<Dims>)]);
    const mats = await level.dress(dims);
    this.unload();
    this.level = level; this.dims = dims;

    const group = new Group(), hoop = new Group(), hung: Object3D[] = [];
    const P = new Vector3(0, dims.rim.y, dims.board.z);
    hoop.position.copy(P);
    gltf.scene.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      const was = (mesh.material as Material).name.replace(/\.\d+$/, '');
      const mat = mats[was];
      if (!mat) throw new Error(`${level.id} has a material its module gives no surface: ${was}`);
      mesh.material = mat;
      mesh.castShadow = mat.userData.cast !== false;
      mesh.receiveShadow = mat.userData.receive !== false;
      if (mat.userData.shade) mesh.customDepthMaterial = mat.userData.shade as Material;
      if (/^(rim|rim_mount|rim_struts|net)$/.test(mesh.name)) hung.push(mesh);
      if (mesh.name === 'net') this.net = mesh;
    });
    if (!this.net) throw new Error(`${level.id} has no net`);
    for (const o of hung) { o.position.sub(P); hoop.add(o); }
    this.net.frustumCulled = false;
    group.add(gltf.scene, hoop, ...(level.extras?.(dims) ?? []));
    scene.add(group);
    this.group = group; this.hoop = hoop;
    this.swing.set(0, 0, 0, 0); this.swingV.set(0, 0, 0, 0); this.dip = 0; this.dipV = 0;
  },

  /** Take the present level away, and give back what it held. */
  unload(): void {
    const g = this.group;
    if (!g) return;
    scene.remove(g);
    const done = new Set<Material>();
    g.traverse((o) => {
      const mesh = o as Mesh;                       // (or anything else drawn: a level's snow and sparks are points)
      if (!mesh.geometry || !mesh.material) return;
      mesh.geometry.dispose();
      for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if (done.has(m)) continue;
        done.add(m);
        // (a surface's pictures are its own copies, sized to it: the pictures they were copied from are kept for the next level)
        for (const k of MAPS) ((m as unknown as Record<string, Texture | null>)[k])?.dispose();
        (m.userData.shade as Material | undefined)?.dispose();
        m.dispose();
      }
    });
    this.group = null;
  },

  /** Something has gone through or struck the net: it is thrown that way. */
  kickNet(x: number, y: number, z: number, lively = 1): void {
    this.swingV.x += x; this.swingV.y += y; this.swingV.z += z; this.swing.w = Math.min(2, this.swing.w + lively);
  },
  /** The rim has been pulled down on. */
  pullRim(v: number): void { this.dipV += v; },

  frame(dt: number, time: number, ball: Vector3): void {
    TIME.value = time;
    const s = this.swing, v = this.swingV, h = Math.min(dt, 1 / 30);
    // springs: the net hangs back to rest, the rim springs back up
    v.x += (-150 * s.x - 7 * v.x) * h; v.z += (-150 * s.z - 7 * v.z) * h; v.y += (-320 * s.y - 12 * v.y) * h;
    s.x += v.x * h; s.z += v.z * h; s.y = Math.max(-0.02, Math.min(0.3, s.y + v.y * h));
    s.w *= Math.exp(-2.2 * h);
    this.dipV += (-1100 * this.dip - 16 * this.dipV) * h; this.dip += this.dipV * h;
    this.hoop.rotation.x = this.dip;
    NETU.uSwing.value.copy(s);
    NETU.uBall.value.copy(ball); this.net.worldToLocal(NETU.uBall.value);
    this.level.frame?.(dt, time);
  },
};
