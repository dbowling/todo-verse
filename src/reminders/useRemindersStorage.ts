// The `KeyValueStore` the bridge persists through (REMINDERS_SYNC.md §10), for the roots that don't already
// hold one. `createStorage()` is async (the Tauri path opens its store file first), so this resolves it once
// per page and hands back `null` until it is ready. `SyncedApp` doesn't need this: it already created the
// store for the sync engine and passes that same one in.

import { useEffect, useState } from 'react';
import { createStorage } from '../sync/storage/factory';
import type { KeyValueStore } from '../sync/storage/types';

let shared: Promise<KeyValueStore> | null = null;

export function useRemindersStorage(): KeyValueStore | null {
  const [store, setStore] = useState<KeyValueStore | null>(null);
  useEffect(() => {
    let cancelled = false;
    shared ??= createStorage().then(storage => storage.store);
    shared.then(
      opened => {
        if (!cancelled) setStore(opened);
      },
      error => {
        shared = null;
        console.warn('Apple Reminders: could not open storage', error);
      }
    );
    return () => {
      cancelled = true;
    };
  }, []);
  return store;
}
