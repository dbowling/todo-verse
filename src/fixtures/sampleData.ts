import { addDays, subDays } from 'date-fns';
import type { Project, Subtask, Tag, Task, ThingsData } from '../models/types';

// Realistic-ish sample data covering every view described in `CONVERSION_SPEC.md`: inbox, today,
// upcoming (future `upcomingAt`), anytime (incl. project groups), someday (incl. project groups),
// logbook (completed & canceled), trash, and project sub-lists (anytime/upcoming/someday/logbook).

const now = new Date();

export const tags: Tag[] = [
  { id: 'tag-work', name: 'Work' },
  { id: 'tag-personal', name: 'Personal' },
  { id: 'tag-errands', name: 'Errands' },
  { id: 'tag-urgent', name: 'Urgent' }
];

function subtask(id: string, name: string, isCompleted = false): Subtask {
  return { id, name, isCompleted };
}

export const projects: Project[] = [
  {
    id: 'project-website-redesign',
    kind: 'project',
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
    tagIds: ['tag-work']
  },
  {
    id: 'project-japan-trip',
    kind: 'project',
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
    tagIds: ['tag-personal']
  },
  {
    id: 'project-newsletter-relaunch',
    kind: 'project',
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
    tagIds: []
  }
];

export const tasks: Task[] = [
  // --- Inbox ---
  {
    id: 'task-reply-sarah',
    kind: 'task',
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
    tagIds: ['tag-work'],
    subtasks: [],
    isInbox: true,
    projectId: null
  },
  {
    id: 'task-birthday-gift',
    kind: 'task',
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
    tagIds: ['tag-personal'],
    subtasks: [],
    isInbox: true,
    projectId: null
  },

  // --- Today ---
  {
    id: 'task-standup',
    kind: 'task',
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
    tagIds: ['tag-work'],
    subtasks: [],
    isInbox: false,
    projectId: null
  },
  {
    id: 'task-tax-documents',
    kind: 'task',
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
    tagIds: ['tag-urgent', 'tag-errands'],
    subtasks: [],
    isInbox: false,
    projectId: null
  },

  // --- Upcoming ---
  {
    id: 'task-dentist',
    kind: 'task',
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
    tagIds: ['tag-personal'],
    subtasks: [],
    isInbox: false,
    projectId: null
  },
  {
    id: 'task-renew-passport',
    kind: 'task',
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
    tagIds: ['tag-errands'],
    subtasks: [],
    isInbox: false,
    projectId: null
  },

  // --- Anytime (no project) ---
  {
    id: 'task-read-atomic-habits',
    kind: 'task',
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
    tagIds: ['tag-personal'],
    subtasks: [],
    isInbox: false,
    projectId: null
  },
  {
    id: 'task-plan-weekend-trip',
    kind: 'task',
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
      subtask('sub-tent', 'Pack the tent', true),
      subtask('sub-food', 'Buy groceries', false),
      subtask('sub-route', 'Map the route', false)
    ],
    isInbox: false,
    projectId: null
  },

  // --- Someday (no project) ---
  {
    id: 'task-learn-guitar',
    kind: 'task',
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
    id: 'task-rewatch-series',
    kind: 'task',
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
    tagIds: ['tag-personal'],
    subtasks: [],
    isInbox: false,
    projectId: null
  },

  // --- Logbook (completed & canceled, no project) ---
  {
    id: 'task-completed-groceries',
    kind: 'task',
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
    tagIds: ['tag-errands'],
    subtasks: [],
    isInbox: false,
    projectId: null
  },
  {
    id: 'task-canceled-gym',
    kind: 'task',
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
    id: 'task-trashed-old-idea',
    kind: 'task',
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
    id: 'task-wireframes',
    kind: 'task',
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
    tagIds: ['tag-work'],
    subtasks: [
      subtask('sub-homepage', 'Homepage', true),
      subtask('sub-pricing', 'Pricing page', false)
    ],
    isInbox: false,
    projectId: 'project-website-redesign'
  },
  {
    id: 'task-choose-font',
    kind: 'task',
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
    tagIds: ['tag-work'],
    subtasks: [],
    isInbox: false,
    projectId: 'project-website-redesign'
  },
  {
    id: 'task-hosting-quote',
    kind: 'task',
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
    projectId: 'project-website-redesign'
  },

  // --- Project: Plan Japan Trip (someday sub-list) ---
  {
    id: 'task-book-flights',
    kind: 'task',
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
    tagIds: ['tag-personal'],
    subtasks: [],
    isInbox: false,
    projectId: 'project-japan-trip'
  }
];

export const sampleData: ThingsData = { tasks, projects, tags };

// Handy named refs for stories/tests.
export const sampleTag = tags[0];
export const sampleProject = projects[0];
export const sampleCompletedProject = projects[2];
export const sampleTask = tasks[0];
export const sampleTaskWithSubtasks = tasks.find(task => task.id === 'task-plan-weekend-trip')!;
export const sampleOverdueTask = tasks.find(task => task.id === 'task-tax-documents')!;
export const sampleCompletedTask = tasks.find(task => task.id === 'task-completed-groceries')!;
export const sampleCanceledTask = tasks.find(task => task.id === 'task-canceled-gym')!;
export const sampleTrashedTask = tasks.find(task => task.id === 'task-trashed-old-idea')!;
