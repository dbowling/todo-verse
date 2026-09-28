// Ported from `../app/models/*.js`, `../app/mixins/item-model.js` (Ember Data models + mixin) as plain
// TypeScript types. See `selectors.ts` for the derived/computed properties that used to live on these
// models.

export type When = 'today' | 'upcoming' | 'anytime' | 'someday';

export type Status = 'new' | 'completed' | 'canceled';

/** Matches the plain-object shape used by `../app/components/subtasks-*.js` and `task-form.js`. */
export interface Subtask {
  id: string;
  name: string;
  isCompleted: boolean;
}

export interface Tag {
  id: string;
  name: string;
}

/** E4 (VIEWS_SPEC.md §2.2): how much an item matters, for the Eisenhower matrix and commitments.
 *
 * `null` means "undecided" **on purpose** (VIEWS_SPEC EM3): it is what puts an item in the matrix's Unsorted
 * tray, and every new item starts there. Never collapse it into `'notImportant'` (that is a decision), and
 * never default it to anything else. `'committed'` counts as important (EM4) and requires a deadline
 * (§2.2, enforced by the `commit` action; the server does not enforce it). */
export type Importance = null | 'notImportant' | 'important' | 'committed';

interface ItemBase {
  id: string;
  name: string;
  notes: string;
  /** Fractional-indexing sort key (see `src/models/order.ts`). Compare with plain `<`/`>`, never `localeCompare`. */
  order: string;
  status: Status;
  when: When;
  isDeleted: boolean;
  deadline: Date | null;
  upcomingAt: Date | null;
  processedAt: Date | null;
  deletedAt: Date | null;
  /** `null` = undecided, on purpose (VIEWS_SPEC EM3); see `Importance`. */
  importance: Importance;
  createdAt: Date;
  tagIds: string[];
}

export interface Task extends ItemBase {
  kind: 'task';
  subtasks: Subtask[];
  isInbox: boolean;
  projectId: string | null;
}

export interface Project extends ItemBase {
  kind: 'project';
}

export type Item = Task | Project;

export interface ThingsData {
  tasks: Task[];
  projects: Project[];
  tags: Tag[];
}

export type View =
  | 'inbox'
  | 'today'
  | 'upcoming'
  | 'anytime'
  | 'someday'
  /** K1 (VIEWS_SPEC.md §1.6, KB4): the Kanban board. Client-only UI state, never synced — see
   * DATA_MODEL.md §4. With the `view.kanban` flag off, this falls back to `'today'` (`ViewOutlet`). */
  | 'board'
  /** E2 (VIEWS_SPEC.md §2.6, EM11): the Eisenhower matrix. Client-only UI state, never synced — see
   * DATA_MODEL.md §4. With the `view.eisenhower` flag off, this falls back to `'today'` (`ViewOutlet`). */
  | 'matrix'
  | 'logbook'
  | 'trash'
  | { project: string };
