// A shared behavior contract, run against every `KeyValueStore` implementation (`memory.ts`,
// `indexedDb.ts`, and eventually a Tauri store, A5) so they can't silently drift apart. Not itself a
// `*.test.ts` file — `memory.test.ts` and `indexedDb.test.ts` both call `runStoreContractTests` with a
// factory for the store under test.

import { describe, expect, it } from 'vitest';
import type { KeyValueStore } from './types';

export function runStoreContractTests(label: string, makeStore: () => KeyValueStore): void {
  describe(`KeyValueStore contract (${label})`, () => {
    it('get on a missing key resolves undefined', async () => {
      const store = makeStore();
      expect(await store.get('nope')).toBeUndefined();
    });

    it('set then get round trips the value', async () => {
      const store = makeStore();
      await store.set('a', { hello: 'world', n: 3 });
      expect(await store.get('a')).toEqual({ hello: 'world', n: 3 });
    });

    it('set overwrites a previous value at the same key', async () => {
      const store = makeStore();
      await store.set('a', 1);
      await store.set('a', 2);
      expect(await store.get('a')).toBe(2);
    });

    it('delete removes the key', async () => {
      const store = makeStore();
      await store.set('a', 1);
      await store.delete('a');
      expect(await store.get('a')).toBeUndefined();
    });

    it('delete of a missing key does not throw', async () => {
      const store = makeStore();
      await expect(store.delete('nope')).resolves.toBeUndefined();
    });

    it('keys(prefix) returns only matching keys, sorted', async () => {
      const store = makeStore();
      await store.set('user.a.outbox', 1);
      await store.set('user.a.meta', 2);
      await store.set('user.b.outbox', 3);
      expect(await store.keys('user.a.')).toEqual(['user.a.meta', 'user.a.outbox']);
    });

    it('keys(prefix) is empty when nothing matches', async () => {
      const store = makeStore();
      await store.set('user.a.outbox', 1);
      expect(await store.keys('user.z.')).toEqual([]);
    });

    it('mutating a value after set does not change what is stored (no aliasing)', async () => {
      const store = makeStore();
      const value = { units: [1, 2, 3] };
      await store.set('a', value);
      value.units.push(4);
      expect(await store.get('a')).toEqual({ units: [1, 2, 3] });
    });

    it('mutating a value returned by get does not change what is stored (no aliasing)', async () => {
      const store = makeStore();
      await store.set('a', { units: [1, 2, 3] });
      const got = await store.get<{ units: number[] }>('a');
      got?.units.push(4);
      expect(await store.get('a')).toEqual({ units: [1, 2, 3] });
    });
  });
}
