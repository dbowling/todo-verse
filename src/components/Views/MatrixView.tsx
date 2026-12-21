import { useState } from 'react';
import { useFocus } from '../../focus';
import { useThings } from '../../state';
import { useFilterByTags } from '../../utils/filterByTags';
import { AppMain } from '../AppMain';
import {
  DEFAULT_MATRIX_FILTER,
  EisenhowerMatrix,
  MatrixFilters,
  filterMatrixItems,
  matrixScheduleItems,
  pickableProjects,
  type MatrixFilter,
  type MatrixSchedule
} from '../EisenhowerMatrix';

// E2 (VIEWS_SPEC.md §2.6, EM11): the Matrix sidebar item's own view. Header: title "Matrix", the usual
// tags filter (`AppMain`; the union of the five lists' tags, like the board), then the broad filters —
// schedule chips (default All active), a project picker and a kind switch. Filter state is client-only
// and lives in this component, so it resets when you leave the view. Always `hasContent`: an empty grid
// still shows its cells, not the generic list placeholder.
export function MatrixView() {
  const { data, now } = useThings();
  const { focus } = useFocus();
  const [schedule, setSchedule] = useState<MatrixSchedule>('all');
  const [filter, setFilter] = useState<MatrixFilter>(DEFAULT_MATRIX_FILTER);

  const scoped = filterMatrixItems(matrixScheduleItems(schedule, data, now, focus), filter);
  const items = useFilterByTags(scoped);

  return (
    <AppMain folder="matrix" hasContent>
      {() => (
        <>
          <MatrixFilters
            schedule={schedule}
            onScheduleChange={setSchedule}
            filter={filter}
            onFilterChange={setFilter}
            projects={pickableProjects(data, now, focus)}
          />
          <EisenhowerMatrix items={items} data={data} now={now} />
        </>
      )}
    </AppMain>
  );
}

export default MatrixView;
