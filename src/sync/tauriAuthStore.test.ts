// `createTauriAuthStore` (A5, SYNC_DESIGN.md §13) against the in-memory `MemoryStore` — it only needs a
// plain `KeyValueStore`, so there's nothing Tauri-specific to mock here (unlike `tauriStore.test.ts`).

import type { AuthRecord } from 'pocketbase';
import { describe, expect, it } from 'vitest';
import { MemoryStore } from './storage/memory';
import { AUTH_STORE_KEY, createTauriAuthStore } from './tauriAuthStore';

/** A minimal `AuthRecord` (`RecordModel`) — just enough fields for `authStore.record` round-tripping. */
function fakeRecord(id: string, email: string): AuthRecord {
  return { id, email, collectionId: 'users', collectionName: 'users' } as AuthRecord;
}

/** A minimal JWT-shaped token (header.payload.signature, base64url) so `authStore.isValid` — which reads
 * the `exp` claim, not just presence of a token — reflects what a real PocketBase token would. The
 * signature part is never checked client-side. */
function fakeToken(expiresInSeconds: number): string {
  const payload = { exp: Math.floor(Date.now() / 1000) + expiresInSeconds };
  const encoded = Buffer.from(JSON.stringify(payload)).toString('base64url');
  return `header.${encoded}.sig`;
}

describe('createTauriAuthStore', () => {
  it('starts signed out when nothing is stored yet', async () => {
    const store = new MemoryStore();
    const authStore = await createTauriAuthStore(store);
    expect(authStore.token).toBe('');
    expect(authStore.record).toBeNull();
    expect(authStore.isValid).toBe(false);
  });

  it('restores a previously-saved token/record before this resolves (no async race)', async () => {
    const store = new MemoryStore();
    const record = fakeRecord('user1', 'dev@toverse.test');
    const token = fakeToken(3600);
    await store.set(AUTH_STORE_KEY, JSON.stringify({ token, record }));

    const authStore = await createTauriAuthStore(store);

    // No further awaiting needed — the whole point of A5's adapter is that the caller can read these
    // synchronously right after `createTauriAuthStore` resolves (`SyncedApp.boot()` reads
    // `pb.authStore.record?.id` immediately).
    expect(authStore.token).toBe(token);
    expect(authStore.record).toEqual(record);
    expect(authStore.isValid).toBe(true);
  });

  it('leaves the store signed out when the saved value is corrupt JSON', async () => {
    const store = new MemoryStore();
    await store.set(AUTH_STORE_KEY, 'not json');

    const authStore = await createTauriAuthStore(store);

    expect(authStore.token).toBe('');
    expect(authStore.record).toBeNull();
  });

  it('save() persists the new token/record to the store', async () => {
    const store = new MemoryStore();
    const authStore = await createTauriAuthStore(store);

    const record = fakeRecord('user2', 'someone@toverse.test');
    const token = fakeToken(3600);
    authStore.save(token, record);
    // `AsyncAuthStore.save()` sets the in-memory state synchronously but persists asynchronously through
    // its own internal queue — give it a tick to flush before asserting the durable write landed.
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(authStore.token).toBe(token);
    const stored = await store.get<string>(AUTH_STORE_KEY);
    expect(stored && JSON.parse(stored)).toEqual({ token, record });
  });

  it('clear() removes the stored value and signs out', async () => {
    const store = new MemoryStore();
    const token = fakeToken(3600);
    await store.set(AUTH_STORE_KEY, JSON.stringify({ token, record: { id: 'user3' } }));
    const authStore = await createTauriAuthStore(store);
    expect(authStore.isValid).toBe(true);

    authStore.clear();
    await new Promise(resolve => setTimeout(resolve, 0));

    expect(authStore.token).toBe('');
    expect(authStore.record).toBeNull();
    expect(await store.get(AUTH_STORE_KEY)).toBeUndefined();
  });

  it('survives "quitting the app": a fresh createTauriAuthStore against the same store sees the saved token', async () => {
    const store = new MemoryStore();
    const first = await createTauriAuthStore(store);
    const record = fakeRecord('user4', 'dev@toverse.test');
    const token = fakeToken(3600);
    first.save(token, record);
    await new Promise(resolve => setTimeout(resolve, 0));

    // Simulates the app quitting and relaunching: a brand new adapter against the same durable store.
    const second = await createTauriAuthStore(store);
    expect(second.token).toBe(token);
    expect(second.record).toEqual(record);
    expect(second.isValid).toBe(true);
  });
});
