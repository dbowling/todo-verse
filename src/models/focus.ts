// AF2 (AREAS_AND_OKRS.md §3.1, §3.3): the pure half of Focus. An item's areas are derived here and never
// stored, so every device gives the same answer (DATA_MODEL §2). Kept free of `selectors.ts` imports so the
// per-view selectors there can scope by focus without an import cycle.

import { compareOrder } from './order';
import type { Item, Tag, ThingsData } from './types';

/** `'all'`, or the id of the focused area tag. Client-only, never in `ThingsData` (AO8). */
export type Focus = 'all' | (string & {});

export const FOCUS_ALL = 'all' as const;

/** The area tags in sidebar order (`areaOrder`, plain `<`/`>`, ties by id). Also the ⌥1–⌥9 order. */
export function areaTags(data: Pick<ThingsData, 'tags'>): Tag[] {
  return data.tags
    .filter(tag => tag.isArea)
    .sort((a, b) => {
      const aKey = a.areaOrder ?? '';
      const bKey = b.areaOrder ?? '';
      if (aKey < bKey) return -1;
      if (aKey > bKey) return 1;
      return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
    });
}

/** The ids of `item`'s areas: its own area tags and, for a to-do in a project, the project's too (to-dos
 * inherit). A deleted or missing project contributes nothing (the to-do keeps its own). */
export function areaIdsOf(item: Item, data: ThingsData): string[] {
  const areaIds = new Set(data.tags.filter(tag => tag.isArea).map(tag => tag.id));
  if (areaIds.size === 0) {
    return [];
  }

  const result = new Set(item.tagIds.filter(tagId => areaIds.has(tagId)));
  if (item.kind === 'task' && item.projectId !== null) {
    const project = data.projects.find(candidate => candidate.id === item.projectId);
    if (project && !project.isDeleted) {
      for (const tagId of project.tagIds) {
        if (areaIds.has(tagId)) {
          result.add(tagId);
        }
      }
    }
  }
  return [...result];
}

export function isInFocus(item: Item, focus: Focus, data: ThingsData): boolean {
  return focus === FOCUS_ALL || areaIdsOf(item, data).includes(focus);
}

/** AE2 fallback: a focus on a tag that was deleted or demoted reads as `'all'`. */
export function resolveFocus(focus: Focus, data: Pick<ThingsData, 'tags'>): Focus {
  if (focus === FOCUS_ALL) {
    return FOCUS_ALL;
  }
  return data.tags.some(tag => tag.id === focus && tag.isArea) ? focus : FOCUS_ALL;
}

/** The generic list scoper: `items` unchanged (same array) for `'all'`, else only those in focus. */
export function scopeToFocus<T extends Item>(items: T[], focus: Focus, data: ThingsData): T[] {
  if (focus === FOCUS_ALL) {
    return items;
  }
  return items.filter(item => isInFocus(item, focus, data));
}

/** A project's position in `areaId`'s group: its `areaOrder` entry, a missing entry sorting last, then the
 * usual `order`/id. Plain `<`/`>`, never `localeCompare`. */
export function compareByAreaOrder(areaId: string) {
  return (a: Extract<Item, { kind: 'project' }>, b: Extract<Item, { kind: 'project' }>): number => {
    const aKey = a.areaOrder[areaId];
    const bKey = b.areaOrder[areaId];
    if (aKey !== undefined && bKey !== undefined) {
      if (aKey < bKey) return -1;
      if (aKey > bKey) return 1;
    } else if (aKey !== undefined) {
      return -1;
    } else if (bKey !== undefined) {
      return 1;
    }
    return compareOrder(a, b);
  };
}
