---
title: Commands
weight: 2
---

## Everyday

| Command             | What it does                                                                   |
| ------------------- | ------------------------------------------------------------------------------ |
| `mise run dev`      | Full stack in a browser: Vite (5173) + local PocketBase (8090), seeded         |
| `npm run storybook` | Storybook on port 6006, with in-memory data and no backend                     |
| `npm run tauri dev` | The Mac app, against the same local PocketBase                                 |
| `mise run check`    | **The fast test tier, which gates a change as done.** Run it before you commit |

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

`mise run check` runs the fast tier below. **A change is done when `mise run check` passes**, plus
`mise run check:full` when the change calls for it.

## Test tiers

The suite is split in two, so everyday work and most pull requests skip the slowest checks. CI times are from a
GitHub-hosted runner.

| Tier | Command               | What it runs                                                                                                          | CI time  |
| ---- | --------------------- | --------------------------------------------------------------------------------------------------------------------- | -------- |
| Fast | `mise run check`      | `npm run typecheck`, `npm test`, `npm run format:check`, `go test ./...` in `backend/`, the `pb-types.ts` drift check | ~3.5 min |
| Slow | `mise run check:full` | `check`, then `npm run test:storybook-build` (~3.5 min) and `npm run test:int` (~3.5 min)                             | ~10 min  |

Run `mise run check:full` (or just the slow command that applies) before you push a change that:

- touches the sync engine, state, persistence, data model or backend (`src/sync/`, `src/state/`,
  `src/persistence/`, `src/models/`, `backend/`): `npm run test:int`;
- adds or changes a story's play function, or touches `.storybook/` or `src/test/`: `npm run test:storybook-build`,
  since production React flushes updates differently from the development React `npm test` uses;
- upgrades dependencies or changes build or test config (`package-lock.json`, `vite.config.ts`, `mise.toml`);
- is a fix for a bug you've been chasing for a while: the slow tier may be what reproduces it.

### Finding slow tests

Every CI run adds two tables to the job summary (the run's **Summary** page in GitHub Actions): the time each
stage of `check` took, and the slowest Vitest test files and tests. Locally, `mise run check` prints each stage's
time, and `mise run test:timings` runs every Vitest project and prints the same slowest-tests tables
([scripts/test-timings.mjs](https://github.com/dbowling/todo-verse/blob/main/scripts/test-timings.mjs)).

When a test or stage is slow for what it catches, speed it up, delete it, or move it to the slow tier: add it to
`check:full` in `mise.toml` and to the slow-tier rules in `check.yml`.

## Continuous integration

The [Check workflow](https://github.com/dbowling/todo-verse/blob/main/.github/workflows/check.yml) runs on
pull requests, pushes to `main` and manual runs. A pull request gets the fast tier, plus each slow check whose
area it touches: the built-Storybook check for `.storybook/` and its checker script, the `integration` job for
the paths above, and both for dependency, build or CI config changes. Ask for the **full suite** on a pull
request in any of these ways:

- Put `[full ci]` in the latest commit's message.
- Comment `/full-ci` on the pull request (owner, members and collaborators only). The
  [Full CI workflow](https://github.com/dbowling/todo-verse/blob/main/.github/workflows/full-ci.yml) reacts with
  🚀 and starts a manual run on the pull request's branch; its checks appear on the pull request.
- **Run workflow** on the Check workflow in GitHub Actions, picking the branch.

Pushes to `main` always run the full suite. To save Actions minutes:

- Pushes to a branch don't run it on their own, only through the branch's pull request, so each commit runs
  once. For a branch without a pull request, use **Run workflow**.
- A newer push to a pull request cancels the run still going for the older one.
- A change only to `docs/` or Markdown runs the Prettier check instead of `check`; a change outside `docs/`
  skips the docs build.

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
