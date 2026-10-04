// The PocketBase-mode root (SYNC_DESIGN.md §5, §13, §15) — the counterpart of `src/persistence/PersistedApp`.
// Picks the storage seam once at startup via `storage/factory.ts`'s `createStorage()` (A5: `TauriStore` +
// a Tauri-backed auth store inside the native shell, `IndexedDbStore` + the SDK's default `LocalAuthStore`
// in a plain browser tab), opens the last signed-in user's cache immediately so the app can render offline
// before any network request completes (§13's "Start"), then constructs and starts a `SyncEngine` bound to
// `ThingsProvider`'s `syncRef`/`onLocalChange`/`onDataChange` seams (§15's "Store contract additions").
//
// Session handling (B6, §13): dev builds still sign in automatically when `VITE_DEV_EMAIL`/
// `VITE_DEV_PASSWORD` are set (`devAutoLogin`) so `mise run dev` keeps working unattended; otherwise, or if
// that fails, `LoginScreen` shows — full-screen when no user is known at all, or as a blocking overlay atop
// the still-mounted app once a session is running and its engine falls into `authRequired` (an
// expired/revoked token, or an explicit "Log out"). Either way the cache and outbox are never discarded:
// only the boot phase (no session yet) tears down `SyncedInner`; a running session's overlay leaves the
// engine, `ThingsProvider` and its in-memory data exactly as they were. Signing in as the **same** user
// (`SyncEngine.resumeAfterSignIn`) resumes the outbox in place; a **different** user gets `loadSessionFor`'s
// own cache and a fresh `SyncedInner` (remounted via its `key={userId}`, tearing the old engine down through
// the effect cleanup below) — its own namespace, per D8.

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ThingsApp } from '../components/ThingsApp';
import { LoginScreen } from '../components/LoginScreen';
import { RollbackBanner } from '../components/RollbackBanner';
import { DevMenu } from '../persistence/DevMenu';
import { ThingsProvider } from '../state';
import { createRemindersAdapter } from '../reminders/adapter/factory';
import { RemindersProvider } from '../reminders/status';
import type { ThingsSync } from '../state';
import type { ThingsData } from '../models/types';
import { useFlagsControl } from '../flags/FlagsRoot';
import { createFeatureFlagsSource } from '../flags/sources/pocketbase';
import { createOptInWriter } from '../flags/sources/optInWriter';
import { devAutoLogin } from './auth';
import { createClient } from './client';
import { browserEvents } from './browserEvents';
import { SyncEngine } from './engine';
import { CacheStore } from './persist';
import { createStorage } from './storage/factory';
import { LAST_USER_KEY } from './storage/types';
import type { KeyValueStore } from './storage/types';
import { SyncContext } from './status';

const EMPTY_DATA: ThingsData = { tasks: [], projects: [], tags: [] };
/** The `users` collection every auth call below goes through — matches `auth.ts`'s own constant. */
const AUTH_COLLECTION = 'users';

type BootPhase =
  | { kind: 'loading' }
  | { kind: 'session'; userId: string; initialData: ThingsData }
  | { kind: 'authRequired' };

/**
 * Resolves who's signed in and what to render before `<ThingsProvider>` ever mounts: tries the dev
 * auto-login, then falls back to whichever user this device last synced as (so a page reload opens
 * offline immediately rather than blocking on the network) — matching §13's "Start" (open the last user's
 * cache immediately, even offline or with an expired token, then connect").
 */
async function boot(pb: ReturnType<typeof createClient>, store: KeyValueStore): Promise<BootPhase> {
  try {
    await devAutoLogin(pb, {
      enabled: import.meta.env.DEV,
      email: import.meta.env.VITE_DEV_EMAIL,
      password: import.meta.env.VITE_DEV_PASSWORD
    });
  } catch {
    // Dev auto-login failing (server down, bad seed) isn't fatal here — fall through to the lastUser
    // check below; a real auth problem still surfaces as `authRequired` once the engine starts and its
    // first resync gets refused (`resync.ts`'s `auth` classification -> `enterAuthRequired`).
  }

  const userId = pb.authStore.record?.id ?? (await store.get<string>(LAST_USER_KEY));
  if (!userId) {
    return { kind: 'authRequired' };
  }
  return loadSessionFor(store, userId);
}

/** Loads one user's cache and remembers them as `LAST_USER_KEY` (so the *next* boot, even offline, opens
 * straight to them) — shared by the initial `boot()` and by a successful sign-in, whether that's the very
 * first session or a switch to a different user (D8: "own namespace", nothing here ever reads or writes
 * another user's keys). */
async function loadSessionFor(store: KeyValueStore, userId: string): Promise<BootPhase> {
  await store.set(LAST_USER_KEY, userId);
  const cache = await new CacheStore(store, userId).load();
  return { kind: 'session', userId, initialData: cache ?? EMPTY_DATA };
}

export function SyncedApp() {
  // Both start `null` and are populated once by the effect below — `createStorage()` (A5, SYNC_DESIGN.md
  // §15) is async (the Tauri path awaits its auth store's previously-saved token before the client can be
  // constructed with it, `tauriAuthStore.ts`), so unlike before A5 this can't happen synchronously during
  // render. `phase` stays `'loading'` until both are set, so nothing below ever reads them while null.
  const pbRef = useRef<ReturnType<typeof createClient> | null>(null);
  const storeRef = useRef<KeyValueStore | null>(null);

  const [phase, setPhase] = useState<BootPhase>({ kind: 'loading' });

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const { store, authStore } = await createStorage();
      const pb = createClient({ authStore });
      if (cancelled) return;
      storeRef.current = store;
      pbRef.current = pb;
      const result = await boot(pb, store);
      if (!cancelled) setPhase(result);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  /** Called once `pb.authStore` already reflects a successful `authWithPassword` (from the full-screen
   * login below, or relayed from `SyncedInner`'s overlay for a user different from the one it's mounted
   * for) — loads that user's session and mounts/remounts `SyncedInner` for them. */
  const onUserSignedIn = useCallback(async (userId: string) => {
    setPhase(await loadSessionFor(storeRef.current!, userId));
  }, []);

  /** The full-screen login's `onSubmit` (no session mounted at all yet, B6). */
  const signIn = useCallback(
    async (email: string, password: string) => {
      await pbRef.current!.collection(AUTH_COLLECTION).authWithPassword(email, password);
      await onUserSignedIn(pbRef.current!.authStore.record!.id);
    },
    [onUserSignedIn]
  );

  if (phase.kind === 'loading') {
    return <div className="c-synced-app__loading">Loading…</div>;
  }

  if (phase.kind === 'authRequired') {
    return <LoginScreen onSubmit={signIn} />;
  }

  return (
    <SyncedInner
      key={phase.userId}
      pb={pbRef.current!}
      store={storeRef.current!}
      userId={phase.userId}
      initialData={phase.initialData}
      onUserSignedIn={onUserSignedIn}
    />
  );
}

interface SyncedInnerProps {
  pb: ReturnType<typeof createClient>;
  store: KeyValueStore;
  userId: string;
  initialData: ThingsData;
  /** Reports a *different* user's successful sign-in (from the `authRequired` overlay below) up to
   * `SyncedApp`, which loads their session and remounts this component for them (this component's own
   * `key={userId}` change tears the current engine down through the effect cleanup, exactly like an
   * ordinary unmount). Not called for the same user — `resumeAfterSignIn` handles that in place. */
  onUserSignedIn(userId: string): Promise<void>;
}

/** Mounted only once a user id and its cache are known (`SyncedApp`'s `phase.kind === 'session'`), keyed on
 * `userId` so switching users (D8) remounts this fresh rather than reusing a data ref/engine built for the
 * previous one. Stays mounted through an `authRequired` session (expired token or explicit "Log out") —
 * only the login overlay toggles, `ThingsProvider`/`ThingsApp` and the engine's persisted state (cache,
 * outbox, meta, quarantine, recovery) are untouched. */
function SyncedInner({ pb, store, userId, initialData, onUserSignedIn }: SyncedInnerProps) {
  const syncRef = useRef<ThingsSync>(null);
  const dataRef = useRef<ThingsData>(initialData);
  const flagsControl = useFlagsControl();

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

  // F4 (FEATURE_FLAGS.md §3): the PocketBase feature-flags source, keyed to this same `userId`/`engine`
  // pair — recreated (and its predecessor's `stop()` called) whenever either does, matching the data sync
  // engine's own lifecycle exactly. `setPbFlags` pushes into `FlagsRoot`'s state (above `SyncedApp`
  // entirely), which is what makes `useFlag`/`useFlags` anywhere in the tree see the merged values.
  //
  // Depends on `flagsControl.setPbFlags` specifically, not on `flagsControl` itself: `setPbFlags` is a
  // raw `useState` setter (stable forever), but `flagsControl` as a whole is a new object every time
  // *any* of its fields changes — including `getFlagMeta` (F6, recomputed from `pbFlags`) and
  // `optInWriter` (F8, set by the effect right below). Depending on the whole object here would mean
  // this effect tears down and restarts the source on every fetch it itself causes, forever.
  const setPbFlags = flagsControl.setPbFlags;
  useEffect(() => {
    const source = createFeatureFlagsSource({
      pb,
      store,
      userId,
      onConnect: listener => engine.onConnect(listener),
      onValues: values => setPbFlags(values)
    });
    void source.start();
    return () => {
      void source.stop();
      setPbFlags(null);
    };
  }, [pb, store, userId, engine, setPbFlags]);

  // F8 (FEATURE_FLAGS.md §6): registers the live "Ways of working" writer alongside the read side above
  // — same lifecycle, same `pb`/`userId` pair. Unlike the read side this never talks to PocketBase until
  // a card is actually switched, so there's nothing to `start()`/`stop()` beyond registering/clearing it.
  // Same reasoning as above: depends on the stable `setOptInWriter` setter, not on `flagsControl` as a
  // whole (which changes identity every time this very effect calls it).
  const setOptInWriter = flagsControl.setOptInWriter;
  useEffect(() => {
    const writer = createOptInWriter(pb, userId);
    setOptInWriter(writer);
    return () => {
      setOptInWriter(null);
    };
  }, [pb, userId, setOptInWriter]);

  // Reads the engine's own phase directly (not through `useSyncStatus()`, which reads `SyncContext` — this
  // component is what *provides* that context below, so it can't also consume it from the same subtree)
  // to decide whether the login overlay (B6, §13's `authRequired`) should show.
  const subscribe = useCallback((onChange: () => void) => engine.subscribe(onChange), [engine]);
  const getSnapshot = useCallback(() => engine.getSnapshot(), [engine]);
  const snapshot = useSyncExternalStore(subscribe, getSnapshot);
  const showLoginOverlay = snapshot.status.phase === 'authRequired';

  /** The overlay's `onSubmit`: signs in on the shared `pb` instance, then either resumes this same
   * session in place (§13: "signing in as the same user resumes") or hands off to `SyncedApp` for a
   * different user's own namespace (§13/D8). */
  const handleOverlaySignIn = useCallback(
    async (email: string, password: string) => {
      await pb.collection(AUTH_COLLECTION).authWithPassword(email, password);
      const signedInUserId = pb.authStore.record!.id;
      if (signedInUserId === userId) {
        await engine.resumeAfterSignIn();
      } else {
        await onUserSignedIn(signedInUserId);
      }
    },
    [pb, engine, userId, onUserSignedIn]
  );

  // R6: the Apple Reminders adapter, one per mounted session (this component is keyed on `userId`).
  const remindersAdapter = useMemo(() => createRemindersAdapter(), []);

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
        {/* R6: a client of the store, never of the engine (REMINDERS_SYNC.md §6): it shares only the
            storage seam, and reads the engine's phase to hold while a full resync is applied. */}
        <RemindersProvider adapter={remindersAdapter} storage={store} userId={userId}>
          <RollbackBanner />
          <ThingsApp />
          {import.meta.env.DEV && <DevMenu mode="pocketbase" />}
          {showLoginOverlay && <LoginScreen overlay onSubmit={handleOverlaySignIn} />}
        </RemindersProvider>
      </ThingsProvider>
    </SyncContext.Provider>
  );
}
