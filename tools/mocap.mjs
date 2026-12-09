import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BLENDER = process.env.BLENDER || '/Applications/Blender.app/Contents/MacOS/Blender';
const CLIPS = [
  ['idle', 'loop'],
  ['jog', 'gait'],
  ['sprint', 'gait'],
  ['back', 'gait'],
  ['strafe-left', 'gait'],
  ['strafe-right', 'gait'],
  ['dribble', 'beat'],
];

const jobs = [];
for (const [name, kind] of CLIPS) {
  const file = join(ROOT, 'art', 'mocap', `${name}.fbx`);
  if (!existsSync(file)) { console.error(`missing art/mocap/${name}.fbx`); process.exit(1); }
  jobs.push(name, kind, file);
}
const out = join(ROOT, 'public', 'assets', 'cast', 'clips.json');
await mkdir(dirname(out), { recursive: true });
const log = execFileSync(BLENDER, ['-b', '--factory-startup', '--python', join(ROOT, 'tools', 'blender', 'clip.py'), '--', out, ...jobs], { cwd: ROOT, encoding: 'utf8', maxBuffer: 1 << 26 });
console.log(log.split('\n').filter((l) => l.startsWith('[clip]')).join('\n'));
