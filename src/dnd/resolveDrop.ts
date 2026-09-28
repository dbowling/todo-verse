// Pure drag-and-drop resolution logic: given the ids being dragged, the target they were dropped on and
// the current data, decides whether the drop is a no-op, invalid, needs a confirmation or a date picker,
// or should just apply. See the plan's "Validation rules (resolveDrop)" table — this file is a direct
// port of that table into code, kept free of React/dnd-kit/UI concerns so it can be unit tested in
// isolation and reused by both the sidebar and list drop targets.

import type { Item, Project, Status, Task, ThingsData, When } from '../models/types';
import {
  effectiveWhen,
  isActive,
  isProcessed,
  projectActiveTasks,
  projectHasActiveTasks
} from '../models/selectors';
import type { DropTarget } from './types';

export type DropEffect =
  | { type: 'moveToProject'; projectId: string }
  | { type: 'moveToInbox' }
  | { type: 'setWhen'; when: 'today' | 'anytime' | 'someday' }
  | { type: 'complete' }
  | { type: 'delete' }
  | { type: 'addTag'; tagId: string };

/** K5 (VIEWS_SPEC.md §1.3, KB16): a board drop's position — the neighbours (by id) it landed between in
 * the target column. Carried alongside a resolution rather than baked into `DropEffect`/`DropHandlers`'s
 * existing per-effect methods, so every non-board caller (the sidebar, tag chips) is unaffected: they
 * never pass one, and `applyEffect` below only reaches for `handlers.moveToColumn` when one is present. */
export interface DropPosition {
  beforeId?: string;
  afterId?: string;
}

export type DropResolution =
  | { kind: 'noop' }
  | { kind: 'reject'; message: string }
  | {
      kind: 'apply';
      effect: DropEffect;
      ids: string[];
      restoreIds: string[];
      position?: DropPosition;
    }
  | {
      kind: 'confirm';
      effect: DropEffect;
      ids: string[];
      restoreIds: string[];
      title: string;
      message: string;
      confirmLabel: string;
      tone: 'default' | 'danger';
      position?: DropPosition;
    }
  | {
      kind: 'pickDate';
      ids: string[];
      restoreIds: string[];
      selectedDate: Date | null;
      position?: DropPosition;
    };

/**
 * The set of item ids a drag operates on: the whole selection if the dragged item is part of it,
 * otherwise just the dragged item ("Multi-select" in the plan's Owner decisions).
 */
export function resolveDragIds(activeItemId: string, selection: readonly string[]): string[] {
  if (selection.includes(activeItemId)) {
    return [...selection];
  }
  return [activeItemId];
}

function itemLabel(item: Item): string {
  const fallback = item.kind === 'project' ? 'New project' : 'New To-Do';
  return item.name || fallback;
}

/** `'Name'` for a single item, `N items` otherwise, as used in reject/confirm messages. */
export function describeItems(items: Item[]): string {
  if (items.length === 1) {
    return `'${itemLabel(items[0])}'`;
  }
  return `${items.length} items`;
}

function findItem(data: ThingsData, id: string): Item | undefined {
  return (
    data.tasks.find(task => task.id === id) ?? data.projects.find(project => project.id === id)
  );
}

function isProject(item: Item): item is Project {
  return item.kind === 'project';
}

function isTask(item: Item): item is Task {
  return item.kind === 'task';
}

export function resolveDrop(
  ids: string[],
  target: DropTarget,
  data: ThingsData,
  now: Date,
  /** K5 (KB16): a board drop's position, known only for a board-origin drag onto another column
   * (`AppDndProvider`). Threaded straight into the `apply`/`confirm`/`pickDate` resolution for every
   * target that's a board column (inbox/today/anytime/someday/upcoming/logbook) — ignored for the rest
   * (project/trash/tag), which the board never targets. */
  position?: DropPosition
): DropResolution {
  const items = ids
    .map(id => findItem(data, id))
    .filter((item): item is Item => item !== undefined);

  if (items.length === 0) {
    return { kind: 'noop' };
  }

  const projects = items.filter(isProject);
  const tasks = items.filter(isTask);
  const deleted = items.filter(item => item.isDeleted);
  const restoreIds = deleted.map(item => item.id);

  switch (target.type) {
    case 'project': {
      const project = data.projects.find(p => p.id === target.projectId);
      if (!project || !isActive(project, now)) {
        return { kind: 'reject', message: 'That project is no longer available' };
      }
      if (items.some(item => item.id === target.projectId)) {
        return { kind: 'reject', message: "A project can't be moved onto itself" };
      }
      if (projects.length > 0) {
        return {
          kind: 'reject',
          message:
            items.length === 1
              ? "A project can't be moved into a project"
              : "Projects can't be moved into a project. Nothing was moved."
        };
      }

      const alreadyInProject = (task: Task) =>
        task.projectId === target.projectId && !task.isInbox && !task.isDeleted;
      if (tasks.every(alreadyInProject)) {
        return { kind: 'noop' };
      }

      return {
        kind: 'apply',
        effect: { type: 'moveToProject', projectId: target.projectId },
        ids: tasks.filter(task => !alreadyInProject(task)).map(task => task.id),
        restoreIds
      };
    }

    case 'inbox': {
      if (projects.length > 0) {
        return {
          kind: 'reject',
          message:
            items.length === 1
              ? "A project can't be moved to the Inbox"
              : "Projects can't be moved to the Inbox. Nothing was moved."
        };
      }

      // K5 (KB15): a processed (completed or canceled) task dropped on Inbox is reopened even if it was
      // already flagged `isInbox` — otherwise a canceled inbox task's drop would noop instead of
      // reopening it via `moveTasksToInbox`.
      const alreadyInInbox = (task: Task) => task.isInbox && !task.isDeleted && !isProcessed(task);
      if (tasks.every(alreadyInInbox)) {
        return { kind: 'noop' };
      }

      return {
        kind: 'apply',
        effect: { type: 'moveToInbox' },
        ids: tasks.filter(task => !alreadyInInbox(task)).map(task => task.id),
        restoreIds,
        position
      };
    }

    case 'today':
    case 'anytime':
    case 'someday': {
      const when = target.type;
      const isNoopFor = (item: Item) =>
        effectiveWhen(item, now) === when &&
        item.status === 'new' &&
        !item.isDeleted &&
        !(isTask(item) && item.isInbox);

      if (items.every(isNoopFor)) {
        return { kind: 'noop' };
      }

      return {
        kind: 'apply',
        effect: { type: 'setWhen', when },
        ids: items.filter(item => !isNoopFor(item)).map(item => item.id),
        restoreIds,
        position
      };
    }

    case 'upcoming': {
      // K11 (DATA_MODEL.md §3.1, KB12): `upcomingAt` is kept whenever a move only relaxes scheduling
      // (Anytime/Someday/Done), not just while the item is currently upcoming — so a single item's kept
      // date preselects here regardless of its current `when`.
      const single = items.length === 1 ? items[0] : null;
      const selectedDate = single?.upcomingAt ?? null;
      return {
        kind: 'pickDate',
        ids: items.map(item => item.id),
        restoreIds,
        selectedDate,
        position
      };
    }

    case 'logbook': {
      const isAlreadyLogged = (item: Item) => isProcessed(item) && !item.isDeleted;
      if (items.every(isAlreadyLogged)) {
        return { kind: 'noop' };
      }

      let message = `Complete ${describeItems(items)}?`;
      const unprocessedProjectsWithActiveTasks = projects.filter(
        project => !isAlreadyLogged(project) && projectHasActiveTasks(project, data, now)
      );
      if (unprocessedProjectsWithActiveTasks.length > 0) {
        const openCount = unprocessedProjectsWithActiveTasks.reduce(
          (sum, project) => sum + projectActiveTasks(project, data, now).length,
          0
        );
        message += ` Its ${openCount} open to-dos will be completed too.`;
      }

      return {
        kind: 'confirm',
        effect: { type: 'complete' },
        ids: items.filter(item => !isAlreadyLogged(item)).map(item => item.id),
        restoreIds,
        title: 'Logbook',
        message,
        confirmLabel: 'Complete',
        tone: 'default',
        position
      };
    }

    case 'trash': {
      if (items.every(item => item.isDeleted)) {
        return { kind: 'noop' };
      }

      return {
        kind: 'confirm',
        effect: { type: 'delete' },
        ids: items.filter(item => !item.isDeleted).map(item => item.id),
        // Dropping a deleted item on Trash is a no-op for that item (never restores it here).
        restoreIds: [],
        title: 'Trash',
        message: `Move ${describeItems(items)} to Trash?`,
        confirmLabel: 'Move to Trash',
        tone: 'danger'
      };
    }

    case 'tag': {
      const tag = data.tags.find(t => t.id === target.tagId);
      if (!tag) {
        return { kind: 'reject', message: 'That tag no longer exists' };
      }

      const hasTag = (item: Item) => item.tagIds.includes(target.tagId);
      if (items.every(item => hasTag(item) && !item.isDeleted)) {
        return { kind: 'noop' };
      }

      return {
        kind: 'apply',
        effect: { type: 'addTag', tagId: target.tagId },
        ids: items.filter(item => !hasTag(item) || item.isDeleted).map(item => item.id),
        restoreIds
      };
    }
  }
}

/** A board drop's effect, as a `moveToColumn` `column` target — `resolveDrop`'s board-facing effects
 * (`moveToInbox`/`setWhen`/`complete`) each map to exactly one; `moveToProject`/`delete`/`addTag` never
 * carry a `position` (the board never targets a project, Trash or a tag), so they have none. */
function boardColumnForEffect(
  effect: DropEffect
): 'inbox' | 'today' | 'anytime' | 'someday' | 'done' | null {
  switch (effect.type) {
    case 'moveToInbox':
      return 'inbox';
    case 'setWhen':
      return effect.when;
    case 'complete':
      return 'done';
    default:
      return null;
  }
}

export interface DropHandlers {
  moveTasksToProject(ids: string[], projectId: string): void;
  moveTasksToInbox(ids: string[]): void;
  setItemsWhen(ids: string[], when: When, date?: Date | null): void;
  markItemsAs(ids: string[], status: Status): void;
  deleteItems(ids: string[]): void;
  undeleteItems(ids: string[]): void;
  addItemTag(id: string, tagId: string): void;
  /** K5 (VIEWS_SPEC.md §1.3, KB16): the board's positioned drop — `applyEffect` reaches for this instead
   * of the effect-specific method above whenever a resolution carries a `position`. */
  moveToColumn(
    ids: string[],
    column: 'inbox' | 'today' | 'anytime' | 'someday' | 'upcoming' | 'done',
    options: { date?: Date | null; position?: DropPosition }
  ): void;
}

export interface DropUi {
  warn(message: string): void;
  confirm(
    req: { title: string; message: string; confirmLabel: string; tone: 'default' | 'danger' },
    onConfirm: () => void
  ): void;
  pickDate(
    ids: string[],
    restoreIds: string[],
    selectedDate: Date | null,
    position?: DropPosition
  ): void;
}

function applyEffect(
  effect: DropEffect,
  ids: string[],
  restoreIds: string[],
  handlers: DropHandlers,
  position?: DropPosition
): void {
  if (restoreIds.length > 0) {
    handlers.undeleteItems(restoreIds);
  }

  if (position) {
    const column = boardColumnForEffect(effect);
    if (column) {
      handlers.moveToColumn(ids, column, { position });
      return;
    }
  }

  switch (effect.type) {
    case 'moveToProject':
      handlers.moveTasksToProject(ids, effect.projectId);
      return;
    case 'moveToInbox':
      handlers.moveTasksToInbox(ids);
      return;
    case 'setWhen':
      handlers.setItemsWhen(ids, effect.when);
      return;
    case 'complete':
      handlers.markItemsAs(ids, 'completed');
      return;
    case 'delete':
      handlers.deleteItems(ids);
      return;
    case 'addTag':
      ids.forEach(id => handlers.addItemTag(id, effect.tagId));
      return;
  }
}

export function executeDrop(
  res: DropResolution,
  handlers: DropHandlers,
  ui: DropUi,
  onApplied?: (effect: DropEffect | { type: 'setWhen' }, ids: string[]) => void
): void {
  switch (res.kind) {
    case 'noop':
      return;

    case 'reject':
      ui.warn(res.message);
      return;

    case 'apply':
      applyEffect(res.effect, res.ids, res.restoreIds, handlers, res.position);
      onApplied?.(res.effect, res.ids);
      return;

    case 'confirm':
      ui.confirm(
        { title: res.title, message: res.message, confirmLabel: res.confirmLabel, tone: res.tone },
        () => {
          applyEffect(res.effect, res.ids, res.restoreIds, handlers, res.position);
          onApplied?.(res.effect, res.ids);
        }
      );
      return;

    case 'pickDate':
      ui.pickDate(res.ids, res.restoreIds, res.selectedDate, res.position);
      return;
  }
}
