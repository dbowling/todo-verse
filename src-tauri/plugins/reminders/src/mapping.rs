//! Pure, platform-independent mapping code: everything about the wire format that doesn't need EventKit.
//! It compiles and is unit-tested on every host (`cargo test -p tauri-plugin-reminders`); the macOS module
//! calls it for the conversions at the Objective-C boundary.
//!
//! The main rule (REMINDERS_SYNC §6.2 "Dates"): due dates are **calendar components, not instants**. A date is
//! `YYYY-MM-DD`, a time `HH:MM`; nothing here ever converts a due date through UTC. Only true instants
//! (completion, creation and modification dates, alarm dates) are ISO 8601 strings, held as Unix milliseconds.

// The macOS module is the only non-test caller of most of this.
#![cfg_attr(not(target_os = "macos"), allow(dead_code))]

use crate::error::{Error, Result};
use crate::models::{AuthorizationStatus, Due, ReminderUpsert};

/// The feature needs `requestFullAccessToReminders`, which arrived in macOS 14 (REMINDERS_SYNC R15).
pub const MIN_MACOS_MAJOR: i64 = 14;

pub const PRIVACY_SETTINGS_URL: &str =
    "x-apple.systempreferences:com.apple.preference.security?Privacy_Reminders";

/// The undocumented deep link the Reminders app handles. `id` is the iCloud-wide external identifier when the
/// reminder has one, else the device-local identifier.
pub fn reminder_deeplink(id: &str) -> String {
    let mut out = String::from("x-apple-reminderkit://REMCDReminder/");
    for byte in id.bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(byte as char)
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

fn invalid(message: String) -> Error {
    Error::Invalid(message)
}

// ---------------------------------------------------------------------------------------------------------
// Authorization and priority
// ---------------------------------------------------------------------------------------------------------

/// `EKAuthorizationStatus` raw values: 0 notDetermined, 1 restricted, 2 denied, 3 fullAccess, 4 writeOnly.
/// `writeOnly` only exists for events and can't read reminders, so it reads as `denied` here. Anything
/// unrecognised is `unavailable` rather than a guess.
pub fn authorization_status_from_raw(raw: i64) -> AuthorizationStatus {
    match raw {
        0 => AuthorizationStatus::NotDetermined,
        1 => AuthorizationStatus::Restricted,
        2 | 4 => AuthorizationStatus::Denied,
        3 => AuthorizationStatus::FullAccess,
        _ => AuthorizationStatus::Unavailable,
    }
}

/// EventKit priorities: 0 none, 1-4 high, 5 medium, 6-9 low. The wire format has the four values the Reminders
/// app itself writes (0, 1, 5, 9); the other ranges fold into the nearest.
pub fn priority_from_raw(raw: u64) -> u8 {
    match raw {
        1..=4 => 1,
        5 => 5,
        6..=9 => 9,
        _ => 0,
    }
}

pub fn priority_to_raw(priority: u8) -> Result<u64> {
    match priority {
        0 | 1 | 5 | 9 => Ok(u64::from(priority)),
        other => Err(invalid(format!(
            "invalid priority {other}; expected 0, 1, 5 or 9"
        ))),
    }
}

/// `#rrggbb` from a Core Graphics color's components: RGBA (or RGB), or gray + alpha. Components are clamped to
/// 0...1 and read as sRGB (a wide-gamut color is approximated, which is fine for a list swatch). Other color
/// models (CMYK, pattern, ...) give `None`.
pub fn hex_from_components(components: &[f64]) -> Option<String> {
    let (red, green, blue) = match *components {
        [red, green, blue] | [red, green, blue, _] => (red, green, blue),
        [gray, _] => (gray, gray, gray),
        _ => return None,
    };
    let byte = |value: f64| (value.clamp(0.0, 1.0) * 255.0).round() as u8;
    Some(format!(
        "#{:02x}{:02x}{:02x}",
        byte(red),
        byte(green),
        byte(blue)
    ))
}

// ---------------------------------------------------------------------------------------------------------
// Calendar components <-> { date, time, timeZone }
// ---------------------------------------------------------------------------------------------------------

/// A validated due date: year, month, day, and optionally hour and minute.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Components {
    pub year: i32,
    pub month: u8,
    pub day: u8,
    pub time: Option<(u8, u8)>,
    pub time_zone: Option<String>,
}

impl Components {
    /// Validates a wire `Due` (a real calendar date, a real clock time, a non-empty zone name).
    pub fn from_due(due: &Due) -> Result<Self> {
        let (year, month, day) = parse_date(&due.date)?;
        let time = due.time.as_deref().map(parse_time).transpose()?;
        let time_zone = match due.time_zone.as_deref() {
            None => None,
            Some(zone) if zone.trim().is_empty() || zone.chars().any(char::is_control) => {
                return Err(invalid(format!("invalid time zone {zone:?}")));
            }
            Some(zone) => Some(zone.to_string()),
        };
        Ok(Self {
            year,
            month,
            day,
            time,
            time_zone,
        })
    }

    pub fn to_due(&self) -> Due {
        Due {
            date: format_date(self.year, self.month, self.day),
            time: self.time.map(|(hour, minute)| format_time(hour, minute)),
            time_zone: self.time_zone.clone(),
        }
    }
}

/// Builds a `Due` from the raw parts of an `NSDateComponents`, where `None` stands for
/// `NSDateComponentUndefined`. Returns `None` when there is no usable date (year, month and day must all be
/// defined and form a real date). A defined hour with an undefined minute reads as `:00`; an undefined hour
/// means an all-day reminder, and any stray minute is ignored.
pub fn due_from_parts(
    year: Option<i64>,
    month: Option<i64>,
    day: Option<i64>,
    hour: Option<i64>,
    minute: Option<i64>,
    time_zone: Option<String>,
) -> Option<Due> {
    let year = i32::try_from(year?).ok()?;
    let month = u8::try_from(month?).ok()?;
    let day = u8::try_from(day?).ok()?;
    if !is_valid_date(year, month, day) {
        return None;
    }
    let time = match hour {
        Some(hour) => {
            let hour = u8::try_from(hour).ok().filter(|h| *h < 24)?;
            let minute = u8::try_from(minute.unwrap_or(0)).ok().filter(|m| *m < 60)?;
            Some((hour, minute))
        }
        None => None,
    };
    let time_zone = time_zone.filter(|zone| !zone.is_empty());
    Some(
        Components {
            year,
            month,
            day,
            time,
            time_zone,
        }
        .to_due(),
    )
}

pub fn is_valid_date(year: i32, month: u8, day: u8) -> bool {
    (1..=9999).contains(&year)
        && (1..=12).contains(&month)
        && day >= 1
        && day <= days_in_month(year, month)
}

fn days_in_month(year: i32, month: u8) -> u8 {
    match month {
        1 | 3 | 5 | 7 | 8 | 10 | 12 => 31,
        4 | 6 | 9 | 11 => 30,
        _ if (year % 4 == 0 && year % 100 != 0) || year % 400 == 0 => 29,
        _ => 28,
    }
}

/// `n` ASCII digits and nothing else.
fn fixed_digits(s: &str, len: usize) -> Option<i64> {
    if s.len() == len && s.bytes().all(|b| b.is_ascii_digit()) {
        s.parse().ok()
    } else {
        None
    }
}

/// Parses `YYYY-MM-DD` and checks that it is a real calendar date.
pub fn parse_date(s: &str) -> Result<(i32, u8, u8)> {
    let bad = || invalid(format!("invalid date {s:?}; expected YYYY-MM-DD"));
    let mut parts = s.split('-');
    let year = parts
        .next()
        .and_then(|p| fixed_digits(p, 4))
        .ok_or_else(bad)?;
    let month = parts
        .next()
        .and_then(|p| fixed_digits(p, 2))
        .ok_or_else(bad)?;
    let day = parts
        .next()
        .and_then(|p| fixed_digits(p, 2))
        .ok_or_else(bad)?;
    if parts.next().is_some() {
        return Err(bad());
    }
    let (year, month, day) = (year as i32, month as u8, day as u8);
    if !is_valid_date(year, month, day) {
        return Err(bad());
    }
    Ok((year, month, day))
}

/// Parses `HH:MM` (24-hour).
pub fn parse_time(s: &str) -> Result<(u8, u8)> {
    let bad = || invalid(format!("invalid time {s:?}; expected HH:MM"));
    let (hour, minute) = s.split_once(':').ok_or_else(bad)?;
    let hour = fixed_digits(hour, 2).filter(|h| *h < 24).ok_or_else(bad)?;
    let minute = fixed_digits(minute, 2)
        .filter(|m| *m < 60)
        .ok_or_else(bad)?;
    Ok((hour as u8, minute as u8))
}

pub fn format_date(year: i32, month: u8, day: u8) -> String {
    format!("{year:04}-{month:02}-{day:02}")
}

pub fn format_time(hour: u8, minute: u8) -> String {
    format!("{hour:02}:{minute:02}")
}

// ---------------------------------------------------------------------------------------------------------
// Instants <-> ISO 8601 (Unix milliseconds)
// ---------------------------------------------------------------------------------------------------------

/// Days from 1970-01-01 to the given proleptic Gregorian date (Howard Hinnant's `days_from_civil`).
fn days_from_civil(year: i64, month: i64, day: i64) -> i64 {
    let year = if month <= 2 { year - 1 } else { year };
    let era = year.div_euclid(400);
    let yoe = year - era * 400;
    let mp = (month + 9) % 12;
    let doy = (153 * mp + 2) / 5 + day - 1;
    let doe = yoe * 365 + yoe / 4 - yoe / 100 + doy;
    era * 146_097 + doe - 719_468
}

/// Inverse of `days_from_civil`.
fn civil_from_days(days: i64) -> (i64, i64, i64) {
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z - era * 146_097;
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let day = doy - (153 * mp + 2) / 5 + 1;
    let month = if mp < 10 { mp + 3 } else { mp - 9 };
    let year = yoe + era * 400 + i64::from(month <= 2);
    (year, month, day)
}

/// Parses an ISO 8601 / RFC 3339 instant (`2026-10-04T09:30:00Z`, with optional fractional seconds and either
/// `Z` or a `±HH:MM` offset) into Unix milliseconds. Sub-millisecond digits are truncated.
pub fn parse_instant(s: &str) -> Result<i64> {
    let bad = || {
        invalid(format!(
            "invalid instant {s:?}; expected ISO 8601 like 2026-10-04T09:30:00Z"
        ))
    };
    let (date, rest) = s.split_once('T').ok_or_else(bad)?;
    let (year, month, day) = parse_date(date).map_err(|_| bad())?;
    let offset_at = rest.find(['Z', '+', '-']).ok_or_else(bad)?;
    let (clock, offset) = rest.split_at(offset_at);

    let offset_ms: i64 = match offset {
        "Z" => 0,
        _ => {
            let sign = if offset.starts_with('-') { -1 } else { 1 };
            let (hours, minutes) = offset[1..].split_once(':').ok_or_else(bad)?;
            let hours = fixed_digits(hours, 2).filter(|h| *h < 24).ok_or_else(bad)?;
            let minutes = fixed_digits(minutes, 2)
                .filter(|m| *m < 60)
                .ok_or_else(bad)?;
            sign * (hours * 3600 + minutes * 60) * 1000
        }
    };

    let (hms, fraction) = match clock.split_once('.') {
        Some((hms, fraction)) => (hms, Some(fraction)),
        None => (clock, None),
    };
    let mut parts = hms.split(':');
    let hour = parts
        .next()
        .and_then(|p| fixed_digits(p, 2))
        .filter(|h| *h < 24)
        .ok_or_else(bad)?;
    let minute = parts
        .next()
        .and_then(|p| fixed_digits(p, 2))
        .filter(|m| *m < 60)
        .ok_or_else(bad)?;
    let second = parts
        .next()
        .and_then(|p| fixed_digits(p, 2))
        .filter(|s| *s < 60)
        .ok_or_else(bad)?;
    if parts.next().is_some() {
        return Err(bad());
    }
    let millis = match fraction {
        None => 0,
        Some(digits) if !digits.is_empty() && digits.bytes().all(|b| b.is_ascii_digit()) => {
            let padded = format!("{digits:0<3}");
            padded[..3].parse::<i64>().map_err(|_| bad())?
        }
        Some(_) => return Err(bad()),
    };

    let days = days_from_civil(i64::from(year), i64::from(month), i64::from(day));
    Ok(((days * 86_400 + hour * 3600 + minute * 60 + second) * 1000) + millis - offset_ms)
}

/// Formats Unix milliseconds as `YYYY-MM-DDTHH:MM:SS.mmmZ` (UTC).
pub fn format_instant(unix_millis: i64) -> String {
    let days = unix_millis.div_euclid(86_400_000);
    let millis_of_day = unix_millis.rem_euclid(86_400_000);
    let (year, month, day) = civil_from_days(days);
    let seconds_of_day = millis_of_day / 1000;
    format!(
        "{year:04}-{month:02}-{day:02}T{:02}:{:02}:{:02}.{:03}Z",
        seconds_of_day / 3600,
        seconds_of_day % 3600 / 60,
        seconds_of_day % 60,
        millis_of_day % 1000
    )
}

/// `NSDate.timeIntervalSince1970` (seconds, fractional) to Unix milliseconds, rounded: the comparison key for
/// "the alarm at exactly this date".
pub fn millis_from_seconds(seconds: f64) -> i64 {
    (seconds * 1000.0).round() as i64
}

// ---------------------------------------------------------------------------------------------------------
// Upserts
// ---------------------------------------------------------------------------------------------------------

/// A `ReminderUpsert` with every string parsed and every value checked, so the EventKit code never has to
/// fail halfway through a batch on bad input. Outer `None` = leave unchanged; `Some(None)` = clear.
#[derive(Debug, Clone, PartialEq)]
pub struct PreparedUpsert {
    pub id: Option<String>,
    pub list_id: String,
    pub title: Option<String>,
    pub notes: Option<Option<String>>,
    pub url: Option<Option<String>>,
    pub priority: Option<u64>,
    pub completed: Option<bool>,
    pub completion_date_ms: Option<Option<i64>>,
    pub due: Option<Option<Components>>,
    pub deadline_alarm_ms: Option<i64>,
    pub previous_deadline_alarm_ms: Option<i64>,
}

pub fn prepare_upsert(upsert: &ReminderUpsert) -> Result<PreparedUpsert> {
    if upsert.list_id.is_empty() {
        return Err(invalid("a reminder needs a listId".into()));
    }
    if upsert.id.as_deref() == Some("") {
        return Err(invalid(
            "id must not be empty (omit it to create a reminder)".into(),
        ));
    }
    Ok(PreparedUpsert {
        id: upsert.id.clone(),
        list_id: upsert.list_id.clone(),
        title: upsert.title.clone(),
        notes: upsert.notes.clone(),
        url: upsert.url.clone(),
        priority: upsert.priority.map(priority_to_raw).transpose()?,
        completed: upsert.completed,
        completion_date_ms: match &upsert.completion_date {
            None => None,
            Some(None) => Some(None),
            Some(Some(instant)) => Some(Some(parse_instant(instant)?)),
        },
        due: match &upsert.due {
            None => None,
            Some(None) => Some(None),
            Some(Some(due)) => Some(Some(Components::from_due(due)?)),
        },
        deadline_alarm_ms: upsert
            .deadline_alarm_date
            .as_deref()
            .map(parse_instant)
            .transpose()?,
        previous_deadline_alarm_ms: upsert
            .previous_deadline_alarm_date
            .as_deref()
            .map(parse_instant)
            .transpose()?,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn due(date: &str, time: Option<&str>, zone: Option<&str>) -> Due {
        Due {
            date: date.into(),
            time: time.map(Into::into),
            time_zone: zone.map(Into::into),
        }
    }

    #[test]
    fn parses_and_formats_dates() {
        assert_eq!(parse_date("2026-10-04").unwrap(), (2026, 10, 4));
        assert_eq!(format_date(2026, 10, 4), "2026-10-04");
        assert_eq!(format_date(987, 1, 2), "0987-01-02");
        assert_eq!(parse_date("2024-02-29").unwrap(), (2024, 2, 29));
    }

    #[test]
    fn rejects_bad_dates() {
        for bad in [
            "",
            "2026",
            "2026-10",
            "2026-10-4",
            "26-10-04",
            "2026-13-01",
            "2026-00-10",
            "2026-04-31",
            "2025-02-29",
            "1900-02-29",
            "2026-10-04T00:00",
            "2026-10-04-01",
            " 2026-10-04",
            "2026/10/04",
            "+026-10-04",
            "0000-01-01",
        ] {
            assert!(parse_date(bad).is_err(), "{bad:?} should be rejected");
        }
        assert!(parse_date("2000-02-29").is_ok(), "2000 is a leap year");
    }

    #[test]
    fn parses_and_formats_times() {
        assert_eq!(parse_time("09:05").unwrap(), (9, 5));
        assert_eq!(parse_time("23:59").unwrap(), (23, 59));
        assert_eq!(format_time(9, 5), "09:05");
        for bad in [
            "", "9:05", "09:5", "24:00", "12:60", "12-30", "12:30:00", "ab:cd", "+1:00",
        ] {
            assert!(parse_time(bad).is_err(), "{bad:?} should be rejected");
        }
    }

    #[test]
    fn due_round_trips_through_components_without_touching_the_zone() {
        for original in [
            due("2026-10-04", None, None),
            due("2026-10-04", Some("09:30"), None),
            due("2026-10-04", Some("00:00"), Some("Europe/Berlin")),
            due("2026-03-29", Some("02:30"), Some("America/New_York")),
        ] {
            let components = Components::from_due(&original).unwrap();
            assert_eq!(components.to_due(), original);
        }
    }

    #[test]
    fn components_reject_bad_input() {
        assert!(Components::from_due(&due("2026-02-30", None, None)).is_err());
        assert!(Components::from_due(&due("2026-10-04", Some("25:00"), None)).is_err());
        assert!(Components::from_due(&due("2026-10-04", Some("09:00"), Some(""))).is_err());
        assert!(Components::from_due(&due("2026-10-04", Some("09:00"), Some("  "))).is_err());
    }

    #[test]
    fn due_from_ns_date_components_parts() {
        // All-day: hour and minute undefined.
        assert_eq!(
            due_from_parts(Some(2026), Some(10), Some(4), None, None, None),
            Some(due("2026-10-04", None, None))
        );
        // A stray minute without an hour is ignored (still all-day).
        assert_eq!(
            due_from_parts(Some(2026), Some(10), Some(4), None, Some(30), None),
            Some(due("2026-10-04", None, None))
        );
        // Timed, with and without a zone; an undefined minute reads as :00.
        assert_eq!(
            due_from_parts(
                Some(2026),
                Some(10),
                Some(4),
                Some(9),
                Some(30),
                Some("Europe/Berlin".into())
            ),
            Some(due("2026-10-04", Some("09:30"), Some("Europe/Berlin")))
        );
        assert_eq!(
            due_from_parts(
                Some(2026),
                Some(10),
                Some(4),
                Some(9),
                None,
                Some(String::new())
            ),
            Some(due("2026-10-04", Some("09:00"), None))
        );
        // Not a usable date.
        assert_eq!(
            due_from_parts(None, Some(10), Some(4), None, None, None),
            None
        );
        assert_eq!(
            due_from_parts(Some(2026), None, Some(4), None, None, None),
            None
        );
        assert_eq!(
            due_from_parts(Some(2026), Some(2), Some(30), None, None, None),
            None
        );
        assert_eq!(
            due_from_parts(Some(2026), Some(10), Some(4), Some(30), None, None),
            None
        );
        assert_eq!(
            due_from_parts(Some(i64::MAX), Some(10), Some(4), None, None, None),
            None
        );
    }

    #[test]
    fn priorities_fold_to_the_four_values_the_app_writes() {
        let folded: Vec<u8> = (0..=10).map(priority_from_raw).collect();
        assert_eq!(folded, vec![0, 1, 1, 1, 1, 5, 9, 9, 9, 9, 0]);
        for ok in [0u8, 1, 5, 9] {
            assert_eq!(priority_to_raw(ok).unwrap(), u64::from(ok));
        }
        for bad in [2u8, 3, 4, 6, 7, 8, 10, 255] {
            assert!(priority_to_raw(bad).is_err());
        }
    }

    #[test]
    fn authorization_status_strings() {
        use AuthorizationStatus::*;
        assert_eq!(authorization_status_from_raw(0), NotDetermined);
        assert_eq!(authorization_status_from_raw(1), Restricted);
        assert_eq!(authorization_status_from_raw(2), Denied);
        assert_eq!(authorization_status_from_raw(3), FullAccess);
        assert_eq!(
            authorization_status_from_raw(4),
            Denied,
            "write-only can't read reminders"
        );
        assert_eq!(authorization_status_from_raw(99), Unavailable);
        assert_eq!(authorization_status_from_raw(-1), Unavailable);
    }

    #[test]
    fn instants_parse_to_unix_millis() {
        assert_eq!(parse_instant("1970-01-01T00:00:00Z").unwrap(), 0);
        assert_eq!(
            parse_instant("2000-03-01T00:00:00Z").unwrap(),
            951_868_800_000
        );
        assert_eq!(
            parse_instant("2026-10-04T09:30:00Z").unwrap(),
            1_791_106_200_000
        );
        assert_eq!(
            parse_instant("2024-02-29T12:00:00Z").unwrap(),
            1_709_208_000_000
        );
        assert_eq!(parse_instant("1969-12-31T23:59:59Z").unwrap(), -1000);
        assert_eq!(
            parse_instant("1900-01-01T00:00:00Z").unwrap(),
            -2_208_988_800_000
        );
    }

    #[test]
    fn instants_honour_offsets_and_fractions() {
        let utc = parse_instant("2026-10-04T09:30:00Z").unwrap();
        assert_eq!(parse_instant("2026-10-04T11:30:00+02:00").unwrap(), utc);
        assert_eq!(parse_instant("2026-10-04T04:00:00-05:30").unwrap(), utc);
        assert_eq!(
            parse_instant("2026-10-04T09:30:00.250Z").unwrap(),
            utc + 250
        );
        assert_eq!(parse_instant("2026-10-04T09:30:00.5Z").unwrap(), utc + 500);
        assert_eq!(
            parse_instant("2026-10-04T09:30:00.123456789Z").unwrap(),
            utc + 123
        );
    }

    #[test]
    fn instants_reject_garbage() {
        for bad in [
            "",
            "2026-10-04",
            "2026-10-04T09:30:00",
            "2026-10-04T09:30Z",
            "2026-10-04T24:00:00Z",
            "2026-10-04T09:60:00Z",
            "2026-10-04T09:30:60Z",
            "2026-10-04T09:30:00.Z",
            "2026-10-04T09:30:00+0200",
            "2026-10-04T09:30:00+25:00",
            "2026-13-04T09:30:00Z",
            "2026-10-04 09:30:00Z",
            "2026-10-04T09:30:00:00Z",
        ] {
            assert!(parse_instant(bad).is_err(), "{bad:?} should be rejected");
        }
    }

    #[test]
    fn instants_format_as_utc_milliseconds() {
        assert_eq!(format_instant(0), "1970-01-01T00:00:00.000Z");
        assert_eq!(
            format_instant(1_791_106_200_000),
            "2026-10-04T09:30:00.000Z"
        );
        assert_eq!(
            format_instant(1_709_208_000_123),
            "2024-02-29T12:00:00.123Z"
        );
        assert_eq!(format_instant(-1000), "1969-12-31T23:59:59.000Z");
        assert_eq!(format_instant(-1), "1969-12-31T23:59:59.999Z");
    }

    #[test]
    fn instants_round_trip_across_a_wide_range() {
        let mut ms = -2_208_988_800_000i64;
        while ms < 4_102_444_800_000 {
            assert_eq!(parse_instant(&format_instant(ms)).unwrap(), ms);
            ms += 86_400_000 + 12_345_678;
        }
    }

    #[test]
    fn millis_come_from_fractional_seconds_by_rounding() {
        assert_eq!(millis_from_seconds(1_791_106_200.0), 1_791_106_200_000);
        assert_eq!(millis_from_seconds(1_791_106_200.0004), 1_791_106_200_000);
        assert_eq!(millis_from_seconds(1_791_106_200.0006), 1_791_106_200_001);
        assert_eq!(millis_from_seconds(-0.5), -500);
    }

    #[test]
    fn list_colors_become_hex() {
        assert_eq!(
            hex_from_components(&[1.0, 0.584, 0.0, 1.0]).as_deref(),
            Some("#ff9500")
        );
        assert_eq!(
            hex_from_components(&[0.0, 0.0, 0.0]).as_deref(),
            Some("#000000")
        );
        assert_eq!(hex_from_components(&[0.5, 1.0]).as_deref(), Some("#808080"));
        assert_eq!(
            hex_from_components(&[1.5, -0.2, 0.0, 1.0]).as_deref(),
            Some("#ff0000")
        );
        assert_eq!(hex_from_components(&[0.1, 0.2, 0.3, 0.4, 1.0]), None);
        assert_eq!(hex_from_components(&[]), None);
    }

    #[test]
    fn deep_link_and_settings_urls() {
        assert_eq!(
            reminder_deeplink("6E3A5D9C-0B1F-4C77-9A2E-5B7D1F0C2A44"),
            "x-apple-reminderkit://REMCDReminder/6E3A5D9C-0B1F-4C77-9A2E-5B7D1F0C2A44"
        );
        assert_eq!(
            reminder_deeplink("a b/c"),
            "x-apple-reminderkit://REMCDReminder/a%20b%2Fc"
        );
        assert_eq!(
            PRIVACY_SETTINGS_URL,
            "x-apple.systempreferences:com.apple.preference.security?Privacy_Reminders"
        );
    }

    #[test]
    fn prepares_a_full_upsert() {
        let upsert = ReminderUpsert {
            id: Some("R".into()),
            list_id: "L".into(),
            title: Some("T".into()),
            notes: Some(None),
            priority: Some(5),
            completed: Some(true),
            completion_date: Some(Some("2026-10-04T09:30:00Z".into())),
            due: Some(Some(due("2026-10-05", Some("08:00"), None))),
            deadline_alarm_date: Some("2026-10-10T07:00:00Z".into()),
            previous_deadline_alarm_date: Some("2026-10-09T07:00:00Z".into()),
            ..ReminderUpsert::default()
        };
        let prepared = prepare_upsert(&upsert).unwrap();
        assert_eq!(prepared.notes, Some(None));
        assert_eq!(prepared.url, None);
        assert_eq!(prepared.priority, Some(5));
        assert_eq!(prepared.completion_date_ms, Some(Some(1_791_106_200_000)));
        assert_eq!(prepared.due.unwrap().unwrap().time, Some((8, 0)));
        assert_eq!(
            prepared.deadline_alarm_ms,
            Some(parse_instant("2026-10-10T07:00:00Z").unwrap())
        );
        assert_eq!(
            prepared.previous_deadline_alarm_ms,
            Some(parse_instant("2026-10-09T07:00:00Z").unwrap())
        );
    }

    #[test]
    fn preparing_validates_before_anything_is_written() {
        let base = ReminderUpsert {
            list_id: "L".into(),
            ..ReminderUpsert::default()
        };
        assert!(prepare_upsert(&base).is_ok());
        assert!(prepare_upsert(&ReminderUpsert {
            list_id: String::new(),
            ..base.clone()
        })
        .is_err());
        assert!(prepare_upsert(&ReminderUpsert {
            id: Some(String::new()),
            ..base.clone()
        })
        .is_err());
        assert!(prepare_upsert(&ReminderUpsert {
            priority: Some(3),
            ..base.clone()
        })
        .is_err());
        assert!(prepare_upsert(&ReminderUpsert {
            due: Some(Some(due("2026-02-30", None, None))),
            ..base.clone()
        })
        .is_err());
        assert!(prepare_upsert(&ReminderUpsert {
            deadline_alarm_date: Some("tomorrow".into()),
            ..base.clone()
        })
        .is_err());
        assert!(prepare_upsert(&ReminderUpsert {
            completion_date: Some(Some("2026-10-04".into())),
            ..base
        })
        .is_err());
    }
}
