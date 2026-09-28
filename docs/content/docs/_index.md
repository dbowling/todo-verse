---
title: Overview
linkTitle: Overview
weight: 1
---

Toverse is a personal to-do manager for Mac and iPhone. It pairs a calm, keyboard-first interface in the
tradition of the best personal task managers with something those apps don't offer: **real-time sync through
a server you own**.

## Why Toverse

- **You own your data.** Toverse syncs through [PocketBase](https://pocketbase.io), a small open-source
  backend you run yourself. Your tasks never pass through a third-party cloud, and only accounts you create
  can sign in.
- **It's fast everywhere.** Every list is computed on your device from data it already has, so switching
  lists, filtering by tag and reordering are instant, online or off.
- **It keeps working offline.** Changes are saved on the device first and sent when a connection comes back.
  Two devices editing different fields of the same to-do both keep their edits.
- **It stays simple until you ask for more.** The core app is a handful of lists. Boards, a priority matrix
  and commitments are [Ways of Working](/docs/ways-of-working/) you switch on for yourself. They're never
  forced on you.
- **It feels native.** A lightweight native Mac app, with an iPhone app on the way. On small screens the
  layout becomes touch-first: a drawer sidebar, bottom sheets and long-press drag.

## How it fits together

```mermaid
flowchart LR
  Mac["Mac app"] <-- "real-time sync" --> PB[("Your PocketBase server")]
  Phone["iPhone app (coming)"] <-- "real-time sync" --> PB
  Browser["Browser"] <-- "real-time sync" --> PB
```

Each device keeps a full copy of your to-dos, so it can show and change them without waiting for the
network. The server is the meeting point that keeps every copy in agreement.

## Where to next

{{< cards >}}
{{< card link="/docs/features/" title="Features" icon="sparkles" >}}
{{< card link="/docs/ways-of-working/" title="Ways of Working" icon="view-boards" >}}
{{< card link="/docs/user-guide/" title="User Guide" icon="book-open" >}}
{{< card link="/docs/developer-guide/" title="Developer Guide" icon="code" >}}
{{< /cards >}}

> [!NOTE]
> Toverse is under active development. The macOS app and web app work today; the iPhone app and hosted
> deployment are planned. Pages that describe features still being built say so at the top.
