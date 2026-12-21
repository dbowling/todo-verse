package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// Seeds the `area.focus` flag (roadmap AF1, AREAS_AND_OKRS.md AE8, FEATURE_FLAGS.md §7): off, and
// admin-only, so NOT `userOptIn` and with no `title`/`details` (they only feed "Ways of working"). It guards
// the Areas and Focus UI until the rollout task (AF8) removes it with a migration.
func init() {
	m.Register(func(app core.App) error {
		flags, err := app.FindCollectionByNameOrId("feature_flags")
		if err != nil {
			return err
		}
		record := core.NewRecord(flags)
		record.Set("key", "area.focus")
		record.Set("enabled", false)
		record.Set("userOptIn", false)
		return app.Save(record)
	}, func(app core.App) error {
		record, err := app.FindFirstRecordByFilter("feature_flags", "key = {:key}", map[string]any{"key": "area.focus"})
		if err != nil {
			return nil
		}
		return app.Delete(record)
	})
}
