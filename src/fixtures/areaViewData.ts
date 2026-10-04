import { addDays, subDays } from 'date-fns';
import type { Task, ThingsData } from '../models/types';
import { AREA_WORK_ID, MULTI_AREA_PROJECT_ID, withAreas } from './sampleData';

// AF4 (AREAS_AND_OKRS.md §3.2, AO25): `withAreas` plus what the sidebar groups and the area view need to show
// something worth looking at. Opt-in like `withAreas`, so the base fixtures and every existing story stay as
// they are.
//
//   Work     Website Redesign (a0), Quarterly Planning (a1; committed, with a deadline)
//   Personal Plan Japan Trip (a0, made active), Quarterly Planning (a1)
//   no area  Side Project
//
// Work's loose to-dos, in `order`: Daily stand-up meeting, Plan the offsite, Send the board update (committed,
// with a deadline). So with `item.commitments` on the area view puts "Send the board update" first among the
// loose to-dos and "Quarterly Planning" first among the projects, though both sit later in their normal
// order; inside Quarterly Planning, "Draft the budget" (committed) comes before "Review last quarter".

export const SIDE_PROJECT_ID = 'prjsideproject0';
export const JAPAN_PROJECT_ID = 'prjjapantrip000';
export const WEBSITE_PROJECT_ID = 'prjwebsite00000';
export const BOARD_UPDATE_ID = 'tskboardupdate0';
export const OFFSITE_ID = 'tskoffsite00000';
export const BUDGET_ID = 'tskplanbudget00';

export function withAreaProjects(data: ThingsData, now: Date = new Date()): ThingsData {
  const base = withAreas(data);

  const looseTask = (id: string, name: string, order: string, committed: boolean): Task => ({
    id,
    kind: 'task',
    importance: committed ? 'committed' : null,
    name,
    notes: '',
    order,
    status: 'new',
    when: 'anytime',
    isDeleted: false,
    deadline: committed ? addDays(now, 3) : null,
    upcomingAt: null,
    processedAt: null,
    deletedAt: null,
    createdAt: subDays(now, 2),
    tagIds: [AREA_WORK_ID],
    subtasks: [],
    isInbox: false,
    projectId: null
  });

  const sideTask: Task = {
    ...looseTask('tskside00000000', 'Sketch the first screen', 'aM', false),
    tagIds: [],
    projectId: SIDE_PROJECT_ID
  };

  return {
    ...base,
    projects: [
      ...base.projects.map(project => {
        if (project.id === JAPAN_PROJECT_ID) {
          return { ...project, when: 'anytime' as const };
        }
        if (project.id === MULTI_AREA_PROJECT_ID) {
          return { ...project, importance: 'committed' as const, deadline: addDays(now, 7) };
        }
        return project;
      }),
      {
        id: SIDE_PROJECT_ID,
        kind: 'project',
        importance: null,
        name: 'Side Project',
        notes: '',
        order: 'a5',
        status: 'new',
        when: 'anytime',
        isDeleted: false,
        deadline: null,
        upcomingAt: null,
        processedAt: null,
        deletedAt: null,
        createdAt: subDays(now, 3),
        tagIds: [],
        areaOrder: {}
      }
    ],
    tasks: [
      ...base.tasks.map(task =>
        task.id === BUDGET_ID
          ? { ...task, importance: 'committed' as const, deadline: addDays(now, 5) }
          : task
      ),
      looseTask(OFFSITE_ID, 'Plan the offsite', 'aJ', false),
      looseTask(BOARD_UPDATE_ID, 'Send the board update', 'aK', true),
      sideTask
    ]
  };
}

export const UNTAGGED_INBOX_IDS = ['tskuntagged0001', 'tskuntagged0002'];

/** AF6 (AO21): `data` plus two Inbox to-dos with no area (and no project), as captured with Focus on All or
 * on another device, for the focused-Inbox hint stories. Opt-in like the helpers above. */
export function withUntaggedInbox(data: ThingsData, now: Date = new Date()): ThingsData {
  const inboxTask = (id: string, name: string, order: string): Task => ({
    id,
    kind: 'task',
    importance: null,
    name,
    notes: '',
    order,
    status: 'new',
    when: 'anytime',
    isDeleted: false,
    deadline: null,
    upcomingAt: null,
    processedAt: null,
    deletedAt: null,
    createdAt: subDays(now, 1),
    tagIds: [],
    subtasks: [],
    isInbox: true,
    projectId: null
  });

  return {
    ...data,
    tasks: [
      ...data.tasks,
      inboxTask(UNTAGGED_INBOX_IDS[0], 'Call the dentist', 'aX0'),
      inboxTask(UNTAGGED_INBOX_IDS[1], 'Renew the passport', 'aX1')
    ]
  };
}
