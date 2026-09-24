import clsx from 'clsx';
import type { Tag } from '../../models/types';
import { useTagsFilter } from '../../state';
import { TagsFilterItem } from '../TagsFilterItem';

// Ports `../app/components/tags-filter.js` + `../app/templates/components/tags-filter.hbs`.
export interface TagsFilterProps {
  tags: Tag[];
}

export function TagsFilter({ tags }: TagsFilterProps) {
  const tagsFilter = useTagsFilter();

  const selectItem = (tag: Tag) => tagsFilter.selectOnly(tag.id);
  const toggleItem = (tag: Tag) => tagsFilter.toggle(tag.id);

  return (
    <div className="c-tags-filter">
      <div
        className={clsx('c-tags-filter__item', { 'is-selected': tagsFilter.isAllTagsMode })}
        onClick={() => tagsFilter.clear()}
        data-test-tags-filter-item="all-tags"
      >
        All
      </div>

      {tags.map(tag => (
        <TagsFilterItem
          key={tag.id}
          item={tag}
          selectItem={selectItem}
          toggleItem={toggleItem}
          data-test-tags-filter-item={tag.id}
        />
      ))}

      <div
        className={clsx('c-tags-filter__item', { 'is-selected': tagsFilter.isNoTagMode })}
        onClick={() => tagsFilter.enableNoTagMode()}
        data-test-tags-filter-item="no-tags"
      >
        No Tag
      </div>
    </div>
  );
}

export default TagsFilter;
