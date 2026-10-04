// Persistence for the Apple Reminders bridge (REMINDERS_SYNC.md §10): settings, links, shadow and the
// activity log, all in the sync `KeyValueStore` (A5's Tauri store on macOS), namespaced per user like the
// engine's own keys (`syncKey`, SYNC_DESIGN §7) so switching users or "Log out and erase" behaves the same
// way. Every stored value carries `schemaVersion` (the same pattern as `src/sync/persist.ts`); a value this
// build doesn't understand (another version, or plain corruption) is ignored with a `console.warn` and
// replaced by defaults, never thrown, because the bridge can always rebuild its state: the worst case is a
// first-sync preview that re-matches twins (§8.2).
//
// Writes `await store.set`, which resolves once the write is durable (`TauriStore` saves before resolving,
// see its header). That matters here: links are written *before* the store actions that depend on them are
// dispatched, so a crash can't leave a created reminder unknown to the bridge, which would import it as a
// duplicate on the next run (§10, last paragraph).

import type { KeyValueStore } from '../sync/storage/types';
import {
  DEFAULT_SETTINGS,
  SETTINGS_SCHEMA_VERSION,
  type BridgeSettings,
  type Link,
  type LogEntry,
  type Shadow
} from './types';

/** The stored-value version of every key below. Bump one and add a migration step the way
 * `src/persistence/migrations.ts` documents; there's exactly one version of each so far. */
export const LINK_STORE_SCHEMA_VERSION = 1;

/** §10: "last 200 activity entries", newest last. */
export const LOG_MAX_ENTRIES = 200;

export type ReminderStorageKey = 'settings' | 'links' | 'shadow' | 'log';

/** `toverse.reminders.v1.<userId>.` — the per-user prefix `eraseAll` deletes by. */
export function remindersKeyPrefix(userId: string): string {
  return `toverse.reminders.v1.${userId}.`;
}

/** Namespaces a per-user key: `toverse.reminders.v1.<userId>.<key>` (§10). */
export function remindersKey(userId: string, key: ReminderStorageKey): string {
  return `${remindersKeyPrefix(userId)}${key}`;
}

interface Versioned {
  schemaVersion: number;
}

interface StoredLinks extends Versioned {
  links: Link[];
}

interface StoredShadow extends Versioned {
  shadow: Shadow;
}

interface StoredLog extends Versioned {
  entries: LogEntry[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function isSettings(value: unknown): value is BridgeSettings {
  return (
    isRecord(value) &&
    value.schemaVersion === LINK_STORE_SCHEMA_VERSION &&
    typeof value.enabled === 'boolean' &&
    typeof value.outbound === 'boolean' &&
    (value.deleteBehavior === 'remove' || value.deleteBehavior === 'complete') &&
    typeof value.deadlineAlarmTime === 'string' &&
    Array.isArray(value.pairings) &&
    typeof value.completedWindowDays === 'number'
  );
}

function isStoredLinks(value: unknown): value is StoredLinks {
  return (
    isRecord(value) &&
    value.schemaVersion === LINK_STORE_SCHEMA_VERSION &&
    Array.isArray(value.links)
  );
}

function isStoredShadow(value: unknown): value is StoredShadow {
  return (
    isRecord(value) && value.schemaVersion === LINK_STORE_SCHEMA_VERSION && isRecord(value.shadow)
  );
}

function isStoredLog(value: unknown): value is StoredLog {
  return (
    isRecord(value) &&
    value.schemaVersion === LINK_STORE_SCHEMA_VERSION &&
    Array.isArray(value.entries)
  );
}

export interface LinkStore {
  /** `DEFAULT_SETTINGS` (a fresh copy) when nothing usable is stored. */
  loadSettings(): Promise<BridgeSettings>;
  saveSettings(settings: BridgeSettings): Promise<void>;
  loadLinks(): Promise<Link[]>;
  saveLinks(links: Link[]): Promise<void>;
  loadShadow(): Promise<Shadow>;
  saveShadow(shadow: Shadow): Promise<void>;
  /** The activity log, oldest first, newest last. */
  loadLog(): Promise<LogEntry[]>;
  /** Appends entries and keeps only the newest `LOG_MAX_ENTRIES`. Concurrent calls are applied in order. */
  appendLog(...entries: LogEntry[]): Promise<void>;
  /** Deletes every Reminders key for this user (disconnect, "Log out and erase"). */
  eraseAll(): Promise<void>;
}

/** Creates the typed persistence layer over `store` for one user (§10). */
export function createLinkStore(store: KeyValueStore, userId: string): LinkStore {
  /** Reads `key`, returning `undefined` (after a warning) for a value `guard` rejects. */
  async function read<T>(
    key: ReminderStorageKey,
    guard: (value: unknown) => value is T
  ): Promise<T | undefined> {
    const raw = await store.get<unknown>(remindersKey(userId, key));
    if (raw === undefined) return undefined;
    if (!guard(raw)) {
      const version = isRecord(raw) ? raw.schemaVersion : undefined;
      console.warn(
        `Apple Reminders: ignoring stored "${key}" for this user (schemaVersion ${String(version)}, ` +
          `expected ${LINK_STORE_SCHEMA_VERSION}); using defaults.`
      );
      return undefined;
    }
    return raw;
  }

  // appendLog is a read-modify-write; chaining keeps two quick appends from losing one.
  let logQueue: Promise<void> = Promise.resolve();

  return {
    async loadSettings() {
      const stored = await read('settings', isSettings);
      return stored ?? { ...DEFAULT_SETTINGS, pairings: [] };
    },

    async saveSettings(settings) {
      const value: BridgeSettings = { ...settings, schemaVersion: SETTINGS_SCHEMA_VERSION };
      await store.set(remindersKey(userId, 'settings'), value);
    },

    async loadLinks() {
      const stored = await read('links', isStoredLinks);
      return stored?.links ?? [];
    },

    async saveLinks(links) {
      const value: StoredLinks = { schemaVersion: LINK_STORE_SCHEMA_VERSION, links };
      await store.set(remindersKey(userId, 'links'), value);
    },

    async loadShadow() {
      const stored = await read('shadow', isStoredShadow);
      return stored?.shadow ?? {};
    },

    async saveShadow(shadow) {
      const value: StoredShadow = { schemaVersion: LINK_STORE_SCHEMA_VERSION, shadow };
      await store.set(remindersKey(userId, 'shadow'), value);
    },

    async loadLog() {
      const stored = await read('log', isStoredLog);
      return stored?.entries ?? [];
    },

    appendLog(...entries) {
      const run = logQueue.then(async () => {
        const stored = await read('log', isStoredLog);
        const next = [...(stored?.entries ?? []), ...entries].slice(-LOG_MAX_ENTRIES);
        const value: StoredLog = { schemaVersion: LINK_STORE_SCHEMA_VERSION, entries: next };
        await store.set(remindersKey(userId, 'log'), value);
      });
      // A failed write must not wedge later appends; the caller still sees the rejection.
      logQueue = run.catch(() => {});
      return run;
    },

    async eraseAll() {
      const keys = await store.keys(remindersKeyPrefix(userId));
      for (const key of keys) {
        await store.delete(key);
      }
    }
  };
}
