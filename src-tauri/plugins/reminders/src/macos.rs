//! The real Apple Reminders adapter: EventKit through the `objc2-event-kit` bindings. macOS only.
//!
//! **Threading.** `EKEventStore` and everything it returns are not thread-safe, so one worker thread, spawned in
//! `Reminders::start`, creates the store and is the only code that ever touches an EventKit object. Commands
//! reach it through an `mpsc` channel as jobs (`FnOnce(&mut Worker)`) and answer through a
//! `tokio::sync::oneshot`. EventKit's asynchronous calls (the access prompt, `fetchReminders`) complete on an
//! arbitrary queue; their completion blocks do nothing but send a continuation job back into the same channel,
//! so the follow-up work also runs on the worker. The worker blocks only on its channel, never on EventKit.
//!
//! **Change notification.** `EKEventStoreChangedNotification` is observed with a block that only sends
//! `Msg::StoreChanged`; the worker coalesces bursts into one `reminders://changed` per 300 ms. The same
//! mechanism watches `NSApplicationDidBecomeActiveNotification` (by name, no AppKit dependency) to re-check the
//! authorization status, which is how a grant or revoke in System Settings is noticed.
//!
//! **Dates.** Due dates cross the boundary as calendar components (`NSDateComponents` with a Gregorian calendar
//! and, only when the frontend sent one, a time zone), never as `NSDate`s. Only real instants (completion,
//! creation and modification dates, alarm dates) use `NSDate`.
//!
//! **Not verified on hardware.** This file was written against the generated bindings (every call below exists
//! in `objc2-event-kit` 0.3.2) and type-checked with `cargo check --target aarch64-apple-darwin`, but it has not
//! run against a real EventKit. `src-tauri/CLAUDE.md` lists what the owner must confirm on a Mac.

use std::{
    process::{Command, Stdio},
    ptr::NonNull,
    sync::{mpsc, Mutex},
    time::{Duration, Instant},
};

use block2::{DynBlock, RcBlock};
use objc2::{
    rc::Retained,
    runtime::{AnyObject, Bool, ProtocolObject},
};
use objc2_core_graphics::CGColor;
use objc2_event_kit::{
    EKAlarm, EKAuthorizationStatus, EKCalendar, EKEntityType, EKEventStore,
    EKEventStoreChangedNotification, EKReminder,
};
use objc2_foundation::{
    NSArray, NSCalendar, NSCalendarIdentifierGregorian, NSDate, NSDateComponentUndefined,
    NSDateComponents, NSError, NSInteger, NSNotification, NSNotificationCenter, NSObjectProtocol,
    NSPredicate, NSProcessInfo, NSString, NSTimeZone, NSURL,
};
use tokio::sync::oneshot;

use crate::{
    error::{Error, Result},
    mapping::{self, Components, PreparedUpsert},
    models::{
        AuthorizationStatus, Due, ReminderList, ReminderRecord, ReminderUpsert, SavedReminder,
    },
    Event, EventSink,
};

/// One `reminders://changed` per this window, however many notifications EventKit sends.
const CHANGE_COALESCE: Duration = Duration::from_millis(300);

const UNSUPPORTED_OS: &str = "Apple Reminders needs macOS 14 (Sonoma) or later";

/// Hands a value to the worker thread. Sound here because the wrapped Objective-C object is only moved, from
/// the completion block (which just forwards the argument EventKit gave it) to the worker, and then used on the
/// worker alone, which is where EventKit expects it.
struct SendWrapper<T>(T);
// SAFETY: see the type's documentation; nothing dereferences the value until it is back on the worker.
unsafe impl<T> Send for SendWrapper<T> {}

impl<T> SendWrapper<T> {
    /// A method (not a field access) so a closure captures the whole wrapper, and with it the `Send` impl.
    fn into_inner(self) -> T {
        self.0
    }
}

type Job = Box<dyn FnOnce(&mut Worker) + Send>;

enum Msg {
    Run(Job),
    StoreChanged,
    AppActivated,
    Shutdown,
}

/// The handle kept in Tauri's managed state. All it holds is the channel to the worker.
pub struct Reminders {
    tx: mpsc::Sender<Msg>,
}

impl Drop for Reminders {
    fn drop(&mut self) {
        let _ = self.tx.send(Msg::Shutdown);
    }
}

impl Reminders {
    /// Spawns the worker thread. The `EKEventStore` is created on that thread, not here.
    pub fn start(events: EventSink) -> Result<Self> {
        let (tx, rx) = mpsc::channel();
        let worker_tx = tx.clone();
        std::thread::Builder::new()
            .name("toverse-reminders".into())
            .spawn(move || Worker::new(worker_tx, events).run(rx))
            .map_err(|error| {
                Error::EventKit(format!("could not start the Reminders worker: {error}"))
            })?;
        Ok(Self { tx })
    }

    /// Runs `job` on the worker and waits for the reply it sends.
    async fn call<T, F>(&self, job: F) -> Result<T>
    where
        T: Send + 'static,
        F: FnOnce(&mut Worker, oneshot::Sender<Result<T>>) + Send + 'static,
    {
        let (reply, response) = oneshot::channel();
        self.tx
            .send(Msg::Run(Box::new(move |worker| job(worker, reply))))
            .map_err(|_| Error::WorkerGone)?;
        response.await.map_err(|_| Error::WorkerGone)?
    }

    pub async fn authorization_status(&self) -> Result<AuthorizationStatus> {
        self.call(|worker, reply| {
            let _ = reply.send(Ok(worker.refresh_status()));
        })
        .await
    }

    pub async fn request_access(&self) -> Result<AuthorizationStatus> {
        self.call(|worker, reply| worker.request_access(reply))
            .await
    }

    pub async fn lists(&self) -> Result<Vec<ReminderList>> {
        self.call(|worker, reply| {
            let _ = reply.send(worker.lists());
        })
        .await
    }

    pub async fn fetch(
        &self,
        list_ids: Vec<String>,
        completed_after: Option<String>,
    ) -> Result<Vec<ReminderRecord>> {
        self.call(move |worker, reply| worker.fetch(list_ids, completed_after, reply))
            .await
    }

    pub async fn save(&self, upserts: Vec<ReminderUpsert>) -> Result<Vec<SavedReminder>> {
        self.call(move |worker, reply| {
            let _ = reply.send(worker.save(&upserts));
        })
        .await
    }

    pub async fn remove(&self, ids: Vec<String>) -> Result<()> {
        self.call(move |worker, reply| {
            let _ = reply.send(worker.remove(&ids));
        })
        .await
    }

    /// Opens the reminder in the Reminders app; if the deep link can't be opened, just activates the app.
    pub async fn open(&self, id: String) -> Result<()> {
        let target = self
            .call(move |worker, reply| {
                let _ = reply.send(Ok(worker.deep_link_id(&id)));
            })
            .await?;
        let link = mapping::reminder_deeplink(&target);
        run_open(&[&link]).or_else(|error| {
            log::warn!("could not open {link} ({error}); activating Reminders instead");
            run_open(&["-a", "Reminders"])
        })
    }

    pub async fn open_privacy_settings(&self) -> Result<()> {
        run_open(&[mapping::PRIVACY_SETTINGS_URL])
    }
}

/// `open <args>`: hands a URL (or `-a App`) to Launch Services.
fn run_open(args: &[&str]) -> Result<()> {
    let status = Command::new("open")
        .args(args)
        .stdin(Stdio::null())
        .status()
        .map_err(|error| Error::EventKit(format!("could not run `open`: {error}")))?;
    if status.success() {
        Ok(())
    } else {
        Err(Error::EventKit(format!(
            "`open {}` failed: {status}",
            args.join(" ")
        )))
    }
}

fn os_supported() -> bool {
    let version = NSProcessInfo::processInfo().operatingSystemVersion();
    i64::try_from(version.majorVersion).is_ok_and(|major| major >= mapping::MIN_MACOS_MAJOR)
}

fn eventkit_error(error: Retained<NSError>) -> Error {
    Error::EventKit(error.localizedDescription().to_string())
}

/// Everything below runs on the worker thread only.
struct Worker {
    store: Retained<EKEventStore>,
    tx: mpsc::Sender<Msg>,
    events: EventSink,
    supported: bool,
    last_status: Option<AuthorizationStatus>,
    /// When the pending coalesced `changed` event is due, if one is pending.
    change_due: Option<Instant>,
    observers: Vec<Retained<ProtocolObject<dyn NSObjectProtocol>>>,
}

impl Worker {
    fn new(tx: mpsc::Sender<Msg>, events: EventSink) -> Self {
        let supported = os_supported();
        // SAFETY: plain `+new` on an EventKit class, on the thread that will own it.
        let store = unsafe { EKEventStore::new() };
        let mut worker = Self {
            store,
            tx,
            events,
            supported,
            last_status: None,
            change_due: None,
            observers: Vec::new(),
        };
        if supported {
            worker.observe();
            // The status at startup is the baseline: only a later difference fires `authorization-changed`.
            worker.last_status = Some(worker.current_status());
        } else {
            log::info!("{UNSUPPORTED_OS}; the reminders plugin stays idle");
        }
        worker
    }

    /// Registers the two notification observers. Their blocks only send a message to this worker.
    fn observe(&mut self) {
        let center = NSNotificationCenter::defaultCenter();

        let tx = self.tx.clone();
        let changed = RcBlock::new(move |_notification: NonNull<NSNotification>| {
            let _ = tx.send(Msg::StoreChanged);
        });
        let store_object: &AnyObject = &self.store;
        // SAFETY: the block only captures a channel sender, which is `Send + Sync`; `queue: None` runs it on the
        // posting thread, where it does nothing but send.
        let token = unsafe {
            center.addObserverForName_object_queue_usingBlock(
                Some(EKEventStoreChangedNotification),
                Some(store_object),
                None,
                &changed,
            )
        };
        self.observers.push(token);

        let tx = self.tx.clone();
        let activated = RcBlock::new(move |_notification: NonNull<NSNotification>| {
            let _ = tx.send(Msg::AppActivated);
        });
        let name = NSString::from_str("NSApplicationDidBecomeActiveNotification");
        // SAFETY: as above.
        let token = unsafe {
            center.addObserverForName_object_queue_usingBlock(Some(&name), None, None, &activated)
        };
        self.observers.push(token);
    }

    fn run(mut self, rx: mpsc::Receiver<Msg>) {
        loop {
            let received = match self.change_due {
                Some(due) => rx.recv_timeout(due.saturating_duration_since(Instant::now())),
                None => rx.recv().map_err(|_| mpsc::RecvTimeoutError::Disconnected),
            };
            match received {
                Ok(Msg::Run(job)) => job(&mut self),
                Ok(Msg::StoreChanged) => {
                    self.change_due
                        .get_or_insert_with(|| Instant::now() + CHANGE_COALESCE);
                }
                Ok(Msg::AppActivated) => {
                    self.refresh_status();
                }
                Ok(Msg::Shutdown) | Err(mpsc::RecvTimeoutError::Disconnected) => break,
                Err(mpsc::RecvTimeoutError::Timeout) => {}
            }
            if self.change_due.is_some_and(|due| Instant::now() >= due) {
                self.change_due = None;
                (self.events)(Event::Changed);
            }
        }
    }

    // --- authorization ---------------------------------------------------------------------------------

    fn current_status(&self) -> AuthorizationStatus {
        if !self.supported {
            return AuthorizationStatus::Unavailable;
        }
        // SAFETY: a class method that reads the TCC decision; it takes no object.
        let raw: EKAuthorizationStatus =
            unsafe { EKEventStore::authorizationStatusForEntityType(EKEntityType::Reminder) };
        mapping::authorization_status_from_raw(raw.0 as i64)
    }

    /// Reads the status and, if it differs from the last one reported, emits `authorization-changed`.
    fn refresh_status(&mut self) -> AuthorizationStatus {
        let status = self.current_status();
        if self.last_status != Some(status) {
            self.last_status = Some(status);
            (self.events)(Event::AuthorizationChanged(status));
        }
        status
    }

    fn ensure_access(&mut self) -> Result<()> {
        if !self.supported {
            return Err(Error::Unavailable(UNSUPPORTED_OS.into()));
        }
        match self.refresh_status() {
            AuthorizationStatus::FullAccess => Ok(()),
            other => Err(Error::NotAuthorized(other.as_str().into())),
        }
    }

    /// Shows the system prompt the first time; afterwards the stored decision is returned without one.
    fn request_access(&mut self, reply: oneshot::Sender<Result<AuthorizationStatus>>) {
        if !self.supported {
            let _ = reply.send(Err(Error::Unavailable(UNSUPPORTED_OS.into())));
            return;
        }
        let status = self.refresh_status();
        if status != AuthorizationStatus::NotDetermined {
            let _ = reply.send(Ok(status));
            return;
        }

        let tx = self.tx.clone();
        let reply = Mutex::new(Some(reply));
        let completion = RcBlock::new(move |_granted: Bool, _error: *mut NSError| {
            let Some(reply) = reply.lock().ok().and_then(|mut slot| slot.take()) else {
                return;
            };
            // Back on the worker: read the decision and answer.
            let _ = tx.send(Msg::Run(Box::new(move |worker: &mut Worker| {
                let _ = reply.send(Ok(worker.refresh_status()));
            })));
        });
        // SAFETY: `completion` is a valid block for the call; EventKit copies it if it needs it afterwards.
        unsafe {
            self.store.requestFullAccessToRemindersWithCompletion(
                &*completion as *const DynBlock<dyn Fn(Bool, *mut NSError)> as *mut _,
            );
        }
    }

    // --- lists -----------------------------------------------------------------------------------------

    fn lists(&mut self) -> Result<Vec<ReminderList>> {
        self.ensure_access()?;
        // SAFETY (this and every `unsafe` block below): EventKit calls made on the worker thread, which owns
        // the store; the objects they return are used only here.
        let default_id = unsafe { self.store.defaultCalendarForNewReminders() }
            .map(|calendar| unsafe { calendar.calendarIdentifier() }.to_string());
        let calendars = unsafe { self.store.calendarsForEntityType(EKEntityType::Reminder) };
        Ok(calendars
            .iter()
            .map(|calendar| list_from_calendar(&calendar, default_id.as_deref()))
            .collect())
    }

    /// The `EKCalendar`s for these ids, in the order given. An unknown id is an error rather than a silent
    /// omission, because the bridge would otherwise read a missing list as "everything in it was deleted".
    fn calendars(&self, list_ids: &[String]) -> Result<Retained<NSArray<EKCalendar>>> {
        let calendars = list_ids
            .iter()
            .map(|id| self.calendar(id))
            .collect::<Result<Vec<_>>>()?;
        Ok(NSArray::from_retained_slice(&calendars))
    }

    fn calendar(&self, id: &str) -> Result<Retained<EKCalendar>> {
        // SAFETY: see `lists`.
        unsafe { self.store.calendarWithIdentifier(&NSString::from_str(id)) }
            .ok_or_else(|| Error::Invalid(format!("no Reminders list with id {id}")))
    }

    // --- fetch -----------------------------------------------------------------------------------------

    /// Two sequential fetches (incomplete, then completed since `completed_after`), chained through
    /// continuations so the worker never blocks.
    fn fetch(
        &mut self,
        list_ids: Vec<String>,
        completed_after: Option<String>,
        reply: oneshot::Sender<Result<Vec<ReminderRecord>>>,
    ) {
        let prepared = self.ensure_access().and_then(|()| {
            let after_ms = completed_after
                .as_deref()
                .map(mapping::parse_instant)
                .transpose()?;
            let calendars = self.calendars(&list_ids)?;
            Ok((after_ms, calendars))
        });
        let (after_ms, calendars) = match prepared {
            Ok(prepared) => prepared,
            Err(error) => {
                let _ = reply.send(Err(error));
                return;
            }
        };
        if list_ids.is_empty() {
            // `nil` calendars would mean "every list", the opposite of what an empty selection means.
            let _ = reply.send(Ok(Vec::new()));
            return;
        }

        // SAFETY: see `lists`.
        let incomplete = unsafe {
            self.store
                .predicateForIncompleteRemindersWithDueDateStarting_ending_calendars(
                    None,
                    None,
                    Some(&calendars),
                )
        };
        self.fetch_reminders(&incomplete, move |worker, mut records| {
            // Stage two. Re-resolve the calendars here: Objective-C objects can't ride in this `Send` closure.
            let calendars = match worker.calendars(&list_ids) {
                Ok(calendars) => calendars,
                Err(error) => {
                    let _ = reply.send(Err(error));
                    return;
                }
            };
            let start =
                after_ms.map(|ms| NSDate::dateWithTimeIntervalSince1970(ms as f64 / 1000.0));
            // SAFETY: see `lists`.
            let completed = unsafe {
                worker
                    .store
                    .predicateForCompletedRemindersWithCompletionDateStarting_ending_calendars(
                        start.as_deref(),
                        None,
                        Some(&calendars),
                    )
            };
            worker.fetch_reminders(&completed, move |_worker, completed| {
                records.extend(completed);
                let _ = reply.send(Ok(records));
            });
        });
    }

    /// Starts `fetchReminders` and calls `done` on the worker with the converted records. If the worker has
    /// shut down meanwhile, `done` is dropped and the caller sees `WorkerGone`.
    fn fetch_reminders(
        &self,
        predicate: &NSPredicate,
        done: impl FnOnce(&mut Worker, Vec<ReminderRecord>) + Send + 'static,
    ) {
        let tx = self.tx.clone();
        let done = Mutex::new(Some(done));
        let completion = RcBlock::new(move |reminders: *mut NSArray<EKReminder>| {
            let Some(done) = done.lock().ok().and_then(|mut slot| slot.take()) else {
                return;
            };
            // SAFETY: EventKit passes a valid (or nil) array that it keeps alive for this call; retaining it
            // extends that to the worker.
            let reminders = unsafe { Retained::retain(reminders) }.map(SendWrapper);
            let _ = tx.send(Msg::Run(Box::new(move |worker: &mut Worker| {
                let records = reminders
                    .map(SendWrapper::into_inner)
                    .map(|array| {
                        array
                            .iter()
                            .map(|reminder| record_from_reminder(&reminder))
                            .collect()
                    })
                    .unwrap_or_default();
                done(worker, records);
            })));
        });
        // SAFETY: see `lists`; the returned fetch identifier is only needed to cancel, which we never do.
        let _fetch_id = unsafe {
            self.store
                .fetchRemindersMatchingPredicate_completion(predicate, &completion)
        };
    }

    // --- save and remove -------------------------------------------------------------------------------

    /// All-or-nothing: validate everything first, then save each with `commit: false`, then one `commit()`.
    /// Any failure resets the store, which discards every uncommitted change in the batch.
    fn save(&mut self, upserts: &[ReminderUpsert]) -> Result<Vec<SavedReminder>> {
        self.ensure_access()?;
        let prepared = upserts
            .iter()
            .map(mapping::prepare_upsert)
            .collect::<Result<Vec<_>>>()?;
        let saved = self.save_prepared(&prepared);
        if saved.is_err() {
            // SAFETY: see `lists`. Everything fetched or created before this point is invalid afterwards,
            // which is fine: the batch is abandoned and nothing here is kept.
            unsafe { self.store.reset() };
        }
        saved
    }

    fn save_prepared(&self, prepared: &[PreparedUpsert]) -> Result<Vec<SavedReminder>> {
        let mut reminders = Vec::with_capacity(prepared.len());
        for upsert in prepared {
            let reminder = self.apply(upsert)?;
            // SAFETY: see `lists`.
            unsafe { self.store.saveReminder_commit_error(&reminder, false) }
                .map_err(eventkit_error)?;
            reminders.push(reminder);
        }
        // SAFETY: see `lists`.
        unsafe { self.store.commit() }.map_err(eventkit_error)?;
        // Read the identifiers only now: a new reminder's external id doesn't exist before the commit.
        Ok(reminders
            .iter()
            .map(|reminder| SavedReminder {
                id: unsafe { reminder.calendarItemIdentifier() }.to_string(),
                external_id: unsafe { reminder.calendarItemExternalIdentifier() }
                    .map(|id| id.to_string()),
            })
            .collect())
    }

    /// Finds or creates the reminder and sets the fields that are present in the patch.
    fn apply(&self, upsert: &PreparedUpsert) -> Result<Retained<EKReminder>> {
        // SAFETY (this function): see `lists`.
        let reminder = match &upsert.id {
            Some(id) => self.reminder(id)?,
            None => unsafe { EKReminder::reminderWithEventStore(&self.store) },
        };

        let current_list =
            unsafe { reminder.calendar() }.map(|c| unsafe { c.calendarIdentifier() }.to_string());
        if current_list.as_deref() != Some(upsert.list_id.as_str()) {
            let list = self.calendar(&upsert.list_id)?;
            if !unsafe { list.allowsContentModifications() } {
                return Err(Error::Invalid(format!(
                    "the Reminders list {} does not allow changes",
                    upsert.list_id
                )));
            }
            unsafe { reminder.setCalendar(Some(&list)) };
        }

        if let Some(title) = &upsert.title {
            unsafe { reminder.setTitle(Some(&NSString::from_str(title))) };
        }
        if let Some(notes) = &upsert.notes {
            unsafe { reminder.setNotes(notes.as_deref().map(NSString::from_str).as_deref()) };
        }
        if let Some(url) = &upsert.url {
            let url = url
                .as_deref()
                .map(|text| {
                    NSURL::URLWithString(&NSString::from_str(text))
                        .ok_or_else(|| Error::Invalid(format!("invalid url {text:?}")))
                })
                .transpose()?;
            unsafe { reminder.setURL(url.as_deref()) };
        }
        if let Some(priority) = upsert.priority {
            unsafe { reminder.setPriority(priority as usize) };
        }
        // Completion before the completion date: `setCompleted(true)` stamps "now", and an explicit date from
        // the caller (preserving when it was really completed) then overrides it.
        if let Some(completed) = upsert.completed {
            unsafe { reminder.setCompleted(completed) };
        }
        if let Some(completion) = upsert.completion_date_ms {
            let date =
                completion.map(|ms| NSDate::dateWithTimeIntervalSince1970(ms as f64 / 1000.0));
            unsafe { reminder.setCompletionDate(date.as_deref()) };
        }
        if let Some(due) = &upsert.due {
            let components = due.as_ref().map(date_components).transpose()?;
            unsafe { reminder.setDueDateComponents(components.as_deref()) };
        }
        apply_deadline_alarm(
            &reminder,
            upsert.previous_deadline_alarm_ms,
            upsert.deadline_alarm_ms,
        );
        Ok(reminder)
    }

    fn reminder(&self, id: &str) -> Result<Retained<EKReminder>> {
        // SAFETY: see `lists`.
        let item = unsafe {
            self.store
                .calendarItemWithIdentifier(&NSString::from_str(id))
        }
        .ok_or_else(|| Error::Invalid(format!("no reminder with id {id}")))?;
        item.downcast::<EKReminder>()
            .map_err(|_| Error::Invalid(format!("{id} is not a reminder")))
    }

    /// Deletes in one batch. An id that no longer exists is skipped (so retrying a half-finished removal is
    /// harmless); an id that names something that isn't a reminder is an error.
    fn remove(&mut self, ids: &[String]) -> Result<()> {
        self.ensure_access()?;
        let removed = self.remove_all(ids);
        if removed.is_err() {
            // SAFETY: see `lists` and `save`.
            unsafe { self.store.reset() };
        }
        removed
    }

    fn remove_all(&self, ids: &[String]) -> Result<()> {
        for id in ids {
            // SAFETY: see `lists`.
            let Some(item) = (unsafe {
                self.store
                    .calendarItemWithIdentifier(&NSString::from_str(id))
            }) else {
                continue;
            };
            let reminder = item
                .downcast::<EKReminder>()
                .map_err(|_| Error::Invalid(format!("{id} is not a reminder")))?;
            unsafe { self.store.removeReminder_commit_error(&reminder, false) }
                .map_err(eventkit_error)?;
        }
        // SAFETY: see `lists`.
        unsafe { self.store.commit() }.map_err(eventkit_error)
    }

    // --- open ------------------------------------------------------------------------------------------

    /// The id to put in the `x-apple-reminderkit://` link: the iCloud-wide external id when EventKit has one
    /// for this reminder, else the id as given. Never fails; the link is best effort.
    fn deep_link_id(&mut self, id: &str) -> String {
        if self.current_status() != AuthorizationStatus::FullAccess {
            return id.to_string();
        }
        self.reminder(id)
            .ok()
            // SAFETY: see `lists`.
            .and_then(|reminder| unsafe { reminder.calendarItemExternalIdentifier() })
            .map(|external| external.to_string())
            .unwrap_or_else(|| id.to_string())
    }
}

impl Drop for Worker {
    fn drop(&mut self) {
        let center = NSNotificationCenter::defaultCenter();
        for observer in self.observers.drain(..) {
            // SAFETY: each token came from `addObserverForName...` on this center.
            unsafe { center.removeObserver(observer.as_ref()) };
        }
    }
}

// ---------------------------------------------------------------------------------------------------------
// Conversions at the Objective-C boundary. The logic that can be tested without EventKit is in `mapping`.
// ---------------------------------------------------------------------------------------------------------

fn list_from_calendar(calendar: &EKCalendar, default_id: Option<&str>) -> ReminderList {
    // SAFETY: called on the worker thread with an object that came from the store.
    unsafe {
        let id = calendar.calendarIdentifier().to_string();
        ReminderList {
            is_default: default_id == Some(id.as_str()),
            id,
            title: calendar.title().to_string(),
            color: calendar.CGColor().and_then(|color| color_hex(&color)),
            source: calendar
                .source()
                .map(|source| source.title().to_string())
                .unwrap_or_default(),
            allows_modifications: calendar.allowsContentModifications(),
        }
    }
}

fn color_hex(color: &CGColor) -> Option<String> {
    let count = CGColor::number_of_components(Some(color));
    let components = CGColor::components(Some(color));
    if components.is_null() || count == 0 {
        return None;
    }
    // SAFETY: Core Graphics documents `components` as an array of `number_of_components` values that lives as
    // long as the color.
    let components = unsafe { std::slice::from_raw_parts(components, count) };
    mapping::hex_from_components(components)
}

fn instant_string(date: &NSDate) -> String {
    mapping::format_instant(mapping::millis_from_seconds(date.timeIntervalSince1970()))
}

fn record_from_reminder(reminder: &EKReminder) -> ReminderRecord {
    // SAFETY: called on the worker thread with an object that came from the store.
    unsafe {
        ReminderRecord {
            id: reminder.calendarItemIdentifier().to_string(),
            external_id: reminder
                .calendarItemExternalIdentifier()
                .map(|id| id.to_string()),
            list_id: reminder
                .calendar()
                .map(|calendar| calendar.calendarIdentifier().to_string())
                .unwrap_or_default(),
            title: reminder.title().to_string(),
            notes: reminder.notes().map(|notes| notes.to_string()),
            url: reminder
                .URL()
                .and_then(|url| url.absoluteString())
                .map(|url| url.to_string()),
            priority: mapping::priority_from_raw(reminder.priority() as u64),
            completed: reminder.isCompleted(),
            completion_date: reminder.completionDate().map(|date| instant_string(&date)),
            due: reminder
                .dueDateComponents()
                .and_then(|components| due_from_components(&components)),
            has_recurrence: reminder.hasRecurrenceRules(),
            created: reminder.creationDate().map(|date| instant_string(&date)),
            last_modified: reminder
                .lastModifiedDate()
                .map(|date| instant_string(&date)),
        }
    }
}

/// `NSDateComponents` to the wire `Due`: fields EventKit left at `NSDateComponentUndefined` become absent.
fn due_from_components(components: &NSDateComponents) -> Option<Due> {
    let defined = |value: NSInteger| (value != NSDateComponentUndefined).then_some(value as i64);
    mapping::due_from_parts(
        defined(components.year()),
        defined(components.month()),
        defined(components.day()),
        defined(components.hour()),
        defined(components.minute()),
        components.timeZone().map(|zone| zone.name().to_string()),
    )
}

/// The wire `Due` to `NSDateComponents`: year, month, day, and hour and minute only for a timed due date, in a
/// Gregorian calendar; a time zone is attached only when the frontend sent one (otherwise the time floats).
fn date_components(due: &Components) -> Result<Retained<NSDateComponents>> {
    let components = NSDateComponents::new();
    components.setYear(due.year as NSInteger);
    components.setMonth(NSInteger::from(due.month));
    components.setDay(NSInteger::from(due.day));
    if let Some((hour, minute)) = due.time {
        components.setHour(NSInteger::from(hour));
        components.setMinute(NSInteger::from(minute));
    }
    // SAFETY: reading an extern static of a Foundation constant.
    if let Some(calendar) =
        NSCalendar::calendarWithIdentifier(unsafe { NSCalendarIdentifierGregorian })
    {
        components.setCalendar(Some(&calendar));
    }
    if let Some(zone) = &due.time_zone {
        let zone = NSTimeZone::timeZoneWithName(&NSString::from_str(zone))
            .ok_or_else(|| Error::Invalid(format!("unknown time zone {zone:?}")))?;
        components.setTimeZone(Some(&zone));
    }
    Ok(components)
}

/// REMINDERS_SYNC §7.1: add, replace or remove the one alarm the bridge owns, found by its exact absolute date.
/// Alarms at any other date (the user's own) are never touched.
///
/// - `new` set: the reminder ends with exactly one alarm at that date (an existing one is kept, duplicates
///   of it are dropped, a missing one is added).
/// - `previous` set (and different from `new`): the alarm at that date is removed.
fn apply_deadline_alarm(reminder: &EKReminder, previous: Option<i64>, new: Option<i64>) {
    if previous.is_none() && new.is_none() {
        return;
    }
    // SAFETY: called on the worker thread with an object that came from the store.
    unsafe {
        let alarms: Vec<Retained<EKAlarm>> = reminder
            .alarms()
            .map(|alarms| alarms.to_vec())
            .unwrap_or_default();
        let date_of = |alarm: &EKAlarm| {
            alarm
                .absoluteDate()
                .map(|date| mapping::millis_from_seconds(date.timeIntervalSince1970()))
        };

        if let Some(previous) = previous.filter(|previous| Some(*previous) != new) {
            for alarm in alarms
                .iter()
                .filter(|alarm| date_of(alarm) == Some(previous))
            {
                reminder.removeAlarm(alarm);
            }
        }
        if let Some(target) = new {
            let mut matching = alarms.iter().filter(|alarm| date_of(alarm) == Some(target));
            if matching.next().is_none() {
                let date = NSDate::dateWithTimeIntervalSince1970(target as f64 / 1000.0);
                reminder.addAlarm(&EKAlarm::alarmWithAbsoluteDate(&date));
            } else {
                for duplicate in matching {
                    reminder.removeAlarm(duplicate);
                }
            }
        }
    }
}
