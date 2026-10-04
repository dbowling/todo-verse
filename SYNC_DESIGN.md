# Sync Engine Design (B4)

> **Status: designed** (2026-09-25). This is the design and test plan for roadmap task **B4**. It is implemented
> in **W2** (tombstones), **B5** (the adapter) and **B7** (the sync panel); see [§16](#16-implementation-tasks).
> The store contract it builds on is [DATA_MODEL.md §6](DATA_MODEL.md#6-sync-strategy); where the two disagree
> about adapter behavior (write queue, permanent failures, deletes, the tag-merge flow), **this file wins**.
> For a shorter, task-oriented tour, see [`src/sync/README.md`](src/sync/README.md).

## Contents

1. [Goal](#1-goal)
2. [Decisions](#2-decisions)
3. [Constraints](#3-constraints)
4. [Architecture](#4-architecture)
5. [Modes and sample data](#5-modes-and-sample-data)
6. [Tombstones: every delete is soft](#6-tombstones-every-delete-is-soft)
7. [Persisted state](#7-persisted-state)
8. [Outbound: outbox, coalescing, flush](#8-outbound-outbox-coalescing-flush)
9. [Inbound and the rebase overlay](#9-inbound-and-the-rebase-overlay)
10. [Resync and rollback detection](#10-resync-and-rollback-detection)
11. [Errors and retry](#11-errors-and-retry)
12. [Duplicate tag names](#12-duplicate-tag-names)
13. [Auth lifecycle](#13-auth-lifecycle)
14. [Engine state machine and status](#14-engine-state-machine-and-status)
15. [Module layout and interfaces](#15-module-layout-and-interfaces)
16. [Implementation tasks](#16-implementation-tasks)
17. [Test plan](#17-test-plan)

---

## 1. Goal

Keep the in-memory store (`ThingsProvider`) and PocketBase in agreement across a user's devices (Mac app, iPhone
app, browser):

- **without losing an edit** (nothing is dropped silently: a write is either confirmed, still queued, or
  quarantined where you can see it)
- **while offline for hours** (the app opens from its local cache and keeps queueing)
- **with changes appearing on other devices within a second or two** when online

## 2. Decisions

Settled with the owner on 2026-09-25, plus the engineering decisions this design makes.

| #   | Topic                      | Decision                                                                                                                                                                                                                                                                     |
| --- | -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| D1  | Role of local data         | **Offline cache.** PocketBase is the source of truth. The device keeps a cache of the last known data plus an outbox of unconfirmed writes, so it can open and edit offline                                                                                                  |
| D2  | First sign-in              | **Server wins.** Nothing is uploaded automatically. The W1 local-only snapshot is not migrated                                                                                                                                                                               |
| D3  | Permanently rejected write | **Quarantine and surface.** The write moves to a persisted quarantine list shown in the sync panel (retry, discard, export). The affected records are refetched so the UI shows the server's truth                                                                           |
| D4  | Deletes                    | **Tombstones for every delete** (Empty Trash, tag delete, tag merge). Clients can't hard-delete; the API `deleteRule` is locked. See [§6](#6-tombstones-every-delete-is-soft)                                                                                                |
| D5  | Tombstone lifetime         | **Kept forever** for now. Garbage collection is a deferred v2 task (ROADMAP → Deferred tasks → V2-GC)                                                                                                                                                                        |
| D6  | Server rollback            | **Server wins, plus a recovery slot.** When a resync detects the server went backwards, the device saves its previous cache and outbox as a recovery slot (exportable), then accepts the server's data. It never pauses                                                      |
| D7  | Out-of-sync UI             | **A sync panel** listing pending uploads, quarantined writes and recovery slots, linked from the dev menu for now. See [§14](#14-engine-state-machine-and-status)                                                                                                            |
| D8  | Logout                     | **Per-user cache is kept.** Logout drops only the token; signing back in as the same user resumes the outbox. A separate "Log out and erase" warns and offers an export when anything is unsent                                                                              |
| D9  | Ordering                   | **Lexicographic fractional keys, unchanged.** `order` is compared with plain `<`/`>` ([DATA_MODEL §3.3](DATA_MODEL.md#33-ordering)). No sync path ever generates or rewrites an `order` key; a drag syncs as exactly one record update                                       |
| D10 | Queue model                | **Outbox of units.** One unit per `onLocalChange` event, persisted as-is; coalescing happens when a batch is built, not in storage. Pending fields are derived from the outbox for the overlay                                                                               |
| D11 | Own echoes                 | **Overlay, not echo detection.** Every inbound record is rebased under the device's pending fields before it reaches the store, so an echo (or any stale event) can't clobber a newer local edit. No request ids                                                             |
| D12 | Resync                     | **Probe, then delta** (`updated >= cursor − 30 s`); a full refetch on first load, on suspected rollback, and once a day                                                                                                                                                      |
| D13 | Server-side time           | Nothing server-side reads or writes the Upcoming → Today bucket ([DATA_MODEL §5.5](DATA_MODEL.md#55-server-side-jobs-optional)). All time math stays on the device                                                                                                           |
| D14 | Undo recent deletes        | **Tombstones are reversible.** The sync panel lists tombstones from the last **24 h** (purged tasks and projects, deleted tags) with **Undo**, which clears the tombstone field. Tombstones are therefore not one-way on the server. See [§6.1](#61-undoing-a-recent-delete) |
| D15 | References to tombstones   | **The server rejects them.** A create or update that points a task at a purged project, or any item at a deleted tag, fails its API rule. The losing write of that race is quarantined (D3) and the server copy shows through                                                |
| D16 | Per-record sync issues     | **A yellow caution icon on the record.** A task or project with a quarantined write shows a caution icon in its row; clicking it opens a dialog with the error details and a link to the sync panel. See [§14.1](#141-per-record-sync-issue-indicator)                       |

## 3. Constraints

Facts the design rests on. Server facts are pinned by Go tests in `backend/api_rules_test.go` (B3) and
`backend/sync_behavior_test.go` (B4 spike), so a PocketBase upgrade that changes them fails `mise run check`.

**Batch API** (`backend/migrations/1758700005_app_settings.go`)

- Enabled and transactional: any failing sub-request rolls back the whole batch; later sub-requests see earlier
  ones. Limits: 200 sub-requests, 8 MB body, 10 s timeout.
- **The outer status hides the real failure.** A failed batch always answers **400**; the failing sub-request's
  real status (404, 429, 400…) and error are nested at `data.requests.<index>.response`
  (`TestSyncBehaviorBatchNonexistentId*`, `TestSyncBehaviorBatchUniqueTagViolationFailsWholeBatch`).
- A duplicate tag name inside a batch fails with `validation_not_unique` on `name` and rolls back everything.

**Rate limits** (per minute, **per client IP only**, auth is ignored: `TestSyncBehaviorRateLimitIsPerIPNotPerAuthRecord`)

| Rule         | Limit | Applies to                                                                                                                                 |
| ------------ | ----- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| `/api/batch` | 30    | each batch request                                                                                                                         |
| `*:create`   | 60    | **each create, including sub-requests inside a batch**, bucketed per collection (`TestSyncBehaviorBatchCreatesCountTowardCreateRateLimit`) |
| `/api/`      | 300   | every other request, and each non-create sub-request, bucketed per collection and action                                                   |
| `*:auth`     | 10    | password auth and refresh                                                                                                                  |

- A limited request gets **429** `{"status":429,"message":"Too Many Requests.","data":{}}` with **no
  `Retry-After`** (`TestSyncBehaviorRateLimitResponseShapeHasNoRetryAfter`).
- The budget is shared by every device behind one IP (a home NAT, or Caddy without `TrustedProxy`), so the
  client uses only about two thirds of each limit ([§8.4](#84-flush-policy-and-rate-budget)).

**Realtime** (SSE, `apis/realtime.go`)

- On connect the server sends `PB_CONNECT` with a `clientId`. Subscriptions aren't kept across reconnects; the JS
  SDK resubmits them itself after `PB_CONNECT` and reconnects with backoff forever — **but only once it's had at
  least one successful connect.** Rechecked against the pinned SDK (v0.28.1, `node_modules/pocketbase`):
  `RealtimeService.connectErrorHandler`'s give-up condition is `!this.clientId && !this.reconnectAttempts` — a
  connect failure on the very first attempt (`clientId` never set, `reconnectAttempts` still 0 — exactly what a
  cold start against an unreachable server produces) rejects every pending `subscribe()` call and never retries
  on its own; only a failure _after_ a prior success, or after the SDK's own retry counter has already moved off
  0, gets its short (200 ms – 2 s) built-in reconnect schedule. Fixed in the engine, not the SDK: `inbound.ts`'s
  `start()` never rejects (a failed attempt cleans up and resolves `false`), and `engine.ts`'s
  `connectRealtime`/`scheduleRealtimeRetry` retry it on the transient backoff schedule (§8.4/§11's 1 s → 60 s
  cap, full jitter) whenever the SDK itself won't — see the B5b checkpoint below and `src/sync/CLAUDE.md`'s
  PocketBase-behaviors list.
- The server closes a connection after **5 minutes idle** or **30 minutes** total. Proxies can close it sooner.
  Missed events are **not replayed**.
- Events are broadcast **after the transaction commits**, in sub-request order, and can reach a subscriber
  **before** the sender's batch response arrives (measured: events at 11–12 ms, response at 16 ms). A
  rolled-back batch broadcasts nothing.
- Create, update and delete events all carry the full record. A cascade delete emits one delete event per
  cascaded record.
- Realtime respects the list/view rules, and auth for realtime is dropped when the password changes.

**Records**

- `updated` has millisecond precision and is set by the server. **It bumps on every save, even a no-op one**
  (`TestSyncBehaviorUpdatedBumpsOnNoOpSave`), so it says "saved", not "changed".
- A view, update or delete denied by a rule returns **404** (the same as "not found"); a create denied by a rule
  returns **400** with empty `data` (B3).
- Auth tokens last **5 days** (PocketBase's default for auth collections).

**Auth vs. ordinary routes**

- **A revoked or stale token does _not_ 401 on an ordinary collection route.** PocketBase's default
  auth-loading middleware doesn't hard-fail an invalid/expired token — it just proceeds unauthenticated —
  so a write made with such a token is denied by the collection rule instead: **400** for a create, **404**
  for an update/delete, indistinguishable from a genuinely foreign record (pinned by an integration test
  added in B5b step 6).
- **`authRefresh()` does 401** on a stale/revoked token — it's the one call that reliably tells "my own
  write, stuck behind a dead session" apart from "someone else's record". The engine therefore runs one
  `authRefresh()` before quarantining a `permanent` error ([§11](#11-errors-and-retry), [§13](#13-auth-lifecycle)):
  `authRequired` leaves the unit queued and surfaces sign-in; a still-valid token proceeds to
  isolation/quarantine as before.

**Platform**

- iOS suspends the web view in the background: SSE dies silently and timers stop.
- `localStorage` (5 MB) and IndexedDB can be evicted on iOS. Durable storage for the Tauri apps is A5, behind the
  `KeyValueStore` interface in [§15](#15-module-layout-and-interfaces).
- The JS SDK cancels duplicate in-flight requests by default: create the client with `autoCancellation(false)`.

**Deployment** (B8, deferred; see ROADMAP → Deferred tasks)

- Nothing sync-relevant is configured in `deploy/`. The batch API and rate limits come from the backend's own
  migration.
- Caddy must not buffer `text/event-stream` and must not time out a proxied request sooner than PocketBase does.
- Restoring a `pb_data` backup moves the server backwards in time: [§10.3](#103-rollback-detection-and-recovery).

## 4. Architecture

How an edit travels, and where each piece lives. Solid arrows are calls or data; dotted arrows are events.

```mermaid
flowchart LR
  subgraph UI["React UI (src/components)"]
    direction TB
    U1["Task rows, editor, lists<br/>(click, type, drag)"]
    U2["Sidebar, action bar,<br/>popovers, sheets"]
    U3["DevMenu → SyncPanel"]
  end

  subgraph Hooks["Hooks (src/state/hooks.ts, src/sync)"]
    direction TB
    H1["useThings()<br/>actions + data"]
    H2["useTaskEditor()<br/>draft → changes()"]
    H3["useItemSelector()"]
    H4["useSyncStatus()<br/>(new, B7)"]
  end

  subgraph Store["ThingsProvider (src/state)"]
    direction TB
    R["reducer"]
    D["diffThingsData(prev, next)"]
    S["sync / syncRef<br/>applyRemoteUpsert · applyRemoteDelete<br/>replaceAll · mergeTag"]
  end

  subgraph Engine["SyncEngine (src/sync)"]
    direction TB
    OB["Outbox<br/>(units, coalesce)"]
    FL["Flusher<br/>(batch, budget, retry)"]
    OV["Overlay<br/>(rebase pending fields)"]
    IN["Inbound<br/>(realtime, stale guard)"]
    RS["Resync<br/>(probe, delta, full,<br/>rollback check)"]
    AU["Auth"]
  end

  subgraph Device["Browser / device storage"]
    KV[("KeyValueStore<br/>IndexedDB now, Tauri store in A5<br/>cache · outbox · meta ·<br/>quarantine · recovery")]
    AS[("SDK auth store<br/>(token)")]
  end

  subgraph PB["PocketBase (backend/)"]
    direction TB
    BA["POST /api/batch"]
    RL["GET records<br/>(list, probe, delta)"]
    RT["/api/realtime (SSE)"]
    DB[("SQLite<br/>tags · projects · tasks")]
  end

  U1 & U2 --> H1 & H2 & H3
  U3 --> H4
  H1 & H2 & H3 -->|dispatch local action| R
  R --> D
  D -.->|onLocalChange event| OB
  OB --> FL
  FL -->|one transactional batch| BA
  BA --> DB
  DB -.->|after commit| RT
  RT -.->|create / update / delete| IN
  IN --> OV
  RS -->|fetch| RL
  RS --> OV
  OV -->|remote actions, never echo| S
  S --> R
  R -.->|onDataChange| KV
  OB <--> KV
  RS <--> KV
  AU <--> AS
  FL -.->|status| H4
```

**Three rules hold everything together:**

1. **Local actions go out, remote actions come in, and they never cross.** Only local actions produce an
   `onLocalChange` event; `sync.*` actions (`REMOTE_ACTION_TYPES`) never do, so nothing echoes.
2. **Everything inbound passes through the overlay.** A remote record is merged under this device's pending
   fields before the store sees it ([§9](#9-inbound-and-the-rebase-overlay)).
3. **The outbox is written before anything is sent.** A local change is durable once its unit is in the
   `KeyValueStore`; the cache snapshot is written after it, never before.

### 4.1 An edit, end to end

```mermaid
sequenceDiagram
  autonumber
  actor User
  participant UI as ItemsTask
  participant P as ThingsProvider
  participant E as SyncEngine
  participant KV as KeyValueStore
  participant PB as PocketBase
  participant B as Other device

  User->>UI: rename task, press Enter
  UI->>P: updateTask(id, changes())
  P->>P: reducer commits, UI re-renders (optimistic)
  P-->>E: onLocalChange({ action, changes })
  E->>KV: append unit to outbox
  E->>E: debounce 500 ms, build coalesced batch
  E->>PB: POST /api/batch
  PB->>PB: transaction commits
  PB-->>B: realtime update (may arrive first)
  PB-->>E: realtime echo (may arrive before the response)
  E->>E: overlay: pending fields win, nothing clobbered
  PB->>E: 200 + records
  E->>KV: drop unit, record server `updated`
  B->>B: overlay, then applyRemoteUpsert
```

## 5. Modes and sample data

| Mode           | Where                                | Data comes from                                                                  | Persists to                                                           |
| -------------- | ------------------------------------ | -------------------------------------------------------------------------------- | --------------------------------------------------------------------- |
| **Storybook**  | `npm run storybook`, `npm test`      | `src/fixtures/sampleData.ts`, in memory (`.storybook/preview.tsx`)               | nothing                                                               |
| **Local**      | `npm run dev` with `VITE_SYNC=local` | the W1 snapshot in `localStorage`, falling back to the fixtures (`PersistedApp`) | `localStorage` key `toverse.snapshot`                                 |
| **PocketBase** | `mise run dev`, `npm run tauri dev`  | PocketBase, through the engine (`SyncedApp`), after sign-in                      | PocketBase, plus the per-user cache and outbox in the `KeyValueStore` |

- `VITE_SYNC` (`local` or `pocketbase`) picks the root component in `main.tsx`. `.env.development` sets
  `pocketbase`; `mise run dev` always runs a PocketBase, so that is the normal dev loop.
- **Sample data in PocketBase mode:** `mise run seed` runs `scripts/export-fixtures.ts`, which converts
  `sampleData.ts` into PocketBase record shape (PocketBase-format ids, UTC-noon dates), then `go run . seed`
  creates the dev user `dev@toverse.test` and loads the records as that user. The client never reads the
  fixtures in this mode; the data arrives from the server like any other.
- `mise run reset` wipes and reseeds PocketBase. Open devices see the server move backwards, save a recovery slot
  and take the fresh seed ([§10.3](#103-rollback-detection-and-recovery)). That's expected in dev.
- Dev builds still sign in automatically with `VITE_DEV_EMAIL` / `VITE_DEV_PASSWORD` from `.env.development`
  (the same local-only credential `mise run seed` creates), compiled only behind `import.meta.env.DEV` —
  without those two vars set, or if auto-login fails, B6's `LoginScreen` shows instead (production builds
  never auto-login, so they always see it until signed in).
- The dev menu's **Reset to sample data** and JSON **Import** stay local-mode only. In PocketBase mode, the dev
  menu shows **Sync panel**, **Export JSON**, **Log out** and **Log out and erase** (B6.3).

## 6. Tombstones: every delete is soft

Today tasks and projects are soft-deleted into the Trash, but **Empty Trash**, `deleteTag` and `mergeTag`
hard-delete. After W2 nothing is ever hard-deleted by a client:

| Local action                            | Reducer (unchanged)                   | What the engine sends                                                                                                                          |
| --------------------------------------- | ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `deleteItems` / `undeleteItems`         | updates `isDeleted`, `deletedAt`      | the same updates (already soft)                                                                                                                |
| `destroyDeletedItems` (Empty Trash)     | removes the items from `ThingsData`   | `update { purgedAt: now }` for each removed task and project                                                                                   |
| `deleteTag(id)`                         | removes the tag, strips it from items | `update tags/id { deletedAt: now }` plus the items' `tags` updates                                                                             |
| `mergeTag(from, to)` (engine-initiated) | folds `from` into `to`                | nothing extra: the conflicting create never landed, so the engine drops it and rewrites pending `tags` fields ([§12](#12-duplicate-tag-names)) |

- **Schema (W2):** `tasks.purgedAt` and `projects.purgedAt` (date, optional), `tags.deletedAt` (date,
  optional). The tag name index becomes partial, `... ON tags (user, name COLLATE NOCASE) WHERE deletedAt = ''`,
  so a deleted tag's name can be reused. `deleteRule` becomes `null` (superuser only) on all three collections.
- **The client model doesn't change.** The translation lives in the mappers: a `delete` `Change` for a task,
  project or tag becomes the tombstone update above, and an inbound record with `purgedAt` (or a tag with
  `deletedAt`) becomes `applyRemoteDelete`. Tombstones never enter `ThingsData`, so the reducer, selectors and
  the W1 snapshot are untouched. The engine remembers tombstones in its meta ([§7](#7-persisted-state)).
- **Why it's worth it:**
  - The server's record count per collection never goes down, and `updated` never goes backwards. Both make
    rollback detection exact ([§10.3](#103-rollback-detection-and-recovery)).
  - Deletes arrive as ordinary updates, so a delta resync sees them ([§10.2](#102-probe-delta-full)).
  - A queued update to a record purged elsewhere still succeeds (it lands on the tombstone, which stays purged),
    so a 404 now means only "not permitted, or never existed", never "deleted on another device".
- `tasks.project`'s `cascadeDelete` stays for superuser deletes and the future GC. Clients never trigger it.
- **References to tombstones are refused (D15).** The `tasks` create/update rules require a `project` in the
  request body to have `purgedAt = ""`, and the `tasks`/`projects` rules require every `tags` id in the body to
  have `deletedAt = ""`. This closes the offline race where one device moves or tags an item into something
  another device just purged. The rejected write is a denied rule (400 on create, 404 on update), so §11
  quarantines it. A write that doesn't touch `project`/`tags` (including a tombstone update or an undo) is
  unaffected.
- **One timestamp per unit.** `wire.ts` stamps every tombstone in one `OutboxUnit` with the same `now`, so an
  Empty Trash's project and the tasks purged with it share a `purgedAt` (used by undo, §6.1).

### 6.1 Undoing a recent delete

D14, built in B7. The panel's **Recently deleted** section lists records whose tombstone is under 24 h old,
fetched from the server (`purgedAt >= now − 24 h`, or tag `deletedAt`), since tombstones never enter `ThingsData`.
**Undo** is an ordinary local write that clears the field (`update { purgedAt: "" }` / `{ deletedAt: "" }`)
through the outbox; the record then arrives live and is applied like any other upsert.

- Undoing a project purge also clears the tasks purged in the same unit (same `purgedAt`, `project` = it).
- Undoing a task whose project is still purged restores the project with it.
- Undoing a tag delete doesn't re-add it to the items it was stripped from (those were separate `tags` updates).
  If its name was reused meanwhile, the partial unique index refuses it and the panel shows the error.

## 7. Persisted state

Everything lives in the `KeyValueStore`, namespaced per user so switching users never mixes data (D8):
`toverse.sync.v1.<userId>.<key>`. `toverse.sync.lastUser` holds the last signed-in user id, so the app can open
offline.

| Key          | Shape                                                                                                                                           | Written                                                  |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `cache`      | the W1 `Snapshot` (`{ schemaVersion, savedAt, data }`), the last known merged `ThingsData`                                                      | debounced 250 ms after `onDataChange`, and on `pagehide` |
| `outbox`     | `OutboxUnit[]`                                                                                                                                  | **awaited on every enqueue**, and after each batch       |
| `meta`       | `{ records: Record<"<collection>/<id>", { updated: string; tombstone: boolean }>, cursor: Record<Collection, string>, lastFullSyncAt: string }` | after every applied server record (debounced)            |
| `quarantine` | `QuarantineEntry[]`                                                                                                                             | when a unit is quarantined, retried or discarded         |
| `recovery`   | `RecoverySlot[]`, newest first, **at most 5**                                                                                                   | when a rollback is detected, or a slot is discarded      |

```ts
interface OutboxUnit {
  seq: number; // monotonic per user; the send order
  createdAt: string; // device clock, for display only
  actionType: string; // the reducer action, for the sync panel and logs
  changes: WireChange[]; // already mapped to record fields, tombstones translated
  attempts: number;
  lastError?: SyncError;
}

type WireChange =
  | { collection: Collection; op: 'create'; id: string; fields: Record<string, unknown> }
  | { collection: Collection; op: 'update'; id: string; fields: Record<string, unknown> };
// There is no 'delete': every delete is a tombstone update (§6).

interface QuarantineEntry {
  unit: OutboxUnit;
  error: SyncError;
  quarantinedAt: string;
}

interface RecoverySlot {
  id: string;
  createdAt: string;
  reason: 'count-regressed' | 'cursor-regressed' | 'manual';
  data: ThingsData; // the cache just before the server's data replaced it
  outbox: OutboxUnit[]; // the outbox at that moment (it is also replayed, see §10.3)
  serverCounts: Record<Collection, number>;
  knownCounts: Record<Collection, number>;
}
```

- Every stored value carries `schemaVersion`, with ordered migrations like `src/persistence/migrations.ts`. An
  outbox that can't be migrated is moved to quarantine whole, never dropped.
- The cache is written **after** the outbox, so after a crash the cache never contains a change the outbox has
  lost. At worst the outbox holds a change the cache doesn't, and the overlay re-applies it on the next start.

## 8. Outbound: outbox, coalescing, flush

### 8.1 Enqueue

`onLocalChange({ action, changes })` → `toWireChanges(changes)` (field mapping per
[DATA_MODEL §5.3–5.4](DATA_MODEL.md#53-field-mapping-record--client-type), tombstone translation per
[§6](#6-tombstones-every-delete-is-soft)) → one `OutboxUnit` → **await** the outbox write → schedule a flush.
Changes the unit would send are also added to the in-memory pending map the overlay reads (§9).

### 8.2 Building a batch

The flusher takes units from the head of the outbox, in `seq` order, while the batch fits:

1. **Coalesce per record**, in unit order:
   - `create` then `update`s → one `create` with the fields merged (later wins)
   - `update`s → one `update` with the fields merged
   - `create` then a tombstone, in the same batch → both dropped (the server never saw it)
2. **Order the sub-requests:** creates for tags, then projects, then tasks (so relations resolve); then updates;
   tombstones last.
3. **Limits:** at most **200** sub-requests and at most the remaining create budget per collection (§8.4). Whole
   units only. If the head unit alone exceeds a limit (Empty Trash on a huge trash, deleting a tag used by
   hundreds of items), it is split into chunks of whole records, tasks before projects before tags. This is the
   one case where a local action isn't atomic on the server; every chunk is independently valid because tombstones
   and `tags` updates don't depend on each other.

Merging units into one batch keeps each unit atomic (a batch is one transaction), and reordering within a batch
is safe because the store's `Change` ordering only matters for creates, which step 2 preserves.

### 8.3 Sending

- **One batch in flight at a time**, which keeps writes in `seq` order across batches.
- Included units are marked in-flight but stay in the pending map until the response confirms them.
- On **200**: remove the units from the outbox (awaited), record each returned record's `updated` in `meta`, and
  pass each returned record through the overlay (a record that came back with `purgedAt` set becomes a local
  delete). Then flush again if anything is queued.
- Anything else: [§11](#11-errors-and-retry).

### 8.4 Flush policy and rate budget

| Setting            | Value                                                                       | Why                                              |
| ------------------ | --------------------------------------------------------------------------- | ------------------------------------------------ |
| debounce           | 500 ms after the last enqueue, at most 2 s wait                             | typing bursts become one batch                   |
| batches            | ≤ 20/min (token bucket), ≥ 2 s apart                                        | two thirds of 30, leaving room for other devices |
| creates            | ≤ 40/min per collection                                                     | two thirds of the 60 `*:create` limit            |
| other sub-requests | ≤ 200/min per collection                                                    | two thirds of the 300 `/api/` limit              |
| on 429             | back off 10 s → 20 s → 40 s → 60 s cap, full jitter                         | no `Retry-After` to follow                       |
| flush triggers     | enqueue, successful resync, `online`, sync-panel "Retry"                    | —                                                |
| immediate flush    | on `pagehide` / `visibilitychange` → hidden (best effort, ignores debounce) | iOS may suspend before the timer fires           |

The budget only paces; the server's 429 is the backstop. A bulk action simply drains over a few minutes, with the
sync panel showing its progress.

**Learning from a rate limit (added in B5b step 6):** the client's buckets above assume the production
`*:create`/`/api/` limits; when the real server limit is lower (an admin change, or a test), a nested 429
tells us — via `classifyError`'s `subRequestIndex` — exactly how many sub-requests of that kind actually got
through before the real limit kicked in. `RateBudget.recordRateLimited(kind, collection, actuallySent)`
clamps that bucket down to `actuallySent` (`TokenBucket.clampAvailable`, never touching capacity/refill so it
self-corrects back up over the following seconds), so the next `planBatch` call sizes itself to reality
instead of resending the identical oversized batch and looping on 429 forever. A no-op for an outer 429
(the shared `/api/batch` limit, not a per-collection one).

### 8.5 Ordering keys (D9)

- `order` is a lexicographic fractional-index string, compared with plain `<`/`>`, never `localeCompare`. A drag
  produces exactly one changed key (`reorderKeys` is LIS-based), so it syncs as **one** `update`.
- The engine **never generates, rewrites or renumbers** `order`. Coalescing merges `order` like any other field
  (last one wins); the overlay keeps a pending `order` over a server one.
- Concurrent collisions (two offline devices pick the same key) are expected and resolved by `compareOrder`'s `id`
  tie-break; the next drag makes them distinct ([DATA_MODEL §3.3](DATA_MODEL.md#33-ordering)).
- Tested explicitly: [§17.1](#171-unit-tests-vitest).

## 9. Inbound and the rebase overlay

Every server record, whether from realtime, a resync or a batch response, goes through one function:

```
applyServerRecord(collection, record):
  key = collection/id
  if meta[key] exists and record.updated < meta[key].updated: ignore      // stale event
  meta[key] = { updated: record.updated, tombstone: isTombstone(record) }
  if isTombstone(record):
    if key has a pending create or update: keep the local copy until the unit resolves; else
    sync.applyRemoteDelete(collection, id)
  else:
    client = toClient(collection, record)
    pending = pendingFields(key)            // merged fields of all queued + in-flight units, in seq order
    sync.applyRemoteUpsert({ collection, record: { ...client, ...pending } })
```

- **This is the rebase.** A pending edit is never overwritten by a server copy that predates it, whether the copy
  is our own echo arriving before the batch response, another device's older write, or a full refetch after
  reconnect. Once our write is confirmed its pending fields disappear, and the server copy (which by then
  contains our write, or a later one) shows through.
- A pending **tombstone** hides the record even if the server still has it live.
- A pending **create** for a record the server doesn't have yet keeps it in the store (it's added on `replaceAll`,
  see §10.2).
- Last write wins per field ([DATA_MODEL §6](DATA_MODEL.md#conflict-model)) falls out of this naturally: the
  device whose batch commits last wins each field it touched.
- **The open task editor** is unaffected. Remote fields land in `data.tasks`; the editor commits only the fields
  the user changed ([DATA_MODEL §3.6](DATA_MODEL.md#36-field-level-patches)).

**Realtime:** one `subscribe('*')` per collection. Events that arrive while a resync is running are buffered and
applied, in arrival order, after it (the stale guard makes the order safe). Events for records outside the
signed-in user's scope can't arrive (realtime respects the list/view rules).

## 10. Resync and rollback detection

### 10.1 Triggers

All triggers funnel into one **single-flight, debounced (1 s)** `resync()`. A trigger during a run schedules one
more run.

| Trigger                                              | Why                                                                                |
| ---------------------------------------------------- | ---------------------------------------------------------------------------------- |
| `PB_CONNECT` (every connect, including the first)    | events aren't replayed; the 5-minute idle and 30-minute caps make this routine     |
| `visibilitychange` → visible after ≥ 30 s hidden     | iOS kills SSE silently; also force a realtime reconnect (unsubscribe, resubscribe) |
| `online`                                             | the network came back                                                              |
| 24 h since `lastFullSyncAt` (checked on each resync) | belt and braces: forces a full refetch                                             |
| after a quarantine                                   | targeted: refetch only the unit's record ids                                       |
| sync panel "Resync now"                              | manual; forces a full refetch                                                      |

### 10.2 Probe, delta, full

```mermaid
flowchart TD
  T([trigger]) --> A{signed in?}
  A -- no --> Z([authRequired])
  A -- yes --> P["Probe each collection:<br/>getList(1, 1, sort -updated)<br/>→ totalItems, maxUpdated"]
  P --> C{"totalItems < known count<br/>or maxUpdated < cursor?"}
  C -- yes --> R["Save recovery slot<br/>(cache + outbox + counts)"] --> F
  C -- no --> N{"no cursor yet, or<br/>24 h since full sync?"}
  N -- yes --> F["Full: getFullList all 3 collections"]
  N -- no --> D["Delta: getFullList<br/>filter updated >= cursor − 30 s"]
  F --> RA["replaceAll(server live records<br/>overlaid with pending)"]
  D --> AP["applyServerRecord for each"]
  RA & AP --> M["Update meta and cursors,<br/>apply buffered realtime events"]
  M --> FL["Flush the outbox"]
  FL --> I([idle])
```

- **Delta** asks for `updated >= cursor − 30 s` per collection. The 30 s overlap covers transactions (up to the
  10 s batch timeout) whose `updated` was stamped before a later one committed. Re-applying a record is harmless.
  `cursor` is the largest server `updated` seen per collection; no device clock is involved.
- **Full** builds the live `ThingsData` (tombstones excluded, remembered in `meta`), adds pending creates, applies
  pending fields and pending tombstones, and calls `replaceAll`. `meta` is rebuilt from the response.
- The dataset is small (one person's tasks), so a full refetch is cheap; the delta just keeps the routine resyncs
  (every reconnect, every resume) to a few records.

### 10.3 Rollback detection and recovery

Because clients never hard-delete (§6), on a healthy server **a collection's record count never decreases and
its newest `updated` never goes backwards**. The probe checks both against what this device has already
confirmed (`meta`):

- `totalItems < known count` → records the device saw are gone: `count-regressed`
- `maxUpdated < cursor` → the newest change the device saw is gone: `cursor-regressed`

Either one means the server moved backwards (a backup restore, or `mise run reset` in dev). Per D6:

1. Save a **recovery slot**: the current cache, the outbox, and both counts. Keep the newest 5.
2. Do a full refetch and `replaceAll` (server wins), rebuilding `meta` and the cursors.
3. **Replay the outbox.** Queued writes are unsent user edits, not stale state, so they still go out. An update to
   a record the server no longer has fails with 404 and is quarantined (§11), visible in the panel.
4. Show a one-time notice with a link to the sync panel's Recovery section.

The recovery slot is how you get anything back: the panel lists the records that exist in the slot but not on the
server, or differ from it, and exports the slot as JSON. Re-uploading from a slot is not automated (D6).

## 11. Errors and retry

Classify from the **nested** sub-request response when the outer status is 400 with `data.requests`.

| Response                                                           | Meaning                                                                                                                                        | Action                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| network error, timeout, 5xx                                        | transient                                                                                                                                      | retry the same batch: 1 s → 2 s → 4 s … 60 s cap, full jitter, forever. `offline` while `navigator.onLine` is false or realtime is down                                                                                                                                                                                                              |
| 429 (outer or nested)                                              | rate limited                                                                                                                                   | back off per §8.4, retry the same batch                                                                                                                                                                                                                                                                                                              |
| 401 (outer)                                                        | token expired or revoked                                                                                                                       | one `authRefresh()`; on success retry, on failure `authRequired` (§13). The outbox is kept                                                                                                                                                                                                                                                           |
| nested 400 `validation_not_unique` on `tags.name`                  | same tag name created on two devices                                                                                                           | the tag-merge flow (§12), then resend                                                                                                                                                                                                                                                                                                                |
| nested 400 (other validation), nested 403 or 404                   | permanent: invalid, not permitted, or never existed _— or a revoked/stale token silently denied by the rule (§3's "Auth vs. ordinary routes")_ | one `authRefresh()` first: on `authRequired`, leave the unit queued and surface sign-in (§13) instead of quarantining someone's own write. Otherwise, **isolate:** if the batch held more than one unit, resend them one unit per batch to find the failing one. **Quarantine** that unit (D3), refetch its record ids through the overlay, continue |
| outer 400 without `data.requests` (batch disabled, body too large) | configuration problem                                                                                                                          | if the body was too large, split and retry; otherwise `paused` with the error shown                                                                                                                                                                                                                                                                  |
| outer 403                                                          | not permitted at all                                                                                                                           | `paused`, error shown                                                                                                                                                                                                                                                                                                                                |

- A retried batch is rebuilt from the outbox, so units enqueued meanwhile may join it.
- **A lost response after a commit** (timeout or dropped connection once the transaction committed) makes the
  retry fail on its first `create`: the id already exists. Ids are random and client-generated, so an existing
  id is this device's own earlier write. **B5b must pin the real nested response with a Go test**, classify it
  apart from other permanent errors, and resend that record as an `update` with the same fields instead of
  quarantining it. Updates and tombstones are idempotent and need no special case.
- Isolation costs a few extra batches; it runs only after a permanent error, which should be rare.
- A quarantined unit is out of the pending map, so the refetched server copy shows through: the UI shows what
  the server actually has. In the panel, **Retry** moves the unit back to the end of the outbox; **Discard**
  deletes it; **Export** saves it as JSON.

## 12. Duplicate tag names

Two offline devices each create a tag named "Work". The second batch to arrive fails on the tag create with
`validation_not_unique`, and the whole batch rolls back.

1. Fetch the user's live tags and find the one whose trimmed, case-insensitive name matches (`existingId`).
2. `sync.mergeTag(localId, existingId)`. It is a remote action, so it doesn't produce an `onLocalChange`.
3. **Rewrite the outbox**, awaited: drop the `create` for `localId`, and replace `localId` with `existingId` in
   every pending `tags` field (removing duplicates).
4. Resend. The failed batch never landed, so nothing on the server references `localId`; no tombstone is needed.

A conflict can only come from `localId`'s own create, so `localId` never exists on the server and never needs a
tombstone.

**Areas (AF7).** A tag may be an area (`isArea`, `areaOrder`), and a project carries one `areaOrder` map
(area tag id to key, one json field, last write wins as a whole). The merge folds these too, so nothing keeps
pointing at the dropped id:

- The reducer's `MERGE_TAG` moves every project's `areaOrder[localId]` to `areaOrder[existingId]` (an existing
  `existingId` entry wins), and makes the survivor an area if either tag was one: `isArea` is OR-ed, and a
  survivor that wasn't an area takes the dropped tag's `areaOrder`. A survivor not yet in the store is left to
  its server record.
- `Outbox.rewriteTag(localId, existingId, winnerIsArea)` rewrites the pending project `areaOrder` maps the same
  way (no duplicate keys). The dropped create carried `isArea`/`areaOrder` and never reached the server, so
  when the dropped tag was an area and the survivor (`match.isArea`, already fetched in step 1) is not, the
  first dropped change is replaced, in the same durable unit, by one `update` of `existingId` carrying only
  `isArea: true` and the dropped tag's `areaOrder`. If the survivor is already an area, nothing extra is sent.
  The update flows through the normal outbox, so it is durable before the network and never a local-change echo.

## 13. Auth lifecycle

**B6 done.** `LoginScreen` (`src/components/LoginScreen`) is the real sign-in form; dev auto-login (§5) still
runs first in dev builds and falls through to it when unconfigured or failing. Production builds never
auto-login.

- **Sign-in:** `authWithPassword` (B6's `LoginScreen`; dev auto-login runs first in dev builds, §5). The
  SDK's auth store keeps the token (`LocalAuthStore` in the browser; A5 swaps in a Tauri-backed
  `AsyncAuthStore`).
- **Start:** if the auth store has a record, open that user's cache immediately, even offline or with an expired
  token, then connect. `SyncedApp` shows `LoginScreen` full-screen only when _no_ user is known at all (no
  auth-store record and no remembered last-user id) — otherwise it mounts the session and lets the engine's
  own state machine decide whether a login prompt is needed.
- **Refresh:** `authRefresh()` on start, on resume, and every 12 h while open, whenever the token expires within
  2 days (tokens last 5). The `*:auth` limit is 10/min, which this never approaches.
- **Refresh fails, or a 401 persists:** state `authRequired`. The outbox and cache are kept, writes keep queueing
  locally, and `SyncedApp` shows `LoginScreen` as a blocking **overlay** on top of the still-mounted app — not
  a route change, and nothing about the cache/outbox/`ThingsProvider` tree is torn down. Signing in as the
  **same** user calls `SyncEngine.resumeAfterSignIn()` (re-runs `start()`, resuming the outbox in place); a
  **different** user is handed up to `SyncedApp`, which loads their own cache and remounts the session
  (`key={userId}`) for its own namespace (D8) — the previous user's data stays on the device, untouched.
- **Password changed on another device:** realtime auth is dropped server-side; the next request gets a 401 →
  `authRequired`. A _batch_ write with the same stale token doesn't get a 401 at all (§3's "Auth vs. ordinary
  routes") — it's denied by the collection rule like a foreign record would be, so the engine runs one
  `authRefresh()` before treating a `permanent` error as genuine ([§11](#11-errors-and-retry)); only that
  distinguishes "my own write, stuck behind a dead session" from "quarantine this".
- **Logout (D8):** `SyncEngine.logout()` clears the token only — the outbox, cache, meta, quarantine and
  recovery slots are all kept — and relabels the resting phase `authRequired` so the same overlay shows.
  **Log out and erase** (`SyncEngine.logoutAndErase()`) also deletes the user's whole `toverse.sync.v1.<userId>.*`
  namespace; if the outbox or quarantine isn't empty, the dev menu (where both actions live for now, §16)
  warns first with `EraseWarningDialog` and offers **Export JSON** (outbox + quarantine) before erasing.

## 14. Engine state machine and status

```mermaid
stateDiagram-v2
  [*] --> signedOut
  signedOut --> starting: token in auth store
  signedOut --> starting: sign-in succeeds
  starting --> connecting: cache and outbox loaded
  connecting --> syncing: PB_CONNECT
  connecting --> offline: connect fails / navigator offline
  syncing --> flushing: resync done, outbox not empty
  syncing --> idle: resync done, outbox empty
  idle --> flushing: enqueue (after debounce)
  flushing --> idle: outbox empty
  flushing --> flushing: batch ok, more queued
  flushing --> backoff: network, 5xx or 429
  backoff --> flushing: timer
  idle --> syncing: resync trigger
  flushing --> syncing: resync trigger (after the in-flight batch)
  idle --> offline: disconnect
  flushing --> offline: disconnect
  offline --> connecting: online / resume / SDK reconnect
  connecting --> authRequired: 401 after refresh
  syncing --> authRequired: 401 after refresh
  flushing --> authRequired: 401 after refresh
  authRequired --> starting: sign-in (same user)
  flushing --> paused: configuration error
  paused --> syncing: "Resync now"
  idle --> signedOut: logout
  authRequired --> signedOut: logout
```

Local edits are accepted in **every** state; only sending waits.

**`useSyncStatus()`** exposes, from a `SyncContext` provided by `SyncedApp`:

```ts
interface SyncStatus {
  phase:
    | 'signedOut'
    | 'starting'
    | 'connecting'
    | 'syncing'
    | 'idle'
    | 'flushing'
    | 'backoff'
    | 'offline'
    | 'authRequired'
    | 'paused';
  pending: number; // outbox units, queued + in flight
  quarantined: number;
  recoveries: number;
  lastSyncedAt: string | null;
  nextRetryAt: string | null;
  lastError: SyncError | null;
}
```

The full snapshot the engine exposes (`SyncSnapshot`, read by `useSyncSnapshot()`) also carries `outbox:
OutboxUnit[]`, `inFlightSeqs: number[]` (which of those `outbox` seqs are currently on the wire — added in
B5b step 7 so the panel's "Waiting to upload" section can tell "in flight" from "queued" apart), `quarantine:
QuarantineEntry[]`, `recovery: RecoverySlot[]`, and `log: SyncLogEntry[]`.

**Sync panel** (Status/Waiting-to-upload/Quarantined built in B5b step 7; Recovery/Recently
deleted/Log built in B7 — opened from the dev menu for now, the owner will place it in the real UI later):

| Section           | Shows                                                                                                                                                | Actions                                                           |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| Status            | phase, last synced, next retry, last error, cursors                                                                                                  | Resync now                                                        |
| Waiting to upload | each outbox unit: readable action label (raw type behind a disclosure), age, record names, fields, attempts, in flight or queued                     | Retry now                                                         |
| Quarantined       | each unit with its error (status, code, message, failing record); an unmigratable-outbox entry (`seq: -1`) is labeled and offers no Retry            | Retry · Discard · Export JSON (Export/Discard only for `seq: -1`) |
| Recently deleted  | tombstones from the last 24 h, fetched live from the server: purged tasks and projects, deleted tags (D14, §6.1), by name and time                   | Undo                                                              |
| Recovery          | each slot: when, why, server vs. known counts; the records in it missing from or differing from the current data (by name, with which fields differ) | Export JSON · Discard                                             |
| Log               | the last 200 engine events (in memory)                                                                                                               | Copy                                                              |

A rollback (§10.3 step 4) also shows a small dismissable banner (`RollbackBanner`, in PocketBase mode)
linking to the panel's Recovery section; dismissal is persisted per slot.

### 14.1 Per-record sync issue indicator

D16, built in B5b step 7.

- **When it shows:** a task or project has at least one quarantined unit touching it (any `WireChange` with its
  collection and id). Tags have no row, so a tag's issues show only in the sync panel. Transient errors
  (offline, backoff, 429) don't show it: they retry by themselves, and the status phase covers them.
- **Where:** a yellow caution icon in the item's row (`ItemsTask`, `ItemsProject`, and the project header), with an
  accessible label ("Sync problem"). It never appears in Storybook's default stories or local mode, because
  there's no `SyncContext` there.
- **Click:** opens a `ModalDialog` (through `useModal`) showing, for each quarantined unit touching the record:
  the action type, when it was queued, the error (status, code, message, field), and the fields it tried to
  send. Actions: **Retry**, **Discard**, and **Open sync panel**, which closes the dialog and opens the panel
  scrolled to that unit.
- **Data:** `useRecordSyncIssues(collection, id): QuarantineEntry[]` from `status.ts`, empty when there's no
  `SyncContext`. Row components read it; nothing in `src/state` changes.
- **Sync panel before B7:** B5b step 7 builds a minimal panel (Status line, Waiting to upload, Quarantined with
  Retry and Discard) so the link has somewhere to go. B7 adds Recovery, Recently deleted, Log and the rest of
  §14.

## 15. Module layout and interfaces

```
src/sync/
  README.md            how sync works, for people and agents (start here)
  CLAUDE.md            area guide: invariants, commands, what not to do
  pb-types.ts          generated by `mise run typegen`, never hand-edited
  client.ts            PocketBase instance: VITE_PB_URL, autoCancellation(false), auth store
  collections.ts       P3: the collection registry (tasks, projects, tags, the user_settings singleton);
                       every module below iterates it instead of keeping its own list (PREFERENCES §6)
  mappers.ts           record ⇄ client (DATA_MODEL §5.3–5.4)
  wire.ts              Change[] → WireChange[] (field mapping + tombstone translation)
  outbox.ts            OutboxUnit persistence, pending map, tag-merge rewrite
  batch.ts             coalesce, order, split; build the SDK batch; parse and classify responses
  budget.ts            token buckets (§8.4) and backoff with jitter
  overlay.ts           pendingFields, applyServerRecord, replaceAll overlay
  inbound.ts           realtime subscriptions, event buffer
  resync.ts            triggers, probe, delta, full, rollback detection, recovery slots
  recentlyDeleted.ts   B7.3: listRecentlyDeleted, buildUndoChanges (§6.1's cascading rules)
  tagMerge.ts          §12
  auth.ts              refresh schedule, 401 handling, dev auto-login
  engine.ts            SyncEngine: the state machine, wires everything together
  status.ts            SyncContext, useSyncStatus()
  SyncedApp.tsx        the PocketBase-mode root (the counterpart of PersistedApp)
  storage/
    types.ts           KeyValueStore
    indexedDb.ts       browser implementation
    memory.ts          tests
  panel/
    SyncPanel.tsx              the full panel: Status, Waiting to upload, Quarantined,
                               Recently deleted, Recovery, Log
    labels.ts                  B7.1: describeAction, recordName, describeChangedRecords
    recoveryDiff.ts            B7.2: diffRecoverySlot (pure)
    RecentlyDeletedSection.tsx B7.3: fetches its own list, Undo
    LogSection.tsx             B7.4: the engine's log, Copy
    ConfirmDiscardButton.tsx   shared "discard needs confirmation" (panel + SyncIssueDialog)
    format.ts                  shared display formatting
  test/
    pbServer.ts        starts a real PocketBase on a random free port in a temp dir
    fakeEngine.ts       createFakeSyncEngine: a fixed-snapshot SyncEngine stand-in for stories
    syncFixtures.ts     OutboxUnit/QuarantineEntry/RecoverySlot/RecentlyDeletedEntry/log fixtures
    *.int.test.ts      integration tests
```

`src/components/RollbackBanner/` (B7.2) is outside `src/sync/` alongside `SyncIssueIndicator`/`SyncIssueDialog`, since it's UI rendered from `SyncedApp`, not part of the engine.

**Storage interface** (A5 implements it with a Tauri store):

```ts
export interface KeyValueStore {
  get<T>(key: string): Promise<T | undefined>;
  set<T>(key: string, value: T): Promise<void>; // resolves once durable
  delete(key: string): Promise<void>;
  keys(prefix: string): Promise<string[]>; // for "Log out and erase"
}
```

**Store contract additions** (small, done in B5):

- `ThingsProvider` gets `onDataChange?(data: ThingsData, origin: 'local' | 'remote')`, fired after every commit,
  so the cache is saved after remote changes too (`onLocalChange` only fires for local ones).
- `src/persistence/DevMenu.tsx` is shared by both roots: it gets a `mode: 'local' | 'pocketbase'` prop that picks
  its items (§5), and B7 adds the Sync panel link. `.env.development` gains `VITE_SYNC=pocketbase` (B5b).
- Nothing else in `src/state` changes. `SyncedApp` passes `syncRef`, `onLocalChange` and `onDataChange`, exactly
  as `PersistedApp` does for W1.

## 16. Implementation tasks

| ID      | Task                                                                                                                                                                                                                                                                                                                                                   | Model  | Depends on |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------ | ---------- |
| **W2**  | **Tombstones** (§6). Go migration: `purgedAt` on tasks and projects, `deletedAt` on tags, the partial tag-name index, `deleteRule = null` on all three. Update B3 tests and the spike tests that hard-delete through the API, add rule tests (a client delete is refused; a deleted tag's name can be reused). `mise run typegen`. DATA_MODEL §3.4, §5 | Sonnet | B4         |
| **B5a** | Pure modules with unit tests: `storage/`, `mappers`, `wire`, `outbox`, `batch`, `budget`, `overlay`                                                                                                                                                                                                                                                    | Sonnet | W2         |
| **B5b** | `engine`, `inbound`, `resync`, `tagMerge`, `auth` (dev auto-login), `SyncedApp`, `VITE_SYNC` switch, `onDataChange`. Integration tests with `test/pbServer.ts`. `src/sync/README.md` and `CLAUDE.md` updated to match the code                                                                                                                         | Sonnet | B5a        |
| **B7**  | `useSyncStatus`, the sync panel and its stories (including Recently deleted with Undo, §6.1), the dev-menu link                                                                                                                                                                                                                                        | Sonnet | B5b        |
| **B6**  | **Done.** Login screen and session handling, replacing the dev auto-login; "Log out" and "Log out and erase" (D8)                                                                                                                                                                                                                                      | Sonnet | B5b        |
| **A5**  | **Done on macOS** (ROADMAP.md; iOS half waits on the deferred A2). Tauri-backed `KeyValueStore` (`tauri-plugin-store`) and a matching PocketBase auth store, selected over the browser fallback by platform (§15)                                                                                                                                      | Sonnet | B6         |

**A5 checkpoint (2026-09-26): done on macOS.** Two commits (`A5.1`–`A5.2`), each ending with `mise run check`
passing, plus a verification pass before the docs commit:

1. **Storage + auth store + factory:** `src/sync/storage/tauriStore.ts`'s `TauriStore` wraps
   `@tauri-apps/plugin-store`'s `Store` (`2.4.5`, matching the `tauri-plugin-store` Rust crate), opened with
   `autoSave: false` so `set`/`delete` `await store.save()` before resolving — the same "resolves once durable"
   contract `IndexedDbStore` upholds (§4 rule 3), verified by `storeContract.ts`'s shared suite run against it
   (mocking `@tauri-apps/plugin-store`, since there's no real Tauri runtime in Vitest) plus a dedicated test that
   `set`/`delete` don't resolve before a controllable mocked `save()` does. `src/sync/tauriAuthStore.ts`'s
   `createTauriAuthStore` builds a PocketBase `AsyncAuthStore` over the same store under one non-namespaced key
   (`toverse.auth`), restoring a previously-saved token/record synchronously relative to the function's own
   resolution — not raced against `AsyncAuthStore`'s own internal save queue — so the caller can read
   `authStore.record?.id` immediately once it resolves. `src/sync/storage/factory.ts`'s `createStorage()` is the
   one seam that picks Tauri vs. browser storage, via `isTauri()` (`@tauri-apps/api/core`); `SyncedApp.tsx` calls
   it once at startup (its `pbRef`/`storeRef` had to become nullable-until-resolved, since this is now async where
   it was previously synchronous).
2. **Wiring + capabilities:** `tauri-plugin-store` registered in `src-tauri/src/lib.rs`'s `Builder`;
   `src-tauri/capabilities/default.json` grants only the six permissions `TauriStore` calls (`allow-load`/`-get`/
   `-set`/`-delete`/`-keys`/`-save`), not the plugin's full default set. `app.security.csp` needed no change —
   it's still `null` (`src-tauri/CLAUDE.md`'s pre-existing `TODO(I1)`), so there was no policy to add a
   `connect-src` entry to, and the webview already reaches `http://127.0.0.1:8090` (confirmed live, below).

**Verified against a real app** (`mise run reset`, `mise run backend`, then `npm run tauri dev` — the macOS app,
not a browser): the app authenticated (dev auto-login) and synced all seeded data into
`~/Library/Application Support/com.danbowling.toverse/sync.json` (`cache`/`meta`/`outbox` keys, `toverse.auth`,
`toverse.sync.lastUser`). With the backend killed, a queued edit was injected into the store's `outbox` key in
the exact `OutboxUnit`/`StoredOutbox` shape `outbox.ts` expects (standing in for a UI-driven edit, since no
desktop-automation tool was available in this session to click inside the native window — see the deviation
note below); the app was then fully quit (killed by PID) and relaunched with the backend still down: the token
and record were present in `pb.authStore` without any network call (`devAutoLogin`'s `authWithPassword` itself
failed, visibly, with the backend down) and the queued unit was still in the outbox file, confirming both
durability contracts survive a real quit/relaunch. Bringing the backend back up and giving the _same_ app
instance several minutes did **not** flush the edit — traced to a pre-existing (pre-A5) behavior in
PocketBase JS SDK's `RealtimeService.connectErrorHandler`: it only schedules a reconnect after at least one
successful connect; a first-ever connect failure (exactly what a cold start against a down backend produces)
rejects and gives up for good, and nothing here re-triggers it short of a real browser `online` event (which
never fired, since the host's network never actually went down — only the backend process did) or a manual
"Resync now"/re-subscribe. Quitting and relaunching the app a second time, now with the backend reachable, gave
the engine a **fresh** first connect attempt, which succeeded immediately: `PB_CONNECT` fired, the outbox
flushed, and the task's `name` on the server showed the queued edit's new value, with the store file's `outbox`
key back to empty. This reconnect-after-a-truly-first-failure gap predates A5 (it's `inbound.ts`/the SDK's own
retry policy, not the storage layer) and was flagged separately, not fixed as part of this task.

**Fixed in B5b's realtime-retry follow-up:** `inbound.ts`'s `start()` no longer rejects on a failed subscribe —
it cleans up (unsubscribing anything that did register, plus a broad `pb.realtime.unsubscribe()` to clear the
stray listener the SDK itself leaves behind on a rejected `connect()`) and resolves `false`. `engine.ts`'s new
`connectRealtime`/`scheduleRealtimeRetry` retry that on the transient backoff schedule (§8.4/§11, 1 s → 60 s cap,
full jitter), moving to `offline` while it does, and `retryRealtimeNow` short-circuits the wait on `online` or
becoming visible. Outbox flushing no longer waits on a successful realtime connect either — `start()` kicks a
flush attempt directly when the outbox is non-empty, and `attemptSend` no longer gates on the `offline` phase, so
a queued edit keeps retrying over plain HTTP the whole time realtime is down. Covered by `engine.test.ts`'s
"realtime retry" suite (fake timers: backoff schedule, no double subscription, `online`/visibility short-circuit,
`stop()` cancels the retry), `inbound.test.ts` (cleanup after a failed/partial subscribe, no leaked listeners on
a retried success), and `test/realtimeRetry.int.test.ts` (a real PocketBase server killed before `engine.start()`
and restarted later, with no `online` event and no engine restart).

**Deviations from this file as originally written:** the queued "offline edit" in the verification above was
injected directly into the store file rather than made by clicking through the native app, because no
desktop-automation or native-window-screenshot tool was available in this session — SYNC_DESIGN.md's own
verification note anticipates this ("verify via the store file contents and the backend's records" when a
screenshot tool isn't available). The injected unit exercises the identical `Outbox.open`/flush code path a
real UI edit would (same `StoredOutbox`/`OutboxUnit` shape `outbox.ts` persists), so the durability and flush
behavior verified is the same either way; only the _origin_ of the edit (direct file write vs. a UI click) was
substituted.

**B5b checkpoint (2026-09-25):** steps 1–8 are done. **B5b is complete**, pending the owner's own two-tab
check against `mise run dev` and the merge. Steps 1–7 are done (`964067b`, `7df68d1`, `7ebaa14`, `00ead1e`, `d129164`,
`aa59946`, `6f5fdeb`, and the two commits ending in this one). Step 5 (app wiring) is complete: `status.ts`
(`SyncContext`, `useSyncStatus`, `useSyncSnapshot`, `useRecordSyncIssues`, `useSyncActions`), `SyncedApp.tsx`
(opens the last user's cache from `IndexedDbStore` immediately, dev auto-login, constructs and starts a
`SyncEngine`, StrictMode-safe), the `VITE_SYNC` switch in `main.tsx`/`.env.development`/`vite-env.d.ts`, and
`DevMenu`'s `mode` prop (local keeps Reset/Import, PocketBase mode keeps Export JSON and, since step 7, a
"Sync panel" item).

**B5b verified in the real app (2026-09-25):** two browser tabs against `mise run dev` stay in sync in both
directions, and the dev menu's sync panel shows live status. The check found a crash no test caught: the engine
called the global `setTimeout` as a method (`this.setTimeoutFn(...)`), which browsers reject with "Illegal
invocation" while Node allows it; fixed, with a unit test that emulates the browser check. It also wired
`SyncedApp` to the browser's `online`/`offline`/`visibilitychange`/`pagehide` events (`browserEvents.ts`), which
the engine accepted as options but the app never passed.

Step 6 (integration tests, this commit) is complete: `test/pbServer.ts`, `test/harness.ts` (a headless
`Device` standing in for `ThingsProvider`), and `test/sync.int.test.ts`'s 13 §17.2 scenarios all pass, run 3
times in a row with no flakes (~64s total; scenario 8's rate-limit burst is the long pole at ~34s — see
below). Fixing them found three real engine bugs, all with unit tests added alongside:

- **Rate-limit convergence (§8.4/§11):** a batch that got a nested 429 was retried unmodified, forever — the
  client's own budget assumes the production `*:create` limit (60/min); when the real server limit is
  lower (an admin change, or a test), the identical oversized batch just fails the same way every time.
  `RateBudget.recordRateLimited`/`TokenBucket.clampAvailable` (`budget.ts`) now clamp the relevant bucket
  down to what `classifyError`'s `subRequestIndex` proved actually fit, via `engine.ts`'s new
  `learnFromRateLimit`, so the next attempt is sized to reality instead of looping. `scheduleBackoffRetry`
  also gained a `minDelayMs` floor so a test's `random: () => 0` (which collapses the real 10/20/40/60s
  schedule to ~0ms) can't turn "budget is 0" into a tight synchronous retry loop while it refills.
- **Silently-dropped auth (§11/§13):** PocketBase's default auth-loading middleware doesn't hard-401 a
  stale/revoked token on an ordinary collection route (it just proceeds unauthenticated), so a token another
  device invalidated (a password change) made this device's own write fail with an opaque `permanent`
  denial (nested 400 for a create, 404 for an update/delete) — indistinguishable from a genuinely foreign
  record. `engine.ts`'s `permanent` case now runs one `authRefresh()` first (which _does_ require a valid
  token) to tell the two apart: on `authRequired` the unit stays queued and the engine surfaces the sign-in
  prompt instead of quarantining someone's own write; a still-valid token isolates/quarantines exactly as
  before.
- `inbound.ts`'s unsubscribe functions are now awaited (not fire-and-forgot) before `stop()` resolves, so a
  restart never races the SDK's own connection teardown — found by the test file's own note that a shared
  server across many scenarios eventually hung (worked around there by giving each scenario a fresh server;
  this fix addresses the underlying race directly).

Two deviations from §17.2, both documented inline in `sync.int.test.ts`: scenario 8 uses a burst of 20
creates and a shortened rate-limit `duration` (60s → 3s), not the literal "150" and the real 60s window —
PocketBase's limiter is a fixed window, so the real duration would cost minutes of wall clock for the same
coverage. Scenario 13 exercises the `visibilitychange` → resync trigger directly (via an injected
`addVisibilityListener`) rather than killing a real SSE socket, which the test harness has no handle on;
resync-on-resume is the same mechanism that recovers a genuinely dead connection once the tab resumes.

Step 7 (sync issue UI, §14.1, two commits — panel, then indicator + dialog) is complete:

- `Icon` gained a `caution` glyph (`src/assets/icons/caution.svg`, yellow to match `today`'s icon style —
  `icon.css`'s `--caution`), and `SyncIssueIndicator` (`src/components/SyncIssueIndicator`) reads
  `useRecordSyncIssues(collection, id)`; renders nothing when it's empty (outside a `SyncContext`, or no
  quarantined unit touches this record). It's placed in `TaskInfo` (the content `ItemsTask` renders) and
  `ItemsProject`'s row, and in `ProjectForm`'s header row (the project view's header) — DOM/classes for
  every other element are unchanged, this is the only element added.
- `SyncIssueDialog` (`src/components/SyncIssueDialog`) is the indicator's `useModal()` dialog body: per
  quarantined entry, the action type, when it was queued (relative + absolute, `sync/panel/format.ts`), the
  error (kind/status/code/message/field), and the fields it tried to send (dates rendered readably, not
  ISO strings). Retry and Discard call `useSyncActions()`; Discard confirms first
  (`sync/panel/ConfirmDiscardButton.tsx`, shared with the panel) since it drops the user's own edit for
  good. "Open sync panel" calls `openModal` again with `<SyncPanel highlightSeq>` — there's only one
  `Modal` in `ModalContext` at a time, so this replaces the dialog outright.
- `SyncPanel` (`src/sync/panel/SyncPanel.tsx`, per §15) is the minimal panel promised here: Status (phase,
  last synced, next retry, last error), Waiting to upload (per outbox unit: action type, age, records,
  attempts, in flight vs. queued — `Outbox` gained `inFlightSeqs()` and `SyncSnapshot` an `inFlightSeqs`
  field so the panel can tell them apart) with Retry now, and Quarantined (Retry, Discard, Export JSON).
  Built as a list of `<section>`s so B7's Recovery/Recently deleted/Log are additions, not a restructure.
  Opened from `DevMenu`'s now-wired "Sync panel" item (pocketbase mode) and from the dialog's link.
- Stories: `SyncIssueIndicator` (none/one/several/project, a `Compact` mobile variant, and play functions
  for "renders nothing outside `SyncContext`" and "opening the panel replaces the dialog"),
  `SyncIssueDialog` (default/empty/compact, retry/discard-confirms/open-panel play functions), `SyncPanel`
  (Default/Pending/Quarantined/Offline/Compact, plus a highlight-scroll story), and `ItemsTask`'s
  `WithSyncIssue`/`WithSyncIssueCompact` (the click-stops-propagation behavior). Since none of this can run
  against a real engine in Storybook (SYNC_DESIGN.md says stories never start one), a `createFakeSyncEngine`
  (`src/sync/test/fakeEngine.ts`) drops a plain object shaped like `SyncEngine` — `subscribe`/`getSnapshot`
  plus the four `SyncActions`, cast through `unknown` — into `SyncContext.Provider`, with `syncFixtures.ts`
  building `OutboxUnit`/`QuarantineEntry` fixtures and `src/test/ModalHost.tsx` standing in for the slice of
  `AppContainer` that actually renders `useModal()`'s state through `ModalDialog`, so a play function has
  something to assert against.
- Deviations from §14.1: none functionally: the spec's "in flight or queued" needed the one addition to
  `SyncSnapshot` noted above, since nothing previously exposed the outbox's in-flight set outside the
  engine.

Step 8 (docs, this commit) is complete: `src/sync/README.md` and `CLAUDE.md` rewritten to describe the
code as built (module map, engine public API, React hooks, sync issue UI, running the integration tests,
recipes), and this file's §3/§8.4/§11/§13/§14 updated with the rate-limit-learning and auth-vs-ordinary-route
facts step 6 pinned. `ROADMAP.md`'s Status/Suggested-order updated to move B5b to Done and point Next at
B7/B6.

Open follow-ups from review: an unmigratable outbox is quarantined with a synthetic `seq: -1` entry holding
the raw value (**resolved in B7.4** — the panel labels it, offers Export/Discard, and hides Retry);
`toDayField` is duplicated in `scripts/export-fixtures.ts` and
`src/sync/mappers.ts` on purpose (the script runs without a build step); `onDataChange` is tested through a
Storybook play function (`src/state/ThingsProvider.stories.tsx`) because the unit project has no DOM —
`status.ts`'s hooks and `SyncedApp.tsx` are untested for the same reason (no DOM in the unit project, no
React Testing Library in this repo); `engine.ts` gained a `generation` counter in `start()`/`stop()` so a
React StrictMode mount → cleanup → mount can't leave a superseded engine instance's realtime subscriptions
running.
`outbox.ts` gained `rewriteCreateAsUpdate` (B5b.4) alongside the existing `rewriteTag`, for the §11
lost-response retry — the engine rewrites the _durable_ outbox unit, not just the one in-flight request,
so a later retry doesn't resend it as a `create` again.

**B7 checkpoint (2026-09-26): done.** Four commits (`B7.1`–`B7.4`), each ending with `mise run check` passing:

1. **Readable labels:** `panel/labels.ts`'s `describeAction`/`recordName`/`describeChangedRecords` — a short
   phrase per reducer action type (plus the synthetic `UNDO_DELETE`/`UNMIGRATABLE_OUTBOX`), and a task/
   project/tag's current name from `ThingsData` in place of `tasks/<id>`, falling back to the id for a
   purged/deleted record. The raw type stays behind a `<details>` disclosure.
2. **Recovery:** `SyncEngine.discardRecoverySlot`/`.dismissRecoveryBanner`, `RecoveryStore.
markBannerDismissed` (a `bannerDismissed?: boolean` added to `RecoverySlot`), `panel/recoveryDiff.ts`'s
   pure `diffRecoverySlot` (unit tested), and `RollbackBanner` (`src/components/RollbackBanner`) for
   §10.3 step 4's one-time notice.
3. **Recently deleted:** `recentlyDeleted.ts`'s `listRecentlyDeleted`/`buildUndoChanges` (§6.1's cascading
   rules, unit tested against a fake `pb`), `SyncEngine.listRecentlyDeleted`/`.undoDelete` (the latter
   enqueues `WireChange`s straight through the outbox — tombstone fields never enter `ThingsData`, so there's
   no reducer action to hook), and `RecentlyDeletedSection.tsx`, which fetches its own list since there's
   nothing to read from the snapshot. Integration test: Empty Trash on a project with tasks, then Undo,
   restores both on a second device (`sync.int.test.ts` #14).
4. **Log and quarantine display:** `LogSection.tsx` (the engine's last 200 events, Copy), and the
   Quarantined section now labels and specially handles the synthetic `seq: -1` unmigratable-outbox entry
   (Export/Discard, no Retry).

Deviations from this file as originally written: none functionally — a tag undo whose name was reused
(§6.1's third bullet) needed no special-casing at all, because it doesn't set `name` in its `WireChange`, so
`classifyError`'s `tagConflict` path (which looks for a _pending_ `name` to merge) finds none and falls
through to the ordinary quarantine path unchanged; the panel's existing Quarantined section already shows it.

**B6 checkpoint (2026-09-26): done.** Four commits (`B6.1`–`B6.4`), each ending with `mise run check` passing:

1. **`LoginScreen`** (`src/components/LoginScreen`): a full-screen (or, with its `overlay` prop, a blocking
   overlay) email + password form — Toverse name, inline error, busy state, Enter-to-submit (the browser's
   own form submission, no keydown handler needed), autofocus, and `autocomplete="username"`/
   `"current-password"`. Built from the app's existing CSS tokens (`login-screen.css`), no new visual
   language. `SyncPanel`'s `downloadJson` moved to a shared `panel/download.ts` for step 3 to reuse. Stories:
   Default, Error, Busy, `EnterSubmits` (a play test using `userEvent.keyboard`, since a bare `fireEvent
.keyDown` doesn't trigger a real browser's native form-submit-on-Enter the way `userEvent.type` does),
   Compact.
2. **Session state machine:** `SyncEngine` gains `logout()`, `logoutAndErase()` and `resumeAfterSignIn()`
   (§13/D8) — `logout`/`logoutAndErase` both tear down like `stop()` then relabel the resting phase
   `authRequired` (a deliberate simplification of the state-diagram's separate `signedOut` node: the same
   login prompt is correct whether the session ended on purpose or its token just expired), and
   `resumeAfterSignIn` re-runs `start()`. `SyncedApp` is rewritten: it renders `LoginScreen` full-screen only
   when no user is known at all; once a session is mounted, `SyncedInner` watches its own engine's phase via
   `useSyncExternalStore` (it provides `SyncContext`, so it can't also consume it via `useSyncStatus()` in
   the same subtree) and shows `LoginScreen overlay` whenever the phase is `authRequired`, without unmounting
   `ThingsProvider`/`ThingsApp`. Signing in as the same user calls `resumeAfterSignIn`; a different user is
   handed up to `SyncedApp`, which loads their own cache and remounts the session (`key={userId}`) for their
   own namespace. `useSyncActions()` gains `logout`/`logoutAndErase`. New `test/session.int.test.ts` (3
   integration tests against a real PocketBase): logout keeps the cache/outbox and `resumeAfterSignIn`
   flushes them back in as the same user; logout and erase deletes the whole per-user namespace; a
   different user gets its own separate namespace. Scenario 11b in `sync.int.test.ts` (B5b) already covered
   the "organic" path into `authRequired` from a revoked token, so this file doesn't repeat it.
3. **Log out / Log out and erase:** both live in `DevMenu`'s PocketBase mode for now, next to Sync panel —
   the owner will place them in the real UI later. Log out calls `engine.logout()` directly. Log out and
   erase warns first with a new `EraseWarningDialog` (`src/sync/panel/`) when the outbox or quarantine isn't
   empty — counts, Export JSON (outbox + quarantine), Cancel/Erase anyway — and erases immediately otherwise.
   `EraseWarningDialog` has full button-click story coverage in isolation; `DevMenu`'s own stories cover the
   "nothing pending" and "something pending, dialog shows with the right counts" paths. One thing worth
   flagging for later stories touching `useModal()`'s single shared modal slot: a "warn → cancel → reopen →
   confirm" story written as one multi-step interaction raced `ModalDialog`'s `AnimatePresence`-driven exit
   (the closed dialog hadn't fully unmounted before the reopen), so that story stops after the dialog first
   appears rather than actually reopening it — the Export/Cancel/Erase button behaviors themselves are
   already proven by `EraseWarningDialog`'s own isolated stories.
4. **Docs (this commit):** this file's §13/§16, `src/sync/README.md` (new §7 "Login and session handling",
   renumbering everything after it) and `CLAUDE.md`, and `ROADMAP.md` updated to match.

Deviations from this file as originally written: `logout()`/`logoutAndErase()` land on the engine's existing
`authRequired` phase rather than introducing the state diagram's separate `signedOut` resting state — see
point 2 above; functionally nothing in §13/D8 changes, since `authRequired` already means exactly "no valid
session, keep everything queued, show the login prompt".

**B5b steps.** Each step ends with `mise run check` passing and its own commit (`... (B5b.N)`), so work can
resume from the last commit:

1. **Lost-response retry:** a Go test pins the nested response for a create whose id already exists;
   `classifyError` gets a distinct kind for it and `batch.ts` a helper that turns those creates into updates
   (§11).
2. **Store contract:** `ThingsProvider` gets `onDataChange(data, origin)` (§15), with tests.
3. **Client, auth and test server:** `client.ts`, `auth.ts` (refresh schedule, 401 handling, dev auto-login),
   `test/pbServer.ts` (§17.2), and one smoke integration test.
4. **Engine:** `inbound.ts`, `resync.ts`, `tagMerge.ts`, `engine.ts` (§9, §10, §12, §14), plus meta, cache and
   recovery persistence, with unit tests for the state machine and resync (§17.1).
5. **App wiring:** `status.ts` (`SyncContext`, `useSyncStatus`, `useRecordSyncIssues`), `SyncedApp.tsx`, the
   `VITE_SYNC` switch in `main.tsx`, `.env.development`, and `DevMenu`'s `mode` prop (§5, §15).
6. **Integration tests:** the §17.2 scenarios against `test/pbServer.ts`.
7. **Sync issue UI (D16):** the caution icon, the details dialog, and the minimal sync panel (§14.1), with stories
   (including mobile variants, per CONVERSION_SPEC).
8. **Docs:** `src/sync/README.md` and `CLAUDE.md` rewritten to match the code; ROADMAP status.
   | V2-GC | **Deferred (v2, after production).** Tombstone garbage collection; see ROADMAP → Deferred tasks | Opus | I2 |

## 17. Test plan

### 17.1 Unit tests (Vitest)

| Area          | Cases                                                                                                                                                                                                                                                          |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| mappers       | round trip for every field of each collection; day-only dates at UTC noon; `null` ⇄ `""`; `projectId`/`tagIds` ⇄ `project`/`tags`; a record with `purgedAt` or tag `deletedAt` is a tombstone                                                                  |
| wire          | `delete` → tombstone update for tasks, projects, tags; `createdAt` and `kind` are never sent; Empty Trash on a project also purges its tasks, all with one `purgedAt`                                                                                          |
| coalescing    | create + updates → one create; updates merge, later wins; create + tombstone in one batch → nothing; tag, project, task create order; tombstones last                                                                                                          |
| limits        | > 200 sub-requests → whole units split across batches; one oversized unit splits by record; the per-collection create budget holds creates back                                                                                                                |
| **ordering**  | a single drag produces exactly one `update` with only `order`; reordering never renumbers; the overlay keeps a pending `order` over the server's; equal keys sort by `id` with plain comparison                                                                |
| overlay       | an echo arriving before the batch response doesn't revert a newer pending edit; a stale event (`updated` older than meta) is ignored; a pending tombstone hides a live server record; a pending create survives `replaceAll`; confirmed writes stop overlaying |
| errors        | classification of each row in §11 from real response bodies (copied from `backend/sync_behavior_test.go`); isolation finds the one failing unit among several; a quarantined unit leaves the pending map                                                       |
| tag merge     | the outbox is rewritten (`localId` → `existingId`, duplicates removed, the create dropped) and persisted before resending                                                                                                                                      |
| resync        | the probe detects `count-regressed` and `cursor-regressed` and saves a slot (at most 5); a delta uses the 30 s overlap; 24 h forces a full refetch; triggers during a run cause exactly one more run                                                           |
| persistence   | the outbox is awaited before a flush starts; the cache is written after the outbox; migrating an old outbox; an unmigratable outbox goes to quarantine; namespaces are per user                                                                                |
| state machine | every transition in §14; local edits are accepted in every state                                                                                                                                                                                               |
| backoff       | jitter stays within bounds; the 429 schedule; retries never exceed the budget                                                                                                                                                                                  |

### 17.2 Integration tests (Vitest against a real PocketBase)

`test/pbServer.ts` builds the backend binary once per run (`go build`, cached by source hash), starts it on a
random free port with a temp `PB_DATA_DIR`, creates users through the superuser API, and tears everything down.
Each test uses fresh engines with in-memory `KeyValueStore`s, so two engines act as two devices. Where a test needs
different limits (429s, a short token lifetime), it changes the settings through the superuser API. They run
under `npm test` and therefore `mise run check`.

1. First sign-in: a full load equals the seeded data; the cache and meta are written.
2. A local edit reaches the server, and a second engine sees it through realtime within 2 s.
3. **Own echo before the response:** a rapid A → B → C rename never shows B again after C.
4. **Offline on both:** edits on two engines while disconnected, including a reorder on each and a same-field
   edit; reconnect; both converge to the same `ThingsData`, with the last committed write winning each field.
5. **Empty Trash** on one engine; the other drops the items; the server keeps tombstones; the counts never drop.
6. **Duplicate tag names** created offline on both engines converge to one tag, with every item's `tags` pointing
   at it.
7. **Quarantine:** a write to another user's record id is quarantined with a 404, the rest of the outbox still
   flushes, and Retry and Discard behave.
8. **Rate limits:** with lowered limits, a burst of 150 creates drains without data loss, backing off on 429.
9. **Rollback:** copy `pb_data`, make changes, restore the copy; the next resync saves a recovery slot containing
   the lost changes, and the server's data wins.
10. **Reset:** reseeding while an engine is open behaves like a rollback, with no errors.
11. **Auth:** with a short token lifetime, refresh keeps the session alive; a revoked token leads to `authRequired`,
    the outbox is kept, and it flushes after signing in again.
12. **Crash safety:** abandon an engine right after an enqueue resolves; a new engine on the same store sends the
    write.
13. **Resume:** simulate a dead SSE connection (drop it server-side) plus a `visibilitychange`; the engine resyncs
    and picks up changes made meanwhile.

### 17.3 Two-device scenarios (I2, by hand)

Mac app and iPhone against production, per ROADMAP I2:

- realtime edits in both directions, including a drag on each
- airplane mode on both, edits on both (including the same task and a duplicate tag name), then reconnect
- Empty Trash on one device while the other is offline with an edit to a trashed task
- background the iPhone for more than 30 minutes, edit on the Mac, resume the iPhone
- let a token expire (or change the password) and sign back in with edits queued
- restore a server backup; both devices keep working, and the sync panel shows the recovery slot
