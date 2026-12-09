// What the court sounds like. Recorded sounds (made with ElevenLabs and cut by tools/audio.mjs into public/assets/audio/)
// load after the game has booted; until one has arrived, or if it cannot be decoded, the old synthesis stands in for it
// (a tone that falls or a burst of hiss through a filter), so nothing is ever silent for want of a file.
// Each sound has several takes: never the same one twice running, a little pitch and level wander, and the hard hits
// louder and brighter than the soft ones (`k`). No reverb and no room bed: between sounds, silence. Music (one loop) is fetched only after the first key or click, runs
// low-passed and thin under the title and opens up for play; it ducks under the big moments, drops and darkens while
// the game is paused, and everything stops while the tab is hidden.
// The signal path: effects -> fx (the player's Effects level) and music -> music (Music level) -> master (Volume) -> a
// gentle limiter -> the speakers.
// A browser will not make a sound until the player has touched something, so nothing starts before the first key or click.
let ctx: AudioContext | null = null;
/** the effects bus (the synth plays into it too) */
let out: GainNode | null = null;
let master: GainNode | null = null;
/** the last node before the speakers (probe() listens to it) */
let limiter: DynamicsCompressorNode | null = null;
let hiss: AudioBuffer | null = null;
const lastAt: Record<string, number> = {};
/** how loud, as the player has set it (0: silent): everything, the effects, the music */
let level = 1, fxLevel = 1, musicLevel = 0.8;
/** the effects bus's own trim (the synth was tuned for it) */
const FX = 0.55;

const undb = (d: number): number => Math.pow(10, d / 20);
const sat = (x: number): number => Math.max(0, Math.min(1, x));
/** the cast id of the mech (Rook), whose feet are servos */
const MECH = 'mech';

// ---- the recorded sounds ----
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

/** Where the file's start fell in what the decoder gave back (AAC adds a little silence at the head, or not, by browser). */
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
    .catch(() => { /* the synth goes on standing in */ });
}
/** Fetch the effects (not the music) a few at a time, once the game is up; decode each as soon as there is a context. */
async function fetchAll(): Promise<void> {
  try {
    const r = await fetch(DIR + 'sounds.json');
    if (!r.ok) return;
    meta = await r.json() as Meta;
  } catch { return; }
  // (the cut-scene cues last: the intro is heard only with ?cine=intro now, and the challenge comes minutes in)
  const ids = Object.keys(meta!.sounds).sort((a, b) => +a.startsWith('cine_') - +b.startsWith('cine_') || +(a === 'cine_intro') - +(b === 'cine_intro'));
  const next = async (): Promise<void> => {
    for (let id = ids.shift(); id; id = ids.shift()) {
      try {
        const r = await fetch(DIR + meta!.sounds[id].file);
        if (!r.ok) continue;
        raw[id] = await r.arrayBuffer();
        decode(id);
      } catch { /* left to the synth */ }
    }
  };
  await Promise.all([next(), next(), next()]);
  if (musicAsked) void fetchMusic();
}

interface PlayOpts {
  /** hit strength 0..1: louder (from about -14 dB to 0) and, with `bright`, brighter */
  k?: number; bright?: boolean;
  /** extra gain (linear), playback rate, pitch wander in semitones (either way), level wander in dB */
  gain?: number; rate?: number; vary?: number; wobble?: number;
  /** seconds from now; which take (else any but the last) */
  after?: number; take?: number;
}
/** when each sound was last played, the last few times (how busy it is) */
const recent: Record<string, number[]> = {};
/** the game's own sounds held back (the presentation, src/show): only the menus' ticks, the music, and whatever is
 *  let through for a moment by `Sound.let(seconds)`, are heard */
let worldOff = false, letUntil = 0, menuing = false;
const held = (): boolean => worldOff && !menuing && (!ctx || ctx.currentTime > letUntil);
/** Play one take of a recorded sound; null if it is not loaded (the caller falls back to the synth). Returns what fades it. */
function play(id: string, o: PlayOpts = {}): { g: GainNode; s: AudioBufferSourceNode } | null {
  const b = bank[id];
  if (!ctx || !out || !b) return null;
  if (held()) return null;
  // a sound that has been going all the time (two balls dribbling for minutes) steps back a little: up to 4 dB once it
  // has played more than six times in two seconds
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
  // (a hair before the take and a little after it: the file's silence between takes covers any slop in finding its start)
  const from = Math.max(0, b.origin + at - 0.004), end = t + (long + 0.03) / rate;
  g.gain.setValueAtTime(gain, t); g.gain.setValueAtTime(gain, end - 0.01); g.gain.linearRampToValueAtTime(0, end);
  s.start(t, from); s.stop(end + 0.01);
  return { g, s };
}
/** A recorded loop, faded in; returns what fades it out (null if it is not loaded). */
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

// ---- the music ----
let musicBus: GainNode | null = null, musicShape: GainNode | null = null, musicDuck: GainNode | null = null, musicTone: BiquadFilterNode | null = null;
let musicSrc: AudioBufferSourceNode | null = null;
/** where the game is: the title, the intro cut scene, free play (practice), the match ('play' is the match) */
type Scene = 'title' | 'intro' | 'free' | 'match' | 'play';
let scene: Scene = 'title', paused = false;
/** how the music sits in each: a low-pass and a level (the match has it all; free play a calmer, softer-topped loop) */
const SHAPE: Record<Scene, [number, number]> = { title: [1100, -4], intro: [1400, -5], free: [2600, -2.5], match: [16000, 0], play: [16000, 0] };
function shapeMusic(fall = 1.2): void {
  if (!ctx || !musicTone || !musicShape) return;
  const t = ctx.currentTime, [hz, d] = paused ? [450, -9] : SHAPE[scene];
  musicTone.frequency.cancelScheduledValues(t); musicTone.frequency.setTargetAtTime(hz, t, fall / 3);
  musicShape.gain.cancelScheduledValues(t); musicShape.gain.setTargetAtTime(undb(d), t, fall / 3);
}
/** the music bus: its gain in the mix (sounds.json) is where the slider's 0.7 sits; the slider is a squared law, so
 *  its default 0.8 is 2.3 dB over that and its top 6.2 dB */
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
  } catch { /* no music, then */ }
}
/** Duck the music by `d` dB for `hold` seconds, back over `back`. */
function duck(d: number, hold: number, back = 1.5): void {
  if (!ctx || !musicDuck) return;
  const t = ctx.currentTime, g = musicDuck.gain;
  g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(undb(d), t + 0.04);
  g.setValueAtTime(undb(d), t + hold); g.linearRampToValueAtTime(1, t + hold + back);
}
/** Bring the music back from any duck, over `back` seconds. */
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
  // the master: the Volume, then a gentle limiter so stacked hits never clip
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
  // the loop's top end eased down (its hats and air), so nothing above 7 kHz sits on top of the effects
  const shelf = ctx.createBiquadFilter(); shelf.type = 'highshelf'; shelf.frequency.value = 7000; shelf.gain.value = -5;
  musicTone.connect(shelf); shelf.connect(musicShape); musicShape.connect(musicDuck); musicDuck.connect(musicBus); musicBus.connect(master);
  hiss = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const d = hiss.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  for (const id of Object.keys(raw)) decode(id);
  musicAsked = true;
  if (meta) void fetchMusic();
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
  if (!ctx || !out || held()) return;
  const t = ctx.currentTime + after, o = ctx.createOscillator(), g = ctx.createGain();
  o.type = shape; o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(Math.max(20, to), t + long);
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(loud, 0.0002), t + 0.004); g.gain.exponentialRampToValueAtTime(0.0001, t + long);
  o.connect(g); g.connect(out); o.start(t); o.stop(t + long + 0.02);
}
/** A soft felt tap for the presentation: a low sine, a 5 ms rise, gone in about 50 ms, under a 2 kHz low-pass. */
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
/** A burst of hiss through a filter. */
function burst(long: number, loud: number, kind: BiquadFilterType, at: number, q = 0.8, after = 0): void {
  if (!ctx || !out || !hiss || held()) return;
  const t = ctx.currentTime + after, s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  s.buffer = hiss; s.loop = true; f.type = kind; f.frequency.value = at; f.Q.value = q;
  g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(Math.max(loud, 0.0002), t + 0.003); g.gain.exponentialRampToValueAtTime(0.0001, t + long);
  s.connect(f); f.connect(g); g.connect(out); s.start(t, Math.random() * 0.8); s.stop(t + long + 0.02);
}

// ---- fire, synthesised (the stand-in until the recordings load). Made on any context, so each can be rendered offline and measured. ----
type Ctx = BaseAudioContext;
/** hiss, through a filter, under a gain the caller shapes; it runs from `t` to `end` */
function hissed(c: Ctx, dst: AudioNode, n: AudioBuffer, t: number, end: number, kind: BiquadFilterType, at: number, q = 0.7): [BiquadFilterNode, GainNode] {
  const s = c.createBufferSource(), f = c.createBiquadFilter(), g = c.createGain();
  s.buffer = n; s.loop = true; f.type = kind; f.frequency.setValueAtTime(at, t); f.Q.value = q;
  g.gain.setValueAtTime(0, t);
  s.connect(f); f.connect(g); g.connect(dst); s.start(t, Math.random() * 0.8); s.stop(end);
  return [f, g];
}
/** a low tone falling, swelling in from nothing and dying away to nothing */
function low(c: Ctx, dst: AudioNode, t: number, from: number, to: number, long: number, loud: number, rise = 0.006): void {
  if (c === ctx && held()) return;
  const o = c.createOscillator(), g = c.createGain();
  o.frequency.setValueAtTime(from, t); o.frequency.exponentialRampToValueAtTime(to, t + long);
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(loud, t + rise); g.gain.exponentialRampToValueAtTime(0.0001, t + long); g.gain.linearRampToValueAtTime(0, t + long + 0.01);
  o.connect(g); g.connect(dst); o.start(t); o.stop(t + long + 0.02);
}
/** The ball catches fire: a whoomph, air drawn in and lit. */
function whoomph(c: Ctx, dst: AudioNode, n: AudioBuffer, t: number): void {
  const [f, g] = hissed(c, dst, n, t, t + 0.5, 'lowpass', 300, 0.9);
  f.frequency.exponentialRampToValueAtTime(2200, t + 0.07); f.frequency.exponentialRampToValueAtTime(500, t + 0.45);
  g.gain.linearRampToValueAtTime(0.42, t + 0.06); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.46); g.gain.linearRampToValueAtTime(0, t + 0.48);
  low(c, dst, t, 90, 45, 0.3, 0.32, 0.02);
}
/** The fire as it flies: a soft roar, held until it is let go (its gain, and the time it may be stopped by). */
function roar(c: Ctx, dst: AudioNode, n: AudioBuffer, t: number): GainNode {
  const s = c.createBufferSource(), f = c.createBiquadFilter(), f2 = c.createBiquadFilter(), g = c.createGain();
  s.buffer = n; s.loop = true; f.type = 'lowpass'; f.frequency.value = 900; f.Q.value = 0.5; f2.type = 'highpass'; f2.frequency.value = 120;
  g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(0.09, t + 0.12);
  s.connect(f); f.connect(f2); f2.connect(g); g.connect(dst); s.start(t, Math.random() * 0.8); s.stop(t + 6);
  g.gain.setTargetAtTime(0, t + 4.5, 0.15);
  (g as GainNode & { src?: AudioBufferSourceNode }).src = s;
  return g;
}
/** Let the roar go: faded out over a tenth of a second, then stopped (no click). */
function quiet(g: GainNode, t: number): void {
  g.gain.cancelScheduledValues(t); g.gain.setValueAtTime(g.gain.value, t); g.gain.linearRampToValueAtTime(0, t + 0.12);
  (g as GainNode & { src?: AudioBufferSourceNode }).src?.stop(t + 0.15);
}
/** THE FIREBALL: a low thump with body, the blast of it, and a crackling tail, about 1.2 s. */
function boom(c: Ctx, dst: AudioNode, n: AudioBuffer, t: number): void {
  low(c, dst, t, 78, 30, 0.95, 0.6, 0.008);
  low(c, dst, t, 150, 55, 0.4, 0.22, 0.004);
  const [f, g] = hissed(c, dst, n, t, t + 1.3, 'lowpass', 1800, 0.6);
  f.frequency.exponentialRampToValueAtTime(220, t + 1.2);
  g.gain.linearRampToValueAtTime(0.5, t + 0.012); g.gain.exponentialRampToValueAtTime(0.12, t + 0.35); g.gain.exponentialRampToValueAtTime(0.0001, t + 1.22); g.gain.linearRampToValueAtTime(0, t + 1.25);
  // the crackle: short bright pops, thinning as it burns out
  const [, k] = hissed(c, dst, n, t, t + 1.3, 'highpass', 2200, 0.8);
  for (let i = 0; i < 34; i++) {
    const at = t + 0.06 + Math.pow(i / 34, 1.4) * 1.05 + Math.random() * 0.02, a = 0.22 * (1 - i / 40) * (0.4 + 0.6 * Math.random());
    k.gain.setTargetAtTime(a, at, 0.0015); k.gain.setTargetAtTime(0, at + 0.004, 0.006);
  }
  k.gain.setTargetAtTime(0, t + 1.18, 0.01);
}
/** A ball on fire that will not drop: a short hiss as it goes out. */
function sizzle(c: Ctx, dst: AudioNode, n: AudioBuffer, t: number): void {
  const [f, g] = hissed(c, dst, n, t, t + 0.35, 'bandpass', 1400, 0.8);
  f.frequency.linearRampToValueAtTime(700, t + 0.3);
  g.gain.linearRampToValueAtTime(0.1, t + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.3); g.gain.linearRampToValueAtTime(0, t + 0.32);
}
/** the burning ball's roar: the recorded loop, or the synth's */
let roaring: { g: GainNode; s: AudioBufferSourceNode } | GainNode | null = null;
const ROAR_TOP_HZ = 1100, ROAR_LONGEST = 4.5;
function roarOff(): void {
  if (!ctx || !roaring) return;
  if (roaring instanceof GainNode) quiet(roaring, ctx.currentTime); else loopOff(roaring, 0.15);
  roaring = null;
}
/** which of the mech's feet came down last */
let mechFoot = 0;
/** the cut scenes' cues still sounding, and whether they ducked the music */
const cineOn: { g: GainNode; s: AudioBufferSourceNode }[] = [];
let cineDuck = false;
/** the gauge filling */
let charging: { g: GainNode; s: AudioBufferSourceNode } | null = null, chargeSeen = 0, chargeWatch = 0;
function chargeOff(fall = 0.06): void {
  if (charging) loopOff(charging, fall);
  charging = null;
  if (chargeWatch) { window.clearInterval(chargeWatch); chargeWatch = 0; }
}

export const Sound = {
  /** How loud everything is, 0..1 (the player's setting; 0 is silence). */
  loud(v: number): void { level = sat(v); if (master && ctx) master.gain.setTargetAtTime(level, ctx.currentTime, 0.02); },
  /** How loud the effects are, 0..1 (under loud()). */
  fx(v: number): void { fxLevel = sat(v); if (out && ctx) out.gain.setTargetAtTime(FX * fxLevel, ctx.currentTime, 0.02); },
  /** How loud the music is, 0..1 (under loud()); 0.8 is its default, well under the effects. */
  music(v: number): void { musicLevel = sat(v); if (musicBus && ctx) musicBus.gain.setTargetAtTime(musicGain(), ctx.currentTime, 0.05); },
  init(): void {
    for (const e of ['keydown', 'pointerdown', 'touchstart']) window.addEventListener(e, wake, { passive: true });
    // nothing runs on in a hidden tab
    document.addEventListener('visibilitychange', () => {
      if (!ctx) return;
      if (document.hidden) { chargeOff(0.01); roarOff(); void ctx.suspend(); } else void ctx.resume();
    });
  },
  /** Fetch the recordings (once the title is up: game/cues.ts asks, so the loading is not held back). */
  preload(): void { if (!meta && !fetching) { fetching = true; void fetchAll(); } },
  /** Where we are: the title (the music low and dark), the intro, free play (calm, softer on top) or the match ('play':
   *  the same; the music opens right up). */
  scene(s: Scene): void { if (scene === s) return; scene = s; shapeMusic(s === 'match' || s === 'play' ? 2.5 : 1.8); },
  /** A cut scene's sound: 'intro' (a soft swell, about 6 s, ending as control arrives), 'challenge' (a tense build and
   *  one clean hit, about 4 s), 'whoosh' (a fast camera move). The music ducks under the first two. Every cue stops
   *  cleanly at cineStop(), at any instant. */
  cine(kind: 'intro' | 'challenge' | 'whoosh'): void {
    if (!ctx || !due('cine-' + kind, 0.3)) return;
    if (kind !== 'whoosh') { for (const c of cineOn) loopOff(c, 0.1); cineOn.length = 0; }
    const id = 'cine_' + kind, h = play(id, { vary: 0, wobble: 0 });
    if (h) { cineOn.push(h); h.s.addEventListener('ended', () => { const i = cineOn.indexOf(h); if (i >= 0) cineOn.splice(i, 1); }); }
    else if (kind === 'whoosh') burst(0.4, 0.05, 'bandpass', 900, 0.6);
    if (kind !== 'whoosh') { const long = bank[id]?.takes[0][1] ?? (kind === 'intro' ? 6 : 4); duck(kind === 'intro' ? -7 : -6, long, 1.5); cineDuck = true; }
  },
  /** The cut scene is over or skipped: its cues fade out at once and the music comes back. */
  cineStop(): void {
    for (const c of cineOn) loopOff(c, 0.12);
    cineOn.length = 0;
    if (cineDuck) { cineDuck = false; unduck(0.8); }
  },
  /** The game is paused (the menu is up), or not: the music drops and darkens; anything held lets go. */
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
  /** A pane of force: a hum that falls away, with a bright edge on the front of it. */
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
  /** The ball has gone down through the net: a short, soft, dark thup, no swish, no hiss, no chain (`near` 1 at the
   *  player, down to a quarter across the court, where it is barely there). Two balls through at once are one sound. */
  net(_clean: boolean, near = 1): void {
    if (!due('net', 0.35)) return;
    if (play('drop', { k: near, gain: near < 1 ? near : 1, vary: 0.8, wobble: 1.5 })) return;
    tone(150, 85, 0.09, 0.18 * near * near);
  },
  /** THE SLAM, with the lightning: hands on the rim, the board and pole thumping (and a
   *  sub thump under it for weight), and the crack of the strike on its first stroke with a short sizzle. `big`: the
   *  dunk that wins (a second bolt 0.13 s on, as fx draws it). `far`: metres from the player (a rival's dunk across the
   *  court is quieter and duller). */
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
  /** The push-off for a jump. (`who`: the character's cast id; the mech has its own servo set) */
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

  /** The shot gauge filling: call every frame the shot is held (fill 0..1). It rises with the fill and stops by itself
   *  a moment after the calls stop (or at release()). */
  charge(fill: number): void {
    if (!ctx || ctx.state !== 'running' || paused || held()) return;
    chargeSeen = ctx.currentTime;
    if (charging) return;
    if (fill > 0.5) return;                      // (only from the start of a hold)
    const b = bank.charge;
    if (!b || !out) return;
    const [at, long] = b.takes[0], s = ctx.createBufferSource(), g = ctx.createGain(), t = ctx.currentTime;
    s.buffer = b.buf; g.gain.value = undb(meta?.gain.charge ?? 0);
    s.connect(g); g.connect(out); s.start(t, b.origin + at + fill * long * 0.8, long); s.stop(t + long + 0.05);
    charging = { g, s };
    chargeWatch = window.setInterval(() => { if (!ctx || ctx.currentTime - chargeSeen > 0.12) chargeOff(); }, 60);
  },
  /** The shot let go, and how it was timed: the gauge stops; a release inside the window ticks ('perfect' has its own, perfect()). */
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
  /** The ball catches fire (a shot on the mark): the whoomph, and its roar as it flies, until fireOut(). */
  fire(): void {
    if (!due('fire', 0.2) || !ctx || !out || !hiss || held()) return;
    roarOff();
    if (!play('ignite', { vary: 0.5 })) whoomph(ctx, out, hiss, ctx.currentTime);
    // the roar warm and low (through a low-pass), and never left running: it goes by itself after a ball's longest flight
    const warm = ctx.createBiquadFilter(); warm.type = 'lowpass'; warm.frequency.value = ROAR_TOP_HZ; warm.Q.value = 0.5; warm.connect(out);
    const l = loopOn('roar', 1, 0.25, warm);
    if (l) { const t = ctx.currentTime; l.g.gain.setTargetAtTime(0, t + ROAR_LONGEST - 0.3, 0.08); l.s.stop(t + ROAR_LONGEST); l.s.onended = () => warm.disconnect(); }
    roaring = l ?? roar(ctx, out, hiss, ctx.currentTime);
  },
  /** The roar let go: caught, put out, or gone up. */
  fireOut(): void { roarOff(); },
  /** The fireball at the hoop: the biggest sound in the game, so the music gets out of its way. */
  fireBoom(): void {
    this.fireOut();
    if (!due('fireBoom', 0.4) || !ctx || !out || !hiss || held()) return;
    duck(-10, 1.4, 2);
    // the recorded burst, and a sub swell under it for its weight (warm, not a crack: nothing up where it would pierce)
    if (!play('boom', { vary: 0.4, wobble: 0.5 })) { boom(ctx, out, hiss, ctx.currentTime); return; }
    low(ctx, out, ctx.currentTime, 64, 30, 0.85, 0.5, 0.02);
  },
  /** A ball on fire, going out. */
  fireHiss(): void { this.fireOut(); if (!due('fireHiss', 0.3) || !ctx || !out || !hiss || held()) return; if (!play('fizzle', { vary: 0.6 })) sizzle(ctx, out, hiss, ctx.currentTime); },

  /** A basket counts (2 or 3). */
  score(points = 2): void { if (!due('score', 0.4)) return; duck(-4, 0.6, 1); if (!play('score', { vary: 0, take: points >= 3 ? 1 : 0 }) && !play('score', { vary: 0 })) { tone(660, 660, 0.18, 0.05); tone(990, 990, 0.3, 0.05, 'sine', 0.09); } },
  /** The next basket wins the game. */
  gamePoint(): void { if (!due('gamePoint', 1)) return; duck(-6, 0.9, 1.2); if (!play('gamepoint', { vary: 0 })) { tone(523, 523, 0.2, 0.05); tone(784, 784, 0.35, 0.05, 'sine', 0.22); } },
  /** The game is won: the music steps right back for it. */
  win(): void { if (!due('win', 2)) return; duck(-8, 2, 1.5); if (!play('win', { vary: 0, after: 0.35 })) { tone(523, 523, 0.25, 0.06); tone(659, 659, 0.25, 0.06, 'sine', 0.18); tone(784, 784, 0.6, 0.06, 'sine', 0.36); } },
  /** The game is lost. */
  loss(): void { if (!due('loss', 2)) return; duck(-8, 1.8, 1.5); if (!play('loss', { vary: 0, after: 0.3 })) { tone(523, 494, 0.3, 0.05); tone(392, 370, 0.6, 0.05, 'sine', 0.25); } },
  /** The ball poked away and taken. */
  steal(): void { if (!due('steal', 0.3)) return; if (play('steal', { vary: 0.6 })) return; burst(0.06, 0.25, 'lowpass', 1800); burst(0.15, 0.04, 'bandpass', 1200, 0.7, 0.03); },
  /** A shot swatted away. */
  block(): void { if (!due('block', 0.3)) return; if (play('block', { vary: 0.5 })) return; tone(180, 90, 0.09, 0.5); burst(0.07, 0.35, 'lowpass', 2200); },
  /** The ball changes hands on a call (out of bounds, the shot clock, a ball nobody can reach). */
  turnover(): void { if (!due('turnover', 0.6)) return; if (play('out', { vary: 0 })) return; tone(392, 392, 0.12, 0.04); tone(294, 294, 0.2, 0.04, 'sine', 0.12); },
  /** One of the shot clock's last seconds. */
  clock(): void { if (!due('clock', 0.5)) return; if (play('clock', { vary: 0, wobble: 0.3 })) return; tone(2000, 2000, 0.025, 0.03); },
  /** The ball checked to start a possession: a firm bounce pass and the catch. */
  check(): void { if (!due('check', 0.5)) return; this.bounce(0.8); lastAt.catch = -1; if (!play('catch', { after: 0.32, vary: 0.4 })) tone(190, 105, 0.07, 0.3, 'sine', 0.32); },
  /** The menus: a move between items, a choice, a step back, the pause opening. */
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
  /** The game's own sounds on or held back (the presentation, src/show, holds them while it is open). */
  world(on: boolean): void { worldOff = !on; letUntil = 0; if (!on) { chargeOff(); roarOff(); } },
  /** While they are held: let them through for so many seconds (something set off on purpose, to be heard). */
  let(seconds: number): void { if (ctx) letUntil = Math.max(letUntil, ctx.currentTime + seconds); },

  /** The mech's stride (k: how fast it goes, 0..1). */
  mechStep(k: number): void {
    // (a stride, not a rattle: at most one step in 0.2 s, and the feet not quite alike, the left a little lighter)
    if (!due('mechStep', 0.2)) return;
    mechFoot = 1 - mechFoot;
    if (play('mech_step', { gain: (0.55 + 0.45 * sat(k)) * (mechFoot ? 0.8 : 1), rate: mechFoot ? 1.03 : 0.98, vary: 1.2, wobble: 1.5 })) return; tone(110, 60, 0.1, 0.25 * (0.5 + k)); burst(0.04, 0.1, 'bandpass', 2400, 2); },
  /** The mech's acknowledging chirp. */
  mechAck(): void { if (!due('mechAck', 0.5)) return; if (play('mech_ack', { vary: 0.3 })) return; tone(1200, 1500, 0.07, 0.04, 'square'); tone(1500, 1800, 0.08, 0.035, 'square', 0.09); },

  /** Render one of the fire's synthesised sounds offline, through the effects bus's gain, and measure it (for checking
   *  without ears): its peak, how long it sounds, and the largest step between samples in its first and last 5 ms. */
  async measure(name: 'whoomph' | 'roar' | 'boom' | 'hiss'): Promise<{ peak: number; peakDb: number; long: number; head: number; tail: number; endsAt: number }> {
    const sr = 48000, c = new OfflineAudioContext(1, sr * 2, sr);
    const g = c.createGain(); g.gain.value = FX * level;
    const squash = c.createDynamicsCompressor(); g.connect(squash); squash.connect(c.destination);
    const n = c.createBuffer(1, sr, sr), d = n.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const t = 0.05;
    if (name === 'whoomph') whoomph(c, g, n, t);
    else if (name === 'boom') boom(c, g, n, t);
    else if (name === 'hiss') sizzle(c, g, n, t);
    else quiet(roar(c, g, n, t), t + 1);
    const x = (await c.startRendering()).getChannelData(0);
    let peak = 0, first = -1, last = -1;
    for (let i = 0; i < x.length; i++) { const a = Math.abs(x[i]); if (a > peak) peak = a; if (a > 1e-4) { if (first < 0) first = i; last = i; } }
    const step = (a: number, b: number): number => { let m = 0; for (let i = Math.max(1, a); i < Math.min(x.length, b); i++) m = Math.max(m, Math.abs(x[i] - x[i - 1])); return m; };
    const w = Math.round(0.005 * sr);
    return { peak: +peak.toFixed(3), peakDb: +(20 * Math.log10(peak || 1e-9)).toFixed(1), long: +((last - first) / sr).toFixed(3), head: +step(first, first + w).toFixed(4), tail: +step(last - w, last + 1).toFixed(4), endsAt: +(x[x.length - 1]).toFixed(6) };
  },
  /** Listen to what reaches the speakers while `fn` runs, for `long` seconds (for a console: how loud something really
   *  is, after the buses, the ducks and the limiter). Peak and loudest 50 ms in dBFS, and the level just before. */
  async probe(fn: () => void, long = 2.5): Promise<{ peak: number; rms50: number; before: number; state: string; top: { quiet: number; median: number; loud: number } }> {
    if (!ctx || !limiter) return { peak: -999, rms50: -999, before: -999, state: 'no context', top: { quiet: -999, median: -999, loud: -999 } };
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
    // what is above 3 kHz, in 50 ms windows: its quietest tenth (the floor between sounds), its median and its loudest tenth
    const a = Math.exp(-2 * Math.PI * 3000 / c.sampleRate), top: number[] = [];
    let p = 0, q = 0, e = 0;
    for (let i = 0; i < x.length; i++) { p = a * p + (1 - a) * x[i]; q = a * q + (1 - a) * p; const h = x[i] - q; e += h * h; if ((i + 1) % w === 0) { top.push(Math.sqrt(e / w)); e = 0; } }
    top.sort((u, v) => u - v);
    const at = (f: number): number => db(top[Math.floor(f * (top.length - 1))] ?? 0);
    return { peak: db(pk), rms50: db(Math.sqrt(m)), before: db(Math.sqrt(b / Math.max(1, pre.length))), state: c.state, top: { quiet: at(0.1), median: at(0.5), loud: at(0.9) } };
  },
  /** Which recordings have loaded (for a console: Sound.loaded()). */
  loaded(): string[] { return [...Object.keys(bank), ...(musicSrc ? ['music'] : [])]; },
  /** The ball has struck something. */
  strike(stuff: string, hard: number): void {
    const k = sat(hard / 9) * 0.85 + 0.15;
    if (stuff === 'floor') this.bounce(k);
    else if (stuff === 'rim') this.rim(k);
    else if (stuff === 'board') this.board(k);
    else if (stuff === 'steel') { if (bank.rail) this.fence(k * 0.8); else { this.rim(k * 0.5); this.thud(k * 0.6); } }
    else if (stuff === 'fence') this.fence(k);
    else if (stuff === 'field') this.field(k);
    else this.thud(k);
  },
};
