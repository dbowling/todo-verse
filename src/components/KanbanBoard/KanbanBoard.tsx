import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import type { Item, ThingsData } from '../../models/types';
import { useItemSelector, useModal, useTaskEditor, useThings } from '../../state';
import { useKeyboard } from '../../hooks/useKeyboard';
import { useLayout } from '../../hooks/useLayout';
import { DndScope } from '../../dnd';
import { TaskForm } from '../TaskForm';
import { KanbanColumn, COLUMN_META } from './KanbanColumn';
import type { BoardColumn, BoardColumnId } from './boardColumns';

export interface KanbanBoardProps {
  columns: BoardColumn[];
  data: ThingsData;
  now: Date;
  /** Defaults to `useThings().actions.reorderItems`, mirroring `ItemsList`/`SidebarNav`'s own prop —
   * lets stand-alone stories pass a spy without a real store action. */
  reorderItems?(ids: string[]): void;
}

// K1/K2 (VIEWS_SPEC.md §1.2/§1.5/§1.8): the six-column board, fed already-grouped columns (see
// `boardColumns.ts`). Regular layout: a fixed-width (272px), horizontally scrolling row of columns, each
// scrolling vertically on its own with a sticky header. Compact (MOBILE_SPEC.md §4): one ~85vw column at
// a time with scroll-snap and a tab row (name + count) that jumps to a column on tap.
//
// K4 (VIEWS_SPEC.md §1.3, KB11): columns are `src/dnd` drop targets and cards are sortable drag sources
// (`KanbanColumn.tsx`), joining the app's single shared `DndContext` (`AppDndProvider`) rather than
// owning one of their own. `DndScope` is what lets this component's own stand-alone stories keep
// reordering without that provider — see `ItemsList`/`SidebarNav` for the same pattern. Auto-scroll near
// the scroller's left/right edge while dragging is dnd-kit's own default `DndContext` behavior (it walks
// up the dragged node's scrollable ancestors, which includes `.c-kanban-board__scroller`) — nothing extra
// to wire up here.
//
// K1 rework: the board is its own sidebar item now, not opened "from" a list, so there's no longer a
// `currentColumn` to accent or scroll to on mount -- the board (and, on compact, its tab row) always
// starts at its first column.
export function KanbanBoard({ columns, data, now, reorderItems }: KanbanBoardProps) {
  const { actions } = useThings();
  const doReorderItems = reorderItems ?? actions.reorderItems;
  const { compact } = useLayout();
  const itemSelector = useItemSelector();
  const taskEditor = useTaskEditor();
  const { openModal, closeModal } = useModal();
  const [activeTab, setActiveTab] = useState<BoardColumnId>(columns[0]?.id ?? 'inbox');
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const columnRefs = useRef<Partial<Record<BoardColumnId, HTMLDivElement>>>({});

  // K5 (VIEWS_SPEC.md §1.4, KB18): "double-click or Enter opens the item" -- Enter is already handled
  // app-wide (`AppMain`'s own Enter keyup handler, which this view's `AppMain` wraps around
  // `KanbanBoard`, calls `taskEditor.edit(task)` for the last-selected item exactly like a list row
  // would). There's no list row here for the task editor to swap into in place, though, so this watches
  // `taskEditor.task` and opens it in the shared modal instead -- a popover on desktop, a sheet on
  // compact (`ModalDialog`'s existing responsive split) -- covering both that global Enter handler and
  // `BoardSortableCard`'s own double-click (which only calls `taskEditor.edit`, the same as Enter).
  const openTaskIdRef = useRef<string | null>(null);

  function commitAndCloseTaskEditor() {
    const draft = taskEditor.task;
    if (draft) {
      // Only the fields that actually changed, like `ItemsTask`'s own `stopEditing` -- see its comment.
      const patch = taskEditor.changes();
      if (Object.keys(patch).length > 0) {
        actions.updateTask(draft.id, patch);
      }
    }
    taskEditor.clear();
    closeModal();
  }

  useEffect(() => {
    const task = taskEditor.task;
    if (!task) {
      openTaskIdRef.current = null;
      return;
    }
    if (!columns.some(column => column.items.some(item => item.id === task.id))) {
      // Not one of this board's items -- opened from elsewhere (a list), not this component's concern.
      return;
    }
    if (openTaskIdRef.current === task.id) {
      // Already showing this task's modal.
      return;
    }
    openTaskIdRef.current = task.id;
    openModal({
      title: task.name || 'New To-Do',
      body: <TaskForm stopEditing={commitAndCloseTaskEditor} />
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [taskEditor.task?.id]);

  function openTask(item: Item) {
    if (item.kind === 'task') {
      taskEditor.edit(item);
    }
  }

  // KB18: "↑/↓ move the selection within a column" -- unlike `AppMain`'s own arrow-key handling (a
  // single flat `.js-item` list), the board has several independent lists, so this looks up which
  // column the last-selected item is in and moves within just that one; it doesn't spill into the next/
  // previous column at the top/bottom edge. Board cards deliberately don't carry `.js-item` (so
  // `AppMain`'s own handler, mounted around every view including this one, finds nothing and no-ops
  // instead of double-handling the same keys).
  useKeyboard(
    {
      ArrowDown: () => moveSelectionWithinColumn(1),
      ArrowUp: () => moveSelectionWithinColumn(-1)
    },
    { type: 'keydown' }
  );

  function moveSelectionWithinColumn(direction: 1 | -1) {
    if (!itemSelector.hasItems) {
      const first = columns.find(column => column.items.length > 0)?.items[0];
      if (first) {
        itemSelector.selectOnly(first.id);
      }
      return;
    }

    const lastId = itemSelector.items[itemSelector.items.length - 1];
    const column = columns.find(candidate => candidate.items.some(item => item.id === lastId));
    if (!column) {
      return;
    }

    const ids = column.items.map(item => item.id);
    const index = ids.indexOf(lastId);
    const nextIndex = index + direction;
    if (nextIndex < 0 || nextIndex >= ids.length) {
      return;
    }
    itemSelector.selectOnly(ids[nextIndex]);
  }

  // Scrolls only `.c-kanban-board__scroller` itself, by its own `scrollLeft` -- `Element.scrollIntoView`
  // (the first cut of this) walks up and scrolls every ancestor that isn't fully showing the target,
  // which on compact included the page/`.l-container__main`, clipping the tab row and the column's own
  // left edge off-screen. `getBoundingClientRect` (not `offsetLeft`) because nothing here guarantees the
  // scroller is `column`'s `offsetParent`.
  function scrollToColumn(id: BoardColumnId, behavior: ScrollBehavior) {
    const scroller = scrollerRef.current;
    const column = columnRefs.current[id];
    if (!scroller || !column) {
      return;
    }
    const left =
      column.getBoundingClientRect().left -
      scroller.getBoundingClientRect().left +
      scroller.scrollLeft;
    scroller.scrollTo({ left, behavior });
  }

  // Compact only: keeps the active tab in sync with whichever column the user swiped to, not just the
  // one a tab tap targeted. `root: scroller` scopes intersection to the horizontal scroller itself (not
  // the viewport), so this doesn't fire for a column that's vertically below the fold on a short screen.
  useEffect(() => {
    if (!compact) {
      return;
    }
    const scroller = scrollerRef.current;
    if (!scroller) {
      return;
    }

    const observer = new IntersectionObserver(
      entries => {
        const mostVisible = entries
          .filter(entry => entry.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        const id = mostVisible?.target.getAttribute('data-column-id') as BoardColumnId | null;
        if (id) {
          setActiveTab(id);
        }
      },
      { root: scroller, threshold: [0.5, 0.75, 1] }
    );

    for (const element of Object.values(columnRefs.current)) {
      if (element) {
        observer.observe(element);
      }
    }

    return () => observer.disconnect();
  }, [compact, columns]);

  function handleTabClick(id: BoardColumnId) {
    setActiveTab(id);
    scrollToColumn(id, 'smooth');
  }

  return (
    <DndScope>
      <div className="c-kanban-board">
        {compact && (
          <div className="c-kanban-board__tabs" role="tablist" aria-label="Board columns">
            {columns.map(column => (
              <button
                key={column.id}
                type="button"
                role="tab"
                aria-selected={activeTab === column.id}
                className={clsx('c-kanban-board__tab', activeTab === column.id && 'is-active')}
                onClick={() => handleTabClick(column.id)}
              >
                {COLUMN_META[column.id].label}
                <span className="c-kanban-board__tab-count">{column.items.length}</span>
              </button>
            ))}
          </div>
        )}

        <div className="c-kanban-board__scroller" ref={scrollerRef}>
          {columns.map(column => (
            <div
              key={column.id}
              data-column-id={column.id}
              ref={element => {
                if (element) {
                  columnRefs.current[column.id] = element;
                } else {
                  delete columnRefs.current[column.id];
                }
              }}
              className="c-kanban-board__column-wrap"
            >
              <KanbanColumn
                id={column.id}
                items={column.items}
                data={data}
                now={now}
                reorderItems={doReorderItems}
                onOpenTask={openTask}
              />
            </div>
          ))}
        </div>
      </div>
    </DndScope>
  );
}

export default KanbanBoard;
