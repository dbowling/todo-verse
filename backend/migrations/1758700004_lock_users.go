package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// Locks down the built-in `users` auth collection per ROADMAP.md's "Signups"
// decision: only the owner (a superuser, via the Admin UI or CLI) creates
// accounts. Keeps email+password auth; disables OAuth2 and OTP.
func init() {
	m.Register(func(app core.App) error {
		users, err := app.FindCollectionByNameOrId("users")
		if err != nil {
			return err
		}

		selfRule := "id = @request.auth.id"

		users.ListRule = &selfRule
		users.ViewRule = &selfRule
		users.UpdateRule = &selfRule
		// Superuser-only: no public signup, no self-service deletion.
		users.CreateRule = nil
		users.DeleteRule = nil

		users.PasswordAuth.Enabled = true
		users.OAuth2.Enabled = false
		users.OTP.Enabled = false
		users.MFA.Enabled = false

		return app.Save(users)
	}, func(app core.App) error {
		users, err := app.FindCollectionByNameOrId("users")
		if err != nil {
			return err
		}

		selfRule := "id = @request.auth.id"
		openRule := ""

		users.ListRule = &selfRule
		users.ViewRule = &selfRule
		users.UpdateRule = &selfRule
		users.CreateRule = &openRule
		users.DeleteRule = &selfRule

		return app.Save(users)
	})
}
