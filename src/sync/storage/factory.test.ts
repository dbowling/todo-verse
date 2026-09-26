// `createStorage`'s platform selection (A5, SYNC_DESIGN.md §15): Tauri store + Tauri auth store inside the
// native shell, `IndexedDbStore` + the SDK default (`undefined`) otherwise. Mocks `@tauri-apps/api/core`'s
// `isTauri()` (the only thing this module branches on) and `@tauri-apps/plugin-store` (so the Tauri branch
// doesn't need a real Tauri runtime, same approach as `tauriStore.test.ts`).

import 'fake-indexeddb/auto';
import { afterEach, describe, expect, it, vi } from 'vitest';

const isTauriMock = vi.fn(() => false);
vi.mock('@tauri-apps/api/core', () => ({
  isTauri: () => isTauriMock()
}));

class FakeStore {
  readonly data = new Map<string, string>();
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
  async save(): Promise<void> {}
}
const loadMock = vi.fn(async (_path: string, _options?: unknown) => new FakeStore());
vi.mock('@tauri-apps/plugin-store', () => ({
  Store: { load: (path: string, options?: unknown) => loadMock(path, options) }
}));

const { createStorage } = await import('./factory');
const { IndexedDbStore } = await import('./indexedDb');
const { TauriStore } = await import('./tauriStore');

afterEach(() => {
  isTauriMock.mockReset();
  isTauriMock.mockReturnValue(false);
  loadMock.mockClear();
});

describe('createStorage', () => {
  it('picks IndexedDbStore and the SDK default auth store outside Tauri', async () => {
    isTauriMock.mockReturnValue(false);
    const { store, authStore } = await createStorage();
    expect(store).toBeInstanceOf(IndexedDbStore);
    expect(authStore).toBeUndefined();
  });

  it('picks TauriStore and a Tauri-backed auth store inside Tauri', async () => {
    isTauriMock.mockReturnValue(true);
    const { store, authStore } = await createStorage();
    expect(store).toBeInstanceOf(TauriStore);
    expect(authStore).toBeDefined();
    // The auth store adapter (`tauriAuthStore.ts`) has its own dedicated tests; here we only need to know
    // it's the Tauri-backed one and it starts signed out against a fresh store.
    expect(authStore!.token).toBe('');
  });
});
