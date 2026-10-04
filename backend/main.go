// Command backend runs the Toverse PocketBase server.
//
// Schema lives in Go migrations under ./migrations (imported below for their
// init() side effects). Automigrate is enabled only under `go run` (dev), so
// editing the schema via the Admin UI in development regenerates a migration
// file automatically; production binaries never write migration files, they
// only apply the ones already committed.
package main

import (
	"log"

	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/plugins/migratecmd"
	"github.com/pocketbase/pocketbase/tools/osutils"

	"toverse/backend/hooks"
	_ "toverse/backend/migrations"
)

func main() {
	app := pocketbase.New()

	migratecmd.MustRegister(app, app.RootCmd, migratecmd.Config{
		Automigrate: osutils.IsProbablyGoRun(),
	})

	// Dev-only: `seed` upserts a user with a known password from a fixtures
	// file. Registering it only under `go run` keeps that command out of
	// production binaries, matching the Automigrate gate above.
	if osutils.IsProbablyGoRun() {
		registerSeedCommand(app)
	}

	hooks.Register(app)

	if err := app.Start(); err != nil {
		log.Fatal(err)
	}
}
