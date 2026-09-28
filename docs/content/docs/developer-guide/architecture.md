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

## Repository layout

```
index.html, src/main.tsx     App entry
src/components/              One folder per component; Views/ holds the screens, ThingsApp/ the full app
src/state/                   ThingsProvider, reducer, sync hooks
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
