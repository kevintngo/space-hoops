import {
  BoxGeometry, BufferAttribute, BufferGeometry, Color, CylinderGeometry, DoubleSide, Group, InstancedMesh, LinearFilter, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PlaneGeometry, Quaternion, Vector4, SRGBColorSpace, ShaderMaterial, SphereGeometry, Texture, TextureLoader, Vector3,
  type Camera, type Material, type Object3D, type SkinnedMesh,
} from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/examples/jsm/libs/meshopt_decoder.module.js';
import { scene } from '../engine/post';
import type { Figure } from '../play/figure';
import type { Rect } from './layout';

const gltf = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
const pics = new TextureLoader();
const cache = new Map<string, Promise<unknown>>();
const Y = new Vector3(0, 1, 0);
const _v = new Vector3(), _w = new Vector3(), _q = new Quaternion(), _m = new Matrix4(), _s = new Vector3();

export const Loads = { asked: 0, got: 0 };
function track<T>(p: Promise<T>): Promise<T> { Loads.asked++; return p.finally(() => { Loads.got++; }); }

export function picture(src: string): Promise<Texture> {
  if (!cache.has(src)) cache.set(src, track(pics.loadAsync(src).then((t) => { t.colorSpace = SRGBColorSpace; t.anisotropy = 8; t.minFilter = LinearFilter; t.generateMipmaps = false; return t; })));
  return cache.get(src) as Promise<Texture>;
}
export function model(src: string): Promise<Object3D> {
  if (!cache.has(src)) cache.set(src, track(gltf.loadAsync(src).then((g) => g.scene)));
  return cache.get(src) as Promise<Object3D>;
}

export const root = new Group();
root.name = 'show';

export const Hall = new Map<string, Exhibit>();
export function add<T extends Exhibit>(id: string, ex: T): T { Hall.get(id)?.group.removeFromParent(); Hall.set(id, ex); return ex; }

const ease = (x: number): number => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);

export abstract class Exhibit {
  group = new Group();
  want = 0; vis = 0;
  speed = 3;
  constructor() { this.group.visible = false; root.add(this.group); }
  show(on: boolean): void { this.want = on ? 1 : 0; }
  snap(): void { this.vis = this.want; this.apply(ease(this.vis)); this.group.visible = this.vis > 0.001; }
  tick(dt: number): void {
    if (this.vis !== this.want) {
      const d = this.want - this.vis, s = dt * this.speed;
      this.vis = Math.abs(d) <= s ? this.want : this.vis + Math.sign(d) * s;
    }
    this.group.visible = this.vis > 0.001;
    if (this.group.visible) { this.apply(ease(this.vis)); this.frame(dt); }
  }
  abstract apply(k: number): void;
  frame(_dt: number): void {}
  check(_cam: Camera, _W: number, _H: number, _clear: Rect): string[] { return []; }
}

const BOARD_VS = /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.); }`;
const BOARD_FS = /* glsl */ `uniform sampler2D tPic; uniform float uOp, uGain, uWipe; uniform vec4 uCrop; varying vec2 vUv;
void main(){
  vec2 uv = uCrop.xy + vUv*uCrop.zw;
  vec3 c = texture2D(tPic, uv).rgb*uGain;
  float show = step(vUv.x, uWipe);
  gl_FragColor = vec4(c, uOp*show);
}`;

export class Board extends Exhibit {
  mat: ShaderMaterial;
  frameMat = new MeshBasicMaterial({ color: new Color(0.16, 0.16, 0.18), transparent: true });
  backMat = new MeshBasicMaterial({ color: new Color(0.012, 0.012, 0.016), transparent: true });
  legMat = new MeshStandardMaterial({ color: new Color(0.05, 0.05, 0.06), roughness: 0.4, metalness: 0.8, transparent: true });
  pic: Mesh;
  w: number; h: number;
  base = new Vector3(); yaw = 0; rise = 0.06;
  wipe = 1;

  constructor(src: string, w: number, aspect: number, at: [number, number, number], yaw: number, o: { gain?: number; legs?: boolean; crop?: [number, number, number, number] } = {}) {
    super();
    this.w = w; this.h = w / aspect;
    this.mat = new ShaderMaterial({
      vertexShader: BOARD_VS, fragmentShader: BOARD_FS, transparent: true, depthWrite: true,
      uniforms: { tPic: { value: null }, uOp: { value: 0 }, uGain: { value: o.gain ?? 0.92 }, uWipe: { value: 1 }, uCrop: { value: new Vector4(...(o.crop ?? [0, 0, 1, 1])) } },
    });
    void picture(src).then((t) => { this.mat.uniforms.tPic.value = t; });
    const b = 0.018;
    this.pic = new Mesh(new PlaneGeometry(this.w, this.h), this.mat);
    const frame = new Mesh(new PlaneGeometry(this.w + b * 2, this.h + b * 2), this.frameMat);
    frame.position.z = -0.004;
    const back = new Mesh(new PlaneGeometry(this.w + b * 2, this.h + b * 2), this.backMat);
    back.position.z = -0.012; back.rotation.y = Math.PI;
    this.group.add(this.pic, frame, back);
    for (const m of [this.pic, frame, back]) { m.castShadow = false; m.receiveShadow = false; }
    if (o.legs !== false) {
      const lift = at[1] - this.h / 2;
      if (lift > 0.05) {
        const leg = new CylinderGeometry(0.012, 0.012, lift, 8);
        for (const s of [-1, 1]) {
          const l = new Mesh(leg, this.legMat);
          l.position.set(s * (this.w / 2 - 0.12), -this.h / 2 - lift / 2, -0.03);
          l.castShadow = true;
          this.group.add(l);
        }
      }
    }
    this.base.set(...at); this.yaw = yaw;
    this.group.position.copy(this.base); this.group.rotation.y = yaw;
  }
  apply(k: number): void {
    this.mat.uniforms.uOp.value = k;
    this.mat.uniforms.uWipe.value = this.wipe;
    this.frameMat.opacity = k; this.backMat.opacity = k; this.legMat.opacity = k;
    this.group.position.set(this.base.x, this.base.y - this.rise * (1 - k), this.base.z);
  }
  corner(out: Vector3, x: number, y: number): Vector3 {
    this.group.updateMatrixWorld();
    return out.set((x - 0.5) * this.w, (y - 0.5) * this.h, 0.01).applyMatrix4(this.group.matrixWorld);
  }
}

const WIRE_VS = /* glsl */ `attribute vec3 bary; varying vec3 vB; varying vec3 vN; varying vec3 vV;
void main(){ vB = bary; vN = normalize(normalMatrix*normal); vec4 mv = modelViewMatrix*vec4(position, 1.); vV = -mv.xyz; gl_Position = projectionMatrix*mv; }`;
const WIRE_FS = /* glsl */ `uniform vec3 uLine, uFill; uniform float uOp, uWidth; varying vec3 vB; varying vec3 vN; varying vec3 vV;
void main(){
  vec3 d = max(fwidth(vB), vec3(1e-6));
  vec3 px = vB/d;
  float edge = 1. - smoothstep(uWidth - 0.6, uWidth + 0.6, min(min(px.x, px.y), px.z));
  float size = 1./max(max(d.x, d.y), d.z);
  float rim = pow(1. - clamp(abs(dot(normalize(vN), normalize(vV))), 0., 1.), 2.);
  vec3 c = uFill*(0.6 + 1.6*rim) + uLine*mix(0.22, edge, smoothstep(2.5, 6., size));
  gl_FragColor = vec4(c, uOp);
}`;

export function wireMaterial(line = new Color(0.55, 0.82, 1.0), fill = new Color(0.012, 0.014, 0.022)): ShaderMaterial {
  return new ShaderMaterial({
    vertexShader: WIRE_VS, fragmentShader: WIRE_FS, transparent: true, side: DoubleSide,
    uniforms: { uLine: { value: line }, uFill: { value: fill }, uOp: { value: 1 }, uWidth: { value: 0.7 } },
  });
}

export function barycentric(src: BufferGeometry): BufferGeometry {
  const g = src.index ? src.toNonIndexed() : src.clone();
  for (const k of Object.keys(g.attributes)) if (k !== 'position' && k !== 'normal') g.deleteAttribute(k);
  if (!g.attributes.normal) g.computeVertexNormals();
  const n = g.attributes.position.count, b = new Uint8Array(n * 3);
  for (let i = 0; i < n; i++) b[i * 3 + (i % 3)] = 255;
  g.setAttribute('bary', new BufferAttribute(b, 3, true));
  return g;
}

export type Mode = 'wire' | 'clay' | 'paint';

export class Sculpture extends Exhibit {
  wire: Mesh; clay: Mesh; paint: Mesh | null;
  wireMat = wireMaterial();
  clayMat = new MeshStandardMaterial({ color: new Color(0.62, 0.6, 0.56), roughness: 0.58, metalness: 0, transparent: true });
  paintMat: MeshStandardMaterial | null;
  mode: Mode = 'clay';
  mix = { wire: 0, clay: 1, paint: 0 };
  spin = 0.32; yaw = 0; yawV = 0; held = false;
  base = new Vector3(); rise = 0.04;
  extra: Material[] = [];
  plinthMat = new MeshStandardMaterial({ color: new Color(0.03, 0.03, 0.036), roughness: 0.7, metalness: 0.3, transparent: true });

  constructor(geo: BufferGeometry, paint: MeshStandardMaterial | null, at: [number, number, number], yaw = 0, plinth = 0.9) {
    super();
    if (plinth > 0) {
      const p = new Mesh(new BoxGeometry(plinth, 0.05, plinth), this.plinthMat);
      p.position.y = 0.025; p.receiveShadow = true; p.castShadow = true;
      this.group.add(p);
      geo.translate(0, 0.05, 0);
    }
    this.clay = new Mesh(geo, this.clayMat);
    this.wire = new Mesh(barycentric(geo), this.wireMat);
    this.paintMat = paint;
    this.paint = paint ? new Mesh(geo, paint) : null;
    if (paint) paint.transparent = true;
    for (const m of [this.clay, this.wire, this.paint]) if (m) { m.castShadow = true; m.receiveShadow = true; m.frustumCulled = false; this.group.add(m); }
    this.wire.castShadow = false;
    this.base.set(...at); this.yaw = yaw;
    this.group.position.copy(this.base); this.group.rotation.y = yaw;
  }
  setMode(m: Mode): void { this.mode = m === 'paint' && !this.paint ? 'clay' : m; }
  override snap(): void { super.snap(); this.mix = { wire: this.mode === 'wire' ? 1 : 0, clay: this.mode === 'clay' ? 1 : 0, paint: this.mode === 'paint' ? 1 : 0 }; this.apply(ease(this.vis)); }
  apply(k: number): void {
    const x = this.mix;
    this.wireMat.uniforms.uOp.value = k * x.wire;
    this.clayMat.opacity = k * x.clay;
    this.plinthMat.opacity = k;
    if (this.paintMat) this.paintMat.opacity = k * x.paint;
    this.wire.visible = x.wire * k > 0.002;
    this.clay.visible = x.clay * k > 0.002;
    if (this.paint) this.paint.visible = x.paint * k > 0.002;
    this.clayMat.depthWrite = x.clay > 0.5; if (this.paintMat) this.paintMat.depthWrite = x.paint > 0.5;
    this.group.position.set(this.base.x, this.base.y - this.rise * (1 - k), this.base.z);
    this.group.rotation.y = this.yaw;
  }
  override frame(dt: number): void {
    const s = Math.min(1, dt * 5);
    for (const m of ['wire', 'clay', 'paint'] as const) this.mix[m] += ((this.mode === m ? 1 : 0) - this.mix[m]) * s;
    if (!this.held) { this.yawV += (this.spin - this.yawV) * Math.min(1, dt * 1.5); this.yaw += this.yawV * dt; }
  }
  drag(dx: number): void { this.yaw += dx; }
}

function stand(g: BufferGeometry, height: number): BufferGeometry {
  g.computeBoundingBox();
  const bb = g.boundingBox!, k = height / (bb.max.y - bb.min.y);
  g.translate(-(bb.min.x + bb.max.x) / 2, -bb.min.y, -(bb.min.z + bb.max.z) / 2);
  g.scale(k, k, k);
  return g;
}

export async function rawFigure(src: string, height: number): Promise<BufferGeometry> {
  const sc = await model(src);
  let geo: BufferGeometry | null = null;
  sc.updateMatrixWorld(true);
  sc.traverse((o) => {
    const m = o as Mesh;
    if (!m.isMesh || geo) return;
    const at = m.geometry.attributes.position, n = at.count, f = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { _v.fromBufferAttribute(at, i).applyMatrix4(m.matrixWorld); f[i * 3] = _v.x; f[i * 3 + 1] = _v.y; f[i * 3 + 2] = _v.z; }
    geo = new BufferGeometry();
    geo.setAttribute('position', new BufferAttribute(f, 3));
    if (m.geometry.index) geo.setIndex(Array.from(m.geometry.index.array));
  });
  if (!geo) throw new Error(`no mesh in ${src}`);
  const g = stand(geo, height);
  g.computeVertexNormals();
  return g;
}

export function skinCopy(skin: SkinnedMesh, height: number, scale = 1): { geo: BufferGeometry; mat: MeshStandardMaterial } {
  const geo = skin.geometry.clone();
  geo.applyMatrix4(skin.bindMatrix);
  for (const k of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv'].includes(k)) geo.deleteAttribute(k);
  geo.morphAttributes = {};
  stand(geo, height);
  if (scale !== 1) geo.scale(scale, scale, scale);
  const was = skin.material as MeshStandardMaterial;
  const mat = new MeshStandardMaterial({ map: was.map, normalMap: was.normalMap, roughness: 0.78, metalness: 0 });
  return { geo, mat };
}

const PARENT: Record<string, string> = { torso: 'hips', head: 'torso', armL: 'torso', foreL: 'armL', handL: 'foreL', armR: 'torso', foreR: 'armR', handR: 'foreR', legL: 'hips', shinL: 'legL', footL: 'shinL', legR: 'hips', shinR: 'legR', footR: 'shinR' };

export class Bones extends Exhibit {
  joints: InstancedMesh; sticks: InstancedMesh;
  mat = new MeshBasicMaterial({ color: new Color(0.55, 0.9, 1.1), transparent: true, depthTest: false, depthWrite: false });
  dot = new MeshBasicMaterial({ color: new Color(1.05, 1.0, 1.1), transparent: true, depthTest: false, depthWrite: false });
  fig: Figure | null = null;
  names: string[] = Object.keys(PARENT);
  override speed = 4;

  constructor() {
    super();
    this.joints = new InstancedMesh(new SphereGeometry(0.028, 12, 8), this.dot, 15);
    this.sticks = new InstancedMesh(new CylinderGeometry(0.009, 0.009, 1, 6).translate(0, 0.5, 0), this.mat, 14);
    for (const m of [this.joints, this.sticks]) { m.renderOrder = 20; m.frustumCulled = false; this.group.add(m); }
  }
  bind(fig: Figure): void { this.fig = fig; }
  apply(k: number): void { this.mat.opacity = 0.95 * k; this.dot.opacity = k; }
  override frame(): void {
    const f = this.fig;
    if (!f) return;
    const all = ['hips', ...this.names];
    all.forEach((j, i) => {
      const b = (f.bone as Record<string, Object3D>)[j];
      b.getWorldPosition(_v);
      this.joints.setMatrixAt(i, _m.makeTranslation(_v.x, _v.y, _v.z));
    });
    this.names.forEach((j, i) => {
      (f.bone as Record<string, Object3D>)[j].getWorldPosition(_v);
      (f.bone as Record<string, Object3D>)[PARENT[j]].getWorldPosition(_w);
      const d = _s.subVectors(_v, _w), len = d.length();
      _q.setFromUnitVectors(Y, d.normalize());
      this.sticks.setMatrixAt(i, _m.compose(_w, _q, _s.set(1, len, 1)));
    });
    this.joints.instanceMatrix.needsUpdate = true; this.sticks.instanceMatrix.needsUpdate = true;
  }
  where(out: Vector3, joint: string): Vector3 { return this.fig ? (this.fig.bone as Record<string, Object3D>)[joint].getWorldPosition(out) : out.set(0, 0, 0); }
}

export function mount(): void { if (!root.parent) scene.add(root); }
export function unmount(): void { root.removeFromParent(); }
