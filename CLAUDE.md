# CLAUDE.md

Loaded into every agent session working on this repo. Read `ROADMAP.md` for the full plan and task list before
starting a roadmap task.

## What this is

**Toverse**: a React port of a Things-clone UI, headed toward a native Tauri 2 app (macOS + iPhone) backed by a
self-hosted PocketBase server with realtime sync. `src-tauri/` (Tauri shell, macOS) is scaffolded (roadmap `A1`);
iOS comes in `A2`. `backend/` (PocketBase) is still planned, not yet scaffolded (roadmap `B1`).

Stack: React 19 + TypeScript 7 + Vite 8, Storybook 10 for component development, PocketBase (Go, planned) for the
backend, Tauri 2 for the native shell (macOS scaffolded; iOS planned).

## Directory map

```
index.html, src/main.tsx     App entry
src/components/               One folder per component: X.tsx, X.stories.tsx, index.ts
src/components/Views/         Screen-level views (Inbox, Today, Upcoming, Anytime, Someday, Logbook, Trash, Project)
src/components/ThingsApp/     The full working app
src/state/                    ThingsProvider + reducer + sync hooks (onLocalChange, syncRef)
src/models/                   Types and pure selectors
src/sync/                     PocketBase adapter (planned, roadmap B5); src/sync/pb-types.ts is generated (B1)
src/fixtures/                 Sample data used by stories
src/styles/                   Original CSS (BEM/ITCSS), processed by PostCSS
backend/                      Go module: PocketBase + migrations + tests (planned, B1) — see backend/CLAUDE.md once it exists
src-tauri/                    Tauri 2 shell: Rust, config (A1); iOS project comes in A2 — see src-tauri/CLAUDE.md
deploy/                       Caddyfile, systemd unit, backup script (planned, B8)
```

Docs: `README.md` (commands, layout), `ROADMAP.md` (the plan), `CONVERSION_SPEC.md` (component conventions),
`DATA_MODEL.md` (entities, business rules, PocketBase schema, sync strategy).

## Commands

| Command               | When                                                                           |
| --------------------- | ------------------------------------------------------------------------------ |
| `npm run storybook`   | Building/previewing a component in isolation, in-memory data, no backend       |
| `mise run dev`        | Full stack in a browser: Vite (5173) + local PocketBase (8090), seeded         |
| `npm run tauri dev`   | Mac app against the same local PocketBase (see `src-tauri/CLAUDE.md`)          |
| `npm run tauri build` | Release `.app`/`.dmg` (see `src-tauri/CLAUDE.md`)                              |
| `mise run backend`    | PocketBase only (`go run . serve`)                                             |
| `mise run seed`       | Load dev superuser/user + fixtures into the local PocketBase                   |
| `mise run reset`      | Wipe local PocketBase data, then reseed                                        |
| `mise run typegen`    | Regenerate `src/sync/pb-types.ts` from the schema                              |
| `npm run typecheck`   | `tsc --noEmit` on the app, plus `tsconfig.node.json`                           |
| `npm test`            | `vitest run` — unit tests and every story, headless, once (no watch)           |
| `npm run format`      | Prettier write (rarely needed manually — see the PostToolUse hook below)       |
| `mise run check`      | **Everything above that gates a task as done.** Run this before reporting done |

`backend`/`seed`/`reset`/`typegen` are stubs until roadmap `B1` creates `backend/`: they print a one-line message
and exit 0. `mise run check` skips the Go tests and the typegen-drift check the same way, and says so.

**Definition of done: `mise run check` passes.**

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
- **Never hand-edit `src/sync/pb-types.ts`.** It's generated from the PocketBase schema by `mise run typegen`;
  `mise run check` fails if it's stale.

## Dev servers

Start dev servers through `.claude/launch.json` (`storybook` → 6006, `app` → 5173) with Claude Code's preview
tools, not as ad-hoc background processes — Vite runs with `strictPort`, so a stale process on 5173 makes the
real one fail loudly rather than silently picking a different port. A `backend` entry will be added here in B1.

Env vars: `PB_PORT` (default 8090), `PB_DATA_DIR` (default `<worktree>/backend/pb_data`), `VITE_PB_URL` (default
`http://127.0.0.1:8090`, see `.env.development`). `PB_PORT`/`PB_DATA_DIR` are set per-worktree in `mise.toml`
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
`package-lock.json`.

## Model delegation

Opus: decisions, specs, security review, sync-engine design, end-of-phase review. Sonnet: implementation. Haiku:
mechanical edits (config, scripts, fixtures, doc syncing). See `ROADMAP.md` for what each roadmap task is
assigned.

## Commits

One commit per roadmap task. Reference the task id in the message (e.g. `Add app entry point and unit test setup
(P0.1, P0.2)`, as in `git log`). End commit messages with the `Co-Authored-By` trailer used in `git log`.

## Coming later

`backend/CLAUDE.md` (roadmap `B1`) will cover the Go backend's own commands, costs, and conventions.
`src-tauri/CLAUDE.md` (roadmap `A1`) already covers the Tauri shell.
