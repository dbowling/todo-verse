import clsx from 'clsx';
import { useDndMonitor, useDroppable, type DragEndEvent } from '@dnd-kit/core';
import { SortableContext, arrayMove, verticalListSortingStrategy } from '@dnd-kit/sortable';
import type { Item, ThingsData } from '../../models/types';
import { useItemSelector, useModal, useThings } from '../../state';
import { isUrgent } from '../../models/selectors';
import { useKeyboard } from '../../hooks/useKeyboard';
import { DndScope, useAppDnd } from '../../dnd';
import type { DndData } from '../../dnd';
import { uncommitDisplayName, useAskUncommit } from '../Commitments';
import { useTaskEditorModal } from '../TaskForm';
import { MatrixDeadlinePrompt } from './MatrixDeadlinePrompt';
import { MatrixCard } from './MatrixCard';
import { useMatrixImportance } from './useMatrixImportance';
import { isEmptyPlan, planMatrixDrop } from './matrixDrop';
import {
  CELL_META,
  MATRIX_CELL_IDS,
  QUADRANT_IDS,
  groupIntoCells,
  type MatrixCellId,
  type MatrixCells,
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
//
// E3 (VIEWS_SPEC.md §2.4, EM12): cards are sortable drag sources in the one `AppDndProvider`
// (`origin: 'matrix'`, `MatrixCard.tsx`), so they can also be dropped on the sidebar's targets. Each cell
// is a plain droppable carrying `matrixCell` (never a `target`), and `MatrixDndMonitor` below resolves
// drops on cells itself — `planMatrixDrop` says what each §2.4 row means, this file asks the questions
// (confirm to uncommit, deadline picker) and applies the answer: mock importance, plus the real
// `setItemsDeadline`, together, only once every question is answered. Cancelling changes nothing.

const EMPTY_TEXT: Record<MatrixCellId, string> = {
  do: 'Nothing urgent and important',
  schedule: 'Nothing to plan',
  delegate: 'Nothing to hand off',
  eliminate: 'Nothing to let go of',
  unsorted: 'Everything is sorted'
};

/** Each cell's `SortableContext` id — `collision.ts` reads the `matrix-cell:` prefix to tell a card's own
 * cell from a foreign one. */
export function matrixCellContainerId(id: MatrixCellId): string {
  return `matrix-cell:${id}`;
}

function cellFromContainerId(containerId: unknown): MatrixCellId | null {
  if (typeof containerId !== 'string' || !containerId.startsWith('matrix-cell:')) {
    return null;
  }
  const id = containerId.slice('matrix-cell:'.length) as MatrixCellId;
  return MATRIX_CELL_IDS.includes(id) ? id : null;
}

function sortableContainerIdOf(data: Record<string, unknown> | null | undefined): unknown {
  return (data?.sortable as { containerId?: unknown } | undefined)?.containerId;
}

export interface EisenhowerMatrixProps {
  items: Item[];
  data: ThingsData;
  now: Date;
  /** Default to `useThings().actions`, mirroring `KanbanBoard`'s own `reorderItems` prop — lets
   * stand-alone stories pass spies. */
  reorderItems?(ids: string[]): void;
  setItemsDeadline?(ids: string[], deadline: Date | null): void;
}

interface CellProps {
  id: MatrixCellId;
  items: Item[];
  data: ThingsData;
  now: Date;
  onOpenTask(item: Item): void;
}

function MatrixCell({ id, items, data, now, onOpenTask }: CellProps) {
  const meta = CELL_META[id];
  const { setNodeRef, isOver } = useDroppable({
    id: `matrix-drop:${id}`,
    data: { matrixCell: id } satisfies DndData
  });

  return (
    <div
      ref={setNodeRef}
      className={clsx('c-matrix-cell', `c-matrix-cell--${id}`, isOver && 'is-drop-target')}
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

      <SortableContext
        id={matrixCellContainerId(id)}
        items={items.map(item => item.id)}
        strategy={verticalListSortingStrategy}
      >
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
                markUrgent={id === 'unsorted' && isUrgent(item, now)}
                onOpenTask={onOpenTask}
              />
            ))
          )}
        </div>
      </SortableContext>
    </div>
  );
}

interface MatrixDndMonitorProps {
  cells: MatrixCells;
  items: Item[];
  now: Date;
  reorderItems(ids: string[]): void;
  setItemsDeadline(ids: string[], deadline: Date | null): void;
}

// See `KanbanColumn.tsx`'s `ColumnDndMonitor` for why this lives in its own leaf component:
// `useDndMonitor` must be a descendant of the `DndContext` it monitors (`AppDndProvider`'s, or
// `DndScope`'s stand-alone one), not an ancestor of it.
function MatrixDndMonitor({
  cells,
  items,
  now,
  reorderItems,
  setItemsDeadline
}: MatrixDndMonitorProps) {
  const app = useAppDnd();
  const { importanceOf, setImportance } = useMatrixImportance();
  const { openModal, closeModal } = useModal();
  const askUncommit = useAskUncommit();

  function moveToCell(ids: string[], to: MatrixCellId) {
    const moving = items.filter(item => ids.includes(item.id));
    const plan = planMatrixDrop(moving, to, importanceOf, now);
    if (isEmptyPlan(plan)) {
      return;
    }

    // Both writes happen together, after the last question: the importance change and the deadline
    // the drop needed (`later`/`urgent`) are one user action (EM12: "one record update"). `removedIds`
    // are items whose deadline the uncommit question already removed: they no longer need the
    // deadline question, so only the rest is asked.
    function apply(deadline?: Date | null, removedIds: string[] = []) {
      if (removedIds.length > 0) {
        setItemsDeadline(removedIds, null);
      }
      const planned = plan.deadline?.ids.filter(id => !removedIds.includes(id)) ?? [];
      if (planned.length > 0 && deadline !== undefined) {
        setItemsDeadline(planned, deadline);
      }
      if (Object.keys(plan.importance).length > 0) {
        setImportance(plan.importance);
      }
    }

    function askDeadline(removedIds: string[] = []) {
      const { deadline } = plan;
      const ids = deadline?.ids.filter(id => !removedIds.includes(id)) ?? [];
      if (!deadline || ids.length === 0) {
        apply(undefined, removedIds);
        return;
      }
      openModal({
        title: 'Deadline',
        body: (
          <MatrixDeadlinePrompt
            kind={deadline.kind}
            now={now}
            canClear={deadline.kind === 'later' ? deadline.canClear : undefined}
            setDeadline={date => {
              apply(date, removedIds);
              closeModal();
            }}
          />
        )
      });
    }

    if (plan.uncommitIds.length > 0) {
      // EM15: the one uncommit dialog (Keep deadline / Remove deadline / Cancel). Into an Urgent
      // quadrant an item must keep its deadline, so there is nothing to remove.
      const uncommitting = moving.filter(item => plan.uncommitIds.includes(item.id));
      askUncommit(
        uncommitting.map(uncommitDisplayName),
        removeDeadline => askDeadline(removeDeadline ? plan.uncommitIds : []),
        {
          canRemoveDeadline: CELL_META[to].urgent !== true,
          anyDeadline: uncommitting.some(item => item.deadline !== null)
        }
      );
      return;
    }

    askDeadline();
  }

  function reorderWithinCell(cell: MatrixCellId, activeId: string, overId: string) {
    // VIEWS_SPEC.md §2.5: committed items stay ahead of uncommitted ones, so a card can't be dropped
    // across that line (it would only ever snap back — the cell always sorts committed first).
    if ((importanceOf(activeId) === 'committed') !== (importanceOf(overId) === 'committed')) {
      return;
    }
    const ids = cells[cell].map(item => item.id);
    const oldIndex = ids.indexOf(activeId);
    const newIndex = ids.indexOf(overId);
    if (oldIndex === -1 || newIndex === -1) {
      return;
    }
    reorderItems(arrayMove(ids, oldIndex, newIndex));
  }

  useDndMonitor({
    onDragEnd(event: DragEndEvent) {
      const { active, over } = event;
      const source = (active.data.current as DndData | undefined)?.source;
      if (source?.origin !== 'matrix' || !over) {
        return;
      }

      const overData = over.data.current as DndData | undefined;
      if (overData?.target) {
        // Dropped on a sidebar/tag target: `AppDndProvider`'s `resolveDrop` handles it.
        return;
      }

      const activeCell = cellFromContainerId(sortableContainerIdOf(active.data.current));
      const overCell =
        (overData?.matrixCell as MatrixCellId | undefined) ??
        cellFromContainerId(sortableContainerIdOf(over.data.current));
      if (!activeCell || !overCell) {
        return;
      }

      if (overCell === activeCell) {
        if (active.id !== over.id && overData?.matrixCell === undefined) {
          reorderWithinCell(activeCell, String(active.id), String(over.id));
        }
        return;
      }

      const known = new Set(items.map(item => item.id));
      const dragIds = (app?.dragIds.length ? app.dragIds : [String(active.id)]).filter(id =>
        known.has(id)
      );
      moveToCell(dragIds, overCell);
    }
  });

  return null;
}

export function EisenhowerMatrix({
  items,
  data,
  now,
  reorderItems,
  setItemsDeadline
}: EisenhowerMatrixProps) {
  const { actions } = useThings();
  const { importanceOf } = useMatrixImportance();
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
    <DndScope>
      <div className="c-matrix" data-testid="eisenhower-matrix">
        <MatrixDndMonitor
          cells={cells}
          items={items}
          now={now}
          reorderItems={reorderItems ?? actions.reorderItems}
          setItemsDeadline={setItemsDeadline ?? actions.setItemsDeadline}
        />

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
    </DndScope>
  );
}

export default EisenhowerMatrix;
