// A headless "device" for the §17.2 integration scenarios: holds `ThingsData`, applies the reducer
// directly (no React, no DOM), and drives a real `SyncEngine` through exactly the contract
// `ThingsProvider` uses — `onLocalChange`/`onDataChange` out, a `ThingsSync` handle in — so two `Device`s
// against the same `test/pbServer.ts` server behave like two independent app instances. Nothing here
// bypasses the engine: every local action goes through `dispatch` → `diffThingsData` →
// `engine.onLocalChange`, exactly like `ThingsProvider`'s effect does.

import type PocketBase from 'pocketbase';
import { createActions, type ThingsActions } from '../../state/actions';
import { diffThingsData, type Change } from '../../state/diff';
import { generateId } from '../../state/id';
import { REMOTE_ACTION_TYPES, reducer, type Action } from '../../state/reducer';
import type { ThingsSync } from '../../state/ThingsProvider';
import type { ThingsData, View } from '../../models/types';
import { SyncEngine, type SyncEngineOptions } from '../engine';
import { MemoryStore } from '../storage/memory';
import type { KeyValueStore } from '../storage/types';
import { EMPTY_USER_SETTINGS } from '../../models/preferences';

const EMPTY_DATA: ThingsData = { tasks: [], projects: [], tags: [], settings: EMPTY_USER_SETTINGS };

export interface DeviceOptions {
  pb: PocketBase;
  userId: string;
  store?: KeyValueStore;
  view?: View;
  /** Initial `data` — for the "crash safety" scenario, where a second `Device` opens the same store as if
   * it had reloaded the cache a real app would have written. Defaults to empty (fresh sign-in). */
  initialData?: ThingsData;
  /** Everything `SyncEngine` itself takes besides `pb`/`store`/`userId`/`sync`/`getLocalData`, which this
   * harness always supplies. */
  engine?: Partial<Omit<SyncEngineOptions, 'pb' | 'store' | 'userId' | 'sync' | 'getLocalData'>>;
}

export class Device {
  data: ThingsData;
  readonly engine: SyncEngine;
  readonly actions: ThingsActions;
  private view: View;

  constructor(options: DeviceOptions) {
    this.data = options.initialData ?? EMPTY_DATA;
    this.view = options.view ?? 'inbox';

    const sync: ThingsSync = {
      applyRemoteUpsert: upsert =>
        this.dispatch({ type: 'APPLY_REMOTE_UPSERT', ...upsert } as Action),
      applyRemoteDelete: (collection, id) =>
        this.dispatch({ type: 'APPLY_REMOTE_DELETE', collection, id }),
      replaceAll: data => this.dispatch({ type: 'REPLACE_ALL', data }),
      mergeTag: (fromId, toId) => this.dispatch({ type: 'MERGE_TAG', fromId, toId })
    };

    this.engine = new SyncEngine({
      pb: options.pb,
      store: options.store ?? new MemoryStore(),
      userId: options.userId,
      sync,
      getLocalData: () => this.data,
      ...options.engine
    });

    this.actions = createActions(
      action => this.dispatch(action),
      () => this.data,
      () => this.view,
      view => {
        this.view = view;
      }
    );
  }

  /** Mirrors `ThingsProvider`'s `dispatch`: commits the reducer, and — for a local-origin action only —
   * feeds the diff to `onLocalChange`; every commit (local or remote) also feeds `onDataChange`. Awaiting
   * `onLocalChange` isn't possible from inside a synchronous dispatch (React can't either — its effect
   * fires after commit), so `enqueueDurable` lets a test await the same durability guarantee explicitly
   * when it needs to (§4 rule 3). */
  private dispatch(action: Action): void {
    const prev = this.data;
    const next = reducer(prev, action);
    if (next === prev) return;
    this.data = next;

    const isRemote = REMOTE_ACTION_TYPES.has(action.type);
    if (!isRemote) {
      const changes = diffThingsData(prev, next);
      if (changes.length > 0) {
        this.pendingLocalChange = this.engine.onLocalChange({ action, changes, prev, next });
      }
    }
    this.engine.onDataChange(next, isRemote ? 'remote' : 'local');
  }

  private pendingLocalChange: Promise<void> | null = null;

  /** Awaits the durable outbox write from the most recent local action, if any — for a test that needs
   * §4 rule 3's guarantee before proceeding (e.g. "crash" right after an enqueue resolves). Most scenarios
   * don't need this: it's fine to just wait for convergence via `waitFor`. */
  async flushDurability(): Promise<void> {
    await this.pendingLocalChange;
  }

  /** Bypasses `actions`/the reducer to enqueue a change for a record this device doesn't have locally —
   * the quarantine scenario (§17.2 item 7) needs to send a write for another user's (or otherwise
   * nonexistent, from this device's point of view) record id, which no real UI action can produce. */
  async enqueueRawChange(actionType: string, changes: Change[]): Promise<void> {
    await this.engine.onLocalChange({
      action: { type: actionType } as unknown as Action,
      changes,
      prev: this.data,
      next: this.data
    });
  }

  async start(): Promise<void> {
    await this.engine.start();
  }

  async stop(): Promise<void> {
    await this.engine.stop();
  }
}

/** Polls `check` every `intervalMs` until it returns truthy or `timeoutMs` elapses (throwing the last
 * error/failure). Integration tests wait on real network + real timers, so this — not fake timers — is how
 * they observe convergence. */
export async function waitFor<T>(
  check: () => T | Promise<T>,
  {
    timeoutMs = 10000,
    intervalMs = 50,
    message
  }: { timeoutMs?: number; intervalMs?: number; message?: string } = {}
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  let lastError: unknown;
  for (;;) {
    try {
      const result = await check();
      if (result) return result;
    } catch (error) {
      lastError = error;
    }
    if (Date.now() >= deadline) {
      throw new Error(
        `waitFor timed out after ${timeoutMs}ms${message ? `: ${message}` : ''}${
          lastError ? `\nlast error: ${String(lastError)}` : ''
        }`
      );
    }
    await new Promise(resolve => setTimeout(resolve, intervalMs));
  }
}

/** A fresh id in the same shape the app generates (`src/state/id.ts`), for scenarios that need to name a
 * record before creating it (e.g. an update aimed at a nonexistent/foreign id). */
export { generateId };
