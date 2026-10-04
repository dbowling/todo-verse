// The Apple Reminders bridge (REMINDERS_SYNC.md §6, §8.5, §8.6; roadmap R6): owns the scheduler, runs
// `reconcile()` against the adapter and the store, applies its output in the fixed order and exposes the
// state the Settings section renders. It is a client of the **store** (it reads `ThingsData` and dispatches
// the same local actions the UI does), never of the sync engine (§6 rule 1): remote changes reach it as
// ordinary data changes, and the one thing it needs from the engine, "a full resync is being applied", comes
// in as `setHold()`.
//
// A run (README.md, "Output and how the bridge applies it"):
//   1. `lists()` and `fetch()` over EVERY list (`fetchSucceeded: false` when `fetch` throws),
//   2. `reconcile()`,
//   3. adapter writes: one `save()` batch (without `taskId`), then one `remove()` batch,
//   4. the links for reminders `save()` created, persisted BEFORE anything is dispatched (a crash can't
//      leave a created reminder unknown to the bridge, §10),
//   5. the store ops, in order, as ordinary actions (`createTask` is `addTask`, which keeps `createdAt`),
//   6. the shadow, then the activity log, then a notification to the UI.
//
// A failed write keeps the old shadow entries (and links) of everything in its batch, so the next run
// retries it; the section shows `saveError`, and after three failures in a row the activity log says so (§9.6).
//
// Not built yet: the bridge lock (§8.7, Epic P). The bridge never produces the `elsewhere` view.

import { keyAfterLast } from '../models/order';
import type { Project, ThingsData } from '../models/types';
import type { ThingsActions } from '../state/actions';
import { generateId } from '../state/id';
import type { LinkStore } from './linkStore';
import {
  defaultSelections,
  toPairings,
  type ListSelection,
  type SaveError,
  type SyncPreview
} from './panel/viewModel';
import { reconcile, type ReconcileOutput, type StoreOp } from './reconcile';
import { createScheduler, type RunReason, type Scheduler } from './scheduler';
import {
  DEFAULT_SETTINGS,
  type AuthorizationStatus,
  type BridgeSettings,
  type Link,
  type LogEntry,
  type LogKind,
  type ReminderList,
  type RemindersAdapter,
  type SavedReminder,
  type Shadow,
  type Unsubscribe
} from './types';

/** The section's states, plus `loading` until the persisted state and the authorization status are read. */
export type BridgeStatus =
  | 'loading'
  | 'disconnected'
  | 'denied'
  | 'restricted'
  | 'unsupported'
  | 'choosing'
  | 'preview'
  | 'syncing'
  | 'paused'
  | 'revoked';

export interface RemindersBridgeState {
  /** `false` until `load()` has read the persisted state and the adapter's authorization status. */
  ready: boolean;
  status: BridgeStatus;
  /** Why the adapter can never work here (`status === 'unsupported'`). */
  unavailableReason?: string;
  authorization: AuthorizationStatus;
  /** The adapter's lists, while choosing or previewing. */
  lists: ReminderList[];
  selections: ListSelection[];
  /** Set while `status === 'preview'`. */
  preview: SyncPreview | null;
  /** The saved settings: pairings, outbound, delete behavior, alarm time. */
  settings: BridgeSettings;
  /** To-dos linked to reminders (active links). */
  todoCount: number;
  /** Paired lists. */
  listCount: number;
  /** ISO instant of the last run that read Reminders successfully. */
  lastSyncedAt: string | null;
  /** A run is in flight. */
  syncing: boolean;
  /** Repeating reminders in paired lists, as of the last run (they stay in Reminders only, R13). */
  repeatingCount: number;
  /** Reminders the last run couldn't write; they retry on the next run. */
  saveError: SaveError | null;
  /** The activity log, newest first. */
  log: LogEntry[];
  /** Tasks with an active link: what the per-task badge (R7) asks. */
  linkedTaskIds: ReadonlySet<string>;
}

export type DiagnosticLevel = 'info' | 'warn' | 'error';

export interface RemindersBridgeOptions {
  adapter: RemindersAdapter;
  linkStore: LinkStore;
  /** The store's current data, read at the start of every run and preview. */
  getData(): ThingsData;
  /** The store's local actions, including `addTask`/`addProject`. */
  actions: ThingsActions;
  now?: () => Date;
  /** Where diagnostics go (default: `console.warn`/`console.error`). The activity log is separate. */
  log?: (level: DiagnosticLevel, message: string, error?: unknown) => void;
  /** Resolves once the store has committed what the bridge just dispatched, so the next read of `getData()`
   * sees it. React commits asynchronously; a headless store can omit this. Awaited after dispatching. */
  settled?: () => Promise<void>;
  /** Overrides the scheduler's timings (tests). */
  scheduler?: { debounceMs?: number; intervalMs?: number };
  /** Registers a callback for "the window is in front again"; returns the unsubscribe. Default: the window's
   * `focus` and the document becoming visible, when there is a window. */
  addFocusListener?: (callback: () => void) => Unsubscribe;
}

export interface RemindersBridge {
  /** Reads the persisted state and the authorization status, subscribes to the adapter, and, if the bridge is
   * connected, starts scheduling with a `launch` run. */
  load(): Promise<void>;
  /** Stops everything: timers, adapter subscriptions, focus listeners. */
  dispose(): void;
  getState(): RemindersBridgeState;
  subscribe(listener: () => void): Unsubscribe;

  // The section's callbacks (`panel/viewModel.ts` `AppleRemindersCallbacks`).
  connect(): Promise<void>;
  openPrivacySettings(): Promise<void>;
  setSelections(selections: ListSelection[]): void;
  continueToPreview(): Promise<void>;
  /** **Start syncing**: creates the "new project" targets, saves the pairings, turns the bridge on and runs. */
  start(): Promise<void>;
  changeLists(): Promise<void>;
  /** Runs now; resolves when the run (and any repeat) has finished. */
  syncNow(): Promise<void>;
  updateSettings(change: Partial<BridgeSettings>): Promise<void>;
  pause(): Promise<void>;
  resume(): Promise<void>;
  /** `keepReminders: false` removes the reminders the bridge created for Toverse to-dos first. Either way no
   * to-do is touched; every Reminders key for this user is erased. */
  disconnect(keepReminders: boolean): Promise<void>;
  openReminder(reminderId: string): Promise<void>;

  // Inputs from the host.
  /** The store's data changed (a local action or a remote change): schedules a debounced run. */
  dataChanged(): void;
  /** The sync engine started (`true`) or finished (`false`) applying a full resync (§8.6). */
  setHold(held: boolean): void;
  /** Re-reads the authorization status (window focus, app activation). */
  refreshAuthorization(): Promise<void>;

  /** The reminder a task is linked to, if any. */
  reminderIdForTask(taskId: string): string | undefined;
  /** Resolves when no run is in flight. */
  whenIdle(): Promise<void>;
}

/** After this many failed runs in a row the activity log gets an `error` line (§9.6). */
export const SAVE_FAILURES_BEFORE_LOGGING = 3;

const DAY_MS = 86_400_000;
const PREVIEW_TITLE_SAMPLE = 5;

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function plural(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? '' : 's'}`;
}

function newProject(name: string, order: string, now: Date): Project {
  return {
    id: generateId('project'),
    kind: 'project',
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
    createdAt: now,
    tagIds: []
  };
}

/** `reconcile()`'s dry-run lists as the first-sync summary's counts (§9.3). */
function toSyncPreview(
  output: ReconcileOutput['preview'],
  lists: ReminderList[],
  projectNames: Map<string, string>,
  outbound: boolean
): SyncPreview {
  let inbox = 0;
  const byProject = new Map<string, number>();
  for (const item of output.toToverse) {
    if (item.target.kind === 'inbox') {
      inbox += 1;
    } else {
      const name = projectNames.get(item.target.projectId) ?? 'a project';
      byProject.set(name, (byProject.get(name) ?? 0) + 1);
    }
  }
  const listTitle = new Map(lists.map(list => [list.id, list.title]));
  const byList = new Map<string, number>();
  for (const item of output.toReminders) {
    const name = listTitle.get(item.listId) ?? 'Reminders';
    byList.set(name, (byList.get(name) ?? 0) + 1);
  }
  return {
    toToverse: {
      total: output.toToverse.length,
      inbox,
      projects: [...byProject].map(([name, count]) => ({ name, count }))
    },
    toReminders: outbound
      ? {
          total: output.toReminders.length,
          lists: [...byList].map(([name, count]) => ({ name, count }))
        }
      : null,
    duplicates: {
      count: output.linkedTwins.length,
      titles: output.linkedTwins.slice(0, PREVIEW_TITLE_SAMPLE).map(twin => twin.name)
    },
    repeating: output.repeatingSkipped
  };
}

function defaultAddFocusListener(callback: () => void): Unsubscribe {
  if (typeof window === 'undefined' || typeof document === 'undefined') return () => {};
  const onVisibility = () => {
    if (document.visibilityState === 'visible') callback();
  };
  window.addEventListener('focus', callback);
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    window.removeEventListener('focus', callback);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}

export function createRemindersBridge(options: RemindersBridgeOptions): RemindersBridge {
  const { adapter, linkStore, getData, actions } = options;
  const now = options.now ?? (() => new Date());
  const diagnostics =
    options.log ??
    ((level: DiagnosticLevel, message: string, error?: unknown) => {
      if (level === 'error') console.error(`Apple Reminders: ${message}`, error ?? '');
      else if (level === 'warn') console.warn(`Apple Reminders: ${message}`, error ?? '');
    });
  const settled = async () => {
    await options.settled?.();
  };

  // --- State --------------------------------------------------------------------------------------------

  let settings: BridgeSettings = { ...DEFAULT_SETTINGS, pairings: [] };
  let links: Link[] = [];
  let shadow: Shadow = {};
  /** Oldest first; the state hands it out newest first. */
  let logEntries: LogEntry[] = [];
  let authorization: AuthorizationStatus = 'notDetermined';
  let ready = false;
  let disposed = false;
  /** The picker or the preview is open (a connected bridge can be in either while it keeps syncing). */
  let flow: 'choosing' | 'preview' | null = null;
  let lists: ReminderList[] = [];
  let selections: ListSelection[] = [];
  let preview: SyncPreview | null = null;
  let lastSyncedAt: string | null = null;
  let syncing = false;
  let repeatingCount = 0;
  let saveError: SaveError | null = null;
  let saveFailures = 0;
  let inflight: Promise<void> | null = null;

  const listeners = new Set<() => void>();
  const cleanups: Unsubscribe[] = [];

  function canRun(): boolean {
    return (
      ready &&
      !disposed &&
      settings.enabled &&
      settings.paused !== true &&
      authorization === 'fullAccess'
    );
  }

  function computeStatus(): BridgeStatus {
    if (!ready) return 'loading';
    if (authorization === 'unavailable') return 'unsupported';
    if (flow) return flow;
    if (settings.enabled) {
      if (authorization !== 'fullAccess') return 'revoked';
      return settings.paused ? 'paused' : 'syncing';
    }
    if (authorization === 'denied') return 'denied';
    if (authorization === 'restricted') return 'restricted';
    return 'disconnected';
  }

  function computeState(): RemindersBridgeState {
    const active = links.filter(link => !link.retired);
    return {
      ready,
      status: computeStatus(),
      unavailableReason: adapter.unavailableReason,
      authorization,
      lists,
      selections,
      preview,
      settings,
      todoCount: active.length,
      listCount: settings.pairings.length,
      lastSyncedAt,
      syncing,
      repeatingCount,
      saveError,
      log: [...logEntries].reverse(),
      linkedTaskIds: new Set(active.map(link => link.taskId))
    };
  }

  let snapshot = computeState();

  function notify(): void {
    snapshot = computeState();
    for (const listener of [...listeners]) listener();
  }

  function entry(kind: LogKind, message: string): LogEntry {
    return { at: now().toISOString(), kind, message };
  }

  /** Appends to the in-memory log at once and to the persisted one best-effort. */
  async function appendLog(...entries: LogEntry[]): Promise<void> {
    if (entries.length === 0) return;
    logEntries = [...logEntries, ...entries].slice(-200);
    try {
      await linkStore.appendLog(...entries);
    } catch (error) {
      diagnostics('warn', 'could not save the activity log', error);
    }
  }

  // --- Scheduler ------------------------------------------------------------------------------------------

  async function guardedRun(reason: RunReason): Promise<void> {
    if (!canRun()) return;
    syncing = true;
    notify();
    try {
      await runOnce(reason);
    } catch (error) {
      diagnostics('error', `a sync run failed (${reason})`, error);
      await appendLog(entry('error', `Sync failed: ${messageOf(error)}`));
    } finally {
      syncing = false;
      notify();
    }
  }

  const scheduler: Scheduler = createScheduler({
    run: reason => {
      const promise = guardedRun(reason);
      inflight = promise;
      void promise.finally(() => {
        if (inflight === promise) inflight = null;
      });
      return promise;
    },
    debounceMs: options.scheduler?.debounceMs,
    intervalMs: options.scheduler?.intervalMs,
    onError: error => diagnostics('error', 'the scheduler caught an error', error)
  });

  async function whenIdle(): Promise<void> {
    while (inflight) await inflight;
  }

  // --- A run -----------------------------------------------------------------------------------------------

  function applyStoreOps(ops: StoreOp[]): void {
    for (const op of ops) {
      switch (op.type) {
        case 'createTask':
          actions.addTask(op.task);
          break;
        case 'updateTask':
          actions.updateTask(op.id, op.patch);
          break;
        case 'markItemsAs':
          actions.markItemsAs(op.ids, op.status);
          break;
        case 'setItemsWhen':
          actions.setItemsWhen(op.ids, op.when, op.date);
          break;
        case 'moveTasksToProject':
          actions.moveTasksToProject(op.ids, op.projectId);
          break;
        case 'moveTasksToInbox':
          actions.moveTasksToInbox(op.ids);
          break;
        case 'deleteItems':
          actions.deleteItems(op.ids);
          break;
      }
    }
  }

  /** Reads every list's reminders: all of them, not only the paired ones (§6.2), so a reminder moved to an
   * unpaired list is told from a deleted one. */
  async function readReminders(currentLists: ReminderList[], at: Date) {
    const completedAfter = new Date(at.getTime() - settings.completedWindowDays * DAY_MS);
    try {
      const snapshotRecords = await adapter.fetch({
        listIds: currentLists.map(list => list.id),
        completedAfter: completedAfter.toISOString()
      });
      return { snapshot: snapshotRecords, fetchSucceeded: true as const, error: null };
    } catch (error) {
      return { snapshot: [], fetchSucceeded: false as const, error: messageOf(error) };
    }
  }

  async function runOnce(reason: RunReason): Promise<void> {
    const at = now();

    // The interval also re-checks authorization (§8.6); every run is cheap insurance.
    authorization = await adapter.authorizationStatus();
    if (!canRun()) {
      notify();
      return;
    }

    let currentLists: ReminderList[];
    try {
      currentLists = await adapter.lists();
    } catch (error) {
      diagnostics('warn', `could not read the Reminders lists (${reason})`, error);
      await appendLog(entry('error', `Could not read your Reminders lists: ${messageOf(error)}`));
      return;
    }

    const read = await readReminders(currentLists, at);
    if (!read.fetchSucceeded) {
      diagnostics('warn', `could not read reminders (${reason})`, read.error);
      await appendLog(entry('error', `Could not read your reminders: ${read.error}`));
    }

    const data = getData();
    const output = reconcile({
      data,
      snapshot: read.snapshot,
      lists: currentLists,
      links,
      shadow,
      settings,
      now: at,
      fetchSucceeded: read.fetchSucceeded
    });

    // 3. Adapter writes: one `save()` batch, then one `remove()` batch. A failure keeps everything the batch
    // touched as it was, so the next run retries it.
    const failedTaskIds = new Set<string>();
    let writeError: string | null = null;
    let failedCount = 0;
    let saved: SavedReminder[] = [];

    if (output.upserts.length > 0) {
      try {
        saved = await adapter.save(output.upserts.map(({ taskId: _taskId, ...upsert }) => upsert));
        if (saved.length !== output.upserts.length) {
          throw new Error(`Reminders answered ${saved.length} of ${output.upserts.length} writes`);
        }
      } catch (error) {
        diagnostics('warn', 'saving reminders failed', error);
        writeError = messageOf(error);
        saved = [];
        for (const upsert of output.upserts) failedTaskIds.add(upsert.taskId);
        failedCount += output.upserts.length;
      }
    }

    if (output.removals.length > 0) {
      try {
        await adapter.remove(output.removals);
      } catch (error) {
        diagnostics('warn', 'removing reminders failed', error);
        writeError ??= messageOf(error);
        for (const reminderId of output.removals) {
          const link = links.find(
            candidate => candidate.reminderId === reminderId && !candidate.retired
          );
          if (link) failedTaskIds.add(link.taskId);
          failedCount += 1;
        }
      }
    }

    // 4. Links: the output's, with the originals back for anything whose write failed, plus one for every
    // reminder `save()` created, written BEFORE the store ops that depend on them (§10).
    const importedTaskIds = new Set(
      output.storeOps.flatMap(op => (op.type === 'createTask' ? [op.task.id] : []))
    );
    let nextLinks: Link[] = output.nextLinks.map(link => ({ ...link }));
    if (failedTaskIds.size > 0) {
      nextLinks = nextLinks.filter(link => !failedTaskIds.has(link.taskId));
      nextLinks.push(
        ...links.filter(link => failedTaskIds.has(link.taskId)).map(link => ({ ...link }))
      );
    }
    nextLinks = nextLinks.map(link =>
      importedTaskIds.has(link.taskId) && !link.retired && link.origin === undefined
        ? { ...link, origin: 'reminders' as const }
        : link
    );
    output.upserts.forEach((upsert, index) => {
      if (upsert.id !== undefined || failedTaskIds.has(upsert.taskId)) return;
      const result = saved[index];
      if (!result) return;
      nextLinks.push({
        taskId: upsert.taskId,
        reminderId: result.id,
        externalId: result.externalId,
        listId: upsert.listId,
        retired: false,
        origin: 'toverse'
      });
    });
    await linkStore.saveLinks(nextLinks);
    links = nextLinks;

    // 5. Store ops, as ordinary local actions (they sync like any user edit).
    if (output.storeOps.length > 0) {
      applyStoreOps(output.storeOps);
      await settled();
    }

    // 6. Shadow, then log. A failed write leaves the old shadow entries (none for a reminder never created).
    const nextShadow: Shadow = { ...output.nextShadow };
    for (const taskId of failedTaskIds) {
      if (shadow[taskId]) nextShadow[taskId] = shadow[taskId];
      else delete nextShadow[taskId];
    }
    await linkStore.saveShadow(nextShadow);
    shadow = nextShadow;

    const lines = output.log.filter(
      line =>
        !(line.kind === 'export' && line.taskId !== undefined && failedTaskIds.has(line.taskId))
    );
    if (writeError !== null) {
      saveFailures += 1;
      saveError = { count: failedCount, message: writeError };
      if (saveFailures === SAVE_FAILURES_BEFORE_LOGGING) {
        lines.push(
          entry(
            'error',
            `Could not write ${plural(failedCount, 'reminder')} to Reminders after ${saveFailures} tries: ${writeError}`
          )
        );
      }
    } else {
      saveFailures = 0;
      saveError = null;
    }
    await appendLog(...lines);

    if (read.fetchSucceeded) lastSyncedAt = at.toISOString();
    repeatingCount = output.preview.repeatingSkipped;

    await dropVanishedPairings(currentLists, data);
  }

  /** A paired list that vanished from Reminders, or a paired project that is gone from Toverse, ends its
   * pairing (§8.4, §9.6); the to-dos stay, unlinked on the next run. The reconciler only skips such a pairing
   * and logs it, because dropping it is the bridge's job. Never with an empty list of lists: that reads as a
   * glitch, not as every list being deleted. */
  async function dropVanishedPairings(
    currentLists: ReminderList[],
    data: ThingsData
  ): Promise<void> {
    if (currentLists.length === 0) return;
    const listIds = new Set(currentLists.map(list => list.id));
    const liveProjects = new Set(
      data.projects.filter(project => !project.isDeleted).map(project => project.id)
    );
    const gone = settings.pairings.filter(
      pairing =>
        !listIds.has(pairing.listId) ||
        (pairing.target.kind === 'project' && !liveProjects.has(pairing.target.projectId))
    );
    if (gone.length === 0) return;
    settings = {
      ...settings,
      pairings: settings.pairings.filter(pairing => !gone.includes(pairing))
    };
    await linkStore.saveSettings(settings);
    await appendLog(
      ...gone.map(pairing =>
        entry(
          'unlink',
          listIds.has(pairing.listId)
            ? `Stopped syncing "${pairing.listTitle}": its Toverse project is gone`
            : `Stopped syncing "${pairing.listTitle}": the list is gone from Reminders`
        )
      )
    );
    scheduler.trigger('data');
  }

  // --- Authorization -------------------------------------------------------------------------------------

  async function enterChoosing(initial?: ListSelection[]): Promise<void> {
    lists = await adapter.lists();
    selections = initial ?? defaultSelections(lists);
    preview = null;
    flow = 'choosing';
    notify();
  }

  /** Records a new authorization status and reacts to the change: a connected bridge goes `revoked` and comes
   * back alive without a relaunch (§9.1 step 2, §9.6). */
  function applyAuthorization(next: AuthorizationStatus): void {
    const previous = authorization;
    authorization = next;
    if (next !== 'fullAccess') {
      if (flow && next !== 'notDetermined') {
        flow = null;
        preview = null;
      }
      notify();
      return;
    }
    if (previous === 'fullAccess') {
      notify();
      return;
    }
    if (settings.enabled) {
      if (settings.paused !== true) {
        scheduler.start();
        scheduler.trigger('manual');
      }
      notify();
    } else if (previous === 'denied' || previous === 'restricted') {
      void enterChoosing().catch(error => diagnostics('warn', 'could not read the lists', error));
    } else {
      notify();
    }
  }

  // --- Lifecycle -------------------------------------------------------------------------------------------

  async function load(): Promise<void> {
    const [storedSettings, storedLinks, storedShadow, storedLog] = await Promise.all([
      linkStore.loadSettings(),
      linkStore.loadLinks(),
      linkStore.loadShadow(),
      linkStore.loadLog()
    ]);
    if (disposed) return;
    settings = storedSettings;
    links = storedLinks;
    shadow = storedShadow;
    logEntries = storedLog;
    try {
      authorization = await adapter.authorizationStatus();
    } catch (error) {
      // No plugin at all (a build without it): nothing to ask the user for.
      diagnostics('warn', 'could not read the authorization status', error);
      authorization = 'unavailable';
    }
    if (disposed) return;

    cleanups.push(adapter.onChanged(() => scheduler.trigger('changed')));
    cleanups.push(adapter.onAuthorizationChanged(status => applyAuthorization(status)));
    cleanups.push(
      (options.addFocusListener ?? defaultAddFocusListener)(() => {
        void refreshAuthorization();
        scheduler.trigger('focus');
      })
    );

    ready = true;
    if (canRun()) {
      scheduler.start();
      scheduler.trigger('launch');
    }
    notify();
  }

  function dispose(): void {
    disposed = true;
    scheduler.stop();
    for (const cleanup of cleanups.splice(0)) cleanup();
    listeners.clear();
  }

  async function refreshAuthorization(): Promise<void> {
    if (!ready || disposed) return;
    try {
      const next = await adapter.authorizationStatus();
      if (next !== authorization) applyAuthorization(next);
    } catch (error) {
      diagnostics('warn', 'could not re-read the authorization status', error);
    }
  }

  // --- The section's operations ----------------------------------------------------------------------------

  async function connect(): Promise<void> {
    try {
      authorization = await adapter.requestAccess();
      if (authorization === 'fullAccess') {
        await enterChoosing();
      } else {
        notify();
      }
    } catch (error) {
      diagnostics('warn', 'connecting failed', error);
      notify();
    }
  }

  async function continueToPreview(): Promise<void> {
    const at = now();
    const data = getData();
    // A list that gets a new project has no project yet: preview against stand-ins, which are never stored.
    const standIns: Project[] = [];
    const pairings = toPairings(lists, selections, name => {
      const project = newProject(name, keyAfterLast([...data.projects, ...standIns]), at);
      standIns.push(project);
      return project.id;
    });
    const trial: BridgeSettings = { ...settings, pairings };
    const currentLists = await adapter.lists();
    lists = currentLists;
    const read = await readReminders(currentLists, at);
    const output = reconcile({
      data: { ...data, projects: [...data.projects, ...standIns] },
      snapshot: read.snapshot,
      lists: currentLists,
      links,
      shadow,
      settings: trial,
      now: at,
      fetchSucceeded: read.fetchSucceeded,
      dryRun: true
    });
    const projectNames = new Map(
      [...data.projects, ...standIns].map(project => [project.id, project.name])
    );
    preview = toSyncPreview(output.preview, currentLists, projectNames, settings.outbound);
    repeatingCount = output.preview.repeatingSkipped;
    flow = 'preview';
    notify();
  }

  async function start(): Promise<void> {
    const at = now();
    const created: Project[] = [];
    const existing = getData().projects;
    const pairings = toPairings(lists, selections, name => {
      const project = newProject(name, keyAfterLast([...existing, ...created]), at);
      created.push(project);
      actions.addProject(project);
      return project.id;
    });
    // The first run must see the projects it is about to import into.
    if (created.length > 0) await settled();

    settings = { ...settings, enabled: true, paused: false, pairings };
    await linkStore.saveSettings(settings);
    flow = null;
    preview = null;
    await appendLog(entry('info', `Started syncing ${plural(pairings.length, 'list')}`));
    scheduler.start();
    scheduler.trigger('launch');
    notify();
    await whenIdle();
  }

  async function changeLists(): Promise<void> {
    const current: ListSelection[] =
      flow === 'preview'
        ? selections
        : settings.pairings.map(pairing => ({ listId: pairing.listId, target: pairing.target }));
    await enterChoosing(current);
  }

  async function syncNow(): Promise<void> {
    scheduler.trigger('manual');
    await whenIdle();
  }

  async function updateSettings(change: Partial<BridgeSettings>): Promise<void> {
    const previous = settings;
    settings = { ...settings, ...change };
    notify();
    await linkStore.saveSettings(settings);
    const reruns =
      JSON.stringify(previous.pairings) !== JSON.stringify(settings.pairings) ||
      previous.outbound !== settings.outbound ||
      previous.deleteBehavior !== settings.deleteBehavior;
    if (reruns && canRun()) await syncNow();
  }

  async function pause(): Promise<void> {
    settings = { ...settings, paused: true };
    scheduler.stop();
    notify();
    await linkStore.saveSettings(settings);
  }

  async function resume(): Promise<void> {
    settings = { ...settings, paused: false };
    notify();
    await linkStore.saveSettings(settings);
    if (canRun()) {
      scheduler.start();
      await syncNow();
    }
  }

  async function disconnect(keepReminders: boolean): Promise<void> {
    scheduler.stop();
    await whenIdle();
    if (!keepReminders) {
      const created = links
        .filter(link => !link.retired && link.origin === 'toverse')
        .map(link => link.reminderId);
      if (created.length > 0) {
        try {
          await adapter.remove(created);
        } catch (error) {
          // Nothing erased: the user can try again, and the links still say what to remove.
          diagnostics('warn', 'removing the reminders failed', error);
          saveError = { count: created.length, message: messageOf(error) };
          if (canRun()) scheduler.start();
          notify();
          return;
        }
      }
    }
    await linkStore.eraseAll();
    settings = { ...DEFAULT_SETTINGS, pairings: [] };
    links = [];
    shadow = {};
    logEntries = [];
    lists = [];
    selections = [];
    preview = null;
    flow = null;
    lastSyncedAt = null;
    repeatingCount = 0;
    saveError = null;
    saveFailures = 0;
    notify();
    await refreshAuthorization();
  }

  return {
    load,
    dispose,
    getState: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    connect,
    async openPrivacySettings() {
      try {
        await adapter.openPrivacySettings();
      } catch (error) {
        diagnostics('warn', 'could not open System Settings', error);
      }
    },
    setSelections(next) {
      selections = next;
      notify();
    },
    continueToPreview,
    start,
    changeLists,
    syncNow,
    updateSettings,
    pause,
    resume,
    disconnect,
    async openReminder(reminderId) {
      try {
        await adapter.open(reminderId);
      } catch (error) {
        diagnostics('warn', 'could not open the reminder', error);
      }
    },

    dataChanged() {
      scheduler.trigger('data');
    },
    setHold(held) {
      if (held) scheduler.hold();
      else scheduler.release();
    },
    refreshAuthorization,

    reminderIdForTask(taskId) {
      return links.find(link => link.taskId === taskId && !link.retired)?.reminderId;
    },
    whenIdle
  };
}
