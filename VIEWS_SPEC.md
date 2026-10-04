# Views Spec: Kanban board, Eisenhower matrix, commitments

> **Status:** §2 (matrix and commitments) specified 2026-09-27 as roadmap task **E0**. §1 (Kanban) drafted 2026-09-27 as
> task **K0** and revised 2026-09-28 after two owner reviews (§1.10). §2.6 (where the matrix appears) added 2026-09-28.

## 1. Kanban board (K0)

Drafted 2026-09-27 (K0) and revised 2026-09-28 after the owner reviewed the K2 draft and PR #2 added shared drag
and drop (`src/dnd/`). Decisions marked **(owner)** were settled with the owner; the rest are proposals, and the
open ones are in [§1.10](#110-open-questions).

### 1.1 Decisions

| #    | Topic          | Decision                                                                                                                                                                                                                                                                                                        |
| ---- | -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| KB1  | Columns        | **(owner)** Schedule mode: **Inbox, Today, Upcoming, Anytime, Someday, Done**, in that order. **Disjoint**: every card is in exactly one column (a Today task is not also under Anytime)                                                                                                                        |
| KB2  | Cards          | **(owner)** **Tasks and projects.** A project is one card (it does not expand into its tasks); its tasks appear as their own cards in their own columns, labelled with the project name                                                                                                                         |
| KB3  | Where it lives | **(owner)** **Its own sidebar item, "Board"**, after Someday. One board of all active items. There is **no List/Board switch** in the list headers                                                                                                                                                              |
| KB4  | View           | `view = 'board'`, client-only like every other view ([DATA_MODEL §4](DATA_MODEL.md#4-client-only-state-do-not-persist)). Never synced                                                                                                                                                                           |
| KB5  | Upcoming       | **(owner)** A drop into Upcoming **requires a date**: the date picker opens, confirming schedules the card, cancelling leaves it where it was                                                                                                                                                                   |
| KB6  | Drop rules     | **(owner)** **The board uses the sidebar's drop rules** (`resolveDrop` in `src/dnd/resolveDrop.ts`): a board column is the same drop target as its sidebar list. So a project can't go to Inbox (toast), a task in a project dropped on Inbox moves there and leaves its project, and Done behaves like Logbook |
| KB7  | Done           | **(owner)** Items processed (completed **or** canceled) in the **last 7 days** (fixed), today included, newest first. A drop into Done is the Logbook drop: it asks "Complete …?" first, and says when a project's open to-dos will be completed too                                                            |
| KB8  | One update     | A drop changes **one record** per dropped item ([SYNC_DESIGN §8.5](SYNC_DESIGN.md#85-ordering-keys-d9)). K4 uses the existing actions, so a card dropped in another column lands where its `order` key puts it; K5 adds the positioned drop (schedule fields and `order` in the same update)                    |
| KB9  | Tags filter    | The header's tags filter narrows every column, as it does a list                                                                                                                                                                                                                                                |
| KB10 | Flag           | Everything here is behind `view.kanban` (off). With the flag off there is no Board sidebar item, and a stale `view = 'board'` falls back to Today                                                                                                                                                               |
| KB11 | One provider   | **(owner)** Board drags run in the app's single `DndContext` (`AppDndProvider`). Columns register as drop targets with the existing scheme (`src/dnd/types.ts`), and cards are drag sources (`origin: 'board'`). **No second `DndContext`**; stand-alone stories use `DndScope` like `ItemsList` does           |
| KB12 | Upcoming date  | **(owner, app-wide)** A card's `upcomingAt` is cleared **only** when it moves somewhere stricter: **Today** or **Inbox**. Moving to Anytime, Someday or Done **keeps** the date (hidden, never shown outside Upcoming), and rescheduling into Upcoming preselects it. Applies to every way of rescheduling      |
| KB13 | Anytime cap    | **(owner)** Anytime shows its first **25** cards, then a "Show N more" button that reveals the rest until you leave the board                                                                                                                                                                                   |
| KB14 | Shortcut       | **(owner, for now)** `⌘⌥B` (Ctrl+Alt+B elsewhere) opens the Board; listed in the shortcuts dialog                                                                                                                                                                                                               |

### 1.2 Columns

Built on [DATA_MODEL §2.1](DATA_MODEL.md#21-view-membership-what-each-screen-queries), evaluated against `now`,
with Anytime narrowed so the columns never overlap. "Task rules" means the list view's task rule for that view,
including `isActive && !isInbox && !isProjectInactive` where the list has it.

| Column       | Tasks                                                                                     | Projects                                                           | Sorted by                                           |
| ------------ | ----------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------- |
| **Inbox**    | Inbox's task rule (`isInbox && isActive`)                                                 | —                                                                  | `compareOrder`                                      |
| **Today**    | Today's task rule                                                                         | Today's project rule                                               | `compareOrder` (tasks and projects share one space) |
| **Upcoming** | Upcoming's task rule                                                                      | Upcoming's project rule                                            | `upcomingAt`, then `compareOrder`                   |
| **Anytime**  | `when = 'anytime' && !isToday(now) && isActive && !isInbox && !isProjectInactive`         | `when = 'anytime' && !isToday(now) && isActive`                    | `compareOrder`; first 25, then "Show N more" (KB13) |
| **Someday**  | Someday's task rule                                                                       | `when = 'someday' && !isProcessed && !isDeleted`                   | `compareOrder`                                      |
| **Done**     | `isProcessed && !isDeleted && project not deleted && processedAt >= startOfDay(now − 6d)` | `isProcessed && !isDeleted && processedAt >= startOfDay(now − 6d)` | `processedAt` descending (not reorderable)          |

Notes:

- The Anytime column differs from the Anytime list on purpose: the list repeats Today's items
  ([UX-1](UX_PROBLEMS.md#ux-1-todays-tasks-are-listed-again-under-anytime)), the column does not.
- Anytime lists tasks **flat** (the project label on each card replaces the list's project groups), and a
  project card appears only for a project that is itself `when = 'anytime'`, not as a group header.
- Tasks of an inactive project (someday, upcoming, processed) stay off the board, as in the lists; the project's own
  card stands for them.
- Upcoming shows a small date divider when the date changes: "Tomorrow", the weekday for the rest of the week
  ("Wed 30"), then the date ("October 4", with the year when it isn't this year).

### 1.3 Drops

Each column is the drop target of the same name in `src/dnd/types.ts` (Done is `logbook`), and `resolveDrop`
decides what happens, exactly as for the sidebar. What the board adds:

| Drop                | Effect                                                                                                                                                              |
| ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| into another column | `resolveDrop(ids, column's target)`, then `executeDrop`: apply, confirm (Done), pick a date (Upcoming) or warn with the toast (e.g. a project into Inbox)           |
| within a column     | Reorder with `reorderItems` (one `order` key, [DATA_MODEL §3.3](DATA_MODEL.md#33-ordering)). Upcoming reorders only among cards with the same date; Done not at all |
| onto a card         | Counts as a drop on that card's column (a card carries its column's target), so a drop between two cards in another column is a column transfer                     |
| a multi-card drag   | The selection moves together (`resolveDragIds`), as in lists                                                                                                        |

- **Dates (KB12):** Today and Inbox clear `upcomingAt`; Anytime, Someday and Done keep it; Upcoming sets it. The
  deadline is never touched by a drop.
- **Out of Done:** dropping a processed card on an active column reopens it (status `new`, `processedAt` kept, per
  [DATA_MODEL §3.1](DATA_MODEL.md#31-status-and-scheduling)). Canceled items reopen too (KB15).
- **Checkbox on a card** completes it (it moves to Done), exactly like the list's checkbox, with the same undo delay.
- A refused drop shows the column as invalid while hovering (`is-drop-invalid`, via `useDropTarget`) and the toast
  on release; the card stays where it was.
- **Positioned drop (K5):** one new reducer action, `moveToColumn(ids, column, { date?, beforeId?, afterId? })`,
  applying `resolveDrop`'s effect **and** the `order` key between the neighbours in one change per record.
  While dragging over another column, an insertion line (computed by the same function as the drop) shows where a
  positioned drop lands; Done, invalid drops and Upcoming drops the date picker places show none.

### 1.4 Cards

- **Task card:** the list row's visuals rearranged for a narrow card, in the same markup and class names where they
  fit: checkbox, title, then a meta line with the project name, tag chips (at most two, then "+N"), the deadline
  (`DeadlineInfo`), a notes icon, and a subtasks count ("2/5"). Canceled cards in Done show the list's canceled
  checkbox.
- **Project card:** `ProgressPie`, name, and "N to-dos" (active tasks). No checkbox; completing a project is a drop
  into Done or the project's own header.
- Click selects (so several cards can be dragged together), and double-click or Enter opens the item (the task
  editor in a popover, a sheet on compact; a project navigates to its view). Selection and opening come with K5.

### 1.5 Column chrome

- **Header:** the list's sidebar icon and name, and the count of cards (after the tags filter).
- **Empty column:** a quiet placeholder ("Nothing here") that is still a drop target; Inbox's empty text is
  "Inbox Zero", matching the list placeholder.
- **Done** is slightly muted and has a "Show Logbook" link at its foot to the full Logbook.
- Columns are a fixed **272 px** wide with a 12 px gap. The board scrolls **horizontally** when the columns don't
  fit (they don't, beside the sidebar, on most laptops); each column scrolls **vertically** on its own, and its
  header stays put. While dragging, holding a card near the board's left or right edge scrolls it.

### 1.6 Sidebar item

- **"Board"** in the sidebar's list group, after Someday, with its own icon, shown only with `view.kanban` on. It is
  not a drop target (dropping "onto the board" means nothing).
- The board's header has the title "Board" and the tags filter; no switcher.
- On compact the item sits in the drawer like the other lists.

### 1.7 Motion (K3)

- Opening the Board uses the same view transition as any other list.
- Inside the board, cards keep `layoutId = item id`, so after a drop (or a checkbox) the card animates to its new
  column and position, and the cards around it close the gap (Track M `base` transition, `src/motion/presets.ts`).
- "Show N more" expands the Anytime column with the `collapse` preset.
- **Reduced motion:** no movement; a plain crossfade (`fade`), which `MotionProvider` applies.

### 1.8 Compact layout (phones)

Follows [MOBILE_SPEC](MOBILE_SPEC.md):

- One column at a time, **85 vw** wide, with the next column peeking; horizontal **scroll-snap** between columns.
- A row of column tabs under the header (name + count) shows where you are, follows your swipes, and jumps to a
  column when tapped.
- Drag starts on **long-press** (the shared `TouchSensor`, 250 ms); holding a card near the left or right edge
  scrolls to the neighbouring column after a short pause, so a card can travel across the board. This also eases
  [UX-4](UX_PROBLEMS.md#ux-4-phone-sidebar-unreachable-while-dragging) for scheduling: every schedule is reachable
  on the board without the sidebar.
- Cards are full-width in their column and meet the 44 pt target for the checkbox.

### 1.9 Importance mode (K9, K10)

**(owner)** The same cards grouped by `importance` into **Undecided, Not important, Important, Committed**
([§2](#2-eisenhower-matrix-and-commitments-e0), EM3), chosen with a "Group by: Schedule / Importance" control on the
board, for triaging many tasks quickly: multi-select, multi-card drag, and keyboard shortcuts (1–4) to send the
selection to a column. A drop into Committed requires a deadline (EM4). Behind `board.importance`. Detailed in K9.

### 1.10 Settled after the second review (2026-09-28)

| #    | Topic            | Decision                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| ---- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| KB15 | Reopen canceled  | **(owner)** Rescheduling reopens **canceled** items too, not only completed ones, app-wide (`setItemsWhen`, `moveTasksToInbox`; DATA_MODEL §3.1). A canceled card dragged out of Done, or out of the Logbook via the sidebar, lands in its new list as `new`                                                                                                                                                                                                                              |
| KB16 | Positioned drops | **(owner)** A card dropped between two cards of another column lands **there**: one reducer action (`moveToColumn`) applies the drop's schedule/status effect and the `order` key between its neighbours in the same update per record. Dropping on a column's empty space appends                                                                                                                                                                                                        |
| KB17 | Move keys        | **(owner)** Single letters move the **selected** items, in lists, on the board and in the matrix, when nothing is being edited: **I** Inbox · **T** Today · **U** Upcoming (opens the date picker) · **A** Anytime · **S** Someday · **D** Done (asks to confirm, like the Logbook drop). Same rules as the drops (`resolveDrop`), so a refused move shows the toast. Resolves [UX-3](UX_PROBLEMS.md#ux-3-no-keyboard-drag-onto-sidebar-and-tag-targets) for lists; tags keep no shortcut |
| KB18 | Card selection   | Click selects a card, ⇧/⌘-click extends like a list, and ↑/↓ move the selection within a column; Enter opens the item. Selected cards drag together                                                                                                                                                                                                                                                                                                                                       |
| KB19 | Board width      | The board never widens the app: `.c-kanban-board` is bounded by the main area (`min-width: 0` up the flex chain) and only its scroller scrolls horizontally                                                                                                                                                                                                                                                                                                                               |
| KB20 | Dates            | Every **When** date picker (drop into Upcoming, the When menu, the U key) offers **today and later only**; past days are disabled. Picking today schedules for today                                                                                                                                                                                                                                                                                                                      |
| KB21 | Board icon       | The Board sidebar icon uses the Inbox icon's blue                                                                                                                                                                                                                                                                                                                                                                                                                                         |

## 2. Eisenhower matrix and commitments (E0)

Settled with the owner on 2026-09-27.

### 2.1 Decisions

| #   | Topic            | Decision                                                                                                                                                                                                 |
| --- | ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EM1 | Urgency          | **Derived from `deadline`, never stored.** A task or project is urgent when it has a deadline on or before the end of the urgency window. The window defaults to **the end of today** (overdue included) |
| EM2 | Urgency window   | **A per-user preference** (Epic P, P4): `isUrgent(item, now, window)`, `deadline <= endOfDay(addDays(now, window - 1))`, today is day 1, overdue always urgent; see [PREFERENCES PR3](PREFERENCES.md)    |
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

| Drop                                    | Effect                                                                                                                                                |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| into an Important quadrant              | `importance: important`, or unchanged if already `important` or `committed`                                                                           |
| into a Not-important quadrant           | `importance: notImportant` (a committed item asks first, since this uncommits it)                                                                     |
| into an Urgent quadrant, not urgent now | asks for a deadline inside the urgency window (defaulting to today); cancelling puts the card back                                                    |
| out of Urgent into Not urgent           | asks for a deadline after the urgency window's last day (P4) or to clear it (clearing is refused for a committed item); cancelling puts the card back |
| into Unsorted                           | `importance: null`; the deadline is untouched (a committed item asks first, since this uncommits it; owner, 2026-09-28)                               |
| within a quadrant                       | reorders with one `order` update                                                                                                                      |

### 2.5 Commitments outside the matrix

- **Commit / Uncommit** in the task editor, the item's context actions and the project header. Committing an item
  without a deadline opens the deadline picker first; cancelling leaves it uncommitted. Uncommitting sets
  `important` (it stays important, it just stops being a promise).
- **Badge:** a small committed marker next to the item's name in every list, the board, the matrix and search
  results, with an accessible label ("Committed, due …").
- **Sorting:** in Today and in project views, committed items come first (then the usual order). Dragging keeps
  items within their group: a committed item can't be dropped among uncommitted ones (and vice versa), so a drag
  still updates only `order`. DATA_MODEL §2.1 and §3.3 get the new rule in E5.

### 2.6 Where the matrix appears (settled 2026-09-28)

The matrix is reachable **two ways**, both behind `view.eisenhower`:

| #    | Topic            | Decision                                                                                                                                                                                                                                                                                                                                                                                                        |
| ---- | ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| EM9  | In a list        | **(owner)** Inbox, Today, Upcoming, Anytime and Someday get a **List / Matrix** toggle (a segmented control in the list's title row, F5's `ViewSwitcherSlot`). Matrix replaces the task list **below the tag filters** and shows exactly that list's items, sorted into quadrants and the tray                                                                                                                  |
| EM10 | Toggle state     | **(owner)** Default **List**, even with the flag on; the user switches actively. The choice is **per list** and stays until switched back, held in React context (not persisted, resets on reload). **⌘⌥M** toggles the current list                                                                                                                                                                            |
| EM11 | Sidebar item     | **(owner)** A **"Matrix"** sidebar item after Board, with broad filters above the grid: **schedule** chips (All active · Inbox · Today · Upcoming · Anytime · Someday; default All active), a **project** picker (All · No project · one project), **kind** (To-dos · Projects · Both; default Both) and the usual tag chips. Filter state is client-only                                                       |
| EM12 | Drags            | Matrix cards join the one `AppDndProvider` (`origin: 'matrix'`), so they can also be dropped on sidebar targets. Quadrant and tray drops are handled by the matrix itself (§2.4), not `resolveDrop`                                                                                                                                                                                                             |
| EM13 | Data             | Built first as a mock (E2, E3); since E6 (2026-09-28) the matrix reads and writes the stored `importance`. A drop is one `setImportanceAndDeadline` action, so each record changes once                                                                                                                                                                                                                         |
| EM14 | Commitments flag | **(owner, 2026-09-28)** With `item.commitments` **off there are no commitments anywhere**, the matrix included: a stored `committed` reads as `important` (no badge, no committed-first sorting), nothing offers to commit, and moving such an item to Not important or Unsorted asks nothing (the user never saw it as committed). Turning the flag on brings it all back. The two flags stay independent      |
| EM15 | Uncommitting     | **(owner, 2026-09-28)** Every uncommit (editor, project header, actions bar, and matrix drops that uncommit) asks once: "Uncommit 'X'. Also remove its deadline?" with **Keep deadline** (default), **Remove deadline** and **Cancel**. A matrix drop that already asks about uncommitting uses this same dialog, never two. The result is one update per record (importance and, if chosen, deadline together) |
