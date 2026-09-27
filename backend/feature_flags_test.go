package main

// Rule tests for roadmap F1 (FEATURE_FLAGS.md §2): a signed-in user can list
// every `feature_flags` record and only their own `user_feature_flags`
// overrides; another user's overrides are invisible; every client create,
// update and delete is refused on both collections (FF1, superuser-only via
// the Admin UI); unauthenticated list is refused.
//
// Each test builds its own isolated tests.TestApp (via newMigratedTestApp,
// shared with migrations_test.go), which already has `view.kanban` and
// `view.eisenhower` seeded by the F1 migration.

import (
	"net/http"
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
)

// findFlag looks up a seeded feature_flags record by key.
func findFlag(t *testing.T, app core.App, key string) *core.Record {
	t.Helper()
	record, err := app.FindFirstRecordByFilter("feature_flags", "key = {:key}", map[string]any{"key": key})
	if err != nil {
		t.Fatalf("failed to find seeded feature flag %q: %v", key, err)
	}
	return record
}

// newUserFlagOverride creates a `user_feature_flags` override directly
// through the Go API (not the client API - these rows can only be written by
// a superuser in production, and the point of these tests is that the client
// API refuses to write them at all).
func newUserFlagOverride(t *testing.T, app core.App, idPrefix string, user, flag *core.Record, enabled bool) *core.Record {
	t.Helper()
	col, err := app.FindCollectionByNameOrId("user_feature_flags")
	if err != nil {
		t.Fatal(err)
	}
	record := core.NewRecord(col)
	record.Set("id", id15(idPrefix))
	record.Set("user", user.Id)
	record.Set("flag", flag.Id)
	record.Set("enabled", enabled)
	if err := app.Save(record); err != nil {
		t.Fatalf("failed to save user_feature_flags override: %v", err)
	}
	return record
}

// --- 1. A signed-in user lists every feature_flags record ---

func TestFeatureFlagsUserListsEveryFlag(t *testing.T) {
	app, fx := newFixturedTestApp(t)
	defer app.Cleanup()

	(&tests.ApiScenario{
		Name:           "A lists every feature_flags record (both seeded flags)",
		Method:         http.MethodGet,
		URL:            "/api/collections/feature_flags/records",
		Headers:        authHeader(fx.tokenA),
		ExpectedStatus: 200,
		ExpectedContent: []string{
			`"totalItems":2`,
			`"key":"view.kanban"`,
			`"key":"view.eisenhower"`,
		},
		TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
		DisableTestAppCleanup: true,
	}).Test(t)
}

// --- 2. A user lists only their own user_feature_flags overrides ---

func TestFeatureFlagsUserListsOnlyOwnOverrides(t *testing.T) {
	app, fx := newFixturedTestApp(t)
	defer app.Cleanup()

	kanban := findFlag(t, app, "view.kanban")
	eisenhower := findFlag(t, app, "view.eisenhower")
	overrideA := newUserFlagOverride(t, app, "ufoverridea0", fx.userA, kanban, true)
	newUserFlagOverride(t, app, "ufoverrideb0", fx.userB, eisenhower, true)

	(&tests.ApiScenario{
		Name:           "A lists user_feature_flags: sees only A's override",
		Method:         http.MethodGet,
		URL:            "/api/collections/user_feature_flags/records",
		Headers:        authHeader(fx.tokenA),
		ExpectedStatus: 200,
		ExpectedContent: []string{
			`"totalItems":1`,
			`"id":"` + overrideA.Id + `"`,
		},
		NotExpectedContent: []string{
			`"key":"view.eisenhower"`, // wouldn't appear anyway, but guards against a rule regression
		},
		TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
		DisableTestAppCleanup: true,
	}).Test(t)
}

// --- 3. Another user's overrides are invisible (list and view) ---

func TestFeatureFlagsOtherUsersOverridesInvisible(t *testing.T) {
	t.Run("list", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()

		kanban := findFlag(t, app, "view.kanban")
		newUserFlagOverride(t, app, "ufoverrideb0", fx.userB, kanban, true)

		(&tests.ApiScenario{
			Name:           "A lists user_feature_flags: B's override is absent",
			Method:         http.MethodGet,
			URL:            "/api/collections/user_feature_flags/records",
			Headers:        authHeader(fx.tokenA),
			ExpectedStatus: 200,
			ExpectedContent: []string{
				`"totalItems":0`,
			},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})

	t.Run("view", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()

		kanban := findFlag(t, app, "view.kanban")
		overrideB := newUserFlagOverride(t, app, "ufoverrideb0", fx.userB, kanban, true)

		(&tests.ApiScenario{
			Name:           "A views B's override directly by id: refused",
			Method:         http.MethodGet,
			URL:            "/api/collections/user_feature_flags/records/" + overrideB.Id,
			Headers:        authHeader(fx.tokenA),
			ExpectedStatus: 404,
			ExpectedContent: []string{
				`"status":404`,
			},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})
}

// --- 4. Every client create/update/delete is refused on both collections ---

func TestFeatureFlagsClientWritesRefused(t *testing.T) {
	for _, tc := range []struct {
		collection string
		body       map[string]any
	}{
		{"feature_flags", map[string]any{"key": "view.matrix", "enabled": false}},
		{"user_feature_flags", nil}, // filled per-test below (needs a real flag id)
	} {
		t.Run(tc.collection+" create", func(t *testing.T) {
			app, fx := newFixturedTestApp(t)
			defer app.Cleanup()

			body := tc.body
			if tc.collection == "user_feature_flags" {
				kanban := findFlag(t, app, "view.kanban")
				body = map[string]any{"user": fx.userA.Id, "flag": kanban.Id, "enabled": true}
			}

			(&tests.ApiScenario{
				Name:                  tc.collection + ": client CREATE refused (403, superuser only)",
				Method:                http.MethodPost,
				URL:                   "/api/collections/" + tc.collection + "/records",
				Headers:               authHeader(fx.tokenA),
				Body:                  jsonBody(t, body),
				ExpectedStatus:        403,
				ExpectedContent:       []string{`"status":403`},
				TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
				DisableTestAppCleanup: true,
			}).Test(t)
		})
	}

	t.Run("feature_flags update", func(t *testing.T) {
		app, _ := newFixturedTestApp(t)
		defer app.Cleanup()
		fx := fixturesFor(t, app)
		kanban := findFlag(t, app, "view.kanban")

		(&tests.ApiScenario{
			Name:                  "feature_flags: client UPDATE refused (403, superuser only)",
			Method:                http.MethodPatch,
			URL:                   "/api/collections/feature_flags/records/" + kanban.Id,
			Headers:               authHeader(fx.tokenA),
			Body:                  jsonBody(t, map[string]any{"enabled": true}),
			ExpectedStatus:        403,
			ExpectedContent:       []string{`"status":403`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})

	t.Run("feature_flags delete", func(t *testing.T) {
		app, _ := newFixturedTestApp(t)
		defer app.Cleanup()
		fx := fixturesFor(t, app)
		kanban := findFlag(t, app, "view.kanban")

		(&tests.ApiScenario{
			Name:                  "feature_flags: client DELETE refused (403, superuser only)",
			Method:                http.MethodDelete,
			URL:                   "/api/collections/feature_flags/records/" + kanban.Id,
			Headers:               authHeader(fx.tokenA),
			ExpectedStatus:        403,
			ExpectedContent:       []string{`"status":403`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})

	t.Run("user_feature_flags update", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		kanban := findFlag(t, app, "view.kanban")
		override := newUserFlagOverride(t, app, "ufoverridea0", fx.userA, kanban, true)

		(&tests.ApiScenario{
			Name:                  "user_feature_flags: client UPDATE refused (403, superuser only)",
			Method:                http.MethodPatch,
			URL:                   "/api/collections/user_feature_flags/records/" + override.Id,
			Headers:               authHeader(fx.tokenA),
			Body:                  jsonBody(t, map[string]any{"enabled": false}),
			ExpectedStatus:        403,
			ExpectedContent:       []string{`"status":403`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})

	t.Run("user_feature_flags delete", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		kanban := findFlag(t, app, "view.kanban")
		override := newUserFlagOverride(t, app, "ufoverridea0", fx.userA, kanban, true)

		(&tests.ApiScenario{
			Name:                  "user_feature_flags: client DELETE refused (403, superuser only, even the owner)",
			Method:                http.MethodDelete,
			URL:                   "/api/collections/user_feature_flags/records/" + override.Id,
			Headers:               authHeader(fx.tokenA),
			ExpectedStatus:        403,
			ExpectedContent:       []string{`"status":403`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})
}

// fixturesFor re-derives the fixtures users/tokens already present in an app
// built by newFixturedTestApp, for the handful of table-driven subtests above
// that only need userA/tokenA and would otherwise have to duplicate
// newFixturedTestApp's user creation.
func fixturesFor(t *testing.T, app core.App) *fixtures {
	t.Helper()
	userA, err := app.FindFirstRecordByFilter("users", "email = {:email}", map[string]any{"email": "a@example.com"})
	if err != nil {
		t.Fatalf("failed to find fixture user A: %v", err)
	}
	return &fixtures{userA: userA, tokenA: mustAuthToken(t, userA)}
}

// --- 5. Unauthenticated list is refused on both collections ---
//
// The list rule (`@request.auth.id != ""`, plus `user = @request.auth.id` on
// user_feature_flags) is a filter, not a hard gate: for an anonymous caller
// it evaluates false for every record, so PocketBase returns 200 with an
// empty page rather than 403 - same behavior as the existing per-user
// collections (see TestAPIRulesUnauthenticated in api_rules_test.go). Either
// way, no flag data reaches an unauthenticated client.

func TestFeatureFlagsUnauthenticatedListRefused(t *testing.T) {
	for _, collection := range []string{"feature_flags", "user_feature_flags"} {
		t.Run(collection, func(t *testing.T) {
			app := newMigratedTestApp(t)
			defer app.Cleanup()

			(&tests.ApiScenario{
				Name:                  collection + ": unauthenticated list returns no flags",
				Method:                http.MethodGet,
				URL:                   "/api/collections/" + collection + "/records",
				ExpectedStatus:        200,
				ExpectedContent:       []string{`"totalItems":0`},
				TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
				DisableTestAppCleanup: true,
			}).Test(t)
		})
	}
}
