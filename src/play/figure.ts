// A body. Every character's model is rigged by tools/blender/rig-chibi.py with fifteen joints, every one square to the
// world as he rests, so a pose is simple to state: where the hips are and how they lean, how the trunk and head turn,
// and where each hand and foot should be. Arms and legs are then bent to reach (two bones and a place to get to has
// one answer, once you say which way the elbow or knee points).
//
// A face is not modelled: eyes, brows, mouth and beard are pictures (the character's face.png) laid on the front of
// the head by the shader, from where each point of the head was before any pose moved it. Which picture is a number,
// so a blink costs nothing. Clothes get their weave the same way: jersey mesh, towelling wristbands, canvas shoes.
//
// His own frame: x to his left, y up, z the way he faces; the ground under his feet is y = 0.
import { BackSide, Bone, Color, Euler, Group, Matrix4, MeshBasicMaterial, Quaternion, ShaderChunk, SkinnedMesh, Vector3, Vector4, type MeshStandardMaterial, type Texture } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Character } from '../cast/types';
import { Visor, VISOR_GLSL } from '../cast/visor';
import { Keeper } from '../cast/keepout';
import { Ball } from './ball';
import { scene } from '../engine/post';
import { after, fetchTile, head, picture, rework } from '../engine/surfaces';
import { clamp } from '../core/math';
import { Clips, type Moment } from './clips';
import { HERO_GLSL, HeroLight } from './herolight';

type V3 = [number, number, number];
interface RigFile {
  height: number;
  joints: Record<string, V3>;
  /** each hand's palm middle, its furthest point, and which way its palm faces as it rests */
  hands: { L: { c: V3; tip: V3; palm?: V3 }; R: { c: V3; tip: V3; palm?: V3 } };
  head: { min: V3; max: V3; nose: V3 };
  toe: { L: V3; R: V3 };
}
const JOINTS = ['hips', 'torso', 'head', 'armL', 'foreL', 'handL', 'armR', 'foreR', 'handR', 'legL', 'shinL', 'footL', 'legR', 'shinR', 'footR'] as const;
type Joint = (typeof JOINTS)[number];

/** What the body is asked to do this frame. Places are in his own frame. */
export class Pose {
  /** the hips, from where they rest */
  hip = new Vector3();
  /** how the hips lean: x forward, y a turn to his left, z a tip to his right (rad) */
  lean = new Vector3();
  /** the trunk on the hips, and the head on the trunk, the same way */
  spine = new Vector3(); head = new Vector3();
  /** the middle of each palm */
  handL = new Vector3(); handR = new Vector3();
  /** which way each elbow points, each hand's fingers point, each palm faces */
  elbowL = new Vector3(); elbowR = new Vector3(); fingL = new Vector3(); fingR = new Vector3(); palmL = new Vector3(); palmR = new Vector3();
  /** each ankle, which way each knee points, and each foot's toes down (+) or up (rad) */
  footL = new Vector3(); footR = new Vector3(); kneeL = new Vector3(); kneeR = new Vector3(); toeL = 0; toeR = 0;
  /** how far past its own length an arm may stretch to reach (1: not at all) */
  reach = 1;

  copy(o: Pose): this {
    for (const k of VECS) this[k].copy(o[k]);
    this.toeL = o.toeL; this.toeR = o.toeR; this.reach = o.reach;
    return this;
  }
  /** Move this pose a share `t` of the way to another. */
  mix(o: Pose, t: number): this {
    if (t <= 0) return this;
    for (const k of VECS) this[k].lerp(o[k], t);
    this.toeL += (o.toeL - this.toeL) * t; this.toeR += (o.toeR - this.toeR) * t; this.reach += (o.reach - this.reach) * t;
    return this;
  }
}
const VECS = ['hip', 'lean', 'spine', 'head', 'handL', 'handR', 'elbowL', 'elbowR', 'fingL', 'fingR', 'palmL', 'palmR', 'footL', 'footR', 'kneeL', 'kneeR'] as const;

const _x = new Vector3(), _y = new Vector3(), _z = new Vector3(), _m = new Matrix4(), _e = new Euler(0, 0, 0, 'YXZ');
/** The turn that stands x along `dir` and y as near `side` as it can be. */
function basis(out: Quaternion, dir: Vector3, side: Vector3): Quaternion {
  _x.copy(dir).normalize();
  _y.copy(side).addScaledVector(_x, -side.dot(_x));
  if (_y.lengthSq() < 1e-8) { _y.set(0, 0, 1).addScaledVector(_x, -_x.z); if (_y.lengthSq() < 1e-8) _y.set(1, 0, 0); }
  _y.normalize(); _z.crossVectors(_x, _y);
  return out.setFromRotationMatrix(_m.makeBasis(_x, _y, _z));
}
/** A bone as it rests: the way it runs and the way its bend (or its palm) faces. `aim` gives the turn that points it somewhere else. */
class Rest {
  inv = new Quaternion();
  constructor(dir: Vector3, side: Vector3) { basis(this.inv, dir, side).invert(); }
  aim(out: Quaternion, dir: Vector3, side: Vector3): Quaternion { return basis(out, dir, side).multiply(this.inv); }
}
const euler = (out: Quaternion, v: Vector3): Quaternion => out.setFromEuler(_e.set(v.x, v.y, v.z, 'YXZ'));

const _d = new Vector3(), _p = new Vector3();
/** Two bones, `l1` then `l2` long, from `a` to `c`, bending the way `pole` points: where the joint between them is. Leaves the bend's own direction in `bendDir`. */
const bendDir = new Vector3();
function bend(out: Vector3, a: Vector3, c: Vector3, l1: number, l2: number, pole: Vector3): void {
  _d.subVectors(c, a);
  const d = clamp(_d.length(), Math.abs(l1 - l2) + 1e-3, l1 + l2 - 1e-4);
  _d.normalize();
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d), out_ = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  _p.copy(pole).addScaledVector(_d, -pole.dot(_d));
  if (_p.lengthSq() < 1e-8) _p.set(0, 0, 1).addScaledVector(_d, -_d.z);
  _p.normalize(); bendDir.copy(_p);
  out.copy(a).addScaledVector(_d, along).addScaledVector(_p, out_);
}

const BACK = new Vector3(0, 0, -1), FRONT = new Vector3(0, 0, 1);
const qH = new Quaternion(), qT = new Quaternion(), qA = new Quaternion(), qF = new Quaternion(), qW = new Quaternion(), qI = new Quaternion(), qS = new Quaternion(), qR = new Quaternion();
const vS = new Vector3(), vE = new Vector3(), vW = new Vector3(), vT = new Vector3(), vHip = new Vector3(), vTorso = new Vector3(), vK = new Vector3(), vA = new Vector3();
const vN = new Vector3(), vF = new Vector3(), vP = new Vector3(), DOWN = new Vector3(0, -1, 0), UP = new Vector3(0, 1, 0), vBall = new Vector3();
/** How a recorded arm is fitted to him: the least his upper arm is held out from his side (its line's share across),
 *  the most a forearm may point in across his front (the same), the most a wrist bends from its forearm (rad), and
 *  how far round the middle of his palm his fist reaches (m), to keep it out of his trunk. */
const ABDUCT = 0.16, ACROSS = 0.3, WRIST = 0.5, FIST = 0.05;
/** how far under his neck (as he rests) the middle of a pumping fist may come up to (m): to his chest, as his chin is
 *  only just over his neck and a fist up there, seen from in front, is over his mouth */
const CHIN = 0.14;
/** how finely his trunk is measured, up and down (m) */
const GIRTH = 0.04;
/** Turn `v` towards `to` (both unit long) by `angle`; `side` says which way when the two lie on one line. */
function towards(v: Vector3, to: Vector3, angle: number, side: Vector3): Vector3 {
  vN.crossVectors(v, to);
  if (vN.lengthSq() < 1e-8) vN.crossVectors(v, side);
  if (vN.lengthSq() < 1e-8) return v;
  return v.applyQuaternion(qR.setFromAxisAngle(vN.normalize(), angle));
}

const f = (n: number): string => n.toFixed(4);

export class Figure {
  root = new Group();
  mesh = null as unknown as SkinnedMesh;
  bone = {} as Record<Joint, Bone>;
  /** where each joint rests, and each palm's middle */
  at = {} as Record<Joint, Vector3>;
  palm = { L: new Vector3(), R: new Vector3() };
  rest = {} as Record<string, Rest>;
  /** the face he wears: which eyes, brows and mouth (their places in the sheet's rows) */
  face = new Vector4(0, 0, 0, 0);
  /** a pose of standing still, arms down: where every pose starts from */
  stand = new Pose();
  upper = 0; lower = 0; thigh = 0; shin = 0;
  /** how big his trunk is, as he rests, at every GIRTH of height from the bottom of his hips (`y0`): how far it reaches
   *  to either side, to the front and to the back (0 where there is none) */
  girth = { y0: 0, side: [] as number[], front: [] as number[], back: [] as number[] };
  /** how tall he stands (m) */
  height = 1.5;
  /** the drawn look: how far his light and shade are a step and not a slope (0: none .. 1), and the line round him */
  look = { uToon: { value: 0 }, uLine: { value: 0.0042 } };
  /** his own fill and rim, travelling with the eye (herolight.ts) */
  lit = new HeroLight();
  line = null as unknown as SkinnedMesh;
  /** his armour, if he wears any (a second skin of hard plates, each held by one bone), and the line round it */
  armor: SkinnedMesh | null = null; armorLine: SkinnedMesh | null = null;
  /** his visor's face, if it is a screen (visor.ts) */
  visor: Visor | null = null;
  /** what keeps his arms out of his own armour, if he says what to keep them out of (cast/keepout.ts); each hand's furthest point as he rests */
  keeper: Keeper | null = null; tipAt = { L: new Vector3(), R: new Vector3() };

  constructor(readonly who: Character) {}

  async load(): Promise<void> {
    const who = this.who, from = `assets/cast/${who.id}/`;
    const [gltf, rig, atlas] = await Promise.all([
      new GLTFLoader().loadAsync(from + 'model.glb'),
      fetch(from + 'rig.json').then((r) => r.json() as Promise<RigFile>),
      who.face ? picture(from + 'face.png', true, false) : null,
      fetchTile('jersey'), fetchTile('terry'), fetchTile('canvas'),
      Clips.load(),
    ]);
    const cloth = { jersey: (await fetchTile('jersey')).c, terry: (await fetchTile('terry')).c, canvas: (await fetchTile('canvas')).c };
    gltf.scene.traverse((o) => {
      if ((o as Bone).isBone && (JOINTS as readonly string[]).includes(o.name)) this.bone[o.name as Joint] = o as Bone;
      if ((o as SkinnedMesh).isSkinnedMesh) { if (o.name === 'armor') this.armor = o as SkinnedMesh; else this.mesh = o as SkinnedMesh; }
    });
    for (const j of JOINTS) {
      if (!this.bone[j]) throw new Error(`the player has no ${j}`);
      this.at[j] = new Vector3(...rig.joints[j]);
    }
    this.palm.L.set(...rig.hands.L.c); this.palm.R.set(...rig.hands.R.c); this.height = rig.height;
    this.tipAt.L.set(...rig.hands.L.tip); this.tipAt.R.set(...rig.hands.R.tip);
    if (who.keepOut) this.keeper = new Keeper(who.keepOut, this.at, this.palm, this.tipAt, this.root, Ball);
    const A = this.at, dir = (a: Vector3, b: Vector3): Vector3 => b.clone().sub(a);
    // (which way each palm faces as it rests: a hand is turned from there, so a pose's "palm in" is palm in)
    const faces = { L: new Vector3(...(rig.hands.L.palm ?? [0, 0, -1])), R: new Vector3(...(rig.hands.R.palm ?? [0, 0, -1])) };
    for (const s of ['L', 'R'] as const) {
      this.rest['arm' + s] = new Rest(dir(A[`arm${s}`], A[`fore${s}`]), BACK);
      this.rest['fore' + s] = new Rest(dir(A[`fore${s}`], A[`hand${s}`]), BACK);
      this.rest['hand' + s] = new Rest(dir(A[`hand${s}`], this.palm[s]), faces[s]);
      this.rest['leg' + s] = new Rest(dir(A[`leg${s}`], A[`shin${s}`]), FRONT);
      this.rest['shin' + s] = new Rest(dir(A[`shin${s}`], A[`foot${s}`]), FRONT);
    }
    this.upper = (A.armL.distanceTo(A.foreL) + A.armR.distanceTo(A.foreR)) / 2; this.lower = (A.foreL.distanceTo(A.handL) + A.foreR.distanceTo(A.handR)) / 2;
    this.thigh = (A.legL.distanceTo(A.shinL) + A.legR.distanceTo(A.shinR)) / 2; this.shin = (A.shinL.distanceTo(A.footL) + A.shinR.distanceTo(A.footR)) / 2;
    // his trunk's size at each height, from what of his skin goes with the hips and trunk
    const geo = this.mesh.geometry, at = geo.attributes.position, bi = geo.attributes.skinIndex, bw = geo.attributes.skinWeight;
    const trunk = [this.bone.hips, this.bone.torso].map((b) => this.mesh.skeleton.bones.indexOf(b)), G = this.girth;
    G.y0 = A.hips.y - 0.1;
    const rows = Math.ceil((A.head.y - G.y0) / GIRTH);
    G.side = new Array<number>(rows).fill(0); G.front = new Array<number>(rows).fill(0); G.back = new Array<number>(rows).fill(0);
    for (let i = 0; i < at.count; i++) {
      let w = 0;
      for (let k = 0; k < 4; k++) if (trunk.includes(bi.getComponent(i, k))) w += bw.getComponent(i, k);
      const r = Math.floor((at.getY(i) - G.y0) / GIRTH);
      if (w < 0.6 || r < 0 || r >= rows) continue;
      G.side[r] = Math.max(G.side[r], Math.abs(at.getX(i))); G.front[r] = Math.max(G.front[r], at.getZ(i)); G.back[r] = Math.min(G.back[r], at.getZ(i));
    }

    const st = this.stand;
    st.handL.copy(this.palm.L); st.handR.copy(this.palm.R);
    st.elbowL.set(0.25, -0.1, -1); st.elbowR.set(-0.25, -0.1, -1);
    st.fingL.copy(dir(A.handL, this.palm.L)).normalize(); st.fingR.copy(dir(A.handR, this.palm.R)).normalize();
    st.palmL.copy(faces.L); st.palmR.copy(faces.R);
    st.footL.copy(A.footL); st.footR.copy(A.footR);
    st.kneeL.set(0.18, 0, 1); st.kneeR.set(-0.18, 0, 1);

    // ---- what he is made of
    const mat = this.mesh.material as MeshStandardMaterial;
    mat.envMapIntensity = 0.6; mat.metalness = 0; mat.metalnessMap = null; mat.normalScale.setScalar(0.8);
    const F = who.face, spot = (y: number, w: number, h: number): string => `${f(y)}, vec2(${f(w)}, ${f(h)})`;
    rework(mat, 'figure-' + who.id, (s) => {
      Object.assign(s.uniforms, { tFace: { value: atlas }, uFace: { value: this.face }, uNose: { value: new Vector3(...rig.head.nose) }, tJersey: { value: cloth.jersey }, tTerry: { value: cloth.terry }, tCanvas: { value: cloth.canvas }, uRim: { value: new Color(1.0, 0.62, 0.42) } });
      Object.assign(s.uniforms, this.look, this.lit.uniforms);
      s.fragmentShader = head(s.fragmentShader, HERO_GLSL.head);
      s.fragmentShader = after(s.fragmentShader, '#include <lights_fragment_end>', HERO_GLSL.light);
      // light and shade as a step with a soft edge (the drawn look), found from his own shape and not from the weave
      // on it. Only what he scatters is stepped: what he mirrors keeps the light's true slope, or it would flare.
      const lights = ShaderChunk.lights_physical_pars_fragment, at = lights.indexOf('void RE_Direct_Physical'), was = 'reflectedLight.directDiffuse += irradiance *';
      if (at < 0 || lights.indexOf(was, at) < 0) throw new Error('the lighting shader is not as expected');
      s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_pars_fragment>',
        lights.slice(0, at) + lights.slice(at).replace(was, 'reflectedLight.directDiffuse += mix(irradiance, directLight.color*(0.8*smoothstep(-0.02, 0.2, dot(toonN, directLight.direction))), uToon) *'));
      s.fragmentShader = after(s.fragmentShader, '#include <normal_fragment_begin>', 'toonN = normal;');
      s.vertexShader = head(s.vertexShader, 'varying vec3 vRest; varying vec3 vRestN;');
      s.vertexShader = after(s.vertexShader, '#include <begin_vertex>', 'vRest = position; vRestN = normal;');
      s.fragmentShader = head(s.fragmentShader, /* glsl */ `
        varying vec3 vRest; varying vec3 vRestN;
        uniform sampler2D tFace, tJersey, tTerry, tCanvas; uniform vec4 uFace; uniform vec3 uNose; uniform vec3 uRim; uniform float uToon;
        vec3 toonN;
        // one cell of the face atlas (8 across, 4 down), laid on the front of the head about a middle, so wide and so high
        vec4 feature(vec2 cell, float y, vec2 size) {
          vec2 uv = (vRest.xy - vec2(uNose.x, uNose.y + y))/size + 0.5;
          float inside = step(0., uv.x)*step(uv.x, 1.)*step(0., uv.y)*step(uv.y, 1.);
          uv = clamp(uv, 0.006, 0.994);
          vec4 c = texture2D(tFace, vec2((cell.x + uv.x)/8., 1. - (cell.y + 1. - uv.y)/4.));
          return vec4(c.rgb, c.a*inside);
        }
        // a weave laid on from three sides, by where each point was at rest
        float weave(sampler2D t, float scale) {
          vec3 w = pow(abs(normalize(vRestN)), vec3(4.)); w /= w.x + w.y + w.z;
          vec3 p = vRest*scale;
          return dot(texture2D(t, p.yz).rgb*w.x + texture2D(t, p.zx).rgb*w.y + texture2D(t, p.xy).rgb*w.z, vec3(0.3333));
        }`);
      s.fragmentShader = after(s.fragmentShader, '#include <map_fragment>', /* glsl */ `
        vec3 base = diffuseColor.rgb;
        float hi = max(base.r, max(base.g, base.b)), lo = min(base.r, min(base.g, base.b));
        // what each point is, told from its colour and where it is on him
        ${who.cloth}
        float cloth = clamp(knit + band + shoe, 0., 1.);
        float wv = knit*weave(tJersey, 9.)/0.62 + band*weave(tTerry, 7.)/0.6 + shoe*weave(tCanvas, 8.)/0.72;
        float relief = mix(1., wv, cloth);
        diffuseColor.rgb = base*mix(1., 0.55 + 0.5*relief, cloth);
        // his face
        float front = smoothstep(0.02, 0.07, vRest.z)*smoothstep(0.1, 0.45, normalize(vRestN).z)*step(uNose.y - 0.13, vRest.y);
        vec4 f;${F ? `
        ${F.beard ? `f = feature(vec2(0., 3.), ${spot(...F.beard)}); diffuseColor.rgb = mix(diffuseColor.rgb, f.rgb, f.a*front);` : ''}
        f = feature(vec2(uFace.z, 2.), ${spot(...F.mouth)}); diffuseColor.rgb = mix(diffuseColor.rgb, f.rgb, f.a*front);
        f = feature(vec2(uFace.x, 0.), ${spot(...F.eyes)}); diffuseColor.rgb = mix(diffuseColor.rgb, f.rgb, f.a*front);
        f = feature(vec2(uFace.y, 1.), ${spot(...F.brows)}); diffuseColor.rgb = mix(diffuseColor.rgb, f.rgb, f.a*front);` : ''}`);
      s.fragmentShader = after(s.fragmentShader, '#include <roughnessmap_fragment>', 'roughnessFactor = mix(clamp(roughnessFactor, 0.5, 0.8), 0.92, cloth);');
      s.fragmentShader = after(s.fragmentShader, '#include <normal_fragment_maps>', /* glsl */ `
        // the weave's relief: its light and dark read as high and low, and the surface is tipped to suit
        vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
        vec3 r1 = cross(sy, normal), r2 = cross(normal, sx); float det = dot(sx, r1);
        vec3 grad = sign(det)*(dFdx(relief)*r1 + dFdy(relief)*r2);
        normal = normalize(abs(det)*normal - grad*0.0035*cloth);`);
      s.fragmentShader = after(s.fragmentShader, '#include <emissivemap_fragment>', /* glsl */ `
        // a soft edge of light, as on felt or clay held up to a window
        float edge = pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 3.);
        totalEmissiveRadiance += diffuseColor.rgb*uRim*edge*mix(0.55, 1.1, cloth);`);
    });
    this.mesh.castShadow = true; this.mesh.receiveShadow = true; this.mesh.frustumCulled = false;
    const _hd = new Vector3();
    this.mesh.onBeforeRender = (_r, sc) => { this.lit.frame(sc, this.root.getWorldPosition(_hd).setY(this.root.position.y + 1.15), this.look.uToon.value); };
    // the line round him: his own skin again, a little larger, seen only from inside, in a dark of each part's own colour
    const ink = new MeshBasicMaterial({ map: mat.map, color: new Color(0.2, 0.13, 0.12), side: BackSide });
    rework(ink, 'figure-line', (s) => {
      s.uniforms.uLine = this.look.uLine;
      s.vertexShader = head(s.vertexShader, 'uniform float uLine;');
      // (as wide on the screen from across the court as from close by, near enough)
      s.vertexShader = after(s.vertexShader, '#include <skinning_vertex>', 'transformed += normalize(objectNormal)*uLine*max(1., -(modelViewMatrix*vec4(transformed, 1.)).z*0.2);');
    });
    this.line = new SkinnedMesh(this.mesh.geometry, ink);
    this.line.bind(this.mesh.skeleton, this.mesh.bindMatrix);
    this.line.frustumCulled = false; this.line.visible = false;
    this.mesh.parent!.add(this.line);
    if (this.armor) this.plates(this.armor);
    this.root.add(gltf.scene);
    scene.add(this.root);
    this.solve(this.stand);
  }

  /** His armour: painted metal in the same drawn look as his skin, its light stepped and its highlight a crisp spot;
   *  paint, gloss and metal from its atlas, its lights from the atlas's emission, and a line round every plate. */
  private plates(armor: SkinnedMesh): void {
    const mat = armor.material as MeshStandardMaterial;
    mat.envMapIntensity = 0.8; mat.emissive.setScalar(1); mat.emissiveIntensity = this.who.armor?.glow ?? 2;
    // its detail (seams, fasteners, stencils, labels, wear) from a picture on its second uvs; and a visor that is a screen
    const detail = { value: null as Texture | null }, box = this.who.armor?.visor;
    void picture(`assets/cast/${this.who.id}/armor-detail.png`, false, false).then((t) => { detail.value = t; });
    const visor = box ? new Visor(this, box) : null;
    if (visor) { armor.onBeforeRender = () => visor.frame(); this.visor = visor; }
    rework(mat, 'figure-armor', (s) => {
      Object.assign(s.uniforms, { uRim: { value: new Color(1.0, 0.62, 0.42) }, tDetail: detail }, this.look, this.lit.uniforms, visor ? visor.uniforms : {});
      s.vertexShader = head(s.vertexShader, 'attribute vec2 uv1; varying vec2 vD;');
      s.vertexShader = after(s.vertexShader, '#include <uv_vertex>', 'vD = vec2(uv1.x, 1. - uv1.y);');
      s.fragmentShader = head(s.fragmentShader, HERO_GLSL.head + ' uniform vec3 uRim; uniform float uToon; vec3 toonN; uniform sampler2D tDetail; varying vec2 vD; vec4 det; float vis;' + (visor ? VISOR_GLSL.head : ''));
      // (r ink, g the paint worn through to metal, b orange paint, a cream label stock; none of it on the visor)
      s.fragmentShader = after(s.fragmentShader, '#include <map_fragment>', /* glsl */ `
        vis = ${visor ? 'step(uVRect.x, vD.x)*step(vD.x, uVRect.z)*step(uVRect.y, vD.y)*step(vD.y, uVRect.w)' : '0.'};
        det = texture2D(tDetail, vD)*(1. - vis);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.75, 0.107, 0.006), det.b);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.71, 0.64, 0.45), det.a);
        diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.5, 0.48, 0.44), det.g);
        diffuseColor.rgb *= 1. - 0.84*det.r;`);
      s.fragmentShader = after(s.fragmentShader, '#include <metalnessmap_fragment>', /* glsl */ `
        roughnessFactor = mix(mix(mix(roughnessFactor, 0.62, det.a), 0.26, det.g), 0.85, det.r*0.5);
        metalnessFactor = mix(metalnessFactor*(1. - det.a), 0.9, det.g);`);
      // (seams and stencils sunk a little: the light catches their edges)
      s.fragmentShader = after(s.fragmentShader, '#include <normal_fragment_maps>', /* glsl */ `
        { vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
          vec3 r1 = cross(sy, normal), r2 = cross(normal, sx); float dt = dot(sx, r1);
          vec3 grad = sign(dt)*(dFdx(det.r)*r1 + dFdy(det.r)*r2);
          normal = normalize(abs(dt)*normal + grad*0.0025); }`);
      s.fragmentShader = after(s.fragmentShader, '#include <lights_fragment_end>', HERO_GLSL.light);
      const lights = ShaderChunk.lights_physical_pars_fragment, at = lights.indexOf('void RE_Direct_Physical');
      const dif = 'reflectedLight.directDiffuse += irradiance *', spec = 'reflectedLight.directSpecular += irradiance * specularBRDF * material.multiScatteringCompensation;';
      if (at < 0 || lights.indexOf(dif, at) < 0 || lights.indexOf(spec, at) < 0) throw new Error('the lighting shader is not as expected');
      s.fragmentShader = s.fragmentShader.replace('#include <lights_physical_pars_fragment>', lights.slice(0, at) + lights.slice(at)
        .replace(dif, 'reflectedLight.directDiffuse += mix(irradiance, directLight.color*(0.8*smoothstep(-0.02, 0.12, dot(toonN, directLight.direction))), uToon) *')
        // (the highlight: what the light would give, cut to a hard-edged spot of the same strength in the drawn look)
        .replace(spec, /* glsl */ `{ vec3 sp = irradiance*specularBRDF*material.multiScatteringCompensation;
          float sl = dot(sp, vec3(0.3333)), ll = max(dot(directLight.color, vec3(0.3333)), 1e-4);
          reflectedLight.directSpecular += mix(sp, directLight.color*max(material.specularColorBlended, vec3(0.22))*1.6*smoothstep(0.55, 0.75, sl/ll), uToon); }`));
      s.fragmentShader = after(s.fragmentShader, '#include <normal_fragment_begin>', 'toonN = normal;');
      s.fragmentShader = after(s.fragmentShader, '#include <emissivemap_fragment>', /* glsl */ `
        float edge = pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), 3.);
        totalEmissiveRadiance += diffuseColor.rgb*uRim*edge*0.5*(1. - vis);${visor ? /* glsl */ `
        // the visor: its place in metres, how far the picture behind the glass shifts as the eye moves round it, and how
        // many cells of its grid one pixel spans (worked out everywhere: derivatives must not be taken in a branch)
        vec2 pV = mix(uVBox.xy, uVBox.zw, (vD - uVRect.xy)/(uVRect.zw - uVRect.xy));
        vec3 q1 = dFdx(-vViewPosition), q2 = dFdy(-vViewPosition); vec2 s1 = dFdx(pV), s2 = dFdy(pV);
        vec3 q2p = cross(q2, normal), q1p = cross(normal, q1);
        vec3 tT = q2p*s1.x + q1p*s2.x, tB = q2p*s1.y + q1p*s2.y;
        float im = inversesqrt(max(max(dot(tT, tT), dot(tB, tB)), 1e-20));
        vec3 vw = normalize(vViewPosition);
        vec2 par = vec2(dot(vw, tT*im), dot(vw, tB*im))/max(dot(vw, normal), 0.3)*0.007;
        float fwC = length(fwidth(pV/0.0072));
        if (vis > 0.5) ${VISOR_GLSL.display}` : ''}`);
    });
    armor.castShadow = true; armor.receiveShadow = true; armor.frustumCulled = false;
    // (a darker line than his skin's: the seams between the plates are what make them read as plates)
    const ink = new MeshBasicMaterial({ map: mat.map, color: new Color(0.13, 0.11, 0.11), side: BackSide });
    rework(ink, 'figure-line', (s) => {
      s.uniforms.uLine = this.look.uLine;
      s.vertexShader = head(s.vertexShader, 'uniform float uLine;');
      s.vertexShader = after(s.vertexShader, '#include <skinning_vertex>', 'transformed += normalize(objectNormal)*uLine*max(1., -(modelViewMatrix*vec4(transformed, 1.)).z*0.2);');
    });
    this.armorLine = new SkinnedMesh(armor.geometry, ink);
    this.armorLine.bind(armor.skeleton, armor.bindMatrix);
    this.armorLine.frustumCulled = false; this.armorLine.visible = false;
    armor.parent!.add(this.armorLine);
  }

  /** How drawn he looks: 0, lit as anything else is; 1, a step of light and shade and a line round him. */
  toon(amount: number): void { this.look.uToon.value = amount; this.line.visible = amount > 0.01; if (this.armorLine) this.armorLine.visible = this.line.visible; }

  /** Where a shoulder is, with the hips and trunk as a pose has them. */
  shoulder(out: Vector3, P: Pose, s: number): Vector3 {
    const A = this.at;
    vHip.copy(A.hips).add(P.hip); euler(qH, P.lean); qT.copy(qH).multiply(euler(qS, P.spine));
    vTorso.copy(A.torso).sub(A.hips).applyQuaternion(qH).add(vHip);
    return out.copy(s > 0 ? A.armL : A.armR).sub(A.torso).applyQuaternion(qT).add(vTorso);
  }

  /** Hang an arm by its own lines and not by a place for its hand: the upper arm runs along `up` and the forearm along
   *  `fore`, so the elbow bends exactly as those two say. (An arm given only a place for its hand bends wherever the
   *  slack takes it, and on arms this short a little slack is a lot of elbow.) Call it once the hips and trunk are set. */
  arm(P: Pose, s: number, up: Vector3, fore: Vector3, fing: Vector3, palm: Vector3): void {
    const L = s > 0, A = this.at;
    const hand = L ? P.handL : P.handR, elbow = L ? P.elbowL : P.elbowR, fg = L ? P.fingL : P.fingR, pm = L ? P.palmL : P.palmR;
    this.shoulder(vS, P, s);
    vE.copy(up).normalize(); vT.copy(fore).normalize();
    vW.copy(vS).addScaledVector(vE, this.upper).addScaledVector(vT, this.lower * 0.996);
    fg.copy(fing); pm.copy(palm);
    this.rest[L ? 'handL' : 'handR'].aim(qW, fg, pm);
    hand.copy(L ? this.palm.L : this.palm.R).sub(L ? A.handL : A.handR).applyQuaternion(qW).add(vW);
    // (the elbow lies off the line from shoulder to wrist on the side the upper arm leans to)
    elbow.copy(vE).sub(vT);
    if (elbow.lengthSq() < 1e-3) elbow.set(s * 0.3, 0, -1);
  }

  /** Stand the hips, trunk and legs as a recorded moment has them. Its places are in leg lengths; the legs are his own. */
  take(P: Pose, M: Moment): void {
    const A = this.at, L = this.thigh + this.shin;
    P.hip.copy(M.hip).multiplyScalar(L); P.lean.copy(M.lean); P.spine.copy(M.spine);
    P.footL.copy(M.footL).multiplyScalar(L).add(A.footL); P.footR.copy(M.footR).multiplyScalar(L).add(A.footR);
    P.kneeL.copy(M.kneeL); P.kneeR.copy(M.kneeR); P.toeL = M.toeL; P.toeR = M.toeR;
  }

  /** Hang the arms as a recorded moment has them (once the hips and trunk are settled), fitted to him. Whoever was
   *  recorded was narrow, with long arms and small hands; he is a barrel with short arms and fists the size of his head.
   *  So each upper arm is held off his side, a forearm swung in across his front goes no further than his belly's edge,
   *  a wrist bends no more than a relaxed one, and his fist is kept out of his trunk. `open`: the widest the angle
   *  inside an elbow may be (rad): a runner keeps his elbows bent however the recording let them swing open. */
  arms(P: Pose, M: Moment, open = Math.PI): void {
    for (const s of [1, -1]) {
      const L = s > 0;
      vA.copy(L ? M.upL : M.upR).normalize(); vK.copy(L ? M.foreL : M.foreR).normalize(); vF.copy(L ? M.fingL : M.fingR).normalize();
      if (s * vA.x < ABDUCT) { vA.x = s * ABDUCT; vA.normalize(); }
      if (s * vK.x < -ACROSS) { vK.x = -s * ACROSS; vK.normalize(); }
      const inside = Math.acos(clamp(-vA.dot(vK), -1, 1));
      if (inside > open) towards(vK, _x.copy(vA).negate(), inside - open, FRONT);
      const bent = Math.acos(clamp(vF.dot(vK), -1, 1));
      if (bent > WRIST) towards(vF, vK, bent - WRIST, FRONT);
      // a fist pumped up comes no higher than his chin: his face is half of him, and a fist this size would hide it
      vP.copy(L ? M.palmL : M.palmR);
      const hand = L ? this.palm.L.distanceTo(this.at.handL) : this.palm.R.distanceTo(this.at.handR), chin = this.at.head.y - CHIN + P.hip.y;
      this.shoulder(vS, P, s);
      for (let i = 0; i < 3; i++) {
        vT.copy(vK).multiplyScalar(this.lower).addScaledVector(vF, hand);
        const over = vS.y + vA.y * this.upper + vT.y - chin;
        if (over <= 0) break;
        vN.crossVectors(vT, DOWN);
        if (vN.lengthSq() < 1e-8) break;
        qR.setFromAxisAngle(vN.normalize(), Math.asin(Math.min(1, over / vT.length())));
        vK.applyQuaternion(qR); vF.applyQuaternion(qR); vP.applyQuaternion(qR);
      }
      this.arm(P, s, vA, vK, vF, vP);
      this.clear(P, s);
    }
  }

  /** Keep a hand out of his trunk: a fist that would be in it is put on its skin, straight out from its middle. */
  clear(P: Pose, s: number): void {
    const G = this.girth, hand = s > 0 ? P.handL : P.handR, r = Math.floor((hand.y - P.hip.y - G.y0) / GIRTH);
    if (r < 0 || r >= G.side.length || G.side[r] === 0) return;
    // (his trunk leans over its hips as he runs: its middle at that height has moved forward with it)
    const lean = (hand.y - P.hip.y - this.at.hips.y) * Math.tan(P.lean.x + P.spine.x * 0.5);
    const a = G.side[r] + FIST, c = (G.front[r] - G.back[r]) / 2 + FIST, mz = (G.front[r] + G.back[r]) / 2 + Math.max(lean, 0);
    const dx = hand.x - P.hip.x, dz = hand.z - P.hip.z - mz, e = (dx / a) ** 2 + (dz / c) ** 2;
    if (e >= 1 || e < 1e-6) return;
    const k = 1 / Math.sqrt(e);
    hand.x = P.hip.x + dx * k; hand.z = P.hip.z + mz + dz * k;
  }

  /** Turn the head to look `yaw` to his left and `pitch` down from level, upright, whatever his hips and trunk are doing under it. */
  level(P: Pose, pitch: number, yaw: number): void {
    euler(qH, P.lean); qT.copy(qH).multiply(euler(qS, P.spine));
    qI.copy(qT).invert().multiply(qA.setFromEuler(_e.set(pitch, yaw, 0, 'YXZ')));
    _e.setFromQuaternion(qI, 'YXZ'); P.head.set(_e.x, _e.y, _e.z);
  }

  /** Put the body in a pose. */
  solve(P: Pose): void {
    const A = this.at, b = this.bone;
    // hips, trunk, head
    vHip.copy(A.hips).add(P.hip);
    b.hips.position.copy(vHip); euler(qH, P.lean); b.hips.quaternion.copy(qH);
    euler(qS, P.spine); b.torso.quaternion.copy(qS); qT.copy(qH).multiply(qS);
    vTorso.copy(A.torso).sub(A.hips).applyQuaternion(qH).add(vHip);
    euler(qS, P.head); b.head.quaternion.copy(qS);
    // (his armour, if his arms are kept out of it: carried on his head, and the ball, if it is in hand, in his frame)
    const keep = this.keeper && !Keeper.off ? this.keeper : null;
    if (keep) {
      keep.head(vT.copy(A.head).sub(A.torso).applyQuaternion(qT).add(vTorso), qI.copy(qT).multiply(qS));
      vBall.copy(Ball.pos).sub(this.root.position).applyAxisAngle(UP, -this.root.rotation.y).add(keep.shown);
    }

    for (const s of ['L', 'R'] as const) {
      const arm = `arm${s}` as const, fore = `fore${s}` as const, hand = `hand${s}` as const;
      // the hand's own turn, then where that leaves the wrist
      this.rest[hand].aim(qW, s === 'L' ? P.fingL : P.fingR, s === 'L' ? P.palmL : P.palmR);
      vS.copy(A[arm]).sub(A.torso).applyQuaternion(qT).add(vTorso);
      vW.copy(A[hand]).sub(this.palm[s]).applyQuaternion(qW).add(s === 'L' ? P.handL : P.handR);
      // an arm too short may stretch a little; past that the hand stops short
      const full = this.upper + this.lower, far = vT.subVectors(vW, vS).length();
      const k = clamp(far / (full * 0.992), 1, P.reach);
      if (far > full * k * 0.999) vW.copy(vS).addScaledVector(vT, (full * k * 0.999) / far);
      bend(vE, vS, vW, this.upper * k, this.lower * k, s === 'L' ? P.elbowL : P.elbowR);
      if (keep) { keep.arm(s, vS, vE, vW, bendDir, qW, Ball.held ? vBall : null, Ball.r, this.upper * k, this.lower * k); keep.reachFor(s, vW, qW, s === 'L' ? P.handL : P.handR, Ball.held ? vBall : null, Ball.r); }
      this.rest[arm].aim(qA, vT.subVectors(vE, vS), bendDir);
      if (keep) keep.pad(s, vS, qA);
      this.rest[fore].aim(qF, vT.subVectors(vW, vE), bendDir);
      // a hand turns from the elbow, not at the wrist: the forearm takes half of the hand's turn about its own line,
      // so the wrist is not wrung like a cloth
      vT.normalize(); qR.copy(qW).multiply(qI.copy(qF).invert());
      let turn = 2 * Math.atan2(qR.x * vT.x + qR.y * vT.y + qR.z * vT.z, qR.w);
      if (turn > Math.PI) turn -= 2 * Math.PI; else if (turn < -Math.PI) turn += 2 * Math.PI;
      qF.premultiply(qR.setFromAxisAngle(vT, clamp(turn, -2.4, 2.4) * 0.5));
      b[arm].quaternion.copy(qI.copy(qT).invert()).multiply(qA);
      b[fore].quaternion.copy(qI.copy(qA).invert()).multiply(qF);
      b[hand].quaternion.copy(qI.copy(qF).invert()).multiply(qW);
      b[fore].position.copy(A[fore]).sub(A[arm]).multiplyScalar(k);
      b[hand].position.copy(A[hand]).sub(A[fore]).multiplyScalar(k);

      const leg = `leg${s}` as const, shin = `shin${s}` as const, foot = `foot${s}` as const;
      vS.copy(A[leg]).sub(A.hips).applyQuaternion(qH).add(vHip);
      vA.copy(s === 'L' ? P.footL : P.footR);
      const long = this.thigh + this.shin, gap = vT.subVectors(vA, vS).length();
      if (gap > long * 0.999) vA.copy(vS).addScaledVector(vT, (long * 0.999) / gap);
      bend(vK, vS, vA, this.thigh, this.shin, s === 'L' ? P.kneeL : P.kneeR);
      this.rest[leg].aim(qA, vT.subVectors(vK, vS), bendDir);
      this.rest[shin].aim(qF, vT.subVectors(vA, vK), bendDir);
      qW.setFromEuler(_e.set(s === 'L' ? P.toeL : P.toeR, 0, 0, 'YXZ'));
      b[leg].quaternion.copy(qI.copy(qH).invert()).multiply(qA);
      b[shin].quaternion.copy(qI.copy(qA).invert()).multiply(qF);
      b[foot].quaternion.copy(qI.copy(qF).invert()).multiply(qW);
    }
    // (and his ball drawn where he holds it: in the hand that holds it, and out of his helmet)
    if (this.keeper) { if (keep) this.keeper.grasp(); if (Ball.mesh) this.keeper.paint(Ball.mesh, this.root.rotation.y); }
  }

  /** Take him out of the world, and give back what he held. */
  dispose(): void {
    scene.remove(this.root);
    this.mesh.geometry.dispose();
    const m = this.mesh.material as MeshStandardMaterial;
    for (const t of [m.map, m.normalMap, m.roughnessMap, m.aoMap]) t?.dispose();
    m.dispose(); (this.line.material as MeshBasicMaterial).dispose();
    if (this.armor) {
      const a = this.armor.material as MeshStandardMaterial;
      this.armor.geometry.dispose(); for (const t of [a.map, a.emissiveMap, a.roughnessMap, a.metalnessMap]) t?.dispose();
      a.dispose(); (this.armorLine!.material as MeshBasicMaterial).dispose(); this.visor?.dispose();
    }
  }
}
