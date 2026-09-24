package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// App-wide settings: app name, batch API, and the built-in rate limiter.
// Deliberately does not touch SMTP (ROADMAP.md: "No OAuth2 or SMTP needed for now").
func init() {
	m.Register(func(app core.App) error {
		settings := app.Settings()

		settings.Meta.AppName = "Toverse"

		// Batch API: required by the sync adapter (DATA_MODEL §6, Outbound) to
		// send a whole `onLocalChange` diff as one atomic request.
		settings.Batch.Enabled = true
		settings.Batch.MaxRequests = 200
		settings.Batch.Timeout = 10          // seconds to wait before cancelling the batch transaction
		settings.Batch.MaxBodySize = 8 << 20 // 8MB

		// Built-in rate limiter, stricter on auth endpoints than general API
		// traffic (pocketbase-best-practices: deploy-rate-limiting).
		settings.RateLimits.Enabled = true
		settings.RateLimits.Rules = []core.RateLimitRule{
			{Label: "*:auth", MaxRequests: 10, Duration: 60},     // login/refresh attempts
			{Label: "*:create", MaxRequests: 60, Duration: 60},   // record creation
			{Label: "/api/batch", MaxRequests: 30, Duration: 60}, // sync batches
			{Label: "/api/", MaxRequests: 300, Duration: 60},     // everything else
		}

		return app.Save(settings)
	}, func(app core.App) error {
		settings := app.Settings()

		settings.Meta.AppName = "Acme"

		settings.Batch.Enabled = false
		settings.Batch.MaxRequests = 50
		settings.Batch.Timeout = 3
		settings.Batch.MaxBodySize = 0

		settings.RateLimits.Enabled = false

		return app.Save(settings)
	})
}
