package main

// Behavior spike for roadmap B4 (sync engine design): empirically pins down
// PocketBase v0.40.4 semantics the sync design in SYNC_DESIGN.md relies on,
// beyond what api_rules_test.go (B3) already covers. Each test's comment
// names the SYNC_DESIGN.md decision/constraint it backs, and cites the
// PocketBase source (in GOMODCACHE) for the underlying behavior.
//
// Single-round-trip cases reuse the tests.ApiScenario helper, like
// api_rules_test.go. A few rate-limit tests need many HTTP round-trips
// against the SAME app so its rate-limit buckets accumulate; for those,
// tests.ApiScenario can't be called repeatedly against one app (each call
// re-registers PocketBase's UI-extension routes on the app's OnServe hook
// and a second Trigger panics on the resulting duplicate mux pattern), so
// requestMux below builds the router once and replays raw http round-trips
// against it, matching what tests.ApiScenario does for a single call.
import (
	"fmt"
	"net/http"
	"net/http/httptest"
	"regexp"
	"strings"
	"testing"
	"time"

	"github.com/pocketbase/pocketbase/apis"
	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"
)

// requestMux builds the full PocketBase router/mux for app exactly once
// (mirroring tests.ApiScenario.test's setup) so callers can send many raw
// HTTP round-trips against the same app - needed to exhaust rate-limit
// buckets, which persist in the app's store across requests.
func requestMux(t *testing.T, app *tests.TestApp) http.Handler {
	t.Helper()

	baseRouter, err := apis.NewRouter(app)
	if err != nil {
		t.Fatalf("failed to build router: %v", err)
	}

	serveEvent := new(core.ServeEvent)
	serveEvent.App = app
	serveEvent.Router = baseRouter

	var mux http.Handler
	err = app.OnServe().Trigger(serveEvent, func(e *core.ServeEvent) error {
		m, err := e.Router.BuildMux()
		if err != nil {
			return err
		}
		mux = m
		return nil
	})
	if err != nil {
		t.Fatalf("failed to trigger OnServe: %v", err)
	}

	return mux
}

// doRequest sends one raw HTTP round-trip through mux and returns the status
// and body, applying the same default content-type tests.ApiScenario uses.
func doRequest(mux http.Handler, method, url string, headers map[string]string, body string) (status int, respBody string) {
	req := httptest.NewRequest(method, url, strings.NewReader(body))
	req.Header.Set("content-type", "application/json")
	for k, v := range headers {
		req.Header.Set(k, strings.TrimSpace(v))
	}

	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)

	res := rec.Result()
	return res.StatusCode, rec.Body.String()
}

func mustJSON(t *testing.T, v map[string]any) string {
	t.Helper()
	r := jsonBody(t, v)
	buf := make([]byte, r.Len())
	_, _ = r.Read(buf)
	return string(buf)
}

// --- 1. Rate limits and batch sub-requests ---

// SYNC_DESIGN.md "Constraints discovered so far" states the rate limit rules
// (*:create 60/min, /api/batch 30/min, /api/ 300/min, per client IP) and
// warns that "sending one batch per local action can exceed 30 batches a
// minute". This test establishes the sharper fact the design needs: a
// *:create violation is possible from WITHIN a single batch, because
// checkCollectionRateLimit() is called inline from recordCreate() itself
// (pocketbase@v0.40.4/apis/record_crud.go:220), and batch sub-requests
// invoke recordCreate() directly (apis/batch.go: ValidBatchActions), not
// through the router-level rate limit middleware. So coalescing many
// creates into one batch avoids the 30/min *batch* limit but NOT the 60/min
// *create* limit - the adapter's flush policy (SYNC_DESIGN open decision 2)
// must cap creates-per-minute too, not just batches-per-minute.
func TestSyncBehaviorBatchCreatesCountTowardCreateRateLimit(t *testing.T) {
	app, fx := newFixturedTestApp(t)
	defer app.Cleanup()
	mux := requestMux(t, app)

	// *:create allows 60/min (backend/migrations/1758700005_app_settings.go).
	// Send 61 creates in a SINGLE batch: if sub-requests didn't count toward
	// *:create, all 61 would succeed (well under the 200/batch and 30/min
	// batch limits). If they do count, the 61st sub-request 429s and rolls
	// back the whole batch (batch-as-transaction, confirmed by B3).
	requests := make([]map[string]any, 0, 61)
	for i := 0; i < 61; i++ {
		requests = append(requests, map[string]any{
			"method": "POST",
			"url":    "/api/collections/tasks/records",
			"body": map[string]any{
				"id": id15(fmt.Sprintf("rl%011d", i)), "user": fx.userA.Id,
				"name": fmt.Sprintf("rl task %d", i), "order": "a0", "status": "new", "when": "anytime",
			},
		})
	}

	status, body := doRequest(mux, http.MethodPost, "/api/batch", authHeader(fx.tokenA), mustJSON(t, map[string]any{"requests": requests}))

	// the outer /api/batch response is always 400 on a failed sub-request
	// (apis/batch.go: batchTransaction wraps every process() error, whatever
	// its real status, with e.BadRequestError via firstApiError).
	if status != 400 {
		t.Errorf("expected outer batch status 400, got %d: %s", status, body)
	}
	for _, want := range []string{`"status":400`, `"status":429`, `"requests":{"60"`} {
		if !strings.Contains(body, want) {
			t.Errorf("expected batch response to contain %q, got: %s", want, body)
		}
	}

	// rollback: not even the first (well within limit) creates persisted.
	if _, err := app.FindRecordById("tasks", id15("rl00000000000")); err == nil {
		t.Error("expected the whole batch to roll back once the 61st create hit the *:create rate limit")
	}
}

// The rate limiter key is the request's RealIP() alone
// (apis/middlewares_rate_limit.go: checkRateLimit uses `key := e.RealIP()`,
// with no reference to e.Auth) - so it is purely per-IP, not per-auth-record.
// Two different authenticated users behind the same IP share one bucket.
// This matters for SYNC_DESIGN's error taxonomy (open decision 4): a 429 for
// one device/user can be caused by a sibling device on the same network.
// (httptest.NewRequest defaults RemoteAddr to the same fake address for
// every request, which is exactly the "same IP" scenario this needs.)
func TestSyncBehaviorRateLimitIsPerIPNotPerAuthRecord(t *testing.T) {
	app, fx := newFixturedTestApp(t)
	defer app.Cleanup()
	mux := requestMux(t, app)

	// exhaust the *:create bucket (60/min) as user A ...
	for i := 0; i < 60; i++ {
		body := mustJSON(t, map[string]any{
			"id": id15(fmt.Sprintf("ipa%011d", i)), "user": fx.userA.Id,
			"name": fmt.Sprintf("ip task %d", i), "order": "a0", "status": "new", "when": "anytime",
		})
		status, respBody := doRequest(mux, http.MethodPost, "/api/collections/tasks/records", authHeader(fx.tokenA), body)
		if status != 200 {
			t.Fatalf("expected create %d to succeed while under the 60/min limit, got %d: %s", i, status, respBody)
		}
	}

	// ... then user B (same fake IP) is rejected too, even though B has made
	// zero requests of their own.
	body := mustJSON(t, map[string]any{
		"id": id15("ipbtask000000"), "user": fx.userB.Id,
		"name": "B task", "order": "a0", "status": "new", "when": "anytime",
	})
	status, respBody := doRequest(mux, http.MethodPost, "/api/collections/tasks/records", authHeader(fx.tokenB), body)
	if status != 429 {
		t.Errorf("expected B's create to be 429'd by A's usage (shared per-IP bucket), got %d: %s", status, respBody)
	}
	if !strings.Contains(respBody, `"status":429`) {
		t.Errorf("expected 429 body to contain the standard error shape, got: %s", respBody)
	}
}

// A rate-limited request gets a plain 429 with the standard PocketBase error
// shape ({"status":429,"message":"Too Many Requests.","data":{}}) and NO
// Retry-After header - confirmed by reading
// tools/router/error.go:NewTooManyRequestsError (never sets a response
// header) and apis/middlewares_rate_limit.go:checkRateLimit (calls
// e.TooManyRequestsError("", ...) with no header side effect). This test
// pins the body shape so the adapter's 429 branch (SYNC_DESIGN error
// taxonomy) knows it must invent its own backoff schedule - the server gives
// it nothing to go on.
func TestSyncBehaviorRateLimitResponseShapeHasNoRetryAfter(t *testing.T) {
	app, fx := newFixturedTestApp(t)
	defer app.Cleanup()
	mux := requestMux(t, app)

	for i := 0; i < 60; i++ {
		body := mustJSON(t, map[string]any{
			"id": id15(fmt.Sprintf("shp%011d", i)), "user": fx.userA.Id,
			"name": fmt.Sprintf("shape task %d", i), "order": "a0", "status": "new", "when": "anytime",
		})
		status, respBody := doRequest(mux, http.MethodPost, "/api/collections/tasks/records", authHeader(fx.tokenA), body)
		if status != 200 {
			t.Fatalf("expected warmup create %d to succeed, got %d: %s", i, status, respBody)
		}
	}

	body := mustJSON(t, map[string]any{
		"id": id15("shp00000060"), "user": fx.userA.Id,
		"name": "shape task 60", "order": "a0", "status": "new", "when": "anytime",
	})
	req := httptest.NewRequest(http.MethodPost, "/api/collections/tasks/records", strings.NewReader(body))
	req.Header.Set("content-type", "application/json")
	for k, v := range authHeader(fx.tokenA) {
		req.Header.Set(k, v)
	}
	rec := httptest.NewRecorder()
	mux.ServeHTTP(rec, req)

	if rec.Code != 429 {
		t.Fatalf("expected the 61st create to be 429, got %d: %s", rec.Code, rec.Body.String())
	}
	if retryAfter := rec.Result().Header.Get("Retry-After"); retryAfter != "" {
		t.Errorf("expected no Retry-After header on a 429, got %q", retryAfter)
	}
	respBody := rec.Body.String()
	for _, want := range []string{`"status":429`, `"data":{}`} {
		if !strings.Contains(respBody, want) {
			t.Errorf("expected 429 body to contain %q, got: %s", want, respBody)
		}
	}
}

// --- 4. `updated` precision and monotonicity ---

// SYNC_DESIGN's last-write-wins conflict rule (DATA_MODEL.md §6) and the
// planned own-echo handling (open decision 6) both may lean on `updated` as
// a version marker. This pins two facts read from
// core/field_autodate.go:AutodateField.Intercept and
// tools/types/datetime.go:DefaultDateLayout:
//  1. `updated` has millisecond precision ("2006-01-02 15:04:05.000Z").
//  2. A save with an otherwise-unchanged body still bumps `updated`: reading
//     the source, Intercept's InterceptorActionUpdateExecute branch sets
//     `now := types.NowDateTime()` unconditionally unless the field was
//     manually set to a *different* value with SetRaw - a no-op Save() does
//     not count as "manually set", so it always advances the clock. This
//     means the adapter CANNOT use "updated changed" as a proxy for "some
//     field actually changed" - own-echo detection needs a request id or
//     idempotent upsert instead (SYNC_DESIGN open decision 6).
func TestSyncBehaviorUpdatedBumpsOnNoOpSave(t *testing.T) {
	app, fx := newFixturedTestApp(t)
	defer app.Cleanup()

	task, err := app.FindRecordById("tasks", fx.taskA.Id)
	if err != nil {
		t.Fatalf("failed to find taskA: %v", err)
	}

	before := task.GetString("updated")
	if before == "" {
		t.Fatal("expected taskA to already have an `updated` value")
	}

	// millisecond precision, per DefaultDateLayout.
	if !regexp.MustCompile(`^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}\.\d{3}Z$`).MatchString(before) {
		t.Errorf("expected `updated` to have millisecond precision (YYYY-MM-DD HH:MM:SS.sssZ), got %q", before)
	}

	time.Sleep(5 * time.Millisecond) // ensure the clock actually moves

	// re-save without changing any field.
	if err := app.Save(task); err != nil {
		t.Fatalf("failed to no-op save taskA: %v", err)
	}

	after, err := app.FindRecordById("tasks", fx.taskA.Id)
	if err != nil {
		t.Fatalf("failed to re-find taskA: %v", err)
	}

	if after.GetString("updated") == before {
		t.Error("expected a no-op save to still bump `updated` (AutodateField always advances on update)")
	}
	if after.GetString("updated") <= before {
		t.Errorf("expected `updated` to have strictly advanced after the no-op save: before=%q after=%q", before, after.GetString("updated"))
	}
}

// --- 5. Unique-violation response, in a batch ---

// api_rules_test.go's TestAPIRulesTagCaseInsensitiveDedupe already covers
// the plain (non-batch) create case: 400 with `"status":400`. This test adds
// the batch case, which B3 didn't cover: the SAME duplicate-tag create,
// alongside an otherwise-valid sub-request, inside one /api/batch call.
// Confirms (a) the outer response is 400, (b) the failing sub-request's
// index and its nested response status/body shape are visible in
// data.requests.<index>.response, carrying the "validation_not_unique" field
// error, and (c) the whole batch - including the otherwise-valid
// sub-request - rolls back. This is exactly the mergeTag scenario
// SYNC_DESIGN's "Duplicate tag names" rule needs to detect and recover from.
func TestSyncBehaviorBatchUniqueTagViolationFailsWholeBatch(t *testing.T) {
	app, fx := newFixturedTestApp(t)
	defer app.Cleanup()

	okTaskId := id15("uniqbatchok00")

	body := map[string]any{
		"requests": []map[string]any{
			{
				"method": "POST",
				"url":    "/api/collections/tasks/records",
				"body": map[string]any{
					"id": okTaskId, "user": fx.userA.Id, "name": "fine on its own",
					"order": "a0", "status": "new", "when": "anytime",
				},
			},
			{
				// fx.tagA1 is already "Work" for A; case-insensitive dupe.
				"method": "POST",
				"url":    "/api/collections/tags/records",
				"body": map[string]any{
					"id": id15("uniqbatchtag0"), "user": fx.userA.Id, "name": "WORK",
				},
			},
		},
	}

	(&tests.ApiScenario{
		Name:           "batch: duplicate tag name fails its sub-request and rolls back the whole batch",
		Method:         http.MethodPost,
		URL:            "/api/batch",
		Headers:        authHeader(fx.tokenA),
		Body:           jsonBody(t, body),
		ExpectedStatus: 400,
		ExpectedContent: []string{
			`"status":400`,    // outer /api/batch response
			`"requests":{"1"`, // sub-request index 1 (the tag create) is the one that failed
			`"validation_not_unique"`,
		},
		TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
		DisableTestAppCleanup: true,
	}).Test(t)

	if _, err := app.FindRecordById("tasks", okTaskId); err == nil {
		t.Error("expected the whole batch to roll back; the otherwise-valid task create should not have persisted")
	}
}

// --- 6. Update/delete of a nonexistent id inside a batch ---

// Neither api_rules_test.go nor DATA_MODEL.md pins this: what happens when
// the adapter's rebase-on-reconnect logic (SYNC_DESIGN open decision 3)
// re-sends a queued update/delete for a record that was deleted remotely
// while offline, batched alongside other, valid writes. Answer: the
// individual sub-request 404s (same "denied looks like not-found" shape B3
// documents for single requests), which fails and rolls back the WHOLE
// batch, including otherwise-valid sub-requests. So a stale queued
// update/delete cannot be isolated by batching it with fresh writes - the
// adapter must detect staleness before batching, or split the flush.
//
// A hard DELETE is now locked to superusers only (DeleteRule = nil, W2) -
// clients never send one (a delete is a tombstone update instead, §6), so
// this uses a superuser token to keep pinning the nonexistent-id/rollback
// behavior this test is actually about, rather than the (now uninteresting,
// separately covered) "a plain user can't delete at all" 403.
func TestSyncBehaviorBatchNonexistentIdDeleteRollsBackWhole(t *testing.T) {
	app, fx := newFixturedTestApp(t)
	defer app.Cleanup()
	_, superToken := newSuperuser(t, app, "superadmin0", "admin@example.com")

	okTaskId := id15("nxidbatchok00")
	missingId := id15("doesnotexist0")

	body := map[string]any{
		"requests": []map[string]any{
			{
				"method": "POST",
				"url":    "/api/collections/tasks/records",
				"body": map[string]any{
					"id": okTaskId, "user": fx.userA.Id, "name": "fine on its own",
					"order": "a0", "status": "new", "when": "anytime",
				},
			},
			{
				"method": "DELETE",
				"url":    "/api/collections/tasks/records/" + missingId,
			},
		},
	}

	(&tests.ApiScenario{
		Name:           "batch: deleting a nonexistent id (as superuser) 404s its sub-request and rolls back the whole batch",
		Method:         http.MethodPost,
		URL:            "/api/batch",
		Headers:        authHeader(superToken),
		Body:           jsonBody(t, body),
		ExpectedStatus: 400, // outer batch response is 400 even though the failing sub-request is a 404
		ExpectedContent: []string{
			`"status":400`,
			`"requests":{"1"`,
			`"status":404`, // nested sub-request response status
		},
		TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
		DisableTestAppCleanup: true,
	}).Test(t)

	if _, err := app.FindRecordById("tasks", okTaskId); err == nil {
		t.Error("expected the whole batch to roll back; the otherwise-valid task create should not have persisted")
	}
}

// Same as above, for an update of a nonexistent id, in its own app so this
// test's single tests.ApiScenario.Test() call keeps to that helper's
// one-call-per-app contract (see requestMux's doc comment).
func TestSyncBehaviorBatchNonexistentIdUpdateRollsBackWhole(t *testing.T) {
	app, fx := newFixturedTestApp(t)
	defer app.Cleanup()

	missingId := id15("doesnotexist0")

	body := map[string]any{
		"requests": []map[string]any{
			{
				"method": "PATCH",
				"url":    "/api/collections/tasks/records/" + missingId,
				"body":   map[string]any{"name": "won't matter"},
			},
		},
	}

	(&tests.ApiScenario{
		Name:                  "batch: updating a nonexistent id 404s",
		Method:                http.MethodPost,
		URL:                   "/api/batch",
		Headers:               authHeader(fx.tokenA),
		Body:                  jsonBody(t, body),
		ExpectedStatus:        400,
		ExpectedContent:       []string{`"status":400`, `"requests":{"0"`, `"status":404`},
		TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
		DisableTestAppCleanup: true,
	}).Test(t)
}

// --- 7. Lost-response retry: re-creating an id that already exists ---
//
// SYNC_DESIGN.md §11's last bullets: if the network drops after a create's
// transaction commits but before the response reaches the client, the
// engine's retry resends the same batch and that create's id already
// exists. Since ids are random and client-generated (DATA_MODEL §1.8), an
// existing id can only be this device's own earlier write - so B5b's
// classifyError must recognize this shape and rewrite the create into an
// update instead of quarantining it as a generic permanent error.
//
// This test pins what PocketBase actually returns for a duplicate `id` on
// create, inside a batch, for the *same* user - the case the retry path
// must handle. core/base_collection_model.go's id field validates
// uniqueness via a `validation_not_unique` error on the `id` field
// (id is the collection's primary key, so this is a plain unique-index
// violation, same shape as tags.name's - see
// TestSyncBehaviorBatchUniqueTagViolationFailsWholeBatch).
func TestSyncBehaviorBatchRecreateExistingIdSameUserIsValidationNotUnique(t *testing.T) {
	app, fx := newFixturedTestApp(t)
	defer app.Cleanup()

	// fx.taskA already exists (created directly through app.Save in
	// newFixturedTestApp) - simulate the retry re-sending the same create
	// that, on the lost-response theory, already committed.
	otherOkId := id15("dupsameok000")

	body := map[string]any{
		"requests": []map[string]any{
			{
				"method": "POST",
				"url":    "/api/collections/tasks/records",
				"body": map[string]any{
					"id": otherOkId, "user": fx.userA.Id, "name": "would be fine on its own",
					"order": "a0", "status": "new", "when": "anytime",
				},
			},
			{
				"method": "POST",
				"url":    "/api/collections/tasks/records",
				"body": map[string]any{
					// same id as fx.taskA, same user, same collection - as if
					// this device's own earlier create actually landed.
					"id": fx.taskA.Id, "user": fx.userA.Id, "name": "A's task (retried create)",
					"order": "a0", "status": "new", "when": "anytime",
				},
			},
		},
	}

	(&tests.ApiScenario{
		Name:           "batch: recreating an id that already exists for the same user fails validation_not_unique on `id`",
		Method:         http.MethodPost,
		URL:            "/api/batch",
		Headers:        authHeader(fx.tokenA),
		Body:           jsonBody(t, body),
		ExpectedStatus: 400,
		ExpectedContent: []string{
			`"status":400`,
			`"requests":{"1"`, // the second sub-request (the id collision) is the one that failed
			`"validation_not_unique"`,
			`"id"`, // the failing field is `id`, not `name` or anything else
		},
		TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
		DisableTestAppCleanup: true,
	}).Test(t)

	// rollback: not even the otherwise-valid first create persisted.
	if _, err := app.FindRecordById("tasks", otherOkId); err == nil {
		t.Error("expected the whole batch to roll back; the otherwise-valid task create should not have persisted")
	}
}

// Same shape, but the colliding id belongs to ANOTHER user (fx.taskB, owned
// by userB) while the retry is sent as userA. Ids are random 15-char
// [a-z0-9] strings (DATA_MODEL §1.8), so a genuine cross-user collision is
// astronomically unlikely in practice - this test exists only to pin what
// PocketBase actually does in that case, in case the client ever needs to
// distinguish it from the same-user case. Answer: `id` is a global primary
// key for the collection (not scoped by any API rule, since API rules only
// gate which records a request can see/touch, not whether an id string is
// already taken), so the response is byte-for-byte the same
// validation_not_unique-on-`id` shape as the same-user case - the create
// rule (@request.body.user = @request.auth.id) is only checked once the
// uniqueness/save validation has already failed. The client therefore
// cannot tell "my own earlier write" from "a hash collision with someone
// else's id" from the response alone; per SYNC_DESIGN §1.8 this is treated
// as the former (ids are client-generated by this device), so the retry
// path in batch.ts always rewrites to an update rather than trying to
// distinguish the two.
func TestSyncBehaviorBatchRecreateExistingIdAnotherUserIsSameValidationShape(t *testing.T) {
	app, fx := newFixturedTestApp(t)
	defer app.Cleanup()

	body := map[string]any{
		"requests": []map[string]any{
			{
				"method": "POST",
				"url":    "/api/collections/tasks/records",
				"body": map[string]any{
					// fx.taskB.Id already exists, owned by userB - userA
					// "retries" a create using that same id.
					"id": fx.taskB.Id, "user": fx.userA.Id, "name": "collides with B's task id",
					"order": "a0", "status": "new", "when": "anytime",
				},
			},
		},
	}

	(&tests.ApiScenario{
		Name:           "batch: recreating an id that belongs to another user gets the same validation_not_unique(id) shape",
		Method:         http.MethodPost,
		URL:            "/api/batch",
		Headers:        authHeader(fx.tokenA),
		Body:           jsonBody(t, body),
		ExpectedStatus: 400,
		ExpectedContent: []string{
			`"status":400`,
			`"requests":{"0"`,
			`"validation_not_unique"`,
			`"id"`,
		},
		TestAppFactory:        func(t testing.TB) *tests.TestApp { return app },
		DisableTestAppCleanup: true,
	}).Test(t)

	// fx.taskB is untouched - still owned by userB.
	unchanged, err := app.FindRecordById("tasks", fx.taskB.Id)
	if err != nil {
		t.Fatalf("expected taskB to still exist: %v", err)
	}
	if unchanged.GetString("user") != fx.userB.Id {
		t.Errorf("expected taskB to remain owned by userB, got user=%q", unchanged.GetString("user"))
	}
}
