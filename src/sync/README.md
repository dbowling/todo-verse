# `src/sync` — sync layer

> **Status: B5a (pure modules) done.** The module map in [§8](#8-module-map) below is current for what B5a built:
> `types.ts`, `mappers.ts`, `wire.ts`, `outbox.ts`, `batch.ts`, `budget.ts`, `overlay.ts` and
> `storage/{types,memory,indexedDb}.ts` exist and are unit-tested, alongside `pb-types.ts`. Nothing is wired up
> yet — no `client.ts`, no engine, no realtime, no resync, no auth, no React, no sync panel — so the architecture
> diagram, sequence diagrams and recipes in the rest of this file are still the **B5b**/**B7** design, not
> current behavior; every module and command still tagged _(planned)_ below is not yet built. This file and
> `CLAUDE.md` will be updated again to match the code as of B5b. The full design, decisions and test plan live in
> [`SYNC_DESIGN.md`](../../SYNC_DESIGN.md); this is a shorter, task-oriented tour that links there for depth.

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

## 2. Architecture _(planned)_

```mermaid
flowchart LR
  subgraph UI["React UI (src/components)"]
    direction TB
    U1["Task rows, editor, lists<br/>(click, type, drag)"]
    U2["Sidebar, action bar,<br/>popovers, sheets"]
    U3["Dev menu &rarr; sync panel"]
  end

  subgraph Hooks["Hooks (src/state/hooks.ts, src/sync)"]
    direction TB
    H1["useThings()"]
    H2["useTaskEditor()"]
    H3["useItemSelector()"]
    H4["useSyncStatus() (planned, B7)"]
  end

  subgraph Store["ThingsProvider (src/state, exists today)"]
    direction TB
    R["reducer"]
    D["diffThingsData(prev, next)"]
    S["sync / syncRef<br/>applyRemoteUpsert, applyRemoteDelete,<br/>replaceAll, mergeTag"]
  end

  subgraph Engine["SyncEngine (src/sync, planned)"]
    direction TB
    OB["Outbox (units, coalesce)"]
    FL["Flusher (batch, budget, retry)"]
    OV["Overlay (rebase pending fields)"]
    IN["Inbound (realtime, stale guard)"]
    RS["Resync (probe, delta, full,<br/>rollback check)"]
    AU["Auth"]
  end

  subgraph Storage["Browser / device storage"]
    KV[("KeyValueStore (planned)<br/>IndexedDB now, Tauri store in A5<br/>keys: cache, outbox, meta,<br/>quarantine, recovery")]
    AS[("SDK auth store (token)")]
    LS[("localStorage snapshot (W1, exists)<br/>local mode only")]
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
  FL -.->|status| H4
```

This adapts [SYNC_DESIGN §4](../../SYNC_DESIGN.md#4-architecture)'s diagram; that section is the source of
truth if the two ever disagree.

## 3. Sequence diagrams _(planned)_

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

| Mode           | Started with                                     | Data comes from                                                                                | Persists to                                                               |
| -------------- | ------------------------------------------------ | ---------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| **Storybook**  | `npm run storybook`, `npm test`                  | `src/fixtures/sampleData.ts`, in memory (`.storybook/preview.tsx`)                             | nothing                                                                   |
| **Local**      | `npm run dev` with `VITE_SYNC=local` _(planned)_ | the W1 snapshot in `localStorage`, falling back to the fixtures (`PersistedApp`, exists today) | `localStorage` key `toverse.snapshot`                                     |
| **PocketBase** | `mise run dev`                                   | PocketBase, through the engine (`SyncedApp`, planned), after sign-in                           | PocketBase, plus the per-user cache/outbox in `KeyValueStore` _(planned)_ |

Today `src/main.tsx` always renders `PersistedApp` (local/W1 mode) — the `VITE_SYNC` switch and `SyncedApp` root
land in B5b. See [SYNC_DESIGN §5](../../SYNC_DESIGN.md#5-modes-and-sample-data).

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
- Until B6 ships a login screen, dev builds sign in automatically with `VITE_DEV_EMAIL`/`VITE_DEV_PASSWORD` from
  `.env.development` (the same local-only credential `mise run seed` creates), compiled only behind
  `import.meta.env.DEV`.

## 6. Recipes

- **Watch sync happen:** run `mise run dev`, open the app in two browser tabs side by side, edit a task in one
  and watch it appear in the other within a second or two.
- **Inspect pending, quarantined and recovery data:** open the dev menu → **Sync panel** _(planned, B7)_. It
  lists outbox units waiting to upload, quarantined writes with their errors, and recovery slots with what they
  contain. See [SYNC_DESIGN §14](../../SYNC_DESIGN.md#14-engine-state-machine-and-status).
- **Simulate offline:** use the browser devtools' network throttling ("Offline"), or toggle Wi-Fi. Local edits
  keep working and queue in the outbox; the sync panel's Status section shows the `offline` phase.
- **After `mise run reset`:** expect a one-time recovery notice on any client that was open. Check the sync
  panel's Recovery section if you need anything that was queued but not yet confirmed before the reset.

## 7. Invariants

- `order` is a lexicographic fractional-index string, compared with plain `<`/`>` — **never** `localeCompare`
  ([DATA_MODEL §3.3](../../DATA_MODEL.md#33-ordering)).
- A drag syncs as exactly **one** record update, never a full renumbering.
- Sync never rewrites keys: no path generates, renumbers or overwrites an `order` value that wasn't the one the
  user (or another device) set.
- No client hard-deletes anything — every delete is a tombstone update
  ([SYNC_DESIGN §6](../../SYNC_DESIGN.md#6-tombstones-every-delete-is-soft)).
- The outbox is written (durably) before anything is sent over the network.
- Everything inbound — realtime, resync, or a batch response — goes through the overlay before the store sees it.
- **Never hand-edit `pb-types.ts`.** It's regenerated by `mise run typegen`; `mise run check` fails if it drifts.

## 8. Module map

From [SYNC_DESIGN §15](../../SYNC_DESIGN.md#15-module-layout-and-interfaces). Everything marked `exists` below
was built in B5a (pure modules, no I/O beyond the storage implementations and the thin SDK adapter in
`batch.ts`) and has unit tests; everything marked `planned` is B5b/B7.

| Module                 | Status  | Purpose                                                                                                                                                  |
| ---------------------- | ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `README.md`            | exists  | this file                                                                                                                                                |
| `CLAUDE.md`            | exists  | area guide for agents working in this directory                                                                                                          |
| `pb-types.ts`          | exists  | generated by `mise run typegen`, never hand-edited                                                                                                       |
| `types.ts`             | exists  | shared types: `WireChange`, `OutboxUnit`, `MetaState`, `SyncError`, etc. (§7, §11)                                                                       |
| `client.ts`            | planned | PocketBase instance: `VITE_PB_URL`, `autoCancellation(false)`, auth store                                                                                |
| `mappers.ts`           | exists  | record ⇄ client (DATA_MODEL §5.3–5.4), tombstone detection                                                                                               |
| `wire.ts`              | exists  | `Change[]` → `WireChange[]` (field mapping + tombstone translation)                                                                                      |
| `outbox.ts`            | exists  | `OutboxUnit` persistence, pending map, tag-merge rewrite                                                                                                 |
| `batch.ts`             | exists  | coalesce, order, split; build the SDK batch; parse/classify responses                                                                                    |
| `budget.ts`            | exists  | token buckets and backoff with jitter                                                                                                                    |
| `overlay.ts`           | exists  | `pendingFields`, `applyServerRecord`, `replaceAll` overlay                                                                                               |
| `inbound.ts`           | planned | realtime subscriptions, event buffer                                                                                                                     |
| `resync.ts`            | planned | triggers, probe, delta, full, rollback detection, recovery slots                                                                                         |
| `tagMerge.ts`          | planned | duplicate tag name resolution ([§12](../../SYNC_DESIGN.md#12-duplicate-tag-names)) — the outbox-rewrite half already lives in `outbox.ts`'s `rewriteTag` |
| `auth.ts`              | planned | refresh schedule, 401 handling, dev auto-login                                                                                                           |
| `engine.ts`            | planned | `SyncEngine`: the state machine, wires everything together                                                                                               |
| `status.ts`            | planned | `SyncContext`, `useSyncStatus()`                                                                                                                         |
| `SyncedApp.tsx`        | planned | the PocketBase-mode root (counterpart of `PersistedApp`)                                                                                                 |
| `storage/types.ts`     | exists  | `KeyValueStore` interface, `syncKey`/`LAST_USER_KEY`                                                                                                     |
| `storage/indexedDb.ts` | exists  | browser implementation                                                                                                                                   |
| `storage/memory.ts`    | exists  | test implementation                                                                                                                                      |
| `panel/SyncPanel.tsx`  | planned | the sync panel UI and stories (B7)                                                                                                                       |
| `test/pbServer.ts`     | planned | starts a real PocketBase on a random free port for integration tests                                                                                     |
| `test/*.int.test.ts`   | planned | integration tests against that server                                                                                                                    |
