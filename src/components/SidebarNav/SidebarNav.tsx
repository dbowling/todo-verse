import { useState, type MouseEvent, type ReactNode } from 'react';
import clsx from 'clsx';
import {
  useDndMonitor,
  type DragCancelEvent,
  type DragEndEvent,
  type DragStartEvent
} from '@dnd-kit/core';
import { SortableContext, useSortable, verticalListSortingStrategy } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { Project, Tag, View } from '../../models/types';
import {
  isActive,
  isProjectShownInToday,
  isTaskShownInInbox,
  isTaskShownInToday,
  projectProgress
} from '../../models/selectors';
import { compareOrder } from '../../models/order';
import { sidebarAreaGroups } from '../../models/areas';
import { useAreaGroupCollapse, useFocus } from '../../focus';
import { scopeToFocus } from '../../models/focus';
import { useThings } from '../../state';
import { useFlag } from '../../flags/useFlag';
import { DndScope, useAppDnd, useDropTarget } from '../../dnd';
import type { DndData, DropTarget } from '../../dnd';
import { Icon } from '../Icon';
import { ProgressPie } from '../ProgressPie';
import { FocusControl } from '../FocusControl';
import { planReorder } from '../ItemsList/reorder';

// Ports `../app/components/sidebar-nav.js` + `../app/templates/components/sidebar-nav.hbs`.
//
// Sidebar/tag drop targets: the projects section's `DndContext` moved up to `AppDndProvider`,
// shared app-wide (`DndScope` keeps it working stand-alone in this component's own story — see
// `ItemsList.tsx` for the same pattern and why reordering now goes through a `useDndMonitor`-hosting
// child rather than a prop directly on this component). Nav links (`Inbox`/`Today`/…) and each project
// row are also `src/dnd/types.ts` drop targets — a list row (or another sidebar project) dropped on them
// runs `resolveDrop`/`executeDrop` in `AppDndProvider`, not here.
export interface SidebarNavProps {
  /** `@reorderItems` — defaults to `useThings().actions.reorderItems`. */
  reorderItems?: (ids: string[]) => void;
  /** AF4: a drag inside one area group — defaults to `useThings().actions.reorderAreaProjects`. */
  reorderAreaProjects?: (areaId: string, ids: string[]) => void;
}

const PROJECTS_CONTAINER_ID = 'sidebar-projects';
const sidebarProjectDndId = (projectId: string) => `sidebar-project:${projectId}`;
// AF4: a project with several areas appears once under each, so a row in an area group is keyed by its group
// too and every dnd id stays unique. The no-area list keeps the plain id above.
const areaProjectDndId = (areaId: string, projectId: string) =>
  `sidebar-project:${areaId}:${projectId}`;

/** The group the no-area list's rows belong to for `planReorder` (area groups use their area id). */
const UNGROUPED = '';

/** One sortable row of the projects section, in display order. */
interface SidebarRow {
  dndId: string;
  projectId: string;
  /** The area id, or `UNGROUPED` for the plain list. */
  group: string;
}

function isProjectView(view: View, projectId: string): boolean {
  return typeof view === 'object' && 'project' in view && view.project === projectId;
}

/** The subset of `View` a `NavLink` ever renders — the fixed nav destinations, never `{project}` (that's
 * `SidebarNavProjectItem`) or `'board'`/`'matrix'` (that's `BoardNavItem`/`MatrixNavItem` — KB6/§1.6: never a drop target) — which
 * happens to line up exactly with `DropTarget`'s non-`project`/`tag` variants, so a `NavLink`'s own `view`
 * doubles as its drop-target type. */
type NavView = Exclude<View, { project: string } | { area: string } | 'board' | 'matrix'>;

interface NavLinkProps {
  view: NavView;
  isActive: boolean;
  iconName: Parameters<typeof Icon>[0]['name'];
  onSelect: (view: View) => void;
  counter?: number;
  children: ReactNode;
}

function NavLink({ view, isActive: active, iconName, onSelect, counter, children }: NavLinkProps) {
  const target: DropTarget = { type: view };
  const { setNodeRef, dropClassName } = useDropTarget(`nav:${view}`, target);

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    onSelect(view);
  };

  return (
    <a
      ref={setNodeRef}
      href="#"
      className={clsx('c-sidebar-nav__item', { 'is-active': active }, dropClassName)}
      onClick={handleClick}
    >
      <Icon name={iconName} className={clsx('c-icon', `c-icon--${iconName}`, 'c-icon--18')} />

      <div className="c-sidebar-nav__text">{children}</div>

      {!!counter && <div className="c-sidebar-nav__counter">{counter}</div>}
    </a>
  );
}

// K1 (VIEWS_SPEC.md §1.6, KB3): "Board" sits after Someday, its own icon, only while `view.kanban` is on.
// Unlike every other `NavLink`, it is deliberately *not* a drop target (KB6/§1.6: "dropping 'onto the
// board' means nothing") — it doesn't call `useDropTarget` at all, rather than rendering a droppable
// element and disabling it, so it never appears in `AppDndProvider`'s collision detection either.
function BoardNavItem({
  isActive: active,
  onSelect
}: {
  isActive: boolean;
  onSelect: (view: View) => void;
}) {
  const kanbanOn = useFlag('view.kanban');
  if (!kanbanOn) {
    return null;
  }

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    onSelect('board');
  };

  return (
    <a
      href="#"
      className={clsx('c-sidebar-nav__item', { 'is-active': active })}
      onClick={handleClick}
    >
      <Icon name="view-board" className="c-icon c-icon--view-board c-icon--18" />

      <div className="c-sidebar-nav__text">Board</div>
    </a>
  );
}

// E2 (VIEWS_SPEC.md §2.6, EM11): "Matrix" sits after Board, its own icon, only while `view.eisenhower` is
// on. Like Board it is deliberately not a drop target ("dropping onto the matrix" means nothing).
function MatrixNavItem({
  isActive: active,
  onSelect
}: {
  isActive: boolean;
  onSelect: (view: View) => void;
}) {
  const eisenhowerOn = useFlag('view.eisenhower');
  if (!eisenhowerOn) {
    return null;
  }

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    onSelect('matrix');
  };

  return (
    <a
      href="#"
      className={clsx('c-sidebar-nav__item', { 'is-active': active })}
      onClick={handleClick}
    >
      <Icon name="view-matrix" className="c-icon c-icon--view-matrix c-icon--18" />

      <div className="c-sidebar-nav__text">Matrix</div>
    </a>
  );
}

interface SidebarNavProjectItemProps {
  project: Project & { progress: number };
  dndId: string;
  active: boolean;
  onSelect: (view: View) => void;
}

function SidebarNavProjectItem({ project, dndId, active, onSelect }: SidebarNavProjectItemProps) {
  const app = useAppDnd();
  const target: DropTarget = { type: 'project', projectId: project.id };
  const { attributes, listeners, setNodeRef, transform, transition, isDragging, isOver } =
    useSortable({
      id: dndId,
      data: {
        source: { itemId: project.id, itemKind: 'project', origin: 'sidebar' },
        target
      } satisfies DndData
    });

  // A drag *between* sidebar projects is always a reorder, never a "move into project" — `collision.ts`
  // already keeps such a drag from ever winning this row as a `target` hit, but `isOver` still flips
  // true for the plain reorder hover (dnd-kit's own sortable mechanics), so the `is-drop-target`/
  // `is-drop-invalid` highlight is gated to drags whose source isn't itself a sidebar project.
  const showTargetHighlight = isOver && !!app && app.active?.origin !== 'sidebar';
  const invalid = showTargetHighlight && app!.validity(target) === 'invalid';

  const style = {
    transform: CSS.Transform.toString(transform),
    transition
  };

  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    onSelect({ project: project.id });
  };

  return (
    <a
      ref={setNodeRef}
      href="#"
      className={clsx('c-sidebar-nav__item-wrap', {
        'is-active': active,
        'is-dragging': isDragging,
        'is-drop-target': showTargetHighlight,
        'is-drop-invalid': invalid
      })}
      onClick={handleClick}
      style={style}
      {...attributes}
      {...listeners}
    >
      <div className="c-sidebar-nav__item">
        <ProgressPie className="c-icon c-icon--project c-icon--18" progress={project.progress} />

        <div className="c-sidebar-nav__text">{project.name || 'New project'}</div>
      </div>
    </a>
  );
}

interface ReorderMonitorProps {
  rows: SidebarRow[];
  /** A drag inside a group: `group` is `UNGROUPED` or an area id, `projectIds` that group's projects in
   * their new order. A drop across groups never gets here (E5-style refusal, `planReorder`). */
  onReorder(group: string, projectIds: string[]): void;
  onTouchDraggingChange(dragging: boolean): void;
}

function isTouchDragEvent(event: DragStartEvent | DragEndEvent | DragCancelEvent) {
  return event.activatorEvent.type === 'touchstart';
}

function sortableContainerIdOf(data: Record<string, unknown> | null | undefined): unknown {
  return (data?.sortable as { containerId?: unknown } | undefined)?.containerId;
}

// See `ItemsList.tsx`'s `ReorderMonitor` for why this lives in its own component (`useDndMonitor` must
// be a descendant of the `DndContext` it monitors, which `DndScope` provides as a *child* of
// `SidebarNav`, not an ancestor of it).
function ReorderMonitor({ rows, onReorder, onTouchDraggingChange }: ReorderMonitorProps) {
  useDndMonitor({
    onDragStart(event) {
      if (sortableContainerIdOf(event.active.data.current) !== PROJECTS_CONTAINER_ID) {
        return;
      }
      if (isTouchDragEvent(event)) {
        onTouchDraggingChange(true);
      }
    },
    onDragEnd(event) {
      if (sortableContainerIdOf(event.active.data.current) !== PROJECTS_CONTAINER_ID) {
        return;
      }
      onTouchDraggingChange(false);

      const { active, over } = event;
      if (!over || active.id === over.id) {
        return;
      }

      // A drop across a group boundary (another area, or the no-area list) is refused: nothing is written
      // and the row snaps back. Inside a group only that group's rows are reordered.
      const activeRow = rows.find(row => row.dndId === String(active.id));
      const groupIds = new Map(rows.map(row => [row.dndId, row.group]));
      const reordered = planReorder(
        rows.map(row => row.dndId),
        String(active.id),
        String(over.id),
        groupIds
      );
      if (!activeRow || !reordered) {
        return;
      }

      // `reorderItems` (and the existing story asserting against it) expects plain project ids, not the
      // `sidebar-project:`-prefixed dnd ids.
      const projectIdOf = new Map(rows.map(row => [row.dndId, row.projectId]));
      onReorder(
        activeRow.group,
        reordered.map(dndId => projectIdOf.get(dndId)!)
      );
    },
    onDragCancel(event) {
      if (sortableContainerIdOf(event.active.data.current) !== PROJECTS_CONTAINER_ID) {
        return;
      }
      onTouchDraggingChange(false);
    }
  });

  return null;
}

// AF4 (AREAS_AND_OKRS.md §3.2): an area's heading in the sidebar. The disclosure only collapses or expands the
// group; choosing the name opens the area view. Not a drop target and not sortable (areas are reordered
// in Settings → Areas, AF5).
interface AreaGroupHeadingProps {
  area: Tag;
  active: boolean;
  collapsed: boolean;
  onToggle: () => void;
  onSelect: (view: View) => void;
}

function AreaGroupHeading({ area, active, collapsed, onToggle, onSelect }: AreaGroupHeadingProps) {
  const name = area.name || 'Untitled area';

  return (
    <div className={clsx('c-sidebar-nav__group-heading', { 'is-active': active })}>
      <button
        type="button"
        className={clsx('c-sidebar-nav__disclosure', { 'is-collapsed': collapsed })}
        aria-expanded={!collapsed}
        aria-label={`${collapsed ? 'Expand' : 'Collapse'} ${name}`}
        data-testid={`area-group-toggle-${area.id}`}
        onClick={onToggle}
      >
        <span aria-hidden="true">▾</span>
      </button>

      <a
        href="#"
        className="c-sidebar-nav__item c-sidebar-nav__group-link"
        onClick={event => {
          event.preventDefault();
          onSelect({ area: area.id });
        }}
      >
        <Icon name="tag" className="c-icon c-icon--tag c-icon--18" />

        <div className="c-sidebar-nav__text">{name}</div>
      </a>
    </div>
  );
}

export function SidebarNav({ reorderItems, reorderAreaProjects }: SidebarNavProps) {
  const { data, view, setView, actions, now } = useThings();
  const { focus } = useFocus();
  const areaFocusOn = useFlag('area.focus');
  const collapse = useAreaGroupCollapse();
  const doReorderItems = reorderItems ?? actions.reorderItems;
  const doReorderAreaProjects = reorderAreaProjects ?? actions.reorderAreaProjects;

  // `MOBILE_SPEC.md` §5.4: during a touch drag the sidebar gets `touch-action: none` so the page
  // doesn't scroll while dragging.
  const [isTouchDragging, setIsTouchDragging] = useState(false);

  // AF2: the counters count only what the focused area shows (§3.3).
  const inboxCount = scopeToFocus(
    data.tasks.filter(task => isTaskShownInInbox(task, now)),
    focus,
    data
  ).length;
  const todayCount =
    scopeToFocus(
      data.tasks.filter(task => isTaskShownInToday(task, data, now)),
      focus,
      data
    ).length +
    scopeToFocus(
      data.projects.filter(project => isProjectShownInToday(project, now)),
      focus,
      data
    ).length;

  const withProgress = (project: Project) => ({
    ...project,
    progress: projectProgress(project, data)
  });

  // AF4: with `area.focus` on and at least one area, the projects are grouped by area (§3.2) and the
  // no-area ones follow as a plain list. Otherwise it is today's single `order`-sorted list.
  const grouping = areaFocusOn ? sidebarAreaGroups(data, focus, now) : null;
  const isGrouped = !!grouping && grouping.groups.length > 0;

  const activeProjects = (
    isGrouped
      ? grouping.ungrouped
      : data.projects
          .filter(project => isActive(project, now))
          .slice()
          .sort(compareOrder)
  ).map(withProgress);

  const rows: SidebarRow[] = [
    ...(isGrouped
      ? grouping.groups.flatMap(({ area, projects }) =>
          collapse.isCollapsed(area.id)
            ? []
            : projects.map(project => ({
                dndId: areaProjectDndId(area.id, project.id),
                projectId: project.id,
                group: area.id
              }))
        )
      : []),
    ...activeProjects.map(project => ({
      dndId: sidebarProjectDndId(project.id),
      projectId: project.id,
      group: UNGROUPED
    }))
  ];

  function handleReorder(group: string, projectIds: string[]) {
    if (group === UNGROUPED) {
      doReorderItems(projectIds);
    } else {
      doReorderAreaProjects(group, projectIds);
    }
  }

  return (
    <div className={clsx('c-sidebar-nav', isTouchDragging && 'is-touch-dragging')}>
      <FocusControl />

      <div className="c-sidebar-nav__section">
        <NavLink
          view="inbox"
          isActive={view === 'inbox'}
          iconName="inbox"
          onSelect={setView}
          counter={inboxCount}
        >
          Inbox
        </NavLink>
      </div>

      <div className="c-sidebar-nav__section">
        <NavLink
          view="today"
          isActive={view === 'today'}
          iconName="today"
          onSelect={setView}
          counter={todayCount}
        >
          Today
        </NavLink>

        <NavLink view="anytime" isActive={view === 'anytime'} iconName="anytime" onSelect={setView}>
          Anytime
        </NavLink>

        <NavLink
          view="upcoming"
          isActive={view === 'upcoming'}
          iconName="upcoming"
          onSelect={setView}
        >
          Upcoming
        </NavLink>

        <NavLink view="someday" isActive={view === 'someday'} iconName="someday" onSelect={setView}>
          Someday
        </NavLink>

        <BoardNavItem isActive={view === 'board'} onSelect={setView} />

        <MatrixNavItem isActive={view === 'matrix'} onSelect={setView} />
      </div>

      <div className="c-sidebar-nav__section">
        <NavLink view="logbook" isActive={view === 'logbook'} iconName="logbook" onSelect={setView}>
          Logbook
        </NavLink>

        <NavLink view="trash" isActive={view === 'trash'} iconName="trash" onSelect={setView}>
          Trash
        </NavLink>
      </div>

      <DndScope>
        <ReorderMonitor
          rows={rows}
          onReorder={handleReorder}
          onTouchDraggingChange={setIsTouchDragging}
        />
        <SortableContext
          id={PROJECTS_CONTAINER_ID}
          items={rows.map(row => row.dndId)}
          strategy={verticalListSortingStrategy}
        >
          {isGrouped &&
            grouping.groups.map(({ area, projects }) => {
              const collapsed = collapse.isCollapsed(area.id);

              return (
                <div
                  className="c-sidebar-nav__section c-sidebar-nav__area-group"
                  key={area.id}
                  data-testid={`area-group-${area.id}`}
                >
                  <AreaGroupHeading
                    area={area}
                    active={typeof view === 'object' && 'area' in view && view.area === area.id}
                    collapsed={collapsed}
                    onToggle={() => collapse.toggle(area.id)}
                    onSelect={setView}
                  />

                  {!collapsed &&
                    projects
                      .map(withProgress)
                      .map(project => (
                        <SidebarNavProjectItem
                          key={project.id}
                          project={project}
                          dndId={areaProjectDndId(area.id, project.id)}
                          active={isProjectView(view, project.id)}
                          onSelect={setView}
                        />
                      ))}
                </div>
              );
            })}

          {(!isGrouped || activeProjects.length > 0) && (
            <div className="c-sidebar-nav__section">
              {activeProjects.map(project => (
                <SidebarNavProjectItem
                  key={project.id}
                  project={project}
                  dndId={sidebarProjectDndId(project.id)}
                  active={isProjectView(view, project.id)}
                  onSelect={setView}
                />
              ))}
            </div>
          )}
        </SortableContext>
      </DndScope>
    </div>
  );
}

export default SidebarNav;
