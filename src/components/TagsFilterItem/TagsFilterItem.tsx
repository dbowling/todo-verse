import { useRef, type MouseEvent, type PointerEvent } from 'react';
import clsx from 'clsx';
import type { Tag } from '../../models/types';
import { useTagsFilter } from '../../state';
import { useDropTarget } from '../../dnd';
import { AreaGlyph } from '../AreaGlyph';
import { TagContextMenu } from '../TagContextMenu';

// Ports `../app/components/tags-filter-item.js` + `../app/templates/components/tags-filter-item.hbs`.
//
// A tag chip is also a `src/dnd/types.ts` drop target (`{type: 'tag', tagId}`) — a list row dropped
// on it adds the tag (Owner decisions: "Tag filter chips add the tag"). "All"/"No Tag" (rendered
// separately by `TagsFilter`) are never targets, so only this component gets `useDropTarget`.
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
  const { setNodeRef, dropClassName } = useDropTarget(`tag-filter:${item.id}`, {
    type: 'tag',
    tagId: item.id
  });

  // MOBILE_SPEC.md §4/§5.1: touch tap selects the tag, same as a plain mousedown — but must never
  // select on `pointerdown` (which would fire whenever the horizontally scrollable row starts a
  // scroll), so a touch/pen pointer skips the desktop `mousedown` handler and acts on `click` instead,
  // once the tap (no scroll in between) has actually completed. See `ItemsTask.tsx` for the same
  // pattern.
  const lastPointerTypeRef = useRef<string | null>(null);

  const handlePointerDown = (event: PointerEvent<HTMLDivElement>) => {
    lastPointerTypeRef.current = event.pointerType;
  };

  const handleMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    if (lastPointerTypeRef.current === 'touch' || lastPointerTypeRef.current === 'pen') {
      return;
    }
    if (event.metaKey) {
      toggleItem?.(item);
    } else {
      selectItem?.(item);
    }
  };

  const handleClick = () => {
    const pointerType = lastPointerTypeRef.current;
    if (pointerType !== 'touch' && pointerType !== 'pen') {
      return;
    }
    selectItem?.(item);
  };

  return (
    <TagContextMenu tag={item}>
      <div
        ref={setNodeRef}
        className={clsx('c-tags-filter__item', { 'is-selected': isSelected }, dropClassName)}
        onPointerDown={handlePointerDown}
        onMouseDown={handleMouseDown}
        onClick={handleClick}
        {...rest}
      >
        <AreaGlyph tag={item} />
        {item.name}
      </div>
    </TagContextMenu>
  );
}

export default TagsFilterItem;
