---
title: Sync engine
weight: 4
---

The sync engine in `src/sync/` keeps the in-memory store and PocketBase in agreement across a user's devices: an
edit on one device appears on the others within a second or two, even after hours offline.

## Three rules

1. **Local actions go out, remote actions come in, and they never cross.** Only local actions produce an
   `onLocalChange` event; inbound `sync.*` actions never do, so nothing echoes.
2. **Everything inbound passes through the overlay.** A remote record is merged under this device's pending
   fields before the store sees it, so unsent local edits are never overwritten.
3. **The outbox is written before anything is sent.** A local change is durable once it's in the device's
   key-value store (IndexedDB in a browser, the Tauri store on macOS).

## The pieces

| Part    | Job                                                             |
| ------- | --------------------------------------------------------------- |
| Outbox  | Durable queue of local changes, coalesced per record            |
| Flusher | Sends the outbox in batches, with a budget and retries          |
| Overlay | Rebases pending local fields over incoming remote records       |
| Inbound | Applies realtime events, ignoring stale ones                    |
| Resync  | Catches up after a reconnect: a probe, a delta or a full reload |
| Auth    | Sign-in, token refresh and per-user storage namespaces          |

Deletes are soft on the server (tombstones), so every device learns about them. Changes the server refuses are
quarantined, not dropped, and shown to the user through the sync problem indicator.

## Preferences and the collection registry

Every collection the engine syncs is one entry in the registry,
[`src/sync/collections.ts`](https://github.com/dbowling/todo-verse/blob/main/src/sync/collections.ts): its shape
(a list of records, or a singleton), how a server record becomes a client value, its tombstone field, if it can be
deleted, and where its creates sort in a batch. Realtime, resync, rollback detection, the rate budget, batch
ordering and the overlay all read the registry, so adding a collection means adding an entry rather than editing
each module.

`user_settings` is the first singleton. It holds the signed-in user's preferences (today **Week starts on**, and
the matrix's urgency window once it is wired up) in one record per user:

- **The server creates it, never the client.** A hook creates the record when a user is created, with the user's
  id as the record id, and a migration backfills existing users. Two devices that change a preference offline
  can therefore never create two records.
- **The client only updates it.** In the store it is `ThingsData.settings`, with no id; the wire layer swaps a
  placeholder id for the user's id. A change is one local action, one outbox unit and one update carrying only
  the changed fields, so two devices changing two different preferences both keep their change.
- **Empty means the default.** An unset preference is stored as empty and resolved to its default in one client
  module, `src/models/preferences.ts`. Components read preferences through `usePreferences()`.
- **It is never deleted** and has no tombstone.

The full design, and the checklist for adding another synced collection, are in
[`PREFERENCES.md`](https://github.com/dbowling/todo-verse/blob/main/PREFERENCES.md).

## Read more

- [`src/sync/README.md`](https://github.com/dbowling/todo-verse/blob/main/src/sync/README.md): the task-oriented
  tour of the code. Start here.
- [`SYNC_DESIGN.md`](https://github.com/dbowling/todo-verse/blob/main/SYNC_DESIGN.md): the full design,
  decisions and test plan.
- [`src/sync/CLAUDE.md`](https://github.com/dbowling/todo-verse/blob/main/src/sync/CLAUDE.md): rules for
  changing the engine.
