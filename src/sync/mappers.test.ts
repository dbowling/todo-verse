import { describe, expect, it } from 'vitest';
import type { Importance, Task, UrgencyWindow, Weekday } from '../models/types';
import {
  PROJECT_FIELD_KEYS,
  TAG_FIELD_KEYS,
  TASK_FIELD_KEYS,
  USER_SETTINGS_FIELD_KEYS
} from '../state/fieldDiff';
import type {
  ProjectsResponse,
  TagsResponse,
  TasksResponse,
  UserSettingsResponse
} from './pb-types';
import {
  fromDayField,
  fromImportanceField,
  recordKey,
  fromUrgencyWindowField,
  fromWeekStartsOnField,
  toDayField,
  toImportanceField,
  toProject,
  toRecordFields,
  toTag,
  toTask,
  toUrgencyWindowField,
  toUserSettings,
  toWeekStartsOnField
} from './mappers';

const BASE_SYSTEM = {
  collectionId: 'c1',
  collectionName: 'tasks' as const,
  created: '2026-01-01 00:00:00.000Z',
  updated: '2026-01-02 00:00:00.000Z'
};

function fullTaskRecord(overrides: Partial<TasksResponse> = {}): TasksResponse {
  return {
    ...BASE_SYSTEM,
    id: 'tsk000000000001',
    user: 'usr000000000001',
    name: 'Write report',
    notes: 'Some notes',
    order: 'a0',
    status: 'new',
    when: 'anytime',
    isDeleted: false,
    isInbox: true,
    deadline: '2026-03-15 12:00:00.000Z',
    upcomingAt: '2026-02-01 12:00:00.000Z',
    processedAt: '2026-01-05T00:00:00.000Z',
    deletedAt: '',
    purgedAt: '',
    project: 'prj000000000001',
    tags: ['tag000000000001'],
    subtasks: [{ id: 's1', name: 'sub', isCompleted: false }],
    ...overrides
  } as TasksResponse;
}

function fullProjectRecord(overrides: Partial<ProjectsResponse> = {}): ProjectsResponse {
  return {
    ...BASE_SYSTEM,
    collectionName: 'projects',
    id: 'prj000000000001',
    user: 'usr000000000001',
    name: 'Website',
    notes: 'Project notes',
    order: 'a1',
    status: 'new',
    when: 'someday',
    isDeleted: false,
    deadline: '2026-04-01 12:00:00.000Z',
    upcomingAt: '',
    processedAt: '',
    deletedAt: '',
    purgedAt: '',
    tags: ['tag000000000001'],
    ...overrides
  } as ProjectsResponse;
}

function fullTagRecord(overrides: Partial<TagsResponse> = {}): TagsResponse {
  return {
    ...BASE_SYSTEM,
    collectionName: 'tags',
    id: 'tag000000000001',
    user: 'usr000000000001',
    name: 'Work',
    deletedAt: '',
    ...overrides
  } as TagsResponse;
}

describe('recordKey', () => {
  it('joins collection and id', () => {
    expect(recordKey('tasks', 'abc')).toBe('tasks/abc');
  });
});

describe('toTask / round trip', () => {
  it('maps every field of a full task record', () => {
    const record = fullTaskRecord();
    const task = toTask(record);

    expect(task.kind).toBe('task');
    expect(task.id).toBe(record.id);
    expect(task.name).toBe('Write report');
    expect(task.notes).toBe('Some notes');
    expect(task.order).toBe('a0');
    expect(task.status).toBe('new');
    expect(task.when).toBe('anytime');
    expect(task.isDeleted).toBe(false);
    expect(task.isInbox).toBe(true);
    expect(task.projectId).toBe('prj000000000001');
    expect(task.tagIds).toEqual(['tag000000000001']);
    expect(task.subtasks).toEqual([{ id: 's1', name: 'sub', isCompleted: false }]);
    expect(task.createdAt).toEqual(new Date(record.created));
    expect(task.processedAt).toEqual(new Date(record.processedAt!));
    expect(task.deletedAt).toBeNull();
    // day fields round-trip to their UTC calendar date at local midnight
    expect(task.deadline).toEqual(new Date(2026, 2, 15));
    expect(task.upcomingAt).toEqual(new Date(2026, 1, 1));
  });

  it('maps null/empty variants: no project, no tags, no subtasks, null dates', () => {
    const record = fullTaskRecord({
      project: '',
      tags: [],
      subtasks: null,
      deadline: '',
      upcomingAt: '',
      processedAt: '',
      deletedAt: ''
    });
    const task = toTask(record);
    expect(task.projectId).toBeNull();
    expect(task.tagIds).toEqual([]);
    expect(task.subtasks).toEqual([]);
    expect(task.deadline).toBeNull();
    expect(task.upcomingAt).toBeNull();
    expect(task.processedAt).toBeNull();
    expect(task.deletedAt).toBeNull();
  });

  it('never puts tombstone or server-only fields on the client object', () => {
    const task = toTask(fullTaskRecord({ purgedAt: '2026-01-10 00:00:00.000Z' }));
    expect(task).not.toHaveProperty('purgedAt');
    expect(task).not.toHaveProperty('user');
    expect(task).not.toHaveProperty('updated');
    expect(task).not.toHaveProperty('collectionId');
    expect(task).not.toHaveProperty('collectionName');
  });

  it('client fields round trip through toRecordFields back to the same values', () => {
    const task = toTask(fullTaskRecord());
    const patch: Partial<Task> = {
      name: task.name,
      notes: task.notes,
      order: task.order,
      status: task.status,
      when: task.when,
      isDeleted: task.isDeleted,
      isInbox: task.isInbox,
      deadline: task.deadline,
      upcomingAt: task.upcomingAt,
      processedAt: task.processedAt,
      tagIds: task.tagIds,
      projectId: task.projectId,
      subtasks: task.subtasks
    };
    const fields = toRecordFields('tasks', patch);
    expect(fields.project).toBe('prj000000000001');
    expect(fields.tags).toEqual(['tag000000000001']);
    expect(fields.deadline).toBe('2026-03-15 12:00:00.000Z');
    expect(fields.upcomingAt).toBe('2026-02-01 12:00:00.000Z');
    expect(fields.processedAt).toBe(task.processedAt!.toISOString());
  });
});

describe('toProject', () => {
  it('maps every field of a full project record', () => {
    const record = fullProjectRecord();
    const project = toProject(record);
    expect(project.kind).toBe('project');
    expect(project.name).toBe('Website');
    expect(project.tagIds).toEqual(['tag000000000001']);
    expect(project.deadline).toEqual(new Date(2026, 3, 1));
    expect(project.upcomingAt).toBeNull();
  });

  it('maps null variants', () => {
    const project = toProject(fullProjectRecord({ tags: [], deadline: '' }));
    expect(project.tagIds).toEqual([]);
    expect(project.deadline).toBeNull();
  });
});

describe('toTag', () => {
  it('maps id, name and the area fields; a record without them is not an area', () => {
    expect(toTag(fullTagRecord())).toEqual({
      id: 'tag000000000001',
      name: 'Work',
      isArea: false,
      areaOrder: null
    });
  });
});

describe('toRecordFields', () => {
  it('drops createdAt, kind and id', () => {
    const fields = toRecordFields('tasks', {
      createdAt: new Date(),
      kind: 'task',
      id: 'x',
      name: 'kept'
    });
    expect(fields).toEqual({ name: 'kept' });
  });

  it('maps projectId null to empty string', () => {
    expect(toRecordFields('tasks', { projectId: null })).toEqual({ project: '' });
  });

  it('maps tagIds to tags verbatim', () => {
    expect(toRecordFields('tasks', { tagIds: ['a', 'b'] })).toEqual({ tags: ['a', 'b'] });
  });

  it('maps day fields to UTC-noon strings, and null to empty string', () => {
    expect(toRecordFields('tasks', { deadline: new Date(2026, 5, 20) })).toEqual({
      deadline: '2026-06-20 12:00:00.000Z'
    });
    expect(toRecordFields('tasks', { deadline: null })).toEqual({ deadline: '' });
  });

  it('maps instant fields to ISO strings, and null to empty string', () => {
    const d = new Date('2026-01-05T10:00:00.000Z');
    expect(toRecordFields('tasks', { processedAt: d })).toEqual({ processedAt: d.toISOString() });
    expect(toRecordFields('tasks', { deletedAt: null })).toEqual({ deletedAt: '' });
  });

  it('passes subtasks through as-is', () => {
    const subtasks = [{ id: 's1', name: 'a', isCompleted: true }];
    expect(toRecordFields('tasks', { subtasks })).toEqual({ subtasks });
  });

  it('throws on an unknown client field', () => {
    expect(() => toRecordFields('tasks', { bogus: 1 })).toThrow(/unmapped client field/);
  });

  it('throws when projectId is used for a non-task collection', () => {
    expect(() => toRecordFields('projects', { projectId: 'x' })).toThrow();
  });

  it('every TASK_FIELD_KEYS entry except createdAt/kind/id maps without throwing', () => {
    for (const key of TASK_FIELD_KEYS) {
      if (key === 'createdAt') continue;
      const value =
        key === 'tagIds'
          ? []
          : key === 'subtasks'
            ? []
            : key === 'deadline' ||
                key === 'upcomingAt' ||
                key === 'processedAt' ||
                key === 'deletedAt'
              ? null
              : key === 'projectId'
                ? null
                : key === 'isDeleted' || key === 'isInbox'
                  ? false
                  : 'x';
      expect(() => toRecordFields('tasks', { [key]: value })).not.toThrow();
    }
  });

  it('every PROJECT_FIELD_KEYS entry except createdAt maps without throwing', () => {
    for (const key of PROJECT_FIELD_KEYS) {
      if (key === 'createdAt') continue;
      const value =
        key === 'tagIds'
          ? []
          : key === 'deadline' ||
              key === 'upcomingAt' ||
              key === 'processedAt' ||
              key === 'deletedAt'
            ? null
            : key === 'isDeleted'
              ? false
              : 'x';
      expect(() => toRecordFields('projects', { [key]: value })).not.toThrow();
    }
  });

  it('TAG_FIELD_KEYS (name) maps without throwing', () => {
    for (const key of TAG_FIELD_KEYS) {
      expect(() => toRecordFields('tags', { [key]: 'x' })).not.toThrow();
    }
  });
});

describe('day fields across time zones', () => {
  const cases: Array<[string, Date]> = [
    ['a January morning', new Date(2026, 0, 15, 6, 0, 0)],
    ['a December evening', new Date(2026, 11, 31, 23, 0, 0)]
  ];

  for (const tz of ['Pacific/Kiritimati', 'America/Los_Angeles']) {
    describe(`TZ=${tz}`, () => {
      const prevTz = process.env.TZ;

      it('writes UTC noon and reads back the same local calendar day', () => {
        process.env.TZ = tz;
        try {
          for (const [label, date] of cases) {
            const wire = toDayField(date);
            expect(wire, label).toMatch(/^\d{4}-\d{2}-\d{2} 12:00:00\.000Z$/);
            const back = fromDayField(wire);
            expect(back?.getFullYear(), label).toBe(date.getFullYear());
            expect(back?.getMonth(), label).toBe(date.getMonth());
            expect(back?.getDate(), label).toBe(date.getDate());
          }
        } finally {
          process.env.TZ = prevTz;
        }
      });
    });
  }

  it('toDayField/fromDayField treat empty/null as null', () => {
    expect(toDayField(null)).toBe('');
    expect(fromDayField('')).toBeNull();
    expect(fromDayField(undefined)).toBeNull();
    expect(fromDayField(null)).toBeNull();
  });
});

// E4 (DATA_MODEL.md §5.3): `importance` is an optional select; `""` on the wire is `null` on the client,
// and `null` means "undecided" on purpose (VIEWS_SPEC EM3) — never a default and never `notImportant`.
describe('importance (E4)', () => {
  const values: Importance[] = [null, 'notImportant', 'important', 'committed'];

  it('null <-> "" both ways, every other value verbatim', () => {
    expect(toImportanceField(null)).toBe('');
    expect(fromImportanceField('')).toBeNull();
    for (const value of values) {
      expect(fromImportanceField(toImportanceField(value))).toBe(value);
    }
  });

  it('an unset, missing or unknown value is undecided, not a default', () => {
    expect(fromImportanceField(undefined)).toBeNull();
    expect(fromImportanceField(null)).toBeNull();
    expect(fromImportanceField('urgent')).toBeNull();
  });

  it('records map to tasks and projects, including the empty select PocketBase returns when unset', () => {
    for (const value of values) {
      const wire = toImportanceField(value) as TasksResponse['importance'];
      expect(toTask(fullTaskRecord({ importance: wire })).importance).toBe(value);
      expect(toProject(fullProjectRecord({ importance: wire })).importance).toBe(value);
    }
    // A record from before the field existed has no `importance` key at all.
    const legacy = fullTaskRecord();
    delete (legacy as { importance?: unknown }).importance;
    expect(toTask(legacy).importance).toBeNull();
  });

  it('client -> record -> client round trips every value, for tasks and projects', () => {
    for (const value of values) {
      const taskFields = toRecordFields('tasks', { importance: value });
      expect(taskFields).toEqual({ importance: value ?? '' });
      expect(toTask(fullTaskRecord(taskFields as Partial<TasksResponse>)).importance).toBe(value);

      const projectFields = toRecordFields('projects', { importance: value });
      expect(projectFields).toEqual({ importance: value ?? '' });
      expect(
        toProject(fullProjectRecord(projectFields as Partial<ProjectsResponse>)).importance
      ).toBe(value);
    }
  });

  it('is one of the synced fields', () => {
    expect(TASK_FIELD_KEYS).toContain('importance');
    expect(PROJECT_FIELD_KEYS).toContain('importance');
  });
});

// AF1 (AREAS_AND_OKRS.md §3.6, DATA_MODEL.md §5.3): `tags.areaOrder` is text (`""` <-> `null`), and
// `projects.areaOrder` is a json map where null/absent reads as `{}`.
describe('areas (AF1)', () => {
  it('a tag round trips isArea and areaOrder, with null sent as ""', () => {
    const area = toTag(fullTagRecord({ isArea: true, areaOrder: 'a1' }));
    expect(area).toMatchObject({ isArea: true, areaOrder: 'a1' });
    expect(toRecordFields('tags', { isArea: true, areaOrder: 'a1' })).toEqual({
      isArea: true,
      areaOrder: 'a1'
    });

    const demoted = toRecordFields('tags', { isArea: false, areaOrder: null });
    expect(demoted).toEqual({ isArea: false, areaOrder: '' });
    expect(toTag(fullTagRecord(demoted as Partial<TagsResponse>))).toMatchObject({
      isArea: false,
      areaOrder: null
    });
  });

  it('a project round trips its areaOrder map', () => {
    const areaOrder = { tag000000000001: 'a0', tag000000000002: 'a3' };
    expect(toProject(fullProjectRecord({ areaOrder })).areaOrder).toEqual(areaOrder);
    const fields = toRecordFields('projects', { areaOrder });
    expect(fields).toEqual({ areaOrder });
    expect(toProject(fullProjectRecord(fields as Partial<ProjectsResponse>)).areaOrder).toEqual(
      areaOrder
    );
  });

  it('a missing, null or malformed project areaOrder reads as {}', () => {
    expect(toProject(fullProjectRecord()).areaOrder).toEqual({});
    expect(toProject(fullProjectRecord({ areaOrder: null })).areaOrder).toEqual({});
    expect(toProject(fullProjectRecord({ areaOrder: [] })).areaOrder).toEqual({});
    expect(toProject(fullProjectRecord({ areaOrder: 'a0' })).areaOrder).toEqual({});
    expect(toProject(fullProjectRecord({ areaOrder: { good: 'a0', bad: 3 } })).areaOrder).toEqual({
      good: 'a0'
    });
  });

  it('the new fields are synced fields', () => {
    expect(TAG_FIELD_KEYS).toEqual(expect.arrayContaining(['isArea', 'areaOrder']));
    expect(PROJECT_FIELD_KEYS).toContain('areaOrder');
  });
});

describe('user_settings mapping (PREFERENCES.md §5.2)', () => {
  const WEEKDAYS: Array<[Weekday, string]> = [
    [0, 'sunday'],
    [1, 'monday'],
    [2, 'tuesday'],
    [3, 'wednesday'],
    [4, 'thursday'],
    [5, 'friday'],
    [6, 'saturday']
  ];
  const WINDOWS: Array<[UrgencyWindow, string]> = [
    [1, 'today'],
    [2, '2days'],
    [3, '3days'],
    [7, '7days']
  ];

  function settingsRecord(overrides: Partial<UserSettingsResponse> = {}): UserSettingsResponse {
    return {
      ...BASE_SYSTEM,
      collectionName: 'user_settings',
      id: 'usr000000000001',
      user: 'usr000000000001',
      weekStartsOn: '',
      urgencyWindow: '',
      ...overrides
    } as unknown as UserSettingsResponse;
  }

  it.each(WEEKDAYS)('weekStartsOn %i <-> %s round-trips', (day, name) => {
    expect(toWeekStartsOnField(day)).toBe(name);
    expect(fromWeekStartsOnField(name)).toBe(day);
    expect(toRecordFields('user_settings', { weekStartsOn: day })).toEqual({ weekStartsOn: name });
    expect(toUserSettings(settingsRecord({ weekStartsOn: name as never })).weekStartsOn).toBe(day);
  });

  it.each(WINDOWS)('urgencyWindow %i <-> %s round-trips', (days, name) => {
    expect(toUrgencyWindowField(days)).toBe(name);
    expect(fromUrgencyWindowField(name)).toBe(days);
    expect(toRecordFields('user_settings', { urgencyWindow: days })).toEqual({
      urgencyWindow: name
    });
    expect(toUserSettings(settingsRecord({ urgencyWindow: name as never })).urgencyWindow).toBe(
      days
    );
  });

  it('null <-> "" for both preferences (the default is stored as empty, PE2)', () => {
    expect(toRecordFields('user_settings', { weekStartsOn: null, urgencyWindow: null })).toEqual({
      weekStartsOn: '',
      urgencyWindow: ''
    });
    expect(toUserSettings(settingsRecord())).toEqual({ weekStartsOn: null, urgencyWindow: null });
  });

  it('an unknown server value reads as null (PE3)', () => {
    const record = settingsRecord({
      weekStartsOn: 'someday' as never,
      urgencyWindow: '30days' as never
    });
    expect(toUserSettings(record)).toEqual({ weekStartsOn: null, urgencyWindow: null });
    // An absent field (an older server without it) reads the same way.
    expect(
      toUserSettings({
        ...settingsRecord(),
        weekStartsOn: undefined
      } as unknown as UserSettingsResponse).weekStartsOn
    ).toBeNull();
  });

  it('maps only the fields it is given, so a one-preference update sends one field', () => {
    expect(toRecordFields('user_settings', { urgencyWindow: 2 })).toEqual({
      urgencyWindow: '2days'
    });
  });

  it('throws on an unmapped key, and on a preference key for another collection', () => {
    expect(() => toRecordFields('user_settings', { theme: 'dark' })).toThrow(/unmapped/);
    expect(() => toRecordFields('tasks', { weekStartsOn: 1 })).toThrow(/unmapped/);
  });

  it('USER_SETTINGS_FIELD_KEYS all map without throwing', () => {
    for (const key of USER_SETTINGS_FIELD_KEYS) {
      expect(() => toRecordFields('user_settings', { [key]: null })).not.toThrow();
    }
  });
});
