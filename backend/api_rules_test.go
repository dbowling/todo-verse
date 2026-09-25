package main

// API-rule scenario tests (roadmap B3): cross-user isolation, relation-ownership
// hardening, cascade delete and batch-as-transaction semantics for the
// user-owned collections (tags, projects, tasks) and the locked-down users
// collection. See DATA_MODEL.md §5.2 for the rules under test and
// backend/CLAUDE.md for how to run a single test.
//
// Every test builds its own isolated tests.TestApp (via newMigratedTestApp,
// shared with migrations_test.go) and creates its own users/records in Go -
// never depends on the committed seed data.

import (
	"encoding/json"
	"fmt"
	"net/http"
	"strings"
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
)

// id15 pads/truncates prefix to a valid 15-char [a-z0-9] id, matching the
// client-generated id format (DATA_MODEL §1.8).
func id15(prefix string) string {
	s := prefix
	for len(s) < 15 {
		s += "0"
	}
	return s[:15]
}

// fixtures holds two independent users (A and B) and one of everything owned
// by each, wired the same way for both so cross-user assertions are symmetric.
type fixtures struct {
	userA, userB        *core.Record
	tokenA, tokenB      string
	tagA1, tagA2, tagB1 *core.Record
	projectA, projectB  *core.Record
	taskA, taskB        *core.Record
}

func mustAuthToken(t *testing.T, record *core.Record) string {
	t.Helper()
	token, err := record.NewAuthToken()
	if err != nil {
		t.Fatalf("failed to mint auth token for %s: %v", record.Id, err)
	}
	return token
}

func newUser(t *testing.T, app core.App, idPrefix, email string) *core.Record {
	t.Helper()
	users, err := app.FindCollectionByNameOrId("users")
	if err != nil {
		t.Fatal(err)
	}
	record := core.NewRecord(users)
	record.Set("id", id15(idPrefix))
	record.SetEmail(email)
	record.SetPassword("password12345")
	record.SetVerified(true)
	if err := app.Save(record); err != nil {
		t.Fatalf("failed to save user %s: %v", email, err)
	}
	return record
}

// newSuperuser creates a superuser record and returns it with an auth token,
// for the handful of tests that must delete through the client API as a
// superuser now that DeleteRule = nil locks tasks/projects/tags to
// superuser-only (W2).
func newSuperuser(t *testing.T, app core.App, idPrefix, email string) (*core.Record, string) {
	t.Helper()
	col, err := app.FindCollectionByNameOrId(core.CollectionNameSuperusers)
	if err != nil {
		t.Fatal(err)
	}
	record := core.NewRecord(col)
	record.Set("id", id15(idPrefix))
	record.SetEmail(email)
	record.SetPassword("password12345")
	if err := app.Save(record); err != nil {
		t.Fatalf("failed to save superuser %s: %v", email, err)
	}
	return record, mustAuthToken(t, record)
}

func newTag(t *testing.T, app core.App, idPrefix, name string, user *core.Record) *core.Record {
	t.Helper()
	col, err := app.FindCollectionByNameOrId("tags")
	if err != nil {
		t.Fatal(err)
	}
	record := core.NewRecord(col)
	record.Set("id", id15(idPrefix))
	record.Set("name", name)
	record.Set("user", user.Id)
	if err := app.Save(record); err != nil {
		t.Fatalf("failed to save tag %s: %v", name, err)
	}
	return record
}

func newProject(t *testing.T, app core.App, idPrefix, name string, user *core.Record, tags ...*core.Record) *core.Record {
	t.Helper()
	col, err := app.FindCollectionByNameOrId("projects")
	if err != nil {
		t.Fatal(err)
	}
	record := core.NewRecord(col)
	record.Set("id", id15(idPrefix))
	record.Set("name", name)
	record.Set("order", "a0")
	record.Set("status", "new")
	record.Set("when", "anytime")
	record.Set("user", user.Id)
	tagIds := make([]string, len(tags))
	for i, tg := range tags {
		tagIds[i] = tg.Id
	}
	record.Set("tags", tagIds)
	if err := app.Save(record); err != nil {
		t.Fatalf("failed to save project %s: %v", name, err)
	}
	return record
}

func newTask(t *testing.T, app core.App, idPrefix, name string, user *core.Record, project *core.Record, tags ...*core.Record) *core.Record {
	t.Helper()
	col, err := app.FindCollectionByNameOrId("tasks")
	if err != nil {
		t.Fatal(err)
	}
	record := core.NewRecord(col)
	record.Set("id", id15(idPrefix))
	record.Set("name", name)
	record.Set("order", "a0")
	record.Set("status", "new")
	record.Set("when", "anytime")
	record.Set("user", user.Id)
	if project != nil {
		record.Set("project", project.Id)
	}
	tagIds := make([]string, len(tags))
	for i, tg := range tags {
		tagIds[i] = tg.Id
	}
	record.Set("tags", tagIds)
	if err := app.Save(record); err != nil {
		t.Fatalf("failed to save task %s: %v", name, err)
	}
	return record
}

// newFixturedTestApp builds a fresh migrated app with users A and B, each
// owning one tag, one project (tagged with their own tag) and one task
// (in their own project, tagged with their own tag). Caller must defer
// app.Cleanup().
func newFixturedTestApp(t *testing.T) (*tests.TestApp, *fixtures) {
	t.Helper()

	app := newMigratedTestApp(t)

	fx := &fixtures{}
	fx.userA = newUser(t, app, "usera", "a@example.com")
	fx.userB = newUser(t, app, "userb", "b@example.com")
	fx.tokenA = mustAuthToken(t, fx.userA)
	fx.tokenB = mustAuthToken(t, fx.userB)

	fx.tagA1 = newTag(t, app, "tagaone", "Work", fx.userA)
	fx.tagA2 = newTag(t, app, "tagatwo", "Home", fx.userA)
	fx.tagB1 = newTag(t, app, "tagbone", "Work", fx.userB)

	fx.projectA = newProject(t, app, "prja0000000", "A's project", fx.userA, fx.tagA1)
	fx.projectB = newProject(t, app, "prjb0000000", "B's project", fx.userB, fx.tagB1)

	fx.taskA = newTask(t, app, "tska0000000", "A's task", fx.userA, fx.projectA, fx.tagA1)
	fx.taskB = newTask(t, app, "tskb0000000", "B's task", fx.userB, fx.projectB, fx.tagB1)

	return app, fx
}

// expectMarker returns a substring guaranteed to be present in the response
// body for a given status: PocketBase error responses always carry a
// `"status":<code>` field, and successful record responses always carry
// `"collectionId"`.
func expectMarker(status int) string {
	if status >= 400 {
		return fmt.Sprintf(`"status":%d`, status)
	}
	return `"collectionId"`
}

func authHeader(token string) map[string]string {
	return map[string]string{"Authorization": token}
}

func jsonBody(t *testing.T, v map[string]any) *strings.Reader {
	t.Helper()
	raw, err := json.Marshal(v)
	if err != nil {
		t.Fatalf("failed to marshal json body: %v", err)
	}
	return strings.NewReader(string(raw))
}

// --- 1 & 8. Isolation: list/view scoped to the caller, cross-user view/update/delete denied ---

func TestAPIRulesIsolationListView(t *testing.T) {
	// A owns 1 task, 1 project, and 2 tags (Work, Home) in the fixtures.
	wantTotal := map[string]string{
		"tasks":    `"totalItems":1`,
		"projects": `"totalItems":1`,
		"tags":     `"totalItems":2`,
	}
	for _, collection := range []string{"tasks", "projects", "tags"} {
		t.Run(collection, func(t *testing.T) {
			app, fx := newFixturedTestApp(t)
			defer app.Cleanup()

			(&tests.ApiScenario{
				Name:           collection + ": A lists only A's records",
				Method:         http.MethodGet,
				URL:            "/api/collections/" + collection + "/records",
				Headers:        authHeader(fx.tokenA),
				ExpectedStatus: 200,
				ExpectedContent: []string{
					wantTotal[collection],
				},
				NotExpectedContent: []string{
					fmt.Sprintf(`"id":"%s"`, map[string]string{
						"tasks": fx.taskB.Id, "projects": fx.projectB.Id, "tags": fx.tagB1.Id,
					}[collection]),
				},
				TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
				DisableTestAppCleanup: true,
			}).Test(t)
		})
	}
}

func TestAPIRulesIsolationCrossUserAccessDenied(t *testing.T) {
	for _, tc := range []struct {
		collection string
		otherId    func(fx *fixtures) string
	}{
		{"tasks", func(fx *fixtures) string { return fx.taskB.Id }},
		{"projects", func(fx *fixtures) string { return fx.projectB.Id }},
		{"tags", func(fx *fixtures) string { return fx.tagB1.Id }},
	} {
		for _, method := range []string{http.MethodGet, http.MethodPatch, http.MethodDelete} {
			t.Run(tc.collection+" "+method, func(t *testing.T) {
				app, fx := newFixturedTestApp(t)
				defer app.Cleanup()

				id := tc.otherId(fx)
				// DELETE is locked to superusers only (W2, DeleteRule = nil),
				// so a plain user is refused with 403 regardless of whose
				// record it is - the ownership rule never even runs.
				// GET/PATCH still resolve per-record view/update rules, so a
				// mismatch there still looks like 404 (never a data leak).
				expectedStatus := 404
				if method == http.MethodDelete {
					expectedStatus = 403
				}
				scenario := tests.ApiScenario{
					Name:                  tc.collection + " " + method + ": A can't touch B's record",
					Method:                method,
					URL:                   "/api/collections/" + tc.collection + "/records/" + id,
					Headers:               authHeader(fx.tokenA),
					ExpectedStatus:        expectedStatus,
					ExpectedContent:       []string{fmt.Sprintf(`"status":%d`, expectedStatus)},
					NotExpectedContent:    []string{fmt.Sprintf(`"id":"%s"`, id)},
					TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
					DisableTestAppCleanup: true,
				}
				if method == http.MethodPatch {
					scenario.Body = jsonBody(t, map[string]any{"name": "hijacked"})
				}
				scenario.Test(t)

				// Assert no data leak: B's record is untouched.
				var stillThere *core.Record
				var err error
				switch tc.collection {
				case "tasks":
					stillThere, err = app.FindRecordById("tasks", fx.taskB.Id)
				case "projects":
					stillThere, err = app.FindRecordById("projects", fx.projectB.Id)
				case "tags":
					stillThere, err = app.FindRecordById("tags", fx.tagB1.Id)
				}
				if err != nil || stillThere == nil {
					t.Errorf("B's record should be unaffected by A's denied request, got err=%v record=%v", err, stillThere)
				}
			})
		}
	}
}

// --- 2. Unauthenticated access ---

func TestAPIRulesUnauthenticated(t *testing.T) {
	// Each scenario gets its own fresh app: ApiScenario.Test rebuilds the
	// router on every call, and reusing one TestApp across multiple .Test()
	// calls trips a router double-registration panic in the PocketBase test
	// harness (see https://github.com/pocketbase/pocketbase/discussions/7267).

	t.Run("unauthenticated list returns empty", func(t *testing.T) {
		app, _ := newFixturedTestApp(t)
		defer app.Cleanup()

		(&tests.ApiScenario{
			Name:                  "unauthenticated list returns empty",
			Method:                http.MethodGet,
			URL:                   "/api/collections/tasks/records",
			ExpectedStatus:        200,
			ExpectedContent:       []string{`"totalItems":0`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})

	t.Run("unauthenticated view denied", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()

		(&tests.ApiScenario{
			Name:                  "unauthenticated view denied",
			Method:                http.MethodGet,
			URL:                   "/api/collections/tasks/records/" + fx.taskA.Id,
			ExpectedStatus:        404,
			ExpectedContent:       []string{`"status":404`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})

	t.Run("unauthenticated create denied", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()

		(&tests.ApiScenario{
			Name:   "unauthenticated create denied",
			Method: http.MethodPost,
			URL:    "/api/collections/tasks/records",
			Body: jsonBody(t, map[string]any{
				"user": fx.userA.Id, "name": "nope", "order": "a0", "status": "new", "when": "anytime",
			}),
			ExpectedStatus:        400,
			ExpectedContent:       []string{`"status":400`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})
}

// --- 3. Create/update with user pointed at someone else ---

func TestAPIRulesUserFieldHardening(t *testing.T) {
	t.Run("create with user = B denied (as A)", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()

		(&tests.ApiScenario{
			Name:    "create with user = B denied (as A)",
			Method:  http.MethodPost,
			URL:     "/api/collections/tasks/records",
			Headers: authHeader(fx.tokenA),
			Body: jsonBody(t, map[string]any{
				"user": fx.userB.Id, "name": "sneaky", "order": "a0", "status": "new", "when": "anytime",
			}),
			ExpectedStatus:        400,
			ExpectedContent:       []string{`"status":400`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})

	t.Run("update changing user to B denied", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()

		(&tests.ApiScenario{
			Name:    "update changing user to B denied",
			Method:  http.MethodPatch,
			URL:     "/api/collections/tasks/records/" + fx.taskA.Id,
			Headers: authHeader(fx.tokenA),
			Body: jsonBody(t, map[string]any{
				"user": fx.userB.Id,
			}),
			ExpectedStatus:        404, // updateRule gates the id refetch; ownership violation looks like "not found"
			ExpectedContent:       []string{`"status":404`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)

		// no data leak / no partial write
		task, err := app.FindRecordById("tasks", fx.taskA.Id)
		if err != nil || task.GetString("user") != fx.userA.Id {
			t.Errorf("taskA.user should still be A, got %v (err=%v)", task, err)
		}
	})
}

// --- 4. Task project/tags relation-ownership hardening ---

func TestAPIRulesTaskRelationOwnership(t *testing.T) {
	// fx's record ids are deterministic (id15 on fixed prefixes), so bodies
	// built from one fixtures value stay valid against every fresh app built
	// below - only user/tag/project ids matter, not the app instance.
	idApp, fx := newFixturedTestApp(t)
	idApp.Cleanup()

	scenarios := []struct {
		name           string
		body           map[string]any
		expectedStatus int
	}{
		{
			"create with B's project denied",
			map[string]any{
				"user": fx.userA.Id, "name": "t", "order": "a0", "status": "new", "when": "anytime",
				"project": fx.projectB.Id,
			},
			400,
		},
		{
			"create with mixed A/B tags denied",
			map[string]any{
				"user": fx.userA.Id, "name": "t", "order": "a0", "status": "new", "when": "anytime",
				"tags": []string{fx.tagA1.Id, fx.tagB1.Id},
			},
			400,
		},
		{
			"create with only A's tags ok",
			map[string]any{
				"user": fx.userA.Id, "name": "t", "order": "a0", "status": "new", "when": "anytime",
				"tags": []string{fx.tagA1.Id, fx.tagA2.Id},
			},
			200,
		},
		{
			"create with empty project/tags ok",
			map[string]any{
				"user": fx.userA.Id, "name": "t", "order": "a0", "status": "new", "when": "anytime",
				"project": "", "tags": []string{},
			},
			200,
		},
	}

	for _, sc := range scenarios {
		t.Run(sc.name, func(t *testing.T) {
			// Auth tokens are signed per-app (random secret per TestApp), so
			// the header must use THIS iteration's own token even though the
			// ids in sc.body are the (deterministic, app-independent) outer ones.
			app, localFx := newFixturedTestApp(t)
			defer app.Cleanup()

			(&tests.ApiScenario{
				Name:                  sc.name,
				Method:                http.MethodPost,
				URL:                   "/api/collections/tasks/records",
				Headers:               authHeader(localFx.tokenA),
				Body:                  jsonBody(t, sc.body),
				ExpectedStatus:        sc.expectedStatus,
				ExpectedContent:       []string{expectMarker(sc.expectedStatus)},
				TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
				DisableTestAppCleanup: true,
			}).Test(t)
		})
	}

	// same matrix again but as updates against taskA
	updateScenarios := []struct {
		name           string
		body           map[string]any
		expectedStatus int
	}{
		{"update with B's project denied", map[string]any{"project": fx.projectB.Id}, 404},
		{"update with mixed A/B tags denied", map[string]any{"tags": []string{fx.tagA1.Id, fx.tagB1.Id}}, 404},
		{"update with only A's tags ok", map[string]any{"tags": []string{fx.tagA1.Id, fx.tagA2.Id}}, 200},
		{"update with empty project/tags ok", map[string]any{"project": "", "tags": []string{}}, 200},
		// 5. partial update omitting project and tags (only name) -> ok, the :isset guards don't fire
		{"partial update: name only ok", map[string]any{"name": "renamed"}, 200},
	}

	for _, sc := range updateScenarios {
		t.Run(sc.name, func(t *testing.T) {
			app, localFx := newFixturedTestApp(t)
			defer app.Cleanup()

			(&tests.ApiScenario{
				Name:                  sc.name,
				Method:                http.MethodPatch,
				URL:                   "/api/collections/tasks/records/" + localFx.taskA.Id,
				Headers:               authHeader(localFx.tokenA),
				Body:                  jsonBody(t, sc.body),
				ExpectedStatus:        sc.expectedStatus,
				ExpectedContent:       []string{expectMarker(sc.expectedStatus)},
				TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
				DisableTestAppCleanup: true,
			}).Test(t)
		})
	}
}

// --- 6. Projects with B's tags denied ---

func TestAPIRulesProjectTagOwnership(t *testing.T) {
	t.Run("create project with B's tags denied", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()

		(&tests.ApiScenario{
			Name:    "create project with B's tags denied",
			Method:  http.MethodPost,
			URL:     "/api/collections/projects/records",
			Headers: authHeader(fx.tokenA),
			Body: jsonBody(t, map[string]any{
				"user": fx.userA.Id, "name": "p", "order": "a0", "status": "new", "when": "anytime",
				"tags": []string{fx.tagB1.Id},
			}),
			ExpectedStatus:        400,
			ExpectedContent:       []string{`"status":400`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})

	t.Run("update project with B's tags denied", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()

		(&tests.ApiScenario{
			Name:    "update project with B's tags denied",
			Method:  http.MethodPatch,
			URL:     "/api/collections/projects/records/" + fx.projectA.Id,
			Headers: authHeader(fx.tokenA),
			Body: jsonBody(t, map[string]any{
				"tags": []string{fx.tagB1.Id},
			}),
			ExpectedStatus:        404,
			ExpectedContent:       []string{`"status":404`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})
}

// --- 7. Users collection ---

func TestAPIRulesUsersCollection(t *testing.T) {
	t.Run("unauthenticated create denied", func(t *testing.T) {
		app, _ := newFixturedTestApp(t)
		defer app.Cleanup()

		(&tests.ApiScenario{
			Name:   "unauthenticated create denied",
			Method: http.MethodPost,
			URL:    "/api/collections/users/records",
			Body: jsonBody(t, map[string]any{
				"email": "new@example.com", "password": "password12345", "passwordConfirm": "password12345",
			}),
			ExpectedStatus:        403, // createRule is nil (locked, superuser-only)
			ExpectedContent:       []string{`"status":403`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})

	t.Run("A creating another user denied", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()

		(&tests.ApiScenario{
			Name:    "A creating another user denied",
			Method:  http.MethodPost,
			URL:     "/api/collections/users/records",
			Headers: authHeader(fx.tokenA),
			Body: jsonBody(t, map[string]any{
				"email": "new2@example.com", "password": "password12345", "passwordConfirm": "password12345",
			}),
			ExpectedStatus:        403,
			ExpectedContent:       []string{`"status":403`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})

	t.Run("A listing users sees only self", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()

		(&tests.ApiScenario{
			Name:            "A listing users sees only self",
			Method:          http.MethodGet,
			URL:             "/api/collections/users/records",
			Headers:         authHeader(fx.tokenA),
			ExpectedStatus:  200,
			ExpectedContent: []string{`"totalItems":1`, fmt.Sprintf(`"id":"%s"`, fx.userA.Id)},
			NotExpectedContent: []string{
				fmt.Sprintf(`"id":"%s"`, fx.userB.Id),
			},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})

	t.Run("A updating B denied", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()

		(&tests.ApiScenario{
			Name:    "A updating B denied",
			Method:  http.MethodPatch,
			URL:     "/api/collections/users/records/" + fx.userB.Id,
			Headers: authHeader(fx.tokenA),
			Body: jsonBody(t, map[string]any{
				"name": "hijacked",
			}),
			ExpectedStatus:        404,
			ExpectedContent:       []string{`"status":404`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})
}

// --- 8. Tags: case-insensitive dedupe ---

func TestAPIRulesTagCaseInsensitiveDedupe(t *testing.T) {
	t.Run("duplicate name differing only by case for same user rejected", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()

		(&tests.ApiScenario{
			Name:    "duplicate name differing only by case for same user rejected",
			Method:  http.MethodPost,
			URL:     "/api/collections/tags/records",
			Headers: authHeader(fx.tokenA),
			Body: jsonBody(t, map[string]any{
				"user": fx.userA.Id, "name": "work", // fx.tagA1 is already named "Work" for A
			}),
			ExpectedStatus:        400,
			ExpectedContent:       []string{`"status":400`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})

	t.Run("same name for a different user ok", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()

		(&tests.ApiScenario{
			Name:    "same name for a different user ok",
			Method:  http.MethodPost,
			URL:     "/api/collections/tags/records",
			Headers: authHeader(fx.tokenB),
			Body: jsonBody(t, map[string]any{
				"user": fx.userB.Id, "name": "Home", // fx.tagA2 is "Home" for A; B has no "Home" tag yet
			}),
			ExpectedStatus:        200,
			ExpectedContent:       []string{`"collectionId"`, `"name":"Home"`},
			TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
			DisableTestAppCleanup: true,
		}).Test(t)
	})
}

// --- 9. Cascade delete ---

// Pins that tasks.project's CascadeDelete (kept for superuser deletes and the
// future GC, SYNC_DESIGN §6) still fires when a project is deleted. Clients
// can no longer hard-delete a project themselves (DeleteRule = nil, W2), so
// this goes through the client API as a superuser instead of as A.
func TestAPIRulesCascadeDeleteProjectRemovesTasks(t *testing.T) {
	app, fx := newFixturedTestApp(t)
	defer app.Cleanup()
	_, superToken := newSuperuser(t, app, "superadmin0", "admin@example.com")

	(&tests.ApiScenario{
		Name:                  "superuser deletes A's project",
		Method:                http.MethodDelete,
		URL:                   "/api/collections/projects/records/" + fx.projectA.Id,
		Headers:               authHeader(superToken),
		ExpectedStatus:        204,
		TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
		DisableTestAppCleanup: true,
	}).Test(t)

	if _, err := app.FindRecordById("tasks", fx.taskA.Id); err == nil {
		t.Error("expected taskA to be cascade-deleted along with its project")
	}
	// B's data is untouched.
	if _, err := app.FindRecordById("projects", fx.projectB.Id); err != nil {
		t.Errorf("projectB should be unaffected: %v", err)
	}
	if _, err := app.FindRecordById("tasks", fx.taskB.Id); err != nil {
		t.Errorf("taskB should be unaffected: %v", err)
	}
}

func TestAPIRulesCascadeDeleteUserRemovesAllTheirRecords(t *testing.T) {
	app, fx := newFixturedTestApp(t)
	defer app.Cleanup()

	if err := app.Delete(fx.userA); err != nil {
		t.Fatalf("failed to delete userA: %v", err)
	}

	for _, check := range []struct {
		collection, id string
	}{
		{"tags", fx.tagA1.Id},
		{"tags", fx.tagA2.Id},
		{"projects", fx.projectA.Id},
		{"tasks", fx.taskA.Id},
	} {
		if _, err := app.FindRecordById(check.collection, check.id); err == nil {
			t.Errorf("expected %s/%s to be cascade-deleted with userA", check.collection, check.id)
		}
	}

	// B's data is untouched.
	for _, check := range []struct {
		collection, id string
	}{
		{"tags", fx.tagB1.Id},
		{"projects", fx.projectB.Id},
		{"tasks", fx.taskB.Id},
	} {
		if _, err := app.FindRecordById(check.collection, check.id); err != nil {
			t.Errorf("%s/%s should be unaffected by userA's deletion: %v", check.collection, check.id, err)
		}
	}
}

// --- 10. Batch as a transaction ---

func TestAPIRulesBatchCreateProjectThenTaskSameBatch(t *testing.T) {
	app, fx := newFixturedTestApp(t)
	defer app.Cleanup()

	projectId := id15("prjbatch0000")
	taskId := id15("tskbatch0000")

	body := map[string]any{
		"requests": []map[string]any{
			{
				"method": "POST",
				"url":    "/api/collections/projects/records",
				"body": map[string]any{
					"id": projectId, "user": fx.userA.Id, "name": "Batch project",
					"order": "a0", "status": "new", "when": "anytime",
				},
			},
			{
				"method": "POST",
				"url":    "/api/collections/tasks/records",
				"body": map[string]any{
					"id": taskId, "user": fx.userA.Id, "name": "Batch task",
					"order": "a0", "status": "new", "when": "anytime",
					"project": projectId, // references the sub-request above, same tx
				},
			},
		},
	}

	(&tests.ApiScenario{
		Name:           "batch: create project then a task referencing it succeeds",
		Method:         http.MethodPost,
		URL:            "/api/batch",
		Headers:        authHeader(fx.tokenA),
		Body:           jsonBody(t, body),
		ExpectedStatus: 200,
		ExpectedContent: []string{
			fmt.Sprintf(`"id":"%s"`, projectId),
			fmt.Sprintf(`"id":"%s"`, taskId),
		},
		TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
		DisableTestAppCleanup: true,
	}).Test(t)

	if _, err := app.FindRecordById("projects", projectId); err != nil {
		t.Errorf("expected batch-created project to persist: %v", err)
	}
	task, err := app.FindRecordById("tasks", taskId)
	if err != nil {
		t.Fatalf("expected batch-created task to persist: %v", err)
	}
	if task.GetString("project") != projectId {
		t.Errorf("expected task.project = %q, got %q", projectId, task.GetString("project"))
	}
}

func TestAPIRulesBatchOneInvalidSubRequestFailsWhole(t *testing.T) {
	app, fx := newFixturedTestApp(t)
	defer app.Cleanup()

	okId := id15("tskbatchok00")

	body := map[string]any{
		"requests": []map[string]any{
			{
				"method": "POST",
				"url":    "/api/collections/tasks/records",
				"body": map[string]any{
					"id": okId, "user": fx.userA.Id, "name": "would be fine",
					"order": "a0", "status": "new", "when": "anytime",
				},
			},
			{
				// violates relation-ownership hardening: A's task pointed at B's project
				"method": "POST",
				"url":    "/api/collections/tasks/records",
				"body": map[string]any{
					"id": id15("tskbatchbad0"), "user": fx.userA.Id, "name": "would fail",
					"order": "a0", "status": "new", "when": "anytime",
					"project": fx.projectB.Id,
				},
			},
		},
	}

	(&tests.ApiScenario{
		Name:                  "batch: one rule violation fails the whole batch",
		Method:                http.MethodPost,
		URL:                   "/api/batch",
		Headers:               authHeader(fx.tokenA),
		Body:                  jsonBody(t, body),
		ExpectedStatus:        400,
		ExpectedContent:       []string{`"status":400`},
		TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
		DisableTestAppCleanup: true,
	}).Test(t)

	// nothing from the batch was persisted - not even the sub-request that
	// would have been valid on its own.
	if _, err := app.FindRecordById("tasks", okId); err == nil {
		t.Error("expected the whole batch to roll back; the otherwise-valid sub-request should not have persisted")
	}
}

// --- 11. List filter can't leak another user's data ---

func TestAPIRulesListFilterCannotLeak(t *testing.T) {
	app, fx := newFixturedTestApp(t)
	defer app.Cleanup()

	(&tests.ApiScenario{
		Name:                  "A filtering tasks by B's project id gets 0 results",
		Method:                http.MethodGet,
		URL:                   "/api/collections/tasks/records?filter=" + "project%3D%22" + fx.projectB.Id + "%22",
		Headers:               authHeader(fx.tokenA),
		ExpectedStatus:        200,
		ExpectedContent:       []string{`"totalItems":0`},
		TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
		DisableTestAppCleanup: true,
	}).Test(t)
}
