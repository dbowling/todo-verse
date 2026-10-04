import { createContext, useContext, type ReactNode } from 'react';
import type { KeyValueStore } from '../sync/storage/types';

// AF3 (AREAS_AND_OKRS.md §3.3, AE2): per-device state that is never synced and never in `ThingsData` or the
// outbox (AO8) — Focus now, the area-group collapse state in AF4. A tiny get/set of a JSON value by key,
// async-capable because the sync `KeyValueStore` is (IndexedDB / Tauri). The app shells inject one:
// `SyncedApp` hands its `KeyValueStore` straight in (it already has this shape), `PersistedApp` a
// localStorage-backed one, and Storybook and tests a memory one (or none, which keeps nothing).

export type DeviceState = Pick<KeyValueStore, 'get' | 'set'>;

/** A `DeviceState` plus whose namespace its keys live in. */
export interface DeviceStateValue {
  state: DeviceState;
  /** The signed-in user's id, or `'local'` in local mode (one user per browser profile). */
  userId: string;
}

export const LOCAL_DEVICE_USER = 'local';

/** `toverse.focus.v1.<userId>`: the one key Focus is stored under for a user on this device. */
export function focusKey(userId: string): string {
  return `toverse.focus.v1.${userId}`;
}

/** An in-memory `DeviceState`, for Storybook and unit tests. Clones on the way in and out like the real
 * stores do. */
export function createMemoryDeviceState(initial: Record<string, unknown> = {}): DeviceState {
  const data = new Map<string, unknown>(Object.entries(initial));
  return {
    async get<T>(key: string) {
      return data.has(key) ? (structuredClone(data.get(key)) as T) : undefined;
    },
    async set<T>(key: string, value: T) {
      data.set(key, structuredClone(value));
    }
  };
}

/** A `DeviceState` over `localStorage` (local mode, W1). `storage` is injectable for tests; a missing or
 * throwing storage just behaves as empty, so a private window never breaks the app. */
export function createLocalStorageDeviceState(
  storage: Storage | undefined = typeof window === 'undefined' ? undefined : window.localStorage
): DeviceState {
  return {
    async get<T>(key: string) {
      try {
        const raw = storage?.getItem(key);
        return raw == null ? undefined : (JSON.parse(raw) as T);
      } catch {
        return undefined;
      }
    },
    async set<T>(key: string, value: T) {
      try {
        storage?.setItem(key, JSON.stringify(value));
      } catch (err) {
        console.warn('[device-state] failed to save', key, err);
      }
    }
  };
}

/** The stored Focus for `userId` on this device, or `undefined` when none was stored (or it is not a
 * string). A store that throws reads as empty. */
export async function loadStoredFocus({
  state,
  userId
}: DeviceStateValue): Promise<string | undefined> {
  try {
    const stored = await state.get<unknown>(focusKey(userId));
    return typeof stored === 'string' && stored !== '' ? stored : undefined;
  } catch {
    return undefined;
  }
}

/** Writes `focus` under `userId`'s key on this device. Best effort: a failing store is only logged. */
export async function saveStoredFocus(
  { state, userId }: DeviceStateValue,
  focus: string
): Promise<void> {
  try {
    await state.set(focusKey(userId), focus);
  } catch (err) {
    console.warn('[focus] failed to save', err);
  }
}

const DeviceStateContext = createContext<DeviceStateValue | null>(null);

export function DeviceStateProvider({
  value,
  children
}: {
  value: DeviceStateValue | undefined;
  children: ReactNode;
}) {
  return (
    <DeviceStateContext.Provider value={value ?? null}>{children}</DeviceStateContext.Provider>
  );
}

/** The injected device state, or `null` (Storybook, tests: nothing is kept across reloads). */
export function useDeviceState(): DeviceStateValue | null {
  return useContext(DeviceStateContext);
}
