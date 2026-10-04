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

| Command                        | What it does                                                                       |
| ------------------------------ | ---------------------------------------------------------------------------------- |
| `npm run typecheck`            | `tsc --noEmit` on the app and the Node config                                      |
| `npm test`                     | Vitest `unit` and `storybook` projects: unit tests and every story, headless, once |
| `npm run test:int`             | Vitest `integration` project: sync tests against a real PocketBase (slow)          |
| `npm run test:all`             | All three Vitest projects                                                          |
| `npm run test:storybook-build` | Build Storybook and render every story from it (production React, as Chromatic)    |
| `npm run format`               | Prettier, write mode (an editor hook usually does this for you)                    |
| `npm run format:check`         | Prettier, check mode                                                               |

`mise run check` runs all of these, plus `go test ./...` in `backend/` and a check that the generated
`src/sync/pb-types.ts` is up to date. **A change is done when `mise run check` passes.**

`mise run check` leaves out `npm run test:int`, the integration tests that build the backend and start a real
PocketBase, to keep the everyday loop fast. `mise run check:full` runs `check` and then `test:int`.

## Continuous integration

The [Check workflow](https://github.com/dbowling/todo-verse/blob/main/.github/workflows/check.yml) runs on
pull requests, pushes to `main` and manual runs (**Run workflow** in GitHub Actions): `mise run check`, the
`integration` job (`npm run test:int`) and the docs build. To save Actions minutes:

- Pushes to a branch don't run it on their own, only through the branch's pull request, so each commit runs
  once. For a branch without a pull request, use **Run workflow**.
- A newer push to a pull request cancels the run still going for the older one.
- On a pull request, jobs run only for what changed. A change only to `docs/` or Markdown runs the Prettier
  check instead of the full `check` and skips `integration`; a change outside `docs/` skips the docs build.
  Pushes to `main` and manual runs always run everything.

Make `integration` a required status check on `main` so a pull request can't merge while it's failing. A job
skipped because nothing relevant changed counts as passing.

Chromatic bills per snapshot, so the
[Chromatic workflow](https://github.com/dbowling/todo-verse/blob/main/.github/workflows/chromatic.yml) never
publishes on its own. Ask for a build in one of three ways:

- **Run workflow** on the Chromatic Publish workflow in GitHub Actions, picking the branch.
- Push a commit whose message contains `[chromatic]` (only the latest commit of the push counts).
- Comment `/chromatic` on a pull request (owner, members and collaborators only). The workflow reacts with 🚀
  and builds the pull request's head commit.

A pull request that edits the Chromatic workflow itself also builds automatically, so a broken change to it
shows up before merge.

Run `npm run test:storybook-build` locally first: it catches the story errors Chromatic would, for free.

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
