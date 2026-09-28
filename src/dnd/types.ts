// Drop-target id/data scheme shared by the sidebar, tag filter and list drag sources. See the plan's
// "Drop-target id/data scheme" table for how each draggable/droppable element in the DOM maps to these.

export type DropTarget =
  | { type: 'project'; projectId: string }
  | { type: 'inbox' | 'today' | 'anytime' | 'someday' | 'upcoming' | 'logbook' | 'trash' }
  | { type: 'tag'; tagId: string };

export interface DragSource {
  itemId: string;
  itemKind: 'task' | 'project';
  origin: 'list' | 'sidebar';
}

/** The `data` payload dnd-kit's `useDraggable`/`useDroppable` carry on a drag/drop element. */
export interface DndData {
  source?: DragSource;
  target?: DropTarget;
}
