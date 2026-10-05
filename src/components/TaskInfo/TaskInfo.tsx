import clsx from 'clsx';
import { AreaGlyph } from '../AreaGlyph';
import { Icon } from '../Icon';
import { DeadlineInfo } from '../DeadlineInfo';
import { SyncIssueIndicator } from '../SyncIssueIndicator';
import { CommittedBadge } from '../Commitments';
import { useThings } from '../../state';
import { useFocus } from '../../focus';
import {
  getProject,
  isCanceled,
  isCompleted,
  isProcessed,
  isTaskShownInLogbook,
  isTaskShownInProjectUpcoming,
  isTaskShownInUpcoming,
  isToday
} from '../../models/selectors';
import { formatDate } from '../../utils/formatDate';
import type { Tag, Task } from '../../models/types';

// Ported from `../app/templates/components/task-info.hbs` (template-only component).

export interface TaskInfoProps {
  task: Task;
  placeholder?: string;
  isProjectShown?: boolean;
  /** `{{action @toggleCheckbox}}` */
  toggleCheckbox: () => void;
  /**
   * Overrides the checkbox's checked appearance while `ItemsTask` is lingering on a just-clicked
   * completion (UX_IMPROVEMENTS.md M9): the task's real status hasn't changed yet, but the checkbox
   * must already look checked.
   */
  checked?: boolean;
}

export function TaskInfo({
  task,
  placeholder,
  isProjectShown,
  toggleCheckbox,
  checked
}: TaskInfoProps) {
  const { data, now } = useThings();
  const project = getProject(data, task.projectId);
  // AF6: while focused, the focused area's own chip is hidden.
  const { focus } = useFocus();
  const tags = task.tagIds
    .map(tagId => data.tags.find(tag => tag.id === tagId))
    .filter((tag): tag is Tag => Boolean(tag) && tag?.id !== focus);

  const processed = isProcessed(task);
  const isChecked = checked ?? processed;

  return (
    <div className="c-item__line">
      <div
        className={clsx('c-checkbox js-checkbox', isChecked && 'is-checked')}
        onClick={toggleCheckbox}
      >
        {(checked ?? isCompleted(task)) && (
          <Icon name="checkbox-mark" className="c-checkbox__icon" />
        )}
        {checked === undefined && isCanceled(task) && (
          <Icon name="cancel" className="c-checkbox__icon c-checkbox__icon--cancel" />
        )}
      </div>

      {isToday(task, now) && !processed && <Icon name="today" className="c-item__star" />}

      {isTaskShownInLogbook(task, data) && task.processedAt && (
        <div className="c-item__completed-at">{formatDate(task.processedAt)}</div>
      )}

      {(isTaskShownInUpcoming(task, data, now) || isTaskShownInProjectUpcoming(task, now)) &&
        task.upcomingAt && <div className="c-item__upcoming-at">{formatDate(task.upcomingAt)}</div>}

      {project && isProjectShown && (
        <div className="c-item__project">{project.name || 'New project'}</div>
      )}

      <div
        className={clsx('c-item__name', !task.name && 'c-item__name--placeholder')}
        data-test-task-name
      >
        {task.name || placeholder}
      </div>

      <CommittedBadge item={task} />

      {task.notes && <Icon name="has-notes" className="c-item__has-icon" />}
      {task.subtasks.length > 0 && <Icon name="has-subtasks" className="c-item__has-icon" />}

      {tags.map(tag => (
        <div key={tag.id} className="c-item__tag">
          <AreaGlyph tag={tag} />
          {tag.name}
        </div>
      ))}

      {task.deadline && !isCompleted(task) && (
        <DeadlineInfo className="c-item__deadline" deadline={task.deadline} />
      )}

      <SyncIssueIndicator collection="tasks" id={task.id} />
    </div>
  );
}

export default TaskInfo;
