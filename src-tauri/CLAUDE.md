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

## Icons

The bundled icons under `icons/` are the Tauri default placeholders (`tauri init` output). TODO: replace them with
a real Toverse icon via `npm run tauri icon <path-to-source-image>` before shipping.
