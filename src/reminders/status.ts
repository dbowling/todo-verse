// React wiring of the Apple Reminders bridge (roadmap R6): `RemindersProvider` owns ONE bridge per signed-in user
// (it is remounted per user, like the sync engine, REMINDERS_SYNC §8.7's "one bridge per account" at the
// device level), reads `useThings()` for the store's data and actions, and `useReminders()` hands the
// Settings section its view and callbacks and the rest of the UI (R7's badge) the linked tasks.
//
// It sits INSIDE `ThingsProvider` (and, in PocketBase mode, inside `SyncContext`): the bridge is a client of the
// store, never of the sync engine. The only thing it takes from the engine is the read-only phase, to hold the
// scheduler while a full resync is being applied (§8.6).

import {
  createContext,
  createElement,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ReactNode
} from 'react';
import type { ThingsData } from '../models/types';
import { useThings } from '../state/hooks';
import type { KeyValueStore } from '../sync/storage/types';
import { useSyncStatus } from '../sync/status';
import { createRemindersBridge, type RemindersBridge, type RemindersBridgeState } from './bridge';
import { createLinkStore } from './linkStore';
import type { AppleRemindersCallbacks, AppleRemindersView } from './panel/viewModel';
import type { RemindersAdapter } from './types';

/** How long the bridge waits for React to commit what it just dispatched before reading the store again. */
const SETTLE_TIMEOUT_MS = 250;

/** What `useReminders()` returns. */
export interface RemindersContextValue {
  /** `false` until the bridge has read its persisted state (the Settings section renders nothing until then). */
  ready: boolean;
  view: AppleRemindersView;
  callbacks: AppleRemindersCallbacks;
  /** Tasks with an active link to a reminder: what the per-task badge (R7) shows on. */
  linkedTaskIds: ReadonlySet<string>;
  /** Opens the reminder a task is linked to in the Reminders app; a no-op for an unlinked task. */
  openReminder(taskId: string): void;
}

const NO_TASKS: ReadonlySet<string> = new Set();

const NOOP_CALLBACKS: AppleRemindersCallbacks = {
  onConnect: () => {},
  onOpenPrivacySettings: () => {},
  onPairingsChange: () => {},
  onContinue: () => {},
  onStart: () => {},
  onChangeLists: () => {},
  onSyncNow: () => {},
  onSettingsChange: () => {},
  onPause: () => {},
  onResume: () => {},
  onDisconnect: () => {},
  onTakeOver: () => {},
  onOpenReminder: () => {}
};

/** What `useReminders()` returns outside a `RemindersProvider` (Storybook, tests): an inert, unsupported
 * section, so no call site needs a null check. */
const INERT: RemindersContextValue = {
  ready: true,
  view: { status: 'unsupported', reason: 'Available in the Mac app on macOS 14 or later' },
  callbacks: NOOP_CALLBACKS,
  linkedTaskIds: NO_TASKS,
  openReminder: () => {}
};

export const RemindersContext = createContext<RemindersContextValue | null>(null);

/** The Apple Reminders bridge's view and callbacks, and the tasks it links. Outside a `RemindersProvider` an
 * inert value (an unsupported section, nothing linked). */
export function useReminders(): RemindersContextValue {
  return useContext(RemindersContext) ?? INERT;
}

/** The section's view for the bridge's state (§9). Pure, so it is testable without React. */
export function toView(state: RemindersBridgeState): AppleRemindersView {
  const connected = () => ({
    sync: {
      lastSyncedAt: state.lastSyncedAt,
      todoCount: state.todoCount,
      listCount: state.listCount,
      syncing: state.syncing
    },
    settings: state.settings,
    log: state.log,
    repeatingCount: state.repeatingCount,
    ...(state.saveError ? { saveError: state.saveError } : {})
  });
  switch (state.status) {
    case 'unsupported':
      return { status: 'unsupported', reason: state.unavailableReason };
    case 'denied':
      return { status: 'denied' };
    case 'restricted':
      return { status: 'restricted' };
    case 'choosing':
      return {
        status: 'choosing',
        lists: state.lists,
        selections: state.selections,
        settings: state.settings
      };
    case 'preview':
      return state.preview
        ? { status: 'preview', preview: state.preview }
        : {
            status: 'choosing',
            lists: state.lists,
            selections: state.selections,
            settings: state.settings
          };
    case 'syncing':
    case 'paused':
    case 'revoked':
      return { status: state.status, ...connected() };
    default:
      return { status: 'disconnected' };
  }
}

/** The section's callbacks, bound to one bridge. Each swallows its promise: the bridge reports problems
 * through its state (and its own diagnostics), never by throwing at a click handler. */
export function toCallbacks(bridge: RemindersBridge): AppleRemindersCallbacks {
  const fire = (promise: Promise<void>) => {
    promise.catch(error => console.warn('Apple Reminders: an action failed', error));
  };
  return {
    onConnect: () => fire(bridge.connect()),
    onOpenPrivacySettings: () => fire(bridge.openPrivacySettings()),
    onPairingsChange: selections => bridge.setSelections(selections),
    onContinue: () => fire(bridge.continueToPreview()),
    onStart: () => fire(bridge.start()),
    onChangeLists: () => fire(bridge.changeLists()),
    onSyncNow: () => fire(bridge.syncNow()),
    onSettingsChange: change => fire(bridge.updateSettings(change)),
    onPause: () => fire(bridge.pause()),
    onResume: () => fire(bridge.resume()),
    onDisconnect: keepReminders => fire(bridge.disconnect(keepReminders)),
    // The bridge lock (§8.7) isn't built yet: the `elsewhere` view never appears, so there is nothing to take over.
    onTakeOver: () => {},
    onOpenReminder: reminderId => fire(bridge.openReminder(reminderId))
  };
}

const LOADING_STATE: RemindersBridgeState = {
  ready: false,
  status: 'loading',
  authorization: 'notDetermined',
  lists: [],
  selections: [],
  preview: null,
  settings: {
    schemaVersion: 1,
    enabled: false,
    outbound: false,
    deleteBehavior: 'remove',
    deadlineAlarmTime: '09:00',
    pairings: [],
    completedWindowDays: 30
  },
  todoCount: 0,
  listCount: 0,
  lastSyncedAt: null,
  syncing: false,
  repeatingCount: 0,
  saveError: null,
  log: [],
  linkedTaskIds: NO_TASKS
};

const NEVER = () => () => {};

export interface RemindersProviderProps {
  adapter: RemindersAdapter;
  /** The sync `KeyValueStore` (A5's Tauri store on macOS); `null` while it is still being opened. */
  storage: KeyValueStore | null;
  /** The signed-in user; `'local'` in local-only mode, where there is exactly one user per device. */
  userId: string;
  children: ReactNode;
}

export function RemindersProvider({ adapter, storage, userId, children }: RemindersProviderProps) {
  const { data, actions } = useThings();
  const syncStatus = useSyncStatus();

  // The latest store data, written during render exactly as `ThingsProvider` does for its own ref: a run reads
  // it at its start. `settled()` is how the bridge waits for a commit of what it just dispatched.
  const dataRef = useRef<ThingsData>(data);
  dataRef.current = data;
  const waiters = useRef<Array<() => void>>([]);
  const seenData = useRef(data);

  const settled = useCallback(
    () =>
      new Promise<void>(resolve => {
        const finish = () => {
          clearTimeout(timer);
          resolve();
        };
        const timer = setTimeout(finish, SETTLE_TIMEOUT_MS);
        waiters.current.push(finish);
      }),
    []
  );

  const [bridge, setBridge] = useState<RemindersBridge | null>(null);

  // One bridge per (adapter, storage, user). Created in the effect so StrictMode's mount, cleanup, mount
  // never reuses a disposed one.
  useEffect(() => {
    if (!storage) return;
    const created = createRemindersBridge({
      adapter,
      linkStore: createLinkStore(storage, userId),
      getData: () => dataRef.current,
      actions,
      settled
    });
    setBridge(created);
    void created.load().catch(error => console.warn('Apple Reminders: could not start', error));
    return () => {
      created.dispose();
      setBridge(null);
    };
  }, [adapter, storage, userId, actions, settled]);

  // A change in the store's data (local or remote) schedules a debounced run, and releases whoever waited on
  // a commit. Not for the initial data: the bridge's own `launch` run covers that.
  useEffect(() => {
    const pending = waiters.current;
    waiters.current = [];
    for (const finish of pending) finish();
    if (seenData.current === data) return;
    seenData.current = data;
    bridge?.dataChanged();
  }, [data, bridge]);

  // §8.6: no run while the sync engine is applying a full resync (`replaceAll`). `syncing` is the engine's
  // phase for exactly that; outside PocketBase mode there is no engine and nothing to hold for.
  const resyncing = syncStatus?.phase === 'syncing';
  useEffect(() => {
    bridge?.setHold(resyncing);
  }, [bridge, resyncing]);

  const state = useSyncExternalStore(
    bridge ? bridge.subscribe : NEVER,
    bridge ? bridge.getState : () => LOADING_STATE
  );

  const callbacks = useMemo(() => (bridge ? toCallbacks(bridge) : NOOP_CALLBACKS), [bridge]);
  const value = useMemo<RemindersContextValue>(
    () => ({
      ready: bridge !== null && state.ready,
      view: toView(state),
      callbacks,
      linkedTaskIds: state.linkedTaskIds,
      openReminder: taskId => {
        const reminderId = bridge?.reminderIdForTask(taskId);
        if (bridge && reminderId) void bridge.openReminder(reminderId);
      }
    }),
    [bridge, callbacks, state]
  );

  return createElement(RemindersContext.Provider, { value }, children);
}
