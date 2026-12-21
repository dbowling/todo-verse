import { describe, expect, it } from 'vitest';
import {
  AREA_PERSONAL_ID,
  AREA_WORK_ID,
  MULTI_AREA_PROJECT_ID,
  sampleData,
  withAreas
} from '../../fixtures/sampleData';
import { isInFocus } from '../../models/focus';
import {
  DEFAULT_MATRIX_FILTER,
  filterMatrixItems,
  matrixListItems,
  matrixScheduleItems,
  pickableProjects
} from './matrixItems';

const now = new Date();

describe('matrixListItems', () => {
  it('matches the Inbox and Today lists', () => {
    const inbox = matrixListItems('inbox', sampleData, now);
    expect(inbox.length).toBeGreaterThan(0);
    expect(inbox.every(item => item.kind === 'task' && item.isInbox)).toBe(true);
    expect(matrixListItems('today', sampleData, now).map(item => item.id)).toContain(
      'tsktaxdocs00000'
    );
  });
});

describe('matrixScheduleItems', () => {
  it('"all" is the union of the five lists, each item once', () => {
    const all = matrixScheduleItems('all', sampleData, now);
    expect(new Set(all.map(item => item.id)).size).toBe(all.length);
    for (const view of ['inbox', 'today', 'upcoming', 'anytime', 'someday'] as const) {
      for (const item of matrixListItems(view, sampleData, now)) {
        expect(all.map(candidate => candidate.id)).toContain(item.id);
      }
    }
  });

  it('a single chip narrows to that list', () => {
    const all = matrixScheduleItems('all', sampleData, now);
    const someday = matrixScheduleItems('someday', sampleData, now);
    expect(someday.length).toBeLessThan(all.length);
  });
});

describe('filterMatrixItems', () => {
  const items = matrixScheduleItems('all', sampleData, now);

  it('keeps everything by default', () => {
    expect(filterMatrixItems(items, DEFAULT_MATRIX_FILTER)).toHaveLength(items.length);
  });

  it('kind narrows to to-dos or projects', () => {
    const projects = filterMatrixItems(items, { ...DEFAULT_MATRIX_FILTER, kind: 'project' });
    expect(projects.length).toBeGreaterThan(0);
    expect(projects.every(item => item.kind === 'project')).toBe(true);
    const tasks = filterMatrixItems(items, { ...DEFAULT_MATRIX_FILTER, kind: 'task' });
    expect(tasks.every(item => item.kind === 'task')).toBe(true);
  });

  it('project picks one project’s tasks; "none" keeps project-less tasks and projects', () => {
    const inWebsite = filterMatrixItems(items, {
      ...DEFAULT_MATRIX_FILTER,
      project: 'prjwebsite00000'
    });
    expect(inWebsite.length).toBeGreaterThan(0);
    expect(
      inWebsite.every(item => item.kind === 'task' && item.projectId === 'prjwebsite00000')
    ).toBe(true);
    const none = filterMatrixItems(items, { ...DEFAULT_MATRIX_FILTER, project: 'none' });
    expect(none.every(item => item.kind === 'project' || item.projectId === null)).toBe(true);
  });
});

describe('focus scoping (AF2)', () => {
  const data = withAreas(sampleData);

  it('the list toggle and the schedule chips contain only in-focus items', () => {
    for (const view of ['inbox', 'today', 'upcoming', 'anytime', 'someday'] as const) {
      for (const item of matrixListItems(view, data, now, AREA_WORK_ID)) {
        expect(isInFocus(item, AREA_WORK_ID, data)).toBe(true);
      }
    }
    const all = matrixScheduleItems('all', data, now, AREA_PERSONAL_ID);
    expect(all.length).toBeGreaterThan(0);
    expect(all.every(item => isInFocus(item, AREA_PERSONAL_ID, data))).toBe(true);
  });

  it('the project picker offers only projects in focus', () => {
    expect(pickableProjects(data, now, AREA_WORK_ID).map(project => project.id)).toEqual([
      'prjwebsite00000',
      MULTI_AREA_PROJECT_ID
    ]);
    expect(pickableProjects(data, now)).toEqual(pickableProjects(data, now, 'all'));
  });

  it('focus all is unchanged', () => {
    expect(matrixScheduleItems('all', data, now, 'all')).toEqual(
      matrixScheduleItems('all', data, now)
    );
  });
});
