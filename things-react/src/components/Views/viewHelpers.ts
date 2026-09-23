// Small shared helpers for the view components below (not part of the public API).

export function sortByOrder<T extends { order: number }>(items: T[]): T[] {
  return [...items].sort((a, b) => a.order - b.order);
}

/** `{{group-by "key" (sort-by ...)}}` — groups already-sorted items by key, preserving first-seen order. */
export function groupPreserveOrder<T>(items: T[], keyFn: (item: T) => string | null): Array<[string, T[]]> {
  const groups = new Map<string, T[]>();

  for (const item of items) {
    const key = keyFn(item);
    if (key === null) {
      continue;
    }

    const group = groups.get(key);
    if (group) {
      group.push(item);
    } else {
      groups.set(key, [item]);
    }
  }

  return Array.from(groups.entries());
}
