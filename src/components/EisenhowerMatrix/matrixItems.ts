// E2 (VIEWS_SPEC.md §2.6, EM9/EM11): which items the matrix shows. Both entry points reuse the list
// membership selectors in `src/models/selectors.ts`, so the matrix can never disagree with the list (or
// the sidebar) about what belongs where.

import { scopeToFocus, type Focus } from '../../models/focus';
import type { Item, ThingsData } from '../../models/types';
import {
  inboxItems,
  isActive,
  isAnytime,
  isProjectShownInSomeday,
  isTaskShownInAnytime,
  isTaskShownInSomeday,
  todayItems,
  upcomingItems
} from '../../models/selectors';

/** The five lists that get a List / Matrix toggle (EM9). */
export type MatrixListView = 'inbox' | 'today' | 'upcoming' | 'anytime' | 'someday';

export const MATRIX_LIST_VIEWS: readonly MatrixListView[] = [
  'inbox',
  'today',
  'upcoming',
  'anytime',
  'someday'
];

export function isMatrixListView(view: unknown): view is MatrixListView {
  return typeof view === 'string' && (MATRIX_LIST_VIEWS as readonly string[]).includes(view);
}

/** The items of one list, as that list's own selectors define them (before the tags filter). Anytime and
 * Someday show their tasks (including ones the list hides behind a group or a button) plus the projects
 * that themselves sit in that bucket; projects the list only shows as a heading are not items. */
export function matrixListItems(
  view: MatrixListView,
  data: ThingsData,
  now: Date,
  focus: Focus = 'all'
): Item[] {
  switch (view) {
    case 'inbox':
      return inboxItems(data, now, focus);
    case 'today':
      return todayItems(data, now, focus);
    case 'upcoming':
      return upcomingItems(data, now, focus);
    case 'anytime':
      return scopeToFocus(
        [
          ...data.tasks.filter(task => isTaskShownInAnytime(task, data, now)),
          ...data.projects.filter(project => isAnytime(project) && isActive(project, now))
        ],
        focus,
        data
      );
    case 'someday':
      return scopeToFocus(
        [
          ...data.tasks.filter(task => isTaskShownInSomeday(task, data, now)),
          ...data.projects.filter(project => isProjectShownInSomeday(project))
        ],
        focus,
        data
      );
  }
}

/** EM11's schedule chips: one list, or "All active" (the union of the five, each item once). */
export type MatrixSchedule = 'all' | MatrixListView;

export const MATRIX_SCHEDULES: MatrixSchedule[] = ['all', ...MATRIX_LIST_VIEWS];

export function matrixScheduleItems(
  schedule: MatrixSchedule,
  data: ThingsData,
  now: Date,
  focus: Focus = 'all'
): Item[] {
  if (schedule !== 'all') {
    return matrixListItems(schedule, data, now, focus);
  }

  const seen = new Set<string>();
  const items: Item[] = [];
  for (const view of MATRIX_LIST_VIEWS) {
    for (const item of matrixListItems(view, data, now, focus)) {
      if (!seen.has(item.id)) {
        seen.add(item.id);
        items.push(item);
      }
    }
  }
  return items;
}

export type MatrixKind = 'both' | 'task' | 'project';

export interface MatrixFilter {
  /** `'all'`, `'none'` (tasks without a project, and projects), or a project id. */
  project: 'all' | 'none' | (string & {});
  kind: MatrixKind;
}

export const DEFAULT_MATRIX_FILTER: MatrixFilter = { project: 'all', kind: 'both' };

export function filterMatrixItems(items: Item[], filter: MatrixFilter): Item[] {
  return items.filter(item => {
    if (filter.kind !== 'both' && item.kind !== filter.kind) {
      return false;
    }
    if (filter.project === 'all') {
      return true;
    }
    const projectId = item.kind === 'task' ? item.projectId : null;
    return filter.project === 'none' ? projectId === null : projectId === filter.project;
  });
}

/** The projects the picker offers: active ones, and with focus on an area only those in focus (§3.3). */
export function pickableProjects(data: ThingsData, now: Date, focus: Focus = 'all') {
  return scopeToFocus(
    data.projects.filter(project => isActive(project, now)),
    focus,
    data
  );
}
