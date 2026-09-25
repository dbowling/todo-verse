import type { ReactNode } from 'react';
import { LazyMotion, domAnimation, MotionConfig } from 'motion/react';
import { base } from './presets';

/**
 * App-wide motion setup (UX_IMPROVEMENTS.md, M0):
 * - `LazyMotion` + `domAnimation` + `strict` keeps the bundle small; every animated element must
 *   use the `m` component (not `motion`) for `strict` mode to apply.
 * - `MotionConfig` sets `reducedMotion="user"` (respects the OS setting; motion drops
 *   transform/height animations and keeps opacity) and a shared default `transition`.
 *
 * Wrapped around the whole app in `src/main.tsx`, and around every Storybook story via a global
 * decorator in `.storybook/preview.tsx`, so `m` components animate the same way in both.
 */
export function MotionProvider({ children }: { children: ReactNode }) {
  return (
    <LazyMotion features={domAnimation} strict>
      <MotionConfig reducedMotion="user" transition={base}>
        {children}
      </MotionConfig>
    </LazyMotion>
  );
}
