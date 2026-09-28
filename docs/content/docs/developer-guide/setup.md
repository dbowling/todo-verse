---
title: Setup
weight: 1
---

## Install the toolchain

Every developer tool is pinned in [`mise.toml`](https://github.com/dbowling/todo-verse/blob/main/mise.toml) and
installed by [mise](https://mise.jdx.dev):

```bash
mise install   # Node 24 (with npm), Go 1.27, Rust (with iOS targets) and Hugo
npm ci         # JavaScript dependencies, from the lockfile
```

| Tool            | Used for                                                                 |
| --------------- | ------------------------------------------------------------------------ |
| Node.js 24, npm | The React app, Storybook, tests and formatting                           |
| Go 1.27         | The PocketBase backend (`backend/`), and fetching this site's Hugo theme |
| Rust            | The Tauri shell (`src-tauri/`); only needed for native builds            |
| Hugo (extended) | This documentation site (`docs/`)                                        |

The first time mise sees the repository it asks you to trust `mise.toml`; run `mise trust` if it does.

## Run it

```bash
mise run dev          # Vite on :5173 + a local PocketBase on :8090, seeded on first run
```

Open <http://localhost:5173> and sign in as the dev user (the local-only credentials are in
[`backend/CLAUDE.md`](https://github.com/dbowling/todo-verse/blob/main/backend/CLAUDE.md)).

Prefer no backend at all? Put `VITE_SYNC=local` in a gitignored `.env.local` and run `npm run dev`: the app then
keeps its data in `localStorage` only.

For component work, `npm run storybook` needs nothing else running.

## Environment variables

| Variable      | Default                      | What it sets                                                   |
| ------------- | ---------------------------- | -------------------------------------------------------------- |
| `PB_PORT`     | `8090`                       | The local PocketBase port                                      |
| `PB_DATA_DIR` | `<worktree>/backend/pb_data` | Where the local PocketBase keeps its data                      |
| `VITE_PB_URL` | `http://127.0.0.1:8090`      | The PocketBase URL the app talks to (`.env.development`)       |
| `VITE_SYNC`   | `pocketbase`                 | `pocketbase` for real sync, `local` for localStorage-only mode |

`PB_PORT` and `PB_DATA_DIR` are set per worktree by `mise.toml`, so several checkouts can run side by side.
Export either before calling `mise` to override it.
