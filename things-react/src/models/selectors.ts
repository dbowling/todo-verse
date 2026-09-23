// Pure, derived-data functions ported from:
//   - `../app/mixins/item-model.js` (shared Task/Project computed properties)
//   - `../app/models/task.js`, `../app/models/project.js`, `../app/models/tag.js`
//   - `../app/controllers/*.js` (per-view lists)
//
// Every function here is `(item, data) => value` (or `(item) => value` when no cross-item lookups are
// needed) instead of an Ember computed property, so it can be called from anywhere without a store.

import { isSameYear, isToday as dateIsToday, isYesterday, format } from 'date-fns';
import type { Item, Project, Tag, Task, ThingsData } from './types';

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

export function isToday(item: Item): boolean {
  return item.when === 'today';
}

export function isUpcoming(item: Item): boolean {
  return item.when === 'upcoming';
}

export function isAnytime(item: Item): boolean {
  return item.when === 'anytime';
}

export function isSomeday(item: Item): boolean {
  return item.when === 'someday';
}

/**
 * `Task` uses the mixin's generic formula. `Project` overrides it in `../app/models/project.js`
 * to additionally exclude someday/upcoming projects, so this function branches on `item.kind`.
 */
export function isActive(item: Item): boolean {
  if (item.kind === 'project') {
    return !isProcessed(item) && !item.isDeleted && !isSomeday(item) && !isUpcoming(item);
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

export function projectActiveTasks(project: Project, data: ThingsData): Task[] {
  return getProjectTasks(data, project.id).filter(isActive);
}

export function projectHasActiveTasks(project: Project, data: ThingsData): boolean {
  return projectActiveTasks(project, data).length > 0;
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

export function isProjectShownInToday(project: Project): boolean {
  return isToday(project) && isActive(project);
}

export function isProjectShownInUpcoming(project: Project): boolean {
  return isUpcoming(project) && !isProcessed(project) && !project.isDeleted;
}

export function isProjectShownInSomeday(project: Project): boolean {
  return isSomeday(project) && !isProcessed(project) && !project.isDeleted;
}

export function isProjectShownInLogbook(project: Project): boolean {
  return isProcessed(project) && !project.isDeleted;
}

export function isProjectShownInAnytimeAsGroup(project: Project, data: ThingsData): boolean {
  return isActive(project) && getProjectTasks(data, project.id).some(task => isTaskShownInAnytime(task, data));
}

export function isProjectShownInSomedayAsGroup(project: Project, data: ThingsData): boolean {
  return isActive(project) && getProjectTasks(data, project.id).some(task => isTaskShownInSomeday(task, data));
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

export function isProjectInactive(task: Task, data: ThingsData): boolean {
  if (!taskHasProject(task)) {
    return false;
  }

  const project = getProject(data, task.projectId);
  return project ? !isActive(project) : false;
}

export function isTaskShownInInbox(task: Task): boolean {
  return task.isInbox && isActive(task);
}

export function isTaskShownInToday(task: Task, data: ThingsData): boolean {
  return isToday(task) && isActive(task) && !task.isInbox && !isProjectInactive(task, data);
}

export function isTaskShownInUpcoming(task: Task, data: ThingsData): boolean {
  return isUpcoming(task) && isActive(task) && !task.isInbox && !isProjectInactive(task, data);
}

export function isTaskShownInAnytime(task: Task, data: ThingsData): boolean {
  return (
    (isAnytime(task) || isToday(task))
    && isActive(task)
    && !task.isInbox
    && !isProjectInactive(task, data)
  );
}

export function isTaskShownInSomeday(task: Task, data: ThingsData): boolean {
  return isSomeday(task) && isActive(task) && !task.isInbox && !isProjectInactive(task, data);
}

export function isTaskShownInLogbook(task: Task, data: ThingsData): boolean {
  return isProcessed(task) && !task.isDeleted && !isProjectDeleted(task, data);
}

export function isTaskShownInProjectAnytime(task: Task): boolean {
  return (isAnytime(task) || isToday(task)) && isActive(task) && !task.isInbox;
}

export function isTaskShownInProjectUpcoming(task: Task): boolean {
  return isUpcoming(task) && isActive(task) && !task.isInbox;
}

export function isTaskShownInProjectSomeday(task: Task): boolean {
  return isSomeday(task) && isActive(task) && !task.isInbox;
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

export function isTagShownInInbox(tag: Tag, data: ThingsData): boolean {
  return tasksForTag(tag, data).some(task => isTaskShownInInbox(task));
}

export function isTagShownInToday(tag: Tag, data: ThingsData): boolean {
  return (
    tasksForTag(tag, data).some(task => isTaskShownInToday(task, data))
    || projectsForTag(tag, data).some(project => isProjectShownInToday(project))
  );
}

export function isTagShownInUpcoming(tag: Tag, data: ThingsData): boolean {
  return (
    tasksForTag(tag, data).some(task => isTaskShownInUpcoming(task, data))
    || projectsForTag(tag, data).some(project => isProjectShownInUpcoming(project))
  );
}

export function isTagShownInAnytime(tag: Tag, data: ThingsData): boolean {
  return tasksForTag(tag, data).some(task => isTaskShownInAnytime(task, data));
}

export function isTagShownInSomeday(tag: Tag, data: ThingsData): boolean {
  return (
    tasksForTag(tag, data).some(task => isTaskShownInSomeday(task, data))
    || projectsForTag(tag, data).some(project => isProjectShownInSomeday(project))
  );
}

// ---------------------------------------------------------------------------
// Per-view lists (`../app/controllers/*.js`)
// ---------------------------------------------------------------------------

/** `../app/controllers/inbox.js` */
export function inboxItems(data: ThingsData): Task[] {
  return data.tasks.filter(task => isTaskShownInInbox(task));
}

/** `../app/controllers/today.js` */
export function todayItems(data: ThingsData): Item[] {
  return allItems(data).filter(item =>
    item.kind === 'task' ? isTaskShownInToday(item, data) : isProjectShownInToday(item)
  );
}

/** `../app/controllers/upcoming.js` */
export function upcomingItems(data: ThingsData): Item[] {
  return allItems(data).filter(item =>
    item.kind === 'task' ? isTaskShownInUpcoming(item, data) : isProjectShownInUpcoming(item)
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

export function anytimeView(data: ThingsData): AnytimeViewResult {
  const noProjectTasks = data.tasks.filter(task => isTaskShownInAnytime(task, data) && !taskHasProject(task));
  const anytimeProjects = data.projects.filter(project => isProjectShownInAnytimeAsGroup(project, data));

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

export function somedayView(data: ThingsData): SomedayViewResult {
  const noProjectTasks = data.tasks.filter(task => isTaskShownInSomeday(task, data) && !taskHasProject(task));
  const activeProjects = data.projects.filter(project => isProjectShownInSomedayAsGroup(project, data));
  const laterProjects = data.projects.filter(project => isProjectShownInSomeday(project));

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
export function logbookItems(data: ThingsData): Item[] {
  return allItems(data).filter(item =>
    item.kind === 'task' ? isTaskShownInLogbook(item, data) : isProjectShownInLogbook(item)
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

export function projectView(project: Project, data: ThingsData): ProjectViewResult {
  const tasks = getProjectTasks(data, project.id);
  const anytimeTasks = tasks.filter(isTaskShownInProjectAnytime);
  const upcomingTasks = tasks.filter(isTaskShownInProjectUpcoming);
  const somedayTasks = tasks.filter(isTaskShownInProjectSomeday);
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
      anytimeTasks.length > 0 || upcomingTasks.length > 0 || somedayTasks.length > 0 || logbookTasks.length > 0
  };
}
