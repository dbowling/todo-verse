// AF2 (AREAS_AND_OKRS.md §3.1, §3.2): area view membership and the sidebar's grouping, derived from the
// store. The committed-first display sort (AO25) is AF4's; `areaView` hands it the unsorted-by-commitment
// groups it needs. Pure helpers for focus itself live in `focus.ts`.

import { areaTags, compareByAreaOrder, resolveFocus, type Focus } from './focus';
import { compareOrder } from './order';
import { isActive, projectView, type ProjectViewResult } from './selectors';
import type { Project, Tag, Task, ThingsData } from './types';

export interface AreaViewResult {
  area: Tag | null;
  /** To-dos with no project, with the area on the to-do itself, active and not in the Inbox, by `order`. */
  looseTasks: Task[];
  /** Active projects with the area, by `areaOrder[areaId]`, each with its to-dos as the project view shows them. */
  projects: Array<{ project: Project; view: ProjectViewResult }>;
  hasContent: boolean;
}

export function areaView(data: ThingsData, areaId: string, now: Date = new Date()): AreaViewResult {
  const area = data.tags.find(tag => tag.id === areaId && tag.isArea) ?? null;

  const looseTasks = data.tasks
    .filter(
      task =>
        task.projectId === null &&
        task.tagIds.includes(areaId) &&
        isActive(task, now) &&
        !task.isInbox
    )
    .sort(compareOrder);

  const projects = data.projects
    .filter(project => project.tagIds.includes(areaId) && isActive(project, now))
    .sort(compareByAreaOrder(areaId))
    .map(project => ({ project, view: projectView(project, data, now) }));

  return {
    area,
    looseTasks,
    projects,
    hasContent: looseTasks.length > 0 || projects.length > 0
  };
}

export interface SidebarAreaGroup {
  area: Tag;
  projects: Project[];
}

export interface SidebarAreaGroups {
  groups: SidebarAreaGroup[];
  /** Active projects with no area, by `order`: today's plain list. */
  ungrouped: Project[];
}

/** The sidebar's project list (§3.2, §3.3): one group per area (a project with two areas is in both, placed
 * by `areaOrder`), then the no-area projects. With focus on an area only its group is returned and
 * `ungrouped` is empty. With no area tags `groups` is empty and `ungrouped` is every active project. */
export function sidebarAreaGroups(
  data: ThingsData,
  focus: Focus = 'all',
  now: Date = new Date()
): SidebarAreaGroups {
  const areas = areaTags(data);
  const areaIds = new Set(areas.map(area => area.id));
  const active = data.projects.filter(project => isActive(project, now));
  const effective = resolveFocus(focus, data);

  const shownAreas = effective === 'all' ? areas : areas.filter(area => area.id === effective);
  const groups = shownAreas.map(area => ({
    area,
    projects: active
      .filter(project => project.tagIds.includes(area.id))
      .sort(compareByAreaOrder(area.id))
  }));

  const ungrouped =
    effective === 'all'
      ? active
          .filter(project => !project.tagIds.some(tagId => areaIds.has(tagId)))
          .sort(compareOrder)
      : [];

  return { groups, ungrouped };
}
