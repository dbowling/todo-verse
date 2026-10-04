import { describe, expect, it } from 'vitest';
import { AREA_PERSONAL_ID, AREA_WORK_ID, sampleData, withAreas } from '../fixtures/sampleData';
import { resolveFocus } from '../models/focus';
import { MemoryStore } from '../sync/storage/memory';
import {
  createLocalStorageDeviceState,
  areaGroupsKey,
  createMemoryDeviceState,
  focusKey,
  loadCollapsedAreaGroups,
  loadStoredFocus,
  saveCollapsedAreaGroups,
  saveStoredFocus,
  type DeviceState
} from './deviceState';

function fakeStorage(): Storage {
  const data = new Map<string, string>();
  return {
    get length() {
      return data.size;
    },
    clear: () => data.clear(),
    getItem: key => data.get(key) ?? null,
    key: index => [...data.keys()][index] ?? null,
    removeItem: key => void data.delete(key),
    setItem: (key, value) => void data.set(key, value)
  };
}

const stores: Array<[string, () => DeviceState]> = [
  ['memory', () => createMemoryDeviceState()],
  ['localStorage', () => createLocalStorageDeviceState(fakeStorage())],
  ['the sync KeyValueStore', () => new MemoryStore()]
];

describe.each(stores)('Focus persistence over %s', (_name, make) => {
  it('is empty before anything is stored', async () => {
    expect(await loadStoredFocus({ state: make(), userId: 'u1' })).toBeUndefined();
  });

  it('round trips: a "reload" (a new read of the same store) keeps Focus', async () => {
    const state = make();
    await saveStoredFocus({ state, userId: 'u1' }, AREA_WORK_ID);
    expect(await loadStoredFocus({ state, userId: 'u1' })).toBe(AREA_WORK_ID);
    await saveStoredFocus({ state, userId: 'u1' }, 'all');
    expect(await loadStoredFocus({ state, userId: 'u1' })).toBe('all');
  });

  it("is namespaced per user: another user's Focus is separate", async () => {
    const state = make();
    await saveStoredFocus({ state, userId: 'u1' }, AREA_WORK_ID);
    await saveStoredFocus({ state, userId: 'u2' }, AREA_PERSONAL_ID);
    expect(await loadStoredFocus({ state, userId: 'u1' })).toBe(AREA_WORK_ID);
    expect(await loadStoredFocus({ state, userId: 'u2' })).toBe(AREA_PERSONAL_ID);
    expect(await loadStoredFocus({ state, userId: 'u3' })).toBeUndefined();
  });
});

describe('Focus persistence', () => {
  it('stores under toverse.focus.v1.<userId>', async () => {
    const store = new MemoryStore();
    await saveStoredFocus({ state: store, userId: 'u1' }, AREA_WORK_ID);
    expect(focusKey('u1')).toBe('toverse.focus.v1.u1');
    expect(await store.keys('toverse.focus.v1.')).toEqual(['toverse.focus.v1.u1']);
    expect(await store.get(focusKey('u1'))).toBe(AREA_WORK_ID);
  });

  it('ignores a stored value that is not a string', async () => {
    const state = createMemoryDeviceState({ [focusKey('u1')]: { nope: true } });
    expect(await loadStoredFocus({ state, userId: 'u1' })).toBeUndefined();
  });

  it('reads as empty, and does not throw, when the store fails', async () => {
    const broken: DeviceState = {
      get: () => Promise.reject(new Error('boom')),
      set: () => Promise.reject(new Error('boom'))
    };
    expect(await loadStoredFocus({ state: broken, userId: 'u1' })).toBeUndefined();
    await expect(saveStoredFocus({ state: broken, userId: 'u1' }, 'all')).resolves.toBeUndefined();
  });
});

describe('collapsed area groups (AF4)', () => {
  it('lives under its own per-user key and round-trips', async () => {
    expect(areaGroupsKey('u1')).toBe('toverse.areaGroups.v1.u1');
    const state = createMemoryDeviceState();
    const device = { state, userId: 'u1' };
    expect(await loadCollapsedAreaGroups(device)).toEqual([]);
    await saveCollapsedAreaGroups(device, [AREA_WORK_ID]);
    expect(await loadCollapsedAreaGroups(device)).toEqual([AREA_WORK_ID]);
    expect(await loadCollapsedAreaGroups({ state, userId: 'u2' })).toEqual([]);
    expect(await state.get(focusKey('u1'))).toBeUndefined();
  });

  it('ignores a stored value that is not a list of ids, and a store that throws', async () => {
    const odd = createMemoryDeviceState({ [areaGroupsKey('u1')]: { nope: true } });
    expect(await loadCollapsedAreaGroups({ state: odd, userId: 'u1' })).toEqual([]);
    const mixed = createMemoryDeviceState({ [areaGroupsKey('u1')]: ['a', 3, 'b'] });
    expect(await loadCollapsedAreaGroups({ state: mixed, userId: 'u1' })).toEqual(['a', 'b']);
    const broken: DeviceState = {
      get: () => Promise.reject(new Error('boom')),
      set: () => Promise.reject(new Error('boom'))
    };
    expect(await loadCollapsedAreaGroups({ state: broken, userId: 'u1' })).toEqual([]);
    await expect(
      saveCollapsedAreaGroups({ state: broken, userId: 'u1' }, [])
    ).resolves.toBeUndefined();
  });
});

describe('Focus fallback (AE2)', () => {
  const data = withAreas(sampleData);

  it('keeps a focus on an existing area', () => {
    expect(resolveFocus(AREA_WORK_ID, data)).toBe(AREA_WORK_ID);
  });

  it('falls back to All when the area tag is deleted', () => {
    const deleted = { ...data, tags: data.tags.filter(tag => tag.id !== AREA_WORK_ID) };
    expect(resolveFocus(AREA_WORK_ID, deleted)).toBe('all');
  });

  it('falls back to All when the area is demoted to a plain tag', () => {
    const demoted = {
      ...data,
      tags: data.tags.map(tag => (tag.id === AREA_WORK_ID ? { ...tag, isArea: false } : tag))
    };
    expect(resolveFocus(AREA_WORK_ID, demoted)).toBe('all');
  });
});
