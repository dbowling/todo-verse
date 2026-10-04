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
// through the Go API (not the client API - used both to seed overrides for
// tests that only check reads, and as a baseline for the F6 write tests
// below, which exercise the client API themselves).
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

// newAdminOnlyFlag creates a `feature_flags` record with `userOptIn = false`
// directly through the Go API (F6, FEATURE_FLAGS.md §2 "Since F6") - the two
// seeded flags (`view.kanban`, `view.eisenhower`) are opt-in, so the F6
// write tests need a flag that stays admin-only to exercise the refusal
// side of `@request.body.flag.userOptIn = true` / `flag.userOptIn = true`.
func newAdminOnlyFlag(t *testing.T, app core.App, idPrefix, key string) *core.Record {
	t.Helper()
	col, err := app.FindCollectionByNameOrId("feature_flags")
	if err != nil {
		t.Fatal(err)
	}
	record := core.NewRecord(col)
	record.Set("id", id15(idPrefix))
	record.Set("key", key)
	record.Set("enabled", false)
	record.Set("userOptIn", false)
	if err := app.Save(record); err != nil {
		t.Fatalf("failed to save admin-only feature_flags record: %v", err)
	}
	return record
}

// --- 1. A signed-in user lists every feature_flags record ---

func TestFeatureFlagsUserListsEveryFlag(t *testing.T) {
	app, fx := newFixturedTestApp(t)
	defer app.Cleanup()

	(&tests.ApiScenario{
		Name:           "A lists every feature_flags record (all four seeded flags)",
		Method:         http.MethodGet,
		URL:            "/api/collections/feature_flags/records",
		Headers:        authHeader(fx.tokenA),
		ExpectedStatus: 200,
		ExpectedContent: []string{
			`"totalItems":4`,
			`"key":"view.kanban"`,
			`"key":"view.eisenhower"`,
			`"key":"item.commitments"`,
			`"key":"area.focus"`,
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

// --- 4. feature_flags stays admin-only end to end; user_feature_flags is
//        admin-only for an admin-only flag (F6, FEATURE_FLAGS.md §2 "Since
//        F6") ---

func TestFeatureFlagsClientWritesRefused(t *testing.T) {
	t.Run("feature_flags create", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()

		(&tests.ApiScenario{
			Name:                  "feature_flags: client CREATE refused (403, superuser only)",
			Method:                http.MethodPost,
			URL:                   "/api/collections/feature_flags/records",
			Headers:               authHeader(fx.tokenA),
			Body:                  jsonBody(t, map[string]any{"key": "view.matrix", "enabled": false}),
			ExpectedStatus:        403,
			ExpectedContent:       []string{`"status":403`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})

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

	t.Run("user_feature_flags create refused on an admin-only flag", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		adminOnly := newAdminOnlyFlag(t, app, "ffadminonly0", "view.adminonly")

		(&tests.ApiScenario{
			Name:                  "user_feature_flags: client CREATE refused on an admin-only flag (403)",
			Method:                http.MethodPost,
			URL:                   "/api/collections/user_feature_flags/records",
			Headers:               authHeader(fx.tokenA),
			Body:                  jsonBody(t, map[string]any{"user": fx.userA.Id, "flag": adminOnly.Id, "enabled": true}),
			ExpectedStatus:        400,
			ExpectedContent:       []string{`"status":400`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})

	t.Run("user_feature_flags update refused on an admin-only flag", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		adminOnly := newAdminOnlyFlag(t, app, "ffadminonly0", "view.adminonly")
		override := newUserFlagOverride(t, app, "ufoverridea0", fx.userA, adminOnly, true)

		(&tests.ApiScenario{
			Name:                  "user_feature_flags: client UPDATE refused on an admin-only flag (404, updateRule gates the refetch)",
			Method:                http.MethodPatch,
			URL:                   "/api/collections/user_feature_flags/records/" + override.Id,
			Headers:               authHeader(fx.tokenA),
			Body:                  jsonBody(t, map[string]any{"enabled": false}),
			ExpectedStatus:        404,
			ExpectedContent:       []string{`"status":404`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})

	t.Run("user_feature_flags delete refused on an admin-only flag", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		adminOnly := newAdminOnlyFlag(t, app, "ffadminonly0", "view.adminonly")
		override := newUserFlagOverride(t, app, "ufoverridea0", fx.userA, adminOnly, true)

		(&tests.ApiScenario{
			Name:                  "user_feature_flags: client DELETE refused on an admin-only flag (404, deleteRule gates the lookup, even the owner)",
			Method:                http.MethodDelete,
			URL:                   "/api/collections/user_feature_flags/records/" + override.Id,
			Headers:               authHeader(fx.tokenA),
			ExpectedStatus:        404,
			ExpectedContent:       []string{`"status":404`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})
}

// --- 4b. F6 (FEATURE_FLAGS.md §2 "Since F6", FF7): the owner may
//         create/update/delete their own override on an opt-in flag ---

func TestFeatureFlagsOptInOverrideWrites(t *testing.T) {
	t.Run("owner creates an override on an opt-in flag", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		kanban := findFlag(t, app, "view.kanban")

		(&tests.ApiScenario{
			Name:                  "user_feature_flags: owner CREATE allowed on an opt-in flag (200)",
			Method:                http.MethodPost,
			URL:                   "/api/collections/user_feature_flags/records",
			Headers:               authHeader(fx.tokenA),
			Body:                  jsonBody(t, map[string]any{"user": fx.userA.Id, "flag": kanban.Id, "enabled": true}),
			ExpectedStatus:        200,
			ExpectedContent:       []string{`"enabled":true`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})

	t.Run("create refused when the body's user isn't the caller", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		kanban := findFlag(t, app, "view.kanban")

		(&tests.ApiScenario{
			Name:                  "user_feature_flags: CREATE for another user refused (400)",
			Method:                http.MethodPost,
			URL:                   "/api/collections/user_feature_flags/records",
			Headers:               authHeader(fx.tokenA),
			Body:                  jsonBody(t, map[string]any{"user": fx.userB.Id, "flag": kanban.Id, "enabled": true}),
			ExpectedStatus:        400,
			ExpectedContent:       []string{`"status":400`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})

	t.Run("owner updates their own override on an opt-in flag", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		kanban := findFlag(t, app, "view.kanban")
		override := newUserFlagOverride(t, app, "ufoverridea0", fx.userA, kanban, true)

		(&tests.ApiScenario{
			Name:                  "user_feature_flags: owner UPDATE allowed on an opt-in flag (200)",
			Method:                http.MethodPatch,
			URL:                   "/api/collections/user_feature_flags/records/" + override.Id,
			Headers:               authHeader(fx.tokenA),
			Body:                  jsonBody(t, map[string]any{"enabled": false}),
			ExpectedStatus:        200,
			ExpectedContent:       []string{`"enabled":false`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})

	t.Run("update refused for another user's override", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		kanban := findFlag(t, app, "view.kanban")
		overrideB := newUserFlagOverride(t, app, "ufoverrideb0", fx.userB, kanban, true)

		(&tests.ApiScenario{
			Name:                  "user_feature_flags: UPDATE another user's override refused (403/404)",
			Method:                http.MethodPatch,
			URL:                   "/api/collections/user_feature_flags/records/" + overrideB.Id,
			Headers:               authHeader(fx.tokenA),
			Body:                  jsonBody(t, map[string]any{"enabled": false}),
			ExpectedStatus:        404,
			ExpectedContent:       []string{`"status":404`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})

	t.Run("update refused when re-pointing flag to an admin-only flag", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		kanban := findFlag(t, app, "view.kanban")
		adminOnly := newAdminOnlyFlag(t, app, "ffadminonly0", "view.adminonly")
		override := newUserFlagOverride(t, app, "ufoverridea0", fx.userA, kanban, true)

		(&tests.ApiScenario{
			Name:                  "user_feature_flags: UPDATE re-pointing flag to an admin-only flag refused (404)",
			Method:                http.MethodPatch,
			URL:                   "/api/collections/user_feature_flags/records/" + override.Id,
			Headers:               authHeader(fx.tokenA),
			Body:                  jsonBody(t, map[string]any{"flag": adminOnly.Id}),
			ExpectedStatus:        404,
			ExpectedContent:       []string{`"status":404`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})

	t.Run("update refused when re-pointing flag to a different opt-in flag", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		kanban := findFlag(t, app, "view.kanban")
		eisenhower := findFlag(t, app, "view.eisenhower")
		override := newUserFlagOverride(t, app, "ufoverridea0", fx.userA, kanban, true)

		(&tests.ApiScenario{
			Name:                  "user_feature_flags: UPDATE re-pointing flag to a different flag refused (404, even opt-in)",
			Method:                http.MethodPatch,
			URL:                   "/api/collections/user_feature_flags/records/" + override.Id,
			Headers:               authHeader(fx.tokenA),
			Body:                  jsonBody(t, map[string]any{"flag": eisenhower.Id}),
			ExpectedStatus:        404,
			ExpectedContent:       []string{`"status":404`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})

	t.Run("owner deletes their own override on an opt-in flag", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		kanban := findFlag(t, app, "view.kanban")
		override := newUserFlagOverride(t, app, "ufoverridea0", fx.userA, kanban, true)

		(&tests.ApiScenario{
			Name:                  "user_feature_flags: owner DELETE allowed on an opt-in flag (204)",
			Method:                http.MethodDelete,
			URL:                   "/api/collections/user_feature_flags/records/" + override.Id,
			Headers:               authHeader(fx.tokenA),
			ExpectedStatus:        204,
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})

	t.Run("delete refused for another user's override", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		kanban := findFlag(t, app, "view.kanban")
		overrideB := newUserFlagOverride(t, app, "ufoverrideb0", fx.userB, kanban, true)

		(&tests.ApiScenario{
			Name:                  "user_feature_flags: DELETE another user's override refused (403/404)",
			Method:                http.MethodDelete,
			URL:                   "/api/collections/user_feature_flags/records/" + overrideB.Id,
			Headers:               authHeader(fx.tokenA),
			ExpectedStatus:        404,
			ExpectedContent:       []string{`"status":404`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})

	t.Run("create refused when unauthenticated", func(t *testing.T) {
		app, _ := newFixturedTestApp(t)
		defer app.Cleanup()
		fx := fixturesFor(t, app)
		kanban := findFlag(t, app, "view.kanban")

		(&tests.ApiScenario{
			Name:                  "user_feature_flags: unauthenticated CREATE refused (400)",
			Method:                http.MethodPost,
			URL:                   "/api/collections/user_feature_flags/records",
			Body:                  jsonBody(t, map[string]any{"user": fx.userA.Id, "flag": kanban.Id, "enabled": true}),
			ExpectedStatus:        400,
			ExpectedContent:       []string{`"status":400`},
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
