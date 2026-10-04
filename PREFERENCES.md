# User Preferences and Settings (P0)

> **Status: built** (2026-10-04). The design for roadmap Epic P, built by tasks P1–P5; see
> [ROADMAP.md → Epic P](ROADMAP.md#epic-p-user-preferences-and-settings-screen). It also sets the pattern
> later work reuses: Settings → Areas (AF5), the check-in preferences (O10), and every new synced collection
> that isn't a to-do, project or tag (Objectives, O7).

Preferences are per-user choices, such as which day the week starts on or what counts as urgent. They are
stored in PocketBase, follow the user to every device, and can be changed offline like any other edit.

## 1. Decisions

### 1.1 Owner decisions

Settled with the owner on 2026-10-04.

| #   | Topic                | Decision                                                                                                                                                                                                                                                                                                                                             |
| --- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PR1 | Storage              | **A `user_settings` collection**, one record per user, which only that user can read and update. The `users` auth collection stays untouched                                                                                                                                                                                                         |
| PR2 | Sync and offline     | **Through the outbox, like any other edit.** Settings are part of the synced data: a change applies at once, queues while offline, syncs later, and reaches other devices through realtime. This is the pattern for every later non-item collection ([§6](#6-pattern-adding-a-synced-collection))                                                    |
| PR3 | Urgency window       | **Today counts as day 1.** The options are _Due today_ (the default), _Within 2 days_ (due by the end of tomorrow), _Within 3 days_ and _Within 7 days_ (due by the end of the 7th day, counting today). Overdue items are always urgent                                                                                                             |
| PR4 | Export               | **Settings → Account offers Export** in every build: the same JSON file the dev menu's Export JSON downloads. The dev menu keeps its own copy                                                                                                                                                                                                        |
| PR5 | General section      | **General holds Week starts on**, always shown. No section exists only to hold a placeholder                                                                                                                                                                                                                                                         |
| PR6 | Section order        | **General, Areas, Ways of working, Account.** Areas (AF5) is core app, so it comes before the opt-in features; Account is always last                                                                                                                                                                                                                |
| PR7 | Week starts on       | **One preference, `weekStartsOn`, Monday by default.** It sets the first column of the date picker's calendar **and** the weekly check-in day: the check-in row appears on the first day of the user's week. It replaces the separate `checkInWeekday` that [AREAS_AND_OKRS §4.5](AREAS_AND_OKRS.md#45-weekly-check-in) first planned (AO19 updated) |
| PR8 | Feature settings     | **A feature's settings live inside its Ways of working card.** Matrix (`view.eisenhower`) and Objectives (`okr.objectives`) are opt-in flags, so they are already cards. The Matrix card shows its **Urgent means** picker below the switch while Matrix is on. There is no separate Matrix section                                                  |
| PR9 | Feature switched off | **Its settings are hidden, never cleared.** With Matrix off, the urgency picker is hidden; the stored value is kept and applies again if Matrix is switched back on                                                                                                                                                                                  |

### 1.2 Engineering decisions

Made by the planner (Opus) from the owner decisions above.

| #    | Topic                    | Decision                                                                                                                                                                                                                                                                                                                                                                                             |
| ---- | ------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| PE1  | Who creates the record   | **The server, never the client.** A Go hook creates a user's `user_settings` record when the user is created, with **`id` = the user's id**; a migration backfills one for every existing user. Clients may only update it. Two devices that change a preference offline before ever syncing can therefore never create two records: every client write is an update to the one known id             |
| PE2  | Empty means default      | **Every preference field is optional on the server, and empty means "use the default".** Defaults live in one client module (`src/models/preferences.ts`), not in the schema, so a never-touched preference follows any later change of default. Same idea as `importance`'s `""` ⇄ `null` ([DATA_MODEL §5.3](DATA_MODEL.md#53-field-mapping-record--client-type))                                   |
| PE3  | Value encoding           | **Select fields with named values**, not numbers, so `0` (a number field's empty value) can't be mistaken for Sunday. An unknown value from a newer server reads as the default                                                                                                                                                                                                                      |
| PE4  | Client shape             | **A singleton on `ThingsData`**: `settings: UserSettings`, always present, with `null` for each preference that is unset. It has no `id` on the client: the wire layer addresses the record by the signed-in user's id ([§5.3](#53-wire-and-the-singleton))                                                                                                                                          |
| PE5  | Conflicts                | **Per field, last write wins**, as for every other record ([DATA_MODEL §6](DATA_MODEL.md#6-sync-strategy)). An update sends only the changed fields, so two devices changing two different preferences offline both keep their change; the same preference changed on both ends with whichever write reaches the server last                                                                         |
| PE6  | Never deleted            | **No tombstone and no client delete.** The record lives as long as the user (`cascadeDelete` on `user`); deleting a user is a superuser action                                                                                                                                                                                                                                                       |
| PE7  | Local mode               | **Settings are saved in the W1 snapshot** (`VITE_SYNC=local`), so preferences work without a backend. Ways of working (and so the urgency picker, PR8) is unavailable in local mode, as today (F8): an accepted limitation of a development-only mode                                                                                                                                                |
| PE8  | Before the first resync  | **Defaults show until the server's record arrives.** A fresh device signs in online, so the first full resync brings the record within a second or two; a change made before it arrives is still an update to the known id and wins over the incoming copy through the overlay ([SYNC_DESIGN §9](SYNC_DESIGN.md#9-inbound-and-the-rebase-overlay))                                                   |
| PE9  | Engine change            | **A collection registry in `src/sync/`.** P3 replaces the engine's hard-coded `['tasks', 'projects', 'tags']` lists with one registry that every module (diff, mappers, overlay, resync, realtime, batch ordering, rate budget) iterates, and adds `user_settings` as its first singleton entry. O7 then adds its four collections as registry entries ([§6](#6-pattern-adding-a-synced-collection)) |
| PE10 | Not stored as preference | **Focus, collapse state, the List/Matrix toggle and the dev overrides stay per device**, never synced ([AREAS_AND_OKRS AO8/AE2](AREAS_AND_OKRS.md#22-engineering-decisions), [DATA_MODEL §4](DATA_MODEL.md#4-client-only-state-do-not-persist)). A preference is a choice the user expects on every device                                                                                           |

## 2. Preferences

| Preference             | Client type and default                                                                               | Server field (`user_settings`)                                                                | Where it's set                                | Added by |
| ---------------------- | ----------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------- | --------------------------------------------- | -------- |
| `weekStartsOn`         | `Weekday \| null`, `0` (Sunday) to `6` (Saturday); `null` → **Monday** (`1`)                          | select `sunday` … `saturday`, optional                                                        | General → **Week starts on**                  | P2, P3   |
| `urgencyWindow`        | `UrgencyWindow \| null`, `1 \| 2 \| 3 \| 7` days, today counting as day 1; `null` → **1** (Due today) | select `today`, `2days`, `3days`, `7days`, optional                                           | Ways of working → Matrix → **Urgent means**   | P2, P4   |
| `checkInDismissedWeek` | `Date \| null`, the first day of the week whose check-in was dismissed; `null` → not dismissed        | date, optional, day-only ([DATA_MODEL §5.4](DATA_MODEL.md#54-dates-and-time-zones), UTC noon) | Not a control: the check-in row's **Dismiss** | O10      |

- **Resolving.** `resolvePreferences(settings): Preferences` (in `src/models/preferences.ts`) turns the stored
  `UserSettings` into fully resolved values with the defaults applied. Every reader goes through it; nothing
  outside that module knows a default.
- **Urgency (PR3).** `isUrgent(item, now, window)`: an item is urgent when it has a deadline on or before the end
  of day `window` counting today as day 1, that is `deadline <= endOfDay(addDays(now, window - 1))`. Overdue
  items are always urgent. `window = 1` is today's rule, so nothing changes for a user who never sets it.
- **Week (PR7).** `startOfUserWeek(date, weekStartsOn)` is the one helper for "the start of this week"; the
  calendar grid (`Calendar`, through date-fns `startOfWeek`/`endOfWeek` with `weekStartsOn`) and the check-in row
  both use it.
- **Check-in (O10).** The row appears from the first day of the user's week (AO19 as amended by PR7). It counts
  as dismissed while `checkInDismissedWeek` falls inside the current week, judged with the current
  `weekStartsOn`. Using "falls inside" rather than "equals the start" means that changing `weekStartsOn`
  mid-week doesn't bring a dismissed row back. Dismissing writes the start of the current week. O10 adds the
  field (a new migration, typegen, a snapshot step) and no Settings control.
- **Adding a preference later:** a field in `UserSettings`, its default and resolver in
  `src/models/preferences.ts`, a Go migration adding the optional field, typegen, a snapshot migration step
  setting it to `null`, the mapper entry ([§5.2](#52-mapping)), and its control in the section that owns it.
  That's the data-model rule from the root [CLAUDE.md](CLAUDE.md), nothing more.

## 3. The Settings screen

F7 built the shell (`src/components/Settings/SettingsScreen.tsx`): a gear at the bottom of the sidebar opens it,
as a centered dialog on desktop and a full-height sheet on phones ([MOBILE_SPEC §4](MOBILE_SPEC.md)), with a
section list that appears once there's more than one section.

### 3.1 Sections

| Order | Section             | Contents                                                                                                                                                                                                                                                    | Shown                                        | Built by   |
| ----- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- | ---------- |
| 1     | **General**         | **Week starts on**: a select of the seven weekdays, Monday first in the list. A one-line hint: "Sets the first day of the calendar and of your weekly check-in."                                                                                            | Always                                       | P1, P3     |
| 2     | **Areas**           | List, rename, reorder, demote, and promote an existing tag ([AREAS_AND_OKRS §3.5](AREAS_AND_OKRS.md#35-creating-and-managing-areas))                                                                                                                        | Always, once AF5 lands (AO9: areas are core) | AF5        |
| 3     | **Ways of working** | One card per opt-in flag (F7/F8). A card may carry the feature's own settings below its switch, shown only while the feature is on (PR8, PR9). The **Matrix** card carries **Urgent means**: _Due today_, _Within 2 days_, _Within 3 days_, _Within 7 days_ | Always (unavailable in local mode, PE7)      | F7, P1, P4 |
| 4     | **Account**         | **Log out**, **Log out and erase** (with the existing unsent-changes warning, `EraseWarningDialog`), and **Export my data** (PR4).                                                                                                                          | Always; in local mode only Export shows      | P1, P5     |

- The screen opens on **General**. The section list keeps this order on desktop and phone.
- Section components are props-driven and presentational, as `WaysOfWorking` is: stories feed them sample
  values; `SettingsScreen`'s live wrapper feeds them `usePreferences()` and the sync actions.
- **Feature settings inside a card (PR8).** `WaysOfWorking` takes an optional render slot per flag key
  (`settings?: Partial<Record<FlagKey, ReactNode>>`), shown under that card's switch while its value is on.
  Objectives (O10 and later) uses the same slot for any Objectives preference; it needs none today, because
  the check-in day is Week starts on (PR7).
- **Offline.** Preferences work offline (PR2), so General's and the Matrix card's controls stay enabled when the
  flag switches are disabled ("Available when you're online", F8). Account's Log out works offline (it only
  drops the token, D8); Log out and erase warns about unsent changes as it does today.
- **Areas placement (AF5).** AF5 inserts its section as the second entry. It's a section of its own (not a Ways
  of working card) because areas are core app and always on (AO9).
- **Dev menu (P5).** Log out and Log out and erase move out of the dev menu into Account. The dev menu keeps
  Export JSON, the Sync panel, the Feature flags panel and, in local mode, Reset and Import.

### 3.2 Stories (P1)

`SettingsScreen` stories: Default (General open), each section open, Matrix card with the flag on (picker shown)
and off (hidden), Account in PocketBase mode and in local mode (Export only), Offline (flag switches disabled,
preference controls enabled), and a mobile variant of each. P1's mockup holds values in local state; P3 replaces
it with the store.

## 4. Schema (P2)

**`user_settings`** (base)

| Field           | PB type            | Options                                                                                                                                   |
| --------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `user`          | relation → `users` | required, maxSelect 1, cascadeDelete **true**                                                                                             |
| `weekStartsOn`  | select             | values `sunday`, `monday`, `tuesday`, `wednesday`, `thursday`, `friday`, `saturday`; maxSelect 1; **not required** (empty = default, PE2) |
| `urgencyWindow` | select             | values `today`, `2days`, `3days`, `7days`; maxSelect 1; not required                                                                      |

Added later by O10: `checkInDismissedWeek` (date, optional).

Index: `CREATE UNIQUE INDEX idx_user_settings_user ON user_settings (user)`.

**API rules**

| Rule        | `user_settings`                                                                                            |
| ----------- | ---------------------------------------------------------------------------------------------------------- |
| List / View | `@request.auth.id != "" && user = @request.auth.id`                                                        |
| Update      | `user = @request.auth.id && (@request.body.user:isset = false \|\| @request.body.user = @request.auth.id)` |
| Create      | `null` (the server creates it, PE1)                                                                        |
| Delete      | `null` (never deleted, PE6)                                                                                |

**Server-side creation (PE1).** A Go hook, registered by a function in a small `backend/hooks` package that
`main.go` (and the tests) call, runs after a `users` record is created and creates its `user_settings` record
with `id` = the user's id and every preference empty. A migration creates the same record for every existing
user (idempotent: skips a user who already has one). The seed command goes through the same hook.

**Rule tests (P2)**, in `backend/` alongside `api_rules_test.go`:

- Creating a user creates exactly one `user_settings` record whose `id` is the user's id, with empty preferences.
- A user lists and views only their own record; another user's is invisible (empty list, 404 view).
- A user updates their own preferences; updating another user's record is refused (404); re-pointing `user`
  is refused.
- Every client create and delete is refused, including a create for oneself.
- An invalid select value is refused (400).

Settings **are** part of `ThingsData` (PE4), so P2 also does the client half of the data-model rule: the
`UserSettings` type, `settings` on `ThingsData` and fixtures (all `null`), a snapshot migration step that adds
`settings` with every preference `null`, with a test, and DATA_MODEL §1 and §5.

## 5. Client and sync (P3)

### 5.1 Store

- **Action:** `setPreferences(patch: Partial<UserSettings>)`. One local action, one `onLocalChange`, one
  outbox unit, one record update with only the changed fields.
- **Hook:** `usePreferences()` returns the resolved `Preferences` plus `setPreferences`. Components that need a
  preference read it here (the calendar, the matrix, later the check-in row), never `data.settings` directly.
- **Remote:** `APPLY_REMOTE_UPSERT` with `collection: 'user_settings'` replaces `data.settings`; `REPLACE_ALL`
  carries `settings` like every other key. Both stay in `REMOTE_ACTION_TYPES`, so a remote change never echoes.
- **Diff:** `diffThingsData` compares `settings` field by field and emits
  `{ collection: 'user_settings', op: 'update', id: SETTINGS_ID, fields }`, where `SETTINGS_ID` is a fixed
  client-side placeholder. It never emits a create or a delete for `user_settings`.

### 5.2 Mapping

`toUserSettings(record)` and the `user_settings` branch of `toRecordFields` map
`weekStartsOn` (`0`–`6` ⇄ `sunday`…`saturday`, `null` ⇄ `""`) and `urgencyWindow`
(`1`/`2`/`3`/`7` ⇄ `today`/`2days`/`3days`/`7days`, `null` ⇄ `""`). An unknown server value reads as `null`
(PE3). Round-trip tests cover every value, `null`, and an unknown value.

### 5.3 Wire and the singleton

`toWireChanges` rewrites `SETTINGS_ID` to `ctx.userId` (the record's real id, PE1) and never adds `user` to the
fields. Everything downstream (outbox, coalescing, pending view, overlay, batch) then sees an ordinary update
to `user_settings/<userId>`, so the existing machinery applies unchanged:

- A queued change survives restarts and goes out with the next flush (SYNC_DESIGN §8).
- An inbound copy is rebased under pending fields (§9), so a slow echo never reverts a newer local choice.
- A 404 on update (the record is somehow missing) is a `permanent` error and is quarantined like any other (§11).

### 5.4 Engine

P3 introduces the collection registry (PE9, [§6](#6-pattern-adding-a-synced-collection)) and moves
`tasks`, `projects` and `tags` onto it without changing their behavior, then adds `user_settings`:

| Registry field   | `user_settings`                                                                                |
| ---------------- | ---------------------------------------------------------------------------------------------- |
| `shape`          | `'singleton'` (`ThingsData.settings`), versus `'records'` (an array by id)                     |
| `toClient`       | `toUserSettings`                                                                               |
| `toRecordFields` | the §5.2 mapping                                                                               |
| `tombstoneField` | `null` (never deleted, PE6)                                                                    |
| `createRank`     | none (never created by a client)                                                               |
| realtime, resync | subscribed and probed like the others; a full resync with no record keeps the local `settings` |

Rollback detection (§10.3) counts `user_settings` like any collection; a user always has exactly one record.

### 5.5 Tests

- Unit: diff (only changed fields; no create or delete), mapper round trips, wire id rewrite, overlay keeping a
  pending preference over a stale server copy, reducer `setPreferences`, `resolvePreferences` defaults, and
  `isUrgent` for each window at the day boundaries.
- Integration (`src/sync/test/`, two engines): change `weekStartsOn` on A and see it on B; change it on A
  offline, reconnect, and see it on B; change two different preferences on A and B while both are offline and
  keep both (PE5).

## 6. Pattern: adding a synced collection

The checklist for any new collection that syncs through the outbox (PR2), whether item-like (Objectives'
`cycles`, `objectives`, `key_results`, `check_ins`, task O7) or a singleton like `user_settings`. P3 builds the
registry; O7 follows this list.

1. **Schema.** A Go migration with the collection, a `user` relation (`cascadeDelete`), and rules that scope
   list, view and update to `user = @request.auth.id` and refuse re-pointing `user`. Deletable collections get a
   server-only tombstone field (`deletedAt`) and `deleteRule = null` ([SYNC_DESIGN §6](SYNC_DESIGN.md#6-tombstones-every-delete-is-soft)).
   Relations get ownership and tombstone checks in create and update, as `tasks` and `projects` have
   ([DATA_MODEL §5.2](DATA_MODEL.md#52-api-rules-per-user-isolation)). Client-created records use
   client-generated ids (`src/state/id.ts`); a singleton is server-created (PE1). Rule tests; `mise run typegen`.
2. **Client model.** The type in `src/models/types.ts`, a key on `ThingsData` (an array by id, or a singleton),
   fixtures, and a snapshot migration step in `src/persistence/` that adds the key empty, with a test.
3. **Field keys and diff.** The client field list in `src/state/fieldDiff.ts`, and a branch for the new key in
   `diffThingsData` (`src/state/diff.ts`): creates go out before the creates of anything that references the
   new collection, then updates, then deletes in the reverse order. The data side is written per key, not driven
   by the registry: `diffThingsData`, `buildReplaceAll` in `src/sync/overlay.ts` (including its rebuild of
   pending creates and `applyPendingToLocal`) and the reducer's remote actions each need a branch.
4. **Reducer.** Local actions; `APPLY_REMOTE_UPSERT`, `APPLY_REMOTE_DELETE` (with any cascade, as a deleted
   project cascades to its tasks) and `REPLACE_ALL` for the new key. Never let a remote action emit
   `onLocalChange`.
5. **Mappers.** `toClient` and the `toRecordFields` branch in `src/sync/mappers.ts`; `toRecordFields` throws on
   an unmapped key, so a new field can't silently fail to sync. Round-trip tests. Tombstone fields stay
   server-only.
6. **Registry entry** in `src/sync/collections.ts`: `name`, `shape`, `toClient`, `tombstoneField` (or `null`)
   and `createRank`, plus the name in `SYNCED_COLLECTIONS` and in `Collection` (`src/state/diff.ts`). Realtime,
   probe, full and delta resync, the rate budget, batch create and tombstone ordering, the outbox's tombstone
   detection and the overlay's record conversion pick it up from the registry. **`createRank` must put a
   collection after every collection it references**, and existing ranks move when a new collection is
   referenced by an old one: Objectives' `keyResultId` on tasks and projects means `cycles`, `objectives` and
   `key_results` rank before `projects` and `tasks` (for example tags 0, cycles 1, objectives 2, key_results 3,
   projects 4, tasks 5, check_ins 6). The sync panel's Recently deleted list and its Undo (D14) live outside the
   registry, in `src/sync/recentlyDeleted.ts`, and need their own branch for an undoable collection, as do its
   labels in `src/sync/panel/labels.ts`.
7. **Integration test** with two engines: create, edit and (if deletable) delete on one, see it on the other;
   offline edits queue and flush; Undo within 24 h for tombstoned collections.
8. **Docs.** DATA_MODEL §1 and §5, the Developer Guide's sync page, and the User Guide for anything visible.

## 7. Tasks

The task table lives in the roadmap: [Epic P](ROADMAP.md#epic-p-user-preferences-and-settings-screen).
Summary: P1 mockup (General, the Matrix card's picker, Account), P2 schema and client model, P3 store, registry
and sync, P4 the urgency window live in the matrix, P5 Account live and the dev menu trimmed. AF5 adds the
Areas section; O7 follows [§6](#6-pattern-adding-a-synced-collection); O10 adds `checkInDismissedWeek`.
