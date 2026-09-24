import { useState, type MouseEvent, type ReactNode } from 'react';
import clsx from 'clsx';
import {
  DndContext,
  type DragCancelEvent,
  type DragEndEvent,
  type DragStartEvent,
  closestCenter
} from '@dnd-kit/core';
import {
  SortableContext,
  arrayMove,
  useSortable,
  verticalListSortingStrategy
} from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { Project, View } from '../../models/types';
import {
  isActive,
  isProjectShownInToday,
  isTaskShownInInbox,
  isTaskShownInToday,
  projectProgress
} from '../../models/selectors';
import { compareOrder } from '../../models/order';
import { useThings } from '../../state';
import { useSortableSensors } from '../../hooks/useSortableSensors';
import { Icon } from '../Icon';
import { ProgressPie } from '../ProgressPie';

// Ports `../app/components/sidebar-nav.js` + `../app/templates/components/sidebar-nav.hbs`.
export interface SidebarNavProps {
  /** `@reorderItems` — defaults to `useThings().actions.reorderItems`. */
  reorderItems?: (ids: string[]) => void;
}

function isProjectView(view: View, projectId: string): boolean {
  return typeof view === 'object' && view.project === projectId;
}

interface NavLinkProps {
  view: View;
  isActive: boolean;
  iconName: Parameters<typeof Icon>[0]['name'];
  onSelect: (view: View) => void;
  counter?: number;
  children: ReactNode;
}

function NavLink({ view, isActive: active, iconName, onSelect, counter, children }: NavLinkProps) {
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    event.preventDefault();
    onSelect(view);
  };

  return (
    <a
      href="#"
      className={clsx('c-sidebar-nav__item', { 'is-active': active })}
      onClick={handleClick}
    >
      <Icon name={iconName} className={clsx('c-icon', `c-icon--${iconName}`, 'c-icon--18')} />

      <div className="c-sidebar-nav__text">{children}</div>

      {!!counter && <div className="c-sidebar-nav__counter">{counter}</div>}
    </a>
  );
}

interface SidebarNavProjectItemProps {
  project: Project & { progress: number };
  active: boolean;
  onSelect: (view: View) => void;
}

function SidebarNavProjectItem({ project, active, onSelect }: SidebarNavProjectItemProps) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: project.id
  });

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
        'is-dragging': isDragging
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

export function SidebarNav({ reorderItems }: SidebarNavProps) {
  const { data, view, setView, actions, now } = useThings();
  const doReorderItems = reorderItems ?? actions.reorderItems;

  const sensors = useSortableSensors();
  // `MOBILE_SPEC.md` §5.4: during a touch drag the sidebar gets `touch-action: none` so the page
  // doesn't scroll while dragging (`TouchSensor`'s activator event is `touchstart`; `MouseSensor`'s is
  // `mousedown`).
  const [isTouchDragging, setIsTouchDragging] = useState(false);

  const inboxCount = data.tasks.filter(task => isTaskShownInInbox(task, now)).length;
  const todayCount =
    data.tasks.filter(task => isTaskShownInToday(task, data, now)).length +
    data.projects.filter(project => isProjectShownInToday(project, now)).length;

  const activeProjects = data.projects
    .filter(project => isActive(project, now))
    .slice()
    .sort(compareOrder)
    .map(project => ({ ...project, progress: projectProgress(project, data) }));

  function isTouchDragEvent(event: DragStartEvent | DragEndEvent | DragCancelEvent) {
    return event.activatorEvent.type === 'touchstart';
  }

  const handleDragStart = (event: DragStartEvent) => {
    if (isTouchDragEvent(event)) {
      setIsTouchDragging(true);
    }
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setIsTouchDragging(false);

    const { active, over } = event;
    if (!over || active.id === over.id) {
      return;
    }

    const ids = activeProjects.map(project => project.id);
    const oldIndex = ids.indexOf(String(active.id));
    const newIndex = ids.indexOf(String(over.id));
    if (oldIndex === -1 || newIndex === -1) {
      return;
    }

    doReorderItems(arrayMove(ids, oldIndex, newIndex));
  };

  const handleDragCancel = () => {
    setIsTouchDragging(false);
  };

  return (
    <div className={clsx('c-sidebar-nav', isTouchDragging && 'is-touch-dragging')}>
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
      </div>

      <div className="c-sidebar-nav__section">
        <NavLink view="logbook" isActive={view === 'logbook'} iconName="logbook" onSelect={setView}>
          Logbook
        </NavLink>

        <NavLink view="trash" isActive={view === 'trash'} iconName="trash" onSelect={setView}>
          Trash
        </NavLink>
      </div>

      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
        onDragCancel={handleDragCancel}
      >
        <SortableContext
          items={activeProjects.map(project => project.id)}
          strategy={verticalListSortingStrategy}
        >
          <div className="c-sidebar-nav__section">
            {activeProjects.map(project => (
              <SidebarNavProjectItem
                key={project.id}
                project={project}
                active={isProjectView(view, project.id)}
                onSelect={setView}
              />
            ))}
          </div>
        </SortableContext>
      </DndContext>
    </div>
  );
}

export default SidebarNav;
