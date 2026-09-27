import { describe, expect, it } from 'vitest';
import { devOverrideValue, loadDevOverrides, setDevOverride } from './devOverrides';

// The unit test project runs in a plain Node environment (`vite.config.ts`), so there's no real
// `window`/`localStorage` — an in-memory `Storage` fake stands in, exactly like
// `src/persistence/persistence.test.ts`'s `createMemoryStorage`. `import.meta.env.DEV` is `true` under
// `vitest run` (Vite's default mode is 'test', and DEV is `mode !== 'production'`), so these exercise the
// real read/write path, not the "outside a dev build" no-op branch.

function createMemoryStorage(): Storage {
  const data = new Map<string, string>();
  return {
    getItem: key => data.get(key) ?? null,
    setItem: (key, value) => {
      data.set(key, value);
    },
    removeItem: key => {
      data.delete(key);
    },
    clear: () => data.clear(),
    key: index => Array.from(data.keys())[index] ?? null,
    get length() {
      return data.size;
    }
  } as Storage;
}

describe('devOverrides', () => {
  it('starts empty', () => {
    expect(loadDevOverrides(createMemoryStorage())).toEqual({});
  });

  it('setting "on"/"off" persists and is readable back', () => {
    const storage = createMemoryStorage();
    setDevOverride('view.kanban', 'on', storage);
    expect(loadDevOverrides(storage)).toEqual({ 'view.kanban': true });

    setDevOverride('view.kanban', 'off', storage);
    expect(loadDevOverrides(storage)).toEqual({ 'view.kanban': false });
  });

  it('setting "default" clears the key entirely, not just to false', () => {
    const storage = createMemoryStorage();
    setDevOverride('view.kanban', 'off', storage);
    setDevOverride('view.kanban', 'default', storage);
    const stored = loadDevOverrides(storage);
    expect('view.kanban' in stored).toBe(false);
  });

  it('tracks multiple keys independently', () => {
    const storage = createMemoryStorage();
    setDevOverride('view.kanban', 'on', storage);
    setDevOverride('view.eisenhower', 'off', storage);
    expect(loadDevOverrides(storage)).toEqual({ 'view.kanban': true, 'view.eisenhower': false });
  });

  it('a corrupt stored value is treated as no overrides at all', () => {
    const storage = createMemoryStorage();
    storage.setItem('toverse.flags.dev', 'not json');
    expect(loadDevOverrides(storage)).toEqual({});
  });

  it('a stored non-object value is treated as no overrides at all', () => {
    const storage = createMemoryStorage();
    storage.setItem('toverse.flags.dev', JSON.stringify([1, 2, 3]));
    expect(loadDevOverrides(storage)).toEqual({});
  });

  describe('devOverrideValue', () => {
    it('maps absent -> default, true -> on, false -> off', () => {
      expect(devOverrideValue({}, 'view.kanban')).toBe('default');
      expect(devOverrideValue({ 'view.kanban': true }, 'view.kanban')).toBe('on');
      expect(devOverrideValue({ 'view.kanban': false }, 'view.kanban')).toBe('off');
    });
  });
});
