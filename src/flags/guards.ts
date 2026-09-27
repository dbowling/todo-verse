// Pure guard logic for F5 (FEATURE_FLAGS.md §4): the mechanics behind "a flagged view/menu item/shortcut is
// absent when off and present when on," factored out of any one component so `ViewOutlet`, a future menu's
// item list, and `useGuardedKeyboard` (`src/hooks/useGuardedKeyboard.ts`) can all share one tested
// implementation instead of three copies of the same `flag ? ... : ...` check. Nothing here reads a flag
// itself — every function takes the already-evaluated `Record<FlagKey, FlagResult>` from `useFlags()`, so
// none of it depends on React at all.

import type { FlagResult } from './evaluate';
import type { FlagKey } from './registry';

function isOn(flags: Record<FlagKey, FlagResult>, flag: FlagKey | undefined): boolean {
  return !!flag && flags[flag].value;
}

// -- Views (ViewOutlet's registry) ------------------------------------------------------------------

export interface ViewRegistryEntry<T> {
  /** Gates `Alt`. Absent, or on with no `Alt` given, both mean "always show `List`". */
  flag?: FlagKey;
  /** The view's ordinary list form — always what's shown when the flag is off or absent. */
  List: T;
  /** An alternate form (e.g. a future Kanban board), shown only while `flag` is on. Left undefined until
   * the epic that builds it (K1) exists to supply one — the guard behaves identically to having no `flag`
   * at all in the meantime (FEATURE_FLAGS.md §4: "falls back to that view's list form"). */
  Alt?: T;
}

/** Which of a view registry entry's two forms to render, given the caller's evaluated flags. */
export function pickViewComponent<T>(
  entry: ViewRegistryEntry<T>,
  flags: Record<FlagKey, FlagResult>
): T {
  return entry.Alt && isOn(flags, entry.flag) ? entry.Alt : entry.List;
}

// -- Menu items --------------------------------------------------------------------------------------

export interface FlaggableMenuItem {
  flag?: FlagKey;
}

/** Whether one menu item (or keyboard shortcut, shape-compatible) should exist at all right now — an
 * absent flag always means "always visible," matching `<Flag>`'s own `fallback = null` default. */
export function isMenuItemVisible(
  item: FlaggableMenuItem,
  flags: Record<FlagKey, FlagResult>
): boolean {
  return !item.flag || isOn(flags, item.flag);
}

/** `items.filter(...)` for a menu/list whose entries can each declare an optional `flag` — an off flag
 * omits the item entirely (FEATURE_FLAGS.md §4), not just disables it. */
export function filterVisibleMenuItems<T extends FlaggableMenuItem>(
  items: T[],
  flags: Record<FlagKey, FlagResult>
): T[] {
  return items.filter(item => isMenuItemVisible(item, flags));
}

// -- Keyboard shortcuts -------------------------------------------------------------------------------

export interface GuardedBinding<Handler> {
  handler: Handler;
  /** Omitted entirely (never registered — not merely a no-op) when this flag is off. */
  flag?: FlagKey;
}

/** A binding map whose entries are either a plain handler (always registered, exactly like today's
 * `useKeyboard` bindings) or a `{ handler, flag }` pair. `useGuardedKeyboard` filters this down to a plain
 * binding map before handing it to `useKeyboard`. */
export type GuardableBindings<Handler> = Record<string, Handler | GuardedBinding<Handler>>;

function isGuardedBinding<Handler>(
  value: Handler | GuardedBinding<Handler>
): value is GuardedBinding<Handler> {
  return !!value && typeof value === 'object' && 'handler' in value;
}

/** Drops every binding whose `flag` is off, unwrapping the rest to plain `combo -> handler` entries a
 * plain keyboard-binding consumer (`useKeyboard`) can use unchanged. */
export function filterGuardedBindings<Handler>(
  bindings: GuardableBindings<Handler>,
  flags: Record<FlagKey, FlagResult>
): Record<string, Handler> {
  const result: Record<string, Handler> = {};
  for (const [combo, binding] of Object.entries(bindings)) {
    if (!isGuardedBinding(binding)) {
      result[combo] = binding;
      continue;
    }
    if (isMenuItemVisible(binding, flags)) {
      result[combo] = binding.handler;
    }
  }
  return result;
}
