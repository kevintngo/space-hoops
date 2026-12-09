const ask = import.meta.env.DEV && typeof location !== 'undefined' ? new URLSearchParams(location.search).get('lite') : null;

export const HAND = typeof matchMedia === 'function' && matchMedia('(hover: none) and (pointer: coarse)').matches;
export const LITE = ask === null ? HAND : ask !== '0';
