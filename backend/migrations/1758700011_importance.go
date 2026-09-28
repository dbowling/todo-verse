package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// Adds `importance` to `tasks` and `projects` (roadmap E4, VIEWS_SPEC.md §2.2, DATA_MODEL.md §1.1/§5.1).
//
// An **optional** select, maxSelect 1. The empty value means "undecided" ON PURPOSE (VIEWS_SPEC EM3): it is
// what puts an item in the Eisenhower matrix's Unsorted tray, and every existing and new record starts
// there. It must never be made required, given a default, or read as "notImportant" — the client maps
// `""` <-> `null` (`src/sync/mappers.ts`). `committed` counts as important and needs a deadline (§2.2), but
// the server does not enforce that: two devices can race, and the client treats a committed item without a
// deadline as important (no badge).
func init() {
	m.Register(func(app core.App) error {
		for _, name := range []string{"tasks", "projects"} {
			collection, err := app.FindCollectionByNameOrId(name)
			if err != nil {
				return err
			}
			collection.Fields.Add(&core.SelectField{
				Name:      "importance",
				Required:  false,
				MaxSelect: 1,
				Values:    []string{"notImportant", "important", "committed"},
			})
			if err := app.Save(collection); err != nil {
				return err
			}
		}
		return nil
	}, func(app core.App) error {
		for _, name := range []string{"tasks", "projects"} {
			collection, err := app.FindCollectionByNameOrId(name)
			if err != nil {
				return nil
			}
			collection.Fields.RemoveByName("importance")
			if err := app.Save(collection); err != nil {
				return err
			}
		}
		return nil
	})
}
