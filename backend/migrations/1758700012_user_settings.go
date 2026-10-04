package migrations

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// Creates `user_settings` (roadmap P2, PREFERENCES.md §4): one record per user holding their synced
// preferences, readable and updatable only by that user.
//
// Every preference is an OPTIONAL select, and empty means "use the default" ON PURPOSE (PE2): the defaults live
// in the client (`src/models/preferences.ts`), and the client maps `""` <-> `null`. Never make these required
// or give them a default.
//
// Clients never create or delete the record (PE1, PE6): createRule/deleteRule are null. The server creates it
// with `id` = the user's id (see backend/hooks), and this migration backfills one for every existing user.
func init() {
	m.Register(func(app core.App) error {
		users, err := app.FindCollectionByNameOrId("users")
		if err != nil {
			return err
		}

		settings := core.NewBaseCollection("user_settings")
		settings.Fields.Add(
			&core.RelationField{
				Name:          "user",
				Required:      true,
				CollectionId:  users.Id,
				MaxSelect:     1,
				CascadeDelete: true,
			},
			&core.SelectField{
				Name:      "weekStartsOn",
				Required:  false,
				MaxSelect: 1,
				Values:    []string{"sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"},
			},
			&core.SelectField{
				Name:      "urgencyWindow",
				Required:  false,
				MaxSelect: 1,
				Values:    []string{"today", "2days", "3days", "7days"},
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
		settings.Indexes = []string{
			fmt.Sprintf("CREATE UNIQUE INDEX `idx_user_settings_user` ON `%s` (`user`)", settings.Name),
		}

		listRule := "@request.auth.id != \"\" && user = @request.auth.id"
		viewRule := listRule
		updateRule := "user = @request.auth.id && (@request.body.user:isset = false || @request.body.user = @request.auth.id)"
		settings.ListRule = &listRule
		settings.ViewRule = &viewRule
		settings.UpdateRule = &updateRule
		settings.CreateRule = nil
		settings.DeleteRule = nil

		if err := app.Save(settings); err != nil {
			return err
		}

		return BackfillUserSettings(app)
	}, func(app core.App) error {
		settings, err := app.FindCollectionByNameOrId("user_settings")
		if err != nil {
			return nil
		}
		return app.Delete(settings)
	})
}

// BackfillUserSettings creates an empty `user_settings` record (id = the user's id) for every user that
// doesn't have one. Idempotent. Used by this migration; exported so the tests can exercise it directly.
func BackfillUserSettings(app core.App) error {
	settings, err := app.FindCollectionByNameOrId("user_settings")
	if err != nil {
		return err
	}
	users, err := app.FindAllRecords("users")
	if err != nil {
		return err
	}
	for _, user := range users {
		existing, err := app.FindFirstRecordByFilter(settings, "user = {:user}", map[string]any{"user": user.Id})
		if err == nil && existing != nil {
			continue
		}
		record := core.NewRecord(settings)
		record.Set("id", user.Id)
		record.Set("user", user.Id)
		if err := app.Save(record); err != nil {
			return fmt.Errorf("backfill user_settings for %s: %w", user.Id, err)
		}
	}
	return nil
}
