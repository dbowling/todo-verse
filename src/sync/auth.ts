// Auth lifecycle (SYNC_DESIGN.md §13): the refresh schedule, one-shot 401 handling, and the dev-only
// auto-login. Kept pure-ish — every function here takes the PocketBase client and an injectable clock as
// arguments, so it unit-tests without a real server (a fake `pb` with a stub `authStore` and
// `collection('users')` is enough). `engine.ts` (B5b.4) is what wires `startAuthRefreshSchedule` and
// `handleUnauthorized` into the state machine and its `browser`/`online` triggers; nothing here reaches
// into `src/state` or the engine's state.

import type PocketBase from 'pocketbase';
import { getTokenPayload } from 'pocketbase';

/** Injectable so tests can control "now" without waiting on real timers. `Date.now()`-shaped (ms since
 * epoch) to match `getTokenPayload`'s `exp` claim (seconds) after the `* 1000` below. */
export interface Clock {
  now(): number;
}

export const systemClock: Clock = { now: () => Date.now() };

/** §13: refresh every 12 h while open. */
export const REFRESH_INTERVAL_MS = 12 * 60 * 60 * 1000;
/** §13: only refresh when the token expires within 2 days (tokens last 5, §3). */
export const REFRESH_WITHIN_MS = 2 * 24 * 60 * 60 * 1000;

/**
 * Whether `token`'s `exp` claim falls within `withinMs` of `clock.now()`. A token with no parseable `exp`
 * claim (malformed, or a token type that doesn't carry one) is treated as never expiring — there is
 * nothing here to act on — which matches PocketBase's own `isTokenExpired` convention (JS SDK) of treating
 * a missing `exp` as valid.
 */
export function tokenExpiresWithin(
  token: string,
  withinMs: number,
  clock: Clock = systemClock
): boolean {
  if (!token) return false;
  let payload: Record<string, unknown>;
  try {
    payload = getTokenPayload(token);
  } catch {
    return false;
  }
  const exp = payload.exp;
  if (typeof exp !== 'number') return false;
  return exp * 1000 - clock.now() <= withinMs;
}

export type AuthEvent =
  /** Nothing to do: not signed in, or the token isn't due for a refresh yet. */
  | { type: 'skipped' }
  /** `authRefresh()` succeeded; the auth store's token was updated. */
  | { type: 'refreshed' }
  /** `authRefresh()` failed (expired, revoked, or a password change elsewhere, §13) — the auth store was
   * cleared. The outbox and cache are untouched (§13's "the outbox and cache are kept"); it's the
   * engine's job to move to `authRequired` and keep queueing locally. */
  | { type: 'authRequired'; error: unknown };

/** The `users` collection every auth call below goes through — kept in one place since it's the only
 * PocketBase collection name this module hardcodes. */
const AUTH_COLLECTION = 'users';

async function tryAuthRefresh(pb: PocketBase): Promise<AuthEvent> {
  try {
    await pb.collection(AUTH_COLLECTION).authRefresh();
    return { type: 'refreshed' };
  } catch (error) {
    pb.authStore.clear();
    return { type: 'authRequired', error };
  }
}

/**
 * §13's refresh rule: `authRefresh()` only when signed in and the token expires within `REFRESH_WITHIN_MS`.
 * Called on start, on resume, and every `REFRESH_INTERVAL_MS` by `startAuthRefreshSchedule`.
 */
export async function refreshIfDue(pb: PocketBase, clock: Clock = systemClock): Promise<AuthEvent> {
  const token = pb.authStore.token;
  if (!token || !pb.authStore.isValid) {
    return { type: 'skipped' };
  }
  if (!tokenExpiresWithin(token, REFRESH_WITHIN_MS, clock)) {
    return { type: 'skipped' };
  }
  return tryAuthRefresh(pb);
}

/**
 * §11/§13's 401 handling: one `authRefresh()` attempt; on failure, `authRequired`. Callers (the flusher,
 * B5b.4) should retry the request that got the 401 once this resolves `refreshed`, and surface
 * `authRequired` through the engine's state machine otherwise.
 */
export function handleUnauthorized(pb: PocketBase): Promise<AuthEvent> {
  return tryAuthRefresh(pb);
}

export interface AuthSchedule {
  /** Stops the interval timer and any `visibilitychange`/`online` listeners it registered. */
  stop(): void;
  /** Runs the same check the schedule runs on its own timer/events, for a manual "on resume" call site
   * that wants to await the result (the schedule's own listeners fire-and-forget). */
  refreshNow(): Promise<AuthEvent>;
}

export interface AuthScheduleOptions {
  clock?: Clock;
  intervalMs?: number;
  onEvent?(event: AuthEvent): void;
  /** Listens for the browser becoming visible again ("on resume", §13) and for `online`. Defaults to real
   * `document`/`window` listeners when they exist (guarded so this stays callable from a Node test/SSR
   * context), and can be replaced by a test with a fake that never fires. */
  addResumeListener?(fn: () => void): () => void;
  addOnlineListener?(fn: () => void): () => void;
}

function defaultAddResumeListener(fn: () => void): () => void {
  if (typeof document === 'undefined') return () => {};
  const listener = () => {
    if (document.visibilityState === 'visible') fn();
  };
  document.addEventListener('visibilitychange', listener);
  return () => document.removeEventListener('visibilitychange', listener);
}

function defaultAddOnlineListener(fn: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('online', fn);
  return () => window.removeEventListener('online', fn);
}

/**
 * Starts the §13 refresh schedule: runs `refreshIfDue` once immediately ("on start"), again on every
 * resume and `online` event, and on a `REFRESH_INTERVAL_MS` timer while it keeps running. Returns a handle
 * to stop it (e.g. on logout) — see `ThingsProviderProps`/`engine.ts` for where that belongs.
 */
export function startAuthRefreshSchedule(
  pb: PocketBase,
  options: AuthScheduleOptions = {}
): AuthSchedule {
  const clock = options.clock ?? systemClock;
  const intervalMs = options.intervalMs ?? REFRESH_INTERVAL_MS;

  const run = async (): Promise<AuthEvent> => {
    const event = await refreshIfDue(pb, clock);
    options.onEvent?.(event);
    return event;
  };

  void run(); // on start

  const timer = setInterval(() => void run(), intervalMs);
  const removeResumeListener = (options.addResumeListener ?? defaultAddResumeListener)(
    () => void run()
  );
  const removeOnlineListener = (options.addOnlineListener ?? defaultAddOnlineListener)(
    () => void run()
  );

  return {
    stop() {
      clearInterval(timer);
      removeResumeListener();
      removeOnlineListener();
    },
    refreshNow: run
  };
}

export interface DevAutoLoginOptions {
  /** Pass `import.meta.env.DEV` from the call site (`SyncedApp`/`main.tsx`) so the branch that actually
   * calls `authWithPassword` with dev credentials is easy for Vite to dead-code-eliminate from a
   * production build, per SYNC_DESIGN.md §5's "compiled only behind `import.meta.env.DEV`" — keeping the
   * check here as a plain boolean parameter (rather than reading `import.meta.env` inside this module)
   * also keeps this function trivially unit-testable without Vite's env replacement. */
  enabled: boolean;
  email: string | undefined;
  password: string | undefined;
}

/**
 * §5/§13's dev auto-login: until B6's login screen exists, dev builds sign in automatically as the seeded
 * dev user (`VITE_DEV_EMAIL`/`VITE_DEV_PASSWORD`, `.env.development`). A no-op when already signed in with
 * a valid token, when not a dev build, or when either credential is missing. Resolves `true` when the
 * client ends up authenticated (already was, or just signed in), `false` otherwise.
 */
export async function devAutoLogin(pb: PocketBase, options: DevAutoLoginOptions): Promise<boolean> {
  if (!options.enabled) return false;
  if (pb.authStore.isValid) return true;
  if (!options.email || !options.password) return false;
  await pb.collection(AUTH_COLLECTION).authWithPassword(options.email, options.password);
  return true;
}
