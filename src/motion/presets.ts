// Shared `motion` variants/transitions reused by every later Track M task (UX_IMPROVEMENTS.md).
// Import these instead of inlining durations/easings/offsets, so all motion in the app stays
// consistent with the Principles section (short, quiet, opacity + a small height/y/scale change).
import type { Transition, Variants } from 'motion/react';
import { durations, easings } from './tokens';

/** The default transition, used by `MotionConfig`'s `transition` prop. */
export const base: Transition = {
  duration: durations.base,
  ease: easings.easeOut
};

/**
 * Height/opacity collapse, for rows and disclosures that need to animate out of the DOM flow
 * (list rows, subtasks, project disclosures, the task editor).
 *
 * `.c-item` relies on negative margins, and the `is-editing` box shadow would be clipped by
 * `overflow: hidden`, so overflow is only set while the element is actually animating: it's
 * cleared via `transitionEnd` once the enter animation finishes, and it's irrelevant on exit
 * because the element unmounts right after.
 */
export const collapse: Variants = {
  initial: { height: 0, opacity: 0, overflow: 'hidden' },
  animate: {
    height: 'auto',
    opacity: 1,
    overflow: 'hidden',
    transition: { duration: durations.base, ease: easings.easeOut },
    transitionEnd: { overflow: 'visible' }
  },
  exit: {
    height: 0,
    opacity: 0,
    overflow: 'hidden',
    transition: { duration: durations.base, ease: easings.easeIn }
  }
};

/** Plain opacity crossfade. */
export const fade: Variants = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: durations.base, ease: easings.easeOut } },
  exit: { opacity: 0, transition: { duration: durations.base, ease: easings.easeIn } }
};

/** Fade combined with a small upward move, for elements that slide up from the bottom edge. */
export const slideUp: Variants = {
  initial: { opacity: 0, y: 16 },
  animate: { opacity: 1, y: 0, transition: { duration: durations.base, ease: easings.easeOut } },
  exit: { opacity: 0, y: 16, transition: { duration: durations.base, ease: easings.easeIn } }
};

/** Slides fully off-screen to/from the left, for the compact drawer. */
export const slideFromLeft: Variants = {
  initial: { x: '-100%' },
  animate: { x: 0, transition: { duration: durations.base, ease: easings.easeOut } },
  exit: { x: '-100%', transition: { duration: durations.base, ease: easings.easeIn } }
};

/** Fade combined with a subtle scale, for popovers and dialogs. */
export const pop: Variants = {
  initial: { opacity: 0, scale: 0.97 },
  animate: {
    opacity: 1,
    scale: 1,
    transition: { duration: durations.base, ease: easings.easeOut }
  },
  exit: { opacity: 0, scale: 0.97, transition: { duration: durations.base, ease: easings.easeIn } }
};
