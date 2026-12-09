// Recorded movement for every body in the game: the clips in art/mocap (FBX, a skeleton with no skin, downloaded from
// Mixamo) are carried over by tools/blender/clip.py into one file the game reads, public/assets/cast/clips.json.
// Nothing here is paid for, and it can be run again whenever a clip is added.
//
//   node tools/mocap.mjs
//
// To add a clip: download it from mixamo.com as "FBX Binary, Without Skin, 30 frames a second" (tick "In Place" if it
// has one), put it in art/mocap, and name it below with its kind (see clip.py: loop, gait, beat or once).
import { execFileSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const BLENDER = process.env.BLENDER || '/Applications/Blender.app/Contents/MacOS/Blender';
const CLIPS = [
  ['idle', 'loop'],          // Breathing Idle
  ['jog', 'gait'],           // Jog Forward
  ['sprint', 'gait'],        // Sprint
  ['back', 'gait'],          // Jog Backward
  ['strafe-left', 'gait'],   // Jog Strafe Left
  ['strafe-right', 'gait'],  // Jog Strafe Right
  ['dribble', 'beat'],       // Dribble (a basketball, in the right hand)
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
