package main

// Rule tests for roadmap P2 (PREFERENCES.md §4): the server creates one `user_settings` record per user with
// id = the user's id (PE1); a user lists, views and updates only their own; clients can never create or delete
// it (PE1, PE6); an invalid select value is refused. Each scenario gets its own fresh TestApp (backend/CLAUDE.md).

import (
	"net/http"
	"testing"

	"github.com/pocketbase/dbx"
	"github.com/pocketbase/pocketbase/tests"

	"toverse/backend/migrations"
)

func TestUserSettingsCreatedWithUser(t *testing.T) {
	app := newMigratedTestApp(t)
	defer app.Cleanup()

	user := newUser(t, app, "usera", "a@example.com")

	// (The harness's template database ships a few users of its own, which the migration backfilled; look at
	// this user's records only.)
	records, err := app.FindAllRecords("user_settings", dbx.HashExp{"user": user.Id})
	if err != nil {
		t.Fatal(err)
	}
	if len(records) != 1 {
		t.Fatalf("expected exactly 1 user_settings record for the user, got %d", len(records))
	}
	r := records[0]
	if r.Id != user.Id {
		t.Errorf("user_settings id = %q, want the user's id %q", r.Id, user.Id)
	}
	if r.GetString("user") != user.Id {
		t.Errorf("user_settings.user = %q, want %q", r.GetString("user"), user.Id)
	}
	if r.GetString("weekStartsOn") != "" || r.GetString("urgencyWindow") != "" {
		t.Errorf("expected empty preferences, got weekStartsOn=%q urgencyWindow=%q",
			r.GetString("weekStartsOn"), r.GetString("urgencyWindow"))
	}
}

func TestUserSettingsListOnlyOwn(t *testing.T) {
	app, fx := newFixturedTestApp(t)
	defer app.Cleanup()

	(&tests.ApiScenario{
		Name:               "A lists user_settings: only A's record",
		Method:             http.MethodGet,
		URL:                "/api/collections/user_settings/records",
		Headers:            authHeader(fx.tokenA),
		ExpectedStatus:     200,
		ExpectedContent:    []string{`"totalItems":1`, `"id":"` + fx.userA.Id + `"`},
		NotExpectedContent: []string{fx.userB.Id},
		TestAppFactory:     func(t testing.TB) *tests.TestApp { return app },

		DisableTestAppCleanup: true,
	}).Test(t)
}

func TestUserSettingsViewOwnAndOthers(t *testing.T) {
	t.Run("own", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		(&tests.ApiScenario{
			Name:                  "A views own",
			Method:                http.MethodGet,
			URL:                   "/api/collections/user_settings/records/" + fx.userA.Id,
			Headers:               authHeader(fx.tokenA),
			ExpectedStatus:        200,
			ExpectedContent:       []string{`"id":"` + fx.userA.Id + `"`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})
	t.Run("other is 404", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		(&tests.ApiScenario{
			Name:                  "A views B's",
			Method:                http.MethodGet,
			URL:                   "/api/collections/user_settings/records/" + fx.userB.Id,
			Headers:               authHeader(fx.tokenA),
			ExpectedStatus:        404,
			ExpectedContent:       []string{`"status":404`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})
}

func TestUserSettingsUpdate(t *testing.T) {
	patch := func(t *testing.T, name, target string, tokenOf func(*fixtures) string, body map[string]any, status int, content ...string) {
		t.Run(name, func(t *testing.T) {
			app, fx := newFixturedTestApp(t)
			defer app.Cleanup()
			id := fx.userA.Id
			if target == "B" {
				id = fx.userB.Id
			}
			if len(content) == 0 {
				content = []string{expectMarker(status)}
			}
			(&tests.ApiScenario{
				Name:                  name,
				Method:                http.MethodPatch,
				URL:                   "/api/collections/user_settings/records/" + id,
				Body:                  jsonBody(t, body),
				Headers:               authHeader(tokenOf(fx)),
				ExpectedStatus:        status,
				ExpectedContent:       content,
				TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
				DisableTestAppCleanup: true,
			}).Test(t)
		})
	}
	tokenA := func(fx *fixtures) string { return fx.tokenA }

	patch(t, "A updates own preferences", "A", tokenA,
		map[string]any{"weekStartsOn": "sunday", "urgencyWindow": "7days"}, 200,
		`"weekStartsOn":"sunday"`, `"urgencyWindow":"7days"`)
	patch(t, "A clears a preference", "A", tokenA, map[string]any{"weekStartsOn": ""}, 200)
	patch(t, "A updating B's is 404", "B", tokenA, map[string]any{"weekStartsOn": "friday"}, 404)
	patch(t, "re-pointing user at B is refused", "A", tokenA, map[string]any{"user": "userb0000000000"}, 404)
	patch(t, "invalid weekStartsOn is 400", "A", tokenA, map[string]any{"weekStartsOn": "someday"}, 400)
	patch(t, "invalid urgencyWindow is 400", "A", tokenA, map[string]any{"urgencyWindow": "4days"}, 400)
}

func TestUserSettingsRepointToSelfAllowed(t *testing.T) {
	app, fx := newFixturedTestApp(t)
	defer app.Cleanup()
	(&tests.ApiScenario{
		Name:                  "sending user = self is allowed",
		Method:                http.MethodPatch,
		URL:                   "/api/collections/user_settings/records/" + fx.userA.Id,
		Body:                  jsonBody(t, map[string]any{"user": fx.userA.Id, "urgencyWindow": "2days"}),
		Headers:               authHeader(fx.tokenA),
		ExpectedStatus:        200,
		ExpectedContent:       []string{`"urgencyWindow":"2days"`},
		TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
		DisableTestAppCleanup: true,
	}).Test(t)
}

func TestUserSettingsRepointToOtherRefused(t *testing.T) {
	// Re-pointing at B's real id (B has a record, so a unique-index clash would also refuse it; the rule
	// must refuse first with 404).
	app, fx := newFixturedTestApp(t)
	defer app.Cleanup()
	(&tests.ApiScenario{
		Name:                  "A re-points own record at B",
		Method:                http.MethodPatch,
		URL:                   "/api/collections/user_settings/records/" + fx.userA.Id,
		Body:                  jsonBody(t, map[string]any{"user": fx.userB.Id}),
		Headers:               authHeader(fx.tokenA),
		ExpectedStatus:        404,
		ExpectedContent:       []string{`"status":404`},
		TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
		DisableTestAppCleanup: true,
	}).Test(t)
}

func TestUserSettingsClientCreateAndDeleteRefused(t *testing.T) {
	t.Run("create for oneself", func(t *testing.T) {
		app := newMigratedTestApp(t)
		defer app.Cleanup()
		user := newUser(t, app, "usera", "a@example.com")
		// Remove the hook-created record (Go API bypasses rules) so a create would otherwise succeed.
		rec, err := app.FindRecordById("user_settings", user.Id)
		if err != nil {
			t.Fatal(err)
		}
		if err := app.Delete(rec); err != nil {
			t.Fatal(err)
		}
		(&tests.ApiScenario{
			Name:                  "A creates own settings",
			Method:                http.MethodPost,
			URL:                   "/api/collections/user_settings/records",
			Body:                  jsonBody(t, map[string]any{"user": user.Id}),
			Headers:               authHeader(mustAuthToken(t, user)),
			ExpectedStatus:        403,
			ExpectedContent:       []string{`"status":403`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})
	t.Run("delete own", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		(&tests.ApiScenario{
			Name:                  "A deletes own settings",
			Method:                http.MethodDelete,
			URL:                   "/api/collections/user_settings/records/" + fx.userA.Id,
			Headers:               authHeader(fx.tokenA),
			ExpectedStatus:        403,
			ExpectedContent:       []string{`"status":403`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})
}

func TestUserSettingsUnauthenticatedListEmpty(t *testing.T) {
	app, _ := newFixturedTestApp(t)
	defer app.Cleanup()
	(&tests.ApiScenario{
		Name:                  "anonymous list is refused",
		Method:                http.MethodGet,
		URL:                   "/api/collections/user_settings/records",
		ExpectedStatus:        200,
		ExpectedContent:       []string{`"totalItems":0`},
		TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
		DisableTestAppCleanup: true,
	}).Test(t)
}

// The migration's backfill creates a record for users that existed before it, and is idempotent.
func TestUserSettingsBackfill(t *testing.T) {
	app := newMigratedTestApp(t)
	defer app.Cleanup()

	a := newUser(t, app, "usera", "a@example.com")
	b := newUser(t, app, "userb", "b@example.com")

	// Simulate users created before the migration: remove A's record, keep B's with a preference set.
	recA, err := app.FindRecordById("user_settings", a.Id)
	if err != nil {
		t.Fatal(err)
	}
	if err := app.Delete(recA); err != nil {
		t.Fatal(err)
	}
	recB, err := app.FindRecordById("user_settings", b.Id)
	if err != nil {
		t.Fatal(err)
	}
	recB.Set("weekStartsOn", "friday")
	if err := app.Save(recB); err != nil {
		t.Fatal(err)
	}

	for i := 0; i < 2; i++ { // second run proves idempotence
		if err := migrations.BackfillUserSettings(app); err != nil {
			t.Fatalf("backfill run %d: %v", i+1, err)
		}
	}

	// Every user (the harness's own included) ends up with exactly one record.
	users, err := app.FindAllRecords("users")
	if err != nil {
		t.Fatal(err)
	}
	records, err := app.FindAllRecords("user_settings")
	if err != nil {
		t.Fatal(err)
	}
	if len(records) != len(users) {
		t.Fatalf("expected %d user_settings records (one per user), got %d", len(users), len(records))
	}
	gotA, err := app.FindRecordById("user_settings", a.Id)
	if err != nil {
		t.Fatalf("A's record was not backfilled: %v", err)
	}
	if gotA.GetString("user") != a.Id || gotA.GetString("weekStartsOn") != "" {
		t.Errorf("backfilled record should point at A with empty preferences, got %v", gotA.PublicExport())
	}
	gotB, _ := app.FindRecordById("user_settings", b.Id)
	if gotB.GetString("weekStartsOn") != "friday" {
		t.Error("backfill must not touch an existing record")
	}
}
