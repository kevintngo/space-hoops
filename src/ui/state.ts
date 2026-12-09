const KEY = 'sundown-hoops.ui';

export interface Prefs {
  volume: number; mute: boolean;
  music: number; fx: number;
  hints: boolean;
  calm: boolean | null;
  big: boolean;
  used: Record<string, number>;
  v: number;
}

const BASE: Prefs = { volume: 0.8, mute: false, music: 0.8, fx: 1, hints: true, calm: null, big: false, used: {}, v: 2 };
const media = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

function load(): Prefs {
  try {
    const got = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>;
    delete (got as Record<string, unknown>).ring; got.v = 2;
    return { ...BASE, ...got, used: { ...(got.used ?? {}) } };
  } catch { return { ...BASE, used: {} }; }
}

const heard: Array<() => void> = [];

export const UI = {
  prefs: load(),
  started: false,
  paused: false,
  touch: false,
  get calm(): boolean { return this.prefs.calm ?? !!media?.matches; },

  set<K extends keyof Prefs>(k: K, v: Prefs[K]): void { this.prefs[k] = v; this.save(); for (const f of heard) f(); },
  save(): void { try { localStorage.setItem(KEY, JSON.stringify(this.prefs)); } catch {  } },
  hear(f: () => void): void { heard.push(f); f(); },
};
media?.addEventListener('change', () => { for (const f of heard) f(); });
