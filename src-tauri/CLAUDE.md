# src-tauri/CLAUDE.md

The Tauri 2 shell for **Toverse** (macOS today; iPhone comes in roadmap `A2`). Read the root `CLAUDE.md` and
`ROADMAP.md` first.

## Commands

| Command                          | Does                                                                            |
| -------------------------------- | ------------------------------------------------------------------------------- |
| `npm run tauri dev`              | Builds the Rust binary (first time only), starts Vite, opens the Mac app window |
| `npm run tauri build`            | Release build: `dist/` via `npm run build`, then a signed(-ish) `.app` + `.dmg` |
| `npm run tauri build -- --debug` | Debug build (faster, unoptimized, unminified) — useful for checking the bundle  |

## Cost

**The first Rust build takes minutes** (compiling Tauri and its dependencies from scratch). Incremental builds
after that are much faster, but still slower than the Vite/Storybook feedback loop. Prefer `npm run storybook` or
`npm run dev` (plain browser) for UI work; only reach for `tauri dev`/`tauri build` when you specifically need to
verify the native shell (window chrome, bundling, roadmap `A1`/`A2`/`A5`/Integration).

## The bundle identifier must never change

`com.danbowling.toverse` (in `tauri.conf.json`, `identifier`) is the reverse-DNS app id used for macOS Gatekeeper,
Keychain entries, and — once `A2` lands — the iOS bundle id and code signing. Changing it after the app has been
installed anywhere orphans that install's settings and stored data. Treat it as immutable.

## Paths not to read

`target/` (Rust build output — huge, and not useful to read) and `gen/schemas/` (generated JSON-schema files for
the capabilities system). Both are gitignored. `gen/` itself is **not** ignored as a whole: the iOS Xcode project
(`gen/apple/`) lands in `A2` and is committed.

## iOS

Not set up yet — that's roadmap `A2` (`tauri ios init` + simulator). This shell only targets macOS for now.

## TODO(I1): CSP and fonts

`app.security.csp` is `null` in `tauri.conf.json`. Set a real Content-Security-Policy once the PocketBase URL per
environment is known (it needs a `connect-src` entry for the API/realtime endpoint). While at it, consider
bundling the app's fonts locally instead of loading them from Google Fonts, so the app works fully offline.

`A5` needed no change here for dev: with `csp` still `null` there's no policy to add a `connect-src` entry to, so
the webview already reaches `http://127.0.0.1:8090` (PocketBase's default CORS is permissive) — confirmed by an
actual `npm run tauri dev` run against the local backend. When `I1` sets a real CSP, its `connect-src` needs to
list the production PocketBase origin (and `http://127.0.0.1:8090` too, if dev builds should keep working against
`mise run backend`).

## Storage (A5): `tauri-plugin-store`

The sync engine's `KeyValueStore` (`src/sync/CLAUDE.md`, `SYNC_DESIGN.md` §15) is backed by
[`tauri-plugin-store`](https://github.com/tauri-apps/plugins-workspace/tree/v2/plugins/store) on macOS —
`TauriStore` (`src/sync/storage/tauriStore.ts`) wraps it, and `src/sync/tauriAuthStore.ts` adapts the same store
into a PocketBase `AsyncAuthStore` for the session token. `src/sync/storage/factory.ts`'s `createStorage()` picks
this over the browser's `IndexedDbStore`/`LocalAuthStore` fallback via `isTauri()` (`@tauri-apps/api/core`) — see
`src/sync/README.md` §7 and `SYNC_DESIGN.md` §13/§15 for how the rest of the engine uses it.

- **Rust crate**: `tauri-plugin-store = "2"` (resolves to `2.4.5`, matching the `@tauri-apps/plugin-store` npm
  package), registered in `src/lib.rs`'s `Builder`.
- **Capabilities**: `capabilities/default.json` grants only the six permissions `TauriStore` actually calls —
  `store:allow-load`, `-get`, `-set`, `-delete`, `-keys`, `-save` — not the plugin's full default set (which also
  allows `clear`/`reset`/`has`/`values`/`entries`/`length`/`reload`, none of which `KeyValueStore` needs).
- **Where the file lives**: one store file, `sync.json`, in the app's data directory —
  `~/Library/Application Support/com.danbowling.toverse/sync.json` on macOS (the identifier above, so it moves
  if that ever legitimately changes, which it shouldn't). It holds every signed-in user's namespaced sync keys
  (`toverse.sync.v1.<userId>.<cache|outbox|meta|quarantine|recovery>`, SYNC_DESIGN §7), `toverse.sync.lastUser`,
  and the session token under `toverse.auth` (`tauriAuthStore.ts`) — all in one JSON file, since the plugin has
  no notion of separate "databases" the way IndexedDB does.
- **Durability**: the store is opened with `autoSave: false` — `TauriStore.set`/`.delete` explicitly `await
store.save()` before resolving, so a caller that awaits the outbox write (SYNC_DESIGN §4 rule 3) knows it's
  actually on disk, not just staged in the plugin's in-memory copy.
- **Inspecting it**: `cat "$HOME/Library/Application Support/com.danbowling.toverse/sync.json" | python3 -m
json.tool` while the app is closed (or open — the plugin holds its own in-memory copy and only writes on
  `save()`, but every `TauriStore` write always calls `save()`, so the file on disk is never stale relative to
  what the app has durably committed). `toverse.auth`'s value is itself a JSON string (PocketBase's
  `AsyncAuthStore` serialization, `{"token": "...", "record": {...}}`) — parse it again to read the token/record.
- **Clearing it**: quit the app, then delete the file (`rm "$HOME/Library/Application Support/com.danbowling.toverse/sync.json"`) or the whole app-data directory — the next launch creates a fresh empty store the same way a
  browser's IndexedDB starting empty does, and (with no `toverse.auth`/`toverse.sync.lastUser`) falls through to
  dev auto-login or the login screen exactly like a first run. There's no in-app "reset" for this store yet
  (unlike the browser's `DevMenu` "Reset" in local mode) — it's a manual file delete.

## Apple Reminders plugin (R1, R2): `tauri-plugin-reminders`

A thin EventKit adapter for the Reminders sync (Epic R; design in `REMINDERS_SYNC.md`, §5, §6.2, §7.1, §11). It
turns EventKit into JSON and forwards the change notification; **it decides nothing**, every mapping and merge
rule is TypeScript (`src/reminders/`, tasks R3+). Status: written and type-checked, **not yet run on a Mac**; the
checklist below is what the owner runs.

```
plugins/reminders/
  Cargo.toml, build.rs      path dependency of this crate; build.rs lists the eight commands
  permissions/              default.toml (hand-written) + autogenerated/ and schemas/ (written by build.rs, committed)
  src/lib.rs                plugin init, the eight #[tauri::command]s, the two events
  src/models.rs             serde types, camelCase, REMINDERS_SYNC §6.2 field for field
  src/mapping.rs            pure and tested on every host: date/time/instant parsing, priority, status strings
  src/macos.rs              #[cfg(target_os = "macos")]: worker thread owning the EKEventStore (objc2-event-kit)
  src/stub.rs               every other target: `authorization_status` is `unavailable`, the rest error
```

**Shell configuration** (all in this directory):

- `Info.plist` (new): `NSRemindersFullAccessUsageDescription` and `NSRemindersUsageDescription`. Tauri merges it into
  the `.app` and, in `tauri dev`, embeds it into the bare dev binary. Without a usage string macOS **denies silently,
  with no prompt** and no entry in System Settings → Privacy & Security → Reminders.
- `Entitlements.plist` (new), referenced from `tauri.conf.json` → `bundle.macOS.entitlements`:
  `com.apple.security.personal-information.calendars`. The hardened runtime denies silently without it (one
  entitlement gates Calendar and Reminders). The app stays unsandboxed.
- `bundle.macOS.minimumSystemVersion` is **`14.0`** (decision R15): the app no longer launches on macOS 13. The
  plugin also checks `NSProcessInfo.operatingSystemVersion` at runtime and reports `unavailable` below 14.
- `capabilities/default.json` grants `reminders:default`, which is exactly the eight commands.

**Permissions files.** `permissions/default.toml` is hand-written (the `default` set). `permissions/autogenerated/`
(`commands/*.toml`, `reference.md`) and `permissions/schemas/schema.json` are generated by `build.rs` on every build
and committed, as the official Tauri plugins do. To add a command: add its name to `COMMANDS` in `build.rs`, write
the `#[tauri::command]`, register it in `generate_handler!`, add `allow-<name>` (dashes) to `default.toml` if the
default set should grant it, then build and commit what changed under `permissions/`.

**Command semantics the TypeScript side can rely on** (not all spelled out in the spec):

- `save` is **all-or-nothing**: the whole batch is validated first (dates, priority, alarm instants), saved with
  `commit: false`, then committed once. Any failure calls `EKEventStore.reset()` (discarding the uncommitted batch)
  and the command rejects. Results come back in input order with `{ id, externalId }`, read after the commit.
- `ReminderUpsert` is a patch. Absent field = unchanged; `null` = clear (`notes`, `url`, `completionDate`, `due`).
  `listId` is always required; naming a different list moves the reminder. Setting `completed` stamps "now" in
  EventKit, so pass `completionDate` too to preserve the real one.
- Deadline alarm (§7.1): `deadlineAlarmDate` (ISO instant) ensures exactly one alarm at that absolute date;
  `previousDeadlineAlarmDate` removes the alarm at exactly that date. Replace = both; clear = previous only. Alarms
  at other dates are never touched. Alarms are matched by rounded milliseconds.
- `fetch({ listIds, completedAfter })`: incomplete reminders in those lists plus completed ones at or after
  `completedAfter`; **without** `completedAfter`, every completed reminder. An empty `listIds` returns `[]` (never
  "all lists"); an unknown list id is an error (a missing list must not read as "everything in it was deleted").
- `remove(ids)` skips ids that no longer exist (a retry is harmless) and errors on an id that isn't a reminder.
- Priorities are folded to `0 | 1 | 5 | 9` on read (EventKit's 2-4 become 1, 6-8 become 9) and only those four are
  accepted on write. `writeOnly` authorization reads as `denied`. List colors are `#rrggbb` (sRGB) or `null`.
- Errors reach JavaScript as plain strings. Events: `reminders://changed` (no payload, at most one per 300 ms) and
  `reminders://authorization-changed` (payload: the new status string).

### Verifying (no Mac needed for the first two)

| Check                                                                     | Where | What it proves                                                    |
| ------------------------------------------------------------------------- | ----- | ----------------------------------------------------------------- |
| `cargo test -p tauri-plugin-reminders` (from `src-tauri/`)                | any   | JSON shapes, date/time/instant mapping, validation                |
| `cargo check` (and `cargo clippy`, `cargo fmt --all`)                     | Linux | The stub path, permissions and capabilities resolve at build time |
| `CC_aarch64_apple_darwin=clang cargo check --target aarch64-apple-darwin` | Linux | The EventKit code **type-checks** against `objc2-event-kit` 0.3.2 |
| Real run, checklist below                                                 | a Mac | Everything that can only fail at runtime                          |

The darwin cross-check needs `clang` on the Linux host (objc2's exception helper compiles one `.m` file with no
headers, so no SDK is required) and, on Linux, the GTK/WebKit dev packages that Tauri's own build needs
(`libwebkit2gtk-4.1-dev`, `libgtk-3-dev`, ...). It checks types and API names only; it says nothing about threading,
TCC or EventKit behavior.

### R1 spike checklist (owner, on a Mac with iCloud, Xcode command-line tools, macOS 14+)

The five goals of `REMINDERS_SYNC.md` §5; tick each one, and write what you found back here. Run `npm run tauri dev`
and use the web inspector's console in the app window (right-click → Inspect Element). With `invoke` bound to
`window.__TAURI_INTERNALS__.invoke`:

```js
const invoke = window.__TAURI_INTERNALS__.invoke;
await invoke('plugin:reminders|authorization_status');
await invoke('plugin:reminders|request_access');
const lists = await invoke('plugin:reminders|lists');
await invoke('plugin:reminders|fetch', { listIds: [lists[0].id], completedAfter: null });
```

- [ ] **1. The permission prompt appears from `tauri dev`.** `request_access` shows the system prompt (the first time;
      reset with `tccutil reset Reminders` if you have been asked before) and resolves to `fullAccess`. If `tauri dev`
      never prompts (the bare binary may not carry the plist, or TCC attributes the request to the terminal), build
      with `npm run tauri build -- --debug` and launch the `.app`. For a signed build also confirm the entitlement
      with `codesign -d --entitlements - Toverse.app` (it must list
      `com.apple.security.personal-information.calendars`).
- [ ] **2. Lists and reminders fetch through the completion blocks.** `lists` returns your lists with the right
      `isDefault`, `source` and `color`; `fetch` returns the incomplete reminders and, with `completedAfter` set to an
      ISO instant, only the recently completed ones. Confirm that nothing hangs (a fetch that never resolves points at
      the completion block or the worker channel).
- [ ] **3. A reminder saves and the change notification arrives.** `save([{ listId, title: 'Toverse spike' }])`
      returns `{ id, externalId }` and the reminder shows in the Reminders app. Edit a reminder in the Reminders app and
      confirm `reminders://changed` reaches the webview (listen with
      `const { listen } = await import('/node_modules/@tauri-apps/api/event.js'); listen('reminders://changed', console.log)`,
      or temporarily with a `console.log` in the Rust `Event::Changed` branch), once per burst. **If it never fires,
      the likely cause is that the worker thread runs no run loop** (EventKit may deliver the notification through the
      run loop of the thread that created the store); the fix is to give the worker one (spin `NSRunLoop` between
      channel polls in `Worker::run`) or to create the store on the main thread.
      Also revoke access in System Settings and confirm `reminders://authorization-changed` fires when you return to
      the app.
- [ ] **4. `NSDateComponents` round trip without time-zone drift.** Save `due: { date: '2026-12-31' }` (all-day) and
      `due: { date: '2026-12-31', time: '23:30' }` (with and without `timeZone: 'Europe/Berlin'`), then `fetch` and
      compare: the strings must come back identical. Repeat after changing the Mac's time zone in System Settings: the
      all-day date must not move, and the Reminders app must show the same day and time. Also read a reminder created
      in the Reminders app (all-day and timed) and check what `timeZone` it reports.
- [ ] **5. An absolute-date alarm on another day than the due date** (§7.1). Save a reminder due today with
      `deadlineAlarmDate` set to a day later (an ISO instant), and one with a deadline alarm and **no** due date.
      Check how the Reminders app displays each (a bare alarm may render badly; if so the spec says to also set the due
      date for that case). Set an alarm a few minutes ahead and confirm a notification fires. Then replace it
      (`deadlineAlarmDate` new, `previousDeadlineAlarmDate` old) and clear it (`previousDeadlineAlarmDate` only), after
      adding your own alarm in the Reminders app: yours must survive.

Also worth a glance while you are there: a reminder saved to a list that does not allow changes rejects cleanly; `save`
with one bad record in the batch leaves the others unsaved; `open` opens the right reminder (the deep link takes the
external id and is undocumented, with a fallback that just activates Reminders); `open_privacy_settings` lands on
Privacy → Reminders; and CPU stays idle (the worker blocks on its channel, it does not poll).

### The Swift fallback

REMINDERS_SYNC §5 allows this if the Rust bindings fight you for more than a day on a spike goal: replace only
`src/macos.rs` with a Swift implementation behind `swift-rs` (`SwiftLinker` in `build.rs`, `@_cdecl` entry points
exchanging the same JSON strings), keep `models.rs`, `mapping.rs` (its parsing still validates input), `stub.rs`,
the permissions and the eight commands unchanged, and nothing above the adapter notices. Record the decision and the
reason in this section.

## Icons

The bundled icons under `icons/` are the Tauri default placeholders (`tauri init` output). TODO: replace them with
a real Toverse icon via `npm run tauri icon <path-to-source-image>` before shipping.
