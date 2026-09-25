// In-memory `KeyValueStore`, for unit tests and Storybook. `structuredClone`s on both `set` and `get` so
// a caller can't mutate the stored value by holding a reference to what it passed in or got back — the
// same aliasing hazard a real IndexedDB store (which also clones through structured clone) doesn't have
// either.

import type { KeyValueStore } from './types';

export class MemoryStore implements KeyValueStore {
  private readonly data = new Map<string, unknown>();

  async get<T>(key: string): Promise<T | undefined> {
    if (!this.data.has(key)) {
      return undefined;
    }
    return structuredClone(this.data.get(key)) as T;
  }

  async set<T>(key: string, value: T): Promise<void> {
    this.data.set(key, structuredClone(value));
  }

  async delete(key: string): Promise<void> {
    this.data.delete(key);
  }

  async keys(prefix: string): Promise<string[]> {
    return [...this.data.keys()].filter(key => key.startsWith(prefix)).sort();
  }
}
