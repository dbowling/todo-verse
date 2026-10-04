import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FakeRemindersAdapter } from '../adapter/fake';
import type { AuthorizationStatus, BridgeSettings, LogEntry, ReminderList } from '../types';
import { DEFAULT_SETTINGS } from '../types';
import type { AppleRemindersSectionProps } from './AppleRemindersSection';
import {
  defaultSelections,
  toPairings,
  type AppleRemindersView,
  type ConnectedModel,
  type ListSelection,
  type ProjectOption,
  type SyncPreview
} from './viewModel';

// A stand-in for R6's bridge, so R5's interactive stories can walk the whole of REMINDERS_SYNC.md §9 against a
// `FakeRemindersAdapter`: connect (system prompt), choose lists, preview, start syncing, pause, change lists,
// disconnect. It owns no persistence and never touches the store, sync engine or a real reconciler; the
// "preview" and counts are tallies of the fake's reminders. R6 replaces it with `useRemindersStatus()`.

export interface AppleRemindersMockupOptions {
  /** Projects a list can be paired with. */
  projects?: ProjectOption[];
  /** Titles of Toverse to-dos that already exist, so same-titled reminders show up as "linked, not
   * duplicated" in the preview. */
  taskTitles?: string[];
  /** How long "Sync now" shows "Syncing…" for. Default 600 ms. */
  syncDelayMs?: number;
  /** How many to-dos the preview claims it will send when "Send to-dos to Reminders" is on. Sample data has no
   * reconciler behind it. Default 5. */
  outboundSample?: number;
  /** The clock for log times and "Synced just now". Default `new Date()`. */
  now?: () => Date;
}

type Stage =
  | 'loading'
  | 'unsupported'
  | 'disconnected'
  | 'denied'
  | 'restricted'
  | 'choosing'
  | 'preview'
  | 'syncing'
  | 'paused'
  | 'revoked';

export interface AppleRemindersMockup {
  /** `false` until the adapter has reported its authorization status (one microtask). */
  ready: boolean;
  props: AppleRemindersSectionProps;
}

function stageFor(status: AuthorizationStatus): Stage {
  switch (status) {
    case 'unavailable':
      return 'unsupported';
    case 'denied':
      return 'denied';
    case 'restricted':
      return 'restricted';
    default:
      return 'disconnected';
  }
}

export function useAppleRemindersMockup(
  adapter: FakeRemindersAdapter,
  options: AppleRemindersMockupOptions = {}
): AppleRemindersMockup {
  const {
    projects: baseProjects = [],
    taskTitles = [],
    syncDelayMs = 600,
    outboundSample = 5,
    now = () => new Date()
  } = options;

  const [stage, setStage] = useState<Stage>('loading');
  const [lists, setLists] = useState<ReminderList[]>([]);
  const [selections, setSelections] = useState<ListSelection[]>([]);
  const [settings, setSettings] = useState<BridgeSettings>({ ...DEFAULT_SETTINGS });
  const [extraProjects, setExtraProjects] = useState<ProjectOption[]>([]);
  const [preview, setPreview] = useState<SyncPreview | null>(null);
  const [log, setLog] = useState<LogEntry[]>([]);
  const [lastSyncedAt, setLastSyncedAt] = useState<string | null>(null);
  const [todoCount, setTodoCount] = useState(0);
  const [repeatingCount, setRepeatingCount] = useState(0);
  const [syncing, setSyncing] = useState(false);

  const stageRef = useRef<Stage>(stage);
  stageRef.current = stage;
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const nowRef = useRef(now);
  nowRef.current = now;

  const projects = useMemo(
    () => [...baseProjects, ...extraProjects],
    [baseProjects, extraProjects]
  );

  const addLog = useCallback((kind: LogEntry['kind'], message: string, reminderId?: string) => {
    const entry: LogEntry = { at: nowRef.current().toISOString(), kind, message };
    if (reminderId) entry.reminderId = reminderId;
    setLog(previous => [entry, ...previous]);
  }, []);

  const loadLists = useCallback(async () => {
    const fetched = await adapter.lists();
    setLists(fetched);
    return fetched;
  }, [adapter]);

  const startChoosing = useCallback(
    async (initial?: ListSelection[]) => {
      const fetched = await loadLists();
      setSelections(initial ?? defaultSelections(fetched));
      setStage('choosing');
    },
    [loadLists]
  );

  // The adapter's status at mount, and System Settings changes after it (§9.1 step 2: "re-checks on
  // activation", §9.6 "access revoked").
  useEffect(() => {
    let cancelled = false;
    void adapter.authorizationStatus().then(status => {
      if (cancelled) return;
      if (status === 'fullAccess') {
        void startChoosing();
      } else {
        setStage(stageFor(status));
      }
    });

    const unsubscribe = adapter.onAuthorizationChanged(status => {
      const current = stageRef.current;
      if (status === 'fullAccess') {
        if (current === 'revoked') setStage('syncing');
        else if (current === 'denied' || current === 'restricted') void startChoosing();
      } else if (status === 'denied' || status === 'restricted') {
        if (current === 'syncing' || current === 'paused') setStage('revoked');
        else if (current === 'disconnected' || current === 'choosing' || current === 'preview') {
          setStage(stageFor(status));
        }
      }
    });

    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [adapter, startChoosing]);

  useEffect(() => {
    const pending = timers.current;
    return () => pending.forEach(clearTimeout);
  }, []);

  const connect = useCallback(async () => {
    const status = await adapter.requestAccess();
    if (status === 'fullAccess') {
      await startChoosing();
    } else {
      setStage(stageFor(status));
    }
  }, [adapter, startChoosing]);

  const buildPreview = useCallback(async () => {
    const listIds = selections.map(selection => selection.listId);
    const since = new Date(nowRef.current().getTime() - settings.completedWindowDays * 86_400_000);
    const records = await adapter.fetch({ listIds, completedAfter: since.toISOString() });
    const known = new Set(taskTitles);

    let inbox = 0;
    let repeating = 0;
    let duplicates = 0;
    const duplicateTitles: string[] = [];
    const byProject = new Map<string, number>();
    for (const record of records) {
      if (record.hasRecurrence) {
        repeating += 1;
        continue;
      }
      if (known.has(record.title)) {
        duplicates += 1;
        duplicateTitles.push(record.title);
        continue;
      }
      const selection = selections.find(item => item.listId === record.listId);
      if (!selection || selection.target.kind === 'inbox') {
        inbox += 1;
        continue;
      }
      const target = selection.target;
      const name =
        target.kind === 'project'
          ? (projects.find(project => project.id === target.projectId)?.name ?? 'a project')
          : (lists.find(list => list.id === record.listId)?.title ?? 'a new project');
      byProject.set(name, (byProject.get(name) ?? 0) + 1);
    }

    const projectLines = [...byProject].map(([name, count]) => ({ name, count }));
    const firstList = lists.find(list => list.id === selections[0]?.listId);
    setRepeatingCount(repeating);
    setPreview({
      toToverse: {
        total: inbox + projectLines.reduce((sum, line) => sum + line.count, 0),
        inbox,
        projects: projectLines
      },
      // Sample data has no Toverse side to count: claim a fixed number of to-dos for the first ticked list.
      toReminders:
        settings.outbound && firstList
          ? { total: outboundSample, lists: [{ name: firstList.title, count: outboundSample }] }
          : null,
      duplicates: { count: duplicates, titles: duplicateTitles },
      repeating
    });
    setTodoCount(records.filter(record => !record.hasRecurrence).length);
    setStage('preview');
  }, [adapter, lists, outboundSample, projects, selections, settings, taskTitles]);

  const start = useCallback(() => {
    const created: ProjectOption[] = [];
    const pairings = toPairings(lists, selections, name => {
      const id = `new-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
      created.push({ id, name });
      return id;
    });
    setExtraProjects(previous => [...previous, ...created]);
    setSettings(previous => ({ ...previous, enabled: true, pairings }));
    setLastSyncedAt(nowRef.current().toISOString());
    addLog(
      'info',
      `Started syncing ${pairings.length === 1 ? '1 list' : `${pairings.length} lists`}`
    );
    setStage('syncing');
  }, [addLog, lists, selections]);

  const changeLists = useCallback(() => {
    const current: ListSelection[] = settings.pairings.map(pairing => ({
      listId: pairing.listId,
      target: pairing.target
    }));
    // Coming back from the preview keeps the ticks made there; from a connected state, the saved pairings.
    void startChoosing(stageRef.current === 'preview' ? selections : current);
  }, [selections, settings.pairings, startChoosing]);

  const syncNow = useCallback(() => {
    setSyncing(true);
    timers.current.push(
      setTimeout(() => {
        setSyncing(false);
        setLastSyncedAt(nowRef.current().toISOString());
      }, syncDelayMs)
    );
  }, [syncDelayMs]);

  const disconnect = useCallback((keepReminders: boolean) => {
    // The mockup has no reminders "created by Toverse" to remove, so both choices end the same way here; the
    // argument is what R6 acts on.
    void keepReminders;
    setSettings({ ...DEFAULT_SETTINGS });
    setLog([]);
    setLastSyncedAt(null);
    setSelections([]);
    setStage('disconnected');
  }, []);

  const connected: ConnectedModel = {
    sync: { lastSyncedAt, todoCount, listCount: settings.pairings.length, syncing },
    settings,
    log,
    repeatingCount
  };

  let view: AppleRemindersView;
  switch (stage) {
    case 'unsupported':
      view = { status: 'unsupported', reason: adapter.unavailableReason };
      break;
    case 'denied':
      view = { status: 'denied' };
      break;
    case 'restricted':
      view = { status: 'restricted' };
      break;
    case 'choosing':
      view = { status: 'choosing', lists, selections, settings };
      break;
    case 'preview':
      view = preview
        ? { status: 'preview', preview }
        : { status: 'choosing', lists, selections, settings };
      break;
    case 'syncing':
    case 'paused':
    case 'revoked':
      view = { status: stage, ...connected };
      break;
    default:
      view = { status: 'disconnected' };
  }

  return {
    ready: stage !== 'loading',
    props: {
      view,
      projects,
      now: options.now ? options.now() : undefined,
      onConnect: () => void connect(),
      onOpenPrivacySettings: () => void adapter.openPrivacySettings(),
      onPairingsChange: setSelections,
      onContinue: () => void buildPreview(),
      onStart: start,
      onChangeLists: changeLists,
      onSyncNow: syncNow,
      onSettingsChange: change => setSettings(previous => ({ ...previous, ...change })),
      onPause: () => setStage('paused'),
      onResume: () => setStage('syncing'),
      onDisconnect: disconnect,
      onTakeOver: () => {},
      onOpenReminder: id => void adapter.open(id)
    }
  };
}
