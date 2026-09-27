package migrations

import (
	"github.com/pocketbase/pocketbase/core"
	m "github.com/pocketbase/pocketbase/migrations"
)

// Opt-in flags (roadmap F6, FEATURE_FLAGS.md §2 "Since F6", FF7): adds
// `userOptIn`/`title`/`details` to `feature_flags` and lets a user create,
// update and delete their own `user_feature_flags` override, but only on a
// flag marked `userOptIn` — every other client write to either collection
// stays refused (superuser only, FF1).
//
// `title`/`details` are user-facing (shown on the "Ways of working" Settings
// section, F7/F8); `description` stays an internal admin note. Neither is
// PocketBase-`Required`, since that would force every admin-only flag to
// carry them too - DATA_MODEL.md §5.6 documents "required when userOptIn" as
// a convention admins follow, not a schema constraint.
//
// The two existing flags (`view.kanban`, `view.eisenhower`) are marked
// opt-in here with a title and details, matching `src/flags/registry.ts`'s
// fallback copy for local mode/Storybook (F7).
func init() {
	m.Register(func(app core.App) error {
		flags, err := app.FindCollectionByNameOrId("feature_flags")
		if err != nil {
			return err
		}

		flags.Fields.Add(
			&core.BoolField{
				Name: "userOptIn",
				// Not required: a required bool field rejects `false`.
			},
			&core.TextField{
				Name: "title",
				Max:  100,
			},
			&core.TextField{
				Name: "details",
				Max:  2000,
			},
		)
		if err := app.Save(flags); err != nil {
			return err
		}

		userFlags, err := app.FindCollectionByNameOrId("user_feature_flags")
		if err != nil {
			return err
		}

		// FF7: the owner may create/update/delete their own override, but only
		// on a flag marked `userOptIn` - every other write (another user, an
		// admin-only flag, or re-pointing `flag` to a different flag on update)
		// stays refused.
		userFlagsCreateRule := "@request.auth.id != \"\" && " +
			"@request.body.user = @request.auth.id && " +
			"@request.body.flag.userOptIn = true"
		userFlagsUpdateRule := "user = @request.auth.id && " +
			"flag.userOptIn = true && " +
			"(@request.body.user:isset = false || @request.body.user = @request.auth.id) && " +
			"(@request.body.flag:isset = false || @request.body.flag = flag)"
		userFlagsDeleteRule := "user = @request.auth.id && flag.userOptIn = true"
		userFlags.CreateRule = &userFlagsCreateRule
		userFlags.UpdateRule = &userFlagsUpdateRule
		userFlags.DeleteRule = &userFlagsDeleteRule
		if err := app.Save(userFlags); err != nil {
			return err
		}

		kanban, err := app.FindFirstRecordByFilter("feature_flags", "key = {:key}", map[string]any{"key": "view.kanban"})
		if err != nil {
			return err
		}
		kanban.Set("userOptIn", true)
		kanban.Set("title", "Board view")
		kanban.Set("details",
			"See your to-dos as columns you drag between, instead of one long list. "+
				"Handy for projects with a clear left-to-right flow, like a pipeline of stages.")
		if err := app.Save(kanban); err != nil {
			return err
		}

		eisenhower, err := app.FindFirstRecordByFilter("feature_flags", "key = {:key}", map[string]any{"key": "view.eisenhower"})
		if err != nil {
			return err
		}
		eisenhower.Set("userOptIn", true)
		eisenhower.Set("title", "Priority matrix")
		eisenhower.Set("details",
			"Sort your to-dos into a grid by urgency and importance, so the ones that are both "+
				"stand out from the ones that are neither. Good for a quick gut-check on where to spend today.")
		return app.Save(eisenhower)
	}, func(app core.App) error {
		userFlags, err := app.FindCollectionByNameOrId("user_feature_flags")
		if err != nil {
			return err
		}
		userFlags.CreateRule = nil
		userFlags.UpdateRule = nil
		userFlags.DeleteRule = nil
		if err := app.Save(userFlags); err != nil {
			return err
		}

		flags, err := app.FindCollectionByNameOrId("feature_flags")
		if err != nil {
			return err
		}
		flags.Fields.RemoveByName("userOptIn")
		flags.Fields.RemoveByName("title")
		flags.Fields.RemoveByName("details")
		return app.Save(flags)
	})
}
