package migrations

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// Creates the `projects` base collection. See DATA_MODEL.md §5.1 (`projects`) and §5.2 (API rules).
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

		collection := core.NewBaseCollection("projects")

		collection.Fields.Add(
			&core.TextField{
				Name: "name",
				// Not required: new items start with an empty name (DATA_MODEL §1.1).
				Max: 1000,
			},
			&core.TextField{
				Name: "notes",
				// Not required: empty allowed. Max well above PocketBase's default
				// 5000-char limit (applied when Max is 0) - a longer note would
				// otherwise be rejected forever by the server and wedge the
				// client's sync queue.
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
				// Not required: a required bool field rejects `false`.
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
		)

		collection.Indexes = []string{
			fmt.Sprintf("CREATE INDEX `idx_projects_user_isDeleted` ON `%s` (`user`, `isDeleted`)", collection.Name),
			fmt.Sprintf("CREATE INDEX `idx_projects_user_when` ON `%s` (`user`, `when`)", collection.Name),
		}

		// Per-user isolation, plus tag-ownership hardening so a project can't
		// reference another user's tag (DATA_MODEL §5.2).
		listRule := "@request.auth.id != \"\" && user = @request.auth.id"
		viewRule := listRule
		createRule := "@request.auth.id != \"\" && " +
			"@request.body.user = @request.auth.id && " +
			"(@request.body.tags:length = 0 || @request.body.tags.user = @request.auth.id)"
		updateRule := "user = @request.auth.id && " +
			"(@request.body.user:isset = false || @request.body.user = @request.auth.id) && " +
			"(@request.body.tags:isset = false || @request.body.tags:length = 0 || @request.body.tags.user = @request.auth.id)"
		deleteRule := "user = @request.auth.id"

		collection.ListRule = &listRule
		collection.ViewRule = &viewRule
		collection.CreateRule = &createRule
		collection.UpdateRule = &updateRule
		collection.DeleteRule = &deleteRule

		return app.Save(collection)
	}, func(app core.App) error {
		collection, err := app.FindCollectionByNameOrId("projects")
		if err != nil {
			return err
		}
		return app.Delete(collection)
	})
}
