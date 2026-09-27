// F5 (FEATURE_FLAGS.md §4): "keyboard shortcuts ... accept a flag and are omitted when off." A thin layer
// over `useKeyboard` (this directory) that lets a binding declare an optional `flag`, using
// `src/flags/guards.ts`'s pure `filterGuardedBindings` so the actual gating logic is shared with the menu-
// item guard and unit-tested once, independent of React.

import { useFlags } from '../flags/useFlag';
import { filterGuardedBindings, type GuardableBindings } from '../flags/guards';
import { useKeyboard, type KeyboardHandler, type UseKeyboardOptions } from './useKeyboard';

/** `useKeyboard`, but each binding may be a plain handler (always registered) or `{ handler, flag }`
 * (registered only while `flag` is on — omitted from the listener entirely when it's off, not merely
 * inert). Must be used inside a `<FeatureFlagsProvider>` (same requirement as `useFlag`/`useFlags`). */
export function useGuardedKeyboard(
  bindings: GuardableBindings<KeyboardHandler>,
  options?: UseKeyboardOptions
): void {
  const flags = useFlags();
  const filtered = filterGuardedBindings(bindings, flags);
  useKeyboard(filtered, options);
}
