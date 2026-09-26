# src-tauri/CLAUDE.md

The Tauri 2 shell for **Toverse** (macOS today; iPhone comes in roadmap `A2`). Read the root `CLAUDE.md` and
`ROADMAP.md` first.

## Commands

| Command                          | Does                                                                            |
| -------------------------------- | ------------------------------------------------------------------------------- |
| `npm run tauri dev`              | Builds the Rust binary (first time only), starts Vite, opens the Mac app window |
| `npm run tauri build`            | Release build: `dist/` via `npm run build`, then a signed(-ish) `.app` + `.dmg` |
| `npm run tauri build -- --debug` | Debug build (faster, unoptimized, unminified) — useful for checking the bundle  |

## Cost

**The first Rust build takes minutes** (compiling Tauri and its dependencies from scratch). Incremental builds
after that are much faster, but still slower than the Vite/Storybook feedback loop. Prefer `npm run storybook` or
`npm run dev` (plain browser) for UI work; only reach for `tauri dev`/`tauri build` when you specifically need to
verify the native shell (window chrome, bundling, roadmap `A1`/`A2`/`A5`/Integration).

## The bundle identifier must never change

`com.danbowling.toverse` (in `tauri.conf.json`, `identifier`) is the reverse-DNS app id used for macOS Gatekeeper,
Keychain entries, and — once `A2` lands — the iOS bundle id and code signing. Changing it after the app has been
installed anywhere orphans that install's settings and stored data. Treat it as immutable.

## Paths not to read

`target/` (Rust build output — huge, and not useful to read) and `gen/schemas/` (generated JSON-schema files for
the capabilities system). Both are gitignored. `gen/` itself is **not** ignored as a whole: the iOS Xcode project
(`gen/apple/`) lands in `A2` and is committed.

## iOS

Not set up yet — that's roadmap `A2` (`tauri ios init` + simulator). This shell only targets macOS for now.

## TODO(I1): CSP and fonts

`app.security.csp` is `null` in `tauri.conf.json`. Set a real Content-Security-Policy once the PocketBase URL per
environment is known (it needs a `connect-src` entry for the API/realtime endpoint). While at it, consider
bundling the app's fonts locally instead of loading them from Google Fonts, so the app works fully offline.

`A5` needed no change here for dev: with `csp` still `null` there's no policy to add a `connect-src` entry to, so
the webview already reaches `http://127.0.0.1:8090` (PocketBase's default CORS is permissive) — confirmed by an
actual `npm run tauri dev` run against the local backend. When `I1` sets a real CSP, its `connect-src` needs to
list the production PocketBase origin (and `http://127.0.0.1:8090` too, if dev builds should keep working against
`mise run backend`).

## Storage (A5): `tauri-plugin-store`

The sync engine's `KeyValueStore` (`src/sync/CLAUDE.md`, `SYNC_DESIGN.md` §15) is backed by
[`tauri-plugin-store`](https://github.com/tauri-apps/plugins-workspace/tree/v2/plugins/store) on macOS —
`TauriStore` (`src/sync/storage/tauriStore.ts`) wraps it, and `src/sync/tauriAuthStore.ts` adapts the same store
into a PocketBase `AsyncAuthStore` for the session token. `src/sync/storage/factory.ts`'s `createStorage()` picks
this over the browser's `IndexedDbStore`/`LocalAuthStore` fallback via `isTauri()` (`@tauri-apps/api/core`) — see
`src/sync/README.md` §7 and `SYNC_DESIGN.md` §13/§15 for how the rest of the engine uses it.

- **Rust crate**: `tauri-plugin-store = "2"` (resolves to `2.4.5`, matching the `@tauri-apps/plugin-store` npm
  package), registered in `src/lib.rs`'s `Builder`.
- **Capabilities**: `capabilities/default.json` grants only the six permissions `TauriStore` actually calls —
  `store:allow-load`, `-get`, `-set`, `-delete`, `-keys`, `-save` — not the plugin's full default set (which also
  allows `clear`/`reset`/`has`/`values`/`entries`/`length`/`reload`, none of which `KeyValueStore` needs).
- **Where the file lives**: one store file, `sync.json`, in the app's data directory —
  `~/Library/Application Support/com.danbowling.toverse/sync.json` on macOS (the identifier above, so it moves
  if that ever legitimately changes, which it shouldn't). It holds every signed-in user's namespaced sync keys
  (`toverse.sync.v1.<userId>.<cache|outbox|meta|quarantine|recovery>`, SYNC_DESIGN §7), `toverse.sync.lastUser`,
  and the session token under `toverse.auth` (`tauriAuthStore.ts`) — all in one JSON file, since the plugin has
  no notion of separate "databases" the way IndexedDB does.
- **Durability**: the store is opened with `autoSave: false` — `TauriStore.set`/`.delete` explicitly `await
store.save()` before resolving, so a caller that awaits the outbox write (SYNC_DESIGN §4 rule 3) knows it's
  actually on disk, not just staged in the plugin's in-memory copy.
- **Inspecting it**: `cat "$HOME/Library/Application Support/com.danbowling.toverse/sync.json" | python3 -m
json.tool` while the app is closed (or open — the plugin holds its own in-memory copy and only writes on
  `save()`, but every `TauriStore` write always calls `save()`, so the file on disk is never stale relative to
  what the app has durably committed). `toverse.auth`'s value is itself a JSON string (PocketBase's
  `AsyncAuthStore` serialization, `{"token": "...", "record": {...}}`) — parse it again to read the token/record.
- **Clearing it**: quit the app, then delete the file (`rm "$HOME/Library/Application Support/com.danbowling.toverse/sync.json"`) or the whole app-data directory — the next launch creates a fresh empty store the same way a
  browser's IndexedDB starting empty does, and (with no `toverse.auth`/`toverse.sync.lastUser`) falls through to
  dev auto-login or the login screen exactly like a first run. There's no in-app "reset" for this store yet
  (unlike the browser's `DevMenu` "Reset" in local mode) — it's a manual file delete.

## Icons

The bundled icons under `icons/` are the Tauri default placeholders (`tauri init` output). TODO: replace them with
a real Toverse icon via `npm run tauri icon <path-to-source-image>` before shipping.
