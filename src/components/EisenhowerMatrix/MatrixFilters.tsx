import clsx from 'clsx';
import type { Project } from '../../models/types';
import {
  MATRIX_SCHEDULES,
  type MatrixFilter,
  type MatrixKind,
  type MatrixSchedule
} from './matrixItems';

// E2 (VIEWS_SPEC.md §2.6, EM11): the Matrix view's filters above the grid — schedule chips, a project
// picker and a kind switch. (The tag chips are the usual `TagsFilter` in the view's title section.)

const SCHEDULE_LABELS: Record<MatrixSchedule, string> = {
  all: 'All active',
  inbox: 'Inbox',
  today: 'Today',
  upcoming: 'Upcoming',
  anytime: 'Anytime',
  someday: 'Someday'
};

const KIND_OPTIONS: Array<{ kind: MatrixKind; label: string }> = [
  { kind: 'task', label: 'To-dos' },
  { kind: 'project', label: 'Projects' },
  { kind: 'both', label: 'Both' }
];

export interface MatrixFiltersProps {
  schedule: MatrixSchedule;
  onScheduleChange(schedule: MatrixSchedule): void;
  filter: MatrixFilter;
  onFilterChange(filter: MatrixFilter): void;
  projects: Project[];
}

export function MatrixFilters({
  schedule,
  onScheduleChange,
  filter,
  onFilterChange,
  projects
}: MatrixFiltersProps) {
  return (
    <div className="c-matrix-filters" data-testid="matrix-filters">
      <div className="c-matrix-filters__chips" role="radiogroup" aria-label="Schedule">
        {MATRIX_SCHEDULES.map(value => (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={schedule === value}
            className={clsx('c-matrix-filters__chip', schedule === value && 'is-selected')}
            onClick={() => onScheduleChange(value)}
          >
            {SCHEDULE_LABELS[value]}
          </button>
        ))}
      </div>

      <div className="c-matrix-filters__row">
        <label className="c-matrix-filters__field">
          <span className="c-matrix-filters__label">Project</span>
          <select
            className="c-matrix-filters__select"
            value={filter.project}
            onChange={event => onFilterChange({ ...filter, project: event.target.value })}
          >
            <option value="all">All</option>
            <option value="none">No project</option>
            {projects.map(project => (
              <option key={project.id} value={project.id}>
                {project.name || 'New project'}
              </option>
            ))}
          </select>
        </label>

        <div className="c-matrix-filters__kind" role="radiogroup" aria-label="Kind">
          {KIND_OPTIONS.map(option => (
            <button
              key={option.kind}
              type="button"
              role="radio"
              aria-checked={filter.kind === option.kind}
              className={clsx(
                'c-matrix-filters__chip',
                filter.kind === option.kind && 'is-selected'
              )}
              onClick={() => onFilterChange({ ...filter, kind: option.kind })}
            >
              {option.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export default MatrixFilters;
