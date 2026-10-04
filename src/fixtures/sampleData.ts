import { addDays, subDays } from 'date-fns';
import type { Importance, Project, Subtask, Tag, Task, ThingsData } from '../models/types';
import { EMPTY_USER_SETTINGS } from '../models/preferences';

// Realistic-ish sample data covering every view described in `CONVERSION_SPEC.md`: inbox, today,
// upcoming (future `upcomingAt`), anytime (incl. project groups), someday (incl. project groups),
// logbook (completed & canceled), trash, and project sub-lists (anytime/upcoming/someday/logbook).
//
// IDs use PocketBase record format: exactly 15 characters of [a-z0-9].
//
// `importance` (E4): mostly `null` — undecided on purpose (VIEWS_SPEC EM3), so the matrix's Unsorted tray
// has work to do. Stories that need other values use `withImportance` below (E5/E6: importance is store
// data, not a mock context).
//
// Areas (AF1): none in the base data, so every existing story is unchanged. `withAreas` below opts in.

const now = new Date();

export const tags: Tag[] = [
  { id: 'tagwork00000000', name: 'Work', isArea: false, areaOrder: null },
  { id: 'tagpersonal0000', name: 'Personal', isArea: false, areaOrder: null },
  { id: 'tagerrands00000', name: 'Errands', isArea: false, areaOrder: null },
  { id: 'tagurgent000000', name: 'Urgent', isArea: false, areaOrder: null }
];

function subtask(id: string, name: string, isCompleted = false): Subtask {
  return { id, name, isCompleted };
}

export const projects: Project[] = [
  {
    id: 'prjwebsite00000',
    kind: 'project',
    importance: 'important',
    name: 'Website Redesign',
    notes: 'Refresh the marketing site: new visual design, copy pass, and a faster build pipeline.',
    order: 'a0',
    status: 'new',
    when: 'anytime',
    isDeleted: false,
    deadline: addDays(now, 14),
    upcomingAt: null,
    processedAt: null,
    deletedAt: null,
    createdAt: subDays(now, 30),
    tagIds: ['tagwork00000000'],
    areaOrder: {}
  },
  {
    id: 'prjjapantrip000',
    kind: 'project',
    importance: null,
    name: 'Plan Japan Trip',
    notes: 'Flights, JR pass, and a rough itinerary for Tokyo/Kyoto/Osaka.',
    order: 'a1',
    status: 'new',
    when: 'someday',
    isDeleted: false,
    deadline: null,
    upcomingAt: null,
    processedAt: null,
    deletedAt: null,
    createdAt: subDays(now, 10),
    tagIds: ['tagpersonal0000'],
    areaOrder: {}
  },
  {
    id: 'prjnewsletter00',
    kind: 'project',
    importance: null,
    name: 'Newsletter Relaunch',
    notes: 'Old newsletter revamp — shipped and wrapped up.',
    order: 'a2',
    status: 'completed',
    when: 'anytime',
    isDeleted: false,
    deadline: null,
    upcomingAt: null,
    processedAt: subDays(now, 3),
    deletedAt: null,
    createdAt: subDays(now, 60),
    tagIds: [],
    areaOrder: {}
  }
];

export const tasks: Task[] = [
  // --- Inbox ---
  {
    id: 'tskreplysarah00',
    kind: 'task',
    importance: null,
    name: "Reply to Sarah's email",
    notes: 'She asked about the Q3 budget numbers.',
    order: 'a0',
    status: 'new',
    when: 'anytime',
    isDeleted: false,
    deadline: null,
    upcomingAt: null,
    processedAt: null,
    deletedAt: null,
    createdAt: subDays(now, 1),
    tagIds: ['tagwork00000000'],
    subtasks: [],
    isInbox: true,
    projectId: null
  },
  {
    id: 'tskbirthday0000',
    kind: 'task',
    importance: 'notImportant',
    name: "Buy Mom's birthday gift",
    notes: '',
    order: 'a1',
    status: 'new',
    when: 'anytime',
    isDeleted: false,
    deadline: null,
    upcomingAt: null,
    processedAt: null,
    deletedAt: null,
    createdAt: subDays(now, 2),
    tagIds: ['tagpersonal0000'],
    subtasks: [],
    isInbox: true,
    projectId: null
  },

  // --- Today ---
  {
    id: 'tskstandup00000',
    kind: 'task',
    importance: 'important',
    name: 'Daily stand-up meeting',
    notes: '',
    order: 'a2',
    status: 'new',
    when: 'today',
    isDeleted: false,
    deadline: null,
    upcomingAt: null,
    processedAt: null,
    deletedAt: null,
    createdAt: subDays(now, 5),
    tagIds: ['tagwork00000000'],
    subtasks: [],
    isInbox: false,
    projectId: null
  },
  {
    id: 'tsktaxdocs00000',
    kind: 'task',
    importance: 'committed',
    name: 'Submit tax documents',
    notes: 'Overdue — accountant is waiting on these.',
    order: 'a3',
    status: 'new',
    when: 'today',
    isDeleted: false,
    deadline: subDays(now, 4), // overdue
    upcomingAt: null,
    processedAt: null,
    deletedAt: null,
    createdAt: subDays(now, 20),
    tagIds: ['tagurgent000000', 'tagerrands00000'],
    subtasks: [],
    isInbox: false,
    projectId: null
  },

  // --- Upcoming ---
  {
    id: 'tskdentist00000',
    kind: 'task',
    importance: 'important',
    name: 'Dentist appointment',
    notes: '',
    order: 'a4',
    status: 'new',
    when: 'upcoming',
    isDeleted: false,
    deadline: null,
    upcomingAt: addDays(now, 5),
    processedAt: null,
    deletedAt: null,
    createdAt: subDays(now, 7),
    tagIds: ['tagpersonal0000'],
    subtasks: [],
    isInbox: false,
    projectId: null
  },
  {
    id: 'tskrenewpass000',
    kind: 'task',
    importance: 'important',
    name: 'Renew passport',
    notes: 'Needed before the Japan trip.',
    order: 'a5',
    status: 'new',
    when: 'upcoming',
    isDeleted: false,
    deadline: addDays(now, 45),
    upcomingAt: addDays(now, 21),
    processedAt: null,
    deletedAt: null,
    createdAt: subDays(now, 3),
    tagIds: ['tagerrands00000'],
    subtasks: [],
    isInbox: false,
    projectId: null
  },

  // --- Anytime (no project) ---
  {
    id: 'tskreadhabits00',
    kind: 'task',
    importance: 'notImportant',
    name: "Read 'Atomic Habits'",
    notes: '',
    order: 'a6',
    status: 'new',
    when: 'anytime',
    isDeleted: false,
    deadline: null,
    upcomingAt: null,
    processedAt: null,
    deletedAt: null,
    createdAt: subDays(now, 15),
    tagIds: ['tagpersonal0000'],
    subtasks: [],
    isInbox: false,
    projectId: null
  },
  {
    id: 'tskweekendcamp0',
    kind: 'task',
    importance: null,
    name: 'Plan weekend camping trip',
    notes: 'Checklist for the trip.',
    order: 'a7',
    status: 'new',
    when: 'anytime',
    isDeleted: false,
    deadline: null,
    upcomingAt: null,
    processedAt: null,
    deletedAt: null,
    createdAt: subDays(now, 6),
    tagIds: [],
    subtasks: [
      subtask('subtent00000000', 'Pack the tent', true),
      subtask('subfood00000000', 'Buy groceries', false),
      subtask('subroute0000000', 'Map the route', false)
    ],
    isInbox: false,
    projectId: null
  },

  // --- Someday (no project) ---
  {
    id: 'tsklearnguitar0',
    kind: 'task',
    importance: null,
    name: 'Learn to play guitar',
    notes: '',
    order: 'a8',
    status: 'new',
    when: 'someday',
    isDeleted: false,
    deadline: null,
    upcomingAt: null,
    processedAt: null,
    deletedAt: null,
    createdAt: subDays(now, 90),
    tagIds: [],
    subtasks: [],
    isInbox: false,
    projectId: null
  },
  {
    id: 'tskwatchshow000',
    kind: 'task',
    importance: 'notImportant',
    name: 'Rewatch that show everyone recommended',
    notes: '',
    order: 'a9',
    status: 'new',
    when: 'someday',
    isDeleted: false,
    deadline: null,
    upcomingAt: null,
    processedAt: null,
    deletedAt: null,
    createdAt: subDays(now, 40),
    tagIds: ['tagpersonal0000'],
    subtasks: [],
    isInbox: false,
    projectId: null
  },

  // --- Logbook (completed & canceled, no project) ---
  {
    id: 'tskcompleted000',
    kind: 'task',
    importance: null,
    name: 'Buy groceries',
    notes: '',
    order: 'aA',
    status: 'completed',
    when: 'today',
    isDeleted: false,
    deadline: null,
    upcomingAt: null,
    processedAt: subDays(now, 1),
    deletedAt: null,
    createdAt: subDays(now, 2),
    tagIds: ['tagerrands00000'],
    subtasks: [],
    isInbox: false,
    projectId: null
  },
  {
    id: 'tskcanceled0000',
    kind: 'task',
    importance: null,
    name: 'Sign up for the gym',
    notes: 'Decided to run outside instead.',
    order: 'aB',
    status: 'canceled',
    when: 'anytime',
    isDeleted: false,
    deadline: null,
    upcomingAt: null,
    processedAt: subDays(now, 8),
    deletedAt: null,
    createdAt: subDays(now, 25),
    tagIds: [],
    subtasks: [],
    isInbox: false,
    projectId: null
  },

  // --- Trash ---
  {
    id: 'tsktrashed00000',
    kind: 'task',
    importance: null,
    name: 'Old idea that went nowhere',
    notes: '',
    order: 'aC',
    status: 'new',
    when: 'anytime',
    isDeleted: true,
    deadline: null,
    upcomingAt: null,
    processedAt: null,
    deletedAt: subDays(now, 2),
    createdAt: subDays(now, 50),
    tagIds: [],
    subtasks: [],
    isInbox: false,
    projectId: null
  },

  // --- Project: Website Redesign (anytime + logbook sub-lists) ---
  {
    id: 'tskwireframes00',
    kind: 'task',
    importance: 'important',
    name: 'Draft homepage wireframes',
    notes: '',
    order: 'aD',
    status: 'new',
    when: 'anytime',
    isDeleted: false,
    deadline: null,
    upcomingAt: null,
    processedAt: null,
    deletedAt: null,
    createdAt: subDays(now, 12),
    tagIds: ['tagwork00000000'],
    subtasks: [
      subtask('subhomepage0000', 'Homepage', true),
      subtask('subpricing00000', 'Pricing page', false)
    ],
    isInbox: false,
    projectId: 'prjwebsite00000'
  },
  {
    id: 'tskchoosefont00',
    kind: 'task',
    importance: null,
    name: 'Choose a new typeface',
    notes: '',
    order: 'aE',
    status: 'completed',
    when: 'anytime',
    isDeleted: false,
    deadline: null,
    upcomingAt: null,
    processedAt: subDays(now, 4),
    deletedAt: null,
    createdAt: subDays(now, 18),
    tagIds: ['tagwork00000000'],
    subtasks: [],
    isInbox: false,
    projectId: 'prjwebsite00000'
  },
  {
    id: 'tskhostingquote',
    kind: 'task',
    importance: null,
    name: 'Get a quote for hosting',
    notes: '',
    order: 'aF',
    status: 'new',
    when: 'upcoming',
    isDeleted: false,
    deadline: null,
    upcomingAt: addDays(now, 3),
    processedAt: null,
    deletedAt: null,
    createdAt: subDays(now, 9),
    tagIds: [],
    subtasks: [],
    isInbox: false,
    projectId: 'prjwebsite00000'
  },

  // --- Project: Plan Japan Trip (someday sub-list) ---
  {
    id: 'tskbookflights0',
    kind: 'task',
    importance: null,
    name: 'Book flights',
    notes: '',
    order: 'aG',
    status: 'new',
    when: 'someday',
    isDeleted: false,
    deadline: null,
    upcomingAt: null,
    processedAt: null,
    deletedAt: null,
    createdAt: subDays(now, 5),
    tagIds: ['tagpersonal0000'],
    subtasks: [],
    isInbox: false,
    projectId: 'prjjapantrip000'
  }
];

export const sampleData: ThingsData = { tasks, projects, tags, settings: EMPTY_USER_SETTINGS };

// Handy named refs for stories/tests.
export const sampleTag = tags[0];
export const sampleProject = projects[0];
export const sampleCompletedProject = projects[2];
export const sampleTask = tasks[0];
export const sampleTaskWithSubtasks = tasks.find(task => task.id === 'tskweekendcamp0')!;
export const sampleOverdueTask = tasks.find(task => task.id === 'tsktaxdocs00000')!;
export const sampleCompletedTask = tasks.find(task => task.id === 'tskcompleted000')!;
export const sampleCanceledTask = tasks.find(task => task.id === 'tskcanceled0000')!;
export const sampleTrashedTask = tasks.find(task => task.id === 'tsktrashed00000')!;

/** A copy of `data` with the given items' `importance` replaced (by id; tasks and projects). Anything not
 * listed keeps its value. */
export function withImportance(data: ThingsData, changes: Record<string, Importance>): ThingsData {
  const apply = <T extends { id: string; importance: Importance }>(item: T): T =>
    item.id in changes ? { ...item, importance: changes[item.id] } : item;
  return { ...data, tasks: data.tasks.map(apply), projects: data.projects.map(apply) };
}

export const AREA_WORK_ID = 'tagwork00000000';
export const AREA_PERSONAL_ID = 'tagpersonal0000';
export const MULTI_AREA_PROJECT_ID = 'prjquarterplan0';

/** A copy of `data` with two areas and a multi-area project, for stories and tests (AF1, opt-in so the base
 * fixtures stay as they are): `Work` and `Personal` become areas (`areaOrder` `a0`, `a1`), the projects
 * already tagged with them get their key in that group (`Website Redesign` is Work's `a0`, `Plan Japan
 * Trip` is Personal's `a0`), and a new project, `Quarterly Planning`, carries **both** tags (key `a1` in
 * each group) with two to-dos. Works on `sampleData`; on other data it only touches what it finds. */
export function withAreas(data: ThingsData): ThingsData {
  const areaKeys: Record<string, string> = { [AREA_WORK_ID]: 'a0', [AREA_PERSONAL_ID]: 'a1' };
  const tags = data.tags.map(tag =>
    tag.id in areaKeys ? { ...tag, isArea: true, areaOrder: areaKeys[tag.id] } : tag
  );

  // Each existing project already in an area's group gets `a0` there (the first of its group).
  const projects = data.projects.map(project => {
    const areaOrder = { ...project.areaOrder };
    for (const tagId of Object.keys(areaKeys)) {
      if (project.tagIds.includes(tagId) && areaOrder[tagId] === undefined) {
        areaOrder[tagId] = 'a0';
      }
    }
    return { ...project, areaOrder };
  });

  const multiProject: Project = {
    id: MULTI_AREA_PROJECT_ID,
    kind: 'project',
    importance: null,
    name: 'Quarterly Planning',
    notes: 'Spans both work and home: shows under each of its areas.',
    order: 'a3',
    status: 'new',
    when: 'anytime',
    isDeleted: false,
    deadline: null,
    upcomingAt: null,
    processedAt: null,
    deletedAt: null,
    createdAt: subDays(now, 5),
    tagIds: [AREA_WORK_ID, AREA_PERSONAL_ID],
    areaOrder: { [AREA_WORK_ID]: 'a1', [AREA_PERSONAL_ID]: 'a1' }
  };

  const multiTasks: Task[] = [
    ['tskplanreview00', 'Review last quarter', 'aH'],
    ['tskplanbudget00', 'Draft the budget', 'aI']
  ].map(([id, name, order]) => ({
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
    createdAt: subDays(now, 5),
    tagIds: [],
    subtasks: [],
    isInbox: false,
    projectId: MULTI_AREA_PROJECT_ID
  }));

  return {
    ...data,
    tags,
    projects: [...projects, multiProject],
    tasks: [...data.tasks, ...multiTasks]
  };
}
