---
title: Features
weight: 2
---

## Everyday lists

Toverse organizes to-dos by **when** you'll do them, so each list answers one question:

| List         | Answers                                                                   |
| ------------ | ------------------------------------------------------------------------- |
| **Inbox**    | What have I captured but not sorted yet?                                  |
| **Today**    | What am I doing today?                                                    |
| **Upcoming** | What's scheduled for a later date, grouped by month?                      |
| **Anytime**  | What could I do next, whenever I have time?                               |
| **Someday**  | What might I do one day, but not now?                                     |
| **Logbook**  | What have I finished or canceled?                                         |
| **Trash**    | What have I deleted? (Restore anything, or empty the Trash to remove it.) |
| **Projects** | Each project gets its own list, split into Anytime, Upcoming and Someday. |

A to-do scheduled for a date moves into Today on its own when that day arrives, on every device, with nothing
running in the background to make it happen. See [Lists](/docs/user-guide/lists/).

## To-dos, projects, tags and checklists

- **To-dos** have a name, notes, a schedule, an optional deadline, tags and a checklist.
- **Projects** group related to-dos and show their progress as a small pie. Completing a project completes
  what's left in it.
- **Tags** cut across lists and projects. Filter any list by one or more tags, or by "No Tag".
- **Checklists** break a to-do into ordered steps you can tick off and drag into a new order.

See [To-dos and projects](/docs/user-guide/to-dos-and-projects/) and
[Tags and filtering](/docs/user-guide/tags-and-filtering/).

## Your data, your server

Toverse syncs through [PocketBase](https://pocketbase.io), a single-binary open-source backend that you host.
There's no public sign-up: accounts are created by whoever runs the server, and each account can only ever see
its own data.

## Real-time sync that works offline

- Changes reach your other devices within a second or two.
- Every change is saved on the device before it's sent, so closing the app or losing the connection never loses
  work.
- Edits are sent field by field, so two devices changing different things about the same to-do both win.
- Reordering a list sends one small update, not the whole list.

See [Sync and offline](/docs/user-guide/sync-and-offline/).

## Everywhere you work

- **Mac:** a native macOS app built with [Tauri](https://tauri.app), small and quick to start.
- **iPhone:** planned, sharing the same touch-first layout already built for small screens.
- **Browser:** the same app runs in any modern browser.

On small screens Toverse adapts: the sidebar becomes a drawer, menus become bottom sheets, tapping a to-do
opens it, long-press starts a drag, and a **Select** button replaces Shift and Cmd-clicking. See
[Using Toverse on a phone](/docs/user-guide/phone-and-touch/).

## Keyboard first

Create, select, edit and delete without touching the mouse. Press <kbd>?</kbd> in the app for the full list, or
see [Keyboard shortcuts](/docs/user-guide/keyboard-shortcuts/).

## Motion that explains

Animations are short and quiet, and they only show what changed: a completed to-do slides away instead of
vanishing, menus open from where you clicked. Toverse follows your system's **Reduce motion** setting.

## Ways of Working

Optional views and workflows you turn on for yourself: a Kanban board, an Eisenhower priority matrix and
commitments. See [Ways of Working](/docs/ways-of-working/).
