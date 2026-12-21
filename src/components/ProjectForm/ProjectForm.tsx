import {
  useEffect,
  useRef,
  useState,
  type FocusEvent as ReactFocusEvent,
  type RefObject
} from 'react';
import {
  FloatingPortal,
  flip,
  offset,
  shift,
  useClick,
  useDismiss,
  useFloating,
  useInteractions
} from '@floating-ui/react';
import { AnimatePresence } from 'motion/react';
import { startOfDay } from 'date-fns';
import type { Project, Status, Tag, When } from '../../models/types';
import { effectiveWhen, isAnytime, isProcessed, projectActiveTasks } from '../../models/selectors';
import { useThings } from '../../state';
import { useLayout } from '../../hooks/useLayout';
import { formatDate } from '../../utils/formatDate';
import { Icon } from '../Icon';
import { TextInput } from '../TextInput';
import { TextArea } from '../TextArea';
import { TagsField } from '../TagsField';
import { WhenOptions } from '../WhenOptions';
import { DeadlineOptions } from '../DeadlineOptions';
import { DeadlineInfo } from '../DeadlineInfo';
import { ProjectCheckbox } from '../ProjectCheckbox';
import { ResponsivePopover } from '../ResponsivePopover';
import { Sheet } from '../Sheet';
import { SyncIssueIndicator } from '../SyncIssueIndicator';
import {
  CommittedBadge,
  CommitmentNote,
  uncommitDisplayName,
  useAskUncommit,
  useCommitments
} from '../Commitments';

// Ports `../app/components/project-form.js` + `../app/templates/components/project-form.hbs`.
//
// `ember-basic-dropdown`/`ember-attacher` become `@floating-ui/react`; `ember-animated`'s fade
// transitions on the when/deadline rows are dropped per the conversion spec (plain CSS only, the rows
// just mount/unmount). Callback props are named exactly as the `.hbs` call site
// (`../app/templates/components/app-main.hbs`) wires them.

export interface ProjectFormProps {
  project: Project;
  /** `setProjectName=(route-action "setItemName" @project)` */
  setProjectName(name: string): void;
  /** `setProjectNotes=(route-action "setItemNotes" @project)` */
  setProjectNotes(notes: string): void;
  /** `markProjectAsCompleted=(route-action "markItemsAs" @project "completed")` */
  markProjectAsCompleted(status?: Status): void;
  /** `markProjectAsNew=(route-action "markItemsAs" @project "new")` */
  markProjectAsNew(): void;
  /** `deleteProject=(pipe (route-action "deleteItems" @project) (route-action "replaceRoute" "today"))` */
  deleteProject(): void;
  /** `undeleteProject=(route-action "undeleteItems" @project)` */
  undeleteProject(): void;
  /** `setProjectWhen=(route-action "setItemsWhen" @project)` */
  setProjectWhen(when: When, date?: Date): void;
  /** `setProjectDeadline=(route-action "setItemsDeadline" @project)` */
  setProjectDeadline(date: Date | null): void;
  /** `addTag=(route-action "addItemTag" @project)` */
  addItemTag(tagId: string): void;
  /** `removeTag=(route-action "removeItemTag" @project)` */
  removeItemTag(tagId: string): void;
}

export function ProjectForm({
  project,
  setProjectName,
  setProjectNotes,
  markProjectAsCompleted,
  markProjectAsNew,
  deleteProject,
  undeleteProject,
  setProjectWhen,
  setProjectDeadline,
  addItemTag,
  removeItemTag
}: ProjectFormProps) {
  const { data, actions, now } = useThings();
  const { compact } = useLayout();

  const [nameFieldValue, setNameFieldValue] = useState(project.name);
  const [notesFieldValue, setNotesFieldValue] = useState(project.notes);
  const nameFieldRef = useRef<HTMLInputElement | null>(null);
  const notesFieldRef = useRef<HTMLTextAreaElement | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    // `didReceiveAttrs`.
    setNameFieldValue(project.name);
    setNotesFieldValue(project.notes);

    if (!project.name) {
      nameFieldRef.current?.focus();
    }
  }, [project]);

  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const [isWhenSubmenuOpen, setIsWhenSubmenuOpen] = useState(false);
  const [isDeadlineSubmenuOpen, setIsDeadlineSubmenuOpen] = useState(false);
  const [isCompletePopoverOpen, setIsCompletePopoverOpen] = useState(false);
  // E1: "Commit" on a project with no deadline opens the deadline menu first; picking a date commits, and
  // closing the menu (or going back) leaves the project uncommitted.
  const [pendingCommit, setPendingCommit] = useState(false);
  const commitments = useCommitments();
  const askUncommit = useAskUncommit();
  const committed = commitments.isMarkedCommitted(project);

  function resetDropdown() {
    setPendingCommit(false);
    setIsWhenSubmenuOpen(false);
    setIsDeadlineSubmenuOpen(false);
    setIsCompletePopoverOpen(false);
  }

  const moreFloating = useFloating({
    open: isMoreOpen,
    onOpenChange: open => {
      setIsMoreOpen(open);
      if (!open) {
        resetDropdown();
      }
    },
    placement: 'bottom',
    middleware: [offset(4), flip(), shift()]
  });
  const moreInteractions = useInteractions([
    useClick(moreFloating.context),
    useDismiss(moreFloating.context, { outsidePressEvent: 'mousedown' })
  ]);

  const completePopoverFloating = useFloating({
    open: isCompletePopoverOpen,
    onOpenChange: setIsCompletePopoverOpen,
    placement: 'right',
    middleware: [offset(8), flip(), shift()]
  });
  const completePopoverInteractions = useInteractions([
    useClick(completePopoverFloating.context),
    useDismiss(completePopoverFloating.context, { outsidePressEvent: 'mousedown' })
  ]);

  const [isWhenRowOpen, setIsWhenRowOpen] = useState(false);
  const whenRowFloating = useFloating({
    open: isWhenRowOpen,
    onOpenChange: setIsWhenRowOpen,
    placement: 'bottom-start',
    middleware: [offset(4), flip(), shift()]
  });
  const whenRowInteractions = useInteractions([
    useClick(whenRowFloating.context),
    useDismiss(whenRowFloating.context, { outsidePressEvent: 'mousedown' })
  ]);

  const [isDeadlineRowOpen, setIsDeadlineRowOpen] = useState(false);
  const deadlineRowFloating = useFloating({
    open: isDeadlineRowOpen,
    onOpenChange: setIsDeadlineRowOpen,
    placement: 'bottom-start',
    middleware: [offset(4), flip(), shift()]
  });
  const deadlineRowInteractions = useInteractions([
    useClick(deadlineRowFloating.context),
    useDismiss(deadlineRowFloating.context, { outsidePressEvent: 'mousedown' })
  ]);

  const processed = isProcessed(project);
  const hasActiveTasks = projectActiveTasks(project, data, now).length > 0;
  const activeTasksCount = projectActiveTasks(project, data, now).length;
  const itemTags = project.tagIds
    .map(tagId => data.tags.find(tag => tag.id === tagId))
    .filter((tag): tag is Tag => Boolean(tag));
  // A since-arrived "upcoming" project reads as "today" (see `effectiveWhen`/`isDue`) without the
  // stored record ever being rewritten.
  const displayedWhen = effectiveWhen(project, now);

  function blurField(fieldRef: RefObject<HTMLElement | null>) {
    if (fieldRef.current && fieldRef.current === document.activeElement) {
      fieldRef.current.blur();
    }
  }

  // MOBILE_SPEC.md §5.3: keep the form on screen as the on-screen keyboard opens, compact only — same
  // approach as `TaskForm.tsx`.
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

  // MOBILE_SPEC.md §5.3: the footer "Done" button — there's no `stopEditing` concept for a project (its
  // form is always inline, not modal like a task's), so "done" just blurs whichever field is focused,
  // which commits its pending `onBlur` handler (`setProjectName`/`setProjectNotes`) and dismisses the
  // on-screen keyboard.
  function handleDone() {
    const active = document.activeElement;
    if (active instanceof HTMLElement && rootRef.current?.contains(active)) {
      active.blur();
    }
  }

  function handleMarkAsCompletedClick() {
    if (!hasActiveTasks) {
      setIsMoreOpen(false);
      resetDropdown();
      markProjectAsCompleted();
    }
  }

  function handleCommitClick() {
    if (committed) {
      setIsMoreOpen(false);
      resetDropdown();
      // EM15: ask whether to keep the deadline.
      askUncommit(
        [uncommitDisplayName(project)],
        removeDeadline => {
          // One store action: importance and (if chosen) the deadline change in the same update.
          commitments.uncommit([project.id], { removeDeadline });
        },
        { anyDeadline: project.deadline !== null }
      );
    } else if (project.deadline) {
      setIsMoreOpen(false);
      resetDropdown();
      commitments.commit([project.id]);
    } else {
      setPendingCommit(true);
      setIsDeadlineSubmenuOpen(true);
    }
  }

  function addTag(tag: Tag) {
    addItemTag(tag.id);
  }

  function removeTag(tag: Tag) {
    removeItemTag(tag.id);
  }

  function createTag(name: string): Tag {
    const id = actions.createTag(name);
    return data.tags.find(tag => tag.id === id) ?? { id, name, isArea: false, areaOrder: null };
  }

  return (
    <div className="c-item-form" ref={rootRef} onFocus={handleFocus}>
      <div className="c-item-form__section c-item-form__section--project">
        <ProjectCheckbox
          isBig
          project={project}
          markProjectAsNew={markProjectAsNew}
          markProjectAsCompleted={markProjectAsCompleted}
        />

        <TextInput
          className="c-item-form__project-input js-name-field"
          placeholder="New project"
          value={nameFieldValue}
          update={setNameFieldValue}
          onFocus={event => {
            nameFieldRef.current = event.currentTarget;
          }}
          onBlur={() => setProjectName(nameFieldValue)}
          enter={() => blurField(nameFieldRef)}
          escapePress={() => blurField(nameFieldRef)}
        />

        <CommittedBadge item={project} />

        <SyncIssueIndicator collection="projects" id={project.id} />

        <div className="c-dropdown">
          <div
            className="c-dropdown__trigger c-item-form__dropdown-trigger"
            ref={moreFloating.refs.setReference}
            {...moreInteractions.getReferenceProps()}
          >
            <Icon
              name="more"
              className="c-dropdown__trigger-icon c-item-form__dropdown-trigger-icon"
            />
          </div>

          <AnimatePresence>
            {isMoreOpen &&
              (() => {
                // MOBILE_SPEC.md §5.7: on compact this menu becomes a `Sheet`, and its nested When/Deadline
                // menus replace the sheet content (with a back button in the header) instead of stacking a
                // second sheet — so the three-way body below is shared between both presentations, and only
                // the chrome around it (a plain dropdown vs. a `Sheet` whose title/close button track which
                // level is showing) differs.
                const menuBody = isDeadlineSubmenuOpen ? (
                  <DeadlineOptions
                    value={project.deadline}
                    minDate={pendingCommit || committed ? startOfDay(now) : undefined}
                    canRemove={!pendingCommit && !committed}
                    setDeadline={date => {
                      if (pendingCommit && date) {
                        // Fills the missing deadline and commits in one update.
                        commitments.commit([project.id], date);
                      } else {
                        setProjectDeadline(date);
                      }
                      setIsMoreOpen(false);
                      resetDropdown();
                    }}
                  />
                ) : isWhenSubmenuOpen ? (
                  <WhenOptions
                    selectedDate={project.upcomingAt}
                    now={now}
                    setWhen={(when, date) => {
                      setProjectWhen(when, date);
                      setIsMoreOpen(false);
                      resetDropdown();
                    }}
                  />
                ) : (
                  <div className="c-dropdown__section">
                    {processed ? (
                      <div
                        className="c-dropdown__item"
                        onClick={() => {
                          setIsMoreOpen(false);
                          markProjectAsNew();
                        }}
                      >
                        <Icon name="uncompleted-project" className="c-dropdown__item-icon" />
                        <div className="c-dropdown__item-text">Mark as uncompleted</div>
                      </div>
                    ) : (
                      <div
                        className="c-dropdown__item"
                        ref={completePopoverFloating.refs.setReference}
                        {...(hasActiveTasks ? completePopoverInteractions.getReferenceProps() : {})}
                        onClick={handleMarkAsCompletedClick}
                      >
                        <Icon name="completed-project" className="c-dropdown__item-icon" />
                        <div className="c-dropdown__item-text">Mark as completed</div>

                        <ResponsivePopover
                          open={isCompletePopoverOpen && hasActiveTasks}
                          onOpenChange={setIsCompletePopoverOpen}
                          anchor={{
                            refs: completePopoverFloating.refs,
                            floatingStyles: completePopoverFloating.floatingStyles,
                            getFloatingProps: completePopoverInteractions.getFloatingProps
                          }}
                        >
                          <div className="c-popover__inner">
                            <div className="c-popover__title">
                              This project contains {activeTasksCount} incomplete to-do
                              {activeTasksCount === 1 ? '' : 's'}.
                              <br />
                              What would you like to do with{' '}
                              {activeTasksCount === 1 ? 'it' : 'them'}?
                            </div>

                            <div
                              className="c-popover__option"
                              onClick={() => {
                                setIsMoreOpen(false);
                                resetDropdown();
                                markProjectAsCompleted('completed');
                              }}
                            >
                              Mark as Completed
                            </div>

                            <div
                              className="c-popover__option"
                              onClick={() => {
                                setIsMoreOpen(false);
                                resetDropdown();
                                markProjectAsCompleted('canceled');
                              }}
                            >
                              Mark as Cancelled
                            </div>
                          </div>
                        </ResponsivePopover>
                      </div>
                    )}

                    <div
                      className="c-dropdown__item c-actions-bar__dropdown-item"
                      onClick={() => setIsWhenSubmenuOpen(open => !open)}
                    >
                      <Icon name="upcoming" className="c-dropdown__item-icon" />
                      <div className="c-dropdown__item-text">When</div>
                    </div>

                    <div
                      className="c-dropdown__item c-actions-bar__dropdown-item"
                      onClick={() => setIsDeadlineSubmenuOpen(open => !open)}
                    >
                      <Icon name="flag" className="c-dropdown__item-icon" />
                      <div className="c-dropdown__item-text">Add deadline</div>
                    </div>

                    {commitments.enabled && !processed && (
                      <div className="c-dropdown__item" onClick={handleCommitClick}>
                        <Icon name="flag" className="c-dropdown__item-icon" />
                        <div className="c-dropdown__item-text">
                          {committed ? 'Uncommit' : 'Commit'}
                        </div>
                      </div>
                    )}

                    {project.isDeleted ? (
                      <div
                        className="c-dropdown__item"
                        onClick={() => {
                          setIsMoreOpen(false);
                          undeleteProject();
                        }}
                      >
                        <Icon name="redo" className="c-dropdown__item-icon" />
                        <div className="c-dropdown__item-text">Recover deleted project</div>
                      </div>
                    ) : (
                      <div
                        className="c-dropdown__item"
                        onClick={() => {
                          setIsMoreOpen(false);
                          deleteProject();
                        }}
                      >
                        <Icon name="delete" className="c-dropdown__item-icon" />
                        <div className="c-dropdown__item-text">Delete project</div>
                      </div>
                    )}
                  </div>
                );

                const isSubmenu = isDeadlineSubmenuOpen || isWhenSubmenuOpen;

                if (compact) {
                  return (
                    <Sheet
                      title={
                        isDeadlineSubmenuOpen ? 'Deadline' : isWhenSubmenuOpen ? 'When' : 'More'
                      }
                      closeTitle={isSubmenu ? 'Back' : 'Done'}
                      close={() => {
                        if (isSubmenu) {
                          resetDropdown();
                        } else {
                          setIsMoreOpen(false);
                          resetDropdown();
                        }
                      }}
                      innerRef={moreFloating.refs.setFloating}
                    >
                      <div className="c-dropdown__content-inner">{menuBody}</div>
                    </Sheet>
                  );
                }

                return (
                  <FloatingPortal>
                    <div
                      ref={moreFloating.refs.setFloating}
                      style={moreFloating.floatingStyles}
                      className="c-dropdown__content"
                      {...moreInteractions.getFloatingProps()}
                    >
                      <div className="c-dropdown__content-inner">{menuBody}</div>
                    </div>
                  </FloatingPortal>
                );
              })()}
          </AnimatePresence>
        </div>
      </div>

      <CommitmentNote item={project} />

      {!isAnytime(project) && (
        <div className="c-item-form__section c-item-form__section--box">
          <div className="c-dropdown">
            <div
              className="c-item-form__value"
              ref={whenRowFloating.refs.setReference}
              {...whenRowInteractions.getReferenceProps()}
            >
              <div className="c-item-form__value-box">
                <Icon
                  name={displayedWhen}
                  className={`c-icon c-icon--16 c-icon--${displayedWhen}`}
                />

                <div className="c-item-form__value-text u-capitalize">
                  {displayedWhen === 'upcoming' && project.upcomingAt
                    ? formatDate(project.upcomingAt)
                    : displayedWhen}
                </div>

                <div
                  className="c-item-form__value-reset"
                  onClick={event => {
                    event.stopPropagation();
                    setProjectWhen('anytime');
                  }}
                >
                  <Icon name="no" />
                </div>
              </div>
            </div>

            <ResponsivePopover
              open={isWhenRowOpen}
              onOpenChange={setIsWhenRowOpen}
              anchor={{
                refs: whenRowFloating.refs,
                floatingStyles: whenRowFloating.floatingStyles,
                getFloatingProps: whenRowInteractions.getFloatingProps
              }}
              title="When"
              className="c-dropdown__content js-items-actions"
            >
              <div className="c-dropdown__content-inner">
                <WhenOptions
                  selectedDate={project.upcomingAt}
                  now={now}
                  setWhen={(when, date) => {
                    setProjectWhen(when, date);
                    setIsWhenRowOpen(false);
                  }}
                />
              </div>
            </ResponsivePopover>
          </div>
        </div>
      )}

      {project.deadline && (
        <div className="c-item-form__section c-item-form__section--box">
          <div className="c-dropdown">
            <div
              className="c-item-form__value"
              ref={deadlineRowFloating.refs.setReference}
              {...deadlineRowInteractions.getReferenceProps()}
            >
              <div className="c-item-form__value-box">
                <Icon name="flag" className="c-icon c-icon--16 c-icon--flag" />

                <div className="c-item-form__value-text">{formatDate(project.deadline)}</div>

                <DeadlineInfo className="c-item-form__deadline" deadline={project.deadline} />

                {!committed && (
                  <div
                    className="c-item-form__value-reset"
                    onClick={event => {
                      event.stopPropagation();
                      setProjectDeadline(null);
                    }}
                  >
                    <Icon name="no" />
                  </div>
                )}
              </div>
            </div>

            <ResponsivePopover
              open={isDeadlineRowOpen}
              onOpenChange={setIsDeadlineRowOpen}
              anchor={{
                refs: deadlineRowFloating.refs,
                floatingStyles: deadlineRowFloating.floatingStyles,
                getFloatingProps: deadlineRowInteractions.getFloatingProps
              }}
              title="Deadline"
              className="c-dropdown__content js-items-actions"
            >
              <div className="c-dropdown__content-inner">
                <DeadlineOptions
                  value={project.deadline}
                  minDate={committed ? startOfDay(now) : undefined}
                  canRemove={!committed}
                  setDeadline={date => {
                    setProjectDeadline(date);
                    setIsDeadlineRowOpen(false);
                  }}
                />
              </div>
            </ResponsivePopover>
          </div>
        </div>
      )}

      <div className="c-item-form__section">
        <TagsField
          itemTags={itemTags}
          addTag={addTag}
          removeTag={removeTag}
          createTag={createTag}
        />
      </div>

      <div className="c-item-form__section c-item-form__section--notes">
        <label className="c-item-form__notes-label" htmlFor="project-notes">
          <Icon name="note" />
        </label>

        <TextArea
          className="c-item-form__notes js-notes-field"
          id="project-notes"
          value={notesFieldValue}
          placeholder="Notes"
          maxRows={10}
          update={setNotesFieldValue}
          onFocus={event => {
            notesFieldRef.current = event.currentTarget;
          }}
          onBlur={() => setProjectNotes(notesFieldValue)}
          escapePress={() => blurField(notesFieldRef)}
        />
      </div>

      {/* MOBILE_SPEC.md §5.3: "Done" footer button, shown only on `(hover: none)` — see `handleDone`. */}
      <div className="c-item-form__footer">
        <button
          type="button"
          className="c-item-form__done"
          onClick={handleDone}
          data-test-project-form-done="true"
        >
          Done
        </button>
      </div>
    </div>
  );
}

export default ProjectForm;
