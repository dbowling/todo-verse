import { useEffect, useRef, useState, type ReactNode } from 'react';
import clsx from 'clsx';
import { AnimatePresence, m } from 'motion/react';
import {
  FloatingPortal,
  offset,
  flip,
  shift,
  useDismiss,
  useFloating,
  useFocus,
  useHover,
  useInteractions,
  useTransitionStyles
} from '@floating-ui/react';
import type { Status, Task, When } from '../../models/types';
import { useItemSelector, useModal, useTaskEditor, useThings } from '../../state';
import { useKeyboard } from '../../hooks/useKeyboard';
import { useLayout } from '../../hooks/useLayout';
import { pop } from '../../motion';
import { Icon } from '../Icon';
import { SidebarNav } from '../SidebarNav';
import { ActionsBar } from '../ActionsBar';
import { ShortcutsDialog } from '../ShortcutsDialog';
import { ModalDialog } from '../ModalDialog';
import { MoveOptions } from '../MoveOptions';
import { WhenOptions } from '../WhenOptions';
import { DeadlineOptions } from '../DeadlineOptions';
import { AppHeader } from '../AppHeader';
import { Drawer } from '../Drawer';
import { ViewSwitcherSlot } from '../Views/ViewSwitcherSlot';
import { SettingsScreen } from '../Settings';
import { WaysOfWorkingSample } from '../Settings/WaysOfWorkingSample';

// Ports `../app/components/app-container.js` + `../app/templates/components/app-container.hbs`,
// plus the modal wiring from `../app/templates/application.hbs` (`{{#from-elsewhere name="modal"}}`).
//
// `itemSelector`/`taskEditor` services -> `useItemSelector()`/`useTaskEditor()`. `router.currentRouteName`
// -> `useThings().view`. `ember-elsewhere`'s "modal" outlet -> `useModal()` + `ModalDialog` rendered
// directly here. `attach-tooltip` on the floating "new task" button -> a small local floating-ui tooltip,
// matching the approach `ActionsBar`'s internal `useTooltip()` uses.
//
// Track M (M2): `ActionsBar`'s ported `ember-animated` slide-up transition is restored via
// `AnimatePresence` + `slideUp` (see `ActionsBar.tsx`, which owns the animated element since its root is
// positioned with a CSS `transform`). The floating "new task" button's compact `is-hidden` (`display:
// none`) becomes a `pop` opacity/scale crossfade driven by `animate` (no `AnimatePresence`/unmount, so
// the tooltip's floating-ui reference stays mounted and positioned throughout).
//
// MOBILE_SPEC.md §4 ("Layout (compact)"): on compact, the sidebar (`SidebarNav` + "New Project") moves
// into a `Drawer`, opened by an `AppHeader` menu button. The drawer closes on scrim tap, Escape (both
// handled inside `Drawer`) and on navigation, which this component handles by closing it whenever
// `view` changes.

const EXCLUDED_CREATE_TASK_VIEWS = new Set(['upcoming', 'logbook', 'trash']);

// F5 (FEATURE_FLAGS.md §4): the views K0 scopes an eventual Kanban board to — matches
// `ViewOutlet.tsx`'s `SIMPLE_VIEW_REGISTRY` keys, which is where the switcher would actually change
// anything once K1 ships a board. `AppMain`'s own `switcherSlot` prop (the regular layout) uses the same
// set, one view component at a time (`TodayView.tsx` etc.).
const VIEW_SWITCHER_VIEWS = new Set(['inbox', 'today', 'upcoming', 'anytime', 'someday']);

function useFloatingButtonTooltip() {
  const [isOpen, setIsOpen] = useState(false);

  const { refs, floatingStyles, context } = useFloating({
    open: isOpen,
    onOpenChange: setIsOpen,
    placement: 'top',
    middleware: [offset(8), flip(), shift()]
  });

  // MOBILE_SPEC.md §5.5: tooltips never open from touch.
  const hover = useHover(context, { delay: { open: 700, close: 0 }, mouseOnly: true });
  const focus = useFocus(context);
  const dismiss = useDismiss(context);
  const { getReferenceProps, getFloatingProps } = useInteractions([hover, focus, dismiss]);
  const { isMounted, styles: transitionStyles } = useTransitionStyles(context, { duration: 150 });

  return { refs, floatingStyles, transitionStyles, isMounted, getReferenceProps, getFloatingProps };
}

function viewTitle(
  view: ReturnType<typeof useThings>['view'],
  data: ReturnType<typeof useThings>['data']
): string {
  if (typeof view === 'object') {
    return data.projects.find(project => project.id === view.project)?.name || 'New project';
  }
  return view;
}

export interface AppContainerProps {
  /** Callback args default to `useThings().actions` so `AppContainer` works with no props at all. */
  markItemsAs?(ids: string[], status: Status, childrenStatus?: Status): void;
  reorderItems?(ids: string[]): void;
  setItemsWhen?(ids: string[], when: When, date?: Date | null): void;
  setItemsDeadline?(ids: string[], deadline: Date | null): void;
  moveTasksToInbox?(ids: string[]): void;
  moveTasksToProject?(ids: string[], projectId: string | null): void;
  createTask?(): string;
  createProject?(): string;
  deleteItems?(ids: string[]): void;
  undeleteItems?(ids: string[]): void;
  children?: ReactNode;
}

export function AppContainer({
  markItemsAs,
  reorderItems,
  setItemsWhen,
  setItemsDeadline,
  moveTasksToInbox,
  moveTasksToProject,
  createTask,
  createProject,
  deleteItems,
  undeleteItems,
  children
}: AppContainerProps) {
  const { data, view, actions } = useThings();
  const itemSelector = useItemSelector();
  const taskEditor = useTaskEditor();
  const { modal, openModal, closeModal } = useModal();
  const { compact } = useLayout();
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  const doMarkItemsAs = markItemsAs ?? actions.markItemsAs;
  const doReorderItems = reorderItems ?? actions.reorderItems;
  const doSetItemsWhen = setItemsWhen ?? actions.setItemsWhen;
  const doSetItemsDeadline = setItemsDeadline ?? actions.setItemsDeadline;
  const doMoveTasksToInbox = moveTasksToInbox ?? actions.moveTasksToInbox;
  const doMoveTasksToProject = moveTasksToProject ?? actions.moveTasksToProject;
  const doCreateTask = createTask ?? actions.createTask;
  const doCreateProject = createProject ?? actions.createProject;
  const doDeleteItems = deleteItems ?? actions.deleteItems;
  const doUndeleteItems = undeleteItems ?? actions.undeleteItems;

  const dataRef = useRef(data);
  dataRef.current = data;

  const [isShortcutsDialogOpen, setIsShortcutsDialogOpen] = useState(false);

  const isEditing = taskEditor.task !== null;
  const hasSelected = itemSelector.hasItems;
  const hasSelectedProjects = itemSelector.hasProjects;
  const isInTrashList = view === 'trash';

  const canCreateTask =
    !isEditing && !(typeof view === 'string' && EXCLUDED_CREATE_TASK_VIEWS.has(view));
  const isActionsBarShown = hasSelected && !isEditing;
  // MOBILE_SPEC.md §4: on compact, the actions bar becomes a full-width bottom toolbar that would
  // overlap the floating button, so the button crossfades out while it's shown.
  const isFloatingButtonHidden = compact && isActionsBarShown;

  // MOBILE_SPEC.md §4: the drawer closes on navigation.
  useEffect(() => {
    setIsDrawerOpen(false);
  }, [view]);

  // MOBILE_SPEC.md §5.2: the actions bar's actions exit selection mode when they finish — a no-op on
  // regular layouts, where selection mode is never entered.
  function exitSelectionModeIfActive() {
    if (itemSelector.selectionMode) {
      itemSelector.exitSelectionMode();
    }
  }

  function markSelectedItemsAs(status: Status) {
    if (!hasSelected) {
      return;
    }
    doMarkItemsAs(itemSelector.items, status);
    itemSelector.clear();
    exitSelectionModeIfActive();
  }

  function deleteSelectedItems() {
    if (!hasSelected) {
      return;
    }
    doDeleteItems(itemSelector.items);
    itemSelector.clear();
    exitSelectionModeIfActive();
  }

  function undeleteSelectedItems() {
    if (!hasSelected) {
      return;
    }
    doUndeleteItems(itemSelector.items);
    itemSelector.clear();
    exitSelectionModeIfActive();
  }

  function setSelectedItemsDeadline(deadline: Date | null) {
    if (!hasSelected) {
      return;
    }
    doSetItemsDeadline(itemSelector.items, deadline);
    exitSelectionModeIfActive();
  }

  function setSelectedItemsWhen(when: When, date?: Date) {
    if (!hasSelected) {
      return;
    }
    doSetItemsWhen(itemSelector.items, when, date ?? null);
    exitSelectionModeIfActive();
  }

  function moveSelectedTasksToInbox() {
    if (!hasSelected || hasSelectedProjects) {
      return;
    }
    doMoveTasksToInbox(itemSelector.items);
    exitSelectionModeIfActive();
  }

  function moveSelectedTasksToProject(projectId: string | null) {
    if (!hasSelected || hasSelectedProjects) {
      return;
    }
    doMoveTasksToProject(itemSelector.items, projectId);
    exitSelectionModeIfActive();
  }

  // MOBILE_SPEC.md §5.2: "Select All" selects every item in the current view list. Reuses `AppMain`'s
  // own technique for "every currently rendered item" (`.js-item[data-item-id]`) rather than
  // duplicating each view's per-bucket selector logic here.
  function selectAllItems() {
    const ids = Array.from(document.querySelectorAll<HTMLElement>('.js-item'))
      .map(element => element.dataset.itemId)
      .filter((id): id is string => Boolean(id));

    if (ids.length > 0) {
      itemSelector.selectOnly(...ids);
    }
  }

  function createNewTask() {
    if (!canCreateTask) {
      return;
    }

    const id = doCreateTask();
    itemSelector.selectOnly(id);

    setTimeout(() => {
      const task: Task | undefined = dataRef.current.tasks.find(t => t.id === id);
      if (task) {
        taskEditor.edit(task);
      }
    }, 1);
  }

  function openMoveDialog() {
    openModal({
      title: 'Move',
      body: (
        <MoveOptions
          moveToInbox={() => {
            moveSelectedTasksToInbox();
            closeModal();
          }}
          moveToProject={projectId => {
            moveSelectedTasksToProject(projectId);
            closeModal();
          }}
        />
      )
    });
  }

  function openWhenDialog() {
    openModal({
      title: 'When',
      body: (
        <WhenOptions
          setWhen={(when, date) => {
            setSelectedItemsWhen(when, date);
            closeModal();
          }}
        />
      )
    });
  }

  function openDeadlineDialog() {
    openModal({
      title: 'Deadline',
      body: (
        <DeadlineOptions
          value={null}
          setDeadline={date => {
            setSelectedItemsDeadline(date);
            closeModal();
          }}
        />
      )
    });
  }

  // F7: the Settings screen, reached from the gear at the bottom of the sidebar. Rendered through the
  // same `openModal`/`ModalDialog` every other dialog uses — a centered modal on desktop, a full-height
  // `Sheet` on compact (`ModalDialog.tsx`'s existing responsive split) — rather than a new presentation
  // built just for Settings. "Ways of working" is its first section (FEATURE_FLAGS.md §6); Epic P's P1
  // adds General/Matrix/Account alongside it.
  function openSettings() {
    openModal({
      title: 'Settings',
      body: (
        <SettingsScreen
          sections={[
            { id: 'ways-of-working', label: 'Ways of working', content: <WaysOfWorkingSample /> }
          ]}
        />
      )
    });
  }

  useKeyboard(
    {
      KeyN: () => createNewTask(),
      'shift+Slash': () => setIsShortcutsDialogOpen(true),
      Backspace: () => deleteSelectedItems()
    },
    { enabled: !isEditing }
  );

  const tooltip = useFloatingButtonTooltip();

  const sidebarContent = (
    <>
      <div className="l-container__content">
        <SidebarNav reorderItems={doReorderItems} />
      </div>

      <div className="l-container__footer">
        <div className="c-sidebar-actions">
          <div
            className="c-sidebar-actions__item"
            title="Create a new list"
            onClick={() => doCreateProject()}
          >
            <Icon name="plus" className="c-sidebar-actions__icon c-sidebar-actions__icon--plus" />

            <div className="c-sidebar-actions__text">New Project</div>
          </div>

          <div
            className="c-sidebar-actions__item c-sidebar-actions__item--icon-only"
            title="Settings"
            role="button"
            aria-label="Settings"
            onClick={openSettings}
            data-testid="open-settings"
          >
            <Icon name="settings" className="c-sidebar-actions__icon" />
          </div>
        </div>
      </div>
    </>
  );

  return (
    <div className="l-container">
      {compact ? (
        <>
          <AppHeader
            title={
              itemSelector.selectionMode
                ? `${itemSelector.items.length} Selected`
                : viewTitle(view, data)
            }
            onMenuClick={() => setIsDrawerOpen(true)}
            switcherSlot={
              typeof view === 'string' && VIEW_SWITCHER_VIEWS.has(view) ? (
                <ViewSwitcherSlot />
              ) : undefined
            }
            rightSlot={
              // MOBILE_SPEC.md §5.2: "Select" enters selection mode (compact only — regular layouts
              // never enter it, mouse users already have cmd/shift); once in it, "Select All" and
              // "Done" replace it.
              itemSelector.selectionMode ? (
                <>
                  <button
                    type="button"
                    className="c-app-header__action"
                    onClick={selectAllItems}
                    data-test-select-all="true"
                  >
                    Select All
                  </button>
                  <button
                    type="button"
                    className="c-app-header__action"
                    onClick={() => itemSelector.exitSelectionMode()}
                    data-test-selection-done="true"
                  >
                    Done
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="c-app-header__action"
                  onClick={() => itemSelector.enterSelectionMode()}
                  data-test-select="true"
                >
                  Select
                </button>
              )
            }
          />

          <Drawer open={isDrawerOpen} onClose={() => setIsDrawerOpen(false)}>
            {sidebarContent}
          </Drawer>
        </>
      ) : (
        <div className="l-container__sidebar">{sidebarContent}</div>
      )}

      <div className={clsx('l-container__main', isEditing && 'is-editing')} data-test-main-section>
        {children}

        <AnimatePresence>
          {isActionsBarShown && (
            <ActionsBar
              isInTrashList={isInTrashList}
              selectedCount={itemSelector.items.length}
              openMoveDialog={hasSelectedProjects ? null : openMoveDialog}
              openWhenDialog={openWhenDialog}
              openDeadlineDialog={openDeadlineDialog}
              markAsCompleted={() => markSelectedItemsAs('completed')}
              markAsNew={() => markSelectedItemsAs('new')}
              markAsCanceled={() => markSelectedItemsAs('canceled')}
              delete={deleteSelectedItems}
              undelete={undeleteSelectedItems}
            />
          )}
        </AnimatePresence>
      </div>

      <AnimatePresence>
        {isShortcutsDialogOpen && <ShortcutsDialog close={() => setIsShortcutsDialogOpen(false)} />}
      </AnimatePresence>

      <AnimatePresence>
        {modal && (
          <ModalDialog title={modal.title} close={closeModal}>
            {modal.body}
          </ModalDialog>
        )}
      </AnimatePresence>

      {canCreateTask && (
        <div
          className="c-floating-button"
          // While hidden, the whole fixed-position box (not just the faded button) must let taps through
          // to the compact actions bar underneath it.
          style={isFloatingButtonHidden ? { pointerEvents: 'none' } : undefined}
        >
          {/* The crossfade lives on this wrapper, not `.c-floating-button__inner`: that element keeps
              its own CSS `transition` on `transform`/`opacity` for hover/active feedback, and motion's
              inline styles would otherwise fight (and win over) that CSS transition on the same
              properties. */}
          <m.div
            variants={pop}
            initial={false}
            animate={isFloatingButtonHidden ? 'exit' : 'animate'}
            aria-hidden={isFloatingButtonHidden || undefined}
          >
            <div
              ref={tooltip.refs.setReference}
              className="c-floating-button__inner"
              {...tooltip.getReferenceProps({ onClick: createNewTask })}
            >
              <Icon name="plus" className="c-floating-button__iner__icon" />

              {tooltip.isMounted && (
                <FloatingPortal>
                  <div
                    ref={tooltip.refs.setFloating}
                    style={{ ...tooltip.floatingStyles, ...tooltip.transitionStyles }}
                    className="c-tooltip"
                    {...tooltip.getFloatingProps()}
                  >
                    Create New To-Do
                  </div>
                </FloatingPortal>
              )}
            </div>
          </m.div>
        </div>
      )}
    </div>
  );
}

export default AppContainer;
