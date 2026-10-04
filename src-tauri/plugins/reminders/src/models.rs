//! The plugin's JSON surface. These types mirror REMINDERS_SYNC.md §6.2 field for field; the TypeScript side
//! (`src/reminders/types.ts`, task R3) declares the same shapes. All field names are camelCase on the wire.

use serde::{Deserialize, Deserializer, Serialize};

/// What the app may do with Reminders. `unavailable` means "this build or this OS can never use it" (macOS < 14,
/// or any non-macOS target), as opposed to `denied`, which the user can change in System Settings.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum AuthorizationStatus {
    NotDetermined,
    Denied,
    Restricted,
    FullAccess,
    Unavailable,
}

impl AuthorizationStatus {
    /// The wire string, for error messages.
    pub fn as_str(self) -> &'static str {
        match self {
            Self::NotDetermined => "notDetermined",
            Self::Denied => "denied",
            Self::Restricted => "restricted",
            Self::FullAccess => "fullAccess",
            Self::Unavailable => "unavailable",
        }
    }
}

/// A Reminders list (an `EKCalendar` of entity type reminder).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReminderList {
    /// `calendarIdentifier`.
    pub id: String,
    pub title: String,
    /// `#rrggbb` (sRGB, alpha dropped), or null when EventKit has no color for the list.
    pub color: Option<String>,
    /// Title of the list's source: "iCloud", "Local", an Exchange account, ...
    pub source: String,
    pub is_default: bool,
    pub allows_modifications: bool,
}

/// A due date as calendar components, never as an instant. An all-day reminder has `date` only; a timed one
/// also has `time`. `time_zone` is an IANA identifier and is only present when EventKit reports one (a
/// floating time has none). See REMINDERS_SYNC §6.2 "Dates".
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Due {
    /// `YYYY-MM-DD`.
    pub date: String,
    /// `HH:MM`, 24-hour.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub time: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub time_zone: Option<String>,
}

/// One reminder as read from EventKit.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReminderRecord {
    /// `calendarItemIdentifier`: local to this device's EventKit database.
    pub id: String,
    /// `calendarItemExternalIdentifier`: iCloud-wide, may be null or change for a just-created reminder.
    pub external_id: Option<String>,
    pub list_id: String,
    pub title: String,
    pub notes: Option<String>,
    pub url: Option<String>,
    /// 0 none, 1 high, 5 medium, 9 low (EventKit's 2-4 and 6-8 are folded into 1 and 9; see `mapping`).
    pub priority: u8,
    pub completed: bool,
    /// ISO 8601 instant (UTC, milliseconds), e.g. `2026-10-04T09:30:00.000Z`.
    pub completion_date: Option<String>,
    pub due: Option<Due>,
    pub has_recurrence: bool,
    pub created: Option<String>,
    pub last_modified: Option<String>,
}

/// A create (no `id`) or an update (by `id`) of one reminder.
///
/// This is a patch: a field that is absent is left unchanged (and defaulted on create). For the nullable
/// fields, an explicit `null` clears the value (`Some(None)` here) while a value sets it. `list_id` is always
/// required; on an update that names a different list, the reminder moves.
///
/// Two extra fields carry Toverse's deadline (REMINDERS_SYNC §7.1) and are the only way the plugin touches a
/// reminder's alarms:
///
/// - `deadline_alarm_date`: an ISO 8601 instant. Ensure the reminder has exactly one alarm with this absolute
///   date (add it if missing, drop duplicates of it).
/// - `previous_deadline_alarm_date`: an ISO 8601 instant. Remove the alarm with exactly this absolute date, if
///   any. Together: replace = both set (different dates); clear = previous only; set = new only.
///
/// Alarms at any other date (the ones the user made in Reminders) are never touched.
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ReminderUpsert {
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub id: Option<String>,
    pub list_id: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub title: Option<String>,
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub notes: Option<Option<String>>,
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub url: Option<Option<String>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub priority: Option<u8>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub completed: Option<bool>,
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub completion_date: Option<Option<String>>,
    #[serde(
        default,
        deserialize_with = "double_option",
        skip_serializing_if = "Option::is_none"
    )]
    pub due: Option<Option<Due>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub deadline_alarm_date: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub previous_deadline_alarm_date: Option<String>,
}

/// What `save` returns for each upsert, in order.
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedReminder {
    pub id: String,
    pub external_id: Option<String>,
}

/// Distinguishes an absent field (`None`) from an explicit `null` (`Some(None)`).
fn double_option<'de, D, T>(deserializer: D) -> Result<Option<Option<T>>, D::Error>
where
    D: Deserializer<'de>,
    T: Deserialize<'de>,
{
    Option::<T>::deserialize(deserializer).map(Some)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn authorization_status_is_camel_case() {
        let cases = [
            (AuthorizationStatus::NotDetermined, "notDetermined"),
            (AuthorizationStatus::Denied, "denied"),
            (AuthorizationStatus::Restricted, "restricted"),
            (AuthorizationStatus::FullAccess, "fullAccess"),
            (AuthorizationStatus::Unavailable, "unavailable"),
        ];
        for (status, wire) in cases {
            assert_eq!(serde_json::to_value(status).unwrap(), json!(wire));
            assert_eq!(status.as_str(), wire);
            assert_eq!(
                serde_json::from_value::<AuthorizationStatus>(json!(wire)).unwrap(),
                status
            );
        }
    }

    #[test]
    fn record_serializes_with_the_spec_field_names() {
        let record = ReminderRecord {
            id: "A".into(),
            external_id: None,
            list_id: "L".into(),
            title: "Buy milk".into(),
            notes: None,
            url: None,
            priority: 5,
            completed: false,
            completion_date: None,
            due: Some(Due {
                date: "2026-10-04".into(),
                time: None,
                time_zone: None,
            }),
            has_recurrence: false,
            created: Some("2026-10-01T08:00:00.000Z".into()),
            last_modified: None,
        };
        assert_eq!(
            serde_json::to_value(&record).unwrap(),
            json!({
                "id": "A",
                "externalId": null,
                "listId": "L",
                "title": "Buy milk",
                "notes": null,
                "url": null,
                "priority": 5,
                "completed": false,
                "completionDate": null,
                "due": { "date": "2026-10-04" },
                "hasRecurrence": false,
                "created": "2026-10-01T08:00:00.000Z",
                "lastModified": null,
            })
        );
    }

    #[test]
    fn list_serializes_with_the_spec_field_names() {
        let list = ReminderList {
            id: "L".into(),
            title: "Groceries".into(),
            color: Some("#ff9500".into()),
            source: "iCloud".into(),
            is_default: true,
            allows_modifications: true,
        };
        assert_eq!(
            serde_json::to_value(&list).unwrap(),
            json!({
                "id": "L", "title": "Groceries", "color": "#ff9500", "source": "iCloud",
                "isDefault": true, "allowsModifications": true
            })
        );
    }

    #[test]
    fn upsert_distinguishes_absent_from_null() {
        let absent: ReminderUpsert = serde_json::from_value(json!({ "listId": "L" })).unwrap();
        assert_eq!(absent.notes, None);
        assert_eq!(absent.due, None);

        let cleared: ReminderUpsert = serde_json::from_value(
            json!({ "listId": "L", "notes": null, "due": null, "completionDate": null, "url": null }),
        )
        .unwrap();
        assert_eq!(cleared.notes, Some(None));
        assert_eq!(cleared.due, Some(None));
        assert_eq!(cleared.completion_date, Some(None));
        assert_eq!(cleared.url, Some(None));

        let set: ReminderUpsert = serde_json::from_value(json!({
            "id": "R", "listId": "L", "title": "T", "notes": "n", "priority": 1, "completed": true,
            "due": { "date": "2026-10-04", "time": "09:30", "timeZone": "Europe/Berlin" },
            "deadlineAlarmDate": "2026-10-10T07:00:00.000Z",
            "previousDeadlineAlarmDate": "2026-10-09T07:00:00.000Z"
        }))
        .unwrap();
        assert_eq!(set.id.as_deref(), Some("R"));
        assert_eq!(set.notes, Some(Some("n".to_string())));
        assert_eq!(set.priority, Some(1));
        assert_eq!(set.completed, Some(true));
        assert_eq!(
            set.due,
            Some(Some(Due {
                date: "2026-10-04".into(),
                time: Some("09:30".into()),
                time_zone: Some("Europe/Berlin".into())
            }))
        );
        assert_eq!(
            set.deadline_alarm_date.as_deref(),
            Some("2026-10-10T07:00:00.000Z")
        );
        assert_eq!(
            set.previous_deadline_alarm_date.as_deref(),
            Some("2026-10-09T07:00:00.000Z")
        );
    }

    #[test]
    fn upsert_requires_a_list() {
        assert!(serde_json::from_value::<ReminderUpsert>(json!({ "title": "x" })).is_err());
    }
}
