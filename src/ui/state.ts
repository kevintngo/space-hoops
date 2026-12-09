// What the player has chosen, kept between visits (localStorage), and what the screens are doing now. Anything in the
// game may read it: `UI.calm` is the one for effects (no flashes or shakes worth the name when it is true), `UI.paused`
// is whether the clock should stand still.
const KEY = 'sundown-hoops.ui';

export interface Prefs {
  /** sound, 0..1, and whether it is off altogether */
  volume: number; mute: boolean;
  /** the music's and the effects' own levels, 0..1, under the volume (music 0.8: its default) */
  music: number; fx: number;
  /** the key caps that say what can be done now */
  hints: boolean;
  /** reduced motion; null: as the system asks (prefers-reduced-motion) */
  calm: boolean | null;
  /** larger text everywhere the UI writes */
  big: boolean;
  /** how many times each hinted thing has been done (a hint goes once it has been used enough) */
  used: Record<string, number>;
  /** which shape these were saved in (2: the ground ring and its setting are gone) */
  v: number;
}

const BASE: Prefs = { volume: 0.8, mute: false, music: 0.8, fx: 1, hints: true, calm: null, big: false, used: {}, v: 2 };
const media = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;

function load(): Prefs {
  try {
    const got = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<Prefs>;
    // (saved when there was a ground ring: its setting goes)
    delete (got as Record<string, unknown>).ring; got.v = 2;
    return { ...BASE, ...got, used: { ...(got.used ?? {}) } };
  } catch { return { ...BASE, used: {} }; }
}

const heard: Array<() => void> = [];

export const UI = {
  prefs: load(),
  /** the game has been started from the title (and the browser has let sound begin) */
  started: false,
  /** a menu is up: the game does not move */
  paused: false,
  /** played with fingers: the touch controls are up, and the key hints are not */
  touch: false,
  /** Reduced motion: what the player asked for, or else what the system asks for. */
  get calm(): boolean { return this.prefs.calm ?? !!media?.matches; },

  /** Change a preference, keep it, and tell whoever listens. */
  set<K extends keyof Prefs>(k: K, v: Prefs[K]): void { this.prefs[k] = v; this.save(); for (const f of heard) f(); },
  save(): void { try { localStorage.setItem(KEY, JSON.stringify(this.prefs)); } catch { /* private mode: kept for this visit only */ } },
  /** Be told whenever a preference changes (and once now). */
  hear(f: () => void): void { heard.push(f); f(); },
};
media?.addEventListener('change', () => { for (const f of heard) f(); });
