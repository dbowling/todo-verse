package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// Adds the area fields (roadmap AF1, AREAS_AND_OKRS.md §3.6, DATA_MODEL.md §1.3/§1.4/§5.1).
//
//   - `tags.isArea` bool. NOT required: PocketBase's required bool rejects `false`.
//   - `tags.areaOrder` text, optional, max 255: the area's fractional key among areas; empty when the tag is
//     not an area. Compared with plain `<`/`>` on the client, never `localeCompare`.
//   - `projects.areaOrder` json: the project's fractional key within each area group, keyed by area tag id.
//     PocketBase has no default for a json field, so existing records are backfilled to `{}`; a record
//     written without it reads back empty, and the client maps null/absent to `{}` (`src/sync/mappers.ts`).
func init() {
	m.Register(func(app core.App) error {
		tags, err := app.FindCollectionByNameOrId("tags")
		if err != nil {
			return err
		}
		tags.Fields.Add(
			&core.BoolField{Name: "isArea"},
			&core.TextField{Name: "areaOrder", Required: false, Max: 255},
		)
		if err := app.Save(tags); err != nil {
			return err
		}

		projects, err := app.FindCollectionByNameOrId("projects")
		if err != nil {
			return err
		}
		projects.Fields.Add(&core.JSONField{Name: "areaOrder"})
		if err := app.Save(projects); err != nil {
			return err
		}

		_, err = app.DB().NewQuery("UPDATE projects SET areaOrder = '{}' WHERE areaOrder IS NULL OR areaOrder = ''").Execute()
		return err
	}, func(app core.App) error {
		tags, err := app.FindCollectionByNameOrId("tags")
		if err != nil {
			return nil
		}
		tags.Fields.RemoveByName("isArea")
		tags.Fields.RemoveByName("areaOrder")
		if err := app.Save(tags); err != nil {
			return err
		}

		projects, err := app.FindCollectionByNameOrId("projects")
		if err != nil {
			return nil
		}
		projects.Fields.RemoveByName("areaOrder")
		return app.Save(projects)
	})
}
