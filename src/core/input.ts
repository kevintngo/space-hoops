import { clamp } from './math';

const KEYMAP: Record<string, string> = {
  KeyW: 'u', ArrowUp: 'u', KeyS: 'd', ArrowDown: 'd', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r',
  ShiftLeft: 'sprint', ShiftRight: 'sprint', Space: 'jump', KeyE: 'shoot', KeyZ: 'left', KeyC: 'right', KeyX: 'back', KeyR: 'pump', KeyF: 'challenge',
};
const TURN = 0.0042, PITCH_MIN = 0.04, PITCH_MAX = 1.25;
const DIST_MIN = 3.2, DIST_MAX = 13;

export const Input = {
  keys: Object.create(null) as Record<string, boolean>,
  tap: Object.create(null) as Record<string, boolean>,
  up: Object.create(null) as Record<string, boolean>,
  stick: null as { x: number; y: number } | null,
  yaw: Math.PI, pitch: 0.34,
  dist: 7.6,
  sinceTurn: 99,
  drag: -1,
  off: false,

  init(canvas: HTMLCanvasElement): void {
    const press = (k: string, on: boolean): void => {
      if (on && !this.keys[k]) this.tap[k] = true;
      if (!on && this.keys[k]) this.up[k] = true;
      this.keys[k] = on;
    };
    window.addEventListener('keydown', (e) => {
      const k = KEYMAP[e.code];
      if (!k || this.off || e.metaKey || e.ctrlKey || e.altKey) return;
      e.preventDefault();
      if (!e.repeat) press(k, true);
    });
    window.addEventListener('keyup', (e) => { const k = KEYMAP[e.code]; if (k) press(k, false); });
    window.addEventListener('blur', () => { for (const k in this.keys) press(k, false); });
    canvas.addEventListener('contextmenu', (e) => e.preventDefault());
    canvas.addEventListener('pointerdown', (e) => {
      if (e.pointerType !== 'mouse') return;
      this.drag = e.pointerId; canvas.setPointerCapture(e.pointerId); canvas.classList.add('turning');
    });
    const end = (e: PointerEvent): void => { if (e.pointerId === this.drag) { this.drag = -1; canvas.classList.remove('turning'); } };
    canvas.addEventListener('pointerup', end); canvas.addEventListener('pointercancel', end);
    canvas.addEventListener('pointermove', (e) => { if (e.pointerId === this.drag) this.turn(e.movementX, e.movementY); });
    canvas.addEventListener('wheel', (e) => { e.preventDefault(); this.dist = clamp(this.dist * Math.exp(e.deltaY * 0.0012), DIST_MIN, DIST_MAX); }, { passive: false });
  },
  turn(dx: number, dy: number): void {
    this.yaw -= dx * TURN; this.pitch = clamp(this.pitch + dy * TURN, PITCH_MIN, PITCH_MAX); this.sinceTurn = 0;
  },
  set(k: string, on: boolean): void {
    if (on && !this.keys[k]) this.tap[k] = true;
    if (!on && this.keys[k]) this.up[k] = true;
    this.keys[k] = on;
  },
  release(): void { for (const k in this.keys) this.set(k, false); this.stick = null; },
  move(out: { x: number; y: number }): void {
    let x = (this.keys.r ? 1 : 0) - (this.keys.l ? 1 : 0), y = (this.keys.u ? 1 : 0) - (this.keys.d ? 1 : 0);
    if (this.stick) { x += this.stick.x; y += this.stick.y; }
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    out.x = x; out.y = y;
  },
  flush(): void { for (const k in this.tap) this.tap[k] = false; for (const k in this.up) this.up[k] = false; },
};
