# Roadmap: Tauri 2 apps + PocketBase backend

Goal: run the app (**Toverse**) natively on macOS and iPhone (Tauri 2), backed by a self-hosted PocketBase server with
realtime sync between devices.

This roadmap builds on the existing documents. Read them before starting any task:

- [`DATA_MODEL.md`](DATA_MODEL.md): entities, business rules, the PocketBase schema (§5) and the sync strategy (§6).
- [`CONVERSION_SPEC.md`](CONVERSION_SPEC.md): component conventions (DOM and class-name parity, stories, store hooks).
- [`README.md`](README.md): commands and project layout.

---

## Decisions (settled 2026-09-24)

| Topic       | Decision                                                    | Consequences                                                                                                                                                                                            |
| ----------- | ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Hosting     | **VPS + Caddy**                                             | PocketBase runs as a systemd service behind Caddy with automatic HTTPS. Backups are taken of `pb_data`. HTTPS is required anyway, because iOS blocks plain-HTTP connections                             |
| Sign-in     | **Email + password**                                        | `authWithPassword`, token refresh, a login screen. No OAuth2 or SMTP needed for now                                                                                                                     |
| Signups     | **Only the owner**                                          | The `users` collection `createRule` stays locked (`null`, meaning superuser only). Accounts are created in the PocketBase admin UI, with no signup UI                                                   |
| iPhone UI   | **Full touch adaptation** in this round                     | Drawer sidebar, tap selection, an explicit edit affordance, long-press drag, safe-area insets, mobile stories                                                                                           |
| Backend     | **Go module** embedding PocketBase v0.40                    | `backend/` with Go migrations, API-rule tests, and room for hooks. Needs Go 1.27                                                                                                                        |
| iOS install | **Own devices, development signing** from Xcode             | No TestFlight or App Store work. A _free_ Apple account's builds expire after 7 days, while a paid account's development builds last a year                                                             |
| App name    | **Toverse**, bundle identifier **`com.danbowling.toverse`** | Display name for the Mac and iOS apps. The identifier is the reverse-DNS form of danbowling.com. It must not change once the app is installed, because settings, stored data and signing are tied to it |

## Status (2026-09-26)

| State                         | Tasks                                                                                                                             |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| ✅ Done                       | P0.1–P0.6, A1, B1, B2, B3, A3 (spec), A4, W1, B4, W2, B5a, B5b, B7, B6, **A5 (macOS)**, Track M (M0–M11)                          |
| ▶️ Next                       | **None** — everything left is blocked by a deferred task (below)                                                                  |
| ⏸ Deferred                    | **A2** (iOS build — also **A5's iOS half**), **B8** (deployment), **V2-GC** (tombstone GC). See [Deferred tasks](#deferred-tasks) |
| ⛔ Blocked by a deferred task | I1, I2 (by A2 and B8)                                                                                                             |

## Target repo layout

```
/                 React app + Storybook (unchanged location)
  index.html, src/main.tsx   app entry (new, P0.1)
  src/sync/                  PocketBase sync engine (W2, B5a, B5b, B7)
src-tauri/        Tauri 2 shell: Rust, config, iOS project (new, A1/A2)
backend/          Go module: PocketBase + migrations + tests (new, B1)
deploy/           Caddyfile, systemd unit, backup script (new, B8)
mise.toml         node 24, go 1.27, rust with iOS targets, and all dev tasks (P0.6)
CLAUDE.md         agent context: commands, layout, conventions (P0.6); plus backend/ and src-tauri/ ones
.claude/          launch.json (dev servers) + settings.json (permission allowlist) (P0.6)
```

## Local development

### Workflows

| What you're doing       | Command                                                               | Runs against                                                                                                     |
| ----------------------- | --------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------- |
| Building components     | `npm run storybook` (port 6006)                                       | In-memory store with sample data. No backend needed                                                              |
| Full stack in a browser | `mise run dev`                                                        | Vite (5173) + local PocketBase (8090), seeded                                                                    |
| Mac app                 | `npm run tauri dev`                                                   | Same local PocketBase                                                                                            |
| iPhone simulator        | `npm run tauri ios dev`                                               | The simulator shares your Mac's network, so `http://127.0.0.1:8090` works                                        |
| Real iPhone             | `npm run tauri ios dev` with `TAURI_DEV_HOST` set to the Mac's LAN IP | Dev builds only: an ATS local-networking exception, or an HTTPS tunnel. Production builds never allow plain HTTP |
| Backend only            | `mise run backend`                                                    | `go run . serve`. Migrations apply automatically under `go run`                                                  |
| Verify everything       | `mise run check`                                                      | Everything listed under the `check` task below                                                                   |

### mise tasks (P0.6)

| Task      | Does                                                                                                                                                                                                                                                                     |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `check`   | Everything below, non-interactive, one pass/fail exit code, quiet output: <br>• `npm run typecheck` <br>• `vitest run` (unit tests and all stories as headless tests) <br>• `go test ./...` in `backend/` <br>• `prettier --check` <br>• the generated-types drift check |
| `dev`     | Starts PocketBase and Vite together (seeds first if the data folder is empty)                                                                                                                                                                                            |
| `backend` | PocketBase only                                                                                                                                                                                                                                                          |
| `seed`    | Creates the dev superuser and dev user with fixed, documented local-only credentials, and loads `src/fixtures`                                                                                                                                                           |
| `reset`   | Deletes the local data folder, then seeds                                                                                                                                                                                                                                |
| `typegen` | Regenerates `src/sync/pb-types.ts` from the running schema (`pocketbase-typegen`)                                                                                                                                                                                        |

### Conventions for Claude Code

- **`CLAUDE.md` is the entry point.** It covers the commands, the layout, links to the doc sections (without
  copying them), and the model-delegation preference (Opus plans and reviews, Sonnet implements, Haiku handles
  mechanical edits). It lists the folders not to read: `node_modules`, `pb_data*`, `dist`, `storybook-static`,
  `src-tauri/target`, `src-tauri/gen`. `backend/CLAUDE.md` and `src-tauri/CLAUDE.md` cover their own areas.
- **Verify with `mise run check`** before reporting a task as done. Watch modes are never the default: tests use
  `vitest run`, and nothing waits for input.
- **Dev servers go through `.claude/launch.json`**: Storybook 6006, Vite 5173 (`strictPort`), PocketBase 8090.
  Claude Code's preview tools start, reuse and read logs from them, so there are no ad-hoc background processes.
  Ports are fixed so agents never have to find one.
- **Parallel agents are isolated.** PocketBase reads `PB_PORT` and `PB_DATA_DIR` from the environment, and the
  frontend reads `VITE_PB_URL`. Each worktree gets its own gitignored `pb_data`. Integration tests start
  PocketBase on a random free port in a temporary folder, so they never touch the dev instance.
- **Stories are tests.** Storybook's Vitest add-on runs every story headlessly inside `check`, so the browser is
  only needed for visual and interaction checks.
- **The schema has one source of truth.** Go migrations define it. `src/sync/pb-types.ts` is generated from it and
  never hand-edited, and `check` fails if it is stale. Mappers are written against the generated types.
- **Tauri builds are expensive.** Most UI work happens in Storybook and Vite. Tauri and iOS builds are only for
  A1, A2, A5 and Integration. The iOS simulator tool can screenshot and tap through the app so agents can
  verify behavior on the phone.
- **Permissions and formatting.** `.claude/settings.json` allowlists `npm run *`, `mise run *`, `go test`,
  `go run` and `vitest`. A PostToolUse hook runs Prettier on edited files, so agents don't have to format.

## Model assignment

- **Opus:** decisions, specs, security review, sync-engine design, a review pass at the end of each phase, and the
  final cross-device verification. Opus writes specs and reviews; it doesn't do bulk editing.
- **Sonnet:** implementation.
- **Haiku:** mechanical edits (config, scripts, fixtures, doc syncing).

Each task below lists its model, what it depends on, and when it is done.

---

## Phase 0: Prerequisites

| ID   | Task                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   | Model                   | Depends on       | Done when                                                                                                                                |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| P0.1 | App entry point: `index.html`, `src/main.tsx` rendering `<ThingsProvider>` + `<ThingsApp>` (sample data for now), and `dev`, `build` and `preview` scripts                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Sonnet                  | —                | `npm run dev` shows the app in a browser. `npm run build` outputs `dist/`                                                                |
| P0.2 | Add **Vitest** (`test` script). Port the throwaway `reorderKeys` / `diffThingsData` checks into real tests                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             | Haiku                   | —                | `npm test` passes in CI mode                                                                                                             |
| P0.3 | Give the fixtures PocketBase-valid ids (15 characters, `[a-z0-9]`), keeping the stories working                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Haiku                   | —                | Every fixture id matches `^[a-z0-9]{15}$`, and all stories render                                                                        |
| P0.4 | One-off `npm run format` commit (Prettier), kept separate from any other change                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | Haiku                   | —                | `npm run format:check` is clean                                                                                                          |
| P0.5 | Add `go = "1.27"` and `rust` (with targets `aarch64-apple-ios`, `aarch64-apple-ios-sim`) to `mise.toml`. Check the mise rust `targets` option works                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Haiku                   | —                | `mise install` gives working `go`, `cargo` and `rustup target list --installed`                                                          |
| P0.6 | **Developer loop** (see [Local development](#local-development)): <br>• root `CLAUDE.md` (backend/ and src-tauri/ ones come with B1/A1) <br>• mise tasks `check`, `dev`, `backend`, `seed`, `reset`, `typegen` <br>• Storybook Vitest add-on (stories as tests) <br>• `.claude/launch.json` with fixed ports and Vite `strictPort` <br>• `PB_PORT` / `PB_DATA_DIR` / `VITE_PB_URL` <br>• `.claude/settings.json` allowlist + Prettier hook <br>The backend-dependent tasks (`backend`, `seed`, `reset`, `typegen`, `go test` in `check`) are written as stubs that skip cleanly until B1 lands, and are finished in B1 | Sonnet, **Opus** review | P0.1, P0.2, P0.5 | From a clean checkout: `mise install && npm ci && mise run check` passes, and Claude Code's preview can start Storybook and Vite by name |

## Track A: Tauri 2 (macOS + iPhone)

| ID  | Task                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | Model        | Depends on       | Done when                                                                                                                                                                                                                                                                                                                                  |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------ | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| A1  | Scaffold `src-tauri/` (Tauri 2): app identifier, window size/min-size, `frontendDist: ../dist`, `devUrl` pointing at the Vite dev server (`http://localhost:5173`, or `TAURI_DEV_HOST` for a real device), minimal capabilities. Add `tauri` npm scripts and `.run/` configurations for GoLand                                                                                                                                                                                                                     | Sonnet       | P0.1, P0.5, P0.6 | `npm run tauri dev` opens the Mac app. `tauri build` produces a `.app`. `src-tauri/CLAUDE.md` documents the Tauri commands and their cost                                                                                                                                                                                                  |
| A2  | **⏸ Deferred — see [Deferred tasks](#deferred-tasks).** Set up the iOS build with `tauri ios init`, and run it in the simulator. Development signing: you enter your team in Xcode                                                                                                                                                                                                                                                                                                                                 | Sonnet + you | A1               | The app launches in the iOS simulator and on your iPhone                                                                                                                                                                                                                                                                                   |
| A3  | **✅ Done: [`MOBILE_SPEC.md`](MOBILE_SPEC.md).** **Touch interaction spec**. Covers: sidebar becomes a drawer below a breakpoint; tap selects, and a selection mode replaces cmd/shift-click; an explicit "edit" affordance replaces double-click; dnd-kit `TouchSensor` with a long-press delay; actions bar and floating button sized for touch; `viewport-fit=cover` and safe-area insets; keyboard shortcuts desktop-only; mobile viewports in Storybook                                                       | **Opus**     | P0.1             | The spec is committed as `MOBILE_SPEC.md`                                                                                                                                                                                                                                                                                                  |
| A4  | **✅ Done** (keyboard/simulator check moved to A2). Implement [`MOBILE_SPEC.md`](MOBILE_SPEC.md) in the batches defined in its §7: (a) foundation and layout first, then (b) selection and editing, (c) drag and subtasks, (d) popovers as sheets, in parallel                                                                                                                                                                                                                                                     | Sonnet ×4    | A3               | Every story has a mobile variant, and `mise run check` runs them. Desktop behavior is unchanged. Walkthrough passes in the browser pane's mobile emulation ([MOBILE_SPEC §8](MOBILE_SPEC.md#8-acceptance-a4-done-when)); the simulator/device check moves to A2 while A2 is deferred                                                       |
| A5  | **✅ Done on macOS** (iOS check moved to A2, same pattern as A4). Tauri-backed storage: an auth store and a durable offline-queue backend (`tauri-plugin-store`), implementing the `KeyValueStore` interface (SYNC_DESIGN §15), with the IndexedDB implementation from B5a as the plain-browser fallback. `TauriStore`/`createTauriAuthStore`/`storage/factory.ts` (`src/sync/CLAUDE.md`, `src/sync/README.md` §8); capabilities in `src-tauri/capabilities/default.json` (`src-tauri/CLAUDE.md`'s "Storage (A5)") | Sonnet       | A1, B4           | Token and queue survive quitting the app on both macOS and iOS — verified on macOS via `npm run tauri dev` against a local PocketBase (killed backend, edit stayed queued across a full app quit/relaunch, then flushed once the backend was reachable again); the iOS half waits on A2 (no iOS Tauri target exists yet to verify against) |

## Track B: PocketBase backend + sync

| ID  | Task                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           | Model                                               | Depends on | Done when                                                                                                                                              |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------- | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------ |
| B1  | `backend/` Go module (PocketBase v0.40, Go 1.27). Go migrations create `tags`, `projects` and `tasks` exactly as in DATA_MODEL §5.1 (fields, indexes, `project` cascade delete, `subtasks` json), apply the §5.2 rules, keep the `users` create rule locked, enable batch requests (and set a limit), and enable the rate limiter. Read `PB_PORT` and `PB_DATA_DIR`. Finish the P0.6 backend stubs (`backend`, `seed`, `reset`, `typegen`, `go test` in `check`) and write `backend/CLAUDE.md` | Sonnet (load the `pocketbase-best-practices` skill) | P0.5, P0.6 | `mise run reset && mise run backend` starts with the schema applied and seed data loaded. `mise run check` includes `go test` and the type-drift check |
| B2  | **API-rule security review.** Check that user data is isolated, relations can't point at another user's project or tags, `user` can't be reassigned, and `users` rules are correct                                                                                                                                                                                                                                                                                                             | **Opus**                                            | B1         | Review notes resolved                                                                                                                                  |
| B3  | API-rule tests (`tests.ApiScenario`): isolation between two users, cross-user relation injection, duplicate tag names, cascade delete, and a batch request as a single transaction                                                                                                                                                                                                                                                                                                             | Sonnet                                              | B1         | `go test ./...` passes                                                                                                                                 |
| B4  | **✅ Done: [`SYNC_DESIGN.md`](SYNC_DESIGN.md).** Sync engine design: outbox, coalescing and rate budget, rebase overlay, probe/delta/full resync with rollback detection, tombstones for every delete, error taxonomy and quarantine, auth lifecycle, and the test plan.                                                                                                                                                                                                                       | **Opus**                                            | P0.2       | The design is committed as `SYNC_DESIGN.md`, with a test plan                                                                                          |
| B5a | Pure modules with unit tests: `storage/`, `mappers`, `wire`, `outbox`, `batch`, `budget`, `overlay`                                                                                                                                                                                                                                                                                                                                                                                            | Sonnet                                              | W2         | Unit tests in SYNC_DESIGN §17.1 pass; `mise run check` passes                                                                                          |
| B5b | **✅ Done.** `engine`, `inbound`, `resync`, `tagMerge`, `auth` (dev auto-login), `SyncedApp`, `VITE_SYNC` switch, `onDataChange`, the minimal sync panel and per-record sync issue indicator (§14.1). Integration tests with `test/pbServer.ts`. `src/sync/README.md` and `CLAUDE.md` updated to match the code                                                                                                                                                                                | Sonnet                                              | B5a        | Integration tests in SYNC_DESIGN §17.2 pass; two browser tabs against `mise run dev` stay in sync; SyncLog story still works; `mise run check` passes  |
| B6  | **✅ Done.** Login screen (email + password, no signup) and session handling (refresh, logout, auth-expired). Replaces the dev auto-login (which still runs first in dev builds). "Log out" keeps the per-user cache; "Log out and erase" warns and offers export when anything is unsent (SYNC_DESIGN D8). Stories included                                                                                                                                                                   | Sonnet                                              | B5b        | Log in, reload and stay logged in, and log out — verified in the browser (Tauri/iOS targets land with A1/A2)                                           |
| B7  | **✅ Done.** Sync panel (SYNC_DESIGN §14): readable action labels and record names (§B7.1); **Recovery** (§B7.2, with `RollbackBanner`'s one-time rollback notice); **Recently deleted** with Undo (§B7.3, §6.1); **Log** (§B7.4). Stories included, with mobile variants                                                                                                                                                                                                                      | Sonnet                                              | B5b        | Stories for each new section pass; the panel shows a quarantined write and a recovery slot in `mise run dev`                                           |
| B8  | **⏸ Deferred — see [Deferred tasks](#deferred-tasks).** `deploy/`: Caddyfile, systemd unit, `pb_data` backup job, admin-access IP allowlist, `PB_ENCRYPTION` key, CORS origins for `tauri://localhost` / `http://tauri.localhost`, configure `TrustedProxy` headers (e.g. `X-Forwarded-For` from Caddy) so rate limits apply per client IP, not to Caddy's IP, a deployment README. You provision the VPS, DNS and secrets                                                                     | Sonnet + you                                        | B1         | Backend is reachable over HTTPS, and a backup can be restored                                                                                          |

## Track W: Web-only iteration

While A2 is deferred, the browser build is the main way to work on UI and schema. Changes persist in the
browser, and every data-model change follows the rule in `CLAUDE.md` ("Data-model changes") so the PocketBase
schema never drifts from the client and sync (B5) can be picked up without a reconciliation step.

| ID  | Task                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Model  | Depends on | Done when                                                                                                                     |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------ | ---------- | ----------------------------------------------------------------------------------------------------------------------------- |
| W1  | **Browser persistence.** `src/persistence/`: a storage interface with a localStorage implementation, saving the whole `ThingsData` snapshot after each local change (via `onLocalChange`) and loading it at startup (falling back to the fixtures). The snapshot carries a `schemaVersion`; an ordered list of client migrations upgrades older snapshots. Dates survive the JSON round trip. A dev-only menu resets to the fixtures and exports/imports JSON. Storybook stays in-memory | Sonnet | A4         | Edits survive a reload in `mise run dev`; round-trip, migration and corrupt-snapshot tests pass; `mise run check` passes      |
| W2  | **Tombstones** (SYNC_DESIGN §6). Go migration: `purgedAt` on tasks and projects, `deletedAt` on tags, the partial tag-name index, `deleteRule = null` on all three. Update B3 tests and the spike tests that hard-delete through the API, add rule tests (a client delete is refused; a deleted tag's name can be reused). `mise run typegen`. DATA_MODEL §3.4, §5                                                                                                                       | Sonnet | B4         | Rule tests pass (a client delete is refused; a deleted tag's name can be reused); typegen is current; `mise run check` passes |

## Track M: Motion

Conservative motion polish with [`motion`](https://motion.dev) (formerly Framer Motion). Tasks M0–M11 as specified in [UX_IMPROVEMENTS.md](UX_IMPROVEMENTS.md). Coordinated by Opus with Sonnet implementers. Done: M0–M10 shipped and reviewed (M11); see UX_IMPROVEMENTS.md for the task specs.

## Integration

| ID  | Task                                                                                                                                                                                                                                      | Model                        | Depends on | Done when                                  |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------- | ---------- | ------------------------------------------ |
| I1  | Server URL per environment (local, production); CORS and iOS HTTPS rules checked                                                                                                                                                          | Sonnet                       | A2, B6, B8 | Both apps talk to the production server    |
| I2  | **Two-device verification**: Mac app + iPhone against production. Test realtime edits, offline edits on both devices then reconnecting, concurrent reordering, duplicate tag names, Empty Trash, and resuming the app from the background | **Opus** leads, Sonnet fixes | I1, A4, A5 | Every scenario converges with no data loss |

---

## Deferred tasks

These tasks are postponed on purpose, not forgotten. Each entry says what the task does, why it matters, what it
depends on, what it blocks, and what's needed to resume it.

### A2: iOS build (simulator and your iPhone)

- **What:** generate the iOS project (`npm run tauri ios init` → `src-tauri/gen/apple/`, committed except build
  output), then run Toverse in the iOS simulator (`npm run tauri ios dev`) and on your iPhone with development
  signing.
- **Value:**
  - It's the first time Toverse runs as an iPhone app.
  - It validates the mobile UI (A4) on real safe areas, a real software keyboard and real WKWebView behavior,
    which browser emulation only approximates.
- **Depends on:** A1 (done), P0.5 (Rust iOS targets, done), and full Xcode installed, not just the command-line
  tools. It also needs you, because signing can't be automated:
  - An Apple ID added in Xcode → Settings → Accounts.
  - The development team selected for `com.danbowling.toverse`.
  - Developer Mode turned on on the iPhone.
  - A free Apple account's builds expire after 7 days; a paid account's development builds last a year.
- **Blocks:**
  - A5's iOS half (macOS is done; the code must still be verified against an iOS Tauri target once one exists)
  - I1 and I2
  - The simulator/device part of A4's acceptance, including the check that the software keyboard doesn't
    cover the focused field (browser emulation has no real keyboard)
- **To resume:**
  1. Check Xcode with `xcode-select -p` and `xcodebuild -version`.
  2. Run `npm run tauri ios init` (Sonnet), then commit `src-tauri/gen/apple`.
  3. You set the signing team in Xcode.
  4. `npm run tauri ios dev` in the simulator, then on the device.
  5. For a real device against local PocketBase, see the "Real iPhone" row under
     [Workflows](#workflows): `TAURI_DEV_HOST` plus an ATS local-networking exception for dev builds only.
  6. Add iOS commands and costs to `src-tauri/CLAUDE.md`.

### B8: deployment (VPS + Caddy)

- **What:** `deploy/`: Caddyfile, systemd unit, `pb_data` backup and restore job, admin-access IP allowlist,
  `PB_ENCRYPTION` key, CORS origins for `tauri://localhost` / `http://tauri.localhost`, `TrustedProxy` headers,
  and a deployment README. You provision the VPS, DNS and secrets.
- **Why deferred:** all work happens in dev for now. Nothing sync depends on is configured in `deploy/`: the batch
  API and rate limits live in the backend's own migration (`backend/migrations/1758700005_app_settings.go`), so B4
  and B5 can proceed without it.
- **Constraints to honor when resumed** (B4 designs around them; see [`SYNC_DESIGN.md`](SYNC_DESIGN.md) → Deployment):
  - **Realtime through Caddy:** don't buffer `text/event-stream` responses (Caddy flushes them by default; don't
    override `flush_interval`), and don't set a proxy read or idle timeout shorter than PocketBase's own.
  - **`TrustedProxy`:** set the `X-Forwarded-For` header from Caddy so rate limits apply per client IP. Without it
    every client shares Caddy's IP, and therefore one rate-limit bucket.
  - **Backup restore** rolls the server back in time. Clients follow the rollback rule in `SYNC_DESIGN.md`.
- **Depends on:** B1 (done).
- **Blocks:** I1, I2.
- **To resume:** Sonnet writes `deploy/` and its README against the constraints above; you provision the VPS, DNS
  and secrets; verify the backend is reachable over HTTPS and that a backup can be restored.

### V2-GC: tombstone garbage collection (v2, after production)

- **What:** hard-delete tombstones (purged tasks and projects, deleted tags) older than a retention window, with a
  server cron job in the backend.
- **Why deferred:** tombstones are kept forever for now (SYNC_DESIGN D5). For one user the data stays small, and
  keeping them makes rollback detection exact.
- **Constraints when resumed:**
  - Rollback detection relies on per-collection record counts never decreasing (SYNC_DESIGN §10.3). GC breaks that,
    so it must publish a GC watermark (e.g. a `sync_state` record holding the last GC time and removed counts)
    that clients subtract before comparing.
  - A device offline for longer than the retention window must do a full refetch instead of a delta, and can't
    tell a GC'd record from a rolled-back one.
  - Keep the window long (e.g. 90 days).
- **Depends on:** I2 (the app is in production).
- **To resume:** Opus amends SYNC_DESIGN §6 and §10.3; Sonnet implements the cron job and the client side.

## Suggested order

```
Done:  P0.1–P0.6 · A1 · B1 · B2 · B3 · A3 (spec) · A4 · W1 · B4 · W2 · B5a · B5b · B7 · B6 · A5 (macOS)

Next:  none — everything left is blocked by a deferred task
                      ┌──→ I1 → I2 ──→ V2-GC (deferred, v2)
Deferred:  A2 ────────┤    (A5's iOS half also waits here)
           B8 ────────┘
```

Tracks A and B can run in parallel after Phase 0. The riskiest items are **B4/B5**, where sync bugs lose data
silently, and **B2**, where rule mistakes leak data. Give those the most review.
