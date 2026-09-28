import clsx from 'clsx';
import type { Item, Task, ThingsData } from '../../models/types';
import {
  getProject,
  isCanceled,
  isCompleted,
  projectActiveTasks,
  projectProgress
} from '../../models/selectors';
import { Icon } from '../Icon';
import { DeadlineInfo } from '../DeadlineInfo';
import { ProgressPie } from '../ProgressPie';
import { CommittedBadge } from '../Commitments';

// K2 (VIEWS_SPEC.md §1.4): cards only -- non-functional checkbox, no click/selection/opening (K5 wires
// that up, alongside drag). Reuses `ItemsTask`/`ItemsProject`'s own class names (`c-checkbox`,
// `c-item__tag`, `c-item__deadline`, `c-item__has-icon`, `c-item__counter`) where the visuals are the
// same, under new `c-kanban-card*` layout classes for the narrower card shape.

const MAX_VISIBLE_TAGS = 2;

export interface KanbanCardProps {
  item: Item;
  data: ThingsData;
  now: Date;
  /** E1: the committed badge follows `item.commitments`; the matrix passes `true` to always mark its
   * committed cards, as it did before the flag existed. */
  alwaysShowCommitted?: boolean;
}

export function KanbanCard({ item, data, now, alwaysShowCommitted }: KanbanCardProps) {
  if (item.kind === 'project') {
    return (
      <KanbanProjectCard
        project={item}
        data={data}
        now={now}
        alwaysShowCommitted={alwaysShowCommitted}
      />
    );
  }
  return (
    <KanbanTaskCard task={item} data={data} now={now} alwaysShowCommitted={alwaysShowCommitted} />
  );
}

function KanbanTaskCard({
  task,
  data,
  alwaysShowCommitted
}: {
  task: Task;
  data: ThingsData;
  now: Date;
  alwaysShowCommitted?: boolean;
}) {
  const project = getProject(data, task.projectId);
  const tags = task.tagIds
    .map(tagId => data.tags.find(tag => tag.id === tagId))
    .filter((tag): tag is NonNullable<typeof tag> => Boolean(tag));

  const visibleTags = tags.slice(0, MAX_VISIBLE_TAGS);
  const hiddenTagCount = tags.length - visibleTags.length;

  const completed = isCompleted(task);
  const canceled = isCanceled(task);
  const completedSubtasks = task.subtasks.filter(subtask => subtask.isCompleted).length;

  const hasMeta =
    Boolean(project) ||
    tags.length > 0 ||
    Boolean(task.notes) ||
    task.subtasks.length > 0 ||
    (Boolean(task.deadline) && !completed);

  return (
    <div
      data-item-id={task.id}
      data-testid={`kanban-card-${task.id}`}
      className={clsx('c-kanban-card', 'c-kanban-card--task', canceled && 'is-canceled')}
    >
      <div className="c-kanban-card__row">
        <div
          className={clsx(
            'c-checkbox',
            'c-kanban-card__checkbox',
            (completed || canceled) && 'is-checked'
          )}
        >
          {completed && <Icon name="checkbox-mark" className="c-checkbox__icon" />}
          {canceled && <Icon name="cancel" className="c-checkbox__icon c-checkbox__icon--cancel" />}
        </div>

        <div
          className={clsx(
            'c-kanban-card__title',
            !task.name && 'c-kanban-card__title--placeholder'
          )}
        >
          {task.name || 'New To-Do'}
        </div>

        <CommittedBadge item={task} force={alwaysShowCommitted} />
      </div>

      {hasMeta && (
        <div className="c-kanban-card__meta">
          {project && <div className="c-kanban-card__project">{project.name}</div>}

          {visibleTags.map(tag => (
            <div key={tag.id} className="c-item__tag">
              {tag.name}
            </div>
          ))}
          {hiddenTagCount > 0 && <div className="c-item__tag">+{hiddenTagCount}</div>}

          {task.notes && <Icon name="has-notes" className="c-item__has-icon" />}
          {task.subtasks.length > 0 && (
            <div className="c-item__counter">
              {completedSubtasks}/{task.subtasks.length}
            </div>
          )}

          {task.deadline && !completed && (
            <DeadlineInfo
              className="c-item__deadline c-kanban-card__deadline"
              deadline={task.deadline}
            />
          )}
        </div>
      )}
    </div>
  );
}

function KanbanProjectCard({
  project,
  data,
  now,
  alwaysShowCommitted
}: {
  project: Extract<Item, { kind: 'project' }>;
  data: ThingsData;
  now: Date;
  alwaysShowCommitted?: boolean;
}) {
  const completed = isCompleted(project);
  const canceled = isCanceled(project);
  const activeTasksCount = projectActiveTasks(project, data, now).length;

  return (
    <div
      data-item-id={project.id}
      data-testid={`kanban-card-${project.id}`}
      className={clsx(
        'c-kanban-card',
        'c-kanban-card--project',
        completed && 'is-completed',
        canceled && 'is-canceled'
      )}
    >
      <div className="c-kanban-card__row">
        <ProgressPie
          className="c-kanban-card__pie"
          progress={projectProgress(project, data)}
          isDashedBorder={project.when === 'someday'}
        />

        <div
          className={clsx(
            'c-kanban-card__title',
            !project.name && 'c-kanban-card__title--placeholder'
          )}
        >
          {project.name || 'New Project'}
        </div>

        <CommittedBadge item={project} force={alwaysShowCommitted} />
      </div>

      <div className="c-kanban-card__meta">
        <div className="c-kanban-card__todo-count">{activeTasksCount} to-dos</div>

        {project.deadline && !completed && (
          <DeadlineInfo
            className="c-item__deadline c-kanban-card__deadline"
            deadline={project.deadline}
          />
        )}
      </div>
    </div>
  );
}

export default KanbanCard;
