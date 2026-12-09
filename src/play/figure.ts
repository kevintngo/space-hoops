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
import { BackSide, Bone, Color, Euler, Group, Matrix4, MeshBasicMaterial, Quaternion, ShaderChunk, SkinnedMesh, Vector3, Vector4, type MeshStandardMaterial } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import type { Character } from '../cast/types';
import { scene } from '../engine/post';
import { after, fetchTile, head, picture, rework } from '../engine/surfaces';
import { clamp, sat } from '../core/math';
import { Clips, type Moment } from './clips';

type V3 = [number, number, number];
interface RigFile {
  height: number;
  joints: Record<string, V3>;
  hands: { L: { c: V3; tip: V3 }; R: { c: V3; tip: V3 } };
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
  /** how tall he stands (m) */
  height = 1.5;
  /** the drawn look: how far his light and shade are a step and not a slope (0: none .. 1), and the line round him */
  look = { uToon: { value: 0 }, uLine: { value: 0.0042 } };
  line = null as unknown as SkinnedMesh;

  constructor(readonly who: Character) {}

  async load(): Promise<void> {
    const who = this.who, from = `assets/cast/${who.id}/`;
    const [gltf, rig, atlas] = await Promise.all([
      new GLTFLoader().loadAsync(from + 'model.glb'),
      fetch(from + 'rig.json').then((r) => r.json() as Promise<RigFile>),
      picture(from + 'face.png', true, false),
      fetchTile('jersey'), fetchTile('terry'), fetchTile('canvas'),
      Clips.load(),
    ]);
    const cloth = { jersey: (await fetchTile('jersey')).c, terry: (await fetchTile('terry')).c, canvas: (await fetchTile('canvas')).c };
    gltf.scene.traverse((o) => {
      if ((o as Bone).isBone && (JOINTS as readonly string[]).includes(o.name)) this.bone[o.name as Joint] = o as Bone;
      if ((o as SkinnedMesh).isSkinnedMesh) this.mesh = o as SkinnedMesh;
    });
    for (const j of JOINTS) {
      if (!this.bone[j]) throw new Error(`the player has no ${j}`);
      this.at[j] = new Vector3(...rig.joints[j]);
    }
    this.palm.L.set(...rig.hands.L.c); this.palm.R.set(...rig.hands.R.c); this.height = rig.height;
    const A = this.at, dir = (a: Vector3, b: Vector3): Vector3 => b.clone().sub(a);
    for (const s of ['L', 'R'] as const) {
      this.rest['arm' + s] = new Rest(dir(A[`arm${s}`], A[`fore${s}`]), BACK);
      this.rest['fore' + s] = new Rest(dir(A[`fore${s}`], A[`hand${s}`]), BACK);
      this.rest['hand' + s] = new Rest(dir(A[`hand${s}`], this.palm[s]), BACK);
      this.rest['leg' + s] = new Rest(dir(A[`leg${s}`], A[`shin${s}`]), FRONT);
      this.rest['shin' + s] = new Rest(dir(A[`shin${s}`], A[`foot${s}`]), FRONT);
    }
    this.upper = (A.armL.distanceTo(A.foreL) + A.armR.distanceTo(A.foreR)) / 2; this.lower = (A.foreL.distanceTo(A.handL) + A.foreR.distanceTo(A.handR)) / 2;
    this.thigh = (A.legL.distanceTo(A.shinL) + A.legR.distanceTo(A.shinR)) / 2; this.shin = (A.shinL.distanceTo(A.footL) + A.shinR.distanceTo(A.footR)) / 2;

    const st = this.stand;
    st.handL.copy(this.palm.L); st.handR.copy(this.palm.R);
    st.elbowL.set(0.25, -0.1, -1); st.elbowR.set(-0.25, -0.1, -1);
    st.fingL.copy(dir(A.handL, this.palm.L)).normalize(); st.fingR.copy(dir(A.handR, this.palm.R)).normalize();
    st.palmL.set(-0.2, 0, -1); st.palmR.set(0.2, 0, -1);
    st.footL.copy(A.footL); st.footR.copy(A.footR);
    st.kneeL.set(0.18, 0, 1); st.kneeR.set(-0.18, 0, 1);

    // ---- what he is made of
    const mat = this.mesh.material as MeshStandardMaterial;
    mat.envMapIntensity = 0.6; mat.metalness = 0; mat.metalnessMap = null; mat.normalScale.setScalar(0.8);
    const F = who.face, spot = (y: number, w: number, h: number): string => `${f(y)}, vec2(${f(w)}, ${f(h)})`;
    rework(mat, 'figure-' + who.id, (s) => {
      Object.assign(s.uniforms, { tFace: { value: atlas }, uFace: { value: this.face }, uNose: { value: new Vector3(...rig.head.nose) }, tJersey: { value: cloth.jersey }, tTerry: { value: cloth.terry }, tCanvas: { value: cloth.canvas }, uRim: { value: new Color(1.0, 0.62, 0.42) } });
      Object.assign(s.uniforms, this.look);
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
        vec4 f;
        ${F.beard ? `f = feature(vec2(0., 3.), ${spot(...F.beard)}); diffuseColor.rgb = mix(diffuseColor.rgb, f.rgb, f.a*front);` : ''}
        f = feature(vec2(uFace.z, 2.), ${spot(...F.mouth)}); diffuseColor.rgb = mix(diffuseColor.rgb, f.rgb, f.a*front);
        f = feature(vec2(uFace.x, 0.), ${spot(...F.eyes)}); diffuseColor.rgb = mix(diffuseColor.rgb, f.rgb, f.a*front);
        f = feature(vec2(uFace.y, 1.), ${spot(...F.brows)}); diffuseColor.rgb = mix(diffuseColor.rgb, f.rgb, f.a*front);`);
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
    this.root.add(gltf.scene);
    scene.add(this.root);
    this.solve(this.stand);
  }

  /** How drawn he looks: 0, lit as anything else is; 1, a step of light and shade and a line round him. */
  toon(amount: number): void { this.look.uToon.value = amount; this.line.visible = amount > 0.01; }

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

  /** Hang the arms as a recorded moment has them (once the hips and trunk are settled). `spread`: how much further from
   *  his sides than the recorded arms hung: he is wider than whoever was recorded, and his hands are the size of his head. */
  arms(P: Pose, M: Moment, spread: number): void {
    for (const s of [1, -1]) {
      const L = s > 0;
      vA.copy(L ? M.upL : M.upR).normalize(); vK.copy(L ? M.foreL : M.foreR).normalize();
      // (an arm that hangs is held out; one that is raised or reaching is left as it was)
      vA.x += s * spread * sat(-vA.y); vK.x += s * spread * 0.6 * sat(-vK.y);
      this.arm(P, s, vA, vK, L ? M.fingL : M.fingR, L ? M.palmL : M.palmR);
    }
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
      this.rest[arm].aim(qA, vT.subVectors(vE, vS), bendDir);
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
  }

  /** Take him out of the world, and give back what he held. */
  dispose(): void {
    scene.remove(this.root);
    this.mesh.geometry.dispose();
    const m = this.mesh.material as MeshStandardMaterial;
    for (const t of [m.map, m.normalMap, m.roughnessMap, m.aoMap]) t?.dispose();
    m.dispose(); (this.line.material as MeshBasicMaterial).dispose();
  }
}
