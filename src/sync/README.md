# `src/sync` — sync layer

> **Status: A5 (macOS) done.** Everything below is current code, including B6's login screen/session handling
> and A5's Tauri-backed storage on macOS (iOS's half of A5 waits on the deferred `A2`).
> The full design, decisions and test plan live in [`SYNC_DESIGN.md`](../../SYNC_DESIGN.md); this is a
> shorter, task-oriented tour that links there for depth.

## 1. What sync does

Sync keeps the in-memory store (`ThingsProvider`) and PocketBase in agreement across a user's devices, so an
edit made on one device shows up on the others within a second or two, even if a device was offline for hours
when it made it. See [SYNC_DESIGN §1](../../SYNC_DESIGN.md#1-goal) for the full goal.

Three rules hold it together ([SYNC_DESIGN §4](../../SYNC_DESIGN.md#4-architecture)):

1. **Local actions go out, remote actions come in, and they never cross.** Only local actions produce an
   `onLocalChange` event; `sync.*` actions never do, so nothing echoes.
2. **Everything inbound passes through the overlay.** A remote record is merged under this device's pending
   fields before the store ever sees it.
3. **The outbox is written before anything is sent.** A local change is durable once its unit is in the
   `KeyValueStore`.

## 2. Architecture

```mermaid
flowchart LR
  subgraph UI["React UI (src/components)"]
    direction TB
    U1["Task rows, editor, lists<br/>(click, type, drag)"]
    U2["Sidebar, action bar,<br/>popovers, sheets"]
    U3["Dev menu &rarr; sync panel<br/>SyncIssueIndicator &rarr; dialog"]
  end

  subgraph Hooks["Hooks (src/state/hooks.ts, src/sync/status.ts)"]
    direction TB
    H1["useThings()"]
    H2["useTaskEditor()"]
    H3["useItemSelector()"]
    H4["useSyncStatus() / useSyncSnapshot()<br/>useRecordSyncIssues() / useSyncActions()"]
  end

  subgraph Store["ThingsProvider (src/state)"]
    direction TB
    R["reducer"]
    D["diffThingsData(prev, next)"]
    S["sync / syncRef<br/>applyRemoteUpsert, applyRemoteDelete,<br/>replaceAll, mergeTag"]
  end

  subgraph Engine["SyncEngine (src/sync)"]
    direction TB
    OB["Outbox (units, coalesce)"]
    FL["Flusher (batch, budget, retry)"]
    OV["Overlay (rebase pending fields)"]
    IN["Inbound (realtime, stale guard)"]
    RS["Resync (probe, delta, full,<br/>rollback check)"]
    AU["Auth"]
  end

  subgraph Storage["Browser / device storage"]
    KV[("KeyValueStore<br/>IndexedDB (browser) or Tauri store (A5, macOS)<br/>keys: cache, outbox, meta,<br/>quarantine, recovery")]
    AS[("SDK auth store (token)")]
    LS[("localStorage snapshot (W1)<br/>local mode only, VITE_SYNC=local")]
  end

  subgraph PB["PocketBase (backend/)"]
    direction TB
    BA["POST /api/batch"]
    RL["Record list<br/>(list, probe, delta)"]
    RT["Realtime (SSE)"]
    DB[("SQLite: tags, projects, tasks")]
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
  RT -.->|create, update, delete| IN
  IN --> OV
  RS -->|fetch| RL
  RS --> OV
  OV -->|remote actions, never echo| S
  S --> R
  R -.->|onDataChange| KV
  R -.->|W1 fallback, local mode only| LS
  OB <--> KV
  RS <--> KV
  AU <--> AS
  FL -.->|status/snapshot| H4
```

This adapts [SYNC_DESIGN §4](../../SYNC_DESIGN.md#4-architecture)'s diagram; that section is the source of
truth if the two ever disagree.

## 3. Sequence diagrams

### 3a. A local edit going out

Includes the realtime echo, which can arrive before the batch response — the overlay ([§9](../../SYNC_DESIGN.md#9-inbound-and-the-rebase-overlay))
is what keeps that from clobbering a newer local edit.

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
  P-->>E: onLocalChange event
  E->>KV: append unit to outbox
  E->>E: debounce 500 ms, build coalesced batch
  E->>PB: POST batch
  PB->>PB: transaction commits
  PB-->>B: realtime update (may arrive first)
  PB-->>E: realtime echo (may arrive before the response)
  E->>E: overlay: pending fields win, nothing clobbered
  PB->>E: 200 plus records
  E->>KV: drop unit, record server "updated"
  B->>B: overlay, then applyRemoteUpsert
```

### 3b. Reconnect and resume

```mermaid
sequenceDiagram
  autonumber
  participant RT as Realtime (SSE)
  participant E as SyncEngine
  participant PB as PocketBase
  participant OV as Overlay
  participant FL as Flusher

  RT-->>E: PB_CONNECT
  E->>PB: probe each collection (count, max updated)
  alt count or cursor regressed
    E->>E: save recovery slot
    E->>PB: full refetch (all collections)
  else no cursor yet, or 24h since full sync
    E->>PB: full refetch (all collections)
  else
    E->>PB: delta (updated >= cursor - 30s)
  end
  PB-->>E: records
  E->>OV: applyServerRecord / replaceAll, overlaid with pending
  OV-->>E: store updated, meta and cursors rebuilt
  E->>FL: flush the outbox
```

Full detail: [SYNC_DESIGN §10](../../SYNC_DESIGN.md#10-resync-and-rollback-detection).

## 4. Modes

| Mode           | Started with                              | Data comes from                                                                                           | Persists to                                                   |
| -------------- | ----------------------------------------- | --------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------- |
| **Storybook**  | `npm run storybook`, `npm test`           | `src/fixtures/sampleData.ts`, in memory (`.storybook/preview.tsx`)                                        | nothing                                                       |
| **Local**      | `npm run dev` with `VITE_SYNC=local`      | the W1 snapshot in `localStorage`, falling back to the fixtures (`PersistedApp`)                          | `localStorage` key `toverse.snapshot`                         |
| **PocketBase** | `mise run dev` (also plain `npm run dev`) | PocketBase, through the engine (`SyncedApp`), after dev auto-login or a real sign-in (B6's `LoginScreen`) | PocketBase, plus the per-user cache/outbox in `KeyValueStore` |

`src/main.tsx` picks the root from `VITE_SYNC` (`.env.development` sets `pocketbase`; override to `local` in
a gitignored `.env.local` to fall back to W1's localStorage-only mode without a backend). See
[SYNC_DESIGN §5](../../SYNC_DESIGN.md#5-modes-and-sample-data).

## 5. Sample data

- **Storybook and local mode** both read straight from `src/fixtures/sampleData.ts` — Storybook via
  `.storybook/preview.tsx`, local mode as `PersistedApp`'s fallback the first time there's no saved snapshot
  (`src/persistence/load.ts`).
- **PocketBase mode:** `mise run seed` runs `scripts/export-fixtures.ts`, which maps `sampleData.ts` into
  PocketBase record shape (PocketBase-format ids, UTC-noon dates per DATA_MODEL §5.3/§5.4), writes it to a temp
  JSON file, then `mise.toml` runs `go run . seed` (`backend/seed.go`) against it. That creates the dev user
  `dev@toverse.test` (password documented in [`backend/CLAUDE.md`](../../backend/CLAUDE.md)) and upserts every
  tag/project/task as records owned by that user. The client never reads the fixtures directly in this mode —
  the data arrives from the server like any other sync.
- `mise run reset` deletes `PB_DATA_DIR` and reseeds. Any client left open sees the server's record counts and
  cursor jump backwards: the engine treats this exactly like a rollback ([SYNC_DESIGN §10.3](../../SYNC_DESIGN.md#103-rollback-detection-and-recovery))
  — it saves a **recovery slot** with the device's previous cache and outbox, then takes the fresh seed (server
  wins). That's expected in dev, not a bug.
- Dev builds still sign in automatically with `VITE_DEV_EMAIL`/`VITE_DEV_PASSWORD` from `.env.development`
  (the same local-only credential `mise run seed` creates), compiled only behind `import.meta.env.DEV`
  (`auth.ts`'s `devAutoLogin`) — so `mise run dev` keeps working unattended. Production builds never
  auto-login, and any dev build without those two env vars set (or where auto-login fails) falls through to
  B6's real `LoginScreen`, same as production.

## 6. The engine's public API

Constructed once per signed-in session (`SyncedApp` builds and starts one `SyncEngine` per mount):

- `start()` / `stop()` — load persisted state and connect; tear everything down (logout, unmount).
  StrictMode-safe: a mount → cleanup → mount in the same tick is handled by an internal generation counter.
- `onLocalChange(event)` — `ThingsProvider`'s hook: maps the diff to `WireChange`s and **awaits** the durable
  outbox write before returning (§4 rule 3).
- `onDataChange(data, origin)` — `ThingsProvider`'s other hook: debounces the cache write 250 ms, flushes
  immediately on `pagehide`.
- `resyncNow()` / `retryNow()` — manual triggers for the sync panel's "Resync now" / "Retry now".
- `retryQuarantined(seq)` / `discardQuarantined(seq)` — move a quarantined unit back to the outbox, or drop
  it for good.
- `discardRecoverySlot(id)` / `dismissRecoveryBanner(id)` (B7.2) — drop a recovery slot, or dismiss its
  one-time rollback banner (persisted per slot).
- `listRecentlyDeleted(now)` (B7.3) — tombstoned tasks/projects/tags from the last 24 h, fetched live from
  the server (tombstones never enter `ThingsData`, §6, so there's nothing to read locally).
- `undoDelete(collection, id)` (B7.3, §6.1) — enqueues the `WireChange`s to clear a tombstone directly
  through the outbox (this doesn't come from a reducer action, so it can't go through `onLocalChange`),
  including the cascading rules: undoing a project also restores the tasks purged with it; undoing a task
  whose project is still purged also restores the project.
- `logout()` (B6, §13/D8) — clears only the token; the outbox, cache, meta, quarantine and recovery slots
  are untouched. Tears everything down like `stop()`, then relabels the resting phase `authRequired` so the
  same login prompt shows whether the session ended on purpose or its token just expired.
- `logoutAndErase()` (B6, §13/D8) — also deletes this user's whole `toverse.sync.v1.<userId>.*` namespace.
  Callers (the dev menu) are responsible for warning first and offering an export when the outbox or
  quarantine isn't empty — this always erases unconditionally once called.
- `resumeAfterSignIn()` (B6, §13) — re-runs `start()` after signing back in as the **same** user (post
  `logout()`, or after the session fell into `authRequired` on its own from an expired/revoked token),
  resuming the untouched outbox in place. A **different** user gets their own namespace and their own
  engine instance instead — `SyncedApp` remounts rather than calling this (see §7 below).
- `subscribe(listener)` / `getSnapshot()` — the `useSyncExternalStore` seam `status.ts`'s hooks are built on.

### React hooks (`status.ts`)

`SyncContext` carries the running `SyncEngine`, or `null` in local mode / Storybook — every hook below
degrades to "nothing to show" / "do nothing" without one, so components never need to branch on which root
rendered them.

- `useSyncSnapshot(): SyncSnapshot | null` — the full snapshot (status, outbox, in-flight seqs, quarantine,
  recovery, log).
- `useSyncStatus(): SyncStatus | null` — just the `status` half (phase, pending, quarantined, recoveries,
  lastSyncedAt, nextRetryAt, lastError).
- `useRecordSyncIssues(collection, id): QuarantineEntry[]` — every quarantined unit touching that record;
  always `[]` outside a `SyncContext` or when nothing matches (a stable empty array, so it never trips a
  memoized row's equality check).
- `useSyncActions(): SyncActions` —
  `retryQuarantined`/`discardQuarantined`/`resyncNow`/`retryNow`/`discardRecoverySlot`/
  `dismissRecoveryBanner`/`listRecentlyDeleted`/`undoDelete`/`logout`/`logoutAndErase`, no-ops outside a
  `SyncContext`.

## 7. Login and session handling (B6, §13/D8)

- **`LoginScreen`** (`src/components/LoginScreen`) — a full-screen (or, with its `overlay` prop, a blocking
  overlay) email + password form: Toverse name, inline error, busy state, Enter-to-submit, autofocus, and
  the right `autocomplete` attributes. No signup and no password reset (ROADMAP's "Signups: only the owner"
  decision — accounts are created in the PocketBase admin UI).
- **`SyncedApp`** renders `LoginScreen` full-screen whenever no user is known at all (no auth-store record,
  no remembered `LAST_USER_KEY`, dev auto-login didn't run or failed). Signing in there calls
  `pb.collection('users').authWithPassword`, loads that user's cache, and mounts `SyncedInner` for them.
- Once a session is mounted, `SyncedInner` watches its own engine's phase (`useSyncExternalStore`, not
  `useSyncStatus()` — it's what _provides_ `SyncContext`, so it can't also consume it in the same subtree)
  and shows `LoginScreen overlay` on top of the still-mounted `ThingsApp` whenever the phase is
  `authRequired` — an expired/revoked token (§13's "Refresh fails... state authRequired"), or an explicit
  "Log out". Nothing is discarded: the cache and outbox live in `KeyValueStore`, untouched by phase changes.
- Signing in through that overlay as the **same** user calls `engine.resumeAfterSignIn()`, which re-runs
  `start()` and resumes the (unmodified) outbox in place. A **different** user is handed up to `SyncedApp`,
  which loads their own cache and remounts `SyncedInner` (`key={userId}`) for them — their own namespace,
  untouched by the previous user's data staying on the device (D8).
- **Log out / Log out and erase** (B6.3) live in Settings → Account (P5, PREFERENCES.md PR4), both through
  `useAccountActions` (`src/sync/panel/useAccountActions.tsx`). Log out closes the dialog and calls
  `engine.logout()`. Log out and erase warns first (`EraseWarningDialog`, `src/sync/panel/`) when the outbox or
  quarantine isn't empty, with Export JSON (outbox + quarantine) and Cancel/Erase anyway; with nothing pending
  it erases immediately. The dev menu no longer has them.

## 8. Storage platform selection (A5, macOS)

`src/sync/storage/factory.ts`'s `createStorage()` is the one place that picks a platform's `KeyValueStore` and
auth store, called once by `SyncedApp` before it constructs the PocketBase client:

- **Inside the Tauri shell** (`isTauri()` from `@tauri-apps/api/core` returns `true`): `TauriStore`
  (`storage/tauriStore.ts`) wraps `@tauri-apps/plugin-store`'s `Store`, opened with `autoSave: false` so this
  layer — not the plugin's own debounce — controls exactly when a write is durable; `set`/`delete` `await
store.save()` before resolving, the same "resolves once durable" contract `IndexedDbStore` upholds (§4 rule 3).
  `src/sync/tauriAuthStore.ts`'s `createTauriAuthStore` builds a PocketBase `AsyncAuthStore` over the same store
  file, under one non-namespaced key (`toverse.auth` — there's exactly one signed-in session per device, unlike
  the per-user `syncKey`s in §7 below) so the token survives quitting the app; it restores a previously-saved
  token/record _synchronously relative to the async function's own resolution_ (not raced against
  `AsyncAuthStore`'s own internal save queue) so `SyncedApp.boot()` can read `pb.authStore.record?.id`
  immediately after `createStorage()` resolves, without a network round-trip.
- **In a plain browser tab**: `IndexedDbStore` + the SDK's default `LocalAuthStore` — unchanged from before A5.
- One store file, `sync.json`, in the app's data directory holds every signed-in user's namespaced keys plus
  `toverse.auth` and `toverse.sync.lastUser` — see `src-tauri/CLAUDE.md`'s "Storage (A5)" section for exactly
  where that file lives and how to inspect or clear it.
- `storeContract.ts`'s shared behavior suite (§9's module map) runs against `TauriStore` too
  (`storage/tauriStore.test.ts`, mocking `@tauri-apps/plugin-store` — there's no real Tauri runtime in Vitest),
  alongside a test that `set`/`delete` don't resolve before the mocked `save()` does.

## 9. Sync issue UI and the sync panel (D16, §14.1)

- **`SyncIssueIndicator`** (`src/components/SyncIssueIndicator`) — a yellow caution icon in a task/project
  row (`TaskInfo`, `ItemsProject`) and the project header (`ProjectForm`) when `useRecordSyncIssues` returns
  at least one entry for that record. Renders nothing in Storybook's default stories or local mode (no
  `SyncContext`there). Clicking it opens `SyncIssueDialog` in a `ModalDialog`.
- **`SyncIssueDialog`** (`src/components/SyncIssueDialog`) — per quarantined unit touching the record: the
  action type, when it was queued (relative + absolute), the error (kind/status/code/message/field), and the
  fields it tried to send. Actions: **Retry**, **Discard** (confirms first — it drops the user's own edit for
  good, `sync/panel/ConfirmDiscardButton.tsx`), and **Open sync panel** (closes the dialog, opens the panel
  scrolled to that unit).
- **`SyncPanel`** (`src/sync/panel/SyncPanel.tsx`) — opened from `DevMenu`'s "Sync panel" item (PocketBase
  mode) or from the dialog's link. Six sections, each an independent `<section>` (B7 added the last three
  without restructuring the first): **Status** (phase, last synced, next retry, last error), **Waiting to
  upload** (each outbox unit: action label, age, records/fields touched, attempts, in flight vs. queued,
  plus "Retry now"), **Quarantined** (each unit's error, the fields it tried to send,
  Retry/Discard/Export JSON — the one exception is the synthetic `seq: -1` entry for an outbox that failed
  to load/migrate, which only offers Export/Discard, never Retry), **Recently deleted**
  (`RecentlyDeletedSection.tsx`, B7.3 — fetches its own list from `listRecentlyDeleted()` since tombstones
  never enter `ThingsData`; **Undo** per record), **Recovery** (B7.2 — each slot's reason/when/counts, plus
  `recoveryDiff.ts`'s pure diff of which records in the slot are missing from or differ from the current
  data, Export JSON, Discard), and **Log** (`LogSection.tsx`, B7.4 — the last 200 engine events, newest
  first, with Copy). See [SYNC_DESIGN §14](../../SYNC_DESIGN.md#14-engine-state-machine-and-status)'s full
  table.
- **Readable labels** (`panel/labels.ts`, B7.1): `describeAction` maps a reducer action type (or a
  synthetic one this layer adds, like `UNDO_DELETE`) to a short phrase, and `recordName`/
  `describeChangedRecords` look up a task/project/tag's current name in `ThingsData` (falling back to the
  id for a purged/deleted record). The raw action type stays available behind a `<details>` disclosure.
- **`RollbackBanner`** (`src/components/RollbackBanner`, B7.2) — a small dismissable notice in PocketBase
  mode when a rollback recovery slot's banner hasn't been dismissed yet (SYNC_DESIGN §10.3 step 4), linking
  to the panel's Recovery section. Dismissal is persisted per slot (`RecoveryStore.markBannerDismissed`).
- Stories can't run against a real engine (nothing here starts a `SyncEngine` in Storybook) — they drop a
  `createFakeSyncEngine` (`src/sync/test/fakeEngine.ts`, a plain object shaped like `SyncEngine`) into
  `SyncContext.Provider`, with `src/sync/test/syncFixtures.ts` building `OutboxUnit`/`QuarantineEntry`/
  `RecoverySlot`/`RecentlyDeletedEntry`/log fixtures.

## 10. Module map

| Module                             | Purpose                                                                                                                                                                                                                                                       |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `README.md`                        | this file                                                                                                                                                                                                                                                     |
| `CLAUDE.md`                        | area guide for agents working in this directory                                                                                                                                                                                                               |
| `pb-types.ts`                      | generated by `mise run typegen`, never hand-edited                                                                                                                                                                                                            |
| `types.ts`                         | shared types: `WireChange`, `OutboxUnit`, `MetaState`, `SyncError`, etc. (§7, §11)                                                                                                                                                                            |
| `client.ts`                        | the PocketBase SDK instance: `VITE_PB_URL`, `autoCancellation(false)`, injectable auth store                                                                                                                                                                  |
| `collections.ts`                   | P3: the collection registry, the one list of synced collections (shape, `toClient`, tombstone field, create rank); every module below iterates it                                                                                                             |
| `mappers.ts`                       | record ⇄ client (DATA_MODEL §5.3–5.4), including the `user_settings` select mappings                                                                                                                                                                          |
| `wire.ts`                          | `Change[]` → `WireChange[]` (field mapping + tombstone translation)                                                                                                                                                                                           |
| `outbox.ts`                        | `OutboxUnit` persistence, pending map, tag-merge / create-as-update rewrites, in-flight tracking                                                                                                                                                              |
| `batch.ts`                         | coalesce, order, split; build the SDK batch; parse/classify responses                                                                                                                                                                                         |
| `budget.ts`                        | token buckets and backoff with jitter; learns a lower per-collection limit from a nested 429 (§8.4, §11)                                                                                                                                                      |
| `overlay.ts`                       | `pendingFields`, `applyServerRecord`, `replaceAll` overlay                                                                                                                                                                                                    |
| `inbound.ts`                       | realtime subscriptions (one `subscribe('*')` per collection), `PB_CONNECT`, resync-aware event buffering                                                                                                                                                      |
| `resync.ts`                        | triggers, probe, delta, full, rollback detection, recovery slots                                                                                                                                                                                              |
| `recentlyDeleted.ts`               | B7.3: `listRecentlyDeleted` (live server query), `buildUndoChanges` (§6.1's cascading undo rules)                                                                                                                                                             |
| `tagMerge.ts`                      | duplicate tag name resolution ([§12](../../SYNC_DESIGN.md#12-duplicate-tag-names)) — the outbox-rewrite half lives in `outbox.ts`'s `rewriteTag`                                                                                                              |
| `auth.ts`                          | refresh schedule, one-shot 401 handling, dev auto-login                                                                                                                                                                                                       |
| `engine.ts`                        | `SyncEngine`: the state machine, the flush loop, wires every module together; B6 adds `logout`/`logoutAndErase`/`resumeAfterSignIn`                                                                                                                           |
| `persist.ts`                       | persisted engine state (§7): `MetaStore`, `CacheStore`, `RecoveryStore` — meta/cursors, the merged-data cache, rollback recovery slots                                                                                                                        |
| `status.ts`                        | `SyncContext` and the React hooks: `useSyncSnapshot`, `useSyncStatus`, `useRecordSyncIssues`, `useSyncActions`                                                                                                                                                |
| `SyncedApp.tsx`                    | the PocketBase-mode root (counterpart of `PersistedApp`): boots from the last user's cache, dev auto-login or `LoginScreen`, an `authRequired` login overlay (B6), constructs and starts the engine                                                           |
| `storage/types.ts`                 | `KeyValueStore` interface, `syncKey`/`LAST_USER_KEY`                                                                                                                                                                                                          |
| `storage/indexedDb.ts`             | browser implementation                                                                                                                                                                                                                                        |
| `storage/tauriStore.ts`            | A5: `tauri-plugin-store`-backed implementation, one file (`sync.json`) in the app data dir                                                                                                                                                                    |
| `storage/memory.ts`                | test implementation                                                                                                                                                                                                                                           |
| `storage/storeContract.ts`         | the shared `KeyValueStore` behavior suite, run against all three implementations above                                                                                                                                                                        |
| `storage/factory.ts`               | A5: `createStorage()` — `isTauri()`-based platform selection (§8)                                                                                                                                                                                             |
| `tauriAuthStore.ts`                | A5: `createTauriAuthStore` — a PocketBase `AsyncAuthStore` backed by `storage/tauriStore.ts` (§8)                                                                                                                                                             |
| `panel/SyncPanel.tsx`              | the full sync panel UI and stories (§14, §14.1): Status, Waiting to upload, Quarantined, Recently deleted, Recovery, Log                                                                                                                                      |
| `panel/EraseWarningDialog.tsx`     | B6.3: the "Log out and erase" warning (unsent/failed counts, Export JSON, Cancel/Erase anyway)                                                                                                                                                                |
| `panel/useAccountActions.tsx`      | P5: `useAccountActions()`, the one Log out / Log out and erase implementation (warning included) used by Settings → Account                                                                                                                                   |
| `panel/download.ts`                | shared "download a JSON file" helper, used by the panel's Export JSON actions and `EraseWarningDialog`'s                                                                                                                                                      |
| `panel/labels.ts`                  | B7.1: `describeAction`/`recordName`/`describeChangedRecords` — readable action phrases and record names                                                                                                                                                       |
| `panel/recoveryDiff.ts`            | B7.2: `diffRecoverySlot` — pure diff of a recovery slot's data against the current `ThingsData`                                                                                                                                                               |
| `panel/RecentlyDeletedSection.tsx` | B7.3: fetches and renders the last 24h of tombstones, with Undo                                                                                                                                                                                               |
| `panel/LogSection.tsx`             | B7.4: the engine's last 200 log entries, with Copy                                                                                                                                                                                                            |
| `panel/ConfirmDiscardButton.tsx`   | shared "discard needs confirmation" button (panel + `SyncIssueDialog`)                                                                                                                                                                                        |
| `panel/format.ts`                  | shared display formatting: relative/absolute timestamps, readable field values                                                                                                                                                                                |
| `test/pbServer.ts`                 | starts a real PocketBase on a random free port for integration tests, from the binary `test/backendBinary.ts` builds (once per run, via `test/globalSetup.ts`; cached by a hash of its Go sources)                                                            |
| `test/harness.ts`                  | `Device` — a headless stand-in for `ThingsProvider` that drives a real `SyncEngine`; `waitFor` for polling convergence in real time                                                                                                                           |
| `test/fakeEngine.ts`               | `createFakeSyncEngine` — a fixed-snapshot `SyncEngine` stand-in for stories/dialog tests, never a real engine                                                                                                                                                 |
| `test/syncFixtures.ts`             | `OutboxUnit`/`QuarantineEntry`/`SyncError` fixture builders, paired with `fakeEngine.ts`                                                                                                                                                                      |
| `test/*.int.test.ts`               | integration tests against `pbServer.ts` (`smoke.int.test.ts`, `sync.int.test.ts`'s §17.2 scenarios plus B7.3's Undo scenario, `matrix.int.test.ts`'s commitments and matrix drops on two engines, `preferences.int.test.ts`'s `user_settings` on two engines) |

## 11. Running the integration tests

`test/*.int.test.ts` form Vitest's `integration` project: run them with `npm run test:int` (or
`mise run check:full`). `npm test` and `mise run check` leave them out to stay fast; CI's `integration` job
runs them on every pull request and on `main`. Before any test file starts, the project's `globalSetup`
(`test/globalSetup.ts` → `test/backendBinary.ts`) builds the Go backend binary once, outside every test
timeout: a cold build (fresh CI runner, empty Go cache) can take over a minute. After that, `pbServer.ts`
reuses the cached build (keyed by a hash of `backend/`'s Go sources) unless something in `backend/` changed. Each test starts its own
PocketBase on a random free port with a temp `--dir`, so it runs fine alongside `mise run dev`/`mise run
backend` and other agents' worktrees without colliding, and creates its own users through the superuser API
— never against the committed dev seed. The integration scenarios take roughly 30–40 s.

## 12. Recipes

- **Watch sync happen:** run `mise run dev`, open the app in two browser tabs side by side, edit a task in
  one and watch it appear in the other within a second or two.
- **Inspect pending and quarantined data:** open the dev menu (bottom corner, dev builds only) → **Sync
  panel**. "Waiting to upload" lists outbox units with their age and in-flight/queued state; "Quarantined"
  lists permanently-failed writes with their error, Retry/Discard/Export JSON.
- **Simulate offline:** use the browser devtools' network throttling ("Offline"), or toggle Wi-Fi. Local
  edits keep working and queue in the outbox; the sync panel's Status section shows the `offline` phase.
- **After `mise run reset`:** expect the engine to detect a rollback on any client left open — it saves a
  recovery slot (with the device's previous cache and outbox) before taking the fresh seed, then takes the
  fresh seed (server wins). A rollback banner appears once, linking to the panel's **Recovery** section,
  which lists the slot's reason/counts and which records in it are missing from or differ from the current
  data (Export JSON, Discard).
- **Try Undo:** empty the Trash on a project with tasks (or delete a tag), open the sync panel's **Recently
  deleted** section, and click Undo — the project (and the tasks purged with it) come back, live, on every
  open device.

## 12a. The collection registry (P3)

`collections.ts` is the single list of synced collections: `tasks`, `projects`, `tags` and the `user_settings`
singleton. Each entry says its `shape` (`'records'`, an array by id on `ThingsData`, or `'singleton'`), its
`toClient` mapper, its `tombstoneField` (`purgedAt`, `deletedAt`, or `null` for a collection whose records are
never deleted) and its `createRank` (tags before projects before tasks; `null` for a collection a client never
creates). Realtime, the resync probe, full and delta resync, rollback counts, the rate budget, batch ordering,
tombstone detection and the overlay all iterate or ask the registry, so none of them keeps its own list.

`user_settings` is the first singleton: one server-created record per user whose id is the user's id, mirrored
as `ThingsData.settings`. The client addresses it with the placeholder id `SETTINGS_ID` (`src/state/diff.ts`),
and `toWireChanges` rewrites that to the signed-in user's id, so everything downstream sees an ordinary update.
It is never created or deleted by the client.

**Adding a collection** is the checklist in [PREFERENCES.md §6](../../PREFERENCES.md#6-pattern-adding-a-synced-collection):
schema, client model, field keys and diff, reducer, mappers, then one entry in `collections.ts`, a two-engine
integration test and the docs. `Collection` in `src/state/diff.ts` must list it too, and TypeScript then
points at every `Record<Collection, …>` that needs a value.

## 13. Invariants

- `order` is a lexicographic fractional-index string, compared with plain `<`/`>` — **never** `localeCompare`
  ([DATA_MODEL §3.3](../../DATA_MODEL.md#33-ordering)).
- A drag syncs as exactly **one** record update, never a full renumbering.
- Sync never rewrites keys: no path generates, renumbers or overwrites an `order` value that wasn't the one the
  user (or another device) set.
- No client hard-deletes anything — every delete is a tombstone update
  ([SYNC_DESIGN §6](../../SYNC_DESIGN.md#6-tombstones-every-delete-is-soft)).
- The outbox is written (durably) before anything is sent over the network.
- Everything inbound — realtime, resync, or a batch response — goes through the overlay before the store sees it.
- A revoked/stale token does **not** 401 on an ordinary collection route — PocketBase's auth-loading
  middleware just proceeds unauthenticated, so the write fails as an opaque denied rule instead. The engine
  runs one `authRefresh()` before quarantining a `permanent` error, to tell a genuinely foreign record apart
  from its own write stuck behind a dead session ([SYNC_DESIGN §11](../../SYNC_DESIGN.md#11-errors-and-retry), §13).
- **Never hand-edit `pb-types.ts`.** It's regenerated by `mise run typegen`; `mise run check` fails if it drifts.
