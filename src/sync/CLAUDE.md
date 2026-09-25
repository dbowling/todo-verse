# src/sync/CLAUDE.md

The sync engine for **Toverse**: keeps `ThingsProvider` and PocketBase in agreement across devices. Read the root
`CLAUDE.md` first.

**Status: B5a (pure modules) done.** `types.ts`, `mappers.ts`, `wire.ts`, `outbox.ts`, `batch.ts`, `budget.ts`,
`overlay.ts` and `storage/{types,memory,indexedDb}.ts` exist, each with unit tests, alongside `pb-types.ts`. None
of it is wired up yet — no engine, no realtime, no resync, no auth, no React. That's **B5b** (engine +
integration), followed by **B7** (sync panel) — see `SYNC_DESIGN.md` §16. If you're implementing one of those
tasks, this file and `src/sync/README.md` are yours to update to match the code you write; don't leave them
describing a design that no longer matches reality.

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
  `syncRef`, and the small planned addition `onDataChange?(data, origin)`. Everything else in `src/state` is
  someone else's contract — extend it there, in a data-model-change commit (see below), not by reaching in from
  `src/sync`.

## Commands

| Command            | When                                                                                                      |
| ------------------ | --------------------------------------------------------------------------------------------------------- |
| `mise run check`   | Before reporting any task in this directory done — typecheck, tests, format, backend tests, typegen drift |
| `npm test`         | Unit tests (Vitest) for the pure modules, plus the `test/*.int.test.ts` integration suite                 |
| `mise run typegen` | After any backend schema change (new migration) — regenerates `pb-types.ts`                               |

Integration tests (`test/pbServer.ts`, planned in B5b) build the backend binary once per run and start it on a
random free port with a temp `PB_DATA_DIR`, so they can run concurrently with `mise run dev`/`mise run backend`
and with other agents' worktrees without colliding. They create their own users through the superuser API —
never against the committed dev seed — and each test gets fresh engines with in-memory `KeyValueStore`s so two
engines can stand in for two devices.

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
- **Realtime events can arrive before the batch response that caused them.** Never treat "haven't gotten the
  response yet" as "hasn't happened yet" — this is exactly what the overlay (§9) exists to make safe.

## Data-model changes

If you add, remove or change a field, entity, enum value or relation, follow the root `CLAUDE.md` rule: update
`src/models/types.ts`, `DATA_MODEL.md`, a new Go migration (never edit an applied one) plus `mise run typegen`,
and a client migration step in `src/persistence/` with a test — all in the same commit. Then update `mappers.ts`
/ `wire.ts` in this directory to match, and note the field mapping in `DATA_MODEL.md` §5.3/§5.4 if it isn't
already covered.
