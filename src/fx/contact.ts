import { BufferAttribute, BufferGeometry, Mesh, NormalBlending, ShaderMaterial, type Vector3 } from 'three';
import { camera } from '../engine/post';
import { Look } from '../engine/look';

export const CONTACT_LAYER = 3;
const MAX = 6;

export class Contact {
  mesh: Mesh;
  private at: Float32Array;
  private n = 0;
  constructor() {
    const g = new BufferGeometry();
    const corner = new Float32Array(MAX * 4 * 2), idx: number[] = [];
    for (let i = 0; i < MAX; i++) {
      corner.set([-1, -1, 1, -1, 1, 1, -1, 1], i * 8);
      const b = i * 4; idx.push(b, b + 2, b + 1, b, b + 3, b + 2);
    }
    this.at = new Float32Array(MAX * 4 * 4);
    g.setAttribute('position', new BufferAttribute(new Float32Array(MAX * 4 * 3), 3));
    g.setAttribute('corner', new BufferAttribute(corner, 2));
    g.setAttribute('at', new BufferAttribute(this.at, 4));
    g.setIndex(idx);
    const m = new ShaderMaterial({
      vertexShader:  `attribute vec2 corner; attribute vec4 at; varying vec2 vC; varying float vK;
        void main(){ vC = corner; vK = at.w*step(0.001, at.z);
          vec3 p = vec3(at.x + corner.x*at.z, 0.012, at.y + corner.y*at.z);
          gl_Position = projectionMatrix*viewMatrix*vec4(p, 1.); }`,
      fragmentShader:  `varying vec2 vC; varying float vK;
        uniform float uOn;
        void main(){ float r = length(vC); float a = uOn*vK*(0.55*pow(max(0., 1. - r), 2.) + 0.45*max(0., 1. - r*r)); if (a < 0.003) discard; gl_FragColor = vec4(0., 0., 0., a); }`,
      transparent: true, depthWrite: false, blending: NormalBlending,
      polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    });
    this.mesh = new Mesh(g, m);
    m.uniforms.uOn = { value: 1 };
    this.mesh.onBeforeRender = () => { m.uniforms.uOn.value = Look.contact ? 1 : 0; };
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = -1;
    this.mesh.layers.set(CONTACT_LAYER);
    camera.layers.enable(CONTACT_LAYER);
  }

  begin(): void { this.n = 0; }
  add(p: Vector3, lift: number, r: number, dark: number): void {
    if (this.n >= MAX) return;
    const h = Math.max(0, p.y + lift), k = Math.max(0, 1 - h / 2.6);
    const size = r * (1 + h * 0.55), a = dark * k * k;
    for (let c = 0; c < 4; c++) this.at.set([p.x, p.z, size, a], (this.n * 4 + c) * 4);
    this.n++;
  }
  end(): void {
    for (let i = this.n; i < MAX; i++) for (let c = 0; c < 4; c++) this.at[(i * 4 + c) * 4 + 2] = 0;
    (this.mesh.geometry.getAttribute('at') as BufferAttribute).needsUpdate = true;
    this.mesh.visible = this.n > 0;
  }
}
