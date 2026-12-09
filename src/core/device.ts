// What the game finds itself running on. A phone or a tablet (no hover, a finger for a pointer) is given its own
// controls (ui/touch.ts) and a smaller picture.
//   ?lite=1 asks for the lighter picture anywhere, ?lite=0 refuses it on a phone.
const ask = typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('lite');

/** held in the hand: no hover, a finger for a pointer */
export const HAND = typeof matchMedia === 'function' && matchMedia('(hover: none) and (pointer: coarse)').matches;
/** the lighter picture */
export const LITE = ask === null ? HAND : ask !== '0';
