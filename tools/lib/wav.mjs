// Plain PCM in and out, for tools/audio.mjs: read a WAV (16-bit, 24-bit or float) into Float32Array channels, write one
// back, and convert anything macOS can decode (mp3, m4a) through afconvert. No ffmpeg on this machine, so this is the
// whole audio toolchain: decode -> edit samples in JS -> encode with afconvert.
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/** Read a RIFF WAV file. Returns { sr, ch: Float32Array[] }. */
export function readWav(file) {
  const b = readFileSync(file);
  if (b.toString('ascii', 0, 4) !== 'RIFF' || b.toString('ascii', 8, 12) !== 'WAVE') throw new Error(`${file}: not a WAV`);
  let p = 12, fmt = null, data = null;
  while (p + 8 <= b.length) {
    const id = b.toString('ascii', p, p + 4), size = b.readUInt32LE(p + 4), body = p + 8;
    if (id === 'fmt ') fmt = { tag: b.readUInt16LE(body), n: b.readUInt16LE(body + 2), sr: b.readUInt32LE(body + 4), bits: b.readUInt16LE(body + 14) };
    if (id === 'data') data = { at: body, size: Math.min(size, b.length - body) };
    p = body + size + (size & 1);
  }
  if (!fmt || !data) throw new Error(`${file}: no fmt or data chunk`);
  if (fmt.tag === 0xfffe) fmt.tag = fmt.bits === 32 ? 3 : 1;   // extensible: assume float for 32 bit (afconvert's LEF32), PCM otherwise
  const bytes = fmt.bits / 8, frames = Math.floor(data.size / (bytes * fmt.n));
  const ch = Array.from({ length: fmt.n }, () => new Float32Array(frames));
  for (let i = 0; i < frames; i++) for (let c = 0; c < fmt.n; c++) {
    const o = data.at + (i * fmt.n + c) * bytes;
    let v;
    if (fmt.tag === 3) v = bytes === 4 ? b.readFloatLE(o) : b.readDoubleLE(o);
    else if (bytes === 2) v = b.readInt16LE(o) / 32768;
    else if (bytes === 3) v = (b.readIntLE(o, 3)) / 8388608;
    else if (bytes === 4) v = b.readInt32LE(o) / 2147483648;
    else v = (b.readUInt8(o) - 128) / 128;
    ch[c][i] = v;
  }
  return { sr: fmt.sr, ch };
}

/** Write 16-bit PCM WAV (dithered lightly). */
export function writeWav(file, { sr, ch }) {
  const n = ch.length, frames = ch[0].length, size = frames * n * 2;
  const b = Buffer.alloc(44 + size);
  b.write('RIFF', 0); b.writeUInt32LE(36 + size, 4); b.write('WAVE', 8);
  b.write('fmt ', 12); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(n, 22); b.writeUInt32LE(sr, 24);
  b.writeUInt32LE(sr * n * 2, 28); b.writeUInt16LE(n * 2, 32); b.writeUInt16LE(16, 34);
  b.write('data', 36); b.writeUInt32LE(size, 40);
  let o = 44;
  for (let i = 0; i < frames; i++) for (let c = 0; c < n; c++) {
    const d = (Math.random() - Math.random()) / 65536;
    const v = Math.max(-1, Math.min(1, ch[c][i] + d));
    b.writeInt16LE(Math.round(v * 32767), o); o += 2;
  }
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, b);
}

/** Decode any file afconvert understands to a float WAV at `sr` and read it. */
export function decode(file, tmp, sr = 44100) {
  mkdirSync(dirname(tmp), { recursive: true });
  execFileSync('afconvert', ['-f', 'WAVE', '-d', `LEF32@${sr}`, file, tmp]);
  return readWav(tmp);
}

/** Encode a WAV to AAC in an .m4a (Safari and every other browser play it). `kbps` per file (mono or stereo). */
export function toM4a(wav, out, kbps = 64) {
  mkdirSync(dirname(out), { recursive: true });
  execFileSync('afconvert', ['-f', 'm4af', '-d', 'aac', '-b', String(kbps * 1000), '-q', '127', '-s', '0', wav, out]);
}
