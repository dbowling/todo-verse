import { useMemo, type ReactNode } from 'react';
import { RemindersContext, type RemindersContextValue } from '../status';

// Test-only (stories): a `RemindersContext` with a chosen set of linked tasks and a spy for `openReminder`,
// so a component's story can show the linked state without running the whole bridge. The real wiring
// (`RemindersProvider`) is covered by the bridge's own tests and `SettingsLive.stories.tsx`.

export interface RemindersTestProviderProps {
  /** Pass a stable array (or `Set`): a new one every render rebuilds the context. */
  linkedTaskIds?: Iterable<string>;
  /** Called with the task id when a badge's "Open in Reminders" is used. */
  onOpenReminder?(taskId: string): void;
  /** Overrides any other part of the context value (e.g. a paused `view`). */
  value?: Partial<RemindersContextValue>;
  children: ReactNode;
}

const NOOP = () => {};

export function RemindersTestProvider({
  linkedTaskIds = [],
  onOpenReminder,
  value,
  children
}: RemindersTestProviderProps) {
  const context = useMemo<RemindersContextValue>(
    () => ({
      ready: true,
      view: { status: 'disconnected' },
      callbacks: {
        onConnect: NOOP,
        onOpenPrivacySettings: NOOP,
        onPairingsChange: NOOP,
        onContinue: NOOP,
        onStart: NOOP,
        onChangeLists: NOOP,
        onSyncNow: NOOP,
        onSettingsChange: NOOP,
        onPause: NOOP,
        onResume: NOOP,
        onDisconnect: NOOP,
        onTakeOver: NOOP,
        onOpenReminder: NOOP
      },
      linkedTaskIds: new Set(linkedTaskIds),
      openReminder: taskId => onOpenReminder?.(taskId),
      ...value
    }),
    [linkedTaskIds, onOpenReminder, value]
  );
  return <RemindersContext.Provider value={context}>{children}</RemindersContext.Provider>;
}
