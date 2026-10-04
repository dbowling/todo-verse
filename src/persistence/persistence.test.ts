import { describe, expect, it, vi } from 'vitest';
import type { Project, Tag, Task, ThingsData } from '../models/types';
import { applyMigrations, CURRENT_SCHEMA_VERSION, type MigrationStep } from './migrations';
import { loadInitialData } from './load';
import { createLocalStorageStore } from './localStorageStore';
import type { Snapshot } from './types';
import { buildSnapshotJson, parseSnapshotJson } from './transfer';
import { EMPTY_USER_SETTINGS } from '../models/preferences';

// In-memory `Storage` fake — the unit test project runs in a Node environment (see `vite.config.ts`),
// so there's no real `localStorage`/`window` to reach for.
function createMemoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    getItem: key => (map.has(key) ? map.get(key)! : null),
    setItem: (key, value) => {
      map.set(key, String(value));
    },
    removeItem: key => {
      map.delete(key);
    },
    clear: () => map.clear(),
    key: index => Array.from(map.keys())[index] ?? null,
    get length() {
      return map.size;
    }
  } as Storage;
}

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 'task-1',
    kind: 'task',
    name: 'Write tests',
    notes: 'Some notes',
    order: 'a0',
    status: 'new',
    when: 'anytime',
    isDeleted: false,
    deadline: new Date('2026-09-19T12:00:00.000Z'),
    upcomingAt: new Date('2026-09-20T12:00:00.000Z'),
    processedAt: new Date('2026-09-21T08:30:00.000Z'),
    deletedAt: null,
    importance: null,
    createdAt: new Date('2026-01-01T12:00:00.000Z'),
    tagIds: ['tag-1'],
    subtasks: [{ id: 'sub-1', name: 'Sub', isCompleted: true }],
    isInbox: false,
    projectId: null,
    ...overrides
  };
}

function makeProject(overrides: Partial<Project> = {}): Project {
  return {
    id: 'project-1',
    kind: 'project',
    name: 'A project',
    notes: '',
    order: 'a0',
    status: 'new',
    when: 'someday',
    isDeleted: true,
    deadline: null,
    upcomingAt: null,
    processedAt: null,
    deletedAt: new Date('2026-09-22T00:00:00.000Z'),
    importance: null,
    createdAt: new Date('2025-12-01T00:00:00.000Z'),
    tagIds: [],
    areaOrder: {},
    ...overrides
  };
}

const tag: Tag = { id: 'tag-1', name: 'Work', isArea: false, areaOrder: null };

function makeData(): ThingsData {
  return {
    tasks: [makeTask()],
    projects: [makeProject()],
    tags: [tag],
    settings: EMPTY_USER_SETTINGS
  };
}

describe('save/load round trip', () => {
  it('round-trips every date field, including nulls, through the localStorage store', () => {
    const store = createLocalStorageStore(createMemoryStorage());
    const data = makeData();

    store.save({ schemaVersion: CURRENT_SCHEMA_VERSION, savedAt: new Date().toISOString(), data });
    const loaded = loadInitialData(store, {
      tasks: [],
      projects: [],
      tags: [],
      settings: EMPTY_USER_SETTINGS
    });

    expect(loaded).toEqual(data);

    const [task] = loaded.tasks;
    expect(task.deadline).toBeInstanceOf(Date);
    expect(task.deadline?.getTime()).toBe(data.tasks[0].deadline?.getTime());
    expect(task.upcomingAt).toBeInstanceOf(Date);
    expect(task.processedAt).toBeInstanceOf(Date);
    expect(task.deletedAt).toBeNull();
    expect(task.createdAt).toBeInstanceOf(Date);

    const [project] = loaded.projects;
    expect(project.deadline).toBeNull();
    expect(project.upcomingAt).toBeNull();
    expect(project.processedAt).toBeNull();
    expect(project.deletedAt).toBeInstanceOf(Date);
    expect(project.deletedAt?.getTime()).toBe(data.projects[0].deletedAt?.getTime());
  });

  it('falls back to the given fallback when nothing is stored yet', () => {
    const store = createLocalStorageStore(createMemoryStorage());
    const fallback = makeData();
    expect(loadInitialData(store, fallback)).toEqual(fallback);
  });
});

describe('migrations', () => {
  it('applies steps in order, oldest to newest, skipping steps at or below the stored version', () => {
    const order: number[] = [];
    const steps: MigrationStep[] = [
      { version: 3, migrate: raw => (order.push(3), raw) },
      { version: 2, migrate: raw => (order.push(2), raw) },
      { version: 1, migrate: raw => (order.push(1), raw) }
    ];

    applyMigrations({ tasks: [], projects: [], tags: [] }, 0, steps);
    expect(order).toEqual([1, 2, 3]);

    order.length = 0;
    applyMigrations({ tasks: [], projects: [], tags: [] }, 2, steps);
    expect(order).toEqual([3]);
  });

  it("threads each step's output into the next step", () => {
    const steps: MigrationStep[] = [
      { version: 1, migrate: raw => ({ ...(raw as object), a: 1 }) },
      { version: 2, migrate: raw => ({ ...(raw as object), b: (raw as { a: number }).a + 1 }) }
    ];
    const result = applyMigrations({}, 0, steps);
    expect(result).toEqual({ a: 1, b: 2 });
  });
});

describe('schema v2: importance (E4)', () => {
  it('upgrades a v1 snapshot: every task and project gets importance null (undecided, EM3)', () => {
    const data = makeData();
    // What a v1 build saved: no `importance` on any record.
    const stripped = JSON.parse(JSON.stringify(data)) as {
      tasks: Array<Record<string, unknown>>;
      projects: Array<Record<string, unknown>>;
    };
    for (const item of [...stripped.tasks, ...stripped.projects]) {
      delete item.importance;
    }
    expect(stripped.tasks.length + stripped.projects.length).toBeGreaterThan(0);

    const storage = createMemoryStorage();
    storage.setItem(
      'toverse.snapshot',
      JSON.stringify({ schemaVersion: 1, savedAt: new Date().toISOString(), data: stripped })
    );
    const loaded = loadInitialData(createLocalStorageStore(storage), {
      tasks: [],
      projects: [],
      tags: [],
      settings: EMPTY_USER_SETTINGS
    });

    expect(loaded.tasks.length).toBe(data.tasks.length);
    for (const item of [...loaded.tasks, ...loaded.projects]) {
      expect(item.importance).toBeNull();
    }
    // Everything else survives untouched.
    expect(loaded.tasks[0].name).toBe(data.tasks[0].name);
    expect(loaded.tasks[0].deadline).toEqual(data.tasks[0].deadline);
  });

  it('keeps an importance that is already there and only touches version 1 snapshots', () => {
    const upgraded = applyMigrations(
      {
        tasks: [{ id: 'a', importance: 'committed' }, { id: 'b' }],
        projects: [{ id: 'p' }],
        tags: []
      },
      1
    );
    expect(upgraded).toEqual({
      tasks: [
        { id: 'a', importance: 'committed' },
        { id: 'b', importance: null }
      ],
      projects: [{ id: 'p', importance: null, areaOrder: {} }],
      tags: [],
      settings: { weekStartsOn: null, urgencyWindow: null }
    });

    const current = { tasks: [{ id: 'a' }], projects: [], tags: [] };
    expect(applyMigrations(current, CURRENT_SCHEMA_VERSION)).toBe(current);
  });
});

describe('schema v3: settings (P2)', () => {
  it('is at least version 3', () => {
    expect(CURRENT_SCHEMA_VERSION).toBeGreaterThanOrEqual(3);
  });

  it('upgrades a v2 snapshot: settings appear with every preference null (unset)', () => {
    const upgraded = applyMigrations({ tasks: [], projects: [], tags: [] }, 2);
    expect(upgraded).toEqual({
      tasks: [],
      projects: [],
      tags: [],
      settings: { weekStartsOn: null, urgencyWindow: null }
    });
  });

  it('leaves settings that are already there alone', () => {
    const settings = { weekStartsOn: 0, urgencyWindow: 3 };
    expect(applyMigrations({ tasks: [], projects: [], tags: [], settings }, 2)).toEqual({
      tasks: [],
      projects: [],
      tags: [],
      settings
    });
  });

  it('loads a saved v2 snapshot with settings all null', () => {
    const store = createLocalStorageStore(createMemoryStorage());
    store.save({
      schemaVersion: 2,
      savedAt: '2026-01-01T00:00:00.000Z',
      data: { tasks: [], projects: [], tags: [] }
    } as unknown as Snapshot);
    const loaded = loadInitialData(store, makeData());
    expect(loaded.tags).toEqual([]); // it loaded the snapshot, not the fallback
    expect(loaded.settings).toEqual({ weekStartsOn: null, urgencyWindow: null });
  });

  it('round-trips set preferences', () => {
    const store = createLocalStorageStore(createMemoryStorage());
    const data = { ...makeData(), settings: { weekStartsOn: 0, urgencyWindow: 7 } as const };
    store.save({ schemaVersion: CURRENT_SCHEMA_VERSION, savedAt: new Date().toISOString(), data });
    expect(loadInitialData(store, makeData()).settings).toEqual(data.settings);
  });
});

describe('corrupt and future snapshots', () => {
  it('backs up and falls back when the stored value is not valid JSON', () => {
    const storage = createMemoryStorage();
    storage.setItem('toverse.snapshot', '{not json');
    const store = createLocalStorageStore(storage);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const fallback = makeData();
    expect(() => loadInitialData(store, fallback)).not.toThrow();
    expect(loadInitialData(store, fallback)).toEqual(fallback);
    expect(storage.getItem('toverse.snapshot.corrupt')).toBe('{not json');
    expect(warn).toHaveBeenCalled();

    warn.mockRestore();
  });

  it('backs up and falls back when the stored value has an unrecognized shape', () => {
    const storage = createMemoryStorage();
    storage.setItem('toverse.snapshot', JSON.stringify({ totally: 'unrelated' }));
    const store = createLocalStorageStore(storage);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const fallback = makeData();
    expect(loadInitialData(store, fallback)).toEqual(fallback);
    expect(storage.getItem('toverse.snapshot.corrupt')).toBe(
      JSON.stringify({ totally: 'unrelated' })
    );
    expect(warn).toHaveBeenCalled();

    warn.mockRestore();
  });

  it('backs up and falls back without throwing on a newer schemaVersion than this build', () => {
    const storage = createMemoryStorage();
    const future: Snapshot & { schemaVersion: number } = {
      schemaVersion: CURRENT_SCHEMA_VERSION + 1,
      savedAt: new Date().toISOString(),
      data: makeData()
    };
    storage.setItem('toverse.snapshot', JSON.stringify(future));
    const store = createLocalStorageStore(storage);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const fallback: ThingsData = {
      tasks: [],
      projects: [],
      tags: [],
      settings: EMPTY_USER_SETTINGS
    };
    expect(() => loadInitialData(store, fallback)).not.toThrow();
    expect(loadInitialData(store, fallback)).toEqual(fallback);
    expect(storage.getItem('toverse.snapshot.corrupt')).toContain(
      '"schemaVersion":' + future.schemaVersion
    );
    expect(warn).toHaveBeenCalled();

    warn.mockRestore();
  });

  it('backs up and falls back without throwing when a migration step throws', () => {
    const storage = createMemoryStorage();
    storage.setItem(
      'toverse.snapshot',
      JSON.stringify({ schemaVersion: 0, savedAt: new Date().toISOString(), data: makeData() })
    );
    const store = createLocalStorageStore(storage);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    const brokenStep: MigrationStep = {
      version: 1,
      migrate: () => {
        throw new Error('boom');
      }
    };

    const fallback = makeData();
    expect(() => loadInitialData(store, fallback, [brokenStep])).not.toThrow();
    expect(loadInitialData(store, fallback, [brokenStep])).toEqual(fallback);
    expect(storage.getItem('toverse.snapshot.corrupt')).not.toBeNull();
    expect(warn).toHaveBeenCalled();

    warn.mockRestore();
  });
});

describe('export/import', () => {
  it('parses what buildSnapshotJson builds back into equivalent ThingsData', () => {
    const data = makeData();
    const json = buildSnapshotJson(data);
    const parsed = parseSnapshotJson(json);
    expect(parsed).toEqual(data);
  });

  it('rejects invalid JSON', () => {
    expect(() => parseSnapshotJson('{not json')).toThrow();
  });

  it('rejects a JSON file with an unrecognized shape', () => {
    expect(() => parseSnapshotJson(JSON.stringify({ hello: 'world' }))).toThrow();
  });

  it('rejects a snapshot with a newer schemaVersion than this build', () => {
    const json = JSON.stringify({
      schemaVersion: CURRENT_SCHEMA_VERSION + 1,
      savedAt: new Date().toISOString(),
      data: makeData()
    });
    expect(() => parseSnapshotJson(json)).toThrow(/newer/);
  });
});

describe('schema v4: areas (AF1)', () => {
  it('is version 4', () => {
    expect(CURRENT_SCHEMA_VERSION).toBe(4);
  });

  it('upgrades a v3 snapshot: tags are not areas, projects get an empty areaOrder', () => {
    const upgraded = applyMigrations(
      {
        tasks: [{ id: 't' }],
        projects: [{ id: 'p' }],
        tags: [{ id: 'g', name: 'Work' }],
        settings: { weekStartsOn: null, urgencyWindow: null }
      },
      3
    );
    expect(upgraded).toEqual({
      tasks: [{ id: 't' }], // tasks have no areaOrder
      projects: [{ id: 'p', areaOrder: {} }],
      tags: [{ id: 'g', name: 'Work', isArea: false, areaOrder: null }],
      settings: { weekStartsOn: null, urgencyWindow: null }
    });
  });

  it('leaves fields that are already there alone', () => {
    const upgraded = applyMigrations(
      {
        tasks: [],
        projects: [{ id: 'p', areaOrder: { g: 'a0' } }],
        tags: [{ id: 'g', name: 'Work', isArea: true, areaOrder: 'a1' }]
      },
      3
    ) as { projects: unknown[]; tags: unknown[] };
    expect(upgraded.projects).toEqual([{ id: 'p', areaOrder: { g: 'a0' } }]);
    expect(upgraded.tags).toEqual([{ id: 'g', name: 'Work', isArea: true, areaOrder: 'a1' }]);
  });

  it('loads a saved v3 snapshot with the new fields filled in', () => {
    const store = createLocalStorageStore(createMemoryStorage());
    const data = JSON.parse(JSON.stringify(makeData())) as {
      projects: Array<Record<string, unknown>>;
      tags: Array<Record<string, unknown>>;
    };
    delete data.projects[0].areaOrder;
    delete data.tags[0].isArea;
    delete data.tags[0].areaOrder;
    store.save({
      schemaVersion: 3,
      savedAt: '2026-01-01T00:00:00.000Z',
      data
    } as unknown as Snapshot);
    const loaded = loadInitialData(store, { ...makeData(), tags: [] });
    expect(loaded.tags).toEqual([tag]);
    expect(loaded.projects[0].areaOrder).toEqual({});
  });
});
