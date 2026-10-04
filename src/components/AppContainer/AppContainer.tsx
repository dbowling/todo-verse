import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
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
import type { MoveToColumnPosition, MoveToColumnTarget } from '../../state/reducer';
import { useItemSelector, useModal, useTaskEditor, useThings, useToast } from '../../state';
import { useFlag } from '../../flags/useFlag';
import { useFocus as useAreaFocus, useFocusShortcuts } from '../../focus';
import { useKeyboard } from '../../hooks/useKeyboard';
import { useGuardedKeyboard } from '../../hooks/useGuardedKeyboard';
import { useLayout } from '../../hooks/useLayout';
import { pop } from '../../motion';
import { AppDndProvider, executeDrop, resolveDrop } from '../../dnd';
import type { DropHandlers, DropPosition, DropTarget, DropUi } from '../../dnd';
import { isTypingTarget } from '../../utils/isTypingTarget';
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
import { SettingsContent } from '../Settings';
import { Toast } from '../Toast';
import { ConfirmPrompt } from '../ConfirmPrompt';
import { NewAreaPrompt } from '../NewAreaPrompt';
import { NewListMenu } from '../NewListMenu';
import {
  CommitDeadlinePrompt,
  uncommitDisplayName,
  useAskUncommit,
  useCommitments
} from '../Commitments';
import { isMatrixListView, useToggleListMode } from '../EisenhowerMatrix';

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

// KB17 (VIEWS_SPEC.md §1.10): I/T/U/A/S/D, each the same `DropTarget` its column/nav-link drop already
// uses (`src/dnd/types.ts`) — Done is `logbook`, matching KB6.
const MOVE_KEY_TARGETS: Record<string, DropTarget> = {
  KeyI: { type: 'inbox' },
  KeyT: { type: 'today' },
  KeyU: { type: 'upcoming' },
  KeyA: { type: 'anytime' },
  KeyS: { type: 'someday' },
  KeyD: { type: 'logbook' }
};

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
    if ('area' in view) {
      return data.tags.find(tag => tag.id === view.area)?.name || 'Area';
    }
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
  moveToColumn?(
    ids: string[],
    column: MoveToColumnTarget,
    options?: { date?: Date | null; position?: MoveToColumnPosition }
  ): void;
  createTask?(areaId?: string | null): string;
  createProject?(areaId?: string | null): string;
  deleteItems?(ids: string[]): void;
  undeleteItems?(ids: string[]): void;
  addItemTag?(id: string, tagId: string): void;
  children?: ReactNode;
}

export function AppContainer({
  markItemsAs,
  reorderItems,
  setItemsWhen,
  setItemsDeadline,
  moveTasksToInbox,
  moveTasksToProject,
  moveToColumn,
  createTask,
  createProject,
  deleteItems,
  undeleteItems,
  addItemTag,
  children
}: AppContainerProps) {
  const { data, view, setView, actions, now } = useThings();
  const itemSelector = useItemSelector();
  const taskEditor = useTaskEditor();
  const { modal, openModal, closeModal } = useModal();
  const { toast, showToast, dismissToast } = useToast();
  const { compact } = useLayout();
  const toggleListMode = useToggleListMode();
  const commitments = useCommitments();
  const areaFocusOn = useFlag('area.focus');
  const { focus: areaFocus } = useAreaFocus();
  const askUncommit = useAskUncommit();
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  const doMarkItemsAs = markItemsAs ?? actions.markItemsAs;
  const doReorderItems = reorderItems ?? actions.reorderItems;
  const doSetItemsWhen = setItemsWhen ?? actions.setItemsWhen;
  const doSetItemsDeadline = setItemsDeadline ?? actions.setItemsDeadline;
  const doMoveTasksToInbox = moveTasksToInbox ?? actions.moveTasksToInbox;
  const doMoveTasksToProject = moveTasksToProject ?? actions.moveTasksToProject;
  const doMoveToColumn = moveToColumn ?? actions.moveToColumn;
  const doCreateTask = createTask ?? actions.createTask;
  const doCreateProject = createProject ?? actions.createProject;
  const doDeleteItems = deleteItems ?? actions.deleteItems;
  const doUndeleteItems = undeleteItems ?? actions.undeleteItems;
  const doAddItemTag = addItemTag ?? actions.addItemTag;

  const dataRef = useRef(data);
  dataRef.current = data;

  // AF6 (AO7): what a new to-do or project is captured into: the viewed area (otherwise it would vanish from
  // the view it was made in), else the focused area in a scoped list. A project view is not scoped (§3.3,
  // AE3) and §3.4 tags only "in a scoped list", so capture there adds nothing (UX-8). `null` with Focus on
  // All or the flag off, so nothing changes then. `createTask` skips the tag when the to-do would inherit it
  // from its project (AE4).
  const captureAreaId =
    typeof view === 'object'
      ? areaFocusOn && 'area' in view
        ? view.area
        : null
      : areaFocus === 'all'
        ? null
        : areaFocus;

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

  // E1 (VIEWS_SPEC.md §2.5): Commit / Uncommit for the selection. Committing items that have no deadline
  // asks for one first (one picker for all of them); closing it leaves everything uncommitted.
  function commitSelectedItems() {
    if (!hasSelected) {
      return;
    }
    const ids = itemSelector.items;
    const withoutDeadline = ids.filter(id => {
      const item = [...data.tasks, ...data.projects].find(candidate => candidate.id === id);
      return !item?.deadline;
    });

    // One store action: importance, and the picked deadline for the items that had none, in the same
    // update per item (items that already have a deadline keep theirs).
    function finish(deadline?: Date) {
      commitments.commit(ids, deadline);
      exitSelectionModeIfActive();
    }

    if (withoutDeadline.length === 0) {
      finish();
      return;
    }
    openModal({
      title: 'Deadline',
      body: (
        <CommitDeadlinePrompt
          now={now}
          setDeadline={date => {
            finish(date);
            closeModal();
          }}
        />
      )
    });
  }

  function uncommitSelectedItems() {
    if (!hasSelected) {
      return;
    }
    // EM15: ask whether to keep the deadline; cancelling changes nothing (and keeps the selection).
    const ids = itemSelector.items;
    const items = [...data.tasks, ...data.projects].filter(item => ids.includes(item.id));
    askUncommit(
      items.map(uncommitDisplayName),
      removeDeadline => {
        commitments.uncommit(ids, { removeDeadline });
        exitSelectionModeIfActive();
      },
      { anyDeadline: items.some(item => item.deadline !== null) }
    );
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

    const id = doCreateTask(captureAreaId);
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

  // Generic enough to back both the actions bar's "When" dialog (the current selection, no pre-picked
  // date) and the `upcoming` drop target's date picker (an explicit `ids`/`selectedDate`/`restoreIds` —
  // see `resolveDrop`'s `pickDate` resolution). `restoreIds` are undeleted first, same order as every
  // other drop effect (`resolveDrop.ts`'s `applyEffect`); canceling (closing the modal without picking a
  // `when`) changes nothing.
  function openWhenDialogFor(
    ids: string[],
    opts: {
      title: string;
      selectedDate?: Date | null;
      restoreIds?: string[];
      /** K5 (VIEWS_SPEC.md §1.3, KB16): a board drop's position, carried from `resolveDrop`'s `pickDate`
       * resolution (`dndPickDate` below) — when present, picking a `when` here dispatches one
       * `moveToColumn` (schedule fields + `order`) instead of the plain `setItemsWhen`. */
      position?: DropPosition;
    }
  ) {
    const { title, selectedDate = null, restoreIds = [], position } = opts;

    openModal({
      title,
      body: (
        <WhenOptions
          selectedDate={selectedDate}
          now={now}
          setWhen={(when, date) => {
            if (restoreIds.length > 0) {
              doUndeleteItems(restoreIds);
            }
            if (position) {
              doMoveToColumn(ids, when, { date: date ?? null, position });
            } else {
              doSetItemsWhen(ids, when, date ?? null);
            }
            exitSelectionModeIfActive();
            closeModal();
          }}
        />
      )
    });
  }

  // K11 (DATA_MODEL.md §3.1, KB12): a single selected item's kept `upcomingAt` (Anytime/Someday, or
  // already Upcoming) preselects the calendar here too, same as `resolveDrop`'s `pickDate` and
  // `TaskForm`/`ProjectForm`'s own When dropdown.
  function openWhenDialog() {
    if (!hasSelected) {
      return;
    }
    const ids = itemSelector.items;
    const single =
      ids.length === 1
        ? (data.tasks.find(item => item.id === ids[0]) ??
          data.projects.find(item => item.id === ids[0]))
        : null;
    openWhenDialogFor(ids, { title: 'When', selectedDate: single?.upcomingAt ?? null });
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
  // built just for Settings. Sections: see `SettingsContent` (PREFERENCES.md §3.1).
  // AF4 (§3.5): "New Area" asks for a name and creates the area (a tag that is an area, keyed last). A name
  // that matches an existing tag promotes that tag instead (`createArea`). Empty cancels.
  function openNewAreaPrompt() {
    openModal({
      title: 'New Area',
      body: (
        <NewAreaPrompt
          onCreate={name => {
            actions.createArea(name);
            closeModal();
          }}
          onCancel={closeModal}
        />
      )
    });
  }

  function openSettings() {
    openModal({
      title: 'Settings',
      body: <SettingsContent />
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

  // K1 (VIEWS_SPEC.md §1.6, KB14): ⌘⌥B (Ctrl+Alt+B off-Mac) opens the Board, only while `view.kanban` is
  // on. `useKeyboard`'s `cmd` modifier already matches `metaKey || ctrlKey`, so one combo string covers
  // both platforms without checking which OS this is — see `useKeyboard.ts`.
  useGuardedKeyboard(
    {
      'cmd+alt+KeyB': { flag: 'view.kanban', handler: () => setView('board') },
      // E2 (VIEWS_SPEC.md §2.6, EM10): ⌘⌥M flips the current list between List and Matrix, only while
      // `view.eisenhower` is on and the current view is one of the five lists that have the toggle.
      'cmd+alt+KeyM': {
        flag: 'view.eisenhower',
        handler: () => {
          if (isMatrixListView(view)) {
            toggleListMode(view);
          }
        }
      }
    },
    { enabled: !isEditing }
  );

  // AF3 (AREAS_AND_OKRS.md §3.3, AO28): ⌥0 is Focus on All, ⌥1–⌥9 the areas in sidebar order; only while
  // `area.focus` is on and there are areas, and never in a text field.
  useFocusShortcuts({ enabled: !isEditing && !modal && !isShortcutsDialogOpen });

  const tooltip = useFloatingButtonTooltip();

  // `AppDndProvider`'s `handlers`/`ui`, wiring the sidebar/tag-filter drop targets (`resolveDrop`,
  // `executeDrop`) onto this component's existing `do*` actions and dialogs — `ui.warn` shows a `Toast`,
  // `ui.confirm` opens a `ConfirmPrompt` in the regular modal, and `ui.pickDate` reuses
  // `openWhenDialogFor` (the `upcoming` target's date picker; canceling changes nothing).
  const dndHandlers = useMemo<DropHandlers>(
    () => ({
      moveTasksToProject: (ids, projectId) => doMoveTasksToProject(ids, projectId),
      moveTasksToInbox: ids => doMoveTasksToInbox(ids),
      setItemsWhen: (ids, when, date) => doSetItemsWhen(ids, when, date),
      markItemsAs: (ids, status) => doMarkItemsAs(ids, status),
      deleteItems: ids => doDeleteItems(ids),
      undeleteItems: ids => doUndeleteItems(ids),
      addItemTag: (id, tagId) => doAddItemTag(id, tagId),
      moveToColumn: (ids, column, options) => doMoveToColumn(ids, column, options)
    }),
    [
      doMoveTasksToProject,
      doMoveTasksToInbox,
      doSetItemsWhen,
      doMarkItemsAs,
      doDeleteItems,
      doUndeleteItems,
      doAddItemTag,
      doMoveToColumn
    ]
  );

  const dndWarn = useCallback(
    (message: string) => showToast(message, { tone: 'warning' }),
    [showToast]
  );

  const dndConfirm = useCallback<DropUi['confirm']>(
    (req, onConfirm) => {
      openModal({
        title: req.title,
        body: (
          <ConfirmPrompt
            message={req.message}
            confirmLabel={req.confirmLabel}
            tone={req.tone}
            onConfirm={() => {
              onConfirm();
              closeModal();
            }}
            onCancel={closeModal}
          />
        )
      });
    },
    [openModal, closeModal]
  );

  const dndPickDate = useCallback<DropUi['pickDate']>(
    (ids, restoreIds, selectedDate, position) => {
      openWhenDialogFor(ids, { title: 'Upcoming', selectedDate, restoreIds, position });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [openModal, closeModal, doSetItemsWhen, doMoveToColumn, doUndeleteItems]
  );

  const dndUi = useMemo<DropUi>(
    () => ({ warn: dndWarn, confirm: dndConfirm, pickDate: dndPickDate }),
    [dndWarn, dndConfirm, dndPickDate]
  );

  // KB17 (VIEWS_SPEC.md §1.10): single-letter keys move the *selected* items, in lists and on the board,
  // exactly as if they'd been dropped there — routed through the same `resolveDrop`/`executeDrop` this
  // component already wires up for every other drop target (`dndHandlers`/`dndUi` above), so the rules,
  // toast and confirm are identical to a real drop. Deliberately not a `moveToColumn` call: these keys
  // have no drop position, so the plain (un-positioned) effect applies, same as K4's own column drops.
  useKeyboard(
    Object.fromEntries(
      Object.entries(MOVE_KEY_TARGETS).map(([code, target]) => [
        code,
        () => {
          // "Nothing is being edited": no focused input/textarea/contenteditable (checked here, since a
          // plain letter combo has no modifier to tell it apart from someone typing "t" into a task
          // title) — `enabled` below covers the rest (no open modal/popover, no task editor).
          if (!hasSelected || isTypingTarget(document.activeElement)) {
            return;
          }
          const resolution = resolveDrop(itemSelector.items, target, data, now);
          executeDrop(resolution, dndHandlers, dndUi);
        }
      ])
    ),
    { enabled: !isEditing && !modal && !isShortcutsDialogOpen }
  );

  const sidebarContent = (
    <>
      <div className="l-container__content">
        <SidebarNav reorderItems={doReorderItems} />
      </div>

      <div className="l-container__footer">
        <div className="c-sidebar-actions">
          {areaFocusOn ? (
            // AF4: with `area.focus` on the action is a menu, New Project and New Area.
            <NewListMenu
              onNewProject={() => doCreateProject(captureAreaId)}
              onNewArea={openNewAreaPrompt}
            />
          ) : (
            <div
              className="c-sidebar-actions__item"
              title="Create a new list"
              onClick={() => doCreateProject(captureAreaId)}
            >
              <Icon name="plus" className="c-sidebar-actions__icon c-sidebar-actions__icon--plus" />

              <div className="c-sidebar-actions__text">New Project</div>
            </div>
          )}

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
    <AppDndProvider handlers={dndHandlers} ui={dndUi}>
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

        <div
          className={clsx('l-container__main', isEditing && 'is-editing')}
          data-test-main-section
        >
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
                commit={commitments.enabled && !isInTrashList ? commitSelectedItems : undefined}
                uncommit={
                  commitments.enabled &&
                  !isInTrashList &&
                  itemSelector.items.every(id => {
                    const item = [...data.tasks, ...data.projects].find(c => c.id === id);
                    return item !== undefined && commitments.isMarkedCommitted(item);
                  })
                    ? uncommitSelectedItems
                    : undefined
                }
                delete={deleteSelectedItems}
                undelete={undeleteSelectedItems}
              />
            )}
          </AnimatePresence>
        </div>

        <AnimatePresence>
          {isShortcutsDialogOpen && (
            <ShortcutsDialog close={() => setIsShortcutsDialogOpen(false)} />
          )}
        </AnimatePresence>

        <AnimatePresence>
          {modal && (
            <ModalDialog title={modal.title} close={modal.onClose ?? closeModal}>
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

        <AnimatePresence>
          {toast && (
            <Toast
              key={toast.id}
              message={toast.message}
              tone={toast.tone}
              onDismiss={() => dismissToast(toast.id)}
            />
          )}
        </AnimatePresence>
      </div>
    </AppDndProvider>
  );
}

export default AppContainer;
