import { MotionGlobalConfig } from 'motion/react';

// Storybook Vitest project only (wired in `vite.config.ts` → `test.projects` → `storybook` →
// `test.setupFiles`), not `.storybook/preview.tsx` — interactive Storybook should still animate.
// Skipping animations makes story play functions and `mise run check` deterministic: elements
// reach their final state synchronously instead of mid-transition. Exits still unmount a frame
// later, so play functions asserting a removal should use `waitFor`/`findBy*` (UX_IMPROVEMENTS.md, M0).
MotionGlobalConfig.skipAnimations = true;
