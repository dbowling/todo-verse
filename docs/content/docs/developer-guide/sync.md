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

## Read more

- [`src/sync/README.md`](https://github.com/dbowling/todo-verse/blob/main/src/sync/README.md): the task-oriented
  tour of the code. Start here.
- [`SYNC_DESIGN.md`](https://github.com/dbowling/todo-verse/blob/main/SYNC_DESIGN.md): the full design,
  decisions and test plan.
- [`src/sync/CLAUDE.md`](https://github.com/dbowling/todo-verse/blob/main/src/sync/CLAUDE.md): rules for
  changing the engine.
