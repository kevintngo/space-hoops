// The game's sound, end to end: draw candidates with ElevenLabs (on fal), have them listened to blind, cut the chosen
// ones into clean takes, pack them for the browser, and render mix scenes. Prompts and choices live in tools/audio.json.
//
//   node tools/audio.mjs cost                       what drawing everything not yet drawn would cost
//   node tools/audio.mjs draw <id...|all>           draw every prompt of these sounds not yet drawn (art/audio/raw/<id>/)
//   node tools/audio.mjs listen <batch> <id...> [--decoy <id>] [--model m] [--cands a,b]
//                                                   blind copies in art/audio/review/<batch>/, Gemini listens (agy), the
//                                                   key and its words go to art/audio/keys/ and art/audio/review.md
//   node tools/audio.mjs cut [id...]                the chosen candidates (`use`) cut into takes (art/audio/cut/)
//   node tools/audio.mjs pack                       encode to public/assets/audio/*.m4a and write sounds.json
//   node tools/audio.mjs music-draw                 draw the music (art/audio/raw/music/)
//   node tools/audio.mjs music-loop <file> [aSec bSec]  find the tempo and a bar-aligned loop, crossfade the seam, write
//                                                   art/audio/cut/music.wav and a seam check in art/audio/review/seam/
//   node tools/audio.mjs mix                        render the mix scenes in art/audio/review/mix/ from the shipped files
//
// No ffmpeg here: macOS afconvert decodes and encodes; everything between is done on samples (tools/lib/wav.mjs).
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { falRun, fetchTo, spent, ROOT } from './lib/fal.mjs';
import { decode, readWav, toM4a, writeWav } from './lib/wav.mjs';

const MAN = join(ROOT, 'tools', 'audio.json');
const ART = join(ROOT, 'art', 'audio');
const RAW = join(ART, 'raw'), CUT = join(ART, 'cut'), KEYS = join(ART, 'keys'), REVIEW = join(ART, 'review');
const TMP = join(ART, 'tmp');
const PUB = join(ROOT, 'public', 'assets', 'audio');
const SR = 44100;
const SFX = 'elevenlabs/sound-effects/v3', SFX_USD_PER_S = 0.002;
const MUSIC = 'elevenlabs/music/v2.5', MUSIC_USD_PER_MIN = 0.6;
const CAP = 5;                                            // this pass's budget, dollars
const AGY = process.env.AGY ?? 'agy';

const man = () => JSON.parse(readFileSync(MAN, 'utf8'));
const db = (x) => 20 * Math.log10(Math.max(x, 1e-9));
const undb = (d) => Math.pow(10, d / 20);
const indexOf = (id) => { const f = join(RAW, id, 'index.json'); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : []; };
const saveIndex = (id, ix) => { mkdirSync(join(RAW, id), { recursive: true }); writeFileSync(join(RAW, id, 'index.json'), JSON.stringify(ix, null, 1)); };
/** What this pass has spent on audio (the ledger rows whose note starts with "audio"). */
function audioSpent() {
  const f = join(ROOT, 'art', 'spend.jsonl');
  if (!existsSync(f)) return 0;
  return readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)).filter((r) => String(r.note).startsWith('audio')).reduce((s, r) => s + (r.usd ?? 0), 0);
}

// ---------------------------------------------------------------- drawing
function pending(ids) {
  const m = man(), out = [];
  for (const id of ids) {
    const s = m.sounds[id];
    if (!s) throw new Error(`no sound "${id}" in tools/audio.json`);
    const ix = indexOf(id);
    s.prompts.forEach((p, i) => {
      // a prompt listed twice is drawn twice: count how many times it appears up to here, and how many are drawn
      const want = s.prompts.slice(0, i + 1).filter((q) => q === p).length;
      const have = ix.filter((c) => c.prompt === p).length;
      if (have < want) out.push({ id, prompt: p, dur: s.dur, influence: s.influence ?? 0.5, loop: !!s.loop });
    });
  }
  return out;
}
async function draw(ids) {
  const jobs = pending(ids);
  const cost = jobs.reduce((s, j) => s + j.dur * SFX_USD_PER_S, 0);
  console.log(`${jobs.length} candidates, $${cost.toFixed(3)}; audio so far $${audioSpent().toFixed(3)} of $${CAP}`);
  if (audioSpent() + cost > CAP) throw new Error('that would pass the audio budget');
  for (const j of jobs) {
    const ix = indexOf(j.id), n = ix.length + 1, name = `${j.id}-${n}`;
    const out = await falRun(SFX, { text: j.prompt, duration_seconds: j.dur, prompt_influence: j.influence, loop: j.loop, output_format: 'mp3_44100_192' },
      { usd: +(j.dur * SFX_USD_PER_S).toFixed(4), note: `audio ${name}` });
    const file = join(RAW, j.id, `${name}.mp3`);
    await fetchTo(out.audio.url, file);
    ix.push({ name, file: `${name}.mp3`, prompt: j.prompt, dur: j.dur, influence: j.influence, loop: j.loop, when: new Date().toISOString() });
    saveIndex(j.id, ix);
    console.log(`  ${name}`);
  }
}

// ---------------------------------------------------------------- samples
function load(id, name) {
  const ix = indexOf(id), c = ix.find((x) => x.name === name);
  if (!c) throw new Error(`no candidate ${name}`);
  const { sr, ch } = decode(join(RAW, id, c.file), join(TMP, `${name}.wav`), SR);
  return { sr, x: mono(ch) };
}
function mono(ch) { if (ch.length === 1) return ch[0]; const o = new Float32Array(ch[0].length); for (const c of ch) for (let i = 0; i < o.length; i++) o[i] += c[i] / ch.length; return o; }
/** take out DC and rumble below ~25 Hz (one-pole high-pass, run forward then back so nothing is smeared in time) */
function dc(x, hz = 25) {
  const a = Math.exp(-2 * Math.PI * hz / SR), y = new Float32Array(x.length);
  let px = 0, py = 0;
  for (let i = 0; i < x.length; i++) { py = a * (py + x[i] - px); px = x[i]; y[i] = py; }
  px = 0; py = 0;
  for (let i = y.length - 1; i >= 0; i--) { const v = y[i]; py = a * (py + v - px); px = v; y[i] = py; }
  return y;
}
/** RMS per hop (2 ms) */
function env(x, hop = 88) { const n = Math.floor(x.length / hop), e = new Float32Array(n); for (let k = 0; k < n; k++) { let s = 0; for (let i = k * hop; i < (k + 1) * hop; i++) s += x[i] * x[i]; e[k] = Math.sqrt(s / hop); } return e; }
const peakOf = (x) => { let p = 0; for (const v of x) p = Math.max(p, Math.abs(v)); return p; };
function maxRms(x, win = 0.05) { const w = Math.round(win * SR); let s = 0, m = 0; for (let i = 0; i < x.length; i++) { s += x[i] * x[i]; if (i >= w) s -= x[i - w] * x[i - w]; if (i >= w - 1) m = Math.max(m, s / w); } if (x.length < w) m = s / Math.max(1, x.length); return Math.sqrt(Math.max(m, 0)); }
/** Trim to where it is heard, fade the head a hair and the tail smoothly. `tail`: fraction of the length to fade (min 15 ms). */
function trim(x, thrDb = -50, tailFrac = 0.25) {
  const p = peakOf(x), thr = p * undb(thrDb);
  let a = 0, b = x.length - 1;
  while (a < x.length && Math.abs(x[a]) < thr) a++;
  while (b > a && Math.abs(x[b]) < thr) b--;
  a = Math.max(0, a - Math.round(0.002 * SR));                                // 2 ms of air before it
  const y = x.slice(a, b + 1);
  fade(y, 0.0015, Math.max(0.015, (y.length / SR) * tailFrac));
  return y;
}
function fade(y, inS, outS) {
  const fi = Math.min(y.length, Math.round(inS * SR)), fo = Math.min(y.length, Math.round(outS * SR));
  for (let i = 0; i < fi; i++) y[i] *= Math.sin((i / fi) * Math.PI / 2);
  for (let i = 0; i < fo; i++) y[y.length - 1 - i] *= Math.pow(Math.sin((i / fo) * Math.PI / 2), 2);
}
/** Cut a clip of several hits into takes at their onsets. */
function slice(x, { gapMs = 100, maxMs = 300, minMs = 60, thrDb = -30, riseDb = 10 } = {}) {
  // an onset: loud enough (thrDb under the loudest), and risen riseDb above the quietest of the 30 ms before it (a hit
  // stands out of the tail of the last one even in a reverberant room)
  const hop = 88, e = env(x, hop), top = Math.max(...e), on = top * undb(thrDb);
  const gap = Math.round((gapMs / 1000) * SR / hop), back = Math.round(0.03 * SR / hop), takes = [];
  const starts = [];
  for (let k = 1; k < e.length; k++) {
    if (e[k] < on || (starts.length && k - starts[starts.length - 1] < gap)) continue;
    let lo = Infinity; for (let j = Math.max(0, k - back); j < k; j++) lo = Math.min(lo, e[j]);
    if (e[k] >= lo * undb(riseDb)) starts.push(k);
  }
  for (let i = 0; i < starts.length; i++) {
    const a = Math.max(0, starts[i] * hop - Math.round(0.004 * SR));
    const limit = Math.min(x.length, a + Math.round((maxMs / 1000) * SR), i + 1 < starts.length ? starts[i + 1] * hop - Math.round(0.006 * SR) : x.length);
    const seg = x.slice(a, limit);
    // end where it has died 40 dB below its own peak
    const ep = env(seg, hop), pk = Math.max(...ep);
    let end = ep.length - 1; while (end > 0 && ep[end] < pk * undb(-40)) end--;
    const y = seg.slice(0, Math.min(seg.length, (end + 2) * hop));
    if (y.length < (minMs / 1000) * SR) continue;
    fade(y, 0.001, Math.max(0.012, (y.length / SR) * 0.3));
    takes.push(y);
  }
  return takes;
}
/** Bring a take to `rms` dBFS (its loudest 50 ms), but never let it peak above -1 dBFS. */
function level(y, rms) {
  const r = maxRms(y), p = peakOf(y);
  let g = undb(rms) / Math.max(r, 1e-6);
  g = Math.min(g, undb(-1) / Math.max(p, 1e-6));
  for (let i = 0; i < y.length; i++) y[i] *= g;
  return y;
}
/** Make a clip loop: its last `xs` seconds crossfaded (equal power) into its head. */
function loopify(x, xs) {
  const X = Math.round(xs * SR), L = x.length - X, y = x.slice(0, L);
  for (let i = 0; i < X; i++) { const t = (i + 0.5) / X; y[i] = x[i] * Math.sin(t * Math.PI / 2) + x[i + L] * Math.cos(t * Math.PI / 2); }
  return y;
}

// ---------------------------------------------------------------- listening
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; }
function blindName(used) { const L = 'bcdfghjkmnpqrstvwxz'; for (;;) { const n = L[Math.floor(Math.random() * L.length)] + Math.floor(Math.random() * 90 + 10); if (!used.has(n)) { used.add(n); return n; } } }
function agy(dir, prompt, model) {
  const args = ['-p', prompt, '--model', model, '--mode', 'plan', '--sandbox', '--output-format', 'stream-json', '--print-timeout', '900s'];
  const raw = execFileSync(AGY, args, { cwd: dir, encoding: 'utf8', maxBuffer: 64 << 20, timeout: 960000 });
  const lines = raw.split('\n').filter((l) => l.startsWith('{')).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
  const tools = {};
  for (const l of lines) { const t = l.step_update?.tool_name; if (t && l.step_update.state === 'DONE') tools[t] = (tools[t] ?? 0) + 1; }
  const res = lines.find((l) => l.event === 'result');
  return { text: res?.result?.response ?? raw.slice(-4000), tools };
}
const LISTEN_HEAD = (n) => `You are a demanding game sound designer reviewing sound-effect candidates for an arcade one-on-one basketball game played inside an empty space-station cargo bay (steel deck court, chain net, force-field rails). Judge by LISTENING ONLY: open each audio file with your file reader so that you hear it. Do not run commands, scripts or code, and do not create, modify or delete any files. File names are random and mean nothing; ${n} files in all.

For EVERY file give: a score 1-10 against the group's intent; what is wrong (clicks or pops, abrupt or overlong tails, muddiness, harshness, hiss, cheap or "stock library" feel, wrong material, too long, unwanted extra sounds such as voices, crowd or music); what is good. Then name the best file of the group and why. Be strict: 8 or more means ready to ship in a polished game. Answer in plain text, one section per group, files in the order listed.`;
function listen(batch, ids, { decoy, model = "gemini-4-neon-high", cands, takes } = {}) {
  const m = man(), dir = join(REVIEW, batch);
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true }); mkdirSync(KEYS, { recursive: true });
  const used = new Set(), key = {}, groups = [];
  if (takes) {
    // the cut takes, as they will ship, one file each; the first take of the first sound goes in twice (a consistency check)
    for (const id of ids) {
      const files = [], dirT = join(CUT, id);
      const names = readdirSync(dirT).filter((f) => f.endsWith('.wav')).sort((a, b) => parseInt(a.split('-').pop()) - parseInt(b.split('-').pop()));
      for (const f of names) { const b = blindName(used); copyFileSync(join(dirT, f), join(dir, `${b}.wav`)); key[b] = `${id}/${f}`; files.push(b); }
      if (id === ids[0] && names.length) { const b = blindName(used); copyFileSync(join(dirT, names[0]), join(dir, `${b}.wav`)); key[b] = `DUPLICATE of ${id}/${names[0]}`; files.push(b); }
      shuffle(files);
      groups.push({ id, intent: (m.sounds[id]?.intent ?? id) + ' Each file here is ONE cut take meant to be played on its own; judge each take, and say plainly which takes to drop.', files });
    }
    ids = [];
  }
  for (const id of ids) {
    let list = indexOf(id).map((c) => c.name);
    if (cands && list.some((n) => cands.includes(n))) list = list.filter((n) => cands.includes(n));
    const files = [];
    for (const name of list) {
      const { x } = load(id, name), b = blindName(used);
      writeWav(join(dir, `${b}.wav`), { sr: SR, ch: [x] });
      key[b] = name; files.push(b);
    }
    if (decoy === id && list.length) {
      // a deliberately bad take: one candidate muffled, with three hard clicks in it
      const { x } = load(id, list[0]), y = x.slice();
      // (two one-pole low-passes at 450 Hz: plainly dull; the clicks are 1.5 ms square pulses, broadband and loud)
      let s = 0, s2 = 0; const a = Math.exp(-2 * Math.PI * 450 / SR);
      for (let i = 0; i < y.length; i++) { s = a * s + (1 - a) * y[i]; s2 = a * s2 + (1 - a) * s; y[i] = s2 * 2; }
      for (const f of [0.2, 0.5, 0.8]) { const i = Math.floor(f * y.length); for (let k = 0; k < 66; k++) y[i + k] = 0.8; }
      const b = blindName(used); writeWav(join(dir, `${b}.wav`), { sr: SR, ch: [y] });
      key[b] = `DECOY (muffled ${list[0]} with three clicks)`; files.push(b);
    }
    shuffle(files);
    groups.push({ id, intent: m.sounds[id]?.intent ?? id, files });
  }
  const n = groups.reduce((s, g) => s + g.files.length, 0);
  const prompt = LISTEN_HEAD(n) + '\n\n' + groups.map((g, i) => `Group ${i + 1} "${g.id}". Intent: ${g.intent}\nFiles: ${g.files.map((f) => f + '.wav').join(', ')}`).join('\n\n');
  writeFileSync(join(KEYS, `${batch}.json`), JSON.stringify({ model, key, groups }, null, 1));
  console.log(`listening: ${n} files, ${model}…`);
  const t0 = Date.now(), { text, tools } = agy(dir, prompt, model);
  writeFileSync(join(KEYS, `${batch}.reply.txt`), text);
  console.log(`(${((Date.now() - t0) / 1000).toFixed(0)} s; tools used: ${JSON.stringify(tools)})`);
  if (Object.keys(tools).some((t) => t !== 'read_file' && t !== 'list_dir' && t !== 'view_file')) console.log('WARNING: the listener used tools other than reading files');
  // the trail
  const keyLines = Object.entries(key).map(([b, name]) => {
    const id = name.startsWith("DECOY") || name.includes("/") ? "" : name.replace(/-\d+$/, "");
    const c = id ? indexOf(id).find((x) => x.name === name) : null;
    return `| ${b} | ${name} | ${c ? c.prompt.replace(/\|/g, '/') : ''} |`;
  }).join('\n');
  appendFileSync(join(ART, 'review.md'), `\n\n## Batch ${batch} (${new Date().toISOString().slice(0, 16)}, ${model})\n\nSounds: ${ids.join(', ')}. Tools the listener used: ${JSON.stringify(tools)}.\n\n| blind | candidate | prompt |\n|---|---|---|\n${keyLines}\n\n### Gemini, in its own words\n\n${text.replace(/file:\/\/\/[^)]*\//g, '')}\n`);
  console.log(text);
}

// ---------------------------------------------------------------- cutting and packing
function cut(ids) {
  const m = man();
  for (const id of ids) {
    const s = m.sounds[id];
    if (s.compose) { composeOne(id, s); continue; }
    if (!s.use?.length) { console.log(`${id}: nothing chosen yet`); continue; }
    let takes = [];
    for (const u of s.use) {
      const spec = typeof u === 'string' ? { name: u } : u;
      let { x } = load(id, spec.name);
      x = dc(x);
      if (spec.from != null || spec.to != null) x = x.slice(Math.round((spec.from ?? 0) * SR), spec.to != null ? Math.round(spec.to * SR) : x.length);
      if (s.loop) { takes.push(loopify(x, spec.xfade ?? 0.6)); continue; }
      if (s.slice) {
        let t = slice(x, { ...s.slice, ...spec.slice });
        if (spec.pick) t = spec.pick.map((i) => t[i]).filter(Boolean);
        takes.push(...t);
      } else {
        let y = trim(x, spec.thrDb ?? s.thrDb ?? -45, 0);
        const max = Math.round((spec.maxS ?? s.maxS ?? 99) * SR);
        if (y.length > max) y = y.slice(0, max);
        fade(y, 0.0015, Math.max(0.015, (y.length / SR) * (spec.tail ?? s.tail ?? 0.3)));
        takes.push(y);
      }
    }
    // takes the listening dropped (1-based, in the order they are cut)
    if (s.drop) takes = takes.filter((_, i) => !s.drop.includes(i + 1));
    if (s.maxTakes) takes = takes.slice(0, s.maxTakes);
    // a gentle top cut where the mix check found a sound harsh (two one-pole low-passes at `lp` Hz)
    // (`lpN`: run it that many times over, for a steeper cut where a sound is nearly all top)
    for (let r = 0; s.lp && r < (s.lpN ?? 1); r++) takes = takes.map((y) => { const a = Math.exp(-2 * Math.PI * s.lp / SR); let p = 0, q = 0; return y.map((v) => (p = a * p + (1 - a) * v, q = a * q + (1 - a) * p)); });
    takes = takes.map((y) => level(y, s.rms ?? -18));
    const dir = join(CUT, id); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
    takes.forEach((y, i) => writeWav(join(dir, `${id}-${i + 1}.wav`), { sr: SR, ch: [y] }));
    console.log(`${id}: ${takes.length} takes, ${takes.map((y) => (y.length / SR).toFixed(2)).join(' ')} s`);
  }
}
/** A cut scene's cue, laid out to the picture: layers of chosen candidates, each a slice (from..to s) put at `at`, its
 *  level (db), fades in and out (s), an optional low-pass (lp Hz); cut dead at `long` with a 20 ms fade. */
function composeOne(id, s) {
  const c = s.compose, n = Math.round(c.long * SR), buf = new Float32Array(n);
  for (const L of c.layers) {
    const lid = L.src.replace(/-\d+$/, '');
    let { x } = load(lid, L.src);
    x = dc(x).slice(Math.round((L.from ?? 0) * SR), L.to != null ? Math.round(L.to * SR) : x.length);
    if (L.lp) { const a = Math.exp(-2 * Math.PI * L.lp / SR); let p = 0, q = 0; x = x.map((v) => (p = a * p + (1 - a) * v, q = a * q + (1 - a) * p)); }
    const pk = peakOf(x) || 1, g = undb(L.db ?? 0) / pk;
    const fi = Math.round((L.fin ?? 0.005) * SR), fo = Math.round((L.fout ?? 0.01) * SR), at = Math.round(L.at * SR);
    for (let i = 0; i < x.length && at + i < n; i++) {
      let e = g;
      if (i < fi) e *= Math.sin((i / fi) * Math.PI / 2) ** 2;
      if (i > x.length - fo) e *= Math.max(0, (x.length - i) / fo);
      buf[at + i] += x[i] * e;
    }
  }
  fade(buf, 0.002, 0.02);
  const y = level(buf, s.rms ?? -20);
  const dir = join(CUT, id); rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  writeWav(join(dir, `${id}-1.wav`), { sr: SR, ch: [y] });
  console.log(`${id}: composed, ${c.long} s`);
}
const GAP = 0.15;
/** where a file's first sample above 0.003 lies (any channel) */
const markOf = (ch) => { let i = 0; while (i < ch[0].length && !ch.some((c) => Math.abs(c[i]) >= 0.003)) i++; return i; };
/** One file per sound: its takes back to back with GAP seconds of silence between (a loop: its one take from the first
 *  sample). Offsets are seconds from the start of the file as written; `mark` is where its first sample above 0.003 lies,
 *  so the browser can find the file's start in what its decoder gives back (AAC priming), whatever that decoder does. */
function pack() {
  const m = man(), out = { note: 'written by tools/audio.mjs pack (tools/audio.json); offsets in seconds from the start of each file as written; `mark`: where its first sample above 0.003 lies; `gain`: dB per sound in the mix', gain: {}, sounds: {} };
  mkdirSync(PUB, { recursive: true });
  let total = 0;
  for (const [id, s] of Object.entries(m.sounds)) {
    out.gain[id] = s.gain ?? 0;
    const dir = join(CUT, id);
    if (!existsSync(dir)) continue;
    const files = readdirSync(dir).filter((f) => f.endsWith('.wav')).sort((a, b) => parseInt(a.split('-').pop()) - parseInt(b.split('-').pop()));
    if (!files.length) continue;
    const takes = files.map((f) => mono(readWav(join(dir, f)).ch));
    const g = Math.round(GAP * SR), lead = s.loop ? 0 : Math.round(0.05 * SR);
    const len = lead + takes.reduce((sum, t) => sum + t.length + (s.loop ? 0 : g), 0);
    const buf = new Float32Array(len), spans = [];
    let at = lead;
    for (const t of takes) { buf.set(t, at); spans.push([at, t.length]); at += t.length + (s.loop ? 0 : g); }
    const mark = markOf([buf]);
    const wav = join(TMP, `pack-${id}.wav`), file = `${id}.m4a`;
    writeWav(wav, { sr: SR, ch: [buf] });
    toM4a(wav, join(PUB, file), s.kbps ?? 48);
    const size = statSync(join(PUB, file)).size; total += size;
    out.sounds[id] = { file, mark: +(mark / SR).toFixed(5), takes: spans.map(([a, n]) => [+(a / SR).toFixed(5), +(n / SR).toFixed(5)]), ...(s.loop ? { loop: true } : {}) };
  }
  out.gain.music = m.music.gain ?? -16;
  if (existsSync(join(CUT, 'music.wav'))) {
    const mu = readWav(join(CUT, 'music.wav'));
    toM4a(join(CUT, 'music.wav'), join(PUB, 'music.m4a'), m.music.kbps ?? 128);
    out.music = { file: 'music.m4a', mark: +(markOf(mu.ch) / mu.sr).toFixed(5), loop: [0, +(mu.ch[0].length / mu.sr).toFixed(5)] };
    console.log(`music: ${(statSync(join(PUB, 'music.m4a')).size / 1024).toFixed(0)} KB`);
  }
  writeFileSync(join(PUB, 'sounds.json'), JSON.stringify(out, null, 1));
  console.log(`effects: ${Object.keys(out.sounds).length} files, ${(total / 1024).toFixed(0)} KB`);
}

// ---------------------------------------------------------------- music
async function musicDraw() {
  const m = man().music, ix = indexOf('music');
  const usd = Math.ceil(m.ms / 60000) * MUSIC_USD_PER_MIN;
  const todo = m.prompts.filter((p, i) => ix.filter((c) => c.prompt === p).length < m.prompts.slice(0, i + 1).filter((q) => q === p).length);
  console.log(`${todo.length} music takes, $${(usd * todo.length).toFixed(2)}; audio so far $${audioSpent().toFixed(3)}`);
  if (audioSpent() + usd * todo.length > CAP) throw new Error('that would pass the audio budget');
  for (const p of todo) {
    const n = ix.length + 1, name = `music-${n}`;
    const out = await falRun(MUSIC, { prompt: p, music_length_ms: m.ms, force_instrumental: true, output_format: 'mp3_48000_192' }, { usd, note: `audio ${name}` });
    await fetchTo(out.audio.url, join(RAW, 'music', `${name}.mp3`));
    ix.push({ name, file: `${name}.mp3`, prompt: p, ms: m.ms, when: new Date().toISOString() });
    saveIndex('music', ix);
    console.log(`  ${name}`);
  }
}
/** onset strength per 10 ms hop: positive change of a low-passed energy */
function onsets(x, hop) {
  const e = env(x, hop), o = new Float32Array(e.length);
  for (let i = 1; i < e.length; i++) o[i] = Math.max(0, Math.log(1e-4 + e[i]) - Math.log(1e-4 + e[i - 1]));
  return o;
}
function tempo(o, hopS) {
  let best = 0, bpm = 0;
  for (let b = 70; b <= 130; b += 0.05) {
    const lag = 60 / b / hopS; let s = 0;
    for (let i = 0; i < o.length - 4 * lag; i++) { const v = o[i]; s += v * (lin(o, i + lag) + 0.5 * lin(o, i + 2 * lag) + 0.5 * lin(o, i + 4 * lag)); }
    if (s > best) { best = s; bpm = b; }
  }
  return bpm;
}
const lin = (a, f) => { const i = Math.floor(f), t = f - i; return (a[i] ?? 0) * (1 - t) + (a[i + 1] ?? 0) * t; };
function musicLoop(file, aSec, bSec) {
  const { sr, ch } = decode(file, join(TMP, 'music.wav'), SR);
  const L = ch.map((c) => dc(c));
  const x = mono(L), hop = 441, hopS = hop / sr, o = onsets(x, hop);
  const bpm = tempo(o, hopS), beat = 60 / bpm, bar = 4 * beat;
  // where the beats fall: the phase that collects the most onset strength
  let bestP = 0, bestS = -1;
  for (let p = 0; p < beat; p += 0.005) { let s = 0; for (let t = p; t < x.length / sr; t += beat) s += lin(o, t / hopS); if (s > bestS) { bestS = s; bestP = p; } }
  const dur = x.length / sr;
  let A = aSec ?? bestP + Math.ceil((8 - bestP) / bar) * bar;            // a bar line about 8 s in (after any intro)
  let B = bSec ?? A + Math.floor((dur - 6 - A) / bar) * bar;            // whole bars, ending 6 s or more before the end
  // let B slide a few ms to where the music lines up best with what is at A (tempo drift)
  const W = Math.round(2 * sr), sA = Math.round(A * sr);
  let bestK = 0, bestC = -Infinity;
  for (let k = -Math.round(0.03 * sr); k <= Math.round(0.03 * sr); k += 4) {
    const sB = Math.round(B * sr) + k; let c = 0;
    for (let i = -W; i < 0; i += 2) c += x[sA + i] * x[sB + i];
    if (c > bestC) { bestC = c; bestK = k; }
  }
  B += bestK / sr;
  const a = Math.round(A * sr), b = Math.round(B * sr), n = b - a, X = Math.round(beat * 2 * sr);
  if (a < X) throw new Error('the loop starts too early to crossfade');
  const out = L.map((c) => {
    const y = c.slice(a, b);
    for (let i = n - X; i < n; i++) { const w = (i - (n - X)) / X; y[i] = (1 - w) * c[a + i] + w * c[a - (n - i)]; }
    return y;
  });
  // normalise: loudest second at -16 dBFS RMS, peak under -1
  const mm = mono(out), r = maxRms(mm, 1.0), p = Math.max(...out.map(peakOf));
  const g = Math.min(undb(-16) / r, undb(-1) / p);
  for (const c of out) for (let i = 0; i < c.length; i++) c[i] *= g;
  mkdirSync(CUT, { recursive: true });
  writeWav(join(CUT, 'music.wav'), { sr, ch: out });
  // the seam check: the last 8 s then the first 8 s, as it will play
  const S = Math.round(8 * sr), seam = out.map((c) => { const y = new Float32Array(2 * S); y.set(c.slice(c.length - S), 0); y.set(c.slice(0, S), S); return y; });
  mkdirSync(join(REVIEW, 'seam'), { recursive: true });
  writeWav(join(REVIEW, 'seam', 'seam.wav'), { sr, ch: seam });
  console.log(`tempo ${bpm.toFixed(2)} BPM, beat phase ${bestP.toFixed(3)} s; loop ${A.toFixed(3)}..${B.toFixed(3)} s (${((b - a) / sr).toFixed(2)} s, ${((b - a) / sr / bar).toFixed(2)} bars), drift fix ${(bestK / sr * 1000).toFixed(1)} ms; gain ${db(g).toFixed(1)} dB`);
}

// ---------------------------------------------------------------- the mix
/** The reverb the game once had on everything in the bay (a small Schroeder reverb, about 1.3 s): only for rendering how it sounded before (a scene's `bay: true`). */
function bay(x, sr, side) {
  const T60 = 1.3, y = new Float32Array(x.length), pre = Math.round(0.012 * sr);
  const combs = [35.3, 36.7, 33.8, 32.2].map((ms) => { const n = Math.round((ms + side * 0.53) * sr / 1000); return { b: new Float32Array(n), i: 0, g: Math.pow(10, -3 * n / sr / T60), lp: 0 }; });
  const aps = [5.1, 12.6].map((ms) => ({ b: new Float32Array(Math.round((ms + side * 0.3) * sr / 1000)), i: 0 }));
  for (let t = 0; t < x.length; t++) {
    const v = t >= pre ? x[t - pre] : 0;
    let s = 0;
    for (const c of combs) { const o = c.b[c.i]; c.lp = o * 0.6 + c.lp * 0.4; c.b[c.i] = v + c.lp * c.g; c.i = (c.i + 1) % c.b.length; s += o; }
    for (const a of aps) { const o = a.b[a.i], w = -s * 0.5 + o; a.b[a.i] = s + o * 0.5; a.i = (a.i + 1) % a.b.length; s = w; }
    y[t] = s * 0.25;
  }
  return y;
}
const DRY = new Set(['ui_move', 'ui_confirm', 'ui_back', 'ui_pause', 'score', 'gamepoint', 'win', 'loss', 'out', 'clock', 'charge', 'release', 'perfect', 'cine_intro', 'cine_challenge', 'cine_whoosh', 'room']);
/** Decode a shipped file and cut its takes back out, as the game will. */
function shipped(id) {
  const meta = JSON.parse(readFileSync(join(PUB, 'sounds.json'), 'utf8'));
  if (id === 'music') {
    const mu = meta.music, { ch } = decode(join(PUB, mu.file), join(TMP, 'dec-music.wav'), SR);
    const o = markOf(ch) - Math.round(mu.mark * SR), n = Math.round(mu.loop[1] * SR);
    return ch.map((c) => c.slice(o, o + n));
  }
  const s = meta.sounds[id], { ch } = decode(join(PUB, s.file), join(TMP, `dec-${id}.wav`), SR), x = ch[0];
  const o = markOf(ch) - Math.round(s.mark * SR);
  return s.takes.map(([a, d]) => x.slice(o + Math.round(a * SR), o + Math.round((a + d) * SR)));
}
/** the music slider's default and the setting its gain is written for (as src/core/sound.ts and src/ui/state.ts) */
const MUSIC_SLIDER = 0.8, MUSIC_REF = 0.7;
function mix() {
  const mixDef = JSON.parse(readFileSync(join(ROOT, 'tools', 'audio-mix.json'), 'utf8'));
  const gains = JSON.parse(readFileSync(join(PUB, 'sounds.json'), 'utf8')).gain ?? mixDef.gain;
  // (an id with '@', as 'chain@old', is a kept earlier version: its cut takes from art/audio/old/<id>/, for a before-and-after)
  const older = (id) => { const d = join(ART, 'old', id.split('@')[0]); return readdirSync(d).filter((f) => f.endsWith('.wav')).sort().map((f) => mono(readWav(join(d, f)).ch)); };
  const cache = {}, take = (id, i) => { cache[id] ??= id.includes('@') ? older(id) : shipped(id); const t = cache[id]; return t[((i % t.length) + t.length) % t.length]; };
  const dir = join(REVIEW, 'mix'); mkdirSync(dir, { recursive: true });
  for (const [name, sc] of Object.entries(mixDef.scenes)) {
    // as src/core/sound.ts plays them: effects through the effects bus (x0.55), each sound at its gain, hits by `k`
    // (0.2 + 0.8 k^2, and a low-pass opening with k), a little level and pitch wander, never the same take twice running;
    // the music under it all at its gain, low-passed and lower on the title, ducked under the big moments
    const n = Math.round(sc.long * SR), L = new Float32Array(n), R = new Float32Array(n);
    const ducks = sc.events.filter((e) => e.duck).map((e) => [e.t, ...e.duck]);
    const mu = (cache.music ??= shipped('music')), fxG = 0.55, muG = sc.alone ? 0 : undb(gains.music ?? -16) * (MUSIC_SLIDER / MUSIC_REF) ** 2;   // (sc.alone: no music, no room)
    let mt = sc.title ? 1 : 0, ml = 0, mr = 0;
    for (let i = 0; i < n; i++) {
      const t = i / SR; let d = 0;
      for (const [a, db, hold, back] of ducks) if (t >= a) d = Math.min(d, t < a + hold ? db : t < a + hold + back ? db * (1 - (t - a - hold) / back) : 0);
      // (the title's shape: a low-pass at 1100 Hz and 4 dB down, opening over 2.5 s at sc.title)
      if (sc.title && t >= sc.title) mt = Math.max(0, mt - 1 / (2.5 * SR));
      // (sc.shape: a held treatment instead, [Hz, dB], as free play's [2600, -2.5])
      const hz = sc.shape ? sc.shape[0] : 16000 * Math.pow(1100 / 16000, mt), a = Math.exp(-2 * Math.PI * hz / SR), g = muG * undb(d - 4 * mt + (sc.shape ? sc.shape[1] : 0));
      ml = a * ml + (1 - a) * mu[0][i % mu[0].length]; mr = a * mr + (1 - a) * (mu[1] ?? mu[0])[i % mu[0].length];
      L[i] += ml * g; R[i] += mr * g;
    }
    // (a room bed only where a scene names one: the game has none now)
    if (sc.room && !sc.alone) { const room = take(sc.room, 0), rG = fxG * undb(sc.gains?.[sc.room] ?? -6); for (let i = 0; i < n; i++) { const v = room[i % room.length] * rG; L[i] += v; R[i] += v; } }
    const last = {}, W = new Float32Array(n);
    for (const ev of sc.events) {
      // a sub swell, as sound.ts's low(): a sine falling from..to Hz over `long` s, `loud` linear into the effects bus (dry)
      if (ev.sub) {
        const [f0, f1, long, loud, rise = 0.006] = ev.sub, at = Math.round(ev.t * SR), m = Math.round(long * SR);
        let ph = 0;
        for (let j = 0; j < m && at + j < n; j++) { const u = j / m, hz = f0 * Math.pow(f1 / f0, u), e = j / SR < rise ? j / SR / rise : Math.exp(Math.log(0.0001 / 1) * u); ph += 2 * Math.PI * hz / SR; const v = Math.sin(ph) * loud * e * fxG; L[at + j] += v; R[at + j] += v; }
        continue;
      }
      if (!ev.id) continue;
      const count = cache[ev.id]?.length ?? (take(ev.id, 0), cache[ev.id].length);
      let i = ev.take ?? Math.floor(Math.random() * count);
      if (ev.take == null && count > 1 && i === last[ev.id]) i = (i + 1) % count;
      last[ev.id] = i;
      const y = take(ev.id, i), k = ev.k;
      const g = fxG * undb((sc.gains?.[ev.id] ?? gains[ev.id] ?? gains[ev.id.split('@')[0]] ?? 0) + (Math.random() * 2 - 1) * (ev.wobble ?? 1)) * (ev.gain ?? 1) * (k != null ? 0.2 + 0.8 * k * k : 1);
      const rate = Math.pow(2, ((Math.random() * 2 - 1) * (ev.vary ?? 0.4) + (ev.semis ?? 0)) / 12);
      const pan = ev.pan ?? 0, gl = Math.cos((pan + 1) * Math.PI / 4), gr = Math.sin((pan + 1) * Math.PI / 4);
      const at = Math.round(ev.t * SR), len = Math.min(Math.floor(y.length / rate), ev.max ? Math.round(ev.max * SR) : Infinity);
      const a = k != null ? Math.exp(-2 * Math.PI * Math.min(20000, 1500 + 18000 * k * k) / SR) : 0;
      let s = 0;
      for (let j = 0; j < len && at + j < n; j++) {
        s = a * s + (1 - a) * lin(y, j * rate);
        const v = s * g * (j > len - 400 ? (len - j) / 400 : 1);
        L[at + j] += v * gl * 1.414; R[at + j] += v * gr * 1.414;
        if (!DRY.has(ev.id)) W[at + j] += v;
      }
    }
    // the bay's reverb, 9 dB under the dry sound, as the game's convolver (the same algorithm)
    for (const [side, C] of sc.bay ? [[0, L], [1, R]] : []) { const w = bay(W, SR, side); for (let i = 0; i < n; i++) C[i] += w[i] * undb(-9); }
    // the master limiter, as the game's: above -6 dBFS at 20:1, fast attack, 0.15 s release
    let gr = 1; const thr = undb(-6), rel = Math.exp(-1 / (0.15 * SR)), look = 64;
    const OL = new Float32Array(n), OR = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      let pk = 0; for (let j = i; j < Math.min(n, i + look); j += 4) pk = Math.max(pk, Math.abs(L[j]), Math.abs(R[j]));
      const want = pk > thr ? thr * Math.pow(pk / thr, 1 / 20) / pk : 1;
      gr = want < gr ? want : 1 - (1 - gr) * rel;
      OL[i] = L[i] * gr; OR[i] = R[i] * gr;
    }
    writeWav(join(dir, `${name}.wav`), { sr: SR, ch: [OL, OR] });
    console.log(`${name}: ${sc.long} s, peak ${db(Math.max(peakOf(L), peakOf(R))).toFixed(1)} dBFS before the limiter`);
  }
}

// ---------------------------------------------------------------- main
const [cmd, ...args] = process.argv.slice(2);
const flag = (f) => { const i = args.indexOf(f); if (i < 0) return undefined; const v = args[i + 1]; args.splice(i, 2); return v; };
const all = () => Object.keys(man().sounds);
mkdirSync(TMP, { recursive: true });
if (cmd === 'cost') {
  const j = pending(all()), c = j.reduce((s, x) => s + x.dur * SFX_USD_PER_S, 0);
  console.log(`${j.length} effect candidates to draw, $${c.toFixed(3)}; music $${(Math.ceil(man().music.ms / 60000) * MUSIC_USD_PER_MIN).toFixed(2)} a take; audio spent $${audioSpent().toFixed(3)} (ledger $${spent().toFixed(2)})`);
} else if (cmd === 'draw') await draw(args[0] === 'all' ? all() : args);
else if (cmd === 'listen') {
  const decoy = flag('--decoy'), model = flag('--model'), cands = flag('--cands')?.split(',');
  const takes = args.includes("--takes"); if (takes) args.splice(args.indexOf("--takes"), 1);
  const [batch, ...ids] = args; listen(batch, ids, { decoy, model: model ?? "gemini-4-neon-high", cands, takes });
} else if (cmd === 'cut') cut(args.length ? args : all());
else if (cmd === 'pack') pack();
else if (cmd === 'music-draw') await musicDraw();
else if (cmd === 'music-loop') musicLoop(args[0], args[1] != null ? +args[1] : undefined, args[2] != null ? +args[2] : undefined);
else if (cmd === 'mix') mix();
else console.log(readFileSync(new URL(import.meta.url), 'utf8').split('\n').slice(0, 18).join('\n'));
