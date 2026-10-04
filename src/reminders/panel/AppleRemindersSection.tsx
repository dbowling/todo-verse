import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import clsx from 'clsx';
import type { BridgeSettings, DeleteBehavior, LogEntry, Pairing, ReminderList } from '../types';
import { formatAgo, isValidTime, joinList, plural } from './format';
import type {
  AppleRemindersCallbacks,
  AppleRemindersView,
  ConnectedModel,
  ListSelection,
  PairingChoice,
  ProjectOption,
  SyncPreview
} from './viewModel';

// The Settings → "Apple Reminders" section (roadmap R5, REMINDERS_SYNC.md §9). Pure and props-driven, like
// `WaysOfWorking`: R5's stories feed it sample data (or `useAppleRemindersMockup` over a
// `FakeRemindersAdapter`); R6 feeds it the live bridge. It shows one of nine states, chosen by
// `view.status`, and never reaches for the store, the sync engine or the adapter itself.

/** Where the fixed lossy-parts note (§9.5) links. A plain site-absolute href; the docs page is R14's. */
export const REMINDERS_DOCS_HREF = '/docs/ways-of-working/apple-reminders/';

export interface AppleRemindersSectionProps extends AppleRemindersCallbacks {
  view: AppleRemindersView;
  /** Toverse projects a list can be paired with, and the names shown for existing pairings. */
  projects: ProjectOption[];
  /** The clock for "Synced 5 minutes ago". Defaults to the real time; stories pin it. */
  now?: Date;
}

export function AppleRemindersSection(props: AppleRemindersSectionProps) {
  const { view } = props;
  const now = props.now ?? new Date();

  return (
    <section className="c-reminders-section" data-status={view.status}>
      <h2 className="c-reminders-section__title">Apple Reminders</h2>

      {view.status === 'unsupported' && (
        <div className="c-reminders-section__card" data-testid="reminders-unsupported">
          <p className="c-reminders-section__lead">Available in the Mac app on macOS 14 or later</p>
          {view.reason && <p className="c-reminders-section__hint">{view.reason}</p>}
        </div>
      )}

      {view.status === 'disconnected' && (
        <div className="c-reminders-section__card">
          <p className="c-reminders-section__lead">
            Capture with Siri and get notified by Reminders. To-dos in the lists you choose stay in
            step both ways.
          </p>
          <p className="c-reminders-section__hint">
            macOS will ask whether Toverse may access your reminders.
          </p>
          <div className="c-reminders-section__actions">
            <button
              type="button"
              className="c-reminders-section__button c-reminders-section__button--primary"
              onClick={props.onConnect}
            >
              Connect to Reminders
            </button>
          </div>
        </div>
      )}

      {(view.status === 'denied' || view.status === 'restricted') && (
        <AccessCard
          title="Toverse doesn't have access to Reminders"
          detail={
            view.status === 'denied'
              ? 'Allow it under Privacy & Security → Reminders in System Settings. This page updates as soon as you do.'
              : 'Access to Reminders is restricted on this Mac, for example by a device policy. This page updates if that changes.'
          }
          onOpenPrivacySettings={props.onOpenPrivacySettings}
        />
      )}

      {view.status === 'choosing' && (
        <ChoosingLists
          lists={view.lists}
          selections={view.selections}
          settings={view.settings}
          projects={props.projects}
          onPairingsChange={props.onPairingsChange}
          onSettingsChange={props.onSettingsChange}
          onContinue={props.onContinue}
        />
      )}

      {view.status === 'preview' && (
        <Preview
          preview={view.preview}
          onStart={props.onStart}
          onChangeLists={props.onChangeLists}
        />
      )}

      {(view.status === 'syncing' || view.status === 'paused' || view.status === 'revoked') && (
        <Connected
          key={view.status}
          state={view}
          projects={props.projects}
          now={now}
          callbacks={props}
        />
      )}

      {view.status === 'elsewhere' && (
        <div className="c-reminders-section__card" data-testid="reminders-elsewhere">
          <p className="c-reminders-section__lead" role="status">
            Reminders sync is running on {view.deviceName}
          </p>
          <p className="c-reminders-section__hint">
            Only one device can sync a Reminders account with Toverse at a time. Taking over moves
            it here; {view.deviceName} stops on its next sync and keeps its links in case you move
            back.
          </p>
          <div className="c-reminders-section__actions">
            <button
              type="button"
              className="c-reminders-section__button c-reminders-section__button--primary"
              onClick={props.onTakeOver}
            >
              Take over
            </button>
          </div>
        </div>
      )}

      {view.status !== 'unsupported' &&
        view.status !== 'disconnected' &&
        view.status !== 'denied' &&
        view.status !== 'restricted' &&
        view.status !== 'choosing' && <LossyNote />}
    </section>
  );
}

// --- Access ----------------------------------------------------------------------------------------------------

function AccessCard({
  title,
  detail,
  onOpenPrivacySettings
}: {
  title: string;
  detail: string;
  onOpenPrivacySettings(): void;
}) {
  return (
    <div className="c-reminders-section__card c-reminders-section__card--warn">
      <p className="c-reminders-section__lead" role="status">
        {title}
      </p>
      <p className="c-reminders-section__hint">{detail}</p>
      <div className="c-reminders-section__actions">
        <button
          type="button"
          className="c-reminders-section__button c-reminders-section__button--primary"
          onClick={onOpenPrivacySettings}
        >
          Open System Settings
        </button>
      </div>
    </div>
  );
}

// --- Choosing lists (§9.1 step 3) ------------------------------------------------------------------------------

/** `<select>` values: `inbox`, `new`, or `project:<id>`. */
function choiceToValue(choice: PairingChoice): string {
  if (choice.kind === 'inbox') return 'inbox';
  if (choice.kind === 'newProject') return 'new';
  return `project:${choice.projectId}`;
}

function valueToChoice(value: string): PairingChoice {
  if (value === 'new') return { kind: 'newProject' };
  if (value.startsWith('project:')) return { kind: 'project', projectId: value.slice(8) };
  return { kind: 'inbox' };
}

function ChoosingLists({
  lists,
  selections,
  settings,
  projects,
  onPairingsChange,
  onSettingsChange,
  onContinue
}: {
  lists: ReminderList[];
  selections: ListSelection[];
  settings: BridgeSettings;
  projects: ProjectOption[];
  onPairingsChange(selections: ListSelection[]): void;
  onSettingsChange(change: Partial<BridgeSettings>): void;
  onContinue(): void;
}) {
  const selectionFor = (listId: string) => selections.find(item => item.listId === listId);

  const toggle = (list: ReminderList, ticked: boolean) => {
    if (ticked) {
      onPairingsChange([...selections, { listId: list.id, target: { kind: 'inbox' } }]);
    } else {
      onPairingsChange(selections.filter(item => item.listId !== list.id));
    }
  };

  const retarget = (listId: string, target: PairingChoice) =>
    onPairingsChange(selections.map(item => (item.listId === listId ? { ...item, target } : item)));

  return (
    <div className="c-reminders-section__body">
      <p className="c-reminders-section__lead">Choose the lists to keep in step</p>
      <p className="c-reminders-section__hint">
        Tick a list, then pick where its reminders go in Toverse.
      </p>

      <ul className="c-reminders-section__lists">
        {lists.map(list => {
          const selection = selectionFor(list.id);
          const readOnly = !list.allowsModifications;
          return (
            <li
              key={list.id}
              className={clsx('c-reminders-section__list', {
                'is-selected': selection !== undefined,
                'is-read-only': readOnly
              })}
              data-testid={`reminders-list-${list.id}`}
            >
              <label className="c-reminders-section__list-label">
                <input
                  type="checkbox"
                  className="c-reminders-section__checkbox"
                  checked={selection !== undefined}
                  disabled={readOnly}
                  onChange={event => toggle(list, event.target.checked)}
                />
                <span
                  className="c-reminders-section__swatch"
                  style={list.color ? { backgroundColor: list.color } : undefined}
                  aria-hidden="true"
                />
                <span className="c-reminders-section__list-text">
                  <span className="c-reminders-section__list-title">{list.title}</span>
                  <span className="c-reminders-section__list-source">
                    {list.source}
                    {list.isDefault && ' · Default list'}
                  </span>
                </span>
              </label>

              {readOnly && (
                <span className="c-reminders-section__list-note">
                  Can&apos;t be changed from here
                </span>
              )}

              {selection && (
                <PairingSelect
                  list={list}
                  choice={selection.target}
                  projects={projects}
                  onChange={target => retarget(list.id, target)}
                />
              )}
            </li>
          );
        })}
      </ul>

      <BridgeSettingsFields settings={settings} onChange={onSettingsChange} />

      <div className="c-reminders-section__actions">
        <button
          type="button"
          className="c-reminders-section__button c-reminders-section__button--primary"
          disabled={selections.length === 0}
          onClick={onContinue}
        >
          Continue
        </button>
        {selections.length === 0 && (
          <span className="c-reminders-section__hint">Tick at least one list to continue.</span>
        )}
      </div>
    </div>
  );
}

function PairingSelect({
  list,
  choice,
  projects,
  onChange
}: {
  list: ReminderList;
  choice: PairingChoice;
  projects: ProjectOption[];
  onChange(choice: PairingChoice): void;
}) {
  return (
    <label className="c-reminders-section__pairing">
      <span className="c-reminders-section__pairing-label">Goes to</span>
      <select
        className="c-reminders-section__select"
        aria-label={`Where ${list.title} goes in Toverse`}
        value={choiceToValue(choice)}
        onChange={event => onChange(valueToChoice(event.target.value))}
      >
        <option value="inbox">Inbox</option>
        {projects.length > 0 && (
          <optgroup label="Project">
            {projects.map(project => (
              <option key={project.id} value={`project:${project.id}`}>
                {project.name}
              </option>
            ))}
          </optgroup>
        )}
        <option value="new">New project named “{list.title}”</option>
      </select>
    </label>
  );
}

// --- Preview (§9.3) --------------------------------------------------------------------------------------------

function Preview({
  preview,
  onStart,
  onChangeLists
}: {
  preview: SyncPreview;
  onStart(): void;
  onChangeLists(): void;
}) {
  const { toToverse, toReminders, duplicates, repeating } = preview;

  const toToverseParts = [
    ...(toToverse.inbox > 0 ? [<>{toToverse.inbox} to Inbox</>] : []),
    ...toToverse.projects.map(project => (
      <>
        {project.count} to <em>{project.name}</em>
      </>
    ))
  ];

  const moreDuplicates = duplicates.count - duplicates.titles.length;

  return (
    <div className="c-reminders-section__body">
      <p className="c-reminders-section__lead">Here&apos;s what the first sync will do</p>

      <ul className="c-reminders-section__preview" data-testid="reminders-preview">
        <li>
          {toToverse.total === 0 ? (
            'No reminders will be added to Toverse.'
          ) : (
            <>
              <strong>{plural(toToverse.total, 'reminder')}</strong> will be added to Toverse (
              {intersperseList(toToverseParts)}).
            </>
          )}
        </li>
        <li>
          {toReminders === null ? (
            'To-dos stay in Toverse for now. Turn on Send to-dos to Reminders to send them.'
          ) : toReminders.total === 0 ? (
            'No to-dos will be created in Reminders.'
          ) : (
            <>
              <strong>{plural(toReminders.total, 'to-do')}</strong> will be created in Reminders (
              {intersperseList(
                toReminders.lists.map(list => (
                  <>
                    {toReminders.lists.length > 1 && <>{list.count} in </>}
                    <em>{list.name}</em>
                  </>
                ))
              )}
              ).
            </>
          )}
        </li>
        <li>
          {duplicates.count === 0 ? (
            'No items look like the same thing on both sides.'
          ) : (
            <>
              <strong>{plural(duplicates.count, 'pair')}</strong> look like the same item and will
              be linked, not duplicated: {joinList(duplicates.titles.map(title => `“${title}”`))}
              {moreDuplicates > 0 && ` and ${moreDuplicates} more`}.
            </>
          )}
        </li>
        <li>
          {repeating === 0 ? (
            'No repeating reminders.'
          ) : (
            <>
              <strong>{plural(repeating, 'repeating reminder')}</strong> stay in Reminders only.
            </>
          )}
        </li>
      </ul>

      <div className="c-reminders-section__actions">
        <button
          type="button"
          className="c-reminders-section__button c-reminders-section__button--primary"
          onClick={onStart}
        >
          Start syncing
        </button>
        <button type="button" className="c-reminders-section__button" onClick={onChangeLists}>
          Change lists
        </button>
      </div>
    </div>
  );
}

/** "a", "a and b", "a, b and c" over nodes rather than strings. */
function intersperseList(parts: ReactNode[]): ReactNode {
  return parts.map((part, index) => {
    const separator = index === 0 ? '' : index === parts.length - 1 ? ' and ' : ', ';
    return (
      <span key={index}>
        {separator}
        {part}
      </span>
    );
  });
}

// --- Connected: syncing, paused, revoked (§9.2, §9.6) ----------------------------------------------------------

function Connected({
  state,
  projects,
  now,
  callbacks
}: {
  state: ConnectedModel & { status: 'syncing' | 'paused' | 'revoked' };
  projects: ProjectOption[];
  now: Date;
  callbacks: AppleRemindersCallbacks;
}) {
  const { status, settings, log, repeatingCount, saveError } = state;
  const [confirmingDisconnect, setConfirmingDisconnect] = useState(false);

  const projectName = (projectId: string) =>
    projects.find(project => project.id === projectId)?.name ?? 'a project that no longer exists';

  return (
    <div className="c-reminders-section__body">
      <StatusLine state={state} now={now} callbacks={callbacks} />

      {saveError && (
        <p className="c-reminders-section__error" role="alert">
          {plural(saveError.count, 'reminder')} couldn&apos;t be saved. They&apos;ll be retried on
          the next sync. {saveError.message}
        </p>
      )}

      <div className="c-reminders-section__block">
        <div className="c-reminders-section__block-header">
          <h3 className="c-reminders-section__subtitle">Lists</h3>
          <button
            type="button"
            className="c-reminders-section__button c-reminders-section__button--link"
            onClick={callbacks.onChangeLists}
          >
            Change lists
          </button>
        </div>
        <PairingsTable pairings={settings.pairings} projectName={projectName} />
        {repeatingCount > 0 && (
          <p className="c-reminders-section__hint" data-testid="reminders-repeating">
            {plural(repeatingCount, 'repeating reminder')} stay in Reminders only.
          </p>
        )}
      </div>

      <BridgeSettingsFields
        settings={settings}
        onChange={callbacks.onSettingsChange}
        showDeleteBehavior
      />

      <ActivityLog log={log} now={now} onOpenReminder={callbacks.onOpenReminder} />

      <div className="c-reminders-section__block">
        {confirmingDisconnect ? (
          <DisconnectConfirm
            onCancel={() => setConfirmingDisconnect(false)}
            onDisconnect={keepReminders => {
              setConfirmingDisconnect(false);
              callbacks.onDisconnect(keepReminders);
            }}
          />
        ) : (
          <div className="c-reminders-section__actions">
            {status === 'syncing' && (
              <button
                type="button"
                className="c-reminders-section__button"
                onClick={callbacks.onPause}
              >
                Pause
              </button>
            )}
            {status === 'paused' && (
              <button
                type="button"
                className="c-reminders-section__button"
                onClick={callbacks.onResume}
              >
                Resume
              </button>
            )}
            <button
              type="button"
              className="c-reminders-section__button c-reminders-section__button--danger"
              onClick={() => setConfirmingDisconnect(true)}
            >
              Disconnect
            </button>
          </div>
        )}
      </div>
    </div>
  );
}

function StatusLine({
  state,
  now,
  callbacks
}: {
  state: ConnectedModel & { status: 'syncing' | 'paused' | 'revoked' };
  now: Date;
  callbacks: AppleRemindersCallbacks;
}) {
  const { sync } = state;
  const counts = `${plural(sync.todoCount, 'to-do')} in ${plural(sync.listCount, 'list')}`;

  let text: string;
  let hint: string | null = null;
  if (state.status === 'revoked') {
    text = 'Access to Reminders was turned off';
    hint = 'Syncing is paused and your links are kept. Allow access again to carry on.';
  } else if (state.status === 'paused') {
    text = 'Paused';
    hint = `${counts} stay linked. Resume to pick up where you left off.`;
  } else if (sync.syncing) {
    text = 'Syncing…';
  } else if (sync.lastSyncedAt === null) {
    text = 'Waiting for Reminders…';
  } else {
    text = `Synced ${formatAgo(sync.lastSyncedAt, now)} · ${counts}`;
  }

  return (
    <div
      className={clsx(
        'c-reminders-section__status',
        `c-reminders-section__status--${state.status}`
      )}
    >
      <div className="c-reminders-section__status-text">
        <p className="c-reminders-section__status-line" role="status">
          {text}
        </p>
        {hint && <p className="c-reminders-section__hint">{hint}</p>}
      </div>
      {state.status === 'syncing' && (
        <button
          type="button"
          className="c-reminders-section__button"
          disabled={sync.syncing}
          onClick={callbacks.onSyncNow}
        >
          Sync now
        </button>
      )}
      {state.status === 'revoked' && (
        <button
          type="button"
          className="c-reminders-section__button c-reminders-section__button--primary"
          onClick={callbacks.onOpenPrivacySettings}
        >
          Open System Settings
        </button>
      )}
    </div>
  );
}

function PairingsTable({
  pairings,
  projectName
}: {
  pairings: Pairing[];
  projectName(projectId: string): string;
}) {
  if (pairings.length === 0) {
    return <p className="c-reminders-section__hint">No lists are paired yet.</p>;
  }
  return (
    <table className="c-reminders-section__pairings">
      <thead>
        <tr>
          <th scope="col">Reminders list</th>
          <th aria-hidden="true" />
          <th scope="col">In Toverse</th>
        </tr>
      </thead>
      <tbody>
        {pairings.map(pairing => (
          <tr key={pairing.listId}>
            <td>{pairing.listTitle}</td>
            <td className="c-reminders-section__pairings-arrow" aria-hidden="true">
              ↔
            </td>
            <td>
              {pairing.target.kind === 'inbox' ? 'Inbox' : projectName(pairing.target.projectId)}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function DisconnectConfirm({
  onCancel,
  onDisconnect
}: {
  onCancel(): void;
  onDisconnect(keepReminders: boolean): void;
}) {
  const titleId = useId();
  return (
    <div
      className="c-reminders-section__confirm"
      role="alertdialog"
      aria-labelledby={titleId}
      data-testid="reminders-disconnect-confirm"
    >
      <p className="c-reminders-section__lead" id={titleId}>
        Disconnect from Reminders?
      </p>
      <p className="c-reminders-section__hint">
        Your to-dos in Toverse are never removed. What should happen to the reminders that mirror
        them?
      </p>
      <div className="c-reminders-section__actions c-reminders-section__actions--stack">
        <button
          type="button"
          className="c-reminders-section__button c-reminders-section__button--primary"
          autoFocus
          onClick={() => onDisconnect(true)}
        >
          Keep the reminders
        </button>
        <button
          type="button"
          className="c-reminders-section__button c-reminders-section__button--danger"
          onClick={() => onDisconnect(false)}
        >
          Remove the ones Toverse created
        </button>
        <button type="button" className="c-reminders-section__button" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </div>
  );
}

// --- Settings fields (§4, §7.1, §9.1 step 3, §9.2) ---------------------------------------------------------------

function BridgeSettingsFields({
  settings,
  onChange,
  showDeleteBehavior = false
}: {
  settings: BridgeSettings;
  onChange(change: Partial<BridgeSettings>): void;
  showDeleteBehavior?: boolean;
}) {
  const outboundId = useId();
  const outboundHintId = useId();
  const alarmId = useId();
  const alarmHintId = useId();
  const deleteName = useId();

  // The time input reports '' while a part is being typed; keep that as a draft and only commit a full HH:MM.
  const [alarmDraft, setAlarmDraft] = useState(settings.deadlineAlarmTime);
  const alarmValue = isValidTime(alarmDraft) ? settings.deadlineAlarmTime : alarmDraft;

  return (
    <div className="c-reminders-section__block c-reminders-section__settings">
      <div className="c-reminders-section__setting">
        <div className="c-reminders-section__setting-text">
          <label className="c-reminders-section__setting-label" htmlFor={outboundId}>
            Send to-dos to Reminders
          </label>
          <p className="c-reminders-section__hint" id={outboundHintId}>
            Off: Reminders only brings to-dos into Toverse. On: your to-dos also appear in the lists
            you paired.
          </p>
        </div>
        <label className="c-ways-of-working__switch">
          <input
            id={outboundId}
            type="checkbox"
            role="switch"
            aria-checked={settings.outbound}
            aria-describedby={outboundHintId}
            checked={settings.outbound}
            onChange={event => onChange({ outbound: event.target.checked })}
          />
          <span className="c-ways-of-working__switch-track" aria-hidden="true" />
        </label>
      </div>

      <div className="c-reminders-section__setting">
        <div className="c-reminders-section__setting-text">
          <label className="c-reminders-section__setting-label" htmlFor={alarmId}>
            Deadline alarm time
          </label>
          <p className="c-reminders-section__hint" id={alarmHintId}>
            Reminders notifies you at this time on a to-do&apos;s deadline.
          </p>
        </div>
        <input
          id={alarmId}
          type="time"
          className="c-reminders-section__time"
          aria-describedby={alarmHintId}
          value={alarmValue}
          onChange={event => {
            const next = event.target.value;
            setAlarmDraft(next);
            if (isValidTime(next)) onChange({ deadlineAlarmTime: next });
          }}
          onBlur={() => setAlarmDraft(settings.deadlineAlarmTime)}
        />
      </div>

      {showDeleteBehavior && (
        <fieldset className="c-reminders-section__fieldset">
          <legend className="c-reminders-section__setting-label">
            When I move a to-do to Trash
          </legend>
          <DeleteChoice
            name={deleteName}
            value="remove"
            current={settings.deleteBehavior}
            label="Delete the reminder"
            onChange={deleteBehavior => onChange({ deleteBehavior })}
          />
          <DeleteChoice
            name={deleteName}
            value="complete"
            current={settings.deleteBehavior}
            label="Complete the reminder"
            onChange={deleteBehavior => onChange({ deleteBehavior })}
          />
          <p className="c-reminders-section__hint">
            Only applies while Send to-dos to Reminders is on.
          </p>
        </fieldset>
      )}
    </div>
  );
}

function DeleteChoice({
  name,
  value,
  current,
  label,
  onChange
}: {
  name: string;
  value: DeleteBehavior;
  current: DeleteBehavior;
  label: string;
  onChange(value: DeleteBehavior): void;
}) {
  return (
    <label className="c-reminders-section__radio">
      <input
        type="radio"
        name={name}
        checked={current === value}
        onChange={() => onChange(value)}
      />
      <span>{label}</span>
    </label>
  );
}

// --- Recent activity (§9.2) --------------------------------------------------------------------------------------

function ActivityLog({
  log,
  now,
  onOpenReminder
}: {
  log: LogEntry[];
  now: Date;
  onOpenReminder(reminderId: string): void;
}) {
  return (
    <details className="c-reminders-section__activity" data-testid="reminders-activity">
      <summary className="c-reminders-section__activity-summary">Recent activity</summary>
      {log.length === 0 ? (
        <p className="c-reminders-section__hint">Nothing yet.</p>
      ) : (
        <ol className="c-reminders-section__log">
          {log.map((entry, index) => (
            <li
              key={`${entry.at}-${index}`}
              className={clsx('c-reminders-section__log-entry', `is-${entry.kind}`)}
            >
              <span className="c-reminders-section__log-message">{entry.message}</span>
              <span className="c-reminders-section__log-time">{formatAgo(entry.at, now)}</span>
              {entry.reminderId && (
                <button
                  type="button"
                  className="c-reminders-section__button c-reminders-section__button--link"
                  onClick={() => onOpenReminder(entry.reminderId!)}
                >
                  Open in Reminders
                </button>
              )}
            </li>
          ))}
        </ol>
      )}
    </details>
  );
}

// --- The fixed note (§9.5) ---------------------------------------------------------------------------------------

function LossyNote() {
  return (
    <p className="c-reminders-section__note" data-testid="reminders-lossy-note">
      Tags, checklists, flags and priorities stay in the app you set them in. Repeating reminders
      aren&apos;t synced.{' '}
      <a href={REMINDERS_DOCS_HREF} target="_blank" rel="noreferrer">
        Learn more
      </a>
    </p>
  );
}

export default AppleRemindersSection;
