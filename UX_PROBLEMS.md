# UX problems

Known user-experience problems waiting for refinement. Each entry says what happens, why, and the options, so it
can be picked up later as a roadmap task. Add new problems at the end with the next number; mark resolved ones
with the commit or task that fixed them rather than deleting them.

| #    | Problem                                             | Status                 | Found                        |
| ---- | --------------------------------------------------- | ---------------------- | ---------------------------- |
| UX-1 | Today's tasks are listed again under Anytime        | Open                   | 2026-09-27, planning Epic K  |
| UX-2 | "Delegate" in a personal app                        | Open                   | 2026-09-27, planning Epic E  |
| UX-3 | No keyboard drag onto sidebar and tag targets       | Open                   | 2026-09-28, sidebar-dnd      |
| UX-4 | Phone: sidebar unreachable while dragging           | Open                   | 2026-09-28, sidebar-dnd      |
| UX-5 | A task made urgent in the matrix doesn't join Today | Open                   | 2026-09-28, matrix drops     |
| UX-6 | Untagged items are invisible while focused          | Resolved by AF6 (AO21) | 2026-10-04, planning Epic AF |
| UX-7 | The area view shows only a project's current to-dos | Open                   | 2026-10-04, building AF4     |
| UX-8 | Capture in a project view while focused             | Open (built: no tag)   | 2026-10-04, building AF6     |

## UX-1: Today's tasks are listed again under Anytime

**What happens.** A task scheduled for Today appears in the Today list and again in the Anytime list.

**Why.** The Anytime rule is `(when = anytime || isToday(now)) && isActive && …`
([DATA_MODEL §2.1](DATA_MODEL.md#21-view-membership-what-each-screen-queries)), copied from the original app,
where Anytime means "everything I could do now", Today included. The project view splits tasks the same way.

**Decided so far.** The Kanban board (Epic K) doesn't repeat it: its columns are disjoint, so a Today task is
only in the Today column.

**Options for the list views.**

1. Leave the list views as they are (matches the original app), and accept that the board and the lists
   disagree about what "Anytime" contains.
2. Exclude Today tasks from Anytime everywhere, so lists and board agree.
3. Keep them in Anytime but mark them (a star, or a "Today" section at the top of Anytime), so the duplication is
   visible and intentional.

**Needs:** an owner decision, then a small task touching the Anytime selector, the project view split, their
tests and DATA_MODEL §2.1.

## UX-2: "Delegate" in a personal app

**What happens.** The matrix's urgent-but-not-important quadrant is called **Delegate**, from the classic
Eisenhower matrix. In a single-person app it isn't obvious who you'd delegate to.

**Decided so far.** Keep the name for now ([VIEWS_SPEC EM6](VIEWS_SPEC.md#21-decisions)). A personal list can
still delegate: to an AI agent, or by asking someone for help.

**Ideas for refinement.**

- Explain the quadrant in its empty state or a tooltip ("hand it off: an AI agent, a friend, a service").
- Offer quick actions on items in this quadrant that change their settings so they move to an adjacent
  quadrant: push the deadline out (→ Eliminate), or mark it important (→ Do).
- Later, a real "delegated" state (who or what it went to), if delegation to agents becomes a feature.

**Needs:** owner decisions on wording and the quick actions, then a task after E6.

## UX-3: No keyboard drag onto sidebar and tag targets

**What happens.** You can drag items with the mouse onto sidebar projects and list names (Inbox, Today, etc.) and tag chips to move, schedule, or tag them. There's no keyboard shortcut that does the same thing.

**Workaround.** The actions bar (**Move**, **When**, **Delete**) does the same things from the keyboard, so it isn't a blocker. Tag chips have no keyboard equivalent for adding a tag to a whole selection.

**Ideas for refinement.**

- A two-key combo to enter "keyboard drag mode" (like `G D`, then arrow keys to pick a target)—but this is complex and may not be worth the effort.
- Extend the actions bar with quick-action buttons that match the most common drags (move to a recent project, schedule for today, etc.).

**Decision (2026-09-28).** Single-letter keys move the selected items (I Inbox, T Today, U Upcoming, A Anytime,
S Someday, D Done), in lists, on the board and in the matrix: VIEWS_SPEC KB17, built in K5. Tags and projects still
have no key; the actions bar covers them.

## UX-4: Phone: sidebar unreachable while dragging

**What happens.** On a phone the sidebar is a drawer, closed while you work in a list, so the only drop targets you can reach during a drag are the **tag chips** in the list header. Sidebar projects and lists (Inbox, Today, Trash…) can't be reached.

**Workaround.** Tap **Select**, then use the actions bar (**Move**, **When**, **Delete**).

**Ideas for refinement.**

- A small "quick project" menu (most recent projects) that appears above the list during a drag.
- Dismiss the drawer on drag start but show a dismissible badge at the top of the list naming the dragged item and offering quick targets.

**Needs:** owner decision on whether a refinement is worth tackling or if the current workaround is acceptable.

## UX-5: A task made urgent in the matrix doesn't join Today

**What happens.** Dragging a task into **Do** (urgent and important) asks for a deadline; picking today sets the
deadline, but the task's schedule is untouched, so it doesn't appear in **Today**. The owner expects a task that is
urgent today to be in Today.

**Ideas for refinement.**

- When a matrix drop sets a deadline of today (or earlier) on an item that isn't in Today, also schedule it for
  Today (`when = 'today'`) in the same update.
- Or, more broadly: items due today always show in Today (a DATA_MODEL §2.1 view-membership change).

**Needs:** a fix in a later task (logged 2026-09-28, not scheduled yet); decide between the two ideas.

## UX-6: Untagged items are invisible while focused

**What happens.** With Focus on an area, the Inbox shows only items that have that area. An item with no area tag
doesn't appear in any focused Inbox.

**Why.** Focus is strict by owner decision ([AREAS_AND_OKRS.md](AREAS_AND_OKRS.md), AO6), so that nothing outside
the focused area shows in the scoped lists. Items captured while Focus is on All, or on another device, have no
area. Auto-tag on capture (AO7) only covers items created while focused.

**Ideas for refinement.**

- A small count on the Focus control, such as "3 outside Focus", so the hidden items are noticed.
- A one-line hint at the bottom of a focused Inbox when untagged items exist, with a link to see them.
- An "Assign area" quick action for untagged items.

**Decided.** The owner chose the hint on 2026-10-04 ([AREAS_AND_OKRS.md](AREAS_AND_OKRS.md), AO21). A focused Inbox
shows a quiet line below the list, such as "3 to-dos without an area". Choosing it shows them, with an **Assign
area** action. Nothing appears when there are none. Focus stays strict otherwise (AO6). Roadmap task AF6 built it: `InboxAreaHint`, shown under a focused Inbox, reveals the untagged to-dos as ordinary
rows and assigns the chosen area to the selected ones.

## UX-7: The area view shows only a project's current to-dos

**What happens.** In an area view each project lists the to-dos its own view calls current (the "anytime" list:
not scheduled for later, not someday, not logged). A project whose to-dos are all scheduled for later or logged
shows only its heading. The area view also has no tag chips in its header, and projects are not draggable in it
(reorder them in the sidebar group).

**Why.** [AREAS_AND_OKRS.md](AREAS_AND_OKRS.md) §3.2 says "each project with its to-dos, using the existing
folders and headings" without saying which to-dos. The conservative reading is what Anytime shows for a project.
Tag chips were left out because a filter chosen in another list would silently hide area items that always carry
the area tag.

**Ideas for refinement.**

- Show "Show later items" and "Show logged items" disclosures under each project, as the project view has.
- Add the tags filter to the area view, scoped to the area's own items.
- Make the project headings sortable (one `areaOrder` key per drag) next to the sidebar.

**Needs:** an owner decision on which of these the area view wants.

## UX-8: Capture in a project view while focused

**What happens.** With Focus on an area, a to-do created inside a project view gets no area tag. If the project
does not have the focused area, the new to-do is not in focus and won't appear in the focused lists.

**Why.** [AREAS_AND_OKRS.md](AREAS_AND_OKRS.md) §3.4 adds the area to items "created in a scoped list", and a
project view opened directly is not scoped by Focus (§3.3, AE3): the person went to that project on purpose. AE4's
"a to-do created inside a project of that area gets nothing extra" then holds trivially. AF6 built this reading.

**Alternative.** Tag the to-do with the focused area unless its project already has it (AE4 read on its own), so
it shows up in the focused lists while carrying an area its project lacks.

**Needs:** owner confirmation of the built behaviour.
