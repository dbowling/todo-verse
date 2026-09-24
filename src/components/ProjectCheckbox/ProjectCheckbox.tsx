import { useState } from 'react';
import clsx from 'clsx';
import {
  FloatingPortal,
  offset,
  flip,
  shift,
  useClick,
  useDismiss,
  useFloating,
  useInteractions
} from '@floating-ui/react';
import { Icon } from '../Icon';
import { ProgressPie } from '../ProgressPie';
import {
  isCanceled,
  isCompleted,
  isProcessed,
  isSomeday,
  projectActiveTasks,
  projectProgress
} from '../../models/selectors';
import { useThings } from '../../state';
import type { Project, Status } from '../../models/types';

// Ported from `../app/templates/components/project-checkbox.hbs` (template-only component).
// `attach-popover` (ember-attacher) is replaced by `@floating-ui/react`, reusing the `c-popover*`
// CSS classes.

export interface ProjectCheckboxProps {
  project: Project;
  isBig?: boolean;
  /** `{{action @markProjectAsNew}}` */
  markProjectAsNew: () => void;
  /** `{{action @markProjectAsCompleted "completed"|"canceled"}}` — no status marks the project completed. */
  markProjectAsCompleted: (status?: Status) => void;
}

export function ProjectCheckbox({
  project,
  isBig,
  markProjectAsNew,
  markProjectAsCompleted
}: ProjectCheckboxProps) {
  const { data } = useThings();
  const [isOpen, setIsOpen] = useState(false);

  const { refs, floatingStyles, context } = useFloating({
    open: isOpen,
    onOpenChange: setIsOpen,
    placement: 'bottom',
    middleware: [offset(8), flip(), shift()]
  });

  const click = useClick(context);
  const dismiss = useDismiss(context, { outsidePressEvent: 'mousedown' });
  const { getReferenceProps, getFloatingProps } = useInteractions([click, dismiss]);

  if (isProcessed(project)) {
    return (
      <div
        className={clsx(
          'c-checkbox c-checkbox--project is-checked js-checkbox',
          isBig && 'c-checkbox--big'
        )}
        title="Mark project as uncompleted"
        onClick={markProjectAsNew}
      >
        {isCompleted(project) && <Icon name="checkbox-mark" className="c-checkbox__icon" />}
        {isCanceled(project) && (
          <Icon name="cancel" className="c-checkbox__icon c-checkbox__icon--cancel" />
        )}
      </div>
    );
  }

  const someday = isSomeday(project) && !isCompleted(project);
  const activeTasksCount = projectActiveTasks(project, data).length;
  const hasActiveTasks = activeTasksCount > 0;

  function handleReferenceClick() {
    if (!hasActiveTasks) {
      markProjectAsCompleted();
    }
  }

  return (
    <div
      ref={refs.setReference}
      className={clsx(
        'c-checkbox c-checkbox--pie js-checkbox',
        isBig && 'c-checkbox--big',
        someday && 'c-checkbox--someday'
      )}
      title="Mark as completed"
      {...getReferenceProps({ onClick: handleReferenceClick })}
    >
      <ProgressPie progress={projectProgress(project, data)} isDashedBorder={someday} />

      {isOpen && hasActiveTasks && (
        <FloatingPortal>
          <div
            ref={refs.setFloating}
            style={floatingStyles}
            className="c-popover"
            {...getFloatingProps()}
          >
            <div className="c-popover__inner">
              <div className="c-popover__title">
                This project contains {activeTasksCount} incomplete to-do
                {activeTasksCount === 1 ? '' : 's'}.
                <br />
                What would you like to do with {activeTasksCount === 1 ? 'it' : 'them'}?
              </div>

              <div
                className="c-popover__option"
                onClick={() => markProjectAsCompleted('completed')}
              >
                Mark as Completed
              </div>

              <div className="c-popover__option" onClick={() => markProjectAsCompleted('canceled')}>
                Mark as Cancelled
              </div>
            </div>
          </div>
        </FloatingPortal>
      )}
    </div>
  );
}

export default ProjectCheckbox;
