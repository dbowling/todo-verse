// Pure, derived-data functions ported from:
//   - `../app/mixins/item-model.js` (shared Task/Project computed properties)
//   - `../app/models/task.js`, `../app/models/project.js`, `../app/models/tag.js`
//   - `../app/controllers/*.js` (per-view lists)
//
// Every function here is `(item, data) => value` (or `(item) => value` when no cross-item lookups are
// needed) instead of an Ember computed property, so it can be called from anywhere without a store.

import {
  addDays,
  differenceInCalendarDays,
  endOfDay,
  isSameYear,
  isToday as dateIsToday,
  isYesterday,
  format
} from 'date-fns';
import { isInFocus, scopeToFocus, type Focus } from './focus';
import { compareOrder } from './order';
import type {
  Importance,
  Item,
  Project,
  Tag,
  Task,
  ThingsData,
  UrgencyWindow,
  When
} from './types';

// ---------------------------------------------------------------------------
// Urgency (E4, VIEWS_SPEC.md §2.1)
// ---------------------------------------------------------------------------

/** The last moment that still counts as urgent: the end of day `window`, counting today as day 1 (PREFERENCES
 * PR3). Also what the matrix's deadline prompts use as the edge of the Urgent column. */
export function urgencyCutoff(now: Date, window: UrgencyWindow): Date {
  return endOfDay(addDays(now, window - 1));
}

/** EM1/EM2, PREFERENCES PR3: urgent when the deadline is on or before the end of the urgency window
 * (`window` days, today is day 1; `1` is "due today"). Overdue items are urgent; no deadline is not.
 * `window` is required so no caller silently keeps the old rule. Derived, never stored (DATA_MODEL §2). */
export function isUrgent(item: Pick<Item, 'deadline'>, now: Date, window: UrgencyWindow): boolean {
  return item.deadline !== null && item.deadline.getTime() <= urgencyCutoff(now, window).getTime();
}

/** EM14: what the app treats an item's importance as. With `item.commitments` off there are no
 * commitments anywhere, so a stored `committed` reads as `important` (same quadrant, no badge, no
 * committed-first sorting, nothing asks about uncommitting). Nothing is rewritten: turning the flag back
 * on brings the commitment back. `null` stays `null` (EM3). */
export function effectiveImportance(importance: Importance, commitmentsOn: boolean): Importance {
  return importance === 'committed' && !commitmentsOn ? 'important' : importance;
}

// ---------------------------------------------------------------------------
// Eisenhower matrix (E6, VIEWS_SPEC.md §2.3)
// ---------------------------------------------------------------------------

export type QuadrantId = 'do' | 'schedule' | 'delegate' | 'eliminate';
export type MatrixCellId = QuadrantId | 'unsorted';

export const QUADRANT_IDS: QuadrantId[] = ['do', 'schedule', 'delegate', 'eliminate'];
export const MATRIX_CELL_IDS: MatrixCellId[] = [...QUADRANT_IDS, 'unsorted'];

/** EM4: committed counts as important in the matrix. */
export function isImportant(importance: Importance): boolean {
  return importance === 'important' || importance === 'committed';
}

/** The cell an item with this importance and urgency belongs in. `null` (undecided) is the Unsorted tray
 * whatever the deadline (EM3). */
export function cellFor(importance: Importance, urgent: boolean): MatrixCellId {
  if (importance === null) {
    return 'unsorted';
  }
  if (isImportant(importance)) {
    return urgent ? 'do' : 'schedule';
  }
  return urgent ? 'delegate' : 'eliminate';
}

export type MatrixCells = Record<MatrixCellId, Item[]>;

/** Sorts `items` into the four quadrants and the Unsorted tray, from each item's own `importance` (EM14:
 * through `effectiveImportance`, so with commitments off committed reads as important) and `isUrgent`.
 * Inside a cell: committed items first, then the existing `order` key (§2.3). */
export function matrixCells(
  items: Item[],
  now: Date,
  commitmentsOn: boolean,
  urgencyWindow: UrgencyWindow
): MatrixCells {
  const cells: MatrixCells = { do: [], schedule: [], delegate: [], eliminate: [], unsorted: [] };
  const importanceOf = (item: Item) => effectiveImportance(item.importance, commitmentsOn);

  for (const item of items) {
    cells[cellFor(importanceOf(item), isUrgent(item, now, urgencyWindow))].push(item);
  }

  for (const id of MATRIX_CELL_IDS) {
    cells[id].sort((a, b) => {
      const aCommitted = importanceOf(a) === 'committed';
      const bCommitted = importanceOf(b) === 'committed';
      if (aCommitted !== bCommitted) {
        return aCommitted ? -1 : 1;
      }
      return compareOrder(a, b);
    });
  }

  return cells;
}

/** A memoized `matrixCells` for one view to hold on to (`useMemo(createMatrixCellsSelector, [])`). Views
 * rebuild their `items` array on every render, so it compares the items themselves (the reducer keeps an
 * unchanged record's identity, so a re-render or an edit elsewhere is a hit) and the day rather than
 * `now`: urgency only changes when the end of the day passes; a changed urgency window recomputes. */
export function createMatrixCellsSelector(): (
  items: Item[],
  now: Date,
  commitmentsOn: boolean,
  urgencyWindow: UrgencyWindow
) => MatrixCells {
  let lastWindow: UrgencyWindow = 1;
  let lastItems: Item[] | null = null;
  let lastDay = 0;
  let lastFlag = false;
  let lastCells: MatrixCells | null = null;

  return (items, now, commitmentsOn, urgencyWindow) => {
    const day = endOfDay(now).getTime();
    if (
      lastCells &&
      lastItems &&
      day === lastDay &&
      commitmentsOn === lastFlag &&
      urgencyWindow === lastWindow &&
      items.length === lastItems.length &&
      items.every((item, index) => item === lastItems![index])
    ) {
      return lastCells;
    }
    lastItems = items;
    lastDay = day;
    lastFlag = commitmentsOn;
    lastWindow = urgencyWindow;
    lastCells = matrixCells(items, now, commitmentsOn, urgencyWindow);
    return lastCells;
  };
}

// ---------------------------------------------------------------------------
// Lookups
// ---------------------------------------------------------------------------

export function getProject(data: ThingsData, projectId: string | null): Project | null {
  if (!projectId) {
    return null;
  }
  return data.projects.find(project => project.id === projectId) ?? null;
}

export function getProjectTasks(data: ThingsData, projectId: string): Task[] {
  return data.tasks.filter(task => task.projectId === projectId);
}

export function allItems(data: ThingsData): Item[] {
  return [...data.tasks, ...data.projects];
}

// ---------------------------------------------------------------------------
// Shared item-model computed properties (`../app/mixins/item-model.js`)
// ---------------------------------------------------------------------------

export function isCompleted(item: Item): boolean {
  return item.status === 'completed';
}

export function isCanceled(item: Item): boolean {
  return item.status === 'canceled';
}

export function isProcessed(item: Item): boolean {
  return isCompleted(item) || isCanceled(item);
}

/**
 * "Upcoming → Today" used to be a client-side mutation (`ADVANCE_DUE_UPCOMING_ITEMS`, run on a timer)
 * that rewrote `when`/`upcomingAt` once a scheduled item's date arrived. That doesn't work with a
 * multi-device backend: rewriting the record on every open client racks up spurious writes and can
 * clobber a concurrent edit. Instead the bucket is *derived* at read time from the stored `when` /
 * `upcomingAt` plus the current clock (`useThings().now`) — nothing is ever rewritten for this. `now`
 * defaults to `new Date()` so callers outside a render (tests, scripts) don't have to thread it.
 */
// `isDue`/`isToday`/`isUpcoming`/`effectiveWhen` only touch `when`/`upcomingAt`, so they're typed against
// that narrower shape rather than the full `Item` union — every `Item` satisfies it, and so does a
// `TaskDraft` (`src/state/ThingsProvider.tsx`), letting `TaskForm` compute the same effective bucket for
// an in-progress edit without a `kind` discriminant.
export interface Schedulable {
  when: When;
  upcomingAt: Date | null;
}

export function isDue(item: Schedulable, now: Date = new Date()): boolean {
  return (
    item.when === 'upcoming' &&
    item.upcomingAt !== null &&
    differenceInCalendarDays(item.upcomingAt, now) <= 0
  );
}

export function isToday(item: Schedulable, now: Date = new Date()): boolean {
  return item.when === 'today' || isDue(item, now);
}

export function isUpcoming(item: Schedulable, now: Date = new Date()): boolean {
  return item.when === 'upcoming' && !isDue(item, now);
}

export function isAnytime(item: Item): boolean {
  return item.when === 'anytime';
}

export function isSomeday(item: Item): boolean {
  return item.when === 'someday';
}

/** The effective scheduling bucket: `item.when`, except a due "upcoming" item reads as "today" (see
 * `isDue`). Stored data is never rewritten to reflect this. */
export function effectiveWhen(item: Schedulable, now: Date = new Date()): When {
  if (isToday(item, now)) {
    return 'today';
  }
  if (isUpcoming(item, now)) {
    return 'upcoming';
  }
  return item.when;
}

/**
 * `Task` uses the mixin's generic formula. `Project` overrides it in `../app/models/project.js`
 * to additionally exclude someday/upcoming projects, so this function branches on `item.kind`.
 */
export function isActive(item: Item, now: Date = new Date()): boolean {
  if (item.kind === 'project') {
    return !isProcessed(item) && !item.isDeleted && !isSomeday(item) && !isUpcoming(item, now);
  }

  return !isProcessed(item) && !item.isDeleted;
}

function isThisYear(date: Date): boolean {
  return isSameYear(date, new Date());
}

/** `../app/mixins/item-model.js` `upcomingGroup` (moment `format`, ported to date-fns). */
export function upcomingGroup(item: Item): string | null {
  if (!item.upcomingAt) {
    return null;
  }

  return format(item.upcomingAt, isThisYear(item.upcomingAt) ? 'MMMM' : 'MMMM, yyyy');
}

/** `../app/mixins/item-model.js` `logbookGroup` (moment `calendar`, ported to date-fns). */
export function logbookGroup(item: Item): string | null {
  if (!item.processedAt) {
    return null;
  }

  const date = item.processedAt;

  if (dateIsToday(date)) {
    return 'Today';
  }

  if (isYesterday(date)) {
    return 'Yesterday';
  }

  return format(date, isThisYear(date) ? 'MMMM' : 'MMMM, yyyy');
}

// ---------------------------------------------------------------------------
// Project (`../app/models/project.js`)
// ---------------------------------------------------------------------------

export function projectActiveTasks(
  project: Project,
  data: ThingsData,
  now: Date = new Date()
): Task[] {
  return getProjectTasks(data, project.id).filter(task => isActive(task, now));
}

export function projectHasActiveTasks(
  project: Project,
  data: ThingsData,
  now: Date = new Date()
): boolean {
  return projectActiveTasks(project, data, now).length > 0;
}

export function isShownInTrash(item: Item): boolean {
  return item.isDeleted;
}

/** Percentage (0-100) of non-deleted tasks that are processed. */
export function projectProgress(project: Project, data: ThingsData): number {
  const allTasks = getProjectTasks(data, project.id).filter(task => !task.isDeleted);
  const processedTasks = allTasks.filter(isProcessed);

  if (allTasks.length === 0 || processedTasks.length === 0) {
    return 0;
  }

  return 100 / (allTasks.length / processedTasks.length);
}

export function isProjectShownInToday(project: Project, now: Date = new Date()): boolean {
  return isToday(project, now) && isActive(project, now);
}

export function isProjectShownInUpcoming(project: Project, now: Date = new Date()): boolean {
  return isUpcoming(project, now) && !isProcessed(project) && !project.isDeleted;
}

export function isProjectShownInSomeday(project: Project): boolean {
  return isSomeday(project) && !isProcessed(project) && !project.isDeleted;
}

export function isProjectShownInLogbook(project: Project): boolean {
  return isProcessed(project) && !project.isDeleted;
}

export function isProjectShownInAnytimeAsGroup(
  project: Project,
  data: ThingsData,
  now: Date = new Date()
): boolean {
  return (
    isActive(project, now) &&
    getProjectTasks(data, project.id).some(task => isTaskShownInAnytime(task, data, now))
  );
}

export function isProjectShownInSomedayAsGroup(
  project: Project,
  data: ThingsData,
  now: Date = new Date()
): boolean {
  return (
    isActive(project, now) &&
    getProjectTasks(data, project.id).some(task => isTaskShownInSomeday(task, data, now))
  );
}

// ---------------------------------------------------------------------------
// Task (`../app/models/task.js`)
// ---------------------------------------------------------------------------

export function isProjectDeleted(task: Task, data: ThingsData): boolean {
  const project = getProject(data, task.projectId);
  return project?.isDeleted === true;
}

export function taskHasProject(task: Task): boolean {
  return task.projectId !== null;
}

export function isProjectInactive(task: Task, data: ThingsData, now: Date = new Date()): boolean {
  if (!taskHasProject(task)) {
    return false;
  }

  const project = getProject(data, task.projectId);
  return project ? !isActive(project, now) : false;
}

export function isTaskShownInInbox(task: Task, now: Date = new Date()): boolean {
  return task.isInbox && isActive(task, now);
}

export function isTaskShownInToday(task: Task, data: ThingsData, now: Date = new Date()): boolean {
  return (
    isToday(task, now) &&
    isActive(task, now) &&
    !task.isInbox &&
    !isProjectInactive(task, data, now)
  );
}

export function isTaskShownInUpcoming(
  task: Task,
  data: ThingsData,
  now: Date = new Date()
): boolean {
  return (
    isUpcoming(task, now) &&
    isActive(task, now) &&
    !task.isInbox &&
    !isProjectInactive(task, data, now)
  );
}

export function isTaskShownInAnytime(
  task: Task,
  data: ThingsData,
  now: Date = new Date()
): boolean {
  return (
    (isAnytime(task) || isToday(task, now)) &&
    isActive(task, now) &&
    !task.isInbox &&
    !isProjectInactive(task, data, now)
  );
}

export function isTaskShownInSomeday(
  task: Task,
  data: ThingsData,
  now: Date = new Date()
): boolean {
  return (
    isSomeday(task) && isActive(task, now) && !task.isInbox && !isProjectInactive(task, data, now)
  );
}

export function isTaskShownInLogbook(task: Task, data: ThingsData): boolean {
  return isProcessed(task) && !task.isDeleted && !isProjectDeleted(task, data);
}

export function isTaskShownInProjectAnytime(task: Task, now: Date = new Date()): boolean {
  return (isAnytime(task) || isToday(task, now)) && isActive(task, now) && !task.isInbox;
}

export function isTaskShownInProjectUpcoming(task: Task, now: Date = new Date()): boolean {
  return isUpcoming(task, now) && isActive(task, now) && !task.isInbox;
}

export function isTaskShownInProjectSomeday(task: Task, now: Date = new Date()): boolean {
  return isSomeday(task) && isActive(task, now) && !task.isInbox;
}

export function isTaskShownInProjectLogbook(task: Task): boolean {
  return isProcessed(task) && !task.isDeleted;
}

// ---------------------------------------------------------------------------
// Tag (`../app/models/tag.js`)
// ---------------------------------------------------------------------------

function tasksForTag(tag: Tag, data: ThingsData): Task[] {
  return data.tasks.filter(task => task.tagIds.includes(tag.id));
}

function projectsForTag(tag: Tag, data: ThingsData): Project[] {
  return data.projects.filter(project => project.tagIds.includes(tag.id));
}

export function isTagShownInInbox(tag: Tag, data: ThingsData, now: Date = new Date()): boolean {
  return tasksForTag(tag, data).some(task => isTaskShownInInbox(task, now));
}

export function isTagShownInToday(tag: Tag, data: ThingsData, now: Date = new Date()): boolean {
  return (
    tasksForTag(tag, data).some(task => isTaskShownInToday(task, data, now)) ||
    projectsForTag(tag, data).some(project => isProjectShownInToday(project, now))
  );
}

export function isTagShownInUpcoming(tag: Tag, data: ThingsData, now: Date = new Date()): boolean {
  return (
    tasksForTag(tag, data).some(task => isTaskShownInUpcoming(task, data, now)) ||
    projectsForTag(tag, data).some(project => isProjectShownInUpcoming(project, now))
  );
}

export function isTagShownInAnytime(tag: Tag, data: ThingsData, now: Date = new Date()): boolean {
  return tasksForTag(tag, data).some(task => isTaskShownInAnytime(task, data, now));
}

export function isTagShownInSomeday(tag: Tag, data: ThingsData, now: Date = new Date()): boolean {
  return (
    tasksForTag(tag, data).some(task => isTaskShownInSomeday(task, data, now)) ||
    projectsForTag(tag, data).some(project => isProjectShownInSomeday(project))
  );
}

// ---------------------------------------------------------------------------
// Per-view lists (`../app/controllers/*.js`)
// ---------------------------------------------------------------------------

/** `../app/controllers/inbox.js` */
export function inboxItems(data: ThingsData, now: Date = new Date(), focus: Focus = 'all'): Task[] {
  // AO6: strict, so an untagged Inbox to-do is out of focus (it has no project to inherit from either).
  return scopeToFocus(
    data.tasks.filter(task => isTaskShownInInbox(task, now)),
    focus,
    data
  );
}

/** `../app/controllers/today.js` */
export function todayItems(data: ThingsData, now: Date = new Date(), focus: Focus = 'all'): Item[] {
  return scopeToFocus(
    allItems(data).filter(item =>
      item.kind === 'task' ? isTaskShownInToday(item, data, now) : isProjectShownInToday(item, now)
    ),
    focus,
    data
  );
}

/** `../app/controllers/upcoming.js` */
export function upcomingItems(
  data: ThingsData,
  now: Date = new Date(),
  focus: Focus = 'all'
): Item[] {
  return scopeToFocus(
    allItems(data).filter(item =>
      item.kind === 'task'
        ? isTaskShownInUpcoming(item, data, now)
        : isProjectShownInUpcoming(item, now)
    ),
    focus,
    data
  );
}

/** `../app/controllers/anytime.js` */
export interface AnytimeViewResult {
  noProjectTasks: Task[];
  anytimeProjects: Project[];
  hasTasks: boolean;
  hasProjects: boolean;
  hasContent: boolean;
}

export function anytimeView(
  data: ThingsData,
  now: Date = new Date(),
  focus: Focus = 'all'
): AnytimeViewResult {
  const noProjectTasks = data.tasks.filter(
    task =>
      isTaskShownInAnytime(task, data, now) && !taskHasProject(task) && isInFocus(task, focus, data)
  );
  // AF2: a project heading shows while any of its to-dos is in focus, even if the project itself is not
  // (it then carries the area on the to-do).
  const anytimeProjects = data.projects.filter(
    project =>
      isActive(project, now) &&
      getProjectTasks(data, project.id).some(
        task => isTaskShownInAnytime(task, data, now) && isInFocus(task, focus, data)
      )
  );

  return {
    noProjectTasks,
    anytimeProjects,
    hasTasks: noProjectTasks.length > 0,
    hasProjects: anytimeProjects.length > 0,
    hasContent: noProjectTasks.length > 0 || anytimeProjects.length > 0
  };
}

/** `../app/controllers/someday.js` */
export interface SomedayViewResult {
  noProjectTasks: Task[];
  activeProjects: Project[];
  laterProjects: Project[];
  hasTasks: boolean;
  hasActiveProjects: boolean;
  hasLaterProjects: boolean;
  hasContent: boolean;
}

export function somedayView(
  data: ThingsData,
  now: Date = new Date(),
  focus: Focus = 'all'
): SomedayViewResult {
  const noProjectTasks = data.tasks.filter(
    task =>
      isTaskShownInSomeday(task, data, now) && !taskHasProject(task) && isInFocus(task, focus, data)
  );
  const activeProjects = data.projects.filter(
    project =>
      isActive(project, now) &&
      getProjectTasks(data, project.id).some(
        task => isTaskShownInSomeday(task, data, now) && isInFocus(task, focus, data)
      )
  );
  const laterProjects = data.projects.filter(
    project => isProjectShownInSomeday(project) && isInFocus(project, focus, data)
  );

  return {
    noProjectTasks,
    activeProjects,
    laterProjects,
    hasTasks: noProjectTasks.length > 0,
    hasActiveProjects: activeProjects.length > 0,
    hasLaterProjects: laterProjects.length > 0,
    hasContent: noProjectTasks.length > 0 || activeProjects.length > 0 || laterProjects.length > 0
  };
}

/** `../app/controllers/logbook.js` */
export function logbookItems(data: ThingsData, focus: Focus = 'all'): Item[] {
  return scopeToFocus(
    allItems(data).filter(item =>
      item.kind === 'task' ? isTaskShownInLogbook(item, data) : isProjectShownInLogbook(item)
    ),
    focus,
    data
  );
}

/** `../app/controllers/trash.js` */
export function trashItems(data: ThingsData): Item[] {
  return allItems(data).filter(isShownInTrash);
}

/** `../app/controllers/project.js` */
export interface ProjectViewResult {
  project: Project;
  anytimeTasks: Task[];
  upcomingTasks: Task[];
  somedayTasks: Task[];
  logbookTasks: Task[];
  hasAnytime: boolean;
  hasUpcoming: boolean;
  hasSomeday: boolean;
  hasLogbook: boolean;
  hasContent: boolean;
}

export function projectView(
  project: Project,
  data: ThingsData,
  now: Date = new Date()
): ProjectViewResult {
  const tasks = getProjectTasks(data, project.id);
  const anytimeTasks = tasks.filter(task => isTaskShownInProjectAnytime(task, now));
  const upcomingTasks = tasks.filter(task => isTaskShownInProjectUpcoming(task, now));
  const somedayTasks = tasks.filter(task => isTaskShownInProjectSomeday(task, now));
  const logbookTasks = tasks.filter(isTaskShownInProjectLogbook);

  return {
    project,
    anytimeTasks,
    upcomingTasks,
    somedayTasks,
    logbookTasks,
    hasAnytime: anytimeTasks.length > 0,
    hasUpcoming: upcomingTasks.length > 0,
    hasSomeday: somedayTasks.length > 0,
    hasLogbook: logbookTasks.length > 0,
    hasContent:
      anytimeTasks.length > 0 ||
      upcomingTasks.length > 0 ||
      somedayTasks.length > 0 ||
      logbookTasks.length > 0
  };
}
