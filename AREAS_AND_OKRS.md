# Areas, Focus and Objectives (OKRs)

> **Status: specified** (2026-10-04) as roadmap tasks **AF0** and **O0**. The design for roadmap
> [Epic AF](ROADMAP.md#epic-af-areas-and-focus) (areas and Focus) and [Epic O](ROADMAP.md#epic-o-objectives-okrs)
> (objectives and key results). This file changes no code and no other spec; the tasks in those epics build it.
> Checked on 2026-10-04 against main after the board (Epic K) and the matrix and commitments (Epic E) landed.

## 1. Goal and success criteria

**Goal.** Keep the quality and calm aesthetic of Cultured Code's Things while letting one person manage personal
and work to-dos and projects together. Two features do it: **areas** (implemented as tags) with a **Focus**
control, and **objectives with key results** (the OKR framework).

Success criteria:

1. **Nothing regresses.** With no areas and Objectives switched off, every screen, shortcut and row is identical
   to today, verified by the existing stories.
2. **One action to change worlds.** Switching Focus is one click or shortcut, instant (no fetch), and nothing
   outside the focused area shows in the scoped lists.
3. **Every item's areas are unambiguous.** One derivation rule, the same answer on every device.
4. **The aesthetic holds.** At most one quiet marker per list row across both features. New screens reuse existing
   components: sidebar rows, folders and headings, the progress pie, the editor's field list, Sheet and
   ResponsivePopover.
5. **OKR fidelity.** Cycles, measurable key results, check-in history, status and an end-of-cycle review. Someone
   who knows OKRs would recognise the framework.
6. **Traceability both ways.** From a to-do, one click to the key result and objective it supports. From a key
   result, the work linked to it.
7. **Reversible.** Switching Objectives off hides UI and never changes data.
8. **Phone parity**, including Focus, check-ins and the cycle review.
9. **Independence.** Areas work without objectives, and objectives work without areas.

## 2. Decisions

### 2.1 Owner decisions

Settled with the owner on 2026-10-04.

| #    | Topic                                                   | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ---- | ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| AO1  | Areas                                                   | Areas are **tags marked as areas**. Any tag can be promoted to an area or demoted back                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       |
| AO2  | Areas per item                                          | **Several allowed.** A project or loose to-do may carry more than one area tag                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| AO3  | Sidebar                                                 | **Things-style groups.** Each area is a collapsible group heading with its projects nested. An area view lists its loose to-dos, then each project. Projects with no area stay in a plain list at the bottom. With no areas, the sidebar looks exactly as today                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| AO4  | Multi-area projects                                     | A project with two areas appears **under each area** in the sidebar. Reordering it in one group does not move it in the other                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| AO5  | Focus                                                   | A **Focus** control (All, or one area) scopes the app to one area                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| AO6  | Focus and the Inbox                                     | **Strict.** With Focus on an area, the Inbox shows only items with that area                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| AO7  | Capture while focused                                   | A to-do or project created while Focus is on an area is **automatically tagged with that area**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| AO8  | Focus memory                                            | **Per device**, never synced. The Mac can stay on Work while the phone is on Personal                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| AO9  | Areas rollout                                           | **Always on.** Areas are core app, not a Ways of working switch. They appear only once a tag is marked as an area                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| AO10 | Objectives rollout                                      | **Opt-in** under Settings → Ways of working                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| AO11 | Objectives and areas                                    | Objectives take **area tags like projects do**. Focus scopes them, and an area view lists its objectives above its projects                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| AO12 | Cycles                                                  | **Free-form.** The user names a cycle and sets its start and end dates (a quarter, a half, a year, a sprint). Cycles may overlap                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| AO13 | Alignment                                               | **One level.** An objective may name one parent objective (typically from a longer cycle). No deeper trees                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| AO14 | Key result kinds                                        | **Seven kinds:** Number (reach or bring down a number; direction inferred from start and target), Count up, Keep a rhythm, Stay in a range, Milestone, Self-rated scale, Progress from linked work. See [§4.2](#42-key-result-kinds). Not chosen: Percentage as its own kind (use Number with unit "%"), stepped milestones                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| AO15 | Choosing a kind                                         | **Inferred from the text** the user types, with a quiet override menu                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| AO16 | Status vocabulary                                       | Traffic-light semantics with words: **On track, At risk, Off track**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| AO17 | Status display                                          | **Words, colour only on exceptions.** On track is muted grey text with no symbol. At risk is amber text with a small triangle. Off track is red text with a small octagon. Readable without colour                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                           |
| AO18 | Check-ins                                               | A **weekly check-in prompt in Today** walks through each key result. A check-in records the **new value and a status word, pre-filled with a suggestion** the user confirms or changes. No note and no confidence score                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| AO19 | Check-in day                                            | **The first day of the user's week** (Settings → General → Week starts on, Monday by default; amended 2026-10-04 by [PREFERENCES PR7](PREFERENCES.md#11-owner-decisions), which replaced a separate check-in day). The row stays in Today until finished or dismissed                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| AO20 | Cycle end                                               | A **review with a reflection**, and per objective a choice: **close**, **carry over** (copy into another cycle with key results reset to start from their current values), or **keep open**, optionally **flagged as overdue**                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| AO21 | Untagged items while focused                            | A **hint at the bottom of a focused Inbox.** When untagged Inbox items exist, a quiet line below the list reads like "3 to-dos without an area". Choosing it shows them, with an **Assign area** action. Nothing appears when there are none. Focus stays strict otherwise (AO6 unchanged)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| AO22 | Outcome words                                           | **Achieved, Partly achieved, Missed**, styled as [§4.4](#44-status-display) says                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| AO23 | Supporting objective outside the parent's area          | **Shown under its own areas only.** With Focus on the child's area, the child is a top-level row with a muted "Supports <parent name>" line. The parent stays hidden because it is not in focus. With Focus on All, the normal indented hierarchy applies                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| AO24 | To-do moving into a project with a different key result | **Ask on move.** When a to-do whose own `keyResultId` is A moves into a project whose `keyResultId` is B (B not null, B ≠ A), a prompt asks which to keep: "Keep supporting <A>" (the to-do keeps its own link and counts toward A directly, not toward B through the project) or "Support <B> through the project" (clears the to-do's own link). Cancel cancels the move. It applies to every move path that puts a to-do into a project: the Move action, the project field in the to-do's editor, and dragging onto a sidebar project from a list, the board or the matrix (EM12). Board columns and matrix quadrants never move a to-do into a project. A multi-item move asks once for all affected to-dos. No prompt when the to-do has no own link, the project has no link, or both are the same key result. Changing a project's own link never prompts, and explicit to-do links stay as they are |
| AO25 | Commitments in an area view                             | **Committed first**, as in Today and project views ([VIEWS_SPEC EM5](VIEWS_SPEC.md#21-decisions), [DATA_MODEL §2.1](DATA_MODEL.md#21-view-membership-what-each-screen-queries)). In an area view, committed loose to-dos sort before the other loose to-dos, and committed projects before the other projects, each group in its normal order (loose to-dos by `order`, projects by their per-area `areaOrder`, [§3.6](#36-data-model)). Drags stay inside their group, so a reorder still changes one key. With `item.commitments` off nothing counts as committed ([EM14](VIEWS_SPEC.md#21-decisions)). It is a display rule and never rewrites an order key                                                                                                                                                                                                                                               |
| AO26 | Deleting objectives                                     | **Tombstone with 24 h undo** from the sync panel, like tags ([SYNC_DESIGN §6.1](SYNC_DESIGN.md#61-undoing-a-recent-delete)). Objectives, key results, check-ins and cycles never go through the Trash list                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                   |
| AO27 | Trash and Focus                                         | **Trash ignores Focus.** A recovery place never hides things                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| AO28 | Focus shortcuts                                         | **⌥0 for All, ⌥1 to ⌥9** for areas in sidebar order                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| AO29 | Status thresholds                                       | **As proposed** in [§4.2](#42-key-result-kinds) and [§4.6](#46-cycle-review-and-carry-over), kept as named constants so they can be tuned later                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

### 2.2 Engineering decisions

Made by the planner (Opus) from the owner decisions above.

| #    | Topic                      | Decision                                                                                                                                                                                                                                    |
| ---- | -------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AE1  | Per-area project order     | **A map on the project**, `areaOrder: Record<string, string>`, from area tag id to a fractional key. A drag inside one group is one record update. Accepted limitation: [§3.6](#36-data-model)                                              |
| AE2  | Focus storage              | **Per-device client state**, not in `ThingsData` and not in the outbox. Falls back to All when the focused tag is deleted or demoted                                                                                                        |
| AE3  | What Focus does not scope  | **Trash**, and any project, area or objective view opened directly. A recovery place never hides things, and you navigated to a direct view on purpose                                                                                      |
| AE4  | Auto-tag on capture        | **Only when the new item would not already inherit the area.** A to-do created inside a project of that area gets nothing extra. It is part of the same local create action, so it is still one record                                      |
| AE5  | Objectives data            | **Four new synced collections** (`cycles`, `objectives`, `key_results`, `check_ins`) with ownership rules and tombstones, plus `keyResultId` on tasks and projects                                                                          |
| AE6  | Progress and status        | **Derived, never stored.** Only check-ins are stored. Thresholds live as named constants in one module so they can be tuned                                                                                                                 |
| AE7  | Key result limit           | **At most 5 per objective**, with a gentle nudge above 3. Enforced by the reducer, not the server                                                                                                                                           |
| AE8  | Areas flag                 | **`area.focus`, admin-only (not `userOptIn`)** while in development. The rollout task removes it (AO9). Follows [FEATURE_FLAGS §7](FEATURE_FLAGS.md#7-lifecycle)                                                                            |
| AE9  | Objectives flag            | **`okr.objectives`, `userOptIn`, off by default**, shown on Ways of working ([FEATURE_FLAGS §6](FEATURE_FLAGS.md#6-ways-of-working-f7-f8))                                                                                                  |
| AE10 | Marker for supporting work | **None on list rows.** The link lives in the editor ("Supports …") and on the objective's screen. This keeps rows to at most one quiet marker (success criterion 4). Stated to the owner as an assumption on 2026-10-04 and not objected to |

## 3. Areas and Focus

### 3.1 Concepts and derivation

- An **area** is a tag with `isArea = true`. It is still a tag: it filters, autocompletes and merges like any
  other ([DATA_MODEL §1.4](DATA_MODEL.md#14-tag)).
- An item's areas are **derived by selectors and never stored**, so every device gives the same answer
  ([DATA_MODEL §2](DATA_MODEL.md#2-derived-values-never-store-these)).

| Selector                       | Rule                                                                                                                                            |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------- |
| `areaIdsOf(item, data)`        | The item's `tagIds` that are area tags. For a task with a project, the union with the project's area tags: to-dos inherit their project's areas |
| `isInFocus(item, focus, data)` | `focus === 'all' \|\| areaIdsOf(item, data).includes(focus)`                                                                                    |

Area view membership:

| In an area view | Rule                                                                                                     |
| --------------- | -------------------------------------------------------------------------------------------------------- |
| Objectives      | Objectives with the area in active cycles. Only when Objectives is on ([§4.8](#48-views-and-navigation)) |
| Loose to-dos    | To-dos with no project, with the area, active and not in the Inbox                                       |
| Projects        | Projects with the area that are active                                                                   |

In an area view, committed loose to-dos sort before the other loose to-dos, and committed projects sort before the
other projects, each group in its normal order (AO25). Loose to-dos use `order` and projects use `areaOrder`
([§3.6](#36-data-model)). A drag stays inside its group, so a reorder still changes one key. With `item.commitments`
off nothing counts as committed, and the sort never rewrites `order`. There is no per-area order for to-dos, so
reordering a multi-area loose to-do in one area view can move it in another. This is acceptable and noted.

### 3.2 Sidebar and area view

- With at least one area, the sidebar shows each area as a collapsible group heading with its projects nested
  (AO3). Collapse state is kept per device, like Focus.
- A project with several areas appears under each of them (AO4). Its position in each group comes from
  `areaOrder` ([§3.6](#36-data-model)).
- Projects with no area stay in a plain list at the bottom, sorted by `order` as today.
- Choosing an area heading opens the **area view** (`View` variant `{ area: string }`): its objectives (when
  Objectives is on), then its loose to-dos, then each project with its to-dos, using the existing folders and
  headings.
- With no areas the sidebar and every list are identical to today.

### 3.3 Focus

**Control.** A compact control at the top of the sidebar ("All ▾", or the area's name) and at the top of the
drawer on phones. It picks All or one area (AO5).

**Shortcuts.** ⌥0 for All and ⌥1 to ⌥9 for areas in sidebar order. They avoid browsers' Ctrl and ⌘ plus number tab
switching, and they are inactive in text fields. The shortcuts dialog and the docs list them. They also don't
collide with the single-letter move keys (KB17: I, T, U, A, S, D), ⌘⌥B (KB14), ⌘⌥M (EM10) or the importance
board's 1 to 4 ([VIEWS_SPEC §1.9](VIEWS_SPEC.md#19-importance-mode-k9-k10)).

**Persistence.** Focus is `'all' | tagId`, stored in device storage under the user's namespace (for example
`toverse.focus.v1.<userId>`), in the device's `KeyValueStore` under the user's namespace, like the flags cache
([FEATURE_FLAGS §3](FEATURE_FLAGS.md#3-client-f2f4)), and in localStorage in local mode. It is not in `ThingsData`,
not in the outbox and never synced (AO8). Area-group collapse state ([§3.2](#32-sidebar-and-area-view)) uses the same
mechanism. If the focused tag is deleted or demoted, Focus falls back to All.
Switching is instant because every list derives from the loaded store ([DATA_MODEL §4](DATA_MODEL.md#4-client-only-state-do-not-persist)).

**What Focus scopes.**

| Surface                                           | Scoped by Focus | Notes                                                                                                                                                                                                                |
| ------------------------------------------------- | --------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Inbox                                             | Yes             | Strict (AO6): only items with the focused area                                                                                                                                                                       |
| Today, Upcoming, Anytime, Someday                 | Yes             |                                                                                                                                                                                                                      |
| Logbook                                           | Yes             |                                                                                                                                                                                                                      |
| Sidebar and its counters                          | Yes             | Only the focused area's group is shown. The no-area list is hidden                                                                                                                                                   |
| Tag chips                                         | Yes             | The focused area's own chip is hidden, since it would match everything. Other chips remain, including other area chips                                                                                               |
| Board                                             | Yes             | Its own sidebar item ([KB3](VIEWS_SPEC.md#11-decisions)). Every column is scoped                                                                                                                                     |
| Matrix                                            | Yes             | Both the per-list toggle (EM9) and the Matrix sidebar item (EM11). The sidebar item's project picker offers only projects in focus ([VIEWS_SPEC §2.6](VIEWS_SPEC.md#26-where-the-matrix-appears-settled-2026-09-28)) |
| Objectives view and weekly check-in               | Yes             | Only with Objectives on                                                                                                                                                                                              |
| Trash                                             | **No**          | A recovery place should never hide things                                                                                                                                                                            |
| A project, area or objective view opened directly | **No**          | You navigated there on purpose                                                                                                                                                                                       |

### 3.4 Capture and tag chips

- **Auto-tag (AO7, AE4).** A to-do or project created in a scoped list while Focus is on an area gets that area
  tag, only when the new item would not already inherit it. A to-do created inside a project of that area gets
  nothing extra. The tag is part of the same local create action, so it syncs as one record.
- **Inbox is strict (AO6).** Items captured with Focus on All, or on another device, do not appear in the focused
  list. Instead, a **hint** sits at the bottom of a focused Inbox when untagged items exist (AO21): a quiet line
  below the list, such as "3 to-dos without an area". Choosing it shows them, with an **Assign area** action.
  Nothing appears when there are none. This resolves
  [UX-6](UX_PROBLEMS.md#ux-6-untagged-items-are-invisible-while-focused).
- **Chips.** While focused, the focused area's own chip is hidden. Other chips stay.
- **Glyph.** Area tags show the area glyph in the tag field, in tag chips, and in the tag chips on board and matrix
  cards, so they are recognisable.

### 3.5 Creating and managing areas

| Where                                  | What                                                                                                                                                          |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Sidebar new-list button                | Becomes a small menu: **New Project** and **New Area**. New Area creates a tag with `isArea = true` and asks for a name                                       |
| A tag's context menu (chip, tag field) | **Make Area** and **Stop Using as Area**                                                                                                                      |
| Settings → Areas                       | List, rename, reorder, demote, and promote an existing tag. The second Settings section, after General ([PREFERENCES PR6](PREFERENCES.md#11-owner-decisions)) |
| Deleting an area tag                   | The existing `deleteTag`: strips it from items and writes a tombstone                                                                                         |

### 3.6 Data model

New fields, per the root [CLAUDE.md](CLAUDE.md) data-model rule ([§6](#6-data-model-rule)).

**Tag**

| Field       | TS type          | Required | Default | Meaning                                                                                  |
| ----------- | ---------------- | -------- | ------- | ---------------------------------------------------------------------------------------- |
| `isArea`    | `boolean`        | yes      | `false` | The tag is an area                                                                       |
| `areaOrder` | `string \| null` | no       | `null`  | Fractional key for the area's position among areas in the sidebar. Null when not an area |

**Project**

| Field       | TS type                  | Required | Default | Meaning                                                                                  |
| ----------- | ------------------------ | -------- | ------- | ---------------------------------------------------------------------------------------- |
| `areaOrder` | `Record<string, string>` | yes      | `{}`    | The project's fractional position **within each area group**, keyed by area tag id (AO4) |

**View.** A new variant `{ area: string }` ([DATA_MODEL §4](DATA_MODEL.md#4-client-only-state-do-not-persist)).

**PocketBase mapping** (in the style of [DATA_MODEL §5.1](DATA_MODEL.md#51-collections))

| Collection | Field       | PB type | Options                                               |
| ---------- | ----------- | ------- | ----------------------------------------------------- |
| `tags`     | `isArea`    | bool    | not required, because a required bool rejects `false` |
| `tags`     | `areaOrder` | text    | optional, max 255                                     |
| `projects` | `areaOrder` | json    | default `{}`                                          |

**Ordering rules** (see [DATA_MODEL §3.3](DATA_MODEL.md#33-ordering) for the key rules)

- A project that gains an area tag gets `areaOrder[tagId] = keyAfterLast(that group)`.
- Promoting a tag to an area assigns keys to every project carrying it, in their current `order`. This is a
  one-time change of N record updates.
- Demoting leaves entries in place. They are ignored while the tag is not an area and reused if it is promoted
  again.
- Projects in no area keep sorting by `order` in the bottom list, as today.
- A drag inside one group is exactly one record update: the project's `areaOrder` field.
- Keys compare with plain `<` and `>`, never `localeCompare`, and ties break by `id` through `compareOrder`.

**Accepted limitation.** The map is one field. Two devices that reorder the **same project in different groups**
while offline resolve last-write-wins for the whole map, and one of the two reorders is lost. This is the same
class as subtasks ([DATA_MODEL §5.1](DATA_MODEL.md#51-collections)). Nothing else is lost and the order always
converges.

**Tag merge.** Merging a duplicate tag ([SYNC_DESIGN §12](SYNC_DESIGN.md#12-duplicate-tag-names)) must also rewrite
`areaOrder` keys from the losing tag id to the winner, and OR the two tags' `isArea`.

## 4. Objectives

### 4.1 Concepts

| Term       | Meaning                                                                                                                       |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------- |
| Cycle      | A named span with a start and end date (AO12). A quarter, a half, a year, a sprint. Cycles may overlap                        |
| Objective  | What you want to achieve in a cycle. Has area tags like a project (AO11) and may name one parent objective (AO13)             |
| Key result | A measurable result under an objective, of one of seven kinds. At most 5 per objective                                        |
| Check-in   | An append-only record of a key result's value and status on a date                                                            |
| Alignment  | One level only: an objective may support one parent objective, usually from a longer cycle. A parent has no parent of its own |

Cycle state is derived from the dates and `now` in the user's time zone ([DATA_MODEL §5.4](DATA_MODEL.md#54-dates-and-time-zones)):
**upcoming**, **active** or **ended**.

### 4.2 Key result kinds

Seven kinds (AO14). Current value, progress and suggested status are **derived, never stored**.

| Kind                      | Fields                        | Current value                                                                                    | Progress 0 to 1                                                          | Suggested status                                                                                                          | Inferred from text like                                                            |
| ------------------------- | ----------------------------- | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- |
| Number                    | unit, start, target           | Latest check-in value (start if none)                                                            | `clamp((current − start) / (target − start))`, works for both directions | Pace rule                                                                                                                 | "Grow newsletter from 200 to 500 subscribers", "Reduce open tickets from 40 to 10" |
| Count up                  | unit, target                  | Sum of check-in values                                                                           | `clamp(sum / target)`                                                    | Pace rule                                                                                                                 | "Publish 12 posts", "Have 10 customer conversations"                               |
| Keep a rhythm             | frequency, period             | Hits in the current period                                                                       | Periods met ÷ periods in the cycle                                       | Periods met ÷ periods elapsed: ≥ 0.9 on track, ≥ 0.6 at risk, else off track                                              | "Run 3 times a week"                                                               |
| Stay in a range           | unit, `rangeLow`, `rangeHigh` | Latest value                                                                                     | Share of check-ins inside the range                                      | Latest inside: on track. Outside by ≤ 10 % of the range width: at risk. Else off track                                    | "Sleep between 7 and 8 hours"                                                      |
| Milestone                 | none                          | Latest `isDone`                                                                                  | 0 or 1                                                                   | Done: on track. Not done: on track until 75 % of the cycle has elapsed, at risk after, off track once the cycle has ended | "Ship version 1", "Launch the new site"                                            |
| Self-rated scale          | `scaleMax` (5 or 10), target  | Mean of the cycle's ratings                                                                      | `clamp(mean / target)`                                                   | Latest ≥ target: on track. Within 1 point: at risk. Else off track                                                        | "Energy rating of 4 out of 5"                                                      |
| Progress from linked work | none                          | Completed ÷ linked items, excluding canceled. A linked project contributes its progress fraction | Same as current value                                                    | Pace rule                                                                                                                 | Never inferred. Chosen from the override menu                                      |

**Pace rule.** `expected` is the elapsed fraction of the cycle, with a floor of 0.05. `ratio = progress ÷ expected`.
A ratio of ≥ 0.9 is on track, ≥ 0.6 is at risk, and anything lower is off track.

All thresholds (the pace rule, the rhythm cut-offs, the 10 % range tolerance, the 75 % milestone point, the 0.7
outcome suggestion) are named constants in one module so they can be tuned (AO29).

**Roll-ups.**

- **Key result status** is the latest check-in's status. With no check-in yet, show a muted "No check-in yet".
- **Objective status** is the worst of its key results' statuses.
- **Objective progress** is the mean of its key results' progress, shown as the existing progress pie.
- A parent objective with no key results of its own shows the mean of its supporting objectives.

**Limit.** At most 5 key results per objective, with a gentle nudge at more than 3 (AE7). The reducer enforces it,
the server does not.

### 4.3 Inference

`inferKeyResult(text)` is pure and has table-driven tests (task O1). Rules, in order of specificity:

| Text pattern                          | Kind             |
| ------------------------------------- | ---------------- |
| "from X to Y"                         | Number           |
| "N times a week" or "N times a month" | Keep a rhythm    |
| "between X and Y"                     | Stay in a range  |
| "rating" or "score" N (out of M)      | Self-rated scale |
| A number followed by a noun           | Count up         |
| No number                             | Milestone        |

Progress from linked work is never inferred (AO15).

The key result editor shows the inferred kind as a quiet label with a menu to override it, and pre-fills the
fields from the text.

### 4.4 Status display

Applies the owner's rule (AO16, AO17): words, with colour only on exceptions. Colour is never the only signal.

| Status    | Style                            |
| --------- | -------------------------------- |
| On track  | Muted grey text, no symbol       |
| At risk   | Amber text with a small triangle |
| Off track | Red text with a small octagon    |

Closed objectives show their outcome in the same style (AO22):

| Outcome         | Style                         |
| --------------- | ----------------------------- |
| Achieved        | Muted text with a small check |
| Partly achieved | Amber text                    |
| Missed          | Red text                      |

An open objective with `flagOverdue` whose cycle has ended shows a muted **Overdue** label. To-do and project rows
carry no marker for supporting a key result (AE10).

### 4.5 Weekly check-in

**Preferences** (Epic P, `user_settings`; see [PREFERENCES.md §2](PREFERENCES.md#2-preferences)):

| Preference             | Meaning                                                                                                 |
| ---------------------- | ------------------------------------------------------------------------------------------------------- |
| `weekStartsOn`         | The first day of the user's week, Monday by default (P3). The check-in day (AO19, PREFERENCES PR7)      |
| `checkInDismissedWeek` | The first day of the dismissed week (task O10), so dismissing on one device hides the row on the others |

**The row.** A quiet row at the top of Today reading "Check in on your objectives". It is not a task: not
selectable, orderable or draggable. It appears from the first day of the user's current week while all of these hold:

- A key result of an open objective in an active cycle (or an open objective kept past its cycle) has no check-in
  since that day.
- The week has not been dismissed.
- Focus includes the objective ([§3.3](#33-focus)).

It stays until finished or dismissed (AO19).

**The flow.** Opening it steps through each key result in a Sheet (phone) or a modal (desktop):

| Kind                      | Input                        |
| ------------------------- | ---------------------------- |
| Number                    | The new number               |
| Count up                  | A tally increment            |
| Keep a rhythm             | This period's count          |
| Stay in a range           | The new value                |
| Milestone                 | A done toggle                |
| Self-rated scale          | A rating                     |
| Progress from linked work | Its derived value, read-only |

The status is a segmented control (On track, At risk, Off track) pre-filled with the suggestion, which the user
confirms or changes (AO18). Each key result can be skipped. Finishing writes all check-ins in one local action.

An update made outside the weekly flow is just a check-in on one key result.

### 4.6 Cycle review and carry over

When a cycle has ended and still has open objectives, a **"Review <cycle name>"** row appears at the top of the
Objectives view, and on the check-in day in Today alongside the check-in row.

Per objective (AO20):

1. **Outcome.** Suggested from final progress and confirmed by the user: ≥ 0.7 Achieved (the OKR convention that
   70 % is success), ≥ 0.4 Partly achieved, else Missed.
2. **Reflection.** A free-text note, stored as `reflection`.
3. **Disposition**, one of:
   - **Close.** Sets `status = 'closed'`, the outcome and `closedAt`.
   - **Carry over to …** Pick or create a cycle. See below.
   - **Keep open**, with a "Show as overdue" switch that sets `flagOverdue`.

**Carry over.** Creates a new objective in the chosen cycle with the same name, notes, tags and parent, and
`carriedFromId` set. The original is closed with its outcome. Key results are copied as follows:

| Kind                      | In the copy                                                           |
| ------------------------- | --------------------------------------------------------------------- |
| Number                    | `startValue` = current value, same target                             |
| Count up                  | Target reduced by what was achieved                                   |
| Keep a rhythm             | Unchanged (fresh periods)                                             |
| Stay in a range           | Unchanged                                                             |
| Self-rated scale          | Unchanged                                                             |
| Milestone                 | Not copied if done. Copied if not                                     |
| Progress from linked work | Copied, with still-active linked items relinked to the new key result |

### 4.7 Linking work

- The task and project editors gain a **Supports** field, hidden while Objectives is off. It is a picker of key
  results of open objectives, grouped by objective, scoped by Focus by default with "Show all".
- The objective view lists linked work grouped by key result, using the normal item rows.
- A task inside a project that supports a key result counts through the project. It is not counted again if it
  also links the same key result. A task with its own link to a different key result counts toward that key
  result only, never through the project.
- **Moving a linked to-do (AO24).** When a to-do whose own `keyResultId` is A moves into a project whose
  `keyResultId` is B (B not null, B ≠ A), a prompt asks which to keep: "Keep supporting <A>" or "Support <B> through
  the project". The first keeps the to-do's own link, so it counts toward A directly and not toward B. The second
  clears the to-do's own link. Cancel cancels the move. This applies to every move path that puts a to-do into a
  project: the Move action, the project field in the to-do's editor, and dragging onto a sidebar project from a list,
  the board or the matrix ([VIEWS_SPEC EM12](VIEWS_SPEC.md#26-where-the-matrix-appears-settled-2026-09-28)). Board
  columns and matrix quadrants never move a to-do into a project. A multi-item move asks once for all affected
  to-dos. There is no prompt
  when the to-do has no own link, the project has no link, or both are the same key result. Changing a project's own
  link never prompts, and explicit to-do links stay as they are.
- There is no marker on list rows (AE10).

### 4.8 Views and navigation

- **Sidebar.** An **Objectives** item when `okr.objectives` is on, with no counter. It goes after Matrix
  ([VIEWS_SPEC EM11](VIEWS_SPEC.md#26-where-the-matrix-appears-settled-2026-09-28)), which itself follows Board
  ([KB3](VIEWS_SPEC.md#11-decisions)). With the matrix flag off it goes after Board, and with the board and matrix
  flags both off it goes after Someday.
- **`View`** gains `'objectives'` and `{ objective: string }`.
- **Objectives view.** Active cycles first, each a heading with its objectives, supporting objectives indented
  under their parent. Then upcoming cycles. Then ended cycles collapsed behind "Show ended cycles". Each objective
  row has the progress pie, the name and the status word. The cycle review row sits at the top when due
  ([§4.6](#46-cycle-review-and-carry-over)). A supporting objective shows under its own areas only (AO23). With
  Focus on the child's area, the child is a top-level row with a muted "Supports <parent name>" line, and the
  parent stays hidden because it is not in focus. With Focus on All, the normal indented hierarchy applies.
- **Objective view.** Name, notes, cycle, area tags, parent ("Supports …"), key results (name, current and target
  in the kind's words, status word), supporting objectives, linked work, and an expandable check-in history per
  key result.
- **Area view** (Epic AF) shows the area's objectives above its loose to-dos and projects when the flag is on
  ([§3.1](#31-concepts-and-derivation)).
- Focus scopes the Objectives view; a directly opened objective view is not scoped ([§3.3](#33-focus)).

### 4.9 Data model

`ThingsData` gains `cycles`, `objectives`, `keyResults` and `checkIns`. Each is a per-user PocketBase collection
with client-generated ids ([DATA_MODEL §1.8](DATA_MODEL.md#18-ids)) and server-side tombstones, like tags.

**Cycle**

| Field       | TS type  | Required | Meaning              |
| ----------- | -------- | -------- | -------------------- |
| `id`        | `string` | yes      | Primary key          |
| `name`      | `string` | yes      | Display name         |
| `startsOn`  | `Date`   | yes      | Start, day precision |
| `endsOn`    | `Date`   | yes      | End, day precision   |
| `createdAt` | `Date`   | yes      | Creation timestamp   |

A cycle can be deleted only when it has no objectives (reducer-enforced). Its state (upcoming, active, ended) is
derived.

**Objective**

| Field           | TS type                                       | Required | Meaning                                                             |
| --------------- | --------------------------------------------- | -------- | ------------------------------------------------------------------- |
| `id`            | `string`                                      | yes      | Primary key                                                         |
| `name`          | `string`                                      | yes      | Title                                                               |
| `notes`         | `string`                                      | yes      | Free text                                                           |
| `order`         | `string`                                      | yes      | Fractional-index key ([DATA_MODEL §3.3](DATA_MODEL.md#33-ordering)) |
| `cycleId`       | `string`                                      | yes      | Its cycle                                                           |
| `parentId`      | `string \| null`                              | no       | One-level parent objective                                          |
| `tagIds`        | `string[]`                                    | yes      | Tags, including area tags (AO11)                                    |
| `status`        | `'open' \| 'closed'`                          | yes      | Lifecycle                                                           |
| `outcome`       | `null \| 'achieved' \| 'partial' \| 'missed'` | no       | Set on close                                                        |
| `reflection`    | `string`                                      | yes      | Review note, `""` until reviewed                                    |
| `closedAt`      | `Date \| null`                                | no       | When it was closed                                                  |
| `flagOverdue`   | `boolean`                                     | yes      | Show **Overdue** once the cycle has ended while still open          |
| `carriedFromId` | `string \| null`                              | no       | The objective this was carried over from                            |
| `createdAt`     | `Date`                                        | yes      | Creation timestamp                                                  |

**KeyResult**

| Field             | TS type                                                                                   | Required | Meaning                            |
| ----------------- | ----------------------------------------------------------------------------------------- | -------- | ---------------------------------- |
| `id`              | `string`                                                                                  | yes      | Primary key                        |
| `objectiveId`     | `string`                                                                                  | yes      | Its objective                      |
| `name`            | `string`                                                                                  | yes      | Text as typed                      |
| `order`           | `string`                                                                                  | yes      | Fractional-index key               |
| `kind`            | `'number' \| 'countUp' \| 'rhythm' \| 'range' \| 'milestone' \| 'rating' \| 'linkedWork'` | yes      | See [§4.2](#42-key-result-kinds)   |
| `unit`            | `string`                                                                                  | yes      | Unit text, `""` when unused        |
| `startValue`      | `number \| null`                                                                          | no       | Number kind                        |
| `targetValue`     | `number \| null`                                                                          | no       | Number, Count up, Self-rated scale |
| `rangeLow`        | `number \| null`                                                                          | no       | Stay in a range                    |
| `rangeHigh`       | `number \| null`                                                                          | no       | Stay in a range                    |
| `frequency`       | `number \| null`                                                                          | no       | Keep a rhythm: hits per period     |
| `frequencyPeriod` | `'week' \| 'month' \| null`                                                               | no       | Keep a rhythm                      |
| `scaleMax`        | `5 \| 10 \| null`                                                                         | no       | Self-rated scale                   |
| `createdAt`       | `Date`                                                                                    | yes      | Creation timestamp                 |

Kind-specific fields are null when unused. The limit of 5 per objective is reducer-enforced.

**CheckIn**

| Field         | TS type                               | Required | Meaning                       |
| ------------- | ------------------------------------- | -------- | ----------------------------- |
| `id`          | `string`                              | yes      | Primary key                   |
| `keyResultId` | `string`                              | yes      | Its key result                |
| `on`          | `Date`                                | yes      | Day of the check-in           |
| `value`       | `number \| null`                      | no       | The value for the kind        |
| `isDone`      | `boolean \| null`                     | no       | Milestones only               |
| `status`      | `'onTrack' \| 'atRisk' \| 'offTrack'` | yes      | The status the user confirmed |
| `createdAt`   | `Date`                                | yes      | Creation timestamp            |

History is append-only. The latest check-in of a key result can be edited or deleted to fix a mistake. For Keep a
rhythm there is one check-in per period, and the latest in a period wins.

**Task and Project** gain `keyResultId: string | null` ("Supports"), default `null`, optional.

**PocketBase collections.** All four have a `user` relation (required, maxSelect 1, cascadeDelete true) and a
server-only `deletedAt` date tombstone, like `tags` ([DATA_MODEL §5.1](DATA_MODEL.md#51-collections)).

`cycles`

| Field      | PB type | Options           |
| ---------- | ------- | ----------------- |
| `name`     | text    | required, max 200 |
| `startsOn` | date    | required          |
| `endsOn`   | date    | required          |

`objectives`

| Field         | PB type                 | Options                                                |
| ------------- | ----------------------- | ------------------------------------------------------ |
| `name`        | text                    | not required, max 1000                                 |
| `notes`       | text                    | not required, max 100000                               |
| `order`       | text                    | required, not unique, max 255                          |
| `cycle`       | relation → `cycles`     | required, maxSelect 1, cascadeDelete false             |
| `parent`      | relation → `objectives` | optional, maxSelect 1, cascadeDelete false             |
| `tags`        | relation → `tags`       | multiple, cascadeDelete false                          |
| `status`      | select                  | `open`, `closed`; maxSelect 1; required                |
| `outcome`     | select                  | `achieved`, `partial`, `missed`; optional, maxSelect 1 |
| `reflection`  | text                    | not required, max 100000                               |
| `closedAt`    | date                    | optional                                               |
| `flagOverdue` | bool                    | not required, per the bool rule                        |
| `carriedFrom` | relation → `objectives` | optional, maxSelect 1, cascadeDelete false             |

`key_results`

| Field             | PB type                 | Options                                                                               |
| ----------------- | ----------------------- | ------------------------------------------------------------------------------------- |
| `objective`       | relation → `objectives` | required, maxSelect 1, cascadeDelete false                                            |
| `name`            | text                    | not required, max 1000                                                                |
| `order`           | text                    | required, not unique, max 255                                                         |
| `kind`            | select                  | `number`, `countUp`, `rhythm`, `range`, `milestone`, `rating`, `linkedWork`; required |
| `unit`            | text                    | optional, max 100                                                                     |
| `startValue`      | number                  | optional                                                                              |
| `targetValue`     | number                  | optional                                                                              |
| `rangeLow`        | number                  | optional                                                                              |
| `rangeHigh`       | number                  | optional                                                                              |
| `frequency`       | number                  | optional, integer ≥ 1                                                                 |
| `frequencyPeriod` | select                  | `week`, `month`; optional, maxSelect 1                                                |
| `scaleMax`        | select                  | `5`, `10`; optional, maxSelect 1                                                      |

`check_ins`

| Field       | PB type                  | Options                                                |
| ----------- | ------------------------ | ------------------------------------------------------ |
| `keyResult` | relation → `key_results` | required, maxSelect 1, cascadeDelete false             |
| `on`        | date                     | required                                               |
| `value`     | number                   | optional                                               |
| `isDone`    | bool                     | not required, per the bool rule                        |
| `status`    | select                   | `onTrack`, `atRisk`, `offTrack`; maxSelect 1; required |

`isDone` is `boolean | null` on the client, but a PocketBase bool cannot hold null. The exact mapper rule is
left to O6 ([DATA_MODEL §5.3](DATA_MODEL.md#53-field-mapping-record--client-type) has the existing mappings).

`tasks` and `projects` each gain `keyResult`: relation → `key_results`, optional, maxSelect 1, cascadeDelete false.

**API rules** ([DATA_MODEL §5.2](DATA_MODEL.md#52-api-rules-per-user-isolation) pattern):

- **Ownership.** List and view require `user = @request.auth.id`. Create requires `@request.body.user =
@request.auth.id`. Update may not change `user`. Client deletes are refused (superuser only), as tombstones
  replace deletes.
- **Cross-user relations are rejected.** Every relation (`cycle`, `parent`, `carriedFrom`, `tags`, `objective`,
  `keyResult`) must point at a record the user owns, on create and update, including the new `keyResult` field on
  `tasks` and `projects`.
- **References to tombstones are rejected** ([SYNC_DESIGN D15](SYNC_DESIGN.md#2-decisions)). A create or update
  pointing at a deleted cycle, objective, key result or tag fails its rule. The losing write of that race is
  quarantined and the server copy shows through.
- **Tombstones are reversible.** Deleting an objective tombstones it, its key results and their check-ins, and
  clears `keyResultId` on linked items (N updates). The sync panel's 24 h undo applies ([SYNC_DESIGN §6](SYNC_DESIGN.md#6-tombstones-every-delete-is-soft), [§6.1](SYNC_DESIGN.md#61-undoing-a-recent-delete)).
  Objectives do not go through the Trash list (AO26).

**Rules enforced by the reducer only** (the server does not enforce them, so a concurrent edit on another device
can break one; compare committed items without a deadline in [VIEWS_SPEC §2.2](VIEWS_SPEC.md#22-data-model)):

| Rule                                                                                                         |
| ------------------------------------------------------------------------------------------------------------ |
| One-level alignment: a parent has no parent, and an objective with supporting objectives cannot get a parent |
| At most 5 key results per objective                                                                          |
| A cycle can be deleted only when it has no objectives                                                        |
| One check-in per period for Keep a rhythm                                                                    |

**Sync.** Sync follows the pattern Epic P established: [PREFERENCES.md §6](PREFERENCES.md#6-pattern-adding-a-synced-collection)
and the collection registry in `src/sync/collections.ts`. Because tasks and projects gain `keyResultId`, the
registry's `createRank` must order `cycles`, `objectives` and `key_results` before `projects` and `tasks`. Existing browser snapshots migrate with empty collections and
`keyResultId: null` ([§6](#6-data-model-rule)).

## 5. Flags and rollout

| Feature    | Flag             | Type                         | Default | Lifecycle                                                                                                 |
| ---------- | ---------------- | ---------------------------- | ------- | --------------------------------------------------------------------------------------------------------- |
| Areas      | `area.focus`     | Admin-only (not `userOptIn`) | Off     | Seeded off by AF1. AF8 removes the guards, then the flag by migration (AO9: always on)                    |
| Objectives | `okr.objectives` | `userOptIn`                  | Off     | Added by O2 with a title ("Objectives") and a details paragraph. Stays as a Ways of working switch (AO10) |

- Both follow [FEATURE_FLAGS §7](FEATURE_FLAGS.md#7-lifecycle) and the guard points in
  [FEATURE_FLAGS §4](FEATURE_FLAGS.md#4-guards-f5).
- **`area.focus` off:** the app is exactly as today. Areas appear only once a tag is marked as an area, so after
  rollout a user with no areas also sees no change (success criterion 1).
- **`okr.objectives` off** hides the sidebar item, the Objectives and objective views, the Supports field, and the
  check-in and review rows. Data is untouched (success criterion 7). Objectives in area views are hidden too.
- Opt-in features go under Ways of working in the docs, with a status badge, and get a homepage card when new
  (CLAUDE.md, Documentation).

## 6. Data-model rule

This spec does not change [DATA_MODEL.md](DATA_MODEL.md) or any code. The tasks that do are **AF1** (areas) and
**O6** (objectives). Per the root [CLAUDE.md](CLAUDE.md), each updates all of these in one commit:

1. `src/models/types.ts`, with fixtures, selectors and reducer as needed.
2. `DATA_MODEL.md`: entity tables and the [§5 PocketBase mapping](DATA_MODEL.md#5-pocketbase-mapping-recommended).
3. A new Go migration in `backend/migrations` (never edit an applied migration), then `mise run typegen`.
4. A client migration step in `src/persistence/` that upgrades saved browser snapshots, with a test.

AF8 and O12 also update DATA_MODEL §2.1 and §4 (derived values, view membership, client-only Focus) and the docs
site.

## 7. Open questions

Settled with the owner on 2026-10-04 and moved to [§2.1](#21-owner-decisions): outcome words (AO22), the untagged
Inbox hint (AO21), a supporting objective outside its parent's area (AO23), a to-do moving into a project with a
different key result (AO24), commitments in an area view (AO25), deleting objectives (AO26), Trash and Focus (AO27),
Focus shortcuts (AO28) and status thresholds (AO29).

No questions are open.

## 8. Tasks

The full task tables, models and dependencies live in the roadmap; this is a pointer.

- **[Epic AF: Areas and Focus](ROADMAP.md#epic-af-areas-and-focus)**, AF0 (this spec) to AF8: data model,
  selectors, Focus control, sidebar groups and area view, managing areas, capture and chips, sync, rollout.
- **[Epic O: Objectives (OKRs)](ROADMAP.md#epic-o-objectives-okrs)**, O0 (this spec) to O12: pure OKR model,
  mockups (objectives, create and edit, check-in, review), data model, sync, live reducer actions, linking work,
  preferences, area integration, rollout.

Dependencies on other epics: AF5 needs Epic P's P1 (Settings shell). O10 needs P3 (`user_settings` live). O7
follows Epic P's pattern for a new collection ([PREFERENCES.md §6](PREFERENCES.md#6-pattern-adding-a-synced-collection)).
