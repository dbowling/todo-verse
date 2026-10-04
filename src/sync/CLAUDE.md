# src/sync/CLAUDE.md

The sync engine for **Toverse**: keeps `ThingsProvider` and PocketBase in agreement across devices. Read the root
`CLAUDE.md` first.

**Status: A5 (macOS) done.** `engine.ts`, `inbound.ts`, `resync.ts`, `recentlyDeleted.ts`, `tagMerge.ts`, `auth.ts`,
`persist.ts`, `status.ts`, `SyncedApp.tsx`, the `VITE_SYNC` switch, and the full sync panel + per-record sync
issue UI (`panel/`, `SyncIssueIndicator`, `SyncIssueDialog`, `RollbackBanner`) are all built and wired into
the app, alongside the B5a pure modules (`types.ts`, `mappers.ts`, `wire.ts`, `outbox.ts`, `batch.ts`,
`budget.ts`, `overlay.ts`, `storage/`). `test/pbServer.ts` + `test/sync.int.test.ts` + `test/session.int.test.ts`
cover the engine against a real PocketBase, including B7.3's Undo scenario and B6's logout/erase/resume.
B6 replaced the dev auto-login with a real login screen (`src/components/LoginScreen`) and session handling
(`SyncEngine.logout`/`logoutAndErase`/`resumeAfterSignIn`, `SyncedApp`'s `authRequired` overlay, §13/D8) —
dev auto-login still runs first in dev builds, falling through to the login screen if it isn't configured or
fails. A5 added the Tauri-backed `KeyValueStore` (`storage/tauriStore.ts`, on `tauri-plugin-store`) and a
matching PocketBase auth store (`tauriAuthStore.ts`), selected by `storage/factory.ts`'s `createStorage()` —
read `src/sync/README.md` §8 for how platform selection works, and `src-tauri/CLAUDE.md`'s "Storage (A5)"
section for where the store file lives and how to inspect/clear it. This was the macOS half only — A5's iOS
half waits on the deferred `A2` (no iOS Tauri target exists yet to verify against). The roadmap's next task is
**Integration** (see `ROADMAP.md`).

## Read `SYNC_DESIGN.md` first

It is the source of truth for this directory; where it disagrees with `DATA_MODEL.md` §6 about adapter behavior,
`SYNC_DESIGN.md` wins. Read the section(s) that match what you're touching:

| Touching…                                  | Read                                                |
| ------------------------------------------ | --------------------------------------------------- |
| outbox, coalescing, flush, rate limits     | §8 (Outbound), §3 (Constraints, rate limits)        |
| inbound records, realtime, the overlay     | §9 (Inbound and the rebase overlay)                 |
| resync, rollback, recovery slots           | §10 (Resync and rollback detection)                 |
| error handling, retry, quarantine          | §11 (Errors and retry), §3 (Constraints, batch API) |
| duplicate tag names / tag merge            | §12                                                 |
| auth, login, token refresh                 | §13 (Auth lifecycle)                                |
| engine states, `useSyncStatus`, sync panel | §14 (Engine state machine and status)               |
| module boundaries, `KeyValueStore`         | §15 (Module layout and interfaces)                  |
| anything touching tombstones/deletes       | §6 (Tombstones), plus `DATA_MODEL.md` §3.4          |
| ordering                                   | §8.5, `DATA_MODEL.md` §3.3                          |

## Hard rules

- **MUST** write the outbox unit durably before sending anything over the network (§4 rule 3, §7).
- **MUST** pass every inbound record — realtime, resync, or a batch response — through the overlay
  (`applyServerRecord`) before it reaches the store (§4 rule 2, §9). Never call `sync.applyRemoteUpsert` /
  `applyRemoteDelete` / `replaceAll` directly from a transport handler.
- **NEVER** let a `sync.*` (remote) action produce an `onLocalChange` event — that would echo a remote change
  back out as if it were local (§4 rule 1; `REMOTE_ACTION_TYPES` in `src/state/reducer.ts` is what makes this
  true today and must stay true).
- **NEVER** hard-delete a record from the client. Every delete — Empty Trash, tag delete, tag merge — becomes a
  tombstone update (`purgedAt` / tag `deletedAt`); see §6. Tombstone fields are **server-only**: they never enter
  `ThingsData` or the reducer, the translation lives entirely in the mappers (`wire.ts` in, `mappers.ts` /
  `overlay.ts` out).
- **NEVER** generate, rewrite or renumber an `order` key anywhere in this layer. Coalescing merges it like any
  other field (last write wins); the overlay keeps a pending `order` over a server one. Compare `order` with
  plain `<`/`>`, never `localeCompare` (`DATA_MODEL.md` §3.3).
- **MUST** keep a drag syncing as exactly one record update (§8.5) — never expand a reorder into per-item writes.
- **NEVER** hand-edit `pb-types.ts`. Regenerate with `mise run typegen`; `mise run check` fails on drift.
- **MUST NOT** touch `src/state` beyond the contract in §15: `ThingsSync`, `LocalChangeEvent`, `onLocalChange`,
  `syncRef`, `onDataChange`. Everything else in `src/state` is someone else's contract — extend it there, in a
  data-model-change commit (see below), not by reaching in from `src/sync`.
- **MUST** run one `authRefresh()` before quarantining a `permanent` error (nested 400/403/404 with nothing
  else to branch on). PocketBase's auth-loading middleware doesn't hard-401 a stale/revoked token on an
  ordinary collection route — it just proceeds unauthenticated — so a token another device invalidated (a
  password change, §13) makes this device's _own_ write fail exactly like a genuinely foreign record would.
  `authRefresh()` _does_ 401 a stale token outright, so it's the only reliable way to tell the two apart:
  `authRequired` leaves the unit queued and surfaces sign-in; only a still-authenticated request proceeds to
  isolation/quarantine. See `engine.ts`'s `handleSendError`'s `permanent` case.
- **MUST** feed a nested 429's `subRequestIndex` back into `RateBudget.recordRateLimited` (`budget.ts`,
  called from `engine.ts`'s `learnFromRateLimit`) before retrying, so the next batch is sized to what the
  server actually allowed instead of resending the identical oversized batch forever. See §8.4/§11.

## The collection registry

`collections.ts` is the one list of synced collections (PREFERENCES.md PE9). **Never** add a hard-coded
`['tasks', 'projects', 'tags']` list or a per-collection `if` to resync, inbound, budget, batch, outbox, overlay
or the mappers: iterate `SYNCED_COLLECTIONS` or ask the registry (`tombstoneFieldOf`, `isTombstone`,
`toClientRecord`, `CREATE_ORDER`, `TOMBSTONE_ORDER`, `emptyCounts`). `user_settings` is the first singleton: the
server creates its one record per user (id = the user's id), the client only updates it, through the
`SETTINGS_ID` placeholder that `wire.ts` rewrites to the user id. `recentlyDeleted.ts` and `tagMerge.ts` are
collection-specific by nature and stay outside it.

**Adding a collection** follows [PREFERENCES.md §6](../../PREFERENCES.md#6-pattern-adding-a-synced-collection)
(schema, client model, field keys and diff, reducer, mappers, a registry entry, a two-engine integration test,
docs). Add the name to `Collection` in `src/state/diff.ts` first and let the typechecker list what else needs it.

## Commands

| Command            | When                                                                                                                                                                                                       |
| ------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mise run check`   | Before reporting any task in this directory done — typecheck, unit/story tests, format, backend tests, typegen drift                                                                                       |
| `npm test`         | Unit tests (Vitest) for the pure modules (and every story)                                                                                                                                                 |
| `npm run test:int` | `test/*.int.test.ts` against a real PocketBase (~30–40 s); slow tier (`check:full`), not in `check`; CI runs it on PRs touching `src/sync/` and friends — run it locally before committing any change here |
| `mise run typegen` | After any backend schema change (new migration) — regenerates `pb-types.ts`                                                                                                                                |

Integration tests (`test/pbServer.ts`) use the backend binary that the `integration` project's `globalSetup`
(`test/globalSetup.ts` → `test/backendBinary.ts`) builds once per run, before any test file starts, so a cold
`go build` never lands inside a test timeout (cached by a hash of `backend/`'s Go sources), and start it on a random free port with a temp `PB_DATA_DIR`, so they run fine alongside
`mise run dev`/`mise run backend` and other agents' worktrees without colliding. They create their own users
through the superuser API — never against the committed dev seed — and each test gets fresh engines with
in-memory `KeyValueStore`s (`test/harness.ts`'s `Device`) so two engines can stand in for two devices.

## PocketBase behaviors that will surprise you

Pinned by `backend/sync_behavior_test.go` (B4 spike) — a PocketBase upgrade that breaks one of these fails
`mise run check`. Read that file before writing `batch.ts` or the error classification in §11.

- **The outer batch status is always 400 on any failure**, no matter what actually failed. Never branch on it —
  read `data.requests.<i>.response` for each sub-request's real status and error.
- **Batch sub-requests count toward the `*:create` rate limit** individually, bucketed per collection — a 40-item
  batch of creates can trip the limit even though it's "one request" from the client's point of view.
- **There is no `Retry-After` on a 429.** Back off per §8.4's schedule (10s → 20s → 40s → 60s cap, full jitter);
  don't look for a header that isn't there.
- **`updated` bumps on a no-op save.** It means "saved", not "changed" — don't use it to detect whether a record
  actually differs.
- **A 404 means "denied or missing," never specifically "deleted."** Because deletes are tombstones (§6), a real
  delete never produces a 404 from another device's queued write — a 404 always means something the writer isn't
  allowed to see or that genuinely never existed.
- **A stale/revoked token doesn't 401 on an ordinary collection route.** The auth-loading middleware silently
  proceeds unauthenticated, so the write just gets denied by the collection rule (400 create, 404 update) —
  indistinguishable from a foreign record unless you run `authRefresh()` first (see the hard rule above).
- **Realtime events can arrive before the batch response that caused them.** Never treat "haven't gotten the
  response yet" as "hasn't happened yet" — this is exactly what the overlay (§9) exists to make safe.
- **The JS SDK's own realtime reconnect only kicks in after at least one successful connect.**
  `RealtimeService.connectErrorHandler` gives up for good (rejects every pending `subscribe()`, no retry
  scheduled) when `!clientId && !reconnectAttempts` — exactly the state of a first-ever connect attempt, so a
  cold start against an unreachable server never recovers on its own, not even once the server comes back
  (confirmed against the pinned SDK, v0.28.1). Fixed at the engine layer, not the SDK: `inbound.ts`'s `start()`
  never rejects (a failed attempt cleans up — including a broad `pb.realtime.unsubscribe()`, since a rejected
  `subscribe()` still leaves a stray listener registered inside the SDK — and resolves `false`), and
  `engine.ts`'s `connectRealtime`/`scheduleRealtimeRetry` retry it on the transient backoff schedule
  (§8.4/§11) whenever this happens, going `offline` in the meantime. Outbox flushing doesn't wait on a
  successful realtime connect either — see `engine.ts`'s `start()`.

## Data-model changes

If you add, remove or change a field, entity, enum value or relation, follow the root `CLAUDE.md` rule: update
`src/models/types.ts`, `DATA_MODEL.md`, a new Go migration (never edit an applied one) plus `mise run typegen`,
and a client migration step in `src/persistence/` with a test — all in the same commit. Then update `mappers.ts`
/ `wire.ts` in this directory to match, and note the field mapping in `DATA_MODEL.md` §5.3/§5.4 if it isn't
already covered.
