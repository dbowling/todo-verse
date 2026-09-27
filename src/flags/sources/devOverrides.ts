// Device-local dev overrides (FEATURE_FLAGS.md FF4): the dev menu's per-flag Default/On/Off control,
// persisted in `localStorage` so it survives a reload. Development builds only — every entry point here
// checks `import.meta.env.DEV` before touching storage at all, matching `DevMenu`'s own "dev build only"
// guard (it's the only thing that ever calls `setDevOverride`). Never synced, never read by anything in
// `src/sync` — this is purely local UI state, wrapped in try/catch like every other `localStorage` access
// in this codebase (`src/persistence/localStorageStore.ts`).

import type { FlagValues } from '../evaluate';
import type { FlagKey } from '../registry';

const STORAGE_KEY = 'toverse.flags.dev';

/** The dev panel's per-flag control state: `'default'` means "no override" (the key is absent from the
 * stored map entirely — falls through to the next tier, same as `evaluate.ts`'s `key in inputs.X` check). */
export type DevOverrideValue = 'default' | 'on' | 'off';

function isFlagValues(value: unknown): value is FlagValues {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

/** Every stored dev override, or `{}` outside a dev build, if storage is unavailable, or if the stored
 * value doesn't parse — a corrupt/unreadable override is treated exactly like "no override at all".
 * `storage` defaults to `window.localStorage`, evaluated lazily (only when actually called with no
 * argument) so the unit test project — plain Node, no `window` (`vite.config.ts`) — can pass an in-memory
 * fake instead, matching `src/persistence/localStorageStore.ts`'s own convention. */
export function loadDevOverrides(storage: Storage = window.localStorage): FlagValues {
  if (!import.meta.env.DEV) return {};
  try {
    const raw = storage.getItem(STORAGE_KEY);
    if (raw === null) return {};
    const parsed = JSON.parse(raw);
    return isFlagValues(parsed) ? parsed : {};
  } catch (err) {
    console.warn('[flags] failed to read dev overrides', err);
    return {};
  }
}

/** Sets (`'on'`/`'off'`) or clears (`'default'`) one flag's dev override and persists the result. Returns
 * the full updated map so a caller can update its own state without a second read. A storage failure (full,
 * unavailable, private mode) is logged and otherwise ignored — the in-memory result is still returned and
 * used for this session, matching `localStorageStore.ts`'s "best effort" convention. */
export function setDevOverride(
  key: FlagKey,
  value: DevOverrideValue,
  storage: Storage = window.localStorage
): FlagValues {
  const current = loadDevOverrides(storage);
  const next: FlagValues = { ...current };
  if (value === 'default') {
    delete next[key];
  } else {
    next[key] = value === 'on';
  }
  if (import.meta.env.DEV) {
    try {
      storage.setItem(STORAGE_KEY, JSON.stringify(next));
    } catch (err) {
      console.warn('[flags] failed to save dev overrides', err);
    }
  }
  return next;
}

/** The current control value for one key, derived from the stored map the same way `evaluate.ts` reads a
 * tier: absent means `'default'`. */
export function devOverrideValue(overrides: FlagValues, key: FlagKey): DevOverrideValue {
  if (!(key in overrides)) return 'default';
  return overrides[key] ? 'on' : 'off';
}
