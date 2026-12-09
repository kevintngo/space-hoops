// A small client for fal.ai: queue a job, wait for it, fetch what it made. Every paid call is noted in art/spend.jsonl.
// The key comes from FAL_KEY or FAL_API_KEY, or from a .env file in this folder or the one above. It is never printed.
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { basename, dirname, extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const LEDGER = join(ROOT, 'art', 'spend.jsonl');
/** Stop if the ledger says this much has been spent (dollars): a guard against a loop, not a budget. */
const LIMIT = 60;

function key() {
  const env = process.env.FAL_KEY || process.env.FAL_API_KEY;
  if (env) return env;
  for (const file of [join(ROOT, '.env'), join(ROOT, '..', '.env')]) {
    if (!existsSync(file)) continue;
    for (const line of readFileSync(file, 'utf8').split('\n')) {
      const m = /^\s*FAL(?:_API)?_KEY\s*=\s*(.+?)\s*$/.exec(line);
      if (m) return m[1].replace(/^["']|["']$/g, '');
    }
  }
  throw new Error('no fal key: set FAL_KEY, or put FAL_API_KEY in a .env file');
}

async function api(url, options = {}) {
  const res = await fetch(url, { ...options, headers: { Authorization: `Key ${key()}`, 'Content-Type': 'application/json', ...options.headers } });
  const text = await res.text();
  if (!res.ok) throw new Error(`fal answered ${res.status}: ${text.slice(0, 400)}`);
  return JSON.parse(text);
}

export function spent() {
  if (!existsSync(LEDGER)) return 0;
  let sum = 0;
  for (const line of readFileSync(LEDGER, 'utf8').split('\n')) {
    if (!line) continue;
    const row = JSON.parse(line);
    sum += row.usd ?? row.est_usd ?? 0;
  }
  return sum;
}

/** Run one job on fal and return its result. `usd` is what it is expected to cost, for the ledger. */
export async function falRun(endpoint, input, { usd = 0, note = '' } = {}) {
  if (spent() + usd > LIMIT) throw new Error(`the ledger is at $${spent().toFixed(2)}; the guard is $${LIMIT}`);
  const job = await api(`https://queue.fal.run/${endpoint}`, { method: 'POST', body: JSON.stringify(input) });
  mkdirSync(dirname(LEDGER), { recursive: true });
  appendFileSync(LEDGER, JSON.stringify({ when: new Date().toISOString(), endpoint, usd, note, id: job.request_id }) + '\n');
  const began = Date.now();
  for (;;) {
    await new Promise((r) => setTimeout(r, 2500));
    if (Date.now() - began > 30 * 60 * 1000) throw new Error(`${endpoint} did not finish in half an hour (${job.request_id})`);
    let state;
    try { state = await api(job.status_url); } catch { continue; }
    if (state.status === 'COMPLETED') break;
    if (state.status !== 'IN_QUEUE' && state.status !== 'IN_PROGRESS') throw new Error(`${endpoint} failed: ${JSON.stringify(state).slice(0, 300)}`);
  }
  console.log(`${endpoint}: ${((Date.now() - began) / 1000).toFixed(0)} s${note ? ' (' + note + ')' : ''}`);
  return api(job.response_url);
}

const MIME = { '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.glb': 'model/gltf-binary' };
/** Put a local file where fal can read it; returns its address. */
export async function falUpload(file) {
  const type = MIME[extname(file).toLowerCase()] ?? 'application/octet-stream';
  const slot = await api('https://rest.alpha.fal.ai/storage/upload/initiate', { method: 'POST', body: JSON.stringify({ file_name: basename(file), content_type: type }) });
  const res = await fetch(slot.upload_url, { method: 'PUT', headers: { 'Content-Type': type }, body: await readFile(file) });
  if (!res.ok) throw new Error(`upload failed (${res.status})`);
  return slot.file_url;
}

/** Save what is at `url` to `file`. */
export async function fetchTo(url, file) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`could not fetch the result (${res.status})`);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, Buffer.from(await res.arrayBuffer()));
}

/** Draw a picture from words with GPT Image 2.6 Sunburst, or from words and pictures (`refs`: their addresses). Returns its address. */
export async function falImage(prompt, file, { refs = [], size = 'square_hd', note = '' } = {}) {
  const endpoint = `openai/gpt-image-2.6/sunburst/${refs.length ? 'edit' : 'text-to-image'}`;
  const out = await falRun(endpoint, { prompt, image_size: size, quality: 'high', output_format: 'png', num_images: 1, ...(refs.length ? { image_urls: refs } : {}) }, { usd: 0.25, note });
  await fetchTo(out.images[0].url, file);
  return out.images[0].url;
}

/** Draw a picture with Nano Banana 3, from words alone or from words and pictures (`refs`: their addresses). Returns its address. */
export async function falBanana(prompt, file, { refs = [], aspect = '16:9', note = '' } = {}) {
  const endpoint = `google/nano-banana-3${refs.length ? '/edit' : ''}`;
  const out = await falRun(endpoint, { prompt, resolution: '2K', aspect_ratio: aspect, output_format: 'png', thinking_level: 'high', ...(refs.length ? { image_urls: refs } : {}) }, { usd: 0.2, note });
  await fetchTo(out.images[0].url, file);
  return out.images[0].url;
}
