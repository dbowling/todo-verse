# src/reminders

The TypeScript half of Apple Reminders sync (roadmap Epic R). The design, decisions and every rule are in
[`REMINDERS_SYNC.md`](../../REMINDERS_SYNC.md); read it first. The native EventKit plugin is a dumb pipe and
decides nothing: every mapping and merge rule lives here, tested against a fake adapter.

## What's here (R3, R4, R6)

| File                     | What it is                                                                                                                                                                                                            |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `types.ts`               | The `RemindersAdapter` contract and its JSON shapes (§6.2), plus the persisted `Link`, `Shadow`, `BridgeSettings` and `LogEntry` (§8.1, §10) and `DEFAULT_SETTINGS`                                                   |
| `adapter/fake.ts`        | `FakeRemindersAdapter`: in-memory lists and reminders, scriptable status, iCloud-style `externalId` lag, `simulateExternalChange()`. For tests and stories                                                            |
| `adapter/unavailable.ts` | `UnavailableRemindersAdapter`: status `unavailable` with a reason, every command rejects. For the browser build and unsupported platforms                                                                             |
| `linkStore.ts`           | `createLinkStore(store, userId)`: settings, links, shadow and the 200-entry log in the sync `KeyValueStore` under `toverse.reminders.v1.<userId>.*`, schema-versioned (§10)                                           |
| `mapping.ts`             | Pure field mapping (§7), both ways: local calendar days, scheduled date ⇄ due date, status ⇄ completion, names and notes, the deadline alarm date, the `MirroredFields` of a task or a reminder                       |
| `reconcile.ts`           | `reconcile(input)`: pure three-way merge, pairing, deletes, twins and creates (§8). Never calls the adapter or the store; returns store ops, adapter upserts and removals, next links and shadow, a log and a preview |
| `testHarness.ts`         | Test support: fixtures and a `Harness` that plays `bridge.ts` against the fake adapter and the real reducer                                                                                                           |
| `adapter/tauri.ts`       | `TauriRemindersAdapter`: the real adapter over `invoke('plugin:reminders\|…')` and `listen`. Turns the deadline-alarm components into local ISO instants for the plugin (R6)                                          |
| `adapter/factory.ts`     | `createRemindersAdapter()`: the Tauri adapter inside the shell, `UnavailableRemindersAdapter` everywhere else (R6)                                                                                                    |
| `scheduler.ts`           | `createScheduler`: when a run happens (debounce, single-flight, interval, hold) (R6)                                                                                                                                  |
| `bridge.ts`              | `createRemindersBridge`: the lifecycle, the runs and the operations behind the Settings section (R6)                                                                                                                  |
| `status.ts`              | `RemindersProvider` and `useReminders()`: the React side (R6)                                                                                                                                                         |

## The Settings panel (R5)

`panel/` holds the Settings → Apple Reminders section as a mockup: `AppleRemindersSection` renders every state of
[REMINDERS_SYNC.md §9](../../REMINDERS_SYNC.md#9-user-experience) from an `AppleRemindersView` (a discriminated
union on `status`) and reports intent through callbacks, so it knows nothing of the store, the sync engine or the
adapter. `RemindersBadge` is the per-task "Open in Reminders" glyph R7 places on task rows. Its stories run on
sample data, and the interactive ones on `FakeRemindersAdapter` through `useAppleRemindersMockup`, a stand-in for
the bridge. The live app mounts the same section through `panel/AppleRemindersLive.tsx` (see "Bridge (R6)").

The feature is guarded by the opt-in flag `integration.appleReminders` (`src/flags/registry.ts`).

## What comes next

- **R7**: the per-task badge and "Open in Reminders" on rows and in the editor (`useReminders().linkedTaskIds` and
  `openReminder(taskId)` are there for it).
- **R8**: the real-Mac verification of the Siri → Inbox flow (nothing here has run against EventKit yet).
- Epic P: the bridge lock (§8.7); until it lands the bridge never produces the `elsewhere` view.

## Bridge (R6)

`bridge.ts` is where the pure reconciler meets the world. `createRemindersBridge({ adapter, linkStore, getData,
actions, now?, log?, settled?, … })` owns a scheduler, runs `reconcile()` and applies its output, and exposes a
subscribable state (`getState()`/`subscribe()`) plus the operations the Settings section's callbacks need
(`connect`, `continueToPreview`, `start`, `changeLists`, `syncNow`, `updateSettings`, `pause`/`resume`,
`disconnect`, `openReminder`). It is a client of the **store** only: it reads `ThingsData` through `getData()` and
dispatches the same local actions the UI does (`addTask`, `updateTask`, `markItemsAs`, `setItemsWhen`,
`moveTasksTo…`, `deleteItems`), so everything it imports syncs like a user edit. It never touches `src/sync/`.

### Lifecycle

1. `load()` reads settings, links, shadow and the activity log from the `KeyValueStore` (`linkStore.ts`) and the
   adapter's authorization status, subscribes to the adapter's two events and the window's focus, and, if the bridge
   is connected (`settings.enabled`, not paused, `fullAccess`), starts the scheduler and requests a `launch` run.
2. **Not connected:** the state is `disconnected`, `denied`, `restricted` or `unsupported`. `connect()` asks for
   access; granted, it reads the lists and shows the picker (`choosing`, the default list ticked and paired with
   Inbox). `continueToPreview()` is a dry run (`reconcile({ dryRun: true })`, with stand-in projects for lists paired
   as "new project") mapped to the preview counts (`toReminders` is `null` while outbound is off). `start()` creates
   the new projects with `addProject`, saves the pairings, sets `enabled`, and runs.
3. **Connected:** `syncing`, `paused` (`settings.paused`, persisted so a relaunch doesn't resume) or `revoked`
   (access lost: links kept, nothing runs, back to `syncing` by itself when access returns, without a relaunch).
4. `disconnect(keepReminders)` stops the scheduler, waits for a run in flight, removes the reminders whose link has
   `origin: 'toverse'` when `keepReminders` is false (nothing is erased if that fails, so it can be retried), then
   `eraseAll()`s every Reminders key for the user. No to-do is ever removed.

### A run, in order

1. `authorizationStatus()` again (every run re-checks it), then `lists()`, then `fetch()` over **every** list with
   `completedAfter = now - completedWindowDays`. A `fetch` failure runs the reconciler with `fetchSucceeded: false`
   (nothing is read as a deletion, nothing is created in Reminders) and logs it.
2. `reconcile()`.
3. **Adapter writes**: one `save()` (the upserts without `taskId`), then one `remove()`.
4. **Links, before any store dispatch**: the reconciler's `nextLinks`, plus one `Link` (`origin: 'toverse'`) per
   reminder `save()` created, plus `origin: 'reminders'` on the links of imported tasks. A crash after this point
   can't leave a created reminder unknown to the bridge (§10).
5. **Store ops, in order** as ordinary actions (`createTask` is `addTask`, which keeps `createdAt`), then
   `settled()`, which waits for the host's store to commit them so the next read of `getData()` sees them.
6. The shadow, the activity log, then a notification. A pairing whose list vanished from Reminders, or whose project
   is gone from Toverse, is dropped with a log line (to-dos stay, unlinked on the next run).

**A failed write** keeps the old shadow entries (and the original links) of everything in its batch, so the next run
retries it, and sets `saveError`. Three failed runs in a row add an `error` line to the activity log, once (§9.6). A
`save()` that answers with a different number of results counts as a failure.

### When it runs (scheduler)

`scheduler.ts` owns the timing and nothing else. `changed` (the adapter's change event) and `data` (the store's
data changed, local or remote) are debounced 500 ms; `launch`, `manual` (Sync now, and a settings change that needs
a re-run), `focus` and `hold-released` run at once; an interval tick runs every 15 minutes. Runs are single-flight:
a trigger during a run (or a debounce that fires during one) repeats it once at the end.

**The `replaceAll` hold.** `bridge.setHold(true)` pauses the scheduler while the sync engine applies a full resync
or rollback recovery (§8.6); triggers during the hold are remembered and `setHold(false)` runs once if any arrived.
The engine already exposes the signal: its status phase is `syncing` exactly while a resync (and its `replaceAll`)
is in flight, so `RemindersProvider` passes `useSyncStatus()?.phase === 'syncing'`. No change to `src/sync/` was
needed. The hold covers the resync; a run already in flight when it starts is not interrupted, and the first
`launch` run can happen on the cached data before the first resync (it is a read of consistent local state, not of
half-replaced state).

### Where it is mounted

`RemindersProvider` (`status.ts`, props `adapter`, `storage`, `userId`) sits inside `ThingsProvider` in both roots:
`SyncedApp` (the Tauri or IndexedDB `KeyValueStore` it already opened for the engine, and the signed-in user's id)
and `PersistedApp` (the store from `createStorage()` through `useRemindersStorage()`, and the **fixed user id
`'local'`**, since local mode has one user per device). It builds one bridge per (adapter, storage, user), feeds it
`useThings()`'s data and actions, forwards data changes (`dataChanged()`) and the engine's resync hold, and exposes
`useReminders()`: `{ ready, view, callbacks, linkedTaskIds, openReminder(taskId) }` (an inert, unsupported value
outside a provider, so Storybook and tests need no null check). The adapter is `TauriRemindersAdapter` when
`isTauri()` and `UnavailableRemindersAdapter` otherwise. `SettingsLive` adds the **Apple Reminders** section to the
Settings screen while `integration.appleReminders` is on; `panel/AppleRemindersLive.tsx` is the section fed by
`useReminders()`.

### Where the bridge interprets the spec

- **`origin` on `Link`.** `'toverse'` for a reminder the bridge created, `'reminders'` for an imported to-do, absent
  for first-sync twins and pre-R6 links. "Disconnect, remove what Toverse created" removes the active `toverse` ones.
- **`paused` in `BridgeSettings`** (optional): §10's shape has no pause, but a pause that a relaunch silently undoes
  would surprise.
- **Imports go through `addTask`/`addProject`** (new local store actions, DATA_MODEL §3.2), the only way to keep the
  reminder's creation date; the harness's `CREATE_TASK` + `UPDATE_TASK` pair can't.
- **Lists that fail to read** end the run with an `error` log line, rather than guessing at an empty snapshot.
- **Authorization is re-read on every run and on window focus**, besides the plugin's event, so "granted in System
  Settings" comes alive even if an event was missed.
- **Not built:** the bridge lock (§8.7). The `elsewhere` view is never produced and **Take over** does nothing.
- **Not verified here:** everything that needs EventKit. The real-Mac Siri → Inbox check is R8's.

## Mapping and reconcile (R4)

`mapping.ts` is the field-by-field translation of REMINDERS_SYNC §7; `reconcile.ts` is §8. Both are pure: `now` is
an argument, nothing touches the adapter, the store or a clock, and `reconcile` never mutates its input. A run is
`reconcile(input) → output`, and everything the bridge has to do follows from the output.

### Dates

`upcomingAt` and `deadline` are calendar days held as local-midnight `Date`s, a reminder's due date is calendar
components (`{ date: 'YYYY-MM-DD', time?: 'HH:MM' }`), and every comparison goes through `localDateString`, the
local calendar day, so nothing drifts across DST or a time zone. Toverse never invents a time of day; when only the
date changes, the reminder's own time is carried over (`dueFromTask(task, now, preserveTime)`).

The Toverse side of the due date is compared by _bucket_ (`sameSchedule`): every day up to today is "today", because a
`today` task's due date moves at midnight with nobody editing it and an overdue reminder is "today" in both apps
(§9.4). The Reminders side is compared exactly.

### Input

| Field               | Meaning                                                                                                                                                                                                           |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `data`              | The store's `ThingsData`                                                                                                                                                                                          |
| `snapshot`          | Reminders from **every** list (not just the paired ones), from one `fetch()`. Unpaired lists' reminders are ignored unless a link points at them, which is how a move to an unpaired list is told from a deletion |
| `lists`, `settings` | `adapter.lists()` and the bridge settings (pairings, `outbound`, `deleteBehavior`, `deadlineAlarmTime`)                                                                                                           |
| `links`, `shadow`   | The persisted link table and shadow                                                                                                                                                                               |
| `fetchSucceeded`    | `false` after a failed or partial fetch: a missing reminder is then never read as deleted, and nothing is created in Reminders                                                                                    |
| `dryRun`            | Only `preview` is filled in (the first-sync summary, §9.3); every other output is empty                                                                                                                           |

### Output and how the bridge applies it (§8.5)

1. **Adapter writes first.** `save(upserts)` as one batch (strip `taskId` before sending), then `remove(removals)`. An
   upsert without an `id` creates a reminder: build its `Link` from `save()`'s result at the same index (`taskId` is on
   the upsert, `externalId` may be `null` until iCloud catches up) and **persist the links before dispatching** the
   store ops. The shadow entry for such a task is already in `nextShadow`.
2. **Store ops, in the order given** (creates, then updates, schedules, marks and moves, then deletes; ops of one kind
   across tasks are batched). Each is an ordinary action: `updateTask` → `UPDATE_TASK`, and `markItemsAs`,
   `setItemsWhen`, `moveTasksToProject`/`moveTasksToInbox`, `deleteItems` as named. `createTask` carries the whole
   `Task` (id from `generateId`, `order` from `keyAfterLast`, `createdAt` from the reminder): since R6 it is dispatched
   as `addTask(task)` (`ADD_TASK`), which inserts the task as given. (`CREATE_TASK` stamps `new Date()` and
   `TaskPatch` has no `createdAt`, so only a dedicated action can keep the reminder's creation date.)
3. **Persist `nextLinks` (plus the links from step 1) and `nextShadow`**, and append `log` to the activity log.

If an adapter write fails partway, keep the old shadow entries of the records that failed (§6.1): the next run
retries because the shadow still shows the change as pending.

### The winner rule (R10, §8.3)

Per field, with `S` the shadow, `T` Toverse and `R` Reminders: neither changed → nothing; one changed → that side
wins; both changed to different values → **Toverse wins**, except completion, where **completed wins**. `when` and
`upcomingAt` are one field (the due date), `status` and `isCompleted` another, and the shadow is then set to the merged
value on both sides. The fields are `name`, `notes`, completion (with `canceledInToverse`), the due date and the list
(project or Inbox). The deadline alarm is Toverse → Reminders only and re-sent only when the deadline's date differs
from the shadow's (`previousDeadlineAlarmDate` is how the plugin finds its own alarm among the user's).

### Where the implementation interprets the spec

A reviewer should read these against REMINDERS_SYNC:

- **Outbound off keeps the shadow on Reminders' value.** §8.3 says a Toverse change is recorded in the shadow and not
  sent. Recorded, it would make the reminder's old value look like a Reminders-side change on the next run and revert
  the Toverse edit. Instead the shadow stays where Reminders is, the Toverse change keeps reading as pending, and it is
  sent when outbound is switched on (and wins any conflict, R10, then).
- **Snapshot over all lists** (§8.1 says the paired lists): needed to tell "moved to an unpaired list" (§7) from
  "deleted" (§8.4). With only the paired lists fetched, a reminder moved out would be read as deleted and its to-do
  trashed.
- **Retired links** carry an optional `retiredReason`: `unpaired` (the default: left the synced lists, re-link when it
  returns, never create a duplicate) or `deleted` (a restored task starts fresh, §8.4, and a reminder that was
  completed instead of removed is never re-imported). Retired links are matched by external id _or_ reminder id. A
  retired link whose reminder has vanished is dropped one run later.
- **Loose tasks.** A task in neither a project nor the Inbox is out of scope, except a task already linked into the
  Inbox pairing: scheduling an Inbox to-do clears `isInbox` (`setItemsWhen`), and that must flow back as a date (§9.2)
  rather than unlink it.
- **Schedule writes from Reminders** use `setItemsWhen` only for an active, non-Inbox to-do; otherwise an `updateTask`
  patch of `when`/`upcomingAt`, because `setItemsWhen` clears `isInbox` and reopens completed to-dos. A move into the
  Inbox is followed by a patch that restores the date, since `moveTasksToInbox` resets `when` to `anytime`.
- **First-sync twins and lost shadows.** With no shadow entry every difference is a conflict (Toverse wins, completed
  wins), softened so an empty notes field or an unscheduled side never blanks the other side's value. Twin matching
  applies whenever both sides have an unlinked item with the same trimmed, case-insensitive title in a pairing and
  their due dates don't disagree (one side undated is not a disagreement).
- **Completed reminders that disappear.** A completed reminder also drops out of `fetch()` after
  `completedWindowDays`. A missing reminder whose to-do is completed is therefore left alone (not trashed); a to-do
  reopened since is unlinked and gets a fresh reminder.
- **Outbound creates** only for active (`new`) to-dos, and never after a failed fetch. Completed and canceled to-dos
  are not exported to Reminders.
- **Trashed or purged to-dos** (`isDeleted`, or gone from the data) remove or complete the reminder only when outbound
  is on; with it off the link stays so it happens later. A purged to-do is treated like a trashed one.
- **A paired list or project that has vanished** is skipped for the run with one `error` log line; nothing is deleted
  and the settings are not touched (the bridge and the UI drop the pairing).
- **Imported completed reminders** become completed tasks with `processedAt` = the completion date.
- **`mirroredFieldsFromTask` takes `now`** (a `today` task's due date depends on it), which the spec's signature omits.
  The deadline alarm reaches the plugin as calendar components (`deadlineAlarmDate` + `deadlineAlarmTime`), not an
  instant: the Rust side builds the absolute date in the user's time zone, like `due`.
- **The deadline alarm time is not in the shadow**, so changing `deadlineAlarmTime` in Settings does not move alarms
  that were already written; only a deadline change re-sends one.

### Tests

`mapping.test.ts` covers every §7 row both ways, in several time zones (`vi.stubEnv('TZ', …)`; Node honors a runtime
change of `TZ`) and across DST transitions. `reconcile.test.ts` covers each §8.3 cell, creates both ways, twins, every
§8.4 case, the unpaired-list round trip, repeating reminders, outbound on and off, the deadline alarm, the dry run and
op ordering. `reconcile.property.test.ts` runs a seeded generator of edit sequences (both apps, settings, midnight)
through the fake adapter and the real reducer and checks, after every step, convergence and idempotence (a second run
is a no-op and the stored state is a fixed point), safety (no shared links, nothing hard-deleted, repeating reminders
untouched) and agreement of the linked pairs. `REMINDERS_PROPERTY_SEQUENCES=6000 npx vitest run --project unit
src/reminders` runs it longer.
