# Feature Flags (F0)

> **Status: specified** (2026-09-27). The design for roadmap Epic F. Tasks F1–F5 build it; see
> [ROADMAP.md → Epic F](ROADMAP.md#epic-f-relational-feature-flags).

Feature flags let unfinished or experimental UI (the Kanban board, the Eisenhower matrix) ship in the codebase
while staying hidden until it's ready, with a system-wide default and a per-user override, both stored in
PocketBase.

## 1. Decisions

Settled with the owner on 2026-09-27.

| #   | Topic                 | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| --- | --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| FF1 | Who sets values       | **Admins, plus the user for opt-in flags.** System defaults are written only by a PocketBase superuser. A per-user override is written by a superuser, **or by the user themselves when the flag is marked `userOptIn`** (FF7). Every other client write is refused                                                                                                                                                                                                                                                                                                                                                                         |
| FF2 | Library               | **A plain React Context wrapper** (`src/flags/`), no library. Values come from our own PocketBase, must work offline and in Storybook, and are booleans; a library would add a transport and a config format we'd bypass                                                                                                                                                                                                                                                                                                                                                                                                                    |
| FF3 | Evaluation order      | **Dev override → user override → system default → code default.** The first one that exists wins                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| FF4 | Dev overrides         | **Development builds and Storybook only.** The dev menu can override a flag on the current device (for trying a feature before an admin turns it on). It is compiled only behind `import.meta.env.DEV`, is never synced, and never exists in a release build                                                                                                                                                                                                                                                                                                                                                                                |
| FF5 | Storybook             | **A toolbar control plus explicit stories.** Each registered flag appears as a toolbar toggle (Default / On / Off) so any story can be viewed either way, and every flagged component also has dedicated `FlagOn` / `FlagOff` stories that the test run covers                                                                                                                                                                                                                                                                                                                                                                              |
| FF6 | Not a security device | Flags hide UI. Nothing secret or permission-bearing may sit behind a flag; data access is enforced by API rules alone                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| FF7 | Opt-in experiments    | **"Ways of working."** Flags marked `userOptIn` appear on a Settings screen called **Ways of working**, framed as customizing how you work rather than as experiments. Each shows a user-facing `title` and a paragraph `details`; the user switches it on or off for themselves. Every flag that exists today (`view.kanban`, `view.eisenhower`, `item.commitments`, and the planned `board.importance`, `okr.objectives`) is opt-in; future flags may be opt-in or admin-only. The `area.focus` flag (seeded by AF1) is admin-only: it hides areas while they're built and is removed at rollout ([AREAS_AND_OKRS.md](AREAS_AND_OKRS.md)) |

## 2. Schema (F1)

Two base collections. Admins manage both in the PocketBase admin UI.

**`feature_flags`** (system defaults)

| Field         | Type | Options                                                                          |
| ------------- | ---- | -------------------------------------------------------------------------------- |
| `key`         | text | required, unique, max 100, pattern `^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)*$`   |
| `enabled`     | bool | the system-wide default                                                          |
| `description` | text | optional, max 1000; what the flag guards and when it can be removed              |
| `userOptIn`   | bool | whether users may switch it for themselves on Ways of working (FF7), added in F6 |
| `title`       | text | user-facing name, max 100, required when `userOptIn`; added in F6                |
| `details`     | text | user-facing paragraph, max 2000, required when `userOptIn`; added in F6          |

**`user_feature_flags`** (per-user overrides)

| Field     | Type                       | Options                                   |
| --------- | -------------------------- | ----------------------------------------- |
| `user`    | relation → `users`         | required, maxSelect 1, cascadeDelete true |
| `flag`    | relation → `feature_flags` | required, maxSelect 1, cascadeDelete true |
| `enabled` | bool                       | the override for this user                |

Index: `CREATE UNIQUE INDEX idx_user_feature_flags_user_flag ON user_feature_flags (user, flag)`.

**API rules**

| Collection           | List / View                                         | Create / Update / Delete |
| -------------------- | --------------------------------------------------- | ------------------------ |
| `feature_flags`      | `@request.auth.id != ""`                            | `null` (superuser only)  |
| `user_feature_flags` | `@request.auth.id != "" && user = @request.auth.id` | `null` (superuser only)  |

- Seeded by the migration: `view.kanban` and `view.eisenhower`, both `enabled = false`.
- `area.focus` (AF1, migration `1758700014_area_focus_flag.go`): `enabled = false`, **not** `userOptIn`, no
  `title`/`details`. Admin-only; it guards the Areas and Focus UI and is removed by AF8.
- **Since F6 (FF7):** `description` stays an internal note for admins; `title` and `details` are what users read.
  `user_feature_flags` becomes writable by its owner for opt-in flags only:

  | Rule   | `user_feature_flags` (F6)                                                                                                                                                                                |
  | ------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | Create | `@request.auth.id != "" && @request.body.user = @request.auth.id && @request.body.flag.userOptIn = true`                                                                                                 |
  | Update | `user = @request.auth.id && flag.userOptIn = true && (@request.body.user:isset = false \|\| @request.body.user = @request.auth.id) && (@request.body.flag:isset = false \|\| @request.body.flag = flag)` |
  | Delete | `user = @request.auth.id && flag.userOptIn = true` (deleting an override means "back to the default")                                                                                                    |

  `feature_flags` stays read-only for clients. F6 marks the existing flags opt-in and gives them a title and
  details. An admin-set override on an opt-in flag can be changed by the user (there is no admin lock; add one
  later if needed).

- Flags are **not** part of `ThingsData`, the W1 snapshot or the sync outbox, so the data-model rule's client
  snapshot migration doesn't apply. The schema still goes through a Go migration, `mise run typegen` and
  DATA_MODEL §5.
- Rule tests (F1): a signed-in user lists every `feature_flags` record and only their own overrides; another
  user's overrides are invisible; every client create, update and delete is refused on both collections. An
  unauthenticated list returns an empty list (PocketBase list rules filter rather than refuse).

## 3. Client (F2–F4)

```
src/flags/
  registry.ts        the known flags: key → { default, description }. Typed: FlagKey = keyof typeof registry
  evaluate.ts        pure: (registry, system, user, dev) → { value, source } per key (FF3)
  FeatureFlagsProvider.tsx, useFlag.ts, Flag.tsx
  sources/
    memory.ts        sample/in-memory values (Storybook, tests, the F2 mockup)
    devOverrides.ts  device-local overrides, DEV only (FF4)
    pocketbase.ts    F4: fetch + cache + realtime
```

- **API:** `useFlag(key): boolean`; `<Flag name={key} fallback={…}>{…}</Flag>`; `useFlags()` returns every
  registered flag with `{ value, source }` for the dev panel. Unknown keys don't typecheck.
- **Code defaults** live in the registry and are what the app uses before the first fetch, in local mode
  (`VITE_SYNC=local`), and for any key the server doesn't have. Server keys not in the registry are ignored.
- **PocketBase source (F4):** after sign-in, fetch `feature_flags` and the user's `user_feature_flags`; cache
  them under `toverse.sync.v1.<userId>.flags` (`{ schemaVersion, fetchedAt, system, user }`) in the sync
  `KeyValueStore`, so an offline start uses the last known values; subscribe to both collections for live
  changes, and refetch on every engine `PB_CONNECT` (reusing the engine's reconnect and retry, so flags recover
  the same way sync does). Read-only: nothing goes through the outbox.
- **Switching users** loads that user's cached flags; logging out and erasing deletes them with the rest of the
  namespace.

## 4. Guards (F5)

- **Views:** `ViewOutlet`'s registry takes an optional `flag`. If the current view's flag turns off, the app
  falls back to that view's list form (never a blank screen).
- **Switcher slot:** the list header gets a slot for the List / Board (and later Matrix) switcher, rendered only
  when at least one alternative view's flag is on.
- **Menu items and keyboard shortcuts** accept a `flag` and are omitted when it's off.
- Turning a flag off never changes data; it only hides UI.

## 5. Storybook (FF5)

- One Storybook global per registered flag (named by its key), each a toolbar item with Default / On / Off,
  generated from the registry and read by a decorator that wraps every story in `FeatureFlagsProvider` with the
  memory source. On and Off act as a dev override (the highest precedence); Default adds none.
- `parameters.flags: { 'view.kanban': true }` pins a story's values; the toolbar can still override while
  browsing.
- Every flagged component gets `FlagOn` and `FlagOff` stories (plus mobile variants) with play tests, since the
  headless test run can't click the toolbar.
- The dev panel (F3) gets stories for each source: code default, system, user override, dev override.

## 6. Ways of working (F7, F8)

- A section of the Settings screen (Epic P; F7 builds the screen's shell with this section first), titled **Ways
  of working**, with a one-line intro such as "Choose how Toverse works for you."
- One card per `userOptIn` flag: `title`, the `details` paragraph, and a switch showing the effective value. A
  small "Default" hint when no override exists; a "Use default" action removes the override.
- Switching writes (or deletes) the user's `user_feature_flags` record directly (not through the sync outbox:
  flags aren't sync data). It needs a connection: offline, switches are disabled with "Available when you're
  online". The change applies immediately through the realtime subscription (F4).
- Admin-only flags never appear here; the dev menu (F3) still shows every flag.
- Stories: default list, one switched on, offline, error while saving, mobile.

## 7. Lifecycle

1. Add the key to `registry.ts` (default `false`) and seed it in a migration, off; decide whether it is opt-in
   (then give it a `title` and `details`).
2. Guard the UI; ship.
3. Turn it on per user (override) and then for everyone (system default) in the admin UI.
4. Once it's permanent: remove the guards, then the registry entry, then delete the record in a migration.
