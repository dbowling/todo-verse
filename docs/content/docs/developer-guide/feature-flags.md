---
title: Feature flags
weight: 7
---

Feature flags let unfinished or optional UI ship in the codebase while staying hidden. They power
[Ways of Working](/docs/ways-of-working/).

## How a flag's value is decided

The first of these that exists wins:

1. **Dev override:** set from the dev menu or the Storybook toolbar. Development builds only.
2. **User override:** a user's own choice, stored in PocketBase (`user_feature_flags`).
3. **System default:** set by an admin in PocketBase (`feature_flags`).
4. **Code default:** from the registry in `src/flags/registry.ts`.

Flags hide UI; they are never a security boundary. Data access is enforced by API rules alone.

## Using a flag

```tsx
const showBoard = useFlag('view.kanban');

<Flag name="view.eisenhower" fallback={<ListView />}>
  <MatrixView />
</Flag>;
```

Unknown keys don't typecheck. Views, menu items and keyboard shortcuts also accept a `flag` directly.

## Ways of Working

A flag marked `userOptIn`, with a user-facing `title` and `details`, appears as a card in **Settings → Ways of
working**, where users switch it for themselves.

## Adding a flag

1. Add the key to `src/flags/registry.ts` with `default: false`.
2. Seed it, off, in a new Go migration. If it's opt-in, give it a `title` and `details`.
3. Guard the UI, and add `FlagOn` / `FlagOff` stories.
4. Update the [Ways of Working](/docs/ways-of-working/) pages if users will see it.
5. Once the feature is permanent, remove the guards, then the registry entry, then the record (in a migration).

The full design is in
[`FEATURE_FLAGS.md`](https://github.com/dbowling/todo-verse/blob/main/FEATURE_FLAGS.md).
