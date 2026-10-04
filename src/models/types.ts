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
  /** AF1 (AREAS_AND_OKRS.md §3.6): the tag is an area. Still a tag in every other respect. */
  isArea: boolean;
  /** AF1: fractional key for the area's position among areas in the sidebar; `null` when not an area.
   * Compare with plain `<`/`>` (`compareOrder`), never `localeCompare`. */
  areaOrder: string | null;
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
  /** AF1 (AREAS_AND_OKRS.md §3.6): the project's fractional position within each area group, keyed by area
   * tag id. Entries outlive demoting the tag and removing it from the project (they are ignored, then
   * reused). Compare keys with plain `<`/`>`, never `localeCompare`. */
  areaOrder: Record<string, string>;
}

export type Item = Task | Project;

/** A day of the week, `0` (Sunday) to `6` (Saturday), like `Date.getDay()`. */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;

/** How many days count as urgent, today counting as day 1 (PREFERENCES.md PR3). */
export type UrgencyWindow = 1 | 2 | 3 | 7;

/** The signed-in user's synced preferences (PREFERENCES.md, DATA_MODEL.md §1). A singleton, not a
 * collection: it has no `id` on the client (the wire layer addresses the record by the user's id).
 * `null` means **unset, use the default** (PE2): defaults live in `src/models/preferences.ts`, and
 * readers go through `resolvePreferences`, never read these fields directly. */
export interface UserSettings {
  weekStartsOn: Weekday | null;
  urgencyWindow: UrgencyWindow | null;
}

export interface ThingsData {
  tasks: Task[];
  projects: Project[];
  tags: Tag[];
  settings: UserSettings;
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
  | { project: string }
  /** AF1 (AREAS_AND_OKRS.md §3.6): an area's own view. Client-only UI state, never synced — see
   * DATA_MODEL.md §4. Guarded by the `area.focus` flag until AF8; until AF4 builds the view, `ViewOutlet`
   * falls back to `'today'`. */
  | { area: string };
