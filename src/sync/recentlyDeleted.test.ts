// Unit tests for §6.1's rules (SYNC_DESIGN.md, B7.3): `listRecentlyDeleted`'s mapping/sort, and
// `buildUndoChanges`'s cascading rules. A minimal fake `PocketBase` — just `collection().getOne`/
// `.getFullList` and `.filter` — is enough, since the actual filter-string construction is PocketBase's own
// query engine (already pinned by `backend/sync_behavior_test.go`), not something this module needs to
// verify itself.

import { describe, expect, it } from 'vitest';
import { buildUndoChanges, listRecentlyDeleted } from './recentlyDeleted';
import type { Collection, ServerRecord } from './types';

type Records = Partial<Record<Collection, Record<string, unknown>>>;

function fakePb(opts: { getOne?: Records; getFullList?: Partial<Record<Collection, unknown[]>> }) {
  return {
    filter: (raw: string) => raw,
    collection(name: Collection) {
      return {
        getOne: async (id: string) => {
          const record = opts.getOne?.[name]?.[id];
          if (!record) throw { status: 404, message: 'not found' };
          return record;
        },
        getFullList: async () => opts.getFullList?.[name] ?? []
      };
    }
  } as unknown as import('pocketbase').default;
}

function task(overrides: Partial<ServerRecord<'tasks'>> & { id: string }): ServerRecord<'tasks'> {
  return {
    name: '',
    purgedAt: '',
    project: '',
    updated: '2026-02-01 00:00:00.000Z',
    ...overrides
  } as ServerRecord<'tasks'>;
}

function project(
  overrides: Partial<ServerRecord<'projects'>> & { id: string }
): ServerRecord<'projects'> {
  return {
    name: '',
    purgedAt: '',
    updated: '2026-02-01 00:00:00.000Z',
    ...overrides
  } as ServerRecord<'projects'>;
}

function tag(overrides: Partial<ServerRecord<'tags'>> & { id: string }): ServerRecord<'tags'> {
  return {
    name: '',
    deletedAt: '',
    updated: '2026-02-01 00:00:00.000Z',
    ...overrides
  } as ServerRecord<'tags'>;
}

const NOW = new Date('2026-02-02T00:00:00.000Z');

describe('listRecentlyDeleted', () => {
  it('maps tasks, projects and tags into entries, newest first', async () => {
    const pb = fakePb({
      getFullList: {
        tasks: [task({ id: 't1', name: 'Old task', purgedAt: '2026-02-01 10:00:00.000Z' })],
        projects: [
          project({ id: 'p1', name: 'Old project', purgedAt: '2026-02-01 12:00:00.000Z' })
        ],
        tags: [tag({ id: 'g1', name: 'Old tag', deletedAt: '2026-02-01 08:00:00.000Z' })]
      }
    });

    const entries = await listRecentlyDeleted(pb, NOW);

    expect(entries.map(e => e.id)).toEqual(['p1', 't1', 'g1']);
    expect(entries[0]).toEqual({
      collection: 'projects',
      id: 'p1',
      name: 'Old project',
      when: '2026-02-01 12:00:00.000Z'
    });
  });

  it('falls back to the id when a record has no name', async () => {
    const pb = fakePb({
      getFullList: { tasks: [task({ id: 't1', name: '', purgedAt: '2026-02-01 10:00:00.000Z' })] }
    });
    const entries = await listRecentlyDeleted(pb, NOW);
    expect(entries[0].name).toBe('t1');
  });

  it('carries a task’s projectId', async () => {
    const pb = fakePb({
      getFullList: {
        tasks: [task({ id: 't1', purgedAt: '2026-02-01 10:00:00.000Z', project: 'p1' })]
      }
    });
    const entries = await listRecentlyDeleted(pb, NOW);
    expect(entries[0].projectId).toBe('p1');
  });
});

describe('buildUndoChanges (§6.1)', () => {
  it('a tag undo only clears deletedAt', async () => {
    const pb = fakePb({});
    const changes = await buildUndoChanges(pb, 'tags', 'g1');
    expect(changes).toEqual([
      { collection: 'tags', op: 'update', id: 'g1', fields: { deletedAt: '' } }
    ]);
  });

  it('a task undo with no project only clears its own purgedAt', async () => {
    const pb = fakePb({
      getOne: { tasks: { t1: task({ id: 't1', purgedAt: '2026-02-01T00:00:00.000Z' }) } }
    });
    const changes = await buildUndoChanges(pb, 'tasks', 't1');
    expect(changes).toEqual([
      { collection: 'tasks', op: 'update', id: 't1', fields: { purgedAt: '' } }
    ]);
  });

  it('a task undo whose project is still purged also restores the project', async () => {
    const pb = fakePb({
      getOne: {
        tasks: { t1: task({ id: 't1', purgedAt: 'x', project: 'p1' }) },
        projects: { p1: project({ id: 'p1', purgedAt: '2026-02-01 10:00:00.000Z' }) }
      }
    });
    const changes = await buildUndoChanges(pb, 'tasks', 't1');
    expect(changes).toEqual([
      { collection: 'tasks', op: 'update', id: 't1', fields: { purgedAt: '' } },
      { collection: 'projects', op: 'update', id: 'p1', fields: { purgedAt: '' } }
    ]);
  });

  it('a task undo whose project is NOT purged leaves the project alone', async () => {
    const pb = fakePb({
      getOne: {
        tasks: { t1: task({ id: 't1', purgedAt: 'x', project: 'p1' }) },
        projects: { p1: project({ id: 'p1', purgedAt: '' }) }
      }
    });
    const changes = await buildUndoChanges(pb, 'tasks', 't1');
    expect(changes).toEqual([
      { collection: 'tasks', op: 'update', id: 't1', fields: { purgedAt: '' } }
    ]);
  });

  it('a project undo also restores every task purged in the same unit', async () => {
    const pb = fakePb({
      getOne: { projects: { p1: project({ id: 'p1', purgedAt: '2026-02-01 10:00:00.000Z' }) } },
      getFullList: {
        tasks: [
          task({ id: 't1', project: 'p1', purgedAt: '2026-02-01 10:00:00.000Z' }),
          task({ id: 't2', project: 'p1', purgedAt: '2026-02-01 10:00:00.000Z' })
        ]
      }
    });
    const changes = await buildUndoChanges(pb, 'projects', 'p1');
    expect(changes).toEqual([
      { collection: 'projects', op: 'update', id: 'p1', fields: { purgedAt: '' } },
      { collection: 'tasks', op: 'update', id: 't1', fields: { purgedAt: '' } },
      { collection: 'tasks', op: 'update', id: 't2', fields: { purgedAt: '' } }
    ]);
  });

  it('a project undo with no matching tasks only restores the project', async () => {
    const pb = fakePb({
      getOne: { projects: { p1: project({ id: 'p1', purgedAt: '2026-02-01 10:00:00.000Z' }) } },
      getFullList: { tasks: [] }
    });
    const changes = await buildUndoChanges(pb, 'projects', 'p1');
    expect(changes).toEqual([
      { collection: 'projects', op: 'update', id: 'p1', fields: { purgedAt: '' } }
    ]);
  });
});
