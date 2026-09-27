# Views Spec: Kanban board, Eisenhower matrix, commitments

> **Status:** §2 (matrix and commitments) specified 2026-09-27 as roadmap task **E0**. §1 (Kanban) is written by
> task **K0**; the column decisions already settled are in [ROADMAP.md → Epic K](ROADMAP.md#epic-k-dual-axis-view-engine-list--kanban).

## 1. Kanban board (K0)

_To be written by K0._

Already settled with the owner (2026-09-27), for K0 to fold in:

- **Schedule mode** (the default): columns Inbox, Today, Upcoming, Anytime, Someday, Done; disjoint; a drop into
  Upcoming requires a date.
- **Importance mode** (tasks K9, K10): the same cards grouped by `importance` into Undecided, Not important,
  Important, Committed, for triaging many tasks quickly: multi-select, multi-card drag, and keyboard shortcuts to
  send the selection to a column. A drop into Committed requires a deadline (EM4). Behind `board.importance`.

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
