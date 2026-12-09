// What is outside Bay 07's window: another arm of the station, a shuttle that comes in to dock and goes again, and a
// few asteroids. Its looks and its motion (levels/station.ts wears them; the model is tools/blender/stationprops.py,
// its pictures tools/outside.mjs).
//
// Everything out there is lit as things are where there is no air: one hard key from the star (which is nearly behind
// it, so what faces the window is mostly the night side), a faint cold fill, deep shadow, a bright rim where the star
// grazes an edge, and the station's own floodlights, which pick its colours out of the dark in pools. The hull's
// surfaces are told apart by their colour at each corner (see the model): thermal blanket in panels, bare aluminium,
// solar cells, gold foil, radiators, paint; and the stencilled markings, picked out of one atlas by their uv.
// Lamps are told apart the same way: ports (that now and then go dark, or come on), floodlights, navigation lights,
// strobes, docking lights, the shuttle's engines. The lights that must be seen as points at any distance are drawn as
// points too.
//
// What moves: the drum turns about the truss (a turn in 48 s), the wings track a few degrees, the dish nods, the
// strobes double-flash, the shuttle comes in from the left, brakes with puffs of its thrusters, docks, waits, backs off
// and leaves to the right (a round in 160 s), and the asteroids tumble. With reduced motion (UI.calm) nothing moves and
// nothing flashes: the shuttle stays docked.
import {
  AdditiveBlending, BufferAttribute, BufferGeometry, Matrix4, Mesh, Object3D, Points, Quaternion, ShaderMaterial, Vector3, Vector4,
  type Material, type Texture,
} from 'three';
import { Post, camera } from '../engine/post';
import { NOISE, picture } from '../engine/surfaces';
import { UI } from '../ui/state';
import { TIME, vec3, type RGB } from '../world/paint';

/** For tuning from the console (dev builds: `__outside`): the fill, the floodlights' colour and strength, the key's strength. */
const LOOK = {
  fill: { value: new Vector3(0.006, 0.009, 0.02) },
  flood: { value: new Vector3(1.0, 0.86, 0.66) },
  floodPower: { value: 3.2 },
  key: { value: 3.0 },
  rim: { value: 0.5 },
  /** the cells' sheen: what of the dark and the far light their glass gives back, so their grid reads on the night side */
  cells: { value: new Vector3(0.25, 0.37, 0.8) },
};
const FLOODS = { p: { value: [0, 1, 2, 3].map(() => new Vector4()) }, d: { value: [0, 1, 2, 3].map(() => new Vector4(0, 0, -1, 2)) } };
const PX = { value: 1000 };
const CALM = { value: 0 };
const THRUST = { value: 0 };
const PUFF = { value: new Vector4() };
const DOCKING = { value: 0 };
const TEX: Record<string, { value: Texture | null }> = { hull: { value: null }, cells: { value: null }, foil: { value: null }, marks: { value: null } };

type Kind = 'hull' | 'glow' | 'rock' | 'gem';
const NEBULA = 'normalize(vec3(0.3, 0.12, -1.))';

function look(kind: Kind, star: Vector3, starlight: RGB): ShaderMaterial {
  const m = new ShaderMaterial({
    vertexColors: true,
    uniforms: {
      uTime: TIME, uStar: { value: star }, uKey: LOOK.key, uFill: LOOK.fill, uRim: LOOK.rim, uCells: LOOK.cells, uFlood: LOOK.flood, uFloodPower: LOOK.floodPower,
      uFloodP: FLOODS.p, uFloodD: FLOODS.d, uCalm: CALM, uThrust: THRUST, uDocking: DOCKING,
      tHull: TEX.hull, tCells: TEX.cells, tFoil: TEX.foil, tMarks: TEX.marks,
    },
    vertexShader: /* glsl */ `varying vec4 vCol; varying vec3 vWp, vWn, vOp, vOn; varying vec2 vUv;
    void main(){
      #if defined(USE_COLOR_ALPHA)
      vCol = color;
      #elif defined(USE_COLOR)
      vCol = vec4(color, 1.);
      #else
      vCol = vec4(0.4, 0.4, 0.4, 1.);
      #endif
      vUv = uv; vOp = position; vOn = normal;
      vWp = (modelMatrix*vec4(position, 1.)).xyz; vWn = normalize(mat3(modelMatrix)*normal); gl_Position = projectionMatrix*viewMatrix*vec4(vWp, 1.);
    }`,
    fragmentShader: /* glsl */ `precision highp float;
    uniform float uTime, uKey, uRim, uFloodPower, uCalm, uThrust, uDocking; uniform vec3 uStar, uFill, uFlood, uCells; uniform vec4 uFloodP[4], uFloodD[4];
    uniform sampler2D tHull, tCells, tFoil, tMarks;
    varying vec4 vCol; varying vec3 vWp, vWn, vOp, vOn; varying vec2 vUv;
    ${NOISE}
    // a repeating picture laid on from all three sides of the piece, each where the surface faces that way
    vec3 tri(sampler2D t, vec3 p, vec3 w){ return texture2D(t, p.zy).rgb*w.x + texture2D(t, p.xz).rgb*w.y + texture2D(t, p.xy).rgb*w.z; }
    void main(){
      vec3 pc = vCol.rgb;
      ${kind === 'glow' ? `
      // lamps: the colour says which
      float on = 1.;
      vec3 c = pc;
      if (pc.r > 0.99 && pc.g > 0.99 && pc.b > 0.99) on = uCalm > 0.5 ? 0.6 : 0.35 + 6.*(exp(-fract(uTime*0.62)*60.) + exp(-max(fract(uTime*0.62) - 0.15, 0.)*60.)*step(0.15, fract(uTime*0.62)));   // strobes: a double flash
      else if (pc.r > 0.99 && pc.g > 0.88 && pc.b > 0.7) on = 2.2;                                     // floodlights' lenses
      else if (pc.r > 0.99 && pc.g > 0.45 && pc.g < 0.55 && pc.b < 0.05) {                              // docking lights: chasing round the ring while a ship comes in
        float k = atan(vOp.z - 0., vOp.x)*0.159 + 0.5;
        on = mix(0.5, 0.25 + 2.5*step(fract(uTime*0.9 - k), 0.25), uDocking*(1. - uCalm));
      }
      else if (pc.b > 0.9 && pc.g > 0.8 && pc.r < 0.6) on = 0.15 + 1.6*uThrust;                         // the shuttle's engines
      else if (pc.r > 0.9 && pc.g < 0.2 || pc.g > 0.9 && pc.r < 0.3) on = 1.6;                          // navigation lights
      else {
        // ports: lit rooms, each now and then going dark for a while (or a dark one lighting up)
        vec3 cell = floor(vOp*1.6 + 0.5);
        float h = hash3(cell), slot = floor(uTime/(9. + 8.*h) + h*7.);
        float dark = step(0.86, hash3(cell + slot*1.7))*(1. - uCalm);
        on = mix(1.15, 0.06, dark)*(0.9 + 0.1*hash3(cell + 3.3));
      }
      gl_FragColor = vec4(c*3.*on, 1.); return;` : ''}
      float open = clamp(vCol.a, 0., 1.), ao = 0.4 + 0.6*open;
      vec3 n = normalize(vWn)*(gl_FrontFacing ? 1. : -1.);
      ${kind === 'gem' ? 'n = normalize(cross(dFdx(vWp), dFdy(vWp))); if (dot(n, cameraPosition - vWp) < 0.) n = -n;' : ''}
      vec3 sv = normalize(cameraPosition - vWp);
      vec3 onrm = normalize(vOn), w = pow(abs(onrm), vec3(6.)); w /= dot(w, vec3(1.));
      float pv = max(pc.r, max(pc.g, pc.b)), ps = (pv - min(pc.r, min(pc.g, pc.b)))/max(pv, 1e-3);
      vec3 alb = pc;
      float shine = 30., sk = 0.05, glossy = 0., gold = 0.;
      ${kind === 'rock' ? 'alb = pc*(0.85 + 0.3*noise3(vWp*0.6)); shine = 12.; sk = 0.02;' : ''}
      ${kind === 'hull' ? `
      if (pc.r > 0.97 && pc.b > 0.97 && pc.g < 0.03) {
        // a stencilled marking: its picture, cut out
        vec4 mk = texture2D(tMarks, vUv);
        if (mk.a < 0.5) discard;
        alb = mk.rgb*0.85; sk = 0.03;
      } else if (pc.b > pc.r*3. && pc.b > pc.g*2.5 && pv < 0.2) {
        // solar cells: the picture's grid, and glassy (they mirror the dark and a little of the gas)
        alb = tri(tCells, vOp/2.2, w)*0.7; glossy = 1.; shine = 300.; sk = 0.5;
      } else if (pc.r > 0.6 && pc.g > 0.3 && pc.g < 0.66 && pc.b < 0.2) {
        // gold foil: crinkled, so its light breaks up into glints
        float fl = dot(tri(tFoil, vOp/1.1, w), vec3(0.333));
        alb = pc*(0.35 + 0.75*fl); gold = 0.2 + 1.6*fl*fl; shine = 14. + 60.*fl; sk = 0.;
      } else {
        // blanket in panels (seams, quilting, ties); paint over the same panels; bare aluminium; radiator ribs
        float lum = dot(tri(tHull, vOp/4.2, w), vec3(0.3, 0.59, 0.11))*1.22;
        float white = smoothstep(0.4, 0.6, pv)*(1. - smoothstep(0.1, 0.25, ps));
        float bare = (1. - smoothstep(0.05, 0.12, ps))*smoothstep(0.22, 0.3, pv)*(1. - smoothstep(0.42, 0.5, pv));
        float dark = 1. - smoothstep(0.08, 0.12, pv);
        alb = pc*mix(1., lum, mix(0.55, 0.95, white)*(1. - bare)*(1. - dark));
        alb *= mix(1., 0.9 + 0.2*noise3(vOp*1.7), bare);
        alb *= mix(1., 0.7 + 0.6*step(0.45, fract(vOp.z*3.)), dark);                    // (the radiators' ribs run across them)
        shine = mix(mix(18., 60., bare), 40., dark); sk = mix(mix(0.04, 0.35, bare), 0.12, dark);
      }` : ''}
      // the star: hard, and only on what faces it
      float ndl = dot(n, uStar);
      vec3 star = ${vec3([1, 1, 1])}*uKey;
      vec3 col = alb*star*max(ndl, 0.)*smoothstep(-0.02, 0.15, ndl)*(0.6 + 0.4*open);
      // a breath of cold all round, so the night side is never quite black
      col += alb*uFill*(0.65 + 0.35*n.y)*ao + uFill*0.05;
      // the station's own floodlights
      for (int i = 0; i < 4; i++) {
        vec3 L = uFloodP[i].xyz - vWp; float d2 = max(dot(L, L), 0.5); vec3 l = L*inversesqrt(d2);
        float cone = smoothstep(uFloodD[i].w, uFloodD[i].w + 0.22, dot(-l, uFloodD[i].xyz));
        float k = uFloodP[i].w*cone*uFloodPower/(1. + d2*0.035);
        float sp = pow(max(dot(n, normalize(l + sv)), 0.), shine)*(sk + gold*0.6);
        col += (alb*max(dot(n, l), 0.)*ao + mix(vec3(1.), pc*2., gold)*sp)*uFlood*k;
      }
      // the star along the edges it grazes
      float rim = pow(1. - max(dot(n, sv), 0.), 4.)*smoothstep(-0.3, 0.25, ndl);
      col += (alb + 0.06)*star*rim*uRim;
      // the star's highlight: foil breaks it into glints, cells and bare metal hold it tight
      float sp = pow(max(dot(n, normalize(uStar + sv)), 0.), shine)*step(0., ndl);
      col += mix(vec3(sk), pc*2.4*gold, step(0.001, gold))*star*sp*(1. + 3.*glossy);
      ${kind === 'hull' ? `
      // what the cells mirror: the dark, and the gas off toward the hoop
      vec3 r = reflect(-sv, n);
      float fr = 0.04 + 0.96*pow(1. - max(dot(n, sv), 0.), 5.);
      col += glossy*fr*(vec3(0.003, 0.005, 0.014) + vec3(0.012, 0.01, 0.03)*pow(max(dot(r, ${NEBULA}), 0.), 4.));
      col += glossy*alb*uCells*(0.6 + 0.4*max(dot(n, sv), 0.))*ao;` : ''}
      ${kind === 'gem' ? `
      float fr = pow(1. - max(dot(n, sv), 0.), 3.);
      col = col*0.6 + ${vec3(starlight)}*sp*14. + pc*(0.06 + 0.6*fr)*(0.8 + 0.2*sin(uTime*0.6 + vWp.x*0.1));` : ''}
      gl_FragColor = vec4(col, 1.);
    }`,
  });
  m.userData = { cast: false, receive: false };
  return m;
}

let glowMat: ShaderMaterial | null = null;

/** The four looks of what is outside (`star`: toward the star; `starlight`: its colour). */
export async function outsideLooks(star: RGB, starlight: RGB): Promise<Record<string, Material>> {
  const load = (name: string, colour: boolean): Promise<void> =>
    picture(`assets/props/outside-${name}.webp`, colour).then((t) => { TEX[name].value = t; }).catch(() => console.warn(`Bay 07: no outside-${name}.webp`));
  await Promise.all([load('hull', true), load('cells', true), load('foil', false), load('marks', true)]);
  if (TEX.marks.value) { TEX.marks.value.flipY = false; TEX.marks.value.needsUpdate = true; }
  const s = new Vector3(...star).normalize();
  LOOK.key.value = 3.0;
  glowMat = look('glow', s, starlight);
  return { outside_hull: look('hull', s, starlight), outside_glow: glowMat, outside_rock: look('rock', s, starlight), outside_gem: look('gem', s, starlight) };
}

// ---- the lights seen as points, and the thrusters' puffs ----
const SPARK_VS = /* glsl */ `attribute float kind, idx; uniform float uTime, uPx, uCalm, uThrust, uDocking; uniform vec4 uPuff;
varying vec3 vCol; varying float vSoft;
void main(){
  vec4 mv = modelViewMatrix*vec4(position, 1.);
  gl_Position = projectionMatrix*mv;
  float d = max(-mv.z, 1.), size = 0.8, f = fract(uTime*0.62 + idx*0.031);
  vSoft = 3.;
  if (kind < 0.5) vCol = vec3(1., 0.07, 0.03)*5.;                                                       // red, to the left
  else if (kind < 1.5) vCol = vec3(0.1, 1., 0.28)*5.;                                                    // green, to the right
  else if (kind < 2.5) {                                                                                  // strobes: a double flash, every second and a half
    float on = uCalm > 0.5 ? 0.15 : exp(-f*55.) + step(0.15, f)*exp(-(f - 0.15)*55.);
    vCol = vec3(1., 1., 1.)*on*24.; size = 1.5;
  } else if (kind < 3.5) {                                                                                // docking lights
    vCol = vec3(1., 0.5, 0.05)*mix(0.8, 0.3 + 4.*step(fract(uTime*0.9 - idx*0.25), 0.25), uDocking*(1. - uCalm)); size = 0.6;
  } else if (kind < 4.5) {                                                                                // the shuttle's engines
    vCol = vec3(0.35, 0.8, 1.2)*uThrust*2.2; size = 1.0;
  } else {                                                                                                // a thruster's puff, swelling and fading
    float life = idx < 0.5 ? uPuff.x : idx < 1.5 ? uPuff.y : idx < 2.5 ? uPuff.z : uPuff.w;
    float alive = step(0.001, life)*step(life, 0.999);
    vCol = vec3(0.6, 0.66, 0.78)*pow(1. - life, 2.)*1.4*alive; size = 0.5 + 3.5*sqrt(life); vSoft = 1.4;
  }
  gl_PointSize = dot(vCol, vec3(1.)) > 0.001 ? max(2.5, size*uPx/d) : 0.;
}`;
const SPARK_FS = /* glsl */ `precision highp float; varying vec3 vCol; varying float vSoft;
void main(){ float r = length(gl_PointCoord - 0.5)*2.; gl_FragColor = vec4(vCol*pow(max(1. - r, 0.), vSoft), 1.); }`;
let sparkMat: ShaderMaterial | null = null;
function sparks(at: Vector3[], kinds: number[], idx: number[]): Points {
  sparkMat ??= new ShaderMaterial({
    uniforms: { uTime: TIME, uPx: PX, uCalm: CALM, uThrust: THRUST, uPuff: PUFF, uDocking: DOCKING },
    vertexShader: SPARK_VS, fragmentShader: SPARK_FS, transparent: true, blending: AdditiveBlending, depthWrite: false,
  });
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(at.flatMap((v) => [v.x, v.y, v.z])), 3));
  g.setAttribute('kind', new BufferAttribute(new Float32Array(kinds), 1));
  g.setAttribute('idx', new BufferAttribute(new Float32Array(idx), 1));
  const p = new Points(g, sparkMat);
  p.frustumCulled = false; p.renderOrder = 3;
  p.userData = { cast: false };
  return p;
}

/** The lamps on a node, found by their colour: each kind's lamps gathered into clusters (their middles and facings, in the node's own frame). */
function lamps(node: Object3D): Record<string, { at: Vector3; facing: Vector3 }[]> {
  const out: Record<string, { at: Vector3; facing: Vector3; n: number }[]> = {};
  node.updateWorldMatrix(true, true);
  const toNode = new Matrix4().copy(node.matrixWorld).invert(), v = new Vector3(), nv = new Vector3();
  node.traverse((o) => {
    const mesh = o as Mesh;
    if (!mesh.isMesh || mesh.material !== glowMat) return;
    const g = mesh.geometry, pos = g.attributes.position, col = g.attributes.color, nor = g.attributes.normal;
    if (!pos || !col) return;
    const M = new Matrix4().multiplyMatrices(toNode, mesh.matrixWorld), N3 = new Matrix4().extractRotation(M);
    for (let i = 0; i < pos.count; i++) {
      const r = col.getX(i), gg = col.getY(i), b = col.getZ(i);
      const kind = r > 0.99 && gg > 0.99 && b > 0.99 ? 'strobe' : r > 0.99 && gg > 0.88 && b > 0.7 ? 'flood' : r > 0.99 && gg > 0.45 && gg < 0.55 && b < 0.05 ? 'dock'
        : b > 0.9 && gg > 0.8 && r < 0.6 ? 'engine' : r > 0.9 && gg < 0.2 ? 'red' : gg > 0.9 && r < 0.3 ? 'green' : null;
      if (!kind) continue;
      v.fromBufferAttribute(pos, i).applyMatrix4(M);
      if (nor) nv.fromBufferAttribute(nor, i).applyMatrix4(N3); else nv.set(0, 0, 0);
      const list = (out[kind] ??= []);
      const near = list.find((c) => c.at.distanceTo(v) < 1.0);
      if (near) { near.at.multiplyScalar(near.n).add(v).divideScalar(near.n + 1); near.facing.add(nv); near.n++; }
      else list.push({ at: v.clone(), facing: nv.clone(), n: 1 });
    }
  });
  for (const k in out) for (const c of out[k]) c.facing.normalize();
  return out;
}

// ---- what moves ----
interface Turner { o: Object3D; rest: Quaternion }
let drum: Turner | null = null, dish: Turner | null = null, wings: Turner[] = [];
let main: Object3D | null = null, shuttle: Object3D | null = null;
let drifts: { o: Object3D; axis: Vector3; speed: number }[] = [];
let floodsAt: { at: Vector3; facing: Vector3 }[] = [];
const dock = { at: new Vector3(), out: new Vector3(0, 0, 1), ok: false };
const _q = new Quaternion(), _q2 = new Quaternion(), _v = new Vector3(), _v2 = new Vector3(), _m = new Matrix4();
const X = new Vector3(1, 0, 0), Y = new Vector3(0, 1, 0);
let puffNext = 0;
const puffAt: Vector3[] = [];

/** Find what is outside in the model, give its lamps their points, and get ready to move it. */
export function outsideStart(model: Object3D): void {
  drum = dish = null; wings = []; main = shuttle = null; drifts = []; floodsAt = []; dock.ok = false;
  let seed = 1;
  const rand = (): number => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
  const nodes: Object3D[] = [];
  model.traverse((o) => {
    if (/^drift_/.test(o.name)) drifts.push({ o, axis: new Vector3(rand() - 0.5, rand() - 0.5, rand() - 0.5).normalize(), speed: (0.02 + rand() * 0.06) * (rand() < 0.5 ? -1 : 1) });
    else if (o.name === 'outside_station') { main = o; nodes.push(o); }
    else if (o.name === 'outside_station_drum') { drum = { o, rest: o.quaternion.clone() }; nodes.push(o); }
    else if (o.name === 'outside_station_dish') { dish = { o, rest: o.quaternion.clone() }; nodes.push(o); }
    else if (/^outside_station_wing/.test(o.name)) { wings.push({ o, rest: o.quaternion.clone() }); nodes.push(o); }
    else if (o.name === 'outside_shuttle') { shuttle = o; nodes.push(o); }
  });
  for (const node of nodes) {
    const L = lamps(node), at: Vector3[] = [], kinds: number[] = [], idx: number[] = [];
    const put = (k: string, kind: number): void => { (L[k] ?? []).forEach((c, i) => { at.push(c.at); kinds.push(kind); idx.push(i); }); };
    put('red', 0); put('green', 1); put('strobe', 2); put('dock', 3); put('engine', 4);
    if (node.name === 'outside_station') {
      floodsAt = (L.flood ?? []).slice(0, 4);
      const d = L.dock ?? [];
      if (d.length) {
        node.updateWorldMatrix(true, false);
        dock.at.set(0, 0, 0); for (const c of d) dock.at.add(c.at); dock.at.divideScalar(d.length);
        // (the docking port looks along the station's frame +z, which is the node's own +y in three)
        dock.out.set(0, 1, 0).transformDirection(node.matrixWorld);
        dock.at.applyMatrix4(node.matrixWorld); dock.ok = true;
      }
    }
    if (node.name === 'outside_shuttle') {
      // its thrusters: four puffs at the corners of its cab, where the forward-firing jets would be
      const g = new Vector3();
      let b: BufferGeometry | null = null;
      node.traverse((o) => { if (!b && (o as Mesh).isMesh) b = (o as Mesh).geometry; });
      const bg = b as BufferGeometry | null;
      bg?.computeBoundingBox();
      const bb = bg?.boundingBox;
      puffAt.length = 0;
      if (bb) for (const [sx, sy] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) puffAt.push(g.set(sx * bb.max.x * 0.8, sy * bb.max.y * 0.6, bb.max.z * 0.7).clone());
      puffAt.forEach((p, i) => { at.push(p); kinds.push(5); idx.push(i); });
    }
    if (at.length) node.add(sparks(at, kinds, idx));
  }
  frameFloods();
}

function frameFloods(): void {
  const m = main as Object3D | null;
  for (let i = 0; i < 4; i++) {
    const f = floodsAt[i];
    if (!m || !f) { FLOODS.p.value[i].set(0, 0, 0, 0); continue; }
    _v.copy(f.at).applyMatrix4(m.matrixWorld); _v2.copy(f.facing).transformDirection(m.matrixWorld);
    FLOODS.p.value[i].set(_v.x, _v.y, _v.z, 1);
    FLOODS.d.value[i].set(_v2.x, _v2.y, _v2.z, Math.cos(0.62));
  }
}

const smooth = (t: number): number => { t = Math.min(Math.max(t, 0), 1); return t * t * t * (t * (t * 6 - 15) + 10); };
const ROUND = 160;

/** The shuttle's round: where it is, where its nose looks, how hard it is thrusting, and whether it is docking (t: seconds into the round). */
function shuttleAt(t: number, pos: Vector3, nose: Vector3): { thrust: number; docking: number; seen: boolean } {
  const D = dock.at, A = dock.out, side = new Vector3(1, 0, 0), up = new Vector3(0, 1, 0);
  const C = D.clone().addScaledVector(A, 7.4);                    // docked: its middle this far out from the port
  const H = D.clone().addScaledVector(A, 22);                     // where it waits to line up
  const S = H.clone().addScaledVector(A, 40).addScaledVector(side, -175).addScaledVector(up, 30);  // where it comes from (out of sight, beyond the window's left edge)
  const E = H.clone().addScaledVector(A, 25).addScaledVector(side, 140).addScaledVector(up, -12);  // where it goes (out of sight, beyond the right edge)
  const into = A.clone().negate();
  if (t < 62) {                                                    // in from the left, slowing; turning to face the port as it comes
    const k = smooth(t / 62);
    const mid = S.clone().lerp(H, 0.5).addScaledVector(A, 14);
    pos.copy(S).multiplyScalar((1 - k) * (1 - k)).addScaledVector(mid, 2 * k * (1 - k)).addScaledVector(H, k * k);
    const ahead = H.clone().sub(S).normalize();
    nose.copy(ahead).lerp(into, smooth((t - 30) / 30)).normalize();
    return { thrust: 1 - smooth(t / 40) * 0.8, docking: smooth((t - 40) / 10), seen: true };
  }
  if (t < 84) { const k = smooth((t - 62) / 22); pos.copy(H).lerp(C, k); nose.copy(into); return { thrust: 0.15, docking: 1, seen: true }; }
  if (t < 124) { pos.copy(C); nose.copy(into); return { thrust: 0, docking: 0, seen: true }; }
  if (t < 140) { const k = smooth((t - 124) / 16); pos.copy(C).lerp(H, k); nose.copy(into); return { thrust: 0.15, docking: 0, seen: true }; }
  const k = (t - 140) / 20, e = k * k;
  pos.copy(H).lerp(E, e);
  nose.copy(into).lerp(E.clone().sub(H).normalize(), smooth(k * 2.5)).normalize();
  return { thrust: 0.3 + 0.7 * smooth(k * 3), docking: 0, seen: k < 0.97 };
}

const _pos = new Vector3(), _nose = new Vector3();
/** Move what is outside on by dt (time: the game's clock). */
export function outsideFrame(dt: number, time: number): void {
  const calm = UI.calm;
  CALM.value = calm ? 1 : 0;
  PX.value = Post.h / (2 * Math.tan((camera.fov * Math.PI) / 360));
  const t = calm ? 0 : time;
  // the drum turns about the truss; the wings track the star a few degrees; the dish nods and looks about
  const dr = drum as Turner | null, di = dish as Turner | null;
  if (dr) dr.o.quaternion.copy(dr.rest).multiply(_q.setFromAxisAngle(X, ((t * 2 * Math.PI) / 48) % (2 * Math.PI)));
  wings.forEach((w, i) => w.o.quaternion.copy(w.rest).multiply(_q.setFromAxisAngle(X, 0.085 * Math.sin((t * 2 * Math.PI) / 36 + i * 0.7))));
  if (di) di.o.quaternion.copy(di.rest).multiply(_q.setFromAxisAngle(X, 0.11 * Math.sin((t * 2 * Math.PI) / 19))).multiply(_q2.setFromAxisAngle(Y, 0.09 * Math.sin((t * 2 * Math.PI) / 31 + 1)));
  if (!calm) for (const d of drifts) d.o.rotateOnAxis(d.axis, d.speed * dt);
  // the shuttle on its round
  const sh = shuttle as Object3D | null;
  if (sh && dock.ok) {
    const r = shuttleAt(calm ? 100 : time % ROUND, _pos, _nose);
    if (sh.parent) sh.parent.worldToLocal(sh.position.copy(_pos)); else sh.position.copy(_pos);
    _m.lookAt(_nose, _v.set(0, 0, 0), Y);                          // (lookAt turns +z to look along `nose`)
    sh.quaternion.setFromRotationMatrix(_m);
    if (sh.parent) sh.quaternion.premultiply(_q.copy(sh.parent.getWorldQuaternion(_q2)).invert());
    sh.visible = r.seen;
    THRUST.value = calm ? 0 : r.thrust; DOCKING.value = r.docking;
    // the odd puff of its thrusters while it brakes and lines up: one jet at a time, each a second and a half
    const tt = time % ROUND;
    for (let i = 0; i < 4; i++) {
      const life = PUFF.value.getComponent(i);
      if (life > 0) PUFF.value.setComponent(i, life + dt / 1.5 >= 1 ? 0 : life + dt / 1.5);
    }
    if (!calm && ((tt > 36 && tt < 90) || (tt > 122 && tt < 142)) && time > puffNext) {
      PUFF.value.setComponent(Math.floor(Math.random() * 4), 0.002);
      puffNext = time + 2.5 + Math.random() * 5;
    }
    if (calm) PUFF.value.set(0, 0, 0, 0);
  }
  frameFloods();
}

export function outsideLeave(): void {
  drum = dish = null; wings = []; main = shuttle = null; drifts = []; floodsAt = []; dock.ok = false;
  PUFF.value.set(0, 0, 0, 0); THRUST.value = 0; DOCKING.value = 0;
}

if (import.meta.env.DEV) (globalThis as Record<string, unknown>).__outside = { LOOK, FLOODS, dock };
