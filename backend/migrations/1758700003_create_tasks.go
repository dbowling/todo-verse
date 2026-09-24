package migrations

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// Creates the `tasks` base collection. See DATA_MODEL.md §5.1 (`tasks`) and §5.2 (API rules).
func init() {
	m.Register(func(app core.App) error {
		users, err := app.FindCollectionByNameOrId("users")
		if err != nil {
			return err
		}
		tags, err := app.FindCollectionByNameOrId("tags")
		if err != nil {
			return err
		}
		projects, err := app.FindCollectionByNameOrId("projects")
		if err != nil {
			return err
		}

		collection := core.NewBaseCollection("tasks")

		collection.Fields.Add(
			// --- shared item fields (DATA_MODEL §1.1) ---
			&core.TextField{
				Name: "name",
				Max:  1000,
			},
			&core.TextField{
				Name: "notes",
				// Max well above PocketBase's default 5000-char limit (applied
				// when Max is 0) - a longer note would otherwise be rejected
				// forever by the server and wedge the client's sync queue.
				Max: 100000,
			},
			&core.TextField{
				Name:     "order",
				Required: true,
				Max:      255,
			},
			&core.SelectField{
				Name:      "status",
				Required:  true,
				MaxSelect: 1,
				Values:    []string{"new", "completed", "canceled"},
			},
			&core.SelectField{
				Name:      "when",
				Required:  true,
				MaxSelect: 1,
				Values:    []string{"today", "upcoming", "anytime", "someday"},
			},
			&core.BoolField{
				Name: "isDeleted",
			},
			&core.DateField{
				Name: "deadline",
			},
			&core.DateField{
				Name: "upcomingAt",
			},
			&core.DateField{
				Name: "processedAt",
			},
			&core.DateField{
				Name: "deletedAt",
			},
			&core.RelationField{
				Name:          "tags",
				CollectionId:  tags.Id,
				MaxSelect:     999,
				CascadeDelete: false,
			},
			&core.RelationField{
				Name:          "user",
				Required:      true,
				CollectionId:  users.Id,
				MaxSelect:     1,
				CascadeDelete: true,
			},
			&core.AutodateField{
				Name:     "created",
				OnCreate: true,
			},
			&core.AutodateField{
				Name:     "updated",
				OnCreate: true,
				OnUpdate: true,
			},

			// --- task-only fields (DATA_MODEL §1.2) ---
			&core.RelationField{
				Name:          "project",
				CollectionId:  projects.Id,
				MaxSelect:     1,
				CascadeDelete: true, // reproduces "Empty Trash" removing a deleted project's tasks
			},
			&core.BoolField{
				Name: "isInbox",
			},
			&core.JSONField{
				Name: "subtasks",
				// Default []: no MaxSize override, not required (an empty array is valid).
			},
		)

		collection.Indexes = []string{
			fmt.Sprintf("CREATE INDEX `idx_tasks_user_isDeleted` ON `%s` (`user`, `isDeleted`)", collection.Name),
			fmt.Sprintf("CREATE INDEX `idx_tasks_user_project` ON `%s` (`user`, `project`)", collection.Name),
			fmt.Sprintf("CREATE INDEX `idx_tasks_user_when` ON `%s` (`user`, `when`)", collection.Name),
		}

		// Per-user isolation, plus relation-ownership hardening so a task
		// can't be pointed at another user's project or tags (DATA_MODEL §5.2).
		listRule := "@request.auth.id != \"\" && user = @request.auth.id"
		viewRule := listRule
		createRule := "@request.auth.id != \"\" && " +
			"@request.body.user = @request.auth.id && " +
			"(@request.body.project = \"\" || @request.body.project.user = @request.auth.id) && " +
			"(@request.body.tags:length = 0 || @request.body.tags.user = @request.auth.id)"
		updateRule := "user = @request.auth.id && " +
			"(@request.body.user:isset = false || @request.body.user = @request.auth.id) && " +
			"(@request.body.project:isset = false || @request.body.project = \"\" || @request.body.project.user = @request.auth.id) && " +
			"(@request.body.tags:isset = false || @request.body.tags:length = 0 || @request.body.tags.user = @request.auth.id)"
		deleteRule := "user = @request.auth.id"

		collection.ListRule = &listRule
		collection.ViewRule = &viewRule
		collection.CreateRule = &createRule
		collection.UpdateRule = &updateRule
		collection.DeleteRule = &deleteRule

		return app.Save(collection)
	}, func(app core.App) error {
		collection, err := app.FindCollectionByNameOrId("tasks")
		if err != nil {
			return err
		}
		return app.Delete(collection)
	})
}
