// The reconciler of the Apple Reminders bridge (REMINDERS_SYNC.md §8): given Toverse's data, a snapshot of
// Reminders, the link table and the shadow, work out what has to change on each side. It is PURE: it never
// calls the adapter or the store, never reads a clock (`now` is an input) and never mutates its inputs.
// `bridge.ts` (R6) applies the output; `README.md` in this folder says how.
//
// The shape of a run:
//   1. Pairings: which Reminders lists and which Toverse projects/Inbox take part (R7). A pairing whose list
//      or project has gone is skipped for the run and logged.
//   2. Pairing records (§8.2): every snapshot reminder is matched to a link by reminder id, else external id,
//      else a retired link. Unmatched ones are new.
//   3. Three-way merge per linked pair (§8.3), field by field against the shadow, with R10's winner rule.
//   4. Deletes (§8.4), unpaired-list moves and out-of-scope tasks (§7), twin matching and creates both ways.
//   5. The shadow is rewritten to the merged values, which is what makes the next run a no-op (R16).
//
// Where the spec leaves room, this file decides, and each decision is marked "Decision:" below so a reviewer
// can find it; the README repeats the list.

import { keyAfterLast } from '../models/order';
import type { Status, Task, ThingsData, When } from '../models/types';
import { generateId } from '../state/id';
import { reducer, type TaskPatch } from '../state/reducer';
import {
  deadlineAlarmDateFromTask,
  dueEquals,
  dueFromTask,
  localDateString,
  mirroredFieldsFromReminder,
  mirroredFieldsFromTask,
  normalizeName,
  normalizeNotes,
  notesForReminder,
  sameSchedule,
  scheduleEquals,
  statusFromCompleted,
  whenFromDue,
  type Due,
  type Schedule
} from './mapping';
import type {
  BridgeSettings,
  Link,
  LogEntry,
  LogKind,
  MirroredFields,
  Pairing,
  PairingTarget,
  ReminderList,
  ReminderRecord,
  ReminderUpsert,
  Shadow
} from './types';

export interface ReconcileInput {
  data: ThingsData;
  /** Reminders to reconcile. Decision: it should cover every list, not only the paired ones (the reconciler
   * ignores unpaired lists' reminders unless a link points at them): that is the only way to tell a reminder
   * moved to an unpaired list (§7, unlink) from a deleted one (§8.4, trash). See the README. */
  snapshot: ReminderRecord[];
  lists: ReminderList[];
  links: Link[];
  shadow: Shadow;
  settings: BridgeSettings;
  now: Date;
  /** `false` when `fetch()` failed or was partial: a missing reminder is then never read as deleted (§8.4),
   * and nothing is created in Reminders. */
  fetchSucceeded: boolean;
  /** Only compute `preview`: no store ops, upserts, removals, links, shadow or log. */
  dryRun?: boolean;
}

/** What `bridge.ts` dispatches, in the order listed in `ReconcileOutput.storeOps` (§8.5): creates, then
 * updates, marks, schedules and moves, then deletes. */
export type StoreOp =
  | { type: 'createTask'; task: Task }
  | { type: 'updateTask'; id: string; patch: TaskPatch }
  | { type: 'markItemsAs'; ids: string[]; status: Status }
  | { type: 'setItemsWhen'; ids: string[]; when: When; date: Date | null }
  | { type: 'moveTasksToProject'; ids: string[]; projectId: string }
  | { type: 'moveTasksToInbox'; ids: string[] }
  | { type: 'deleteItems'; ids: string[] };

export interface ReconcileOutput {
  storeOps: StoreOp[];
  /** `taskId` lets the bridge build the `Link` from `save()`'s result: an upsert without an `id` creates. */
  upserts: Array<ReminderUpsert & { taskId: string }>;
  /** Reminder ids to `remove()`. */
  removals: string[];
  /** Links as they should be stored. A reminder created by an upsert has no link yet: the bridge adds it. */
  nextLinks: Link[];
  /** The shadow as it should be stored, including an entry (keyed by task id) for every reminder an upsert
   * creates. */
  nextShadow: Shadow;
  log: LogEntry[];
  preview: {
    toToverse: Array<{ title: string; target: PairingTarget }>;
    toReminders: Array<{ name: string; listId: string }>;
    linkedTwins: Array<{ name: string }>;
    repeatingSkipped: number;
    unpairedListsSeen: string[];
  };
}

/** Where a task sits relative to the pairings. */
type Location = { kind: 'list'; listId: string } | { kind: 'inactive' } | { kind: 'none' };

/** The outcome of comparing one field three ways (§8.3). */
type Verdict = 'none' | 'toverse' | 'reminders' | 'agree' | 'conflict';

interface RankedOp {
  rank: number;
  op: StoreOp;
}

const RANK_CREATE = 0;
const RANK_PATCH = 1;
const RANK_MOVE = 2;
const RANK_SCHEDULE = 3;
const RANK_MARK = 4;
const RANK_DELETE = 5;

function verdict(tChanged: boolean, rChanged: boolean, equalNow: boolean): Verdict {
  if (!tChanged && !rChanged) return 'none';
  if (tChanged && !rChanged) return 'toverse';
  if (!tChanged && rChanged) return 'reminders';
  return equalNow ? 'agree' : 'conflict';
}

function normalizedKey(name: string): string {
  return normalizeName(name).trim().toLowerCase();
}

function quote(text: string): string {
  return `"${text}"`;
}

/** Applies one of the reducer's own actions to a single task, to learn what the store will make of it. */
function simulateMoveToInbox(task: Task, data: ThingsData): Task {
  const next = reducer(
    { tasks: [task], projects: data.projects, tags: [] },
    { type: 'MOVE_TASKS_TO_INBOX', ids: [task.id] }
  );
  return next.tasks[0] ?? task;
}

function simulateMoveToProject(task: Task, data: ThingsData, projectId: string): Task {
  const next = reducer(
    { tasks: [task], projects: data.projects, tags: [] },
    { type: 'MOVE_TASKS_TO_PROJECT', ids: [task.id], projectId }
  );
  return next.tasks[0] ?? task;
}

export function reconcile(input: ReconcileInput): ReconcileOutput {
  const { data, snapshot, lists, settings, now, fetchSucceeded } = input;
  const outbound = settings.outbound;
  const at = now.toISOString();

  const log: LogEntry[] = [];
  const ranked: RankedOp[] = [];
  const upserts: Array<ReminderUpsert & { taskId: string }> = [];
  const removals = new Set<string>();
  const nextShadow: Shadow = { ...input.shadow };
  const pendingShadowIds = new Set<string>();
  const preview: ReconcileOutput['preview'] = {
    toToverse: [],
    toReminders: [],
    linkedTwins: [],
    repeatingSkipped: 0,
    unpairedListsSeen: []
  };
  const unpairedSeen = new Set<string>();

  function note(
    kind: LogKind,
    message: string,
    ids: { taskId?: string; reminderId?: string } = {}
  ): void {
    log.push({ at, kind, message, ...ids });
  }

  const taskById = new Map(data.tasks.map(task => [task.id, task]));
  const projectById = new Map(data.projects.map(project => [project.id, project]));
  const listIds = new Set(lists.map(list => list.id));

  // --- 1. Pairings -----------------------------------------------------------------------------------

  /** Active pairings by Reminders list id. */
  const pairingByList = new Map<string, Pairing>();
  const pairingByProject = new Map<string, Pairing>();
  let inboxPairing: Pairing | undefined;
  /** Pairings skipped this run (their list or project is gone), by list id, with what they covered. */
  const inactiveLists = new Set<string>();
  const inactiveProjects = new Set<string>();
  let inboxInactive = false;

  for (const pairing of settings.pairings) {
    if (pairingByList.has(pairing.listId) || inactiveLists.has(pairing.listId)) continue;
    let reason: string | null = null;
    if (!listIds.has(pairing.listId)) {
      reason = `the list ${quote(pairing.listTitle)} is no longer in Reminders`;
    } else if (pairing.target.kind === 'project') {
      const project = projectById.get(pairing.target.projectId);
      if (!project || project.isDeleted) {
        reason = `its Toverse project is gone`;
      }
    }
    if (reason !== null) {
      // Decision: a paired list that vanished is skipped (and logged once per run); the settings row is the
      // bridge's and the UI's to drop (§8.4, §9.6), not this function's.
      inactiveLists.add(pairing.listId);
      if (pairing.target.kind === 'project') inactiveProjects.add(pairing.target.projectId);
      else inboxInactive = true;
      note('error', `Skipped the pairing for ${quote(pairing.listTitle)}: ${reason}`);
      continue;
    }
    pairingByList.set(pairing.listId, pairing);
    if (pairing.target.kind === 'project') {
      if (!pairingByProject.has(pairing.target.projectId)) {
        pairingByProject.set(pairing.target.projectId, pairing);
      }
    } else if (!inboxPairing) {
      inboxPairing = pairing;
    }
  }

  /** Where a task sits relative to the pairings (§7 `isInbox`/`projectId` row). A task that is neither in
   * the Inbox nor in a project is "loose". Decision: a loose task that is linked into the Inbox pairing stays
   * there: scheduling an Inbox to-do in Toverse ("processing" it, `setItemsWhen` clears `isInbox`) must flow
   * back as a date (§9.2), not unlink it. Any other loose task is out of scope. */
  function locate(task: Task, base: MirroredFields | null): Location {
    if (task.isInbox) {
      if (inboxPairing) return { kind: 'list', listId: inboxPairing.listId };
      return inboxInactive ? { kind: 'inactive' } : { kind: 'none' };
    }
    if (task.projectId) {
      const pairing = pairingByProject.get(task.projectId);
      if (pairing) return { kind: 'list', listId: pairing.listId };
      return inactiveProjects.has(task.projectId) ? { kind: 'inactive' } : { kind: 'none' };
    }
    if (base) {
      const pairing = pairingByList.get(base.listId);
      if (pairing?.target.kind === 'inbox') return { kind: 'list', listId: base.listId };
      if (inactiveLists.has(base.listId)) return { kind: 'inactive' };
    }
    return { kind: 'none' };
  }

  // --- 2. Links --------------------------------------------------------------------------------------

  const workingLinks: Link[] = input.links.map(link => ({ ...link }));
  const dropped = new Set<Link>();
  const activeByReminder = new Map<string, Link>();
  const activeByExternal = new Map<string, Link>();
  const retiredByReminder = new Map<string, Link>();
  const retiredByExternal = new Map<string, Link>();
  const activeByTask = new Map<string, Link>();

  function indexLink(link: Link): void {
    if (link.retired) {
      if (!retiredByReminder.has(link.reminderId)) retiredByReminder.set(link.reminderId, link);
      if (link.externalId && !retiredByExternal.has(link.externalId)) {
        retiredByExternal.set(link.externalId, link);
      }
    } else {
      if (!activeByReminder.has(link.reminderId)) activeByReminder.set(link.reminderId, link);
      if (link.externalId && !activeByExternal.has(link.externalId)) {
        activeByExternal.set(link.externalId, link);
      }
      if (!activeByTask.has(link.taskId)) activeByTask.set(link.taskId, link);
    }
  }
  for (const link of workingLinks) indexLink(link);

  /** A task has at most one active link; an older retired one being dropped must not unseat it. */
  function forgetActive(link: Link): void {
    if (activeByTask.get(link.taskId) === link) activeByTask.delete(link.taskId);
  }

  function retire(link: Link, reason: 'deleted' | 'unpaired'): void {
    link.retired = true;
    link.retiredReason = reason;
    forgetActive(link);
    if (reason === 'deleted') delete nextShadow[link.taskId];
    // The retired lookup maps are only read before retirement happens in the same run for other reminders,
    // so a freshly retired link needs no re-indexing.
  }

  function drop(link: Link): void {
    dropped.add(link);
    forgetActive(link);
    // The shadow belongs to the task's live link, if it has one: dropping an old retired link keeps it.
    if (!activeByTask.has(link.taskId)) delete nextShadow[link.taskId];
  }

  function newLink(task: Task, rec: ReminderRecord): Link {
    const link: Link = {
      taskId: task.id,
      reminderId: rec.id,
      externalId: rec.externalId,
      listId: rec.listId,
      retired: false
    };
    workingLinks.push(link);
    activeByTask.set(task.id, link);
    return link;
  }

  /** The link for a reminder (§8.2): by reminder id, else external id, else a retired link. A retired link is
   * matched by either id: Decision: the spec names only `externalId` for the retired lookup, but the local
   * identifier is usually stable across a list move and costs nothing to try. */
  function findLink(rec: ReminderRecord): Link | undefined {
    return (
      activeByReminder.get(rec.id) ??
      (rec.externalId ? activeByExternal.get(rec.externalId) : undefined) ??
      (rec.externalId ? retiredByExternal.get(rec.externalId) : undefined) ??
      retiredByReminder.get(rec.id)
    );
  }

  // --- Merge machinery -------------------------------------------------------------------------------

  function emit(rank: number, op: StoreOp): void {
    ranked.push({ rank, op });
  }

  function writeSchedule(task: Task, target: Schedule): void {
    if (
      task.status === 'new' &&
      !task.isDeleted &&
      !task.isInbox &&
      !scheduleEquals(task, target)
    ) {
      emit(RANK_SCHEDULE, {
        type: 'setItemsWhen',
        ids: [task.id],
        when: target.when,
        date: target.upcomingAt
      });
    } else if (!scheduleEquals(task, target)) {
      // `setItemsWhen` would also clear `isInbox` (processing the to-do) and reopen a completed one
      // (DATA_MODEL §3.1), which a date arriving from Reminders must not do; a plain patch only sets the date.
      emit(RANK_SCHEDULE, {
        type: 'updateTask',
        id: task.id,
        patch: { when: target.when, upcomingAt: target.upcomingAt }
      });
    }
  }

  /** The three-way merge of one linked pair (§8.3). `base` is the shadow entry, or `null` when there is none
   * (a first-sync twin, or a link whose shadow was lost): every field that differs is then a conflict, softened
   * for notes and the due date, where an empty side is not a deliberate "clear". */
  function mergePair(
    task: Task,
    rec: ReminderRecord,
    link: Link,
    base: MirroredFields | null
  ): void {
    const loc = locate(task, base);
    if (loc.kind === 'inactive') return;
    if (loc.kind === 'none') {
      // Decision: a linked task that is no longer in any paired project or the Inbox pairing has left the
      // scope: retire the link, leave the reminder where it is, log it (§7 `isInbox`/`projectId` row).
      retire(link, 'unpaired');
      note('unlink', `${quote(task.name)} left the synced lists; its reminder was left as it is`, {
        taskId: task.id,
        reminderId: rec.id
      });
      return;
    }

    const hasBase = base !== null;
    const T = mirroredFieldsFromTask(task, loc.listId, deadlineAlarmDateFromTask(task), now);
    const R = mirroredFieldsFromReminder(rec);
    const out: MirroredFields = { ...T };
    const patch: TaskPatch = {};
    const upsert: ReminderUpsert & { taskId: string } = {
      taskId: task.id,
      id: rec.id,
      listId: rec.listId
    };
    let upsertDirty = false;
    const ids = { taskId: task.id, reminderId: rec.id };

    // name -------------------------------------------------------------------------------------------
    {
      const v = verdict(
        hasBase ? T.name !== base.name : T.name !== R.name,
        hasBase ? R.name !== base.name : T.name !== R.name,
        T.name === R.name
      );
      if (v === 'reminders') {
        if (T.name !== R.name) {
          patch.name = rec.title;
          note('import', `Renamed ${quote(task.name)} to ${quote(R.name)} from Reminders`, ids);
        }
        out.name = R.name;
      } else if (v === 'toverse' || v === 'conflict') {
        if (T.name === R.name) {
          out.name = T.name;
        } else if (outbound) {
          upsert.title = T.name;
          upsertDirty = true;
          out.name = T.name;
          if (v === 'conflict') {
            note(
              'conflict',
              `Kept Toverse's title for ${quote(T.name)} (Reminders had ${quote(R.name)})`,
              ids
            );
          } else {
            note('export', `Renamed the reminder ${quote(R.name)} to ${quote(T.name)}`, ids);
          }
        } else {
          // Decision: with outbound off, a Toverse change is NOT recorded in the shadow (the spec's §8.3 row
          // 2 says it is). Recorded, it would make the *reminder's* old value read as a change on the next
          // run and revert the edit in Toverse. The shadow follows Reminders until sending is allowed.
          out.name = R.name;
        }
      } else {
        out.name = R.name;
      }
    }

    // notes ------------------------------------------------------------------------------------------
    {
      let tChanged = hasBase ? T.notes !== base.notes : T.notes !== R.notes;
      let rChanged = hasBase ? R.notes !== base.notes : T.notes !== R.notes;
      if (!hasBase && tChanged) {
        // Decision: without a base, an empty notes field is "nothing yet", not a request to clear the other side.
        if (T.notes === '') tChanged = false;
        else if (R.notes === '') rChanged = false;
      }
      const v = verdict(tChanged, rChanged, T.notes === R.notes);
      if (v === 'reminders') {
        if (T.notes !== R.notes) {
          patch.notes = R.notes;
          note('import', `Updated the notes of ${quote(task.name)} from Reminders`, ids);
        }
        out.notes = R.notes;
      } else if (v === 'toverse' || v === 'conflict') {
        if (T.notes === R.notes) {
          out.notes = T.notes;
        } else if (outbound) {
          upsert.notes = notesForReminder(T.notes);
          upsertDirty = true;
          out.notes = T.notes;
          if (v === 'conflict') {
            note('conflict', `Kept Toverse's notes for ${quote(task.name)}`, ids);
          }
        } else {
          out.notes = R.notes;
        }
      } else {
        out.notes = R.notes;
      }
    }

    // completed (+ canceledInToverse) ----------------------------------------------------------------
    {
      const tState = (f: Pick<MirroredFields, 'completed' | 'canceledInToverse'>): string =>
        !f.completed ? 'new' : f.canceledInToverse ? 'canceled' : 'completed';
      const tChanged = hasBase ? tState(T) !== tState(base) : T.completed !== R.completed;
      const rChanged = hasBase ? R.completed !== base.completed : T.completed !== R.completed;
      const v = verdict(tChanged, rChanged, T.completed === R.completed);
      const applyReminderStatus = (): void => {
        const status = statusFromCompleted(R.completed, base);
        if (status !== task.status) {
          emit(RANK_MARK, { type: 'markItemsAs', ids: [task.id], status });
          note(
            'import',
            R.completed
              ? `Completed ${quote(task.name)} from Reminders`
              : `Reopened ${quote(task.name)} from Reminders`,
            ids
          );
        }
        out.completed = R.completed;
        out.canceledInToverse = status === 'canceled';
      };
      const applyToverseStatus = (conflict: boolean): void => {
        if (T.completed === R.completed) {
          // Nothing to send (completed ⇄ canceled both read as completed): record the Toverse state.
          out.completed = T.completed;
          out.canceledInToverse = T.canceledInToverse;
        } else if (outbound) {
          upsert.completed = T.completed;
          upsertDirty = true;
          out.completed = T.completed;
          out.canceledInToverse = T.canceledInToverse;
          if (conflict) {
            note(
              'conflict',
              `Kept ${quote(task.name)} completed (it was reopened in Reminders)`,
              ids
            );
          } else {
            note(
              'export',
              T.completed
                ? `Completed the reminder ${quote(R.name)}`
                : `Reopened the reminder ${quote(R.name)}`,
              ids
            );
          }
        } else {
          out.completed = R.completed;
          out.canceledInToverse =
            hasBase && R.completed === base.completed ? base.canceledInToverse : false;
        }
      };

      if (v === 'none') {
        out.completed = base ? base.completed : T.completed;
        out.canceledInToverse = base ? base.canceledInToverse : T.canceledInToverse;
      } else if (v === 'agree') {
        out.completed = T.completed;
        out.canceledInToverse = T.canceledInToverse;
      } else if (v === 'reminders') {
        applyReminderStatus();
      } else if (v === 'toverse') {
        applyToverseStatus(false);
      } else if (T.completed === R.completed) {
        // Both changed but to the same completion (e.g. canceled in Toverse, completed in Reminders).
        out.completed = T.completed;
        out.canceledInToverse = T.canceledInToverse;
      } else if (T.completed) {
        applyToverseStatus(true); // R10: `true` wins
      } else {
        applyReminderStatus();
      }
    }

    // list (isInbox / projectId ⇄ calendar) -----------------------------------------------------------
    let move: { kind: 'inbox' } | { kind: 'project'; projectId: string } | null = null;
    {
      const sList = hasBase ? base.listId : rec.listId;
      const tChanged = loc.listId !== sList;
      const rChanged = rec.listId !== sList;
      const v = verdict(tChanged, rChanged, loc.listId === rec.listId);
      if (v === 'reminders') {
        const target = pairingByList.get(rec.listId)?.target;
        if (target?.kind === 'inbox') move = { kind: 'inbox' };
        else if (target?.kind === 'project')
          move = { kind: 'project', projectId: target.projectId };
        out.listId = rec.listId;
        note(
          'import',
          `Moved ${quote(task.name)} to ${quote(pairingByList.get(rec.listId)?.listTitle ?? rec.listId)} from Reminders`,
          ids
        );
      } else if (v === 'toverse' || v === 'conflict') {
        if (loc.listId === rec.listId) {
          out.listId = loc.listId;
        } else if (outbound) {
          upsert.listId = loc.listId;
          upsertDirty = true;
          out.listId = loc.listId;
          note(
            v === 'conflict' ? 'conflict' : 'export',
            `Moved the reminder for ${quote(task.name)} to ${quote(pairingByList.get(loc.listId)?.listTitle ?? loc.listId)}`,
            ids
          );
        } else {
          out.listId = rec.listId;
        }
      } else {
        out.listId = rec.listId;
      }
    }

    // due ⇄ when/upcomingAt ------------------------------------------------------------------------------
    let finalSchedule: Schedule = { when: task.when, upcomingAt: task.upcomingAt };
    {
      // Decision: the Toverse side is compared bucket-wise (`sameSchedule`): a `today` task's due date moves
      // every midnight without anyone editing it, and an overdue reminder is "today" too, so neither counts as
      // a change. The Reminders side is compared exactly, time of day included.
      let tChanged = hasBase
        ? !sameSchedule(T.due, base.due, now)
        : !sameSchedule(T.due, R.due, now);
      let rChanged = hasBase ? !dueEquals(R.due, base.due) : !sameSchedule(T.due, R.due, now);
      if (!hasBase && tChanged) {
        // Decision: without a base, an unscheduled side is "no date yet": take the other side's date.
        if (T.due === null) tChanged = false;
        else if (R.due === null) rChanged = false;
      }
      const v = verdict(tChanged, rChanged, sameSchedule(T.due, R.due, now));
      if (v === 'reminders') {
        const target = whenFromDue(R.due, now, task);
        const needed =
          R.due === null ? !scheduleEquals(target, task) : !sameSchedule(T.due, R.due, now);
        if (needed) {
          finalSchedule = target;
          note(
            'import',
            R.due
              ? `Rescheduled ${quote(task.name)} to ${R.due.date} from Reminders`
              : `Cleared the date of ${quote(task.name)} from Reminders`,
            ids
          );
        }
        out.due = R.due;
      } else if (v === 'toverse' || v === 'conflict') {
        if (sameSchedule(T.due, R.due, now)) {
          out.due = R.due;
        } else if (outbound) {
          // Time preservation (§7 `when` row): only the date changes, the reminder's time of day stays.
          const written: Due | null = dueFromTask(task, now, R.due?.time);
          upsert.due = written;
          upsertDirty = true;
          out.due = written;
          note(
            v === 'conflict' ? 'conflict' : 'export',
            written
              ? `Set the reminder for ${quote(task.name)} due ${written.date}`
              : `Cleared the due date of the reminder for ${quote(task.name)}`,
            ids
          );
        } else {
          out.due = R.due;
        }
      } else {
        out.due = R.due;
      }
    }

    // Toverse-side ops, in the order the reducer needs them: names and notes, the move (which resets `when`
    // for the Inbox), the schedule, then completion.
    if (patch.name !== undefined || patch.notes !== undefined) {
      emit(RANK_PATCH, { type: 'updateTask', id: task.id, patch });
    }
    let after = task;
    if (move?.kind === 'inbox') {
      emit(RANK_MOVE, { type: 'moveTasksToInbox', ids: [task.id] });
      after = simulateMoveToInbox(task, data);
    } else if (move?.kind === 'project') {
      emit(RANK_MOVE, { type: 'moveTasksToProject', ids: [task.id], projectId: move.projectId });
      after = simulateMoveToProject(task, data, move.projectId);
    }
    writeSchedule(after, finalSchedule);

    // deadline alarm (§7.1), Toverse → Reminders only, re-asserted only when the Toverse deadline changed.
    {
      const previous = hasBase ? base.deadlineAlarmDate : null;
      if (T.deadlineAlarmDate !== previous && outbound) {
        upsert.deadlineAlarmDate = T.deadlineAlarmDate;
        upsert.previousDeadlineAlarmDate = previous;
        upsert.deadlineAlarmTime = settings.deadlineAlarmTime;
        upsertDirty = true;
        out.deadlineAlarmDate = T.deadlineAlarmDate;
        note(
          'export',
          T.deadlineAlarmDate
            ? `Set the deadline alarm of ${quote(task.name)} for ${T.deadlineAlarmDate}`
            : `Removed the deadline alarm of ${quote(task.name)}`,
          ids
        );
      } else {
        out.deadlineAlarmDate = previous;
      }
    }

    if (upsertDirty) upserts.push(upsert);
    nextShadow[task.id] = out;
    link.reminderId = rec.id;
    link.externalId = rec.externalId ?? link.externalId;
    link.listId = out.listId;
  }

  // --- 3. Pair every snapshot reminder -------------------------------------------------------------

  /** Tasks this run trashes because their reminder was deleted: not to be given a new reminder. */
  const trashedThisRun = new Set<string>();
  const claimed = new Set<Link>();
  const merges: Array<{ task: Task; rec: ReminderRecord; link: Link }> = [];
  const unlinkedReminders: ReminderRecord[] = [];

  for (const rec of snapshot) {
    const pairing = pairingByList.get(rec.listId);
    const inactive = inactiveLists.has(rec.listId);
    const link = findLink(rec);
    if (link) claimed.add(link);

    if (rec.hasRecurrence) {
      // R13: repeating reminders are skipped entirely (a linked one is left alone, not read as deleted).
      if (pairing) preview.repeatingSkipped += 1;
      continue;
    }
    if (!pairing) {
      if (inactive) continue;
      unpairedSeen.add(rec.listId);
      if (link && !link.retired) {
        // §7: moved to an unpaired list → unlink the task, leave it where it is.
        retire(link, 'unpaired');
        note(
          'unlink',
          `${quote(rec.title)} moved to a Reminders list that isn't synced; its to-do was left as it is`,
          { taskId: link.taskId, reminderId: rec.id }
        );
      }
      continue;
    }

    if (!link) {
      unlinkedReminders.push(rec);
      continue;
    }

    const task = taskById.get(link.taskId);
    if (link.retired) {
      // A reminder left behind by a deleted pair (completed instead of removed, or resurfaced) is never
      // re-imported, even once its task has been emptied from the Trash.
      if (link.retiredReason === 'deleted') continue;
      if (!task) {
        drop(link);
        unlinkedReminders.push(rec);
        continue;
      }
      if (task.isDeleted) continue;
      const where = locate(task, nextShadow[task.id] ?? null);
      if (where.kind !== 'list') continue; // still outside the synced lists
      // §7: moved back from an unpaired list (or the task came back into scope): re-link, don't duplicate.
      link.retired = false;
      delete link.retiredReason;
      activeByTask.set(link.taskId, link);
      note('info', `Re-linked ${quote(task.name)} with its reminder`, {
        taskId: task.id,
        reminderId: rec.id
      });
      merges.push({ task, rec, link });
      continue;
    }

    if (!task || task.isDeleted) {
      // §8.4 / R12: trashed (or emptied from the Trash) in Toverse. Reminders has no trash.
      if (!outbound) continue; // nothing can be sent yet; the link stays so it happens once sending is on
      if (settings.deleteBehavior === 'complete') {
        if (!rec.completed) {
          upserts.push({ taskId: link.taskId, id: rec.id, listId: rec.listId, completed: true });
        }
        note('export', `Completed the reminder ${quote(rec.title)} (its to-do was trashed)`, {
          taskId: link.taskId,
          reminderId: rec.id
        });
      } else {
        removals.add(rec.id);
        note('export', `Removed the reminder ${quote(rec.title)} (its to-do was trashed)`, {
          taskId: link.taskId,
          reminderId: rec.id
        });
      }
      retire(link, 'deleted');
      continue;
    }

    merges.push({ task, rec, link });
  }

  // --- 4. Links whose reminder is not in the snapshot ----------------------------------------------

  for (const link of workingLinks) {
    if (dropped.has(link) || claimed.has(link)) continue;
    const task = taskById.get(link.taskId);

    if (link.retired) {
      // A retired link whose reminder has vanished protects nothing any more.
      if (!task || fetchSucceeded) {
        if (!inactiveLists.has(link.listId)) drop(link);
      }
      continue;
    }

    if (inactiveLists.has(link.listId)) continue;
    if (!pairingByList.has(link.listId)) {
      retire(link, 'unpaired');
      continue;
    }
    if (!fetchSucceeded) continue; // §8.4: never read a missing reminder as deleted after a failed fetch
    if (!task) {
      drop(link);
      continue;
    }
    if (task.isDeleted) {
      retire(link, 'deleted'); // already in the Trash: nothing happens (§8.4)
      continue;
    }
    const base = nextShadow[task.id];
    if (base?.completed) {
      // Decision: a completed reminder drops out of `fetch()` after `completedWindowDays`, which is
      // indistinguishable from a deletion. A completed to-do is left alone; a to-do reopened since is
      // unlinked and treated as new (§8.4 "restored").
      if (task.status === 'new') retire(link, 'deleted');
      continue;
    }
    emit(RANK_DELETE, { type: 'deleteItems', ids: [task.id] });
    trashedThisRun.add(task.id);
    retire(link, 'deleted');
    note('import', `Deleted ${quote(task.name)} (its reminder was deleted in Reminders)`, {
      taskId: task.id,
      reminderId: link.reminderId
    });
  }

  // --- 5. Merge the linked pairs ---------------------------------------------------------------------

  for (const { task, rec, link } of merges) {
    mergePair(task, rec, link, nextShadow[task.id] ?? null);
  }

  // --- 6. New items: twin matching, then creates both ways -----------------------------------------

  const waitingTaskIds = new Set<string>();
  for (const link of workingLinks) {
    if (dropped.has(link) || !link.retired) continue;
    if (link.retiredReason !== 'deleted') waitingTaskIds.add(link.taskId);
  }

  const unlinkedTasksByList = new Map<string, Task[]>();
  for (const task of data.tasks) {
    if (
      task.isDeleted ||
      trashedThisRun.has(task.id) ||
      activeByTask.has(task.id) ||
      waitingTaskIds.has(task.id)
    ) {
      continue;
    }
    const where = locate(task, null);
    if (where.kind !== 'list') continue;
    const bucket = unlinkedTasksByList.get(where.listId) ?? [];
    bucket.push(task);
    unlinkedTasksByList.set(where.listId, bucket);
  }

  const remainingReminders: ReminderRecord[] = [];
  for (const rec of unlinkedReminders) {
    const candidates = unlinkedTasksByList.get(rec.listId);
    const key = normalizedKey(rec.title);
    const index = candidates?.findIndex(task => {
      if (normalizedKey(task.name) !== key) return false;
      const taskDue = dueFromTask(task, now);
      // "No due-date disagreement": two dates that differ. One side without a date doesn't disagree.
      return !(taskDue && rec.due && !sameSchedule(taskDue, rec.due, now));
    });
    if (candidates && index !== undefined && index >= 0) {
      const [task] = candidates.splice(index, 1);
      const link = newLink(task, rec);
      preview.linkedTwins.push({ name: task.name });
      note(
        'info',
        `Linked ${quote(task.name)} with the matching reminder instead of duplicating it`,
        { taskId: task.id, reminderId: rec.id }
      );
      mergePair(task, rec, link, null);
    } else {
      remainingReminders.push(rec);
    }
  }

  // Reminders → new to-dos.
  let lastOrder: string | null = null;
  for (const rec of remainingReminders) {
    const pairing = pairingByList.get(rec.listId)!;
    const due = mirroredFieldsFromReminder(rec).due;
    const schedule = whenFromDue(due, now, { when: 'anytime', upcomingAt: null });
    const order: string =
      lastOrder === null ? keyAfterLast(data.tasks) : keyAfterLast([{ id: '', order: lastOrder }]);
    lastOrder = order;
    const id = generateId('task');
    const completed = rec.completed;
    const task: Task = {
      id,
      kind: 'task',
      name: rec.title,
      notes: normalizeNotes(rec.notes),
      order,
      status: completed ? 'completed' : 'new',
      when: schedule.when,
      isDeleted: false,
      deadline: null,
      upcomingAt: schedule.upcomingAt,
      processedAt: completed ? new Date(rec.completionDate ?? at) : null,
      deletedAt: null,
      createdAt: rec.created ? new Date(rec.created) : now,
      tagIds: [],
      subtasks: [],
      isInbox: pairing.target.kind === 'inbox',
      projectId: pairing.target.kind === 'project' ? pairing.target.projectId : null
    };
    emit(RANK_CREATE, { type: 'createTask', task });
    newLink(task, rec);
    nextShadow[id] = mirroredFieldsFromReminder(rec);
    preview.toToverse.push({ title: rec.title, target: pairing.target });
    note('import', `Added ${quote(rec.title)} from Reminders`, { taskId: id, reminderId: rec.id });
  }

  // To-dos → new reminders (only with outbound on, only active to-dos, never after a failed fetch).
  if (outbound && fetchSucceeded) {
    for (const [listId, tasks] of unlinkedTasksByList) {
      for (const task of tasks) {
        if (task.status !== 'new') continue;
        const alarm = deadlineAlarmDateFromTask(task);
        const create: ReminderUpsert & { taskId: string } = {
          taskId: task.id,
          listId,
          title: normalizeName(task.name),
          notes: notesForReminder(task.notes),
          completed: false,
          due: dueFromTask(task, now)
        };
        if (alarm !== null) {
          create.deadlineAlarmDate = alarm;
          create.deadlineAlarmTime = settings.deadlineAlarmTime;
        }
        upserts.push(create);
        pendingShadowIds.add(task.id);
        nextShadow[task.id] = mirroredFieldsFromTask(task, listId, alarm, now);
        preview.toReminders.push({ name: task.name, listId });
        note('export', `Created a reminder for ${quote(task.name)}`, { taskId: task.id });
      }
    }
  }

  preview.unpairedListsSeen = [...unpairedSeen].sort();

  if (input.dryRun) {
    return {
      storeOps: [],
      upserts: [],
      removals: [],
      nextLinks: input.links,
      nextShadow: input.shadow,
      log: [],
      preview
    };
  }

  // --- 7. Assemble the output ------------------------------------------------------------------------

  const nextLinks = workingLinks.filter(link => !dropped.has(link));
  const linkedTaskIds = new Set(nextLinks.map(link => link.taskId));
  for (const taskId of Object.keys(nextShadow)) {
    if (!linkedTaskIds.has(taskId) && !pendingShadowIds.has(taskId)) delete nextShadow[taskId];
  }

  return {
    storeOps: orderOps(ranked),
    upserts,
    removals: [...removals],
    nextLinks,
    nextShadow,
    log,
    preview
  };
}

/** Sorts ops by stage (creates, then updates, moves, schedules and marks, then deletes: §8.5) and batches the
 * ones that can share a dispatch. Within a stage, ops on different tasks are independent, and one task has at
 * most one op per stage, so grouping by kind reorders nothing that matters. */
function orderOps(ranked: RankedOp[]): StoreOp[] {
  const stages = [...new Set(ranked.map(entry => entry.rank))].sort((a, b) => a - b);
  const result: StoreOp[] = [];
  for (const stage of stages) {
    const batches = new Map<string, StoreOp>();
    for (const { rank, op } of ranked) {
      if (rank !== stage) continue;
      let key: string;
      switch (op.type) {
        case 'markItemsAs':
          key = `mark:${op.status}`;
          break;
        case 'setItemsWhen':
          key = `when:${op.when}:${op.date ? localDateString(op.date) : ''}`;
          break;
        case 'moveTasksToProject':
          key = `project:${op.projectId}`;
          break;
        case 'moveTasksToInbox':
          key = 'inbox';
          break;
        case 'deleteItems':
          key = 'delete';
          break;
        default:
          key = `${op.type}:${result.length}:${batches.size}`;
      }
      const existing = batches.get(key);
      if (existing && 'ids' in existing && 'ids' in op) {
        existing.ids.push(...op.ids);
      } else {
        batches.set(key, 'ids' in op ? ({ ...op, ids: [...op.ids] } as StoreOp) : op);
      }
    }
    result.push(...batches.values());
  }
  return result;
}
