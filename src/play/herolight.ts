// The figures' own light: a soft fill from the eye's side and a gentle rim from behind, as a film or a game lights its
// players. It belongs to each figure (a term in his shader, not a light in the scene, so the floor and the props are
// not lifted with him) and travels with the eye, so his face reads whichever way he turns. It tops up and does not add:
// where the level's own light already reaches a point of him it gives almost nothing, where that light leaves him dark it
// brings him up to a fill set below the brightest light on him (about 1:2 to 1:3 across the face), so his face keeps its modelling and is
// never flat, glowing or pasted in. No pass and no draw of its own: a few lines in his shader and a walk over the lights.
import { Color, Vector2, Vector3, type HemisphereLight, type Light, type Object3D, type PointLight, type SpotLight } from 'three';
import { Look } from '../engine/look';

/** What a level may set (and what the dev object shows, to be tried live). */
export const HERO_LIGHT = {
  /** the fill's colour (warm-neutral), and how strong it is against the brightest light on him (1: where the level's light misses his face the fill comes to about half of what its light would give, shaped by
   *  where it comes from and wrapped; on a face the level does light it only fills the shade, about 1:2 to 1:3) */
  fill: [1.0, 0.97, 0.93] as [number, number, number],
  ratio: 1.0,
  /** never less than this (irradiance), wherever he stands, nor more than that */
  floor: 1.8,
  ceiling: 6,
  /** where it comes from, in the eye's own space: right of it, above it, from it */
  from: [0.7, 0.5, 1.0] as [number, number, number],
  /** how far it wraps round him (0: a hard terminator .. 1: half way round the back) */
  wrap: 0.55,
  /** the rim from behind him: its colour, strength (against the fill) and where it comes from, in the eye's space */
  rim: [0.72, 0.84, 1.0] as [number, number, number],
  rimPower: 0.9,
  rimFrom: [-0.3, 0.45, -1.0] as [number, number, number],
  /** 0: the rig off (as the level alone lights him) */
  on: 1,
};

/** The finishing pass's share (look.ts, switch `rim`): the rim's strength, the fill's, and the fill's floor, each against the above. */
export const HERO_LOOK = { rim: 2.2, fill: 1.15, floor: 1.2, edge: 1.7, hold: 0.22 };

const _p = new Vector3(), _q = new Vector3(), _d = new Vector3();
const lum = (c: Color): number => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

/** The brightest single light reaching a point (its luminance, as irradiance on a surface square to it, unshadowed). */
function keyAt(root: Object3D, at: Vector3): number {
  let best = 0;
  root.traverseVisible((o) => {
    const l = o as Light;
    if (!l.isLight || l.intensity <= 0 || (l as unknown as HemisphereLight).isHemisphereLight || (l as unknown as { isAmbientLight?: boolean }).isAmbientLight) return;
    let e = l.intensity * lum(l.color);
    const pl = l as PointLight;
    if (pl.isPointLight || (l as SpotLight).isSpotLight) {
      l.getWorldPosition(_q);
      const d = _q.distanceTo(at);
      e /= Math.max(Math.pow(d, pl.decay), 0.01);
      if (pl.distance > 0) e *= Math.pow(Math.max(0, 1 - Math.pow(d / pl.distance, 4)), 2);
      const sl = l as SpotLight;
      if (sl.isSpotLight) {
        sl.target.getWorldPosition(_d).sub(_q).normalize();
        const cos = _p.copy(at).sub(_q).normalize().dot(_d), c0 = Math.cos(sl.angle), c1 = Math.cos(sl.angle * (1 - sl.penumbra));
        const t = Math.min(1, Math.max(0, (cos - c0) / Math.max(c1 - c0, 1e-4)));
        e *= t * t * (3 - 2 * t);
      }
    }
    if (e > best) best = e;
  });
  return best;
}

/** One figure's share of the rig: its uniforms, and what keeps them up to date as he moves and the eye turns. */
export class HeroLight {
  uniforms = {
    uFill: { value: new Color() }, uFillDir: { value: new Vector3() }, uWrap: { value: 0.5 },
    uRimC: { value: new Color() }, uRimDir: { value: new Vector3() },
    /** the rim's falloff from the edge in (a power), and how much the level's own light on a point holds it back */
    uRimShape: { value: new Vector2(2.5, 0.5) },
  };
  private key = -1;
  private last = 0;

  /** Before he is drawn: where the eye is, and how bright the brightest light on him is (eased, so a lamp passed under does not pop). */
  frame(scene: Object3D, head: Vector3, toon: number): void {
    const H = HERO_LIGHT, u = this.uniforms, now = performance.now();
    if (now - this.last > 4) {
      const k = keyAt(scene, head) * (1 - 0.2 * toon);
      const dt = this.key < 0 ? 1 : Math.min(1, (now - this.last) / 1000);
      this.key = this.key < 0 ? k : this.key + (k - this.key) * (1 - Math.exp(-dt * 4));
      this.last = now;
    }
    // (the finishing pass, look.ts: a stronger rim from the star's side and a fill a little higher, so he stands off the hall)
    const lk = Look.rim ? HERO_LOOK : null;
    const f = Math.min(H.ceiling, Math.max(H.floor * (lk ? lk.floor : 1), this.key * H.ratio * (lk ? lk.fill : 1))) * H.on;
    u.uFill.value.setRGB(...H.fill).multiplyScalar(f);
    u.uRimC.value.setRGB(...H.rim).multiplyScalar(f * H.rimPower * (lk ? lk.rim : 1));
    u.uFillDir.value.set(...H.from).normalize();
    u.uRimDir.value.set(...H.rimFrom).normalize();
    u.uWrap.value = H.wrap;
    // (the ink line round him covers the very edge, where a tight rim lives: so a wider one, held back less)
    u.uRimShape.value.set(lk ? lk.edge : 2.5, lk ? lk.hold : 0.5);
  }
}

/** The lines it puts in a MeshStandardMaterial's shader: declarations (head) and the light itself (after lights_fragment_end). */
export const HERO_GLSL = {
  head: 'uniform vec3 uFill, uFillDir, uRimC, uRimDir; uniform float uWrap; uniform vec2 uRimShape;',
  light: /* glsl */ `{
    // what the level gives this point (its light over the light a white of this colour would give it)
    vec3 bd = BRDF_Lambert(material.diffuseColor);
    float got = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.2126, 0.7152, 0.0722))/max(dot(bd, vec3(0.2126, 0.7152, 0.0722)), 0.004);
    // the fill, wrapped, topped up and not added: all of it where the level leaves him dark, half where the level gives
    // as much, next to nothing where it gives more (F*F^2/(F^2 + what is there^2))
    float nf = clamp((dot(normal, uFillDir) + uWrap)/(1. + uWrap), 0., 1.);
    vec3 F = uFill*nf*(2. - nf)*0.75; float fl = dot(F, vec3(0.2126, 0.7152, 0.0722));
    reflectedLight.directDiffuse += F*(fl*fl/(fl*fl + got*got + 1e-6))*bd;
    // the rim: only at the edges as the eye sees him, and only on the side the light behind him would touch
    float ed = pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), uRimShape.x)*clamp(dot(normal, uRimDir) + 0.35, 0., 1.);
    vec3 R = uRimC*ed; float rl = dot(R, vec3(0.2126, 0.7152, 0.0722));
    reflectedLight.directDiffuse += R*(rl/(rl + uRimShape.y*got + 1e-4))*bd;
  }`,
};
