// A face on a screen: the visor of a helmeted character (Rook) is a display under glass, and his eyes and his mood are
// drawn on it by the armour's shader (figure.ts, `plates`). Nothing of it is a picture: each eye is a shape worked out
// for every lit cell of an LED grid, so it is crisp at any size, and changing a face costs nothing.
//
// What makes it read as a screen: the shapes are quantised to the grid (the gaps between its cells show close up, and
// fade to an even glow when the cells are smaller than the screen's own pixels); unlit cells glow faintly; alternate
// rows are a touch dimmer and a brighter band of refresh rolls down; the picture flickers a hair and tears sideways
// row by row for a moment when he is hit hard; it sits a little behind the glass (it shifts against the visor's rim as
// the eye moves round him); and the glass in front of it catches the hall's light. With UI.calm none of it moves:
// faces swap plainly.
//
// What drives it (`Visor`): the calls of the match (Match.listen), keyed to the side this figure plays on (side 0 is
// whoever the player is, so with `?as=mech` he is on side 0); whose ball it is; free play and the challenge; a blink
// every few seconds and small glances of his own; his eyes following the ball, or his man. A cut scene may force a
// face for a moment with `mood(figure, 'challenge', seconds)`.
import { Color, Vector2, Vector3, Vector4, type Bone, type Object3D } from 'three';
import { Match, type Called } from '../game/match';
import { Ball } from '../play/ball';
import { Eye } from '../play/eye';
import { UI } from '../ui/state';

/** Where the visor lies in the armour's second uvs (u0, v0, u1, v1, with v up as Blender has it): tools/blender/armor.py
 *  lays the visor's faces flat there, and the game draws the face there. */
export const VISOR_RECT = [0.0, 0.885, 0.3, 0.995] as const;

export type Mood =
  | 'neutral' | 'blink' | 'focused' | 'happy' | 'annoyed' | 'surprised' | 'smug' | 'intense' | 'winner' | 'loser'
  | 'practice' | 'content' | 'wince' | 'curious' | 'challenge';

// ---- the faces. Each eye: a rounded box (half width, half height, corner), an upper lid cut (height, and its slope:
// + the inner end lower), a lower lid cut (the same), an arc cut from below (^ eyes), a star, a hole in the middle, a
// tilt, and where its middle is on the visor (m; x his left, y up). The right eye is the left one mirrored unless given.
interface EyeShape { w: number; h: number; r: number; lid?: [number, number]; low?: [number, number]; arc?: number; star?: number; hole?: number; tilt?: number; cx?: number; cy?: number }
interface Face { eyes: [EyeShape, EyeShape?]; col: [number, number, number] }
const AMBER: [number, number, number] = [1.0, 0.55, 0.12];
const FACES: Record<Mood, Face> = {
  neutral: { eyes: [{ w: 0.034, h: 0.044, r: 0.02 }], col: AMBER },
  blink: { eyes: [{ w: 0.036, h: 0.004, r: 0.004 }], col: AMBER },
  practice: { eyes: [{ w: 0.033, h: 0.036, r: 0.033 }], col: [1.0, 0.62, 0.2] },
  focused: { eyes: [{ w: 0.042, h: 0.04, r: 0.012, lid: [0.011, 0.14], low: [-0.019, 0] }], col: [1.0, 0.42, 0.06] },
  happy: { eyes: [{ w: 0.04, h: 0.04, r: 0.04, arc: 0.021, cy: -0.062 }], col: [0.5, 1.0, 0.22] },
  content: { eyes: [{ w: 0.035, h: 0.035, r: 0.035, arc: 0.019, cy: -0.064 }], col: [0.9, 0.85, 0.25] },
  // (flat slits under a lid pressed down at the inner end: grumpy, not fierce)
  annoyed: { eyes: [{ w: 0.044, h: 0.04, r: 0.008, lid: [0.0, 0.4], low: [-0.024, 0.0] }], col: [1.0, 0.16, 0.06] },
  wince: { eyes: [{ w: 0.04, h: 0.007, r: 0.007, tilt: 0.32 }], col: [1.0, 0.32, 0.08] },
  surprised: { eyes: [{ w: 0.048, h: 0.054, r: 0.048, hole: 0.017, cy: -0.058 }], col: [0.55, 0.9, 1.0] },
  // (half-moons, lids down, slid to one side: a look down his nose)
  smug: { eyes: [{ w: 0.044, h: 0.042, r: 0.042, lid: [-0.008, -0.12], cx: 0.092 }, { w: 0.044, h: 0.042, r: 0.042, lid: [0.004, -0.12], cx: 0.058 }], col: [1.0, 0.38, 0.68] },
  curious: { eyes: [{ w: 0.04, h: 0.05, r: 0.04 }, { w: 0.033, h: 0.028, r: 0.02, lid: [0.006, 0.3] }], col: [0.45, 0.95, 0.85] },
  intense: { eyes: [{ w: 0.046, h: 0.04, r: 0.004, lid: [0.004, 0.75], low: [-0.022, -0.25] }], col: [1.0, 0.22, 0.04] },
  challenge: { eyes: [{ w: 0.05, h: 0.04, r: 0.003, lid: [0.002, 0.8], low: [-0.02, -0.3] }], col: [1.0, 0.18, 0.04] },
  winner: { eyes: [{ w: 0.05, h: 0.05, r: 0.0, star: 1, cy: -0.058 }], col: [1.0, 0.82, 0.25] },
  loser: { eyes: [{ w: 0.036, h: 0.034, r: 0.016, lid: [0.008, -0.6], low: [-0.03, 0], cy: -0.074 }], col: [0.25, 0.45, 1.0] },
};
const EX = 0.075, EY = -0.066;
/** an eye as the shader's four vectors */
function pack(e: EyeShape, side: number, out: Vector4[]): void {
  out[0].set(e.w, e.h, e.r, 1);
  out[1].set(e.lid?.[0] ?? 1, e.lid?.[1] ?? 0, e.low?.[0] ?? -1, e.low?.[1] ?? 0);
  out[2].set(e.arc ?? 0, e.star ?? 0, e.hole ?? 0, e.tilt ?? 0);
  out[3].set(side * (e.cx ?? EX), e.cy ?? EY, 0, 0);
}

const H = (): Vector4[] => [new Vector4(), new Vector4(), new Vector4(), new Vector4()];

// ---- the shader: declarations, and the display (run where the visor is; `pV` its place in metres, `par` the shift of
// the picture behind the glass, `fwC` how many grid cells one screen pixel spans)
export const VISOR_GLSL = {
  head: /* glsl */ `
    uniform vec4 uEyeA[2], uEyeB[2], uEyeC[2], uEyeD[2];
    uniform vec3 uFaceCol; uniform vec4 uFx; uniform float uScan; uniform vec2 uGaze; uniform vec4 uVRect, uVBox;
    float vhash(vec2 p) { vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx + 33.33); return fract((p3.x + p3.y)*p3.z); }
    float vbox(vec2 p, vec2 b, float r) { r = min(r, min(b.x, b.y)); vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
    float vstar(vec2 p, float r, float rf) {
      const vec2 k1 = vec2(0.809016994375, -0.587785252292); const vec2 k2 = vec2(-0.809016994375, -0.587785252292);
      p.x = abs(p.x); p -= 2.*max(dot(k1, p), 0.)*k1; p -= 2.*max(dot(k2, p), 0.)*k2; p.x = abs(p.x); p.y -= r;
      vec2 ba = rf*vec2(-k1.y, k1.x) - vec2(0., 1.); float h = clamp(dot(p, ba)/dot(ba, ba), 0., r);
      return length(p - ba*h)*sign(p.y*ba.x - p.x*ba.y);
    }
    // one eye, in its own frame (x outward from his face's middle)
    float veye(vec2 q, vec4 A, vec4 B, vec4 C) {
      float c = cos(C.w), s = sin(C.w); q = mat2(c, s, -s, c)*q;
      q.y /= max(A.w, 0.05);
      float d = vbox(q, A.xy, A.z);
      d = max(d, q.y - (B.x + B.y*q.x));
      d = max(d, (B.z + B.w*q.x) - q.y);
      if (C.x > 0.002) d = max(d, -vbox(q + vec2(0., C.x), A.xy, A.z));
      if (C.z > 0.002) d = max(d, C.z - length(q));
      return mix(d, vstar(q, A.x, 0.45), C.y);
    }
    // both eyes, at a place on the visor (m)
    float vface(vec2 p) {
      vec2 a = p - uEyeD[0].xy - uGaze, b = p - uEyeD[1].xy - uGaze; b.x = -b.x;
      return min(veye(a, uEyeA[0], uEyeB[0], uEyeC[0]), veye(b, uEyeA[1], uEyeB[1], uEyeC[1]));
    }`,
  display: /* glsl */ `
    {
      vec2 p = pV - par;
      float cell = 0.0072, t = uFx.x, gl = uFx.y, calm = uFx.z;
      // a hard hit: rows of the picture torn sideways, its colours split
      float row = floor(p.y/(cell*3.)), fr = floor(t*30.);
      p.x += step(1. - gl*0.75, vhash(vec2(row, fr)))*(vhash(vec2(row*1.7, fr + 3.)) - 0.5)*0.08*gl;
      vec2 cid = floor(p/cell), cc = (cid + 0.5)*cell;
      float sp = gl*0.01;
      vec3 lit = vec3(step(vface(cc + vec2(sp, 0.)), 0.), step(vface(cc), 0.), step(vface(cc - vec2(sp, 0.)), 0.));
      // each cell a rounded square with dark gaps round it (an even glow once cells are smaller than pixels)
      vec2 f = fract(p/cell) - 0.5;
      float led = 1. - smoothstep(-fwC, fwC, vbox(f, vec2(0.37), 0.13));
      led = mix(led, 0.66, smoothstep(0.3, 0.9, fwC));
      float rows = mix(1., 0.8, mod(cid.y, 2.));
      float roll = (1. - calm)*0.25*smoothstep(0.07, 0., abs(fract(p.y*3.6 + t*0.4) - 0.5));
      float flick = 1. - (1. - calm)*0.06*vhash(vec2(fr*1.3, 7.));
      float sweep = uScan >= 0. ? exp(-pow((p.x - mix(-0.22, 0.22, uScan))/0.016, 2.)) : 0.;
      vec3 disp = (max(uFaceCol*lit*(1. + uFx.w), uFaceCol*0.04) + uFaceCol*sweep*1.2)*led*rows*(1. + roll)*flick;
      // a little light off the lit shapes, in the glass between the cells
      disp += uFaceCol*exp(-max(vface(p), 0.)/0.004)*0.07*(1. + uFx.w);
      totalEmissiveRadiance += disp*1.5;
      // the glass: a hard glint of the hall's light across it, and a sheen where it turns away
      vec3 Vn = normalize(vViewPosition), Rf = reflect(-Vn, normal);
      float glint = smoothstep(0.38, 0.41, Rf.y)*smoothstep(0.55, 0.52, Rf.y);
      totalEmissiveRadiance += vec3(0.75, 0.8, 0.9)*(glint*0.16 + pow(1. - clamp(dot(normal, Vn), 0., 1.), 4.)*0.22);
    }`,
};

const forced = new WeakMap<object, Visor>();

/** Force a face on a figure's visor for a while (a cut scene). Does nothing to a figure without one. */
export function mood(figure: object, name: Mood, seconds: number): void { forced.get(figure)?.force(name, seconds); }

const _v = new Vector3(), _h = new Vector3();

export class Visor {
  uniforms = {
    uEyeA: { value: [new Vector4(), new Vector4()] }, uEyeB: { value: [new Vector4(), new Vector4()] },
    uEyeC: { value: [new Vector4(), new Vector4()] }, uEyeD: { value: [new Vector4(), new Vector4()] },
    uFaceCol: { value: new Color(...AMBER) },
    /** time, glitch (0..1), calm (0/1), flash (brightness added) */
    uFx: { value: new Vector4() },
    /** a column sweeping across the display, 0..1 (-1: none) */
    uScan: { value: -1 },
    uGaze: { value: new Vector2() },
    uVRect: { value: new Vector4(...VISOR_RECT) }, uVBox: { value: new Vector4() },
  };
  /** the face now and the face it is going to, per eye */
  private now = [H(), H()]; private to = [H(), H()];
  private col = new Color(...AMBER); private want: Mood = 'neutral';
  private event: Mood | null = null; private eventEnd = 0; private forcedMood: Mood | null = null; private forcedEnd = 0;
  private hot = false; private over: boolean | null = null;
  private t = 0; private last = -1; private blinkAt = 2; private blinkT = -1;
  private glanceAt = 3; private glance = new Vector2(); private glanceEnd = 0; private gaze = new Vector2();
  private glitch = 0; private flash = 0; private scan = -1;
  private off: () => void;

  constructor(private readonly fig: { bone: { head: Bone }; root: Object3D }, box: readonly [number, number, number, number]) {
    this.uniforms.uVBox.value.set(...box);
    for (const s of [0, 1]) { this.set(this.now[s], FACES.neutral, s); this.set(this.to[s], FACES.neutral, s); }
    this.push();
    forced.set(fig, this);
    this.off = Match.listen((c) => this.heard(c));
  }

  /** the side this figure plays on: 0 if he is the one the player is (the eye follows him), else 1 */
  private get side(): 0 | 1 { return Eye.follow && Eye.follow.body === (this.fig as unknown) ? 0 : 1; }

  force(name: Mood, seconds: number): void {
    this.forcedMood = name; this.forcedEnd = this.t + seconds;
    if (name === 'challenge') this.challenge();
  }

  private say(m: Mood, seconds: number, glitch = 0): void {
    this.event = m; this.eventEnd = this.t + seconds;
    if (glitch && !UI.calm) this.glitch = Math.max(this.glitch, glitch);
  }
  private challenge(): void { if (!UI.calm) { this.scan = 0; this.flash = 1.2; this.glitch = Math.max(this.glitch, 0.25); } }

  private heard(c: Called): void {
    const mine = c.side === this.side, what = c.what as string;
    switch (what) {
      case 'free': this.hot = false; this.over = null; this.event = null; break;
      case 'challenge': this.say('challenge', 1.4); this.challenge(); this.hot = false; this.over = null; break;
      case 'check': if (Match.score[0] + Match.score[1] === 0) { this.hot = false; this.over = null; } break;
      case 'score': if (mine) this.say('happy', 2.2); else this.say('annoyed', 2.2, 0.3); break;
      case 'block': case 'steal': if (mine) this.say('smug', 2); else this.say('surprised', 1.6, 0.6); break;
      case 'gamepoint': this.hot = true; break;
      case 'won': this.over = mine; break;
      case 'takeback': if (mine) this.say('annoyed', 1.2); break;
      case 'clock': if (!mine) this.say('annoyed', 1.2); break;
    }
  }

  /** the face he would wear now, with nothing forced */
  private base(): Mood {
    const phase = Match.phase as string;
    if (this.forcedMood && this.t < this.forcedEnd) return this.forcedMood;
    if (this.event && this.t < this.eventEnd) return this.event;
    if (phase === 'over' || this.over !== null) return (this.over ?? Match.winner() === this.side) ? 'winner' : 'loser';
    if (phase === 'free') return this.near() ? 'curious' : 'practice';
    if (this.hot) return 'intense';
    if (Match.rival && phase === 'live' && Match.ball !== this.side) return 'focused';
    return 'neutral';
  }
  /** someone (the other man on the court) has come close */
  private near(): boolean {
    const o = this.other();
    return !!o && o.distanceTo(this.fig.root.position) < 2.6;
  }
  private other(): Vector3 | null {
    const a = Eye.follow, b = Eye.other;
    const o = a && a.body === (this.fig as unknown) ? b : a;
    return o ? o.pos : null;
  }

  private set(out: Vector4[], f: Face, s: number): void { pack(f.eyes[s] ?? f.eyes[0], s ? -1 : 1, out); }

  /** Move his face on: once a frame (called as the armour is drawn; more often does nothing). */
  frame(): void {
    const now = performance.now() / 1000;
    if (this.last >= 0 && now - this.last < 0.004) return;
    const dt = this.last < 0 ? 0 : Math.min(now - this.last, 0.1); this.last = now; this.t += dt;
    const calm = UI.calm, t = this.t;
    // the face it should be
    const m = this.base();
    if (m !== this.want) this.want = m;
    const F = FACES[this.want];
    for (const s of [0, 1]) this.set(this.to[s], F, s);
    // blinks, every few seconds, now and then twice
    if (t > this.blinkAt && this.blinkT < 0 && this.want !== 'winner' && this.want !== 'wince') { this.blinkT = 0; this.blinkAt = t + 2.2 + Math.random() * 3.5; if (Math.random() < 0.2) this.blinkAt = t + 0.35; }
    let open = 1;
    if (this.blinkT >= 0) {
      this.blinkT += dt; const b = this.blinkT / 0.14;
      open = b < 0.4 ? 1 - b / 0.4 : Math.min(1, (b - 0.4) / 0.6); open = Math.max(open, 0.08);
      if (b >= 1) this.blinkT = -1;
    }
    // ease towards it quickly (a digital face snaps; quantised to the grid, the morph reads as a redraw)
    const k = calm ? 1 : 1 - Math.exp(-dt * 30);
    // (and once there, exactly there: what is left of an easing is never quite nothing, and a hair of an arc cut is a cut)
    for (const s of [0, 1]) for (let i = 0; i < 4; i++) { const a = this.now[s][i], b = this.to[s][i]; a.lerp(b, k); if (_d.subVectors(a, b).lengthSq() < 1e-10) a.copy(b); }
    this.col.lerp(_c.setRGB(...F.col), calm ? 1 : 1 - Math.exp(-dt * 14));
    // where he looks: the ball in play, else his man; small glances of his own when nothing holds him
    const target = this.look();
    if (target) {
      this.fig.bone.head.updateWorldMatrix(true, false);
      _h.copy(target); this.fig.bone.head.worldToLocal(_h); _h.y -= 0.25;
      const gx = Math.max(-1, Math.min(1, Math.atan2(_h.x, Math.max(_h.z, 0.05)) / 0.9));
      const gy = Math.max(-1, Math.min(1, Math.atan2(_h.y, Math.hypot(_h.x, _h.z)) / 0.7));
      _g.set(gx * 0.032, gy * 0.018);
    } else _g.set(0, 0);
    if (t > this.glanceAt) { this.glance.set((Math.random() - 0.5) * 0.05, (Math.random() - 0.5) * 0.02); this.glanceEnd = t + 0.4 + Math.random() * 0.5; this.glanceAt = t + 1.8 + Math.random() * 3; }
    const idle = this.want === 'neutral' || this.want === 'practice';
    if (idle && t < this.glanceEnd) _g.add(this.glance);
    if (this.want === 'loser') _g.set(_g.x * 0.5, -0.006);
    this.gaze.lerp(_g, calm ? 1 : 1 - Math.exp(-dt * 22));
    // what the screen itself does
    this.glitch = Math.max(0, this.glitch - dt * 1.6);
    this.flash = Math.max(0, this.flash - dt * 3);
    if (this.scan >= 0) { this.scan += dt / 0.35; if (this.scan > 1) this.scan = -1; }
    this.push(open, calm);
  }

  private look(): Vector3 | null {
    const phase = Match.phase as string;
    if (phase === 'live' || phase === 'free') return Ball.pos;
    const o = this.other();
    return o ? _v.copy(o).setY(1.2) : Ball.pos;
  }

  private push(open = 1, calm = false): void {
    const U = this.uniforms;
    for (const s of [0, 1]) {
      U.uEyeA.value[s].copy(this.now[s][0]); U.uEyeA.value[s].w = open;
      U.uEyeB.value[s].copy(this.now[s][1]); U.uEyeC.value[s].copy(this.now[s][2]); U.uEyeD.value[s].copy(this.now[s][3]);
    }
    U.uFaceCol.value.copy(this.col);
    U.uFx.value.set(this.t, calm ? 0 : this.glitch, calm ? 1 : 0, calm ? 0 : this.flash);
    U.uScan.value = calm ? -1 : this.scan;
    U.uGaze.value.copy(this.gaze);
  }

  dispose(): void { this.off(); forced.delete(this.fig); }
}
const _c = new Color(), _g = new Vector2(), _d = new Vector4();
