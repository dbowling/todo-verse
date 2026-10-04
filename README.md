# things-clone

React + TypeScript port of the Ember components from the Things clone, with Storybook for previewing them.

> The original Ember source was removed when this package became the repository root. See the note at the
> top of [CONVERSION_SPEC.md](CONVERSION_SPEC.md) for how to look up its history.

## Requirements

- [mise](https://mise.jdx.dev), which installs every pinned tool from `mise.toml` with one `mise install`:
  Node.js (24 LTS, with npm), Go (PocketBase backend), Rust (Tauri shell) and Hugo (documentation site).
  Without mise: Node.js ^20.19 or >=22.12, plus Go 1.27+ for the backend and Hugo (extended) for the docs.

## Install

```bash
mise install
```

```bash
npm install
```

For a reproducible install from the lockfile (CI):

```bash
npm ci
```

## Commands

| Command                        | What it does                                                                                                                                                          |
| ------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `mise run check`               | Fast tier, which gates a task as done: typecheck, unit and story tests, format check, Go tests, and the generated-types drift check                                   |
| `mise run check:full`          | Slow tier: `check` plus the built-Storybook story check and the real-PocketBase integration tests (CI runs it on `main`, `[full ci]` commits and `/full-ci` comments) |
| `mise run test:timings`        | Run every Vitest project and list the slowest test files and tests                                                                                                    |
| `mise run dev`                 | Full stack in a browser: Vite (5173) + local PocketBase (8090), seeded                                                                                                |
| `npm run storybook`            | Storybook (http://localhost:6006), in-memory data, no backend needed                                                                                                  |
| `npm test`                     | Vitest `unit` + `storybook` projects: unit tests and every story, headless, once                                                                                      |
| `npm run test:int`             | Vitest `integration` project: `src/**/*.int.test.ts` against a real PocketBase                                                                                        |
| `npm run test:storybook-build` | Build Storybook, then render every story from the build in headless Chromium (what Chromatic sees)                                                                    |

## Documentation

The documentation site in [`docs/`](docs/) (Hugo, Hextra theme) has the product overview, the **User Guide**, the
opt-in **Ways of Working** and the **Developer Guide** (setup, commands, architecture, sync, backend, feature
flags).

| Command               | What it does                                                         |
| --------------------- | -------------------------------------------------------------------- |
| `mise run docs:serve` | Serve the site with live reload on http://localhost:1313             |
| `mise run docs:build` | Build it into `docs/public`; fails on warnings and broken links (CI) |

Specs and plans (`ROADMAP.md`, `DATA_MODEL.md`, `SYNC_DESIGN.md`, …) stay at the repository root; the site links
to them.

See [`CLAUDE.md`](CLAUDE.md) for the full command reference, directory map and conventions (agents and humans
both start there), and [`ROADMAP.md`](ROADMAP.md) for the local-development setup and the plan.

## Other commands

| Command                   | What it does                                    |
| ------------------------- | ----------------------------------------------- |
| `npm run build-storybook` | Static Storybook build into `storybook-static/` |
| `npm run typecheck`       | `tsc --noEmit`                                  |

## Desktop app (Tauri)

`src-tauri/` wraps this app in a native macOS shell with [Tauri 2](https://v2.tauri.app/) (iOS comes later). See
[`src-tauri/CLAUDE.md`](src-tauri/CLAUDE.md) for details and costs.

| Command               | What it does                                                   |
| --------------------- | -------------------------------------------------------------- |
| `npm run tauri dev`   | Opens the app in a native window, backed by Vite               |
| `npm run tauri build` | Release `.app`/`.dmg` under `src-tauri/target/release/bundle/` |

## What's inside

```
.storybook/            Storybook config; every story is wrapped in <ThingsProvider>
src/
  components/          One folder per component: X.tsx, X.stories.tsx, index.ts
  components/Views/    Screen-level views (Inbox, Today, Upcoming, Anytime, Someday, Logbook, Trash, Project)
  components/ThingsApp The full working app: <AppContainer><ViewOutlet/></AppContainer>
  state/               ThingsProvider + hooks (replaces the Ember services and route actions)
  models/              Types and pure selectors (replace the ember-data models)
  hooks/               useKeyboard, useOutsideClick
  utils/               formatDate, filterByTags
  fixtures/            Sample data used by the stories
  styles/              Original CSS (BEM/ITCSS), processed by PostCSS
  assets/icons/        SVG icons, loaded through vite-plugin-svgr
  index.ts             Public exports
```

### Components

ActionsBar, AppContainer, AppMain, Calendar, DeadlineInfo, DeadlineOptions, Icon, ItemsList, ItemsProject,
ItemsTask, ListPlaceholder, ModalDialog, MoveOptions, ProgressPie, ProjectCheckbox, ProjectForm,
ShortcutsDialog, SidebarNav, SubtasksItem, SubtasksList, TagsField, TagsFilter, TagsFilterItem, TaskForm,
TaskInfo, TextArea, TextInput, WhenOptions, plus the Views and ThingsApp.

### Usage

```tsx
import { ThingsProvider, ThingsApp } from './src';
import './src/styles/index.css';

export default function App() {
  return (
    <ThingsProvider initialView="today">
      <ThingsApp />
    </ThingsProvider>
  );
}
```

`ThingsProvider` accepts `initialData` (a `ThingsData` object; empty if omitted — see `src/fixtures/sampleData.ts`
for an example) and `initialView` (defaults to `'inbox'`). State is kept in memory by default.
The reducer in `src/state/` is pure, so persistence and sync are layered on top of it via two root components
`src/main.tsx` picks between with `VITE_SYNC` (`.env.development`): `SyncedApp` (`src/sync/SyncedApp.tsx`, the
default) starts a real `SyncEngine` against PocketBase, and `PersistedApp` (`src/persistence/PersistedApp.tsx`,
`VITE_SYNC=local`) is the W1 local-only fallback that just saves every change to `localStorage` and reloads it
on startup, falling back to `sampleData` the first time — no backend needed. A dev-only corner menu (hidden in
production builds and in Storybook) lets you reset to the sample data or export/import a snapshot as JSON in
local mode, and export JSON plus open the sync panel in PocketBase mode.

Stories can override the store with `parameters.things = { initialData, initialView }`.

### Sync hooks

`ThingsProvider` doesn't talk to a network itself — `SyncedApp` wires a `SyncEngine` (`src/sync/`) into it
through two props:

- `onLocalChange({ action, changes, prev, next })` — fires once per local action, with `changes` (a field-level
  create/update/delete diff, from `diffThingsData`) ready to send to a backend.
- `syncRef` — an imperative handle (`{ applyRemoteUpsert, applyRemoteDelete, replaceAll, mergeTag }`, also
  exposed as `useThings().sync`) for applying changes that arrive from another device.

See **[DATA_MODEL.md § Sync strategy](DATA_MODEL.md#6-sync-strategy)** for the full adapter contract and
**[`src/sync/README.md`](src/sync/README.md)** for how the real PocketBase engine uses it. The
`App/ThingsApp → SyncLog` Storybook story shows every `onLocalChange` event live as you interact with the app.

## Dependency mapping (Ember → React)

| Ember                                      | React                                             |
| ------------------------------------------ | ------------------------------------------------- |
| ember-data models, services, route actions | `src/models`, `src/state` (context + reducer)     |
| router / link-to                           | `view` state in the store (`useThings().setView`) |
| ember-svg-jar                              | `Icon` + vite-plugin-svgr                         |
| moment                                     | date-fns                                          |
| ember-power-calendar                       | `Calendar` (same class names)                     |
| ember-basic-dropdown, ember-attacher       | @floating-ui/react                                |
| ember-sortable                             | @dnd-kit                                          |
| ember-autoresize                           | react-textarea-autosize                           |
| ember-keyboard                             | `useKeyboard` hook                                |
| ember-elsewhere                            | `useModal` + portal                               |
| ember-animated                             | removed (no animations)                           |

`fractional-indexing` has no Ember equivalent — it's new, used for the `order` field's conflict-free sort keys
(see [DATA_MODEL.md §3.3](DATA_MODEL.md#33-ordering)).

`ROADMAP.md` has the plan and task status for the Tauri apps and the PocketBase backend. `MOBILE_SPEC.md` holds the mobile spec, `SYNC_DESIGN.md` the sync engine design (B4), and `src/sync/README.md` explains how sync works (start here). `CONVERSION_SPEC.md` has the full conversion rules. `DATA_MODEL.md` describes the data structures and how they map to a PocketBase backend.

## Backend

`backend/` is a Go module embedding [PocketBase](https://pocketbase.io) (schema in `backend/migrations/`,
applied automatically on `serve`). `mise run backend` starts it on port 8090; `mise run seed` (or `mise run
reset`, which wipes local data first) loads a dev superuser, a dev user, and `src/fixtures/sampleData.ts` as
that dev user's data. `mise run dev` runs the backend and Vite together, seeding automatically the first time.
See [`backend/CLAUDE.md`](backend/CLAUDE.md) for commands, dev credentials, and how to change the schema.

## License

Copyright (c) 2026 Dan Bowling. All rights reserved. Toverse is proprietary; see [`LICENSE`](LICENSE).

It is derived from Ivan Votti's Things clone (an Ember app, 2018), which is MIT licensed. Those portions stay
under the MIT License, and their copyright and permission notice is in
[`THIRD_PARTY_NOTICES.txt`](THIRD_PARTY_NOTICES.txt). It must stay with every copy of the software, including
built apps: the Tauri bundle ships `LICENSE` and `THIRD_PARTY_NOTICES.txt` as resources
(`bundle.resources` in `src-tauri/tauri.conf.json`).
