// `fake-indexeddb/auto` installs a same-process IndexedDB implementation on `globalThis` — needed
// because Vitest's `unit` project runs in Node, which has no native IndexedDB. Imported only here, never
// from non-test code (see B5a_SPEC.md).
import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it } from 'vitest';
import { IndexedDbStore } from './indexedDb';
import { runStoreContractTests } from './storeContract';

let dbCounter = 0;
const stores: IndexedDbStore[] = [];

function freshStore(): IndexedDbStore {
  // A fresh database name per store so tests never see each other's data.
  const store = new IndexedDbStore(`toverse-test-${dbCounter++}`);
  stores.push(store);
  return store;
}

afterEach(() => {
  stores.length = 0;
});

runStoreContractTests('IndexedDbStore', freshStore);

describe('IndexedDbStore persistence', () => {
  it('a value written by one store instance is visible after reopening the same database', async () => {
    const dbName = `toverse-test-reopen-${dbCounter++}`;
    const first = new IndexedDbStore(dbName);
    await first.set('outbox', { units: [{ seq: 1 }] });

    const reopened = new IndexedDbStore(dbName);
    expect(await reopened.get('outbox')).toEqual({ units: [{ seq: 1 }] });
  });

  it('set resolves only once the write transaction has committed', async () => {
    const store = freshStore();
    await store.set('a', 1);
    // A second, independent store instance against a *different* database can't see this — this test is
    // really just confirming `set()`'s promise doesn't resolve early relative to its own transaction, by
    // immediately reading back through the same store and getting the committed value, not `undefined`.
    expect(await store.get('a')).toBe(1);
  });
});
