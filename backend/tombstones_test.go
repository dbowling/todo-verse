package main

// Rule tests for roadmap W2 (tombstones, SYNC_DESIGN.md §6): every delete
// through the client API is refused (DeleteRule = nil on tasks/projects/tags,
// superuser only), a deleted tag's name can be reused (partial unique index),
// and D15 - a create/update that references a tombstoned project or tag is
// refused, while clearing a tombstone (undo, D14) is never blocked.
//
// Most of these tests need several sequential requests against the SAME
// records (soft-delete, then create/undo), so - like sync_behavior_test.go -
// they build the router once with requestMux and replay raw round-trips with
// doRequest, rather than calling tests.ApiScenario.Test() more than once per
// tests.TestApp (that trips a router double-registration panic; see
// backend/CLAUDE.md and requestMux's doc comment in sync_behavior_test.go).
// A test that needs only one request still uses tests.ApiScenario, matching
// api_rules_test.go.

import (
	"net/http"
	"strings"
	"testing"

	"github.com/pocketbase/pocketbase/tests"
)

const tsDate = "2024-01-01 00:00:00.000Z"

func assertStatus(t *testing.T, label string, got, want int, body string) {
	t.Helper()
	if got != want {
		t.Errorf("%s: expected status %d, got %d: %s", label, want, got, body)
	}
}

func assertContains(t *testing.T, label, body string, want ...string) {
	t.Helper()
	for _, w := range want {
		if !strings.Contains(body, w) {
			t.Errorf("%s: expected body to contain %q, got: %s", label, w, body)
		}
	}
}

// --- 1. Client DELETE refused on all three collections ---

func TestTombstonesClientDeleteRefused(t *testing.T) {
	for _, tc := range []struct {
		collection string
		id         func(fx *fixtures) string
	}{
		{"tasks", func(fx *fixtures) string { return fx.taskA.Id }},
		{"projects", func(fx *fixtures) string { return fx.projectA.Id }},
		{"tags", func(fx *fixtures) string { return fx.tagA1.Id }},
	} {
		t.Run(tc.collection, func(t *testing.T) {
			app, fx := newFixturedTestApp(t)
			defer app.Cleanup()

			(&tests.ApiScenario{
				// DeleteRule = nil locks the collection to superusers only,
				// so even the record's own owner gets 403 (not 404) - the
				// ownership rule never runs.
				Name:                  tc.collection + ": owner's client DELETE is refused (403, superuser only)",
				Method:                http.MethodDelete,
				URL:                   "/api/collections/" + tc.collection + "/records/" + tc.id(fx),
				Headers:               authHeader(fx.tokenA),
				ExpectedStatus:        403,
				ExpectedContent:       []string{`"status":403`},
				TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
				DisableTestAppCleanup: true,
			}).Test(t)

			// no data leak / nothing removed
			var err error
			switch tc.collection {
			case "tasks":
				_, err = app.FindRecordById("tasks", fx.taskA.Id)
			case "projects":
				_, err = app.FindRecordById("projects", fx.projectA.Id)
			case "tags":
				_, err = app.FindRecordById("tags", fx.tagA1.Id)
			}
			if err != nil {
				t.Errorf("record should still exist after the refused delete: %v", err)
			}
		})
	}
}

// --- 2. A deleted tag's name can be reused; live duplicates still fail ---

func TestTombstonesDeletedTagNameCanBeReused(t *testing.T) {
	app, fx := newFixturedTestApp(t)
	defer app.Cleanup()
	mux := requestMux(t, app)

	// fx.tagA1 is "Work" for A. Soft-delete it.
	status, body := doRequest(mux, http.MethodPatch, "/api/collections/tags/records/"+fx.tagA1.Id,
		authHeader(fx.tokenA), mustJSON(t, map[string]any{"deletedAt": tsDate}))
	assertStatus(t, "soft-delete tagA1", status, 200, body)

	// A new "work" (case-insensitive dupe of the now-deleted "Work") is fine.
	newTagId := id15("tagareuse000")
	status, body = doRequest(mux, http.MethodPost, "/api/collections/tags/records",
		authHeader(fx.tokenA), mustJSON(t, map[string]any{
			"id": newTagId, "user": fx.userA.Id, "name": "work",
		}))
	assertStatus(t, "create tag reusing deleted name", status, 200, body)
	assertContains(t, "create tag reusing deleted name", body, `"collectionId"`, `"name":"work"`)
}

func TestTombstonesLiveDuplicateTagNameStillRejected(t *testing.T) {
	app, fx := newFixturedTestApp(t)
	defer app.Cleanup()

	// fx.tagA1 ("Work") is live: a second live tag with the same
	// case-insensitive name for A is still rejected (partial index only
	// exempts deleted rows).
	(&tests.ApiScenario{
		Name:    "duplicate live tag name still rejected",
		Method:  http.MethodPost,
		URL:     "/api/collections/tags/records",
		Headers: authHeader(fx.tokenA),
		Body: jsonBody(t, map[string]any{
			"user": fx.userA.Id, "name": "WORK",
		}),
		ExpectedStatus:        400,
		ExpectedContent:       []string{`"status":400`, `"validation_not_unique"`},
		TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
		DisableTestAppCleanup: true,
	}).Test(t)
}

// --- 3. Undeleting a tag whose name was reused fails (unique) ---

func TestTombstonesUndeleteTagWithReusedNameFails(t *testing.T) {
	app, fx := newFixturedTestApp(t)
	defer app.Cleanup()
	mux := requestMux(t, app)

	// Soft-delete tagA1 ("Work"), then create a new live "work" for A.
	status, body := doRequest(mux, http.MethodPatch, "/api/collections/tags/records/"+fx.tagA1.Id,
		authHeader(fx.tokenA), mustJSON(t, map[string]any{"deletedAt": tsDate}))
	assertStatus(t, "soft-delete tagA1", status, 200, body)

	newTagId := id15("tagareuse000")
	status, body = doRequest(mux, http.MethodPost, "/api/collections/tags/records",
		authHeader(fx.tokenA), mustJSON(t, map[string]any{
			"id": newTagId, "user": fx.userA.Id, "name": "work",
		}))
	assertStatus(t, "create new live tag reusing the name", status, 200, body)

	// Undoing the original delete (clearing deletedAt) now collides with the
	// live "work" tag - the unique index rejects it.
	status, body = doRequest(mux, http.MethodPatch, "/api/collections/tags/records/"+fx.tagA1.Id,
		authHeader(fx.tokenA), mustJSON(t, map[string]any{"deletedAt": ""}))
	assertStatus(t, "undelete tagA1 with a name collision", status, 400, body)
	assertContains(t, "undelete tagA1 with a name collision", body, `"status":400`, `"validation_not_unique"`)
}

// --- 4. D15: references to a purged project are refused ---

func TestTombstonesTaskReferencingPurgedProjectRefused(t *testing.T) {
	t.Run("create task pointing at purged project denied", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		mux := requestMux(t, app)
		purgedProjectId := purgeNewProject(t, mux, fx)

		status, body := doRequest(mux, http.MethodPost, "/api/collections/tasks/records",
			authHeader(fx.tokenA), mustJSON(t, map[string]any{
				"user": fx.userA.Id, "name": "t", "order": "a0", "status": "new", "when": "anytime",
				"project": purgedProjectId,
			}))
		assertStatus(t, "create task pointing at purged project", status, 400, body)
	})

	t.Run("update task pointing at purged project denied", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		mux := requestMux(t, app)
		purgedProjectId := purgeNewProject(t, mux, fx)

		status, body := doRequest(mux, http.MethodPatch, "/api/collections/tasks/records/"+fx.taskA.Id,
			authHeader(fx.tokenA), mustJSON(t, map[string]any{
				"project": purgedProjectId,
			}))
		assertStatus(t, "update task pointing at purged project", status, 404, body)
	})
}

// purgeNewProject creates a fresh project owned by fx.userA and purges it
// (via two requests against mux), returning its id.
func purgeNewProject(t *testing.T, mux http.Handler, fx *fixtures) string {
	t.Helper()

	projectId := id15("prjpurged000")
	status, body := doRequest(mux, http.MethodPost, "/api/collections/projects/records",
		authHeader(fx.tokenA), mustJSON(t, map[string]any{
			"id": projectId, "user": fx.userA.Id, "name": "to purge",
			"order": "a0", "status": "new", "when": "anytime",
		}))
	assertStatus(t, "seed: create project to purge", status, 200, body)

	status, body = doRequest(mux, http.MethodPatch, "/api/collections/projects/records/"+projectId,
		authHeader(fx.tokenA), mustJSON(t, map[string]any{"purgedAt": tsDate}))
	assertStatus(t, "seed: purge project", status, 200, body)

	return projectId
}

// deleteNewTag creates a fresh tag owned by fx.userA and soft-deletes it (via
// two requests against mux), returning its id.
func deleteNewTag(t *testing.T, mux http.Handler, fx *fixtures, tagId, name string) string {
	t.Helper()

	status, body := doRequest(mux, http.MethodPost, "/api/collections/tags/records",
		authHeader(fx.tokenA), mustJSON(t, map[string]any{
			"id": tagId, "user": fx.userA.Id, "name": name,
		}))
	assertStatus(t, "seed: create tag to delete", status, 200, body)

	status, body = doRequest(mux, http.MethodPatch, "/api/collections/tags/records/"+tagId,
		authHeader(fx.tokenA), mustJSON(t, map[string]any{"deletedAt": tsDate}))
	assertStatus(t, "seed: soft-delete tag", status, 200, body)

	return tagId
}

// --- 5. D15: references to a deleted tag are refused (tasks and projects) ---

func TestTombstonesTaskReferencingDeletedTagRefused(t *testing.T) {
	t.Run("create task with only a deleted tag denied", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		mux := requestMux(t, app)
		deletedTagId := deleteNewTag(t, mux, fx, id15("tagdeleted00"), "Deleted")

		status, body := doRequest(mux, http.MethodPost, "/api/collections/tasks/records",
			authHeader(fx.tokenA), mustJSON(t, map[string]any{
				"user": fx.userA.Id, "name": "t", "order": "a0", "status": "new", "when": "anytime",
				"tags": []string{deletedTagId},
			}))
		assertStatus(t, "create task with only a deleted tag", status, 400, body)
	})

	t.Run("create task with mixed live+deleted tags denied", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		mux := requestMux(t, app)
		deletedTagId := deleteNewTag(t, mux, fx, id15("tagdeleted00"), "Deleted")

		status, body := doRequest(mux, http.MethodPost, "/api/collections/tasks/records",
			authHeader(fx.tokenA), mustJSON(t, map[string]any{
				"user": fx.userA.Id, "name": "t", "order": "a0", "status": "new", "when": "anytime",
				"tags": []string{fx.tagA1.Id, deletedTagId},
			}))
		assertStatus(t, "create task with mixed live+deleted tags", status, 400, body)
	})

	t.Run("update task with a deleted tag denied", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		mux := requestMux(t, app)
		deletedTagId := deleteNewTag(t, mux, fx, id15("tagdeleted00"), "Deleted")

		status, body := doRequest(mux, http.MethodPatch, "/api/collections/tasks/records/"+fx.taskA.Id,
			authHeader(fx.tokenA), mustJSON(t, map[string]any{
				"tags": []string{deletedTagId},
			}))
		assertStatus(t, "update task with a deleted tag", status, 404, body)
	})

	t.Run("update task with mixed live+deleted tags denied", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		mux := requestMux(t, app)
		deletedTagId := deleteNewTag(t, mux, fx, id15("tagdeleted00"), "Deleted")

		status, body := doRequest(mux, http.MethodPatch, "/api/collections/tasks/records/"+fx.taskA.Id,
			authHeader(fx.tokenA), mustJSON(t, map[string]any{
				"tags": []string{fx.tagA1.Id, deletedTagId},
			}))
		assertStatus(t, "update task with mixed live+deleted tags", status, 404, body)
	})
}

func TestTombstonesProjectReferencingDeletedTagRefused(t *testing.T) {
	t.Run("create project with only a deleted tag denied", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		mux := requestMux(t, app)
		deletedTagId := deleteNewTag(t, mux, fx, id15("tagdeleted00"), "Deleted")

		status, body := doRequest(mux, http.MethodPost, "/api/collections/projects/records",
			authHeader(fx.tokenA), mustJSON(t, map[string]any{
				"user": fx.userA.Id, "name": "p", "order": "a0", "status": "new", "when": "anytime",
				"tags": []string{deletedTagId},
			}))
		assertStatus(t, "create project with only a deleted tag", status, 400, body)
	})

	t.Run("create project with mixed live+deleted tags denied", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		mux := requestMux(t, app)
		deletedTagId := deleteNewTag(t, mux, fx, id15("tagdeleted00"), "Deleted")

		status, body := doRequest(mux, http.MethodPost, "/api/collections/projects/records",
			authHeader(fx.tokenA), mustJSON(t, map[string]any{
				"user": fx.userA.Id, "name": "p", "order": "a0", "status": "new", "when": "anytime",
				"tags": []string{fx.tagA1.Id, deletedTagId},
			}))
		assertStatus(t, "create project with mixed live+deleted tags", status, 400, body)
	})

	t.Run("update project with a deleted tag denied", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		mux := requestMux(t, app)
		deletedTagId := deleteNewTag(t, mux, fx, id15("tagdeleted00"), "Deleted")

		status, body := doRequest(mux, http.MethodPatch, "/api/collections/projects/records/"+fx.projectA.Id,
			authHeader(fx.tokenA), mustJSON(t, map[string]any{
				"tags": []string{deletedTagId},
			}))
		assertStatus(t, "update project with a deleted tag", status, 404, body)
	})

	t.Run("update project with mixed live+deleted tags denied", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		mux := requestMux(t, app)
		deletedTagId := deleteNewTag(t, mux, fx, id15("tagdeleted00"), "Deleted")

		status, body := doRequest(mux, http.MethodPatch, "/api/collections/projects/records/"+fx.projectA.Id,
			authHeader(fx.tokenA), mustJSON(t, map[string]any{
				"tags": []string{fx.tagA1.Id, deletedTagId},
			}))
		assertStatus(t, "update project with mixed live+deleted tags", status, 404, body)
	})
}

// --- 6. An update untouched by D15 still succeeds despite a purged project ---

func TestTombstonesUpdateNotTouchingRelationsSucceedsDespitePurgedProject(t *testing.T) {
	app, fx := newFixturedTestApp(t)
	defer app.Cleanup()
	mux := requestMux(t, app)

	// fx.taskA's own project (fx.projectA) gets purged...
	status, body := doRequest(mux, http.MethodPatch, "/api/collections/projects/records/"+fx.projectA.Id,
		authHeader(fx.tokenA), mustJSON(t, map[string]any{"purgedAt": tsDate}))
	assertStatus(t, "purge taskA's own project", status, 200, body)

	// ...but an update to taskA that doesn't touch project/tags still
	// succeeds: the `:isset = false` guards don't fire.
	status, body = doRequest(mux, http.MethodPatch, "/api/collections/tasks/records/"+fx.taskA.Id,
		authHeader(fx.tokenA), mustJSON(t, map[string]any{"name": "renamed"}))
	assertStatus(t, "rename taskA despite its purged project", status, 200, body)
	assertContains(t, "rename taskA despite its purged project", body, `"collectionId"`)
}

// --- 7. Tombstone updates (and undo) succeed ---

func TestTombstonesSettingAndClearingSucceed(t *testing.T) {
	t.Run("task purgedAt set then cleared", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		mux := requestMux(t, app)

		status, body := doRequest(mux, http.MethodPatch, "/api/collections/tasks/records/"+fx.taskA.Id,
			authHeader(fx.tokenA), mustJSON(t, map[string]any{"purgedAt": tsDate}))
		assertStatus(t, "purge taskA", status, 200, body)

		status, body = doRequest(mux, http.MethodPatch, "/api/collections/tasks/records/"+fx.taskA.Id,
			authHeader(fx.tokenA), mustJSON(t, map[string]any{"purgedAt": ""}))
		assertStatus(t, "undo purge on taskA", status, 200, body)
	})

	t.Run("project purgedAt set then cleared", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		mux := requestMux(t, app)

		status, body := doRequest(mux, http.MethodPatch, "/api/collections/projects/records/"+fx.projectA.Id,
			authHeader(fx.tokenA), mustJSON(t, map[string]any{"purgedAt": tsDate}))
		assertStatus(t, "purge projectA", status, 200, body)

		status, body = doRequest(mux, http.MethodPatch, "/api/collections/projects/records/"+fx.projectA.Id,
			authHeader(fx.tokenA), mustJSON(t, map[string]any{"purgedAt": ""}))
		assertStatus(t, "undo purge on projectA", status, 200, body)
	})

	t.Run("tag deletedAt set then cleared", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		mux := requestMux(t, app)

		status, body := doRequest(mux, http.MethodPatch, "/api/collections/tags/records/"+fx.tagA2.Id,
			authHeader(fx.tokenA), mustJSON(t, map[string]any{"deletedAt": tsDate}))
		assertStatus(t, "delete tagA2", status, 200, body)

		status, body = doRequest(mux, http.MethodPatch, "/api/collections/tags/records/"+fx.tagA2.Id,
			authHeader(fx.tokenA), mustJSON(t, map[string]any{"deletedAt": ""}))
		assertStatus(t, "undo delete on tagA2 (name still free)", status, 200, body)
	})
}

// --- 8. A purged record still appears in list/view for its owner, not others ---

func TestTombstonesPurgedRecordVisibleToOwnerOnlyInListAndView(t *testing.T) {
	t.Run("owner sees the purged task in list", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		mux := requestMux(t, app)
		purgeTask(t, mux, fx)

		status, body := doRequest(mux, http.MethodGet, "/api/collections/tasks/records", authHeader(fx.tokenA), "")
		assertStatus(t, "A lists tasks", status, 200, body)
		assertContains(t, "A lists tasks", body, `"totalItems":1`, `"id":"`+fx.taskA.Id+`"`)
	})

	t.Run("owner can still view the purged task", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		mux := requestMux(t, app)
		purgeTask(t, mux, fx)

		status, body := doRequest(mux, http.MethodGet, "/api/collections/tasks/records/"+fx.taskA.Id, authHeader(fx.tokenA), "")
		assertStatus(t, "A views the purged task", status, 200, body)
		assertContains(t, "A views the purged task", body, `"id":"`+fx.taskA.Id+`"`)
	})

	t.Run("another user can't view the purged task", func(t *testing.T) {
		app, fx := newFixturedTestApp(t)
		defer app.Cleanup()
		mux := requestMux(t, app)
		purgeTask(t, mux, fx)

		status, body := doRequest(mux, http.MethodGet, "/api/collections/tasks/records/"+fx.taskA.Id, authHeader(fx.tokenB), "")
		assertStatus(t, "B views A's purged task", status, 404, body)
		assertContains(t, "B views A's purged task", body, `"status":404`)
	})
}

func purgeTask(t *testing.T, mux http.Handler, fx *fixtures) {
	t.Helper()
	status, body := doRequest(mux, http.MethodPatch, "/api/collections/tasks/records/"+fx.taskA.Id,
		authHeader(fx.tokenA), mustJSON(t, map[string]any{"purgedAt": tsDate}))
	assertStatus(t, "seed: purge taskA", status, 200, body)
}
