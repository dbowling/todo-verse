package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// Rewrites the user-facing `details` of `view.kanban` (set in
// 1758700008_feature_flags_opt_in.go). The first copy described project pipelines, but the
// board's columns are the schedule lists (VIEWS_SPEC.md §1, ROADMAP Epic K).
// Must match `src/flags/registry.ts`'s fallback copy.
const boardViewDetails = "See your to-dos as columns (Inbox, Today, Upcoming, Anytime, Someday and Done) " +
	"and drag them between columns to reschedule. A quick way to plan your week at a glance."

const boardViewDetailsBefore = "See your to-dos as columns you drag between, instead of one long list. " +
	"Handy for projects with a clear left-to-right flow, like a pipeline of stages."

func init() {
	m.Register(func(app core.App) error {
		return setFlagDetails(app, "view.kanban", boardViewDetails)
	}, func(app core.App) error {
		return setFlagDetails(app, "view.kanban", boardViewDetailsBefore)
	})
}

func setFlagDetails(app core.App, key, details string) error {
	record, err := app.FindFirstRecordByFilter("feature_flags", "key = {:key}", map[string]any{"key": key})
	if err != nil {
		return err
	}
	record.Set("details", details)
	return app.Save(record)
}
