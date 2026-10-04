//! Every target that isn't macOS (Linux CI, Windows, and until R9 iOS and Android): Apple Reminders does not
//! exist here. The plugin still registers, so the frontend gets a clean `unavailable` instead of a missing
//! command, and `cargo check` passes everywhere.

use crate::error::{Error, Result};
use crate::models::{
    AuthorizationStatus, ReminderList, ReminderRecord, ReminderUpsert, SavedReminder,
};
use crate::EventSink;

const MESSAGE: &str = "Apple Reminders is only available in the macOS app";

fn unavailable<T>() -> Result<T> {
    Err(Error::Unavailable(MESSAGE.into()))
}

pub struct Reminders;

impl Reminders {
    pub fn start(_events: EventSink) -> Result<Self> {
        Ok(Self)
    }

    pub async fn authorization_status(&self) -> Result<AuthorizationStatus> {
        Ok(AuthorizationStatus::Unavailable)
    }

    pub async fn request_access(&self) -> Result<AuthorizationStatus> {
        unavailable()
    }

    pub async fn lists(&self) -> Result<Vec<ReminderList>> {
        unavailable()
    }

    pub async fn fetch(
        &self,
        _list_ids: Vec<String>,
        _completed_after: Option<String>,
    ) -> Result<Vec<ReminderRecord>> {
        unavailable()
    }

    pub async fn save(&self, _upserts: Vec<ReminderUpsert>) -> Result<Vec<SavedReminder>> {
        unavailable()
    }

    pub async fn remove(&self, _ids: Vec<String>) -> Result<()> {
        unavailable()
    }

    pub async fn open(&self, _id: String) -> Result<()> {
        unavailable()
    }

    pub async fn open_privacy_settings(&self) -> Result<()> {
        unavailable()
    }
}
