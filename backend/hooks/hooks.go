// Package hooks holds the server-side event hooks that keep derived records in step with the data they derive
// from. Register is called by main.go and by the tests.
package hooks

import (
	"github.com/pocketbase/pocketbase/core"
)

// Register binds the Toverse hooks to app.
//
// Roadmap P2 (PREFERENCES.md PE1): after a `users` record is created, create its `user_settings` record with
// `id` = the user's id and every preference empty. Clients can never create it (createRule is null), so two
// devices can never create two records.
func Register(app core.App) {
	app.OnRecordAfterCreateSuccess("users").BindFunc(func(e *core.RecordEvent) error {
		if err := e.Next(); err != nil {
			return err
		}
		return EnsureUserSettings(e.App, e.Record)
	})
}

// EnsureUserSettings creates the user's empty `user_settings` record unless one exists.
func EnsureUserSettings(app core.App, user *core.Record) error {
	settings, err := app.FindCollectionByNameOrId("user_settings")
	if err != nil {
		return err
	}
	if existing, err := app.FindRecordById(settings, user.Id); err == nil && existing != nil {
		return nil
	}
	record := core.NewRecord(settings)
	record.Set("id", user.Id)
	record.Set("user", user.Id)
	return app.Save(record)
}
