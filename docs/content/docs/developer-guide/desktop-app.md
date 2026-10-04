---
title: Desktop app
weight: 6
---

`src-tauri/` wraps the web app in a native macOS shell with [Tauri 2](https://v2.tauri.app/). The iOS build
(roadmap A2) comes later and will share the same shell.

| Command               | What it does                                                          |
| --------------------- | --------------------------------------------------------------------- |
| `npm run tauri dev`   | Opens the app in a native window, backed by Vite and local PocketBase |
| `npm run tauri build` | Release `.app` / `.dmg` under `src-tauri/target/release/bundle/`      |

On macOS the sync engine stores its data with the Tauri store instead of IndexedDB.

Native builds are slow and need Rust (installed by `mise install`). Prefer Storybook or `mise run dev` for UI
work. See [`src-tauri/CLAUDE.md`](https://github.com/dbowling/todo-verse/blob/main/src-tauri/CLAUDE.md) for the
details, signing and costs.

The shell also carries `tauri-plugin-reminders`, a thin Apple Reminders (EventKit) adapter for the planned
[Reminders sync](/docs/ways-of-working/apple-reminders/). It is **in development**: the Rust side is written and
type-checked but not yet exercised on a Mac; the bridge in `src/reminders/` calls it (only when the Apple
Reminders way of working is on). Because of it the app requires
macOS 14 or later, and `src-tauri/` has an `Info.plist` (the Reminders usage strings) and an `Entitlements.plist`.

The bundle ships `LICENSE` and `THIRD_PARTY_NOTICES.txt` as resources; keep them there.
