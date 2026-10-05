import {
  useEffect,
  useRef,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent
} from 'react';
import clsx from 'clsx';
import { useDndContext } from '@dnd-kit/core';
import { useFocus } from '../../focus';
import type { Project, Status } from '../../models/types';
import {
  isCanceled,
  isCompleted,
  projectActiveTasks,
  isProjectShownInLogbook,
  isProjectShownInToday,
  isProjectShownInUpcoming
} from '../../models/selectors';
import { useItemSelector, useThings } from '../../state';
import { formatDate } from '../../utils/formatDate';
import { AreaGlyph } from '../AreaGlyph';
import { Icon } from '../Icon';
import { DeadlineInfo } from '../DeadlineInfo';
import { ProjectCheckbox } from '../ProjectCheckbox';
import { SyncIssueIndicator } from '../SyncIssueIndicator';
import { CommittedBadge } from '../Commitments';

// Ports `../app/components/items-project.js` + `../app/templates/components/items-project.hbs`.
//
// `itemSelector` service -> `useItemSelector()`. `router.transitionTo('project', item)` -> `setView({ project: id })`.
// The `{{#sortable-item}}` wrapper element lives one level up, in `ItemsList`'s `SortableItem` — this
// component only renders what `items-project.js`'s own root renders, unchanged (`c-item js-item` plus
// its `classNameBindings`, and `data-item-id`). The Ember component never defines an `isEditing`
// computed property, so its `isSortable: not('isEditing')` classNameBinding is always true — replicated
// here as an unconditional `is-sortable` class.

export interface ItemsProjectProps {
  item: Project;
  placeholder?: string;
  /** `selectBetween=@selectBetween` — the `app-main` "select between" action, threaded through `items-list`. */
  selectBetween?(element: HTMLElement): void;
}

export function ItemsProject({
  item,
  placeholder = 'New Project',
  selectBetween
}: ItemsProjectProps) {
  const { data, setView, actions, now } = useThings();
  const itemSelector = useItemSelector();

  const completed = isCompleted(item);
  const canceled = isCanceled(item);
  const selected = itemSelector.isSelected(item.id);

  // AF6: while focused, the focused area's own chip is hidden.
  const { focus } = useFocus();
  const tags = item.tagIds
    .map(tagId => data.tags.find(tag => tag.id === tagId))
    .filter((tag): tag is NonNullable<typeof tag> => Boolean(tag) && tag?.id !== focus);

  const activeTasksCount = projectActiveTasks(item, data, now).length;

  const rootRef = useRef<HTMLDivElement | null>(null);

  // See the matching comment in `ItemsTask.tsx` — defers `selectOnly` on an already-selected row
  // (part of a multi-selection) to the following click, so a drag started from this mousedown can still
  // snapshot the whole selection.
  const deferSelectOnlyRef = useRef(false);
  const dndContext = useDndContext();
  useEffect(() => {
    if (dndContext.active) {
      deferSelectOnlyRef.current = false;
    }
  }, [dndContext.active]);

  function markProjectAsNew() {
    actions.markItemsAs([item.id], 'new');
  }

  function markProjectAsCompleted(status?: Status) {
    actions.markItemsAs([item.id], 'completed', status);
  }

  function selectItem(event: ReactMouseEvent<HTMLDivElement>) {
    // Ignore taps inside the checkbox and inside portaled content (the checkbox's confirmation sheet
    // bubbles here through the React tree).
    const target = event.target as HTMLElement;
    if (!rootRef.current?.contains(target) || target.closest('.js-checkbox')) {
      return;
    }

    if (event.shiftKey && itemSelector.hasItems) {
      itemSelector.select(item.id);
      if (rootRef.current) {
        selectBetween?.(rootRef.current);
      }
    } else if (event.metaKey) {
      itemSelector.toggle(item.id);
    } else if (itemSelector.isSelected(item.id) && itemSelector.items.length > 1) {
      deferSelectOnlyRef.current = true;
    } else {
      deferSelectOnlyRef.current = false;
      itemSelector.selectOnly(item.id);
    }
  }

  function handleDoubleClick() {
    setView({ project: item.id });
  }

  // MOBILE_SPEC.md §5.1: pointer-aware handling — see the matching comment in `ItemsTask.tsx`. Touch
  // tap opens the project (`setView`); in selection mode it toggles selection instead.
  const lastPointerTypeRef = useRef<string | null>(null);

  function handlePointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    lastPointerTypeRef.current = event.pointerType;
  }

  function handleMouseDown(event: ReactMouseEvent<HTMLDivElement>) {
    if (lastPointerTypeRef.current === 'touch' || lastPointerTypeRef.current === 'pen') {
      return;
    }
    selectItem(event);
  }

  function handleClick(event: ReactMouseEvent<HTMLDivElement>) {
    const pointerType = lastPointerTypeRef.current;
    if (pointerType !== 'touch' && pointerType !== 'pen') {
      if (deferSelectOnlyRef.current) {
        deferSelectOnlyRef.current = false;
        itemSelector.selectOnly(item.id);
      }
      return;
    }

    // Ignore taps inside the checkbox and inside portaled content (the checkbox's confirmation sheet
    // bubbles here through the React tree).
    const target = event.target as HTMLElement;
    if (!rootRef.current?.contains(target) || target.closest('.js-checkbox')) {
      return;
    }

    if (itemSelector.selectionMode) {
      itemSelector.toggle(item.id);
    } else {
      setView({ project: item.id });
    }
  }

  return (
    <div
      ref={rootRef}
      data-item-id={item.id}
      className={clsx(
        'c-item',
        'js-item',
        completed && 'is-completed',
        canceled && 'is-canceled',
        selected && 'is-selected',
        'is-sortable'
      )}
      onPointerDown={handlePointerDown}
      onMouseDown={handleMouseDown}
      onDoubleClick={handleDoubleClick}
      onClick={handleClick}
    >
      <div className="c-item__line">
        <ProjectCheckbox
          project={item}
          markProjectAsNew={markProjectAsNew}
          markProjectAsCompleted={markProjectAsCompleted}
        />

        {isProjectShownInToday(item, now) && <Icon name="today" className="c-item__star" />}

        {isProjectShownInLogbook(item) && item.processedAt && (
          <div className="c-item__completed-at">{formatDate(item.processedAt)}</div>
        )}

        {isProjectShownInUpcoming(item, now) && item.upcomingAt && (
          <div className="c-item__upcoming-at">{formatDate(item.upcomingAt)}</div>
        )}

        <div
          className={clsx(
            'c-item__name',
            'c-item__name--project',
            !item.name && 'c-item__name--placeholder'
          )}
        >
          {item.name || placeholder}
        </div>

        <CommittedBadge item={item} />

        {item.notes && <Icon name="has-notes" className="c-item__has-icon" />}

        <div className="c-item__counter">{activeTasksCount}</div>

        {tags.map(tag => (
          <div key={tag.id} className="c-item__tag">
            <AreaGlyph tag={tag} />
            {tag.name}
          </div>
        ))}

        {!completed && item.deadline && (
          <DeadlineInfo className="c-item__deadline" deadline={item.deadline} />
        )}

        <SyncIssueIndicator collection="projects" id={item.id} />
      </div>
    </div>
  );
}

export default ItemsProject;
