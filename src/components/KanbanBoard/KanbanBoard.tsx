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
  const columnRefs = useRef<Partial<Record<BoardColumnId, HTMLDivElement>>>({});
  const hasScrolledToCurrent = useRef(false);

  // KB3: opening the board from a list scrolls that list's column into view, once.
  useEffect(() => {
    if (hasScrolledToCurrent.current || !currentColumn) {
      return;
    }
    hasScrolledToCurrent.current = true;
    columnRefs.current[currentColumn]?.scrollIntoView({ inline: 'start', block: 'nearest' });
  }, [currentColumn]);

  function scrollToColumn(id: BoardColumnId) {
    setActiveTab(id);
    columnRefs.current[id]?.scrollIntoView({
      inline: 'start',
      block: 'nearest',
      behavior: 'smooth'
    });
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
              onClick={() => scrollToColumn(column.id)}
            >
              {COLUMN_META[column.id].label}
              <span className="c-kanban-board__tab-count">{column.items.length}</span>
            </button>
          ))}
        </div>
      )}

      <div className="c-kanban-board__scroller">
        {columns.map(column => (
          <div
            key={column.id}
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
