// F8: the live "Ways of working" data/actions (FEATURE_FLAGS.md §6), read from F4's PocketBase source
// (via `useFlags`/`FlagsRoot`'s resolved meta) and written through F8's `OptInWriter` — never the sync
// outbox, since flags aren't sync data. Kept out of `src/components/Settings` so that folder can stay
// presentational-only (`WaysOfWorking.tsx` takes plain props); this hook is the one live call site that
// adapts it, mirroring how `sources/pocketbase.ts` is the one live call site for reads.

import { useCallback, useEffect, useState } from 'react';
import { useFlagsControl } from './FlagsRoot';
import { useFlags } from './useFlag';
import { flagKeys, type FlagKey } from './registry';
import { useSyncStatus } from '../sync/status';

export interface WaysOfWorkingEntry {
  key: FlagKey;
  title: string;
  details: string;
  value: boolean;
  hasOverride: boolean;
}

export interface UseWaysOfWorkingResult {
  flags: WaysOfWorkingEntry[];
  /** No live writer will ever exist here — local mode (`VITE_SYNC=local`) or Storybook, where there's
   * no account to hold an override at all (FEATURE_FLAGS.md §6). */
  unavailable: boolean;
  /** A writer exists, but there's no connection right now (or it hasn't been registered yet during
   * boot) — switches show but are disabled. */
  offline: boolean;
  /** A failed save's message, per flag key, cleared on the next attempt for that key. */
  errors: Partial<Record<FlagKey, string>>;
  setOverride(key: FlagKey, enabled: boolean): Promise<void>;
  useDefault(key: FlagKey): Promise<void>;
}

function useBrowserOnline(): boolean {
  const [online, setOnline] = useState(() => typeof navigator === 'undefined' || navigator.onLine);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const goOnline = () => setOnline(true);
    const goOffline = () => setOnline(false);
    window.addEventListener('online', goOnline);
    window.addEventListener('offline', goOffline);
    return () => {
      window.removeEventListener('online', goOnline);
      window.removeEventListener('offline', goOffline);
    };
  }, []);

  return online;
}

export function useWaysOfWorking(): UseWaysOfWorkingResult {
  const flagResults = useFlags();
  const { getFlagMeta, optInWriter } = useFlagsControl();
  // `null` outside a `SyncContext` at all — local mode/Storybook, where there is and will never be a
  // live writer (see `unavailable` below). A real (non-null) status means PocketBase mode, whether or
  // not it happens to be connected right now.
  const status = useSyncStatus();
  const browserOnline = useBrowserOnline();
  const [errors, setErrors] = useState<Partial<Record<FlagKey, string>>>({});

  const flags: WaysOfWorkingEntry[] = flagKeys.flatMap(key => {
    const meta = getFlagMeta(key);
    if (!meta) return [];
    const result = flagResults[key];
    return [
      {
        key,
        title: meta.title,
        details: meta.details,
        value: result.value,
        hasOverride: result.source === 'user'
      }
    ];
  });

  const unavailable = status === null;
  const offline =
    !unavailable &&
    (optInWriter === null ||
      status.phase === 'offline' ||
      status.phase === 'backoff' ||
      !browserOnline);

  const clearError = useCallback((key: FlagKey) => {
    setErrors(prev => {
      if (!(key in prev)) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const setOverride = useCallback(
    async (key: FlagKey, enabled: boolean) => {
      if (!optInWriter) return;
      clearError(key);
      try {
        await optInWriter.setOverride(key, enabled);
      } catch (err) {
        console.warn('[flags] failed to save a Ways of working override', err);
        setErrors(prev => ({ ...prev, [key]: "Couldn't save — try again." }));
      }
    },
    [optInWriter, clearError]
  );

  const useDefault = useCallback(
    async (key: FlagKey) => {
      if (!optInWriter) return;
      clearError(key);
      try {
        await optInWriter.clearOverride(key);
      } catch (err) {
        console.warn('[flags] failed to clear a Ways of working override', err);
        setErrors(prev => ({ ...prev, [key]: "Couldn't save — try again." }));
      }
    },
    [optInWriter, clearError]
  );

  return { flags, unavailable, offline, errors, setOverride, useDefault };
}
