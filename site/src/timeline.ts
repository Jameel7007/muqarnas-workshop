/**
 * THE STORY'S CLOCK — pure arithmetic, no DOM.
 *
 * The story is a scroll piece, so its position is a scroll offset. Pressing
 * Play scrolls it for you, and the only question that matters then is how
 * fast: every caption has to stay long enough to be read, including by
 * someone reading in their second language. So the speed comes from the
 * words, not from the distance.
 */

/** Unhurried reading, in words per second (about 145 a minute). */
export const READING_SPEED = 2.4;
/** Time to notice that a new caption has appeared, in seconds. */
export const SETTLE = 1.6;
/** Never race through a movement, however short its caption: seconds per screen. */
export const SLOWEST_SCREEN = 2.6;

export interface TimedAct {
  /** Where its track begins and how long it is, in pixels of scroll. */
  readonly top: number;
  readonly height: number;
  /** Progress at which each caption appears; the first is always 0. */
  readonly cues: readonly number[];
  /** Words in each caption, at the reader's level. */
  readonly words: readonly number[];
}

/** The caption showing at progress p: the last one whose moment has come. */
export function cueAt(cues: readonly number[], p: number): number {
  let found = 0;
  cues.forEach((at, i) => {
    if (p >= at) found = i;
  });
  return found;
}

/** Seconds a caption holds the screen while the story plays itself. */
export function cueSeconds(act: TimedAct, cue: number, screen: number): number {
  const from = act.cues[cue]!;
  const to = act.cues[cue + 1] ?? 1;
  const reading = act.words[cue]! / READING_SPEED + SETTLE;
  const moving = (((to - from) * act.height) / screen) * SLOWEST_SCREEN;
  return Math.max(reading, moving);
}

/** Playing speed at a scroll offset, in pixels a second. */
export function speedAt(acts: readonly TimedAct[], scroll: number, screen: number): number {
  const act = acts.find((a) => scroll >= a.top && scroll < a.top + a.height);
  if (!act) return (screen * 0.45) / 1; // between chapters: a short, even step
  const p = (scroll - act.top) / act.height;
  const cue = cueAt(act.cues, p);
  const from = act.cues[cue]!;
  const to = act.cues[cue + 1] ?? 1;
  return ((to - from) * act.height) / cueSeconds(act, cue, screen);
}

/** How long the whole story takes to play, in seconds. */
export function storySeconds(acts: readonly TimedAct[], screen: number): number {
  return acts.reduce(
    (sum, act) => sum + act.cues.reduce((s, _, cue) => s + cueSeconds(act, cue, screen), 0),
    0,
  );
}
