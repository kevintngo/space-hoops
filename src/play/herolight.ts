import { Color, Vector2, Vector3, type HemisphereLight, type Light, type Object3D, type PointLight, type SpotLight } from 'three';
import { Look } from '../engine/look';

export const HERO_LIGHT = {
  fill: [1.0, 0.97, 0.93] as [number, number, number],
  ratio: 1.0,
  floor: 1.8,
  ceiling: 6,
  from: [0.7, 0.5, 1.0] as [number, number, number],
  wrap: 0.55,
  rim: [0.72, 0.84, 1.0] as [number, number, number],
  rimPower: 0.9,
  rimFrom: [-0.3, 0.45, -1.0] as [number, number, number],
  on: 1,
};

export const HERO_LOOK = { rim: 2.2, fill: 1.15, floor: 1.2, edge: 1.7, hold: 0.22 };

const _p = new Vector3(), _q = new Vector3(), _d = new Vector3();
const lum = (c: Color): number => 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;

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

export class HeroLight {
  uniforms = {
    uFill: { value: new Color() }, uFillDir: { value: new Vector3() }, uWrap: { value: 0.5 },
    uRimC: { value: new Color() }, uRimDir: { value: new Vector3() },
    uRimShape: { value: new Vector2(2.5, 0.5) },
  };
  private key = -1;
  private last = 0;

  frame(scene: Object3D, head: Vector3, toon: number): void {
    const H = HERO_LIGHT, u = this.uniforms, now = performance.now();
    if (now - this.last > 4) {
      const k = keyAt(scene, head) * (1 - 0.2 * toon);
      const dt = this.key < 0 ? 1 : Math.min(1, (now - this.last) / 1000);
      this.key = this.key < 0 ? k : this.key + (k - this.key) * (1 - Math.exp(-dt * 4));
      this.last = now;
    }
    const lk = Look.rim ? HERO_LOOK : null;
    const f = Math.min(H.ceiling, Math.max(H.floor * (lk ? lk.floor : 1), this.key * H.ratio * (lk ? lk.fill : 1))) * H.on;
    u.uFill.value.setRGB(...H.fill).multiplyScalar(f);
    u.uRimC.value.setRGB(...H.rim).multiplyScalar(f * H.rimPower * (lk ? lk.rim : 1));
    u.uFillDir.value.set(...H.from).normalize();
    u.uRimDir.value.set(...H.rimFrom).normalize();
    u.uWrap.value = H.wrap;
    u.uRimShape.value.set(lk ? lk.edge : 2.5, lk ? lk.hold : 0.5);
  }
}

export const HERO_GLSL = {
  head: 'uniform vec3 uFill, uFillDir, uRimC, uRimDir; uniform float uWrap; uniform vec2 uRimShape;',
  light:  `{
    vec3 bd = BRDF_Lambert(material.diffuseColor);
    float got = dot(reflectedLight.directDiffuse + reflectedLight.indirectDiffuse, vec3(0.2126, 0.7152, 0.0722))/max(dot(bd, vec3(0.2126, 0.7152, 0.0722)), 0.004);
    float nf = clamp((dot(normal, uFillDir) + uWrap)/(1. + uWrap), 0., 1.);
    vec3 F = uFill*nf*(2. - nf)*0.75; float fl = dot(F, vec3(0.2126, 0.7152, 0.0722));
    reflectedLight.directDiffuse += F*(fl*fl/(fl*fl + got*got + 1e-6))*bd;
    float ed = pow(1. - clamp(dot(normal, normalize(vViewPosition)), 0., 1.), uRimShape.x)*clamp(dot(normal, uRimDir) + 0.35, 0., 1.);
    vec3 R = uRimC*ed; float rl = dot(R, vec3(0.2126, 0.7152, 0.0722));
    reflectedLight.directDiffuse += R*(rl/(rl + uRimShape.y*got + 1e-4))*bd;
  }`,
};
