# Sync Engine Design (B4): brief

> **Status: in progress** (resumed 2026-09-25). This file is the brief for roadmap task **B4**. It collects the goal, the
> constraints already discovered, and the decisions the design must make. When B4 is picked up, Opus turns it into
> the full design and test plan in this same file, replacing the "Open design decisions" section with the decisions
> made. The adapter is then implemented in **B5**.

## Goal

Keep the in-memory store (`ThingsProvider`) and PocketBase in agreement across several devices (Mac app, iPhone
app, browser):

- without losing an edit
- while offline for hours
- with changes appearing on other devices within a second or two when online

## Value

- **Makes Toverse a multi-device app.** Today every change is lost on reload; after B4/B5 the same data is on the
  Mac and the iPhone.
- **Prevents silent data loss,** the most damaging failure an app like this can have. A badly designed queue or
  reconnect path drops edits, or resurrects deleted items, without anyone noticing.
- **Unblocks the rest of the roadmap:**
  - B5 (the adapter)
  - B6 (login and session)
  - A5 (durable storage for the queue and token)
  - I1 and I2 (integration and two-device verification)

## Dependencies

| Needs                                                                                        | Status                 |
| -------------------------------------------------------------------------------------------- | ---------------------- |
| P0.2: Vitest, for the design's test plan                                                     | Done                   |
| B1: schema, rules, generated `pb-types.ts`                                                   | Done                   |
| B3: observed PocketBase behavior (status codes, batch semantics)                             | Done, summarized below |
| DATA_MODEL.md §6: the store's sync contract (`onLocalChange`, `syncRef`, `useThings().sync`) | Done                   |

**Blocks:** B5, B6, A5, I1, I2.

## What already exists (the contract the design must use)

- **Outbound:** `ThingsProvider`'s `onLocalChange({ action, changes, prev, next })` fires once per local action.
  `changes` is a field-level `Change[]` from `diffThingsData`, ordered so it's safe to apply in sequence (tag,
  project, task creates; updates; then task, project, tag deletes).
- **Inbound:** `syncRef` / `useThings().sync` exposes `applyRemoteUpsert`, `applyRemoteDelete`, `replaceAll` and
  `mergeTag`. These are remote-origin actions, so they **never** trigger `onLocalChange`, which prevents echoes.
- **Task editor:** it commits only changed fields (`changes()`), so a stale draft doesn't overwrite another
  device's edits.
- **Ids** are client-generated in PocketBase format, so creates keep their id.
- **Ordering** uses fractional-index keys, so a reorder writes only the moved item.
- **Mapping and dates:** record ⇄ client mapping and the date convention (day-only fields at UTC noon) are in
  DATA_MODEL.md §5.3–§5.4. The generated record types are in `src/sync/pb-types.ts`.

## Constraints discovered so far

**PocketBase server (v0.40.4, see `backend/migrations`):**

- **Batch API:** enabled and transactional. A failing sub-request rolls back the whole batch, and later
  sub-requests see earlier ones in the same batch (verified in B3).
- **Batch limits:** 200 requests per batch, 8 MB body, 10 s timeout.
- **Rate limits, per client IP per minute:** `*:auth` 10, `*:create` 60, `/api/batch` **30**, `/api/` 300.
  Sending one batch per local action can exceed 30 batches a minute during fast editing, so **outbound events
  must be coalesced**.

**PocketBase client and realtime:**

- **Rule denials (from B3):**
  - A view, update or delete denied by a rule returns **404**, which looks exactly like "not found".
  - A create denied by a rule returns **400** with empty `data`, whereas a validation 400 has fields in `data`.
- **Realtime:**
  - It's SSE and respects the list/view rules.
  - PocketBase closes connections after about **30 minutes** by design (v0.38+), so reconnecting is normal, not
    an error.
  - Realtime auth is dropped when the password changes.
  - PocketBase does **not** replay events missed while disconnected.
- **JS SDK auto-cancellation:** the SDK cancels duplicate in-flight requests by default. Use
  `autoCancellation(false)`.

**Platform:**

- iOS suspends the web view in the background. SSE dies silently, and timers stop.
- `localStorage` and IndexedDB can be evicted on iOS. Durable storage comes from A5 (Tauri store or SQLite),
  behind an interface this design defines.

**Deployment (B8, deferred):**

- Nothing sync-relevant is configured in `deploy/`. Batch limits and rate limits come from `backend/migrations/1758700005_app_settings.go`.
- **The rate-limit budget is shared between devices.** Behind Caddy without `TrustedProxy`, every client shares
  Caddy's IP. Even with it, devices on one home network share a NAT IP. So design the flush policy for one 30
  batches/min budget across all of a user's devices.
- **The realtime connection can drop at any time.** Proxy timeouts can close SSE well before PocketBase's ~30-minute
  cap. Resync on every reconnect, and never rely on a particular reconnect cadence.
- **The server can move backwards in time.** Restoring a `pb_data` backup leaves devices holding data (and queued
  writes) newer than the server. The design must define what happens then.
- CORS, HTTPS and CSP affect I1, not sync logic.

**Data rules** (DATA_MODEL.md §6):

- **Conflicts:** last write wins per field. Subtasks are a whole JSON array, so the last write wins for the
  whole array.
- **Duplicate tag names:** a concurrent create of the same name hits the case-insensitive unique index. The
  adapter resolves it with `mergeTag`, then sends the affected items' `tags` updates itself, because `mergeTag`
  doesn't emit `onLocalChange`.

## Open design decisions (B4 must settle these)

1. **Queue model.** Persist raw `Change[]` events or a per-record pending state (last-known server version plus
   pending field patches)? How to **coalesce**: merge consecutive updates to the same record; a create followed
   by updates becomes one create; a create followed by a delete cancels out.
2. **Batching and rate limits.** A flush policy (debounce window, max batch size ≤ 200, back-pressure under the
   30/min batch limit) that keeps each action's multi-record cascade atomic.
3. **Rebase on reconnect.** After `replaceAll(serverData)`, re-apply the still-queued local writes on top. The
   rules are needed for:
   - records deleted remotely while a local update is queued
   - a local delete of a remotely updated record
   - fractional key collisions
4. **Error taxonomy and retry.**
   - Network or 5xx: retry with backoff and jitter.
   - 400 with field errors: drop and surface, or quarantine?
   - 400 with empty `data`: a rule denial.
   - **404 on update/delete:** refetch to tell "deleted remotely" from "rule denied".
   - 401: re-authenticate, then resume.
   - 429: back off.
5. **Resync triggers.** `PB_CONNECT` after any disconnect, `visibilitychange` to visible (iOS resume), `online`,
   and the ~30-minute realtime reconnect. The resync is a full refetch (the dataset is small) and must be
   idempotent and debounced.
6. **Own-echo handling.** Realtime events caused by this device's own writes: ignore them by request id or
   `updated` timestamp, or rely on idempotent upserts? Decide, and account for events that arrive before the
   batch response.
7. **Auth lifecycle.** Token refresh before expiry, behavior when refresh fails (pause the queue, show login),
   logout (clear the queue? warn if it isn't empty), and switching users.
8. **Storage interface for A5.** A small async KV/queue interface with an IndexedDB implementation for the
   browser now and a Tauri implementation later, plus schema versioning for the persisted queue.
9. **Observability.** A sync status for the UI (idle, syncing, offline, error with count) and a debug log like the
   SyncLog story.
10. **Time.** The effective Upcoming → Today bucket is derived with the device clock and time zone
    (`isDue(now)`). Confirm that nothing server-side depends on it. **Already settled:** no server-side job reads
    or writes the bucket (DATA_MODEL.md §5.5).

## Deliverable (when B4 is picked up)

This file, rewritten as:

- the design: a state machine for the adapter, the queue schema, the flush and retry policy, the rebase algorithm
  and the error table
- the module layout for `src/sync/`
- the storage interface
- a **test plan** listing unit cases (Vitest), integration cases against a real PocketBase on a random port (see
  CLAUDE.md), and the two-device scenarios for I2

Opus writes it. Sonnet implements it in B5.
