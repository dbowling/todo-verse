package main

import (
	"encoding/json"
	"fmt"
	"os"

	"github.com/pocketbase/pocketbase"
	"github.com/pocketbase/pocketbase/core"
	"github.com/spf13/cobra"
)

// SeedItem holds the fields shared by tasks and projects (DATA_MODEL §1.1),
// already mapped to PocketBase record shape (see scripts/export-fixtures.ts
// and DATA_MODEL §5.3/§5.4): projectId -> project, tagIds -> tags, Date|null
// -> "" or a date string, `kind` dropped.
type SeedItem struct {
	Id          string `json:"id"`
	Name        string `json:"name"`
	Notes       string `json:"notes"`
	Order       string `json:"order"`
	Status      string `json:"status"`
	When        string `json:"when"`
	IsDeleted   bool   `json:"isDeleted"`
	Deadline    string `json:"deadline"`
	UpcomingAt  string `json:"upcomingAt"`
	ProcessedAt string `json:"processedAt"`
	DeletedAt   string `json:"deletedAt"`
	// "" means undecided on purpose (VIEWS_SPEC EM3).
	Importance string   `json:"importance"`
	Tags       []string `json:"tags"`
}

type SeedTag struct {
	Id   string `json:"id"`
	Name string `json:"name"`
}

type SeedProject struct {
	SeedItem
}

type SeedSubtask struct {
	Id          string `json:"id"`
	Name        string `json:"name"`
	IsCompleted bool   `json:"isCompleted"`
}

type SeedTask struct {
	SeedItem
	Project  string        `json:"project"`
	IsInbox  bool          `json:"isInbox"`
	Subtasks []SeedSubtask `json:"subtasks"`
}

type SeedData struct {
	Tags     []SeedTag     `json:"tags"`
	Projects []SeedProject `json:"projects"`
	Tasks    []SeedTask    `json:"tasks"`
}

// registerSeedCommand adds `go run . seed --file <json> --email <email> --password <password>`.
//
// It upserts a dev user (auth record) and every tag/project/task from the
// given JSON file, all inside one transaction, and is idempotent: re-running
// it against the same file updates existing records (matched by id) rather
// than duplicating them. See backend/CLAUDE.md and mise.toml's `seed` task.
func registerSeedCommand(app *pocketbase.PocketBase) {
	cmd := &cobra.Command{
		Use:   "seed",
		Short: "Load dev fixtures (tags/projects/tasks) owned by a dev user",
		RunE: func(cmd *cobra.Command, args []string) error {
			file, _ := cmd.Flags().GetString("file")
			email, _ := cmd.Flags().GetString("email")
			password, _ := cmd.Flags().GetString("password")

			if file == "" || email == "" || password == "" {
				return fmt.Errorf("seed: --file, --email and --password are all required")
			}

			raw, err := os.ReadFile(file)
			if err != nil {
				return fmt.Errorf("seed: read %s: %w", file, err)
			}

			var data SeedData
			if err := json.Unmarshal(raw, &data); err != nil {
				return fmt.Errorf("seed: parse %s: %w", file, err)
			}

			// Make sure the schema exists before we touch any collection -
			// `seed` (unlike `serve`) doesn't otherwise apply app migrations.
			if err := app.RunAllMigrations(); err != nil {
				return fmt.Errorf("seed: apply migrations: %w", err)
			}

			return app.RunInTransaction(func(txApp core.App) error {
				user, err := upsertDevUser(txApp, email, password)
				if err != nil {
					return fmt.Errorf("seed: upsert dev user: %w", err)
				}

				tagsCol, err := txApp.FindCollectionByNameOrId("tags")
				if err != nil {
					return err
				}
				projectsCol, err := txApp.FindCollectionByNameOrId("projects")
				if err != nil {
					return err
				}
				tasksCol, err := txApp.FindCollectionByNameOrId("tasks")
				if err != nil {
					return err
				}

				for _, t := range data.Tags {
					record, err := findOrNewRecord(txApp, tagsCol, t.Id)
					if err != nil {
						return fmt.Errorf("seed: tag %s: %w", t.Id, err)
					}
					record.Set("name", t.Name)
					record.Set("user", user.Id)
					if err := txApp.Save(record); err != nil {
						return fmt.Errorf("seed: save tag %s: %w", t.Id, err)
					}
				}

				for _, p := range data.Projects {
					record, err := findOrNewRecord(txApp, projectsCol, p.Id)
					if err != nil {
						return fmt.Errorf("seed: project %s: %w", p.Id, err)
					}
					setItemFields(record, p.SeedItem)
					record.Set("user", user.Id)
					if err := txApp.Save(record); err != nil {
						return fmt.Errorf("seed: save project %s: %w", p.Id, err)
					}
				}

				for _, t := range data.Tasks {
					record, err := findOrNewRecord(txApp, tasksCol, t.Id)
					if err != nil {
						return fmt.Errorf("seed: task %s: %w", t.Id, err)
					}
					setItemFields(record, t.SeedItem)
					record.Set("user", user.Id)
					record.Set("project", t.Project)
					record.Set("isInbox", t.IsInbox)
					subtasks := t.Subtasks
					if subtasks == nil {
						subtasks = []SeedSubtask{}
					}
					record.Set("subtasks", subtasks)
					if err := txApp.Save(record); err != nil {
						return fmt.Errorf("seed: save task %s: %w", t.Id, err)
					}
				}

				fmt.Printf(
					"seed: upserted user %s, %d tags, %d projects, %d tasks\n",
					email, len(data.Tags), len(data.Projects), len(data.Tasks),
				)

				return nil
			})
		},
	}

	cmd.Flags().String("file", "", "path to the exported fixtures JSON (see scripts/export-fixtures.ts)")
	cmd.Flags().String("email", "", "email of the dev user to upsert")
	cmd.Flags().String("password", "", "password of the dev user to upsert")

	app.RootCmd.AddCommand(cmd)
}

// upsertDevUser finds the "users" record with the given email, or creates
// one. The password is (re)set every run so `mise run seed` is a reliable
// way to get back into a known-good local login.
func upsertDevUser(app core.App, email, password string) (*core.Record, error) {
	users, err := app.FindCollectionByNameOrId("users")
	if err != nil {
		return nil, err
	}

	record, err := app.FindAuthRecordByEmail(users, email)
	if err != nil {
		record = core.NewRecord(users)
		record.SetEmail(email)
		record.Set("name", "Dev User")
	}

	record.SetPassword(password)
	record.SetVerified(true)

	if err := app.Save(record); err != nil {
		return nil, err
	}

	return record, nil
}

// findOrNewRecord returns the existing record with the given id, or a new
// (unsaved) one with that id preassigned - the same "client-generated id"
// pattern the real sync adapter uses (DATA_MODEL §1.8).
func findOrNewRecord(app core.App, collection *core.Collection, id string) (*core.Record, error) {
	if existing, err := app.FindRecordById(collection, id); err == nil {
		return existing, nil
	}

	record := core.NewRecord(collection)
	record.Set("id", id)
	return record, nil
}

func setItemFields(record *core.Record, item SeedItem) {
	record.Set("name", item.Name)
	record.Set("notes", item.Notes)
	record.Set("order", item.Order)
	record.Set("status", item.Status)
	record.Set("when", item.When)
	record.Set("isDeleted", item.IsDeleted)
	record.Set("deadline", item.Deadline)
	record.Set("upcomingAt", item.UpcomingAt)
	record.Set("processedAt", item.ProcessedAt)
	record.Set("deletedAt", item.DeletedAt)
	record.Set("importance", item.Importance)
	tags := item.Tags
	if tags == nil {
		tags = []string{}
	}
	record.Set("tags", tags)
}
