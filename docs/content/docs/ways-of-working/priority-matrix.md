---
title: Priority matrix
weight: 2
---

{{< badge content="In development" color="yellow" >}}

> [!NOTE]
> The Priority matrix is a **preview**. It appears once you turn on **Priority matrix** in Settings → Ways of
> working. What you sort is saved and syncs between your devices, like the rest of your data. With [Commitments](/docs/ways-of-working/commitments/) turned on you can
> also commit to a to-do from its editor.

The Priority matrix (often called the **Eisenhower matrix**) sorts your to-dos and projects by two questions: _is
it urgent?_ and _is it important?_ The ones that are both stand out from the ones that are neither, which makes
it a good gut-check on where to spend today.

## The four quadrants

|                   | **Urgent**   | **Not urgent** |
| ----------------- | ------------ | -------------- |
| **Important**     | **Do**       | **Schedule**   |
| **Not important** | **Delegate** | **Eliminate**  |

- **Urgent** comes from the deadline: anything due inside the urgent window (including overdue) is urgent. By
  default the window is today; see [Urgent means](#urgent-means) to widen it.
- **Important** is something you decide. New to-dos start **undecided** and wait in an **Unsorted** tray beside
  the grid (urgent ones are marked, so they're easy to spot) until you drag them into a quadrant.

## Urgent means

With the Priority matrix on, its card in **Settings → Ways of working** has an **Urgent means** choice. It sets
how far ahead a deadline counts as urgent:

| Option            | A to-do is urgent when it is due… |
| ----------------- | --------------------------------- |
| **Due today**     | by the end of today (the default) |
| **Within 2 days** | by the end of tomorrow            |
| **Within 3 days** | by the end of the third day       |
| **Within 7 days** | by the end of the seventh day     |

- **Today counts as day 1.** "Within 3 days" means today, tomorrow and the day after.
- **Overdue is always urgent**, whichever option you pick.
- Changing it moves cards between quadrants straight away. Nothing about the to-dos themselves changes, and the
  window moves with you each day.
- Dragging a card into Urgent or out of it asks for a deadline inside or after the window.
- The choice is saved to your account and follows you to every device. You can change it while offline; it
  applies at once and syncs when you're back online. If you turn the Priority matrix off, the choice is kept and
  applies again when you turn it back on.

## Where to find it

The matrix shows in two places:

- **In a list.** Inbox, Today, Upcoming, Anytime and Someday get a **List / Matrix** switch at the top right of
  the list's title. Choosing **Matrix** replaces the list, below the tag filters, with the grid for exactly that
  list's to-dos. Each list keeps its own choice until you reload, and every list starts as a list. On a phone
  the switch is two icons in the top bar. Press <kbd>Cmd</kbd> + <kbd>Option</kbd> + <kbd>M</kbd> to flip the
  current list between List and Matrix.
- **As its own view.** A **Matrix** item in the sidebar, after Board, shows a broader grid. Filters above it
  narrow what's shown: **schedule** (All active, Inbox, Today, Upcoming, Anytime or Someday), **project** (all,
  no project, or one project), **kind** (to-dos, projects or both) and the usual tag chips. The filters reset
  when you leave the view.

Cards look like the Board's cards. On a phone the Unsorted tray sits on top and the four quadrants stack in one
column.

## Dragging between quadrants

| Drag a to-do…                  | What happens                                                                                                                                 |
| ------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------- |
| into an Important quadrant     | It's marked important                                                                                                                        |
| into a Not important quadrant  | It's marked not important (with Commitments on, a committed to-do asks whether to keep its deadline)                                         |
| into Urgent, when it isn't yet | Toverse asks for a deadline, suggesting today                                                                                                |
| out of Urgent                  | Toverse asks for a later deadline, or to clear it                                                                                            |
| into Unsorted                  | It goes back to undecided; its deadline is kept unless you choose otherwise (with Commitments on, a committed to-do asks whether to keep it) |
| within a quadrant              | It's reordered                                                                                                                               |

Drag several selected cards at once, or drop a card on a sidebar list or a tag (for example Someday) like any
other to-do. The move letters (<kbd>I</kbd>, <kbd>T</kbd>, <kbd>U</kbd>, <kbd>A</kbd>, <kbd>S</kbd>,
<kbd>D</kbd>) reschedule the selected cards; they change when a to-do is scheduled, not how important it is.
On a phone, long-press a card to pick it up.

Cancel any prompt and the card goes back where it was. Committed items sit at the top of their quadrant, and a
committed item with an approaching deadline moves from Schedule to Do on its own when the day comes.
