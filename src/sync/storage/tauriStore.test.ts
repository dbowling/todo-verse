// `TauriStore` (A5) against a mocked `@tauri-apps/plugin-store` — there's no real Tauri runtime in the
// Vitest `unit` project, so this fakes the plugin's `Store` class with an in-memory, path-keyed map (the
// real plugin keeps one native-side store per path, so two `TauriStore`s opened with the same path see the
// same data — the reopening test below exercises exactly that, matching `indexedDb.test.ts`'s equivalent).
// Values round-trip through `JSON.stringify`/`JSON.parse` in the fake, the same way they'd cross the real
// plugin's IPC boundary, so `storeContract.ts`'s aliasing tests hold here too.

import { afterEach, describe, expect, it, vi } from 'vitest';
import { runStoreContractTests } from './storeContract';
import { TauriStore } from './tauriStore';

interface FakeStoreOptions {
  autoSave?: boolean | number;
}

class FakeStore {
  readonly data = new Map<string, string>();
  readonly options: FakeStoreOptions | undefined;
  /** When `true`, `save()` doesn't resolve on its own — a resolver is pushed to `pendingSaves` for the
   * test to trigger manually, so the ordering test can prove `TauriStore.set`/`delete` really wait on it. */
  saveDelayed = false;
  readonly pendingSaves: Array<() => void> = [];
  saveCallCount = 0;

  constructor(options: FakeStoreOptions | undefined) {
    this.options = options;
  }

  async get<T>(key: string): Promise<T | undefined> {
    const raw = this.data.get(key);
    return raw === undefined ? undefined : (JSON.parse(raw) as T);
  }

  async set(key: string, value: unknown): Promise<void> {
    this.data.set(key, JSON.stringify(value));
  }

  async delete(key: string): Promise<boolean> {
    return this.data.delete(key);
  }

  async keys(): Promise<string[]> {
    return [...this.data.keys()];
  }

  async save(): Promise<void> {
    this.saveCallCount++;
    if (!this.saveDelayed) return;
    await new Promise<void>(resolve => {
      this.pendingSaves.push(resolve);
    });
  }
}

const fakeStoresByPath = new Map<string, FakeStore>();
const loadMock = vi.fn(async (path: string, options?: FakeStoreOptions) => {
  let store = fakeStoresByPath.get(path);
  if (!store) {
    store = new FakeStore(options);
    fakeStoresByPath.set(path, store);
  }
  return store;
});

vi.mock('@tauri-apps/plugin-store', () => ({
  Store: { load: (path: string, options?: FakeStoreOptions) => loadMock(path, options) }
}));

let pathCounter = 0;
function freshPath(): string {
  return `contract-${pathCounter++}.json`;
}

afterEach(() => {
  fakeStoresByPath.clear();
  loadMock.mockClear();
});

runStoreContractTests('TauriStore', () => new TauriStore(freshPath()));

describe('TauriStore', () => {
  it('opens the store with autoSave disabled, so this layer controls durability', async () => {
    const path = freshPath();
    await new TauriStore(path).get('anything');
    expect(loadMock).toHaveBeenCalledWith(path, { autoSave: false });
  });

  it('a value written by one TauriStore is visible from another opened with the same path', async () => {
    const path = freshPath();
    const first = new TauriStore(path);
    await first.set('outbox', { units: [{ seq: 1 }] });

    const reopened = new TauriStore(path);
    expect(await reopened.get('outbox')).toEqual({ units: [{ seq: 1 }] });
  });

  it('keys(prefix) only returns keys under that store’s path', async () => {
    const path = freshPath();
    const store = new TauriStore(path);
    await store.set('user.a.outbox', 1);
    await store.set('user.a.meta', 2);
    await store.set('user.b.outbox', 3);
    expect(await store.keys('user.a.')).toEqual(['user.a.meta', 'user.a.outbox']);
  });

  it('set does not resolve before the underlying store’s save() completes', async () => {
    const path = freshPath();
    const store = new TauriStore(path);
    // Force the store open so a FakeStore instance exists in the map for this path.
    await store.get('warm-up');
    const fake = fakeStoresByPath.get(path)!;
    fake.saveDelayed = true;

    let resolved = false;
    const setPromise = store.set('a', 1).then(() => {
      resolved = true;
    });

    // Give the promise chain every chance to resolve early if `set()` didn't actually await `save()`.
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(resolved).toBe(false);
    expect(fake.pendingSaves).toHaveLength(1);

    fake.pendingSaves.shift()!();
    await setPromise;
    expect(resolved).toBe(true);
    // The value itself was already applied to the underlying store before `save()` was even called.
    expect(await fake.get('a')).toBe(1);
  });

  it('delete does not resolve before the underlying store’s save() completes', async () => {
    const path = freshPath();
    const store = new TauriStore(path);
    await store.set('a', 1);
    const fake = fakeStoresByPath.get(path)!;
    fake.saveDelayed = true;

    let resolved = false;
    const deletePromise = store.delete('a').then(() => {
      resolved = true;
    });

    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    expect(resolved).toBe(false);
    expect(fake.pendingSaves).toHaveLength(1);

    fake.pendingSaves.shift()!();
    await deletePromise;
    expect(resolved).toBe(true);
  });
});
