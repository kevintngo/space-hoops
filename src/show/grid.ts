// Everything the Blender scripts built, laid out on one sheet: a grid of tiles on a dark floor over the court, each tile
// one thing a person would name (the crane, a garden rack, the hoop), scaled to fit its square, its name and triangles
// printed on the floor in front of it. Nothing is fetched: the bay's model is already in memory (world/court.ts), split
// here into its things. The bay's script merges what stands in the hall by material (props_steel holds the steel of
// every prop; steel holds the rails, the catwalks, the lamps' cages ...), so each thing is found by what it is made of
// and where it stands (tools/blender/levels/station.py, tools/blender/stationprops.py), one connected piece at a time.
// Each tile is drawn three ways: its own surfaces (the level's materials, shared, never changed), clay, and wireframe.
import {
  Box3, BufferAttribute, BufferGeometry, CanvasTexture, Color, Group, LinearMipmapLinearFilter, Matrix4, Mesh, MeshBasicMaterial,
  MeshStandardMaterial, PlaneGeometry, SRGBColorSpace, Vector3,
  Ray, type Camera, type InterleavedBufferAttribute, type Material, type Object3D, type Raycaster, type ShaderMaterial,
} from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { Game } from '../game/game';
import { Ball } from '../play/ball';
import { Court } from '../world/court';
import { Bus } from './bus';
import type { Shot } from './camera';
import { Exhibit, barycentric, wireMaterial } from './exhibits';
import { fmt } from './facts';
import type { Rect } from './layout';

export type GridMode = 'wire' | 'clay' | 'paint';

// ---- the sheet: how many across, each square's size (m), how much of it a thing may fill, where it lies ----
const COLS = 7, PITCH_X = 1.8, PITCH_Z = 2.6;
const FOOT_X = 1.45, FOOT_Z = 1.1, TALL = 0.85;
const MOST_UP = 2.5;
const MID = { x: 0 }, BACK_EDGE = -0.9, FLOOR_Y = 0.012;
const BACK = -PITCH_Z / 2 + 0.12, LABEL_W = 1.7, LABEL_H = 0.64, LABEL_LEAN = 0.95;
const LABEL_D = LABEL_H * Math.sin(LABEL_LEAN), LABEL_UP = LABEL_H * Math.cos(LABEL_LEAN);
const LABEL_FOOT = BACK + FOOT_Z + 0.1 + LABEL_D;
const LABEL0 = LABEL_FOOT - LABEL_D, LABEL1 = LABEL_FOOT;
const NAME_TOP = 0.08, NAME_BOTTOM = 0.43, NAME_PX = 14;
export const SHEET: Shot = { p: [0, 9.2, 12.4], a: [0.45, 0, 3.4], fov: 41 };

const _v = new Vector3(), _b = new Box3(), _m = new Matrix4();

// =========================================================================================== finding the things =====
interface Piece { mesh: Mesh; name: string; tris: number[] | null; mid: Vector3; n: number; taken: boolean }
type Rule = (p: Piece) => boolean;

/** meshes that are many things merged by material: split into their connected pieces */
const MERGED = /^(props_.*|steel|steel_dark|cast|chrome|hazard|grate|rail_tube|field_edge|cable|cable_red|brass|chain|lamp|lamp001|lamp_warm|pipe|duct|grow)$/;
/** a node whose parts are meshes of their own (several materials): its name is its parts' name */
const NODE = /^(drone_\d+|drift_\d+|outside_|hook_block|container_)/;

const owner = (m: Mesh): string => (m.parent && NODE.test(m.parent.name) ? m.parent.name : m.name);
const trisOf = (g: BufferGeometry): number => (g.index ? g.index.count : g.attributes.position.count) / 3;

function split(mesh: Mesh, name: string): Piece[] {
  const g = mesh.geometry, pos = g.attributes.position, idx = g.index, nt = trisOf(g);
  // (welded by place: a box's faces do not share corners in the file)
  const id = new Int32Array(pos.count), keys = new Map<string, number>();
  for (let i = 0; i < pos.count; i++) {
    const k = `${Math.round(pos.getX(i) * 1000)},${Math.round(pos.getY(i) * 1000)},${Math.round(pos.getZ(i) * 1000)}`;
    let v = keys.get(k);
    if (v === undefined) { v = keys.size; keys.set(k, v); }
    id[i] = v;
  }
  const up = new Int32Array(keys.size);
  for (let i = 0; i < up.length; i++) up[i] = i;
  const root = (x: number): number => { while (up[x] !== x) { up[x] = up[up[x]]; x = up[x]; } return x; };
  const vert = (t: number, k: number): number => (idx ? idx.getX(t * 3 + k) : t * 3 + k);
  for (let t = 0; t < nt; t++) {
    const a = root(id[vert(t, 0)]), b = root(id[vert(t, 1)]), c = root(id[vert(t, 2)]);
    up[b] = a; up[root(c)] = a;
  }
  const groups = new Map<number, number[]>();
  for (let t = 0; t < nt; t++) {
    const r = root(id[vert(t, 0)]);
    let l = groups.get(r);
    if (!l) { l = []; groups.set(r, l); }
    l.push(t);
  }
  const out: Piece[] = [];
  for (const tris of groups.values()) {
    _b.makeEmpty();
    for (const t of tris) for (let k = 0; k < 3; k++) _b.expandByPoint(_v.fromBufferAttribute(pos, vert(t, k)));
    out.push({ mesh, name, tris, mid: _b.getCenter(new Vector3()).applyMatrix4(mesh.matrixWorld), n: tris.length, taken: false });
  }
  return out;
}

function whole(mesh: Mesh, name: string): Piece {
  const g = mesh.geometry;
  if (!g.boundingBox) g.computeBoundingBox();
  return { mesh, name, tris: null, mid: g.boundingBox!.getCenter(new Vector3()).applyMatrix4(mesh.matrixWorld), n: trisOf(g), taken: false };
}

// ---- the rules: what each thing is made of, and where it stands (the game's axes; the hall's numbers from station.py) ----
const is = (...names: string[]) => (p: Piece): boolean => names.includes(p.name);
const like = (re: RegExp) => (p: Piece): boolean => re.test(p.name);
const within = (x0: number, y0: number, z0: number, x1: number, y1: number, z1: number) => (p: Piece): boolean =>
  p.mid.x >= x0 && p.mid.x <= x1 && p.mid.y >= y0 && p.mid.y <= y1 && p.mid.z >= z0 && p.mid.z <= z1;
const both = (...rs: Rule[]) => (p: Piece): boolean => rs.every((r) => r(p));
const either = (...rs: Rule[]) => (p: Piece): boolean => rs.some((r) => r(p));
const PROP = like(/^props_/);
/** a prop standing on the right-hand strip, between z0 and z1 */
const right = (z0: number, z1: number): Rule => both(PROP, within(8.5, -1, z0, 12.5, 4, z1));
const left = (z0: number, z1: number): Rule => both(PROP, within(-12.5, -1, z0, -9.2, 4, z1));
const TRIM = is('steel', 'steel_dark', 'cast', 'chrome', 'hazard');

interface Spec {
  name: string;
  /** each part a rule; several parts are laid side by side (or, `wall`, in rows of that many, stacked like a wall) */
  parts: Rule[];
  copies?: number;
  note?: string;
  /** turn each part this much about the upright (rad) to face the eye */
  yaw?: number;
  wall?: number;
}

/** In the order they are taken from the model (the first rule a piece matches has it); `at` is the place on the sheet. */
const SPECS: (Spec & { at: number })[] = [
  { at: 3, name: 'Hoop', parts: [like(/^(hoop_|board_|rim)/)] },
  { at: 2, name: 'Crane', parts: [either(is('crane', 'hook_block'), both(is('chain', 'chrome', 'hazard', 'steel', 'steel_dark', 'cast'), within(-11, 6.0, -7.25, 11, 8.3, -4.0)))] },
  {
    at: 8, name: 'Lights', note: 'work light, flood, caged lamp',
    parts: [
      both(is('lamp', 'steel', 'steel_dark'), within(-5.0, 8.5, -0.45, -4.2, 10.45, 1.25)),
      both(is('lamp001', 'steel', 'steel_dark', 'cast'), within(-10.0, 4.9, 1.0, -7.9, 6.0, 1.85)),
      both(is('lamp_warm', 'steel', 'steel_dark'), within(-11.65, 3.0, 1.45, -11.2, 4.0, 2.0)),
    ],
  },
  {
    at: 4, name: 'Court rails',
    parts: [either(
      both(is('rail_tube', 'field_edge', 'beacon_red'), (p) => p.mid.y < 1.6),
      both(TRIM, (p) => p.mid.y < 1.6, either(within(-9.4, -1, -3.4, -8.8, 1.6, 15.8), within(8.8, -1, -3.4, 9.4, 1.6, 15.8), within(-9.4, -1, -3.4, 9.4, 1.6, -2.75))),
    )],
  },
  {
    at: 5, name: 'Catwalks',
    parts: [both(is('grate', 'rail_tube', 'steel', 'steel_dark', 'cable', 'cable_red', 'hazard', 'cast', 'chrome'), (p) => Math.abs(p.mid.x) >= 10.15 && Math.abs(p.mid.x) <= 12.1,
      either(within(-13, 3.4, -3.7, 13, 6.2, 15.8), within(-13, 0, 13.3, 13, 4.6, 15.6)))],
  },
  { at: 1, name: 'Window', parts: [either(is('window_frame', 'window_trim'), both(is('field_edge', 'steel', 'steel_dark', 'brass', 'hazard', 'cast', 'chrome', 'grate'), within(-9.6, -1, -9, 9.6, 11, -7.0)))] },
  { at: 6, name: 'Cargo door', parts: [either(is('door'), both(is('steel', 'steel_dark', 'cast', 'chrome', 'hazard', 'brass'), within(-9, -1, 15.2, 9, 11, 17)))] },
  { at: 7, name: 'Pipes and ducts', note: 'one wall of two', yaw: -Math.PI / 2, parts: [both(is('pipe', 'duct', 'brass', 'cable', 'cable_red'), (p) => p.mid.x < -7.5)] },
  { at: 0, name: 'Ribs and roof', parts: [like(/^rib/)] },
  { at: 9, name: 'Banners', copies: 4, parts: [is('banner_0')] },
  { at: 13, name: 'Cargo container', copies: 6, parts: [is('container_01')] },
  { at: 25, name: 'Ref drone', copies: 2, parts: [is('drone_00')] },
  { at: 10, name: 'Station arm', parts: [like(/^outside_station/)] },
  { at: 11, name: 'Cargo shuttle', parts: [is('outside_shuttle')] },
  { at: 12, name: 'Asteroids', copies: 14, parts: [is('drift_00'), is('drift_01'), is('drift_02')] },
  // the props (stationprops.py): what hangs on the right wall first, then each by where it stands
  {
    at: 20, name: 'Posters', note: '6 on the wall', yaw: Math.PI / 2, wall: 3,
    parts: [[-1, 1.6], [1.6, 3.8], [3.8, 5.6], [5.6, 7.4], [7.4, 9.5], [9.5, 11.5]].map(([z0, z1]) => both(PROP, within(11.3, 1.4, z0, 12.5, 5, z1))),
  },
  { at: 14, name: 'Generator', yaw: -Math.PI / 2, parts: [left(-3.5, 0.6)] },
  { at: 18, name: 'Garden rack', copies: 3, yaw: -Math.PI / 2, parts: [either(left(1.6, 4.925), both(is('grow'), within(-11.6, 2, 1.6, -9.2, 3.5, 4.925)))] },
  { at: 19, name: 'Suit lockers', yaw: -Math.PI / 2, parts: [both(PROP, within(-12.5, -1, 11.0, -9.2, 4, 14))] },
  { at: 15, name: 'Gas bottles', parts: [right(-4.8, -2.6)] },
  { at: 16, name: 'Cargo loader', yaw: Math.PI / 4, parts: [right(-2.6, 0.6)] },
  { at: 17, name: 'Crates', yaw: Math.PI / 2, parts: [right(0.6, 3.3)] },
  { at: 21, name: 'Team bench', yaw: Math.PI / 2, parts: [right(3.3, 6.45)] },
  { at: 22, name: 'Ball cart', yaw: Math.PI / 2, parts: [right(6.45, 8.19)] },
  { at: 23, name: 'Scorer’s desk', yaw: Math.PI / 2, parts: [right(8.19, 10.6)] },
  { at: 24, name: 'Vending machine', yaw: Math.PI / 2, parts: [right(10.6, 14)] },
];

// =========================================================================================== making the tiles =====
type Typed = Float32Array | Uint32Array | Uint16Array | Uint8Array | Int32Array | Int16Array | Int8Array;

/** Some of a mesh's triangles (all, if null) as a geometry of their own, every attribute kept. */
function cut(src: BufferGeometry, tris: number[] | null): BufferGeometry {
  const idx = src.index, count = tris ? tris.length : trisOf(src);
  const remap = new Int32Array(src.attributes.position.count).fill(-1), used: number[] = [], out = new Uint32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const t = tris ? tris[i] : i;
    for (let k = 0; k < 3; k++) {
      const v = idx ? idx.getX(t * 3 + k) : t * 3 + k;
      let r = remap[v];
      if (r < 0) { r = remap[v] = used.length; used.push(v); }
      out[i * 3 + k] = r;
    }
  }
  const g = new BufferGeometry();
  for (const [name, a] of Object.entries(src.attributes)) {
    if (name === 'skinIndex' || name === 'skinWeight') continue;
    const inter = (a as InterleavedBufferAttribute).isInterleavedBufferAttribute;
    const data = (inter ? (a as InterleavedBufferAttribute).data.array : a.array) as Typed;
    const n = a.itemSize, stride = inter ? (a as InterleavedBufferAttribute).data.stride : n, off = inter ? (a as InterleavedBufferAttribute).offset : 0;
    const arr = new (data.constructor as new (len: number) => Typed)(used.length * n);
    for (let i = 0; i < used.length; i++) for (let c = 0; c < n; c++) arr[i * n + c] = data[used[i] * stride + off + c];
    g.setAttribute(name, new BufferAttribute(arr, n, a.normalized));
  }
  g.setIndex(new BufferAttribute(out, 1));
  return g;
}

/** What a tile is drawn from: geometries in the world's frame (or, `m`, put there by it), each with its own surface. */
interface Bit { geo: BufferGeometry; mat: Material; m: Matrix4; owned: boolean }

/** A geometry's place and facing only, in plain floats, indexed (for the clay and the wireframe). */
function bare(src: BufferGeometry, m: Matrix4): BufferGeometry {
  const pos = src.attributes.position, nor = src.attributes.normal, n = pos.count;
  const p = new Float32Array(n * 3), q = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    p[i * 3] = pos.getX(i); p[i * 3 + 1] = pos.getY(i); p[i * 3 + 2] = pos.getZ(i);
    if (nor) { q[i * 3] = nor.getX(i); q[i * 3 + 1] = nor.getY(i); q[i * 3 + 2] = nor.getZ(i); }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(p, 3));
  g.setAttribute('normal', new BufferAttribute(q, 3));
  if (src.index) g.setIndex(new BufferAttribute(Uint32Array.from(src.index.array as ArrayLike<number>), 1));
  else g.setIndex(new BufferAttribute(Uint32Array.from({ length: n }, (_, i) => i), 1));
  if (!nor) g.computeVertexNormals();
  g.applyMatrix4(m);
  return g;
}

function boxOf(bits: Bit[]): Box3 {
  const b = new Box3();
  for (const x of bits) {
    if (!x.geo.boundingBox) x.geo.computeBoundingBox();
    b.union(_b.copy(x.geo.boundingBox!).applyMatrix4(x.m));
  }
  return b;
}

/** The same surface and the same attributes: one draw. */
function merged(bits: Bit[]): Bit[] {
  const out: Bit[] = [], by = new Map<string, Bit[]>();
  for (const x of bits) {
    if (!x.owned) { out.push(x); continue; }
    const k = `${x.mat.uuid}|${Object.entries(x.geo.attributes).map(([n, a]) => `${n}:${a.itemSize}:${a.normalized}:${(a.array as Typed).constructor.name}`).sort().join(',')}`;
    let l = by.get(k);
    if (!l) { l = []; by.set(k, l); }
    l.push(x);
  }
  for (const l of by.values()) {
    const g = l.length > 1 ? mergeGeometries(l.map((x) => x.geo)) : l[0].geo;
    if (g) { out.push({ geo: g, mat: l[0].mat, m: new Matrix4(), owned: true }); if (l.length > 1) for (const x of l) x.geo.dispose(); }
    else out.push(...l);
  }
  return out;
}

class Tile {
  root = new Group(); spin = new Group(); body = new Group(); paint = new Group();
  clay: Mesh; wire: Mesh;
  clayMat = new MeshStandardMaterial({ color: new Color(0.62, 0.6, 0.56), roughness: 0.58, metalness: 0, transparent: true });
  wireMat: ShaderMaterial = wireMaterial();
  mix = { wire: 0, clay: 0, paint: 1 };
  wait = 0; lift = 0; yaw = 0;
  /** its size as it stands on the sheet (m), where its foot's middle is, and its square's middle */
  size = new Vector3(); at = new Vector3(); cell = new Vector3();
  scale = 1; tris = 0; row = 0; col = 0; k = 1;
  copies: number; note: string;

  constructor(public name: string, parts: Bit[][], o: { yaw?: number; wall?: number; copies?: number; note?: string }) {
    this.copies = o.copies ?? 1; this.note = o.note ?? '';
    // each part about its own foot, turned to face the eye, laid side by side (or in rows, stacked)
    const placed = parts.map((bits) => {
      const b = boxOf(bits), c = b.getCenter(new Vector3());
      const T = new Matrix4().makeRotationY(o.yaw ?? 0).multiply(_m.makeTranslation(-c.x, -b.min.y, -c.z));
      const r = new Box3();
      for (const x of bits) { if (!x.geo.boundingBox) x.geo.computeBoundingBox(); r.union(_b.copy(x.geo.boundingBox!).applyMatrix4(x.m).applyMatrix4(T)); }
      return { bits, T, size: r.getSize(new Vector3()), min: r.min.clone(), max: r.max.clone() };
    });
    const per = o.wall ?? placed.length, rows: (typeof placed)[] = [];
    for (let i = 0; i < placed.length; i += per) rows.push(placed.slice(i, i + per));
    const gap = 0.12 * Math.max(...placed.map((p) => Math.max(p.size.x, p.size.z)));
    let y = 0;
    for (const row of rows.slice().reverse()) {
      const w = row.reduce((s, p) => s + p.size.x, 0) + gap * (row.length - 1);
      let x = -w / 2;
      for (const p of row) {
        p.T.premultiply(_m.makeTranslation(x - p.min.x, y, 0));
        x += p.size.x + gap;
      }
      y += Math.max(...row.map((p) => p.size.y)) + gap;
    }
    const clays: BufferGeometry[] = [];
    for (const p of placed) {
      const g = new Group();
      g.matrixAutoUpdate = false; g.matrix.copy(p.T);
      for (const x of merged(p.bits)) {
        const mesh = new Mesh(x.geo, x.mat);
        mesh.matrixAutoUpdate = false; mesh.matrix.copy(x.m);
        mesh.castShadow = false; mesh.receiveShadow = true;
        g.add(mesh);
        this.tris += trisOf(x.geo);
        clays.push(bare(x.geo, _m.multiplyMatrices(p.T, x.m)));
      }
      this.paint.add(g);
    }
    const clay = (clays.length > 1 ? mergeGeometries(clays) : clays[0]) ?? clays[0];
    if (clays.length > 1) for (const g of clays) if (g !== clay) g.dispose();
    clay.computeBoundingBox();
    const bb = clay.boundingBox!, size = bb.getSize(new Vector3()), mid = bb.getCenter(new Vector3());
    this.scale = Math.min(FOOT_X / Math.max(size.x, 1e-3), FOOT_Z / Math.max(size.z, 1e-3), TALL / Math.max(size.y, 1e-3), MOST_UP);
    this.size.copy(size).multiplyScalar(this.scale);
    this.clay = new Mesh(clay, this.clayMat);
    this.wire = new Mesh(barycentric(clay), this.wireMat);
    for (const m of [this.clay, this.wire]) { m.renderOrder = 2; m.castShadow = false; m.receiveShadow = true; }
    this.wire.receiveShadow = false;
    this.body.scale.setScalar(this.scale);
    this.body.position.set(-mid.x * this.scale, -bb.min.y * this.scale, -mid.z * this.scale);
    this.body.add(this.paint, this.clay, this.wire);
    this.spin.add(this.body);
    this.root.add(this.spin);
  }

  /** its words on the floor: a name, its triangles, its scale */
  lines(): [string, string, string] {
    const s = this.scale;
    const scale = s < 0.95 ? `shown at 1/${Math.round(1 / s)} size` : s > 1.05 ? `shown ${s < 3 ? s.toFixed(1) : Math.round(s)}× size` : 'shown full size';
    const more = this.copies > 1 ? `${this.copies} in the bay` : this.note;
    return [this.name, `${fmt(this.tris)} triangles`, more ? `${scale} · ${more}` : scale];
  }
}

// ============================================================================================ the floor's words =====
const LW = 1024, LH = 386;
function label(g: CanvasRenderingContext2D, x0: number, y0: number, [name, tris, more]: [string, string, string]): number {
  const fit = (font: string, size: number, text: string): void => {
    let s = size;
    g.font = `${font.replace('$', String(s))}`;
    while (g.measureText(text).width > LW - 40 && s > 12) { s -= 2; g.font = font.replace('$', String(s)); }
  };
  g.textAlign = 'center'; g.textBaseline = 'alphabetic';
  fit("600 $px 'Inter Tight', sans-serif", 150, name);
  const wide = g.measureText(name).width / LW;
  g.fillStyle = 'rgba(8, 9, 11, 0.82)';
  g.beginPath(); g.roundRect(x0 + LW * (0.5 - wide / 2) - 22, y0 + 20, LW * wide + 44, 176, 26); g.fill();
  g.fillStyle = '#ece8df'; g.fillText(name, x0 + LW / 2, y0 + 150);
  fit("500 $px 'Geist Mono', monospace", 60, tris);
  g.fillStyle = '#e0a25a'; g.fillText(tris, x0 + LW / 2, y0 + 262);
  fit("400 $px 'Geist Mono', monospace", 46, more);
  g.fillStyle = '#9aa0a8'; g.fillText(more, x0 + LW / 2, y0 + 346);
  return wide;
}

function texture(c: HTMLCanvasElement): CanvasTexture {
  const t = new CanvasTexture(c);
  t.colorSpace = SRGBColorSpace; t.anisotropy = 8; t.minFilter = LinearMipmapLinearFilter; t.generateMipmaps = true;
  return t;
}

const breathe = (): Promise<void> => new Promise((ok) => setTimeout(ok, 0));

// ================================================================================================= the exhibit =====
export class Grid extends Exhibit {
  tiles: Tile[] = [];
  widths = new Map<Tile, number>();
  mode: GridMode = 'paint';
  picked = -1;
  /** every triangle the scripts made: the whole bay (copies and shell too), the ball and the armour */
  total = 0;
  floorMat = new MeshStandardMaterial({ color: new Color(1, 1, 1), roughness: 0.92, metalness: 0, transparent: true });
  labelMat = new MeshBasicMaterial({ color: new Color(0.92, 0.92, 0.92), transparent: true, depthWrite: false });
  private clock = 0;

  static async build(): Promise<Grid> {
    const grid = new Grid();
    const bits: { spec: Spec & { at: number }; parts: Bit[][] }[] = [];
    // the bay's meshes as the game holds them (the hoop's are moved into the board's group: world/court.ts)
    const meshes: Mesh[] = [];
    const cg = Court.group;
    if (cg) {
      cg.updateMatrixWorld(true);
      for (const top of [cg.children[0], Court.head]) top?.traverse((o: Object3D) => { const m = o as Mesh; if (m.isMesh && m.geometry?.attributes.position) meshes.push(m); });
    }
    const pieces: Piece[] = [];
    for (const m of meshes) {
      const name = owner(m);
      grid.total += trisOf(m.geometry);
      if (MERGED.test(name) && m.geometry.attributes.position.count > 3) { pieces.push(...split(m, name)); await breathe(); }
      else pieces.push(whole(m, name));
    }
    for (const spec of SPECS) {
      const parts: Bit[][] = [];
      for (const rule of spec.parts) {
        const got = pieces.filter((p) => !p.taken && rule(p));
        for (const p of got) p.taken = true;
        // (one cut per mesh: its pieces' triangles together)
        const by = new Map<Mesh, Piece[]>();
        for (const p of got) { const l = by.get(p.mesh) ?? []; l.push(p); by.set(p.mesh, l); }
        const part: Bit[] = [];
        for (const [mesh, ps] of by) {
          const all = ps.some((p) => p.tris === null) ? null : ps.flatMap((p) => p.tris!);
          const geo = cut(mesh.geometry, all);
          geo.applyMatrix4(mesh.matrixWorld);
          part.push({ geo, mat: mesh.material as Material, m: new Matrix4(), owned: true });
        }
        if (part.length) parts.push(part);
      }
      if (parts.length) bits.push({ spec, parts });
    }
    for (const { spec, parts } of bits) {
      grid.tiles[spec.at] = new Tile(spec.name, parts, spec);
      await breathe();
    }
    // the ball (tools/blender/ball.py): its own geometry and surface, shared
    if (Ball.mesh) {
      grid.total += trisOf(Ball.mesh.geometry);
      grid.tiles[26] = new Tile('Basketball', [[{ geo: Ball.mesh.geometry, mat: Ball.mesh.material as Material, m: new Matrix4(), owned: false }]], {});
    }
    // Rook's armour (tools/blender/armor.py), as it was bound to him, painted from its own pictures
    const armor = Game.rival?.body.armor;
    if (armor) {
      const geo = armor.geometry.clone();
      geo.applyMatrix4(armor.bindMatrix);
      for (const k of Object.keys(geo.attributes)) if (k === 'skinIndex' || k === 'skinWeight') geo.deleteAttribute(k);
      geo.morphAttributes = {};
      const was = armor.material as MeshStandardMaterial;
      const mat = new MeshStandardMaterial({
        map: was.map, normalMap: was.normalMap, roughnessMap: was.roughnessMap, metalnessMap: was.metalnessMap, emissiveMap: was.emissiveMap,
        emissive: new Color(was.emissiveMap ? 1 : 0, was.emissiveMap ? 1 : 0, was.emissiveMap ? 1 : 0), roughness: was.roughness, metalness: was.metalness,
      });
      grid.total += trisOf(geo);
      grid.tiles[27] = new Tile('Rook’s armour', [[{ geo, mat, m: new Matrix4(), owned: true }]], {});
    }
    grid.tiles = grid.tiles.filter(Boolean);
    grid.lay();
    return grid;
  }

  private lay(): void {
    const n = this.tiles.length, rows = Math.ceil(n / COLS), eye = new Vector3(...SHEET.p);
    const reach = (z: number): number => eye.distanceTo(_v.set(0, 0, z));
    const ks: number[] = [], mids: number[] = [];
    let edge = BACK_EDGE, far = 0;
    for (let r = 0; r < rows; r++) {
      let k = 1;
      for (let i = 0; i < 4; i++) k = r === 0 ? 1 : reach(edge + (PITCH_Z * k) / 2) / far;
      if (r === 0) far = reach(edge + PITCH_Z / 2);
      ks.push(k); mids.push(edge + (PITCH_Z * k) / 2);
      edge += PITCH_Z * k;
    }
    const front = edge;
    this.tiles.forEach((t, i) => {
      const r = Math.floor(i / COLS), c = i % COLS, inRow = Math.min(COLS, n - r * COLS), k = ks[r];
      t.row = r; t.col = c; t.k = k;
      t.scale *= k; t.size.multiplyScalar(k); t.root.scale.setScalar(k);
      t.cell.set(MID.x + (c - (inRow - 1) / 2) * PITCH_X * k, FLOOR_Y, mids[r]);
      t.at.set(t.cell.x, FLOOR_Y, t.cell.z + BACK * k + t.size.z / 2);
      t.root.position.copy(t.at);
      this.group.add(t.root);
    });
    const W = COLS * PITCH_X + 0.6, D = front - BACK_EDGE + 0.5, MZ = (front + BACK_EDGE) / 2, PX = 160;
    const fc = document.createElement('canvas');
    fc.width = Math.round(W * PX); fc.height = Math.round(D * PX);
    const g = fc.getContext('2d')!;
    const fx = (x: number): number => (x - (MID.x - W / 2)) * PX, fz = (z: number): number => (z - (MZ - D / 2)) * PX;
    g.fillStyle = '#08090b';
    ks.forEach((k, r) => {
      const half = (COLS * PITCH_X * k) / 2 + 0.3, top = r === 0 ? BACK_EDGE - 0.25 : mids[r] - (PITCH_Z * k) / 2, bottom = mids[r] + (PITCH_Z * k) / 2 + (r === rows - 1 ? 0.25 : 0);
      g.fillRect(fx(MID.x - half), fz(top), half * 2 * PX, (bottom - top) * PX);
    });
    for (const t of this.tiles) {
      const k = t.k, x = fx(t.cell.x - (PITCH_X * k) / 2 + 0.08), y = fz(t.cell.z - (PITCH_Z * k) / 2 + 0.06), w = (PITCH_X * k - 0.16) * PX, h = (PITCH_Z * k - 0.12) * PX;
      g.fillStyle = '#101216'; g.strokeStyle = '#1d2027'; g.lineWidth = 2;
      g.beginPath(); g.roundRect(x, y, w, h, 0.06 * PX); g.fill(); g.stroke();
    }
    this.floorMat.map = texture(fc);
    const floor = new Mesh(new PlaneGeometry(W, D).rotateX(-Math.PI / 2), this.floorMat);
    floor.position.set(MID.x, FLOOR_Y, MZ);
    floor.receiveShadow = true;
    this.group.add(floor);
    // the words: every tile's in one picture, one draw
    const per = 2, lc = document.createElement('canvas');
    lc.width = LW * per; lc.height = LH * Math.ceil(n / per);
    const lg = lc.getContext('2d')!;
    const planes: BufferGeometry[] = [];
    this.tiles.forEach((t, i) => {
      const cx = (i % per) * LW, cy = Math.floor(i / per) * LH;
      this.widths.set(t, label(lg, cx, cy, t.lines()));
      const p = new PlaneGeometry(LABEL_W, LABEL_H).translate(0, LABEL_H / 2, 0).rotateX(-LABEL_LEAN).scale(t.k, t.k, t.k);
      const uv = p.attributes.uv;
      for (let k = 0; k < uv.count; k++) uv.setXY(k, (cx + uv.getX(k) * LW) / lc.width, 1 - (cy + (1 - uv.getY(k)) * LH) / lc.height);
      p.translate(t.cell.x, FLOOR_Y + 0.004, t.cell.z + LABEL_FOOT * t.k);
      planes.push(p);
    });
    this.labelMat.map = texture(lc);
    const words = new Mesh(mergeGeometries(planes) ?? planes[0], this.labelMat);
    words.renderOrder = 3;
    this.group.add(words);
  }

  private namePoint(t: Tile, u: number, v: number, out: Vector3): Vector3 {
    const k = t.k, back = (1 - v) * LABEL_D * k, up = (1 - v) * LABEL_UP * k;
    return out.set(t.cell.x + (u - 0.5) * LABEL_W * k, FLOOR_Y + 0.004 + up, t.cell.z + LABEL_FOOT * k - back);
  }

  override check(cam: Camera, W: number, H: number, clear: Rect): string[] {
    const out: string[] = [], eye = cam.getWorldPosition(new Vector3()), ray = new Ray(), hit = new Vector3();
    const toPx = (p: Vector3): [number, number] => { const q = p.clone().project(cam); return [(q.x * 0.5 + 0.5) * W, (-q.y * 0.5 + 0.5) * H]; };
    const boxes = this.tiles.map((t) => new Box3(
      new Vector3(t.at.x - t.size.x / 2, t.root.position.y, t.at.z - t.size.z / 2),
      new Vector3(t.at.x + t.size.x / 2, t.root.position.y + t.size.y, t.at.z + t.size.z / 2),
    ));
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    const edge = (p: Vector3): void => { const [x, y] = toPx(p); x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); };
    for (const b of boxes) for (let i = 0; i < 8; i++) edge(_v.set(i & 1 ? b.max.x : b.min.x, i & 2 ? b.max.y : b.min.y, i & 4 ? b.max.z : b.min.z));
    this.tiles.forEach((t) => {
      const w = this.nameWidth(t);
      for (const [u, v] of [[0.5 - w / 2, 0], [0.5 + w / 2, 0], [0.5 - w / 2, 1], [0.5 + w / 2, 1]]) edge(this.namePoint(t, u, v, _v));
      const [, top] = toPx(this.namePoint(t, 0.5, NAME_TOP, _v)), [, bottom] = toPx(this.namePoint(t, 0.5, NAME_BOTTOM, _v));
      const px = ((bottom - top) * 1080) / H;
      if (px < NAME_PX) out.push(`${t.name}: name ${px.toFixed(1)} px tall`);
      const blocked = new Set<string>();
      for (let a = 0; a <= 6; a++) for (let b = 0; b <= 3; b++) {
        const p = this.namePoint(t, 0.5 - w / 2 + (w * a) / 6, NAME_TOP + ((NAME_BOTTOM - NAME_TOP) * b) / 3, new Vector3());
        const d = p.distanceTo(eye);
        ray.set(eye, p.clone().sub(eye).normalize());
        boxes.forEach((bx, j) => { if (ray.intersectBox(bx, hit) && hit.distanceTo(eye) < d - 0.01) blocked.add(this.tiles[j].name); });
      }
      for (const by of blocked) out.push(`${t.name}: name behind ${by}`);
    });
    if (x0 < clear.x - 2 || x1 > clear.x + clear.w + 2 || y0 < clear.y - 2 || y1 > clear.y + clear.h + 2) {
      out.push(`sheet leaves the clear region (${Math.round(x0)},${Math.round(y0)} to ${Math.round(x1)},${Math.round(y1)})`);
    }
    return out;
  }

  private nameWidth(t: Tile): number {
    return this.widths.get(t) ?? 1;
  }

  setMode(m: GridMode): void {
    if (m === this.mode) return;
    this.mode = m;
    // (a wave across the sheet, from the back corner)
    for (const t of this.tiles) t.wait = (t.row + t.col) * 0.045;
  }

  /** A view of one tile, from in front and a little above. */
  shotOf(i: number): Shot {
    const t = this.tiles[i];
    const h = Math.max(t.size.y, 0.3);
    return { p: [t.at.x + 0.25, FLOOR_Y + h + 1.25, t.cell.z + 2.45], a: [t.at.x, FLOOR_Y + h * 0.5 + 0.12, (t.at.z + t.cell.z + LABEL0 * t.k) / 2], fov: 36, drift: 0.6 };
  }

  /** Bring a tile forward (-1: none), and fly to it, or back to the whole sheet. */
  choose(i: number, fly = true): void {
    if (i === this.picked) return;
    this.picked = i;
    if (fly) Bus.fly(i >= 0 ? this.shotOf(i) : SHEET);
  }

  /** A click on the hall: a tile (or its words) brings it forward; again, or the floor, goes back to the sheet. */
  pick(ray: Raycaster): boolean {
    if (!this.group.visible) return false;
    let best = -1, near = Infinity;
    this.tiles.forEach((t, i) => {
      const y = t.root.position.y, hw = Math.max(t.size.x / 2, 0.25) + 0.08, hd = Math.max(t.size.z / 2, 0.25) + 0.08;
      for (const b of [
        _b.set(_v.set(t.at.x - hw, y, t.at.z - hd), new Vector3(t.at.x + hw, y + t.size.y + 0.08, t.at.z + hd)),
        new Box3(new Vector3(t.cell.x - (LABEL_W * t.k) / 2, FLOOR_Y - 0.01, t.cell.z + LABEL0 * t.k), new Vector3(t.cell.x + (LABEL_W * t.k) / 2, FLOOR_Y + LABEL_UP * t.k + 0.02, t.cell.z + LABEL1 * t.k)),
      ]) {
        const hit = ray.ray.intersectBox(b, new Vector3());
        if (hit) { const d = hit.distanceTo(ray.ray.origin); if (d < near) { near = d; best = i; } }
      }
    });
    if (best >= 0) { this.choose(best === this.picked ? -1 : best); return true; }
    if (this.picked >= 0) { this.choose(-1); return true; }
    return false;
  }

  apply(k: number): void {
    this.floorMat.opacity = k; this.labelMat.opacity = k;
    for (const t of this.tiles) {
      const x = t.mix;
      t.wireMat.uniforms.uOp.value = k * x.wire;
      t.clayMat.opacity = k * x.clay;
      t.paint.visible = x.paint > 0.002;
      t.clay.visible = k * x.clay > 0.002;
      t.wire.visible = k * x.wire > 0.002;
      t.clayMat.depthWrite = x.clay > 0.5;
      // (its own surfaces cannot fade: it rises out of the floor instead)
      t.root.position.y = t.at.y + t.lift - 0.35 * t.size.y * (1 - k);
      t.spin.rotation.y = t.yaw;
    }
  }

  override frame(dt: number): void {
    this.clock += dt;
    const s = Math.min(1, dt * 5), e = Math.min(1, dt * 4);
    this.tiles.forEach((t, i) => {
      if (t.wait > 0) t.wait -= dt;
      else for (const m of ['wire', 'clay', 'paint'] as const) t.mix[m] += ((this.mode === m ? 1 : 0) - t.mix[m]) * s;
      // the one brought forward: lifted a little and turned to three-quarters, rocking slowly
      const on = i === this.picked;
      t.lift += ((on ? 0.16 : 0) - t.lift) * e;
      t.yaw += ((on ? 0.55 + 0.3 * Math.sin(this.clock * 0.7) : 0) - t.yaw) * e;
    });
  }
}
