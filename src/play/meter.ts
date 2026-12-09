// The shot's timing, shown where the player is already looking: a ring on the ground round his feet. It fills from
// the side nearest the eye, both ways round, as E is held; the two short green marks near the far side are where to
// let go. At the release the whole ring flashes: green on the mark, amber near it, red well off.
//   ?meter=0 hides it (the release can be timed by his jump alone: the mark is the top of it).
import { Color, Mesh, RingGeometry, ShaderMaterial, Vector3 } from 'three';
import { scene } from '../engine/post';

const U = { uFill: { value: 0 }, uLo: { value: 0.85 }, uHi: { value: 0.97 }, uOn: { value: 0 }, uFlash: { value: new Color() }, uFlashK: { value: 0 } };
const COLOURS = { perfect: new Color(0.2, 1.0, 0.42), near: new Color(1.0, 0.72, 0.2), off: new Color(1.0, 0.25, 0.18) };
const HIDE = typeof location !== 'undefined' && new URLSearchParams(location.search).get('meter') === '0';

export const Meter = {
  mesh: null as unknown as Mesh,
  asked: false, flashT: 9,

  init(): void {
    const geo = new RingGeometry(0.5, 0.66, 96, 1);
    geo.rotateX(-Math.PI / 2);
    const mat = new ShaderMaterial({
      uniforms: U, transparent: true, depthWrite: false, fog: false,
      vertexShader: 'varying vec2 vP; void main(){ vP = position.xz; gl_Position = projectionMatrix*modelViewMatrix*vec4(position, 1.); }',
      fragmentShader: /* glsl */ `precision highp float; varying vec2 vP;
        uniform float uFill, uLo, uHi, uOn, uFlashK; uniform vec3 uFlash;
        void main(){
          float r = length(vP), a = abs(atan(vP.x, -vP.y))/3.14159265;          // 0 at the near side, 1 at the far
          float band = smoothstep(0.5, 0.52, r)*(1. - smoothstep(0.64, 0.66, r));
          float lit = 1. - smoothstep(uFill - 0.004, uFill + 0.004, a);
          float mark = smoothstep(uLo - 0.004, uLo + 0.004, a)*(1. - smoothstep(uHi - 0.004, uHi + 0.004, a));
          vec3 col = vec3(1., 0.95, 0.88)*(0.2 + 1.5*lit);
          col = mix(col, vec3(0.2, 1., 0.42)*(0.7 + 2.2*lit), mark);
          float alpha = band*(0.3 + 0.7*max(lit, mark))*uOn;
          col = mix(col, uFlash*2.6, uFlashK); alpha = max(alpha, band*uFlashK);
          gl_FragColor = vec4(col, alpha);
        }`,
    });
    this.mesh = new Mesh(geo, mat);
    this.mesh.renderOrder = 5; this.mesh.visible = false;
    scene.add(this.mesh);
  },
  /** Called every frame the ring should be up: how full it is, and where its mark lies. */
  show(fill: number, lo: number, hi: number): void {
    U.uFill.value = Math.min(fill, 1); U.uLo.value = lo; U.uHi.value = hi; this.asked = true;
  },
  flash(kind: 'perfect' | 'near' | 'off'): void { U.uFlash.value.copy(COLOURS[kind]); this.flashT = 0; },

  frame(dt: number, at: Vector3, yaw: number): void {
    U.uOn.value = Math.max(0, Math.min(1, U.uOn.value + (this.asked ? 9 : -5) * dt));
    this.asked = false;
    this.flashT += dt;
    const k = Math.max(0, 1 - this.flashT / 0.55);
    U.uFlashK.value = k * k;
    this.mesh.visible = !HIDE && (U.uOn.value > 0.01 || k > 0);
    this.mesh.position.set(at.x, 0.045, at.z);
    this.mesh.rotation.y = yaw;
    this.mesh.scale.setScalar(1 + 0.3 * (1 - k) * (k > 0 ? 1 : 0));
  },
};
