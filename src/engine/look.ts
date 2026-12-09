// The finishing pass: what a lighting and finishing artist adds over the top of a picture that already works. Each piece
// has a switch here (hoops.Look.<name> = false turns it off, live, to compare or to be rid of it), and each piece's own
// numbers sit beside it. Nothing here draws: post.ts, the effects, the eye and the level read it.
//
//   bloom    the glow is taken only from what is brighter than white (emitters, hot glints), and added, so the picture
//            keeps its blacks; before, a tenth of a blurred copy of the whole picture was laid over all of it (a veil)
//   recede   the hall outside the pen (beyond the rails, above the gallery) a step darker, less coloured and a touch cool,
//            so the court and the two players are the brightest, most coloured things; the stars and what is outside the
//            window are left alone
//   focus    the light falls off a little away from the play (both players and the ball), wherever it is on the screen
//   sharp    a light sharpening of the finished picture, only in proportion to the local contrast (no halos)
//   rim      the players' rim light from behind (the star's side) stronger, and their fill a little brighter, so they
//            stand off the hall
//   contact  a soft shade on the deck under each player and each ball, which shrinks and darkens as they come down to it
//   frame    the eye shifts and rises a little when the rival stands hidden right behind the hero, so both are seen
//   push     a dunk's jolt narrows the lens a little (a push in) rather than widening it
//
// The second pass (what an audience notices):
//   life     the hall's small motions: indicator lights blinking each on its own rhythm, the grow lights breathing
//            slowly, lit panels with the odd stutter, the crane's hook and the drones moving a little more
//   score    the wall scoreboard: the real score, a short brightening when a number changes (no blinking); in free play
//            and on the title, dashes with a slow sweep instead of 0 : 0
//   motes    the dust in the air also catches the star's shaft through the window (not only the work-lights)
//   hoop     the hoop is the hero object: more of the marquee's warm light on the board, the rim and the net; the bulbs
//            steady at rest, and a clean chase along them when a basket drops (no strobe)
//   streak   a short soft smear behind a ball that is flying fast (shots, passes), per ball; nothing at dribble speed
//   halos    the soft rounds of light about the work-lights smaller and dimmer (they were white blobs in side views)
//   grade    a slightly deeper toe on the film curve and a gentler shoulder, with the warm-light / cool-shade split a
//            touch stronger
//   shine    the hall's metals (rails, brass, chrome, the board's frame) mirror the hall's own picture, taken once when
//            the level is up (before, the probe was never taken and they mirrored the starry sky: near black)
//
// Reduced motion (the UI's `calm`): life, the score's brightening, the hoop's chase and the streak are all left out.
import { Vector3 } from 'three';

export const Look = {
  bloom: true,
  recede: true,
  focus: true,
  sharp: true,
  rim: true,
  contact: true,
  frame: true,
  push: true,
  life: true,
  score: true,
  motes: true,
  hoop: true,
  streak: true,
  halos: true,
  /** (off: tried, and it did not convince at thumbnail size; kept to try again) */
  grade: false,
  shine: true,

  /** the bloom's threshold (scene light, before exposure) and the width of its soft knee; how much of it is added */
  bloomAt: 1.1, bloomKnee: 0.6, bloomGain: 0.2,
  /** how much the hall outside the pen steps back (0..1), and over how many metres beyond its edge it comes to that */
  recedeBy: 0.8, recedeFall: 1.2,
  /** how much darker the picture is away from the play, at most */
  focusBy: 0.16,
  /** how much the picture is sharpened */
  sharpBy: 0.32,
  /** how much the hall moves (0..1: 1 as designed) */
  lifeBy: 1,
  /** how bright the star's shaft makes the dust (0..2) */
  motesBy: 1,
  /** the light the marquee throws on the rim, the net and the board: strength and reach (m) */
  hoopLight: 4.2, hoopReach: 4.5,
  /** how long a ball's smear is, in seconds of its flight (its length is its speed times this), from what speed it
   *  begins and by what speed it is at its fullest (m/s), and how strong it is at most (0..1) */
  streakFor: 0.045, streakFrom: 7.5, streakFull: 11, streakBy: 0.55,
  /** the work-lights' halos: size and strength against what they were */
  halosSize: 0.75, halosBy: 0.45,
  /** the film curve's toe (its power: 1.33 as it was) and the length of its straight middle (0.4 as it was: shorter
   *  starts the shoulder sooner and rolls it off more gently); how much the shade is cooled and the light warmed
   *  (0.55 and 0.5 as they were) */
  toe: 1.45, middle: 0.34, cool: 0.65, warm: 0.55,
  /** how much the hall's metals mirror the hall, against what their material says */
  shineBy: 1,

  /** the pen (world): what the hall steps back from; and from what z on (toward the window) it is the outside, left alone.
   *  Set by the effects each frame from the court's measures. */
  lo: new Vector3(-8.9, -1, -3), hi: new Vector3(8.9, 4.6, 15.6), outZ: -8.3,
  /** where the play is (world), for the focus: set by the effects each frame */
  at: new Vector3(0, 1, 6), atOn: false,
  /** any ball beside the game's own (a second ball in free play): each gets its own shade on the deck and its own
   *  smear. Whoever makes one pushes { pos, r, held } here and takes it out again; `held` true: in a hand */
  balls: [] as { pos: Vector3; r: number; held: boolean }[],
};

const reduced = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
/** Reduced motion: the UI's own setting when there is one, else what the system asks for. */
export function calm(): boolean {
  const g = globalThis as unknown as { UI?: { calm?: unknown }; hoops?: { UI?: { calm?: unknown } } }, ui = g.UI ?? g.hoops?.UI;
  return ui && typeof ui.calm === 'boolean' ? ui.calm : !!reduced?.matches;
}

/** What the level's shaders read of the look, as uniforms (set each frame by the level from `Look` and `calm()`). */
export const LOOK_U = {
  /** how much the hall moves: 0 still (switched off, or reduced motion) */
  life: { value: 1 },
  /** the hoop's marquee: 1 steady at rest and a chase with no strobe after a basket; 0 as it was */
  hoop: { value: 1 },
  /** 1: no basket chase at all (reduced motion) */
  still: { value: 0 },
  /** the star's light on the dust */
  shaft: { value: 1 },
  /** the work-lights' halos: size and strength */
  halo: { value: new Vector3(1, 1, 0) },
};
