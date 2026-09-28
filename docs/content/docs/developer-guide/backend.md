---
title: Backend
weight: 5
---

`backend/` is a Go module that embeds [PocketBase](https://pocketbase.io). The schema is defined by Go migrations
in `backend/migrations/`, applied automatically when the server starts.

## Running it locally

```bash
mise run backend   # PocketBase on :8090 (PB_PORT), data in backend/pb_data (PB_DATA_DIR)
mise run seed      # dev superuser + dev user + the sample data
mise run reset     # wipe local data, then seed
```

`mise run dev` starts the backend and Vite together and seeds on the first run. The PocketBase admin UI is at
<http://127.0.0.1:8090/_/>.

## Accounts

There's no public sign-up: the `users` collection's create rule is locked to superusers. Create accounts in the
PocketBase admin UI. Every collection's API rules restrict a user to their own records.

## Changing the schema

1. Add a **new** migration in `backend/migrations/`. Never edit one that has been applied.
2. Run `mise run typegen` to regenerate `src/sync/pb-types.ts` (never edit that file by hand;
   `mise run check` fails if it's stale).
3. Follow the rest of the data-model checklist in [Architecture](/docs/developer-guide/architecture/#changing-the-data-model).

API-rule and migration tests live in `backend/*_test.go`; run them with `go test ./...` in `backend/` (part of
`mise run check`).

## Deployment

Production hosting (PocketBase as a systemd service behind Caddy, on a VPS, with backups) is planned as roadmap
task B8.

More detail, including the dev credentials, is in
[`backend/CLAUDE.md`](https://github.com/dbowling/todo-verse/blob/main/backend/CLAUDE.md).
