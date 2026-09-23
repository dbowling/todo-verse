# Data Model: things-react

This document describes the data the `things-react` components need. It is written as input for building the
backend in **PocketBase**. The source of truth in code is:

| File | Contents |
|---|---|
| `src/models/types.ts` | Entity types (`Task`, `Project`, `Tag`, `Subtask`, `ThingsData`, `View`) |
| `src/models/selectors.ts` | Derived values and per-view queries (computed, never stored) |
| `src/state/reducer.ts` | Every mutation and its side effects (business rules) |
| `src/state/actions.ts` | Public action API used by components (`useThings().actions`) |

Today all state is in memory. The components read one `ThingsData` object (`{ tasks, projects, tags }`) through
`useThings()`, and they never talk to a backend directly. So the backend only has to load `ThingsData` and
persist each mutation (see [Integration approach](#integration-approach)).

---

## 1. Entities

There are three persisted entities (**Task**, **Project**, **Tag**) plus one embedded value type (**Subtask**).
Tasks and projects share a common set of "item" fields.

```
Tag  ◄──many-to-many──  Task  ──many-to-one──►  Project
 ▲                        │                         │
 └────many-to-many────────┼─────────────────────────┘
                          └── embeds Subtask[] (ordered)
```

### 1.1 Shared item fields (Task and Project)

| Field | TS type | Required | Default | Meaning |
|---|---|---|---|---|
| `id` | `string` | yes | generated | Primary key |
| `name` | `string` | yes (may be `""`) | `""` | Title. New items start empty and the UI shows a placeholder |
| `notes` | `string` | yes (may be `""`) | `""` | Free-text notes (plain text, multi-line) |
| `order` | `number` (int) | yes | `0` | Manual sort position (see [Ordering](#33-ordering)) |
| `status` | `'new' \| 'completed' \| 'canceled'` | yes | `'new'` | Completion state |
| `when` | `'today' \| 'upcoming' \| 'anytime' \| 'someday'` | yes | `'anytime'` | Scheduling bucket |
| `isDeleted` | `boolean` | yes | `false` | Soft delete, meaning the item is in Trash |
| `deadline` | `Date \| null` | no | `null` | Due date (day precision) |
| `upcomingAt` | `Date \| null` | no | `null` | Scheduled start date. Only meaningful when `when === 'upcoming'` |
| `processedAt` | `Date \| null` | no | `null` | Set when `status` becomes `completed` or `canceled`. Drives Logbook grouping |
| `deletedAt` | `Date \| null` | no | `null` | Set when moved to Trash |
| `createdAt` | `Date` | yes | now | Creation timestamp |
| `tagIds` | `string[]` | yes | `[]` | Many-to-many to Tag. Order is insertion order |

### 1.2 Task (`kind: 'task'`)

Task has all the shared fields, plus:

| Field | TS type | Required | Default | Meaning |
|---|---|---|---|---|
| `projectId` | `string \| null` | no | `null` | Parent project (many-to-one) |
| `isInbox` | `boolean` | yes | `true` (see note) | The task is in the Inbox (not yet triaged) |
| `subtasks` | `Subtask[]` | yes | `[]` | Ordered checklist embedded in the task |

Note: `createTask()` sets `isInbox = true` only when the task is created from the Inbox view. Otherwise it is
`false`, with `when` seeded from the view (`today`, `someday`, or else `anytime`) and `projectId` seeded when
the task is created inside a project view.

### 1.3 Project (`kind: 'project'`)

Project has only the shared fields. A project's tasks are found by the reverse lookup `task.projectId === project.id`.

### 1.4 Tag

| Field | TS type | Required | Meaning |
|---|---|---|---|
| `id` | `string` | yes | Primary key |
| `name` | `string` | yes | Display name. Treat it as unique per user. `TagsField` autocompletes on it and creates tags by name |

### 1.5 Subtask (embedded, not its own entity)

| Field | TS type | Meaning |
|---|---|---|
| `id` | `string` | Client-generated stable key (used for React keys and drag-and-drop) |
| `name` | `string` | Text |
| `isCompleted` | `boolean` | Checked state |

Subtasks are always read and written **as a whole array** on the task: `SubtasksList` emits the full reordered or
edited array through `updateTask(id, { subtasks })`. Array order is display order. They have no timestamps,
tags, or relations. (The original Ember app stored them as a raw JSON attribute with no `id`. The React port
added `id`.)

### 1.6 `kind` discriminator

`kind: 'task' | 'project'` exists only on the client to discriminate the `Item` union. It is **not stored**:
derive it from which collection a record came from.

---

## 2. Derived values (never store these)

The client computes all of these in `src/models/selectors.ts`. Don't add them as columns, because they would go
stale.

| Value | Rule |
|---|---|
| `isProcessed` | `status` is `completed` or `canceled` |
| `isActive` | `!isProcessed && !isDeleted` |
| Project `isActive` | `!isProcessed && !isDeleted && when` is not `someday` or `upcoming` |
| Project `progress` (0–100) | processed ÷ total over the project's **non-deleted** tasks. 0 if there are none |
| Project active tasks | its tasks where `isActive` |
| Task `isProjectInactive` | the task has a project and that project is not `isActive` |
| `upcomingGroup` | `upcomingAt` formatted as a month name ("October", or "October, 2027" if not this year) |
| `logbookGroup` | `processedAt` as "Today", "Yesterday", or a month name like the above |
| Sidebar counters | Inbox count, and Today count over tasks plus projects |

### 2.1 View membership (what each screen queries)

| View | Tasks shown | Projects shown |
|---|---|---|
| **Inbox** | `isInbox && isActive` | — |
| **Today** | `when='today' && isActive && !isInbox && !isProjectInactive` | `when='today' && isActive` |
| **Upcoming** | `when='upcoming' && isActive && !isInbox && !isProjectInactive`, grouped by `upcomingGroup` | `when='upcoming' && !isProcessed && !isDeleted` |
| **Anytime** | `when in (anytime, today) && isActive && !isInbox && !isProjectInactive`. Tasks without a project are listed flat; tasks with one are grouped under their project | projects that are `isActive` and have at least one such task |
| **Someday** | `when='someday' && isActive && !isInbox && !isProjectInactive` | `when='someday' && !isProcessed && !isDeleted`, plus active projects grouping someday tasks |
| **Logbook** | `isProcessed && !isDeleted && project not deleted`, grouped by `logbookGroup` | `isProcessed && !isDeleted` |
| **Trash** | `isDeleted` | `isDeleted` |
| **Project** | the project's tasks split into anytime (`when in (anytime, today)`), upcoming, someday, and logbook (`isProcessed && !isDeleted`). The first three also require `isActive && !isInbox` | — |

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

| Action | Effect |
|---|---|
| `markItemsAs(ids, status, childrenStatus?)` | Sets `status`. If the new status isn't `new`, sets `processedAt = now` (it is kept, not cleared, when reverting to `new`) |
| — on a **task** set back to `new` | If its project is processed, the project's `status` becomes `new` |
| — on a **project** set to completed or canceled | Each of its **active** tasks is also marked `childrenStatus ?? status` (with `processedAt = now`) |
| `setItemsWhen(ids, when, date?)` | Sets `when` and `upcomingAt = date` (or `null`). Tasks also get `isInbox = false`. A deleted item is first restored, and a `completed` item is first set back to `new` |
| `setItemsDeadline(ids, date \| null)` | Sets `deadline` |
| **Upcoming → Today** (runs every 2 s on the client) | Any item with `when='upcoming'` whose `upcomingAt` date is today or earlier gets `when='today'` and `upcomingAt=null` (and tasks get `isInbox=false`) |

### 3.2 Moving and structure

| Action | Effect |
|---|---|
| `moveTasksToInbox(ids)` | `isInbox=true`, `when='anytime'`, `projectId=null` |
| `moveTasksToProject(ids, projectId)` | `projectId` is set and `isInbox=false`. When `projectId` isn't null, `order` = (max order of that project's tasks) + 1 |
| `createTask()` | New task with the defaults above and `order` = (max order over **all** tasks) + 1. If created in a processed project, the project goes back to `new` |
| `createProject()` | New project with defaults and `order` = (max project order) + 1 |

### 3.3 Ordering

`reorderItems(ids)` receives the **displayed list in its new order** and sets `order = index` for each id. A list can
mix tasks and projects (Today, Upcoming), so **tasks and projects share one ordering space** within a list.
`order` is a plain integer that is rewritten on each reorder. It isn't globally unique and is only compared within
one list.

The sidebar project list and the subtasks list are reordered the same way (subtasks through array order).

### 3.4 Deletion

| Action | Effect |
|---|---|
| `deleteItems(ids)` | Soft delete: `isDeleted=true`, `deletedAt=now` |
| `undeleteItems(ids)` | `isDeleted=false`. For tasks, the parent project is reopened if it was processed |
| `destroyDeletedItems()` ("Empty Trash") | Hard-deletes every item with `isDeleted=true`, **and every task whose project is being hard-deleted** |
| `deleteTag(id)` | Removes the tag and strips its id from every task's and project's `tagIds` |

### 3.5 Editing

| Action | Effect |
|---|---|
| `setItemName`, `setItemNotes` | Single-field update |
| `addItemTag`, `removeItemTag`, `setItemTags` | Change `tagIds` (no duplicates) |
| `createTag(name)` | Creates a tag and returns its id (called by `TagsField` when the typed name doesn't match an existing tag) |
| `setTagName(id, name)` | Rename |
| `updateTask(id, patch)` | Partial update of any `TaskPatch` field. `TaskForm` commits its whole draft this way when editing ends |
| `updateProject(id, patch)` | Partial update of any `ProjectPatch` field |

---

## 4. Client-only state (do not persist)

These are UI state held in `ThingsProvider`. They are listed so they don't get modeled as tables by mistake.

| State | Hook | Notes |
|---|---|---|
| Current view | `useThings().view` | `'inbox' \| 'today' \| 'upcoming' \| 'anytime' \| 'someday' \| 'logbook' \| 'trash' \| { project: id }`. Could become a URL route |
| Selected items | `useItemSelector()` | Array of ids |
| Task being edited | `useTaskEditor()` | A draft copy of a Task, written back through `updateTask` |
| Tags filter | `useTagsFilter()` | Selected tag ids plus a "No Tag" flag. Could optionally be saved as a user preference |
| Open modal | `useModal()` | — |
| Clock | `useClock()` | Refreshes every 30 s for relative dates |

---

## 5. PocketBase mapping (recommended)

### 5.1 Collections

Every data collection has a `user` relation for multi-user ownership. PocketBase adds `id`, `created`, and
`updated` automatically. Map `createdAt` ⇄ `created`.

#### `tags` (base)

| Field | PB type | Options |
|---|---|---|
| `name` | text | required, max ~100 |
| `user` | relation → `users` | required, maxSelect 1, cascadeDelete **true** |

Index: `CREATE UNIQUE INDEX idx_tags_user_name ON tags (user, name)`

#### `projects` (base)

| Field | PB type | Options |
|---|---|---|
| `name` | text | not required (empty allowed) |
| `notes` | text | not required. Use `editor` only if you want rich text; the UI is plain text |
| `order` | number | onlyInt, default 0 |
| `status` | select | values `new`, `completed`, `canceled`; maxSelect 1; required |
| `when` | select | values `today`, `upcoming`, `anytime`, `someday`; maxSelect 1; required |
| `isDeleted` | bool | |
| `deadline` | date | optional |
| `upcomingAt` | date | optional |
| `processedAt` | date | optional |
| `deletedAt` | date | optional |
| `tags` | relation → `tags` | multiple (maxSelect empty), cascadeDelete false |
| `user` | relation → `users` | required, maxSelect 1, cascadeDelete true |

#### `tasks` (base)

All the `projects` fields, plus:

| Field | PB type | Options |
|---|---|---|
| `project` | relation → `projects` | optional, maxSelect 1, **cascadeDelete true** (reproduces "Empty Trash" removing a deleted project's tasks) |
| `isInbox` | bool | |
| `subtasks` | json | array of `{ id, name, isCompleted }`. Default `[]` |

Suggested indexes: `(user, isDeleted)`, `(user, project)`, `(user, when)`.

Notes:
- **Bool fields:** in PocketBase a *required* bool rejects `false`, so leave the `isDeleted` and `isInbox` bool fields not required.
- **Tag deletion:** when a tag record is deleted, PocketBase removes its id from non-cascading multi-relation
  fields, which matches `deleteTag`.
- **Subtasks as JSON vs. a collection:** JSON is recommended because the UI always rewrites the whole array and
  subtasks have no relations. Use a separate `subtasks` collection only if you need to query subtasks or edit
  them concurrently.
- **`status` as select:** keeps the union type enforced server-side. The same applies to `when`.

### 5.2 API rules (per-user isolation)

For each of `tags`, `projects`, and `tasks`:

| Rule | Value |
|---|---|
| List / View | `@request.auth.id != "" && user = @request.auth.id` |
| Create | `@request.auth.id != "" && @request.body.user = @request.auth.id` |
| Update | `user = @request.auth.id && (@request.body.user:isset = false \|\| @request.body.user = @request.auth.id)` |
| Delete | `user = @request.auth.id` |

Hardening you can add to `tasks` Create/Update so records can't point at another user's data:
`(@request.body.project = "" || @request.body.project.user = @request.auth.id)` and
`(@request.body.tags:length = 0 || @request.body.tags.user = @request.auth.id)` (for multi-relations `=` requires
*every* tag to match, while `?=` would accept any one, which is too weak). Check these against your PocketBase
version's rule syntax.
`@request.body` is the PocketBase ≥ 0.23 syntax. Older versions use `@request.data`.

### 5.3 Field mapping (record ⇄ client type)

| Client (`types.ts`) | PocketBase record | Conversion |
|---|---|---|
| `id` | `id` | same |
| `kind` | — | from the collection name |
| `createdAt: Date` | `created` | `new Date(created)` |
| `projectId: string \| null` | `project: string` | `""` ⇄ `null` |
| `tagIds: string[]` | `tags: string[]` | same |
| `Date \| null` fields | date string | `""` ⇄ `null`; otherwise `new Date(value)` / `toISOString()` |
| `subtasks` | `subtasks` (json) | `null` ⇄ `[]` |
| everything else | same name | same |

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

- **Upcoming → Today:** the client already does this every 2 seconds. To keep data correct while no client is
  open, add a `pb_hooks` cron job (e.g. hourly) that sets `when='today', upcomingAt=''` on records where
  `when='upcoming' && upcomingAt <= end of today` (mind the time-zone convention above), and `isInbox=false` on tasks.
- **Cascading status rules** (§3.1) run on the client and write several records. To make them atomic, move them
  into a `pb_hooks` custom route or a record hook. Otherwise send the client's writes in a batch request
  (`pb.createBatch()`, PocketBase ≥ 0.23).

---

## 6. Integration approach

The simplest path that doesn't change any component:

1. **Load:** after auth, fetch `tags`, `projects`, and `tasks` for the user (`getFullList`), map them to `ThingsData`,
   and pass the result as `<ThingsProvider initialData={...}>`.
2. **Persist:** after each reducer action, diff the previous and next `ThingsData` by id. Then create, update, or
   delete the changed records (batched). Because the reducer is pure, this can be one wrapper around `dispatch` in
   `ThingsProvider`. Any id generated on the client should be a valid PocketBase id (15 characters, `[a-z0-9]`) so
   records can be created with the client's id and no id remapping is needed. Replace `src/state/id.ts` accordingly.
3. **Realtime (optional):** subscribe to the three collections and dispatch the incoming changes. This needs a
   `REPLACE_RECORD`/`REMOVE_RECORD` reducer action, which doesn't exist yet.

### 6.1 Example seed record (task)

```json
{
  "id": "k3h9x2m1p0q8r7s",
  "user": "u1abc2def3ghi4j",
  "name": "Submit tax documents",
  "notes": "Overdue: accountant is waiting on these.",
  "order": 1,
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

`src/fixtures/sampleData.ts` has a complete, realistic dataset that covers every view. Use it for seeding.
