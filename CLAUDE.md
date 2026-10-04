# CLAUDE.md

Loaded into every agent session working on this repo. Read `ROADMAP.md` for the full plan and task list before
starting a roadmap task.

## What this is

**Toverse**: a React port of a Things-clone UI, headed toward a native Tauri 2 app (macOS + iPhone) backed by a
self-hosted PocketBase server with realtime sync. The frontend, the PocketBase backend (`backend/`, roadmap `B1`)
and the macOS Tauri shell (`src-tauri/`, roadmap `A1`) exist; iOS (`A2`) and deployment (`B8`) are deferred; see `ROADMAP.md` → Deferred tasks.

Stack: React 19 + TypeScript 7 + Vite 8, Storybook 10 for component development, PocketBase (Go) for the
backend, Tauri 2 for the native shell (macOS scaffolded; iOS planned).

## Directory map

```
index.html, src/main.tsx     App entry
src/components/               One folder per component: X.tsx, X.stories.tsx, index.ts
src/components/Views/         Screen-level views (Inbox, Today, Upcoming, Anytime, Someday, Logbook, Trash, Project)
src/components/ThingsApp/     The full working app
src/state/                    ThingsProvider + reducer + sync hooks (onLocalChange, syncRef)
src/models/                   Types and pure selectors
src/persistence/              Browser persistence: snapshot storage + client schema migrations (W1)
src/sync/                     PocketBase sync engine (designed in SYNC_DESIGN.md, built in W2/B5/B7); pb-types.ts is generated (B1)
src/fixtures/                 Sample data used by stories
src/styles/                   Original CSS (BEM/ITCSS), processed by PostCSS
backend/                      Go module: PocketBase + migrations + tests (B1) — see backend/CLAUDE.md
src-tauri/                    Tauri 2 shell: Rust, config (A1); iOS project comes in A2 — see src-tauri/CLAUDE.md
deploy/                       Caddyfile, systemd unit, backup script (deferred, B8)
docs/                         Hugo documentation site (Hextra theme): homepage, User Guide, Developer Guide
```

Docs: `README.md` (commands, layout), `ROADMAP.md` (the plan and task status), `CONVERSION_SPEC.md` (component
conventions), `DATA_MODEL.md` (entities, business rules, PocketBase schema, sync strategy), `MOBILE_SPEC.md` (compact
layout and touch behavior, drives A4), `UX_IMPROVEMENTS.md` (motion UX plan, Track M), `SYNC_DESIGN.md` (sync engine
design, B4), `src/sync/README.md` (how sync works, start here). `PREFERENCES.md` (per-user preferences, the Settings screen and the pattern for a new synced collection, P0), `FEATURE_FLAGS.md` (feature flag
design, F0), `VIEWS_SPEC.md` (Kanban and matrix views, written by K0 and E0), `AREAS_AND_OKRS.md` (areas as tags,
Focus, and objectives with key results; written by AF0 and O0), `UX_PROBLEMS.md` (known UX problems
awaiting refinement; add to it when you notice one). The **documentation site** (`docs/`, Hugo) holds the
user-facing User Guide, Ways of Working pages and Developer Guide; it summarizes and links to the specs above,
which stay at the root as the source of truth.

## Commands

| Command                        | When                                                                                        |
| ------------------------------ | ------------------------------------------------------------------------------------------- |
| `npm run storybook`            | Building/previewing a component in isolation, in-memory data, no backend                    |
| `mise run dev`                 | Full stack in a browser: Vite (5173) + local PocketBase (8090), seeded                      |
| `npm run tauri dev`            | Mac app against the same local PocketBase (see `src-tauri/CLAUDE.md`)                       |
| `npm run tauri build`          | Release `.app`/`.dmg` (see `src-tauri/CLAUDE.md`)                                           |
| `mise run backend`             | PocketBase only (`go run . serve`)                                                          |
| `mise run seed`                | Load dev superuser/user + fixtures into the local PocketBase                                |
| `mise run reset`               | Wipe local PocketBase data, then reseed                                                     |
| `mise run typegen`             | Regenerate `src/sync/pb-types.ts` from the schema                                           |
| `npm run typecheck`            | `tsc --noEmit` on the app, plus `tsconfig.node.json`                                        |
| `npm test`                     | Vitest `unit` + `storybook` projects: unit tests and every story, headless, once            |
| `npm run test:int`             | Vitest `integration` project: `src/**/*.int.test.ts` against a real PocketBase              |
| `npm run test:storybook-build` | Build Storybook and render every story from it (production React, as Chromatic)             |
| `npm run format`               | Prettier write (rarely needed manually — see the PostToolUse hook below)                    |
| `mise run check`               | **Fast tier, gates a task as done**: typecheck, `npm test`, format, Go tests, typegen drift |
| `mise run check:full`          | Slow tier: `check` plus `test:storybook-build` and `test:int` (~10 min in CI)               |
| `mise run test:timings`        | Run every Vitest project and list the slowest test files and tests                          |
| `mise run docs:serve`          | Docs site with live reload on http://localhost:1313                                         |
| `mise run docs:build`          | Build the docs site into `docs/public`; fails on warnings and broken links (CI)             |

**Definition of done: `mise run check` passes**, plus `mise run check:full` when the change calls for it (below).
`check` is the fast tier. The slow tier (`check:full`) adds the built-Storybook story check and the
real-PocketBase integration tests; CI runs each of those on a pull request only when the PR touches its area,
and the whole suite on `main`.

**Run the full suite yourself when the change warrants it**, judged from what the commit contains, not only
from what CI will pick up:

- Sync engine, state, persistence, data model or backend (`src/sync/`, `src/state/`, `src/persistence/`,
  `src/models/`, `backend/`): run `npm run test:int` locally before committing.
- A story's play function added or changed, or `.storybook/`, `src/test/` touched: run
  `npm run test:storybook-build` (production React behaves differently; see CONVERSION_SPEC.md rule 6).
- Dependency upgrades, build or test config (`package-lock.json`, `vite.config.ts`, `mise.toml`, workflows):
  run `mise run check:full`.
- Debugging an issue that has taken many turns, or a failure you can't reproduce with `check`: run
  `mise run check:full` locally rather than guessing; the slow tier may be what reproduces it.
- When you can't run the slow tier locally (no browser, no Go), ask CI for it instead: put `[full ci]` in the
  commit message or comment `/full-ci` on the pull request.

**Pick a CI marker for every commit you push to `main` and every PR title** (a merge commit includes the PR
title, so the title decides what `main` runs after the merge). Judge from the diff:

- `[skip ci]`: only on direct commits to `main` that can't break anything: Markdown outside `docs/`, comments,
  typos. Never on a PR branch (required checks would never report).
- `[quick ci]`: small, low-risk changes: a copy or style tweak, a test-only change, a one-line fix outside
  `src/sync/`, `src/state/`, `src/persistence/`, `src/models/` and `backend/`. Skips the slow tier and Chromatic.
- No marker: the default for anything else. PRs run the slow checks for what they touch; `main` runs the full
  suite and builds Chromatic when rendering code changed.
- `[full ci]`: dependency upgrades, build or CI config, data-model or sync changes, or anything you aren't sure
  about.
- `[chromatic]`: when a PR changes how components look and the visual diff should be reviewed before merge.
- When in doubt between two, pick the heavier one. Don't write a marker in a message unless you mean it: a
  commit message that merely mentions `[chromatic]` triggers a build.

Before reporting a PR ready or merging it, its CI must be green: in the desktop app, wait for its CI event after
opening the PR (don't poll); in a terminal session, use `gh pr checks <pr> --watch`. When a test or stage is slow
for what it catches, say so (job summaries and `mise run test:timings` show the slowest); see "Test tiers" in
`docs/content/docs/developer-guide/commands.md`.

## Conventions

- **Components**: one folder per component, DOM structure and CSS class names copied from the original Ember
  template, CSF3 stories with a Default story plus one per meaningful state. Full rules in `CONVERSION_SPEC.md`
  ("Component rules").
- **Store/data rules**: don't copy these into this file — they drift. Link to the relevant `DATA_MODEL.md`
  section by anchor instead, e.g. [§3.3 Ordering](DATA_MODEL.md#33-ordering), [§3.1 Status and
  scheduling](DATA_MODEL.md#31-status-and-scheduling), [§6 Sync strategy](DATA_MODEL.md#6-sync-strategy).
- **Ids**: 15 characters, `[a-z0-9]`, client-generated (`src/state/id.ts`), matching PocketBase's id format.
- **`order`**: a fractional-index string. Compare with plain `<`/`>`, **never `localeCompare`** — see
  [DATA_MODEL.md §3.3](DATA_MODEL.md#33-ordering).
- **Data-model changes** (a field, entity, enum value or relation added, removed or changed) update all of these
  in the same commit, so the PocketBase schema never drifts from the client while sync is deferred:
  1. `src/models/types.ts` (and fixtures, selectors, reducer as needed)
  2. `DATA_MODEL.md` (entity tables, §5 PocketBase mapping)
  3. a new Go migration in `backend/migrations`, then `mise run typegen` (never edit an applied migration)
  4. a client migration step in `src/persistence/` that upgrades saved browser snapshots, with a test
- **Documentation**: every task considers whether the docs site (`docs/content/`, Hugo) needs updating, in the
  same commit as the change:
  - **User Guide** (`docs/content/docs/user-guide/`): anything a user can see or do differently: a new or changed
    screen, action, shortcut, list rule or sync behavior. Opt-in features (feature flags with `userOptIn`) go under
    **Ways of Working** (`docs/content/docs/ways-of-working/`), with their status badge kept current
    (Planned → In development → removed once shipped), and on the homepage cards if they're new.
  - **Developer Guide** (`docs/content/docs/developer-guide/`): anything about how the project is built, run,
    tested or structured: commands, mise tasks, env vars, directory layout, architecture, sync, backend, flags.
  - Only describe what's built; mark anything else Planned or In development. Link pages with site-absolute
    paths (`/docs/user-guide/lists/`) and repo files with full GitHub URLs. Specs, the roadmap and task
    definitions stay at the root, not in `docs/`. Run `mise run docs:build` when you touch `docs/` (not part of
    `mise run check`; CI runs it). See `docs/content/docs/developer-guide/documentation.md`.
- **Never hand-edit `src/sync/pb-types.ts`.** It's generated from the PocketBase schema by `mise run typegen`;
  `mise run check` fails if it's stale.

## Dev servers

Start dev servers through `.claude/launch.json` (`storybook` → 6006, `app` → 5173, `backend` → 8090, `docs` → 1313) with Claude Code's preview
tools, not as ad-hoc background processes — Vite runs with `strictPort`, so a stale process on 5173 makes the
real one fail loudly rather than silently picking a different port.

Env vars: `PB_PORT` (default 8090), `PB_DATA_DIR` (default `<worktree>/backend/pb_data`), `VITE_PB_URL` (default
`http://127.0.0.1:8090`, see `.env.development`), `VITE_SYNC` (`pocketbase` by default — real sync against
PocketBase; set to `local` in a gitignored `.env.local` for the W1 localStorage-only mode with no backend).
`PB_PORT`/`PB_DATA_DIR` are set per-worktree in `mise.toml`
(`{{config_root}}`-relative), so parallel agents in separate worktrees never collide; override either by
exporting the same name before calling `mise`.

**Tauri builds are expensive.** Prefer Storybook or Vite for UI work; Tauri/iOS builds are only needed for
roadmap `A1`, `A2`, `A5` and `Integration`.

## Formatting and permissions

`.claude/settings.json` runs `.claude/hooks/format.mjs` after every Edit/Write: it formats the edited file with the
project's Prettier (respecting `.prettierignore`) and never fails the edit. It also allowlists the routine
commands above (`npm run`, `mise run`, `go test`, …) so they run without permission prompts.

## Paths not to read

`node_modules`, `pb_data*`, `dist`, `storybook-static`, `src-tauri/target`, `src-tauri/gen/schemas`,
`package-lock.json`, `docs/public`, `docs/resources`.

## Model delegation

Opus: decisions, specs, security review, sync-engine design, end-of-phase review. Sonnet: implementation. Haiku:
mechanical edits (config, scripts, fixtures, doc syncing). See `ROADMAP.md` for what each roadmap task is
assigned.

## Commits

One commit per roadmap task. Reference the task id in the message (e.g. `Add app entry point and unit test setup
(P0.1, P0.2)`, as in `git log`). End commit messages with the `Co-Authored-By` trailer used in `git log`.

## Area guides

`backend/CLAUDE.md` covers the Go backend (B1), `src-tauri/CLAUDE.md` covers the Tauri shell (A1), and
`src/sync/CLAUDE.md` covers the sync engine.
