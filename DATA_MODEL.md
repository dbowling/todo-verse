# Data Model: things-clone

This document describes the data the `things-clone` components need. It is written as input for building the
backend in **PocketBase**. The source of truth in code is:

| File                           | Contents                                                                                                     |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| `src/models/types.ts`          | Entity types (`Task`, `Project`, `Tag`, `Subtask`, `ThingsData`, `View`)                                     |
| `src/models/order.ts`          | Fractional-index ordering (`compareOrder`, `reorderKeys`, `keyAfterLast`)                                    |
| `src/models/selectors.ts`      | Derived values and per-view queries (computed, never stored)                                                 |
| `src/state/reducer.ts`         | Every mutation and its side effects (business rules)                                                         |
| `src/state/actions.ts`         | Public action API used by components (`useThings().actions`)                                                 |
| `src/state/diff.ts`            | `diffThingsData` — turns a state transition into the create/update/delete ops a backend adapter sends        |
| `src/state/fieldDiff.ts`       | Field-level diffing shared by `diffThingsData` and the task editor's `changes()`                             |
| `src/state/id.ts`              | `generateId` — PocketBase-compatible client-generated ids                                                    |
| `src/state/ThingsProvider.tsx` | The store, plus the sync hooks (`onLocalChange`, `useThings().sync`, `syncRef`) a backend adapter plugs into |

Today all state is in memory, and the store is designed for a **multi-device realtime backend** (PocketBase) even
though nothing here talks to a network yet: ordering is conflict-free (fractional indexing), ids are
client-generated in the backend's own format, edits are sent as field-level patches, and the store exposes hooks
for both outbound changes (`onLocalChange`) and inbound remote changes (`useThings().sync` / `syncRef`). The
components read one `ThingsData` object (`{ tasks, projects, tags }`) through `useThings()`, and they never talk
to a backend directly. So the backend only has to load `ThingsData` and persist each mutation (see
[Sync strategy](#6-sync-strategy)).

---

## 1. Entities

There are three persisted entities (**Task**, **Project**, **Tag**) plus one embedded value type (**Subtask**).
Tasks and projects share a common set of "item" fields. Alongside them sits one per-user singleton,
**UserSettings** ([§1.9](#19-usersettings)).

```
Tag  ◄──many-to-many──  Task  ──many-to-one──►  Project
 ▲                        │                         │
 └────many-to-many────────┼─────────────────────────┘
                          └── embeds Subtask[] (ordered)
```

### 1.1 Shared item fields (Task and Project)

| Field         | TS type                                                | Required          | Default     | Meaning                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------- | ------------------------------------------------------ | ----------------- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`          | `string`                                               | yes               | generated   | Primary key. 15 chars, `[a-z0-9]` — see [IDs](#18-ids)                                                                                                                                                                                                                                                                                                                                      |
| `name`        | `string`                                               | yes (may be `""`) | `""`        | Title. New items start empty and the UI shows a placeholder                                                                                                                                                                                                                                                                                                                                 |
| `notes`       | `string`                                               | yes (may be `""`) | `""`        | Free-text notes (plain text, multi-line)                                                                                                                                                                                                                                                                                                                                                    |
| `order`       | `string`                                               | yes               | generated   | Fractional-index sort key (see [Ordering](#33-ordering))                                                                                                                                                                                                                                                                                                                                    |
| `status`      | `'new' \| 'completed' \| 'canceled'`                   | yes               | `'new'`     | Completion state                                                                                                                                                                                                                                                                                                                                                                            |
| `when`        | `'today' \| 'upcoming' \| 'anytime' \| 'someday'`      | yes               | `'anytime'` | Scheduling bucket. **Stored** value — see [Derived values](#2-derived-values-never-store-these) for how "today" is actually determined                                                                                                                                                                                                                                                      |
| `isDeleted`   | `boolean`                                              | yes               | `false`     | Soft delete, meaning the item is in Trash. Kept alongside `deletedAt` — see [1.6](#16-isdeleted--deletedat)                                                                                                                                                                                                                                                                                 |
| `deadline`    | `Date \| null`                                         | no                | `null`      | Due date (day precision)                                                                                                                                                                                                                                                                                                                                                                    |
| `upcomingAt`  | `Date \| null`                                         | no                | `null`      | Scheduled start date. Only meaningful when `when === 'upcoming'`                                                                                                                                                                                                                                                                                                                            |
| `processedAt` | `Date \| null`                                         | no                | `null`      | Set when `status` becomes `completed` or `canceled`. Drives Logbook grouping                                                                                                                                                                                                                                                                                                                |
| `deletedAt`   | `Date \| null`                                         | no                | `null`      | Set when moved to Trash. Kept alongside `isDeleted` — see [1.6](#16-isdeleted--deletedat)                                                                                                                                                                                                                                                                                                   |
| `importance`  | `null \| 'notImportant' \| 'important' \| 'committed'` | no                | `null`      | E4 (VIEWS_SPEC.md §2.2): how much the item matters, for the Eisenhower matrix and commitments. **`null` means "undecided" on purpose** (EM3): it puts the item in the matrix's Unsorted tray, and every new item starts there; it is never the same as `notImportant`. `committed` counts as important (EM4) and requires a `deadline` (enforced by the `commit` action, not by the server) |
| `createdAt`   | `Date`                                                 | yes               | now         | Creation timestamp                                                                                                                                                                                                                                                                                                                                                                          |
| `tagIds`      | `string[]`                                             | yes               | `[]`        | Many-to-many to Tag. Order is insertion order                                                                                                                                                                                                                                                                                                                                               |

### 1.2 Task (`kind: 'task'`)

Task has all the shared fields, plus:

| Field       | TS type          | Required | Default           | Meaning                                    |
| ----------- | ---------------- | -------- | ----------------- | ------------------------------------------ |
| `projectId` | `string \| null` | no       | `null`            | Parent project (many-to-one)               |
| `isInbox`   | `boolean`        | yes      | `true` (see note) | The task is in the Inbox (not yet triaged) |
| `subtasks`  | `Subtask[]`      | yes      | `[]`              | Ordered checklist embedded in the task     |

Note: `createTask()` sets `isInbox = true` only when the task is created from the Inbox view. Otherwise it is
`false`, with `when` seeded from the view (`today`, `someday`, or else `anytime`) and `projectId` seeded when
the task is created inside a project view.

### 1.3 Project (`kind: 'project'`)

A project has the shared fields plus `areaOrder`. A project's tasks are found by the reverse lookup `task.projectId === project.id`.

| Field       | TS type                  | Required | Default | Meaning                                                                                                                                                                                                                                                                        |
| ----------- | ------------------------ | -------- | ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `areaOrder` | `Record<string, string>` | yes      | `{}`    | AF1 ([AREAS_AND_OKRS §3.6](AREAS_AND_OKRS.md#36-data-model)): the project's fractional position **within each area group**, keyed by area tag id. Entries outlive demoting the tag or removing it from the project, and are reused if it comes back. Tasks have no `areaOrder` |

### 1.4 Tag

| Field       | TS type          | Required | Meaning                                                                                                                                            |
| ----------- | ---------------- | -------- | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| `id`        | `string`         | yes      | Primary key                                                                                                                                        |
| `name`      | `string`         | yes      | Display name. Treat it as unique per user. `TagsField` autocompletes on it and creates tags by name                                                |
| `isArea`    | `boolean`        | yes      | AF1: the tag is an area ([AREAS_AND_OKRS §3](AREAS_AND_OKRS.md#3-areas-and-focus)). Default `false`. An area is still a tag in every other respect |
| `areaOrder` | `string \| null` | no       | AF1: fractional key for the area's position among areas in the sidebar. `null` when the tag is not an area. Compare with plain `<`/`>`             |

### 1.5 Subtask (embedded, not its own entity)

| Field         | TS type   | Meaning                                                             |
| ------------- | --------- | ------------------------------------------------------------------- |
| `id`          | `string`  | Client-generated stable key (used for React keys and drag-and-drop) |
| `name`        | `string`  | Text                                                                |
| `isCompleted` | `boolean` | Checked state                                                       |

Subtasks are always read and written **as a whole array** on the task: `SubtasksList` emits the full reordered or
edited array through `updateTask(id, { subtasks })`. Array order is display order. They have no timestamps,
tags, or relations. (The original Ember app stored them as a raw JSON attribute with no `id`. The React port
added `id`.)

### 1.6 `isDeleted` & `deletedAt`

`isDeleted` is the source of truth for whether an item is in Trash. `deletedAt` records when the item was last moved to Trash and persists as a "last deleted at" timestamp even when an item is restored — it is never cleared on `undeleteItems`. Therefore, a backend must store both fields and must not derive `isDeleted` from `deletedAt`; the client sends both.

### 1.7 `kind` discriminator

`kind: 'task' | 'project'` exists only on the client to discriminate the `Item` union. It is **not stored**:
derive it from which collection a record came from.

### 1.8 IDs

Ids are generated on the **client**, 15 characters from `[a-z0-9]` (`src/state/id.ts`), matching PocketBase's own
record id format. This means a client-created record can be sent to PocketBase with its client id as-is — no
server-side id generation and no client-side remapping after the create round-trips. Two devices creating
unrelated records concurrently get different random ids with overwhelming probability; nothing here reconciles
an id collision.

`src/fixtures/sampleData.ts` uses short, human-readable ids (`"tag-work"`, `"project-website-redesign"`, `"task-tax-documents"`, etc.) for readability
in tests and stories. These are **not** valid PocketBase ids and would need to be replaced with real
`generateId()`-shaped ids if the fixture is ever seeded into PocketBase directly.

---

### 1.9 UserSettings

The signed-in user's synced preferences ([PREFERENCES.md](PREFERENCES.md)). A **singleton**, not a collection:
`ThingsData.settings` is always present and has no `id` on the client (the wire layer addresses the record by the
signed-in user's id). It is not a task, project or tag, so it is not in the diagram above.

| Field           | TS type                                                              | Required       | Meaning                                                                                   |
| --------------- | -------------------------------------------------------------------- | -------------- | ----------------------------------------------------------------------------------------- |
| `weekStartsOn`  | `Weekday \| null` (`0` Sunday to `6` Saturday, like `Date.getDay()`) | yes (nullable) | First day of the week. `null` = unset, the default applies (Monday)                       |
| `urgencyWindow` | `UrgencyWindow \| null` (`1 \| 2 \| 3 \| 7` days, today is day 1)    | yes (nullable) | How many days ahead count as urgent. `null` = unset, the default applies (`1`, due today) |

`null` means "use the default" on purpose (PREFERENCES PE2): defaults live only in `src/models/preferences.ts`,
and every reader goes through `resolvePreferences`. A preference added later adds a field here, a default there,
a migration and a snapshot step, per [PREFERENCES §2](PREFERENCES.md#2-preferences).

## 2. Derived values (never store these)

The client computes all of these in `src/models/selectors.ts`. Don't add them as columns, because they would go
stale.

| Value                         | Rule                                                                                                                                                                                                                                                             |
| ----------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `isDue(item, now)`            | `when === 'upcoming' && upcomingAt !== null` and `upcomingAt` is today or earlier (`differenceInCalendarDays(upcomingAt, now) <= 0`), in the caller's local time zone                                                                                            |
| `isToday(item, now)`          | `when === 'today' \|\| isDue(item, now)` — **this is how an "upcoming" item becomes "today"**; see below                                                                                                                                                         |
| `isUpcoming(item, now)`       | `when === 'upcoming' && !isDue(item, now)`                                                                                                                                                                                                                       |
| `effectiveWhen(item, now)`    | `item.when`, except a due upcoming item reads as `'today'` (i.e. `isToday(item, now) ? 'today' : isUpcoming(item, now) ? 'upcoming' : item.when`)                                                                                                                |
| `isUrgent(item, now, window)` | `deadline !== null && deadline <= endOfDay(addDays(now, window - 1))` (E4, VIEWS_SPEC EM1/EM2; `window` is the user's `urgencyWindow` preference, today is day 1, PREFERENCES PR3). Overdue counts; no deadline does not. Drives the Eisenhower matrix's columns |
| `isProcessed`                 | `status` is `completed` or `canceled`                                                                                                                                                                                                                            |
| `isActive`                    | `!isProcessed && !isDeleted`                                                                                                                                                                                                                                     |
| Project `isActive`            | `!isProcessed && !isDeleted && when` is not `someday` or `upcoming` (uses `isUpcoming(item, now)`, so a due upcoming project counts as active)                                                                                                                   |
| Project `progress` (0–100)    | processed ÷ total over the project's **non-deleted** tasks. 0 if there are none                                                                                                                                                                                  |
| Project active tasks          | its tasks where `isActive`                                                                                                                                                                                                                                       |
| Task `isProjectInactive`      | the task has a project and that project is not `isActive`                                                                                                                                                                                                        |
| `upcomingGroup`               | `upcomingAt` formatted as a month name ("October", or "October, 2027" if not this year)                                                                                                                                                                          |
| `logbookGroup`                | `processedAt` as "Today", "Yesterday", or a month name like the above                                                                                                                                                                                            |
| Sidebar counters              | Inbox count, and Today count over tasks plus projects                                                                                                                                                                                                            |

**"Upcoming → Today" is computed, not stored.** An item scheduled for a date that has now arrived is _not_
rewritten in the database — its stored `when` stays `'upcoming'` forever (or until the user changes it). Every
place that needs to know whether an item is "today" calls `isDue`/`isToday`/`isUpcoming`/`effectiveWhen` with the
current time (`useThings().now`, refreshed every 30s on the client — see `useClock()`). There is no client timer
that mutates records and **no server job is needed** to keep this correct: any client with the current time
computes the same bucket a stored, eagerly-updated `when` would have shown. If a backend ever needs to know an
item's effective bucket server-side (e.g. to send a "today" push notification), compute it with the exact same
rule (`when === 'upcoming' && upcomingAt <= end of today` for the intended time zone) rather than reading a
precomputed column — see the time-zone note in [§5.4](#54-dates-and-time-zones), which applies here too, and use
the _user's_ time zone, not the server's.

### 2.1 View membership (what each screen queries)

All rules below use `isToday`/`isUpcoming` (i.e. they're evaluated against `now`, not the raw `when` field), so a
**due upcoming item shows in Today, not Upcoming**, without anything having rewritten its `when`.

| View         | Tasks shown                                                                                                                                                                                                      | Projects shown                                                                              |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| **Inbox**    | `isInbox && isActive`                                                                                                                                                                                            | —                                                                                           |
| **Today**    | `isToday(now) && isActive && !isInbox && !isProjectInactive`                                                                                                                                                     | `isToday(now) && isActive`                                                                  |
| **Upcoming** | `isUpcoming(now) && isActive && !isInbox && !isProjectInactive`, grouped by `upcomingGroup`                                                                                                                      | `isUpcoming(now) && !isProcessed && !isDeleted`                                             |
| **Anytime**  | `(when=anytime \|\| isToday(now)) && isActive && !isInbox && !isProjectInactive`. Tasks without a project are listed flat; tasks with one are grouped under their project                                        | projects that are `isActive` and have at least one such task                                |
| **Someday**  | `when='someday' && isActive && !isInbox && !isProjectInactive`                                                                                                                                                   | `when='someday' && !isProcessed && !isDeleted`, plus active projects grouping someday tasks |
| **Logbook**  | `isProcessed && !isDeleted && project not deleted`, grouped by `logbookGroup`                                                                                                                                    | `isProcessed && !isDeleted`                                                                 |
| **Trash**    | `isDeleted`                                                                                                                                                                                                      | `isDeleted`                                                                                 |
| **Project**  | the project's tasks split into anytime (`when=anytime \|\| isToday(now)`), upcoming (`isUpcoming(now)`), someday, and logbook (`isProcessed && !isDeleted`). The first three also require `isActive && !isInbox` | —                                                                                           |

**Order inside Today and a project (E5, EM5).** Both list **committed items first** (importance `committed` with
a deadline; with the `item.commitments` flag off nothing counts as committed), then everything else, each group
in `order` (§3.3). A committed item without a deadline (§1.1) sorts with the uncommitted. The sort is a display
rule: it never rewrites `order`.

Every list can also be narrowed by the **tags filter** (UI state): all tags, one or more selected tags, or "No Tag"
(items with an empty `tagIds`). The tag chips offered in a view are only the tags used by items visible in that view.

**Backend implication:** a user's whole dataset is small (hundreds to low thousands of rows). The simplest correct
approach is to **load all of the user's tasks, projects, and tags once** and let the existing selectors filter on the
client. Server-side filters are an optimization, not a requirement.

---

## 3. Business rules (mutations and their side effects)

These are implemented in `src/state/reducer.ts`. The backend must persist the resulting field changes. If the
backend exposes custom endpoints, it must reproduce these rules.

### 3.1 Status and scheduling

| Action                                                   | Effect                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `markItemsAs(ids, status, childrenStatus?)`              | Sets `status`. If the new status isn't `new`, sets `processedAt = now` (it is kept, not cleared, when reverting to `new`)                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| — on a **task** set back to `new`                        | If its project is processed, the project's `status` becomes `new`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| — on a **project** set to completed or canceled          | Each of its **active** tasks is also marked `childrenStatus ?? status` (with `processedAt = now`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `setItemsWhen(ids, when, date?)`                         | Sets `when`. `upcomingAt` is set to `date` for `'upcoming'`, cleared for `'today'`, and **kept** for `'anytime'`/`'someday'` (K11, KB12: cleared only by a move to somewhere _stricter_ than Upcoming — Today or Inbox — hidden but not lost otherwise, so rescheduling back into Upcoming can preselect it). Tasks also get `isInbox = false`. A deleted item is first restored, and a **processed** (`completed` **or** `canceled`) item is first set back to `new`, `processedAt` kept (K5, KB15: rescheduling reopens a canceled item too, not only a completed one) |
| `createArea(name)`                                       | AF1: creates one tag record with `isArea = true` and `areaOrder` after the last area. A tag with the same trimmed, case-insensitive name is promoted instead (server tag names are unique); returns the tag's id                                                                                                                                                                                                                                                                                                                                                         |
| `setTagIsArea(id, isArea)`                               | AF1. **Promote:** `isArea = true`, `areaOrder` after the last area, and every project carrying the tag that has no `areaOrder[id]` yet gets a key after the group's last, in the projects' current `order` (one update per changed project plus the tag). **Demote:** `isArea = false`, `areaOrder = null`; projects keep their entries                                                                                                                                                                                                                                  |
| `reorderAreas(ids)` / `reorderAreaProjects(areaId, ids)` | AF1: `reorderKeys` over the areas' `areaOrder`, or over one group's `areaOrder[areaId]`. One drag is one record update, and a project's other groups are untouched                                                                                                                                                                                                                                                                                                                                                                                                       |
| `setItemsDeadline(ids, date \| null)`                    | Sets `deadline`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| `setImportance(ids, importance)`                         | Sets `importance` on each item (E4). `null` is a value: it puts the item back to undecided (EM3), it does not mean "no change". The matrix's drops use this                                                                                                                                                                                                                                                                                                                                                                                                              |
| `setImportanceAndDeadline(changes)`                      | E6: what a **matrix drop** does, as one action (VIEWS_SPEC.md §2.4). `changes` is a list of `{ id, importance?, deadline? }`; each item gets its importance and/or its deadline set in the same step, so a drop that changes both syncs as **one record update** per item. An absent field is left alone; `null` is a value (undecided / no deadline). Unlike `commit` it does not refuse: the drop planner never clears the deadline of an item that stays committed. Unknown ids are skipped                                                                           |
| `commit(ids, deadline?)`                                 | Sets `importance = 'committed'` (E4, §2.5). **Refuses**, leaving the item exactly as it was, for any item without a `deadline` unless one is passed, which then fills in the missing deadline (an existing deadline is kept) in the same step: one record update. Nothing to commit returns the state unchanged                                                                                                                                                                                                                                                          |
| `uncommit(ids, { removeDeadline })`                      | For each **committed** item (E4, EM15): `importance = 'important'`, and `deadline = null` too when `removeDeadline`, in the same step. Items that are not committed are left alone                                                                                                                                                                                                                                                                                                                                                                                       |

**Upcoming → Today is not a mutation.** There used to be a client timer (`ADVANCE_DUE_UPCOMING_ITEMS`) that
rewrote `when`/`upcomingAt` once a scheduled item's date arrived; it has been removed. The bucket is now derived
at read time — see [§2, Derived values](#2-derived-values-never-store-these). No action in this table, and no
server job, ever changes `when` from `'upcoming'` to `'today'`.

### 3.2 Moving and structure

| Action                                            | Effect                                                                                                                                                                                                                                                                                                                                                                                                     |
| ------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `moveTasksToInbox(ids)`                           | `isInbox=true`, `when='anytime'`, `upcomingAt=null` (K11, KB12: stricter than Upcoming), `projectId=null`, and (K5, KB15) a processed task's `status` is set back to `new`, `processedAt` kept, same as `setItemsWhen`                                                                                                                                                                                     |
| `moveTasksToProject(ids, projectId)`              | `projectId` is set and `isInbox=false`. When `projectId` isn't null, `order` is set to a fresh key sorting after every existing task in that project (`keyAfterLast`)                                                                                                                                                                                                                                      |
| `createTask()`                                    | New task with the defaults above and `order` = a fresh key sorting after every existing task (`keyAfterLast`, over **all** tasks). If created in a processed project, the project goes back to `new`                                                                                                                                                                                                       |
| `createProject()`                                 | New project with defaults and `order` = a fresh key sorting after every existing project (`keyAfterLast`)                                                                                                                                                                                                                                                                                                  |
| `moveToColumn(ids, column, { date?, position? })` | K5 (VIEWS_SPEC.md §1.3, KB16): the board's positioned drop. Applies exactly the same effect `moveTasksToInbox`/`setItemsWhen`/`markItemsAs('completed')` would for `column` (KB6), **and** sets `order` between `position.beforeId`/`position.afterId`'s current keys (`keysBetween`, [§3.3](#33-ordering)) — one update per moved record. `column: 'done'` never touches `order` (Done isn't reorderable) |

### 3.3 Ordering

`order` is a **fractional-index string key** (the `fractional-indexing` npm package, `src/models/order.ts`), not a
number. Sort a list by comparing `order` with plain string comparison (`<`/`>`) — **never `localeCompare`**, which
doesn't agree with the key alphabet's byte order in every locale/ICU version. Ties (see below) are broken by `id`,
also with plain string comparison; `compareOrder(a, b)` implements exactly this and should be the only comparator
used, client or server.

A list can mix tasks and projects (Today, Upcoming), so **tasks and projects share one ordering space** within a
list — a fresh key is generated relative to whatever else is in that list regardless of kind.

`reorderItems(ids)` receives the **displayed list in its new order** and calls `reorderKeys` (LIS-based: it finds
the longest run of items whose current keys already sort correctly, leaves those keys untouched, and only
generates new keys for the items outside that run). A single drag (one item moved) therefore produces exactly one
changed key, not a full renumbering of the list — this is what makes reordering cheap to sync: the write is one
record, not N. New items get a key from `keyAfterLast`, which sorts after the current maximum in the relevant
list.

**Concurrent key collisions are expected and acceptable.** Two offline devices can independently generate the
same `order` key for two different items (e.g. both append to the end of a list while offline, or both split the
same gap). This is not treated as an error and there is no reconciliation step: `compareOrder`'s `id` tie-break
keeps the sort deterministic (both clients see the same order once they've synced the same records), even though
the two items happen to share a key. The list may look "wrong" relative to what either user intended, but it
converges and never crashes or loses data — the user can always drag to fix it, which generates fresh, distinct
keys.

**Group-restricted reorder (E5).** In Today and in a project's lists (§2.1), committed items form a group that
always sorts ahead of the rest, so a drag stays inside its group: dropping a committed item among uncommitted
ones, or the other way round, is refused (the row snaps back, nothing is written). Inside a group,
`reorderItems` receives **only that group's ids** in their new order, so the LIS step sees a list that is
already in key order except for the dragged item and still changes exactly one `order` key, however the two
groups' keys interleave. A drag never changes `importance` or `deadline`. To move an item across the line, commit
or uncommit it (§3.1).

**Per-area project order (AF1).** Inside an area group a project sorts by its own key `areaOrder[areaId]`, not
by `order` (projects in no area keep sorting by `order`). A project that gains an area tag gets a key after
the group's last; a drag inside one group writes only that key of that one project. Area tags themselves sort
by `Tag.areaOrder`. The rules, and the accepted limitation of storing the map as one field, are in
[AREAS_AND_OKRS §3.6](AREAS_AND_OKRS.md#36-data-model).

The sidebar project list and the subtasks list are reordered the same way (subtasks through array order, not
`order` keys — see [§1.5](#15-subtask-embedded-not-its-own-entity)).

### 3.4 Deletion

| Action                                  | Effect                                                                                                |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| `deleteItems(ids)`                      | Soft delete: `isDeleted=true`, `deletedAt=now`                                                        |
| `undeleteItems(ids)`                    | `isDeleted=false`. For tasks, the parent project is reopened if it was processed                      |
| `destroyDeletedItems()` ("Empty Trash") | Hard-deletes every item with `isDeleted=true`, **and every task whose project is being hard-deleted** |
| `deleteTag(id)`                         | Removes the tag and strips its id from every task's and project's `tagIds`                            |

After W2 the server never hard-deletes on a client's behalf: Empty Trash sends `purgedAt` (tasks, projects),
`deleteTag` sends tag `deletedAt`, as tombstone updates ([SYNC_DESIGN.md §6](SYNC_DESIGN.md#6-tombstones-every-delete-is-soft)).
Tombstones are server-only: the client types (`src/models/types.ts`), reducer and W1 snapshot don't change,
the `src/sync` mappers translate ([B5a](ROADMAP.md#track-b-pocketbase-backend--sync)). Recent deletes (24 h)
can be undone from the sync panel ([SYNC_DESIGN §6.1](SYNC_DESIGN.md#61-undoing-a-recent-delete), D14).

### 3.5 Editing

| Action                                       | Effect                                                                                                                                                                                                      |
| -------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `setItemName`, `setItemNotes`                | Single-field update                                                                                                                                                                                         |
| `addItemTag`, `removeItemTag`, `setItemTags` | Change `tagIds` (no duplicates)                                                                                                                                                                             |
| `createTag(name)`                            | Creates a tag and returns its id (called by `TagsField` when the typed name doesn't match an existing tag)                                                                                                  |
| `setTagName(id, name)`                       | Rename                                                                                                                                                                                                      |
| `updateTask(id, patch)`                      | Partial update of any `TaskPatch` field. The task editor (`useTaskEditor()`) commits an edit this way, but sends only the fields that actually changed — see [Field-level patches](#36-field-level-patches) |
| `updateProject(id, patch)`                   | Partial update of any `ProjectPatch` field                                                                                                                                                                  |

### 3.6 Field-level patches

`useTaskEditor().edit(task)` takes an immutable snapshot of the task when editing starts. While the user types,
`update(patch)` only touches the in-memory draft. When editing ends, the caller (`ItemsTask`'s `stopEditing`) calls
`changes()`, which deep-diffs the draft against the original snapshot (`diffChangedFields`, from
`src/state/fieldDiff.ts` — primitives by `===`, `Date`s by `getTime()`, `tagIds`/`subtasks` element-wise) and
returns only the fields that differ, then commits with `updateTask(id, changes())`.

This matters for multi-device sync: if the whole draft were written back unconditionally, an edit session left
open for a while would overwrite, with stale values, any field another device changed on the same task while this
device was mid-edit (e.g. device A reopens a task just to add a subtask; meanwhile device B marks it completed;
if A's `stopEditing` wrote the full draft, it would silently flip the task back to `status: 'new'`). Sending only
changed fields means each device only ever asserts the fields the user actually touched.

---

## 4. Client-only state (do not persist)

These are UI state held in `ThingsProvider`. They are listed so they don't get modeled as tables by mistake.

| State             | Hook                | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ----------------- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Current view      | `useThings().view`  | `'inbox' \| 'today' \| 'upcoming' \| 'anytime' \| 'someday' \| 'board' \| 'matrix' \| 'logbook' \| 'trash' \| { project: id } \| { area: id }`. `{ area: id }` (AF1) is an area's own view, flagged by `area.focus` until AF8; until AF4 builds it, it falls back to Today. `'board'` is the Kanban board (VIEWS_SPEC.md §1, K1); with `view.kanban` off it falls back to `'today'`. `'matrix'` is the Eisenhower matrix (VIEWS_SPEC.md §2.6, E2); with `view.eisenhower` off it falls back to `'today'` too. Could become a URL route |
| Selected items    | `useItemSelector()` | Array of ids                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| Task being edited | `useTaskEditor()`   | A draft copy of a Task, written back through `updateTask`                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| Tags filter       | `useTagsFilter()`   | Selected tag ids plus a "No Tag" flag. Could optionally be saved as a user preference                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Open modal        | `useModal()`        | —                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| Toast             | `useToast()`        | One transient notification at a time (e.g. a rejected drag-and-drop drop); a new one replaces the old                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| Clock             | `useClock()`        | Refreshes every 30 s for relative dates                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |

---

## 5. PocketBase mapping (recommended)

### 5.1 Collections

Every data collection has a `user` relation for multi-user ownership. PocketBase adds `id`, `created`, and
`updated` automatically. Map `createdAt` ⇄ `created`.

#### `user_settings` (base)

One record per user (P2, [PREFERENCES §4](PREFERENCES.md#4-schema-p2)). **The server creates it, never the
client**: a Go hook (`backend/hooks`) creates it when a user is created, with **`id` = the user's id**, and the
migration backfilled one for every user that already existed.

| Field           | PB type            | Options                                                                                                     |
| --------------- | ------------------ | ----------------------------------------------------------------------------------------------------------- |
| `user`          | relation → `users` | required, maxSelect 1, cascadeDelete **true**                                                               |
| `weekStartsOn`  | select             | `sunday`, `monday`, `tuesday`, `wednesday`, `thursday`, `friday`, `saturday`; maxSelect 1; **not required** |
| `urgencyWindow` | select             | `today`, `2days`, `3days`, `7days`; maxSelect 1; not required                                               |

Every preference is optional, and empty means "use the default" (PE2).

Index: `CREATE UNIQUE INDEX idx_user_settings_user ON user_settings (user)`.

#### `tags` (base)

| Field       | PB type            | Options                                                        |
| ----------- | ------------------ | -------------------------------------------------------------- |
| `name`      | text               | required, max 200                                              |
| `user`      | relation → `users` | required, maxSelect 1, cascadeDelete **true**                  |
| `deletedAt` | date               | optional; server-only tombstone (W2)                           |
| `isArea`    | bool               | AF1; **not required**, because a required bool rejects `false` |
| `areaOrder` | text               | AF1; optional, max 255; `""` when the tag is not an area       |

Index: `CREATE UNIQUE INDEX idx_tags_user_name ON tags (user, name COLLATE NOCASE) WHERE deletedAt = ''` —
case-insensitive, to match the client's `createTag` dedupe (which treats `"Work"` and `"work"` as the same tag
for one user). The partial index lets a deleted tag's name be reused.

#### `projects` (base)

| Field         | PB type            | Options                                                                                                                    |
| ------------- | ------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `name`        | text               | not required (empty allowed), max 1000                                                                                     |
| `notes`       | text               | not required, max 100000. Use `editor` only if you want rich text; the UI is plain text                                    |
| `order`       | text               | required, not unique (see below), max 255                                                                                  |
| `status`      | select             | values `new`, `completed`, `canceled`; maxSelect 1; required                                                               |
| `when`        | select             | values `today`, `upcoming`, `anytime`, `someday`; maxSelect 1; required                                                    |
| `isDeleted`   | bool               |                                                                                                                            |
| `deadline`    | date               | optional                                                                                                                   |
| `upcomingAt`  | date               | optional                                                                                                                   |
| `processedAt` | date               | optional                                                                                                                   |
| `deletedAt`   | date               | optional                                                                                                                   |
| `importance`  | select             | values `notImportant`, `important`, `committed`; maxSelect 1; **not required**: empty means undecided on purpose (EM3, E4) |
| `purgedAt`    | date               | optional; server-only tombstone set by Empty Trash (W2)                                                                    |
| `tags`        | relation → `tags`  | multiple (maxSelect empty), cascadeDelete false                                                                            |
| `user`        | relation → `users` | required, maxSelect 1, cascadeDelete true                                                                                  |

#### `tasks` (base)

All the `projects` fields (including `purgedAt`), plus:

| Field      | PB type               | Options                                                                                                             |
| ---------- | --------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `project`  | relation → `projects` | optional, maxSelect 1, **cascadeDelete true** (superuser deletes and future GC; clients can't hard-delete since W2) |
| `isInbox`  | bool                  |                                                                                                                     |
| `subtasks` | json                  | array of `{ id, name, isCompleted }`. Default `[]`                                                                  |

Suggested indexes: `(user, isDeleted)`, `(user, project)`, `(user, when)`.

Notes:

- **Bool fields:** in PocketBase a _required_ bool rejects `false`, so leave the `isDeleted` and `isInbox` bool fields not required.
- **Tag deletion:** clients don't delete tag records any more; `deleteTag` sets `deletedAt` and sends the items'
  `tags` updates stripping the id.
- **Subtasks as JSON vs. a collection:** JSON is recommended because the UI always rewrites the whole array and
  subtasks have no relations. Use a separate `subtasks` collection only if you need to query subtasks or edit
  them concurrently. This also means concurrent subtask edits from two devices are last-write-wins for the whole
  array — see [Conflict model](#conflict-model) in §6.
- **`status` as select:** keeps the union type enforced server-side. The same applies to `when`.
- **`order` as text, not number:** `order` is a fractional-index string key (see [§3.3](#33-ordering)), not a
  number — sorting happens client-side with plain string comparison, so there is no need for the field to be
  numeric or for a server-side sort to understand it. It's required (every record needs a key) but **not**
  unique: two devices can legitimately write the same key concurrently (see §3.3), so a unique index would reject
  valid writes. If you want an index for query performance, `(user, order)` is reasonable, but it doesn't have to
  (and shouldn't) be unique.

### 5.2 API rules (per-user isolation)

The migrations in `backend/migrations/` are the source of truth; this section mirrors them.

**User-owned collections** (`tags`, `projects`, `tasks`) enforce per-user isolation and relation-ownership
hardening (so a record can't reference another user's tags or projects). The `users` collection is locked down:
create and delete are superuser-only (no public signup), list/view/update are scoped to the authenticated user
(`id = @request.auth.id`), and OAuth2, OTP, and MFA are disabled.

| Collection      | Create                                                                                                                                                                                                                                                                                                                  | Update                                                                                                                                                                                                                                                                                                                                                                                                                                          | List / View                                         | Delete                      |
| --------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | --------------------------- |
| `tags`          | `@request.auth.id != "" && @request.body.user = @request.auth.id`                                                                                                                                                                                                                                                       | `user = @request.auth.id && (@request.body.user:isset = false \|\| @request.body.user = @request.auth.id)`                                                                                                                                                                                                                                                                                                                                      | `@request.auth.id != "" && user = @request.auth.id` | `null` (superuser only, W2) |
| `projects`      | `@request.auth.id != "" && @request.body.user = @request.auth.id && (@request.body.tags:length = 0 \|\| (@request.body.tags.user = @request.auth.id && @request.body.tags.deletedAt = ""))`                                                                                                                             | `user = @request.auth.id && (@request.body.user:isset = false \|\| @request.body.user = @request.auth.id) && (@request.body.tags:isset = false \|\| @request.body.tags:length = 0 \|\| (@request.body.tags.user = @request.auth.id && @request.body.tags.deletedAt = ""))`                                                                                                                                                                      | `@request.auth.id != "" && user = @request.auth.id` | `null` (superuser only, W2) |
| `tasks`         | `@request.auth.id != "" && @request.body.user = @request.auth.id && (@request.body.project = "" \|\| (@request.body.project.user = @request.auth.id && @request.body.project.purgedAt = "")) && (@request.body.tags:length = 0 \|\| (@request.body.tags.user = @request.auth.id && @request.body.tags.deletedAt = ""))` | `user = @request.auth.id && (@request.body.user:isset = false \|\| @request.body.user = @request.auth.id) && (@request.body.project:isset = false \|\| @request.body.project = "" \|\| (@request.body.project.user = @request.auth.id && @request.body.project.purgedAt = "")) && (@request.body.tags:isset = false \|\| @request.body.tags:length = 0 \|\| (@request.body.tags.user = @request.auth.id && @request.body.tags.deletedAt = ""))` | `@request.auth.id != "" && user = @request.auth.id` | `null` (superuser only, W2) |
| `users`         | `null` (superuser only)                                                                                                                                                                                                                                                                                                 | `id = @request.auth.id`                                                                                                                                                                                                                                                                                                                                                                                                                         | `id = @request.auth.id`                             | `null` (superuser only)     |
| `user_settings` | `null` (the server creates it, PE1)                                                                                                                                                                                                                                                                                     | `user = @request.auth.id && (@request.body.user:isset = false \|\| @request.body.user = @request.auth.id)`                                                                                                                                                                                                                                                                                                                                      | `@request.auth.id != "" && user = @request.auth.id` | `null` (never deleted, PE6) |

**`user_settings`** is the one user-owned collection clients can't create or delete: the server creates the
record when the user is created (with `id` = the user's id, so two offline devices can never create two), and
clients only update it. Re-pointing `user` at someone else is refused, an update of another user's record is a
404, an invalid select value a 400 ([PREFERENCES §4](PREFERENCES.md#4-schema-p2)).

Create/update refuse references to a purged project or deleted tag ([SYNC_DESIGN D15](SYNC_DESIGN.md#2-decisions));
denied creates return 400, denied updates 404, client deletes 403.

### 5.3 Field mapping (record ⇄ client type)

| Client (`types.ts`)                                                                     | PocketBase record                                | Conversion                                                                                                                                                               |
| --------------------------------------------------------------------------------------- | ------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `id`                                                                                    | `id`                                             | same                                                                                                                                                                     |
| `kind`                                                                                  | —                                                | from the collection name                                                                                                                                                 |
| `createdAt: Date`                                                                       | `created`                                        | `new Date(created)`                                                                                                                                                      |
| `projectId: string \| null`                                                             | `project: string`                                | `""` ⇄ `null`                                                                                                                                                            |
| `tagIds: string[]`                                                                      | `tags: string[]`                                 | same                                                                                                                                                                     |
| `Date \| null` fields                                                                   | date string                                      | `""` ⇄ `null`; otherwise `new Date(value)` / `toISOString()`                                                                                                             |
| `importance: Importance` (`null` \| `'notImportant'` \| `'important'` \| `'committed'`) | `importance` (select, optional, maxSelect 1)     | `""` ⇄ `null` (E4). **`null` is undecided on purpose** (EM3): never read `""` as `notImportant` or apply a default. An unknown value from a newer server reads as `null` |
| `settings.weekStartsOn: Weekday \| null` (`0` to `6`)                                   | `weekStartsOn` (select, optional)                | `0`–`6` ⇄ `sunday`…`saturday`; `null` ⇄ `""`; an unknown value reads as `null` (`src/sync/mappers.ts`, P3)                                                               |
| `settings.urgencyWindow: UrgencyWindow \| null` (`1 \| 2 \| 3 \| 7`)                    | `urgencyWindow` (select, optional)               | `1`/`2`/`3`/`7` ⇄ `today`/`2days`/`3days`/`7days`; `null` ⇄ `""`; an unknown value reads as `null` (`src/sync/mappers.ts`, P3)                                           |
| `Tag.isArea: boolean`                                                                   | `isArea` (bool, optional)                        | same; absent reads as `false` (AF1)                                                                                                                                      |
| `Tag.areaOrder: string \| null`                                                         | `areaOrder` (text, optional, max 255)            | `""` ⇄ `null` (AF1)                                                                                                                                                      |
| `Project.areaOrder: Record<string, string>`                                             | `areaOrder` (json)                               | `null`/absent/malformed ⇄ `{}`; only string values kept (AF1)                                                                                                            |
| `subtasks`                                                                              | `subtasks` (json)                                | `null` ⇄ `[]`                                                                                                                                                            |
| —                                                                                       | `purgedAt` (tasks, projects), `deletedAt` (tags) | server-only tombstone; a record with it set becomes `applyRemoteDelete`, never a client field ([SYNC_DESIGN §6](SYNC_DESIGN.md#6-tombstones-every-delete-is-soft))       |
| everything else                                                                         | same name                                        | same                                                                                                                                                                     |

```ts
// Sketch: record → Task
const toTask = (r: TaskRecord): Task => ({
  kind: 'task',
  id: r.id,
  name: r.name,
  notes: r.notes,
  order: r.order,
  status: r.status,
  when: r.when,
  isDeleted: r.isDeleted,
  isInbox: r.isInbox,
  deadline: toDate(r.deadline),
  upcomingAt: toDate(r.upcomingAt),
  processedAt: toDate(r.processedAt),
  deletedAt: toDate(r.deletedAt),
  createdAt: new Date(r.created),
  tagIds: r.tags ?? [],
  projectId: r.project || null,
  subtasks: r.subtasks ?? []
});
const toDate = (v: string) => (v ? new Date(v) : null);
```

### 5.4 Dates and time zones

`deadline` and `upcomingAt` are **calendar days**. The UI compares them with `differenceInCalendarDays` in local
time. PocketBase date fields are UTC timestamps, so a local-midnight date can show up as the previous day for
users east or west of UTC. Pick one convention and apply it in the mapper:

- **Recommended:** write `YYYY-MM-DD 12:00:00.000Z` (UTC noon) for day-only fields, and read back with the local
  calendar date of that value. Noon avoids off-by-one errors in every time zone.
- Alternatively, store day-only fields as `text` in `YYYY-MM-DD` format.
  `processedAt`, `deletedAt`, and `created` are real instants and need no special handling.

### 5.5 Server-side jobs (optional)

- **Upcoming → Today needs no server job.** This used to be a client-side mutation and the recommendation here
  was a `pb_hooks` cron job to keep it correct while no client was open. Neither exists anymore: the bucket is
  derived at read time (see [§2](#2-derived-values-never-store-these)) from data that's already correct
  (`when='upcoming'`, `upcomingAt` in the past), so there's nothing to "catch up." If a backend process ever needs
  the effective bucket (e.g. to decide whether to send a "today" push notification), compute it with the same
  rule client `isDue` uses, in the user's time zone — don't add a job that writes it back into `when`.
- **Cascading status rules** (§3.1) run on the client and write several records. To make them atomic, move them
  into a `pb_hooks` custom route or a record hook. Otherwise send the client's writes in a batch request
  (`pb.createBatch()`, PocketBase ≥ 0.23) — see [Outbound](#outbound) in §6, which is how the current code is
  designed to do this.

### 5.6 Feature flags (F1, F6)

Two more base collections, unrelated to the `ThingsData` entities above — see
[FEATURE_FLAGS.md §2](FEATURE_FLAGS.md#2-schema-f1) for the full design. They're **not** part of `ThingsData`,
the W1 snapshot, or the sync outbox: `feature_flags` stays read-only for every client either way, and
`user_feature_flags` opens up to its owner only for a flag's own override, and only when that flag is marked
`userOptIn` (F6, FF7) — so none of the client persistence/migration machinery in §6 applies to either.

#### `feature_flags` (base) — system-wide defaults

| Field         | PB type | Options                                                                             |
| ------------- | ------- | ----------------------------------------------------------------------------------- |
| `key`         | text    | required, max 100, pattern `^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)*$`              |
| `enabled`     | bool    | the system-wide default                                                             |
| `description` | text    | not required, max 1000; internal admin note                                         |
| `userOptIn`   | bool    | not required; whether users may switch it for themselves (F6, FF7)                  |
| `title`       | text    | not required, max 100; user-facing name, shown on Ways of working when opt-in       |
| `details`     | text    | not required, max 2000; user-facing paragraph, shown on Ways of working when opt-in |

Index: `CREATE UNIQUE INDEX idx_feature_flags_key ON feature_flags (key)`.

#### `user_feature_flags` (base) — per-user overrides

| Field     | PB type                    | Options                                   |
| --------- | -------------------------- | ----------------------------------------- |
| `user`    | relation → `users`         | required, maxSelect 1, cascadeDelete true |
| `flag`    | relation → `feature_flags` | required, maxSelect 1, cascadeDelete true |
| `enabled` | bool                       | the override for this user                |

Index: `CREATE UNIQUE INDEX idx_user_feature_flags_user_flag ON user_feature_flags (user, flag)`.

**API rules** (FF1 — admins always write via the Admin UI; `user_feature_flags` create/update/delete opens up
only for the owner's own override on an opt-in flag, F6):

| Collection           | List / View                                         | Create                                                                                                   | Update                                                                                                                                                                                                   | Delete                                             |
| -------------------- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `feature_flags`      | `@request.auth.id != ""`                            | `null` (superuser only)                                                                                  | `null` (superuser only)                                                                                                                                                                                  | `null` (superuser only)                            |
| `user_feature_flags` | `@request.auth.id != "" && user = @request.auth.id` | `@request.auth.id != "" && @request.body.user = @request.auth.id && @request.body.flag.userOptIn = true` | `user = @request.auth.id && flag.userOptIn = true && (@request.body.user:isset = false \|\| @request.body.user = @request.auth.id) && (@request.body.flag:isset = false \|\| @request.body.flag = flag)` | `user = @request.auth.id && flag.userOptIn = true` |

Seeded by `backend/migrations/1758700007_feature_flags.go`: `view.kanban` and `view.eisenhower`, both
`enabled = false`. `backend/migrations/1758700008_feature_flags_opt_in.go` (F6) adds `userOptIn`/`title`/
`details` and marks both flags opt-in with a title and details paragraph (FEATURE_FLAGS.md §6, "Ways of
working"). `backend/migrations/1758700010_commitments_flag.go` (E1) seeds `item.commitments` the same way
(off, opt-in, with title and details). `backend/migrations/1758700014_area_focus_flag.go` (AF1) seeds `area.focus`
off and **admin-only** (not `userOptIn`, no title or details), until the rollout task AF8 removes it.

---

## 6. Sync strategy

> **The adapter design is [`SYNC_DESIGN.md`](SYNC_DESIGN.md).** This section defines the store's sync contract
> (`onLocalChange`, `syncRef`, echo prevention), which stays authoritative. Where the adapter guidance below
> differs from SYNC_DESIGN.md (the write queue, permanent failures, which are quarantined rather than dropped,
> deletes, which become tombstones after W2, and the tag-merge flow), SYNC_DESIGN.md wins.

The store is already shaped for a multi-device realtime backend: ordering is conflict-free (§3.3), ids are
client-generated in PocketBase's own format (§1.8), edits are sent as field-level patches (§3.6), and
`ThingsProvider` exposes an explicit outbound/inbound adapter contract. Nothing in `things-clone` talks to a
network — an adapter (living outside this package, or as a thin wrapper around `ThingsProvider`) is responsible
for all of the wiring below. This section describes that contract exactly as implemented, not just a suggested
approach.

#### Initial load

After auth, fetch `tags`, `projects`, and `tasks` for the user (`getFullList`), map each record to the client
shape (§5.3), and either pass the result as `<ThingsProvider initialData={...}>` on first mount, or call
`useThings().sync.replaceAll(data)` (or the `syncRef` handle) later to force a full resync — see
[Reconnect](#reconnect).

#### Outbound

`ThingsProvider`'s `onLocalChange` prop fires once per **local** action that produced at least one change (never
for an action applied through `sync`/`syncRef` — see [Echo prevention](#echo-prevention)):

```ts
onLocalChange?(event: {
  action: Action;        // the reducer action that ran (for logging/debugging)
  changes: Change[];     // field-level create/update/delete ops, see below
  prev: ThingsData;
  next: ThingsData;
}): void;
```

`changes` comes from `diffThingsData(prev, next)` (`src/state/diff.ts`): the minimal set of
`{ collection, op: 'create' | 'update' | 'delete', id, fields? }` entries needed to bring the backend from `prev`
to `next`. `fields` holds every field for a `create`, only the changed fields for an `update` (deep-compared,
`Date`s by `getTime()`, arrays element-wise — the same comparison `useTaskEditor().changes()` uses), and is
omitted for a `delete`. The ordering of `changes` is dependency-safe to apply in sequence: tag creates, then
project creates, then task creates (so relations resolve), then every update, then task deletes, project deletes,
tag deletes (reverse order, safe even though cascade deletes on the backend may already have removed some rows).
After W2, every delete becomes a tombstone update ([SYNC_DESIGN §6](SYNC_DESIGN.md#6-tombstones-every-delete-is-soft)).

The adapter should send each `onLocalChange` event's `changes` array as **one atomic PocketBase batch request**
(`pb.createBatch()`) rather than one request per change. This matters because several reducer actions are
cascades that touch multiple records in one local action — completing a project also completes its active tasks,
reopening a task can reopen its project, "Empty Trash" can delete many tasks and projects at once — and a
non-atomic sequence of individual writes could leave the backend in a state no client ever actually had if the
adapter crashes or loses connectivity partway through. Note that PocketBase's transactional batch support must be
explicitly enabled in the PocketBase app settings (Batch API), and it has size/request-count limits (see the
PocketBase docs for the version you deploy) — split unusually large batches (e.g. "Empty Trash" on a huge trash)
if you hit them.

Field mapping when building each request (see also [§5.3](#53-field-mapping-record--client-type)):
`projectId` → `project`, `tagIds` → `tags`, a `Date | null` field → `""` or an ISO string, `createdAt` → `created`
(only relevant on create — PocketBase manages `created` itself, so you likely don't send it at all), and drop
`kind` (implicit in which collection you're writing to).

#### Write queue

The UI is optimistic — `onLocalChange` fires after the local state has already committed and re-rendered, so
there's nothing to "wait for" before showing the change. The adapter should persist the outbound queue itself
(e.g. an IndexedDB-backed list of not-yet-confirmed batches) and retry with backoff while offline or while writes
are failing, so a change survives a page reload before it reaches the server. On a **permanent** failure (not a
transient network error — e.g. a validation or permission rejection that will never succeed as-is), the safest
recovery is to refetch the user's data and call `replaceAll`, discarding the queued write, rather than retrying
something that can't succeed. (Superseded: SYNC_DESIGN.md D3 quarantines the write and surfaces it in the sync
panel instead.)

#### Inbound

Subscribe to the `tasks`, `projects`, and `tags` collections (`pb.collection('tasks').subscribe('*', ...)`, one
subscription per collection, or a single `'*'` topic if you prefer). For each event, map the record to the client
shape (§5.3) and call:

- `useThings().sync.applyRemoteUpsert({ collection, record })` for a `create`/`update` PocketBase event
  (upserts are idempotent by id — safe to call for a record the client already has, including one whose write it
  just sent itself).
- `useThings().sync.applyRemoteDelete(collection, id)` for a `delete` event. This cascades exactly like the local
  delete paths: deleting a project also removes its tasks from the client's data, and deleting a tag strips it
  from every `tagIds`.

Non-React adapter code (a subscription callback that isn't inside a component) can use the `syncRef` prop instead
of `useThings().sync` — both point at the same `ThingsSync` object:

```tsx
const syncRef = useRef<ThingsSync>(null);
<ThingsProvider syncRef={syncRef} onLocalChange={handleLocalChange}>
  ...
</ThingsProvider>;
// elsewhere, outside React:
syncRef.current?.applyRemoteUpsert({ collection: 'tasks', record });
```

#### Echo prevention

`applyRemoteUpsert`, `applyRemoteDelete`, `replaceAll`, and `mergeTag` all dispatch reducer actions in
`REMOTE_ACTION_TYPES` (`src/state/reducer.ts`). `ThingsProvider`'s dispatch wrapper only computes and queues an
`onLocalChange` diff for actions **outside** that set, so applying a remote change never re-triggers
`onLocalChange` and re-sends the same change back out. You don't need to track "is this my own write" on the
adapter side to avoid an echo loop — the store already guarantees it. (You may still choose to skip processing an
inbound event you recognize as your own outbound write, as a pure optimization; it isn't required for
correctness, since `applyRemoteUpsert` is idempotent.)

#### Reconnect

PocketBase's realtime subscriptions do not replay events that occurred while disconnected. On detecting a
reconnect after a disconnect (PocketBase's SDK exposes connect/disconnect events on the SSE client, referred to
here as `PB_CONNECT`/`PB_DISCONNECT`), refetch the user's full `tasks`/`projects`/`tags` and call
`sync.replaceAll(data)` to resync, then re-send any writes still sitting in the outbound queue (§ Write queue) —
they were made against possibly-stale data, but since each is a field-level patch (§3.6) rather than a full
record replace, replaying them after `replaceAll` is safe in the same way any two devices' concurrent field edits
are safe (see [Conflict model](#conflict-model) below).

#### Conflict model

There is no operational-transform or CRDT merge here: it's **last write wins, per field**. A PocketBase record
update only touches the fields present in the request body, so two devices editing different fields of the same
record concurrently both succeed and neither clobbers the other (this is the whole point of §3.6's field-level
patches). Two devices editing the _same_ field concurrently: whichever write reaches PocketBase second wins: no
error, no merge, silently. This is judged acceptable for a single-user, multi-device app where true simultaneous
edits to the same field are rare.

**Subtasks are an explicit exception**, and a deliberate choice, not an oversight: `subtasks` is stored as one
JSON field and always read/written as a whole array (§1.5), so two devices editing the same task's checklist
concurrently — even different subtasks within it — produce last-write-wins for the **entire array**, not a
per-subtask merge. For one user working across their own devices this is an acceptable tradeoff for the
simplicity of not needing a separate collection. If this app ever needs to support collaborative editing of the
same task's subtasks by different people at the same time, move `subtasks` into its own PocketBase collection
(with its own `order` fractional-index key) so subtask edits become per-record field patches like everything
else.

**Tag name conflicts** are the one case the client can't resolve with plain last-write-wins, because they involve
a _uniqueness_ constraint, not just a field value: the `(user, name)` unique index (§5.1) means that if two
devices independently create a tag with the same (trimmed, case-insensitive) name while offline, only the first
create to reach PocketBase succeeds — the second gets a unique-constraint error back. When the adapter sees that
error on a tag create, it should fetch the existing tag with that name and call
`sync.mergeTag(localId, existingId)`, where `localId` is the id the second device generated and `existingId` is
the tag that already exists on the server. `mergeTag` is itself a `REMOTE_ACTION_TYPES` action (like
`applyRemoteUpsert`/`replaceAll`), so **it does not trigger `onLocalChange`** — the adapter is responsible for
separately sending the resulting `tagIds` updates (every task/project that referenced `localId` now needs its
`tagIds` sent to the backend with `existingId` in place of `localId`) itself, e.g. by diffing before/after
`tagIds` for the affected records and writing them directly, since there's no local-change event to piggyback on.
This is distinct from `createTag(name)`'s existing **local** dedupe: if the _same_ device already has a tag with
that trimmed/case-insensitive name in its local `ThingsData`, `createTag` returns the existing tag's id directly
and never dispatches a `CREATE_TAG` action at all — the unique-index conflict above only arises across devices
that haven't seen each other's tags yet.

#### Editing during remote updates

If the task currently open in the task editor (`useTaskEditor()`) is updated by a remote upsert while being
edited, the open draft is left alone — the remote fields land in `data.tasks`, but the editor keeps showing (and
will still commit, via `changes()`) whatever the user was mid-editing. This is consistent with §3.6's
field-level-patch design: the eventual commit only sends the fields the user touched, so it won't stomp on the
fields the remote update just changed. If the task currently being edited is remotely **deleted**, the draft is
cleared automatically (`ThingsProvider` watches for the edited task disappearing from `data.tasks` and calls the
editor's `clear()`), so `stopEditing` can't resurrect a task that no longer exists.

#### Adapter sketch

This is a **sketch**, not tested or complete (error handling, the write queue, and the tag-merge flow are
abbreviated) — it's meant to show the shape of the three pieces above using the PocketBase JS SDK.

```ts
import PocketBase from 'pocketbase';
import type { ThingsSync, Change } from 'things-clone';

const pb = new PocketBase('https://your-pb-host');

// --- Outbound -----------------------------------------------------------
async function sendChanges(changes: Change[]) {
  const batch = pb.createBatch();
  for (const change of changes) {
    const body = change.fields ? toRecordFields(change.collection, change.fields) : undefined;
    if (change.op === 'create')
      batch.collection(change.collection).create({ id: change.id, ...body });
    if (change.op === 'update') batch.collection(change.collection).update(change.id, body);
    // After W2: change.op === 'delete' never occurs; deletes are tombstone updates sent as 'update'
    if (change.op === 'delete') batch.collection(change.collection).delete(change.id);
  }
  await batch.send(); // one transactional request
}

// onLocalChange={(event) => enqueue(event.changes)}  — enqueue persists + retries with backoff

// --- Inbound --------------------------------------------------------------
function subscribeAll(sync: ThingsSync) {
  for (const collection of ['tasks', 'projects', 'tags'] as const) {
    pb.collection(collection).subscribe('*', ({ action, record }) => {
      if (action === 'delete') {
        sync.applyRemoteDelete(collection, record.id);
      } else {
        sync.applyRemoteUpsert({ collection, record: toClientRecord(collection, record) } as any);
      }
    });
  }
}

// --- Reconnect --------------------------------------------------------------
pb.realtime.onDisconnect = () => {
  /* mark offline, keep queueing */
};
pb.realtime.onConnect = async () => {
  const data = await fetchFullThingsData(pb); // getFullList on all 3 collections, mapped
  sync.replaceAll(data);
  await flushQueue(); // re-send anything still pending
};
```

#### Inspecting emitted changes

The `App/ThingsApp → SyncLog` Storybook story (`src/components/ThingsApp/ThingsApp.SyncLog.stories.tsx`) wraps
the real app in a `<ThingsProvider onLocalChange={...}>` and renders every emitted `LocalChangeEvent` (action
type + `diffThingsData` output) in a live side panel. Use it to sanity-check exactly what an adapter would be
asked to persist for a given interaction — edit a task, drag to reorder, complete a project, create a duplicate
tag name, empty the trash — before wiring up a real backend.

#### Browser persistence (roadmap W1, local-only)

`src/persistence/` is a **local-only stand-in** for the adapter above, used while the browser build is the main
way to iterate on UI and schema (see ROADMAP.md, Track W) and Track B's PocketBase sync is deferred. It plugs
into the exact same seams described in this section — `onLocalChange` for outbound, `initialData` /
`syncRef.replaceAll` for inbound — so switching to a real PocketBase adapter later needs no changes to
`ThingsProvider` or the reducer, only a different thing plugged into those seams.

It saves the whole `ThingsData` (not a diff) to `localStorage` as one JSON `Snapshot` — `{ schemaVersion, savedAt,
data }` — under the key `toverse.snapshot`, debounced (~250ms) and flushed on `pagehide`/`visibilitychange` so the
last edit isn't lost. `Snapshot.schemaVersion` is a **client** version, separate from any PocketBase migration
version; it exists so a snapshot saved by an older build of this app can be upgraded on load instead of crashing
or being silently discarded. Per CLAUDE.md ("Data-model changes"), any change to `src/models/types.ts` that
changes what a saved snapshot looks like must bump `CURRENT_SCHEMA_VERSION` (`src/persistence/migrations.ts`) and
add a migration step alongside the PocketBase migration and this doc's own update, in the same commit. Version 2 (E4) adds `importance: null` to every saved task and project. Version 4 (AF1) adds `isArea: false` and `areaOrder: null` to every saved tag and `areaOrder: {}` to every saved project.

A dev-only corner menu (`import.meta.env.DEV`, never shown in a production build or in Storybook) offers
**Reset to sample data** and **Export/Import JSON**, the last two using the same `Snapshot` shape, so a file
exported from one build can be imported into another (subject to the same schema-version check as the normal
load path). See `src/persistence/DevMenu.tsx`.

### 6.1 Example seed record (task)

```json
{
  "id": "k3h9x2m1p0q8r7s",
  "user": "u1abc2def3ghi4j",
  "name": "Submit tax documents",
  "notes": "Overdue: accountant is waiting on these.",
  "order": "a1",
  "status": "new",
  "when": "today",
  "isDeleted": false,
  "isInbox": false,
  "deadline": "2026-09-19 12:00:00.000Z",
  "upcomingAt": "",
  "processedAt": "",
  "deletedAt": "",
  "project": "",
  "tags": ["t0urgent0000001", "t0errands000002"],
  "subtasks": [
    { "id": "s1", "name": "Find W-2", "isCompleted": true },
    { "id": "s2", "name": "Email accountant", "isCompleted": false }
  ]
}
```

`src/fixtures/sampleData.ts` has a complete, realistic dataset that covers every view; its ids are human-readable
slugs (`"task-tax-documents"`, `"tag-urgent"`) rather than PocketBase-shaped ids, so replace them with
`generateId()`-shaped ids if you seed this fixture directly into PocketBase (see [§1.8](#18-ids)).
