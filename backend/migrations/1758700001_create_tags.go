package migrations

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// Creates the `tags` base collection. See DATA_MODEL.md §5.1 (`tags`) and §5.2 (API rules).
func init() {
	m.Register(func(app core.App) error {
		users, err := app.FindCollectionByNameOrId("users")
		if err != nil {
			return err
		}

		collection := core.NewBaseCollection("tags")

		collection.Fields.Add(
			&core.TextField{
				Name:     "name",
				Required: true,
				Max:      200,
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

		// Case-insensitive uniqueness: matches the client's `createTag` dedupe,
		// which treats "Work" and "work" as the same tag for a given user.
		collection.Indexes = []string{
			fmt.Sprintf("CREATE UNIQUE INDEX `idx_tags_user_name` ON `%s` (`user`, `name` COLLATE NOCASE)", collection.Name),
		}

		// Per-user isolation (DATA_MODEL §5.2). No cross-collection hardening
		// needed here: `tags` only relates to `users`.
		listRule := "@request.auth.id != \"\" && user = @request.auth.id"
		viewRule := listRule
		createRule := "@request.auth.id != \"\" && @request.body.user = @request.auth.id"
		updateRule := "user = @request.auth.id && (@request.body.user:isset = false || @request.body.user = @request.auth.id)"
		deleteRule := "user = @request.auth.id"

		collection.ListRule = &listRule
		collection.ViewRule = &viewRule
		collection.CreateRule = &createRule
		collection.UpdateRule = &updateRule
		collection.DeleteRule = &deleteRule

		return app.Save(collection)
	}, func(app core.App) error {
		collection, err := app.FindCollectionByNameOrId("tags")
		if err != nil {
			return err
		}
		return app.Delete(collection)
	})
}
