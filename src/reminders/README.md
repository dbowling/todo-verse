# src/reminders

The TypeScript half of Apple Reminders sync (roadmap Epic R). The design, decisions and every rule are in
[`REMINDERS_SYNC.md`](../../REMINDERS_SYNC.md); read it first. The native EventKit plugin is a dumb pipe and
decides nothing: every mapping and merge rule lives here, tested against a fake adapter.

## What's here (R3)

| File                     | What it is                                                                                                                                                                  |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `types.ts`               | The `RemindersAdapter` contract and its JSON shapes (§6.2), plus the persisted `Link`, `Shadow`, `BridgeSettings` and `LogEntry` (§8.1, §10) and `DEFAULT_SETTINGS`         |
| `adapter/fake.ts`        | `FakeRemindersAdapter`: in-memory lists and reminders, scriptable status, iCloud-style `externalId` lag, `simulateExternalChange()`. For tests and stories                  |
| `adapter/unavailable.ts` | `UnavailableRemindersAdapter`: status `unavailable` with a reason, every command rejects. For the browser build and unsupported platforms                                   |
| `linkStore.ts`           | `createLinkStore(store, userId)`: settings, links, shadow and the 200-entry log in the sync `KeyValueStore` under `toverse.reminders.v1.<userId>.*`, schema-versioned (§10) |

The feature is guarded by the opt-in flag `integration.appleReminders` (`src/flags/registry.ts`).

## What comes next

- **R4**: `mapping.ts` and `reconcile.ts`, the pure field mapping (§7) and three-way merge (§8).
- **R5**: the Settings → Apple Reminders section, built on the fake adapter.
- **R6**: `adapter/tauri.ts` (the real adapter over `invoke()`/`listen()`), `scheduler.ts`, `bridge.ts` and
  `status.ts`, which wire the reconciler to the store and the adapter.
