import { describe, expect, it } from 'vitest';
import {
  AREA_PERSONAL_ID,
  AREA_WORK_ID,
  MULTI_AREA_PROJECT_ID,
  sampleData,
  withAreas
} from '../fixtures/sampleData';
import { areaView, sidebarAreaGroups } from './areas';
import { areaIdsOf, areaTags, isInFocus, resolveFocus, scopeToFocus } from './focus';
import {
  anytimeView,
  inboxItems,
  isActive,
  logbookItems,
  somedayView,
  todayItems,
  trashItems,
  upcomingItems
} from './selectors';
import { compareOrder } from './order';
import type { Task, ThingsData } from './types';

const now = new Date();
const areas = withAreas(sampleData);
const ids = (items: { id: string }[]) => items.map(item => item.id);
const task = (id: string, data: ThingsData = areas) => data.tasks.find(t => t.id === id)!;

describe('areaTags', () => {
  it('lists area tags by areaOrder, ties by id', () => {
    expect(areaTags(areas).map(tag => tag.id)).toEqual([AREA_WORK_ID, AREA_PERSONAL_ID]);
    const tied = {
      ...areas,
      tags: areas.tags.map(tag => (tag.isArea ? { ...tag, areaOrder: 'a0' } : tag))
    };
    expect(areaTags(tied).map(tag => tag.id)).toEqual([AREA_PERSONAL_ID, AREA_WORK_ID]);
  });

  it('is empty without areas', () => {
    expect(areaTags(sampleData)).toEqual([]);
  });
});

describe('areaIdsOf / isInFocus', () => {
  it('uses the item’s own area tags and ignores plain tags', () => {
    expect(areaIdsOf(task('tskstandup00000'), areas)).toEqual([AREA_WORK_ID]);
    expect(areaIdsOf(task('tsktaxdocs00000'), areas)).toEqual([]);
  });

  it('to-dos inherit their project’s areas', () => {
    expect(areaIdsOf(task('tskhostingquote'), areas)).toEqual([AREA_WORK_ID]);
    expect(isInFocus(task('tskhostingquote'), AREA_WORK_ID, areas)).toBe(true);
    expect(isInFocus(task('tskhostingquote'), AREA_PERSONAL_ID, areas)).toBe(false);
  });

  it('a multi-area project and its to-dos are in both areas', () => {
    const project = areas.projects.find(p => p.id === MULTI_AREA_PROJECT_ID)!;
    expect(areaIdsOf(project, areas).sort()).toEqual([AREA_PERSONAL_ID, AREA_WORK_ID].sort());
    const child = areas.tasks.find(t => t.projectId === MULTI_AREA_PROJECT_ID)!;
    expect(isInFocus(child, AREA_WORK_ID, areas)).toBe(true);
    expect(isInFocus(child, AREA_PERSONAL_ID, areas)).toBe(true);
  });

  it('a deleted or missing project contributes nothing', () => {
    const deleted: ThingsData = {
      ...areas,
      projects: areas.projects.map(p =>
        p.id === 'prjwebsite00000' ? { ...p, isDeleted: true } : p
      )
    };
    expect(areaIdsOf(task('tskhostingquote', deleted), deleted)).toEqual([]);
    const orphan: Task = { ...task('tskhostingquote'), projectId: 'prjgone00000000' };
    expect(areaIdsOf(orphan, areas)).toEqual([]);
  });

  it('own area tag plus project areas are unioned once', () => {
    const both: Task = { ...task('tskhostingquote'), tagIds: [AREA_WORK_ID, AREA_PERSONAL_ID] };
    expect(areaIdsOf(both, areas).sort()).toEqual([AREA_PERSONAL_ID, AREA_WORK_ID].sort());
  });

  it('focus all includes everything', () => {
    expect(isInFocus(task('tsktaxdocs00000'), 'all', areas)).toBe(true);
  });
});

describe('resolveFocus', () => {
  it('falls back to all for a missing or non-area tag', () => {
    expect(resolveFocus(AREA_WORK_ID, areas)).toBe(AREA_WORK_ID);
    expect(resolveFocus(AREA_WORK_ID, sampleData)).toBe('all');
    expect(resolveFocus('tagnothere00000', areas)).toBe('all');
    expect(resolveFocus('tagerrands00000', areas)).toBe('all');
    expect(resolveFocus('all', areas)).toBe('all');
  });
});

describe('scoped list selectors', () => {
  it('Inbox is strict: an untagged inbox to-do is out of focus', () => {
    const untagged: ThingsData = {
      ...areas,
      tasks: [
        ...areas.tasks,
        { ...task('tskreplysarah00'), id: 'tskuntaggedinbox', tagIds: [] } as Task
      ]
    };
    expect(ids(inboxItems(untagged, now, AREA_WORK_ID))).toEqual(['tskreplysarah00']);
    expect(ids(inboxItems(untagged, now, 'all'))).toContain('tskuntaggedinbox');
  });

  it('Today, Upcoming and Logbook only list in-focus items', () => {
    expect(ids(todayItems(areas, now, AREA_WORK_ID))).toEqual(['tskstandup00000']);
    expect(ids(upcomingItems(areas, now, AREA_PERSONAL_ID))).toEqual(['tskdentist00000']);
    expect(ids(upcomingItems(areas, now, AREA_WORK_ID))).toEqual(['tskhostingquote']);
    const logbook = ids(logbookItems(areas, AREA_WORK_ID));
    expect(logbook).toContain('tskchoosefont00');
    expect(logbook).not.toContain('tskcompleted000');
  });

  it('Anytime and Someday group in-focus to-dos under their project', () => {
    const view = anytimeView(areas, now, AREA_WORK_ID);
    expect(ids(view.noProjectTasks)).toEqual(['tskstandup00000']);
    expect(ids(view.anytimeProjects)).toEqual(expect.arrayContaining(['prjwebsite00000']));
    expect(ids(somedayView(areas, now, AREA_PERSONAL_ID).laterProjects)).toEqual([
      'prjjapantrip000'
    ]);
    // A to-do carrying the area itself groups under a project that is not in focus.
    const carried: ThingsData = {
      ...areas,
      tasks: areas.tasks.map(t =>
        t.id === 'tskwireframes00' ? { ...t, tagIds: [AREA_PERSONAL_ID] } : t
      )
    };
    expect(ids(anytimeView(carried, now, AREA_PERSONAL_ID).anytimeProjects)).toContain(
      'prjwebsite00000'
    );
  });

  it('Trash is never scoped (no focus parameter)', () => {
    expect(trashItems(areas).length).toBe(trashItems(sampleData).length);
  });
});

describe('with no areas or focus all, selectors return what they do today', () => {
  it.each([
    ['sampleData, focus all', sampleData, 'all'],
    ['areas, focus all', areas, 'all']
  ])('%s', (_name, data, focus) => {
    const base = data === areas ? areas : sampleData;
    expect(ids(inboxItems(data, now, focus))).toEqual(ids(inboxItems(base, now)));
    expect(ids(todayItems(data, now, focus))).toEqual(ids(todayItems(base, now)));
    expect(ids(upcomingItems(data, now, focus))).toEqual(ids(upcomingItems(base, now)));
    expect(anytimeView(data, now, focus)).toEqual(anytimeView(base, now));
    expect(somedayView(data, now, focus)).toEqual(somedayView(base, now));
    expect(ids(logbookItems(data, focus))).toEqual(ids(logbookItems(base)));
  });

  it('scopeToFocus returns the same array for all', () => {
    const items = todayItems(sampleData, now);
    expect(scopeToFocus(items, 'all', sampleData)).toBe(items);
  });
});

describe('areaView', () => {
  it('has loose to-dos (not Inbox, own tag) and the area’s projects by areaOrder', () => {
    const view = areaView(areas, AREA_WORK_ID, now);
    expect(ids(view.looseTasks)).toEqual(['tskstandup00000']);
    expect(ids(view.projects.map(entry => entry.project))).toEqual([
      'prjwebsite00000',
      MULTI_AREA_PROJECT_ID
    ]);
    expect(ids(view.projects[0].view.anytimeTasks)).toContain('tskwireframes00');
  });

  it('a missing areaOrder entry sorts last, then by order', () => {
    const missing: ThingsData = {
      ...areas,
      projects: areas.projects.map(p => (p.id === 'prjwebsite00000' ? { ...p, areaOrder: {} } : p))
    };
    expect(areaView(missing, AREA_WORK_ID, now).projects.map(entry => entry.project.id)).toEqual([
      MULTI_AREA_PROJECT_ID,
      'prjwebsite00000'
    ]);
  });

  it('excludes inactive projects, Inbox to-dos and tasks in projects', () => {
    const view = areaView(areas, AREA_PERSONAL_ID, now);
    expect(ids(view.looseTasks)).not.toContain('tskbirthday0000');
    expect(ids(view.projects.map(entry => entry.project))).not.toContain('prjjapantrip000');
  });
});

describe('sidebarAreaGroups', () => {
  it('with no area tags: no groups and today’s plain list', () => {
    const result = sidebarAreaGroups(sampleData, 'all', now);
    expect(result.groups).toEqual([]);
    expect(ids(result.ungrouped)).toEqual(
      ids(sampleData.projects.filter(p => isActive(p, now)).sort(compareOrder))
    );
  });

  it('groups by area, a multi-area project appears in both', () => {
    const result = sidebarAreaGroups(areas, 'all', now);
    expect(result.groups.map(group => group.area.id)).toEqual([AREA_WORK_ID, AREA_PERSONAL_ID]);
    expect(ids(result.groups[0].projects)).toEqual(['prjwebsite00000', MULTI_AREA_PROJECT_ID]);
    expect(ids(result.groups[1].projects)).toEqual([MULTI_AREA_PROJECT_ID]);
    expect(result.ungrouped).toEqual([]);
  });

  it('focus on an area shows only its group and hides the no-area list', () => {
    const result = sidebarAreaGroups(areas, AREA_PERSONAL_ID, now);
    expect(result.groups.map(group => group.area.id)).toEqual([AREA_PERSONAL_ID]);
    expect(result.ungrouped).toEqual([]);
  });

  it('an unresolvable focus reads as all', () => {
    expect(sidebarAreaGroups(areas, 'tagnothere00000', now)).toEqual(
      sidebarAreaGroups(areas, 'all', now)
    );
  });

  it('projects without an area stay in the plain list', () => {
    const extra: ThingsData = {
      ...areas,
      projects: [
        ...areas.projects,
        { ...areas.projects[0], id: 'prjnoarea000000', tagIds: [], areaOrder: {}, order: 'a9' }
      ]
    };
    expect(ids(sidebarAreaGroups(extra, 'all', now).ungrouped)).toEqual(['prjnoarea000000']);
  });
});
