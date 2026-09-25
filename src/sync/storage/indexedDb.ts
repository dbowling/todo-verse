// Browser `KeyValueStore` backed by IndexedDB: one object store, out-of-line string keys (the store
// holds no `keyPath` — every `put`/`delete` names its key explicitly, matching `KeyValueStore`'s API).
// Values round-trip through structured clone, same as `structuredClone` in `memory.ts`, so a `Date`
// survives — though in practice sync code only ever stores JSON-safe values (`OutboxUnit`, `MetaState`,
// etc. are all plain JSON already).
//
// `set`/`delete` resolve on the transaction's `complete` event, not the individual request's `success` —
// that's what makes a write durable before this promise resolves (SYNC_DESIGN §4 rule 3: the outbox must
// be written before anything is sent). We ask for `durability: 'strict'` on the transaction where the
// browser supports it (Chrome-family; Safari/Firefox ignore the option and use their own default), which
// forces an fsync-equivalent flush before `complete` fires instead of the relaxed default.

import type { KeyValueStore } from './types';

const STORE_NAME = 'kv';
// U+FFFF sorts after every valid IndexedDB string key of a saner length, so `[prefix, prefix + FFFF)`
// captures "every key that starts with prefix" for `IDBKeyRange.bound`.
const MAX_SUFFIX = '￿';

export class IndexedDbStore implements KeyValueStore {
  private readonly dbName: string;
  private dbPromise: Promise<IDBDatabase> | null = null;

  constructor(dbName = 'toverse') {
    this.dbName = dbName;
  }

  private open(): Promise<IDBDatabase> {
    if (!this.dbPromise) {
      this.dbPromise = new Promise((resolve, reject) => {
        const request = indexedDB.open(this.dbName, 1);
        request.onupgradeneeded = () => {
          request.result.createObjectStore(STORE_NAME);
        };
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
    }
    return this.dbPromise;
  }

  private async transaction(mode: IDBTransactionMode): Promise<{
    tx: IDBTransaction;
    store: IDBObjectStore;
  }> {
    const db = await this.open();
    // `durability` is a TransactionOptions field some engines (Chrome) support and others ignore; passing
    // it is harmless either way, so we don't feature-detect.
    const tx = db.transaction(STORE_NAME, mode, { durability: 'strict' });
    return { tx, store: tx.objectStore(STORE_NAME) };
  }

  /** Resolves with `value` once `tx` commits, rejects on error/abort — the shared plumbing `set` and
   * `delete` need to turn "the request succeeded" into "the write is durable". */
  private static settleOnComplete<T>(tx: IDBTransaction, value: T): Promise<T> {
    return new Promise((resolve, reject) => {
      tx.oncomplete = () => resolve(value);
      tx.onerror = () => reject(tx.error);
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
    });
  }

  async get<T>(key: string): Promise<T | undefined> {
    const { store } = await this.transaction('readonly');
    return new Promise((resolve, reject) => {
      const request = store.get(key);
      request.onsuccess = () => resolve(request.result as T | undefined);
      request.onerror = () => reject(request.error);
    });
  }

  async set<T>(key: string, value: T): Promise<void> {
    const { tx, store } = await this.transaction('readwrite');
    store.put(value, key);
    await IndexedDbStore.settleOnComplete(tx, undefined);
  }

  async delete(key: string): Promise<void> {
    const { tx, store } = await this.transaction('readwrite');
    store.delete(key);
    await IndexedDbStore.settleOnComplete(tx, undefined);
  }

  async keys(prefix: string): Promise<string[]> {
    const { store } = await this.transaction('readonly');
    const range = IDBKeyRange.bound(prefix, prefix + MAX_SUFFIX);
    return new Promise((resolve, reject) => {
      const request = store.getAllKeys(range);
      request.onsuccess = () => resolve((request.result as string[]).sort());
      request.onerror = () => reject(request.error);
    });
  }
}
