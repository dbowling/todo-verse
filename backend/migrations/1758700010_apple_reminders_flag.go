package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// Seeds the `integration.appleReminders` flag (roadmap R3, REMINDERS_SYNC.md §9.1 step 1 and §10): off,
// opt-in, with the user-facing title and details the "Ways of working" card shows. This is data, not
// schema, so `src/sync/pb-types.ts` doesn't change. `title`/`details` must match
// `src/flags/registry.ts`'s fallback copy; `description` is the internal admin note.
const (
	appleRemindersFlagKey         = "integration.appleReminders"
	appleRemindersFlagTitle       = "Apple Reminders"
	appleRemindersFlagDescription = "Two-way sync with the Apple Reminders app through EventKit (Epic R, REMINDERS_SYNC.md). " +
		"Guards the Settings section, the bridge and the per-task badge; the connection itself is per Mac."
	appleRemindersFlagDetails = "Capture with Siri and get notified by Reminders. To-dos in the lists you choose " +
		"stay in step both ways. Available in the Mac app on macOS 14 or later."
)

func init() {
	m.Register(func(app core.App) error {
		flags, err := app.FindCollectionByNameOrId("feature_flags")
		if err != nil {
			return err
		}

		record := core.NewRecord(flags)
		record.Set("key", appleRemindersFlagKey)
		record.Set("enabled", false)
		record.Set("userOptIn", true)
		record.Set("title", appleRemindersFlagTitle)
		record.Set("details", appleRemindersFlagDetails)
		record.Set("description", appleRemindersFlagDescription)
		return app.Save(record)
	}, func(app core.App) error {
		record, err := app.FindFirstRecordByFilter("feature_flags", "key = {:key}", map[string]any{"key": appleRemindersFlagKey})
		if err != nil {
			return err
		}
		return app.Delete(record)
	})
}
