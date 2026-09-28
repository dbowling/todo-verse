package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// Seeds the `item.commitments` flag (roadmap E1, VIEWS_SPEC.md §2.5, FEATURE_FLAGS.md §6 step 1): off, and
// opt-in so a user can switch it on under "Ways of working" (FF7). `title`/`details` must match
// `src/flags/registry.ts`'s fallback copy.
const commitmentsFlagTitle = "Commitments"

const commitmentsFlagDetails = "Mark a to-do or project as a promise. A commitment needs a deadline, shows a small " +
	"badge wherever it appears, and sorts to the top of Today and of its project."

func init() {
	m.Register(func(app core.App) error {
		flags, err := app.FindCollectionByNameOrId("feature_flags")
		if err != nil {
			return err
		}
		record := core.NewRecord(flags)
		record.Set("key", "item.commitments")
		record.Set("enabled", false)
		record.Set("userOptIn", true)
		record.Set("title", commitmentsFlagTitle)
		record.Set("details", commitmentsFlagDetails)
		return app.Save(record)
	}, func(app core.App) error {
		record, err := app.FindFirstRecordByFilter("feature_flags", "key = {:key}", map[string]any{"key": "item.commitments"})
		if err != nil {
			return nil
		}
		return app.Delete(record)
	})
}
