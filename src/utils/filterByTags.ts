import { useTagsFilter } from '../state/hooks';

/** The slice of `useTagsFilter()` that `filterByTags` needs. */
export interface TagsFilterState {
  isAllTagsMode: boolean;
  isNoTagMode: boolean;
  isSelected(tagId: string): boolean;
}

/** `../app/helpers/filter-by-tags.js`, as a pure function over `{ items, tagsFilter }` state. */
export function filterByTags<T extends { tagIds: string[] }>(
  items: T[],
  tagsFilter: TagsFilterState
): T[] {
  if (tagsFilter.isAllTagsMode) {
    return items;
  }

  if (tagsFilter.isNoTagMode) {
    return items.filter(item => item.tagIds.length === 0);
  }

  return items.filter(item => item.tagIds.some(tagId => tagsFilter.isSelected(tagId)));
}

/** Convenience hook: reads `useTagsFilter()` from context and applies `filterByTags`. */
export function useFilterByTags<T extends { tagIds: string[] }>(items: T[]): T[] {
  const tagsFilter = useTagsFilter();
  return filterByTags(items, tagsFilter);
}
