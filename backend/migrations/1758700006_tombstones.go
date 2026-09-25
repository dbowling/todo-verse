package migrations

import (
	"fmt"

	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// Makes every delete soft (roadmap W2, SYNC_DESIGN.md §6). After this
// migration no client can hard-delete a task, project or tag - deletes
// become tombstone updates instead:
//   - tasks.purgedAt / projects.purgedAt (Empty Trash)
//   - tags.deletedAt (deleteTag / mergeTag)
//
// The tags (user, name) uniqueness index becomes partial (only rows whose
// deletedAt is empty) so a deleted tag's name can be reused. deleteRule becomes nil
// (superuser-only) on all three collections; tasks.project keeps
// CascadeDelete for superuser deletes and the future GC (clients never
// trigger it, since they can no longer hard-delete a project).
//
// D15: create/update rules on tasks and projects additionally require that
// any referenced project/tags are not tombstoned, closing the offline race
// where one device moves/tags an item into something another device just
// purged/deleted. Clearing purgedAt/deletedAt is never blocked by these
// rules - tombstones must stay reversible (D14 undo, built in B7).
func init() {
	m.Register(func(app core.App) error {
		tags, err := app.FindCollectionByNameOrId("tags")
		if err != nil {
			return err
		}
		projects, err := app.FindCollectionByNameOrId("projects")
		if err != nil {
			return err
		}
		tasks, err := app.FindCollectionByNameOrId("tasks")
		if err != nil {
			return err
		}

		tags.Fields.Add(&core.DateField{
			Name: "deletedAt",
		})
		tags.Indexes = []string{
			fmt.Sprintf("CREATE UNIQUE INDEX `idx_tags_user_name` ON `%s` (`user`, `name` COLLATE NOCASE) WHERE `deletedAt` = ''", tags.Name),
		}
		tags.DeleteRule = nil
		if err := app.Save(tags); err != nil {
			return err
		}

		projects.Fields.Add(&core.DateField{
			Name: "purgedAt",
		})
		projectCreateRule := "@request.auth.id != \"\" && " +
			"@request.body.user = @request.auth.id && " +
			"(@request.body.tags:length = 0 || (@request.body.tags.user = @request.auth.id && @request.body.tags.deletedAt = \"\"))"
		projectUpdateRule := "user = @request.auth.id && " +
			"(@request.body.user:isset = false || @request.body.user = @request.auth.id) && " +
			"(@request.body.tags:isset = false || @request.body.tags:length = 0 || (@request.body.tags.user = @request.auth.id && @request.body.tags.deletedAt = \"\"))"
		projects.CreateRule = &projectCreateRule
		projects.UpdateRule = &projectUpdateRule
		projects.DeleteRule = nil
		if err := app.Save(projects); err != nil {
			return err
		}

		tasks.Fields.Add(&core.DateField{
			Name: "purgedAt",
		})
		taskCreateRule := "@request.auth.id != \"\" && " +
			"@request.body.user = @request.auth.id && " +
			"(@request.body.project = \"\" || (@request.body.project.user = @request.auth.id && @request.body.project.purgedAt = \"\")) && " +
			"(@request.body.tags:length = 0 || (@request.body.tags.user = @request.auth.id && @request.body.tags.deletedAt = \"\"))"
		taskUpdateRule := "user = @request.auth.id && " +
			"(@request.body.user:isset = false || @request.body.user = @request.auth.id) && " +
			"(@request.body.project:isset = false || @request.body.project = \"\" || (@request.body.project.user = @request.auth.id && @request.body.project.purgedAt = \"\")) && " +
			"(@request.body.tags:isset = false || @request.body.tags:length = 0 || (@request.body.tags.user = @request.auth.id && @request.body.tags.deletedAt = \"\"))"
		tasks.CreateRule = &taskCreateRule
		tasks.UpdateRule = &taskUpdateRule
		tasks.DeleteRule = nil
		if err := app.Save(tasks); err != nil {
			return err
		}

		return nil
	}, func(app core.App) error {
		tasks, err := app.FindCollectionByNameOrId("tasks")
		if err != nil {
			return err
		}
		projects, err := app.FindCollectionByNameOrId("projects")
		if err != nil {
			return err
		}
		tags, err := app.FindCollectionByNameOrId("tags")
		if err != nil {
			return err
		}

		tasks.Fields.RemoveByName("purgedAt")
		taskCreateRule := "@request.auth.id != \"\" && " +
			"@request.body.user = @request.auth.id && " +
			"(@request.body.project = \"\" || @request.body.project.user = @request.auth.id) && " +
			"(@request.body.tags:length = 0 || @request.body.tags.user = @request.auth.id)"
		taskUpdateRule := "user = @request.auth.id && " +
			"(@request.body.user:isset = false || @request.body.user = @request.auth.id) && " +
			"(@request.body.project:isset = false || @request.body.project = \"\" || @request.body.project.user = @request.auth.id) && " +
			"(@request.body.tags:isset = false || @request.body.tags:length = 0 || @request.body.tags.user = @request.auth.id)"
		taskDeleteRule := "user = @request.auth.id"
		tasks.CreateRule = &taskCreateRule
		tasks.UpdateRule = &taskUpdateRule
		tasks.DeleteRule = &taskDeleteRule
		if err := app.Save(tasks); err != nil {
			return err
		}

		projects.Fields.RemoveByName("purgedAt")
		projectCreateRule := "@request.auth.id != \"\" && " +
			"@request.body.user = @request.auth.id && " +
			"(@request.body.tags:length = 0 || @request.body.tags.user = @request.auth.id)"
		projectUpdateRule := "user = @request.auth.id && " +
			"(@request.body.user:isset = false || @request.body.user = @request.auth.id) && " +
			"(@request.body.tags:isset = false || @request.body.tags:length = 0 || @request.body.tags.user = @request.auth.id)"
		projectDeleteRule := "user = @request.auth.id"
		projects.CreateRule = &projectCreateRule
		projects.UpdateRule = &projectUpdateRule
		projects.DeleteRule = &projectDeleteRule
		if err := app.Save(projects); err != nil {
			return err
		}

		tags.Fields.RemoveByName("deletedAt")
		tags.Indexes = []string{
			fmt.Sprintf("CREATE UNIQUE INDEX `idx_tags_user_name` ON `%s` (`user`, `name` COLLATE NOCASE)", tags.Name),
		}
		tagDeleteRule := "user = @request.auth.id"
		tags.DeleteRule = &tagDeleteRule
		return app.Save(tags)
	})
}
