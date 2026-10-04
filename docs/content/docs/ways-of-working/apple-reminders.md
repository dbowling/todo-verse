---
title: Apple Reminders
weight: 4
---

{{< badge content="In development" color="yellow" >}}

> [!NOTE]
> This page describes Apple Reminders sync as designed. It's being built now and will work from the
> **Apple Reminders** card in Settings → Ways of working, in the Mac app on macOS 14 or later. The iPhone app
> follows later.

Toverse and the Reminders app become two windows onto the same to-dos. Say "Hey Siri, remind me to call the
dentist" and it lands in Toverse's Inbox. Schedule a to-do in Toverse and Reminders notifies you that day, on
every Apple device. Tick it off on your watch and it's done in Toverse too.

## Turning it on

1. In **Settings → Ways of working**, switch on **Apple Reminders**. An **Apple Reminders** section appears in
   Settings.
2. Choose **Connect to Reminders**. macOS asks whether Toverse may access your reminders; allow it. (If you
   decline, the section offers **Open System Settings** so you can change your mind later.)
3. **Choose lists.** Tick the Reminders lists you want to sync and say where each one goes in Toverse: your
   **Inbox**, or a **project** (an existing one, or a new project named after the list). Your default Reminders
   list is already ticked and paired with Inbox, so Siri capture works right away.
4. Review the preview (how many reminders and to-dos will be added, and which ones look like the same item and
   will be linked rather than duplicated), then **Start syncing**.

Sync runs while the Mac app is open, and catches up when you launch it. Turn it on from **one Mac only**: both
iCloud and your Toverse server already deliver everything to your other devices.

## What stays in step

| In Toverse                     | In Reminders                       | Both ways?          |
| ------------------------------ | ---------------------------------- | ------------------- |
| Name and notes                 | Title and notes                    | Yes                 |
| Completed                      | Completed                          | Yes                 |
| Scheduled date (Today, a date) | Due date                           | Yes                 |
| Inbox or project               | The paired list                    | Yes                 |
| Moved to Trash                 | Deleted                            | Yes                 |
| Deadline                       | An extra alarm on the deadline day | Toverse → Reminders |

Toverse writes dates without a time, so Reminders notifies at your "Today notification" time from its own
settings. A time you set in Reminders is kept when you move the date in Toverse.

If the same thing changes on both sides before they've synced, Toverse's version is kept, except for
completion: once either side has completed a to-do, it stays completed. The **Recent activity** list in the
section shows what happened.

## What stays where it is

Tags, checklists, flags and priorities stay in the app you set them in. A deadline set in Toverse adds an alarm to the reminder so you're notified that day (at a time you choose, 9:00 by default), but changing that alarm in Reminders doesn't change the deadline. Reminders that repeat aren't
synced (Settings shows how many). Subtasks in Reminders arrive in Toverse as separate to-dos, because Apple
doesn't share the hierarchy with other apps.

Linked to-dos show a small Reminders mark with **Open in Reminders**. **Pause** stops syncing without
forgetting anything; **Disconnect** asks whether to keep or remove the reminders Toverse created, and never
removes anything from Toverse.

The design, including every rule above, is in
[`REMINDERS_SYNC.md`](https://github.com/dbowling/todo-verse/blob/main/REMINDERS_SYNC.md).
