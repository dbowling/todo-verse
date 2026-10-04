# backend/CLAUDE.md

Go module (`toverse/backend`, Go 1.27) embedding [PocketBase](https://pocketbase.io) v0.40.x. Read the root
`CLAUDE.md` first. See `DATA_MODEL.md` §5 for the schema this module implements, and the
`pocketbase-best-practices` skill before touching collection design, API rules, or server-side extending.

## What's here

```
main.go            pocketbase.New() + migratecmd registration + hooks.Register(app) + registerSeedCommand()
seed.go             `go run . seed` - upserts the dev user and every tag/project/task from a JSON file
hooks/              Server hooks (P2): `hooks.Register(app)`, called by main.go and the tests; creates a user's `user_settings` record on user create
migrations/         Go migrations (schema). One file per logical change; never edit an applied one - add a new file
migrations_test.go  tests.NewTestApp + assertions that the schema, indexes and users.createRule exist
api_rules_test.go   API-rule scenario tests (roadmap B3): cross-user isolation, relation-ownership hardening, cascade delete, batch transactions
sync_behavior_test.go PocketBase behavior pinned by the sync design (roadmap B4): batch API, realtime, rate limits
user_settings_test.go P2 rule tests: hook creates the record (id = user id), own-only list/view/update, no client create/delete, backfill
tombstones_test.go  W2 tombstone and D15 rule tests: client delete is refused; deleted tag names can be reused
pb_data/            local SQLite + files (gitignored, per-worktree - never read or commit this)
```

## Commands

Run from the repo root unless noted. `PB_PORT` / `PB_DATA_DIR` come from `mise.toml`'s `[env]` (per-worktree, so
parallel agents never collide).

| Command                                              | What it does                                                                                                                                 |
| ---------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `mise run backend`                                   | `go run . serve --http=127.0.0.1:$PB_PORT --dir=$PB_DATA_DIR`                                                                                |
| `mise run seed`                                      | Exports `src/fixtures/sampleData.ts`, then upserts the dev superuser/user + fixtures                                                         |
| `mise run reset`                                     | Deletes `$PB_DATA_DIR`, then `mise run seed`                                                                                                 |
| `mise run typegen`                                   | Regenerates `src/sync/pb-types.ts` from a **fresh temp** migrated database                                                                   |
| `cd backend && go test ./...`                        | Runs `migrations_test.go` and the API-rule scenario tests in `api_rules_test.go`                                                             |
| `cd backend && go test ./... -run TestX`             | Runs a single test (or, with `-run TestX/subtest`, a single table-driven case) - e.g. `-run TestAPIRulesBatchCreateProjectThenTaskSameBatch` |
| `cd backend && go run . migrate up`                  | Applies pending migrations to `$PB_DATA_DIR` without starting the server                                                                     |
| `cd backend && go run . migrate create name`         | Scaffolds a new blank migration file                                                                                                         |
| `cd backend && go run . superuser upsert email pass` | Creates/updates a superuser directly                                                                                                         |
| `cd backend && gofmt -l . && go vet ./...`           | Format/vet check (also covered by `mise run check` indirectly via `go test`; run this explicitly before committing)                          |

Dev servers go through `.claude/launch.json`'s `backend` entry (port 8090), not ad-hoc background processes -
see root `CLAUDE.md`.

## Dev credentials (local only)

Seeded by `mise run seed` / `mise run reset`. Never used outside a local `pb_data`; not valid anywhere else.

| Role      | Email                | Password               |
| --------- | -------------------- | ---------------------- |
| Superuser | `admin@toverse.test` | `toverse-dev-password` |
| Dev user  | `dev@toverse.test`   | `toverse-dev-password` |

The dev user owns every record loaded from `src/fixtures/sampleData.ts` (mapped to PocketBase shape by
`scripts/export-fixtures.ts` at the repo root, per DATA_MODEL §5.3/§5.4). Both `seed` and `reset` are idempotent:
re-running them updates existing records (matched by id) instead of duplicating them.

## Schema and migrations

The schema is defined **only** in `migrations/*.go` (Go migrations, applied via
[`migratecmd`](https://pocketbase.io/docs/go-migrations/)). `Automigrate` is on only under `go run` (dev), so
editing a collection in the Admin UI locally writes a new migration file for you to review and commit — it never
writes files from a built binary.

**PocketBase does not apply pending Go migrations automatically except on `serve`** (`apis.Serve` calls
`app.RunAllMigrations()`). Any other command that needs the schema - like `seed` - calls
`app.RunAllMigrations()` itself before touching a collection; `go run . migrate up` also applies them explicitly
without starting the server (used by `mise run typegen` against a scratch directory).

**To change the schema:**

1. Add a new file under `migrations/` (don't edit an already-applied one) - `go run . migrate create "description"`
   scaffolds one, or copy the pattern from an existing file (see `migrations/1758700003_create_tasks.go` for a
   full example: fields, indexes, API rules).
2. Update `migrations_test.go` if the change should be covered (collections/fields/indexes/rules - not every
   field needs its own assertion, but a new collection or a rule change should get one).
3. Run `mise run typegen` and commit the resulting `src/sync/pb-types.ts` diff. **Never hand-edit that file** -
   `mise run check` fails if it's stale (it regenerates and diffs against git).
4. Update `DATA_MODEL.md` §5 if the change diverges from what's documented there.

## API rules

Every user-owned collection (`tags`, `projects`, `tasks`) follows DATA_MODEL §5.2: list/view/update scoped to
`user = @request.auth.id`, create requires `@request.body.user = @request.auth.id`, and `tasks`/`projects`
additionally require that any `project`/`tags` relation in the request body already belongs to the same user
(relation-ownership hardening - stops a client from pointing a record at someone else's data). Since W2, delete
is `null` (superuser-only) on all three collections; clients can no longer hard-delete, and deletes become
tombstone updates instead (SYNC_DESIGN §6). Create/update rules also check that referenced projects are not
purged and referenced tags are not deleted (D15). The `users` collection itself is locked: `createRule`/
`deleteRule` are `null` (superuser-only - no public signup, per `ROADMAP.md`'s "Signups" decision), and
list/view/update are `id = @request.auth.id`. OAuth2 and OTP are explicitly disabled; password auth stays on.

Full API-rule _scenario_ tests (cross-user isolation, relation-ownership hardening, cascade delete,
batch-as-transaction) live in `api_rules_test.go` (roadmap `B3`) - `migrations_test.go` only asserts the rules
exist and contain the expected clauses.

## Settings

One migration (`1758700005_app_settings.go`) sets the app name, enables the batch API (used by the sync
adapter, DATA_MODEL §6 Outbound), and enables the built-in rate limiter with stricter limits on auth endpoints.
It does not configure SMTP (not needed yet, per `ROADMAP.md`).

## Testing

`go test ./...` uses `tests.NewTestApp()` (an isolated temp copy, no shared state) plus `app.RunAllMigrations()`
to build the real schema, then asserts on it. Don't hit a real running PocketBase from a test. `newMigratedTestApp` also calls `hooks.Register(app)`, and the harness's template database ships three users of its own (the migration backfills settings for them), so count a user's own records, not a whole collection.

`api_rules_test.go` builds its own users/records per test via `tests.ApiScenario` (never the committed seed) and
mints auth tokens with `record.NewAuthToken()`. Each `tests.ApiScenario.Test()` call needs its **own** fresh
`tests.TestApp`: reusing one `TestApp` across multiple `.Test()` calls trips a router double-registration panic
in the PocketBase test harness (the router is rebuilt per call; see
https://github.com/pocketbase/pocketbase/discussions/7267), and an auth token is signed with that app's own
random secret, so a token from one `TestApp` won't validate against another.

## Paths not to read

`pb_data/` (gitignored, may be large, never has anything worth reading in agent context) - same rule as root
`CLAUDE.md`.
