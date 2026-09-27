# UX problems

Known user-experience problems waiting for refinement. Each entry says what happens, why, and the options, so it
can be picked up later as a roadmap task. Add new problems at the end with the next number; mark resolved ones
with the commit or task that fixed them rather than deleting them.

| #    | Problem                                      | Status | Found                       |
| ---- | -------------------------------------------- | ------ | --------------------------- |
| UX-1 | Today's tasks are listed again under Anytime | Open   | 2026-09-27, planning Epic K |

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
