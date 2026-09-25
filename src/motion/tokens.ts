// Shared timing tokens for `motion` animations (UX_IMPROVEMENTS.md, Track M).
// Every animation in the app should reuse these instead of inlining a duration/easing so the
// "short and quiet" principle (120-250ms, ease-out on enter, ease-in on exit) stays consistent.

/** Durations, in seconds. */
export const durations = {
  /** Quick, subtle transitions (e.g. crossfades). */
  fast: 0.12,
  /** The default duration for most enter/exit animations. */
  base: 0.18,
  /** Slower transitions for larger movements (e.g. drawers, sheets). */
  slow: 0.25
} as const;

/** Cubic-bezier easings. */
export const easings = {
  /** Use on enter: starts fast, settles gently. */
  easeOut: [0.2, 0, 0, 1] as const,
  /** Use on exit: starts gently, accelerates away. */
  easeIn: [0.4, 0, 1, 1] as const
} as const;

/**
 * Milliseconds a completed to-do stays visible and checked before it's actually marked complete and
 * the M1 list-row exit takes over (UX_IMPROVEMENTS.md M9). Timer-based, not an animation, so it isn't
 * affected by `MotionGlobalConfig.skipAnimations`.
 */
export const completionLingerMs = 500;
