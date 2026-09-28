import clsx from 'clsx';
import { useThings } from '../../state';
import { Icon } from '../Icon';

// The `DragOverlay` content `AppDndProvider` renders next to the pointer while dragging (WP3): a small
// chip naming the item (or, for a multi-item drag, the count) being dragged. Looks the dragged ids up
// against the live `ThingsData` (rather than taking `Item[]` directly) so `AppDndProvider` can pass the
// same `dragIds` it already tracks straight through.
export interface DragPreviewProps {
  ids: string[];
}

export function DragPreview({ ids }: DragPreviewProps) {
  const { data } = useThings();

  const items = ids
    .map(
      id =>
        data.tasks.find(task => task.id === id) ?? data.projects.find(project => project.id === id)
    )
    .filter((item): item is NonNullable<typeof item> => item != null);

  if (items.length === 0) {
    return null;
  }

  const first = items[0];
  const label = first.name || (first.kind === 'project' ? 'New project' : 'New To-Do');
  const iconName = first.kind === 'project' ? 'uncompleted-project' : 'move';

  return (
    <div className="c-drag-preview">
      <Icon
        name={iconName}
        className={clsx('c-icon', `c-icon--${iconName}`, 'c-icon--18', 'c-drag-preview__icon')}
      />
      <div className="c-drag-preview__title">{label}</div>
      {items.length > 1 && <div className="c-drag-preview__count">{items.length}</div>}
    </div>
  );
}

export default DragPreview;
