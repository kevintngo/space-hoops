// The player's hands. Keys walk the player in the eye's own frame (forward is away from the camera); the mouse, held
// and dragged, turns the eye, and its wheel brings it nearer or farther. What a touch screen asks for (ui/touch.ts) is
// left here in the same form, so the game reads one thing.
//
//   W A S D / arrows   move            Shift   sprint
//   E (hold, let go)   shoot           Space   dunk or lay up near the rim; jump anywhere else
//   Z / C              cross to the left / right hand (the hand the ball is already in: a hesitation)
//   X                  step back       R       pump fake
//   F                  challenge the rival (in free play, near him)
import { clamp } from './math';

const KEYMAP: Record<string, string> = {
  KeyW: 'u', ArrowUp: 'u', KeyS: 'd', ArrowDown: 'd', KeyA: 'l', ArrowLeft: 'l', KeyD: 'r', ArrowRight: 'r',
  ShiftLeft: 'sprint', ShiftRight: 'sprint', Space: 'jump', KeyE: 'shoot', KeyZ: 'left', KeyC: 'right', KeyX: 'back', KeyR: 'pump', KeyF: 'challenge',
};
/** How far the eye turns for a pixel of mouse, and how far up and down it may look (rad; down is positive). */
const TURN = 0.0042, PITCH_MIN = 0.04, PITCH_MAX = 1.25;
export const DIST_MIN = 3.2, DIST_MAX = 13;

export const Input = {
  /** held now */
  keys: Object.create(null) as Record<string, boolean>,
  /** went down since the last poll */
  tap: Object.create(null) as Record<string, boolean>,
  /** let go since the last poll */
  up: Object.create(null) as Record<string, boolean>,
  /** a stick's push (a touch screen's), each -1..1; null when there is none */
  stick: null as { x: number; y: number } | null,
  /** the way the eye looks, as the player has turned it */
  yaw: Math.PI, pitch: 0.34,
  /** how far behind the player the camera is asked to stand */
  dist: 7.6,
  /** the player has turned the eye by hand in this long (s): it is left where they put it */
  sinceTurn: 99,
  drag: -1,
  /** the keys are not the game's just now (a menu or the title is up): they are left to the page */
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
  /** Turn the eye by so many pixels of drag. */
  turn(dx: number, dy: number): void {
    this.yaw -= dx * TURN; this.pitch = clamp(this.pitch + dy * TURN, PITCH_MIN, PITCH_MAX); this.sinceTurn = 0;
  },
  /** A button pressed from somewhere other than the keyboard (a touch screen's). */
  set(k: string, on: boolean): void {
    if (on && !this.keys[k]) this.tap[k] = true;
    if (!on && this.keys[k]) this.up[k] = true;
    this.keys[k] = on;
  },
  /** Let go of everything held (a menu has opened over the game). */
  release(): void { for (const k in this.keys) this.set(k, false); this.stick = null; },
  /** The push to move, in the eye's frame: x to its right, y away from it (each -1..1, no longer than 1 together). */
  move(out: { x: number; y: number }): void {
    let x = (this.keys.r ? 1 : 0) - (this.keys.l ? 1 : 0), y = (this.keys.u ? 1 : 0) - (this.keys.d ? 1 : 0);
    if (this.stick) { x += this.stick.x; y += this.stick.y; }
    const l = Math.hypot(x, y);
    if (l > 1) { x /= l; y /= l; }
    out.x = x; out.y = y;
  },
  /** Forget what was tapped and let go: called once the frame has read them. */
  flush(): void { for (const k in this.tap) this.tap[k] = false; for (const k in this.up) this.up[k] = false; },
};
