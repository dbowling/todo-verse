import { useEffect, useMemo, useRef } from 'react';
import { ThingsApp } from '../components/ThingsApp';
import { sampleData } from '../fixtures/sampleData';
import { LOCAL_DEVICE_USER, createLocalStorageDeviceState } from '../focus';
import { ThingsProvider, type ThingsSync } from '../state';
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

  // AF3: Focus is kept per device in localStorage in local mode (one user per browser profile).
  const deviceState = useMemo(
    () => ({ state: createLocalStorageDeviceState(), userId: LOCAL_DEVICE_USER }),
    []
  );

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
      <ThingsApp deviceState={deviceState} />
      {import.meta.env.DEV && <DevMenu mode="local" onReplaceAll={data => saver.saveNow(data)} />}
    </ThingsProvider>
  );
}
