import { describe, expect, it, vi } from 'vitest';
import { createFeatureFlagsSource, mergeFlagRecords } from './pocketbase';
import { MemoryStore } from '../../sync/storage/memory';
import { syncKey } from '../../sync/storage/types';
import type { FeatureFlagsResponse, UserFeatureFlagsResponse } from '../../sync/pb-types';

const USER = 'usr000000000001';

function flagRecord(
  id: string,
  key: string,
  enabled: boolean,
  meta: { userOptIn?: boolean; title?: string; details?: string } = {}
): FeatureFlagsResponse {
  return {
    id,
    key,
    enabled,
    description: '',
    ...meta,
    created: '2026-01-01 00:00:00.000Z',
    updated: '2026-01-01 00:00:00.000Z',
    collectionId: 'c',
    collectionName: 'feature_flags'
  } as FeatureFlagsResponse;
}

function userFlagRecord(id: string, flagId: string, enabled: boolean): UserFeatureFlagsResponse {
  return {
    id,
    flag: flagId,
    user: USER,
    enabled,
    created: '2026-01-01 00:00:00.000Z',
    updated: '2026-01-01 00:00:00.000Z',
    collectionId: 'c',
    collectionName: 'user_feature_flags'
  } as UserFeatureFlagsResponse;
}

describe('mergeFlagRecords', () => {
  it('maps system defaults by key, ignoring keys the registry does not know about', () => {
    const { system } = mergeFlagRecords(
      [flagRecord('f1', 'view.kanban', true), flagRecord('f2', 'view.unknown', true)],
      []
    );
    expect(system).toEqual({ 'view.kanban': true });
  });

  it('resolves a user override by joining the flag relation id to its key', () => {
    const flags = [flagRecord('f1', 'view.kanban', false)];
    const { user } = mergeFlagRecords(flags, [userFlagRecord('u1', 'f1', true)]);
    expect(user).toEqual({ 'view.kanban': true });
  });

  it('ignores a user override whose flag id does not resolve to a registered key', () => {
    const { user } = mergeFlagRecords([], [userFlagRecord('u1', 'nonexistent', true)]);
    expect(user).toEqual({});
  });

  it('passes through userOptIn/title/details as meta, keyed by the flag key (F6)', () => {
    const { meta } = mergeFlagRecords(
      [
        flagRecord('f1', 'view.kanban', false, {
          userOptIn: true,
          title: 'Board view',
          details: 'See your to-dos as columns.'
        }),
        flagRecord('f2', 'view.eisenhower', false)
      ],
      []
    );
    expect(meta).toEqual({
      'view.kanban': {
        userOptIn: true,
        title: 'Board view',
        details: 'See your to-dos as columns.'
      },
      'view.eisenhower': {}
    });
  });
});

function createFakePb(
  overrides: { flags?: unknown[]; userFlags?: unknown[]; fail?: boolean } = {}
) {
  const subs = {
    feature_flags: [] as Array<() => void>,
    user_feature_flags: [] as Array<() => void>
  };
  return {
    pb: {
      collection(name: 'feature_flags' | 'user_feature_flags') {
        return {
          getFullList: async () => {
            if (overrides.fail) throw new Error('offline');
            return name === 'feature_flags' ? (overrides.flags ?? []) : (overrides.userFlags ?? []);
          },
          subscribe: async (_topic: string, cb: () => void) => {
            subs[name].push(cb);
            return async () => {
              subs[name] = subs[name].filter(fn => fn !== cb);
            };
          }
        };
      }
    } as unknown as import('pocketbase').default,
    fireRealtime(collection: 'feature_flags' | 'user_feature_flags') {
      subs[collection].forEach(cb => cb());
    }
  };
}

describe('createFeatureFlagsSource', () => {
  it('loads the cache immediately (offline start), then applies a fresh fetch on top', async () => {
    const store = new MemoryStore();
    await store.set(syncKey(USER, 'flags'), {
      schemaVersion: 2,
      fetchedAt: '2026-01-01T00:00:00.000Z',
      system: { 'view.kanban': true },
      user: {},
      meta: { 'view.kanban': { userOptIn: true, title: 'Board view', details: '…' } }
    });
    const { pb } = createFakePb({ flags: [flagRecord('f1', 'view.kanban', false)] });
    const onValues = vi.fn();
    const source = createFeatureFlagsSource({
      pb,
      store,
      userId: USER,
      onConnect: () => () => {},
      onValues
    });

    await source.start();

    expect(onValues.mock.calls[0][0]).toEqual({
      system: { 'view.kanban': true },
      user: {},
      meta: { 'view.kanban': { userOptIn: true, title: 'Board view', details: '…' } }
    });
    expect(onValues.mock.calls.at(-1)?.[0]).toEqual({
      system: { 'view.kanban': false },
      user: {},
      meta: { 'view.kanban': {} }
    });
    await source.stop();
  });

  it('a failed fetch leaves the cached values in place instead of throwing', async () => {
    const store = new MemoryStore();
    await store.set(syncKey(USER, 'flags'), {
      schemaVersion: 2,
      fetchedAt: '2026-01-01T00:00:00.000Z',
      system: { 'view.kanban': true },
      user: {},
      meta: {}
    });
    const { pb } = createFakePb({ fail: true });
    const onValues = vi.fn();
    const source = createFeatureFlagsSource({
      pb,
      store,
      userId: USER,
      onConnect: () => () => {},
      onValues
    });

    await expect(source.start()).resolves.toBeUndefined();
    expect(onValues).toHaveBeenCalledTimes(1);
    expect(onValues).toHaveBeenCalledWith({ system: { 'view.kanban': true }, user: {}, meta: {} });
    await source.stop();
  });

  it('refetches on every onConnect call, exactly like data sync recovering from PB_CONNECT', async () => {
    const { pb } = createFakePb({ flags: [flagRecord('f1', 'view.kanban', false)] });
    const store = new MemoryStore();
    const onValues = vi.fn();
    const connectListenerRef: { current: (() => void) | null } = { current: null };
    const source = createFeatureFlagsSource({
      pb,
      store,
      userId: USER,
      onConnect: listener => {
        connectListenerRef.current = listener;
        return () => {
          connectListenerRef.current = null;
        };
      },
      onValues
    });

    await source.start();
    expect(onValues).toHaveBeenCalledTimes(1);

    connectListenerRef.current?.();
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(onValues).toHaveBeenCalledTimes(2);

    await source.stop();
  });

  it('refetches on a realtime event from either collection', async () => {
    const { pb, fireRealtime } = createFakePb({ flags: [flagRecord('f1', 'view.kanban', false)] });
    const store = new MemoryStore();
    const onValues = vi.fn();
    const source = createFeatureFlagsSource({
      pb,
      store,
      userId: USER,
      onConnect: () => () => {},
      onValues
    });

    await source.start();
    expect(onValues).toHaveBeenCalledTimes(1);

    fireRealtime('user_feature_flags');
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(onValues).toHaveBeenCalledTimes(2);
  });

  it('caches the fetched merge under the namespaced flags key', async () => {
    const store = new MemoryStore();
    const { pb } = createFakePb({ flags: [flagRecord('f1', 'view.kanban', true)] });
    const source = createFeatureFlagsSource({
      pb,
      store,
      userId: USER,
      onConnect: () => () => {},
      onValues: () => {}
    });

    await source.start();
    const cached = await store.get<{ system: Record<string, boolean> }>(syncKey(USER, 'flags'));
    expect(cached?.system).toEqual({ 'view.kanban': true });
  });
});
