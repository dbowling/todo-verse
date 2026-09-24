import type { MouseEvent } from 'react';
import clsx from 'clsx';
import type { Tag } from '../../models/types';
import { useTagsFilter } from '../../state';

// Ports `../app/components/tags-filter-item.js` + `../app/templates/components/tags-filter-item.hbs`.
export interface TagsFilterItemProps {
  item: Tag;
  /** `(action "selectItem")` — called on plain mousedown. */
  selectItem?: (item: Tag) => void;
  /** `(action "toggleItem")` — called on cmd/ctrl-mousedown. */
  toggleItem?: (item: Tag) => void;
  /** Forwarded to the root element, matching the Ember `data-test-tags-filter-item=tag.id` attribute. */
  'data-test-tags-filter-item'?: string;
}

export function TagsFilterItem({ item, selectItem, toggleItem, ...rest }: TagsFilterItemProps) {
  const tagsFilter = useTagsFilter();
  const isSelected = tagsFilter.isSelected(item.id);

  const handleMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    if (event.metaKey) {
      toggleItem?.(item);
    } else {
      selectItem?.(item);
    }
  };

  return (
    <div
      className={clsx('c-tags-filter__item', { 'is-selected': isSelected })}
      onMouseDown={handleMouseDown}
      {...rest}
    >
      {item.name}
    </div>
  );
}

export default TagsFilterItem;
