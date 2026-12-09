// What the court sounds like. Nothing is recorded: each sound is made when it is wanted, from a tone that falls or a
// burst of hiss put through a filter. (A ball on blacktop is a thump with a click on the front of it; a rim is three
// tones that do not quite agree; a chain net is a handful of short bright rattles.)
// A browser will not make a sound until the player has touched something, so nothing starts before the first key or click.
let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let hiss: AudioBuffer | null = null;
const lastAt: Record<string, number> = {};

function wake(): void {
  if (ctx) { if (ctx.state === 'suspended') void ctx.resume(); return; }
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  out = ctx.createGain(); out.gain.value = 0.55;
  const squash = ctx.createDynamicsCompressor();
  out.connect(squash); squash.connect(ctx.destination);
  hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = hiss.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
}
/** Is it time for another of this sound? (The same thing twice in a few hundredths of a second is one sound, louder.) */
function due(name: string, gap = 0.045): boolean {
  if (!ctx || !out || ctx.state !== 'running') return false;
  if (ctx.currentTime - (lastAt[name] ?? -1) < gap) return false;
  lastAt[name] = ctx.currentTime;
  return true;
}
/** A tone sliding from one pitch to another and dying away. */
function tone(from: number, to: number, long: number, loud: number, shape: OscillatorType = 'sine', after = 0): void {
  if (!ctx || !out) return;
  const t = ctx.currentTime + after, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = shape; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + long);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(loud, 0.0002), t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + long);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + long + 0.02);
}
/** A burst of hiss through a filter. */
function burst(long: number, loud: number, kind: BiquadFilterType, at: number, q = 0.8, after = 0): void {
  if (!ctx || !out || !hiss) return;
  const t = ctx.currentTime + after, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = hiss; s.loop = true; f.type = kind; f.frequency.value = at; f.Q.value = q;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(loud, 0.0002), t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + long);
  s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random() * 0.8); s.stop(t + long + 0.02);
}
const sat = (x: number): number => Math.max(0, Math.min(1, x));

export const Sound = {
  init(): void {
    for (const e of ['keydown', 'pointerdown', 'touchstart']) window.addEventListener(e, wake, { passive: true });
  },
  bounce(k: number): void { if (!due('bounce')) return; tone(165, 52, 0.15, 0.85 * k); burst(0.035, 0.3 * k, 'lowpass', 1500); },
  rim(k: number): void { if (!due('rim')) return; tone(523, 515, 0.42, 0.22 * k, 'triangle'); tone(1317, 1300, 0.3, 0.13 * k, 'triangle'); tone(2141, 2120, 0.2, 0.07 * k); burst(0.03, 0.2 * k, 'bandpass', 2600, 1.5); },
  board(k: number): void { if (!due('board')) return; tone(200, 110, 0.2, 0.6 * k); burst(0.08, 0.3 * k, 'lowpass', 850); tone(640, 600, 0.12, 0.06 * k, 'triangle'); },
  fence(k: number): void { if (!due('fence', 0.1)) return; burst(0.28, 0.22 * k, 'bandpass', 1900, 1.2); burst(0.2, 0.12 * k, 'bandpass', 4200, 2, 0.03); tone(250, 220, 0.2, 0.1 * k, 'triangle'); },
  thud(k: number): void { if (!due('thud')) return; tone(230, 130, 0.11, 0.45 * k); burst(0.05, 0.22 * k, 'lowpass', 1200); },
  /** The chain net: a clean drop is a long bright rattle, a ball that rolled in a shorter one. */
  net(clean: boolean): void {
    if (!due('net', 0.2)) return;
    const n = clean ? 9 : 6;
    for (let i = 0; i < n; i++) {
      const t = (i / n) * 0.3 + Math.random() * 0.03;
      burst(0.05, 0.16 * (1 - i / (n + 2)), 'bandpass', 4600 + Math.random() * 2400, 3, t);
      if (i % 2 === 0) tone(2800 + Math.random() * 1500, 2600, 0.07, 0.035, 'sine', t);
    }
  },
  dunk(): void { if (!due('dunk', 0.3)) return; tone(95, 40, 0.34, 1.0); burst(0.12, 0.5, 'lowpass', 700); this.rim(1); this.board(0.7); },
  land(): void { if (!due('land', 0.1)) return; tone(125, 58, 0.12, 0.5); burst(0.05, 0.2, 'lowpass', 750); },
  step(k: number): void { if (!due('step', 0.07)) return; burst(0.03, 0.04 + 0.05 * k, 'lowpass', 950); },
  squeak(): void { if (!due('squeak', 0.18)) return; const f = 2300 + Math.random() * 500; tone(f, f * 1.28, 0.085, 0.04, 'triangle'); tone(f * 1.28, f * 1.1, 0.05, 0.03, 'triangle', 0.08); },
  whoosh(): void { if (!due('whoosh', 0.1)) return; burst(0.2, 0.05, 'bandpass', 850, 0.7); },
  catch_(): void { if (!due('catch', 0.1)) return; tone(190, 105, 0.07, 0.3); burst(0.05, 0.22, 'lowpass', 1600); },
  perfect(): void { if (!due('perfect', 0.2)) return; tone(1318, 1318, 0.26, 0.05); tone(1976, 1976, 0.32, 0.035, 'sine', 0.05); },
  /** The ball has struck something. */
  strike(stuff: string, hard: number): void {
    const k = sat(hard / 9) * 0.85 + 0.15;
    if (stuff === 'floor') this.bounce(k);
    else if (stuff === 'rim') this.rim(k);
    else if (stuff === 'board') this.board(k);
    else if (stuff === 'steel') { this.rim(k * 0.5); this.thud(k * 0.6); }
    else if (stuff === 'fence') this.fence(k);
    else this.thud(k);
  },
};
