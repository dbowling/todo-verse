import { useEffect, useRef, useState } from 'react';
import clsx from 'clsx';
import type { ThingsData } from '../../models/types';
import { useLayout } from '../../hooks/useLayout';
import { KanbanColumn, COLUMN_META } from './KanbanColumn';
import type { BoardColumn, BoardColumnId } from './boardColumns';

export interface KanbanBoardProps {
  columns: BoardColumn[];
  data: ThingsData;
  now: Date;
  /** KB3 (VIEWS_SPEC.md §1.1): the column matching wherever the board was opened from, if any -- gets
   * the accent header (regular layout) and the initial scroll/selected tab (compact). */
  currentColumn?: BoardColumnId;
}

// K2 (VIEWS_SPEC.md §1.2/§1.5/§1.8): the six-column board, from already-grouped columns (see
// `boardColumns.ts`) -- pure/presentational, no store, no drag and drop (K4/K5 add those). Regular
// layout: a fixed-width (272px), horizontally scrolling row of columns, each scrolling vertically on its
// own with a sticky header. Compact (MOBILE_SPEC.md §4): one ~85vw column at a time with scroll-snap and
// a tab row (name + count) that jumps to a column on tap.
export function KanbanBoard({ columns, data, now, currentColumn }: KanbanBoardProps) {
  const { compact } = useLayout();
  const [activeTab, setActiveTab] = useState<BoardColumnId>(
    currentColumn ?? columns[0]?.id ?? 'inbox'
  );
  const scrollerRef = useRef<HTMLDivElement | null>(null);
  const columnRefs = useRef<Partial<Record<BoardColumnId, HTMLDivElement>>>({});
  const hasScrolledToCurrent = useRef(false);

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

  // KB3: opening the board from a list scrolls that list's column into view, once -- instantly (no
  // `behavior: 'smooth'`), since this is the board's initial position, not a response to a tap.
  useEffect(() => {
    if (hasScrolledToCurrent.current || !currentColumn) {
      return;
    }
    hasScrolledToCurrent.current = true;
    scrollToColumn(currentColumn, 'auto');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentColumn]);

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
              isCurrent={column.id === currentColumn}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

export default KanbanBoard;
