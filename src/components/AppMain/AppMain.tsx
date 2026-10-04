import { useRef, type ReactNode } from 'react';
import clsx from 'clsx';
import { AnimatePresence, m, type Variants } from 'motion/react';
import type { Project, Tag, ThingsData, View } from '../../models/types';
import { durations, easings } from '../../motion';
import {
  isTagShownInAnytime,
  isTagShownInInbox,
  isTagShownInSomeday,
  isTagShownInToday,
  isTagShownInUpcoming,
  isTaskShownInProjectAnytime,
  isTaskShownInProjectLogbook,
  isTaskShownInProjectSomeday,
  isTaskShownInProjectUpcoming,
  getProjectTasks
} from '../../models/selectors';
import { useItemSelector, useTaskEditor, useThings } from '../../state';
import { useFocus } from '../../focus';
import { useKeyboard } from '../../hooks/useKeyboard';
import { useOutsideClick } from '../../hooks/useOutsideClick';
import { Icon } from '../Icon';
import { ProjectForm } from '../ProjectForm';
import { TagsFilter } from '../TagsFilter';
import { ListPlaceholder, folderIconName, type PlaceholderFolder } from '../ListPlaceholder';

// Ports `../app/components/app-main.js` + `../app/templates/components/app-main.hbs`.
//
// `itemSelector`/`taskEditor` services -> `useItemSelector()`/`useTaskEditor()`. `router.currentRouteName`
// -> `useThings().view`. `EKMixin` keyboard bindings -> `useKeyboard()`. `OutsideClickMixin` ->
// `useOutsideClick()`. The `selectonlyitem`/`selectitem` custom-DOM-event dance the Ember component used
// to talk to `items-task`/`items-project` is unnecessary here: those components already call
// `itemSelector` directly, so this component drives selection the same way, reading `.js-item` elements'
// `data-item-id` (added to `ItemsTask`/`ItemsProject` for this purpose) to know DOM order <-> item id.
// `ember-animated`'s `fade` transition on the placeholder swap is ported with `motion` (UX_IMPROVEMENTS.md
// M8): `AnimatePresence mode="wait"` crossfades between the content and `ListPlaceholder`, keyed on
// `hasContent`, so the last list row's M1 exit finishes before the placeholder fades in.

function tagsForView(view: View, data: ThingsData, now: Date): Tag[] {
  if (typeof view !== 'string') {
    return [];
  }

  // K1 (VIEWS_SPEC.md §1.6, KB9): "the header's tags filter narrows every column, as it does a list" —
  // the board has no single view predicate of its own, so its tag set is the union of the five list
  // views it groups into columns (Done/Logbook has no tag predicate of its own either, matching how the
  // Logbook view itself has no tags filter).
  const isTagShownInAnyList = (tag: Tag) =>
    isTagShownInInbox(tag, data, now) ||
    isTagShownInToday(tag, data, now) ||
    isTagShownInUpcoming(tag, data, now) ||
    isTagShownInAnytime(tag, data, now) ||
    isTagShownInSomeday(tag, data, now);

  const predicate: Partial<Record<string, (tag: Tag) => boolean>> = {
    inbox: tag => isTagShownInInbox(tag, data, now),
    today: tag => isTagShownInToday(tag, data, now),
    upcoming: tag => isTagShownInUpcoming(tag, data, now),
    anytime: tag => isTagShownInAnytime(tag, data, now),
    someday: tag => isTagShownInSomeday(tag, data, now),
    board: isTagShownInAnyList,
    // E2 (VIEWS_SPEC.md §2.6, EM11): the matrix view's tag chips are the board's, for the same reason.
    matrix: isTagShownInAnyList
  };

  const fn = predicate[view];
  return fn ? data.tags.filter(fn) : [];
}

function tagsForProject(project: Project, data: ThingsData, now: Date): Tag[] {
  const tasks = getProjectTasks(data, project.id).filter(
    task =>
      isTaskShownInProjectAnytime(task, now) ||
      isTaskShownInProjectUpcoming(task, now) ||
      isTaskShownInProjectSomeday(task, now) ||
      isTaskShownInProjectLogbook(task)
  );

  const tagIds = new Set(tasks.flatMap(task => task.tagIds));
  return data.tags.filter(tag => tagIds.has(tag.id));
}

// `fade` (`src/motion`) at `durations.fast` instead of its default `durations.base`: the empty-state
// crossfade is quicker than most enter/exit animations, so the transition is overridden here rather than
// inlining a new duration (UX_IMPROVEMENTS.md M8, Principles §2).
const emptyStateFade: Variants = {
  initial: { opacity: 0 },
  animate: { opacity: 1, transition: { duration: durations.fast, ease: easings.easeOut } },
  exit: { opacity: 0, transition: { duration: durations.fast, ease: easings.easeIn } }
};

export interface AppMainProps {
  folder: PlaceholderFolder;
  /** AF4: the header text when it is not the folder's own name (an area view shows the area's name, kept
   * exactly as typed rather than capitalized). */
  title?: string;
  project?: Project | null;
  hasContent: boolean;
  /** F5 (FEATURE_FLAGS.md §4): the list header's view-switcher slot. Passed only by the views K0 scopes an
   * eventual Kanban board to (`<ViewSwitcherSlot />` — see `TodayView.tsx` etc.); left `undefined`
   * elsewhere (a project, Logbook or Trash), so nothing renders there, same as today. */
  switcherSlot?: ReactNode;
  /** `as |selectBetween|` — render prop receiving the "select between" action to thread through `ItemsList`. */
  children: (selectBetween: (element: HTMLElement) => void) => ReactNode;
}

export function AppMain({
  folder,
  title,
  project = null,
  hasContent,
  switcherSlot,
  children
}: AppMainProps) {
  const { data, view, setView, actions, now } = useThings();
  const itemSelector = useItemSelector();
  const taskEditor = useTaskEditor();

  const isEditing = taskEditor.task !== null;

  const itemSelectorRef = useRef(itemSelector);
  itemSelectorRef.current = itemSelector;

  // AF6: while focused, the focused area's own chip is left out of the bar; other chips stay.
  const { focus } = useFocus();
  const tags = (project ? tagsForProject(project, data, now) : tagsForView(view, data, now)).filter(
    tag => tag.id !== focus
  );

  function getAllItemElements(): HTMLElement[] {
    // Excludes rows `ItemsList`'s `SortableItem` is animating out (`data-exiting`, UX_IMPROVEMENTS.md
    // M1): they're still in the DOM mid-exit-animation but must not be reachable by arrow-key selection.
    return Array.from(document.querySelectorAll<HTMLElement>('.js-item')).filter(
      element => !element.closest('[data-exiting]')
    );
  }

  function selectOnlyElement(element?: HTMLElement) {
    const id = element?.dataset.itemId;
    if (id) {
      itemSelectorRef.current.selectOnly(id);
    }
  }

  function selectElement(element?: HTMLElement) {
    const id = element?.dataset.itemId;
    if (id) {
      itemSelectorRef.current.select(id);
    }
  }

  function lastSelectedElement(allElements: HTMLElement[]): HTMLElement | undefined {
    const selected = allElements.filter(
      el => el.dataset.itemId && itemSelectorRef.current.isSelected(el.dataset.itemId)
    );
    return selected[selected.length - 1];
  }

  function firstSelectedElement(allElements: HTMLElement[]): HTMLElement | undefined {
    return allElements.find(
      el => el.dataset.itemId && itemSelectorRef.current.isSelected(el.dataset.itemId)
    );
  }

  useKeyboard(
    {
      Enter: () => {
        if (!itemSelector.hasItems) {
          return;
        }

        const lastId = itemSelector.items[itemSelector.items.length - 1];
        const project = data.projects.find(p => p.id === lastId);

        if (project) {
          setView({ project: project.id });
          return;
        }

        const task = data.tasks.find(t => t.id === lastId);
        if (task) {
          taskEditor.edit(task);
          itemSelector.selectOnly(task.id);
        }
      }
    },
    { type: 'keyup', enabled: !isEditing }
  );

  useKeyboard(
    {
      ArrowDown: () => {
        const allElements = getAllItemElements();
        if (!itemSelectorRef.current.hasItems) {
          selectOnlyElement(allElements[0]);
          return;
        }

        const last = lastSelectedElement(allElements);
        const nextElement = allElements[allElements.indexOf(last as HTMLElement) + 1];
        selectOnlyElement(nextElement || last);
      },
      'ArrowDown+shift': () => {
        const allElements = getAllItemElements();
        if (!itemSelectorRef.current.hasItems) {
          selectOnlyElement(allElements[0]);
          return;
        }

        const last = lastSelectedElement(allElements);
        const nextElement = allElements[allElements.indexOf(last as HTMLElement) + 1];
        if (nextElement) {
          selectElement(nextElement);
        }
      },
      ArrowUp: () => {
        const allElements = getAllItemElements();
        if (!itemSelectorRef.current.hasItems) {
          selectOnlyElement(allElements[allElements.length - 1]);
          return;
        }

        const first = firstSelectedElement(allElements);
        const previousElement = allElements[allElements.indexOf(first as HTMLElement) - 1];
        selectOnlyElement(previousElement || first);
      },
      'ArrowUp+shift': () => {
        const allElements = getAllItemElements();
        if (!itemSelectorRef.current.hasItems) {
          selectOnlyElement(allElements[allElements.length - 1]);
          return;
        }

        const first = firstSelectedElement(allElements);
        const previousElement = allElements[allElements.indexOf(first as HTMLElement) - 1];
        if (previousElement) {
          selectElement(previousElement);
        }
      }
    },
    { type: 'keydown', enabled: !isEditing }
  );

  function handleSelectBetween(clickedElement: HTMLElement) {
    const allElements = getAllItemElements();
    const selectedElements = allElements.filter(
      el => el.dataset.itemId && itemSelectorRef.current.isSelected(el.dataset.itemId)
    );
    const first = selectedElements[0];
    const last =
      clickedElement === first ? selectedElements[selectedElements.length - 1] : clickedElement;

    const firstIndex = allElements.indexOf(first);
    const lastIndex = allElements.indexOf(last);

    itemSelectorRef.current.clear();
    allElements
      .filter((_, index) => index >= firstIndex && index <= lastIndex)
      .forEach(selectElement);
  }

  function selectBetween(clickedElement: HTMLElement) {
    // Mirrors `scheduleOnce('afterRender', ...)`: defer until after the click's own selection
    // (`itemSelector.select(item.id)`, called by `ItemsTask`/`ItemsProject` just before this) commits.
    setTimeout(() => handleSelectBetween(clickedElement), 0);
  }

  const rootRef = useOutsideClick<HTMLDivElement>(event => {
    if (!itemSelector.hasItems) {
      return;
    }

    const target = event.target as HTMLElement;
    const isItemsAction = Array.from(document.querySelectorAll('.js-items-actions')).some(el =>
      el.contains(target)
    );

    if (!isItemsAction) {
      itemSelector.clear();
    }
  });

  return (
    <div ref={rootRef} className="l-container__content c-folder">
      <div className="c-folder__title-section">
        {project ? (
          <ProjectForm
            project={project}
            setProjectName={name => actions.setItemName(project.id, name)}
            setProjectNotes={notes => actions.setItemNotes(project.id, notes)}
            markProjectAsCompleted={status =>
              actions.markItemsAs([project.id], 'completed', status)
            }
            markProjectAsNew={() => actions.markItemsAs([project.id], 'new')}
            deleteProject={() => {
              actions.deleteItems([project.id]);
              setView('today');
            }}
            undeleteProject={() => actions.undeleteItems([project.id])}
            setProjectWhen={(when, date) => actions.setItemsWhen([project.id], when, date)}
            setProjectDeadline={date => actions.setItemsDeadline([project.id], date)}
            addItemTag={tagId => actions.addItemTag(project.id, tagId)}
            removeItemTag={tagId => actions.removeItemTag(project.id, tagId)}
          />
        ) : (
          <div className="c-folder__title">
            <Icon
              name={folderIconName(folder as Exclude<PlaceholderFolder, 'project'>)}
              className={`c-icon c-icon--24 c-icon--${folder}`}
            />

            <div className={clsx('c-folder__title-text', title !== undefined && 'is-literal')}>
              {title ?? folder}
            </div>
          </div>
        )}

        {tags.length > 0 && <TagsFilter tags={tags} />}

        {switcherSlot}
      </div>

      <AnimatePresence mode="wait" initial={false}>
        {hasContent ? (
          <m.div
            key="content"
            // Pass-through flex container: `.c-folder` is `display: flex; flex-flow: column`, and
            // `ListPlaceholder`'s `.c-placeholder` relies on `flex: 1` to center itself in the
            // remaining space, so this wrapper keeps that layout intact on both sides of the crossfade.
            style={{ display: 'flex', flexDirection: 'column', flex: 1 }}
            variants={emptyStateFade}
            initial="initial"
            animate="animate"
            exit="exit"
          >
            {children(selectBetween)}
          </m.div>
        ) : (
          <m.div
            key="placeholder"
            style={{ display: 'flex', flexDirection: 'column', flex: 1 }}
            variants={emptyStateFade}
            initial="initial"
            animate="animate"
            exit="exit"
          >
            <ListPlaceholder folder={folder} />
          </m.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export default AppMain;
