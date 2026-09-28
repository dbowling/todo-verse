---
title: Commands
weight: 2
---

## Everyday

| Command             | What it does                                                           |
| ------------------- | ---------------------------------------------------------------------- |
| `mise run dev`      | Full stack in a browser: Vite (5173) + local PocketBase (8090), seeded |
| `npm run storybook` | Storybook on port 6006, with in-memory data and no backend             |
| `npm run tauri dev` | The Mac app, against the same local PocketBase                         |
| `mise run check`    | **Everything that gates a change as done.** Run it before you commit   |

## Checks and tests

| Command                        | What it does                                                                    |
| ------------------------------ | ------------------------------------------------------------------------------- |
| `npm run typecheck`            | `tsc --noEmit` on the app and the Node config                                   |
| `npm test`                     | `vitest run`: unit tests and every story, headless, once                        |
| `npm run test:storybook-build` | Build Storybook and render every story from it (production React, as Chromatic) |
| `npm run format`               | Prettier, write mode (an editor hook usually does this for you)                 |
| `npm run format:check`         | Prettier, check mode                                                            |

`mise run check` runs all of these, plus `go test ./...` in `backend/` and a check that the generated
`src/sync/pb-types.ts` is up to date. **A change is done when `mise run check` passes.**

## Backend

| Command            | What it does                                            |
| ------------------ | ------------------------------------------------------- |
| `mise run backend` | PocketBase only (`go run . serve`), applying migrations |
| `mise run seed`    | Load the dev superuser, dev user and sample data        |
| `mise run reset`   | Wipe the local PocketBase data, then reseed             |
| `mise run typegen` | Regenerate `src/sync/pb-types.ts` from the schema       |

## Documentation

| Command               | What it does                                                           |
| --------------------- | ---------------------------------------------------------------------- |
| `mise run docs:serve` | This site with live reload on <http://localhost:1313>                  |
| `mise run docs:build` | Build this site into `docs/public`; fails on warnings and broken links |

## Native builds

| Command               | What it does                                                     |
| --------------------- | ---------------------------------------------------------------- |
| `npm run tauri build` | Release `.app` / `.dmg` under `src-tauri/target/release/bundle/` |

Native builds are slow; use Storybook or Vite for UI work. See [Desktop app](/docs/developer-guide/desktop-app/).
