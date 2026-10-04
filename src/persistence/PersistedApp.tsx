import { useEffect, useMemo, useRef } from 'react';
import { ThingsApp } from '../components/ThingsApp';
import { sampleData } from '../fixtures/sampleData';
import { ThingsProvider, type ThingsSync } from '../state';
import { createRemindersAdapter } from '../reminders/adapter/factory';
import { RemindersProvider } from '../reminders/status';
import { useRemindersStorage } from '../reminders/useRemindersStorage';
import { DevMenu } from './DevMenu';
import { loadInitialData } from './load';
import { createLocalStorageStore } from './localStorageStore';
import { createSnapshotSaver } from './save';

/** The browser entry point's root component (see `main.tsx`). Wires `ThingsProvider`'s existing sync
 * seams — `onLocalChange` out, `initialData`/`syncRef.replaceAll` in (DATA_MODEL.md §6) — to localStorage
 * persistence (roadmap W1), a local-only stand-in for real PocketBase sync that uses those same seams.
 * The reducer/provider contract itself is untouched.
 *
 * Storybook and `npm test` render stories against `ThingsProvider` directly (`.storybook/preview.tsx`)
 * and never import this component, so persistence never runs there. */
export function PersistedApp() {
  // Created once (not per render) — see the lazy-ref pattern below.
  const storeRef = useRef<ReturnType<typeof createLocalStorageStore> | null>(null);
  const saverRef = useRef<ReturnType<typeof createSnapshotSaver> | null>(null);
  if (storeRef.current === null) {
    storeRef.current = createLocalStorageStore();
    saverRef.current = createSnapshotSaver(storeRef.current);
  }
  const saver = saverRef.current!;
  const store = storeRef.current;

  const syncRef = useRef<ThingsSync>(null);

  // Only read once, at mount — `ThingsProvider`'s `initialData` is only consulted on first render.
  const initialData = useMemo(() => loadInitialData(store, sampleData), [store]);

  // R6: Apple Reminders. Local mode has exactly one user per device, hence the fixed id; the key-value store
  // comes from `createStorage()` (the Tauri store in the native shell), not the localStorage snapshot above.
  const remindersAdapter = useMemo(() => createRemindersAdapter(), []);
  const remindersStorage = useRemindersStorage();

  useEffect(() => saver.attachFlushListeners(), [saver]);
  // Flush whatever's pending on unmount too (StrictMode double-mounts in dev, but `flush` is a no-op
  // when nothing is pending).
  useEffect(() => () => saver.flush(), [saver]);

  return (
    <ThingsProvider
      initialData={initialData}
      initialView="today"
      syncRef={syncRef}
      onLocalChange={({ next }) => saver.save(next)}
    >
      <RemindersProvider adapter={remindersAdapter} storage={remindersStorage} userId="local">
        <ThingsApp />
        {import.meta.env.DEV && <DevMenu mode="local" onReplaceAll={data => saver.saveNow(data)} />}
      </RemindersProvider>
    </ThingsProvider>
  );
}
