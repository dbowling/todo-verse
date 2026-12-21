import { addDays, subDays } from 'date-fns';
import { describe, expect, it } from 'vitest';
import type { Project, Task, ThingsData } from '../../models/types';
import { AREA_WORK_ID, sampleData, withAreas } from '../../fixtures/sampleData';
import { isInFocus } from '../../models/focus';
import { BOARD_COLUMN_IDS, groupIntoColumns } from './boardColumns';
import { EMPTY_USER_SETTINGS } from '../../models/preferences';

const now = new Date();

function task(overrides: Partial<Task>): Task {
  return {
    id: 'tsk000000000000',
    kind: 'task',
    name: 'Task',
    notes: '',
    order: 'a0',
    status: 'new',
    when: 'anytime',
    isDeleted: false,
    deadline: null,
    upcomingAt: null,
    processedAt: null,
    deletedAt: null,
    importance: null,
    createdAt: now,
    tagIds: [],
    subtasks: [],
    isInbox: false,
    projectId: null,
    ...overrides
  };
}

function project(overrides: Partial<Project>): Project {
  return {
    id: 'prj000000000000',
    kind: 'project',
    name: 'Project',
    notes: '',
    order: 'a0',
    status: 'new',
    when: 'anytime',
    isDeleted: false,
    deadline: null,
    upcomingAt: null,
    processedAt: null,
    deletedAt: null,
    importance: null,
    createdAt: now,
    tagIds: [],
    areaOrder: {},
    ...overrides
  };
}

describe('groupIntoColumns', () => {
  it('returns exactly the six columns, in VIEWS_SPEC.md §1.1 order', () => {
    const columns = groupIntoColumns(sampleData, now);
    expect(columns.map(column => column.id)).toEqual(BOARD_COLUMN_IDS);
    expect(BOARD_COLUMN_IDS).toEqual(['inbox', 'today', 'upcoming', 'anytime', 'someday', 'done']);
  });

  it('puts every item in exactly one column (disjointness, KB1)', () => {
    const columns = groupIntoColumns(sampleData, now);
    const seen = new Map<string, string>();

    for (const column of columns) {
      for (const item of column.items) {
        const already = seen.get(item.id);
        expect(
          already,
          `"${item.id}" appeared in both "${already}" and "${column.id}"`
        ).toBeUndefined();
        seen.set(item.id, column.id);
      }
    }
  });

  it("doesn't repeat a Today task under Anytime, unlike the Anytime list (UX-1)", () => {
    const data: ThingsData = {
      tasks: [task({ id: 'tsktoday000000a', when: 'today' })],
      projects: [],
      tags: [],
      settings: EMPTY_USER_SETTINGS
    };

    const columns = groupIntoColumns(data, now);
    const today = columns.find(column => column.id === 'today')!;
    const anytime = columns.find(column => column.id === 'anytime')!;

    expect(today.items.map(item => item.id)).toEqual(['tsktoday000000a']);
    expect(anytime.items).toHaveLength(0);
  });

  it('lists Anytime and Someday projects as their own cards, not as group headers', () => {
    const data: ThingsData = {
      tasks: [],
      projects: [
        project({ id: 'prjanytime00000', when: 'anytime' }),
        project({ id: 'prjsomeday00000', when: 'someday' })
      ],
      tags: [],
      settings: EMPTY_USER_SETTINGS
    };

    const columns = groupIntoColumns(data, now);
    expect(columns.find(c => c.id === 'anytime')!.items.map(i => i.id)).toEqual([
      'prjanytime00000'
    ]);
    expect(columns.find(c => c.id === 'someday')!.items.map(i => i.id)).toEqual([
      'prjsomeday00000'
    ]);
  });

  it('sorts Upcoming by date, then by order within the same date', () => {
    const data: ThingsData = {
      tasks: [
        task({
          id: 'tsklater0000000',
          when: 'upcoming',
          upcomingAt: addDays(now, 10),
          order: 'a0'
        }),
        task({
          id: 'tsksoonB0000000',
          when: 'upcoming',
          upcomingAt: addDays(now, 3),
          order: 'b0'
        }),
        task({
          id: 'tsksoonA0000000',
          when: 'upcoming',
          upcomingAt: addDays(now, 3),
          order: 'a0'
        })
      ],
      projects: [],
      tags: [],
      settings: EMPTY_USER_SETTINGS
    };

    const columns = groupIntoColumns(data, now);
    expect(columns.find(c => c.id === 'upcoming')!.items.map(i => i.id)).toEqual([
      'tsksoonA0000000',
      'tsksoonB0000000',
      'tsklater0000000'
    ]);
  });

  describe('Done (KB7): processed in the last 7 days, today included, newest first', () => {
    it('excludes an item processed 7+ days ago', () => {
      const data: ThingsData = {
        tasks: [
          task({ id: 'tskwithin000000', status: 'completed', processedAt: subDays(now, 6) }),
          task({ id: 'tskoutside00000', status: 'completed', processedAt: subDays(now, 8) })
        ],
        projects: [],
        tags: [],
        settings: EMPTY_USER_SETTINGS
      };

      const columns = groupIntoColumns(data, now);
      expect(columns.find(c => c.id === 'done')!.items.map(i => i.id)).toEqual(['tskwithin000000']);
    });

    it('sorts newest-processed first', () => {
      const data: ThingsData = {
        tasks: [
          task({ id: 'tskolder0000000', status: 'completed', processedAt: subDays(now, 4) }),
          task({ id: 'tsknewer0000000', status: 'completed', processedAt: subDays(now, 1) })
        ],
        projects: [],
        tags: [],
        settings: EMPTY_USER_SETTINGS
      };

      const columns = groupIntoColumns(data, now);
      expect(columns.find(c => c.id === 'done')!.items.map(i => i.id)).toEqual([
        'tsknewer0000000',
        'tskolder0000000'
      ]);
    });

    it('includes a processed project, not just tasks', () => {
      const data: ThingsData = {
        tasks: [],
        projects: [
          project({ id: 'prjdone00000000', status: 'completed', processedAt: subDays(now, 1) })
        ],
        tags: [],
        settings: EMPTY_USER_SETTINGS
      };

      const columns = groupIntoColumns(data, now);
      expect(columns.find(c => c.id === 'done')!.items.map(i => i.id)).toEqual(['prjdone00000000']);
    });
  });
});

describe('groupIntoColumns with focus (AF2)', () => {
  it('scopes every column to the focused area', () => {
    const data = withAreas(sampleData);
    const columns = groupIntoColumns(data, now, AREA_WORK_ID);
    for (const column of columns) {
      for (const item of column.items) {
        expect(isInFocus(item, AREA_WORK_ID, data)).toBe(true);
      }
    }
    expect(columns.flatMap(column => column.items).length).toBeGreaterThan(0);
  });

  it('focus all is unchanged', () => {
    const data = withAreas(sampleData);
    expect(groupIntoColumns(data, now, 'all')).toEqual(groupIntoColumns(data, now));
  });
});
