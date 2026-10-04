# Apple Reminders Sync (R0)

> **Status: specified** (2026-10-04). The design for roadmap Epic R. Tasks R1–R8 build it; see
> [ROADMAP.md → Epic R](ROADMAP.md#epic-r-apple-reminders-sync). Nothing in this document is built yet.

Toverse mirrors to-dos with the **Apple Reminders** app in both directions, on the Mac app first, so that
reminders captured with Siri, the Reminders widget or a shared list show up in Toverse, and Toverse to-dos get
Reminders' notifications, widgets and watch complications for free. PocketBase stays the source of truth for
Toverse; Reminders stays the source of truth for Reminders; a **bridge** running inside the Mac app keeps the two
in agreement.

## Contents

1. [Goal and non-goals](#1-goal-and-non-goals)
2. [Decisions](#2-decisions)
3. [What Apple gives us: EventKit facts](#3-what-apple-gives-us-eventkit-facts)
4. [One-way or two-way](#4-one-way-or-two-way)
5. [Swift or Rust](#5-swift-or-rust)
6. [Architecture](#6-architecture)
7. [Field mapping](#7-field-mapping)
8. [Reconciliation](#8-reconciliation)
9. [User experience](#9-user-experience)
10. [Persisted state](#10-persisted-state)
11. [Shell changes: Info.plist, entitlements, capabilities](#11-shell-changes-infoplist-entitlements-capabilities)
12. [Testing](#12-testing)
13. [Implementation tasks](#13-implementation-tasks)
14. [Rejected alternatives](#14-rejected-alternatives)
15. [Open questions for the owner](#15-open-questions-for-the-owner)

## 1. Goal and non-goals

**Goal.** With the feature on and the Mac app open, a reminder created anywhere in Apple's ecosystem (Siri on the
phone, the watch, the Reminders app, a widget) appears in Toverse within seconds, and a to-do created or
rescheduled in Toverse appears in Reminders within seconds, including on the iPhone through iCloud. Completing on
either side completes on the other. Nothing is ever duplicated or silently lost: every lossy edge is either
avoided by design or shown to the user once.

**Non-goals for this epic.**

- Mirroring every Reminders field. Tags, subtasks, flags, priority, locations, attachments and recurrence have
  no public API (§3) or no Toverse counterpart; §7 says what happens to each.
- Running while the Mac app is closed. The bridge is in-process; catching up happens at launch (§8.6). A background helper is deliberately not planned (§15).
- iOS. The design is iOS-ready (same Rust bindings, same TypeScript reconciler) but the iPhone build is roadmap
  `A2`, deferred. §13's R9 picks it up.
- Replacing PocketBase with iCloud, or sharing a Toverse account through Reminders' list sharing.

## 2. Decisions

Settled with the owner on 2026-10-04 (R1–R4), plus the engineering decisions this design makes.

| #   | Topic                  | Decision                                                                                                                                                                                                                                                                                                                                                     |
| --- | ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| R1  | What "Apple" means     | **The Reminders app, through EventKit.** Not CloudKit: Reminders' data lives in Apple's private CloudKit container, which no third-party app can read, and CloudKit as a transport would only duplicate PocketBase (§14)                                                                                                                                     |
| R2  | Direction              | **Two-way**, built in two stages: a one-way import (Reminders → Toverse) first, because it has no conflict surface and already delivers Siri capture, then the outbound half on the same reconciler (§4, §13)                                                                                                                                                |
| R3  | Platform               | **macOS Tauri app first.** Design for iOS; build it in R9 after `A2`                                                                                                                                                                                                                                                                                         |
| R4  | Deliverable            | This spec plus Epic R in `ROADMAP.md`                                                                                                                                                                                                                                                                                                                        |
| R5  | Native language        | **Rust, with the `objc2-event-kit` bindings**, as a Tauri plugin crate in this repo. The plugin is a thin EventKit adapter (fetch, save, remove, change events); all sync logic is TypeScript. Swift is the fallback if the bindings prove unusable in the spike (§5)                                                                                        |
| R6  | Where the logic lives  | **TypeScript reconciler** (`src/reminders/`), pure and unit-tested against a fake adapter, dispatching ordinary store actions so every change it makes flows to PocketBase through the existing sync engine. Native code never decides anything                                                                                                              |
| R7  | Scope of what syncs    | **Chosen Reminders lists ↔ Toverse projects, plus one list ↔ Inbox.** The user picks which Reminders lists take part; each is paired with a project (created on demand) or with the Inbox. The Reminders default list ↔ Inbox pairing is preselected so Siri capture works immediately. To-dos outside paired projects don't sync                            |
| R8  | One bridge per account | **Exactly one device runs the bridge** for a Toverse account. Both iCloud and PocketBase already fan out to every device; a second bridge would race the first and create duplicates. Until Epic P lands, the Settings card says so; P3 adds a server-side lock (§8.7)                                                                                       |
| R9  | Pairing records        | **A device-local link table** keyed by Toverse task id, holding both EventKit identifiers (§3) and the last-synced **shadow** of every mirrored field. No data-model change in v1 (§10). A server-side copy of the external identifier, for handing the bridge to another device, is R9                                                                      |
| R10 | Conflict rule          | **Three-way merge per field against the shadow.** A field changed on one side only takes that side. Changed on both: **Toverse wins**, except completion, where **completed wins** (nobody ever un-completes someone's work). No clock comparison: EventKit's `lastModifiedDate` is coarse and device-local, and Toverse's store has no per-field timestamps |
| R11 | Due date semantics     | **Reminders' due date ↔ Toverse's scheduled date** (`when`/`upcomingAt`), because both mean "show it to me that day." A Toverse **deadline becomes an extra alarm** on the reminder, Toverse → Reminders only, at a configurable time of day (default 09:00), so Reminders notifies when a deadline arrives (§7.1)                                           |
| R12 | Deletes                | **Trash in Toverse ↔ delete in Reminders**, both ways, by default. Reminders has no trash, so a to-do deleted from Reminders lands in Toverse's Trash (recoverable) and is unlinked; emptying Toverse's Trash does nothing more in Reminders. A setting can turn the outbound delete into "complete it instead"                                              |
| R13 | Repeating reminders    | **Not synced** in v1. Toverse has no repetition; completing a repeating reminder spawns the next occurrence, which a mirror can't represent. They're counted in Settings so the user knows                                                                                                                                                                   |
| R14 | Opt-in                 | **A Ways of working flag, `integration.appleReminders`** (`userOptIn`), reveals an **Apple Reminders** section in Settings. The flag follows the user; the connection is per device, because the permission is                                                                                                                                               |
| R15 | Minimum macOS          | **macOS 14 (Sonoma)** for the feature, using `requestFullAccessToReminders`. The app's `minimumSystemVersion` is raised to `14.0` rather than carrying the pre-Sonoma `requestAccess(to:)` path too (§11, §15)                                                                                                                                               |
| R16 | Loop prevention        | **Shadow equality, not echo tracking.** After the bridge writes to either side, it records the written values in the shadow; the change notification that follows finds nothing different and stops. Same principle as SYNC_DESIGN D11                                                                                                                       |

## 3. What Apple gives us: EventKit facts

Everything below constrains the design. Verify each in R1 on a real Mac; the EventKit behaviors marked _observed_
come from community reports rather than Apple documentation.

**Access.**

- `EKEventStore.authorizationStatus(for: .reminder)` → `notDetermined`, `restricted`, `denied`, `fullAccess`
  (and `writeOnly`, which is for events only). macOS 14+ requests with
  `requestFullAccessToReminders(completion:)`; the older `requestAccess(to:completion:)` is deprecated.
- The app needs `NSRemindersFullAccessUsageDescription` (macOS 14+) in its `Info.plist`; `NSRemindersUsageDescription`
  is the pre-14 key. Without a usage string the system **denies silently, with no prompt** and no entry in
  System Settings → Privacy & Security → Reminders, so the user can't even grant it by hand.
- A signed app with the hardened runtime (Tauri's default) also needs the
  `com.apple.security.personal-information.calendars` entitlement; there is no separate reminders entitlement,
  the calendars one gates both services (_observed_: tccd logs "service requires entitlement … but it is
  missing" and denies silently).
- `tauri dev` runs a bare binary, not a bundle. Tauri's build script embeds `src-tauri/Info.plist` into the dev
  binary, which is what makes the prompt appear in development; R1 confirms this on this repo. If it doesn't,
  the fallback is `npm run tauri build -- --debug` and launching the `.app`.
- The user can revoke access at any time in System Settings. The app sees `denied` on its next status check.

**Data model.** `EKReminder` (a `EKCalendarItem`) exposes: `title`, `notes`, `url`, `calendar` (the **list**; an
`EKCalendar` of entity type `.reminder`), `priority` (0 none, 1 high, 5 medium, 9 low), `isCompleted` /
`completionDate`, `startDateComponents`, `dueDateComponents` (an `NSDateComponents`: a date with or without a time,
with its own time zone), `alarms`, `recurrenceRules` / `hasRecurrenceRules`, `creationDate`, `lastModifiedDate`,
`location`/`structuredLocation`, `attendees`. Lists expose `title`, `color`, `source` (iCloud, local, Exchange…),
`allowsContentModifications`, and `defaultCalendarForNewReminders()` gives the default list.

**Not exposed by any public API** (they live in the private ReminderKit framework): **tags**, **subtask
hierarchy** (subtasks are returned as ordinary top-level reminders in the same list, with no parent link),
**flagged**, **sections**, **attachments**, **manual sort order**, **assignees** in shared lists. AppleScript and
Shortcuts don't expose tags either.

**Identifiers.** `calendarItemIdentifier` is local to this device's EventKit database and can change after a full
iCloud resync; `calendarItemExternalIdentifier` is the iCloud-wide id, stable across devices, but may be `nil` or
change for a just-created reminder until iCloud has synced it (_observed_). The link table keeps both and treats
the local one as a fast lookup and the external one as the durable key, refreshing both on every reconcile.

**Change detection.** One coarse notification, `EKEventStoreChangedNotification`: "something changed, refetch."
No change token, no diff, no per-record payload, nothing while the app isn't running. Fetches are asynchronous
(`fetchReminders(matching:completion:)`) with predicates for a set of lists, incomplete reminders by due range,
or completed reminders by completion range. So the bridge is a **diff engine over snapshots**, which is why the
shadow in §8 exists.

**Threading.** An `EKEventStore` and the objects it returns are not thread-safe; use one store on one thread. On
the Rust side that means a dedicated worker thread owning the store, fed by a channel (§6.2).

**Latency.** iCloud propagation between devices is usually seconds, occasionally minutes. The bridge can't speed
that up; the UX (§9) sets expectations accordingly.

## 4. One-way or two-way

| Option                      | What the user gets                                                                    | Cost and risk                                                                                                                                                                        |
| --------------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Import only (Reminders → T) | Siri, watch and widget capture into Inbox; reminders in chosen lists appear as to-dos | Small. No conflicts: Toverse never writes to Reminders. But a to-do completed in Toverse stays open in Reminders, so Reminders' notifications nag about done work; the lists diverge |
| Export only (T → Reminders) | Notifications, widgets and watch complications for Toverse to-dos                     | Medium. Reminders edits are ignored; completing on the watch doesn't complete in Toverse. Users learn not to touch Reminders, which defeats the point                                |
| **Two-way**                 | Both of the above; either app is a valid place to work                                | Largest. Needs the shadow, the merge rule, loop prevention and a careful treatment of deletes. Done wrong it duplicates or loses to-dos, the two failure modes users never forgive   |

Two-way is the right end state, as the owner decided (R2), because the import-only and export-only versions each
leave a visible inconsistency that makes one of the apps untrustworthy. The risk is managed by building in stages
on **one** reconciler:

1. **Import** (R4/R6 first half): Reminders → Toverse, with the shadow and link table in place from day one.
   Already useful on its own, and every merge test fixture is written now.
2. **Outbound** (R6 second half): Toverse → Reminders through the same reconciler, now with both sides' changes
   feeding the three-way merge. Behind the same flag; the Settings card gains "Send to-dos to Reminders" as a switch, **off by default**, so the owner lives on import-only until the outbound half has soaked.

Nothing in stage 1 is thrown away in stage 2, and the merge rule (R10) is what makes stage 2 safe: a field never
moves unless exactly one side changed it, or both did and the deterministic winner applies.

## 5. Swift or Rust

EventKit is an Objective-C framework. Three ways to call it from a Tauri app, and what they cost:

| Approach                                  | How it links                                                                                                                                        | Pros                                                                                                                                                                                                    | Cons                                                                                                                                                                                                                                                               |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| **Rust: `objc2-event-kit`** (recommended) | Generated bindings from the `objc2` project (`objc2-event-kit` 0.3.x, `objc2-foundation`, `block2` for completion blocks). Plain cargo dependencies | One toolchain, no Xcode step in the build; compiles for `aarch64-apple-darwin` and `aarch64-apple-ios` alike, so R9 reuses it; fits Tauri's Rust plugin system, permissions and `cfg(target_os)` gating | Every call is `unsafe` and verbose; blocks and `NSDateComponents` need care; the EventKit API surface is covered but nobody has polished a safe wrapper for reminders yet. Compile errors instead of Swift's niceties                                              |
| Swift via `swift-rs`                      | A Swift package compiled and linked into the Rust build by `swift-rs`'s `SwiftLinker` in `build.rs`; exported `@_cdecl` functions                   | Idiomatic EventKit code with `async`/`await`; reference implementations exist (`reminders-cli`, Apple's `EKReminderSuite`)                                                                              | Two toolchains in one build (Xcode required for every `cargo build`); deployment target ≥ 10.15; passing structured data means hand-rolled C ABI or JSON strings; iOS would use Tauri's separate Swift plugin mechanism, so one language but two integration paths |
| Swift sidecar process                     | A small Swift CLI bundled as a Tauri `externalBin`, JSON over stdio                                                                                 | Fully independent, testable with `swift test`; no FFI                                                                                                                                                   | iOS can't spawn processes, so a dead end for R9; TCC attributes the sidecar's request to the parent app but the prompt mechanics are fragile; one more binary to sign and notarize                                                                                 |
| AppleScript / JXA via `osascript`         | Shell out                                                                                                                                           | Nothing to compile                                                                                                                                                                                      | Seconds per call on large lists, no change notifications, no iOS, Automation permission prompts on top of Reminders access                                                                                                                                         |

**Decision (R5): Rust with `objc2-event-kit`.** The deciding factors are the single toolchain and iOS reuse. The
adapter is deliberately thin (eight commands, one event; §6.2) so the unsafe surface stays small and reviewable,
and all the logic that could go wrong lives in TypeScript where Vitest can drive it with fakes. The spike (R1)
must prove five things before R2 starts: the permission prompt appears from `tauri dev`; lists and reminders fetch with completion blocks; a reminder saves and the change notification arrives; `NSDateComponents` round-trip without time-zone drift; an absolute-date `EKAlarm` on a different day than the due date fires and shows sensibly in the Reminders app (§7.1). If any of those fights the bindings for more than a day, R2 switches to `swift-rs` with
the same command surface, and nothing above the adapter changes.

Libraries considered and their roles:

- `objc2`, `objc2-foundation`, `objc2-event-kit` (bindings), `block2` (completion handlers), `dispatch2` (if the
  main queue is needed for notifications). All from the same project, released together.
- `tauri-plugin` scaffolding (`npm run tauri plugin new reminders`) for the permission schema, build script and
  the `cfg(mobile)` split.
- `tauri-plugin-opener` to open the Reminders app (and the undocumented `x-apple-reminderkit://REMCDReminder/<id>`
  deep link, with a fallback to just activating Reminders when it fails).
- `swift-rs` 1.0.x: the fallback. `reminders-cli` (Swift) and Apple's `EKReminderSuite` sample as references for
  EventKit idioms regardless of language.

## 6. Architecture

```
┌──────────────── Mac app (Tauri) ─────────────────────────────────────────────────────────┐
│                                                                                           │
│  React / TypeScript                                                                       │
│  ┌──────────────┐  actions (local)   ┌───────────────┐  onLocalChange  ┌───────────────┐ │
│  │ ThingsProvider│◀──────────────────│  Reconciler    │                 │  SyncEngine   │─┼──▶ PocketBase
│  │  (store)      │──────────────────▶│  src/reminders │                 │  src/sync     │ │
│  └──────────────┘  onDataChange      └──────┬────────┘                 └───────────────┘ │
│                                        adapter│ (RemindersAdapter interface)               │
│                                       ┌───────┴───────┐                                   │
│                                       │ TauriAdapter   │  invoke() + listen('reminders://changed')
│  ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─│─ ─ ─ ─ ─ ─ ─ ─│─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─  │
│  Rust                                 │ tauri-plugin-  │                                   │
│                                       │ reminders      │  worker thread owning EKEventStore│
│                                       └───────┬───────┘                                   │
└───────────────────────────────────────────────┼───────────────────────────────────────────┘
                                                 │ EventKit
                                          ┌──────┴──────┐        iCloud        ┌───────────┐
                                          │ Reminders DB │◀───────────────────▶│ iPhone,   │
                                          │ (this Mac)   │                      │ Siri, …   │
                                          └─────────────┘                      └───────────┘
```

Three rules, mirroring the sync engine's own (SYNC_DESIGN §4):

1. **The bridge is a client of the store, not of the sync engine.** It reads `ThingsData` and dispatches the same
   actions the UI does (`updateTask`, `markItemsAs`, `setItemsWhen`, `moveTasksToProject`, `deleteItems`,
   `createTask`…). Those are **local** actions, so they emit `onLocalChange`, go through the outbox and reach
   PocketBase and every other device. Remote changes arriving from PocketBase reach the bridge through
   `onDataChange` like any other change. The bridge never touches `src/sync/`.
2. **Native code is a dumb pipe.** The plugin turns EventKit into plain JSON records and back and forwards the
   change notification. It holds no state beyond the store object.
3. **Every write is recorded in the shadow before it's considered done.** That is what stops loops and what makes
   the next reconcile a pure function of (Toverse data, Reminders snapshot, shadow).

### 6.1 TypeScript: `src/reminders/`

```
src/reminders/
  README.md            how the bridge works (R6)
  types.ts             ReminderRecord, ReminderList, RemindersAdapter, Link, Shadow, BridgeSettings
  adapter/
    tauri.ts           RemindersAdapter over invoke()/listen() (macOS; iOS in R9)
    fake.ts            in-memory adapter for tests and stories: scripted lists, reminders, change events
    unavailable.ts     browser and unsupported platforms: status 'unavailable' with a reason
  mapping.ts           pure: task ⇄ reminder field mapping (§7), date components ⇄ Date
  reconcile.ts         pure: (data, snapshot, links, shadow, settings) → { storeActions, adapterWrites, nextLinks, nextShadow, notices }
  scheduler.ts         when to reconcile: change events, launch, focus, timer; debounce and single-flight
  linkStore.ts         KeyValueStore persistence of links, shadow, settings, log (§10)
  bridge.ts            RemindersBridge: owns the scheduler, applies reconcile output, exposes status
  status.ts            RemindersContext, useRemindersStatus()
  panel/               Settings → Apple Reminders section (R5), per-task badge, first-sync preview
```

`reconcile.ts` is **pure**: it never calls the adapter or the store. `bridge.ts` applies its output in a fixed
order: adapter writes first (so a failure leaves Toverse untouched and the next run retries), then store actions,
then the link and shadow updates, then persistence. A `save()` batch is all-or-nothing in the plugin (one commit; any failure resets the store), so a failed write updates no shadow entry and the next run retries the whole set.

### 6.2 Rust: `src-tauri/plugins/reminders/`

A Tauri plugin crate, `tauri-plugin-reminders`, in this repository (not published). Commands and their JSON
shapes; everything is `async` on the JS side and resolved by the worker thread:

| Command                              | Returns                                                                        | Notes                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| ------------------------------------ | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `authorization_status()`             | `'notDetermined' \| 'denied' \| 'restricted' \| 'fullAccess' \| 'unavailable'` | `unavailable` on macOS < 14 and on non-Apple targets (the stub)                                                                                                                                                                                                                                                                                                                                                                                     |
| `request_access()`                   | the new status                                                                 | Triggers the system prompt once; afterwards returns the stored decision                                                                                                                                                                                                                                                                                                                                                                             |
| `lists()`                            | `ReminderList[]`                                                               | All reminder lists, with `isDefault` and `allowsModifications`                                                                                                                                                                                                                                                                                                                                                                                      |
| `fetch({ listIds, completedAfter })` | `ReminderRecord[]`                                                             | Incomplete reminders in those lists, plus completed ones whose `completionDate` ≥ `completedAfter` (bounds the Logbook-side work). The bridge passes **every** list, not only the paired ones: that is how a reminder moved to an unpaired list is told apart from a deleted one (§8.4). Reminders in unpaired lists are read and then ignored unless a link already points at them; nothing is ever imported from, or written to, an unpaired list |
| `save(upserts: ReminderUpsert[])`    | `{ id, externalId }[]`                                                         | Create (no `id`) or update by `id`; `commit: false` per record, one `commit()` at the end, so a batch is one notification                                                                                                                                                                                                                                                                                                                           |
| `remove(ids)`                        | `void`                                                                         | Same batching                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| `open(id)`                           | `void`                                                                         | `x-apple-reminderkit://REMCDReminder/<externalId>`; falls back to activating Reminders                                                                                                                                                                                                                                                                                                                                                              |
| `open_privacy_settings()`            | `void`                                                                         | `x-apple.systempreferences:com.apple.preference.security?Privacy_Reminders`                                                                                                                                                                                                                                                                                                                                                                         |

One event, `reminders://changed`, emitted (coalesced to one per 300 ms) when `EKEventStoreChangedNotification`
fires; it carries no payload because EventKit gives none. A second event, `reminders://authorization-changed`,
fires when the status differs from the last one reported (checked on each command and on app activation).

```ts
interface ReminderList {
  id: string;
  title: string;
  color: string | null;
  source: string;
  isDefault: boolean;
  allowsModifications: boolean;
}

interface ReminderRecord {
  id: string; // calendarItemIdentifier (device-local)
  externalId: string | null; // calendarItemExternalIdentifier (iCloud-wide, may lag)
  listId: string;
  title: string;
  notes: string | null;
  url: string | null;
  priority: 0 | 1 | 5 | 9;
  completed: boolean;
  completionDate: string | null; // ISO instant
  due: { date: string; time?: string; timeZone?: string } | null; // 'YYYY-MM-DD', 'HH:MM'
  hasRecurrence: boolean;
  created: string | null;
  lastModified: string | null;
}

type ReminderUpsert = Partial<
  Omit<ReminderRecord, 'externalId' | 'created' | 'lastModified' | 'hasRecurrence'>
> & { id?: string; listId: string };
```

Implementation notes for R2:

- **Worker thread.** `EKEventStore` isn't `Send`; the plugin spawns one thread at setup that owns the store and a
  `NSNotificationCenter` block observer, and serves commands from a channel. Commands return through
  `tokio::sync::oneshot`; completion blocks (`block2::RcBlock`) send into the same channel.
- **Dates.** Due dates travel as **calendar components, not instants**: an all-day reminder is a date with no
  time, and converting it to UTC midnight would shift it by a day in half the world. `mapping.ts` turns
  `{ date }` into the local-midnight `Date` the store expects for `upcomingAt`, and back.
- **`cfg` gating.** The real implementation is `#[cfg(target_os = "macos")]` (R9 adds `ios`); every other target
  gets a stub returning `unavailable`, so `cargo check` on Linux CI still passes.
- **Permissions.** `permissions/default.toml` grants exactly the eight commands; `capabilities/default.json`
  lists `reminders:default`, in the same spirit as the store plugin's minimal grant (`src-tauri/CLAUDE.md`).

## 7. Field mapping

Direction key: **↔** mirrored both ways · **→** Toverse to Reminders only · **←** Reminders to Toverse only ·
**✗** not mirrored.

| Toverse (`Task`)        | Reminders (`EKReminder`)                      | Dir | Rule                                                                                                                                                                                                                                                                                                                                                                             |
| ----------------------- | --------------------------------------------- | --- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `name`                  | `title`                                       | ↔   | Verbatim. An empty title becomes "New Reminder", as the Reminders app itself does                                                                                                                                                                                                                                                                                                |
| `notes`                 | `notes`                                       | ↔   | Verbatim. Reminders' `url` is **not** folded into notes; it's preserved untouched (✗)                                                                                                                                                                                                                                                                                            |
| `status`                | `isCompleted` / `completionDate`              | ↔   | `completed` ↔ `true`; `new` ↔ `false`. `canceled` → `true` (lossy: the shadow remembers `canceled`, so the reverse pass doesn't flip it to `completed`). Reminders → Toverse completion uses `markItemsAs`, so DATA_MODEL §3.1's `processedAt` rule applies                                                                                                                      |
| `when` + `upcomingAt`   | `dueDateComponents`                           | ↔   | `today` → due today (date only); `upcoming` + `upcomingAt` → due that date; `anytime`/`someday` → no due date. Back: due ≤ today → `today`; due > today → `upcoming` with that date; no due → `anytime` unless the shadow already had `someday`/`anytime` (then unchanged). The **time** component is preserved when only the date changes, and never set by Toverse (R11, §9.4) |
| `deadline`              | one absolute-date `EKAlarm`                   | →   | R11: an alarm at the deadline date, at the "deadline alarm time" setting (default 09:00 local). Replaced when the deadline moves, removed when it's cleared, never read back; see §7.1                                                                                                                                                                                           |
| `isInbox` / `projectId` | `calendar` (the list)                         | ↔   | Through the pairing table (R7): a paired project ↔ its list, Inbox ↔ the Inbox list. Moving a reminder between two paired lists moves the task (`moveTasksToProject` / `moveTasksToInbox`). Moving it to an **unpaired** list unlinks the task and leaves it where it is; moving it back re-links by `externalId` instead of creating a duplicate                                |
| `isDeleted`             | existence                                     | ↔   | R12. Toverse trash → `remove` (or complete, per setting); reminder gone → `deleteItems` + unlink. Reminders has no trash                                                                                                                                                                                                                                                         |
| `order`                 | —                                             | ✗   | Reminders' manual order isn't exposed. New tasks from Reminders get `keyAfterLast` in their list; never rewritten by the bridge                                                                                                                                                                                                                                                  |
| `tagIds`                | —                                             | ✗   | No API. Reminders tags typed as `#tag` in a title stay literal text in Toverse's `name`                                                                                                                                                                                                                                                                                          |
| `subtasks`              | —                                             | ✗   | No API. Reminders subtasks arrive as separate top-level reminders (§3) and therefore as separate Toverse to-dos; Toverse checklists stay in Toverse                                                                                                                                                                                                                              |
| `createdAt`             | `creationDate`                                | ←   | On import only, so Logbook and "created" sorting reflect when the reminder was really made                                                                                                                                                                                                                                                                                       |
| —                       | `priority`, `url`, `location`, other `alarms` | ✗   | Preserved: the bridge only writes the fields in the ↔ and → rows (and only its own deadline alarm), so everything else survives round trips                                                                                                                                                                                                                                      |
| —                       | `recurrenceRules`                             | ✗   | R13: repeating reminders are skipped entirely and counted in Settings                                                                                                                                                                                                                                                                                                            |
| `Project` (name)        | list title                                    | ✗   | Pairing is by id; renaming either side doesn't rename the other in v1 (the pairing row shows both names)                                                                                                                                                                                                                                                                         |

A **project** completed or canceled in Toverse completes its tasks (DATA_MODEL §3.1), which the bridge mirrors
as task completions; the list itself is never deleted or archived by the bridge. A paired project deleted in
Toverse ends the pairing (its tasks were trashed by the cascade, so their reminders are removed per R12, or
completed per the setting) and the row disappears from Settings with a toast.

### 7.1 Deadline alarms

Reminders has one due date but any number of alarms, and an alarm's absolute date doesn't have to match the due
date. The bridge uses that to carry Toverse's second date:

- When a linked to-do has a `deadline`, the bridge adds **one alarm** with `absoluteDate` = the deadline's date at the **deadline alarm time** (`settings.deadlineAlarmTime`, a per-device setting shown in the Apple Reminders section, default `09:00` local). The due date stays the scheduled date (R11). The reconciler emits the alarm as calendar components (`deadlineAlarmDate` `YYYY-MM-DD`, `previousDeadlineAlarmDate`, `deadlineAlarmTime`); the Tauri adapter turns them into the local ISO instants the plugin's `save` expects, so the plugin stays a dumb pipe and the TypeScript side never handles instants.
- The shadow records the alarm date the bridge wrote. On the next run the bridge finds its alarm by that exact
  date, so alarms the user added in Reminders are never touched. When the deadline moves, the alarm is replaced;
  when it's cleared, removed.
- **One-way.** Changing or deleting the alarm in Reminders changes nothing in Toverse, and the bridge re-asserts
  it only when the Toverse deadline changes, not on every run, so a user who dismisses the alarm in Reminders isn't
  fought.
- A to-do with a deadline but no scheduled date gets an alarm and no due date. R1 verifies that such an alarm
  fires and how the Reminders app displays it; if Reminders renders a bare alarm badly, the fallback is to also set
  the due date to the deadline for that case only, and the spec is amended.

## 8. Reconciliation

### 8.1 Inputs

- `data: ThingsData`, the store's current state.
- `snapshot: ReminderRecord[]` from `fetch()` over the paired lists, plus `lists()`.
- `links: Link[]` (§10): `{ taskId, reminderId, externalId, listId }`.
- `shadow: Record<taskId, MirroredFields>`: the values of every ↔ field **as last written or read by the
  bridge**, on both sides' terms (`{ name, notes, status, when, upcomingAt, listId, completed }`).
- `settings: BridgeSettings` (§10): pairings, outbound on/off, delete behavior, `completedWindowDays`.

### 8.2 Pairing records

For each reminder in the snapshot (skipping `hasRecurrence`), find its link by `reminderId`, else by
`externalId` (covers an EventKit database rebuild), else by a **retired link** (§7, unpaired-list round trip).
A retired link carries why: `unpaired` (the reminder left the synced lists; re-link when it returns) or `deleted` (the task was trashed and its reminder removed or completed; never re-import it). Unlinked reminders are **new**: create a task in the paired project or Inbox, with `createdAt` from the reminder's `creationDate` through a dedicated local `ADD_TASK` store action that inserts a fully specified task (R6; the UI's `createTask` can't carry a date). For each task in a paired project
or Inbox with no link: if outbound is on, it's a new reminder to create; if outbound is off, it's left alone.

Duplicate protection on first sync: when both sides already hold an unlinked item with the same trimmed title in
the same pairing and no due-date disagreement, the first sync **links them instead of creating twins**, and lists
them in the preview (§9.3) so the user can see what was matched.

### 8.3 Three-way merge, per linked pair

For each mirrored field `f`, with `S = shadow[f]`, `T = toverse[f]`, `R = reminder[f]` (after mapping):

| `T == S` | `R == S` | Result                                                                                                                                                                                                                                                                                                        |
| -------- | -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| yes      | yes      | nothing                                                                                                                                                                                                                                                                                                       |
| no       | yes      | write `T` to Reminders if outbound is on. If it's off, write nothing and **leave the shadow at `R`**, so the Toverse edit keeps reading as pending and goes out when outbound is switched on (recording `T` would make Reminders' old value look like a Reminders change on the next run and revert the edit) |
| yes      | no       | write `R` to Toverse                                                                                                                                                                                                                                                                                          |
| no       | no       | conflict: `T` wins (R10), except `completed`, where `true` wins. Logged with both values                                                                                                                                                                                                                      |

The scheduled-date fields (`when`, `upcomingAt`) are merged as **one** field, because Reminders holds them as one
due date. `status` and `isCompleted` likewise. Then the shadow is set to the merged values on both sides.

### 8.4 Deletes

- Reminder missing from the snapshot while its list is still paired and the fetch succeeded → the task is trashed (`deleteItems`) and the link retired. If the task was **already** in Toverse's Trash, nothing happens. If the task is **completed**, nothing happens either: a completed reminder also drops out of `fetch()` once it's older than `completedWindowDays`, which looks the same as a deletion, and deleting a done reminder must not trash a Logbook entry.
- Task newly `isDeleted` since the shadow → `remove` the reminder (or complete it, per setting), retire the link.
- A task restored from Trash in Toverse (`undeleteItems`) with a retired link → treated as new: a fresh
  reminder is created if outbound is on.
- A paired list deleted in Reminders → the pairing is dropped with a toast; the Toverse to-dos stay and are
  unlinked. Nothing is ever hard-deleted in Toverse by the bridge.

### 8.5 Writing

Adapter writes go first, as one `save()` batch and one `remove()` batch (so EventKit emits one notification, not
one per record), then store actions are dispatched. For a created reminder the returned `id`/`externalId` are
written into a new link. Store actions are the ordinary ones, so each becomes an `onLocalChange` unit; the
bridge dispatches them in dependency order (creates, then updates, then deletes), the same order
`diffThingsData` uses.

### 8.6 When it runs

| Trigger                                  | Why                                                                                       |
| ---------------------------------------- | ----------------------------------------------------------------------------------------- |
| `reminders://changed` event              | A change on this Mac's EventKit database (local edit or iCloud arrival). Debounced 500 ms |
| `onDataChange` from the store            | A Toverse change, local or remote. Debounced 500 ms, after the sync cache write           |
| App launch, after sign-in and first data | Catch up on everything that happened while the app was closed                             |
| Window focus / app activation            | Cheap insurance against a missed notification                                             |
| Every 15 minutes while open              | Same; also re-checks authorization                                                        |
| User taps **Sync now** in Settings       | Trust                                                                                     |

Runs are **single-flight**: a trigger during a run marks "dirty" and the run repeats once at the end. A run
never starts while the sync engine is applying a `replaceAll` (full resync or rollback recovery, SYNC_DESIGN §10),
to avoid merging against half-replaced data; the scheduler waits for `onDataChange` after it.

### 8.7 One bridge per account

Two Macs running the bridge against the same iCloud account and the same Toverse account would each see the
other's writes as new and race. Until Epic P's `user_settings` exists, the Settings card states the rule and the
first-sync preview shows a warning if it finds Toverse to-dos that already look mirrored (titles matching unlinked
reminders in bulk). P3 adds `appleRemindersBridge: { deviceId, deviceName, since }` to the user's settings; a
second device then sees "Reminders sync is running on _Dan's MacBook_" with a **Take over** action that moves the
lock (the old device stops on its next sync, keeping its links for a possible move back). R9 adds the server-side
`externalId` so a takeover rebuilds the link table without duplicates.

## 9. User experience

Principles: it should feel like Reminders and Toverse are two windows onto one list; nothing surprising should
happen without a sentence explaining it; every lossy edge is said once, up front, never as a recurring nag.

### 9.1 Turning it on

1. **Settings → Ways of working → Apple Reminders** card (R14): title, a paragraph ("Capture with Siri and get
   notified by Reminders. To-dos in the lists you choose stay in step both ways."), switch. Turning it on reveals
   an **Apple Reminders** section in Settings' left nav. On the web build or an unsupported Mac the card is shown
   with "Available in the Mac app on macOS 14 or later" instead of a switch.
2. The section opens with one button, **Connect to Reminders**, and one sentence about what will be asked. The
   click triggers the system prompt. Denied → the section shows "Toverse doesn't have access to Reminders" with
   **Open System Settings** (`open_privacy_settings`) and re-checks on activation, so granting access in System
   Settings makes the section come alive without a relaunch.
3. Granted → **Choose lists**: a checklist of Reminders lists (with their colors and source, so an Exchange list
   looks different from iCloud), each with a pairing control: _Inbox_ or _a project_ (existing, or "New project
   named like the list"). The default list is pre-checked and paired with Inbox. Read-only lists are disabled
   with "Can't be changed from here". **Send to-dos to Reminders** (outbound) is a separate switch, **off by default**, with a one-line explanation; the owner turns it on once import-only has soaked. The **deadline alarm time** (default 09:00) sits beside it.
4. **Preview before the first sync** (§9.3). Then **Start syncing**.

### 9.2 Living with it

- **Status line** at the top of the section: "Synced just now · 48 to-dos in 3 lists", or "Waiting for Reminders…",
  or the error state. A **Sync now** button. The sync engine's existing status indicator gains nothing: the
  bridge has its own small line in Settings and never competes with PocketBase sync status in the main UI.
- **Per-task badge**: a small Reminders glyph on a linked to-do's row and in its editor, with an **Open in
  Reminders** action (`open(id)`). The badge is the only trace of the bridge in the everyday UI.
- **Capture flow**: "Hey Siri, remind me to call the dentist" → the reminder lands in the default list → within
  seconds (iCloud + this Mac) it appears in Toverse's Inbox, badge on. Processing it in Toverse (project, date)
  flows back; completing it on the watch completes it in Toverse.
- **Scheduling flow**: setting a date in Toverse makes the reminder due that day; Reminders' own "Today
  notification" setting then notifies at the user's chosen time, and Toverse never has to own notifications.
- **Conflicts** are silent by design (R10 is deterministic) but **logged**: the section has a collapsed "Recent
  activity" list ("Completed 'Call dentist' from Reminders", "Kept Toverse's title for 'Taxes' (Reminders had
  'Tax stuff')"). This is the trust surface, modeled on the sync panel's log (SYNC_DESIGN §14).
- **Pause** (keeps links, stops syncing; a paused badge in the status line) and **Disconnect**, which asks: keep
  the mirrored reminders as they are, or remove the ones Toverse created. Toverse to-dos are never removed by
  disconnecting.

### 9.3 First-sync preview

Before the first run the section shows a dry-run summary from `reconcile()` with `dryRun: true`:

> **12 reminders** will be added to Toverse (9 to Inbox, 3 to _Home_).
> **5 to-dos** will be created in Reminders (_Home_).
> **2 pairs** look like the same item and will be linked, not duplicated: "Renew passport", "Buy filters".
> **3 repeating reminders** stay in Reminders only.

With **Start syncing** and **Change lists**. The same screen appears whenever a new list is added to the pairing.

### 9.4 Dates and notifications

Toverse writes **date-only** due dates and never invents a time: Reminders notifies all-day reminders at the
user's "Today notification" time, and a time the user set in Reminders survives Toverse rescheduling the date.
A reminder due in the past shows in Toverse's Today (DATA_MODEL §2's derived bucket) and as overdue in Reminders,
which is what both apps mean by it. A Toverse deadline adds a single alarm at the deadline alarm time (§7.1), so Reminders also notifies when a deadline arrives.

### 9.5 Saying the lossy parts once

The section's footer, and the first-sync preview, carry a fixed note: "Tags, checklists, flags and priorities stay in the app you set them in. Repeating reminders aren't synced." Linked to the user guide page.
Nothing per-item nags about this.

### 9.6 Error states

| State                                      | Shown as                                                                                                     |
| ------------------------------------------ | ------------------------------------------------------------------------------------------------------------ |
| Access revoked in System Settings          | Status line turns to "Access to Reminders was turned off" with Open System Settings; links kept; sync paused |
| A paired list disappeared                  | Toast once, pairing row removed, to-dos kept and unlinked                                                    |
| `save` fails for some records              | Those records stay dirty and retry next run; after three failures the activity log shows them with the error |
| Another device holds the bridge lock (P3+) | Section shows who, with Take over                                                                            |
| PocketBase offline                         | Nothing changes: the bridge works on the local store; the sync engine queues as usual                        |

## 10. Persisted state

All in the sync `KeyValueStore` (A5's Tauri store on macOS), namespaced per user like the engine's own keys
(SYNC_DESIGN §7), so switching users or "Log out and erase" behaves the same way:

| Key                                      | Shape                                                                                                                                                |
| ---------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `toverse.reminders.v1.<userId>.settings` | `{ schemaVersion, enabled, outbound, deleteBehavior: 'remove' \| 'complete', deadlineAlarmTime: 'HH:MM', pairings: Pairing[], completedWindowDays }` |
| `toverse.reminders.v1.<userId>.links`    | `Link[]` with `retired: boolean`                                                                                                                     |
| `toverse.reminders.v1.<userId>.shadow`   | `Record<taskId, MirroredFields>`                                                                                                                     |
| `toverse.reminders.v1.<userId>.log`      | last 200 activity entries                                                                                                                            |

```ts
interface Pairing {
  listId: string;
  listTitle: string;
  target: { kind: 'inbox' } | { kind: 'project'; projectId: string };
}
interface Link {
  taskId: string;
  reminderId: string;
  externalId: string | null;
  listId: string;
  retired: boolean;
}
```

No PocketBase schema change in v1 (R9). The flag `integration.appleReminders` is seeded in a Go migration like
every flag (FEATURE_FLAGS §7), and is registered in `src/flags/registry.ts`. Links are written **before** the
store actions that depend on them are dispatched, so a crash can't leave a created reminder unknown to the
bridge (it would otherwise be imported as new on the next run: a duplicate).

## 11. Shell changes: Info.plist, entitlements, capabilities

All in `src-tauri/`, in R1/R2, documented in `src-tauri/CLAUDE.md`:

- **`Info.plist`** (new, merged by Tauri into the bundle and embedded into the dev binary):
  `NSRemindersFullAccessUsageDescription` ("Toverse keeps your to-dos and the Reminders lists you choose in
  step.") and, for completeness, `NSRemindersUsageDescription` with the same text.
- **`Entitlements.plist`** (new) with `com.apple.security.personal-information.calendars` = true, referenced from
  `tauri.conf.json` → `bundle.macOS.entitlements`. Applied at signing; the hardened runtime denies silently without
  it. Unsandboxed, as today.
- **`bundle.macOS.minimumSystemVersion`: `"14.0"`** (R15).
- **Capabilities**: `capabilities/default.json` adds `reminders:default` (the eight commands). Nothing else
  widens.
- **Opener**: if `tauri-plugin-opener` is adopted for `open`/`open_privacy_settings`, its permission is scoped to
  those two URL schemes.
- The TODO(I1) CSP work is unaffected: the bridge makes no network requests.

## 12. Testing

| Layer           | How                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mapping.ts`    | Unit tests: every row of §7 both ways; date components at DST boundaries and in three time zones; time preservation; the deadline alarm (added, moved, cleared, user alarms untouched)                                                                                                                                                                                                               |
| `reconcile.ts`  | Unit tests with the fake adapter and sample `ThingsData`: each cell of §8.3; creates both ways; first-sync twin matching; deletes (§8.4); unpaired-list round trip; repeating reminders skipped; **convergence** (two consecutive runs with no external change produce zero writes) and **idempotence** (replaying a run's output is a no-op) as property-style tests over randomized edit sequences |
| `scheduler.ts`  | Fake timers: debounce, single-flight, dirty re-run, the `replaceAll` hold                                                                                                                                                                                                                                                                                                                            |
| Settings UI     | Stories for every state in §9 (disconnected, denied, choosing lists, preview, syncing, paused, error, mobile) on the fake adapter; play tests for connect and pairing                                                                                                                                                                                                                                |
| Rust plugin     | `cargo test` for the JSON mapping and date-component conversion (runs anywhere); `cargo check`/`clippy` for the stub on Linux CI; an optional `macos-latest` job compiling the real plugin. EventKit itself can't be exercised in CI (no TCC grant on runners), so R8's manual checklist covers it                                                                                                   |
| End to end (R8) | On a real Mac with iCloud: Siri capture → Inbox; complete on iPhone → Logbook; schedule in Toverse → due in Reminders; move between lists; delete both ways; revoke access; relaunch catch-up; two consecutive launches produce no writes                                                                                                                                                            |

## 13. Implementation tasks

The task table lives in [ROADMAP.md → Epic R](ROADMAP.md#epic-r-apple-reminders-sync). R3, R4 and R5 are built; R1's configuration and R2's plugin are written and cross-checked for the macOS target but wait for the owner's Mac. In short: R1 spike
(permissions and bindings on a real Mac), R2 the Rust plugin, R3 the TypeScript adapter contract, fake, link
store and flag, R4 mapping and reconciler (pure, Opus review), R5 Settings section mockup, R6 wiring (import
first, then outbound), R7 badge and Open in Reminders, R8 real-Mac verification, docs and rollout, R9 deferred
iOS and the server-side external id and bridge lock.

## 14. Rejected alternatives

- **CloudKit.** The owner's original framing. Reminders stores its data in Apple's own private CloudKit
  container, which third-party apps cannot access; the only supported door to Reminders data is EventKit on a
  device. Using CloudKit as a _transport_ for Toverse's own data would be a second sync backend beside
  PocketBase, with no benefit for Reminders integration, and would tie the web build to nothing (CloudKit JS
  needs an Apple developer account's container and still wouldn't see Reminders).
- **CalDAV against iCloud.** Reminders used to be visible as VTODO items over `caldav.icloud.com`, which would
  have allowed a server-side bridge that runs with the app closed. Since the iOS 13 "upgraded Reminders" format,
  upgraded accounts' reminders are no longer served over CalDAV, and the API was never documented. Not viable.
- **AppleScript / JXA**, **Shortcuts automations**: slow, no change notifications, no iOS; see §5.
- **Importing Toverse into Reminders wholesale** (every project a list): pairing by choice (R7) keeps Someday
  lists and large archives out of Reminders, where they'd only add noise to its Today and notifications.
- **Timestamp-based conflict resolution**: EventKit's `lastModifiedDate` is updated by iCloud syncs themselves
  and Toverse has no per-field timestamps; R10's deterministic rule is explainable and testable.

## 15. Open questions for the owner

Settled on 2026-10-04, after R0's first draft:

| Question            | Answer                                                                                                                                                                  |
| ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Deadlines           | **Both dates, deadline as an extra alarm.** Due date = scheduled date; the deadline becomes one absolute-date alarm, Toverse → Reminders only (R11, §7.1)               |
| Deadline alarm time | **A per-device setting, default 09:00** (§7.1)                                                                                                                          |
| Minimum macOS       | **Require macOS 14** for the whole app (R15)                                                                                                                            |
| Outbound default    | **Off until the owner turns it on** (§4, §9.1)                                                                                                                          |
| Trash               | **Delete the reminder** by default; "complete it instead" stays a setting (R12)                                                                                         |
| Background bridge   | **Not planned.** While the app is open (even minimized) the bridge syncs continuously (§8.6); a fully quit app catches up at the next launch. No menu-bar or agent mode |
