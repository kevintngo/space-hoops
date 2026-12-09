import {
  LinearFilter, LinearMipmapLinearFilter, MeshStandardMaterial, RepeatWrapping, SRGBColorSpace, TextureLoader, type Material, type Texture, type WebGLProgramParametersWithUniforms,
} from 'three';
import { renderer } from './post';

const loader = new TextureLoader();
const loading = new Map<string, Promise<Texture>>();
export const Loads = { asked: 0, got: 0 };

export function picture(url: string, colour: boolean, repeats = true): Promise<Texture> {
  let p = loading.get(url);
  if (!p) {
    Loads.asked++;
    p = loader.loadAsync(url).then((t) => {
      Loads.got++;
      if (colour) t.colorSpace = SRGBColorSpace;
      if (repeats) t.wrapS = t.wrapT = RepeatWrapping;
      t.minFilter = LinearMipmapLinearFilter; t.magFilter = LinearFilter;
      t.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
      return t;
    });
    loading.set(url, p);
  }
  return p;
}

export interface Tile { c: Texture; n: Texture; orm: Texture }
const tiles = new Map<string, Tile>();
export async function fetchTile(name: string): Promise<Tile> {
  const [c, n, orm] = await Promise.all([picture(`assets/tex/${name}_c.webp`, true), picture(`assets/tex/${name}_n.webp`, false), picture(`assets/tex/${name}_orm.webp`, false)]);
  const t = { c, n, orm };
  tiles.set(name, t);
  return t;
}
function tile(name: string): Tile {
  const t = tiles.get(name);
  if (!t) throw new Error(`surface not fetched: ${name}`);
  return t;
}

function sized(t: Texture, size: number): Texture {
  const o = t.clone();
  o.repeat.set(1 / size, 1 / size);
  o.needsUpdate = true;
  return o;
}

export interface Look { tint?: number; rough?: number; metal?: number; bump?: number; sky?: number }
export function surface(name: string, size: number, look: Look = {}): MeshStandardMaterial {
  const t = tile(name), orm = sized(t.orm, size);
  const m = new MeshStandardMaterial({ map: sized(t.c, size), normalMap: sized(t.n, size), roughnessMap: orm, metalnessMap: orm, aoMap: orm, roughness: look.rough ?? 1, metalness: look.metal ?? 1 });
  if (look.tint !== undefined) m.color.set(look.tint);
  m.normalScale.setScalar(look.bump ?? 1);
  m.envMapIntensity = look.sky ?? 1;
  m.name = name;
  return m;
}

export type Shader = WebGLProgramParametersWithUniforms;
export function rework(mat: Material, key: string, fn: (s: Shader) => void): void {
  mat.onBeforeCompile = fn;
  mat.customProgramCacheKey = () => key;
  mat.needsUpdate = true;
}
function find(src: string, mark: string): void { if (!src.includes(mark)) throw new Error(`the shader has no ${mark}`); }
export const after = (src: string, mark: string, code: string): string => { find(src, mark); return src.replace(mark, `${mark}\n${code}`); };
export const head = (src: string, code: string): string => after(src, '#include <common>', code);

export function world(s: Shader): void {
  s.vertexShader = head(s.vertexShader, 'varying vec3 vWp; varying vec3 vWn;');
  s.vertexShader = after(s.vertexShader, '#include <beginnormal_vertex>', 'vWn = normalize(mat3(modelMatrix)*objectNormal);');
  s.vertexShader = after(s.vertexShader, '#include <project_vertex>', 'vWp = (modelMatrix*vec4(transformed, 1.)).xyz;');
  s.fragmentShader = head(s.fragmentShader, 'varying vec3 vWp; varying vec3 vWn;');
}

export const NOISE =  `
float hash1(vec2 p){ vec3 q = fract(vec3(p.xyx)*0.1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y)*q.z); }
float hash3(vec3 p){ p = fract(p*0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y)*p.z); }
float noise2(vec2 p){ vec2 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f);
  return mix(mix(hash1(i), hash1(i + vec2(1., 0.)), f.x), mix(hash1(i + vec2(0., 1.)), hash1(i + vec2(1., 1.)), f.x), f.y); }
float noise3(vec3 p){ vec3 i = floor(p), f = fract(p); f = f*f*(3. - 2.*f);
  return mix(mix(mix(hash3(i), hash3(i + vec3(1., 0., 0.)), f.x), mix(hash3(i + vec3(0., 1., 0.)), hash3(i + vec3(1., 1., 0.)), f.x), f.y),
             mix(mix(hash3(i + vec3(0., 0., 1.)), hash3(i + vec3(1., 0., 1.)), f.x), mix(hash3(i + vec3(0., 1., 1.)), hash3(i + vec3(1., 1., 1.)), f.x), f.y), f.z); }
float clouds2(vec2 p){ float s = 0., a = 0.5; for (int i = 0; i < 5; i++) { s += a*noise2(p); p = p*2.03 + 17.1; a *= 0.5; } return s; }
`;
