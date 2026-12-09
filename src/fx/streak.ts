// A ball's smear in flight: what a camera's shutter leaves of something fast, a short soft wake behind the ball the
// ball's own colour, longest and strongest at the fastest, gone below a quick pass's speed (never on a dribble). One
// card per ball, turned to face the eye along the line it flies; the ball itself covers the card's head. Seen only by
// the game's own eye (the contact shade's layer): the mirror and the reflections never see it.
import { BufferAttribute, BufferGeometry, DoubleSide, Mesh, NormalBlending, ShaderMaterial, type Vector3 } from 'three';
import { CONTACT_LAYER } from './contact';

const MAX = 4;

export class Streak {
  mesh: Mesh;
  private head: Float32Array;
  private tail: Float32Array;
  private n = 0;
  constructor() {
    const g = new BufferGeometry();
    // each card: four corners (x: 0 the tail end, 1 the head; y: across, -1..1); its head (xyz, radius) and its tail (xyz, strength)
    const corner = new Float32Array(MAX * 4 * 2), idx: number[] = [];
    for (let i = 0; i < MAX; i++) {
      corner.set([0, -1, 1, -1, 1, 1, 0, 1], i * 8);
      const b = i * 4; idx.push(b, b + 1, b + 2, b, b + 2, b + 3);
    }
    this.head = new Float32Array(MAX * 4 * 4);
    this.tail = new Float32Array(MAX * 4 * 4);
    g.setAttribute('position', new BufferAttribute(new Float32Array(MAX * 4 * 3), 3));
    g.setAttribute('corner', new BufferAttribute(corner, 2));
    g.setAttribute('head', new BufferAttribute(this.head, 4));
    g.setAttribute('tail', new BufferAttribute(this.tail, 4));
    g.setIndex(idx);
    const m = new ShaderMaterial({
      vertexShader: /* glsl */ `attribute vec2 corner; attribute vec4 head, tail; varying vec2 vC; varying float vK, vR;
        void main(){
          vec4 h = viewMatrix*vec4(head.xyz, 1.), t = viewMatrix*vec4(tail.xyz, 1.);
          vec2 d = h.xy - t.xy; float L = length(d);
          vec2 dir = L > 1e-5 ? d/L : vec2(1., 0.), side = vec2(-dir.y, dir.x);
          float r = head.w;
          // from a radius behind the tail to the head, a ball wide
          vec4 p = mix(t, h, corner.x);
          p.xy += dir*r*(corner.x*2. - 1.) + side*r*corner.y;
          vC = vec2(corner.x, corner.y); vR = r/max(L + 2.*r, 1e-4); vK = tail.w;
          gl_Position = projectionMatrix*p;
        }`,
      fragmentShader: /* glsl */ `varying vec2 vC; varying float vK, vR; uniform vec3 uCol;
        void main(){
          // fading from the head to nothing at the tail, and soft across
          float along = smoothstep(0., 1. - vR, vC.x), across = pow(max(1. - vC.y*vC.y, 0.), 1.5);
          float a = vK*along*along*across;
          if (a < 0.003) discard;
          gl_FragColor = vec4(uCol, a);
        }`,
      uniforms: { uCol: { value: [0.62, 0.25, 0.08] } },
      transparent: true, depthWrite: false, blending: NormalBlending, side: DoubleSide,
    });
    this.mesh = new Mesh(g, m);
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = 5;
    this.mesh.layers.set(CONTACT_LAYER);
    this.mesh.visible = false;
  }

  begin(): void { this.n = 0; }
  /** A smear behind a ball at `p` of radius `r` flying at `v`: `len` s of its flight long, `k` strong (0..1). */
  add(p: Vector3, r: number, v: Vector3, len: number, k: number): void {
    if (this.n >= MAX || k < 0.004) return;
    for (let c = 0; c < 4; c++) {
      const o = (this.n * 4 + c) * 4;
      this.head[o] = p.x; this.head[o + 1] = p.y; this.head[o + 2] = p.z; this.head[o + 3] = r;
      this.tail[o] = p.x - v.x * len; this.tail[o + 1] = p.y - v.y * len; this.tail[o + 2] = p.z - v.z * len; this.tail[o + 3] = k;
    }
    this.n++;
  }
  end(): void {
    for (let i = this.n; i < MAX; i++) for (let c = 0; c < 4; c++) this.tail[(i * 4 + c) * 4 + 3] = 0;
    (this.mesh.geometry.getAttribute('head') as BufferAttribute).needsUpdate = true;
    (this.mesh.geometry.getAttribute('tail') as BufferAttribute).needsUpdate = true;
    this.mesh.visible = this.n > 0;
  }
}
