import { describe, expect, it, vi } from 'vitest';
import { resolveTagConflict } from './tagMerge';
import type { PendingRecord, PendingView } from './outbox';
import type { TagsResponse } from './pb-types';

function fakePending(map: Record<string, PendingRecord>): PendingView {
  return {
    pending: (collection, id) => map[`${collection}/${id}`],
    pendingKeys: () => Object.keys(map)
  };
}

function tag(id: string, name: string): TagsResponse {
  return {
    id,
    collectionId: 'c',
    collectionName: 'tags',
    created: '2026-01-01 00:00:00.000Z',
    updated: '2026-01-01 00:00:00.000Z',
    user: 'usr000000000001',
    name,
    deletedAt: ''
  } as unknown as TagsResponse;
}

describe('resolveTagConflict', () => {
  it('finds the existing tag by trimmed, case-insensitive name, merges and rewrites the outbox', async () => {
    const localId = 'tag_local000001';
    const existing = tag('tag_exist000001', 'Work');
    const pb = {
      collection: () => ({
        getFullList: async () => [existing, tag('tag_other0000001', 'Home')]
      })
    } as unknown as import('pocketbase').default;

    const outbox = fakePending({
      [`tags/${localId}`]: { create: true, tombstone: false, fields: { name: '  work  ' } }
    });
    const mergeTag = vi.fn();
    const rewriteOutboxTag = vi.fn(async () => true);

    const result = await resolveTagConflict(
      { pb, outbox, rewriteOutboxTag, sync: { mergeTag } },
      localId
    );

    expect(result).toEqual({ existingId: existing.id });
    expect(mergeTag).toHaveBeenCalledWith(localId, existing.id);
    expect(rewriteOutboxTag).toHaveBeenCalledWith(localId, existing.id);
    // Merge, then rewrite — rewrite must be awaited before the caller resends (§12 step 3).
    expect(mergeTag.mock.invocationCallOrder[0]).toBeLessThan(
      rewriteOutboxTag.mock.invocationCallOrder[0]
    );
  });

  it('returns null when no live tag matches (nothing safe to do)', async () => {
    const localId = 'tag_local000001';
    const pb = {
      collection: () => ({
        getFullList: async () => [tag('tag_other0000001', 'Home')]
      })
    } as unknown as import('pocketbase').default;
    const outbox = fakePending({
      [`tags/${localId}`]: { create: true, tombstone: false, fields: { name: 'Work' } }
    });
    const result = await resolveTagConflict(
      { pb, outbox, rewriteOutboxTag: vi.fn(async () => false), sync: { mergeTag: vi.fn() } },
      localId
    );
    expect(result).toBeNull();
  });

  it('returns null when the outbox has no pending name for the local id', async () => {
    const pb = {
      collection: () => ({ getFullList: async () => [] })
    } as unknown as import('pocketbase').default;
    const result = await resolveTagConflict(
      {
        pb,
        outbox: fakePending({}),
        rewriteOutboxTag: vi.fn(async () => false),
        sync: { mergeTag: vi.fn() }
      },
      'tag_local000001'
    );
    expect(result).toBeNull();
  });
});
