package main

import (
	"strings"
	"testing"

	"github.com/pocketbase/pocketbase/core"
	"github.com/pocketbase/pocketbase/tests"

	"toverse/backend/hooks"
	// registered via main.go's blank import in this same package
)

// newMigratedTestApp boots a fresh, isolated test app (tests.NewTestApp
// clones an empty temp data dir) and applies every migration registered in
// backend/migrations - the same schema `mise run backend` and `mise run
// seed` build on. Caller must defer app.Cleanup().
func newMigratedTestApp(t *testing.T) *tests.TestApp {
	t.Helper()

	app, err := tests.NewTestApp()
	if err != nil {
		t.Fatalf("failed to create test app: %v", err)
	}

	if err := app.RunAllMigrations(); err != nil {
		app.Cleanup()
		t.Fatalf("failed to run migrations: %v", err)
	}

	// The same hooks main.go registers (P2: a new user gets a user_settings record).
	hooks.Register(app)

	return app
}

func TestMigrationsCreateTagsCollection(t *testing.T) {
	app := newMigratedTestApp(t)
	defer app.Cleanup()

	collection, err := app.FindCollectionByNameOrId("tags")
	if err != nil {
		t.Fatalf("tags collection not found: %v", err)
	}

	if collection.Type != core.CollectionTypeBase {
		t.Errorf("expected tags to be a base collection, got %q", collection.Type)
	}

	for _, name := range []string{"name", "user", "created", "updated"} {
		if collection.Fields.GetByName(name) == nil {
			t.Errorf("tags: expected field %q", name)
		}
	}

	if userField, ok := collection.Fields.GetByName("user").(*core.RelationField); !ok {
		t.Error("tags.user is not a relation field")
	} else if !userField.CascadeDelete {
		t.Error("tags.user should cascade delete")
	}

	if !hasIndexOn(collection, "idx_tags_user_name") {
		t.Error("expected a unique (user, name) index on tags")
	}
	if !hasIndexOn(collection, "NOCASE") {
		t.Error("expected the tags (user, name) index to be case-insensitive (COLLATE NOCASE)")
	}
	if !hasIndexOn(collection, "WHERE `deletedAt` = ''") {
		t.Error("expected the tags (user, name) index to be partial: WHERE `deletedAt` = '' (W2, so a deleted tag's name can be reused)")
	}

	if f, ok := collection.Fields.GetByName("name").(*core.TextField); !ok {
		t.Error("tags.name is not a text field")
	} else if f.Max != 200 {
		t.Errorf("tags.name Max = %d, want 200", f.Max)
	}

	if collection.Fields.GetByName("deletedAt") == nil {
		t.Error("tags: expected field \"deletedAt\" (W2 tombstones)")
	}

	assertRule(t, "tags.listRule", collection.ListRule, "user = @request.auth.id")
	assertRule(t, "tags.createRule", collection.CreateRule, "@request.body.user = @request.auth.id")
	if collection.DeleteRule != nil {
		t.Errorf("tags.deleteRule should be locked (nil / superuser-only) after W2, got %q", *collection.DeleteRule)
	}
}

func TestMigrationsCreateProjectsCollection(t *testing.T) {
	app := newMigratedTestApp(t)
	defer app.Cleanup()

	collection, err := app.FindCollectionByNameOrId("projects")
	if err != nil {
		t.Fatalf("projects collection not found: %v", err)
	}

	for _, name := range []string{
		"name", "notes", "order", "status", "when", "isDeleted",
		"deadline", "upcomingAt", "processedAt", "deletedAt", "purgedAt", "tags", "user",
		"created", "updated",
	} {
		if collection.Fields.GetByName(name) == nil {
			t.Errorf("projects: expected field %q", name)
		}
	}

	// bool fields must not be required (a required bool rejects `false`)
	if f, ok := collection.Fields.GetByName("isDeleted").(*core.BoolField); !ok {
		t.Error("projects.isDeleted is not a bool field")
	} else if f.Required {
		t.Error("projects.isDeleted must not be required")
	}

	if f, ok := collection.Fields.GetByName("order").(*core.TextField); !ok {
		t.Error("projects.order is not a text field")
	} else if !f.Required {
		t.Error("projects.order must be required")
	} else if f.Max != 255 {
		t.Errorf("projects.order Max = %d, want 255", f.Max)
	}

	if f, ok := collection.Fields.GetByName("name").(*core.TextField); !ok {
		t.Error("projects.name is not a text field")
	} else if f.Max != 1000 {
		t.Errorf("projects.name Max = %d, want 1000", f.Max)
	}

	if f, ok := collection.Fields.GetByName("notes").(*core.TextField); !ok {
		t.Error("projects.notes is not a text field")
	} else if f.Max != 100000 {
		t.Errorf("projects.notes Max = %d, want 100000", f.Max)
	}

	if f, ok := collection.Fields.GetByName("status").(*core.SelectField); !ok {
		t.Error("projects.status is not a select field")
	} else if !f.Required {
		t.Error("projects.status must be required")
	}

	if !hasIndexOn(collection, "idx_projects_user_isDeleted") {
		t.Error("expected a (user, isDeleted) index on projects")
	}
	if !hasIndexOn(collection, "idx_projects_user_when") {
		t.Error("expected a (user, when) index on projects")
	}

	assertRule(t, "projects.createRule", collection.CreateRule, "@request.body.tags.deletedAt = \"\"")
	assertRule(t, "projects.updateRule", collection.UpdateRule, "@request.body.tags.deletedAt = \"\"")
	if collection.DeleteRule != nil {
		t.Errorf("projects.deleteRule should be locked (nil / superuser-only) after W2, got %q", *collection.DeleteRule)
	}
}

func TestMigrationsCreateTasksCollection(t *testing.T) {
	app := newMigratedTestApp(t)
	defer app.Cleanup()

	collection, err := app.FindCollectionByNameOrId("tasks")
	if err != nil {
		t.Fatalf("tasks collection not found: %v", err)
	}

	for _, name := range []string{
		"name", "notes", "order", "status", "when", "isDeleted",
		"deadline", "upcomingAt", "processedAt", "deletedAt", "purgedAt", "tags", "user",
		"created", "updated", "project", "isInbox", "subtasks",
	} {
		if collection.Fields.GetByName(name) == nil {
			t.Errorf("tasks: expected field %q", name)
		}
	}

	if f, ok := collection.Fields.GetByName("isInbox").(*core.BoolField); !ok {
		t.Error("tasks.isInbox is not a bool field")
	} else if f.Required {
		t.Error("tasks.isInbox must not be required")
	}

	if projectField, ok := collection.Fields.GetByName("project").(*core.RelationField); !ok {
		t.Error("tasks.project is not a relation field")
	} else if !projectField.CascadeDelete {
		t.Error("tasks.project should cascade delete (Empty Trash removes a deleted project's tasks)")
	}

	if _, ok := collection.Fields.GetByName("subtasks").(*core.JSONField); !ok {
		t.Error("tasks.subtasks is not a json field")
	}

	if f, ok := collection.Fields.GetByName("name").(*core.TextField); !ok {
		t.Error("tasks.name is not a text field")
	} else if f.Max != 1000 {
		t.Errorf("tasks.name Max = %d, want 1000", f.Max)
	}

	if f, ok := collection.Fields.GetByName("notes").(*core.TextField); !ok {
		t.Error("tasks.notes is not a text field")
	} else if f.Max != 100000 {
		t.Errorf("tasks.notes Max = %d, want 100000", f.Max)
	}

	if f, ok := collection.Fields.GetByName("order").(*core.TextField); !ok {
		t.Error("tasks.order is not a text field")
	} else if f.Max != 255 {
		t.Errorf("tasks.order Max = %d, want 255", f.Max)
	}

	for _, idx := range []string{"idx_tasks_user_isDeleted", "idx_tasks_user_project", "idx_tasks_user_when"} {
		if !hasIndexOn(collection, idx) {
			t.Errorf("expected index %q on tasks", idx)
		}
	}

	assertRule(t, "tasks.createRule", collection.CreateRule, "@request.body.project.user = @request.auth.id")
	assertRule(t, "tasks.createRule", collection.CreateRule, "@request.body.tags.user = @request.auth.id")
	assertRule(t, "tasks.createRule", collection.CreateRule, "@request.body.project.purgedAt = \"\"")
	assertRule(t, "tasks.createRule", collection.CreateRule, "@request.body.tags.deletedAt = \"\"")
	assertRule(t, "tasks.updateRule", collection.UpdateRule, "@request.body.project.user = @request.auth.id")
	assertRule(t, "tasks.updateRule", collection.UpdateRule, "@request.body.project.purgedAt = \"\"")
	assertRule(t, "tasks.updateRule", collection.UpdateRule, "@request.body.tags.deletedAt = \"\"")
	if collection.DeleteRule != nil {
		t.Errorf("tasks.deleteRule should be locked (nil / superuser-only) after W2, got %q", *collection.DeleteRule)
	}
}

func TestMigrationsLockUsersCollection(t *testing.T) {
	app := newMigratedTestApp(t)
	defer app.Cleanup()

	users, err := app.FindCollectionByNameOrId("users")
	if err != nil {
		t.Fatalf("users collection not found: %v", err)
	}

	if users.CreateRule != nil {
		t.Errorf("users.createRule should be locked (nil / superuser-only), got %q", *users.CreateRule)
	}
	if users.DeleteRule != nil {
		t.Errorf("users.deleteRule should be locked (nil), got %q", *users.DeleteRule)
	}

	assertRule(t, "users.listRule", users.ListRule, "id = @request.auth.id")
	assertRule(t, "users.viewRule", users.ViewRule, "id = @request.auth.id")
	assertRule(t, "users.updateRule", users.UpdateRule, "id = @request.auth.id")

	if !users.PasswordAuth.Enabled {
		t.Error("users password auth should stay enabled")
	}
	if users.OAuth2.Enabled {
		t.Error("users OAuth2 should be disabled")
	}
	if users.OTP.Enabled {
		t.Error("users OTP should be disabled")
	}
}

func TestMigrationsAppSettings(t *testing.T) {
	app := newMigratedTestApp(t)
	defer app.Cleanup()

	settings := app.Settings()

	if settings.Meta.AppName != "Toverse" {
		t.Errorf("expected app name Toverse, got %q", settings.Meta.AppName)
	}
	if !settings.Batch.Enabled {
		t.Error("expected the batch API to be enabled")
	}
	if settings.Batch.MaxRequests <= 0 {
		t.Error("expected a positive batch max requests limit")
	}
	if !settings.RateLimits.Enabled {
		t.Error("expected the rate limiter to be enabled")
	}
	if len(settings.RateLimits.Rules) == 0 {
		t.Error("expected at least one rate limit rule")
	}
	if settings.SMTP.Enabled {
		t.Error("SMTP should not be configured by this migration")
	}
}

func TestMigrationsCreateFeatureFlagsCollection(t *testing.T) {
	app := newMigratedTestApp(t)
	defer app.Cleanup()

	collection, err := app.FindCollectionByNameOrId("feature_flags")
	if err != nil {
		t.Fatalf("feature_flags collection not found: %v", err)
	}

	if collection.Type != core.CollectionTypeBase {
		t.Errorf("expected feature_flags to be a base collection, got %q", collection.Type)
	}

	for _, name := range []string{"key", "enabled", "description", "userOptIn", "title", "details", "created", "updated"} {
		if collection.Fields.GetByName(name) == nil {
			t.Errorf("feature_flags: expected field %q", name)
		}
	}

	if f, ok := collection.Fields.GetByName("key").(*core.TextField); !ok {
		t.Error("feature_flags.key is not a text field")
	} else {
		if !f.Required {
			t.Error("feature_flags.key must be required")
		}
		if f.Max != 100 {
			t.Errorf("feature_flags.key Max = %d, want 100", f.Max)
		}
		if f.Pattern == "" {
			t.Error("feature_flags.key should have a pattern")
		}
	}

	if f, ok := collection.Fields.GetByName("enabled").(*core.BoolField); !ok {
		t.Error("feature_flags.enabled is not a bool field")
	} else if f.Required {
		t.Error("feature_flags.enabled must not be required")
	}

	if f, ok := collection.Fields.GetByName("description").(*core.TextField); !ok {
		t.Error("feature_flags.description is not a text field")
	} else if f.Max != 1000 {
		t.Errorf("feature_flags.description Max = %d, want 1000", f.Max)
	}

	if f, ok := collection.Fields.GetByName("userOptIn").(*core.BoolField); !ok {
		t.Error("feature_flags.userOptIn is not a bool field")
	} else if f.Required {
		t.Error("feature_flags.userOptIn must not be required")
	}

	if f, ok := collection.Fields.GetByName("title").(*core.TextField); !ok {
		t.Error("feature_flags.title is not a text field")
	} else if f.Max != 100 {
		t.Errorf("feature_flags.title Max = %d, want 100", f.Max)
	}

	if f, ok := collection.Fields.GetByName("details").(*core.TextField); !ok {
		t.Error("feature_flags.details is not a text field")
	} else if f.Max != 2000 {
		t.Errorf("feature_flags.details Max = %d, want 2000", f.Max)
	}

	if !hasIndexOn(collection, "idx_feature_flags_key") {
		t.Error("expected a unique index on feature_flags.key")
	}

	assertRule(t, "feature_flags.listRule", collection.ListRule, "@request.auth.id != \"\"")
	assertRule(t, "feature_flags.viewRule", collection.ViewRule, "@request.auth.id != \"\"")
	if collection.CreateRule != nil {
		t.Errorf("feature_flags.createRule should be locked (nil / superuser-only), got %q", *collection.CreateRule)
	}
	if collection.UpdateRule != nil {
		t.Errorf("feature_flags.updateRule should be locked (nil / superuser-only), got %q", *collection.UpdateRule)
	}
	if collection.DeleteRule != nil {
		t.Errorf("feature_flags.deleteRule should be locked (nil / superuser-only), got %q", *collection.DeleteRule)
	}

	// Seeded flags (FEATURE_FLAGS.md §2, §6 step 1), off but opt-in with user-facing copy (F6).
	for _, key := range []string{"view.kanban", "view.eisenhower", "item.commitments"} {
		record, err := app.FindFirstRecordByFilter("feature_flags", "key = {:key}", map[string]any{"key": key})
		if err != nil {
			t.Errorf("expected a seeded feature_flags record for %q: %v", key, err)
			continue
		}
		if record.GetBool("enabled") {
			t.Errorf("seeded flag %q should be off", key)
		}
		if !record.GetBool("userOptIn") {
			t.Errorf("seeded flag %q should be userOptIn (F6)", key)
		}
		if record.GetString("title") == "" {
			t.Errorf("seeded flag %q should have a title (F6)", key)
		}
		if record.GetString("details") == "" {
			t.Errorf("seeded flag %q should have details (F6)", key)
		}
	}
}

// AF1 (AREAS_AND_OKRS AE8): `area.focus` is seeded off and admin-only - not opt-in, no user-facing copy.
func TestMigrationsSeedAreaFocusFlag(t *testing.T) {
	app := newMigratedTestApp(t)
	defer app.Cleanup()

	record, err := app.FindFirstRecordByFilter("feature_flags", "key = {:key}", map[string]any{"key": "area.focus"})
	if err != nil {
		t.Fatalf("expected a seeded feature_flags record for area.focus: %v", err)
	}
	if record.GetBool("enabled") {
		t.Error("area.focus should be seeded off")
	}
	if record.GetBool("userOptIn") {
		t.Error("area.focus must be admin-only (not userOptIn, AE8)")
	}
	if record.GetString("title") != "" || record.GetString("details") != "" {
		t.Error("area.focus is admin-only and needs no title or details")
	}
}

func TestMigrationsCreateUserFeatureFlagsCollection(t *testing.T) {
	app := newMigratedTestApp(t)
	defer app.Cleanup()

	collection, err := app.FindCollectionByNameOrId("user_feature_flags")
	if err != nil {
		t.Fatalf("user_feature_flags collection not found: %v", err)
	}

	for _, name := range []string{"user", "flag", "enabled", "created", "updated"} {
		if collection.Fields.GetByName(name) == nil {
			t.Errorf("user_feature_flags: expected field %q", name)
		}
	}

	if userField, ok := collection.Fields.GetByName("user").(*core.RelationField); !ok {
		t.Error("user_feature_flags.user is not a relation field")
	} else {
		if !userField.Required {
			t.Error("user_feature_flags.user must be required")
		}
		if !userField.CascadeDelete {
			t.Error("user_feature_flags.user should cascade delete")
		}
	}

	if flagField, ok := collection.Fields.GetByName("flag").(*core.RelationField); !ok {
		t.Error("user_feature_flags.flag is not a relation field")
	} else {
		if !flagField.Required {
			t.Error("user_feature_flags.flag must be required")
		}
		if !flagField.CascadeDelete {
			t.Error("user_feature_flags.flag should cascade delete")
		}
	}

	if f, ok := collection.Fields.GetByName("enabled").(*core.BoolField); !ok {
		t.Error("user_feature_flags.enabled is not a bool field")
	} else if f.Required {
		t.Error("user_feature_flags.enabled must not be required")
	}

	if !hasIndexOn(collection, "idx_user_feature_flags_user_flag") {
		t.Error("expected a unique (user, flag) index on user_feature_flags")
	}

	assertRule(t, "user_feature_flags.listRule", collection.ListRule, "user = @request.auth.id")
	assertRule(t, "user_feature_flags.viewRule", collection.ViewRule, "user = @request.auth.id")

	// F6 (FEATURE_FLAGS.md §2 "Since F6", FF7): the owner may create/update/delete their own
	// override, but only on a flag marked userOptIn.
	assertRule(t, "user_feature_flags.createRule", collection.CreateRule,
		"@request.auth.id != \"\" && @request.body.user = @request.auth.id && @request.body.flag.userOptIn = true")
	assertRule(t, "user_feature_flags.updateRule", collection.UpdateRule,
		"user = @request.auth.id && flag.userOptIn = true && "+
			"(@request.body.user:isset = false || @request.body.user = @request.auth.id) && "+
			"(@request.body.flag:isset = false || @request.body.flag = flag)")
	assertRule(t, "user_feature_flags.deleteRule", collection.DeleteRule,
		"user = @request.auth.id && flag.userOptIn = true")
}

func hasIndexOn(collection *core.Collection, indexName string) bool {
	for _, idx := range collection.Indexes {
		if containsCI(idx, indexName) {
			return true
		}
	}
	return false
}

func containsCI(haystack, needle string) bool {
	return len(haystack) >= len(needle) &&
		(func() bool {
			for i := 0; i+len(needle) <= len(haystack); i++ {
				if haystack[i:i+len(needle)] == needle {
					return true
				}
			}
			return false
		})()
}

func assertRule(t *testing.T, label string, rule *string, wantSubstring string) {
	t.Helper()
	if rule == nil {
		t.Errorf("%s: expected a rule containing %q, got nil (locked)", label, wantSubstring)
		return
	}
	if !containsCI(*rule, wantSubstring) {
		t.Errorf("%s: expected rule to contain %q, got %q", label, wantSubstring, *rule)
	}
}

// E4 (VIEWS_SPEC.md §2.2): `importance` is an optional select on tasks and projects. Empty means
// "undecided" ON PURPOSE (EM3) - a record created without it must come back empty, not defaulted.
func TestMigrationsImportance(t *testing.T) {
	app, fx := newFixturedTestApp(t)
	defer app.Cleanup()

	for _, name := range []string{"tasks", "projects"} {
		collection, err := app.FindCollectionByNameOrId(name)
		if err != nil {
			t.Fatalf("%s collection not found: %v", name, err)
		}
		field, ok := collection.Fields.GetByName("importance").(*core.SelectField)
		if !ok {
			t.Fatalf("%s.importance is not a select field", name)
		}
		if field.Required {
			t.Errorf("%s.importance must not be required (empty = undecided, EM3)", name)
		}
		if field.MaxSelect != 1 {
			t.Errorf("%s.importance MaxSelect = %d, want 1", name, field.MaxSelect)
		}
		want := []string{"notImportant", "important", "committed"}
		if len(field.Values) != len(want) {
			t.Fatalf("%s.importance values = %v, want %v", name, field.Values, want)
		}
		for i, v := range want {
			if field.Values[i] != v {
				t.Errorf("%s.importance values = %v, want %v", name, field.Values, want)
			}
		}
	}

	for _, record := range []*core.Record{fx.taskA, fx.projectA} {
		if got := record.GetString("importance"); got != "" {
			t.Errorf("%s: a record created without importance should be undecided (\"\"), got %q", record.Collection().Name, got)
		}

		for _, value := range []string{"notImportant", "important", "committed", ""} {
			record.Set("importance", value)
			if err := app.Save(record); err != nil {
				t.Errorf("%s: saving importance %q failed: %v", record.Collection().Name, value, err)
			}
		}

		record.Set("importance", "urgent")
		if err := app.Save(record); err == nil {
			t.Errorf("%s: an unknown importance value should be rejected", record.Collection().Name)
		}
	}
}

// P2 (PREFERENCES.md §4): `user_settings` is one record per user. Preferences are optional selects (empty =
// default, PE2); clients never create or delete it (PE1, PE6).
func TestMigrationsCreateUserSettingsCollection(t *testing.T) {
	app := newMigratedTestApp(t)
	defer app.Cleanup()

	collection, err := app.FindCollectionByNameOrId("user_settings")
	if err != nil {
		t.Fatalf("user_settings collection not found: %v", err)
	}
	if collection.Type != core.CollectionTypeBase {
		t.Errorf("expected user_settings to be a base collection, got %q", collection.Type)
	}

	if f, ok := collection.Fields.GetByName("user").(*core.RelationField); !ok {
		t.Error("user_settings.user is not a relation field")
	} else {
		if !f.Required || f.MaxSelect != 1 {
			t.Errorf("user_settings.user: required=%v maxSelect=%d, want required and 1", f.Required, f.MaxSelect)
		}
		if !f.CascadeDelete {
			t.Error("user_settings.user should cascade delete (PE6)")
		}
	}

	for name, values := range map[string][]string{
		"weekStartsOn":  {"sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"},
		"urgencyWindow": {"today", "2days", "3days", "7days"},
	} {
		f, ok := collection.Fields.GetByName(name).(*core.SelectField)
		if !ok {
			t.Errorf("user_settings.%s is not a select field", name)
			continue
		}
		if f.Required {
			t.Errorf("user_settings.%s must not be required (empty = default, PE2)", name)
		}
		if f.MaxSelect != 1 {
			t.Errorf("user_settings.%s maxSelect = %d, want 1", name, f.MaxSelect)
		}
		if strings.Join(f.Values, ",") != strings.Join(values, ",") {
			t.Errorf("user_settings.%s values = %v, want %v", name, f.Values, values)
		}
	}

	if !hasIndexOn(collection, "CREATE UNIQUE INDEX `idx_user_settings_user`") {
		t.Error("expected a unique index idx_user_settings_user on user_settings (user)")
	}

	assertRule(t, "user_settings.listRule", collection.ListRule, "user = @request.auth.id")
	assertRule(t, "user_settings.viewRule", collection.ViewRule, "user = @request.auth.id")
	assertRule(t, "user_settings.updateRule", collection.UpdateRule, "@request.body.user:isset = false")
	assertRule(t, "user_settings.updateRule", collection.UpdateRule, "@request.body.user = @request.auth.id")
	if collection.CreateRule != nil {
		t.Errorf("user_settings.createRule should be locked (nil), got %q", *collection.CreateRule)
	}
	if collection.DeleteRule != nil {
		t.Errorf("user_settings.deleteRule should be locked (nil), got %q", *collection.DeleteRule)
	}
}

// AF1 (AREAS_AND_OKRS.md §3.6): `tags.isArea` / `tags.areaOrder` and `projects.areaOrder`. isArea must not be
// required (a required bool rejects `false`); records written without the new fields read back empty.
func TestMigrationsAreas(t *testing.T) {
	app, fx := newFixturedTestApp(t)
	defer app.Cleanup()

	tags, err := app.FindCollectionByNameOrId("tags")
	if err != nil {
		t.Fatalf("tags collection not found: %v", err)
	}
	if f, ok := tags.Fields.GetByName("isArea").(*core.BoolField); !ok {
		t.Error("tags.isArea is not a bool field")
	} else if f.Required {
		t.Error("tags.isArea must not be required (a required bool rejects false)")
	}
	if f, ok := tags.Fields.GetByName("areaOrder").(*core.TextField); !ok {
		t.Error("tags.areaOrder is not a text field")
	} else if f.Required || f.Max != 255 {
		t.Errorf("tags.areaOrder: required=%v max=%d, want optional and 255", f.Required, f.Max)
	}

	projects, err := app.FindCollectionByNameOrId("projects")
	if err != nil {
		t.Fatalf("projects collection not found: %v", err)
	}
	if f, ok := projects.Fields.GetByName("areaOrder").(*core.JSONField); !ok {
		t.Error("projects.areaOrder is not a json field")
	} else if f.Required {
		t.Error("projects.areaOrder must not be required")
	}

	if fx.tagA1.GetBool("isArea") {
		t.Error("a tag created without isArea should not be an area")
	}
	if got := fx.tagA1.GetString("areaOrder"); got != "" {
		t.Errorf("a tag created without areaOrder should read empty, got %q", got)
	}

	fx.tagA1.Set("isArea", true)
	fx.tagA1.Set("areaOrder", "a0")
	if err := app.Save(fx.tagA1); err != nil {
		t.Errorf("saving an area tag failed: %v", err)
	}
	fx.tagA1.Set("isArea", false)
	fx.tagA1.Set("areaOrder", "")
	if err := app.Save(fx.tagA1); err != nil {
		t.Errorf("demoting an area tag (isArea false) failed: %v", err)
	}

	fx.projectA.Set("areaOrder", map[string]string{fx.tagA1.Id: "a0", fx.tagA2.Id: "a1"})
	if err := app.Save(fx.projectA); err != nil {
		t.Fatalf("saving projects.areaOrder failed: %v", err)
	}
	reloaded, err := app.FindRecordById("projects", fx.projectA.Id)
	if err != nil {
		t.Fatal(err)
	}
	var got map[string]string
	if err := reloaded.UnmarshalJSONField("areaOrder", &got); err != nil {
		t.Fatalf("projects.areaOrder did not round-trip as json: %v", err)
	}
	if got[fx.tagA1.Id] != "a0" || got[fx.tagA2.Id] != "a1" {
		t.Errorf("projects.areaOrder = %v, want both keys back", got)
	}
}
