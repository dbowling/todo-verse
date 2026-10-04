---
title: Toverse
layout: hextra-home
---

<!-- Keep each shortcode on one line: Prettier (npm run format) rewraps multi-line shortcodes into blockquotes. -->

{{< hextra/hero-badge link="docs/ways-of-working/" >}}<span>New: Ways of Working</span>{{< icon name="arrow-circle-right" attributes="height=14" >}}{{< /hextra/hero-badge >}}

<div class="hx:mt-6 hx:mb-6">
{{< hextra/hero-headline >}}A calm to-do list&nbsp;<br class="hx:sm:block hx:hidden" />that's yours{{< /hextra/hero-headline >}}
</div>

<div class="hx:mb-12">
{{< hextra/hero-subtitle >}}Toverse is a fast, focused task manager for Mac and iPhone.&nbsp;<br class="hx:sm:block hx:hidden" />It syncs in real time through a server you own, and works just as well offline.{{< /hextra/hero-subtitle >}}
</div>

<div class="hx:mb-6">
{{< hextra/hero-button text="Get started" link="docs/user-guide/getting-started/" >}}
{{< hextra/hero-button text="Read the overview" link="docs/" style="background: transparent; color: inherit; border: 1px solid currentColor;" >}}
</div>

<div style="margin-top: 4rem; margin-bottom: 1rem;">
{{< hextra/hero-section >}}Overview{{< /hextra/hero-section >}}
</div>

{{< hextra/hero-subtitle style="font-size: 1.125rem; margin-bottom: 1rem;" >}}Most to-do apps make you choose. Simple ones stay out of your way but hold your data hostage in someone else's cloud. Powerful ones can do anything, but greet you with a wall of fields, views and settings before you've written a single task.{{< /hextra/hero-subtitle >}}

{{< hextra/hero-subtitle style="font-size: 1.125rem; margin-bottom: 1rem;" >}}**Toverse doesn't make you choose.** It starts as a clean, keyboard-first list inspired by the best personal task managers: an Inbox for capturing, Today for focusing, Upcoming for planning, and Someday for everything you're not ready to commit to. Every change syncs between your devices within a second or two, through a PocketBase server that you run and control. When you want more structure, you switch it on. When you don't, it never gets in the way.{{< /hextra/hero-subtitle >}}

{{< hextra/hero-subtitle style="font-size: 1.125rem; margin-bottom: 1rem;" >}}[Read the full overview →](/docs/){{< /hextra/hero-subtitle >}}

<div style="margin-top: 4rem; margin-bottom: 1rem;">
{{< hextra/hero-section >}}Features{{< /hextra/hero-section >}}
</div>

{{< hextra/feature-grid >}}
{{< hextra/feature-card title="Your data, your server" icon="server" link="docs/features/#your-data-your-server" subtitle="Toverse syncs through a self-hosted PocketBase server. No third-party cloud, no ads, no data mining. Only accounts you create can sign in." >}}
{{< hextra/feature-card title="Real-time sync, offline first" icon="refresh" link="docs/user-guide/sync-and-offline/" subtitle="Edits appear on your other devices in a second or two. Offline? Keep working: changes are saved on the device and sent the moment you reconnect." >}}
{{< hextra/feature-card title="A native Mac app" icon="desktop-computer" link="docs/features/#everywhere-you-work" subtitle="A lightweight native app for macOS, with iPhone on the way. On phones, Toverse turns into a touch-first layout with drawers, sheets and long-press drag." >}}
{{< hextra/feature-card title="Keyboard first" icon="lightning-bolt" link="docs/user-guide/keyboard-shortcuts/" subtitle="Capture with N, move with the arrow keys, extend selections with Shift, and edit with Enter. Your hands never leave the keyboard." >}}
{{< hextra/feature-card title="Plan by when, not just what" icon="calendar" link="docs/user-guide/lists/" subtitle="Schedule to-dos for Today, a future date, Anytime or Someday. Items scheduled for a date show up in Today when the day arrives, on every device." >}}
{{< hextra/feature-card title="Projects, tags and checklists" icon="collection" link="docs/user-guide/to-dos-and-projects/" subtitle="Group work into projects with progress at a glance, slice any list by tags, and break to-dos into ordered checklists." >}}
{{< /hextra/feature-grid >}}

<div style="margin-top: 4rem; margin-bottom: 1rem;">
{{< hextra/hero-section >}}Ways of Working{{< /hextra/hero-section >}}
</div>

{{< hextra/hero-subtitle style="font-size: 1.125rem; margin-bottom: 1.5rem;" >}}Everyone plans differently. **Ways of Working** are optional views and workflows you can turn on for yourself in **Settings**, on top of the everyday lists. Turn them off again whenever you like: your to-dos are never changed, only how you see them.{{< /hextra/hero-subtitle >}}

{{< hextra/feature-grid >}}
{{< hextra/feature-card title="Board view" icon="view-boards" link="docs/ways-of-working/board-view/" subtitle="See your to-dos as Kanban columns (Inbox, Today, Upcoming, Anytime, Someday and Done) and drag them between columns to reschedule." >}}
{{< hextra/feature-card title="Priority matrix" icon="view-grid" link="docs/ways-of-working/priority-matrix/" subtitle="The Eisenhower matrix: sort to-dos by urgency and importance into Do, Schedule, Delegate and Eliminate." >}}
{{< hextra/feature-card title="Commitments" icon="badge-check" link="docs/ways-of-working/commitments/" subtitle="Mark the promises you've made. Committed items get a badge everywhere and rise to the top of Today." >}}
{{< hextra/feature-card title="Apple Reminders" icon="bell" link="docs/ways-of-working/apple-reminders/" subtitle="Capture with Siri and get notified by Reminders. The lists you choose and Toverse stay in step, both ways, from the Mac app." >}}
{{< /hextra/feature-grid >}}

<div style="margin-top: 4rem; margin-bottom: 1rem;">
{{< hextra/hero-section >}}User Guide{{< /hextra/hero-section >}}
</div>

{{< hextra/hero-subtitle style="font-size: 1.125rem; margin-bottom: 1rem;" >}}New to Toverse? The [User Guide](/docs/user-guide/) covers signing in, the lists, to-dos and projects, tags, keyboard shortcuts, using Toverse on a phone, and how sync behaves when you go offline.{{< /hextra/hero-subtitle >}}

<div style="margin-top: 4rem; margin-bottom: 1rem;">
{{< hextra/hero-section >}}Developer Guide{{< /hextra/hero-section >}}
</div>

{{< hextra/hero-subtitle style="font-size: 1.125rem; margin-bottom: 4rem;" >}}Toverse is built with React, TypeScript, PocketBase and Tauri. The [Developer Guide](/docs/developer-guide/) covers setting up a machine with a single `mise install`, the everyday commands, the architecture, the sync engine, the backend, feature flags and how to work on this site.{{< /hextra/hero-subtitle >}}
