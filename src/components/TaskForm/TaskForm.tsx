import { useEffect, useRef, useState } from 'react';
import type { FocusEvent as ReactFocusEvent, MouseEvent as ReactMouseEvent } from 'react';
import clsx from 'clsx';
import { startOfDay } from 'date-fns';
import { useIsPresent } from 'motion/react';
import {
  flip,
  offset,
  shift,
  useClick,
  useDismiss,
  useFloating,
  useInteractions
} from '@floating-ui/react';
import type { Tag, When } from '../../models/types';
import { effectiveWhen, getProject, projectProgress } from '../../models/selectors';
import { keyAfterLast } from '../../models/order';
import { useThings, useTaskEditor } from '../../state';
import { useLayout } from '../../hooks/useLayout';
import { useOutsideClick } from '../../hooks/useOutsideClick';
import { formatDate } from '../../utils/formatDate';
import { Icon } from '../Icon';
import { TextInput } from '../TextInput';
import { TextArea } from '../TextArea';
import { SubtasksList } from '../SubtasksList';
import { TagsField } from '../TagsField';
import { WhenOptions } from '../WhenOptions';
import { MoveOptions } from '../MoveOptions';
import { DeadlineOptions } from '../DeadlineOptions';
import { DeadlineInfo } from '../DeadlineInfo';
import { ProgressPie } from '../ProgressPie';
import { ResponsivePopover } from '../ResponsivePopover';
import {
  CommittedMark,
  CommitmentNote,
  UncommitPrompt,
  uncommitDisplayName,
  useCommitments
} from '../Commitments';

// Ports `../app/components/task-form.js` + `../app/templates/components/task-form.hbs`.
//
// Edits the shared `useTaskEditor()` draft directly (mirrors the Ember component mutating `@task`,
// which is bound to `taskEditor.task`). `ember-basic-dropdown` popovers become `@floating-ui/react`,
// reusing the `c-dropdown*`/`c-options*` CSS classes; the `js-items-actions` class on each dropdown's
// content is preserved so the outside-click handling below (ported from `mixins/outside-click.js` +
// the component's own `outsideClick` override) keeps ignoring clicks inside an open dropdown, exactly
// like the Ember source. `router.currentRouteName` becomes `useThings().view`.

export interface TaskFormProps {
  placeholder?: string;
  /** `stopEditing=(action "stopEditing")` — owned by the caller (`items-task`), which writes the
   * draft back into the store and clears the editor; this component only requests that it happen. */
  stopEditing(): void;
}

export function TaskForm({ placeholder = 'New To-Do', stopEditing }: TaskFormProps) {
  const { data, view, actions, now } = useThings();
  const taskEditor = useTaskEditor();
  // M5 (UX_IMPROVEMENTS.md): `ItemsTask` keeps this form mounted while it animates out, after the
  // editor's draft has been cleared (or handed to another task). Keep rendering the last draft this
  // form edited so the row can collapse smoothly; the exiting form is `inert` and ignores outside
  // clicks (below), so nothing acts on that stale draft. Outside an `AnimatePresence`, `isPresent` is
  // always `true`.
  const isPresent = useIsPresent();
  const isPresentRef = useRef(isPresent);
  isPresentRef.current = isPresent;
  const lastTaskRef = useRef(taskEditor.task);
  if (isPresent && taskEditor.task) {
    lastTaskRef.current = taskEditor.task;
  }
  const task = isPresent ? taskEditor.task : lastTaskRef.current;
  const { compact } = useLayout();

  const rootRef = useRef<HTMLDivElement | null>(null);

  const [isWhenOpen, setIsWhenOpen] = useState(false);
  const [isMoveOpen, setIsMoveOpen] = useState(false);
  const [isDeadlineOpen, setIsDeadlineOpen] = useState(false);
  // E1: "Commit" on a to-do with no deadline opens the deadline popover first; picking a date commits,
  // dismissing it leaves the to-do uncommitted.
  const [pendingCommit, setPendingCommit] = useState(false);
  const commitments = useCommitments();

  function changeDeadlineOpen(open: boolean) {
    setIsDeadlineOpen(open);
    if (!open) {
      setPendingCommit(false);
    }
  }

  const whenFloating = useFloating({
    open: isWhenOpen,
    onOpenChange: setIsWhenOpen,
    placement: 'bottom-start',
    middleware: [offset(4), flip(), shift()]
  });
  const whenInteractions = useInteractions([
    useClick(whenFloating.context),
    useDismiss(whenFloating.context, { outsidePressEvent: 'mousedown' })
  ]);

  const moveFloating = useFloating({
    open: isMoveOpen,
    onOpenChange: setIsMoveOpen,
    placement: 'bottom-start',
    middleware: [offset(4), flip(), shift()]
  });
  const moveInteractions = useInteractions([
    useClick(moveFloating.context),
    useDismiss(moveFloating.context, { outsidePressEvent: 'mousedown' })
  ]);

  const deadlineFloating = useFloating({
    open: isDeadlineOpen,
    onOpenChange: changeDeadlineOpen,
    placement: 'bottom-start',
    middleware: [offset(4), flip(), shift()]
  });
  const deadlineInteractions = useInteractions([
    useClick(deadlineFloating.context),
    useDismiss(deadlineFloating.context, { outsidePressEvent: 'mousedown' })
  ]);

  // EM15: uncommitting asks whether to keep the deadline. A popover rather than the shared modal: from the
  // matrix this form is itself in that modal, and opening another would replace it.
  const [isUncommitOpen, setIsUncommitOpen] = useState(false);
  const uncommitFloating = useFloating({
    open: isUncommitOpen,
    onOpenChange: setIsUncommitOpen,
    placement: 'bottom-start',
    middleware: [offset(4), flip(), shift()]
  });
  const uncommitInteractions = useInteractions([
    useDismiss(uncommitFloating.context, { outsidePressEvent: 'mousedown' })
  ]);

  const outsideClickRef = useOutsideClick<HTMLDivElement>(event => {
    if (!isPresentRef.current) {
      return;
    }
    const target = event.target as HTMLElement;
    const isItemsActions = Array.from(document.querySelectorAll('.js-items-actions')).some(el =>
      el.contains(target)
    );

    if (!isItemsActions) {
      stopEditing();
    }
  });

  function setRootRef(node: HTMLDivElement | null) {
    rootRef.current = node;
    outsideClickRef.current = node;
  }

  useEffect(() => {
    // `didInsertElement` -> `focusInput`.
    const inputEl = rootRef.current?.querySelector<HTMLInputElement>('.js-input');
    inputEl?.focus();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // MOBILE_SPEC.md §5.3: keep the form on screen as the on-screen keyboard opens, compact only. The
  // `focus` handler covers moving between fields; the `visualViewport` resize covers the keyboard
  // itself opening/closing/resizing under the already-focused field.
  useEffect(() => {
    if (!compact || typeof window === 'undefined' || !window.visualViewport) {
      return;
    }

    function handleViewportResize() {
      const active = document.activeElement;
      if (active instanceof HTMLElement && rootRef.current?.contains(active)) {
        active.scrollIntoView({ block: 'nearest' });
      }
    }

    window.visualViewport.addEventListener('resize', handleViewportResize);
    return () => window.visualViewport?.removeEventListener('resize', handleViewportResize);
  }, [compact]);

  function handleFocus(event: ReactFocusEvent<HTMLDivElement>) {
    if (!compact) {
      return;
    }
    event.target.scrollIntoView({ block: 'nearest' });
  }

  if (!task) {
    return null;
  }

  const completed = task.status === 'completed';
  const canceled = task.status === 'canceled';
  const processed = completed || canceled;
  const project = getProject(data, task.projectId);
  const itemTags = task.tagIds
    .map(tagId => data.tags.find(tag => tag.id === tagId))
    .filter((tag): tag is Tag => Boolean(tag));
  // The draft's stored `when` may be a since-arrived "upcoming" that now effectively reads as "today"
  // (see `effectiveWhen`/`isDue`) — display that, not the stale stored bucket.
  const displayedWhen = effectiveWhen(task, now);

  function toggleCheckbox() {
    const newStatus = processed ? 'new' : 'completed';
    taskEditor.update({
      status: newStatus,
      processedAt: newStatus !== 'new' ? new Date() : task!.processedAt
    });
  }

  function setWhen(when: When, date?: Date) {
    taskEditor.update({
      when,
      upcomingAt: date ?? null,
      isInbox: false,
      ...(view === 'trash' ? { isDeleted: false } : null),
      ...(view === 'logbook' ? { status: 'new' as const } : null)
    });
  }

  function moveToInbox() {
    taskEditor.update({ isInbox: true, when: 'anytime', projectId: null });
  }

  function moveToProject(projectId: string | null) {
    const order = projectId
      ? keyAfterLast(data.tasks.filter(t => t.projectId === projectId))
      : task!.order;

    taskEditor.update({ projectId, isInbox: false, order });
  }

  function addTag(tag: Tag) {
    if (!task!.tagIds.includes(tag.id)) {
      taskEditor.update({ tagIds: [...task!.tagIds, tag.id] });
    }
  }

  function removeTag(tag: Tag) {
    taskEditor.update({ tagIds: task!.tagIds.filter(tagId => tagId !== tag.id) });
  }

  function createTag(name: string): Tag {
    const id = actions.createTag(name);
    return data.tags.find(tag => tag.id === id) ?? { id, name, isArea: false, areaOrder: null };
  }

  function handleWhenReset(event: ReactMouseEvent) {
    event.stopPropagation();
    setWhen('anytime');
  }

  function handleMoveReset(event: ReactMouseEvent) {
    event.stopPropagation();
    moveToProject(null);
  }

  const committed = commitments.isMarkedCommitted(task);

  function commitTask() {
    // Through the draft, like the deadline row: importance is saved with the rest of the editor's
    // changes, in the one update `stopEditing` sends (E5).
    if (task!.deadline) {
      taskEditor.update({ importance: 'committed' });
      return;
    }
    setPendingCommit(true);
    setIsDeadlineOpen(true);
  }

  function handleUncommit(event: ReactMouseEvent) {
    event.stopPropagation();
    if (task!.deadline) {
      setIsUncommitOpen(true);
    } else {
      // Nothing to keep or remove (§2.2's committed-without-a-deadline): just uncommit.
      taskEditor.update({ importance: 'important' });
    }
  }

  function uncommitTask(removeDeadline: boolean) {
    setIsUncommitOpen(false);
    // Through the draft, like the deadline row: importance and (if chosen) the deadline change together
    // and are saved with the rest of the editor's changes, in one update.
    taskEditor.update(
      removeDeadline ? { importance: 'important', deadline: null } : { importance: 'important' }
    );
  }

  function handleDeadlineReset(event: ReactMouseEvent) {
    event.stopPropagation();
    taskEditor.update({ deadline: null });
  }

  return (
    <div ref={setRootRef} onFocus={handleFocus}>
      <div className="c-item__line c-item__line--form">
        <div
          className={clsx('c-checkbox js-checkbox', processed && 'is-checked')}
          onClick={toggleCheckbox}
        >
          {completed && <Icon name="checkbox-mark" className="c-checkbox__icon" />}
          {canceled && <Icon name="cancel" className="c-checkbox__icon c-checkbox__icon--cancel" />}
        </div>

        <TextInput
          className="c-item__input js-input"
          placeholder={placeholder}
          value={task.name}
          update={name => taskEditor.update({ name })}
          enter={() => stopEditing()}
          escapePress={() => stopEditing()}
          data-test-task-name-input="true"
        />
      </div>

      <div className="c-item-form">
        <div className="c-item-form__section c-item-form__section--notes">
          <label className="c-item-form__notes-label" htmlFor="notes">
            <Icon name="note" />
          </label>

          <TextArea
            className="c-item-form__notes"
            id="notes"
            maxRows={10}
            placeholder="Notes"
            value={task.notes}
            update={notes => taskEditor.update({ notes })}
            escapePress={() => stopEditing()}
          />
        </div>

        <div className="c-item-form__section c-item-form__section--box">
          <SubtasksList
            items={task.subtasks}
            reorderItems={subtasks => taskEditor.update({ subtasks })}
          />
        </div>

        <div className="c-item-form__section">
          <TagsField
            itemTags={itemTags}
            addTag={addTag}
            removeTag={removeTag}
            createTag={createTag}
          />
        </div>

        <div className="c-item-form__section c-item-form__section--box">
          <div className="c-dropdown">
            <div
              className="c-item-form__value"
              ref={whenFloating.refs.setReference}
              {...whenInteractions.getReferenceProps()}
            >
              {task.when && !task.isInbox ? (
                <div className="c-item-form__value-box">
                  <Icon
                    name={displayedWhen}
                    className={`c-icon c-icon--16 c-icon--${displayedWhen}`}
                  />

                  <div className="c-item-form__value-text u-capitalize">
                    {displayedWhen === 'upcoming' && task.upcomingAt
                      ? formatDate(task.upcomingAt)
                      : displayedWhen}
                  </div>

                  {task.when !== 'anytime' && (
                    <div className="c-item-form__value-reset" onClick={handleWhenReset}>
                      <Icon name="no" />
                    </div>
                  )}
                </div>
              ) : (
                <div className="c-item-form__placeholder">Set when</div>
              )}
            </div>

            <ResponsivePopover
              open={isWhenOpen}
              onOpenChange={setIsWhenOpen}
              anchor={{
                refs: whenFloating.refs,
                floatingStyles: whenFloating.floatingStyles,
                getFloatingProps: whenInteractions.getFloatingProps
              }}
              title="When"
              className="c-dropdown__content js-items-actions"
            >
              <div className="c-dropdown__content-inner">
                <WhenOptions
                  selectedDate={task.upcomingAt}
                  now={now}
                  setWhen={(when, date) => {
                    setWhen(when, date);
                    setIsWhenOpen(false);
                  }}
                />
              </div>
            </ResponsivePopover>
          </div>
        </div>

        <div className="c-item-form__section c-item-form__section--box">
          <div className="c-dropdown">
            <div
              className="c-item-form__value"
              ref={moveFloating.refs.setReference}
              {...moveInteractions.getReferenceProps()}
            >
              {project ? (
                <div className="c-item-form__value-box">
                  <ProgressPie
                    className="c-icon c-icon--16 c-icon--project"
                    progress={projectProgress(project, data)}
                  />

                  <div className="c-item-form__value-text">{project.name || 'New project'}</div>

                  <div className="c-item-form__value-reset" onClick={handleMoveReset}>
                    <Icon name="no" />
                  </div>
                </div>
              ) : task.isInbox ? (
                <div className="c-item-form__value-box">
                  <Icon name="inbox" className="c-icon c-icon--16 c-icon--inbox" />

                  <div className="c-item-form__value-text u-capitalize">Inbox</div>
                </div>
              ) : (
                <div className="c-item-form__placeholder">No project</div>
              )}
            </div>

            <ResponsivePopover
              open={isMoveOpen}
              onOpenChange={setIsMoveOpen}
              anchor={{
                refs: moveFloating.refs,
                floatingStyles: moveFloating.floatingStyles,
                getFloatingProps: moveInteractions.getFloatingProps
              }}
              title="Move"
              className="c-dropdown__content js-items-actions"
            >
              <div className="c-dropdown__content-inner">
                <MoveOptions
                  moveToInbox={() => {
                    moveToInbox();
                    setIsMoveOpen(false);
                  }}
                  moveToProject={projectId => {
                    moveToProject(projectId);
                    setIsMoveOpen(false);
                  }}
                />
              </div>
            </ResponsivePopover>
          </div>
        </div>

        <div className="c-item-form__section c-item-form__section--box">
          <div className="c-dropdown">
            <div
              className="c-item-form__value"
              ref={deadlineFloating.refs.setReference}
              {...deadlineInteractions.getReferenceProps()}
            >
              {task.deadline ? (
                <div className="c-item-form__value-box">
                  <Icon name="flag" className="c-icon c-icon--16 c-icon--flag" />

                  <div className="c-item-form__value-text">{formatDate(task.deadline)}</div>

                  <DeadlineInfo className="c-item-form__deadline" deadline={task.deadline} />

                  {!committed && (
                    <div className="c-item-form__value-reset" onClick={handleDeadlineReset}>
                      <Icon name="no" />
                    </div>
                  )}
                </div>
              ) : (
                <div className="c-item-form__placeholder">Add deadline</div>
              )}
            </div>

            <ResponsivePopover
              open={isDeadlineOpen}
              onOpenChange={changeDeadlineOpen}
              anchor={{
                refs: deadlineFloating.refs,
                floatingStyles: deadlineFloating.floatingStyles,
                getFloatingProps: deadlineInteractions.getFloatingProps
              }}
              title="Deadline"
              className="c-dropdown__content js-items-actions"
            >
              <div className="c-dropdown__content-inner">
                <DeadlineOptions
                  value={task.deadline}
                  minDate={pendingCommit || committed ? startOfDay(now) : undefined}
                  canRemove={!pendingCommit && !committed}
                  setDeadline={date => {
                    taskEditor.update(
                      pendingCommit && date
                        ? { deadline: date, importance: 'committed' }
                        : { deadline: date }
                    );
                    changeDeadlineOpen(false);
                  }}
                />
              </div>
            </ResponsivePopover>
          </div>
        </div>

        {commitments.enabled && !processed && (
          <div className="c-item-form__section c-item-form__section--box">
            {committed ? (
              <div
                className="c-item-form__value"
                ref={uncommitFloating.refs.setReference}
                {...uncommitInteractions.getReferenceProps()}
              >
                <div className="c-item-form__value-box">
                  <span className="c-committed-badge">
                    <CommittedMark size={16} />
                  </span>

                  <div className="c-item-form__value-text">Committed</div>

                  <div
                    className="c-item-form__value-reset"
                    role="button"
                    aria-label="Uncommit"
                    title="Uncommit"
                    onClick={handleUncommit}
                  >
                    <Icon name="no" />
                  </div>
                </div>
              </div>
            ) : (
              <div className="c-item-form__value" role="button" onClick={commitTask}>
                <div className="c-item-form__placeholder">Commit</div>
              </div>
            )}

            <ResponsivePopover
              open={isUncommitOpen}
              onOpenChange={setIsUncommitOpen}
              anchor={{
                refs: uncommitFloating.refs,
                floatingStyles: uncommitFloating.floatingStyles,
                getFloatingProps: uncommitInteractions.getFloatingProps
              }}
              title="Uncommit"
              className="c-dropdown__content js-items-actions"
            >
              <div className="c-dropdown__content-inner">
                <UncommitPrompt
                  names={[uncommitDisplayName({ name: task.name, kind: 'task' })]}
                  onUncommit={uncommitTask}
                  onCancel={() => setIsUncommitOpen(false)}
                />
              </div>
            </ResponsivePopover>

            <CommitmentNote item={task} />
          </div>
        )}
      </div>

      {/* MOBILE_SPEC.md §5.3: "Done" button in the form footer, shown only on `(hover: none)` — a
          mouse/trackpad user already has other ways to leave the form (click outside, Enter). Calls the
          same `stopEditing` path as those. */}
      <div className="c-item-form__footer">
        <button
          type="button"
          className="c-item-form__done"
          onClick={() => stopEditing()}
          data-test-task-form-done="true"
        >
          Done
        </button>
      </div>
    </div>
  );
}

export default TaskForm;
