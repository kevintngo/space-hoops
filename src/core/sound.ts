let ctx: AudioContext | null = null;
let out: GainNode | null = null;
let master: GainNode | null = null;
let limiter: DynamicsCompressorNode | null = null;
let hiss: AudioBuffer | null = null;
const lastAt: Record<string, number> = {};
let level = 1, fxLevel = 1, musicLevel = 0.8;
const FX = 0.55;

const undb = (d: number): number => Math.pow(10, d / 20);
const sat = (x: number): number => Math.max(0, Math.min(1, x));
const MECH = 'mech';

type Take = [number, number];
interface Meta {
  gain: Record<string, number>;
  sounds: Record<string, { file: string; mark: number; takes: Take[]; loop?: boolean }>;
  music?: { file: string; mark: number; loop: Take };
}
interface Bank { buf: AudioBuffer; takes: Take[]; origin: number; last: number }
const DIR = '/assets/audio/';
let meta: Meta | null = null;
const bank: Record<string, Bank> = {};
const raw: Record<string, ArrayBuffer> = {};
let musicBytes: ArrayBuffer | null = null, musicAsked = false, fetching = false;

function originOf(buf: AudioBuffer, mark: number): number {
  const chs = Array.from({ length: buf.numberOfChannels }, (_, c) => buf.getChannelData(c));
  for (let i = 0; i < buf.length; i++) for (const d of chs) if (Math.abs(d[i]) >= 0.003) return i / buf.sampleRate - mark;
  return 0;
}
function decode(id: string): void {
  const bytes = raw[id], m = meta?.sounds[id];
  if (!ctx || !bytes || !m) return;
  delete raw[id];
  ctx.decodeAudioData(bytes).then((buf) => { bank[id] = { buf, takes: m.takes, origin: originOf(buf, m.mark), last: -1 }; })
    .catch(() => {  });
}
async function fetchAll(): Promise<void> {
  try {
    const r = await fetch(DIR + 'sounds.json');
    if (!r.ok) return;
    meta = await r.json() as Meta;
  } catch { return; }
  const ids = Object.keys(meta!.sounds).sort((a, b) => +a.startsWith('cine_') - +b.startsWith('cine_') || +(a === 'cine_intro') - +(b === 'cine_intro'));
  const next = async (): Promise<void> => {
    for (let id = ids.shift(); id; id = ids.shift()) {
      try {
        const r = await fetch(DIR + meta!.sounds[id].file);
        if (!r.ok) continue;
        raw[id] = await r.arrayBuffer();
        decode(id);
      } catch {  }
    }
  };
  await Promise.all([next(), next(), next()]);
  if (musicAsked) void fetchMusic();
}

interface PlayOpts {
  k?: number; bright?: boolean;
  gain?: number; rate?: number; vary?: number; wobble?: number;
  after?: number; take?: number;
}
const recent: Record<string, number[]> = {};
let worldOff = false, letUntil = 0, menuing = false;
const held = (): boolean => worldOff && !menuing && (!ctx || ctx.currentTime > letUntil);
function play(id: string, o: PlayOpts = {}): { g: GainNode; s: AudioBufferSourceNode } | null {
  const b = bank[id];
  if (!ctx || !out || !b) return null;
  if (held()) return null;
  const r = (recent[id] ??= []), now = ctx.currentTime;
  while (r.length && now - r[0] > 2) r.shift();
  r.push(now);
  const busy = undb(-Math.min(4, Math.max(0, r.length - 6) * 0.5));
  const n = b.takes.length;
  let i = o.take != null ? o.take % n : Math.floor(Math.random() * n);
  if (o.take == null && n > 1 && i === b.last) i = (i + 1 + Math.floor(Math.random() * (n - 1))) % n;
  b.last = i;
  const [at, long] = b.takes[i];
  const t = ctx.currentTime + (o.after ?? 0), s = ctx.createBufferSource(), g = ctx.createGain();
  const rate = (o.rate ?? 1) * Math.pow(2, ((Math.random() * 2 - 1) * (o.vary ?? 0.4)) / 12);
  s.buffer = b.buf; s.playbackRate.value = rate;
  let gain = undb((meta?.gain[id] ?? 0) + (Math.random() * 2 - 1) * (o.wobble ?? 1)) * (o.gain ?? 1) * busy;
  let node: AudioNode = s;
  if (o.k != null) {
    const k = sat(o.k);
    gain *= 0.2 + 0.8 * k * k;
    if (o.bright !== false) {
      const f = ctx.createBiquadFilter(); f.type = 'lowpass'; f.Q.value = 0.5; f.frequency.value = 1500 + 18000 * k * k;
      s.connect(f); node = f;
    }
  }
  node.connect(g); g.connect(out);
  const from = Math.max(0, b.origin + at - 0.004), end = t + (long + 0.03) / rate;
  g.gain.setValueAtTime(gain, t); g.gain.setValueAtTime(gain, end - 0.01); g.gain.linearRampToValueAtTime(0, end);
  s.start(t, from); s.stop(end + 0.01);
  return { g, s };
}
function loopOn(id: string, gain: number, rise: number, dst?: AudioNode): { g: GainNode; s: AudioBufferSourceNode } | null {
  const b = bank[id];
  if (!ctx || !out || !b || held()) return null;
  const [at, long] = b.takes[0], s = ctx.createBufferSource(), g = ctx.createGain(), t = ctx.currentTime;
  s.buffer = b.buf; s.loop = true; s.loopStart = b.origin + at; s.loopEnd = b.origin + at + long;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(gain * undb(meta?.gain[id] ?? 0), t + rise);
  s.connect(g); g.connect(dst ?? out);
  s.start(t, b.origin + at + Math.random() * long * 0.9);
  return { g, s };
}
function loopOff(l: { g: GainNode; s: AudioBufferSourceNode } | null, fall = 0.12): void {
  if (!l || !ctx) return;
  const t = ctx.currentTime;
  l.g.gain.cancelScheduledValues(t); l.g.gain.setValueAtTime(l.g.gain.value, t); l.g.gain.linearRampToValueAtTime(0, t + fall);
  l.s.stop(t + fall + 0.03);
}

let musicBus: GainNode | null = null, musicShape: GainNode | null = null, musicDuck: GainNode | null = null, musicTone: BiquadFilterNode | null = null;
let musicSrc: AudioBufferSourceNode | null = null;
type Scene = 'title' | 'intro' | 'free' | 'match' | 'play';
let scene: Scene = 'title', paused = false;
const SHAPE: Record<Scene, [number, number]> = { title: [1100, -4], intro: [1400, -5], free: [2600, -2.5], match: [16000, 0], play: [16000, 0] };
function shapeMusic(fall = 1.2): void {
  if (!ctx || !musicTone || !musicShape) return;
  const t = ctx.currentTime, [hz, d] = paused ? [450, -9] : SHAPE[scene];
  musicTone.frequency.cancelScheduledValues(t); musicTone.frequency.setTargetAtTime(hz, t, fall / 3);
  musicShape.gain.cancelScheduledValues(t); musicShape.gain.setTargetAtTime(undb(d), t, fall / 3);
}
const MUSIC_REF = 0.7;
function musicGain(): number { return undb(meta?.gain.music ?? -16) * (musicLevel / MUSIC_REF) ** 2; }
async function fetchMusic(): Promise<void> {
  if (!meta?.music || musicBytes || musicSrc) return;
  try {
    const r = await fetch(DIR + meta.music.file);
    if (!r.ok) return;
    musicBytes = await r.arrayBuffer();
  } catch { return; }
  if (!ctx || !musicTone) return;
  try {
    const buf = await ctx.decodeAudioData(musicBytes), m = meta.music!, o = originOf(buf, m.mark);
    const s = ctx.createBufferSource();
    s.buffer = buf; s.loop = true; s.loopStart = o + m.loop[0]; s.loopEnd = o + m.loop[1];
    s.connect(musicTone);
    const t = ctx.currentTime;
    musicShape!.gain.setValueAtTime(0, t);
    s.start(t + 0.05, o + m.loop[0]);
    musicSrc = s;
    shapeMusic(4);
  } catch {  }
}
function duck(d: number, hold: number, back = 1.5): void {
  if (!ctx || !musicDuck) return;
  const t = ctx.currentTime, g = musicDuck.gain;
  g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(undb(d), t + 0.04);
  g.setValueAtTime(undb(d), t + hold); g.linearRampToValueAtTime(1, t + hold + back);
}
function unduck(back: number): void {
  if (!ctx || !musicDuck) return;
  const t = ctx.currentTime, g = musicDuck.gain;
  g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(1, t + back);
}

function wake(): void {
  if (ctx) { if (ctx.state === 'suspended' && !document.hidden) void ctx.resume(); return; }
  const AC = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!AC) return;
  ctx = new AC();
  master = ctx.createGain(); master.gain.value = level;
  const limit = ctx.createDynamicsCompressor();
  limit.threshold.value = -6; limit.knee.value = 3; limit.ratio.value = 20; limit.attack.value = 0.002; limit.release.value = 0.15;
  master.connect(limit); limit.connect(ctx.destination);
  limiter = limit;
  out = ctx.createGain(); out.gain.value = FX * fxLevel; out.connect(master);
  musicTone = ctx.createBiquadFilter(); musicTone.type = 'lowpass'; musicTone.frequency.value = 1100; musicTone.Q.value = 0.4;
  musicShape = ctx.createGain(); musicShape.gain.value = 0;
  musicDuck = ctx.createGain();
  musicBus = ctx.createGain(); musicBus.gain.value = musicGain();
  const shelf = ctx.createBiquadFilter(); shelf.type = 'highshelf'; shelf.frequency.value = 7000; shelf.gain.value = -5;
  musicTone.connect(shelf); shelf.connect(musicShape); musicShape.connect(musicDuck); musicDuck.connect(musicBus); musicBus.connect(master);
  hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = hiss.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  for (const id of Object.keys(raw)) decode(id);
  musicAsked = true;
  if (meta) void fetchMusic();
}
function due(name: string, gap = 0.045): boolean {
  if (!ctx || !out || ctx.state !== 'running') return false;
  if (ctx.currentTime - (lastAt[name] ?? -1) < gap) return false;
  lastAt[name] = ctx.currentTime;
  return true;
}
function tone(from: number, to: number, long: number, loud: number, shape: OscillatorType = 'sine', after = 0): void {
  if (!ctx || !out || held()) return;
  const t = ctx.currentTime + after, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = shape; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + long);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(loud, 0.0002), t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + long);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + long + 0.02);
}
function felt(hz: number, after: number, loud: number): void {
  if (!ctx || !out) return;
  const t = ctx.currentTime + after, o = ctx.createOscillator(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  o.frequency.value = hz * Math.pow(2, (Math.random() * 2 - 1) * 0.15 / 12);
  f.type = 'lowpass'; f.frequency.value = 2000; f.Q.value = 0.5;
  const peak = FELT * loud;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(peak, t + 0.005);
  g.gain.exponentialRampToValueAtTime(peak * 0.001, t + 0.055); g.gain.linearRampToValueAtTime(0, t + 0.06);
  o.connect(f); f.connect(g); g.connect(out); o.start(t); o.stop(t + 0.07);
}
const FELT = 0.09;
function burst(long: number, loud: number, kind: BiquadFilterType, at: number, q = 0.8, after = 0): void {
  if (!ctx || !out || !hiss || held()) return;
  const t = ctx.currentTime + after, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = hiss; s.loop = true; f.type = kind; f.frequency.value = at; f.Q.value = q;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(loud, 0.0002), t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + long);
  s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random() * 0.8); s.stop(t + long + 0.02);
}

type Ctx = BaseAudioContext;
function hissed(c: Ctx, dst: AudioNode, n: AudioBuffer, t: number, end: number, kind: BiquadFilterType, at: number, q = 0.7): [BiquadFilterNode, GainNode] {
  const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  s.buffer = n; s.loop = true; f.type = kind; f.frequency.setValueAtTime(at, t); f.Q.value = q;
  g.gain.setValueAtTime(0, t);
  s.connect(f); f.connect(g); g.connect(dst); s.start(t, Math.random() * 0.8); s.stop(end);
  return [f, g];
}
function low(c: Ctx, dst: AudioNode, t: number, from: number, to: number, long: number, loud: number, rise = 0.006): void {
  if (c === ctx && held()) return;
  const o = c.createOscillator(), g = c.createGain();
  o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + long);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(loud, t + rise); g.gain.exponentialRampToValueAtTime(0.0001, t + long); g.gain.linearRampToValueAtTime(0, t + long + 0.01);
  o.connect(g); g.connect(dst); o.start(t); o.stop(t + long + 0.02);
}
function whoomph(c: Ctx, dst: AudioNode, n: AudioBuffer, t: number): void {
  const [f, g] = hissed(c, dst, n, t, t + 0.5, 'lowpass', 300, 0.9);
  f.frequency.exponentialRampToValueAtTime(2200, t + 0.07); f.frequency.exponentialRampToValueAtTime(500, t + 0.45);
  g.gain.linearRampToValueAtTime(0.42, t + 0.06); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.46); g.gain.linearRampToValueAtTime(0, t + 0.48);
  low(c, dst, t, 90, 45, 0.3, 0.32, 0.02);
}
function roar(c: Ctx, dst: AudioNode, n: AudioBuffer, t: number): GainNode {
  const s = c.createBufferSource(), f = c.createBiquadFilter(), f2 = c.createBiquadFilter(), g = c.createGain();
  s.buffer = n; s.loop = true; f.type = 'lowpass'; f.frequency.value = 900; f.Q.value = 0.5; f2.type = 'highpass'; f2.frequency.value = 120;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09, t + 0.12);
  s.connect(f); f.connect(f2); f2.connect(g); g.connect(dst); s.start(t, Math.random() * 0.8); s.stop(t + 6);
  g.gain.setTargetAtTime(0, t + 4.5, 0.15);
  (g as GainNode & { src?: AudioBufferSourceNode }).src = s;
  return g;
}
function quiet(g: GainNode, t: number): void {
  g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + 0.12);
  (g as GainNode & { src?: AudioBufferSourceNode }).src?.stop(t + 0.15);
}
function boom(c: Ctx, dst: AudioNode, n: AudioBuffer, t: number): void {
  low(c, dst, t, 78, 30, 0.95, 0.6, 0.008);
  low(c, dst, t, 150, 55, 0.4, 0.22, 0.004);
  const [f, g] = hissed(c, dst, n, t, t + 1.3, 'lowpass', 1800, 0.6);
  f.frequency.exponentialRampToValueAtTime(220, t + 1.2);
  g.gain.linearRampToValueAtTime(0.5, t + 0.012); g.gain.exponentialRampToValueAtTime(0.12, t + 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.22); g.gain.linearRampToValueAtTime(0, t + 1.25);
  const [, k] = hissed(c, dst, n, t, t + 1.3, 'highpass', 2200, 0.8);
  for (let i = 0; i < 34; i++) {
    const at = t + 0.06 + Math.pow(i / 34, 1.4) * 1.05 + Math.random() * 0.02, a = 0.22 * (1 - i / 40) * (0.4 + 0.6 * Math.random());
    k.gain.setTargetAtTime(a, at, 0.0015); k.gain.setTargetAtTime(0, at + 0.004, 0.006);
  }
  k.gain.setTargetAtTime(0, t + 1.18, 0.01);
}
function sizzle(c: Ctx, dst: AudioNode, n: AudioBuffer, t: number): void {
  const [f, g] = hissed(c, dst, n, t, t + 0.35, 'bandpass', 1400, 0.8);
  f.frequency.linearRampToValueAtTime(700, t + 0.3);
  g.gain.linearRampToValueAtTime(0.1, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3); g.gain.linearRampToValueAtTime(0, t + 0.32);
}
let roaring: { g: GainNode; s: AudioBufferSourceNode } | GainNode | null = null;
const ROAR_TOP_HZ = 1100, ROAR_LONGEST = 4.5;
function roarOff(): void {
  if (!ctx || !roaring) return;
  if (roaring instanceof GainNode) quiet(roaring, ctx.currentTime); else loopOff(roaring, 0.15);
  roaring = null;
}
let mechFoot = 0;
const cineOn: { g: GainNode; s: AudioBufferSourceNode }[] = [];
let cineDuck = false;
let charging: { g: GainNode; s: AudioBufferSourceNode } | null = null, chargeSeen = 0, chargeWatch = 0;
function chargeOff(fall = 0.06): void {
  if (charging) loopOff(charging, fall);
  charging = null;
  if (chargeWatch) { window.clearInterval(chargeWatch); chargeWatch = 0; }
}

export const Sound = {
  loud(v: number): void { level = sat(v); if (master && ctx) master.gain.setTargetAtTime(level, ctx.currentTime, 0.02); },
  fx(v: number): void { fxLevel = sat(v); if (out && ctx) out.gain.setTargetAtTime(FX * fxLevel, ctx.currentTime, 0.02); },
  music(v: number): void { musicLevel = sat(v); if (musicBus && ctx) musicBus.gain.setTargetAtTime(musicGain(), ctx.currentTime, 0.05); },
  init(): void {
    for (const e of ['keydown', 'pointerdown', 'touchstart']) window.addEventListener(e, wake, { passive: true });
    document.addEventListener('visibilitychange', () => {
      if (!ctx) return;
      if (document.hidden) { chargeOff(0.01); roarOff(); void ctx.suspend(); } else void ctx.resume();
    });
  },
  preload(): void { if (!meta && !fetching) { fetching = true; void fetchAll(); } },
  scene(s: Scene): void { if (scene === s) return; scene = s; shapeMusic(s === 'match' || s === 'play' ? 2.5 : 1.8); },
  cine(kind: 'intro' | 'challenge' | 'whoosh'): void {
    if (!ctx || !due('cine-' + kind, 0.3)) return;
    if (kind !== 'whoosh') { for (const c of cineOn) loopOff(c, 0.1); cineOn.length = 0; }
    const id = 'cine_' + kind, h = play(id, { vary: 0, wobble: 0 });
    if (h) { cineOn.push(h); h.s.addEventListener('ended', () => { const i = cineOn.indexOf(h); if (i >= 0) cineOn.splice(i, 1); }); }
    else if (kind === 'whoosh') burst(0.4, 0.05, 'bandpass', 900, 0.6);
    if (kind !== 'whoosh') { const long = bank[id]?.takes[0][1] ?? (kind === 'intro' ? 6 : 4); duck(kind === 'intro' ? -7 : -6, long, 1.5); cineDuck = true; }
  },
  cineStop(): void {
    for (const c of cineOn) loopOff(c, 0.12);
    cineOn.length = 0;
    if (cineDuck) { cineDuck = false; unduck(0.8); }
  },
  pause(on: boolean): void { if (paused === on) return; paused = on; if (on) { chargeOff(); roarOff(); } shapeMusic(on ? 0.4 : 0.8); },

  bounce(k: number): void {
    if (!due('bounce')) return;
    if (play('bounce', { k, vary: 0.9 })) return;
    tone(165, 52, 0.15, 0.85 * k); burst(0.035, 0.3 * k, 'lowpass', 1500);
  },
  rim(k: number): void {
    if (!due('rim')) return;
    if (play('rim', { k, vary: 0.5 })) return;
    tone(523, 515, 0.42, 0.22 * k, 'triangle'); tone(1317, 1300, 0.3, 0.13 * k, 'triangle'); tone(2141, 2120, 0.2, 0.07 * k); burst(0.03, 0.2 * k, 'bandpass', 2600, 1.5);
  },
  board(k: number): void {
    if (!due('board')) return;
    if (play('board', { k, vary: 0.5 })) return;
    tone(200, 110, 0.2, 0.6 * k); burst(0.08, 0.3 * k, 'lowpass', 850); tone(640, 600, 0.12, 0.06 * k, 'triangle');
  },
  fence(k: number): void {
    if (!due('fence', 0.1)) return;
    if (play('rail', { k, vary: 0.8 })) return;
    burst(0.28, 0.22 * k, 'bandpass', 1900, 1.2); burst(0.2, 0.12 * k, 'bandpass', 4200, 2, 0.03); tone(250, 220, 0.2, 0.1 * k, 'triangle');
  },
  field(k: number): void {
    if (!due('field', 0.08)) return;
    if (play('field', { k, vary: 1 })) return;
    tone(430, 150, 0.34, 0.2 * k); tone(860, 310, 0.2, 0.06 * k, 'triangle'); burst(0.05, 0.1 * k, 'bandpass', 3400, 2.5);
  },
  thud(k: number): void {
    if (!due('thud')) return;
    if (play('thud', { k, vary: 0.8 })) return;
    tone(230, 130, 0.11, 0.45 * k); burst(0.05, 0.22 * k, 'lowpass', 1200);
  },
  net(near = 1): void {
    if (!due('net', 0.35)) return;
    if (play('drop', { k: near, gain: near < 1 ? near : 1, vary: 0.8, wobble: 1.5 })) return;
    tone(150, 85, 0.09, 0.18 * near * near);
  },
  slam(big = false, far = 0): void {
    if (!ctx || !out || !due('slam', 0.25)) return;
    const near = Math.max(0.3, Math.min(1, 3.5 / (far + 1.5))), loud = big ? 1.2 : 1, t = ctx.currentTime;
    if (near > 0.6) duck(big ? -8 : -6, 0.5, 1);
    const body = play('slam', { k: near, gain: loud, vary: 0.4, wobble: 0.5 });
    const crack = play('zap', { k: near, gain: loud, vary: 0.6, wobble: 0.5 });
    if (big) play('zap', { k: near, gain: 0.8 * loud, vary: 1, wobble: 0.5, after: 0.13 });
    const weight = loud * (0.2 + 0.8 * near * near);
    low(ctx, out, t, 58, 29, 0.75, 0.95 * weight, 0.004);
    low(ctx, out, t, 125, 62, 0.22, 0.4 * weight, 0.002);
    if (!body) { tone(95, 40, 0.34, 1.0 * near); burst(0.12, 0.5 * near, 'lowpass', 700); this.rim(near); }
    if (!crack) tone(1800, 600, 0.12, 0.12 * near, 'sawtooth');
  },
  jump(who?: string): void {
    if (who === MECH) { if (due('mechJump', 0.15)) play('mech_step', { gain: 0.7, rate: 1.15, vary: 0.5 }); return; }
    if (!due('jump', 0.15)) return; if (play('jump', { vary: 0.8 })) return; burst(0.06, 0.06, 'bandpass', 1800, 1);
  },
  step(k: number, who?: string): void {
    if (who === MECH) { this.mechStep(k); return; }
    if (!due('step', 0.07)) return; if (play('step', { gain: 0.45 + 0.55 * sat(k), vary: 1, wobble: 1.5 })) return; burst(0.03, 0.04 + 0.05 * k, 'lowpass', 950);
  },
  squeak(): void {
    if (!due('squeak', 0.18)) return;
    if (play('squeak', { vary: 1.2, wobble: 1.5 })) return;
    const f = 2300 + Math.random() * 500; tone(f, f * 1.28, 0.085, 0.04, 'triangle'); tone(f * 1.28, f * 1.1, 0.05, 0.03, 'triangle', 0.08);
  },
  catch_(): void { if (!due('catch', 0.1)) return; if (play('catch', { vary: 0.6 })) return; tone(190, 105, 0.07, 0.3); burst(0.05, 0.22, 'lowpass', 1600); },

  charge(fill: number): void {
    if (!ctx || ctx.state !== 'running' || paused || held()) return;
    chargeSeen = ctx.currentTime;
    if (charging) return;
    if (fill > 0.5) return;
    const b = bank.charge;
    if (!b || !out) return;
    const [at, long] = b.takes[0], s = ctx.createBufferSource(), g = ctx.createGain(), t = ctx.currentTime;
    s.buffer = b.buf; g.gain.value = undb(meta?.gain.charge ?? 0);
    s.connect(g); g.connect(out); s.start(t, b.origin + at + fill * long * 0.8, long); s.stop(t + long + 0.05);
    charging = { g, s };
    chargeWatch = window.setInterval(() => { if (!ctx || ctx.currentTime - chargeSeen > 0.12) chargeOff(); }, 60);
  },
  release(kind: 'perfect' | 'near' | 'off'): void {
    chargeOff(0.04);
    if (kind === 'near' && due('release', 0.1) && !play('release', { vary: 0.3 })) tone(1568, 1568, 0.08, 0.03);
  },
  perfect(): void {
    chargeOff(0.03);
    if (!due('perfect', 0.2)) return;
    if (play('perfect', { vary: 0 })) return;
    tone(1318, 1318, 0.26, 0.05); tone(1976, 1976, 0.32, 0.035, 'sine', 0.05);
  },
  fire(): void {
    if (!due('fire', 0.2) || !ctx || !out || !hiss || held()) return;
    roarOff();
    if (!play('ignite', { vary: 0.5 })) whoomph(ctx, out, hiss, ctx.currentTime);
    const warm = ctx.createBiquadFilter(); warm.type = 'lowpass'; warm.frequency.value = ROAR_TOP_HZ; warm.Q.value = 0.5; warm.connect(out);
    const l = loopOn('roar', 1, 0.25, warm);
    if (l) { const t = ctx.currentTime; l.g.gain.setTargetAtTime(0, t + ROAR_LONGEST - 0.3, 0.08); l.s.stop(t + ROAR_LONGEST); l.s.onended = () => warm.disconnect(); }
    roaring = l ?? roar(ctx, out, hiss, ctx.currentTime);
  },
  fireOut(): void { roarOff(); },
  fireBoom(): void {
    this.fireOut();
    if (!due('fireBoom', 0.4) || !ctx || !out || !hiss || held()) return;
    duck(-10, 1.4, 2);
    if (!play('boom', { vary: 0.4, wobble: 0.5 })) { boom(ctx, out, hiss, ctx.currentTime); return; }
    low(ctx, out, ctx.currentTime, 64, 30, 0.85, 0.5, 0.02);
  },
  fireHiss(): void { this.fireOut(); if (!due('fireHiss', 0.3) || !ctx || !out || !hiss || held()) return; if (!play('fizzle', { vary: 0.6 })) sizzle(ctx, out, hiss, ctx.currentTime); },

  score(points = 2): void { if (!due('score', 0.4)) return; duck(-4, 0.6, 1); if (!play('score', { vary: 0, take: points >= 3 ? 1 : 0 }) && !play('score', { vary: 0 })) { tone(660, 660, 0.18, 0.05); tone(990, 990, 0.3, 0.05, 'sine', 0.09); } },
  gamePoint(): void { if (!due('gamePoint', 1)) return; duck(-6, 0.9, 1.2); if (!play('gamepoint', { vary: 0 })) { tone(523, 523, 0.2, 0.05); tone(784, 784, 0.35, 0.05, 'sine', 0.22); } },
  win(): void { if (!due('win', 2)) return; duck(-8, 2, 1.5); if (!play('win', { vary: 0, after: 0.35 })) { tone(523, 523, 0.25, 0.06); tone(659, 659, 0.25, 0.06, 'sine', 0.18); tone(784, 784, 0.6, 0.06, 'sine', 0.36); } },
  loss(): void { if (!due('loss', 2)) return; duck(-8, 1.8, 1.5); if (!play('loss', { vary: 0, after: 0.3 })) { tone(523, 494, 0.3, 0.05); tone(392, 370, 0.6, 0.05, 'sine', 0.25); } },
  steal(): void { if (!due('steal', 0.3)) return; if (play('steal', { vary: 0.6 })) return; burst(0.06, 0.25, 'lowpass', 1800); burst(0.15, 0.04, 'bandpass', 1200, 0.7, 0.03); },
  block(): void { if (!due('block', 0.3)) return; if (play('block', { vary: 0.5 })) return; tone(180, 90, 0.09, 0.5); burst(0.07, 0.35, 'lowpass', 2200); },
  turnover(): void { if (!due('turnover', 0.6)) return; if (play('out', { vary: 0 })) return; tone(392, 392, 0.12, 0.04); tone(294, 294, 0.2, 0.04, 'sine', 0.12); },
  clock(): void { if (!due('clock', 0.5)) return; if (play('clock', { vary: 0, wobble: 0.3 })) return; tone(2000, 2000, 0.025, 0.03); },
  check(): void { if (!due('check', 0.5)) return; this.bounce(0.8); lastAt.catch = -1; if (!play('catch', { after: 0.32, vary: 0.4 })) tone(190, 105, 0.07, 0.3, 'sine', 0.32); },
  ui(kind: 'move' | 'confirm' | 'back' | 'pause'): void {
    if (!due('ui-' + kind, kind === 'move' ? 0.035 : 0.08)) return;
    menuing = true;
    try {
      if (worldOff && kind !== 'pause') {
        if (kind === 'move') felt(420, 0, 1);
        else if (kind === 'confirm') { felt(400, 0, 0.75); felt(520, 0.06, 0.5); }
        else { felt(440, 0, 0.75); felt(340, 0.06, 0.5); }
        return;
      }
      if (play('ui_' + kind, { vary: kind === 'move' ? 0.5 : 0, wobble: 0.5 })) return;
      if (kind === 'move') tone(1800, 1800, 0.03, 0.02);
      else if (kind === 'confirm') { tone(880, 880, 0.06, 0.035); tone(1320, 1320, 0.09, 0.03, 'sine', 0.06); }
      else if (kind === 'back') { tone(1100, 1100, 0.06, 0.03); tone(740, 740, 0.09, 0.03, 'sine', 0.06); }
      else { tone(300, 120, 0.18, 0.12); burst(0.15, 0.04, 'lowpass', 900); }
    } finally { menuing = false; }
  },
  world(on: boolean): void { worldOff = !on; letUntil = 0; if (!on) { chargeOff(); roarOff(); } },
  let(seconds: number): void { if (ctx) letUntil = Math.max(letUntil, ctx.currentTime + seconds); },

  mechStep(k: number): void {
    if (!due('mechStep', 0.2)) return;
    mechFoot = 1 - mechFoot;
    if (play('mech_step', { gain: (0.55 + 0.45 * sat(k)) * (mechFoot ? 0.8 : 1), rate: mechFoot ? 1.03 : 0.98, vary: 1.2, wobble: 1.5 })) return; tone(110, 60, 0.1, 0.25 * (0.5 + k)); burst(0.04, 0.1, 'bandpass', 2400, 2); },
  mechAck(): void { if (!due('mechAck', 0.5)) return; if (play('mech_ack', { vary: 0.3 })) return; tone(1200, 1500, 0.07, 0.04, 'square'); tone(1500, 1800, 0.08, 0.035, 'square', 0.09); },

  async probe(fn: () => void, long = 2.5): Promise<{ peak: number; rms50: number; before: number; state: string; top: { quiet: number; median: number; loud: number } }> {
    if (!import.meta.env.DEV || !ctx || !limiter) return { peak: -999, rms50: -999, before: -999, state: 'no context', top: { quiet: -999, median: -999, loud: -999 } };
    const c = ctx, sp = c.createScriptProcessor(2048, 1, 1), z = c.createGain(), got: Float32Array[] = [];
    let on = true;
    sp.onaudioprocess = (e) => { if (on) got.push(new Float32Array(e.inputBuffer.getChannelData(0))); };
    z.gain.value = 0; limiter.connect(sp); sp.connect(z); z.connect(c.destination);
    const wait = (s: number): Promise<void> => new Promise((r) => setTimeout(r, s * 1000));
    await wait(0.3);
    const head = got.length;
    fn();
    await wait(long);
    on = false; limiter.disconnect(sp); sp.disconnect(); z.disconnect();
    const cat = (a: Float32Array[]): Float32Array => { const o = new Float32Array(a.reduce((n, x) => n + x.length, 0)); let i = 0; for (const x of a) { o.set(x, i); i += x.length; } return o; };
    const pre = cat(got.slice(0, head)), x = cat(got.slice(head)), w = Math.round(0.05 * c.sampleRate);
    let pk = 0, s = 0, m = 0, b = 0;
    for (let i = 0; i < x.length; i++) { pk = Math.max(pk, Math.abs(x[i])); s += x[i] * x[i]; if (i >= w) s -= x[i - w] * x[i - w]; m = Math.max(m, s / w); }
    for (const v of pre) b += v * v;
    const db = (v: number): number => +(20 * Math.log10(v || 1e-9)).toFixed(1);
    const a = Math.exp(-2 * Math.PI * 3000 / c.sampleRate), top: number[] = [];
    let p = 0, q = 0, e = 0;
    for (let i = 0; i < x.length; i++) { p = a * p + (1 - a) * x[i]; q = a * q + (1 - a) * p; const h = x[i] - q; e += h * h; if ((i + 1) % w === 0) { top.push(Math.sqrt(e / w)); e = 0; } }
    top.sort((u, v) => u - v);
    const at = (f: number): number => db(top[Math.floor(f * (top.length - 1))] ?? 0);
    return { peak: db(pk), rms50: db(Math.sqrt(m)), before: db(Math.sqrt(b / Math.max(1, pre.length))), state: c.state, top: { quiet: at(0.1), median: at(0.5), loud: at(0.9) } };
  },
  loaded(): string[] { return import.meta.env.DEV ? [...Object.keys(bank), ...(musicSrc ? ['music'] : [])] : []; },
  strike(stuff: string, hard: number): void {
    const k = sat(hard / 9) * 0.85 + 0.15;
    if (stuff === 'floor') this.bounce(k);
    else if (stuff === 'rim') this.rim(k);
    else if (stuff === 'board') this.board(k);
    else if (stuff === 'steel') { if (bank.rail) this.fence(k * 0.8); else { this.rim(k * 0.5); this.thud(k * 0.6); } }
    else if (stuff === 'field') this.field(k);
    else this.thud(k);
  },
};
