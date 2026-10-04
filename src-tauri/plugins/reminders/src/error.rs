use serde::{Serialize, Serializer};

pub type Result<T> = std::result::Result<T, Error>;

/// Errors cross the IPC boundary as plain strings (Tauri's convention), so the TypeScript adapter sees an
/// `Error` whose message is exactly the text below.
#[derive(Debug, thiserror::Error)]
pub enum Error {
    /// Non-macOS targets, and macOS older than 14.
    #[error("{0}")]
    Unavailable(String),
    /// Access to Reminders has not been granted (or was revoked).
    #[error("Reminders access has not been granted ({0})")]
    NotAuthorized(String),
    /// A request from the frontend that can't be honoured: a malformed date, an unknown list, ...
    #[error("{0}")]
    Invalid(String),
    /// EventKit reported an error (its localized description).
    #[error("{0}")]
    EventKit(String),
    /// The EventKit worker thread is gone; the app is shutting down or the thread panicked.
    #[error("the Reminders worker is not running")]
    WorkerGone,
}

impl Serialize for Error {
    fn serialize<S: Serializer>(&self, serializer: S) -> std::result::Result<S::Ok, S::Error> {
        serializer.serialize_str(&self.to_string())
    }
}
