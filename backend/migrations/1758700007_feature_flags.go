package migrations

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// Creates the feature flag collections (roadmap F1, FEATURE_FLAGS.md §2):
// `feature_flags` (system-wide defaults) and `user_feature_flags` (per-user
// overrides), then seeds `view.kanban` and `view.eisenhower`, both off.
//
// Both collections are admin-write-only (FF1): every create/update/delete
// rule is `null`, so a client can only ever read. `feature_flags` is
// readable by any signed-in user; `user_feature_flags` is scoped to the
// caller's own overrides.
//
// Flags are not part of `ThingsData`, the W1 snapshot or the sync outbox
// (DATA_MODEL §5.6), so no client persistence migration is needed here.
func init() {
	m.Register(func(app core.App) error {
		users, err := app.FindCollectionByNameOrId("users")
		if err != nil {
			return err
		}

		flags := core.NewBaseCollection("feature_flags")
		flags.Fields.Add(
			&core.TextField{
				Name:     "key",
				Required: true,
				Max:      100,
				Pattern:  `^[a-z][a-zA-Z0-9]*(\.[a-z][a-zA-Z0-9]*)*$`,
			},
			&core.BoolField{
				Name: "enabled",
				// Not required: a required bool field rejects `false`.
			},
			&core.TextField{
				Name: "description",
				Max:  1000,
			},
			&core.AutodateField{
				Name:     "created",
				OnCreate: true,
			},
			&core.AutodateField{
				Name:     "updated",
				OnCreate: true,
				OnUpdate: true,
			},
		)
		flags.Indexes = []string{
			fmt.Sprintf("CREATE UNIQUE INDEX `idx_feature_flags_key` ON `%s` (`key`)", flags.Name),
		}

		// Any signed-in user can read every flag's system default; only a
		// superuser (via the Admin UI) writes (FF1).
		flagsListRule := "@request.auth.id != \"\""
		flagsViewRule := flagsListRule
		flags.ListRule = &flagsListRule
		flags.ViewRule = &flagsViewRule
		flags.CreateRule = nil
		flags.UpdateRule = nil
		flags.DeleteRule = nil

		if err := app.Save(flags); err != nil {
			return err
		}

		userFlags := core.NewBaseCollection("user_feature_flags")
		userFlags.Fields.Add(
			&core.RelationField{
				Name:          "user",
				Required:      true,
				CollectionId:  users.Id,
				MaxSelect:     1,
				CascadeDelete: true,
			},
			&core.RelationField{
				Name:          "flag",
				Required:      true,
				CollectionId:  flags.Id,
				MaxSelect:     1,
				CascadeDelete: true,
			},
			&core.BoolField{
				Name: "enabled",
				// Not required: a required bool field rejects `false`.
			},
			&core.AutodateField{
				Name:     "created",
				OnCreate: true,
			},
			&core.AutodateField{
				Name:     "updated",
				OnCreate: true,
				OnUpdate: true,
			},
		)
		userFlags.Indexes = []string{
			fmt.Sprintf("CREATE UNIQUE INDEX `idx_user_feature_flags_user_flag` ON `%s` (`user`, `flag`)", userFlags.Name),
		}

		// A signed-in user can list/view only their own overrides; only a
		// superuser writes (FF1).
		userFlagsListRule := "@request.auth.id != \"\" && user = @request.auth.id"
		userFlagsViewRule := userFlagsListRule
		userFlags.ListRule = &userFlagsListRule
		userFlags.ViewRule = &userFlagsViewRule
		userFlags.CreateRule = nil
		userFlags.UpdateRule = nil
		userFlags.DeleteRule = nil

		if err := app.Save(userFlags); err != nil {
			return err
		}

		// Seed the two known flags, both off (FEATURE_FLAGS.md §2, §6 step 1).
		for _, key := range []string{"view.kanban", "view.eisenhower"} {
			record := core.NewRecord(flags)
			record.Set("key", key)
			record.Set("enabled", false)
			if err := app.Save(record); err != nil {
				return err
			}
		}

		return nil
	}, func(app core.App) error {
		userFlags, err := app.FindCollectionByNameOrId("user_feature_flags")
		if err != nil {
			return err
		}
		if err := app.Delete(userFlags); err != nil {
			return err
		}

		flags, err := app.FindCollectionByNameOrId("feature_flags")
		if err != nil {
			return err
		}
		return app.Delete(flags)
	})
}
