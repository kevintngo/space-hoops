// The place the game is played: whichever level is loaded. A level's model (built by its script in
// tools/blender/levels) is fetched with its measurements, each of its objects is given the surface the level names
// for it, and the hoop is hung: the rim so that it can dip and twist, the board so that it can shudder, and under the
// rim a net of chain that is a thing in the world (chain.ts). Nothing here knows one level from another.
import { Group, Mesh, Vector3, type Material, type Object3D, type Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { scene } from '../engine/post';
import type { Dims, Level } from '../levels/types';
import { Chain, NET } from './chain';
import { TIME } from './paint';

const MAPS = ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'aoMap', 'emissiveMap', 'alphaMap'] as const;
/** the hoop's four springs: what swings, how fast it swings, how stiff the spring is, how much it is damped */
const HOOP_SPRINGS = [['dip', 'dipV', 1100, 16], ['roll', 'rollV', 1500, 15], ['nod', 'nodV', 3400, 13], ['turn', 'turnV', 2600, 12]] as const;
const SPRING_STEP = 1 / 240, MOST_SPRING_STEPS = 60, MOST_HOOP_ANGLE = 0.5;

export const Court = {
  level: null as unknown as Level,
  dims: null as unknown as Dims,
  /** everything of the present level: taken away whole when another is loaded */
  group: null as Group | null,
  /** the board and what is fixed to it: it shudders when it is struck. The rim hangs from it. */
  head: new Group(),
  /** the rim and what holds it: it dips when it is hung on, and twists when it is struck to one side */
  hoop: new Group(),
  net: null as Chain | null,
  /** the rim's dip and its twist (rad), the board's nod and its turn, and how fast each is changing */
  dip: 0, dipV: 0, roll: 0, rollV: 0, nod: 0, nodV: 0, turn: 0, turnV: 0,
  /** the ball is in the net, and how high it was a frame ago */
  netted: false, ballY: 0,

  async load(level: Level): Promise<void> {
    const dir = `assets/levels/${level.id}/`;
    const [gltf, dims] = await Promise.all([new GLTFLoader().loadAsync(dir + 'court.glb'), fetch(dir + 'court.json').then((r) => r.json() as Promise<Dims>)]);
    const mats = await level.dress(dims);
    this.unload();
    this.level = level; this.dims = dims;

    const group = new Group(), head = new Group(), hoop = new Group(), hung: Object3D[] = [], fixed: Object3D[] = [], gone: Mesh[] = [];
    // (the board turns about where what holds it up meets its back; the rim about where it is bolted to the board's face)
    const H = new Vector3(0, dims.board.neck ?? dims.board.y0 + dims.board.h * 0.55, dims.board.z - dims.board.d), P = new Vector3(0, dims.rim.y, dims.board.z);
    head.position.copy(H); hoop.position.copy(P).sub(H);
    gltf.scene.traverse((o) => {
      const mesh = o as Mesh;
      if (!mesh.isMesh) return;
      // (a model built before the net was chain has a sleeve for one: it is not wanted)
      if (mesh.name === 'net') { gone.push(mesh); return; }
      const was = (mesh.material as Material).name.replace(/\.\d+$/, '');
      const mat = mats[was];
      if (!mat) throw new Error(`${level.id} has a material its module gives no surface: ${was}`);
      mesh.material = mat;
      mesh.castShadow = mat.userData.cast !== false;
      mesh.receiveShadow = mat.userData.receive !== false;
      if (mat.userData.shade) mesh.customDepthMaterial = mat.userData.shade as Material;
      if (/^rim/.test(mesh.name)) hung.push(mesh);
      else if (/^(board|hoop_mount|hoop_braces|hoop_collar)/.test(mesh.name)) fixed.push(mesh);
    });
    for (const o of gone) { o.removeFromParent(); o.geometry.dispose(); }
    if (!mats.net) throw new Error(`${level.id} gives its net no surface`);
    for (const o of fixed) { o.position.sub(H); head.add(o); }
    for (const o of hung) { o.position.sub(P); hoop.add(o); }
    head.add(hoop);
    const net = new Chain(dims, mats.net);
    group.add(gltf.scene, head, net.mesh, ...(level.extras?.(dims, gltf.scene) ?? []));
    scene.add(group);
    this.group = group; this.head = head; this.hoop = hoop; this.net = net;
    this.dip = this.dipV = this.roll = this.rollV = this.nod = this.nodV = this.turn = this.turnV = 0;
  },

  /** Take the present level away, and give back what it held. */
  unload(): void {
    const g = this.group;
    if (!g) return;
    this.level.leave?.();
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

  /** Something has thrown the net: this fast (m/s) at its foot. */
  kickNet(x: number, y: number, z: number): void { this.net?.kick(x, y, z); },
  /** The rim has been pulled down on: the board feels it too. */
  pullRim(v: number): void { this.dipV += v; this.nodV += v * 0.22; },
  /** The ball has struck the rim or the board, this hard, here: the rim dips and twists away from it, the board shudders. */
  struck(stuff: string, hard: number, at: Vector3): void {
    const d = this.dims, k = Math.min(hard, 9);
    if (stuff === 'rim') {
      const out = (at.z - d.board.z) / (2 * d.rim.r), side = at.x / d.rim.r;
      this.dipV += k * (0.045 + 0.1 * Math.max(0, out)); this.rollV -= k * 0.17 * side; this.nodV += k * 0.02;
      this.net?.kick((Math.random() - 0.5) * 0.5 - side * 0.3, 0.25, (Math.random() - 0.5) * 0.5);
    } else if (stuff === 'board') {
      const up = (at.y - this.head.position.y) / (d.board.h / 2), side = at.x / (d.board.w / 2);
      this.nodV -= k * 0.11 * (up + (up < 0 ? -0.35 : 0.35)); this.turnV += k * 0.11 * side; this.dipV += k * 0.04;
    }
    this.level.struck?.(stuff, hard, at);
  },
  /** The ball has dropped through the hoop. */
  made(clean: boolean): void { this.level.made?.(clean); },
  /** Before each picture: whatever the level must draw first for itself. */
  draw(): void { if (this.group) this.level.draw?.(); },

  /** The rim springs back up and level and the board stops shaking: each spring stepped in small equal steps, whatever the frame's length. */
  settle(dt: number): void {
    const time = Math.min(Math.max(dt, 0), SPRING_STEP * MOST_SPRING_STEPS);
    const steps = Math.ceil(time / SPRING_STEP - 1e-9), h = steps > 0 ? time / steps : 0;
    for (const [at, speed, stiff, damp] of HOOP_SPRINGS) {
      let x = this[at], v = this[speed];
      for (let i = 0; i < steps; i++) { v += (-stiff * x - damp * v) * h; x += v * h; }
      const runaway = !Number.isFinite(x) || !Number.isFinite(v) || Math.abs(x) > MOST_HOOP_ANGLE;
      this[at] = runaway ? 0 : x; this[speed] = runaway ? 0 : v;
    }
  },

  frame(dt: number, time: number, ball: Vector3, r: number): void {
    TIME.value = time;
    this.settle(dt);
    this.head.rotation.set(this.nod, this.turn, 0);
    this.hoop.rotation.set(this.dip, 0, this.roll);
    const net = this.net;
    if (net) {
      this.head.updateMatrixWorld(true);
      // the ball leaving the net by its foot throws the chains up and out behind it (the cleaner it fell, the more)
      const d = this.dims, foot = (d.net.y0 ?? d.rim.y - d.rim.t) - d.net.len, inside = Math.hypot(ball.x, ball.z) < d.rim.r && ball.y < d.rim.y && ball.y > foot - r * 0.4;
      if (this.netted && !inside && ball.y <= foot - r * 0.4 && dt > 0) {
        const fall = Math.min(9, Math.max(0, (this.ballY - ball.y) / dt));
        net.flare(fall * NET.pop, fall * NET.pop * 0.45);
      }
      this.netted = inside; this.ballY = ball.y;
      net.frame(dt, this.hoop.matrixWorld, ball, r);
    }
    this.level.frame?.(dt, time);
  },
};
