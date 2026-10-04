---
title: Architecture
weight: 3
---

Toverse is a React 19 + TypeScript app built with Vite, developed component by component in Storybook, synced
through a PocketBase (Go) backend, and wrapped in a Tauri 2 native shell.

```mermaid
flowchart LR
  UI["Components<br/>src/components"] -->|actions| Store["ThingsProvider + reducer<br/>src/state"]
  Store -->|useThings| UI
  Store -->|onLocalChange| Engine["SyncEngine<br/>src/sync"]
  Engine -->|syncRef| Store
  Engine <-->|REST + realtime| PB[("PocketBase<br/>backend/")]
  Engine --- KV[("IndexedDB or<br/>Tauri store")]
```

## The store

`ThingsProvider` (`src/state/`) holds one `ThingsData` object (`{ tasks, projects, tags }`) and a pure reducer.
Components read it through `useThings()` and never talk to a backend. Every list is computed on the client from
pure selectors in `src/models/selectors.ts`, so nothing derived (like "is this due today?") is ever stored.

The store is built for a multi-device backend:

- **Ids** are generated on the client in PocketBase's format (15 characters, `[a-z0-9]`), so records never need
  remapping after they're created.
- **Order** is a fractional-index string, so a drag changes one record's key instead of renumbering a list.
  Compare keys with plain `<` and `>`, never `localeCompare`.
- **Edits** are diffed into field-level patches (`diffThingsData`), so concurrent edits to different fields
  merge.
- **Importance** (`importance` on tasks and projects) is `null | 'notImportant' | 'important' | 'committed'`.
  `null` means "undecided" on purpose (the matrix's Unsorted tray): it is stored as an empty select on the
  server and must never be read as `notImportant`. Urgency is not stored; `isUrgent` derives it from
  `deadline` and the `urgencyWindow` preference. The matrix's quadrants and tray are selectors over `item.importance` (`matrixCells` in
  `src/models/selectors.ts`), and every commit, uncommit or matrix drop is one store action, so each record
  syncs as one update with importance and deadline together.
- **Areas** are tags with `isArea = true` (plus `Tag.areaOrder`, their place among areas). A project's place
  inside each area group is `Project.areaOrder`, a map from area tag id to a fractional key, so a drag inside
  one group is one record update. Entries stay when a tag is demoted or removed and are reused if it returns.
  Everything area-related is behind the admin-only `area.focus` flag until it is rolled out.
- **Focus** (`'all'` or an area tag id) is client-only state in `src/focus/`: never in `ThingsData`, never in
  the outbox, never synced. Each app shell injects a per-device store (`DeviceState`, a get/set of a JSON
  value): the sync `KeyValueStore` in PocketBase mode, localStorage in local mode, memory in Storybook. Focus
  is kept under `toverse.focus.v1.<userId>`, and falls back to All (written back) when its area is deleted or
  demoted. Which sidebar area groups are collapsed is kept the same way, under `toverse.areaGroups.v1.<userId>`.

The full rules are in
[DATA_MODEL.md](https://github.com/dbowling/todo-verse/blob/main/DATA_MODEL.md).

## Two ways to run

`src/main.tsx` picks a root component with `VITE_SYNC`:

- **`SyncedApp`** (default) starts a real `SyncEngine` against PocketBase. See
  [Sync engine](/docs/developer-guide/sync/).
- **`PersistedApp`** (`VITE_SYNC=local`) saves every change to `localStorage` and needs no backend.

Both plug into the store through the same two hooks: `onLocalChange` (outbound changes) and `syncRef` /
`useThings().sync` (inbound changes). The `App/ThingsApp → SyncLog` story shows every `onLocalChange` event live.

## Components

One folder per component under `src/components/` (`X.tsx`, `X.stories.tsx`, `index.ts`). The DOM structure and
BEM class names come from the original Ember app this is ported from, and the original CSS lives in
`src/styles/`. Every component has a Default story plus one per meaningful state, with mobile variants; the
stories run as tests. See
[CONVERSION_SPEC.md](https://github.com/dbowling/todo-verse/blob/main/CONVERSION_SPEC.md).

### Drag and drop

Toverse uses dnd-kit (`@dnd-kit/core` and `@dnd-kit/sortable`) for reordering and dragging to sidebar targets and tag filters. `AppDndProvider` (`src/dnd/AppDndProvider.tsx`) wraps the app container with a single `DndContext`, configured with `useSortableSensors()` for touch and mouse support. Lists and the sidebar project section reorder through `useDndMonitor`, filtered by container id. `DndScope` (in `src/dnd/DndScope.tsx`) falls back to a local `DndContext` in standalone Storybook stories.

The drop logic is pure: `resolveDrop` (in [`src/dnd/resolveDrop.ts`](https://github.com/dbowling/todo-verse/blob/main/src/dnd/resolveDrop.ts)) validates and decides what happens when an item is dropped on a target (move to project, schedule, complete, delete, add tag, or reject with a message). `executeDrop` applies the decision through action handlers and UI prompts. Both are unit tested.

Drop targets register with `useDropTarget`, using dnd-kit's droppable behavior. Collision detection prefers the droppable under the pointer; otherwise it falls back to `closestCenter` within the same list container. Drop target ids follow a scheme for disambiguation:

- `sidebar-project:<id>` for sidebar project entries
- `nav:<view>` for list names (Inbox, Today, etc.)
- `tag-filter:<tagId>` for tag chips

## Repository layout

```
index.html, src/main.tsx     App entry
src/components/              One folder per component; Views/ holds the screens, ThingsApp/ the full app
src/state/                   ThingsProvider, reducer, sync hooks
src/focus/                   Focus (areas) state, shortcuts and per-device storage
src/models/                  Types and pure selectors
src/persistence/             Browser persistence and client schema migrations
src/sync/                    PocketBase sync engine; pb-types.ts is generated
src/flags/                   Feature flags
src/motion/                  Shared animation presets
src/fixtures/                Sample data for stories and seeding
src/styles/                  CSS (BEM/ITCSS), processed by PostCSS
backend/                     Go module: PocketBase, migrations and tests
src-tauri/                   Tauri 2 shell
docs/                        This site (Hugo)
```

## Changing the data model

Adding, removing or changing a field, entity, enum value or relation touches all of these in one commit, so the
server schema never drifts from the client:

1. `src/models/types.ts` (plus fixtures, selectors and reducer as needed)
2. `DATA_MODEL.md` (entity tables and the PocketBase mapping)
3. A new Go migration in `backend/migrations`, then `mise run typegen`
4. A client migration in `src/persistence/` that upgrades saved snapshots, with a test
