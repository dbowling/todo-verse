---
title: Documentation
weight: 8
---

This site is built with [Hugo](https://gohugo.io) and the [Hextra](https://imfing.github.io/hextra/) theme, from
the `docs/` folder of the repository.

## Working on it

```bash
mise install            # installs Hugo (extended) and Go
mise run docs:serve     # live reload on http://localhost:1313
mise run docs:build     # build into docs/public, as CI does
```

The theme is a Hugo module, so the first build downloads it with Go. `docs:build` treats every warning as an
error, including a site-absolute link (like `/docs/user-guide/`) that points at no page. CI runs it on every
push and pull request.

## Layout

```
docs/
  hugo.yaml                    Site config: menus, theme params
  go.mod, go.sum               The Hextra theme version
  layouts/_markup/             Link render hook that fails the build on broken internal links
  content/
    _index.md                  Homepage
    docs/_index.md             Overview
    docs/features.md
    docs/ways-of-working/      One page per opt-in view or workflow
    docs/user-guide/           How to use the app
    docs/developer-guide/      How to work on the app
```

## Writing

- **Link to other pages** with site-absolute paths, like `[Lists](/docs/user-guide/lists/)`, so the build can
  check them.
- **Link to repository files** (specs, source) with full GitHub URLs. Specs such as `DATA_MODEL.md` stay at the
  repository root, where agents and contributors read them; this site summarizes and links to them.
- **Order pages** with `weight` in the front matter.
- **Callouts** use GitHub's syntax (`> [!NOTE]`, `> [!TIP]`, `> [!WARNING]`). Hextra's shortcodes (`badge`,
  `cards`, `callout`) work too.
- Say so at the top of a page that describes something not built yet, with a **Planned** or **In development**
  badge.

## When to update

A change that users can see updates the [User Guide](/docs/user-guide/) (and
[Ways of Working](/docs/ways-of-working/) for opt-in features). A change to how the project is built, run or
structured updates the relevant [Developer Guide](/docs/developer-guide/) page. Do it in the same commit as the
change.
