import { describe, expect, it } from 'vitest';
import { applyServerRecord, buildReplaceAll } from './overlay';
import type { PendingRecord, PendingView } from './outbox';
import type { MetaState } from './types';
import type { ProjectsResponse, TasksResponse, UserSettingsResponse } from './pb-types';
import type { ThingsData } from '../models/types';
import { EMPTY_USER_SETTINGS } from '../models/preferences';

function emptyMeta(): MetaState {
  return { records: {}, cursor: {}, lastFullSyncAt: null };
}

function fakePending(map: Record<string, PendingRecord>): PendingView {
  return {
    pending: (collection, id) => map[`${collection}/${id}`],
    pendingKeys: () => Object.keys(map)
  };
}

function taskRecord(overrides: Record<string, unknown> = {}): TasksResponse {
  return {
    id: 'tsk000000000001',
    collectionId: 'c1',
    collectionName: 'tasks',
    created: '2026-01-01 00:00:00.000Z',
    updated: '2026-01-02 00:00:00.000Z',
    user: 'usr000000000001',
    name: 'A task',
    notes: '',
    order: 'a0',
    status: 'new',
    when: 'anytime',
    isDeleted: false,
    isInbox: false,
    deadline: '',
    upcomingAt: '',
    processedAt: '',
    deletedAt: '',
    purgedAt: '',
    project: '',
    tags: [],
    subtasks: [] as unknown[],
    ...overrides
  } as unknown as TasksResponse;
}

describe('applyServerRecord: basic upsert', () => {
  it('upserts a live record with no pending edits', () => {
    const { meta, action } = applyServerRecord(emptyMeta(), fakePending({}), 'tasks', taskRecord());
    expect(action).toEqual({
      type: 'upsert',
      upsert: {
        collection: 'tasks',
        record: expect.objectContaining({ id: 'tsk000000000001', name: 'A task' })
      }
    });
    expect(meta.records['tasks/tsk000000000001']).toEqual({
      updated: '2026-01-02 00:00:00.000Z',
      tombstone: false
    });
    expect(meta.cursor.tasks).toBe('2026-01-02 00:00:00.000Z');
  });
});

describe('applyServerRecord: stale guard', () => {
  it('ignores a record whose updated is older than what meta already has, without changing meta', () => {
    const meta: MetaState = {
      records: {
        'tasks/tsk000000000001': { updated: '2026-01-05 00:00:00.000Z', tombstone: false }
      },
      cursor: { tasks: '2026-01-05 00:00:00.000Z' },
      lastFullSyncAt: null
    };
    const stale = taskRecord({ updated: '2026-01-02 00:00:00.000Z' });
    const { meta: nextMeta, action } = applyServerRecord(meta, fakePending({}), 'tasks', stale);
    expect(action).toBeNull();
    expect(nextMeta).toBe(meta);
  });
});

describe('applyServerRecord: echo before response (rebase)', () => {
  it('a server echo of our own write does not revert a newer pending edit', () => {
    // The server's own echo carries the OLD name (from before an even newer local edit was queued);
    // the pending map holds the newest local edit. The overlay must keep the pending field, not the
    // echoed record's.
    const pending = fakePending({
      'tasks/tsk000000000001': {
        create: false,
        tombstone: false,
        fields: { name: 'Newer local name' }
      }
    });
    const echo = taskRecord({ name: 'Older confirmed name', updated: '2026-01-03 00:00:00.000Z' });
    const { action } = applyServerRecord(emptyMeta(), pending, 'tasks', echo);
    expect(action).toMatchObject({
      type: 'upsert',
      upsert: { record: { name: 'Newer local name' } }
    });
  });
});

describe('applyServerRecord: tombstones', () => {
  it('a tombstone with no pending edit becomes a delete', () => {
    const record = taskRecord({ purgedAt: '2026-01-05 00:00:00.000Z' });
    const { meta, action } = applyServerRecord(emptyMeta(), fakePending({}), 'tasks', record);
    expect(action).toEqual({ type: 'delete', collection: 'tasks', id: 'tsk000000000001' });
    expect(meta.records['tasks/tsk000000000001'].tombstone).toBe(true);
  });

  it('a tombstone with a pending create/update keeps the local copy (no action) until it resolves', () => {
    const pending = fakePending({
      'tasks/tsk000000000001': {
        create: false,
        tombstone: false,
        fields: { name: 'still editing' }
      }
    });
    const record = taskRecord({ purgedAt: '2026-01-05 00:00:00.000Z' });
    const { action } = applyServerRecord(emptyMeta(), pending, 'tasks', record);
    expect(action).toBeNull();
  });

  it('a pending tombstone hides a still-live server record', () => {
    const pending = fakePending({
      'tasks/tsk000000000001': {
        create: false,
        tombstone: true,
        fields: { purgedAt: '2026-01-05 00:00:00.000Z' }
      }
    });
    const record = taskRecord(); // live on the server
    const { action } = applyServerRecord(emptyMeta(), pending, 'tasks', record);
    expect(action).toEqual({ type: 'delete', collection: 'tasks', id: 'tsk000000000001' });
  });

  it('after confirm (no more pending), the server tombstone shows through as a delete', () => {
    const record = taskRecord({ purgedAt: '2026-01-05 00:00:00.000Z' });
    const { action } = applyServerRecord(emptyMeta(), fakePending({}), 'tasks', record);
    expect(action).toEqual({ type: 'delete', collection: 'tasks', id: 'tsk000000000001' });
  });
});

describe('buildReplaceAll', () => {
  const local: ThingsData = { tasks: [], projects: [], tags: [], settings: EMPTY_USER_SETTINGS };

  it('excludes tombstones from data but records them in meta', () => {
    const server = {
      tasks: [taskRecord({ purgedAt: '2026-01-05 00:00:00.000Z' })],
      projects: [],
      tags: []
    };
    const { data, meta } = buildReplaceAll(server, fakePending({}), local);
    expect(data.tasks).toHaveLength(0);
    expect(meta.records['tasks/tsk000000000001'].tombstone).toBe(true);
  });

  it('excludes a record with a pending tombstone even though the server has it live', () => {
    const pending = fakePending({
      'tasks/tsk000000000001': {
        create: false,
        tombstone: true,
        fields: { purgedAt: '2026-01-05 00:00:00.000Z' }
      }
    });
    const server = { tasks: [taskRecord()], projects: [], tags: [] };
    const { data } = buildReplaceAll(server, pending, local);
    expect(data.tasks).toHaveLength(0);
  });

  it('a pending create missing from the server is taken from local, with pending fields applied', () => {
    const localWithDraft: ThingsData = {
      tasks: [
        {
          kind: 'task',
          id: 'tsknewdraft000',
          name: 'draft',
          notes: '',
          order: 'a0',
          status: 'new',
          when: 'anytime',
          isDeleted: false,
          isInbox: true,
          projectId: null,
          deadline: null,
          upcomingAt: null,
          processedAt: null,
          deletedAt: null,
          importance: null,
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
          tagIds: [],
          subtasks: []
        }
      ],
      projects: [],
      tags: [],
      settings: EMPTY_USER_SETTINGS
    };
    const pending = fakePending({
      'tasks/tsknewdraft000': { create: true, tombstone: false, fields: { name: 'draft renamed' } }
    });
    const { data } = buildReplaceAll(
      { tasks: [], projects: [], tags: [] },
      pending,
      localWithDraft
    );
    expect(data.tasks).toHaveLength(1);
    expect(data.tasks[0].name).toBe('draft renamed');
    expect(data.tasks[0].createdAt).toEqual(new Date('2026-01-01T00:00:00.000Z'));
  });

  it('a pending importance is read back as the client value: "" is null (undecided, EM3)', () => {
    const local: ThingsData = {
      tasks: [
        {
          kind: 'task',
          id: 'tskimportance0',
          name: 'draft',
          notes: '',
          order: 'a0',
          status: 'new',
          when: 'anytime',
          isDeleted: false,
          isInbox: true,
          projectId: null,
          deadline: null,
          upcomingAt: null,
          processedAt: null,
          deletedAt: null,
          importance: 'important',
          createdAt: new Date('2026-01-01T00:00:00.000Z'),
          tagIds: [],
          subtasks: []
        }
      ],
      projects: [],
      tags: [],
      settings: EMPTY_USER_SETTINGS
    };
    for (const [wire, expected] of [
      ['', null],
      ['committed', 'committed']
    ] as const) {
      const pending = fakePending({
        'tasks/tskimportance0': { create: true, tombstone: false, fields: { importance: wire } }
      });
      const { data } = buildReplaceAll({ tasks: [], projects: [], tags: [] }, pending, local);
      expect(data.tasks[0].importance).toBe(expected);
    }
  });

  it('a pending tag create keeps its area fields, "" areaOrder being null (AF1)', () => {
    const local: ThingsData = {
      tasks: [],
      projects: [],
      tags: [{ id: 'tagarea0000000', name: 'Work', isArea: false, areaOrder: null }],
      settings: EMPTY_USER_SETTINGS
    };
    for (const [wire, expected] of [
      ['a2', 'a2'],
      ['', null]
    ] as const) {
      const pending = fakePending({
        'tags/tagarea0000000': {
          create: true,
          tombstone: false,
          fields: { isArea: true, areaOrder: wire }
        }
      });
      const { data } = buildReplaceAll({ tasks: [], projects: [], tags: [] }, pending, local);
      expect(data.tags[0]).toMatchObject({ isArea: true, areaOrder: expected });
    }
  });

  it('a pending project areaOrder map is kept over the server one (AF7)', () => {
    const pending = fakePending({
      'projects/prj000000000001': {
        create: false,
        tombstone: false,
        fields: { areaOrder: { g1: 'a5' } }
      }
    });
    const record = {
      id: 'prj000000000001',
      collectionId: 'c1',
      collectionName: 'projects',
      created: '2026-01-01 00:00:00.000Z',
      updated: '2026-01-02 00:00:00.000Z',
      user: 'usr000000000001',
      name: 'P',
      notes: '',
      order: 'a0',
      status: 'new',
      when: 'anytime',
      isDeleted: false,
      deadline: '',
      upcomingAt: '',
      processedAt: '',
      deletedAt: '',
      purgedAt: '',
      tags: [],
      areaOrder: { g1: 'a0', g2: 'a0' }
    } as unknown as ProjectsResponse;
    const { action } = applyServerRecord(emptyMeta(), pending, 'projects', record);
    expect(action).toMatchObject({
      type: 'upsert',
      upsert: { collection: 'projects', record: { areaOrder: { g1: 'a5' } } }
    });
  });

  it('a pending create with a day-only field (deadline) reads back the correct local calendar day, far from UTC', () => {
    // UTC+14 (no daylight saving) — the most extreme zone ahead of UTC. A pending `deadline` field is
    // record-shaped, i.e. the UTC-noon wire string (DATA_MODEL §5.4); reading it back with plain
    // `new Date(value)` (a UTC instant) is still the same calendar day in UTC, but in this zone local
    // midnight has already rolled over to the *next* day by the time it's UTC noon the day before, so a
    // naive read would report one day off.
    const prevTz = process.env.TZ;
    process.env.TZ = 'Pacific/Kiritimati';
    try {
      const localWithDraft: ThingsData = {
        tasks: [
          {
            kind: 'task',
            id: 'tskdeadline000',
            name: 'draft',
            notes: '',
            order: 'a0',
            status: 'new',
            when: 'anytime',
            isDeleted: false,
            isInbox: true,
            projectId: null,
            deadline: null,
            upcomingAt: null,
            processedAt: null,
            deletedAt: null,
            importance: null,
            createdAt: new Date(2026, 2, 15),
            tagIds: [],
            subtasks: []
          }
        ],
        projects: [],
        tags: [],
        settings: EMPTY_USER_SETTINGS
      };
      const pending = fakePending({
        'tasks/tskdeadline000': {
          create: true,
          tombstone: false,
          fields: { deadline: '2026-03-15 12:00:00.000Z' } // UTC-noon wire form of March 15
        }
      });
      const { data } = buildReplaceAll(
        { tasks: [], projects: [], tags: [] },
        pending,
        localWithDraft
      );
      expect(data.tasks[0].deadline).toEqual(new Date(2026, 2, 15));
    } finally {
      process.env.TZ = prevTz;
    }
  });

  it('meta cursors are the max updated per collection', () => {
    const server = {
      tasks: [
        taskRecord({ id: 't1', updated: '2026-01-01 00:00:00.000Z' }),
        taskRecord({ id: 't2', updated: '2026-01-09 00:00:00.000Z' })
      ],
      projects: [],
      tags: []
    };
    const { meta } = buildReplaceAll(server, fakePending({}), local);
    expect(meta.cursor.tasks).toBe('2026-01-09 00:00:00.000Z');
  });
});

describe('overlay: ordering — keeps a pending order over the server', () => {
  it('applyServerRecord keeps the pending order field, not the server one', () => {
    const pending = fakePending({
      'tasks/tsk000000000001': { create: false, tombstone: false, fields: { order: 'zzz' } }
    });
    const record = taskRecord({ order: 'a0' });
    const { action } = applyServerRecord(emptyMeta(), pending, 'tasks', record);
    expect(action).toMatchObject({ upsert: { record: { order: 'zzz' } } });
  });
});

describe('user_settings through the overlay (PREFERENCES.md §5.3)', () => {
  const USER_ID = 'usr000000000001';

  function settingsRecord(overrides: Record<string, unknown> = {}): UserSettingsResponse {
    return {
      id: USER_ID,
      collectionId: 'c2',
      collectionName: 'user_settings',
      created: '2026-01-01 00:00:00.000Z',
      updated: '2026-01-02 00:00:00.000Z',
      user: USER_ID,
      weekStartsOn: '',
      urgencyWindow: '',
      ...overrides
    } as unknown as UserSettingsResponse;
  }

  const pendingFields = (fields: Record<string, unknown>) =>
    fakePending({
      [`user_settings/${USER_ID}`]: { create: false, tombstone: false, fields }
    });

  it('upserts the server settings when nothing is pending', () => {
    const { meta, action } = applyServerRecord(
      emptyMeta(),
      fakePending({}),
      'user_settings',
      settingsRecord({ weekStartsOn: 'friday', urgencyWindow: '3days' })
    );
    expect(action).toEqual({
      type: 'upsert',
      upsert: { collection: 'user_settings', record: { weekStartsOn: 5, urgencyWindow: 3 } }
    });
    expect(meta.records[`user_settings/${USER_ID}`]).toEqual({
      updated: '2026-01-02 00:00:00.000Z',
      tombstone: false
    });
  });

  it('keeps a pending preference over a stale server copy, and takes the rest from the server', () => {
    const { action } = applyServerRecord(
      emptyMeta(),
      pendingFields({ weekStartsOn: 'sunday' }),
      'user_settings',
      settingsRecord({ weekStartsOn: 'tuesday', urgencyWindow: '7days' })
    );
    expect(action).toEqual({
      type: 'upsert',
      upsert: { collection: 'user_settings', record: { weekStartsOn: 0, urgencyWindow: 7 } }
    });
  });

  it('a pending reset to the default ("") wins over a server value too', () => {
    const { action } = applyServerRecord(
      emptyMeta(),
      pendingFields({ weekStartsOn: '' }),
      'user_settings',
      settingsRecord({ weekStartsOn: 'tuesday' })
    );
    expect(action).toMatchObject({ upsert: { record: { weekStartsOn: null } } });
  });

  it('ignores a stale settings event like any other record', () => {
    const meta: MetaState = {
      records: {
        [`user_settings/${USER_ID}`]: { updated: '2026-01-05 00:00:00.000Z', tombstone: false }
      },
      cursor: {},
      lastFullSyncAt: null
    };
    const { action } = applyServerRecord(meta, fakePending({}), 'user_settings', settingsRecord());
    expect(action).toBeNull();
  });

  describe('buildReplaceAll', () => {
    const local: ThingsData = {
      tasks: [],
      projects: [],
      tags: [],
      settings: { weekStartsOn: 4, urgencyWindow: null }
    };
    const server = (records: UserSettingsResponse[]) => ({
      tasks: [],
      projects: [],
      tags: [],
      user_settings: records
    });

    it('takes settings from the server record', () => {
      const { data, meta } = buildReplaceAll(
        server([settingsRecord({ weekStartsOn: 'monday' })]),
        fakePending({}),
        local
      );
      expect(data.settings).toEqual({ weekStartsOn: 1, urgencyWindow: null });
      expect(meta.records[`user_settings/${USER_ID}`].tombstone).toBe(false);
      expect(meta.cursor.user_settings).toBe('2026-01-02 00:00:00.000Z');
    });

    it('layers pending fields over the server record', () => {
      const { data } = buildReplaceAll(
        server([settingsRecord({ weekStartsOn: 'monday', urgencyWindow: '2days' })]),
        pendingFields({ weekStartsOn: 'saturday' }),
        local
      );
      expect(data.settings).toEqual({ weekStartsOn: 6, urgencyWindow: 2 });
    });

    it('keeps local.settings unchanged when the server returned no record', () => {
      const { data } = buildReplaceAll(server([]), fakePending({}), local);
      expect(data.settings).toBe(local.settings);
      // Also when the collection is absent from the response entirely.
      const { data: data2 } = buildReplaceAll(
        { tasks: [], projects: [], tags: [] },
        fakePending({}),
        local
      );
      expect(data2.settings).toBe(local.settings);
    });

    it('never reconstructs a pending settings update as a created record', () => {
      const { data } = buildReplaceAll(
        server([]),
        pendingFields({ weekStartsOn: 'sunday' }),
        local
      );
      expect(data.tags).toEqual([]);
      expect(data.settings).toBe(local.settings);
    });
  });
});
