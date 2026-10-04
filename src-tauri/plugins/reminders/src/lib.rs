//! `tauri-plugin-reminders`: a thin Apple Reminders (EventKit) adapter for Toverse.
//!
//! The plugin turns EventKit into plain JSON records and forwards its change notification; it decides nothing
//! and holds no state beyond the store object. Every mapping and merge rule is TypeScript (`src/reminders/`).
//! Design: `REMINDERS_SYNC.md` §6.2. How to verify it on a Mac: `src-tauri/CLAUDE.md`.
//!
//! - macOS: `macos.rs`, a worker thread that owns the `EKEventStore`.
//! - every other target: `stub.rs`, which reports `unavailable`.
//! - `mapping.rs` is pure and tested on every host.

use std::sync::Arc;

use tauri::{
    plugin::{Builder, TauriPlugin},
    Emitter, Manager, Runtime, State,
};

mod error;
mod mapping;
mod models;

#[cfg(target_os = "macos")]
mod macos;
#[cfg(target_os = "macos")]
use macos as platform;

#[cfg(not(target_os = "macos"))]
mod stub;
#[cfg(not(target_os = "macos"))]
use stub as platform;

pub use error::{Error, Result};
pub use models::{
    AuthorizationStatus, Due, ReminderList, ReminderRecord, ReminderUpsert, SavedReminder,
};

/// Emitted (no payload) when EventKit says something changed. Coalesced: at most one per 300 ms.
pub const CHANGED_EVENT: &str = "reminders://changed";
/// Emitted with the new `AuthorizationStatus` when it differs from the last one reported.
pub const AUTHORIZATION_CHANGED_EVENT: &str = "reminders://authorization-changed";

/// What the platform layer tells the frontend.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
#[cfg_attr(not(target_os = "macos"), allow(dead_code))]
pub(crate) enum Event {
    Changed,
    AuthorizationChanged(AuthorizationStatus),
}

/// Called from the worker thread, so it must be `Send + Sync`.
pub(crate) type EventSink = Arc<dyn Fn(Event) + Send + Sync>;

#[tauri::command]
async fn authorization_status(
    reminders: State<'_, platform::Reminders>,
) -> Result<AuthorizationStatus> {
    reminders.authorization_status().await
}

#[tauri::command]
async fn request_access(reminders: State<'_, platform::Reminders>) -> Result<AuthorizationStatus> {
    reminders.request_access().await
}

#[tauri::command]
async fn lists(reminders: State<'_, platform::Reminders>) -> Result<Vec<ReminderList>> {
    reminders.lists().await
}

/// Incomplete reminders in `list_ids`, plus completed ones completed at or after `completed_after` (an ISO 8601
/// instant). Without `completed_after`, every completed reminder in those lists.
#[tauri::command]
async fn fetch(
    reminders: State<'_, platform::Reminders>,
    list_ids: Vec<String>,
    completed_after: Option<String>,
) -> Result<Vec<ReminderRecord>> {
    reminders.fetch(list_ids, completed_after).await
}

/// All-or-nothing: the batch is validated first, saved with `commit: false` and committed once; any failure
/// discards the whole batch.
#[tauri::command]
async fn save(
    reminders: State<'_, platform::Reminders>,
    upserts: Vec<ReminderUpsert>,
) -> Result<Vec<SavedReminder>> {
    reminders.save(upserts).await
}

/// Deletes reminders by local id. Ids that no longer exist are skipped, so a retry is harmless.
#[tauri::command]
async fn remove(reminders: State<'_, platform::Reminders>, ids: Vec<String>) -> Result<()> {
    reminders.remove(ids).await
}

#[tauri::command]
async fn open(reminders: State<'_, platform::Reminders>, id: String) -> Result<()> {
    reminders.open(id).await
}

#[tauri::command]
async fn open_privacy_settings(reminders: State<'_, platform::Reminders>) -> Result<()> {
    reminders.open_privacy_settings().await
}

/// Registers the plugin: `.plugin(tauri_plugin_reminders::init())`.
pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("reminders")
        .invoke_handler(tauri::generate_handler![
            authorization_status,
            request_access,
            lists,
            fetch,
            save,
            remove,
            open,
            open_privacy_settings,
        ])
        .setup(|app, _api| {
            let handle = app.clone();
            let events: EventSink = Arc::new(move |event| {
                let result = match event {
                    Event::Changed => handle.emit(CHANGED_EVENT, ()),
                    Event::AuthorizationChanged(status) => {
                        handle.emit(AUTHORIZATION_CHANGED_EVENT, status)
                    }
                };
                if let Err(error) = result {
                    log::warn!("could not emit a reminders event: {error}");
                }
            });
            app.manage(platform::Reminders::start(events)?);
            Ok(())
        })
        .build()
}
