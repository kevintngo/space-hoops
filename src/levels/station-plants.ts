// Bay 07's garden: the looks of the plants on the hydroponic racks (tools/blender/stationprops.py, `hydro-rack`), and of
// the clear channels they grow in.
//
// prop_leaf: leaves, stems, fruit, roots, flowers and tags, all out of one atlas (public/assets/props/garden.webp, made by
// tools/plants.mjs) on shaped sheets cut by its alpha. Corner colour: rgb tints the picture, alpha is how open the corner
// is (dark in the heart of a plant). Second uv (TEXCOORD_1):
//   x = (how much of the rack's own grow lamp falls on it, 0..40) + how far it sways (0..0.98)
//   y, as glTF stores it (1 - v): kind + phase, kind 0 leaf, 1 glossy leaf, 2 fruit, 3 stem and root, 4 petal and tag
// prop_clear: the channels' acrylic walls (uv1.x = 0) and the nutrient water in them (uv1.x = 1).
import { DoubleSide, MeshDepthMaterial, MeshStandardMaterial, RGBADepthPacking, Vector2, type Texture } from 'three';
import { NOISE, after, head, picture, rework, world, type Shader } from '../engine/surfaces';
import { UI } from '../ui/state';
import { TIME, vec3, type RGB } from '../world/paint';

/** The rack's own lamp bars, as they light the leaves under them: full-spectrum white, a touch warm, a pink edge. */
export const GROW_LIGHT: RGB = [1.0, 0.84, 0.86];
/** how strongly (linear light, on a leaf right under a bar) */
const GROW_POWER = 2.2;
/** the air from the vents: still when the player asks for calm */
const SWAY = { get value(): number { return UI.calm ? 0 : 1; } };

/** The sway, the same for the picture and the shadow: a slow lean down the hall, a quicker turn, a flutter at the tips. */
const SWAY_GLSL = /* glsl */ `
attribute vec2 uv1;
uniform float uTime, uSway;
vec3 leafSway(vec3 p, vec2 k){
  float sw = fract(k.x)*uSway;
  float q = 1. - k.y; float ph = fract(q + 1e-4)*6.2832;
  vec3 w = (modelMatrix*vec4(p, 1.)).xyz;
  float t = uTime;
  float lean = sin(t*0.9 + ph + w.z*0.55)*0.6 + sin(t*1.7 + ph*1.3 - w.z*0.8)*0.4;
  float turn = sin(t*2.3 + ph*2.1 + w.x*3.)*0.5;
  float flutter = sin(t*7.3 + ph*5. + (w.x + w.y + w.z)*40.)*0.25*sw;
  return vec3(0.35*turn + flutter, 0.3*flutter, lean + 0.25)*sw*0.028;
}`;

function swaying(s: Shader): void {
  s.uniforms.uTime = TIME; s.uniforms.uSway = SWAY;
  s.vertexShader = head(s.vertexShader, SWAY_GLSL);
  s.vertexShader = after(s.vertexShader, '#include <begin_vertex>', 'transformed += leafSway(transformed, uv1);');
}

/** The plants' material (two-sided, cut by the atlas' alpha) and what they are drawn with into the shadow map. */
function leafMaterial(atlas: Texture, normals: Texture | null): MeshStandardMaterial {
  const m = new MeshStandardMaterial({
    map: atlas, normalMap: normals, normalScale: new Vector2(0.7, 0.7), color: 0xffffff, vertexColors: true, side: DoubleSide,
    roughness: 0.5, metalness: 0, envMapIntensity: 0.45, alphaTest: 0.5, alphaToCoverage: true,
  });
  rework(m, 'station-leaf', (s) => {
    world(s);
    swaying(s);
    s.uniforms.uGrow = { value: GROW_LIGHT.map((c) => c * GROW_POWER) };
    s.vertexShader = head(s.vertexShader, 'varying vec4 vLeaf, vTint;');
    s.vertexShader = after(s.vertexShader, '#include <begin_vertex>', /* glsl */ `{
      float q = 1. - uv1.y; float kind = floor(q + 1e-3);
      vLeaf = vec4(floor(uv1.x)/40., kind, fract(uv1.x), q - kind);
      #if defined(USE_COLOR_ALPHA)
      vTint = color;
      #else
      vTint = vec4(1.);
      #endif
    }`);
    s.fragmentShader = head(s.fragmentShader, `${NOISE}
      uniform vec3 uGrow;
      varying vec4 vLeaf, vTint;
      vec3 lTex; float lA, lOpen, lTrans, lKind;
      vec3 lTransCol;`);
    // light through the leaf: what falls on its far side comes through, yellower; most when the eye looks toward the light
    s.fragmentShader = after(s.fragmentShader, '#include <lights_physical_pars_fragment>', /* glsl */ `
      void RE_Direct_Leaf(const in IncidentLight directLight, const in vec3 geometryPosition, const in vec3 geometryNormal, const in vec3 geometryViewDir, const in vec3 geometryClearcoatNormal, const in PhysicalMaterial material, inout ReflectedLight reflectedLight) {
        RE_Direct_Physical(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
        float back = clamp(-dot(geometryNormal, directLight.direction), 0., 1.);
        float thru = pow(clamp(dot(-geometryViewDir, directLight.direction), 0., 1.), 4.);
        reflectedLight.directDiffuse += directLight.color*lTransCol*lTrans*(0.55*back + 1.6*thru*(0.35 + 0.65*back));
      }
      #undef RE_Direct
      #define RE_Direct RE_Direct_Leaf`);
    // the cut: kept as thick at a distance as near (the alpha is raised as the picture is shrunk, so leaves do not thin away)
    s.fragmentShader = after(s.fragmentShader, '#include <map_fragment>', /* glsl */ `{
      lTex = diffuseColor.rgb; lA = diffuseColor.a;
      vec2 tx = dFdx(vMapUv)*2048., ty = dFdy(vMapUv)*2048.;
      float lod = max(0., 0.5*log2(max(dot(tx, tx), dot(ty, ty))));
      lA *= 1. + 0.28*lod;
    }`);
    s.fragmentShader = after(s.fragmentShader, '#include <color_fragment>', /* glsl */ `{
      lOpen = clamp(vTint.a, 0., 1.);
      lKind = vLeaf.y;
      vec3 c = lTex*vTint.rgb;
      // a little more life in the colour, and the heart of the plant in its own shade
      float l = dot(c, vec3(0.3, 0.55, 0.15));
      c = max(mix(vec3(l), c, 1.15), 0.);
      c *= mix(0.32, 1., pow(lOpen, 0.8))*(0.93 + 0.14*noise3(vWp*23.));
      diffuseColor.rgb = c;
      diffuseColor.a = lA;
      lTrans = lKind < 0.5 ? 0.9 : lKind < 1.5 ? 0.55 : lKind < 2.5 ? 0.22 : lKind < 3.5 ? 0.5 : 0.6;
      lTransCol = c*vec3(1.05, 1.25, 0.55)*(0.4 + 0.6*lOpen);
    }`);
    s.fragmentShader = after(s.fragmentShader, '#include <roughnessmap_fragment>', /* glsl */
      'roughnessFactor = lKind < 0.5 ? 0.55 : lKind < 1.5 ? 0.33 : lKind < 2.5 ? 0.2 : lKind < 3.5 ? 0.65 : 0.45;');
    // the rack's own lamps from above (baked per corner), and the sky's light kept out of the heart of a plant
    s.fragmentShader = after(s.fragmentShader, '#include <lights_fragment_end>', /* glsl */ `{
      float up = abs(normalize(vWn).y);
      vec3 lamp = uGrow*vLeaf.x*vLeaf.x*(0.55 + 0.45*up);
      reflectedLight.directDiffuse += lamp*diffuseColor.rgb*(1. + 0.6*lTrans);
      reflectedLight.indirectDiffuse *= 0.35 + 0.65*lOpen;
      reflectedLight.indirectSpecular *= 0.3 + 0.7*lOpen;
    }`);
  });
  const shade = new MeshDepthMaterial({ map: atlas, alphaTest: 0.5, depthPacking: RGBADepthPacking, side: DoubleSide });
  rework(shade, 'station-leaf-depth', (s) => swaying(s));
  m.userData = { shade };
  return m;
}

/** The channels' clear walls (a faint cool glass, brighter at a glancing look) and the nutrient water in them. */
function clearMaterial(): MeshStandardMaterial {
  const m = new MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.06, metalness: 0, envMapIntensity: 1.5, transparent: true, depthWrite: false });
  rework(m, 'station-clear', (s) => {
    world(s);
    s.uniforms.uTime = TIME;
    s.vertexShader = head(s.vertexShader, 'attribute vec2 uv1; varying float vWater;');
    s.vertexShader = after(s.vertexShader, '#include <begin_vertex>', 'vWater = uv1.x;');
    s.fragmentShader = head(s.fragmentShader, `${NOISE} uniform float uTime; varying float vWater; float cFres;`);
    s.fragmentShader = after(s.fragmentShader, '#include <color_fragment>', /* glsl */ `{
      vec3 v = normalize(cameraPosition - vWp);
      cFres = pow(1. - abs(dot(v, normalize(vWn))), 4.);
      if (vWater > 0.5) {
        diffuseColor.rgb = vec3(0.07, 0.26, 0.17)*(0.94 + 0.12*noise3(vWp*vec3(3., 12., 3.) + vec3(0., uTime*0.2, 0.)));
        diffuseColor.a = 0.26 + 0.35*cFres;
      } else {
        diffuseColor.rgb = vec3(0.6, 0.7, 0.72)*0.25;
        diffuseColor.a = 0.1 + 0.55*cFres;
      }
    }`);
    s.fragmentShader = after(s.fragmentShader, '#include <emissivemap_fragment>',
      `totalEmissiveRadiance += vWater > 0.5 ? ${vec3(GROW_LIGHT)}*vec3(0.05, 0.16, 0.1) : vec3(0.);`);
  });
  m.userData = { cast: false };
  return m;
}

/** The garden's looks, by material name, for the level's table. With no atlas the plants are not drawn. */
export async function gardenLooks(): Promise<{ prop_leaf: MeshStandardMaterial; prop_clear: MeshStandardMaterial }> {
  const flat = (t: Texture): Texture => { t.flipY = false; t.needsUpdate = true; return t; };
  const [atlas, normals] = await Promise.all([
    picture('assets/props/garden.webp', true, false).then(flat).catch(() => null),
    picture('assets/props/garden_n.webp', false, false).then(flat).catch(() => null),
  ]);
  if (!atlas) console.warn('Bay 07: no garden.webp; the plants are not drawn');
  const leaf = atlas ? leafMaterial(atlas, normals) : new MeshStandardMaterial({ visible: false });
  return { prop_leaf: leaf, prop_clear: clearMaterial() };
}
