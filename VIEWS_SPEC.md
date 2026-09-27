# Views Spec: Kanban board, Eisenhower matrix, commitments

> **Status:** §2 (matrix and commitments) specified 2026-09-27 as roadmap task **E0**. §1 (Kanban) drafted 2026-09-27 as
> task **K0**, awaiting owner review (open questions in §1.10).

## 1. Kanban board (K0)

Drafted 2026-09-27 (K0), for the owner to review before K3. Decisions marked **(owner)** were settled with the owner;
the rest are proposals, and the open ones are in [§1.10](#110-open-questions).

### 1.1 Decisions

| #    | Topic       | Decision                                                                                                                                                                                                                                                |
| ---- | ----------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| KB1  | Columns     | **(owner)** Schedule mode: **Inbox, Today, Upcoming, Anytime, Someday, Done**, in that order. **Disjoint**: every card is in exactly one column (a Today task is not also under Anytime)                                                                |
| KB2  | Cards       | **(owner)** **Tasks and projects.** A project is one card (it does not expand into its tasks); its tasks appear as their own cards in their own columns, labelled with the project name                                                                 |
| KB3  | Scope       | **One board of all active items**, the same whichever list it's opened from. The switcher sits in the Inbox, Today, Upcoming, Anytime and Someday headers; opening the board from one of them scrolls that list's column into view and marks it current |
| KB4  | View mode   | **Client-only state** ([DATA_MODEL §4](DATA_MODEL.md#4-client-only-state-do-not-persist)): `list` or `board`, default `list`, remembered **per list, per device** (K7). Never synced                                                                    |
| KB5  | Upcoming    | **(owner)** A drop into Upcoming **requires a date**: the date picker opens, confirming schedules the card, cancelling puts it back where it came from                                                                                                  |
| KB6  | Inbox       | **(owner)** Inbox accepts only **tasks without a project**. A project, or a task in a project, can't be dropped there; the column shows as unavailable while such a card is dragged                                                                     |
| KB7  | Done        | **(owner)** Items processed (completed **or** canceled) in the **last 7 days**, today included, newest first. A drop into Done completes; a drag out of Done reopens                                                                                    |
| KB8  | One update  | Every drop is **one reducer action** that changes **one record** (scheduling and status fields plus, when the position matters, one `order` key), so it syncs as one update ([SYNC_DESIGN §8.5](SYNC_DESIGN.md#85-ordering-keys-d9))                    |
| KB9  | Tags filter | The header's tags filter narrows every column, as it does the list                                                                                                                                                                                      |
| KB10 | Flag        | Everything here is behind `view.kanban` (off). With the flag off, no switcher is rendered and the view mode is ignored                                                                                                                                  |

### 1.2 Columns

Built on [DATA_MODEL §2.1](DATA_MODEL.md#21-view-membership-what-each-screen-queries), evaluated against `now`,
with Anytime narrowed so the columns never overlap. "Task rules" means the list view's task rule for that view,
including `isActive && !isInbox && !isProjectInactive` where the list has it.

| Column       | Tasks                                                                                     | Projects                                                           | Sorted by                                           |
| ------------ | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------- |
| **Inbox**    | Inbox's task rule (`isInbox && isActive`)                                                 | —                                                                  | `compareOrder`                                      |
| **Today**    | Today's task rule                                                                         | Today's project rule                                               | `compareOrder` (tasks and projects share one space) |
| **Upcoming** | Upcoming's task rule                                                                      | Upcoming's project rule                                            | `upcomingAt`, then `compareOrder`                   |
| **Anytime**  | `when = 'anytime' && !isToday(now) && isActive && !isInbox && !isProjectInactive`         | `when = 'anytime' && !isToday(now) && isActive`                    | `compareOrder`                                      |
| **Someday**  | Someday's task rule                                                                       | `when = 'someday' && !isProcessed && !isDeleted`                   | `compareOrder`                                      |
| **Done**     | `isProcessed && !isDeleted && project not deleted && processedAt >= startOfDay(now − 6d)` | `isProcessed && !isDeleted && processedAt >= startOfDay(now − 6d)` | `processedAt` descending (not reorderable)          |

Notes:

- The Anytime column differs from the Anytime list on purpose: the list repeats Today's items
  ([UX-1](UX_PROBLEMS.md#ux-1-todays-tasks-are-listed-again-under-anytime)), the column does not.
- Anytime lists tasks **flat** (the project label on each card replaces the list's project groups), and a
  project card appears only for a project that is itself `when = 'anytime'`, not as a group header.
- Tasks of an inactive project (someday, upcoming, processed) stay off the board, as in the lists; the project's own
  card stands for them.
- Upcoming shows a small date divider when the date changes ("Tomorrow", "Wed 30", "October 4"), like the
  Upcoming list's groups but per day.

### 1.3 Drops (transitions)

"Schedule fields" are `when`, `upcomingAt` and, for tasks, `isInbox`. The deadline is **never** touched by a board
drop. "Reopen" is `status = 'new'` with `processedAt` kept ([DATA_MODEL §3.1](DATA_MODEL.md#31-status-and-scheduling)),
and applies to canceled items too (unlike `setItemsWhen`, which only reopens completed ones).

| Drop into    | From an active column                                                                                                                                                                                                                                                                                                                                 | From Done                         |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------- |
| **Inbox**    | Task without a project: `isInbox = true`, `when = 'anytime'`, `upcomingAt = null`. Otherwise refused                                                                                                                                                                                                                                                  | Same, plus reopen                 |
| **Today**    | `when = 'today'`, `upcomingAt = null`, `isInbox = false`                                                                                                                                                                                                                                                                                              | Same, plus reopen                 |
| **Upcoming** | Date picker (tomorrow or later). Confirm: `when = 'upcoming'`, `upcomingAt = date`, `isInbox = false`. Cancel: card returns                                                                                                                                                                                                                           | Same, plus reopen                 |
| **Anytime**  | `when = 'anytime'`, `upcomingAt = null`, `isInbox = false`                                                                                                                                                                                                                                                                                            | Same, plus reopen                 |
| **Someday**  | `when = 'someday'`, `upcomingAt = null`, `isInbox = false`                                                                                                                                                                                                                                                                                            | Same, plus reopen                 |
| **Done**     | `status = 'completed'`, `processedAt = now`; schedule fields unchanged. A **project with active tasks** first asks what to do with them (the ProjectForm's existing complete / cancel remaining to-dos choice); cancelling puts the card back, confirming completes the project and its active tasks (the one case that updates more than one record) | Not reorderable: the card returns |
| Same column  | Reorder: one `order` key via `reorderKeys` (Upcoming: only among cards with the same date; dropping between different dates returns the card)                                                                                                                                                                                                         | —                                 |

- **Out of Upcoming the date is dropped** (`upcomingAt = null`), as `setItemsWhen` does today.
- **Position:** a drop between two cards also sets the moved card's `order` between its neighbours, in the same
  update. A drop onto a column's empty space appends (`keyAfterLast` over that column).
- **Checkbox on a card** completes it (it animates to Done), exactly like the list's checkbox, including the undo
  delay the list uses.
- A refused drop (KB6, Done → Done) shows the column as unavailable while hovering and animates the card back.
- **Store action (K5):** one new reducer action, `moveToColumn(id, column, { date?, beforeId?, afterId? })`,
  composed from the rules above and the existing helpers, so the row, the reducer tests and sync each see one
  change. It lands with K5; the K2–K4 mockups only mirror it on local state.

### 1.4 Cards

- **Task card:** the list row's visuals rearranged for a narrow card, in the same markup and class names where they
  fit: checkbox, title, then a meta line with the project name, tag chips (at most two, then "+N"), the deadline
  (`DeadlineInfo`), a notes icon, and a subtasks count ("2/5"). Canceled cards in Done show the list's canceled
  checkbox.
- **Project card:** `ProgressPie`, name, and "N to-dos" (active tasks). No checkbox; completing a project is a drop
  into Done or the project's own header.
- Click selects, and double-click or Enter opens the item (the task editor in a popover, a sheet on compact; a
  project navigates to its view). K2 renders cards only; selection and opening come with K5.
- Cards keep the item `id` as `layoutId` (K3), so a row morphs into its card.

### 1.5 Column chrome

- **Header:** the list's sidebar icon and name, and the count of cards (after the tags filter). The current
  column (KB3) gets the accent colour on its header.
- **Empty column:** a quiet placeholder ("Nothing here") that becomes the drop target; Inbox's empty text is
  "Inbox Zero", matching the list placeholder.
- **Done** is slightly muted and has a "Show Logbook" link at its foot to the full Logbook.
- Columns are a fixed **272 px** wide with a 12 px gap. The board scrolls **horizontally** when the columns don't
  fit (they don't, beside the sidebar, on most laptops); each column scrolls **vertically** on its own, and its
  header stays put.

### 1.6 Switcher

- A **segmented control** with two options, **List** and **Board** (icon plus label; icon only on compact), in the
  `ViewSwitcherSlot` at the right of the list title (F5). It is a `radiogroup`: arrow keys move between options,
  and the selected one has `aria-checked`.
- **Shortcut:** `⌘⌥B` (Ctrl+Alt+B elsewhere) toggles List/Board in the current list; added to the shortcuts dialog.
- The title row keeps its height in both modes, so toggling never moves the title (K3 asserts it).
- Epic E later adds a third option, **Matrix**, to the same control.

### 1.7 Motion (K3)

- Toggling List ↔ Board: each item that exists in both keeps its `layoutId`, so rows morph into cards (position
  and size) using the Track M `base` transition (`src/motion/presets.ts`); items that appear only in the board (other lists' columns, Done)
  fade in with a short stagger per column. Reverse on the way back.
- The header height is reserved and the title doesn't move; the board fills the area the list occupied.
- **Reduced motion:** a plain crossfade (the `fade` preset; `MotionProvider` handles reduced motion), no morph.
- A drop animates the card into place; a refused or cancelled drop springs back to the origin.

### 1.8 Compact layout (phones)

Follows [MOBILE_SPEC](MOBILE_SPEC.md):

- One column at a time, **85 vw** wide, with the next column peeking; horizontal **scroll-snap** between columns.
- A row of column tabs under the header (name + count) shows where you are and jumps to a column when tapped.
- Opening the board from a list snaps to that list's column (KB3).
- Drag starts on **long-press** (the shared `TouchSensor`, 250 ms); holding a card near the left or right edge
  scrolls to the neighbouring column after a short pause, so a card can travel across the board.
- Cards are full-width in their column and meet the 44 pt target for the checkbox.

### 1.9 Importance mode (K9, K10)

**(owner)** The same cards grouped by `importance` into **Undecided, Not important, Important, Committed**
([§2](#2-eisenhower-matrix-and-commitments-e0), EM3), chosen with a "Group by: Schedule / Importance" control on the
board, for triaging many tasks quickly: multi-select, multi-card drag, and keyboard shortcuts (1–4) to send the
selection to a column. A drop into Committed requires a deadline (EM4). Behind `board.importance`. Detailed in K9.

### 1.10 Open questions

For the owner to settle while reviewing the K2 draft:

1. **KB3 scope:** is one shared board right, or should the board opened from a list show only that list's column
   plus Done (a narrower, per-list board)?
2. **Out of Upcoming:** drop the date (proposed) or keep `upcomingAt` so dragging back restores it?
3. **Done window:** 7 days fixed, or a user preference later (Epic P)?
4. **Anytime size:** Anytime can hold most of a user's tasks. Cap it with "Show N more", or rely on scrolling?
5. **Shortcut:** `⌘⌥B` for the toggle, or something else?

## 2. Eisenhower matrix and commitments (E0)

Settled with the owner on 2026-09-27.

### 2.1 Decisions

| #   | Topic            | Decision                                                                                                                                                                                                 |
| --- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EM1 | Urgency          | **Derived from `deadline`, never stored.** A task or project is urgent when it has a deadline on or before the end of the urgency window. The window defaults to **the end of today** (overdue included) |
| EM2 | Urgency window   | **A per-user preference** (Epic P, task P4). Until P4 lands, the window is always "end of today"                                                                                                         |
| EM3 | Importance       | **A stored field, `importance`, with a null "undecided" state:** `null` (undecided) · `notImportant` · `important` · `committed`                                                                         |
| EM4 | Commitment       | **The top importance level.** Committing to an item marks it `committed`, which **requires a deadline**; it counts as important in the matrix                                                            |
| EM5 | Committed items  | **A badge next to the item in every view**, and committed items sort **to the top of Today and of project views**                                                                                        |
| EM6 | Quadrant names   | **Do · Schedule · Delegate · Eliminate** for now. "Delegate" is logged as [UX-2](UX_PROBLEMS.md#ux-2-delegate-in-a-personal-app)                                                                         |
| EM7 | Scope            | **Tasks and projects**                                                                                                                                                                                   |
| EM8 | Commitments view | **Future work** (ROADMAP → Future work → FW-1): a view showing only committed items                                                                                                                      |

### 2.2 Data model

One new field on **tasks and projects** (added in task E4, per the root `CLAUDE.md` data-model rule):

| Client (`types.ts`)                                                | PocketBase                    | Notes                                                       |
| ------------------------------------------------------------------ | ----------------------------- | ----------------------------------------------------------- |
| `importance: null \| 'notImportant' \| 'important' \| 'committed'` | select, optional, maxSelect 1 | `""` ⇄ `null` in the mapper, like the other optional fields |

- **`null` means "undecided", on purpose** (EM3): it is how the matrix finds items nobody has triaged yet, so it
  must never be collapsed into `notImportant`. E4 must leave a short comment saying so at the type in
  `src/models/types.ts`, the reducer action, the `src/sync` mapper and the Go migration.
- **Committed needs a deadline.** The reducer's commit action refuses to set `committed` without one, and the UI
  asks for a deadline first. The server doesn't enforce it: a concurrent edit on another device can clear the
  deadline of a committed item. Such an item is shown as `important` (no badge, not urgent) and flagged in the
  item's detail with "Committed without a deadline: set one or uncommit".
- Existing records and snapshots migrate to `importance: null`.
- `urgent` is a selector, `isUrgent(item, now, window)`, in `src/models/selectors.ts`; nothing about urgency is
  stored or synced.

### 2.3 Quadrants

|                   | **Urgent**   | **Not urgent** |
| ----------------- | ------------ | -------------- |
| **Important**     | **Do**       | **Schedule**   |
| **Not important** | **Delegate** | **Eliminate**  |

- Important = `important` or `committed`. Not important = `notImportant`.
- **Undecided** items (`importance = null`) sit in an **Unsorted** tray beside the grid, marked when urgent, so
  urgent items waiting for triage are easy to spot.
- Shown: active tasks and projects (not processed, not deleted), narrowed by the tags filter. Inside a quadrant,
  committed items first, then by the existing `order` key.
- A committed item with an approaching deadline moves from Schedule to Do on its own as the window reaches it.

### 2.4 Drops (matrix)

Each drop is one store action and syncs as one record update (a drop that also needs a date updates one record
with both fields).

| Drop                                    | Effect                                                                                                             |
| --------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| into an Important quadrant              | `importance: important`, or unchanged if already `important` or `committed`                                        |
| into a Not-important quadrant           | `importance: notImportant` (a committed item asks first, since this uncommits it)                                  |
| into an Urgent quadrant, not urgent now | asks for a deadline inside the window (defaulting to today); cancelling puts the card back                         |
| out of Urgent into Not urgent           | asks for a later deadline or to clear it (clearing is refused for a committed item); cancelling puts the card back |
| into Unsorted                           | `importance: null`; the deadline is untouched                                                                      |
| within a quadrant                       | reorders with one `order` update                                                                                   |

### 2.5 Commitments outside the matrix

- **Commit / Uncommit** in the task editor, the item's context actions and the project header. Committing an item
  without a deadline opens the deadline picker first; cancelling leaves it uncommitted. Uncommitting sets
  `important` (it stays important, it just stops being a promise).
- **Badge:** a small committed marker next to the item's name in every list, the board, the matrix and search
  results, with an accessible label ("Committed, due …").
- **Sorting:** in Today and in project views, committed items come first (then the usual order). Dragging keeps
  items within their group: a committed item can't be dropped among uncommitted ones (and vice versa), so a drag
  still updates only `order`. DATA_MODEL §2.1 and §3.3 get the new rule in E5.
