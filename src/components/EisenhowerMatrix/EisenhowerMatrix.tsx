import clsx from 'clsx';
import type { Item, ThingsData } from '../../models/types';
import { useItemSelector } from '../../state';
import { useKeyboard } from '../../hooks/useKeyboard';
import { useTaskEditorModal } from '../TaskForm';
import { MatrixCard } from './MatrixCard';
import { useMockImportance } from './MockImportanceProvider';
import {
  CELL_META,
  QUADRANT_IDS,
  groupIntoCells,
  isUrgent,
  type MatrixCellId,
  type QuadrantId
} from './matrixModel';

// E2 (VIEWS_SPEC.md §2.3, EM6/EM9/EM11): the Eisenhower matrix mockup — a 2x2 grid (Important / Not
// important x Urgent / Not urgent = Do · Schedule · Delegate · Eliminate) plus the Unsorted tray for items
// nobody has triaged. It shows exactly the `items` it is given: the caller (a list view, or `MatrixView`)
// decides what belongs, after the tags filter. Importance comes from `MockImportanceProvider` (EM13).
//
// Layout. Regular: the tray is a column beside the grid; the grid has an Urgent / Not urgent header row
// and an Important / Not important header column. Compact (MOBILE_SPEC.md §4): the tray goes on top and
// the four quadrants stack vertically, each labelled with both axes in its own header (a 2x2 of ~165px
// cells makes the cards unreadable on a phone). Each cell scrolls on its own past a fixed height.

const EMPTY_TEXT: Record<MatrixCellId, string> = {
  do: 'Nothing urgent and important',
  schedule: 'Nothing to plan',
  delegate: 'Nothing to hand off',
  eliminate: 'Nothing to let go of',
  unsorted: 'Everything is sorted'
};

export interface EisenhowerMatrixProps {
  items: Item[];
  data: ThingsData;
  now: Date;
}

interface CellProps {
  id: MatrixCellId;
  items: Item[];
  data: ThingsData;
  now: Date;
  onOpenTask(item: Item): void;
}

function MatrixCell({ id, items, data, now, onOpenTask }: CellProps) {
  const { importanceOf } = useMockImportance();
  const meta = CELL_META[id];

  return (
    <div
      className={clsx('c-matrix-cell', `c-matrix-cell--${id}`)}
      data-testid={`matrix-cell-${id}`}
      data-cell-id={id}
    >
      <div className="c-matrix-cell__header">
        <div className="c-matrix-cell__title">{meta.label}</div>
        <div className="c-matrix-cell__hint">{meta.hint}</div>
        <div className="c-matrix-cell__count" data-testid={`matrix-count-${id}`}>
          {items.length}
        </div>
      </div>

      <div className="c-matrix-cell__body">
        {items.length === 0 ? (
          <div className="c-matrix-cell__empty">{EMPTY_TEXT[id]}</div>
        ) : (
          items.map(item => (
            <MatrixCard
              key={item.id}
              item={item}
              data={data}
              now={now}
              importance={importanceOf(item.id)}
              markUrgent={id === 'unsorted' && isUrgent(item, now)}
              onOpenTask={onOpenTask}
            />
          ))
        )}
      </div>
    </div>
  );
}

export function EisenhowerMatrix({ items, data, now }: EisenhowerMatrixProps) {
  const { importanceOf } = useMockImportance();
  const itemSelector = useItemSelector();

  const cells = groupIntoCells(items, importanceOf, now);
  const openTask = useTaskEditorModal(taskId => items.some(item => item.id === taskId));

  // Like the board's KB18: ↑/↓ move the selection within the selected card's own cell.
  useKeyboard(
    {
      ArrowDown: () => moveSelectionWithinCell(1),
      ArrowUp: () => moveSelectionWithinCell(-1)
    },
    { type: 'keydown' }
  );

  function moveSelectionWithinCell(direction: 1 | -1) {
    const order: MatrixCellId[] = ['unsorted', ...QUADRANT_IDS];
    if (!itemSelector.hasItems) {
      const first = order.map(id => cells[id]).find(cell => cell.length > 0)?.[0];
      if (first) {
        itemSelector.selectOnly(first.id);
      }
      return;
    }

    const lastId = itemSelector.items[itemSelector.items.length - 1];
    const cell = order
      .map(id => cells[id])
      .find(candidate => candidate.some(item => item.id === lastId));
    if (!cell) {
      return;
    }
    const ids = cell.map(item => item.id);
    const next = ids.indexOf(lastId) + direction;
    if (next >= 0 && next < ids.length) {
      itemSelector.selectOnly(ids[next]);
    }
  }

  const quadrant = (id: QuadrantId) => (
    <MatrixCell id={id} items={cells[id]} data={data} now={now} onOpenTask={openTask} />
  );

  return (
    <div className="c-matrix" data-testid="eisenhower-matrix">
      <div className="c-matrix__tray">
        <MatrixCell
          id="unsorted"
          items={cells.unsorted}
          data={data}
          now={now}
          onOpenTask={openTask}
        />
      </div>

      <div className="c-matrix__grid">
        <div className="c-matrix__axis c-matrix__axis--corner" aria-hidden="true" />
        <div className="c-matrix__axis c-matrix__axis--column" aria-hidden="true">
          Urgent
        </div>
        <div className="c-matrix__axis c-matrix__axis--column" aria-hidden="true">
          Not urgent
        </div>

        <div className="c-matrix__axis c-matrix__axis--row" aria-hidden="true">
          Important
        </div>
        {quadrant('do')}
        {quadrant('schedule')}

        <div className="c-matrix__axis c-matrix__axis--row" aria-hidden="true">
          Not important
        </div>
        {quadrant('delegate')}
        {quadrant('eliminate')}
      </div>
    </div>
  );
}

export default EisenhowerMatrix;
