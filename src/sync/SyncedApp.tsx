// The PocketBase-mode root (SYNC_DESIGN.md §5, §15) — the counterpart of `src/persistence/PersistedApp`.
// Opens the last signed-in user's cache from `IndexedDbStore` immediately, so the app can render offline
// before any network request completes (§13's "Start"), then constructs and starts a `SyncEngine` bound to
// `ThingsProvider`'s `syncRef`/`onLocalChange`/`onDataChange` seams (§15's "Store contract additions").
//
// Dev builds sign in automatically (`devAutoLogin`, §5/§13) until B6 adds a real login screen; without dev
// credentials and no cached session, this renders a plain "sign in required" message instead.

import { useEffect, useMemo, useRef, useState } from 'react';
import { ThingsApp } from '../components/ThingsApp';
import { RollbackBanner } from '../components/RollbackBanner';
import { DevMenu } from '../persistence/DevMenu';
import { ThingsProvider } from '../state';
import type { ThingsSync } from '../state';
import type { ThingsData } from '../models/types';
import { devAutoLogin } from './auth';
import { createClient } from './client';
import { browserEvents } from './browserEvents';
import { SyncEngine } from './engine';
import { CacheStore } from './persist';
import { IndexedDbStore } from './storage/indexedDb';
import { LAST_USER_KEY } from './storage/types';
import { SyncContext } from './status';

const EMPTY_DATA: ThingsData = { tasks: [], projects: [], tags: [] };

type BootPhase =
  | { kind: 'loading' }
  | { kind: 'ready'; userId: string; initialData: ThingsData }
  | { kind: 'authRequired' };

/**
 * Resolves who's signed in and what to render before `<ThingsProvider>` ever mounts: tries the dev
 * auto-login, then falls back to whichever user this device last synced as (so a page reload opens
 * offline immediately rather than blocking on the network) — matching §13's "Start" (open the last user's
 * cache immediately, even offline or with an expired token, then connect").
 */
async function boot(
  pb: ReturnType<typeof createClient>,
  store: IndexedDbStore
): Promise<BootPhase> {
  try {
    await devAutoLogin(pb, {
      enabled: import.meta.env.DEV,
      email: import.meta.env.VITE_DEV_EMAIL,
      password: import.meta.env.VITE_DEV_PASSWORD
    });
  } catch {
    // Dev auto-login failing (server down, bad seed) isn't fatal here — fall through to the lastUser
    // check below; a real auth problem still surfaces as `authRequired`.
  }

  const userId = pb.authStore.record?.id ?? (await store.get<string>(LAST_USER_KEY));
  if (!userId) {
    return { kind: 'authRequired' };
  }

  await store.set(LAST_USER_KEY, userId);
  const cache = await new CacheStore(store, userId).load();
  return { kind: 'ready', userId, initialData: cache ?? EMPTY_DATA };
}

export function SyncedApp() {
  const pbRef = useRef<ReturnType<typeof createClient> | null>(null);
  const storeRef = useRef<IndexedDbStore | null>(null);
  if (pbRef.current === null) pbRef.current = createClient();
  if (storeRef.current === null) storeRef.current = new IndexedDbStore();

  const [phase, setPhase] = useState<BootPhase>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    void boot(pbRef.current!, storeRef.current!).then(result => {
      if (!cancelled) setPhase(result);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  if (phase.kind === 'loading') {
    return <div className="c-synced-app__loading">Loading…</div>;
  }

  if (phase.kind === 'authRequired') {
    // B6 replaces this with a real login screen; until then there's nothing to sign in with outside a
    // dev build (§5/§13).
    return <div className="c-synced-app__auth-required">Sign-in required.</div>;
  }

  return (
    <SyncedInner
      key={phase.userId}
      pb={pbRef.current!}
      store={storeRef.current!}
      userId={phase.userId}
      initialData={phase.initialData}
    />
  );
}

interface SyncedInnerProps {
  pb: ReturnType<typeof createClient>;
  store: IndexedDbStore;
  userId: string;
  initialData: ThingsData;
}

/** Mounted only once a user id and its cache are known (`SyncedApp`'s `phase.kind === 'ready'`), keyed on
 * `userId` so switching users (a future "Log out and erase" + sign back in as someone else, D8) remounts
 * this fresh rather than reusing a data ref/engine built for the previous one. */
function SyncedInner({ pb, store, userId, initialData }: SyncedInnerProps) {
  const syncRef = useRef<ThingsSync>(null);
  const dataRef = useRef<ThingsData>(initialData);

  // A stable proxy: `SyncEngine` is constructed once (below) and needs a `ThingsSync` handle before
  // `ThingsProvider` — and therefore `syncRef.current` — exists. Every method just dereferences the ref at
  // call time, which is always populated by then: `useImperativeHandle` runs during the commit phase,
  // before any effect (including the one that calls `engine.start()`) can run.
  const sync = useMemo<ThingsSync>(
    () => ({
      applyRemoteUpsert: upsert => syncRef.current?.applyRemoteUpsert(upsert),
      applyRemoteDelete: (collection, id) => syncRef.current?.applyRemoteDelete(collection, id),
      replaceAll: data => syncRef.current?.replaceAll(data),
      mergeTag: (fromId, toId) => syncRef.current?.mergeTag(fromId, toId)
    }),
    []
  );

  const engineRef = useRef<SyncEngine | null>(null);
  if (engineRef.current === null) {
    engineRef.current = new SyncEngine({
      pb,
      store,
      userId,
      sync,
      getLocalData: () => dataRef.current,
      ...browserEvents
    });
  }
  const engine = engineRef.current;

  // Starts/stops with this component's lifetime — StrictMode-safe (`SyncEngine.start()`/`stop()` handle a
  // mount → cleanup → mount in the same tick, see engine.ts).
  useEffect(() => {
    void engine.start();
    return () => {
      void engine.stop();
    };
  }, [engine]);

  return (
    <SyncContext.Provider value={engine}>
      <ThingsProvider
        initialData={initialData}
        initialView="today"
        syncRef={syncRef}
        onLocalChange={event => void engine.onLocalChange(event)}
        onDataChange={(data, origin) => {
          dataRef.current = data;
          engine.onDataChange(data, origin);
        }}
      >
        <RollbackBanner />
        <ThingsApp />
        {import.meta.env.DEV && <DevMenu mode="pocketbase" />}
      </ThingsProvider>
    </SyncContext.Provider>
  );
}
